// ============================================================================
// 30-youchao.js — 幽潮 / DROWNED TIDE
// 10.4 km through a drowned harbor: black rain, half-sunk stone towers, dead
// ship ribs, tide gates, and a leviathan that turns under the fog.
// ============================================================================

// ---------------------------------------------------------------------------
// Palette helpers / shared materials
// ---------------------------------------------------------------------------
const YC_SEA_Y = -0.95;
const YC_WOOD = [0.105, 0.088, 0.062];
const YC_WOOD_D = [0.048, 0.042, 0.032];
const YC_STONE = [0.105, 0.125, 0.125];
const YC_STONE_D = [0.048, 0.064, 0.070];
const YC_METAL = [0.070, 0.095, 0.105];
const YC_BONE = [0.42, 0.46, 0.36];
const YC_GLASS = [0.045, 0.13, 0.14];

// ---------------------------------------------------------------------------
// Copy / theme
// ---------------------------------------------------------------------------
const YC_THEME = {
  vars: {
    '--bg': '#02080d',
    '--cyan': '#5cf7be',
    '--pink': '#4a9cff',
    '--gold': '#d6ef92',
    '--violet': '#405fd8',
    '--red': '#ff586c',
    '--green': '#8dffa4',
    '--orange': '#ffb45e',
  },
  css: `
html[data-map="youchao"] .logo-cn{filter:drop-shadow(0 0 30px rgba(92,247,190,.28));}
html[data-map="youchao"] .progress-track{background:linear-gradient(90deg,#0e4a52 0%,#36cbb4 11.35%,#1c6f68 11.35%,#62e3aa 27.79%,#24405f 27.79%,#6c98d4 39.33%,#1e6b73 39.33%,#d8c875 58.08%,#0c3432 58.08%,#5ee39a 76.83%,#21465b 76.83%,#77c6b4 84.52%,#133a50 84.52%,#9ee3b4 100%);}
html[data-map="youchao"] .progress-track::after{background:linear-gradient(180deg,rgba(255,255,255,.26),transparent 45%,rgba(0,0,0,.28));}
html[data-map="youchao"] .progress-player i{background:linear-gradient(180deg,#f2fff9 0%,var(--cyan) 58%,rgba(92,247,190,0) 100%);box-shadow:0 0 14px var(--cyan);}
html[data-map="youchao"] .progress-player::after{box-shadow:0 0 12px var(--cyan);}
html[data-map="youchao"] .pf-arrow{position:relative;color:transparent;}
html[data-map="youchao"] .pf-arrow::after{content:"无灯灯塔 // 10400 m";position:absolute;right:0;top:0;color:var(--gold);white-space:nowrap;letter-spacing:.12em;}
html[data-map="youchao"] .map-card.active{border-color:var(--cyan);background:linear-gradient(155deg,rgba(92,247,190,.16),rgba(74,156,255,.14));box-shadow:inset 0 0 16px rgba(92,247,190,.12);}
html[data-map="youchao"] .title-sub{text-shadow:0 0 18px rgba(92,180,255,.55),2px 3px 0 #071520;}
`,
};

const YC_COPY = {
  pageTitle: '幽潮 DROWNED TIDE — 亡者海域摩托决战',
  eyebrowMain: '幽潮 // DROWNED TIDE // 无灯海',
  eyebrowTag: '亡者海域 · 磷绿潮汐',
  recordLabel: '幽潮最佳纪录',
  kickerMain: '潮水吞没旧港，也吞没了名字',
  kickerEm: '但无光灯塔，还欠活人一场结局',
  subHtml: '<span>沉栈旧港</span><i>◆</i><span>无灯终航</span>',
  blurbHtml: '<b>幽潮</b>的黑雨下了一百年。半沉的钟楼、斜插的桅杆、海底翻身的东西，都在等一个不认命的活人。碾过 10.4 公里亡者海域，在无灯灯塔下把名字留在潮水退去之前。',
  feats: [
    { b: '10.4 KM', s: '亡者海域全程' },
    { b: '7 区 · 8 段', s: '沉栈旧港 → 无灯终航' },
    { b: '12 名潮中恶徒', s: '归墟之主在终点等你' },
    { b: '磷绿潮汐', s: '黑雨 · 半沉钟楼 · 无灯灯塔' },
  ],
  marquee: ['潮水不认活人', '钟楼敲了七下', '灯灭之后才看得见', '沉栈旧港 · 无灯终航', '把名字留在潮退之前'],
  startLabel: '驶入幽潮',
  countdownTopHtml: 'DROWNED TIDE // 亡者海域 <span>ROUND 01 · 沉栈旧港</span>',
  finishTopHtml: 'FINISH LINE // 无灯灯塔',
  resTitleHtml: 'DROWNED TIDE // 终局裁定',
  resTag: 'FINAL VERDICT · 潮水退去',
  resMetaHtml: '幽潮 · 10.4 KM · 无灯灯塔',
  ringText: 'DROWNED TIDE ✦ 幽潮评级 ✦ OFFICIAL VERDICT ✦ 亡者海域认证 ✦ ',
};

// ---------------------------------------------------------------------------
// Districts, sectors, grades
// ---------------------------------------------------------------------------
const YC_DISTRICTS = [
  {
    key: 'dock', name: '沉栈旧港', en: 'DROWNED HARBOR', start: 0, end: 1180, index: '01',
    tagline: '栈桥半沉 · 灯火未熄', brief: '旧港的栈桥还泡在海里，钟楼只剩半截。先学会在黑雨里把车扶稳。',
    a: [0.12, 0.46, 0.44], b: [0.18, 0.52, 0.66], fog: [0.030, 0.070, 0.086],
    hexA: '#2ed9bd', hexB: '#4f9ad9', accent: [0.20, 0.78, 0.68],
  },
  {
    key: 'quarter', name: '半沉钟楼区', en: 'HALF-SUNK QUARTER', start: 1180, end: 2890, index: '02',
    tagline: '钟声入水 · 街市沉底', brief: '整片街区沉进海里，只剩屋顶和钟面露出水面。溺月的人在这里拉你下去。',
    a: [0.14, 0.58, 0.50], b: [0.24, 0.64, 0.44], fog: [0.028, 0.074, 0.080],
    hexA: '#35d3b4', hexB: '#8bc46b', accent: [0.24, 0.82, 0.64],
  },
  {
    key: 'wreckbank', name: '沉船骨场', en: 'WRECKBANK', start: 2890, end: 4090, index: '03',
    tagline: '铁壳生苔 · 鲸骨指路', brief: '锈穿的船壳歪在潮水里，巨鲸的肋骨拱出海面。别停，潮峰会推着铁壳合拢。',
    a: [0.14, 0.40, 0.58], b: [0.24, 0.50, 0.66], fog: [0.026, 0.060, 0.090],
    hexA: '#41a6d6', hexB: '#6da7cf', accent: [0.20, 0.60, 0.76],
  },
  {
    key: 'jetty', name: '无灯栈桥', en: 'LAMPLESS JETTY', start: 4090, end: 6040, index: '04',
    tagline: '灯已熄灭 · 潮关难越', brief: '长栈桥的年灯早就灭了，只剩潮关上的磷火还亮。雾里伸出的触须比潮水更快。',
    a: [0.18, 0.44, 0.58], b: [0.78, 0.74, 0.36], fog: [0.030, 0.062, 0.088],
    hexA: '#4a9bdb', hexB: '#d6c06a', accent: [0.65, 0.76, 0.42],
  },
  {
    key: 'abyss', name: '归墟之喉', en: 'ABYSS THROAT', start: 6040, end: 7990, index: '05',
    tagline: '潮水倒流 · 巨物翻身', brief: '海面在这里陷成一个巨大的漩涡。触须、肋骨、还有一整座会呼吸的山，都醒了。',
    a: [0.06, 0.32, 0.30], b: [0.26, 0.70, 0.44], fog: [0.020, 0.056, 0.070],
    hexA: '#18b39a', hexB: '#6ee99a', accent: [0.22, 0.82, 0.62],
  },
  {
    key: 'locks', name: '潮汐水闸', en: 'TIDE LOCKS', start: 7990, end: 8790, index: '06',
    tagline: '闸门低吼 · 水墙合拢', brief: '几层楼高的水闸把海切成台阶。穿过闸门时，头顶的水墙会让你的耳朵嗡鸣。',
    a: [0.22, 0.48, 0.48], b: [0.20, 0.42, 0.58], fog: [0.028, 0.064, 0.080],
    hexA: '#40b6b5', hexB: '#4e90c0', accent: [0.30, 0.70, 0.76],
  },
  {
    key: 'lighthouse', name: '无灯灯塔', en: 'THE LAMPLESS LIGHT', start: 8790, end: 10400, index: '07',
    tagline: '灯灭之后 · 终航开启', brief: '最后一座灯塔早已熄灯。归墟之主就在灯下的雾里等你，把车开进那束不亮的光。',
    a: [0.14, 0.42, 0.54], b: [0.40, 0.72, 0.50], fog: [0.026, 0.064, 0.090],
    hexA: '#49a5d2', hexB: '#80d98c', accent: [0.50, 0.82, 0.64],
  },
];

const YC_SECTORS = [1040, 2230, 3470, 4690, 5940, 7220, 8480, 9640];

const YC_GRADES = [
  { g: 'D', min: 0, title: '溺亡者', sub: '潮水连你的名字都没记住。回去把油门拧到底，再来让灯塔看一眼。' },
  { g: 'C', min: 46, title: '漂流者', sub: '至少你从旧港的栈桥下活着漂出来了。下一局，别只顾着呛水。' },
  { g: 'B', min: 86, title: '破浪者', sub: '车轮切开黑雨，浪头在身后合拢。沉船骨场开始有人念你的名字。' },
  { g: 'A', min: 128, title: '弄潮者', sub: '潮关的磷火为你亮了一瞬，巨物在雾里给你让了路。' },
  { g: 'S', min: 170, title: '镇潮者', sub: '归墟之喉没有吞下你。从旧港到灯塔，每一盏熄灭的灯都重新晃了一下。' },
  { g: 'SS', min: 206, title: '无灯者', sub: '归墟之主沉回海底，潮水第一次退了半步。亡者海域都在传你的车号。' },
  { g: 'SSS', min: 240, title: '幽潮传说', sub: '传说不会被潮水带走，只会一次次从栈桥尽头驶回来。今晚，整片无灯海都是你的赛道。' },
];

// ---------------------------------------------------------------------------
// AI: stronger, meaner, all wet
// ---------------------------------------------------------------------------
const YC_ATTACK_DEFS = {
  jab: { kind: 'punch', windup: 0.32, dur: 0.64, range: 2.65, cooldown: 1.0, label: '潮拳', hits: [{ dmg: 6.5, kb: 2.3 }], color: [0.4, 0.95, 0.85] },
  haymaker: { kind: 'punch', windup: 0.60, dur: 1.02, range: 2.8, cooldown: 1.9, label: '沉锚重拳', hits: [{ dmg: 13.5, kb: 7.2 }], color: [0.45, 0.9, 0.8] },
  combo: { kind: 'punch', windup: 0.37, dur: 0.98, range: 2.68, cooldown: 1.85, label: '双潮连击', hits: [{ dmg: 6.4, kb: 2.2 }, { dmg: 7.5, kb: 3.9 }], hitGap: 0.26, color: [0.35, 0.9, 1.0] },
  shove: { kind: 'ram', windup: 0.29, dur: 0.66, range: 2.4, cooldown: 1.55, label: '推浪', hits: [{ dmg: 6.4, kb: 2.7 }], push: 9.5, color: [0.35, 0.95, 0.9] },
  kick: { kind: 'kick', windup: 0.48, dur: 0.93, range: 2.92, cooldown: 1.95, label: '扫潮腿', hits: [{ dmg: 11.5, kb: 7.7 }], color: [0.5, 1.0, 0.85] },
  kickCombo: { kind: 'kick', windup: 0.45, dur: 1.06, range: 2.96, cooldown: 2.05, label: '连环扫潮', hits: [{ dmg: 8.5, kb: 5.2 }, { dmg: 10.5, kb: 8.8 }], hitGap: 0.29, color: [0.55, 1.0, 0.85] },
  pipe: { kind: 'weapon', windup: 0.64, dur: 1.22, range: 3.68, cooldown: 2.65, label: '船桨横扫', hits: [{ dmg: 15.5, kb: 8.2 }], weaponArc: true, color: [0.8, 0.95, 0.66] },
  chain: { kind: 'weapon', windup: 0.56, dur: 1.12, range: 4.05, cooldown: 2.45, label: '缆链鞭笞', hits: [{ dmg: 17.5, kb: 8.2 }], weaponArc: true, color: [0.55, 0.95, 0.85] },
  slam: { kind: 'slam', windup: 0.80, dur: 1.42, range: 3.35, cooldown: 3.3, label: '沉钟压顶', hits: [{ dmg: 21.5, kb: 11.2 }], weaponArc: true, color: [0.7, 1.0, 0.75] },
  ramCharge: { kind: 'ram', windup: 0.41, dur: 0.88, range: 3.25, cooldown: 2.75, label: '无灯冲撞', hits: [{ dmg: 12.5, kb: 5.2 }], push: 12.5, lunge: true, color: [0.35, 0.9, 1.0] },
  bossSweep: { kind: 'boss', windup: 0.69, dur: 1.23, range: 4.55, cooldown: 2.95, label: '归墟·潮斩', hits: [{ dmg: 22.5, kb: 11.2 }], weaponArc: true, color: [0.5, 1.0, 0.85] },
  bossRush: { kind: 'boss', windup: 0.54, dur: 1.08, range: 4.35, cooldown: 2.55, label: '归墟·无灯突进', hits: [{ dmg: 18.5, kb: 9.2 }], lunge: true, weaponArc: true, color: [0.45, 0.95, 0.95] },
  bossFury: { kind: 'boss', windup: 0.9, dur: 1.58, range: 4.95, cooldown: 4.1, label: '归墟·万潮灭世', hits: [{ dmg: 28.5, kb: 13.2 }], weaponArc: true, hyper: true, color: [0.55, 1.0, 0.8] },
};

const YC_AI_ROSTER = [
  {
    name: '阿舢', title: '翻船水手', tier: 0, style: 'kick', weapon: null,
    speedMax: 45.2, healthMax: 62, aggr: 0.42, dmg: 0.82, block: 0.04, preferSide: -1, startZ: 23, startLat: -1.8,
    pal: { primary: [0.05, 0.13, 0.12], accent: [0.35, 0.95, 0.76], visor: [0.25, 1.0, 0.82], suit: [0.04, 0.07, 0.08], scarf2: [0.09, 0.3, 0.32] },
  },
  {
    name: '咸鱼', title: '卖咸鱼的', tier: 0, style: 'punch', weapon: null,
    speedMax: 46.2, healthMax: 66, aggr: 0.45, dmg: 0.86, block: 0.05, preferSide: 1, startZ: 25.5, startLat: 5.4,
    pal: { primary: [0.15, 0.1, 0.05], accent: [1.0, 0.62, 0.25], visor: [1.0, 0.75, 0.35], suit: [0.08, 0.07, 0.05], scarf2: [0.4, 0.25, 0.1] },
  },
  {
    name: '瘦篙', title: '撑篙人', tier: 0, style: 'combo', weapon: null,
    speedMax: 47.2, healthMax: 70, aggr: 0.48, dmg: 0.9, block: 0.06, preferSide: -1, startZ: 28, startLat: -5.4,
    pal: { primary: [0.04, 0.1, 0.13], accent: [0.35, 0.8, 1.0], visor: [0.3, 0.9, 1.0], suit: [0.04, 0.08, 0.09], scarf2: [0.08, 0.2, 0.3] },
  },
  {
    name: '老鸬', title: '鸬鹚号船长', tier: 1, style: 'brawler', weapon: null,
    speedMax: 48.4, healthMax: 80, aggr: 0.52, dmg: 0.94, block: 0.08, preferSide: 1, startZ: 33, startLat: 1.8,
    pal: { primary: [0.06, 0.09, 0.07], accent: [0.55, 0.95, 0.55], visor: [0.5, 1.0, 0.6], suit: [0.06, 0.08, 0.06], scarf2: [0.15, 0.25, 0.15] },
  },
  {
    name: '海蚊', title: '码头拳手', tier: 1, style: 'kickCombo', weapon: null,
    speedMax: 49.4, healthMax: 86, aggr: 0.56, dmg: 0.98, block: 0.1, preferSide: -1, startZ: 35.5, startLat: -5.4,
    pal: { primary: [0.09, 0.05, 0.08], accent: [0.95, 0.55, 0.85], visor: [1.0, 0.6, 0.9], suit: [0.07, 0.05, 0.07], scarf2: [0.25, 0.1, 0.25] },
  },
  {
    name: '铁锚', title: '拖锚力士', tier: 1, style: 'pipe', weapon: 'pipe',
    speedMax: 50.4, healthMax: 94, aggr: 0.6, dmg: 1.02, block: 0.12, preferSide: 1, startZ: 38, startLat: 5.4,
    pal: { primary: [0.07, 0.08, 0.09], accent: [0.75, 0.9, 0.65], visor: [0.85, 1.0, 0.6], suit: [0.06, 0.07, 0.08], scarf2: [0.22, 0.28, 0.18] },
  },
  {
    name: '溺月', title: '沉船潜手', tier: 2, style: 'lunge', weapon: null,
    speedMax: 51.5, healthMax: 108, aggr: 0.64, dmg: 1.06, block: 0.14, preferSide: -1, startZ: 41.5, startLat: -1.8,
    pal: { primary: [0.03, 0.07, 0.12], accent: [0.45, 0.8, 1.0], visor: [0.5, 0.85, 1.0], suit: [0.03, 0.06, 0.08], scarf2: [0.1, 0.18, 0.32] },
  },
  {
    name: '雾鲸', title: '雾港巨汉', tier: 2, style: 'slam', weapon: 'pipe',
    speedMax: 52.5, healthMax: 118, aggr: 0.68, dmg: 1.1, block: 0.16, preferSide: 1, startZ: 44.5, startLat: 1.8,
    pal: { primary: [0.06, 0.1, 0.11], accent: [0.6, 1.0, 0.9], visor: [0.65, 1.0, 0.92], suit: [0.05, 0.08, 0.09], scarf2: [0.15, 0.32, 0.3] },
  },
  {
    name: '黑潮', title: '潮汐猎手', tier: 2, style: 'chain', weapon: 'chain',
    speedMax: 53.5, healthMax: 128, aggr: 0.72, dmg: 1.14, block: 0.18, preferSide: -1, startZ: 47.5, startLat: -5.4,
    pal: { primary: [0.02, 0.04, 0.07], accent: [0.3, 0.95, 0.8], visor: [0.25, 1.0, 0.8], suit: [0.02, 0.04, 0.05], scarf2: [0.05, 0.2, 0.24] },
  },
  {
    name: '灯塔', title: '老灯塔守望者', tier: 3, style: 'ram', weapon: null,
    speedMax: 54.5, healthMax: 142, aggr: 0.76, dmg: 1.18, block: 0.2, preferSide: 1, startZ: 51, startLat: 5.4,
    pal: { primary: [0.11, 0.1, 0.06], accent: [1.0, 0.85, 0.4], visor: [1.0, 0.92, 0.5], suit: [0.08, 0.08, 0.06], scarf2: [0.3, 0.3, 0.15] },
  },
  {
    name: '海妖', title: '雾笛女妖', tier: 3, style: 'chain', weapon: 'chain',
    speedMax: 55.4, healthMax: 156, aggr: 0.82, dmg: 1.22, block: 0.24, preferSide: -1, startZ: 54, startLat: -1.8,
    pal: { primary: [0.08, 0.04, 0.11], accent: [0.75, 0.6, 1.0], visor: [0.8, 0.65, 1.0], suit: [0.06, 0.04, 0.08], scarf2: [0.2, 0.15, 0.3] },
  },
  {
    name: '无灯', title: '归墟之主', tier: 4, style: 'boss', weapon: 'blade',
    speedMax: 56.6, healthMax: 188, aggr: 0.94, dmg: 1.32, block: 0.34, preferSide: 1, startZ: 58, startLat: 1.8, boss: true,
    pal: { primary: [0.015, 0.045, 0.05], accent: [0.55, 1.0, 0.86], visor: [0.6, 1.0, 0.9], suit: [0.012, 0.03, 0.04], scarf2: [0.1, 0.4, 0.35], spikes: true, boss: true },
  },
];

// ---------------------------------------------------------------------------
// Sky / atmosphere / music / geometry
// ---------------------------------------------------------------------------
const YC_SKY = {
  zen: [0.004, 0.007, 0.016],
  horA: [0.035, 0.105, 0.102],
  horB: [0.022, 0.060, 0.118],
  glowA: [0.16, 0.42, 0.28],
  glowB: [0.07, 0.22, 0.46],
  cloudDark: [0.007, 0.014, 0.024],
  cloudLitA: [0.055, 0.14, 0.13],
  cloudLitB: [0.04, 0.085, 0.17],
  moon: [0.72, 0.90, 0.82],
  moonHalo: [0.24, 0.42, 0.38],
};

const YC_FX_PROFILE = {
  shape: 'broken',
  phases: { a: 0.11, i: 0.28, overshoot: 1.06 },
  pulseHz: 0.30,
  sky: { doublePulseMs: 70, afterglow: 0.38, flashGain: 0.9, starGain: 0.5, cloudGain: 1.05, moonGain: 1.0 },
  weather: { rainGain: 1.15, streakGain: 1.1, fogGain: 1.25 },
  road: { wetGain: 0.5, reflectGain: 0.35, ringGain: 0.55, fastRing: 1 },
  signs: { flickerDepth: 0.12, glitchRate: 0.016 },
  boards: { glitchGain: 0.85, holoGain: 1.05, warningGain: 1.0, ringGain: 1.05 },
  holo: { fresnelGain: 0.8, scanGain: 0.5, glitchRate: 0.022, pulseGain: 1.05 },
  city: { windowGain: 0.8, shopGain: 0.42, neonGain: 0.72, fastScale: 0.52 },
  landmarks: { glowBudget: 0.95, pulseHz: 0.32, fastLod: 0.5 },
  tierBudget: { ultra: 1.0, high: 0.85, fast: 0.55 },
};

const YC_ATMOSPHERE = {
  fogBase: 0.00255,
  fogTunnel: 0.0,
  rain: 1.55,
  tunnelDry: 0.0,
  rainColor: [0.30, 0.50, 0.58],
  skyMix: [0.38, 0.28, 0.50, 0.56, 0.08, 0.30, 0.22],
};

const YC_MUSIC = {
  bpm: { title: 100, race: 134, finish: 88, results: 116 },
  chords: [
    { root: 45, notes: [57, 60, 64] },
    { root: 41, notes: [53, 57, 60] },
    { root: 48, notes: [60, 64, 67] },
    { root: 43, notes: [55, 58, 62] },
  ],
  bass: [0, 0, 7, 0, 0, 3, 0, 7, 0, 0, 7, 0, 5, 0, 3, 0],
  arp: [0, 7, 12, 7, 3, 7, 12, 15, 0, 7, 12, 7, 5, 7, 9, 7],
  lead: [69, 72, 67, 74],
};

const YC_GEOMETRY = {
  tunnel: 0,
  bankMax: 0.065,
  centerX(z) {
    return 30 * Math.sin(z * 0.0029 + 0.4) + 11 * Math.sin(z * 0.0068 + 2.1) + 4 * Math.sin(z * 0.013 + 0.7);
  },
  centerXd(z) {
    return 30 * 0.0029 * Math.cos(z * 0.0029 + 0.4) + 11 * 0.0068 * Math.cos(z * 0.0068 + 2.1) + 4 * 0.013 * Math.cos(z * 0.013 + 0.7);
  },
  centerXdd(z) {
    return -30 * 0.0029 * 0.0029 * Math.sin(z * 0.0029 + 0.4) - 11 * 0.0068 * 0.0068 * Math.sin(z * 0.0068 + 2.1) - 4 * 0.013 * 0.013 * Math.sin(z * 0.013 + 0.7);
  },
  elev(z) {
    return 2.5 + 1.45 * Math.sin(z * 0.0025 + 0.8) + 0.45 * Math.sin(z * 0.006 + 2.0);
  },
  elevD(z) {
    return 1.45 * 0.0025 * Math.cos(z * 0.0025 + 0.8) + 0.45 * 0.006 * Math.cos(z * 0.006 + 2.0);
  },
};

// ---------------------------------------------------------------------------
// World props — shared shape vocabulary
// ---------------------------------------------------------------------------

// Every chunk starts with black water and ripples so the sea reads through rain.
function ycAddWater(sideB, holoB, z0, z1, zMid, rng) {
  const far = 175;
  const c0 = centerX(z0), c1 = centerX(z1);
  const wo = [0.011, 0.038, 0.052];
  sideB.quad([c0 - far, YC_SEA_Y, z0], [c1 - far, YC_SEA_Y, z1], [c1 - ROAD_HALF, YC_SEA_Y, z1], [c0 - ROAD_HALF, YC_SEA_Y, z0], wo, 0.55, 0.05);
  sideB.quad([c0 + ROAD_HALF, YC_SEA_Y, z0], [c1 + ROAD_HALF, YC_SEA_Y, z1], [c1 + far, YC_SEA_Y, z1], [c0 + far, YC_SEA_Y, z0], wo, 0.55, 0.05);
  for (let k = 0; k < 3; k++) {
    const z = z0 + (k + 0.15 + rng() * 0.7) * (CHUNK_LEN / 3);
    const side = rng() < 0.5 ? -1 : 1;
    const lat = 24 + rng() * 80;
    const tone = 0.35 + rng() * 0.55;
    holoB.box(centerX(z) - side * lat, YC_SEA_Y + 0.016, z, 4 + rng() * 9, 0.012, 0.14, [0.18 * tone, 0.62 * tone, 0.47 * tone], 0.85, 0);
  }
  for (let k = 0; k < 2; k++) {
    const z = z0 + (k + 0.2 + rng() * 0.6) * (CHUNK_LEN / 2);
    const side = rng() < 0.5 ? -1 : 1;
    const lat = 11 + rng() * 9;
    holoB.box(centerX(z) - side * lat, YC_SEA_Y + 0.02, z, 1.2 + rng() * 2.4, 0.016, 0.1, [0.22, 0.6, 0.48], 0.9, 0);
  }
}

function ycPierDeck(sideB, propsB, holoB, z0, z1, zMid, side, latC, width, deckOff, accent, lampCol, spacing) {
  const cx = centerX(zMid);
  const deckY = YC_SEA_Y + deckOff;
  sideB.box(cx - side * latC, deckY, zMid, width, 0.22, z1 - z0 + 0.2, YC_WOOD, 0.08, 0.25);
  propsB.box(cx - side * (latC - width * 0.45), deckY + 0.15, zMid, 0.1, 0.08, z1 - z0, accent, 1.6, 0);
  for (let z = z0 + 4; z < z1; z += 8) {
    for (const off of [-width * 0.36, width * 0.36]) {
      const px = centerX(z) - side * (latC + off);
      sideB.cylinder([px, YC_SEA_Y - 0.5, z], [px, deckY - 0.08, z], 0.24, 0.18, YC_WOOD_D, 0.05, 0.2, 7, true);
    }
  }
  if (spacing > 0) {
    for (let z = z0 + spacing * 0.5; z < z1; z += spacing) {
      const px = centerX(z) - side * (latC - width * 0.36);
      propsB.box(px, deckY + 1.45, z, 0.14, 2.9, 0.14, YC_METAL, 0, 0.4);
      propsB.box(px, deckY + 2.84, z, 0.55, 0.1, 0.55, YC_METAL, 0.05, 0.4);
      propsB.sphere(px, deckY + 2.45, z, 0.28, 0.36, 0.28, lampCol, 2.6, 0, 8, 5);
      holoB.sphere(px, deckY + 2.45, z, 0.46, 0.46, 0.46, lampCol, 0.55, 0, 8, 5);
    }
  }
}

function ycPierFrame(sideB, propsB, holoB, zMid, side, latIn, latOut, deckOff, nodeCol, braceCol) {
  const deckY = YC_SEA_Y + deckOff;
  for (let i = 0; i < 2; i++) {
    const z = zMid + (i ? 26 : -27);
    for (let k = 0; k < 2; k++) {
      const lat = latIn + (latOut - latIn) * (k ? 0.94 : 0.06);
      const px = centerX(z) - side * lat;
      const topY = deckY + (k ? 6.4 : 7.9);
      sideB.box(px, (deckY + topY) / 2, z, 0.22, topY - deckY, 0.22, YC_WOOD_D, 0.06, 0.25);
      sideB.box(px, deckY + 0.12, z, 0.45, 0.18, 0.45, YC_STONE, 0.08, 0.2);
    }
    const xi = centerX(z) - side * latIn, xo = centerX(z) - side * latOut;
    for (let k = 0; k < 2; k++) {
      sideB.limb([xi, deckY + 1.7 + k * 2.3, z], [xo, deckY + 2.5 + k * 2.3, z], 0.09, braceCol, 0.05, 0.2, 5, false);
    }
    const mx = (xi + xo) / 2;
    propsB.box(mx, deckY + 6.9, z, Math.abs(xo - xi) + 0.5, 0.15, 0.15, YC_WOOD, 0.05, 0.25);
    propsB.sphere(mx, deckY + 6.15, z, 0.22, 0.3, 0.22, nodeCol, 2.4, 0, 7, 5);
    holoB.sphere(mx, deckY + 6.15, z, 0.5, 0.5, 0.5, nodeCol, 0.5, 0, 7, 5);
  }
}

// A sagging string of spirits-lanterns between the road edge and the water.
function ycLanternString(propsB, holoB, zStart, color, count, latEdge, yTop) {
  const span = 32;
  const c0 = centerX(zStart + span * 0.5);
  propsB.box(c0, yTop, zStart + span * 0.5, 0.035, 0.035, span, YC_METAL, 0, 0.3);
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const z = zStart + t * span;
    const sag = Math.sin(t * Math.PI) * 1.15;
    const lat = latEdge * (0.28 + 0.72 * Math.sin(t * Math.PI));
    const x = centerX(z) - lat;
    const y = yTop - 0.06 - sag;
    propsB.box(x, y - 0.24, z, 0.018, 0.48, 0.018, YC_METAL, 0, 0.2);
    propsB.sphere(x, y - 0.58, z, 0.18, 0.25, 0.18, color, 2.3, 0, 7, 5);
    holoB.sphere(x, y - 0.58, z, 0.34, 0.34, 0.34, color, 0.5, 0, 7, 5);
  }
}

function ycDrownedWalkway(sideB, propsB, holoB, z0, z1, zMid, side, accA, accB) {
  const latC = 13.0, width = 4.0;
  const deckY = YC_SEA_Y + 1.35;
  const cx = centerX(zMid);
  sideB.box(cx - side * latC, deckY, zMid, width, 0.22, z1 - z0 + 0.1, YC_STONE, 0.08, 0.2);
  for (let z = z0 + 3; z < z1; z += 9) {
    const px = centerX(z) - side * (latC + width * 0.37);
    sideB.cylinder([px, YC_SEA_Y - 0.5, z], [px, deckY - 0.06, z], 0.2, 0.16, YC_STONE_D, 0.05, 0.2, 7, true);
  }
  for (let z = z0 + 2; z < z1; z += 4) {
    const px = centerX(z) - side * (latC - width * 0.46);
    propsB.box(px, deckY + 0.62, z, 0.06, 0.95, 0.06, YC_STONE_D, 0, 0.2);
  }
  propsB.box(cx - side * (latC - width * 0.46), deckY + 1.12, zMid, 0.06, 0.06, z1 - z0, accB, 1.3, 0);
  for (let z = z0 + 12; z < z1; z += 24) {
    const px = centerX(z) - side * (latC + width * 0.3);
    propsB.box(px, deckY + 2.0, z, 0.12, 3.6, 0.12, YC_METAL, 0, 0.3);
    propsB.sphere(px, deckY + 3.85, z, 0.25, 0.3, 0.25, accA, 2.0, 0, 8, 5);
  }
}

function ycCanalWall(sideB, propsB, holoB, z0, z1, zMid, side, accA, accB) {
  const latC = 12.4, width = 1.9;
  const topY = YC_SEA_Y + 4.45;
  const cx = centerX(zMid);
  sideB.box(cx - side * latC, YC_SEA_Y + 2.2, zMid, width, 4.4, z1 - z0 + 0.2, YC_STONE_D, 0.08, 0.25);
  sideB.box(cx - side * (latC - width * 0.5 + 0.18), topY + 0.13, zMid, 0.36, 0.26, z1 - z0, YC_STONE, 0.1, 0.2);
  propsB.box(cx - side * (latC - width * 0.5), topY + 0.31, zMid, 0.08, 0.09, z1 - z0, accA, 2.0, 0);
  for (let z = z0 + 8; z < z1; z += 16) {
    const px = centerX(z) - side * (latC - width * 0.5 - 0.05);
    sideB.box(px, YC_SEA_Y + 2.2, z, 0.4, 4.6, 0.9, [0.03, 0.05, 0.055], 0.08, 0.25);
    propsB.box(px, YC_SEA_Y + 3.72, z - 0.5, 0.12, 0.09, 0.25, accA, 1.8, 0);
  }
  for (let z = z0 + 16; z < z1; z += 20) {
    const px = centerX(z) - side * (latC - width * 0.5 - 0.02);
    holoB.box(px, YC_SEA_Y + 2.4, z, 0.03, 3.0, 0.06, [0.25, 0.75, 0.6], 0.7, 0);
  }
  // Glow pipe running along the outer wall face, echoing a sluice channel.
  holoB.cylinder([centerX(z0) - side * (latC + width * 0.48), YC_SEA_Y + 3.35, z0], [centerX(z1) - side * (latC + width * 0.48), YC_SEA_Y + 3.35, z1], 0.05, 0.05, [0.2, 0.65, 0.55], 0.85, 0, 5, false);
}

function ycBuoy(sideB, propsB, holoB, z, side, latAbs, col, scale) {
  const s = scale || 1;
  const x = centerX(z) - side * latAbs;
  const y0 = YC_SEA_Y;
  sideB.cylinder([x, y0 + 0.3 * s, z], [x, y0 + 0.64 * s, z], 0.46 * s, 0.34 * s, YC_METAL, 0.1, 0.3, 9, true);
  sideB.cylinder([x, y0 + 0.64 * s, z], [x, y0 + 1.05 * s, z], 0.22 * s, 0.13 * s, YC_STONE_D, 0.08, 0.25, 7, true);
  propsB.sphere(x, y0 + 1.22 * s, z, 0.2 * s, 0.27 * s, 0.2 * s, col, 2.5, 0, 8, 5);
  holoB.sphere(x, y0 + 1.22 * s, z, 0.46 * s, 0.46 * s, 0.46 * s, col, 0.45, 0, 8, 5);
  holoB.torus(x, y0 + 0.022, z, 0.86 * s, 0.06, 'y', col, 1.4, 0, 16, 4);
}

function ycSeaRock(sideB, propsB, holoB, z, side, latAbs, h, r, col, rng) {
  const x = centerX(z) - side * latAbs;
  const y0 = YC_SEA_Y;
  sideB.cylinder([x, y0 - 0.4, z], [x + (rng() - 0.5) * 1.6, y0 + h, z + (rng() - 0.5) * 1.6], r * 0.8, r * 0.2, [0.024, 0.038, 0.044], 0.1, 0.24, 7, true);
  sideB.cylinder([x + r * 0.7, y0 - 0.3, z + 1.3], [x + r * 1.1, y0 + h * 0.55, z + 1.4], r * 0.5, r * 0.12, [0.03, 0.042, 0.048], 0.08, 0.2, 6, true);
  sideB.cylinder([x - r * 0.9, y0 - 0.3, z - 1.2], [x - r * 1.2, y0 + h * 0.4, z - 1.3], r * 0.4, r * 0.1, [0.026, 0.04, 0.05], 0.08, 0.2, 6, true);
  propsB.sphere(x, y0 + 0.35, z, 0.16, 0.22, 0.16, col, 1.9, 0, 6, 4);
  holoB.torus(x, y0 + 0.02, z, r * 0.95, 0.045, 'y', col, 0.8, 0, 18, 4);
}

function ycShipwreck(sideB, propsB, holoB, z, side, latAbs, rng, scale, lanternCol) {
  const s = scale || 1;
  const x0 = centerX(z) - side * latAbs;
  const y0 = YC_SEA_Y;
  const W = 5.2 * s, H = 3.0 * s, L = 18 * s;
  const roll = side * 0.16 + (rng() - 0.5) * 0.08;
  const pitch = (rng() - 0.5) * 0.05;
  const hullCol = [0.038, 0.044, 0.038], deckCol = [0.055, 0.050, 0.038];
  sideB.box(x0, y0 + 0.42 * s, z, W, H, L, hullCol, 0.08, 0.3, pitch, 0, roll);
  sideB.box(x0, y0 + 0.42 * s + H * 0.5, z, W * 0.88, 0.22 * s, L * 0.92, deckCol, 0.1, 0.25, pitch, 0, roll);
  sideB.box(x0, y0 + 0.95 * s, z + L * 0.49, W * 0.6, H * 1.05, L * 0.18, hullCol, 0.08, 0.3, pitch, 0, roll);
  sideB.box(x0, y0 + 1.05 * s, z - L * 0.46, W * 0.86, H * 1.25, L * 0.16, hullCol, 0.08, 0.3, pitch, 0, roll);
  sideB.box(x0, y0 + 2.0 * s, z - L * 0.43, W * 0.55, 1.15 * s, L * 0.12, [0.032, 0.036, 0.034], 0.06, 0.25, pitch, 0, roll);
  // Exposed ribs climbing out of the hull.
  for (let i = 0; i < 5; i++) {
    const zi = z + (i - 2) * L * 0.13;
    for (const sg of [-1, 1]) {
      const bx = x0 + sg * W * 0.31;
      const mx = x0 + sg * W * 0.47, my = y0 + 2.9 * s;
      const tx = x0 + sg * W * 0.2, ty = y0 + 4.7 * s;
      sideB.limb([bx, y0 + 1.3 * s, zi], [mx, my, zi], 0.13 * s, YC_WOOD_D, 0.06, 0.2, 5, false);
      sideB.limb([mx, my, zi], [tx, ty, zi], 0.11 * s, YC_WOOD_D, 0.06, 0.2, 5, false);
    }
  }
  // Broken mast leaning towards the water.
  const mz = z + 1.5 * s, mz2 = z - 4 * s;
  const mbx = x0 + side * 0.5 * s, mx = x0 + side * 2.6 * s, my = y0 + 16.0 * s, mzz = mz - 1.2 * s;
  sideB.cylinder([mbx, y0 + 1.6 * s, mz], [mx, my, mzz], 0.34 * s, 0.1 * s, YC_WOOD_D, 0.06, 0.22, 8, true);
  sideB.cylinder([mx - 3.4 * s, my - 2.8 * s, mzz], [mx + 3.2 * s, my - 2.5 * s, mzz], 0.12 * s, 0.08 * s, YC_WOOD, 0.05, 0.2, 6, true);
  // Ragged sails hanging from the yard.
  sideB.box(mx - 1.35 * s, my - 4.9 * s, mzz, 1.55 * s, 3.5 * s, 0.05 * s, [0.048, 0.062, 0.055], 0.08, 0, 0.04, 0, roll * 0.35);
  sideB.box(mx + 1.0 * s, my - 5.35 * s, mzz, 1.7 * s, 4.3 * s, 0.05 * s, [0.044, 0.058, 0.052], 0.08, 0, 0.04, 0, roll * 0.35);
  sideB.limb([mx - 0.45 * s, my - 3.3 * s, mzz + 0.04], [mx + 0.25 * s, my - 6.6 * s, mzz + 0.04], 0.045 * s, YC_BONE, 0.05, 0.1, 4, false);
  // Broken stump.
  sideB.cylinder([x0 - side * 0.3 * s, y0 + 1.5 * s, mz2], [x0 - side * 1.6 * s, y0 + 8.4 * s, mz2 + 0.4 * s], 0.22 * s, 0.07 * s, YC_WOOD_D, 0.05, 0.2, 7, true);
  // Phosphor ghost lantern at the masthead.
  propsB.sphere(mx, my + 0.25 * s, mzz, 0.22 * s, 0.32 * s, 0.22 * s, lanternCol, 2.8, 0, 8, 5);
  holoB.sphere(mx, my + 0.25 * s, mzz, 0.56 * s, 0.56 * s, 0.56 * s, lanternCol, 0.55, 0, 8, 5);
  for (let i = 0; i < 4; i++) {
    const zz = z + (rng() - 0.5) * L;
    holoB.box(x0 + (rng() - 0.5) * W * 1.3, y0 + 0.06, zz, (0.8 + rng() * 1.6) * s, 0.025, 0.1, [0.22, 0.64, 0.4], 1.0, 0);
  }
  sideB.box(x0, y0 + 0.12 * s, z, W * 0.9, 0.12, L * 0.82, [0.03, 0.06, 0.042], 0.3, 0.1, pitch, 0, roll);
}

function ycDeadMast(sideB, holoB, z, side, latAbs, h, rng, accent) {
  const x = centerX(z) - side * latAbs;
  const y0 = YC_SEA_Y - 0.4;
  const tx = x + side * (0.8 + rng() * 1.4), ty = y0 + h, tz = z + (rng() - 0.5) * 1.2;
  sideB.cylinder([x, y0, z], [tx, ty, tz], 0.26 * (h / 14) + 0.06, 0.07, YC_WOOD_D, 0.05, 0.2, 7, true);
  sideB.cylinder([tx - 2.6, ty - 2.0, tz], [tx + 2.6, ty - 2.6, tz], 0.1, 0.07, YC_WOOD, 0.05, 0.2, 6, true);
  holoB.sphere(tx - 2.5, ty - 2.45, tz, 0.16, 0.22, 0.16, accent, 1.5, 0, 6, 4);
  sideB.box(tx + 1.1, ty - 3.0, tz, 0.045, 2.2, 0.06, YC_WOOD_D, 0, 0.2, 0, 0, 0.14);
}

function ycWhaleRibs(sideB, propsB, holoB, z, side, latAbs, scale, accent) {
  const s = scale || 1;
  const x = centerX(z) - side * latAbs;
  const y0 = YC_SEA_Y;
  sideB.cylinder([x, y0 + 0.08 * s, z - 9 * s], [x, y0 + 0.08 * s, z + 9 * s], 0.32 * s, 0.22 * s, YC_BONE, 0.08, 0.12, 8, true);
  for (let i = 0; i < 7; i++) {
    const zz = z + (i - 3) * 2.4 * s;
    const span = 4.3 * s * (1 - Math.abs(i - 2.4) * 0.07);
    for (const sg of [-1, 1]) {
      const p0 = [x, y0 + 0.05 * s, zz];
      const p1 = [x + sg * span * 0.55, y0 + span * 0.85, zz];
      const p2 = [x + sg * span * 0.95, y0 + span * 1.25, zz];
      sideB.limb(p0, p1, 0.16 * s, YC_BONE, 0.08, 0.12, 5, false);
      sideB.limb(p1, p2, 0.11 * s, YC_BONE, 0.08, 0.12, 5, false);
    }
    holoB.sphere(x, y0 + 0.35 * s, zz, 0.12 * s, 0.16 * s, 0.12 * s, accent, 1.2, 0, 6, 4);
  }
  // Skull base and jaw.
  sideB.sphere(x - side * 3.4 * s, y0 + 0.55 * s, z - 11.5 * s, 2.2 * s, 1.5 * s, 2.8 * s, YC_BONE, 0.08, 0.12, 10, 6);
  for (const sg of [-1, 1]) sideB.box(x - side * 3.4 * s + sg * 1.25 * s, y0 + 0.45 * s, z - 13.5 * s, 0.42 * s, 0.55 * s, 3.6 * s, YC_BONE, 0.08, 0.12);
  holoB.box(x - side * 3.4 * s, y0 + 0.06, z - 12.5 * s, 5.6 * s, 0.02, 0.1, accent, 0.8, 0);
}

function ycBellTower(sideB, propsB, holoB, z, side, latAbs, accA, accB) {
  const x = centerX(z) - side * latAbs;
  const y0 = YC_SEA_Y - 1.6;
  const H = 30;
  sideB.cylinder([x, y0, z], [x, y0 + 4.4, z], 7.2, 6.6, YC_STONE_D, 0.08, 0.25, 12, true);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + 0.6;
    sideB.box(x + Math.cos(a) * 5.8, y0 + 5.0, z + Math.sin(a) * 5.8, 1.5, 2.6, 1.5, YC_STONE, 0.1, 0.2, 0, a, 0.08);
  }
  let px = x, py = y0 + 4.4;
  for (let i = 1; i <= 4; i++) {
    const t = i / 4;
    const nx = x + side * (t * t * 1.2), ny = y0 + 4.4 + t * H;
    sideB.cylinder([px, py, z], [nx, ny, z], lerp(5.8, 5.2, (i - 1) / 4), lerp(5.8, 5.2, t), i % 2 ? [0.105, 0.125, 0.12] : [0.07, 0.09, 0.09], 0.1, 0.25, 14, true);
    px = nx; py = ny;
  }
  // Decorative broken crowns around the tower shoulders.
  for (const a of [-0.8, 0.25, 1.4]) {
    const wx = px + Math.cos(a) * 5.5, wz = z + Math.sin(a) * 5.5;
    sideB.box(wx, y0 + H + 3.4, wz, 1.0, 1.9, 1.0, YC_STONE_D, 0.08, 0.22);
    propsB.sphere(wx, y0 + H + 4.5, wz, 0.22, 0.3, 0.22, accA, 1.9, 0, 7, 5);
  }
  const cy = y0 + H * 0.68;
  const fx = px + side * 4.3;
  sideB.cylinder([fx - side * 0.14, cy, z], [fx + side * 0.14, cy, z], 3.1, 3.1, [0.012, 0.028, 0.03], 0.05, 0.25, 24, true);
  propsB.torus(fx + side * 0.2, cy, z, 3.2, 0.2, 'x', accA, 2.4, 0, 28, 5);
  holoB.torus(fx + side * 0.32, cy, z, 3.2, 0.08, 'x', accB, 1.5, 0, 28, 4);
  const hand = (ang, len, wid, col) => {
    const hx = fx + side * 0.24;
    const hy = cy + Math.cos(ang) * len * 0.5, hz = z + Math.sin(ang) * len * 0.5;
    propsB.box(hx, hy, hz, 0.08, len, wid, col, 2.4, 0, ang, 0, 0);
  };
  hand(0.35, 2.1, 0.14, accB);
  hand(-1.15, 1.4, 0.11, accA);
  propsB.sphere(fx + side * 0.3, cy, z, 0.32, 0.32, 0.32, accB, 2.6, 0, 8, 6);
  for (const yy of [y0 + 15, y0 + 24, y0 + 32]) {
    const lat = 5.5 - (yy - (y0 + 4.4)) * 0.005;
    propsB.box(x + side * lat, yy, z - 2.2, 0.18, 1.5, 0.9, accA, 1.5, 0);
    propsB.box(x + side * lat, yy, z + 2.2, 0.18, 1.5, 0.9, accA, 1.5, 0);
  }
}

function ycTentacle(sideB, holoB, z, side, latAbs, h, r0, phase, accent) {
  const x0 = centerX(z) - side * latAbs;
  const y0 = YC_SEA_Y - 0.6;
  const N = 14;
  let prev = null;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = y0 + t * (h + 0.6);
    const swing = Math.sin(t * 3.6 + phase) * (1.2 + t * h * 0.055) + side * Math.pow(t, 1.8) * h * 0.19;
    const x = x0 + swing;
    const zz = z + Math.cos(t * 3.1 + phase) * (0.6 + t * h * 0.03);
    const r = r0 * Math.pow(1 - t, 0.8) + 0.05;
    if (prev) {
      sideB.cylinder([prev.x, prev.y, prev.z], [x, y, zz], prev.r, r, [0.026, 0.060, 0.070], 0.16, 0.12, 7, false);
      if (i % 2 === 1 && i < N) {
        holoB.sphere(x + side * r * 0.55, y, zz - r * 0.45, r * 0.2 + 0.04, r * 0.2 + 0.04, r * 0.2 + 0.04, accent, 1.3, 0, 6, 4);
      }
    }
    prev = { x, y, z: zz, r };
  }
  holoB.sphere(prev.x, prev.y, prev.z, 0.16, 0.22, 0.16, accent, 1.6, 0, 6, 4);
  holoB.torus(x0, YC_SEA_Y + 0.016, z, r0 * 2.3, 0.045, 'y', accent, 0.9, 0, 24, 4);
}

function ycLeviathan(sideB, holoB, z, side, latAbs, accent) {
  const x = centerX(z) - side * latAbs;
  const y0 = YC_SEA_Y;
  // Back mound rising out of the fog.
  sideB.sphere(x, y0 + 1.6, z, 13, 7, 20, [0.022, 0.048, 0.060], 0.16, 0.2, 18, 10);
  for (let i = 0; i < 5; i++) {
    const zi = z + 12 - i * 5.6;
    const rh = 3.2 - i * 0.35;
    sideB.cylinder([x, y0 + 6.4 - i * 0.15, zi], [x - side * 0.4, y0 + 6.4 + rh, zi + 1.5], 0.75 * (1 - i * 0.08), 0.12, YC_STONE_D, 0.12, 0.2, 6, true);
    holoB.sphere(x - side * 0.4, y0 + 6.5 + rh, zi + 1.5, 0.16, 0.22, 0.16, accent, 1.6, 0, 6, 4);
  }
  // Head pushed towards the road, facing oncoming riders.
  const hx = x + side * 4.5, hy = y0 + 3.6, hz = z - 16;
  sideB.sphere(hx, hy, hz, 7.2, 5.2, 8.8, [0.025, 0.055, 0.066], 0.17, 0.2, 16, 9);
  sideB.sphere(hx, hy + 2.4, hz - 4.6, 5.4, 1.3, 2.8, [0.03, 0.06, 0.068], 0.15, 0.15, 12, 6);
  sideB.box(hx, y0 + 0.9, hz - 8.5, 8.4, 1.5, 8.2, [0.022, 0.045, 0.05], 0.12, 0.2, 0.16, 0, 0);
  for (const sx of [-1, 1]) {
    const ex = hx + sx * 3.4, ey = hy + 1.6, ez = hz - 8.4;
    sideB.sphere(ex, ey, ez, 1.0, 0.7, 0.5, [0.01, 0.02, 0.02], 0.2, 0.2, 8, 5);
    holoB.sphere(ex, ey, ez - 0.3, 0.5, 0.38, 0.26, [0.55, 1.0, 0.5], 3.0, 0, 8, 5);
  }
  for (let i = 0; i < 5; i++) {
    const tx = hx - 4 + i * 2;
    sideB.cylinder([tx, y0 + 1.7, hz - 11.5], [tx, y0 + 0.6, hz - 12.0], 0.25, 0.04, YC_BONE, 0.1, 0.2, 6, true);
  }
  holoB.torus(x, y0 + 0.02, z, 15.0, 0.06, 'y', [0.22, 0.6, 0.4], 0.9, 0, 40, 4);
}

function ycLighthouse(sideB, propsB, holoB, z, side, latAbs, H, accA, accB, lean, lit) {
  const bx = centerX(z) - side * latAbs;
  const y0 = YC_SEA_Y - 1.5;
  const levels = 8;
  // Massive waterline plinth and broken foam ribs.
  sideB.cylinder([bx - side * side * 0.0, y0, z], [bx, y0 + 5.2, z], 7.0, 6.2, YC_STONE_D, 0.08, 0.25, 14, true);
  sideB.torus(bx, y0 + 3.2, z, 6.3, 0.35, 'y', YC_STONE, 0.08, 0.2, 22, 5);
  let px = bx, py = y0 + 5.2, r0 = 5.2;
  for (let i = 1; i <= levels; i++) {
    const t = i / levels;
    const r1 = lerp(r0, 2.8, t * 0.5 + 0.08);
    const nx = bx + side * (t * t * H * lean), ny = y0 + 5.2 + t * H;
    sideB.cylinder([px, py, z], [nx, ny, z], lerp(r0, 2.8, (i - 1) / levels * 0.5 + 0.08), r1, i % 2 ? [0.085, 0.105, 0.105] : [0.055, 0.075, 0.08], 0.1, 0.25, 14, true);
    if (i % 2 === 1) {
      propsB.torus(nx, ny, z, r1 + 0.14, 0.15, 'y', accA, 1.15, 0, 20, 4);
      holoB.torus(nx, ny, z, r1 + 0.3, 0.045, 'y', accB, 0.8, 0, 20, 4);
    }
    px = nx; py = ny; r0 = r1;
  }
  const tx = px, topY = py;
  // Gallery with glass lantern room.
  sideB.cylinder([tx, topY, z], [tx, topY + 0.8, z], 3.6, 3.8, YC_STONE, 0.1, 0.2, 14, true);
  sideB.cylinder([tx, topY + 0.8, z], [tx, topY + 3.8, z], 2.6, 2.4, YC_GLASS, 0.35, 0.15, 12, true);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    propsB.box(tx + Math.cos(a) * 2.55, topY + 2.3, z + Math.sin(a) * 2.55, 0.13, 3.1, 0.13, YC_METAL, 0.05, 0.3);
  }
  propsB.torus(tx, topY + 2.3, z, 2.65, 0.1, 'y', accA, 1.6, 0, 18, 4);
  holoB.torus(tx, topY + 2.3, z, 2.9, 0.06, 'y', accB, 1.2, 0, 18, 4);
  sideB.cylinder([tx, topY + 3.8, z], [tx, topY + 5.7, z], 3.0, 0.25, [0.035, 0.055, 0.06], 0.08, 0.25, 12, true);
  sideB.cylinder([tx, topY + 5.7, z], [tx, topY + 8.4, z], 0.14, 0.05, YC_METAL, 0.05, 0.3, 5, true);
  // Lamp: alive final tower throws a ridiculous beam; the dead twin only glows.
  const lampY = topY + 2.3;
  if (lit) {
    propsB.sphere(tx, lampY, z, 1.05, 1.25, 1.05, accA, 3.0, 0, 10, 6);
    holoB.sphere(tx, lampY, z, 1.8, 1.8, 1.8, accA, 0.8, 0, 10, 6);
    holoB.box(tx - side * 45, lampY, z - 18, 80, 0.08, 0.09, [0.45, 0.85, 0.55], 1.4, 0, 0, 0, side * -0.14);
    holoB.box(tx - side * 45, lampY + 3.2, z - 18, 80, 0.08, 0.09, [0.45, 0.85, 0.55], 1.4, 0, 0, 0, side * -0.14);
    holoB.box(tx - side * 45, lampY - 3.2, z - 18, 80, 0.08, 0.09, [0.45, 0.85, 0.55], 1.4, 0, 0, 0, side * -0.14);
  } else {
    propsB.sphere(tx, lampY, z, 0.7, 0.9, 0.7, accB, 1.2, 0, 8, 5);
    holoB.sphere(tx, lampY, z, 1.0, 1.0, 1.0, accB, 0.25, 0, 8, 5);
    // The broken lens hangs open like a split shell.
    holoB.torus(tx, lampY, z, 2.7, 0.12, 'y', accA, 0.8, 0, 22, 4);
  }
  // Tall slit windows facing the road, some still lit.
  for (let k = 0; k < 5; k++) {
    const yy = y0 + 8.5 + k * (H * 0.15);
    const lat = latAbs - (y0 + 5.2 < yy ? px - bx : 0) * side; // not used for placement; windows ride the lean
  }
  for (let k = 0; k < 5; k++) {
    const t = 0.18 + k * 0.15;
    const wx = bx + side * (t * t * H * lean) + side * lerp(5.0, 2.92, t * 1.02);
    const wy = y0 + 7.0 + k * (H * 0.16);
    propsB.box(wx, wy, z - 2.4, 0.2, 1.6, 0.85, accA, k === 2 ? 1.8 : 0.9, 0);
    propsB.box(wx, wy, z + 2.4, 0.2, 1.6, 0.85, accA, 0.8, 0);
  }
  // Water disc and crash-foam ring.
  holoB.torus(bx, YC_SEA_Y + 0.025, z, 8.5, 0.08, 'y', [0.24, 0.62, 0.42], 1.0, 0, 34, 5);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + 0.4;
    holoB.box(bx + Math.cos(a) * 9.6, YC_SEA_Y + 0.04, z + Math.sin(a) * 9.6, 2.6, 0.03, 0.14, [0.2, 0.55, 0.38], 0.9, 0, 0, -a, 0);
  }
}

function ycBellSpire(sideB, propsB, holoB, z, side, latAbs, accA, accB) {
  const bx = centerX(z) - side * latAbs;
  const y0 = YC_SEA_Y - 1.5;
  const H = 38, levels = 6;
  sideB.cylinder([bx, y0, z], [bx, y0 + 5.0, z], 6.4, 5.6, YC_STONE_D, 0.08, 0.25, 14, true);
  let px = bx, py = y0 + 5.0;
  for (let i = 1; i <= levels; i++) {
    const t = i / levels;
    const r = lerp(4.6, 2.4, t);
    const nx = bx + side * (t * t * 3.0), ny = y0 + 5.0 + t * (H - 5);
    sideB.cylinder([px, py, z], [nx, ny, z], lerp(4.6, 2.4, (i - 1) / levels), r, i % 2 ? [0.072, 0.10, 0.10] : [0.05, 0.07, 0.075], i % 2 ? 0.15 : 0.08, 0.2, 14, true);
    if (i % 2 === 0) {
      propsB.torus(nx, ny, z, r + 0.14, 0.15, 'y', accB, 1.2, 0, 20, 4);
      holoB.torus(nx, ny, z, r + 0.28, 0.05, 'y', accA, 0.7, 0, 20, 4);
    }
    px = nx; py = ny;
  }
  const tx = px, towerTop = py, cy = py - 10.5;
  // Clock disc in the YZ plane facing the road.
  const fx = tx + side * (2.3);
  sideB.cylinder([fx - side * 0.14, cy, z], [fx + side * 0.14, cy, z], 2.3, 2.3, [0.012, 0.028, 0.03], 0.05, 0.25, 24, true);
  propsB.torus(fx + side * 0.19, cy, z, 2.4, 0.15, 'x', accA, 2.4, 0, 28, 5);
  holoB.torus(fx + side * 0.32, cy, z, 2.4, 0.07, 'x', accB, 1.5, 0, 28, 4);
  const hand = (ang, len, wid, col) => {
    propsB.box(fx + side * 0.26, cy + Math.cos(ang) * len * 0.5, z + Math.sin(ang) * len * 0.5, 0.08, len, wid, col, 2.4, 0, ang, 0, 0);
  };
  hand(0.32, 1.9, 0.13, accB);
  hand(-1.15, 1.25, 0.1, accA);
  propsB.sphere(fx + side * 0.3, cy, z, 0.28, 0.28, 0.28, accB, 2.5, 0, 8, 6);
  // Open belfry: four pillars, hanging bell, broken-looking cap.
  sideB.cylinder([tx, towerTop, z], [tx, towerTop + 0.5, z], 3.15, 3.2, YC_STONE, 0.1, 0.2, 14, true);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + 0.78;
    propsB.box(tx + Math.cos(a) * 2.3, towerTop + 1.8, z + Math.sin(a) * 2.3, 0.36, 2.7, 0.36, YC_STONE, 0.08, 0.2);
  }
  const bellY = towerTop + 1.8;
  propsB.sphere(tx, bellY, z, 1.35, 1.55, 1.35, [0.075, 0.115, 0.1], 0.35, 0.3, 12, 8);
  propsB.torus(tx, bellY + 0.9, z, 1.25, 0.16, 'y', accA, 1.6, 0, 16, 4);
  holoB.sphere(tx, bellY - 0.15, z, 1.05, 0.9, 1.05, accB, 0.35, 0, 10, 6);
  sideB.box(tx, towerTop + 2.7, z, 5.4, 0.4, 5.4, YC_STONE_D, 0.08, 0.25);
  sideB.cylinder([tx, towerTop + 2.9, z], [tx, towerTop + 6.4, z], 3.05, 0.15, [0.035, 0.055, 0.06], 0.08, 0.25, 14, true);
  propsB.sphere(tx, towerTop + 6.6, z, 0.16, 0.25, 0.16, accA, 2.0, 0, 6, 4);
  // Slit windows riding the taper.
  for (let k = 0; k < 4; k++) {
    const t = 0.25 + k * 0.16;
    const wx = bx + side * (t * t * 3.0) + side * lerp(4.6, 2.4, t) * 0.96;
    const wy = y0 + 5.0 + t * (H - 5) - 2.0;
    propsB.box(wx, wy, z - 1.2, 0.16, 1.2, 0.5, accA, 1.3, 0);
  }
}

// A tide gate: two dark pylons carrying a massive box beam and a curved sluice.
function ycGate(sideB, propsB, holoB, z, open, accA, accB) {
  const cx = centerX(z);
  const y0 = Math.min(baseElev(z), 1.2);
  for (const s of [-1, 1]) {
    const px = cx - s * 11.0;
    sideB.box(px, y0 + 11.5, z, 1.9, 23, 2.4, YC_STONE_D, 0.08, 0.25);
    sideB.box(px, y0 + 1.3, z, 2.9, 2.6, 3.0, YC_STONE, 0.1, 0.2);
    sideB.box(px, y0 + 22.5, z, 2.9, 1.8, 3.0, YC_STONE, 0.1, 0.2);
    propsB.box(px - s * 0.95, y0 + 11, z, 0.2, 17, 0.28, accA, 1.8, 0);
    propsB.sphere(px, y0 + 24.4, z, 0.7, 0.9, 0.7, accB, 2.4, 0, 8, 5);
    holoB.sphere(px, y0 + 24.4, z, 1.2, 1.2, 1.2, accB, 0.4, 0, 8, 5);
    // Canted braces climbing to the beam.
    sideB.limb([px, y0 + 16, z], [px - s * 3.2, y0 + 22.0, z], 0.3, YC_STONE, 0.08, 0.22, 6, false);
  }
  sideB.box(cx, y0 + 22.4, z, 24.5, 2.1, 2.5, YC_STONE, 0.1, 0.25);
  sideB.box(cx, y0 + 24.0, z, 26.6, 0.5, 3.0, YC_STONE_D, 0.1, 0.25);
  sideB.cylinder([cx, y0 + 23.3, z - 2.2], [cx, y0 + 23.3, z + 2.2], 4.9, 4.9, [0.02, 0.038, 0.045], 0.1, 0.2, 18, true);
  propsB.torus(cx, y0 + 23.3, z - 1.15, 4.9, 0.16, 'z', accA, 1.9, 0, 28, 4);
  holoB.torus(cx, y0 + 23.3, z - 1.32, 4.9, 0.07, 'z', accB, 1.1, 0, 28, 4);
  // Sluice curtain hanging between the pylons (glowing screen, not solid).
  const sluiceH = open ? 6.6 : 15.5;
  const top = y0 + 20.6;
  holoB.box(cx, top - sluiceH * 0.5, z, 18.2, sluiceH, 0.06, open ? [0.08, 0.3, 0.26] : [0.1, 0.42, 0.34], open ? 0.55 : 0.8, 0);
  for (let i = -2; i <= 2; i++) {
    holoB.box(cx + i * 3.5, top - sluiceH * 0.5, z - 0.1, 0.1, sluiceH, 0.08, accB, 0.9, 0);
  }
  // Bottom sill with warning beacons.
  sideB.box(cx, y0 - 0.1, z, 22.5, 0.8, 1.4, YC_STONE_D, 0.08, 0.2);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) propsB.sphere(cx + s * (3.5 + i * 2.6), y0 + 0.45, z - 0.85, 0.15, 0.2, 0.15, accB, 2.2, 0, 6, 4);
  }
  // Foam teeth at the foot of the open gate.
  if (open) {
    for (let i = 0; i < 6; i++) {
      holoB.box(cx + (i - 2.5) * 3.1, y0 + 0.06, z - 1.6, 1.8, 0.04, 0.14, [0.22, 0.62, 0.45], 0.9, 0, 0, 0, 0.12 * (i % 2 ? 1 : -1));
    }
  }
}

// Lane-scale arch marking a tide gate crossing (fully clear of the drive lanes).
function ycArchGate(sideB, propsB, holoB, z, accA, accB) {
  const cx = centerX(z);
  const baseY = baseElev(z);
  const postLat = 10.4, top = baseY + 9.0, half = 6.3;
  for (const s of [-1, 1]) {
    const px = cx - s * postLat;
    sideB.box(px, baseY + 3.7, z, 0.62, 7.0, 0.82, YC_STONE, 0.08, 0.25);
    sideB.box(px, baseY + 0.35, z, 1.0, 0.72, 1.1, YC_STONE_D, 0.08, 0.25);
    propsB.box(px - s * 0.34, baseY + 4.0, z, 0.08, 4.4, 0.2, accA, 1.9, 0);
    sideB.limb([px, baseY + 4.2, z - 0.3], [cx - s * (postLat - 2.4), top - 0.4, z], 0.16, YC_WOOD_D, 0.06, 0.22, 5, false);
  }
  sideB.box(cx, top, z, half * 2 + 2.4, 0.62, 0.95, YC_STONE_D, 0.08, 0.25);
  propsB.box(cx, top - 0.42, z, half * 2, 0.12, 0.2, accB, 2.0, 0);
  propsB.box(cx, top + 0.42, z, half * 2, 0.08, 0.2, accA, 1.5, 0);
  for (let i = -2; i <= 2; i++) {
    const zz = z + i * 1.45;
    sideB.box(cx, top - 0.24, zz, half * 1.95, 0.45, 0.12, YC_WOOD, 0.05, 0.22);
    holoB.box(cx, top - 1.05, zz, 1.3 + (i % 2 ? 0.6 : 0), 0.08, 0.08, accB, 0.9, 0);
    for (const j of [-1.1, 0.0, 1.1]) {
      propsB.box(cx + j * (2.7 + (i % 2 ? 0.6 : 0)), top - 0.55, zz, 0.018, 0.52, 0.018, YC_METAL, 0, 0.2);
      propsB.sphere(cx + j * (2.7 + (i % 2 ? 0.6 : 0)), top - 1.05, zz, 0.13, 0.18, 0.13, accB, 2.2, 0, 6, 4);
    }
  }
  for (const s of [-1, 1]) {
    propsB.sphere(cx - s * postLat, baseY + 7.1, z, 0.2, 0.27, 0.2, accA, 2.4, 0, 7, 5);
    holoB.sphere(cx - s * postLat, baseY + 7.1, z, 0.42, 0.42, 0.42, accA, 0.5, 0, 7, 5);
  }
}

// Finish arch built for the drowned coast: stones, tide-worn posts, one long
// glowing crest instead of the crimson dragon gate.
function ycFinishGate(sideB, propsB, signsB, boardsB, holoB, z, accA, accB) {
  const fz = z - 2, cx = centerX(z);
  for (const s of [-1, 1]) {
    const px = cx - s * 11.4;
    sideB.box(px, 11.9, fz, 2.1, 26.8, 2.5, YC_STONE_D, 0.08, 0.3);
    sideB.box(px, 3.2, fz, 3.0, 6.4, 2.9, YC_STONE, 0.1, 0.25);
    sideB.box(px, 25.3, fz, 3.0, 2.2, 3.1, YC_STONE, 0.12, 0.3);
    sideB.box(px, 6.7, fz, 2.6, 0.35, 2.7, YC_STONE, 0.1, 0.2);
    for (let y = 8; y < 22; y += 4.2) propsB.box(px - s * 0.35, y, fz - 1.35, 0.7, 3.0, 0.12, accA, 2.3, 0);
    propsB.sphere(px, 28.3, fz, 1.0, 1.3, 1.0, accA, 2.7, 0, 10, 6);
    holoB.sphere(px, 28.3, fz, 1.75, 1.75, 1.75, accA, 0.6, 0, 10, 6);
    for (let i = 0; i < 3; i++) {
      const zz = fz + (i - 1) * 0.8;
      sideB.box(px, 27.0 + i * 0.35, zz, 2.2, 0.5, 0.35, YC_STONE, 0.1, 0.3, 0, 0, s * (i - 1) * 0.14);
    }
  }
  sideB.box(cx, 24.9, fz, 25.0, 2.3, 2.2, YC_STONE_D, 0.08, 0.25);
  sideB.box(cx, 26.2, fz, 27.2, 0.42, 2.7, YC_STONE, 0.12, 0.25);
  boardsB.facing(cx, 25.0, fz - 1.16, 18.0, 1.8, signRectUV(4, false), [0.74, 1.0, 0.88], 1, 8.1, 1.9);
  for (const xo of [-7.2, 7.2]) {
    propsB.box(cx + xo, 22.9, fz - 1.09, 2.0, 0.75, 0.1, accB, 2.2, 0);
    propsB.box(cx + xo, 26.9, fz - 1.09, 2.4, 0.1, 0.1, accB, 2.0, 0);
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      sideB.box(cx + s * (8.8 + i * 0.9), 27.0 + i * 0.35, fz, 1.2, 0.6, 1.4, YC_STONE, 0.1, 0.3, 0, 0, s * (0.25 + i * 0.15));
    }
  }
  holoB.torus(cx, 19.5, fz, 13.2, 0.16, 'z', accB, 1.6, 0, 56, 5, Math.PI);
  holoB.torus(cx, 19.5, fz, 13.2, 0.09, 'z', accA, 1.2, 0, 56, 4);
  propsB.sphere(cx, 27.9, fz + 1.4, 0.9, 1.2, 0.9, accA, 2.5, 0, 10, 6);
}

// Placements for the abyss scene. Each is anchored to a chunk and checked with at().
const YC_TENTACLES = [
  { z: 6110, side: -1, lat: 22, h: 22, r: 1.9, phase: 0.4 },
  { z: 6260, side: 1, lat: 21, h: 18, r: 1.5, phase: 1.8 },
  { z: 6730, side: -1, lat: 23, h: 26, r: 2.2, phase: 2.5 },
  { z: 6890, side: 1, lat: 22, h: 21, r: 1.7, phase: 0.9 },
  { z: 7420, side: 1, lat: 20, h: 19, r: 1.5, phase: 1.2 },
  { z: 7680, side: -1, lat: 24, h: 27, r: 2.4, phase: 3.1 },
  { z: 7870, side: -1, lat: 21, h: 20, r: 1.6, phase: 2.0 },
];

const YC_GATES = [[4590, 1], [5220, 0], [5620, 1], [8430, 0]];

const YC_NEAR_CLEAR = [
  { z: 760, side: -1, r: 38 },
  { z: 2030, side: -1, r: 48 },
  { z: 5080, side: -1, r: 48 },
];

// ---------------------------------------------------------------------------
// Buildings — half-drowned shells by district
// ---------------------------------------------------------------------------
const YC_BUILDING_CFG = {
  dock: {
    nearP: 0.65, nearLat: [20, 26], nearH: [10, 25], nearW: [10, 16], nearD: [12, 20], nearGap: [2, 6],
    farP: 0.55, farLat: [44, 64], farH: [20, 46], farW: [18, 30], farD: [16, 28], farGap: [8, 20],
  },
  quarter: {
    nearP: 0.95, nearLat: [17, 22], nearH: [12, 36], nearW: [9, 15], nearD: [10, 17], nearGap: [1.4, 4],
    farP: 0.8, farLat: [40, 64], farH: [32, 68], farW: [16, 26], farD: [18, 30], farGap: [8, 18],
  },
  wreckbank: {
    nearP: 0, nearLat: [20, 26], nearH: [8, 18], nearW: [8, 13], nearD: [10, 16], nearGap: [3, 8],
    farP: 0.35, farLat: [40, 68], farH: [14, 30], farW: [12, 22], farD: [14, 24], farGap: [12, 26],
  },
  jetty: {
    nearP: 0.35, nearLat: [22, 30], nearH: [7, 16], nearW: [8, 14], nearD: [10, 18], nearGap: [6, 14],
    farP: 0.35, farLat: [48, 68], farH: [16, 34], farW: [14, 24], farD: [14, 24], farGap: [12, 26],
  },
  abyss: {
    nearP: 0, nearLat: [24, 34], nearH: [4, 10], nearW: [6, 10], nearD: [8, 14], nearGap: [10, 20],
    farP: 0.22, farLat: [52, 80], farH: [18, 44], farW: [10, 18], farD: [12, 22], farGap: [18, 40],
  },
  locks: {
    nearP: 0.65, nearLat: [17, 24], nearH: [8, 20], nearW: [9, 15], nearD: [11, 18], nearGap: [4, 10],
    farP: 0.5, farLat: [40, 64], farH: [22, 48], farW: [16, 26], farD: [16, 28], farGap: [10, 24],
  },
  lighthouse: {
    nearP: 0, nearLat: [18, 24], nearH: [6, 14], nearW: [8, 12], nearD: [8, 14], nearGap: [2, 6],
    farP: 0.5, farLat: [42, 70], farH: [20, 52], farW: [14, 24], farD: [14, 24], farGap: [10, 26],
  },
};

const YC_NEAR_STYLES = {
  dock: [['block', 'slab'], ['block', 'slab', 'yard']],
  quarter: [['tower', 'block'], ['tower', 'block', 'slab']],
  jetty: [['yard', 'slab'], ['block', 'slab']],
  locks: [['block', 'slab'], ['block', 'slab']],
};
const YC_FAR_STYLES = {
  dock: ['block', 'slab', 'tower'],
  quarter: ['tower', 'block', 'tower'],
  wreckbank: ['block', 'slab'],
  jetty: ['block', 'slab', 'tower'],
  abyss: ['slab', 'block', 'tower'],
  locks: ['block', 'slab', 'tower'],
  lighthouse: ['block', 'tower', 'slab'],
};

function ycBuildChunkBuildings(ctx) {
  const { z0, z1, rng, mkBuilding, fitZ, dc } = ctx;
  const kind = ctx.kind;
  const cfg = YC_BUILDING_CFG[kind] || YC_BUILDING_CFG.dock;
  const sideList = [-1, 1];
  for (const side of sideList) {
    if (rng() < cfg.nearP) {
      const styles = (YC_NEAR_STYLES[kind] || YC_NEAR_STYLES.dock)[Math.floor(rng() * 2)] || ['block'];
      let z = z0 + 1.5 + rng() * 4;
      while (z < z1 - 5) {
        let d = randRange(rng, cfg.nearD[0], cfg.nearD[1]);
        if (z + d > z1 - 1) d = z1 - 1 - z;
        if (d < 6) break;
        const zc = fitZ(z, d, z0, z1);
        const blocked = YC_NEAR_CLEAR.some(c => c.side === side && Math.abs(zc - c.z) < c.r);
        if (!blocked) {
          const w = randRange(rng, cfg.nearW[0], cfg.nearW[1]);
          const h = randRange(rng, cfg.nearH[0], cfg.nearH[1]);
          const latInner = randRange(rng, cfg.nearLat[0], cfg.nearLat[1]);
          mkBuilding(ctx.ch, z + d * 0.5, side, latInner, w, h, d, styles[Math.floor(rng() * styles.length)], 0.25 + rng() * 0.55, Math.floor(rng() * 100000), Math.floor(rng() * 3));
        }
        z += d + randRange(rng, cfg.nearGap[0], cfg.nearGap[1]);
      }
    }
    if (rng() < cfg.farP) {
      const styles = YC_FAR_STYLES[kind] || ['block', 'tower'];
      let z = z0 + 2 + rng() * 6;
      while (z < z1 - 8) {
        let d = randRange(rng, cfg.farD[0], cfg.farD[1]);
        if (z + d > z1 - 2) d = z1 - 2 - z;
        if (d < 8) break;
        const w = randRange(rng, cfg.farW[0], cfg.farW[1]);
        const h = randRange(rng, cfg.farH[0], cfg.farH[1]);
        const latInner = randRange(rng, cfg.farLat[0], cfg.farLat[1]);
        mkBuilding(ctx.ch, z + d * 0.5, side, latInner, w, h, d, styles[Math.floor(rng() * styles.length)], 0.15 + rng() * 0.4, Math.floor(rng() * 100000), Math.floor(rng() * 3));
        z += d + randRange(rng, cfg.farGap[0], cfg.farGap[1]);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Chunk dressing
// ---------------------------------------------------------------------------
function ycDressChunk(ctx) {
  const { ch, z0, z1, zMid, rng, dc, sideB, propsB, signsB, boardsB, holoB, accA, accB, addBarrier, addStreetLamp, addPillarUnderRoad } = ctx;
  // ch.kind is only assigned after dressing; the district key is the same kind.
  const kind = dc.key || 'dock';
  const at = z => z >= z0 && z < z1;

  ycAddWater(sideB, holoB, z0, z1, zMid, rng);
  addBarrier(-1, 8.5, 0.95, YC_METAL, accA, 1.7, 0.3);
  addBarrier(1, 8.5, 0.95, YC_METAL, accA, 1.7, 0.3);

  for (let i = 0; i < 2; i++) {
    const zz = z0 + 14 + i * 40 + ((ch.index * 7) % 9);
    addStreetLamp(zz, ((i + ch.index) % 2) ? 1 : -1, 9.6);
  }
  for (let zz = z0 + 16; zz < z1; zz += 32) addPillarUnderRoad(zz, -3.2, 3.2);

  if (kind === 'dock') {
    const deckSide = (ch.index % 2) ? 1 : -1;
    ycPierDeck(sideB, propsB, holoB, z0, z1, zMid, deckSide, 13.3, 5.2, 1.05, accA, accB, 14);
    ycPierFrame(sideB, propsB, holoB, zMid, deckSide, 10.9, 15.4, 1.05, accB, accA);
    if (ch.index % 3 === 0) ycLanternString(propsB, holoB, z0 + 60, accB, 4, 8.5, 11.2);
    if (at(760)) ycBellTower(sideB, propsB, holoB, 760, -1, 22, accA, accB);
    if (ch.index % 5 === 1) ycShipwreck(sideB, propsB, holoB, z0 + 42 + rng() * 9, -deckSide, 27 + rng() * 5, rng, 0.56 + rng() * 0.12, accB);
  } else if (kind === 'quarter') {
    for (const side of [-1, 1]) ycDrownedWalkway(sideB, propsB, holoB, z0, z1, zMid, side, accA, accB);
    if (ch.index % 2 === 0) ycLanternString(propsB, holoB, z0 + 24, accB, 5, 9.4, ROAD_HALF + 2.6);
    else ycLanternString(propsB, holoB, z0 + 56, accA, 5, 8.8, ROAD_HALF + 2.6);
    if (at(2030)) ycBellSpire(sideB, propsB, holoB, 2030, -1, 25, accA, accB);
    // drowned shopfronts: a few low lamps on the roof line
    if (ch.index % 3 === 0) {
      for (let i = 0; i < 3; i++) {
        const z = z0 + 18 + i * 22 + rng() * 8;
        propsB.sphere(centerX(z) - (rng() < 0.5 ? 1 : -1) * (19 + rng() * 6), baseElev(z) + 5 + rng() * 3, z, 0.28, 0.35, 0.28, i === 1 ? accA : accB, 2.2, 0, 7, 5);
        holoB.sphere(centerX(z) - (rng() < 0.5 ? 1 : -1) * (19 + rng() * 6), baseElev(z) + 5.5, z, 0.45, 0.45, 0.45, accB, 0.4, 0, 7, 5);
      }
    }
  } else if (kind === 'wreckbank') {
    for (let i = 0; i < 3; i++) {
      const zz = z0 + 12 + i * 25 + rng() * 5;
      ycBuoy(sideB, propsB, holoB, zz, (i % 2) ? 1 : -1, 12.5 + rng() * 2, accB, 1.0);
    }
    if (ch.index % 2 === 0) {
      const side = ((ch.index / 2) % 2 === 0) ? -1 : 1;
      const z = z0 + 40 + (rng() - 0.5) * 10;
      ycShipwreck(sideB, propsB, holoB, z, side, 21 + rng() * 6, rng, 0.82 + rng() * 0.3, accB);
    }
    for (let i = 0; i < 2; i++) {
      const z = z0 + 15 + rng() * 60;
      ycDeadMast(sideB, holoB, z, i ? 1 : -1, 34 + rng() * 24, 7 + rng() * 10, rng, accA);
    }
    if (at(3540)) ycShipwreck(sideB, propsB, holoB, 3540, 1, 26, rng, 1.65, accB);
    if (at(3730)) ycWhaleRibs(sideB, propsB, holoB, 3730, 1, 25, 1.45, accA);
  } else if (kind === 'jetty') {
    const deckSide = (ch.index % 2) ? 1 : -1;
    ycPierDeck(sideB, propsB, holoB, z0, z1, zMid, deckSide, 14.0, 6.0, 1.25, accA, accB, 17);
    if (ch.index % 2 === 0) ycLanternString(propsB, holoB, z0 + 26, accB, 5, 9.2, ROAD_HALF + 3.0);
    if (ch.index % 3 === 0) ycLanternString(propsB, holoB, z0 + 60, accA, 4, 8.6, ROAD_HALF + 2.4);
    for (let i = 0; i < 2; i++) {
      const zz = z0 + 15 + i * 34 + rng() * 8;
      ycBuoy(sideB, propsB, holoB, zz, deckSide * (i ? 1 : -1), 11.2 + rng() * 2.2, accA, 0.95);
    }
    if (ch.index % 3 === 1) ycDeadMast(sideB, holoB, z0 + 20 + rng() * 50, -deckSide, 32 + rng() * 16, 8 + rng() * 5, rng, accA);
    if (ch.index % 4 === 1) ycShipwreck(sideB, propsB, holoB, z0 + 32 + rng() * 22, -deckSide, 24 + rng() * 5, rng, 0.55 + rng() * 0.12, accB);
    for (const G of YC_GATES) if (at(G[0])) ycGate(sideB, propsB, holoB, G[0], G[1] === 1, accA, accB);
    if (at(4590) || at(5620)) ycArchGate(sideB, propsB, holoB, at(4590) ? 4590 : 5620, accA, accB);
    if (at(5080)) ycLighthouse(sideB, propsB, holoB, 5080, -1, 26, 38, accA, accB, 0.03, true);
  } else if (kind === 'abyss') {
    for (let i = 0; i < 2; i++) {
      const z = z0 + 12 + rng() * 60;
      const side = i ? 1 : -1;
      ycSeaRock(sideB, propsB, holoB, z, side, 32 + rng() * 32, 6 + rng() * 11, 4 + rng() * 5, accA, rng);
    }
    if (ch.index % 2 === 0) {
      const z = z0 + 24 + rng() * 50;
      const side = ((ch.index / 2) % 2 === 0) ? -1 : 1;
      ycTentacle(sideB, holoB, z, side, 27 + rng() * 10, 4 + rng() * 4, 0.55 + rng() * 0.3, rng() * 6.28, accB);
    }
    for (let i = 0; i < 6; i++) {
      const z = z0 + rng() * 80;
      const side = rng() < 0.5 ? -1 : 1;
      const lat = 12 + rng() * 44;
      const s = 0.06 + rng() * 0.08;
      holoB.sphere(centerX(z) - side * lat, YC_SEA_Y + 0.5 + rng() * 4.5, z, s, s, s, [0.42, 1.0, 0.7], 1.3, 0, 5, 4);
    }
    for (const T of YC_TENTACLES) if (at(T.z)) ycTentacle(sideB, holoB, T.z, T.side, T.lat, T.h, T.r, T.phase, accB);
    if (at(6450)) ycLeviathan(sideB, holoB, 6450, 1, 28, accB);
    if (at(7010)) ycWhaleRibs(sideB, propsB, holoB, 7010, -1, 26, 1.55, accB);
  } else if (kind === 'locks') {
    for (const side of [-1, 1]) ycCanalWall(sideB, propsB, holoB, z0, z1, zMid, side, accA, accB);
    if (ch.index % 2 === 0) ycLanternString(propsB, holoB, z0 + 40 + (ch.index % 3) * 5, accA, 5, 9.2, ROAD_HALF + 2.8);
    for (const G of YC_GATES) if (at(G[0])) ycGate(sideB, propsB, holoB, G[0], G[1] === 1, accA, accB);
  } else if (kind === 'lighthouse') {
    for (let i = 0; i < 3; i++) {
      const zz = z0 + 15 + i * 24 + rng() * 4;
      ycBuoy(sideB, propsB, holoB, zz, (i % 2) ? 1 : -1, 12.3 + rng() * 2.2, accA, 1.05);
    }
    for (let i = 0; i < 2; i++) {
      const z = z0 + 10 + rng() * 62;
      const side = i ? 1 : -1;
      ycSeaRock(sideB, propsB, holoB, z, side, 30 + rng() * 38, 7 + rng() * 14, 4 + rng() * 5, accB, rng);
    }
    if (ch.index % 3 === 1) ycDeadMast(sideB, holoB, z0 + 18 + rng() * 50, (ch.index % 2) ? 1 : -1, 38 + rng() * 22, 7 + rng() * 7, rng, accA);
    if (ch.index % 4 === 2) ycShipwreck(sideB, propsB, holoB, z0 + 30 + rng() * 20, -1, 22 + rng() * 4, rng, 0.6 + rng() * 0.15, accB);
    if (at(8940)) ycLighthouse(sideB, propsB, holoB, 8940, -1, 24, 26, accA, accB, 0.035, false);
    if (at(9320)) ycLighthouse(sideB, propsB, holoB, 9320, 1, 27, 56, accA, accB, 0.05, true);
    if (at(FINISH_Z)) ycFinishGate(sideB, propsB, signsB, boardsB, holoB, FINISH_Z, accA, accB);
  }
}

// ---------------------------------------------------------------------------
// Track objects
// ---------------------------------------------------------------------------
const YC_OBJECTS = {
  trafficCount: 187,
  trafficStart: 140,
  trafficEndMargin: 190,
  pickupStart: 240,
  pickupGap: [155, 200],
  pickupThreeChance: 0.65,
  pickupWeights: { health: 0.26, nitro: 0.14, shield: 0.21, weapon: 0.12, ram: 0.08, emp: 0.15, lightning: 0.04 },
  pickupEndMargin: 150,
  pickupNitroShare: 0.34,
  hazardCount: 44,
  hazardStart: 330,
  hazardEndMargin: 230,
  hazardSkip: [],
  hazardMinGap: 42,
};

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------
defineMap({
  id: 'youchao',
  name: '幽潮',
  en: 'DROWNED TIDE',
  length: 10400,
  districts: YC_DISTRICTS,
  sectors: YC_SECTORS,
  grades: YC_GRADES,
  roster: YC_AI_ROSTER,
  attackDefs: YC_ATTACK_DEFS,
  theme: YC_THEME,
  copy: YC_COPY,
  sky: YC_SKY,
  atmosphere: YC_ATMOSPHERE,
  fxProfile: YC_FX_PROFILE,
  music: YC_MUSIC,
  geometry: YC_GEOMETRY,
  objects: YC_OBJECTS,
  world: {
    noFinishGate: true,
    buildChunkBuildings: ycBuildChunkBuildings,
    dressChunk: ycDressChunk,
  },
});
