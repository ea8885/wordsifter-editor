// Turns the editor's saved snapshots into numbered versions per song. Every snapshot is kept in storage;
// this only decides which ones belong to the same edit, so numbers come out the same on every load.
const TYPING_REASONS = new Set(['Edited document', 'Edited title', 'Edited note']);
const TYPING_PAUSE_MS = 5000;

const barsOf = data => (data?.blocks || []).filter(block => block.id);
const noteOf = (data, id) => String(data?.notes?.[id] || '').trim();

function describe(before, after, reason) {
  if (!before) return { label: 'First version', target: null };
  const oldBars = new Map(barsOf(before).map((bar, index) => [bar.id, { ...bar, index }]));
  const bars = barsOf(after);
  const ids = new Set(bars.map(bar => bar.id));
  const edits = [];
  bars.forEach((bar, index) => {
    const old = oldBars.get(bar.id);
    if (!old) edits.push({ target: `bar:${bar.id}`, label: `Added bar ${index + 1}`, bar: true });
    else if (old.text !== bar.text) edits.push({ target: `bar:${bar.id}`, label: `Edited bar ${index + 1}`, bar: true });
    else if (Boolean(old.gold) !== Boolean(bar.gold)) edits.push({ target: null, label: `${bar.gold ? 'Marked' : 'Unmarked'} bar ${index + 1} Gold`, bar: true });
    if (noteOf(before, bar.id) !== noteOf(after, bar.id)) edits.push({ target: `note:${bar.id}`, label: `Edited the note on bar ${index + 1}` });
  });
  for (const old of oldBars.values()) if (!ids.has(old.id)) edits.push({ target: null, label: `Deleted bar ${old.index + 1}`, bar: true });
  if (before.title !== after.title) edits.push({ target: 'title', label: `Renamed to “${after.title || 'Untitled'}”` });
  const only = edits.length === 1 ? edits[0] : null;
  if (!TYPING_REASONS.has(reason)) return { label: reason || only?.label || 'Edited song', target: null };
  if (only) return only;
  const changed = edits.filter(edit => edit.bar).length;
  return { label: changed > 1 ? `Changed ${changed} bars` : edits.length ? edits.map(edit => edit.label).join(', ') : 'Edited sections', target: null };
}

export function compareVersions(before, after) {
  const oldBars = new Map(barsOf(before).map(bar => [bar.id, bar.text]));
  const kept = new Set(barsOf(after).map(bar => bar.id));
  const removedAfter = new Map([['', []]]);
  let anchor = '';
  for (const bar of barsOf(before)) {
    if (kept.has(bar.id)) { anchor = bar.id; removedAfter.set(anchor, []); }
    else removedAfter.get(anchor).push({ type: 'removed', text: bar.text });
  }
  const rows = [...removedAfter.get('')];
  for (const block of after?.blocks || []) {
    if (!block.id) { rows.push({ type: 'section', text: block.tag ?? '' }); continue; }
    if (!before || oldBars.get(block.id) === block.text) rows.push({ type: 'same', text: block.text });
    else {
      if (oldBars.has(block.id)) rows.push({ type: 'removed', text: oldBars.get(block.id) });
      rows.push({ type: 'added', text: block.text });
    }
    rows.push(...(removedAfter.get(block.id) || []));
  }
  return rows.filter(row => row.type !== 'removed' || row.text.trim());
}

export function createVersionLog(snapshots = []) {
  const songs = [];
  const songOfBar = new Map();
  const bySnapshot = new Map();
  let latest = null;

  // A pasted song gets new bar ids, so shared ids mean it is still the same song.
  function songFor(data) {
    const votes = new Map();
    for (const bar of barsOf(data)) {
      const song = songOfBar.get(bar.id);
      if (song) votes.set(song, (votes.get(song) || 0) + 1);
    }
    return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }

  function add(snapshot) {
    let song = songFor(snapshot.data);
    if (!song) { song = { versions: [] }; songs.push(song); }
    for (const bar of barsOf(snapshot.data)) songOfBar.set(bar.id, song);
    const parent = bySnapshot.get(snapshot.parentId);
    const base = parent?.song === song ? parent.version : song.versions.at(-1);
    let version = base?.hash === snapshot.hash ? base : null;
    if (!version) {
      const typing = TYPING_REASONS.has(snapshot.reason);
      const step = describe(base?.data, snapshot.data, snapshot.reason);
      const continues = typing && step.target && base === latest && base.target === step.target
        && snapshot.createdAt - base.createdAt <= TYPING_PAUSE_MS;
      if (continues) {
        version = base;
        // "Added bar 4" still describes the version once that bar has been typed into.
        if (step.target === 'title') version.label = step.label;
        Object.assign(version, { snapshotId: snapshot.id, createdAt: snapshot.createdAt, hash: snapshot.hash, data: snapshot.data });
      } else {
        const last = song.versions.at(-1);
        version = {
          number: (last?.number || 0) + 1, snapshotId: snapshot.id, createdAt: snapshot.createdAt, hash: snapshot.hash, data: snapshot.data,
          label: step.label, target: step.target, before: base?.data || null, from: base && base !== last ? base.number : null
        };
        song.versions.push(version);
      }
      latest = version;
    }
    const entry = { song, version };
    bySnapshot.set(snapshot.id, entry);
    return entry;
  }

  for (const snapshot of [...snapshots].sort((a, b) => a.createdAt - b.createdAt)) if (snapshot?.data?.blocks) add(snapshot);

  return {
    add,
    find: snapshotId => bySnapshot.get(snapshotId) || null,
    songs: () => songs.filter(song => song.versions.some(version => barsOf(version.data).some(bar => bar.text.trim()))),
    // The newest version can still grow while the writer types, so it is not finished yet.
    finishedSince: time => songs.flatMap(song => song.versions).filter(version => version !== latest && version.createdAt > time).sort((a, b) => a.createdAt - b.createdAt)
  };
}
