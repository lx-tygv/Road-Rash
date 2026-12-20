// ==================== maps/10-yunque.js ====================
// 云阙天路 CLOUDSPINE — 9.6 km dawn pilgrimage: stone gate, plank walk over
// the pines, a stone bridge through the cloud sea, cliffside temples, wind
// ridge, golden stair and the heavenly finish. Geometry + dressing custom.

function yqCenterX(z) {
  return 27 * Math.sin(z * 0.0046 + 0.3) + 12 * Math.sin(z * 0.0108 + 2.2) + 4.5 * Math.sin(z * 0.0235 + 0.7);
}
function yqCenterXd(z) {
  return 27 * 0.0046 * Math.cos(z * 0.0046 + 0.3) + 12 * 0.0108 * Math.cos(z * 0.0108 + 2.2) + 4.5 * 0.0235 * Math.cos(z * 0.0235 + 0.7);
}
function yqCenterXdd(z) {
  return -27 * 0.0046 * 0.0046 * Math.sin(z * 0.0046 + 0.3) - 12 * 0.0108 * 0.0108 * Math.sin(z * 0.0108 + 2.2) - 4.5 * 0.0235 * 0.0235 * Math.sin(z * 0.0235 + 0.7);
}
function yqElev(z) {
  return 18 * smooth01(150, 1150, z) + 22 * smooth01(1400, 2550, z) + 16 * smooth01(2750, 3950, z)
    - 14 * smooth01(4050, 5000, z) + 20 * smooth01(5300, 6450, z) + 30 * smooth01(6650, 7950, z) + 8 * smooth01(8200, 9000, z);
}

const YQ_STONE = [0.24, 0.25, 0.22];
const YQ_STONE_L = [0.40, 0.40, 0.33];
const YQ_STONE_D = [0.095, 0.11, 0.10];
const YQ_WOOD = [0.25, 0.14, 0.075];
const YQ_WOOD_D = [0.11, 0.065, 0.04];
const YQ_TILE = [0.055, 0.15, 0.13];
const YQ_PINE = [0.045, 0.13, 0.075];
const YQ_PINE_L = [0.08, 0.22, 0.12];
const YQ_ROCK = [0.14, 0.17, 0.18];
const YQ_ROCK_D = [0.075, 0.095, 0.10];
const YQ_SNOW = [0.66, 0.78, 0.82];
const YQ_CLOUD = [0.56, 0.67, 0.70];
const YQ_MIST = [0.38, 0.52, 0.55];
const YQ_CINNABAR = [0.56, 0.13, 0.07];
const YQ_CINNABAR_D = [0.26, 0.075, 0.055];
const YQ_GOLD = [1.0, 0.70, 0.28];
const YQ_JADE = [0.25, 0.85, 0.62];
const YQ_WARM = [1.0, 0.62, 0.26];
const YQ_PEAK_TONES = [
  [0.055, 0.085, 0.11], [0.07, 0.105, 0.12], [0.09, 0.10, 0.13], [0.06, 0.095, 0.085], [0.11, 0.115, 0.12]
];

const YQ_DISTRICTS = [
  { key: 'gate', name: '山门石阶', en: 'MOUNTAIN GATE', start: 0, end: 1250, index: '01',
    tagline: '青石为阶 · 古松作证', brief: '云阙天路的入口。石灯、松影、朱漆牌楼一路引你向上。',
    a: [0.20, 0.42, 0.30], b: [0.86, 0.58, 0.26], fog: [0.045, 0.070, 0.055],
    hexA: '#58c79a', hexB: '#f2b45c', accent: [0.95, 0.70, 0.35] },
  { key: 'plank', name: '松涛栈道', en: 'PINE PLANK ROAD', start: 1250, end: 2450, index: '02',
    tagline: '万壑松风 · 一线栈道', brief: '木板栈道贴着悬崖伸展，脚下松涛起伏，风里全是树脂香。',
    a: [0.18, 0.36, 0.28], b: [0.45, 0.55, 0.30], fog: [0.040, 0.060, 0.050],
    hexA: '#4fb08f', hexB: '#c8c56a', accent: [0.80, 0.80, 0.35] },
  { key: 'cloud', name: '云海飞桥', en: 'CLOUDSEA BRIDGE', start: 2450, end: 3600, index: '03',
    tagline: '云在脚下 · 桥在天上', brief: '一座石桥横穿云海，桥下是翻涌的晨雾，远处群峰只剩剪影。',
    a: [0.30, 0.48, 0.56], b: [0.52, 0.62, 0.68], fog: [0.055, 0.075, 0.085],
    hexA: '#7cc2e2', hexB: '#c5d6e0', accent: [0.60, 0.85, 1.0] },
  { key: 'temple', name: '悬空古寺', en: 'CLIFFSIDE TEMPLES', start: 3600, end: 4850, index: '04',
    tagline: '朱墙碧瓦 · 钟声出云', brief: '古寺依崖而建，飞檐层层叠进云里，晨钟在耳边久久不散。',
    a: [0.50, 0.22, 0.14], b: [0.80, 0.46, 0.20], fog: [0.055, 0.050, 0.045],
    hexA: '#e0644a', hexB: '#ffb06e', accent: [1.0, 0.62, 0.30] },
  { key: 'gale', name: '风啸崖', en: 'GALE RIDGE', start: 4850, end: 6100, index: '05',
    tagline: '风从口入 · 旗向云烧', brief: '最窄的一段崖脊。经幡猎猎作响，逆风把每一脚油门都压得发沉。',
    a: [0.34, 0.44, 0.50], b: [0.72, 0.56, 0.26], fog: [0.048, 0.060, 0.070],
    hexA: '#89a9d0', hexB: '#e7b25a', accent: [0.85, 0.80, 0.55] },
  { key: 'stair', name: '金顶天阶', en: 'GOLDEN STAIR', start: 6100, end: 7950, index: '06',
    tagline: '金瓦接天 · 一步一阶', brief: '石阶被晨光镀成金色，两侧宫阙越升越高，终点已经在云上。',
    a: [0.80, 0.58, 0.20], b: [1.0, 0.78, 0.36], fog: [0.060, 0.054, 0.040],
    hexA: '#ffd066', hexB: '#ffe9a8', accent: [1.0, 0.82, 0.40] },
  { key: 'summit', name: '云阙天宫', en: 'HEAVENLY GATE', start: 7950, end: 9600, index: '07',
    tagline: '云阙之上 · 天门既开', brief: '最后一程。朱柱撑起天门，金色匾额悬在云海尽头——云阙之主就在那里等你。',
    a: [0.72, 0.42, 0.28], b: [1.0, 0.86, 0.55], fog: [0.062, 0.062, 0.062],
    hexA: '#ffa65e', hexB: '#ffe8b0', accent: [1.0, 0.86, 0.55] }
];

const YQ_SECTORS = [620, 1950, 3300, 4600, 5900, 7300, 8800];

const YQ_GRADES = [
  { g: 'D', min: 0, title: '初登山门', sub: '山脚喘息的旅人' },
  { g: 'C', min: 52, title: '松涛听风', sub: '栈道上的过客' },
  { g: 'B', min: 96, title: '云海横渡', sub: '飞桥上的行脚' },
  { g: 'A', min: 142, title: '古寺闻钟', sub: '钟声里的挑战者' },
  { g: 'S', min: 188, title: '风啸踏脊', sub: '与风对赌的勇士' },
  { g: 'SS', min: 226, title: '金顶问天', sub: '天阶尽头的求道者' },
  { g: 'SSS', min: 264, title: '云阙封神', sub: '天门既开，唯你独尊' }
];

const YQ_ROSTER = [
  { name: '阿青', title: '山门守夜人', tier: 0, style: 'kick', weapon: null, speedMax: 44.5, healthMax: 56,
    aggr: 0.36, dmg: 0.80, block: 0.03, preferSide: -1, startZ: 23, startLat: -1.6,
    pal: { primary: [0.16, 0.60, 0.45], accent: [0.95, 0.72, 0.30], visor: [0.80, 1.0, 0.85], suit: [0.06, 0.16, 0.13], scarf2: [0.90, 0.40, 0.20] } },
  { name: '石三', title: '石阶脚夫', tier: 0, style: 'combo', weapon: null, speedMax: 45.2, healthMax: 50,
    aggr: 0.44, dmg: 0.72, block: 0.05, preferSide: 1, startZ: 25.5, startLat: 4.8,
    pal: { primary: [0.32, 0.30, 0.26], accent: [0.90, 0.60, 0.20], visor: [0.90, 0.85, 0.60], suit: [0.12, 0.12, 0.10], scarf2: [0.50, 0.40, 0.20] } },
  { name: '小满', title: '采药童子', tier: 0, style: 'punch', weapon: null, speedMax: 43.2, healthMax: 60,
    aggr: 0.34, dmg: 0.86, block: 0.02, preferSide: -1, startZ: 28, startLat: -4.8,
    pal: { primary: [0.20, 0.50, 0.25], accent: [0.95, 0.90, 0.50], visor: [0.90, 1.0, 0.80], suit: [0.08, 0.16, 0.10], scarf2: [0.95, 0.55, 0.20] } },
  { name: '青松', title: '栈道看客', tier: 1, style: 'pipe', weapon: 'pipe', speedMax: 46.4, healthMax: 88,
    aggr: 0.56, dmg: 0.98, block: 0.15, preferSide: 1, startZ: 33, startLat: 1.6,
    pal: { primary: [0.14, 0.42, 0.32], accent: [0.65, 0.95, 0.65], visor: [0.85, 1.0, 0.90], suit: [0.05, 0.12, 0.10], scarf2: [0.80, 0.60, 0.25] } },
  { name: '白鹿', title: '云麓骑手', tier: 1, style: 'combo', weapon: null, speedMax: 47.2, healthMax: 76,
    aggr: 0.62, dmg: 0.94, block: 0.12, preferSide: -1, startZ: 35.5, startLat: -4.8,
    pal: { primary: [0.75, 0.80, 0.80], accent: [0.35, 0.75, 0.85], visor: [0.85, 0.95, 1.0], suit: [0.20, 0.22, 0.25], scarf2: [0.90, 0.45, 0.35] } },
  { name: '老铁', title: '金顶力士', tier: 1, style: 'brawler', weapon: null, speedMax: 46.2, healthMax: 90,
    aggr: 0.58, dmg: 1.02, block: 0.14, preferSide: 1, startZ: 38, startLat: 4.8,
    pal: { primary: [0.60, 0.35, 0.14], accent: [1.0, 0.72, 0.25], visor: [1.0, 0.85, 0.50], suit: [0.18, 0.11, 0.06], scarf2: [0.90, 0.30, 0.20] } },
  { name: '骤雨', title: '风驰客', tier: 2, style: 'lunge', weapon: null, speedMax: 48.3, healthMax: 104,
    aggr: 0.72, dmg: 1.07, block: 0.10, preferSide: -1, startZ: 41.5, startLat: -1.6,
    pal: { primary: [0.20, 0.35, 0.65], accent: [0.55, 0.85, 1.0], visor: [0.85, 0.95, 1.0], suit: [0.07, 0.10, 0.20], scarf2: [0.40, 0.80, 0.90] } },
  { name: '赤霄', title: '金顶守将', tier: 2, style: 'kickCombo', weapon: null, speedMax: 48.6, healthMax: 102,
    aggr: 0.74, dmg: 1.06, block: 0.18, preferSide: 1, startZ: 44.5, startLat: 1.6,
    pal: { primary: [0.62, 0.12, 0.08], accent: [1.0, 0.70, 0.25], visor: [1.0, 0.75, 0.40], suit: [0.18, 0.05, 0.04], scarf2: [1.0, 0.50, 0.20] } },
  { name: '玄石', title: '断云力士', tier: 2, style: 'ram', weapon: null, speedMax: 47.4, healthMax: 118,
    aggr: 0.70, dmg: 1.13, block: 0.18, preferSide: -1, startZ: 47.5, startLat: -4.8,
    pal: { primary: [0.25, 0.26, 0.28], accent: [0.55, 0.85, 0.80], visor: [0.80, 0.90, 0.90], suit: [0.07, 0.08, 0.09], scarf2: [0.35, 0.70, 0.60] } },
  { name: '寒山', title: '翠微巡守', tier: 3, style: 'slam', weapon: 'pipe', speedMax: 50.0, healthMax: 146,
    aggr: 0.85, dmg: 1.24, block: 0.30, preferSide: 1, startZ: 51, startLat: 4.8,
    pal: { primary: [0.16, 0.45, 0.30], accent: [1.0, 0.80, 0.35], visor: [0.90, 1.0, 0.85], suit: [0.05, 0.12, 0.08], scarf2: [0.90, 0.65, 0.25], spikes: true } },
  { name: '白霜', title: '云阙刺客', tier: 3, style: 'chain', weapon: 'chain', speedMax: 50.6, healthMax: 130,
    aggr: 0.84, dmg: 1.17, block: 0.34, preferSide: -1, startZ: 54, startLat: -1.6,
    pal: { primary: [0.75, 0.85, 0.90], accent: [0.35, 0.90, 0.95], visor: [0.90, 1.0, 1.0], suit: [0.12, 0.16, 0.20], scarf2: [0.60, 0.85, 1.0], spikes: true } },
  { name: '玄冥君', title: '云阙之主', tier: 4, style: 'boss', weapon: 'blade', speedMax: 51.6, healthMax: 188,
    aggr: 0.96, dmg: 1.29, block: 0.38, preferSide: 1, startZ: 58, startLat: 1.6, boss: true,
    pal: { primary: [0.45, 0.10, 0.18], accent: [1.0, 0.80, 0.30], visor: [1.0, 0.90, 0.50], suit: [0.10, 0.04, 0.08], scarf2: [0.95, 0.35, 0.25], spikes: true, boss: true } }
];

const YQ_ATTACK_DEFS = Object.assign({}, NEON_ATTACK_DEFS, {
  yqCleave: { kind: 'boss', windup: 0.70, dur: 1.25, range: 4.5, cooldown: 2.9, label: '云阙斩', hits: [{ dmg: 22, kb: 11.0 }], weaponArc: true, color: [0.35, 0.95, 0.72] },
  yqGale: { kind: 'boss', windup: 0.55, dur: 1.1, range: 4.3, cooldown: 2.6, label: '断云突', hits: [{ dmg: 18, kb: 9.0 }], lunge: true, weaponArc: true, color: [1.0, 0.8, 0.35] },
  yqHeaven: { kind: 'boss', windup: 0.92, dur: 1.6, range: 4.9, cooldown: 4.2, label: '云阙天罚', hits: [{ dmg: 28, kb: 13.0 }], weaponArc: true, color: [0.45, 1.0, 0.75], hyper: true }
});
const YQ_STYLE_POOLS = Object.assign({}, NEON_STYLE_POOLS, {
  boss: ['yqCleave', 'yqHeaven', 'yqGale', 'shove', 'yqCleave', 'kick']
});

const YQ_SKY = {
  zen: [0.030, 0.062, 0.115],
  horA: [0.34, 0.24, 0.24],
  horB: [0.24, 0.26, 0.34],
  glowA: [1.0, 0.58, 0.28],
  glowB: [1.0, 0.84, 0.55],
  cloudDark: [0.13, 0.16, 0.22],
  cloudLitA: [0.94, 0.62, 0.40],
  cloudLitB: [0.66, 0.72, 0.70],
  moon: [0.95, 0.97, 0.85],
  moonHalo: [0.42, 0.34, 0.20]
};

const YQ_MUSIC = {
  chords: [
    { root: 38, notes: [50, 57, 62, 66] },
    { root: 35, notes: [47, 54, 59, 62] },
    { root: 43, notes: [55, 59, 62, 66] },
    { root: 40, notes: [52, 57, 59, 64] }
  ],
  bass: [0, 0, 12, 0, 7, 0, 12, 7, 0, 0, 12, 0, 7, 12, 5, 7],
  arp: [24, 26, 31, 36, 31, 26, 31, 24, 24, 26, 31, 38, 31, 26, 31, 24],
  lead: [74, 76, 79, 81, 86],
  bpm: { title: 96, race: 132, finish: 104, results: 100 }
};

const YQ_THEME = {
  vars: {
    '--bg': '#070c0b',
    '--cyan': '#63e6c4',
    '--pink': '#ff8a4c',
    '--gold': '#ffd27a',
    '--violet': '#7fb8a8',
    '--red': '#ff5b47',
    '--green': '#87e0a0',
    '--orange': '#ffb35c',
    '--ink': '#04080a',
    '--line': 'rgba(255,236,200,.16)'
  },
  css: `
html[data-map="yunque"] #title { background: radial-gradient(ellipse at 50% 78%, rgba(255,150,80,.22), transparent 55%), linear-gradient(90deg, rgba(7,16,20,.92) 0%, rgba(7,16,20,.68) 31%, rgba(11,18,16,.24) 52%, rgba(7,14,16,.48) 76%, rgba(7,14,14,.84) 100%), linear-gradient(180deg, rgba(7,16,20,.78) 0%, rgba(11,18,16,0) 22%, rgba(11,18,16,0) 72%, rgba(8,8,7,.92) 100%); }
html[data-map="yunque"] #title::before { background-image: linear-gradient(rgba(99,230,196,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(99,230,196,.07) 1px, transparent 1px); }
html[data-map="yunque"] .eyebrow-tag { border-color: rgba(255,154,94,.55); background: rgba(60,22,12,.42); color: var(--gold); }
html[data-map="yunque"] .logo-cn { background-image: linear-gradient(180deg, #ffffff 0%, #fff1d6 32%, #ffd27a 55%, #ff8a4c 78%, #63e6c4 100%); -webkit-background-clip: text; background-clip: text; color: transparent; -webkit-text-fill-color: transparent; filter: drop-shadow(0 0 22px rgba(255,160,90,.45)); }
html[data-map="yunque"] .logo-cn::before, html[data-map="yunque"] .logo-cn::after { text-shadow: 0 0 16px rgba(99,230,196,.35); }
html[data-map="yunque"] .logo-en { -webkit-text-stroke-color: rgba(99,230,196,.55); }
html[data-map="yunque"] .title-sub { color: #ffd9a0; text-shadow: 0 0 20px rgba(255,140,80,.35); }
html[data-map="yunque"] .title-blurb b { color: var(--cyan); text-shadow: 0 0 12px rgba(99,230,196,.45); }
html[data-map="yunque"] .title-feats > div { border-color: rgba(99,230,196,.28); }
html[data-map="yunque"] .title-side { border-color: rgba(99,230,196,.25); background: linear-gradient(180deg, rgba(9,20,17,.86), rgba(7,9,9,.9)); }
html[data-map="yunque"] .title-side::before { background: linear-gradient(90deg, var(--cyan), transparent, var(--pink)); }
html[data-map="yunque"] .map-card.active { border-color: var(--cyan); box-shadow: 0 0 22px rgba(99,230,196,.22), inset 0 0 18px rgba(255,150,80,.08); }
`
};

const YQ_COPY = {
  pageTitle: '云阙天路 · CLOUDSPINE | 暴力摩托',
  eyebrowMain: 'CLOUDSPINE <i>//</i> ROAD RASH <i>//</i> 云阙天路',
  eyebrowTag: '东方仙侠 · 破晓山道',
  recordLabel: '云阙天路最佳纪录',
  kickerMain: '云阙之主镇守天门不知几百年',
  kickerEm: '今日破晓，有人要叩问天门',
  subHtml: '<span>云阙天路</span><i>◆</i><span>破晓叩关</span>',
  blurbHtml: '一条九千六百米的问天古道：从<b>山门石阶</b>出发，越过<b>松涛栈道</b>与<b>云海飞桥</b>，在<b>悬空古寺</b>的钟声里穿过<b>风啸崖</b>，踏上<b>金顶天阶</b>，最后在<b>云阙天宫</b>与云阙之主一决高下。',
  feats: [
    { b: '7 重天境', s: '山门 → 金顶 → 天门' },
    { b: '9.6 KM', s: '破晓问天古道' },
    { b: '11 路豪强', s: '含 1 位天门主宰' }
  ],
  marquee: ['云阙天路', '破晓叩关', '金顶天阶', '风啸崖', '云阙之主'],
  startLabel: '叩问天门',
  countdownTopHtml: 'CLOUDSPINE PILGRIMAGE <i>//</i> 云阙天路 <span>问天 · 第九重</span>',
  finishTopHtml: 'HEAVENLY GATE <i>//</i> 云阙天宫',
  resTitleHtml: 'CLOUDSPINE <i>//</i> 天门裁定',
  resTag: '天 门 评 定',
  resMetaHtml: '<span>破晓叩关</span><i>·</i><span>山门石阶 → 云阙天宫</span><i>·</i><span>丁酉年 · 破晓</span>',
  ringText: 'CLOUDSPINE ROAD RASH ✦ 天门评定 ✦ HEAVENLY VERDICT ✦ 云阙认证 ✦ '
};

const YQ_FX_PROFILE = {
  shape: 'round',
  phases: { a: 0.12, i: 0.30, overshoot: 1.05 },
  pulseHz: 0.22,
  sky: { doublePulseMs: 65, afterglow: 0.34, flashGain: 0.65, starGain: 0.55, cloudGain: 1.1, moonGain: 1.05 },
  weather: { rainGain: 0, streakGain: 0, fogGain: 1.15 },
  road: { wetGain: 0.08, reflectGain: 0.10, ringGain: 0.05, fastRing: 0 },
  signs: { flickerDepth: 0.08, glitchRate: 0.004 },
  boards: { glitchGain: 0.35, holoGain: 0.8, warningGain: 0.5, ringGain: 0.9 },
  holo: { fresnelGain: 0.85, scanGain: 0.28, glitchRate: 0.006, pulseGain: 0.85 },
  city: { windowGain: 0.78, shopGain: 0.45, neonGain: 0.65, fastScale: 0.5 },
  landmarks: { glowBudget: 0.88, pulseHz: 0.30, fastLod: 0.5 },
  tierBudget: { ultra: 1.0, high: 0.84, fast: 0.52 },
};

const YQ_ATMOSPHERE = {
  skyMix: [0.12, 0.20, 0.35, 0.22, 0.32, 0.18, 0.10],
  fogBase: 0.0015,
  fogTunnel: 0.0012,
  tunnelEdgeA: [0.10, 0.20, 0.18],
  tunnelEdgeB: [0.30, 0.22, 0.12],
  rain: 0,
  tunnelDry: 0.93,
  rainColor: [0.7, 0.8, 0.85]
};

// ---------------------------------------------------------------- dressing

function yqPine(pB, z, side, lat, s) {
  const p = roadPos(z, side * lat);
  const x = p[0], y = p[1] - 0.25;
  pB.cylinder([x, y, z], [x, y + 4.6 * s, z], 0.30 * s, 0.12 * s, YQ_WOOD, 0, 0, 5, false);
  for (let t = 0; t < 3; t++) {
    const yy = y + (1.9 + t * 1.25) * s;
    pB.cylinder([x, yy, z], [x, yy + 2.2 * s, z], (2.1 - t * 0.5) * s, 0.04, t === 2 ? YQ_PINE_L : YQ_PINE, 0.02, 0, 7, false);
  }
}

function yqLantern(pB, z, side, lat, s) {
  const p = roadPos(z, side * lat);
  const x = p[0], y = p[1];
  pB.box(x, y + 0.22 * s, z, 0.90 * s, 0.44 * s, 0.90 * s, YQ_STONE_D, 0);
  pB.box(x, y + 0.48 * s, z, 1.0 * s, 0.10 * s, 1.0 * s, YQ_STONE_L, 0);
  pB.box(x, y + 1.05 * s, z, 0.26 * s, 1.05 * s, 0.26 * s, YQ_STONE, 0);
  pB.box(x, y + 2.05 * s, z, 0.62 * s, 0.70 * s, 0.62 * s, YQ_WARM, 2.2);
  pB.box(x, y + 2.05 * s, z - 0.327 * s, 0.07 * s, 0.74 * s, 0.03 * s, YQ_STONE_D, 0);
  pB.box(x, y + 2.05 * s, z - 0.327 * s, 0.66 * s, 0.07 * s, 0.03 * s, YQ_STONE_D, 0);
  pB.box(x, y + 2.44 * s, z, 1.0 * s, 0.14 * s, 1.0 * s, YQ_STONE_D, 0);
  pB.cylinder([x, y + 2.50 * s, z], [x, y + 2.95 * s, z], 0.48 * s, 0.06 * s, YQ_TILE, 0, 0, 4, false);
  pB.sphere(x, y + 3.0 * s, z, 0.08 * s, 0.14 * s, 0.08 * s, YQ_GOLD, 2.4, 0, 5, 3);
}

function yqRock(pB, z, side, lat, s) {
  const p = roadPos(z, side * lat);
  pB.sphere(p[0], p[1] + 0.45 * s, z, 1.5 * s, 0.85 * s, 1.2 * s, YQ_ROCK, 0, 0, 6, 4);
  pB.sphere(p[0] + 0.9 * s, p[1] + 0.9 * s, z + 0.5 * s, 0.7 * s, 0.55 * s, 0.8 * s, YQ_ROCK_D, 0, 0, 5, 4);
  pB.sphere(p[0] - 0.7 * s, p[1] + 0.25 * s, z - 0.6 * s, 0.6 * s, 0.35 * s, 0.7 * s, YQ_ROCK, 0, 0, 5, 4);
}

function yqPeak(pB, z, side, lat, r, baseY, topY, col) {
  const x = centerX(z) - side * lat;
  pB.cylinder([x, baseY, z], [x, topY, z], r, r * 0.035, col, 0.04, 0, 8, false);
  const cf = 0.68;
  const yCap = baseY + (topY - baseY) * cf;
  pB.cylinder([x, yCap, z], [x, topY + 0.02, z], r * (1 - cf) * 1.15, r * 0.012, YQ_SNOW, 0.12, 0, 8, false);
}

function yqPagoda(pB, z, side, lat, s, tiers, roofCol, roofEmis) {
  const p = roadPos(z, side * lat);
  const x = p[0], zz = z;
  let y = p[1] - 1.0;
  const rc = roofCol || YQ_TILE;
  const re = roofEmis === undefined ? 0.04 : roofEmis;
  pB.box(x, y + 0.5 * s, zz, 5.2 * s, 1.0 * s, 5.2 * s, YQ_STONE_D, 0);
  pB.box(x, y + 1.02 * s, zz, 5.5 * s, 0.12 * s, 5.5 * s, YQ_STONE_L, 0);
  y += 1.06 * s;
  let w = 2.9 * s;
  for (let t = 0; t < tiers; t++) {
    const h = (1.9 - t * 0.09) * s;
    pB.box(x, y + h * 0.5, zz, w, h, w, YQ_CINNABAR_D, 0);
    // glowing lattice windows on the two faces the road sees
    pB.box(x, y + h * 0.55, zz - w * 0.5 - 0.03, w * 0.16, h * 0.42, 0.05, YQ_WARM, 2.3);
    pB.box(x + side * (w * 0.5 + 0.03), y + h * 0.55, zz, 0.05, h * 0.42, w * 0.16, YQ_WARM, 2.3);
    // eave: gold rim, wide roof slab, upper slab
    pB.box(x, y + h + 0.10 * s, zz, w * 1.5, 0.14 * s, w * 1.5, YQ_GOLD, 1.2);
    pB.box(x, y + h + 0.30 * s, zz, w * 1.58, 0.30 * s, w * 1.58, rc, re);
    pB.box(x, y + h + 0.64 * s, zz, w * 1.02, 0.36 * s, w * 1.02, rc, re);
    y += h + 0.96 * s;
    w *= 0.86;
  }
  // roof finial: stone cap, spire, jade orb
  pB.cylinder([x, y - 0.08 * s, zz], [x, y + 0.42 * s, zz], w * 0.62, w * 0.5, rc, re, 0, 4, false);
  pB.cylinder([x, y + 0.4 * s, zz], [x, y + 2.3 * s, zz], w * 0.6, 0.02, rc, re, 0, 4, false);
  pB.cylinder([x, y + 1.9 * s, zz], [x, y + 3.2 * s, zz], 0.07 * s, 0.02, YQ_GOLD, 2.4, 0, 5, false);
  pB.sphere(x, y + 2.55 * s, zz, 0.1 * s, 0.1 * s, 0.1 * s, YQ_JADE, 2.6, 0, 5, 3);
}

function yqFlagLine(pB, z, cx, gy) {
  pB.box(cx, gy + 12.2, z, 2 * 9.2, 0.07, 0.07, YQ_WOOD_D, 0);
  for (let i = 0; i < 11; i++) {
    const lat = -8 + i * 1.6;
    const col = i % 3 === 0 ? YQ_CINNABAR : i % 3 === 1 ? YQ_GOLD : YQ_JADE;
    const len = 0.55 + ((i * 37) % 5) * 0.14;
    pB.box(cx + lat, gy + 12.2 - 0.2 - len * 0.5, z, 0.46, len, 0.03, col, 1.2 + (i % 2) * 0.4, 0, 0, i * 0.6 + z * 0.03);
  }
}

function yqPier(pB, z, lat) {
  const cx = centerX(z), gy = yqElev(z);
  for (const sg of [-1, 1]) {
    const x = cx - sg * lat;
    pB.cylinder([x, gy - 30, z], [x, gy - 1.0, z], 1.6, 2.2, YQ_STONE_D, 0, 0, 8);
    pB.cylinder([x, gy - 1.2, z], [x, gy - 0.65, z], 2.5, 2.5, YQ_STONE_L, 0, 0, 8);
    pB.cylinder([x, gy - 3.0, z], [x, gy - 2.5, z], 2.35, 2.35, YQ_GOLD, 0.9, 0, 8);
  }
}

function yqGate(ctx, z, start) {
  const pB = ctx.propsB;
  const cx = centerX(z), gy = baseElev(z);
  const latP = 10.6;
  for (const side of [-1, 1]) {
    const x = cx - side * latP;
    pB.box(x, gy + 0.75, z, 1.9, 1.5, 1.9, YQ_STONE_D, 0);
    pB.box(x, gy + 0.15, z, 2.06, 0.16, 2.06, YQ_STONE_L, 0);
    pB.box(x, gy + 5.2, z, 0.85, 7.3, 0.85, YQ_CINNABAR, 0);
    pB.box(x, gy + 3.4, z, 1.0, 0.14, 1.0, YQ_GOLD, 1.5);
    pB.box(x, gy + 8.55, z, 1.1, 0.18, 1.1, YQ_GOLD, 1.6);
    pB.box(x + side * 0.44, gy + 5.15, z, 0.05, 6.0, 0.22, ctx.accA, 2.1);
    pB.box(x, gy + 8.98, z, 1.8, 0.30, 1.8, YQ_TILE, 0.03);
  }
  pB.box(cx, gy + 9.72, z, latP * 2 + 0.9, 0.42, 0.8, YQ_WOOD, 0);
  pB.box(cx, gy + 10.42, z, latP * 2 + 3.4, 0.36, 1.2, YQ_TILE, 0.04);
  pB.box(cx, gy + 10.12, z, latP * 2 + 1.8, 0.10, 0.38, YQ_GOLD, 1.6);
  for (const sg of [-1, 1]) {
    pB.box(cx + sg * (latP + 1.9), gy + 10.78, z, 2.0, 0.26, 1.2, YQ_TILE, 0.04, 0, 0, 0, sg * 0.32);
    const lx = cx - sg * 4.7;
    pB.box(lx, gy + 9.28, z, 0.04, 0.9, 0.04, YQ_WOOD_D, 0);
    pB.sphere(lx, gy + 8.55, z, 0.30, 0.40, 0.30, YQ_WARM, 2.8, 0, 6, 4);
    pB.box(lx, gy + 8.08, z, 0.14, 0.18, 0.14, YQ_GOLD, 2.0);
    ctx.addBladeSign(z - 0.62, sg, latP, gy + 3.7, 2.3, 4.4, 12, true, [1.0, 0.8, 0.5], 1.8);
  }
  ctx.addBoard(z - 0.52, 0, gy + 8.52, 4.4, 2.0, 0, false, start ? [1.0, 0.88, 0.58] : [0.72, 1.0, 0.86], 3, 1.9);
}

function yqFinishGate(ctx, z) {
  const pB = ctx.propsB;
  const cx = centerX(z), gy = baseElev(z);
  const latP = 11.8;
  for (const side of [-1, 1]) {
    const x = cx - side * latP;
    pB.box(x, gy + 0.9, z, 2.7, 1.8, 2.7, YQ_STONE_D, 0);
    pB.box(x, gy + 0.18, z, 2.9, 0.2, 2.9, YQ_STONE_L, 0);
    pB.box(x, gy + 7.2, z, 1.25, 10.8, 1.25, [0.55, 0.11, 0.06], 0);
    pB.box(x, gy + 2.4, z, 1.5, 0.24, 1.5, YQ_GOLD, 1.7);
    pB.box(x, gy + 9.1, z, 1.5, 0.24, 1.5, YQ_GOLD, 1.7);
    pB.box(x + side * 0.65, gy + 7.2, z, 0.06, 9.3, 0.32, ctx.accA, 2.4);
    pB.box(x, gy + 12.7, z, 2.4, 0.45, 2.4, YQ_TILE, 0.05);
    pB.sphere(x, gy + 13.5, z, 0.42, 0.55, 0.42, YQ_WARM, 2.8, 0, 6, 4);
    ctx.addBladeSign(z - 0.78, side, latP, gy + 3.6, 2.8, 6.4, 12, true, [1.0, 0.8, 0.45], 1.9);
  }
  pB.box(cx, gy + 12.0, z, latP * 2 + 1.4, 0.75, 1.6, YQ_WOOD, 0);
  pB.box(cx, gy + 12.95, z, latP * 2 + 4.8, 0.5, 2.3, YQ_TILE, 0.05);
  pB.box(cx, gy + 13.72, z, latP * 2 + 2.8, 0.44, 2.3, YQ_TILE, 0.05);
  pB.box(cx, gy + 14.25, z, latP * 2 + 1.0, 0.32, 1.7, YQ_GOLD, 1.1);
  for (const sg of [-1, 1]) {
    pB.box(cx + sg * (latP + 2.7), gy + 13.55, z, 2.4, 0.3, 2.3, YQ_TILE, 0.05, 0, 0, 0, sg * 0.36);
    const lx = cx - sg * 5.9;
    pB.box(lx, gy + 11.4, z, 0.05, 0.9, 0.05, YQ_WOOD_D, 0);
    pB.sphere(lx, gy + 10.6, z, 0.42, 0.55, 0.42, YQ_WARM, 2.9, 0, 6, 4);
  }
  ctx.addBoard(z - 0.85, 0, gy + 9.65, 7.4, 3.5, 0, false, [1.0, 0.89, 0.56], 3, 2.1);
  pB.box(cx, gy + 11.35, z - 0.2, latP * 2 - 4.2, 0.12, 0.12, YQ_JADE, 2.2);
  pB.cylinder([cx, gy + 10.9, z], [cx, gy + 15.0, z], 0.05, 0.05, YQ_GOLD, 1.5, 0, 5, false);
  pB.sphere(cx, gy + 15.4, z, 0.34, 0.5, 0.34, YQ_JADE, 2.6, 0, 6, 4);
}

function yqDressChunk(ctx) {
  const z0 = ctx.z0, z1 = ctx.z1, zMid = ctx.zMid, rng = ctx.rng;
  const pB = ctx.propsB;
  const di = districtAt(clamp(zMid, 0, TRACK_LEN - 1));
  const dc = DISTRICTS[di];
  const kind = dc.key;
  const accA = ctx.accA;
  const row = Math.round(zMid / 80);

  // ---- stone rail + glowing light line + posts ----
  for (const side of [-1, 1]) {
    ctx.addEdgeStrip(z0, z1, side, 8.42, 0.34, kind === 'plank' ? YQ_WOOD : YQ_STONE_D, 0, 0.55, 0.55);
    ctx.addEdgeStrip(z0, z1, side, 8.34, 0.86, accA, 1.8, 0.12, 0.09);
    for (let z = Math.ceil((z0 + 4) / 12) * 12; z < z1 - 2; z += 12) {
      const p = roadPos(z, side * 8.34);
      pB.box(p[0], p[1] + 0.60, z, 0.38, 1.24, 0.38, kind === 'plank' ? YQ_WOOD : YQ_STONE, 0);
      pB.box(p[0], p[1] + 1.28, z, 0.44, 0.09, 0.44, accA, 1.7);
    }
  }

  // ---- distant peaks ----
  const roadY = yqElev(zMid);
  for (const side of [-1, 1]) {
    yqPeak(pB, z0 + 10 + rng() * 60, side, randRange(rng, 44, 82), randRange(rng, 16, 27),
      roadY - 70, roadY + 26 + rng() * 55, pick(rng, YQ_PEAK_TONES));
  }
  if (rng() < 0.7) {
    const side = rng() < 0.5 ? -1 : 1;
    yqPeak(pB, z0 + rng() * 80, side, randRange(rng, 28, 50), randRange(rng, 9, 16),
      roadY - 55, roadY + 12 + rng() * 28, pick(rng, YQ_PEAK_TONES));
  }

  // ---- sea of clouds below the road ----
  const cloudN = kind === 'cloud' ? 8 : kind === 'gale' ? 5 : 3;
  for (let i = 0; i < cloudN; i++) {
    const zC = z0 + 2 + rng() * 76;
    const side = rng() < 0.5 ? -1 : 1;
    const lat = randRange(rng, 11, 38);
    const yC = yqElev(zC) - randRange(rng, 7, 16);
    const rx = randRange(rng, 7, 17), ry = randRange(rng, 2.0, 4.2), rz = randRange(rng, 6, 15);
    const x = centerX(zC) - side * lat;
    pB.sphere(x, yC, zC, rx, ry, rz, YQ_CLOUD, 0.10, 0, 6, 4);
    pB.sphere(x + randRange(rng, -4, 4), yC + ry * 0.4, zC + randRange(rng, -3, 3), rx * 0.55, ry * 0.8, rz * 0.6, YQ_MIST, 0.12, 0, 6, 4);
  }

  // ---- pines ----
  const pineN = kind === 'plank' ? 6 : kind === 'gate' ? 5 : kind === 'cloud' ? 2 : kind === 'gale' ? 1 : kind === 'temple' ? 2 : 1;
  for (let i = 0; i < pineN; i++) {
    yqPine(pB, z0 + 4 + rng() * 72, rng() < 0.5 ? -1 : 1, randRange(rng, 10.8, 16.5), randRange(rng, 0.8, 1.45));
  }

  // ---- boulders ----
  const rockN = kind === 'gale' ? 4 : (kind === 'gate' || kind === 'temple' || kind === 'stair') ? 2 : 1;
  for (let i = 0; i < rockN; i++) {
    yqRock(pB, z0 + rng() * 80, rng() < 0.5 ? -1 : 1, randRange(rng, 10.6, 15.5), randRange(rng, 0.7, 1.5));
  }

  // ---- stone lanterns (the wind ridge keeps them sparse) ----
  if (kind !== 'gale') {
    const step = kind === 'stair' ? 18 : kind === 'summit' ? 22 : 27;
    for (let z = Math.ceil((z0 + 4) / step) * step; z < z1 - 3; z += step) {
      const side = (Math.floor(z / step) % 2 === 0) ? 1 : -1;
      yqLantern(pB, z + rng() * 3 - 1.5, side, 9.1, randRange(rng, 0.9, 1.15) * (kind === 'stair' ? 1.12 : 1));
    }
  }

  if (kind === 'plank') {
    // hanging paper lantern strings across the plank walk
    for (let z = Math.ceil((z0 + 10) / 34) * 34; z < z1 - 4; z += 34) {
      const y = baseElev(z) + 8.0;
      pB.box(centerX(z), y, z, 2 * 10.7, 0.06, 0.06, YQ_WOOD_D, 0);
      for (let i = 0; i < 5; i++) {
        const lat = -6 + i * 3;
        pB.box(centerX(z) - lat, y - 0.15, z, 0.03, 0.42, 0.03, YQ_WOOD_D, 0);
        pB.sphere(centerX(z) - lat, y - 0.58, z, 0.27, 0.32, 0.27, i % 2 ? YQ_JADE : YQ_WARM, 2.4, 0, 6, 4);
      }
    }
    // timber piers below the deck
    for (let z = Math.ceil((z0 + 8) / 24) * 24; z < z1; z += 24) {
      for (const sg of [-1, 1]) {
        const p = roadPos(z, sg * 7.0);
        pB.box(p[0], p[1] - 4.0, z, 0.55, 8.2, 0.55, YQ_WOOD_D, 0);
        pB.box(p[0], p[1] - 0.9, z, 1.3, 0.25, 0.75, YQ_WOOD, 0);
      }
    }
  } else if (kind === 'cloud') {
    for (let z = Math.ceil((z0 + 6) / 30) * 30; z < z1; z += 30) yqPier(pB, z, 5.4);
  } else if (kind === 'temple') {
    const side = row % 2 ? 1 : -1;
    yqPagoda(pB, z0 + 26 + rng() * 28, side, randRange(rng, 13, 17.5), randRange(rng, 1.05, 1.5), 5 + (row % 3), YQ_TILE, 0.04);
    if (rng() < 0.55) yqPagoda(pB, z0 + 18 + rng() * 50, -side, randRange(rng, 15, 21), randRange(rng, 0.65, 0.95), 3 + (row % 2), YQ_TILE, 0.04);
  } else if (kind === 'gale') {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 2; i++) {
        const zz = z0 + 8 + rng() * 64;
        const p = roadPos(zz, side * randRange(rng, 12, 19));
        const h = randRange(rng, 7, 16);
        pB.cylinder([p[0], p[1] - 2, zz], [p[0], p[1] + h, zz], randRange(rng, 1.2, 2.3), 0.12, YQ_ROCK, 0.02, 0, 5, false);
        pB.cylinder([p[0], p[1] + h * 0.8, zz], [p[0], p[1] + h + 0.01, zz], 0.5, 0.02, YQ_SNOW, 0.10, 0, 5, false);
      }
    }
    for (let z = Math.ceil((z0 + 8) / 26) * 26; z < z1 - 5; z += 26) yqFlagLine(pB, z, centerX(z), yqElev(z));
  } else if (kind === 'stair') {
    const side = row % 2 ? 1 : -1;
    yqPagoda(pB, z0 + 30 + rng() * 26, side, randRange(rng, 13, 17), randRange(rng, 1.35, 1.85), 6 + (row % 2), [0.42, 0.30, 0.10], 0.14);
  } else if (kind === 'summit') {
    const side = row % 2 ? 1 : -1;
    yqPagoda(pB, z0 + 26 + rng() * 30, side, randRange(rng, 13.5, 18), randRange(rng, 1.1, 1.5), 5 + (row % 3), [0.42, 0.30, 0.10], 0.10);
    for (let z = Math.ceil((z0 + 8) / 32) * 32; z < z1 - 5; z += 32) yqFlagLine(pB, z, centerX(z), yqElev(z));
  }

  // ---- gates: sector arches + start gate + heavenly gates + finish ----
  for (let i = 0; i < SECTORS.length; i++) {
    const sz = SECTORS[i];
    if (sz >= z0 && sz < z1) yqGate(ctx, sz, false);
  }
  if (34 >= z0 && 34 < z1) yqGate(ctx, 34, true);
  if (kind === 'summit') {
    for (const gz of [8250, 8650, 9050, 9300]) if (gz >= z0 && gz < z1) yqGate(ctx, gz, false);
  }
  if (9595 >= z0 && 9595 < z1) yqFinishGate(ctx, 9595);
}

defineMap({
  id: 'yunque',
  name: '云阙天路',
  en: 'CLOUDSPINE',
  length: 9600,
  startZ: 18,
  roadHalf: 8.0,
  driveLimit: 6.9,
  laneX: [-4.8, -1.6, 1.6, 4.8],
  districts: YQ_DISTRICTS,
  sectors: YQ_SECTORS,
  grades: YQ_GRADES,
  roster: YQ_ROSTER,
  attackDefs: YQ_ATTACK_DEFS,
  stylePools: YQ_STYLE_POOLS,
  sky: YQ_SKY,
  music: YQ_MUSIC,
  theme: YQ_THEME,
  copy: YQ_COPY,
  atmosphere: YQ_ATMOSPHERE,
  fxProfile: YQ_FX_PROFILE,
  objects: {
    seed: 771955,
    trafficCount: 101,
    pickupGap: [245, 320],
    pickupThreeChance: 0.50,
    pickupWeights: { health: 0.17, nitro: 0.16, shield: 0.21, weapon: 0.19, ram: 0.10, emp: 0.13, lightning: 0.04 },
    hazardCount: 42,
    hazardSkip: [],
  },
  geometry: {
    centerX: yqCenterX,
    centerXd: yqCenterXd,
    centerXdd: yqCenterXdd,
    elev: yqElev,
    tunnel: 0
  },
  world: {
    noFinishGate: true,
    buildChunkBuildings: function () {},
    dressChunk: yqDressChunk
  }
});
