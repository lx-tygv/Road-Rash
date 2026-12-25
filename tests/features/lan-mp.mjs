import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const procs = [];
const userDirs = [];
function launch(port) {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-cdp-'));
  userDirs.push(userDir);
  const proc = spawn(chrome, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    '--window-size=480,320',
    fileUrl,
  ], { stdio: 'ignore' });
  procs.push(proc);
  return proc;
}
const hostPort = Number(process.env.RR_LAN_HOST_PORT || 9347), guestPort = Number(process.env.RR_LAN_GUEST_PORT || 9349);
const testIp = process.env.RR_TEST_IP || '';
const lanMap = process.env.RR_LAN_MAP || '';
const nextLanMap = process.env.RR_LAN_NEXT_MAP || '';
function decodeCode(text) {
  const m = /^(RRZ?)([01])\.(.+)$/.exec(text.trim());
  if (!m) throw new Error('bad code');
  let buf = Buffer.from(m[3], 'base64');
  if (m[1] === 'RRZ') buf = zlib.inflateRawSync(buf);
  const obj = JSON.parse(buf.toString('utf8'));
  if (Array.isArray(obj)) return { type: m[2] === '1' ? 'offer' : 'answer', sid: obj[1], sdp: (obj[10] || []).join('\n') };
  return obj;
}
launch(hostPort);
launch(guestPort);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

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
    if (r.exceptionDetails) throw new Error('EVAL: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails));
    return r.result?.value;
  }
  errors() {
    return this.ex.map(e => e.exception?.description || e.text).concat(this.console);
  }
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  const c = new CDP(ws);
  await c.send('Runtime.enable');
  return c;
}
async function waitFor(fn, ms, label, interval = 100) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(interval);
  }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}

let host, guest;
try {
  await waitFor(async () => {
    const r = await fetch(`http://127.0.0.1:${hostPort}/json/version`);
    return r.ok;
  }, 10000, 'chrome');
  await waitFor(async () => {
    const r = await fetch(`http://127.0.0.1:${guestPort}/json/version`);
    return r.ok;
  }, 10000, 'chrome guest');
  const list = await (await fetch(`http://127.0.0.1:${hostPort}/json/list`)).json();
  const page = list.find(t => t.type === 'page');
  const list2 = await (await fetch(`http://127.0.0.1:${guestPort}/json/list`)).json();
  const second = list2.find(t => t.type === 'page');
  log('targets', page?.url, second?.url);
  host = await connect(page.webSocketDebuggerUrl);
  guest = await connect(second.webSocketDebuggerUrl);
  await waitFor(() => host.eval(`typeof window.__game === 'object' && window.__game && window.__game.G && window.__game.G.state`), 10000, 'host boot');
  await waitFor(() => guest.eval(`typeof window.__game === 'object' && window.__game && window.__game.G && window.__game.G.state`), 10000, 'guest boot');
  log('boot states', await host.eval(`window.__game.G.state`), await guest.eval(`window.__game.G.state`));
  if (lanMap) {
    const picked = await host.eval(`(()=>{const card=document.querySelector('.map-card[data-map-id="${lanMap}"]'); if(!card){return {ok:false};} card.click(); const i=window.__game.mapInfo(); return {ok:i.id==="${lanMap}", id:i.id, length:i.length};})()`);
    if (!picked.ok) throw new Error('host map selection failed: ' + JSON.stringify(picked));
    log('host map selected', picked);
  }
  await host.eval(`(()=>{const el=document.getElementById('lan-host-name'); el.value='测试房主'; el.dispatchEvent(new Event('input')); return el.value;})()`);
  await guest.eval(`(()=>{const el=document.getElementById('lan-name'); el.value='测试宾客'; el.dispatchEvent(new Event('input')); return el.value;})()`);

  // host opens a room
  await host.eval(`document.getElementById('btn-lan').click()`);
  if (testIp) await host.eval(`document.getElementById('lan-host-ip').value=${JSON.stringify(testIp)}; 'ip'`);
  await host.eval(`document.getElementById('btn-lan-host').click()`);
  await sleep(1000);
  log('host slots', await host.eval(`({slots: window.__game.MP.invites.map(s=>({state:s.state,status:s.status,len:(s.code||'').length})), dom: document.getElementById('lan-invites').innerText.slice(0,200), taCount: document.querySelectorAll('#lan-invites textarea').length, ta: Array.from(document.querySelectorAll('#lan-invites textarea')).map(t=>({v:(t.value||'').slice(0,6), ro:t.readOnly, attr:t.hasAttribute('readonly')}))})`));

  // host selects hard difficulty in the LAN host lobby before the guest joins (welcome carries it)
  const hostHardPick = await host.eval(`(()=>{
    const btn = document.querySelector('#lan-host-diff .diff-pill[data-diff-id="hard"]');
    if (!btn) return { found: false, html: document.getElementById('lan-host-diff').innerHTML };
    btn.click();
    const G = window.__game.G;
    const active = document.querySelector('#lan-host-diff .diff-pill.active');
    return { found: true, pillCount: document.querySelectorAll('#lan-host-diff .diff-pill').length, difficulty: G.difficulty, stored: localStorage.getItem('baoli_moto_diff_v1'), active: active && active.dataset.diffId, dataset: document.documentElement.dataset.diff, titleDisabled: !!document.querySelector('#diff-select .diff-card[data-diff-id="hard"]')?.disabled };
  })()`);
  log('host hard lobby pick', hostHardPick);
  if (!hostHardPick.found || hostHardPick.pillCount !== 3 || hostHardPick.difficulty !== 'hard' || hostHardPick.stored !== 'hard' || hostHardPick.active !== 'hard' || hostHardPick.dataset !== 'hard' || !hostHardPick.titleDisabled) throw new Error('host LAN lobby hard pick failed: ' + JSON.stringify(hostHardPick));
  await host.eval(`(()=>{const el=document.getElementById('lan-host-name'); el.value='改名房主'; el.dispatchEvent(new Event('input')); return true;})()`);
  const liveHostName = await host.eval(`({name:window.__game.G.player.name, roster:[...document.querySelectorAll('#lan-host-roster .lan-row')].map(r=>r.textContent)})`);
  log('live host name', liveHostName);
  if (liveHostName.name !== '改名房主' || !liveHostName.roster[0] || !liveHostName.roster[0].includes('改名房主')) throw new Error('host name edit did not update player/roster');
  await host.eval(`(()=>{const el=document.getElementById('lan-host-name'); el.value='测试房主'; el.dispatchEvent(new Event('input')); return true;})()`);
  // deliberately send the rule: take seat 2's offer but paste its answer into seat 1's box; host must route it by sid
  const offer = await waitFor(() => host.eval(`(()=>{const t=document.querySelectorAll('#lan-invites .lan-slot textarea[readonly]')[1]; return t && /^RRZ?1\\./.test(t.value) ? t.value : '';})()`), 30000, 'offer code');
  log('offer length', offer.length);

  // guest joins with offer
  await guest.eval(`document.getElementById('btn-lan').click(); document.getElementById('btn-lan-guest').click();`);
  if (testIp) await guest.eval(`document.getElementById('lan-guest-ip').value=${JSON.stringify(testIp)}; 'ip'`);
  await guest.eval(`(()=>{
    document.getElementById('lan-name').value='测试宾客';
    document.getElementById('lan-bike').value='1';
    document.getElementById('lan-invite').value=${JSON.stringify(offer)};
    document.getElementById('btn-lan-join').click();
    return true;
  })()`);
  const answer = await waitFor(() => guest.eval(`(()=>{const box=document.getElementById('lan-guest-answer'); const t=document.getElementById('lan-answer'); return box && !box.classList.contains('hidden') && t.value ? t.value : '';})()`), 15000, 'answer code');
  log('answer length', answer.length);
  if (testIp) {
    const offObj = decodeCode(offer), ansObj = decodeCode(answer);
    if (/\.local/.test(offObj.sdp) || /\.local/.test(ansObj.sdp)) throw new Error('IP replacement left .local candidates');
    if (!offObj.sdp.includes(testIp) || !ansObj.sdp.includes(testIp)) throw new Error('IP missing from SDP');
    log('IP candidates replaced', testIp);
  }

  // host accepts answer
  await host.eval(`(()=>{
    const ta=document.getElementById('lan-ans-0');
    ta.value=${JSON.stringify(answer)};
    ta.closest('.lan-slot').querySelectorAll('button');
    [...ta.closest('.lan-slot').querySelectorAll('button')].find(b=>b.textContent.includes('接受答复')).click();
    return true;
  })()`);
  await waitFor(() => guest.eval(`(()=>{const el=document.getElementById('lan-guest-lobby'); return el && !el.classList.contains('hidden');})()`), 12000, 'guest lobby');
  await waitFor(() => host.eval(`window.__game.G.humans.length === 2`), 8000, 'host humans=2');
  log('joined', await guest.eval(`({joined: window.__game.MP && window.__game.MP.joined, seat: window.__game.MP && window.__game.MP.seat, name: window.__game.G.player.name, humans: window.__game.G.humans.length})`),
    await host.eval(`({humans: window.__game.G.humans.length, peers: window.__game.MP && window.__game.MP.peers.length, roster: window.__game.G.humans.map(h=>h.name+':'+h.seat)})`));

  // guest lobby shows host's hard difficulty from welcome, then live-updates on host diff/roster broadcasts
  const guestWelcomeDiff = await guest.eval(`(()=>{
    const G = window.__game.G, b = document.getElementById('lan-guest-diff-badge');
    return { difficulty: G.difficulty, badge: b.textContent, hard: b.classList.contains('hard'), lobbyVisible: !document.getElementById('lan-guest-lobby').classList.contains('hidden') };
  })()`);
  log('guest welcome difficulty', guestWelcomeDiff);
  if (guestWelcomeDiff.difficulty !== 'hard' || guestWelcomeDiff.badge !== '地狱暴走' || !guestWelcomeDiff.hard || !guestWelcomeDiff.lobbyVisible) throw new Error('guest welcome difficulty sync failed: ' + JSON.stringify(guestWelcomeDiff));
  await host.eval(`document.querySelector('#lan-host-diff .diff-pill[data-diff-id="normal"]').click(); 'normal'`);
  await waitFor(() => guest.eval(`(()=>{const b=document.getElementById('lan-guest-diff-badge'); return window.__game.G.difficulty === 'normal' && b.textContent === '标准狂飙' && b.classList.contains('normal');})()`), 4000, 'guest live normal lobby badge');
  await host.eval(`document.querySelector('#lan-host-diff .diff-pill[data-diff-id="hard"]').click(); 'hard'`);
  await waitFor(() => guest.eval(`(()=>{const b=document.getElementById('lan-guest-diff-badge'); return window.__game.G.difficulty === 'hard' && b.textContent === '地狱暴走' && b.classList.contains('hard');})()`), 4000, 'guest live hard lobby badge');
  await host.eval(`document.querySelector('#lan-host-diff .diff-pill[data-diff-id="nightmare"]').click(); 'nightmare'`);
  await waitFor(() => guest.eval(`(()=>{const b=document.getElementById('lan-guest-diff-badge'); return window.__game.G.difficulty === 'nightmare' && b.textContent === '噩梦暴走' && b.classList.contains('nightmare');})()`), 4000, 'guest live nightmare lobby badge');
  await host.eval(`document.querySelector('#lan-host-diff .diff-pill[data-diff-id="hard"]').click(); 'hard'`);
  await waitFor(() => guest.eval(`(()=>{const b=document.getElementById('lan-guest-diff-badge'); return window.__game.G.difficulty === 'hard' && b.textContent === '地狱暴走' && b.classList.contains('hard');})()`), 4000, 'guest live hard lobby badge after nightmare');
  log('guest live lobby difficulty updates ok (normal/hard/nightmare)');

  // seat identity: lobby chips and recoloured rider/bike meshes
  const lobbyHost = await host.eval(`[...document.querySelectorAll('#lan-host-roster .lan-row')].map(r=>({text:r.textContent,color:r.querySelector('.seat-chip') && r.querySelector('.seat-chip').style.getPropertyValue('--sc')}))`);
  const lobbyGuest = await guest.eval(`[...document.querySelectorAll('#lan-guest-roster .lan-row')].map(r=>({text:r.textContent,color:r.querySelector('.seat-chip') && r.querySelector('.seat-chip').style.getPropertyValue('--sc')}))`);
  const palHost = await host.eval(`(()=>{const G=window.__game.G; return {same:G.player.parts===G.playerBikes[G.bikeIdx].parts, accent:G.player.palette.accent, seat:G.player.seat};})()`);
  const palGuest = await guest.eval(`(()=>{const G=window.__game.G; return {same:G.player.parts===G.playerBikes[G.bikeIdx].parts, accent:G.player.palette.accent, seat:G.player.seat};})()`);
  log('seat style', { lobbyHost, lobbyGuest, palHost, palGuest });
  if (lobbyHost.length !== 2 || lobbyGuest.length !== 2) throw new Error('lobby roster rows missing');
  if (lobbyHost[0].color !== '#24f0ff' || lobbyHost[1].color !== '#ff8a2a') throw new Error('host lobby seat chips wrong');
  if (lobbyGuest[1].color !== '#ff8a2a') throw new Error('guest lobby seat chip wrong');
  if (palHost.same || palGuest.same) throw new Error('seat palette was not applied to human meshes');
  if (Math.abs(palGuest.accent[0] - 1.0) > 0.01 || Math.abs(palGuest.accent[1] - 0.50) > 0.01) throw new Error('guest seat palette is not orange');

  // start race
  await host.eval(`document.getElementById('btn-lan-start').click()`);
  await waitFor(() => host.eval(`window.__game.G.state === 'countdown'`), 3000, 'host countdown');
  await waitFor(() => guest.eval(`window.__game.G.state === 'countdown'`), 5000, 'guest countdown');
  const cdDiffHost = await host.eval(`(()=>{const G=window.__game.G; const c=document.getElementById('cd-diff-badge'), h=document.getElementById('hud-diff-badge'); return {difficulty:G.difficulty, preset:window.__game.getDifficultyPreset().id, cd:c.textContent, cdHard:c.classList.contains('hard'), hud:h.textContent, hudHard:h.classList.contains('hard'), dataset:document.documentElement.dataset.diff};})()`);
  const cdDiffGuest = await guest.eval(`(()=>{const G=window.__game.G; const c=document.getElementById('cd-diff-badge'), h=document.getElementById('hud-diff-badge'); return {difficulty:G.difficulty, preset:window.__game.getDifficultyPreset().id, cd:c.textContent, cdHard:c.classList.contains('hard'), hud:h.textContent, hudHard:h.classList.contains('hard'), dataset:document.documentElement.dataset.diff};})()`);
  log('countdown difficulty', { cdDiffHost, cdDiffGuest });
  for (const [who, d] of [['host', cdDiffHost], ['guest', cdDiffGuest]]) {
    if (d.difficulty !== 'hard' || d.preset !== 'hard' || !d.cd.includes('地狱暴走') || !d.cd.includes('+25%') || !d.cdHard || d.hud !== '地狱' || !d.hudHard || d.dataset !== 'hard') throw new Error(who + ' countdown hard difficulty mismatch: ' + JSON.stringify(d));
  }
  const tagsHost = await waitFor(() => host.eval(`(()=>{const a=[...document.querySelectorAll('.htag.on')].map(e=>({name:e.querySelector('.ht-name').textContent,color:e.style.getPropertyValue('--hc')})); return a.length ? a : null;})()`), 3000, 'host human tag');
  const tagsGuest = await waitFor(() => guest.eval(`(()=>{const a=[...document.querySelectorAll('.htag.on')].map(e=>({name:e.querySelector('.ht-name').textContent,color:e.style.getPropertyValue('--hc')})); return a.length ? a : null;})()`), 3000, 'guest human tag');
  log('human tags', { tagsHost, tagsGuest });
  if (tagsHost.length !== 1 || tagsHost[0].name !== '测试宾客' || tagsHost[0].color !== '#ff8a2a') throw new Error('host human tag wrong');
  if (tagsGuest.length !== 1 || tagsGuest[0].name !== '测试房主' || tagsGuest[0].color !== '#24f0ff') throw new Error('guest human tag wrong');
  await host.eval(`window.__game.skipCountdown(); 'skip'`);
  await guest.eval(`window.__game.skipCountdown(); 'skip'`);
  await waitFor(() => host.eval(`window.__game.G.state === 'race'`), 7000, 'host race');
  await waitFor(() => guest.eval(`window.__game.G.state === 'race'`), 7000, 'guest race');
  const raceDiffHost = await host.eval(`({difficulty:window.__game.G.difficulty, hud:document.getElementById('hud-diff-badge').textContent, hudHard:document.getElementById('hud-diff-badge').classList.contains('hard'), dataset:document.documentElement.dataset.diff})`);
  const raceDiffGuest = await guest.eval(`({difficulty:window.__game.G.difficulty, hud:document.getElementById('hud-diff-badge').textContent, hudHard:document.getElementById('hud-diff-badge').classList.contains('hard'), dataset:document.documentElement.dataset.diff})`);
  log('race difficulty', { raceDiffHost, raceDiffGuest });
  for (const [who, d] of [['host', raceDiffHost], ['guest', raceDiffGuest]]) {
    if (d.difficulty !== 'hard' || d.hud !== '地狱' || !d.hudHard || d.dataset !== 'hard') throw new Error(who + ' race hard difficulty mismatch: ' + JSON.stringify(d));
  }
  if (lanMap) {
    const maps = { host: await host.eval(`window.__game.mapInfo().id`), guest: await guest.eval(`window.__game.mapInfo().id`) };
    log('race maps', maps);
    if (maps.host !== lanMap || maps.guest !== lanMap) throw new Error('guest map did not follow host: ' + JSON.stringify(maps));
  }
  log('race started', await host.eval(`({state:window.__game.G.state, humans:window.__game.G.humans.map(h=>h.seat+':'+h.name)})`),
    await guest.eval(`({state:window.__game.G.state, seat:window.__game.MP.seat, name:window.__game.G.player.name, humans:window.__game.G.humans.map(h=>h.seat+':'+h.name)})`));

  // guest holds throttle
  const gz0 = await guest.eval(`window.__game.G.player.z`);
  const hz0 = await host.eval(`window.__game.G.humans.find(h=>h.seat===1).z`);
  await guest.eval(`window.__game.INPUT.keys.KeyW = true; 'key'`);
  await sleep(1600);
  const gz1 = await guest.eval(`window.__game.G.player.z`);
  const hz1 = await host.eval(`window.__game.G.humans.find(h=>h.seat===1).z`);
  await guest.eval(`window.__game.INPUT.keys.KeyW = false; 'key'`);
  log('throttle test', { guestZ: [gz0, gz1], hostGuestZ: [hz0, hz1], guestSpeed: await guest.eval(`window.__game.G.player.speed`) });
  if (!(hz1 > hz0 + 2 && gz1 > gz0 + 2)) throw new Error('guest input did not move bike');

  // force both humans over the finish line
  await host.eval(`(()=>{const G=window.__game.G, end=window.__game.mapInfo().length - 4; G.humans.forEach(h=>{h.z=end; h.speed=50; h.invuln=99;}); return G.humans.length;})()`);
  await waitFor(() => host.eval(`window.__game.G.state === 'finish'`), 8000, 'host finish');
  await waitFor(() => guest.eval(`window.__game.G.state === 'finish'`), 8000, 'guest finish');
  log('finish both');
  await waitFor(() => host.eval(`window.__game.G.state === 'results'`), 9000, 'host results');
  await waitFor(() => guest.eval(`window.__game.G.state === 'results'`), 9000, 'guest results');
  await sleep(500);
  const hostRes = await host.eval(`(()=>{const G=window.__game.G; return {state:G.state, verdict:G.verdict&&{grade:G.verdict.grade, score:G.verdict.score}, visible:!document.getElementById('results').classList.contains('hidden'), rows:G.humans.map(h=>({seat:h.seat,name:h.name,finished:h.finished,placement:h.placement}))};})()`);
  const guestRes = await guest.eval(`(()=>{const G=window.__game.G, p=window.__game.G.player; return {state:G.state, verdict:G.verdict&&{grade:G.verdict.grade, score:G.verdict.score}, visible:!document.getElementById('results').classList.contains('hidden'), seat:p.seat, name:p.name, finished:p.finished, placement:p.placement, score:p.score, time:p.stats.time};})()`);
  log('host results', hostRes);
  log('guest results', guestRes);
  if (!guestRes.visible || !guestRes.verdict) throw new Error('guest results missing');
  const hardResHost = await host.eval(`(()=>{const v=window.__game.G.verdict; const badge=document.querySelector('#res-badges .badge.hard'); return {difficulty:v&&v.difficulty, name:v&&v.difficultyName, diffBonus:v&&v.diffBonus, score:v&&v.score, badgeHard:!!badge, badgeText:badge?badge.textContent:'', breakdownHas:document.getElementById('res-breakdown').textContent.includes('地狱加成'), rows:document.querySelectorAll('#res-breakdown .bd-row').length, strip:document.getElementById('res-strip').textContent, stripHard:!!document.querySelector('#res-strip .strip-diff.hard')};})()`);
  const hardResGuest = await guest.eval(`(()=>{const v=window.__game.G.verdict; const badge=document.querySelector('#res-badges .badge.hard'); return {difficulty:v&&v.difficulty, name:v&&v.difficultyName, diffBonus:v&&v.diffBonus, score:v&&v.score, badgeHard:!!badge, badgeText:badge?badge.textContent:'', breakdownHas:document.getElementById('res-breakdown').textContent.includes('地狱加成'), rows:document.querySelectorAll('#res-breakdown .bd-row').length, strip:document.getElementById('res-strip').textContent, stripHard:!!document.querySelector('#res-strip .strip-diff.hard')};})()`);
  log('hard results', { hardResHost, hardResGuest });
  for (const [who, r] of [['host', hardResHost], ['guest', hardResGuest]]) {
    if (r.difficulty !== 'hard' || r.name !== '地狱暴走' || !(r.diffBonus > 0) || !r.badgeHard || !r.badgeText.includes('地狱暴走 ×1.25') || !r.breakdownHas || r.rows !== 5 || !r.strip.includes('地狱暴走') || !r.stripHard) throw new Error(who + ' hard results mismatch: ' + JSON.stringify(r));
  }
  const tableHost = await host.eval(`(()=>{const box=document.getElementById('mp-standings'); return {hidden:box.classList.contains('hidden'), rows:[...document.querySelectorAll('#mp-standings-list .st-row')].map(r=>({rank:r.querySelector('.st-rank').textContent,name:r.querySelector('.st-name').textContent,ai:r.querySelector('.st-chip').classList.contains('ai'),color:r.querySelector('.st-chip').style.getPropertyValue('--sc')}))};})()`);
  const tableGuest = await guest.eval(`(()=>{const box=document.getElementById('mp-standings'); return {hidden:box.classList.contains('hidden'), rows:[...document.querySelectorAll('#mp-standings-list .st-row')].map(r=>({rank:r.querySelector('.st-rank').textContent,name:r.querySelector('.st-name').textContent,ai:r.querySelector('.st-chip').classList.contains('ai'),color:r.querySelector('.st-chip').style.getPropertyValue('--sc')}))};})()`);
  log('standings', { hostRows: tableHost.rows.length, guestRows: tableGuest.rows.length, hostHead: tableHost.rows.slice(0, 4), guestHead: tableGuest.rows.slice(0, 4) });
  if (tableHost.hidden || tableGuest.hidden) throw new Error('standings table hidden in multiplayer results');
  for (const table of [tableHost, tableGuest]) {
    if (table.rows.length !== 14) throw new Error('standings row count expected 14, got ' + table.rows.length);
    if (table.rows.filter(r => !r.ai).length !== 2) throw new Error('standings human rows wrong');
    if (table.rows.filter(r => r.ai).length !== 12) throw new Error('standings AI rows wrong');
    if (!table.rows.some(r => !r.ai && r.name.startsWith('测试房主') && r.color === '#24f0ff')) throw new Error('host row/color missing');
    if (!table.rows.some(r => !r.ai && r.name.startsWith('测试宾客') && r.color === '#ff8a2a')) throw new Error('guest row/color missing');
  }
  const tagsAfterFinish = await host.eval(`document.querySelectorAll('.htag.on').length`);
  if (tagsAfterFinish !== 0) throw new Error('finished humans should hide their tags');
  const tagRootsAfterFinish = await host.eval(`({htag:document.querySelectorAll('.htag').length, etag:document.querySelectorAll('.etag').length})`);
  if (tagRootsAfterFinish.htag !== 4 || tagRootsAfterFinish.etag !== 12) throw new Error('tag roots were destroyed by finish: ' + JSON.stringify(tagRootsAfterFinish));

  // host retry starts a fresh synced race
  await waitFor(() => host.eval(`document.getElementById('results').classList.contains('ready')`), 8000, 'host results ready');
  if (nextLanMap) {
    const pick = await host.eval(`(()=>{const btn=document.querySelector('#res-map-list .rmp-btn[data-map-id="${nextLanMap}"]'); if(!btn) return {found:false}; btn.click(); return {found:true, next:window.__game.MP.nextMapId, count:document.querySelectorAll('#res-map-list .rmp-btn').length};})()`);
    log('next map pick', pick);
    if (!pick.found || pick.next !== nextLanMap) throw new Error('next map pick failed: ' + JSON.stringify(pick));
    const guestPicker = await guest.eval(`document.querySelectorAll('#res-map-list .rmp-btn').length`);
    log('guest result picker buttons', guestPicker);
    if (guestPicker !== 0) throw new Error('guest must not get the results map picker');
  }
  // host switches next difficulty to normal in results -> guest read-only badge updates live
  const hostNextDiff = await host.eval(`(()=>{
    const list = document.getElementById('res-diff-list');
    const activeBefore = (list.querySelector('.diff-btn.active') || {}).dataset?.diffId;
    const btn = list.querySelector('.diff-btn[data-diff-id="normal"]');
    if (!btn) return { found: false, html: list.innerHTML };
    btn.click();
    const activeAfter = (list.querySelector('.diff-btn.active') || {}).dataset?.diffId;
    return { found: true, count: list.querySelectorAll('.diff-btn').length, activeBefore, activeAfter, next: window.__game.MP.nextDifficulty, difficultyNow: window.__game.G.difficulty, stored: localStorage.getItem('baoli_moto_diff_v1') };
  })()`);
  log('host next difficulty pick', hostNextDiff);
  if (!hostNextDiff.found || hostNextDiff.count !== 3 || hostNextDiff.activeBefore !== 'hard' || hostNextDiff.activeAfter !== 'normal' || hostNextDiff.next !== 'normal' || hostNextDiff.difficultyNow !== 'hard' || hostNextDiff.stored !== 'normal') throw new Error('host results next difficulty pick failed: ' + JSON.stringify(hostNextDiff));
  const guestNextDiff = await waitFor(async () => {
    const s = await guest.eval(`(()=>{
      const list = document.getElementById('res-diff-list');
      const badge = list.querySelector('.diff-badge');
      return { badgeText: badge ? badge.textContent : '', normalClass: !!list.querySelector('.diff-badge.normal'), buttons: list.querySelectorAll('button').length, readonly: list.classList.contains('diff-readonly'), raceDiff: window.__game.G.difficulty, next: window.__game.MP.nextDifficulty };
    })()`);
    return s.badgeText.includes('标准狂飙') && s.normalClass && s.buttons === 0 && s.readonly ? s : null;
  }, 4000, 'guest live results difficulty badge');
  log('guest live results difficulty', guestNextDiff);
  if (guestNextDiff.raceDiff !== 'hard' || guestNextDiff.next !== 'normal') throw new Error('guest next difficulty ack state wrong: ' + JSON.stringify(guestNextDiff));
  await host.eval(`document.getElementById('btn-retry').click()`);
  await waitFor(() => host.eval(`window.__game.G.state === 'countdown'`), 5000, 'host retry countdown');
  await waitFor(() => guest.eval(`window.__game.G.state === 'countdown'`), 8000, 'guest retry countdown');
  const retryDiffHost = await host.eval(`(()=>{const G=window.__game.G; const c=document.getElementById('cd-diff-badge'), h=document.getElementById('hud-diff-badge'); return {state:G.state, difficulty:G.difficulty, preset:window.__game.getDifficultyPreset().id, cd:c.textContent, cdNormal:c.classList.contains('normal'), hud:h.textContent, hudNormal:h.classList.contains('normal'), dataset:document.documentElement.dataset.diff};})()`);
  const retryDiffGuest = await guest.eval(`(()=>{const G=window.__game.G; const c=document.getElementById('cd-diff-badge'), h=document.getElementById('hud-diff-badge'); return {state:G.state, difficulty:G.difficulty, preset:window.__game.getDifficultyPreset().id, cd:c.textContent, cdNormal:c.classList.contains('normal'), hud:h.textContent, hudNormal:h.classList.contains('normal'), dataset:document.documentElement.dataset.diff};})()`);
  log('retry countdown difficulty', { retryDiffHost, retryDiffGuest });
  for (const [who, d] of [['host', retryDiffHost], ['guest', retryDiffGuest]]) {
    if (d.state !== 'countdown' || d.difficulty !== 'normal' || d.preset !== 'normal' || d.cd !== '标准狂飙' || !d.cdNormal || d.hud !== '标准' || !d.hudNormal || d.dataset !== 'normal') throw new Error(who + ' retry countdown difficulty mismatch: ' + JSON.stringify(d));
  }
  const retryTagsHost = await waitFor(() => host.eval(`(()=>{const a=[...document.querySelectorAll('.htag.on')].map(e=>({name:e.querySelector('.ht-name').textContent,color:e.style.getPropertyValue('--hc')})); return a.length ? a : null;})()`), 3000, 'host retry human tag');
  const retryTagsGuest = await waitFor(() => guest.eval(`(()=>{const a=[...document.querySelectorAll('.htag.on')].map(e=>({name:e.querySelector('.ht-name').textContent,color:e.style.getPropertyValue('--hc')})); return a.length ? a : null;})()`), 3000, 'guest retry human tag');
  log('retry tags', { retryTagsHost, retryTagsGuest });
  if (retryTagsHost.length !== 1 || retryTagsHost[0].name !== '测试宾客' || retryTagsHost[0].color !== '#ff8a2a') throw new Error('host retry human tag wrong');
  if (retryTagsGuest.length !== 1 || retryTagsGuest[0].name !== '测试房主' || retryTagsGuest[0].color !== '#24f0ff') throw new Error('guest retry human tag wrong');
  await host.eval(`window.__game.skipCountdown(); 'skip'`);
  await guest.eval(`window.__game.skipCountdown(); 'skip'`);
  await waitFor(() => host.eval(`window.__game.G.state === 'race'`), 5000, 'host retry race');
  await waitFor(() => guest.eval(`window.__game.G.state === 'race'`), 5000, 'guest retry race');
  const retryRaceDiffHost = await host.eval(`({state:window.__game.G.state, difficulty:window.__game.G.difficulty, hud:document.getElementById('hud-diff-badge').textContent, hudNormal:document.getElementById('hud-diff-badge').classList.contains('normal'), dataset:document.documentElement.dataset.diff})`);
  const retryRaceDiffGuest = await guest.eval(`({state:window.__game.G.state, difficulty:window.__game.G.difficulty, hud:document.getElementById('hud-diff-badge').textContent, hudNormal:document.getElementById('hud-diff-badge').classList.contains('normal'), dataset:document.documentElement.dataset.diff})`);
  log('retry race difficulty', { retryRaceDiffHost, retryRaceDiffGuest });
  for (const [who, d] of [['host', retryRaceDiffHost], ['guest', retryRaceDiffGuest]]) {
    if (d.state !== 'race' || d.difficulty !== 'normal' || d.hud !== '标准' || !d.hudNormal || d.dataset !== 'normal') throw new Error(who + ' retry race normal difficulty mismatch: ' + JSON.stringify(d));
  }
  if (nextLanMap) {
    const maps2 = { host: await host.eval(`window.__game.mapInfo().id`), guest: await guest.eval(`window.__game.mapInfo().id`) };
    log('retry maps', maps2);
    if (maps2.host !== nextLanMap || maps2.guest !== nextLanMap) throw new Error('retry did not use picked map: ' + JSON.stringify(maps2));
  }
  log('retry ok', await guest.eval(`({seat: window.__game.MP.seat, state: window.__game.G.state, humans: window.__game.G.humans.length, z: window.__game.G.player.z})`));
  const retryHost = await host.eval(`(()=>{const G=window.__game.G; return {humans:G.humans.map(h=>({seat:h.seat,name:h.name,player:h===G.player,accent:h.palette&&h.palette.accent})), tags:[...document.querySelectorAll('.htag.on')].map(e=>e.querySelector('.ht-name').textContent)};})()`);
  const retryGuest = await guest.eval(`(()=>{const G=window.__game.G; return {humans:G.humans.map(h=>({seat:h.seat,name:h.name,player:h===G.player,accent:h.palette&&h.palette.accent})), tags:[...document.querySelectorAll('.htag.on')].map(e=>e.querySelector('.ht-name').textContent)};})()`);
  log('retry identity', JSON.stringify({ retryHost, retryGuest }));

  // both human riders earn an independent near-miss reward; only the guest gets its own HUD pulse
  await host.eval(`(()=>{
    const dbg=window.__game, G=dbg.G, MP=dbg.MP, K=dbg.INPUT.keys;
    for (const k of Object.keys(K)) K[k]=false;
    G.pickups=[]; G.hazards=[];
    const car=G.traffic[0];
    G.traffic=[car]; car.curZ=520; car.prevZ=520; car.lat=0; car.wobble=0; car.passed=false;
    for (const h of G.humans) {
      h.z=500; h.lat=0; h.speed=0; h.latVel=0; h.lean=0; h.steerVis=0;
      h.alive=true; h.crashTimer=0; h.finished=false; h.invuln=0; h.blocking=false; h.attackAnim=null; h.combo=0; h.comboTime=0;
      h.overdrive=0; h.overdriveT=0; h.nitro=50; h.boosting=false; h._wasBoost=false;
      h.nearCd=[]; h.nearBoostT=0; h.stats.nearMisses=0; h.score.style=0;
      h.input={KeyW:false,KeyS:false,KeyA:false,KeyD:false,ShiftLeft:false,Space:false};
    }
    MP.evq.length=0;
    return {type:car.def.type, z:G.player.z};
  })()`);
  await guest.eval(`(()=>{const G=window.__game.G; for (const k of Object.keys(window.__game.INPUT.keys)) window.__game.INPUT.keys[k]=false; G.traffic.length=1; return G.traffic.length;})()`);
  await waitFor(() => guest.eval(`window.__game.G.player.z > 495`), 3000, 'guest camera follows teleport');
  await sleep(150);
  const hostNear = await host.eval(`(()=>{
    const dbg=window.__game, G=dbg.G, INPUT=dbg.INPUT;
    const car=G.traffic[0];
    const dims=[[1.05,2.2],[1.22,2.85],[1.0,2.0]][car.def.type];
    const clearance=dims[0]+0.6, hl=dims[1];
    for (const k of Object.keys(INPUT.keys)) INPUT.keys[k]=false;
    car.prevZ=car.curZ; car.lat=0; car.wobble=0;
    for (const h of G.humans) {
      h.z=car.curZ+hl-0.8; h.lat=(h.seat===0?1:-1)*(clearance+0.35);
      h.latVel=0; h.speed=46; h.alive=true; h.crashTimer=0; h.finished=false; h.invuln=0; h.blocking=false; h.attackAnim=null; h.combo=0; h.comboTime=0;
      h.overdrive=0; h.overdriveT=0; h.nitro=50; h.nearCd=[]; h.nearBoostT=0; h.stats.nearMisses=0; h.score.style=0;
      h.input={KeyW:true,KeyS:false,KeyA:false,KeyD:false,ShiftLeft:false,Space:false};
    }
    INPUT.keys.KeyW=true;
    G.fx.camKick=0;
    dbg.sim(0.12);
    for (const k of Object.keys(INPUT.keys)) INPUT.keys[k]=false;
    const nw=document.getElementById('nitro-wrap'), odb=document.getElementById('overdrive-box');
    return {type:car.def.type, state:G.state,
      humans:G.humans.map(h=>({seat:h.seat,z:+h.z.toFixed(1),speed:+h.speed.toFixed(2),near:h.stats.nearMisses,style:h.score.style,nitro:+h.nitro.toFixed(2),od:+h.overdrive.toFixed(1),boostT:+h.nearBoostT.toFixed(2),cd:+(h.nearCd[0]??-99).toFixed(2)})),
      gain:nw.classList.contains('neargain'), odGain:odb.classList.contains('neargain'),
      pops:[...document.querySelectorAll('.pop.nearhit')].map(e=>e.textContent),
      vfx:dbg.PARTS.list.filter(p=>p.kind===6).length, camKick:+G.fx.camKick.toFixed(3)};
  })()`);
  log('host near-miss', hostNear);
  if (hostNear.state !== 'race' || hostNear.humans.length !== 2) throw new Error('host near-miss setup invalid');
  for (const h of hostNear.humans) {
    if (h.near !== 1 || h.style !== 85 || h.od !== 6 || h.nitro <= 59.9 || h.boostT <= 0 || h.cd < 0) throw new Error('host human near-miss reward missing seat ' + h.seat + ': ' + JSON.stringify(h));
  }
  if (!hostNear.gain || !hostNear.odGain) throw new Error('host near-gain HUD pulse missing');
  if (hostNear.pops.length) throw new Error('host near-miss popup should not exist: ' + JSON.stringify(hostNear.pops));
  if (hostNear.vfx !== 12) throw new Error('host local rider should emit 12 V streamlines, got ' + hostNear.vfx);
  if (hostNear.camKick !== 0.26) throw new Error('host near-miss camera kick missing: ' + hostNear.camKick);
  const guestNear = await waitFor(async () => {
    const s = await guest.eval(`(()=>{const G=window.__game.G,p=G.player; return {near:p.stats.nearMisses,nitro:+p.nitro.toFixed(2),od:+p.overdrive.toFixed(1),speed:+p.speed.toFixed(2),pops:[...document.querySelectorAll('.pop.nearhit')].map(e=>e.textContent),gain:document.getElementById('nitro-wrap').classList.contains('neargain'),odGain:document.getElementById('overdrive-box').classList.contains('neargain'),vfx:window.__game.PARTS.list.filter(p=>p.kind===6).length};})()`);
    return s.near > 0 && s.gain && s.odGain && s.vfx > 0 ? s : null;
  }, 4000, 'guest near-miss feedback', 25);
  await guest.eval(`window.__game.INPUT.keys.KeyW=false; 'off'`);
  log('guest near-miss', guestNear);
  if (guestNear.pops.length) throw new Error('guest near-miss popup should not exist: ' + JSON.stringify(guestNear.pops));
  if (guestNear.vfx !== 12) throw new Error('guest V streamlines missing: ' + guestNear.vfx);
  if (guestNear.nitro <= 59.9 || guestNear.od < 6) throw new Error('guest near-miss resource sync missing: ' + JSON.stringify(guestNear));

  // AI attack misses still use a dodge popup; traffic near-misses stay popup-free.
  const dodgeBefore = await guest.eval(`document.querySelectorAll('.pop.dodge').length`);
  await host.eval(`window.__game.MP.evq.push({s:1,e:'near',who:-1,tgt:1,dodge:85,text:'闪避 +85',z:window.__game.G.player.z,lat:window.__game.G.player.lat}); 'dodge-queued'`);
  const guestDodge = await waitFor(async () => {
    const s = await guest.eval(`(()=>{const fs=[...document.querySelectorAll('.pop')]; return {dodgeCount:fs.filter(e=>e.classList.contains('dodge')).length,pops:fs.filter(e=>e.classList.contains('dodge')).map(e=>e.textContent),nearhit:fs.filter(e=>e.classList.contains('nearhit')).map(e=>e.textContent)};})()`);
    return s.dodgeCount > dodgeBefore && s.pops.includes('闪避 +85') ? s : null;
  }, 3000, 'guest dodge popup', 25);
  log('guest dodge popup', guestDodge);
  if (guestDodge.nearhit.length) throw new Error('guest traffic near-miss should stay popup-free: ' + JSON.stringify(guestDodge));

  // --- Third race: host picks nightmare in results -> guest live badge, both run on nightmare ---
  await host.eval(`(()=>{const G=window.__game.G, end=window.__game.mapInfo().length - 4; G.humans.forEach(h=>{h.z=end; h.speed=50; h.invuln=99;}); return G.humans.length;})()`);
  await waitFor(() => host.eval(`window.__game.G.state === 'finish'`), 8000, 'host finish before nightmare');
  await waitFor(() => guest.eval(`window.__game.G.state === 'finish'`), 8000, 'guest finish before nightmare');
  await waitFor(() => host.eval(`window.__game.G.state === 'results'`), 9000, 'host results before nightmare');
  await waitFor(() => guest.eval(`window.__game.G.state === 'results'`), 9000, 'guest results before nightmare');
  await waitFor(() => host.eval(`document.getElementById('results').classList.contains('ready')`), 8000, 'host results ready before nightmare');
  const hostNextNightmare = await host.eval(`(()=>{
    const list = document.getElementById('res-diff-list');
    const activeBefore = (list.querySelector('.diff-btn.active') || {}).dataset?.diffId;
    const btn = list.querySelector('.diff-btn[data-diff-id="nightmare"]');
    if (!btn) return { found: false, html: list.innerHTML };
    btn.click();
    const activeAfter = (list.querySelector('.diff-btn.active') || {}).dataset?.diffId;
    return { found: true, count: list.querySelectorAll('.diff-btn').length, activeBefore, activeAfter, next: window.__game.MP.nextDifficulty, difficultyNow: window.__game.G.difficulty, stored: localStorage.getItem('baoli_moto_diff_v1') };
  })()`);
  log('host next nightmare pick', hostNextNightmare);
  if (!hostNextNightmare.found || hostNextNightmare.count !== 3 || hostNextNightmare.activeBefore !== 'normal' || hostNextNightmare.activeAfter !== 'nightmare' || hostNextNightmare.next !== 'nightmare' || hostNextNightmare.difficultyNow !== 'normal' || hostNextNightmare.stored !== 'nightmare') throw new Error('host results next nightmare pick failed: ' + JSON.stringify(hostNextNightmare));
  const guestResNightmare = await waitFor(async () => {
    const s = await guest.eval(`(()=>{
      const list = document.getElementById('res-diff-list');
      const badge = list.querySelector('.diff-badge');
      return { badgeText: badge ? badge.textContent : '', nightmareClass: !!list.querySelector('.diff-badge.nightmare'), buttons: list.querySelectorAll('button').length, readonly: list.classList.contains('diff-readonly'), raceDiff: window.__game.G.difficulty, next: window.__game.MP.nextDifficulty };
    })()`);
    return s.badgeText.includes('噩梦暴走') && s.nightmareClass && s.buttons === 0 && s.readonly ? s : null;
  }, 4000, 'guest live results nightmare badge');
  log('guest live results nightmare', guestResNightmare);
  if (guestResNightmare.raceDiff !== 'normal' || guestResNightmare.next !== 'nightmare') throw new Error('guest nightmare next ack state wrong: ' + JSON.stringify(guestResNightmare));
  await host.eval(`document.getElementById('btn-retry').click()`);
  await waitFor(() => host.eval(`window.__game.G.state === 'countdown'`), 5000, 'host nightmare countdown');
  await waitFor(() => guest.eval(`window.__game.G.state === 'countdown'`), 8000, 'guest nightmare countdown');
  const nmDiffHost = await host.eval(`(()=>{const G=window.__game.G; const D=window.__game.getDifficultyPreset(); const c=document.getElementById('cd-diff-badge'), h=document.getElementById('hud-diff-badge'); return {state:G.state, difficulty:G.difficulty, preset:D.id, scoreMult:D.scoreMult, speedCap:D.speedCap, cd:c.textContent, cdNightmare:c.classList.contains('nightmare'), hud:h.textContent, hudNightmare:h.classList.contains('nightmare'), dataset:document.documentElement.dataset.diff};})()`);
  const nmDiffGuest = await guest.eval(`(()=>{const G=window.__game.G; const D=window.__game.getDifficultyPreset(); const c=document.getElementById('cd-diff-badge'), h=document.getElementById('hud-diff-badge'); return {state:G.state, difficulty:G.difficulty, preset:D.id, scoreMult:D.scoreMult, speedCap:D.speedCap, cd:c.textContent, cdNightmare:c.classList.contains('nightmare'), hud:h.textContent, hudNightmare:h.classList.contains('nightmare'), dataset:document.documentElement.dataset.diff};})()`);
  log('nightmare countdown difficulty', { nmDiffHost, nmDiffGuest });
  for (const [who, d] of [['host', nmDiffHost], ['guest', nmDiffGuest]]) {
    if (d.state !== 'countdown' || d.difficulty !== 'nightmare' || d.preset !== 'nightmare' || d.scoreMult !== 1.5 || d.speedCap !== 82 || d.cd !== '噩梦暴走 · +50% 得分' || !d.cdNightmare || d.hud !== '噩梦' || !d.hudNightmare || d.dataset !== 'nightmare') throw new Error(who + ' countdown nightmare difficulty mismatch: ' + JSON.stringify(d));
  }
  await host.eval(`window.__game.skipCountdown(); 'skip'`);
  await guest.eval(`window.__game.skipCountdown(); 'skip'`);
  await waitFor(() => host.eval(`window.__game.G.state === 'race'`), 5000, 'host nightmare race');
  await waitFor(() => guest.eval(`window.__game.G.state === 'race'`), 5000, 'guest nightmare race');
  const nmRaceHost = await host.eval(`(()=>{const G=window.__game.G, D=window.__game.getDifficultyPreset(); return {state:G.state, difficulty:G.difficulty, preset:D.id, speedCap:D.speedCap, scoreMult:D.scoreMult, hud:document.getElementById('hud-diff-badge').textContent, hudNightmare:document.getElementById('hud-diff-badge').classList.contains('nightmare'), dataset:document.documentElement.dataset.diff};})()`);
  const nmRaceGuest = await guest.eval(`(()=>{const G=window.__game.G, D=window.__game.getDifficultyPreset(); return {state:G.state, difficulty:G.difficulty, preset:D.id, speedCap:D.speedCap, scoreMult:D.scoreMult, hud:document.getElementById('hud-diff-badge').textContent, hudNightmare:document.getElementById('hud-diff-badge').classList.contains('nightmare'), dataset:document.documentElement.dataset.diff};})()`);
  log('nightmare race difficulty', { nmRaceHost, nmRaceGuest });
  for (const [who, d] of [['host', nmRaceHost], ['guest', nmRaceGuest]]) {
    if (d.state !== 'race' || d.difficulty !== 'nightmare' || d.preset !== 'nightmare' || d.speedCap !== 82 || d.scoreMult !== 1.5 || d.hud !== '噩梦' || !d.hudNightmare || d.dataset !== 'nightmare') throw new Error(who + ' race nightmare difficulty mismatch: ' + JSON.stringify(d));
  }
  log('nightmare race live sync ok');

  // host hidden suspends and shows wait overlay on guest
  await host.eval(`Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); 'hidden'`);
  await waitFor(() => guest.eval(`window.__game.MP.waiting && !document.getElementById('mp-wait').classList.contains('hidden')`), 5000, 'guest wait overlay');
  log('guest wait overlay shown');
  await host.eval(`Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); 'visible'`);
  await waitFor(() => guest.eval(`!window.__game.MP.waiting && document.getElementById('mp-wait').classList.contains('hidden')`), 5000, 'guest resumed');
  log('guest resumed');

  // guest leaves mid-race: local title, host keeps dropped bike on field
  await guest.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })); 'esc'`);
  await waitFor(() => guest.eval(`!document.getElementById('mp-leave').classList.contains('hidden')`), 3000, 'leave overlay');
  await guest.eval(`document.getElementById('btn-mp-leave').click()`);
  await waitFor(() => guest.eval(`window.__game.G.state === 'title' && !window.__game.MP.active`), 5000, 'guest title after leave');
  await waitFor(() => host.eval(`(()=>{const h=window.__game.G.humans.find(x=>x.seat===1); return !!h && h.dropped;})()`), 5000, 'host dropped human');
  log('guest left', { guestState: await guest.eval(`window.__game.G.state`), hostHumans: await host.eval(`window.__game.G.humans.map(h=>({name:h.name, dropped:h.dropped, seat:h.seat}))`) });
  const guestSolo = await guest.eval(`(()=>{const G=window.__game.G; return {same:G.player.parts===G.playerBikes[G.bikeIdx||0].parts, active:window.__game.MP.active, seat:G.player.seat};})()`);
  if (!guestSolo.same || guestSolo.active || guestSolo.seat !== 0) throw new Error('guest solo appearance not restored');
  await host.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })); 'esc'`);
  await waitFor(() => host.eval(`!document.getElementById('mp-leave').classList.contains('hidden')`), 3000, 'host leave overlay');
  await host.eval(`document.getElementById('btn-mp-leave').click()`);
  await waitFor(() => host.eval(`window.__game.G.state === 'title' && !window.__game.MP.active`), 5000, 'host title after leave');
  const hostSolo = await host.eval(`(()=>{const G=window.__game.G; return {same:G.player.parts===G.playerBikes[G.bikeIdx||0].parts, active:window.__game.MP.active, seat:G.player.seat};})()`);
  if (!hostSolo.same || hostSolo.active || hostSolo.seat !== 0) throw new Error('host solo appearance not restored');
  log('appearance restored', { guestSolo, hostSolo });

  // remembered LAN profile fields survive a page reload
  await host.eval(`(()=>{const set=(id,v)=>{const el=document.getElementById(id); el.value=v; el.dispatchEvent(new Event('input'));}; set('lan-host-name','阿明'); set('lan-host-ip','192.168.1.8'); return true;})()`);
  await guest.eval(`(()=>{const set=(id,v)=>{const el=document.getElementById(id); el.value=v; el.dispatchEvent(new Event('input'));}; set('lan-name','小蓝'); set('lan-guest-ip','192.168.1.9'); return true;})()`);
  await host.send('Page.reload');
  await guest.send('Page.reload');
  await waitFor(() => host.eval(`window.__game && window.__game.G && window.__game.G.state === 'title'`), 15000, 'host reload');
  await waitFor(() => guest.eval(`window.__game && window.__game.G && window.__game.G.state === 'title'`), 15000, 'guest reload');
  const persistedHost = await host.eval(`({name:document.getElementById('lan-host-name').value, ip:document.getElementById('lan-host-ip').value})`);
  const persistedGuest = await guest.eval(`({name:document.getElementById('lan-name').value, ip:document.getElementById('lan-guest-ip').value})`);
  log('persisted profile', { persistedHost, persistedGuest });
  if (persistedHost.name !== '阿明' || persistedHost.ip !== '192.168.1.8') throw new Error('host name/IP not remembered');
  if (persistedGuest.name !== '小蓝' || persistedGuest.ip !== '192.168.1.9') throw new Error('guest name/IP not remembered');

  log('host errors', host.errors());
  log('guest errors', guest.errors());
  if (host.errors().length || guest.errors().length) throw new Error('page errors recorded');
  console.log('TEST OK');
} catch (e) {
  console.error('TEST FAILED', e);
  try { if (host) { console.error('host state', await host.eval(`({state: window.__game?.G?.state, humans: window.__game?.G?.humans?.length, mp: window.__game?.MP && {active:window.__game.MP.active, role:window.__game.MP.role, joined:window.__game.MP.joined, peers:window.__game.MP.peers.length, slots:window.__game.MP.invites.map(s=>({state:s.state,status:s.status,len:(s.code||'').length}))}, dom: document.getElementById('lan-invites')?.innerText?.slice(0,200)})`)); console.error('host errors', host.errors()); } } catch {}
  try { if (guest) { console.error('guest state', await guest.eval(`({state: window.__game?.G?.state, humans: window.__game?.G?.humans?.length, mp: window.__game?.MP && {active:window.__game.MP.active, role:window.__game.MP.role, joined:window.__game.MP.joined, seat:window.__game.MP.seat}, msg: document.getElementById('lan-msg')?.textContent, gmsg: document.getElementById('lan-guest-msg')?.textContent})`)); console.error('guest errors', guest.errors()); } } catch {}
  process.exitCode = 1;
} finally {
  try { host?.ws.close(); guest?.ws.close(); } catch {}
  for (const proc of procs) proc.kill();
  await sleep(300);
  for (const userDir of userDirs) { try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {} }
}
