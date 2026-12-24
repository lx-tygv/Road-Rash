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
      assert(before.state.appearance.mesh === 'wpn_chain' && before.state.appearance.usesCosmeticMesh === true, 'equipped: before pickup uses cosmetic mesh', before.state.appearance);
      assert(after.controls.weaponCharges === 3 && after.state.hasPickupWeapon === true, 'equipped: pickup grants 3 bat charges', after.controls);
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
      assert(afterDeplete.controls.weaponCharges === 0 && afterDeplete.state.hasPickupWeapon === false, 'equipped: charges expire after last hit', out.equipped.afterDeplete);
      assert(afterDeplete.state.appearance.mesh === 'wpn_chain' && afterDeplete.state.fx.slash.preset === 'weapon:wpn_chain' && afterDeplete.state.fx.infuse.preset === 'weapon-infuse:wpn_chain', 'equipped: after depletion still shows equipped weapon + FX', afterDeplete.state);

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

  if (p1fail.length || p2fail.length) failed = true;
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
