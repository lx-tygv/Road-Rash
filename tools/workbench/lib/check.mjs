import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadCatalog,
  validateCatalogSchema,
  validateStage,
  validatePlate,
  extractAnchor,
  listCosmeticPresets,
} from './extract.mjs';
import {
  SNAPSHOT_REL,
  readDiskSnapshot,
  buildSnapshot,
  canonicalizeSnapshot,
} from './snapshot.mjs';

const LAYERS = ['post', 'fx', 'cosmetic', 'env', 'ui'];
const MAP_ATMOSPHERE_IDS = [
  'env.neon.atmosphere',
  'env.yunque.atmosphere',
  'env.chixiu.atmosphere',
  'env.youchao.atmosphere',
  'env.ashen.atmosphere',
];

function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function emptySummary() {
  return {
    entries: 0,
    layers: { post: 0, fx: 0, cosmetic: 0, env: 0, ui: 0 },
    anchors: { total: 0, valid: 0, failed: 0 },
    cosmeticPresets: { expected: 0, mapped: 0, byGroup: {} },
    mapsAtmosphere: { expected: MAP_ATMOSPHERE_IDS.length, mapped: 0 },
    stages: { live: 0, valid: 0, layers: { post: 0, fx: 0, cosmetic: 0, env: 0, ui: 0 } },
    plates: { live: 0, valid: 0, layers: { post: 0, fx: 0, cosmetic: 0, env: 0, ui: 0 } },
    snapshot: { exists: false, entries: 0, ok: 0, failed: 0, stale: null },
  };
}

export function runCheck(root) {
  const errors = [];
  const warnings = [];
  const summary = emptySummary();

  let catalog;
  try {
    catalog = loadCatalog(root);
  } catch (e) {
    errors.push(`catalog: ${e.message}`);
    return { ok: false, errors: dedupe(errors), warnings: dedupe(warnings), summary };
  }

  const schema = validateCatalogSchema(catalog, { root });
  errors.push(...schema.errors);
  warnings.push(...schema.warnings);

  const entries = catalog && Array.isArray(catalog.entries)
    ? catalog.entries.filter(e => e && typeof e === 'object' && !Array.isArray(e))
    : [];
  summary.entries = entries.length;

  for (const entry of entries) {
    if (Object.prototype.hasOwnProperty.call(summary.layers, entry.layer)) summary.layers[entry.layer]++;
  }
  for (const layer of LAYERS) {
    if (summary.layers[layer] === 0) errors.push(`coverage: layer '${layer}' has no entries`);
  }
  for (const entry of entries) {
    if (entry.preview && entry.preview.mode === 'live') {
      summary.stages.live++;
      const st = entry.preview.stage;
      const stResult = validateStage(st, entry, entry.id || '?');
      if (stResult.errors.length === 0) {
        summary.stages.valid++;
        if (Object.prototype.hasOwnProperty.call(summary.stages.layers, entry.layer)) summary.stages.layers[entry.layer]++;
      } else if (!st || typeof st !== 'object' || Array.isArray(st)) {
        errors.push(`stages: live entry '${entry.id || '?'}' is missing valid preview.stage`);
      }
      summary.plates.live++;
      const plResult = validatePlate(entry.preview.plate, entry, entry.id || '?');
      if (plResult.errors.length === 0) {
        summary.plates.valid++;
        if (Object.prototype.hasOwnProperty.call(summary.plates.layers, entry.layer)) summary.plates.layers[entry.layer]++;
      } else if (!entry.preview.plate || typeof entry.preview.plate !== 'object' || Array.isArray(entry.preview.plate)) {
        errors.push(`plates: live entry '${entry.id || '?'}' is missing valid preview.plate`);
      }
    }
  }

  // Anchor extraction (each anchor counted individually).
  for (const entry of entries) {
    const anchors = Array.isArray(entry.anchors) ? entry.anchors : [];
    const label = typeof entry.id === 'string' ? entry.id : 'entry';
    for (const anchor of anchors) {
      summary.anchors.total++;
      const result = extractAnchor(anchor, root);
      if (result.ok) {
        summary.anchors.valid++;
      } else {
        summary.anchors.failed++;
        const msg = (result.warnings || []).join('; ') || 'anchor extraction failed';
        errors.push(`anchor ${label}: ${msg}`);
      }
      for (const warning of result.warnings || []) {
        warnings.push(`anchor ${label}: ${warning}`);
      }
    }
  }

  // Cosmetic preset coverage (derived from src/engine/cosmetics.js).
  let presets = [];
  try {
    presets = listCosmeticPresets(root);
  } catch (e) {
    errors.push(`cosmetic presets: ${e.message}`);
  }
  const presetSlotById = new Map();
  const expectedByGroup = { fxBoost: 0, fxCombat: 0, fxAura: 0, weapon: 0 };
  for (const preset of presets) {
    presetSlotById.set(preset.id, preset.slot);
    if (Object.prototype.hasOwnProperty.call(expectedByGroup, preset.slot)) expectedByGroup[preset.slot]++;
  }
  const mappedByGroup = { fxBoost: 0, fxCombat: 0, fxAura: 0, weapon: 0 };
  const mappedIds = new Set();
  const seenSourceIds = new Set();
  for (const entry of entries) {
    if (entry.layer !== 'cosmetic') continue;
    const sourceId = typeof entry.sourceId === 'string' ? entry.sourceId : '';
    if (Object.prototype.hasOwnProperty.call(mappedByGroup, entry.group)) {
      if (!presetSlotById.has(sourceId)) {
        if (sourceId) errors.push(`cosmetic ${entry.id || '?'}: sourceId '${sourceId}' is not a preset in src/engine/cosmetics.js`);
      } else if (presetSlotById.get(sourceId) !== entry.group) {
        errors.push(`cosmetic ${entry.id || '?'}: preset '${sourceId}' belongs to slot '${presetSlotById.get(sourceId)}', not '${entry.group}'`);
      } else {
        const key = `${entry.group}:${sourceId}`;
        if (seenSourceIds.has(key)) {
          errors.push(`cosmetic ${entry.id || '?'}: duplicate mapping for preset '${sourceId}' in ${entry.group}`);
        } else {
          seenSourceIds.add(key);
          mappedIds.add(sourceId);
          mappedByGroup[entry.group]++;
        }
      }
    }
  }
  for (const preset of presets) {
    if (!mappedIds.has(preset.id)) {
      errors.push(`cosmetic preset ${preset.slot}/${preset.id} is not mapped by any catalog entry`);
    }
  }
  summary.cosmeticPresets = {
    expected: presets.length,
    mapped: mappedIds.size,
    byGroup: Object.keys(expectedByGroup).reduce((acc, slot) => {
      acc[slot] = { expected: expectedByGroup[slot], mapped: mappedByGroup[slot] };
      return acc;
    }, {}),
  };

  // Map atmosphere coverage (exact IDs).
  const idSet = new Set(entries.map(e => e.id).filter(id => typeof id === 'string'));
  let mappedAtmosphere = 0;
  for (const id of MAP_ATMOSPHERE_IDS) {
    if (idSet.has(id)) {
      mappedAtmosphere++;
    } else {
      errors.push(`maps atmosphere: missing required entry '${id}'`);
    }
  }
  summary.mapsAtmosphere = { expected: MAP_ATMOSPHERE_IDS.length, mapped: mappedAtmosphere };

  // On-disk snapshot validation + freshness warning.
  let snapshot = null;
  try {
    snapshot = readDiskSnapshot(root);
  } catch (e) {
    errors.push(`snapshot: ${e.message}`);
  }
  if (snapshot === null) {
    if (!errors.some(err => err.startsWith('snapshot:'))) {
      errors.push(`snapshot: missing ${SNAPSHOT_REL}`);
    }
  } else {
    const snapEntries = snapshot.entries && typeof snapshot.entries === 'object' ? snapshot.entries : {};
    const ids = Object.keys(snapEntries);
    let okCount = 0;
    const failed = [];
    for (const id of ids) {
      const entry = snapEntries[id];
      if (entry && entry.validation && entry.validation.ok === true) okCount++;
      else failed.push(id);
    }
    if (failed.length > 0) {
      const preview = failed.slice(0, 6).join(', ') + (failed.length > 6 ? ', ...' : '');
      errors.push(`snapshot: ${failed.length} entries have validation.ok !== true (${preview})`);
    }
    summary.snapshot = {
      exists: true,
      entries: ids.length,
      ok: okCount,
      failed: failed.length,
      stale: null,
      fingerprint: typeof snapshot.fingerprint === 'string' ? snapshot.fingerprint : null,
    };
    try {
      const temp = buildSnapshot(root);
      const canonicalTemp = canonicalizeSnapshot(temp);
      const canonicalDisk = canonicalizeSnapshot(snapshot);
      const same = canonicalTemp === canonicalDisk && temp.fingerprint === snapshot.fingerprint;
      summary.snapshot.stale = !same;
      summary.snapshot.tempFingerprint = temp.fingerprint;
      if (!same) {
        warnings.push(`snapshot is stale (disk ${snapshot.fingerprint || 'no fingerprint'} vs current ${temp.fingerprint}); run node build.mjs`);
      }
    } catch (e) {
      summary.snapshot.stale = null;
      summary.snapshot.error = e && e.message ? e.message : String(e);
      warnings.push(`unable to build temp snapshot for freshness check: ${summary.snapshot.error}`);
    }
  }

  const cleanErrors = dedupe(errors);
  return {
    ok: cleanErrors.length === 0,
    errors: cleanErrors,
    warnings: dedupe(warnings),
    summary,
  };
}

function formatSummary(report) {
  const { summary } = report;
  const lines = [];
  lines.push('workbench check');
  lines.push(`entries: ${summary.entries}`);
  lines.push(`layers: ${LAYERS.map(l => `${l}=${summary.layers[l]}`).join(' ')}`);
  lines.push(`anchors: ${summary.anchors.valid} valid, ${summary.anchors.failed} failed (${summary.anchors.total} total)`);
  const groupKeys = Object.keys(summary.cosmeticPresets.byGroup || {});
  const groupText = groupKeys.map(slot => {
    const g = summary.cosmeticPresets.byGroup[slot];
    return `${slot} ${g.mapped}/${g.expected}`;
  }).join(', ');
  lines.push(`cosmetic presets: ${summary.cosmeticPresets.mapped}/${summary.cosmeticPresets.expected} mapped${groupText ? ` (${groupText})` : ''}`);
  lines.push(`maps atmosphere: ${summary.mapsAtmosphere.mapped}/${summary.mapsAtmosphere.expected}`);
  const stageLayerText = LAYERS.map(l => `${l}=${summary.stages.layers[l]}`).join(' ');
  lines.push(`stages: ${summary.stages.valid}/${summary.stages.live} live staged (${stageLayerText})`);
  const plateLayerText = LAYERS.map(l => `${l}=${summary.plates.layers[l]}`).join(' ');
  lines.push(`plates: ${summary.plates.valid}/${summary.plates.live} live plated (${plateLayerText})`);
  if (!summary.snapshot.exists) {
    lines.push('snapshot: missing');
  } else {
    const staleText = summary.snapshot.stale === null ? 'unknown' : (summary.snapshot.stale ? 'stale' : 'fresh');
    lines.push(`snapshot: ${summary.snapshot.entries} entries, ${summary.snapshot.ok} ok, ${summary.snapshot.failed} failed, ${staleText}`);
  }
  if (report.warnings.length > 0) {
    lines.push(`warnings (${report.warnings.length}):`);
    for (const warning of report.warnings) lines.push(`  - ${warning}`);
  }
  if (report.errors.length > 0) {
    lines.push(`errors (${report.errors.length}):`);
    for (const error of report.errors) lines.push(`  - ${error}`);
  }
  lines.push(report.ok ? 'result: OK' : 'result: FAILED');
  return lines.join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const rootArg = process.argv[2] && !process.argv[2].startsWith('-') ? path.resolve(process.argv[2]) : defaultRoot;
  const report = runCheck(rootArg);
  console.log(formatSummary(report));
  process.exitCode = report.ok ? 0 : 1;
}
