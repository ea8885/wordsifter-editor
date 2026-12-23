import { countSyllables } from './syllables.mjs';

// Pure lyric matching. Runs in the browser, so synced lyrics are compared on this PC only.
const PHRASE_WORDS = 5;
const NEAR_SCORE = 0.8;
export const STOP_WORDS = new Set('a an and are as at be but by do for from get got had has have he her him his i id ill im in is it its ive just like me my no not of off on or our out she so that the their them then they this to too up us was we what when with you your youre'.split(' '));

export function lyricWords(text) {
  const clean = value => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’‘`]/g, '')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(word => word.length > 4 ? word.replace(/ing$/, 'in') : word);
  const source = String(text ?? '');
  const spoken = clean(source.replace(/\([^)]*\)|\[[^\]]*\]/g, ' '));
  return spoken.length ? spoken : clean(source.replace(/\[[^\]]*\]/g, ' '));
}

export function lyricBars(lyrics) {
  return String(lyrics ?? '').split(/\r\n?|\n/).map(line => line.trim()).filter(line => line && !/^\W*\[[^\]]*\]\W*$/.test(line));
}

const RHYME_ENDINGS = [
  [/(?:eight|ate|ait)$/, 'eit'], [/(?:ight|ite|yte)$/, 'ait'], [/(?:eign|ain|ane)$/, 'ein'], [/(?:ime|yme|imb)$/, 'aim'],
  [/(?:ign|ine)$/, 'ain'], [/(?:oat|ote)$/, 'oat'], [/(?:oad|ode)$/, 'oad'], [/(?:oan|one|own)$/, 'oan'], [/(?:oar|ore|oor|our)$/, 'or'],
  [/(?:air|are)$/, 'air'], [/(?:eed|ead|ede)$/, 'eed'], [/(?:eal|eel)$/, 'eel'], [/(?:eam|eem|eme)$/, 'eem'], [/(?:eat|eet|ete)$/, 'eet'],
  [/(?:ail|ale)$/, 'eil'], [/(?:aid|ade)$/, 'eid'], [/(?:ool|ule)$/, 'ool'], [/(?:eigh|ay)$/, 'ei'], [/(?:igh)$/, 'ai'], [/(?:oo|ue|ew)$/, 'oo'], [/(?:ee|ea)$/, 'ee']
];

export function rhymeKey(text) {
  let word = lyricWords(text).at(-1)?.replace(/[^a-z]/g, '') || '';
  if (!word) return '';
  if (word.length > 3) word = word.replace(/([^s])s$/, '$1');
  for (const [ending, key] of RHYME_ENDINGS) if (ending.test(word)) return key;
  if (/y$/.test(word)) return /[aeiou]/.test(word.slice(0, -1)) ? 'ee' : 'ai';
  return word.match(/[aeiouy]+[^aeiouy]*(?:e)?$/)?.[0] || word;
}

function commonOrder(a, b) {
  let previous = new Array(b.length + 1).fill(0);
  for (const word of a) {
    const row = [0];
    for (let index = 0; index < b.length; index += 1) row.push(word === b[index] ? previous[index] + 1 : Math.max(previous[index + 1], row[index]));
    previous = row;
  }
  return previous[b.length];
}

// Cheap upper bound on shared words, so the slower ordered comparison only runs on real contenders.
function couldBeNear(counts, length, bar) {
  const needed = NEAR_SCORE * (length + bar.words.length) / 2;
  if (Math.min(length, bar.words.length) < needed) return false;
  let shared = 0;
  for (const [word, count] of bar.counts) shared += Math.min(count, counts.get(word) || 0);
  return shared >= needed;
}

function countWords(words) {
  const counts = new Map();
  for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  return counts;
}

function phrases(words) {
  const result = [];
  for (let index = 0; index + PHRASE_WORDS <= words.length; index += 1) result.push(words.slice(index, index + PHRASE_WORDS).join(' '));
  return result;
}

function addTo(map, key, value) {
  const list = map.get(key);
  if (list) list.push(value); else map.set(key, [value]);
}

const titleKey = title => lyricWords(title).join(' ');

function collectBars(songs) {
  const bars = new Map();
  for (const song of songs) {
    for (const text of lyricBars(song.lyrics)) {
      const words = lyricWords(text);
      if (words.length < 3) continue;
      const key = words.join(' ');
      if (!bars.has(key)) bars.set(key, { key, text, words, counts: countWords(words), songs: [] });
      const bar = bars.get(key);
      if (!bar.songs.some(item => titleKey(item.title) === titleKey(song.title))) bar.songs.push({ id: song.id, title: song.title, url: song.url });
    }
  }
  return [...bars.values()];
}

export function groupSongs(songs) {
  const groups = [];
  const byTitle = new Map();
  for (const song of songs) {
    const bars = new Set(lyricBars(song.lyrics).map(line => lyricWords(line).join(' ')).filter(Boolean));
    if (!bars.size) continue;
    const match = (byTitle.get(titleKey(song.title)) || []).find(group => {
      const shared = [...bars].filter(bar => group.bars.has(bar)).length;
      return shared / Math.min(bars.size, group.bars.size) >= 0.5;
    });
    const group = match || { title: song.title, takes: 0, released: false, bars: new Set() };
    if (!match) { groups.push(group); addTo(byTitle, titleKey(song.title), group); }
    group.takes += 1;
    group.released ||= song.visibility !== 'private';
    bars.forEach(bar => group.bars.add(bar));
  }
  return groups;
}

function* buildLyricIndex(songs) {
  const used = collectBars(songs.filter(song => song.visibility !== 'private'));
  const exact = new Map(used.map(bar => [bar.key, bar]));
  const byWord = new Map();
  const byPhrase = new Map();
  for (const bar of used) {
    for (const word of new Set(bar.words)) addTo(byWord, word, bar);
    for (const phrase of new Set(phrases(bar.words))) addTo(byPhrase, phrase, bar);
  }

  function findRepeats(text, { ignoreTitle = '', limit = 5 } = {}) {
    const words = lyricWords(text);
    if (words.length < 3) return [];
    const ignored = titleKey(ignoreTitle);
    const found = new Map();
    const add = (bar, kind, score) => {
      const sources = ignored ? bar.songs.filter(song => titleKey(song.title) !== ignored) : bar.songs;
      if (sources.length && !(found.get(bar)?.score >= score)) found.set(bar, { kind, score, text: bar.text, songs: sources });
    };
    const same = exact.get(words.join(' '));
    if (same) add(same, 'exact', 1);
    for (const phrase of phrases(words)) for (const bar of byPhrase.get(phrase) || []) if (bar !== same) add(bar, 'phrase', 0.7);
    if (words.length >= 4) {
      // A near match shares at least two thirds of these words, so checking the rarest third (plus one) finds every candidate.
      const rarest = [...words].sort((a, b) => (byWord.get(a)?.length || 0) - (byWord.get(b)?.length || 0)).slice(0, Math.floor(words.length / 3) + 1);
      const candidates = new Set(rarest.flatMap(word => byWord.get(word) || []));
      const counts = countWords(words);
      for (const bar of candidates) {
        if (bar === same || bar.words.length < 4 || !couldBeNear(counts, words.length, bar)) continue;
        const score = 2 * commonOrder(words, bar.words) / (words.length + bar.words.length);
        if (score >= NEAR_SCORE) add(bar, 'near', Math.min(score, 0.99));
      }
    }
    return [...found.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  }

  yield;
  const spare = [];
  for (const bar of collectBars(songs.filter(song => song.visibility === 'private'))) {
    if (!findRepeats(bar.text, { limit: 1 }).length) {
      spare.push({ ...bar, rhyme: rhymeKey(bar.text), syllables: countSyllables(bar.text), content: new Set(bar.words.filter(word => !STOP_WORDS.has(word))) });
    }
    yield;
  }

  function suggest({ text = '', previous = '', next = '', exclude = [], limit = 8 } = {}) {
    const present = new Set(exclude.map(line => lyricWords(line).join(' ')));
    const target = lyricWords(text).length ? text : previous || next;
    const syllables = countSyllables(target);
    const content = new Set(lyricWords(target).filter(word => !STOP_WORDS.has(word)));
    const rhymeTargets = [[text, 3, 'this bar'], [previous, 2.5, 'the bar before'], [next, 2, 'the bar after']]
      .map(([line, weight, label]) => ({ key: rhymeKey(line), last: lyricWords(line).at(-1), weight, label })).filter(item => item.key);
    const ranked = [];
    for (const bar of spare) {
      if (present.has(bar.key)) continue;
      const rhyme = rhymeTargets.find(item => item.key === bar.rhyme && item.last !== bar.words.at(-1));
      const shared = [...content].filter(word => bar.content.has(word));
      if (!rhyme && !shared.length) continue;
      const difference = syllables ? Math.abs(bar.syllables - syllables) : 0;
      if (difference > Math.max(4, syllables * 0.6)) continue;
      const score = (rhyme?.weight || 0) + Math.min(shared.length, 3) * 2 + Math.max(0, 3 - difference);
      const reasons = [rhyme && `May rhyme with ${rhyme.label}`, shared.length && `Shares “${shared.slice(0, 3).join('”, “')}”`, `${bar.syllables} syllable${bar.syllables === 1 ? '' : 's'}`].filter(Boolean);
      ranked.push({ text: bar.text, songs: bar.songs, reason: reasons.join(' · '), score });
    }
    ranked.sort((a, b) => b.score - a.score);
    const perSong = new Map();
    return ranked.filter(item => {
      const key = titleKey(item.songs[0].title);
      perSong.set(key, (perSong.get(key) || 0) + 1);
      return perSong.get(key) <= 3;
    }).slice(0, limit);
  }

  const groups = groupSongs(songs);
  return {
    findRepeats,
    suggest,
    summary: {
      publicSongs: groups.filter(group => group.released).length,
      privateSongs: groups.filter(group => !group.released).length,
      spareBars: spare.length,
      usedBars: used.length,
      withoutLyrics: songs.filter(song => !lyricBars(song.lyrics).length).length
    }
  };
}

export function createLyricIndex(songs = []) {
  const build = buildLyricIndex(songs);
  let step = build.next();
  while (!step.done) step = build.next();
  return step.value;
}

// Same index, built in short slices so typing stays smooth with a large library.
export async function createLyricIndexInSlices(songs = [], { sliceMs = 10, pause = () => new Promise(resolve => setTimeout(resolve, 0)) } = {}) {
  const build = buildLyricIndex(songs);
  let started = performance.now();
  let step = build.next();
  while (!step.done) {
    if (performance.now() - started >= sliceMs) {
      await pause();
      started = performance.now();
    }
    step = build.next();
  }
  return step.value;
}
