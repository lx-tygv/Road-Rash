// Capture engines for stage pairs, real-map pairs, pilot frame sequences and
// generic catalog stages. All outputs are written under the evidence root;
// manifest paths are stored relative to that root.

import fs from 'node:fs';
import path from 'node:path';
import { sleep, waitFor, mkdirp, writeJson, CAPTURE_WIDTH, CAPTURE_HEIGHT } from './browser.mjs';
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
      let equippedInfo = null;
      if (equip) {
        if (dbg.unlockAllAch) { try { dbg.unlockAllAch(); } catch (e) {} }
        if (dbg.achSetPreview) { try { dbg.achSetPreview(equip.slot, equip.id); } catch (e) {} }
        const eqOk = !!(dbg.equipCosmetic && dbg.equipCosmetic(equip.slot, equip.id));
        const loadout = typeof dbg.achGetEquipped === 'function' ? dbg.achGetEquipped() : null;
        equippedInfo = { slot: equip.slot, id: equip.id, ok: eqOk, loadout };
        if (!eqOk) throw new Error('equipCosmetic failed for ' + equip.slot + '=' + equip.id);
      }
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
      let envVisibility = null;
      if (${JSON.stringify(spec.layer === 'env')} && dbg.R && dbg.R.gl) {
        try {
          const expectedMap = ${JSON.stringify(envExpectedMap({ id: spec.target || '' }))};
          const mi = typeof dbg.mapInfo === 'function' ? dbg.mapInfo() : { id: '' };
          const perf = typeof dbg.perfStats === 'function' ? dbg.perfStats() : {};
          const gl = dbg.R.gl;
          const w = gl.drawingBufferWidth || 0, h = gl.drawingBufferHeight || 0;
          const px = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
          const step = 2;
          let sum = 0, sum2 = 0, max = 0, bright = 0, nonzero = 0, n = 0;
          const freq = new Map();
          for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
            const i = (y * w + x) * 4;
            const r = px[i], g = px[i + 1], b = px[i + 2];
            const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            sum += l; sum2 += l * l; if (l > max) max = l; if (l > 90) bright++; if (l > 0) nonzero++;
            const q = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
            freq.set(q, (freq.get(q) || 0) + 1);
            n++;
          }
          let modalQ = 0, modalCount = -1;
          for (const [q, c] of freq) if (c > modalCount) { modalCount = c; modalQ = q; }
          const mr = ((modalQ >> 10) & 31) << 3, mg = ((modalQ >> 5) & 31) << 3, mb = (modalQ & 31) << 3;
          let nonBg = 0;
          for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
            const i = (y * w + x) * 4;
            if (Math.abs(px[i] - mr) + Math.abs(px[i + 1] - mg) + Math.abs(px[i + 2] - mb) > 24) nonBg++;
          }
          const mean = n ? sum / n : 0;
          const variance = n ? Math.max(0, sum2 / n - mean * mean) : 0;
          envVisibility = {
            layer: 'env', id: ${JSON.stringify(spec.target || spec.id)},
            expectedMap, mapId: mi && mi.id || '', mapMatches: !!(mi && mi.id === expectedMap),
            state: G.state, components: ${JSON.stringify(Array.isArray(spec.components) ? spec.components : [])},
            chunksBuilt: perf.chunksBuilt ?? null, chunksTotal: perf.chunksTotal ?? null,
            pixel: {
              width: w, height: h, samples: n,
              mean: +mean.toFixed(2), std: +Math.sqrt(variance).toFixed(2), max: +max.toFixed(1),
              brightPct: +(100 * bright / Math.max(1, n)).toFixed(2),
              nonBgPct: +(100 * nonBg / Math.max(1, n)).toFixed(2),
              colors: freq.size, nonzero,
            },
          };
          const probePlan = ${JSON.stringify(envTargetProbePlan({ id: spec.target || spec.id, components: Array.isArray(spec.components) ? spec.components : [] }))};
          if (dbg.previewEnvTargetProbes && typeof dbg.previewEnvTargetProbes === 'function') {
            try { envVisibility.targetProbes = dbg.previewEnvTargetProbes(probePlan); }
            catch (pe) { envVisibility.targetProbes = { version: 1, error: String(pe && pe.message || pe), probes: [], pass: false }; }
          } else {
            envVisibility.targetProbes = { version: 1, error: 'previewEnvTargetProbes hook missing', probes: [], pass: false };
          }
        } catch (e) {
          envVisibility = { layer: 'env', id: ${JSON.stringify(spec.target || spec.id)}, error: String(e && e.message || e) };
        }
      }
      const out = {
        build: 'current',
        state: G.state,
        preview: state,
        equipped: equippedInfo,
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
        envVisibility,
      };
      return out;
    })()`);
    const pv = info.preview;
    if (!pv || !pv.enabled || !pv.isolated || pv.target !== spec.target) {
      throw new Error(`stage ${spec.id} preview not isolated/active for target ${spec.target}: ` + JSON.stringify(pv));
    }
    if (spec.layer === 'env') {
      const envIssue = envVisibilityIssue(info.envVisibility, spec.target || spec.id);
      if (envIssue) {
        cleanPageErrors(page, 'env visibility ' + spec.id);
        throw new Error(envIssue);
      }
    }
    if (spec.equip && (!info.equipped || !info.equipped.ok || !info.equipped.loadout || info.equipped.loadout[spec.equip.slot] !== spec.equip.id)) {
      throw new Error(`stage ${spec.id} equip verification failed: ` + JSON.stringify(info.equipped));
    }
    const rel = relJoin(releaseDirRel, 'stages', `${safeName(spec.id)}__after.png`);
    const file = path.join(outRoot, ...rel.split('/'));
    await sleep(60);
    await page.screenshot(file);
    const before = previousAfter('stages', spec.id);
    shots[spec.id] = {
      before: before || null,
      after: {
        file: rel, commit: gitInfo.commit || commit, dirty: !!gitInfo.dirty, sourceTreeHash: gitInfo.sourceTreeHash || '', label: toLabel,
        targetVisibility: spec.layer === 'env' ? info.envVisibility : null,
        envVisibility: info.envVisibility || null,
        ...info,
      }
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
    const cfg = spec.gameplay
      ? {
          mode: 'real-gameplay', map: spec.map, z: spec.z, lat: spec.lat, speed: spec.speed,
          side: spec.side, attackClass: (spec.side < 0 ? 'light' : 'heavy'), quality: spec.quality || 'high',
          player: 'rider', muted: true,
        }
      : stageCfg({
        layer: spec.layer, target: spec.target, carrier: spec.carrier, loopMs: 2000,
      });
    await page.eval(`(async () => {
      const dbg = window.__game;
      const G = dbg.G;
      const cfg = ${JSON.stringify(cfg)};
      const eq = ${JSON.stringify(spec.equip || null)};
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      if (dbg.unlockAllAch) { try { dbg.unlockAllAch(); } catch (e) {} }
      if (${spec.gameplay ? 'true' : 'false'}) {
        dbg.freeze(false);
        dbg.previewStage && dbg.previewStage(null);
        dbg.previewSetMuted && dbg.previewSetMuted(true);
        ${raceSetupScript(spec)}
      } else {
        if (dbg.setQuality) dbg.setQuality(${JSON.stringify(spec.quality || 'ultra')});
        dbg.previewStage(null);
        if (eq && dbg.achSetPreview) { try { dbg.achSetPreview(eq.slot, eq.id); } catch (e) {} }
        if (eq && dbg.equipCosmetic) dbg.equipCosmetic(eq.slot, eq.id);
        dbg.previewStage(cfg);
        if (dbg.previewFreezeSim) dbg.previewFreezeSim(true);
        if (dbg.previewResetEffect) dbg.previewResetEffect({ layer: cfg.layer, target: cfg.target });
        await sleep(160);
      }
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
      const gameplay = ${spec.gameplay ? 'true' : 'false'};
      const side = ${JSON.stringify(spec.side ?? 0)};
      const targets = ${JSON.stringify(targetsSorted)};
      const preT = targets.find(t => t < 0);
      const postTargets = targets.filter(t => t >= 0).slice().sort((a, b) => a - b);
      if (!gameplay && typeof dbg.previewResetEffect === 'function') dbg.previewResetEffect({ layer: ${JSON.stringify(spec.layer)}, target: ${JSON.stringify(spec.target)} });
      const shots = [], samples = [], preBuf = [];
      let T0 = null;
      let triggerPerf = 0, triggerSimTime = 0, triggered = false, triggerEpochMs = null;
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
        let prevPerf = performance.now(), prevSim = null;
        let fired = false, hits0 = (G.stats && G.stats.hits) || 0, attackT = 0;
        let restoreRaf = null;
        let vclock = false;
        const finish = ok => {
          if (restoreRaf) { try { restoreRaf(); } catch (e) {} restoreRaf = null; }
          resolve(ok);
        };
        const tick = (ts) => {
          const now = vclock && typeof ts === 'number' ? ts : performance.now();
          let st = null;
          if (typeof dbg.__fxStats === 'function') { try { st = dbg.__fxStats(); } catch (e) { st = null; } }
          const simTime = st && st.simTime != null ? st.simTime : null;
          if (!gameplay) {
            if (!triggered) {
              if (T0 == null) T0 = now + 140;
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
                  T0 = now + 140; preBuf.length = 0;
                } else {
                  triggered = true;
                  triggerPerf = now;
                  triggerEpochMs = performance.timeOrigin + performance.now();
                  triggerSimTime = simTime != null ? simTime : 0;
                  if (preT != null && best) {
                    shots.push({ target: preT, perf: best.perf, simTime: best.simTime, dataUrl: best.dataUrl, stats: best.stats });
                  }
                  ${spec.trigger};
                }
              }
            }
          } else {
            if (!triggered) {
              const hits = (G.stats && G.stats.hits) || 0;
              if (fired && hits > hits0) {
                triggered = true;
                triggerPerf = prevPerf;
                triggerEpochMs = performance.timeOrigin + performance.now();
                triggerSimTime = prevSim != null ? prevSim : (simTime != null ? simTime : 0);
                let best = null, bestD = Infinity;
                for (const c of preBuf) { const d = Math.abs(c.perf - (triggerPerf - 50)); if (d < bestD) { bestD = d; best = c; } }
                if (preT != null && best) shots.push({ target: preT, perf: best.perf, simTime: best.simTime, dataUrl: best.dataUrl, stats: best.stats });
              } else {
                preBuf.push({ perf: +now.toFixed(2), simTime, dataUrl: readCanvas(), stats: snapStats(st) });
                if (preBuf.length > 16) preBuf.shift();
                if (!fired) {
                  if (attackT === 0) attackT = now + 120;
                  if (now >= attackT) { hits0 = hits; fired = true; ${spec.trigger}; }
                } else {
                  // Keep the overtaken target in strike range during windup (high speed AI pace lags);
                  // only positions the target, the real attack -> hitEnemy -> fxImpactEvent path runs.
                  const a0 = G.ais && G.ais[0];
                  if (a0 && a0.alive) { a0.z = p.z + 1.55; a0.lat = p.lat + (side < 0 ? -1.05 : 1.05); a0.speed = p.speed; a0.latVel = 0; a0.invuln = 0; a0.blockChance = 0; }
                  if (!p.attackAnim && !(p.attackCooldown > 0.02) && !(G.fx.hitStop > 0) && now - attackT > 80) {
                    ${spec.trigger};
                  }
                }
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
              finish(true);
              return;
            }
          }
          samples.push({ perf: +now.toFixed(2), simTime, relMs: triggered ? +(now - triggerPerf).toFixed(2) : null, stats: snapStats(st) });
          prevPerf = now; prevSim = simTime;
          if (++watchdog > (gameplay ? 700 : 420)) { finish(false); return; }
          window.requestAnimationFrame(tick);
        };
        {
          // Deterministic clock: the game keeps its real _frame loop (preview or race update ->
          // updateParticles -> renderFrame), but on slow software-GL hosts we drive rAF
          // callbacks at a fixed virtual 60Hz timestamp so each rendered frame is exactly
          // 1/60s of game time (incl. real hitstop slow visual dt). No synthetic update/render
          // substitutes; every frame is produced by the real frame loop.
          const origRAF = window.requestAnimationFrame.bind(window);
          const origCAF = window.cancelAnimationFrame.bind(window);
          const pending = new Map();
          let nextId = 0, frameNo = 0, stopped = false, gameCb = null, baseTs = 0;
          window.requestAnimationFrame = cb => {
            const id = ++nextId; pending.set(id, cb);
            if (!gameCb && cb && cb.name === '_frame') gameCb = cb;
            return id;
          };
          window.cancelAnimationFrame = id => { pending.delete(id); };
          restoreRaf = () => {
            if (stopped) return; stopped = true;
            window.requestAnimationFrame = origRAF; window.cancelAnimationFrame = origCAF;
            pending.clear();
            // No loop restart: next sequence spec reloads the page (currentGameUrl=null).
          };
          const step = () => {
            if (stopped) return;
            const batch = [...pending.entries()]; pending.clear();
            const ts = baseTs + (frameNo++) * (1000 / 60);
            for (const [, cb] of batch) { if (stopped) break; try { cb(ts); } catch (e) {} }
            if (!stopped) setTimeout(step, 0);
          };
          const waitGame = () => {
            if (stopped) return;
            if (pending.size > 0 && gameCb) {
              vclock = true;
              baseTs = performance.now() - 1000;
              window.requestAnimationFrame(tick);
              setTimeout(step, 0);
              return;
            }
            setTimeout(waitGame, 5);
          };
          waitGame();
        }
      });
      return {
        triggerPerf: +triggerPerf.toFixed(2), triggerSimTime: +(triggerSimTime || 0).toFixed(4),
        triggerEpochMs: triggerEpochMs || null,
        shots, samples,
        stage: gameplay ? {
          mode: 'real-gameplay', state: G.state, quality: (dbg.getQuality ? dbg.getQuality() : null),
          mapId: (dbg.mapInfo ? dbg.mapInfo().id : null),
          playerZ: +(G.player.z || 0).toFixed(2), playerLat: +(G.player.lat || 0).toFixed(2), playerSpeed: +(G.player.speed || 0).toFixed(2),
          side, attackClass: side < 0 ? 'light' : 'heavy',
          aiHealth: G.ais && G.ais[0] ? +(G.ais[0].health || 0).toFixed(1) : null,
        } : (typeof dbg.previewStageState === 'function' ? dbg.previewStageState() : null),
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
    if (!sequenceCoversTargets(framesMeta, targetsSorted)) {
      throw new Error(`sequence timing outside tolerance for ${spec.id}: ` + framesMeta.map(f => `${f.targetMs}@rel=${f.relMs}/simAge=${f.simAgeMs}`).join(', '));
    }
    const wantContact = Array.isArray(spec.contactTargets) && spec.contactTargets.length ? spec.contactTargets : null;
    const selected = wantContact
      ? framesMeta.filter(f => wantContact.includes(f.targetMs))
      : framesMeta.slice();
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
    await page.setViewport(CAPTURE_WIDTH, CAPTURE_HEIGHT);
    page.currentGameUrl = null;
    page.gameActive = false;
    const meta = {
      id: spec.id, title: spec.title, build: 'current', buildKey: 'after',
      commit: gitInfo.commit || commit, dirty: !!gitInfo.dirty, branch: gitInfo.branch || '',
      sourceTreeHash: gitInfo.sourceTreeHash || '', label: toLabel,
      target: spec.target, layer: spec.layer, carrier: spec.carrier,
      gameplay: !!spec.gameplay, quality: spec.quality || (spec.gameplay ? 'high' : 'ultra'),
      cfg, trigger: spec.trigger, triggerInfo: trig, durationMs: spec.durationMs, phaseNote: spec.phaseNote,
      rawFrameCount: framesMeta.length, frameCount: framesMeta.length, frames: framesMeta, selected,
      contactTargets: selected.map(f => f.targetMs),
      captureMode: spec.gameplay ? 'gameplay-real-loop-fixed-60hz-virtual-clock-canvas-capture' : 'preview-real-loop-fixed-60hz-virtual-clock-canvas-capture',
      frameSamples: contactSamples,
      contactPng: 'contact.png', contactHtml: 'contact.html', playerHtml: 'player.html',
      samples, stageState: capture.stage, finalStats: capture.stats,
      glErrors, consoleErrors,
      validation: { covered: true, toleranceMs: SEQ_TIME_TOL_MS, preToleranceMs: SEQ_PRE_TOL_MS },
      clockAlignment: {
        triggerPerf: trig.triggerPerf, triggerEpochMs: capture.triggerEpochMs, triggerSimTime: trig.triggerSimTime,
        note: spec.gameplay
          ? 'one continuous real gameplay hit (real attack -> hitEnemy -> fxImpactEvent) in real race mode; real game _frame loop (updateFlow/updateRace/updateParticles/renderFrame) runs on every frame; on slow software-GL hosts rAF callbacks are driven with a fixed virtual 60Hz timestamp (16.667ms per frame) so each rendered frame is exactly 1/60s of game time incl. real hitstop slow visual dt; trigger detected on the frame where G.stats.hits increments (game _frame runs before capture rAF callback); triggerSimTime = previous frame fxStats.simTime so simAgeMs equals visual age of newborn hit FX; frames captured via canvas.toDataURL; relMs = virtual frame timestamp - triggerPerf (previous frame timestamp); triggerPerf/triggerEpochMs are virtual clock ms (epoch null) for gameplay'
          : 'one continuous preview-stage hit in the real game frame loop (previewUpdateFlow -> updateParticles -> renderFrame); on slow software-GL hosts rAF callbacks are driven with a fixed virtual 60Hz timestamp (16.667ms per frame) so each rendered frame is exactly 1/60s of game time incl. real hitstop/slowmo visual dt; on each target crossing the same rAF callback (after game render) captures WebGL canvas via toDataURL; relMs = virtual frame timestamp - triggerPerf, simAgeMs = (fxStats.simTime-triggerSimTime)*1000 at that exact frame',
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
    note: '三段节奏由图序列展示：contact.png 为 3x3 采样接触表（每格来自同一次连续命中、真实游戏帧循环按固定虚拟 60Hz 时钟推进、目标仿真龄同步 canvas 读帧）；player.html 可逐帧/自动播放；meta.json 含 relMs、simAgeMs 与帧样本。',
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

// Catalog recipes end with a deliberate stage `wait` (e.g. logo-glitch 4950ms,
// grade-glitch 4620ms, FX peaks 450/900ms). Discrete stages are retriggered
// right before capture, so the post-retrigger wait must reproduce that recipe
// wait plus a short screenshot settle; continuous stages already consumed the
// recipe wait before reporting ready and only need the settle.
const GENERIC_CAPTURE_SETTLE_MS = 150;
// CSS animations/transitions may start late on a freshly loaded preview under
// load; poll for the target's visible window instead of sampling one instant.
const UI_VISIBLE_POLL_MS = 8000;
const UI_VISIBLE_POLL_INTERVAL_MS = 40;
function recipeWaitMs(entry) {
  const steps = entry.preview && Array.isArray(entry.preview.steps) ? entry.preview.steps : [];
  let ms = null;
  for (const s of steps) if (s && s.op === 'wait' && Number.isFinite(s.ms)) ms = s.ms;
  return ms;
}
function genericWaitMs(entry) {
  const recipe = recipeWaitMs(entry);
  if (recipe != null) return recipe + GENERIC_CAPTURE_SETTLE_MS;
  const layer = entry.layer || '';
  const id = entry.id || '';
  if (layer === 'post') return 40;
  if (layer === 'ui') return 220;
  if (layer === 'env') return 150;
  if (/shield/.test(id)) return 720;
  if (/lightning/.test(id)) return 80;
  return 140;
}

export function uiVisibilityIssue(report, id) {
  if (!report || typeof report !== 'object') return `UI visibility probe missing for ${id}`;
  if (report.error) return `UI visibility probe failed for ${id}: ${report.error}`;
  if (!report.targetCount) return `UI target selector missing for ${id}: ${report.targetSelector || '(empty)'}`;
  if (!report.targetVisible) {
    const sample = Array.isArray(report.targets) ? report.targets.map(t => JSON.stringify(t)).join('; ') : '';
    return `UI target not visible for ${id}: ${report.targetSelector || '(empty)'} ${sample}`;
  }
  return '';
}

export function envExpectedMap(entry) {
  const id = (entry && entry.id) || '';
  const m = /^env\.(yunque|chixiu|youchao|ashen)\./.exec(id);
  return m ? m[1] : 'neon';
}

export const ENV_PROBE_THRESHOLD = Object.freeze({ pixelDelta: 8, minChangedPixels: 100, minDiffPct: 0.02 });
export const ENV_MOON_BODY_PROBE = Object.freeze({ kind: 'brightDisc', lumaThreshold: 150, minBrightPixels: 800, minWidth: 24, minHeight: 24, requiredMargin: 4, minComponentPixels: 800 });
export const ENV_STARS_BODY_PROBE = Object.freeze({ kind: 'brightPoints', lumaThreshold: 100, minBrightPixels: 20, minWidth: 80, minHeight: 20, requiredMargin: 0, minComponentPixels: 0 });

// Per-entry target-pixel probes. Each probe disables a catalog component (or
// its smallest preview-only target token) and diffs the enabled frame against
// a control frame with the rest of the stage kept in place. Shared component
// groups are marked shared and documented in the manifest note.
export function envTargetProbePlan(entry) {
  const id = (entry && (entry.id || entry.target)) || '';
  const st = entry && entry.preview && entry.preview.stage ? entry.preview.stage : {};
  const comps = Array.isArray(entry && entry.components) ? entry.components : (Array.isArray(st.components) ? st.components : []);
  const mk = (component, disabledComponents, shared, note) => ({
    component,
    disabledComponents: disabledComponents.slice(),
    shared: !!shared,
    note,
    ...ENV_PROBE_THRESHOLD,
  });
  if (/^env\.[a-z]+\.atmosphere$/.test(id)) {
    return [mk('atmosphere', ['sky', 'clouds', 'moon', 'stars', 'rain', 'lightning'], true, 'whole atmosphere sky/rain/lightning group disabled; backdrop preserved')];
  }
  if (/^env\.[a-z]+\.sky$/.test(id)) {
    return [mk('sky', ['sky', 'clouds', 'moon', 'stars'], true, 'whole sky layer disabled; backdrop preserved (sky/theme share this set)')];
  }
  if (/^env\.[a-z]+\.theme$/.test(id)) {
    return [mk('theme', ['sky', 'clouds', 'moon', 'stars'], true, 'sky/theme share preview component set; whole sky layer disabled; backdrop preserved')];
  }
  const fixed = {
    'env.sky.gradient-stars': ['stars', ['stars'], false, 'star mask disabled; sky base/backdrop preserved'],
    'env.sky.clouds': ['clouds', ['clouds'], false, 'cloud mask disabled; sky base/backdrop preserved'],
    'env.sky.moon': ['moon', ['moon'], false, 'moon mask disabled; sky base/backdrop preserved'],
    'env.sky.lightning-veins': ['lightning', ['lightning'], true, 'lightning mask and lightning particles disabled; sky base/rain preserved'],
    'env.weather.gpu-rain': ['rain', ['rain'], true, 'rain layer disabled; backdrop preserved'],
    'env.weather.rain-streaks': ['rain', ['rain'], true, 'rain layer disabled; backdrop preserved (rain shared with gpu-rain)'],
    'env.weather.storm-lightning': ['lightning', ['lightning'], true, 'lightning mask/particles disabled; rain preserved'],
    'env.road.wet-puddles': ['road-puddles', ['road-puddles'], true, 'road puddle/shader mask disabled; base road preserved'],
    'env.road.reflections': ['road-puddles', ['road-puddles'], true, 'shared road puddle/reflection mask token; base road preserved; shared with wet-puddles/rain-rings'],
    'env.road.rain-rings': ['road-puddles', ['road-puddles'], true, 'shared road puddle/rain-ring mask token; base road preserved; shared with wet-puddles/reflections'],
    'env.road.lane-markings': ['road-lane', ['road-lane'], false, 'road lane mask disabled; base road preserved'],
    'env.road.tunnel-hazard': ['road-tunnel', ['road-tunnel'], false, 'road tunnel hazard mask disabled; base road preserved'],
    'env.road.finish-checker': ['road-finish', ['road-finish'], false, 'finish checker mask disabled; base road preserved'],
    'env.signs.neon-atlas': ['signs', ['signs'], true, 'signs batch disabled; road/backdrop preserved'],
    'env.signs.flicker-glitch': ['signs', ['signs'], true, 'signs batch disabled; same shared signs component as neon-atlas'],
    'env.billboards.glitch-mode': ['board-glitch', ['board-glitch'], true, 'glitch-mode billboard batch disabled'],
    'env.billboards.holo-mode': ['board-holo', ['board-holo'], true, 'holo-mode billboard batch disabled'],
    'env.billboards.warning-mode': ['board-warning', ['board-warning'], true, 'warning-mode billboard batch disabled'],
    'env.billboards.ring-mode': ['board-ring', ['board-ring'], true, 'ring-mode billboard batch disabled'],
    'env.holo.shader': ['holo', ['holo'], true, 'whole holo batch disabled; shared holo shader component group'],
    'env.holo.dragons': ['holo-dragons', ['holo-dragons'], true, 'extraHolo dragon meshes disabled; rings/koi preserved'],
    'env.holo.rings': ['holo-rings', ['holo-rings'], true, 'chunk holo ring meshes disabled; dragons/koi preserved'],
    'env.neon.holo-dragons': ['holo-dragons', ['holo-dragons'], true, 'shared holo dragons token; rings/koi preserved'],
    'env.neon.koi-hologram': ['holo-koi', ['holo-koi'], true, 'koi hologram meshes disabled; rings/dragons preserved'],
    'env.neon.districts': ['districts.sky-rain', ['sky', 'clouds', 'moon', 'stars', 'rain'], true, 'sky and rain tokens disabled in districts stage; backdrop preserved'],
    'env.neon.maglev-train': ['maglev', ['maglev'], false, 'preview maglev train disabled; backdrop preserved'],
    'env.chixiu.billboards': ['boards', ['boards'], true, 'billboard batch disabled; backdrop preserved'],
    'env.city.windows': ['city-windows', ['city-windows'], true, 'city window mask disabled; city base/backdrop preserved'],
    'env.city.shop-glow': ['city-shop', ['city-shop'], true, 'city shop mask disabled; city base/backdrop preserved'],
    'env.city.facade-neon': ['city-neon', ['city-neon'], true, 'city neon mask disabled; city base/backdrop preserved'],
    'env.youchao.leviathan': ['holo', ['holo'], true, 'leviathan holo group disabled; props/staticScene stays drawn; holo group shared'],
  };
  if (fixed[id]) {
    const probe = mk(...fixed[id]);
    if (id === 'env.sky.moon') probe.bodyProbe = { ...ENV_MOON_BODY_PROBE };
    if (id === 'env.sky.gradient-stars') probe.bodyProbe = { ...ENV_STARS_BODY_PROBE };
    return [probe];
  }
  if (comps.includes('holo')) return [mk('holo', ['holo'], true, 'fallback holo component group disabled; other components preserved')];
  if (comps.includes('props')) return [mk('props', ['props'], true, 'merged props/staticScene group disabled; road/city/sky components preserved')];
  if (comps.includes('rain')) return [mk('rain', ['rain'], true, 'rain layer disabled; other components preserved')];
  if (comps.length) return [mk(comps.join('+'), comps.slice(), true, 'fallback component group disabled')];
  return [mk('env', ['props', 'holo', 'signs', 'boards', 'rain'], true, 'fallback env target tokens disabled')];
}

// Pure evaluator used by tests and contract checks; mirrors the page-side diff
// in src/engine/main.js previewEnvProbeDiff.
export function computeEnvProbeDiff(enabled, control, width, height, pixelDelta = ENV_PROBE_THRESHOLD.pixelDelta) {
  const n = width * height;
  let changed = 0, minX = width, minY = height, maxX = -1, maxY = -1, maxDelta = 0;
  let sumAbs = 0, controlSum = 0, controlMax = 0, enabledSum = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const dr = Math.abs(enabled[j] - control[j]);
    const dg = Math.abs(enabled[j + 1] - control[j + 1]);
    const db = Math.abs(enabled[j + 2] - control[j + 2]);
    const d = Math.max(dr, dg, db);
    if (d > maxDelta) maxDelta = d;
    sumAbs += d;
    const cl = (control[j] + control[j + 1] + control[j + 2]) / 3;
    controlSum += cl; if (cl > controlMax) controlMax = cl;
    enabledSum += (enabled[j] + enabled[j + 1] + enabled[j + 2]) / 3;
    if (d > pixelDelta) {
      changed++;
      const x = i % width, y = (i - x) / width;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  return {
    changedPixels: changed,
    diffPct: +(changed / n * 100).toFixed(4),
    bbox: changed ? { x: minX, y: height - 1 - maxY, w: maxX - minX + 1, h: maxY - minY + 1 } : { x: 0, y: 0, w: 0, h: 0 },
    maxDelta,
    meanDeltaAll: +(sumAbs / n).toFixed(3),
    controlMean: +(controlSum / n).toFixed(2),
    controlMax: +controlMax.toFixed(1),
    enabledMean: +(enabledSum / n).toFixed(2),
  };
}

// Pure evaluator mirroring previewEnvBodyProbe in src/engine/main.js. It checks
// the enabled frame itself (not just enabled-minus-control halo/background
// differences) for a bright, sufficiently large, non-clipped body region.
export function evaluateEnvBodyProbe(rgba, width, height, cfg) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  const threshold = Number.isFinite(c.lumaThreshold) ? c.lumaThreshold : 150;
  const minBrightPixels = Number.isFinite(c.minBrightPixels) ? c.minBrightPixels : 800;
  const minWidth = Number.isFinite(c.minWidth) ? c.minWidth : 24;
  const minHeight = Number.isFinite(c.minHeight) ? c.minHeight : 24;
  const requiredMargin = Number.isFinite(c.requiredMargin) ? c.requiredMargin : 4;
  const minComponentPixels = Number.isFinite(c.minComponentPixels) ? c.minComponentPixels : (c.kind === 'brightDisc' ? minBrightPixels : 0);
  const n = width * height;
  const mask = new Uint8Array(n);
  let bright = 0, maxLuma = 0, minX = width, minY = height, maxX = -1, maxY = -1;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const l = 0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2];
    if (l > maxLuma) maxLuma = l;
    if (l >= threshold) {
      mask[i] = 1; bright++;
      const x = i % width, y = (i - x) / width;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  let largest = 0, largestMinX = 0, largestMaxX = -1, largestMinY = 0, largestMaxY = -1, componentCount = 0;
  const seen = new Uint8Array(n);
  const stack = [];
  for (let i = 0; i < n; i++) {
    if (!mask[i] || seen[i]) continue;
    componentCount++;
    let count = 0, cMinX = width, cMaxX = -1, cMinY = height, cMaxY = -1;
    stack.length = 0; stack.push(i); seen[i] = 1;
    while (stack.length) {
      const q = stack.pop();
      const x = q % width, y = (q - x) / width;
      count++;
      if (x < cMinX) cMinX = x; if (x > cMaxX) cMaxX = x;
      if (y < cMinY) cMinY = y; if (y > cMaxY) cMaxY = y;
      for (let k = 0; k < 4; k++) {
        const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0);
        const ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (count > largest) { largest = count; largestMinX = cMinX; largestMaxX = cMaxX; largestMinY = cMinY; largestMaxY = cMaxY; }
  }
  const hasBox = bright > 0;
  const bbox = hasBox ? { x: minX, y: height - 1 - maxY, w: maxX - minX + 1, h: maxY - minY + 1 } : { x: 0, y: 0, w: 0, h: 0 };
  const margin = hasBox ? { left: bbox.x, top: bbox.y, right: width - (bbox.x + bbox.w), bottom: height - (bbox.y + bbox.h) } : { left: 0, top: 0, right: 0, bottom: 0 };
  const sizeOk = hasBox && bbox.w >= minWidth && bbox.h >= minHeight;
  const countOk = bright >= minBrightPixels && largest >= minComponentPixels;
  const marginOk = !hasBox ? false : margin.left >= requiredMargin && margin.top >= requiredMargin && margin.right >= requiredMargin && margin.bottom >= requiredMargin;
  const pass = hasBox && countOk && sizeOk && marginOk;
  const reason = pass ? 'body region visible'
    : !hasBox ? 'no body pixels above luma threshold'
      : !countOk ? `body pixels/components below threshold (bright=${bright}, largest=${largest})`
        : !sizeOk ? `body bbox too small (${bbox.w}x${bbox.h})`
          : 'body bbox violates required edge margin';
  return {
    kind: c.kind || 'brightDisc', lumaThreshold: threshold, brightPixels: bright, crescentPixels: bright,
    maxLuma: +maxLuma.toFixed(1), bbox, largestComponentPixels: largest,
    largestComponentBbox: largest > 0 ? { x: largestMinX, y: height - 1 - largestMaxY, w: largestMaxX - largestMinX + 1, h: largestMaxY - largestMinY + 1 } : { x: 0, y: 0, w: 0, h: 0 },
    componentCount, margin, minBrightPixels, minWidth, minHeight, requiredMargin, minComponentPixels,
    pass, reason,
  };
}

export function evaluateEnvTargetProbe(probe, enabled, control, width, height) {
  const pixelDelta = Number.isFinite(probe && probe.pixelDelta) ? probe.pixelDelta : ENV_PROBE_THRESHOLD.pixelDelta;
  const minChangedPixels = Number.isFinite(probe && probe.minChangedPixels) ? probe.minChangedPixels : ENV_PROBE_THRESHOLD.minChangedPixels;
  const minDiffPct = Number.isFinite(probe && probe.minDiffPct) ? probe.minDiffPct : ENV_PROBE_THRESHOLD.minDiffPct;
  const diff = computeEnvProbeDiff(enabled, control, width, height, pixelDelta);
  const diffPass = diff.changedPixels >= minChangedPixels && diff.diffPct >= minDiffPct;
  const body = probe && probe.bodyProbe && typeof probe.bodyProbe === 'object' ? evaluateEnvBodyProbe(enabled, width, height, probe.bodyProbe) : null;
  const pass = diffPass && (!body || body.pass);
  const reason = pass ? 'target pixels changed'
    : !diffPass ? 'target pixels not detected'
      : 'target body not visible: ' + body.reason;
  return {
    ...diff, pixelDelta, minChangedPixels, minDiffPct, body,
    bodyPass: body ? body.pass : null, targetRegionPass: body ? body.pass : true,
    crescentPixels: body ? body.brightPixels : undefined, bodyBbox: body ? body.bbox : undefined,
    pass, reason,
  };
}

export function envVisibilityIssue(report, id) {
  if (!report || typeof report !== 'object') return `env visibility probe missing for ${id}`;
  if (report.error) return `env visibility probe failed for ${id}: ${report.error}`;
  if (!report.mapMatches) {
    return `env wrong map for ${id}: expected ${report.expectedMap}, got ${report.mapId || '(none)'}`;
  }
  const tp = report.targetProbes;
  if (!tp || typeof tp !== 'object') return `env target-pixel probe missing for ${id}`;
  if (tp.error) return `env target-pixel probe failed for ${id}: ${tp.error}`;
  if (!Array.isArray(tp.probes) || tp.probes.length === 0) return `env target-pixel probes missing for ${id}`;
  const failed = tp.probes.filter(p => !p || p.pass !== true);
  if (failed.length) {
    const detail = failed.map(p => {
      const bodyDetail = p && p.body ? ` bodyPass=${p.body.pass} crescentPixels=${p.body.crescentPixels} bodyBbox=${JSON.stringify(p.body.bbox)} bodyReason=${p.body.reason}` : '';
      return `${p && p.component || 'target'} changedPixels=${p && p.changedPixels} diffPct=${p && p.diffPct}% bbox=${JSON.stringify(p && p.bbox)} maxDelta=${p && p.maxDelta} disabled=${(p && p.disabledComponents || []).join(',')}${bodyDetail}`;
    }).join('; ');
    return `env target not visible for ${id}: target-pixel probe failed (${detail})`;
  }
  const p = report.pixel;
  if (!p || !p.samples) return `env pixel probe missing for ${id}`;
  // Retain the original near-empty guard as a secondary guard after per-target
  // control diff; it also catches a totally dark frame where both renders fail.
  if (p.mean < 9 || p.max < 50 || p.nonBgPct < 0.5 || (p.max < 140 && p.nonBgPct < 5)) {
    const comps = Array.isArray(report.components) ? report.components.join(',') : '';
    return `env target not visible for ${id}: map=${report.mapId} mean=${p.mean} max=${p.max} bright=${p.brightPct}% nonBg=${p.nonBgPct}% colors=${p.colors} components=${comps}`;
  }
  return '';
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
  await waitFor(() => page.eval(`window.__previewState && (window.__previewState.status === 'ready' || window.__previewState.status === 'error')`), 120000, 'preview ready ' + id);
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
    await sleep(waitMsOverride != null ? waitMsOverride : GENERIC_CAPTURE_SETTLE_MS);
  }
  let targetVisibility = null;
  if (entry.layer === 'ui') {
    const stageSpec = entry.preview && entry.preview.stage ? entry.preview.stage : {};
    const probeUiVisibility = () => page.eval(`(() => {
      const frame = document.querySelector('#preview-frame');
      const win = frame && frame.contentWindow;
      const doc = frame && frame.contentDocument;
      const targetSelector = ${JSON.stringify(stageSpec.targetSelector || '')};
      const contextSelector = ${JSON.stringify(stageSpec.contextSelector || '')};
      if (!win || !doc) return { error: 'preview frame unavailable', targetSelector, contextSelector };
      function describe(el) {
        if (!el) return { exists: false, visible: false };
        let animPending = 0, animProgress = null;
        try {
          for (const a of (el.getAnimations ? el.getAnimations() : [])) {
            let timing = null;
            try { timing = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; } catch (e) {}
            if (!timing) continue;
            if (timing.iterations === Infinity || timing.duration === Infinity) continue;
            if (typeof timing.progress === 'number' && Number.isFinite(timing.progress)) {
              animProgress = Math.max(animProgress == null ? 0 : animProgress, timing.progress);
            }
          }
          const nodes = [el, ...el.querySelectorAll('*')];
          for (const n of nodes) {
            if (!n.getAnimations) continue;
            for (const a of n.getAnimations()) {
              let timing = null;
              try { timing = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; } catch (e) {}
              if (timing && (timing.iterations === Infinity || timing.duration === Infinity)) continue;
              if ((a.playState === 'running' || a.playState === 'pending') && a.startTime == null) animPending++;
            }
          }
        } catch (e) {}
        let node = el, opacity = 1, block = '';
        while (node && node.nodeType === 1) {
          const cs = win.getComputedStyle(node);
          if (cs.display === 'none') { block = 'display:none'; break; }
          opacity *= parseFloat(cs.opacity || '1');
          node = node.parentElement;
        }
        const cs = win.getComputedStyle(el);
        // visibility is inheritable but a single descendant may opt back into
        // visibility:visible inside a hidden stage-isolation ancestor, so only
        // the element's own computed visibility is authoritative here.
        if (!block && (cs.visibility === 'hidden' || cs.visibility === 'collapse')) block = 'visibility:' + cs.visibility;
        const r = el.getBoundingClientRect();
        const vw = win.innerWidth || 0, vh = win.innerHeight || 0;
        const intersects = r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh;
        // Thin decorative UI strokes (e.g. 2px banner lines at DPR1) can measure
        // slightly under 2px; any non-zero box intersecting the viewport counts.
        const visible = !block && opacity > 0.01 && r.width >= 1 && r.height >= 1 && intersects;
        return {
          exists: true, visible, block, display: cs.display, visibility: cs.visibility,
          opacity: +opacity.toFixed(3), animPending, animProgress,
          width: +r.width.toFixed(1), height: +r.height.toFixed(1),
          x: +r.left.toFixed(1), y: +r.top.toFixed(1), viewport: [vw, vh], intersects,
        };
      }
      let targets = [], contexts = [];
      try { targets = targetSelector ? Array.from(doc.querySelectorAll(targetSelector)) : []; }
      catch (e) { return { error: 'invalid target selector: ' + String(e && e.message || e), targetSelector, contextSelector }; }
      try { contexts = contextSelector ? Array.from(doc.querySelectorAll(contextSelector)) : []; }
      catch (e) { return { error: 'invalid context selector: ' + String(e && e.message || e), targetSelector, contextSelector }; }
      const targetChecks = targets.map(describe);
      const contextChecks = contexts.map(describe);
      return {
        ok: targetChecks.some(t => t.visible),
        targetSelector, contextSelector,
        targetCount: targets.length, targetVisible: targetChecks.some(t => t.visible),
        targetAnimPending: targetChecks.reduce((n, t) => n + (t.visible && t.animPending ? 1 : 0), 0),
        targetAnimProgress: Math.max(0, ...targetChecks.filter(t => t.visible).map(t => typeof t.animProgress === 'number' ? t.animProgress : 0)),
        targetOpacity: Math.max(0, ...targetChecks.filter(t => t.visible).map(t => t.opacity || 0)),
        targets: targetChecks.slice(0, 6),
        contextCount: contexts.length, contextVisible: contextChecks.some(c => c.visible),
        contexts: contextChecks.slice(0, 4),
      };
    })()`);
    let deadline = Date.now() + UI_VISIBLE_POLL_MS;
    let uiRetriggers = 0;
    let issue = '';
    for (;;) {
      targetVisibility = await probeUiVisibility();
      issue = uiVisibilityIssue(targetVisibility, id);
      if (!issue) break;
      // A short-lived discrete UI element (e.g. toast-out) may already have
      // expired if the first probe lands late under load; restart it bounded.
      if (targetVisibility && !targetVisibility.targetCount && kind !== 'continuous' && uiRetriggers < 2) {
        uiRetriggers++;
        const retry = await page.eval(`(async () => {
          try { await window.__previewSession.retriggerTarget(); return { ok: true }; }
          catch (e) { return { ok: false, error: String(e && e.message || e) }; }
        })()`);
        if (retry && retry.ok) {
          await sleep(waitMsOverride != null ? waitMsOverride : genericWaitMs(entry));
          deadline = Date.now() + UI_VISIBLE_POLL_MS;
          continue;
        }
      }
      if (Date.now() >= deadline) {
        cleanPageErrors(page, 'generic stage ' + id);
        throw new Error(issue);
      }
      await sleep(UI_VISIBLE_POLL_INTERVAL_MS);
    }
    // A fresh element's CSS animation may still be pending at the first paint;
    // pausing it before it starts pins fade-in animations at their invisible 0%
    // frame. Wait for the animation to actually start, and if the computed
    // opacity is still low but rising, let it reach a readable fade-in frame.
    // Fade-out targets stop as soon as opacity stops rising.
    let readyDeadline = Date.now() + 3000;
    let prevOpacity = null;
    for (;;) {
      if (issue || targetVisibility.targetAnimPending > 0) {
        if (Date.now() >= readyDeadline) { if (issue) { cleanPageErrors(page, 'generic stage ' + id); throw new Error(issue); } break; }
        await sleep(UI_VISIBLE_POLL_INTERVAL_MS);
        targetVisibility = await probeUiVisibility();
        issue = uiVisibilityIssue(targetVisibility, id);
        continue;
      }
      const op = targetVisibility.targetOpacity || 0;
      if (op >= 0.35) break;
      // Already in the later half of its own animation (e.g. a fade-out
      // toast): freeze the current visible frame instead of waiting.
      if ((targetVisibility.targetAnimProgress || 0) > 0.35) break;
      if (prevOpacity != null && op <= prevOpacity) break;
      prevOpacity = op;
      if (Date.now() >= readyDeadline) break;
      await sleep(20);
      targetVisibility = await probeUiVisibility();
      issue = uiVisibilityIssue(targetVisibility, id);
    }
    if (issue) {
      // The target may have slipped to opacity<=0.01 during a fade; let the
      // regular poll wait for it to become visible again before freezing.
      while (issue && Date.now() < deadline) {
        await sleep(UI_VISIBLE_POLL_INTERVAL_MS);
        targetVisibility = await probeUiVisibility();
        issue = uiVisibilityIssue(targetVisibility, id);
      }
      if (issue) { cleanPageErrors(page, 'generic stage ' + id); throw new Error(issue); }
    }
    // Hold the visible CSS animation frame so it cannot fade away between the
    // probe and the screenshot.
    await page.eval(`(() => {
      const frame = document.querySelector('#preview-frame');
      const win = frame && frame.contentWindow;
      const doc = frame && frame.contentDocument;
      if (!win || !doc) return false;
      if (!doc.getElementById('wb-ve-capture-freeze-style')) {
        const st = doc.createElement('style');
        st.id = 'wb-ve-capture-freeze-style';
        st.textContent = 'html.wb-ve-capture-freeze *, html.wb-ve-capture-freeze *::before, html.wb-ve-capture-freeze *::after { animation-play-state: paused !important; }';
        doc.head.appendChild(st);
      }
      doc.documentElement.classList.add('wb-ve-capture-freeze');
      return true;
    })()`);
    targetVisibility = await probeUiVisibility();
    issue = uiVisibilityIssue(targetVisibility, id);
    if (issue) {
      cleanPageErrors(page, 'generic stage ' + id);
      throw new Error(issue);
    }
  }
  const expectedMap = envExpectedMap(entry);
  const info = await page.eval(`(() => {
    const frame = document.querySelector('#preview-frame');
    const win = frame && frame.contentWindow;
    const dbg = win && win.__game;
    let st = null;
    if (dbg && typeof dbg.__fxStats === 'function') { try { st = dbg.__fxStats(); } catch (e) { st = null; } }
    try { if (dbg) { dbg.freeze(true); if (dbg.renderOnce) { dbg.renderOnce(); dbg.renderOnce(); } } } catch (e) {}
    let envVisibility = null;
    if (${JSON.stringify(entry.layer === 'env')} && dbg && dbg.R && dbg.R.gl) {
      try {
        const mi = typeof dbg.mapInfo === 'function' ? dbg.mapInfo() : { id: '' };
        const perf = typeof dbg.perfStats === 'function' ? dbg.perfStats() : {};
        const gl = dbg.R.gl;
        const w = gl.drawingBufferWidth || 0, h = gl.drawingBufferHeight || 0;
        const px = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const step = 2;
        let sum = 0, sum2 = 0, max = 0, bright = 0, nonzero = 0, n = 0;
        const freq = new Map();
        for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
          const i = (y * w + x) * 4;
          const r = px[i], g = px[i + 1], b = px[i + 2];
          const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          sum += l; sum2 += l * l; if (l > max) max = l; if (l > 90) bright++; if (l > 0) nonzero++;
          const q = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
          freq.set(q, (freq.get(q) || 0) + 1);
          n++;
        }
        let modalQ = 0, modalCount = -1;
        for (const [q, c] of freq) if (c > modalCount) { modalCount = c; modalQ = q; }
        const mr = ((modalQ >> 10) & 31) << 3, mg = ((modalQ >> 5) & 31) << 3, mb = (modalQ & 31) << 3;
        let nonBg = 0;
        for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
          const i = (y * w + x) * 4;
          const d = Math.abs(px[i] - mr) + Math.abs(px[i + 1] - mg) + Math.abs(px[i + 2] - mb);
          if (d > 24) nonBg++;
        }
        const mean = n ? sum / n : 0;
        const variance = n ? Math.max(0, sum2 / n - mean * mean) : 0;
        envVisibility = {
          layer: 'env',
          id: ${JSON.stringify(id)},
          expectedMap: ${JSON.stringify(expectedMap)},
          mapId: mi && mi.id || '',
          mapMatches: !!(mi && mi.id === ${JSON.stringify(expectedMap)}),
          state: dbg.G ? dbg.G.state : null,
          components: ${JSON.stringify(Array.isArray(entry.preview && entry.preview.stage && entry.preview.stage.components) ? entry.preview.stage.components : [])},
          chunksBuilt: perf.chunksBuilt ?? null,
          chunksTotal: perf.chunksTotal ?? null,
          pixel: {
            width: w, height: h, samples: n,
            mean: +mean.toFixed(2), std: +Math.sqrt(variance).toFixed(2), max: +max.toFixed(1),
            brightPct: +(100 * bright / Math.max(1, n)).toFixed(2),
            nonBgPct: +(100 * nonBg / Math.max(1, n)).toFixed(2),
            colors: freq.size, nonzero,
          },
        };
        const probePlan = ${JSON.stringify(envTargetProbePlan(entry))};
        if (dbg.previewEnvTargetProbes && typeof dbg.previewEnvTargetProbes === 'function') {
          try { envVisibility.targetProbes = dbg.previewEnvTargetProbes(probePlan); }
          catch (pe) { envVisibility.targetProbes = { version: 1, error: String(pe && pe.message || pe), probes: [], pass: false }; }
        } else {
          envVisibility.targetProbes = { version: 1, error: 'previewEnvTargetProbes hook missing', probes: [], pass: false };
        }
      } catch (e) {
        envVisibility = { layer: 'env', id: ${JSON.stringify(id)}, expectedMap: ${JSON.stringify(expectedMap)}, error: String(e && e.message || e) };
      }
    }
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
      envVisibility,
    };
  })()`);
  if (entry.layer === 'env') {
    const envIssue = envVisibilityIssue(info.envVisibility, id);
    if (envIssue) {
      cleanPageErrors(page, 'env visibility ' + id);
      throw new Error(envIssue);
    }
    targetVisibility = info.envVisibility;
  }
  const rel = relJoin(releaseDirRel, 'stages', `auto__${safeName(id)}__after.png`);
  await page.screenshot(path.join(outRoot, ...rel.split('/')));
  cleanPageErrors(page, 'generic stage ' + id);
  const spec = buildGenericStageSpec(entry);
  const before = previousAfter('stages', spec.id);
  return {
    spec,
    shot: {
      before: before || null,
      after: { file: rel, commit, label: toLabel, targetVisibility, envVisibility: info.envVisibility || null, ...info },
    },
  };
}
