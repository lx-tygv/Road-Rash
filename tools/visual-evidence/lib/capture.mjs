// Capture engines for stage pairs, real-map pairs, pilot frame sequences and
// generic catalog stages. All outputs are written under the evidence root;
// manifest paths are stored relative to that root.

import fs from 'node:fs';
import path from 'node:path';
import { sleep, waitFor, mkdirp, writeJson } from './browser.mjs';
import {
  stageCfg,
  raceSetupScript,
  raceTriggerScript,
  pickNearestFrames,
  buildContactHTML,
  buildPlayerHTML,
} from './scenarios.mjs';

function safeName(id) {
  return String(id).replace(/[^a-z0-9._-]+/gi, '_');
}

function relJoin(...parts) {
  return parts.filter(Boolean).join('/').replace(/\\/g, '/');
}

function cleanPageErrors(page, label) {
  if (page.errors.length) {
    const errs = page.errors.slice();
    page.errors = [];
    throw new Error(`page errors (${label}): ` + errs.join(' | '));
  }
}

// ---------------------------------------------------------------------------
// Workbench isolated stages (configured pilot/batch targets)
// ---------------------------------------------------------------------------
export async function captureStages({ page, outRoot, releaseDirRel, currentHtml, specs, previousAfter, commit, toLabel }) {
  page.resetErrors();
  await page.ensureGameBoot(currentHtml, 'current');
  const shots = {};
  const capturedSpecs = [];
  for (const spec of specs) {
    const cfg = stageCfg(spec);
    const info = await page.eval(`(async () => {
      const dbg = window.__game, G = dbg.G;
      const cfg = ${JSON.stringify(cfg)};
      const equip = ${JSON.stringify(spec.equip || null)};
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      dbg.freeze(false);
      dbg.previewStage(null);
      if (equip && dbg.equipCosmetic) dbg.equipCosmetic(equip.slot, equip.id);
      dbg.previewStage(cfg);
      if (dbg.previewFreezeSim) dbg.previewFreezeSim(true);
      if (dbg.previewResetEffect) dbg.previewResetEffect({ layer: cfg.layer, target: cfg.target });
      const p0 = G.player;
      if (p0) {
        p0.overdriveT = 0; p0.overdrive = 0; p0.shieldT = 0; p0.shieldBreakT = 0; p0.ramT = 0;
        p0.weaponCharges = 0; p0.weaponT = 0; p0.boosting = false; p0.nitro = 0; p0._wasBoost = false;
        p0.attackAnim = null; p0.attackCooldown = 0; p0.alive = true; p0.invuln = 99; p0.health = 100;
        p0._previewBoostT = 0; p0._previewAuraT = 0; p0._plumeOnT = 0; p0._plumeOffT = 0; p0._plumeT = 0;
        p0._auraPulseT = 0; p0._auraOrbitT = 0; p0._auraPillarT = 0;
      }
      if (dbg.INPUT && dbg.INPUT.keys) dbg.INPUT.keys = {};
      await sleep(70);
      ${spec.trigger || ''}
      await sleep(${spec.waitMs || 60});
      const p = G.player;
      const st = (typeof dbg.__fxStats === 'function' ? dbg.__fxStats() : (typeof window.__fxStats === 'function' ? window.__fxStats() : null));
      const state = typeof dbg.previewStageState === 'function' ? dbg.previewStageState() : null;
      dbg.freeze(true);
      if (dbg.renderOnce) { dbg.renderOnce(); dbg.renderOnce(); }
      const out = {
        build: 'current',
        state: G.state,
        preview: state,
        parts: dbg.PARTS ? dbg.PARTS.count : null,
        diag: {
          pAlive: !!(p && p.alive), frozen: !!G.frozen, simFrozen: !!(state && state.simFrozen),
          previewEnabled: !!(state && state.enabled), target: state ? state.target : '',
          loopErr: window.__loopErr || null, pZ: p ? p.z : null, shieldT: p ? p.shieldT : null,
          odT: p ? p.overdriveT : null, boostT: p ? p._previewBoostT : null, auraT: p ? p._previewAuraT : null,
          plumeOnT: p ? p._plumeOnT : null,
        },
        fxStats: st ? {
          quality: st.quality, fxTier: st.fxTier, coreCount: st.coreCount, secondaryCount: st.secondaryCount,
          ambientCount: st.ambientCount, activeLights: st.activeLights, distortionCount: st.distortionCount,
          particleDrawCalls: st.particleDrawCalls, distortionDrawCalls: st.distortionDrawCalls,
          postPasses: st.postPasses, lightCount: st.lightCount, lights: st.lights,
          overflowEvictions: st.overflowEvictions, vboRebuilds: st.vboRebuilds,
        } : null,
        glError: (() => { try { return dbg.R.gl.getError(); } catch (e) { return -1; } })(),
        errors: window.__errors || null,
      };
      return out;
    })()`);
    const rel = relJoin(releaseDirRel, 'stages', `${safeName(spec.id)}__after.png`);
    const file = path.join(outRoot, ...rel.split('/'));
    await sleep(60);
    await page.screenshot(file);
    const before = previousAfter('stages', spec.id);
    shots[spec.id] = {
      before: before || null,
      after: { file: rel, commit, label: toLabel, ...info },
    };
    capturedSpecs.push(spec);
    console.log(`[stage] ${spec.id} after parts=${info.parts} core=${info.fxStats?.coreCount ?? '-'} sec=${info.fxStats?.secondaryCount ?? '-'} lights=${info.fxStats?.activeLights ?? '-'} -> ${rel}`);
  }
  await page.eval(`(() => { const dbg = window.__game; try { dbg.freeze(false); dbg.previewStage(null); dbg.previewFreezeSim && dbg.previewFreezeSim(false); } catch (e) {} return true; })()`);
  cleanPageErrors(page, 'stages');
  return {
    generatedAt: new Date().toISOString(),
    specs: capturedSpecs,
    shots,
  };
}

// ---------------------------------------------------------------------------
// Real-map / real-flow pairs
// ---------------------------------------------------------------------------
export async function captureRacePairs({ page, outRoot, releaseDirRel, currentHtml, scenarios, previousAfter, commit, toLabel }) {
  page.resetErrors();
  await page.ensureGameBoot(currentHtml, 'current');
  const pairs = {};
  const captured = [];
  for (const sc of scenarios) {
    const info = await page.eval(`(async () => {
      const dbg = window.__game, G = dbg.G, R = dbg.R;
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      {
        ${raceSetupScript(sc)}
      }
      const triggerInfo = {};
      {
        ${raceTriggerScript(sc)}
      }
      G.frozen = true;
      await sleep(70);
      if (dbg.renderOnce) { dbg.renderOnce(); dbg.renderOnce(); }
      const st = typeof dbg.__fxStats === 'function' ? dbg.__fxStats() : null;
      const gl = R.gl;
      const errs = []; let e; while ((e = gl.getError()) !== gl.NO_ERROR) errs.push(e);
      const dom = {};
      try {
        dom.sparks = document.querySelectorAll('#results .spark, #results .grade-sparks .spark').length;
        dom.confetti = document.querySelectorAll('#results .confetti, #results .res-confetti i, #results .res-confetti span').length;
        dom.resultsVisible = !document.getElementById('results')?.classList.contains('hidden');
      } catch (err) {}
      return {
        build: 'current',
        map: dbg.mapInfo().id,
        state: G.state,
        frozen: !!G.frozen,
        parts: dbg.PARTS ? dbg.PARTS.count : null,
        fxStats: st ? {
          quality: st.quality, fxTier: st.fxTier, coreCount: st.coreCount, secondaryCount: st.secondaryCount,
          ambientCount: st.ambientCount, activeLights: st.activeLights, distortionCount: st.distortionCount,
          particleDrawCalls: st.particleDrawCalls, distortionDrawCalls: st.distortionDrawCalls,
          postPasses: st.postPasses, overflowEvictions: st.overflowEvictions, vboRebuilds: st.vboRebuilds,
        } : null,
        calls: (R.stats && R.stats.calls) || 0,
        audioMuted: !!(dbg.AUDIO && (typeof dbg.AUDIO.isMuted === 'function' ? dbg.AUDIO.isMuted() : dbg.AUDIO.muted)),
        glErrors: errs,
        dom,
        triggerInfo: ${JSON.stringify(sc.kind)} === 'env' ? null : (typeof triggerInfo !== 'undefined' ? triggerInfo : null),
      };
    })()`);
    const rel = relJoin(releaseDirRel, 'maps', `${safeName(sc.id)}__after.png`);
    await page.screenshot(path.join(outRoot, ...rel.split('/')));
    const before = previousAfter('mapPairs', sc.id);
    pairs[sc.id] = {
      before: before || null,
      after: { file: rel, commit, label: toLabel, ...info },
    };
    captured.push(sc);
    console.log(`[map] ${sc.id} after map=${info.map} parts=${info.parts} core=${info.fxStats?.coreCount ?? '-'} sec=${info.fxStats?.secondaryCount ?? '-'} lights=${info.fxStats?.activeLights ?? '-'} -> ${rel}`);
    await page.eval(`(() => { const dbg = window.__game; try { dbg.freeze(false); dbg.INPUT.keys = {}; } catch (e) {} return true; })()`);
    await sleep(60);
  }
  await page.eval(`(() => { const dbg = window.__game; try { dbg.freeze(false); dbg.returnToTitle && dbg.returnToTitle(); } catch (e) {} return true; })()`);
  cleanPageErrors(page, 'map pairs');
  return {
    generatedAt: new Date().toISOString(),
    quality: 'high',
    scenarios: captured,
    pairs,
  };
}

// Deterministic fallback for frame sequences: Chrome's headless screencast can drop
// frames under load (especially the first 0-40ms of a burst). Re-trigger the preview
// per target with a fixed RNG seed, freeze the sim at the target age and take a
// stable screenshot, so every 3x3 cell captures the intended envelope phase.
const DET_RAND_INIT = `(() => {
  if (!window.__origRandom) window.__origRandom = Math.random;
  window.__detRandSeed = 0x9e3779b9;
  window.__detRand = () => {
    let t = window.__detRandSeed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  Math.random = window.__detRand;
  return true;
})()`;

async function captureDeterministicFrames({ page, dir, spec, cfg }) {
  await page.eval(`(async () => {
    const dbg = window.__game;
    dbg.freeze(false);
    if (dbg.previewFreezeSim) dbg.previewFreezeSim(true);
    ${DET_RAND_INIT};
    return true;
  })()`);
  const framesMeta = [];
  const samples = [];
  for (const target of spec.targets) {
    const snap = await page.eval(`(async () => {
      const dbg = window.__game, G = dbg.G;
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      dbg.freeze(false);
      if (dbg.previewResetEffect) dbg.previewResetEffect({ layer: ${JSON.stringify(cfg.layer)}, target: ${JSON.stringify(cfg.target)} });
      window.__detRandSeed = 0x9e3779b9;
      await sleep(36);
      let rel = ${target};
      if (${target} >= 0) {
        const t0 = performance.now();
        ${spec.trigger}
        await sleep(${target});
        rel = +(performance.now() - t0).toFixed(1);
        dbg.freeze(true);
        if (dbg.renderOnce) dbg.renderOnce();
      } else {
        dbg.freeze(true);
        if (dbg.renderOnce) dbg.renderOnce();
      }
      await sleep(45);
      const st = typeof dbg.__fxStats === 'function' ? dbg.__fxStats() : null;
      const f = G.fx || {};
      return { rel, parts: dbg.PARTS ? dbg.PARTS.count : 0,
        core: st ? st.coreCount : 0, sec: st ? st.secondaryCount : 0, amb: st ? st.ambientCount : 0,
        lights: st ? st.activeLights : 0, distort: st ? st.distortionCount : 0,
        hitstop: +(f.hitStop || 0).toFixed(3), slowMo: +(f.slowMo || 0).toFixed(3), boostT: 0, auraT: 0 };
    })()`);
    const jpg = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 88, fromSurface: true, captureBeyondViewport: false });
    const name = `frame-${String(framesMeta.length).padStart(4, '0')}.jpg`;
    fs.writeFileSync(path.join(dir, name), Buffer.from(jpg.data, 'base64'));
    const relMs = target < 0 ? target : snap.rel;
    framesMeta.push({ file: name, relMs });
    samples.push({ ...snap, rel: relMs });
  }
  await page.eval(`(() => {
    const dbg = window.__game;
    try { dbg.freeze(false); } catch (e) {}
    if (window.__origRandom) Math.random = window.__origRandom;
    return true;
  })()`);
  return { framesMeta, samples, selected: framesMeta.slice() };
}

function sequenceCoversTargets(frames, targets) {
  if (!frames || frames.length < 6) return false;
  return targets.every(t => {
    if (t < 0) return frames.some(f => Math.abs(f.relMs - t) <= 80);
    return frames.some(f => f.relMs >= t - 8 && f.relMs <= t + 30);
  });
}

// ---------------------------------------------------------------------------
// Pilot frame sequences (raw JPEG frames + contact PNG + HTML player)
// ---------------------------------------------------------------------------
export async function captureSequences({ page, outRoot, releaseDirRel, currentHtml, specs, previousAfter, commit, toLabel }) {
  page.resetErrors();
  await page.ensureGameBoot(currentHtml, 'current');
  const items = {};
  for (const spec of specs) {
    // The previous sequence navigated to its contact.html; re-open the game build.
    await page.ensureGameBoot(currentHtml, 'current');
    const cfg = stageCfg({
      layer: spec.layer, target: spec.target, carrier: spec.carrier, loopMs: 2000,
    });
    await page.eval(`(async () => {
      const dbg = window.__game;
      const cfg = ${JSON.stringify(cfg)};
      const eq = ${JSON.stringify(spec.equip || null)};
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      if (dbg.setQuality) dbg.setQuality('ultra');
      dbg.previewStage(null);
      if (eq && dbg.equipCosmetic) dbg.equipCosmetic(eq.slot, eq.id);
      dbg.previewStage(cfg);
      if (dbg.previewFreezeSim) dbg.previewFreezeSim(true);
      if (dbg.previewResetEffect) dbg.previewResetEffect({ layer: cfg.layer, target: cfg.target });
      await sleep(140);
      return true;
    })()`);
    page.frames = [];
    page.screencastOn = true;
    await page.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 960, maxHeight: 540, everyNthFrame: 1 });
    await sleep(260);
    await page.eval(`(() => {
      const dbg = window.__game, G = dbg.G, p = G.player;
      window.__seq = { active: true, triggerPerf: null, triggerEpochMs: null, samples: [] };
      const tick = () => {
        if (!window.__seq || !window.__seq.active) return;
        const rel = window.__seq.triggerPerf != null ? +(performance.now() - window.__seq.triggerPerf).toFixed(1) : null;
        let st = null;
        if (typeof dbg.__fxStats === 'function') { try { st = dbg.__fxStats(); } catch (e) { st = null; } }
        window.__seq.samples.push({
          rel,
          parts: dbg.PARTS ? dbg.PARTS.count : null,
          core: st ? st.coreCount : null, sec: st ? st.secondaryCount : null, amb: st ? st.ambientCount : null,
          lights: st ? st.activeLights : null, distort: st ? st.distortionCount : null,
          hitstop: +(G.fx.hitStop || 0).toFixed(3), slowMo: +(G.fx.slowMo || 0).toFixed(3),
          boostT: +(p._previewBoostT || 0).toFixed(3), auraT: +(p._previewAuraT || 0).toFixed(3),
        });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      return true;
    })()`);
    await sleep(50);
    const trig = await page.eval(`(() => {
      const dbg = window.__game, G = dbg.G, p = G.player;
      const t = performance.now();
      window.__seq.triggerPerf = t;
      window.__seq.triggerEpochMs = performance.timeOrigin + t;
      ${spec.trigger}
      return { triggerPerf: +t.toFixed(2), triggerEpochMs: window.__seq.triggerEpochMs };
    })()`);
    await sleep(spec.durationMs);
    const data = await page.eval(`(() => {
      const dbg = window.__game;
      window.__seq.active = false;
      return {
        triggerEpochMs: window.__seq.triggerEpochMs,
        triggerPerf: window.__seq.triggerPerf,
        samples: window.__seq.samples.slice(),
        stage: typeof dbg.previewStageState === 'function' ? dbg.previewStageState() : null,
        stats: typeof dbg.__fxStats === 'function' ? dbg.__fxStats() : null,
      };
    })()`);
    page.screencastOn = false;
    await page.send('Page.stopScreencast');
    await sleep(120);
    const rawFrames = page.frames.slice();
    const aligned = [];
    for (const f of rawFrames) {
      const ts = Number(f.metadata.timestamp);
      if (!Number.isFinite(ts)) continue;
      const relMs = ts * 1000 - data.triggerEpochMs;
      aligned.push({ relMs, data: f.data, metadata: f.metadata });
    }
    console.log(`[seq] ${spec.id}: screencast frames=${rawFrames.length} range=${aligned.length ? Math.round(aligned[0].relMs) + '..' + Math.round(aligned[aligned.length - 1].relMs) : 'none'}ms`);
    if (!aligned.length) throw new Error('no screencast frames for ' + spec.id);
    const win = aligned.filter(f => f.relMs >= -170 && f.relMs <= spec.durationMs + 140);
    let frameSet = win;
    if (!frameSet.length) {
      const n = aligned.length;
      frameSet = aligned.map((f, i) => ({ ...f, relMs: -120 + (spec.durationMs + 240) * (i / Math.max(1, n - 1)) }));
    }
    const dirRel = relJoin(releaseDirRel, 'sequences', `${spec.id}__after`);
    const dir = path.join(outRoot, ...dirRel.split('/'));
    mkdirp(dir);
    for (const old of fs.readdirSync(dir)) {
      if (/^frame-\d+\.jpg$/.test(old)) fs.unlinkSync(path.join(dir, old));
    }
    let framesMeta = [];
    frameSet.forEach((f, i) => {
      const name = `frame-${String(i).padStart(4, '0')}.jpg`;
      fs.writeFileSync(path.join(dir, name), Buffer.from(f.data, 'base64'));
      framesMeta.push({ file: name, relMs: +f.relMs.toFixed(1) });
    });
    let selected = pickNearestFrames(framesMeta, spec.targets).slice(0, 9);
    let frameSamples = null;
    let captureMode = 'screencast';
    if (spec.captureMode === 'deterministic' || process.env.VE_SEQ_MODE === 'deterministic' || !sequenceCoversTargets(framesMeta, spec.targets)) {
      for (const old of fs.readdirSync(dir)) {
        if (/^frame-\d+\.jpg$/.test(old)) fs.unlinkSync(path.join(dir, old));
      }
      const det = await captureDeterministicFrames({ page, dir, spec, cfg });
      framesMeta = det.framesMeta;
      frameSamples = det.samples;
      selected = det.selected;
      captureMode = 'deterministic-screenshots';
      console.log(`[seq] ${spec.id}: deterministic fallback frames=${framesMeta.length} rel=${framesMeta.map(f => Math.round(f.relMs)).join(',')}`);
    }
    const contactSamples = frameSamples || data.samples;
    const subtitle = commit;
    const labelText = 'AFTER · ' + toLabel;
    const contactHtml = buildContactHTML(spec.title, subtitle, spec.phaseNote, selected, contactSamples, 'current', spec, labelText);
    fs.writeFileSync(path.join(dir, 'contact.html'), contactHtml);
    const playerHtml = buildPlayerHTML(spec.title, subtitle, spec.phaseNote, framesMeta, contactSamples, 'current', spec, trig, labelText);
    fs.writeFileSync(path.join(dir, 'player.html'), playerHtml);
    await page.setViewport(1560, 1200);
    await page.navigateHTML(path.join(dir, 'contact.html'));
    await waitFor(() => page.eval(`Array.from(document.images).every(im => im.complete && im.naturalWidth > 0)`), 8000, 'contact images ' + spec.id);
    await page.screenshot(path.join(dir, 'contact.png'));
    await page.setViewport(960, 540);
    page.currentGameUrl = null;
    page.gameActive = false;
    const meta = {
      id: spec.id, title: spec.title, build: 'current', buildKey: 'after', commit, label: toLabel,
      target: spec.target, layer: spec.layer, carrier: spec.carrier,
      cfg, trigger: spec.trigger, triggerInfo: trig, durationMs: spec.durationMs, phaseNote: spec.phaseNote,
      rawFrameCount: rawFrames.length, frameCount: framesMeta.length, frames: framesMeta, selected,
      captureMode, frameSamples, contactPng: 'contact.png', contactHtml: 'contact.html', playerHtml: 'player.html',
      samples: data.samples, stageState: data.stage, finalStats: data.stats,
      clockAlignment: { triggerEpochMs: data.triggerEpochMs, note: 'relMs = screencast metadata.timestamp*1000 - triggerEpochMs' },
    };
    writeJson(path.join(dir, 'meta.json'), meta);
    const after = {
      dir: dirRel,
      contactPng: `${dirRel}/contact.png`,
      contactHtml: `${dirRel}/contact.html`,
      playerHtml: `${dirRel}/player.html`,
      metaJson: `${dirRel}/meta.json`,
      rawFrameCount: rawFrames.length,
      frameCount: framesMeta.length,
      selected,
      commit,
      label: toLabel,
    };
    const before = previousAfter('sequences', spec.id);
    items[spec.id] = { before: before || null, after };
    console.log(`[seq] saved ${spec.id} after: kept ${framesMeta.length}/${rawFrames.length} frames, selected ${selected.length} -> ${dirRel}/contact.png`);
  }
  cleanPageErrors(page, 'sequences');
  return {
    generatedAt: new Date().toISOString(),
    note: '三段节奏由图序列展示：contact.png 为 3x3 采样接触表；player.html 可逐帧/自动播放全部原始 JPEG 帧；meta.json 含 rAF 样本（parts/core/sec/amb/lights 等）。',
    items,
  };
}

// ---------------------------------------------------------------------------
// Generic catalog stage capture through the existing workbench preview page
// (covers any live catalog entry changed outside the configured scenarios)
// ---------------------------------------------------------------------------
const LAYER_GROUP = {
  fx: '自动收录 / FX',
  cosmetic: '自动收录 / 预设',
  env: '自动收录 / 环境',
  post: '自动收录 / 后期',
  ui: '自动收录 / UI',
};

function genericWaitMs(entry) {
  const layer = entry.layer || '';
  const id = entry.id || '';
  const kind = entry.preview && entry.preview.stage && entry.preview.stage.kind;
  if (kind === 'continuous') return 650;
  if (layer === 'post') return 40;
  if (layer === 'ui') return 220;
  if (layer === 'env') return 150;
  if (/shield/.test(id)) return 720;
  if (/lightning/.test(id)) return 80;
  return 140;
}

export function buildGenericStageSpec(entry) {
  const st = entry.preview && entry.preview.stage ? entry.preview.stage : {};
  return {
    id: `auto__${entry.id}`,
    group: LAYER_GROUP[entry.layer] || '自动收录',
    layer: entry.layer,
    target: st.target || entry.id,
    carrier: st.carrier || 'none',
    components: Array.isArray(st.components) ? st.components : [],
    context: st.context || '',
    targetSelector: st.targetSelector || '',
    contextSelector: st.contextSelector || '',
    loopMs: st.loopMs || 2000,
    auto: true,
    entryId: entry.id,
    note: (entry.name || entry.id) + ' · 自动收录的工作台独立舞台（catalog preview.stage / recipe）',
  };
}

export async function captureGenericStage({ page, serverUrl, outRoot, releaseDirRel, entry, previousAfter, commit, toLabel, waitMsOverride = null }) {
  const id = entry.id;
  const url = `${serverUrl}/preview.html?id=${encodeURIComponent(id)}&capture=1&bg=0&loop=0&sound=0`;
  await page.resetErrors();
  await page.navigate(url);
  await waitFor(() => page.eval(`window.__previewState && (window.__previewState.status === 'ready' || window.__previewState.status === 'error')`), 20000, 'preview ready ' + id);
  const state0 = await page.eval(`window.__previewState`);
  if (!state0 || state0.status === 'error' || !state0.stageActive || state0.fallback) {
    throw new Error(`generic stage ${id} failed: ${state0 ? (state0.message || state0.status) : 'no state'}`);
  }
  const kind = entry.preview.stage.kind || 'discrete';
  if (kind !== 'continuous') {
    const retrig = await page.eval(`(async () => {
      try { await window.__previewSession.retriggerTarget(); return { ok: true }; }
      catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    })()`);
    if (!retrig || !retrig.ok) throw new Error(`generic stage ${id} retrigger failed: ${retrig && retrig.error}`);
    await sleep(waitMsOverride != null ? waitMsOverride : genericWaitMs(entry));
  } else {
    await sleep(waitMsOverride != null ? waitMsOverride : genericWaitMs(entry));
  }
  const info = await page.eval(`(() => {
    const frame = document.querySelector('#preview-frame');
    const win = frame && frame.contentWindow;
    const dbg = win && win.__game;
    let st = null;
    if (dbg && typeof dbg.__fxStats === 'function') { try { st = dbg.__fxStats(); } catch (e) { st = null; } }
    try { if (dbg) { dbg.freeze(true); if (dbg.renderOnce) { dbg.renderOnce(); dbg.renderOnce(); } } } catch (e) {}
    const st2 = dbg && typeof dbg.__fxStats === 'function' ? (() => { try { return dbg.__fxStats(); } catch (e) { return st; } })() : st;
    const s = st2 || st;
    return {
      build: 'current',
      autoEntryId: ${JSON.stringify(id)},
      state: dbg && dbg.G ? dbg.G.state : null,
      preview: ${JSON.stringify(state0)},
      parts: dbg && dbg.PARTS ? dbg.PARTS.count : null,
      fxStats: s ? {
        quality: s.quality, fxTier: s.fxTier, coreCount: s.coreCount, secondaryCount: s.secondaryCount,
        ambientCount: s.ambientCount, activeLights: s.activeLights, distortionCount: s.distortionCount,
        particleDrawCalls: s.particleDrawCalls, distortionDrawCalls: s.distortionDrawCalls,
        postPasses: s.postPasses, lightCount: s.lightCount, lights: s.lights,
        overflowEvictions: s.overflowEvictions, vboRebuilds: s.vboRebuilds,
      } : null,
      glError: (() => { try { return dbg && dbg.R && dbg.R.gl ? dbg.R.gl.getError() : -1; } catch (e) { return -1; } })(),
      errors: (win && win.__errors) || null,
    };
  })()`);
  const rel = relJoin(releaseDirRel, 'stages', `auto__${safeName(id)}__after.png`);
  await page.screenshot(path.join(outRoot, ...rel.split('/')));
  cleanPageErrors(page, 'generic stage ' + id);
  const spec = buildGenericStageSpec(entry);
  const before = previousAfter('stages', spec.id);
  return {
    spec,
    shot: {
      before: before || null,
      after: { file: rel, commit, label: toLabel, ...info },
    },
  };
}
