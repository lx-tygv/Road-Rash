// End-to-end browser verification for map density, multi-lane heterogeneous
// pickup nodes, traffic wake-up, anti-snake-sweep and the four new item types.
// Run: node tests/features/items-density.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const port = Number(process.env.RR_ITEMS_PORT || 9385);
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-items-'));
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

  // Shared page-side helpers. The test keeps G.frozen = true so only explicit
  // dbg.sim() steps advance the world while requestAnimationFrame still paints
  // the HUD (for DOM/HUD assertions).
  await page.eval(`(() => {
    const dbg = window.__game;
    dbg.freeze(true);
    const H = window.__it = {
      dbg,
      get G() { return dbg.G; },
      get INPUT() { return dbg.INPUT; },
      assert(ok, msg) { if (!ok) throw new Error('ASSERT: ' + msg); },
      frames(n = 2) {
        return new Promise(res => {
          let c = 0;
          const tick = () => { if (++c >= n) res(); else requestAnimationFrame(tick); };
          requestAnimationFrame(tick);
        });
      },
      resetRace() {
        for (const k of Object.keys(dbg.INPUT.keys)) dbg.INPUT.keys[k] = false;
        dbg.start(0);
        dbg.skipCountdown();
        dbg.freeze(true);
        dbg.INPUT.keys = {};
        return dbg.G.player;
      },
      parkAIs() {
        for (const ai of dbg.G.ais) {
          ai.alive = false; ai.finished = false; ai.z = -800; ai.lat = 0; ai.speed = 0; ai.latVel = 0;
          ai.atk = null; ai.attackAnim = null; ai.stunT = 0; ai.hitFlinch = 0;
        }
      },
      prepPlayer(p) {
        p.alive = true; p.crashTimer = 0; p.finished = false; p.invuln = 999;
        p.blocking = false; p.blockT = 0; p.parryLock = 0; p.attackAnim = null; p.attackCooldown = 0;
        p.hitFlinch = 0; p.combo = 0; p.comboTime = 0; p.overdrive = 0; p.overdriveT = 0;
        p.boosting = false; p._wasBoost = false; p.nearBoostT = 0; p.guard = p.guardMax; p.guardRegenDelay = 0;
        p.health = p.maxHealth; p.speed = 0; p.latVel = 0; p.z = 60; p.lat = 0;
        p.itemSlot = null; p.shieldT = 0; p.weaponT = 0; p.weaponCharges = 0; p.ramT = 0; p.empSlowT = 0;
        p.lightningRes = 0; p.lightningResT = 0; p.lightningSlowT = 0;
        p.pickedNodes = new Set(); p._ramCd = new Map();
        return p;
      },
      placeAt(p, z, lat) { p.z = z; p.lat = lat; p.speed = 0; p.latVel = 0; p.lean = 0; p.steerVis = 0; },
      grab(pk, p) {
        if (!p) p = dbg.G.player;
        this.placeAt(p, pk.z, pk.lat);
        dbg.sim(1 / 60);
      },
      findPickup(type, exclude) {
        const pk = dbg.G.pickups.find(x => x.type === type && !x.taken && x !== exclude);
        if (!pk) throw new Error('no untaken pickup available: ' + type);
        return pk;
      },
      cloneHuman(seat, z, lat) {
        const p = dbg.G.player;
        const h = Object.assign({}, p);
        h.isPlayer = false; h.isHuman = true; h.seat = seat; h.name = '测试车手' + seat; h.scarfSlot = seat;
        h.z = z; h.lat = lat; h.latVel = 0; h.speed = 0; h.lean = 0; h.steerVis = 0; h.wheelAngle = 0;
        h.alive = true; h.crashTimer = 0; h.invuln = 0; h.finished = false; h.finishOrder = 0; h.finishTime = 0;
        h.blocking = false; h.blockT = 0; h.parryLock = 0; h.guard = 100; h.guardMax = 100; h.guardRegenDelay = 0;
        h.attackAnim = null; h.attackCooldown = 0; h.hitFlinch = 0; h.combo = 0; h.comboTime = 0; h.maxCombo = 0;
        h.overdrive = 0; h.overdriveT = 0; h.boosting = false; h._wasBoost = false; h.nearBoostT = 0; h.nearCd = [];
        h.itemSlot = null; h.shieldT = 0; h.weaponT = 0; h.weaponCharges = 0; h.ramT = 0; h.empSlowT = 0;
        h.pickedNodes = new Set(); h._ramCd = new Map();
        h.stats = { time: 0, placement: 13, healthLeft: 0, topSpeed: 0, distance: 0, takedowns: 0, hits: 0, blockedHits: 0, maxCombo: 0, parries: 0, nearMisses: 0, crashes: 0, boostTime: 0, overdrives: 0, damageTaken: 0, bossDefeated: false, sectors: 0 };
        h.score = { combat: 0, style: 0, sector: 0, finish: 0, total: 0 };
        h.input = {}; h.connected = true; h.dropped = false; h.atk = null; h.stunT = 0; h.dmgMult = 1;
        return h;
      },
    };
    return true;
  })()`);

  // -------------------------------------------------------------------------
  // 1. Five-map density & multi-lane heterogeneous pickup nodes
  // -------------------------------------------------------------------------
  const density = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G, assert = window.__it.assert;
    const expected = {
      neon:    { traffic: 95,  hazards: 26, minPickups: 60,  maxPickups: 90 },
      yunque:  { traffic: 101, hazards: 42, minPickups: 75,  maxPickups: 100 },
      chixiu:  { traffic: 132, hazards: 26, minPickups: 140, maxPickups: 190 },
      youchao: { traffic: 187, hazards: 44, minPickups: 125, maxPickups: 175 },
      ashen:   { traffic: 132, hazards: 36, minPickups: 90,  maxPickups: 155 },
    };
    const TYPES = ['health', 'nitro', 'shield', 'weapon', 'ram', 'emp', 'lightning'];
    for (const t of TYPES) assert(dbg.WORLD.pickupMeshes && dbg.WORLD.pickupMeshes[t], 'missing pickup mesh: ' + t);
    assert(dbg.WORLD.pickupMeshes.lightning.count > 0, 'WORLD.pickupMeshes.lightning missing or empty: ' + (dbg.WORLD.pickupMeshes.lightning && dbg.WORLD.pickupMeshes.lightning.count));
    const out = {};
    for (const id of Object.keys(expected)) {
      const card = document.querySelector('#map-select .map-card[data-map-id="' + id + '"]');
      assert(card, 'missing map card ' + id);
      card.click();
      assert(document.documentElement.dataset.map === id, 'map did not switch to ' + id + ': ' + document.documentElement.dataset.map);
      assert(G.state === 'title', 'map switch should stay at title: ' + id);
      const exp = expected[id];
      assert(G.traffic.length === exp.traffic, id + ' traffic expected ' + exp.traffic + ', got ' + G.traffic.length);
      assert(G.hazards.length === exp.hazards, id + ' hazards expected ' + exp.hazards + ', got ' + G.hazards.length);
      const pickups = G.pickups.length;
      assert(pickups >= exp.minPickups && pickups <= exp.maxPickups, id + ' pickup count ' + pickups + ' outside [' + exp.minPickups + ',' + exp.maxPickups + ']');

      const nodes = new Map();
      const typeCounts = {};
      for (const t of TYPES) typeCounts[t] = 0;
      const lightningNodes = [];
      for (const pk of G.pickups) {
        assert(pk.nodeId != null, id + ' pickup missing nodeId');
        assert(TYPES.includes(pk.type), id + ' invalid pickup type ' + pk.type);
        typeCounts[pk.type]++;
        if (pk.type === 'lightning') lightningNodes.push(pk.nodeId);
        if (!nodes.has(pk.nodeId)) nodes.set(pk.nodeId, []);
        nodes.get(pk.nodeId).push(pk);
      }
      for (const t of TYPES) assert(typeCounts[t] > 0, id + ' missing type ' + t);
      lightningNodes.sort((a, b) => a - b);
      assert(typeCounts.lightning >= 1, id + ' missing lightning pickup');
      assert(typeCounts.lightning <= Math.max(3, Math.floor(pickups * 0.05)), id + ' lightning frequency still too high: ' + typeCounts.lightning + ' of ' + pickups);
      for (let i = 1; i < lightningNodes.length; i++) {
        assert(lightningNodes[i] - lightningNodes[i - 1] >= 4, id + ' lightning spawned within 3 nodes of previous: ' + lightningNodes[i - 1] + ' -> ' + lightningNodes[i]);
      }
      let minLatGap = 1e9, minNodes = 1e9, maxNodes = 0;
      for (const [nodeId, arr] of nodes) {
        assert(arr.length === 2 || arr.length === 3, id + ' node ' + nodeId + ' has ' + arr.length + ' pickups');
        const typeSet = new Set(arr.map(x => x.type));
        assert(typeSet.size === arr.length, id + ' node ' + nodeId + ' duplicate types: ' + arr.map(x => x.type).join(','));
        let minZ = 1e9, maxZ = -1e9;
        for (const pk of arr) { minZ = Math.min(minZ, pk.z); maxZ = Math.max(maxZ, pk.z); }
        assert(maxZ - minZ <= 4.0, id + ' node ' + nodeId + ' z spread too wide: ' + (maxZ - minZ).toFixed(2));
        for (let i = 0; i < arr.length; i++) {
          for (let j = i + 1; j < arr.length; j++) {
            const gap = Math.abs(arr[i].lat - arr[j].lat);
            minLatGap = Math.min(minLatGap, gap);
            assert(gap > 2.0, id + ' node ' + nodeId + ' lanes not separated: ' + arr[i].lat + ' vs ' + arr[j].lat);
          }
        }
        minNodes = Math.min(minNodes, arr.length);
        maxNodes = Math.max(maxNodes, arr.length);
      }
      assert(minNodes === 2 && maxNodes === 3, id + ' node size range ' + minNodes + '..' + maxNodes);
      assert(nodes.size >= 20, id + ' too few pickup nodes: ' + nodes.size);

      let overlap = 0;
      for (const h of G.hazards) {
        for (const pk of G.pickups) {
          if (Math.abs(h.z - pk.z) < 26 && Math.abs(h.lat - pk.lat) < 4.2) overlap++;
        }
      }
      assert(overlap === 0, id + ' hazards overlap pickups inside hazardPickupGap: ' + overlap);
      out[id] = {
        traffic: G.traffic.length, hazards: G.hazards.length, pickups, nodes: nodes.size,
        nodeSizeRange: [minNodes, maxNodes], minLatGap: +minLatGap.toFixed(2), types: typeCounts, lightningNodes, overlap,
      };
    }
    return out;
  })()`);
  console.log('density:', JSON.stringify(density));

  // -------------------------------------------------------------------------
  // 2. Long-track traffic wake-up (chixiu, 12 km)
  // -------------------------------------------------------------------------
  const wake = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G, assert = window.__it.assert;
    const card = document.querySelector('#map-select .map-card[data-map-id="chixiu"]');
    card.click();
    assert(document.documentElement.dataset.map === 'chixiu', 'switch to chixiu');
    dbg.start(0);
    dbg.skipCountdown();
    dbg.freeze(true);
    const p = G.player;
    p.invuln = 999; p.alive = true; p.crashTimer = 0;
    for (const c of G.traffic) assert(c.awake === false, 'traffic must start asleep: z=' + c.curZ);
    const lead0 = p.z;
    const near = G.traffic.filter(c => c.curZ <= lead0 + 480);
    const far = G.traffic.filter(c => c.curZ > lead0 + 560);
    assert(near.length >= 2, 'expected several near cars within 480m, got ' + near.length);
    assert(far.length >= 10, 'expected many far cars, got ' + far.length);
    const nearInit = near.map(c => c.curZ);
    const farInit = far.map(c => c.curZ);
    dbg.sim(1.0);
    assert(G.player.z < lead0 + 80, 'player drifted unexpectedly: ' + (G.player.z - lead0).toFixed(1));
    for (let i = 0; i < near.length; i++) {
      assert(near[i].awake === true, 'near car did not wake: ' + near[i].curZ);
      assert(near[i].curZ > nearInit[i] + 1.0, 'near car did not move: ' + nearInit[i] + ' -> ' + near[i].curZ);
    }
    for (let i = 0; i < far.length; i++) {
      assert(far[i].awake === false, 'far car woke prematurely: ' + far[i].curZ);
      assert(Math.abs(far[i].curZ - farInit[i]) < 1e-6, 'far sleeping car drifted: ' + farInit[i] + ' -> ' + far[i].curZ);
    }
    const nearSampleDelta = near[0].curZ - nearInit[0];
    const farSleepDelta = far[0].curZ - farInit[0];
    // Approaching a sleeping far car wakes it and it starts moving.
    const target = far[0];
    const targetBefore = target.curZ;
    assert(target.awake === false, 'target should still be asleep before approach');
    G.player.z = targetBefore - 300; G.player.lat = 0; G.player.speed = 0; G.player.latVel = 0;
    G.player.invuln = 999; G.player.alive = true; G.player.crashTimer = 0; G.player.finished = false;
    dbg.sim(1 / 60);
    assert(target.awake === true, 'approaching sleeping car should wake it');
    assert(Math.abs(target.curZ - targetBefore) < 2.0, 'car should not teleport on wake: ' + (target.curZ - targetBefore));
    dbg.sim(0.5);
    assert(target.curZ > targetBefore + 0.5, 'awake car did not move after wake: ' + (target.curZ - targetBefore).toFixed(2));
    return {
      map: 'chixiu', traffic: G.traffic.length, nearCount: near.length, farCount: far.length,
      nearSampleDelta: +nearSampleDelta.toFixed(2),
      farSleepDelta: +farSleepDelta.toFixed(4),
      approachWakeMove: +(target.curZ - targetBefore).toFixed(2),
    };
  })()`);
  console.log('wake:', JSON.stringify(wake));

  // -------------------------------------------------------------------------
  // 3. Anti-snake-sweep & multi-human non-monopoly
  // -------------------------------------------------------------------------
  const sweep = await page.eval(`(() => {
    const H = window.__it, dbg = H.dbg, G = dbg.G, assert = H.assert;
    H.resetRace();
    H.parkAIs();
    G.traffic = []; G.hazards = [];
    const nodes = new Map();
    for (const pk of G.pickups) {
      if (!nodes.has(pk.nodeId)) nodes.set(pk.nodeId, []);
      nodes.get(pk.nodeId).push(pk);
    }
    let nodeId = null, items = null;
    for (const [id, arr] of nodes) {
      if (arr.length === 3) { nodeId = id; items = arr.slice().sort((a, b) => a.lat - b.lat); break; }
    }
    assert(items && items.length === 3, 'need a 3-item pickup node');
    const [pk1, pk2, pk3] = items;
    const p = H.prepPlayer(G.player);

    H.grab(pk1, p);
    assert(pk1.taken === true, 'item #1 should be taken');
    assert(p.pickedNodes.has(nodeId), 'player pickedNodes should contain nodeId ' + nodeId);

    H.placeAt(p, pk2.z, pk2.lat);
    dbg.sim(1 / 60);
    assert(pk2.taken === false, 'same player must NOT sweep item #2 of node ' + nodeId);
    assert(pk3.taken === false, 'item #3 should remain untaken');
    const pk2TakenAfterLeader = pk2.taken;

    // Second human racer (simulated seat 1) is not locked out by the leader.
    const h2 = H.cloneHuman(1, pk2.z, pk2.lat);
    h2.invuln = 999;
    G.humans.push(h2);
    H.placeAt(p, pk1.z, pk1.lat);
    dbg.sim(1 / 60);
    assert(pk2.taken === true, 'second human should claim item #2 of node ' + nodeId);
    assert(h2.pickedNodes.has(nodeId), 'second human pickedNodes should contain nodeId ' + nodeId);
    assert(pk3.taken === false, 'item #3 should still remain untaken');
    G.humans = [G.player];
    return { nodeId, items: items.map(x => ({ type: x.type, lat: +x.lat.toFixed(2) })), pk1Taken: pk1.taken, pk2TakenAfterLeader, pk2TakenByRival: pk2.taken, pk3Taken: pk3.taken, leaderNodes: p.pickedNodes.size, rivalNodes: h2.pickedNodes.size };
  })()`);
  console.log('sweep:', JSON.stringify(sweep));

  // -------------------------------------------------------------------------
  // 4. All 4 new items + F active slot + HUD
  // -------------------------------------------------------------------------
  const items = await page.eval(`(async () => {
    const H = window.__it, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};

    // ---- shield ----
    H.resetRace();
    const realHazard = G.hazards[0], realCar = G.traffic[0];
    assert(realHazard && realCar, 'fresh race should have hazard and traffic');
    H.parkAIs();
    G.traffic = []; G.hazards = [];
    let p = H.prepPlayer(G.player);
    let pk = H.findPickup('shield');
    H.grab(pk, p);
    assert(p.shieldT > 0, 'shield pickup should set shieldT: ' + p.shieldT);
    const shieldPickupT = p.shieldT;
    await H.frames(2);
    assert(document.querySelector('#hud-buffs .buff-pill.shield'), 'HUD shield buff pill missing: ' + document.getElementById('hud-buffs')?.innerHTML);

    G.hazards = [realHazard];
    realHazard.broken = false;
    p.invuln = 0; p.alive = true; p.crashTimer = 0; p.speed = 0; p.latVel = 0;
    p.z = realHazard.z; p.lat = realHazard.lat;
    const hpBeforeHazard = p.health;
    dbg.sim(1 / 60);
    assert(realHazard.broken === true, 'shield should break hazard');
    assert(p.shieldT === 0, 'shield consumed by hazard: ' + p.shieldT);
    assert(p.alive === true && p.crashTimer === 0, 'shield collision must not crash player');
    assert(p.invuln > 0, 'shield break should grant brief invuln: ' + p.invuln);
    assert(p.health === hpBeforeHazard, 'shield should absorb hazard without HP loss');
    const hazardShield = { shieldPickupT: +shieldPickupT.toFixed(2), hazardBroken: realHazard.broken, shieldAfter: p.shieldT, alive: p.alive, invuln: +p.invuln.toFixed(2) };

    // traffic collision with a freshly picked shield
    G.hazards = [];
    p.pickedNodes = new Set();
    p.invuln = 999; p.alive = true; p.crashTimer = 0; p.speed = 0; p.latVel = 0;
    const pkShield2 = H.findPickup('shield', pk);
    H.grab(pkShield2, p);
    assert(p.shieldT > 0, 'second shield pickup should set shieldT');
    G.traffic = [realCar];
    realCar.knockedT = 0; realCar.wobble = 0; realCar.awake = true; realCar.lat = 0;
    realCar.curZ = p.z; realCar.prevZ = realCar.curZ;
    p.invuln = 0; p.alive = true; p.crashTimer = 0; p.speed = 0; p.latVel = 0;
    p.z = realCar.curZ; p.lat = realCar.lat;
    const hpBeforeCar = p.health;
    dbg.sim(1 / 60);
    assert(p.shieldT === 0, 'shield consumed by traffic: ' + p.shieldT);
    assert(p.alive === true && p.crashTimer === 0, 'shield traffic collision must not crash player');
    assert(p.invuln > 0, 'shield traffic break grants invuln: ' + p.invuln);
    assert(realCar.knockedT > 0, 'shield should knock traffic: ' + realCar.knockedT);
    assert(p.health === hpBeforeCar, 'shield should absorb traffic without HP loss');
    out.shield = Object.assign(hazardShield, { carKnockedT: +realCar.knockedT.toFixed(2), carAlive: p.alive });
    G.traffic = [];

    // ---- weapon ----
    assert(dbg.WORLD.batMesh && dbg.WORLD.batMesh.count > 0, 'WORLD.batMesh missing or empty: ' + (dbg.WORLD.batMesh && dbg.WORLD.batMesh.count));
    assert(dbg.WORLD.pickupMeshes && dbg.WORLD.pickupMeshes.weapon && dbg.WORLD.pickupMeshes.weapon.count > 0, 'WORLD.pickupMeshes.weapon missing or empty: ' + (dbg.WORLD.pickupMeshes && dbg.WORLD.pickupMeshes.weapon && dbg.WORLD.pickupMeshes.weapon.count));
    H.resetRace();
    H.parkAIs();
    G.traffic = []; G.hazards = [];
    p = H.prepPlayer(G.player);
    pk = H.findPickup('weapon');
    H.grab(pk, p);
    assert(p.weaponCharges === 3, 'weapon pickup charges expected 3, got ' + p.weaponCharges);
    assert(p.weaponT === 0, 'weapon pickup must not set a timer: weaponT=' + p.weaponT);
    await H.frames(2);
    const weaponBuff = document.querySelector('#hud-buffs .buff-pill.weapon');
    const weaponBuffText = weaponBuff ? weaponBuff.textContent.trim() : '';
    assert(weaponBuff && weaponBuffText === '球棒 ×3', 'HUD weapon buff pill missing 球棒 ×3: ' + JSON.stringify(weaponBuffText) + ' html=' + document.getElementById('hud-buffs')?.innerHTML);
    assert(!/\ds|秒/.test(weaponBuffText), 'HUD weapon pill must not include a countdown: ' + JSON.stringify(weaponBuffText));

    // no time decay: simulate >15s without attacking
    p.invuln = 999; p.alive = true; p.crashTimer = 0; p.speed = 0; p.latVel = 0; p.attackAnim = null; p.attackCooldown = 0;
    dbg.sim(16);
    assert(G.state === 'race', 'race should still be running after 16s sim: ' + G.state);
    assert(p.weaponCharges === 3, 'weapon charges must not decay with time: ' + p.weaponCharges);
    assert(p.weaponT === 0, 'weaponT must stay 0 over time: ' + p.weaponT);
    await H.frames(2);
    const buffAfter16 = document.querySelector('#hud-buffs .buff-pill.weapon');
    assert(buffAfter16 && buffAfter16.textContent.trim() === '球棒 ×3', 'HUD weapon pill after 16s: ' + (buffAfter16 && buffAfter16.textContent));

    // left & right attacks both use kind 'bat'; air whiffs do not consume charges
    H.parkAIs();
    p.attackAnim = null; p.attackCooldown = 0; p.blocking = false; p.overdrive = 0; p.overdriveT = 0; p.speed = 0; p.latVel = 0;
    dbg.attack(-1);
    assert(p.attackAnim && p.attackAnim.kind === 'bat', 'left attack (Q) should set kind bat: ' + (p.attackAnim && p.attackAnim.kind));
    assert(p.attackAnim.side === -1, 'left attack side should be -1: ' + p.attackAnim.side);
    dbg.sim(0.6);
    assert(!p.attackAnim, 'left air swing should finish');
    assert(p.weaponCharges === 3, 'left air whiff must not consume charge: ' + p.weaponCharges);
    p.weaponCharges = 3; p.weaponT = 0;
    p.attackCooldown = 0; p.blocking = false; p.speed = 0; p.latVel = 0;
    dbg.attack(1);
    assert(p.attackAnim && p.attackAnim.kind === 'bat', 'right attack (E) should set kind bat: ' + (p.attackAnim && p.attackAnim.kind));
    assert(p.attackAnim.side === 1, 'right attack side should be 1: ' + p.attackAnim.side);
    dbg.sim(0.6);
    assert(!p.attackAnim, 'right air swing should finish');
    assert(p.weaponCharges === 3, 'right air whiff must not consume charge: ' + p.weaponCharges);

    // blocked hit must not consume a charge either
    {
      const aiB = G.ais[0];
      aiB.alive = true; aiB.finished = false; aiB.health = aiB.healthMax; aiB.stunT = 0; aiB.atk = null; aiB.attackAnim = null;
      aiB.blockChance = 1; aiB.blockingBlockLock = false; aiB.hitFlinch = 0; aiB.latVel = 0; aiB.speed = 0;
      aiB.z = p.z + 1.5; aiB.lat = p.lat + 1.0; aiB.cruiseLat = aiB.lat;
      p.attackAnim = null; p.attackCooldown = 0; p.blocking = false; p.overdrive = 0; p.overdriveT = 0; p.speed = 0; p.latVel = 0;
      p.alive = true; p.crashTimer = 0; p.invuln = 999; p.weaponCharges = 3; p.weaponT = 0;
      const hpB = aiB.health;
      const rnd = Math.random; Math.random = () => 0;
      try { dbg.attack(1); dbg.sim(0.2); } finally { Math.random = rnd; aiB.blockChance = 0; aiB.blockingBlockLock = false; }
      assert(aiB.health === hpB, 'blocked AI hit should deal 0 damage, got ' + (hpB - aiB.health));
      assert(p.weaponCharges === 3, 'blocked bat hit must not consume charge: ' + p.weaponCharges);
      assert(p.weaponT === 0, 'weaponT must stay 0 after blocked hit: ' + p.weaponT);
    }

    // landed hit: ~27.9 damage, charge 3 -> 2
    const ai = G.ais[0];
    ai.alive = true; ai.finished = false; ai.health = ai.healthMax; ai.stunT = 0; ai.atk = null;
    ai.attackAnim = null; ai.blockChance = 0; ai.hitFlinch = 0; ai.latVel = 0; ai.speed = 0;
    ai.z = p.z + 1.5; ai.lat = p.lat + 1.0; ai.cruiseLat = ai.lat;
    p.invuln = 999; p.alive = true; p.crashTimer = 0; p.overdrive = 0; p.overdriveT = 0;
    p.attackAnim = null; p.attackCooldown = 0; p.blocking = false; p.speed = 0; p.latVel = 0;
    p.weaponCharges = 3; p.weaponT = 0;
    const aiHpBefore = ai.health;
    dbg.attack(1);
    dbg.sim(0.2);
    const aiDamage = aiHpBefore - ai.health;
    assert(aiDamage > 15.5, 'weapon attack damage should be boosted over 15.5: ' + aiDamage.toFixed(2));
    assert(Math.abs(aiDamage - 27.9) < 0.5, 'weapon bat damage expected ~27.9, got ' + aiDamage.toFixed(2));
    assert(p.weaponCharges === 2, 'bat hit should decrement charges 3 -> 2, got ' + p.weaponCharges);
    assert(p.weaponT === 0, 'weaponT must remain 0 after hit: ' + p.weaponT);
    await H.frames(2);
    const buffAfterHit = document.querySelector('#hud-buffs .buff-pill.weapon');
    assert(buffAfterHit && buffAfterHit.textContent.trim() === '球棒 ×2', 'HUD weapon pill should show ×2 after hit: ' + (buffAfterHit && buffAfterHit.textContent));

    // remaining two hits deplete charges to 0; HUD pill hides
    for (const side of [1, 1]) {
      ai.alive = true; ai.finished = false; ai.health = 500; ai.stunT = 0; ai.atk = null; ai.attackAnim = null;
      ai.blockChance = 0; ai.hitFlinch = 0; ai.latVel = 0; ai.speed = 0; ai.cruiseLat = p.lat + 1.0;
      ai.z = p.z + 1.5; ai.lat = p.lat + 1.0;
      p.attackAnim = null; p.attackCooldown = 0; p.blocking = false; p.speed = 0; p.latVel = 0; p.alive = true; p.crashTimer = 0;
      dbg.attack(side);
      dbg.sim(0.55);
    }
    assert(p.weaponCharges === 0, 'all 3 charges should be consumed: ' + p.weaponCharges);
    await H.frames(2);
    assert(!document.querySelector('#hud-buffs .buff-pill.weapon'), 'HUD weapon pill should hide at 0 charges: ' + document.getElementById('hud-buffs')?.innerHTML);

    // crash/respawn keeps bat charges; a new race resets them
    p.weaponCharges = 2; p.weaponT = 0;
    p.alive = false; p.crashTimer = 1.9; p.speed = 0; p.latVel = 0; p.invuln = 0; p.attackAnim = null; p.finished = false;
    dbg.sim(2.2);
    assert(p.alive === true && p.crashTimer === 0, 'player should respawn after crashTimer: alive=' + p.alive + ' crashTimer=' + p.crashTimer);
    assert(p.weaponCharges === 2, 'weapon charges must survive crash/respawn: ' + p.weaponCharges);
    assert(p.weaponT === 0, 'weaponT must stay 0 after respawn: ' + p.weaponT);
    H.resetRace();
    assert(G.player.weaponCharges === 0 && G.player.weaponT === 0, 'new race must reset weaponCharges/weaponT: ' + G.player.weaponCharges + '/' + G.player.weaponT);

    out.weapon = {
      batMeshVerts: dbg.WORLD.batMesh.count, pickupMeshVerts: dbg.WORLD.pickupMeshes.weapon.count,
      chargesOnPickup: 3, weaponT: p.weaponT, hudOnPickup: '球棒 ×3', chargesAfter16s: 3,
      leftKind: 'bat', rightKind: 'bat', chargesAfterWhiffs: 3, blockedKeepsCharges: true,
      chargesAfterHit: 2, damage: +aiDamage.toFixed(2), chargesEnd: p.weaponCharges,
      hudAfterHit: '球棒 ×2', hudHiddenAtZero: true,
      survivesCrash: true, resetOnNewRace: true,
    };

    // ---- ram ----
    H.resetRace();
    const ramHazard = G.hazards[0], ramCar = G.traffic[0];
    assert(ramHazard && ramCar, 'fresh race should have hazard and traffic for ram');
    H.parkAIs();
    G.traffic = []; G.hazards = [];
    p = H.prepPlayer(G.player);
    pk = H.findPickup('ram');
    H.grab(pk, p);
    assert(p.itemSlot === 'ram', 'ram pickup should fill itemSlot: ' + p.itemSlot);
    await H.frames(2);
    const ramBtn = document.getElementById('hud-item-btn');
    assert(ramBtn && ramBtn.classList.contains('ready') && ramBtn.classList.contains('ram'), 'HUD item button should show ready ram: ' + (ramBtn && ramBtn.className));
    assert((document.getElementById('item-slot-name')?.textContent || '').includes('重装冲撞'), 'HUD ram label: ' + document.getElementById('item-slot-name')?.textContent);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', bubbles: true }));
    assert(p.itemSlot === null, 'KeyF must clear itemSlot');
    assert(p.ramT > 0, 'KeyF must activate ramT: ' + p.ramT);
    const ramTAfterUse = p.ramT;
    await H.frames(2);
    assert(document.querySelector('#hud-buffs .buff-pill.ram'), 'HUD ram buff pill missing: ' + document.getElementById('hud-buffs')?.innerHTML);
    assert(document.getElementById('hud-item-btn').classList.contains('empty'), 'HUD item button should return to empty after F: ' + document.getElementById('hud-item-btn').className);
    p.shieldT = 12.0; // prove ram does not consume an active shield
    G.hazards = [ramHazard]; ramHazard.broken = false; G.traffic = [];
    p.invuln = 0; p.alive = true; p.crashTimer = 0; p.speed = 0; p.latVel = 0;
    p.z = ramHazard.z; p.lat = ramHazard.lat;
    dbg.sim(1 / 60);
    assert(ramHazard.broken === true, 'ram should smash hazard');
    assert(p.alive === true && p.crashTimer === 0, 'ram hazard collision must not crash');
    assert(p.shieldT > 0, 'ram hazard smash must not consume shieldT: ' + p.shieldT);
    const shieldAfterHazardRam = p.shieldT;

    G.hazards = [];
    G.traffic = [ramCar];
    ramCar.knockedT = 0; ramCar.wobble = 0; ramCar.awake = true; ramCar.lat = 0;
    ramCar.curZ = p.z; ramCar.prevZ = ramCar.curZ;
    p.invuln = 0; p.alive = true; p.crashTimer = 0; p.speed = 0; p.latVel = 0;
    p.z = ramCar.curZ; p.lat = ramCar.lat;
    const hpBeforeRamCar = p.health;
    dbg.sim(1 / 60);
    assert(ramCar.knockedT > 0, 'ram should knock traffic: ' + ramCar.knockedT);
    assert(p.alive === true && p.crashTimer === 0, 'ram traffic collision must not crash');
    assert(p.shieldT > 0, 'ram traffic smash must not consume shieldT: ' + p.shieldT);
    assert(p.health === hpBeforeRamCar, 'ram traffic smash must not damage player');
    assert(p.ramT > 0, 'ramT should still be active: ' + p.ramT);
    out.ram = {
      itemSlotCleared: p.itemSlot === null, ramTAfterUse: +ramTAfterUse.toFixed(2), ramTEnd: +p.ramT.toFixed(2),
      hazardBroken: ramHazard.broken, carKnockedT: +ramCar.knockedT.toFixed(2),
      shieldAfterHazard: +shieldAfterHazardRam.toFixed(2), shieldEnd: +p.shieldT.toFixed(2), alive: p.alive,
    };
    G.traffic = [];

    // ---- emp ----
    H.resetRace();
    H.parkAIs();
    G.traffic = []; G.hazards = [];
    p = H.prepPlayer(G.player);
    p.itemSlot = 'ram';
    pk = H.findPickup('emp');
    H.grab(pk, p);
    assert(p.itemSlot === 'emp', 'emp should overwrite ram itemSlot: ' + p.itemSlot);
    assert(p.ramT === 0, 'emp pickup should not activate ramT');
    await H.frames(2);
    const empBtn = document.getElementById('hud-item-btn');
    assert(empBtn && empBtn.classList.contains('ready') && empBtn.classList.contains('emp'), 'HUD item button should show ready emp: ' + (empBtn && empBtn.className));
    assert((document.getElementById('item-slot-name')?.textContent || '').includes('电磁脉冲'), 'HUD emp label: ' + document.getElementById('item-slot-name')?.textContent);

    const aiNear = G.ais[0], aiFar = G.ais[1];
    aiNear.alive = true; aiNear.finished = false; aiNear.health = aiNear.healthMax; aiNear.stunT = 0; aiNear.speed = 30;
    aiNear.atk = null; aiNear.attackAnim = null; aiNear.hitFlinch = 0; aiNear.latVel = 0; aiNear.z = p.z + 4; aiNear.lat = p.lat + 1; aiNear.cruiseLat = aiNear.lat;
    aiFar.alive = true; aiFar.finished = false; aiFar.health = aiFar.healthMax; aiFar.stunT = 0; aiFar.speed = 30;
    aiFar.atk = null; aiFar.attackAnim = null; aiFar.hitFlinch = 0; aiFar.latVel = 0; aiFar.z = p.z + 40; aiFar.lat = p.lat; aiFar.cruiseLat = aiFar.lat;
    const h2 = H.cloneHuman(1, p.z + 3, p.lat + 2);
    h2.invuln = 0; h2.shieldT = 0; h2.empSlowT = 0; h2.speed = 30; h2.guard = 100; h2.blocking = false;
    const h3 = H.cloneHuman(2, p.z + 5, p.lat - 2);
    h3.invuln = 0; h3.shieldT = 15; h3.empSlowT = 0; h3.speed = 30; h3.guard = 100; h3.health = 80;
    G.humans = [p, h2, h3];
    const aiNearHpBefore = aiNear.health, aiFarHpBefore = aiFar.health;
    const h2HpBefore = h2.health, h3HpBefore = h3.health;
    empBtn.click();
    assert(p.itemSlot === null, 'clicking HUD item button clears itemSlot');
    assert(aiNear.stunT > 0, 'nearby AI should be stunned: ' + aiNear.stunT);
    assert(aiNear.speed < 30, 'nearby AI should be slowed: ' + aiNear.speed);
    assert(aiNear.health === aiNearHpBefore - 14, 'nearby AI damage expected 14, got ' + (aiNearHpBefore - aiNear.health));
    assert(aiFar.stunT === 0 && aiFar.health === aiFarHpBefore && aiFar.speed === 30, 'far AI must be unaffected');
    assert(h2.empSlowT > 0, 'unshielded rival human should be slowed: ' + h2.empSlowT);
    assert(h2.speed < 30, 'unshielded rival speed should drop: ' + h2.speed);
    assert(h2.health === h2HpBefore, 'unshielded rival should not lose HP from EMP');
    assert(h3.shieldT === 0, 'shielded rival shield should break: ' + h3.shieldT);
    assert(h3.empSlowT === 0, 'shielded rival should not be slowed: ' + h3.empSlowT);
    assert(h3.health === h3HpBefore, 'shielded rival health untouched');
    out.emp = {
      slotAfterPickup: 'emp', slotAfterClick: p.itemSlot === null,
      aiStun: +aiNear.stunT.toFixed(2), aiSpeed: +aiNear.speed.toFixed(2), aiDamage: aiNearHpBefore - aiNear.health,
      farAiStun: aiFar.stunT, farAiHp: aiFarHpBefore - aiFar.health,
      rivalSlowT: +h2.empSlowT.toFixed(2), rivalSpeed: +h2.speed.toFixed(2),
      shieldedShieldT: h3.shieldT, shieldedSlowT: h3.empSlowT, shieldedHp: h3HpBefore - h3.health,
    };
    G.humans = [G.player];
    G.hazards = [];
    G.traffic = [];

    // ---- lightning (Purple Lightning): instant trigger, preserves [F] slot, strikes leader or taunts as #1 ----
    H.resetRace();
    H.parkAIs();
    G.traffic = []; G.hazards = [];
    p = H.prepPlayer(G.player);
    p.itemSlot = 'ram';
    const leaderAI = G.ais.find(a => a.tier >= 3 && !a.boss) || G.ais.find(a => a.tier >= 2);
    assert(leaderAI, 'need a tier>=2 AI for lightning strike test');
    const pkLightning = H.findPickup('lightning');
    leaderAI.alive = true; leaderAI.finished = false; leaderAI.crashTimer = 0; leaderAI.invuln = 0;
    leaderAI.stunT = 0; leaderAI.atk = null; leaderAI.attackAnim = null; leaderAI.cooldown = 1e6; leaderAI.nitroCd = 1e6; leaderAI.envCd = 1e6;
    leaderAI.health = leaderAI.healthMax; leaderAI.lightningRes = 0; leaderAI.lightningResT = 0; leaderAI.lightningSlowT = 0;
    leaderAI.z = pkLightning.z + 40; leaderAI.lat = 0; leaderAI.speed = 40; leaderAI.latVel = 0;
    const hpBeforeLightning = leaderAI.health;
    H.grab(pkLightning, p);
    const expectedLightningDmg = Math.max(8, Math.round(Math.min(48, leaderAI.healthMax / 3) * 1));
    assert(pkLightning.taken === true, 'lightning pickup should be taken immediately');
    assert(leaderAI.health === hpBeforeLightning - expectedLightningDmg, 'lightning strike damage expected ' + expectedLightningDmg + ', got ' + (hpBeforeLightning - leaderAI.health));
    assert(leaderAI.lightningSlowT > 0, 'lightning strike should apply heavy slow: ' + leaderAI.lightningSlowT);
    assert(leaderAI.nitroT === 0, 'lightning strike should not leave AI nitro active');
    assert(p.itemSlot === 'ram', 'lightning pickup must not overwrite [F] itemSlot: ' + p.itemSlot);
    const lightningStrikeInfo = { dmg: hpBeforeLightning - leaderAI.health, slowT: +leaderAI.lightningSlowT.toFixed(2), itemSlot: p.itemSlot };

    // Current #1 picks up lightning -> zero self-damage, taunt banner + feed, slot preserved.
    leaderAI.alive = false; leaderAI.z = -800;
    p.itemSlot = 'emp';
    p.nextSectorIdx = 999; // isolate banner/feed assertions from sector-crossing banners
    p.health = p.maxHealth; p.lightningSlowT = 0; p.lightningRes = 0; p.lightningResT = 0;
    const hpBeforeTaunt = p.health;
    const pkLightning2 = H.findPickup('lightning', pkLightning);
    // Settle the camera on the pickup so the world pop projects on-screen.
    p.z = pkLightning2.z; p.lat = pkLightning2.lat; p.speed = 0; G.camLat = pkLightning2.lat * 0.84;
    document.getElementById('world-ui').innerHTML = '';
    await H.frames(2);
    H.grab(pkLightning2, p);
    assert(pkLightning2.taken === true, 'second lightning pickup should be taken');
    assert(p.health === hpBeforeTaunt, 'leader lightning pickup must deal zero self-damage: ' + hpBeforeTaunt + ' -> ' + p.health);
    assert(p.lightningSlowT === 0, 'leader lightning pickup must not slow picker: ' + p.lightningSlowT);
    assert(p.itemSlot === 'emp', 'lightning pickup must not overwrite [F] itemSlot: ' + p.itemSlot);
    await H.frames(2);
    const lightBanner = document.getElementById('banner');
    assert(lightBanner && lightBanner.classList.contains('lightning') && lightBanner.classList.contains('show'), 'leader lightning taunt banner missing .lightning.show: ' + (lightBanner && lightBanner.className));
    const lightTitle = document.getElementById('banner-title').textContent;
    assert(lightTitle.startsWith('房主：'), 'lightning taunt banner title format wrong: ' + lightTitle);
    const lightLine = lightTitle.slice('房主：'.length);
    assert(lightLine.length > 0 && !/紫雷|雷电|天雷/.test(lightLine), 'lightning taunt line should be smug/aloof without 紫雷: ' + lightLine);
    assert(document.getElementById('banner-sub').textContent === '', 'lightning taunt banner subtitle should be empty: ' + document.getElementById('banner-sub').textContent);
    assert(document.getElementById('banner-idx').textContent.includes('榜首嘲讽'), 'lightning taunt banner idx wrong: ' + document.getElementById('banner-idx').textContent);
    const lightFeed = document.getElementById('feed').textContent;
    assert(lightFeed.includes('⚡ 房主：' + lightLine), 'lightning taunt feed missing: ' + lightFeed);
    const lightPop = document.querySelector('#world-ui .pop.lightning');
    assert(lightPop && lightPop.textContent === lightLine, 'lightning taunt worldPop expected ' + lightLine + ', got: ' + (lightPop && lightPop.textContent));
    out.lightning = {
      strike: lightningStrikeInfo,
      taunt: {
        selfDamage: hpBeforeTaunt - p.health, slowT: p.lightningSlowT, itemSlot: p.itemSlot,
        bannerClass: lightBanner.className, bannerTitle: lightTitle, bannerSub: '',
        feedHasTaunt: lightFeed.includes('⚡ 房主：' + lightLine), worldPop: lightPop.textContent,
      },
    };
    return out;
  })()`);
  console.log('items:', JSON.stringify(items));

  const errors = page.errors();
  if (errors.length) throw new Error('page errors:\n' + errors.join('\n'));
  console.log(JSON.stringify({ ok: true, density, wake, sweep, items, errors: 0 }, null, 2));
  console.log('ITEMS DENSITY TEST OK');
} catch (e) {
  console.error('ITEMS DENSITY TEST FAILED', e);
  try { if (page) console.error('page errors', page.errors()); } catch {}
  process.exitCode = 1;
} finally {
  try { page?.ws.close(); } catch {}
  proc.kill();
  await sleep(300);
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
}
