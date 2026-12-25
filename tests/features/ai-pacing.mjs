// End-to-end browser verification for AI pacing, visible AI nitro, bidirectional
// slipstream drafting, AI crash/respawn & single Boss bounty, Elite/Boss summoning
// with speech bubbles, final-550m guardrails, and LAN multiplayer sync.
// Run: node tests/features/ai-pacing.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const port = Number(process.env.RR_AI_PORT || 9415);
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-ai-'));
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

  // Shared page-side helpers. The test keeps G.frozen = true so RAF still paints
  // the HUD/DOM while explicit dbg.sim() steps advance the race simulation.
  await page.eval(`(() => {
    const dbg = window.__game;
    dbg.freeze(true);
    const H = window.__ap = {
      dbg,
      get G() { return dbg.G; },
      get INPUT() { return dbg.INPUT; },
      assert(ok, msg) { if (!ok) throw new Error('ASSERT: ' + msg); },
      sleep(ms) { return new Promise(r => setTimeout(r, ms)); },
      frames(n = 2) {
        return new Promise(res => {
          let c = 0;
          const tick = () => { if (++c >= n) res(); else requestAnimationFrame(tick); };
          requestAnimationFrame(tick);
        });
      },
      clearWorld() { dbg.G.traffic = []; dbg.G.hazards = []; dbg.G.pickups = []; },
      resetRace() {
        dbg.INPUT.keys = {};
        dbg.start(0);
        dbg.skipCountdown();
        dbg.freeze(true);
        dbg.INPUT.keys = {};
        return dbg.G.player;
      },
      prepPlayer(p) {
        p.alive = true; p.crashTimer = 0; p.finished = false; p.invuln = 999;
        p.blocking = false; p.blockT = 0; p.parryLock = 0; p.attackAnim = null; p.attackCooldown = 0;
        p.hitFlinch = 0; p.combo = 0; p.comboTime = 0; p.maxCombo = 0; p.overdrive = 0; p.overdriveT = 0;
        p.boosting = false; p._wasBoost = false; p.nearBoostT = 0; p.guard = p.guardMax; p.guardRegenDelay = 0;
        p.health = p.maxHealth; p.speed = 0; p.latVel = 0; p.z = 1000; p.lat = 0; p.lean = 0; p.steerVis = 0;
        p.itemSlot = null; p.shieldT = 0; p.weaponT = 0; p.weaponCharges = 0; p.ramT = 0; p.empSlowT = 0;
        p.lightningRes = 0; p.lightningResT = 0; p.lightningSlowT = 0;
        p.draftCharge = 0; p.draftT = 0; p.drafting = false; p._wasDraft = false; p._draftFxT = 0;
        p.pickedNodes = new Set(); p._ramCd = new Map();
        return p;
      },
      resetAI(ai, z, lat, speed) {
        ai.alive = true; ai.finished = false; ai.finishTime = 0; ai.finishOrder = 0;
        ai.crashTimer = 0; ai.invuln = 0; ai.respawns = 0; ai.health = ai.healthMax;
        ai.eliminated = false; ai.bossRecallUsed = false;
        ai.lightningRes = 0; ai.lightningResT = 0; ai.lightningSlowT = 0;
        ai.blocking = false; ai.hitFlinch = 0; ai.stunT = 0; ai.cooldown = 1e6;
        ai.atk = null; ai.attackAnim = null; ai.latVel = 0; ai.lean = 0; ai.steerVis = 0;
        ai.z = z; ai.lat = lat; ai.speed = speed; ai.cruiseLat = lat; ai.cruiseTimer = 1e6;
        ai.boosting = false; ai.nitroT = 0; ai.nitroCd = 1e6; ai.nitroKind = '';
        ai.draftCharge = 0; ai.draftT = 0; ai.drafting = false;
        ai.reinforceT = 0; ai.reinforceTarget = null; ai.replyDelay = 0; ai.replyTone = '';
        ai.summonCount = 0; ai.summonCd = 0; ai.duelT = 0; ai.wasAhead = false;
        ai.bubbleText = ''; ai.bubbleTone = ''; ai.bubbleT = 0; ai.bubbleMaxT = 0; ai.bubbleId = 0;
        ai.envCd = 1e6; ai.blockChance = 0; ai._invT = 0; ai._flameAcc = 0; ai._sprayT = 0;
        return ai;
      },
      parkAIs() {
        for (const ai of dbg.G.ais) {
          ai.alive = false; ai.finished = false; ai.crashTimer = 0; ai.z = -800; ai.lat = 0; ai.speed = 0;
          ai.atk = null; ai.attackAnim = null; ai.stunT = 0; ai.hitFlinch = 0; ai.invuln = 0;
          ai.boosting = false; ai.nitroT = 0; ai.nitroCd = 0; ai.nitroKind = '';
          ai.draftCharge = 0; ai.draftT = 0; ai.drafting = false;
          ai.reinforceT = 0; ai.reinforceTarget = null; ai.replyDelay = 0;
          ai.bubbleText = ''; ai.bubbleTone = ''; ai.bubbleT = 0; ai.bubbleMaxT = 0; ai.bubbleId = 0;
        }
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
        h.draftCharge = 0; h.draftT = 0; h.drafting = false; h._wasDraft = false;
        h.itemSlot = null; h.shieldT = 0; h.weaponT = 0; h.weaponCharges = 0; h.ramT = 0; h.empSlowT = 0;
        h.lightningRes = 0; h.lightningResT = 0; h.lightningSlowT = 0;
        h.pickedNodes = new Set(); h._ramCd = new Map();
        h.connected = true; h.dropped = false; h.input = {}; h.atk = null; h.stunT = 0; h.dmgMult = 1;
        return h;
      },
      marker(idx) {
        const el = document.querySelectorAll('#progress-markers .pmark')[idx];
        return el ? { cls: el.className, display: el.style.display, left: el.style.left } : null;
      },
      grab(pk, p) {
        if (!p) p = dbg.G.player;
        p.z = pk.z; p.lat = pk.lat; p.speed = 0; p.latVel = 0; p.lean = 0; p.steerVis = 0;
        dbg.sim(1 / 60);
      },
    };
    return true;
  })()`);

  // -------------------------------------------------------------------------
  // 0. Map scaling: summon caps + five themed dialogue banks (title state)
  // -------------------------------------------------------------------------
  const mapScaling = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G, assert = window.__ap.assert;
    const expected = {
      neon:    { len: 6320,  elite: 3, boss: 4 },
      yunque:  { len: 9600,  elite: 4, boss: 5 },
      chixiu:  { len: 12000, elite: 5, boss: 6 },
      youchao: { len: 10400, elite: 5, boss: 6 },
      ashen:   { len: 10800, elite: 5, boss: 6 },
    };
    const themeRe = {
      neon: /夜之城|霓虹|赤龙|高架|太子/,
      yunque: /云|山|金顶|天路|玄冥/,
      chixiu: /锈|废土|盐滩|落日|焦油/,
      youchao: /潮|黑雨|归墟|灯塔|船/,
      ashen: /烬殿|圣灰|玫瑰窗|圣殿|烛火|典狱长|前庭/,
    };
    const tones = ['angry', 'fierce', 'taunt', 'boss', 'reply'];
    const banks = {};
    const out = {};
    for (const id of Object.keys(expected)) {
      const card = document.querySelector('#map-select .map-card[data-map-id="' + id + '"]');
      assert(card, 'missing map card ' + id);
      card.click();
      assert(document.documentElement.dataset.map === id, 'map did not switch to ' + id);
      assert(G.state === 'title', 'map switch left title state');
      const info = dbg.mapInfo();
      assert(info.id === id && info.length === expected[id].len, id + ' map length mismatch: ' + JSON.stringify(info));
      const elite = G.ais.find(a => a.tier === 3 && !a.boss);
      const boss = G.ais.find(a => a.boss);
      assert(elite && boss, id + ' roster missing elite/boss');
      const eCap = dbg.maxSummonsForAI(elite);
      const bCap = dbg.maxSummonsForAI(boss);
      assert(eCap === expected[id].elite, id + ' elite summon cap expected ' + expected[id].elite + ', got ' + eCap);
      assert(bCap === expected[id].boss, id + ' boss summon cap expected ' + expected[id].boss + ', got ' + bCap);
      const bank = dbg.aiDialogue[id];
      assert(bank && typeof bank === 'object', id + ' dialogue bank missing');
      const lines = [];
      const toneSummary = {};
      for (const tone of tones) {
        assert(Array.isArray(bank[tone]) && bank[tone].length >= 3, id + ' dialogue tone ' + tone + ' missing/short');
        const seen = new Set();
        for (let k = 0; k < 24; k++) {
          const line = dbg.pickAIDialogue({ _lastDialogue: '' }, tone);
          assert(bank[tone].includes(line), id + '/' + tone + ' pick returned unknown line: ' + line);
          seen.add(line);
        }
        assert(seen.size >= 2, id + '/' + tone + ' did not vary lines');
        toneSummary[tone] = { count: bank[tone].length, sampled: seen.size };
        for (const line of bank[tone]) lines.push(line);
      }
      assert(lines.some(l => themeRe[id].test(l)), id + ' dialogue bank lacks themed words');
      assert(new Set(lines).size === lines.length, id + ' dialogue bank has duplicate lines');
      banks[id] = new Set(lines);
      out[id] = { length: info.length, eliteCap: eCap, bossCap: bCap, tones: toneSummary };
    }
    const ids = Object.keys(banks);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = banks[ids[i]], b = banks[ids[j]];
        for (const line of a) assert(!b.has(line), 'dialogue line shared between ' + ids[i] + ' and ' + ids[j] + ': ' + line);
      }
    }
    document.querySelector('#map-select .map-card[data-map-id="neon"]').click();
    assert(document.documentElement.dataset.map === 'neon', 'did not switch back to neon');
    assert(dbg.mapInfo().id === 'neon' && dbg.mapInfo().length === 6320, 'neon map length after switch back');
    return out;
  })()`);
  console.log('mapScaling:', JSON.stringify(mapScaling));

  // -------------------------------------------------------------------------
  // A. Tiered pacing & visible AI nitro
  // -------------------------------------------------------------------------
  const pacing = await page.eval(`(() => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    H.resetRace();
    H.clearWorld();
    const p = H.prepPlayer(G.player);
    p.z = 18; // start line, so warp(1700, spread=1) shifts the whole pack onto the player
    dbg.warp(1700, 0, 1);
    p.invuln = 999;
    p.speed = 46;
    dbg.INPUT.keys = { KeyW: true };
    const prevBoost = G.ais.map(() => false);
    let nitroStarts = 0, eliteNitroStarts = 0, boostSamples = 0, flameSamples = 0, maxFlames = 0;
    const byName = {};
    for (let chunk = 0; chunk < 200; chunk++) {
      const sec = chunk * 0.1;
      const boostingPhase = (sec % 5) < 2.5;
      if (sec % 5 < 0.05) p.nitro = 100;
      dbg.INPUT.keys.Space = boostingPhase;
      dbg.sim(0.1);
      if (!p.alive || p.crashTimer > 0) { p.alive = true; p.crashTimer = 0; }
      p.invuln = 999;
      if (G.state !== 'race') break;
      let flames = 0;
      for (let i = 0; i < G.ais.length; i++) {
        const a = G.ais[i];
        if (a.boosting && !prevBoost[i]) {
          nitroStarts++;
          if (a.tier >= 3) eliteNitroStarts++;
          byName[a.name] = (byName[a.name] || 0) + 1;
        }
        prevBoost[i] = !!a.boosting;
        if (a.boosting) boostSamples++;
      }
      for (let j = 0; j < dbg.PARTS.list.length; j++) if (dbg.PARTS.list[j].kind === 5) flames++;
      if (flames > maxFlames) maxFlames = flames;
      if (flames > 0) flameSamples++;
    }
    assert(G.state === 'race', 'pacing sim left race state: ' + G.state);
    assert(G.raceTime >= 19.5, 'pacing sim ran too short: ' + G.raceTime);
    const high = G.ais.filter(a => a.tier >= 3).map(a => ({
      id: a.id, n: a.name, tier: a.tier, boss: a.boss, z: Math.round(a.z), dz: Math.round(a.z - p.z), alive: a.alive, finished: a.finished,
    }));
    assert(high.length >= 3, 'expected at least 3 elites/boss on neon, got ' + high.length);
    for (const r of high) {
      assert(r.alive && !r.finished, r.n + ' elite/boss not active after pacing sim: ' + JSON.stringify(r));
      assert(r.dz > -180, r.n + ' abandoned behind by ' + (-r.dz) + 'm');
      assert(r.dz < 450, r.n + ' ran away ahead by ' + r.dz + 'm');
    }
    assert(nitroStarts > 0, 'no AI nitro activations observed');
    assert(eliteNitroStarts > 0, 'Elites/Boss never fired nitro');
    assert(boostSamples > 0, 'no AI boosting samples observed');
    assert(maxFlames > 0 && flameSamples > 0, 'visible AI nitro flame particles never rendered');
    return {
      raceTime: +G.raceTime.toFixed(1), playerZ: Math.round(p.z), playerSpeed: +p.speed.toFixed(1),
      nitroStarts, eliteNitroStarts, boostSamples, flameSamples, maxFlames,
      elites: high, nitrosByName: byName,
    };
  })()`);
  console.log('pacing:', JSON.stringify(pacing));

  // -------------------------------------------------------------------------
  // A2. Round-2 pacing rebalance: catchable Boss ahead cruise + <=69 m/s cap
  // -------------------------------------------------------------------------
  const pacingRebalance = await page.eval(`(() => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};

    // --- Leading Boss >25m ahead slows into catchable ~45-49 m/s cruise ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    const p = H.prepPlayer(G.player);
    p.z = 1500; p.lat = 0; p.speed = 46; p.invuln = 999;
    dbg.INPUT.keys = { KeyW: true };
    const boss = G.ais.find(a => a.boss);
    assert(boss, 'neon roster missing boss');
    H.resetAI(boss, p.z + 40, 0, 46);
    boss.summonCd = 1e6; boss.summonCount = 0; boss.nitroCd = 1e6; boss.health = boss.healthMax;
    boss.lightningSlowT = 0; boss.lightningRes = 0;
    let maxBossSpeed = 0;
    for (let k = 0; k < 150; k++) {
      dbg.sim(1 / 60);
      p.invuln = 999;
      if (boss.speed > maxBossSpeed) maxBossSpeed = boss.speed;
    }
    const gap = boss.z - p.z;
    assert(boss.alive && !boss.finished, 'boss unexpectedly inactive during catchability test');
    assert(gap > 25, 'boss did not stay >25m ahead during cruise test: gap=' + gap.toFixed(1));
    assert(maxBossSpeed <= 49.01, 'leading boss exceeded catchable cruise band: max=' + maxBossSpeed.toFixed(2));
    assert(boss.speed >= 45 && boss.speed <= 49, 'leading boss cruise expected 45-49 m/s, got ' + boss.speed.toFixed(2));
    out.bossCatchable = { cruiseSpeed: +boss.speed.toFixed(2), maxSpeed: +maxBossSpeed.toFixed(2), gap: +gap.toFixed(1) };

    // --- Trailing AIs under behind rubber-band + nitro + draft stay <=69 m/s ---
    const trailing = [];
    const runners = [G.ais.find(a => a.boss), G.ais.find(a => a.tier === 3 && !a.boss)];
    for (const runner of runners) {
      assert(runner, 'missing trailing runner');
      H.resetRace(); H.parkAIs(); H.clearWorld();
      const pp = H.prepPlayer(G.player);
      pp.z = 1500; pp.lat = 0; pp.speed = 46; pp.invuln = 999;
      dbg.INPUT.keys = { KeyW: true };
      H.resetAI(runner, pp.z - 400, 0, 60);
      runner.summonCd = 1e6; runner.summonCount = 0;
      runner.nitroT = 5; runner.nitroKind = 'nitro'; runner.boosting = true; runner.nitroCd = 0;
      runner.draftCharge = 1; runner.draftT = 5; runner.drafting = true;
      runner.preferSide = 1;
      const lead = H.cloneHuman(1, runner.z + 15, 0);
      lead.invuln = 999; lead.alive = true; lead.crashTimer = 0; lead.speed = 45; lead.input = { KeyW: true };
      G.humans = [pp, lead];
      let maxSpeed = 0, sawDraft = false, sawNitro = false;
      for (let k = 0; k < 27; k++) {
        dbg.sim(1 / 60);
        pp.invuln = 999;
        if (runner.drafting) sawDraft = true;
        if (runner.nitroT > 0 && runner.boosting) sawNitro = true;
        if (runner.speed > maxSpeed) maxSpeed = runner.speed;
      }
      const behind = runner.z - pp.z;
      assert(behind < -200, runner.name + ' did not keep behind rubber-band: dz=' + behind.toFixed(1));
      assert(sawDraft && runner.draftCharge > 0.5, runner.name + ' draft did not stay active: charge=' + runner.draftCharge + ' drafting=' + runner.drafting);
      assert(sawNitro && runner.boosting && runner.nitroT > 0, runner.name + ' nitro did not stay active: nitroT=' + runner.nitroT + ' boosting=' + runner.boosting);
      assert(maxSpeed <= 69.01, runner.name + ' trailing speed exceeded 69 cap: max=' + maxSpeed.toFixed(2));
      assert(maxSpeed >= 68.5, runner.name + ' trailing stacking did not reach the 69 cap: max=' + maxSpeed.toFixed(2));
      trailing.push({ name: runner.name, tier: runner.tier, maxSpeed: +maxSpeed.toFixed(2), behind: +behind.toFixed(1), draftCharge: +runner.draftCharge.toFixed(2), nitroT: +runner.nitroT.toFixed(2) });
      G.humans = [G.player];
    }
    out.trailingCap = trailing;
    return out;
  })()`);
  console.log('pacingRebalance:', JSON.stringify(pacingRebalance));

  // -------------------------------------------------------------------------
  // B. Bidirectional slipstream drafting
  // -------------------------------------------------------------------------
  const drafting = await page.eval(`(async () => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};
    // Player behind an AI in [6, 18]m, aligned lane.
    H.resetRace(); H.parkAIs(); H.clearWorld();
    let p = H.prepPlayer(G.player);
    const lead = G.ais.find(a => a.tier === 0);
    H.resetAI(lead, 1015, 0, 44);
    p.z = 1000; p.lat = 0; p.speed = 46; p.invuln = 999;
    dbg.INPUT.keys = { KeyW: true };
    assert(p.speed <= p.spec.speedMax + 1e-6, 'precondition: player at normal speed');
    dbg.sim(0.4);
    assert(p.drafting === true, 'player drafting did not activate: charge=' + p.draftCharge + ' dz=' + (lead.z - p.z));
    assert(p.draftCharge >= 0.35, 'player draftCharge below threshold: ' + p.draftCharge);
    assert(p.draftT > 0, 'player draftT not set: ' + p.draftT);
    assert(p.speed > p.spec.speedMax, 'player did not exceed speedMax while drafting: ' + p.speed + ' <= ' + p.spec.speedMax);
    await H.frames(2);
    const pill = document.querySelector('#hud-buffs .buff-pill.draft');
    assert(pill, 'HUD draft pill missing: ' + (document.getElementById('hud-buffs') || {}).innerHTML);
    assert(pill.textContent.includes('尾流加速'), 'HUD draft pill text wrong: ' + pill.textContent);
    out.playerDraft = {
      dz: +(lead.z - p.z).toFixed(2), charge: +p.draftCharge.toFixed(3), draftT: +p.draftT.toFixed(2),
      speed: +p.speed.toFixed(2), speedMax: p.spec.speedMax, pill: pill.textContent.trim(),
    };
    // AI trailing behind the player also activates ai.drafting.
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    const chaser = G.ais.find(a => a.tier === 0);
    H.resetAI(chaser, 985, 0, 30);
    chaser.preferSide = 1;
    p.z = 1000; p.lat = 0; p.speed = 46; p.invuln = 999;
    dbg.INPUT.keys = { KeyW: true };
    dbg.sim(0.4);
    assert(chaser.drafting === true, 'AI drafting did not activate: charge=' + chaser.draftCharge + ' dz=' + (chaser.z - p.z));
    assert(chaser.draftCharge >= 0.35, 'AI draftCharge below threshold: ' + chaser.draftCharge);
    assert(chaser.draftT > 0, 'AI draftT not set: ' + chaser.draftT);
    out.aiDraft = {
      dz: +(chaser.z - p.z).toFixed(2), charge: +chaser.draftCharge.toFixed(3),
      draftT: +chaser.draftT.toFixed(2), speed: +chaser.speed.toFixed(2),
    };
    return out;
  })()`);
  console.log('drafting:', JSON.stringify(drafting));

  // -------------------------------------------------------------------------
  // C. AI crash & respawn + single Boss bounty + no respawn for crashTimer=0
  // -------------------------------------------------------------------------
  const crashRespawn = await page.eval(`(async () => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};

    // Step single 60Hz frames until the kick lands and knocks the target down.
    // updateAI decrements crashTimer once in that same frame, so add 1/60 back to
    // recover the exact value knockOffAI set (2.4..2.8).
    const strikeUntilDown = (ai) => {
      dbg.attack(1);
      for (let k = 0; k < 60; k++) {
        dbg.sim(1 / 60);
        if (!ai.alive) return ai.crashTimer + 1 / 60;
      }
      throw new Error('kick did not knock down target ' + ai.name);
    };

    // --- Regular AI knockdown + marker + respawn ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    let p = H.prepPlayer(G.player);
    const reg = G.ais.find(a => a.tier <= 1 && !a.boss);
    const regIdx = G.ais.indexOf(reg);
    H.resetAI(reg, 1001.5, 1.2, 0);
    reg.stunT = 5; reg.health = 1;
    p.z = 1000; p.lat = 0; p.speed = 0; p.combo = 0;
    const regCrashTimer = strikeUntilDown(reg);
    assert(reg.alive === false, 'regular AI should be knocked down');
    assert(regCrashTimer >= 2.4 && regCrashTimer <= 2.8, 'regular AI crashTimer out of [2.4,2.8]: ' + regCrashTimer);
    await H.frames(2);
    const downReg = H.marker(regIdx);
    assert(downReg && /\\bdown\\b/.test(downReg.cls), 'regular AI progress marker not .down: ' + JSON.stringify(downReg));
    assert(downReg.display !== 'none', 'downed marker hidden');
    dbg.sim(3.0);
    assert(reg.alive === true, 'regular AI did not respawn after ~3s');
    assert(reg.invuln > 0, 'respawned AI invuln not set: ' + reg.invuln);
    const expectedRegHp = Math.round(reg.healthMax * 0.65);
    assert(Math.abs(reg.health - expectedRegHp) <= 1, 'respawned AI health expected ~65% (' + expectedRegHp + '), got ' + reg.health);
    assert(reg.respawns === 1, 'respawn count expected 1, got ' + reg.respawns);
    await H.frames(2);
    const upReg = H.marker(regIdx);
    assert(upReg && !/\\bdown\\b/.test(upReg.cls), 'respawned AI marker still .down: ' + JSON.stringify(upReg));
    out.regular = {
      crashTimer: +regCrashTimer.toFixed(2), respawnedHp: reg.health, healthMax: reg.healthMax,
      expectedHp: expectedRegHp, invuln: +reg.invuln.toFixed(2), respawns: reg.respawns,
      markerDown: true, markerCleared: true,
    };

    // --- Boss knockdown: marker, respawn, +2200 once ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    const boss = G.ais.find(a => a.boss);
    const bossIdx = G.ais.indexOf(boss);
    H.resetAI(boss, 1001.5, 1.2, 0);
    boss.stunT = 5; boss.health = 1;
    p.z = 1000; p.lat = 0; p.speed = 0; p.combo = 0;
    const combat0 = G.score.combat;
    const bossCrashTimer = strikeUntilDown(boss);
    const afterFirst = {
      alive: boss.alive, crashTimer: bossCrashTimer,
      combatDelta: G.score.combat - combat0,
      bossDefeated: G.stats.bossDefeated, claimed: G.bossBountyClaimed,
      takedowns: G.stats.takedowns, combo: p.combo,
    };
    assert(afterFirst.alive === false, 'boss should be knocked down');
    assert(afterFirst.crashTimer >= 2.4 && afterFirst.crashTimer <= 2.8, 'boss crashTimer out of [2.4,2.8]: ' + afterFirst.crashTimer);
    assert(afterFirst.bossDefeated === true, 'bossDefeated not set on first boss takedown');
    assert(afterFirst.claimed === true, 'bossBountyClaimed not set on first boss takedown');
    assert(afterFirst.combatDelta >= 2200, 'first boss takedown did not award >= 2200: delta=' + afterFirst.combatDelta);
    await H.frames(2);
    const downBoss = H.marker(bossIdx);
    assert(downBoss && /\\bdown\\b/.test(downBoss.cls), 'boss marker not .down: ' + JSON.stringify(downBoss));
    dbg.sim(3.0);
    assert(boss.alive === true, 'boss did not respawn after ~3s');
    assert(boss.invuln > 0, 'respawned boss invuln not set: ' + boss.invuln);
    const expectedBossHp = Math.round(boss.healthMax * 0.65);
    const bossRespawnHp = boss.health, bossRespawnInvuln = boss.invuln;
    assert(Math.abs(boss.health - expectedBossHp) <= 1, 'respawned boss health expected ~65% (' + expectedBossHp + '), got ' + boss.health);
    // second takedown with identical setup/combo state; compare score deltas
    H.resetAI(boss, 1001.5, 1.2, 0);
    boss.stunT = 5; boss.health = 1;
    boss.respawns = 1; boss.invuln = 0;
    p.z = 1000; p.lat = 0; p.speed = 0; p.combo = 0; p.comboTime = 0; p.attackAnim = null; p.attackCooldown = 0;
    const combat1 = G.score.combat;
    const defBefore2 = G.stats.bossDefeated;
    strikeUntilDown(boss);
    const secondDelta = G.score.combat - combat1;
    assert(boss.alive === false, 'boss should be knocked down a second time');
    assert(secondDelta > 0, 'second boss takedown recorded no combat score at all');
    assert(afterFirst.combatDelta - secondDelta === 2200, 'boss bounty not paid exactly once: firstDelta=' + afterFirst.combatDelta + ' secondDelta=' + secondDelta + ' diff=' + (afterFirst.combatDelta - secondDelta));
    assert(G.stats.bossDefeated === true && defBefore2 === true, 'bossDefeated should stay true');
    out.boss = {
      firstDelta: afterFirst.combatDelta, secondDelta, uniqueBounty: afterFirst.combatDelta - secondDelta,
      crashTimer: +afterFirst.crashTimer.toFixed(2), respawnedHp: bossRespawnHp, healthMax: boss.healthMax,
      respawnInvuln: +bossRespawnInvuln.toFixed(2), bossDefeated: G.stats.bossDefeated, markerDown: true,
    };

    // --- Debug-killed AIs (crashTimer === 0, ?boss=1 style) never respawn ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    const dbgKilled = G.ais[0];
    dbgKilled.alive = false; dbgKilled.crashTimer = 0; dbgKilled.z = 1008; dbgKilled.finished = false;
    dbg.sim(3.2);
    assert(dbgKilled.alive === false, 'debug-killed AI respawned with crashTimer=0');
    // all non-boss AIs debug-killed like ?boss=1, boss parked alive
    for (const ai of G.ais) if (!ai.boss) { ai.alive = false; ai.crashTimer = 0; }
    const dbgBoss = G.ais.find(a => a.boss);
    H.resetAI(dbgBoss, 1020, 0, 0); dbgBoss.alive = true; dbgBoss.crashTimer = 0;
    dbg.sim(3.2);
    assert(G.ais.filter(a => !a.boss).every(a => a.alive === false), 'debug-killed pack members respawned');
    out.debugKill = { singleStillDead: true, packStillDead: true };

    return out;
  })()`);
  console.log('crashRespawn:', JSON.stringify(crashRespawn));

  // -------------------------------------------------------------------------
  // C2. Round-2 respawn caps & Boss one-time recall
  // -------------------------------------------------------------------------
  const respawnCaps = await page.eval(`(() => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};

    const revivePreserve = (ai, z = 1001.5, lat = 1.2) => {
      ai.alive = true; ai.finished = false; ai.finishOrder = 0; ai.finishTime = 0;
      ai.crashTimer = 0; ai.invuln = 0; ai.health = 1; ai.stunT = 5; ai.hitFlinch = 0;
      ai.z = z; ai.lat = lat; ai.latVel = 0; ai.speed = 0; ai.lean = 0; ai.steerVis = 0;
      ai.cooldown = 1e6; ai.envCd = 1e6; ai.nitroCd = 1e6; ai.atk = null; ai.attackAnim = null;
      ai.lightningSlowT = 0; ai.lightningRes = 0; ai.lightningResT = 0;
      ai.nitroT = 0; ai.nitroKind = ''; ai.boosting = false;
      ai.reinforceT = 0; ai.reinforceTarget = null; ai.replyDelay = 0; ai.replyTone = '';
      ai.bubbleT = 0; ai.bubbleText = ''; ai.bubbleTone = ''; ai.bubbleMaxT = 0;
      ai.draftCharge = 0; ai.draftT = 0; ai.drafting = false;
      ai.blockChance = 0; ai.blocking = false; ai.cruiseLat = lat; ai.cruiseTimer = 1e6;
      return ai;
    };
    const prepAttacker = (p) => {
      p.alive = true; p.crashTimer = 0; p.finished = false; p.invuln = 999;
      p.z = 1000; p.lat = 0; p.speed = 0; p.latVel = 0; p.lean = 0; p.steerVis = 0;
      p.blocking = false; p.blockT = 0; p.parryLock = 0; p.attackAnim = null; p.attackCooldown = 0;
      p.hitFlinch = 0; p.combo = 0; p.comboTime = 0; p.stunT = 0; p.guard = p.guardMax;
      p.boosting = false; p._wasBoost = false; p.itemSlot = null; p.shieldT = 0; p.ramT = 0;
      p.weaponCharges = 0; p.weaponT = 0; p.empSlowT = 0; p.lightningSlowT = 0;
      p.lightningRes = 0; p.lightningResT = 0; p.health = p.maxHealth;
      p.draftCharge = 0; p.draftT = 0; p.drafting = false; p._wasDraft = false;
      return p;
    };
    const strikeUntilDown = (ai) => {
      dbg.attack(1);
      for (let k = 0; k < 80; k++) {
        dbg.sim(1 / 60);
        if (!ai.alive) return true;
      }
      throw new Error('kick did not knock down ' + ai.name + ' alive=' + ai.alive + ' hp=' + ai.health + ' stun=' + ai.stunT);
    };

    // --- Short map (neon, 6320m): tier 0-1 cap 1, tier 2-4 cap 2 ---
    document.querySelector('#map-select .map-card[data-map-id="neon"]').click();
    assert(dbg.mapInfo().id === 'neon' && dbg.mapInfo().length === 6320, 'neon map not active: ' + JSON.stringify(dbg.mapInfo()));
    const neonLow = G.ais.find(a => a.tier <= 1 && !a.boss);
    const neonMid = G.ais.find(a => a.tier === 2 && !a.boss);
    const neonHigh = G.ais.find(a => a.tier === 3 && !a.boss);
    const neonBoss = G.ais.find(a => a.boss);
    assert(neonLow && neonMid && neonHigh && neonBoss, 'neon roster missing tier samples');
    assert(dbg.maxRespawnsForAI(neonLow) === 1, 'neon tier0-1 max respawns expected 1, got ' + dbg.maxRespawnsForAI(neonLow));
    assert(dbg.maxRespawnsForAI(neonMid) === 2, 'neon tier2 max respawns expected 2, got ' + dbg.maxRespawnsForAI(neonMid));
    assert(dbg.maxRespawnsForAI(neonHigh) === 2, 'neon tier3 max respawns expected 2, got ' + dbg.maxRespawnsForAI(neonHigh));
    assert(dbg.maxRespawnsForAI(neonBoss) === 2, 'neon tier4 max respawns expected 2, got ' + dbg.maxRespawnsForAI(neonBoss));
    out.neonCaps = { low: dbg.maxRespawnsForAI(neonLow), tier2: dbg.maxRespawnsForAI(neonMid), elite: dbg.maxRespawnsForAI(neonHigh), boss: dbg.maxRespawnsForAI(neonBoss) };

    // Full elimination sequence for neon tier 0-1: 1 respawn then permanent elimination.
    H.resetRace(); H.parkAIs(); H.clearWorld();
    let p = H.prepPlayer(G.player);
    let low = G.ais.find(a => a.tier <= 1 && !a.boss);
    H.resetAI(low, 1001.5, 1.2, 0);
    revivePreserve(low); prepAttacker(p);
    strikeUntilDown(low);
    assert(low.alive === false && low.eliminated === false, 'neon low AI should downed with respawn pending: ' + JSON.stringify({ alive: low.alive, elim: low.eliminated, timer: low.crashTimer }));
    assert(low.crashTimer >= 2.4 && low.crashTimer <= 2.8, 'neon low AI crashTimer out of range: ' + low.crashTimer);
    prepAttacker(p); dbg.sim(3.2);
    assert(low.alive === true && low.eliminated === false && low.respawns === 1, 'neon low AI should respawn once: ' + JSON.stringify({ alive: low.alive, respawns: low.respawns }));
    revivePreserve(low); prepAttacker(p);
    strikeUntilDown(low);
    assert(low.alive === false && low.eliminated === true && low.crashTimer === 0, 'neon low AI should be eliminated after exhausting respawns: ' + JSON.stringify({ alive: low.alive, elim: low.eliminated, timer: low.crashTimer, respawns: low.respawns }));
    prepAttacker(p); dbg.sim(3.6);
    assert(low.alive === false && low.eliminated === true && low.crashTimer === 0, 'eliminated neon low AI auto-respawned after 3.6s');
    out.neonLowElim = { respawns: low.respawns, eliminated: low.eliminated, crashTimer: low.crashTimer };

    // Full elimination sequence for neon tier 2: 2 respawns then permanent elimination.
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    let mid = G.ais.find(a => a.tier === 2 && !a.boss);
    H.resetAI(mid, 1001.5, 1.2, 0); revivePreserve(mid); prepAttacker(p);
    strikeUntilDown(mid);
    assert(mid.alive === false && mid.eliminated === false && mid.crashTimer > 0, 'neon tier2 first knockdown should be respawn-pending');
    prepAttacker(p); dbg.sim(3.2);
    assert(mid.alive === true && mid.eliminated === false && mid.respawns === 1, 'neon tier2 first respawn mismatch: ' + JSON.stringify({ alive: mid.alive, respawns: mid.respawns }));
    revivePreserve(mid); prepAttacker(p); strikeUntilDown(mid);
    assert(mid.alive === false && mid.eliminated === false && mid.crashTimer > 0, 'neon tier2 second knockdown should still be respawn-pending');
    prepAttacker(p); dbg.sim(3.2);
    assert(mid.alive === true && mid.eliminated === false && mid.respawns === 2, 'neon tier2 second respawn mismatch: ' + JSON.stringify({ alive: mid.alive, respawns: mid.respawns }));
    revivePreserve(mid); prepAttacker(p); strikeUntilDown(mid);
    assert(mid.alive === false && mid.eliminated === true && mid.crashTimer === 0, 'neon tier2 should be eliminated after 2 respawns: ' + JSON.stringify({ alive: mid.alive, elim: mid.eliminated, timer: mid.crashTimer, respawns: mid.respawns }));
    prepAttacker(p); dbg.sim(3.6);
    assert(mid.alive === false && mid.eliminated === true, 'eliminated neon tier2 AI auto-respawned after 3.6s');
    out.neonMidElim = { respawns: mid.respawns, eliminated: mid.eliminated, crashTimer: mid.crashTimer };

    // --- Long map (chixiu, 12000m): tier 0-1 cap 2, tier 2-4 cap 3 ---
    document.getElementById('btn-pause-quit').click();
    assert(G.state === 'title', 'pause-quit did not return to title: ' + G.state);
    document.querySelector('#map-select .map-card[data-map-id="chixiu"]').click();
    assert(dbg.mapInfo().id === 'chixiu' && dbg.mapInfo().length === 12000, 'chixiu map not active: ' + JSON.stringify(dbg.mapInfo()));
    const cLow = G.ais.find(a => a.tier <= 1 && !a.boss);
    const cMid = G.ais.find(a => a.tier === 2 && !a.boss);
    const cHigh = G.ais.find(a => a.tier === 3 && !a.boss);
    const cBoss = G.ais.find(a => a.boss);
    assert(cLow && cMid && cHigh && cBoss, 'chixiu roster missing tier samples');
    assert(dbg.maxRespawnsForAI(cLow) === 2, 'chixiu tier0-1 max respawns expected 2, got ' + dbg.maxRespawnsForAI(cLow));
    assert(dbg.maxRespawnsForAI(cMid) === 3, 'chixiu tier2 max respawns expected 3, got ' + dbg.maxRespawnsForAI(cMid));
    assert(dbg.maxRespawnsForAI(cHigh) === 3, 'chixiu tier3 max respawns expected 3, got ' + dbg.maxRespawnsForAI(cHigh));
    assert(dbg.maxRespawnsForAI(cBoss) === 3, 'chixiu tier4 max respawns expected 3, got ' + dbg.maxRespawnsForAI(cBoss));
    out.chixiuCaps = { low: dbg.maxRespawnsForAI(cLow), tier2: dbg.maxRespawnsForAI(cMid), elite: dbg.maxRespawnsForAI(cHigh), boss: dbg.maxRespawnsForAI(cBoss) };

    // Long-map low tier full sequence: 2 respawns, then elimination (no auto-respawn).
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    low = G.ais.find(a => a.tier <= 1 && !a.boss);
    H.resetAI(low, 1001.5, 1.2, 0); revivePreserve(low); prepAttacker(p);
    strikeUntilDown(low);
    assert(low.alive === false && low.eliminated === false && low.crashTimer > 0, 'chixiu low first knockdown should be respawn-pending');
    prepAttacker(p); dbg.sim(3.2);
    assert(low.alive === true && low.respawns === 1 && low.eliminated === false, 'chixiu low first respawn mismatch: ' + JSON.stringify({ alive: low.alive, respawns: low.respawns }));
    revivePreserve(low); prepAttacker(p); strikeUntilDown(low);
    assert(low.alive === false && low.eliminated === false && low.crashTimer > 0, 'chixiu low second knockdown should still be respawn-pending');
    prepAttacker(p); dbg.sim(3.2);
    assert(low.alive === true && low.respawns === 2 && low.eliminated === false, 'chixiu low second respawn mismatch: ' + JSON.stringify({ alive: low.alive, respawns: low.respawns }));
    revivePreserve(low); prepAttacker(p); strikeUntilDown(low);
    assert(low.alive === false && low.eliminated === true && low.crashTimer === 0, 'chixiu low should be eliminated after 2 respawns: ' + JSON.stringify({ alive: low.alive, elim: low.eliminated, timer: low.crashTimer, respawns: low.respawns }));
    prepAttacker(p); dbg.sim(3.6);
    assert(low.alive === false && low.eliminated === true, 'eliminated chixiu low AI auto-respawned after 3.6s');
    out.chixiuLowElim = { respawns: low.respawns, eliminated: low.eliminated, crashTimer: low.crashTimer };

    // Return to neon for summon recall tests.
    document.getElementById('btn-pause-quit').click();
    assert(G.state === 'title', 'pause-quit (chixiu) did not return to title: ' + G.state);
    document.querySelector('#map-select .map-card[data-map-id="neon"]').click();
    assert(dbg.mapInfo().id === 'neon' && dbg.mapInfo().length === 6320, 'did not return to neon');

    // --- Elite summon NEVER recalls eliminated AIs; Boss summon recalls once ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1500; p.lat = 0; p.speed = 0; p.invuln = 999;
    const elite = G.ais.find(a => a.tier === 3 && !a.boss);
    const boss = G.ais.find(a => a.boss);
    const c = G.ais.find(a => a.tier === 0 && !a.boss);
    assert(elite && boss && c, 'neon roster missing elite/boss/low for recall test');
    const cap = dbg.maxRespawnsForAI(c);
    H.resetAI(elite, p.z - 10, 0, 40); elite.summonCd = 1e6; elite.summonCount = 0; elite.health = elite.healthMax;
    H.resetAI(boss, p.z - 12, 0, 40); boss.summonCd = 1e6; boss.summonCount = 0; boss.health = boss.healthMax;
    c.alive = false; c.crashTimer = 0; c.eliminated = true; c.respawns = cap; c.bossRecallUsed = false; c.finished = false; c.reinforceT = 0; c.z = p.z - 120; c.lat = 0;
    const eliteRecall = dbg.triggerAISummon(elite, p, 'angry');
    assert(eliteRecall === false, 'elite summon should have no eligible riders, got ' + eliteRecall);
    assert(elite.summonCount === 0, 'elite summons incremented on recall attempt: ' + elite.summonCount);
    assert(c.alive === false && c.eliminated === true && c.bossRecallUsed === false, 'elite summon recalled eliminated AI: ' + JSON.stringify({ alive: c.alive, elim: c.eliminated, recall: c.bossRecallUsed }));
    out.eliteNoRecall = { alive: c.alive, eliminated: c.eliminated, bossRecallUsed: c.bossRecallUsed };

    boss.z = p.z - 12; boss.health = boss.healthMax; boss.summonCd = 1e6;
    const bossRecall = dbg.triggerAISummon(boss, p, 'boss');
    assert(bossRecall === true, 'boss summon should recall eliminated low-tier AI once');
    assert(c.alive === true && c.eliminated === false, 'boss recall did not revive eliminated AI: ' + JSON.stringify({ alive: c.alive, elim: c.eliminated }));
    assert(c.bossRecallUsed === true, 'bossRecallUsed not set on recalled AI: ' + c.bossRecallUsed);
    assert(c.respawns === cap, 'boss recall must not increment respawns: ' + c.respawns + ' cap=' + cap);
    assert(c.invuln > 0, 'boss recalled AI invuln not set: ' + c.invuln);
    const expectedRecallHp = Math.round(c.healthMax * 0.70);
    assert(Math.abs(c.health - expectedRecallHp) <= 1, 'boss recalled AI hp expected ' + expectedRecallHp + ', got ' + c.health);
    assert(c.reinforceT > 0 && c.reinforceTarget === p, 'boss recalled AI reinforce fields missing');
    assert(boss.summonCount === 1, 'boss summonCount expected 1, got ' + boss.summonCount);
    const afterRecall = { respawns: c.respawns, hp: c.health, invuln: +c.invuln.toFixed(2), bossRecallUsed: c.bossRecallUsed, reinforceT: +c.reinforceT.toFixed(2) };

    // Knock the recalled AI down again: no respawns left -> permanent elimination.
    revivePreserve(c); prepAttacker(p);
    strikeUntilDown(c);
    assert(c.alive === false && c.eliminated === true && c.crashTimer === 0, 'recalled AI should be permanently eliminated on second knockdown: ' + JSON.stringify({ alive: c.alive, elim: c.eliminated, timer: c.crashTimer, respawns: c.respawns }));
    assert(c.bossRecallUsed === true, 'bossRecallUsed reset after second knockdown');
    prepAttacker(p); dbg.sim(3.6);
    assert(c.alive === false && c.eliminated === true, 'eliminated recalled AI auto-respawned after 3.6s');
    // Boss cannot recall the same rider a second time.
    boss.z = p.z - 12; boss.health = boss.healthMax; boss.summonCd = 1e6; boss.summonCount = 1;
    const secondRecall = dbg.triggerAISummon(boss, p, 'boss');
    assert(secondRecall === false, 'boss recalled an already-recalled AI a second time: ' + secondRecall);
    assert(c.alive === false && c.eliminated === true, 'second recall revived eliminated AI: ' + JSON.stringify({ alive: c.alive, elim: c.eliminated }));
    out.bossRecall = Object.assign(afterRecall, { secondKnockdownEliminated: c.eliminated, secondRecallBlocked: secondRecall === false, finalAlive: c.alive });
    return out;
  })()`);
  console.log('respawnCaps:', JSON.stringify(respawnCaps));

  // -------------------------------------------------------------------------
  // D. Elite/Boss summoning + speech bubbles (on-tag/radio) + reply bubbles
  // -------------------------------------------------------------------------
  const summon = await page.eval(`(() => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};
    const lowTierPool = () => G.ais.filter(a => a.tier <= 2 && !a.boss);

    // --- Elite summon ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    let p = H.prepPlayer(G.player);
    p.z = 1500; p.lat = 0; p.speed = 46; p.invuln = 999;
    dbg.INPUT.keys = { KeyW: true };
    const elite = G.ais.find(a => a.tier === 3 && !a.boss);
    H.parkAIs();
    H.resetAI(elite, 1485, 0, 40);
    elite.wasAhead = true; elite.summonCd = 0; elite.summonCount = 0; elite.nitroCd = 1e6; elite.duelT = 0;
    G.summonGlobalCd = 0;
    const lows = lowTierPool();
    assert(lows.length >= 4, 'need >=4 low-tier AIs on neon');
    // c0 far behind (will be relocated), c1 70m behind (valid), c2 30m behind, c3 parked dead
    H.resetAI(lows[0], p.z - 150, 0, 40);
    H.resetAI(lows[1], p.z - 70, 0, 40);
    H.resetAI(lows[2], p.z - 30, 0, 40);
    lows[3].alive = false; lows[3].crashTimer = 0;
    const beforeElite = { summonCount: elite.summonCount, bubbleId: elite.bubbleId };
    dbg.sim(1 / 60);
    assert(elite.summonCount === beforeElite.summonCount + 1, 'elite summonCount did not increment: ' + elite.summonCount);
    assert(elite.bubbleText && elite.bubbleTone && elite.bubbleT > 0 && elite.bubbleMaxT > 0 && elite.bubbleId > beforeElite.bubbleId,
      'elite summon bubble fields missing: ' + JSON.stringify({ t: elite.bubbleText, tone: elite.bubbleTone, bt: elite.bubbleT, id: elite.bubbleId }));
    const eliteBubble0 = { text: elite.bubbleText, tone: elite.bubbleTone, t: +elite.bubbleT.toFixed(2), maxT: elite.bubbleMaxT };
    const summoned = G.ais.filter(a => a.reinforceT > 0);
    assert(summoned.length >= 1 && summoned.length <= 2, 'unexpected elite summon count: ' + summoned.length);
    const spawnBehind = new Map();
    for (const c of summoned) {
      assert(c.tier <= 2 && !c.boss, 'summoned rider is elite/boss: tier=' + c.tier + ' boss=' + c.boss);
      assert(c.nitroKind === 'summon', 'summoned rider nitroKind expected summon, got ' + c.nitroKind);
      assert(c.reinforceT > 0, 'summoned rider reinforceT not set');
      assert(c.reinforceTarget === p, 'summoned rider reinforceTarget not anchor');
      const behind = p.z - c.z;
      assert(behind >= 50 && behind <= 90, 'summoned rider behind anchor expected 50-90m, got ' + behind);
      spawnBehind.set(c.id, +behind.toFixed(1));
      assert(c.boosting === true, 'summoned rider not boosting');
      assert(c.replyDelay > 0, 'summoned rider replyDelay not set: ' + c.replyDelay);
      assert(c.tier <= 2 && !c.boss, 'summoned tier/boss invariant');
    }
    const eliteSummonedIds = summoned.map(c => c.id);
    // Replies fire after replyDelay
    const replied = new Map();
    for (let k = 0; k < 15; k++) {
      dbg.sim(0.1);
      for (const c of summoned) {
        if (c.bubbleTone === 'reply' && c.bubbleT > 0 && c.bubbleText && !replied.has(c.id)) replied.set(c.id, { text: c.bubbleText, t: +c.bubbleT.toFixed(2) });
      }
    }
    for (const c of summoned) {
      assert(replied.has(c.id), 'summoned rider #' + c.id + ' never fired reply bubble');
      assert(dbg.aiDialogue.neon.reply.includes(replied.get(c.id).text), 'reply bubble text not from neon reply bank: ' + replied.get(c.id).text);
    }
    out.elite = {
      summonCount: elite.summonCount, bubble: eliteBubble0,
      summoned: summoned.map(c => ({ id: c.id, tier: c.tier, spawnBehind: spawnBehind.get(c.id), nitroKind: c.nitroKind, reply: replied.get(c.id) })),
    };
    // elite at cap does not summon again
    const eCap = dbg.maxSummonsForAI(elite);
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player); p.z = 1500; p.lat = 0; p.speed = 46; p.invuln = 999;
    dbg.INPUT.keys = { KeyW: true };
    const elite2 = G.ais.find(a => a.tier === 3 && !a.boss);
    H.parkAIs(); H.resetAI(elite2, 1485, 0, 40);
    elite2.wasAhead = true; elite2.summonCd = 0; elite2.summonCount = eCap; elite2.nitroCd = 1e6;
    G.summonGlobalCd = 0;
    for (const c of lowTierPool().slice(0, 3)) H.resetAI(c, p.z - 120, 0, 40);
    const capBubbleBefore = elite2.bubbleId;
    dbg.sim(1 / 60);
    assert(elite2.summonCount === eCap, 'elite summoned past cap: ' + elite2.summonCount + ' cap=' + eCap);
    assert(elite2.bubbleId === capBubbleBefore, 'elite spoke/summoned at cap');
    out.elite.cap = eCap;

    // --- Boss summon ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player); p.z = 1500; p.lat = 0; p.speed = 46; p.invuln = 999;
    dbg.INPUT.keys = { KeyW: true };
    const boss = G.ais.find(a => a.boss);
    H.parkAIs(); H.resetAI(boss, 1485, 0, 40);
    boss.wasAhead = true; boss.summonCd = 0; boss.summonCount = 0; boss.nitroCd = 1e6; boss.duelT = 0; boss.health = boss.healthMax;
    G.summonGlobalCd = 0;
    const lowB = lowTierPool();
    H.resetAI(lowB[0], p.z - 200, 0, 40);
    H.resetAI(lowB[1], p.z - 190, 0, 40);
    H.resetAI(lowB[2], p.z - 180, 0, 40);
    const beforeBoss = boss.bubbleId;
    dbg.sim(1 / 60);
    assert(boss.summonCount === 1, 'boss summonCount expected 1, got ' + boss.summonCount);
    assert(boss.bubbleText && boss.bubbleTone && boss.bubbleT > 0 && boss.bubbleMaxT > 0 && boss.bubbleId > beforeBoss, 'boss summon bubble missing');
    const bossSummoned = G.ais.filter(a => a.reinforceT > 0);
    assert(bossSummoned.length === 3, 'boss expected to summon 3 riders, got ' + bossSummoned.length);
    for (const c of bossSummoned) {
      assert(c.tier <= 2 && !c.boss, 'boss summoned an elite/boss: tier=' + c.tier + ' boss=' + c.boss);
      assert(c.nitroKind === 'summon', 'boss-summoned rider nitroKind expected summon, got ' + c.nitroKind);
      const behind = p.z - c.z;
      assert(behind >= 50 && behind <= 90, 'boss-summoned rider behind expected 50-90m, got ' + behind);
      assert(c.reinforceT > 0, 'boss-summoned rider reinforceT missing');
    }
    assert(!G.ais.some(a => a !== boss && a.tier >= 3 && a.reinforceT > 0), 'elite was marked reinforcing by boss summon');
    out.boss = {
      summonCount: boss.summonCount, bubble: { text: boss.bubbleText, tone: boss.bubbleTone },
      summoned: bossSummoned.map(c => ({ id: c.id, tier: c.tier, behind: +(p.z - c.z).toFixed(1), nitroKind: c.nitroKind })),
    };
    return out;
  })()`);
  console.log('summon:', JSON.stringify(summon));

  // -------------------------------------------------------------------------
  // D2. Speech bubbles UI: on-tag + windup clears .et-alert; offscreen radio cap
  // -------------------------------------------------------------------------
  const bubblesUi = await page.eval(`(async () => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    // Poll predicates under real rAF frames so CSS transitions settle deterministically.
    const settle = async (pred, tries = 100) => {
      for (let i = 0; i < tries; i++) {
        if (pred()) return true;
        await H.frames(1);
        await H.sleep(16);
      }
      return pred();
    };
    const letTransitionFinish = async () => {
      for (let i = 0; i < 12; i++) { await H.frames(1); await H.sleep(16); }
    };
    H.resetRace(); H.parkAIs(); H.clearWorld();
    const p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 0; p.invuln = 999;
    const ai = G.ais.find(a => a.tier <= 2);
    const idx = G.ais.indexOf(ai);
    H.resetAI(ai, 1010, 0, 0);
    ai.bubbleText = '赤龙会办事，您瞧好吧！';
    ai.bubbleTone = 'angry'; ai.bubbleT = 3; ai.bubbleMaxT = 3; ai.bubbleId = 501;
    await H.frames(3);
    const tag = document.querySelectorAll('#world-ui .etag')[idx];
    assert(tag, 'missing on-screen etag for AI #' + idx);
    assert(tag.classList.contains('on'), 'etag not .on: ' + tag.className);
    assert(tag.classList.contains('speaking'), 'etag not .speaking: ' + tag.className);
    assert(tag.classList.contains('tone-angry'), 'etag missing tone-angry: ' + tag.className);
    const bubble = tag.querySelector('.et-bubble');
    const span = bubble.querySelector('span');
    assert(span.textContent === ai.bubbleText, 'on-tag bubble text mismatch: ' + span.textContent);
    assert(await settle(() => getComputedStyle(bubble).opacity > 0.85), 'on-tag bubble not visible: opacity=' + getComputedStyle(bubble).opacity);
    await letTransitionFinish();
    const alert = tag.querySelector('.et-alert');
    assert(getComputedStyle(alert).display === 'none', 'et-alert should be hidden without windup');
    const bubbleRectNormal = bubble.getBoundingClientRect();
    const onTagSpeaking = { text: span.textContent, cls: tag.className, opacity: getComputedStyle(bubble).opacity, top: +bubbleRectNormal.top.toFixed(1) };
    // Trigger windup while speaking: .et-alert shows and bubble clears it.
    ai.atk = { t: 0.05, windupT: 0.5, def: { label: '重拳', dmg: 13, hyper: false } };
    await H.frames(2);
    assert(await settle(() => {
      if (!(tag.classList.contains('windup') && getComputedStyle(alert).display === 'flex')) return false;
      return bubble.getBoundingClientRect().bottom <= alert.getBoundingClientRect().top + 0.5;
    }), 'windup alert did not appear/clear bubble: cls=' + tag.className + ' alert=' + getComputedStyle(alert).display + ' bubbleBottom=' + bubble.getBoundingClientRect().bottom.toFixed(1) + ' alertTop=' + alert.getBoundingClientRect().top.toFixed(1));
    await letTransitionFinish();
    assert(tag.classList.contains('windup'), 'etag missing .windup: ' + tag.className);
    assert(tag.classList.contains('speaking'), 'etag lost .speaking during windup: ' + tag.className);
    assert(getComputedStyle(alert).display === 'flex', 'et-alert not shown during windup: ' + getComputedStyle(alert).display);
    assert(alert.querySelector('em').textContent.includes('重拳'), 'et-alert label wrong: ' + alert.querySelector('em').textContent);
    const bubbleRectWindup = bubble.getBoundingClientRect();
    const alertRect = alert.getBoundingClientRect();
    assert(bubbleRectWindup.bottom <= alertRect.top + 0.5, 'speech bubble overlaps .et-alert during windup: bubble.bottom=' + bubbleRectWindup.bottom.toFixed(1) + ' alert.top=' + alertRect.top.toFixed(1));
    assert(bubbleRectWindup.top < bubbleRectNormal.top - 1, 'bubble did not move up to clear alert: normal.top=' + bubbleRectNormal.top.toFixed(1) + ' windup.top=' + bubbleRectWindup.top.toFixed(1));
    const onTagWindup = { cls: tag.className, alertDisplay: getComputedStyle(alert).display, alertLabel: alert.querySelector('em').textContent, bubbleBottom: +bubbleRectWindup.bottom.toFixed(1), alertTop: +alertRect.top.toFixed(1), gap: +(alertRect.top - bubbleRectWindup.bottom).toFixed(1), windupTop: +bubbleRectWindup.top.toFixed(1) };
    // Long themed boss line while winding up must also clear .et-alert (two-line bubble).
    const longLine = dbg.aiDialogue.neon.boss[0];
    assert(longLine.length > 15, 'expected a long boss line for long-bubble test');
    ai.atk = { t: 0.05, windupT: 0.5, def: { label: '赤龙灭世', dmg: 28, hyper: true } };
    ai.bubbleText = longLine; ai.bubbleTone = 'boss'; ai.bubbleT = 3; ai.bubbleMaxT = 3; ai.bubbleId = 502;
    await H.frames(2);
    assert(await settle(() => {
      if (!(tag.classList.contains('speaking') && tag.classList.contains('tone-boss') && tag.classList.contains('windup') && bubble.classList.contains('long') && getComputedStyle(alert).display === 'flex')) return false;
      return bubble.getBoundingClientRect().bottom <= alert.getBoundingClientRect().top + 0.5;
    }), 'long bubble classes/alert-clear wrong: ' + tag.className);
    await letTransitionFinish();
    assert(tag.classList.contains('speaking') && tag.classList.contains('tone-boss') && tag.classList.contains('windup'), 'long bubble classes wrong: ' + tag.className);
    assert(bubble.classList.contains('long'), 'long bubble missing .long class');
    assert(getComputedStyle(alert).display === 'flex', 'et-alert not shown during long-bubble windup');
    const longBubbleRect = bubble.getBoundingClientRect();
    const longAlertRect = alert.getBoundingClientRect();
    assert(longBubbleRect.bottom <= longAlertRect.top + 0.5, 'long speech bubble overlaps .et-alert during windup: bubble.bottom=' + longBubbleRect.bottom.toFixed(1) + ' alert.top=' + longAlertRect.top.toFixed(1));
    const onTagLong = { cls: tag.className, text: span.textContent, bubbleBottom: +longBubbleRect.bottom.toFixed(1), alertTop: +longAlertRect.top.toFixed(1), gap: +(longAlertRect.top - longBubbleRect.bottom).toFixed(1) };

    // restore / clear
    ai.atk = null; ai.bubbleT = 0; ai.bubbleText = ''; ai.bubbleTone = '';
    await H.frames(2);
    assert(!tag.classList.contains('speaking'), 'speaking class not cleared when bubble expired');
    assert(!tag.classList.contains('windup'), 'windup class not cleared when attack ended');
    assert(!tag.classList.contains('tone-boss') && !tag.classList.contains('tone-angry'), 'tone class not cleared when bubble expired: ' + tag.className);

    // Off-screen speakers -> #radio-bubbles, capped at 2 cards.
    H.resetRace(); H.parkAIs(); H.clearWorld();
    const p2 = H.prepPlayer(G.player);
    p2.z = 1000; p2.lat = 0; p2.speed = 0; p2.invuln = 999;
    const speakers = G.ais.filter(a => !a.boss && a.tier <= 2).slice(0, 3);
    assert(speakers.length === 3, 'need 3 offscreen speakers');
    const texts = ['电台呼叫一', '电台呼叫二', '电台呼叫三'];
    speakers.forEach((a, i) => {
      H.resetAI(a, 960 - i * 10, 0, 0);
      a.bubbleText = texts[i];
      a.bubbleTone = ['angry', 'fierce', 'taunt'][i];
      a.bubbleT = 3; a.bubbleMaxT = 3; a.bubbleId = 700 + i;
    });
    await H.frames(3);
    const cards = [...document.querySelectorAll('#radio-bubbles .radio-card')];
    assert(cards.length === 2, 'radio-bubbles expected 2 cards (capped), got ' + cards.length);
    const cardInfo = cards.map(c => ({
      cls: c.className, name: (c.querySelector('.radio-name') || {}).textContent || '',
      text: (c.querySelector('.radio-msg') || {}).textContent || '',
    }));
    for (const c of cardInfo) {
      assert(c.text && texts.includes(c.text), 'radio card text unexpected: ' + JSON.stringify(c));
      assert(/tone-(angry|fierce|taunt|boss|reply)/.test(c.cls), 'radio card missing tone class: ' + c.cls);
      assert(c.name, 'radio card missing speaker name');
    }
    assert(new Set(cardInfo.map(c => c.text)).size === 2, 'radio cards not two distinct speakers: ' + JSON.stringify(cardInfo));
    // Boss prioritization when offscreen too
    const boss = G.ais.find(a => a.boss);
    H.resetAI(boss, 950, 0, 0);
    boss.bubbleText = '赤龙会都听着！'; boss.bubbleTone = 'boss'; boss.bubbleT = 3; boss.bubbleMaxT = 3; boss.bubbleId = 900;
    await H.frames(3);
    const cardsBoss = [...document.querySelectorAll('#radio-bubbles .radio-card')];
    assert(cardsBoss.length === 2, 'radio cards with boss expected 2, got ' + cardsBoss.length);
    assert(cardsBoss[0].classList.contains('boss') && cardsBoss[0].classList.contains('tone-boss'), 'boss radio card not prioritized first: ' + cardsBoss[0].className);
    assert((cardsBoss[0].querySelector('.radio-msg') || {}).textContent === '赤龙会都听着！', 'boss radio card text wrong');
    // Clear all bubbles -> radio empties
    for (const a of G.ais) { a.bubbleT = 0; a.bubbleText = ''; }
    await H.frames(2);
    assert(document.querySelectorAll('#radio-bubbles .radio-card').length === 0, 'radio cards did not clear');
    return {
      onTag: { speaking: onTagSpeaking, windup: onTagWindup, longWindup: onTagLong },
      radio: { cappedCards: cards.length, cards: cardInfo, bossFirst: cardsBoss[0].className, cleared: true },
    };
  })()`);
  console.log('bubblesUi:', JSON.stringify(bubblesUi));

  // -------------------------------------------------------------------------
  // E. Final-550m guardrails & nitro counterplay (EMP, combat hit stun)
  // -------------------------------------------------------------------------
  const guardrails = await page.eval(`(() => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};
    const finishZ = dbg.mapInfo().length;
    assert(finishZ === 6320, 'expected neon FINISH_Z 6320, got ' + finishZ);

    // --- No summons inside final 550m, elite & boss ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    let p = H.prepPlayer(G.player);
    p.z = finishZ - 400; p.lat = 0; p.speed = 0; p.invuln = 999;
    const elite = G.ais.find(a => a.tier === 3 && !a.boss);
    const boss = G.ais.find(a => a.boss);
    const lows = G.ais.filter(a => a.tier <= 2 && !a.boss);
    H.parkAIs();
    H.resetAI(elite, finishZ - 420, 0, 30); elite.wasAhead = true; elite.summonCd = 0; elite.summonCount = 0; elite.nitroCd = 1e6;
    H.resetAI(boss, finishZ - 430, 0, 30); boss.wasAhead = true; boss.summonCd = 0; boss.summonCount = 0; boss.nitroCd = 1e6;
    for (const c of lows.slice(0, 3)) H.resetAI(c, finishZ - 520, 0, 30);
    G.summonGlobalCd = 0;
    assert(finishZ - p.z <= 550, 'anchor should be inside final 550m');
    dbg.sim(0.2);
    assert(elite.alive && elite.summonCount === 0, 'elite summoned inside final 550m: ' + elite.summonCount);
    assert(boss.alive && boss.summonCount === 0, 'boss summoned inside final 550m: ' + boss.summonCount);
    assert(G.ais.every(a => !(a.reinforceT > 0)), 'a rider was reinforced inside final 550m');
    out.noSummonFinal = { eliteSummonCount: elite.summonCount, bossSummonCount: boss.summonCount };

    // --- Rubber-band catch-up disabled inside final 550m ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = finishZ - 320; p.lat = 0; p.speed = 0; p.invuln = 999;
    const aiF = G.ais.find(a => a.tier === 0);
    H.resetAI(aiF, p.z - 40, 0, 0);
    aiF.speed = aiF.speedMax;
    const aiSyncF = { speed: aiF.speedMax, max: aiF.speedMax };
    dbg.sim(0.5);
    assert(aiF.alive, 'guardrail AI died unexpectedly');
    assert(aiF.speed <= aiF.speedMax + 0.01, 'rubber-band catch-up still active inside final 550m: speed=' + aiF.speed + ' > speedMax=' + aiF.speedMax);
    assert(aiF.speed >= aiF.speedMax * 0.9, 'AI should hold tier-pace speed inside final 550m: ' + aiF.speed + ' vs speedMax ' + aiF.speedMax);
    const finalSpeed = aiF.speed, finalSpeedMax = aiF.speedMax;
    // control: same setup mid-race DOES rubber-band catch-up above its final-sprint pace
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1500; p.lat = 0; p.speed = 0; p.invuln = 999;
    const aiM = G.ais.find(a => a.tier === 0);
    H.resetAI(aiM, p.z - 40, 0, 0);
    aiM.speed = aiM.speedMax;
    dbg.sim(0.5);
    assert(aiM.alive, 'control AI died unexpectedly');
    assert(aiM.speed > aiM.speedMax + 0.1, 'control mid-race catch-up did not exceed speedMax: ' + aiM.speed + ' vs ' + aiM.speedMax);
    assert(aiM.speed > finalSpeed + 0.2, 'control mid-race catch-up did not exceed final-550m pace: ' + aiM.speed + ' vs ' + finalSpeed);
    const midSpeed = aiM.speed, midSpeedMax = aiM.speedMax;
    out.rubberBand = { finalSpeed: +finalSpeed.toFixed(2), speedMaxF: finalSpeedMax, midSpeed: +midSpeed.toFixed(2), speedMaxM: midSpeedMax };

    // --- EMP interrupts active AI nitro immediately ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 30; p.invuln = 999;
    const nearAi = G.ais.find(a => a.tier >= 2 && !a.boss);
    const farAi = G.ais.find(a => a !== nearAi && a.tier <= 2 && !a.boss);
    H.resetAI(nearAi, 1008, 0, 40);
    H.resetAI(farAi, 1085, 0, 40);
    nearAi.nitroT = 3; nearAi.nitroKind = 'nitro'; nearAi.boosting = true; nearAi.nitroCd = 0;
    farAi.nitroT = 3; farAi.nitroKind = 'nitro'; farAi.boosting = true; farAi.nitroCd = 0;
    p.itemSlot = 'emp';
    const btn = document.getElementById('hud-item-btn');
    assert(btn, 'hud item button missing');
    btn.click();
    assert(p.itemSlot === null, 'EMP item slot not consumed by button click');
    assert(nearAi.nitroT === 0, 'EMP did not zero near AI nitroT immediately: ' + nearAi.nitroT);
    assert(nearAi.boosting === false, 'EMP did not clear near AI boosting immediately');
    assert(nearAi.nitroKind === '', 'EMP did not clear near AI nitroKind immediately: ' + nearAi.nitroKind);
    assert(nearAi.nitroCd >= 4.5, 'EMP did not set nitro cooldown: ' + nearAi.nitroCd);
    assert(farAi.nitroT === 3 && farAi.boosting === true, 'EMP affected out-of-range AI: ' + farAi.nitroT);
    const empImmediate = { nitroT: nearAi.nitroT, boosting: nearAi.boosting, nitroKind: nearAi.nitroKind, cooldown: +nearAi.nitroCd.toFixed(2), farNitroBefore: farAi.nitroT, farBoostingBefore: farAi.boosting };
    dbg.sim(0.1);
    assert(nearAi.nitroT === 0 && nearAi.boosting === false && nearAi.nitroKind === '', 'near AI re-triggered nitro right after EMP');
    out.emp = { immediate: empImmediate, afterSim: { nitroT: nearAi.nitroT, boosting: nearAi.boosting, cooldown: +nearAi.nitroCd.toFixed(2), farNitroT: +farAi.nitroT.toFixed(2) } };

    // --- Combat hit stun interrupts active AI nitro immediately ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 0; p.invuln = 999;
    const hitAi = G.ais.find(a => a.tier >= 2 && !a.boss);
    H.resetAI(hitAi, 1001.5, 1.2, 0);
    hitAi.nitroT = 3; hitAi.nitroKind = 'nitro'; hitAi.boosting = true; hitAi.nitroCd = 0; hitAi.blockChance = 0;
    const hpBefore = hitAi.health;
    dbg.attack(1);
    dbg.sim(0.2);
    assert(hitAi.health < hpBefore, 'combat hit did not land (hp ' + hitAi.health + ' vs ' + hpBefore + ')');
    assert(hitAi.stunT > 0, 'combat hit did not apply stun: ' + hitAi.stunT);
    assert(hitAi.nitroT === 0, 'combat hit stun did not zero AI nitroT: ' + hitAi.nitroT);
    assert(hitAi.boosting === false, 'combat hit stun did not clear AI boosting');
    assert(hitAi.nitroKind === '', 'combat hit stun did not clear AI nitroKind: ' + hitAi.nitroKind);
    assert(hitAi.nitroCd >= 4.0, 'combat hit stun did not set nitro cooldown: ' + hitAi.nitroCd);
    out.hitStun = { stunT: +hitAi.stunT.toFixed(2), nitroT: hitAi.nitroT, nitroKind: hitAi.nitroKind, boosting: hitAi.boosting, cooldown: +hitAi.nitroCd.toFixed(2), hpBefore, hpAfter: +hitAi.health.toFixed(1) };

    return out;
  })()`);
  console.log('guardrails:', JSON.stringify(guardrails));

  // -------------------------------------------------------------------------
  // G2. Round-2 global Purple Lightning: strike/slow/anti-nitro/resistance/shield/taunt
  // -------------------------------------------------------------------------
  const lightning = await page.eval(`(async () => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert, MP = dbg.MP;
    const out = {};

    // --- Strike #1 leader: formula, heavy slow, immediate AI nitro interruption ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    let p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 0; p.invuln = 999;
    const leadAi = G.ais.find(a => a.tier === 3 && !a.boss);
    assert(leadAi, 'neon roster missing elite leader');
    H.resetAI(leadAi, 1100, 0, 40);
    leadAi.health = leadAi.healthMax; leadAi.lightningRes = 0; leadAi.lightningResT = 0; leadAi.lightningSlowT = 0;
    leadAi.nitroT = 3; leadAi.nitroKind = 'nitro'; leadAi.boosting = true; leadAi.nitroCd = 0; leadAi.stunT = 0; leadAi.summonCd = 1e6;
    const hpBeforeStrike = leadAi.health;
    const strike = dbg.triggerPurpleLightning(p);
    const expectedStrikeDmg = Math.max(8, Math.round(Math.min(48, leadAi.healthMax / 3) * 1.0));
    assert(strike && strike.mode === 'strike' && strike.target === leadAi, 'lightning did not strike #1 AI leader: ' + JSON.stringify(strike && { mode: strike.mode, target: strike.target && strike.target.name }));
    assert(strike.prevStacks === 0, 'first strike prevStacks expected 0, got ' + strike.prevStacks);
    assert(strike.dmg === expectedStrikeDmg, 'strike dmg expected ' + expectedStrikeDmg + ', got ' + strike.dmg);
    assert(hpBeforeStrike - leadAi.health === expectedStrikeDmg, 'leader hp delta mismatch: ' + (hpBeforeStrike - leadAi.health));
    assert(leadAi.nitroT === 0, 'lightning strike did not zero AI nitroT immediately: ' + leadAi.nitroT);
    assert(leadAi.boosting === false, 'lightning strike did not clear AI boosting immediately: ' + leadAi.boosting);
    assert(leadAi.nitroKind === '', 'lightning strike did not clear AI nitroKind immediately: ' + leadAi.nitroKind);
    assert(leadAi.nitroCd >= 5.5, 'lightning strike nitroCd expected >= 5.5, got ' + leadAi.nitroCd);
    assert(leadAi.lightningSlowT >= 3.19, 'lightning heavy slow expected >=3.2, got ' + leadAi.lightningSlowT);
    assert(leadAi.stunT > 0, 'lightning strike did not stun AI: ' + leadAi.stunT);
    assert(leadAi.speed < 40, 'lightning strike did not slow AI speed: ' + leadAi.speed);
    assert(leadAi.lightningRes === 1 && leadAi.lightningResT === 30, 'resistance stack/timer wrong: ' + leadAi.lightningRes + '/' + leadAi.lightningResT);
    dbg.sim(1 / 60);
    assert(leadAi.nitroT === 0 && leadAi.boosting === false && leadAi.nitroKind === '', 'AI re-triggered nitro after lightning strike: nitroT=' + leadAi.nitroT + ' boosting=' + leadAi.boosting);
    out.strike = {
      leader: leadAi.name, dmg: strike.dmg, expectedDmg: expectedStrikeDmg,
      slowT: +leadAi.lightningSlowT.toFixed(2), nitroT: leadAi.nitroT, nitroCd: +leadAi.nitroCd.toFixed(2),
      speed: +leadAi.speed.toFixed(2), res: leadAi.lightningRes,
    };

    // --- Minimum 8 damage floor at max resistance stacks ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 0; p.invuln = 999;
    const lowLead = G.ais.find(a => a.tier === 0 && !a.boss);
    H.resetAI(lowLead, 1100, 0, 40);
    lowLead.health = lowLead.healthMax; lowLead.lightningRes = 3; lowLead.lightningResT = 30; lowLead.lightningSlowT = 0; lowLead.summonCd = 1e6;
    const hpLow = lowLead.health;
    const lowStrike = dbg.triggerPurpleLightning(p);
    assert(lowStrike.mode === 'strike' && lowStrike.prevStacks === 3, 'min-damage strike prevStacks expected 3, got ' + lowStrike.prevStacks);
    assert(lowStrike.dmg === 8, 'minimum lightning damage expected 8, got ' + lowStrike.dmg);
    assert(hpLow - lowLead.health === 8, 'minimum damage hp delta mismatch: ' + (hpLow - lowLead.health));
    out.minDamage = { dmg: lowStrike.dmg, prevStacks: lowStrike.prevStacks };

    // --- Purple Lightning is non-lethal: overflow damage clamps the leader to 1 HP ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 0; p.invuln = 999;
    const lowHpAi = G.ais.find(a => a.tier === 0 && !a.boss);
    H.resetAI(lowHpAi, 1100, 0, 40);
    lowHpAi.health = 5; lowHpAi.lightningRes = 0; lowHpAi.lightningResT = 0; lowHpAi.lightningSlowT = 0; lowHpAi.summonCd = 1e6;
    const lethalAiStrike = dbg.triggerPurpleLightning(p);
    assert(lethalAiStrike && lethalAiStrike.mode === 'strike', 'low-hp AI strike mode wrong: ' + JSON.stringify(lethalAiStrike && lethalAiStrike.mode));
    assert(lowHpAi.health === 1, 'overflow lightning must leave AI leader at 1 HP, got ' + lowHpAi.health);
    assert(lowHpAi.alive === true && lowHpAi.crashTimer === 0 && !lowHpAi.eliminated, 'lightning must not knock off AI leader at low HP');
    assert(lethalAiStrike.dmg === 4, 'overflow strike reported dmg expected 4 (5 -> 1), got ' + lethalAiStrike.dmg);
    out.lethalAi = { health: lowHpAi.health, alive: lowHpAi.alive, dmg: lethalAiStrike.dmg };

    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1100; p.lat = 0; p.speed = 40; p.health = 5; p.invuln = 0; p.shieldT = 0; p.alive = true; p.crashTimer = 0;
    p.lightningSlowT = 0; p.lightningRes = 0; p.lightningResT = 0;
    const lowHpPicker = H.cloneHuman(1, 1000, 0);
    lowHpPicker.invuln = 999; lowHpPicker.alive = true; lowHpPicker.crashTimer = 0;
    G.humans = [p, lowHpPicker];
    try {
      const lethalHumanStrike = dbg.triggerPurpleLightning(lowHpPicker);
      assert(lethalHumanStrike && lethalHumanStrike.mode === 'strike' && lethalHumanStrike.shieldBlocked === false, 'low-hp human leader should be struck');
      assert(p.health === 1, 'overflow lightning must leave human leader at 1 HP, got ' + p.health);
      assert(p.alive === true && p.crashTimer === 0, 'lightning must not crash human leader at low HP: alive=' + p.alive + ' crashTimer=' + p.crashTimer);
      assert(lethalHumanStrike.dmg === 4, 'overflow human strike reported dmg expected 4 (5 -> 1), got ' + lethalHumanStrike.dmg);
      out.lethalHuman = { health: p.health, alive: p.alive, crashTimer: p.crashTimer, dmg: lethalHumanStrike.dmg };
    } finally {
      G.humans = [G.player];
      p.health = p.maxHealth; p.lightningSlowT = 0; p.invuln = 999; p.alive = true; p.crashTimer = 0;
    }

    // --- Boss consecutive strike scaling 100% -> 70% -> 45% -> 30% + 30s decay ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 0; p.invuln = 999;
    const boss = G.ais.find(a => a.boss);
    assert(boss, 'neon boss missing');
    H.resetAI(boss, 1100, 0, 40);
    boss.health = boss.healthMax; boss.lightningRes = 0; boss.lightningResT = 0; boss.lightningSlowT = 0; boss.summonCd = 1e6; boss.cooldown = 1e6; boss.health = boss.healthMax;
    const rawBoss = Math.min(48, boss.healthMax / 3);
    const mults = [1.0, 0.70, 0.45, 0.30];
    const dmgs = [];
    for (let i = 0; i < 4; i++) {
      const hpB = boss.health;
      const r = dbg.triggerPurpleLightning(p);
      const exp = Math.max(8, Math.round(rawBoss * mults[i]));
      assert(r.mode === 'strike' && r.target === boss, 'boss strike ' + i + ' targeted wrong entity: ' + JSON.stringify(r && { mode: r.mode, name: r.target && r.target.name }));
      assert(r.prevStacks === Math.min(3, i), 'boss strike ' + i + ' prevStacks expected ' + Math.min(3, i) + ', got ' + r.prevStacks);
      assert(r.dmg === exp, 'boss strike ' + i + ' dmg expected ' + exp + ', got ' + r.dmg);
      assert(hpB - boss.health === exp, 'boss strike ' + i + ' hp delta mismatch: ' + (hpB - boss.health));
      dmgs.push(r.dmg);
    }
    assert(boss.lightningRes === 3 && boss.lightningResT === 30, 'boss resistance cap/timer wrong: ' + boss.lightningRes + '/' + boss.lightningResT);
    assert(boss.alive, 'boss died during scaling test');
    dbg.sim(29.5);
    assert(boss.lightningRes === 3, 'boss resistance decayed before 30s: ' + boss.lightningRes);
    dbg.sim(0.6);
    assert(boss.lightningRes === 2, 'advancing 30s should decay 1 resistance stack: got ' + boss.lightningRes);
    assert(boss.lightningResT > 29 && boss.lightningResT <= 30, 'decay timer did not restart at 30s: ' + boss.lightningResT);
    const hpAfterDecay = boss.health;
    const afterDecayStrike = dbg.triggerPurpleLightning(p);
    const expAfterDecay = Math.max(8, Math.round(rawBoss * 0.45));
    assert(afterDecayStrike.prevStacks === 2 && afterDecayStrike.dmg === expAfterDecay, 'strike after decay expected 45% bracket (' + expAfterDecay + '), got prevStacks=' + afterDecayStrike.prevStacks + ' dmg=' + afterDecayStrike.dmg);
    assert(hpAfterDecay - boss.health === expAfterDecay, 'post-decay hp delta mismatch');
    out.bossScaling = { dmgs, raw: rawBoss, resAfterDecay: 2, dmgAfterDecay: afterDecayStrike.dmg, expectedAfterDecay: expAfterDecay };

    // --- Energy Shield on a human leader absorbs lightning, breaks shield, brief light slow ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1100; p.lat = 0; p.speed = 40; p.health = p.maxHealth; p.shieldT = 10; p.invuln = 0;
    p.lightningSlowT = 0; p.lightningRes = 0; p.lightningResT = 0; p.alive = true; p.crashTimer = 0;
    const picker = H.cloneHuman(1, 1000, 0);
    picker.invuln = 999; picker.alive = true; picker.crashTimer = 0; picker.lightningRes = 0; picker.lightningResT = 0; picker.lightningSlowT = 0;
    G.humans = [p, picker];
    try {
      const hpShield = p.health;
      const shieldRes = dbg.triggerPurpleLightning(picker);
      assert(shieldRes && shieldRes.mode === 'strike' && shieldRes.shieldBlocked === true, 'shielded human leader did not absorb lightning: ' + JSON.stringify(shieldRes && { mode: shieldRes.mode, blocked: shieldRes.shieldBlocked }));
      assert(p.health === hpShield, 'shielded human leader took lightning damage: ' + hpShield + ' -> ' + p.health);
      assert(p.shieldT === 0, 'energy shield did not break: ' + p.shieldT);
      assert(p.lightningSlowT > 0 && p.lightningSlowT <= 1.5, 'shield break brief light slow expected ~1.2s, got ' + p.lightningSlowT);
      assert(p.invuln >= 0.8, 'shield break mercy invuln missing: ' + p.invuln);
      assert(p.speed < 40, 'shield break did not slow speed: ' + p.speed);
      assert(p.alive === true && p.crashTimer === 0, 'shielded human leader crashed');
      await H.frames(2);
      const pill = document.querySelector('#hud-buffs .buff-pill.lightning');
      assert(pill && pill.textContent.includes('紫雷麻痹'), 'HUD lightning slow buff pill missing: ' + (document.getElementById('hud-buffs') || {}).innerHTML);
      out.shield = {
        hpBefore: hpShield, hpAfter: p.health, shieldAfter: p.shieldT,
        slowT: +p.lightningSlowT.toFixed(2), invuln: +p.invuln.toFixed(2), speed: +p.speed.toFixed(2),
        pill: pill.textContent.trim(),
      };
      // Unshielded human leader takes damage + full slow (formula for human maxHealth).
      p.shieldT = 0; p.invuln = 0; p.health = p.maxHealth; p.lightningSlowT = 0; p.lightningRes = 0; p.lightningResT = 0; p.speed = 40; p.crashTimer = 0; p.alive = true;
      const hpHuman = p.health;
      const humanStrike = dbg.triggerPurpleLightning(picker);
      const expHuman = Math.max(8, Math.round(Math.min(48, p.maxHealth / 3) * 1.0));
      assert(humanStrike.mode === 'strike' && humanStrike.shieldBlocked === false, 'unshielded human leader should be struck');
      assert(hpHuman - p.health === expHuman, 'human leader strike dmg expected ' + expHuman + ', got ' + (hpHuman - p.health));
      assert(p.lightningSlowT >= 2.99, 'human leader heavy slow expected 3.0s, got ' + p.lightningSlowT);
      out.humanStrike = { dmg: hpHuman - p.health, expectedDmg: expHuman, slowT: +p.lightningSlowT.toFixed(2) };
    } finally {
      G.humans = [G.player];
      p.lightningSlowT = 0; p.shieldT = 0; p.invuln = 999; p.alive = true; p.crashTimer = 0;
    }

    // --- Current #1 pickup: zero self-damage, itemSlot preserved, banner/feed + LAN lightningTaunt ---
    H.resetRace();
    H.parkAIs();
    const pp = H.prepPlayer(G.player);
    pp.z = 1000; pp.lat = 0; pp.speed = 0; pp.invuln = 999;
    pp.itemSlot = 'ram'; pp.nextSectorIdx = 999; pp.health = pp.maxHealth;
    pp.lightningSlowT = 0; pp.lightningRes = 0; pp.lightningResT = 0;
    const neonLightning = G.pickups.filter(pk => pk.type === 'lightning');
    assert(neonLightning.length >= 1 && neonLightning.length <= 5, 'neon lightning frequency expected 1..5, got ' + neonLightning.length);
    const neonLightningNodes = [...new Set(neonLightning.map(pk => pk.nodeId))].sort((a, b) => a - b);
    for (let i = 1; i < neonLightningNodes.length; i++) {
      assert(neonLightningNodes[i] - neonLightningNodes[i - 1] >= 4, 'neon lightning nodes too close: ' + neonLightningNodes.join(','));
    }
    const pkTaunt = G.pickups.find(pk => pk.type === 'lightning' && !pk.taken);
    assert(pkTaunt, 'no lightning pickup spawned on neon');
    const savedMP1 = { active: MP.active, role: MP.role, joined: MP.joined, seat: MP.seat, leaveOpen: MP.leaveOpen, waiting: MP.waiting, connDc: MP.connDc, snapCur: MP.snapCur, snapPrev: MP.snapPrev, metaSnap: MP.metaSnap, peers: MP.peers, evq: MP.evq, snapAcc: MP.snapAcc };
    try {
      MP.active = true; MP.role = 'host'; MP.joined = true; MP.seat = 0; MP.leaveOpen = false; MP.waiting = false;
      MP.evq = []; MP.snapAcc = 0; MP.peers = [{ human: pp, dc: { readyState: 'open', send() {} } }];
      // Render with the player/camera settled on the pickup so the world overlay projects on-screen.
      pp.z = pkTaunt.z; pp.lat = pkTaunt.lat; pp.speed = 0; G.camLat = pkTaunt.lat * 0.84;
      document.getElementById('world-ui').innerHTML = '';
      await H.frames(2);
      const hpTaunt = pp.health;
      H.grab(pkTaunt, pp);
      assert(pkTaunt.taken === true, 'lightning pickup not taken');
      assert(pp.health === hpTaunt, '#1 leader took self-damage from lightning pickup: ' + hpTaunt + ' -> ' + pp.health);
      assert(pp.lightningSlowT === 0, '#1 leader should not be slowed by own taunt pickup: ' + pp.lightningSlowT);
      assert(pp.itemSlot === 'ram', 'lightning pickup overwrote [F] itemSlot: ' + pp.itemSlot);
      const tauntSnap = dbg.mpBuildSnap(pp, MP.evq.splice(0));
      const tauntEv = tauntSnap.ev.find(e => e.e === 'lightningTaunt');
      assert(tauntEv && tauntEv.who === 0 && tauntEv.name && tauntEv.text, 'lightningTaunt HostEvent missing/wrong: ' + JSON.stringify(tauntSnap.ev));
      assert(tauntSnap.ev.some(e => e.e === 'pickup' && e.type === 'lightning'), 'lightning pickup HostEvent missing');
      await H.frames(2);
      const banner = document.getElementById('banner');
      assert(banner.classList.contains('lightning') && banner.classList.contains('show'), 'taunt banner missing .lightning.show: ' + banner.className);
      assert(document.getElementById('banner-idx').textContent.includes('榜首嘲讽'), 'taunt banner idx wrong: ' + document.getElementById('banner-idx').textContent);
      const bannerTitle = document.getElementById('banner-title').textContent;
      const expectedBannerTitle = tauntEv.name + '：' + tauntEv.text;
      assert(bannerTitle === expectedBannerTitle, 'taunt banner title expected ' + expectedBannerTitle + ', got: ' + bannerTitle);
      const bannerSub = document.getElementById('banner-sub').textContent;
      assert(bannerSub === '', 'taunt banner subtitle should be empty, got: ' + bannerSub);
      const feed = document.getElementById('feed').textContent;
      const expectedFeed = '⚡ ' + tauntEv.name + '：' + tauntEv.text;
      assert(feed.includes(expectedFeed), 'taunt feed expected ' + expectedFeed + ', got: ' + feed);
      const tauntPop = document.querySelector('#world-ui .pop.lightning');
      assert(tauntPop && tauntPop.textContent === tauntEv.text, 'taunt worldPop expected ' + tauntEv.text + ', got: ' + (tauntPop && tauntPop.textContent));
      out.taunt = {
        selfDamage: hpTaunt - pp.health, slowT: pp.lightningSlowT, itemSlot: pp.itemSlot,
        bannerClass: banner.className, bannerTitle, bannerSub, feedHasTaunt: true,
        worldPop: tauntPop.textContent,
        lanEvent: { e: tauntEv.e, who: tauntEv.who, name: tauntEv.name, text: tauntEv.text },
        lightningCount: neonLightning.length, lightningNodes: neonLightningNodes,
      };
    } finally {
      Object.assign(MP, savedMP1);
      pp.itemSlot = null; pp.invuln = 999; pp.alive = true; pp.crashTimer = 0;
    }

    // --- Host lightningStrike event payload ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 0; p.invuln = 999;
    const victim = G.ais.find(a => a.tier >= 2 && !a.boss);
    H.resetAI(victim, 1100, 0, 40);
    victim.health = victim.healthMax; victim.lightningRes = 0; victim.lightningResT = 0; victim.lightningSlowT = 0; victim.summonCd = 1e6;
    try {
      MP.active = true; MP.role = 'host'; MP.joined = true; MP.seat = 0; MP.leaveOpen = false; MP.waiting = false;
      MP.evq = []; MP.peers = [{ human: p, dc: { readyState: 'open', send() {} } }];
      const hostStrike = dbg.triggerPurpleLightning(p);
      const strikeSnap = dbg.mpBuildSnap(p, MP.evq.splice(0));
      const strikeEv = strikeSnap.ev.find(e => e.e === 'lightningStrike');
      assert(strikeEv, 'lightningStrike HostEvent missing: ' + JSON.stringify(strikeSnap.ev));
      assert(strikeEv.dmg === hostStrike.dmg && strikeEv.prevStacks === 0 && strikeEv.shieldBlocked === false, 'lightningStrike event payload mismatch: ' + JSON.stringify(strikeEv));
      assert(strikeEv.targetName === victim.name && strikeEv.ai === victim.id && strikeEv.tgt === -1, 'lightningStrike target fields mismatch: ' + JSON.stringify(strikeEv));
      assert(typeof strikeEv.z === 'number' && typeof strikeEv.lat === 'number', 'lightningStrike missing z/lat');
      out.strikeEvent = { e: strikeEv.e, who: strikeEv.who, tgt: strikeEv.tgt, ai: strikeEv.ai, targetName: strikeEv.targetName, dmg: strikeEv.dmg, prevStacks: strikeEv.prevStacks, shieldBlocked: strikeEv.shieldBlocked };
    } finally {
      Object.assign(MP, savedMP1);
    }
    return out;
  })()`);
  console.log('lightning:', JSON.stringify(lightning));

  // -------------------------------------------------------------------------
  // F. LAN multiplayer anchor & snapshot/event round-trip
  // -------------------------------------------------------------------------
  const lanSync = await page.eval(`(async () => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, MP = dbg.MP, assert = H.assert;
    const out = {};

    // --- 2 humans separated: tier>=3 anchors leading human; tier<=2 nearest ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    const p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 0; p.invuln = 999;
    const h2 = H.cloneHuman(1, 1400, 2);
    G.humans = [p, h2];
    try {
      const elite = G.ais.find(a => a.tier === 3 && !a.boss);
      const boss = G.ais.find(a => a.boss);
      const tier2 = G.ais.find(a => a.tier === 2 && !a.boss);
      H.resetAI(elite, 950, 0, 0);
      H.resetAI(boss, 960, 0, 0);
      H.resetAI(tier2, 950, 0, 0);
      assert(dbg.leadingHuman() === h2, 'leadingHuman should be seat-1 rider at z=1400');
      assert(dbg.aiAnchorHuman(elite) === h2, 'tier3 should anchor leading human');
      assert(dbg.aiAnchorHuman(boss) === h2, 'boss should anchor leading human');
      assert(dbg.aiAnchorHuman(tier2) === p, 'tier2 should anchor nearest human (player at z=1000)');
      // move tier2 near the leading human -> nearest becomes h2 while still tier<=2
      tier2.z = 1385;
      assert(dbg.aiAnchorHuman(tier2) === h2, 'tier2 near leading human should anchor h2');
      // reinforcement target overrides anchor temporarily
      elite.reinforceT = 2; elite.reinforceTarget = p;
      assert(dbg.aiAnchorHuman(elite) === p, 'reinforcing elite should anchor its reinforceTarget');
      elite.reinforceT = 0; elite.reinforceTarget = null;
      out.anchor = { leader: h2.seat, tier3: 'leading', boss: 'leading', tier2NearPlayer: 'player', tier2NearLeader: 'leading' };
    } finally {
      G.humans = [p];
    }

    // --- Snapshot fields (drafting, crashTimer, invuln, boosting) + events ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    const pp = H.prepPlayer(G.player);
    pp.z = 1000; pp.lat = 0; pp.speed = 20; pp.invuln = 999;
    const ai = G.ais[0];
    H.resetAI(ai, 1004, 0, 0);
    const savedMP = { active: MP.active, role: MP.role, joined: MP.joined, seat: MP.seat, leaveOpen: MP.leaveOpen, waiting: MP.waiting, connDc: MP.connDc, snapCur: MP.snapCur, snapPrev: MP.snapPrev, metaSnap: MP.metaSnap, peers: MP.peers, evq: MP.evq };
    try {
      MP.active = true; MP.role = 'guest'; MP.joined = true; MP.seat = 0; MP.leaveOpen = false; MP.waiting = false;
      // human source values
      pp.z = 1234.5; pp.lat = 1.9; pp.speed = 33.3; pp.alive = true; pp.finished = false;
      pp.crashTimer = 1.23; pp.invuln = 2.34; pp.boosting = true; pp.drafting = true; pp.draftT = 0.7;
      pp.itemSlot = 'emp'; pp.shieldT = 4.5; pp.ramT = 1.2; pp.weaponCharges = 2;
      pp.lightningSlowT = 2.35;
      const packedHuman = dbg.mpPackHuman(pp);
      assert(packedHuman.length >= 39, 'mpPackHuman missing lightningSlowT slot: len=' + packedHuman.length);
      assert(packedHuman[38] === 2.35, 'mpPackHuman[38] lightningSlowT expected 2.35, got ' + packedHuman[38]);
      // AI source values (within 60m of the guest so aiRespawn FX is near)
      ai.z = 1239.5; ai.lat = 1.5; ai.alive = true; ai.finished = false; ai.health = 33.3;
      ai.crashTimer = 2.61; ai.invuln = 1.77; ai.boosting = true; ai.nitroKind = 'summon';
      ai.eliminated = true; ai.lightningSlowT = 1.8;
      const packedAI = dbg.mpPackAI(ai);
      assert(packedAI.length >= 22, 'mpPackAI missing lightning/eliminated slots: len=' + packedAI.length);
      assert(packedAI[20] === 1, 'mpPackAI[20] eliminated expected 1, got ' + packedAI[20]);
      assert(packedAI[21] === 1.8, 'mpPackAI[21] lightningSlowT expected 1.8, got ' + packedAI[21]);
      // mutate guest-side fields before applying the snapshot
      pp.crashTimer = 0; pp.invuln = 0; pp.boosting = false; pp.drafting = false; pp.draftT = 0;
      pp.itemSlot = null; pp.shieldT = 0; pp.ramT = 0; pp.weaponCharges = 0; pp.lightningSlowT = 0;
      ai.crashTimer = 0; ai.invuln = 0; ai.boosting = false; ai.nitroKind = ''; ai.eliminated = false; ai.lightningSlowT = 0;
      ai.bubbleText = ''; ai.bubbleTone = ''; ai.bubbleT = 0; ai.bubbleMaxT = 0; ai.bubbleId = 0;
      dbg.PARTS.list.length = 0;
      G.camVP = null; // make fxInView deterministic inside this synchronous eval
      const guestTauntLine = '这局我先收了，下局请早。';
      const msg = {
        t: 'snap', rt: 42.5, you: 0,
        hs: [packedHuman], ais: [packedAI],
        ev: [
          { e: 'aiBubble', s: -1, ai: ai.id, text: '赤龙会办事，您瞧好吧！', tone: 'boss', dur: 2.5, summon: true, boss: false, z: ai.z, lat: ai.lat },
          { e: 'aiRespawn', s: -1, ai: ai.id, z: ai.z, lat: ai.lat },
          { e: 'lightningStrike', s: 1, who: 1, tgt: 0, ai: -1, targetName: '房主', pickerName: '测试车手1', dmg: 48, prevStacks: 0, shieldBlocked: false, z: pp.z, lat: pp.lat },
          { e: 'lightningTaunt', s: 0, who: 0, name: '房主', text: guestTauntLine, z: pp.z, lat: pp.lat },
        ],
        st: pp.stats, sc: pp.score,
      };
      dbg.mpGuestApplyMeta(msg);
      assert(pp.drafting === true, 'guest human drafting did not round-trip');
      assert(pp.draftT > 0, 'guest human draftT not set when drafting');
      assert(Math.abs(pp.crashTimer - 1.23) <= 0.01, 'guest human crashTimer mismatch: ' + pp.crashTimer);
      assert(Math.abs(pp.invuln - 2.34) <= 0.01, 'guest human invuln mismatch: ' + pp.invuln);
      assert(pp.boosting === true, 'guest human boosting did not round-trip');
      assert(pp.itemSlot === 'emp' && pp.shieldT === 4.5 && pp.ramT === 1.2 && pp.weaponCharges === 2, 'guest human item fields mismatch');
      assert(Math.abs(ai.crashTimer - 2.61) <= 0.01, 'guest AI crashTimer mismatch: ' + ai.crashTimer);
      assert(Math.abs(ai.invuln - 1.77) <= 0.01, 'guest AI invuln mismatch: ' + ai.invuln);
      assert(ai.boosting === true, 'guest AI boosting did not round-trip');
      assert(ai.nitroKind === 'summon', 'guest AI nitroKind did not round-trip: ' + ai.nitroKind);
      assert(ai.bubbleText === '赤龙会办事，您瞧好吧！', 'aiBubble text did not round-trip: ' + ai.bubbleText);
      assert(ai.bubbleTone === 'boss', 'aiBubble tone did not round-trip: ' + ai.bubbleTone);
      assert(ai.bubbleT === 2.5 && ai.bubbleMaxT === 2.5, 'aiBubble duration mismatch: ' + ai.bubbleT + '/' + ai.bubbleMaxT);
      assert(ai.bubbleId > 0, 'aiBubble bubbleId not assigned');
      assert(Math.abs(pp.lightningSlowT - 2.35) <= 0.01, 'guest human lightningSlowT did not round-trip: ' + pp.lightningSlowT);
      assert(ai.eliminated === true, 'guest AI eliminated did not round-trip: ' + ai.eliminated);
      assert(Math.abs(ai.lightningSlowT - 1.8) <= 0.01, 'guest AI lightningSlowT did not round-trip: ' + ai.lightningSlowT);
      const fxAfterRespawn = dbg.PARTS.list.length;
      assert(fxAfterRespawn > 0, 'aiRespawn event did not trigger invuln FX particles');
      const guestFeed = document.getElementById('feed').textContent;
      assert(guestFeed.includes('紫色闪电命中榜首 房主 -48'), 'guest lightningStrike feed missing: ' + guestFeed);
      assert(guestFeed.includes('⚡ 房主：' + guestTauntLine), 'guest lightningTaunt feed missing: ' + guestFeed);
      const guestBanner = document.getElementById('banner');
      assert(guestBanner.classList.contains('lightning') && guestBanner.classList.contains('show'), 'guest lightningTaunt banner missing .lightning.show: ' + guestBanner.className);
      assert(document.getElementById('banner-idx').textContent.includes('榜首嘲讽'), 'guest lightningTaunt banner idx wrong: ' + document.getElementById('banner-idx').textContent);
      const guestBannerTitle = document.getElementById('banner-title').textContent;
      assert(guestBannerTitle === '房主：' + guestTauntLine, 'guest lightningTaunt banner title wrong: ' + guestBannerTitle);
      const guestBannerSub = document.getElementById('banner-sub').textContent;
      assert(guestBannerSub === '', 'guest lightningTaunt banner sub should be empty: ' + guestBannerSub);
      const lightningFx = dbg.PARTS.list.length;
      assert(G.raceTime === 42.5, 'snapshot raceTime not applied: ' + G.raceTime);
      // mpGuestFrame ticks guest bubbleT
      const bt0 = ai.bubbleT;
      dbg.mpGuestFrame(0.5);
      assert(ai.bubbleT < bt0 && ai.bubbleT > 0, 'mpGuestFrame did not decrement bubbleT: ' + bt0 + ' -> ' + ai.bubbleT);
      const bubbleTAfterFrame = ai.bubbleT;
      // direct handleEvent path too
      dbg.mpGuestHandleEvent({ e: 'aiBubble', ai: ai.id, text: '来了来了！', tone: 'reply', dur: 1.5, summon: false, z: ai.z, lat: ai.lat });
      assert(ai.bubbleText === '来了来了！' && ai.bubbleTone === 'reply' && ai.bubbleT === 1.5, 'direct mpGuestHandleEvent aiBubble failed');
      // Direct guest taunt with a live camera: world pop shows the bare taunt line.
      pp.z = 1234.5; pp.lat = 1.9; pp.speed = 0; G.camLat = pp.lat * 0.84;
      document.getElementById('world-ui').innerHTML = '';
      await H.frames(2);
      const guestPopLine = '太慢了。';
      dbg.mpGuestHandleEvent({ e: 'lightningTaunt', s: 0, who: 0, name: '房主', text: guestPopLine, z: pp.z, lat: pp.lat });
      const guestPop = document.querySelector('#world-ui .pop.lightning');
      assert(guestPop && guestPop.textContent === guestPopLine, 'guest lightningTaunt worldPop expected ' + guestPopLine + ', got: ' + (guestPop && guestPop.textContent));
      out.sync = {
        human: { drafting: pp.drafting, draftT: +pp.draftT.toFixed(2), crashTimer: pp.crashTimer, invuln: pp.invuln, boosting: pp.boosting, lightningSlowT: +pp.lightningSlowT.toFixed(2), packed38: packedHuman[38] },
        ai: { crashTimer: ai.crashTimer, invuln: ai.invuln, boosting: ai.boosting, nitroKind: ai.nitroKind, eliminated: ai.eliminated, lightningSlowT: +ai.lightningSlowT.toFixed(2), packed20: packedAI[20], packed21: packedAI[21] },
        bubble: { text: ai.bubbleText, tone: ai.bubbleTone, t: ai.bubbleT },
        lightningEvents: { strikeFeed: true, tauntFeed: true, bannerClass: guestBanner.className, bannerTitle: guestBannerTitle, bannerSub: guestBannerSub, worldPop: guestPop.textContent },
        respawnFxParticles: fxAfterRespawn,
        lightningFxParticles: lightningFx,
        guestFrameBubbleT: +bubbleTAfterFrame.toFixed(2),
      };
    } finally {
      Object.assign(MP, savedMP);
      pp.alive = true; pp.crashTimer = 0; pp.invuln = 999; pp.drafting = false; pp.draftT = 0; pp.boosting = false;
      pp.itemSlot = null; pp.shieldT = 0; pp.ramT = 0; pp.weaponCharges = 0; pp.lightningSlowT = 0; pp.z = 1000; pp.lat = 0; pp.speed = 0;
      ai.eliminated = false; ai.lightningSlowT = 0;
    }
    return out;
  })()`);
  console.log('lanSync:', JSON.stringify(lanSync));

  // -------------------------------------------------------------------------
  // H. Compact Left-Side Live Standings (#hud-standings) on desktop 1280x800
  // -------------------------------------------------------------------------
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false, screenWidth: 1280, screenHeight: 800 });
  await sleep(150);
  const standings = await page.eval(`(async () => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};
    assert(window.innerWidth === 1280 && window.innerHeight === 800, 'viewport expected 1280x800, got ' + window.innerWidth + 'x' + window.innerHeight);
    H.resetRace(); H.parkAIs(); H.clearWorld();
    const p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 0; p.invuln = 999;
    const ais = G.ais;
    for (let i = 0; i < ais.length; i++) {
      const a = ais[i];
      H.resetAI(a, 1100 + i * 12, 0, 30);
      a.cooldown = 1e6; a.nitroCd = 1e6; a.summonCd = 1e6; a.envCd = 1e6;
    }
    dbg.sim(0.1);
    p.z = 1000; p.speed = 0; p.invuln = 999; p.lightningSlowT = 0;
    // Populate offscreen radio cards so #radio-bubbles has a non-empty bounding box.
    ais[0].bubbleText = '电台测试一'; ais[0].bubbleTone = 'angry'; ais[0].bubbleT = 3; ais[0].bubbleMaxT = 3; ais[0].bubbleId = 901;
    ais[1].bubbleText = '电台测试二'; ais[1].bubbleTone = 'fierce'; ais[1].bubbleT = 3; ais[1].bubbleMaxT = 3; ais[1].bubbleId = 902;
    await H.frames(4);
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), right: +r.right.toFixed(1), bottom: +r.bottom.toFixed(1) };
    };
    const overlaps = (a, b) => a.x < b.right - 0.5 && b.x < a.right - 0.5 && a.y < b.bottom - 0.5 && b.y < a.bottom - 0.5;
    const box = document.getElementById('hud-standings');
    assert(box, 'hud-standings missing');
    assert(box.parentElement && box.parentElement.classList.contains('hud-left-rail'), 'hud-standings not inside .hud-left-rail: parent=' + (box.parentElement && box.parentElement.className));
    assert(document.getElementById('radio-bubbles').parentElement === box.parentElement, '#radio-bubbles not sibling inside .hud-left-rail');
    assert(getComputedStyle(box).display !== 'none', 'hud-standings hidden on desktop 1280x800');
    const rows = [...box.querySelectorAll('.hs-row')];
    assert(rows.length >= 2 && rows.length <= 5, 'desktop standings row count expected <=5, got ' + rows.length);
    const ranks = rows.map(r => (r.querySelector('.hs-rank') || {}).textContent || '');
    assert(ranks[0] === '1' && rows[0].classList.contains('leader'), 'first standings row is not leader #1: ' + rows[0].className + ' rank=' + ranks[0]);
    assert(ranks.includes('1'), 'standings missing #1 after capping: ' + ranks.join(','));
    const meRow = rows.find(r => r.classList.contains('me'));
    assert(meRow, 'standings missing .me row when player is far behind: ' + rows.map(r => r.className).join(' | '));
    assert((meRow.querySelector('.hs-gap') || {}).textContent.trim() === '你', 'me row gap label wrong: ' + (meRow.querySelector('.hs-gap') || {}).textContent);
    assert(ranks[ranks.length - 1] === '13', 'far-behind player should be rank 13, got ' + ranks[ranks.length - 1]);
    let meterGaps = 0;
    for (const r of rows) {
      if (r === meRow) continue;
      const txt = ((r.querySelector('.hs-gap') || {}).textContent || '').trim();
      assert(/^[+-]\\d+m$/.test(txt), 'standings meter gap malformed: ' + txt);
      meterGaps++;
    }
    assert(meterGaps >= 3, 'too few meter gaps rendered: ' + meterGaps);
    assert(box.querySelector('.hs-sep'), 'capped standings with far-behind player missing separator');
    const sb = rect('#hud-standings');
    const other = { tl: rect('.hud-tl'), bl: rect('.hud-bl'), radio: rect('#radio-bubbles'), threat: rect('#threat-left') };
    for (const k of Object.keys(other)) assert(other[k], 'missing overlay element: ' + k);
    for (const k of Object.keys(other)) {
      assert(!overlaps(sb, other[k]), 'hud-standings overlaps ' + k + ': standings=' + JSON.stringify(sb) + ' other=' + JSON.stringify(other[k]));
    }
    assert(sb.x >= 0 && sb.y >= 0 && sb.right <= 1280 && sb.bottom <= 800, 'standings outside 1280x800 viewport: ' + JSON.stringify(sb));
    assert(other.radio.h > 0, 'radio-bubbles height should be positive for overlap check: ' + JSON.stringify(other.radio));
    out.farBehind = { rows: rows.length, ranks, meRank: ranks.indexOf('13') + 1, meterGaps, rect: sb, overlaps: other };

    // Player in top 5: still <=5 rows, includes #1 and .me.
    p.z = 1500; p.speed = 0; p.invuln = 999;
    for (let i = 0; i < ais.length; i++) ais[i].z = 1200 - i * 5;
    await H.frames(4);
    const rowsTop = [...box.querySelectorAll('.hs-row')];
    assert(rowsTop.length >= 2 && rowsTop.length <= 5, 'top-5 standings row count expected <=5, got ' + rowsTop.length);
    const firstTop = rowsTop[0];
    assert(firstTop.classList.contains('me') && firstTop.classList.contains('leader'), 'leading player row should be .me.leader: ' + firstTop.className);
    assert((firstTop.querySelector('.hs-rank') || {}).textContent === '1', 'leading player rank expected 1, got ' + (firstTop.querySelector('.hs-rank') || {}).textContent);
    assert((firstTop.querySelector('.hs-gap') || {}).textContent.trim() === '你', 'leading player gap label wrong');
    out.top5 = { rows: rowsTop.length, ranks: rowsTop.map(r => (r.querySelector('.hs-rank') || {}).textContent), firstClass: firstTop.className };

    // Cleanup when leaving race.
    document.getElementById('btn-pause-quit').click();
    assert(G.state === 'title', 'pause-quit did not leave race: ' + G.state);
    await H.frames(2);
    assert(box.children.length === 0, 'hud-standings not cleared on title: ' + box.innerHTML);
    assert(document.getElementById('radio-bubbles').children.length === 0, 'radio-bubbles not cleared on title');
    out.cleanup = { standingsEmpty: box.children.length === 0, radioEmpty: true };
    return out;
  })()`);
  console.log('standings:', JSON.stringify(standings));
  await page.send('Emulation.clearDeviceMetricsOverride');
  await sleep(100);

  // -------------------------------------------------------------------------
  // I. 3-tier difficulty E2E (UI, persistence, best-record isolation)
  // -------------------------------------------------------------------------
  const diffUi = await page.eval(`(async () => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};
    const q = (sel) => document.querySelector(sel);
    const qa = (sel) => Array.from(document.querySelectorAll(sel));
    assert(G.state === 'title', 'difficulty UI test must start on title, got ' + G.state);
    assert(G.difficulty === 'normal', 'default difficulty expected normal, got ' + G.difficulty);
    assert(localStorage.getItem('baoli_moto_diff_v1') === null, 'fresh profile should not store difficulty yet: ' + localStorage.getItem('baoli_moto_diff_v1'));
    assert(document.documentElement.dataset.diff === 'normal', 'html data-diff expected normal: ' + document.documentElement.dataset.diff);
    assert(qa('#diff-select .diff-card').length === 3, 'diff-select should render 3 cards: ' + q('#diff-select').innerHTML);
    assert(q('#diff-select .diff-card[data-diff-id="normal"]') && q('#diff-select .diff-card[data-diff-id="hard"]') && q('#diff-select .diff-card[data-diff-id="nightmare"]'), 'diff-select missing tier card: ' + q('#diff-select').innerHTML);
    assert(qa('#res-diff-list .diff-btn').length === 3, 'results picker should render 3 tiers at boot: ' + q('#res-diff-list').innerHTML);
    assert(q('#res-diff-list .diff-btn[data-diff-id="normal"]') && q('#res-diff-list .diff-btn[data-diff-id="hard"]') && q('#res-diff-list .diff-btn[data-diff-id="nightmare"]'), 'results picker missing tier button: ' + q('#res-diff-list').innerHTML);
    assert(q('#diff-select .diff-card.normal.active'), 'normal card should be active by default');
    assert(q('#diff-select .diff-card[data-diff-id="normal"]').getAttribute('aria-pressed') === 'true', 'normal aria-pressed wrong');
    assert(q('#diff-select .diff-card[data-diff-id="hard"]').getAttribute('aria-pressed') === 'false', 'hard aria-pressed wrong');
    assert(q('#diff-select .diff-card[data-diff-id="nightmare"]').getAttribute('aria-pressed') === 'false', 'nightmare aria-pressed wrong');
    assert(q('#hud-diff-badge').textContent === '标准' && q('#hud-diff-badge').classList.contains('normal') && !q('#hud-diff-badge').classList.contains('hard') && !q('#hud-diff-badge').classList.contains('nightmare'), 'default HUD badge wrong: ' + q('#hud-diff-badge').textContent + ' / ' + q('#hud-diff-badge').className);
    assert(q('#cd-diff-badge').textContent === '标准狂飙' && q('#cd-diff-badge').classList.contains('normal'), 'default countdown badge wrong: ' + q('#cd-diff-badge').textContent);
    assert(q('#lan-guest-diff-badge').textContent === '标准狂飙' && q('#lan-guest-diff-badge').classList.contains('normal'), 'default guest badge wrong: ' + q('#lan-guest-diff-badge').textContent);
    assert(qa('#res-diff-list .diff-btn').length === 3 && q('#res-diff-list .diff-btn.normal.active'), 'default results picker wrong: ' + q('#res-diff-list').innerHTML);
    assert(qa('#lan-host-diff .diff-pill').length === 3 && q('#lan-host-diff .diff-pill.normal.active'), 'default LAN host picker wrong: ' + q('#lan-host-diff').innerHTML);

    // normal -> hard
    q('#diff-select .diff-card[data-diff-id="hard"]').click();
    assert(G.difficulty === 'hard', 'clicking hard card did not set difficulty: ' + G.difficulty);
    assert(localStorage.getItem('baoli_moto_diff_v1') === 'hard', 'hard not persisted: ' + localStorage.getItem('baoli_moto_diff_v1'));
    assert(document.documentElement.dataset.diff === 'hard', 'html data-diff not hard');
    assert(q('#diff-select .diff-card.hard.active') && !q('#diff-select .diff-card.normal.active'), 'hard card not active');
    assert(q('#diff-select .diff-card[data-diff-id="hard"]').getAttribute('aria-pressed') === 'true', 'hard aria-pressed wrong');
    assert(q('#hud-diff-badge').textContent === '地狱' && q('#hud-diff-badge').classList.contains('hard'), 'hard HUD badge wrong: ' + q('#hud-diff-badge').textContent);
    assert(q('#cd-diff-badge').textContent.includes('地狱暴走') && q('#cd-diff-badge').textContent.includes('+25%') && q('#cd-diff-badge').classList.contains('hard'), 'hard countdown badge wrong: ' + q('#cd-diff-badge').textContent);
    assert(q('#lan-host-diff .diff-pill.hard.active') && !q('#lan-host-diff .diff-pill.normal.active'), 'LAN host picker not hard active');
    assert(q('#lan-guest-diff-badge').textContent === '地狱暴走' && q('#lan-guest-diff-badge').classList.contains('hard'), 'guest badge not hard: ' + q('#lan-guest-diff-badge').textContent);
    assert(qa('#res-diff-list .diff-btn').length === 3 && q('#res-diff-list .diff-btn.hard.active'), 'results picker not hard active');
    assert(q('#res-diff-list .diff-btn[data-diff-id="hard"]').getAttribute('aria-pressed') === 'true', 'results hard aria-pressed wrong');

    // hard -> nightmare
    q('#diff-select .diff-card[data-diff-id="nightmare"]').click();
    assert(G.difficulty === 'nightmare', 'clicking nightmare card did not set difficulty: ' + G.difficulty);
    assert(localStorage.getItem('baoli_moto_diff_v1') === 'nightmare', 'nightmare not persisted: ' + localStorage.getItem('baoli_moto_diff_v1'));
    assert(document.documentElement.dataset.diff === 'nightmare', 'html data-diff not nightmare');
    assert(q('#diff-select .diff-card.nightmare.active') && !q('#diff-select .diff-card.normal.active') && !q('#diff-select .diff-card.hard.active'), 'nightmare card not active');
    assert(q('#diff-select .diff-card[data-diff-id="nightmare"]').getAttribute('aria-pressed') === 'true', 'nightmare aria-pressed wrong');
    assert(q('#hud-diff-badge').textContent === '噩梦' && q('#hud-diff-badge').classList.contains('nightmare') && !q('#hud-diff-badge').classList.contains('hard'), 'nightmare HUD badge wrong: ' + q('#hud-diff-badge').textContent + ' / ' + q('#hud-diff-badge').className);
    assert(q('#cd-diff-badge').textContent === '噩梦暴走 · +50% 得分' && q('#cd-diff-badge').classList.contains('nightmare'), 'nightmare countdown badge wrong: ' + q('#cd-diff-badge').textContent + ' / ' + q('#cd-diff-badge').className);
    assert(q('#lan-host-diff .diff-pill.nightmare.active') && !q('#lan-host-diff .diff-pill.normal.active') && !q('#lan-host-diff .diff-pill.hard.active'), 'LAN host picker not nightmare active');
    assert(q('#lan-guest-diff-badge').textContent === '噩梦暴走' && q('#lan-guest-diff-badge').classList.contains('nightmare'), 'guest badge not nightmare: ' + q('#lan-guest-diff-badge').textContent);
    assert(qa('#res-diff-list .diff-btn').length === 3 && q('#res-diff-list .diff-btn.nightmare.active'), 'results picker not nightmare active');
    assert(q('#res-diff-list .diff-btn[data-diff-id="nightmare"]').getAttribute('aria-pressed') === 'true', 'results nightmare aria-pressed wrong');

    // nightmare -> normal
    q('#diff-select .diff-card[data-diff-id="normal"]').click();
    assert(G.difficulty === 'normal' && localStorage.getItem('baoli_moto_diff_v1') === 'normal', 'normal switch/persist failed: ' + G.difficulty + '/' + localStorage.getItem('baoli_moto_diff_v1'));
    assert(document.documentElement.dataset.diff === 'normal', 'data-diff not normal after toggle back');
    assert(q('#diff-select .diff-card.normal.active') && !q('#diff-select .diff-card.hard.active') && !q('#diff-select .diff-card.nightmare.active'), 'normal card not active after toggle back');
    assert(q('#hud-diff-badge').textContent === '标准' && q('#hud-diff-badge').classList.contains('normal'), 'HUD badge did not reset to normal');
    assert(q('#cd-diff-badge').textContent === '标准狂飙' && q('#cd-diff-badge').classList.contains('normal'), 'countdown badge did not reset to normal');
    assert(q('#res-diff-list .diff-btn.normal.active') && !q('#res-diff-list .diff-btn.hard.active') && !q('#res-diff-list .diff-btn.nightmare.active'), 'results picker did not reset to normal');

    // --- best-record isolation ---
    const normalKey = dbg.bestRecordKey('neon', 'normal');
    const hardKey = dbg.bestRecordKey('neon', 'hard');
    const nightmareKey = dbg.bestRecordKey('neon', 'nightmare');
    assert(normalKey === 'baoli_moto_best_v1', 'normal neon key must stay legacy baoli_moto_best_v1, got ' + normalKey);
    assert(hardKey === 'baoli_moto_best_v1:hard', 'hard neon key expected baoli_moto_best_v1:hard, got ' + hardKey);
    assert(nightmareKey === 'baoli_moto_best_v1:nightmare', 'nightmare neon key expected baoli_moto_best_v1:nightmare, got ' + nightmareKey);
    assert(dbg.bestRecordKey('chixiu', 'normal') === 'baoli_moto_best_chixiu_v1', 'chixiu normal key mismatch: ' + dbg.bestRecordKey('chixiu', 'normal'));
    assert(dbg.bestRecordKey('chixiu', 'hard') === 'baoli_moto_best_chixiu_v1:hard', 'chixiu hard key mismatch: ' + dbg.bestRecordKey('chixiu', 'hard'));
    assert(dbg.bestRecordKey('chixiu', 'nightmare') === 'baoli_moto_best_chixiu_v1:nightmare', 'chixiu nightmare key mismatch: ' + dbg.bestRecordKey('chixiu', 'nightmare'));
    localStorage.removeItem(normalKey);
    localStorage.removeItem(hardKey);
    localStorage.removeItem(nightmareKey);
    const nRec = { score: 1234, grade: 'B', gradeIdx: 2, title: '标准纪录', time: 180, placement: 3 };
    const hRec = { score: 4321, grade: 'S', gradeIdx: 5, title: '地狱纪录', time: 160, placement: 1 };
    const nmRec = { score: 7654, grade: 'SS', gradeIdx: 6, title: '噩梦纪录', time: 150, placement: 1 };
    localStorage.setItem(normalKey, JSON.stringify(nRec));
    localStorage.setItem(hardKey, JSON.stringify(hRec));
    localStorage.setItem(nightmareKey, JSON.stringify(nmRec));
    q('#diff-select .diff-card[data-diff-id="hard"]').click();
    assert(G.best && G.best.score === 4321, 'hard tier did not load hard best: ' + JSON.stringify(G.best));
    assert(q('#title-best').textContent.includes('S') && q('#title-best').textContent.includes('4,321') && q('#title-best').textContent.includes('地狱纪录'), 'title hard best display wrong: ' + q('#title-best').textContent);
    assert(q('#best-hud').textContent.includes('4,321'), 'HUD hard best display wrong: ' + q('#best-hud').textContent);
    assert(JSON.parse(localStorage.getItem(normalKey)).score === 1234, 'hard switch clobbered normal record');
    assert(JSON.parse(localStorage.getItem(nightmareKey)).score === 7654, 'hard switch clobbered nightmare record');
    q('#diff-select .diff-card[data-diff-id="nightmare"]').click();
    assert(G.best && G.best.score === 7654, 'nightmare tier did not load nightmare best: ' + JSON.stringify(G.best));
    assert(q('#title-best').textContent.includes('SS') && q('#title-best').textContent.includes('7,654') && q('#title-best').textContent.includes('噩梦纪录'), 'title nightmare best display wrong: ' + q('#title-best').textContent);
    assert(q('#best-hud').textContent.includes('7,654'), 'HUD nightmare best display wrong: ' + q('#best-hud').textContent);
    assert(JSON.parse(localStorage.getItem(normalKey)).score === 1234, 'nightmare switch clobbered normal record');
    assert(JSON.parse(localStorage.getItem(hardKey)).score === 4321, 'nightmare switch clobbered hard record');
    q('#diff-select .diff-card[data-diff-id="normal"]').click();
    assert(G.best && G.best.score === 1234, 'normal tier did not load normal best: ' + JSON.stringify(G.best));
    assert(q('#title-best').textContent.includes('B') && q('#title-best').textContent.includes('1,234') && q('#title-best').textContent.includes('标准纪录'), 'title normal best display wrong: ' + q('#title-best').textContent);
    assert(q('#best-hud').textContent.includes('1,234'), 'HUD normal best display wrong: ' + q('#best-hud').textContent);
    assert(JSON.parse(localStorage.getItem(hardKey)).score === 4321, 'normal switch clobbered hard record');
    assert(JSON.parse(localStorage.getItem(nightmareKey)).score === 7654, 'normal switch clobbered nightmare record');
    q('#diff-select .diff-card[data-diff-id="normal"]').click();
    assert(G.best && G.best.score === 1234, 're-clicking normal should refresh same best');
    q('#diff-select .diff-card[data-diff-id="hard"]').click();
    assert(G.difficulty === 'hard' && G.best && G.best.score === 4321, 're-switching to hard should refresh hard best: ' + JSON.stringify(G.best));

    out.ui = {
      defaultDifficulty: 'normal',
      toggle: { hard: 'hard', nightmare: 'nightmare', normal: 'normal' },
      badges: { hudHard: '地狱', cdHard: '地狱暴走 · +25% 得分', hudNightmare: '噩梦', cdNightmare: '噩梦暴走 · +50% 得分' },
      bestKeys: { normal: normalKey, hard: hardKey, nightmare: nightmareKey },
      bestSwitch: { normalScore: 1234, hardScore: 4321, nightmareScore: 7654 },
    };
    return out;
  })()`);
  console.log('diffUi:', JSON.stringify(diffUi));

  // -------------------------------------------------------------------------
  // I2. Hard-mode balance: catchable Boss tether, trailing cap, +1 respawn cap
  // -------------------------------------------------------------------------
  const diffBalance = await page.eval(`(() => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};
    assert(G.difficulty === 'hard', 'hard balance test must start in hard: ' + G.difficulty);
    const D = dbg.getDifficultyPreset();
    assert(D.id === 'hard' && D.name === '地狱暴走' && D.scoreMult === 1.25 && D.speedCap === 75 && D.respawnBonus === 1, 'hard preset fields wrong: ' + JSON.stringify({ id: D.id, name: D.name, scoreMult: D.scoreMult, speedCap: D.speedCap, respawnBonus: D.respawnBonus }));

    // --- Boss >25m ahead cruises <= 51.0 m/s ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    let p = H.prepPlayer(G.player);
    p.z = 1500; p.lat = 0; p.speed = 46; p.invuln = 999;
    dbg.INPUT.keys = { KeyW: true };
    const boss = G.ais.find(a => a.boss);
    assert(boss, 'neon roster missing boss');
    H.resetAI(boss, p.z + 40, 0, 46);
    boss.summonCd = 1e6; boss.summonCount = 0; boss.nitroCd = 1e6; boss.nitroT = 0;
    boss.draftCharge = 0; boss.draftT = 0; boss.drafting = false; boss.cooldown = 1e6; boss.health = boss.healthMax;
    let maxBossSpeed = 0;
    for (let k = 0; k < 150; k++) {
      dbg.sim(1 / 60);
      p.invuln = 999;
      if (boss.speed > maxBossSpeed) maxBossSpeed = boss.speed;
    }
    const cruiseGap = boss.z - p.z;
    assert(boss.alive && !boss.finished, 'boss inactive during hard cruise test');
    assert(cruiseGap > 25, 'hard boss did not remain >25m ahead: gap=' + cruiseGap.toFixed(1));
    assert(maxBossSpeed <= 51.0, 'hard boss cruise exceeded 51.0 m/s: max=' + maxBossSpeed.toFixed(2));
    assert(boss.speed <= 51.0 && boss.speed >= 45, 'hard boss cruise expected 45-51 m/s, got ' + boss.speed.toFixed(2));
    out.bossCruise = { maxSpeed: +maxBossSpeed.toFixed(2), speed: +boss.speed.toFixed(2), gap: +cruiseGap.toFixed(1) };

    // --- Boss far ahead (>120m) tethers <= 49.5 m/s ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1500; p.lat = 0; p.speed = 40; p.invuln = 999;
    dbg.INPUT.keys = {};
    const farBoss = G.ais.find(a => a.boss);
    H.resetAI(farBoss, p.z + 140, 0, 48);
    farBoss.summonCd = 1e6; farBoss.summonCount = 0; farBoss.nitroCd = 1e6; farBoss.nitroT = 0;
    farBoss.draftCharge = 0; farBoss.draftT = 0; farBoss.drafting = false; farBoss.cooldown = 1e6; farBoss.health = farBoss.healthMax;
    let maxFarSpeed = 0, minFarGap = 1e9;
    for (let k = 0; k < 180; k++) {
      dbg.sim(1 / 60);
      p.invuln = 999;
      const g = farBoss.z - p.z;
      if (g < minFarGap) minFarGap = g;
      if (farBoss.speed > maxFarSpeed) maxFarSpeed = farBoss.speed;
    }
    assert(minFarGap > 120, 'far-ahead boss gap dropped to <=120m: minGap=' + minFarGap.toFixed(1));
    assert(maxFarSpeed <= 49.5, 'far-ahead boss exceeded 49.5 m/s tether: max=' + maxFarSpeed.toFixed(2));
    assert(farBoss.speed >= 44, 'far-ahead boss tether sped down too far: ' + farBoss.speed.toFixed(2));
    out.bossFarAhead = { maxSpeed: +maxFarSpeed.toFixed(2), speed: +farBoss.speed.toFixed(2), minGap: +minFarGap.toFixed(1) };

    // --- Catchable with nitro + drafting: player measurably closes on Boss ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1500; p.lat = 0; p.speed = 46; p.nitro = p.nitroMax; p.invuln = 999;
    dbg.INPUT.keys = { KeyW: true, Space: true };
    const chaseBoss = G.ais.find(a => a.boss);
    H.resetAI(chaseBoss, p.z + 40, 0, 46);
    chaseBoss.summonCd = 1e6; chaseBoss.summonCount = 0; chaseBoss.nitroCd = 1e6; chaseBoss.nitroT = 0;
    chaseBoss.draftCharge = 0; chaseBoss.draftT = 0; chaseBoss.drafting = false; chaseBoss.cooldown = 1e6; chaseBoss.health = chaseBoss.healthMax; chaseBoss.lightningSlowT = 0;
    const chaseStart = chaseBoss.z - p.z;
    let sawDraft = false, sawBoost = false;
    for (let k = 0; k < 180; k++) {
      p.lat = 0; p.latVel = 0;
      dbg.sim(1 / 60);
      p.invuln = 999;
      if (p.drafting) sawDraft = true;
      if (p.boosting) sawBoost = true;
      if (G.state !== 'race') break;
    }
    const chaseEnd = chaseBoss.z - p.z;
    const closed = chaseStart - chaseEnd;
    assert(G.state === 'race', 'catchability race ended early: ' + G.state);
    assert(sawBoost && p.nitro < p.nitroMax, 'player nitro never engaged: boosting=' + sawBoost + ' nitro=' + p.nitro.toFixed(1));
    assert(sawDraft, 'player drafting never engaged while chasing boss: charge=' + p.draftCharge + ' draftT=' + p.draftT);
    assert(closed > 10, 'nitro/draft player did not measurably close on boss: gap ' + chaseStart + ' -> ' + chaseEnd.toFixed(1));
    out.catchable = {
      gapStart: chaseStart, gapEnd: +chaseEnd.toFixed(2), closed: +closed.toFixed(2),
      sawDraft, sawBoost, nitroLeft: +p.nitro.toFixed(1), playerSpeed: +p.speed.toFixed(2), bossSpeed: +chaseBoss.speed.toFixed(2),
    };

    // --- Trailing hard AIs stay <= 75.0 m/s even with nitro + draft ---
    const trailing = [];
    const runners = [G.ais.find(a => a.boss), G.ais.find(a => a.tier === 3 && !a.boss)];
    for (const runner of runners) {
      assert(runner, 'missing hard trailing runner');
      H.resetRace(); H.parkAIs(); H.clearWorld();
      const pp = H.prepPlayer(G.player);
      pp.z = 1500; pp.lat = 0; pp.speed = 46; pp.invuln = 999;
      dbg.INPUT.keys = { KeyW: true };
      H.resetAI(runner, pp.z - 400, 0, 60);
      runner.summonCd = 1e6; runner.summonCount = 0;
      runner.nitroT = 5; runner.nitroKind = 'nitro'; runner.boosting = true; runner.nitroCd = 0;
      runner.draftCharge = 1; runner.draftT = 5; runner.drafting = true;
      runner.preferSide = 1;
      const lead = H.cloneHuman(1, runner.z + 15, 0);
      lead.invuln = 999; lead.alive = true; lead.crashTimer = 0; lead.speed = 45; lead.input = { KeyW: true };
      G.humans = [pp, lead];
      let maxSpeed = 0, sawRunnerDraft = false, sawRunnerNitro = false;
      for (let k = 0; k < 45; k++) {
        dbg.sim(1 / 60);
        pp.invuln = 999;
        if (runner.drafting) sawRunnerDraft = true;
        if (runner.nitroT > 0 && runner.boosting) sawRunnerNitro = true;
        if (runner.speed > maxSpeed) maxSpeed = runner.speed;
      }
      const behind = runner.z - pp.z;
      assert(behind < -200, runner.name + ' did not stay behind hard rubber-band: dz=' + behind.toFixed(1));
      assert(sawRunnerDraft && runner.draftCharge > 0.5, runner.name + ' hard draft did not stay active');
      assert(sawRunnerNitro && runner.boosting && runner.nitroT > 0, runner.name + ' hard nitro did not stay active');
      assert(maxSpeed <= 75.01, runner.name + ' trailing hard speed exceeded 75 cap: max=' + maxSpeed.toFixed(2));
      assert(maxSpeed >= 74.5, runner.name + ' trailing hard stacking did not reach 75 cap: max=' + maxSpeed.toFixed(2));
      trailing.push({ name: runner.name, tier: runner.tier, maxSpeed: +maxSpeed.toFixed(2), behind: +behind.toFixed(1), draftCharge: +runner.draftCharge.toFixed(2), nitroT: +runner.nitroT.toFixed(2) });
      G.humans = [G.player];
    }
    out.trailingCap = trailing;

    // --- Hard respawn cap = normal + 1 on neon and chixiu ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 0; p.invuln = 999;
    const neonLow = G.ais.find(a => a.tier <= 1 && !a.boss);
    const neonMid = G.ais.find(a => a.tier === 2 && !a.boss);
    const neonHigh = G.ais.find(a => a.tier === 3 && !a.boss);
    const neonBoss = G.ais.find(a => a.boss);
    assert(neonLow && neonMid && neonHigh && neonBoss, 'neon roster missing tier samples');
    assert(dbg.maxRespawnsForAI(neonLow) === 2, 'hard neon tier0-1 cap expected 2, got ' + dbg.maxRespawnsForAI(neonLow));
    assert(dbg.maxRespawnsForAI(neonMid) === 3, 'hard neon tier2 cap expected 3, got ' + dbg.maxRespawnsForAI(neonMid));
    assert(dbg.maxRespawnsForAI(neonHigh) === 3, 'hard neon tier3 cap expected 3, got ' + dbg.maxRespawnsForAI(neonHigh));
    assert(dbg.maxRespawnsForAI(neonBoss) === 3, 'hard neon tier4 cap expected 3, got ' + dbg.maxRespawnsForAI(neonBoss));
    out.neonCaps = { low: dbg.maxRespawnsForAI(neonLow), tier2: dbg.maxRespawnsForAI(neonMid), elite: dbg.maxRespawnsForAI(neonHigh), boss: dbg.maxRespawnsForAI(neonBoss) };
    // Verify a hard neon tier0-1 rider actually gets its first respawn (Boss recall test later lives in normal)
    H.resetAI(neonLow, 1001.5, 1.2, 0);
    neonLow.health = 1; neonLow.stunT = 5;
    dbg.attack(1);
    let downed = false;
    for (let k = 0; k < 80; k++) {
      dbg.sim(1 / 60);
      if (!neonLow.alive) { downed = true; break; }
    }
    assert(downed, 'hard neon low-tier AI was not knocked down');
    assert(neonLow.eliminated === false && neonLow.crashTimer > 0, 'hard neon low-tier should be respawn-pending: ' + JSON.stringify({ elim: neonLow.eliminated, timer: neonLow.crashTimer }));
    p.invuln = 999;
    dbg.sim(3.2);
    assert(neonLow.alive === true && neonLow.eliminated === false && neonLow.respawns === 1, 'hard neon low-tier first respawn mismatch: ' + JSON.stringify({ alive: neonLow.alive, elim: neonLow.eliminated, respawns: neonLow.respawns }));

    document.getElementById('btn-pause-quit').click();
    assert(G.state === 'title', 'pause-quit did not return title after hard balance: ' + G.state);
    document.querySelector('#map-select .map-card[data-map-id="chixiu"]').click();
    assert(dbg.mapInfo().id === 'chixiu', 'chixiu map did not activate: ' + dbg.mapInfo().id);
    const cLow = G.ais.find(a => a.tier <= 1 && !a.boss);
    const cMid = G.ais.find(a => a.tier === 2 && !a.boss);
    const cHigh = G.ais.find(a => a.tier === 3 && !a.boss);
    const cBoss = G.ais.find(a => a.boss);
    assert(cLow && cMid && cHigh && cBoss, 'chixiu roster missing tier samples');
    assert(dbg.maxRespawnsForAI(cLow) === 3, 'hard chixiu tier0-1 cap expected 3, got ' + dbg.maxRespawnsForAI(cLow));
    assert(dbg.maxRespawnsForAI(cMid) === 4, 'hard chixiu tier2 cap expected 4, got ' + dbg.maxRespawnsForAI(cMid));
    assert(dbg.maxRespawnsForAI(cHigh) === 4, 'hard chixiu tier3 cap expected 4, got ' + dbg.maxRespawnsForAI(cHigh));
    assert(dbg.maxRespawnsForAI(cBoss) === 4, 'hard chixiu tier4 cap expected 4, got ' + dbg.maxRespawnsForAI(cBoss));
    out.chixiuCaps = { low: dbg.maxRespawnsForAI(cLow), tier2: dbg.maxRespawnsForAI(cMid), elite: dbg.maxRespawnsForAI(cHigh), boss: dbg.maxRespawnsForAI(cBoss) };
    document.querySelector('#map-select .map-card[data-map-id="neon"]').click();
    assert(dbg.mapInfo().id === 'neon' && G.difficulty === 'hard', 'did not return to neon hard: ' + dbg.mapInfo().id + '/' + G.difficulty);
    return out;
  })()`);
  console.log('diffBalance:', JSON.stringify(diffBalance));

  // -------------------------------------------------------------------------
  // I2b. Nightmare (3rd tier) raw v1 balance: high boss cruise with no
  // far-ahead tether, uncapped trailing stacking to 82 cap, unlimited respawns
  // -------------------------------------------------------------------------
  const nightmareBalance = await page.eval(`(() => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};
    const q = (sel) => document.querySelector(sel);
    assert(G.state === 'title' && G.difficulty === 'hard', 'nightmare balance test must start title/hard: ' + G.state + '/' + G.difficulty);
    q('#diff-select .diff-card[data-diff-id="nightmare"]').click();
    assert(G.difficulty === 'nightmare' && localStorage.getItem('baoli_moto_diff_v1') === 'nightmare', 'nightmare select failed: ' + G.difficulty);
    const D = dbg.getDifficultyPreset();
    assert(D.id === 'nightmare' && D.name === '噩梦暴走' && D.en === 'NIGHTMARE' && D.short === '噩梦', 'nightmare preset identity wrong: ' + JSON.stringify({ id: D.id, name: D.name, en: D.en, short: D.short }));
    assert(JSON.stringify(D.tierPace) === JSON.stringify([1.00, 1.04, 1.08, 1.12, 1.15]), 'nightmare tierPace mismatch: ' + JSON.stringify(D.tierPace));
    assert(JSON.stringify(D.aheadFloor) === JSON.stringify([0.84, 0.86, 0.91, 0.95, 0.97]), 'nightmare aheadFloor mismatch: ' + JSON.stringify(D.aheadFloor));
    assert(JSON.stringify(D.behindCap) === JSON.stringify([1.14, 1.18, 1.28, 1.38, 1.44]), 'nightmare behindCap mismatch: ' + JSON.stringify(D.behindCap));
    assert(D.speedCap === 82 && D.nitroRbCap === null && D.extraCap === null && D.farAheadFloor === null && D.unlimitedRespawns === true && D.scoreMult === 1.50, 'nightmare raw v1 fields mismatch: ' + JSON.stringify({ speedCap: D.speedCap, nitroRbCap: D.nitroRbCap, extraCap: D.extraCap, farAheadFloor: D.farAheadFloor, unlimitedRespawns: D.unlimitedRespawns, scoreMult: D.scoreMult }));

    // --- Boss >25m ahead cruises high (~56-58 m/s), raw v1 uncapped pace ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    let p = H.prepPlayer(G.player);
    p.z = 1500; p.lat = 0; p.speed = 46; p.invuln = 999;
    dbg.INPUT.keys = { KeyW: true };
    const boss = G.ais.find(a => a.boss);
    assert(boss, 'neon roster missing boss');
    H.resetAI(boss, p.z + 40, 0, 46);
    boss.summonCd = 1e6; boss.summonCount = 0; boss.nitroCd = 1e6; boss.nitroT = 0;
    boss.draftCharge = 0; boss.draftT = 0; boss.drafting = false; boss.cooldown = 1e6; boss.health = boss.healthMax;
    boss.lightningSlowT = 0; boss.lightningRes = 0;
    let maxBossSpeed = 0;
    for (let k = 0; k < 150; k++) {
      dbg.sim(1 / 60);
      p.invuln = 999;
      if (boss.speed > maxBossSpeed) maxBossSpeed = boss.speed;
    }
    const cruiseGap = boss.z - p.z;
    assert(boss.alive && !boss.finished, 'nightmare boss inactive during cruise test');
    assert(cruiseGap > 25, 'nightmare boss did not remain >25m ahead: gap=' + cruiseGap.toFixed(1));
    assert(maxBossSpeed <= 58.0 && maxBossSpeed >= 55.5, 'nightmare boss cruise speed expected 56-58 m/s: max=' + maxBossSpeed.toFixed(2));
    assert(boss.speed <= 58.0 && boss.speed >= 55.5, 'nightmare boss final cruise expected 56-58 m/s, got ' + boss.speed.toFixed(2));
    out.bossCruise = { maxSpeed: +maxBossSpeed.toFixed(2), speed: +boss.speed.toFixed(2), gap: +cruiseGap.toFixed(1) };

    // --- Far-ahead boss has NO tether: keeps ~56-58 m/s even at >120m gap ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1500; p.lat = 0; p.speed = 40; p.invuln = 999;
    dbg.INPUT.keys = {};
    const farBoss = G.ais.find(a => a.boss);
    H.resetAI(farBoss, p.z + 140, 0, 48);
    farBoss.summonCd = 1e6; farBoss.summonCount = 0; farBoss.nitroCd = 1e6; farBoss.nitroT = 0;
    farBoss.draftCharge = 0; farBoss.draftT = 0; farBoss.drafting = false; farBoss.cooldown = 1e6; farBoss.health = farBoss.healthMax;
    farBoss.lightningSlowT = 0; farBoss.lightningRes = 0;
    let maxFarSpeed = 0, minFarGap = 1e9;
    for (let k = 0; k < 180; k++) {
      dbg.sim(1 / 60);
      p.invuln = 999;
      const g = farBoss.z - p.z;
      if (g < minFarGap) minFarGap = g;
      if (farBoss.speed > maxFarSpeed) maxFarSpeed = farBoss.speed;
    }
    assert(minFarGap > 120, 'nightmare far-ahead boss gap dropped to <=120m: minGap=' + minFarGap.toFixed(1));
    assert(maxFarSpeed <= 58.0 && maxFarSpeed >= 55.5, 'nightmare far-ahead boss should keep raw v1 pace without tether: max=' + maxFarSpeed.toFixed(2));
    assert(farBoss.speed >= 55.5, 'nightmare far-ahead boss slowed by tether: ' + farBoss.speed.toFixed(2));
    out.bossFarAhead = { maxSpeed: +maxFarSpeed.toFixed(2), speed: +farBoss.speed.toFixed(2), minGap: +minFarGap.toFixed(1) };

    // --- Trailing AI with behind rubber-band + nitro + draft can exceed 75 up to 82 cap ---
    const trailing = [];
    const runners = [G.ais.find(a => a.boss), G.ais.find(a => a.tier === 3 && !a.boss)];
    for (const runner of runners) {
      assert(runner, 'missing nightmare trailing runner');
      H.resetRace(); H.parkAIs(); H.clearWorld();
      const pp = H.prepPlayer(G.player);
      pp.z = 1500; pp.lat = 0; pp.speed = 46; pp.invuln = 999;
      dbg.INPUT.keys = { KeyW: true };
      H.resetAI(runner, pp.z - 400, 0, 60);
      runner.summonCd = 1e6; runner.summonCount = 0;
      runner.nitroT = 5; runner.nitroKind = 'nitro'; runner.boosting = true; runner.nitroCd = 0;
      runner.draftCharge = 1; runner.draftT = 5; runner.drafting = true;
      runner.preferSide = 1;
      const lead = H.cloneHuman(1, runner.z + 15, 0);
      lead.invuln = 999; lead.alive = true; lead.crashTimer = 0; lead.speed = 45; lead.input = { KeyW: true };
      G.humans = [pp, lead];
      let maxSpeed = 0, sawRunnerDraft = false, sawRunnerNitro = false;
      for (let k = 0; k < 90; k++) {
        lead.z = runner.z + 15; lead.lat = runner.lat;
        dbg.sim(1 / 60);
        pp.invuln = 999;
        if (runner.drafting) sawRunnerDraft = true;
        if (runner.nitroT > 0 && runner.boosting) sawRunnerNitro = true;
        if (runner.speed > maxSpeed) maxSpeed = runner.speed;
      }
      const behind = runner.z - pp.z;
      assert(behind < -200, runner.name + ' did not stay behind nightmare rubber-band: dz=' + behind.toFixed(1));
      assert(sawRunnerDraft, runner.name + ' nightmare draft did not stay active');
      assert(sawRunnerNitro && runner.boosting && runner.nitroT > 0, runner.name + ' nightmare nitro did not stay active');
      assert(maxSpeed <= 82.01, runner.name + ' trailing nightmare speed exceeded 82 cap: max=' + maxSpeed.toFixed(2));
      assert(maxSpeed > 75.01, runner.name + ' trailing nightmare speed did not exceed 75: max=' + maxSpeed.toFixed(2));
      assert(maxSpeed >= 81.5, runner.name + ' trailing nightmare stacking did not reach 82 cap: max=' + maxSpeed.toFixed(2));
      trailing.push({ name: runner.name, tier: runner.tier, maxSpeed: +maxSpeed.toFixed(2), behind: +behind.toFixed(1), draftCharge: +runner.draftCharge.toFixed(2), nitroT: +runner.nitroT.toFixed(2) });
      G.humans = [G.player];
    }
    out.trailingCap = trailing;

    // --- Unlimited AI respawns: Infinity cap, 5 knockdowns all respawn, never eliminated ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    p = H.prepPlayer(G.player);
    p.z = 1000; p.lat = 0; p.speed = 0; p.invuln = 999;
    const neonLow = G.ais.find(a => a.tier <= 1 && !a.boss);
    const neonMid = G.ais.find(a => a.tier === 2 && !a.boss);
    const neonHigh = G.ais.find(a => a.tier === 3 && !a.boss);
    const neonBoss = G.ais.find(a => a.boss);
    assert(neonLow && neonMid && neonHigh && neonBoss, 'neon roster missing tier samples');
    assert(dbg.maxRespawnsForAI(neonLow) === Infinity, 'nightmare low-tier maxRespawns expected Infinity, got ' + dbg.maxRespawnsForAI(neonLow));
    assert(dbg.maxRespawnsForAI(neonMid) === Infinity, 'nightmare tier2 maxRespawns expected Infinity, got ' + dbg.maxRespawnsForAI(neonMid));
    assert(dbg.maxRespawnsForAI(neonHigh) === Infinity, 'nightmare tier3 maxRespawns expected Infinity, got ' + dbg.maxRespawnsForAI(neonHigh));
    assert(dbg.maxRespawnsForAI(neonBoss) === Infinity, 'nightmare boss maxRespawns expected Infinity, got ' + dbg.maxRespawnsForAI(neonBoss));
    out.neonCaps = { low: dbg.maxRespawnsForAI(neonLow), tier2: dbg.maxRespawnsForAI(neonMid), elite: dbg.maxRespawnsForAI(neonHigh), boss: dbg.maxRespawnsForAI(neonBoss) };

    const reviveKeepRespawns = (ai, z = 1001.5, lat = 1.2) => {
      ai.alive = true; ai.finished = false; ai.finishOrder = 0; ai.finishTime = 0;
      ai.crashTimer = 0; ai.invuln = 0; ai.health = 1; ai.stunT = 5; ai.hitFlinch = 0;
      ai.z = z; ai.lat = lat; ai.latVel = 0; ai.speed = 0; ai.lean = 0; ai.steerVis = 0;
      ai.cooldown = 1e6; ai.envCd = 1e6; ai.nitroCd = 1e6; ai.atk = null; ai.attackAnim = null;
      ai.lightningSlowT = 0; ai.lightningRes = 0; ai.lightningResT = 0;
      ai.nitroT = 0; ai.nitroKind = ''; ai.boosting = false;
      ai.reinforceT = 0; ai.reinforceTarget = null; ai.replyDelay = 0; ai.replyTone = '';
      ai.bubbleT = 0; ai.bubbleText = ''; ai.bubbleTone = ''; ai.bubbleMaxT = 0;
      ai.draftCharge = 0; ai.draftT = 0; ai.drafting = false;
      ai.blockChance = 0; ai.blocking = false; ai.cruiseLat = lat; ai.cruiseTimer = 1e6;
      return ai;
    };
    const prepAttacker = (p) => {
      p.alive = true; p.crashTimer = 0; p.finished = false; p.invuln = 999;
      p.z = 1000; p.lat = 0; p.speed = 0; p.latVel = 0; p.lean = 0; p.steerVis = 0;
      p.blocking = false; p.blockT = 0; p.parryLock = 0; p.attackAnim = null; p.attackCooldown = 0;
      p.hitFlinch = 0; p.combo = 0; p.comboTime = 0; p.stunT = 0; p.guard = p.guardMax;
      p.boosting = false; p._wasBoost = false; p.itemSlot = null; p.shieldT = 0; p.ramT = 0;
      p.weaponCharges = 0; p.weaponT = 0; p.empSlowT = 0; p.lightningSlowT = 0;
      p.lightningRes = 0; p.lightningResT = 0; p.health = p.maxHealth;
      p.draftCharge = 0; p.draftT = 0; p.drafting = false; p._wasDraft = false;
      return p;
    };
    const strikeUntilDown = (ai) => {
      dbg.attack(1);
      for (let k = 0; k < 80; k++) {
        dbg.sim(1 / 60);
        if (!ai.alive) return ai.crashTimer;
      }
      throw new Error('kick did not knock down nightmare AI ' + ai.name + ' alive=' + ai.alive + ' hp=' + ai.health + ' stun=' + ai.stunT);
    };
    const knockTimers = [];
    for (let i = 0; i < 5; i++) {
      reviveKeepRespawns(neonLow);
      prepAttacker(p);
      const crashTimer = strikeUntilDown(neonLow);
      assert(neonLow.alive === false && neonLow.eliminated === false && neonLow.crashTimer > 0, 'nightmare knockdown #' + (i + 1) + ' not respawn-pending: ' + JSON.stringify({ alive: neonLow.alive, elim: neonLow.eliminated, timer: neonLow.crashTimer }));
      assert(crashTimer > 0 && crashTimer <= 2.8, 'nightmare knockdown #' + (i + 1) + ' crashTimer out of range: ' + crashTimer);
      knockTimers.push(+crashTimer.toFixed(2));
      prepAttacker(p);
      dbg.sim(3.2);
      assert(neonLow.alive === true && neonLow.eliminated === false && neonLow.respawns === i + 1, 'nightmare respawn #' + (i + 1) + ' failed: ' + JSON.stringify({ alive: neonLow.alive, elim: neonLow.eliminated, respawns: neonLow.respawns }));
    }
    out.unlimitedRespawns = { cap: 'Infinity', knockdowns: 5, respawns: neonLow.respawns, eliminated: neonLow.eliminated, crashTimers: knockTimers };

    document.getElementById('btn-pause-quit').click();
    assert(G.state === 'title', 'pause-quit did not return title after nightmare balance: ' + G.state);
    q('#diff-select .diff-card[data-diff-id="hard"]').click();
    assert(G.difficulty === 'hard', 'nightmare balance cleanup did not restore hard: ' + G.difficulty);
    return out;
  })()`);
  console.log('nightmareBalance:', JSON.stringify(nightmareBalance));

  // -------------------------------------------------------------------------
  // I3. Hard verdict +25% bonus & solo results difficulty switch before retry
  // -------------------------------------------------------------------------
  const diffVerdict = await page.eval(`(async () => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};
    const q = (sel) => document.querySelector(sel);
    const qa = (sel) => Array.from(document.querySelectorAll(sel));
    assert(G.state === 'title' && G.difficulty === 'hard', 'hard verdict test must start title/hard: ' + G.state + '/' + G.difficulty);
    const normalKey = dbg.bestRecordKey('neon', 'normal');
    const hardKey = dbg.bestRecordKey('neon', 'hard');
    const sentinel = { score: 1111, grade: 'C', gradeIdx: 1, title: '标准保留', time: 191, placement: 5 };
    localStorage.setItem(normalKey, JSON.stringify(sentinel));
    localStorage.removeItem(hardKey);
    q('#diff-select .diff-card[data-diff-id="hard"]').click();
    assert(G.best === null, 'hard best should reload as empty after clear: ' + JSON.stringify(G.best));
    assert(JSON.parse(localStorage.getItem(normalKey)).score === 1111, 'normal sentinel lost on hard refresh');

    // --- Hard race finish -> verdict +25% ---
    H.resetRace(); H.parkAIs(); H.clearWorld();
    const p = H.prepPlayer(G.player);
    p.invuln = 999; p.health = 80;
    G.stats.placement = 1; G.stats.takedowns = 3; G.stats.maxCombo = 8; G.stats.parries = 2; G.stats.nearMisses = 5; G.stats.healthLeft = 80; G.stats.time = 150; G.stats.topSpeed = 60; G.stats.crashes = 0; G.stats.bossDefeated = false; G.stats.overdrives = 0;
    dbg.setTime(150);
    dbg.setScore('combat', 4000); dbg.setScore('style', 1000); dbg.setScore('sector', 1000); dbg.setScore('finish', 0);
    dbg.finishNow();
    const res = dbg.results();
    assert(G.state === 'results' && res.verdict, 'hard race did not enter results: ' + G.state + ' ' + JSON.stringify(res));
    const v = G.verdict;
    const raw = G.score.combat + G.score.style + G.score.sector + G.score.finish;
    assert(v.difficulty === 'hard' && v.difficultyName === '地狱暴走', 'hard verdict difficulty labels wrong: ' + JSON.stringify({ difficulty: v.difficulty, name: v.difficultyName }));
    assert(v.diffBonus > 0, 'hard diffBonus expected >0, got ' + v.diffBonus);
    assert(v.diffBonus === Math.round(raw * 0.25), 'hard diffBonus expected 25% of raw ' + raw + ', got ' + v.diffBonus);
    assert(v.score === raw + v.diffBonus, 'hard verdict score expected raw+bonus ' + (raw + v.diffBonus) + ', got ' + v.score);
    assert(G.score.total === v.score, 'G.score.total not synced to hard verdict total: ' + G.score.total + ' vs ' + v.score);
    assert(v.breakdown.some(r => r.label === '地狱加成' && r.en === 'INFERNO +25%'), 'hard breakdown missing 地狱加成 row');
    assert(q('#res-breakdown').textContent.includes('地狱加成') && q('#res-breakdown').textContent.includes('INFERNO +25%'), 'DOM breakdown missing 地狱加成: ' + q('#res-breakdown').textContent);
    assert(qa('#res-breakdown .bd-row').length === 5, 'hard breakdown row count expected 5, got ' + qa('#res-breakdown .bd-row').length);
    assert(q('#res-badges .badge.hard'), 'hard results missing .badge.hard: ' + q('#res-badges').innerHTML);
    assert(q('#res-badges .badge.hard').textContent.includes('地狱暴走 ×1.25'), 'hard badge text wrong: ' + q('#res-badges .badge.hard').textContent);
    assert(q('#res-strip').textContent.includes('地狱暴走') && q('#res-strip .strip-diff.hard'), 'res-strip missing hard difficulty: ' + q('#res-strip').innerHTML);
    assert(JSON.parse(localStorage.getItem(hardKey)).score === v.score, 'hard verdict did not write hard key: ' + localStorage.getItem(hardKey));
    assert(JSON.parse(localStorage.getItem(normalKey)).score === 1111, 'hard verdict clobbered normal best key');
    assert(G.best && G.best.score === v.score, 'G.best not updated by hard verdict: ' + JSON.stringify(G.best));
    assert(qa('#res-diff-list .diff-btn').length === 3 && q('#res-diff-list .diff-btn.hard.active'), 'results picker should start hard-active: ' + q('#res-diff-list').innerHTML);
    const hardScoreSaved = v.score;
    out.hardVerdict = { raw, diffBonus: v.diffBonus, score: v.score, grade: v.grade, badge: q('#res-badges .badge.hard').textContent }; 

    // Wait until the results panel is interactive (btn-retry gated by UI.resultsReady).
    const t0 = Date.now();
    while (!q('#results').classList.contains('ready') && Date.now() - t0 < 4000) await H.sleep(100);
    assert(q('#results').classList.contains('ready'), 'results never reached ready state');
    assert(!q('#btn-retry').disabled && !q('#btn-retry').classList.contains('hidden'), 'solo retry button unavailable');

    // --- Solo results: pick normal before retry ---
    q('#res-diff-list .diff-btn[data-diff-id="normal"]').click();
    assert(G.difficulty === 'normal', 'results normal pick did not set G.difficulty: ' + G.difficulty);
    assert(localStorage.getItem('baoli_moto_diff_v1') === 'normal', 'results normal pick not persisted: ' + localStorage.getItem('baoli_moto_diff_v1'));
    assert(G.best && G.best.score === 1111, 'results normal pick did not refresh G.best to normal tier: ' + JSON.stringify(G.best));
    assert(q('#title-best').textContent.includes('1,111') && q('#title-best').textContent.includes('标准保留'), 'title best not refreshed immediately after results difficulty switch: ' + q('#title-best').textContent);
    assert(q('#best-hud').textContent.includes('1,111'), 'HUD best not refreshed immediately after results difficulty switch: ' + q('#best-hud').textContent);
    assert(JSON.parse(localStorage.getItem(hardKey)).score === hardScoreSaved, 'results normal pick clobbered hard key');
    assert(qa('#res-diff-list .diff-btn').length === 3 && q('#res-diff-list .diff-btn.normal.active'), 'results picker not normal active after click');
    assert(q('#res-strip').textContent.includes('地狱暴走') && q('#res-strip .strip-diff.hard'), 'finished hard race strip changed when picking next difficulty');
    assert(q('#hud-diff-badge').textContent === '标准' && q('#hud-diff-badge').classList.contains('normal'), 'HUD badge did not refresh to normal on results pick');
    assert(q('#cd-diff-badge').textContent === '标准狂飙' && q('#cd-diff-badge').classList.contains('normal'), 'countdown badge did not refresh to normal on results pick');
    out.resultsPick = { difficulty: G.difficulty, stored: localStorage.getItem('baoli_moto_diff_v1'), best: G.best.score, stripStillHard: true };

    // --- Retry uses the newly picked difficulty ---
    q('#btn-retry').click();
    assert(G.state === 'countdown', 'retry did not enter countdown: ' + G.state);
    assert(G.difficulty === 'normal' && dbg.getDifficultyPreset().id === 'normal', 'retry did not keep selected normal: ' + G.difficulty);
    assert(q('#cd-diff-badge').textContent === '标准狂飙' && q('#cd-diff-badge').classList.contains('normal'), 'countdown badge after retry wrong: ' + q('#cd-diff-badge').textContent);
    assert(q('#hud-diff-badge').textContent === '标准' && q('#hud-diff-badge').classList.contains('normal'), 'HUD badge after retry wrong: ' + q('#hud-diff-badge').textContent);
    dbg.skipCountdown();
    assert(G.state === 'race' && G.difficulty === 'normal', 'next race did not start on normal: ' + G.state + '/' + G.difficulty);
    out.retryRace = { state: G.state, difficulty: G.difficulty, preset: dbg.getDifficultyPreset().id, cdBadge: q('#cd-diff-badge').textContent };

    // --- Complete the normal race: no bonus row/badge, normal key only ---
    const p2 = H.prepPlayer(G.player);
    p2.invuln = 999; p2.health = 80;
    G.stats.placement = 1; G.stats.takedowns = 2; G.stats.maxCombo = 5; G.stats.healthLeft = 80; G.stats.time = 150; G.stats.topSpeed = 60; G.stats.crashes = 0;
    dbg.setTime(150);
    dbg.setScore('combat', 2000); dbg.setScore('style', 500); dbg.setScore('sector', 500); dbg.setScore('finish', 0);
    dbg.finishNow();
    dbg.results();
    const v2 = G.verdict;
    const raw2 = G.score.combat + G.score.style + G.score.sector + G.score.finish;
    assert(v2.difficulty === 'normal' && v2.difficultyName === '标准狂飙', 'normal verdict difficulty wrong: ' + JSON.stringify({ difficulty: v2.difficulty, name: v2.difficultyName }));
    assert(v2.diffBonus === 0 && v2.score === raw2, 'normal verdict should have no bonus: diffBonus=' + v2.diffBonus + ' score=' + v2.score + ' raw=' + raw2);
    assert(!q('#res-breakdown').textContent.includes('地狱加成'), 'normal results should not include 地狱加成 row');
    assert(qa('#res-breakdown .bd-row').length === 4, 'normal breakdown row count expected 4, got ' + qa('#res-breakdown .bd-row').length);
    assert(qa('#res-badges .badge.hard').length === 0, 'normal results should not include .badge.hard');
    assert(q('#res-strip').textContent.includes('标准狂飙') && !q('#res-strip .strip-diff.hard'), 'normal res-strip wrong: ' + q('#res-strip').innerHTML);
    assert(JSON.parse(localStorage.getItem(normalKey)).score === v2.score, 'normal verdict did not write normal key: ' + localStorage.getItem(normalKey));
    assert(JSON.parse(localStorage.getItem(hardKey)).score === hardScoreSaved, 'normal verdict overwrote hard key: ' + localStorage.getItem(hardKey));
    out.normalVerdict = { raw: raw2, score: v2.score, diffBonus: v2.diffBonus, grade: v2.grade };

    q('#btn-garage').click();
    assert(G.state === 'title' && G.difficulty === 'normal', 'garage did not return title/normal: ' + G.state + '/' + G.difficulty);
    assert(G.best && G.best.score === v2.score, 'title best not refreshed from normal record: ' + JSON.stringify(G.best));
    return out;
  })()`);
  console.log('diffVerdict:', JSON.stringify(diffVerdict));

  // -------------------------------------------------------------------------
  // I3b. Nightmare verdict +50% bonus, breakdown row, badge, strip, isolation
  // -------------------------------------------------------------------------
  const nightmareVerdict = await page.eval(`(async () => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    const out = {};
    const q = (sel) => document.querySelector(sel);
    const qa = (sel) => Array.from(document.querySelectorAll(sel));
    assert(G.state === 'title' && G.difficulty === 'normal', 'nightmare verdict test must start title/normal: ' + G.state + '/' + G.difficulty);
    const normalKey = dbg.bestRecordKey('neon', 'normal');
    const hardKey = dbg.bestRecordKey('neon', 'hard');
    const nightmareKey = dbg.bestRecordKey('neon', 'nightmare');
    const nSent = { score: 1111, grade: 'C', gradeIdx: 1, title: '标准保留', time: 191, placement: 5 };
    const hSent = { score: 2222, grade: 'B', gradeIdx: 2, title: '地狱保留', time: 181, placement: 4 };
    localStorage.setItem(normalKey, JSON.stringify(nSent));
    localStorage.setItem(hardKey, JSON.stringify(hSent));
    localStorage.removeItem(nightmareKey);
    q('#diff-select .diff-card[data-diff-id="nightmare"]').click();
    assert(G.difficulty === 'nightmare' && G.best === null, 'nightmare best should reload empty after clear: ' + JSON.stringify(G.best));
    assert(JSON.parse(localStorage.getItem(normalKey)).score === 1111, 'normal sentinel lost on nightmare refresh');
    assert(JSON.parse(localStorage.getItem(hardKey)).score === 2222, 'hard sentinel lost on nightmare refresh');

    H.resetRace(); H.parkAIs(); H.clearWorld();
    const p = H.prepPlayer(G.player);
    p.invuln = 999; p.health = 80;
    G.stats.placement = 1; G.stats.takedowns = 3; G.stats.maxCombo = 8; G.stats.parries = 2; G.stats.nearMisses = 5; G.stats.healthLeft = 80; G.stats.time = 150; G.stats.topSpeed = 60; G.stats.crashes = 0; G.stats.bossDefeated = false; G.stats.overdrives = 0;
    dbg.setTime(150);
    dbg.setScore('combat', 4000); dbg.setScore('style', 1000); dbg.setScore('sector', 1000); dbg.setScore('finish', 0);
    dbg.finishNow();
    const res = dbg.results();
    assert(G.state === 'results' && res.verdict, 'nightmare race did not enter results: ' + G.state + ' ' + JSON.stringify(res));
    const v = G.verdict;
    const raw = G.score.combat + G.score.style + G.score.sector + G.score.finish;
    assert(v.difficulty === 'nightmare' && v.difficultyName === '噩梦暴走', 'nightmare verdict labels wrong: ' + JSON.stringify({ difficulty: v.difficulty, name: v.difficultyName }));
    assert(v.scoreMult === 1.5, 'nightmare verdict scoreMult expected 1.5, got ' + v.scoreMult);
    assert(v.diffBonus === Math.round(raw * 0.5), 'nightmare diffBonus expected Math.round(raw*0.5)=' + Math.round(raw * 0.5) + ', got ' + v.diffBonus);
    assert(v.score === raw + v.diffBonus, 'nightmare verdict score expected raw+bonus ' + (raw + v.diffBonus) + ', got ' + v.score);
    assert(G.score.total === v.score, 'G.score.total not synced to nightmare verdict total: ' + G.score.total + ' vs ' + v.score);
    assert(v.breakdown.some(r => r.label === '噩梦加成' && r.en === 'NIGHTMARE +50%' && r.value === v.diffBonus), 'nightmare breakdown missing 噩梦加成 row: ' + JSON.stringify(v.breakdown.map(r => ({ label: r.label, en: r.en, value: r.value }))));
    assert(q('#res-breakdown').textContent.includes('噩梦加成') && q('#res-breakdown').textContent.includes('NIGHTMARE +50%'), 'DOM breakdown missing 噩梦加成: ' + q('#res-breakdown').textContent);
    assert(qa('#res-breakdown .bd-row').length === 5, 'nightmare breakdown row count expected 5, got ' + qa('#res-breakdown .bd-row').length);
    assert(q('#res-badges .badge.nightmare'), 'nightmare results missing .badge.nightmare: ' + q('#res-badges').innerHTML);
    assert(q('#res-badges .badge.nightmare').textContent.includes('噩梦暴走 ×1.5'), 'nightmare badge text wrong: ' + q('#res-badges .badge.nightmare').textContent);
    assert(qa('#res-badges .badge.hard').length === 0, 'nightmare results should not include .badge.hard');
    assert(q('#res-strip').textContent.includes('噩梦暴走') && q('#res-strip .strip-diff.nightmare'), 'res-strip missing nightmare difficulty: ' + q('#res-strip').innerHTML);
    assert(JSON.parse(localStorage.getItem(nightmareKey)).score === v.score, 'nightmare verdict did not write nightmare key: ' + localStorage.getItem(nightmareKey));
    assert(JSON.parse(localStorage.getItem(normalKey)).score === 1111, 'nightmare verdict clobbered normal best key');
    assert(JSON.parse(localStorage.getItem(hardKey)).score === 2222, 'nightmare verdict clobbered hard best key');
    assert(G.best && G.best.score === v.score, 'G.best not updated by nightmare verdict: ' + JSON.stringify(G.best));
    assert(qa('#res-diff-list .diff-btn').length === 3, 'nightmare results picker should render 3 buttons: ' + q('#res-diff-list').innerHTML);
    assert(q('#res-diff-list .diff-btn.nightmare.active'), 'nightmare results picker should start nightmare-active: ' + q('#res-diff-list').innerHTML);
    assert(q('#res-diff-list .diff-btn[data-diff-id="nightmare"]').getAttribute('aria-pressed') === 'true', 'nightmare results aria-pressed wrong');
    const nightmareScoreSaved = v.score;
    out.nightmareVerdict = { raw, diffBonus: v.diffBonus, score: v.score, grade: v.grade, breakdownRow: '噩梦加成', badge: q('#res-badges .badge.nightmare').textContent };

    const t0 = Date.now();
    while (!q('#results').classList.contains('ready') && Date.now() - t0 < 4000) await H.sleep(100);
    assert(q('#results').classList.contains('ready'), 'nightmare results never reached ready state');

    q('#res-diff-list .diff-btn[data-diff-id="normal"]').click();
    assert(G.difficulty === 'normal' && localStorage.getItem('baoli_moto_diff_v1') === 'normal', 'results normal pick after nightmare failed: ' + G.difficulty + '/' + localStorage.getItem('baoli_moto_diff_v1'));
    assert(G.best && G.best.score === 1111, 'results normal pick did not refresh G.best to normal tier: ' + JSON.stringify(G.best));
    assert(JSON.parse(localStorage.getItem(nightmareKey)).score === nightmareScoreSaved, 'results normal pick clobbered nightmare key');
    assert(JSON.parse(localStorage.getItem(hardKey)).score === 2222, 'results normal pick clobbered hard key');
    assert(qa('#res-diff-list .diff-btn').length === 3 && q('#res-diff-list .diff-btn.normal.active'), 'results picker not normal active after nightmare: ' + q('#res-diff-list').innerHTML);
    assert(q('#res-strip').textContent.includes('噩梦暴走') && q('#res-strip .strip-diff.nightmare'), 'finished nightmare race strip changed when picking next difficulty');
    assert(q('#hud-diff-badge').textContent === '标准' && q('#hud-diff-badge').classList.contains('normal'), 'HUD badge did not refresh to normal after nightmare results pick');
    assert(q('#cd-diff-badge').textContent === '标准狂飙' && q('#cd-diff-badge').classList.contains('normal'), 'countdown badge did not refresh to normal after nightmare results pick');

    q('#btn-garage').click();
    assert(G.state === 'title' && G.difficulty === 'normal', 'garage after nightmare did not return title/normal: ' + G.state + '/' + G.difficulty);
    assert(G.best && G.best.score === 1111, 'title best not refreshed from normal record after nightmare: ' + JSON.stringify(G.best));
    assert(JSON.parse(localStorage.getItem(normalKey)).score === 1111 && JSON.parse(localStorage.getItem(hardKey)).score === 2222 && JSON.parse(localStorage.getItem(nightmareKey)).score === nightmareScoreSaved, 'best-record keys not isolated after nightmare verdict');
    out.afterNightmare = { difficulty: G.difficulty, normalScore: 1111, hardScore: 2222, nightmareScore: nightmareScoreSaved };
    return out;
  })()`);
  console.log('nightmareVerdict:', JSON.stringify(nightmareVerdict));

  // -------------------------------------------------------------------------
  // I4. LAN host/guest difficulty live-sync hooks (message + DOM contract)
  // -------------------------------------------------------------------------
  const diffLanHooks = await page.eval(`(async () => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, MP = dbg.MP, assert = H.assert;
    const out = {};
    const q = (sel) => document.querySelector(sel);
    const qa = (sel) => Array.from(document.querySelectorAll(sel));
    assert(G.state === 'title' && !MP.active, 'LAN hook test must start solo title: ' + G.state + '/' + MP.active);
    const savedMP = { active: MP.active, role: MP.role, joined: MP.joined, uiOpen: MP.uiOpen, seat: MP.seat, peers: MP.peers, nextDifficulty: MP.nextDifficulty, connDc: MP.connDc, hostName: MP.hostName, roster: MP.roster, soloPlayer: MP.soloPlayer };
    const savedHumans = G.humans, savedPlayer = G.player, savedDiff = G.difficulty;
    const msgs = [];
    const fakeDc = { readyState: 'open', send(s) { try { msgs.push(JSON.parse(s)); } catch (e) { /* ignore */ } } };
    try {
      // --- Host lobby picker broadcasts diff + roster ---
      MP.active = true; MP.role = 'host'; MP.joined = true; MP.seat = 0; MP.uiOpen = true;
      MP.peers = [{ human: G.player, dc: fakeDc }]; MP.nextDifficulty = null;
      dbg.setDifficulty('normal');
      msgs.length = 0;
      const titleBtnHard = q('#diff-select .diff-card[data-diff-id="hard"]');
      assert(titleBtnHard && titleBtnHard.disabled, 'title difficulty picker should be disabled while LAN room/UI open');
      assert(qa('#lan-host-diff .diff-pill').length === 3, 'lan-host-diff pills missing');
      q('#lan-host-diff .diff-pill[data-diff-id="hard"]').click();
      assert(G.difficulty === 'hard' && localStorage.getItem('baoli_moto_diff_v1') === 'hard', 'host lobby hard pick failed: ' + G.difficulty);
      assert(q('#lan-host-diff .diff-pill.hard.active'), 'host lobby hard pill not active');
      assert(msgs.some(m => m.t === 'diff' && m.difficulty === 'hard' && m.next === false), 'host did not broadcast diff next=false: ' + JSON.stringify(msgs));
      assert(msgs.some(m => m.t === 'roster' && m.difficulty === 'hard'), 'host did not broadcast roster difficulty hard: ' + JSON.stringify(msgs));
      out.hostLobby = { difficulty: G.difficulty, messages: msgs.map(m => m.t) };

      // --- Guest receiving diff/roster updates lobby badge live ---
      MP.role = 'guest'; MP.joined = true; MP.uiOpen = true; MP.seat = 1; MP.peers = [];
      dbg.applyHostDifficulty('hard', false);
      assert(G.difficulty === 'hard', 'guest did not apply hard');
      assert(q('#lan-guest-diff-badge').textContent === '地狱暴走' && q('#lan-guest-diff-badge').classList.contains('hard'), 'guest lobby badge not hard: ' + q('#lan-guest-diff-badge').textContent);
      assert(q('#hud-diff-badge').textContent === '地狱' && q('#hud-diff-badge').classList.contains('hard'), 'guest HUD badge not hard');
      assert(q('#cd-diff-badge').textContent.includes('地狱暴走') && q('#cd-diff-badge').classList.contains('hard'), 'guest countdown badge not hard');
      assert(qa('#res-diff-list button').length === 0 && q('#res-diff-list').classList.contains('diff-readonly'), 'guest results list should be read-only');
      assert(q('#res-diff-list').innerHTML.includes('地狱暴走'), 'guest read-only result badge not hard: ' + q('#res-diff-list').innerHTML);
      assert(dbg.setDifficulty('normal') === false && G.difficulty === 'hard', 'guest setDifficulty must be rejected');
      dbg.applyHostDifficulty('normal', false);
      assert(q('#lan-guest-diff-badge').textContent === '标准狂飙' && q('#lan-guest-diff-badge').classList.contains('normal'), 'guest badge did not update live to normal');
      dbg.applyHostDifficulty('hard', false);
      assert(q('#lan-guest-diff-badge').textContent === '地狱暴走' && q('#lan-guest-diff-badge').classList.contains('hard'), 'guest badge did not update live back to hard');
      out.guestLobby = { badge: q('#lan-guest-diff-badge').textContent, canSet: false };

      // --- Guest results receives diff next:true -> read-only badge live update ---
      G.state = 'results'; MP.role = 'guest'; MP.active = true; MP.joined = true; MP.uiOpen = false; MP.nextDifficulty = null;
      dbg.applyHostDifficulty('normal', true);
      assert(MP.nextDifficulty === 'normal' && G.difficulty === 'hard', 'guest next difficulty state wrong: ' + MP.nextDifficulty + '/' + G.difficulty);
      const guestResHtml = q('#res-diff-list').innerHTML;
      assert(guestResHtml.includes('标准狂飙') && q('#res-diff-list .diff-badge.normal'), 'guest result badge did not update to 标准狂飙: ' + guestResHtml);
      assert(q('#res-diff-list').classList.contains('diff-readonly') && qa('#res-diff-list button').length === 0, 'guest result picker not read-only');
      MP.nextDifficulty = null; dbg.applyHostDifficulty('normal', false);
      assert(G.difficulty === 'normal', 'guest start message difficulty not applied');
      out.guestResults = { pending: 'normal', badge: q('#res-diff-list').textContent };

      // --- Host results click res-diff-list broadcasts diff next:true ---
      MP.role = 'host'; MP.active = true; MP.joined = true; MP.seat = 0; MP.peers = [{ human: G.player, dc: fakeDc }];
      G.difficulty = 'hard'; MP.nextDifficulty = null; G.state = 'results';
      dbg.setDifficulty('hard', { force: true });
      msgs.length = 0;
      assert(qa('#res-diff-list .diff-btn').length === 3, 'host result diff buttons missing: ' + q('#res-diff-list').innerHTML);
      q('#res-diff-list .diff-btn[data-diff-id="normal"]').click();
      assert(MP.nextDifficulty === 'normal' && G.difficulty === 'hard', 'host result pick state wrong: ' + MP.nextDifficulty + '/' + G.difficulty);
      assert(msgs.some(m => m.t === 'diff' && m.difficulty === 'normal' && m.next === true), 'host did not broadcast diff next=true normal: ' + JSON.stringify(msgs));
      assert(q('#res-diff-list .diff-btn.normal.active'), 'host result normal button not active');
      out.hostResults = { pending: MP.nextDifficulty, messages: msgs.map(m => ({ t: m.t, difficulty: m.difficulty, next: m.next })) };

      // --- Host start applies next difficulty and broadcasts start with difficulty ---
      msgs.length = 0;
      const fakeHuman = H.cloneHuman(1, G.player.z, 0);
      fakeHuman.connected = true; fakeHuman.dropped = false;
      MP.peers = [{ human: fakeHuman, dc: fakeDc, pc: null, slot: null }];
      MP.nextDifficulty = 'normal'; G.difficulty = 'hard'; G.state = 'results';
      dbg.start(0);
      assert(G.state === 'countdown', 'host start did not enter countdown: ' + G.state);
      assert(G.difficulty === 'normal' && MP.nextDifficulty === null, 'host start did not apply next normal: ' + G.difficulty + '/' + MP.nextDifficulty);
      const startMsg = msgs.find(m => m.t === 'start');
      assert(startMsg && startMsg.difficulty === 'normal', 'host start message difficulty wrong: ' + JSON.stringify(msgs));
      assert(q('#cd-diff-badge').textContent === '标准狂飙' && q('#cd-diff-badge').classList.contains('normal'), 'host countdown badge after next-diff start wrong: ' + q('#cd-diff-badge').textContent);
      assert(q('#hud-diff-badge').textContent === '标准' && q('#hud-diff-badge').classList.contains('normal'), 'host HUD badge after next-diff start wrong');
      out.hostStart = { state: G.state, difficulty: G.difficulty, startDifficulty: startMsg.difficulty, cdBadge: q('#cd-diff-badge').textContent };
    } finally {
      Object.assign(MP, savedMP);
      G.humans = savedHumans; G.player = savedPlayer;
      if (G.state !== 'title') {
        document.getElementById('btn-pause-quit').click();
      }
      if (G.state !== 'title') {
        try { document.getElementById('btn-pause-quit').click(); } catch (e) { /* ignore */ }
      }
      G.difficulty = savedDiff;
      const diffKeyRestore = localStorage.getItem('baoli_moto_diff_v1');
      if (savedDiff === 'normal' && diffKeyRestore !== 'normal') localStorage.setItem('baoli_moto_diff_v1', 'normal');
      dbg.setDifficulty(savedDiff, { force: true });
    }
    assert(G.state === 'title' && !MP.active && G.difficulty === savedDiff, 'LAN hook cleanup failed: ' + G.state + '/' + MP.active + '/' + G.difficulty);
    return out;
  })()`);
  console.log('diffLanHooks:', JSON.stringify(diffLanHooks));

  // Persistence across real reloads: hard, nightmare, then normal.
  await page.eval(`(() => {
    const H = window.__ap, dbg = H.dbg, G = dbg.G, assert = H.assert;
    assert(G.state === 'title' && G.difficulty === 'normal', 'pre-reload state wrong: ' + G.state + '/' + G.difficulty);
    document.querySelector('#diff-select .diff-card[data-diff-id="hard"]').click();
    assert(G.difficulty === 'hard' && localStorage.getItem('baoli_moto_diff_v1') === 'hard', 'could not select hard before reload');
    return true;
  })()`);
  await page.send('Page.reload', { ignoreCache: true });
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 10000, 'reload boot hard');
  const reloadHard = await page.eval(`(() => {
    const G = window.__game.G;
    const active = document.querySelector('#diff-select .diff-card.active');
    const b = document.getElementById('hud-diff-badge');
    const c = document.getElementById('cd-diff-badge');
    return { difficulty: G.difficulty, stored: localStorage.getItem('baoli_moto_diff_v1'), active: active ? active.dataset.diffId : '', dataset: document.documentElement.dataset.diff, hud: b.textContent, hudHard: b.classList.contains('hard'), cd: c.textContent, cdHard: c.classList.contains('hard') };
  })()`);
  console.log('reloadHard:', JSON.stringify(reloadHard));
  if (reloadHard.difficulty !== 'hard' || reloadHard.stored !== 'hard' || reloadHard.active !== 'hard' || reloadHard.dataset !== 'hard' || reloadHard.hud !== '地狱' || !reloadHard.hudHard || !reloadHard.cd.includes('地狱暴走') || !reloadHard.cdHard) throw new Error('hard difficulty did not persist through reload: ' + JSON.stringify(reloadHard));
  await page.eval(`(() => {
    const dbg = window.__game;
    const nk = dbg.bestRecordKey('neon', 'normal');
    const hk = dbg.bestRecordKey('neon', 'hard');
    const mk = dbg.bestRecordKey('neon', 'nightmare');
    localStorage.setItem(nk, JSON.stringify({ score: 1111, grade: 'C', gradeIdx: 1, title: '标准保留', time: 191, placement: 5 }));
    localStorage.setItem(hk, JSON.stringify({ score: 2222, grade: 'B', gradeIdx: 2, title: '地狱保留', time: 181, placement: 4 }));
    localStorage.removeItem(mk);
    document.querySelector('#diff-select .diff-card[data-diff-id="nightmare"]').click();
    if (window.__game.G.difficulty !== 'nightmare' || localStorage.getItem('baoli_moto_diff_v1') !== 'nightmare') throw new Error('nightmare select did not persist');
    return true;
  })()`);
  await page.send('Page.reload', { ignoreCache: true });
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 10000, 'reload boot nightmare');
  const reloadNightmare = await page.eval(`(() => {
    const dbg = window.__game, G = dbg.G;
    const active = document.querySelector('#diff-select .diff-card.active');
    const b = document.getElementById('hud-diff-badge');
    const c = document.getElementById('cd-diff-badge');
    const gb = document.getElementById('lan-guest-diff-badge');
    const buttons = Array.from(document.querySelectorAll('#diff-select .diff-card')).map(el => el.dataset.diffId);
    const resButtons = Array.from(document.querySelectorAll('#res-diff-list .diff-btn')).map(el => el.dataset.diffId);
    return {
      difficulty: G.difficulty, stored: localStorage.getItem('baoli_moto_diff_v1'), active: active ? active.dataset.diffId : '',
      dataset: document.documentElement.dataset.diff, hud: b.textContent, hudNightmare: b.classList.contains('nightmare') && !b.classList.contains('hard') && !b.classList.contains('normal'),
      cd: c.textContent, cdNightmare: c.classList.contains('nightmare'), guest: gb.textContent, guestNightmare: gb.classList.contains('nightmare'),
      buttons, resButtons, best: G.best,
      normalBest: JSON.parse(localStorage.getItem(dbg.bestRecordKey('neon', 'normal')) || 'null'),
      hardBest: JSON.parse(localStorage.getItem(dbg.bestRecordKey('neon', 'hard')) || 'null'),
      nightmareBest: JSON.parse(localStorage.getItem(dbg.bestRecordKey('neon', 'nightmare')) || 'null'),
    };
  })()`);
  console.log('reloadNightmare:', JSON.stringify(reloadNightmare));
  if (reloadNightmare.difficulty !== 'nightmare' || reloadNightmare.stored !== 'nightmare' || reloadNightmare.active !== 'nightmare' || reloadNightmare.dataset !== 'nightmare' || reloadNightmare.hud !== '噩梦' || !reloadNightmare.hudNightmare || reloadNightmare.cd !== '噩梦暴走 · +50% 得分' || !reloadNightmare.cdNightmare || reloadNightmare.guest !== '噩梦暴走' || !reloadNightmare.guestNightmare) throw new Error('nightmare difficulty did not persist through reload: ' + JSON.stringify(reloadNightmare));
  if (JSON.stringify(reloadNightmare.buttons) !== JSON.stringify(['normal', 'hard', 'nightmare']) || JSON.stringify(reloadNightmare.resButtons) !== JSON.stringify(['normal', 'hard', 'nightmare'])) throw new Error('3-tier buttons missing after reload: ' + JSON.stringify({ title: reloadNightmare.buttons, results: reloadNightmare.resButtons }));
  if (reloadNightmare.best !== null || !reloadNightmare.normalBest || reloadNightmare.normalBest.score !== 1111 || !reloadNightmare.hardBest || reloadNightmare.hardBest.score !== 2222 || reloadNightmare.nightmareBest !== null) throw new Error('nightmare reload best-record isolation failed: ' + JSON.stringify({ best: reloadNightmare.best, normal: reloadNightmare.normalBest, hard: reloadNightmare.hardBest, nightmare: reloadNightmare.nightmareBest }));
  await page.eval(`document.querySelector('#diff-select .diff-card[data-diff-id="normal"]').click(); localStorage.getItem('baoli_moto_diff_v1') === 'normal' ? true : (() => { throw new Error('normal select did not persist'); })()`);
  await page.send('Page.reload', { ignoreCache: true });
  await waitFor(() => page.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 10000, 'reload boot normal');
  const reloadNormal = await page.eval(`(() => {
    const G = window.__game.G;
    const active = document.querySelector('#diff-select .diff-card.active');
    const b = document.getElementById('hud-diff-badge');
    const c = document.getElementById('cd-diff-badge');
    return { difficulty: G.difficulty, stored: localStorage.getItem('baoli_moto_diff_v1'), active: active ? active.dataset.diffId : '', dataset: document.documentElement.dataset.diff, hud: b.textContent, hudNormal: b.classList.contains('normal'), cd: c.textContent, cdNormal: c.classList.contains('normal') };
  })()`);
  console.log('reloadNormal:', JSON.stringify(reloadNormal));
  if (reloadNormal.difficulty !== 'normal' || reloadNormal.stored !== 'normal' || reloadNormal.active !== 'normal' || reloadNormal.dataset !== 'normal' || reloadNormal.hud !== '标准' || !reloadNormal.hudNormal || reloadNormal.cd !== '标准狂飙' || !reloadNormal.cdNormal) throw new Error('normal difficulty did not persist through reload: ' + JSON.stringify(reloadNormal));

  const errors = page.errors();
  if (errors.length) throw new Error('page errors:\n' + errors.join('\n'));
  console.log('ALL CHECKS:', JSON.stringify({
    mapScaling: Object.keys(mapScaling),
    pacing: { nitroStarts: pacing.nitroStarts, eliteNitroStarts: pacing.eliteNitroStarts, flames: pacing.maxFlames },
    pacingRebalance: true, drafting: true, crashRespawn: true, respawnCaps: true, summon: true, bubblesUi: true,
    guardrails: true, lightning: true, lanSync: true, standings: true,
    difficulty: { ui: true, balance: true, nightmareBalance: true, verdict: true, nightmareVerdict: true, lanHooks: true, reloadPersistence: true },
  }));
  console.log('AI PACING TEST OK');
} catch (e) {
  console.error('AI PACING TEST FAILED', e);
  try { if (page) console.error('page errors', page.errors()); } catch {}
  process.exitCode = 1;
} finally {
  try { page?.ws.close(); } catch {}
  proc.kill();
  await sleep(300);
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
}
