// Fast zero-browser test for tools/visual-evidence (manifest v2 migration,
// append-only release metadata, index panes/links, verifyEvidence, capture planning).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createRelease,
  findPreviousAfter,
  migrateManifestData,
  migrateManifest,
  nextReleaseId,
  syncTopLevel,
  verifyEvidence,
  manifestFile,
} from '../../tools/visual-evidence/lib/manifest.mjs';
import { writeIndex } from '../../tools/visual-evidence/lib/index-render.mjs';
import { planCapture } from '../../tools/visual-evidence/lib/detect.mjs';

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
  const okVerify = verifyEvidence(out, manifest);
  assert.equal(okVerify.errors.length, 0, 'unexpected verify errors: ' + okVerify.errors.join('; '));
  assert.equal(okVerify.ok, true);
  assert.ok(okVerify.checkedFiles >= 4);
  assert.ok(okVerify.linkedFiles >= 4);

  fs.rmSync(path.join(out, 'releases', 'r0002', 'stages', 's2__after.png'));
  const badVerify = verifyEvidence(out, manifest);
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

  console.log('VISUAL EVIDENCE TOOL TEST OK', JSON.stringify({
    migration: r1.id, releases: manifest.releases.length, verifyFiles: okVerify.checkedFiles,
    verifyLinks: okVerify.linkedFiles, plannedStages: plan.stageSpecs.length,
    plannedPairs: plan.pairScenarios.length, plannedSeqs: plan.seqSpecs.length,
    generic: plan.genericEntries,
  }));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
