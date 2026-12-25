import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const port = Number(process.env.RR_FIX_PORT || 9391);
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-fixes-'));
const proc = spawn(chrome, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
  '--window-size=1440,900', fileUrl,
], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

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
    await sleep(50);
  }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}

let page;
try {
  await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok, 10000, 'chrome');
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  page = new CDP(new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl));
  await new Promise((res, rej) => { page.ws.addEventListener('open', res, { once: true }); page.ws.addEventListener('error', rej, { once: true }); });
  await page.send('Runtime.enable');
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 10000, 'game boot');

  // A real browser Enter on a focused map card must activate it, not trigger the global race shortcut.
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await page.eval(`document.activeElement && document.activeElement.blur(); 'blurred'`);
  const tab = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 };
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...tab });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...tab });
  await sleep(100);
  const tabStop = await page.eval(`({ tag: document.activeElement.tagName, id: document.activeElement.id, cls: document.activeElement.className })`);
  if (!tabStop.tag || tabStop.tag === 'BODY') throw new Error('Tab did not reach a control: ' + JSON.stringify(tabStop));
  const focused = await page.eval(`(() => { const card = document.querySelector('#map-select .map-card[data-map-id="yunque"]'); card.focus(); return document.activeElement === card; })()`);
  if (!focused) throw new Error('map card did not receive focus');
  const key = { key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  await sleep(200);
  const keyboard = await page.eval(`({ map: document.documentElement.dataset.map, state: window.__game.G.state })`);
  if (keyboard.map !== 'yunque' || keyboard.state !== 'title') throw new Error('focused map card Enter failed: ' + JSON.stringify(keyboard));

  const result = await page.eval(`(async () => {
    const dbg = window.__game, G = dbg.G, MP = dbg.MP, INPUT = dbg.INPUT;
    const $ = id => document.getElementById(id);
    const assert = (ok, msg) => { if (!ok) throw new Error('ASSERT: ' + msg); };
    const checks = {};
    document.querySelector('#map-select .map-card[data-map-id="neon"]').click();
    assert(document.documentElement.dataset.map === 'neon', 'click neon');

    // Text fields and focused controls keep their own keyboard defaults; global shortcuts stay out.
    const input = document.createElement('input');
    input.type = 'text'; document.body.appendChild(input); input.focus();
    checks.fieldKeepsDefault = input.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', key: 'q', bubbles: true, cancelable: true }));
    assert(checks.fieldKeepsDefault === true, 'KeyQ was prevented inside a text field');
    assert(document.documentElement.dataset.map === 'neon', 'KeyQ switched map from a text field');
    const start = $('btn-start'); start.focus();
    for (const [code, key] of [['Enter', 'Enter'], ['Space', ' ']]) {
      const ev = new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true });
      assert(start.dispatchEvent(ev) === true, code + ' was prevented on a focused button');
      assert(G.state === 'title', code + ' started a race from the focused title button');
    }
    input.remove(); start.blur();
    checks.focusedControlsKeepDefault = true;

    // Names keep 12 whole characters, lose control characters, and profile storage only keeps known string fields.
    const hostNameInput = $('lan-host-name'), oldHost = MP.hostName;
    const profileKey = 'baoli_moto_mp_profile_v1', oldProfile = localStorage.getItem(profileKey);
    try {
      localStorage.setItem(profileKey, JSON.stringify({ hostName: 'old', extra: 'must-drop' }));
      hostNameInput.value = ' A\u0001<' + '😀'.repeat(13) + ' ';
      hostNameInput.dispatchEvent(new Event('input', { bubbles: true }));
      assert(MP.hostName === 'A' + '😀'.repeat(11), 'name is not 12 whole code points: ' + MP.hostName);
      assert(Array.from(MP.hostName).length === 12, 'name code-point count');
      assert(!/[\u0000-\u001f<>]/.test(MP.hostName), 'name kept forbidden characters');
      assert(!Object.hasOwn(JSON.parse(localStorage.getItem(profileKey)), 'extra'), 'profile kept an unknown field');
    } finally {
      MP.hostName = oldHost; hostNameInput.value = '';
      if (oldProfile == null) localStorage.removeItem(profileKey); else localStorage.setItem(profileKey, oldProfile);
    }
    checks.nameAndProfile = true;

    // Nitro boost hysteresis: a new burst needs 15% of nitroMax, an active
    // burst continues until nitro <= 0.5, and holding Space re-fires after refill.
    {
      const BOOST_START_FRAC = 0.15;
      const EXPECTED_START = [15, 16.8, 13.5];
      const EXPECTED_BURST_FRAMES = [38, 40, 39];
      const EXPECTED_OVER_FRAMES = [76, 79, 79];
      const clearBoostKeys = () => { for (const k of Object.keys(INPUT.keys)) INPUT.keys[k] = false; };
      const freshBoost = (bike) => {
        clearBoostKeys();
        dbg.start(bike); dbg.skipCountdown();
        G.ais = []; G.traffic = []; G.pickups = []; G.hazards = [];
        const p = G.player;
        p.invuln = 0; p.alive = true; p.crashTimer = 0; p.finished = false;
        p.overdrive = 0; p.overdriveT = 0; p.nearBoostT = 0; p.nearCd = [];
        p.z = 120; p.lat = 0; p.latVel = 0; p.speed = 0;
        p.boosting = false; p._wasBoost = false; p.nitro = 0;
        return p;
      };
      const stepFrame = () => dbg.sim(1 / 60);
      const bikeResults = [];
      for (let bike = 0; bike < 3; bike++) {
        const p = freshBoost(bike);
        const start = p.nitroMax * BOOST_START_FRAC;
        assert(Math.abs(start - EXPECTED_START[bike]) < 1e-9, 'bike ' + bike + ' start threshold ' + start);
        const regenTick = 1.45 * p.spec.regen / 60;
        p.nitro = start - regenTick * 0.5;
        INPUT.keys.Space = true;
        stepFrame();
        assert(!p.boosting, 'bike ' + bike + ' boosted below 15% threshold');
        assert(p.nitro >= start, 'bike ' + bike + ' did not cross threshold in one regen tick');
        stepFrame();
        assert(p.boosting, 'bike ' + bike + ' did not trigger when 15% reached');
        // Reset to exactly the threshold so the burst length is deterministic
        // instead of inheriting the regen-tick overshoot.
        p.nitro = start; p.boosting = false; p._wasBoost = false;
        clearBoostKeys(); INPUT.keys.Space = true;
        stepFrame(); assert(p.boosting, 'bike ' + bike + ' did not trigger at exact 15%');
        let run = 1;
        while (p.boosting && run < 400) { stepFrame(); if (p.boosting) run++; }
        const expected = Math.ceil((start - 0.5) / (p.spec.boostDrain / 60));
        assert(run === EXPECTED_BURST_FRAMES[bike], 'bike ' + bike + ' burst frames ' + run + ' expected ' + EXPECTED_BURST_FRAMES[bike]);
        assert(run === expected || run === expected + 1, 'bike ' + bike + ' burst frames ' + run + ' expected ' + expected);
        assert(run / 60 >= 0.60, 'bike ' + bike + ' burst shorter than 0.60s: ' + run + ' frames');
        assert(p.nitro <= 0.5 + regenTick + 1e-9, 'bike ' + bike + ' burst did not stop at 0.5: ' + p.nitro);
        stepFrame();
        assert(!p.boosting, 'bike ' + bike + ' re-triggered before 15% refill');
        bikeResults.push({ bike, nitroMax: p.nitroMax, threshold: start, burstFrames: run, burstSec: +(run / 60).toFixed(3) });
        clearBoostKeys();
      }

      // From empty, holding Space waits for 15%, fires a full burst, and
      // automatically fires a second full burst after refilling from <=0.5.
      {
        const holdCycles = [];
        for (let bike = 0; bike < 3; bike++) {
          const p = freshBoost(bike);
          const start = p.nitroMax * BOOST_START_FRAC;
          const regenTick = 1.45 * p.spec.regen / 60;
          const expectedStartFrame = Math.ceil(start / regenTick);
          INPUT.keys.Space = true;
          const runs = [];
          let runStart = -1;
          let prevBoost = false, prevNitro = p.nitro;
          for (let f = 0; f < 6000; f++) {
            stepFrame();
            if (!prevBoost && p.boosting) assert(prevNitro >= start - 1e-9, 'bike ' + bike + ' started below 15%: ' + prevNitro);
            if (prevBoost) {
              if (prevNitro > 0.5) assert(p.boosting, 'bike ' + bike + ' dropped above 0.5: ' + prevNitro);
              else assert(!p.boosting, 'bike ' + bike + ' kept boosting at/below 0.5: ' + prevNitro);
            }
            if (p.boosting && runStart < 0) runStart = f;
            if (!p.boosting && runStart >= 0) {
              runs.push({ start: runStart, len: f - runStart });
              runStart = -1;
              if (runs.length === 2) break;
            }
            prevBoost = p.boosting; prevNitro = p.nitro;
          }
          assert(runs.length === 2, 'bike ' + bike + ' hold-to-refire did not produce two bursts: ' + JSON.stringify(runs));
          assert(runs[0].start === expectedStartFrame, 'bike ' + bike + ' first trigger frame ' + runs[0].start + ' expected ' + expectedStartFrame);
          assert(runs[0].len >= EXPECTED_BURST_FRAMES[bike] && runs[0].len <= EXPECTED_BURST_FRAMES[bike] + 1, 'bike ' + bike + ' first hold burst frames ' + runs[0].len + ' expected ' + EXPECTED_BURST_FRAMES[bike] + '..+' + (EXPECTED_BURST_FRAMES[bike] + 1));
          assert(runs[1].len >= EXPECTED_BURST_FRAMES[bike] && runs[1].len <= EXPECTED_BURST_FRAMES[bike] + 1, 'bike ' + bike + ' second hold burst frames ' + runs[1].len);
          const gap = runs[1].start - (runs[0].start + runs[0].len);
          // Refill time from the actual post-burst nitro (<= 0.5, allow up to one
          // regen tick on the stopping frame) to the 15% threshold.
          const expectedGap = Math.ceil((start - 0.5) / regenTick);
          assert(gap >= expectedGap - 2 && gap <= expectedGap + 30, 'bike ' + bike + ' refill gap ' + gap + ' expected ~' + expectedGap);
          assert(gap > 10, 'hold-cycle off gap too short (jitter): ' + gap);
          assert(runs[0].len !== 1 && runs[1].len !== 1, 'one-frame boost pulse');
          holdCycles.push({ bike, startFrame: runs[0].start, startSec: +(runs[0].start / 60).toFixed(3), burstFrames: runs[0].len, offFrames: gap, offSec: +(gap / 60).toFixed(3), secondBurstFrames: runs[1].len });
          clearBoostKeys();
        }
        checks.boostHoldCycle = holdCycles;
      }

      // Release / brake / block semantics.
      {
        const p = freshBoost(0);
        p.nitro = p.nitroMax; INPUT.keys.Space = true;
        stepFrame();
        assert(p.boosting, 'full nitro did not boost immediately');
        INPUT.keys.Space = false; stepFrame();
        assert(!p.boosting, 'releasing Space did not stop immediately');
        p.nitro = p.nitroMax; INPUT.keys.Space = true; INPUT.keys.KeyS = true;
        stepFrame(); assert(!p.boosting, 'brake triggered boost');
        INPUT.keys.KeyS = false; p.nitro = p.nitroMax;
        stepFrame(); assert(p.boosting, 'clearing brake did not resume boost');
        INPUT.keys.KeyS = true; stepFrame();
        assert(!p.boosting, 'brake did not stop active boost');
        INPUT.keys.KeyS = false; p.nitro = p.nitroMax; INPUT.keys.ShiftLeft = true;
        stepFrame(); assert(p.blocking && !p.boosting, 'block triggered boost');
        INPUT.keys.ShiftLeft = false; stepFrame(); assert(p.boosting, 'clearing block did not resume boost');
        INPUT.keys.ShiftLeft = true; stepFrame();
        assert(p.blocking && !p.boosting, 'block did not stop active boost');
        clearBoostKeys();
        checks.boostReleaseBrakeBlock = true;
      }

      // Full tank drains continuously and stops at 0.5.
      {
        const p = freshBoost(0);
        p.nitro = p.nitroMax; INPUT.keys.Space = true;
        stepFrame(); assert(p.boosting, 'full tank did not start boost');
        let run = 1;
        while (p.boosting && run < 600) { stepFrame(); if (p.boosting) run++; }
        const expected = Math.ceil((p.nitroMax - 0.5) / (p.spec.boostDrain / 60));
        assert(run === expected, 'full-tank burst frames ' + run + ' expected ' + expected);
        assert(p.nitro <= 0.5, 'full-tank stop nitro ' + p.nitro);
        for (let i = 0; i < 5; i++) { stepFrame(); assert(!p.boosting, 're-triggered soon after full-tank exhaustion'); }
        clearBoostKeys();
        checks.boostFullTank = { frames: run, stopNitro: +p.nitro.toFixed(3) };
      }

      // Respawn and race reset clear stale boost state and keep threshold semantics.
      {
        const p = freshBoost(0);
        p.nitro = 10; p.boosting = true; p._wasBoost = true; p.alive = false; p.crashTimer = 0.01;
        INPUT.keys.Space = true;
        stepFrame();
        assert(p.alive && p.crashTimer === 0, 'respawn did not complete');
        assert(!p.boosting && !p._wasBoost, 'respawn kept stale boost state');
        stepFrame();
        assert(!p.boosting, 'respawn triggered boost below 15%');
        p.boosting = true; p._wasBoost = true; p.nitro = 1;
        clearBoostKeys();
        dbg.start(0); dbg.skipCountdown();
        const rp = G.player;
        assert(!rp.boosting && !rp._wasBoost, 'race reset kept stale boost state');
        assert(Math.abs(rp.nitro - rp.nitroMax * 0.72) < 1e-6, 'race reset nitro ' + rp.nitro);
        G.ais = []; G.traffic = []; G.pickups = []; G.hazards = []; rp.invuln = 0;
        INPUT.keys.Space = true; stepFrame();
        assert(rp.boosting, 'reset at 72% did not resume boost');
        clearBoostKeys();
        checks.boostRespawnReset = true;
      }

      // Overdrive keeps its halved drain during a hysteresis burst.
      {
        const overResults = [];
        for (let bike = 0; bike < 3; bike++) {
          const p = freshBoost(bike);
          const start = p.nitroMax * BOOST_START_FRAC;
          p.overdrive = 100; p.overdriveT = 3; p.nitro = start; INPUT.keys.Space = true;
          stepFrame(); assert(p.boosting, 'bike ' + bike + ' overdrive threshold burst did not start');
          let run = 1;
          while (p.boosting && run < 300) { stepFrame(); if (p.boosting) run++; }
          const expected = Math.ceil((start - 0.5) / (p.spec.boostDrain * 0.5 / 60));
          assert(run === EXPECTED_OVER_FRAMES[bike], 'bike ' + bike + ' overdrive burst frames ' + run + ' expected ' + EXPECTED_OVER_FRAMES[bike]);
          assert(run === expected || run === expected + 1, 'bike ' + bike + ' overdrive burst frames ' + run + ' expected ' + expected);
          assert(run > EXPECTED_BURST_FRAMES[bike], 'bike ' + bike + ' overdrive did not keep longer burst');
          clearBoostKeys();
          overResults.push({ bike, frames: run, sec: +(run / 60).toFixed(3) });
        }
        checks.boostOverdrive = overResults;
      }
      checks.boostBikes = bikeResults;
    }

    // HUD nitro cells share the real boost threshold: cell 1 lights exactly
    // when a new burst can start (BOOST_START_FRAC = 15%), and the remaining
    // cells spread evenly up to a full tank. HUD is rendered through the real
    // uiUpdateHUD path.
    {
      const BOOST_START_FRAC = 0.15;
      const clearBoostKeys = () => { for (const k of Object.keys(INPUT.keys)) INPUT.keys[k] = false; };
      const freshBoost = (bike) => {
        clearBoostKeys();
        dbg.start(bike); dbg.skipCountdown();
        G.ais = []; G.traffic = []; G.pickups = []; G.hazards = [];
        const p = G.player;
        p.invuln = 0; p.alive = true; p.crashTimer = 0; p.finished = false;
        p.overdrive = 0; p.overdriveT = 0; p.nearBoostT = 0; p.nearCd = [];
        p.z = 120; p.lat = 0; p.latVel = 0; p.speed = 0;
        p.boosting = false; p._wasBoost = false; p.nitro = 0;
        return p;
      };
      const cells = () => {
        dbg.uiUpdateHUD();
        const all = Array.from(document.querySelectorAll('#nitro-cells i'));
        return { total: all.length, lit: all.filter(c => c.classList.contains('on')).length };
      };
      const stepFrame = () => dbg.sim(1 / 60);
      const prevFrozen = G.frozen;
      dbg.freeze(true);
      try {
        const hudBikes = [];
        for (let bike = 0; bike < 3; bike++) {
          const p = freshBoost(bike);
          const start = p.nitroMax * BOOST_START_FRAC;
          const shape = cells();
          assert(shape.total === 14, 'bike ' + bike + ' unexpected nitro cell count ' + shape.total);
          const fracAt = (k) => k === shape.total ? 1 : BOOST_START_FRAC + (k - 1) * (1 - BOOST_START_FRAC) / (shape.total - 1);
          const resetBoost = () => { clearBoostKeys(); p.boosting = false; p._wasBoost = false; p.alive = true; p.crashTimer = 0; p.overdrive = 0; p.overdriveT = 0; };

          // Below 15% (including empty and tiny values): 0 cells lit and Space cannot start.
          for (const frac of [0, 1e-6, 0.05, 0.1499]) {
            p.nitro = p.nitroMax * frac;
            assert(cells().lit === 0, 'bike ' + bike + ' lit cells below 15% at ' + frac + ': ' + cells().lit);
            resetBoost(); INPUT.keys.Space = true; stepFrame();
            assert(!p.boosting, 'bike ' + bike + ' boosted below 15% at ' + frac);
          }
          clearBoostKeys();

          // Floats just below/at/above the 15% boundary: cell 1 shares canBoost.
          const belowBoundary = start - Math.max(1e-9, start * 1e-12);
          p.nitro = belowBoundary;
          assert(cells().lit === 0, 'bike ' + bike + ' cell 1 lit below 15%: ' + cells().lit);
          resetBoost(); INPUT.keys.Space = true; stepFrame();
          assert(!p.boosting, 'bike ' + bike + ' boosted below threshold from HUD boundary');
          clearBoostKeys();

          p.nitro = start;
          assert(cells().lit === 1, 'bike ' + bike + ' cell 1 not lit alone at 15%: ' + cells().lit);
          resetBoost(); INPUT.keys.Space = true; stepFrame();
          assert(p.boosting, 'bike ' + bike + ' Space did not start boost with 1 cell lit');
          clearBoostKeys();

          p.nitro = start + Math.max(1e-9, start * 1e-12);
          assert(cells().lit === 1, 'bike ' + bike + ' unexpected cells just above 15%: ' + cells().lit);
          resetBoost(); INPUT.keys.Space = true; stepFrame();
          assert(p.boosting, 'bike ' + bike + ' Space did not start boost just above 15%');
          clearBoostKeys();

          // Specific thresholds: cell 1 = 15%, cell 2 = 21.538%, cell 14 = 100%.
          assert(Math.abs(fracAt(2) - 0.2153846153846154) < 1e-12, 'bike ' + bike + ' cell 2 formula ' + fracAt(2));
          p.nitro = p.nitroMax * fracAt(2);
          assert(cells().lit === 2, 'bike ' + bike + ' cell 2 threshold lit ' + cells().lit);
          p.nitro = p.nitroMax * (fracAt(2) - 1e-9);
          assert(cells().lit === 1, 'bike ' + bike + ' cell 2 lit below threshold: ' + cells().lit);
          p.nitro = p.nitroMax;
          assert(cells().lit === shape.total, 'bike ' + bike + ' full tank not all cells lit: ' + cells().lit);

          // Measure every cell threshold through the real HUD (bisection).
          const measured = [];
          for (let k = 1; k <= shape.total; k++) {
            let lo = 0, hi = p.nitroMax;
            for (let it = 0; it < 52; it++) {
              const mid = (lo + hi) / 2;
              p.nitro = mid;
              if (cells().lit >= k) hi = mid; else lo = mid;
            }
            measured.push(hi / p.nitroMax);
          }
          for (let k = 1; k <= shape.total; k++) {
            const expected = fracAt(k);
            assert(Math.abs(measured[k - 1] - expected) < 1e-9, 'bike ' + bike + ' cell ' + k + ' threshold ' + measured[k - 1] + ' expected ' + expected);
          }
          assert(Math.abs(measured[0] - BOOST_START_FRAC) < 1e-9, 'bike ' + bike + ' cell 1 threshold ' + measured[0]);
          assert(Math.abs(measured[1] - fracAt(2)) < 1e-9, 'bike ' + bike + ' cell 2 measured threshold ' + measured[1]);
          assert(measured[shape.total - 1] === 1, 'bike ' + bike + ' cell 14 threshold ' + measured[shape.total - 1]);

          // Dense sweep: lit cells are monotonic, and lit >= 1 iff a new burst
          // is allowed (no "HUD lit but Space does nothing" interval, including
          // float boundaries around each cell threshold).
          const probes = [0, p.nitroMax, belowBoundary, start, start + Math.max(1e-9, start * 1e-12)];
          for (let s = 0; s <= 200; s++) probes.push(p.nitroMax * s / 200);
          for (let k = 1; k <= shape.total; k++) {
            const t = p.nitroMax * fracAt(k);
            probes.push(t - Math.max(1e-9, t * 1e-12), t, t + Math.max(1e-9, t * 1e-12));
          }
          probes.sort((a, b) => a - b);
          let prevLit = -1;
          for (const v of probes) {
            const nitro = Math.min(p.nitroMax, Math.max(0, v));
            p.nitro = nitro; resetBoost();
            const lit = cells().lit;
            assert(lit >= prevLit, 'bike ' + bike + ' HUD cells not monotonic at nitro ' + nitro + ': ' + prevLit + ' -> ' + lit);
            prevLit = lit;
            const shouldBoost = p.nitro >= p.nitroMax * BOOST_START_FRAC;
            assert((lit >= 1) === shouldBoost, 'bike ' + bike + ' HUD/boost mismatch at nitro ' + nitro + ' (' + (nitro / p.nitroMax).toFixed(5) + '): lit=' + lit + ' shouldBoost=' + shouldBoost);
            clearBoostKeys(); INPUT.keys.Space = true; stepFrame();
            assert(p.boosting === shouldBoost, 'bike ' + bike + ' Space mismatch at nitro ' + nitro + ': boosting=' + p.boosting + ' expected=' + shouldBoost);
          }
          clearBoostKeys();
          hudBikes.push({ bike, nitroMax: p.nitroMax, threshold: start, cells: shape.total, cellThresholdsPct: measured.map(v => +(v * 100).toFixed(3)), cell1Frac: measured[0], cell2Frac: measured[1], cell14Frac: measured[shape.total - 1] });
        }
        checks.boostHud = hudBikes;
      } finally {
        clearBoostKeys();
        dbg.freeze(prevFrozen);
      }
    }

    // Solo results: retry and garage stay usable.
    dbg.start(0); dbg.skipCountdown(); dbg.finishNow(); dbg.results();
    assert(G.state === 'results', 'solo results state');
    assert(!$('btn-retry').classList.contains('hidden') && !$('btn-retry').disabled, 'solo retry hidden/disabled');
    assert($('res-guest-wait').classList.contains('hidden'), 'solo waiting hint visible');
    assert($('btn-garage-label').textContent.trim() === '更换座驾', 'solo garage label');
    $('btn-garage').click();
    assert(G.state === 'title', 'solo garage did not return to title');
    checks.soloResults = true;

    // A guest finishing alone cannot retry locally; garage/pause offer leaving the room instead.
    dbg.start(0); dbg.skipCountdown(); dbg.finishNow();
    const saved = { active: MP.active, role: MP.role, joined: MP.joined, connDc: MP.connDc, leaveOpen: MP.leaveOpen };
    try {
      MP.active = true; MP.role = 'guest'; MP.joined = true; MP.connDc = null; MP.leaveOpen = false;
      dbg.results();
      assert($('btn-retry').classList.contains('hidden') && $('btn-retry').disabled, 'guest retry still visible/enabled');
      assert(!$('res-guest-wait').classList.contains('hidden'), 'guest waiting hint hidden');
      assert($('btn-garage-label').textContent.includes('离开对局'), 'guest garage label not leave');
      $('btn-garage').click();
      assert(!$('mp-leave').classList.contains('hidden'), 'guest garage did not open leave confirmation');
      assert(G.state === 'results', 'guest garage left results locally');
    } finally {
      MP.active = saved.active; MP.role = saved.role; MP.joined = saved.joined; MP.connDc = saved.connDc;
      if (MP.leaveOpen) { MP.leaveOpen = saved.leaveOpen; $('mp-leave').classList.add('hidden'); }
    }
    checks.guestResults = true;

    // Hiding the page sends a neutral input frame and releases locally held keys.
    const oldKeys = INPUT.keys, oldConn = MP.connDc, oldActive = MP.active, oldRole = MP.role, oldJoined = MP.joined;
    const sent = [];
    INPUT.keys = { KeyW: true, Space: true };
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      MP.active = true; MP.role = 'guest'; MP.joined = true;
      MP.connDc = { readyState: 'open', send: s => sent.push(JSON.parse(s)) };
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      delete document.hidden; INPUT.keys = oldKeys; MP.connDc = oldConn; MP.active = oldActive; MP.role = oldRole; MP.joined = oldJoined;
    }
    assert(sent.length === 1 && sent[0].t === 'in' && sent[0].k.length === 6 && sent[0].k.every(v => v === 0), 'hidden guest did not send neutral inputs: ' + JSON.stringify(sent));
    assert(Object.keys(INPUT.keys).length === 0, 'hidden guest kept local inputs pressed');
    checks.hiddenGuestNeutralized = true;

    // Restarting during the old GO-hide animation must not let its inner timer hide the new countdown.
    dbg.start(0);
    const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise(r => setTimeout(r, 20)); } return false; };
    assert(await until(() => G.state === 'race' && $('cd-num').textContent === '暴走!', 7000), 'countdown never reached GO');
    await new Promise(r => setTimeout(r, 470)); // old outer hide fired; its inner hide is still pending
    dbg.start(0);
    await new Promise(r => setTimeout(r, 480));
    assert(G.state === 'countdown', 'restarted race did not stay in countdown');
    assert(!$('countdown').classList.contains('hidden'), 'old GO hide timer hid the restarted countdown');
    checks.countdownRestart = true;
    return { checks, finalState: G.state, map: document.documentElement.dataset.map };
  })()`);
  // Corrupt map/profile storage falls back safely, and a host's answer draft survives redraw.
  await page.eval(`localStorage.setItem('baoli_moto_map_v1', '__proto__'); localStorage.setItem('baoli_moto_mp_profile_v1', '[]'); 'corrupt storage seeded'`);
  await page.send('Page.reload', { ignoreCache: true });
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G.state === 'title')`), 10000, 'boot for draft test');
  const storageRecovery = await page.eval(`(() => {
    const g = window.__game, i = document.getElementById('lan-host-name');
    const before = { map: document.documentElement.dataset.map, info: g.mapInfo().id };
    i.value = '修复验证'; i.dispatchEvent(new Event('input', { bubbles: true }));
    return { ...before, name: g.MP.hostName, saved: JSON.parse(localStorage.getItem('baoli_moto_mp_profile_v1')) };
  })()`);
  if (storageRecovery.map !== 'neon' || storageRecovery.info !== 'neon') throw new Error('bad map id escaped fallback: ' + JSON.stringify(storageRecovery));
  if (storageRecovery.name !== '修复验证' || storageRecovery.saved.hostName !== '修复验证' || Array.isArray(storageRecovery.saved)) throw new Error('bad profile storage did not recover: ' + JSON.stringify(storageRecovery));
  await page.eval(`document.getElementById('btn-lan').click(); document.getElementById('btn-lan-host').click(); 'opened'`);
  await waitFor(() => page.eval(`(() => { const MP = window.__game.MP; return MP.active && MP.role === 'host' && MP.invites.length === 3 && MP.invites.every(s => s.state === 'offer'); })()`), 15000, 'host invitations ready');
  await page.eval(`document.getElementById('lan-ans-0').focus(); 'focused'`);
  const draft = 'invalid-answer-DRAFT-keep-me';
  await page.send('Input.insertText', { text: draft });
  const enteredDraft = await page.eval(`document.getElementById('lan-ans-0').value`);
  if (enteredDraft !== draft) throw new Error('draft was not typed: ' + JSON.stringify(enteredDraft));
  await page.eval(`(() => { const b = [...document.querySelectorAll('#lan-invites .lan-slot')[0].querySelectorAll('button')].find(x => x.textContent === '接受答复'); b.click(); return 'submitted'; })()`);
  await waitFor(() => page.eval(`window.__game.MP.invites[0].status.startsWith('答复码无效')`), 5000, 'invalid-answer redraw');
  const draftAfter = await page.eval(`({ value: document.getElementById('lan-ans-0').value, model: window.__game.MP.invites[0].answerDraft })`);
  if (draftAfter.value !== draft || draftAfter.model !== draft) throw new Error('host answer draft lost on invalid-answer redraw: ' + JSON.stringify(draftAfter));
  console.log(JSON.stringify({ checks: { ...result.checks, corruptStorageFallback: true, hostAnswerDraft: true } }, null, 2));
  const errors = page.errors();
  if (errors.length) throw new Error('page errors:\n' + errors.join('\n'));
  console.log('REGRESSION FIXES TEST OK');
} catch (e) {
  console.error('REGRESSION FIXES TEST FAILED', e);
  try { if (page) console.error('page errors', page.errors()); } catch {}
  process.exitCode = 1;
} finally {
  try { page?.ws.close(); } catch {}
  proc.kill();
  await sleep(300);
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
}
