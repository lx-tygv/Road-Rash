// Headless smoke test for the yunque map: title copy/theme, world dressing,
// district traversal, start/finish flow and boss roster. Run after build.mjs.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const chrome = process.env.CHROME_PATH || process.env.RR_CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const port = 9377;
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-yunque-'));
const shotDir = process.env.RR_SHOT_DIR || os.tmpdir();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const proc = spawn(chrome, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding', '--window-size=900,620', fileUrl
], { stdio: 'ignore' });

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.ex = []; this.console = [];
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id) { const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id);
        if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result); }
      else if (m.method === 'Runtime.exceptionThrown') this.ex.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') this.console.push((m.params.args || []).map(a => a.value ?? a.description ?? '').join(' '));
    });
  }
  send(method, params = {}) { return new Promise((resolve, reject) => { const id = ++this.id; this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expression) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error('EVAL: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result?.value; }
  errors() { return this.ex.concat(this.console); }
}
let c;
async function waitFor(fn, ms, label) {
  const t = Date.now(); let last;
  while (Date.now() - t < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await sleep(120); }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}
function check(cond, msg) { if (!cond) throw new Error('ASSERT FAILED: ' + msg); console.log(' ok  ' + msg); }
async function shot(name) {
  const r = await c.send('Page.captureScreenshot', { format: 'png' });
  const p = path.join(shotDir, name);
  fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
  console.log('shot', p);
  return p;
}

try {
  await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/json/list`)).ok, 15000, 'chrome');
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  c = new CDP(ws);
  await c.send('Runtime.enable'); await c.send('Page.enable');
  if (process.env.RR_WIDE) await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await waitFor(() => c.eval(`!!(window.__game && window.__game.G && window.__game.G.state)`), 30000, 'boot');
  console.log('boot state', await c.eval(`__game.G.state`));

  const title = await c.eval(`({ title: document.title, tag: document.getElementById('eyebrow-tag').textContent, cards: [...document.querySelectorAll('.map-card')].map(b => ({id: b.dataset.mapId, active: b.classList.contains('active')})), ds: document.documentElement.dataset.map })`);
  console.log('title', JSON.stringify(title));
  check(title.cards.some(x => x.id === 'yunque'), 'yunque map card exists');
  check(title.ds !== 'yunque', 'title starts on another map');
  await shot('rr-yunque-title-before.png');
  await c.eval(`document.querySelector('.map-card[data-map-id="yunque"]').click(); true`);
  await waitFor(() => c.eval(`document.documentElement.dataset.map === 'yunque' && __game.G.state === 'title'`), 30000, 'yunque switch');
  await sleep(500);

  const info = await c.eval(`(() => {
    __game.ensureAllChunks();
    const v = __game.vl, ch = __game.WORLD.chunks;
    return {
      ds: document.documentElement.dataset.map, title: document.title,
      tag: document.getElementById('eyebrow-tag').textContent,
      sub: document.getElementById('title-sub').innerText.replace(/\\s+/g,' '),
      cyan: getComputedStyle(document.documentElement).getPropertyValue('--cyan').trim(),
      elev: [0, 1000, 2500, 5000, 7000, 9599].map(z => +v(z).elev.toFixed(2)),
      cx: [500, 2500, 5000, 8000].map(z => +v(z).cx.toFixed(1)),
      chunks: ch.length,
      withProps: ch.filter(x => x.props && x.props.count > 0).length,
      withSigns: ch.filter(x => x.signs && x.signs.count > 0).length,
      withBoards: ch.filter(x => x.boards && x.boards.count > 0).length,
      withCity: ch.filter(x => x.city).length,
      tri: ch.reduce((s, x) => s + (x.props ? x.props.count : 0) + (x.signs ? x.signs.count : 0) + (x.boards ? x.boards.count : 0), 0),
      names: __game.G.ais.map(a => a.name), styles: __game.G.ais.map(a => a.style)
    };
  })()`);
  console.log('map', JSON.stringify(info));
  check(info.title.includes('云阙天路'), 'document title themed');
  check(info.tag.includes('仙侠'), 'title copy applied');
  check(info.cyan.toLowerCase() === '#63e6c4', 'theme var applied');
  check(info.elev[0] === 0 && info.elev[1] > 5 && info.elev[5] > 90, 'elevation profile climbs');
  check(info.chunks > 100 && info.withCity === 0, 'all chunks built without neon city');
  check(info.withProps > 100 && info.withSigns > 5 && info.withBoards > 5, 'custom dressing populated chunks/signs/boards');
  check(info.names.length === 12 && info.names.includes('玄冥君'), 'roster has 12 riders and boss 玄冥君');
  await shot('rr-yunque-title.png');

  // race from the start, then sample each district and the finish flow
  await c.eval(`__game.start(0); __game.G.state`);
  await waitFor(() => c.eval(`__game.G.state === 'countdown' || __game.G.state === 'race'`), 5000, 'countdown');
  await c.eval(`__game.skipCountdown(); __game.G.state`);
  const zs = [100, 1500, 3000, 4200, 5300, 7000, 8300, 9500];
  for (let i = 0; i < zs.length; i++) {
    const z = zs[i];
    const r = await c.eval(`(() => { __game.warp(${z}, 0); const s = __game.sim(0.35); return { st: s.state, z: Math.round(s.z), hp: Math.round(s.hp), speed: Math.round(s.speed), rank: s.rank }; })()`);
    console.log('z=' + z, JSON.stringify(r));
    check(r.st === 'race' || r.st === 'finish' || r.st === 'results', 'race sim alive at z=' + z + ' (' + r.st + ')');
    await sleep(350);
    await shot('rr-yunque-z' + z + '.png');
  }
  await c.eval(`__game.finishNow(); __game.results(); __game.G.state`);
  await sleep(500);
  const end = await c.eval(`({ st: __game.G.state, v: __game.G.verdict && { grade: __game.G.verdict.grade, score: __game.G.verdict.score, title: __game.G.verdict.title }, res: document.getElementById('results') ? document.getElementById('results').innerText.slice(0,160) : '' })`);
  console.log('end', JSON.stringify(end));
  check(end.st === 'results' && end.v && end.v.grade, 'finish → results with verdict');
  const errs = c.errors();
  console.log('errors:', errs.length);
  if (errs.length) console.log(errs.join('\n---\n').slice(0, 4000));
  check(errs.length === 0, 'no console errors / exceptions');
  console.log('SMOKE OK');
} catch (e) {
  console.error('SMOKE FAILED:', e.stack || e.message);
  if (c) { try { console.log('page errors:', c.errors().join('\n').slice(0, 3000)); } catch {} }
  process.exitCode = 1;
} finally {
  try { proc.kill(); } catch {}
  await sleep(200);
}
