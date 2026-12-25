import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const fileUrl = new URL('../../Road Rash.html', import.meta.url).href;
const mainPort = Number(process.env.RR_ACH_PORT || 9381);
const lanHostPort = Number(process.env.RR_ACH_LAN_HOST_PORT || 9387);
const lanGuestPort = Number(process.env.RR_ACH_LAN_GUEST_PORT || 9389);
const shotDir = process.env.RR_SHOT_DIR || path.join(root, 'artifacts', 'screenshots', 'achievements');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const assert = (ok, msg) => { if (!ok) throw new Error('ASSERT: ' + msg); };

const procs = [];
const userDirs = [];
const wsList = [];

function launchChrome(port, windowSize = '1280,720') {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-ach-'));
  userDirs.push(userDir);
  const proc = spawn(chrome, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    `--window-size=${windowSize}`, fileUrl,
  ], { stdio: 'ignore' });
  procs.push(proc);
  return { proc, userDir };
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.ex = []; this.console = [];
    wsList.push(ws);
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
  async screenshot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    const buf = Buffer.from(r.data, 'base64');
    const file = path.join(shotDir, name);
    fs.writeFileSync(file, buf);
    return { file, bytes: buf.length };
  }
  errors() {
    return this.ex.map(e => e.exception?.description || e.text).concat(this.console);
  }
}

async function connectPage(port, label) {
  await waitFor(async () => {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`);
    return r.ok;
  }, 12000, 'chrome ' + label);
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = list.find(t => t.type === 'page');
  assert(target, 'no page target for ' + label);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  const c = new CDP(ws);
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await waitFor(() => c.eval(`!!(window.__game && window.__game.G && window.__game.G.state)`), 12000, 'game boot ' + label);
  return c;
}

async function waitFor(fn, ms, label, interval = 60) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(interval);
  }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}

let mainPage = null;
let host = null;
let guest = null;

try {
  fs.mkdirSync(shotDir, { recursive: true });
  log('launching main chrome on port', mainPort);
  launchChrome(mainPort, '1280,720');
  mainPage = await connectPage(mainPort, 'main');
  await mainPage.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  const vp = await mainPage.eval(`({ w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio })`);
  log('main viewport', vp);
  assert(vp.w === 1280 && vp.h === 720, 'main viewport not 1280x720: ' + JSON.stringify(vp));

  // =========================================================================
  // 1. Boot & Schema Integrity
  // =========================================================================
  const schema = await mainPage.eval(`(() => {
    const dbg = window.__game;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    const slots = dbg.COSMETIC_SLOTS;
    assert(Array.isArray(slots) && slots.length === 9, 'slots length ' + (slots && slots.length));
    const p1 = slots.filter(s => s.phase === 1), p2 = slots.filter(s => s.phase === 2);
    assert(p1.length === 6 && p2.length === 3, 'phase split ' + p1.length + '/' + p2.length);
    assert(new Set(slots.map(s => s.id)).size === 9, 'slot ids unique');
    for (const s of p1) {
      const def = dbg.COSMETICS[s.defaultId];
      assert(def && def.slot === s.id && def.rarity === 'default' && !def.achId, 'bad default for slot ' + s.id);
    }
    const cos = Object.values(dbg.COSMETICS);
    assert(cos.length === 39, 'cosmetics length ' + cos.length);
    const defaults = cos.filter(c => c.rarity === 'default' && !c.achId);
    const unlockables = cos.filter(c => !!c.achId);
    const free = cos.filter(c => !c.achId && c.rarity !== 'default');
    assert(defaults.length === 6, 'defaults ' + defaults.length);
    assert(unlockables.length === 31, 'unlockables ' + unlockables.length);
    assert(free.length === 2 && free.some(c => c.id === 'boost_storm_sigil') && free.some(c => c.id === 'boost_astral_circle'), 'free cosmetics ' + free.map(c => c.id));
    assert(defaults.length + unlockables.length + free.length === cos.length, 'all cosmetics accounted');
    const mythic = cos.filter(c => c.rarity === 'mythic');
    assert(mythic.length === 6, 'mythic ' + mythic.length);
    assert(mythic.every(c => c.hellOnly === true), 'mythic must all be hellOnly');
    assert(cos.filter(c => c.hellOnly).length === 6, 'hellOnly count');
    const defs = dbg.ACH_DEFS;
    assert(defs.length === 31, 'ach defs ' + defs.length);
    const cats = {};
    for (const d of defs) {
      assert(typeof d.category === 'string' && d.category.length > 0, 'missing category on ' + d.id);
      cats[d.category] = (cats[d.category] || 0) + 1;
    }
    assert(cats.career === 7 && cats.challenge === 9 && cats.conquest === 7 && cats.secret === 2 && cats.hell === 6, 'category counts ' + JSON.stringify(cats));
    const rewardIds = new Set();
    const achIds = new Set();
    for (const d of defs) {
      assert(d.rewardId && !rewardIds.has(d.rewardId), 'duplicate reward ' + d.rewardId);
      rewardIds.add(d.rewardId);
      assert(!achIds.has(d.id), 'duplicate ach id ' + d.id);
      achIds.add(d.id);
      const item = dbg.COSMETICS[d.rewardId];
      assert(item, 'missing cosmetic reward ' + d.rewardId);
      assert(item.achId === d.id, 'reward achId mismatch ' + d.rewardId + ' vs ' + d.id);
      assert(item.slot, 'reward missing slot ' + d.rewardId);
      if (d.hellOnly) assert(item.rarity === 'mythic' && item.hellOnly === true, 'hellOnly reward not mythic ' + d.id);
    }
    for (const c of unlockables) {
      assert(achIds.has(c.achId), 'unlockable points to missing ach: ' + c.id + ' -> ' + c.achId);
      assert(rewardIds.has(c.id), 'unlockable not referenced by any ach: ' + c.id);
    }
    return { slots: slots.length, phase1: p1.length, phase2: p2.length, cosmetics: cos.length, defaults: defaults.length, unlockables: unlockables.length, mythic: mythic.length, achievements: defs.length, cats };
  })()`);
  log('schema ok', schema);

  // =========================================================================
  // 2. Pure Visual Fairness (Zero Stat Alteration)
  // =========================================================================
  const fairness = await mainPage.eval(`(() => {
    const dbg = window.__game, G = dbg.G, INPUT = dbg.INPUT, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    dbg.setDifficulty('standard');
    dbg.resetAch();
    dbg.clearAchToasts();
    dbg.start(0);
    dbg.skipCountdown();
    assert(G.state === 'race', 'race not started');
    for (const k of Object.keys(INPUT.keys)) INPUT.keys[k] = false;
    G.pickups = []; G.hazards = []; G.traffic = [];
    const p = G.player;
    const target = G.ais[0];
    for (const a of G.ais) { a.alive = false; a.finished = false; a.atk = null; a.attackAnim = null; a.stunT = 0; a.z = 40; a.lat = 0; a.speed = 0; a.latVel = 0; }
    const readStats = () => ({
      id: p.spec.id,
      speedMax: p.spec.speedMax,
      accel: p.spec.accel,
      armor: p.spec.armor,
      health: p.spec.health,
      maxHealth: p.maxHealth,
      nitroMax: p.spec.nitroMax,
      playerNitroMax: p.nitroMax,
    });
    const measure = (side, dz) => {
      p.z = 100; p.lat = 0; p.latVel = 0; p.speed = 0; p.alive = true; p.crashTimer = 0; p.invuln = 0;
      p.overdrive = 0; p.overdriveT = 0; p.combo = 0; p.comboTime = 0; p.maxCombo = 0;
      p.attackAnim = null; p.attackCooldown = 0; p.blocking = false; p.blockT = 0; p.parryLock = 0;
      target.alive = true; target.finished = false; target.healthMax = 1000; target.health = 1000;
      target.stunT = 999; target.blockChance = 0; target.atk = null; target.attackAnim = null;
      target.hitFlinch = 0; target.hitByHuman = null; target.hitByPlayerT = -99;
      target.lat = side * 0.85; target.latVel = 0; target.speed = 0; target.z = p.z + dz;
      for (const k of Object.keys(INPUT.keys)) INPUT.keys[k] = false;
      const before = target.health;
      dbg.attack(side);
      dbg.sim(0.22);
      return before - target.health;
    };
    const defaultLoadout = JSON.parse(JSON.stringify(dbg.achGetEquipped()));
    assert(defaultLoadout.head === 'head_none' && defaultLoadout.back === 'back_none' && defaultLoadout.weapon === 'wpn_none' && defaultLoadout.fxBoost === 'boost_default' && defaultLoadout.fxCombat === 'combat_default' && defaultLoadout.fxAura === 'aura_default', 'default loadout unexpected: ' + JSON.stringify(defaultLoadout));
    const statsBefore = readStats();
    const punch1 = measure(-1, 1.0);
    const kick1 = measure(1, 1.0);
    const kickRangeHit1 = measure(1, 2.85);
    const kickRangeMiss1 = measure(1, 3.5);
    assert(punch1 > 0 && kick1 > 0 && kickRangeHit1 > 0, 'default attacks did not hit: ' + JSON.stringify([punch1, kick1, kickRangeHit1]));
    assert(kickRangeMiss1 === 0, 'default kick out of range unexpectedly hit: ' + kickRangeMiss1);

    const set = dbg.COSMETIC_SETS.hell_mythic.items;
    const itemToAch = {};
    for (const c of Object.values(dbg.COSMETICS)) if (c.achId) itemToAch[c.id] = c.achId;
    const unlocked = [], equipped = [];
    for (const [slot, itemId] of Object.entries(set)) {
      const achId = itemToAch[itemId];
      assert(achId, 'no ach for mythic ' + itemId);
      const u = dbg.unlockAch(achId, { diff: 'hell', silent: true });
      assert(u === true, 'failed to unlock ' + achId);
      const e = dbg.equipCosmetic(slot, itemId);
      assert(e === true, 'failed to equip ' + itemId);
      unlocked.push(achId); equipped.push(slot + ':' + itemId);
    }
    const eff = dbg.achGetEffectiveLoadout();
    for (const [slot, itemId] of Object.entries(set)) {
      assert(eff[slot] === itemId, 'effective loadout slot ' + slot + ' = ' + eff[slot]);
      assert(p.cosmetics && p.cosmetics[slot] === itemId, 'player cosmetics not synced for ' + slot);
    }
    const statsAfter = readStats();
    assert(JSON.stringify(statsBefore) === JSON.stringify(statsAfter), 'bike stats changed after mythic equip: ' + JSON.stringify(statsBefore) + ' vs ' + JSON.stringify(statsAfter));
    const punch2 = measure(-1, 1.0);
    const kick2 = measure(1, 1.0);
    const kickRangeHit2 = measure(1, 2.85);
    const kickRangeMiss2 = measure(1, 3.5);
    assert(Math.abs(punch2 - punch1) < 1e-9, 'punch damage changed: ' + punch1 + ' -> ' + punch2);
    assert(Math.abs(kick2 - kick1) < 1e-9, 'kick damage changed: ' + kick1 + ' -> ' + kick2);
    assert(Math.abs(kickRangeHit2 - kickRangeHit1) < 1e-9, 'kick range hit damage changed: ' + kickRangeHit1 + ' -> ' + kickRangeHit2);
    assert(kickRangeMiss2 === kickRangeMiss1, 'kick range boundary changed: ' + kickRangeMiss1 + ' -> ' + kickRangeMiss2);
    return { statsBefore, punch: punch1, kick: kick1, kickRangeHit: kickRangeHit1, kickRangeMiss: kickRangeMiss1, unlocked, equipped };
  })()`);
  log('visual fairness ok', fairness);

  // =========================================================================
  // 3a. Standard difficulty run — general + secret unlocks, ZERO hell unlocks
  // =========================================================================
  const std = await mainPage.eval(`(() => {
    const dbg = window.__game, G = dbg.G, INPUT = dbg.INPUT, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    dbg.clearAchToasts();
    dbg.setDifficulty('standard');
    dbg.returnToTitle();
    if (dbg.mapInfo().id !== 'neon') {
      const card = document.querySelector('.map-card[data-map-id="neon"]');
      assert(card, 'neon map card missing'); card.click();
    }
    assert(dbg.mapInfo().id === 'neon', 'neon not active');
    dbg.resetAch();
    dbg.clearAchToasts();
    dbg.setDifficulty('standard');
    assert(dbg.getDifficulty() === 'standard', 'difficulty not standard');
    assert(Object.keys(ACH.data.unlocked).length === 0, 'ach reset not empty');
    dbg.start(0); dbg.skipCountdown();
    assert(G.state === 'race', 'race did not start');
    for (const k of Object.keys(INPUT.keys)) INPUT.keys[k] = false;
    G.pickups = []; G.hazards = []; G.traffic = [];
    const p = G.player;
    const resetP = () => {
      p.z = 100; p.lat = 0; p.speed = 0; p.latVel = 0; p.alive = true; p.crashTimer = 0; p.invuln = 0;
      p.health = p.maxHealth; p.guard = p.guardMax; p.overdrive = 0; p.overdriveT = 0;
      p.combo = 0; p.comboTime = 0; p.maxCombo = 0; p.attackAnim = null; p.attackCooldown = 0;
      p.blocking = false; p.blockT = 0; p.parryLock = 0;
    };
    resetP();
    G.ais.forEach((a, i) => {
      a.alive = false; a.finished = false; a.atk = null; a.attackAnim = null; a.health = a.healthMax;
      a.z = 10 + i * 0.1; a.lat = 0; a.speed = 0; a.latVel = 0; a.stunT = 0; a.hitByHuman = null; a.hitByHumanT = -99;
    });

    // --- real perfect-parry KO ---
    const ai = G.ais[0];
    ai.alive = true; ai.finished = false; ai.healthMax = 1000; ai.maxHealth = 1000; ai.health = 1;
    ai.stunT = 0; ai.blockChance = 0; ai.atk = null; ai.attackAnim = null; ai.cooldown = 0;
    ai.lat = p.lat - 2.0; ai.latVel = 0; ai.speed = 0; ai.z = p.z;
    let guard = 0;
    while (!ai.atk && guard++ < 900) dbg.sim(1 / 60);
    assert(ai.atk, 'AI attack never started');
    const hitT = ai.atk.hitTimes[0];
    guard = 0;
    while (ai.atk && ai.atk.nextHit === 0 && ai.atk.t < hitT - 0.12 && guard++ < 600) dbg.sim(1 / 60);
    assert(ai.atk && ai.atk.nextHit === 0, 'AI attack ended before parry window');
    p.invuln = 0; p.guard = p.guardMax; p.blocking = false; p.blockT = 0; p.parryLock = 0;
    INPUT.keys.ShiftLeft = true;
    guard = 0;
    while (ai.alive && guard++ < 300) dbg.sim(1 / 60);
    INPUT.keys.ShiftLeft = false;
    assert(!ai.alive, 'perfect parry did not KO attacker');
    assert(G.stats.parries >= 1, 'parry not counted: ' + G.stats.parries);
    assert(dbg.achIsUnlocked('secret_parry_ko'), 'secret_parry_ko did not unlock');
    assert(G.state === 'race', 'not in race after parry');
    assert(document.querySelectorAll('.ach-toast').length > 0, 'no live toast during race after parry');

    // --- real boss KO via hitEnemy ---
    const boss = G.ais.find(a => a.boss);
    assert(boss, 'boss AI missing');
    resetP();
    boss.alive = true; boss.finished = false; boss.healthMax = 1000; boss.maxHealth = 1000; boss.health = 1;
    boss.stunT = 999; boss.blockChance = 0; boss.atk = null; boss.attackAnim = null;
    boss.lat = -0.85; boss.latVel = 0; boss.speed = 0; boss.z = p.z + 0.5; boss.hitByHuman = null; boss.hitByHumanT = -99;
    dbg.attack(-1); dbg.sim(0.2);
    assert(!boss.alive, 'boss KO failed');
    assert(G.stats.bossDefeated === true, 'bossDefeated stat not set');
    assert(dbg.achIsUnlocked('boss_neon'), 'boss_neon not unlocked');
    assert(!dbg.achIsUnlocked('hell_boss_ko'), 'hell_boss_ko leaked under standard');
    assert(ACH.data.unlocked.boss_neon && ACH.data.unlocked.boss_neon.diff === 'standard', 'boss_neon diff not standard');

    // --- realtime challenge/career stats ---
    const s = G.stats;
    s.nearMisses = 10; s.maxCombo = 16; s.parries = 3; s.overdrives = 2; s.takedowns = 12;
    s.topSpeed = 70; s.crashes = 0; s.hits = 160; s.boostTime = 65; s.distance = 30050;
    dbg.sim(0.25);
    assert(G.state === 'race', 'left race before finish');
    const realtimeIds = ['near_miss_10_run', 'combo_15', 'parry_3_run', 'overdrive_2_run', 'top_speed_460', 'takedowns_8_run', 'career_takedowns_5', 'career_boost_60s', 'career_dist_30km', 'career_hits_150'];
    for (const id of realtimeIds) assert(dbg.achIsUnlocked(id), 'missing realtime unlock ' + id);
    assert(document.querySelectorAll('.ach-toast').length > 0, 'no live toast during race stats');

    // --- finish #1, zero crashes, SSS ---
    resetP();
    G.traffic = []; G.hazards = []; G.pickups = [];
    G.ais.forEach(a => { a.alive = false; a.finished = false; a.z = 10; a.speed = 0; });
    s.crashes = 0; s.healthLeft = p.maxHealth;
    p.health = p.maxHealth; p.alive = true; p.crashTimer = 0; p.invuln = 99; p.speed = 55;
    p.z = dbg.mapInfo().length - 0.6;
    dbg.setTime(125);
    dbg.sim(0.12);
    assert(G.state === 'finish', 'finish state not reached: ' + G.state);
    assert(G.verdict && G.verdict.grade === 'SSS' && G.verdict.gradeIdx === 6, 'verdict not SSS: ' + (G.verdict && G.verdict.grade) + '/' + (G.verdict && G.verdict.gradeIdx));
    const newIds = (G.newAchievements || []).map(d => d.id);
    const expected = ['first_run', 'grade_s_plus', 'grade_sss', 'no_crash_win', 'secret_parry_ko', 'near_miss_10_run', 'combo_15', 'parry_3_run', 'overdrive_2_run', 'top_speed_460', 'takedowns_8_run', 'boss_neon', 'collector_15'];
    for (const id of expected) {
      assert(dbg.achIsUnlocked(id), 'missing general unlock ' + id);
      assert(newIds.includes(id), 'missing from G.newAchievements: ' + id);
    }
    const hellUnlocked = dbg.ACH_DEFS.filter(d => d.hellOnly && dbg.achIsUnlocked(d.id)).map(d => d.id);
    assert(hellUnlocked.length === 0, 'hell achievements unlocked in standard: ' + JSON.stringify(hellUnlocked));
    assert(ACH.data.unlocked.grade_sss.diff === 'standard' && ACH.data.unlocked.secret_parry_ko.diff === 'standard', 'standard diff metadata wrong');
    const verdict = { grade: G.verdict.grade, gradeIdx: G.verdict.gradeIdx, score: G.verdict.score, diff: G.verdict.difficulty };
    const unlockedCount = Object.keys(ACH.data.unlocked).length;
    dbg.results();
    return { unlockedCount, verdict, newIds, unlockedIds: Object.keys(ACH.data.unlocked), toastCount: document.querySelectorAll('.ach-toast').length };
  })()`);
  log('standard run ok', { unlockedCount: std.unlockedCount, verdict: std.verdict, newCount: std.newIds.length, hellLeak: std.unlockedIds.filter(id => id.startsWith('hell_')) });

  // =========================================================================
  // 3b. Hell mode: upward compatibility, mythic toast, combat master, neon run
  // =========================================================================
  const hellNeon = await mainPage.eval(`(() => {
    const dbg = window.__game, G = dbg.G, INPUT = dbg.INPUT, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    dbg.returnToTitle();
    if (dbg.mapInfo().id !== 'neon') {
      const card = document.querySelector('.map-card[data-map-id="neon"]');
      assert(card, 'neon card missing'); card.click();
    }
    assert(dbg.mapInfo().id === 'neon', 'neon not active');
    dbg.setDifficulty('hell');
    assert(dbg.getDifficulty() === 'hell', 'difficulty not hell');
    dbg.resetAch();
    dbg.clearAchToasts();
    dbg.setDifficulty('hell');
    assert(Object.keys(ACH.data.unlocked).length === 0, 'hell reset not empty');
    dbg.start(0); dbg.skipCountdown();
    assert(G.state === 'race', 'hell race not started');
    for (const k of Object.keys(INPUT.keys)) INPUT.keys[k] = false;
    G.pickups = []; G.hazards = []; G.traffic = [];
    const p = G.player;
    const resetP = () => {
      p.z = 100; p.lat = 0; p.speed = 0; p.latVel = 0; p.alive = true; p.crashTimer = 0; p.invuln = 0;
      p.health = p.maxHealth; p.guard = p.guardMax; p.overdrive = 0; p.overdriveT = 0;
      p.combo = 0; p.comboTime = 0; p.maxCombo = 0; p.attackAnim = null; p.attackCooldown = 0;
      p.blocking = false; p.blockT = 0; p.parryLock = 0;
    };
    resetP();
    G.ais.forEach((a, i) => {
      a.alive = false; a.finished = false; a.atk = null; a.attackAnim = null; a.health = a.healthMax;
      a.z = 10 + i * 0.1; a.lat = 0; a.speed = 0; a.latVel = 0; a.stunT = 0; a.hitByHuman = null; a.hitByHumanT = -99;
    });

    // --- boss KO in hell: upward compatibility + mythic toast ---
    const boss = G.ais.find(a => a.boss);
    assert(boss, 'boss missing');
    boss.alive = true; boss.finished = false; boss.healthMax = 1000; boss.maxHealth = 1000; boss.health = 1;
    boss.stunT = 999; boss.blockChance = 0; boss.atk = null; boss.attackAnim = null;
    boss.lat = -0.85; boss.latVel = 0; boss.speed = 0; boss.z = p.z + 0.5; boss.hitByHuman = null; boss.hitByHumanT = -99;
    dbg.attack(-1); dbg.sim(0.2);
    assert(!boss.alive, 'hell boss KO failed');
    assert(dbg.achIsUnlocked('boss_neon'), 'boss_neon missing on hell boss KO (upward compat)');
    assert(dbg.achIsUnlocked('hell_boss_ko'), 'hell_boss_ko missing');
    assert(ACH.data.career.hellBosses >= 1, 'career.hellBosses not incremented');
    assert(ACH.data.unlocked.hell_boss_ko.diff === 'hell', 'hell_boss_ko diff not hell');
    const mythicToast = document.querySelector('.ach-toast.mythic');
    assert(mythicToast, 'no .ach-toast.mythic after hell boss KO');
    assert((mythicToast.textContent || '').includes('炼狱斩首') || (mythicToast.textContent || '').includes('HELL'), 'mythic toast content unexpected');

    // --- 5 more real takedowns -> 6 total -> hell_combat_master ---
    const nonBoss = G.ais.filter(a => !a.boss);
    let killed = 0;
    for (const ai of nonBoss) {
      if (G.stats.takedowns >= 6) break;
      resetP();
      ai.alive = true; ai.finished = false; ai.healthMax = 1000; ai.maxHealth = 1000; ai.health = 1;
      ai.stunT = 999; ai.blockChance = 0; ai.atk = null; ai.attackAnim = null;
      ai.lat = -0.85; ai.latVel = 0; ai.speed = 0; ai.z = p.z + 0.5; ai.hitByHuman = null; ai.hitByHumanT = -99;
      const before = G.stats.takedowns;
      dbg.attack(-1); dbg.sim(0.2);
      assert(!ai.alive, 'AI kill failed');
      assert(G.stats.takedowns === before + 1, 'takedown not counted: ' + before + ' -> ' + G.stats.takedowns);
      killed++;
    }
    assert(killed >= 5, 'needed 5 more kills got ' + killed);
    assert(G.stats.takedowns >= 6, 'takedowns < 6: ' + G.stats.takedowns);
    assert(dbg.achIsUnlocked('hell_combat_master'), 'hell_combat_master missing at ' + G.stats.takedowns + ' takedowns');

    // --- finish neon hell run, #1, zero crashes ---
    resetP();
    G.traffic = []; G.hazards = []; G.pickups = [];
    G.ais.forEach(a => { a.alive = false; a.finished = false; a.z = 10; a.speed = 0; });
    const s = G.stats;
    s.crashes = 0; s.healthLeft = p.maxHealth;
    p.health = p.maxHealth; p.alive = true; p.crashTimer = 0; p.invuln = 99; p.speed = 55;
    p.z = dbg.mapInfo().length - 0.6;
    dbg.setTime(120);
    dbg.sim(0.12);
    assert(G.state === 'finish', 'hell neon finish not reached');
    assert(G.verdict && G.verdict.difficulty === 'hell', 'verdict difficulty not hell');
    assert(ACH.data.career.hellRuns === 1, 'hellRuns != 1: ' + ACH.data.career.hellRuns);
    assert(ACH.data.career.hellMapsCleared.neon === true, 'hellMapsCleared.neon not set');
    for (const id of ['first_run', 'hell_first_clear', 'hell_first_win', 'hell_no_crash', 'no_crash_win', 'boss_neon', 'hell_boss_ko', 'hell_combat_master']) {
      assert(dbg.achIsUnlocked(id), 'missing hell neon unlock ' + id);
    }
    const out = { takedowns: G.stats.takedowns, mythicToast: mythicToast.textContent.replace(/\\s+/g, ' ').trim(), unlocked: Object.keys(ACH.data.unlocked) };
    dbg.results();
    return out;
  })()`);
  log('hell neon run ok', { takedowns: hellNeon.takedowns, unlockedCount: hellNeon.unlocked.length });

  // =========================================================================
  // 3c. Hell runs across yunque, chixiu, youchao — all 4 maps, wings unlock
  // =========================================================================
  const hellMaps = await mainPage.eval(`(() => {
    const dbg = window.__game, G = dbg.G, INPUT = dbg.INPUT, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    const runs = [];
    for (const mapId of ['yunque', 'chixiu', 'youchao']) {
      dbg.returnToTitle();
      const card = document.querySelector('.map-card[data-map-id="' + mapId + '"]');
      assert(card, 'map card missing ' + mapId);
      card.click();
      assert(dbg.mapInfo().id === mapId, 'map not active: expected ' + mapId + ' got ' + dbg.mapInfo().id);
      dbg.setDifficulty('hell');
      assert(dbg.getDifficulty() === 'hell', 'difficulty not hell on ' + mapId);
      dbg.start(0); dbg.skipCountdown();
      assert(G.state === 'race', 'race not started on ' + mapId);
      for (const k of Object.keys(INPUT.keys)) INPUT.keys[k] = false;
      G.pickups = []; G.hazards = []; G.traffic = [];
      const p = G.player, s = G.stats;
      p.z = 100; p.lat = 0; p.speed = 0; p.latVel = 0; p.alive = true; p.crashTimer = 0; p.invuln = 99; p.health = p.maxHealth;
      G.ais.forEach(a => { a.alive = false; a.finished = false; a.z = 10; a.speed = 0; a.atk = null; });
      s.crashes = 0; s.healthLeft = p.maxHealth;
      p.health = p.maxHealth; p.alive = true; p.crashTimer = 0; p.invuln = 99; p.speed = 55;
      p.z = dbg.mapInfo().length - 0.6;
      dbg.setTime(110);
      dbg.sim(0.12);
      assert(G.state === 'finish', 'finish not reached on ' + mapId + ' state=' + G.state);
      assert(G.verdict && G.verdict.difficulty === 'hell', 'verdict diff not hell on ' + mapId);
      assert(ACH.data.career.hellMapsCleared[mapId] === true, 'hellMapsCleared missing ' + mapId);
      assert(dbg.achIsUnlocked('hell_first_clear'), 'hell_first_clear missing');
      runs.push({ mapId, unlocked: Object.keys(ACH.data.unlocked).length, hellMaps: Object.keys(ACH.data.career.hellMapsCleared).sort() });
      dbg.results();
    }
    for (const id of ['hell_first_clear', 'hell_first_win', 'hell_no_crash', 'hell_all_maps', 'all_maps_clear', 'no_crash_win', 'first_run']) {
      assert(dbg.achIsUnlocked(id), 'missing final hell unlock ' + id);
    }
    for (const def of dbg.ACH_DEFS.filter(d => d.hellOnly)) {
      assert(dbg.achIsUnlocked(def.id), 'missing hell-only achievement ' + def.id);
    }
    assert(ACH.data.career.hellRuns === 4, 'hellRuns expected 4 got ' + ACH.data.career.hellRuns);
    assert(dbg.achIsItemUnlocked('back_inferno_wings') === true, 'back_inferno_wings still locked');
    assert(dbg.achGetEquipped().back === 'back_none', 'back not default before equip');
    const eq = dbg.equipCosmetic('back', 'back_inferno_wings');
    assert(eq === true, 'equip back_inferno_wings failed');
    assert(dbg.achGetEquipped().back === 'back_inferno_wings', 'back not equipped');
    assert(dbg.achGetEffectiveLoadout().back === 'back_inferno_wings', 'effective back not wings');
    return { runs, unlockedCount: Object.keys(ACH.data.unlocked).length, career: { hellRuns: ACH.data.career.hellRuns, hellWins: ACH.data.career.hellWins, hellMapsCleared: ACH.data.career.hellMapsCleared, mapsCleared: ACH.data.career.mapsCleared } };
  })()`);
  log('hell all maps ok', hellMaps);

  // ---- Screenshot 1: Wardrobe / Achievements / Hell Rush category ----
  const shot1Info = await mainPage.eval(`(() => {
    const dbg = window.__game;
    dbg.returnToTitle();
    dbg.clearAchToasts();
    document.getElementById('btn-wardrobe').click();
    const wd = document.getElementById('wardrobe-drawer');
    if (wd.classList.contains('hidden')) throw new Error('ASSERT: wardrobe did not open');
    const achTab = document.getElementById('wd-tab-btn-ach');
    if (!achTab.classList.contains('active')) achTab.click();
    const cat = document.querySelector('.wd-cat-btn[data-cat="hell"]');
    if (!cat) throw new Error('ASSERT: hell category button missing');
    cat.click();
    const activeCat = document.querySelector('.wd-cat-btn.active');
    const body = document.querySelector('#wardrobe-drawer .wd-body');
    if (body) body.scrollTop = 0;
    return {
      hellCards: document.querySelectorAll('#wd-ach-list .wd-ach-card.hell').length,
      unlockedHell: document.querySelectorAll('#wd-ach-list .wd-ach-card.hell.unlocked').length,
      catActive: !!(activeCat && activeCat.dataset.cat === 'hell'),
      summary: document.getElementById('wd-ach-summary').textContent.replace(/\\s+/g, ' ').trim(),
    };
  })()`);
  log('shot1 setup', shot1Info);
  assert(shot1Info.hellCards === 6 && shot1Info.unlockedHell === 6 && shot1Info.catActive, 'hell category not showing 6/6 unlocked');
  await waitFor(() => mainPage.eval(`window.__game.G._wdCamMix > 0.9`), 4000, 'wardrobe camera mix');
  await sleep(550);
  const shot1 = await mainPage.screenshot('shot-wardrobe-ach.png');
  log('screenshot 1 saved', shot1);
  await mainPage.eval(`document.getElementById('btn-wardrobe-close').click(); 'closed'`);
  await waitFor(() => mainPage.eval(`document.getElementById('wardrobe-drawer').classList.contains('hidden') && !document.getElementById('title').classList.contains('wardrobe-open')`), 2500, 'wardrobe closed after shot1');
  await waitFor(() => mainPage.eval(`(window.__game.G._wdCamMix || 0) < 0.1`), 4000, 'camera reset after shot1');

  // =========================================================================
  // 4. Wardrobe drawer UI, 3D try-on, full hell set preview, FX previews, auto-revert
  // =========================================================================
  const wdUi = await mainPage.eval(`(() => {
    const dbg = window.__game, G = dbg.G, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    dbg.setDifficulty('standard');
    dbg.resetAch();
    dbg.clearAchToasts();
    assert(dbg.achGetEquipped().head === 'head_none', 'reset equipped head not default');
    const cam0 = G._wdCamMix || 0;
    document.getElementById('btn-wardrobe').click();
    assert(!document.getElementById('wardrobe-drawer').classList.contains('hidden'), 'drawer not visible');
    assert(document.getElementById('title').classList.contains('wardrobe-open'), '#title.wardrobe-open missing');
    assert(document.getElementById('wd-tab-btn-ach').classList.contains('active'), 'ach tab not active by default');
    // Cosmetics tab
    document.getElementById('wd-tab-btn-cos').click();
    assert(document.getElementById('wd-tab-btn-cos').classList.contains('active'), 'cos tab not active');
    assert(!document.getElementById('wd-panel-cos').classList.contains('hidden'), 'cos panel hidden');
    assert(document.getElementById('wd-panel-ach').classList.contains('hidden'), 'ach panel visible');
    // Phase-2 teasers
    const teasers = {};
    for (const slot of ['paint', 'scarf', 'title']) {
      const btn = document.querySelector('.wd-slot-btn[data-slot="' + slot + '"]');
      assert(btn, 'phase2 slot button missing ' + slot);
      btn.click();
      const card = document.querySelector('#wd-cos-grid .wd-roadmap-card');
      assert(card, 'phase2 roadmap card missing for ' + slot);
      assert(card.textContent.includes('PHASE 2'), 'phase2 badge text missing for ' + slot);
      teasers[slot] = (card.querySelector('.wd-roadmap-title') || card).textContent.replace(/\\s+/g, ' ').trim();
    }
    // Locked head item click -> preview only
    const headBtn = document.querySelector('.wd-slot-btn[data-slot="head"]');
    assert(headBtn, 'head slot button missing');
    headBtn.click();
    const crownCard = document.querySelector('.wd-item-card[data-item="head_inferno_crown"]');
    assert(crownCard, 'crown card missing');
    assert(crownCard.classList.contains('state-locked'), 'crown should be locked after reset');
    crownCard.click();
    assert(dbg.achGetEffectiveLoadout().head === 'head_inferno_crown', 'effective head not crown preview: ' + dbg.achGetEffectiveLoadout().head);
    assert(dbg.achGetEquipped().head === 'head_none', 'equipped head changed on locked click: ' + dbg.achGetEquipped().head);
    assert(document.querySelector('.wd-preview-note'), 'preview note missing');
    // Full hell set preview
    document.getElementById('btn-preview-hell-set').click();
    const set = dbg.COSMETIC_SETS.hell_mythic.items;
    const eff = dbg.achGetEffectiveLoadout();
    for (const [slot, id] of Object.entries(set)) assert(eff[slot] === id, 'hell set preview slot ' + slot + ' = ' + eff[slot]);
    assert(dbg.achGetEquipped().head === 'head_none', 'equipped changed on full set preview');
    assert(ACH.previewSetId === 'hell_mythic', 'previewSetId not hell_mythic');
    assert(document.getElementById('wd-hell-banner').classList.contains('previewing'), 'hell banner not previewing');
    assert(!document.getElementById('btn-clear-preview').classList.contains('hidden'), 'clear preview button hidden');
    return { cam0, teasers, effective: eff, equipped: dbg.achGetEquipped() };
  })()`);
  log('wardrobe ui ok', { cam0: wdUi.cam0, teasers: wdUi.teasers });
  await waitFor(() => mainPage.eval(`window.__game.G._wdCamMix > 0.92`), 4000, 'wardrobe camera mix after open');
  const camNow = await mainPage.eval(`window.__game.G._wdCamMix`);
  assert(camNow > wdUi.cam0 && camNow > 0.9, 'camera mix did not rise: ' + wdUi.cam0 + ' -> ' + camNow);

  // Wardrobe-open visuals: no dark right-side wash / drawer shadow; orbit hint visible.
  const wdStyle = await mainPage.eval(`(() => {
    const title = document.getElementById('title'), drawer = document.getElementById('wardrobe-drawer');
    const cs = getComputedStyle(title), ds = getComputedStyle(drawer);
    const hint = document.getElementById('wd-orbit-hint');
    const orbit = window.__game.G._wdOrbit || null;
    return {
      titleBgImage: cs.backgroundImage,
      titleBgColor: cs.backgroundColor,
      drawerShadow: ds.boxShadow,
      drawerLeft: drawer.getBoundingClientRect().left,
      hint: hint ? hint.textContent.trim() : null,
      orbit: orbit ? { yaw: orbit.yaw, pitch: orbit.pitch, targetYaw: orbit.targetYaw, targetPitch: orbit.targetPitch, dragging: orbit.dragging, userControlled: orbit.userControlled } : null,
    };
  })()`);
  log('wardrobe style', { titleBgImage: wdStyle.titleBgImage, drawerShadow: wdStyle.drawerShadow, hint: wdStyle.hint, drawerLeft: wdStyle.drawerLeft });
  assert(wdStyle.titleBgImage === 'none', '#title.wardrobe-open still has background gradient: ' + wdStyle.titleBgImage);
  assert(!/rgba?\(0,\s*0,\s*0/.test(wdStyle.drawerShadow), 'drawer still casts dark shadow: ' + wdStyle.drawerShadow);
  assert(wdStyle.hint && wdStyle.hint.includes('拖拽') && wdStyle.hint.includes('旋转'), 'orbit hint missing: ' + wdStyle.hint);
  assert(wdStyle.orbit && wdStyle.orbit.yaw === 0 && wdStyle.orbit.targetYaw === 0 && wdStyle.orbit.targetPitch === 0 && !wdStyle.orbit.userControlled, 'orbit state not reset on open: ' + JSON.stringify(wdStyle.orbit));

  // FX preview buttons
  const glBase = await mainPage.eval(`window.__game.R.gl.getError()`);
  assert(glBase === 0, 'WebGL baseline error: ' + glBase);
  const fxChecks = {};
  for (const kind of ['weapon', 'boost', 'aura', 'combat']) {
    const r1 = await mainPage.eval(`(() => {
      const dbg = window.__game, p = dbg.G.player;
      dbg.PARTS.list.length = 0;
      const before = dbg.PARTS.list.length;
      const btn = document.querySelector('.wd-fx-btn[data-fx="${kind}"]');
      if (!btn) throw new Error('ASSERT: missing fx btn ${kind}');
      btn.click();
      return { before, after: dbg.PARTS.list.length, attack: !!p.attackAnim, boostT: p._previewBoostT || 0, auraT: p._previewAuraT || 0, glErr: dbg.R.gl.getError(), lost: dbg.R.gl.isContextLost() };
    })()`);
    await sleep(180);
    const r2 = await mainPage.eval(`(() => {
      const dbg = window.__game, p = dbg.G.player;
      return { count: dbg.PARTS.list.length, attack: !!p.attackAnim, boostT: p._previewBoostT || 0, auraT: p._previewAuraT || 0, glErr: dbg.R.gl.getError(), lost: dbg.R.gl.isContextLost() };
    })()`);
    log('fx preview', kind, { immediate: r1.after, later: r2.count, attack: r1.attack || r2.attack, boostT: r2.boostT, auraT: r2.auraT });
    assert(r1.glErr === 0 && r2.glErr === 0, 'WebGL error after ' + kind + ': ' + r1.glErr + '/' + r2.glErr);
    assert(!r1.lost && !r2.lost, 'WebGL context lost after ' + kind);
    assert(r1.after > r1.before || r2.count > 0, 'no particles spawned for ' + kind);
    if (kind === 'weapon') assert(r1.attack || r2.attack, 'weapon preview attackAnim missing');
    if (kind === 'boost') assert(r2.boostT > 0, 'boost preview timer inactive');
    if (kind === 'aura') assert(r2.auraT > 0, 'aura preview timer inactive');
    if (kind === 'combat') assert(r1.after > r1.before, 'combat preview spawned no particles immediately');
    fxChecks[kind] = { count: r2.count, immediate: r1.after };
  }

  // ---- Screenshot 2: Wardrobe Cosmetics + hell_mythic 3D preview + aura/weapon FX ----
  await mainPage.eval(`(() => {
    const dbg = window.__game, p = dbg.G.player;
    dbg.clearAchToasts();
    const body = document.querySelector('#wardrobe-drawer .wd-body');
    if (body) body.scrollTop = 0;
    if (dbg.ACH.previewSetId !== 'hell_mythic') dbg.achPreviewSet('hell_mythic');
    p._previewBoostT = 0; p._previewAuraT = 0; p.attackAnim = null;
    dbg.PARTS.list.length = 0;
    dbg.previewRiderFx('aura');
    return true;
  })()`);
  await sleep(750);
  await mainPage.eval(`(() => {
    const dbg = window.__game, p = dbg.G.player;
    dbg.PARTS.list.length = 0;
    // Stagger continuous aura pulses/flames past the capture window so the 3D
    // showcase stays legible while the aura preview timer remains active.
    p._flameAcc = -1000; p._auraAcc = 0;
    p._auraPulseT = 9; p._auraPillarT = 9; p._auraOrbitT = 9; p._auraSmokeT = 9;
    return true;
  })()`);
  await sleep(60);
  await mainPage.eval(`window.__game.previewRiderFx('weapon'); 'weapon'`);
  await sleep(700);
  const shot2State = await mainPage.eval(`(() => {
    const dbg = window.__game, p = dbg.G.player, eff = dbg.achGetEffectiveLoadout();
    return { auraT: p._previewAuraT, previewSetId: dbg.ACH.previewSetId, head: eff.head, back: eff.back, weapon: eff.weapon };
  })()`);
  log('shot2 state', shot2State);
  assert(shot2State.previewSetId === 'hell_mythic' && shot2State.head === 'head_inferno_crown' && shot2State.back === 'back_inferno_wings' && shot2State.weapon === 'wpn_hell_greatsword', 'shot2 preview state invalid');
  assert(shot2State.auraT > 0, 'shot2 aura preview not active');
  const shot2 = await mainPage.screenshot('shot-wardrobe-hellset.png');
  log('screenshot 2 saved', shot2);

  // ---- Wardrobe orbit camera: drag showcase, block drawer drags, keys, reset ----
  const wdBox = await mainPage.eval(`(() => {
    const r = document.getElementById('wardrobe-drawer').getBoundingClientRect();
    const o = window.__game.G._wdOrbit;
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight, bikeIdx: window.__game.G.bikeIdx, orbit: { yaw: o.yaw, pitch: o.pitch, targetYaw: o.targetYaw, targetPitch: o.targetPitch } };
  })()`);
  const sx = Math.round(Math.min(wdBox.left * 0.5, wdBox.vw * 0.28));
  const sy = Math.round(wdBox.vh * 0.5);
  assert(sx < wdBox.left - 40, 'showcase drag point is not left of drawer: ' + sx + ' vs ' + wdBox.left);
  await mainPage.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sx, y: sy, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(40);
  const midDrag = await mainPage.eval(`(() => {
    const o = window.__game.G._wdOrbit;
    return { dragging: o.dragging, pointerId: o.pointerId, userControlled: o.userControlled, titleDragging: document.getElementById('title').classList.contains('wd-dragging') };
  })()`);
  assert(midDrag.dragging === true && midDrag.pointerId !== null && midDrag.userControlled === true, 'pointerdown on showcase did not start orbit drag: ' + JSON.stringify(midDrag));
  assert(midDrag.titleDragging === true, 'wd-dragging cursor class missing while dragging');
  for (let i = 1; i <= 6; i++) {
    await mainPage.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx + i * 24, y: sy - i * 8, button: 'left', buttons: 1 });
    await sleep(16);
  }
  await mainPage.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sx + 144, y: sy - 48, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(60);
  await waitFor(() => mainPage.eval(`Math.abs(window.__game.G._wdOrbit.yaw) > 0.5`), 2500, 'wardrobe orbit yaw damping');
  const afterDrag = await mainPage.eval(`(() => {
    const o = window.__game.G._wdOrbit;
    return { yaw: o.yaw, pitch: o.pitch, targetYaw: o.targetYaw, targetPitch: o.targetPitch, dragging: o.dragging, pointerId: o.pointerId, userControlled: o.userControlled, titleDragging: document.getElementById('title').classList.contains('wd-dragging') };
  })()`);
  log('orbit drag', { before: wdBox.orbit, after: { yaw: afterDrag.yaw, pitch: afterDrag.pitch, targetYaw: afterDrag.targetYaw, targetPitch: afterDrag.targetPitch } });
  assert(Math.abs(afterDrag.targetYaw - 144 * 0.009) < 0.06, 'orbit targetYaw mismatch after drag: ' + afterDrag.targetYaw);
  assert(afterDrag.yaw > 0.5 && afterDrag.yaw <= afterDrag.targetYaw + 0.01, 'orbit yaw did not damp toward drag target: ' + afterDrag.yaw + ' / ' + afterDrag.targetYaw);
  assert(afterDrag.targetPitch > 0.2 && afterDrag.targetPitch <= 0.82, 'orbit pitch not updated/clamped after drag: ' + afterDrag.targetPitch);
  assert(afterDrag.pitch > 0.1 && afterDrag.pitch <= 0.82, 'orbit pitch did not damp/clamp: ' + afterDrag.pitch);
  assert(afterDrag.dragging === false && afterDrag.pointerId === null && afterDrag.titleDragging === false, 'orbit drag did not end cleanly: ' + JSON.stringify(afterDrag));

  // Dragging that starts inside the drawer must not orbit the camera.
  const drawerDragX = Math.round(wdBox.left + 6), drawerDragY = Math.round(wdBox.top + Math.min(220, wdBox.vh * 0.35));
  await mainPage.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: drawerDragX, y: drawerDragY, button: 'left', buttons: 1, clickCount: 1 });
  await mainPage.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: drawerDragX + 60, y: drawerDragY - 20, button: 'left', buttons: 1 });
  await mainPage.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: drawerDragX + 60, y: drawerDragY - 20, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(80);
  const afterDrawerDrag = await mainPage.eval(`(() => { const o = window.__game.G._wdOrbit; return { targetYaw: o.targetYaw, targetPitch: o.targetPitch, dragging: o.dragging }; })()`);
  assert(Math.abs(afterDrawerDrag.targetYaw - afterDrag.targetYaw) < 1e-6 && Math.abs(afterDrawerDrag.targetPitch - afterDrag.targetPitch) < 1e-6, 'dragging inside drawer changed orbit target: ' + JSON.stringify(afterDrawerDrag));
  assert(afterDrawerDrag.dragging === false, 'drawer drag left orbit dragging=true');

  // Arrow keys orbit while wardrobe is open and must not change selected bike.
  await mainPage.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
  await sleep(260);
  await mainPage.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowRight', key: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
  await sleep(60);
  const afterKeys = await mainPage.eval(`(() => { const dbg = window.__game, o = dbg.G._wdOrbit; return { targetYaw: o.targetYaw, targetPitch: o.targetPitch, userControlled: o.userControlled, bikeIdx: dbg.G.bikeIdx }; })()`);
  log('orbit keys', { yawDelta: +(afterKeys.targetYaw - afterDrag.targetYaw).toFixed(3), bikeIdx: afterKeys.bikeIdx });
  assert(afterKeys.targetYaw > afterDrag.targetYaw + 0.15, 'ArrowRight did not increase orbit yaw: ' + afterKeys.targetYaw);
  assert(afterKeys.bikeIdx === wdBox.bikeIdx, 'ArrowRight changed bike selection while wardrobe open: ' + afterKeys.bikeIdx);

  // Close via Escape and verify auto-revert + orbit reset
  const wdClose = await mainPage.eval(`(() => {
    const dbg = window.__game;
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true }));
    const eff = dbg.achGetEffectiveLoadout(), eq = dbg.achGetEquipped();
    const slots = dbg.COSMETIC_SLOTS.map(s => s.id);
    const same = slots.every(id => eff[id] === eq[id]);
    const o = dbg.G._wdOrbit || {};
    return {
      hidden: document.getElementById('wardrobe-drawer').classList.contains('hidden'),
      titleOpen: document.getElementById('title').classList.contains('wardrobe-open'),
      same, eff, eq,
      preview: dbg.ACH.preview,
      previewSetId: dbg.ACH.previewSetId,
      glErr: dbg.R.gl.getError(),
      orbit: { yaw: o.yaw, pitch: o.pitch, targetYaw: o.targetYaw, targetPitch: o.targetPitch, dragging: o.dragging, pointerId: o.pointerId, userControlled: o.userControlled, autoBlend: o.autoBlend, titleDragging: document.getElementById('title').classList.contains('wd-dragging') },
    };
  })()`);
  log('wardrobe close', { hidden: wdClose.hidden, same: wdClose.same, head: wdClose.eff.head, back: wdClose.eff.back, orbit: wdClose.orbit });
  assert(wdClose.hidden, 'Escape did not close drawer');
  assert(!wdClose.titleOpen, '#title.wardrobe-open not removed on Escape');
  assert(wdClose.same, 'effective loadout did not revert to equipped: ' + JSON.stringify(wdClose.eff) + ' vs ' + JSON.stringify(wdClose.eq));
  assert(wdClose.eq.head === 'head_none' && wdClose.eq.back === 'back_none', 'equipped unexpectedly altered');
  assert(wdClose.preview === null && wdClose.previewSetId === null, 'preview state not cleared on close');
  assert(wdClose.glErr === 0, 'WebGL error after previews: ' + wdClose.glErr);
  assert(wdClose.orbit.yaw === 0 && wdClose.orbit.pitch === 0 && wdClose.orbit.targetYaw === 0 && wdClose.orbit.targetPitch === 0 && wdClose.orbit.dragging === false && wdClose.orbit.pointerId === null && wdClose.orbit.userControlled === false && wdClose.orbit.titleDragging === false, 'orbit state not reset on close: ' + JSON.stringify(wdClose.orbit));

  // After closing, dragging where the title controls live must not leak orbit state.
  await mainPage.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 80, y: sy, button: 'left', buttons: 1, clickCount: 1 });
  await mainPage.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 180, y: sy, button: 'left', buttons: 1 });
  await mainPage.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 180, y: sy, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(60);
  const closedOrbit = await mainPage.eval(`(() => { const o = window.__game.G._wdOrbit; return { yaw: o.yaw, targetYaw: o.targetYaw, targetPitch: o.targetPitch, dragging: o.dragging }; })()`);
  assert(closedOrbit.yaw === 0 && closedOrbit.targetYaw === 0 && closedOrbit.targetPitch === 0 && closedOrbit.dragging === false, 'orbit leaked after close: ' + JSON.stringify(closedOrbit));
  await waitFor(() => mainPage.eval(`(window.__game.G._wdCamMix || 0) < 0.1`), 4000, 'camera reset after wardrobe close');
  const postWdErrors = mainPage.errors();
  assert(postWdErrors.length === 0, 'page errors during wardrobe tests:\n' + postWdErrors.join('\n'));

  // =========================================================================
  // 5. Title-screen Konami cheat (toggle ON / OFF)
  // =========================================================================
  const konami1 = await mainPage.eval(`(() => {
    const dbg = window.__game, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    dbg.resetAch();
    dbg.clearAchToasts();
    // Unlock 1 real achievement and equip its legitimately unlocked reward.
    const uReal = dbg.unlockAch('first_run', { diff: 'standard', silent: true });
    assert(uReal === true, 'first_run unlock failed');
    assert(dbg.achIsUnlocked('first_run') === true, 'first_run not legitimately unlocked');
    const eReal = dbg.equipCosmetic('head', 'head_cat_ears');
    assert(eReal === true, 'equip head_cat_ears failed');
    assert(dbg.achGetEquipped().head === 'head_cat_ears', 'head_cat_ears not equipped');
    assert(dbg.achIsItemUnlocked('back_inferno_wings') === false, 'back_inferno_wings should start locked');
    assert(ACH.data.cheatUnlockAll === false, 'cheatUnlockAll should start false');
    const seq = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA', 'KeyB', 'KeyA'];
    const keyFor = { ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', KeyB: 'b', KeyA: 'a' };
    for (const code of seq) {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, key: keyFor[code], bubbles: true, cancelable: true }));
    }
    assert(ACH.data.cheatUnlockAll === true, 'Konami did not set cheatUnlockAll');
    const unlockables = Object.values(dbg.COSMETICS).filter(c => !!c.achId);
    assert(unlockables.length === 31, 'unlockables != 31');
    const locked = unlockables.filter(c => !dbg.achIsItemUnlocked(c.id)).map(c => c.id);
    assert(locked.length === 0, 'cheat did not unlock all items: ' + JSON.stringify(locked));
    const eq = dbg.equipCosmetic('back', 'back_inferno_wings');
    assert(eq === true, 'equip wings after cheat failed');
    assert(dbg.achGetEquipped().back === 'back_inferno_wings', 'wings not equipped');
    assert(dbg.achGetEquipped().head === 'head_cat_ears', 'legit head item lost after cheat ON');
    const toast = document.querySelector('.ach-toast.mythic');
    assert(toast, '.ach-toast.mythic missing after Konami');
    assert(Object.keys(ACH.data.unlocked).length === 1 && dbg.achIsUnlocked('first_run'), 'Konami should not unlock extra achievements: ' + JSON.stringify(Object.keys(ACH.data.unlocked)));
    const raw = localStorage.getItem('baoli_moto_ach_v1');
    const stored = raw ? JSON.parse(raw) : null;
    assert(stored && stored.cheatUnlockAll === true, 'cheatUnlockAll not persisted');
    assert(stored.equipped && stored.equipped.back === 'back_inferno_wings', 'equipped wings not persisted');
    assert(stored.equipped && stored.equipped.head === 'head_cat_ears', 'equipped cat ears not persisted');
    assert(stored.unlocked && stored.unlocked.first_run, 'first_run unlock not persisted');
    return { cheat: ACH.data.cheatUnlockAll, unlockedCount: Object.keys(ACH.data.unlocked).length, toast: toast.textContent.replace(/\\s+/g, ' ').trim(), equipped: dbg.achGetEquipped() };
  })()`);
  log('konami ok', { cheat: konami1.cheat, unlockedCount: konami1.unlockedCount, equippedBack: konami1.equipped.back, equippedHead: konami1.equipped.head });

  // Reload: cheat + equip + real achievement must persist
  await mainPage.send('Page.reload');
  await waitFor(() => mainPage.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 15000, 'boot after reload');
  await mainPage.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  const konami2 = await mainPage.eval(`(() => {
    const dbg = window.__game, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    assert(ACH.data.cheatUnlockAll === true, 'cheatUnlockAll did not persist reload');
    const unlockables = Object.values(dbg.COSMETICS).filter(c => !!c.achId);
    assert(unlockables.every(c => dbg.achIsItemUnlocked(c.id)), 'not all items unlocked after reload');
    const eq = dbg.achGetEquipped();
    assert(eq.back === 'back_inferno_wings', 'equipped wings did not persist reload');
    assert(eq.head === 'head_cat_ears', 'equipped cat ears did not persist reload');
    assert(dbg.achIsUnlocked('first_run') === true, 'first_run did not persist reload');
    assert(Object.keys(ACH.data.unlocked).length === 1, 'achievement count not 1 after reload');
    return { cheat: ACH.data.cheatUnlockAll, equipped: eq };
  })()`);
  log('reload persistence ok', { cheat: konami2.cheat, back: konami2.equipped.back, head: konami2.equipped.head });

  // Second Konami entry toggles cheat OFF: cheat-only gear reverts, legit gear + progress stay.
  const konamiOff = await mainPage.eval(`(() => {
    const dbg = window.__game, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    dbg.clearAchToasts();
    const seq = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA', 'KeyB', 'KeyA'];
    const keyFor = { ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', KeyB: 'b', KeyA: 'a' };
    for (const code of seq) {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, key: keyFor[code], bubbles: true, cancelable: true }));
    }
    assert(ACH.data.cheatUnlockAll === false, 'second Konami did not turn cheat off');
    assert(dbg.achIsItemUnlocked('back_inferno_wings') === false, 'cheat-only item still unlocked after cheat OFF');
    assert(dbg.achIsItemUnlocked('head_cat_ears') === true, 'legitimately unlocked item became locked after cheat OFF');
    const eq = dbg.achGetEquipped();
    assert(eq.back === 'back_none', 'cheat-only equipped item not reverted: ' + eq.back);
    assert(eq.head === 'head_cat_ears', 'legitimately unlocked equipped item altered: ' + eq.head);
    assert(dbg.achIsUnlocked('first_run') === true, 'legitimate achievement progress lost after cheat OFF');
    assert(ACH.data.career.runs === 0, 'career progress changed unexpectedly: ' + ACH.data.career.runs);
    const toast = document.querySelector('#ach-toast-stack .ach-toast');
    assert(toast, 'toast missing after cheat OFF');
    const toastText = toast.textContent.replace(/\\s+/g, ' ').trim();
    assert(toastText.includes('秘籍已关闭'), 'cheat OFF toast text wrong: ' + toastText);
    assert(!toast.classList.contains('mythic'), 'cheat OFF toast should not be mythic');
    const raw = localStorage.getItem('baoli_moto_ach_v1');
    const stored = raw ? JSON.parse(raw) : null;
    assert(stored && stored.cheatUnlockAll === false, 'cheatUnlockAll=false not persisted');
    assert(stored.equipped && stored.equipped.back === 'back_none', 'reverted back not persisted');
    assert(stored.equipped && stored.equipped.head === 'head_cat_ears', 'preserved head not persisted');
    assert(stored.unlocked && stored.unlocked.first_run, 'first_run unlock not persisted after cheat OFF');
    return { cheat: ACH.data.cheatUnlockAll, equipped: eq, toast: toastText, unlockedCount: Object.keys(ACH.data.unlocked).length };
  })()`);
  log('konami toggle off ok', { cheat: konamiOff.cheat, back: konamiOff.equipped.back, head: konamiOff.equipped.head, toast: konamiOff.toast });

  // Reload after toggle OFF: off state + legit gear + progress persist; then reset for next section.
  await mainPage.send('Page.reload');
  await waitFor(() => mainPage.eval(`!!(window.__game && window.__game.G && window.__game.G.state === 'title')`), 15000, 'boot after OFF reload');
  await mainPage.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  const konami3 = await mainPage.eval(`(() => {
    const dbg = window.__game, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    assert(ACH.data.cheatUnlockAll === false, 'cheatUnlockAll=false did not persist reload');
    assert(dbg.achIsItemUnlocked('back_inferno_wings') === false, 'cheat-only item unlocked after OFF reload');
    assert(dbg.achIsItemUnlocked('head_cat_ears') === true, 'legit item locked after OFF reload');
    const eq = dbg.achGetEquipped();
    assert(eq.back === 'back_none', 'equipped back not back_none after OFF reload: ' + eq.back);
    assert(eq.head === 'head_cat_ears', 'equipped cat ears lost after OFF reload: ' + eq.head);
    assert(dbg.achIsUnlocked('first_run') === true, 'first_run lost after OFF reload');
    assert(Object.keys(ACH.data.unlocked).length === 1, 'unlocked count not 1 after OFF reload');
    dbg.achReset();
    assert(ACH.data.cheatUnlockAll === false, 'achReset did not clear cheatUnlockAll');
    assert(dbg.achIsItemUnlocked('back_inferno_wings') === false, 'back_inferno_wings still unlocked after reset');
    assert(dbg.achGetEquipped().back === 'back_none', 'equipped back not reset');
    assert(dbg.achGetEquipped().head === 'head_none', 'equipped head not reset');
    assert(Object.keys(ACH.data.unlocked).length === 0, 'unlocked not empty after reset');
    return { cheat: ACH.data.cheatUnlockAll, equipped: dbg.achGetEquipped() };
  })()`);
  log('toggle off reload persistence ok', { cheat: konami3.cheat, back: konami3.equipped.back, head: konami3.equipped.head });

  // =========================================================================
  // 6. Results screen unlocks + quick equip + export/import/reset
  // =========================================================================
  const resRun = await mainPage.eval(`(() => {
    const dbg = window.__game, G = dbg.G, INPUT = dbg.INPUT, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    dbg.setDifficulty('hell');
    dbg.returnToTitle();
    if (dbg.mapInfo().id !== 'neon') {
      const card = document.querySelector('.map-card[data-map-id="neon"]');
      assert(card, 'neon card missing'); card.click();
    }
    assert(dbg.mapInfo().id === 'neon', 'neon not active');
    dbg.resetAch();
    dbg.clearAchToasts();
    dbg.setDifficulty('hell');
    dbg.start(0); dbg.skipCountdown();
    assert(G.state === 'race', 'race not started');
    for (const k of Object.keys(INPUT.keys)) INPUT.keys[k] = false;
    G.pickups = []; G.hazards = []; G.traffic = [];
    const p = G.player;
    const resetP = () => {
      p.z = 100; p.lat = 0; p.speed = 0; p.latVel = 0; p.alive = true; p.crashTimer = 0; p.invuln = 0;
      p.health = p.maxHealth; p.guard = p.guardMax; p.overdrive = 0; p.overdriveT = 0;
      p.combo = 0; p.comboTime = 0; p.maxCombo = 0; p.attackAnim = null; p.attackCooldown = 0;
      p.blocking = false; p.blockT = 0; p.parryLock = 0;
    };
    resetP();
    G.ais.forEach((a, i) => {
      a.alive = false; a.finished = false; a.atk = null; a.attackAnim = null; a.health = a.healthMax;
      a.z = 10 + i * 0.1; a.lat = 0; a.speed = 0; a.latVel = 0; a.stunT = 0; a.hitByHuman = null; a.hitByHumanT = -99;
    });
    // boss KO -> adds mythic card
    const boss = G.ais.find(a => a.boss);
    assert(boss, 'boss missing');
    boss.alive = true; boss.finished = false; boss.healthMax = 1000; boss.maxHealth = 1000; boss.health = 1;
    boss.stunT = 999; boss.blockChance = 0; boss.atk = null; boss.attackAnim = null;
    boss.lat = -0.85; boss.latVel = 0; boss.speed = 0; boss.z = p.z + 0.5; boss.hitByHuman = null; boss.hitByHumanT = -99;
    dbg.attack(-1); dbg.sim(0.2);
    assert(!boss.alive, 'boss KO failed');
    resetP();
    const s = G.stats;
    s.nearMisses = 10; s.maxCombo = 16; s.parries = 3; s.overdrives = 2; s.takedowns = 12;
    s.topSpeed = 70; s.crashes = 0; s.hits = 20; s.boostTime = 10; s.distance = 200;
    dbg.sim(0.25);
    resetP();
    G.traffic = []; G.hazards = []; G.pickups = [];
    G.ais.forEach(a => { a.alive = false; a.finished = false; a.z = 10; a.speed = 0; });
    s.crashes = 0; s.healthLeft = p.maxHealth;
    p.health = p.maxHealth; p.alive = true; p.crashTimer = 0; p.invuln = 99; p.speed = 55;
    p.z = dbg.mapInfo().length - 0.6;
    dbg.setTime(125);
    dbg.sim(0.12);
    assert(G.state === 'finish', 'finish not reached');
    assert(G.verdict && G.verdict.grade === 'SSS', 'verdict not SSS: ' + (G.verdict && G.verdict.grade));
    const ids = (G.newAchievements || []).map(d => d.id);
    for (const id of ['boss_neon', 'hell_boss_ko', 'first_run', 'hell_first_clear', 'hell_first_win', 'hell_no_crash', 'no_crash_win', 'grade_sss']) {
      assert(ids.includes(id), 'missing expected new achievement ' + id + ' in ' + JSON.stringify(ids));
    }
    dbg.results();
    assert(G.state === 'results', 'results state not reached');
    return { ids, grade: G.verdict.grade, unlockedCount: Object.keys(ACH.data.unlocked).length };
  })()`);
  log('results run ok', { unlockedCount: resRun.unlockedCount, grade: resRun.grade, newCount: resRun.ids.length });

  await waitFor(() => mainPage.eval(`document.getElementById('results').classList.contains('ready')`), 8000, 'results ready');
  await sleep(700);
  await mainPage.eval(`window.__game.clearAchToasts(); 'cleared'`);
  await sleep(120);
  const shot3 = await mainPage.screenshot('shot-results-unlocks.png');
  log('screenshot 3 saved', shot3);

  const resCheck = await mainPage.eval(`(() => {
    const dbg = window.__game, G = dbg.G;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    const box = document.getElementById('res-ach-box');
    assert(box && !box.classList.contains('hidden'), '#res-ach-box hidden');
    const items = [...document.querySelectorAll('#res-ach-list .res-ach-item')];
    assert(items.length >= 1, 'no unlock cards rendered');
    assert(items.length === (G.newAchievements || []).length, 'card count mismatch: ' + items.length + ' vs ' + (G.newAchievements || []).length);
    const names = items.map(it => it.querySelector('.res-ach-name').textContent.replace(/\\s+/g, ' ').trim());
    const rewards = items.map(it => it.querySelector('.res-ach-reward').textContent.replace(/\\s+/g, ' ').trim());
    assert(names.some(n => n.includes('初入夜城')), 'first_run card name missing: ' + JSON.stringify(names));
    assert(rewards.some(r => r.includes('解锁装扮')), 'cosmetic reward text missing: ' + JSON.stringify(rewards));
    assert(items.some(it => it.classList.contains('mythic')), 'no mythic unlock card');
    const firstItem = items[0];
    const btn = firstItem.querySelector('.res-ach-equip');
    assert(btn && !btn.disabled, '去装备 button missing or disabled');
    const slot = btn.dataset.slot, item = btn.dataset.item;
    assert(slot && item, '去装备 data attrs missing');
    btn.click();
    assert(G.state === 'title', '去装备 did not return to title: ' + G.state);
    assert(!document.getElementById('wardrobe-drawer').classList.contains('hidden'), 'wardrobe not opened after 去装备');
    assert(document.getElementById('title').classList.contains('wardrobe-open'), '#title.wardrobe-open missing after 去装备');
    assert(document.getElementById('wd-tab-btn-cos').classList.contains('active'), 'cos tab not active after 去装备');
    assert(!document.getElementById('wd-panel-cos').classList.contains('hidden'), 'cos panel hidden after 去装备');
    assert(document.getElementById('wd-panel-ach').classList.contains('hidden'), 'ach panel visible after 去装备');
    const focused = document.querySelector('.wd-item-card.focus');
    assert(focused && focused.dataset.item === item, 'focus item mismatch: expected ' + item + ' got ' + (focused && focused.dataset.item));
    const eq = dbg.achGetEquipped();
    assert(eq[slot] === item, 'item not equipped after 去装备: ' + slot + '=' + eq[slot]);
    const activeSlot = document.querySelector('.wd-slot-btn.active');
    return { cardCount: items.length, names, rewards, slot, item, activeSlot: activeSlot && activeSlot.dataset.slot, equipped: eq };
  })()`);
  log('results unlocks & quick equip ok', { cards: resCheck.cardCount, slot: resCheck.slot, item: resCheck.item });
  await mainPage.eval(`document.getElementById('btn-wardrobe-close').click(); 'closed'`);
  await waitFor(() => mainPage.eval(`document.getElementById('wardrobe-drawer').classList.contains('hidden')`), 2000, 'wardrobe closed after quick equip');

  const saveTest = await mainPage.eval(`(() => {
    const dbg = window.__game, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    const eqBack = dbg.equipCosmetic('back', 'back_wings');
    assert(eqBack === true, 'equip back_wings failed');
    const eqWpn = dbg.equipCosmetic('weapon', 'wpn_hell_greatsword');
    assert(eqWpn === true, 'equip hell greatsword failed');
    const eqBoost = dbg.equipCosmetic('fxBoost', 'boost_hellfire');
    assert(eqBoost === true, 'equip boost_hellfire failed');
    const exported = dbg.achExportJson();
    const parsed = JSON.parse(exported);
    assert(parsed.v === 1, 'export schema version ' + parsed.v);
    const originalUnlocked = parsed.unlocked;
    const originalCareer = parsed.career;
    const originalEquipped = parsed.equipped;
    assert(Object.keys(originalUnlocked).length >= 5, 'export unlocked too small: ' + Object.keys(originalUnlocked).length);
    assert(originalEquipped.back === 'back_wings' && originalEquipped.weapon === 'wpn_hell_greatsword' && originalEquipped.fxBoost === 'boost_hellfire', 'export equipped wrong');
    dbg.achReset();
    assert(Object.keys(ACH.data.unlocked).length === 0, 'reset left achievements');
    const eqEmpty = dbg.achGetEquipped();
    assert(eqEmpty.head === 'head_none' && eqEmpty.back === 'back_none' && eqEmpty.weapon === 'wpn_none', 'reset left equipment');
    assert(dbg.achIsUnlocked('first_run') === false, 'first_run still unlocked after reset');
    assert(dbg.achIsItemUnlocked('back_wings') === false, 'back_wings still unlocked after reset');
    const imp = dbg.achImportJson(exported);
    assert(imp && imp.ok === true, 'import failed: ' + JSON.stringify(imp));
    const now = JSON.parse(dbg.achExportJson());
    assert(Object.keys(now.unlocked).length === Object.keys(originalUnlocked).length, 'restored unlocked count mismatch');
    for (const id of Object.keys(originalUnlocked)) {
      assert(now.unlocked[id], 'missing restored achievement ' + id);
      assert(now.unlocked[id].diff === originalUnlocked[id].diff && now.unlocked[id].at === originalUnlocked[id].at, 'achievement meta mismatch ' + id);
    }
    const eqNow = dbg.achGetEquipped();
    for (const slot of dbg.COSMETIC_SLOTS.map(s => s.id)) {
      const want = originalEquipped[slot] === undefined ? null : originalEquipped[slot];
      assert(eqNow[slot] === want, 'equipped restore mismatch slot ' + slot + ': ' + eqNow[slot] + ' vs ' + want);
    }
    for (const k of ['runs', 'wins', 'takedowns', 'hits', 'parries', 'nearMisses', 'overdrives', 'boostTime', 'distance', 'hellRuns', 'hellWins', 'hellBosses']) {
      assert(now.career[k] === originalCareer[k], 'career restore mismatch ' + k + ': ' + now.career[k] + ' vs ' + originalCareer[k]);
    }
    for (const k of ['mapsCleared', 'bikesCleared', 'bossesDefeated', 'hellMapsCleared']) {
      const a = originalCareer[k] || {}, b = now.career[k] || {};
      assert(Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(x => b[x] === true), 'career flag map mismatch ' + k);
    }
    // invalid JSON rejection + state unchanged
    const snapshot = dbg.achExportJson();
    const bad1 = dbg.achImportJson('{broken json');
    const bad2 = dbg.achImportJson('[]');
    const bad3 = dbg.achImportJson('{"v":99,"unlocked":{},"career":{}}');
    const bad4 = dbg.achImportJson('');
    assert(bad1 && bad1.ok === false, 'invalid JSON should return ok:false');
    assert(bad2 && bad2.ok === false, 'array root should return ok:false');
    assert(bad3 && bad3.ok === false, 'bad version should return ok:false');
    assert(bad4 && bad4.ok === false, 'empty input should return ok:false');
    assert(dbg.achExportJson() === snapshot, 'state changed after rejected imports');
    return { exportedBytes: exported.length, unlockedCount: Object.keys(originalUnlocked).length, equipped: eqNow, badErrors: [bad1.error, bad2.error, bad3.error, bad4.error] };
  })()`);
  log('save export/import/reset ok', saveTest);

  const mainErrors = mainPage.errors();
  log('main page errors', mainErrors);
  assert(mainErrors.length === 0, 'main page console errors / exceptions:\n' + mainErrors.join('\n'));

  // Clean up main chrome before LAN tests
  try { mainPage.ws.close(); } catch {}
  mainPage = null;
  await sleep(200);
  try { procs[0].kill(); } catch {}
  await sleep(200);

  // =========================================================================
  // 7. LAN multiplayer cosmetic & difficulty sync + guest achievement unlock
  // =========================================================================
  log('launching LAN chromes', lanHostPort, lanGuestPort);
  launchChrome(lanHostPort, '800,600');
  launchChrome(lanGuestPort, '800,600');
  host = await connectPage(lanHostPort, 'lan-host');
  guest = await connectPage(lanGuestPort, 'lan-guest');

  const hostSetup = await host.eval(`(() => {
    const dbg = window.__game, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    dbg.setDifficulty('standard');
    dbg.resetAch();
    dbg.clearAchToasts();
    const u = dbg.unlockAch('first_run', { diff: 'hell', silent: true });
    assert(u === true, 'host unlock failed');
    const e = dbg.equipCosmetic('head', 'head_cat_ears');
    assert(e === true, 'host equip failed');
    const diff = dbg.setDifficulty('hell');
    assert(diff === 'hell' && dbg.getDifficulty() === 'hell', 'host difficulty not hell');
    return { equipped: dbg.achGetEquipped(), difficulty: dbg.getDifficulty(), unlocked: Object.keys(ACH.data.unlocked) };
  })()`);
  const guestSetup = await guest.eval(`(() => {
    const dbg = window.__game, ACH = dbg.ACH;
    const assert = (ok, m) => { if (!ok) throw new Error('ASSERT: ' + m); };
    dbg.setDifficulty('standard');
    dbg.resetAch();
    dbg.clearAchToasts();
    const u = dbg.unlockAch('near_miss_10_run', { diff: 'standard', silent: true });
    assert(u === true, 'guest unlock failed');
    const e = dbg.equipCosmetic('head', 'head_visor_shades');
    assert(e === true, 'guest equip failed');
    assert(dbg.getDifficulty() === 'standard', 'guest initial difficulty not standard');
    return { equipped: dbg.achGetEquipped(), difficulty: dbg.getDifficulty(), unlocked: Object.keys(ACH.data.unlocked) };
  })()`);
  log('lan setup', { hostHead: hostSetup.equipped.head, hostDiff: hostSetup.difficulty, guestHead: guestSetup.equipped.head, guestDiff: guestSetup.difficulty });

  await host.eval(`(() => { const el = document.getElementById('lan-host-name'); el.value = '测试房主'; el.dispatchEvent(new Event('input')); return el.value; })()`);
  await guest.eval(`(() => { const el = document.getElementById('lan-name'); el.value = '测试宾客'; el.dispatchEvent(new Event('input')); return el.value; })()`);
  await host.eval(`document.getElementById('btn-lan').click()`);
  await host.eval(`document.getElementById('btn-lan-host').click()`);
  const offerInfo = await waitFor(() => host.eval(`(() => {
    const slots = [...document.querySelectorAll('#lan-invites .lan-slot')];
    for (const s of slots) {
      const ro = s.querySelector('textarea[readonly]');
      const ans = s.querySelector('textarea[id^="lan-ans-"]');
      const btn = [...s.querySelectorAll('button')].find(b => b.textContent.includes('接受答复'));
      if (ro && /^RRZ?1\\./.test(ro.value) && ans && btn) return { offer: ro.value, ansId: ans.id };
    }
    return null;
  })()`), 30000, 'offer code');
  log('lan offer generated', { len: offerInfo.offer.length, ansId: offerInfo.ansId });
  await guest.eval(`document.getElementById('btn-lan').click(); document.getElementById('btn-lan-guest').click();`);
  await guest.eval(`(() => {
    document.getElementById('lan-name').value = '测试宾客';
    document.getElementById('lan-bike').value = '1';
    document.getElementById('lan-invite').value = ${JSON.stringify(offerInfo.offer)};
    document.getElementById('btn-lan-join').click();
    return true;
  })()`);
  const answer = await waitFor(() => guest.eval(`(() => {
    const box = document.getElementById('lan-guest-answer');
    const t = document.getElementById('lan-answer');
    return box && !box.classList.contains('hidden') && t.value ? t.value : '';
  })()`), 15000, 'answer code');
  log('lan answer generated', { len: answer.length });
  await host.eval(`(() => {
    const ta = document.getElementById(${JSON.stringify(offerInfo.ansId)});
    ta.value = ${JSON.stringify(answer)};
    [...ta.closest('.lan-slot').querySelectorAll('button')].find(b => b.textContent.includes('接受答复')).click();
    return true;
  })()`);
  await waitFor(() => guest.eval(`(() => { const el = document.getElementById('lan-guest-lobby'); return el && !el.classList.contains('hidden'); })()`), 12000, 'guest lobby');
  await waitFor(() => host.eval(`window.__game.G.humans.length === 2`), 8000, 'host humans=2');

  const preStartSync = {
    host: await host.eval(`(() => { const G = window.__game.G; return G.humans.map(h => ({ seat: h.seat, name: h.name, head: h.cosmetics && h.cosmetics.head })); })()`),
    guest: await guest.eval(`(() => { const G = window.__game.G; return G.humans.map(h => ({ seat: h.seat, name: h.name, head: h.cosmetics && h.cosmetics.head })); })()`),
  };
  log('lan pre-start cosmetics', preStartSync);
  assert(preStartSync.host.length === 2 && preStartSync.host.find(h => h.seat === 1).head === 'head_visor_shades', 'host does not see guest cosmetic in lobby');
  assert(preStartSync.guest.find(h => h.seat === 0).head === 'head_cat_ears', 'guest does not see host cosmetic in lobby');

  await host.eval(`document.getElementById('btn-lan-start').click()`);
  await waitFor(() => host.eval(`window.__game.G.state === 'countdown'`), 6000, 'host countdown');
  await waitFor(() => guest.eval(`window.__game.G.state === 'countdown'`), 8000, 'guest countdown');

  const raceSync = {
    host: await host.eval(`(() => { const dbg = window.__game, G = dbg.G; return { difficulty: dbg.getDifficulty(), humans: G.humans.map(h => ({ seat: h.seat, name: h.name, head: h.cosmetics && h.cosmetics.head, back: h.cosmetics && h.cosmetics.back })) }; })()`),
    guest: await guest.eval(`(() => { const dbg = window.__game, G = dbg.G; return { difficulty: dbg.getDifficulty(), gDiff: G.difficulty, humans: G.humans.map(h => ({ seat: h.seat, name: h.name, head: h.cosmetics && h.cosmetics.head, back: h.cosmetics && h.cosmetics.back })), own: G.player.cosmetics && G.player.cosmetics.head }; })()`),
  };
  log('lan race sync', raceSync);
  assert(raceSync.host.difficulty === 'hell', 'host difficulty not hell after start');
  assert(raceSync.host.humans.find(h => h.seat === 1).head === 'head_visor_shades', 'host does not see guest synced cosmetic');
  assert(raceSync.guest.difficulty === 'hell' && raceSync.guest.gDiff === 'hell', 'guest did not receive host difficulty hell: ' + JSON.stringify(raceSync.guest));
  assert(raceSync.guest.humans.find(h => h.seat === 0).head === 'head_cat_ears', 'guest does not see host synced cosmetic');
  assert(raceSync.guest.own === 'head_visor_shades', 'guest own cosmetic not maintained: ' + raceSync.guest.own);

  await host.eval(`window.__game.skipCountdown(); 'skip'`);
  await guest.eval(`window.__game.skipCountdown(); 'skip'`);
  await waitFor(() => host.eval(`window.__game.G.state === 'race'`), 7000, 'host race');
  await waitFor(() => guest.eval(`window.__game.G.state === 'race'`), 7000, 'guest race');

  // Advance guest stats on host -> guest local ACH evaluates & persists realtime unlocks
  await host.eval(`(() => {
    const G = window.__game.G;
    const gh = G.humans.find(h => h.seat === 1);
    gh.stats.nearMisses = 10;
    gh.stats.maxCombo = 16;
    return { near: gh.stats.nearMisses, combo: gh.stats.maxCombo };
  })()`);
  await waitFor(() => guest.eval(`!!(window.__game.ACH.data.unlocked.near_miss_10_run && window.__game.ACH.data.unlocked.combo_15)`), 6000, 'guest realtime achievements');

  // Force both humans over the finish line -> guest finish evaluation
  await host.eval(`(() => {
    const dbg = window.__game, G = dbg.G, len = dbg.mapInfo().length;
    G.hazards = []; G.traffic = []; G.pickups = [];
    for (const h of G.humans) {
      h.z = len - 4; h.speed = 50; h.invuln = 99; h.alive = true; h.crashTimer = 0; h.finished = false;
      h.health = h.maxHealth; h.stats.crashes = 0;
    }
    return G.humans.length;
  })()`);
  await waitFor(() => host.eval(`window.__game.G.state === 'finish'`), 10000, 'host finish');
  await waitFor(() => guest.eval(`window.__game.G.state === 'finish'`), 10000, 'guest finish');
  await waitFor(() => guest.eval(`!!(window.__game.ACH.data.unlocked.first_run && window.__game.ACH.data.unlocked.hell_first_clear)`), 6000, 'guest finish unlocks');
  await waitFor(() => guest.eval(`window.__game.G.state === 'results'`), 9000, 'guest results');

  const guestAch = await guest.eval(`(() => {
    const dbg = window.__game, G = dbg.G, ACH = dbg.ACH;
    const raw = localStorage.getItem('baoli_moto_ach_v1');
    const stored = raw ? JSON.parse(raw) : null;
    const local = { unlocked: Object.keys(ACH.data.unlocked).sort(), career: { runs: ACH.data.career.runs, hellRuns: ACH.data.career.hellRuns, hellWins: ACH.data.career.hellWins, mapsCleared: ACH.data.career.mapsCleared, hellMapsCleared: ACH.data.career.hellMapsCleared }, difficulty: dbg.getDifficulty(), state: G.state, resultsVisible: !document.getElementById('results').classList.contains('hidden') };
    return { local, stored, firstRun: ACH.data.unlocked.first_run || null, hellFirstClear: ACH.data.unlocked.hell_first_clear || null, near: ACH.data.unlocked.near_miss_10_run || null };
  })()`);
  log('guest achievements', { local: guestAch.local, firstRun: guestAch.firstRun, hellFirstClear: guestAch.hellFirstClear });
  assert(guestAch.local.difficulty === 'hell', 'guest difficulty changed');
  assert(guestAch.local.state === 'results' && guestAch.local.resultsVisible, 'guest results not visible');
  assert(guestAch.local.unlocked.includes('first_run'), 'guest first_run missing');
  assert(guestAch.local.unlocked.includes('near_miss_10_run'), 'guest near_miss_10_run missing');
  assert(guestAch.local.unlocked.includes('hell_first_clear'), 'guest hell_first_clear missing');
  assert(guestAch.hellFirstClear && guestAch.hellFirstClear.diff === 'hell', 'guest hell_first_clear diff not hell');
  assert(guestAch.local.career.runs >= 1 && guestAch.local.career.hellRuns >= 1, 'guest career not updated: ' + JSON.stringify(guestAch.local.career));
  assert(guestAch.local.career.mapsCleared.neon === true && guestAch.local.career.hellMapsCleared.neon === true, 'guest map clear flags missing');
  assert(guestAch.stored && guestAch.stored.unlocked && guestAch.stored.unlocked.first_run && guestAch.stored.unlocked.hell_first_clear, 'guest achievements not persisted to localStorage');
  assert(guestAch.stored.career.hellRuns >= 1, 'guest persisted hellRuns missing');

  const hostErrors = host.errors(), guestErrors = guest.errors();
  log('host errors', hostErrors);
  log('guest errors', guestErrors);
  assert(hostErrors.length === 0, 'LAN host errors:\n' + hostErrors.join('\n'));
  assert(guestErrors.length === 0, 'LAN guest errors:\n' + guestErrors.join('\n'));

  console.log('ACHIEVEMENTS TEST OK');
  console.log(JSON.stringify({ screenshots: { shot1, shot2, shot3 } }));
} catch (e) {
  console.error('ACHIEVEMENTS TEST FAILED', e);
  try { if (mainPage) console.error('main errors', mainPage.errors()); } catch {}
  try { if (host) console.error('host errors', host.errors()); } catch {}
  try { if (guest) console.error('guest errors', guest.errors()); } catch {}
  process.exitCode = 1;
} finally {
  for (const ws of wsList) { try { ws.close(); } catch {} }
  for (const proc of procs) { try { proc.kill(); } catch {} }
  await sleep(350);
  for (const dir of userDirs) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
}
