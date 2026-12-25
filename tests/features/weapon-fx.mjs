// Regression test for weapon FX carry (problem 1: every weapon FX emitter
// inherits the rider's forward speed) and equipped-weapon appearance/FX
// surviving pickup (problem 2). Headless Chrome + CDP, zero npm dependencies.
// Run: node tests/features/weapon-fx.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const port = Number(process.env.RR_WEAPON_FX_PORT || 9483);
const outDir = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', 'artifacts', 'verification');
fs.mkdirSync(outDir, { recursive: true });
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-wfx-'));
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
  errors() { return this.ex.map(e => e.exception?.description || e.text).concat(this.console); }
}

async function waitFor(fn, ms, label) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(80);
  }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}

const state = { generatedAt: new Date().toISOString(), problem1: {}, problem2: {}, errors: [] };
let page;
let failed = false;
try {
  await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok, 10000, 'chrome');
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = list.find(t => t.type === 'page');
  page = new CDP(new WebSocket(target.webSocketDebuggerUrl));
  await new Promise((res, rej) => { page.ws.addEventListener('open', res, { once: true }); page.ws.addEventListener('error', rej, { once: true }); });
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 15000, 'boot');

  await page.eval(`(() => {
    const dbg = window.__game;
    dbg.freeze(true);
    const weapons = Object.keys(dbg.COSMETICS || {}).filter(id => dbg.COSMETICS[id].slot === 'weapon' && id !== 'wpn_none');
    const H = window.__ev = {
      dbg, weapons,
      frames(n = 2) {
        return new Promise(res => { let c = 0; const tick = () => { if (++c >= n) res(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
      },
      clearInput() { for (const k of Object.keys(dbg.INPUT.keys || {})) dbg.INPUT.keys[k] = false; if (dbg.INPUT.keys) dbg.INPUT.keys = {}; },
      resetRace(weaponId) {
        dbg.freeze(true);
        H.clearInput();
        dbg.INPUT.keys = {};
        dbg.resetAch();
        if (weaponId && weaponId !== 'wpn_none') {
          const item = dbg.COSMETICS[weaponId];
          dbg.unlockAch(item.achId, { diff: 'hell', silent: true });
          if (!dbg.equipCosmetic('weapon', weaponId)) throw new Error('equip failed: ' + weaponId);
        } else {
          dbg.equipCosmetic('weapon', 'wpn_none');
        }
        dbg.start(0);
        dbg.skipCountdown();
        dbg.freeze(true);
        dbg.INPUT.keys = {};
        return dbg.G.player;
      },
      prep(p) {
        p.alive = true; p.crashTimer = 0; p.finished = false; p.invuln = 999;
        p.blocking = false; p.blockT = 0; p.parryLock = 0; p.attackAnim = null; p.attackCooldown = 0;
        p.hitFlinch = 0; p.combo = 0; p.comboTime = 0; p.overdrive = 0; p.overdriveT = 0;
        p.boosting = false; p._wasBoost = false; p.nearBoostT = 0; p.guard = p.guardMax; p.guardRegenDelay = 0;
        p.health = p.maxHealth; p.speed = 0; p.latVel = 0;
        p.itemSlot = null; p.shieldT = 0; p.weaponT = 0; p.weaponCharges = 0; p.ramT = 0; p.empSlowT = 0;
        p.pickedNodes = new Set(); p._ramCd = new Map();
        return p;
      },
      parkAIs() {
        for (const ai of dbg.G.ais) {
          ai.alive = false; ai.finished = false; ai.z = -800; ai.lat = 0; ai.speed = 0; ai.latVel = 0;
          ai.atk = null; ai.attackAnim = null; ai.stunT = 0; ai.hitFlinch = 0;
        }
      },
      // keep a wide stretch free of traffic/hazards so real-time high-speed runs never crash
      clearCorridor(z0, z1) {
        for (const c of dbg.G.traffic) {
          if (c.curZ > z0 - 60 && c.curZ < z1 + 120) { c.curZ -= 6000; c.prevZ = c.curZ; if ('z' in c) c.z = c.curZ; }
        }
        for (const h of dbg.G.hazards) { if (h.z > z0 - 40 && h.z < z1 + 140) h.broken = true; }
      },
      placeAt(p, z, lat) { p.z = z; p.lat = lat; p.speed = 0; p.latVel = 0; p.lean = 0; p.steerVis = 0; },
      findPickup(type, exclude) {
        const pk = dbg.G.pickups.find(x => x.type === type && !x.taken && x !== exclude);
        if (!pk) throw new Error('no untaken pickup: ' + type);
        return pk;
      },
      grab(pk, p) { p = p || dbg.G.player; H.placeAt(p, pk.z, pk.lat); dbg.sim(1 / 60); },
      equip(wid) {
        dbg.resetAch();
        if (wid && wid !== 'wpn_none') {
          const item = dbg.COSMETICS[wid];
          dbg.unlockAch(item.achId, { diff: 'hell', silent: true });
        }
        if (!dbg.equipCosmetic('weapon', wid || 'wpn_none')) throw new Error('equip failed: ' + wid);
      },
      setupTarget(ai, p, dz) {
        ai.alive = true; ai.finished = false; ai.invuln = 0; ai.crashTimer = 0; ai.health = 100; ai.healthMax = 100;
        ai.stunT = 2; ai.blockChance = 0; ai.atk = null; ai.hitFlinch = 0; ai.hitByHuman = null;
        ai.z = p.z + (dz == null ? 2.6 : dz); ai.lat = p.lat; ai.speed = 0; ai.latVel = 0;
      },
      feedTexts() { return Array.from(document.querySelectorAll('#feed .feed-item')).map(e => e.textContent); },
      popTexts() { return Array.from(document.querySelectorAll('#world-ui .pop')).map(e => e.textContent); },
      clearFeed() { const f = document.getElementById('feed'); if (f) f.innerHTML = ''; },
      clearPops() { const w = document.getElementById('world-ui'); if (w) for (const el of w.querySelectorAll('.pop')) el.remove(); },
      bringCameraTo(p) { return new Promise(res => { let c = 0; const tick = () => { if (++c >= 3) res(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); }); },
      // road slope -> forward carrier velocity expected for a rider at z moving at speed
      carryAt(z, speed) {
        const s = (dbg.vl(z + 0.25).cx - dbg.vl(z - 0.25).cx) / 0.5;
        const yaw = Math.atan(s);
        return { yaw, vx: Math.sin(yaw) * speed, vz: Math.cos(yaw) * speed };
      },
      clearParts() { dbg.PARTS.count = 0; },
      partStats(filterOwner) {
        const P = dbg.PARTS, n = P.count, arr = [];
        let sx = 0, sz = 0, m = 0;
        for (let i = 0; i < n; i++) {
          if (filterOwner !== undefined && (P.owner[i] | 0) !== filterOwner) continue;
          const vx = P.vx[i], vz = P.vz[i];
          arr.push({ vx: +vx.toFixed(2), vz: +vz.toFixed(2), kind: P.kind[i] | 0, owner: P.owner[i] | 0, life: +P.life[i].toFixed(2), z: +P.pz[i].toFixed(2) });
          sx += vx; sz += vz; m++;
        }
        return { n: m, total: n, meanVx: m ? +(sx / m).toFixed(2) : null, meanVz: m ? +(sz / m).toFixed(2) : null, sample: arr.slice(0, 6) };
      },
    };
    return { weapons };
  })()`);

  // -------------------------------------------------------------------------
  // PROBLEM 1: every weapon FX emitter inherits the rider's forward speed
  // -------------------------------------------------------------------------
  console.log('[1] probing weapon FX carry velocity ...');
  const p1 = await page.eval(`(() => {
    const H = window.__ev, dbg = H.dbg;
    const SPEED = 62, Z = 80;
    const out = { speed: SPEED, z: Z, weapons: {}, emitters: {}, assertions: [] };
    const assert = (ok, name, detail) => { out.assertions.push({ name, ok: !!ok, detail }); };
    H.resetRace('wpn_none'); H.parkAIs();
    const p = dbg.G.player;
    H.prep(p); H.placeAt(p, Z, 0); p.invuln = 999;
    H.clearCorridor(20, 320);
    const exp = H.carryAt(Z, SPEED);
    out.expected = { yaw: +exp.yaw.toFixed(4), vx: +exp.vx.toFixed(2), vz: +exp.vz.toFixed(2) };
    // tolerance for random in-particle spread, perpendicular swing components and drag
    const checkCarry = (name, st, maxDev = 14) => {
      const okN = st.n > 0;
      const dvx = st.meanVx !== null ? Math.abs(st.meanVx - exp.vx) : 999;
      const dvz = st.meanVz !== null ? Math.abs(st.meanVz - exp.vz) : 999;
      const ok = okN && dvx <= maxDev && dvz <= maxDev && st.meanVz > SPEED * 0.5;
      assert(ok, name, { n: st.n, meanVx: st.meanVx, meanVz: st.meanVz, expectedVx: +exp.vx.toFixed(2), expectedVz: +exp.vz.toFixed(2), dvx: +dvx.toFixed(2), dvz: +dvz.toFixed(2), maxDev });
      return ok;
    };
    // 1a. each cosmetic weapon: slash arc, air-swing, weapon-hit flare
    for (const wid of H.weapons) {
      H.resetRace(wid); H.parkAIs();
      const p = dbg.G.player;
      H.prep(p); H.placeAt(p, Z, 0); p.invuln = 999; p.speed = SPEED; p.weaponCharges = 3;
      H.clearCorridor(20, 320);
      const fxState = dbg.weaponFxState(p);
      const w = { fxState };
      H.clearParts(); dbg.__fxWeaponSlash(1, 'bat'); const s1 = H.partStats();
      w.slash = s1; checkCarry('slash:' + wid, s1, 16);
      H.clearParts(); dbg.__fxWeaponSlash(-1, 'bat'); const s2 = H.partStats();
      w.slashLeft = s2; checkCarry('slash-left:' + wid, s2, 16);
      H.clearParts(); dbg.__fxWeaponAirSwing(1, 'bat'); const s3 = H.partStats();
      w.airSwing = s3; checkCarry('air-swing:' + wid, s3, 16);
      H.clearParts(); dbg.__fxWeaponHit(1, SPEED); const s4 = H.partStats();
      w.hit = s4; checkCarry('hit:' + wid, s4, 16);
      out.weapons[wid] = w;
    }
    // 1b. default (un-equipped) bat pickup: air swing + hit must still carry speed
    H.resetRace('wpn_none'); H.parkAIs();
    {
      const p = dbg.G.player;
      H.prep(p); H.placeAt(p, Z, 0); p.invuln = 999; p.speed = SPEED; p.weaponCharges = 3;
      H.clearCorridor(20, 320);
      H.clearParts(); dbg.__fxWeaponAirSwing(1, 'bat'); const st = H.partStats();
      out.emitters.defaultAirSwing = st; checkCarry('air-swing:default', st, 16);
      H.clearParts(); dbg.__fxWeaponHit(1, SPEED); const st2 = H.partStats();
      out.emitters.defaultHit = st2; checkCarry('hit:default', st2, 16);
    }
    // 1c. AI weapon slash arc inherits AI speed
    {
      const ai = dbg.G.ais[0];
      ai.alive = true; ai.finished = false; ai.invuln = 0; ai.crashTimer = 0; ai.z = Z + 8; ai.lat = 0; ai.speed = SPEED;
      const expAi = H.carryAt(ai.z, SPEED);
      H.clearParts(); dbg.__fxAISlash(0, 1, false); const st = H.partStats();
      out.emitters.aiSlash = { ...st, expected: { vx: +expAi.vx.toFixed(2), vz: +expAi.vz.toFixed(2) } };
      const dvx = Math.abs(st.meanVx - expAi.vx), dvz = Math.abs(st.meanVz - expAi.vz);
      assert(st.n > 0 && dvx <= 26 && dvz <= 26 && st.meanVz > SPEED * 0.4, 'ai-slash weapon arc carry', { n: st.n, meanVx: st.meanVx, meanVz: st.meanVz, expectedVx: +expAi.vx.toFixed(2), expectedVz: +expAi.vz.toFixed(2) });
      ai.alive = false; ai.z = -800;
    }
    // 1d. continuous weapon-hold infuse aura: real sim step at 62 m/s, player-owned particles must stream forward
    H.resetRace('wpn_pipe'); H.parkAIs();
    {
      const p = dbg.G.player;
      H.prep(p); H.placeAt(p, Z, 0); p.invuln = 999; p.weaponCharges = 3; p.speed = SPEED;
      H.clearCorridor(20, 320);
      H.clearParts(); dbg.INPUT.keys = { KeyW: true };
      const exp0 = H.carryAt(Z, SPEED);
      for (let k = 0; k < 4; k++) { p.speed = SPEED; dbg.sim(1 / 60); }
      dbg.INPUT.keys = {};
      const st = H.partStats(1); // player seat 0 -> owner tag 1
      const carried = st.sample; // sample only; full filter below
      const P = dbg.PARTS; let sx = 0, sz = 0, m = 0;
      for (let i = 0; i < P.count; i++) {
        if ((P.owner[i] | 0) !== 1) continue;
        if (P.vz[i] > SPEED * 0.4) { sx += P.vx[i]; sz += P.vz[i]; m++; }
      }
      const mean = m ? { n: m, meanVx: +(sx / m).toFixed(2), meanVz: +(sz / m).toFixed(2) } : { n: 0 };
      out.emitters.infuse = { ...st, carriedParticles: mean, expected: { vx: +exp0.vx.toFixed(2), vz: +exp0.vz.toFixed(2) } };
      assert(m > 0 && Math.abs(mean.meanVz - exp0.vz) <= 12 && Math.abs(mean.meanVx - exp0.vx) <= 12, 'infuse aura carry', mean);
    }
    // 1e. relative-drift check: spawn a slash at t0, step 0.2s; rider-owned FX must stay near the bike, not 12m behind
    H.resetRace('wpn_chain'); H.parkAIs();
    {
      const p = dbg.G.player;
      H.prep(p); H.placeAt(p, Z, 0); p.invuln = 999; p.weaponCharges = 3; p.speed = SPEED;
      H.clearCorridor(20, 320);
      H.clearParts(); dbg.__fxWeaponSlash(1, 'bat');
      let sumRel0 = 0, n0 = 0;
      const P = dbg.PARTS;
      for (let i = 0; i < P.count; i++) { sumRel0 += P.pz[i] - p.z; n0++; }
      // advance both the bike and the particles by 0.2s (no emissions: run updateParticles + move player)
      dbg.INPUT.keys = { KeyW: true };
      const z0 = p.z;
      for (let k = 0; k < 12; k++) { p.z += SPEED * (1 / 60); dbg.__fxUpdateParticles(1 / 60); }
      dbg.INPUT.keys = {};
      let sumRel1 = 0, n1 = 0;
      for (let i = 0; i < P.count; i++) { if (P.life[i] > 0) { sumRel1 += P.pz[i] - p.z; n1++; } }
      const rel0 = n0 ? sumRel0 / n0 : 0, rel1 = n1 ? sumRel1 / n1 : 0;
      const drift = rel1 - rel0;
      out.emitters.relativeDrift = { initialRelZ: +rel0.toFixed(3), after200msRelZ: +rel1.toFixed(3), drift: +drift.toFixed(3), alive: n1 };
      // without carry velocity the drift would be ~ -12.4m; with carry it must stay small
      assert(n1 > 0 && drift > -6, 'slash arc stays near bike over 200ms', { drift: +drift.toFixed(3), alive: n1, bikeAdvance: +(SPEED * 0.2).toFixed(2) });
    }
    return out;
  })()`);
  state.problem1 = p1;
  const p1fail = p1.assertions.filter(a => !a.ok);
  console.log('[1] assertions:', p1.assertions.length - p1fail.length, '/', p1.assertions.length, 'passed');
  if (p1fail.length) console.log('[1] FAILED:', JSON.stringify(p1fail, null, 2));

  // -------------------------------------------------------------------------
  // PROBLEM 2: equipped appearance + FX survive weapon pickup; default untouched
  // -------------------------------------------------------------------------
  console.log('[2] probing pickup appearance/FX chain ...');
  const p2 = await page.eval(`(() => {
    const H = window.__ev, dbg = H.dbg;
    const SPEED = 62, Z = 80;
    const out = { equippedId: 'wpn_chain', assertions: [], equipped: {}, defaultCase: {} };
    const assert = (ok, name, detail) => { out.assertions.push({ name, ok: !!ok, detail }); };
    const snap = (p) => ({ state: dbg.weaponFxState(p), controls: { weaponCharges: p.weaponCharges, weaponT: p.weaponT, hasBatMesh: !!(p.weaponCharges > 0) } });
    const setup = (wid) => {
      H.resetRace(wid); H.parkAIs();
      const p = dbg.G.player;
      H.prep(p); H.placeAt(p, Z, 0); p.invuln = 999;
      H.clearCorridor(20, 320);
      return p;
    };
    // ---- equipped weapon: wpn_chain ----
    {
      const p = setup('wpn_chain');
      const before = snap(p);
      const pk = H.findPickup('weapon');
      out.equipped.pickup = { z: pk.z, lat: pk.lat, type: pk.type };
      H.grab(pk, p);
      const after = snap(p);
      const pkTaken = !!pk.taken;
      out.equipped.beforePickup = before;
      out.equipped.afterPickup = after;
      out.equipped.pickupTaken = pkTaken;
      assert(before.state.appearance.mesh === 'none' && before.state.appearance.usesCosmeticMesh === false && before.state.armed === false && before.state.fx.slash.preset === 'fx.weapon.air-swing', 'equipped: before pickup unarmed hides cosmetic mesh/FX', { appearance: before.state.appearance, armed: before.state.armed, slash: before.state.fx.slash });
      assert(after.controls.weaponCharges === 3 && after.state.hasPickupWeapon === true && after.state.armed === true, 'equipped: pickup grants 3 bat charges', after.controls);
      assert(after.state.appearance.mesh === 'wpn_chain' && after.state.appearance.usesCosmeticMesh === true && after.state.appearance.legacyBatTransform === false, 'equipped: pickup keeps cosmetic appearance (mesh/material)', after.state.appearance);
      assert(after.state.fx.slash.preset === 'weapon:wpn_chain', 'equipped: pickup keeps cosmetic slash preset', after.state.fx.slash);
      assert(after.state.fx.infuse.preset === 'weapon-infuse:wpn_chain', 'equipped: pickup keeps cosmetic infuse preset', after.state.fx.infuse);
      assert(after.state.fx.hit.preset === 'weapon-hit:wpn_chain', 'equipped: pickup keeps cosmetic hit palette', after.state.fx.hit);
      assert(pkTaken, 'equipped: weapon pickup consumed', pkTaken);

      // weapon hit (real strike against an AI): charges decrement, cosmetic FX emitted on hit
      const ai = dbg.G.ais[0];
      H.prep(p); H.placeAt(p, p.z, 0); p.invuln = 999; p.weaponCharges = 3; p.speed = 0;
      H.clearCorridor(p.z - 20, p.z + 60);
      ai.alive = true; ai.finished = false; ai.invuln = 0; ai.crashTimer = 0; ai.health = 100;
      ai.stunT = 2; ai.blockChance = 0; ai.atk = null; ai.hitFlinch = 0; ai.hitByHuman = null;
      ai.z = p.z + 2.6; ai.lat = p.lat; ai.speed = 0; ai.latVel = 0;
      H.clearParts();
      p.attackCooldown = 0; p.attackAnim = null; dbg.attack(1);
      dbg.sim(0.2);
      const afterHit = snap(p);
      const hitParts = dbg.PARTS.count;
      out.equipped.afterHit = { ...afterHit, particles: hitParts, aiAlive: ai.alive, aiHealth: ai.health, hitByHuman: ai.hitByHuman === p, combo: p.combo, kind: p.attackAnim ? p.attackAnim.kind : null };
      assert(afterHit.controls.weaponCharges === 2 && afterHit.state.hasPickupWeapon === true, 'equipped: hit consumes one charge', afterHit.controls);
      assert(afterHit.state.appearance.mesh === 'wpn_chain' && afterHit.state.fx.slash.preset === 'weapon:wpn_chain', 'equipped: attached slash FX still cosmetic during pickup swing', afterHit.state.fx.slash);
      assert(hitParts > 0, 'equipped: swing/hit emitted weapon FX particles', hitParts);

      // repeat pickup refreshes charges without changing appearance/FX
      p.weaponCharges = 1;
      const pk2 = H.findPickup('weapon', pk);
      H.clearCorridor(pk2.z - 30, pk2.z + 30);
      H.grab(pk2, p);
      const afterRepeat = snap(p);
      out.equipped.afterRepeatPickup = { ...afterRepeat, pickup2Taken: !!pk2.taken };
      assert(afterRepeat.controls.weaponCharges === 3 && !!pk2.taken, 'equipped: repeat pickup refreshes charges to 3', afterRepeat.controls);
      assert(afterRepeat.state.appearance.mesh === 'wpn_chain' && afterRepeat.state.fx.slash.preset === 'weapon:wpn_chain' && afterRepeat.state.fx.hit.preset === 'weapon-hit:wpn_chain', 'equipped: repeat pickup keeps cosmetic look/FX', afterRepeat.state.appearance);

      // depletion: last charge spent -> pickup state clears, equipped cosmetic weapon still shown & cosmetic FX unchanged
      const ai2 = dbg.G.ais[1];
      ai2.alive = true; ai2.finished = false; ai2.invuln = 0; ai2.crashTimer = 0; ai2.health = 100;
      ai2.stunT = 2; ai2.blockChance = 0; ai2.atk = null; ai2.hitByHuman = null; dbg.G.ais[0].alive = false;
      H.placeAt(p, p.z, 0); p.speed = 0; p.latVel = 0; p.invuln = 999; p.attackAnim = null; p.attackCooldown = 0; p.combo = 0; p.weaponCharges = 1;
      p.alive = true; p.crashTimer = 0; p.blocking = false;
      H.clearCorridor(p.z - 20, p.z + 60);
      ai2.z = p.z + 2.6; ai2.lat = p.lat; ai2.speed = 0; ai2.latVel = 0;
      dbg.attack(1); const animStart = p.attackAnim ? p.attackAnim.kind : null; dbg.sim(0.2);
      const afterDeplete = snap(p);
      out.equipped.afterDeplete = { ...afterDeplete, animStart, ai2Health: ai2.health, ai2Dz: +(ai2.z - p.z).toFixed(2), ai2HitByHuman: ai2.hitByHuman === p };
      assert(afterDeplete.controls.weaponCharges === 0 && afterDeplete.state.hasPickupWeapon === false && afterDeplete.state.armed === false, 'equipped: charges expire after last hit', out.equipped.afterDeplete);
      assert(afterDeplete.state.appearance.mesh === 'none' && afterDeplete.state.appearance.usesCosmeticMesh === false && afterDeplete.state.fx.slash.preset === 'fx.weapon.air-swing' && afterDeplete.state.fx.infuse.preset === 'fx.weapon.infuse' && afterDeplete.state.fx.hit.preset === 'weapon-hit:default', 'equipped: after depletion hides weapon mesh and falls back to default FX', afterDeplete.state);

      // MP/other human clone with same loadout + charges renders cosmetic mesh and cosmetic FX
      const h = Object.assign({}, p);
      h.isPlayer = false; h.isHuman = true; h.seat = 2; h.z = Z + 5; h.lat = 0; h.speed = SPEED;
      h.cosmetics = dbg.achGetEffectiveLoadout(); h.weaponCharges = 2; h.weaponT = 0; h.alive = true;
      const hState = dbg.weaponFxState(h);
      out.equipped.otherHuman = hState;
      assert(hState.appearance.mesh === 'wpn_chain' && hState.appearance.usesCosmeticMesh === true && hState.fx.slash.preset === 'weapon:wpn_chain' && hState.hasPickupWeapon === true, 'other human (MP clone) keeps cosmetic weapon', hState.appearance);
    }
    // ---- default (no weapon cosmetic): pickup keeps legacy bat look/FX ----
    {
      const p = setup('wpn_none');
      const before = snap(p);
      const pk = H.findPickup('weapon');
      H.clearCorridor(pk.z - 30, pk.z + 80);
      H.grab(pk, p);
      const after = snap(p);
      out.defaultCase.beforePickup = before;
      out.defaultCase.afterPickup = after;
      out.defaultCase.pickupTaken = !!pk.taken;
      assert(before.state.appearance.mesh === 'none' && before.state.appearance.usesCosmeticMesh === false, 'default: before pickup unarmed', before.state.appearance);
      assert(after.controls.weaponCharges === 3 && after.state.hasPickupWeapon === true, 'default: pickup grants 3 charges', after.controls);
      assert(after.state.appearance.mesh === 'bat_default' && after.state.appearance.usesCosmeticMesh === false && after.state.appearance.legacyBatTransform === true, 'default: pickup uses legacy bat mesh', after.state.appearance);
      assert(after.state.fx.slash.preset === 'fx.weapon.air-swing' && after.state.fx.slash.id === 'fx.weapon.air-swing', 'default: pickup keeps default air-swing preset', after.state.fx.slash);
      assert(after.state.fx.infuse.preset === 'fx.weapon.infuse' && after.state.fx.infuse.style === 'default', 'default: pickup keeps default infuse', after.state.fx.infuse);
      assert(after.state.fx.hit.preset === 'weapon-hit:default', 'default: pickup keeps default hit palette', after.state.fx.hit);
      // depletion returns to unarmed
      const ai = dbg.G.ais[0];
      H.clearCorridor(p.z - 20, p.z + 60);
      p.alive = true; p.crashTimer = 0; p.blocking = false;
      H.placeAt(p, p.z, 0); p.speed = 0; p.latVel = 0; p.invuln = 999; p.attackAnim = null; p.attackCooldown = 0; p.combo = 0;
      ai.alive = true; ai.finished = false; ai.invuln = 0; ai.crashTimer = 0; ai.health = 100;
      ai.stunT = 2; ai.blockChance = 0; ai.atk = null; ai.hitByHuman = null;
      ai.z = p.z + 2.6; ai.lat = p.lat; ai.speed = 0; ai.latVel = 0;
      dbg.attack(1); dbg.sim(0.2);
      const afterHit = snap(p);
      out.defaultCase.afterHit = { ...afterHit, aiHealth: ai.health, hitByHuman: ai.hitByHuman === p };
      assert(afterHit.controls.weaponCharges === 2, 'default: hit consumes one charge', afterHit.controls);
      p.weaponCharges = 1; p.attackAnim = null; p.attackCooldown = 0; p.combo = 0; p.speed = 0; p.latVel = 0;
      p.alive = true; p.crashTimer = 0; p.blocking = false; p.invuln = 999;
      H.clearCorridor(p.z - 20, p.z + 60);
      ai.alive = true; ai.invuln = 0; ai.crashTimer = 0; ai.health = 100; ai.stunT = 2; ai.blockChance = 0; ai.atk = null; ai.hitByHuman = null;
      ai.z = p.z + 2.6; ai.lat = p.lat; ai.speed = 0; ai.latVel = 0;
      dbg.attack(1); dbg.sim(0.2);
      const afterDeplete = snap(p);
      out.defaultCase.afterDeplete = { ...afterDeplete, aiHealth: ai.health, hitByHuman: ai.hitByHuman === p };
      assert(afterDeplete.controls.weaponCharges === 0 && afterDeplete.state.appearance.mesh === 'none' && afterDeplete.state.appearance.usesCosmeticMesh === false, 'default: depletion returns to unarmed', afterDeplete.state.appearance);
    }
    return out;
  })()`);
  state.problem2 = p2;
  const p2fail = p2.assertions.filter(a => !a.ok);
  console.log('[2] assertions:', p2.assertions.length - p2fail.length, '/', p2.assertions.length, 'passed');
  if (p2fail.length) console.log('[2] FAILED:', JSON.stringify(p2fail, null, 2));

  // -------------------------------------------------------------------------
  // [3] held-info single source gate, armed movesets, sockets, upper-body layer,
  //     hit-frame resolution, and MP anim roundtrip.
  // -------------------------------------------------------------------------
  console.log('[3] probing held-state gate, movesets, sockets & hit frame ...');
  const p3 = await page.eval(`(() => {
    const H = window.__ev, dbg = H.dbg;
    const SPEED = 62, Z = 80;
    const out = { assertions: [] };
    const assert = (ok, name, detail) => { out.assertions.push({ name, ok: !!ok, detail }); };
    const prepArm = (wid, charges) => {
      H.resetRace(wid); H.parkAIs();
      const p = dbg.G.player;
      H.prep(p); H.placeAt(p, Z, 0); p.invuln = 999;
      p.weaponCharges = charges == null ? 3 : charges;
      H.clearCorridor(20, 420);
      return p;
    };

    // ---- 3a. unarmed race gate (cosmetic equipped, 0 charges) ----
    {
      const p = prepArm('wpn_chain', 0);
      const st = dbg.weaponFxState(p);
      out.unarmed = { appearance: st.appearance, armed: st.armed, held: st.held, slash: st.fx.slash };
      assert(st.appearance.mesh === 'none' && st.appearance.usesCosmeticMesh === false && st.armed === false && st.held === false && st.hasPickupWeapon === false, 'unarmed race: cosmetic weapon hidden (mesh none)', st.appearance);
      assert(st.fx.slash.preset === 'fx.weapon.air-swing' && st.fx.infuse.preset === 'fx.weapon.infuse' && st.fx.hit.preset === 'weapon-hit:default', 'unarmed race: weapon FX presets fall back to default', st.fx);
      H.clearParts();
      dbg.__fxWeaponSlash(1, 'bat'); const afterSlash = dbg.PARTS.count;
      dbg.__fxWeaponHit(1, 0); const afterHit = dbg.PARTS.count;
      dbg.__fxWeaponAirSwing(1, 'bat'); const afterAir = dbg.PARTS.count;
      assert(afterSlash === 0 && afterHit === 0 && afterAir === 0, 'unarmed race: weapon FX emitters emit no particles', { afterSlash, afterHit, afterAir });
      // ordinary unarmed air swing still emits the generic air-swing FX
      H.clearParts(); dbg.__fxWeaponAirSwing(1, 'punch'); const ordinaryAir = dbg.PARTS.count;
      assert(ordinaryAir > 0, 'unarmed race: generic punch air-swing FX still emits', ordinaryAir);
      // unarmed E kick starts with zero weapon particles and heavy attackClass
      H.clearParts(); p.attackAnim = null; p.attackCooldown = 0; p.speed = 0; p.latVel = 0;
      dbg.attack(1);
      const uE = dbg.weaponFxState(p);
      const startParts = dbg.PARTS.count;
      assert(uE.attack.attackClass === 'heavy' && uE.attack.animKind === 'kick' && uE.attack.legs === 'kick' && uE.upperBodyOnly === false, 'unarmed E: kick heavy, legs kick, not upper-body-only', uE.attack);
      assert(startParts === 0, 'unarmed attack start: no cosmetic weapon slash particles', startParts);
      dbg.sim(uE.attack.dur + 0.1);
      // unarmed Q light
      p.attackCooldown = 0; p.speed = 0; p.latVel = 0; p.attackAnim = null;
      dbg.attack(-1);
      const uQ = dbg.weaponFxState(p);
      assert(uQ.attack.attackClass === 'light' && uQ.attack.animKind === 'punch' && uQ.attack.label === '左勾拳', 'unarmed Q: light punch', uQ.attack);
      dbg.sim(uQ.attack.dur + 0.1);
      // continuous infuse aura must not emit while unarmed
      H.clearParts(); dbg.INPUT.keys = { KeyW: true };
      for (let k = 0; k < 4; k++) { p.speed = SPEED; dbg.sim(1 / 60); }
      dbg.INPUT.keys = {};
      let carried = 0;
      for (let i = 0; i < dbg.PARTS.count; i++) {
        if ((dbg.PARTS.owner[i] | 0) === 1 && dbg.PARTS.vz[i] > SPEED * 0.4) carried++;
      }
      assert(carried === 0, 'unarmed race: infuse aura emits no carried weapon particles', carried);
    }

    // ---- 3b. armed Q/E routing + distinct poses + sockets + upper-body layer ----
    {
      const p = prepArm('wpn_chain', 3);
      p.attackAnim = null; p.attackCooldown = 0; p.speed = 0; p.latVel = 0;
      dbg.attack(-1);
      const q = dbg.weaponFxState(p);
      out.armedQ = q.attack;
      assert(q.attack.attackClass === 'weapon' && q.attack.animKind === 'weaponSwingLeft' && q.attack.state === 'swingLeft' && q.attack.socket === 'handL', 'armed Q: weapon class + left swing state + handL socket', q.attack);
      assert(q.sockets.active === 'handL' && q.sockets.left.active === true && q.sockets.right.active === false, 'armed Q: active grip socket is left hand', q.sockets);
      assert(q.upperBodyOnly === true && q.attack.upperBodyOnly === true && q.attack.legs === 'ride', 'armed Q: upper-body-only swing keeps legs riding', { upperBodyOnly: q.upperBodyOnly, legs: q.attack.legs });
      assert(q.attack.label === '电弧等离子链 横扫', 'armed Q: hit label uses cosmetic name + 横扫', q.attack.label);
      assert(p.attackAnim.kind === 'bat', 'armed Q: legacy kind stays bat for compatibility', p.attackAnim.kind);
      dbg.sim(q.attack.dur + 0.1);
      const idleQ = dbg.weaponFxState(p);
      assert(idleQ.sockets.active === 'handR' && idleQ.attack.state === 'hold', 'armed Q after recovery: back to right-hand hold', { active: idleQ.sockets.active, state: idleQ.attack.state });
      p.attackCooldown = 0; p.speed = 0; p.latVel = 0;
      dbg.attack(1);
      const e = dbg.weaponFxState(p);
      out.armedE = e.attack;
      assert(e.attack.attackClass === 'weapon' && e.attack.animKind === 'weaponSwingRight' && e.attack.state === 'swingRight' && e.attack.socket === 'handR', 'armed E: weapon class + right swing state + handR socket', e.attack);
      assert(e.sockets.active === 'handR' && e.sockets.right.active === true && e.sockets.left.active === false, 'armed E: active grip socket is right hand', e.sockets);
      assert(e.attack.animKind !== q.attack.animKind && e.attack.legs === 'ride' && e.upperBodyOnly === true, 'armed E: distinct right swing, no kick, upper-body-only', { animKindE: e.attack.animKind, legs: e.attack.legs });
      assert(q.sockets.left.name === 'handL' && q.sockets.right.name === 'handR' && q.sockets.left.pos[0] !== q.sockets.right.pos[0] && q.sockets.left.meshShift[0] !== q.sockets.right.meshShift[0] && q.sockets.left.batPos[0] !== q.sockets.right.batPos[0], 'grip sockets handL/handR are named and distinct', { left: q.sockets.left, right: q.sockets.right });
      dbg.sim(e.attack.dur + 0.1);
    }

    // ---- 3c. 6 cosmetic movesets distinct + default bat set ----
    {
      const seen = {};
      const profiles = new Set(), styles = new Set(), timings = new Set(), amps = new Set();
      for (const wid of H.weapons) {
        const p = prepArm(wid, 3);
        p.attackAnim = null; p.attackCooldown = 0;
        dbg.attack(1);
        const s = dbg.weaponFxState(p);
        seen[wid] = { profile: s.attack.profile, setId: s.attack.setId, style: s.attack.style, windup: s.attack.windup, hitAt: s.attack.hitAt, dur: s.attack.dur, pose: s.attack.pose };
        profiles.add(s.attack.profile); styles.add(s.attack.style);
        timings.add(s.attack.windup + '/' + s.attack.hitAt + '/' + s.attack.dur);
        if (s.attack.pose) amps.add(s.attack.pose.ampY + '/' + s.attack.pose.ampZ);
        assert(!!s.attack.profile && s.attack.profile !== 'bat_default' && s.attack.profile === s.attack.setId, 'cosmetic moveset profile/setId: ' + wid, s.attack.profile);
        assert(s.attack.windup > 0 && s.attack.hitAt > s.attack.windup && s.attack.dur > s.attack.hitAt, 'moveset timing order: ' + wid, { windup: s.attack.windup, hitAt: s.attack.hitAt, dur: s.attack.dur });
        dbg.sim(s.attack.dur + 0.1);
      }
      out.movesets = seen;
      assert(profiles.size === H.weapons.length && styles.size === H.weapons.length && timings.size === H.weapons.length && amps.size === H.weapons.length, '6 cosmetic weapons have distinct profiles/styles/timings/amplitudes', { profiles: [...profiles], styles: [...styles], timings: [...timings], amps: [...amps] });
      const p = prepArm('wpn_none', 3);
      p.attackAnim = null; p.attackCooldown = 0;
      dbg.attack(1);
      const d = dbg.weaponFxState(p);
      out.defaultMoveset = d.attack;
      assert(d.appearance.mesh === 'bat_default' && d.appearance.usesCosmeticMesh === false && d.appearance.legacyBatTransform === true && d.appearance.itemName === '棒球棒', 'default armed: bat_default mesh/name', d.appearance);
      assert(d.fx.slash.preset === 'fx.weapon.air-swing' && d.fx.infuse.preset === 'fx.weapon.infuse' && d.fx.hit.preset === 'weapon-hit:default', 'default armed: default FX presets', d.fx);
      assert(d.attack.profile === 'bat_default' && Math.abs(d.attack.windup - 0.075) < 1e-6 && Math.abs(d.attack.hitAt - 0.13) < 1e-6 && Math.abs(d.attack.dur - 0.48) < 1e-6 && Math.abs(d.attack.lunge - 0.55) < 1e-6, 'default armed: classic bat 0.075/0.13/0.48/0.55', d.attack);
      assert(d.attack.animKind === 'weaponSwingRight' && d.attack.attackClass === 'weapon' && d.attack.socket === 'handR' && d.attack.label === '棒球棒横扫', 'default armed: right weapon swing + legacy label', d.attack);
      dbg.sim(d.attack.dur + 0.1);
    }

    // ---- 3d. hit frame gate + charge decrement (cosmetic & default) ----
    {
      for (const wid of ['wpn_pipe', 'wpn_none']) {
        const p = prepArm(wid, 3);
        const ai = dbg.G.ais[0];
        H.setupTarget(ai, p, 2.6);
        ai.health = 100;
        p.attackAnim = null; p.attackCooldown = 0; p.speed = 0; p.latVel = 0; p.combo = 0;
        dbg.attack(1);
        const st0 = dbg.weaponFxState(p);
        const hitAt = st0.attack.hitAt;
        const tick = () => {
          p.speed = 0; p.latVel = 0; p.lat = 0;
          ai.z = p.z + 2.6; ai.lat = p.lat; ai.speed = 0; ai.latVel = 0;
          dbg.sim(1 / 60);
        };
        let guard = 0;
        while (p.attackAnim && p.attackAnim.t + 1 / 60 < hitAt && guard++ < 60) tick();
        const before = { t: p.attackAnim ? +p.attackAnim.t.toFixed(3) : null, charges: p.weaponCharges, aiHealth: ai.health, hitDone: p.attackAnim ? p.attackAnim.hitDone : null };
        assert(p.weaponCharges === 3 && ai.health === 100 && p.attackAnim && p.attackAnim.hitDone === false && p.attackAnim.t < hitAt, 'hitAt gate before frame (' + wid + '): no resolve', { hitAt, ...before });
        guard = 0;
        while (p.attackAnim && !p.attackAnim.hitDone && guard++ < 60) tick();
        const after = { charges: p.weaponCharges, aiHealth: ai.health, hitDone: p.attackAnim ? p.attackAnim.hitDone : null, kind: p.attackAnim ? p.attackAnim.kind : null, animKind: p.attackAnim ? p.attackAnim.animKind : null };
        assert(p.weaponCharges === 2 && ai.health < 100 && Math.abs((100 - ai.health) - 15.5 * 1.8) < 0.5, 'hitAt frame (' + wid + '): resolves + consumes 1 charge', { hitAt, after });
        out['hitFrame_' + wid] = { hitAt, before, after };
        dbg.sim(0.8);
      }
    }

    // ---- 3e. MP anim pack roundtrip ----
    {
      const p = prepArm('wpn_yunque_halberd', 3);
      p.attackAnim = null; p.attackCooldown = 0;
      dbg.attack(-1);
      const a = p.attackAnim;
      const packed = dbg.mpPackAnim(a);
      const unpacked = dbg.mpUnpackAnim(p, packed);
      out.mpAnim = { packed, unpacked };
      assert(Array.isArray(packed) && packed.length >= 17 && unpacked.kind === a.kind && unpacked.animKind === a.animKind && unpacked.attackClass === a.attackClass && unpacked.profile === a.profile && unpacked.setId === a.setId && unpacked.style === a.style && unpacked.socket === a.socket && unpacked.swingState === a.swingState && unpacked.phase === a.phase, 'MP anim pack roundtrip keeps identity/class/profile/socket/phase', { packed, unpacked });
      assert(unpacked.upperBodyOnly === true && unpacked.pose && Math.abs(unpacked.pose.ampY - a.pose.ampY) < 1e-6 && Math.abs(unpacked.pose.ampZ - a.pose.ampZ) < 1e-6 && Math.abs(unpacked.pose.twist - a.pose.twist) < 1e-6 && Math.abs(unpacked.lunge - a.lunge) < 1e-6, 'MP anim pack roundtrip keeps upperBodyOnly/pose/lunge', unpacked);
      dbg.sim(a.dur + 0.1);
    }
    return out;
  })()`);
  state.problem3 = p3;
  const p3fail = p3.assertions.filter(a => !a.ok);
  console.log('[3] assertions:', p3.assertions.length - p3fail.length, '/', p3.assertions.length, 'passed');
  if (p3fail.length) console.log('[3] FAILED:', JSON.stringify(p3fail, null, 2));

  // -------------------------------------------------------------------------
  // [4] weapon text replacement (pickup pop/feed, HUD pill, MP pickup, itemName)
  // -------------------------------------------------------------------------
  console.log('[4] probing weapon text replacement ...');
  const p4 = await page.eval(`(async () => {
    const H = window.__ev, dbg = H.dbg;
    const out = { assertions: [] };
    const assert = (ok, name, detail) => { out.assertions.push({ name, ok: !!ok, detail }); };
    const hintLabels = () => {
      const qEl = document.getElementById('hint-q'), eEl = document.getElementById('hint-e');
      const qLabelEl = document.getElementById('hint-q-label'), eLabelEl = document.getElementById('hint-e-label');
      return {
        q: qEl ? qEl.textContent.replace(/\s+/g, ' ').trim() : '',
        e: eEl ? eEl.textContent.replace(/\s+/g, ' ').trim() : '',
        qLabel: qLabelEl ? qLabelEl.textContent.trim() : '',
        eLabel: eLabelEl ? eLabelEl.textContent.trim() : '',
      };
    };
    const runMpPickup = (p) => {
      const saved = { active: dbg.MP.active, role: dbg.MP.role, joined: dbg.MP.joined, seat: dbg.MP.seat, uiOpen: dbg.MP.uiOpen };
      try {
        dbg.MP.active = true; dbg.MP.role = 'guest'; dbg.MP.joined = true; dbg.MP.seat = p.seat; dbg.MP.uiOpen = false;
        dbg.mpGuestHandleEvent({ e: 'pickup', type: 'weapon', who: p.seat, tgt: p.seat, z: p.z, lat: p.lat });
      } finally {
        dbg.MP.active = saved.active; dbg.MP.role = saved.role; dbg.MP.joined = saved.joined; dbg.MP.seat = saved.seat; dbg.MP.uiOpen = saved.uiOpen;
      }
    };
    const grabWeapon = async (wid) => {
      H.resetRace(wid); H.parkAIs();
      const p = dbg.G.player;
      H.prep(p); H.placeAt(p, 80, 0); p.invuln = 999;
      H.clearCorridor(20, 260);
      const pk = H.findPickup('weapon');
      H.placeAt(p, pk.z, pk.lat); p.speed = 0; p.latVel = 0;
      await H.bringCameraTo(p);
      dbg.uiUpdateHUD();
      const beforeHint = hintLabels();
      H.clearFeed(); H.clearPops();
      dbg.sim(1 / 60);
      await H.frames(2);
      dbg.uiUpdateHUD();
      const afterHint = hintLabels();
      return { p, beforeHint, afterHint };
    };
    // cosmetic wpn_pipe
    {
      const { p, beforeHint, afterHint } = await grabWeapon('wpn_pipe');
      const feeds = H.feedTexts(), pops = H.popTexts();
      const hud = document.querySelector('#hud-buffs .buff-pill.weapon');
      const st = dbg.weaponFxState(p);
      out.cosmetic = { feeds, pops, hud: hud ? hud.textContent.trim() : null, itemName: st.appearance.itemName, hints: { before: beforeHint, after: afterHint } };
      assert(st.appearance.itemName === '电镀重铁管', 'debug itemName uses cosmetic name', st.appearance.itemName);
      assert(feeds.some(t => t === '电镀重铁管 · Q/E 双侧挥击强化 (3次命中)'), 'pickup feed uses cosmetic name', feeds);
      assert(pops.some(t => t === '电镀重铁管 ×3'), 'pickup worldPop uses cosmetic name ×3', pops);
      assert(!!hud && hud.textContent.trim() === '电镀重铁管 ×3', 'HUD buff pill uses cosmetic name ×N', hud ? hud.textContent : null);
      assert(beforeHint.qLabel === '左勾拳' && beforeHint.eLabel === '右鞭腿' && beforeHint.q.includes('左勾拳') && beforeHint.e.includes('右鞭腿'), 'HUD hint unarmed: 左勾拳 / 右鞭腿', beforeHint);
      assert(afterHint.qLabel === '左挥击' && afterHint.eLabel === '右挥击' && afterHint.q.includes('左挥击') && afterHint.e.includes('右挥击'), 'HUD hint armed pickup: 左挥击 / 右挥击', afterHint);
      p.weaponCharges = 0;
      dbg.uiUpdateHUD();
      const depletedHint = hintLabels();
      out.cosmetic.hints.depleted = depletedHint;
      assert(depletedHint.qLabel === '左勾拳' && depletedHint.eLabel === '右鞭腿' && depletedHint.q.includes('左勾拳') && depletedHint.e.includes('右鞭腿'), 'HUD hint after depletion: 左勾拳 / 右鞭腿', depletedHint);
      H.clearFeed(); H.clearPops();
      runMpPickup(p);
      const mf = H.feedTexts(), mp = H.popTexts();
      out.mpCosmetic = { feeds: mf, pops: mp };
      assert(mf.some(t => t === '电镀重铁管 · Q/E 双侧挥击强化 (3次命中)') && mp.some(t => t === '电镀重铁管 ×3'), 'MP pickup feed/pop uses local cosmetic name', { feeds: mf, pops: mp });
    }
    // default wpn_none keeps legacy text
    {
      const { p, beforeHint, afterHint } = await grabWeapon('wpn_none');
      const feeds = H.feedTexts(), pops = H.popTexts();
      const hud = document.querySelector('#hud-buffs .buff-pill.weapon');
      const st = dbg.weaponFxState(p);
      out.default = { feeds, pops, hud: hud ? hud.textContent.trim() : null, itemName: st.appearance.itemName, hints: { before: beforeHint, after: afterHint } };
      assert(st.appearance.itemName === '棒球棒', 'debug itemName default bat', st.appearance.itemName);
      assert(feeds.some(t => t === '暴走球棒 · Q/E 双侧挥棒强化 (3次命中)'), 'default pickup feed stays legacy', feeds);
      assert(pops.some(t => t === '棒球棒 ×3'), 'default pickup worldPop stays legacy', pops);
      assert(!!hud && hud.textContent.trim() === '球棒 ×3', 'default HUD buff pill stays 球棒 ×3', hud ? hud.textContent : null);
      assert(beforeHint.qLabel === '左勾拳' && beforeHint.eLabel === '右鞭腿', 'default HUD hint unarmed: 左勾拳 / 右鞭腿', beforeHint);
      assert(afterHint.qLabel === '左挥击' && afterHint.eLabel === '右挥击', 'default HUD hint armed: 左挥击 / 右挥击', afterHint);
      p.weaponCharges = 0;
      dbg.uiUpdateHUD();
      const depletedHint = hintLabels();
      assert(depletedHint.qLabel === '左勾拳' && depletedHint.eLabel === '右鞭腿', 'default HUD hint after depletion restores 左勾拳 / 右鞭腿', depletedHint);
      H.clearFeed(); H.clearPops();
      runMpPickup(p);
      const mf = H.feedTexts(), mp = H.popTexts();
      out.mpDefault = { feeds: mf, pops: mp };
      assert(mf.some(t => t === '暴走球棒 · Q/E 双侧挥棒 (3次命中)') && mp.some(t => t === '棒球棒 ×3'), 'MP default pickup keeps legacy text', { feeds: mf, pops: mp });
    }
    return out;
  })()`);
  state.problem4 = p4;
  const p4fail = p4.assertions.filter(a => !a.ok);
  console.log('[4] assertions:', p4.assertions.length - p4fail.length, '/', p4.assertions.length, 'passed');
  if (p4fail.length) console.log('[4] FAILED:', JSON.stringify(p4fail, null, 2));

  // -------------------------------------------------------------------------
  // [6] MP clone human gate/attack + light/heavy/weapon numeric & reach regressions
  // -------------------------------------------------------------------------
  console.log('[6] probing MP clone human + light/heavy/weapon numeric regressions ...');
  const p6 = await page.eval(`(() => {
    const H = window.__ev, dbg = H.dbg;
    const out = { assertions: [] };
    const assert = (ok, name, detail) => { out.assertions.push({ name, ok: !!ok, detail }); };
    const setupBase = (wid) => {
      H.resetRace(wid); H.parkAIs();
      const p = dbg.G.player;
      H.prep(p); H.placeAt(p, 80, 0); p.invuln = 999;
      H.clearCorridor(20, 300);
      p.combo = 0; p.comboTime = 0; p.overdrive = 0; p.overdriveT = 0;
      return p;
    };
    // ---- 6a. MP clone human (isHuman, not G.player) ----
    {
      const p = setupBase('wpn_chain');
      const makeClone = (charges) => {
        const base = dbg.G.player;
        const h = Object.assign({}, base);
        h.isPlayer = false; h.isHuman = true; h.seat = 2;
        h.z = base.z + 5; h.lat = base.lat; h.speed = 0; h.latVel = 0; h.lean = 0; h.steerVis = 0;
        h.cosmetics = dbg.achGetEffectiveLoadout();
        h.weaponCharges = charges; h.weaponT = 0;
        h.alive = true; h.crashTimer = 0; h.finished = false; h.invuln = 999;
        h.attackAnim = null; h.attackCooldown = 0; h.blocking = false; h.blockT = 0; h.parryLock = 0; h.hitFlinch = 0;
        h.combo = 0; h.comboTime = 0; h.maxCombo = 0; h.overdrive = 0; h.overdriveT = 0;
        h.stats = JSON.parse(JSON.stringify(base.stats));
        h.score = JSON.parse(JSON.stringify(base.score));
        h.input = {};
        h.guard = h.guardMax; h.pickedNodes = new Set(); h._ramCd = new Map();
        return h;
      };
      const h0 = makeClone(0);
      const hs0 = dbg.heldWeaponState(h0);
      const st0 = dbg.weaponFxState(h0);
      out.mpClone0 = { armed: st0.armed, held: hs0.held, cosmeticId: hs0.cosmeticId, mesh: st0.appearance.mesh, slash: st0.fx.slash.preset };
      assert(hs0.armed === false && hs0.held === false && hs0.cosmeticId === 'wpn_chain', 'MP clone 0 charges: heldWeaponState unarmed', out.mpClone0);
      assert(st0.armed === false && st0.appearance.mesh === 'none' && st0.appearance.usesCosmeticMesh === false && st0.fx.slash.preset === 'fx.weapon.air-swing', 'MP clone 0 charges: mesh none + default FX state', st0.appearance);
      H.clearParts();
      dbg.__fxWeaponSlash(1, 'bat', h0); const cs = dbg.PARTS.count;
      dbg.__fxWeaponHit(1, 0, h0); const ch = dbg.PARTS.count;
      dbg.__fxWeaponAirSwing(1, 'bat', h0); const ca = dbg.PARTS.count;
      assert(cs === 0 && ch === 0 && ca === 0, 'MP clone 0 charges: no weapon FX particles', { cs, ch, ca });
      const h3 = makeClone(3);
      const st3 = dbg.weaponFxState(h3);
      assert(st3.armed === true && st3.appearance.mesh === 'wpn_chain' && st3.appearance.usesCosmeticMesh === true, 'MP clone 3 charges: armed cosmetic mesh', st3.appearance);
      dbg.playerAttack(h3, -1);
      const q = dbg.weaponFxState(h3);
      out.mpCloneQ = q.attack;
      assert(q.attack.animKind === 'weaponSwingLeft' && q.attack.attackClass === 'weapon' && q.attack.socket === 'handL' && q.attack.upperBodyOnly === true && q.attack.legs === 'ride', 'MP clone Q: weaponSwingLeft / handL / upper-body', q.attack);
      h3.attackAnim = null; h3.attackCooldown = 0;
      dbg.playerAttack(h3, 1);
      const e = dbg.weaponFxState(h3);
      out.mpCloneE = e.attack;
      assert(e.attack.animKind === 'weaponSwingRight' && e.attack.attackClass === 'weapon' && e.attack.socket === 'handR' && e.upperBodyOnly === true, 'MP clone E: weaponSwingRight / handR', e.attack);
      // clone hit resolution (temporarily add clone to G.humans so updateRace drives updateHuman)
      const hHit = makeClone(3);
      hHit.z = 85; hHit.lat = 0; hHit.attackAnim = null; hHit.attackCooldown = 0;
      const ai = dbg.G.ais[0];
      H.setupTarget(ai, hHit, 2.6);
      ai.lat = hHit.lat; ai.health = 100; ai.healthMax = 100;
      const savedHumans = dbg.G.humans, savedStatP = dbg.G.statP, savedStats = dbg.G.stats, savedScore = dbg.G.score;
      dbg.G.humans = [p, hHit];
      try {
        dbg.playerAttack(hHit, 1);
        const hitAt = hHit.attackAnim.hitAt;
        let guard = 0;
        const tick = () => {
          hHit.speed = 0; hHit.latVel = 0; hHit.lat = 0; p.speed = 0; p.latVel = 0;
          ai.alive = true; ai.finished = false; ai.invuln = 0; ai.crashTimer = 0; ai.stunT = 2; ai.blockChance = 0; ai.atk = null;
          ai.z = hHit.z + 2.6; ai.lat = hHit.lat; ai.speed = 0; ai.latVel = 0;
          dbg.sim(1 / 60);
        };
        while (hHit.attackAnim && !hHit.attackAnim.hitDone && guard++ < 90) tick();
        const hitOut = { hitAt, charges: hHit.weaponCharges, dmg: +(100 - ai.health).toFixed(2), hitDone: !!(hHit.attackAnim && hHit.attackAnim.hitDone), combo: hHit.combo };
        out.mpCloneHit = hitOut;
        assert(hHit.weaponCharges === 2 && Math.abs((100 - ai.health) - 27.9) < 0.5 && hitOut.hitDone && hHit.combo === 1, 'MP clone hit: resolves 27.9 dmg + consumes 1 charge', hitOut);
      } finally {
        dbg.G.humans = savedHumans; dbg.G.statP = savedStatP; dbg.G.stats = savedStats; dbg.G.score = savedScore;
      }
    }
    // ---- 6b. light / heavy / weapon numeric + reach/zReach boundaries ----
    {
      const runHit = (wid, charges, side, dx, dz) => {
        const p = setupBase(wid);
        p.weaponCharges = charges; p.combo = 0; p.comboTime = 0; p.overdrive = 0; p.overdriveT = 0;
        const ai = dbg.G.ais[0];
        H.setupTarget(ai, p, dz);
        ai.lat = p.lat + dx; ai.health = 100; ai.healthMax = 100;
        const scoreBefore = p.score.combat, hitsBefore = p.stats.hits;
        p.attackCooldown = 0; p.attackAnim = null;
        dbg.attack(side);
        const anim = p.attackAnim;
        const meta = { hitAt: anim.hitAt, attackClass: anim.attackClass, animKind: anim.animKind };
        let guard = 0;
        const tick = () => {
          p.speed = 0; p.latVel = 0; p.lat = 0;
          ai.alive = true; ai.finished = false; ai.invuln = 0; ai.crashTimer = 0; ai.stunT = 2; ai.blockChance = 0; ai.atk = null;
          ai.z = p.z + dz; ai.lat = p.lat + dx; ai.speed = 0; ai.latVel = 0;
          dbg.sim(1 / 60);
        };
        while (p.attackAnim && !p.attackAnim.hitDone && guard++ < 90) tick();
        return Object.assign(meta, {
          hit: ai.health < 100,
          dmg: +(100 - ai.health).toFixed(2),
          scoreDelta: p.score.combat - scoreBefore,
          hitsDelta: p.stats.hits - hitsBefore,
          chargesBefore: charges, chargesAfter: p.weaponCharges,
          combo: p.combo,
          hitDone: !!(p.attackAnim && p.attackAnim.hitDone),
        });
      };
      const expectScore = { light: Math.round(115 * 1.11), heavy: Math.round(165 * 1.11), weapon: Math.round(165 * 1.11) };
      out.expectedScore = expectScore;
      const lHit = runHit('wpn_none', 0, -1, -2.95, 2.70);
      out.lightHit = lHit;
      assert(lHit.hit && Math.abs(lHit.dmg - 9.6) < 0.01 && lHit.attackClass === 'light' && lHit.animKind === 'punch' && lHit.combo === 1, 'light Q hit: 9.6 dmg + light/punch/class', lHit);
      assert(lHit.scoreDelta === expectScore.light && lHit.hitsDelta === 1, 'light Q hit: combo score round(115*1.11) + hits 1', { scoreDelta: lHit.scoreDelta, expected: expectScore.light, hitsDelta: lHit.hitsDelta });
      const hHit = runHit('wpn_none', 0, 1, 3.20, 2.90);
      out.heavyHit = hHit;
      assert(hHit.hit && Math.abs(hHit.dmg - 15.5) < 0.01 && hHit.attackClass === 'heavy' && hHit.animKind === 'kick' && hHit.combo === 1, 'heavy E hit: 15.5 dmg + heavy/kick/class', hHit);
      assert(hHit.scoreDelta === expectScore.heavy && hHit.hitsDelta === 1, 'heavy E hit: combo score round(165*1.11) + hits 1', { scoreDelta: hHit.scoreDelta, expected: expectScore.heavy, hitsDelta: hHit.hitsDelta });
      const wHit = runHit('wpn_chain', 3, 1, 3.95, 3.45);
      out.weaponHit = wHit;
      assert(wHit.hit && Math.abs(wHit.dmg - 27.9) < 0.5 && wHit.attackClass === 'weapon' && wHit.animKind === 'weaponSwingRight' && wHit.combo === 1 && wHit.chargesAfter === 2, 'weapon hit: 15.5*1.8=27.9 dmg + weapon class + charge -1', wHit);
      assert(wHit.scoreDelta === expectScore.weapon && wHit.hitsDelta === 1, 'weapon hit: combo score round(165*1.11) + hits 1', { scoreDelta: wHit.scoreDelta, expected: expectScore.weapon, hitsDelta: wHit.hitsDelta });
      const missCases = [
        ['light-missX', 'wpn_none', 0, -1, -3.10, 1.50],
        ['light-missZ', 'wpn_none', 0, -1, -0.50, 2.85],
        ['light-missSide', 'wpn_none', 0, -1, 1.00, 1.50],
        ['heavy-missX', 'wpn_none', 0, 1, 3.35, 1.50],
        ['heavy-missZ', 'wpn_none', 0, 1, 0.50, 3.05],
        ['heavy-missSide', 'wpn_none', 0, 1, -1.00, 1.50],
        ['weapon-missX', 'wpn_chain', 3, 1, 4.10, 1.50],
        ['weapon-missZ', 'wpn_chain', 3, 1, 0.50, 3.60],
        ['weapon-missSide', 'wpn_chain', 3, -1, 1.00, 1.50],
      ];
      out.misses = {};
      for (const [label, wid, charges, side, dx, dz] of missCases) {
        const r = runHit(wid, charges, side, dx, dz);
        out.misses[label] = r;
        assert(!r.hit && r.dmg === 0 && r.scoreDelta === 0 && r.hitsDelta === 0 && r.chargesAfter === charges && r.combo === 0, 'boundary/side miss: ' + label, r);
      }
      const wDefHit = runHit('wpn_none', 3, -1, -3.95, 3.45);
      out.weaponDefaultHit = wDefHit;
      assert(wDefHit.hit && Math.abs(wDefHit.dmg - 27.9) < 0.5 && wDefHit.attackClass === 'weapon' && wDefHit.chargesAfter === 2, 'default armed hit: 27.9 dmg + weapon window', wDefHit);
    }
    return out;
  })()`);
  state.problem6 = p6;
  const p6fail = p6.assertions.filter(a => !a.ok);
  console.log('[6] assertions:', p6.assertions.length - p6fail.length, '/', p6.assertions.length, 'passed');
  if (p6fail.length) console.log('[6] FAILED:', JSON.stringify(p6fail, null, 2));

  // -------------------------------------------------------------------------
  // [5] title / wardrobe preview: cosmetic visible at 0 charges + new swing move
  // -------------------------------------------------------------------------
  console.log('[5] probing title preview weapon visibility & swing ...');
  const p5 = await page.eval(`(() => {
    const H = window.__ev, dbg = H.dbg;
    const out = { assertions: [] };
    const assert = (ok, name, detail) => { out.assertions.push({ name, ok: !!ok, detail }); };
    dbg.returnToTitle();
    dbg.freeze(true);
    H.clearInput();
    H.equip('wpn_pipe');
    const p = dbg.G.player;
    p.weaponCharges = 0; p.attackAnim = null; p.overdriveT = 0; p._previewBoostT = 0; p._previewAuraT = 0;
    const before = dbg.weaponFxState(p);
    out.titleCosmeticBefore = { appearance: { mesh: before.appearance.mesh, usesCosmeticMesh: before.appearance.usesCosmeticMesh }, armed: before.armed, preview: before.preview, preset: before.fx.slash.preset };
    assert(before.preview === true && before.armed === true && before.appearance.mesh === 'wpn_pipe' && before.appearance.usesCosmeticMesh === true && before.fx.slash.preset === 'weapon:wpn_pipe', 'title preview: cosmetic weapon visible with 0 charges', before);
    H.clearParts();
    const origSwing = dbg.SFX.swing;
    const swings = [];
    dbg.SFX.swing = (k) => { swings.push(k); };
    try {
      dbg.previewRiderFx('weapon');
    } finally {
      dbg.SFX.swing = origSwing;
    }
    dbg.renderOnce();
    const after = dbg.weaponFxState(p);
    out.titleCosmeticAfter = { attack: after.attack, particles: dbg.PARTS.count, mesh: after.appearance.mesh, swings };
    assert(after.attack.animKind === 'weaponSwingRight' && after.attack.attackClass === 'weapon' && after.attack.side === 1 && after.attack.socket === 'handR' && after.attack.profile === 'pipe_heavy' && after.attack.label === '电镀重铁管 横扫', 'title preview swing: new weapon swing move (not punch)', after.attack);
    assert(dbg.PARTS.count > 0, 'title preview swing emits weapon slash FX', dbg.PARTS.count);
    assert(after.appearance.mesh === 'wpn_pipe' && after.appearance.usesCosmeticMesh === true, 'title preview keeps weapon mesh during swing', after.appearance);
    assert(swings.length === 1 && swings[0] === 'bat', 'title preview cosmetic swing SFX uses bat', swings);
    // wpn_none default: no weapon mesh / no weapon FX, but still uses weapon swing move + bat SFX
    H.equip('wpn_none');
    p.attackAnim = null; p.weaponCharges = 0;
    const beforeD = dbg.weaponFxState(p);
    H.clearParts();
    const swingsD = [];
    dbg.SFX.swing = (k) => { swingsD.push(k); };
    try {
      dbg.previewRiderFx('weapon');
    } finally {
      dbg.SFX.swing = origSwing;
    }
    const afterD = dbg.weaponFxState(p);
    out.titleDefault = { before: { mesh: beforeD.appearance.mesh, armed: beforeD.armed, preview: beforeD.preview }, after: afterD.attack, particles: dbg.PARTS.count, swings: swingsD };
    assert(beforeD.preview === true && beforeD.armed === false && beforeD.appearance.mesh === 'none', 'title preview wpn_none: no weapon mesh', beforeD.appearance);
    assert(afterD.attack.animKind === 'weaponSwingRight' && afterD.attack.attackClass === 'weapon' && afterD.attack.profile === 'bat_default' && dbg.PARTS.count === 0, 'title preview wpn_none: default weapon swing anim, no weapon FX', { attack: afterD.attack, particles: dbg.PARTS.count });
    assert(swingsD.length === 1 && swingsD[0] === 'bat', 'title preview wpn_none swing SFX uses bat (consistent with weapon swing)', swingsD);
    return out;
  })()`);
  state.problem5 = p5;
  const p5fail = p5.assertions.filter(a => !a.ok);
  console.log('[5] assertions:', p5.assertions.length - p5fail.length, '/', p5.assertions.length, 'passed');
  if (p5fail.length) console.log('[5] FAILED:', JSON.stringify(p5fail, null, 2));

  if (p1fail.length || p2fail.length || p3fail.length || p4fail.length || p5fail.length || p6fail.length) failed = true;
} catch (err) {
  failed = true;
  state.failure = String(err && err.stack || err);
  console.error('FAIL:', state.failure);
} finally {
  try { page?.ws?.close(); } catch {}
  try { proc.kill(); } catch {}
  await sleep(250);
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  try { fs.writeFileSync(path.join(outDir, 'weapon-fx.json'), JSON.stringify(state, null, 2)); } catch {}
}
if (failed) {
  process.exitCode = 1;
} else {
  console.log('weapon-fx OK');
  console.log(JSON.stringify({
    problem1: { assertions: state.problem1.assertions.length, weapons: state.problem1.assertions.filter(a => /^(slash|slash-left|air-swing|hit):/.test(a.name) && a.ok).length },
    problem2: { assertions: state.problem2.assertions.length },
  }, null, 2));
}
