// Browser smoke test for the 烬殿 / ASHEN SANCTUM map.
// Run: node tests/smoke/map-ashen.mjs      (RR_SHOT=1 also saves screenshots to the temp dir)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const host = process.env.RR_ASHEN_HOST || 'localhost';
const port = Number(process.env.RR_ASHEN_PORT) || await new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
});
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-ashen-'));
const proc = spawn(chrome, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
  '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
  '--window-size=480,320', fileUrl,
], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));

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
  errors() {
    return this.ex.map(e => e.exception?.description || e.text).concat(this.console.map(c => 'console.error: ' + c));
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

function check(ok, msg) { if (!ok) throw new Error('ASSERT: ' + msg); }

let page;
try {
  await waitFor(async () => (await fetch(`http://${host}:${port}/json/version`)).ok, 10000, 'chrome');
  const list = await (await fetch(`http://${host}:${port}/json/list`)).json();
  const target = list.find(t => t.type === 'page');
  page = new CDP(new WebSocket(target.webSocketDebuggerUrl));
  await new Promise((res, rej) => { page.ws.addEventListener('open', res, { once: true }); page.ws.addEventListener('error', rej, { once: true }); });
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await waitFor(() => page.eval('!!(window.__game && window.__game.G && window.__game.G.state)'), 15000, 'game boot');
  if (process.env.RR_SHOT) {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
  }

  const shot = async name => {
    if (!process.env.RR_SHOT) return;
    const r = await page.send('Page.captureScreenshot', { format: 'png' });
    const p = path.join(os.tmpdir(), name);
    fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
    console.log('shot ' + p);
  };

  const boot = await page.eval(`({ map: document.documentElement.dataset.map, state: window.__game.G.state })`);
  check(boot.map === 'neon', 'fresh profile should boot on neon, got ' + boot.map);
  check(boot.state === 'title', 'boot state is ' + boot.state);

  // Select 烬殿 through the real map selector.
  await page.eval(`(() => {
    const btn = document.querySelector('.map-card[data-map-id="ashen"]');
    if (!btn) throw new Error('ashen map card missing');
    btn.click();
  })()`);
  await waitFor(() => page.eval(`document.documentElement.dataset.map === 'ashen'`), 10000, 'ashen switch');
  await sleep(700);

  const title = await page.eval(`(() => {
    const cs = getComputedStyle(document.documentElement);
    const arrowEl = document.querySelector('.progress-foot .pf-arrow');
    const card = document.querySelector('.map-card[data-map-id="ashen"]');
    return {
      map: document.documentElement.dataset.map,
      state: window.__game.G.state,
      pageTitle: document.title,
      eyebrow: document.getElementById('eyebrow-main').textContent,
      tag: document.getElementById('eyebrow-tag').textContent,
      record: document.getElementById('title-record-label').textContent,
      kicker: document.getElementById('title-kicker-main').textContent,
      kickerEm: document.getElementById('title-kicker-em').textContent,
      sub: document.getElementById('title-sub').innerText,
      blurb: document.getElementById('title-blurb').innerText,
      startLabel: document.getElementById('btn-start').innerText,
      marquee: document.getElementById('marquee-track').innerText,
      feats: document.getElementById('title-feats').innerText,
      cyan: cs.getPropertyValue('--cyan').trim(),
      bg: cs.getPropertyValue('--bg').trim(),
      segDisplay: getComputedStyle(document.querySelector('.progress-seg')).display,
      trackBg: getComputedStyle(document.querySelector('.progress-track')).backgroundImage,
      arrowAfter: arrowEl ? getComputedStyle(arrowEl, '::after').content : '',
      arrowColor: arrowEl ? getComputedStyle(arrowEl).color : '',
      cardActive: card.classList.contains('active'),
      cardMeta: card.innerText,
      cardBorder: getComputedStyle(card).borderColor,
      selected: localStorage.getItem('baoli_moto_map_v1'),
      mapCount: document.querySelectorAll('.map-card').length,
    };
  })()`);
  check(title.map === 'ashen' && title.state === 'title', 'active map/title state');
  check(title.mapCount >= 5, 'test bundle should contain 5 maps, got ' + title.mapCount);
  check(title.pageTitle.includes('烬殿') && title.pageTitle.includes('ASHEN SANCTUM'), 'page title: ' + title.pageTitle);
  check(title.eyebrow.includes('烬殿') && title.eyebrow.includes('ASHEN SANCTUM'), 'eyebrow: ' + title.eyebrow);
  check(title.tag.includes('沉没圣殿') && title.tag.includes('金蚀月夜'), 'eyebrow tag: ' + title.tag);
  check(title.record.includes('烬殿'), 'record label: ' + title.record);
  check(title.kicker.includes('潮水漫过圣坛') && title.kickerEm.includes('玫瑰窗'), 'kicker copy');
  check(title.sub.includes('潮淹前庭') && title.sub.includes('圣灰之座'), 'sub copy: ' + title.sub);
  check(title.blurb.includes('10.8') && title.blurb.includes('圣灰之座'), 'blurb copy');
  check(title.startLabel.includes('驶入烬殿'), 'start label: ' + title.startLabel);
  check(title.marquee.includes('潮水漫过圣坛') && title.marquee.includes('烛火还没有熄'), 'marquee copy');
  check(title.feats.includes('10.8') && title.feats.includes('7 段'), 'feats copy');
  check(title.cyan === '#b7d2f2' && title.bg === '#070b12', 'theme vars: ' + title.cyan + ' / ' + title.bg);
  check(title.segDisplay !== 'none', 'sector progress segments are visible, display=' + title.segDisplay);
  check(title.trackBg.includes('linear-gradient'), 'progress track gradient replaced');
  check(title.arrowAfter.includes('ASHEN SANCTUM // 10800 m'), 'footer arrow text: ' + title.arrowAfter);
  check(title.cardActive && title.cardMeta.includes('烬殿') && /10\.8\s*KM/.test(title.cardMeta) && /7\s*段/.test(title.cardMeta), 'map card active=' + title.cardActive + ' meta=' + title.cardMeta);
  check(title.selected === 'ashen', 'selection saved to localStorage, got ' + title.selected);

  await shot('ashen-title.png');

  // Reload: the stored selection must bring 烬殿 back at title.
  await page.eval('location.reload()').catch(() => {});
  await sleep(200);
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title' && document.documentElement.dataset.map === 'ashen')`), 15000, 'reload ashen');
  await sleep(400);

  const race = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G, INPUT = dbg.INPUT, p = G.player;
    const assert = (ok, msg) => { if (!ok) throw new Error('ASSERT: ' + msg); };
    dbg.ensureAllChunks();
    const w = dbg.WORLD;
    assert(w.chunks.length >= 135, 'chunk count ' + w.chunks.length);
    const dressed = w.chunks.filter(c => c.side && c.props && c.holo && c.kind);
    assert(dressed.length >= w.chunks.length - 3, 'dressed chunks ' + dressed.length + '/' + w.chunks.length);
    const kinds = {};
    for (const c of w.chunks) if (c.kind) kinds[c.kind] = (kinds[c.kind] || 0) + 1;
    for (const k of ['forecourt','cloister','headless','nave','eclipse','breach','sanctum']) assert(kinds[k] > 0, 'missing kind ' + k);
    const built = w.chunks.filter(c => c.buildings && c.buildings.length).length;
    assert(built === 0, 'ashen blocks neon buildings, got ' + built);
    assert(!w.chunks.some(c => c.boards && c.boards.count > 0), 'ashen uses its own finish gate, no neon boards');

    dbg.start(0);
    dbg.skipCountdown();
    assert(G.state === 'race', 'race state after start: ' + G.state);
    assert(G.ais.length === 12, '12 AI in race, got ' + G.ais.length);
    const boss = G.ais.filter(a => a.boss);
    assert(boss.length === 1 && boss[0].name === '灰烬' && boss[0].title === '圣灰典狱长' && boss[0].tier === 4 && boss[0].style === 'boss', 'single final boss 灰烬');
    assert(boss[0].healthMax === 188 && boss[0].speedMax === 56.6 && boss[0].aggr >= 0.9 && boss[0].def.pal.boss === true, 'boss stats ' + JSON.stringify({h:boss[0].healthMax, s:boss[0].speedMax, a:boss[0].aggr}));
    assert(G.ais.every(a => a.healthMax >= 58), 'AI health floor');
    const avgAggr = G.ais.reduce((s, a) => s + a.aggr, 0) / G.ais.length;
    assert(avgAggr > 0.6, 'aggression tuning avg ' + avgAggr.toFixed(2));
    assert(G.ais.every(a => a.def && a.def.pal && a.def.pal.primary && a.def.pal.accent && a.def.pal.suit), 'AI themed palettes');
    assert(G.ais[0].name === '灰袍' && G.ais[0].title === '见习侍僧', 'first AI ' + G.ais[0].name);

    assert(G.traffic.length === 132, '132 traffic objects, got ' + G.traffic.length);
    assert(G.hazards.length === 36, '36 hazard objects, got ' + G.hazards.length);
    const pickups = G.pickups.length;
    assert(pickups >= 90 && pickups <= 155, 'pickup count ' + pickups);
    const nodes = new Map();
    for (const pk of G.pickups) {
      if (pk.nodeId == null) throw new Error('ASSERT: pickup missing nodeId');
      if (!nodes.has(pk.nodeId)) nodes.set(pk.nodeId, []);
      nodes.get(pk.nodeId).push(pk);
    }
    for (const [nodeId, arr] of nodes) {
      assert(arr.length === 2 || arr.length === 3, 'node ' + nodeId + ' pickup count ' + arr.length);
      assert(new Set(arr.map(x => x.type)).size === arr.length, 'node ' + nodeId + ' duplicate types: ' + arr.map(x => x.type).join(','));
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          assert(Math.abs(arr[i].lat - arr[j].lat) > 2.0, 'node ' + nodeId + ' lanes not separated: ' + arr[i].lat + ' vs ' + arr[j].lat);
        }
      }
    }
    const typeCounts = { health: 0, nitro: 0, shield: 0, weapon: 0, ram: 0, emp: 0, lightning: 0 };
    for (const pk of G.pickups) {
      assert(Object.prototype.hasOwnProperty.call(typeCounts, pk.type), 'unknown pickup type ' + pk.type);
      typeCounts[pk.type]++;
    }
    for (const t of Object.keys(typeCounts)) assert(typeCounts[t] > 0, 'missing pickup type ' + t);
    const health = typeCounts.health;
    const shield = typeCounts.shield;
    const nitro = typeCounts.nitro;
    assert(health > nitro && health + shield > nitro, 'defensive-leaning pickups: health=' + health + ' shield=' + shield + ' nitro=' + nitro);
    assert(typeof p.z === 'number' && p.z >= 17, 'player spawned at ' + p.z);

    INPUT.keys.KeyW = true;
    dbg.sim(1.0);
    INPUT.keys.KeyW = false;
    assert(p.z > 18 + 2, 'player moves on throttle: z=' + p.z.toFixed(1));
    assert(p.speed > 20, 'player speed after throttle: ' + p.speed.toFixed(1));
    dbg.attack(-1); dbg.sim(0.15);
    dbg.attack(1); dbg.sim(0.15);
    assert(G.state === 'race', 'still race after attacks: ' + G.state);
    return {
      state: G.state, z: +p.z.toFixed(1), speed: +p.speed.toFixed(1), ais: G.ais.length, boss: boss[0].name,
      avgAggr: +avgAggr.toFixed(2), traffic: G.traffic.length, hazards: G.hazards.length, pickups, nodes: nodes.size, types: typeCounts, nitro, health, shield,
      chunks: w.chunks.length, dressed: dressed.length, kinds, buildingChunks: built,
    };
  })()`);

  await shot('ashen-race-forecourt.png');

  if (process.env.RR_SHOT) {
    await page.eval('window.__game.G.player.nextSectorIdx = 8');
    const scenic = [
      ['forecourt-facade', 20], ['forecourt-guardian', 230], ['cloister', 1900],
      ['headless', 3490], ['nave-portal', 4360], ['eclipse-altar', 6700],
      ['breach-tower', 8120], ['sanctum-gate', 10600],
    ];
    for (const [name, z] of scenic) {
      await page.eval(`(() => { const d = window.__game; d.freeze(false); d.warp(${z}, 0, 0); d.G.player.invuln = 999; })()`);
      await sleep(120);
      await page.eval('window.__game.freeze(true)');
      await sleep(350);
      await shot('ashen-' + name + '.png');
      await page.eval('window.__game.freeze(false)');
    }
  }

  // Discover the 8 checkpoint positions through the exposed warp() return value,
  // then cross each checkpoint and check the district banner.
  const sectors = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G, INPUT = dbg.INPUT;
    const assert = (ok, msg) => { if (!ok) throw new Error('ASSERT: ' + msg); };
    dbg.freeze(false);
    for (const k of Object.keys(INPUT.keys)) INPUT.keys[k] = false;
    // Scenic warp shots may already have advanced the sector cursor; replay from 0.
    G.player.nextSectorIdx = 0;
    const nextAt = z => dbg.warp(z, 0, 0).nextSector;
    let prevN = 0, prevZ = 18;
    const boundaries = [];
    for (let z = 18; z <= 10775; z += 20) {
      const n = nextAt(z);
      if (n > prevN) {
        for (let j = prevN; j < n; j++) {
          let lo = prevZ, hi = z;
          while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (nextAt(mid) > j) hi = mid; else lo = mid + 1; }
          boundaries.push(lo);
        }
      }
      prevN = n; prevZ = z;
    }
    assert(boundaries.length === 7, 'checkpoint count ' + boundaries.length + ' boundaries=' + boundaries);
    assert(boundaries.every((b, i) => i === 0 || b > boundaries[i - 1]), 'checkpoints ordered');
    const expectedSectors = [1380, 2850, 4350, 5950, 7550, 9150, 10350];
    const foundSectors = boundaries.map(b => b - 5);
    assert(JSON.stringify(foundSectors) === JSON.stringify(expectedSectors), 'checkpoint positions ' + foundSectors);

    // Clear the field so the crossing check only exercises the checkpoint banner.
    // Park rivals instead of removing them: the live HUD indexes G.ais every frame.
    G.ais.forEach(a => { a.z = -200; a.speed = 0; });
    G.traffic = []; G.hazards = []; G.pickups = []; G.activeAttackers = 0;
    const expectedNames = ['潮淹前庭','垂藤回廊','断首巡道','沉钟中殿','金蚀祭坛','裂穹拱顶','圣灰之座'];
    const rows = [];
    for (let i = 0; i < expectedSectors.length; i++) {
      const s = expectedSectors[i];
      dbg.warp(s - 4, 0, 0);
      const p = G.player;
      p.invuln = 999; p.alive = true; p.crashTimer = 0; p.speed = 66;
      dbg.sim(0.3);
      assert(p.z > s, 'did not cross sector ' + i + ' z=' + p.z + ' threshold=' + s);
      const got = document.getElementById('banner-title').textContent.trim();
      rows.push({ i, sector: s, banner: got, expected: expectedNames[i], ok: got === expectedNames[i] });
    }
    const bad = rows.filter(r => !r.ok);
    assert(bad.length === 0, 'sector banner mismatch: ' + JSON.stringify(bad));
    assert(G.player.nextSectorIdx === 7, 'player nextSectorIdx ' + G.player.nextSectorIdx);
    return { boundaries, rows };
  })()`);

  const finish = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G;
    const assert = (ok, msg) => { if (!ok) throw new Error('ASSERT: ' + msg); };
    const finState = dbg.finishNow();
    assert(finState === 'finish', 'finish state ' + finState);
    const r = dbg.results();
    assert(r.state === 'results', 'results state ' + r.state);
    assert(r.verdict && r.verdict.grade && r.verdict.title, 'verdict computed');
    assert(['D','C','B','A','S','SS','SSS'].includes(r.verdict.grade), 'verdict grade ' + r.verdict.grade);
    return {
      state: r.state, grade: r.verdict.grade, gradeTitle: r.verdict.title, score: r.verdict.score,
      eyebrow: document.getElementById('res-eyebrow-main').innerText,
      tag: document.getElementById('res-tag').innerText,
      meta: document.getElementById('res-meta-top').innerText,
      ring: document.getElementById('res-ring-text').textContent,
      rankTitle: document.getElementById('res-rank-title').innerText,
      domGrade: document.getElementById('res-grade').innerText,
    };
  })()`);
  check(finish.eyebrow.includes('ASHEN SANCTUM'), 'results eyebrow: ' + finish.eyebrow);
  check(finish.tag.includes('FINAL VERDICT') && finish.tag.includes('烛火未熄'), 'results tag: ' + finish.tag);
  check(finish.meta.includes('圣灰之座') && finish.meta.includes('10.8'), 'results meta: ' + finish.meta);
  check(finish.ring.includes('ASHEN SANCTUM'), 'results ring: ' + finish.ring);
  check(finish.domGrade === finish.grade, 'results grade DOM ' + finish.domGrade + ' vs ' + finish.grade);

  await sleep(1700);
  await shot('ashen-results.png');

  const errs = page.errors();
  if (errs.length) throw new Error('page errors: ' + errs.join(' | '));
  console.log(JSON.stringify({ ok: true, boot, title, race, sectors, finish, errors: 0 }, null, 2));
} catch (e) {
  if (page) console.error('PAGE ERRORS:', JSON.stringify(page.errors(), null, 2));
  throw e;
} finally {
  try {
    if (page && page.ws.readyState === 1) {
      page.ws.close();
      await Promise.race([new Promise(r => page.ws.addEventListener('close', r, { once: true })), sleep(500)]);
    }
  } catch {}
  try { proc.kill(); } catch {}
}
