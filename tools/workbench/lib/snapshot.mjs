import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  loadCatalog,
  validateCatalogSchema,
  extractEntry,
  listCosmeticPresets,
} from './extract.mjs';
import { diffSnapshots } from './diff.mjs';
import {
  getGitInfo,
  isSnapshotInputDirty,
  readSnapshotAtRev,
  listSnapshotFingerprints,
} from './git.mjs';

export const SNAPSHOT_REL = 'tools/workbench/data/vfx.snapshot.json';
export const MEDIA_REL = 'tools/workbench/data/media';

const LAYERS = ['post', 'fx', 'cosmetic', 'env', 'ui'];

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function compareLex(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function deepClone(v) {
  if (v === undefined) return undefined;
  return JSON.parse(JSON.stringify(v));
}

function canonicalizeValue(value, keyName) {
  if (Array.isArray(value)) {
    const arr = value.map(v => canonicalizeValue(v, null));
    if (keyName === 'tags' || keyName === 'related') {
      if (arr.every(x => typeof x === 'string')) arr.sort(compareLex);
    }
    return arr;
  }
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value).sort(compareLex)) {
      if (value[key] === undefined) continue;
      out[key] = canonicalizeValue(value[key], key);
    }
    return out;
  }
  return value;
}

function canonicalCore(snapshot) {
  const src = isPlainObject(snapshot) ? snapshot : {};
  const out = {};
  for (const key of Object.keys(src).sort(compareLex)) {
    if (key === 'fingerprint') continue;
    if (src[key] === undefined) continue;
    out[key] = canonicalizeValue(src[key], key);
  }
  return out;
}

export function computeFingerprint(snapshot) {
  const core = canonicalCore(snapshot);
  return 'sha256:' + sha256Hex(JSON.stringify(core));
}

export function canonicalizeSnapshot(snapshot) {
  const core = canonicalCore(snapshot);
  const fingerprint = 'sha256:' + sha256Hex(JSON.stringify(core));
  const out = canonicalizeValue({ ...core, fingerprint }, null);
  return JSON.stringify(out, null, 2) + '\n';
}

function normalizePreviewForSnapshot(preview) {
  if (!isPlainObject(preview)) return {};
  if (preview.mode === 'live') {
    const out = {
      mode: 'live',
      url: preview.url,
      steps: Array.isArray(preview.steps) ? deepClone(preview.steps) : [],
    };
    if (isPlainObject(preview.stage)) out.stage = deepClone(preview.stage);
    if (isPlainObject(preview.plate)) out.plate = deepClone(preview.plate);
    return out;
  }
  if (preview.mode === 'image-only') {
    return { mode: 'image-only' };
  }
  return canonicalizeValue(deepClone(preview), 'preview');
}

function buildSnapshotEntry(raw, extracted, validation) {
  const qn = isPlainObject(raw.qualityNotes) ? raw.qualityNotes : {};
  const params = extracted && extracted.params !== undefined ? deepClone(extracted.params) : {};
  const sources = extracted && Array.isArray(extracted.sources)
    ? extracted.sources.map(s => ({
      file: s.file,
      startLine: s.startLine,
      endLine: s.endLine,
      sha256: s.sha256,
    }))
    : [];
  const entry = {
    id: raw.id,
    layer: raw.layer,
    group: raw.group,
    name: raw.name,
    en: raw.en,
    summary: raw.summary,
    trigger: raw.trigger,
    tags: Array.isArray(raw.tags) ? raw.tags.slice() : [],
    status: raw.status,
    sourceId: typeof raw.sourceId === 'string' ? raw.sourceId : '',
    qualityNotes: {
      ultra: qn.ultra,
      high: qn.high,
      fast: qn.fast,
    },
    preview: normalizePreviewForSnapshot(raw.preview),
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    related: Array.isArray(raw.related) ? raw.related.slice() : [],
    extracted: { params, sources },
    validation: {
      ok: !!(validation && validation.ok),
      warnings: validation && Array.isArray(validation.warnings) ? validation.warnings.slice() : [],
    },
  };
  // Drop keys whose value is undefined (only possible for malformed catalog entries).
  const canonical = canonicalizeValue(entry, null);
  return canonical;
}

export function buildSnapshot(root) {
  const catalog = loadCatalog(root);
  if (!isPlainObject(catalog) || !Array.isArray(catalog.entries)) {
    throw new Error('invalid catalog: entries array missing');
  }
  const byId = {};
  for (const raw of catalog.entries) {
    if (!isPlainObject(raw) || typeof raw.id !== 'string') {
      throw new Error('invalid catalog: entry without string id');
    }
    const { extracted, validation } = extractEntry(raw, root);
    byId[raw.id] = buildSnapshotEntry(raw, extracted, validation);
  }
  const ordered = {};
  for (const id of Object.keys(byId).sort(compareLex)) {
    ordered[id] = byId[id];
  }
  const layers = {};
  for (const layer of LAYERS) layers[layer] = 0;
  for (const id of Object.keys(ordered)) {
    const layer = ordered[id].layer;
    if (Object.prototype.hasOwnProperty.call(layers, layer)) layers[layer]++;
  }

  const presets = listCosmeticPresets(root);
  const presetSlotById = new Map();
  for (const preset of presets) presetSlotById.set(preset.id, preset.slot);
  const mapped = new Set();
  for (const id of Object.keys(ordered)) {
    const entry = ordered[id];
    if (entry.layer !== 'cosmetic') continue;
    if (!entry.sourceId || !presetSlotById.has(entry.sourceId)) continue;
    if (presetSlotById.get(entry.sourceId) !== entry.group) continue;
    mapped.add(entry.sourceId);
  }
  const coverage = {
    layers,
    cosmeticPresets: {
      expected: presets.length,
      mapped: mapped.size,
    },
  };

  const base = { schemaVersion: 1, entries: ordered, coverage };
  const fingerprint = computeFingerprint(base);
  return {
    schemaVersion: 1,
    fingerprint,
    entries: ordered,
    coverage,
  };
}

export function readDiskSnapshot(root) {
  const file = path.join(root, ...SNAPSHOT_REL.split('/'));
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return null;
    throw new Error(`failed to read ${SNAPSHOT_REL}: ${e.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new Error(`corrupt snapshot JSON in ${SNAPSHOT_REL}: ${e.message}`);
  }
  if (!isPlainObject(parsed) || !isPlainObject(parsed.entries)) {
    throw new Error(`corrupt snapshot: invalid structure in ${SNAPSHOT_REL}`);
  }
  return parsed;
}

function listSnapshotWarnings(snapshot) {
  const out = [];
  for (const id of Object.keys(snapshot.entries).sort(compareLex)) {
    const entry = snapshot.entries[id];
    if (entry && entry.validation && Array.isArray(entry.validation.warnings)) {
      for (const warning of entry.validation.warnings) {
        out.push(`${id}: ${warning}`);
      }
    }
  }
  return out;
}

function writeSnapshotAtomic(root, canonicalText) {
  const file = path.join(root, ...SNAPSHOT_REL.split('/'));
  const dir = path.dirname(file);
  const tmp = `${file}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmp, canonicalText, 'utf8');
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore cleanup failure */ }
    throw e;
  }
}

export function syncSnapshot(root) {
  try {
    const catalog = loadCatalog(root);
    const schema = validateCatalogSchema(catalog, { root });
    if (!schema.ok) {
      return {
        status: 'warning',
        changedCount: 0,
        warnings: schema.errors.map(err => `catalog schema: ${err}`),
      };
    }
    const snapshot = buildSnapshot(root);
    const failing = [];
    for (const id of Object.keys(snapshot.entries).sort(compareLex)) {
      const entry = snapshot.entries[id];
      if (!entry.validation || entry.validation.ok !== true) {
        const detail = entry.validation && entry.validation.warnings && entry.validation.warnings.length
          ? entry.validation.warnings.join('; ')
          : 'validation failed';
        failing.push(`${id}: ${detail}`);
      }
    }
    if (failing.length > 0) {
      return { status: 'warning', changedCount: 0, warnings: failing };
    }

    let disk;
    try {
      disk = readDiskSnapshot(root);
    } catch (e) {
      return { status: 'warning', changedCount: 0, warnings: [e.message] };
    }
    const softWarnings = [...schema.warnings, ...listSnapshotWarnings(snapshot)];
    const canonicalNew = canonicalizeSnapshot(snapshot);
    let same = false;
    if (disk) {
      try {
        const canonicalDisk = canonicalizeSnapshot(disk);
        same = canonicalDisk === canonicalNew && disk.fingerprint === snapshot.fingerprint;
      } catch {
        same = false;
      }
    }
    if (disk && same) {
      return {
        status: 'unchanged',
        changedCount: 0,
        changed: { added: [], removed: [], modified: [] },
        warnings: softWarnings,
        snapshot,
      };
    }

    let changed;
    if (!disk) {
      const ids = Object.keys(snapshot.entries).sort(compareLex);
      changed = { added: ids, removed: [], modified: [] };
    } else {
      const diff = diffSnapshots(disk, snapshot);
      changed = {
        added: diff.added,
        removed: diff.removed,
        modified: diff.modified.map(item => item.id),
      };
    }
    const changedCount = changed.added.length + changed.removed.length + changed.modified.length;
    try {
      writeSnapshotAtomic(root, canonicalNew);
    } catch (e) {
      return { status: 'warning', changedCount: 0, warnings: [`failed to write ${SNAPSHOT_REL}: ${e.message}`] };
    }
    return { status: 'written', changedCount, changed, warnings: softWarnings, snapshot };
  } catch (e) {
    return {
      status: 'warning',
      changedCount: 0,
      warnings: [e && e.message ? e.message : String(e)],
    };
  }
}

export function snapshotStatus(root) {
  let temp = null;
  let disk = null;
  let tempError = null;
  let diskError = null;
  try {
    temp = buildSnapshot(root);
  } catch (e) {
    tempError = e;
  }
  try {
    disk = readDiskSnapshot(root);
  } catch (e) {
    diskError = e;
  }
  const fingerprint = temp ? temp.fingerprint : null;
  const diskFingerprint = disk ? disk.fingerprint : null;
  if (tempError || diskError) {
    return {
      status: 'error',
      label: 'error',
      fingerprint,
      diskFingerprint,
      outdated: false,
      workingTree: false,
      error: tempError ? (tempError.message || String(tempError)) : (diskError.message || String(diskError)),
    };
  }
  if (!disk) {
    return {
      status: 'stale',
      label: 'snapshot outdated',
      fingerprint,
      diskFingerprint,
      outdated: true,
      workingTree: false,
      error: null,
    };
  }
  let same = false;
  try {
    same = canonicalizeSnapshot(temp) === canonicalizeSnapshot(disk) && temp.fingerprint === disk.fingerprint;
  } catch {
    same = false;
  }
  if (!same) {
    return {
      status: 'stale',
      label: 'snapshot outdated',
      fingerprint,
      diskFingerprint,
      outdated: true,
      workingTree: false,
      error: null,
    };
  }

  let gitAvailable = false;
  try {
    gitAvailable = !!getGitInfo(root).available;
  } catch {
    gitAvailable = false;
  }
  if (gitAvailable) {
    let dirty = false;
    try {
      dirty = isSnapshotInputDirty(root);
    } catch {
      dirty = false;
    }
    let headSnapshot = null;
    try {
      headSnapshot = readSnapshotAtRev(root, 'HEAD');
    } catch {
      headSnapshot = null;
    }
    if (dirty || !headSnapshot) {
      return {
        status: 'working tree',
        label: 'working tree',
        fingerprint,
        diskFingerprint,
        outdated: false,
        workingTree: true,
        error: null,
      };
    }
  }
  return {
    status: 'clean',
    label: 'clean',
    fingerprint,
    diskFingerprint,
    outdated: false,
    workingTree: false,
    error: null,
  };
}

export function mediaDirName(fingerprint) {
  if (typeof fingerprint !== 'string') return '';
  return fingerprint.replace(/^sha256:/, '');
}

function normalizeFingerprintList(list) {
  const out = [];
  const seen = new Set();
  if (!Array.isArray(list)) return out;
  for (const fp of list) {
    if (typeof fp !== 'string' || !fp) continue;
    const hex = mediaDirName(fp);
    if (!/^[0-9a-f]{64}$/.test(hex)) continue;
    if (seen.has(fp)) continue;
    seen.add(fp);
    out.push(fp);
  }
  return out;
}

function olderFingerprintsFor(root, baseFingerprint, opts, horizonRev) {
  if (Array.isArray(opts.olderFingerprints)) {
    return normalizeFingerprintList(opts.olderFingerprints);
  }
  if (Array.isArray(opts.history)) {
    const mapped = opts.history.map(item => (typeof item === 'string' ? item : item && item.fingerprint));
    const list = normalizeFingerprintList(mapped);
    const idx = list.indexOf(baseFingerprint);
    return idx >= 0 ? list.slice(idx + 1) : list;
  }
  if (Array.isArray(opts.fingerprints)) {
    const list = normalizeFingerprintList(opts.fingerprints);
    const idx = list.indexOf(baseFingerprint);
    return idx >= 0 ? list.slice(idx + 1) : list;
  }
  if (!baseFingerprint) return [];
  try {
    if (!getGitInfo(root).available) return [];
  } catch {
    return [];
  }
  let raw;
  try {
    raw = listSnapshotFingerprints(root, horizonRev || 'HEAD');
  } catch {
    return [];
  }
  const rawList = raw.filter(fp => typeof fp === 'string');
  if (rawList.length === 0) return [];
  if (opts.rev && opts.rev !== 'work') {
    const first = rawList.indexOf(baseFingerprint);
    if (first >= 0) return normalizeFingerprintList(rawList.slice(first + 1)).filter(fp => fp !== baseFingerprint);
    return normalizeFingerprintList(rawList);
  }
  const first = rawList.indexOf(baseFingerprint);
  if (first < 0) return normalizeFingerprintList(rawList);
  let last = first;
  for (let i = rawList.length - 1; i >= first; i--) {
    if (rawList[i] === baseFingerprint) { last = i; break; }
  }
  // Conservative when the same fingerprint repeats in history: only strictly older versions.
  return normalizeFingerprintList(rawList.slice(last + 1)).filter(fp => fp !== baseFingerprint);
}

function safeMediaId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9._-]+$/.test(id) && !id.includes('..');
}

export function resolveMedia(root, snapshot, opts = {}) {
  const options = isPlainObject(opts) ? opts : {};
  const baseFingerprint = typeof snapshot === 'string'
    ? snapshot
    : (isPlainObject(snapshot) && typeof snapshot.fingerprint === 'string' ? snapshot.fingerprint : null);
  let ids;
  if (Array.isArray(options.entryIds)) {
    ids = options.entryIds.filter(id => typeof id === 'string').slice();
  } else if (isPlainObject(snapshot) && isPlainObject(snapshot.entries)) {
    ids = Object.keys(snapshot.entries);
  } else {
    ids = [];
  }
  ids.sort(compareLex);
  const media = {};
  for (const id of ids) media[id] = null;
  const baseHex = baseFingerprint ? mediaDirName(baseFingerprint) : '';
  if (!/^[0-9a-f]{64}$/.test(baseHex)) return media;

  const horizon = options.rev && options.rev !== 'work' ? options.rev : 'HEAD';
  const older = olderFingerprintsFor(root, baseFingerprint, options, horizon);
  const candidates = [baseHex];
  for (const fp of older) {
    const hex = mediaDirName(fp);
    if (/^[0-9a-f]{64}$/.test(hex) && !candidates.includes(hex)) candidates.push(hex);
  }
  const mediaRoot = path.join(root, ...MEDIA_REL.split('/'));
  for (const id of ids) {
    if (!safeMediaId(id)) continue;
    for (const hex of candidates) {
      const file = path.join(mediaRoot, hex, `${id}.webp`);
      let ok = false;
      try {
        ok = fs.statSync(file).isFile();
      } catch {
        ok = false;
      }
      if (ok) {
        media[id] = `/api/media/${hex}/${id}.webp`;
        break;
      }
    }
  }
  return media;
}
