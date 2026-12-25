// Versioned visual-evidence manifest (schema v2, append-only releases).
// Release entries keep paths relative to the evidence output root so assets can
// live in the legacy root layout (r0001) or under releases/rNNNN/ (r0002+).

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readJson, writeJson } from './browser.mjs';
import { SEQ_SPECS } from './scenarios.mjs';

export const SCHEMA_VERSION = 2;
export const DEFAULT_OUT_REL = 'artifacts/visual-evidence';
export const DEFAULT_CATALOG_REL = 'tools/workbench/data/vfx.catalog.json';
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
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

// ---------------------------------------------------------------------------
// Catalog helpers (single source of truth for grouping, placeholder reasons,
// and exact per-release coverage)
// ---------------------------------------------------------------------------
export const CATALOG_CATEGORY_ORDER = ['boost', 'weapon', 'combat', 'aura', 'fx', 'post', 'env', 'ui'];

const CATALOG_CATEGORY_LABELS = {
  boost: '氮气预设 fxBoost',
  weapon: '武器预设 weapon',
  combat: '战斗预设 fxCombat',
  aura: '光环预设 fxAura',
  fx: '特效模板 fx',
  post: '后处理 post',
  env: '环境氛围 env',
  ui: '界面动效 ui',
};

export function catalogCategoryInfo(entry) {
  const id = String((entry && entry.id) || '');
  let key = '';
  if (entry && entry.layer === 'cosmetic') {
    if (id.startsWith('cos.boost.')) key = 'boost';
    else if (id.startsWith('cos.weapon.')) key = 'weapon';
    else if (id.startsWith('cos.combat.')) key = 'combat';
    else if (id.startsWith('cos.aura.')) key = 'aura';
    else key = 'cosmetic';
  } else {
    key = (entry && entry.layer) || 'other';
  }
  const label = CATALOG_CATEGORY_LABELS[key] || (entry && entry.layer === 'cosmetic' ? '其他预设 cosmetic' : `其他 ${key}`);
  return { key, label };
}

// Explicit placeholder reason from the catalog. image-only entries are only
// exempted from live capture when this returns a non-empty explanation.
export function imageOnlyReason(entry) {
  if (!entry || !entry.preview || entry.preview.mode !== 'image-only') return '';
  const p = entry.preview;
  const candidates = [
    p.reason, p.imageOnlyReason, p.note, p.description,
    entry.imageOnlyReason, entry.placeholderReason, entry.reason,
    entry.notes, entry.note,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return '';
}

export function loadDefaultCatalog(root = REPO_ROOT) {
  const file = path.join(root, ...DEFAULT_CATALOG_REL.split('/'));
  const data = readJson(file, null);
  if (data && Array.isArray(data.entries)) return data;
  return { schemaVersion: 1, entries: [] };
}

// Exact coverage of one release: only exact catalog IDs genuinely present in
// captured stage/map/sequence artifacts count. Prefix rules are never used, and
// cosmetic presets may only be covered by their own dedicated stage card.
export function collectReleaseCoverage(rel, catalog) {
  const entries = (catalog && Array.isArray(catalog.entries)) ? catalog.entries : [];
  const byId = new Map(entries.filter(e => e && e.id).map(e => [e.id, e]));
  const captured = {};
  const sources = {};
  const add = (id, cardId, kind) => {
    if (!id || !byId.has(id)) return;
    const entry = byId.get(id);
    if (kind !== 'stage' && entry.layer === 'cosmetic') return;
    if (!captured[id]) {
      captured[id] = cardId;
      sources[id] = { kind, cardId };
    }
  };

  const stages = rel && rel.stages ? rel.stages : {};
  const specs = Array.isArray(stages.specs) ? stages.specs : [];
  const shots = stages.shots || {};
  const seenSpecs = new Set();
  for (const spec of specs) {
    if (!spec || !spec.id) continue;
    const shot = shots[spec.id];
    if (!shot || (!shot.before && !shot.after)) continue;
    seenSpecs.add(spec.id);
    const target = spec.entryId || spec.target || String(spec.id).replace(/^(?:pilot-[a-z]+__|batch\d+__|preset__|auto__)/i, '');
    add(target, spec.id, 'stage');
  }
  for (const [id, shot] of Object.entries(shots)) {
    if (seenSpecs.has(id) || !shot || (!shot.before && !shot.after)) continue;
    const target = id.startsWith('auto__') ? id.slice(6) : id;
    if (byId.has(target)) add(target, id, 'stage');
  }

  const pairs = rel && rel.mapPairs ? rel.mapPairs : {};
  const scenarioMap = new Map();
  for (const sc of (pairs.scenarios || [])) if (sc && sc.id) scenarioMap.set(sc.id, sc);
  for (const [id, pair] of Object.entries(pairs.pairs || {})) {
    if (!pair || (!pair.before && !pair.after)) continue;
    const sc = scenarioMap.get(id) || {};
    const exact = sc.covers && Array.isArray(sc.covers.exact) ? sc.covers.exact : [];
    for (const entryId of exact) add(entryId, id, 'map');
  }

  const seqs = rel && rel.sequences ? rel.sequences : {};
  const seqSpecs = new Map(SEQ_SPECS.map(s => [s.id, s]));
  for (const [id, byKey] of Object.entries(seqs.items || {})) {
    if (!byKey || (!byKey.before && !byKey.after)) continue;
    const spec = seqSpecs.get(id);
    if (spec && spec.target) add(spec.target, id, 'seq');
  }

  return { captured, sources, coveredIds: Object.keys(captured), catalogTotal: entries.length };
}

function normalizeCommitString(c) {
  return String(c == null ? '' : c).replace(/\s+dirty\s*$/i, '').trim();
}

function readGitHead(repoRoot) {
  try {
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const st = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { commit, dirty: st.trim().length > 0, ok: true };
  } catch {
    return { commit: '', dirty: false, ok: false };
  }
}

function checkFreshness(manifest, options, errors) {
  if (options.skipFresh) return;
  const releases = manifest.releases || [];
  const latest = releases.at(-1) || null;
  if (!latest) {
    errors.push('stale visual evidence: manifest has no releases to verify against HEAD');
    return;
  }
  const latestRaw = latest.to && latest.to.commit != null ? String(latest.to.commit) : '';
  const latestCommit = normalizeCommitString(latestRaw);
  const relDirty = Boolean(latest.to && latest.to.dirty) || /\bdirty\s*$/i.test(latestRaw);
  let headCommit = '';
  let headDirty = false;
  if (options.headCommit != null) {
    headCommit = normalizeCommitString(options.headCommit);
    headDirty = Boolean(options.dirty);
  } else {
    const info = options.headInfo || readGitHead(options.repoRoot || REPO_ROOT);
    headCommit = normalizeCommitString(info && info.commit);
    headDirty = Boolean(info && info.dirty);
    if (!info || !info.ok || !headCommit) {
      errors.push(`stale visual evidence: cannot resolve repository HEAD under ${options.repoRoot || REPO_ROOT} (latest release ${latest.id} to.commit=${latestCommit || '?'})`);
    }
  }
  const topCommit = normalizeCommitString(manifest.currentCommit);
  if (!latestCommit || latestCommit === 'unknown') {
    errors.push(`stale visual evidence: latest release ${latest.id} to.commit is missing/unknown (HEAD=${headCommit || '?'})`);
  } else if (headCommit && latestCommit !== headCommit) {
    errors.push(`stale visual evidence: latest release ${latest.id} to.commit=${latestCommit} does not match repository HEAD=${headCommit} (manifest.currentCommit=${topCommit || '-'})`);
  }
  if (topCommit !== latestCommit) {
    errors.push(`manifest currentCommit mismatch: manifest.currentCommit=${topCommit || '-'} does not match latest release ${latest.id} to.commit=${latestCommit || '-'} (HEAD=${headCommit || '-'})`);
  }
  if (relDirty || headDirty) {
    errors.push(`stale visual evidence: dirty tree — latest release ${latest.id} to.commit=${latestCommit || '?'} (release dirty=${relDirty}) vs HEAD=${headCommit || '?'} (worktree dirty=${headDirty}); re-run visual:update on a clean commit`);
  }
}

function resolveCatalogForVerify(options) {
  if (options.catalog) return options.catalog;
  if (options.catalogPath) {
    const data = readJson(options.catalogPath, null);
    if (data && Array.isArray(data.entries)) return data;
    return null;
  }
  return loadDefaultCatalog(options.repoRoot || REPO_ROOT);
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

// Verify every manifest asset exists, every sequence frame exists, index links
// resolve, the latest release is fresh (matches HEAD / currentCommit / clean),
// that it exactly covers every live catalog entry (image-only requires an
// explicit reason), and that index.html embeds the full catalog.
export function verifyEvidence(outRoot, manifest, options = {}) {
  const errors = [];
  const warnings = [];
  const seen = new Set();
  const files = collectReleaseFiles(manifest);

  checkFreshness(manifest, options, errors);

  const catalog = resolveCatalogForVerify(options);
  const latest = (manifest.releases || []).at(-1) || null;
  let coverage = null;
  const liveTotal = catalog ? catalog.entries.filter(e => e && e.preview && e.preview.mode === 'live').length : 0;
  const imageOnlyEntries = catalog ? catalog.entries.filter(e => e && e.preview && e.preview.mode === 'image-only') : [];
  if (!catalog) {
    errors.push('verify: catalog could not be loaded for coverage check');
  } else if (!options.skipCoverage) {
    if (!latest) {
      errors.push('verify: manifest has no latest release for catalog coverage check');
    } else {
      coverage = collectReleaseCoverage(latest, catalog);
      const missingLive = [];
      const missingReason = [];
      for (const entry of catalog.entries) {
        if (!entry || !entry.id) continue;
        const mode = entry.preview && entry.preview.mode;
        if (mode === 'live') {
          if (!coverage.captured[entry.id]) missingLive.push(entry.id);
        } else if (mode === 'image-only') {
          if (!imageOnlyReason(entry)) missingReason.push(entry.id);
        }
      }
      if (missingLive.length) {
        errors.push(`latest release ${latest.id} missing exact coverage for live catalog entries (${missingLive.length}): ${missingLive.join(', ')}`);
      }
      if (missingReason.length) {
        errors.push(`image-only catalog entries missing explicit reason (${missingReason.length}): ${missingReason.join(', ')}`);
      }
    }
  }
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
    if (catalog) {
      const missingIndexIds = [];
      for (const entry of catalog.entries) {
        if (!entry || !entry.id) continue;
        if (!html.includes(`data-catalog-id="${escapeHtml(entry.id)}"`)) missingIndexIds.push(entry.id);
      }
      if (missingIndexIds.length) {
        errors.push(`index catalog section missing catalog entries (${missingIndexIds.length}): ${missingIndexIds.join(', ')}`);
      }
      for (const entry of imageOnlyEntries) {
        const reason = imageOnlyReason(entry);
        if (!reason) continue;
        const marker = `data-catalog-id="${escapeHtml(entry.id)}"`;
        const pos = html.indexOf(marker);
        if (pos < 0) continue;
        const end = html.indexOf('</li>', pos);
        const chunk = html.slice(pos, end < 0 ? pos + 4000 : end);
        if (!chunk.includes('data-catalog-status="placeholder"') || !chunk.includes(escapeHtml(reason))) {
          errors.push(`index catalog image-only entry not marked placeholder+reason: ${entry.id}`);
        }
      }
    }
  }
  const coverageSummary = coverage ? {
    liveTotal,
    captured: coverage.coveredIds.length,
    missingLive: Math.max(0, liveTotal - catalog.entries.filter(e => e.preview && e.preview.mode === 'live' && coverage.captured[e.id]).length),
    imageOnly: imageOnlyEntries.length,
  } : null;
  return { ok: errors.length === 0, errors, warnings, checkedFiles: files.length, linkedFiles: seen.size, coverage: coverageSummary };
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
