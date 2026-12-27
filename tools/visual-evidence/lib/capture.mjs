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
export async function captureStages({ page, outRoot, releaseDirRel, currentHtml, specs, previousAfter, commit, toLabel, gitInfo = {} }) {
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
      if (equip && dbg.unlockAllAch) { try { dbg.unlockAllAch(); } catch (e) {} }
      if (equip && dbg.achSetPreview) { try { dbg.achSetPreview(equip.slot, equip.id); } catch (e) {} }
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
      after: { file: rel, commit: gitInfo.commit || commit, dirty: !!gitInfo.dirty, sourceTreeHash: gitInfo.sourceTreeHash || '', label: toLabel, ...info },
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

// Real continuous sequence timing tolerances (no deterministic re-trigger or
// synthetic frames): the stream is recorded continuously across ONE hit, then
// frames nearest to each target are selected by their real simAgeMs / relMs.
// +4ms can only land on the first rAF after the trigger, so allow ~1-2 frames.
const SEQ_TIME_TOL_MS = 20;
const SEQ_PRE_TOL_MS = 18;

function sequenceCoversTargets(frames, targets) {
  if (!frames || frames.length !== targets.length) return false;
  return targets.every((t, i) => {
    const f = frames[i];
    if (!f) return false;
    if (t < 0) return Math.abs(f.relMs - t) <= SEQ_PRE_TOL_MS;
    return typeof f.simAgeMs === 'number' && Math.abs(f.simAgeMs - t) <= SEQ_TIME_TOL_MS;
  });
}

// ---------------------------------------------------------------------------
// Pilot frame sequences (raw JPEG frames + contact PNG + HTML player)
// ---------------------------------------------------------------------------
export async function captureSequences({ page, outRoot, releaseDirRel, currentHtml, specs, previousAfter, commit, toLabel, gitInfo = {} }) {
  page.resetErrors();
  await page.ensureGameBoot(currentHtml, 'current');
  const items = {};
  for (const spec of specs) {
    const errBase = page.errors.length;
    await page.ensureGameBoot(currentHtml, 'current');
    await page.setViewport(960, 540);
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
      if (dbg.unlockAllAch) { try { dbg.unlockAllAch(); } catch (e) {} }
      if (eq && dbg.achSetPreview) { try { dbg.achSetPreview(eq.slot, eq.id); } catch (e) {} }
      if (eq && dbg.equipCosmetic) dbg.equipCosmetic(eq.slot, eq.id);
      dbg.previewStage(cfg);
      if (dbg.previewFreezeSim) dbg.previewFreezeSim(true);
      if (dbg.previewResetEffect) dbg.previewResetEffect({ layer: cfg.layer, target: cfg.target });
      await sleep(160);
      return true;
    })()`);
    const targetsSorted = spec.targets.slice().sort((a, b) => a - b);
    // One continuous hit: real rAF loop advances the sim; on the capture rAF (after the game's
    // own _frame has rendered) the WebGL canvas is read synchronously via toDataURL, so each
    // target gets the real frame at that exact simulation age — no CDP roundtrip latency, no
    // retrigger, no frozen/forced substitute.
    const capture = await page.eval(`(async () => {
      const dbg = window.__game, G = dbg.G, p = G.player;
      const canvas = document.getElementById('gl');
      const targets = ${JSON.stringify(targetsSorted)};
      const preT = targets.find(t => t < 0);
      const postTargets = targets.filter(t => t >= 0).slice().sort((a, b) => a - b);
      if (typeof dbg.previewResetEffect === 'function') dbg.previewResetEffect({ layer: ${JSON.stringify(spec.layer)}, target: ${JSON.stringify(spec.target)} });
      const shots = [], samples = [], preBuf = [];
      let T0 = null;
      let triggerPerf = 0, triggerSimTime = 0, triggered = false;
      const postLeft = postTargets.slice();
      const snapStats = st => ({
        parts: dbg.PARTS ? dbg.PARTS.count : null,
        core: st ? st.coreCount : null, sec: st ? st.secondaryCount : null, amb: st ? st.ambientCount : null,
        lights: st ? st.activeLights : null, distort: st ? st.distortionCount : null,
        hitstop: +(G.fx.hitStop || 0).toFixed(3), slowMo: +(G.fx.slowMo || 0).toFixed(3),
        boostT: +(p._previewBoostT || 0).toFixed(3), auraT: +(p._previewAuraT || 0).toFixed(3),
      });
      const readCanvas = () => canvas.toDataURL('image/jpeg', 0.9);
      await new Promise(resolve => {
        let watchdog = 0;
        const tick = () => {
          const now = performance.now();
          let st = null;
          if (typeof dbg.__fxStats === 'function') { try { st = dbg.__fxStats(); } catch (e) { st = null; } }
          const simTime = st && st.simTime != null ? st.simTime : null;
          if (!triggered) {
            if (T0 == null) T0 = now + 140;
            // keep a rolling pre-trigger frame buffer near T0-50 (no stale frame reuse)
            if (now >= T0 - 82) {
              preBuf.push({ perf: +now.toFixed(2), simTime, dataUrl: readCanvas(), stats: snapStats(st) });
              if (preBuf.length > 8) preBuf.shift();
            }
            if (now >= T0) {
              const want = now - 50;
              let best = null, bestD = Infinity;
              for (const c of preBuf) { const d = Math.abs(c.perf - want); if (d < bestD) { bestD = d; best = c; } }
              const late = now > T0 + 24;
              if (preT != null && (late || !best || bestD > 22)) {
                // a hitch moved us past the pre-roll window; re-anchor and try again
                T0 = now + 140; preBuf.length = 0;
              } else {
                triggered = true;
                triggerPerf = now;
                triggerSimTime = simTime != null ? simTime : 0;
                if (preT != null && best) {
                  shots.push({ target: preT, perf: best.perf, simTime: best.simTime, dataUrl: best.dataUrl, stats: best.stats });
                }
                ${spec.trigger};
              }
            }
          }
          if (triggered) {
            const simAge = simTime != null ? (simTime - triggerSimTime) * 1000 : (now - triggerPerf);
            if (postLeft.length && simAge >= postLeft[0] - 0.5) {
              const t = postLeft.shift();
              shots.push({ target: t, perf: +now.toFixed(2), simTime, dataUrl: readCanvas(), stats: snapStats(st) });
            }
            if (!postLeft.length) {
              samples.push({ perf: +now.toFixed(2), simTime, simAgeMs: +simAge.toFixed(2), relMs: +(now - triggerPerf).toFixed(2), stats: snapStats(st) });
              resolve(true);
              return;
            }
          }
          samples.push({ perf: +now.toFixed(2), simTime, relMs: triggered ? +(now - triggerPerf).toFixed(2) : null, stats: snapStats(st) });
          if (++watchdog > 260) { resolve(false); return; }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      return {
        triggerPerf: +triggerPerf.toFixed(2), triggerSimTime: +(triggerSimTime || 0).toFixed(4),
        triggerEpochMs: triggerPerf ? performance.timeOrigin + triggerPerf : null,
        shots, samples,
        stage: typeof dbg.previewStageState === 'function' ? dbg.previewStageState() : null,
        stats: typeof dbg.__fxStats === 'function' ? dbg.__fxStats() : null,
      };
    })()`);
    const trig = { triggerPerf: capture.triggerPerf, triggerSimTime: capture.triggerSimTime, triggerEpochMs: capture.triggerEpochMs };
    if (!capture.shots || capture.shots.length !== targetsSorted.length) {
      throw new Error(`sequence capture failed for ${spec.id}: got ${capture.shots ? capture.shots.length : 0}/${targetsSorted.length} shots (triggered=${!!capture.triggerPerf})`);
    }
    const samples = (capture.samples || []).map(sm => {
      const st = sm.stats || {};
      return {
        perf: sm.perf, simTime: sm.simTime, relMs: sm.relMs,
        simAgeMs: sm.simTime != null && capture.triggerSimTime != null ? +((sm.simTime - capture.triggerSimTime) * 1000).toFixed(2) : null,
        parts: st.parts, core: st.core, sec: st.sec, amb: st.amb, lights: st.lights,
        distort: st.distort, hitstop: st.hitstop, slowMo: st.slowMo, boostT: st.boostT, auraT: st.auraT,
      };
    });
    const dirRel = relJoin(releaseDirRel, 'sequences', `${spec.id}__after`);
    const dir = path.join(outRoot, ...dirRel.split('/'));
    mkdirp(dir);
    for (const old of fs.readdirSync(dir)) {
      if (/^frame-\d+\.jpg$/.test(old)) fs.unlinkSync(path.join(dir, old));
    }
    const framesMeta = [];
    const frameSamples = [];
    for (let i = 0; i < capture.shots.length; i++) {
      const sh = capture.shots[i];
      const t = sh.target;
      const isPre = t < 0;
      const m = /^data:image\/jpeg;base64,(.*)$/.exec(sh.dataUrl || '');
      if (!m) throw new Error(`bad canvas capture for ${spec.id} target ${t}ms`);
      const name = `frame-${String(i).padStart(4, '0')}.jpg`;
      fs.writeFileSync(path.join(dir, name), Buffer.from(m[1], 'base64'));
      const simAgeMs = sh.simTime != null ? +((sh.simTime - capture.triggerSimTime) * 1000).toFixed(2) : null;
      const st = sh.stats || {};
      const base = {
        parts: st.parts, core: st.core, sec: st.sec, amb: st.amb, lights: st.lights,
        distort: st.distort, hitstop: st.hitstop, slowMo: st.slowMo, boostT: st.boostT, auraT: st.auraT,
      };
      const relMs = t < 0 ? +(sh.perf - capture.triggerPerf).toFixed(2) : +(sh.perf - capture.triggerPerf).toFixed(2);
      const entry = { file: name, targetMs: t, relMs, simAgeMs };
      framesMeta.push(entry);
      frameSamples.push(Object.assign({ phase: isPre ? 'pre-trigger' : 'post-trigger', targetMs: t, relMs, simAgeMs }, base));
      console.log(`[seq] ${spec.id} ${isPre ? 'pre-trigger' : 'post-trigger'} target=${t}ms rel=${relMs}ms simAge=${simAgeMs == null ? '-' : simAgeMs}ms parts=${st.parts} core=${st.core} lights=${st.lights}`);
    }
    if (!sequenceCoversTargets(framesMeta, targetsSorted)) {
      throw new Error(`sequence timing outside tolerance for ${spec.id}: ` + framesMeta.map(f => `${f.targetMs}@rel=${f.relMs}/simAge=${f.simAgeMs}`).join(', '));
    }
    const selected = framesMeta.slice();
    const contactSamples = frameSamples;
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
    const glErrors = await page.eval(`(() => {
      try {
        const gl = window.__game && window.__game.R && window.__game.R.gl;
        if (!gl) return [-1];
        const out = []; let e;
        while ((e = gl.getError()) !== gl.NO_ERROR) out.push(e);
        return out;
      } catch (e) { return [-1]; }
    })()`);
    const consoleErrors = page.errors.slice(errBase);
    page.currentGameUrl = null;
    page.gameActive = false;
    const meta = {
      id: spec.id, title: spec.title, build: 'current', buildKey: 'after',
      commit: gitInfo.commit || commit, dirty: !!gitInfo.dirty, branch: gitInfo.branch || '',
      sourceTreeHash: gitInfo.sourceTreeHash || '', label: toLabel,
      target: spec.target, layer: spec.layer, carrier: spec.carrier,
      cfg, trigger: spec.trigger, triggerInfo: trig, durationMs: spec.durationMs, phaseNote: spec.phaseNote,
      rawFrameCount: framesMeta.length, frameCount: framesMeta.length, frames: framesMeta, selected,
      captureMode: 'continuous-single-trigger-raf-canvas-capture', frameSamples: contactSamples,
      contactPng: 'contact.png', contactHtml: 'contact.html', playerHtml: 'player.html',
      samples, stageState: capture.stage, finalStats: capture.stats,
      glErrors, consoleErrors,
      validation: { covered: true, toleranceMs: SEQ_TIME_TOL_MS, preToleranceMs: SEQ_PRE_TOL_MS },
      clockAlignment: {
        triggerPerf: trig.triggerPerf, triggerEpochMs: capture.triggerEpochMs, triggerSimTime: trig.triggerSimTime,
        note: 'one continuous hit; real rAF advances preview sim (hitstop/slowmo visual dt); on each target crossing the same rAF callback (after game render) captures WebGL canvas via toDataURL; relMs = performance.now()-triggerPerf, simAgeMs = (fxStats.simTime-triggerSimTime)*1000 at that exact frame',
      },
    };
    writeJson(path.join(dir, 'meta.json'), meta);
    const after = {
      dir: dirRel,
      contactPng: `${dirRel}/contact.png`,
      contactHtml: `${dirRel}/contact.html`,
      playerHtml: `${dirRel}/player.html`,
      metaJson: `${dirRel}/meta.json`,
      rawFrameCount: framesMeta.length,
      frameCount: framesMeta.length,
      selected,
      commit: gitInfo.commit || commit,
      dirty: !!gitInfo.dirty,
      sourceTreeHash: gitInfo.sourceTreeHash || '',
      label: toLabel,
    };
    const before = previousAfter('sequences', spec.id);
    items[spec.id] = { before: before || null, after };
    console.log(`[seq] saved ${spec.id} after: ${framesMeta.length} real rAF canvas frames -> ${dirRel}/contact.png`);
  }
  cleanPageErrors(page, 'sequences');
  return {
    generatedAt: new Date().toISOString(),
    note: '三段节奏由图序列展示：contact.png 为 3x3 采样接触表（每格来自同一次连续命中、真实 rAF 推进、目标仿真龄同步 canvas 读帧）；player.html 可逐帧/自动播放；meta.json 含真实 relMs、simAgeMs 与 rAF 样本。',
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
