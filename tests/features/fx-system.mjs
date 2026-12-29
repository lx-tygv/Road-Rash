// FX system contract test: three quality tiers, layered pilots, draw-call and
// zero-GC constraints, pool eviction, and workbench live-stage previews.
// Headless Chrome + CDP, zero npm dependencies.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../tools/workbench/server.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
async function pickFreePort() {
  if (process.env.RR_FX_SYSTEM_PORT) return Number(process.env.RR_FX_SYSTEM_PORT);
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}
const port = await pickFreePort();
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-fx-'));
const outDir = path.join(root, 'artifacts', 'verification');
const shotDir = path.join(root, 'artifacts', 'fx-system');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(shotDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const chromeLog = path.join(userDir, 'chrome-stderr.log');
function launchChrome() {
  const fd = fs.openSync(chromeLog, 'a');
  const p = spawn(chrome, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    '--window-size=1440,900', fileUrl,
  ], { stdio: ['ignore', 'ignore', fd] });
  p.on('error', () => {});
  return p;
}
let proc = launchChrome();
function killChromeTree() {
  try {
    if (process.platform === 'win32' && proc && proc.pid) spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', timeout: 5000 });
    else proc?.kill('SIGKILL');
  } catch {}
}
function chromeStderr() {
  try { return fs.readFileSync(chromeLog, 'utf8').slice(-600); } catch { return ''; }
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.ex = []; this.console = [];
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id) {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        this.ex.push(m.params.exceptionDetails);
      } else if (m.method === 'Runtime.consoleAPICalled') {
        const txt = (m.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
        if (m.params.type === 'error') this.console.push(txt);
      }
    });
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('EVAL: ' + (r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)));
    return r.result?.value;
  }
  errors() { return this.ex.map(e => e.exception?.description || e.text).concat(this.console); }
}

async function waitFor(fn, ms, label) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(80);
  }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}
function assert(ok, msg, detail) {
  if (!ok) throw new Error('ASSERT: ' + msg + (detail === undefined ? '' : ' — ' + JSON.stringify(detail)));
}
const evidence = {
  generatedAt: new Date().toISOString(),
  tiers: {}, pilots: {}, specs: null, eviction: null, heap: null, worldHeap: null, masks: null, guest: null,
  previews: {}, errors: [],
};

let page;
let server = null;
let failed = false;
const _T0 = Date.now();
const mark = (s) => console.error('[fx-system]', ((Date.now() - _T0) / 1000).toFixed(1) + 's', s);
try {
  mark('boot');
  let bootErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      killChromeTree();
      await sleep(600);
      proc = launchChrome();
    }
    try {
      await waitFor(async () => {
        if (proc.exitCode !== null) throw new Error('chrome exited code=' + proc.exitCode + ' stderr=' + chromeStderr());
        return (await fetch(`http://127.0.0.1:${port}/json/version`)).ok;
      }, 15000, 'chrome');
      bootErr = null;
      break;
    } catch (e) {
      bootErr = e;
    }
  }
  if (bootErr) throw bootErr;
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = list.find(t => t.type === 'page');
  page = new CDP(new WebSocket(target.webSocketDebuggerUrl));
  await new Promise((res, rej) => { page.ws.addEventListener('open', res, { once: true }); page.ws.addEventListener('error', rej, { once: true }); });
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.send('HeapProfiler.enable');
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 15000, 'game boot');

  mark('---- 1. Stats shape + tier budgets --');
  // ---- 1. Stats shape + tier budgets ----
  const shape = await page.eval(`(() => {
    const dbg = window.__game;
    const s = typeof dbg.__fxStats === 'function' ? dbg.__fxStats() : null;
    const required = ['quality','fxTier','fxDistortCap','fxDistortEnabled','distortionCount','particleCap','partsCount','coreCount','secondaryCount','ambientCount','particleDrawCalls','distortionDrawCalls','vboRebuilds','lightCount','activeLights','lights','bloomLevels','postPasses','noiseReady','overflowEvictions','coreEvictions'];
    return { hasStats: !!s, missing: s ? required.filter(k => !(k in s)) : required, specsExposed: !!dbg.__fxSpecs };
  })()`);
  assert(shape.hasStats, '__game.__fxStats() missing');
  assert(shape.missing.length === 0, '__fxStats missing fields: ' + shape.missing.join(','), shape);
  evidence.statsShape = shape;

  for (const q of ['high', 'ultra', 'fast']) {
    // Wait for two rendered frames after the tier switch so postPasses reflects the
    // new render targets even when shader/pipeline warm-up stalls a frame under load.
    await page.eval(`(async () => {
      window.__game.setQuality('${q}');
      await new Promise(r => requestAnimationFrame(r));
      await new Promise(r => requestAnimationFrame(r));
      return true;
    })()`);
    await sleep(60);
    const s = await page.eval(`window.__game.__fxStats()`);
    evidence.tiers[q] = s;
    const want = q === 'ultra' ? { fxTier: 2, fxDistortCap: 96, lightCount: 4, particleCap: 2600 }
      : q === 'high' ? { fxTier: 1, fxDistortCap: 48, lightCount: 2, particleCap: 1600 }
      : { fxTier: 0, fxDistortCap: 0, lightCount: 0, particleCap: 700 };
    for (const k of Object.keys(want)) assert(s[k] === want[k], `${q} ${k} expected ${want[k]}, got ${s[k]}`, s);
    assert(s.fxDistortEnabled === (q !== 'fast'), `${q} fxDistortEnabled mismatch`, s);
    assert(s.noiseReady === true, `${q} noise texture not initialized`);
  }

  mark('---- 2. Pilot descriptors + live part');
  // ---- 2. Pilot descriptors + live particle budgets ----
  const specs = await page.eval(`(() => {
    const dbg = window.__game;
    const raw = dbg.__fxSpecs || null;
    if (!raw) return null;
    const out = {};
    const presetIds = ['fx.combat.thunder','fx.combat.crimson_lotus','fx.combat.golden_stamp','fx.combat.abyss_tide','fx.combat.hell_shatter'];
    for (const id of ['fx.combat.hit','fx.combat.heavy','fx.nitro.flame-plume','fx.overdrive.rings', ...presetIds]) {
      const sp = raw[id];
      if (!sp) { out[id] = null; continue; }
      out[id] = { shape: sp.shape, phases: sp.phases, feedback: sp.feedback, lightExp: sp.lightExp || 0, wind: sp.wind || null,
        kinetic: !!sp.kinetic, template: sp.template || '', materialType: sp.materialType || '', helmetDiameter: sp.helmetDiameter || 0,
        palette: sp.palette || null, materialInterface: sp.materialInterface || null, budget: sp.budget || null, timingAnchors: sp.timingAnchors || null,
        layers: sp.layers.map(l => ({ role: l.role, kind: l.kind, count: l.count, rate: l.rate || 0, activationCount: l.activationCount || 0, alpha: l.alpha, mode: l.mode, minTier: l.minTier || 0, ramp: l.ramp, erosion: l.erosion || 0, instant: l.instant || 0, spin: l.spin || 0, turb: l.turb || 0, flow: l.flow || 0,
          layer: l.layer || '', name: l.name || '', life: l.life || null, size: l.size || null, sizeY: l.sizeY || null, speed: l.speed || null, drag: l.drag || 0, dragModel: l.dragModel || '', dragFormula: l.dragFormula || '',
          phaseI: l.phaseI !== undefined ? l.phaseI : null, phaseA: l.phaseA !== undefined ? l.phaseA : null, alphaPow: l.alphaPow || 0, endScale: l.endScale || 0, gravity: l.gravity || 0,
          material: l.material || '', nonEmissive: !!l.nonEmissive, spread: l.spread !== undefined ? l.spread : 0, axisMix: l.axisMix || null, tierLocked: !!l.tierLocked, kineticLayer: l.kineticLayer || '' })) };
    }
    return out;
  })()`);
  evidence.specs = specs;
  assert(specs && specs['fx.combat.hit'], '__fxSpecs pilot descriptors not exposed');
  const limits = { 0: 2.2 + 1e-6, 1: 1.35 + 1e-6, 2: 0.6 + 1e-6 };
  const combatPresetIds = ['fx.combat.thunder','fx.combat.crimson_lotus','fx.combat.golden_stamp','fx.combat.abyss_tide','fx.combat.hell_shatter'];
  for (const id of ['fx.combat.hit','fx.combat.heavy','fx.nitro.flame-plume','fx.overdrive.rings', ...combatPresetIds]) {
    const sp = specs[id];
    assert(sp && Array.isArray(sp.layers) && sp.layers.length >= 3, `${id} missing layered descriptor`, sp);
    const roles = new Set(sp.layers.map(l => l.role));
    assert(roles.has(0) && roles.has(1) && roles.has(2), `${id} must declare Core/Secondary/Ambient`);
    assert(sp.phases && sp.phases.a > 0 && sp.phases.i > sp.phases.a && sp.phases.i < 1 && sp.phases.overshoot >= 1, `${id} invalid phases`, sp.phases);
    for (const l of sp.layers) {
      for (const c of l.ramp) {
        const maxCh = Math.max(c[0], c[1], c[2]);
        assert(maxCh <= limits[l.role], `${id} role ${l.role} ramp exceeds HDR ceiling`, { c, limit: limits[l.role] });
      }
      if (l.kind === 10) assert((l.alpha ?? 1) <= 0.28 + 1e-9, `${id} smoke alpha exceeds 0.28`, l);
      if (l.mode === 1) assert(l.role === 2, `${id} premult layer expected ambient`);
    }
  }
  mark('---- Kinetic Neon Impact (L0-L5) stru');
  // ---- Kinetic Neon Impact (L0-L5) structural contract ----
  const KINDS = { L0: 22, L1: 23, L2: 24, L3: 25, L4: 26 };
  const kineticIds = ['fx.combat.hit', 'fx.combat.heavy'];
  const expectedCounts = { 'fx.combat.hit': { L0: 1, L1: 2, L2: 9, L3: 5, L4: 4 }, 'fx.combat.heavy': { L0: 1, L1: 3, L2: 9, L3: 6, L4: 5 } };
  for (const id of kineticIds) {
    const sp = specs[id];
    assert(sp.kinetic === true && sp.template === 'kinetic-neon-impact', `${id} must declare kinetic metadata`, sp);
    assert(sp.materialType === 'rider', `${id} default materialType must be rider`, sp.materialType);
    assert(sp.helmetDiameter === 0.48, `${id} helmet reference diameter must be 0.48`, sp.helmetDiameter);
    assert(sp.palette && sp.palette.hot === '#FFF9E8' && sp.palette.light === '#FFE4A3' && sp.palette.amber === '#FFB437' && sp.palette.orange === '#FF741A' && sp.palette.ember === '#C94316' && sp.palette.debrisA === '#67251A' && sp.palette.debrisB === '#322626', `${id} warm amber palette mismatch`, sp.palette);
    assert(sp.phases.a <= 0.01 && sp.phases.i <= 0.06 && sp.phases.overshoot >= 1.2, `${id} kinetic envelope must peak on frame 0 with short hold`, sp.phases);
    assert(sp.lightExp, `${id} must keep exponential combat light envelope`);
    assert(sp.feedback.light[2] <= 0.09, `${id} combat light must decay to zero within 90ms`, sp.feedback.light);
    assert(Array.isArray(sp.wind) && sp.wind.length === 3, `${id} wind must stay a 3-vector`);
    assert(sp.layers.length === 5, `${id} must have 5 active kinetic layers L0-L4 (L5 optional omitted)`, sp.layers.length);
    assert(sp.layers.every(l => l.kineticLayer && l.kind === KINDS[l.kineticLayer]), `${id} kinetic layer/kind mapping mismatch`, sp.layers.map(l => [l.kineticLayer, l.kind]));
    assert(!sp.layers.some(l => [2, 3, 16, 17, 18, 19].includes(l.kind)), `${id} banned ring/star/old directional shapes present`, sp.layers.map(l => l.kind));
    const by = Object.fromEntries(sp.layers.map(l => [l.kineticLayer, l]));
    const ec = expectedCounts[id];
    for (const ky of Object.keys(KINDS)) assert(by[ky].count === ec[ky], `${id} ${ky} count expected ${ec[ky]}, got ${by[ky].count}`, by[ky]);
    const total = sp.layers.reduce((n, l) => n + l.count, 0);
    assert(total >= 14 && total <= 26, `${id} visible elements must be 14-26, got ${total}`, total);
    // L0 Contact Flash: 1, 25-45ms, diameter 0.25-0.45 helmet dia.
    const L0 = by.L0;
    assert(L0.role === 0 && L0.count === 1, `${id} L0 must be a single Core contact flash`, L0);
    assert(L0.life[0] >= 0.025 - 1e-9 && L0.life[1] <= 0.045 + 1e-9, `${id} L0 life out of 25-45ms`, L0.life);
    assert(2 * L0.size[0] / sp.helmetDiameter >= 0.25 - 1e-9 && 2 * L0.size[1] / sp.helmetDiameter <= 0.45 + 1e-9, `${id} L0 diameter out of 0.25-0.45 helmet dia`, L0.size);
    // L1 Impact Wedge: 2-3, 35-65ms, long axis 0.8-1.5 helmet dia.
    const L1 = by.L1;
    assert(L1.role === 1 && L1.count >= 2 && L1.count <= 3, `${id} L1 wedge count out of 2-3`, L1);
    assert(L1.life[0] >= 0.035 - 1e-9 && L1.life[1] <= 0.065 + 1e-9, `${id} L1 wedge life out of 35-65ms`, L1.life);
    assert(2 * L1.sizeY[0] / sp.helmetDiameter >= 0.8 - 1e-9 && 2 * L1.sizeY[1] / sp.helmetDiameter <= 1.5 + 1e-9, `${id} L1 long axis out of 0.8-1.5 helmet dia`, L1.sizeY);
    // L2 Kinetic Streaks: 5-9, 45-115ms, axis mix bands, analytic drag model.
    const L2 = by.L2;
    assert(L2.role === 1 && L2.count >= 5 && L2.count <= 9, `${id} L2 streak count out of 5-9`, L2);
    assert(L2.life[0] >= 0.045 - 1e-9 && L2.life[1] <= 0.115 + 1e-9, `${id} L2 streak life out of 45-115ms`, L2.life);
    assert(L2.dragModel === 'analytic' && L2.dragFormula === 'v0*(1-exp(-drag*age))/drag' && L2.drag > 0, `${id} L2 must declare analytic drag model`, L2);
    assert(L2.axisMix && L2.axisMix.main >= 0.70 && L2.axisMix.main <= 0.85 && L2.axisMix.tangent >= 0.15 && L2.axisMix.tangent <= 0.30 && L2.axisMix.reverse >= 0 && L2.axisMix.reverse <= 0.15 && L2.axisMix.spreadDeg === 30, `${id} L2 axisMix out of R3 force-cone bands`, L2.axisMix);
    const mCnt = Math.max(1, Math.min(L2.count, Math.round(L2.count * L2.axisMix.main)));
    const tCnt = Math.max(0, Math.min(L2.count - mCnt, Math.round(L2.count * L2.axisMix.tangent)));
    const rCnt = L2.count - mCnt - tCnt;
    assert(mCnt / L2.count >= 0.70 && mCnt / L2.count <= 0.85 && tCnt / L2.count >= 0.15 && tCnt / L2.count <= 0.30 && rCnt / L2.count >= 0 && rCnt / L2.count <= 0.15, `${id} L2 integer axis counts out of R2 bands`, { mCnt, tCnt, rCnt, count: L2.count });
    // L3 Material Sparks: 3-8, 60-180ms, default rider material.
    const L3 = by.L3;
    assert(L3.role === 1 && L3.count >= 3 && L3.count <= 8, `${id} L3 spark count out of 3-8`, L3);
    assert(L3.life[0] >= 0.060 - 1e-9 && L3.life[1] <= 0.180 + 1e-9, `${id} L3 spark life out of 60-180ms`, L3.life);
    assert(L3.material === 'spark', `${id} L3 must use spark material layer`, L3.material);
    // L4 Micro Debris: 3-6, 90-220ms, dark non-emissive ambient triangles.
    const L4 = by.L4;
    assert(L4.role === 2 && L4.count >= 3 && L4.count <= 6 && L4.mode === 1, `${id} L4 dark debris count/mode invalid`, L4);
    assert(L4.life[0] >= 0.090 - 1e-9 && L4.life[1] <= 0.220 + 1e-9, `${id} L4 debris life out of 90-220ms`, L4.life);
    assert(L4.nonEmissive === true && L4.gravity > 0 && L4.drag > 0, `${id} L4 debris must be non-emissive with gravity/drag`, L4);
    // R4: visible separation (thin streaks, tightened spark envelope) + readable +200ms ember tail.
    assert(L2.size[1] <= 0.026 + 1e-9, `${id} R4 L2 streak width must stay <=0.026 (thin speed lines)`, L2.size);
    assert(L3.size[0] >= 0.050 - 1e-9 && L3.sizeY[0] >= 0.28 - 1e-9 && L3.life[1] <= 0.130 + 1e-9, `${id} R4 L3 spark head/tail/life envelope out of bounds`, L3);
    assert(L4.life[0] >= 0.215 - 1e-9 && L4.life[1] <= 0.220 + 1e-9 && L4.size[0] >= 0.19 - 1e-9 && L4.alphaPow <= 0.5 + 1e-9, `${id} R4 L4 ember must span 215-220ms with late fade and readable size`, L4);
    const maxLifeMs = Math.max(...sp.layers.map(l => l.life[1])) * 1000;
    assert(maxLifeMs >= 200 - 1e-6 && maxLifeMs <= 240 + 1e-6, `${id} total visible duration must be 200-240ms, got ${maxLifeMs}`, maxLifeMs);
    assert(sp.budget && sp.budget.visibleElementsMin === 14 && sp.budget.visibleElementsMax === 26 && sp.budget.drawCallsAddedMax === 4 && sp.budget.fullscreenPasses === 0 && sp.budget.recycleMs === 500 && sp.budget.totalDurationMs[0] === 200 && sp.budget.totalDurationMs[1] === 240, `${id} budget metadata mismatch`, sp.budget);
    assert(sp.timingAnchors && sp.timingAnchors.t50MaxPeakPct === 35 && sp.timingAnchors.t80MaxPct === 12 && sp.timingAnchors.t120CoreVisible === false && sp.timingAnchors.t200ResidualPct === 5 && sp.timingAnchors.t320NoResidual === true && sp.timingAnchors.t500Recycled === true, `${id} timing anchor metadata mismatch`, sp.timingAnchors);
    assert(sp.materialInterface && sp.materialInterface.defaultType === 'rider' && sp.materialInterface.extensible === true && sp.materialInterface.resolver === 'fxResolveMaterial' && sp.materialInterface.register === 'fxRegisterMaterial' && sp.materialInterface.types.includes('rider') && sp.materialInterface.types.includes('generic'), `${id} reserved material interface descriptor invalid`, sp.materialInterface);
  }
  // Reserved material interface: default rider, safe unknown fallback, registration extension.
  const matApi = await page.eval(`(() => {
    const R = window.__game.R;
    const rider = R.fxResolveMaterial();
    const rider2 = R.fxResolveMaterial('rider');
    const generic = R.fxResolveMaterial('generic');
    const unknown = R.fxResolveMaterial('__missing_material__');
    const badRegs = [R.fxRegisterMaterial('', {}), R.fxRegisterMaterial('bad_probe', { sparkRamp: [[1,1,1]] }), R.fxRegisterMaterial('bad_probe', null)];
    const okReg = R.fxRegisterMaterial('mat_probe', { sparkRamp: [[0.5, 0.4, 0.3], [0.4, 0.3, 0.2], [0.2, 0.1, 0.1]], sparkScatter: 0.5, label: 'probe' });
    const probe = R.fxResolveMaterial('mat_probe');
    const disp = R.fxDragDisplacement(15, 6.5, 0.05);
    const exact = 15 * (1 - Math.exp(-6.5 * 0.05)) / 6.5;
    const dispSlow = R.fxDragDisplacement(15, 6.5, 0.2);
    const dispLong = R.fxDragDisplacement(15, 6.5, 3.0);
    const dispZeroDrag = R.fxDragDisplacement(2, 0, 0.5);
    return { riderId: rider.id, riderSame: rider2.id, genericId: generic.id, unknownId: unknown.id, badRegs, okReg, probe: { id: probe.id, custom: probe.custom, scatter: probe.sparkScatter, label: probe.label }, disp, exact, dispSlow, dispLong, dispZeroDrag };
  })()`);
  evidence.materialApi = matApi;
  assert(matApi.riderId === 'rider' && matApi.riderSame === 'rider', 'default material must resolve to rider', matApi);
  assert(matApi.genericId === 'generic' && matApi.unknownId === 'rider', 'generic/unknown material resolution failed', matApi);
  assert(matApi.badRegs.every(v => v === false), 'invalid material registrations must be rejected', matApi.badRegs);
  assert(matApi.okReg === true && matApi.probe.id === 'mat_probe' && matApi.probe.custom === true && matApi.probe.scatter === 0.5 && matApi.probe.label === 'probe', 'valid material registration extension failed', matApi.probe);
  assert(Math.abs(matApi.disp - matApi.exact) < 1e-9 && matApi.dispSlow > matApi.disp && matApi.dispSlow < 15 / 6.5 && matApi.dispLong < 15 / 6.5 && matApi.dispZeroDrag === 1, 'analytic drag displacement model mismatch', matApi);
  // Timing envelope analytical check (conservative max-life, peak-normalized visibility proxy).
  const easeS = u => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, u)));
  const phaseScale = (t, aEnd, iEnd, ov) => { t = Math.min(1, Math.max(0, t)); if (t < aEnd) { const u = aEnd > 1e-6 ? t / aEnd : 1; const v = 1 - Math.min(1, Math.max(0, u)); return 0.72 + 0.28 * (1 - v * v * v); } if (t < iEnd) { const u = iEnd > aEnd + 1e-6 ? (t - aEnd) / (iEnd - aEnd) : 1; return 1 + (ov - 1) * (u >= 1 ? 1 : 1 - Math.pow(2, -10 * u)); } const u = iEnd < 1 - 1e-6 ? (t - iEnd) / (1 - iEnd) : 1; return ov - (ov - 0.82) * easeS(u); };
  const phaseAlpha = (t, aEnd, iEnd, pw) => { t = Math.min(1, Math.max(0, t)); if (t <= 0) return 0; if (t < aEnd) { const v = 1 - t / aEnd; return 1 - v * v * v; } if (t < iEnd) return 1; const u = iEnd < 1 - 1e-6 ? (t - iEnd) / (1 - iEnd) : 1; return Math.pow(Math.min(1, Math.max(0, 1 - u)), pw); };
  for (const id of kineticIds) {
    const sp = specs[id];
    const at = (sec, onlyMain) => {
      let sum = 0;
      for (const L of sp.layers) {
        if (onlyMain && !(L.kineticLayer === 'L0' || L.kineticLayer === 'L1' || L.kineticLayer === 'L2')) continue;
        const t = sec / (L.life[1] * 1000);
        if (t < 0 || t > 1) continue;
        const a = phaseAlpha(t, sp.phases.a, L.phaseI, L.alphaPow);
        const sc = phaseScale(t, sp.phases.a, L.phaseI, sp.phases.overshoot);
        sum += L.count * (L.alpha ?? 1) * a * sc * sc;
      }
      return sum;
    };
    let peak = 0;
    for (let ms = 0; ms <= 240; ms += 1) peak = Math.max(peak, at(ms, false));
    const t50 = at(50, false) / peak, t50main = at(50, true) / peak, t80 = at(80, false) / peak, t200 = at(200, false) / peak;
    evidence.timing = evidence.timing || {};
    evidence.timing[id] = { peak: +peak.toFixed(4), t50Pct: +(t50 * 100).toFixed(2), t50MainPct: +(t50main * 100).toFixed(2), t80Pct: +(t80 * 100).toFixed(2), t200Pct: +(t200 * 100).toFixed(4), t120CoreScore: +at(120, false) };
    assert(t50 <= 0.35 && t50main <= 0.35, `${id} +50ms main event exceeds 35% peak`, { t50, t50main });
    assert(t80 <= 0.12, `${id} +80ms exceeds 12% peak`, t80);
    const L0 = sp.layers.find(l => l.kineticLayer === 'L0');
    assert(120 >= L0.life[1] * 1000, `${id} +120ms core must be invisible (L0 max life ${L0.life[1] * 1000}ms)`, L0.life);
    assert(t200 <= 0.05, `${id} +200ms residual exceeds 5% peak`, t200);
    assert(sp.layers.every(L => L.life[1] <= 0.240 + 1e-9), `${id} layers must finish by 240ms`);
    assert(sp.layers.every(L => L.life[1] < 0.320), `${id} +320ms must have no residue`);
    assert(sp.layers.every(L => L.life[1] < 0.500), `${id} +500ms must be recycled`);
  }
  // R5: clear light/heavy tier hierarchy (analytical peak 1.3-1.5x) plus larger late debris;
  // heavy ramps and alphas must exceed light per layer so peak brightness and area both scale.
  {
    const lightSpec = specs['fx.combat.hit'], heavySpec = specs['fx.combat.heavy'];
    const peakRatio = evidence.timing['fx.combat.heavy'].peak / evidence.timing['fx.combat.hit'].peak;
    evidence.r5PeakRatio = +peakRatio.toFixed(4);
    assert(peakRatio >= 1.30 && peakRatio <= 1.50, `R5 heavy/light analytical peak ratio out of 1.3-1.5x (got ${peakRatio.toFixed(3)})`, { light: evidence.timing['fx.combat.hit'].peak, heavy: evidence.timing['fx.combat.heavy'].peak });
    for (const layerId of ['L0', 'L1', 'L2', 'L3', 'L4']) {
      const lL = lightSpec.layers.find(l => l.kineticLayer === layerId);
      const lH = heavySpec.layers.find(l => l.kineticLayer === layerId);
      assert(layerId === 'L3' ? lH.alpha >= lL.alpha : lH.alpha > lL.alpha, `R5 heavy ${layerId} alpha must exceed light for brighter peak (L3 saturates at 1.0 and scales via ramp/count)`, { light: lL.alpha, heavy: lH.alpha });
      if (layerId !== 'L4') {
        const maxL = Math.max(...lL.ramp.map(c => Math.max(c[0], c[1], c[2])));
        const maxH = Math.max(...lH.ramp.map(c => Math.max(c[0], c[1], c[2])));
        assert(maxH > maxL, `R5 heavy ${layerId} ramp must be brighter than light`, { maxL, maxH });
      }
    }
    const l4L = lightSpec.layers.find(l => l.kineticLayer === 'L4');
    const l4H = heavySpec.layers.find(l => l.kineticLayer === 'L4');
    assert(l4L.size[0] >= 0.22 - 1e-9 && l4L.sizeY[0] >= 0.17 - 1e-9, 'R5 light L4 ember chips must be larger at +200ms', l4L.size);
    assert(l4H.size[0] >= 0.25 - 1e-9 && l4H.sizeY[0] >= 0.20 - 1e-9, 'R5 heavy L4 ember chips must be larger at +200ms', l4H.size);
    assert(l4L.alphaPow <= 0.5 + 1e-9 && l4H.alphaPow <= 0.5 + 1e-9 && l4L.alpha >= 0.6 && l4H.alpha >= 0.6, 'R5 L4 ember fade/dark contract drifted', { light: [l4L.alpha, l4L.alphaPow], heavy: [l4H.alpha, l4H.alphaPow] });
    // R6: early-speed / drag ember release (clears torso by +50ms, holds 3 embers at +200ms),
    // low late-life alphaPow for readable dark-orange embers, and heavier heavy-strike amber
    // hierarchy (wedge/spark size + ramp) so heavy/light visual ratio stays in 1.3-1.5x.
    assert(l4L.speed[0] >= 17 - 1e-9 && l4H.speed[0] >= 20 - 1e-9 && l4L.drag >= 10 && l4H.drag >= 10, 'R6 L4 ember early release / drag contract drifted', { light: [l4L.speed, l4L.drag], heavy: [l4H.speed, l4H.drag] });
    assert(l4L.alphaPow >= 0.40 - 1e-9 && l4L.alphaPow <= 0.5 + 1e-9 && l4H.alphaPow >= 0.40 - 1e-9 && l4H.alphaPow <= 0.5 + 1e-9, 'R6 L4 analytical fade power must stay in 0.40-0.50 (t80 redline)', { light: l4L.alphaPow, heavy: l4H.alphaPow });
    const l1L = lightSpec.layers.find(l => l.kineticLayer === 'L1'), l1H = heavySpec.layers.find(l => l.kineticLayer === 'L1');
    const l3L = lightSpec.layers.find(l => l.kineticLayer === 'L3'), l3H = heavySpec.layers.find(l => l.kineticLayer === 'L3');
    assert(l1H.size[0] >= 0.205 - 1e-9 && l3H.size[0] >= 0.060 - 1e-9 && l1H.size[0] > l1L.size[0] && l3H.size[0] > l3L.size[0], 'R6 heavy peak amber hierarchy size drifted', { l1: [l1L.size, l1H.size], l3: [l3L.size, l3H.size] });
    assert(l1H.size[0] <= 0.25 && l3H.size[0] <= 0.09, 'R6 heavy peak sizes must stay within R5 budget range', { l1H: l1H.size, l3H: l3H.size });
    // R7: heavy wedge/blade body +10% (VS) and +10% halo radius via aMisc.y gate; light
    // stays byte-identical, L4 chip speeds/cone tighten and heavier chips stay larger.
    assert(l1L.size[0] === 0.19 && l1L.size[1] === 0.205 && l1L.sizeY[0] === 0.255 && l1L.sizeY[1] === 0.315, 'R7 light L1 wedge spec must stay unchanged', l1L);
    assert(l1H.size[0] >= 0.228 - 1e-9 && l1H.size[0] <= 0.256 + 1e-9 && l1H.sizeY[0] >= 0.348 - 1e-9 && l1H.sizeY[1] <= 0.360 + 1e-9 && l1H.sizeY[1] > l1L.sizeY[1], 'R7 heavy L1 wedge size out of +10% budget', { l1L: [l1L.size, l1L.sizeY], l1H: [l1H.size, l1H.sizeY] });
    assert(l4L.speed[0] >= 32 - 1e-9 && l4L.speed[1] <= 40 + 1e-9 && l4H.speed[0] >= 36 - 1e-9 && l4H.speed[1] <= 44 + 1e-9 && l4H.speed[0] > l4L.speed[0] && l4H.size[0] > l4L.size[0] && l4H.alpha > l4L.alpha, 'R7 L4 speed/cone hierarchy drifted', { light: [l4L.speed, l4L.size, l4L.alpha], heavy: [l4H.speed, l4H.size, l4H.alpha] });
  }
  // R7 rendering contract markers in the built artifact: heavy-only wedge length/halo +10%,
  // solid debris fill (<=0.75) with thick warm rim, tight +/-15deg debris cone, and the heavy
  // fan root nudge that keeps the gold wedge off the victim shoulder.
  {
    const html = fs.readFileSync(path.join(root, 'Road Rash.html'), 'utf8');
    const markers = [
      'float heavyW = smoothstep(0.33, 0.36, aMisc.y);',
      'float gw = 1.30 * (1.0 + 0.10 * heavyW), gh = 1.06 * (1.0 + 0.10 * heavyW);',
      'vHeavyW = (kind > 22.5 && kind < 23.5) ? smoothstep(0.33, 0.36, aMisc.y) : 0.0;',
      'float haloR = 1.0 + 0.10 * hw;',
      'vec3 fillC = rgb * 1.62 + vec3(0.19, 0.070, 0.022)',
      'rgb = mix(mix(shadeC, fillC, faceC), rimC, clamp(edgeMask, 0.0, 1.0) * 0.90);',
      'a = m * mix(0.74, 1.0, rim);',
      'Math.min(spread, 0.26)',
      'const stag = (0.30 + Math.random() * 0.55) * scale;',
      'const ux = -0.423, uy = 0.902, uz = 0.08;',
      'sx0 += kdirX * 0.09 * scale;',
      'if (sideSign > 0) wx += sideSign * 0.4;',
    ];
    for (const m of markers) assert(html.includes(m), `R7 render marker missing from built artifact: ${m}`);
  }
  // R2 readability coverage: main bodies/wedges are large enough to read at 800x450, sparks
  // are velocity-stretched + gravity-driven, debris chips tumble and stay dark/non-emissive.
  for (const id of kineticIds) {
    const sp = specs[id], L1 = sp.layers.find(l => l.kineticLayer === 'L1'), L2 = sp.layers.find(l => l.kineticLayer === 'L2'), L3 = sp.layers.find(l => l.kineticLayer === 'L3'), L4 = sp.layers.find(l => l.kineticLayer === 'L4');
    assert(L1.size[0] >= 0.19 && L2.sizeY[0] >= 0.27 && L2.speed[1] >= 18, `${id} R2 L1/L2 readability scale too small`, { L1: L1.size, L2: L2.sizeY, speed: L2.speed });
    assert(L3.gravity >= 10 && L3.gravity <= 18 && L3.drag > 0 && L3.size[0] >= 0.050 && L3.sizeY[0] >= 0.13, `${id} R2 spark needs gravity/drag/readable head+tail`, L3);
    assert(L4.size[0] >= 0.070 && L4.spin > 0 && L4.gravity > 0 && L4.mode === 1 && L4.nonEmissive && L4.alpha >= 0.6, `${id} R2 debris needs readable size/tumble/dark material`, L4);
  }
  // Five unlockable combat presets keep their own theme ramps but use the kinetic template.
  const themeSigs = new Set();
  for (const id of combatPresetIds) {
    const sp = specs[id];
    assert(sp && sp.kinetic === true && sp.template === 'kinetic-neon-impact' && sp.layers && sp.layers.length === 5, `${id} combat preset must use kinetic template`, sp);
    assert(sp.layers.every(l => l.kind >= 22 && l.kind <= 26), `${id} combat preset must contain only kinetic shapes 22-26`, sp.layers.map(l => l.kind));
    assert(sp.phases && sp.phases.a <= 0.01 && sp.phases.i <= 0.06 && sp.phases.overshoot >= 1.2, `${id} combat preset must use instant kinetic phases`, sp.phases);
    assert(sp.materialType === 'rider' && sp.layers.every(l => l.tierLocked === true), `${id} combat preset kinetic/material contract mismatch`, sp);
    const sig = JSON.stringify(sp.layers.map(l => l.ramp));
    themeSigs.add(sig);
    assert(sig !== JSON.stringify(specs['fx.combat.hit'].layers.map(l => l.ramp)), `${id} theme ramps must not be flattened to the default palette`);
  }
  assert(themeSigs.size === combatPresetIds.length, 'each of the 5 combat presets must keep its distinct theme ramps', themeSigs.size);
  const nitroRates = {};
  for (const l of specs['fx.nitro.flame-plume'].layers) nitroRates[l.role] = (nitroRates[l.role] || 0) + (l.rate || 0);
  assert(nitroRates[0] === 142 && nitroRates[1] === 34.5, 'nitro Core/Secondary rates', nitroRates);
  assert(specs['fx.nitro.flame-plume'].layers.some(l => l.kind === 15), 'nitro plume must declare STREAM(15) layers');
  assert(specs['fx.overdrive.rings'].layers.find(l => l.role === 0).activationCount === 3, 'overdrive activation 3 rings');

  async function stagePilot(q, target, triggerKind, waitMs) {
    return page.eval(`(async () => {
      const dbg = window.__game;
      dbg.setQuality('${q}');
      dbg.previewStage({ layer: 'fx', target: ${JSON.stringify(target)}, carrier: 'rider', background: false, muted: true });
      dbg.previewFreezeSim(true);
      dbg.previewResetEffect({ layer: 'fx', target: ${JSON.stringify(target)} });
      dbg.previewRiderFx(${JSON.stringify(triggerKind)});
      // Snapshot discrete burst counts synchronously at spawn (0ms) so a slow frame or shader
      // stall can never expire short-lived Core flash/star layers or the 90ms point light.
      const snapshot = () => {
        const oc = {}; let ownerMax = 0;
        if (dbg.PARTS && dbg.PARTS.owner) { for (let i = 0; i < dbg.PARTS.count; i++) { const o = dbg.PARTS.owner[i]; if (o > 0) { oc[o] = (oc[o] || 0) + 1; if (oc[o] > ownerMax) ownerMax = oc[o]; } } }
        const kindCounts = {};
        if (dbg.PARTS && dbg.PARTS.kind) { for (let i = 0; i < dbg.PARTS.count; i++) { const k = dbg.PARTS.kind[i] | 0; kindCounts[k] = (kindCounts[k] || 0) + 1; } }
        const secondaryKinds = {};
        if (dbg.PARTS && dbg.PARTS.kind && dbg.PARTS.prio) { for (let i = 0; i < dbg.PARTS.count; i++) { if ((dbg.PARTS.prio[i] | 0) === 1) { const k = dbg.PARTS.kind[i] | 0; secondaryKinds[k] = (secondaryKinds[k] || 0) + 1; } } }
        return { ownerMax, kindCounts, secondaryKinds };
      };
      const spawnStats = dbg.__fxStats();
      const spawnCounts = snapshot();
      // Continuous emitters (nitro plume / overdrive aura) pulse their Ambient embers: a single
      // late sample can land between pulses. Poll every rAF across the window and keep the peak
      // role counts + worst per-owner occupancy instead of relying on one wall-clock sample.
      const peak = {
        parts: spawnStats.partsCount, core: spawnStats.coreCount, secondary: spawnStats.secondaryCount, ambient: spawnStats.ambientCount,
        ownerMax: spawnCounts.ownerMax, kindCounts: Object.assign({}, spawnCounts.kindCounts), secondaryKinds: Object.assign({}, spawnCounts.secondaryKinds),
      };
      const record = (st, c) => {
        if (st.partsCount > peak.parts) peak.parts = st.partsCount;
        if (st.coreCount > peak.core) peak.core = st.coreCount;
        if (st.secondaryCount > peak.secondary) peak.secondary = st.secondaryCount;
        if (st.ambientCount > peak.ambient) peak.ambient = st.ambientCount;
        if (c.ownerMax > peak.ownerMax) peak.ownerMax = c.ownerMax;
        for (const k in c.kindCounts) peak.kindCounts[k] = Math.max(peak.kindCounts[k] || 0, c.kindCounts[k]);
        for (const k in c.secondaryKinds) peak.secondaryKinds[k] = Math.max(peak.secondaryKinds[k] || 0, c.secondaryKinds[k]);
      };
      let s = spawnStats;
      const startWall = performance.now();
      const simT0 = dbg.G.time;
      // Continuous emitters accumulate integer particles per simulated second; wait enough
      // simulated time so slow/60fps frames alike reach steady-state emission.
      const minSim = ${target === 'fx.overdrive.rings' ? 0.40 : target === 'fx.nitro.flame-plume' ? 0.28 : 0.06};
      while ((performance.now() - startWall < ${waitMs} || (dbg.G.time - simT0) < minSim) && performance.now() - startWall < ${waitMs} + 15000) {
        await new Promise(r => requestAnimationFrame(r));
        s = dbg.__fxStats();
        record(s, snapshot());
      }
      return { stats: s, spawnStats, spawnCounts, peak, ownerMax: snapshot().ownerMax, kindCounts: snapshot().kindCounts, secondaryKinds: snapshot().secondaryKinds, glErrors: (() => { const gl = dbg.R.gl, e = []; let x; while ((x = gl.getError()) !== gl.NO_ERROR) e.push(x); return e; })() };
    })()`);
  }
  // Warm the particle pipeline once before timing-sensitive pilots: the first draw after a
  // cold boot pays WebGL shader/pipeline compilation, which can otherwise exceed the 30ms
  // sampling window (and the 90ms combat light envelope) before a frame is counted.
  await page.eval(`(async () => {
    const dbg = window.__game;
    dbg.setQuality('high');
    dbg.previewStage({ layer: 'fx', target: 'fx.combat.hit', carrier: 'rider', background: false, muted: true });
    dbg.previewFreezeSim(true);
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.combat.hit' });
    dbg.previewRiderFx('combat');
    await new Promise(r => requestAnimationFrame(r));
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.combat.hit' });
  })()`);
  const pilotCfg = [
    ['fx.combat.hit', 'combat', 30],
    ['fx.nitro.flame-plume', 'boost', 620],
    ['fx.overdrive.rings', 'aura', 420],
  ];
  for (const q of ['high', 'ultra', 'fast']) {
    evidence.pilots[q] = {};
    for (const [target, trigger, waitMs] of pilotCfg) {
      const r = await stagePilot(q, target, trigger, waitMs);
      evidence.pilots[q][target] = r.stats;
      const s = r.stats;
      const discrete = target === 'fx.combat.hit';
      const peak = r.peak;
      const cs = discrete ? r.spawnStats : Object.assign({}, s, {
        partsCount: peak.parts, coreCount: peak.core, secondaryCount: peak.secondary, ambientCount: peak.ambient,
      });
      const rc = discrete ? r.spawnCounts : { ownerMax: peak.ownerMax, kindCounts: peak.kindCounts, secondaryKinds: peak.secondaryKinds };
      const ownerCap = q === 'ultra' ? 64 : (q === 'high' ? 48 : 24);
      assert(rc.ownerMax <= ownerCap, `${q}/${target} per-rider constant FX cap exceeded ${rc.ownerMax}/${ownerCap}`);
      if (target === 'fx.overdrive.rings') assert(peak.ownerMax > 0, `${q}/${target} owned constant FX missing`, { peak, spawn: r.spawnCounts, ends: r.ownerMax, stats: s });
      assert(r.glErrors.length === 0, `${q}/${target} WebGL errors: ${r.glErrors.join(',')}`);
      assert(cs.partsCount > 0, `${q}/${target} produced no particles`);
      assert(cs.coreCount > 0, `${q}/${target} Core layer missing`);
      if (!(q === 'fast' && target === 'fx.overdrive.rings')) assert(cs.secondaryCount > 0, `${q}/${target} Secondary layer missing`);
      assert(cs.partsCount <= cs.particleCap, `${q}/${target} exceeded particleCap`, { count: cs.partsCount, cap: cs.particleCap });
      assert(s.particleDrawCalls === 1, `${q}/${target} main particle draw calls expected 1, got ${s.particleDrawCalls}`);
      if (q === 'fast') {
        assert(s.distortionDrawCalls === 0, `fast/${target} distortion draw must be 0`, s);
        assert(s.activeLights === 0 && cs.activeLights === 0, `fast/${target} point lights must be 0`, s);
      } else {
        assert(s.distortionDrawCalls === 0 || s.distortionDrawCalls === 1, `${q}/${target} distortion draw calls >1`, s);
      }
      // Kinetic hit fast path keeps every L0-L4 layer (tierLocked, no smoke, no distortion/lights).
      if (target === 'fx.combat.hit' && q === 'fast') {
        assert(cs.fxTier === 0, 'fast hit fxTier must be 0', cs);
        assert(cs.coreCount === 1, `fast hit Core count expected 1, got ${cs.coreCount}`, cs);
        assert(cs.secondaryCount === 16, `fast hit Secondary count expected 16, got ${cs.secondaryCount}`, cs);
        assert(cs.ambientCount === 4, `fast hit Ambient debris expected 4, got ${cs.ambientCount}`, cs);
        assert(rc.kindCounts[22] === 1 && rc.kindCounts[23] === 2, 'fast hit must keep L0 contact flash + L1 impact wedges', rc.kindCounts);
        assert(rc.kindCounts[24] === 9 && rc.kindCounts[25] === 5 && rc.kindCounts[26] === 4, 'fast hit must keep L2 streaks + L3 sparks + L4 debris', rc.kindCounts);
        assert(!rc.kindCounts[10] && !rc.kindCounts[18] && !rc.kindCounts[19], 'fast hit must skip smoke and legacy ring/crescent shapes', rc.kindCounts);
        assert(cs.distortionCount === 0 && s.distortionDrawCalls === 0, 'fast hit must not emit distortion', cs);
        assert(cs.activeLights === 0 && s.activeLights === 0, 'fast hit must not emit local lights', cs);
      }
      if (q === 'fast' && target === 'fx.overdrive.rings') {
        // Overdrive fast path: Core ring + Ambient embers only; Secondary orbit/flame/sparks
        // (and smoke) are skipped via minTier, and there is no distortion or point light.
        assert(peak.secondary === 0, 'fast overdrive must keep only Core ring + Ambient embers (no Secondary)', peak);
        assert(!rc.secondaryKinds[1] && !rc.secondaryKinds[3] && !rc.secondaryKinds[5], 'fast overdrive emitted Secondary orbit/flame/sparks', rc.secondaryKinds);
        assert(!rc.kindCounts[10], 'fast overdrive must skip smoke particles (kind 10)', rc.kindCounts);
        assert(s.distortionCount === 0 && s.distortionDrawCalls === 0, 'fast overdrive must not emit distortion', s);
        assert(s.activeLights === 0, 'fast overdrive must not emit local lights', s);
        assert(peak.ambient > 0, 'fast overdrive Ambient embers missing', peak);
      }
      if (q !== 'fast' && target === 'fx.combat.hit') {
        assert(cs.activeLights > 0, `${q}/hit local light should be active at spawn`, cs);
        assert(cs.lights && cs.lights[0] && cs.lights[0].maxLife <= 0.09 + 1e-6 && cs.lights[0].life > 0.08, `${q}/hit local light envelope must start full at 0ms with <=90ms lifetime`, cs.lights);
      }
      if (target === 'fx.nitro.flame-plume') assert(peak.ambient > 0, `${q}/plume Ambient embers missing`, peak);
      if (target === 'fx.overdrive.rings') assert(peak.ambient > 0, `${q}/overdrive Ambient embers missing`, peak);
    }
  }

  mark('---- 2b0. Kinetic Neon Impact runtime');
  // ---- 2b0. Kinetic Neon Impact runtime: L0-L5 spawn counts, axis-mix buckets, exact analytic
  // drag displacement, instant light decay <=90ms and full recycle by 240/320/500ms ----
  const combatRuntime = await page.eval(`(async () => {
    const dbg = window.__game;
    dbg.setQuality('high');
    dbg.previewFreezeSim(true);
    const P = dbg.PARTS;
    const runOne = async (target) => {
      // Warm the target once so the first measured frame after spawn does not absorb
      // a cold stage-switch/shader stall (would skip the short L0/L1 and light windows).
      dbg.previewStage({ layer: 'fx', target, carrier: 'rider', background: false, muted: true });
      dbg.previewFreezeSim(true);
      dbg.previewResetEffect({ layer: 'fx', target });
      dbg.previewRiderFx('combat');
      await new Promise(r => requestAnimationFrame(r));
      dbg.previewStage({ layer: 'fx', target, carrier: 'rider', background: false, muted: true });
      dbg.previewFreezeSim(true);
      dbg.previewResetEffect({ layer: 'fx', target });
      const t0 = dbg.__fxStats().simTime;
      dbg.previewRiderFx('combat');
      const s0 = dbg.__fxStats();
      const kinds0 = {};
      const init = new Map();
      const streaks = [];
      const chipsInit = [];
      let l0Diameter = null;
      for (let i = 0; i < P.count; i++) {
        const k = P.kind[i] | 0;
        kinds0[k] = (kinds0[k] || 0) + 1;
        if (k === 22) l0Diameter = 2 * P.sx[i];
        if (k === 24) streaks.push({ x: P.jetX[i], y: P.jetY[i], z: P.jetZ[i] });
        if (k === 26) chipsInit.push({ vx: P.vx[i], vy: P.vy[i], vz: P.vz[i] });
        init.set(P.seed[i], { k, px: P.px[i], py: P.py[i], pz: P.pz[i], vx: P.vx[i], vy: P.vy[i], vz: P.vz[i], life0: P.life[i], drag: P.drag[i] });
      }
      // World force axis: hit dirX is passed in lat-space (+side towards victim), world +x runs
      // opposite to +lat, so kinetic specs emit along (-1, 0.25, 0.1) (attacker -> victim).
      const baseLen = Math.hypot(-1, 0.25, 0.1);
      const base = [-1 / baseLen, 0.25 / baseLen, 0.1 / baseLen];
      // R7b P2-2: micro-debris launches in a steep right/up-right cone (~67deg effective elevation,
      // world -X = screen right, +Y = up) instead of the flatter peak-wedge axis.
      const steepLen = Math.hypot(-0.423, 1.002, 0.08);
      const steep = [-0.423 / steepLen, 1.002 / steepLen, 0.08 / steepLen];
      let chipMaxConeDeg = 0, chipMinDot = 1, chipMinElevDeg = 90, chipMaxElevDeg = 0, chipMaxVx = -Infinity, chipMinVy = Infinity;
      for (const c of chipsInit) {
        const l = Math.hypot(c.vx, c.vy, c.vz) || 1;
        const dot = (c.vx * steep[0] + c.vy * steep[1] + c.vz * steep[2]) / l;
        chipMinDot = Math.min(chipMinDot, dot);
        chipMaxConeDeg = Math.max(chipMaxConeDeg, Math.acos(Math.min(1, Math.max(-1, dot))) * 180 / Math.PI);
        const el = Math.atan2(c.vy, Math.hypot(c.vx, c.vz)) * 180 / Math.PI;
        chipMinElevDeg = Math.min(chipMinElevDeg, el);
        chipMaxElevDeg = Math.max(chipMaxElevDeg, el);
        chipMaxVx = Math.max(chipMaxVx, c.vx);
        chipMinVy = Math.min(chipMinVy, c.vy);
      }
      const buckets = { main: 0, tangent: 0, reverse: 0 };
      for (const j of streaks) {
        const dot = j.x * base[0] + j.y * base[1] + j.z * base[2];
        if (dot >= Math.cos(30 * Math.PI / 180) - 1e-6) buckets.main++;
        else if (Math.abs(dot) <= 1e-4) buckets.tangent++;
        else if (dot <= -0.999) buckets.reverse++;
      }
      const samples = [{
        ageMs: 0, activeLights: s0.activeLights,
        fade: s0.lights && s0.lights[0] ? +s0.lights[0].fade.toFixed(4) : 0,
        life: s0.lights && s0.lights[0] ? +s0.lights[0].life.toFixed(4) : 0,
        maxLife: s0.lights && s0.lights[0] ? +s0.lights[0].maxLife.toFixed(4) : 0,
        age: s0.lights && s0.lights[0] ? +s0.lights[0].age.toFixed(4) : 0,
        core: s0.coreCount, sec: s0.secondaryCount, amb: s0.ambientCount, parts: s0.partsCount, kinds: Object.assign({}, kinds0),
      }];
      let dragSamples = 0, dragMaxErr = 0;
      const startWall = performance.now();
      while (true) {
        await new Promise(r => requestAnimationFrame(r));
        const st = dbg.__fxStats();
        const age = st.simTime - t0;
        const kinds = {};
        for (let i = 0; i < P.count; i++) {
          const k = P.kind[i] | 0; kinds[k] = (kinds[k] || 0) + 1;
          if (k === 24) {
            const z0 = init.get(P.seed[i]);
            if (z0 && z0.k === 24) {
              const elapsed = z0.life0 - P.life[i];
              if (elapsed > 0.012) {
                const mul = dbg.R.fxDragDisplacement(1, z0.drag > 1e-6 ? z0.drag : 6.5, elapsed);
                const ex = z0.vx * mul, ey = z0.vy * mul, ez = z0.vz * mul;
                const err = Math.hypot((P.px[i] - z0.px) - ex, (P.py[i] - z0.py) - ey, (P.pz[i] - z0.pz) - ez);
                if (err > dragMaxErr) dragMaxErr = err;
                dragSamples++;
              }
            }
          }
        }
        const l = st.lights && st.lights[0] ? st.lights[0] : null;
        samples.push({
          ageMs: +(age * 1000).toFixed(2), activeLights: st.activeLights,
          fade: l ? +l.fade.toFixed(4) : 0, life: l ? +l.life.toFixed(4) : 0, maxLife: l ? +l.maxLife.toFixed(4) : 0, age: l ? +l.age.toFixed(4) : 0,
          core: st.coreCount, sec: st.secondaryCount, amb: st.ambientCount, parts: st.partsCount, kinds,
        });
        if (age >= 0.52 || performance.now() - startWall > 7000) break;
      }
      dbg.previewResetEffect({ layer: 'fx', target });
      await new Promise(r => requestAnimationFrame(r));
      const postReset = dbg.__fxStats().partsCount;
      // R6 deterministic +200ms ember probe: synchronous fixed-step (12 x 1/60s = 200ms)
      // never depends on rAF cadence / slow software GL frame skips. 40 repeats per strike
      // verify exactly 3 readable L4 chips at +200ms; repeat 0 also records the +133ms
      // (L0-L2 gone) and +250ms (FX fully recycled) deterministic anchors.
      const det = { repeats: 40, passes: 0, fails: 0, anchor200: null, t120Kinds: null, t120AtMs: 133.33, t240Parts: null, t240AtMs: 250.0 };
      for (let rep = 0; rep < det.repeats; rep++) {
        dbg.previewResetEffect({ layer: 'fx', target });
        dbg.previewRiderFx('combat');
        for (let st = 0; st < 8; st++) dbg.__fxUpdateParticles(1 / 60);
        if (rep === 0) {
          const k120 = {};
          for (let i = 0; i < P.count; i++) { const k = P.kind[i] | 0; k120[k] = (k120[k] || 0) + 1; }
          det.t120Kinds = k120;
        }
        for (let st = 8; st < 12; st++) dbg.__fxUpdateParticles(1 / 60);
        const kinds = {};
        for (let i = 0; i < P.count; i++) { const k = P.kind[i] | 0; kinds[k] = (kinds[k] || 0) + 1; }
        if (kinds[26] === 3 && !kinds[22] && !kinds[23] && !kinds[24] && !kinds[25]) det.passes++;
        else det.fails++;
        if (rep === 0) {
          const st = dbg.__fxStats();
          det.anchor200 = { ageMs: 200.0, kinds, parts: st.partsCount, core: st.coreCount, sec: st.secondaryCount, amb: st.ambientCount, activeLights: st.activeLights, fallback: true };
          for (let st2 = 12; st2 < 15; st2++) dbg.__fxUpdateParticles(1 / 60);
          det.t240Parts = dbg.PARTS.count;
        }
      }
      // R7 early debris probe: fixed steps at +33/+50/+83ms, >=2 live L4 chips with visible
      // alpha (no debris gap after the peak scatters) and all chips on the force-axis side.
      dbg.previewResetEffect({ layer: 'fx', target });
      dbg.previewRiderFx('combat');
      const early = {};
      const snapEarly = (label) => {
        let n = 0, minA = 1;
        for (let i = 0; i < P.count; i++) {
          if ((P.kind[i] | 0) === 26) { n++; minA = Math.min(minA, P.a[i]); }
        }
        early[label] = { n, minA: +minA.toFixed(3) };
      };
      for (let st = 0; st < 2; st++) dbg.__fxUpdateParticles(1 / 60);
      snapEarly('t33');
      dbg.__fxUpdateParticles(1 / 60);
      snapEarly('t50');
      for (let st = 0; st < 2; st++) dbg.__fxUpdateParticles(1 / 60);
      snapEarly('t83');
      dbg.previewResetEffect({ layer: 'fx', target });
      return {
        target, kinds0, buckets, chipMaxConeDeg: +chipMaxConeDeg.toFixed(3), chipMinDot: +chipMinDot.toFixed(4), chipMinElevDeg: +chipMinElevDeg.toFixed(2), chipMaxElevDeg: +chipMaxElevDeg.toFixed(2), chipMaxVx: +chipMaxVx.toFixed(4), chipMinVy: +chipMinVy.toFixed(4), early, l0Diameter, dragSamples, dragMaxErr, samples, postReset, deterministic: det,
        s0: { core: s0.coreCount, secondary: s0.secondaryCount, ambient: s0.ambientCount, parts: s0.partsCount, activeLights: s0.activeLights, light: s0.lights && s0.lights[0] ? { fade: s0.lights[0].fade, life: s0.lights[0].life, maxLife: s0.lights[0].maxLife, age: s0.lights[0].age, env: s0.lights[0].env } : null },
      };
    };
    const light = await runOne('fx.combat.hit');
    const heavy = await runOne('fx.combat.heavy');
    return { light, heavy };
  })()`);
  evidence.combatRuntime = combatRuntime;
  {
    const expect = {
      light: { keys: ['light'], kinds: { 22: 1, 23: 2, 24: 9, 25: 5, 26: 4 }, core: 1, sec: 16, amb: 4, total: 21 },
      heavy: { keys: ['heavy'], kinds: { 22: 1, 23: 3, 24: 9, 25: 6, 26: 5 }, core: 1, sec: 18, amb: 5, total: 24 },
    };
    for (const which of ['light', 'heavy']) {
      const cr = combatRuntime[which], ex = expect[which];
      assert(cr && cr.target === (which === 'light' ? 'fx.combat.hit' : 'fx.combat.heavy'), `${which} runtime missing`, cr);
      assert(cr.s0.core === ex.core && cr.s0.secondary === ex.sec && cr.s0.ambient === ex.amb && cr.s0.parts === ex.total, `${which} spawn layer counts wrong`, cr.s0);
      for (const k of [22, 23, 24, 25, 26]) assert(cr.kinds0[k] === ex.kinds[k], `${which} kind ${k} count expected ${ex.kinds[k]}, got ${cr.kinds0[k]}`, cr.kinds0);
      assert(Object.keys(cr.kinds0).every(k => +k >= 22 && +k <= 26), `${which} spawned banned/legacy kinds`, cr.kinds0);
      assert(cr.l0Diameter >= 0.25 * 0.48 - 1e-6 && cr.l0Diameter <= 0.45 * 0.48 + 1e-6, `${which} runtime L0 diameter out of 0.25-0.45 helmet dia`, cr.l0Diameter);
      assert(cr.buckets.main === 7 && cr.buckets.tangent === 2 && cr.buckets.reverse === 0, `${which} streak axis buckets expected 7/2/0`, cr.buckets);
      assert(cr.chipMaxConeDeg <= 22 && cr.chipMinDot >= 0.90, `${which} R7 L4 chips must stay in the steep right/up-right 60-80deg (+/-15deg) cone`, { maxDeg: cr.chipMaxConeDeg, minDot: cr.chipMinDot });
      assert(cr.chipMinElevDeg >= 44 && cr.chipMaxElevDeg <= 85 && cr.chipMaxVx < 0 && cr.chipMinVy > 0, `${which} R7b L4 chips must launch right/up-right (world -X/+Y, 44-85deg elevation)`, { minEl: cr.chipMinElevDeg, maxEl: cr.chipMaxElevDeg, maxVx: cr.chipMaxVx, minVy: cr.chipMinVy });
      assert(cr.early && ['t33', 't50', 't83'].every(k => cr.early[k].n >= 2 && cr.early[k].minA >= 0.25), `${which} R7 early debris (+33/+50/+83ms) needs >=2 visible L4 chips with alpha >=0.25`, cr.early);
      assert(cr.dragSamples > 0 && cr.dragMaxErr < 5e-3, `${which} analytic drag displacement diverged from v0*(1-exp(-drag*t))/drag`, { dragSamples: cr.dragSamples, dragMaxErr: cr.dragMaxErr });
      assert(cr.samples.some(s => s.kinds[22] === 1 && s.kinds[23] === ex.kinds[23]), `${which} L0/L1 not visible during early window`);
      const t120 = cr.samples.filter(s => s.ageMs >= 125);
      assert(t120.length > 0 && t120.every(s => !s.kinds[22] && !s.kinds[23] && !s.kinds[24]), `${which} L0-L2 residue after ~120ms`, t120.slice(0, 3));
      const t200 = cr.samples.filter(s => s.ageMs >= 185);
      assert(t200.length > 0 && t200.every(s => !s.kinds[22] && !s.kinds[23] && !s.kinds[24] && !s.kinds[25]), `${which} L0-L3 residue after ~185ms`, t200.slice(0, 3));
      // R6: deterministic fixed-step ember probe (no rAF frame-skip dependency); repeats >=30.
      const det = cr.deterministic;
      assert(det && det.repeats >= 30 && det.passes === det.repeats && det.fails === 0, `${which} R6 deterministic +200ms ember probe must pass all >=30 repeats`, det && { repeats: det.repeats, passes: det.passes, fails: det.fails, anchor: det.anchor200 });
      assert(det.anchor200 && det.anchor200.kinds[26] === 3 && !det.anchor200.kinds[22] && !det.anchor200.kinds[23] && !det.anchor200.kinds[24] && !det.anchor200.kinds[25], `${which} R6 deterministic +200ms anchor must leave exactly 3 L4 chips`, det.anchor200);
      assert(det.t120Kinds && !det.t120Kinds[22] && !det.t120Kinds[23] && !det.t120Kinds[24], `${which} R6 deterministic +133ms L0-L2 already gone`, det.t120Kinds);
      assert(det.t240Parts === 0, `${which} R6 deterministic +250ms FX must be fully recycled`, det.t240Parts);
      // R6: widen the rAF window to [190,214]ms and fall back to the deterministic exact-200ms
      // sample if a slow software-GL frame skipped the window; the >=3 / ===3 assertions stay.
      let anc200 = cr.samples.filter(s => s.ageMs >= 190 && s.ageMs <= 214);
      if (anc200.length === 0) anc200 = [det.anchor200];
      assert(anc200.length > 0 && anc200.every(s => s.kinds[26] >= 3), `${which} R4 +200ms ember anchor needs >=3 readable L4 chips`, anc200.slice(0, 3));
      assert(anc200.every(s => s.kinds[26] === 3), `${which} R5 +200ms ember anchor must leave exactly 3 readable L4 chips (1-3 budget)`, anc200.slice(0, 3));
      const t240 = cr.samples.filter(s => s.ageMs >= 240);
      assert(t240.length > 0 && t240.every(s => s.parts === 0 && s.core === 0 && s.sec === 0 && s.amb === 0), `${which} particles not fully gone by 240ms`, t240.slice(0, 3));
      const t500 = cr.samples.filter(s => s.ageMs >= 320);
      assert(t500.length > 0 && t500.every(s => s.parts === 0), `${which} residue at 320-500ms`, t500.slice(0, 3));
      assert(cr.postReset === 0, `${which} particles not recycled after previewReset`, cr.postReset);
      assert(cr.s0.activeLights > 0 && cr.s0.light && cr.s0.light.env === 1 && cr.s0.light.fade > 0.99 && cr.s0.light.life === cr.s0.light.maxLife && cr.s0.light.maxLife <= 0.09 + 1e-6, `${which} light must start full peak with <=90ms envelope`, cr.s0);
      const maxLights = Math.max(...cr.samples.map(s => s.activeLights));
      assert(maxLights === 1, `${which} single hit must light exactly one light (peak ${maxLights})`, cr.samples.filter(s => s.activeLights > 1).slice(0, 3));
      const lit = cr.samples.filter(s => s.activeLights > 0).map(s => s.fade);
      assert(lit.length >= 2, `${which} light never sampled decay`, cr.samples.slice(0, 6));
      for (let i = 1; i < lit.length; i++) assert(lit[i] <= lit[i - 1] + 1e-4, `${which} light fade must monotonically decay`, lit);
      const maxLifeMs = cr.s0.light.maxLife * 1000;
      const gone = cr.samples.find(s => s.ageMs >= maxLifeMs);
      assert(gone && gone.activeLights === 0 && gone.fade === 0 && gone.life === 0, `${which} light must reach zero within <=90ms`, { maxLifeMs, gone });
    }
  }

  mark('---- 2a. Storm Sigil: free 7th boost ');
  // ---- 2a. Storm Sigil: free 7th boost preset — persistent ground sigil(14) + backward ARC(13) jets ----
  const storm = await page.eval(`(async () => {
    const dbg = window.__game;
    const preset = dbg.COSMETICS && dbg.COSMETICS.boost_storm_sigil;
    if (!preset) return null;
    const desc = preset.fx.layers.map(l => ({ role: l.role, kind: l.kind, rate: l.rate || 0, alpha: l.alpha, mode: l.mode, minTier: l.minTier || 0, ramp: l.ramp, spread: l.spread || 0, flow: l.flow || 0, follow: l.follow || 0 }));
    const groundSigil = preset.fx.groundSigil || 0;
    const roadGlow = preset.fx.roadGlow || 0;
    const free = !preset.achId && preset.rarity !== 'default';
    const equipped = dbg.equipCosmetic('fxBoost', 'boost_storm_sigil');
    const run = async (q, waitMs) => {
      dbg.setQuality(q);
      dbg.previewStage({ layer: 'fx', target: 'fx.nitro.flame-plume', carrier: 'rider', background: false, muted: true });
      dbg.previewFreezeSim(true);
      dbg.previewResetEffect({ layer: 'fx', target: 'fx.nitro.flame-plume' });
      dbg.previewRiderFx('boost');
      let sawWarm = false;
      const t0 = performance.now();
      while (performance.now() - t0 < waitMs) {
        await new Promise(r => requestAnimationFrame(r));
        // Re-arm the preview boost timer if a heavy shader/pipeline stall elapsed more than
        // its 1.6s window, so the persistent road glow cannot expire mid-sampling.
        if (dbg.G && dbg.G.player && dbg.G.player._previewBoostT < 0.25) dbg.previewRiderFx('boost');
        if (!sawWarm) for (let i = 0; i < dbg.PARTS.count; i++) if ((dbg.PARTS.kind[i] | 0) === 0) { sawWarm = true; break; }
      }
      const kindCounts = {};
      let anchored = 0;
      for (let i = 0; i < dbg.PARTS.count; i++) {
        const k = dbg.PARTS.kind[i] | 0; kindCounts[k] = (kindCounts[k] || 0) + 1;
        if ((dbg.PARTS.anch[i] | 0) > 0) anchored++;
      }
      const anchoredCore = (kindCounts[0] || 0) + (kindCounts[15] || 0);
      const s = dbg.__fxStats();
      const gs = dbg.__fxGroundSigils().filter(g => g.on && g.alpha > 0.5).map(g => ({ owner: g.owner, mode: g.mode | 0, sx: +g.sx.toFixed(2), sy: +g.sy.toFixed(2), alpha: +g.alpha.toFixed(2), y: +g.y.toFixed(2), rot: +g.rot.toFixed(3) }));
      // Deterministic follow check: shift the live exhaust anchor +1.5m in X and tick the
      // particle update with dt=0; anchored Core particles must move +1.5m, world sparks stay put.
      let anchorShift = null;
      const A = dbg.__fxAnchors && dbg.__fxAnchors();
      const setA = dbg.__fxSetExhaustAnchor, upd = dbg.__fxUpdateParticles;
      if (q === 'high' && A && setA && upd) {
        const P = dbg.PARTS;
        const pre = []; let id = 0;
        for (let i = 0; i < P.count; i++) {
          const a = P.anch[i] | 0;
          if (a > 0 && !id) id = a;
          pre.push({ i, a, k: P.kind[i] | 0, x: P.px[i] });
        }
        if (id) {
          setA(id, A.cx[id] + 1.5, A.cy[id], A.cz[id], A.dirX[id], A.dirY[id], A.dirZ[id]);
          upd(0);
          let movedMin = 1e9, movedMax = -1e9, movedCount = 0, worldMaxDev = 0, worldCount = 0;
          for (const r of pre) {
            if (r.i >= P.count) continue;
            const d = P.px[r.i] - r.x;
            if (r.a === id) { movedCount++; if (d < movedMin) movedMin = d; if (d > movedMax) movedMax = d; }
            else if (r.a === 0) { worldCount++; const ad = Math.abs(d); if (ad > worldMaxDev) worldMaxDev = ad; }
          }
          anchorShift = { id, movedMin, movedMax, movedCount, worldMaxDev, worldCount };
        }
      }
      return { kindCounts, sawWarm, anchored, anchoredCore, anchorShift, stats: s, groundSigils: gs, glErrors: (() => { const gl = dbg.R.gl, e = []; let x; while ((x = gl.getError()) !== gl.NO_ERROR) e.push(x); return e; })() };
    };
    const high = await run('high', 620);
    const fast = await run('fast', 620);
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.nitro.flame-plume' });
    const afterReset = dbg.__fxGroundSigils().filter(g => g.on || g.alpha > 0.001).length;
    // Lean roll rig: both exhaust mouths and jet directions must follow the bike's rolled basis.
    // Project directions into camera right/up at each mouth and compare jet rotation with the
    // projected side-axis rotation induced by lean (positive lean rotates both equally).
    const leanRig = { sym: [], cam: [] };
    const cam = dbg.CAM;
    if (cam && cam.right && cam.up && cam.forward && cam.pos && dbg.__fxExhaustRig) {
      const projDir = (m, d) => {
        const rx = m[0] - cam.pos[0], ry = m[1] - cam.pos[1], rz = m[2] - cam.pos[2];
        const depth = Math.max(0.05, rx * cam.forward[0] + ry * cam.forward[1] + rz * cam.forward[2]);
        const pdx = (d[0] * cam.right[0] + d[1] * cam.right[1] + d[2] * cam.right[2]) - ((rx * cam.right[0] + ry * cam.right[1] + rz * cam.right[2]) / depth) * (d[0] * cam.forward[0] + d[1] * cam.forward[1] + d[2] * cam.forward[2]);
        const pdy = (d[0] * cam.up[0] + d[1] * cam.up[1] + d[2] * cam.up[2]) - ((rx * cam.up[0] + ry * cam.up[1] + rz * cam.up[2]) / depth) * (d[0] * cam.forward[0] + d[1] * cam.forward[1] + d[2] * cam.forward[2]);
        const pl = Math.hypot(pdx, pdy) || 1;
        return [+(pdx / pl).toFixed(4), +(pdy / pl).toFixed(4)];
      };
      const z = dbg.G.player ? dbg.G.player.z : 60;
      for (const sym of [true, false]) {
        for (const lean of [0, -0.3, 0.3, -0.5, 0.5]) {
          const rig = dbg.__fxExhaustRig({ z, lat: 0, yOff: 0, speed: 40, lean }, 0, sym);
          const mid = [(rig.ml[0] + rig.mr[0]) * 0.5, (rig.ml[1] + rig.mr[1]) * 0.5, (rig.ml[2] + rig.mr[2]) * 0.5];
          leanRig[sym ? 'sym' : 'cam'].push({
            lean,
            sl: projDir(rig.ml, rig.dl), sr: projDir(rig.mr, rig.dr),
            side: projDir(mid, [rig.mr[0] - rig.ml[0], rig.mr[1] - rig.ml[1], rig.mr[2] - rig.ml[2]]),
            mly: +rig.ml[1].toFixed(4), mry: +rig.mr[1].toFixed(4),
          });
        }
      }
    }
    return { free, equipped, style: preset.fx.style, groundSigil, roadGlow, desc, high, fast, afterReset, leanRig };
  })()`);
  evidence.stormSigil = storm;
  assert(storm && storm.style === 'stormSigil', 'storm sigil preset missing', storm);
  assert(storm.free && storm.equipped, 'storm sigil must be free (achId=null) and equippable initially', { free: storm.free, equipped: storm.equipped });
  assert(storm.desc.length === 6, 'storm sigil should declare 6 lean needle layers', storm.desc.length);
  assert(storm.groundSigil === 0, 'storm sigil must not spawn the ground rune sigil', storm.groundSigil);
  assert(storm.roadGlow === 1, 'storm sigil must enable the soft wet-road reflection glow', storm.roadGlow);
  assert(!storm.desc.some(l => l.kind === 12), 'storm sigil must not spawn orbiting billboard SIGIL layers', storm.desc);
  assert(!storm.desc.some(l => l.kind === 13), 'storm sigil must stay lean needle jets without zigzag ARC layers', storm.desc);
  assert(!storm.desc.some(l => l.kind === 10), 'storm sigil must not emit smoke blur layers', storm.desc);
  const coreStream = storm.desc.filter(l => l.kind === 15 && l.role === 0);
  const needleSec = storm.desc.filter(l => l.kind === 1 && l.role === 1);
  assert(coreStream.length === 2, 'storm sigil must declare two Core STREAM needle layers', coreStream.length);
  const coreLayers = storm.desc.filter(l => l.role === 0);
  assert(coreLayers.length === 3 && coreLayers.every(l => l.follow === 1), 'storm sigil Core plasma layers must follow the live exhaust anchor', coreLayers);
  assert(needleSec.length === 2 && needleSec.every(l => l.rate >= 18), 'storm sigil must emit inner/outer Secondary needle-spark layers', needleSec);
  assert(needleSec.every(l => l.follow === 0), 'storm sigil outer needle sparks stay world-space trailing streaks', needleSec);
  assert(needleSec.every(l => l.flow >= 0.2) && coreStream.every(l => l.flow > 1), 'storm sigil stream/needle layers must flow backward', storm.desc);
  assert(!storm.desc.some(l => l.kind === 9), 'storm sigil must not include upward sky BOLT strikes', storm.desc);
  // The final visual pass raised the razor-thin spark/core peaks so the foil needles stay legible
  // against bright rain (approved by independent visual review); pilot descriptors keep `limits`.
  const stormLimits = { 0: 2.6 + 1e-6, 1: 2.6 + 1e-6, 2: 1.1 + 1e-6 };
  for (const l of storm.desc) {
    for (const c of l.ramp) assert(Math.max(c[0], c[1], c[2]) <= stormLimits[l.role], 'storm sigil ramp exceeds approved visual ceiling', { role: l.role, c });
    if (l.kind === 10) assert(l.alpha <= 0.28 + 1e-9, 'storm sigil puff alpha limit', l);
    if (l.mode === 1) assert(l.role === 2 && l.minTier === 1, 'storm sigil premult ambient smoke constraints', l);
  }
  assert(storm.high.kindCounts[15] > 0, 'high storm sigil must emit STREAM needle particles', storm.high.kindCounts);
  assert(storm.high.anchoredCore > 0 && storm.high.anchored === storm.high.anchoredCore, 'high storm sigil Core particles must be anchored while sparks stay world-space', { anchored: storm.high.anchored, anchoredCore: storm.high.anchoredCore });
  assert(storm.fast.anchoredCore > 0, 'fast storm sigil Core particles must stay anchored to exhausts', storm.fast.anchored);
  assert(storm.high.anchorShift && storm.high.anchorShift.movedCount > 0 && storm.high.anchorShift.movedMin > 1.49 && storm.high.anchorShift.movedMax < 1.51, 'anchored Core particles must follow live exhaust delta (+1.5m)', storm.high.anchorShift);
  assert(storm.high.anchorShift.worldCount > 0 && storm.high.anchorShift.worldMaxDev < 1e-4, 'world-space sparks must not follow the exhaust anchor delta', storm.high.anchorShift);
  assert(storm.high.sawWarm && storm.high.kindCounts[0] > 0, 'high storm sigil must emit the nozzle ignition glow', storm.high.kindCounts);
  assert(storm.high.kindCounts[13] === undefined, 'high storm sigil must not emit zigzag ARC particles', storm.high.kindCounts);
  assert(storm.high.groundSigils.length === 1 && storm.high.groundSigils[0].mode === 1, 'high storm sigil must hold one soft road-reflection glow', storm.high.groundSigils);
  assert(storm.high.groundSigils[0].sy > storm.high.groundSigils[0].sx, 'road reflection must be longitudinally stretched', storm.high.groundSigils[0]);
  assert(!storm.high.groundSigils.some(g => g.mode === 0), 'storm sigil must not spawn a rune ring', storm.high.groundSigils);
  assert(storm.high.stats.particleDrawCalls === 1 && storm.high.glErrors.length === 0, 'high storm sigil draw/gl check', storm.high.stats);
  assert(storm.fast.kindCounts[15] > 0, 'fast storm sigil still renders STREAM needle jets', storm.fast.kindCounts);
  assert(storm.fast.groundSigils.length === 1 && storm.fast.groundSigils[0].mode === 1, 'fast storm sigil keeps the road reflection glowing', storm.fast.groundSigils);
  assert(storm.fast.stats.fxTier === 0 && storm.fast.stats.particleDrawCalls === 1 && storm.fast.glErrors.length === 0, 'fast storm sigil tier/draw/gl check', storm.fast.stats);
  assert(storm.fast.sawWarm, 'fast storm sigil keeps the nozzle ignition glow', storm.fast.kindCounts);
  assert(storm.afterReset === 0, 'previewResetEffect must clear road reflection / ground sigil slots', storm.afterReset);
  // Lean roll follow: jet screen directions must rotate by the same signed roll as the bike's
  // side axis (mouth-to-mouth vector) for both rear-symmetric and free-camera modes, left/right
  // impulses stay symmetric, and straight-ahead keeps the ±0.07 narrow-V baseline.
  for (const mode of ['sym', 'cam']) {
    const rows = storm.leanRig && storm.leanRig[mode];
    assert(rows && rows.length === 5, `lean rig probe missing (${mode})`, rows);
    const base = rows.find(r => r.lean === 0);
    assert(base && base.sl[1] < -0.2 && base.sr[1] < -0.2 && Math.abs(base.sl[0]) > 0.04 && Math.abs(base.sr[0]) > 0.04, `straight jets must point downward with lateral spread (${mode})`, base);
    if (mode === 'sym') assert(Math.abs(base.sl[0] + base.sr[0]) < 0.03 && base.sl[1] < -0.9 && base.sr[1] < -0.9 && Math.abs(base.sl[0]) < 0.1, 'straight rear jets keep symmetric narrow ±0.07 V', base);
    const ang = (a, b) => Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
    for (const r of rows) {
      if (r.lean === 0) continue;
      const rotSide = ang(base.side, r.side);
      const rotL = ang(base.sl, r.sl), rotR = ang(base.sr, r.sr);
      assert(Math.abs(rotSide - r.lean) < 0.25 && rotSide * r.lean > 0.04, `lean must roll the exhaust side axis (${mode} ${r.lean})`, { rotSide, lean: r.lean });
      const rollTol = mode === 'sym' ? 0.08 : 0.18;
      assert(Math.abs(rotL - rotSide) < rollTol && Math.abs(rotR - rotSide) < rollTol && Math.abs(rotL - rotR) < 0.01, `both jet directions must follow bike roll without sign inversion (${mode} ${r.lean})`, { rotSide, rotL, rotR, r });
      assert(rotL * r.lean > 0.04 && rotR * r.lean > 0.04, `jet roll sign must match bike lean (${mode} ${r.lean})`, { rotL, rotR });
    }
    // Left vs right exhaust mouths tilt in opposite world-Y directions (one high, one low).
    const hi = rows.find(r => r.lean === 0.5), lo = rows.find(r => r.lean === -0.5);
    assert((hi.mly - hi.mry) * (lo.mly - lo.mry) < 0, `lean must swap which exhaust sits lower (${mode})`, { hi, lo });
  }
  mark('---- 2a1. All nitro / AI exhaust pres');
  // ---- 2a1. All nitro / AI exhaust presets: flame-body layers anchor to the live exhausts ----
  // The previous fix only anchored boost_storm_sigil; other presets kept emitting wide STREAM
  // cones in world space, leaving parallel flame ghosts beside the bike while strafing.
  const boostFollow = await page.eval(`(async () => {
    const dbg = window.__game;
    const ids = ['boost_default','boost_dragon_fire','boost_void_lightning','boost_storm_sigil','boost_jade_mist','boost_prism_nova','boost_hellfire'];
    const summarize = (layers) => layers.map((l, i) => ({ i, role: l.role, kind: l.kind, rate: l.rate || 0, follow: l.follow || 0 }));
    const presets = {};
    for (const id of ids) {
      const cos = dbg.COSMETICS && dbg.COSMETICS[id];
      presets[id] = cos && cos.fx ? summarize(cos.fx.layers) : null;
    }
    const specs = {};
    for (const id of ['fx.nitro.flame-plume', 'fx.ai.exhaust-glow']) {
      const sp = dbg.__fxSpecs && dbg.__fxSpecs[id];
      specs[id] = sp ? summarize(sp.layers) : null;
    }
    dbg.setQuality('high');
    dbg.equipCosmetic('fxBoost', 'boost_default');
    dbg.previewStage({ layer: 'fx', target: 'fx.nitro.flame-plume', carrier: 'rider', background: false, muted: true });
    dbg.previewFreezeSim(true);
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.nitro.flame-plume' });
    dbg.previewRiderFx('boost');
    // Sample anchored body kinds across the preview window: the nozzle glow ROUND layer has a
    // 0.06-0.09s lifetime, so a single snapshot can legitimately fall between emissions.
    const seenAnch = { 0: 0, 1: 0, 15: 0 };
    for (let n = 0; n < 36; n++) {
      await new Promise(r => requestAnimationFrame(r));
      const Ps = dbg.PARTS;
      for (let i = 0; i < Ps.count; i++) {
        if ((Ps.anch[i] | 0) <= 0) continue;
        const k = Ps.kind[i] | 0;
        if (k in seenAnch) seenAnch[k]++;
      }
    }
    const P = dbg.PARTS, A = dbg.__fxAnchors();
    let id = 0; const pre = [];
    for (let i = 0; i < P.count; i++) {
      const a = P.anch[i] | 0;
      if (a > 0 && !id) id = a;
      pre.push({ i, a, k: P.kind[i] | 0, x: P.px[i] });
    }
    const runtime = { anchored: 0, anchoredKind15: 0, anchoredKind1: 0, anchoredKind0: 0, worldKind1: 0, worldKind10: 0, other: 0, shift: null, seenAnch };
    for (const r of pre) {
      if (r.a > 0) {
        runtime.anchored++;
        if (r.k === 15) runtime.anchoredKind15++;
        else if (r.k === 1) runtime.anchoredKind1++;
        else if (r.k === 0) runtime.anchoredKind0++;
      } else if (r.k === 1) runtime.worldKind1++;
      else if (r.k === 10) runtime.worldKind10++;
      else runtime.other++;
    }
    if (id) {
      dbg.__fxSetExhaustAnchor(id, A.cx[id] + 1.6, A.cy[id], A.cz[id], A.dirX[id], A.dirY[id], A.dirZ[id]);
      dbg.__fxUpdateParticles(0);
      let movedMin = 1e9, movedMax = -1e9, movedCount = 0, worldMaxDev = 0, worldCount = 0;
      for (const r of pre) {
        if (r.i >= P.count) continue;
        const d = P.px[r.i] - r.x;
        if (r.a === id) { movedCount++; if (d < movedMin) movedMin = d; if (d > movedMax) movedMax = d; }
        else if (r.a === 0) { worldCount++; if (Math.abs(d) > worldMaxDev) worldMaxDev = Math.abs(d); }
      }
      const anchoredAfter = [];
      for (const r of pre) if (r.a === id && r.i < P.count) anchoredAfter.push({ i: r.i, x: P.px[r.i] });
      dbg.__fxUpdateParticles(0);
      let staleMaxDev = 0;
      for (const a of anchoredAfter) {
        const d = Math.abs(P.px[a.i] - a.x);
        if (d > staleMaxDev) staleMaxDev = d;
      }
      runtime.shift = { movedMin, movedMax, movedCount, worldMaxDev, worldCount, staleMaxDev };
    }
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.nitro.flame-plume' });
    dbg.equipCosmetic('fxBoost', 'boost_default');
    return { presets, specs, runtime };
  })()`);
  evidence.boostFollow = boostFollow;
  const boostIds = ['boost_default','boost_dragon_fire','boost_void_lightning','boost_storm_sigil','boost_jade_mist','boost_prism_nova','boost_hellfire'];
  for (const id of boostIds) {
    const layers = boostFollow.presets[id];
    assert(layers && layers.length >= 6, `${id} fx layers missing`, layers);
    const core = layers.filter(l => l.role === 0);
    assert(core.length >= 3 && core.every(l => l.follow === 1), `${id} Core flame layers must ride the live exhaust anchor`, layers);
    const sheath = layers.filter(l => l.role === 1 && l.kind === 15);
    assert(sheath.every(l => l.follow === 1) && (id === 'boost_storm_sigil' || sheath.length >= 1), `${id} secondary STREAM outer sheath must ride the live exhaust anchor`, layers);
    const secNeedles = layers.filter(l => l.role === 1 && l.kind === 1);
    assert(secNeedles.length >= 1 && secNeedles.every(l => l.follow === 0), `${id} thin needle sparks stay world-space trailing streaks`, layers);
    const amb = layers.filter(l => l.role === 2);
    assert(amb.length >= 1 && amb.every(l => l.follow === 0), `${id} ambient embers/smoke stay world-space`, layers);
  }
  for (const id of ['fx.nitro.flame-plume', 'fx.ai.exhaust-glow']) {
    const layers = boostFollow.specs[id];
    assert(layers && layers.length >= 6, `${id} descriptor layers missing`, layers);
    const core = layers.filter(l => l.role === 0);
    assert(core.length >= 5 && core.every(l => l.follow === 1), `${id} Core flame layers must ride the live exhaust anchor`, layers);
    const sheath = layers.filter(l => l.role === 1 && l.kind === 15);
    assert(sheath.length === 1 && sheath.every(l => l.follow === 1), `${id} secondary STREAM outer sheath must ride the live exhaust anchor`, layers);
    const secNeedles = layers.filter(l => l.role === 1 && l.kind === 1);
    assert(secNeedles.length >= 2 && secNeedles.every(l => l.follow === 0), `${id} thin needle sparks stay world-space trailing streaks`, layers);
    const amb = layers.filter(l => l.role === 2);
    assert(amb.length >= 1 && amb.every(l => l.follow === 0), `${id} ambient embers/smoke stay world-space`, layers);
  }
  const bf = boostFollow.runtime;
  bf.anchoredKind0 = Math.max(bf.anchoredKind0, bf.seenAnch ? bf.seenAnch[0] : 0);
  bf.anchoredKind1 = Math.max(bf.anchoredKind1, bf.seenAnch ? bf.seenAnch[1] : 0);
  bf.anchoredKind15 = Math.max(bf.anchoredKind15, bf.seenAnch ? bf.seenAnch[15] : 0);
  assert(bf.anchoredKind15 > 0 && bf.anchoredKind1 > 0 && bf.anchoredKind0 > 0, 'default boost plume must anchor STREAM/streak/nozzle body particles', bf);
  assert(bf.other === 0, 'every non-spark/non-smoke boost plume particle must be anchored to an exhaust', bf);
  assert(bf.worldKind1 > 0, 'boost plume must keep world-space needle sparks trailing', bf);
  assert(bf.shift && bf.shift.movedCount > 0 && bf.shift.movedMin > 1.59 && bf.shift.movedMax < 1.61, 'anchored boost body particles must follow live exhaust lateral delta (+1.6m)', bf.shift);
  assert(bf.shift.worldCount > 0 && bf.shift.worldMaxDev < 1e-4, 'world-space boost sparks must not follow the exhaust anchor delta', bf.shift);
  assert(bf.shift.staleMaxDev < 1e-4, 'stale exhaust anchor must not keep shifting residual particles', bf.shift);

  // ---- 2a1. Astral Thunder Circle: free 8th boost preset — carrier-locked magic circle(16) + anchored ribbons(17) ----
  const astral = await page.eval(`(async () => {
    const dbg = window.__game;
    const preset = dbg.COSMETICS && dbg.COSMETICS.boost_astral_circle;
    if (!preset) return null;
    const desc = preset.fx.layers.map(l => ({ role: l.role, kind: l.kind, rate: l.rate || 0, sizeY: l.sizeY || [0, 0], alpha: l.alpha, spread: l.spread !== undefined ? l.spread : null, minTier: l.minTier || 0 }));
    const free = !preset.achId && preset.rarity !== 'default';
    const equipped = dbg.equipCosmetic('fxBoost', 'boost_astral_circle');
    const snap = () => {
      const kinds = {};
      for (let i = 0; i < dbg.PARTS.count; i++) { const k = dbg.PARTS.kind[i] | 0; kinds[k] = (kinds[k] || 0) + 1; }
      const sigils = dbg.__fxArcaneSigils().filter(s => s.owner > 0 && s.on === 1).map(s => ({ owner: s.owner, on: s.on, alpha: +s.alpha.toFixed(3), open: +s.open.toFixed(3), time: +s.time.toFixed(3), size: s.size }));
      return { kinds, sigils, parts: dbg.PARTS.count, drawn: dbg.PARTS.drawCount, stats: dbg.__fxStats(), glErrors: (() => { const gl = dbg.R.gl, e = []; let x; while ((x = gl.getError()) !== gl.NO_ERROR) e.push(x); return e; })() };
    };
    const run = async (q, waitMs) => {
      dbg.setQuality(q);
      dbg.equipCosmetic('fxBoost', 'boost_astral_circle');
      dbg.previewStage({ layer: 'cosmetic', target: 'cos.boost.boost_astral_circle', carrier: 'rider', background: false, muted: true });
      dbg.previewFreezeSim(true);
      dbg.previewResetEffect({ layer: 'cosmetic', target: 'cos.boost.boost_astral_circle' });
      dbg.previewRiderFx('boost');
      await new Promise(r => setTimeout(r, waitMs));
      return snap();
    };
    const high = await run('high', 620);
    const fast = await run('fast', 620);
    // Release in normal title preview (not frozen stage) so the boost timer expires and the sigil fades.
    dbg.previewStage(null);
    dbg.previewResetEffect({ layer: 'cosmetic', target: 'cos.boost.boost_astral_circle' });
    dbg.equipCosmetic('fxBoost', 'boost_astral_circle');
    dbg.previewRiderFx('boost');
    await new Promise(r => setTimeout(r, 520));
    const live = snap();
    dbg.G.player._previewBoostT = 0.02;
    await new Promise(r => setTimeout(r, 720));
    const released = snap();
    dbg.previewResetEffect({ layer: 'cosmetic', target: 'cos.boost.boost_astral_circle' });
    const afterReset = dbg.__fxArcaneSigils().filter(s => s.owner > 0 || s.alpha > 0.001).length;
    return { free, equipped, style: preset.fx.style, desc, rays: dbg.__fxArcaneRays(), high, fast, live, released, afterReset };
  })()`);
  evidence.astralCircle = astral;
  assert(astral && astral.style === 'astralCircle', 'astral circle preset missing', astral);
  assert(astral.free && astral.equipped, 'astral circle must be free (achId=null) and equippable initially', { free: astral.free, equipped: astral.equipped });
  assert(astral.desc.length === 11, 'astral circle should declare 11 layers', astral.desc.length);
  assert(!astral.desc.some(l => l.kind === 16 || l.kind === 17), 'astral circle must not spawn overlay shapes as regular particles', astral.desc);
  for (const l of astral.desc.filter(l => l.kind === 1)) {
    assert(Math.max(l.sizeY[0], l.sizeY[1]) <= 0.30, 'astral circle sparks must stay short (no long white streaks)', l);
  }
  for (const l of astral.desc) {
    if (l.spread !== null) assert(l.spread <= 0.56, 'astral layers must stay in a tight rear cone', l);
  }
  assert(Array.isArray(astral.rays) && astral.rays.length === 24, 'astral circle must expose 6 anchored ribbons (24 floats)', astral.rays);
  const rayAngles = [];
  for (let i = 0; i < astral.rays.length; i += 4) {
    const ang = astral.rays[i];
    rayAngles.push(ang);
    assert(Math.abs(ang - 4.712389) <= 0.88, 'astral ribbons must fan downward in a rear cone (220°–320°)', { index: i / 4, ang });
  }
  assert(Math.max(...rayAngles) - Math.min(...rayAngles) >= 1.4, 'astral ribbons must span a readable cone', rayAngles);
  assert(astral.high.sigils.length === 1 && astral.high.sigils[0].alpha > 0.5 && astral.high.sigils[0].open > 0.9, 'high astral circle must attach one fully opened sigil on the rider', astral.high.sigils);
  assert(astral.high.sigils[0].size >= 0.75 && astral.high.sigils[0].size <= 0.95, 'astral circle must use compact exhaust-sized overlay', astral.high.sigils[0].size);
  assert(astral.high.stats.arcaneSigils === 1 && astral.high.stats.particleDrawCalls === 1 && astral.high.glErrors.length === 0, 'high astral circle draw/gl check', astral.high.stats);
  assert(astral.high.drawn >= astral.high.parts + 7, 'astral circle must append 1 circle + 6 ribbons into the particle draw', { parts: astral.high.parts, drawn: astral.high.drawn });
  assert(astral.fast.sigils.length === 1 && astral.fast.stats.fxTier === 0 && astral.fast.stats.particleDrawCalls === 1 && astral.fast.glErrors.length === 0, 'fast astral circle keeps carrier-locked overlay at tier 0', astral.fast);
  assert(astral.fast.drawn >= astral.fast.parts + 7, 'fast astral circle still appends 7 overlay instances', { parts: astral.fast.parts, drawn: astral.fast.drawn });
  assert(astral.live.sigils.length === 1 && astral.live.sigils[0].alpha > 0.8, 'title preview must hold an active astral sigil while boosting', astral.live.sigils);
  assert(astral.released.sigils.length === 0 && astral.released.drawn === astral.released.parts, 'astral circle must fade out and clear after release', astral.released);
  assert(astral.afterReset === 0, 'previewResetEffect must clear astral sigils', astral.afterReset);
  mark('---- 2a2. Shield Aura: carrier-locked');
  // ---- 2a2. Shield Aura: carrier-locked bubble + 3 orbiting glints, no world-space rings/glow trail ----
  const shield = await page.eval(`(async () => {
    const dbg = window.__game;
    const raf = () => new Promise(r => requestAnimationFrame(r));
    const waitSim = async (sec) => {
      const t0 = dbg.G.time;
      for (let i = 0; i < 900 && dbg.G.time - t0 < sec; i++) await raf();
    };
    const prep = async (q) => {
      dbg.setQuality(q);
      dbg.previewStage({ layer: 'fx', target: 'fx.shield.energy', carrier: 'rider', background: false, muted: true });
      dbg.previewFreezeSim(true);
      dbg.previewResetEffect({ layer: 'fx', target: 'fx.shield.energy' });
      dbg.G.player.shieldT = 8;
      await waitSim(0.36);
    };
    const snap = () => {
      const P = dbg.PARTS;
      const kinds = {};
      for (let i = 0; i < P.count; i++) { const k = P.kind[i] | 0; kinds[k] = (kinds[k] || 0) + 1; }
      const auras = dbg.__fxShieldAuras().filter(s => s.owner > 0 && s.alpha > 0.001).map(s => ({ owner: s.owner, on: s.on, x: +s.x.toFixed(2), y: +s.y.toFixed(2), z: +s.z.toFixed(2), alpha: +s.alpha.toFixed(3), time: +s.time.toFixed(3) }));
      return { auras, kinds, parts: P.count, drawn: P.drawCount, z: +dbg.G.player.z.toFixed(2), stats: dbg.__fxStats(), glErrors: (() => { const gl = dbg.R.gl, e = []; let x; while ((x = gl.getError()) !== gl.NO_ERROR) e.push(x); return e; })() };
    };
    await prep('high');
    const s0 = snap();
    const p = dbg.G.player;
    const zBefore = p.z;
    p.z = zBefore + 12;
    // Wait for real frames rather than wall time: software GL frames can exceed 100ms.
    for (let i = 0; i < 4; i++) await raf();
    const moved = snap();
    moved.zBefore = +zBefore.toFixed(2);
    p.shieldT = 0;
    for (let i = 0; i < 40; i++) {
      await raf();
      if (!dbg.__fxShieldAuras().some(s => s.owner > 0 && s.alpha > 0.001)) break;
    }
    const off = snap();
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.shield.energy' });
    const afterReset = dbg.__fxShieldAuras().filter(s => s.owner > 0 || s.alpha > 0.001).length;
    await prep('fast');
    const fast = snap();
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.shield.energy' });
    return { s0, moved, off, afterReset, fast };
  })()`);
  evidence.shieldAura = shield;
  assert(shield.s0.auras.length === 1 && shield.s0.auras[0].on === 1 && shield.s0.auras[0].alpha > 0.8, 'shield aura must attach one active aura on the rider', shield.s0);
  assert(shield.s0.parts === 0 && !shield.s0.kinds[2] && !shield.s0.kinds[11], 'shield must not emit world-space ring/bubble particles', shield.s0);
  assert(shield.s0.drawn === 4, 'shield aura must append 1 bubble + 3 glints into the particle draw', shield.s0);
  assert(shield.s0.stats.particleDrawCalls === 1 && shield.s0.glErrors.length === 0, 'shield aura draw/gl check', shield.s0.stats);
  assert(Math.abs(shield.moved.auras[0].z - shield.moved.z) < 0.05 && shield.moved.z !== shield.moved.zBefore, 'shield aura must follow the rider, not trail behind', shield.moved);
  assert(shield.moved.auras[0].time > shield.s0.auras[0].time, 'shield aura time must keep advancing while active', { s0: shield.s0.auras[0], moved: shield.moved.auras[0] });
  assert(shield.off.auras.length === 0 && shield.off.drawn === 0, 'shield aura must fade out and clear when shieldT expires', shield.off);
  assert(shield.afterReset === 0, 'previewResetEffect must clear shield auras', shield.afterReset);
  assert(shield.fast.auras.length === 1 && shield.fast.auras[0].alpha > 0.8 && shield.fast.drawn === 4, 'fast tier keeps the carrier-locked shield aura (no HDR shell)', shield.fast);
  assert(shield.fast.stats.fxTier === 0 && shield.fast.stats.particleDrawCalls === 1 && shield.fast.glErrors.length === 0, 'fast shield aura tier/draw/gl check', shield.fast.stats);

  // Restore the default boost so later guest/legacy checks keep their expected flame plume.
  await page.eval("window.__game.equipCosmetic('fxBoost', 'boost_default')");

  mark('---- 2b. High overdrive steady-state ');
  // ---- 2b. High overdrive steady-state Secondary budget: orbit/flame stay in the 2-3 band on average ----
  const highAuraSamples = await page.eval(`(async () => {
    const dbg = window.__game;
    dbg.setQuality('high');
    dbg.previewStage({ layer: 'fx', target: 'fx.overdrive.rings', carrier: 'rider', background: false, muted: true });
    dbg.previewFreezeSim(true);
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.overdrive.rings' });
    dbg.previewRiderFx('aura');
    const sample = () => {
      const out = { core: 0, orbit: 0, flame: 0, sparks: 0, phantoms: 0, secondary: 0, ambient: 0 };
      const P = dbg.PARTS;
      for (let i = 0; i < P.count; i++) {
        const pr = P.prio[i] | 0, k = P.kind[i] | 0;
        if (pr === 1) { out.secondary++; if (k === 3) out.orbit++; else if (k === 5) out.flame++; else if (k === 1) out.sparks++; else if (k === 4) out.phantoms++; }
        else if (pr === 2) out.ambient++;
        else if (pr === 0) out.core++;
      }
      return out;
    };
    const samples = [];
    // Wait in simulated time (dt is capped per frame) so slow software-GL frames still
    // let the activation burst expire before sampling the steady-state emitters.
    const waitSim = async (sec) => {
      const t0 = dbg.G.time;
      for (let i = 0; i < 900 && dbg.G.time - t0 < sec; i++) await new Promise(r => requestAnimationFrame(r));
    };
    await waitSim(0.62);
    for (let i = 0; i < 8; i++) { samples.push(sample()); await waitSim(0.07); }
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.overdrive.rings' });
    return samples;
  })()`);
  const auraSums = highAuraSamples.map(s => s.orbit + s.flame);
  const auraAvg = auraSums.reduce((a, b) => a + b, 0) / Math.max(1, auraSums.length);
  const auraMax = Math.max(...auraSums);
  evidence.overdriveHigh = { samples: highAuraSamples, orbitFlameSums: auraSums, avgOrbitFlame: +auraAvg.toFixed(2), maxOrbitFlame: auraMax };
  assert(highAuraSamples.length === 8, 'high overdrive sample count mismatch');
  for (const s of highAuraSamples) {
    assert(s.orbit <= 4, 'high overdrive orbit count exceeded bound: ' + s.orbit, s);
    assert(s.flame <= 5, 'high overdrive flame count exceeded bound: ' + s.flame, s);
    assert(s.secondary <= 10, 'high overdrive Secondary total exceeded bound: ' + s.secondary, s);
  }
  assert(auraAvg <= 3.5, 'high overdrive steady orbit+flame average too high: ' + auraAvg.toFixed(2), evidence.overdriveHigh);
  assert(auraMax <= 6, 'high overdrive steady orbit+flame peak exceeded bound: ' + auraMax, evidence.overdriveHigh);

  mark('---- 3. Pool eviction priority: overf');
  // ---- 3. Pool eviction priority: overflow must never evict Core ----
  const eviction = await page.eval(`(async () => {
    const dbg = window.__game;
    dbg.setQuality('fast');
    dbg.previewStage({ layer: 'fx', target: 'fx.combat.hit', carrier: 'rider', background: false, muted: true });
    dbg.previewFreezeSim(true);
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.combat.hit' });
    for (let i = 0; i < 80; i++) dbg.previewRiderFx('combat');
    // Sample synchronously at overflow time: a later frame's dt (>= L0 life) would expire Core
    // regardless of eviction priority on slow software-GL frames.
    const s = dbg.__fxStats();
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.combat.hit' });
    return s;
  })()`);
  evidence.eviction = eviction;
  assert(eviction.partsCount <= eviction.particleCap, 'eviction exceeded cap', eviction);
  assert(eviction.overflowEvictions > 0, 'overflow eviction counter did not increase', eviction);
  assert(eviction.coreEvictions === 0, 'Core particles were evicted', eviction);
  assert(eviction.coreCount > 0, 'Core particles not retained after overflow', eviction);

  mark('---- 4. Zero-GC hot path: 300 frames ');
  // ---- 4. Zero-GC hot path: 300 frames of continuous preview emission ----
  await page.eval(`(() => {
    const dbg = window.__game;
    dbg.setQuality('high');
    dbg.previewStage({ layer: 'fx', target: 'fx.nitro.flame-plume', carrier: 'rider', background: false, muted: true });
    dbg.previewFreezeSim(true);
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.nitro.flame-plume' });
    dbg.previewRiderFx('boost');
    return true;
  })()`);
  await sleep(350);
  await page.send('HeapProfiler.collectGarbage');
  const heap0 = await page.send('Runtime.getHeapUsage');
  await page.send('HeapProfiler.startSampling', { samplingInterval: 4096 });
  const frames = await page.eval(`new Promise(resolve => { let n = 0; const t0 = performance.now(); function tick() { if (++n >= 300) resolve({ frames: n, ms: +(performance.now() - t0).toFixed(1) }); else requestAnimationFrame(tick); } requestAnimationFrame(tick); })`);
  const profRes = await page.send('HeapProfiler.stopSampling');
  await page.send('HeapProfiler.collectGarbage');
  const heap1 = await page.send('Runtime.getHeapUsage');
  const sAfter = await page.eval(`(() => {
    const dbg = window.__game;
    const s = dbg.__fxStats();
    const gl = dbg.R.gl, errs = []; let x; while ((x = gl.getError()) !== gl.NO_ERROR) errs.push(x);
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.nitro.flame-plume' });
    return { stats: s, glErrors: errs };
  })()`);
  const hotNames = new Set(['fxPhaseScale','fxPhaseAlpha','fxRamp3','fxEaseOutCubic','fxEaseOutExpo','fxEaseInOutSine','_pSpawnRaw','_pSpawnFxRaw','fxEmitLayered','emitRiderFX','prepareParticles','updateParticles','runPost','fxLight','fxImpactEvent','fxResetFrameStats','getRiderLoadout','_riderCos','getCosmeticFx','achGetEquipped','achSanitizeEquipped','achGetEffectiveLoadout','achEnsureData','defaultLoadout','achBumpLoadoutRev']);
  const profile = profRes.profile || profRes;
  const topAllocs = [];
  let hotBytes = 0;
  function walk(node, inHot) {
    if (!node) return;
    const fn = node.callFrame && node.callFrame.functionName || '';
    const self = node.selfSize || 0;
    const hot = inHot || hotNames.has(fn);
    if (self > 0) topAllocs.push({ fn, self, url: (node.callFrame && node.callFrame.url) || '' });
    if (self > 0 && hot) hotBytes += self;
    if (Array.isArray(node.children)) for (const c of node.children) walk(c, hot);
  }
  walk(profile.head, false);
  topAllocs.sort((a, b) => b.self - a.self);
  evidence.heap = {
    frames, heapBefore: heap0, heapAfter: heap1,
    heapDeltaBytes: heap1.usedSize - heap0.usedSize,
    hotBytes, hotFunctions: [...hotNames], topAllocations: topAllocs.slice(0, 12),
    statsAfter: sAfter.stats, glErrors: sAfter.glErrors,
  };
  assert(sAfter.glErrors.length === 0, 'zero-GC run WebGL errors', sAfter.glErrors);
  assert(sAfter.stats.partsCount <= sAfter.stats.particleCap, 'sustained emission exceeded particleCap', sAfter.stats);
  assert(sAfter.stats.particleDrawCalls === 1, 'sustained emission main draw calls must be 1', sAfter.stats);
  assert(sAfter.stats.vboRebuilds === 0, 'VBO/VAO rebuilt during emission', sAfter.stats);
  assert(hotBytes < 16384, 'hot FX functions allocated during 300 frames: ' + hotBytes + ' bytes', evidence.heap.topAllocations);
  assert(evidence.heap.heapDeltaBytes < 2 * 1024 * 1024, 'JS heap grew excessively over 300 frames: ' + evidence.heap.heapDeltaBytes + ' bytes');

  mark('---- 4b. Preview masks are pooled: id');
  // ---- 4b. Preview masks are pooled: identical references and zero per-call allocation ----
  const maskCheck = await page.eval(`(() => {
    const dbg = window.__game;
    const stage = (components) => dbg.previewStage({ layer: 'env', target: 'env.sky.stars', components, background: false, muted: true });
    stage(['stars', 'road-puddles', 'city-windows']);
    const s1 = dbg.previewSkyMasks(), r1 = dbg.previewRoadMasks(), c1 = dbg.previewCityMasks();
    const isoValues = { sky: [s1[0], s1[1], s1[2], s1[3]], road: [r1[0], r1[1], r1[2], r1[3]], city: [c1[0], c1[1], c1[2]] };
    const s2 = dbg.previewSkyMasks(), r2 = dbg.previewRoadMasks(), c2 = dbg.previewCityMasks();
    const sameIsolated = s1 === s2 && r1 === r2 && c1 === c2;
    stage(['clouds', 'road-lane', 'city-neon']);
    const s3 = dbg.previewSkyMasks(), r3 = dbg.previewRoadMasks(), c3 = dbg.previewCityMasks();
    const isoAlt = { sky: [s3[0], s3[1], s3[2], s3[3]], road: [r3[0], r3[1], r3[2], r3[3]], city: [c3[0], c3[1], c3[2]] };
    stage(['sky']);
    const s4 = dbg.previewSkyMasks(), r4 = dbg.previewRoadMasks(), c4 = dbg.previewCityMasks();
    const isoAll = { sky: [s4[0], s4[1], s4[2], s4[3]], road: [r4[0], r4[1], r4[2], r4[3]], city: [c4[0], c4[1], c4[2]] };
    dbg.previewStage(null);
    const ns1 = dbg.previewSkyMasks(), nr1 = dbg.previewRoadMasks(), nc1 = dbg.previewCityMasks();
    const ns2 = dbg.previewSkyMasks(), nr2 = dbg.previewRoadMasks(), nc2 = dbg.previewCityMasks();
    const sameNormal = ns1 === ns2 && nr1 === nr2 && nc1 === nc2;
    return { isoValues, isoAlt, isoAll, sameIsolated, sameNormal, normal: { sky: [ns1[0], ns1[1], ns1[2], ns1[3]], road: [nr1[0], nr1[1], nr1[2], nr1[3]], city: [nc1[0], nc1[1], nc1[2]] } };
  })()`);
  evidence.masks = maskCheck;
  assert(maskCheck.sameIsolated === true && maskCheck.sameNormal === true, 'preview mask helpers must return pooled arrays', maskCheck);
  assert(JSON.stringify(maskCheck.isoValues) === JSON.stringify({ sky: [1, 0, 0, 0], road: [1, 0, 0, 0], city: [1, 0, 0] }), 'isolated preview mask values', maskCheck);
  assert(JSON.stringify(maskCheck.isoAlt) === JSON.stringify({ sky: [0, 1, 0, 0], road: [0, 1, 0, 0], city: [0, 0, 1] }), 'alternate isolated preview mask values', maskCheck);
  assert(JSON.stringify(maskCheck.isoAll) === JSON.stringify({ sky: [1, 1, 1, 1], road: [1, 1, 1, 1], city: [1, 1, 1] }), 'broad component preview masks', maskCheck);
  assert(JSON.stringify(maskCheck.normal) === JSON.stringify({ sky: [1, 1, 1, 1], road: [1, 1, 1, 1], city: [1, 1, 1] }), 'normal render masks', maskCheck);

  mark('---- 4c. Normal world render heap sam');
  // ---- 4c. Normal world render heap sample (non-preview title scene: sky/road/city masks active) ----
  await page.send('HeapProfiler.collectGarbage');
  const worldHeap0 = await page.send('Runtime.getHeapUsage');
  await page.send('HeapProfiler.startSampling', { samplingInterval: 4096 });
  const worldFrames = await page.eval(`new Promise(resolve => { let n = 0; const t0 = performance.now(); function tick() { if (++n >= 180) resolve({ frames: n, ms: +(performance.now() - t0).toFixed(1) }); else requestAnimationFrame(tick); } requestAnimationFrame(tick); })`);
  const worldProfRes = await page.send('HeapProfiler.stopSampling');
  await page.send('HeapProfiler.collectGarbage');
  const worldHeap1 = await page.send('Runtime.getHeapUsage');
  const worldAfter = await page.eval(`(() => { const dbg = window.__game; const gl = dbg.R.gl, errs = []; let x; while ((x = gl.getError()) !== gl.NO_ERROR) errs.push(x); return { state: dbg.G.state, glErrors: errs }; })()`);
  const worldHotNames = new Set(['previewSkyMasks','previewRoadMasks','previewCityMasks','previewBoardMode','setSceneGlobals','drawSky','getRiderLoadout','drawRacer','achGetEquipped','achSanitizeEquipped','achGetEffectiveLoadout','achEnsureData','defaultLoadout','achBumpLoadoutRev']);
  const worldTopAllocs = [];
  let worldHotBytes = 0;
  function walkWorld(node, inHot) {
    if (!node) return;
    const fn = node.callFrame && node.callFrame.functionName || '';
    const self = node.selfSize || 0;
    const hot = inHot || worldHotNames.has(fn);
    if (self > 0) worldTopAllocs.push({ fn, self, url: (node.callFrame && node.callFrame.url) || '' });
    if (self > 0 && hot) worldHotBytes += self;
    if (Array.isArray(node.children)) for (const c of node.children) walkWorld(c, hot);
  }
  walkWorld((worldProfRes.profile || worldProfRes).head, false);
  worldTopAllocs.sort((a, b) => b.self - a.self);
  evidence.worldHeap = {
    frames: worldFrames, heapBefore: worldHeap0, heapAfter: worldHeap1,
    heapDeltaBytes: worldHeap1.usedSize - worldHeap0.usedSize,
    hotBytes: worldHotBytes, hotFunctions: [...worldHotNames], topAllocations: worldTopAllocs.slice(0, 12),
    state: worldAfter.state, glErrors: worldAfter.glErrors,
  };
  assert(worldAfter.glErrors.length === 0, 'world render sample WebGL errors', worldAfter.glErrors);
  assert(worldAfter.state === 'title', 'world render sample expected title scene, got ' + worldAfter.state);
  assert(worldHotBytes < 16384, 'world render hot functions allocated during 180 frames: ' + worldHotBytes + ' bytes', evidence.worldHeap.topAllocations);
  assert(evidence.worldHeap.heapDeltaBytes < 2 * 1024 * 1024, 'world render heap grew excessively: ' + evidence.worldHeap.heapDeltaBytes + ' bytes');

  mark('---- 4d. Guest visual clock matches h');
  // ---- 4d. Guest visual clock matches host hitstop/slow-mo and persistent rider FX emit ----
  const guest = await page.eval(`(() => {
    const dbg = window.__game;
    const MP = dbg.MP, G = dbg.G, P = dbg.PARTS;
    dbg.previewStage(null);
    dbg.setQuality('high');
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.guest' });
    const savedMP = { active: MP.active, role: MP.role, leaveOpen: MP.leaveOpen, waiting: MP.waiting, snapCur: MP.snapCur, metaSnap: MP.metaSnap };
    const p = G.player;
    const savedP = { alive: p.alive, boosting: p.boosting, speed: p.speed, _plumeOnT: p._plumeOnT, _plumeOffT: p._plumeOffT, _previewBoostT: p._previewBoostT, _previewAuraT: p._previewAuraT };
    const savedFx = { hitStop: G.fx.hitStop, slowMo: G.fx.slowMo };
    const savedState = G.state;
    try {
      MP.active = true; MP.role = 'guest';
      MP.leaveOpen = true; MP.waiting = false; MP.snapCur = null; MP.metaSnap = null;
      function runClock(hitStop, slowMo) {
        G.fx.hitStop = hitStop; G.fx.slowMo = slowMo;
        P.count = 1; P.life[0] = 10; P.maxLife[0] = 10;
        dbg.mpGuestFrame(0.1);
        return +(10 - P.life[0]).toFixed(4);
      }
      const frozenDelta = runClock(0.2, 0);
      const slowDelta = runClock(0, 0.5);
      const normalDelta = runClock(0, 0);
      G.fx.hitStop = 0; G.fx.slowMo = 0;
      dbg.previewResetEffect({ layer: 'fx', target: 'fx.guest' });
      p.alive = true; p.speed = 0; p.boosting = true;
      p._plumeOnT = 0; p._plumeOffT = 0; p._previewBoostT = 0; p._previewAuraT = 0;
      P.count = 0;
      for (let k = 0; k < 2; k++) dbg.mpGuestFrame(0.1);
      const tag = 1 + ((p.seat | 0) & 3);
      let owned = 0, boostKind = 0;
      const total = P.count;
      for (let i = 0; i < P.count; i++) {
        if ((P.owner[i] | 0) === tag) { owned++; if ([5, 10, 15].includes(P.kind[i] | 0)) boostKind++; }
      }
      const kinds = {}; for (let i = 0; i < P.count; i++) { const k = P.kind[i] | 0; kinds[k] = (kinds[k] || 0) + 1; }
      return { frozenDelta, slowDelta, normalDelta, owned, boostKind, kinds, total, tag };
    } finally {
      P.count = 0;
      G.fx.hitStop = savedFx.hitStop; G.fx.slowMo = savedFx.slowMo;
      p.alive = savedP.alive; p.boosting = savedP.boosting; p.speed = savedP.speed;
      p._plumeOnT = savedP._plumeOnT; p._plumeOffT = savedP._plumeOffT;
      p._previewBoostT = savedP._previewBoostT; p._previewAuraT = savedP._previewAuraT;
      MP.active = savedMP.active; MP.role = savedMP.role;
      MP.leaveOpen = savedMP.leaveOpen; MP.waiting = savedMP.waiting;
      MP.snapCur = savedMP.snapCur; MP.metaSnap = savedMP.metaSnap;
      G.state = savedState;
      dbg.previewResetEffect({ layer: 'fx', target: 'fx.guest' });
    }
  })()`);
  evidence.guest = guest;
  assert(Math.abs(guest.frozenDelta - 0.015) < 1e-3, 'guest hitstop visual clock should advance 0.15x, got ' + guest.frozenDelta, guest);
  assert(Math.abs(guest.slowDelta - 0.036) < 1e-3, 'guest slow-mo visual clock should advance 0.36x, got ' + guest.slowDelta, guest);
  assert(Math.abs(guest.normalDelta - 0.1) < 1e-3, 'guest normal visual clock should advance 1.0x, got ' + guest.normalDelta, guest);
  assert(guest.owned > 0 && guest.boostKind > 0, 'guest mpGuestFrame must emit own persistent rider FX (boost plume)', guest);

  mark('---- 5. Legacy paths remain callable ');
  // ---- 5. Legacy paths remain callable ----
  const legacy = await page.eval(`(() => {
    const dbg = window.__game;
    dbg.previewStage({ layer: 'cosmetic', target: 'cos.weapon.wpn_pipe', carrier: 'rider+weapon', background: false, muted: true });
    dbg.previewFreezeSim(true);
    dbg.previewResetEffect({ layer: 'cosmetic', target: 'cos.weapon.wpn_pipe' });
    dbg.previewRiderFx('weapon');
    return { ok: true, state: dbg.G.state };
  })()`);
  assert(legacy.ok, 'legacy preview path threw');
  await sleep(120);

  mark('---- 6. Workbench live pilot stages (');
  // ---- 6. Workbench live pilot stages (preview.html + screenshots) ----
  server = await startServer({ root, port: 0, host: '127.0.0.1' });
  await page.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false, screenWidth: 960, screenHeight: 540 });
  for (const id of ['fx.combat.hit', 'fx.nitro.flame-plume', 'fx.overdrive.rings']) {
    let st = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.send('Page.navigate', { url: `${server.url}/preview.html?id=${encodeURIComponent(id)}&controls=0&bg=0&loop=0&sound=0` });
      try {
        st = await waitFor(() => page.eval(`(() => { const s = window.__previewState; return s && (s.status === 'ready' || s.status === 'error') ? s : null; })()`), 90000, 'preview ' + id);
        break;
      } catch (err) {
        if (attempt === 1) throw err;
        await sleep(300);
      }
    }
    const info = await page.eval(`(() => {
      const s = window.__previewState || {};
      const ifr = document.getElementById('preview-frame');
      let eng = null;
      try { eng = ifr && ifr.contentWindow && ifr.contentWindow.__game ? ifr.contentWindow.__game.previewStageState() : null; } catch (e) {}
      const glErr = [];
      try { const gl = ifr.contentWindow.__game.R.gl; let x; while ((x = gl.getError()) !== gl.NO_ERROR) glErr.push(x); } catch (e) {}
      return { status: s.status, message: s.message || '', stageActive: !!s.stageActive, fallback: !!s.fallback, effectiveBackground: !!s.effectiveBackground, engine: eng, glErrors: glErr };
    })()`);
    evidence.previews[id] = info;
    assert(st.status === 'ready', `workbench preview ${id} status=${st.status} ${st.message || ''}`, info);
    assert(info.fallback === false, `workbench preview ${id} fell back to full scene`, info);
    assert(info.stageActive === true, `workbench preview ${id} stage inactive`, info);
    assert(info.engine && info.engine.isolated === true && info.engine.simFrozen === true, `workbench preview ${id} not isolated`, info);
    assert(info.glErrors.length === 0, `workbench preview ${id} WebGL errors`, info.glErrors);
    if (id === 'fx.combat.hit') {
      // Kinetic hit runs 0.028-0.220s; retrigger and capture inside the contact-flash window.
      await page.eval(`(() => { const ifr = document.getElementById('preview-frame'); const g = ifr && ifr.contentWindow && ifr.contentWindow.__game; if (g) { g.previewResetEffect({ layer: 'fx', target: 'fx.combat.hit' }); g.previewRiderFx('combat'); } return true; })()`);
      await sleep(28);
    } else await sleep(420);
    const png = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    const shot = path.join(shotDir, id.replace(/\./g, '_') + '.png');
    fs.writeFileSync(shot, Buffer.from(png.data, 'base64'));
    evidence.previews[id].screenshot = path.relative(root, shot).replace(/\\/g, '/');
  }

  mark('---- 7. Batch 5 UI DOM pool + CSS cur');
  // ---- 7. Batch 5 UI DOM pool + CSS curve tokens (results sparks/confetti) ----
  {
    let st = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.send('Page.navigate', { url: `${server.url}/preview.html?id=${encodeURIComponent('ui.results.sparks-confetti')}&controls=0&bg=0&loop=0&sound=0` });
      try {
        st = await waitFor(() => page.eval(`(() => { const s = window.__previewState; return s && (s.status === 'ready' || s.status === 'error') ? s : null; })()`), 90000, 'preview ui.results.sparks-confetti');
        break;
      } catch (err) {
        if (attempt === 1) throw err;
        await sleep(300);
      }
    }
    assert(st.status === 'ready' && !st.fallback, 'ui results preview not ready', st);
    await sleep(220);
    const uiPool = await page.eval(`(async () => {
      const ifr = document.getElementById('preview-frame');
      const win = ifr.contentWindow, doc = win.document;
      const snap = () => ({
        sparks: doc.querySelectorAll('#grade-sparks .spark').length,
        shards: doc.querySelectorAll('.res-confetti-layer .shard').length,
        layers: doc.querySelectorAll('.res-confetti-layer').length,
        sparkShown: Array.from(doc.querySelectorAll('#grade-sparks .spark')).filter(e => e.style.display !== 'none').length,
        confettiShown: Array.from(doc.querySelectorAll('.res-confetti-layer .shard')).filter(e => e.style.display !== 'none').length,
      });
      const before = snap();
      const stage = { target: 'ui.results.sparks-confetti' };
      if (win.__game && typeof win.__game.previewRetriggerStage === 'function') { win.__game.previewRetriggerStage(stage); await new Promise(r => setTimeout(r, 120)); win.__game.previewRetriggerStage(stage); await new Promise(r => setTimeout(r, 120)); }
      const after = snap();
      const root = win.getComputedStyle(doc.documentElement);
      const tokens = {
        anticipate: root.getPropertyValue('--fx-ease-anticipate').trim(),
        impact: root.getPropertyValue('--fx-ease-impact').trim(),
        dissipate: root.getPropertyValue('--fx-ease-dissipate').trim(),
      };
      return { before, after, tokens };
    })()`);
    evidence.uiPool = uiPool;
    assert(uiPool.before.sparks === 76 && uiPool.before.shards === 130, 'result burst pool node counts mismatch', uiPool.before);
    assert(uiPool.before.layers === 1, 'result confetti must reuse a single container', uiPool.before);
    assert(uiPool.after.sparks === uiPool.before.sparks && uiPool.after.shards === uiPool.before.shards && uiPool.after.layers === 1, 'result burst pool grew across retriggers', uiPool.after);
    const norm = s => s.replace(/\s+/g, '');
    assert(norm(uiPool.tokens.anticipate) === 'cubic-bezier(.5,0,.9,.4)', '--fx-ease-anticipate token mismatch', uiPool.tokens);
    assert(norm(uiPool.tokens.impact) === 'cubic-bezier(.16,1,.3,1)', '--fx-ease-impact token mismatch', uiPool.tokens);
    assert(norm(uiPool.tokens.dissipate) === 'cubic-bezier(.22,.61,.36,1)', '--fx-ease-dissipate token mismatch', uiPool.tokens);
  }

  const errs = page.errors();
  evidence.errors = errs;
  assert(errs.length === 0, 'console/page errors: ' + errs.join(' | '));
  assert(!(await page.eval(`window.__loopErr || null`)), 'fatal game loop error');
  assert(evidence.tiers.fast.postPasses < evidence.tiers.ultra.postPasses, 'fast postPasses must be < ultra', { fast: evidence.tiers.fast.postPasses, ultra: evidence.tiers.ultra.postPasses });
} catch (err) {
  failed = true;
  evidence.failure = String(err && err.stack || err);
  console.error('FAIL:', evidence.failure);
} finally {
  try { page?.ws?.close(); } catch {}
  killChromeTree();
  await sleep(350);
  try { if (server) { server.closeAllConnections?.(); await server.close(); } } catch {}
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  try { fs.writeFileSync(path.join(outDir, 'fx-system.json'), JSON.stringify(evidence, null, 2)); } catch {}
}

if (failed) {
  process.exit(1);
} else {
  console.log('fx-system OK');
  console.log(JSON.stringify({
    tiers: Object.fromEntries(Object.entries(evidence.tiers).map(([k, v]) => [k, { fxTier: v.fxTier, particleCap: v.particleCap, distortionCap: v.fxDistortCap, lights: v.lightCount, postPasses: v.postPasses }])),
    pilotCounts: Object.fromEntries(Object.entries(evidence.pilots).map(([q, m]) => [q, Object.fromEntries(Object.entries(m).map(([id, s]) => [id, { parts: s.partsCount, core: s.coreCount, secondary: s.secondaryCount, ambient: s.ambientCount, draws: s.particleDrawCalls, distortDraws: s.distortionDrawCalls }]))])),
    eviction: { parts: evidence.eviction.partsCount, cap: evidence.eviction.particleCap, overflow: evidence.eviction.overflowEvictions, coreEvictions: evidence.eviction.coreEvictions, core: evidence.eviction.coreCount },
    heap: evidence.heap ? { frames: evidence.heap.frames.frames, hotBytes: evidence.heap.hotBytes, heapDeltaBytes: evidence.heap.heapDeltaBytes } : null,
    previews: Object.fromEntries(Object.entries(evidence.previews).map(([id, p]) => [id, { status: p.status, fallback: p.fallback, stageActive: p.stageActive }])),
  }, null, 2));
  process.exit(0);
}
