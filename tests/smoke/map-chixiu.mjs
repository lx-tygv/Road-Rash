// Smoke test for the 赤锈 (chixiu) map: switch from neon, validate the custom world,
// drive a short stretch, finish, and (optionally) save screenshots for visual review.
//   RR_CHIXIU_SHOTS=<dir> node tests/smoke/map-chixiu.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const port = Number(process.env.RR_CHIXIU_PORT || 9361);
const shotDir = process.env.RR_CHIXIU_SHOTS || '';
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-chixiu-'));
if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

const proc = spawn(chrome, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
  '--window-size=1280,760', fileUrl,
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
let failed = false;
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
  await page.send('Page.enable');
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state)`), 10000, 'game boot');

  const switched = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G;
    if (G.state !== 'title') throw new Error('expected title state, got ' + G.state);
    const card = document.querySelector('.map-card[data-map-id="chixiu"]');
    if (!card) throw new Error('chixiu map card missing');
    const t0 = performance.now();
    card.click();
    return { ok: document.documentElement.dataset.map === 'chixiu', ms: +(performance.now() - t0).toFixed(1), active: document.querySelector('.map-card.active')?.dataset.mapId };
  })()`);
  console.log('switch:', JSON.stringify(switched));
  if (!switched.ok) throw new Error('chixiu map card click did not switch');

  const facts = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G, W = dbg.WORLD;
    const assert = (ok, msg) => { if (!ok) throw new Error('ASSERT: ' + msg); };
    assert(document.documentElement.dataset.map === 'chixiu', 'html data-map');
    assert(document.title.includes('RUSTLAND'), 'document title: ' + document.title);
    assert(document.getElementById('eyebrow-main').textContent.includes('RUSTLAND'), 'eyebrow-main');
    assert(document.getElementById('title-sub').textContent.includes('赤锈'), 'title-sub');
    assert(document.getElementById('title-kicker-main').textContent.includes('旧世界烧成灰'), 'title-kicker-main');
    assert(document.getElementById('title-blurb').textContent.includes('12.0'), 'title-blurb');
    assert(document.querySelector('.map-card.active')?.dataset.mapId === 'chixiu', 'active map card');
    const cardText = document.querySelector('.map-card[data-map-id="chixiu"]').innerText;
    assert(cardText.includes('12.0 KM') && cardText.includes('6 段'), 'chixiu card text: ' + cardText);
    assert(getComputedStyle(document.documentElement).getPropertyValue('--cyan').trim().toLowerCase() === '#ffb347', 'theme --cyan');
    assert(getComputedStyle(document.documentElement).getPropertyValue('--pink').trim().toLowerCase() === '#ff5a36', 'theme --pink');
    assert(G.ais.length === 12, 'G.ais length got ' + G.ais.length);
    assert(G.ais[11].boss === true && G.ais[11].name === '赤锈王', 'G.ais boss');
    dbg.ensureAllChunks();
    let sideVerts = 0, propVerts = 0, boardVerts = 0, sideChunks = 0, propChunks = 0, boardChunks = 0, cityChunks = 0;
    const noSide = [];
    for (let ci = 0; ci < W.chunks.length; ci++) {
      const c = W.chunks[ci];
      if (c.side) { sideVerts += c.side.count; sideChunks++; } else noSide.push(ci);
      if (c.props) { propVerts += c.props.count; propChunks++; }
      if (c.boards) { boardVerts += c.boards.count; boardChunks++; }
      if (c.city) cityChunks++;
    }
    // The engine skips dressing for the pre-start chunk 0 and the chunk past FINISH_Z+160.
    assert(noSide.every(ci => ci === 0 || ci === W.chunks.length - 1), 'visible chunks need side mesh, missing: ' + noSide.join(','));
    assert(sideChunks === W.chunks.length - 2, 'side chunks ' + sideChunks + '/' + W.chunks.length + ' missing: ' + noSide.join(','));
    assert(sideVerts > 60000, 'side mesh vertices ' + sideVerts);
    assert(boardChunks > 0 && boardVerts > 30, 'boards present: quads=' + boardVerts + ' chunks=' + boardChunks + ' props=' + propChunks);
    assert(cityChunks === 0, 'custom map must not use neon city shader, got ' + cityChunks);
    const rec = { sideVerts, propVerts, boardVerts, sideChunks, propChunks, boardChunks, chunks: W.chunks.length,
      title: document.title, logoCn: document.querySelector('.logo-cn')?.textContent,
      logoEn: document.querySelector('.logo-en')?.textContent,
      sub: document.querySelector('.title-sub')?.textContent,
      blurb: document.querySelector('.title-blurb')?.innerText,
      feats: document.querySelector('.title-feats')?.innerText.replace(/\\n/g, ' | '),
      cards: [...document.querySelectorAll('.map-card')].map(b => b.dataset.mapId + ': ' + b.innerText.replace(/\\n/g, ' | ')),
      progressSegs: document.querySelectorAll('.progress-seg').length,
      pfArrow: getComputedStyle(document.querySelector('.pf-arrow'), '::after').content,
      racers: G.ais.map(a => a.name).join(','), music: (document.querySelector('#music-toggle')?.textContent || '').slice(0, 20) };
    return rec;
  })()`);
  console.log('facts:', JSON.stringify(facts));

  if (shotDir) {
    await sleep(600);
    let r = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shotDir, '01-title.png'), Buffer.from(r.data, 'base64'));
  }

  // start & accelerate with autopilot held
  const drive = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G, INPUT = dbg.INPUT;
    dbg.start(0); dbg.skipCountdown();
    const w = dbg.warp(999999, 0, 0);
    const maxz = w.z, sectors = G.nextSectorIdx;
    dbg.start(0); dbg.skipCountdown();
    const startZ = G.player.z;
    dbg.auto(true); INPUT.keys.KeyW = true;
    const a = dbg.sim(4);
    INPUT.keys.KeyW = false; dbg.auto(false);
    return { state: a.state, startZ, z: +a.z.toFixed(1), speed: +a.speed.toFixed(1), pack: a.ais.map(x => x.n).slice(0, 3), hp: a.hp, maxz, sectors };
  })()`);
  console.log('drive:', JSON.stringify(drive));
  if (drive.maxz !== 11975) throw new Error('FINISH_Z should be 12000 (warp clamp gave ' + drive.maxz + ')');
  if (drive.sectors !== 6) throw new Error('expected 6 sector checkpoints, got ' + drive.sectors);
  if (drive.state !== 'race' || !(drive.z > 60) || !(drive.speed > 25)) throw new Error('drive sanity failed: ' + JSON.stringify(drive));

  // Each shot sits just before a landmark so it lands inside the fog window.
  const zones = [[6, '02-rustgate'], [1750, '03-boneflat'], [2200, '04-boneflat-ribs'], [3670, '05-tarwells'], [3810, '06-tarwells-derrick'], [5160, '07-runway-tower'], [5770, '08-runway-plane'], [7320, '09-canyon'], [7800, '10-canyon-arch'], [8480, '11-cinder'], [8650, '12-cinder-tower'], [10100, '13-sunfall'], [10500, '14-sunfall-ring'], [11150, '15-sunfall-ring-2'], [11920, '16-finish-gate']];
  for (const [z, name] of zones) {
    await page.eval(`(() => {
      const dbg = window.__game, G = dbg.G;
      dbg.freeze(false); G.frozen = false;
      dbg.start(0); dbg.skipCountdown();
      for (const k of Object.keys(dbg.INPUT.keys)) dbg.INPUT.keys[k] = false;
      G.player.alive = true; G.player.crashTimer = 0; G.player.invuln = 99; G.player.health = 100;
      dbg.warp(${z}, 0, 0);
      G.player.speed = 40;
      dbg.freeze(true);
      const b = document.getElementById('banner'); if (b) b.classList.add('hidden');
      return 1;
    })()`);
    await sleep(450);
    if (shotDir) {
      const r = await page.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(shotDir, name + '.png'), Buffer.from(r.data, 'base64'));
    }
  }

  // finish + results flow
  const fin = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G;
    dbg.freeze(false); G.frozen = false;
    G.player.alive = true; G.player.health = 100; G.player.invuln = 99; G.player.crashTimer = 0;
    G.player.z = 11999; G.player.speed = 60;
    dbg.finishNow();
    const st = G.state;
    const res = dbg.results();
    return { state: G.state, verdict: res.verdict };
  })()`);
  console.log('finish:', JSON.stringify(fin));
  if (fin.state !== 'results' || !fin.verdict || !fin.verdict.grade) throw new Error('finish/results flow failed');
  if (shotDir) {
    await sleep(600);
    let r = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shotDir, '17-results.png'), Buffer.from(r.data, 'base64'));
  }

  const errs = page.errors();
  if (errs.length) throw new Error('runtime errors: ' + errs.join(' | '));
  console.log('OK chixiu map — no runtime errors');
} catch (e) {
  failed = true;
  console.error('FAIL:', e.message || e);
  try { if (page) { const errs = page.errors(); if (errs.length) console.error('page errors:', errs.join(' | ')); } } catch (_) {}
} finally {
  try { page?.ws?.close(); } catch (_) {}
  proc.kill();
  await sleep(300);
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (_) {}
}
if (failed) process.exit(1);
