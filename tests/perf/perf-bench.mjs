// Permanent performance benchmark for Road Rash (headless Chrome + CDP).
// Measures boot, map-switch latency, chunk streaming, draw calls, particle
// count, RAF pacing, GPU finish latency, CPU simulation cost and memory across
// ALL 4 maps on the default `high` tier, plus `ultra` / `fast` on neon & chixiu.
//
// Also verifies the 3-tier quality hot-switch (mid-race), localStorage
// persistence, the F3 performance HUD, and zero WebGL / console / page errors,
// comparing the numbers against the recorded pre-optimization baseline.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const port = Number(process.env.RR_PERF_PORT || 9431);
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-perf-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Pre-optimization baseline recorded before P1/P2/P3 + game.js hot-loop work.
const BASELINE = {
  bootMs: 1540,
  switchChixiuMs: 1441.1,
  switchNeonMs: 406.3,
  neon: { avgCalls: 172, rafAvgMs: 26.49, rafP95Ms: 48.3, gpuFinishAvgMs: 20.73, simPerFrameMs: 0.296 },
  chixiu: { avgCalls: 144, rafAvgMs: 22.1, rafP95Ms: 29.0, gpuFinishAvgMs: 21.08, simPerFrameMs: 0.387 },
};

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
    ws.addEventListener('message', (ev) => {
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
  errors() {
    return this.ex.map(e => e.exception?.description || e.text).concat(this.console);
  }
}

async function waitFor(fn, ms, label) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(60);
  }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}

const assertions = [];
function assert(ok, msg, detail) {
  assertions.push({ ok: !!ok, msg, detail: detail === undefined ? null : detail });
  if (!ok) throw new Error('ASSERT: ' + msg + (detail === undefined ? '' : ' — ' + JSON.stringify(detail)));
}

const results = { configs: {}, switches: {}, checks: {} };
let page;
let failed = false;
let failureMsg = '';
let bootBase = null;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

async function clickMap(id) {
  return page.eval(`(() => {
    const dbg = window.__game, G = dbg.G;
    if (G.state !== 'title') return { ok: false, reason: 'state=' + G.state };
    const card = document.querySelector('#map-select .map-card[data-map-id="${id}"]');
    if (!card) return { ok: false, reason: 'card missing' };
    const t0 = performance.now();
    card.click();
    const ms = +(performance.now() - t0).toFixed(1);
    const ps = dbg.perfStats();
    return {
      ok: document.documentElement.dataset.map === '${id}',
      ms,
      builtAtStart: ps.chunksBuilt,
      total: ps.chunksTotal,
      active: document.querySelector('#map-select .map-card.active')?.dataset.mapId || null,
    };
  })()`);
}

async function returnTitle() {
  await page.eval(`(() => { const dbg = window.__game; if (dbg.G.state !== 'title') dbg.returnToTitle(); return dbg.G.state; })()`);
  await waitFor(() => page.eval(`window.__game.G.state === 'title' && !document.getElementById('title').classList.contains('hidden')`), 5000, 'title');
  await sleep(120);
}

async function beginRace() {
  await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G;
    dbg.freeze(false);
    if (G.state === 'title') { dbg.start(0); }
    if (G.state === 'countdown') dbg.skipCountdown();
    dbg.auto(true);
    return { state: G.state };
  })()`);
  await sleep(850);
}

async function measureConfig(label, { frames = 120, sim = true, freeze = false } = {}) {
  if (freeze) await page.eval(`window.__game.freeze(true)`);
  const m = await page.eval(`window.__perfBench.sampleFrames(${frames})`);
  if (freeze) await page.eval(`window.__game.freeze(false)`);
  let s = null;
  if (sim) s = await page.eval(`window.__perfBench.measureSim(5)`);
  const out = { ...m, ...(s || {}), frozen: !!freeze };
  results.configs[label] = out;
  return out;
}

async function setQuality(id) {
  const q = await page.eval(`(() => {
    const dbg = window.__game;
    const ok = dbg.setQuality('${id}');
    return {
      ok,
      id: dbg.getQuality(),
      stored: localStorage.getItem('baoli_moto_quality_v1'),
      dataset: document.documentElement.dataset.quality,
      activeTitle: document.querySelector('#title-quality .qual-btn.active')?.dataset.qualId || null,
      activePause: document.querySelector('#pause-quality .qual-btn.active')?.dataset.qualId || null,
    };
  })()`);
  await sleep(320);
  return q;
}

try {
  await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok, 12000, 'chrome');
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = list.find(t => t.type === 'page');
  page = new CDP(new WebSocket(target.webSocketDebuggerUrl));
  await new Promise((res, rej) => { page.ws.addEventListener('open', res, { once: true }); page.ws.addEventListener('error', rej, { once: true }); });
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 15000, 'game boot');

  // ---- page-side measurement helpers ----
  await page.eval(`(() => {
    const dbg = window.__game;
    const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
    const avg = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
    window.__perfBench = {
      glErrors() {
        const gl = dbg.R.gl, errs = [];
        let e;
        while ((e = gl.getError()) !== gl.NO_ERROR && errs.length < 8) errs.push(e);
        return errs;
      },
      async waitChunksFull(timeoutMs = 12000) {
        const t0 = performance.now();
        while (performance.now() - t0 < timeoutMs) {
          const ps = dbg.perfStats();
          if (ps.chunksBuilt >= ps.chunksTotal) return { built: ps.chunksBuilt, total: ps.chunksTotal, waitedMs: +(performance.now() - t0).toFixed(1), timedOut: false };
          await new Promise(r => setTimeout(r, 100));
        }
        const ps = dbg.perfStats();
        return { built: ps.chunksBuilt, total: ps.chunksTotal, waitedMs: +(performance.now() - t0).toFixed(1), timedOut: true };
      },
      async sampleFrames(n = 120) {
        const R = dbg.R, gl = R.gl;
        const px = new Uint8Array(4);
        // Measure at full 1.0 resolution: reset adaptive-scale counters/scale so
        // benchmark-induced slow frames cannot trigger target rebuilds mid-sample.
        if (typeof dbg.resetAdaptiveScale === 'function') dbg.resetAdaptiveScale();
        // Silence synth audio during the sample so music-scheduler node churn
        // does not add random main-thread spikes to the frame pacing.
        const prevMuted = dbg.AUDIO.muted;
        dbg.AUDIO.muted = true;
        // discard 8 frames so shader/target changes settle
        await new Promise(res => { let c = 0; const t = () => (++c >= 8 ? res() : requestAnimationFrame(t)); requestAnimationFrame(t); });
        // A) frame pacing + draw stats (no forced GPU sync in this loop)
        const pacing = await new Promise(resolve => {
          const raf = [], calls = [], parts = [], passes = [];
          let last = 0, c = 0;
          function tick(now) {
            if (last) raf.push(now - last);
            last = now;
            calls.push(R.stats.calls || 0);
            passes.push(R.stats.postPasses || 0);
            parts.push(dbg.perfStats().parts || 0);
            if (++c >= n) resolve({ raf, calls, parts, passes });
            else requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        });
        if (typeof dbg.resetAdaptiveScale === 'function') dbg.resetAdaptiveScale();
        // B) GPU finish latency (apples-to-apples with pre-opt baseline; note
        // headless Chrome floors backbuffer readPixels near 16.3ms VSync once
        // frame time drops under 16.67ms).
        const gpuSamples = await new Promise(resolve => {
          const gpu = []; const m = 30; let c = 0;
          function tick() {
            const g0 = performance.now();
            gl.finish();
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
            gpu.push(performance.now() - g0);
            if (++c >= m) resolve(gpu); else requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        });
        // C) Uncapped GPU+JS render throughput (20 back-to-back renderOnce()
        // calls between two gl.finish() syncs, avoiding per-frame VSync swap stalls).
        const prevFrozen = dbg.G.frozen;
        dbg.G.frozen = true;
        const burstN = 20;
        if (typeof dbg.renderOnce === 'function') {
          dbg.renderOnce();
          dbg.renderOnce();
        }
        gl.finish();
        const r0 = performance.now();
        if (typeof dbg.renderOnce === 'function') {
          for (let i = 0; i < burstN; i++) dbg.renderOnce();
        }
        gl.finish();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const renderMs = (performance.now() - r0) / burstN;
        dbg.G.frozen = prevFrozen;
        dbg.AUDIO.muted = prevMuted;
        const rafAvg = avg(pacing.raf);
        const ps = dbg.perfStats();
        const memMB = (performance.memory && performance.memory.usedJSHeapSize)
          ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null;
        return {
          avgCalls: +avg(pacing.calls).toFixed(1),
          maxCalls: Math.max(...pacing.calls),
          avgParts: +avg(pacing.parts).toFixed(1),
          rafAvgMs: +rafAvg.toFixed(2),
          rafP95Ms: +pct(pacing.raf, 0.95).toFixed(1),
          estFps: +(1000 / Math.max(0.001, rafAvg)).toFixed(1),
          gpuFinishAvgMs: +avg(gpuSamples).toFixed(2),
          gpuFinishP95Ms: +pct(gpuSamples, 0.95).toFixed(2),
          renderMs: +renderMs.toFixed(2),
          maxEstFps: +(1000 / Math.max(0.01, renderMs)).toFixed(1),
          postPasses: Math.max(...pacing.passes),
          memUsedMB: memMB,
          quality: dbg.getQuality(),
          msaa: R.msaaSamples,
          renderScale: R.renderScale,
          chunksBuilt: ps.chunksBuilt,
          chunksTotal: ps.chunksTotal,
          glErrors: (() => { const gl = R.gl, errs = []; let e; while ((e = gl.getError()) !== gl.NO_ERROR && errs.length < 8) errs.push(e); return errs; })(),
        };
      },
      measureSim(seconds = 5) {
        const G = dbg.G;
        // Always time 300 sim ticks from a fresh grid state (zero particles/
        // wrecks); take the median of 3 trials so a single scheduler/GC blip
        // cannot skew the CPU simulation comparison.
        const ticks = Math.round(seconds * 60);
        const times = [];
        for (let trial = 0; trial < 3; trial++) {
          dbg.freeze(false);
          if (G.state === 'title') { dbg.start(0); }
          else { dbg.returnToTitle(); dbg.start(0); }
          if (G.state === 'countdown') dbg.skipCountdown();
          dbg.auto(true);
          const t0 = performance.now();
          dbg.sim(seconds);
          times.push(performance.now() - t0);
        }
        times.sort((a, b) => a - b);
        const ms = times[1];
        return { sim300TicksMs: +ms.toFixed(2), simPerFrameMs: +(ms / ticks).toFixed(4), ticks, simTrialsMs: times.map(t => +t.toFixed(2)) };
      },
    };
    return true;
  })()`);

  // ---- 1. boot + default quality + title quality pills + F3 HUD ----
  const bootInfo = await page.eval(`(() => {
    const dbg = window.__game;
    const t = id => (document.getElementById(id) || {}).textContent || '';
    const hud0 = document.getElementById('perf-hud');
    const initial = {
      bootMs: window.__bootMs || Math.round(performance.now()),
      quality: dbg.getQuality(),
      stored: localStorage.getItem('baoli_moto_quality_v1'),
      dataset: document.documentElement.dataset.quality,
      map: document.documentElement.dataset.map,
      pills: document.querySelectorAll('#title-quality .qual-btn').length,
      active: document.querySelector('#title-quality .qual-btn.active')?.dataset.qualId || null,
      hudHidden: hud0 ? hud0.classList.contains('hidden') : null,
    };
    const fastBtn = document.querySelector('#title-quality .qual-btn[data-qual-id="fast"]');
    if (fastBtn) fastBtn.click();
    const afterFast = {
      quality: dbg.getQuality(),
      stored: localStorage.getItem('baoli_moto_quality_v1'),
      dataset: document.documentElement.dataset.quality,
      active: document.querySelector('#title-quality .qual-btn.active')?.dataset.qualId || null,
    };
    const highBtn = document.querySelector('#title-quality .qual-btn[data-qual-id="high"]');
    if (highBtn) highBtn.click();
    const afterHigh = {
      quality: dbg.getQuality(),
      stored: localStorage.getItem('baoli_moto_quality_v1'),
      dataset: document.documentElement.dataset.quality,
      active: document.querySelector('#title-quality .qual-btn.active')?.dataset.qualId || null,
    };
    // F3 HUD toggle at title
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F3', bubbles: true }));
    const hud1 = document.getElementById('perf-hud');
    return { initial, afterFast, afterHigh, on: { hidden: hud1.classList.contains('hidden'), aria: hud1.getAttribute('aria-hidden') } };
  })()`);
  bootBase = num(bootInfo.initial.bootMs);
  results.boot = bootInfo;
  const waitHud = await sleep(650);
  const hudTitle = await page.eval(`(() => {
    const t = id => (document.getElementById(id) || {}).textContent || '';
    const el = document.getElementById('perf-hud');
    const vals = { fps: t('ph-fps'), ms: t('ph-ms'), calls: t('ph-calls'), parts: t('ph-parts'), chunks: t('ph-chunks'), qual: t('ph-qual'), scale: t('ph-scale') };
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F3', bubbles: true }));
    return { ...vals, hiddenAfter: el.classList.contains('hidden'), text: el.textContent };
  })()`);
  results.checks.f3Title = hudTitle;

  assert(bootInfo.initial.quality === 'high', 'clean profile boots on default high quality', bootInfo.initial.quality);
  assert(bootInfo.initial.hudHidden === true, 'F3 perf HUD is default-hidden', bootInfo.initial.hudHidden);
  assert(bootInfo.initial.pills === 3 && bootInfo.initial.active === 'high', 'title quality pills rendered with 3 tiers', bootInfo.initial);
  assert(bootInfo.afterFast.quality === 'fast' && bootInfo.afterFast.stored === 'fast' && bootInfo.afterFast.dataset === 'fast' && bootInfo.afterFast.active === 'fast', 'title pill switches to fast + persists localStorage', bootInfo.afterFast);
  assert(bootInfo.afterHigh.quality === 'high' && bootInfo.afterHigh.stored === 'high' && bootInfo.afterHigh.active === 'high', 'title pill restores high + persists localStorage', bootInfo.afterHigh);
  assert(bootInfo.on.hidden === false && bootInfo.on.aria === 'false', 'F3 shows #perf-hud', bootInfo.on);
  assert(hudTitle.hiddenAfter === true, 'F3 hides #perf-hud on second press');
  assert(/\d+/.test(hudTitle.calls) && Number(hudTitle.calls) > 0, 'perf HUD populates CALLS metric', hudTitle.calls);
  assert(/^\d+$/.test(hudTitle.parts) || /^\d+$/.test(String(hudTitle.parts)), 'perf HUD populates PARTS metric', hudTitle.parts);
  assert(/^\d+\s*\/\s*\d+$/.test(hudTitle.chunks), 'perf HUD populates CHUNKS built/total metric', hudTitle.chunks);
  assert(/高画质|HIGH/i.test(hudTitle.qual), 'perf HUD shows active quality', hudTitle.qual);
  assert(/%$/.test(hudTitle.scale), 'perf HUD shows render scale %', hudTitle.scale);
  assert(/FPS|CALLS|PARTS|CHUNKS|QUALITY/.test(hudTitle.text), 'perf HUD contains all metric labels', hudTitle.text);

  // ---- 2. chixiu (high) + hot switch ultra/fast mid-race ----
  await sleep(250);
  results.switches.chixiu = await clickMap('chixiu');
  assert(results.switches.chixiu.ok, 'map switch neon -> chixiu succeeded', results.switches.chixiu);
  assert(results.switches.chixiu.ms < 250, 'switchChixiuMs < 250ms (streaming + deferred audio)', results.switches.chixiu.ms);
  assert(results.switches.chixiu.builtAtStart < results.switches.chixiu.total, 'chixiu streams chunks (built at start < total)', results.switches.chixiu);
  const chixiuFull = await page.eval(`window.__perfBench.waitChunksFull(12000)`);
  results.checks.chixiuChunks = chixiuFull;
  assert(!chixiuFull.timedOut && chixiuFull.built === chixiuFull.total, 'chixiu chunks stream to completion', chixiuFull);
  await beginRace();
  const chixiuHigh = await measureConfig('chixiu_high', { frames: 120 });
  // Hot-switch mid-race, then start a fresh race at the same grid state for an
  // apples-to-apples quality tier measurement.
  const qChixiuUltra = await setQuality('ultra');
  assert(qChixiuUltra.ok && qChixiuUltra.id === 'ultra' && qChixiuUltra.stored === 'ultra' && qChixiuUltra.dataset === 'ultra', 'mid-race setQuality(ultra) hot-switches + persists', qChixiuUltra);
  await returnTitle();
  await beginRace();
  const chixiuUltra = await measureConfig('chixiu_ultra', { frames: 100, freeze: true });
  const qChixiuFast = await setQuality('fast');
  assert(qChixiuFast.ok && qChixiuFast.id === 'fast' && qChixiuFast.stored === 'fast' && qChixiuFast.dataset === 'fast', 'mid-race setQuality(fast) hot-switches + persists', qChixiuFast);
  await returnTitle();
  await beginRace();
  const chixiuFast = await measureConfig('chixiu_fast', { frames: 100, freeze: true });
  const qChixiuHigh = await setQuality('high');
  assert(qChixiuHigh.ok && qChixiuHigh.id === 'high' && qChixiuHigh.stored === 'high', 'mid-race setQuality(high) restores default', qChixiuHigh);
  results.checks.chixiuQuality = { ultra: qChixiuUltra, fast: qChixiuFast, high: qChixiuHigh };
  await returnTitle();

  // ---- 3. neon (high) + hot switch ultra/fast mid-race + F3 race HUD ----
  results.switches.neon = await clickMap('neon');
  assert(results.switches.neon.ok, 'map switch chixiu -> neon succeeded', results.switches.neon);
  assert(results.switches.neon.ms < 120, 'switchNeonMs < 120ms', results.switches.neon.ms);
  const neonFull = await page.eval(`window.__perfBench.waitChunksFull(12000)`);
  results.checks.neonChunks = neonFull;
  assert(!neonFull.timedOut && neonFull.built === neonFull.total, 'neon chunks stream to completion', neonFull);
  await beginRace();
  const neonHigh = await measureConfig('neon_high', { frames: 120 });
  const qNeonUltra = await setQuality('ultra');
  assert(qNeonUltra.ok && qNeonUltra.id === 'ultra' && qNeonUltra.stored === 'ultra', 'neon mid-race setQuality(ultra) hot-switches', qNeonUltra);
  await returnTitle();
  await beginRace();
  const neonUltra = await measureConfig('neon_ultra', { frames: 100, freeze: true });
  const qNeonFast = await setQuality('fast');
  assert(qNeonFast.ok && qNeonFast.id === 'fast' && qNeonFast.stored === 'fast', 'neon mid-race setQuality(fast) hot-switches', qNeonFast);
  await returnTitle();
  await beginRace();
  const neonFast = await measureConfig('neon_fast', { frames: 100, freeze: true });
  // F3 HUD during race with fast tier active
  await page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F3', bubbles: true }))`);
  await sleep(650);
  const hudRace = await page.eval(`(() => {
    const t = id => (document.getElementById(id) || {}).textContent || '';
    const el = document.getElementById('perf-hud');
    const r = { hidden: el.classList.contains('hidden'), fps: t('ph-fps'), calls: t('ph-calls'), parts: t('ph-parts'), chunks: t('ph-chunks'), qual: t('ph-qual'), scale: t('ph-scale') };
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F3', bubbles: true }));
    return { ...r, hiddenAfter: el.classList.contains('hidden') };
  })()`);
  results.checks.f3Race = hudRace;
  assert(hudRace.hidden === false && Number(hudRace.calls) > 0 && /^\d+\s*\/\s*\d+$/.test(hudRace.chunks) && /极速|FAST/i.test(hudRace.qual), 'F3 HUD works during race and reflects active quality', hudRace);
  assert(hudRace.hiddenAfter === true, 'F3 HUD hides again after race toggle');
  const qNeonHigh = await setQuality('high');
  assert(qNeonHigh.ok && qNeonHigh.id === 'high' && qNeonHigh.stored === 'high', 'neon mid-race setQuality(high) restores default', qNeonHigh);
  await returnTitle();

  // ---- 4. yunque (high) ----
  results.switches.yunque = await clickMap('yunque');
  assert(results.switches.yunque.ok, 'map switch to yunque succeeded', results.switches.yunque);
  const yunqueFull = await page.eval(`window.__perfBench.waitChunksFull(12000)`);
  results.checks.yunqueChunks = yunqueFull;
  assert(!yunqueFull.timedOut && yunqueFull.built === yunqueFull.total, 'yunque chunks stream to completion', yunqueFull);
  await beginRace();
  const yunqueHigh = await measureConfig('yunque_high', { frames: 120 });
  await returnTitle();

  // ---- 5. youchao (high) ----
  results.switches.youchao = await clickMap('youchao');
  assert(results.switches.youchao.ok, 'map switch to youchao succeeded', results.switches.youchao);
  const youchaoFull = await page.eval(`window.__perfBench.waitChunksFull(12000)`);
  results.checks.youchaoChunks = youchaoFull;
  assert(!youchaoFull.timedOut && youchaoFull.built === youchaoFull.total, 'youchao chunks stream to completion', youchaoFull);
  await beginRace();
  const youchaoHigh = await measureConfig('youchao_high', { frames: 120 });
  await returnTitle();

  // ---- 6. second-visit cached map switches ----
  results.switches.chixiuSecond = await clickMap('chixiu');
  assert(results.switches.chixiuSecond.ok, 'second visit to chixiu succeeded', results.switches.chixiuSecond);
  assert(results.switches.chixiuSecond.ms < 120, 'cached second-visit chixiu switch < 120ms', results.switches.chixiuSecond.ms);
  results.switches.neonSecond = await clickMap('neon');
  assert(results.switches.neonSecond.ok, 'second visit to neon succeeded', results.switches.neonSecond);
  assert(results.switches.neonSecond.ms < 120, 'cached second-visit neon switch < 120ms', results.switches.neonSecond.ms);

  // ---- 7. quality persistence across reload ----
  await page.eval(`window.__game.setQuality('fast'); window.__beforeReload = 1;`);
  await page.send('Page.reload', {});
  await sleep(300);
  await waitFor(() => page.eval(`!window.__beforeReload && !!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 15000, 'reload after quality persist');
  const persisted = await page.eval(`(() => ({
    id: window.__game.getQuality(),
    stored: localStorage.getItem('baoli_moto_quality_v1'),
    dataset: document.documentElement.dataset.quality,
    active: document.querySelector('#title-quality .qual-btn.active')?.dataset.qualId || null,
    bootMs: window.__bootMs || null,
  }))()`);
  results.checks.persistedReload = persisted;
  assert(persisted.id === 'fast' && persisted.stored === 'fast' && persisted.dataset === 'fast' && persisted.active === 'fast', 'quality persists in localStorage across reload', persisted);

  // ---- assertions against baseline / perf targets ----
  assert(chixiuHigh.avgCalls < 120, 'chixiu high avgCalls < 120', chixiuHigh.avgCalls);
  assert(neonHigh.avgCalls < 120, 'neon high avgCalls < 120', neonHigh.avgCalls);
  assert(num(neonHigh.simPerFrameMs) < BASELINE.neon.simPerFrameMs, 'neon high simPerFrameMs beats baseline', { after: neonHigh.simPerFrameMs, baseline: BASELINE.neon.simPerFrameMs });
  assert(num(chixiuHigh.simPerFrameMs) < BASELINE.chixiu.simPerFrameMs, 'chixiu high simPerFrameMs beats baseline', { after: chixiuHigh.simPerFrameMs, baseline: BASELINE.chixiu.simPerFrameMs });
  for (const [map, fast, ultra] of [['neon', neonFast, neonUltra], ['chixiu', chixiuFast, chixiuUltra]]) {
    assert(fast.avgCalls < ultra.avgCalls, `${map} fast avgCalls strictly < ultra`, { fast: fast.avgCalls, ultra: ultra.avgCalls });
    assert(fast.postPasses < ultra.postPasses, `${map} fast postPasses strictly < ultra`, { fast: fast.postPasses, ultra: ultra.postPasses });
    assert(fast.renderMs < ultra.renderMs, `${map} fast uncapped renderMs strictly < ultra`, { fast: fast.renderMs, ultra: ultra.renderMs, speedup: +(ultra.renderMs / Math.max(0.01, fast.renderMs)).toFixed(2) });
  }
  assert(results.switches.yunque.ms < 400, 'switchYunqueMs sane (<400ms)', results.switches.yunque.ms);
  assert(results.switches.youchao.ms < 400, 'switchYouchaoMs sane (<400ms)', results.switches.youchao.ms);

  // collect WebGL/console/page errors
  const allGlErrors = Object.entries(results.configs).flatMap(([k, v]) => (v.glErrors || []).map(e => ({ k, e })));
  results.checks.glErrors = allGlErrors;
  const pageErrs = page.errors();
  const loopErr = await page.eval(`window.__loopErr || null`);
  results.checks.pageErrors = pageErrs;
  results.checks.loopErr = loopErr;
  assert(allGlErrors.length === 0, 'zero WebGL errors across all configs / hot switches', allGlErrors);
  assert(pageErrs.length === 0, 'zero console / page errors', pageErrs);
  assert(!loopErr, 'no fatal frame-loop error', loopErr);

} catch (e) {
  failed = true;
  failureMsg = e && (e.stack || e.message) || String(e);
  console.error('FAIL:', failureMsg);
  try { if (page) { const errs = page.errors(); if (errs.length) console.error('page errors:', errs.join(' | ')); } } catch (_) {}
} finally {
  try { page?.ws?.close(); } catch (_) {}
  proc.kill();
  await sleep(300);
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (_) {}
}

if (!failed) {
  const C = results.configs;
  const comparison = {
    bootMs: { baseline: BASELINE.bootMs, after: bootBase, deltaMs: +(bootBase - BASELINE.bootMs).toFixed(1) },
    switchChixiuMs: { baseline: BASELINE.switchChixiuMs, after: results.switches.chixiu.ms, speedup: +(BASELINE.switchChixiuMs / Math.max(0.1, results.switches.chixiu.ms)).toFixed(2) },
    switchNeonMs: { baseline: BASELINE.switchNeonMs, after: results.switches.neon.ms, speedup: +(BASELINE.switchNeonMs / Math.max(0.1, results.switches.neon.ms)).toFixed(2) },
    neon: {}, chixiu: {},
  };
  for (const key of ['avgCalls', 'rafAvgMs', 'rafP95Ms', 'gpuFinishAvgMs', 'simPerFrameMs']) {
    for (const map of ['neon', 'chixiu']) {
      const b = BASELINE[map][key], a = C[map + '_high'][key];
      comparison[map][key] = { baseline: b, after: a, delta: +(a - b).toFixed(3), pct: +(((a - b) / b) * 100).toFixed(1), speedup: b > 0 ? +(b / Math.max(1e-6, a)).toFixed(2) : null };
    }
  }

  const out = { baseline: BASELINE, results, comparison, assertions };
  console.log('\n================ ROAD RASH PERF BENCH ================');
  console.log('BASELINE vs OPTIMIZED (high tier, headless 1440x900)');
  const row = (label, b, a, extra = '') => `${label.padEnd(22)} ${String(b).padStart(9)} -> ${String(a).padStart(9)}  ${extra}`;
  console.log(row('bootMs', BASELINE.bootMs, bootBase, `delta ${comparison.bootMs.deltaMs}ms`));
  console.log(row('switchChixiuMs', BASELINE.switchChixiuMs, results.switches.chixiu.ms, `${comparison.switchChixiuMs.speedup}x faster`));
  console.log(row('switchNeonMs', BASELINE.switchNeonMs, results.switches.neon.ms, `${comparison.switchNeonMs.speedup}x faster`));
  for (const key of ['avgCalls', 'rafAvgMs', 'rafP95Ms', 'gpuFinishAvgMs', 'simPerFrameMs']) {
    console.log(row('neon ' + key, BASELINE.neon[key], C.neon_high[key], `${comparison.neon[key].pct}% (${comparison.neon[key].speedup}x)`));
  }
  for (const key of ['avgCalls', 'rafAvgMs', 'rafP95Ms', 'gpuFinishAvgMs', 'simPerFrameMs']) {
    console.log(row('chixiu ' + key, BASELINE.chixiu[key], C.chixiu_high[key], `${comparison.chixiu[key].pct}% (${comparison.chixiu[key].speedup}x)`));
  }
  console.log('\nMAP SWITCH LATENCY');
  console.log(`boot: ${bootBase}ms | chixiu: ${results.switches.chixiu.ms}ms (built ${results.switches.chixiu.builtAtStart}/${results.switches.chixiu.total} at switch) | neon: ${results.switches.neon.ms}ms | yunque: ${results.switches.yunque.ms}ms | youchao: ${results.switches.youchao.ms}ms | cached chixiu#2: ${results.switches.chixiuSecond.ms}ms | cached neon#2: ${results.switches.neonSecond.ms}ms`);
  console.log('\nCONFIGS (map_quality)');
  const cols = ['avgCalls', 'avgParts', 'rafAvgMs', 'rafP95Ms', 'estFps', 'renderMs', 'gpuFinishAvgMs', 'postPasses', 'sim300TicksMs', 'simPerFrameMs', 'memUsedMB', 'scale', 'chunks'];
  console.log(['config'.padEnd(16), ...cols.map(c => c.padStart(12))].join(' '));
  for (const [label, v] of Object.entries(C)) {
    const chunks = `${v.chunksBuilt}/${v.chunksTotal}`;
    const vals = [v.avgCalls, v.avgParts, v.rafAvgMs, v.rafP95Ms, v.estFps, v.renderMs, v.gpuFinishAvgMs, v.postPasses, v.sim300TicksMs, v.simPerFrameMs, v.memUsedMB, v.renderScale, chunks];
    console.log([label.padEnd(16), ...vals.map(x => String(x).padStart(12))].join(' '));
  }
  console.log('\nCHECKS: ' + assertions.length + ' assertions passed');
  for (const a of assertions) if (a.detail !== null) console.log(`  ok ${a.msg}: ${JSON.stringify(a.detail)}`);
  console.log('\nJSON_BEGIN');
  console.log(JSON.stringify(out, null, 2));
  console.log('JSON_END');
  console.log('PERF BENCH OK');
} else {
  process.exitCode = 1;
}
