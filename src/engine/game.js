// ==================== game.js ====================
// ============================================================================
// game.js — arcade road-rash gameplay: player physics, AI tiers, combat,
// traffic, pickups, sectors, scoring, verdict and run flow.
// ============================================================================
const TIER_DEFS = [
  { label: '喽啰', color: '#a8b4c8', rgb: [0.58, 0.64, 0.75] },
  { label: '打手', color: '#42e08a', rgb: [0.2, 0.9, 0.5] },
  { label: '暴徒', color: '#27c8ff', rgb: [0.1, 0.75, 1.0] },
  { label: '精英', color: '#b06bff', rgb: [0.66, 0.38, 1.0] },
  { label: '首领', color: '#ffb02e', rgb: [1.0, 0.48, 0.1] },
];

// 12 rivals sorted by grid position (back → front). Player starts at z=18, lat=1.8.
const NEON_AI_ROSTER = [
  {
    name: '阿豹', title: '机车学徒', tier: 0, style: 'kick', weapon: null, speedMax: 44.0, healthMax: 56,
    aggr: 0.36, dmg: 0.78, block: 0.02, preferSide: -1, startZ: 23, startLat: -1.8,
    pal: { primary: [0.10, 0.22, 0.10], accent: [0.52, 1.0, 0.34], visor: [0.62, 1.0, 0.42], suit: [0.035, 0.045, 0.035], scarf2: [0.92, 0.9, 0.2] },
  },
  {
    name: '小刀', title: '夜市扒手', tier: 0, style: 'combo', weapon: null, speedMax: 45.0, healthMax: 48,
    aggr: 0.44, dmg: 0.70, block: 0.04, preferSide: 1, startZ: 25.5, startLat: 5.4,
    pal: { primary: [0.22, 0.08, 0.32], accent: [1.0, 0.28, 0.68], visor: [1.0, 0.45, 0.8], suit: [0.04, 0.03, 0.05], scarf2: [0.35, 0.85, 1.0] },
  },
  {
    name: '阿飞', title: '巷口飞仔', tier: 0, style: 'punch', weapon: null, speedMax: 43.0, healthMax: 58,
    aggr: 0.35, dmg: 0.80, block: 0.03, preferSide: -1, startZ: 28, startLat: -5.4,
    pal: { primary: [0.32, 0.15, 0.04], accent: [1.0, 0.55, 0.14], visor: [1.0, 0.65, 0.3], suit: [0.05, 0.035, 0.03], scarf2: [0.3, 0.8, 0.9] },
  },
  {
    name: '老K', title: '高架恶霸', tier: 1, style: 'pipe', weapon: 'pipe', speedMax: 46.0, healthMax: 90,
    aggr: 0.56, dmg: 0.98, block: 0.16, preferSide: 1, startZ: 33, startLat: 1.8,
    pal: { primary: [0.08, 0.16, 0.32], accent: [0.3, 0.85, 1.0], visor: [0.45, 0.9, 1.0], suit: [0.03, 0.04, 0.055], scarf2: [1.0, 0.45, 0.15] },
  },
  {
    name: '毒蜂', title: '改装车手', tier: 1, style: 'combo', weapon: null, speedMax: 47.0, healthMax: 74,
    aggr: 0.63, dmg: 0.92, block: 0.15, preferSide: -1, startZ: 35.5, startLat: -5.4,
    pal: { primary: [0.30, 0.26, 0.03], accent: [1.0, 0.86, 0.16], visor: [1.0, 0.9, 0.3], suit: [0.045, 0.04, 0.025], scarf2: [1.0, 0.25, 0.45] },
  },
  {
    name: '铁牙', title: '赤龙打手', tier: 1, style: 'brawler', weapon: null, speedMax: 46.0, healthMax: 88,
    aggr: 0.58, dmg: 1.0, block: 0.12, preferSide: 1, startZ: 38, startLat: 5.4,
    pal: { primary: [0.26, 0.10, 0.06], accent: [1.0, 0.36, 0.18], visor: [1.0, 0.5, 0.25], suit: [0.045, 0.03, 0.03], scarf2: [0.9, 0.8, 0.3] },
  },
  {
    name: '爆裂', title: '氮气疯狗', tier: 2, style: 'lunge', weapon: null, speedMax: 48.0, healthMax: 104,
    aggr: 0.72, dmg: 1.05, block: 0.10, preferSide: -1, startZ: 41.5, startLat: -1.8,
    pal: { primary: [0.03, 0.22, 0.24], accent: [0.15, 1.0, 0.9], visor: [0.4, 1.0, 0.95], suit: [0.025, 0.04, 0.045], scarf2: [1.0, 0.2, 0.5] },
  },
  {
    name: '鬼面', title: '连环踢手', tier: 2, style: 'kickCombo', weapon: null, speedMax: 48.5, healthMax: 102,
    aggr: 0.75, dmg: 1.06, block: 0.16, preferSide: 1, startZ: 44.5, startLat: 1.8,
    pal: { primary: [0.30, 0.18, 0.03], accent: [1.0, 0.62, 0.12], visor: [1.0, 0.4, 0.2], suit: [0.04, 0.035, 0.03], scarf2: [0.3, 0.8, 1.0] },
  },
  {
    name: '钢牙', title: '义体暴徒', tier: 2, style: 'ram', weapon: null, speedMax: 47.0, healthMax: 114,
    aggr: 0.70, dmg: 1.12, block: 0.18, preferSide: -1, startZ: 47.5, startLat: -5.4,
    pal: { primary: [0.07, 0.12, 0.30], accent: [0.35, 0.72, 1.0], visor: [0.5, 0.85, 1.0], suit: [0.03, 0.035, 0.05], scarf2: [0.85, 0.3, 1.0] },
  },
  {
    name: '阎罗', title: '高架判官', tier: 3, style: 'slam', weapon: 'pipe', speedMax: 50.0, healthMax: 144,
    aggr: 0.85, dmg: 1.25, block: 0.30, preferSide: 1, startZ: 51, startLat: 5.4,
    pal: { primary: [0.18, 0.05, 0.09], accent: [1.0, 0.3, 0.28], visor: [1.0, 0.35, 0.3], suit: [0.035, 0.025, 0.035], scarf2: [1.0, 0.68, 0.2], spikes: true },
  },
  {
    name: '夜莺', title: '霓虹杀手', tier: 3, style: 'chain', weapon: 'chain', speedMax: 50.5, healthMax: 128,
    aggr: 0.84, dmg: 1.16, block: 0.33, preferSide: -1, startZ: 54, startLat: -1.8,
    pal: { primary: [0.16, 0.05, 0.30], accent: [0.68, 0.35, 1.0], visor: [0.85, 0.45, 1.0], suit: [0.03, 0.025, 0.05], scarf2: [0.2, 0.85, 1.0], spikes: true },
  },
  {
    name: '赤龙太子', title: '赤龙会少主', tier: 4, style: 'boss', weapon: 'blade', speedMax: 51.5, healthMax: 186,
    aggr: 0.96, dmg: 1.28, block: 0.38, preferSide: 1, startZ: 58, startLat: 1.8, boss: true,
    pal: { primary: [0.34, 0.022, 0.028], accent: [1.0, 0.58, 0.12], visor: [1.0, 0.28, 0.08], suit: [0.04, 0.022, 0.025], scarf2: [1.0, 0.8, 0.25], spikes: true, boss: true },
  },
];
let AI_ROSTER = NEON_AI_ROSTER;

// Attack definitions. hits[] times are relative to windup completion.
const NEON_ATTACK_DEFS = {
  jab: { kind: 'punch', windup: 0.34, dur: 0.66, range: 2.6, cooldown: 1.05, label: '刺拳', hits: [{ dmg: 6, kb: 2.0 }] },
  haymaker: { kind: 'punch', windup: 0.62, dur: 1.05, range: 2.75, cooldown: 2.0, label: '重拳', hits: [{ dmg: 13, kb: 7.0 }] },
  combo: { kind: 'punch', windup: 0.38, dur: 1.0, range: 2.65, cooldown: 1.9, label: '连环拳', hits: [{ dmg: 6, kb: 2.0 }, { dmg: 7, kb: 3.5 }], hitGap: 0.27, color: [0.3, 0.85, 1.0] },
  shove: { kind: 'ram', windup: 0.30, dur: 0.68, range: 2.35, cooldown: 1.6, label: '肩撞', hits: [{ dmg: 6, kb: 2.5 }], push: 9.0, color: [1.0, 0.7, 0.25] },
  kick: { kind: 'kick', windup: 0.50, dur: 0.95, range: 2.9, cooldown: 2.0, label: '鞭腿', hits: [{ dmg: 11, kb: 7.5 }], color: [1.0, 0.5, 0.2] },
  kickCombo: { kind: 'kick', windup: 0.46, dur: 1.08, range: 2.95, cooldown: 2.1, label: '连环踢', hits: [{ dmg: 8, kb: 5.0 }, { dmg: 10, kb: 8.5 }], hitGap: 0.30, color: [1.0, 0.65, 0.2] },
  pipe: { kind: 'weapon', windup: 0.66, dur: 1.25, range: 3.65, cooldown: 2.7, label: '铁管横扫', hits: [{ dmg: 15, kb: 8.0 }], weaponArc: true, color: [0.75, 0.85, 1.0] },
  chain: { kind: 'weapon', windup: 0.58, dur: 1.15, range: 4.0, cooldown: 2.5, label: '电弧链刃', hits: [{ dmg: 17, kb: 8.0 }], weaponArc: true, color: [0.2, 0.9, 1.0] },
  slam: { kind: 'slam', windup: 0.82, dur: 1.45, range: 3.3, cooldown: 3.4, label: '碎颅重击', hits: [{ dmg: 21, kb: 11.0 }], weaponArc: true, color: [1.0, 0.35, 0.2] },
  ramCharge: { kind: 'ram', windup: 0.42, dur: 0.9, range: 3.2, cooldown: 2.8, label: '氮气冲撞', hits: [{ dmg: 12, kb: 5.0 }], push: 12.0, lunge: true, color: [0.2, 0.95, 1.0] },
  bossSweep: { kind: 'boss', windup: 0.70, dur: 1.25, range: 4.5, cooldown: 3.0, label: '赤焰斩', hits: [{ dmg: 22, kb: 11.0 }], weaponArc: true, color: [1.0, 0.35, 0.08] },
  bossRush: { kind: 'boss', windup: 0.55, dur: 1.1, range: 4.3, cooldown: 2.6, label: '炎龙突进', hits: [{ dmg: 18, kb: 9.0 }], lunge: true, weaponArc: true, color: [1.0, 0.3, 0.08] },
  bossFury: { kind: 'boss', windup: 0.92, dur: 1.6, range: 4.9, cooldown: 4.2, label: '赤龙灭世', hits: [{ dmg: 28, kb: 13.0 }], weaponArc: true, color: [1.0, 0.18, 0.05], hyper: true },
};
const NEON_STYLE_POOLS = {
  kick: ['kick', 'shove', 'kick', 'jab'],
  combo: ['combo', 'jab', 'shove', 'combo'],
  punch: ['jab', 'haymaker', 'jab', 'shove'],
  brawler: ['haymaker', 'shove', 'jab', 'haymaker'],
  pipe: ['pipe', 'shove', 'jab', 'pipe'],
  kickCombo: ['kickCombo', 'kick', 'shove', 'jab'],
  lunge: ['ramCharge', 'combo', 'kick', 'jab'],
  ram: ['ramCharge', 'shove', 'haymaker', 'kick'],
  chain: ['chain', 'kick', 'combo', 'shove', 'chain'],
  slam: ['slam', 'pipe', 'haymaker', 'shove'],
  boss: ['bossSweep', 'bossFury', 'bossRush', 'shove', 'bossSweep', 'kick'],
};
let STYLE_POOLS = NEON_STYLE_POOLS;
let ATTACK_DEFS = NEON_ATTACK_DEFS;
const NEON_SECTORS = [1280, 2680, 4080, 5080];
let SECTORS = NEON_SECTORS;
const NEON_GRADES = [
  { g: 'D', min: 0, title: '马路菜鸟', sub: '赤龙会的打手们甚至没记住你的脸。回去把拳头练硬，再来砸场子。' },
  { g: 'C', min: 46, title: '亡命学徒', sub: '至少你活着冲过了赤龙门。下一局，别只顾着挨打。' },
  { g: 'B', min: 86, title: '街头狂徒', sub: '拳头够硬，压弯够野。夜之城的暗巷里，开始有人议论你的名字。' },
  { g: 'A', min: 128, title: '极速恶煞', sub: '整条高架都回荡着你的排气声，对手开始绕着你走。' },
  { g: 'S', min: 170, title: '霓虹死神', sub: '从霓虹街市到赤龙终局，每一块招牌都记住了你的尾灯。' },
  { g: 'SS', min: 206, title: '赤龙克星', sub: '太子陨落，旧规矩被你亲手撕碎。整座夜之城都在传你的悬赏。' },
  { g: 'SSS', min: 240, title: '夜之城传说', sub: '传说不会退役，只会一次次回到起点。今晚，整座城都是你的赛道。' },
];
let GRADES = NEON_GRADES;
const CAT_THRESH = [[0, 'D'], [28, 'C'], [44, 'B'], [60, 'A'], [74, 'S'], [86, 'SS'], [94, 'SSS']];
function catLetter(v) { let l = 'D'; for (const [m, g] of CAT_THRESH) if (v >= m) l = g; return l; }

const INPUT = { keys: {} };
// Manual nitro boost hysteresis: starting a burst needs 15% of nitroMax,
// while an active burst continues until nitro drains to 0.5.
const BOOST_START_FRAC = 0.15;
const BOOST_STOP_NITRO = 0.5;
const moveToward = (cur, target, maxDelta) => cur < target ? Math.min(cur + maxDelta, target) : Math.max(cur - maxDelta, target);
const GAME_PICKUP_COLORS = {
  health: [0.3, 1.0, 0.62], nitro: [0.25, 0.8, 1.0], shield: [0.25, 0.9, 1.0],
  weapon: [1.0, 0.3, 0.85], ram: [1.0, 0.55, 0.15], emp: [0.65, 0.4, 1.0],
  lightning: [0.76, 0.22, 1.0],
};
// 3-tier difficulty presets. normal reproduces the exact round-2 balance;
// hard is high-intensity but mathematically catchable (far-ahead tether);
// nightmare restores the exact original v1 tuning (raw uncapped stacking).
const DIFFICULTY_PRESETS = {
  normal: {
    id: 'normal', name: '标准狂飙', en: 'STANDARD', short: '标准', desc: '均衡对抗 · 推荐体验',
    tierPace: [0.97, 1.00, 1.02, 1.05, 1.07],
    aheadFloor: [0.80, 0.82, 0.84, 0.85, 0.84],
    aheadSlope: 135,
    farAheadFloor: null,
    behindCap: [1.04, 1.06, 1.11, 1.16, 1.20],
    behindSlope: 170,
    nitroTier: {
      2: { dur: 1.8, bonus: 7.5, cd: 14.0 },
      3: { dur: 2.2, bonus: 9.5, cd: 11.5 },
      4: { dur: 2.6, bonus: 11.0, cd: 9.5 },
    },
    nitroRbCap: 1.08,
    extraCap: { summon: 14.5, high: 13.0, low: 10.0 },
    speedCap: 69,
    summon: { bonus: 12.5, nitroT: 3.2, reinforceT: 4.2, spawnAdd: 5, spawnMin: 50 },
    overdriveExtraAttacker: false,
    boostStickyAdj: 4.5,
    normalStickyAdj: 9.0,
    respawnBonus: 0,
    scoreMult: 1.0,
  },
  hard: {
    id: 'hard', name: '地狱暴走', en: 'INFERNO', short: '地狱', desc: '高烈度追逐 · 得分 +25%',
    tierPace: [1.00, 1.03, 1.06, 1.09, 1.11],
    aheadFloor: [0.84, 0.86, 0.88, 0.89, 0.88],
    aheadSlope: 145,
    farAheadFloor: { start: 110, full: 120, adj: -0.03 },
    behindCap: [1.10, 1.14, 1.22, 1.30, 1.35],
    behindSlope: 135,
    nitroTier: {
      2: { dur: 2.1, bonus: 9.5, cd: 11.5 },
      3: { dur: 2.5, bonus: 12.0, cd: 9.0 },
      4: { dur: 3.0, bonus: 14.0, cd: 7.2 },
    },
    nitroRbCap: 1.14,
    extraCap: { summon: 18.0, high: 16.5, low: 12.5 },
    speedCap: 75,
    summon: { bonus: 16.0, nitroT: 3.8, reinforceT: 5.0, spawnAdd: 7, spawnMin: 53 },
    overdriveExtraAttacker: true,
    boostStickyAdj: 7.5,
    normalStickyAdj: 9.0,
    respawnBonus: 1,
    scoreMult: 1.25,
  },
  nightmare: {
    id: 'nightmare', name: '噩梦暴走', en: 'NIGHTMARE', short: '噩梦', desc: '原版极限 · 得分 +50%',
    tierPace: [1.00, 1.04, 1.08, 1.12, 1.15],
    aheadFloor: [0.84, 0.86, 0.91, 0.95, 0.97],
    aheadSlope: 180,
    farAheadFloor: null,
    behindCap: [1.14, 1.18, 1.28, 1.38, 1.44],
    behindSlope: 110,
    nitroTier: {
      2: { dur: 2.2, bonus: 11.0, cd: 10.0 },
      3: { dur: 2.8, bonus: 14.0, cd: 7.5 },
      4: { dur: 3.4, bonus: 16.5, cd: 6.0 },
    },
    nitroRbCap: null,
    extraCap: null,
    speedCap: 82,
    summon: { bonus: 20.0, nitroT: 4.2, reinforceT: 5.5, spawnAdd: 9, spawnMin: 55 },
    overdriveExtraAttacker: true,
    boostStickyAdj: 9.0,
    normalStickyAdj: 9.0,
    respawnBonus: 0,
    unlimitedRespawns: true,
    scoreMult: 1.50,
    bonusLabel: '噩梦加成',
    bonusEn: 'NIGHTMARE +50%',
    bonusColor: '#d946ef',
    badgeText: '噩梦暴走 ×1.5',
  },
};
const DIFF_STORAGE_KEY = 'baoli_moto_diff_v1';
// Legacy 2-tier aliases ('standard' / 'hell') stay accepted for the achievement
// subsystem and older links; canonical gameplay presets are normal/hard/nightmare.
function isKnownDifficulty(id) {
  return id === 'standard' || id === 'hell' || !!DIFFICULTY_PRESETS[id];
}
function resolveDifficultyId(id) {
  if (id === 'standard') return 'normal';
  if (id === 'hell') return 'hard';
  return DIFFICULTY_PRESETS[id] ? id : 'normal';
}
function loadDifficultySelection() {
  try {
    const raw = localStorage.getItem(DIFF_STORAGE_KEY);
    return isKnownDifficulty(raw) ? raw : 'normal';
  } catch (e) { /* storage unavailable */ }
  return 'normal';
}
function saveDifficultySelection(id) {
  try { localStorage.setItem(DIFF_STORAGE_KEY, isKnownDifficulty(id) ? id : 'normal'); } catch (e) { /* storage unavailable */ }
}
function getDifficultyId() {
  return (typeof G !== 'undefined' && G && isKnownDifficulty(G.difficulty)) ? G.difficulty : 'normal';
}
function getDifficultyPreset(id) {
  const key = resolveDifficultyId(id || getDifficultyId());
  return DIFFICULTY_PRESETS[key] || DIFFICULTY_PRESETS.normal;
}
function getPendingDifficultyId() {
  if (typeof MP !== 'undefined' && MP && MP.active && G.state === 'results') return MP.nextDifficulty || G.difficulty;
  return G.difficulty;
}
function bestRecordKey(mapId, diffId) {
  const key = typeof mapBestKey === 'function' ? mapBestKey(mapId || activeMapId) : 'baoli_moto_best_v1';
  const d = resolveDifficultyId(diffId || getDifficultyId());
  return d === 'normal' ? key : (key + ':' + d);
}
function setDifficulty(id, opts) {
  opts = opts || {};
  if (!isKnownDifficulty(id)) return false;
  if (typeof MP !== 'undefined' && MP && MP.active && MP.role === 'guest') return false;
  const isHost = typeof MP !== 'undefined' && MP && MP.active && MP.role === 'host';
  if (isHost) {
    if (G.state === 'title') {
      G.difficulty = id;
      saveDifficultySelection(id);
      G.best = loadBestRecord();
      if (typeof mpHostBroadcast === 'function') mpHostBroadcast({ t: 'diff', difficulty: id, next: false });
      if (typeof mpHostBroadcastRoster === 'function') mpHostBroadcastRoster();
      if (typeof uiRefreshBest === 'function') uiRefreshBest();
      if (typeof uiSyncDifficulty === 'function') uiSyncDifficulty();
      return true;
    }
    if (G.state === 'results') {
      const ready = opts.force || (typeof uiResultsReady === 'function' && uiResultsReady());
      if (!ready) return false;
      MP.nextDifficulty = id;
      saveDifficultySelection(id);
      if (typeof mpHostBroadcast === 'function') mpHostBroadcast({ t: 'diff', difficulty: id, next: true });
      if (typeof uiSyncDifficulty === 'function') uiSyncDifficulty();
      return true;
    }
    return false;
  }
  if (G.state === 'title' || G.state === 'results') {
    G.difficulty = id;
    saveDifficultySelection(id);
    G.best = loadBestRecord();
    if (typeof uiRefreshBest === 'function') uiRefreshBest();
    if (typeof uiSyncDifficulty === 'function') uiSyncDifficulty();
    return true;
  }
  return false;
}
const LIGHTNING_MAX_DMG = 48;
const LIGHTNING_RES_MULT = [1.0, 0.70, 0.45, 0.30];
const LIGHTNING_RES_DECAY_SEC = 30.0;
const LIGHTNING_TAUNT_LINES = [
  '就这？后面的加把劲啊。',
  '后视镜里怎么空荡荡的？',
  '你们是在散步，还是在比赛？',
  '这局我先收了，下局请早。',
  '别追了，尾灯都快看不见了吧？',
  '太慢了。',
  '榜首的位置，你们够不着。',
  '连我尾气都追不上，真无趣。',
  '前面风很大，可惜你们吹不到。',
  '差距，就是用来仰望的。',
];
let lastLightningTauntIdx = -1;
// 4-map themed speech bubbles for Elite/Boss summoning (and replies from summoned riders).
const AI_DIALOGUE = {
  neon: {
    angry: [
      '混账！霓虹街市还没人敢超我的车！',
      '踩什么油门！我赤龙会的脸都被你丢尽了！',
      '你找死！等我贴上你这辆破车！',
      '别以为甩开我就完了，高架上见真章！',
    ],
    fierce: [
      '血还没流光呢，你慌什么？',
      '再靠近一步，就把你连人带车劈下高架！',
      '这点伤算什么，夜之城的规矩是站着收尾！',
      '今天不是你掉下去，就是我翻车！',
    ],
    taunt: [
      '就这速度？夜之城的出租车都比你快！',
      '你这尾灯倒是挺亮，可惜只能看我背影。',
      '磨蹭什么呢，赤龙终局可不等懦夫。',
      '要不先回家充个电再来？',
    ],
    boss: [
      '赤龙会的都听着——把前面那辆给我围死！',
      '谁敢超我赤龙太子，就让他横着出隧道！',
      '都给我压上去，夜之城的规矩今晚由我写！',
      '这整条高架都是我的猎场，来几个人，给我封路！',
    ],
    reply: [
      '收到！太子发话，马上到！',
      '来了来了！这就给那家伙好看！',
      '赤龙会办事，您瞧好吧！',
      '让开让开！太子的人来了！',
    ],
  },
  yunque: {
    angry: [
      '岂有此理！云阙天路上还没人敢越过我！',
      '你踩着松涛栈道抢我的道，山神都不答应！',
      '站住！金顶的名号岂容你一个外人染指！',
      '我的云海飞桥，什么时候轮到你来撒野！',
    ],
    fierce: [
      '云海再深，也埋不掉我的刀！',
      '风啸崖的逆风都挡不住我，何况是你！',
      '古寺钟声为谁而鸣，你马上就知道了！',
      '金顶之上，只有胜者才配留名！',
    ],
    taunt: [
      '慢得像山门的石狮子，也敢上天路？',
      '你这车技，还是回山脚下再练十年吧。',
      '云海翻涌，都没你翻车翻得好看。',
      '听说你连栈道都不敢压弯？',
    ],
    boss: [
      '云阙的守将听令！把天路给我封死！',
      '在我的山门前撒野，就要有坠崖的觉悟！',
      '都上来！把这个不知天高地厚的家伙围在云海里！',
      '玄冥君开口，谁敢不从？给我追！',
    ],
    reply: [
      '谨遵山主号令，这就赶上去！',
      '云阙弟子听命，让那家伙见识天路规矩！',
      '来了！金顶的人从不迟到！',
      '山主放心，他跑不出云海！',
    ],
  },
  chixiu: {
    angry: [
      '他娘的！锈门岭出来的还没人敢甩我！',
      '盐滩的风都没你狂！我看你是不想活了！',
      '焦油池子见！看我把你连人带车埋进去！',
      '废土上抢我的道，你打听过赤锈的名号吗！',
    ],
    fierce: [
      '锈水泡大的骨头，没那么容易散架的！',
      '你这一脚油门，踩的是我的油门线！',
      '跑道的尽头，不是你就是我躺下！',
      '落日还没沉呢，我先把你这盏灯灭了！',
    ],
    taunt: [
      '就这点速度，废铁堆里捡来的车吧？',
      '你这车漆掉得比盐滩的皮还快。',
      '要不把车推着走？反正也差不多。',
      '赤锈的风沙都嫌你跑得慢。',
    ],
    boss: [
      '赤锈的崽子们！把落日公路堵死，别让他过锈门岭！',
      '在我的废土上撒野，就准备埋在铁骸峡谷吧！',
      '赤锈王发话了——给我把前面那辆车拆了！',
      '都给我踩到底！落日尽头只容得下一个王！',
    ],
    reply: [
      '来了！赤锈王的旗号就是命令！',
      '他跑不了多远，我们抄近道堵他！',
      '收到收到！这就把油门拧进油箱里！',
      '废土兄弟到了，那家伙完蛋了！',
    ],
  },
  youchao: {
    angry: [
      '黑雨里泡了一百年，还轮不到你踩我的船舷！',
      '沉栈旧港的道，什么时候轮到活人随便闯！',
      '钟楼的钟还在响，你倒是先把我甩了？',
      '潮水都没退，你急着投胎吗！',
    ],
    fierce: [
      '归墟的潮声在叫我，也顺便叫你一起下去！',
      '水闸不开，我就用你的车把闸撞开！',
      '无灯灯塔还亮着呢，先把你照下去！',
      '沉船骨场里的白骨，今天多不了你一根！',
    ],
    taunt: [
      '你这速度，连潮水都追不上你的胆小。',
      '怎么，怕黑雨淋湿你的发动机？',
      '灯塔没灯，你的尾灯倒是照不亮前路。',
      '沉船都比你这块废铁浮得起来。',
    ],
    boss: [
      '幽潮的亡命徒都听着——把前面那艘船给我围住！',
      '在我的亡者海域超车，潮水会记住你的名字！',
      '归墟之主有令：把他拖进无灯灯塔下的暗流！',
      '全都给我上来！潮水退去之前，我要看到他翻在海里！',
    ],
    reply: [
      '收到，船桨已经握紧了！',
      '潮来了！这就追上那家伙！',
      '归墟的人到了，前面的别想跑！',
      '黑雨里赶路，我们熟得很！',
    ],
  },
};

const G = {
  state: 'title', time: 0, raceTime: 0, resultsT: 0, finishT: 0, countdownT: 0, countdownStep: 4,
  bikeIdx: 0, player: null, ais: [], wrecks: [], traffic: [], pickups: [], hazards: [],
  finishOrder: 0, activeAttackers: 0, nextSectorIdx: 0, camVP: null,
  stats: null, score: null, verdict: null, best: null, difficulty: loadDifficultySelection(),
  fx: {
    shake: 0, hitStop: 0, slowMo: 0, flash: 0, hitFlash: 0, glitch: 0, chroma: 0, letterbox: 0, fade: 0, damageFlash: 0,
    lightning: 0, lightningNext: 5, lightningPhase: 0, lightningTimer: 0, lightningSeed: 0, edgeScrapeT: 0, boostVis: 0, overdriveFlash: 0, fireworkT: 0, camKick: 0,
    shakeDx: 0, shakeDy: 0, shakeVx: 0, shakeVy: 0,
    lights: [
      { x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, radius: 0, life: 0, maxLife: 0, age: 0, env: 0 },
      { x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, radius: 0, life: 0, maxLife: 0, age: 0, env: 0 },
      { x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, radius: 0, life: 0, maxLife: 0, age: 0, env: 0 },
      { x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, radius: 0, life: 0, maxLife: 0, age: 0, env: 0 },
    ],
  },
  titleT: 0, pausedFrom: null, rank: 13, autoPilot: false,
  humans: [], statP: null,
  summonGlobalCd: 0, bossBountyClaimed: false, bubbleSeq: 0,
  newAchievements: [], _achFinishDone: false, _achSyncAcc: 0,
};

function freshStats() {
  return {
    time: 0, placement: 13, healthLeft: 0, topSpeed: 0, distance: 0, takedowns: 0, hits: 0, blockedHits: 0,
    maxCombo: 0, parries: 0, nearMisses: 0, crashes: 0, boostTime: 0, overdrives: 0, damageTaken: 0,
    bossDefeated: false, sectors: 0,
  };
}
function freshScore() { return { combat: 0, style: 0, sector: 0, finish: 0, total: 0 }; }
function addScore(cat, amount) {
  if (amount <= 0) return;
  if (G.statP && G.statP.score && G.score !== G.statP.score) bindStats(G.statP);
  G.score[cat] += Math.round(amount);
  G.score.total = G.score.combat + G.score.style + G.score.sector + G.score.finish;
}
function bindStats(p) {
  if (!p) return;
  G.statP = p; G.stats = p.stats; G.score = p.score;
}
function nearestHumanTo(ai) {
  let best = null, bestD = 1e9;
  for (const h of G.humans) {
    if (!h.alive || h.finished || h.crashTimer > 0 || h.dropped || !h.connected) continue;
    const d = Math.abs(h.z - ai.z) + Math.abs(h.lat - ai.lat) * 0.35;
    if (d < bestD) { bestD = d; best = h; }
  }
  return best || G.player;
}
function addOverdrive(amount) {
  const p = G.statP || G.player;
  if (!p || p.overdriveT > 0) return;
  p.overdrive = clamp(p.overdrive + amount, 0, 100);
}
function addNitro(amount) { const p = G.statP || G.player; p.nitro = clamp(p.nitro + amount, 0, p.nitroMax); }
function leadingHuman() {
  let best = null;
  for (const h of G.humans) {
    if (!h || !h.alive || h.finished || h.dropped || !h.connected) continue;
    if (!best || h.z > best.z) best = h;
  }
  if (best) return best;
  const probe = (G.ais && G.ais[0]) || G.player;
  return (probe ? nearestHumanTo(probe) : null) || G.player;
}
function aiAnchorHuman(ai) {
  if (ai.reinforceT > 0 && ai.reinforceTarget) {
    const t = ai.reinforceTarget;
    if (t.alive && !t.finished && t.connected !== false && !t.dropped) return t;
  }
  if (ai.tier >= 3) return leadingHuman();
  return nearestHumanTo(ai);
}
function interruptAINitro(ai, cdFloor = 4.5) {
  if (!ai) return;
  ai.nitroT = 0;
  ai.boosting = false;
  ai.nitroKind = '';
  ai.nitroCd = Math.max(ai.nitroCd || 0, cdFloor);
}
function maxSummonsForAI(ai) {
  const mapScale = Math.max(1, FINISH_Z / 6320);
  if (ai.boss || ai.tier >= 4) return clamp(Math.round(3.5 * mapScale), 4, 6);
  if (ai.tier === 3) return clamp(Math.round(2.8 * mapScale), 3, 5);
  return 0;
}
function maxRespawnsForAI(ai) {
  if (getDifficultyPreset().unlimitedRespawns) return Infinity;
  const base = (FINISH_Z >= 8500 ? 2 : 1) + (getDifficultyPreset().respawnBonus || 0);
  return (ai && ai.tier >= 2 ? base + 1 : base);
}
function pickAIDialogue(ai, tone) {
  const pack = AI_DIALOGUE[activeMapId] || AI_DIALOGUE.neon;
  const list = (pack && pack[tone]) || AI_DIALOGUE.neon[tone] || AI_DIALOGUE.neon.angry;
  let line = list[Math.floor(Math.random() * list.length)];
  if (list.length > 1 && line === ai._lastDialogue) {
    const idx = list.indexOf(line);
    line = list[(idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length];
  }
  ai._lastDialogue = line;
  return line;
}
function setAIBubble(ai, text, tone, dur = 3.2, broadcast = true, isSummon = false) {
  ai.bubbleText = text;
  ai.bubbleTone = tone;
  ai.bubbleT = dur;
  ai.bubbleMaxT = dur;
  ai.bubbleId = ++G.bubbleSeq;
  if (broadcast) {
    mpHostEvent(-1, { e: 'aiBubble', ai: ai.id, text, tone, dur, boss: !!ai.boss, summon: isSummon, z: ai.z, lat: ai.lat });
  }
}
function respawnAI(ai, opts = {}) {
  ai.alive = true;
  ai.crashTimer = 0;
  ai.eliminated = false;
  ai.lightningSlowT = 0;
  ai.invuln = opts.invuln ?? 2.0;
  ai.health = Math.max(1, Math.round(ai.healthMax * (opts.hpRatio ?? 0.65)));
  ai.speed = opts.speed ?? Math.max(24, ai.speedMax * 0.52);
  ai.lat = pickSafeAILat(ai, clamp(opts.lat ?? ai.lat, -6.2, 6.2), 36);
  ai.latVel = 0;
  ai.stunT = 0;
  ai.hitFlinch = 0;
  ai.cooldown = 1.1;
  ai.envCd = 0.8;
  if (!opts.isBossRecall) ai.respawns = (ai.respawns || 0) + 1;
  if (fxInView(ai.z, ai.lat, 65)) fxInvulnFx(ai);
  mpHostEvent(-1, { e: 'aiRespawn', ai: ai.id, z: ai.z, lat: ai.lat });
}
function triggerAISummon(ai, anchor, tone) {
  if (!ai || !anchor) return false;
  const D = getDifficultyPreset();
  const summon = D.summon || {};
  const dzP = ai.z - anchor.z;
  const urgent = ai.health < ai.healthMax * 0.65 || dzP < -14;
  const desired = ai.boss ? 2 + (urgent ? 1 : 0) : 1 + (urgent ? 1 : 0);
  const cands = G.ais.filter(c => c !== ai && c.tier <= 2 && c.tier < ai.tier && !c.finished && c.reinforceT <= 0);
  const picked = [];
  const take = (list, max) => {
    for (const c of list) {
      if (picked.length >= max) break;
      if (!picked.includes(c)) picked.push(c);
    }
  };
  const aliveC = cands.filter(c => c.alive);
  take(aliveC.filter(c => c.z < anchor.z - 25).sort((a, b) => a.z - b.z), desired);
  take(aliveC.filter(c => c.z >= anchor.z - 25 && c.z < anchor.z - 8).sort((a, b) => a.z - b.z), desired);
  if (picked.length < desired) {
    take(cands.filter(c => !c.alive && c.crashTimer > 0 && !c.eliminated).sort((a, b) => a.z - b.z), desired);
  }
  // Priority 4: Boss-only one-time emergency recall of permanently eliminated low-tier riders.
  if (ai.boss && picked.length < desired) {
    const deadPool = cands.filter(c => !c.alive && c.eliminated && !c.bossRecallUsed).sort((a, b) => a.z - b.z);
    for (const c of deadPool) {
      if (picked.length >= desired) break;
      if (picked.includes(c)) continue;
      picked.push(c);
      c.bossRecallUsed = true;
      respawnAI(c, { hpRatio: 0.70, invuln: 1.5, isBossRecall: true });
    }
  }
  if (!picked.length) return false;
  for (const c of picked) {
    if (!c.alive) respawnAI(c, { hpRatio: 0.75, invuln: 1.5 });
  }
  ai.summonCount = (ai.summonCount || 0) + 1;
  ai.summonCd = ai.boss ? 11 : 14;
  G.summonGlobalCd = 6;
  ai.duelT = 0;
  ai.wasAhead = false;
  const line = pickAIDialogue(ai, tone);
  setAIBubble(ai, line, tone, 3.4, true, true);
  SFX.radioCall(!!ai.boss);
  addFeed(ai.name + ' 呼叫支援！' + picked.length + ' 名车手逼近', ai.boss ? 'boss' : 'gold');
  for (let idx = 0; idx < picked.length; idx++) {
    const c = picked[idx];
    if (!(c.z >= anchor.z - 90 && c.z <= anchor.z - 50)) {
      c.z = Math.max(START_Z + 10, anchor.z - (58 + idx * 9 + Math.random() * 8));
      c.lat = pickSafeAILat(c, clamp(anchor.lat + (idx % 2 === 0 ? -2.4 : 2.4), -6.2, 6.2), 48);
    }
    c.speed = Math.max(c.speed, Math.max(anchor.speed + (summon.spawnAdd ?? 5), summon.spawnMin ?? 50));
    c.reinforceT = summon.reinforceT ?? 4.2;
    c.reinforceTarget = anchor;
    c.nitroT = summon.nitroT ?? 3.2;
    c.nitroKind = 'summon';
    c.boosting = true;
    c.replyDelay = 0.55 + idx * 0.35;
    c.replyTone = 'reply';
  }
  return true;
}
function updateSlipstream(rider, dt) {
  if (!rider) return;
  let lead = null, leadDz = 1e9;
  const scan = (o) => {
    if (!o || o === rider) return;
    if (!o.alive || o.finished || o.crashTimer > 0) return;
    const dz = o.z - rider.z;
    if (dz < 3.5 || dz > 24.0) return;
    if (Math.abs(o.lat - rider.lat) > 1.75) return;
    if (dz < leadDz) { leadDz = dz; lead = o; }
  };
  for (const h of G.humans) scan(h);
  for (const ai of G.ais) scan(ai);
  const canDraft = !!(rider.alive && !rider.finished && rider.crashTimer <= 0 && rider.speed >= 26 && lead);
  if (canDraft) {
    rider.draftCharge = clamp((rider.draftCharge || 0) + dt / 0.55, 0, 1);
    if (rider.draftCharge >= 0.35) {
      rider.drafting = true;
      rider.draftT = Math.max(rider.draftT || 0, 1.35);
    } else {
      rider.drafting = false;
    }
  } else {
    rider.draftCharge = Math.max(0, (rider.draftCharge || 0) - 1.4 * dt);
    rider.draftT = Math.max(0, (rider.draftT || 0) - dt);
    rider.drafting = rider.draftCharge >= 0.35;
  }
  if (rider.isHuman) {
    if (rider.drafting) {
      rider.nitro = clamp(rider.nitro + 2.5 * dt, 0, rider.nitroMax);
      const lockedIn = !rider._wasDraft;
      rider._draftFxT = (rider._draftFxT || 0) - dt;
      if (lockedIn || rider._draftFxT <= 0) {
        rider._draftFxT = 0.85;
        if (rider.alive && !rider.finished) fxStreamlineAt(rider);
        if (lockedIn && rider === G.player) SFX.whoosh(0.65);
      }
    }
    rider._wasDraft = rider.drafting;
  }
  rider._slipLead = canDraft ? lead : null;
}
function fxShake(v) {
  const f = G.fx;
  f.shake = Math.max(f.shake, v);
  const ang = Math.random() * TAU;
  const impulse = v * 0.9;
  f.shakeVx = (f.shakeVx || 0) + Math.cos(ang) * impulse;
  f.shakeVy = (f.shakeVy || 0) + Math.sin(ang) * impulse;
}
function fxCameraKick(v) { G.fx.camKick = Math.max(G.fx.camKick || 0, v); }
function fxHitStop(sec) { G.fx.hitStop = Math.max(G.fx.hitStop, sec); }
function fxSlowMo(sec) { G.fx.slowMo = Math.max(G.fx.slowMo, sec); }
function fxFlash(v) { G.fx.flash = Math.max(G.fx.flash, v); }
function fxHitFlash(v) { G.fx.hitFlash = Math.max(G.fx.hitFlash, v); }
function fxGlitch(v) { G.fx.glitch = Math.max(G.fx.glitch, v); }
function fxChroma(v) { G.fx.chroma = Math.max(G.fx.chroma, v); }
const _fxOpts = { heavy: 0, dt: 0, accSlot: 0, scale: 1, tierScale: 1, dirX: 0, dirY: 0, dirZ: 0, personal: 1, emit: 1 };
const _FX_DEFAULT_LIGHT_COLOR = [1, 0.8, 0.5];
// Dedicated scratch option objects for vehicle emitters (avoid cross-talk and per-frame GC).
const _fxBoostOpts = { heavy: 0, dt: 0, accSlot: 0, scale: 1, scaleY: 1, tierScale: 1, rateScale: 1, noSmoke: 0, dirX: 0, dirY: 0, dirZ: 0, velX: 0, velY: 0, velZ: 0, rot: 0, personal: 0, emit: 1, owner: 0, ownerRoom: 0, rearView: 0, anchor: 0 };
const _fxBoostBurstOpts = { heavy: 1, dt: 0, accSlot: 0, scale: 1, scaleY: 1, tierScale: 1, rateScale: 1, noSmoke: 0, dirX: 0, dirY: 0, dirZ: 0, velX: 0, velY: 0, velZ: 0, rot: 0, personal: 0, emit: 1, owner: 0, ownerRoom: 0 };
const _fxTireOpts = { heavy: 0, dt: 0, accSlot: 0, scale: 1, scaleY: 1, tierScale: 1, rateScale: 1, noSmoke: 0, dirX: 0, dirY: 0, dirZ: 0, rot: 0, personal: 0, emit: 1, owner: 0, ownerRoom: 0 };
const _fxStreamOpts = { heavy: 0, dt: 0, accSlot: 0, scale: 1, scaleY: 1, tierScale: 1, rateScale: 1, noSmoke: 0, dirX: 0, dirY: 0, dirZ: 0, rot: 0, personal: 0, emit: 1, owner: 0, ownerRoom: 0 };
const _fxAiOpts = { heavy: 0, dt: 0, accSlot: 0, scale: 1, scaleY: 1, tierScale: 1, rateScale: 1, noSmoke: 0, dirX: 0, dirY: 0, dirZ: 0, velX: 0, velY: 0, velZ: 0, rot: 0, personal: 0, emit: 1, owner: 0, ownerRoom: 0, rearView: 0, anchor: 0 };
const _fxAuraOpts = { heavy: 0, dt: 0, accSlot: 0, scale: 1, scaleY: 1, tierScale: 1, rateScale: 1, noSmoke: 0, dirX: 0, dirY: 0, dirZ: 0, rot: 0, personal: 0, emit: 1, owner: 0, ownerRoom: 0 };
const _fxShieldBreakOpts = { heavy: 0, dt: 0, accSlot: 0, scale: 1, scaleY: 1, tierScale: 1, rateScale: 1, noSmoke: 0, dirX: 0, dirY: 0, dirZ: 0, rot: 0, personal: 0, emit: 1, owner: 0, ownerRoom: 0 };
const _fxSlashOpts = { heavy: 0, dt: 0, accSlot: 0, scale: 1, tierScale: 1, dirX: 0, dirY: 0, dirZ: 0, velX: 0, velY: 0, velZ: 0, personal: 0, emit: 1 };
const _fxWeaponOpts = { heavy: 0, dt: 0, accSlot: 0, scale: 1, scaleY: 1, tierScale: 1, rateScale: 1, noSmoke: 0, dirX: 0, dirY: 0, dirZ: 0, velX: 0, velY: 0, velZ: 0, rot: 0, personal: 0, emit: 1, owner: 0, ownerRoom: 0 };
const _fxProjA = [0, 0, 0, 0], _fxProjB = [0, 0, 0, 0];
// Exhaust jet rig: mouth positions come from the same bike root + local mouth constants as
// the mesh pipes (already rolled by r.lean); jet directions are built in the camera image
// plane and rotated by the bike's projected roll, so both plumes tilt with the bike and stay
// mirror-symmetric ±narrow-V screen rays regardless of camera lateral offset.
const _fxJetRoot = m4.create();
const _fxJetMouthL = [0, 0, 0], _fxJetMouthR = [0, 0, 0];
const _fxJetDirL = [0, 0, 0], _fxJetDirR = [0, 0, 0];
const _FX_JET_SPREAD = 0.07;
function _fxBikeExhaustSetup(r, time, screenSym) {
  const root = bikeRootBasis(r, time, _fxJetRoot);
  bikeExhaustMouth(root, -1, _fxJetMouthL);
  bikeExhaustMouth(root, 1, _fxJetMouthR);
  const FX = root[8], FY = root[9], FZ = root[10];
  const RX = root[0], RY = root[1], RZ = root[2];
  const UX = root[3], UY = root[4], UZ = root[5];
  // Unrolled road-plane right axis R = normalize(cross(F, worldUp)), used as the roll
  // reference in camera space so jets rotate identically with the visible bike.
  const r0n = Math.hypot(FX, FZ) || 1;
  const R0X = -FZ / r0n, R0Y = 0, R0Z = FX / r0n;
  let dlx = -FX - RX * _FX_JET_SPREAD - UX * 0.03, dly = -FY - RY * _FX_JET_SPREAD - UY * 0.03, dlz = -FZ - RZ * _FX_JET_SPREAD - UZ * 0.03;
  let drx = -FX + RX * _FX_JET_SPREAD - UX * 0.03, dry = -FY + RY * _FX_JET_SPREAD - UY * 0.03, drz = -FZ + RZ * _FX_JET_SPREAD - UZ * 0.03;
  let n = Math.hypot(dlx, dly, dlz) || 1; dlx /= n; dly /= n; dlz /= n;
  n = Math.hypot(drx, dry, drz) || 1; drx /= n; dry /= n; drz /= n;
  const cam = (typeof CAM !== 'undefined') ? CAM : null;
  if (cam && cam.right && cam.up && cam.forward && cam.pos) {
    const crX = cam.right[0], crY = cam.right[1], crZ = cam.right[2];
    const cuX = cam.up[0], cuY = cam.up[1], cuZ = cam.up[2];
    const cfX = cam.forward[0], cfY = cam.forward[1], cfZ = cam.forward[2];
    // Signed screen roll from the unrolled side axis to the leaned side axis at the mouth midpoint.
    let rollAng = 0;
    {
      const mx = (_fxJetMouthL[0] + _fxJetMouthR[0]) * 0.5;
      const my = (_fxJetMouthL[1] + _fxJetMouthR[1]) * 0.5;
      const mz = (_fxJetMouthL[2] + _fxJetMouthR[2]) * 0.5;
      const qx = mx - cam.pos[0], qy = my - cam.pos[1], qz = mz - cam.pos[2];
      const rDepth = qx * cfX + qy * cfY + qz * cfZ;
      if (rDepth > 0.05) {
        const invD = 1 / rDepth;
        const relR = qx * crX + qy * crY + qz * crZ, relU = qx * cuX + qy * cuY + qz * cuZ;
        const r0f = R0X * cfX + R0Y * cfY + R0Z * cfZ;
        const r1f = RX * cfX + RY * cfY + RZ * cfZ;
        const a0x = R0X * crX + R0Y * crY + R0Z * crZ - relR * invD * r0f;
        const a0y = R0X * cuX + R0Y * cuY + R0Z * cuZ - relU * invD * r0f;
        const a1x = RX * crX + RY * crY + RZ * crZ - relR * invD * r1f;
        const a1y = RX * cuX + RY * cuY + RZ * cuZ - relU * invD * r1f;
        const l0 = Math.hypot(a0x, a0y), l1 = Math.hypot(a1x, a1y);
        if (l0 > 0.02 && l1 > 0.02) rollAng = Math.atan2(a0x * a1y - a0y * a1x, a0x * a1x + a0y * a1y);
      }
    }
    const rollC = Math.cos(rollAng), rollS = Math.sin(rollAng);
    let s0x = 0, s0y = -1, camOk = true;
    if (!screenSym) {
      const mx = (_fxJetMouthL[0] + _fxJetMouthR[0]) * 0.5;
      const my = (_fxJetMouthL[1] + _fxJetMouthR[1]) * 0.5;
      const mz = (_fxJetMouthL[2] + _fxJetMouthR[2]) * 0.5;
      const qx = mx - cam.pos[0], qy = my - cam.pos[1], qz = mz - cam.pos[2];
      const depth = qx * cfX + qy * cfY + qz * cfZ;
      if (depth > 0.05) {
        const a = (qx * crX + qy * crY + qz * crZ) / depth;
        const b = (qx * cuX + qy * cuY + qz * cuZ) / depth;
        const dfr = -FX * crX - FY * crY - FZ * crZ;
        const dfu = -FX * cuX - FY * cuY - FZ * cuZ;
        const dff = -FX * cfX - FY * cfY - FZ * cfZ;
        const px = dfr - a * dff, py = dfu - b * dff;
        const pl = Math.hypot(px, py);
        if (pl > 1e-4) { s0x = px / pl; s0y = py / pl; } else camOk = false;
      } else camOk = false;
    }
    if (camOk) {
      let perpX = -s0y, perpY = s0x;
      const sideX = RX * crX + RY * crY + RZ * crZ;
      const sideY = RX * cuX + RY * cuY + RZ * cuZ;
      if (perpX * sideX + perpY * sideY < 0) { perpX = -perpX; perpY = -perpY; }
      let lx = s0x - perpX * _FX_JET_SPREAD, ly = s0y - perpY * _FX_JET_SPREAD;
      let rx = s0x + perpX * _FX_JET_SPREAD, ry = s0y + perpY * _FX_JET_SPREAD;
      // Apply the bike's projected roll to the whole symmetric ray pair (same transform as body).
      let tx = lx * rollC - ly * rollS; ly = lx * rollS + ly * rollC; lx = tx;
      tx = rx * rollC - ry * rollS; ry = rx * rollS + ry * rollC; rx = tx;
      n = Math.hypot(lx, ly) || 1; lx /= n; ly /= n;
      n = Math.hypot(rx, ry) || 1; rx /= n; ry /= n;
      // World jet direction: an image-plane component along the symmetric screen ray
      // plus a component along the eye ray (toward the camera). The eye-ray part has no
      // screen derivative, so the plume still projects to the exact symmetric screen
      // ray while retaining the physical backward/down perspective of the old jets.
      // Its weight matches the camera-perpendicular projection of the bike rear axis.
      const imgX = lx * crX + ly * cuX, imgY = lx * crY + ly * cuY, imgZ = lx * crZ + ly * cuZ;
      const rimgX = rx * crX + ry * cuX, rimgY = rx * crY + ry * cuY, rimgZ = rx * crZ + ry * cuZ;
      const bx = -FX, by = -FY, bz = -FZ;
      let qx = _fxJetMouthL[0] - cam.pos[0], qy = _fxJetMouthL[1] - cam.pos[1], qz = _fxJetMouthL[2] - cam.pos[2];
      let ql = Math.hypot(qx, qy, qz) || 1;
      qx /= ql; qy /= ql; qz /= ql;
      let be = bx * qx + by * qy + bz * qz;
      let alphaL = Math.sqrt(Math.max(0, 1 - be * be));
      if (alphaL < 0.22) alphaL = 0.22;
      dlx = alphaL * imgX - qx; dly = alphaL * imgY - qy; dlz = alphaL * imgZ - qz;
      n = Math.hypot(dlx, dly, dlz) || 1; dlx /= n; dly /= n; dlz /= n;
      qx = _fxJetMouthR[0] - cam.pos[0]; qy = _fxJetMouthR[1] - cam.pos[1]; qz = _fxJetMouthR[2] - cam.pos[2];
      ql = Math.hypot(qx, qy, qz) || 1;
      qx /= ql; qy /= ql; qz /= ql;
      be = bx * qx + by * qy + bz * qz;
      let alphaR = Math.sqrt(Math.max(0, 1 - be * be));
      if (alphaR < 0.22) alphaR = 0.22;
      drx = alphaR * rimgX - qx; dry = alphaR * rimgY - qy; drz = alphaR * rimgZ - qz;
      n = Math.hypot(drx, dry, drz) || 1; drx /= n; dry /= n; drz /= n;
    }
  }
  _fxJetDirL[0] = dlx; _fxJetDirL[1] = dly; _fxJetDirL[2] = dlz;
  _fxJetDirR[0] = drx; _fxJetDirR[1] = dry; _fxJetDirR[2] = drz;
}
// Per-rider persistent FX budget: max alive owned particles per tier (ultra 64 / high 48 / fast 24).
function fxRiderOwnerCap() {
  const q = getQualityPreset();
  return q.fxTier >= 2 ? 64 : (q.fxTier === 1 ? 48 : 24);
}
function fxRiderOwnerRoom(tag) {
  const alive = (typeof fxOwnerAlive === 'function') ? fxOwnerAlive(tag) : 0;
  return Math.max(0, fxRiderOwnerCap() - alive);
}
function fxLight(x, y, z, lightArr, colorArr, lightExp) {
  if (!lightArr || !(lightArr[0] > 0) || !(lightArr[1] > 0)) return;
  const f = G.fx;
  if (!f || !f.lights) return;
  const lights = f.lights;
  let slot = lights[0];
  for (let i = 0; i < lights.length; i++) {
    const L = lights[i];
    if (!L) continue;
    if (L.life <= 0) { slot = L; break; }
    if (!slot || L.life < slot.life) slot = L;
  }
  if (!slot) return;
  const radius = lightArr[0], intensity = lightArr[1], life = lightArr[2] > 0 ? lightArr[2] : 0.1;
  const c = colorArr || _FX_DEFAULT_LIGHT_COLOR;
  slot.x = x; slot.y = y; slot.z = z;
  slot.r = c[0] * intensity; slot.g = c[1] * intensity; slot.b = c[2] * intensity;
  slot.radius = radius; slot.life = life; slot.maxLife = life;
  // Combat-impact lights: 1 = exponential decay envelope (full at 0ms, cuts to zero by life ~90ms).
  slot.env = lightExp ? 1 : 0; slot.age = 0;
}
function fxApplyFeedback(fb, wx, wy, wz, personal, lightExp, emit) {
  if (!fb) return;
  if (personal !== 0) {
    if (fb.hitstop > 0) fxHitStop(fb.hitstop);
    if (fb.slowMo > 0) fxSlowMo(fb.slowMo);
    if (fb.shake > 0) fxShake(fb.shake);
    if (fb.camKick > 0) fxCameraKick(fb.camKick);
    if (fb.flash > 0) fxHitFlash(fb.flash);
    if (fb.chroma > 0) fxChroma(fb.chroma);
  }
  // Only the emitting call lights the scene; personal-only follow-up (emit=0) keeps hitstop/shake/flash/chroma.
  if (emit !== 0 && fb.light && fb.light[0] > 0 && fb.light[1] > 0) fxLight(wx, wy, wz, fb.light, fb.lightColor, lightExp);
}
function fxImpactEvent(spec, wx, wy, wz, opts) {
  if (!spec) return 0;
  const personal = opts && Number.isFinite(opts.personal) ? opts.personal : 1;
  const emit = opts && opts.emit === 0 ? 0 : 1;
  fxApplyFeedback(spec.feedback, wx, wy, wz, personal, spec.lightExp ? 1 : 0, emit);
  if (opts && opts.emit === 0) return 0;
  return fxEmitLayered(spec, wx, wy, wz, opts);
}
function fxImpactSpecId(id, wx, wy, wz, personal, scale, tierScale) {
  const spec = (typeof FX_SPECS !== 'undefined') ? FX_SPECS[id] : null;
  if (!spec) return 0;
  _fxOpts.heavy = 0; _fxOpts.dt = 0;
  _fxOpts.scale = Number.isFinite(scale) ? scale : 1;
  _fxOpts.tierScale = Number.isFinite(tierScale) ? tierScale : 1;
  _fxOpts.dirX = 0; _fxOpts.dirY = 0; _fxOpts.dirZ = 0;
  _fxOpts.personal = personal ? 1 : 0; _fxOpts.emit = 1;
  return fxImpactEvent(spec, wx, wy, wz, _fxOpts);
}

function loadBestRecord() {
  try {
    const raw = localStorage.getItem(bestRecordKey(activeMapId, G.difficulty));
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
function saveBestRecord(v) {
  try { localStorage.setItem(bestRecordKey(activeMapId, G.difficulty), JSON.stringify(v)); } catch (e) { /* ignore */ }
}

// ---------------------------------------------------------------------------
// Init & setup
// ---------------------------------------------------------------------------
function initGame(gl) {
  initTrackObjects();
  G.difficulty = loadDifficultySelection();
  G.best = loadBestRecord();
  // Player pool object
  const p = {
    isPlayer: true, isHuman: true, seat: 0, name: '房主', bikeIdx: 0, parts: null, palette: null, spec: null, scarfSlot: 0, seedPhase: 0.7,
    z: START_Z, lat: 1.8, latVel: 0, speed: 0, lean: 0, steerVis: 0, wheelAngle: 0,
    alive: true, crashTimer: 0, invuln: 0, blocking: false, blockT: 0, parryLock: 0, guard: 100, guardMax: 100, guardRegenDelay: 0,
    attackAnim: null, attackCooldown: 0, hitFlinch: 0, combo: 0, comboTime: 0, maxCombo: 0,
    overdrive: 0, overdriveT: 0, nitro: 100, nitroMax: 100, health: 100, maxHealth: 100,
    boosting: false, _wasBoost: false, nearBoostT: 0, nearCd: [], tint: [1, 1, 1], _wreckSide: 1, lastHitBy: null,
    atk: null, stunT: 0, dmgMult: 1, tier: 0, boss: false, hitByHuman: null, hitByHumanT: -99,
    stats: freshStats(), score: freshScore(), nextSectorIdx: 0, finished: false, finishOrder: 0, finishTime: 0, placement: 13, rank: 13,
    input: null, connected: true, dropped: false,
    draftCharge: 0, draftT: 0, drafting: false, _draftFxT: 0, _wasDraft: false,
    itemSlot: null, shieldT: 0, weaponT: 0, weaponCharges: 0, ramT: 0, empSlowT: 0, pickedNodes: new Set(), _ramCd: new Map(),
    lightningRes: 0, lightningResT: 0, lightningSlowT: 0,
  };
  p.cosmetics = (typeof achGetEquipped === 'function') ? achGetEquipped() : null;
  G.player = p;
  G.humans = [p];
  bindStats(p);
  // Pre-build player bike variants
  G.playerBikes = BIKE_SPECS.map(spec => {
    const pal = makePalette(spec.palette);
    return { parts: buildRacerMeshes(gl, pal), palette: pal };
  });
  G.seatBikes = {};
  rebuildAIs(gl);
  selectBike(0, true);
  setupTitleScene();
  return G;
}
// Per-map AI mesh cache: map switches reuse rider meshes (neon on revisit,
// custom maps after first visit) instead of regenerating ~12k vertices each
// rider synchronously inside the click handler.
const AI_MESH_CACHE = new Map();
function rebuildAIs(gl) {
  G.ais = [];
  const cacheKey = (typeof activeMapId !== 'undefined' ? activeMapId : 'neon') + '|' + AI_ROSTER.length + '|' + AI_ROSTER.map(d => d.name).join(',');
  let cached = AI_MESH_CACHE.get(cacheKey);
  if (!cached || cached.length !== AI_ROSTER.length) {
    cached = AI_ROSTER.map(def => {
      const pal = makePalette(def.pal);
      return { pal, parts: buildRacerMeshes(gl, pal) };
    });
    AI_MESH_CACHE.set(cacheKey, cached);
  }
  for (let i = 0; i < AI_ROSTER.length; i++) {
    const def = AI_ROSTER[i];
    const pal = cached[i].pal;
    const ai = {
      id: i, def, name: def.name, title: def.title, tier: def.tier, boss: !!def.boss, style: def.style,
      weapon: def.weapon, palette: pal, parts: cached[i].parts, scarfSlot: 4 + i,
      speedMax: def.speedMax, healthMax: def.healthMax, aggr: def.aggr, dmgMult: def.dmg, blockChance: def.block,
      preferSide: def.preferSide, startZ: def.startZ, startLat: def.startLat, cruiseLat: def.startLat,
      weaponArc: def.weapon === 'pipe' || def.weapon === 'chain' || def.weapon === 'blade',
      seedPhase: i * 1.37 + 0.4, tierLabel: TIER_DEFS[def.tier].label, tierColor: TIER_DEFS[def.tier].color,
      z: def.startZ, lat: def.startLat, latVel: 0, speed: 0, lean: 0, steerVis: 0, wheelAngle: i * 0.7,
      alive: true, finished: false, finishTime: 0, finishOrder: 0, health: def.healthMax,
      crashTimer: 0, invuln: 0, respawns: 0, eliminated: false, bossRecallUsed: false,
      lightningRes: 0, lightningResT: 0, lightningSlowT: 0,
      boosting: false, nitroT: 0, nitroCd: 0, nitroKind: '',
      draftCharge: 0, draftT: 0, drafting: false,
      summonCount: 0, summonCd: 0, duelT: 0, wasAhead: false, reinforceT: 0, reinforceTarget: null, replyDelay: 0, replyTone: '',
      bubbleText: '', bubbleTone: '', bubbleT: 0, bubbleMaxT: 0, bubbleId: 0,
      cooldown: 0.8 + i * 0.13, stunT: 0, atk: null, attackAnim: null, blocking: false, hitFlinch: 0,
      hitByPlayerT: -99, hitByHuman: null, hitByHumanT: -99, atkSide: def.preferSide, poolPos: i, cruiseTimer: 0, tint: [1, 1, 1], _wreckSide: 1, telegraphSound: 0, envCd: 0,
    };
    G.ais.push(ai);
  }
}

function disposeAIMeshes(gl) {
  // AI rider meshes are owned by the per-map AI_MESH_CACHE and intentionally
  // persist across map switches (4 maps max). Logical AI state is replaced by
  // rebuildAIs() on every switch, so there is nothing to delete here.
  if (!gl) return;
  G.ais = [];
}

function humanBike(seat, idx) {
  const key = (seat || 0) + ':' + idx;
  if (!G.seatBikes[key]) {
    const pal = makeSeatPalette(seat || 0, BIKE_SPECS[idx]);
    G.seatBikes[key] = { parts: buildRacerMeshes(R.gl, pal), palette: pal };
  }
  return G.seatBikes[key];
}
function selectHumanBike(p, idx, silent) {
  idx = ((idx % BIKE_SPECS.length) + BIKE_SPECS.length) % BIKE_SPECS.length;
  const spec = BIKE_SPECS[idx];
  const built = (typeof MP !== 'undefined' && MP.active && p && p.isHuman) ? humanBike(p.seat || 0, idx) : G.playerBikes[idx];
  if (p === G.player) G.bikeIdx = idx;
  p.spec = spec; p.parts = built.parts; p.palette = built.palette; p.bikeIdx = idx;
  p.maxHealth = spec.health; p.health = spec.health; p.nitroMax = spec.nitroMax; p.nitro = spec.nitroMax * 0.7;
  if (!silent) { SFX.click(); if (p === G.player && typeof uiOnBikeChange === 'function') uiOnBikeChange(idx); }
}
function selectBike(idx, silent) {
  selectHumanBike(G.player, idx, silent);
}

function makeHuman(seat, name, bikeIdx) {
  const p = {
    isPlayer: false, isHuman: true, seat, name: name || ('宾客' + (seat + 1)), bikeIdx: 0, parts: null, palette: null, spec: null, scarfSlot: seat, seedPhase: 0.7 + seat * 1.3,
    z: START_Z, lat: 1.8, latVel: 0, speed: 0, lean: 0, steerVis: 0, wheelAngle: 0,
    alive: true, crashTimer: 0, invuln: 0, blocking: false, blockT: 0, parryLock: 0, guard: 100, guardMax: 100, guardRegenDelay: 0,
    attackAnim: null, attackCooldown: 0, hitFlinch: 0, combo: 0, comboTime: 0, maxCombo: 0,
    overdrive: 0, overdriveT: 0, nitro: 100, nitroMax: 100, health: 100, maxHealth: 100,
    boosting: false, _wasBoost: false, nearBoostT: 0, nearCd: [], tint: [1, 1, 1], _wreckSide: 1, lastHitBy: null,
    atk: null, stunT: 0, dmgMult: 1, tier: 0, boss: false, hitByHuman: null, hitByHumanT: -99,
    stats: freshStats(), score: freshScore(), nextSectorIdx: 0, finished: false, finishOrder: 0, finishTime: 0, placement: 13, rank: 13,
    input: null, connected: true, dropped: false,
    draftCharge: 0, draftT: 0, drafting: false, _draftFxT: 0, _wasDraft: false,
    itemSlot: null, shieldT: 0, weaponT: 0, weaponCharges: 0, ramT: 0, empSlowT: 0, pickedNodes: new Set(), _ramCd: new Map(),
    lightningRes: 0, lightningResT: 0, lightningSlowT: 0,
  };
  selectHumanBike(p, bikeIdx || 0, true);
  resetHumanForStart(p);
  return p;
}

function setupTraffic() {
  G.traffic = TRAFFIC_DEFS.map(def => ({ def, prevZ: def.z, curZ: def.z, lat: def.lat, wobble: 0, passed: false, awake: false, knockedT: 0 }));
  G.pickups = PICKUP_DEFS.map(pk => ({ ...pk, taken: false }));
  G.hazards = HAZARD_DEFS.map(h => ({ ...h, broken: false }));
}

function resetHumanForStart(p) {
  const spec = p.spec;
  p.z = START_Z; p.lat = 1.8 - (p.seat || 0) * 1.6; p.latVel = 0; p.speed = 0; p.lean = 0; p.steerVis = 0; p.wheelAngle = 0;
  p.alive = true; p.crashTimer = 0; p.invuln = 1.2; p.blocking = false; p.blockT = 0; p.parryLock = 0;
  p.guard = 100; p.guardMax = 100; p.guardRegenDelay = 0; p.attackAnim = null; p.attackCooldown = 0; p.hitFlinch = 0;
  p.combo = 0; p.comboTime = 0; p.maxCombo = 0; p.overdrive = 0; p.overdriveT = 0;
  p.atk = null; p.stunT = 0; p.hitByHuman = null; p.hitByHumanT = -99; p.dmgMult = 1;
  p.nitro = spec.nitroMax * 0.72; p.health = spec.health; p.maxHealth = spec.health;
  p.boosting = false; p._wasBoost = false; p.nearBoostT = 0; p.nearCd = []; p.tint = [1, 1, 1]; p._wreckSide = 1;
  p.input = null;
  p.draftCharge = 0; p.draftT = 0; p.drafting = false; p._draftFxT = 0; p._wasDraft = false;
  p._previewBoostT = 0; p._previewAuraT = 0;
  p.stats = freshStats(); p.score = freshScore();
  p.nextSectorIdx = 0; p.finished = false; p.finishOrder = 0; p.finishTime = 0; p.placement = 13; p.rank = 13;
  p.itemSlot = null; p.shieldT = 0; p.weaponT = 0; p.weaponCharges = 0; p.ramT = 0; p.empSlowT = 0;
  p.lightningRes = 0; p.lightningResT = 0; p.lightningSlowT = 0;
  p.pickedNodes = new Set(); p._ramCd = new Map();
}
function resetRacersForStart() {
  const humans = G.humans && G.humans.length ? G.humans : [G.player];
  for (const h of humans) resetHumanForStart(h);
  for (const ai of G.ais) {
    ai.z = ai.startZ; ai.lat = ai.startLat; ai.cruiseLat = ai.startLat; ai.latVel = 0; ai.speed = 0; ai.lean = 0; ai.steerVis = 0;
    ai.alive = true; ai.finished = false; ai.finishTime = 0; ai.finishOrder = 0; ai.health = ai.healthMax;
    ai.cooldown = 0.9 + ai.id * 0.11 + Math.random() * 0.4; ai.stunT = 0; ai.atk = null; ai.attackAnim = null;
    ai.blocking = false; ai.hitFlinch = 0; ai.hitByPlayerT = -99; ai.atkSide = ai.preferSide; ai.poolPos = ai.id; ai.cruiseTimer = 0; ai.envCd = 0;
    ai.tint = [1, 1, 1];
    ai.crashTimer = 0; ai.invuln = 0; ai.respawns = 0; ai.eliminated = false; ai.bossRecallUsed = false;
    ai.lightningRes = 0; ai.lightningResT = 0; ai.lightningSlowT = 0;
    ai.boosting = false; ai.nitroT = 0; ai.nitroCd = 0; ai.nitroKind = '';
    ai.draftCharge = 0; ai.draftT = 0; ai.drafting = false;
    ai.summonCount = 0; ai.summonCd = 0; ai.duelT = 0; ai.wasAhead = false; ai.reinforceT = 0; ai.reinforceTarget = null; ai.replyDelay = 0; ai.replyTone = '';
    ai.bubbleText = ''; ai.bubbleTone = ''; ai.bubbleT = 0; ai.bubbleMaxT = 0; ai.bubbleId = 0;
    ai._lastDialogue = '';
  }
  G.wrecks = []; PARTS.list.length = 0; SCARF.active.length = 0; SCARF.pool.forEach(s => s.used = false);
  G.activeAttackers = 0; G.finishOrder = 0; G.nextSectorIdx = 0;
  G.summonGlobalCd = 0; G.bossBountyClaimed = false; G.bubbleSeq = 0;
  bindStats(G.player);
}

function resetFX() {
  const f = G.fx;
  f.shake = 0; f.hitStop = 0; f.slowMo = 0; f.flash = 0; f.hitFlash = 0; f.glitch = 0; f.chroma = 0; f.letterbox = 0; f.fade = 0;
  f.damageFlash = 0; f.lightning = 0; f.lightningNext = 4; f.lightningPhase = 0; f.lightningTimer = 0; f.lightningSeed = 0; f.edgeScrapeT = 0; f.boostVis = 0; f.overdriveFlash = 0; f.fireworkT = 0; f.camKick = 0;
  f.shakeDx = 0; f.shakeDy = 0; f.shakeVx = 0; f.shakeVy = 0;
  if (f.lights) for (let i = 0; i < f.lights.length; i++) { const L = f.lights[i]; L.x = 0; L.y = 0; L.z = 0; L.r = 0; L.g = 0; L.b = 0; L.radius = 0; L.life = 0; L.maxLife = 0; L.age = 0; L.env = 0; }
  if (typeof fxResetRateAcc === 'function') fxResetRateAcc();
  if (typeof fxGroundSigilReset === 'function') fxGroundSigilReset();
  if (typeof fxShieldAuraReset === 'function') fxShieldAuraReset();
  if (typeof fxArcaneSigilReset === 'function') fxArcaneSigilReset();
}

function setupTitleScene() {
  G.state = 'title'; G.titleT = 0; G.raceTime = 0; G.finishT = 0; G.resultsT = 0;
  G.verdict = null; G.best = loadBestRecord();
  if (MP && !MP.active) { G.humans = [G.player]; G.player.isPlayer = true; G.player.seat = 0; G.player.scarfSlot = 0; G.player.name = '房主'; selectHumanBike(G.player, G.player.bikeIdx || 0, true); }
  resetRacersForStart();
  setupTraffic();
  resetFX();
  if (G.player) { G.player.invuln = 0; G.player.nitro = G.player.nitroMax; }
  bindStats(G.player);
  G.pausedFrom = null;
  if (typeof uiEnterTitle === 'function') uiEnterTitle();
}

function startRace() {
  SFX.init();
  if (MP.active && MP.role === 'host') { mpHostApplyNextMap(); mpHostApplyNextDifficulty(); mpHostPrepareStart(); }
  if (!MP.active) { G.humans = [G.player]; G.player.isPlayer = true; G.player.seat = 0; G.player.scarfSlot = 0; G.player.name = '房主'; }
  if (typeof achStartRun === 'function') achStartRun();
  G._achFinishDone = false; G._achSyncAcc = 0; G.newAchievements = [];
  if (!MP.active && typeof achGetEquipped === 'function') G.player.cosmetics = achGetEquipped();
  G.state = 'countdown'; G.countdownT = 0; G.countdownStep = 4; G.raceTime = 0;
  G.verdict = null;
  resetRacersForStart(); setupTraffic(); resetFX();
  G.camLat = 1.8; G.camDist = 6.5;
  SFX.setMusicMode('race');
  if (typeof uiEnterCountdown === 'function') uiEnterCountdown();
}

function returnToTitle() {
  SFX.setMusicMode('title');
  setupTitleScene();
}

// ---------------------------------------------------------------------------
// Player actions
// ---------------------------------------------------------------------------
function playerAttack(p, side) {
  if (!p) p = G.player;
  if (G.state !== 'race' || !p.alive || p.crashTimer > 0 || p.attackAnim || p.blocking) return;
  if (p.attackCooldown > 0) return;
  const isLeft = side < 0;
  // Gameplay class (weapon/light/heavy) and presentation kind (weaponSwingLeft/Right,
  // punch/kick) are carried separately. Legacy kind stays 'bat' for armed swings.
  const wst = heldWeaponState(p);
  const isArmed = wst.armed;
  if (isArmed) {
    const atkSet = wst.attackSet || ((typeof getWeaponAttackSet === 'function') ? getWeaponAttackSet(wst.cosmeticId) : null);
    const animKind = isLeft ? 'weaponSwingLeft' : 'weaponSwingRight';
    p.attackAnim = {
      kind: 'bat', attackClass: 'weapon', animKind,
      swingState: isLeft ? 'swingLeft' : 'swingRight',
      phase: 'windup', profile: atkSet.profile || atkSet.id, setId: atkSet.id, style: atkSet.style || 'bat',
      side, t: 0,
      dur: atkSet.dur, windup: atkSet.windup, hitAt: atkSet.hitAt,
      hitDone: false, upperBodyOnly: true,
      socket: isLeft ? 'handL' : 'handR', lunge: atkSet.lunge,
      pose: atkSet.pose,
    };
  } else {
    const attackClass = isLeft ? 'light' : 'heavy';
    const animKind = isLeft ? 'punch' : 'kick';
    p.attackAnim = {
      kind: animKind, attackClass, animKind,
      phase: 'windup', profile: isLeft ? 'fist_light' : 'kick_heavy',
      side, t: 0,
      dur: isLeft ? 0.42 : 0.60,
      windup: isLeft ? 0.055 : 0.10,
      hitAt: isLeft ? 0.105 : 0.16,
      hitDone: false, upperBodyOnly: false, socket: null,
    };
  }
  p.attackCooldown = 0.05;
  fxWeaponSlash(p, side, p.attackAnim.kind);
  if (p === G.player) SFX.swing(p.attackAnim.kind);
  // small forward lunge feel for kick / armed swing (armed stays +0.55)
  if (!isLeft || isArmed) p.speed = Math.min(p.speed + (isArmed ? 0.55 : 0.8), 100);
}

function resolvePlayerAttack(p, side, attackClass) {
  if (!p.alive || G.state !== 'race') return;
  bindStats(p);
  const cls = _normalizeAttackClass(attackClass);
  const over = p.overdriveT > 0;
  const wpn = (p.weaponCharges || 0) > 0;
  const heavyKind = cls === 'heavy' || cls === 'weapon';
  const reach = (heavyKind ? 3.25 : 3.0) + (over ? 0.45 : 0) + (wpn ? 0.75 : 0);
  const zReach = (heavyKind ? 2.95 : 2.75) + (over ? 0.25 : 0) + (wpn ? 0.55 : 0);
  let best = null, bestScore = 1e9;
  for (const ai of G.ais) {
    if (!ai.alive || ai.finished || ai.invuln > 0) continue;
    const dz = ai.z - p.z, dx = ai.lat - p.lat;
    if (Math.abs(dz) > zReach) continue;
    if (Math.abs(dx) > reach) continue;
    if (side < 0 && dx > 0.62) continue;
    if (side > 0 && dx < -0.62) continue;
    const s = Math.abs(dz) * 1.1 + Math.abs(dx) * 0.55 + (dx * side < 0 ? 1.2 : 0);
    if (s < bestScore) { bestScore = s; best = ai; }
  }
  for (const h of G.humans) {
    if (h === p || !h.alive || h.finished || h.crashTimer > 0) continue;
    const dz = h.z - p.z, dx = h.lat - p.lat;
    if (Math.abs(dz) > zReach || Math.abs(dx) > reach) continue;
    if (side < 0 && dx > 0.62) continue;
    if (side > 0 && dx < -0.62) continue;
    const s = Math.abs(dz) * 1.1 + Math.abs(dx) * 0.55 + (dx * side < 0 ? 1.2 : 0) + 0.2;
    if (s < bestScore) { bestScore = s; best = h; }
  }
  if (!best) {
    // Air swing: emit flourish (weapon preset only when armed)
    emitPlayerSlashFx(side, cls, p, null);
    return;
  }
  if (best.isHuman) hitHuman(p, best, side, cls, 1.0);
  else hitEnemy(p, best, side, cls, 1.0);
}

function hitHuman(attacker, target, side, attackClass, mult) {
  const cls = _normalizeAttackClass(attackClass);
  const over = attacker.overdriveT > 0;
  const weaponActive = attacker.isHuman && (attacker.weaponCharges || 0) > 0;
  const heavyKind = cls === 'heavy' || cls === 'weapon';
  let dmg = heavyKind ? 15.5 : 9.6;
  if (over) dmg *= 1.62;
  if (attacker.bikeIdx === 2) dmg *= 1.06;
  if (weaponActive) dmg *= 1.8;
  dmg *= mult;
  const kbBase = heavyKind ? 5.2 : 2.4;
  const pushBase = heavyKind ? 7.2 : 3.4;
  const legacyKind = _legacyKindOfClass(cls);
  const def = { dmg, kb: weaponActive ? kbBase * 1.45 : kbBase, push: weaponActive ? pushBase * 1.45 : pushBase, label: _playerAttackLabel(attacker, cls) };
  bindStats(attacker);
  const res = damageHuman(target, def, attacker, { dmg, kb: def.kb }, side);
  bindStats(attacker);
  if (res !== 'hit') {
    if (res === 'block' || res === 'parry') {
      mpHostEvent(attacker.seat, { e: 'blocked', who: attacker.seat, tgt: target.seat, kind: legacyKind, attackClass: cls, over, side, dmg: 0, z: target.z, lat: target.lat });
      if (attacker === G.player) { fxHitStop(0.03); fxShake(0.16); SFX.block(); }
    }
    return;
  }
  if (weaponActive) {
    attacker.weaponCharges = Math.max(0, attacker.weaponCharges - 1);
    if (attacker.weaponCharges <= 0) { attacker.weaponCharges = 0; attacker.weaponT = 0; }
    const wpx = centerX(target.z) - target.lat, wpy = roadY(target.z, target.lat) + 1.5, wpz = target.z + 0.5;
    _emitWeaponHitFx(wpx, wpy, wpz, side, attacker, target.speed, true);
  }
  attacker.combo = Math.min(99, attacker.combo + 1);
  attacker.comboTime = 3.3;
  if (attacker.combo > attacker.maxCombo) attacker.maxCombo = attacker.combo;
  if (attacker.combo > attacker.stats.maxCombo) attacker.stats.maxCombo = attacker.combo;
  const comboMult = 1 + Math.min(60, attacker.combo) * 0.11;
  const pts = Math.round((heavyKind ? 165 : 115) * comboMult * (over ? 2 : 1));
  statsAdd('hits');
  addScore('combat', pts);
  addNitro(heavyKind ? 4.8 : 3.6);
  addOverdrive(heavyKind ? 7.5 : 5.5);
  mpHostEvent(attacker.seat, { e: 'hit', who: attacker.seat, tgt: target.seat, kind: legacyKind, attackClass: cls, over, side, combo: attacker.combo, pts, dmg: Math.round(dmg), z: target.z, lat: target.lat });
  if (attacker === G.player) {
    combatHitFxAt(side, cls, over, target.z, target.lat, dmg, true, attacker);
    if (typeof achSyncRunStats === 'function') achSyncRunStats(G.player);
    comboMilestone(attacker.combo);
    uiPulseCombo();
  }
}

function hitEnemy(attacker, ai, side, attackClass, mult) {
  const p = attacker;
  if (ai.invuln > 0 || !ai.alive || ai.finished) return;
  bindStats(p);
  const cls = _normalizeAttackClass(attackClass);
  const legacyKind = _legacyKindOfClass(cls);
  const over = p.overdriveT > 0;
  // AI passive block
  const canBlock = ai.stunT <= 0 && !ai.atk && !ai.blockingBlockLock;
  if (canBlock && Math.random() < ai.blockChance * 0.85) {
    const wx = centerX(p.z) - p.lat, wy = roadY(p.z, p.lat) + 1.5, wz = p.z + 0.6;
    ai.blockingBlockLock = true;
    setTimeout(() => { ai.blockingBlockLock = false; }, 380);
    statsAdd('blockedHits');
    fxSparks(wx + side * 0.6, wy, wz, side, 0.4, 0.2, 14, [0.6, 0.85, 1.0], 11);
    fxGlow(wx + side * 0.7, wy, wz, 1.3, [0.3, 0.75, 1.0], 0.9, 0.16, { kind: 3 });
    if (p === G.player) { fxHitFlash(0.16); fxShake(0.25); fxHitStop(0.03); SFX.block(); }
    addScore('combat', 25);
    worldPop('格挡', wx, wy + 1.6, wz, 'block');
    mpHostEvent(p.seat, { e: 'blocked', who: p.seat, tgt: -1, kind: legacyKind, attackClass: cls, over, side, dmg: 0, z: ai.z, lat: ai.lat });
    return;
  }
  const heavyKind = cls === 'heavy' || cls === 'weapon';
  let baseDmg = heavyKind ? 15.5 : 9.6;
  if (over) baseDmg *= 1.62;
  if (attacker.bikeIdx === 2) baseDmg *= 1.06; // titan hits a little harder
  const weaponActive = p.isHuman && (p.weaponCharges || 0) > 0;
  if (weaponActive) baseDmg *= 1.8;
  let dmg = baseDmg * mult;
  // interrupt enemy attack unless hyper armor
  const hyper = ai.atk && ai.atk.def.hyper;
  ai.health -= dmg;
  ai.hitByPlayerT = G.raceTime;
  ai.hitByHuman = p; ai.hitByHumanT = G.raceTime;
  ai.hitFlinch = 1;
  p.hitFlinch = Math.max(p.hitFlinch, 0);
  const push = (heavyKind ? 7.2 : 3.4) * (weaponActive ? 1.45 : 1);
  ai.latVel += side * push;
  ai.z -= (heavyKind ? 0.85 : 0.35);
  if (!hyper) {
    if (ai.atk) clearAIAttack(ai);
    ai.stunT = Math.max(ai.stunT, heavyKind ? 0.68 : 0.46);
    interruptAINitro(ai);
  } else {
    ai.latVel += side * 1.5;
  }
  statsAdd('hits');
  // combo & score
  p.combo = Math.min(99, p.combo + 1);
  p.comboTime = 3.3;
  if (p.combo > p.maxCombo) p.maxCombo = p.combo;
  if (p.combo > G.stats.maxCombo) G.stats.maxCombo = p.combo;
  const comboMult = 1 + Math.min(60, p.combo) * 0.11;
  const pts = Math.round((heavyKind ? 165 : 115) * comboMult * (over ? 2 : 1));
  addScore('combat', pts);
  addNitro(heavyKind ? 4.8 : 3.6);
  addOverdrive(heavyKind ? 7.5 : 5.5);
  mpHostEvent(p.seat, { e: 'hit', who: p.seat, tgt: -1, kind: legacyKind, attackClass: cls, over, side, combo: p.combo, pts, dmg: Math.round(dmg), z: ai.z, lat: ai.lat });
  // FX (cosmetic combat preset modulates colours + adds flair; pure visual)
  const zMid = p.z + 0.8, latMid = p.lat + side * 1.2;
  const wx = centerX(zMid) - latMid, wy = roadY(zMid, latMid) + 1.5, wz = zMid;
  const combatCfg = _customCombatFx(p);
  const hitSpec = (combatCfg && combatCfg.layers) ? combatCfg : (heavyKind ? FX_HIT_HEAVY_SPEC : FX_HIT_LIGHT_SPEC);
  _fxOpts.heavy = heavyKind ? 1 : 0; _fxOpts.dt = 0; _fxOpts.scale = 1; _fxOpts.tierScale = 1;
  _fxOpts.dirX = side; _fxOpts.dirY = 0.25; _fxOpts.dirZ = 0.1;
  _fxOpts.personal = 0; _fxOpts.emit = 1;
  fxImpactEvent(hitSpec, wx, wy, wz, _fxOpts);
  if (weaponActive) {
    p.weaponCharges = Math.max(0, p.weaponCharges - 1);
    if (p.weaponCharges <= 0) { p.weaponCharges = 0; p.weaponT = 0; }
    _emitWeaponHitFx(wx, wy, wz, side, p, ai.speed, true);
  }
  if (p === G.player) {
    _fxOpts.personal = 1; _fxOpts.emit = 0;
    fxImpactEvent(hitSpec, wx, wy, wz, _fxOpts);
    _fxOpts.emit = 1;
    SFX.hit(legacyKind, over);
    if (typeof achSyncRunStats === 'function') achSyncRunStats(G.player);
  }
  worldPop(String(Math.round(dmg)), wx, wy + 1.1, wz, 'dmg' + (heavyKind ? ' kick' : ''));
  if (p === G.player) { comboMilestone(p.combo); uiPulseCombo(); }
  // death?
  if (ai.health <= 0) {
    knockOffAI(ai, 'player', side, p);
  }
}
function comboMilestone(c) {
  if (c === 5) { uiBanner('连击 ×5', '手感火热 · 伤害加成提升', 'combo'); SFX.combo(5); return true; }
  if (c === 10) { uiBanner('连击 ×10', '无人可挡 · 继续压上去!', 'combo'); SFX.combo(10); return true; }
  if (c === 18) { uiBanner('连击 ×18', '暴走时刻 · 全场为你让路!', 'combo'); SFX.combo(18); return true; }
  if (c > 18 && c % 8 === 0) { uiBanner('连击 ×' + c, mapComboSub(), 'combo'); SFX.combo(c); return true; }
  return false;
}
function statsAdd(key, n = 1) {
  if (G.statP && G.statP.stats && G.stats !== G.statP.stats) bindStats(G.statP);
  if (G.stats) G.stats[key] = (G.stats[key] || 0) + n;
}

function activateOverdrive(p) {
  if (!p) p = G.statP || G.player;
  if (p.overdriveT > 0 || G.state !== 'race' || !p.alive) return;
  bindStats(p);
  p.overdriveT = 7.5; p.overdrive = 100;
  statsAdd('overdrives');
  if (p === G.player) {
    if (typeof achSyncRunStats === 'function') achSyncRunStats(G.player);
    uiBanner('超频暴走', 'OVERDRIVE // 伤害 ×1.6 · 氮气减半 · 极速提升', 'overdrive');
    const auraFxP = _customAuraFx(p);
    const burstSpec = (auraFxP && auraFxP.layers) ? auraFxP : FX_OVERDRIVE_RINGS_SPEC;
    const ox = centerX(p.z) - p.lat, oy = roadY(p.z, p.lat) + 1.2, oz = p.z;
    _fxOpts.personal = 1; _fxOpts.emit = 0;
    fxImpactEvent(burstSpec, ox, oy, oz, _fxOpts);
    fxGlitch(0.42);
    _fxOpts.emit = 1;
    _overdriveBurstFx(p.z, p.lat, p);
    SFX.overdrive();
    addFeed('超频暴走 · OVERDRIVE', 'gold');
  }
  mpHostEvent(p.seat, { e: 'over', who: p.seat, tgt: p.seat, z: p.z, lat: p.lat });
  p._wasBoost = false;
}
function fxRingAtPlayer(size, color, alpha, life, grow, rider) {
  const p = rider || G.player; const x = centerX(p.z) - p.lat, y = roadY(p.z, p.lat) + 1.2, z = p.z;
  fxRing(x, y, z, size, color, alpha, life, grow);
  fxRing(x, y, z, size * 0.7, [1, 1, 1], alpha * 0.6, life * 0.9, grow * 0.8);
}
function fxBurstAtPlayer(count, color, speed, rider) {
  const p = rider || G.player; const x = centerX(p.z) - p.lat, y = roadY(p.z, p.lat) + 1.3, z = p.z;
  fxBurst(x, y, z, count, color, speed, { life: 0.8, up: 2.5 });
}
function fxStreamlineAt(rider) {
  const p = rider || G.player;
  const fx0 = centerX(p.z) - p.lat, fy0 = roadY(p.z, p.lat) + 1.2;
  // Screen-space tangent rotation computed without any per-call projection objects.
  xform4(G.camVP, fx0, fy0, p.z - 2.0, _fxProjA);
  xform4(G.camVP, fx0, fy0, p.z, _fxProjB);
  let rot = 0;
  if (_fxProjA[3] > 0.05 && _fxProjB[3] > 0.05) {
    const ia = 1 / _fxProjA[3], ib = 1 / _fxProjB[3];
    const sax = (_fxProjA[0] * ia * 0.5 + 0.5) * R.cssW, say = (0.5 - _fxProjA[1] * ia * 0.5) * R.cssH;
    const sbx = (_fxProjB[0] * ib * 0.5 + 0.5) * R.cssW, sby = (0.5 - _fxProjB[1] * ib * 0.5) * R.cssH;
    const sdx = sbx - sax, sdy = sby - say;
    if (Math.hypot(sdx, sdy) > 1) rot = Math.atan2(-sdx, -sdy);
  }
  _fxStreamOpts.heavy = 0; _fxStreamOpts.dt = 0; _fxStreamOpts.accSlot = 0;
  _fxStreamOpts.scale = 1; _fxStreamOpts.scaleY = 1; _fxStreamOpts.tierScale = 1;
  _fxStreamOpts.rateScale = 1; _fxStreamOpts.noSmoke = 0; _fxStreamOpts.rot = rot;
  _fxStreamOpts.dirX = centerXd(p.z); _fxStreamOpts.dirY = baseElevD(p.z); _fxStreamOpts.dirZ = 1;
  _fxStreamOpts.personal = 0; _fxStreamOpts.emit = 1;
  fxEmitLayered(FX_STREAMLINE_SPEC, fx0, fy0, p.z - 0.7, _fxStreamOpts);
}

// ---------------------------------------------------------------------------
// Cosmetic FX helpers (pure visual; never touch physics, hitboxes or stats)
// ---------------------------------------------------------------------------
function _riderCos(r) {
  if (!r) return null;
  if (typeof getRiderLoadout === 'function') {
    const ld = getRiderLoadout(r);
    if (ld) return ld;
  }
  return r.cosmetics || null;
}

// ---------------------------------------------------------------------------
// Single source of truth for the armed-weapon state.
// Gameplay gate is weaponCharges > 0. Only title / wardrobe try-on and the
// workbench PREVIEW stage are preview states where an equipped cosmetic weapon
// may be shown / test-swung with 0 charges. MP humans follow the same rule via
// their own weaponCharges / cosmetics loadout.
// ---------------------------------------------------------------------------
function heldWeaponState(r, out) {
  const st = out || {};
  const human = !!(r && r.isHuman);
  if (!human) {
    st.human = false; st.loadout = null; st.cosmeticId = null; st.item = null; st.itemName = null;
    st.preview = false; st.held = false; st.armed = false; st.meshKind = 'none';
    st.weaponId = 'wpn_none'; st.cosmeticFx = null; st.attackSet = null;
    return st;
  }
  const loadout = (typeof getRiderLoadout === 'function') ? getRiderLoadout(r) : (r.cosmetics || null);
  const wid = (loadout && loadout.weapon && loadout.weapon !== 'wpn_none') ? loadout.weapon : null;
  const item = (wid && typeof getCosmetic === 'function') ? getCosmetic(wid) : null;
  const preview = !!(typeof G !== 'undefined' && G && G.state === 'title') || !!(typeof PREVIEW !== 'undefined' && PREVIEW && PREVIEW.enabled);
  const held = (r.weaponCharges || 0) > 0;
  const armed = held || (preview && !!wid);
  st.human = true;
  st.loadout = loadout;
  st.cosmeticId = wid;
  st.item = item;
  st.itemName = item ? item.name : null;
  st.preview = preview;
  st.held = held;
  st.armed = armed;
  st.weaponId = wid || 'wpn_none';
  st.meshKind = armed ? (wid || 'bat_default') : 'none';
  st.cosmeticFx = (armed && wid && typeof getCosmeticFx === 'function') ? getCosmeticFx('weapon', wid) : null;
  st.attackSet = (typeof getWeaponAttackSet === 'function') ? getWeaponAttackSet(wid) : null;
  return st;
}

// Display name for the equipped weapon cosmetic (null for default / wpn_none).
function _weaponEquippedName(rider) {
  if (!rider) return null;
  const cos = _riderCos(rider);
  const wid = (cos && cos.weapon && cos.weapon !== 'wpn_none') ? cos.weapon : null;
  if (!wid) return null;
  const item = (typeof getCosmetic === 'function') ? getCosmetic(wid) : null;
  return item ? item.name : null;
}

// Decouple gameplay class from presentation pose kind. Legacy kind tags stay
// accepted (and are still written to attackAnim.kind for old probes / MP).
function _normalizeAttackClass(v) {
  if (v === 'weapon' || v === 'light' || v === 'heavy') return v;
  if (v === 'bat') return 'weapon';
  if (v === 'kick') return 'heavy';
  return 'light';
}
function _legacyKindOfClass(cls) {
  return cls === 'weapon' ? 'bat' : (cls === 'heavy' ? 'kick' : 'punch');
}
function _playerAttackLabel(attacker, attackClass) {
  const cls = _normalizeAttackClass(attackClass);
  if (cls === 'weapon') {
    const name = _weaponEquippedName(attacker);
    return (name || '棒球棒') + (name ? ' 横扫' : '横扫');
  }
  return cls === 'heavy' ? '右鞭腿' : '左勾拳';
}
function _attackPhaseOfAnim(a) {
  if (!a) return 'idle';
  const t = a.t || 0;
  if (t < (a.windup || 0)) return 'windup';
  const hitAt = a.hitAt != null ? a.hitAt : (a.dur || 0);
  if (t < hitAt) return 'active';
  if (t < (a.dur || 0)) return 'recovery';
  return 'idle';
}
function _weaponSwingStateOfAnim(a) {
  if (!a) return 'hold';
  const ak = a.animKind || a.kind;
  if (ak === 'weaponSwingLeft') return 'swingLeft';
  if (ak === 'weaponSwingRight') return 'swingRight';
  return ak || 'hold';
}
function _customCombatFx(riderOpt) {
  const cos = _riderCos(riderOpt);
  if (!cos || !cos.fxCombat || cos.fxCombat === 'combat_default') return null;
  const fx = (typeof getCosmeticFx === 'function') ? getCosmeticFx('fxCombat', cos.fxCombat) : null;
  return fx || null;
}
function _customAuraFx(riderOpt) {
  const cos = _riderCos(riderOpt);
  if (!cos || !cos.fxAura || cos.fxAura === 'aura_default') return null;
  const fx = (typeof getCosmeticFx === 'function') ? getCosmeticFx('fxAura', cos.fxAura) : null;
  return fx || null;
}
// Equipped cosmetic weapon slash preset (null for bare fists / default weapon /
// unarmed riders). Gated by the single armed state.
function _weaponFxPreset(rider) {
  const st = heldWeaponState(rider);
  if (!st.armed || !st.cosmeticId) return null;
  const fx = st.cosmeticFx || ((typeof getCosmeticFx === 'function') ? getCosmeticFx('weapon', st.cosmeticId) : null);
  return (fx && fx.layers) ? fx : null;
}
function _weaponFxPresetById(wid) {
  if (!wid || wid === 'wpn_none') return null;
  const fx = (typeof getCosmeticFx === 'function') ? getCosmeticFx('weapon', wid) : null;
  return (fx && fx.layers) ? fx : null;
}
// Continuous weapon-hold infuse spec tinted with the equipped weapon's own palette; built once
// per weapon id so the per-frame emission stays allocation-free.
const _weaponInfuseSpecs = new Map();
function _weaponInfuseSpecById(wid) {
  if (!wid || wid === 'wpn_none') return FX_WEAPON_INFUSE_SPEC;
  const cached = _weaponInfuseSpecs.get(wid);
  if (cached) return cached;
  const fx = (typeof getCosmeticFx === 'function') ? getCosmeticFx('weapon', wid) : null;
  if (!fx || !fx.rgb) return FX_WEAPON_INFUSE_SPEC;
  const a = fx.rgb.a, b = fx.rgb.b, c = fx.rgb.c || a;
  // Remap the hand-tuned magenta ramp brightness ratios onto the weapon palette
  // (core highlight b, primary a, ambient trail c), keeping the same HDR ceilings.
  const coreRamp = [
    [Math.min(2.2, 0.35 + b[0] * 1.6), Math.min(2.2, 0.35 + b[1] * 1.6), Math.min(2.2, 0.35 + b[2] * 1.6)],
    [Math.min(1.4, a[0] * 1.15), Math.min(1.4, a[1] * 1.15), Math.min(1.4, a[2] * 1.15)],
    [Math.min(0.45, c[0] * 0.34), Math.min(0.45, c[1] * 0.34), Math.min(0.45, c[2] * 0.34)],
  ];
  const secRamp = [
    [Math.min(1.35, 0.25 + b[0] * 0.9), Math.min(1.35, 0.25 + b[1] * 0.9), Math.min(1.35, 0.25 + b[2] * 0.9)],
    [Math.min(1.05, 0.1 + a[0] * 0.85), Math.min(1.05, 0.1 + a[1] * 0.85), Math.min(1.05, 0.1 + a[2] * 0.85)],
    [Math.min(0.32, c[0] * 0.24), Math.min(0.32, c[1] * 0.24), Math.min(0.32, c[2] * 0.24)],
  ];
  const ambRamp = [
    [a[0] * 0.42, a[1] * 0.42, a[2] * 0.42],
    [a[0] * 0.22, a[1] * 0.22, a[2] * 0.22],
    [c[0] * 0.09, c[1] * 0.09, c[2] * 0.09],
  ];
  const ramps = [coreRamp, secRamp, ambRamp];
  const base = FX_WEAPON_INFUSE_SPEC;
  const spec = {
    shape: base.shape,
    phases: base.phases,
    feedback: base.feedback,
    infuseId: 'weapon-infuse:' + wid,
    infuseStyle: fx.style || 'weapon',
    layers: base.layers.map((L, i) => Object.assign({}, L, { ramp: ramps[i] || L.ramp })),
  };
  _weaponInfuseSpecs.set(wid, spec);
  return spec;
}
function _weaponInfuseSpec(rider) {
  const st = heldWeaponState(rider);
  const wid = (st.armed && st.cosmeticId) ? st.cosmeticId : '';
  return _weaponInfuseSpecById(wid);
}
// Signature style flourishes shared by hits, parries, wreck wrecks and previews.
function _emitCombatFlair(wx, wy, wz, side, cfg, scale) {
  if (!cfg) return;
  const s = scale || 1;
  const style = cfg.style || '';
  const cA = cfg.rgb.a, cB = cfg.rgb.b, cC = cfg.rgb.c || cfg.rgb.a;
  if (style === 'thunder') {
    // electric bolt rings: jagged lightning arcs radiating from the impact
    const arcs = Math.max(2, Math.min(5, cfg.arcs || 3));
    for (let a = 0; a < arcs; a++) {
      const ang = (a / arcs) * TAU + Math.random() * 0.7;
      const len = (1.2 + Math.random() * 0.8) * s;
      const steps = 4;
      let px = wx, py = wy, pz = wz;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const nx = wx + Math.cos(ang) * len * t + (Math.random() - 0.5) * 0.45;
        const ny = wy + Math.sin(ang * 1.3) * len * 0.35 * t + (Math.random() - 0.5) * 0.45;
        const nz = wz + Math.sin(ang) * len * t * 0.75 + (Math.random() - 0.5) * 0.45;
        const dx = nx - px, dy = ny - py, dz = nz - pz;
        const segLen = Math.hypot(dx, dy, dz) || 0.01;
        const col = (k % 2 === 0) ? cB : (a % 2 === 0 ? cA : cC);
        pSpawn((px + nx) * 0.5, (py + ny) * 0.5, (pz + nz) * 0.5, dx * 1.6, dy * 1.6, dz * 1.6,
          0.14 + Math.random() * 0.12, 0.06, Math.min(1.5, segLen * 1.1),
          col[0] * 2.6, col[1] * 2.6, col[2] * 2.6, 1, 1, { drag: 0.8, fadePow: 1.1 });
        if (k === steps) fxGlow(nx, ny, nz, 0.85 * s, cB, 0.8, 0.16, { kind: 3, rotVel: 5, endScale: 0.5 });
        px = nx; py = ny; pz = nz;
      }
    }
    fxRing(wx, wy, wz, 0.8 * s, cC, 0.85, 0.26, 22 * s, 2, { rotVel: 5 });
  } else if (style === 'lotus') {
    // petal sparks curling outward
    const petals = Math.max(3, Math.min(8, cfg.petals || 5));
    for (let p = 0; p < petals; p++) {
      const ang = (p / petals) * TAU + Math.random() * 0.35;
      for (let k = 0; k < 2; k++) {
        const col = k === 0 ? cA : cB;
        const sp = (7.5 + Math.random() * 5.0) * s;
        const up = 2.2 + Math.random() * 2.6;
        pSpawn(wx + Math.cos(ang) * 0.18, wy + Math.sin(ang * 0.9) * 0.15, wz + Math.sin(ang) * 0.18,
          Math.cos(ang) * sp, up, Math.sin(ang) * sp * 0.85,
          0.42 + Math.random() * 0.3, 0.16, 0.52 + Math.random() * 0.22,
          col[0] * 2.3, col[1] * 2.3, col[2] * 2.3, 0.95, 3,
          { drag: 1.9, gravity: 5.0, fadePow: 1.2, rotVel: randRange(Math.random, -7, 7), endScale: 0.6 });
      }
    }
    fxRing(wx, wy, wz, 0.86 * s, cA, 0.85, 0.38, 27 * s, 2, { rotVel: 1.5 });
    fxRing(wx, wy, wz, 0.64 * s, cB, 0.8, 0.34, 21 * s, 2, { rotVel: -1.5 });
  } else if (style === 'goldStamp') {
    // dazzling gold star burst: radial rays + star flare + sparkles
    const rays = 8;
    for (let i = 0; i < rays; i++) {
      const ang = (i / rays) * TAU;
      const sp = (9.5 + Math.random() * 4.5) * s;
      const col = (i % 2 === 0) ? cA : cB;
      pSpawn(wx, wy, wz, Math.cos(ang) * sp, Math.sin(ang * 1.2) * sp * 0.45 + 1.2, Math.sin(ang) * sp * 0.85,
        0.3 + Math.random() * 0.24, 0.12, (0.9 + Math.random() * 0.45) * (cfg.sparkLen || 1.2) * s,
        col[0] * 2.5, col[1] * 2.5, col[2] * 2.5, 1, 1, { drag: 1.4, gravity: 5.0, fadePow: 1.1 });
    }
    fxGlow(wx, wy, wz, 2.4 * s, cB, 0.88, 0.24, { kind: 3, rotVel: 4, endScale: 0.5 });
    fxGlow(wx, wy, wz, 1.3 * s, cA, 0.85, 0.2, { kind: 0, rotVel: 2, endScale: 0.6 });
    fxRing(wx, wy, wz, 0.82 * s, cB, 0.85, 0.32, 24 * s, 2, { rotVel: 2 });
    fxRing(wx, wy, wz, 0.5 * s, [1, 0.98, 0.85], 0.7, 0.24, 16 * s, 2, { rotVel: -2 });
  } else if (style === 'abyssTide') {
    // teal-indigo vortex rings + orbiting swirl
    for (let i = 0; i < 3; i++) {
      const col = i === 0 ? cA : (i === 1 ? cC : cB);
      const sz = (0.86 - i * 0.16) * s;
      const dir = i % 2 === 0 ? 1 : -1;
      fxRing(wx, wy + i * 0.08, wz, sz, col, 0.85 - i * 0.08, 0.34 + i * 0.04, (24 - i * 5) * s, 2, { rotVel: 6.5 * dir });
    }
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * TAU + Math.random() * 0.2;
      const rad = 0.25 + Math.random() * 0.35;
      const tx = -Math.sin(ang) * (7.0 + Math.random() * 3.5);
      const tz = Math.cos(ang) * (6.0 + Math.random() * 3.0);
      const col = (i % 2 === 0) ? cA : cC;
      pSpawn(wx + Math.cos(ang) * rad, wy + (Math.random() - 0.3) * 0.5, wz + Math.sin(ang) * rad,
        tx, 1.6 + Math.random() * 2.2, tz,
        0.32 + Math.random() * 0.22, 0.10, 0.38 + Math.random() * 0.2,
        col[0] * 2.2, col[1] * 2.2, col[2] * 2.2, 0.95, 1,
        { drag: 1.1, gravity: 2.2, fadePow: 1.2 });
    }
  } else if (style === 'hellShatter') {
    // dark-crimson shockwaves + molten star-shard rain + dark arcs
    fxRing(wx, wy, wz, 0.72 * s, cC, 0.68, 0.32, 20 * s, 2, { rotVel: 1.6 });
    fxRing(wx, wy, wz, 0.58 * s, cA, 0.65, 0.3, 16 * s, 2, { rotVel: -1.6 });
    fxRing(wx, wy, wz, 0.42 * s, cB, 0.58, 0.26, 12 * s, 2, { rotVel: 2.4 });
    const shards = Math.max(4, Math.min(10, cfg.shards || 6));
    for (let i = 0; i < shards; i++) {
      const ang = Math.random() * TAU;
      const sp = 5.0 + Math.random() * 5.5;
      const up = 4.5 + Math.random() * 4.5; // molten shard rain: launch up then fall
      const col = (i % 3 === 0) ? cC : ((i % 2 === 0) ? cB : cA);
      pSpawn(wx + Math.cos(ang) * 0.2, wy + 0.1, wz + Math.sin(ang) * 0.2,
        Math.cos(ang) * sp, up, Math.sin(ang) * sp * 0.8,
        0.6 + Math.random() * 0.4, 0.095, 0.46 + Math.random() * 0.26,
        col[0] * 1.9, col[1] * 1.9, col[2] * 1.9, 1, 1,
        { drag: 1.15, gravity: 17, fadePow: 1.1, rotVel: randRange(Math.random, -8, 8) });
    }
    const arcs = Math.max(1, Math.min(4, cfg.arcs || 2));
    for (let a = 0; a < arcs; a++) {
      const ang = Math.random() * TAU;
      let px = wx, py = wy, pz = wz;
      for (let k = 1; k <= 3; k++) {
        const t = k / 3;
        const nx = wx + Math.cos(ang) * 1.6 * t + (Math.random() - 0.5) * 0.4;
        const ny = wy + Math.sin(ang * 1.5) * 0.5 * t + (Math.random() - 0.5) * 0.4 + t * 0.25;
        const nz = wz + Math.sin(ang) * 1.4 * t + (Math.random() - 0.5) * 0.4;
        const dx = nx - px, dy = ny - py, dz = nz - pz;
        const segLen = Math.hypot(dx, dy, dz) || 0.01;
        const col = (k % 2 === 0) ? cB : cA;
        pSpawn((px + nx) * 0.5, (py + ny) * 0.5, (pz + nz) * 0.5, dx * 1.5, dy * 1.5, dz * 1.5,
          0.15 + Math.random() * 0.1, 0.06, Math.min(1.4, segLen * 1.1),
          col[0] * 2.6, col[1] * 2.6, col[2] * 2.6, 1, 1, { drag: 0.9, fadePow: 1.1 });
        px = nx; py = ny; pz = nz;
      }
    }
  }
}
function _emitCombatParticles(wx, wy, wz, side, kind, over, cfg) {
  const cls = _normalizeAttackClass(kind);
  const isHeavy = cls === 'heavy' || cls === 'weapon';
  const spec = (cfg && cfg.layers) ? cfg : (isHeavy ? FX_HIT_HEAVY_SPEC : FX_HIT_LIGHT_SPEC);
  _fxOpts.heavy = isHeavy ? 1 : 0; _fxOpts.dt = 0; _fxOpts.scale = 1; _fxOpts.tierScale = 1;
  _fxOpts.dirX = side; _fxOpts.dirY = 0.25; _fxOpts.dirZ = 0.1;
  _fxOpts.personal = 0; _fxOpts.emit = 1;
  fxEmitLayered(spec, wx, wy, wz, _fxOpts);
}
function _emitParryParticles(wx, wy, wz, side, cfg) {
  const spec = (cfg && cfg.layers) ? cfg : FX_PARRY_SPEC;
  _fxOpts.heavy = 0; _fxOpts.dt = 0; _fxOpts.scale = 1; _fxOpts.tierScale = 1;
  _fxOpts.dirX = side; _fxOpts.dirY = 0.2; _fxOpts.dirZ = 0.1;
  _fxOpts.personal = 0; _fxOpts.emit = 1;
  fxEmitLayered(spec, wx, wy, wz, _fxOpts);
}
function _overdriveBurstFx(z, lat, riderOpt) {
  const auraFx = _customAuraFx(riderOpt);
  const bx = centerX(z) - lat, by = roadY(z, lat) + 1.2, bz = z;
  const burstSpec = (auraFx && auraFx.layers) ? auraFx : FX_OVERDRIVE_RINGS_SPEC;
  _fxOpts.heavy = 1; _fxOpts.dt = 0; _fxOpts.scale = 1; _fxOpts.tierScale = 1;
  _fxOpts.dirX = 0; _fxOpts.dirY = 0; _fxOpts.dirZ = 0; _fxOpts.personal = 0; _fxOpts.emit = 1;
  _fxOpts.accSlot = (((riderOpt && riderOpt.seat) || (G.player && G.player.seat) || 0) & 3) * 6 + 2;
  fxImpactEvent(burstSpec, bx, by, bz, _fxOpts);
}

// Presentation-only hit feedback shared by the authority (local hits) and guest event handlers.
function combatHitFxAt(side, kind, over, z, lat, dmg, personal, riderOpt) {
  side = side < 0 ? -1 : 1;
  const cls = _normalizeAttackClass(kind);
  const heavyKind = cls === 'heavy' || cls === 'weapon';
  const zMid = z + 0.5, latMid = lat + side * 0.9;
  const wx = centerX(zMid) - latMid, wy = roadY(zMid, latMid) + 1.5, wz = zMid;
  const cfg = _customCombatFx(riderOpt);
  const spec = (cfg && cfg.layers) ? cfg : (heavyKind ? FX_HIT_HEAVY_SPEC : FX_HIT_LIGHT_SPEC);
  _fxOpts.heavy = heavyKind ? 1 : 0; _fxOpts.dt = 0; _fxOpts.scale = 1; _fxOpts.tierScale = 1;
  _fxOpts.dirX = side; _fxOpts.dirY = 0.25; _fxOpts.dirZ = 0.1;
  _fxOpts.personal = personal ? 1 : 0; _fxOpts.emit = 1;
  fxImpactEvent(spec, wx, wy, wz, _fxOpts);
  if (personal) {
    SFX.hit(_legacyKindOfClass(cls), !!over);
    worldPop(String(Math.max(1, Math.round(dmg || 0))), wx, wy + 1.1, wz, 'dmg' + (heavyKind ? ' kick' : ''));
  }
}
function hurtFxAt(side, z, lat, dmg, heavy, personal) {
  side = side < 0 ? -1 : 1;
  const wx = centerX(z) - lat, wy = roadY(z, lat) + 1.5, wz = z + 0.5;
  fxImpactSpecId(heavy ? 'fx.combat.hurt-heavy' : 'fx.combat.hurt', wx, wy, wz, personal);
  if (personal) {
    fxGlitch(heavy ? 0.36 : 0.15);
    G.fx.damageFlash = 1;
    SFX.hitPlayer(heavy);
    worldPop('-' + Math.round(dmg || 0), wx, wy + 1.4, wz, 'hurt');
  }
}
function guardFxAt(side, z, lat, dmg, personal) {
  side = side < 0 ? -1 : 1;
  const wx = centerX(z) - lat, wy = roadY(z, lat) + 1.5, wz = z + 0.5;
  fxImpactSpecId('fx.combat.block', wx, wy, wz, personal);
  if (personal) {
    SFX.block();
    worldPop('格挡 -' + Math.round(dmg || 0), wx, wy + 1.4, wz, 'block');
  }
}
function parryFxAt(side, z, lat, pts, name, personal, riderOpt) {
  side = side < 0 ? -1 : 1;
  const wx = centerX(z) - lat, wy = roadY(z, lat) + 1.5, wz = z + 0.5;
  const cfg = _customCombatFx(riderOpt);
  const pspec = (cfg && cfg.layers) ? cfg : FX_PARRY_SPEC;
  _fxOpts.heavy = 0; _fxOpts.dt = 0; _fxOpts.scale = 1; _fxOpts.tierScale = 1;
  _fxOpts.dirX = side; _fxOpts.dirY = 0.2; _fxOpts.dirZ = 0.1;
  _fxOpts.personal = personal ? 1 : 0; _fxOpts.emit = 0;
  fxImpactEvent(FX_PARRY_SPEC, wx, wy, wz, _fxOpts);
  _fxOpts.emit = 1; _fxOpts.personal = 0;
  fxEmitLayered(pspec, wx, wy, wz, _fxOpts);
  if (personal) {
    SFX.parry();
    worldPop('完美招架 +' + (pts || 0), wx, wy + 1.7, wz, 'parry');
    addFeed('完美招架 · ' + (name || '对手'), 'cyan');
    uiPulseCombo();
  }
}
function wreckFxAt(tier, boss, z, lat, riderOpt) {
  const wx = centerX(z) - lat, wy = roadY(z, lat) + 1.5, wz = z;
  const sc = (boss ? 1.28 : 1.0) + (tier >= 3 ? 0.12 : 0);
  _fxOpts.heavy = 0; _fxOpts.dt = 0; _fxOpts.scale = sc; _fxOpts.tierScale = 1;
  _fxOpts.dirX = 0; _fxOpts.dirY = 0.2; _fxOpts.dirZ = 0; _fxOpts.personal = 0; _fxOpts.emit = 1;
  fxImpactEvent(FX_WRECK_SPEC, wx, wy, wz, _fxOpts);
  const cfg = _customCombatFx(riderOpt);
  if (cfg) _emitCombatFlair(wx, wy, wz, 1, cfg, 1.15);
}
function fxInView(z, lat, maxDepth) {
  if (!G.camVP) return true;
  const s = projectToScreen(G.camVP, centerX(z) - lat, roadY(z, lat) + 1.2, z, R.cssW, R.cssH);
  return s.visible && s.depth <= (maxDepth || 75) && s.x >= -30 && s.x <= R.cssW + 30 && s.y >= -20 && s.y <= R.cssH + 20;
}

// ---------------------------------------------------------------------------
// Damage & crashes
// ---------------------------------------------------------------------------
function damageHuman(target, def, attacker, hit, side) {
  const p = target, ai = attacker;
  bindStats(p);
  if (p.invuln > 0 || p.crashTimer > 0 || !p.alive) return 'invuln';
  const armor = p.spec.armor;
  let dmg = hit.dmg * ai.dmgMult * armor;
  const wx = centerX(p.z) - p.lat, wy = roadY(p.z, p.lat) + 1.5, wz = p.z + 0.5;
  // energy shield absorbs one incoming hit entirely
  if (p.shieldT > 0) {
    breakShield(p, '抵挡敌方攻击', wx, wy, wz);
    return 'shield';
  }
  // blocking / perfect parry
  if (p.blocking && p.guard > 1) {
    const perfect = p.parryLock <= 0 && p.blockT > 0.015 && p.blockT < 0.24;
    if (perfect) {
      statsAdd('parries');
      p.combo = Math.min(99, p.combo + 1); p.comboTime = 3.2; if (p.combo > p.maxCombo) p.maxCombo = p.combo; if (p.combo > G.stats.maxCombo) G.stats.maxCombo = p.combo;
      const pts = Math.round(280 * (1 + p.combo * 0.1));
      addScore('style', pts); addOverdrive(17); addNitro(8);
      p.guard = Math.max(0, p.guard - 8); p.parryLock = 0.35; p.blockT = 0.5;
      // stun & counter damage to attacker
      const aSide = ai.atk ? ai.atk.side : side;
      if (ai.atk) clearAIAttack(ai);
      ai.stunT = Math.max(ai.stunT, 1.35 + ai.tier * 0.06);
      ai.hitFlinch = 1;
      if (!ai.isHuman) interruptAINitro(ai);
      ai.latVel += aSide * 4.5; ai.z -= 0.5;
      ai.health -= 10 + (ai.boss ? 4 : 0) * 1.0;
      const parryCfg = _customCombatFx(p);
      const parrySpec = (parryCfg && parryCfg.layers) ? parryCfg : FX_PARRY_SPEC;
      _fxOpts.heavy = 0; _fxOpts.dt = 0; _fxOpts.scale = 1; _fxOpts.tierScale = 1;
      _fxOpts.dirX = aSide; _fxOpts.dirY = 0.2; _fxOpts.dirZ = 0.1;
      _fxOpts.personal = p === G.player ? 1 : 0; _fxOpts.emit = 0;
      fxImpactEvent(FX_PARRY_SPEC, wx, wy, wz, _fxOpts);
      _fxOpts.emit = 1; _fxOpts.personal = 0;
      fxEmitLayered(parrySpec, wx, wy, wz, _fxOpts);
      worldPop('完美招架 +' + pts, wx, wy + 1.7, wz, 'parry');
      if (p === G.player) {
        SFX.parry();
        addFeed('完美招架 · ' + ai.name, 'cyan');
        uiPulseCombo();
        if (typeof achSyncRunStats === 'function') achSyncRunStats(G.player);
      }
      if (ai.isHuman) { if (ai.health <= 0) { ai.health = 0; playerCrash(ai, '招架反震'); } }
      else if (ai.health <= 0) knockOffAI(ai, 'parry', aSide, p);
      mpHostEvent(p.seat, { e: 'parry', who: ai.isHuman ? ai.seat : -1, tgt: p.seat, side: aSide, kind: def.kind, pts, combo: p.combo, name: ai.name, z: p.z, lat: p.lat });
      bindStats(p);
      return 'parry';
    }
    // normal block
    dmg *= 0.22;
    p.health -= dmg;
    p.guard = Math.max(0, p.guard - (16 + hit.dmg * 0.45));
    p.parryLock = 0.45; p.blockT = 0.6;
    p.latVel -= side * (2.2 + (def.push ? def.push * 0.25 : 0));
    p.speed = Math.max(16, p.speed * 0.92);
    fxImpactSpecId('fx.combat.block', wx, wy, wz, p === G.player);
    if (p === G.player) { SFX.block(); }
    worldPop('格挡 -' + Math.round(dmg), wx, wy + 1.4, wz, 'block');
    if (p.health <= 0) { p.health = 0; playerCrash(p, '被 ' + ai.name + ' 击倒'); }
    mpHostEvent(p.seat, { e: 'block', who: ai.isHuman ? ai.seat : -1, tgt: p.seat, side, kind: def.kind, dmg: Math.round(dmg), name: ai.name, z: p.z, lat: p.lat });
    return 'block';
  }
  // clean hit
  p.health -= dmg;
  statsAdd('damageTaken', dmg);
  p.combo = 0; p.comboTime = 0;
  p.hitFlinch = 1;
  p.overdrive = Math.max(0, p.overdrive - 7);
  const push = def.push ? def.push * 0.8 : (2.6 + hit.kb * 0.38);
  p.latVel += side * push;
  p.speed = Math.max(12, p.speed - hit.dmg * 0.68 - hit.kb * 0.42);
  if (ai.atk) ai.atk.hitDoneFx = true;
  fxImpactSpecId(def.dmg >= 14 ? 'fx.combat.hurt-heavy' : 'fx.combat.hurt', wx, wy, wz, p === G.player);
  if (p === G.player) {
    fxGlitch(def.dmg >= 14 ? 0.36 : 0.15);
    G.fx.damageFlash = 1;
    SFX.hitPlayer(def.dmg >= 14);
    addFeed(ai.name + ' · ' + def.label + ' 命中 你', 'bad');
  }
  worldPop('-' + Math.round(dmg), wx, wy + 1.4, wz, 'hurt');
  if (p.health <= 0) { p.health = 0; playerCrash(p, '被 ' + ai.name + ' 击倒'); }
  mpHostEvent(p.seat, { e: 'hurt', who: ai.isHuman ? ai.seat : -1, tgt: p.seat, d: Math.round(dmg), heavy: def.dmg >= 14, side, kind: def.kind, label: def.label, attackerName: ai.name, z: p.z, lat: p.lat });
  return 'hit';
}

function playerCrash(p, reason, fromTraffic) {
  bindStats(p);
  if (G.state !== 'race' || p.crashTimer > 0 || !p.alive) return;
  if (p.invuln > 0.6 && !fromTraffic) return;
  p.crashTimer = 1.9;
  p.alive = false;
  statsAdd('crashes');
  if (G._crashLog) G._crashLog.push({ t: +G.raceTime.toFixed(1), z: Math.round(p.z), lat: +p.lat.toFixed(1), lv: +(p.latVel || 0).toFixed(1), reason, hp: Math.round(p.health), bot: G._bot ? { tg: +G._bot.target.toFixed(1), lat: +G._bot.lat.toFixed(1), z: Math.round(G._bot.z) } : null, trafficNear: G.traffic.filter(c => Math.abs(c.curZ - p.z) < 24).map(c => [Math.round(c.curZ), +c.lat.toFixed(1), c.def.type]), hazNear: G.hazards.filter(h => Math.abs(h.z - p.z) < 24).map(h => [Math.round(h.z), +h.lat.toFixed(1)]) });
  if (fromTraffic) { p.health -= 16 * p.spec.armor; statsAdd('damageTaken', 16 * p.spec.armor); }
  p.combo = 0; p.comboTime = 0; p.overdriveT = 0; p.overdrive = Math.min(p.overdrive, 25);
  p.ramT = 0; p.shieldT = 0; p.empSlowT = 0; p.lightningSlowT = 0;
  p.attackAnim = null; p.blocking = false; p.boosting = false; p._wasBoost = false; p.nearBoostT = 0;
  p.draftCharge = 0; p.draftT = 0; p.drafting = false; p._wasDraft = false;
  p.latVel = 0; p._wreckSide = (Math.random() < 0.5 ? 1 : -1);
  spawnWreck(p);
  p.speed = 0;
  const x = centerX(p.z) - p.lat, y = roadY(p.z, p.lat) + 1.2, z = p.z;
  fxImpactSpecId('fx.crash.player-wreck', x, y, z, p === G.player);
  worldPop('翻车', x, y + 2.2, z, 'bigbad');
  if (p === G.player) {
    fxGlitch(0.42); fxSlowMo(0.6); fxFlash(0.06);
    SFX.crash();
    addFeed('翻车 · ' + reason, 'bad');
  }
  if (p.health < 0) p.health = 0;
  mpHostEvent(p.seat, { e: 'crash', who: p.seat, tgt: p.seat, reason, z: p.z, lat: p.lat });
}

function respawnPlayer(p) {
  bindStats(p);
  p.alive = true; p.crashTimer = 0; p.invuln = 2.4; p.speed = 23; p.lat = clamp(p.lat, -6.2, 6.2); p.latVel = 0;
  p.attackAnim = null; p.attackCooldown = 0; p.blocking = false; p.blockT = 0; p.parryLock = 0; p.guard = p.guardMax;
  p.hitFlinch = 0; p.combo = 0; p.comboTime = 0; p.overdrive = 0; p.overdriveT = 0;
  p.ramT = 0; p.empSlowT = 0; p.lightningSlowT = 0;
  p.health = Math.max(p.health, p.maxHealth * 0.36);
  if (p.health > p.maxHealth) p.health = p.maxHealth;
  fxInvulnFx(p);
  if (p === G.player) {
    fxFlash(0.16);
    uiBanner('重新上车', 'KEEP RIDING // 无敌 2 秒', 'small');
    addFeed('重新上车 · 继续暴走', 'info');
    SFX.respawn();
  }
  mpHostEvent(p.seat, { e: 'respawn', who: p.seat, tgt: p.seat, z: p.z, lat: p.lat });
}
function fxInvulnFx(rider) {
  const p = rider || G.player; const x = centerX(p.z) - p.lat, y = roadY(p.z, p.lat) + 1.2, z = p.z;
  fxRing(x, y, z, 0.8, [0.3, 0.9, 1.0], 0.9, 0.4, 26);
  fxBurst(x, y, z, 12, [0.3, 0.85, 1.0], 10, { life: 0.5 });
}

// One-hit energy shield: absorbs an impact/attack, grants brief mercy invulnerability.
function breakShield(p, reason, x, y, z) {
  if (!p || !(p.shieldT > 0)) return;
  bindStats(p);
  p.shieldT = 0;
  p.invuln = Math.max(p.invuln, 0.85);
  p.speed = Math.max(p.speed * 0.72, 22);
  addScore('style', 90);
  const sx = typeof x === 'number' ? x : centerX(p.z) - p.lat;
  const sy = typeof y === 'number' ? y : roadY(p.z, p.lat) + 1.2;
  const sz = typeof z === 'number' ? z : p.z;
  _fxShieldBreakOpts.heavy = 0; _fxShieldBreakOpts.dt = 0; _fxShieldBreakOpts.accSlot = 0;
  _fxShieldBreakOpts.scale = 1; _fxShieldBreakOpts.scaleY = 1; _fxShieldBreakOpts.tierScale = 1;
  _fxShieldBreakOpts.rateScale = 1; _fxShieldBreakOpts.noSmoke = 0; _fxShieldBreakOpts.rot = 0;
  _fxShieldBreakOpts.dirX = 0; _fxShieldBreakOpts.dirY = 0.3; _fxShieldBreakOpts.dirZ = 0;
  _fxShieldBreakOpts.personal = 0; _fxShieldBreakOpts.emit = 1;
  _fxShieldBreakOpts.owner = 0; _fxShieldBreakOpts.ownerRoom = 0;
  fxImpactEvent(FX_SHIELD_BREAK_SPEC, sx, sy, sz, _fxShieldBreakOpts);
  worldPop('护盾抵挡', sx, sy + 1.6, sz, 'shield');
  if (p === G.player) {
    SFX.shieldBreak();
    addFeed('能量护盾 · ' + reason, 'cyan');
    fxShake(0.45);
    fxFlash(0.14);
  }
  mpHostEvent(p.seat, { e: 'shieldBreak', who: p.seat, tgt: p.seat, reason, z: p.z, lat: p.lat });
}

function edgeScrape(p, side, dt) {
  if (!p) p = G.player;
  const x = centerX(p.z) - p.lat, y = roadY(p.z, p.lat) + 0.45, z = p.z - 0.2;
  G.fx.edgeScrapeT -= dt;
  p.speed = Math.max(10, p.speed - 22 * dt);
  if (G.fx.edgeScrapeT <= 0) {
    G.fx.edgeScrapeT = 0.035;
    fxSparks(x - side * 0.35, y, z, -side * 0.6, 0.4, -0.4, 5, [1.0, 0.62, 0.22], 9, { gravity: 12 });
    fxSmoke(x, y + 0.2, z, 1, [0.25, 0.2, 0.3], 0.5, 2);
    if (p === G.player) { fxShake(0.14); SFX.scrape(); }
  }
}

// ---------------------------------------------------------------------------
// Knock-offs & wrecks
// ---------------------------------------------------------------------------
function spawnWreck(r) {
  if (!r.parts) return;
  const b = m4.create();
  roadBasis(r.z, r.lat, 0.55, r.lean || 0, b);
  const x = b[12], y = b[13], z = b[14];
  const fx0 = b[8], fy0 = b[9], fz0 = b[10], rx0 = b[0], rz0 = b[2];
  const fwd = r.speed || 0, dir = r._wreckSide || 1;
  const vx = fx0 * fwd * 0.5 + rx0 * dir * 8.2;
  const vz = fz0 * fwd * 0.5 + rz0 * dir * 8.2;
  const w = {
    parts: r.parts, x, y, z, vx, vy: 3.4 + Math.random() * 2.4, vz,
    rx: 0, ry: 0, rz: 0, vrx: randRange(Math.random, -5.5, 5.5), vry: randRange(Math.random, -3.5, 3.5), vrz: randRange(Math.random, -6.5, 6.5),
    wheelAngle: r.wheelAngle || 0, t: 0, maxT: 4.2,
    x2: x, y2: y + 1.3, z2: z, vx2: vx + rx0 * dir * 4.0, vy2: 5.2 + Math.random() * 2.2, vz2: vz * 0.9,
    rr1: Math.random() * 2, rr2: Math.random() * 2, vrr1: randRange(Math.random, -8, 8), vrr2: randRange(Math.random, -7, 7),
    riderFly: 1, sparkT: 0, smokeT: 0, glowCd: 0,
  };
  G.wrecks.push(w);
  return w;
}
function updateWrecks(dt) {
  const list = G.wrecks;
  for (let i = list.length - 1; i >= 0; i--) {
    const w = list[i];
    w.t += dt;
    if (w.t > w.maxT) { list[i] = list[list.length - 1]; list.pop(); continue; }
    // bike body physics
    w.vy -= 26 * dt;
    w.x += w.vx * dt; w.y += w.vy * dt; w.z += w.vz * dt;
    const gy = baseElev(w.z) + 0.42;
    if (w.y < gy) {
      w.y = gy;
      if (w.vy < -2.5) { w.vy = -w.vy * 0.34; w.vrx += randRange(Math.random, -2, 2); }
      else w.vy = 0;
      const fr = Math.max(0, 1 - 2.6 * dt);
      w.vx *= fr; w.vz *= fr; w.vrx *= fr; w.vry *= fr; w.vrz *= fr;
    }
    w.rx += w.vrx * dt; w.ry += w.vry * dt; w.rz += w.vrz * dt;
    if (w.y <= gy + 0.02) { w.rx = damp(w.rx, 0, 3, dt); w.rz = damp(w.rz, 0, 3, dt); }
    w.wheelAngle -= w.vx * 0.5 * dt;
    // ragdoll physics
    w.vy2 -= 24 * dt;
    w.x2 += w.vx2 * dt; w.y2 += w.vy2 * dt; w.z2 += w.vz2 * dt;
    const gy2 = baseElev(w.z2) + 0.5;
    if (w.y2 < gy2) {
      w.y2 = gy2;
      if (w.vy2 < -2) w.vy2 = -w.vy2 * 0.3; else w.vy2 = 0;
      const fr = Math.max(0, 1 - 3.2 * dt);
      w.vx2 *= fr; w.vz2 *= fr; w.vrr1 *= fr; w.vrr2 *= fr;
    }
    w.rr1 += w.vrr1 * dt; w.rr2 += w.vrr2 * dt;
    w.riderFly = Math.max(0, w.riderFly - dt * 0.35);
    // FX emitted from wreck
    w.sparkT -= dt; w.smokeT -= dt; w.glowCd -= dt;
    if (w.t < 1.6 && w.sparkT <= 0) {
      w.sparkT = 0.07;
      fxSparks(w.x, w.y, w.z, -w.vx * 0.05, 0.3, -w.vz * 0.08, 3, [1.0, 0.58, 0.2], 8);
    }
    if (w.t < 1.8 && w.smokeT <= 0) {
      w.smokeT = 0.12;
      fxSmoke(w.x, w.y + 0.3, w.z, 2, [0.2, 0.16, 0.32], 0.9, 3);
    }
    if (w.t < 0.7 && w.glowCd <= 0) {
      w.glowCd = 0.05;
      fxGlow(w.x, w.y + 0.3, w.z, 2.2, [1.0, 0.4, 0.12], 0.7, 0.1, { kind: 5 });
    }
  }
}

function knockOffAI(ai, cause, side, creditHuman) {
  if (!ai.alive || ai.finished) return;
  const tier = ai.tier;
  const firstBossDown = !!(ai.boss && !G.bossBountyClaimed);
  clearAIAttack(ai);
  ai.alive = false; ai.blocking = false; ai.stunT = 0; ai.hitFlinch = 0;
  ai.lightningSlowT = 0;
  const canRespawn = (ai.respawns || 0) < maxRespawnsForAI(ai);
  let eliminatedNow = false;
  if (canRespawn) {
    ai.crashTimer = 2.4 + Math.random() * 0.4;
    ai.eliminated = false;
  } else {
    ai.crashTimer = 0;
    ai.eliminated = true;
    eliminatedNow = true;
  }
  ai.invuln = 0;
  ai.draftCharge = 0; ai.draftT = 0; ai.drafting = false;
  ai.reinforceT = 0; ai.replyDelay = 0;
  ai.bubbleT = 0; ai.bubbleMaxT = 0; ai.bubbleText = ''; ai.bubbleTone = '';
  interruptAINitro(ai, 3.0);
  ai._wreckSide = side || ai.preferSide || 1;
  spawnWreck(ai);
  const wx = centerX(ai.z) - ai.lat, wy = roadY(ai.z, ai.lat) + 1.5, wz = ai.z;
  wreckFxAt(tier, ai.boss, ai.z, ai.lat, creditHuman);
  let credited = false, actor = null;
  if (cause === 'player' || cause === 'parry') { actor = creditHuman || ai.hitByHuman || null; credited = !!actor; }
  else if (ai.hitByHuman && G.raceTime - ai.hitByHumanT < 4.5) { actor = ai.hitByHuman; credited = true; }
  const actorLocal = credited && actor === G.player;
  const nearLocal = fxInView(ai.z, ai.lat, 60);
  if (eliminatedNow) {
    worldPop('永久淘汰', wx, wy + 3.0, wz, 'kill');
    if (actorLocal || nearLocal) addFeed('永久淘汰 · ' + ai.name, tier >= 3 ? 'gold' : 'good');
  }
  if (actorLocal) {
    fxHitStop(tier >= 3 ? 0.14 : 0.09);
    fxShake(tier >= 3 ? 1.0 : 0.7); fxHitFlash(tier >= 3 ? 0.32 : 0.26); fxGlitch(tier >= 3 ? 0.5 : 0.34); fxChroma(0.74);
    fxCameraKick(tier >= 3 ? 0.7 : 0.45);
    SFX.takedown(tier, ai.boss);
  } else if (nearLocal) {
    fxShake(tier >= 3 ? 0.25 : 0.15);
    SFX.takedown(tier, ai.boss);
  }
  if (credited) {
    const p = actor;
    bindStats(p);
    statsAdd('takedowns');
    let bonusCombo = 2;
    if (cause === 'traffic' || cause === 'hazard') bonusCombo = 3;
    p.combo = Math.min(99, p.combo + bonusCombo); p.comboTime = 3.6;
    if (p.combo > p.maxCombo) p.maxCombo = p.combo;
    if (p.combo > G.stats.maxCombo) G.stats.maxCombo = p.combo;
    const over = p.overdriveT > 0 ? 2 : 1;
    let pts = Math.round((560 + tier * 330) * (1 + Math.min(60, p.combo) * 0.1) * over);
    let label = '击飞 · ' + ai.name;
    if (cause === 'traffic' || cause === 'hazard') { label = '借刀杀人 · ' + ai.name; pts = Math.round(pts * 1.25); }
    addScore('combat', pts);
    addNitro(12); addOverdrive(15);
    mpHostEvent(p.seat, { e: 'takedown', who: p.seat, tgt: -1, tier, boss: ai.boss, name: ai.name, credited: true, cause: cause || 'player', pts, label, combo: p.combo, firstBossDown, z: ai.z, lat: ai.lat });
    p.health = Math.min(p.maxHealth, p.health + 4);
    if (actorLocal || nearLocal) addFeed(label + '  +' + fmtNum(pts), tier >= 3 ? 'gold' : 'good');
    worldPop('击飞 +' + fmtNum(pts), wx, wy + 2.4, wz, 'kill');
    if (actorLocal) uiPulseCombo();
    if (ai.boss && firstBossDown) {
      G.bossBountyClaimed = true;
      G.stats.bossDefeated = true;
      addScore('combat', 2200);
      if (actorLocal || nearLocal) {
        fxRingAtPlayer(3.2, [1.0, 0.6, 0.2], 0.95, 0.8, 50, p);
        fxBurst(wx, wy, wz, 38, [1.0, 0.72, 0.25], 24, { life: 1.2, up: 5 });
      }
      if (actorLocal) {
        uiBanner(ai.name + ' · 陨落', mapBossSub(), 'boss');
        fxFlash(0.32); fxGlitch(0.8); fxChroma(1.0); fxSlowMo(0.9); fxShake(1.3); fxHitStop(0.18);
        addFeed(ai.name + '陨落  +2,200', 'boss');
        SFX.bossDown();
      }
    }
  } else {
    if (ai.boss) {
      if (nearLocal) addFeed('翻车 · ' + ai.name, 'info');
    } else if (nearLocal) {
      addFeed('出局 · ' + ai.name, 'info');
    }
    mpHostEvent(-1, { e: 'takedown', who: -1, tgt: -1, tier, boss: ai.boss, name: ai.name, credited: false, cause: cause || 'player', pts: 0, firstBossDown: false, z: ai.z, lat: ai.lat });
  }
  if (credited && ai.tier >= 3 && !ai.boss) { bindStats(actor); addOverdrive(4); }
  if (creditHuman === G.player) {
    if (ai.boss && typeof achRecordEvent === 'function') achRecordEvent('boss_ko', { mapId: activeMapId });
    if (cause === 'parry' && typeof achRecordEvent === 'function') achRecordEvent('parry_ko');
    if (typeof achSyncRunStats === 'function') achSyncRunStats(G.player);
  }
}

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------
function setAIAttack(ai, defKey, target) {
  const def = ATTACK_DEFS[defKey];
  const p = target || nearestHumanTo(ai);
  let side = Math.abs(p.lat - ai.lat) > 0.65 ? sign(p.lat - ai.lat) : ai.preferSide;
  const gap = def.weaponArc ? 2.3 : 2.0;
  let wantLat = p.lat - side * gap;
  if (wantLat < -6.9 || wantLat > 6.9) { side = -side; wantLat = clamp(p.lat - side * gap, -6.9, 6.9); }
  ai.atkSide = side;
  const wf = 1.12 - ai.tier * 0.055;
  const windupT = def.windup * wf + (def.hyper ? 0.12 : 0);
  const hitGap = (def.hitGap || 0) * wf;
  const hitTimes = def.hits.map((_, i) => windupT + i * hitGap);
  const dur = Math.max(def.dur * (0.9 + wf * 0.1), hitTimes[hitTimes.length - 1] + 0.3);
  ai.atk = { key: defKey, def, side, t: 0, windupT, hitTimes, dur, nextHit: 0, missAwarded: false, target: p };
  ai.attackAnim = { kind: def.kind, side, t: 0, dur, windup: windupT };
  ai.stunT = 0;
  G.activeAttackers++;
  if (p === G.player || fxInView(ai.z, ai.lat, 50)) {
    if (def.dmg >= 15 || ai.boss) {
      SFX.warn(side, def.dmg >= 21 || def.hyper);
    } else {
      SFX.enemyWindup(side);
    }
  }
  mpHostEvent(p.seat, { e: 'windup', who: -1, tgt: p.seat, side, heavy: def.dmg >= 15 || ai.boss, urgent: def.dmg >= 21 || def.hyper, kind: def.kind, boss: ai.boss, z: ai.z, lat: ai.lat });
  // telegraph flash glint at enemy
  const x = centerX(ai.z) - ai.lat, y = roadY(ai.z, ai.lat) + 1.9, z = ai.z;
  fxGlow(x, y, z, def.weaponArc ? 1.6 : 1.0, def.color || ai.palette.accent, 0.75, Math.min(0.4, windupT * 0.8), { kind: 3, rotVel: 2.5, endScale: 0.4 });
}
function clearAIAttack(ai) {
  if (ai.atk) { G.activeAttackers = Math.max(0, G.activeAttackers - 1); }
  ai.atk = null; ai.attackAnim = null;
}
function pickAIAttack(ai, target) {
  const pool = STYLE_POOLS[ai.style] || STYLE_POOLS.punch;
  if (ai.style === 'boss') {
    // boss gets angrier when wounded / when player is in overdrive
    if (ai.health < ai.maxHealth * 0.45 && Math.random() < 0.42) return 'bossFury';
    const tgt = target || nearestHumanTo(ai);
    if (tgt && tgt.overdriveT > 0 && Math.random() < 0.3) return 'bossRush';
  }
  for (let n = 0; n < 3; n++) {
    const key = pool[ai.poolPos % pool.length];
    ai.poolPos++;
    // don't repeat hyper heavy immediately twice
    if (ai.lastAtkKey === key && (key === 'bossFury' || key === 'slam' || key === 'combo' || key === 'kickCombo')) continue;
    ai.lastAtkKey = key;
    return key;
  }
  return pool[0];
}

function resolveAIAttackHit(ai, def, hit, side) {
  const a = ai.atk;
  const p = (a && a.target && a.target.alive && !a.target.finished && a.target.crashTimer <= 0) ? a.target : nearestHumanTo(ai);
  bindStats(p);
  const dz = p.z - ai.z, dx = p.lat - ai.lat;
  const weaponReach = def.range + (def.weaponArc ? 0.45 : 0.25);
  const valid = p.alive && p.crashTimer <= 0 && Math.abs(dz) <= def.range && dx * side > 0.02 && Math.abs(dx) <= weaponReach;
  if (valid) {
    // slash FX at player before/after result
    emitAISlashFx(ai, def, side);
    const res = damageHuman(p, def, ai, hit, side);
    if (res === 'parry') return 'parry';
    return res;
  }
  // miss
  emitAISlashFx(ai, def, side);
  if (!a.missAwarded && p.alive && p.crashTimer <= 0 && Math.abs(dz) < 5.2 && Math.abs(dx) < 5.2) {
    a.missAwarded = true;
    addScore('style', 85);
    addOverdrive(3.5);
    statsAdd('nearMisses');
    const wx = centerX(p.z) - p.lat, wy = roadY(p.z, p.lat) + 2.0, wz = p.z;
    worldPop('闪避 +85', wx, wy, wz, 'dodge');
    if (p === G.player) SFX.whoosh();
    mpHostEvent(p.seat, { e: 'near', who: -1, tgt: p.seat, dodge: 85, text: '闪避 +85', z: p.z, lat: p.lat });
  }
  return 'miss';
}

// Shared forward carrier velocity for a rider at world z (matches nitro plume inheritance):
// keeps weapon slashes/hit flares travelling with the bike instead of smearing behind it.
function _riderCarryVel(z, speed, out) {
  const yaw = Math.atan(centerXd(z));
  const sp = speed || 0;
  out[0] = Math.sin(yaw) * sp;
  out[1] = Math.cos(yaw) * sp;
}
const _riderCarry = [0, 0];

// Weapon-hit flare (sparks + glow + ring): palette follows the equipped cosmetic weapon and
// every element inherits the struck target's forward speed so the burst stays with the hit.
// Unarmed riders emit nothing; hit path passes forceArmed because the final blow decrements
// weaponCharges to 0 before this call.
function _emitWeaponHitFx(wx, wy, wz, side, attacker, targetSpeed, forceArmed) {
  const st = heldWeaponState(attacker);
  if (!forceArmed && !st.armed) return;
  const wid = st.cosmeticId || null;
  const wFx = wid ? _weaponFxPresetById(wid) : null;
  const cA = (wFx && wFx.rgb) ? wFx.rgb.a : _FX_WEAPON_HIT_A;
  const cB = (wFx && wFx.rgb) ? wFx.rgb.b : _FX_WEAPON_HIT_B;
  const cGlow = (wFx && wFx.rgb) ? wFx.rgb.a : _FX_WEAPON_HIT_GLOW;
  _riderCarryVel(wz, targetSpeed, _riderCarry);
  const vx = _riderCarry[0], vz = _riderCarry[1];
  fxSparks(wx, wy, wz, side, 0.4, 0.2, 24, cA, 17, { vx, vz });
  fxSparks(wx, wy, wz, side * 0.3, 0.6, 0.2, 12, cB, 13, { vx, vz });
  fxGlow(wx, wy, wz, 2.1, cGlow, 0.85, 0.2, { kind: 3, rotVel: 5, vx, vz });
  fxRing(wx, wy, wz, 0.72, cGlow, 0.82, 0.28, 23, 2, { vx, vz });
}

function emitPlayerSlashFx(side, kind, p, target) {
  if (!p) return;
  const cls = _normalizeAttackClass(kind);
  const wst = heldWeaponState(p);
  const wantsWeapon = cls === 'weapon';
  // Unarmed: a weapon air-swing request emits nothing (ordinary punch/kick air swings
  // still emit the generic FX_AIR_SWING_SPEC path below).
  if (wantsWeapon && !wst.armed) return;
  const s = side < 0 ? -1 : 1;
  const isBat = wantsWeapon;
  const z = p.z + (isBat ? 0.65 : 0.35), lat = p.lat + s * (isBat ? 1.45 : 1.15);
  const x = centerX(z) - lat, y = roadY(z, lat) + 1.45;
  // Equipped cosmetic weapons replace the generic air-swing flourish with their own preset.
  const wFx = (wantsWeapon && wst.cosmeticId && wst.cosmeticFx && wst.cosmeticFx.layers) ? wst.cosmeticFx : null;
  const spec = wFx || FX_AIR_SWING_SPEC;
  const frozenPreview = typeof PREVIEW !== 'undefined' && PREVIEW.enabled && PREVIEW.simFrozen;
  const carrySpeed = frozenPreview ? 0 : (p.speed || 0);
  _riderCarryVel(p.z, carrySpeed, _riderCarry);
  _fxSlashOpts.heavy = 0; _fxSlashOpts.dt = 0;
  _fxSlashOpts.scale = isBat ? 1.15 : 0.85; _fxSlashOpts.tierScale = 1;
  _fxSlashOpts.dirX = s * 0.85; _fxSlashOpts.dirY = 0.25; _fxSlashOpts.dirZ = isBat ? -0.3 : 0.35;
  _fxSlashOpts.velX = _riderCarry[0]; _fxSlashOpts.velY = 0; _fxSlashOpts.velZ = _riderCarry[1];
  _fxSlashOpts.personal = 0; _fxSlashOpts.emit = 1;
  fxEmitLayered(spec, x, y, z, _fxSlashOpts);
}

function emitAISlashFx(ai, def, side) {
  const col = def.color || ai.palette.accent;
  if (def.kind === 'weapon' || def.kind === 'boss' || def.kind === 'slam') {
    // sweeping arc streak — inherit the AI rider's forward speed so the arc stays on the attacker
    const cx = centerX(ai.z) - ai.lat, cy = roadY(ai.z, ai.lat) + 1.35, cz = ai.z;
    const R = def.range * 0.72;
    const n = def.hyper || def.kind === 'boss' ? 10 : 6;
    const frozenPreview = typeof PREVIEW !== 'undefined' && PREVIEW.enabled && PREVIEW.simFrozen;
    _riderCarryVel(ai.z, frozenPreview ? 0 : (ai.speed || 0), _riderCarry);
    const cvx = _riderCarry[0], cvz = _riderCarry[1];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const latOff = side * lerp(0.6, R + 0.4, t);
      const zOff = lerp(0.9, -0.5, t) + Math.sin(t * 3.14) * 0.7;
      const x = cx - latOff, y = cy + Math.sin(t * 3.14) * 0.25, z = cz + zOff;
      pSpawn(x, y, z, side * 12 * (0.4 + t) + cvx, 1.5, -4 + (1 - t) * 5 + cvz, 0.24 + 0.08 * t, 0.11, 0.75, col[0] * 2.6, col[1] * 2.6, col[2] * 2.6, 1, 1, { fadePow: 1.1, drag: 2.0 });
    }
    fxGlow(cx - side * R * 0.5, cy + 0.2, cz + 0.5, def.hyper ? 2.6 : 1.9, col, 0.75, 0.18, { kind: 3, rotVel: 4, vx: cvx, vz: cvz });
    fxRing(cx - side * R * 0.6, cy, cz + 0.4, 0.7, col, 0.7, 0.3, 19, 2, { vx: cvx, vz: cvz });
    if (def.hyper) {
      fxBurst(cx - side * R * 0.5, cy, cz + 0.6, 22, [1.0, 0.35, 0.08], 14, { life: 0.6, up: 2, vx: cvx, vz: cvz });
      if (fxInView(ai.z, ai.lat, 50)) fxShake(0.6);
    }
  } else if (def.kind === 'kick') {
    const cx = centerX(ai.z) - ai.lat - side * 1.6, cy = roadY(ai.z, ai.lat) + 1.5, cz = ai.z + 0.2;
    fxGlow(cx, cy, cz, 1.2, col, 0.55, 0.16, { kind: 2, rotVel: 4 });
    fxSparks(cx, cy, cz, side, 0.1, 0, 4, col, 6);
  } else {
    const cx = centerX(ai.z) - ai.lat - side * 1.5, cy = roadY(ai.z, ai.lat) + 1.5, cz = ai.z + 0.3;
    fxGlow(cx, cy, cz, 0.9, col, 0.45, 0.13, { kind: 2, rotVel: 5 });
  }
}

// Vivid cosmetic weapon slash arc (pure visual — never affects hitboxes/damage).
// Gated by heldWeaponState: unarmed riders emit no weapon cue; title / workbench
// preview may emit with weaponCharges === 0 when a cosmetic weapon is equipped.
function fxWeaponSlash(rider, side, kind) {
  if (!rider) return;
  const st = heldWeaponState(rider);
  if (!st.armed || !st.cosmeticId) return;
  const slashFx = st.cosmeticFx || ((typeof getCosmeticFx === 'function') ? getCosmeticFx('weapon', st.cosmeticId) : null);
  const spec = (slashFx && slashFx.layers) ? slashFx : FX_SLASH_FALLBACK_SPEC;
  const s = side < 0 ? -1 : 1;
  const arcLen = slashFx && Number.isFinite(slashFx.arcLength) ? slashFx.arcLength : 1.0;
  const arcW = slashFx && Number.isFinite(slashFx.arcWidth) ? slashFx.arcWidth : 1.0;
  const midZ = rider.z + 1.0;
  const midLat = rider.lat + s * (0.85 + 1.9 * arcLen * 0.35);
  const mx = centerX(midZ) - midLat, my = roadY(midZ, midLat) + 1.55, mz = midZ;
  const frozenPreview = typeof PREVIEW !== 'undefined' && PREVIEW.enabled && PREVIEW.simFrozen;
  const carrySpeed = frozenPreview ? 0 : (rider.speed || 0);
  _riderCarryVel(rider.z, carrySpeed, _riderCarry);
  _fxSlashOpts.heavy = 0; _fxSlashOpts.dt = 0;
  _fxSlashOpts.scale = Math.max(0.85, Math.min(1.35, (arcLen + arcW) * 0.5));
  _fxSlashOpts.tierScale = 1;
  _fxSlashOpts.dirX = s * 0.85; _fxSlashOpts.dirY = 0.25; _fxSlashOpts.dirZ = -0.35;
  _fxSlashOpts.velX = _riderCarry[0]; _fxSlashOpts.velY = 0; _fxSlashOpts.velZ = _riderCarry[1];
  _fxSlashOpts.personal = 0; _fxSlashOpts.emit = 1;
  fxEmitLayered(spec, mx, my, mz, _fxSlashOpts);
}

// Machine-readable weapon look + FX + animation/socket state for previews & probes.
function debugWeaponFxState(rider) {
  if (!rider) return null;
  const st = heldWeaponState(rider);
  const armed = st.armed;
  const wid = armed ? st.cosmeticId : null;
  const wFx = (armed && wid && st.cosmeticFx && st.cosmeticFx.layers) ? st.cosmeticFx : null;
  const item = (wid && typeof getCosmetic === 'function') ? getCosmetic(wid) : null;
  const equippedItem = (st.cosmeticId && typeof getCosmetic === 'function') ? getCosmetic(st.cosmeticId) : null;
  const hasBat = st.held;
  const hitA = (wFx && wFx.rgb) ? wFx.rgb.a : _FX_WEAPON_HIT_A;
  const hitB = (wFx && wFx.rgb) ? wFx.rgb.b : _FX_WEAPON_HIT_B;
  const infuseSpec = (armed && wid) ? _weaponInfuseSpecById(wid) : FX_WEAPON_INFUSE_SPEC;
  const anim = rider.attackAnim || null;
  const animKind = anim ? (anim.animKind || anim.kind) : (armed ? 'weaponHold' : 'idle');
  const atkCls = anim ? _normalizeAttackClass(anim.attackClass || anim.kind) : (armed ? 'weapon' : 'unarmed');
  const atkSet = (typeof getWeaponAttackSet === 'function') ? getWeaponAttackSet(st.cosmeticId) : null;
  const profile = (anim && anim.profile) ? anim.profile : ((armed && atkSet) ? (atkSet.profile || atkSet.id) : 'unarmed');
  const style = (anim && anim.style) ? anim.style : ((armed && atkSet) ? atkSet.style : 'unarmed');
  const socketName = armed ? ((anim && anim.socket) || ((typeof gripSocketForWeaponState === 'function') ? gripSocketForWeaponState(st, anim) : 'handR')) : null;
  const upperBodyOnly = anim ? !!(anim.upperBodyOnly || atkCls === 'weapon') : armed;
  const phase = anim ? (anim.phase || _attackPhaseOfAnim(anim)) : 'idle';
  const swingState = anim ? (anim.swingState || _weaponSwingStateOfAnim(anim)) : (armed ? 'hold' : 'idle');
  const legMode = (!upperBodyOnly && animKind === 'kick') ? 'kick' : 'ride';
  const sockL = (typeof GRIP_SOCKETS !== 'undefined') ? GRIP_SOCKETS.handL : null;
  const sockR = (typeof GRIP_SOCKETS !== 'undefined') ? GRIP_SOCKETS.handR : null;
  const sockState = (s) => s ? {
    name: s.name, arm: s.arm, side: s.side,
    pos: s.pos.slice(), meshShift: s.meshShift.slice(), batPos: s.batPos.slice(),
    active: socketName === s.name,
  } : null;
  return {
    weaponId: st.cosmeticId || 'wpn_none',
    equipped: !!st.cosmeticId,
    hasPickupWeapon: hasBat,
    weaponCharges: rider.weaponCharges || 0,
    weaponT: rider.weaponT || 0,
    held: st.held,
    preview: st.preview,
    armed,
    hasWeaponMesh: armed,
    attackClass: atkCls,
    animKind,
    upperBodyOnly: !!upperBodyOnly,
    appearance: {
      mesh: armed ? (wid || 'bat_default') : 'none',
      usesCosmeticMesh: !!(armed && wid),
      legacyBatTransform: !!(armed && !wid),
      itemName: armed ? (item ? item.name : '棒球棒') : '徒手',
      equippedItemName: equippedItem ? equippedItem.name : null,
      materialSwatch: (item && item.swatch) ? item.swatch.slice() : null,
      meshScale: (item && Number.isFinite(item.meshScale)) ? item.meshScale : null,
      meshEmis: (item && Number.isFinite(item.meshEmis)) ? item.meshEmis : (armed ? 1.1 : 1.0),
    },
    fx: {
      slash: {
        preset: wFx ? 'weapon:' + wid : 'fx.weapon.air-swing',
        id: wFx ? wFx.id : 'fx.weapon.air-swing',
        style: wFx ? wFx.style : 'default',
        shape: wFx ? wFx.shape : 'sharp',
        colors: wFx ? wFx.colors : null,
      },
      infuse: {
        preset: wFx ? infuseSpec.infuseId : 'fx.weapon.infuse',
        id: wFx ? infuseSpec.infuseId : 'fx.weapon.infuse',
        style: wFx ? infuseSpec.infuseStyle : 'default',
        colors: wFx ? wFx.colors : { a: '#ff47db', b: '#ff47db', c: '#ff47db' },
      },
      hit: {
        preset: wFx ? 'weapon-hit:' + wid : 'weapon-hit:default',
        style: wFx ? wFx.style : 'default',
        primary: [hitA[0], hitA[1], hitA[2]],
        secondary: [hitB[0], hitB[1], hitB[2]],
      },
    },
    attack: {
      profile,
      profileId: (armed && atkSet) ? (atkSet.profile || atkSet.id) : ((anim && anim.profile) || 'unarmed'),
      setId: (anim && anim.setId) || ((armed && atkSet) ? atkSet.id : null),
      style,
      animKind,
      attackClass: atkCls,
      side: anim ? anim.side : 0,
      state: swingState,
      phase,
      socket: socketName,
      upperBodyOnly: !!upperBodyOnly,
      legs: legMode,
      windup: anim ? anim.windup : ((armed && atkSet) ? atkSet.windup : null),
      hitAt: anim ? anim.hitAt : ((armed && atkSet) ? atkSet.hitAt : null),
      dur: anim ? anim.dur : ((armed && atkSet) ? atkSet.dur : null),
      lunge: (anim && Number.isFinite(anim.lunge)) ? anim.lunge : ((armed && atkSet) ? atkSet.lunge : null),
      hitDone: anim ? !!anim.hitDone : false,
      label: anim ? _playerAttackLabel(rider, atkCls) : null,
      pose: (anim && anim.pose) ? Object.assign({}, anim.pose) : ((armed && atkSet && atkSet.pose) ? Object.assign({}, atkSet.pose) : null),
    },
    attackSet: (armed && atkSet) ? {
      id: atkSet.id, profile: atkSet.profile || atkSet.id, style: atkSet.style,
      windup: atkSet.windup, hitAt: atkSet.hitAt, dur: atkSet.dur, lunge: atkSet.lunge,
      upperBodyOnly: !!atkSet.upperBodyOnly, pose: Object.assign({}, atkSet.pose || {}),
    } : null,
    sockets: {
      left: sockState(sockL),
      right: sockState(sockR),
      active: socketName,
    },
  };
}

// Reusable scratch buffers for AI lane sensing: collect nearby hazards/traffic
// once per call instead of rescanning both lists for every candidate lane.
const _NEAR_B_CAP = 64;
const _nearB_z = new Float64Array(_NEAR_B_CAP);
const _nearB_lat = new Float64Array(_NEAR_B_CAP);
const _nearB_clr = new Float64Array(_NEAR_B_CAP); // base half-width (without pad)
const _nearB_kind = new Uint8Array(_NEAR_B_CAP); // 0 = hazard, 1 = traffic
let _nearB_n = 0;
const _candLats = new Float64Array(11);

function _collectNearBlockers(ai, horizon) {
  _nearB_n = 0;
  const zMin = ai.z - 6;
  const zMax = ai.z + horizon + 2;
  const hazards = G.hazards, traffic = G.traffic;
  for (let i = 0; i < hazards.length && _nearB_n < _NEAR_B_CAP; i++) {
    const h = hazards[i];
    if (h.broken) continue;
    if (h.z < zMin || h.z > zMax) continue;
    const n = _nearB_n;
    _nearB_z[n] = h.z; _nearB_lat[n] = h.lat; _nearB_clr[n] = h.w * 0.5; _nearB_kind[n] = 0;
    _nearB_n = n + 1;
  }
  for (let i = 0; i < traffic.length && _nearB_n < _NEAR_B_CAP; i++) {
    const car = traffic[i];
    if (car.curZ < zMin || car.curZ > zMax) continue;
    const n = _nearB_n;
    _nearB_z[n] = car.curZ; _nearB_lat[n] = car.lat; _nearB_clr[n] = TRAFFIC_DIMS[car.def.type].hw; _nearB_kind[n] = 1;
    _nearB_n = n + 1;
  }
  return _nearB_n;
}

// Distance to the nearest hazard / traffic car in a candidate lane.
function nearestBlockerDz(ai, candLat, horizon, clearancePad = 1.25) {
  const n = _collectNearBlockers(ai, horizon);
  let near = 1e9;
  const aiZ = ai.z;
  for (let i = 0; i < n; i++) {
    const dz = _nearB_z[i] - aiZ;
    if (_nearB_kind[i] === 0) { if (dz < -5 || dz > horizon) continue; }
    else { if (dz < -6 || dz > horizon) continue; }
    if (Math.abs(_nearB_lat[i] - candLat) < _nearB_clr[i] + clearancePad) {
      const clamped = dz < 0.4 ? 0.4 : dz;
      if (clamped < near) near = clamped;
    }
  }
  return near;
}
// Pick the closest lane that is safe for the next `horizon` metres, biased toward desiredLat.
function pickSafeAILat(ai, desiredLat, horizon) {
  desiredLat = clamp(desiredLat, -6.7, 6.7);
  const curLat = clamp(ai.lat, -6.7, 6.7);
  _candLats[0] = desiredLat;
  _candLats[1] = -6.3; _candLats[2] = -5.4; _candLats[3] = -3.6;
  _candLats[4] = -1.8; _candLats[5] = 0; _candLats[6] = 1.8;
  _candLats[7] = 3.6; _candLats[8] = 5.4; _candLats[9] = 6.3;
  _candLats[10] = curLat;
  const n = _collectNearBlockers(ai, horizon);
  const aiZ = ai.z;
  let best = desiredLat, bestScore = 1e9;
  for (let ci = 0; ci < 11; ci++) {
    const cand = clamp(_candLats[ci], -6.7, 6.7);
    let risk = 0;
    for (let i = 0; i < n; i++) {
      const dz = _nearB_z[i] - aiZ;
      if (dz < -5.5 || dz > horizon) continue;
      if (Math.abs(_nearB_lat[i] - cand) < _nearB_clr[i] + 1.4) {
        if (dz < 2.5) { risk += 24; continue; }
        const urgency = 1.0 - dz / horizon;
        risk += urgency * urgency * 30 + (dz < 18 ? 22 : 0);
      }
    }
    const score = risk * 10 + Math.abs(cand - desiredLat) * 1.0 + Math.abs(cand - curLat) * 0.35;
    if (score < bestScore) { bestScore = score; best = cand; }
  }
  return best;
}

function updateAI(ai, dt) {
  const p = nearestHumanTo(ai);
  ai.targetHuman = p;
  if (!ai.alive) {
    if (ai.crashTimer > 0) {
      ai.crashTimer -= dt;
      if (ai.crashTimer <= 0) respawnAI(ai);
    }
    return;
  }
  if (ai.lightningSlowT > 0) ai.lightningSlowT = Math.max(0, ai.lightningSlowT - dt);
  if (ai.lightningRes > 0) {
    ai.lightningResT -= dt;
    if (ai.lightningResT <= 0) {
      ai.lightningRes = Math.max(0, ai.lightningRes - 1);
      ai.lightningResT = ai.lightningRes > 0 ? LIGHTNING_RES_DECAY_SEC : 0;
    }
  }
  ai.wheelAngle += ai.speed * dt / WHEEL_RADIUS;
  if (ai.hitFlinch > 0) ai.hitFlinch = Math.max(0, ai.hitFlinch - dt * 4.8);
  if (ai.envCd > 0) ai.envCd -= dt;
  if (ai.nitroCd > 0) ai.nitroCd = Math.max(0, ai.nitroCd - dt);
  if (ai.nitroT > 0) ai.nitroT = Math.max(0, ai.nitroT - dt);
  if (ai.reinforceT > 0) ai.reinforceT = Math.max(0, ai.reinforceT - dt);
  if (ai.invuln > 0) ai.invuln = Math.max(0, ai.invuln - dt);
  if (ai.summonCd > 0) ai.summonCd = Math.max(0, ai.summonCd - dt);
  if (ai.bubbleT > 0) ai.bubbleT = Math.max(0, ai.bubbleT - dt);
  if (ai.replyDelay > 0) {
    ai.replyDelay -= dt;
    if (ai.replyDelay <= 0) {
      setAIBubble(ai, pickAIDialogue(ai, 'reply'), 'reply', 2.4, true, false);
    }
  }
  if (ai.finished) {
    // cruise off into the night
    ai.speed = damp(ai.speed, ai.speedMax * 0.5, 0.8, dt);
    ai.z = Math.min(ai.z + ai.speed * dt, FINISH_Z + 260);
    ai.lat = damp(ai.lat, clamp(ai.lat, -5, 5), 1.5, dt);
    ai.latVel = damp(ai.latVel, 0, 5, dt);
    ai.lean = damp(ai.lean, 0, 5, dt); ai.steerVis = damp(ai.steerVis, 0, 5, dt);
    ai.attackAnim = null;
    ai.boosting = false; ai.nitroKind = ''; ai.nitroT = 0;
    ai.drafting = false; ai.draftT = 0; ai.draftCharge = 0;
    if (ai.z >= FINISH_Z + 258) ai.speed = 0;
    return;
  }
  updateSlipstream(ai, dt);
  const D = getDifficultyPreset();
  const anchor = aiAnchorHuman(ai) || p;
  const dzP = ai.z - anchor.z;
  const dzAbs = Math.abs(dzP);
  const nearDzAbs = Math.abs(ai.z - p.z);
  const finalSprint = (FINISH_Z - anchor.z) <= 550 || (FINISH_Z - ai.z) <= 550;
  // tiered rubber-band: gentler front slowdown, no catch-up in the final 550m
  let rb = 1.0;
  if (!finalSprint) {
    if (dzP > 10) {
      let floor = D.aheadFloor[Math.min(4, ai.tier)] ?? D.aheadFloor[0];
      // Far-ahead safety tether: Boss/Elite runaway smoothly slows as the gap grows,
      // keeping hard mode punishing yet catchable with drafting + nitro + purple lightning.
      if (D.farAheadFloor && ai.tier >= 3 && dzP > D.farAheadFloor.start) {
        const t = clamp((dzP - D.farAheadFloor.start) / Math.max(1, D.farAheadFloor.full - D.farAheadFloor.start), 0, 1);
        floor = Math.max(0.5, floor + D.farAheadFloor.adj * t);
      }
      rb = clamp(1 - (dzP - 10) / D.aheadSlope, floor, 1.0);
    } else if (dzP < -8) {
      const cap = D.behindCap[Math.min(4, ai.tier)] ?? D.behindCap[0];
      rb = clamp(1 + (-dzP - 8) / D.behindSlope, 1.0, cap);
    }
  }
  if (ai.nitroT > 0 && D.nitroRbCap != null) rb = Math.min(rb, D.nitroRbCap);
  const tierPace = D.tierPace[Math.min(4, ai.tier)] ?? D.tierPace[0];
  let wantSpeed = ai.speedMax * tierPace * rb;
  let targetLat = ai.cruiseLat;
  let speedAdj = 0;
  const playerAlive = p.alive && p.crashTimer <= 0 && !p.finished;
  const canHitPlayer = playerAlive && p.invuln <= 0.4 && G.state === 'race';

  // Elite/Boss summon tracking & trigger
  if (ai.tier >= 3) {
    if (dzAbs < 26) ai.duelT = (ai.duelT || 0) + dt;
    else ai.duelT = Math.max(0, (ai.duelT || 0) - dt);
    if (dzP > 2) ai.wasAhead = true;
    if (G.state === 'race' && !finalSprint && anchor.z >= Math.max(700, FINISH_Z * 0.18) &&
        G.summonGlobalCd <= 0 && ai.summonCd <= 0 && ai.summonCount < maxSummonsForAI(ai) &&
        dzP > -85 && dzP < 42) {
      let tone = '';
      if ((ai.wasAhead && dzP < -5) || (dzP < -12 && dzP > -78)) tone = 'angry';
      else if (ai.health < ai.healthMax * 0.58 && dzAbs < 32) tone = 'fierce';
      else if (ai.duelT >= 4.5 && dzAbs < 26) tone = 'taunt';
      if (tone) {
        if (ai.boss && Math.random() < 0.5) tone = 'boss';
        triggerAISummon(ai, anchor, tone);
      }
    }
  }

  if (ai.atk) {
    const a = ai.atk, def = a.def;
    a.t += dt;
    ai.attackAnim = { kind: def.kind, side: a.side, t: a.t, dur: a.dur, windup: a.windupT };
    // home toward flank position during windup; follow-through during strike
    if (a.t < a.windupT + 0.12) {
      const aim = (a.target && a.target.alive && !a.target.finished && a.target.crashTimer <= 0) ? a.target : p;
      const gap = def.weaponArc ? 2.25 : 2.0;
      targetLat = aim.lat - a.side * gap + Math.sin(G.raceTime * 1.6 + ai.seedPhase) * 0.14;
      if (!def.lunge) {
        const aimZ = aim.z + 0.15;
        speedAdj = clamp((aimZ - ai.z) * 1.35, -8.5, 8.0);
      } else {
        speedAdj = 7.4;
      }
    } else {
      targetLat = ai.lat + a.side * 0.3;
      speedAdj = def.lunge ? 1.5 : 0;
    }
    // hits due
    let parried = false;
    while (a.nextHit < a.hitTimes.length && a.t >= a.hitTimes[a.nextHit]) {
      const hit = def.hits[a.nextHit];
      a.nextHit++;
      const res = resolveAIAttackHit(ai, def, hit, a.side);
      if (res === 'parry') { parried = true; break; }
    }
    if (parried) { clearAIAttack(ai); }
    else if (ai.atk && a.t >= a.dur) {
      const cdMul = (0.95 + Math.random() * 0.35) / (0.52 + ai.aggr * 0.72);
      ai.cooldown = def.cooldown * cdMul;
      clearAIAttack(ai);
    }
  } else if (ai.stunT > 0) {
    ai.stunT -= dt;
    ai.attackAnim = null;
    wantSpeed *= 0.5;
    targetLat = ai.lat + Math.sin(G.raceTime * 9.0 + ai.id * 2.1) * 0.35;
  } else {
    ai.cooldown -= dt;
    const nearZ = nearDzAbs < 10 + ai.aggr * 9;
    const nearL = Math.abs(p.lat - ai.lat) < 8.5;
    if (playerAlive && nearZ && nearL) {
      const gap = ai.weaponArc ? 2.3 : 2.0;
      let side = ai.atkSide || ai.preferSide;
      if (nearDzAbs < 2.4 && Math.abs(p.lat - ai.lat) > 0.55) side = sign(p.lat - ai.lat);
      // don't pick a side that would place AI off the road
      let wantLat = p.lat - side * gap;
      if (wantLat < -6.9 || wantLat > 6.9) { side = -side; wantLat = p.lat - side * gap; }
      ai.atkSide = side;
      if (nearDzAbs < 8.5) targetLat = wantLat + Math.sin(G.raceTime * 1.15 + ai.seedPhase) * 0.22;
      if (nearDzAbs < 7) {
        const aimZ = p.z + 0.1;
        // higher tiers stick tighter
        const k = 0.9 + ai.aggr * 0.55;
        speedAdj = clamp((aimZ - ai.z) * k, -10.5, p.boosting ? D.boostStickyAdj : D.normalStickyAdj);
      }
      ai.cruiseTimer -= dt;
      if (ai.cruiseTimer <= 0) { ai.cruiseTimer = 1.6 + Math.random() * 2.6; if (ai.aggr > 0.55 || Math.random() < 0.4) ai.preferSide = -ai.preferSide; }
      const maxAttackers = 2 + ((D.overdriveExtraAttacker && p.overdriveT > 0) ? 1 : 0);
      if (ai.cooldown <= 0 && canHitPlayer && G.activeAttackers < maxAttackers && nearDzAbs < 3.35 && Math.abs(p.lat - ai.lat) < 4.4) {
        setAIAttack(ai, pickAIAttack(ai, p), p);
      }
    } else {
      // cruise with occasional lane drift
      ai.cruiseTimer -= dt;
      if (ai.cruiseTimer <= 0) {
        ai.cruiseTimer = 2.4 + Math.random() * 3.5;
        ai.cruiseLat = clamp(ai.cruiseLat + randRange(Math.random, -2.8, 2.8), -6.0, 6.0);
      }
      targetLat = ai.cruiseLat;
    }
  }
  // AI drafting bias: tuck in behind anchor when 6-26m back, then slingshot to flank
  if (!ai.atk && dzP <= -6 && dzP >= -26) {
    const charge = ai.draftCharge || 0;
    if (charge >= 0.85) {
      const side = ai.preferSide || (anchor.lat > 0 ? -1 : 1);
      targetLat = clamp(anchor.lat + side * 2.8, -6.4, 6.4);
    } else {
      const bias = 0.3 + charge * 0.25;
      targetLat = targetLat + (anchor.lat - targetLat) * bias;
    }
  }
  // visible AI nitro trigger (counterplay: interrupted by EMP / hit stun / parry / crash)
  if (ai.tier >= 2 && ai.nitroT <= 0 && ai.nitroCd <= 0 && ai.stunT <= 0 && !ai.atk && ai.lightningSlowT <= 0 && G.state === 'race') {
    const wantNitro = (dzP < -6 && dzP > -120) ||
      (anchor && anchor.boosting && dzAbs < 38) ||
      (finalSprint && dzP < 4 && dzP > -65);
    if (wantNitro) {
      const spec = D.nitroTier[Math.min(4, ai.tier)] || D.nitroTier[2];
      ai.nitroT = spec.dur;
      ai.nitroCd = spec.cd;
      ai.nitroKind = 'nitro';
      ai.boosting = true;
      if (G.player && Math.abs(ai.z - G.player.z) <= 55) SFX.aiNitro();
      mpHostEvent(-1, { e: 'aiNitro', ai: ai.id, kind: 'nitro', z: ai.z, lat: ai.lat });
    }
  }
  if (ai.nitroT > 0) {
    ai.boosting = true;
    if (!ai.nitroKind) ai.nitroKind = 'nitro';
  } else {
    ai.boosting = false;
    ai.nitroKind = '';
  }
  // traffic / hazard avoidance (look far enough ahead to change lanes in time)
  const horizon = Math.max(34, ai.speed * (ai.atk ? 0.78 : 1.28) + 12);
  const nearest = nearestBlockerDz(ai, targetLat, horizon);
  if (nearest < horizon) {
    const safeLat = pickSafeAILat(ai, targetLat, horizon);
    if (ai.atk && Math.abs(safeLat - targetLat) > 1.7 && nearest < 24 && !ai.atk.def.hyper) {
      // abandon the attack rather than riding straight into traffic
      clearAIAttack(ai);
      ai.stunT = 0.18;
      ai.cooldown = Math.max(ai.cooldown, 0.8);
    }
    targetLat = safeLat;
  }
  ai.aiTargetLat = targetLat;
  // steering
  const diff = clamp(targetLat, -6.85, 6.85) - ai.lat;
  const wantV = clamp(diff * (ai.atk ? 5.4 : 4.0), -(ai.atk ? 15 : 12.5), ai.atk ? 15 : 12.5);
  ai.latVel = damp(ai.latVel, wantV, ai.atk ? 9.0 : 6.0, dt);
  ai.lat += ai.latVel * dt;
  if (ai.lat > 7.25) { ai.lat = 7.25; ai.latVel = Math.min(0, ai.latVel); }
  if (ai.lat < -7.25) { ai.lat = -7.25; ai.latVel = Math.max(0, ai.latVel); }
  ai.lean = damp(ai.lean, clamp(ai.latVel / 14, -1, 1) * 0.46 + (ai.atk ? -ai.atk.side * 0.10 : 0), 7, dt);
  ai.steerVis = damp(ai.steerVis, clamp(ai.latVel / 7.5, -1, 1), 7, dt);
  // speed & advance
  const draftActive = ai.drafting || ai.draftT > 0;
  const draftBonus = draftActive ? 7.5 * Math.max(ai.draftCharge || 0, ai.draftT > 0 ? 0.65 : 0) : 0;
  const nitroSpec = D.nitroTier[Math.min(4, ai.tier)] || D.nitroTier[2];
  const summonBonus = D.summon ? D.summon.bonus : 12.5;
  const nitroBonus = ai.nitroT > 0 ? (ai.nitroKind === 'summon' ? summonBonus : nitroSpec.bonus) : 0;
  const extraCap = D.extraCap;
  const extraBoost = extraCap
    ? Math.min(draftBonus + nitroBonus, ai.nitroKind === 'summon' ? extraCap.summon : (ai.tier >= 3 ? extraCap.high : extraCap.low))
    : (draftBonus + nitroBonus);
  let ws = wantSpeed + speedAdj + extraBoost;
  if (ai.atk && ai.atk.def.lunge) ws += ai.atk.t < ai.atk.windupT ? 8.5 : 2.0;
  if (ai.lightningSlowT > 0) ws *= 0.62;
  ws = clamp(ws, 10, D.speedCap);
  const fastAcc = !!(ai.boosting || ai.reinforceT > 0);
  // Attacks keep the pre-merge 24 acceleration so a melee windup does not
  // outrun a stationary/slower target before the hit frame lands.
  const acc = ws > ai.speed ? (ai.atk ? 24 : (fastAcc ? 26 : (14.5 + ai.tier * 1.4))) : 15;
  ai.speed = moveToward(ai.speed, ws, acc * dt);
  ai.z += ai.speed * dt;
  // collisions with world hazards / traffic
  if (ai.z > 40) {
    checkAICollisions(ai);
    if (!ai.alive) return;
  }
  // crossed finish?
  if (ai.z >= FINISH_Z) {
    ai.finished = true; ai.finishOrder = ++G.finishOrder; ai.finishTime = G.raceTime;
    if (ai.atk) clearAIAttack(ai);
    ai.attackAnim = null; ai.cooldown = 99;
    addFeed('冲线 · ' + ai.name + '（第 ' + ai.finishOrder + ' 名）', ai.tier >= 3 ? 'gold' : 'info');
  }
  // FX for elite/boss aura (sparse)
  if ((ai.boss || ai.tier >= 3) && nearDzAbs < 35) {
    if (!ai._fxT) ai._fxT = 0;
    ai._fxT -= dt;
    if (ai._fxT <= 0) {
      ai._fxT = ai.boss ? 0.045 : 0.11;
      const x = centerX(ai.z) - ai.lat, y = roadY(ai.z, ai.lat) + 0.9, z = ai.z - 1.0;
      const c = ai.boss ? [1.0, 0.35, 0.08] : ai.palette.accent;
      pSpawn(x + (Math.random() - 0.5) * 0.7, y, z, (Math.random() - 0.5) * 3, 2.5 + Math.random() * 3, -ai.speed * 0.25, 0.32 + Math.random() * 0.26, 0.12, 0.26, c[0] * 1.9, c[1] * 1.9, c[2] * 1.9, 0.7, ai.boss ? 5 : 0, { drag: 1.5, fadePow: 1.5, endScale: 0.4 });
    }
  }
}

function checkAICollisions(ai) {
  if (ai.envCd > 0) return;
  if (ai.invuln > 0) return;
  const p = G.player;
  // hazards (G.hazards is sorted by z: skip behind, stop early once past)
  for (let i = 0; i < G.hazards.length; i++) {
    const h = G.hazards[i];
    const hdz = h.z - ai.z;
    if (hdz < -1.5) continue;
    if (hdz > 1.5) break;
    if (h.broken) continue;
    if (Math.abs(h.lat - ai.lat) < h.w * 0.5 + 0.52) {
      wreckAI(ai, 'hazard');
      return;
    }
  }
  // traffic (only check nearby via simple scan; 76 cars)
  for (let i = 0; i < G.traffic.length; i++) {
    const car = G.traffic[i];
    if (Math.abs(car.curZ - ai.z) > 14) continue;
    const dims = TRAFFIC_DIMS[car.def.type];
    if (Math.abs(car.curZ - ai.z) < dims.hl + 1.35 && Math.abs(car.lat - ai.lat) < dims.hw + 0.58) {
      car.wobble = 1;
      wreckAI(ai, 'traffic');
      return;
    }
  }
}
function wreckAI(ai, cause, creditHuman) {
  if (!ai.alive) return;
  if (ai.envCd > 0 && cause !== 'combat') return;
  interruptAINitro(ai, 3.0);
  if (creditHuman) { ai.hitByHuman = creditHuman; ai.hitByHumanT = G.raceTime; }
  const side = -ai.preferSide || 1;
  const wx = centerX(ai.z) - ai.lat, wy = roadY(ai.z, ai.lat) + 1.4, wz = ai.z;
  const env = cause === 'hazard' ? '路障' : '悬浮车';
  for (const c of G.traffic) { if (Math.abs(c.curZ - ai.z) < 3.5 && Math.abs(c.lat - ai.lat) < 2.2) { c.wobble = 1; break; } }
  const envCause = cause === 'hazard' || cause === 'traffic';
  const playerCredit = ai.hitByHuman && (G.raceTime - ai.hitByHumanT < 2.4);
  if (envCause && !playerCredit) {
    // Unprovoked traffic/barricade slam: stumble, take damage, never a free takedown.
    ai.envCd = 0.95;
    ai.health = Math.max(1, ai.health - ai.healthMax * (ai.boss || ai.tier >= 3 ? 0.15 : 0.22));
    ai.stunT = Math.max(ai.stunT, 0.8);
    ai.hitFlinch = 1;
    ai.cooldown = Math.max(ai.cooldown, 1.1);
    clearAIAttack(ai);
    ai.latVel += side * 8.5;
    ai.lat = clamp(ai.lat + side * 0.8, -7.1, 7.1);
    ai.z -= 1.1;
    ai.speed *= 0.62;
    fxSparks(wx, wy, wz, side, 0.4, 0.2, 22, [1.0, 0.6, 0.25], 16);
    fxSmoke(wx, wy, wz, 7, [0.2, 0.16, 0.3], 0.9, 4);
    fxGlow(wx, wy, wz, 1.9, ai.palette.accent, 0.6, 0.2, { kind: 3, rotVel: 4 });
    fxRing(wx, wy, wz, 0.7, [1.0, 0.55, 0.25], 0.65, 0.3, 18);
    if (fxInView(ai.z, ai.lat, 50)) { fxShake(0.42); SFX.crashSmall(); addFeed('擦碰' + env + ' · ' + ai.name + ' 稳住车身', 'info'); }
    worldPop('擦碰!', wx, wy + 1.6, wz, 'block');
    return;
  }
  // Provoked by the player (or a direct weapon hit): crash out hard.
  fxBurst(wx, wy, wz, 22, [1.0, 0.5, 0.2], 16, { life: 0.8, up: 3 });
  fxSparks(wx, wy, wz, side, 0.4, 0.2, 22, [1.0, 0.6, 0.25], 17);
  fxGlow(wx, wy, wz, 2.3, [1.0, 0.5, 0.2], 0.8, 0.24, { kind: 3, rotVel: 5 });
  fxRing(wx, wy, wz, 0.9, [1.0, 0.45, 0.2], 0.85, 0.4, 32);
  fxSmoke(wx, wy, wz, 9, [0.2, 0.16, 0.3], 1.1, 5);
  if (fxInView(ai.z, ai.lat, 50)) { fxShake(0.55); fxHitStop(0.02); SFX.crashSmall(); }
  knockOffAI(ai, cause, side, ai.hitByHuman);
}

const _sepAll = [];
function separateRacers(dt) {
  // soft collisions among all racers (reuse module-level scratch array: zero alloc)
  const all = _sepAll;
  all.length = 0;
  if (G.state === 'race') for (const h of G.humans) if (h.alive && h.crashTimer <= 0 && !h.finished) all.push(h);
  for (const ai of G.ais) if (ai.alive && !ai.finished) all.push(ai);
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      const dz = b.z - a.z, dx = b.lat - a.lat;
      if (Math.abs(dz) > 2.15 || Math.abs(dx) > 1.12) continue;
      const s = dx >= 0 ? 1 : -1;
      const overlap = 1.12 - Math.abs(dx);
      const push = overlap * 0.5;
      if (a.isHuman) a.latVel -= s * 1.4; else { a.lat -= s * push; a.latVel -= s * 1.6; }
      if (b.isHuman) b.latVel += s * 1.4; else { b.lat += s * push; b.latVel += s * 1.6; }
      if (overlap > 0.22 && Math.random() < dt * 6) {
        const zm = (a.z + b.z) * 0.5;
        fxSparks(centerX(zm) - (a.lat + b.lat) * 0.5, baseElev(zm) + 0.9, zm, s, 0.2, 0, 4, [1.0, 0.65, 0.3], 7);
      }
    }
  }
  // Juggernaut ram body-check: a human under ramT smashes nearby AIs and rival humans.
  if (G.state === 'race') {
    for (const p of G.humans) {
      if (!p || !p.alive || p.finished || p.crashTimer > 0 || !(p.ramT > 0)) continue;
      if (!p._ramCd) p._ramCd = new Map();
      bindStats(p);
      for (const ai of G.ais) {
        if (!ai.alive || ai.finished || ai.invuln > 0) continue;
        if (Math.abs(ai.z - p.z) >= 2.6 || Math.abs(ai.lat - p.lat) >= 1.85) continue;
        if ((p._ramCd.get(ai) || 0) > G.raceTime) continue;
        p._ramCd.set(ai, G.raceTime + 0.65);
        const side = ai.lat >= p.lat ? 1 : -1;
        ai.latVel += side * 13.5;
        ai.stunT = Math.max(ai.stunT || 0, 1.2);
        ai.hitFlinch = 1.0;
        ai.health -= 18;
        ai.hitByHuman = p; ai.hitByHumanT = G.raceTime; ai.lastHitBy = p;
        if (ai.atk) clearAIAttack(ai);
        const ax = centerX(ai.z) - ai.lat, ay = roadY(ai.z, ai.lat) + 1.5, az = ai.z;
        fxSparks(ax, ay, az, side, 0.3, 0.2, 22, [1.0, 0.6, 0.2], 15);
        fxSparks(ax, ay, az, side * 0.2, 0.6, 0.1, 10, [0.72, 0.55, 1.0], 12);
        fxGlow(ax, ay, az, 1.8, [1.0, 0.55, 0.15], 0.8, 0.18, { kind: 3, rotVel: 4 });
        fxRing(ax, ay, az, 0.72, [1.0, 0.6, 0.2], 0.85, 0.3, 25);
        fxBurst(ax, ay, az, 8, [1.0, 0.55, 0.15], 11, { life: 0.45 });
        addScore('style', 110); addOverdrive(7);
        worldPop('冲撞命中 +110', ax, ay + 1.4, az, 'ram');
        if (p === G.player) {
          fxShake(0.32); fxHitStop(0.02); SFX.itemUse('ramSmash');
          addFeed('重装冲撞 · 撞飞 ' + ai.name + ' +110', 'gold');
        }
        mpHostEvent(p.seat, { e: 'ramSmash', kind: 'racer', who: p.seat, tgt: p.seat, z: ai.z, lat: ai.lat });
        if (ai.health <= 0) wreckAI(ai, 'combat', p);
      }
      for (const h of G.humans) {
        if (h === p || !h.alive || h.finished || h.crashTimer > 0) continue;
        if (Math.abs(h.z - p.z) >= 2.6 || Math.abs(h.lat - p.lat) >= 1.85) continue;
        if ((p._ramCd.get(h) || 0) > G.raceTime) continue;
        p._ramCd.set(h, G.raceTime + 0.75);
        bindStats(p);
        const side = h.lat >= p.lat ? 1 : -1;
        const hx = centerX(h.z) - h.lat, hy = roadY(h.z, h.lat) + 1.2, hz = h.z;
        if (h.shieldT > 0) {
          breakShield(h, '抵挡重装冲撞', hx, hy, hz);
          continue;
        }
        if (h.invuln > 0) continue;
        const parried = h.blocking && h.blockT < 0.22;
        let dmg = parried ? 6 : 16 * ((h.spec && h.spec.armor) || 1);
        let shove = parried ? 5.2 : 11.0;
        h.health -= dmg;
        h.latVel += side * shove;
        h.hitFlinch = 1.0;
        h.speed *= 0.85;
        h.hitByHuman = p; h.hitByHumanT = G.raceTime;
        if (parried) h.guard = Math.max(0, h.guard - 14);
        addScore('style', 110); addOverdrive(7);
        fxSparks(hx, hy, hz, side, 0.35, 0.2, 20, [1.0, 0.55, 0.15], 14);
        fxGlow(hx, hy, hz, 1.7, [1.0, 0.5, 0.15], 0.8, 0.18, { kind: 3, rotVel: 4 });
        fxRing(hx, hy, hz, 0.65, [1.0, 0.6, 0.2], 0.85, 0.3, 22);
        worldPop(parried ? '格挡冲撞 -6' : '被撞飞 -' + Math.round(dmg), hx, hy + 1.5, hz, parried ? 'block' : 'ram');
        if (p === G.player) {
          fxShake(0.34); fxHitStop(0.02); SFX.itemUse('ramSmash');
          addFeed('重装冲撞 · ' + (h.name || '对手') + ' -' + Math.round(dmg), 'gold');
        } else if (h === G.player) {
          fxShake(0.52); fxHitFlash(0.32); fxGlitch(0.25); SFX.hitPlayer(true);
          addFeed('遭到重装冲撞 · -' + Math.round(dmg), 'bad');
        }
        mpHostEvent(p.seat, { e: 'ramSmash', kind: 'racer', who: p.seat, tgt: p.seat, z: h.z, lat: h.lat });
        if (h.health <= 0) {
          h.health = 0;
          playerCrash(h, '被重装冲撞击飞', false);
        }
      }
    }
  }
  for (const h of G.humans) h.lat = clamp(h.lat, -7.35, 7.35);
}

// Active item slot trigger: 1-slot consumable ('ram' | 'emp').
function useActiveItem(p) {
  if (!p) p = G.player;
  if (G.state !== 'race' || !p || !p.alive || p.crashTimer > 0) return false;
  if (!p.itemSlot) {
    if (p === G.player) SFX.itemUse('empty');
    return false;
  }
  const kind = p.itemSlot;
  p.itemSlot = null;
  bindStats(p);
  if (kind === 'ram') {
    p.ramT = 6.0;
    p.speed = Math.max(p.speed, p.spec.speedMax + 4);
    const x = centerX(p.z) - p.lat, y = roadY(p.z, p.lat) + 1.2, z = p.z;
    const near = p === G.player || fxInView(p.z, p.lat, 55);
    _fxOpts.heavy = 1; _fxOpts.dt = 0; _fxOpts.scale = 1; _fxOpts.tierScale = 1;
    _fxOpts.dirX = 0; _fxOpts.dirY = 0.3; _fxOpts.dirZ = -1; _fxOpts.personal = p === G.player ? 1 : 0; _fxOpts.emit = 1;
    fxImpactEvent(FX_RAM_SPEC, x, y, z, _fxOpts);
    if (p === G.player) {
      fxGlitch(0.3);
      uiBanner('重装冲撞', 'JUGGERNAUT RAM // 无畏撞飞车流与路障 6s', 'small');
      addFeed('释放重装冲撞 · 6s 无畏冲锋', 'gold');
      SFX.itemUse('ram');
    } else if (near) {
      fxShake(0.25);
    }
    mpHostEvent(p.seat, { e: 'itemUse', type: 'ram', who: p.seat, tgt: p.seat, z: p.z, lat: p.lat });
    return true;
  }
  if (kind === 'emp') {
    // AIs in shockwave radius (all lanes)
    for (const ai of G.ais) {
      if (!ai.alive || ai.finished || ai.invuln > 0) continue;
      if (Math.abs(ai.z - p.z) > 15.5) continue;
      ai.stunT = Math.max(ai.stunT || 0, 1.8);
      ai.speed *= 0.65;
      ai.hitFlinch = 1.0;
      ai.health -= 14;
      ai.lastHitBy = p;
      ai.hitByHuman = p; ai.hitByHumanT = G.raceTime;
      interruptAINitro(ai);
      if (ai.atk) clearAIAttack(ai);
      if (ai.health <= 0) wreckAI(ai, 'combat', p);
    }
    // other humans in shockwave radius
    for (const h of G.humans) {
      if (h === p || !h.alive || h.finished || h.crashTimer > 0) continue;
      if (Math.abs(h.z - p.z) > 15.5) continue;
      const hx = centerX(h.z) - h.lat, hy = roadY(h.z, h.lat) + 1.2;
      if (h.shieldT > 0) {
        breakShield(h, '抵御电磁脉冲', hx, hy, h.z);
      } else if (h.invuln <= 0) {
        h.empSlowT = 2.2;
        h.speed *= 0.75;
        h.guard = 0;
        h.blocking = false;
        h.hitFlinch = 1.0;
        if (h === G.player) {
          fxGlitch(0.45); fxChroma(0.6); fxShake(0.45);
          addFeed('遭到电磁脉冲干扰 · 减速', 'bad');
          worldPop('EMP 减速', centerX(h.z) - h.lat, roadY(h.z, h.lat) + 2.0, h.z, 'emp');
        }
        mpHostEvent(h.seat, { e: 'empHit', who: p.seat, tgt: h.seat, z: h.z, lat: h.lat });
      }
    }
    // traffic in shockwave radius
    for (const car of G.traffic) {
      if (Math.abs(car.curZ - p.z) > 16) continue;
      car.wobble = 1.4;
      car.knockedT = Math.max(car.knockedT || 0, 0.7);
      const dir = car.lat >= p.lat ? 1 : -1;
      car.lat = clamp(car.lat + dir * 1.1, -DRIVE_LIMIT, DRIVE_LIMIT);
    }
    // violet shockwave FX
    const px = centerX(p.z) - p.lat, py = roadY(p.z, p.lat) + 1.2, pz = p.z;
    const vcol = [0.65, 0.4, 1.0];
    fxRing(px, py, pz, 1.4, vcol, 0.95, 0.5, 48);
    fxRing(px, py, pz, 2.4, vcol, 0.75, 0.62, 72);
    fxRing(px, py, pz, 0.9, [1, 1, 1], 0.68, 0.4, 36);
    fxBurst(px, py, pz, 28, vcol, 18, { life: 0.85, up: 2.5 });
    fxSparks(px, py, pz, 0, 0.6, 0, 30, [0.7, 0.45, 1.0], 19);
    fxGlow(px, py, pz, 2.8, vcol, 0.85, 0.3, { kind: 3, rotVel: 5 });
    bindStats(p);
    addScore('style', 95);
    if (p === G.player) {
      fxFlash(0.2); fxShake(0.45);
      addFeed('释放电磁脉冲 · 清场震晕周围对手', 'cyan');
      SFX.itemUse('emp');
    }
    mpHostEvent(p.seat, { e: 'itemUse', type: 'emp', who: p.seat, tgt: p.seat, z: p.z, lat: p.lat });
    return true;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Purple Lightning item
// ---------------------------------------------------------------------------
function findRaceLeader() {
  let best = null;
  for (const h of G.humans) {
    if (!h || !h.alive || h.finished || h.crashTimer > 0 || h.dropped || !h.connected) continue;
    if (!best || h.z > best.z) best = h;
  }
  for (const ai of G.ais) {
    if (!ai || !ai.alive || ai.finished || ai.crashTimer > 0) continue;
    if (!best || ai.z > best.z) best = ai;
  }
  return best;
}

function fxPurpleLightningAt(z, lat) {
  const x0 = centerX(z) - lat, y0 = roadY(z, lat), z0 = z;
  const violet = [0.78, 0.24, 1.0];
  const core = [0.96, 0.88, 1.0];
  const inView = fxInView(z, lat, 120);
  // Descriptor-driven ground shockwave + bolt/spark/shard/smoke layers.
  _fxOpts.heavy = 0; _fxOpts.dt = 0; _fxOpts.scale = 1; _fxOpts.tierScale = 1;
  _fxOpts.dirX = 0; _fxOpts.dirY = 1; _fxOpts.dirZ = 0;
  _fxOpts.personal = inView ? 1 : 0; _fxOpts.emit = 1;
  fxImpactEvent(FX_LIGHTNING_STRIKE_SPEC, x0, y0 + 0.3, z0, _fxOpts);
  // Ground pre-roll ring (white-violet) before the main expansion.
  fxRing(x0, y0 + 0.08, z0, 0.55, core, 0.85, 0.18, 16);
  // Jagged bolt zigzag from sky to impact point (kind9 bolt mask segments).
  const segs = 12;
  const topY = y0 + 36;
  let px = x0, py = topY, pz = z0;
  for (let i = 0; i < segs; i++) {
    const yb = topY - (topY - y0) * ((i + 1) / segs);
    const alt = (i % 2 === 0 ? 1 : -1);
    const nx = x0 + alt * (0.16 + Math.random() * 0.5) + (Math.random() - 0.5) * 0.24;
    const nz = z0 + alt * (Math.random() * 0.36) + (Math.random() - 0.5) * 0.7;
    const mx = (px + nx) * 0.5, my = (py + yb) * 0.5, mz = (pz + nz) * 0.5;
    const segLen = Math.hypot(nx - px, yb - py, nz - pz) || 0.1;
    const col = (i % 3 === 0) ? core : violet;
    _pSpawnRaw(mx, my, mz, 0, 0, 0, 0.18 + Math.random() * 0.1, 0.09 + Math.random() * 0.05, Math.min(2.4, segLen * 0.86),
      col[0] * 2.0, col[1] * 2.0, col[2] * 2.0, 1, 9, 0, 0, 0, 0, (Math.random() - 0.5) * 0.35, 0, 1.2, 1.0);
    if (i % 2 === 0) fxSparks(mx, my, mz, alt * 0.4, 0.6, 0, 2, (i % 4 === 0) ? core : violet, 9, { gravity: 6 });
    px = nx; py = yb; pz = nz;
  }
  if (inView) {
    G.fx.lightning = Math.max(G.fx.lightning, 0.75);
    // Two-stage flash: pre-pulse on warmup ring + impact pulse via spec feedback.
    fxHitFlash(0.12);
    fxFlash(0.08);
  }
}

function triggerPurpleLightning(picker) {
  if (!picker) return null;
  const leader = findRaceLeader();
  const violet = [0.78, 0.24, 1.0];
  const core = [0.96, 0.88, 1.0];
  if (!leader || leader === picker) {
    // Case A: the #1 leader intercepts the strike and taunts the whole map.
    let tauntIdx = Math.floor(Math.random() * LIGHTNING_TAUNT_LINES.length);
    if (LIGHTNING_TAUNT_LINES.length > 1 && tauntIdx === lastLightningTauntIdx) {
      tauntIdx = (tauntIdx + 1) % LIGHTNING_TAUNT_LINES.length;
    }
    lastLightningTauntIdx = tauntIdx;
    const tauntLine = LIGHTNING_TAUNT_LINES[tauntIdx];
    const tauntName = picker.name || '领跑者';
    bindStats(picker);
    addScore('style', 100); addOverdrive(6);
    const px = centerX(picker.z) - picker.lat, py = roadY(picker.z, picker.lat) + 1.2, pz = picker.z;
    fxImpactSpecId('fx.lightning.taunt-burst', px, py, pz, picker === G.player);
    fxFlash(0.14);
    uiBanner(tauntName + '：' + tauntLine, '', 'lightning');
    addFeed('⚡ ' + tauntName + '：' + tauntLine, 'gold');
    worldPop(tauntLine, centerX(picker.z) - picker.lat, roadY(picker.z, picker.lat) + 2.4, picker.z, 'lightning');
    SFX.lightningTaunt();
    mpHostEvent(picker.seat, { e: 'lightningTaunt', who: picker.seat, name: picker.name || '车手', text: tauntLine, z: picker.z, lat: picker.lat });
    return { mode: 'taunt', target: picker };
  }
  // Case B: strike the current #1 leader with resistance scaling.
  const prevStacks = leader.lightningRes || 0;
  const mult = LIGHTNING_RES_MULT[Math.min(LIGHTNING_RES_MULT.length - 1, prevStacks)];
  const maxHp = leader.isHuman ? (leader.maxHealth || 100) : (leader.healthMax || 100);
  const rawDmg = Math.min(LIGHTNING_MAX_DMG, maxHp / 3);
  const strikeDmg = Math.max(8, Math.round(rawDmg * mult));
  leader.lightningRes = Math.min(3, prevStacks + 1);
  leader.lightningResT = LIGHTNING_RES_DECAY_SEC;
  fxPurpleLightningAt(leader.z, leader.lat);
  let shieldBlocked = false;
  let dmg = strikeDmg;
  if (leader.isHuman && leader.shieldT > 0) {
    shieldBlocked = true;
    breakShield(leader, '抵御天罚紫雷', centerX(leader.z) - leader.lat, roadY(leader.z, leader.lat) + 1.2, leader.z);
    leader.lightningSlowT = Math.max(leader.lightningSlowT || 0, 1.2);
    leader.speed *= 0.85;
  } else if (leader.isHuman) {
    // Non-lethal: overflowing damage leaves the leader at 1 HP instead of crashing them.
    const hpBefore = leader.health;
    leader.health = Math.max(1, hpBefore - strikeDmg);
    dmg = Math.round(Math.max(0, hpBefore - leader.health));
    leader.lightningSlowT = Math.max(leader.lightningSlowT || 0, 3.0);
    leader.speed *= 0.62; leader.hitFlinch = 1.0; leader.boosting = false;
    leader.hitByHuman = picker; leader.hitByHumanT = G.raceTime;
    if (leader === G.player) {
      G.fx.damageFlash = Math.max(G.fx.damageFlash, 0.85);
      fxGlitch(0.45); fxChroma(0.65); fxShake(0.65);
    }
  } else {
    interruptAINitro(leader, 5.5);
    if (leader.atk) clearAIAttack(leader);
    // Non-lethal: overflowing damage leaves the leader at 1 HP instead of knocking them off.
    const hpBefore = leader.health;
    leader.health = Math.max(1, hpBefore - strikeDmg);
    dmg = Math.round(Math.max(0, hpBefore - leader.health));
    leader.lightningSlowT = Math.max(leader.lightningSlowT || 0, 3.2);
    leader.speed *= 0.58; leader.stunT = Math.max(leader.stunT || 0, 1.1); leader.hitFlinch = 1.0;
    leader.hitByHuman = picker; leader.hitByHumanT = G.raceTime; leader.lastHitBy = picker;
  }
  bindStats(picker);
  addScore('style', 95); addOverdrive(6);
  const lx = centerX(leader.z) - leader.lat, ly = roadY(leader.z, leader.lat) + 2.2;
  const resTag = prevStacks > 0 ? ' (抗性×' + prevStacks + ')' : '';
  worldPop(shieldBlocked ? '紫雷破盾' : ('⚡紫雷 -' + dmg + resTag), lx, ly, leader.z, 'lightning');
  const nearLocal = fxInView(leader.z, leader.lat, 110) || leader === G.player;
  SFX.purpleLightning(nearLocal);
  const feedText = shieldBlocked ? ('⚡ 紫色闪电劈碎 ' + leader.name + ' 护盾！') : ('⚡ 紫色闪电命中榜首 ' + leader.name + ' -' + dmg + resTag);
  addFeed(feedText, 'gold');
  if (picker === G.player) { fxShake(0.35); fxFlash(0.12); }
  mpHostEvent(picker.seat, { e: 'lightningStrike', who: picker.seat, tgt: leader.isHuman ? leader.seat : -1, ai: leader.isHuman ? -1 : leader.id, targetName: leader.name, pickerName: picker.name, dmg, prevStacks, shieldBlocked, z: leader.z, lat: leader.lat });
  return { mode: 'strike', target: leader, dmg, shieldBlocked, prevStacks };
}

// ---------------------------------------------------------------------------
// World interactions for the player
// ---------------------------------------------------------------------------
function checkHumanWorld(p, dt) {
  bindStats(p);
  const prevZ = p.z - p.speed * dt;
  // pickups (G.pickups is sorted by z: skip behind, stop early once past)
  for (let i = 0; i < G.pickups.length; i++) {
    const pk = G.pickups[i];
    const pdz = pk.z - p.z;
    if (pdz <= -2.0) continue;
    if (pdz >= 2.0) break;
    if (pk.taken) continue;
    if (pk.nodeId != null && p.pickedNodes && p.pickedNodes.has(pk.nodeId)) continue;
    if (Math.abs(pk.lat - p.lat) < 1.75) {
      pk.taken = true;
      if (pk.nodeId != null) {
        if (!p.pickedNodes) p.pickedNodes = new Set();
        p.pickedNodes.add(pk.nodeId);
      }
      const gx = centerX(pk.z) - pk.lat, gy = roadY(pk.z, pk.lat) + 1.2, gz = pk.z;
      const col = GAME_PICKUP_COLORS[pk.type] || GAME_PICKUP_COLORS.nitro;
      if (pk.type === 'health') {
        p.health = Math.min(p.maxHealth, p.health + 28);
        addScore('style', 70); addOverdrive(5);
        worldPop('+28 生命', gx, gy + 1.1, gz, 'heal');
        fxBurst(gx, gy, gz, 14, [0.3, 1.0, 0.65], 9, { life: 0.5 });
        if (p === G.player) { addFeed('维修包 · 生命 +28', 'heal'); SFX.pickup('health'); }
      } else if (pk.type === 'shield') {
        p.shieldT = 15.0;
        addScore('style', 80); addOverdrive(6);
        fxBurst(gx, gy, gz, 18, [0.25, 0.9, 1.0], 10, { life: 0.55 });
        fxRing(gx, gy, gz, 0.8, [0.25, 0.9, 1.0], 0.9, 0.35, 26);
        worldPop('能量护盾', gx, gy + 1.1, gz, 'shield');
        if (p === G.player) { addFeed('能量护盾 · 抵挡 1 次撞击 (15s)', 'cyan'); SFX.pickup('shield'); }
      } else if (pk.type === 'weapon') {
        p.weaponT = 0; p.weaponCharges = 3;
        addScore('style', 80); addOverdrive(6);
        fxBurst(gx, gy, gz, 18, [1.0, 0.3, 0.85], 10, { life: 0.55 });
        fxRing(gx, gy, gz, 0.8, [1.0, 0.3, 0.85], 0.9, 0.35, 26);
        const wpnName = _weaponEquippedName(p);
        worldPop(wpnName ? (wpnName + ' ×3') : '棒球棒 ×3', gx, gy + 1.1, gz, 'weapon');
        if (p === G.player) {
          addFeed(wpnName ? (wpnName + ' · Q/E 双侧挥击强化 (3次命中)') : '暴走球棒 · Q/E 双侧挥棒强化 (3次命中)', 'magenta');
          SFX.pickup('weapon');
        }
      } else if (pk.type === 'ram') {
        p.itemSlot = 'ram';
        addScore('style', 70); addOverdrive(5);
        fxBurst(gx, gy, gz, 16, [1.0, 0.55, 0.15], 10, { life: 0.55 });
        fxRing(gx, gy, gz, 0.8, [1.0, 0.55, 0.15], 0.9, 0.35, 26);
        worldPop('重装冲撞 [F]', gx, gy + 1.1, gz, 'ram');
        if (p === G.player) { addFeed('重装冲撞 · 已装备，按 [F] 释放', 'gold'); SFX.pickup('ram'); }
      } else if (pk.type === 'emp') {
        p.itemSlot = 'emp';
        addScore('style', 70); addOverdrive(5);
        fxBurst(gx, gy, gz, 16, [0.65, 0.4, 1.0], 10, { life: 0.55 });
        fxRing(gx, gy, gz, 0.8, [0.65, 0.4, 1.0], 0.9, 0.35, 26);
        worldPop('电磁脉冲 [F]', gx, gy + 1.1, gz, 'emp');
        if (p === G.player) { addFeed('电磁脉冲 · 已装备，按 [F] 释放', 'cyan'); SFX.pickup('emp'); }
      } else if (pk.type === 'lightning') {
        if (p === G.player) SFX.pickup('lightning');
        triggerPurpleLightning(p);
      } else {
        addNitro(31); addScore('style', 70); addOverdrive(5);
        worldPop('+31 氮气', gx, gy + 1.1, gz, 'nitro');
        fxBurst(gx, gy, gz, 14, [0.25, 0.8, 1.0], 9, { life: 0.5 });
        if (p === G.player) { addFeed('高能氮气罐 · 氮气 +31', 'cyan'); SFX.pickup('nitro'); }
      }
      fxGlow(gx, gy, gz, 2.0, col, 0.9, 0.2, { kind: 3 });
      fxRing(gx, gy, gz, 0.6, col, 0.9, 0.32, 22);
      mpHostEvent(p.seat, { e: 'pickup', who: p.seat, tgt: p.seat, type: pk.type, z: pk.z, lat: pk.lat });
    }
  }
  // hazards (priority: ram > shield > crash)
  // G.hazards is sorted by z: skip behind, stop early once past the hit band.
  for (let i = 0; i < G.hazards.length; i++) {
    const h = G.hazards[i];
    const hdz = h.z - p.z;
    if (hdz <= -2.8) continue;
    if (hdz >= 2.8) break;
    if (h.broken) continue;
    if (hdz > -1.35 && hdz < 1.35 && Math.abs(h.lat - p.lat) < h.w * 0.5 + 0.6) {
      const hx = centerX(h.z) - h.lat, hy = roadY(h.z, h.lat) + 1.2, hz = h.z;
      if (p.ramT > 0) {
        h.broken = true;
        addScore('style', 110); addOverdrive(7);
        _fxOpts.heavy = 1; _fxOpts.dt = 0; _fxOpts.scale = 1; _fxOpts.tierScale = 1;
        _fxOpts.dirX = 0; _fxOpts.dirY = 0.3; _fxOpts.dirZ = 0; _fxOpts.personal = p === G.player ? 1 : 0; _fxOpts.emit = 1;
        fxImpactEvent(FX_RAM_SPEC, hx, hy, hz, _fxOpts);
        worldPop('冲撞粉碎', hx, hy + 1.5, hz, 'ram');
        if (p === G.player) {
          SFX.itemUse('ramSmash');
          addFeed('重装冲撞 · 粉碎路障 +110', 'gold');
        }
        mpHostEvent(p.seat, { e: 'ramSmash', kind: 'hazard', who: p.seat, tgt: p.seat, z: h.z, lat: h.lat });
      } else if (p.invuln <= 0 && p.shieldT > 0) {
        h.broken = true;
        breakShield(p, '撞碎路障免翻车', hx, hy, hz);
      } else if (p.invuln <= 0) {
        fxSparks(hx, hy, hz, 0, 0.5, 0, 30, [1.0, 0.7, 0.2], 18);
        fxBurst(hx, hy, hz, 22, [1.0, 0.5, 0.15], 16, { life: 0.8, up: 3 });
        fxRing(hx, hy, hz, 0.9, [1.0, 0.55, 0.2], 0.95, 0.4, 40);
        playerCrash(p, '撞上路障', true);
        break;
      }
    }
  }
  // traffic collisions & near misses
  for (let i = 0; i < G.traffic.length; i++) {
    const car = G.traffic[i];
    const dz = p.z - car.curZ;
    if (dz < -14 || dz > 8) continue;
    const dims = TRAFFIC_DIMS[car.def.type];
    const latGap = Math.abs(p.lat - car.lat);
    const clearance = dims.hw + 0.6;
    if (!(car.knockedT > 0) && Math.abs(dz) < dims.hl + 1.05 && latGap < clearance) {
      const cx = centerX(car.curZ) - car.lat, cy = roadY(car.curZ, car.lat) + 0.8, cz = car.curZ - dims.hl;
      if (p.ramT > 0) {
        car.knockedT = 1.8; car.wobble = 1.8;
        car.lat = clamp(car.lat + (car.lat >= p.lat ? 1 : -1) * 2.4, -DRIVE_LIMIT, DRIVE_LIMIT);
        addScore('style', 110); addOverdrive(7);
        _fxOpts.heavy = 1; _fxOpts.dt = 0; _fxOpts.scale = 1; _fxOpts.tierScale = 1;
        _fxOpts.dirX = 0; _fxOpts.dirY = 0.3; _fxOpts.dirZ = -1; _fxOpts.personal = p === G.player ? 1 : 0; _fxOpts.emit = 1;
        fxImpactEvent(FX_RAM_SPEC, cx, cy + 0.6, cz, _fxOpts);
        worldPop('撞飞悬浮车', cx, cy + 1.6, cz, 'ram');
        if (p === G.player) {
          SFX.itemUse('ramSmash');
          addFeed('重装冲撞 · 撞飞悬浮车 +110', 'gold');
        }
        mpHostEvent(p.seat, { e: 'ramSmash', kind: 'traffic', who: p.seat, tgt: p.seat, z: car.curZ, lat: car.lat });
      } else if (p.invuln <= 0 && p.shieldT > 0) {
        car.knockedT = 1.0; car.wobble = 1.2;
        breakShield(p, '弹开悬浮车免翻车', cx, cy, cz);
      } else if (p.invuln <= 0) {
        car.wobble = 1;
        fxSparks(cx, cy, cz, 0, 0.5, -1, 24, [1.0, 0.55, 0.2], 15);
        playerCrash(p, '撞上悬浮车', true);
        break;
      }
    }
    // near miss: reward the frame the player's front crosses the car's front
    // shortcut: braking to re-pass the same car can farm rewards; tune if it dominates.
    if (p.alive && prevZ <= car.prevZ + dims.hl && p.z > car.curZ + dims.hl &&
        latGap >= clearance && latGap < clearance + 1.35 && G.raceTime - (p.nearCd[i] ?? -99) > 1.4) {
      p.nearCd[i] = G.raceTime;
      p.nearBoostT = 0.4;
      const nitroBefore = p.nitro, odBefore = p.overdrive;
      addScore('style', 85); addNitro(10); addOverdrive(6); statsAdd('nearMisses');
      if (p === G.player && typeof achSyncRunStats === 'function') achSyncRunStats(G.player);
      const nitroGain = Math.round(p.nitro - nitroBefore), odGain = Math.round(p.overdrive - odBefore);
      p.comboTime = Math.max(p.comboTime, 1.2);
      const nx = centerX(p.z) - (p.lat + car.lat) * 0.5, ny = roadY(p.z, p.lat) + 2.3, nz = p.z;
      if (p === G.player) {
        SFX.whoosh(1.35);
        uiPulseNearGain(nitroGain > 0, odGain > 0);
        fxCameraKick(0.26);
        G.fx.boostVis = Math.max(G.fx.boostVis, 0.6);
        fxStreamlineAt(p);
      }
      fxSparks(nx, ny - 0.7, nz, 0, 0.5, -1, 12, [0.38, 0.8, 1.0], 9);
      mpHostEvent(p.seat, { e: 'near', who: p.seat, tgt: p.seat, dodge: 85, nitro: nitroGain, od: odGain, z: p.z, lat: p.lat });
      fxGlow(nx, ny - 0.7, nz, 0.8, [0.5, 0.85, 1.0], 0.5, 0.18, { kind: 2, rotVel: 3 });
    }
  }
  // sectors
  while (p.nextSectorIdx < SECTORS.length && p.z >= SECTORS[p.nextSectorIdx]) {
    onSectorCrossed(p, p.nextSectorIdx);
    p.nextSectorIdx++;
  }
  // finish
  if (p.z >= FINISH_Z) finishRace(p);
}

function onSectorCrossed(p, idx) {
  bindStats(p);
  const dist = DISTRICTS[districtAt(Math.min(SECTORS[idx], TRACK_LEN - 1))];
  addScore('sector', 500);
  addNitro(18); addOverdrive(8);
  p.health = Math.min(p.maxHealth, p.health + 6);
  statsAdd('sectors');
  fxRingAtPlayer(2.4, dist.a, 0.75, 0.5, 36, p);
  if (p === G.player) {
    uiBanner(dist.name, '赛段突破 +500 // ' + dist.tagline, 'sector', dist.index, dist.en);
    fxFlash(0.26); fxGlitch(0.32); fxChroma(0.5);
    addFeed('赛段突破 · ' + dist.name + '  +500', 'good');
    SFX.sector(idx);
  }
  mpHostEvent(p.seat, { e: 'sector', i: idx, who: p.seat, tgt: p.seat, z: p.z, lat: p.lat });
}

// ---------------------------------------------------------------------------
// Player FX (nitro flames, tire spray, overdrive aura)
// ---------------------------------------------------------------------------
// Hoisted constant RGB literals (avoid per-frame/per-particle array allocs).
const _FX_OVER_A = [1.0, 0.42, 0.08];
const _FX_OVER_B = [1.0, 0.85, 0.35];
const _FX_OVER_E = [1.0, 0.7, 0.2];
const _FX_BOOST_FALLBACK = [[0.25, 0.78, 1.0], [0.9, 0.96, 1.0], [0.55, 0.96, 1.0]];
const _FX_HELL_CORE = [0.65, 0.04, 0.06];
const _FX_HELL_TIP = [1, 0.96, 0.72];
const _FX_SHIELD = [0.25, 0.9, 1.0];
const _FX_RAM_A = [1.0, 0.3, 0.04];
const _FX_RAM_B = [1.0, 0.85, 0.3];
const _FX_WEAPON = [1.0, 0.28, 0.86];
const _FX_WEAPON_GLOW = [0.6, 0.85, 1.0];
const _FX_WEAPON_HIT_A = [1.0, 0.25, 0.85];
const _FX_WEAPON_HIT_B = [0.72, 0.55, 1.0];
const _FX_WEAPON_HIT_GLOW = [1.0, 0.3, 0.85];
const _FX_AI_FIERY_A = [1.0, 0.42, 0.06];
const _FX_AI_FIERY_B = [1.0, 0.86, 0.3];
const _FX_AI_CYAN_A = [0.2, 0.72, 1.0];
const _FX_AI_CYAN_B = [0.82, 0.96, 1.0];
// Reusable scratch color buffers for zero-alloc per-particle FX handoff
// (fxGlow/fxSmoke copy channels synchronously, so sharing is safe).
const _fxCol3 = [0, 0, 0];
const _fxAuraMixA = [0, 0, 0], _fxAuraMixB = [0, 0, 0], _fxAuraMixE = [0, 0, 0];
// Hoisted default boost ranges (avoid per-frame array literals in pickArr defaults).
const _FX_DEF_SIZE = [0.15, 0.26];
const _FX_DEF_LENGTH = [0.25, 0.40];
const _FX_DEF_LIFE = [0.16, 0.32];
const _FX_DEF_GROW = [0.8, 1.2];
const _FX_DEF_EMBER_SIZE = [0.05, 0.08];
const _FX_DEF_EMBER_LIFE = [0.35, 0.65];

function emitRiderFX(p, dt, isPlayer) {
  const fxOwnerTag = 1 + ((p.seat | 0) & 3);
  if (!p.alive) {
    if (typeof fxShieldAuraOff === 'function') fxShieldAuraOff(fxOwnerTag);
    if (typeof fxArcaneSigilOff === 'function') fxArcaneSigilOff(fxOwnerTag);
    return;
  }
  if (p === G.player && dt > 0 && typeof primeCameraForFx === 'function') primeCameraForFx(dt);
  let fxOwnerRoom = dt > 0 ? fxRiderOwnerRoom(fxOwnerTag) : 0;
  const seatBase = ((p.seat | 0) & 3) * 6;
  const boosting = p.boosting || (p._previewBoostT > 0);
  const over = (p.overdriveT > 0) || (p._previewAuraT > 0);
  p._fxAcc = (p._fxAcc || 0) + dt;
  // tire spray / mist at speed (suppressed for frozen preview stages except the spray target)
  const previewNoSpray = typeof PREVIEW !== 'undefined' && PREVIEW.enabled && PREVIEW.simFrozen && PREVIEW.target !== 'fx.tire.spray';
  const fx0 = centerX(p.z) - p.lat, fy0 = roadY(p.z, p.lat);
  const dx = centerXd(p.z), yaw = Math.atan(dx);
  const backX = -Math.sin(yaw), backZ = -Math.cos(yaw); // approx backward
  if (!previewNoSpray && dt > 0 && !boosting) {
    _fxTireOpts.heavy = 0; _fxTireOpts.dt = dt; _fxTireOpts.accSlot = seatBase;
    _fxTireOpts.scale = 1; _fxTireOpts.scaleY = 1; _fxTireOpts.tierScale = 1;
    _fxTireOpts.rateScale = 0.55 + p.speed * 0.014; _fxTireOpts.noSmoke = 0; _fxTireOpts.rot = 0;
    _fxTireOpts.dirX = backX; _fxTireOpts.dirY = 0.2; _fxTireOpts.dirZ = backZ;
    _fxTireOpts.personal = 0; _fxTireOpts.emit = 1;
    _fxTireOpts.owner = fxOwnerTag; _fxTireOpts.ownerRoom = fxOwnerRoom;
    fxOwnerRoom = Math.max(0, fxOwnerRoom - fxEmitLayered(FX_TIRE_SPRAY_SPEC, fx0, fy0 + 0.35, p.z - 1.0, _fxTireOpts));
  }
  // nitro / overdrive flames & embers from exhausts (layered descriptors)
  // Boost envelope: 80ms preheat (scale 0.6->0.9, rate 0.6->0.9), 120ms burst
  // (rate x1.6, length x1.2), steady, then 180ms easeOutCubic release to zero.
  let boostEnvMode = 0, boostEnvRate = 1, boostEnvScale = 1, boostEnvLen = 1;
  let boostIgnite = false;
  if (boosting) {
    if (!((p._plumeOnT || 0) > 0)) boostIgnite = true;
    p._plumeOnT = Math.min(1, (p._plumeOnT || 0) + dt);
    p._plumeOffT = 0;
    const envT = p._plumeOnT;
    if (envT < 0.08) {
      const u = envT / 0.08;
      boostEnvRate = 0.6 + 0.3 * u;
      boostEnvScale = 0.6 + 0.3 * u;
    } else if (envT < 0.20) {
      boostEnvRate = 1.6;
      boostEnvScale = 0.9 + 0.1 * ((envT - 0.08) / 0.12);
      boostEnvLen = 1.2;
    }
    boostEnvMode = 1;
  } else if ((p._plumeOnT || 0) > 0) {
    p._plumeOnT = 0;
    if (!((p._plumeOffT || 0) > 0)) p._plumeOffT = 0.18;
  }
  if (!boosting && (p._plumeOffT || 0) > 0) {
    const rem = Math.max(0, p._plumeOffT - dt);
    p._plumeOffT = rem;
    if (rem > 0) {
      const u = rem / 0.18;
      boostEnvRate = fxEaseOutCubic(u);
      boostEnvScale = 0.9;
      boostEnvMode = 2;
    }
  }
  if (boosting || over || boostEnvMode === 2) {
    const cos = _riderCos(p);
    const boostId = cos && cos.fxBoost;
    const boostFxP = (typeof getCosmeticFx === 'function') ? getCosmeticFx('fxBoost', boostId) : null;
    const auraIdP = cos && cos.fxAura;
    const auraFxP = (typeof getCosmeticFx === 'function') ? getCosmeticFx('fxAura', auraIdP) : null;
    if (boostEnvMode > 0) {
      const bSpec = (boostFxP && boostFxP.layers) ? boostFxP : FX_NITRO_PLUME_SPEC;
      // Twin exhausts emit every frame with independent rate accumulators (slots +1/+5)
      // and inherit the rider's forward velocity so the plumes stream coherently with
      // the bike instead of breaking into sparse world-space dashes.
      const frozenPreview = typeof PREVIEW !== 'undefined' && PREVIEW.enabled && PREVIEW.simFrozen;
      const carrySpeed = frozenPreview ? 0 : (p.speed || 0);
      _fxBoostOpts.heavy = 0; _fxBoostOpts.dt = dt;
      // twin-exhaust midpoint in bike-local space (±0.305, 0.832, -1.04)
      const bx = fx0 + backX * 1.04, by = fy0 + 0.82, bz = p.z + backZ * 1.04;
      if (boostIgnite && dt > 0) {
        _fxBoostBurstOpts.heavy = 1; _fxBoostBurstOpts.dt = 0; _fxBoostBurstOpts.accSlot = seatBase + 5;
        _fxBoostBurstOpts.scale = 1; _fxBoostBurstOpts.scaleY = 1; _fxBoostBurstOpts.tierScale = 1;
        _fxBoostBurstOpts.rateScale = 1; _fxBoostBurstOpts.noSmoke = 0; _fxBoostBurstOpts.rot = 0;
        _fxBoostBurstOpts.dirX = 0; _fxBoostBurstOpts.dirY = 0; _fxBoostBurstOpts.dirZ = 0;
        _fxBoostBurstOpts.velX = 0; _fxBoostBurstOpts.velY = 0; _fxBoostBurstOpts.velZ = 0;
        _fxBoostBurstOpts.personal = 0; _fxBoostBurstOpts.emit = 1;
        _fxBoostBurstOpts.owner = fxOwnerTag; _fxBoostBurstOpts.ownerRoom = fxOwnerRoom;
        fxOwnerRoom = Math.max(0, fxOwnerRoom - fxEmitLayered(bSpec, bx, by, bz, _fxBoostBurstOpts));
      }
      _fxBoostOpts.scale = boostEnvScale; _fxBoostOpts.scaleY = boostEnvLen; _fxBoostOpts.tierScale = 1;
      _fxBoostOpts.rateScale = boostEnvRate; _fxBoostOpts.noSmoke = 0; _fxBoostOpts.rot = 0;
      _fxBoostOpts.dirX = backX; _fxBoostOpts.dirY = -0.03; _fxBoostOpts.dirZ = backZ;
      _fxBoostOpts.velX = -backX * carrySpeed; _fxBoostOpts.velY = 0; _fxBoostOpts.velZ = -backZ * carrySpeed;
      _fxBoostOpts.personal = 0; _fxBoostOpts.emit = 1;
      const qB = getQualityPreset();
      _fxBoostOpts.ownerReserve = qB.fxTier >= 2 ? 14 : (qB.fxTier === 1 ? 10 : 8);
      const rearSym = (!(typeof PREVIEW !== 'undefined' && PREVIEW.enabled) && typeof CAM !== 'undefined' && CAM.right && CAM.up)
        ? ((1 - Math.sqrt(CAM.right[2] * CAM.right[2] + CAM.up[2] * CAM.up[2])) > 0.72) : false;
      _fxBoostOpts.rearView = rearSym ? 1 : 0;
      _fxBoostOpts.owner = fxOwnerTag;
      _fxBikeExhaustSetup(p, G.time, rearSym);
      // Register both live exhaust anchors each step so anchored main plasma layers follow
      // the mouth through strafing/lean instead of leaving stale world-X ghost columns.
      const seatTag = (p.seat | 0) & 3;
      const anchorR = 1 + seatTag * 2, anchorL = anchorR + 1;
      fxSetExhaustAnchor(anchorR, _fxJetMouthR[0], _fxJetMouthR[1], _fxJetMouthR[2], _fxJetDirR[0], _fxJetDirR[1], _fxJetDirR[2]);
      fxSetExhaustAnchor(anchorL, _fxJetMouthL[0], _fxJetMouthL[1], _fxJetMouthL[2], _fxJetDirL[0], _fxJetDirL[1], _fxJetDirL[2]);
      // Side +1 (local +x): first accumulator slot, then side -1 (local -x).
      _fxBoostOpts.accSlot = seatBase + 1; _fxBoostOpts.ownerRoom = fxOwnerRoom; _fxBoostOpts.anchor = anchorR;
      _fxBoostOpts.dirX = _fxJetDirR[0]; _fxBoostOpts.dirY = _fxJetDirR[1]; _fxBoostOpts.dirZ = _fxJetDirR[2];
      fxOwnerRoom = Math.max(0, fxOwnerRoom - fxEmitLayered(bSpec, _fxJetMouthR[0], _fxJetMouthR[1], _fxJetMouthR[2], _fxBoostOpts));
      _fxBoostOpts.accSlot = seatBase + 5; _fxBoostOpts.ownerRoom = fxOwnerRoom; _fxBoostOpts.anchor = anchorL;
      _fxBoostOpts.dirX = _fxJetDirL[0]; _fxBoostOpts.dirY = _fxJetDirL[1]; _fxBoostOpts.dirZ = _fxJetDirL[2];
      fxOwnerRoom = Math.max(0, fxOwnerRoom - fxEmitLayered(bSpec, _fxJetMouthL[0], _fxJetMouthL[1], _fxJetMouthL[2], _fxBoostOpts));
      _fxBoostOpts.anchor = 0;
      if (bSpec.arcaneCircle) {
        // Astral Thunder Circle overlay: carrier-locked magic circle + 6 anchored ribbons at the twin-exhaust midpoint.
        if (boostEnvMode === 1) {
          if (typeof fxArcaneSigilOn === 'function') fxArcaneSigilOn(fxOwnerTag, bx, by, bz, 0.90);
        } else {
          if (typeof fxArcaneSigilTrack === 'function') fxArcaneSigilTrack(fxOwnerTag, bx, by, bz, 0.90);
          if (typeof fxArcaneSigilOff === 'function') fxArcaneSigilOff(fxOwnerTag);
        }
      }
      if (bSpec.roadGlow || bSpec.groundSigil) {
        if (boostEnvMode === 1) {
          if (bSpec.roadGlow && typeof fxRoadGlowOn === 'function') {
            // Soft wet-road reflection pool spanning behind the twin exhausts (no rune pattern).
            const rgZ = p.z + backZ * 2.3;
            const rgX = centerX(rgZ) - p.lat;
            const rgY = roadY(rgZ, p.lat) + 0.035;
            fxRoadGlowOn(fxOwnerTag, rgX, rgY, rgZ, 0.56, 1.55);
          }
          if (bSpec.groundSigil && typeof fxGroundSigilOn === 'function') {
            const gsZ = p.z + backZ * 1.45;
            const gsX = centerX(gsZ) - p.lat;
            const gsY = roadY(gsZ, p.lat) + 0.05;
            fxGroundSigilOn(fxOwnerTag, gsX, gsY, gsZ, 1.34);
          }
        } else {
          if (typeof fxRoadGlowOff === 'function') fxRoadGlowOff(fxOwnerTag);
          if (typeof fxGroundSigilOff === 'function') fxGroundSigilOff(fxOwnerTag);
        }
      }
      if (boostEnvMode === 1 && bSpec.feedback && bSpec.feedback.light && bSpec.feedback.light[0] > 0) fxLight(fx0, fy0 + 0.8, p.z - 0.6, bSpec.feedback.light, bSpec.feedback.lightColor);
    }
    if (over) {
      const aSpec = (auraFxP && auraFxP.layers) ? auraFxP : FX_OVERDRIVE_RINGS_SPEC;
      _fxAuraOpts.heavy = 0; _fxAuraOpts.dt = dt; _fxAuraOpts.accSlot = seatBase + 2;
      _fxAuraOpts.scale = 1; _fxAuraOpts.scaleY = 1; _fxAuraOpts.tierScale = 1;
      _fxAuraOpts.rateScale = 1; _fxAuraOpts.noSmoke = 0; _fxAuraOpts.rot = 0;
      _fxAuraOpts.dirX = 0; _fxAuraOpts.dirY = 0; _fxAuraOpts.dirZ = 0;
      _fxAuraOpts.personal = 0; _fxAuraOpts.emit = 1;
      _fxAuraOpts.owner = fxOwnerTag; _fxAuraOpts.ownerRoom = fxOwnerRoom;
      fxOwnerRoom = Math.max(0, fxOwnerRoom - fxEmitLayered(aSpec, fx0, fy0 + 0.45, p.z - 0.3, _fxAuraOpts));
    }
  }
  // energy shield: carrier-locked persistent aura overlay around the bike
  if (p.shieldT > 0 && dt > 0) {
    if (typeof fxShieldAuraOn === 'function') fxShieldAuraOn(fxOwnerTag, fx0, fy0 + 0.9, p.z);
  } else if (typeof fxShieldAuraOff === 'function') {
    fxShieldAuraOff(fxOwnerTag);
  }
  // juggernaut ram: dense fiery orange-gold sparks & glow front-to-back
  if (p.ramT > 0) {
    _fxTireOpts.heavy = 0; _fxTireOpts.dt = dt; _fxTireOpts.accSlot = seatBase + 3;
    _fxTireOpts.scale = 1; _fxTireOpts.scaleY = 1; _fxTireOpts.tierScale = 1;
    _fxTireOpts.rateScale = 1; _fxTireOpts.noSmoke = 0; _fxTireOpts.rot = 0;
    _fxTireOpts.dirX = backX; _fxTireOpts.dirY = 0.2; _fxTireOpts.dirZ = backZ;
    _fxTireOpts.personal = 0; _fxTireOpts.emit = 1;
    _fxTireOpts.owner = fxOwnerTag; _fxTireOpts.ownerRoom = fxOwnerRoom;
    fxOwnerRoom = Math.max(0, fxOwnerRoom - fxEmitLayered(FX_RAM_SPEC, fx0, fy0 + 0.6, p.z - 0.3, _fxTireOpts));
  }
  // berserk weapon: subtle magenta electric sparks (equipped weapon palette), inheriting
  // the rider's forward speed so the aura streams with the bike instead of trailing behind it
  const wState = heldWeaponState(p);
  if (wState.held) {
    const frozenPreview = typeof PREVIEW !== 'undefined' && PREVIEW.enabled && PREVIEW.simFrozen;
    const carrySpeed = frozenPreview ? 0 : (p.speed || 0);
    const wSpec = _weaponInfuseSpecById(wState.cosmeticId || '');
    _fxWeaponOpts.heavy = 0; _fxWeaponOpts.dt = dt; _fxWeaponOpts.accSlot = seatBase + 4;
    _fxWeaponOpts.scale = 1; _fxWeaponOpts.scaleY = 1; _fxWeaponOpts.tierScale = 1;
    _fxWeaponOpts.rateScale = 1; _fxWeaponOpts.noSmoke = 0; _fxWeaponOpts.rot = 0;
    _fxWeaponOpts.dirX = 0; _fxWeaponOpts.dirY = 0.4; _fxWeaponOpts.dirZ = backZ;
    _fxWeaponOpts.velX = -backX * carrySpeed; _fxWeaponOpts.velY = 0; _fxWeaponOpts.velZ = -backZ * carrySpeed;
    _fxWeaponOpts.personal = 0; _fxWeaponOpts.emit = 1;
    _fxWeaponOpts.owner = fxOwnerTag; _fxWeaponOpts.ownerRoom = fxOwnerRoom;
    fxOwnerRoom = Math.max(0, fxOwnerRoom - fxEmitLayered(wSpec, fx0, fy0 + 0.7, p.z + 0.2, _fxWeaponOpts));
  }
}

function emitAIBikeGlow(ai, dt) {
  if (!ai.alive || ai.finished) return;
  const p = nearestHumanTo(ai);
  const dz = Math.abs(ai.z - p.z);
  const playerDz = G.player ? Math.abs(ai.z - G.player.z) : dz;
  const aiTireSlot = 24 + ((ai.id | 0) % 24);
  const aiFlameSlot = 48 + ((ai.id | 0) % 24);
  const aiOwnerTag = 100 + (ai.id | 0);
  const fx0 = centerX(ai.z) - ai.lat, fy0 = roadY(ai.z, ai.lat);
  const dx = centerXd(ai.z), yaw = Math.atan(dx);
  const backX = -Math.sin(yaw), backZ = -Math.cos(yaw);
  let aiRoom = ((dz < 40 || (ai.boosting && playerDz <= 100)) && dt > 0) ? fxRiderOwnerRoom(aiOwnerTag) : 0;
  // tires spray for nearby AIs (LOD: only within 40m, scaled rate)
  if (dz < 40 && dt > 0) {
    _fxAiOpts.heavy = 0; _fxAiOpts.dt = dt; _fxAiOpts.accSlot = aiTireSlot;
    _fxAiOpts.scale = 1; _fxAiOpts.scaleY = 1; _fxAiOpts.tierScale = 1;
    _fxAiOpts.rateScale = 0.5 + ai.speed * 0.008; _fxAiOpts.noSmoke = 0; _fxAiOpts.rot = 0;
    _fxAiOpts.dirX = backX; _fxAiOpts.dirY = 0.2; _fxAiOpts.dirZ = backZ;
    _fxAiOpts.velX = 0; _fxAiOpts.velY = 0; _fxAiOpts.velZ = 0;
    _fxAiOpts.personal = 0; _fxAiOpts.emit = 1;
    _fxAiOpts.owner = aiOwnerTag; _fxAiOpts.ownerRoom = aiRoom;
    aiRoom = Math.max(0, aiRoom - fxEmitLayered(FX_TIRE_SPRAY_SPEC, fx0, fy0 + 0.35, ai.z - 0.9, _fxAiOpts));
  }
  // visible AI nitro / summon exhaust streams (descriptor-driven, LOD > 60m: x0.6 rate, no smoke)
  if (ai.boosting && playerDz <= 100 && dt > 0) {
    const fiery = ai.boss || ai.nitroKind === 'summon';
    const spec = fiery ? FX_AI_EXHAUST_FIERY_SPEC : FX_AI_EXHAUST_CYAN_SPEC;
    const far = dz > 60;
    const aiCarry = ai.speed || 0;
    _fxAiOpts.heavy = 0; _fxAiOpts.dt = dt; _fxAiOpts.accSlot = aiFlameSlot;
    _fxAiOpts.scale = far ? 0.8 : 1; _fxAiOpts.scaleY = 1; _fxAiOpts.tierScale = 1;
    _fxAiOpts.rateScale = far ? 0.6 : 1; _fxAiOpts.noSmoke = far ? 1 : 0; _fxAiOpts.rot = 0;
    _fxAiOpts.dirX = backX; _fxAiOpts.dirY = -0.03; _fxAiOpts.dirZ = backZ;
    _fxAiOpts.velX = -backX * aiCarry; _fxAiOpts.velY = 0; _fxAiOpts.velZ = -backZ * aiCarry;
    _fxAiOpts.personal = 0; _fxAiOpts.emit = 1;
    _fxAiOpts.rearView = (typeof CAM !== 'undefined' && CAM.right && CAM.up)
      ? ((1 - Math.sqrt(CAM.right[2] * CAM.right[2] + CAM.up[2] * CAM.up[2])) > 0.72 ? 1 : 0) : 0;
    _fxAiOpts.owner = aiOwnerTag;
    _fxBikeExhaustSetup(ai, G.time, false);
    const aiAnchorR = 9 + ((ai.id | 0) % 24) * 2, aiAnchorL = aiAnchorR + 1;
    fxSetExhaustAnchor(aiAnchorR, _fxJetMouthR[0], _fxJetMouthR[1], _fxJetMouthR[2], _fxJetDirR[0], _fxJetDirR[1], _fxJetDirR[2]);
    fxSetExhaustAnchor(aiAnchorL, _fxJetMouthL[0], _fxJetMouthL[1], _fxJetMouthL[2], _fxJetDirL[0], _fxJetDirL[1], _fxJetDirL[2]);
    _fxAiOpts.accSlot = aiFlameSlot; _fxAiOpts.ownerRoom = aiRoom; _fxAiOpts.anchor = aiAnchorR;
    _fxAiOpts.dirX = _fxJetDirR[0]; _fxAiOpts.dirY = _fxJetDirR[1]; _fxAiOpts.dirZ = _fxJetDirR[2];
    aiRoom = Math.max(0, aiRoom - fxEmitLayered(spec, _fxJetMouthR[0], _fxJetMouthR[1], _fxJetMouthR[2], _fxAiOpts));
    _fxAiOpts.accSlot = 72 + ((ai.id | 0) % 24); _fxAiOpts.ownerRoom = aiRoom; _fxAiOpts.anchor = aiAnchorL;
    _fxAiOpts.dirX = _fxJetDirL[0]; _fxAiOpts.dirY = _fxJetDirL[1]; _fxAiOpts.dirZ = _fxJetDirL[2];
    aiRoom = Math.max(0, aiRoom - fxEmitLayered(spec, _fxJetMouthL[0], _fxJetMouthL[1], _fxJetMouthL[2], _fxAiOpts));
    _fxAiOpts.anchor = 0;
  }
}

// ---------------------------------------------------------------------------
// Update loops
// ---------------------------------------------------------------------------
function updateTraffic(dt) {
  let leadZ = G.player ? G.player.z : 0;
  if (G.humans && G.humans.length) {
    leadZ = -Infinity;
    for (const h of G.humans) if (h && h.z > leadZ) leadZ = h.z;
    if (!isFinite(leadZ)) leadZ = G.player ? G.player.z : 0;
  }
  const awakeZ = leadZ + 480;
  for (let i = 0; i < G.traffic.length; i++) {
    const car = G.traffic[i];
    car.prevZ = car.curZ;
    if (car.knockedT > 0) car.knockedT = Math.max(0, car.knockedT - dt);
    if (!car.awake) {
      // Sleeping distant cars (far ahead of every racer) skip all motion work.
      if (car.curZ > awakeZ) {
        if (car.wobble > 0.001) car.wobble = damp(car.wobble, 0, 2.5, dt);
        continue;
      }
      car.awake = true;
    }
    const spdMult = car.knockedT > 0 ? 0.45 : 1.0;
    car.curZ = Math.min(car.curZ + car.def.speed * spdMult * dt, FINISH_Z + 190);
    if (car.wobble > 0.001) car.wobble = damp(car.wobble, 0, 2.5, dt);
  }
}

function updateHuman(p, K, dt) {
  bindStats(p);
  if (p.finished) {
    p.speed = Math.max(4, p.speed * Math.exp(-2.2 * dt));
    p.z += p.speed * dt; p.lat = damp(p.lat, 0.2, 1.3, dt); p.lean = damp(p.lean, 0, 3, dt);
    p.steerVis = damp(p.steerVis, 0, 4, dt); p.wheelAngle += p.speed * dt / WHEEL_RADIUS;
    p.blocking = false; p.attackAnim = null; p.overdriveT = 0; p.boosting = false; p.invuln = 99;
    p.drafting = false; p.draftT = 0; p.draftCharge = 0; p._wasDraft = false;
    p.ramT = 0; p.shieldT = 0; p.weaponT = 0; p.weaponCharges = 0; p.empSlowT = 0;
    if (p.alive) emitRiderFX(p, dt, true);
    if (p === G.player) SFX.engine(p, dt);
    return;
  }
  if (p.crashTimer > 0) {
    p.crashTimer -= dt;
    p.speed = 0; p.latVel = 0; p.boosting = false; p.blocking = false; p.attackAnim = null; p._wasBoost = false;
    p.drafting = false; p.draftT = 0; p.draftCharge = 0; p._wasDraft = false;
    if (p === G.player) SFX.engine(p, dt);
    if (p.crashTimer <= 0) respawnPlayer(p);
    return;
  }
  if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
  if (p.hitFlinch > 0) p.hitFlinch = Math.max(0, p.hitFlinch - dt * 4.6);
  if (p.attackCooldown > 0) p.attackCooldown -= dt;
  if (p.parryLock > 0) p.parryLock -= dt;
  if (p.shieldT > 0) p.shieldT = Math.max(0, p.shieldT - dt);
  if (p.ramT > 0) p.ramT = Math.max(0, p.ramT - dt);
  if (p.empSlowT > 0) p.empSlowT = Math.max(0, p.empSlowT - dt);
  if (p.lightningSlowT > 0) p.lightningSlowT = Math.max(0, p.lightningSlowT - dt);
  if (p.lightningRes > 0) {
    p.lightningResT -= dt;
    if (p.lightningResT <= 0) {
      p.lightningRes = Math.max(0, p.lightningRes - 1);
      p.lightningResT = p.lightningRes > 0 ? LIGHTNING_RES_DECAY_SEC : 0;
    }
  }
  updateSlipstream(p, dt);

  const throttle = !!(K.KeyW || K.ArrowUp);
  const brake = !!(K.KeyS || K.ArrowDown);
  const steer = (K.KeyD || K.ArrowRight ? 1 : 0) - (K.KeyA || K.ArrowLeft ? 1 : 0);

  // ---- block / guard ----
  const wantBlock = !!(K.ShiftLeft || K.ShiftRight) && p.guard > 0.5 && !p.attackAnim;
  if (wantBlock) {
    if (!p.blocking) { p.blocking = true; p.blockT = 0; }
    else p.blockT += dt;
    p.guard = Math.max(0, p.guard - 22 * dt);
    p.guardRegenDelay = 0.65;
    if (p.guard <= 0.5) p.blocking = false;
  } else {
    p.blocking = false;
    p.guardRegenDelay -= dt;
    if (p.guardRegenDelay <= 0) p.guard = Math.min(p.guardMax, p.guard + 19 * dt);
  }

  // ---- combo timer ----
  if (p.combo > 0) {
    p.comboTime -= dt;
    if (p.comboTime <= 0) { p.combo = 0; p.comboTime = 0; }
  }

  // ---- overdrive ----
  const over = p.overdriveT > 0;
  if (over) {
    p.overdriveT -= dt;
    if (p.overdriveT <= 0) {
      p.overdriveT = 0; p.overdrive = 0;
      if (p === G.player) uiBanner('超频结束', 'OVERDRIVE COOLDOWN // 继续攒能量', 'small');
      mpHostEvent(p.seat, { e: 'overEnd', who: p.seat, tgt: p.seat });
    }
  } else if (p.overdrive >= 100) {
      activateOverdrive(p);
  }

  // ---- attack animation / hit frame ----
  if (p.attackAnim) {
    const a = p.attackAnim;
    a.t += dt;
    // Explicit swing state machine: windup -> active(strike) -> recovery -> idle.
    a.phase = _attackPhaseOfAnim(a);
    if (!a.hitDone && a.t >= a.hitAt) {
      a.hitDone = true;
      resolvePlayerAttack(p, a.side, a.attackClass || a.kind);
      if (G.state !== 'race' || !p.alive) return;
    }
    if (a.t >= a.dur) p.attackAnim = null;
  }

  // ---- nitro & speed ----
  const overNow = p.overdriveT > 0;
  const canBoost = !!(K.Space) && !brake && !p.blocking &&
    (p.boosting ? p.nitro > BOOST_STOP_NITRO : p.nitro >= p.nitroMax * BOOST_START_FRAC);
  p.boosting = canBoost;
  if (canBoost) {
    const drain = p.spec.boostDrain * (overNow ? 0.5 : 1.0);
    p.nitro = Math.max(0, p.nitro - drain * dt);
    statsAdd('boostTime', dt);
    if (!p._wasBoost) { if (p === G.player) SFX.nitro(true); mpHostEvent(p.seat, { e: 'boost', who: p.seat, tgt: p.seat, a: 1 }); p._wasBoost = true; }
  } else {
    if (p._wasBoost) { if (p === G.player) SFX.nitro(false); mpHostEvent(p.seat, { e: 'boost', who: p.seat, tgt: p.seat, a: 0 }); p._wasBoost = false; }
    p.nitro = Math.min(p.nitroMax, p.nitro + (1.45 * p.spec.regen + (overNow ? 2.4 : 0)) * dt);
  }
  const baseMax = p.spec.speedMax * (overNow ? 1.07 : 1.0) * (p.blocking ? 0.9 : 1.0);
  let targetMax = canBoost ? (p.spec.speedMax + 19.0 * p.spec.boostPower + (overNow ? 2.5 : 0)) : baseMax;
  if (p.nearBoostT > 0) {
    p.nearBoostT = Math.max(0, p.nearBoostT - dt);
    targetMax += 3;
  }
  if (p.ramT > 0) targetMax += 7.0;
  const draftActive = p.drafting || p.draftT > 0;
  if (draftActive) targetMax += 7.5 * Math.max(p.draftCharge || 0, p.draftT > 0 ? 0.65 : 0);
  if (p.empSlowT > 0) targetMax *= 0.75;
  if (p.lightningSlowT > 0) targetMax *= 0.66;
  const accel = p.spec.accel * (canBoost ? 1.78 : 1.0) * (overNow ? 1.06 : 1.0) * (p.empSlowT > 0 ? 0.85 : 1.0) * (p.lightningSlowT > 0 ? 0.78 : 1.0) * (draftActive ? 1.26 : 1.0);
  if (brake) p.speed = moveToward(p.speed, 8, 38 * dt);
  else if (canBoost || throttle) p.speed = moveToward(p.speed, targetMax, accel * dt);
  else p.speed = moveToward(p.speed, Math.min(targetMax, p.spec.speedMax * 0.48), 7.5 * dt);

  // ---- lateral physics ----
  const steerMul = (p.spec.steerAccel / 47) * (p.blocking ? 0.82 : 1.0) * (overNow ? 1.08 : 1.0);
  p.latVel += steer * p.spec.steerAccel * steerMul * dt;
  p.latVel += centerXdd(p.z) * p.speed * p.speed * 0.62 * dt;
  p.latVel = damp(p.latVel, 0, 4.3, dt);
  const lmax = p.spec.latMax * 1.2;
  p.latVel = clamp(p.latVel, -lmax, lmax);
  p.lat += p.latVel * dt;
  if (p.lat > DRIVE_LIMIT) {
    if (p.latVel > 1.2) edgeScrape(p, 1, dt);
    p.lat = DRIVE_LIMIT; p.latVel = Math.min(0, p.latVel);
  } else if (p.lat < -DRIVE_LIMIT) {
    if (p.latVel < -1.2) edgeScrape(p, -1, dt);
    p.lat = -DRIVE_LIMIT; p.latVel = Math.max(0, p.latVel);
  }

  // ---- advance ----
  p.z += p.speed * dt;
  p.wheelAngle += p.speed * dt / WHEEL_RADIUS;
  p.steerVis = damp(p.steerVis, clamp(p.latVel / (p.spec.latMax * 0.55) + steer * 0.22, -1, 1), 9, dt);
  const leanT = clamp(p.latVel / p.spec.latMax, -1, 1) * 0.55 + steer * 0.08;
  p.lean = damp(p.lean, leanT, 9, dt);
  p.stats.time = G.raceTime;
  p.stats.topSpeed = Math.max(p.stats.topSpeed, p.speed);
  p.stats.distance = Math.max(p.stats.distance, p.z);

  checkHumanWorld(p, dt);
  if (G.state !== 'race') { if (p === G.player) SFX.engine(p, dt); return; }
  if (p.alive) emitRiderFX(p, dt, true);
  if (p === G.player) SFX.engine(p, dt);
}

function updateRace(dt) {
  G.raceTime += dt;
  if (G.summonGlobalCd > 0) G.summonGlobalCd = Math.max(0, G.summonGlobalCd - dt);
  G._achSyncAcc = (G._achSyncAcc || 0) + dt;
  if (G._achSyncAcc >= 0.2) {
    G._achSyncAcc = 0;
    if (typeof achSyncRunStats === 'function') achSyncRunStats(G.player);
  }
  updateTraffic(dt);
  for (const h of G.humans) {
    if (!h.finished) { bindStats(h); h.stats.time = G.raceTime; }
    updateHuman(h, h === G.player ? INPUT.keys : (h.input || {}), dt);
  }
  if (G.state !== 'race') return;
  // AI update
  for (let i = 0; i < G.ais.length; i++) {
    const ai = G.ais[i];
    updateAI(ai, dt);
    if (ai.alive) emitAIBikeGlow(ai, dt);
  }
  separateRacers(dt);
  updateWrecks(dt);
  // ranks
  for (const h of G.humans) {
    if (h.finished) h.rank = h.placement;
    else if (h.alive) h.rank = computeHumanRank(h);
  }
  bindStats(G.player);
  G.rank = G.player.rank;
  // pickups ambient sparkles near player (sparse)
  // G.pickups is sorted by z: skip behind, stop early once past the sparkle window.
  for (let i = 0; i < G.pickups.length; i++) {
    const pk = G.pickups[i];
    const dz = pk.z - G.player.z;
    if (dz < -10) continue;
    if (dz > 160) break;
    if (pk.taken) continue;
    pk._fxT = (pk._fxT || 0) - dt;
    if (pk._fxT <= 0) {
      pk._fxT = 0.16;
      const x = centerX(pk.z) - pk.lat, y = roadY(pk.z, pk.lat) + 1.2 + Math.sin(G.time * 3 + pk.phase) * 0.2, z = pk.z;
      const c = GAME_PICKUP_COLORS[pk.type] || GAME_PICKUP_COLORS.nitro;
      const pickedByMe = !!(G.player && G.player.pickedNodes && pk.nodeId != null && G.player.pickedNodes.has(pk.nodeId));
      fxGlow(x, y, pk.z, pickedByMe ? 0.8 : 1.15, c, pickedByMe ? 0.18 : 0.45, 0.18, { kind: 2, rotVel: 1.8, endScale: 0.6, growX: 0.2, growY: 0.2 });
      fxGlow(x, y, pk.z, 0.9, c, pickedByMe ? 0.14 : 0.35, 0.16, { kind: 3, rotVel: 2.2, endScale: 0.4 });
    }
  }
  // invuln shimmer
  for (const h of G.humans) {
    if (h.alive && h.invuln > 0.05 && h.invuln < 5) {
      h._invT = (h._invT || 0) - dt;
      if (h._invT <= 0) {
        h._invT = 0.09;
        const x = centerX(h.z) - h.lat, y = roadY(h.z, h.lat) + 1.0, z = h.z;
        fxGlow(x, y, z, 1.5, [0.35, 0.85, 1.0], 0.35, 0.14, { kind: 2, rotVel: 2.5, endScale: 0.6 });
      }
    }
  }
  for (const ai of G.ais) {
    if (ai.alive && ai.invuln > 0.05) {
      ai._invT = (ai._invT || 0) - dt;
      if (ai._invT <= 0) {
        ai._invT = 0.09;
        const x = centerX(ai.z) - ai.lat, y = roadY(ai.z, ai.lat) + 1.0, z = ai.z;
        fxGlow(x, y, z, 1.5, [0.35, 0.85, 1.0], 0.35, 0.14, { kind: 2, rotVel: 2.5, endScale: 0.6 });
      }
    }
  }
}

function updateAIForTitleOrCountdown(dt) {
  // Parked AI bikes just idle visually; small rev bounce handled by draw.
  for (const ai of G.ais) {
    if (ai.hitFlinch > 0) ai.hitFlinch = Math.max(0, ai.hitFlinch - dt * 4);
  }
}

function computeRank() {
  return computeHumanRank(G.player);
}
function computeHumanRank(p) {
  let ahead = 0;
  for (const ai of G.ais) {
    if (!ai.alive) continue;
    if (ai.finished) { ahead++; continue; }
    if (ai.z > p.z + 0.05) ahead++;
  }
  for (const h of G.humans) {
    if (h === p || !h.alive) continue;
    if (h.finished) { ahead++; continue; }
    if (h.z > p.z + 0.05) ahead++;
  }
  return 1 + ahead;
}
function aiSortedByProgress() {
  return G.ais.slice().sort((a, b) => (b.finished ? 99999 : b.z) - (a.finished ? 99999 : a.z));
}

function updateCountdown(dtReal) {
  G.countdownT += dtReal;
  G.time += dtReal;
  updateTraffic(dtReal);
  updateAIForTitleOrCountdown(dtReal);
  // countdown steps: 3 at 0.6s, 2 at 1.35s, 1 at 2.1s, GO at 2.85s
  const t = G.countdownT;
  const stepIndex = t < 0.6 ? 0 : t < 1.35 ? 1 : t < 2.1 ? 2 : t < 2.85 ? 3 : 4;
  if (stepIndex !== G.countdownStep) {
    G.countdownStep = stepIndex;
    if (stepIndex === 1) { SFX.countdown(3); uiSetCountdown('3', '引擎就绪'); }
    else if (stepIndex === 2) { SFX.countdown(2); uiSetCountdown('2', '压住油门'); }
    else if (stepIndex === 3) { SFX.countdown(1); uiSetCountdown('1', '准备暴走'); }
    else if (stepIndex === 4) {
      SFX.countdown(0); uiSetCountdown('暴走!', 'GO!');
      G.state = 'race'; G.raceTime = 0;
      for (const h of G.humans) { h.invuln = 1.1; if (h.finished) continue; h.speed = 6; h.boosting = false; }
      uiHideCountdownGo();
      uiBanner(DISTRICTS[0].name, DISTRICTS[0].tagline + ' // 第 01 赛段', 'sector', DISTRICTS[0].index, DISTRICTS[0].en);
      fxFlash(0.3); fxGlitch(0.35);
      uiShowHud(true);
      for (const ai of G.ais) ai.speed = ai.speedMax * (0.25 + Math.random() * 0.08);
      fxRingAtPlayer(2.0, [0.3, 0.85, 1.0], 0.75, 0.45, 34, G.player);
    }
  }
  G.player.wheelAngle += dtReal * 2;
}

function updateFinish(dtReal) {
  G.finishT += dtReal;
  const p = G.player;
  const ts = G.finishT < 1.5 ? 0.24 : G.finishT < 2.6 ? 0.36 : 0.5;
  const dt = dtReal * ts;
  G.time += dt;
  for (const h of G.humans) updateHuman(h, {}, dt);
  updateTraffic(dt);
  for (const ai of G.ais) updateAI(ai, dt);
  updateWrecks(dt);
  // celebrate fireworks
  G.fx.fireworkT -= dtReal;
  if (G.fx.fireworkT <= 0) {
    G.fx.fireworkT = 0.12;
    const ang = Math.random() * TAU, rr = 22 + Math.random() * 36;
    spawnFirework(p.z + Math.cos(ang) * rr, p.lat + Math.sin(ang) * rr * 1.15, 11 + Math.random() * 13, 1.0 + Math.random() * 0.45);
  }
  // after cinematic duration, results
  if (G.finishT >= 3.35) enterResults();
  G.rank = computeRank();
}

function spawnFirework(z, lat, height, big = 1) {
  const x = centerX(z) - lat, y = roadY(z, lat) + height;
  const sc = big || 1;
  _fxOpts.heavy = 0; _fxOpts.dt = 0; _fxOpts.scale = sc; _fxOpts.tierScale = Math.min(1.5, 0.8 + sc * 0.4);
  _fxOpts.dirX = 0; _fxOpts.dirY = 0.6; _fxOpts.dirZ = 0; _fxOpts.personal = 0; _fxOpts.emit = 1;
  fxImpactEvent(FX_FIREWORK_SPEC, x, y, z, _fxOpts);
  if (Math.abs(z - G.player.z) < 80) { fxFlash(0.05); if (Math.random() < 0.5) SFX.firework(); }
}

function updateResults(dtReal) {
  G.resultsT += dtReal;
  const dt = dtReal * 0.32;
  G.time += dt;
  const p = G.player;
  for (const h of G.humans) updateHuman(h, {}, dt);
  updateTraffic(dt);
  for (const ai of G.ais) updateAI(ai, dt);
  updateWrecks(dt);
  G.fx.fireworkT -= dtReal;
  if (G.fx.fireworkT <= 0) {
    G.fx.fireworkT = 0.24 + Math.random() * 0.2;
    spawnFirework(p.z + randRange(Math.random, -18, 26), p.lat + randRange(Math.random, -14, 14), randRange(Math.random, 12, 24), 1.15);
  }
  G.rank = computeRank();
}

function previewRiderFx(kind) {
  if (G.state !== 'title') return;
  const p = G.player;
  if (!p) return;
  if (kind === 'weapon') {
    // Preview / wardrobe / workbench test swing: uses the new armed weapon-swing
    // moveset (not punch). Title preview state allows the cosmetic mesh to show
    // even with weaponCharges === 0.
    const wst = heldWeaponState(p);
    const atkSet = (typeof getWeaponAttackSet === 'function') ? getWeaponAttackSet(wst.cosmeticId) : null;
    const set = atkSet || { id: 'bat_default', profile: 'bat_default', style: 'bat', windup: 0.075, hitAt: 0.13, dur: 0.48, lunge: 0.55, upperBodyOnly: true, pose: null };
    p.attackAnim = {
      kind: 'bat', attackClass: 'weapon', animKind: 'weaponSwingRight',
      swingState: 'swingRight', phase: 'windup',
      profile: set.profile || set.id, setId: set.id, style: set.style || 'bat',
      side: 1, t: 0, dur: set.dur, windup: set.windup, hitAt: set.hitAt,
      hitDone: true, upperBodyOnly: true, socket: 'handR', lunge: set.lunge, pose: set.pose,
    };
    fxWeaponSlash(p, 1, 'weapon');
    if (typeof SFX !== 'undefined' && SFX && typeof SFX.swing === 'function') SFX.swing('bat');
  } else if (kind === 'boost') {
    p._previewBoostT = 1.6;
    if (typeof SFX !== 'undefined' && SFX && typeof SFX.nitro === 'function') SFX.nitro(true);
  } else if (kind === 'aura') {
    p._previewAuraT = 2.2;
    _overdriveBurstFx(p.z, p.lat, p);
    if (typeof SFX !== 'undefined' && SFX && typeof SFX.overdrive === 'function') SFX.overdrive();
  } else if (kind === 'combat') {
    const tgt = (typeof PREVIEW !== 'undefined' && PREVIEW.enabled && PREVIEW.target) ? String(PREVIEW.target) : '';
    const lightOnly = tgt === 'fx.combat.hit';
    const heavyOnly = tgt === 'fx.combat.heavy';
    const presetOnly = /^(cos\.fxCombat|cos\.combat)\.combat_(?!default$)/.test(tgt);
    if (lightOnly) {
      combatHitFxAt(1, 'punch', false, p.z + 0.6, p.lat + 0.7, 25, false, p);
      if (typeof SFX !== 'undefined' && SFX && typeof SFX.hit === 'function') SFX.hit('punch', false);
    } else if (heavyOnly || presetOnly) {
      // Isolated combat-hit evidence: heavy uses FX_HIT_HEAVY_SPEC (kick maps to heavy),
      // presets pick up the rider's equipped fxCombat via _customCombatFx(p) without wreck clutter.
      combatHitFxAt(1, 'kick', false, p.z + 0.6, p.lat + 0.7, 25, false, p);
      if (typeof SFX !== 'undefined' && SFX && typeof SFX.hit === 'function') SFX.hit('kick', false);
    } else {
      combatHitFxAt(1, 'kick', false, p.z + 0.6, p.lat + 0.7, 25, false, p);
      wreckFxAt(3, false, p.z + 1.1, p.lat + 1.2, p);
      if (typeof SFX !== 'undefined' && SFX && typeof SFX.hit === 'function') SFX.hit('kick', false);
    }
  }
}

function updateTitle(dtReal) {
  G.time += dtReal; G.titleT += dtReal;
  updateTraffic(dtReal);
  const p = G.player;
  // Wardrobe 3D action previews (weapon swing / nitro / aura / combat FX)
  if (p) {
    if (p.attackAnim) {
      p.attackAnim.t += dtReal;
      p.attackAnim.phase = _attackPhaseOfAnim(p.attackAnim);
      if (p.attackAnim.t >= p.attackAnim.dur) p.attackAnim = null;
    }
    const wasPreviewFx = p._previewBoostT > 0 || p._previewAuraT > 0;
    if (p._previewBoostT > 0) p._previewBoostT = Math.max(0, p._previewBoostT - dtReal);
    if (p._previewAuraT > 0) p._previewAuraT = Math.max(0, p._previewAuraT - dtReal);
    if (wasPreviewFx || p._previewBoostT > 0 || p._previewAuraT > 0) emitRiderFX(p, dtReal, true);
  }
  // sparkles around parked bike
  G._titleFxT = (G._titleFxT || 0) - dtReal;
  if (G._titleFxT <= 0) {
    G._titleFxT = 0.22;
    if (!p) return;
    const a = Math.random() * TAU;
    fxGlow(centerX(p.z) - p.lat + Math.cos(a) * 1.4, roadY(p.z, p.lat) + 0.3 + Math.random() * 1.6, p.z + Math.sin(a) * 1.5, 0.35, p.palette.accent, 0.5, 0.5, { kind: 3, vy: 0.7, rotVel: 1, endScale: 0.3 });
  }
}

// ---------------------------------------------------------------------------
// Race end & verdict
// ---------------------------------------------------------------------------
function finishRace(p) {
  if (G.state !== 'race' || !p) return;
  if (p.finished) return;
  bindStats(p);
  const s = p.stats;
  let ahead = 0;
  for (const ai of G.ais) {
    if (ai.finished) ahead++;
    else if (ai.alive && ai.z > p.z + 0.05) ahead++;
  }
  for (const h of G.humans) {
    if (h === p) continue;
    if (h.finished) ahead++;
    else if (h.alive && h.z > p.z + 0.05) ahead++;
  }
  const placement = 1 + ahead;
  p.finishOrder = ++G.finishOrder;
  p.finished = true; p.finishTime = G.raceTime; p.placement = placement; p.rank = placement;
  s.placement = placement;
  s.time = G.raceTime;
  s.healthLeft = Math.max(0, Math.round(p.health));
  s.distance = FINISH_Z;
  s.topSpeed = Math.max(s.topSpeed, p.speed);
  // finish bonus
  const finishBonus = (14 - placement) * 500 + Math.round(s.healthLeft * 12) + Math.max(0, Math.round((214 - s.time) * 16));
  addScore('finish', finishBonus);
  p.verdict = computeVerdict(p);
  p.boosting = false; p._wasBoost = false; p.attackAnim = null; p.blocking = false; p.invuln = 99;
  p.draftCharge = 0; p.draftT = 0; p.drafting = false; p._wasDraft = false;
  p.weaponCharges = 0; p.weaponT = 0; p.shieldT = 0; p.ramT = 0; p.empSlowT = 0; p.lightningSlowT = 0;
  const allDone = G.humans.every(h => h.finished || h.dropped || !h.connected);
  if (typeof mpHumanFinished === 'function') mpHumanFinished(p);
  if (G.humans.length === 1 || allDone) beginFinishSequence();
  else if (p === G.player) uiBanner('冲线完成', 'FINISHED // 等待其他车手完赛', 'small');
}
function beginFinishSequence() {
  if (G.state !== 'race') return;
  const p = G.player, s = p.stats;
  const placement = p.placement;
  G.verdict = p.verdict || computeVerdict(p);
  if (G.verdict) G.verdict.difficulty = (typeof getDifficultyId === 'function') ? getDifficultyId() : (G.difficulty || 'standard');
  if (!G._achFinishDone) {
    G._achFinishDone = true;
    G.newAchievements = (typeof achFinishRun === 'function') ? achFinishRun(G.player, G.verdict, activeMapId) : [];
  }
  G.state = 'finish'; G.finishT = 0; G.finishOrderPlayer = placement;
  SFX.nitro(false); SFX.finish();
  SFX.setMusicMode('finish');
  fxFlash(0.55); fxHitFlash(0.25); fxGlitch(0.8); fxChroma(1.0); fxSlowMo(0.4); fxHitStop(0.05); fxShake(0.7);
  fxRingAtPlayer(3.2, [1.0, 0.8, 0.35], 1.0, 0.7, 56, p);
  fxRingAtPlayer(2.0, [0.3, 0.85, 1.0], 0.85, 0.6, 40, p);
  fxBurstAtPlayer(36, [1.0, 0.6, 0.2], 18, p);
  G.fx.fireworkT = 0.02;
  if (typeof uiEnterFinish === 'function') uiEnterFinish(placement, s.time);
  uiShowHud(false);
  if (typeof mpRaceFinished === 'function') mpRaceFinished();
}

function computeVerdict(p) {
  if (!p) p = G.player;
  const s = p.stats, sc = p.score;
  const diff = getDifficultyPreset();
  const rawDiffId = (typeof G !== 'undefined' && G && isKnownDifficulty(G.difficulty)) ? G.difficulty : diff.id;
  const time = s.time;
  const healthRatio = clamp(s.healthLeft / Math.max(1, p.maxHealth), 0, 1);
  const rawTotal = sc.combat + sc.style + sc.sector + sc.finish;
  const diffBonus = diff.scoreMult > 1 ? Math.round(rawTotal * (diff.scoreMult - 1)) : 0;
  sc.total = rawTotal + diffBonus;
  let perf = 0;
  perf += (14 - s.placement) * 7.2;
  perf += Math.min(12, s.takedowns) * 6.6;
  perf += Math.min(42, s.maxCombo) * 1.75;
  perf += Math.min(9, s.parries) * 3.0;
  perf += Math.min(34, s.nearMisses) * 0.75;
  perf += s.bossDefeated ? 14 : 0;
  perf += healthRatio * 12;
  perf += Math.min(6, s.overdrives) * 3.0;
  perf -= s.crashes * 5.5;
  perf += time < 192 ? Math.min(8, (192 - time) * 0.12) : 0;
  perf = Math.max(0, perf);
  let gi = 0;
  for (let i = GRADES.length - 1; i >= 0; i--) { if (perf >= GRADES[i].min) { gi = i; break; } }
  const grade = GRADES[gi];
  const combat100 = clamp(0.45 * clamp(sc.combat / 7500, 0, 1) + 0.30 * clamp(s.takedowns / 9, 0, 1) + 0.17 * clamp(s.maxCombo / 30, 0, 1) + 0.08 * clamp(s.parries / 6, 0, 1), 0, 1) * 100;
  const style100 = clamp(0.48 * clamp(sc.style / 3400, 0, 1) + 0.27 * clamp(s.parries / 6, 0, 1) + 0.25 * clamp(s.nearMisses / 24, 0, 1), 0, 1) * 100;
  const speed100 = clamp(0.40 * clamp(1 - (time - 125) / 95, 0, 1) + 0.30 * clamp(sc.sector / 2000, 0, 1) + 0.30 * clamp(s.topSpeed / 68, 0, 1), 0, 1) * 100;
  const surv100 = clamp(0.50 * healthRatio + 0.28 * (1 - clamp(s.crashes / 4, 0, 1)) + 0.22 * (1 - clamp((s.placement - 1) / 9, 0, 1)), 0, 1) * 100;
  const cats = [
    { key: 'combat', name: '战斗', en: 'COMBAT', value: Math.round(combat100), letter: catLetter(combat100), color: '#ff2d95' },
    { key: 'style', name: '极限', en: 'STYLE', value: Math.round(style100), letter: catLetter(style100), color: '#24f0ff' },
    { key: 'speed', name: '速度', en: 'SPEED', value: Math.round(speed100), letter: catLetter(speed100), color: '#ffc23d' },
    { key: 'survival', name: '生存', en: 'SURVIVAL', value: Math.round(surv100), letter: catLetter(surv100), color: '#8b5cf6' },
  ];
  const maxRow = Math.max(sc.combat, sc.style, sc.sector + sc.finish, diffBonus, 1);
  const total = Math.max(1, sc.total);
  const breakdown = [
    { label: '战斗清算', en: 'BATTLE', value: sc.combat, barPct: clamp(sc.combat / maxRow * 100, 6, 100), share: Math.round(sc.combat / total * 100), color: '#ff2d95' },
    { label: '极限操作', en: 'STYLE', value: sc.style, barPct: clamp(sc.style / maxRow * 100, 6, 100), share: Math.round(sc.style / total * 100), color: '#24f0ff' },
    { label: '赛段奖励', en: 'SECTORS', value: sc.sector, barPct: clamp(sc.sector / maxRow * 100, 6, 100), share: Math.round(sc.sector / total * 100), color: '#ffc23d' },
    { label: '冲线结算', en: 'FINISH', value: sc.finish, barPct: clamp(sc.finish / maxRow * 100, 6, 100), share: Math.round(sc.finish / total * 100), color: '#8b5cf6' },
  ];
  if (diff.scoreMult > 1) {
    const bonusLabel = diff.bonusLabel || (diff.id === 'nightmare' ? '噩梦加成' : '地狱加成');
    const bonusEn = diff.bonusEn || (diff.id === 'nightmare' ? 'NIGHTMARE +50%' : 'INFERNO +25%');
    const bonusColor = diff.bonusColor || (diff.id === 'nightmare' ? '#d946ef' : '#ff3b4e');
    breakdown.push({ label: bonusLabel, en: bonusEn, value: diffBonus, barPct: clamp(diffBonus / maxRow * 100, 6, 100), share: Math.round(diffBonus / total * 100), color: bonusColor });
  }
  // badges
  const badges = [];
  badges.push({ text: '第 ' + s.placement + ' 名冲线', cls: 'gold', pri: 100 });
  if (diff.scoreMult > 1) badges.push({ text: diff.badgeText || (diff.id === 'nightmare' ? '噩梦暴走 ×1.5' : '地狱暴走 ×1.25'), cls: diff.id, pri: diff.id === 'nightmare' ? 99 : 98 });
  if (s.bossDefeated) badges.push({ text: mapBossName() + '陨落', cls: 'boss', pri: 95 });
  if (s.takedowns > 0) badges.push({ text: '击飞 ' + s.takedowns + ' 人', cls: 'pink', pri: 90 });
  if (s.maxCombo >= 4) badges.push({ text: '最高连击 ×' + s.maxCombo, cls: 'cyan', pri: 85 });
  if (s.parries > 0) badges.push({ text: '完美招架 ' + s.parries + ' 次', cls: 'cyan', pri: 80 });
  if (s.nearMisses >= 3) badges.push({ text: '贴地飞行 ' + s.nearMisses + ' 次', cls: 'purple', pri: 75 });
  if (s.crashes === 0) badges.push({ text: '零翻车通关', cls: 'green', pri: 88 });
  if (s.crashes === 0 && healthRatio > 0.75) badges.push({ text: '毫发无伤', cls: 'green', pri: 84 });
  if (s.overdrives > 0) badges.push({ text: '超频暴走 ×' + s.overdrives, cls: 'orange', pri: 70 });
  badges.push({ text: '极速 ' + speedToKmh(s.topSpeed) + ' km/h', cls: 'gray', pri: 50 });
  badges.push({ text: '用时 ' + fmtTime(time, 2), cls: 'gray', pri: 45 });
  badges.sort((a, b) => b.pri - a.pri);
  const topBadges = badges.slice(0, 8);
  // best record
  const prevBest = p === G.player ? G.best : null;
  const isBetter = !prevBest || sc.total > prevBest.score || (sc.total === prevBest.score && gi > (prevBest.gradeIdx ?? -1));
  const verdict = {
    grade: grade.g, gradeIdx: gi, title: grade.title, sub: grade.sub, perf: Math.round(perf),
    score: sc.total, breakdown, cats, badges: topBadges, stats: s, spec: p.spec,
    difficulty: rawDiffId, difficultyName: diff.name, diffBonus, scoreMult: diff.scoreMult,
    newBest: isBetter, prevBest,
    timeStr: fmtTime(time, 2),
    raceNo: p === G.player ? (() => { try { const n = parseInt(localStorage.getItem('baoli_moto_runs_v1') || '0', 10) + 1; localStorage.setItem('baoli_moto_runs_v1', String(n)); return n; } catch (e) { return 1; } })() : 0,
  };
  if (isBetter && p === G.player) {
    G.best = { score: sc.total, grade: grade.g, gradeIdx: gi, title: grade.title, time: time, placement: s.placement };
    saveBestRecord(G.best);
  }
  return verdict;
}

function enterResults() {
  if (G.state === 'results') return;
  G.state = 'results'; G.resultsT = 0;
  G.fx.fireworkT = 0.08;
  if (typeof uiEnterResults === 'function') uiEnterResults(G.verdict);
  SFX.setMusicMode('results');
}

// ---------------------------------------------------------------------------
// Pause / resume
// ---------------------------------------------------------------------------
function pauseGame() {
  if (G.state !== 'race' && G.state !== 'countdown') return;
  if (MP.active) return;
  G.pausedFrom = G.state; G.state = 'paused';
  if (typeof uiEnterPause === 'function') uiEnterPause();
  SFX.pause(true);
}
function resumeGame() {
  if (G.state !== 'paused') return;
  G.state = G.pausedFrom || 'race'; G.pausedFrom = null;
  if (typeof uiLeavePause === 'function') uiLeavePause();
  SFX.pause(false);
}
