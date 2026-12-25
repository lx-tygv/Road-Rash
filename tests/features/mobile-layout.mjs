import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const port = Number(process.env.RR_MOBILE_PORT || 9401);
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-mobile-'));
const outDir = path.join(root, 'artifacts', 'verification', 'regression', 'fix');
const shotsDir = path.join(outDir, 'shots');
fs.mkdirSync(shotsDir, { recursive: true });
const proc = spawn(chrome, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
  '--autoplay-policy=no-user-gesture-required', '--window-size=390,844', fileUrl,
  '--mute-audio',
], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const overlap = (a, b) => a.x < b.right - 0.5 && b.x < a.right - 0.5 && a.y < b.bottom - 0.5 && b.y < a.bottom - 0.5;
const inside = (r, w = 390, h = 844) => r.x >= -0.5 && r.y >= -0.5 && r.right <= w + 0.5 && r.bottom <= h + 0.5;

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.ex = []; this.console = [];
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id) {
        const p = this.pending.get(m.id); if (!p) return;
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') this.ex.push(m.params.exceptionDetails);
      else if (m.method === 'Runtime.consoleAPICalled') {
        const txt = (m.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
        if (m.params.type === 'error') this.console.push(txt);
      }
    });
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id; this.pending.set(id, { resolve, reject });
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
  const t = Date.now(); let last;
  while (Date.now() - t < ms) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(50);
  }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}

let page;
try {
  await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok, 10000, 'chrome');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  page = new CDP(new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl));
  await new Promise((res, rej) => { page.ws.addEventListener('open', res, { once: true }); page.ws.addEventListener('error', rej, { once: true }); });
  await page.send('Runtime.enable'); await page.send('Page.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false, screenWidth: 390, screenHeight: 844 });
  await page.send('Page.reload');
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 12000, 'game boot');
  if ((await page.eval('({ w: innerWidth, h: innerHeight })')).w !== 390) throw new Error('viewport is not 390 wide');

  const shot = async name => {
    const png = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    const file = path.join(shotsDir, name + '.png');
    fs.writeFileSync(file, Buffer.from(png.data, 'base64'));
    return file;
  };
  const evidence = { viewport: '390x844 Chrome headless; not a real phone', runs: {} };
  const maps = [
    { id: 'neon', z: 3300 }, { id: 'yunque', z: 4200 }, { id: 'chixiu', z: 5700 }, { id: 'youchao', z: 6380 }, { id: 'ashen', z: 6840 },
  ];
  for (const map of maps) {
    await page.eval(`document.querySelector('#map-select .map-card[data-map-id="${map.id}"]').click()`);
    await waitFor(() => page.eval(`document.documentElement.dataset.map === '${map.id}' && window.__game.G.state === 'title'`), 5000, map.id + ' title');
    await sleep(350);
    await page.eval(`(() => { const d = window.__game; d.start(0); d.skipCountdown(); d.auto(true); d.warp(${map.z}, 0, 1); d.sim(0.35); })()`);
    await sleep(160);
    const race = await page.eval(`(() => {
      const rect = sel => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom, scrollW: el.scrollWidth, clientW: el.clientWidth }; };
      const r = {}; for (const s of ['.hud-tl', '.hud-tr', '.hud-top', '.hud-bl', '.hud-br', '.speedo', '#banner']) r[s] = rect(s);
      return { rects: r, state: window.__game.G.state, w: innerWidth, h: innerHeight };
    })()`);
    await shot(`race-${map.id}-top`);
    evidence.runs[map.id] = { race };

    await page.eval(`window.__game.finishNow(); window.__game.results()`);
    await waitFor(() => page.eval(`document.getElementById('results').classList.contains('ready')`), 5000, map.id + ' results ready');
    await sleep(200);
    await page.eval(`document.getElementById('results').scrollTop = 0`);
    await sleep(80);
    const top = await page.eval(`(() => {
      const el = document.getElementById('results'), cs = getComputedStyle(el);
      const rect = sel => { const n = document.querySelector(sel); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom, scrollW: n.scrollWidth, clientW: n.clientWidth }; };
      const r = { results: rect('#results'), main: rect('.res-main'), retry: rect('#btn-retry'), garage: rect('#btn-garage'), wait: rect('#res-guest-wait'), docScrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth };
      const lines = sel => { const n = document.querySelector(sel), range = document.createRange(); range.selectNodeContents(n); return Array.from(range.getClientRects()).filter(q => q.width > 0.5).length; };
      const catClip = Array.from(document.querySelectorAll('.cat-name')).map(n => ({ text: n.textContent.trim(), scrollW: n.scrollWidth, clientW: n.clientWidth }));
      return { state: window.__game.G.state, rects: r, overflowY: cs.overflowY, overflowX: cs.overflowX, scrollH: el.scrollHeight, clientH: el.clientHeight, scrollT: el.scrollTop, ctaLines: lines('.res-actions .cta-main'), garageLines: lines('#btn-garage-label'), catClip };
    })()`);
    const topFile = await shot(`results-${map.id}-top`);
    await page.eval(`{ const el = document.getElementById('results'); el.scrollTop = el.scrollHeight; }`);
    await sleep(100);
    const bottom = await page.eval(`(() => {
      const el = document.getElementById('results'); const rect = sel => { const n = document.querySelector(sel); if (!n) return null; const r = n.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom, hitButton: hit && hit.closest('button') ? hit.closest('button').id : null }; };
      return { scrollT: el.scrollTop, maxScroll: el.scrollHeight - el.clientHeight, retry: rect('#btn-retry'), garage: rect('#btn-garage') };
    })()`);
    const bottomFile = await shot(`results-${map.id}-bottom`);
    evidence.runs[map.id].results = { top, bottom, files: [topFile, bottomFile] };

    const rr = race.rects;
    assert.equal(race.state, 'race', map.id + ' race state');
    const layout = ['.hud-tl', '.hud-tr', '.hud-top', '#banner', '.hud-bl', '.hud-br'];
    for (const sel of [...layout, '.speedo']) assert(rr[sel], map.id + ' missing ' + sel);
    for (let i = 0; i < layout.length; i++) for (let j = i + 1; j < layout.length; j++) assert(!overlap(rr[layout[i]], rr[layout[j]]), map.id + ' race UI boxes overlap: ' + layout[i] + ' / ' + layout[j]);
    for (const sel of [...layout, '.speedo']) assert(inside(rr[sel]), map.id + ' HUD outside viewport: ' + sel + ' ' + JSON.stringify(rr[sel]));
    for (const sel of ['.hud-tl', '.hud-tr', '.hud-top', '.hud-bl', '.hud-br', '.speedo']) assert(rr[sel].scrollW <= rr[sel].clientW + 1, map.id + ' HUD text clipped: ' + sel);
    assert.equal(top.state, 'results', map.id + ' results state');
    assert.equal(top.overflowY, 'auto', map.id + ' results must be the vertical scroller');
    assert.equal(top.overflowX, 'hidden', map.id + ' results horizontal overflow leaked');
    assert(top.scrollH > top.clientH, map.id + ' results should need scrolling at 390x844');
    assert(top.rects.docScrollW <= 390 && top.rects.bodyScrollW <= 390, map.id + ' document horizontally overflows');
    assert(top.rects.retry.x >= 0 && top.rects.retry.right <= 390 && top.rects.garage.x >= 0 && top.rects.garage.right <= 390, map.id + ' action row exceeds width');
    assert.equal(top.ctaLines, 1, map.id + ' retry label wraps');
    assert.equal(top.garageLines, 1, map.id + ' garage label wraps');
    for (const c of top.catClip) assert(c.scrollW <= c.clientW + 1, map.id + ' category label clipped: ' + c.text + ' ' + c.scrollW + '/' + c.clientW);
    assert(bottom.maxScroll > 0 && bottom.scrollT >= bottom.maxScroll - 1, map.id + ' results did not scroll to actions');
    assert(inside(bottom.retry) && inside(bottom.garage), map.id + ' scrolled actions outside viewport');
    assert.equal(bottom.retry.hitButton, 'btn-retry', map.id + ' retry not hit-testable');
    assert.equal(bottom.garage.hitButton, 'btn-garage', map.id + ' garage not hit-testable');
    await page.eval(`document.getElementById('btn-garage').click()`);
    await waitFor(() => page.eval(`window.__game.G.state === 'title'`), 3000, 'back to title after ' + map.id);
  }

  // Guest result state: retry must be replaced by the waiting hint; only leave-room actions remain.
  await page.eval(`document.querySelector('#map-select .map-card[data-map-id="neon"]').click()`);
  await sleep(300);
  await page.eval(`(() => { const d = window.__game; d.start(0); d.skipCountdown(); d.finishNow(); d.MP.active = true; d.MP.role = 'guest'; d.MP.joined = true; d.MP.leaveOpen = false; d.MP.connDc = null; d.results(); })()`);
  await waitFor(() => page.eval(`document.getElementById('results').classList.contains('ready')`), 5000, 'guest results ready');
  await sleep(200);
  const guestTop = await page.eval(`(() => { const el = document.getElementById('results'); el.scrollTop = 0; const retry = document.getElementById('btn-retry'), wait = document.getElementById('res-guest-wait'); return { retryHidden: retry.classList.contains('hidden'), retryDisabled: retry.disabled, waitHidden: wait.classList.contains('hidden'), garageLabel: document.getElementById('btn-garage-label').textContent.trim() }; })()`);
  await shot('results-neon-guest-top');
  await page.eval(`{ const el = document.getElementById('results'); el.scrollTop = el.scrollHeight; }`);
  await sleep(100);
  const guestBottom = await page.eval(`(() => {
    const el = document.getElementById('results'), g = document.getElementById('btn-garage'), w = document.getElementById('res-guest-wait');
    const r = g.getBoundingClientRect(), wr = w.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { maxScroll: el.scrollHeight - el.clientHeight, scrollT: el.scrollTop, garage: { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom, hitButton: hit && hit.closest('button') ? hit.closest('button').id : null }, wait: { x: wr.x, y: wr.y, w: wr.width, h: wr.height, left: wr.left, right: wr.right, top: wr.top, bottom: wr.bottom }, waitText: w.textContent.trim() };
  })()`);
  await shot('results-neon-guest-bottom');
  evidence.guest = { ...guestTop, bottom: guestBottom };
  assert.equal(guestTop.retryHidden, true, 'guest retry should be hidden');
  assert.equal(guestTop.retryDisabled, true, 'guest retry should be disabled');
  assert.equal(guestTop.waitHidden, false, 'guest waiting hint should be visible');
  assert.equal(guestTop.garageLabel, '离开对局', 'guest garage label');
  assert(guestBottom.maxScroll > 0 && guestBottom.scrollT >= guestBottom.maxScroll - 1, 'guest results did not scroll to bottom');
  assert(inside(guestBottom.garage) && inside(guestBottom.wait), 'guest result actions/hint outside viewport');
  assert.equal(guestBottom.garage.hitButton, 'btn-garage', 'guest garage not hit-testable');
  assert.equal(guestBottom.waitText, '等待房主开始下一局', 'guest waiting hint text');
  evidence.errors = page.errors();
  fs.writeFileSync(path.join(outDir, 'mobile-layout.json'), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
  if (evidence.errors.length) throw new Error('page errors:\n' + evidence.errors.join('\n'));
  console.log('MOBILE LAYOUT CAPTURE OK');
} catch (e) {
  console.error('MOBILE LAYOUT FAILED', e);
  try { if (page) console.error(page.errors()); } catch {}
  process.exitCode = 1;
} finally {
  try { page?.ws.close(); } catch {}
  proc.kill(); await sleep(300);
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
}
