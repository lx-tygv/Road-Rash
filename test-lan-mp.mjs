import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('./Road Rash.html', import.meta.url).href;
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
    '--window-size=480,320',
    fileUrl,
  ], { stdio: 'ignore' });
  procs.push(proc);
  return proc;
}
const hostPort = 9347, guestPort = 9349;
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

  // host opens a room
  await host.eval(`document.getElementById('btn-lan').click()`);
  if (testIp) await host.eval(`document.getElementById('lan-host-ip').value=${JSON.stringify(testIp)}; 'ip'`);
  await host.eval(`(()=>{const p=document.getElementById('lan-pin-host'); p.value='1234'; p.dispatchEvent(new Event('input')); document.getElementById('btn-lan-host').click(); return true;})()`);
  await sleep(1000);
  log('host slots', await host.eval(`({slots: window.__game.MP.invites.map(s=>({state:s.state,status:s.status,len:(s.code||'').length})), dom: document.getElementById('lan-invites').innerText.slice(0,200), taCount: document.querySelectorAll('#lan-invites textarea').length, ta: Array.from(document.querySelectorAll('#lan-invites textarea')).map(t=>({v:(t.value||'').slice(0,6), ro:t.readOnly, attr:t.hasAttribute('readonly')}))})`));
  // deliberately send the rule: take seat 2's offer but paste its answer into seat 1's box; host must route it by sid
  const offer = await waitFor(() => host.eval(`(()=>{const t=document.querySelectorAll('#lan-invites .lan-slot textarea[readonly]')[1]; return t && /^RRZ?1\\./.test(t.value) ? t.value : '';})()`), 30000, 'offer code');
  log('offer length', offer.length);

  // guest joins with offer
  await guest.eval(`document.getElementById('btn-lan').click(); document.getElementById('btn-lan-guest').click();`);
  if (testIp) await guest.eval(`document.getElementById('lan-guest-ip').value=${JSON.stringify(testIp)}; 'ip'`);
  await guest.eval(`(()=>{
    document.getElementById('lan-name').value='测试宾客';
    document.getElementById('lan-bike').value='1';
    document.getElementById('lan-pin').value='1234';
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

  // start race
  await host.eval(`document.getElementById('btn-lan-start').click()`);
  await waitFor(() => host.eval(`window.__game.G.state === 'countdown'`), 3000, 'host countdown');
  await waitFor(() => guest.eval(`window.__game.G.state === 'countdown'`), 5000, 'guest countdown');
  await host.eval(`window.__game.skipCountdown(); 'skip'`);
  await guest.eval(`window.__game.skipCountdown(); 'skip'`);
  await waitFor(() => host.eval(`window.__game.G.state === 'race'`), 7000, 'host race');
  await waitFor(() => guest.eval(`window.__game.G.state === 'race'`), 7000, 'guest race');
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

  // host retry starts a fresh synced race
  await waitFor(() => host.eval(`document.getElementById('results').classList.contains('ready')`), 8000, 'host results ready');
  if (nextLanMap) {
    const pick = await host.eval(`(()=>{const row=document.getElementById('res-map-row'), list=document.getElementById('res-map-list'); const btn=list&&list.querySelector('.rmp-btn[data-map-id="${nextLanMap}"]'); const state={hidden:row.classList.contains('hidden'), count:list?list.children.length:0, active:window.__game.mapInfo().id}; if(!btn) return {...state, clicked:false}; btn.click(); return {...state, clicked:true, next:window.__game.MP.nextMapId, activeAfter:window.__game.mapInfo().id}; })()`);
    log('results map picker', pick);
    if (pick.hidden || !pick.clicked || pick.next !== nextLanMap || pick.activeAfter !== pick.active) throw new Error('host next-map selection failed: ' + JSON.stringify(pick));
    const guestPick = await guest.eval(`(()=>{const row=document.getElementById('res-map-row'), list=document.getElementById('res-map-list'); return {hidden:row.classList.contains('hidden'), count:list?list.querySelectorAll('.rmp-btn').length:0, next:window.__game.MP.nextMapId||null};})()`);
    log('guest map picker', guestPick);
    if (!guestPick.hidden || guestPick.count !== 0 || guestPick.next) throw new Error('guest unexpectedly has host map picker');
  }
  await host.eval(`document.getElementById('btn-retry').click()`);
  await waitFor(() => host.eval(`window.__game.G.state === 'countdown'`), 5000, 'host retry countdown');
  await waitFor(() => guest.eval(`window.__game.G.state === 'countdown'`), 8000, 'guest retry countdown');
  await host.eval(`window.__game.skipCountdown(); 'skip'`);
  await guest.eval(`window.__game.skipCountdown(); 'skip'`);
  await waitFor(() => host.eval(`window.__game.G.state === 'race'`), 5000, 'host retry race');
  await waitFor(() => guest.eval(`window.__game.G.state === 'race'`), 5000, 'guest retry race');
  if (nextLanMap) {
    const maps2 = { host: await host.eval(`window.__game.mapInfo().id`), guest: await guest.eval(`window.__game.mapInfo().id`) };
    log('retry maps', maps2);
    if (maps2.host !== nextLanMap || maps2.guest !== nextLanMap) throw new Error('next round did not use host map: ' + JSON.stringify(maps2));
  }
  log('retry ok', await guest.eval(`({seat: window.__game.MP.seat, state: window.__game.G.state, humans: window.__game.G.humans.length, z: window.__game.G.player.z})`));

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
