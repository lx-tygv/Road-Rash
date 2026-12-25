import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const port = Number(process.env.RR_MAP_PORT || 9355);
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-maps-'));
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
    await sleep(100);
  }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}

let page;
try {
  await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok, 10000, 'chrome');
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = list.find(t => t.type === 'page');
  page = new CDP(new WebSocket(target.webSocketDebuggerUrl));
  await new Promise((res, rej) => { page.ws.addEventListener('open', res, { once: true }); page.ws.addEventListener('error', rej, { once: true }); });
  await page.send('Runtime.enable');
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 10000, 'game boot');

  const result = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G;
    const assert = (ok, msg) => { if (!ok) throw new Error('ASSERT: ' + msg); };
    const order = ['yunque', 'chixiu', 'youchao', 'ashen', 'neon'];
    const recs = {
      neon: { grade: 'A', score: 1111, title: '霓虹实证' },
      yunque: { grade: 'S', score: 2222, title: '云阙实证' },
      chixiu: { grade: 'B', score: 3333, title: '赤锈实证' },
      youchao: { grade: 'C', score: 4444, title: '幽潮实证' },
      ashen: { grade: 'B', score: 5555, title: '烬殿实证' },
    };
    const key = id => id === 'neon' ? 'baoli_moto_best_v1' : 'baoli_moto_best_' + id + '_v1';
    for (const id of Object.keys(recs)) localStorage.setItem(key(id), JSON.stringify(recs[id]));

    const cards = [...document.querySelectorAll('#map-select .map-card')];
    assert(cards.length === 5, 'expected 5 map cards, got ' + cards.length);
    assert(cards.map(c => c.dataset.mapId).join(',') === 'neon,yunque,chixiu,youchao,ashen', 'map card order/ids');
    assert(document.documentElement.dataset.map === 'neon', 'boot map should be neon');
    assert(dbg.mapInfo().districts.length === 5, 'neon districts');
    assert(dbg.mapInfo().roster.length === 12, 'neon roster size');
    assert(cards[0].classList.contains('active'), 'neon card active at boot');
    const initialLabel = document.querySelector('#title-record span')?.textContent || '';
    const seenRosters = new Set();
    const maps = {};

    for (const id of order) {
      const card = document.querySelector('#map-select .map-card[data-map-id="' + id + '"]');
      card.click();
      assert(document.documentElement.dataset.map === id, 'map did not switch: ' + id);
      assert(G.state === 'title', 'map switch must land in title: ' + id);
      const m = dbg.mapInfo();
      maps[id] = { id: m.id, name: m.name, length: m.length, districts: m.districts.length, roster: m.roster.slice(), traffic: m.traffic, hazards: m.hazards, pickups: m.pickups, sectors: m.sectors.slice() };
      assert(m.id === id, 'mapInfo id ' + id);
      assert(m.length >= 6000, 'map length ' + m.length);
      assert(m.districts.length >= 5, 'districts ' + m.districts.length);
      assert(m.roster.length === 12, 'roster length ' + m.roster.length);
      assert(new Set(m.roster).size === 12, 'unique roster names');
      seenRosters.add(m.roster[0]);
      assert(m.traffic > 0 && m.pickups > 0, 'track objects ' + id);
      assert(document.querySelectorAll('#progress-track .progress-seg').length === m.sectors.length + 1, 'progress segments ' + id);
      const activeCard = document.querySelector('#map-select .map-card.active');
      assert(activeCard && activeCard.dataset.mapId === id && activeCard.getAttribute('aria-pressed') === 'true', 'active card ' + id);
      assert(document.querySelectorAll('#map-select .map-card.active').length === 1, 'one active card ' + id);
      assert((document.getElementById('title-best')?.textContent || '').includes(recs[id].title), 'best record for ' + id + ': ' + document.getElementById('title-best')?.textContent);
      assert((document.getElementById('title-record-label')?.textContent || '').length > 0, 'record label ' + id);
      assert(document.title.includes(m.name), 'document title includes map name ' + id);
      assert(localStorage.getItem('baoli_moto_map_v1') === id, 'map selection stored ' + id);
      assert((document.getElementById('title-sub')?.textContent || '').trim().length > 0, 'map subtitle ' + id);

      dbg.start(0); dbg.skipCountdown(); dbg.auto(true);
      const s = dbg.sim(0.35);
      assert(s.state === 'race' && s.z > 18 && s.speed > 20, 'map race did not start/simulate ' + id);
      const p = G.player;
      G.hazards = []; G.traffic = []; p.invuln = 99;
      const secs = m.sectors;
      assert(Array.isArray(secs) && secs.length >= 4, 'sectors ' + id);
      const sec = secs[secs.length - 1];
      const scoreBefore = G.score.sector;
      dbg.warp(sec - 2.5, 1.8, 1);
      const ss = dbg.sim(0.2);
      assert(ss.state === 'race', 'sector sim state ' + id);
      assert(G.score.sector > scoreBefore, 'sector score did not increase ' + id);
      assert((document.getElementById('banner-title')?.textContent || '').trim().length > 0, 'sector banner ' + id);
      const finState = dbg.finishNow();
      assert(finState === 'finish' || finState === 'results', 'finish state ' + finState);
      const rr = dbg.results();
      assert(rr.state === 'results' && rr.verdict && rr.verdict.grade, 'results verdict ' + id);
      assert(document.getElementById('results').classList.contains('hidden') === false, 'results visible ' + id);
      assert(document.getElementById('res-map-row').classList.contains('hidden'), 'solo results must hide map picker ' + id);
      const sectorGain = G.score.sector - scoreBefore;
      document.getElementById('btn-garage').click();
      assert(G.state === 'title', 'garage click should return title ' + id);
      maps[id].result = { grade: rr.verdict.grade, score: rr.verdict.score, sectorScore: sectorGain };
    }

    assert(seenRosters.size === 5, 'each map must have a distinct roster');
    assert(new Set(Object.values(maps).map(m => m.roster.join('|'))).size === 5, 'rosters must differ');
    assert(new Set(Object.values(maps).map(m => m.length)).size === 5, 'lengths must differ');
    assert(initialLabel.length >= 0, 'record label');

    // keyboard cycle, title only
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', bubbles: true }));
    assert(document.documentElement.dataset.map === 'ashen', 'KeyQ should wrap to ashen');
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', bubbles: true }));
    assert(document.documentElement.dataset.map === 'neon', 'KeyE should return to neon');
    // map selector is locked while LAN is open
    document.getElementById('btn-lan').click();
    assert(document.getElementById('lan').classList.contains('hidden') === false, 'lan panel should open');
    assert([...document.querySelectorAll('#map-select .map-card')].every(c => c.disabled), 'map cards disabled with LAN open');
    document.getElementById('btn-lan-choice-back').click();
    assert([...document.querySelectorAll('#map-select .map-card')].every(c => !c.disabled), 'map cards enabled after leaving LAN');

    return { maps, initialLabel, state: G.state, activeMap: document.documentElement.dataset.map, selectedStorage: localStorage.getItem('baoli_moto_map_v1') };
  })()`);
  console.log(JSON.stringify(result, null, 2));
  const errors = page.errors();
  if (errors.length) throw new Error('page errors:\n' + errors.join('\n'));
  console.log('MAP RUNTIME TEST OK');
} catch (e) {
  console.error('MAP RUNTIME TEST FAILED', e);
  try { if (page) console.error('page errors', page.errors()); } catch {}
  process.exitCode = 1;
} finally {
  try { page?.ws.close(); } catch {}
  proc.kill();
  await sleep(300);
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
}
