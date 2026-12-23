const defaultLimits = {
  maxBytes: 5_000_000,
  maxVersions: 2_000,
  maxBlocks: 10_000,
  maxText: 4_000,
  maxTitle: 300,
  maxNote: 1_500
};

function fail(message) {
  throw new Error(`Backup rejected: ${message}`);
}

function text(value, limit, label, required = false) {
  if (typeof value !== 'string' || (!value && required)) fail(`${label} is invalid`);
  if (typeof value === 'string' && value.length > limit) fail(`${label} is too long`);
}

export function validateBackupPayload(payload, limits = {}) {
  const options = { ...defaultLimits, ...limits };
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || payload.format !== 'wordsifter-project-backup' || payload.formatVersion !== 1) fail('invalid format');

  let bytes;
  try { bytes = new TextEncoder().encode(JSON.stringify(payload)).length; } catch { fail('invalid format'); }
  if (bytes > options.maxBytes) fail('file is too large');

  const document = payload.document;
  if (!document || typeof document !== 'object' || Array.isArray(document) || !Array.isArray(document.blocks)) fail('blocks are invalid');
  text(document.title, options.maxTitle, 'title');
  if (document.notes !== undefined && (typeof document.notes !== 'object' || Array.isArray(document.notes) || document.notes === null)) fail('notes are invalid');
  for (const note of Object.values(document.notes || {})) text(note, options.maxNote, 'note');
  if (document.blocks.length > options.maxBlocks) fail('too many blocks');
  for (const block of document.blocks) {
    if (!block || typeof block !== 'object' || Array.isArray(block)) fail('block is invalid');
    if (block.tag !== undefined) text(block.tag, 120, 'section label', true);
    else {
      text(block.id, 160, 'bar id', true);
      text(block.text, options.maxText, 'bar text', true);
      if (block.gold !== undefined && typeof block.gold !== 'boolean') fail('bar Gold state is invalid');
    }
  }

  if (payload.versions !== undefined && !Array.isArray(payload.versions)) fail('versions are invalid');
  if ((payload.versions || []).length > options.maxVersions) fail('too many versions');
  for (const version of payload.versions || []) {
    if (!version || typeof version !== 'object' || Array.isArray(version)) fail('version is invalid');
    text(version.barId, 160, 'version bar id', true);
    text(version.text, options.maxText, 'version text', true);
    text(version.note, options.maxNote, 'version note');
  }
  return payload;
}

if (typeof window !== 'undefined') window.validateBackupPayload = validateBackupPayload;
