import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const port = Number(process.env.RR_NEAR_PORT || 9353);
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-near-'));
const proc = spawn(chrome, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
  '--window-size=480,320', fileUrl,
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
    await sleep(100);
  }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}

let page;
try {
  await waitFor(async () => {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`);
    return r.ok;
  }, 10000, 'chrome');
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = list.find(t => t.type === 'page');
  page = new CDP(new WebSocket(target.webSocketDebuggerUrl));
  await new Promise((res, rej) => { page.ws.addEventListener('open', res, { once: true }); page.ws.addEventListener('error', rej, { once: true }); });
  await page.send('Runtime.enable');
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state)`), 10000, 'game boot');

  const result = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G, INPUT = dbg.INPUT;
    const fakeVP = Array(16).fill(0); fakeVP[15] = 1; G.camVP = fakeVP;
    const DIMS = [[1.05, 2.2], [1.22, 2.85], [1.0, 2.0]];
    const assert = (ok, msg) => { if (!ok) throw new Error('ASSERT: ' + msg); };
    const clearKeys = () => { for (const k of Object.keys(INPUT.keys)) INPUT.keys[k] = false; };
    const clearPulse = () => { for (const id of ['nitro-wrap', 'overdrive-box']) document.getElementById(id).classList.remove('neargain'); };
    const streamCount = () => dbg.PARTS.list.filter(p => p.kind === 6).length;
    const assertNoNearPop = (label) => assert(document.querySelectorAll('.pop.nearhit').length === 0, label + ' near pop should not exist');
    const fresh = () => {
      clearKeys();
      dbg.start(0); dbg.skipCountdown();
      document.querySelectorAll('.pop.nearhit').forEach(e => e.remove());
      G.fx.camKick = 0; G.fx.boostVis = 0;
      G.ais = []; G.pickups = []; G.hazards = [];
      const p = G.player;
      p.invuln = 0; p.alive = true; p.crashTimer = 0; p.finished = false;
      p.nitro = 50; p.overdrive = 0; p.overdriveT = 0; p.nearCd = []; p.nearBoostT = 0;
      p.stats.nearMisses = 0; p.score.style = 0; p.combo = 0; p.comboTime = 0;
      p.z = 100; p.lat = 0; p.latVel = 0; p.speed = 0; p.nextSectorIdx = 0;
      return p;
    };
    const oneCar = (type) => {
      const car = G.traffic.find(c => c.def.type === type);
      assert(car, 'missing traffic type ' + type);
      G.traffic = [car];
      car.lat = 0; car.wobble = 0; car.passed = false; car.curZ = 500; car.prevZ = car.curZ;
      return car;
    };
    const putBehind = (p, car, dims, clearance) => {
      car.prevZ = car.curZ;
      p.z = car.curZ + dims[1] - 0.8; p.lat = clearance + 0.35; p.latVel = 0; p.speed = 46;
    };

    const typeResults = [];
    for (const type of [0, 1, 2]) {
      const p = fresh(), car = oneCar(type), dims = DIMS[type], clearance = dims[0] + 0.6;
      putBehind(p, car, dims, clearance);
      INPUT.keys.KeyW = true;
      dbg.sim(0.12);
      assert(p.stats.nearMisses === 1, 'type ' + type + ' near count ' + p.stats.nearMisses);
      assert(p.score.style === 85, 'type ' + type + ' style score ' + p.score.style);
      assert(p.nitro > 59.9 && p.nitro < 60.4, 'type ' + type + ' nitro ' + p.nitro);
      assert(p.overdrive === 6, 'type ' + type + ' overdrive ' + p.overdrive);
      assert(p.nearBoostT > 0, 'type ' + type + ' pulse timer missing');
      assert(p.nearCd[0] >= 0, 'type ' + type + ' per-player cooldown missing');
      assert(streamCount() === 12, 'type ' + type + ' streamline count ' + streamCount());
      assert(Math.abs(G.fx.camKick - 0.26) < 1e-9, 'type ' + type + ' camKick ' + G.fx.camKick);
      assertNoNearPop('type ' + type);
      typeResults.push({ type, nitro: +p.nitro.toFixed(2), od: p.overdrive, style: p.score.style, vfx: streamCount(), camKick: G.fx.camKick });
    }

    for (const off of [-0.2, 0]) {
      const p = fresh(), car = oneCar(0), dims = DIMS[0], clearance = dims[0] + 0.6;
      p.z = car.curZ + dims[1] + off; p.lat = clearance + 0.35; p.latVel = 0; p.speed = 0;
      dbg.sim(1 / 60);
      assert(p.stats.nearMisses === 0, 'parallel/not-crossed frame triggered at offset ' + off);
      assert(streamCount() === 0, 'not-crossed frame spawned streamlines');
      assertNoNearPop('not-crossed frame');
    }

    {
      const p = fresh(), car = oneCar(0), dims = DIMS[0], clearance = dims[0] + 0.6;
      putBehind(p, car, dims, clearance);
      INPUT.keys.KeyW = true;
      dbg.sim(0.12);
      assert(p.stats.nearMisses === 1, 'repeat setup first pass');
      putBehind(p, car, dims, clearance);
      dbg.sim(0.12);
      assert(p.stats.nearMisses === 1, 'cooldown failed');
      dbg.setTime(G.raceTime + 1.5);
      putBehind(p, car, dims, clearance);
      dbg.sim(0.12);
      assert(p.stats.nearMisses === 2, 'same-car repeat after cooldown failed: ' + p.stats.nearMisses);
    }

    {
      const p = fresh();
      p.overdriveT = 2; p.overdrive = 100; p.nitro = 50;
      clearPulse();
      const car = oneCar(0), dims = DIMS[0], clearance = dims[0] + 0.6;
      putBehind(p, car, dims, clearance);
      INPUT.keys.KeyW = true;
      dbg.sim(0.12);
      assert(p.stats.nearMisses === 1, 'active-overdrive near missing');
      assertNoNearPop('active-overdrive');
      assert(document.getElementById('nitro-wrap').classList.contains('neargain'), 'active-overdrive nitro pulse missing');
      assert(!document.getElementById('overdrive-box').classList.contains('neargain'), 'active-overdrive should not pulse overdrive');
      assert(streamCount() === 12, 'active-overdrive streamline missing');
    }

    {
      const p = fresh();
      p.nitro = p.nitroMax; p.overdrive = 98;
      clearPulse();
      const car = oneCar(0), dims = DIMS[0], clearance = dims[0] + 0.6;
      putBehind(p, car, dims, clearance);
      INPUT.keys.KeyW = true;
      dbg.sim(0.12);
      assert(p.stats.nearMisses === 1, 'clamped-gain near missing');
      assertNoNearPop('clamped-gain');
      assert(!document.getElementById('nitro-wrap').classList.contains('neargain'), 'full nitro should not pulse');
      assert(document.getElementById('overdrive-box').classList.contains('neargain'), 'clamped-gain overdrive pulse missing');
      assert(streamCount() === 12, 'clamped-gain streamline missing');
    }

    {
      const p = fresh();
      p.nitro = p.nitroMax; p.overdrive = 100; p.overdriveT = 2;
      clearPulse();
      const car = oneCar(0), dims = DIMS[0], clearance = dims[0] + 0.6;
      putBehind(p, car, dims, clearance);
      INPUT.keys.KeyW = true;
      dbg.sim(0.12);
      assert(p.stats.nearMisses === 1, 'zero-gain near missing');
      assert(p.nearBoostT > 0, 'zero-gain speed pulse missing');
      assertNoNearPop('zero-gain');
      assert(!document.getElementById('nitro-wrap').classList.contains('neargain') && !document.getElementById('overdrive-box').classList.contains('neargain'), 'zero-gain HUD pulse should stay off');
      assert(streamCount() === 12, 'zero-gain streamline missing');
    }

    {
      const p = fresh();
      G.traffic = [];
      p.nitro = 0; p.overdrive = 0; p.overdriveT = 0; p.nearBoostT = 0; p.speed = 46;
      clearKeys(); INPUT.keys.KeyW = true;
      dbg.sim(0.2);
      assert(Math.abs(p.speed - 46) < 1e-6, 'base speed should stay at 46, got ' + p.speed);
      p.nearBoostT = 0.4;
      dbg.sim(0.2);
      assert(p.speed > 46.5 && p.speed <= 49.001, 'pulse speed ' + p.speed);
      dbg.sim(0.6);
      assert(Math.abs(p.speed - 46) < 0.01, 'speed should settle back to 46, got ' + p.speed);
    }

    return { typeResults, finalState: G.state };
  })()`);
  console.log('near-miss scenario results', JSON.stringify(result));
  const errors = page.errors();
  if (errors.length) throw new Error('page errors:\n' + errors.join('\n'));
  console.log('NEAR TEST OK');
} catch (e) {
  console.error('NEAR TEST FAILED', e);
  try { if (page) console.error('page errors', page.errors()); } catch {}
  process.exitCode = 1;
} finally {
  try { page?.ws.close(); } catch {}
  proc.kill();
  await sleep(300);
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
}
