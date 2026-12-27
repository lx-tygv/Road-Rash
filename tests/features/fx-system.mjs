// FX system contract test: three quality tiers, layered pilots, draw-call and
// zero-GC constraints, pool eviction, and workbench live-stage previews.
// Headless Chrome + CDP, zero npm dependencies.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../tools/workbench/server.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const port = Number(process.env.RR_FX_SYSTEM_PORT || 9361);
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-fx-'));
const outDir = path.join(root, 'artifacts', 'verification');
const shotDir = path.join(root, 'artifacts', 'fx-system');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(shotDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const proc = spawn(chrome, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
  '--window-size=1440,900', fileUrl,
], { stdio: 'ignore' });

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
try {
  await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok, 12000, 'chrome');
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = list.find(t => t.type === 'page');
  page = new CDP(new WebSocket(target.webSocketDebuggerUrl));
  await new Promise((res, rej) => { page.ws.addEventListener('open', res, { once: true }); page.ws.addEventListener('error', rej, { once: true }); });
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.send('HeapProfiler.enable');
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 15000, 'game boot');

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
        layers: sp.layers.map(l => ({ role: l.role, kind: l.kind, count: l.count, rate: l.rate || 0, activationCount: l.activationCount || 0, alpha: l.alpha, mode: l.mode, minTier: l.minTier || 0, ramp: l.ramp, erosion: l.erosion || 0, instant: l.instant || 0, spin: l.spin || 0, turb: l.turb || 0, flow: l.flow || 0 })) };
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
  assert(specs['fx.combat.hit'].layers.filter(l => l.role === 0).reduce((n, l) => n + l.count, 0) === 2, 'light hit Core layer counts');
  assert(specs['fx.combat.heavy'].layers.filter(l => l.role === 0).reduce((n, l) => n + l.count, 0) === 4, 'heavy hit Core layer counts');
  for (const id of ['fx.combat.hit', 'fx.combat.heavy']) {
    const sp = specs[id];
    // Instant-peak combat envelope: no wind-up (a ~0.001), full overshoot on frame 0.
    assert(sp.phases.a <= 0.01, `${id} must not shrink during wind-up`, sp.phases);
    assert(sp.phases.overshoot >= 1.2, `${id} needs first-frame overshoot`, sp.phases);
    assert(sp.lightExp, `${id} must request exponential combat light envelope`, sp.lightExp);
    assert(sp.feedback.light[2] <= 0.09, `${id} combat light must decay to zero within 90ms`, sp.feedback.light);
    const L = sp.layers;
    assert(L.some(l => l.kind === 16 && l.role === 0 && l.instant >= 1), `${id} missing instant hard-edge star spike`);
    assert(L.some(l => l.kind === 17 && l.role === 0), `${id} missing flash hex/diamond chip`);
    assert(L.some(l => l.kind === 18 && l.role === 1 && l.erosion >= 0.6), `${id} missing hard-edge eroded ring`);
    assert(L.some(l => l.kind === 19 && l.role === 1), `${id} missing directional crescent arc`);
    assert(L.some(l => l.kind === 20 && l.role === 1 && l.spin > 0), `${id} missing spinning facet shards`);
    assert(L.some(l => l.kind === 21 && l.role === 1 && l.turb > 0), `${id} missing wind-drag sparks with turbulence`);
    assert(Array.isArray(sp.wind) && sp.wind.length === 3 && sp.wind[2] < -2, `${id} missing slipstream wind vector`);
  }
  for (const id of combatPresetIds) {
    const sp = specs[id];
    assert(sp && sp.layers, `${id} combat preset spec missing`);
    assert(sp.wind && sp.wind.length === 3 && sp.wind[2] < -2, `${id} combat preset must inherit a slipstream wind vector`, sp.wind);
    assert(sp.phases && sp.phases.a <= 0.01 && sp.phases.overshoot >= 1.2, `${id} combat preset must keep instant full-peak phases`, sp.phases);
    const main = sp.layers.filter(l => l.kind !== 10);
    assert(main.every(l => l.flow >= 0.5), `${id} main layers need flow>=0.5 so edge-magenta/outline branches run`, main.map(l => ({ kind: l.kind, flow: l.flow })));
    assert(sp.layers.some(l => l.kind === 16 && l.role === 0 && l.instant >= 1) && sp.layers.some(l => l.kind === 17 && l.role === 0), `${id} missing harsh Core star/flash`);
    assert(sp.layers.some(l => l.kind === 18 && l.role === 1 && l.erosion >= 0.6) && sp.layers.some(l => l.kind === 19 && l.role === 1), `${id} missing eroded ring / crescent`);
    assert(sp.layers.some(l => l.kind === 20 && l.role === 1) && sp.layers.some(l => l.kind === 21 && l.role === 1 && l.turb > 0), `${id} missing faceted shards / wind sparks`);
    assert(sp.layers.some(l => l.role === 2 && l.mode === 1) && sp.layers.some(l => l.role === 2 && l.mode === 1 && l.kind === 20), `${id} missing dark ambient outline shards`);
  }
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
      while (performance.now() - startWall < ${waitMs}) {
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
      if (target === 'fx.overdrive.rings') assert(peak.ownerMax > 0, `${q}/${target} owned constant FX missing`);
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
      // Ambient smoke is skipped on fast; embers/sparks remain for boost/overdrive.
      if (target === 'fx.combat.hit' && q === 'fast') {
        // Cyber-impact light hit fast path keeps Core (star + flash hex = 2), Secondary
        // (jagged ring 1 + crescent arc 1 + 6 wind sparks + 6 facet shards = 14) and Ambient
        // embers (2); no smoke (kind 10), no erosion/noise (tier 0), no distortion, no lights.
        assert(cs.fxTier === 0, 'fast hit fxTier must be 0', cs);
        assert(cs.coreCount === 2, `fast hit Core count expected 2, got ${cs.coreCount}`, cs);
        assert(cs.secondaryCount === 14, `fast hit Secondary count expected 14, got ${cs.secondaryCount}`, cs);
        assert(cs.ambientCount === 4, `fast hit Ambient embers expected 4, got ${cs.ambientCount}`, cs);
        assert(rc.kindCounts[16] > 0 && rc.kindCounts[17] > 0, 'fast hit must keep Core star + flash chip', rc.kindCounts);
        assert(rc.kindCounts[18] > 0 && rc.kindCounts[19] > 0 && rc.kindCounts[20] > 0 && rc.kindCounts[21] > 0, 'fast hit must keep ring/crescent/shards/wind sparks', rc.kindCounts);
        assert(!rc.kindCounts[10], 'fast hit must skip smoke particles (kind 10)', rc.kindCounts);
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

  // ---- 2b0. Combat impact runtime checks: instant star/flash, shortened Stage2, wind-spark tail,
  // slipstream arc and the exponential point-light decay curve reaching zero within 90ms ----
  const combatRuntime = await page.eval(`(async () => {
    const dbg = window.__game;
    dbg.setQuality('high');
    dbg.previewStage({ layer: 'fx', target: 'fx.combat.hit', carrier: 'rider', background: false, muted: true });
    dbg.previewFreezeSim(true);
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.combat.hit' });
    const t0 = dbg.__fxStats().simTime;
    dbg.previewRiderFx('combat');
    const s0 = dbg.__fxStats();
    const P = dbg.PARTS;
    const kinds0 = {}; let windCount = 0, windNeg = 0; let sparkIdx = -1, sparkVz0 = 0, sparkPz0 = 0;
    const windSeedVz0 = new Map();
    for (let i = 0; i < P.count; i++) {
      const k = P.kind[i] | 0; kinds0[k] = (kinds0[k] || 0) + 1;
      if (k === 21) {
        windCount++;
        windSeedVz0.set(P.seed[i], P.vz[i]);
        if (P.windZ[i] < -2) windNeg++;
        if (sparkIdx < 0) { sparkIdx = i; sparkVz0 = P.vz[i]; sparkPz0 = P.pz[i]; }
      }
    }
    const samples = [];
    const startWall = performance.now();
    while (true) {
      await new Promise(r => requestAnimationFrame(r));
      const st = dbg.__fxStats();
      const age = st.simTime - t0;
      const kinds = {};
      for (let i = 0; i < P.count; i++) { const k = P.kind[i] | 0; kinds[k] = (kinds[k] || 0) + 1; }
      const l = st.lights && st.lights[0] ? st.lights[0] : null;
      let sparkVz = null, sparkPz = null;
      if (sparkIdx >= 0 && sparkIdx < P.count && (P.kind[sparkIdx] | 0) === 21) { sparkVz = P.vz[sparkIdx]; sparkPz = P.pz[sparkIdx]; }
      let windVzMax = null, windVz0AtMax = null;
      for (let i = 0; i < P.count; i++) {
        if ((P.kind[i] | 0) !== 21) continue;
        if (windVzMax === null || P.vz[i] > windVzMax) {
          windVzMax = P.vz[i];
          const v0 = windSeedVz0.get(P.seed[i]);
          windVz0AtMax = v0 === undefined ? null : v0;
        }
      }
      samples.push({
        ageMs: +(age * 1000).toFixed(2), activeLights: st.activeLights,
        fade: l ? +l.fade.toFixed(4) : 0, life: l ? +l.life.toFixed(4) : 0, maxLife: l ? +l.maxLife.toFixed(4) : 0, age: l ? +l.age.toFixed(4) : 0,
        core: st.coreCount, sec: st.secondaryCount, amb: st.ambientCount, parts: st.partsCount,
        kinds, sparkVz: sparkVz === null ? null : +sparkVz.toFixed(4), sparkPz: sparkPz === null ? null : +sparkPz.toFixed(4),
        windVzMax: windVzMax === null ? null : +windVzMax.toFixed(4), windVz0AtMax: windVz0AtMax === null ? null : +windVz0AtMax.toFixed(4),
      });
      if (age >= 0.37 || performance.now() - startWall > 6000) break;
    }
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.combat.hit' });
    return {
      kinds0, windCount, windNeg, sparkIdx, sparkVz0, sparkPz0, samples,
      s0: { core: s0.coreCount, secondary: s0.secondaryCount, ambient: s0.ambientCount, activeLights: s0.activeLights, light: s0.lights && s0.lights[0] ? { fade: s0.lights[0].fade, life: s0.lights[0].life, maxLife: s0.lights[0].maxLife, age: s0.lights[0].age, env: s0.lights[0].env } : null },
    };
  })()`);
  evidence.combatRuntime = combatRuntime;
  {
    const cr = combatRuntime;
    assert(cr.s0.core === 2 && cr.kinds0[16] > 0 && cr.kinds0[17] > 0, 'combat spawn must contain Core star(16) + flash(17) at 0ms', cr.kinds0);
    assert(cr.kinds0[18] > 0 && cr.kinds0[19] > 0 && cr.kinds0[20] > 0 && cr.kinds0[21] > 0, 'combat spawn must contain eroded ring/crescent/shards/wind sparks', cr.kinds0);
    assert(cr.windCount > 0 && cr.windNeg > 0, 'combat wind sparks must carry a negative-Z slipstream wind vector', { windCount: cr.windCount, windNeg: cr.windNeg });
    assert(cr.samples.some(s => s.kinds[19] > 0 && s.kinds[18] > 0), 'Stage2 crescent/eroded ring must be active in runtime samples', cr.samples.slice(0, 5));
    const late = cr.samples.filter(s => s.ageMs >= 185);
    assert(late.length > 0 && late.every(s => !s.kinds[18] && !s.kinds[19] && s.core === 0), 'Stage2 ring/crescent must be fully eroded before 185ms visual', late.slice(0, 3));
    const tail = cr.samples.filter(s => s.ageMs >= 200 && s.ageMs <= 320 && s.kinds[21] > 0);
    assert(tail.length > 0, 'Stage3 wind-stretched sparks must persist through ~320ms', cr.samples.slice(-5));
    const ember = cr.samples.filter(s => s.ageMs >= 230 && s.parts > 0);
    assert(ember.length > 0, 'Stage3 must leave embers/wind tails around 230ms+', cr.samples.slice(-5));
    const fastArc = cr.samples.filter(s => s.ageMs >= 150 && s.kinds[21] > 0);
    assert(fastArc.length > 0 && fastArc.every(s => s.windVzMax !== null && (s.windVzMax < 0 || (s.windVz0AtMax !== null && s.windVzMax < s.windVz0AtMax * 0.35))), 'wind sparks must curve toward -Z (slipstream opposite travel) by 150ms (all active kind21 vz<0 or reverted below 35% of launch vz0)', fastArc.slice(0, 6));
    const settledArc = cr.samples.filter(s => s.ageMs >= 200 && s.kinds[21] > 0);
    assert(settledArc.length > 0 && settledArc.every(s => s.windVzMax !== null && s.windVzMax < 0), 'all active kind21 wind sparks must have negative vz by 200ms', settledArc.slice(0, 6));
    assert(cr.s0.activeLights > 0 && cr.s0.light && cr.s0.light.env === 1 && cr.s0.light.fade > 0.99 && cr.s0.light.life === cr.s0.light.maxLife && cr.s0.light.maxLife <= 0.09 + 1e-6, 'combat light must start at full peak with <=90ms envelope', cr.s0);
    const lit = cr.samples.filter(s => s.activeLights > 0).map(s => s.fade);
    assert(lit.length >= 2, 'combat light never sampled an active decay sequence', cr.samples.slice(0, 6));
    for (let i = 1; i < lit.length; i++) assert(lit[i] <= lit[i - 1] + 1e-4, 'combat light fade must monotonically decay', lit);
    const mid = cr.samples.find(s => s.ageMs >= 15 && s.ageMs <= 60 && s.activeLights > 0 && s.fade > 0 && s.fade < 1);
    assert(mid && mid.fade < 0.7, 'combat light must follow the fast exponential curve (~30ms well below 0.7)', mid || cr.samples.slice(0, 5));
    const maxLifeMs = (cr.s0.light.maxLife * 1000);
    const gone = cr.samples.find(s => s.ageMs >= maxLifeMs);
    assert(gone && gone.activeLights === 0 && gone.fade === 0 && gone.life === 0, 'combat light must reach zero within its <=90ms envelope', { maxLifeMs, gone, samples: cr.samples.slice(0, 10) });
  }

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

  // ---- 2a2. Shield Aura: carrier-locked bubble + 3 orbiting glints, no world-space rings/glow trail ----
  const shield = await page.eval(`(async () => {
    const dbg = window.__game;
    const prep = async (q) => {
      dbg.setQuality(q);
      dbg.previewStage({ layer: 'fx', target: 'fx.shield.energy', carrier: 'rider', background: false, muted: true });
      dbg.previewFreezeSim(true);
      dbg.previewResetEffect({ layer: 'fx', target: 'fx.shield.energy' });
      dbg.G.player.shieldT = 8;
      await new Promise(r => setTimeout(r, 320));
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
    await new Promise(r => setTimeout(r, 100));
    const moved = snap();
    moved.zBefore = +zBefore.toFixed(2);
    p.shieldT = 0;
    await new Promise(r => setTimeout(r, 400));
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
    await new Promise(r => setTimeout(r, 520)); // let the activation burst expire; sample steady-state emitters
    for (let i = 0; i < 8; i++) { samples.push(sample()); await new Promise(r => setTimeout(r, 70)); }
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

  // ---- 3. Pool eviction priority: overflow must never evict Core ----
  const eviction = await page.eval(`(async () => {
    const dbg = window.__game;
    dbg.setQuality('fast');
    dbg.previewStage({ layer: 'fx', target: 'fx.combat.hit', carrier: 'rider', background: false, muted: true });
    dbg.previewFreezeSim(true);
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.combat.hit' });
    for (let i = 0; i < 80; i++) dbg.previewRiderFx('combat');
    await new Promise(r => setTimeout(r, 30));
    const s = dbg.__fxStats();
    dbg.previewResetEffect({ layer: 'fx', target: 'fx.combat.hit' });
    return s;
  })()`);
  evidence.eviction = eviction;
  assert(eviction.partsCount <= eviction.particleCap, 'eviction exceeded cap', eviction);
  assert(eviction.overflowEvictions > 0, 'overflow eviction counter did not increase', eviction);
  assert(eviction.coreEvictions === 0, 'Core particles were evicted', eviction);
  assert(eviction.coreCount > 0, 'Core particles not retained after overflow', eviction);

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
      // Light-hit sparks live 0.06–0.32s; retrigger and capture inside the burst window.
      await page.eval(`(() => { const ifr = document.getElementById('preview-frame'); const g = ifr && ifr.contentWindow && ifr.contentWindow.__game; if (g) { g.previewResetEffect({ layer: 'fx', target: 'fx.combat.hit' }); g.previewRiderFx('combat'); } return true; })()`);
      await sleep(45);
    } else await sleep(420);
    const png = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    const shot = path.join(shotDir, id.replace(/\./g, '_') + '.png');
    fs.writeFileSync(shot, Buffer.from(png.data, 'base64'));
    evidence.previews[id].screenshot = path.relative(root, shot).replace(/\\/g, '/');
  }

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
  try { proc.kill(); } catch {}
  await sleep(250);
  try { if (server) { server.closeAllConnections?.(); await server.close(); } } catch {}
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  try { fs.writeFileSync(path.join(outDir, 'fx-system.json'), JSON.stringify(evidence, null, 2)); } catch {}
}

if (failed) {
  process.exitCode = 1;
} else {
  console.log('fx-system OK');
  console.log(JSON.stringify({
    tiers: Object.fromEntries(Object.entries(evidence.tiers).map(([k, v]) => [k, { fxTier: v.fxTier, particleCap: v.particleCap, distortionCap: v.fxDistortCap, lights: v.lightCount, postPasses: v.postPasses }])),
    pilotCounts: Object.fromEntries(Object.entries(evidence.pilots).map(([q, m]) => [q, Object.fromEntries(Object.entries(m).map(([id, s]) => [id, { parts: s.partsCount, core: s.coreCount, secondary: s.secondaryCount, ambient: s.ambientCount, draws: s.particleDrawCalls, distortDraws: s.distortionDrawCalls }]))])),
    eviction: { parts: evidence.eviction.partsCount, cap: evidence.eviction.particleCap, overflow: evidence.eviction.overflowEvictions, coreEvictions: evidence.eviction.coreEvictions, core: evidence.eviction.coreCount },
    heap: evidence.heap ? { frames: evidence.heap.frames.frames, hotBytes: evidence.heap.hotBytes, heapDeltaBytes: evidence.heap.heapDeltaBytes } : null,
    previews: Object.fromEntries(Object.entries(evidence.previews).map(([id, p]) => [id, { status: p.status, fallback: p.fallback, stageActive: p.stageActive }])),
  }, null, 2));
}
