// Fast zero-browser test for tools/visual-evidence (manifest v2 migration,
// append-only release metadata, index panes/links, verifyEvidence, capture planning).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createRelease,
  findPreviousAfter,
  migrateManifestData,
  migrateManifest,
  nextReleaseId,
  syncTopLevel,
  verifyEvidence,
  manifestFile,
  imageOnlyReason,
  escapeHtml,
} from '../../tools/visual-evidence/lib/manifest.mjs';
import { writeIndex } from '../../tools/visual-evidence/lib/index-render.mjs';
import { planCapture } from '../../tools/visual-evidence/lib/detect.mjs';
import { STAGE_SPECS, RACE_COVERS } from '../../tools/visual-evidence/lib/scenarios.mjs';
import { uiVisibilityIssue, envExpectedMap, envVisibilityIssue, envTargetProbePlan, computeEnvProbeDiff, evaluateEnvTargetProbe, evaluateEnvBodyProbe, ENV_PROBE_THRESHOLD, ENV_MOON_BODY_PROBE, ENV_STARS_BODY_PROBE } from '../../tools/visual-evidence/lib/capture.mjs';
import { CAPTURE_WIDTH, CAPTURE_HEIGHT } from '../../tools/visual-evidence/lib/browser.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const catalogPath = path.join(repoRoot, 'tools', 'workbench', 'data', 'vfx.catalog.json');
const snapshotPath = path.join(repoRoot, 'tools', 'workbench', 'data', 'vfx.snapshot.json');
const realCatalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
const realSnapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));

function cloneJson(v) { return JSON.parse(JSON.stringify(v)); }

// Mirrors the strict test contract: every cosmetic preset ID must have its own
// dedicated STAGE_SPEC targeting that exact ID with matching equip slot/id.
const COSMETIC_SLOT_BY_KIND = { boost: 'fxBoost', weapon: 'weapon', combat: 'fxCombat', aura: 'fxAura' };
function cosmeticPresetIds(catalog) {
  return catalog.entries.filter(e => e.layer === 'cosmetic').map(e => e.id).sort();
}
function findMissingCosmeticSpecs(cosmeticIds, specs) {
  return cosmeticIds.filter(id => {
    const m = /^cos\.(boost|weapon|combat|aura)\.(.+)$/.exec(id);
    if (!m) return true;
    const slot = COSMETIC_SLOT_BY_KIND[m[1]];
    const preset = m[2];
    return !specs.some(s => s.target === id && s.equip && s.equip.slot === slot && s.equip.id === preset);
  });
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-visual-evidence-test-'));
const out = path.join(tmp, 'visual-evidence');

function writeOut(rel, content = 'x') {
  const abs = path.join(out, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

try {
  // 1. Legacy v1 manifest -> schema v2 release r0001 without moving files.
  writeOut('stages/s1__before.png');
  writeOut('stages/s1__after.png');
  writeOut('maps/p1__before.png');
  writeOut('maps/p1__after.png');
  writeOut('reviews/round1.md', '# review');
  const rawV1 = {
    generatedAt: '2026-12-20T00:00:00.000Z',
    commits: { baseline: 'base001', current: 'cur001' },
    reviews: { generatedAt: '2026-12-20T00:00:00.000Z', note: 'raw', items: [{ round: 1, out: 'round1.md', result: 'PASS', bytes: 8, sha256: 'abc' }] },
    stages: {
      generatedAt: '2026-12-20T00:00:00.000Z',
      specs: [{ id: 's1', group: 'stage', note: 'fixture' }],
      shots: { s1: { before: { file: 'stages/s1__before.png', parts: 1 }, after: { file: 'stages/s1__after.png', parts: 2 } } },
    },
    mapPairs: {
      generatedAt: '2026-12-20T00:00:00.000Z',
      quality: 'high',
      scenarios: [{ id: 'p1', map: 'neon', group: 'map', note: 'fixture' }],
      pairs: { p1: { before: { file: 'maps/p1__before.png', parts: 3 }, after: { file: 'maps/p1__after.png', parts: 4 } } },
    },
    sequences: { generatedAt: '2026-12-20T00:00:00.000Z', items: {} },
  };
  const mig1 = migrateManifestData(rawV1);
  assert.equal(mig1.changed, true);
  assert.equal(mig1.manifest.schema, 2);
  assert.equal(mig1.manifest.releases.length, 1);
  const r1 = mig1.manifest.releases[0];
  assert.equal(r1.id, 'r0001');
  assert.equal(r1.legacy, true);
  assert.equal(r1.from.commit, 'base001');
  assert.equal(r1.to.commit, 'cur001');
  assert.equal(r1.scope.kind, 'baseline');
  assert.deepEqual(r1.scope.capturedStages, ['s1']);
  assert.deepEqual(r1.scope.capturedPairs, ['p1']);
  assert.equal(mig1.manifest.reviews.items[0].out, 'reviews/round1.md');
  assert.equal(mig1.manifest.currentRelease, 'r0001');
  assert.equal(mig1.manifest.baselineCommit, 'base001');
  assert.equal(mig1.manifest.currentCommit, 'cur001');
  assert.equal(mig1.manifest.stages, r1.stages);

  const mig2 = migrateManifestData(mig1.manifest);
  assert.equal(mig2.changed, false);
  assert.equal(mig2.manifest, mig1.manifest);

  // Writing through migrateManifest is idempotent and writes index separately.
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(manifestFile(out), JSON.stringify(rawV1));
  const migratedOnDisk = migrateManifest(out);
  assert.equal(migratedOnDisk.changed, true);
  assert.equal(migratedOnDisk.existed, true);
  assert.equal(migrateManifest(out).changed, false);

  // 2. Release IDs and append-only release creation.
  assert.equal(nextReleaseId([]), 'r0001');
  assert.equal(nextReleaseId([{ id: 'r0001' }]), 'r0002');
  assert.equal(nextReleaseId([{ id: 'r0009' }, { id: 'r0003' }]), 'r0010');

  const manifest = mig1.manifest;
  writeOut('releases/r0002/stages/s2__after.png');
  const rel2 = createRelease(manifest, {
    id: 'r0002',
    label: 'fixture update',
    from: { commit: 'cur001', label: 'previous', releaseId: 'r0001' },
    to: { commit: 'cur002', label: 'fixture update', dirty: false },
    scope: {
      kind: 'incremental',
      fullSweep: false,
      affectedEntries: [{ id: 'env.demo', reasons: ['new-entry'], removed: false }],
      capturedStages: ['s2'],
      capturedPairs: [],
      capturedSequences: [],
      genericEntries: ['env.demo'],
      removedEntries: [],
    },
    notes: ['fixture note'],
    stages: {
      generatedAt: '2026-12-21T00:00:00.000Z',
      specs: [{ id: 's2', group: 'auto', note: 'generic' }],
      shots: {
        s2: {
          before: { file: 'stages/s1__after.png', inheritedFrom: 'r0001' },
          after: { file: 'releases/r0002/stages/s2__after.png' },
        },
      },
    },
    mapPairs: { generatedAt: '2026-12-21T00:00:00.000Z', quality: 'high', scenarios: [], pairs: {} },
    sequences: {
      generatedAt: '2026-12-21T00:00:00.000Z',
      items: {
        'pilot-a-combat': {
          before: null,
          after: {
            dir: 'releases/r0002/sequences/pilot-a-combat__after',
            contactPng: 'releases/r0002/sequences/pilot-a-combat__after/contact.png',
            contactHtml: 'releases/r0002/sequences/pilot-a-combat__after/contact.html',
            playerHtml: 'releases/r0002/sequences/pilot-a-combat__after/player.html',
            metaJson: 'releases/r0002/sequences/pilot-a-combat__after/meta.json',
          },
        },
      },
    },
  });
  writeOut('releases/r0002/sequences/pilot-a-combat__after/contact.png');
  writeOut('releases/r0002/sequences/pilot-a-combat__after/contact.html', '<html></html>');
  writeOut('releases/r0002/sequences/pilot-a-combat__after/player.html', '<html></html>');
  writeOut('releases/r0002/sequences/pilot-a-combat__after/meta.json', '{"frames":[]}');
  manifest.releases.push(rel2);
  syncTopLevel(manifest);
  assert.equal(manifest.currentRelease, 'r0002');
  assert.equal(manifest.currentCommit, 'cur002');
  assert.equal(manifest.baselineCommit, 'base001');
  assert.equal(manifest.releases.length, 2);
  assert.equal(manifest.stages.shots.s2.after.file, 'releases/r0002/stages/s2__after.png');
  assert.equal(manifest.releases[0].stages.shots.s1.before.file, 'stages/s1__before.png');

  // Sequence inheritance must match contactPng/dir (no .file field on sequence assets).
  const inheritedStage = findPreviousAfter(manifest, 'stages', 's2');
  assert.equal(inheritedStage.inheritedFrom, 'r0002');
  assert.equal(inheritedStage.file, 'releases/r0002/stages/s2__after.png');
  const inheritedSeq = findPreviousAfter(manifest, 'sequences', 'pilot-a-combat');
  assert.equal(inheritedSeq.inheritedFrom, 'r0002');
  assert.equal(inheritedSeq.contactPng, 'releases/r0002/sequences/pilot-a-combat__after/contact.png');
  const inheritedMap = findPreviousAfter(manifest, 'mapPairs', 'p1');
  assert.equal(inheritedMap.inheritedFrom, 'r0001');
  assert.equal(inheritedMap.file, 'maps/p1__after.png');
  assert.equal(findPreviousAfter(manifest, 'stages', 'never-captured'), null);

  // 3. Index renders one pane per release, selects the latest, shows inherited labels/reviews.
  fs.writeFileSync(manifestFile(out), JSON.stringify(manifest, null, 2));
  const indexPath = writeIndex(out, manifest);
  assert.equal(indexPath, path.join(out, 'index.html'));
  const html = fs.readFileSync(indexPath, 'utf8');
  assert.ok(html.includes('data-release-pane="r0001"'));
  assert.ok(html.includes('data-release-pane="r0002"'));
  assert.ok(html.includes('data-release-btn="r0001"'));
  assert.ok(html.includes('data-release-btn="r0002"'));
  assert.ok(html.includes('id="release-select"'));
  assert.ok(html.includes('继承自 r0001 的 after'));
  assert.ok(html.includes('reviews/round1.md'));
  assert.ok(html.includes('pilot-a-combat'));
  assert.ok(html.includes('env.demo'));
  assert.ok(/data-release-pane="r0001" hidden/.test(html), 'r0001 pane should start hidden');
  assert.ok(/data-release-pane="r0002">/.test(html), 'latest r0002 pane should be visible');
  assert.ok(html.includes('新版本只拍摄 after'), 'panel documents append-only behavior');

  // 4. verifyEvidence checks manifest assets, sequence frames, index links, panes.
  const okVerify = verifyEvidence(out, manifest, { skipFresh: true, skipCoverage: true });
  assert.equal(okVerify.errors.length, 0, 'unexpected verify errors: ' + okVerify.errors.join('; '));
  assert.equal(okVerify.ok, true);
  assert.ok(okVerify.checkedFiles >= 4);
  assert.ok(okVerify.linkedFiles >= 4);

  fs.rmSync(path.join(out, 'releases', 'r0002', 'stages', 's2__after.png'));
  const badVerify = verifyEvidence(out, manifest, { skipFresh: true, skipCoverage: true });
  assert.equal(badVerify.ok, false);
  assert.ok(badVerify.errors.some(e => e.includes('releases/r0002/stages/s2__after.png')));

  // 5. planCapture maps affected entries to configured scenes + generic live stages.
  const catalog = {
    entries: [
      { id: 'fx.combat.hit', layer: 'fx', group: 'combat', name: 'hit', status: 'active', preview: { mode: 'live', stage: { target: 'fx.combat.hit' } } },
      { id: 'env.demo', layer: 'env', group: 'env', name: 'demo', status: 'active', preview: { mode: 'live', stage: { target: 'env.demo' } } },
      { id: 'fx.imgonly', layer: 'fx', group: 'combat', name: 'image only', status: 'active', preview: { mode: 'image-only' } },
    ],
  };
  const affected = [
    { id: 'fx.combat.hit', layer: 'fx', name: 'hit', status: 'active', removed: false, reasons: ['catalog:preview'], hasStage: true },
    { id: 'env.demo', layer: 'env', name: 'demo', status: 'active', removed: false, reasons: ['new-entry'], hasStage: true },
    { id: 'fx.imgonly', layer: 'fx', name: 'image only', status: 'active', removed: false, reasons: ['catalog:preview'], hasStage: false },
  ];
  const plan = planCapture({ affected, catalog, all: false, entriesOverride: null, noGeneric: false });
  assert.equal(plan.all, false);
  assert.equal(plan.affectedList.length, 3);
  assert.ok(plan.stageSpecs.some(s => s.target === 'fx.combat.hit'), 'configured stage should be selected');
  assert.ok(plan.stageSpecs.every(s => s.target !== 'env.demo'), 'generic target should not duplicate configured stage');
  assert.deepEqual(plan.genericEntries, ['env.demo']);
  assert.ok(plan.pairScenarios.some(s => s.id === 'batch1_pilotA_combat_kick_neon' || /combat/i.test(s.id)), 'combat map pair should be covered');
  assert.ok(plan.pairScenarios.some(s => /env/i.test(s.id)), 'env map pairs should be covered');
  assert.ok(plan.seqSpecs.length >= 1, 'combat sequence should be covered');

  const planNoGeneric = planCapture({ affected, catalog, all: false, entriesOverride: null, noGeneric: true });
  assert.deepEqual(planNoGeneric.genericEntries, []);
  assert.equal(planNoGeneric.stageSpecs.some(s => s.target === 'fx.combat.hit'), true);

  // 6. Full catalog view embeds all 190 entries, grouped by real kind, searchable by ID/name/etc.
  assert.equal(realCatalog.entries.length, 190, 'catalog should have 190 entries');
  const catalogOut = path.join(tmp, 'catalog-view');
  fs.mkdirSync(catalogOut, { recursive: true });
  const emptyManifest = {
    schema: 2,
    currentRelease: 'r0001',
    currentCommit: 'base000',
    releases: [{
      id: 'r0001', label: 'empty fixture', from: { commit: 'base000' }, to: { commit: 'base000', dirty: false },
      createdAt: '2026-12-20T00:00:00.000Z',
      scope: { kind: 'baseline', fullSweep: true, affectedEntries: [], capturedStages: [], capturedPairs: [], capturedSequences: [] },
      stages: { generatedAt: '2026-12-20T00:00:00.000Z', specs: [], shots: {} },
      mapPairs: { generatedAt: '2026-12-20T00:00:00.000Z', quality: 'high', scenarios: [], pairs: {} },
      sequences: { generatedAt: '2026-12-20T00:00:00.000Z', items: {} },
      notes: [],
    }],
    reviews: { generatedAt: null, note: '', items: [] },
  };
  fs.writeFileSync(manifestFile(catalogOut), JSON.stringify(emptyManifest, null, 2));
  writeIndex(catalogOut, emptyManifest, { catalog: realCatalog });
  const catalogHtml = fs.readFileSync(path.join(catalogOut, 'index.html'), 'utf8');
  const itemChunks = new Map();
  const itemRe = /<li class="catalog-item"[^>]*data-catalog-id="([^"]+)"[^>]*>/g;
  let itemMatch;
  while ((itemMatch = itemRe.exec(catalogHtml))) {
    const start = itemMatch.index;
    const end = catalogHtml.indexOf('</li>', start);
    const id = itemMatch[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
    assert.ok(!itemChunks.has(id), 'catalog item duplicated: ' + id);
    itemChunks.set(id, catalogHtml.slice(start, end < 0 ? start + 4000 : end));
  }
  assert.equal(itemChunks.size, 190, 'rendered page must embed all 190 catalog items');
  for (const entry of realCatalog.entries) {
    const chunk = itemChunks.get(entry.id);
    assert.ok(chunk, 'missing catalog item in HTML: ' + entry.id);
    assert.ok(chunk.includes('data-catalog-search="'), 'missing search attribute: ' + entry.id);
    assert.ok(chunk.includes(escapeHtml(entry.id)), 'search text should include id: ' + entry.id);
    if (entry.name) assert.ok(chunk.includes(escapeHtml(entry.name)), 'search text should include name: ' + entry.id);
    const mode = entry.preview && entry.preview.mode;
    if (mode === 'image-only') {
      const reason = imageOnlyReason(entry);
      assert.ok(reason, 'real image-only entry should carry a reason: ' + entry.id);
      assert.ok(chunk.includes('data-catalog-status="placeholder"'), 'image-only entry should start as placeholder: ' + entry.id);
      assert.ok(chunk.includes('占位原因：'), 'image-only entry should show placeholder reason: ' + entry.id);
      assert.ok(chunk.includes(escapeHtml(reason)), 'placeholder reason text missing: ' + entry.id);
    } else {
      assert.ok(chunk.includes('data-catalog-status="uncaptured"'), 'uncovered live entry should show uncaptured: ' + entry.id);
    }
  }
  const categoryCounts = {};
  for (const entry of realCatalog.entries) {
    const m = /^cos\.(boost|weapon|combat|aura)\./.exec(entry.id);
    const key = entry.layer === 'cosmetic' ? (m ? m[1] : 'cosmetic') : entry.layer;
    categoryCounts[key] = (categoryCounts[key] || 0) + 1;
  }
  assert.deepEqual(categoryCounts, { boost: 8, weapon: 7, combat: 6, aura: 5, fx: 42, post: 15, env: 61, ui: 46 });
  for (const [key, count] of Object.entries(categoryCounts)) {
    assert.ok(catalogHtml.includes(`data-catalog-group="${key}"`), 'missing catalog group: ' + key);
    assert.equal((catalogHtml.match(new RegExp(`data-catalog-category="${key}"`, 'g')) || []).length, count, 'wrong count for category ' + key);
  }
  assert.ok(catalogHtml.includes('id="catalogSearchInput"'), 'catalog search input missing');
  assert.ok(catalogHtml.includes('id="veCatalogState"'), 'catalog state JSON missing');

  // 7. Every cosmetic preset from the live snapshot/catalog has its own exact STAGE_SPEC.
  const cosmeticIds = cosmeticPresetIds(realCatalog);
  assert.equal(cosmeticIds.length, 26);
  const snapshotCosmeticIds = Object.keys(realSnapshot.entries).filter(id => /^cos\./.test(id)).sort();
  assert.deepEqual(snapshotCosmeticIds, cosmeticIds, 'snapshot and catalog cosmetic preset sets must match');
  assert.deepEqual(findMissingCosmeticSpecs(snapshotCosmeticIds, STAGE_SPECS), [], 'every cosmetic preset must have its own STAGE_SPEC');
  const cosmeticSpecs = STAGE_SPECS.filter(s => s.layer === 'cosmetic' || /^cos\./.test(s.target || ''));
  assert.equal(cosmeticSpecs.length, 26, 'expected exactly 26 cosmetic stage specs');
  assert.equal(new Set(cosmeticSpecs.map(s => s.id)).size, 26, 'cosmetic stage spec ids must be unique');
  for (const id of cosmeticIds) {
    const m = /^cos\.(boost|weapon|combat|aura)\.(.+)$/.exec(id);
    const slot = COSMETIC_SLOT_BY_KIND[m[1]];
    const preset = m[2];
    const matching = STAGE_SPECS.filter(s => s.target === id);
    assert.equal(matching.length, 1, 'cosmetic preset must target exactly one stage spec: ' + id);
    const spec = matching[0];
    assert.equal(spec.equip.slot, slot);
    assert.equal(spec.equip.id, preset);
    assert.ok(spec.preset === preset, 'spec preset id mismatch: ' + id);
    assert.ok(spec.presetName && spec.title && spec.title.includes(preset) && spec.title.includes(spec.presetName), 'spec title must include preset name + id: ' + id);
  }
  // Fixture simulation: adding a new preset without a spec must be detected.
  assert.deepEqual(findMissingCosmeticSpecs([...snapshotCosmeticIds, 'cos.boost.boost_future'], STAGE_SPECS), ['cos.boost.boost_future']);
  // No prefix/wildcard mapping may route cosmetic presets to shared cards.
  for (const [sid, cov] of Object.entries(RACE_COVERS)) {
    assert.ok(cov && Array.isArray(cov.exact) && Array.isArray(cov.prefixes), 'bad covers shape: ' + sid);
    for (const p of cov.prefixes) {
      assert.ok(!/^cos\./.test(p), 'cosmetic prefix mapping forbidden in RACE_COVERS: ' + sid + ' -> ' + p);
    }
    for (const ex of cov.exact) {
      assert.ok(!/^cos\./.test(ex), 'cosmetic preset must not be covered by shared RACE_COVERS card: ' + sid + ' -> ' + ex);
    }
  }
  const fullPlan = planCapture({
    affected: realCatalog.entries.map(e => ({ id: e.id, layer: e.layer, name: e.name, status: e.status, removed: false, reasons: ['fixture'], hasStage: !!(e.preview && e.preview.stage) })),
    catalog: realCatalog, all: true, entriesOverride: null, noGeneric: false,
  });
  const plannedCos = fullPlan.stageSpecs.filter(s => /^cos\./.test(s.target || ''));
  assert.equal(plannedCos.length, 26, 'plan should contain 26 dedicated cosmetic stage specs');
  assert.equal(new Set(plannedCos.map(s => s.id)).size, 26);
  for (const id of cosmeticIds) assert.equal(plannedCos.filter(s => s.target === id).length, 1, 'plan preset not unique: ' + id);
  assert.ok(!fullPlan.genericEntries.some(id => /^cos\./.test(id)), 'cosmetic presets must not fall back to generic stages');

  // 8. Fresh full-coverage fixture for verify (real catalog: every live entry captured;
  // any real image-only entries are exempt when reasoned).
  const headCommit = 'abc1234';
  const freshOut = path.join(tmp, 'fresh');
  fs.mkdirSync(path.join(freshOut, 'releases', 'r0001', 'stages'), { recursive: true });
  fs.writeFileSync(path.join(freshOut, 'releases', 'r0001', 'stages', 'shot.png'), 'png');
  const liveEntries = realCatalog.entries.filter(e => e.preview && e.preview.mode === 'live');
  const imageOnlyEntries = realCatalog.entries.filter(e => e.preview && e.preview.mode === 'image-only');
  const freshSpecs = [];
  const freshShots = {};
  for (const entry of liveEntries) {
    const sid = 'stage__' + entry.id;
    freshSpecs.push({ id: sid, group: 'fresh fixture', layer: entry.layer, target: entry.id, title: entry.name });
    freshShots[sid] = { after: { file: 'releases/r0001/stages/shot.png' } };
  }
  const freshManifest = {
    schema: 2,
    currentRelease: 'r0001',
    currentCommit: headCommit,
    baselineCommit: 'base000',
    releases: [{
      id: 'r0001', label: 'fresh complete fixture', from: { commit: 'base000' }, to: { commit: headCommit, dirty: false },
      createdAt: '2026-12-21T00:00:00.000Z',
      scope: { kind: 'baseline', fullSweep: true, affectedEntries: [], capturedStages: freshSpecs.map(s => s.id), capturedPairs: [], capturedSequences: [] },
      stages: { generatedAt: '2026-12-21T00:00:00.000Z', specs: freshSpecs, shots: freshShots },
      mapPairs: { generatedAt: '2026-12-21T00:00:00.000Z', quality: 'high', scenarios: [], pairs: {} },
      sequences: { generatedAt: '2026-12-21T00:00:00.000Z', items: {} },
      notes: [],
    }],
    reviews: { generatedAt: null, note: '', items: [] },
  };
  fs.writeFileSync(manifestFile(freshOut), JSON.stringify(freshManifest, null, 2));
  writeIndex(freshOut, freshManifest, { catalog: realCatalog });
  const freshVerify = verifyEvidence(freshOut, freshManifest, { catalog: realCatalog, headCommit, dirty: false });
  assert.equal(freshVerify.errors.length, 0, 'fresh fixture verify errors: ' + freshVerify.errors.join('; '));
  assert.equal(freshVerify.ok, true);
  assert.equal(freshVerify.coverage.liveTotal, liveEntries.length);
  assert.equal(freshVerify.coverage.captured, liveEntries.length);
  assert.equal(freshVerify.coverage.missingLive, 0);
  assert.equal(freshVerify.coverage.imageOnly, imageOnlyEntries.length);
  const freshIndex = path.join(freshOut, 'index.html');
  const freshHtmlOriginal = fs.readFileSync(freshIndex, 'utf8');
  const capturedChunkStart = freshHtmlOriginal.indexOf('data-catalog-id="cos.boost.boost_astral_circle"');
  assert.ok(capturedChunkStart >= 0);
  const capturedChunk = freshHtmlOriginal.slice(capturedChunkStart, freshHtmlOriginal.indexOf('</li>', capturedChunkStart));
  assert.ok(capturedChunk.includes('data-catalog-status="captured"'), 'covered cosmetic preset should render captured');
  assert.ok(capturedChunk.includes('data-catalog-jump="stage__cos.boost.boost_astral_circle"'), 'captured card jump link missing');
  assert.ok(freshHtmlOriginal.includes('"cos.boost.boost_astral_circle":"stage__cos.boost.boost_astral_circle"'), 'release coverage state should map exact preset card');

  // 8b. Stale commit / dirty / manifest.currentCommit mismatch must fail with clear hashes.
  const staleCommitManifest = cloneJson(freshManifest);
  staleCommitManifest.releases[0].to.commit = 'deadbee';
  staleCommitManifest.currentCommit = 'deadbee';
  const staleCommitVerify = verifyEvidence(freshOut, staleCommitManifest, { catalog: realCatalog, headCommit, dirty: false });
  assert.equal(staleCommitVerify.ok, false);
  assert.ok(staleCommitVerify.errors.some(e => e.includes('stale visual evidence') && e.includes('deadbee') && e.includes(headCommit)), 'stale commit error must include both hashes: ' + staleCommitVerify.errors.join('; '));

  const dirtySuffixManifest = cloneJson(freshManifest);
  dirtySuffixManifest.releases[0].to.commit = headCommit + ' dirty';
  dirtySuffixManifest.releases[0].to.dirty = false;
  const dirtySuffixVerify = verifyEvidence(freshOut, dirtySuffixManifest, { catalog: realCatalog, headCommit, dirty: false });
  assert.equal(dirtySuffixVerify.ok, false);
  assert.ok(dirtySuffixVerify.errors.some(e => e.includes('dirty tree') && e.includes(headCommit)));
  assert.ok(!dirtySuffixVerify.errors.some(e => e.includes('does not match repository HEAD')), 'dirty suffix must be stripped before hash comparison');

  const dirtyHeadVerify = verifyEvidence(freshOut, freshManifest, { catalog: realCatalog, headCommit, dirty: true });
  assert.equal(dirtyHeadVerify.ok, false);
  assert.ok(dirtyHeadVerify.errors.some(e => e.includes('dirty tree') && e.includes(headCommit)));

  const topCommitManifest = cloneJson(freshManifest);
  topCommitManifest.currentCommit = 'fffffff';
  const topCommitVerify = verifyEvidence(freshOut, topCommitManifest, { catalog: realCatalog, headCommit, dirty: false });
  assert.equal(topCommitVerify.ok, false);
  assert.ok(topCommitVerify.errors.some(e => e.includes('currentCommit mismatch') && e.includes('fffffff') && e.includes(headCommit)));

  // 8c. Missing live coverage fails and lists the missing IDs.
  const missingCoverageManifest = cloneJson(freshManifest);
  const removedIds = ['cos.boost.boost_astral_circle', liveEntries.find(e => e.id === 'env.neon.atmosphere').id];
  missingCoverageManifest.releases[0].stages.specs = missingCoverageManifest.releases[0].stages.specs.filter(s => !removedIds.includes(s.target));
  const missingCoverageVerify = verifyEvidence(freshOut, missingCoverageManifest, { catalog: realCatalog, headCommit, dirty: false });
  assert.equal(missingCoverageVerify.ok, false);
  const covErr = missingCoverageVerify.errors.find(e => e.includes('missing exact coverage'));
  assert.ok(covErr, 'missing live coverage error expected');
  for (const id of removedIds) assert.ok(covErr.includes(id), 'coverage error should name ' + id);

  // 8d. Synthetic image-only fixtures: the real catalog may contain zero image-only
  // entries, so derive one from a live entry to keep exercising placeholder UI and
  // reason enforcement. Reasoned entries are exempt; missing reason fails by ID.
  const imageOnlyTemplate = liveEntries[0];
  assert.ok(imageOnlyTemplate, 'real catalog should contain at least one live entry');
  const syntheticImageOnlyId = 'fx.synthetic.imageonly';
  const syntheticReason = '合成占位原因 <ref-only> & 截图';
  const syntheticImageOnlyEntry = {
    ...cloneJson(imageOnlyTemplate),
    id: syntheticImageOnlyId,
    name: 'synthetic image-only fixture',
    preview: { mode: 'image-only', reason: syntheticReason },
  };
  const reasonedImageOnlyCatalog = cloneJson(realCatalog);
  reasonedImageOnlyCatalog.entries.push(syntheticImageOnlyEntry);
  const imageOnlyOut = path.join(tmp, 'image-only');
  fs.mkdirSync(path.join(imageOnlyOut, 'releases', 'r0001', 'stages'), { recursive: true });
  fs.writeFileSync(path.join(imageOnlyOut, 'releases', 'r0001', 'stages', 'shot.png'), 'png');
  fs.writeFileSync(manifestFile(imageOnlyOut), JSON.stringify(freshManifest, null, 2));
  writeIndex(imageOnlyOut, freshManifest, { catalog: reasonedImageOnlyCatalog });
  const reasonedHtml = fs.readFileSync(path.join(imageOnlyOut, 'index.html'), 'utf8');
  const imageOnlyChunkStart = reasonedHtml.indexOf(`data-catalog-id="${syntheticImageOnlyId}"`);
  assert.ok(imageOnlyChunkStart >= 0, `synthetic image-only entry should render in catalog: ${syntheticImageOnlyId}`);
  const imageOnlyChunk = reasonedHtml.slice(imageOnlyChunkStart, reasonedHtml.indexOf('</li>', imageOnlyChunkStart));
  assert.ok(imageOnlyChunk.includes('data-catalog-status="placeholder"'), `synthetic image-only entry should start as placeholder: ${syntheticImageOnlyId}`);
  assert.ok(imageOnlyChunk.includes('占位原因：'), `synthetic image-only entry should show placeholder reason: ${syntheticImageOnlyId}`);
  assert.ok(imageOnlyChunk.includes(escapeHtml(syntheticReason)), `placeholder reason text missing for synthetic image-only entry: ${syntheticImageOnlyId}`);
  assert.ok(reasonedHtml.includes('data-catalog-status-count="placeholder">1<'), 'placeholder status count should include the synthetic image-only entry');
  const reasonedImageOnlyVerify = verifyEvidence(imageOnlyOut, freshManifest, { catalog: reasonedImageOnlyCatalog, headCommit, dirty: false });
  assert.equal(reasonedImageOnlyVerify.errors.length, 0, `reasoned synthetic image-only fixture verify errors: ${reasonedImageOnlyVerify.errors.join('; ')}`);
  assert.equal(reasonedImageOnlyVerify.ok, true);
  assert.equal(reasonedImageOnlyVerify.coverage.liveTotal, liveEntries.length);
  assert.equal(reasonedImageOnlyVerify.coverage.imageOnly, 1);

  const noReasonCatalog = cloneJson(reasonedImageOnlyCatalog);
  const targetImageOnly = noReasonCatalog.entries.find(e => e.id === syntheticImageOnlyId);
  for (const k of ['reason', 'imageOnlyReason', 'note', 'description']) delete targetImageOnly.preview[k];
  for (const k of ['imageOnlyReason', 'placeholderReason', 'reason', 'notes', 'note']) delete targetImageOnly[k];
  writeIndex(imageOnlyOut, freshManifest, { catalog: noReasonCatalog });
  const noReasonHtml = fs.readFileSync(path.join(imageOnlyOut, 'index.html'), 'utf8');
  const noReasonChunkStart = noReasonHtml.indexOf(`data-catalog-id="${syntheticImageOnlyId}"`);
  assert.ok(noReasonChunkStart >= 0, `reasonless synthetic image-only entry should still render: ${syntheticImageOnlyId}`);
  const noReasonChunk = noReasonHtml.slice(noReasonChunkStart, noReasonHtml.indexOf('</li>', noReasonChunkStart));
  assert.ok(noReasonChunk.includes('data-catalog-status="placeholder"'), `reasonless synthetic image-only entry should still be placeholder: ${syntheticImageOnlyId}`);
  assert.ok(noReasonChunk.includes('未提供占位原因'), `reasonless synthetic image-only entry should show fallback placeholder text: ${syntheticImageOnlyId}`);
  const noReasonVerify = verifyEvidence(imageOnlyOut, freshManifest, { catalog: noReasonCatalog, headCommit, dirty: false });
  assert.equal(noReasonVerify.ok, false);
  const reasonErr = noReasonVerify.errors.find(e => e.includes('image-only catalog entries missing explicit reason'));
  assert.ok(reasonErr && reasonErr.includes(targetImageOnly.id), `image-only reason error should name ${targetImageOnly.id}: ${noReasonVerify.errors.join('; ')}`);

  // 8e. Index missing a catalog entry fails verify.
  const missingIndexId = liveEntries.find(e => e.id === 'post.bloom').id;
  const brokenHtml = freshHtmlOriginal.replace(`data-catalog-id="${missingIndexId}"`, `data-catalog-id="${missingIndexId}__removed"`);
  assert.notEqual(brokenHtml, freshHtmlOriginal);
  fs.writeFileSync(freshIndex, brokenHtml);
  const brokenIndexVerify = verifyEvidence(freshOut, freshManifest, { catalog: realCatalog, headCommit, dirty: false });
  assert.equal(brokenIndexVerify.ok, false);
  const idxErr = brokenIndexVerify.errors.find(e => e.includes('index catalog section missing catalog entries'));
  assert.ok(idxErr && idxErr.includes(missingIndexId), 'index catalog missing entry error expected: ' + brokenIndexVerify.errors.join('; '));
  fs.writeFileSync(freshIndex, freshHtmlOriginal);

  // 9. Generic capture viewport + UI visibility probe contract.
  assert.equal(CAPTURE_WIDTH, 1280, 'capture viewport width must stay 1280 (960 hides HUD combo/near-gain)');
  assert.equal(CAPTURE_HEIGHT, 720, 'capture viewport height must stay 720');
  assert.equal(uiVisibilityIssue({ targetCount: 1, targetVisible: true }, 'ui.demo'), '', 'visible UI target should pass');
  assert.match(uiVisibilityIssue({ targetCount: 0, targetSelector: '.hud-bc', targetVisible: false }, 'ui.demo'), /target selector missing/, 'missing UI target must fail');
  assert.match(uiVisibilityIssue({ targetCount: 1, targetSelector: '.hud-bc', targetVisible: false, targets: [{ display: 'none', width: 0, height: 0 }] }, 'ui.demo'), /not visible.*display.*none/, 'hidden UI target must fail');
  assert.match(uiVisibilityIssue(null, 'ui.demo'), /probe missing/, 'missing probe report must fail');

  // 9b. Env preview map-state + target-pixel visibility contract.
  assert.equal(envExpectedMap({ id: 'env.yunque.sky' }), 'yunque');
  assert.equal(envExpectedMap({ id: 'env.chixiu.theme' }), 'chixiu');
  assert.equal(envExpectedMap({ id: 'env.youchao.sea-water' }), 'youchao');
  assert.equal(envExpectedMap({ id: 'env.ashen.atmosphere' }), 'ashen');
  assert.equal(envExpectedMap({ id: 'env.signs.neon-atlas' }), 'neon');
  assert.equal(envExpectedMap({ id: 'env.holo.rings' }), 'neon');
  const envEntries = realCatalog.entries.filter(e => e.layer === 'env');
  assert.equal(envEntries.length, 61, 'env catalog entries must stay complete');
  for (const entry of envEntries) {
    const exp = envExpectedMap(entry);
    assert.ok(exp === 'neon' || entry.id.startsWith('env.' + exp + '.'), 'env map expectation must match id');
  }
  for (const id of ['env.billboards.glitch-mode', 'env.billboards.holo-mode', 'env.billboards.warning-mode', 'env.billboards.ring-mode']) {
    const entry = realCatalog.entries.find(e => e.id === id);
    assert.ok(entry, 'billboard entry missing: ' + id);
    const usesE = (entry.preview.steps || []).some(s => s.op === 'keys' && Array.isArray(s.keys) && s.keys.includes('KeyE'));
    assert.equal(usesE, false, id + ' must stay on neon and not press KeyE map-cycle');
  }
  const controllerSrc = fs.readFileSync(path.join(repoRoot, 'tools', 'workbench', 'public', 'preview-controller.js'), 'utf8');
  const resetAt = controllerSrc.indexOf("localStorage.setItem('baoli_moto_map_v1', 'neon')");
  const navAt = controllerSrc.indexOf('await navigateFrame(frame, url, signal, 12000)');
  assert.ok(resetAt > 0 && navAt > resetAt, 'preview frame load must reset persisted map selection to neon before navigation');
  function passingEnvTargetProbes(component = 'sky') {
    return {
      version: 1, algorithm: 'disabled-component-control-diff-v1',
      threshold: { ...ENV_PROBE_THRESHOLD },
      probes: [{
        component, disabledComponents: [component], shared: false, note: 'test probe',
        ...ENV_PROBE_THRESHOLD, changedPixels: 500, diffPct: 1.25,
        bbox: { x: 20, y: 30, w: 40, h: 20 }, maxDelta: 120, meanDeltaAll: 1.2,
        controlMean: 12, controlMax: 60, enabledMean: 21, pass: true, reason: 'target pixels changed',
      }],
      pass: true,
    };
  }
  assert.equal(envVisibilityIssue({
    mapId: 'neon', expectedMap: 'neon', mapMatches: true,
    pixel: { samples: 1000, mean: 20, max: 180, brightPct: 3, nonBgPct: 12, colors: 80 },
    targetProbes: passingEnvTargetProbes(),
  }, 'env.demo'), '', 'visible env stage on expected map should pass');
  const envGoodRoad = {
    mapId: 'neon', expectedMap: 'neon', mapMatches: true,
    pixel: { samples: 1000, mean: 15, max: 120, brightPct: 0.1, nonBgPct: 20, colors: 60 },
    targetProbes: passingEnvTargetProbes('road-puddles'),
  };
  assert.equal(envVisibilityIssue(envGoodRoad, 'env.road.reflections'), '', 'dark neon road with rich non-bg pixels should pass');
  assert.match(envVisibilityIssue({ ...envGoodRoad, mapMatches: false, mapId: 'chixiu' }, 'env.signs.neon-atlas'), /wrong map.*expected neon.*chixiu/, 'wrong persisted map must fail');
  assert.match(envVisibilityIssue({
    mapId: 'neon', expectedMap: 'neon', mapMatches: true,
    pixel: { samples: 1000, mean: 7, max: 123, brightPct: 0.4, nonBgPct: 1.2, colors: 50 },
    targetProbes: passingEnvTargetProbes(),
  }, 'env.billboards.holo-mode'), /target not visible/, 'near-empty horizon-line frame must fail as secondary guard');
  assert.match(envVisibilityIssue({ ...envGoodRoad, targetProbes: undefined }, 'env.demo'), /target-pixel probe missing/, 'missing target-pixel probe must fail');
  assert.match(envVisibilityIssue({
    ...envGoodRoad,
    targetProbes: { ...passingEnvTargetProbes(), pass: false, probes: [{ ...passingEnvTargetProbes().probes[0], pass: false, changedPixels: 0, diffPct: 0, maxDelta: 0, bbox: { x: 0, y: 0, w: 0, h: 0 }, reason: 'target pixels not detected' }] },
  }, 'env.signs.neon-atlas'), /target-pixel probe failed.*changedPixels=0/, 'failed target-pixel probe must fail even when pixel stats are rich');
  assert.match(envVisibilityIssue(null, 'env.demo'), /probe missing/, 'missing env probe must fail');

  // 9c. Every env entry has a non-empty per-target probe plan; shared tokens are recorded.
  for (const entry of envEntries) {
    const plan = envTargetProbePlan(entry);
    assert.equal(plan.length, 1, 'one target probe per env entry: ' + entry.id);
    assert.ok(plan[0].component && plan[0].component.length > 0, 'probe component missing: ' + entry.id);
    assert.ok(Array.isArray(plan[0].disabledComponents) && plan[0].disabledComponents.length > 0, 'probe disabled components missing: ' + entry.id);
    assert.equal(plan[0].pixelDelta, ENV_PROBE_THRESHOLD.pixelDelta);
    assert.equal(plan[0].minChangedPixels, ENV_PROBE_THRESHOLD.minChangedPixels);
    assert.equal(plan[0].minDiffPct, ENV_PROBE_THRESHOLD.minDiffPct);
  }
  const glitchPlan = envTargetProbePlan(envEntries.find(e => e.id === 'env.billboards.glitch-mode'))[0];
  assert.deepEqual(glitchPlan.disabledComponents, ['board-glitch'], 'billboard probe must disable its own mode token');
  const leviathanPlan = envTargetProbePlan(envEntries.find(e => e.id === 'env.youchao.leviathan'))[0];
  assert.deepEqual(leviathanPlan.disabledComponents, ['holo'], 'leviathan probe disables holo group, keeps props');
  assert.equal(leviathanPlan.shared, true, 'leviathan holo shared flag must be recorded');
  const leviathanComponents = envEntries.find(e => e.id === 'env.youchao.leviathan').preview.stage.components;
  assert.ok(leviathanComponents.includes('props') && !leviathanPlan.disabledComponents.includes('props'), 'leviathan probe must keep props base drawn');

  // 9d. Pure diff evaluator boundary + road-only counterexample (base/road
  // present, target absent => enabled == control => FAIL).
  function makeRgbaFrame(width, height, fill = [12, 14, 18]) {
    const buf = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      buf[i * 4] = fill[0]; buf[i * 4 + 1] = fill[1]; buf[i * 4 + 2] = fill[2]; buf[i * 4 + 3] = 255;
    }
    return buf;
  }
  function paintRect(buf, width, x0, y0, rw, rh, color) {
    for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) {
      const i = (y * width + x) * 4;
      buf[i] = color[0]; buf[i + 1] = color[1]; buf[i + 2] = color[2]; buf[i + 3] = 255;
    }
  }
  const probe = envTargetProbePlan(envEntries.find(e => e.id === 'env.road.reflections'))[0];
  const rw = 64, rh = 48;
  const roadOnly = makeRgbaFrame(rw, rh, [10, 12, 16]);
  // Bright road wedge + horizon line remain in both enabled and control frames
  // while the target reflection layer is disabled (identical frames => no diff).
  paintRect(roadOnly, rw, 6, 30, 52, 14, [160, 160, 160]);
  paintRect(roadOnly, rw, 0, 22, rw, 2, [120, 140, 220]);
  paintRect(roadOnly, rw, 0, 0, rw, 10, [60, 70, 90]);
  const roadOnlyDiff = computeEnvProbeDiff(roadOnly, roadOnly, rw, rh, ENV_PROBE_THRESHOLD.pixelDelta);
  assert.equal(roadOnlyDiff.changedPixels, 0, 'road-only frames differ nowhere when target removed');
  const roadOnlyResult = evaluateEnvTargetProbe(probe, roadOnly, roadOnly, rw, rh);
  assert.equal(roadOnlyResult.pass, false, 'road wedge/底图 present but target removed must FAIL');
  assert.equal(roadOnlyResult.reason, 'target pixels not detected');
  // Old pixel guard would have accepted this bright road-only frame, proving
  // the new per-target diff is stricter than whole-frame brightness stats.
  let roadLumSum = 0, roadMax = 0;
  for (let i = 0; i < rw * rh; i++) {
    const l = 0.2126 * roadOnly[i * 4] + 0.7152 * roadOnly[i * 4 + 1] + 0.0722 * roadOnly[i * 4 + 2];
    roadLumSum += l; if (l > roadMax) roadMax = l;
  }
  assert.ok(roadLumSum / (rw * rh) > 9 && roadMax > 50, 'road-only counterexample has rich non-empty background pixels');
  const roadGood = roadOnly.slice();
  // Input buffers follow GL readPixels orientation (row 0 = bottom), so a
  // top-left patch at y=12..23 occupies bottom-up rows 24..35.
  paintRect(roadGood, rw, 20, 24, 16, 12, [90, 220, 250]); // 192 changed pixels
  const roadGoodResult = evaluateEnvTargetProbe(probe, roadGood, roadOnly, rw, rh);
  assert.equal(roadGoodResult.pass, true, 'visible target patch with road base should PASS');
  assert.equal(roadGoodResult.changedPixels, 192);
  assert.deepEqual(roadGoodResult.bbox, { x: 20, y: 12, w: 16, h: 12 });
  // Threshold boundary: 99 changed pixels fails, 100 passes on a 100x100 frame.
  const bw = 100, bh = 100;
  const base = makeRgbaFrame(bw, bh, [5, 5, 8]);
  const diff99 = base.slice(), diff100 = base.slice();
  paintRect(diff99, bw, 0, 0, 99, 1, [200, 200, 200]);
  paintRect(diff100, bw, 0, 0, 100, 1, [200, 200, 200]);
  assert.equal(evaluateEnvTargetProbe(probe, diff99, base, bw, bh).pass, false, '99 changed pixels must fail minChangedPixels=100');
  assert.equal(evaluateEnvTargetProbe(probe, diff100, base, bw, bh).pass, true, '100 changed pixels must pass');

  // 9e. Real r0008 empty-stage fixtures (downsampled raw RGB, provenance in
  // meta.json) must FAIL the new target-pixel probe; enabled == control because
  // the target component was absent in the captured stage.
  const fixtureDir = path.join(repoRoot, 'tests', 'fixtures', 'env-empty-r0008');
  const fixtureMeta = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'meta.json'), 'utf8'));
  assert.equal(fixtureMeta.release, 'r0008');
  assert.equal(fixtureMeta.fixtures.length, 5, 'five real r0008 empty-stage fixtures must stay committed');
  for (const f of fixtureMeta.fixtures) {
    const rgb = fs.readFileSync(path.join(fixtureDir, f.file));
    assert.equal(rgb.length, fixtureMeta.width * fixtureMeta.height * 3, 'rgb fixture size: ' + f.file);
    assert.match(f.sourceSha256, /^[0-9a-f]{64}$/, 'fixture provenance sha256: ' + f.file);
    const rgba = new Uint8Array(fixtureMeta.width * fixtureMeta.height * 4);
    for (let i = 0; i < fixtureMeta.width * fixtureMeta.height; i++) {
      rgba[i * 4] = rgb[i * 3]; rgba[i * 4 + 1] = rgb[i * 3 + 1]; rgba[i * 4 + 2] = rgb[i * 3 + 2]; rgba[i * 4 + 3] = 255;
    }
    const entry = envEntries.find(e => e.id === f.id);
    assert.ok(entry, 'fixture entry missing from catalog: ' + f.id);
    const targetProbe = envTargetProbePlan(entry)[0];
    const result = evaluateEnvTargetProbe(targetProbe, rgba, rgba, fixtureMeta.width, fixtureMeta.height);
    assert.equal(result.pass, false, 'real r0008 empty stage must FAIL target probe: ' + f.id);
    assert.equal(result.changedPixels, 0, 'real r0008 empty stage has no target diff: ' + f.id);
    assert.equal(result.reason, 'target pixels not detected');
    const stats = { sum: 0, max: 0, bright: 0, freq: new Map() };
    for (let i = 0; i < fixtureMeta.width * fixtureMeta.height; i++) {
      const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      stats.sum += l; if (l > stats.max) stats.max = l; if (l > 90) stats.bright++;
      const q = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      stats.freq.set(q, (stats.freq.get(q) || 0) + 1);
    }
    const n = fixtureMeta.width * fixtureMeta.height;
    assert.ok(stats.sum / n > 9 && stats.max > 50, 'fixture is real dark stage with horizon, not all-black: ' + f.id);
    const issue = envVisibilityIssue({
      layer: 'env', id: f.id, expectedMap: 'neon', mapId: 'neon', mapMatches: true,
      components: entry.preview.stage.components,
      pixel: { samples: n, mean: +(stats.sum / n).toFixed(2), max: +stats.max.toFixed(1), brightPct: +(100 * stats.bright / n).toFixed(2), nonBgPct: 0, colors: stats.freq.size },
      targetProbes: { version: 1, probes: [{ ...targetProbe, ...result }], pass: false },
    }, f.id);
    assert.match(issue, /target-pixel probe failed.*changedPixels=0/, 'envVisibilityIssue must reject real r0008 fixture: ' + f.id);
  }

  // 9f. env.sky.moon body-region probes: real/synthetic RGBA fixtures cover
  // visible crescent, missing moon, top-edge residual, clipped crescent, halo-only
  // and a small defect block.  The diff probe alone passes clipped/halo cases;
  // the body probe must reject them before envVisibilityIssue accepts a card.
  const moonFixtureDir = path.join(repoRoot, 'tests', 'fixtures', 'env-moon-r4');
  const moonMeta = JSON.parse(fs.readFileSync(path.join(moonFixtureDir, 'meta.json'), 'utf8'));
  assert.equal(moonMeta.width, 320);
  assert.equal(moonMeta.height, 240);
  assert.equal(moonMeta.entries.length, 6, 'six moon body-probe fixtures must stay committed');
  const moonFrames = new Map();
  for (const f of moonMeta.entries) {
    const raw = fs.readFileSync(path.join(moonFixtureDir, f.file));
    assert.equal(raw.length, moonMeta.width * moonMeta.height * 4, 'rgba fixture size: ' + f.file);
    assert.equal(f.fileSha256, crypto.createHash('sha256').update(raw).digest('hex'), 'rgba fixture sha256: ' + f.file);
    assert.match(f.sha256Source, /^[0-9a-f]{64}$/, 'fixture provenance source sha256: ' + f.file);
    const body = evaluateEnvBodyProbe(raw, moonMeta.width, moonMeta.height, ENV_MOON_BODY_PROBE);
    assert.equal(body.pass, f.expectedPass, 'moon fixture body probe result: ' + f.file + ' (' + body.reason + ')');
    assert.match(body.reason, new RegExp(f.expectedReason.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    moonFrames.set(f.file, raw);
  }
  const moonEntry = envEntries.find(e => e.id === 'env.sky.moon');
  assert.ok(moonEntry, 'env.sky.moon entry missing');
  const moonPlan = envTargetProbePlan(moonEntry);
  assert.deepEqual(moonPlan[0].bodyProbe, { ...ENV_MOON_BODY_PROBE }, 'moon probe plan must carry the body-region probe');
  const starsEntry = envEntries.find(e => e.id === 'env.sky.gradient-stars');
  assert.ok(starsEntry, 'env.sky.gradient-stars entry missing');
  assert.deepEqual(envTargetProbePlan(starsEntry)[0].bodyProbe, { ...ENV_STARS_BODY_PROBE }, 'sparse star probe must carry the bright-points body probe');
  const cloudsEntry = envEntries.find(e => e.id === 'env.sky.clouds');
  assert.ok(cloudsEntry, 'env.sky.clouds entry missing');
  assert.equal(envTargetProbePlan(cloudsEntry)[0].bodyProbe, undefined, 'clouds rely on the shared diff probe (no bright body requirement)');
  const validMoon = moonFrames.get('valid.rgba');
  const clippedMoon = moonFrames.get('clipped.rgba');
  const missingMoon = moonFrames.get('missing.rgba');
  // Control frame with the visible crescent erased but the rest of the sky kept.
  const moonControl = Buffer.from(validMoon);
  for (let i = 0; i < moonMeta.width * moonMeta.height; i++) {
    const l = 0.2126 * moonControl[i * 4] + 0.7152 * moonControl[i * 4 + 1] + 0.0722 * moonControl[i * 4 + 2];
    if (l >= 150) { moonControl[i * 4] = 14; moonControl[i * 4 + 1] = 10; moonControl[i * 4 + 2] = 24; moonControl[i * 4 + 3] = 255; }
  }
  const validMoonResult = evaluateEnvTargetProbe(moonPlan[0], validMoon, moonControl, moonMeta.width, moonMeta.height);
  assert.equal(validMoonResult.diffPass ?? (validMoonResult.changedPixels >= 100 && validMoonResult.diffPct >= 0.02), true, 'valid moon diff must pass');
  assert.equal(validMoonResult.bodyPass, true, 'valid moon body capsule pass');
  assert.equal(validMoonResult.targetRegionPass, true);
  assert.equal(validMoonResult.pass, true, 'valid moon target probe must PASS');
  const clippedMoonResult = evaluateEnvTargetProbe(moonPlan[0], clippedMoon, moonControl, moonMeta.width, moonMeta.height);
  assert.ok(clippedMoonResult.changedPixels >= 100 && clippedMoonResult.diffPct >= 0.02, 'clipped moon still has large halo diff (regression case)');
  assert.equal(clippedMoonResult.bodyPass, false, 'clipped moon body must FAIL margin/size check');
  assert.equal(clippedMoonResult.pass, false, 'diff-pass + clipped-moon body FAIL must reject the target probe');
  assert.match(clippedMoonResult.reason, /target body not visible.*margin/);
  const missingMoonResult = evaluateEnvTargetProbe(moonPlan[0], missingMoon, missingMoon, moonMeta.width, moonMeta.height);
  assert.equal(missingMoonResult.pass, false, 'missing moon must FAIL target probe');
  assert.equal(missingMoonResult.reason, 'target pixels not detected');
  const missingMoonIssue = envVisibilityIssue({
    layer: 'env', id: 'env.sky.moon', expectedMap: 'neon', mapId: 'neon', mapMatches: true, state: 'race',
    components: moonEntry.preview.stage.components,
    pixel: { width: moonMeta.width, height: moonMeta.height, samples: moonMeta.width * moonMeta.height, mean: 20, max: 105.5, brightPct: 0, nonBgPct: 60, colors: 100 },
    targetProbes: { version: 1, probes: [{ ...moonPlan[0], ...clippedMoonResult }], pass: false },
  }, 'env.sky.moon');
  assert.match(missingMoonIssue, /target-pixel probe failed.*bodyPass=false.*bodyReason=body bbox violates required edge margin/, 'envVisibilityIssue must reject a diff-pass/body-fail moon probe');

  console.log('VISUAL EVIDENCE TOOL TEST OK', JSON.stringify({
    migration: r1.id, releases: manifest.releases.length, verifyFiles: okVerify.checkedFiles,
    verifyLinks: okVerify.linkedFiles, plannedStages: plan.stageSpecs.length,
    plannedPairs: plan.pairScenarios.length, plannedSeqs: plan.seqSpecs.length,
    generic: plan.genericEntries,
    catalogEntries: realCatalog.entries.length,
    cosmeticSpecs: cosmeticSpecs.length,
    fullPlanCosmeticSpecs: plannedCos.length,
    freshLiveCovered: freshVerify.coverage.captured,
    freshImageOnly: freshVerify.coverage.imageOnly,
    syntheticImageOnly: {
      id: syntheticImageOnlyId,
      reasonedOk: reasonedImageOnlyVerify.ok,
      missingReasonNamed: Boolean(reasonErr && reasonErr.includes(targetImageOnly.id)),
    },
  }));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
