// ==================== achievements.js ====================
// ============================================================================
// achievements.js — difficulty contract, 31 achievements, career stats,
// cosmetics unlock state, cheat unlock-all and persistence/migration.
// Loaded after math.js, builder.js and cosmetics.js inside the shared IIFE.
// ============================================================================

// ---------------------------------------------------------------------------
// Standardized difficulty contract
// ---------------------------------------------------------------------------
const DIFFICULTY_IDS = ['standard', 'hell'];
const DIFFICULTY_DEFS = {
  standard: { id: 'standard', name: '标准狂飙', en: 'STANDARD' },
  hell:     { id: 'hell',     name: '地狱暴走', en: 'HELL RUSH' },
};
// Master's 3-tier presets map onto the achievement hell tier: hard is named
// 地狱暴走 (same as hell) and nightmare is the harder variant; normal/standard
// stay standard. Explicit legacy 'hell'/'standard' tokens are preserved.
function normalizeDifficulty(id) { return (id === 'hell' || id === 'hard' || id === 'nightmare') ? 'hell' : 'standard'; }
function getDifficultyId() {
  if (typeof G !== 'undefined' && G && G.difficulty) return normalizeDifficulty(G.difficulty);
  if (typeof window !== 'undefined' && window.__RR_DIFFICULTY) return normalizeDifficulty(window.__RR_DIFFICULTY);
  return 'standard';
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------
const ACH_CATEGORIES = [
  { id: 'all',       label: '全部',     en: 'ALL' },
  { id: 'career',    label: '生涯累计', en: 'CAREER' },
  { id: 'challenge', label: '单局极限', en: 'CHALLENGE' },
  { id: 'conquest',  label: '地图征服', en: 'CONQUEST' },
  { id: 'secret',    label: '隐藏彩蛋', en: 'SECRET' },
  { id: 'hell',      label: '地狱暴走', en: 'HELL RUSH', mythic: true },
];

// ---------------------------------------------------------------------------
// Shared constants for map / bike / boss ids (kept local so load order with
// registry.js / entities.js does not matter at module-evaluation time).
// ---------------------------------------------------------------------------
const ACH_MAP_IDS = ['neon', 'yunque', 'chixiu', 'youchao'];
const ACH_BIKE_IDS = ['nightfalcon', 'crimson', 'titan'];
const ACH_BOSS_ACH = {
  neon: 'boss_neon',
  yunque: 'boss_yunque',
  chixiu: 'boss_chixiu',
  youchao: 'boss_youchao',
};

// ---------------------------------------------------------------------------
// Small local helpers (avoid depending on globals at module-eval time)
// ---------------------------------------------------------------------------
function achClamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function achNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}
function achCountMap(map, ids) {
  if (!map || typeof map !== 'object') return 0;
  let n = 0;
  for (let i = 0; i < ids.length; i++) if (map[ids[i]]) n++;
  return n;
}
function achSpeedKmh(s) {
  const v = Number(s) || 0;
  if (typeof speedToKmh === 'function') return speedToKmh(v);
  return Math.round(v * 3.6 * 1.95);
}
function achRunOf(runStats) { return (runStats && typeof runStats === 'object') ? runStats : {}; }
function achCareerOf(data) { return (data && data.career && typeof data.career === 'object') ? data.career : {}; }
function achUnlockedOf(data) { return (data && data.unlocked && typeof data.unlocked === 'object') ? data.unlocked : {}; }

// ---------------------------------------------------------------------------
// 31 Achievements
// ---------------------------------------------------------------------------
const ACH_DEFS = [
  // ----- Career (7) -----
  {
    id: 'first_run', category: 'career', name: '初入夜城',
    desc: '完成任意 1 场完整比赛', type: 'finish', target: 1,
    rewardId: 'head_cat_ears',
    progress(data) { const c = achCareerOf(data); return { cur: achNum(c.runs), target: 1 }; },
  },
  {
    id: 'career_takedowns_5', category: 'career', name: '街头第一拳',
    desc: '生涯累计击飞 5 名对手', type: 'realtime', target: 5,
    rewardId: 'wpn_pipe',
    progress(data) { const c = achCareerOf(data); return { cur: achNum(c.takedowns), target: 5 }; },
  },
  {
    id: 'career_boost_60s', category: 'career', name: '氮气成瘾',
    desc: '生涯累计氮气加速满 60 秒', type: 'realtime', target: 60,
    rewardId: 'back_thruster',
    progress(data) { const c = achCareerOf(data); return { cur: achNum(c.boostTime), target: 60 }; },
  },
  {
    id: 'career_dist_30km', category: 'career', name: '暗夜百里',
    desc: '生涯累计行驶里程达到 30,000 米', type: 'realtime', target: 30000,
    rewardId: 'boost_void_lightning',
    progress(data) { const c = achCareerOf(data); return { cur: achNum(c.distance), target: 30000 }; },
  },
  {
    id: 'career_hits_150', category: 'career', name: '暴走百击',
    desc: '生涯累计攻击命中对手 150 次', type: 'realtime', target: 150,
    rewardId: 'combat_golden_stamp',
    progress(data) { const c = achCareerOf(data); return { cur: achNum(c.hits), target: 150 }; },
  },
  {
    id: 'career_takedowns_30', category: 'career', name: '以暴制暴',
    desc: '生涯累计击飞 30 名对手', type: 'realtime', target: 30,
    rewardId: 'combat_crimson_lotus',
    progress(data) { const c = achCareerOf(data); return { cur: achNum(c.takedowns), target: 30 }; },
  },
  {
    id: 'collector_15', category: 'career', name: '传奇收藏家',
    desc: '累计解锁 15 个成就', type: 'realtime', target: 15,
    rewardId: 'aura_phantom_mist',
    progress(data) { return { cur: Object.keys(achUnlockedOf(data)).length, target: 15 }; },
  },

  // ----- Challenge (9) -----
  {
    id: 'near_miss_10_run', category: 'challenge', name: '贴地飞手',
    desc: '单局触发 10 次贴地擦车', type: 'realtime', target: 10,
    rewardId: 'head_visor_shades',
    progress(data, runStats) { const r = achRunOf(runStats); return { cur: achNum(r.nearMisses), target: 10 }; },
  },
  {
    id: 'combo_15', category: 'challenge', name: '连击风暴',
    desc: '单局达成 ×15 连击', type: 'realtime', target: 15,
    rewardId: 'wpn_chain',
    progress(data, runStats) { const r = achRunOf(runStats); return { cur: achNum(r.maxCombo), target: 15 }; },
  },
  {
    id: 'parry_3_run', category: 'challenge', name: '见招拆招',
    desc: '单局触发 3 次完美招架', type: 'realtime', target: 3,
    rewardId: 'combat_thunder',
    progress(data, runStats) { const r = achRunOf(runStats); return { cur: achNum(r.parries), target: 3 }; },
  },
  {
    id: 'overdrive_2_run', category: 'challenge', name: '超频觉醒',
    desc: '单局触发 2 次超频暴走', type: 'realtime', target: 2,
    rewardId: 'aura_cyber_matrix',
    progress(data, runStats) { const r = achRunOf(runStats); return { cur: achNum(r.overdrives), target: 2 }; },
  },
  {
    id: 'top_speed_460', category: 'challenge', name: '极速破表',
    desc: '单局极速达到 460 km/h', type: 'realtime', target: 460,
    rewardId: 'boost_dragon_fire',
    progress(data, runStats) { const r = achRunOf(runStats); return { cur: achSpeedKmh(r.topSpeed), target: 460 }; },
  },
  {
    id: 'takedowns_8_run', category: 'challenge', name: '暴力清场',
    desc: '单局击飞至少 8 名对手', type: 'realtime', target: 8,
    rewardId: 'wpn_dragon_blade',
    progress(data, runStats) { const r = achRunOf(runStats); return { cur: achNum(r.takedowns), target: 8 }; },
  },
  {
    id: 'grade_s_plus', category: 'challenge', name: 'S 级王牌',
    desc: '任意赛道获得 S 或以上综合评级', type: 'finish', target: 1,
    rewardId: 'boost_prism_nova',
    progress(data, runStats) {
      const r = achRunOf(runStats), u = achUnlockedOf(data);
      const ok = (Number.isFinite(Number(r.gradeIdx)) && Number(r.gradeIdx) >= 4) || !!u.grade_s_plus;
      return { cur: ok ? 1 : 0, target: 1 };
    },
  },
  {
    id: 'no_crash_win', category: 'challenge', name: '零伤传说',
    desc: '全程零翻车且以第 1 名冲线', type: 'finish', target: 1,
    rewardId: 'head_cyber_halo',
    progress(data, runStats) {
      const r = achRunOf(runStats), u = achUnlockedOf(data);
      const ok = (r.crashes !== undefined && achNum(r.crashes) === 0 && Number(r.placement) === 1) || !!u.no_crash_win;
      return { cur: ok ? 1 : 0, target: 1 };
    },
  },
  {
    id: 'grade_sss', category: 'challenge', name: '绝尘传说',
    desc: '任意赛道获得 SSS 综合评级', type: 'finish', target: 1,
    rewardId: 'back_wings',
    progress(data, runStats) {
      const r = achRunOf(runStats), u = achUnlockedOf(data);
      const ok = (Number.isFinite(Number(r.gradeIdx)) && Number(r.gradeIdx) >= 6) || !!u.grade_sss;
      return { cur: ok ? 1 : 0, target: 1 };
    },
  },

  // ----- Conquest (7) -----
  {
    id: 'boss_neon', category: 'conquest', name: '赤龙克星',
    desc: '在「暴走夜城」击倒首领赤龙太子', type: 'realtime', target: 1,
    rewardId: 'head_oni_horns',
    progress(data) {
      const c = achCareerOf(data);
      return { cur: (c.bossesDefeated && c.bossesDefeated.neon) ? 1 : 0, target: 1 };
    },
  },
  {
    id: 'boss_yunque', category: 'conquest', name: '云阙登顶',
    desc: '在「云阙天路」击倒首领玄冥君', type: 'realtime', target: 1,
    rewardId: 'head_dragon_crown',
    progress(data) {
      const c = achCareerOf(data);
      return { cur: (c.bossesDefeated && c.bossesDefeated.yunque) ? 1 : 0, target: 1 };
    },
  },
  {
    id: 'boss_chixiu', category: 'conquest', name: '废土霸主',
    desc: '在「赤锈」击倒首领赤锈王', type: 'realtime', target: 1,
    rewardId: 'wpn_yunque_halberd',
    progress(data) {
      const c = achCareerOf(data);
      return { cur: (c.bossesDefeated && c.bossesDefeated.chixiu) ? 1 : 0, target: 1 };
    },
  },
  {
    id: 'boss_youchao', category: 'conquest', name: '归墟破暗',
    desc: '在「幽潮」击倒首领无灯', type: 'realtime', target: 1,
    rewardId: 'back_halo_ring',
    progress(data) {
      const c = achCareerOf(data);
      return { cur: (c.bossesDefeated && c.bossesDefeated.youchao) ? 1 : 0, target: 1 };
    },
  },
  {
    id: 'win_yunque', category: 'conquest', name: '云海飞驰',
    desc: '在「云阙天路」获得第 1 名', type: 'finish', target: 1,
    rewardId: 'back_cape',
    progress(data, runStats) {
      const r = achRunOf(runStats), u = achUnlockedOf(data);
      const ok = (r.mapId === 'yunque' && Number(r.placement) === 1) || !!u.win_yunque;
      return { cur: ok ? 1 : 0, target: 1 };
    },
  },
  {
    id: 'all_maps_clear', category: 'conquest', name: '全图制霸',
    desc: '在全部 4 张赛道各完赛至少 1 次', type: 'finish', target: 4,
    rewardId: 'wpn_abyss_scythe',
    progress(data) {
      const c = achCareerOf(data);
      return { cur: achCountMap(c.mapsCleared, ACH_MAP_IDS), target: 4 };
    },
  },
  {
    id: 'all_bikes_clear', category: 'conquest', name: '三车精通',
    desc: '分别驾驶夜隼、赤焰、铁壁各完赛 1 次', type: 'finish', target: 3,
    rewardId: 'boost_jade_mist',
    progress(data) {
      const c = achCareerOf(data);
      return { cur: achCountMap(c.bikesCleared, ACH_BIKE_IDS), target: 3 };
    },
  },

  // ----- Secret (2) -----
  {
    id: 'secret_parry_ko', category: 'secret', name: '铁壁反震',
    desc: '使用完美招架反震直接击飞一名对手', type: 'realtime', event: 'parry_ko',
    secret: true, hint: '在最佳时机格挡，以敌之矛攻敌之盾', target: 1,
    rewardId: 'combat_abyss_tide',
    progress(data) {
      const u = achUnlockedOf(data);
      return { cur: u.secret_parry_ko ? 1 : 0, target: 1 };
    },
  },
  {
    id: 'secret_clutch_win', category: 'secret', name: '绝境逢生',
    desc: '生命值低于 20% 时以第 1 名冲线', type: 'finish',
    secret: true, hint: '濒死边缘冲过终点线，且无人能挡在你身前', target: 1,
    rewardId: 'aura_solar_flare',
    progress(data, runStats) {
      const r = achRunOf(runStats), u = achUnlockedOf(data);
      const hp = achNum(r.healthLeft);
      const maxHp = achNum(r.maxHealth) || 100;
      const ok = (Number(r.placement) === 1 && hp > 0 && hp / maxHp < 0.20) || !!u.secret_clutch_win;
      return { cur: ok ? 1 : 0, target: 1 };
    },
  },

  // ----- Hell Exclusive (6) -----
  {
    id: 'hell_first_clear', category: 'hell', name: '初入炼狱',
    desc: '地狱暴走下完成任意 1 张赛道', type: 'finish', target: 1,
    hellOnly: true, rewardId: 'boost_hellfire',
    progress(data) { const c = achCareerOf(data); return { cur: achNum(c.hellRuns), target: 1 }; },
  },
  {
    id: 'hell_first_win', category: 'hell', name: '浴火称王',
    desc: '地狱暴走下获得任意赛道第 1 名', type: 'finish', target: 1,
    hellOnly: true, rewardId: 'head_inferno_crown',
    progress(data) { const c = achCareerOf(data); return { cur: achNum(c.hellWins), target: 1 }; },
  },
  {
    id: 'hell_boss_ko', category: 'hell', name: '炼狱斩首',
    desc: '地狱暴走下击倒任意赛道首领', type: 'realtime', event: 'boss_ko', target: 1,
    hellOnly: true, rewardId: 'wpn_hell_greatsword',
    progress(data) { const c = achCareerOf(data); return { cur: achNum(c.hellBosses), target: 1 }; },
  },
  {
    id: 'hell_no_crash', category: 'hell', name: '地狱无伤',
    desc: '地狱暴走下全程零翻车完赛', type: 'finish', target: 1,
    hellOnly: true, rewardId: 'aura_hell_domain',
    progress(data, runStats) {
      const r = achRunOf(runStats), u = achUnlockedOf(data);
      const ok = (r.crashes !== undefined && achNum(r.crashes) === 0) || !!u.hell_no_crash;
      return { cur: ok ? 1 : 0, target: 1 };
    },
  },
  {
    id: 'hell_combat_master', category: 'hell', name: '血战炼狱',
    desc: '地狱暴走下单局击飞 ≥6 人或完美招架 ≥4 次', type: 'realtime', target: 6,
    hellOnly: true, rewardId: 'combat_hell_shatter',
    progress(data, runStats) {
      const r = achRunOf(runStats), u = achUnlockedOf(data);
      if (u.hell_combat_master) return { cur: 6, target: 6 };
      const cur = Math.min(6, Math.max(achNum(r.takedowns), achNum(r.parries) * 1.5));
      return { cur, target: 6 };
    },
  },
  {
    id: 'hell_all_maps', category: 'hell', name: '四域狱主',
    desc: '地狱暴走下全部 4 张地图各完赛至少 1 次', type: 'finish', target: 4,
    hellOnly: true, rewardId: 'back_inferno_wings',
    progress(data) {
      const c = achCareerOf(data);
      return { cur: achCountMap(c.hellMapsCleared, ACH_MAP_IDS), target: 4 };
    },
  },
];

const ACH_DEF_MAP = {};
const ACH_REWARD_TO_ACH = {};
for (let i = 0; i < ACH_DEFS.length; i++) {
  ACH_DEF_MAP[ACH_DEFS[i].id] = ACH_DEFS[i];
  ACH_REWARD_TO_ACH[ACH_DEFS[i].rewardId] = ACH_DEFS[i];
}

// ---------------------------------------------------------------------------
// Persistence state
// ---------------------------------------------------------------------------
const ACH_STORAGE_KEY = 'baoli_moto_ach_v1';

const ACH = {
  data: null,
  runUnlocks: [],
  preview: null, // partial map { [slot]: itemId } when previewing in Wardrobe
  previewSetId: null,
  unread: 0,
  _cursor: null, // per-run incremental delta tracker
  _loadoutRev: 0,
  _equippedRev: -1,
  _equippedCache: null,
  _effectiveRev: -1,
  _effectiveCache: null,
};
const ACH_FLAG_MAPS = ['mapsCleared', 'bikesCleared', 'bossesDefeated', 'hellMapsCleared'];
function achBumpLoadoutRev() {
  ACH._loadoutRev = (ACH._loadoutRev | 0) + 1;
}

function achFreshCareer() {
  return {
    runs: 0, wins: 0, takedowns: 0, hits: 0, parries: 0,
    nearMisses: 0, overdrives: 0, boostTime: 0, distance: 0,
    mapsCleared: {}, bikesCleared: {}, bossesDefeated: {},
    hellRuns: 0, hellWins: 0, hellBosses: 0, hellMapsCleared: {},
  };
}
function achNewDefaultLoadout() {
  let d = null;
  if (typeof defaultLoadout === 'function') {
    try { d = defaultLoadout(); } catch (e) { d = null; }
  }
  if (!d || typeof d !== 'object' || Array.isArray(d)) d = {};
  return { ...d };
}
function achFreshData() {
  return {
    v: 1,
    cheatUnlockAll: false,
    unlocked: {},
    equipped: achNewDefaultLoadout(),
    career: achFreshCareer(),
  };
}
function achSanitizeFlagMap(raw, ids) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (raw[id]) out[id] = true;
  }
  return out;
}
function achSanitizeEquipped(raw) {
  const input = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? { ...raw } : {};
  let out = null;
  if (typeof sanitizeLoadout === 'function') {
    try { out = sanitizeLoadout({ ...input }); } catch (e) { out = null; }
  }
  if (!out || typeof out !== 'object' || Array.isArray(out)) {
    let base = {};
    if (typeof defaultLoadout === 'function') {
      try { base = defaultLoadout() || {}; } catch (e) { base = {}; }
    }
    out = { ...base, ...input };
  }
  return { ...out };
}
function achSanitizeData(raw) {
  const out = achFreshData();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  out.cheatUnlockAll = raw.cheatUnlockAll === true;
  // unlocked map
  const unlocked = {};
  if (raw.unlocked && typeof raw.unlocked === 'object' && !Array.isArray(raw.unlocked)) {
    const keys = Object.keys(raw.unlocked);
    for (let i = 0; i < keys.length; i++) {
      const id = keys[i];
      const def = ACH_DEF_MAP[id];
      if (!def) continue;
      const val = raw.unlocked[id];
      if (!val) continue;
      let at = 0, diff = 'standard';
      if (val && typeof val === 'object') {
        at = Number(val.at);
        if (!Number.isFinite(at) || at < 0) at = 0;
        diff = normalizeDifficulty(val.diff);
      }
      // A hellOnly achievement can only be legitimately unlocked in hell mode.
      if (def.hellOnly && diff !== 'hell') continue;
      unlocked[id] = { at, diff };
    }
  }
  out.unlocked = unlocked;
  // career object
  if (raw.career && typeof raw.career === 'object' && !Array.isArray(raw.career)) {
    const rc = raw.career;
    const c = out.career;
    const numKeys = [
      'runs', 'wins', 'takedowns', 'hits', 'parries', 'nearMisses',
      'overdrives', 'boostTime', 'distance', 'hellRuns', 'hellWins', 'hellBosses',
    ];
    for (let i = 0; i < numKeys.length; i++) c[numKeys[i]] = achNum(rc[numKeys[i]]);
    c.mapsCleared = achSanitizeFlagMap(rc.mapsCleared, ACH_MAP_IDS);
    c.bikesCleared = achSanitizeFlagMap(rc.bikesCleared, ACH_BIKE_IDS);
    c.bossesDefeated = achSanitizeFlagMap(rc.bossesDefeated, ACH_MAP_IDS);
    c.hellMapsCleared = achSanitizeFlagMap(rc.hellMapsCleared, ACH_MAP_IDS);
  }
  out.equipped = achSanitizeEquipped(raw.equipped);
  return out;
}

function achEnsureData() {
  if (!ACH.data || typeof ACH.data !== 'object' || Array.isArray(ACH.data)) achInit();
  if (!ACH.data || typeof ACH.data !== 'object') ACH.data = achFreshData();
  if (!ACH.data.career || typeof ACH.data.career !== 'object' || Array.isArray(ACH.data.career)) ACH.data.career = achFreshCareer();
  if (!ACH.data.unlocked || typeof ACH.data.unlocked !== 'object' || Array.isArray(ACH.data.unlocked)) ACH.data.unlocked = {};
  if (!ACH.data.equipped || typeof ACH.data.equipped !== 'object' || Array.isArray(ACH.data.equipped)) {
    ACH.data.equipped = achNewDefaultLoadout();
    achBumpLoadoutRev();
  }
  const c = ACH.data.career;
  for (let i = 0; i < ACH_FLAG_MAPS.length; i++) {
    const k = ACH_FLAG_MAPS[i];
    if (!c[k] || typeof c[k] !== 'object' || Array.isArray(c[k])) c[k] = {};
  }
  return ACH.data;
}

function achSyncPlayerCosmetics() {
  achBumpLoadoutRev();
  if (typeof G !== 'undefined' && G && G.player) {
    G.player.cosmetics = achGetEffectiveLoadout();
  }
}

function achInit() {
  let raw = null;
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      const txt = localStorage.getItem(ACH_STORAGE_KEY);
      if (txt) raw = JSON.parse(txt);
    }
  } catch (e) { raw = null; }
  ACH.data = achSanitizeData(raw);
  ACH.runUnlocks = [];
  ACH.preview = null;
  ACH.previewSetId = null;
  ACH.unread = 0;
  ACH._cursor = null;
  achSyncPlayerCosmetics();
  return ACH.data;
}

function achSave() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return false;
    achEnsureData();
    localStorage.setItem(ACH_STORAGE_KEY, JSON.stringify(ACH.data));
    return true;
  } catch (e) { return false; }
}

// ---------------------------------------------------------------------------
// Cosmetics lookup helpers
// ---------------------------------------------------------------------------
function achGetCosmetic(itemId) {
  if (!itemId) return null;
  let item = null;
  if (typeof getCosmetic === 'function') {
    try { item = getCosmetic(itemId); } catch (e) { item = null; }
  }
  if (item) return item;
  if (typeof COSMETICS !== 'undefined' && COSMETICS) {
    const c = COSMETICS;
    if (Array.isArray(c)) {
      for (let i = 0; i < c.length; i++) {
        const x = c[i];
        if (x && (x.id === itemId || x.itemId === itemId)) return x;
      }
    } else if (typeof c === 'object') {
      if (c[itemId] && typeof c[itemId] === 'object' && !Array.isArray(c[itemId])) return c[itemId];
      const keys = Object.keys(c);
      for (let i = 0; i < keys.length; i++) {
        const v = c[keys[i]];
        if (Array.isArray(v)) {
          for (let j = 0; j < v.length; j++) {
            const x = v[j];
            if (x && (x.id === itemId || x.itemId === itemId)) return x;
          }
        }
      }
    }
  }
  return null;
}
function achItemAchId(itemId, item) {
  if (item && Object.prototype.hasOwnProperty.call(item, 'achId')) return item.achId;
  const def = ACH_REWARD_TO_ACH[itemId];
  return def ? def.id : null;
}
function achSlotIds() {
  const out = [];
  if (typeof COSMETIC_SLOTS === 'undefined' || !COSMETIC_SLOTS) return out;
  const s = COSMETIC_SLOTS;
  if (Array.isArray(s)) {
    for (let i = 0; i < s.length; i++) {
      const x = s[i];
      let id = null;
      if (typeof x === 'string') id = x;
      else if (x && typeof x === 'object') id = x.id || x.key || x.slot || x.name || null;
      if (id && out.indexOf(id) < 0) out.push(id);
    }
  } else if (typeof s === 'object') {
    const keys = Object.keys(s);
    for (let i = 0; i < keys.length; i++) {
      if (s[keys[i]] === false) continue;
      if (out.indexOf(keys[i]) < 0) out.push(keys[i]);
    }
  }
  return out;
}
function achValidSlot(slot) {
  if (!slot) return false;
  return achSlotIds().indexOf(slot) >= 0;
}
function achGetSetDef(setId) {
  if (!setId || typeof COSMETIC_SETS === 'undefined' || !COSMETIC_SETS) return null;
  const sets = COSMETIC_SETS;
  if (Array.isArray(sets)) {
    for (let i = 0; i < sets.length; i++) {
      if (sets[i] && sets[i].id === setId) return sets[i];
    }
    return null;
  }
  if (typeof sets === 'object') return sets[setId] || null;
  return null;
}
function achSetItemPairs(items) {
  const pairs = [];
  if (!items) return pairs;
  if (Array.isArray(items)) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (typeof it === 'string') {
        const c = achGetCosmetic(it);
        const slot = c && (c.slot || c.slotId || c.category);
        if (slot) pairs.push([slot, it]);
      } else if (it && typeof it === 'object') {
        const id = it.id || it.itemId || null;
        const c = id ? achGetCosmetic(id) : null;
        const slot = it.slot || it.slotId || (c && (c.slot || c.slotId || c.category)) || null;
        if (slot && id) pairs.push([slot, id]);
      }
    }
    return pairs;
  }
  if (typeof items === 'object') {
    const keys = Object.keys(items);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const v = items[k];
      if (typeof v === 'string') pairs.push([k, v]);
      else if (v && typeof v === 'object') {
        const id = v.id || v.itemId || null;
        if (id) pairs.push([v.slot || k, id]);
      }
    }
  }
  return pairs;
}

// ---------------------------------------------------------------------------
// Unlock / evaluation engine
// ---------------------------------------------------------------------------
function achIsUnlocked(achId) {
  achEnsureData();
  return !!(achId && ACH.data.unlocked && ACH.data.unlocked[achId]);
}

function achIsItemUnlocked(itemId) {
  achEnsureData();
  if (itemId === null || itemId === undefined || itemId === '') return true;
  if (ACH.data.cheatUnlockAll === true) return true;
  const item = achGetCosmetic(itemId);
  if (!item) {
    const def = ACH_REWARD_TO_ACH[itemId];
    if (def) return achIsUnlocked(def.id);
    return false;
  }
  const achId = achItemAchId(itemId, item);
  if (achId === null || achId === undefined) return true;
  return achIsUnlocked(achId);
}

function achUnlock(id, opts) {
  achEnsureData();
  const def = ACH_DEF_MAP[id];
  if (!def) return false;
  if (ACH.data.unlocked[id]) return false;
  let diff;
  if (opts && (opts.diff === 'hell' || opts.diff === 'standard')) diff = normalizeDifficulty(opts.diff);
  else diff = normalizeDifficulty(getDifficultyId());
  if (def.hellOnly && diff !== 'hell') return false;
  if (def.hellOnly) diff = 'hell';
  ACH.data.unlocked[id] = { at: Date.now(), diff };
  ACH.runUnlocks.push(def);
  ACH.unread = achNum(ACH.unread) + 1;
  achSave();
  if (!(opts && opts.silent)) {
    const reward = achGetCosmetic(def.rewardId);
    const mythic = !!(def.hellOnly || (reward && reward.rarity === 'mythic'));
    if (typeof SFX !== 'undefined' && SFX && typeof SFX.achievement === 'function') {
      try { SFX.achievement(mythic); } catch (e) { /* ignore audio errors */ }
    }
    if (typeof uiShowAchToast === 'function') {
      try { uiShowAchToast(def); } catch (e) { /* ignore ui errors */ }
    }
    if (typeof uiRefreshAchBadge === 'function') {
      try { uiRefreshAchBadge(); } catch (e) { /* ignore ui errors */ }
    }
  }
  return true;
}

function achRealtimeMatch(def, runStats, diff) {
  const career = ACH.data.career;
  const r = achRunOf(runStats);
  switch (def.id) {
    case 'career_takedowns_5': return achNum(career.takedowns) >= 5;
    case 'career_boost_60s': return achNum(career.boostTime) >= 60;
    case 'career_dist_30km': return achNum(career.distance) >= 30000;
    case 'career_hits_150': return achNum(career.hits) >= 150;
    case 'career_takedowns_30': return achNum(career.takedowns) >= 30;
    case 'collector_15': return Object.keys(ACH.data.unlocked).length >= 15;
    case 'near_miss_10_run': return achNum(r.nearMisses) >= 10;
    case 'combo_15': return achNum(r.maxCombo) >= 15;
    case 'parry_3_run': return achNum(r.parries) >= 3;
    case 'overdrive_2_run': return achNum(r.overdrives) >= 2;
    case 'top_speed_460': return achSpeedKmh(r.topSpeed) >= 460;
    case 'takedowns_8_run': return achNum(r.takedowns) >= 8;
    case 'boss_neon': return !!(career.bossesDefeated && career.bossesDefeated.neon);
    case 'boss_yunque': return !!(career.bossesDefeated && career.bossesDefeated.yunque);
    case 'boss_chixiu': return !!(career.bossesDefeated && career.bossesDefeated.chixiu);
    case 'boss_youchao': return !!(career.bossesDefeated && career.bossesDefeated.youchao);
    case 'secret_parry_ko': return false; // event-driven only
    case 'hell_boss_ko': return diff === 'hell' && achNum(career.hellBosses) >= 1;
    case 'hell_combat_master': return diff === 'hell' && (achNum(r.takedowns) >= 6 || achNum(r.parries) >= 4);
    default: return false;
  }
}

function achCheckRealtime(runStats, diff) {
  const d = normalizeDifficulty(diff);
  for (let guard = 0; guard < 64; guard++) {
    let any = false;
    for (let i = 0; i < ACH_DEFS.length; i++) {
      const def = ACH_DEFS[i];
      if (def.type !== 'realtime') continue;
      if (def.hellOnly && d !== 'hell') continue;
      if (achIsUnlocked(def.id)) continue;
      let ok = false;
      try { ok = achRealtimeMatch(def, runStats, d); } catch (e) { ok = false; }
      if (!ok) continue;
      if (achUnlock(def.id, { diff: def.hellOnly ? 'hell' : d })) any = true;
    }
    if (!any) break;
  }
}

function achFinishMatch(def, runStats, verdict, diff, mapId) {
  const career = ACH.data.career;
  const r = achRunOf(runStats);
  const placement = Number(r.placement);
  const gi = (verdict && Number.isFinite(Number(verdict.gradeIdx))) ? Number(verdict.gradeIdx) : -1;
  const crashes = achNum(r.crashes);
  switch (def.id) {
    case 'first_run': return achNum(career.runs) >= 1;
    case 'grade_s_plus': return gi >= 4;
    case 'no_crash_win': return r.crashes !== undefined && crashes === 0 && placement === 1;
    case 'grade_sss': return gi >= 6;
    case 'win_yunque': return mapId === 'yunque' && placement === 1;
    case 'all_maps_clear': return ACH_MAP_IDS.every(id => !!(career.mapsCleared && career.mapsCleared[id]));
    case 'all_bikes_clear': return ACH_BIKE_IDS.every(id => !!(career.bikesCleared && career.bikesCleared[id]));
    case 'secret_clutch_win': {
      const hp = achNum(r.healthLeft);
      const maxHp = achNum(r.maxHealth) || 100;
      return placement === 1 && hp > 0 && hp / maxHp < 0.20;
    }
    case 'hell_first_clear': return diff === 'hell' && achNum(career.hellRuns) >= 1;
    case 'hell_first_win': return diff === 'hell' && placement === 1;
    case 'hell_no_crash': return diff === 'hell' && crashes === 0;
    case 'hell_all_maps': return diff === 'hell' && ACH_MAP_IDS.every(id => !!(career.hellMapsCleared && career.hellMapsCleared[id]));
    default: return false;
  }
}

function achCheckFinish(runStats, verdict, diff, mapId) {
  const d = normalizeDifficulty(diff);
  for (let guard = 0; guard < 64; guard++) {
    let any = false;
    for (let i = 0; i < ACH_DEFS.length; i++) {
      const def = ACH_DEFS[i];
      if (def.type !== 'finish' && def.id !== 'collector_15') continue;
      if (def.hellOnly && d !== 'hell') continue;
      if (achIsUnlocked(def.id)) continue;
      let ok = false;
      if (def.id === 'collector_15') ok = Object.keys(ACH.data.unlocked).length >= 15;
      else {
        try { ok = achFinishMatch(def, runStats, verdict, d, mapId); } catch (e) { ok = false; }
      }
      if (!ok) continue;
      if (achUnlock(def.id, { diff: def.hellOnly ? 'hell' : d })) any = true;
    }
    if (!any) break;
  }
}

function achCheckCollectorLoop(diff) {
  const d = normalizeDifficulty(diff);
  for (let guard = 0; guard < 8; guard++) {
    if (achIsUnlocked('collector_15')) break;
    if (Object.keys(ACH.data.unlocked).length < 15) break;
    if (!achUnlock('collector_15', { diff: d })) break;
  }
}

// ---------------------------------------------------------------------------
// Run lifecycle
// ---------------------------------------------------------------------------
function achStartRun() {
  ACH.runUnlocks = [];
  ACH._cursor = {
    distance: 0, boostTime: 0, hits: 0, takedowns: 0, parries: 0, nearMisses: 0, overdrives: 0,
  };
}

function achSyncRunStats(p) {
  achEnsureData();
  if (!p || !p.stats || typeof p.stats !== 'object') return;
  if (!ACH._cursor || typeof ACH._cursor !== 'object') {
    ACH._cursor = {
      distance: 0, boostTime: 0, hits: 0, takedowns: 0, parries: 0, nearMisses: 0, overdrives: 0,
    };
  }
  const stats = p.stats;
  const career = ACH.data.career;
  const cursor = ACH._cursor;
  let changed = false;

  // Distance excludes the start-line offset so RUN_START does not count as mileage.
  if (stats.distance !== undefined && stats.distance !== null) {
    const startZ = (typeof START_Z === 'number' && Number.isFinite(START_Z)) ? START_Z : 18;
    const runDist = Math.max(0, achNum(stats.distance) - startZ);
    const prevDist = achNum(cursor.distance);
    if (runDist > prevDist) {
      career.distance = achNum(career.distance) + (runDist - prevDist);
      cursor.distance = runDist;
      changed = true;
    } else if (runDist < prevDist) {
      cursor.distance = runDist;
    }
  }

  const keys = ['boostTime', 'hits', 'takedowns', 'parries', 'nearMisses', 'overdrives'];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (stats[k] === undefined || stats[k] === null) continue;
    const cur = achNum(stats[k]);
    const prev = achNum(cursor[k]);
    if (cur > prev) {
      career[k] = achNum(career[k]) + (cur - prev);
      changed = true;
    }
    cursor[k] = cur;
  }

  const before = Object.keys(ACH.data.unlocked).length;
  achCheckRealtime(stats, getDifficultyId());
  const after = Object.keys(ACH.data.unlocked).length;
  if (changed || after !== before) achSave();
}

function achExtractMapId(payload) {
  let id = null;
  if (typeof payload === 'string') id = payload;
  else if (payload && typeof payload === 'object') {
    id = payload.mapId || payload.map || (payload.def && payload.def.id) || payload.id || null;
  }
  if (!id) {
    if (typeof activeMapId !== 'undefined' && activeMapId) id = activeMapId;
    else if (typeof window !== 'undefined' && window && window.__RR_ACTIVE_MAP) id = window.__RR_ACTIVE_MAP;
    else id = 'neon';
  }
  return typeof id === 'string' ? id : null;
}

function achRecordEvent(type, payload) {
  achEnsureData();
  const diff = normalizeDifficulty(getDifficultyId());
  const career = ACH.data.career;
  let changed = false;
  if (type === 'boss_ko') {
    const mapId = achExtractMapId(payload);
    if (mapId) {
      if (!career.bossesDefeated[mapId]) {
        career.bossesDefeated[mapId] = true;
        changed = true;
      }
      const bossAch = ACH_BOSS_ACH[mapId];
      if (bossAch) achUnlock(bossAch, { diff });
    }
    if (diff === 'hell') {
      career.hellBosses = achNum(career.hellBosses) + 1;
      changed = true;
      achUnlock('hell_boss_ko', { diff: 'hell' });
    }
  } else if (type === 'parry_ko') {
    achUnlock('secret_parry_ko', { diff });
  }
  if (changed) achSave();
  const before = Object.keys(ACH.data.unlocked).length;
  achCheckCollectorLoop(diff);
  if (Object.keys(ACH.data.unlocked).length !== before) achSave();
}

function achFinishRun(p, verdict, mapIdOpt) {
  achEnsureData();
  if (!p) p = { stats: {}, spec: null, maxHealth: 100 };
  achSyncRunStats(p);
  const diff = normalizeDifficulty(getDifficultyId());
  const career = ACH.data.career;
  const stats = (p.stats && typeof p.stats === 'object') ? p.stats : ((verdict && verdict.stats) || {});
  let mapId = (typeof mapIdOpt === 'string' && mapIdOpt) ? mapIdOpt : null;
  if (!mapId) {
    if (typeof activeMapId !== 'undefined' && activeMapId) mapId = activeMapId;
    else if (typeof window !== 'undefined' && window && window.__RR_ACTIVE_MAP) mapId = window.__RR_ACTIVE_MAP;
    else mapId = 'neon';
  }
  const bikeId = (p && p.spec && p.spec.id) ? p.spec.id : 'nightfalcon';
  const placement = Number(stats.placement !== undefined && stats.placement !== null
    ? stats.placement
    : (p && p.placement !== undefined && p.placement !== null ? p.placement : 13)) || 13;
  const healthLeft = stats.healthLeft !== undefined && stats.healthLeft !== null
    ? achNum(stats.healthLeft)
    : achNum(p && p.health);
  const maxHealth = achNum(p && p.maxHealth) || achNum(p && p.spec && p.spec.health) || 100;

  career.runs = achNum(career.runs) + 1;
  career.mapsCleared[mapId] = true;
  career.bikesCleared[bikeId] = true;
  if (placement === 1) career.wins = achNum(career.wins) + 1;
  if (diff === 'hell') {
    career.hellRuns = achNum(career.hellRuns) + 1;
    career.hellMapsCleared[mapId] = true;
    if (placement === 1) career.hellWins = achNum(career.hellWins) + 1;
  }

  const runStats = {
    ...stats,
    placement,
    healthLeft,
    maxHealth,
    crashes: achNum(stats.crashes),
    mapId,
    diff,
    gradeIdx: (verdict && Number.isFinite(Number(verdict.gradeIdx))) ? Number(verdict.gradeIdx) : -1,
  };

  achCheckFinish(runStats, verdict || null, diff, mapId);
  achSave();
  return ACH.runUnlocks.slice();
}

// ---------------------------------------------------------------------------
// Public API: loadout / preview / progress / summary / import-export
// ---------------------------------------------------------------------------
function achActivateCheatUnlockAll() {
  achEnsureData();
  ACH.data.cheatUnlockAll = true;
  achSave();
  if (typeof uiRefreshAchBadge === 'function') {
    try { uiRefreshAchBadge(); } catch (e) { /* ignore */ }
  }
  return true;
}

function achDeactivateCheatUnlockAll() {
  achEnsureData();
  ACH.data.cheatUnlockAll = false;
  const raw = (ACH.data.equipped && typeof ACH.data.equipped === 'object' && !Array.isArray(ACH.data.equipped))
    ? ACH.data.equipped
    : {};
  let cleaned = null;
  if (typeof sanitizeLoadout === 'function') {
    try { cleaned = sanitizeLoadout(raw, achIsItemUnlocked); } catch (e) { cleaned = null; }
  }
  if (!cleaned || typeof cleaned !== 'object' || Array.isArray(cleaned)) {
    let base = {};
    if (typeof defaultLoadout === 'function') {
      try { base = defaultLoadout() || {}; } catch (e) { base = {}; }
    }
    cleaned = {};
    const slots = Object.keys(base);
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const candidate = raw[slot];
      const ok = typeof candidate === 'string' && typeof achIsItemUnlocked === 'function' && achIsItemUnlocked(candidate);
      cleaned[slot] = ok ? candidate : base[slot];
    }
  }
  ACH.data.equipped = { ...cleaned };
  achSave();
  achSyncPlayerCosmetics();
  if (typeof uiRefreshAchBadge === 'function') {
    try { uiRefreshAchBadge(); } catch (e) { /* ignore */ }
  }
  return false;
}

function achToggleCheatUnlockAll() {
  achEnsureData();
  if (ACH.data.cheatUnlockAll === true) return achDeactivateCheatUnlockAll();
  achActivateCheatUnlockAll();
  return true;
}

function achGetEquipped() {
  if (ACH._equippedCache && ACH._equippedRev === ACH._loadoutRev && ACH.data) return ACH._equippedCache;
  achEnsureData();
  const rev = ACH._loadoutRev;
  ACH._equippedCache = achSanitizeEquipped(ACH.data.equipped);
  ACH._equippedRev = rev;
  return ACH._equippedCache;
}

function achGetEffectiveLoadout() {
  if (ACH._effectiveCache && ACH._effectiveRev === ACH._loadoutRev && ACH.data) return ACH._effectiveCache;
  achEnsureData();
  const eq = achGetEquipped();
  const rev = ACH._loadoutRev;
  const pv = (ACH.preview && typeof ACH.preview === 'object') ? ACH.preview : null;
  ACH._effectiveCache = pv ? { ...eq, ...pv } : eq;
  ACH._effectiveRev = rev;
  return ACH._effectiveCache;
}

function achEquip(slot, itemId) {
  achEnsureData();
  if (!achValidSlot(slot)) return false;
  if (!achIsItemUnlocked(itemId)) return false;
  if (!ACH.data.equipped || typeof ACH.data.equipped !== 'object') ACH.data.equipped = achNewDefaultLoadout();
  ACH.data.equipped[slot] = itemId;
  if (ACH.preview && Object.prototype.hasOwnProperty.call(ACH.preview, slot)) {
    delete ACH.preview[slot];
    if (Object.keys(ACH.preview).length === 0) {
      ACH.preview = null;
      ACH.previewSetId = null;
    }
  }
  achSave();
  achSyncPlayerCosmetics();
  if (typeof SFX !== 'undefined' && SFX && typeof SFX.equip === 'function') {
    try { SFX.equip(); } catch (e) { /* ignore audio errors */ }
  }
  return true;
}

function achSetPreview(slot, itemId) {
  achEnsureData();
  if (!achValidSlot(slot)) return false;
  if (itemId === null || itemId === undefined) {
    if (ACH.preview && typeof ACH.preview === 'object') {
      delete ACH.preview[slot];
      if (Object.keys(ACH.preview).length === 0) ACH.preview = null;
    }
    ACH.previewSetId = null;
    achSyncPlayerCosmetics();
    return true;
  }
  if (!ACH.preview || typeof ACH.preview !== 'object') ACH.preview = {};
  ACH.preview[slot] = itemId;
  ACH.previewSetId = null;
  achSyncPlayerCosmetics();
  return true;
}

function achPreviewSet(setId) {
  achEnsureData();
  const setDef = achGetSetDef(setId);
  if (!setDef) return false;
  const items = setDef.items || setDef.slots || null;
  const pairs = achSetItemPairs(items);
  const preview = {};
  for (let i = 0; i < pairs.length; i++) preview[pairs[i][0]] = pairs[i][1];
  ACH.preview = Object.keys(preview).length ? preview : null;
  ACH.previewSetId = setId;
  achSyncPlayerCosmetics();
  return true;
}

function achClearPreview() {
  achEnsureData();
  ACH.preview = null;
  ACH.previewSetId = null;
  achSyncPlayerCosmetics();
}

function achGetProgress(achId, runStatsOpt) {
  achEnsureData();
  const def = ACH_DEF_MAP[achId];
  if (!def) return { cur: 0, target: 0, pct: 0 };
  let raw = { cur: 0, target: achNum(def.target) || 1 };
  try {
    if (typeof def.progress === 'function') {
      raw = def.progress(ACH.data, runStatsOpt || {}) || raw;
    }
  } catch (e) { raw = { cur: 0, target: achNum(def.target) || 1 }; }
  const target = Math.max(1, achNum(raw && raw.target) || achNum(def.target) || 1);
  const cur = achNum(raw && raw.cur);
  const pct = achClamp(cur / target * 100, 0, 100);
  return { cur, target, pct };
}

function achSummary() {
  achEnsureData();
  const unlocked = ACH.data.unlocked || {};
  let unlockedCount = 0;
  let hellUnlocked = 0;
  for (let i = 0; i < ACH_DEFS.length; i++) {
    const def = ACH_DEFS[i];
    if (unlocked[def.id]) {
      unlockedCount++;
      if (def.hellOnly) hellUnlocked++;
    }
  }
  return {
    unlockedCount,
    totalCount: ACH_DEFS.length,
    hellUnlocked,
    hellTotal: 6,
    cheatUnlockAll: !!ACH.data.cheatUnlockAll,
  };
}

function achExportJson() {
  achEnsureData();
  return JSON.stringify(ACH.data, null, 2);
}

function achImportJson(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return { ok: false, error: 'empty input' };
  let raw;
  try { raw = JSON.parse(rawText); } catch (e) { return { ok: false, error: 'invalid JSON' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'invalid root object' };
  if (raw.v !== 1) return { ok: false, error: 'unsupported schema version' };
  if (!raw.unlocked || typeof raw.unlocked !== 'object' || Array.isArray(raw.unlocked)) return { ok: false, error: 'invalid unlocked map' };
  if (!raw.career || typeof raw.career !== 'object' || Array.isArray(raw.career)) return { ok: false, error: 'invalid career object' };
  if (raw.equipped !== undefined && (raw.equipped === null || typeof raw.equipped !== 'object' || Array.isArray(raw.equipped))) {
    return { ok: false, error: 'invalid equipped object' };
  }
  const next = achSanitizeData(raw);
  ACH.data = next;
  ACH.preview = null;
  ACH.previewSetId = null;
  ACH.unread = 0;
  ACH.runUnlocks = [];
  achSave();
  achSyncPlayerCosmetics();
  if (typeof uiRefreshAchBadge === 'function') {
    try { uiRefreshAchBadge(); } catch (e) { /* ignore */ }
  }
  return { ok: true };
}

function achReset() {
  ACH.data = achFreshData();
  ACH.preview = null;
  ACH.previewSetId = null;
  ACH.unread = 0;
  ACH.runUnlocks = [];
  achSave();
  achSyncPlayerCosmetics();
  if (typeof uiRefreshAchBadge === 'function') {
    try { uiRefreshAchBadge(); } catch (e) { /* ignore */ }
  }
}

function achDebugUnlockAll() {
  achEnsureData();
  const diff = normalizeDifficulty(getDifficultyId());
  for (let i = 0; i < ACH_DEFS.length; i++) {
    const def = ACH_DEFS[i];
    if (achIsUnlocked(def.id)) continue;
    achUnlock(def.id, { silent: true, diff: def.hellOnly ? 'hell' : diff });
  }
  achSave();
  return ACH_DEFS.length;
}
