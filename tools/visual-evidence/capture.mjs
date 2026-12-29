#!/usr/bin/env node
// Tracked visual-evidence generator for Road Rash's VFX work panel.
// Zero dependencies: Node.js 22+ and Chrome (CHROME_PATH override supported).
//
// Usage:
//   node tools/visual-evidence/capture.mjs update [--all] [--entries id,id] [--label text]
//                                                   [--from ref] [--no-generic] [--dry-run] [--out dir]
//   node tools/visual-evidence/capture.mjs all [same options as update --all]
//   node tools/visual-evidence/capture.mjs index [--out dir]
//   node tools/visual-evidence/capture.mjs verify [--out dir]
//   node tools/visual-evidence/capture.mjs migrate [--out dir]
//   node tools/visual-evidence/capture.mjs list [--out dir]

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_OUT_REL,
  manifestFile,
  migrateManifestData,
  migrateManifest,
  loadRawManifest,
  nextReleaseId,
  createRelease,
  syncTopLevel,
  verifyEvidence,
  describeManifest,
  findPreviousAfter,
} from './lib/manifest.mjs';
import { writeJson } from './lib/browser.mjs';
import {
  detectAffectedEntries,
  loadCatalog,
  planCapture,
  summarizePlan,
  parseEntriesArg,
  assertCatalogEntryExists,
  getHeadInfo,
} from './lib/detect.mjs';
import { openBrowser } from './lib/browser.mjs';
import { captureStages, captureRacePairs, captureSequences, captureGenericStage } from './lib/capture.mjs';
import { writeIndex } from './lib/index-render.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CURRENT_HTML = path.resolve(ROOT, 'Road Rash.html');

function usage() {
  return [
    'Visual evidence generator (tracked tool, zero dependencies)',
    '',
    'Usage:',
    '  node tools/visual-evidence/capture.mjs update [options]   # auto-detect changes, append a release',
    '  node tools/visual-evidence/capture.mjs all [options]      # alias: update --all (full sweep)',
    '  node tools/visual-evidence/capture.mjs index [--out dir] # rebuild index.html only',
    '  node tools/visual-evidence/capture.mjs verify [--out dir]# verify manifest/index/frame files',
    '  node tools/visual-evidence/capture.mjs migrate [--out dir]# migrate v1 manifest to schema v2',
    '  node tools/visual-evidence/capture.mjs list [--out dir]   # list archived releases',
    '',
    'Options:',
    '  --all                 capture every configured scenario + generic live catalog stages',
    '  --entries a,b         explicitly capture catalog entries (bypasses git diff detection)',
    '  --label <text>        release label (default: "VFX 更新 YYYY-MM-DD")',
    '  --from <ref>          git ref to compare against (default: previous release.to.commit)',
    '  --no-generic          skip generic catalog-stage captures (configured scenarios only)',
    '  --dry-run             print plan without writing/capturing',
    '  --out <dir>           evidence output dir (default: artifacts/visual-evidence)',
  ].join('\n');
}

function parseArgs(argv) {
  const opts = {
    mode: 'update', all: false, entries: null, label: '', from: '', noGeneric: false,
    dryRun: false, out: '', help: false,
  };
  const args = argv.slice(2);
  let i = 0;
  if (args.length && !args[0].startsWith('-')) {
    opts.mode = args[0];
    i = 1;
  }
  for (; i < args.length; i++) {
    const a = args[i];
    if (a === '--all' || a === '--full') opts.all = true;
    else if (a === '--no-generic' || a === '--configured-only') opts.noGeneric = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--entries') { opts.entries = parseEntriesArg(args[++i]); }
    else if (a.startsWith('--entries=')) { opts.entries = parseEntriesArg(a.slice('--entries='.length)); }
    else if (a === '--label') { opts.label = args[++i] || ''; }
    else if (a.startsWith('--label=')) { opts.label = a.slice('--label='.length); }
    else if (a === '--from') { opts.from = args[++i] || ''; }
    else if (a.startsWith('--from=')) { opts.from = a.slice('--from='.length); }
    else if (a === '--out') { opts.out = args[++i] || ''; }
    else if (a.startsWith('--out=')) { opts.out = a.slice('--out='.length); }
    else throw new Error('unknown option: ' + a + '\n' + usage());
  }
  if (opts.mode === 'all') { opts.mode = 'update'; opts.all = true; }
  return opts;
}

function outRootFor(opts) {
  return opts.out ? path.resolve(ROOT, opts.out) : path.join(ROOT, DEFAULT_OUT_REL);
}

function loadManifestForReadOrWrite(outRoot) {
  const raw = loadRawManifest(outRoot);
  if (!raw) return { manifest: null, migrated: false, hadRaw: false };
  const res = migrateManifestData(raw);
  return { manifest: res.manifest, migrated: res.changed, hadRaw: true };
}

function buildFromMeta(prev, fromRefOverride) {
  if (fromRefOverride) {
    return { commit: fromRefOverride, label: prev ? (prev.label || ('上一版 ' + prev.id)) : ('基线 ' + fromRefOverride), dirty: false, releaseId: prev ? prev.id : null };
  }
  if (prev) {
    return {
      commit: prev.to && prev.to.commit || 'unknown',
      label: prev.to && prev.to.label ? prev.to.label : (prev.label || ('上一版 ' + prev.id)),
      dirty: !!(prev.to && prev.to.dirty),
      releaseId: prev.id,
    };
  }
  return { commit: 'no-previous-release', label: '无上一版归档', dirty: false, releaseId: null };
}

function preflightFullCapture() {
  // A full release is the reproducibility record for HEAD: rebuild the tracked
  // bundle from the current source, then refuse to capture from a dirty tree or
  // a bundle that differs from the committed build output.
  const build = spawnSync(process.execPath, ['build.mjs'], { cwd: ROOT, encoding: 'utf8' });
  if (build.status !== 0) {
    const detail = (build.stderr || build.stdout || '').trim().slice(0, 1200);
    throw new Error(`full capture preflight: node build.mjs failed (status=${build.status}): ${detail}`);
  }
  const status = spawnSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: ROOT, encoding: 'utf8' });
  if (status.status !== 0) throw new Error('full capture preflight: git status failed: ' + (status.stderr || '').trim());
  const dirty = (status.stdout || '').trim();
  if (dirty) {
    throw new Error('full capture preflight: tracked tree is dirty; commit the fixes first so the release matches HEAD:\n' + dirty);
  }
  const diff = spawnSync('git', ['diff', '--exit-code', 'HEAD', '--', 'Road Rash.html'], { cwd: ROOT, encoding: 'utf8' });
  if (diff.status !== 0) {
    throw new Error('full capture preflight: Road Rash.html differs from HEAD after build; commit or rebuild before capture');
  }
  console.log('[preflight] node build.mjs ok; tracked tree clean; Road Rash.html matches HEAD');
}

async function recordUpdate(opts) {
  if (opts.all && !opts.dryRun) preflightFullCapture();
  const outRoot = outRootFor(opts);
  const rawInfo = loadManifestForReadOrWrite(outRoot);
  if (rawInfo.migrated && !opts.dryRun) {
    const m = migrateManifest(outRoot);
    console.log('[migrate] upgraded legacy v1 manifest to schema v2 (' + (m.manifest.releases || []).length + ' release)');
  }
  const manifest = rawInfo.manifest || {
    schema: 2, generatedAt: new Date().toISOString(), baselineCommit: null, currentCommit: null,
    currentRelease: null, releases: [], reviews: { generatedAt: null, note: '', items: [] },
  };
  const releases = manifest.releases || [];
  const prev = releases[releases.length - 1] || null;
  const catalog = loadCatalog(ROOT);
  const head = getHeadInfo(ROOT);

  if (opts.entries && opts.entries.length) {
    const missing = opts.entries.filter(id => !assertCatalogEntryExists(catalog, id));
    if (missing.length) throw new Error('unknown catalog entry id(s): ' + missing.join(', '));
  }

  let detection = null;
  let fromRef = opts.from || (prev && prev.to && prev.to.commit) || '';
  let affected = [];
  if (!opts.all && !opts.entries) {
    if (!fromRef) throw new Error('no previous release and no --from ref; use --all or --entries=<ids> for the first release');
    detection = detectAffectedEntries(ROOT, fromRef);
    affected = detection.affected;
    if (!affected.length) {
      console.log(`no visual changes detected since ${fromRef} (catalog/snapshot/anchors unchanged).`);
      console.log('Use --all for a full sweep or --entries=<ids> to force specific entries.');
      return;
    }
  } else if (!opts.all && opts.entries && !fromRef) {
    fromRef = '';
  }

  const plan = planCapture({ affected, catalog, all: opts.all, entriesOverride: opts.entries, noGeneric: opts.noGeneric });
  if (!plan.all && !plan.affectedList.length) {
    console.log('nothing to capture.');
    return;
  }
  console.log(summarizePlan(plan));
  const id = nextReleaseId(releases);
  const releaseDirRel = 'releases/' + id;
  const dateLabel = new Date().toISOString().slice(0, 10);
  const releaseLabel = opts.label || ((plan.all ? 'VFX 全量巡检 ' : 'VFX 更新 ') + dateLabel);
  const from = buildFromMeta(prev, opts.from || null);
  const to = { commit: head.commit, label: releaseLabel, dirty: head.dirty, branch: head.branch, sourceTreeHash: head.sourceTreeHash };
  const gitInfo = { commit: head.commit, dirty: head.dirty, branch: head.branch, sourceTreeHash: head.sourceTreeHash };

  if (opts.dryRun) {
    console.log(`[dry-run] would create ${id} (${releaseLabel}) from ${from.commit} → ${to.commit}${to.dirty ? ' (dirty)' : ''}, assets in ${releaseDirRel}/`);
    console.log(`[dry-run] configured stages=${plan.stageSpecs.length}, pairs=${plan.pairScenarios.length}, sequences=${plan.seqSpecs.length}, generic=${plan.genericEntries.length}`);
    const presetCards = plan.stageSpecs.filter(s => s.preset && s.equip);
    if (presetCards.length) {
      console.log(`[dry-run] cosmetic preset cards=${presetCards.length} (equipped exact IDs, no prefix coverage): ` + presetCards.map(s => `${s.equip.slot}=${s.equip.id}→${s.target}`).join(', '));
    }
    return;
  }

  if (!fs.existsSync(CURRENT_HTML)) {
    throw new Error('missing current build: ' + CURRENT_HTML + ' (run node build.mjs first)');
  }
  const releaseAbs = path.join(outRoot, ...releaseDirRel.split('/'));
  if (fs.existsSync(releaseAbs)) fs.rmSync(releaseAbs, { recursive: true, force: true });

  const stageOut = { generatedAt: new Date().toISOString(), specs: [], shots: {} };
  const pairOut = { generatedAt: new Date().toISOString(), quality: 'high', scenarios: [], pairs: {} };
  const seqOut = { generatedAt: new Date().toISOString(), items: {} };
  const genericCaptured = [];
  const previousAfter = (category, shotId) => findPreviousAfter(manifest, category, shotId);
  const hasConfiguredCapture = plan.stageSpecs.length > 0 || plan.pairScenarios.length > 0 || plan.seqSpecs.length > 0;
  const hasAnyCapture = hasConfiguredCapture || plan.genericEntries.length > 0;

  if (hasAnyCapture) {
    const browser = await openBrowser({ chrome: process.env.CHROME_PATH || undefined });
    const { page } = browser;
    let srv = null;
    try {
      if (plan.stageSpecs.length) {
        const res = await captureStages({
          page, outRoot, releaseDirRel, currentHtml: CURRENT_HTML, specs: plan.stageSpecs,
          previousAfter, commit: head.commit, toLabel: to.label, gitInfo,
        });
        stageOut.generatedAt = res.generatedAt;
        stageOut.specs.push(...res.specs);
        Object.assign(stageOut.shots, res.shots);
      }
      if (plan.pairScenarios.length) {
        const res = await captureRacePairs({
          page, outRoot, releaseDirRel, currentHtml: CURRENT_HTML, scenarios: plan.pairScenarios,
          previousAfter, commit: head.commit, toLabel: to.label,
        });
        pairOut.generatedAt = res.generatedAt;
        pairOut.scenarios.push(...res.scenarios);
        Object.assign(pairOut.pairs, res.pairs);
      }
      if (plan.seqSpecs.length) {
        for (const spec of plan.seqSpecs) {
          let res = null;
          for (let attempt = 1; attempt <= 3; attempt++) {
            try {
              res = await captureSequences({
                page, outRoot, releaseDirRel, currentHtml: CURRENT_HTML, specs: [spec],
                previousAfter, commit: head.commit, toLabel: to.label, gitInfo,
              });
              break;
            } catch (err) {
              const msg = String(err && err.message || err);
              if (!/sequence timing outside tolerance/.test(msg) || attempt === 3) throw err;
              console.log(`[seq] retry ${spec.id} after rAF hitch (attempt ${attempt + 1}): ${msg}`);
            }
          }
          seqOut.generatedAt = res.generatedAt;
          Object.assign(seqOut.items, res.items);
        }
      }
      if (plan.genericEntries.length) {
        const { startServer } = await import('../workbench/server.mjs');
        srv = await startServer({ root: ROOT, port: 0 });
        // The workbench recomputes /api/catalog (git diff recent-changes) on
        // every preview page load; cache that immutable JSON for this capture
        // run so 190 generic stages do not pay the multi-second scan each time.
        await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
          const orig = window.fetch;
          if (typeof orig !== 'function') return;
          window.fetch = async function(input, init) {
            const u = typeof input === 'string' ? input : ((input && input.url) || '');
            try {
              if (u.includes('/api/catalog')) {
                let cached = null;
                try { cached = localStorage.getItem('__ve_catalog_cache'); } catch (e) {}
                if (cached) return new Response(cached, { status: 200, headers: { 'Content-Type': 'application/json' } });
                const res = await orig.apply(this, arguments);
                const text = await res.clone().text();
                try { localStorage.setItem('__ve_catalog_cache', text); } catch (e) {}
                return new Response(text, { status: res.status, statusText: res.statusText, headers: { 'Content-Type': 'application/json' } });
              }
            } catch (e) {}
            return orig.apply(this, arguments);
          };
        })();` });
        const catalogById = new Map((catalog.entries || []).map(e => [e.id, e]));
        for (const entryId of plan.genericEntries) {
          const entry = catalogById.get(entryId);
          if (!entry) continue;
          const res = await captureGenericStage({
            page, serverUrl: srv.url, outRoot, releaseDirRel, entry,
            previousAfter, commit: head.commit, toLabel: to.label,
          });
          stageOut.specs.push(res.spec);
          stageOut.shots[res.spec.id] = res.shot;
          genericCaptured.push(entryId);
          console.log(`[generic] ${entryId} -> ${res.shot.after.file}`);
        }
      }
    } finally {
      if (srv) await srv.close();
      await browser.close();
    }
  }

  const scope = {
    kind: plan.all ? 'full' : 'incremental',
    fullSweep: !!plan.all,
    affectedEntries: plan.affectedList.map(a => ({
      id: a.id, name: a.name, layer: a.layer, status: a.status, removed: !!a.removed,
      reasons: a.reasons || [], hasStage: !!a.hasStage,
    })),
    capturedStages: Object.keys(stageOut.shots),
    capturedPairs: Object.keys(pairOut.pairs),
    capturedSequences: Object.keys(seqOut.items),
    genericEntries: genericCaptured,
    removedEntries: plan.removedEntries,
  };
  const notes = [];
  notes.push(`${id}：从 ${from.commit}（${from.label || '上一版'}）到 ${to.commit}（${to.label}）${to.dirty ? ' · 工作区含未提交改动' : ''}。`);
  if (detection) {
    notes.push(`自动检测依据：${detection.fromRef}..工作区 的 vfx.catalog.json / vfx.snapshot.json / 锚点源文件差异；命中 ${plan.affectedList.length} 个条目。`);
  } else if (plan.all) {
    notes.push('完整巡检（--all）：捕获全部预置舞台/实景/序列场景，并对未预置的 live catalog 舞台做通用工作台自动收录。');
  } else {
    notes.push('显式指定 --entries 捕获：' + (opts.entries || []).join(', '));
  }
  if (stageOut.specs.some(s => s.auto)) notes.push(`通用舞台自动收录 ${genericCaptured.length} 条：${genericCaptured.join(', ')}。`);
  if (plan.affectedList.some(a => !a.hasStage) && !genericCaptured.length) notes.push('部分受影响条目为 image-only 或无 live 舞台，仅在清单/范围中记录。');
  notes.push('before 画面继承自历史上对应条目的最新 after；after 由当前构建重新捕获。');

  const release = createRelease(manifest, {
    id, label: releaseLabel, from, to, scope, notes,
    stages: stageOut, mapPairs: pairOut, sequences: seqOut,
    fullSweep: plan.all,
  });
  manifest.releases = [...releases, release];
  manifest.reviews = manifest.reviews || { generatedAt: null, note: '', items: [] };
  syncTopLevel(manifest);
  writeJson(manifestFile(outRoot), manifest);
  writeIndex(outRoot, manifest);
  // Post-capture sanity checks: allow dirty worktrees (recorded in to.dirty) and
  // incremental captures (partial coverage); strict freshness/coverage is for `verify`.
  const verify = verifyEvidence(outRoot, manifest, { skipFresh: true, skipCoverage: !plan.all });
  if (!verify.ok) {
    console.error('[verify] completed with issues:');
    for (const e of verify.errors.slice(0, 30)) console.error('  - ' + e);
    throw new Error('evidence verification failed after capture');
  }
  console.log(`\n[release] ${id} recorded: ${releaseLabel}`);
  console.log(`  from ${from.commit} → to ${to.commit}${to.dirty ? ' (dirty)' : ''}`);
  console.log(`  stages=${scope.capturedStages.length} pairs=${scope.capturedPairs.length} sequences=${scope.capturedSequences.length} generic=${genericCaptured.length}`);
  console.log(`  manifest: ${manifestFile(outRoot)}`);
  console.log(`  index:    ${path.join(outRoot, 'index.html')}`);
  console.log(describeManifest(manifest));
}

function runSimple(mode, opts) {
  const outRoot = outRootFor(opts);
  if (mode === 'migrate') {
    const res = migrateManifest(outRoot);
    if (!res.existed) throw new Error('no manifest.json found under ' + outRoot + ' (run an update first or check --out)');
    if (res.changed) {
      const idx = writeIndex(outRoot, res.manifest);
      console.log('[migrate] migrated legacy manifest to schema v2; index rebuilt: ' + idx);
    } else {
      console.log('[migrate] manifest already schema v2 (' + (res.manifest.releases || []).length + ' releases)');
    }
    console.log(describeManifest(res.manifest));
    return;
  }
  if (mode === 'index') {
    const res = loadManifestForReadOrWrite(outRoot);
    if (!res.manifest) throw new Error('no manifest.json found under ' + outRoot);
    if (res.migrated) writeJson(manifestFile(outRoot), res.manifest);
    const idx = writeIndex(outRoot, res.manifest);
    console.log('[index] wrote ' + idx + ' (' + (res.manifest.releases || []).length + ' releases)');
    return;
  }
  if (mode === 'verify') {
    const res = loadManifestForReadOrWrite(outRoot);
    if (!res.manifest) throw new Error('no manifest.json found under ' + outRoot);
    const verify = verifyEvidence(outRoot, res.manifest);
    console.log(describeManifest(res.manifest));
    const covText = verify.coverage ? ` coverage=${verify.coverage.captured}/${verify.coverage.liveTotal} imageOnly=${verify.coverage.imageOnly}` : '';
    console.log(`checked files=${verify.checkedFiles} linked=${verify.linkedFiles} errors=${verify.errors.length} warnings=${verify.warnings.length}${covText}`);
    for (const w of verify.warnings.slice(0, 20)) console.log('  warning: ' + w);
    for (const e of verify.errors.slice(0, 50)) console.log('  error: ' + e);
    if (!verify.ok) process.exitCode = 1;
    return;
  }
  if (mode === 'list') {
    const res = loadManifestForReadOrWrite(outRoot);
    if (!res.manifest) throw new Error('no manifest.json found under ' + outRoot);
    console.log(describeManifest(res.manifest));
    return;
  }
  throw new Error('unknown mode: ' + mode + '\n' + usage());
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv);
    if (opts.help) { console.log(usage()); return; }
    if (opts.mode === 'update') await recordUpdate(opts);
    else runSimple(opts.mode, opts);
  } catch (err) {
    console.error('visual-evidence error: ' + (err && err.message ? err.message : String(err)));
    process.exitCode = 1;
  }
}

// Always terminate once the CLI command resolves. Headless Chrome and its CDP
// sockets can leave stale event-loop handles behind even after close(), which
// otherwise keeps `capture.mjs update` hanging long after artifacts are written.
main().then(
  () => process.exit(process.exitCode || 0),
  (err) => {
    console.error('visual-evidence error: ' + (err && err.message ? err.message : String(err)));
    process.exit(1);
  },
);
