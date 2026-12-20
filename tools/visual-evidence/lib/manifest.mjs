// Versioned visual-evidence manifest (schema v2, append-only releases).
// Release entries keep paths relative to the evidence output root so assets can
// live in the legacy root layout (r0001) or under releases/rNNNN/ (r0002+).

import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson } from './browser.mjs';

export const SCHEMA_VERSION = 2;
export const DEFAULT_OUT_REL = 'artifacts/visual-evidence';
export const BASELINE_COMMIT_FALLBACK = '2839d85';
export const DEFAULT_LABEL = 'VFX 升级完成（基线对照）';

export function manifestFile(outRoot) {
  return path.join(outRoot, 'manifest.json');
}

export function normalizeRel(p) {
  return String(p == null ? '' : p).replace(/\\/g, '/').replace(/^\.\//, '');
}

export function escapeHtml(val) {
  return String(val == null ? '' : val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function loadRawManifest(outRoot) {
  return readJson(manifestFile(outRoot), null);
}

function releaseIdNumber(id) {
  const m = /^r(\d+)$/.exec(String(id || ''));
  return m ? Number(m[1]) : 0;
}

export function nextReleaseId(releases) {
  let max = 0;
  for (const rel of releases || []) max = Math.max(max, releaseIdNumber(rel && rel.id));
  return 'r' + String(max + 1).padStart(4, '0');
}

function normalizeReviewItems(reviews) {
  if (!reviews || !Array.isArray(reviews.items)) return reviews || { generatedAt: null, note: '', items: [] };
  return {
    ...reviews,
    items: reviews.items.map(it => {
      if (!it || !it.out) return it;
      const out = normalizeRel(it.out);
      return out.startsWith('reviews/') ? it : { ...it, out: 'reviews/' + out };
    }),
  };
}

// Find the newest archived after asset for a stage/map pair/sequence so the
// next release can inherit it as its before without copying old files.
export function findPreviousAfter(manifest, category, id) {
  const releases = (manifest && manifest.releases) || [];
  for (let i = releases.length - 1; i >= 0; i--) {
    const rel = releases[i];
    let asset = null;
    if (category === 'stages') asset = rel.stages && rel.stages.shots && rel.stages.shots[id] && rel.stages.shots[id].after;
    else if (category === 'mapPairs') asset = rel.mapPairs && rel.mapPairs.pairs && rel.mapPairs.pairs[id] && rel.mapPairs.pairs[id].after;
    else if (category === 'sequences') asset = rel.sequences && rel.sequences.items && rel.sequences.items[id] && rel.sequences.items[id].after;
    if (!asset) continue;
    const usable = category === 'sequences' ? Boolean(asset.contactPng || asset.dir) : Boolean(asset.file);
    if (usable) return { ...asset, inheritedFrom: rel.id };
  }
  return null;
}

// Convert a legacy v1 manifest (single before/after set at root) to schema v2
// without moving or rewriting any image/frame files.
export function migrateManifestData(raw) {
  if (!raw) return { changed: false, manifest: null };
  const normalizedReviews = normalizeReviewItems(raw.reviews);
  if (raw.schema === SCHEMA_VERSION && Array.isArray(raw.releases)) {
    const changed = JSON.stringify(normalizedReviews) !== JSON.stringify(raw.reviews || null);
    return { changed, manifest: changed ? { ...raw, reviews: normalizedReviews } : raw };
  }
  const generatedAt = raw.generatedAt || new Date().toISOString();
  const baseline = (raw.commits && raw.commits.baseline) || BASELINE_COMMIT_FALLBACK;
  const current = (raw.commits && raw.commits.current) || 'unknown';
  const release = {
    id: 'r0001',
    label: DEFAULT_LABEL,
    createdAt: generatedAt,
    legacy: true,
    from: { commit: baseline, label: '升级前基线 ' + baseline },
    to: { commit: current, label: 'VFX 升级 ' + current, dirty: false },
    notes: [
      '由旧版 v1 证据清单迁移，保留原始文件布局（stages/、maps/、sequences/、reviews/）。',
      '初始版本：基线构建 ' + baseline + ' 对照 VFX 升级构建 ' + current + '。',
    ],
    scope: {
      kind: 'baseline',
      fullSweep: true,
      affectedEntries: [],
      capturedStages: Object.keys((raw.stages && raw.stages.shots) || {}),
      capturedPairs: Object.keys((raw.mapPairs && raw.mapPairs.pairs) || {}),
      capturedSequences: Object.keys((raw.sequences && raw.sequences.items) || {}),
      genericEntries: [],
    },
    stages: raw.stages || { specs: [], shots: {} },
    mapPairs: raw.mapPairs || { scenarios: [], pairs: {} },
    sequences: raw.sequences || { items: {} },
  };
  const manifest = {
    schema: SCHEMA_VERSION,
    generatedAt,
    baselineCommit: baseline,
    currentCommit: current,
    currentRelease: release.id,
    releases: [release],
    reviews: normalizedReviews,
  };
  syncTopLevel(manifest);
  return { changed: true, manifest };
}

export function migrateManifest(outRoot) {
  const raw = loadRawManifest(outRoot);
  if (!raw) {
    const manifest = {
      schema: SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      baselineCommit: null,
      currentCommit: null,
      currentRelease: null,
      releases: [],
      reviews: { generatedAt: null, note: '', items: [] },
    };
    return { changed: false, manifest, existed: false };
  }
  const res = migrateManifestData(raw);
  if (res.changed) writeJson(manifestFile(outRoot), res.manifest);
  return { ...res, existed: true };
}

export function syncTopLevel(manifest) {
  manifest.schema = SCHEMA_VERSION;
  const releases = Array.isArray(manifest.releases) ? manifest.releases : [];
  const latest = releases.at(-1) || null;
  const first = releases[0] || null;
  manifest.baselineCommit = first ? first.from?.commit || null : null;
  manifest.currentCommit = latest ? latest.to?.commit || null : null;
  manifest.currentRelease = latest ? latest.id : null;
  manifest.generatedAt = latest ? latest.updatedAt || latest.createdAt || manifest.generatedAt : manifest.generatedAt;
  if (latest) {
    manifest.commits = {
      baseline: manifest.baselineCommit,
      current: manifest.currentCommit,
      headAtCapture: latest.to?.commit || null,
    };
    manifest.stages = latest.stages || { specs: [], shots: {} };
    manifest.mapPairs = latest.mapPairs || { scenarios: [], pairs: {} };
    manifest.sequences = latest.sequences || { items: {} };
  }
  return manifest;
}

export function createRelease(manifest, opts = {}) {
  const releases = manifest.releases || [];
  const prev = releases.at(-1) || null;
  const id = opts.id || nextReleaseId(releases);
  const now = new Date().toISOString();
  const from = opts.from || (prev
    ? { commit: prev.to?.commit || 'unknown', label: prev.to?.label || ('上一版 ' + (prev.to?.commit || '')), dirty: Boolean(prev.to && prev.to.dirty), releaseId: prev.id }
    : { commit: opts.baseline || BASELINE_COMMIT_FALLBACK, label: '升级前基线 ' + (opts.baseline || BASELINE_COMMIT_FALLBACK) });
  const to = opts.to || { commit: 'unknown', label: '当前构建', dirty: false };
  return {
    id,
    label: opts.label || ('VFX 更新 ' + now.slice(0, 10)),
    createdAt: now,
    updatedAt: now,
    legacy: false,
    from,
    to,
    notes: Array.isArray(opts.notes) ? opts.notes : [],
    scope: opts.scope || {
      kind: opts.fullSweep ? 'full' : 'incremental',
      fullSweep: !!opts.fullSweep,
      affectedEntries: [],
      capturedStages: [],
      capturedPairs: [],
      capturedSequences: [],
      genericEntries: [],
    },
    stages: opts.stages || { specs: [], shots: {} },
    mapPairs: opts.mapPairs || { scenarios: [], pairs: {} },
    sequences: opts.sequences || { items: {} },
  };
}

export function releaseAssetDirRel(manifest, prevLegacy = true) {
  const id = nextReleaseId(manifest.releases || []);
  // Legacy r0001 assets live at the evidence root; every new release gets its own immutable folder.
  if (!manifest.releases || !manifest.releases.length) return '.';
  return prevLegacy ? 'releases/' + id : 'releases/' + id;
}

export function resolveOutPath(outRoot, rel) {
  return path.join(outRoot, ...normalizeRel(rel).split('/'));
}

function collectReleaseFiles(manifest) {
  const files = [];
  const add = (rel, kind) => { if (rel) files.push({ rel: normalizeRel(rel), kind }); };
  for (const rel of manifest.releases || []) {
    const stages = rel.stages || {};
    for (const [id, pair] of Object.entries(stages.shots || {})) {
      if (pair && pair.before) add(pair.before.file, `${rel.id}:stage:${id}:before`);
      if (pair && pair.after) add(pair.after.file, `${rel.id}:stage:${id}:after`);
    }
    const pairs = rel.mapPairs || {};
    for (const [id, pair] of Object.entries(pairs.pairs || {})) {
      if (pair && pair.before) add(pair.before.file, `${rel.id}:pair:${id}:before`);
      if (pair && pair.after) add(pair.after.file, `${rel.id}:pair:${id}:after`);
    }
    const seqs = rel.sequences || {};
    for (const [id, byKey] of Object.entries(seqs.items || {})) {
      for (const key of ['before', 'after']) {
        const it = byKey && byKey[key];
        if (!it) continue;
        add(it.contactPng, `${rel.id}:seq:${id}:${key}:contactPng`);
        add(it.contactHtml, `${rel.id}:seq:${id}:${key}:contactHtml`);
        add(it.playerHtml, `${rel.id}:seq:${id}:${key}:playerHtml`);
        add(it.metaJson, `${rel.id}:seq:${id}:${key}:metaJson`);
      }
    }
  }
  for (const r of (manifest.reviews && manifest.reviews.items) || []) add(r.out, 'review:' + r.out);
  return files;
}

// Verify every manifest asset exists, every sequence frame exists, and index links resolve.
export function verifyEvidence(outRoot, manifest) {
  const errors = [];
  const warnings = [];
  const seen = new Set();
  const files = collectReleaseFiles(manifest);
  for (const f of files) {
    if (!f.rel || seen.has(f.rel)) continue;
    seen.add(f.rel);
    const abs = resolveOutPath(outRoot, f.rel);
    if (!fs.existsSync(abs)) errors.push(`missing ${f.kind}: ${f.rel}`);
  }
  // Sequence frames listed in meta.json must exist next to meta.json.
  for (const rel of manifest.releases || []) {
    for (const [id, byKey] of Object.entries((rel.sequences && rel.sequences.items) || {})) {
      for (const key of ['before', 'after']) {
        const it = byKey && byKey[key];
        if (!it || !it.metaJson) continue;
        const metaAbs = resolveOutPath(outRoot, it.metaJson);
        if (!fs.existsSync(metaAbs)) continue;
        let meta;
        try { meta = JSON.parse(fs.readFileSync(metaAbs, 'utf8')); } catch (e) {
          errors.push(`invalid meta.json ${it.metaJson}: ${e.message}`);
          continue;
        }
        const dirAbs = path.dirname(metaAbs);
        for (const fr of meta.frames || []) {
          if (!fs.existsSync(path.join(dirAbs, fr.file))) {
            errors.push(`missing ${rel.id}:seq:${id}:${key}:frame ${it.metaJson} -> ${fr.file}`);
          }
        }
      }
    }
  }
  const indexPath = path.join(outRoot, 'index.html');
  if (!fs.existsSync(indexPath)) {
    errors.push('missing index.html');
  } else {
    const html = fs.readFileSync(indexPath, 'utf8');
    const re = /\b(?:src|href)="([^"#][^"]*)"/g;
    let m;
    const linked = new Set();
    while ((m = re.exec(html))) {
      const raw = m[1];
      if (/^(?:https?:|data:|mailto:)/i.test(raw)) continue;
      const rel = normalizeRel(decodeURIComponent(raw.split('?')[0].split('#')[0]));
      if (!rel) continue;
      linked.add(rel);
      if (!fs.existsSync(resolveOutPath(outRoot, rel))) errors.push(`index link missing: ${rel}`);
    }
    for (const relId of manifest.releases || []) {
      if (!html.includes(`data-release-pane="${escapeHtml(relId.id)}"`) && !html.includes(`data-release-pane="${relId.id}"`)) {
        errors.push(`index missing release pane: ${relId.id}`);
      }
    }
    for (const rel of manifest.releases || []) {
      const stages = Object.entries((rel.stages && rel.stages.shots) || {});
      for (const [id, pair] of stages) {
        if (pair && pair.after && pair.after.file && !linked.has(normalizeRel(pair.after.file))) warnings.push(`index does not link ${rel.id} stage ${id} after`);
      }
    }
  }
  return { ok: errors.length === 0, errors, warnings, checkedFiles: files.length, linkedFiles: seen.size };
}

export function describeManifest(manifest) {
  const lines = [];
  lines.push(`schema v${manifest.schema} · ${manifest.releases?.length || 0} release(s) · current=${manifest.currentRelease || '-'}`);
  for (const r of manifest.releases || []) {
    const stages = Object.keys((r.stages && r.stages.shots) || {}).length;
    const pairs = Object.keys((r.mapPairs && r.mapPairs.pairs) || {}).length;
    const seqs = Object.keys((r.sequences && r.sequences.items) || {}).length;
    lines.push(`  ${r.id} [${r.createdAt?.slice(0, 10) || '-'}] ${r.from?.commit || '?'} → ${r.to?.commit || '?'}${r.to?.dirty ? ' (dirty)' : ''} · ${r.label || ''} · stages=${stages} pairs=${pairs} seqs=${seqs}`);
  }
  return lines.join('\n');
}
