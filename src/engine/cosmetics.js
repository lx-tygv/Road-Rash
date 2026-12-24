// ==================== cosmetics.js ====================
// ============================================================================
// cosmetics.js — cosmetic registry (slots / rarity / sets / items),
// loadout sanitising, 3D attachment meshes (procedural MeshBuilder) and
// FX presets (nitro flame, combat sparks, overdrive aura, weapon slash).
//
// Loaded immediately after math.js + builder.js inside the shared IIFE:
//   TAU, clamp, lerp, mixc, mulc, MeshBuilder, disposeMesh are all available.
//
// Coordinate spaces (matching entities.js buildRiderUpper / buildArmMesh):
//   head / back meshes → rider "upper" local space (hip pivot):
//     torso (0, 0.30, 0.15) rx=0.42; backpack (0, 0.35, -0.015);
//     helmet centre (0, 0.775, 0.43) radii (0.205, 0.23, 0.24);
//     visor (0, 0.785, 0.585); crest (0, 0.985, 0.36).
//   weapon meshes → right arm local space (shoulder pivot, sx = 1):
//     elbow [0.04, -0.235, 0.165]; hand [0.09, -0.40, 0.40].
// ============================================================================

// ---------------------------------------------------------------------------
// 1. Slots (6 active Phase-1 + 3 reserved Phase-2)
// ---------------------------------------------------------------------------
const COSMETIC_SLOTS = [
  { id: 'head',     label: '人物头饰', en: 'HEADGEAR',   group: 'deco',   phase: 1, defaultId: 'head_none' },
  { id: 'back',     label: '人物背饰', en: 'BACKGEAR',   group: 'deco',   phase: 1, defaultId: 'back_none' },
  { id: 'weapon',   label: '外观武器', en: 'WEAPON',     group: 'weapon', phase: 1, defaultId: 'wpn_none' },
  { id: 'fxBoost',  label: '氮气尾焰', en: 'NITRO FX',   group: 'fx',     phase: 1, defaultId: 'boost_default' },
  { id: 'fxCombat', label: '战斗特效', en: 'COMBAT FX',  group: 'fx',     phase: 1, defaultId: 'combat_default' },
  { id: 'fxAura',   label: '暴走光环', en: 'OVERDRIVE',  group: 'fx',     phase: 1, defaultId: 'aura_default' },
  { id: 'paint',    label: '车体涂装', en: 'LIVERY',     group: 'future', phase: 2, defaultId: null },
  { id: 'scarf',    label: '动态光带', en: 'SCARF FX',   group: 'future', phase: 2, defaultId: null },
  { id: 'title',    label: '称号名牌', en: 'TITLE TAG',  group: 'future', phase: 2, defaultId: null },
];

// ---------------------------------------------------------------------------
// 2. Rarity definitions
// ---------------------------------------------------------------------------
const COSMETIC_RARITY = {
  default:   { id: 'default',   label: '标准', en: 'BASE',      color: '#7c8ca8' },
  common:    { id: 'common',    label: '精良', en: 'RARE',      color: '#24f0ff' },
  epic:      { id: 'epic',      label: '史诗', en: 'EPIC',      color: '#a855f7' },
  legendary: { id: 'legendary', label: '传说', en: 'LEGENDARY', color: '#ffc23d' },
  mythic:    { id: 'mythic',    label: '神话 · 地狱限定', en: 'MYTHIC // HELL', color: '#ff2a3c' },
};

// ---------------------------------------------------------------------------
// 3. Cosmetic sets
// ---------------------------------------------------------------------------
const COSMETIC_SETS = {
  hell_mythic: {
    id: 'hell_mythic',
    name: '炼狱主宰',
    en: 'INFERNO SOVEREIGN',
    rarity: 'mythic',
    items: {
      head: 'head_inferno_crown',
      back: 'back_inferno_wings',
      weapon: 'wpn_hell_greatsword',
      fxBoost: 'boost_hellfire',
      fxCombat: 'combat_hell_shatter',
      fxAura: 'aura_hell_domain',
    },
  },
};

// ---------------------------------------------------------------------------
// FX preset builders (exported through each item's `fx` field + getCosmeticFx)
// All presets are plain data: colours exist both as CSS hex (`colors`) and
// 0..1 float RGB triplets (`rgb`); weapon slash presets additionally expose
// `slashColor` / `coreColor` / `trailColor` float triplets.
// ---------------------------------------------------------------------------
function _cosRgbFromHex(h) {
  if (typeof h !== 'string') return [1, 1, 1];
  let s = h.replace(/^#/, '');
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  const n = parseInt(s, 16);
  if (!isFinite(n)) return [1, 1, 1];
  return [
    clamp(((n >> 16) & 255) / 255, 0, 1),
    clamp(((n >> 8) & 255) / 255, 0, 1),
    clamp((n & 255) / 255, 0, 1),
  ];
}

function _makeBoostFx(id, cfg) {
  const base = {
    slot: 'fxBoost', id,
    style: 'cyanFlame', rainbow: false,
    colors: { a: '#24f0ff', b: '#e8fbff', ember: '#9df8ff' },
    rate: 86, speed: 9, spread: 2.2,
    life: [0.16, 0.32], size: [0.15, 0.26], length: [0.25, 0.40],
    drag: 2.6, grow: [0.8, 1.2], endScale: 1.6,
    emberRate: 0.3, emberSpeed: 11, emberSize: [0.05, 0.08], emberLife: [0.35, 0.65], emberGravity: 3,
    alpha: 0.85, emis: 0.9, shape: 'fluid', particleShape: 5, flicker: 0, flickerSpeed: 12,
    hueSpeed: 0, hueSpan: 0.16, hueOffset: 0,
    arc: false, trailGlow: 0,
    phases: { a: 0.08, i: 0.2, overshoot: 1.25 },
    layers: [
        { role: 1, kind: 10, count: 1, rate: 12, spread: 0.3, life: [0.3,0.44], size: [0.2,0.3], sizeY: [0.2,0.3], speed: [13.0,18.0], ramp: [[0.15,0.9,1.0],[0.08,0.55,0.75],[0.02,0.25,0.3]], alpha: 0.16, erosion: 0.36, disturb: 0.42, fresnel: 0, distort: 0, mode: 0, flow: 1.0, gravity: 0.2, drag: 0.18, growX: 0.5, growY: 0.5, endScale: 1.0, minTier: 1 },
        { role: 1, kind: 0, count: 1, rate: 6, spread: 0.3, life: [0.3,0.42], size: [0.12,0.18], sizeY: [0.12,0.18], speed: [14.0,19.0], ramp: [[0.15,0.9,1.0],[0.08,0.55,0.75],[0.02,0.25,0.3]], alpha: 0.20, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.2, gravity: 0, drag: 0.14, growX: 0.52, growY: 0.52, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 16, spread: 0.03, life: [0.11,0.17], size: [0.075,0.105], sizeY: [0.46,0.66], speed: [6.4,7.8], ramp: [[1.8,2.0,2.0],[0.15,0.9,1.0],[0.02,0.25,0.3]], alpha: 0.42, erosion: 0, disturb: 0.05, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0, growY: 0, endScale: 1.1, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 12, spread: 0.02, life: [0.07,0.11], size: [0.022,0.034], sizeY: [0.24,0.38], speed: [7.4,8.6], ramp: [[1.8,2.0,2.0],[0.15,0.9,1.0],[0.02,0.25,0.3]], alpha: 0.68, erosion: 0, disturb: 0.03, fresnel: 0, distort: 0, mode: 0, flow: 1.9, gravity: 0, drag: 0.08, growX: 0, growY: 0, endScale: 1.04, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 14, spread: 0.015, life: [0.05,0.08], size: [0.085,0.125], sizeY: [0.085,0.125], speed: [1.2,2.2], ramp: [[1.8,2.0,2.0],[0.15,0.9,1.0],[0.02,0.25,0.3]], alpha: 0.45, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 0, drag: 0.2, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 1, kind: 15, count: 1, rate: 12, spread: 0.05, life: [0.14,0.21], size: [0.09,0.13], sizeY: [0.5,0.72], speed: [5.8,7.0], ramp: [[1.8,2.0,2.0],[0.15,0.9,1.0],[0.02,0.25,0.3]], alpha: 0.24, erosion: 0, disturb: 0.07, fresnel: 0, distort: 0, mode: 0, flow: 1.15, gravity: 0, drag: 0.14, growX: 0, growY: 0, endScale: 1.2, minTier: 0 },
        { role: 1, kind: 1, count: 1, rate: 4.5, spread: 0.2, life: [0.18,0.28], size: [0.018,0.03], sizeY: [0.24,0.38], speed: [6.2,8.0], ramp: [[0.42,0.6,0.6],[0.25,0.4,0.45],[0.06,0.08,0.1]], alpha: 0.5, erosion: 0.2, disturb: 0.06, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 1, drag: 0.35, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 1, count: 1, rate: 6, spread: 0.3, life: [0.28,0.44], size: [0.024,0.04], sizeY: [0.16,0.28], speed: [5.2,7.6], ramp: [[0.42,0.6,0.6],[0.25,0.4,0.45],[0.06,0.08,0.1]], alpha: 0.78, erosion: 0.2, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 2.2, drag: 0.5, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 10, count: 1, rate: 0.5, spread: 0.12, life: [0.32,0.5], size: [0.2,0.42], sizeY: [0.2,0.42], speed: [0.5,1.3], ramp: [[0.42,0.6,0.6],[0.25,0.4,0.45],[0.06,0.08,0.1]], alpha: 0.08, erosion: 0.45, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.2, drag: 1.3, growX: 0, growY: 0, endScale: 1.35, minTier: 1 },
        { role: 0, kind: 0, count: 1, rate: 60, spread: 0.14, life: [0.22,0.32], size: [0.17,0.25], sizeY: [0.17,0.25], speed: [16.0,22.0], ramp: [[1.8,2.0,2.0],[0.15,0.9,1.0],[0.02,0.25,0.3]], alpha: 0.46, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0.55, growY: 0.55, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 10, count: 1, rate: 28, spread: 0.18, life: [0.22,0.32], size: [0.15,0.23], sizeY: [0.15,0.23], speed: [14.0,19.0], ramp: [[1.8,2.0,2.0],[0.15,0.9,1.0],[0.02,0.25,0.3]], alpha: 0.27, erosion: 0.22, disturb: 0.38, fresnel: 0, distort: 0, mode: 0, flow: 1.8, gravity: 0, drag: 0.1, growX: 0.62, growY: 0.62, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 12, spread: 0.02, life: [0.04,0.07], size: [0.1,0.15], sizeY: [0.1,0.15], speed: [1.5,2.6], ramp: [[1.8,2.0,2.0],[0.15,0.9,1.0],[0.02,0.25,0.3]], alpha: 0.5, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: 0, drag: 0.3, growX: 0.8, growY: 0.8, endScale: 0.9, minTier: 0 },
    ],
    feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
  };
  const merged = Object.assign({}, base, cfg);
  merged.colors = Object.assign({}, base.colors, (cfg && cfg.colors) || {});
  merged.rgb = {
    a: _cosRgbFromHex(merged.colors.a),
    b: _cosRgbFromHex(merged.colors.b),
    ember: _cosRgbFromHex(merged.colors.ember),
  };
  return merged;
}

function _makeCombatFx(id, cfg) {
  const base = {
    slot: 'fxCombat', id,
    style: 'spark', shape: 'sharp',
    colors: { a: '#ff8a2a', b: '#ffe8b8', c: '#24f0ff' },
    sparkCount: 15, sparkCountKick: 24, sparkSpeed: 12.5, sparkSpeedKick: 16,
    sparkLen: 1.0, sparkWidth: 0.06,
    glowSize: 1.3, glowSizeKick: 1.8, glowAlpha: 0.82, glowLife: 0.14,
    ringSize: 0.65, ringGrow: 13, ringGrowKick: 19, ringLife: 0.26, ringAlpha: 0.8,
    ringCount: 1, ring2Size: 0.45, ring2Grow: 10,
    burstCount: 7, burstSpeed: 10, burstLife: 0.45, burstUp: 2.5,
    smokeCount: 0, smokeSize: 0.9, smokeSpeed: 3,
    gravity: 16, drag: 1.5,
    screenKick: 1.0, flash: 1.0, chroma: 1.0,
    arcs: 0, shards: 0, petals: 0, swirl: false,
    phases: { a: 0.09375, i: 0.3125, overshoot: 1.22 },
    layers: [
      { role: 0, kind: 3, count: 1, life: [0.06, 0.10], size: [0.65, 1.15], sizeY: [0.65, 1.15], speed: [0, 1.5], ramp: [[1.9, 1.9, 1.9], [1.0, 0.78, 0.5], [0.35, 0.12, 0.08]], alpha: 1, erosion: 0, disturb: 0, fresnel: 0, distort: 0.35, mode: 0, flow: 0.3, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
      { role: 0, kind: 2, count: 1, life: [0.06, 0.10], size: [0.45, 0.65], sizeY: [0.45, 0.65], speed: [0, 0], ramp: [[1.9, 1.9, 1.9], [1.0, 0.78, 0.5], [0.35, 0.12, 0.08]], alpha: 0.95, erosion: 0, disturb: 0, fresnel: 0, distort: 0.25, mode: 0, flow: 0, gravity: 0, drag: 0, growX: 13, growY: 13, endScale: 1.0, minTier: 0 },
      { role: 1, kind: 1, count: 10, life: [0.14, 0.32], size: [0.045, 0.06], sizeY: [0.8, 1.4], speed: [9, 15], ramp: [[1.3, 0.75, 0.3], [1.0, 0.45, 0.18], [0.2, 0.08, 0.06]], alpha: 1, erosion: 0.35, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 8, drag: 1.2, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
      { role: 2, kind: 4, count: 3, life: [0.35, 0.65], size: [0.09, 0.14], sizeY: [0.09, 0.14], speed: [2.5, 5.5], ramp: [[0.42, 0.28, 0.55], [0.24, 0.16, 0.32], [0.06, 0.05, 0.08]], alpha: 0.75, erosion: 0.55, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 10, drag: 1.1, growX: 0, growY: 0, endScale: 0.95, minTier: 0 },
      { role: 2, kind: 10, count: 2, life: [0.35, 0.65], size: [0.35, 0.9], sizeY: [0.35, 0.9], speed: [0.6, 1.6], ramp: [[0.35, 0.28, 0.32], [0.18, 0.15, 0.18], [0.06, 0.05, 0.08]], alpha: 0.22, erosion: 0.55, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.1, minTier: 1 },
    ],
    feedback: { hitstop: 0.05, slowMo: 0, shake: 0.38, camKick: 0.22, flash: 0.16, chroma: 0.28, light: [5.5, 1.8, 0.10], lightColor: [1.0, 0.78, 0.50] },
  };
  const merged = Object.assign({}, base, cfg);
  merged.colors = Object.assign({}, base.colors, (cfg && cfg.colors) || {});
  merged.rgb = {
    a: _cosRgbFromHex(merged.colors.a),
    b: _cosRgbFromHex(merged.colors.b),
    c: _cosRgbFromHex(merged.colors.c),
  };
  return merged;
}

function _makeAuraFx(id, cfg) {
  const base = {
    slot: 'fxAura', id,
    style: 'ember', shape: 'round', particleShape: 5,
    colors: { a: '#ff731a', b: '#ffe0a0', c: '#ff9a3c' },
    emberRate: 17, emberSize: [0.09, 0.16], emberSizeB: [0.22, 0.34],
    emberSpeed: [2.2, 4.8], emberLife: [0.32, 0.57], emberSpread: 1.5,
    rise: 2.5,
    ringSize: 2.7, ringGrow: 40, ringLife: 0.6, ringAlpha: 0.85,
    ringPulses: 1, pulseRate: 2.6,
    burstCount: 22, burstSpeed: 15, burstLife: 0.8,
    glowSize: 1.4, glowAlpha: 0.6, glowLife: 0.5,
    secondary: false, smokeCount: 0, pillars: 0, orbitCount: 0,
    screenTint: null, screenKick: 1.0, flash: 1.0, wave: 0,
    phases: { a: 0.145, i: 0.348, overshoot: 1.25 },
    layers: [
      { role: 0, kind: 2, count: 1, rate: 0.833333, activationCount: 3, life: [0.52, 0.58], size: [1.5, 1.5], sizeY: [1.5, 1.5], speed: [0, 0], ramp: [[1.35, 1.3, 1.25], [1.0, 0.45, 0.1], [0.35, 0.08, 0.05]], alpha: 0.95, erosion: 0.35, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: 0, drag: 0, growX: 28, growY: 28, endScale: 1.0, minTier: 0 },
      { role: 1, kind: 3, count: 4, rate: 10, activationCount: 4, life: [0.26, 0.44], size: [0.12, 0.2], sizeY: [0.12, 0.2], speed: [2.2, 3.0], ramp: [[1.15, 1.08, 0.95], [1.0, 0.42, 0.1], [0.2, 0.08, 0.05]], alpha: 0.9, erosion: 0.25, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.6, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 1.0, minTier: 1 },
      { role: 1, kind: 5, count: 1, rate: 14, activationCount: 8, life: [0.30, 0.50], size: [0.12, 0.18], sizeY: [0.25, 0.36], speed: [1.5, 3.0], ramp: [[1.15, 1.08, 0.95], [1.0, 0.42, 0.1], [0.2, 0.08, 0.05]], alpha: 0.85, erosion: 0.2, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: -1.0, drag: 1.0, growX: 0, growY: 0, endScale: 1.15, minTier: 1 },
      { role: 1, kind: 1, count: 1, rate: 12, activationCount: 6, life: [0.34, 0.52], size: [0.05, 0.08], sizeY: [1.2, 2.0], speed: [1.5, 3.0], ramp: [[1.15, 1.08, 0.95], [1.0, 0.42, 0.1], [0.2, 0.08, 0.05]], alpha: 0.75, erosion: 0.25, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: -2.0, drag: 1.1, growX: 0, growY: 0, endScale: 1.15, minTier: 1 },
      { role: 2, kind: 5, count: 1, rate: 14, activationCount: 6, life: [0.30, 0.50], size: [0.07, 0.12], sizeY: [0.14, 0.22], speed: [1.0, 2.4], ramp: [[0.45, 0.3, 0.15], [0.26, 0.16, 0.08], [0.1, 0.05, 0.03]], alpha: 0.7, erosion: 0.3, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: -1.4, drag: 1.2, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
      { role: 2, kind: 10, count: 2, rate: 1.666667, activationCount: 2, life: [0.30, 0.50], size: [0.25, 0.55], sizeY: [0.25, 0.55], speed: [0.5, 1.2], ramp: [[0.25, 0.2, 0.2], [0.12, 0.1, 0.1], [0.04, 0.03, 0.04]], alpha: 0.12, erosion: 0.45, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.3, minTier: 1 },
    ],
    feedback: { hitstop: 0, slowMo: 0.35, shake: 0.42, camKick: 0.12, flash: 0.16, chroma: 0.55, light: [9, 2.2, 0.22], lightColor: [1.0, 0.45, 0.10] },
  };
  const merged = Object.assign({}, base, cfg);
  merged.colors = Object.assign({}, base.colors, (cfg && cfg.colors) || {});
  merged.rgb = {
    a: _cosRgbFromHex(merged.colors.a),
    b: _cosRgbFromHex(merged.colors.b),
    c: _cosRgbFromHex(merged.colors.c),
  };
  return merged;
}

function _makeSlashFx(id, cfg) {
  const base = {
    slot: 'weapon', id,
    style: 'fist', kind: 'punch', shape: 'sharp', particleShape: 7,
    colors: { a: '#24f0ff', b: '#ffffff', c: '#9df8ff' },
    arcWidth: 1.0, arcLength: 1.0, arcs: 1, arcCurve: 0.0,
    trailLife: 0.28, trailAlpha: 0.8, trailGrow: 16,
    glowSize: 1.2, glowAlpha: 0.75, glowLife: 0.14,
    sparkCount: 12, sparkSpeed: 12, sparkLen: 1.0,
    emberCount: 0, emberRate: 0, shards: 0, smoke: 0,
    shockwave: false, ringSize: 0.7, ringGrow: 14,
    flash: 1.0, screenKick: 1.0, weight: 1.0,
    phases: { a: 0.09, i: 0.31, overshoot: 1.22 },
    layers: [
      { role: 0, kind: 7, count: 2, life: [0.06, 0.12], size: [0.45, 0.85], sizeY: [0.12, 0.25], speed: [6, 12], ramp: [[1.7, 1.7, 1.7], [0.85, 0.9, 1.0], [0.12, 0.12, 0.18]], alpha: 0.95, erosion: 0, disturb: 0.05, fresnel: 0, distort: 0, mode: 0, flow: 0.2, gravity: 0, drag: 2.0, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
      { role: 1, kind: 7, count: 10, life: [0.14, 0.32], size: [0.08, 0.16], sizeY: [0.6, 1.2], speed: [8, 14], ramp: [[1.1, 1.1, 1.2], [0.6, 0.85, 1.0], [0.1, 0.12, 0.18]], alpha: 0.9, erosion: 0.3, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.3, gravity: 0, drag: 1.6, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
      { role: 2, kind: 1, count: 4, life: [0.25, 0.45], size: [0.05, 0.08], sizeY: [0.3, 0.5], speed: [3, 7], ramp: [[0.36, 0.4, 0.5], [0.22, 0.3, 0.42], [0.06, 0.08, 0.1]], alpha: 0.6, erosion: 0.2, disturb: 0.05, fresnel: 0, distort: 0, mode: 0, flow: 0.2, gravity: 4, drag: 1.4, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
    ],
    feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
  };
  const merged = Object.assign({}, base, cfg);
  merged.colors = Object.assign({}, base.colors, (cfg && cfg.colors) || {});
  merged.rgb = {
    a: _cosRgbFromHex(merged.colors.a),
    b: _cosRgbFromHex(merged.colors.b),
    c: _cosRgbFromHex(merged.colors.c),
  };
  merged.slashColor = merged.rgb.a;
  merged.coreColor = merged.rgb.b;
  merged.trailColor = merged.rgb.c;
  return merged;
}

// ---------------------------------------------------------------------------
// 4. Cosmetic registry — 6 defaults + 31 unlockables + 1 free = 38 items
// ---------------------------------------------------------------------------
const COSMETICS = {
  // ---- defaults (achId: null, rarity: 'default') --------------------------
  'head_none': {
    id: 'head_none', slot: 'head', name: '默认头盔', en: 'STANDARD HELMET', rarity: 'default',
    desc: '原厂标准头盔，低调沉稳的起点。',
    swatch: ['#7c8ca8', '#c4cfdf'], achId: null,
  },
  'back_none': {
    id: 'back_none', slot: 'back', name: '无背饰', en: 'NO BACKGEAR', rarity: 'default',
    desc: '轻装上阵，背后只留风声。',
    swatch: ['#7c8ca8', '#c4cfdf'], achId: null,
  },
  'wpn_none': {
    id: 'wpn_none', slot: 'weapon', name: '徒手铁拳', en: 'BARE FISTS', rarity: 'default',
    desc: '不借助任何武器，以双拳与车技正面硬撼。',
    swatch: ['#8a99b4', '#24f0ff'], achId: null,
    fx: _makeSlashFx('wpn_none', {
      style: 'fist', kind: 'punch', shape: 'sharp',
      colors: { a: '#24f0ff', b: '#ffffff', c: '#9df8ff' },
      arcWidth: 1.0, arcLength: 1.0, trailLife: 0.24, glowSize: 1.15, glowAlpha: 0.72,
      sparkCount: 12, sparkSpeed: 12, weight: 1.0,
      phases: { a: 0.09, i: 0.30, overshoot: 1.20 },
      layers: [
        { role: 0, kind: 7, count: 2, life: [0.09, 0.16], size: [0.5, 0.85], sizeY: [1.1, 1.6], speed: [7, 12], ramp: [[1.9, 1.95, 2.0], [0.25, 0.85, 1.0], [0.1, 0.28, 0.42]], alpha: 0.95, erosion: 0.1, disturb: 0.08, fresnel: 0.2, distort: 0.1, mode: 0, flow: 0.25, gravity: 0, drag: 1.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 7, count: 12, life: [0.15, 0.3], size: [0.07, 0.12], sizeY: [0.65, 1.2], speed: [9, 15], ramp: [[1.25, 1.3, 1.35], [0.25, 0.85, 1.0], [0.08, 0.2, 0.3]], alpha: 0.9, erosion: 0.28, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.3, gravity: 2, drag: 1.6, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 1, count: 4, life: [0.24, 0.42], size: [0.045, 0.07], sizeY: [0.35, 0.6], speed: [3, 7], ramp: [[0.42, 0.46, 0.52], [0.24, 0.32, 0.42], [0.06, 0.08, 0.12]], alpha: 0.6, erosion: 0.2, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.15, gravity: 4, drag: 1.4, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 10, count: 1, life: [0.28, 0.46], size: [0.24, 0.5], speed: [0.5, 1.4], ramp: [[0.34, 0.38, 0.44], [0.18, 0.2, 0.24], [0.05, 0.06, 0.08]], alpha: 0.14, erosion: 0.45, disturb: 0.18, fresnel: 0, distort: 0, mode: 1, flow: 0.1, gravity: -0.1, drag: 1.5, growX: 0, growY: 0, endScale: 1.2, minTier: 1 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },
  'boost_default': {
    id: 'boost_default', slot: 'fxBoost', name: '赛博青焰', en: 'CYBER CYAN FLAME', rarity: 'default',
    desc: '氮气喷射时拖曳出的赛博青色尾焰。',
    swatch: ['#24f0ff', '#e8fbff'], achId: null,
    fx: _makeBoostFx('boost_default', {
      style: 'cyanFlame',
      colors: { a: '#24f0ff', b: '#e8fbff', ember: '#9df8ff' },
    }),
  },
  'combat_default': {
    id: 'combat_default', slot: 'fxCombat', name: '经典火花', en: 'CLASSIC SPARK', rarity: 'default',
    desc: '命中与碰撞时迸发的经典炽热火花。',
    swatch: ['#ff8a2a', '#ffe8b8'], achId: null,
    fx: _makeCombatFx('combat_default', {
      style: 'spark', shape: 'sharp',
      colors: { a: '#ff8a2a', b: '#ffe8b8', c: '#24f0ff' },
    }),
  },
  'aura_default': {
    id: 'aura_default', slot: 'fxAura', name: '炽橙余烬', en: 'BLAZING EMBERS', rarity: 'default',
    desc: '暴走状态下环绕车身的炽橙余烬。',
    swatch: ['#ff731a', '#ffe0a0'], achId: null,
    fx: _makeAuraFx('aura_default', {
      style: 'ember',
      colors: { a: '#ff731a', b: '#ffe0a0', c: '#ff9a3c' },
    }),
  },

  // ---- head unlockables ---------------------------------------------------
  'head_cat_ears': {
    id: 'head_cat_ears', slot: 'head', name: '霓虹机甲耳', en: 'NEON MECHA EARS', rarity: 'common',
    desc: '双耳造型的霓虹机甲天线，随速度闪烁品红与青色信号。',
    swatch: ['#ff3fb4', '#24f0ff'], achId: 'first_run',
    meshScale: 0.9, meshPivot: [0, 1.0, 0.42],
  },
  'head_visor_shades': {
    id: 'head_visor_shades', slot: 'head', name: '全息战术护目镜', en: 'HOLO TAC VISOR', rarity: 'common',
    desc: '环抱头盔的全息战术护目镜，侧置传感器与琥珀准星时刻扫描前方。',
    swatch: ['#24f0ff', '#ffd23d'], achId: 'near_miss_10_run',
    meshScale: 0.94, meshPivot: [0, 0.8, 0.45],
  },
  'head_oni_horns': {
    id: 'head_oni_horns', slot: 'head', name: '赤龙鬼角', en: 'CRIMSON ONI HORNS', rarity: 'epic',
    desc: '赤红鬼面额甲配一对后掠巨角，角尖燃着不灭的余烬。',
    swatch: ['#ff2a1f', '#ffb03d'], achId: 'boss_neon',
    meshScale: 0.82, meshPivot: [0, 0.96, 0.42], meshEmis: 0.85,
  },
  'head_dragon_crown': {
    id: 'head_dragon_crown', slot: 'head', name: '云阙金冠', en: 'CLOUDSPINE GOLD CROWN', rarity: 'epic',
    desc: '云阙匠人以鎏金与翡翠铸成的悬浮金冠，云纹卷草随风轻浮。',
    swatch: ['#ffd66b', '#35e0c0'], achId: 'boss_yunque',
    anim: { kind: 'float', pivot: [0, 1.06, 0.42], amp: 0.025, speed: 3.2 },
    meshScale: 0.82, meshPivot: [0, 1.0, 0.42], meshEmis: 0.85,
  },
  'head_cyber_halo': {
    id: 'head_cyber_halo', slot: 'head', name: '赛博天使环', en: 'CYBER ANGEL HALO', rarity: 'legendary',
    desc: '悬浮于头顶的双层赛博天使环，流光如羽，静默旋转。',
    swatch: ['#7df9ff', '#c8a6ff'], achId: 'no_crash_win',
    anim: { kind: 'spinHalo', pivot: [0, 1.12, 0.39], spinSpeed: 1.8, amp: 0.02 },
    meshScale: 0.84, meshPivot: [0, 1.0, 0.4], meshEmis: 0.85,
  },
  'head_inferno_crown': {
    id: 'head_inferno_crown', slot: 'head', name: '狱火魔冠', en: 'INFERNO DEMON CROWN', rarity: 'mythic',
    desc: '地狱限定 · 黑曜尖冕与黄金魔角，狱火裂隙在冠冕上明灭呼吸。',
    swatch: ['#ff3a1f', '#ffd05a'], achId: 'hell_first_win', hellOnly: true,
    anim: { kind: 'pulseCrown', pivot: [0, 1.05, 0.42], amp: 0.02, speed: 4.5, emisPulse: 0.2 },
    meshScale: 0.72, meshPivot: [0, 1.0, 0.42], meshEmis: 0.58,
  },

  // ---- back unlockables ---------------------------------------------------
  'back_thruster': {
    id: 'back_thruster', slot: 'back', name: '赤龙双喷射背包', en: 'CRIMSON TWIN THRUSTER', rarity: 'common',
    desc: '背负式双联喷射引擎，赤红罩壳与炽热喷口随时待命。',
    swatch: ['#ff5a1f', '#7c8ca8'], achId: 'career_boost_60s',
    meshScale: 0.86, meshPivot: [0, 0.4, -0.12], meshEmis: 0.9,
  },
  'back_cape': {
    id: 'back_cape', slot: 'back', name: '云阙流云披肩', en: 'CLOUDSPINE DRAPE', rarity: 'epic',
    desc: '云阙流云织成的长披肩，鎏金滚边随疾风翻涌如雾。',
    swatch: ['#e8fff5', '#ffd66b'], achId: 'win_yunque',
    meshScale: 0.88, meshPivot: [0, 0.56, -0.1],
  },
  'back_halo_ring': {
    id: 'back_halo_ring', slot: 'back', name: '归墟悬浮法轮', en: 'ABYSS DHARMA WHEEL', rarity: 'epic',
    desc: '归墟深处浮起的幽焰法轮，八辐八齿环绕灵珠缓缓转动。',
    swatch: ['#38e8d0', '#2a6cff'], achId: 'boss_youchao',
    anim: { kind: 'spinBack', pivot: [0, 0.48, -0.22], spinSpeed: 1.4 },
    meshScale: 0.82, meshPivot: [0, 0.48, -0.22], meshEmis: 0.85,
  },
  'back_wings': {
    id: 'back_wings', slot: 'back', name: '全息光翼', en: 'HOLO LIGHT WINGS', rarity: 'legendary',
    desc: '全息投影展开的三层光翼，青白流光勾勒出羽刃轮廓。',
    swatch: ['#24f0ff', '#b98bff'], achId: 'grade_sss',
    anim: { kind: 'wings', emisPulse: 0.24 },
    meshScale: 0.76, meshPivot: [0, 0.5, -0.14], meshEmis: 0.85,
  },
  'back_inferno_wings': {
    id: 'back_inferno_wings', slot: 'back', name: '堕天炼狱翼', en: 'FALLEN INFERNO WINGS', rarity: 'mythic',
    desc: '地狱限定 · 六翼堕天形态，黑曜骨翼镶金裂火，三对巨翼层叠张开。',
    swatch: ['#ff3a1f', '#ffc23d'], achId: 'hell_all_maps', hellOnly: true,
    anim: { kind: 'infernoWings', emisPulse: 0.24 },
    meshScale: 0.66, meshPivot: [0, 0.5, -0.12], meshEmis: 0.58,
  },

  // ---- weapon unlockables (pure visual, slash fx palette/style) -----------
  'wpn_pipe': {
    id: 'wpn_pipe', slot: 'weapon', name: '电镀重铁管', en: 'CHROME HEAVY PIPE', rarity: 'common',
    desc: '电镀铬钢打造的重型铁管，接头处缠绕高压电弧——纯外观武器。',
    swatch: ['#cfd8e6', '#24f0ff'], achId: 'career_takedowns_5',
    meshScale: 0.86, meshPivot: [0.095, -0.39, 0.38],
    fx: _makeSlashFx('wpn_pipe', {
      style: 'pipe', kind: 'weapon', shape: 'sharp',
      colors: { a: '#b8ccff', b: '#ffffff', c: '#5a8cff' },
      arcWidth: 1.18, arcLength: 1.06, trailLife: 0.34, glowSize: 1.4, glowAlpha: 0.8,
      sparkCount: 16, sparkSpeed: 13, shockwave: true, ringSize: 0.75, ringGrow: 16,
      flash: 1.05, screenKick: 1.05, weight: 1.25,
      phases: { a: 0.08, i: 0.28, overshoot: 1.18 },
      layers: [
        { role: 0, kind: 7, count: 2, life: [0.09, 0.16], size: [0.52, 0.9], sizeY: [1.2, 1.7], speed: [7, 12], ramp: [[1.9, 1.9, 2.0], [0.72, 0.8, 1.0], [0.18, 0.22, 0.4]], alpha: 0.95, erosion: 0.1, disturb: 0.08, fresnel: 0.25, distort: 0.1, mode: 0, flow: 0.25, gravity: 0, drag: 1.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 7, count: 12, life: [0.16, 0.34], size: [0.07, 0.12], sizeY: [0.7, 1.3], speed: [9, 15], ramp: [[1.2, 1.25, 1.35], [0.72, 0.8, 1.0], [0.14, 0.2, 0.34]], alpha: 0.92, erosion: 0.28, disturb: 0.1, fresnel: 0.2, distort: 0, mode: 0, flow: 0.3, gravity: 2, drag: 1.6, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 1, count: 6, life: [0.28, 0.5], size: [0.045, 0.075], sizeY: [0.4, 0.7], speed: [3, 7], ramp: [[0.45, 0.48, 0.54], [0.25, 0.32, 0.44], [0.07, 0.09, 0.13]], alpha: 0.65, erosion: 0.22, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.15, gravity: 4, drag: 1.4, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 10, count: 1, life: [0.3, 0.5], size: [0.25, 0.55], speed: [0.5, 1.4], ramp: [[0.34, 0.37, 0.43], [0.18, 0.2, 0.24], [0.05, 0.06, 0.08]], alpha: 0.15, erosion: 0.45, disturb: 0.18, fresnel: 0, distort: 0, mode: 1, flow: 0.1, gravity: -0.1, drag: 1.5, growX: 0, growY: 0, endScale: 1.2, minTier: 1 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },
  'wpn_chain': {
    id: 'wpn_chain', slot: 'weapon', name: '电弧等离子链', en: 'ARC PLASMA CHAIN', rarity: 'epic',
    desc: '以等离子电弧串起的锯齿链鞭，链环明灭、末端电浆涌动。',
    swatch: ['#22e5ff', '#b8f7ff'], achId: 'combo_15',
    meshScale: 0.86, meshPivot: [0.105, -0.36, 0.5], meshEmis: 0.85,
    fx: _makeSlashFx('wpn_chain', {
      style: 'chain', kind: 'weapon', shape: 'sharp',
      colors: { a: '#22e5ff', b: '#e8fbff', c: '#6f7dff' },
      arcWidth: 1.1, arcLength: 1.08, arcs: 3, trailLife: 0.3, glowSize: 1.35, glowAlpha: 0.82,
      sparkCount: 20, sparkSpeed: 15, emberCount: 6, emberRate: 20, shards: 5,
      flash: 1.1, screenKick: 1.05, weight: 1.1,
      phases: { a: 0.08, i: 0.26, overshoot: 1.24 },
      layers: [
        { role: 0, kind: 9, count: 2, life: [0.10, 0.18], size: [0.35, 0.55], sizeY: [1.3, 1.8], speed: [8, 12], ramp: [[1.9, 2.0, 2.0], [0.15, 0.85, 1.0], [0.1, 0.2, 0.45]], alpha: 0.95, erosion: 0.15, disturb: 0.12, fresnel: 0.2, distort: 0.15, mode: 0, flow: 0.4, gravity: 0, drag: 1.6, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 9, count: 8, life: [0.16, 0.32], size: [0.07, 0.11], sizeY: [0.9, 1.5], speed: [9, 15], ramp: [[1.25, 1.3, 1.35], [0.2, 0.8, 1.0], [0.12, 0.15, 0.4]], alpha: 0.92, erosion: 0.3, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 2, drag: 1.4, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 1, count: 8, life: [0.16, 0.32], size: [0.05, 0.075], sizeY: [0.8, 1.3], speed: [8, 14], ramp: [[1.1, 1.2, 1.35], [0.3, 0.8, 1.0], [0.1, 0.15, 0.32]], alpha: 0.9, erosion: 0.3, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 3, drag: 1.5, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 1, count: 6, life: [0.28, 0.5], size: [0.045, 0.07], sizeY: [0.4, 0.7], speed: [3, 7], ramp: [[0.42, 0.46, 0.56], [0.24, 0.3, 0.44], [0.06, 0.08, 0.14]], alpha: 0.65, erosion: 0.22, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.15, gravity: 4, drag: 1.4, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 10, count: 2, life: [0.3, 0.5], size: [0.24, 0.52], speed: [0.5, 1.4], ramp: [[0.3, 0.36, 0.46], [0.16, 0.2, 0.26], [0.05, 0.06, 0.09]], alpha: 0.16, erosion: 0.45, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.12, gravity: -0.1, drag: 1.5, growX: 0, growY: 0, endScale: 1.2, minTier: 1 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },
  'wpn_dragon_blade': {
    id: 'wpn_dragon_blade', slot: 'weapon', name: '赤龙炎刃', en: 'CRIMSON DRAGON BLADE', rarity: 'epic',
    desc: '赤龙会秘藏的炎纹长刃，刃脊熔金、焰齿如龙。',
    swatch: ['#ff4a1a', '#ffd66b'], achId: 'takedowns_8_run',
    meshScale: 0.85, meshPivot: [0.095, -0.4, 0.4], meshEmis: 0.82,
    fx: _makeSlashFx('wpn_dragon_blade', {
      style: 'dragonBlade', kind: 'weapon', shape: 'sharp',
      colors: { a: '#ff4a1a', b: '#ffd66b', c: '#ff9a3c' },
      arcWidth: 1.15, arcLength: 1.1, arcs: 2, trailLife: 0.32, glowSize: 1.5, glowAlpha: 0.85,
      sparkCount: 20, sparkSpeed: 14, emberCount: 14, emberRate: 34, shards: 6,
      flash: 1.15, screenKick: 1.1, weight: 1.15,
      phases: { a: 0.09, i: 0.30, overshoot: 1.26 },
      layers: [
        { role: 0, kind: 7, count: 2, life: [0.10, 0.18], size: [0.55, 0.9], sizeY: [1.2, 1.8], speed: [7, 13], ramp: [[2.0, 1.9, 1.6], [1.0, 0.5, 0.15], [0.35, 0.1, 0.06]], alpha: 0.95, erosion: 0.12, disturb: 0.12, fresnel: 0.25, distort: 0.12, mode: 0, flow: 0.3, gravity: 0, drag: 1.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 8, count: 10, life: [0.18, 0.38], size: [0.12, 0.2], sizeY: [0.32, 0.55], speed: [8, 14], ramp: [[1.35, 1.15, 0.7], [1.0, 0.45, 0.15], [0.3, 0.08, 0.05]], alpha: 0.92, erosion: 0.3, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 3.5, drag: 1.7, growX: 0, growY: 0, endScale: 0.8, minTier: 0 },
        { role: 2, kind: 1, count: 6, life: [0.26, 0.48], size: [0.05, 0.08], sizeY: [0.4, 0.7], speed: [4, 8], ramp: [[0.52, 0.38, 0.24], [0.28, 0.16, 0.1], [0.07, 0.04, 0.03]], alpha: 0.62, erosion: 0.25, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.15, gravity: 5, drag: 1.4, growX: 0, growY: 0, endScale: 0.95, minTier: 0 },
        { role: 2, kind: 10, count: 2, life: [0.34, 0.56], size: [0.28, 0.58], speed: [0.5, 1.5], ramp: [[0.32, 0.22, 0.18], [0.16, 0.1, 0.09], [0.05, 0.03, 0.03]], alpha: 0.18, erosion: 0.5, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.12, gravity: -0.1, drag: 1.5, growX: 0, growY: 0, endScale: 1.25, minTier: 1 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },
  'wpn_yunque_halberd': {
    id: 'wpn_yunque_halberd', slot: 'weapon', name: '玄冥霜戟', en: 'FROST HALBERD', rarity: 'epic',
    desc: '玄冥寒铁铸就的霜戟，冰晶月牙与流苏随风轻鸣。',
    swatch: ['#8fe9ff', '#2fbfae'], achId: 'boss_chixiu',
    meshScale: 0.82, meshPivot: [0.096, -0.4, 0.38], meshEmis: 0.82,
    fx: _makeSlashFx('wpn_yunque_halberd', {
      style: 'yunqueHalberd', kind: 'weapon', shape: 'fluid',
      colors: { a: '#8fe9ff', b: '#f4feff', c: '#3dffc0' },
      arcWidth: 1.12, arcLength: 1.12, trailLife: 0.34, glowSize: 1.45, glowAlpha: 0.82,
      sparkCount: 18, sparkSpeed: 13, emberCount: 8, shards: 8,
      shockwave: true, ringSize: 0.8, ringGrow: 18,
      flash: 1.1, screenKick: 1.05, weight: 1.15,
      phases: { a: 0.08, i: 0.28, overshoot: 1.2 },
      layers: [
        { role: 0, kind: 8, count: 2, life: [0.10, 0.18], size: [0.5, 0.85], sizeY: [1.0, 1.5], speed: [7, 12], ramp: [[1.9, 2.0, 2.0], [0.45, 0.9, 1.0], [0.12, 0.3, 0.34]], alpha: 0.95, erosion: 0.12, disturb: 0.1, fresnel: 0.3, distort: 0.12, mode: 0, flow: 0.25, gravity: 0, drag: 1.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 8, count: 9, life: [0.18, 0.36], size: [0.1, 0.17], sizeY: [0.3, 0.5], speed: [8, 13], ramp: [[1.25, 1.35, 1.35], [0.45, 0.9, 1.0], [0.15, 0.34, 0.36]], alpha: 0.92, erosion: 0.28, disturb: 0.12, fresnel: 0.2, distort: 0, mode: 0, flow: 0.3, gravity: 3.5, drag: 1.7, growX: 0, growY: 0, endScale: 0.85, minTier: 0 },
        { role: 1, kind: 4, count: 5, life: [0.22, 0.42], size: [0.07, 0.11], speed: [5, 9], ramp: [[1.2, 1.3, 1.35], [0.4, 0.85, 0.95], [0.12, 0.28, 0.32]], alpha: 0.9, erosion: 0.3, disturb: 0.1, fresnel: 0.2, distort: 0, mode: 0, flow: 0.1, gravity: 4, drag: 1.5, growX: 0, growY: 0, endScale: 0.85, minTier: 0 },
        { role: 2, kind: 1, count: 6, life: [0.28, 0.5], size: [0.045, 0.07], sizeY: [0.4, 0.65], speed: [3.5, 7], ramp: [[0.42, 0.52, 0.56], [0.24, 0.36, 0.42], [0.06, 0.1, 0.14]], alpha: 0.62, erosion: 0.22, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.15, gravity: 4, drag: 1.4, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 10, count: 2, life: [0.32, 0.54], size: [0.26, 0.56], speed: [0.5, 1.4], ramp: [[0.34, 0.42, 0.46], [0.18, 0.24, 0.26], [0.05, 0.07, 0.08]], alpha: 0.16, erosion: 0.48, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.12, gravity: -0.1, drag: 1.5, growX: 0, growY: 0, endScale: 1.25, minTier: 1 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },
  'wpn_abyss_scythe': {
    id: 'wpn_abyss_scythe', slot: 'weapon', name: '幽潮断浪镰', en: 'ABYSS TIDE SCYTHE', rarity: 'legendary',
    desc: '幽潮深处捞起的断浪巨镰，磷绿刃光划出潮汐弧线。',
    swatch: ['#33ffc8', '#2f5cff'], achId: 'all_maps_clear',
    meshScale: 0.84, meshPivot: [0.096, -0.4, 0.38], meshEmis: 0.82,
    fx: _makeSlashFx('wpn_abyss_scythe', {
      style: 'abyssScythe', kind: 'weapon', shape: 'fluid',
      colors: { a: '#33ffc8', b: '#d4fff4', c: '#2f5cff' },
      arcWidth: 1.28, arcLength: 1.2, arcs: 2, trailLife: 0.38, glowSize: 1.65, glowAlpha: 0.88,
      sparkCount: 22, sparkSpeed: 14, emberCount: 14, emberRate: 30, shards: 8,
      shockwave: true, ringSize: 0.9, ringGrow: 20,
      flash: 1.15, screenKick: 1.1, weight: 1.35,
      phases: { a: 0.09, i: 0.30, overshoot: 1.24 },
      layers: [
        { role: 0, kind: 7, count: 2, life: [0.11, 0.2], size: [0.55, 0.9], sizeY: [1.25, 1.85], speed: [7, 13], ramp: [[1.85, 2.0, 1.95], [0.2, 1.0, 0.85], [0.06, 0.2, 0.42]], alpha: 0.95, erosion: 0.15, disturb: 0.12, fresnel: 0.25, distort: 0.15, mode: 0, flow: 0.35, gravity: 0, drag: 1.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 6, count: 8, life: [0.2, 0.4], size: [0.1, 0.17], sizeY: [0.75, 1.4], speed: [8, 14], ramp: [[1.1, 1.3, 1.35], [0.22, 1.0, 0.85], [0.1, 0.25, 0.55]], alpha: 0.9, erosion: 0.3, disturb: 0.25, fresnel: 0, distort: 0, mode: 0, flow: 0.6, gravity: 1.5, drag: 1.1, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 7, count: 6, life: [0.18, 0.36], size: [0.07, 0.12], sizeY: [0.7, 1.3], speed: [8, 14], ramp: [[1.15, 1.3, 1.35], [0.22, 1.0, 0.85], [0.08, 0.22, 0.5]], alpha: 0.9, erosion: 0.3, disturb: 0.15, fresnel: 0.2, distort: 0, mode: 0, flow: 0.35, gravity: 2, drag: 1.6, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 11, count: 3, life: [0.3, 0.55], size: [0.08, 0.14], speed: [2, 4.5], ramp: [[0.35, 0.5, 0.55], [0.2, 0.4, 0.45], [0.06, 0.1, 0.14]], alpha: 0.55, erosion: 0.35, disturb: 0.2, fresnel: 0.6, distort: 0, mode: 0, flow: 0.2, gravity: 2, drag: 1.3, growX: 0, growY: 0, endScale: 1.1, minTier: 0 },
        { role: 2, kind: 10, count: 3, life: [0.34, 0.6], size: [0.3, 0.65], speed: [0.5, 1.5], ramp: [[0.26, 0.34, 0.4], [0.14, 0.2, 0.24], [0.04, 0.06, 0.08]], alpha: 0.18, erosion: 0.5, disturb: 0.22, fresnel: 0, distort: 0, mode: 1, flow: 0.12, gravity: -0.1, drag: 1.5, growX: 0, growY: 0, endScale: 1.3, minTier: 1 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },
  'wpn_hell_greatsword': {
    id: 'wpn_hell_greatsword', slot: 'weapon', name: '焚世魔剑', en: 'WORLD-BURNER GREATSWORD', rarity: 'mythic',
    desc: '地狱限定 · 焚世黑金巨剑，黑曜剑身遍布熔岩裂痕，黄金剑格如魔角张开——纯外观武器。',
    swatch: ['#ff3a1f', '#ffc23d'], achId: 'hell_boss_ko', hellOnly: true,
    meshScale: 0.76, meshPivot: [0.098, -0.38, 0.45], meshEmis: 0.62,
    fx: _makeSlashFx('wpn_hell_greatsword', {
      style: 'hellGreatsword', kind: 'weapon', shape: 'broken',
      colors: { a: '#ff2a1f', b: '#ffc23d', c: '#3a0709' },
      arcWidth: 1.08, arcLength: 1.02, arcs: 2, trailLife: 0.34, trailAlpha: 0.68,
      glowSize: 1.15, glowAlpha: 0.6, sparkCount: 16, sparkSpeed: 14,
      emberCount: 10, emberRate: 20, shards: 6, smoke: 3,
      shockwave: true, ringSize: 0.65, ringGrow: 15,
      flash: 0.85, screenKick: 0.85, weight: 1.6,
      phases: { a: 0.095, i: 0.31, overshoot: 1.32 },
      layers: [
        { role: 0, kind: 7, count: 2, life: [0.12, 0.22], size: [0.6, 1.0], sizeY: [1.3, 1.9], speed: [7, 13], ramp: [[2.1, 1.85, 1.4], [1.0, 0.4, 0.14], [0.28, 0.05, 0.04]], alpha: 0.95, erosion: 0.2, disturb: 0.12, fresnel: 0.25, distort: 0.15, mode: 0, flow: 0.35, gravity: 0, drag: 1.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 3, count: 1, life: [0.1, 0.18], size: [0.65, 1.0], speed: [0, 1.5], ramp: [[2.0, 1.7, 1.35], [1.0, 0.4, 0.14], [0.28, 0.05, 0.04]], alpha: 0.92, erosion: 0.15, disturb: 0.1, fresnel: 0.25, distort: 0.2, mode: 0, flow: 0.3, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 7, count: 6, life: [0.2, 0.4], size: [0.08, 0.13], sizeY: [0.8, 1.4], speed: [9, 15], ramp: [[1.35, 1.05, 0.55], [1.0, 0.42, 0.14], [0.24, 0.06, 0.04]], alpha: 0.92, erosion: 0.35, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 3, drag: 1.5, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 9, count: 6, life: [0.18, 0.36], size: [0.06, 0.09], sizeY: [0.9, 1.5], speed: [9, 15], ramp: [[1.3, 0.95, 0.4], [1.0, 0.45, 0.14], [0.25, 0.06, 0.05]], alpha: 0.92, erosion: 0.35, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 3, drag: 1.4, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 4, count: 4, life: [0.24, 0.46], size: [0.08, 0.13], speed: [5, 10], ramp: [[1.3, 0.9, 0.35], [1.0, 0.42, 0.14], [0.22, 0.06, 0.04]], alpha: 0.9, erosion: 0.35, disturb: 0.12, fresnel: 0.2, distort: 0, mode: 0, flow: 0.1, gravity: 8, drag: 1.3, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 2, kind: 4, count: 5, life: [0.38, 0.7], size: [0.09, 0.15], speed: [3, 6.5], ramp: [[0.42, 0.22, 0.16], [0.24, 0.1, 0.08], [0.06, 0.03, 0.03]], alpha: 0.78, erosion: 0.58, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 10, drag: 1.1, growX: 0, growY: 0, endScale: 0.95, minTier: 0 },
        { role: 2, kind: 10, count: 3, life: [0.4, 0.75], size: [0.4, 1.0], speed: [0.7, 1.9], ramp: [[0.3, 0.16, 0.12], [0.16, 0.08, 0.06], [0.05, 0.03, 0.03]], alpha: 0.24, erosion: 0.58, disturb: 0.22, fresnel: 0, distort: 0, mode: 1, flow: 0.18, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.12, minTier: 1 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },

  // ---- nitro boost FX unlockables -----------------------------------------
  'boost_dragon_fire': {
    id: 'boost_dragon_fire', slot: 'fxBoost', name: '赤龙焚焰', en: 'DRAGON PYRE', rarity: 'epic',
    desc: '赤龙专享的焚焰尾流，橙红烈焰卷着金色火星拖曳而出。',
    swatch: ['#ff5a1f', '#ffd66b'], achId: 'top_speed_460',
    fx: _makeBoostFx('boost_dragon_fire', {
      style: 'dragonFire', shape: 'fluid',
      colors: { a: '#ff5a1f', b: '#ffd66b', ember: '#ff9a3c' },
      rate: 100, speed: 10, spread: 2.6, size: [0.17, 0.30], length: [0.30, 0.48],
      endScale: 1.75, emberRate: 0.42, emberSpeed: 13, flicker: 0.1, alpha: 0.88,
      phases: { a: 0.08, i: 0.2, overshoot: 1.28 },
      layers: [
        { role: 1, kind: 10, count: 1, rate: 12, spread: 0.3, life: [0.3,0.44], size: [0.2,0.3], sizeY: [0.2,0.3], speed: [13.0,18.0], ramp: [[2.0,1.45,0.85],[1.35,0.62,0.18],[0.35,0.1,0.04]], alpha: 0.16, erosion: 0.36, disturb: 0.42, fresnel: 0, distort: 0, mode: 0, flow: 1.0, gravity: 0.2, drag: 0.18, growX: 0.5, growY: 0.5, endScale: 1.0, minTier: 1 },
        { role: 1, kind: 0, count: 1, rate: 6, spread: 0.3, life: [0.3,0.42], size: [0.12,0.18], sizeY: [0.12,0.18], speed: [14.0,19.0], ramp: [[2.0,1.45,0.85],[1.35,0.62,0.18],[0.35,0.1,0.04]], alpha: 0.20, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.2, gravity: 0, drag: 0.14, growX: 0.52, growY: 0.52, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 16, spread: 0.03, life: [0.11,0.17], size: [0.075,0.105], sizeY: [0.46,0.66], speed: [6.4,7.8], ramp: [[2.0,1.45,0.85],[1.35,0.62,0.18],[0.35,0.1,0.04]], alpha: 0.42, erosion: 0, disturb: 0.05, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0, growY: 0, endScale: 1.1, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 12, spread: 0.02, life: [0.07,0.11], size: [0.022,0.034], sizeY: [0.24,0.38], speed: [7.4,8.6], ramp: [[2.0,1.45,0.85],[1.35,0.62,0.18],[0.35,0.1,0.04]], alpha: 0.68, erosion: 0, disturb: 0.03, fresnel: 0, distort: 0, mode: 0, flow: 1.9, gravity: 0, drag: 0.08, growX: 0, growY: 0, endScale: 1.04, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 14, spread: 0.015, life: [0.05,0.08], size: [0.085,0.125], sizeY: [0.085,0.125], speed: [1.2,2.2], ramp: [[2.0,1.45,0.85],[1.35,0.62,0.18],[0.35,0.1,0.04]], alpha: 0.45, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 0, drag: 0.2, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 1, kind: 15, count: 1, rate: 12, spread: 0.05, life: [0.14,0.21], size: [0.09,0.13], sizeY: [0.5,0.72], speed: [5.8,7.0], ramp: [[2.0,1.45,0.85],[1.35,0.62,0.18],[0.35,0.1,0.04]], alpha: 0.24, erosion: 0, disturb: 0.07, fresnel: 0, distort: 0, mode: 0, flow: 1.15, gravity: 0, drag: 0.14, growX: 0, growY: 0, endScale: 1.2, minTier: 0 },
        { role: 1, kind: 1, count: 1, rate: 4.5, spread: 0.2, life: [0.18,0.28], size: [0.018,0.03], sizeY: [0.24,0.38], speed: [6.2,8.0], ramp: [[0.58,0.42,0.24],[0.42,0.28,0.14],[0.12,0.06,0.03]], alpha: 0.5, erosion: 0.2, disturb: 0.06, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 1, drag: 0.35, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 1, count: 1, rate: 6, spread: 0.3, life: [0.28,0.44], size: [0.024,0.04], sizeY: [0.16,0.28], speed: [5.2,7.6], ramp: [[0.58,0.42,0.24],[0.42,0.28,0.14],[0.12,0.06,0.03]], alpha: 0.78, erosion: 0.2, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 2.2, drag: 0.5, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 10, count: 1, rate: 0.5, spread: 0.12, life: [0.32,0.5], size: [0.2,0.42], sizeY: [0.2,0.42], speed: [0.5,1.3], ramp: [[0.58,0.42,0.24],[0.42,0.28,0.14],[0.12,0.06,0.03]], alpha: 0.08, erosion: 0.45, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.2, drag: 1.3, growX: 0, growY: 0, endScale: 1.35, minTier: 1 },
        { role: 0, kind: 0, count: 1, rate: 60, spread: 0.14, life: [0.22,0.32], size: [0.17,0.25], sizeY: [0.17,0.25], speed: [16.0,22.0], ramp: [[2.0,1.45,0.85],[1.35,0.62,0.18],[0.35,0.1,0.04]], alpha: 0.46, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0.55, growY: 0.55, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 10, count: 1, rate: 28, spread: 0.18, life: [0.22,0.32], size: [0.15,0.23], sizeY: [0.15,0.23], speed: [14.0,19.0], ramp: [[2.0,1.45,0.85],[1.35,0.62,0.18],[0.35,0.1,0.04]], alpha: 0.27, erosion: 0.22, disturb: 0.38, fresnel: 0, distort: 0, mode: 0, flow: 1.8, gravity: 0, drag: 0.1, growX: 0.62, growY: 0.62, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 12, spread: 0.02, life: [0.04,0.07], size: [0.1,0.15], sizeY: [0.1,0.15], speed: [1.5,2.6], ramp: [[2.0,1.45,0.85],[1.35,0.62,0.18],[0.35,0.1,0.04]], alpha: 0.5, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: 0, drag: 0.3, growX: 0.8, growY: 0.8, endScale: 0.9, minTier: 0 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },
  'boost_void_lightning': {
    id: 'boost_void_lightning', slot: 'fxBoost', name: '幽紫雷霆', en: 'VOID LIGHTNING', rarity: 'epic',
    desc: '幽紫雷霆从排气口炸开，电弧与紫焰交织成裂缝般的尾迹。',
    swatch: ['#7b3dff', '#c7f2ff'], achId: 'career_dist_30km',
    fx: _makeBoostFx('boost_void_lightning', {
      style: 'voidLightning', shape: 'fluid',
      colors: { a: '#7b3dff', b: '#c7f2ff', ember: '#b08cff' },
      rate: 92, speed: 9.5, spread: 2.4, size: [0.16, 0.28], length: [0.30, 0.50],
      endScale: 1.7, emberRate: 0.5, emberSpeed: 15, arc: true, flicker: 0.15,
      phases: { a: 0.08, i: 0.2, overshoot: 1.3 },
      layers: [
        { role: 1, kind: 10, count: 1, rate: 12, spread: 0.3, life: [0.3,0.44], size: [0.2,0.3], sizeY: [0.2,0.3], speed: [13.0,18.0], ramp: [[1.25,0.95,1.35],[0.75,0.45,1.05],[0.16,0.09,0.28]], alpha: 0.16, erosion: 0.36, disturb: 0.42, fresnel: 0, distort: 0, mode: 0, flow: 1.0, gravity: 0.2, drag: 0.18, growX: 0.5, growY: 0.5, endScale: 1.0, minTier: 1 },
        { role: 1, kind: 0, count: 1, rate: 6, spread: 0.3, life: [0.3,0.42], size: [0.12,0.18], sizeY: [0.12,0.18], speed: [14.0,19.0], ramp: [[1.25,0.95,1.35],[0.75,0.45,1.05],[0.16,0.09,0.28]], alpha: 0.20, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.2, gravity: 0, drag: 0.14, growX: 0.52, growY: 0.52, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 16, spread: 0.03, life: [0.11,0.17], size: [0.075,0.105], sizeY: [0.46,0.66], speed: [6.4,7.8], ramp: [[1.6,1.2,2.0],[0.55,0.35,1.1],[0.12,0.08,0.3]], alpha: 0.42, erosion: 0, disturb: 0.05, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0, growY: 0, endScale: 1.1, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 12, spread: 0.02, life: [0.07,0.11], size: [0.022,0.034], sizeY: [0.24,0.38], speed: [7.4,8.6], ramp: [[1.6,1.2,2.0],[0.55,0.35,1.1],[0.12,0.08,0.3]], alpha: 0.68, erosion: 0, disturb: 0.03, fresnel: 0, distort: 0, mode: 0, flow: 1.9, gravity: 0, drag: 0.08, growX: 0, growY: 0, endScale: 1.04, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 14, spread: 0.015, life: [0.05,0.08], size: [0.085,0.125], sizeY: [0.085,0.125], speed: [1.2,2.2], ramp: [[1.6,1.2,2.0],[0.55,0.35,1.1],[0.12,0.08,0.3]], alpha: 0.45, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 0, drag: 0.2, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 0, kind: 13, count: 1, rate: 8, spread: 0.06, life: [0.1,0.17], size: [0.05,0.075], sizeY: [0.4,0.64], speed: [6.4,8.0], ramp: [[1.25,0.95,1.35],[0.75,0.45,1.05],[0.16,0.09,0.28]], alpha: 0.46, erosion: 0.1, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.75, gravity: 0, drag: 0.15, growX: 0, growY: 0, endScale: 1.04, minTier: 0 },
        { role: 1, kind: 15, count: 1, rate: 12, spread: 0.05, life: [0.14,0.21], size: [0.09,0.13], sizeY: [0.5,0.72], speed: [5.8,7.0], ramp: [[1.25,0.95,1.35],[0.75,0.45,1.05],[0.16,0.09,0.28]], alpha: 0.24, erosion: 0, disturb: 0.07, fresnel: 0, distort: 0, mode: 0, flow: 1.15, gravity: 0, drag: 0.14, growX: 0, growY: 0, endScale: 1.2, minTier: 0 },
        { role: 1, kind: 1, count: 1, rate: 4.5, spread: 0.2, life: [0.18,0.28], size: [0.018,0.03], sizeY: [0.24,0.38], speed: [6.2,8.0], ramp: [[0.55,0.5,0.6],[0.4,0.34,0.46],[0.1,0.08,0.14]], alpha: 0.5, erosion: 0.2, disturb: 0.06, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 1, drag: 0.35, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 1, count: 1, rate: 6, spread: 0.3, life: [0.28,0.44], size: [0.024,0.04], sizeY: [0.16,0.28], speed: [5.2,7.6], ramp: [[0.55,0.5,0.6],[0.4,0.34,0.46],[0.1,0.08,0.14]], alpha: 0.78, erosion: 0.2, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 2.2, drag: 0.5, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 10, count: 1, rate: 0.5, spread: 0.12, life: [0.32,0.5], size: [0.2,0.42], sizeY: [0.2,0.42], speed: [0.5,1.3], ramp: [[0.55,0.5,0.6],[0.4,0.34,0.46],[0.1,0.08,0.14]], alpha: 0.08, erosion: 0.45, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.2, drag: 1.3, growX: 0, growY: 0, endScale: 1.35, minTier: 1 },
        { role: 0, kind: 0, count: 1, rate: 60, spread: 0.14, life: [0.22,0.32], size: [0.17,0.25], sizeY: [0.17,0.25], speed: [16.0,22.0], ramp: [[1.6,1.2,2.0],[0.55,0.35,1.1],[0.12,0.08,0.3]], alpha: 0.46, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0.55, growY: 0.55, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 10, count: 1, rate: 28, spread: 0.18, life: [0.22,0.32], size: [0.15,0.23], sizeY: [0.15,0.23], speed: [14.0,19.0], ramp: [[1.6,1.2,2.0],[0.55,0.35,1.1],[0.12,0.08,0.3]], alpha: 0.27, erosion: 0.22, disturb: 0.38, fresnel: 0, distort: 0, mode: 0, flow: 1.8, gravity: 0, drag: 0.1, growX: 0.62, growY: 0.62, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 12, spread: 0.02, life: [0.04,0.07], size: [0.1,0.15], sizeY: [0.1,0.15], speed: [1.5,2.6], ramp: [[1.6,1.2,2.0],[0.55,0.35,1.1],[0.12,0.08,0.3]], alpha: 0.5, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: 0, drag: 0.3, growX: 0.8, growY: 0.8, endScale: 0.9, minTier: 0 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },
  'boost_storm_sigil': {
    id: 'boost_storm_sigil', slot: 'fxBoost', name: '苍雷符印', en: 'STORM SIGIL', rarity: 'common',
    desc: '蓝白电弧自双排气管向后持续喷射，车尾地面上的苍雷符印随氮气常亮，收气即散。',
    swatch: ['#3d6df2', '#c9ecff'], achId: null,
    fx: _makeBoostFx('boost_storm_sigil', {
      style: 'stormSigil', shape: 'fluid', groundSigil: 1,
      colors: { a: '#3d6df2', b: '#c9ecff', ember: '#ffb454' },
      rate: 90, speed: 9.5, spread: 2.4, size: [0.16, 0.28], length: [0.30, 0.50],
      endScale: 1.7, emberRate: 0.4, emberSpeed: 12, arc: true, flicker: 0.2, flickerSpeed: 16,
      phases: { a: 0.08, i: 0.2, overshoot: 1.3 },
      layers: [
        { role: 1, kind: 10, count: 1, rate: 12, spread: 0.3, life: [0.3,0.44], size: [0.2,0.3], sizeY: [0.2,0.3], speed: [13.0,18.0], ramp: [[0.24,0.58,1.25],[0.08,0.28,0.75],[0.015,0.07,0.24]], alpha: 0.16, erosion: 0.36, disturb: 0.42, fresnel: 0, distort: 0, mode: 0, flow: 1.0, gravity: 0.2, drag: 0.18, growX: 0.5, growY: 0.5, endScale: 1.0, minTier: 1 },
        { role: 1, kind: 0, count: 1, rate: 6, spread: 0.3, life: [0.3,0.42], size: [0.12,0.18], sizeY: [0.12,0.18], speed: [14.0,19.0], ramp: [[0.24,0.58,1.25],[0.08,0.28,0.75],[0.015,0.07,0.24]], alpha: 0.20, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.2, gravity: 0, drag: 0.14, growX: 0.52, growY: 0.52, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 13, count: 1, rate: 5, spread: 0.05, life: [0.32,0.46], size: [0.035,0.05], sizeY: [0.36,0.56], speed: [6.6,8.2], ramp: [[0.65,1.4,2.15],[0.15,0.65,1.4],[0.03,0.22,0.65]], alpha: 0.42, erosion: 0.08, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.7, gravity: 0, drag: 0.15, growX: 0, growY: 0, endScale: 1.04, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 20, spread: 0.03, life: [0.12,0.18], size: [0.085,0.12], sizeY: [0.5,0.7], speed: [6.4,7.8], ramp: [[0.5,1.3,2.15],[0.09,0.6,1.3],[0.02,0.2,0.6]], alpha: 0.52, erosion: 0, disturb: 0.05, fresnel: 0, distort: 0, mode: 0, flow: 1.6, gravity: 0, drag: 0.1, growX: 0.085, growY: 0.2, endScale: 1.5, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 16, spread: 0.02, life: [0.08,0.12], size: [0.028,0.042], sizeY: [0.26,0.4], speed: [7.4,8.6], ramp: [[0.75,1.6,2.2],[0.2,0.9,1.8],[0.04,0.3,0.8]], alpha: 0.88, erosion: 0, disturb: 0.03, fresnel: 0, distort: 0, mode: 0, flow: 2.1, gravity: 0, drag: 0.08, growX: 0, growY: 0, endScale: 1.04, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 16, spread: 0.015, life: [0.05,0.08], size: [0.09,0.13], sizeY: [0.09,0.13], speed: [1.2,2.2], ramp: [[0.6,1.3,2.1],[0.18,0.65,1.3],[0.04,0.16,0.45]], alpha: 0.5, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 0, drag: 0.2, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 1, kind: 13, count: 1, rate: 4, spread: 0.08, life: [0.12,0.2], size: [0.05,0.075], sizeY: [0.44,0.68], speed: [6.2,8.0], ramp: [[0.26,0.65,1.25],[0.09,0.32,0.8],[0.02,0.08,0.26]], alpha: 0.28, erosion: 0.1, disturb: 0.14, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: 0, drag: 0.18, growX: 0, growY: 0, endScale: 1.04, minTier: 0 },
        { role: 1, kind: 15, count: 1, rate: 15, spread: 0.05, life: [0.15,0.22], size: [0.1,0.14], sizeY: [0.52,0.74], speed: [5.8,7.0], ramp: [[0.24,0.58,1.25],[0.08,0.28,0.75],[0.015,0.07,0.24]], alpha: 0.34, erosion: 0, disturb: 0.07, fresnel: 0, distort: 0, mode: 0, flow: 1.2, gravity: 0, drag: 0.14, growX: 0, growY: 0, endScale: 1.2, minTier: 0 },
        { role: 1, kind: 1, count: 1, rate: 4.5, spread: 0.2, life: [0.18,0.28], size: [0.018,0.03], sizeY: [0.24,0.38], speed: [6.2,8.0], ramp: [[0.45,0.85,1.3],[0.18,0.42,0.8],[0.05,0.11,0.26]], alpha: 0.5, erosion: 0.2, disturb: 0.06, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 1, drag: 0.35, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 1, count: 1, rate: 6, spread: 0.3, life: [0.28,0.44], size: [0.024,0.04], sizeY: [0.16,0.28], speed: [5.2,7.6], ramp: [[0.3,0.5,0.6],[0.14,0.26,0.42],[0.04,0.08,0.16]], alpha: 0.72, erosion: 0.2, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 2.2, drag: 0.5, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 10, count: 1, rate: 0.5, spread: 0.12, life: [0.32,0.5], size: [0.2,0.42], sizeY: [0.2,0.42], speed: [0.5,1.3], ramp: [[0.24,0.28,0.42],[0.12,0.14,0.24],[0.04,0.05,0.09]], alpha: 0.08, erosion: 0.45, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.2, drag: 1.3, growX: 0, growY: 0, endScale: 1.35, minTier: 1 },
        { role: 0, kind: 0, count: 1, rate: 60, spread: 0.14, life: [0.22,0.32], size: [0.17,0.25], sizeY: [0.17,0.25], speed: [16.0,22.0], ramp: [[0.5,1.3,2.15],[0.09,0.6,1.3],[0.02,0.2,0.6]], alpha: 0.46, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0.55, growY: 0.55, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 10, count: 1, rate: 28, spread: 0.18, life: [0.22,0.32], size: [0.15,0.23], sizeY: [0.15,0.23], speed: [14.0,19.0], ramp: [[0.5,1.3,2.15],[0.09,0.6,1.3],[0.02,0.2,0.6]], alpha: 0.27, erosion: 0.22, disturb: 0.38, fresnel: 0, distort: 0, mode: 0, flow: 1.8, gravity: 0, drag: 0.1, growX: 0.62, growY: 0.62, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 12, spread: 0.02, life: [0.04,0.07], size: [0.1,0.15], sizeY: [0.1,0.15], speed: [1.5,2.6], ramp: [[0.5,1.3,2.15],[0.09,0.6,1.3],[0.02,0.2,0.6]], alpha: 0.5, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: 0, drag: 0.3, growX: 0.8, growY: 0.8, endScale: 0.9, minTier: 0 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },
  'boost_jade_mist': {
    id: 'boost_jade_mist', slot: 'fxBoost', name: '云阙仙岚', en: 'JADE IMMORTAL MIST', rarity: 'epic',
    desc: '云阙仙岚自排气管弥漫，青玉薄雾中浮光点点。',
    swatch: ['#3dffc0', '#e8fff5'], achId: 'all_bikes_clear',
    fx: _makeBoostFx('boost_jade_mist', {
      style: 'jadeMist', shape: 'fluid', particleShape: 4,
      colors: { a: '#3dffc0', b: '#e8fff5', ember: '#a8ffe2' },
      rate: 72, speed: 7, spread: 1.8, size: [0.18, 0.32], length: [0.28, 0.44],
      drag: 3.2, grow: [1.0, 1.5], endScale: 2.0,
      emberRate: 0.22, emberSpeed: 8, alpha: 0.55, emis: 0.8,
      phases: { a: 0.08, i: 0.2, overshoot: 1.25 },
      layers: [
        { role: 1, kind: 10, count: 1, rate: 12, spread: 0.3, life: [0.3,0.44], size: [0.2,0.3], sizeY: [0.2,0.3], speed: [13.0,18.0], ramp: [[0.6,1.5,1.2],[0.2,1.0,0.75],[0.02,0.2,0.15]], alpha: 0.16, erosion: 0.36, disturb: 0.42, fresnel: 0, distort: 0, mode: 0, flow: 1.0, gravity: 0.2, drag: 0.18, growX: 0.5, growY: 0.5, endScale: 1.0, minTier: 1 },
        { role: 1, kind: 0, count: 1, rate: 6, spread: 0.3, life: [0.3,0.42], size: [0.12,0.18], sizeY: [0.12,0.18], speed: [14.0,19.0], ramp: [[0.6,1.5,1.2],[0.2,1.0,0.75],[0.02,0.2,0.15]], alpha: 0.20, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.2, gravity: 0, drag: 0.14, growX: 0.52, growY: 0.52, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 16, spread: 0.03, life: [0.11,0.17], size: [0.075,0.105], sizeY: [0.46,0.66], speed: [6.4,7.8], ramp: [[0.6,1.5,1.2],[0.2,1.0,0.75],[0.02,0.2,0.15]], alpha: 0.42, erosion: 0, disturb: 0.05, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0, growY: 0, endScale: 1.1, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 12, spread: 0.02, life: [0.07,0.11], size: [0.022,0.034], sizeY: [0.24,0.38], speed: [7.4,8.6], ramp: [[0.6,1.5,1.2],[0.2,1.0,0.75],[0.02,0.2,0.15]], alpha: 0.68, erosion: 0, disturb: 0.03, fresnel: 0, distort: 0, mode: 0, flow: 1.9, gravity: 0, drag: 0.08, growX: 0, growY: 0, endScale: 1.04, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 14, spread: 0.015, life: [0.05,0.08], size: [0.085,0.125], sizeY: [0.085,0.125], speed: [1.2,2.2], ramp: [[0.6,1.5,1.2],[0.2,1.0,0.75],[0.02,0.2,0.15]], alpha: 0.45, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 0, drag: 0.2, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 1, kind: 15, count: 1, rate: 12, spread: 0.05, life: [0.14,0.21], size: [0.09,0.13], sizeY: [0.5,0.72], speed: [5.8,7.0], ramp: [[0.6,1.5,1.2],[0.2,1.0,0.75],[0.02,0.2,0.15]], alpha: 0.24, erosion: 0, disturb: 0.07, fresnel: 0, distort: 0, mode: 0, flow: 1.15, gravity: 0, drag: 0.14, growX: 0, growY: 0, endScale: 1.2, minTier: 0 },
        { role: 1, kind: 1, count: 1, rate: 4.5, spread: 0.2, life: [0.18,0.28], size: [0.018,0.03], sizeY: [0.24,0.38], speed: [6.2,8.0], ramp: [[0.42,0.56,0.52],[0.28,0.44,0.4],[0.06,0.12,0.1]], alpha: 0.5, erosion: 0.2, disturb: 0.06, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 1, drag: 0.35, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 1, count: 1, rate: 6, spread: 0.3, life: [0.28,0.44], size: [0.024,0.04], sizeY: [0.16,0.28], speed: [5.2,7.6], ramp: [[0.42,0.56,0.52],[0.28,0.44,0.4],[0.06,0.12,0.1]], alpha: 0.78, erosion: 0.2, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 2.2, drag: 0.5, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 10, count: 1, rate: 0.5, spread: 0.12, life: [0.32,0.5], size: [0.2,0.42], sizeY: [0.2,0.42], speed: [0.5,1.3], ramp: [[0.42,0.56,0.52],[0.28,0.44,0.4],[0.06,0.12,0.1]], alpha: 0.08, erosion: 0.45, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.2, drag: 1.3, growX: 0, growY: 0, endScale: 1.35, minTier: 1 },
        { role: 0, kind: 0, count: 1, rate: 60, spread: 0.14, life: [0.22,0.32], size: [0.17,0.25], sizeY: [0.17,0.25], speed: [16.0,22.0], ramp: [[0.6,1.5,1.2],[0.2,1.0,0.75],[0.02,0.2,0.15]], alpha: 0.46, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0.55, growY: 0.55, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 10, count: 1, rate: 28, spread: 0.18, life: [0.22,0.32], size: [0.15,0.23], sizeY: [0.15,0.23], speed: [14.0,19.0], ramp: [[0.6,1.5,1.2],[0.2,1.0,0.75],[0.02,0.2,0.15]], alpha: 0.27, erosion: 0.22, disturb: 0.38, fresnel: 0, distort: 0, mode: 0, flow: 1.8, gravity: 0, drag: 0.1, growX: 0.62, growY: 0.62, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 12, spread: 0.02, life: [0.04,0.07], size: [0.1,0.15], sizeY: [0.1,0.15], speed: [1.5,2.6], ramp: [[0.6,1.5,1.2],[0.2,1.0,0.75],[0.02,0.2,0.15]], alpha: 0.5, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: 0, drag: 0.3, growX: 0.8, growY: 0.8, endScale: 0.9, minTier: 0 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },
  'boost_prism_nova': {
    id: 'boost_prism_nova', slot: 'fxBoost', name: '棱镜彩虹流光', en: 'PRISM NOVA', rarity: 'legendary',
    desc: '棱镜折射般的彩虹流光尾焰，色相随时间平滑流转。',
    swatch: ['#ff4fd8', '#24f0ff'], achId: 'grade_s_plus',
    fx: _makeBoostFx('boost_prism_nova', {
      style: 'prism', rainbow: true, shape: 'fluid',
      colors: { a: '#ff4fd8', b: '#24f0ff', ember: '#fff3a8' },
      rate: 98, speed: 9.5, spread: 2.5, size: [0.16, 0.30], length: [0.28, 0.46],
      endScale: 1.8, emberRate: 0.45, emberSpeed: 13,
      hueSpeed: 0.35, hueSpan: 0.16, hueOffset: 0.86, alpha: 0.9,
      phases: { a: 0.08, i: 0.2, overshoot: 1.25 },
      layers: [
        { role: 1, kind: 10, count: 1, rate: 12, spread: 0.3, life: [0.3,0.44], size: [0.2,0.3], sizeY: [0.2,0.3], speed: [13.0,18.0], ramp: [[1.8,1.8,2.0],[0.9,0.3,1.0],[0.15,0.05,0.25]], alpha: 0.16, erosion: 0.36, disturb: 0.42, fresnel: 0, distort: 0, mode: 0, flow: 1.0, gravity: 0.2, drag: 0.18, growX: 0.5, growY: 0.5, endScale: 1.0, minTier: 1 },
        { role: 1, kind: 0, count: 1, rate: 6, spread: 0.3, life: [0.3,0.42], size: [0.12,0.18], sizeY: [0.12,0.18], speed: [14.0,19.0], ramp: [[1.8,1.8,2.0],[0.9,0.3,1.0],[0.15,0.05,0.25]], alpha: 0.20, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.2, gravity: 0, drag: 0.14, growX: 0.52, growY: 0.52, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 16, spread: 0.03, life: [0.11,0.17], size: [0.075,0.105], sizeY: [0.46,0.66], speed: [6.4,7.8], ramp: [[1.8,1.8,2.0],[0.9,0.3,1.0],[0.15,0.05,0.25]], alpha: 0.42, erosion: 0, disturb: 0.05, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0, growY: 0, endScale: 1.1, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 12, spread: 0.02, life: [0.07,0.11], size: [0.022,0.034], sizeY: [0.24,0.38], speed: [7.4,8.6], ramp: [[1.8,1.8,2.0],[0.9,0.3,1.0],[0.15,0.05,0.25]], alpha: 0.68, erosion: 0, disturb: 0.03, fresnel: 0, distort: 0, mode: 0, flow: 1.9, gravity: 0, drag: 0.08, growX: 0, growY: 0, endScale: 1.04, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 14, spread: 0.015, life: [0.05,0.08], size: [0.085,0.125], sizeY: [0.085,0.125], speed: [1.2,2.2], ramp: [[1.8,1.8,2.0],[0.9,0.3,1.0],[0.15,0.05,0.25]], alpha: 0.45, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 0, drag: 0.2, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 1, kind: 15, count: 1, rate: 12, spread: 0.05, life: [0.14,0.21], size: [0.09,0.13], sizeY: [0.5,0.72], speed: [5.8,7.0], ramp: [[1.8,1.8,2.0],[0.9,0.3,1.0],[0.15,0.05,0.25]], alpha: 0.24, erosion: 0, disturb: 0.07, fresnel: 0, distort: 0, mode: 0, flow: 1.15, gravity: 0, drag: 0.14, growX: 0, growY: 0, endScale: 1.2, minTier: 0 },
        { role: 1, kind: 1, count: 1, rate: 4.5, spread: 0.2, life: [0.18,0.28], size: [0.018,0.03], sizeY: [0.24,0.38], speed: [6.2,8.0], ramp: [[0.5,0.46,0.56],[0.56,0.52,0.42],[0.15,0.15,0.2]], alpha: 0.5, erosion: 0.2, disturb: 0.06, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 1, drag: 0.35, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 1, count: 1, rate: 6, spread: 0.3, life: [0.28,0.44], size: [0.024,0.04], sizeY: [0.16,0.28], speed: [5.2,7.6], ramp: [[0.5,0.46,0.56],[0.56,0.52,0.42],[0.15,0.15,0.2]], alpha: 0.78, erosion: 0.2, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 2.2, drag: 0.5, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 10, count: 1, rate: 0.5, spread: 0.12, life: [0.32,0.5], size: [0.2,0.42], sizeY: [0.2,0.42], speed: [0.5,1.3], ramp: [[0.5,0.46,0.56],[0.56,0.52,0.42],[0.15,0.15,0.2]], alpha: 0.08, erosion: 0.45, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.2, drag: 1.3, growX: 0, growY: 0, endScale: 1.35, minTier: 1 },
        { role: 0, kind: 0, count: 1, rate: 60, spread: 0.14, life: [0.22,0.32], size: [0.17,0.25], sizeY: [0.17,0.25], speed: [16.0,22.0], ramp: [[1.8,1.8,2.0],[0.9,0.3,1.0],[0.15,0.05,0.25]], alpha: 0.46, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0.55, growY: 0.55, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 10, count: 1, rate: 28, spread: 0.18, life: [0.22,0.32], size: [0.15,0.23], sizeY: [0.15,0.23], speed: [14.0,19.0], ramp: [[1.8,1.8,2.0],[0.9,0.3,1.0],[0.15,0.05,0.25]], alpha: 0.27, erosion: 0.22, disturb: 0.38, fresnel: 0, distort: 0, mode: 0, flow: 1.8, gravity: 0, drag: 0.1, growX: 0.62, growY: 0.62, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 12, spread: 0.02, life: [0.04,0.07], size: [0.1,0.15], sizeY: [0.1,0.15], speed: [1.5,2.6], ramp: [[1.8,1.8,2.0],[0.9,0.3,1.0],[0.15,0.05,0.25]], alpha: 0.5, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: 0, drag: 0.3, growX: 0.8, growY: 0.8, endScale: 0.9, minTier: 0 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },
  'boost_hellfire': {
    id: 'boost_hellfire', slot: 'fxBoost', name: '炼狱黑炎', en: 'HELLFIRE', rarity: 'mythic',
    desc: '地狱限定 · 黑炎内芯裹挟赤金火舌，暗红核心灼烧出炼狱尾迹。',
    swatch: ['#ff2a1f', '#ffc23d'], achId: 'hell_first_clear', hellOnly: true,
    fx: _makeBoostFx('boost_hellfire', {
      style: 'hellfire', shape: 'fluid',
      colors: { a: '#2a0508', b: '#ffc23d', ember: '#ff5a1f' },
      rate: 64, speed: 9, spread: 1.8, size: [0.11, 0.21], length: [0.22, 0.38],
      drag: 2.4, grow: [0.8, 1.2], endScale: 1.55,
      emberRate: 0.24, emberSpeed: 11, flicker: 0.25, flickerSpeed: 13, alpha: 0.62, emis: 0.7,
      phases: { a: 0.08, i: 0.2, overshoot: 1.25 },
      layers: [
        { role: 1, kind: 10, count: 1, rate: 12, spread: 0.3, life: [0.3,0.44], size: [0.2,0.3], sizeY: [0.2,0.3], speed: [13.0,18.0], ramp: [[1.2,0.5,0.25],[0.45,0.03,0.04],[0.08,0.01,0.02]], alpha: 0.16, erosion: 0.36, disturb: 0.42, fresnel: 0, distort: 0, mode: 0, flow: 1.0, gravity: 0.2, drag: 0.18, growX: 0.5, growY: 0.5, endScale: 1.0, minTier: 1 },
        { role: 1, kind: 0, count: 1, rate: 6, spread: 0.3, life: [0.3,0.42], size: [0.12,0.18], sizeY: [0.12,0.18], speed: [14.0,19.0], ramp: [[1.2,0.5,0.25],[0.45,0.03,0.04],[0.08,0.01,0.02]], alpha: 0.20, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.2, gravity: 0, drag: 0.14, growX: 0.52, growY: 0.52, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 16, spread: 0.03, life: [0.11,0.17], size: [0.075,0.105], sizeY: [0.46,0.66], speed: [6.4,7.8], ramp: [[1.2,0.5,0.25],[0.45,0.03,0.04],[0.08,0.01,0.02]], alpha: 0.42, erosion: 0, disturb: 0.05, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0, growY: 0, endScale: 1.1, minTier: 0 },
        { role: 0, kind: 15, count: 1, rate: 12, spread: 0.02, life: [0.07,0.11], size: [0.022,0.034], sizeY: [0.24,0.38], speed: [7.4,8.6], ramp: [[1.2,0.5,0.25],[0.45,0.03,0.04],[0.08,0.01,0.02]], alpha: 0.68, erosion: 0, disturb: 0.03, fresnel: 0, distort: 0, mode: 0, flow: 1.9, gravity: 0, drag: 0.08, growX: 0, growY: 0, endScale: 1.04, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 14, spread: 0.015, life: [0.05,0.08], size: [0.085,0.125], sizeY: [0.085,0.125], speed: [1.2,2.2], ramp: [[1.2,0.5,0.25],[0.45,0.03,0.04],[0.08,0.01,0.02]], alpha: 0.45, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 0, drag: 0.2, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 1, kind: 15, count: 1, rate: 12, spread: 0.05, life: [0.14,0.21], size: [0.09,0.13], sizeY: [0.5,0.72], speed: [5.8,7.0], ramp: [[1.2,0.5,0.25],[0.45,0.03,0.04],[0.08,0.01,0.02]], alpha: 0.24, erosion: 0, disturb: 0.07, fresnel: 0, distort: 0, mode: 0, flow: 1.15, gravity: 0, drag: 0.14, growX: 0, growY: 0, endScale: 1.2, minTier: 0 },
        { role: 1, kind: 1, count: 1, rate: 4.5, spread: 0.2, life: [0.18,0.28], size: [0.018,0.03], sizeY: [0.24,0.38], speed: [6.2,8.0], ramp: [[0.58,0.36,0.2],[0.44,0.24,0.12],[0.18,0.06,0.03]], alpha: 0.5, erosion: 0.2, disturb: 0.06, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 1, drag: 0.35, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 1, count: 1, rate: 6, spread: 0.3, life: [0.28,0.44], size: [0.024,0.04], sizeY: [0.16,0.28], speed: [5.2,7.6], ramp: [[0.58,0.36,0.2],[0.44,0.24,0.12],[0.18,0.06,0.03]], alpha: 0.78, erosion: 0.2, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 2.2, drag: 0.5, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 10, count: 1, rate: 0.5, spread: 0.12, life: [0.32,0.5], size: [0.2,0.42], sizeY: [0.2,0.42], speed: [0.5,1.3], ramp: [[0.58,0.36,0.2],[0.44,0.24,0.12],[0.18,0.06,0.03]], alpha: 0.08, erosion: 0.45, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.2, drag: 1.3, growX: 0, growY: 0, endScale: 1.35, minTier: 1 },
        { role: 0, kind: 0, count: 1, rate: 60, spread: 0.14, life: [0.22,0.32], size: [0.17,0.25], sizeY: [0.17,0.25], speed: [16.0,22.0], ramp: [[1.2,0.5,0.25],[0.45,0.03,0.04],[0.08,0.01,0.02]], alpha: 0.46, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 1.5, gravity: 0, drag: 0.1, growX: 0.55, growY: 0.55, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 10, count: 1, rate: 28, spread: 0.18, life: [0.22,0.32], size: [0.15,0.23], sizeY: [0.15,0.23], speed: [14.0,19.0], ramp: [[1.2,0.5,0.25],[0.45,0.03,0.04],[0.08,0.01,0.02]], alpha: 0.27, erosion: 0.22, disturb: 0.38, fresnel: 0, distort: 0, mode: 0, flow: 1.8, gravity: 0, drag: 0.1, growX: 0.62, growY: 0.62, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 0, count: 1, rate: 12, spread: 0.02, life: [0.04,0.07], size: [0.1,0.15], sizeY: [0.1,0.15], speed: [1.5,2.6], ramp: [[1.2,0.5,0.25],[0.45,0.03,0.04],[0.08,0.01,0.02]], alpha: 0.5, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: 0, drag: 0.3, growX: 0.8, growY: 0.8, endScale: 0.9, minTier: 0 },
      ],
      feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
    }),
  },

  // ---- combat FX unlockables ----------------------------------------------
  'combat_thunder': {
    id: 'combat_thunder', slot: 'fxCombat', name: '雷暴崩碎', en: 'THUNDER SHATTER', rarity: 'epic',
    desc: '命中瞬间炸开蓝白雷暴，电弧撕裂并崩碎敌方护甲。',
    swatch: ['#6fc3ff', '#e8fbff'], achId: 'parry_3_run',
    fx: _makeCombatFx('combat_thunder', {
      style: 'thunder', shape: 'sharp',
      colors: { a: '#5ec8ff', b: '#f2fbff', c: '#9b6bff' },
      sparkCount: 22, sparkCountKick: 34, sparkSpeed: 15, sparkSpeedKick: 19,
      glowSize: 1.5, glowSizeKick: 2.0, ringSize: 0.75, ringGrow: 15, ringGrowKick: 22,
      burstCount: 10, burstSpeed: 12, arcs: 3, flash: 1.15, chroma: 1.15, screenKick: 1.1,
      phases: { a: 0.09, i: 0.31, overshoot: 1.24 },
      layers: [
        { role: 0, kind: 3, count: 2, life: [0.06, 0.10], size: [0.7, 1.2], sizeY: [0.7, 1.2], speed: [0, 1.5], ramp: [[1.9, 1.95, 2.0], [0.37, 0.78, 1.0], [0.2, 0.25, 0.45]], alpha: 1, erosion: 0, disturb: 0, fresnel: 0, distort: 0.35, mode: 0, flow: 0.3, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 2, count: 1, life: [0.07, 0.11], size: [0.5, 0.7], sizeY: [0.5, 0.7], speed: [0, 0], ramp: [[1.9, 1.95, 2.0], [0.37, 0.78, 1.0], [0.2, 0.25, 0.45]], alpha: 0.95, erosion: 0, disturb: 0, fresnel: 0, distort: 0.25, mode: 0, flow: 0, gravity: 0, drag: 0, growX: 18, growY: 18, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 9, count: 14, life: [0.14, 0.34], size: [0.05, 0.07], sizeY: [0.9, 1.5], speed: [10, 16], ramp: [[1.0, 1.25, 1.35], [0.37, 0.78, 1.0], [0.16, 0.14, 0.35]], alpha: 1, erosion: 0.35, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.45, gravity: 8, drag: 1.2, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 4, count: 4, life: [0.35, 0.62], size: [0.09, 0.14], sizeY: [0.09, 0.14], speed: [2.5, 5.5], ramp: [[0.38, 0.32, 0.58], [0.24, 0.2, 0.42], [0.06, 0.05, 0.1]], alpha: 0.72, erosion: 0.55, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 10, drag: 1.1, growX: 0, growY: 0, endScale: 0.95, minTier: 0 },
        { role: 2, kind: 10, count: 2, life: [0.35, 0.65], size: [0.35, 0.9], sizeY: [0.35, 0.9], speed: [0.6, 1.6], ramp: [[0.28, 0.32, 0.4], [0.15, 0.18, 0.24], [0.05, 0.06, 0.09]], alpha: 0.2, erosion: 0.55, disturb: 0.22, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.1, minTier: 1 },
      ],
      feedback: { hitstop: 0.05, slowMo: 0, shake: 0.44, camKick: 0.26, flash: 0.18, chroma: 0.32, light: [6.5, 2.1, 0.12], lightColor: [0.5, 0.8, 1.0] },
    }),
  },
  'combat_crimson_lotus': {
    id: 'combat_crimson_lotus', slot: 'fxCombat', name: '赤焰莲爆', en: 'CRIMSON LOTUS BURST', rarity: 'epic',
    desc: '赤焰如莲瓣层层绽放，命中时卷起灼热红莲业火。',
    swatch: ['#ff3b2f', '#ffb03d'], achId: 'career_takedowns_30',
    fx: _makeCombatFx('combat_crimson_lotus', {
      style: 'lotus', shape: 'fluid',
      colors: { a: '#ff3b2f', b: '#ffb03d', c: '#ff4f8a' },
      sparkCount: 18, sparkCountKick: 28, sparkSpeed: 13, sparkSpeedKick: 17,
      glowSize: 1.45, glowSizeKick: 1.95, ringSize: 0.72, ringGrow: 15, ringGrowKick: 21,
      ringCount: 2, ring2Size: 0.5, ring2Grow: 12,
      burstCount: 12, burstSpeed: 11, petals: 5, flash: 1.1,
      phases: { a: 0.09, i: 0.3, overshoot: 1.26 },
      layers: [
        { role: 0, kind: 3, count: 1, life: [0.06, 0.10], size: [0.65, 1.15], sizeY: [0.65, 1.15], speed: [0, 1.5], ramp: [[1.9, 1.85, 1.8], [1.0, 0.5, 0.25], [0.35, 0.1, 0.12]], alpha: 1, erosion: 0, disturb: 0, fresnel: 0, distort: 0.3, mode: 0, flow: 0.3, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 2, count: 2, life: [0.08, 0.14], size: [0.45, 0.7], sizeY: [0.45, 0.7], speed: [0, 0], ramp: [[1.9, 1.85, 1.8], [1.0, 0.5, 0.25], [0.35, 0.1, 0.12]], alpha: 0.92, erosion: 0, disturb: 0, fresnel: 0, distort: 0.2, mode: 0, flow: 0, gravity: 0, drag: 0, growX: 14, growY: 14, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 8, count: 12, life: [0.2, 0.42], size: [0.14, 0.24], sizeY: [0.3, 0.55], speed: [7, 12], ramp: [[1.3, 0.85, 0.45], [1.0, 0.28, 0.2], [0.32, 0.08, 0.12]], alpha: 0.92, erosion: 0.3, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 5, drag: 1.9, growX: 0, growY: 0, endScale: 0.7, minTier: 0 },
        { role: 2, kind: 8, count: 3, life: [0.35, 0.6], size: [0.06, 0.1], sizeY: [0.12, 0.22], speed: [2, 5], ramp: [[0.5, 0.3, 0.35], [0.28, 0.14, 0.22], [0.07, 0.04, 0.06]], alpha: 0.6, erosion: 0.5, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.1, gravity: 5, drag: 1.4, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 2, kind: 10, count: 2, life: [0.35, 0.65], size: [0.35, 0.9], sizeY: [0.35, 0.9], speed: [0.6, 1.6], ramp: [[0.32, 0.22, 0.24], [0.18, 0.12, 0.14], [0.06, 0.04, 0.06]], alpha: 0.2, erosion: 0.55, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.1, minTier: 1 },
      ],
      feedback: { hitstop: 0.05, slowMo: 0, shake: 0.42, camKick: 0.24, flash: 0.17, chroma: 0.3, light: [5.5, 1.9, 0.1], lightColor: [1.0, 0.55, 0.32] },
    }),
  },
  'combat_golden_stamp': {
    id: 'combat_golden_stamp', slot: 'fxCombat', name: '碎金星爆', en: 'GOLDEN STAR BURST', rarity: 'epic',
    desc: '碎金星爆四散飞溅，每一击都如金印砸落、星屑迸射。',
    swatch: ['#ffc23d', '#fff3c4'], achId: 'career_hits_150',
    fx: _makeCombatFx('combat_golden_stamp', {
      style: 'goldStamp', shape: 'sharp',
      colors: { a: '#ffc23d', b: '#fff3c4', c: '#ff8a2a' },
      sparkCount: 18, sparkCountKick: 28, sparkSpeed: 13.5, sparkSpeedKick: 17,
      sparkLen: 1.35, glowSize: 1.4, glowSizeKick: 1.9, ringSize: 0.7, ringGrow: 14, ringGrowKick: 20,
      burstCount: 12, burstSpeed: 12, shards: 6, flash: 1.1,
      phases: { a: 0.09375, i: 0.3125, overshoot: 1.28 },
      layers: [
        { role: 0, kind: 3, count: 2, life: [0.07, 0.11], size: [0.75, 1.25], sizeY: [0.75, 1.25], speed: [0, 2], ramp: [[1.95, 1.9, 1.75], [1.0, 0.76, 0.24], [0.35, 0.14, 0.04]], alpha: 1, erosion: 0, disturb: 0, fresnel: 0, distort: 0.35, mode: 0, flow: 0.35, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 2, count: 1, life: [0.07, 0.11], size: [0.55, 0.8], sizeY: [0.55, 0.8], speed: [0, 0], ramp: [[1.95, 1.9, 1.75], [1.0, 0.76, 0.24], [0.35, 0.14, 0.04]], alpha: 0.95, erosion: 0, disturb: 0, fresnel: 0, distort: 0.25, mode: 0, flow: 0, gravity: 0, drag: 0, growX: 18, growY: 18, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 3, count: 14, life: [0.16, 0.36], size: [0.08, 0.13], sizeY: [0.8, 1.4], speed: [10, 16], ramp: [[1.35, 1.25, 0.9], [1.0, 0.76, 0.24], [0.28, 0.12, 0.05]], alpha: 1, erosion: 0.3, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 6, drag: 1.4, growX: 0, growY: 0, endScale: 0.85, minTier: 0 },
        { role: 2, kind: 4, count: 4, life: [0.35, 0.62], size: [0.09, 0.14], sizeY: [0.09, 0.14], speed: [2.5, 5.5], ramp: [[0.48, 0.38, 0.24], [0.28, 0.2, 0.1], [0.07, 0.05, 0.04]], alpha: 0.72, erosion: 0.55, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 10, drag: 1.1, growX: 0, growY: 0, endScale: 0.95, minTier: 0 },
        { role: 2, kind: 10, count: 2, life: [0.35, 0.65], size: [0.35, 0.9], sizeY: [0.35, 0.9], speed: [0.6, 1.6], ramp: [[0.34, 0.3, 0.24], [0.18, 0.16, 0.12], [0.06, 0.05, 0.05]], alpha: 0.2, erosion: 0.55, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.1, minTier: 1 },
      ],
      feedback: { hitstop: 0.05, slowMo: 0, shake: 0.4, camKick: 0.23, flash: 0.17, chroma: 0.3, light: [6, 2.0, 0.11], lightColor: [1.0, 0.82, 0.42] },
    }),
  },
  'combat_abyss_tide': {
    id: 'combat_abyss_tide', slot: 'fxCombat', name: '幽潮漩涡', en: 'ABYSS MAELSTROM', rarity: 'legendary',
    desc: '幽潮漩涡自命中点卷起，青蓝潮光将对手拖入深渊暗流。',
    swatch: ['#38ffd0', '#2f6cff'], achId: 'secret_parry_ko',
    fx: _makeCombatFx('combat_abyss_tide', {
      style: 'abyssTide', shape: 'fluid',
      colors: { a: '#38ffd0', b: '#c8fff6', c: '#2f6cff' },
      sparkCount: 20, sparkCountKick: 30, sparkSpeed: 13, sparkSpeedKick: 17,
      glowSize: 1.5, glowSizeKick: 2.0, ringSize: 0.8, ringGrow: 18, ringGrowKick: 25, ringLife: 0.34,
      ringCount: 2, ring2Size: 0.55, ring2Grow: 14,
      burstCount: 9, burstSpeed: 11, smokeCount: 5, smokeSize: 1.0,
      swirl: true, flash: 1.1, chroma: 1.15,
      phases: { a: 0.09, i: 0.3, overshoot: 1.24 },
      layers: [
        { role: 0, kind: 3, count: 1, life: [0.06, 0.1], size: [0.65, 1.15], sizeY: [0.65, 1.15], speed: [0, 1.5], ramp: [[1.75, 1.95, 1.9], [0.22, 1.0, 0.82], [0.06, 0.2, 0.42]], alpha: 1, erosion: 0, disturb: 0, fresnel: 0, distort: 0.35, mode: 0, flow: 0.3, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 2, count: 2, life: [0.09, 0.16], size: [0.5, 0.8], sizeY: [0.5, 0.8], speed: [0, 0], ramp: [[1.75, 1.95, 1.9], [0.22, 1.0, 0.82], [0.06, 0.2, 0.42]], alpha: 0.92, erosion: 0, disturb: 0, fresnel: 0, distort: 0.25, mode: 0, flow: 0, gravity: 0, drag: 0, growX: 18, growY: 18, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 6, count: 12, life: [0.18, 0.38], size: [0.1, 0.18], sizeY: [0.7, 1.3], speed: [9, 15], ramp: [[1.0, 1.3, 1.35], [0.22, 1.0, 0.82], [0.12, 0.25, 0.55]], alpha: 0.92, erosion: 0.3, disturb: 0.25, fresnel: 0, distort: 0, mode: 0, flow: 0.6, gravity: 2.2, drag: 1.1, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 11, count: 4, life: [0.35, 0.6], size: [0.08, 0.14], sizeY: [0.08, 0.14], speed: [2, 4.5], ramp: [[0.35, 0.5, 0.55], [0.2, 0.4, 0.45], [0.06, 0.1, 0.14]], alpha: 0.6, erosion: 0.35, disturb: 0.2, fresnel: 0.6, distort: 0, mode: 0, flow: 0.2, gravity: 2.2, drag: 1.1, growX: 0, growY: 0, endScale: 1.1, minTier: 0 },
        { role: 2, kind: 10, count: 3, life: [0.35, 0.65], size: [0.35, 0.9], sizeY: [0.35, 0.9], speed: [0.6, 1.6], ramp: [[0.24, 0.34, 0.38], [0.12, 0.22, 0.26], [0.04, 0.07, 0.1]], alpha: 0.22, erosion: 0.55, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.1, minTier: 1 },
      ],
      feedback: { hitstop: 0.05, slowMo: 0, shake: 0.42, camKick: 0.24, flash: 0.18, chroma: 0.32, light: [6, 2.0, 0.11], lightColor: [0.35, 0.95, 0.82] },
    }),
  },
  'combat_hell_shatter': {
    id: 'combat_hell_shatter', slot: 'fxCombat', name: '天崩狱灭', en: 'HELL SHATTER', rarity: 'mythic',
    desc: '地狱限定 · 天崩狱灭，黑红冲击波与黄金熔岩碎片将一切碾碎。',
    swatch: ['#ff2a1f', '#ffc23d'], achId: 'hell_combat_master', hellOnly: true,
    fx: _makeCombatFx('combat_hell_shatter', {
      style: 'hellShatter', shape: 'broken',
      colors: { a: '#ff2a1f', b: '#ffc23d', c: '#7a0b12' },
      sparkCount: 18, sparkCountKick: 26, sparkSpeed: 13, sparkSpeedKick: 16,
      glowSize: 1.1, glowSizeKick: 1.45, glowAlpha: 0.62,
      ringSize: 0.62, ringGrow: 15, ringGrowKick: 21, ringLife: 0.28,
      ringCount: 2, ring2Size: 0.42, ring2Grow: 12,
      burstCount: 10, burstSpeed: 11, burstLife: 0.48,
      smokeCount: 4, smokeSize: 0.9, smokeSpeed: 3,
      shards: 6, arcs: 1, screenKick: 0.85, flash: 0.82, chroma: 0.75,
      phases: { a: 0.095238, i: 0.309524, overshoot: 1.32 },
      layers: [
        { role: 0, kind: 3, count: 2, life: [0.07, 0.11], size: [0.8, 1.35], sizeY: [0.8, 1.35], speed: [0, 2], ramp: [[1.9, 1.7, 1.45], [1.0, 0.4, 0.14], [0.28, 0.05, 0.04]], alpha: 1, erosion: 0, disturb: 0, fresnel: 0, distort: 0.4, mode: 0, flow: 0.35, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 0, kind: 2, count: 2, life: [0.07, 0.11], size: [0.55, 0.8], sizeY: [0.55, 0.8], speed: [0, 0], ramp: [[1.9, 1.7, 1.45], [1.0, 0.4, 0.14], [0.28, 0.05, 0.04]], alpha: 0.95, erosion: 0, disturb: 0, fresnel: 0, distort: 0.3, mode: 0, flow: 0, gravity: 0, drag: 0, growX: 19, growY: 19, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 9, count: 12, life: [0.14, 0.34], size: [0.05, 0.07], sizeY: [0.9, 1.5], speed: [10, 16], ramp: [[1.3, 0.95, 0.35], [1.0, 0.45, 0.14], [0.25, 0.06, 0.05]], alpha: 1, erosion: 0.35, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.45, gravity: 8, drag: 1.2, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 1, count: 6, life: [0.16, 0.36], size: [0.055, 0.08], sizeY: [1.0, 1.6], speed: [12, 18], ramp: [[1.25, 0.8, 0.3], [1.0, 0.36, 0.12], [0.2, 0.05, 0.04]], alpha: 1, erosion: 0.4, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.45, gravity: 7, drag: 1.1, growX: 0, growY: 0, endScale: 1.0, minTier: 0 },
        { role: 2, kind: 4, count: 6, life: [0.38, 0.7], size: [0.1, 0.16], sizeY: [0.1, 0.16], speed: [3, 6.5], ramp: [[0.42, 0.22, 0.16], [0.24, 0.1, 0.08], [0.06, 0.03, 0.03]], alpha: 0.78, erosion: 0.58, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 10, drag: 1.1, growX: 0, growY: 0, endScale: 0.95, minTier: 0 },
        { role: 2, kind: 10, count: 4, life: [0.4, 0.75], size: [0.4, 1.0], sizeY: [0.4, 1.0], speed: [0.7, 1.9], ramp: [[0.3, 0.16, 0.12], [0.16, 0.08, 0.06], [0.05, 0.03, 0.03]], alpha: 0.24, erosion: 0.58, disturb: 0.22, fresnel: 0, distort: 0, mode: 1, flow: 0.18, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.12, minTier: 1 },
      ],
      feedback: { hitstop: 0.075, slowMo: 0, shake: 0.47, camKick: 0.3, flash: 0.2, chroma: 0.32, light: [6.4, 2.3, 0.12], lightColor: [1.0, 0.52, 0.22] },
    }),
  },

  // ---- overdrive aura FX unlockables --------------------------------------
  'aura_cyber_matrix': {
    id: 'aura_cyber_matrix', slot: 'fxAura', name: '矩阵脉冲环', en: 'MATRIX PULSE RING', rarity: 'epic',
    desc: '矩阵脉冲环在暴走时层层扩散，青蓝数据流环绕车身。',
    swatch: ['#24f0ff', '#5affb0'], achId: 'overdrive_2_run',
    fx: _makeAuraFx('aura_cyber_matrix', {
      style: 'matrix',
      colors: { a: '#1ff0ff', b: '#7affb8', c: '#35a0ff' },
      emberRate: 13, emberSize: [0.07, 0.12], emberSizeB: [0.15, 0.23],
      emberSpeed: [2.6, 5.0], rise: 2.6,
      ringSize: 2.2, ringGrow: 30, ringLife: 0.5, ringPulses: 2, pulseRate: 2.8,
      burstCount: 14, burstSpeed: 12, orbitCount: 4, wave: 2.5,
      glowSize: 1.1, glowAlpha: 0.45, screenKick: 0.9,
      phases: { a: 0.14, i: 0.34, overshoot: 1.24 },
      layers: [
        { role: 0, kind: 2, count: 1, rate: 0.833333, activationCount: 3, life: [0.48, 0.56], size: [1.45, 1.55], sizeY: [1.45, 1.55], speed: [0, 0], ramp: [[1.2, 1.95, 2.0], [0.25, 0.9, 0.95], [0.06, 0.22, 0.35]], alpha: 0.9, erosion: 0.3, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: 0, drag: 0, growX: 24, growY: 24, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 3, count: 4, rate: 10, activationCount: 4, life: [0.26, 0.44], size: [0.11, 0.18], sizeY: [0.11, 0.18], speed: [2.2, 3.0], ramp: [[0.85, 1.25, 1.35], [0.3, 0.85, 0.9], [0.06, 0.18, 0.25]], alpha: 0.88, erosion: 0.25, disturb: 0.2, fresnel: 0.15, distort: 0, mode: 0, flow: 0.6, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 1.0, minTier: 1 },
        { role: 1, kind: 5, count: 1, rate: 14, activationCount: 8, life: [0.3, 0.48], size: [0.11, 0.17], sizeY: [0.24, 0.34], speed: [1.5, 3.0], ramp: [[0.85, 1.25, 1.35], [0.3, 0.85, 0.9], [0.06, 0.18, 0.25]], alpha: 0.82, erosion: 0.2, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: -1.0, drag: 1.0, growX: 0, growY: 0, endScale: 1.15, minTier: 1 },
        { role: 1, kind: 1, count: 1, rate: 12, activationCount: 6, life: [0.34, 0.52], size: [0.05, 0.08], sizeY: [1.2, 2.0], speed: [1.5, 3.0], ramp: [[0.85, 1.25, 1.35], [0.3, 0.85, 0.9], [0.06, 0.18, 0.25]], alpha: 0.72, erosion: 0.25, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: -2.0, drag: 1.1, growX: 0, growY: 0, endScale: 1.15, minTier: 1 },
        { role: 2, kind: 5, count: 1, rate: 14, activationCount: 6, life: [0.3, 0.48], size: [0.07, 0.12], sizeY: [0.14, 0.22], speed: [1.0, 2.4], ramp: [[0.42, 0.54, 0.6], [0.24, 0.32, 0.4], [0.08, 0.1, 0.14]], alpha: 0.66, erosion: 0.3, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: -1.4, drag: 1.2, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 2, kind: 10, count: 2, rate: 1.666667, activationCount: 2, life: [0.3, 0.5], size: [0.25, 0.55], sizeY: [0.25, 0.55], speed: [0.5, 1.2], ramp: [[0.22, 0.3, 0.34], [0.11, 0.15, 0.18], [0.03, 0.04, 0.05]], alpha: 0.14, erosion: 0.45, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.3, minTier: 1 },
      ],
      feedback: { hitstop: 0, slowMo: 0.35, shake: 0.42, camKick: 0.12, flash: 0.16, chroma: 0.55, light: [8.5, 2.1, 0.2], lightColor: [0.2, 0.94, 0.86] },
    }),
  },
  'aura_solar_flare': {
    id: 'aura_solar_flare', slot: 'fxAura', name: '赤阳神光', en: 'SOLAR FLARE', rarity: 'legendary',
    desc: '赤阳神光自车体绽放，金白曜斑与日珥烈焰灼目逼人。',
    swatch: ['#ffc23d', '#fff3c4'], achId: 'secret_clutch_win',
    fx: _makeAuraFx('aura_solar_flare', {
      style: 'solarFlare',
      colors: { a: '#ffc23d', b: '#fff3c4', c: '#ff5a1f' },
      emberRate: 13, emberSize: [0.07, 0.13], emberSizeB: [0.16, 0.26],
      emberSpeed: [2.6, 5.0], rise: 2.6,
      ringSize: 2.3, ringGrow: 30, ringLife: 0.55, ringAlpha: 0.58, ringPulses: 2, pulseRate: 2.4,
      burstCount: 16, burstSpeed: 12, burstLife: 0.65,
      glowSize: 1.25, glowAlpha: 0.5, pillars: 2, screenKick: 0.9,
      phases: { a: 0.15, i: 0.38, overshoot: 1.3 },
      layers: [
        { role: 0, kind: 2, count: 1, rate: 0.833333, activationCount: 3, life: [0.48, 0.58], size: [1.45, 1.55], sizeY: [1.45, 1.55], speed: [0, 0], ramp: [[2.0, 1.55, 0.9], [1.2, 0.65, 0.18], [0.32, 0.1, 0.04]], alpha: 0.9, erosion: 0.3, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: 0, drag: 0, growX: 26, growY: 26, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 3, count: 4, rate: 10, activationCount: 4, life: [0.26, 0.44], size: [0.11, 0.18], sizeY: [0.11, 0.18], speed: [2.2, 3.0], ramp: [[1.35, 1.1, 0.55], [1.0, 0.68, 0.24], [0.24, 0.1, 0.04]], alpha: 0.9, erosion: 0.25, disturb: 0.2, fresnel: 0.15, distort: 0, mode: 0, flow: 0.6, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 1.0, minTier: 1 },
        { role: 1, kind: 5, count: 1, rate: 14, activationCount: 8, life: [0.3, 0.48], size: [0.11, 0.17], sizeY: [0.24, 0.34], speed: [1.5, 3.0], ramp: [[1.35, 1.1, 0.55], [1.0, 0.68, 0.24], [0.24, 0.1, 0.04]], alpha: 0.84, erosion: 0.2, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: -1.0, drag: 1.0, growX: 0, growY: 0, endScale: 1.15, minTier: 1 },
        { role: 1, kind: 1, count: 1, rate: 12, activationCount: 6, life: [0.34, 0.52], size: [0.05, 0.08], sizeY: [1.2, 2.0], speed: [1.5, 3.0], ramp: [[1.35, 1.1, 0.55], [1.0, 0.68, 0.24], [0.24, 0.1, 0.04]], alpha: 0.74, erosion: 0.25, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: -2.0, drag: 1.1, growX: 0, growY: 0, endScale: 1.15, minTier: 1 },
        { role: 2, kind: 5, count: 1, rate: 14, activationCount: 6, life: [0.3, 0.48], size: [0.07, 0.12], sizeY: [0.14, 0.22], speed: [1.0, 2.4], ramp: [[0.58, 0.44, 0.26], [0.36, 0.24, 0.12], [0.08, 0.05, 0.03]], alpha: 0.68, erosion: 0.3, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: -1.4, drag: 1.2, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 2, kind: 10, count: 2, rate: 1.666667, activationCount: 2, life: [0.3, 0.5], size: [0.25, 0.55], sizeY: [0.25, 0.55], speed: [0.5, 1.2], ramp: [[0.28, 0.2, 0.14], [0.14, 0.1, 0.07], [0.04, 0.03, 0.02]], alpha: 0.16, erosion: 0.45, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.3, minTier: 1 },
      ],
      feedback: { hitstop: 0, slowMo: 0.35, shake: 0.46, camKick: 0.14, flash: 0.2, chroma: 0.55, light: [9.5, 2.4, 0.24], lightColor: [1.0, 0.68, 0.25] },
    }),
  },
  'aura_phantom_mist': {
    id: 'aura_phantom_mist', slot: 'fxAura', name: '归墟幽焰', en: 'PHANTOM MIST', rarity: 'legendary',
    desc: '归墟幽焰化作青紫薄雾，幽灵般的冷焰在车身四周升腾。',
    swatch: ['#4fffd0', '#8a6cff'], achId: 'collector_15',
    fx: _makeAuraFx('aura_phantom_mist', {
      style: 'phantomMist', shape: 4,
      colors: { a: '#2dffc8', b: '#a8c8ff', c: '#8a6cff' },
      emberRate: 18, emberSize: [0.12, 0.20], emberSizeB: [0.28, 0.42],
      emberSpeed: [1.8, 4.0], emberLife: [0.45, 0.8], rise: 1.8,
      ringSize: 2.8, ringGrow: 36, ringLife: 0.7, ringPulses: 2, pulseRate: 2.2,
      burstCount: 18, burstSpeed: 12, smokeCount: 4,
      secondary: true, orbitCount: 5, glowSize: 1.6, glowAlpha: 0.55, screenKick: 1.05,
      phases: { a: 0.16, i: 0.36, overshoot: 1.22 },
      layers: [
        { role: 0, kind: 2, count: 1, rate: 0.833333, activationCount: 3, life: [0.52, 0.6], size: [1.5, 1.6], sizeY: [1.5, 1.6], speed: [0, 0], ramp: [[1.1, 1.9, 2.0], [0.35, 0.95, 0.95], [0.08, 0.2, 0.3]], alpha: 0.88, erosion: 0.35, disturb: 0.14, fresnel: 0, distort: 0, mode: 0, flow: 0.55, gravity: 0, drag: 0, growX: 26, growY: 26, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 3, count: 4, rate: 10, activationCount: 4, life: [0.28, 0.46], size: [0.11, 0.18], sizeY: [0.11, 0.18], speed: [2.0, 2.8], ramp: [[0.72, 1.28, 1.35], [0.5, 0.72, 1.1], [0.12, 0.16, 0.3]], alpha: 0.86, erosion: 0.25, disturb: 0.2, fresnel: 0.15, distort: 0, mode: 0, flow: 0.5, gravity: 0, drag: 0.9, growX: 0, growY: 0, endScale: 1.0, minTier: 1 },
        { role: 1, kind: 4, count: 1, rate: 12, activationCount: 6, life: [0.38, 0.6], size: [0.14, 0.22], sizeY: [0.18, 0.28], speed: [1.2, 2.6], ramp: [[0.72, 1.28, 1.35], [0.5, 0.72, 1.1], [0.12, 0.16, 0.3]], alpha: 0.6, erosion: 0.35, disturb: 0.25, fresnel: 0, distort: 0, mode: 0, flow: 0.3, gravity: -0.6, drag: 2.0, growX: 0, growY: 0, endScale: 1.6, minTier: 1 },
        { role: 1, kind: 1, count: 1, rate: 10, activationCount: 4, life: [0.34, 0.52], size: [0.05, 0.08], sizeY: [1.2, 2.0], speed: [1.4, 2.8], ramp: [[0.72, 1.28, 1.35], [0.5, 0.72, 1.1], [0.12, 0.16, 0.3]], alpha: 0.6, erosion: 0.25, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: -1.6, drag: 1.2, growX: 0, growY: 0, endScale: 1.15, minTier: 1 },
        { role: 2, kind: 11, count: 1, rate: 8, activationCount: 4, life: [0.5, 0.8], size: [0.06, 0.1], sizeY: [0.06, 0.1], speed: [1.0, 2.0], ramp: [[0.42, 0.56, 0.6], [0.25, 0.32, 0.44], [0.08, 0.1, 0.18]], alpha: 0.5, erosion: 0.3, disturb: 0.2, fresnel: 0.7, distort: 0, mode: 0, flow: 0.2, gravity: -0.4, drag: 1.5, growX: 0, growY: 0, endScale: 1.2, minTier: 0 },
        { role: 2, kind: 10, count: 2, rate: 1.666667, activationCount: 2, life: [0.34, 0.56], size: [0.26, 0.56], sizeY: [0.26, 0.56], speed: [0.5, 1.2], ramp: [[0.22, 0.3, 0.32], [0.11, 0.15, 0.18], [0.03, 0.05, 0.06]], alpha: 0.16, erosion: 0.45, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.35, minTier: 1 },
      ],
      feedback: { hitstop: 0, slowMo: 0.35, shake: 0.38, camKick: 0.1, flash: 0.14, chroma: 0.5, light: [8.2, 2.0, 0.2], lightColor: [0.32, 0.85, 0.9] },
    }),
  },
  'aura_hell_domain': {
    id: 'aura_hell_domain', slot: 'fxAura', name: '业火领域', en: 'HELL DOMAIN', rarity: 'mythic',
    desc: '地狱限定 · 业火领域展开，赤金火柱与暗红法环将赛道化为炼狱。',
    swatch: ['#ff2a1f', '#ffc23d'], achId: 'hell_no_crash', hellOnly: true,
    fx: _makeAuraFx('aura_hell_domain', {
      style: 'hellDomain',
      colors: { a: '#ff2a1f', b: '#ffc23d', c: '#3a0709' },
      emberRate: 13, emberSize: [0.07, 0.13], emberSizeB: [0.15, 0.24],
      emberSpeed: [2.2, 4.4], rise: 2.4,
      ringSize: 2.0, ringGrow: 26, ringLife: 0.5, ringAlpha: 0.55, ringPulses: 2, pulseRate: 2.2,
      burstCount: 16, burstSpeed: 11, burstLife: 0.65,
      glowSize: 1.15, glowAlpha: 0.42, secondary: true, smokeCount: 2, pillars: 2, orbitCount: 3,
      screenTint: [0.16, 0.02, 0.01], screenKick: 0.85, flash: 0.72, wave: 2.0,
      phases: { a: 0.14, i: 0.34, overshoot: 1.28 },
      layers: [
        { role: 0, kind: 2, count: 1, rate: 0.833333, activationCount: 3, life: [0.48, 0.56], size: [1.45, 1.55], sizeY: [1.45, 1.55], speed: [0, 0], ramp: [[1.9, 1.1, 0.85], [1.0, 0.4, 0.1], [0.28, 0.06, 0.04]], alpha: 0.9, erosion: 0.3, disturb: 0.14, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: 0, drag: 0, growX: 24, growY: 24, endScale: 1.0, minTier: 0 },
        { role: 1, kind: 3, count: 4, rate: 10, activationCount: 4, life: [0.26, 0.44], size: [0.11, 0.18], sizeY: [0.11, 0.18], speed: [2.2, 3.0], ramp: [[1.35, 0.82, 0.34], [1.0, 0.42, 0.12], [0.22, 0.06, 0.04]], alpha: 0.9, erosion: 0.25, disturb: 0.2, fresnel: 0.15, distort: 0, mode: 0, flow: 0.6, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 1.0, minTier: 1 },
        { role: 1, kind: 5, count: 1, rate: 14, activationCount: 8, life: [0.3, 0.48], size: [0.11, 0.17], sizeY: [0.24, 0.34], speed: [1.5, 3.0], ramp: [[1.35, 0.82, 0.34], [1.0, 0.42, 0.12], [0.22, 0.06, 0.04]], alpha: 0.84, erosion: 0.2, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: -1.0, drag: 1.0, growX: 0, growY: 0, endScale: 1.15, minTier: 1 },
        { role: 1, kind: 1, count: 1, rate: 12, activationCount: 6, life: [0.34, 0.52], size: [0.05, 0.08], sizeY: [1.2, 2.0], speed: [1.5, 3.0], ramp: [[1.35, 0.82, 0.34], [1.0, 0.42, 0.12], [0.22, 0.06, 0.04]], alpha: 0.74, erosion: 0.25, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: -2.2, drag: 1.1, growX: 0, growY: 0, endScale: 1.15, minTier: 1 },
        { role: 2, kind: 5, count: 1, rate: 14, activationCount: 6, life: [0.3, 0.48], size: [0.07, 0.12], sizeY: [0.14, 0.22], speed: [1.0, 2.4], ramp: [[0.55, 0.32, 0.18], [0.32, 0.18, 0.1], [0.08, 0.04, 0.03]], alpha: 0.66, erosion: 0.3, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: -1.4, drag: 1.2, growX: 0, growY: 0, endScale: 0.9, minTier: 0 },
        { role: 2, kind: 10, count: 2, rate: 1.666667, activationCount: 2, life: [0.3, 0.5], size: [0.25, 0.55], sizeY: [0.25, 0.55], speed: [0.5, 1.2], ramp: [[0.28, 0.16, 0.12], [0.14, 0.08, 0.06], [0.04, 0.03, 0.02]], alpha: 0.2, erosion: 0.45, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, growX: 0, growY: 0, endScale: 1.3, minTier: 1 },
      ],
      feedback: { hitstop: 0, slowMo: 0.35, shake: 0.5, camKick: 0.16, flash: 0.2, chroma: 0.62, light: [10, 2.6, 0.28], lightColor: [1.0, 0.32, 0.12] },
    }),
  },
};

// ---------------------------------------------------------------------------
// Derived tables
// ---------------------------------------------------------------------------
const COSMETIC_LIST = Object.values(COSMETICS);
const _COSMETIC_RARITY_RANK = { default: 0, common: 1, epic: 2, legendary: 3, mythic: 4 };
const _COSMETIC_INDEX = {};
for (let _ci = 0; _ci < COSMETIC_LIST.length; _ci++) _COSMETIC_INDEX[COSMETIC_LIST[_ci].id] = _ci;

const _FX_SLOT_DEFAULTS = {
  fxBoost: 'boost_default',
  fxCombat: 'combat_default',
  fxAura: 'aura_default',
  weapon: 'wpn_none',
};
const _FX_PRESET_TABLES = { fxBoost: {}, fxCombat: {}, fxAura: {}, weapon: {} };
for (let _fi = 0; _fi < COSMETIC_LIST.length; _fi++) {
  const _it = COSMETIC_LIST[_fi];
  if (_it.fx && Object.prototype.hasOwnProperty.call(_FX_PRESET_TABLES, _it.slot)) {
    _FX_PRESET_TABLES[_it.slot][_it.id] = _it.fx;
  }
}

// ---------------------------------------------------------------------------
// 5. Registry / loadout helpers
// ---------------------------------------------------------------------------
function getCosmetic(id) {
  if (typeof id !== 'string') return null;
  return Object.prototype.hasOwnProperty.call(COSMETICS, id) ? COSMETICS[id] : null;
}

function getCosmeticsBySlot(slotId) {
  if (typeof slotId !== 'string') return [];
  const out = [];
  for (let i = 0; i < COSMETIC_LIST.length; i++) {
    const item = COSMETIC_LIST[i];
    if (item.slot === slotId) out.push(item);
  }
  out.sort((a, b) => {
    const ra = _COSMETIC_RARITY_RANK[a.rarity] === undefined ? 99 : _COSMETIC_RARITY_RANK[a.rarity];
    const rb = _COSMETIC_RARITY_RANK[b.rarity] === undefined ? 99 : _COSMETIC_RARITY_RANK[b.rarity];
    if (ra !== rb) return ra - rb;
    return _COSMETIC_INDEX[a.id] - _COSMETIC_INDEX[b.id];
  });
  return out;
}

let _DEFAULT_LOADOUT = null;
function defaultLoadout() {
  if (_DEFAULT_LOADOUT) return _DEFAULT_LOADOUT;
  const out = {};
  for (let i = 0; i < COSMETIC_SLOTS.length; i++) {
    const slot = COSMETIC_SLOTS[i];
    out[slot.id] = slot.defaultId;
  }
  _DEFAULT_LOADOUT = out;
  return out;
}

function sanitizeLoadout(raw, unlockedCheckFn) {
  const src = (raw && typeof raw === 'object') ? raw : null;
  const check = typeof unlockedCheckFn === 'function' ? unlockedCheckFn : null;
  const out = {};
  for (let i = 0; i < COSMETIC_SLOTS.length; i++) {
    const slot = COSMETIC_SLOTS[i];
    let picked = null;
    if (slot.phase === 1 && src) {
      const candidate = src[slot.id];
      if (typeof candidate === 'string') {
        const item = getCosmetic(candidate);
        if (item && item.slot === slot.id && (!check || check(candidate))) picked = candidate;
      }
    }
    out[slot.id] = picked !== null ? picked : slot.defaultId;
  }
  return out;
}

function getCosmeticFx(slot, itemId) {
  if ((slot === null || slot === undefined) && itemId) {
    const item = getCosmetic(itemId);
    if (item) slot = item.slot;
  }
  if (typeof slot !== 'string' || !Object.prototype.hasOwnProperty.call(_FX_PRESET_TABLES, slot)) return null;
  const table = _FX_PRESET_TABLES[slot];
  if (typeof itemId === 'string' && Object.prototype.hasOwnProperty.call(table, itemId)) return table[itemId];
  const fallbackId = _FX_SLOT_DEFAULTS[slot];
  return table[fallbackId] || null;
}

// Smooth HSV (h in 0..1, wraps continuously) → 0..1 float RGB.
function _cosHsvToRgb(h, s, v) {
  h = ((h % 1) + 1) % 1;
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  switch (i % 6) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    default: return [v, p, q];
  }
}

function _cosClampRgb(c, mul) {
  const k = mul === undefined ? 1 : mul;
  return [clamp(c[0] * k, 0, 1), clamp(c[1] * k, 0, 1), clamp(c[2] * k, 0, 1)];
}

// Returns [colorA, colorB, emberColor] as 0..1 float RGB triplets.
// - prism preset: hue cycles smoothly with `time`.
// - hellfire preset: dark crimson core + flickering gold + orange embers.
// - other presets: preset.rgb (with optional gentle flicker).
function sampleBoostColors(preset, time) {
  if (typeof preset === 'string') preset = getCosmeticFx('fxBoost', preset);
  if (!preset || typeof preset !== 'object') preset = getCosmeticFx('fxBoost', 'boost_default');
  if (!preset) return [[0.25, 0.78, 1.0], [0.9, 0.96, 1.0], [0.55, 0.96, 1.0]];
  const t = (typeof time === 'number' && isFinite(time)) ? time : 0;
  const style = preset.style || '';

  if (preset.rainbow || style === 'prism') {
    const speed = isFinite(preset.hueSpeed) ? preset.hueSpeed : 0.35;
    const span = isFinite(preset.hueSpan) ? preset.hueSpan : 0.16;
    const offset = isFinite(preset.hueOffset) ? preset.hueOffset : 0;
    const hue = offset + t * speed;
    const a = _cosHsvToRgb(hue, 0.86, 1.0);
    const b = _cosHsvToRgb(hue + span, 0.5, 1.0);
    const e = _cosHsvToRgb(hue + 0.5, 0.62, 1.0);
    const white = 0.32;
    const ember = [
      e[0] * (1 - white) + white,
      e[1] * (1 - white) + white,
      e[2] * (1 - white) + white,
    ];
    return [_cosClampRgb(a), _cosClampRgb(b), _cosClampRgb(ember)];
  }

  if (style === 'hellfire') {
    // Dark, smouldering crimson core vs. bright molten-gold flame tips.
    const corePulse = 0.5 + 0.5 * Math.sin(t * 7.0);
    const goldPulse = 0.5 + 0.5 * Math.sin(t * 11.0 + 1.2);
    const emberPulse = 0.5 + 0.5 * Math.sin(t * 13.0 + 0.5);
    const a = mixc([0.24, 0.008, 0.025], [0.58, 0.04, 0.045], corePulse);
    const b = mixc([0.95, 0.56, 0.10], [1.0, 0.86, 0.40], goldPulse);
    const e = mixc([1.0, 0.28, 0.04], [1.0, 0.70, 0.20], emberPulse);
    return [_cosClampRgb(a), _cosClampRgb(b), _cosClampRgb(e)];
  }

  const rgb = preset.rgb || {};
  const cols = preset.colors || {};
  const a = Array.isArray(rgb.a) ? rgb.a : _cosRgbFromHex(cols.a);
  const b = Array.isArray(rgb.b) ? rgb.b : _cosRgbFromHex(cols.b);
  const e = Array.isArray(rgb.ember) ? rgb.ember : _cosRgbFromHex(cols.ember);
  const flick = (isFinite(preset.flicker) && preset.flicker > 0)
    ? 1 + preset.flicker * 0.5 * Math.sin(t * (isFinite(preset.flickerSpeed) ? preset.flickerSpeed : 12))
    : 1;
  return [_cosClampRgb(a), _cosClampRgb(b), _cosClampRgb(e, flick)];
}

// ---------------------------------------------------------------------------
// 6. Procedural 3D attachment meshes
// ---------------------------------------------------------------------------
const COSMETIC_MESH_CACHE = {};
const _COSMETIC_MESH_BUILDERS = {
  head_cat_ears: _buildHeadCatEars,
  head_visor_shades: _buildHeadVisorShades,
  head_oni_horns: _buildHeadOniHorns,
  head_dragon_crown: _buildHeadDragonCrown,
  head_cyber_halo: _buildHeadCyberHalo,
  head_inferno_crown: _buildHeadInfernoCrown,
  back_thruster: _buildBackThruster,
  back_cape: _buildBackCape,
  back_halo_ring: _buildBackHaloRing,
  back_wings: _buildBackWings,
  back_inferno_wings: _buildBackInfernoWings,
  wpn_pipe: _buildWpnPipe,
  wpn_chain: _buildWpnChain,
  wpn_dragon_blade: _buildWpnDragonBlade,
  wpn_yunque_halberd: _buildWpnYunqueHalberd,
  wpn_abyss_scythe: _buildWpnAbyssScythe,
  wpn_hell_greatsword: _buildWpnHellGreatsword,
};

function _cosScaleMeshData(mb, pivot, scale) {
  if (!(scale > 0) || Math.abs(scale - 1) < 1e-4 || !mb || !mb.data) return;
  const px = pivot[0], py = pivot[1], pz = pivot[2];
  const d = mb.data, stride = mb.stride || 11;
  for (let i = 0; i < d.length; i += stride) {
    d[i] = px + (d[i] - px) * scale;
    d[i + 1] = py + (d[i + 1] - py) * scale;
    d[i + 2] = pz + (d[i + 2] - pz) * scale;
  }
}

function getCosmeticMesh(gl, itemId) {
  if (typeof itemId !== 'string') return null;
  const item = getCosmetic(itemId);
  if (!item) return null;
  if (item.slot !== 'head' && item.slot !== 'back' && item.slot !== 'weapon') return null;
  // Defaults (*_none) never build a mesh.
  if (item.rarity === 'default' || /_none$/.test(itemId)) return null;
  if (Object.prototype.hasOwnProperty.call(COSMETIC_MESH_CACHE, itemId)) return COSMETIC_MESH_CACHE[itemId];
  const builder = _COSMETIC_MESH_BUILDERS[itemId];
  if (typeof builder !== 'function') return null;
  const mb = new MeshBuilder();
  builder(mb);
  // Per-item art scale (keeps oversized ornaments from blocking the chase camera).
  const meshScale = Number.isFinite(item.meshScale) ? item.meshScale : 1;
  if (meshScale !== 1) {
    const pivot = (Array.isArray(item.meshPivot) && item.meshPivot.length >= 3)
      ? item.meshPivot
      : (item.slot === 'head' ? [0, 0.95, 0.42] : item.slot === 'back' ? [0, 0.45, -0.10] : [0.095, -0.40, 0.38]);
    _cosScaleMeshData(mb, pivot, meshScale);
  }
  const mesh = mb.build(gl);
  COSMETIC_MESH_CACHE[itemId] = mesh;
  return mesh;
}

function disposeCosmeticMeshes(gl) {
  const ids = Object.keys(COSMETIC_MESH_CACHE);
  const seen = typeof Set === 'function' ? new Set() : null;
  for (let i = 0; i < ids.length; i++) {
    const mesh = COSMETIC_MESH_CACHE[ids[i]];
    if (mesh) {
      if (typeof disposeMesh === 'function') {
        disposeMesh(gl, mesh, seen);
      } else if (gl) {
        if (seen && seen.has(mesh)) {
          // already deleted via another cache slot
        } else {
          if (seen) seen.add(mesh);
          if (mesh.vao && typeof gl.deleteVertexArray === 'function') gl.deleteVertexArray(mesh.vao);
          if (mesh.vbo && typeof gl.deleteBuffer === 'function') gl.deleteBuffer(mesh.vbo);
        }
      }
    }
    delete COSMETIC_MESH_CACHE[ids[i]];
  }
}

// Mesh palette (0..1 float RGB)
const _MC = {
  obsidian: [0.025, 0.022, 0.032],
  obsidianHi: [0.075, 0.065, 0.085],
  gunmetal: [0.10, 0.11, 0.14],
  steel: [0.24, 0.26, 0.32],
  chrome: [0.56, 0.60, 0.68],
  gold: [1.0, 0.72, 0.20],
  goldHi: [1.0, 0.88, 0.52],
  goldDim: [0.62, 0.42, 0.12],
  crimson: [1.0, 0.16, 0.06],
  crimsonDark: [0.34, 0.04, 0.05],
  lava: [1.0, 0.34, 0.06],
  lavaHot: [1.0, 0.68, 0.20],
  cyan: [0.10, 0.88, 1.0],
  cyanHi: [0.78, 0.98, 1.0],
  magenta: [1.0, 0.22, 0.68],
  jade: [0.24, 1.0, 0.72],
  ice: [0.62, 0.92, 1.0],
  iceHi: [0.94, 1.0, 1.0],
  violet: [0.52, 0.28, 1.0],
  abyss: [0.03, 0.06, 0.16],
  ghost: [0.25, 1.0, 0.82],
  deepBlue: [0.10, 0.35, 0.85],
  white: [0.95, 0.97, 1.0],
  cloth: [0.72, 0.88, 0.92],
  clothDark: [0.08, 0.22, 0.28],
  darkGlass: [0.02, 0.05, 0.11],
  rubber: [0.04, 0.04, 0.055],
  amber: [1.0, 0.76, 0.24],
};

// Box beam from p0 → p1: w is cross-section width, h is cross-section thickness,
// length runs along p0→p1. Works for any orientation (uses MeshBuilder.box rx/ry).
function _cosBeamBox(mb, p0, p1, w, h, c, emis = 0, metal = 0) {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 1e-5)) return;
  const nx = dx / len, ny = dy / len, nz = dz / len;
  const rx = -Math.asin(clamp(ny, -1, 1));
  const ry = Math.atan2(nx, nz);
  mb.box(
    (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5,
    w, h, len, c, emis, metal, rx, ry, 0
  );
}

// Ring of short cylinders lying in the plane spanned by unit vectors u, v.
function _cosRing3(mb, cx, cy, cz, ux, uy, uz, vx, vy, vz, R, tube, c, emis = 0, metal = 0, segs = 16) {
  const n = Math.max(6, segs | 0);
  let px = cx + ux * R, py = cy + uy * R, pz = cz + uz * R;
  for (let i = 1; i <= n; i++) {
    const a = (i / n) * TAU;
    const ca = Math.cos(a), sa = Math.sin(a);
    const qx = cx + (ux * ca + vx * sa) * R;
    const qy = cy + (uy * ca + vy * sa) * R;
    const qz = cz + (uz * ca + vz * sa) * R;
    mb.cylinder([px, py, pz], [qx, qy, qz], tube, tube, c, emis, metal, 5, false);
    px = qx; py = qy; pz = qz;
  }
}

function _cosTriBoth(mb, a, b, c, col, emis = 0, metal = 0) {
  mb.tri(a, b, c, col, emis, metal);
  mb.tri(a, c, b, col, emis, metal);
}

function _cosQuadBoth(mb, a, b, c, d, col, emis = 0, metal = 0) {
  mb.quad(a, b, c, d, col, emis, metal);
  mb.quad(a, d, c, b, col, emis, metal);
}

// ---- HEAD (upper local space, around helmet centre [0, 0.775, 0.43]) ------

function _buildHeadCatEars(mb) {
  const C = _MC;
  // mounting band hugging the helmet crown
  mb.box(0, 1.00, 0.40, 0.34, 0.055, 0.16, C.gunmetal, 0, 0.75, 0.18, 0, 0);
  mb.box(0, 1.025, 0.40, 0.18, 0.035, 0.10, C.obsidianHi, 0, 0.80, 0.18, 0, 0);
  for (const sx of [-1, 1]) {
    const inBase = [sx * 0.07, 1.03, 0.46];
    const outBase = [sx * 0.21, 1.03, 0.44];
    const tip = [sx * 0.20, 1.30, 0.385];
    const inBack = [sx * 0.07, 1.03, 0.40];
    const outBack = [sx * 0.21, 1.03, 0.38];
    const tipBack = [sx * 0.20, 1.30, 0.355];
    // ear shell base block
    mb.box(sx * 0.14, 1.02, 0.415, 0.115, 0.075, 0.105, C.gunmetal, 0.05, 0.72, 0.15, 0, sx * 0.18);
    // front + back faces (triangular)
    _cosTriBoth(mb, inBase, outBase, tip, C.gunmetal, 0.08, 0.75);
    _cosTriBoth(mb, inBack, outBack, tipBack, C.obsidianHi, 0.02, 0.80);
    // outer frame beam gives the ear thickness
    _cosBeamBox(mb, outBase, tip, 0.035, 0.075, C.gunmetal, 0.06, 0.78);
    _cosBeamBox(mb, inBase, tip, 0.028, 0.065, C.gunmetal, 0.04, 0.76);
    // neon magenta inner edge strip
    _cosBeamBox(mb, [sx * 0.082, 1.04, 0.472], [sx * 0.188, 1.275, 0.405], 0.02, 0.035, C.magenta, 4.4, 0);
    // glowing inner ear triangle
    _cosTriBoth(mb, [sx * 0.105, 1.06, 0.468], [sx * 0.185, 1.06, 0.455], [sx * 0.195, 1.255, 0.402], C.magenta, 3.2, 0);
    // cyan inner tip accent
    _cosTriBoth(mb, [sx * 0.158, 1.12, 0.448], [sx * 0.192, 1.14, 0.438], [sx * 0.195, 1.27, 0.400], C.cyan, 4.0, 0);
    // tip beacon
    mb.sphere(sx * 0.20, 1.305, 0.385, 0.022, 0.026, 0.022, C.cyanHi, 4.8, 0.1, 6, 4);
    // side sensor stud + tiny amber dot
    mb.box(sx * 0.235, 1.01, 0.40, 0.045, 0.07, 0.07, C.obsidianHi, 0, 0.80);
    mb.sphere(sx * 0.26, 1.01, 0.415, 0.016, 0.016, 0.016, C.amber, 4.2, 0, 5, 4);
    // rear antenna strut
    _cosBeamBox(mb, [sx * 0.13, 1.03, 0.34], [sx * 0.18, 1.18, 0.28], 0.018, 0.03, C.steel, 0, 0.85);
  }
}

function _buildHeadVisorShades(mb) {
  const C = _MC;
  // main wrap-around lens
  mb.box(0, 0.795, 0.645, 0.32, 0.105, 0.045, C.darkGlass, 0.7, 0.92);
  // side lens wings angled back toward the temples
  for (const sx of [-1, 1]) {
    _cosBeamBox(mb, [sx * 0.14, 0.795, 0.645], [sx * 0.255, 0.795, 0.505], 0.045, 0.10, C.darkGlass, 0.7, 0.92);
    // temple housing + glowing scan strip
    mb.box(sx * 0.262, 0.795, 0.49, 0.055, 0.115, 0.13, C.gunmetal, 0, 0.88, 0, sx * -0.25, 0);
    _cosBeamBox(mb, [sx * 0.145, 0.806, 0.673], [sx * 0.243, 0.806, 0.535], 0.018, 0.028, C.cyan, 4.8, 0);
    // temple camera eye
    mb.sphere(sx * 0.292, 0.815, 0.485, 0.024, 0.024, 0.024, C.amber, 4.6, 0.1, 6, 4);
    // antenna stub
    _cosBeamBox(mb, [sx * 0.265, 0.85, 0.46], [sx * 0.275, 0.98, 0.41], 0.016, 0.022, C.steel, 0.2, 0.85);
    mb.sphere(sx * 0.275, 0.985, 0.408, 0.018, 0.018, 0.018, C.cyan, 4.0, 0, 5, 4);
    // side strut back to helmet
    _cosBeamBox(mb, [sx * 0.24, 0.80, 0.45], [sx * 0.19, 0.80, 0.32], 0.028, 0.04, C.gunmetal, 0, 0.85);
  }
  // central HUD lens glow strips
  mb.box(0, 0.802, 0.672, 0.25, 0.036, 0.017, C.cyan, 4.6, 0, 0.12, 0, 0);
  mb.box(0, 0.802, 0.681, 0.12, 0.016, 0.012, C.white, 5.2, 0, 0.12, 0, 0);
  // reticle ticks
  for (const sx of [-1, 1]) {
    mb.box(sx * 0.095, 0.82, 0.684, 0.022, 0.022, 0.012, C.amber, 4.8, 0, 0.12, 0, 0);
    mb.box(sx * 0.08, 0.775, 0.684, 0.06, 0.012, 0.012, C.cyanHi, 4.0, 0, 0.12, 0, 0);
  }
  // top rail + brow glow
  mb.box(0, 0.862, 0.60, 0.36, 0.038, 0.13, C.gunmetal, 0, 0.85, 0.16, 0, 0);
  mb.box(0, 0.88, 0.625, 0.22, 0.022, 0.03, C.cyan, 3.4, 0, 0.16, 0, 0);
  // lower rim
  mb.box(0, 0.73, 0.62, 0.26, 0.028, 0.08, C.obsidianHi, 0, 0.85, 0.05, 0, 0);
}

function _buildHeadOniHorns(mb) {
  const C = _MC;
  // forehead brow plate + gold rim + third-eye gem
  mb.box(0, 0.945, 0.60, 0.25, 0.085, 0.055, C.crimsonDark, 0.15, 0.72, 0.32, 0, 0);
  mb.box(0, 0.955, 0.625, 0.12, 0.13, 0.02, C.gold, 1.6, 0.85, 0.32, 0, 0);
  mb.sphere(0, 0.955, 0.642, 0.042, 0.05, 0.024, C.lavaHot, 4.4, 0.15, 8, 4);
  mb.box(0, 0.935, 0.637, 0.16, 0.03, 0.025, C.crimson, 2.6, 0.1, 0.32, 0, 0);
  // crest ridge between horns
  mb.box(0, 1.01, 0.40, 0.075, 0.07, 0.24, C.crimsonDark, 0.1, 0.65, 0.25, 0, 0);
  mb.box(0, 1.03, 0.485, 0.035, 0.04, 0.10, C.crimson, 2.8, 0.1, 0.25, 0, 0);
  for (const sx of [-1, 1]) {
    // brow fang plates
    _cosBeamBox(mb, [sx * 0.11, 0.92, 0.60], [sx * 0.19, 0.985, 0.53], 0.055, 0.045, C.crimsonDark, 0.2, 0.68);
    // main sweeping horn in 3 tapered segments
    const b = [sx * 0.105, 0.99, 0.41];
    const m1 = [sx * 0.20, 1.13, 0.43];
    const m2 = [sx * 0.30, 1.25, 0.38];
    const tp = [sx * 0.385, 1.35, 0.29];
    mb.cylinder(b, m1, 0.058, 0.05, C.crimsonDark, 0.15, 0.55, 8, true);
    mb.cylinder(m1, m2, 0.05, 0.038, [0.55, 0.06, 0.05], 0.8, 0.45, 8, true);
    mb.cylinder(m2, tp, 0.038, 0.012, C.crimson, 2.4, 0.2, 8, true);
    // gold joint rings + glowing tips
    mb.sphere(m1[0], m1[1], m1[2], 0.058, 0.058, 0.058, C.gold, 1.4, 0.85, 7, 4);
    mb.sphere(m2[0], m2[1], m2[2], 0.042, 0.042, 0.042, C.gold, 1.6, 0.85, 7, 4);
    mb.sphere(tp[0], tp[1], tp[2], 0.026, 0.038, 0.026, C.lavaHot, 4.8, 0.1, 6, 4);
    // ridge spikes along horn
    _cosBeamBox(mb, [sx * 0.17, 1.09, 0.46], [sx * 0.23, 1.18, 0.50], 0.025, 0.03, C.crimson, 2.2, 0.2);
    _cosBeamBox(mb, [sx * 0.26, 1.21, 0.44], [sx * 0.33, 1.30, 0.47], 0.022, 0.026, C.lava, 2.8, 0.15);
    // secondary rear horn
    mb.cylinder([sx * 0.15, 0.96, 0.33], [sx * 0.24, 1.08, 0.22], 0.028, 0.004, C.crimsonDark, 0.2, 0.5, 6, true);
  }
}

function _buildHeadDragonCrown(mb) {
  const C = _MC;
  const cy = 1.06, cz = 0.42;
  // circlet ring + lower accent ring
  mb.torus(0, cy, cz, 0.185, 0.018, 'y', C.gold, 2.2, 0.88, 16, 5);
  mb.torus(0, cy - 0.028, cz, 0.175, 0.011, 'y', C.goldHi, 1.6, 0.85, 14, 4);
  // jade gems & gold studs around circlet
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    const gx = Math.cos(a) * 0.185, gz = cz + Math.sin(a) * 0.185;
    if (k % 2 === 0) mb.sphere(gx, cy, gz, 0.028, 0.034, 0.028, C.jade, 3.6, 0.3, 7, 4);
    else mb.sphere(gx, cy, gz, 0.020, 0.024, 0.020, C.goldHi, 2.6, 0.85, 6, 4);
  }
  // front crest plate with jade eye
  mb.box(0, 1.10, 0.60, 0.20, 0.105, 0.05, C.gold, 2.0, 0.86, -0.15, 0, 0);
  mb.box(0, 1.115, 0.612, 0.12, 0.045, 0.03, C.goldHi, 3.0, 0.80, -0.15, 0, 0);
  mb.sphere(0, 1.10, 0.628, 0.032, 0.038, 0.022, C.jade, 4.2, 0.2, 7, 4);
  // central tall spire + floating orb
  _cosBeamBox(mb, [0, 1.11, 0.60], [0, 1.35, 0.52], 0.062, 0.035, C.gold, 2.4, 0.86);
  _cosBeamBox(mb, [0, 1.34, 0.525], [0, 1.42, 0.50], 0.036, 0.028, C.goldHi, 3.4, 0.80);
  mb.sphere(0, 1.405, 0.50, 0.034, 0.045, 0.034, C.jade, 4.4, 0.25, 8, 5);
  for (const sx of [-1, 1]) {
    // swept side spires
    _cosBeamBox(mb, [sx * 0.095, 1.09, 0.575], [sx * 0.225, 1.27, 0.50], 0.052, 0.03, C.gold, 2.2, 0.86);
    _cosBeamBox(mb, [sx * 0.225, 1.27, 0.50], [sx * 0.29, 1.35, 0.455], 0.032, 0.026, C.goldHi, 3.0, 0.82);
    mb.sphere(sx * 0.295, 1.355, 0.452, 0.024, 0.032, 0.024, C.goldHi, 3.8, 0.5, 6, 4);
    // cloud scroll curls at the temples
    mb.torus(sx * 0.235, 1.11, 0.44, 0.062, 0.015, 'z', C.goldHi, 2.2, 0.85, 10, 4, Math.PI * 1.35);
    mb.torus(sx * 0.235, 1.02, 0.44, 0.045, 0.012, 'z', C.jade, 2.6, 0.4, 8, 4, Math.PI * 1.2);
    // rear side spires
    _cosBeamBox(mb, [sx * 0.155, 1.08, 0.30], [sx * 0.24, 1.24, 0.25], 0.048, 0.028, C.gold, 1.9, 0.86);
    // hanging cloud ribbons behind the ears
    _cosBeamBox(mb, [sx * 0.20, 1.03, 0.34], [sx * 0.27, 0.88, 0.22], 0.028, 0.014, C.cloth, 1.2, 0.2);
    mb.sphere(sx * 0.272, 0.875, 0.218, 0.022, 0.026, 0.022, C.goldHi, 2.4, 0.8, 5, 4);
  }
  // rear centre spire
  _cosBeamBox(mb, [0, 1.07, 0.245], [0, 1.26, 0.20], 0.052, 0.03, C.gold, 2.0, 0.86);
  mb.sphere(0, 1.265, 0.198, 0.026, 0.032, 0.026, C.jade, 3.6, 0.3, 6, 4);
  // floating light motes
  mb.sphere(-0.14, 1.40, 0.55, 0.018, 0.018, 0.018, C.goldHi, 4.2, 0, 5, 4);
  mb.sphere(0.16, 1.32, 0.60, 0.015, 0.015, 0.015, C.jade, 4.4, 0, 5, 4);
}

function _buildHeadCyberHalo(mb) {
  const C = _MC;
  const cy = 1.12, cz = 0.39;
  // main horizontal halo + inner ring + tilted energy ring + outer thin ring
  mb.torus(0, cy, cz, 0.235, 0.022, 'y', C.cyan, 3.8, 0.35, 20, 5);
  mb.torus(0, cy + 0.012, cz, 0.165, 0.012, 'y', C.cyanHi, 4.6, 0.15, 16, 4);
  _cosRing3(mb, 0, cy + 0.015, cz, 1, 0, 0, 0, 0.34, 0.94, 0.198, 0.009, C.violet, 3.6, 0.2, 18);
  _cosRing3(mb, 0, cy - 0.005, cz, 1, 0, 0, 0, 0.12, 0.99, 0.275, 0.008, C.cyanHi, 4.0, 0.1, 20);
  // floating gem at the centre
  mb.sphere(0, cy + 0.075, cz, 0.034, 0.052, 0.034, C.cyanHi, 4.8, 0.2, 8, 5);
  mb.sphere(0, cy + 0.075, cz, 0.05, 0.024, 0.05, C.cyan, 3.6, 0, 8, 4);
  // radial light spikes + motes
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU + 0.39;
    const ca = Math.cos(a), sa = Math.sin(a);
    const r0 = 0.245, r1 = 0.31 + (k % 2 ? 0.0 : 0.03);
    _cosBeamBox(mb, [ca * r0, cy - 0.008, cz + sa * r0], [ca * r1, cy + 0.02, cz + sa * r1],
      0.018, 0.012, k % 2 ? C.cyan : C.cyanHi, 4.2, 0);
    const ma = a + TAU / 16;
    mb.sphere(Math.cos(ma) * 0.29, cy + 0.035, cz + Math.sin(ma) * 0.29, 0.017, 0.017, 0.017, C.white, 4.6, 0, 5, 4);
  }
  // side angel winglet spurs
  for (const sx of [-1, 1]) {
    _cosBeamBox(mb, [sx * 0.20, cy + 0.02, cz], [sx * 0.37, cy + 0.14, cz - 0.06], 0.028, 0.016, C.cyanHi, 4.4, 0);
    _cosBeamBox(mb, [sx * 0.20, cy - 0.005, cz], [sx * 0.33, cy - 0.10, cz - 0.04], 0.024, 0.014, C.cyan, 3.8, 0);
    _cosBeamBox(mb, [sx * 0.28, cy + 0.11, cz - 0.04], [sx * 0.40, cy + 0.22, cz - 0.10], 0.016, 0.012, C.violet, 4.2, 0);
  }
  // emitter base on helmet top
  mb.torus(0, 1.005, 0.40, 0.15, 0.016, 'y', C.gunmetal, 0, 0.85, 14, 4);
  mb.box(0, 1.01, 0.40, 0.11, 0.035, 0.11, C.steel, 0.2, 0.85);
  mb.sphere(0, 1.03, 0.40, 0.03, 0.025, 0.03, C.cyan, 4.2, 0, 6, 4);
}

function _buildHeadInfernoCrown(mb) {
  const C = _MC;
  const cy = 1.045, cz = 0.42;
  // obsidian circlet + gold trim rings
  mb.torus(0, cy, cz, 0.205, 0.034, 'y', C.obsidian, 0.05, 0.88, 18, 5);
  mb.torus(0, cy + 0.03, cz, 0.205, 0.014, 'y', C.gold, 2.0, 0.90, 18, 4);
  mb.torus(0, cy - 0.03, cz, 0.198, 0.010, 'y', C.goldDim, 1.0, 0.85, 16, 4);
  // gold rivets around the band
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * TAU + 0.31;
    const gx = Math.cos(a) * 0.207, gz = cz + Math.sin(a) * 0.207;
    mb.sphere(gx, cy + 0.008, gz, 0.022, 0.026, 0.022, k % 2 ? C.gold : C.goldHi, 2.2, 0.9, 6, 4);
  }
  // front sigil plate + burning eye
  mb.box(0, cy + 0.012, 0.625, 0.17, 0.12, 0.06, C.obsidian, 0, 0.9, 0.08, 0, 0);
  mb.box(0, cy + 0.012, 0.655, 0.10, 0.07, 0.025, C.gold, 1.6, 0.9, 0.08, 0, 0);
  mb.sphere(0, cy + 0.012, 0.676, 0.045, 0.038, 0.022, C.lavaHot, 4.8, 0.1, 8, 4);

  // jagged obsidian spire with gold rails + molten vein visible front & back
  const spire = (p0, p1, w, veinCol, emis) => {
    _cosBeamBox(mb, p0, p1, w, w * 0.6, C.obsidian, 0.04, 0.90);
    const ex = w * 0.44;
    _cosBeamBox(mb, [p0[0] - ex, p0[1], p0[2]], [p1[0] - ex * 0.6, p1[1], p1[2]], 0.022, w * 0.72, C.gold, 1.8, 0.90);
    _cosBeamBox(mb, [p0[0] + ex, p0[1], p0[2]], [p1[0] + ex * 0.6, p1[1], p1[2]], 0.022, w * 0.72, C.gold, 1.8, 0.90);
    // molten core vein protruding through both faces
    _cosBeamBox(mb,
      [p0[0], p0[1] + (p1[1] - p0[1]) * 0.12, p0[2]],
      [p1[0], p1[1] - (p1[1] - p0[1]) * 0.12, p1[2]],
      Math.max(0.024, w * 0.24), w * 0.72, veinCol, emis, 0.2);
    mb.sphere(p1[0], p1[1], p1[2], w * 0.24, w * 0.34, w * 0.24, C.goldHi, 3.2, 0.8, 6, 4);
  };

  // centre tall spire + inner pair + outer swept pair + rear pair + rear centre
  spire([0, 1.07, 0.60], [0, 1.48, 0.50], 0.125, C.lavaHot, 4.4);
  for (const sx of [-1, 1]) {
    spire([sx * 0.10, 1.07, 0.57], [sx * 0.14, 1.34, 0.46], 0.095, C.lava, 4.0);
    spire([sx * 0.175, 1.06, 0.50], [sx * 0.28, 1.24, 0.36], 0.09, C.crimson, 3.6);
    spire([sx * 0.13, 1.06, 0.30], [sx * 0.20, 1.28, 0.22], 0.075, C.lava, 3.6);
    // gold under-hook fangs below crown sides
    mb.cylinder([sx * 0.20, 1.01, 0.46], [sx * 0.30, 0.92, 0.52], 0.028, 0.006, C.gold, 1.8, 0.90, 6, true);
  }
  spire([0, 1.07, 0.235], [0, 1.32, 0.17], 0.085, C.lavaHot, 4.0);

  // large swept demon horns
  for (const sx of [-1, 1]) {
    const hb = [sx * 0.19, 1.03, 0.42];
    const h1 = [sx * 0.33, 1.13, 0.42];
    const h2 = [sx * 0.43, 1.30, 0.35];
    const ht = [sx * 0.45, 1.44, 0.27];
    mb.cylinder(hb, h1, 0.048, 0.040, C.obsidian, 0.03, 0.9, 7, true);
    mb.cylinder(h1, h2, 0.040, 0.026, C.obsidianHi, 0.2, 0.88, 7, true);
    mb.cylinder(h2, ht, 0.026, 0.008, C.crimson, 2.2, 0.35, 7, true);
    mb.sphere(h1[0], h1[1], h1[2], 0.048, 0.048, 0.044, C.gold, 1.8, 0.9, 7, 4);
    mb.sphere(h2[0], h2[1], h2[2], 0.032, 0.032, 0.03, C.goldHi, 2.2, 0.9, 6, 4);
    mb.sphere(ht[0], ht[1], ht[2], 0.028, 0.04, 0.028, C.lavaHot, 4.8, 0.1, 6, 4);
  }

  // floating burning core above the centre spire + orbiting shards
  mb.sphere(0, 1.60, 0.48, 0.05, 0.06, 0.05, C.lavaHot, 5.0, 0.15, 9, 5);
  mb.sphere(0, 1.60, 0.48, 0.028, 0.034, 0.05, C.goldHi, 5.2, 0.1, 7, 4);
  _cosBeamBox(mb, [-0.09, 1.61, 0.48], [0.09, 1.61, 0.48], 0.014, 0.02, C.gold, 3.0, 0.6);
  _cosBeamBox(mb, [0, 1.61, 0.39], [0, 1.61, 0.57], 0.014, 0.02, C.gold, 3.0, 0.6);

  // floating ember shards around the crown
  const shards = [
    [-0.27, 1.40, 0.48], [0.27, 1.40, 0.48],
    [-0.37, 1.21, 0.40], [0.37, 1.21, 0.40],
    [-0.10, 1.57, 0.55], [0.10, 1.57, 0.55],
    [0.0, 1.55, 0.26],
  ];
  for (let i = 0; i < shards.length; i++) {
    const s = shards[i];
    mb.box(s[0], s[1], s[2], 0.03, 0.03, 0.03, i % 2 ? C.lavaHot : C.goldHi, 4.6, 0.1, 0.7, 0.5, 0.4);
  }
}

// ---- BACK (upper local space, behind torso / backpack) --------------------

function _buildBackThruster(mb) {
  const C = _MC;
  // mount frame tilted with the torso (rx = 0.42)
  mb.box(0, 0.42, -0.105, 0.28, 0.36, 0.09, C.gunmetal, 0, 0.82, 0.42, 0, 0);
  mb.box(0, 0.52, -0.13, 0.42, 0.07, 0.10, C.steel, 0, 0.88, 0.42, 0, 0);
  mb.box(0, 0.33, -0.14, 0.34, 0.055, 0.08, C.crimson, 0.6, 0.60, 0.42, 0, 0);
  for (const sx of [-1, 1]) {
    // main thruster pod angled back & down
    const top = [sx * 0.155, 0.58, -0.12];
    const bot = [sx * 0.215, 0.30, -0.25];
    mb.cylinder(top, bot, 0.078, 0.070, C.crimsonDark, 0.1, 0.80, 8, true);
    // armor shell plates
    mb.box(sx * 0.185, 0.47, -0.185, 0.11, 0.24, 0.075, C.crimson, 0.35, 0.68, 0.72, 0, sx * 0.2);
    mb.box(sx * 0.235, 0.50, -0.15, 0.03, 0.16, 0.10, C.steel, 0, 0.88, 0.72, 0, sx * 0.2);
    // nozzle bell + luminous exhaust cone
    mb.cylinder(bot, [sx * 0.235, 0.21, -0.305], 0.070, 0.092, C.gunmetal, 0, 0.92, 8, false);
    mb.cylinder([sx * 0.235, 0.21, -0.305], [sx * 0.248, 0.11, -0.365], 0.064, 0.018, C.lava, 4.2, 0.1, 8, true);
    mb.sphere(sx * 0.232, 0.235, -0.29, 0.052, 0.045, 0.05, C.lavaHot, 4.8, 0.1, 8, 4);
    // intake fins on top
    _cosBeamBox(mb, [sx * 0.22, 0.60, -0.10], [sx * 0.34, 0.75, -0.20], 0.032, 0.07, C.steel, 0.1, 0.86);
    _cosBeamBox(mb, [sx * 0.27, 0.56, -0.11], [sx * 0.39, 0.67, -0.19], 0.026, 0.055, C.crimson, 0.5, 0.62);
    // vent glow strip + status light
    mb.box(sx * 0.21, 0.40, -0.245, 0.022, 0.14, 0.045, C.lava, 3.6, 0, 0.55, 0, sx * 0.12);
    mb.sphere(sx * 0.16, 0.56, -0.175, 0.02, 0.02, 0.02, C.cyan, 4.2, 0, 5, 4);
  }
  // central tail fin with glowing edge
  _cosBeamBox(mb, [0, 0.58, -0.12], [0, 0.82, -0.25], 0.045, 0.085, C.gunmetal, 0, 0.88);
  _cosBeamBox(mb, [0, 0.66, -0.17], [0, 0.80, -0.235], 0.022, 0.095, C.lava, 3.4, 0.1);
  mb.sphere(0, 0.83, -0.255, 0.024, 0.026, 0.024, C.lavaHot, 4.4, 0, 5, 4);
  // lower stabilizer
  mb.box(0, 0.20, -0.24, 0.22, 0.05, 0.08, C.obsidianHi, 0, 0.85, 0.42, 0, 0);
}

function _buildBackCape(mb) {
  const C = _MC;
  // shoulder mantle / collar with gold trim and jade clasp
  mb.box(0, 0.585, -0.085, 0.50, 0.09, 0.16, C.cloth, 0.25, 0.15, 0.42, 0, 0);
  mb.box(0, 0.60, -0.045, 0.54, 0.035, 0.13, C.gold, 1.4, 0.80, 0.42, 0, 0);
  mb.torus(0, 0.59, -0.155, 0.06, 0.013, 'z', C.goldHi, 2.4, 0.85, 10, 4);
  mb.sphere(0, 0.59, -0.16, 0.045, 0.05, 0.03, C.jade, 3.8, 0.2, 7, 4);

  // 5 flowing panels: centre, inner pair, outer pair
  const panels = [
    { xt: 0, wt: 0.17, xb: 0, wb: 0.14, yb: -0.06, zb: -0.36, c: C.cloth, emis: 0.35 },
    { xt: -0.13, wt: 0.16, xb: -0.18, wb: 0.14, yb: 0.02, zb: -0.33, c: [0.50, 0.72, 0.78], emis: 0.28 },
    { xt: 0.13, wt: 0.16, xb: 0.18, wb: 0.14, yb: 0.02, zb: -0.33, c: [0.50, 0.72, 0.78], emis: 0.28 },
    { xt: -0.24, wt: 0.13, xb: -0.32, wb: 0.12, yb: 0.15, zb: -0.28, c: C.clothDark, emis: 0.25 },
    { xt: 0.24, wt: 0.13, xb: 0.32, wb: 0.12, yb: 0.15, zb: -0.28, c: C.clothDark, emis: 0.25 },
  ];
  for (let i = 0; i < panels.length; i++) {
    const pn = panels[i];
    const topY = 0.565, topZ = -0.10;
    const midY = 0.30, midZ = -0.225;
    const mx = pn.xt + (pn.xb - pn.xt) * 0.45;
    const mz = midZ + Math.abs(pn.xt) * 0.05;
    const tL = [pn.xt - pn.wt * 0.5, topY, topZ];
    const tR = [pn.xt + pn.wt * 0.5, topY, topZ];
    const mL = [mx - pn.wt * 0.46, midY, mz];
    const mR = [mx + pn.wt * 0.46, midY, mz];
    const bL = [pn.xb - pn.wb * 0.5, pn.yb, pn.zb];
    const bR = [pn.xb + pn.wb * 0.5, pn.yb, pn.zb];
    _cosQuadBoth(mb, tL, tR, mR, mL, pn.c, pn.emis, 0.12);
    _cosQuadBoth(mb, mL, mR, bR, bL, pn.c, pn.emis, 0.12);
    // gold edge trims on both sides
    _cosBeamBox(mb, tL, mL, 0.022, 0.03, C.gold, 1.6, 0.70);
    _cosBeamBox(mb, mL, bL, 0.022, 0.03, C.gold, 1.6, 0.70);
    _cosBeamBox(mb, tR, mR, 0.022, 0.03, C.gold, 1.6, 0.70);
    _cosBeamBox(mb, mR, bR, 0.022, 0.03, C.gold, 1.6, 0.70);
    // gold hem + cloud wisp glows
    _cosBeamBox(mb, bL, bR, 0.035, 0.032, C.goldHi, 2.4, 0.80);
    const cx = (bL[0] + bR[0]) * 0.5;
    mb.sphere(cx, pn.yb - 0.025, pn.zb, 0.035, 0.03, 0.035, C.jade, 3.4, 0, 6, 4);
    mb.sphere(bL[0] + 0.3 * (bR[0] - bL[0]), pn.yb - 0.02, pn.zb, 0.022, 0.02, 0.022, C.cyanHi, 2.8, 0, 5, 4);
    mb.sphere(bL[0] + 0.7 * (bR[0] - bL[0]), pn.yb - 0.02, pn.zb, 0.022, 0.02, 0.022, C.cyanHi, 2.8, 0, 5, 4);
  }
  // inner back lining strip between collar and panels
  _cosQuadBoth(mb, [-0.18, 0.56, -0.085], [0.18, 0.56, -0.085], [0.14, 0.22, -0.20], [-0.14, 0.22, -0.20], [0.16, 0.34, 0.42], 0.15, 0.10);
}

function _buildBackHaloRing(mb) {
  const C = _MC;
  const cy = 0.48, cz = -0.22;
  // outer / inner rims + energy ring
  mb.torus(0, cy, cz, 0.34, 0.028, 'z', C.gunmetal, 0.1, 0.85, 20, 5);
  mb.torus(0, cy, cz, 0.235, 0.018, 'z', C.gold, 1.6, 0.85, 16, 4);
  mb.torus(0, cy, cz, 0.295, 0.008, 'z', C.ghost, 3.2, 0.2, 18, 4);
  // hub + gem + gold collar
  mb.sphere(0, cy, cz, 0.075, 0.075, 0.05, C.gold, 1.8, 0.90, 9, 5);
  mb.sphere(0, cy, cz - 0.02, 0.045, 0.045, 0.035, C.ghost, 4.6, 0.2, 8, 4);
  mb.torus(0, cy, cz - 0.01, 0.10, 0.014, 'z', C.goldHi, 2.2, 0.85, 12, 4);
  // 8 spokes, rim orbs and flame teeth
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    const ca = Math.cos(a), sa = Math.sin(a);
    // spoke blade: thickness along z, in-plane width
    _cosBeamBox(mb, [ca * 0.085, cy + sa * 0.085, cz], [ca * 0.24, cy + sa * 0.24, cz], 0.03, 0.05, C.steel, 0.2, 0.78);
    mb.sphere(ca * 0.295, cy + sa * 0.295, cz, 0.026, 0.026, 0.026, k % 2 ? C.ghost : C.goldHi, 4.4, 0.1, 6, 4);
    const b0 = [Math.cos(a - 0.10) * 0.332, cy + Math.sin(a - 0.10) * 0.332, cz];
    const b1 = [Math.cos(a + 0.10) * 0.332, cy + Math.sin(a + 0.10) * 0.332, cz];
    const tp = [Math.cos(a + 0.035) * 0.445, cy + Math.sin(a + 0.035) * 0.445, cz];
    _cosTriBoth(mb, b0, b1, tp, k % 2 ? C.ghost : C.deepBlue, 3.2, 0.1);
    _cosBeamBox(mb, [ca * 0.33, cy + sa * 0.33, cz], tp, 0.022, 0.025, C.ghost, 2.6, 0.1);
  }
  // ghost flame wisps trailing below the wheel
  for (const sx of [-1, 1]) {
    _cosBeamBox(mb, [sx * 0.10, cy - 0.32, cz], [sx * 0.16, cy - 0.52, cz - 0.03], 0.06, 0.02, C.ghost, 2.2, 0);
    _cosBeamBox(mb, [sx * 0.20, cy - 0.25, cz], [sx * 0.28, cy - 0.44, cz - 0.02], 0.045, 0.018, C.deepBlue, 2.0, 0);
  }
  // floating rune shards
  mb.box(0, cy - 0.44, cz - 0.02, 0.035, 0.035, 0.02, C.ghost, 4.0, 0, 0.7, 0.5, 0.4);
  mb.box(-0.32, cy + 0.30, cz - 0.02, 0.03, 0.03, 0.02, C.goldHi, 3.8, 0.2, 0.6, 0.6, 0.3);
  mb.box(0.33, cy - 0.26, cz - 0.02, 0.03, 0.03, 0.02, C.ghost, 3.8, 0.2, 0.6, 0.4, 0.6);
}

function _buildBackWings(mb) {
  const C = _MC;
  // central holo projector spine
  mb.box(0, 0.46, -0.13, 0.16, 0.26, 0.08, C.gunmetal, 0, 0.85, 0.42, 0, 0);
  mb.box(0, 0.50, -0.175, 0.11, 0.07, 0.045, C.cyanHi, 3.4, 0.2, 0.42, 0, 0);
  mb.sphere(0, 0.50, -0.20, 0.04, 0.04, 0.03, C.cyanHi, 4.8, 0.1, 7, 4);

  // layered holo feather (wing blades lie mostly in the XY plane above/behind back:
  // thickness along local beam x ≈ z, in-plane width along local beam y)
  const feather = (p0, p1, w, c, coreC, emis) => {
    _cosBeamBox(mb, p0, p1, 0.024, w, c, emis, 0.15);
    _cosBeamBox(mb, p0, p1, 0.04, w * 0.34, coreC, Math.min(5.2, emis + 1.6), 0.05);
    mb.sphere(p1[0], p1[1], p1[2], 0.028, 0.036, 0.028, coreC, 4.8, 0, 6, 4);
  };
  for (const sx of [-1, 1]) {
    // energy spine from projector to wing root
    _cosBeamBox(mb, [sx * 0.07, 0.50, -0.14], [sx * 0.28, 0.60, -0.24], 0.045, 0.06, C.gunmetal, 0.2, 0.85);
    _cosBeamBox(mb, [sx * 0.08, 0.50, -0.15], [sx * 0.27, 0.60, -0.25], 0.018, 0.07, C.cyanHi, 4.0, 0.1);
    // primary upper wings
    feather([sx * 0.25, 0.60, -0.24], [sx * 0.78, 0.95, -0.37], 0.17, C.cyan, C.cyanHi, 3.2);
    feather([sx * 0.27, 0.57, -0.23], [sx * 0.66, 0.99, -0.39], 0.09, C.violet, C.white, 2.8);
    // middle wings
    feather([sx * 0.26, 0.52, -0.22], [sx * 0.87, 0.58, -0.34], 0.15, C.cyan, C.cyanHi, 3.4);
    feather([sx * 0.25, 0.49, -0.21], [sx * 0.72, 0.44, -0.32], 0.10, C.deepBlue, C.cyanHi, 2.6);
    // lower wings
    feather([sx * 0.22, 0.44, -0.19], [sx * 0.68, 0.20, -0.31], 0.12, C.cyan, C.cyanHi, 3.0);
    feather([sx * 0.18, 0.42, -0.18], [sx * 0.52, 0.10, -0.27], 0.075, C.violet, C.white, 2.6);
    // short secondary feathers near root
    feather([sx * 0.18, 0.54, -0.20], [sx * 0.47, 0.83, -0.30], 0.075, C.cyan, C.cyanHi, 2.8);
    feather([sx * 0.12, 0.38, -0.17], [sx * 0.34, 0.12, -0.24], 0.06, C.deepBlue, C.cyanHi, 2.4);
    // wing joint nodes
    mb.sphere(sx * 0.27, 0.58, -0.24, 0.045, 0.045, 0.035, C.cyanHi, 4.4, 0.1, 7, 4);
    mb.torus(sx * 0.27, 0.58, -0.24, 0.07, 0.014, 'z', C.cyan, 3.4, 0.2, 10, 4);
    // floating holo motes
    mb.sphere(sx * 0.55, 0.90, -0.34, 0.022, 0.022, 0.022, C.cyanHi, 4.8, 0, 5, 4);
    mb.sphere(sx * 0.74, 0.70, -0.33, 0.018, 0.018, 0.018, C.white, 4.6, 0, 5, 4);
    mb.sphere(sx * 0.50, 0.32, -0.27, 0.02, 0.02, 0.02, C.violet, 4.4, 0, 5, 4);
  }
}

function _buildBackInfernoWings(mb) {
  const C = _MC;
  // central obsidian spine + gold yoke + molten core
  mb.box(0, 0.45, -0.125, 0.24, 0.34, 0.11, C.obsidian, 0, 0.90, 0.42, 0, 0);
  mb.box(0, 0.50, -0.165, 0.32, 0.065, 0.07, C.gold, 1.6, 0.92, 0.42, 0, 0);
  mb.box(0, 0.36, -0.16, 0.26, 0.05, 0.06, C.goldDim, 1.0, 0.90, 0.42, 0, 0);
  mb.torus(0, 0.50, -0.20, 0.085, 0.016, 'z', C.goldHi, 2.4, 0.90, 12, 4);
  mb.sphere(0, 0.50, -0.205, 0.05, 0.05, 0.035, C.lavaHot, 4.8, 0.15, 8, 5);

  // obsidian-gold lava feather (wings lie mostly in XY plane: thickness first, in-plane width second)
  const feather = (p0, p1, w, emis) => {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / len, uy = dy / len, uz = dz / len;
    // obsidian blade body
    _cosBeamBox(mb, p0, p1, 0.03, w, C.obsidian, 0.04, 0.88);
    // gold edge rails (protrude in z, offset perpendicular in the XY plane)
    const px = -uy, py = ux;
    const off = Math.max(0.02, w * 0.42);
    for (const s of [-1, 1]) {
      _cosBeamBox(mb,
        [p0[0] + px * off * s, p0[1] + py * off * s, p0[2]],
        [p1[0] + px * off * s, p1[1] + py * off * s, p1[2]],
        0.044, 0.026, C.gold, 2.0, 0.92);
    }
    // crimson/lava vein core protruding through both faces
    _cosBeamBox(mb, p0, p1, 0.056, Math.max(0.026, w * 0.26), C.lava, emis, 0.15);
    _cosBeamBox(mb,
      [lerp(p0[0], p1[0], 0.15), lerp(p0[1], p1[1], 0.15), lerp(p0[2], p1[2], 0.15)],
      [lerp(p0[0], p1[0], 0.85), lerp(p0[1], p1[1], 0.85), lerp(p0[2], p1[2], 0.85)],
      0.062, Math.max(0.012, w * 0.10), C.lavaHot, Math.min(5.2, emis + 0.8), 0.1);
    // pointed obsidian tip fang
    const tipLen = Math.max(0.10, w * 0.55);
    const tip = [p1[0] + ux * tipLen, p1[1] + uy * tipLen, p1[2] + uz * 0.05];
    _cosBeamBox(mb, p1, tip, 0.028, Math.max(0.03, w * 0.30), C.obsidianHi, 0.2, 0.90);
    _cosBeamBox(mb, p1, tip, 0.04, Math.max(0.014, w * 0.12), C.lavaHot, 4.4, 0.1);
    mb.sphere(tip[0], tip[1], tip[2], 0.018, 0.022, 0.018, C.lavaHot, 4.6, 0.1, 5, 4);
  };

  const bone = (p0, p1, r0, r1) => {
    mb.cylinder(p0, p1, r0, r1, C.obsidian, 0.02, 0.92, 7, true);
  };
  const joint = (p, r) => {
    mb.sphere(p[0], p[1], p[2], r, r, r * 0.85, C.gold, 1.8, 0.92, 8, 5);
    mb.sphere(p[0], p[1], p[2] - 0.025, r * 0.45, r * 0.45, r * 0.45, C.lavaHot, 4.2, 0.1, 6, 4);
  };

  for (const sx of [-1, 1]) {
    // ---- wing 1 (upper, largest) ----
    const w1a = [sx * 0.12, 0.58, -0.17];
    const w1b = [sx * 0.42, 0.76, -0.25];
    const w1c = [sx * 0.88, 1.02, -0.39];
    bone(w1a, w1b, 0.050, 0.038);
    bone(w1b, w1c, 0.038, 0.016);
    joint(w1b, 0.060);
    feather(w1b, [sx * 0.80, 0.80, -0.36], 0.15, 3.6);
    feather([sx * 0.30, 0.67, -0.22], [sx * 0.68, 0.56, -0.31], 0.13, 3.4);
    feather([sx * 0.24, 0.64, -0.21], [sx * 0.52, 0.42, -0.27], 0.11, 3.2);
    feather([sx * 0.58, 0.84, -0.31], [sx * 1.00, 0.92, -0.40], 0.10, 3.8);
    mb.cylinder(w1c, [sx * 0.94, 1.14, -0.41], 0.026, 0.006, C.gold, 2.2, 0.90, 6, true);

    // ---- wing 2 (middle) ----
    const w2a = [sx * 0.12, 0.46, -0.16];
    const w2b = [sx * 0.46, 0.52, -0.25];
    const w2c = [sx * 0.94, 0.56, -0.35];
    bone(w2a, w2b, 0.048, 0.036);
    bone(w2b, w2c, 0.036, 0.014);
    joint(w2b, 0.056);
    feather(w2b, [sx * 0.88, 0.34, -0.34], 0.14, 3.8);
    feather([sx * 0.34, 0.49, -0.22], [sx * 0.72, 0.28, -0.30], 0.13, 3.4);
    feather([sx * 0.24, 0.46, -0.20], [sx * 0.50, 0.22, -0.26], 0.10, 3.0);
    feather([sx * 0.66, 0.54, -0.29], [sx * 1.06, 0.44, -0.37], 0.09, 3.8);
    mb.cylinder(w2c, [sx * 1.02, 0.62, -0.37], 0.024, 0.005, C.gold, 2.2, 0.90, 6, true);

    // ---- wing 3 (lower) ----
    const w3a = [sx * 0.10, 0.36, -0.15];
    const w3b = [sx * 0.36, 0.28, -0.23];
    const w3c = [sx * 0.78, -0.02, -0.32];
    bone(w3a, w3b, 0.044, 0.034);
    bone(w3b, w3c, 0.034, 0.012);
    joint(w3b, 0.050);
    feather(w3b, [sx * 0.68, 0.08, -0.30], 0.12, 3.4);
    feather([sx * 0.28, 0.31, -0.21], [sx * 0.54, 0.08, -0.27], 0.11, 3.2);
    feather([sx * 0.50, 0.16, -0.27], [sx * 0.86, -0.16, -0.34], 0.09, 3.6);
    mb.cylinder(w3c, [sx * 0.84, -0.12, -0.34], 0.022, 0.005, C.gold, 2.2, 0.90, 6, true);

    // floating ember shards around the wings
    mb.box(sx * 0.54, 1.10, -0.36, 0.035, 0.035, 0.025, C.lavaHot, 4.6, 0.1, 0.7, 0.6, 0.4);
    mb.box(sx * 0.92, 0.74, -0.40, 0.032, 0.032, 0.024, C.lava, 4.4, 0.1, 0.5, 0.5, 0.3);
    mb.box(sx * 0.70, 0.20, -0.34, 0.030, 0.030, 0.022, C.goldHi, 4.2, 0.2, 0.6, 0.4, 0.5);
    mb.box(sx * 0.40, 0.98, -0.30, 0.026, 0.026, 0.020, C.goldHi, 4.0, 0.2, 0.4, 0.6, 0.5);
    mb.box(sx * 0.82, 0.18, -0.32, 0.026, 0.026, 0.020, C.lavaHot, 4.2, 0.1, 0.5, 0.3, 0.6);
  }
}

// ---- WEAPONS (right arm local space, hand = [0.09, -0.40, 0.40]) ----------

function _buildWpnPipe(mb) {
  const C = _MC;
  const pGripA = [0.085, -0.425, 0.24];
  const pGripB = [0.105, -0.35, 0.56];
  const pMid = [0.18, -0.22, 1.25];
  const pHead0 = [0.20, -0.18, 1.52];
  const pHead1 = [0.23, -0.12, 1.75];
  // rubber grip + wrap rings
  mb.cylinder(pGripA, pGripB, 0.058, 0.062, C.rubber, 0, 0.25, 8, true);
  for (let k = 0; k < 3; k++) {
    const t = 0.14 + k * 0.28;
    const a = [lerp(pGripA[0], pGripB[0], t), lerp(pGripA[1], pGripB[1], t), lerp(pGripA[2], pGripB[2], t)];
    const b = [lerp(pGripA[0], pGripB[0], t + 0.08), lerp(pGripA[1], pGripB[1], t + 0.08), lerp(pGripA[2], pGripB[2], t + 0.08)];
    mb.cylinder(a, b, 0.066, 0.066, C.steel, 0, 0.90, 8, false);
  }
  mb.sphere(pGripA[0], pGripA[1] - 0.005, pGripA[2] - 0.01, 0.052, 0.052, 0.045, C.steel, 0, 0.92, 6, 4);
  // heavy chrome pipe shaft + oversized head
  mb.cylinder(pGripB, pMid, 0.046, 0.050, C.chrome, 0.05, 0.96, 8, true);
  mb.cylinder(pMid, pHead0, 0.050, 0.054, C.chrome, 0.05, 0.96, 8, true);
  mb.cylinder(pHead0, pHead1, 0.084, 0.090, C.chrome, 0.08, 0.96, 8, true);
  mb.cylinder(pHead1, [0.238, -0.095, 1.82], 0.090, 0.062, C.steel, 0, 0.92, 8, true);
  // coupling collars
  mb.cylinder([0.10, -0.365, 0.52], [0.11, -0.335, 0.60], 0.070, 0.070, C.gunmetal, 0, 0.95, 8, true);
  mb.cylinder([0.172, -0.238, 1.19], [0.188, -0.202, 1.31], 0.072, 0.072, C.gunmetal, 0, 0.95, 8, true);
  mb.cylinder([0.192, -0.19, 1.44], [0.204, -0.17, 1.52], 0.100, 0.100, C.gunmetal, 0, 0.95, 8, true);
  // glowing pressure collar + white hot ring
  mb.cylinder([0.187, -0.20, 1.33], [0.194, -0.186, 1.41], 0.062, 0.062, C.cyan, 3.6, 0.25, 8, false);
  mb.cylinder([0.204, -0.168, 1.52], [0.208, -0.16, 1.56], 0.064, 0.064, C.cyanHi, 4.4, 0.2, 8, false);
  // plasma strip running along the shaft
  _cosBeamBox(mb, [0.168, -0.272, 0.82], [0.197, -0.10, 1.30], 0.02, 0.03, C.cyan, 3.8, 0);
  _cosBeamBox(mb, [0.203, -0.05, 1.62], [0.224, -0.02, 1.72], 0.022, 0.032, C.cyanHi, 4.4, 0);
  // cross-bolt near the head
  mb.cylinder([0.09, -0.15, 1.62], [0.32, -0.15, 1.62], 0.028, 0.028, C.steel, 0, 0.95, 6, true);
  mb.sphere(0.325, -0.15, 1.62, 0.036, 0.036, 0.036, C.gunmetal, 0, 0.95, 6, 4);
  mb.sphere(0.085, -0.15, 1.62, 0.036, 0.036, 0.036, C.gunmetal, 0, 0.95, 6, 4);
}

function _buildWpnChain(mb) {
  const C = _MC;
  // handle + guard coil
  mb.cylinder([0.085, -0.425, 0.22], [0.105, -0.36, 0.50], 0.044, 0.040, C.gunmetal, 0, 0.90, 7, true);
  mb.box(0.105, -0.39, 0.36, 0.09, 0.09, 0.16, C.rubber, 0, 0.25, -0.25, 0, 0);
  mb.cylinder([0.105, -0.36, 0.50], [0.112, -0.34, 0.58], 0.062, 0.052, C.steel, 0.1, 0.90, 8, true);
  mb.torus(0.112, -0.34, 0.56, 0.05, 0.014, 'z', C.cyan, 3.4, 0.2, 10, 4);
  // zigzag plasma chain
  const pts = [
    [0.112, -0.335, 0.58],
    [0.185, -0.29, 0.74],
    [0.025, -0.21, 0.90],
    [0.205, -0.13, 1.07],
    [0.015, -0.04, 1.24],
    [0.165, 0.045, 1.41],
    [0.095, 0.095, 1.56],
  ];
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1];
    mb.cylinder(a, b, 0.022, 0.020, C.steel, 0.1, 0.90, 6, true);
    const mx = (a[0] + b[0]) * 0.5, my = (a[1] + b[1]) * 0.5, mz = (a[2] + b[2]) * 0.5;
    const axis = k % 2 === 0 ? 'z' : 'x';
    mb.torus(mx, my, mz, 0.062, 0.020, axis, C.gunmetal, 0.1, 0.88, 10, 4);
    mb.torus(mx, my, mz, 0.036, 0.009, axis, C.cyan, 4.2, 0.1, 8, 3);
    // crackling plasma arcs
    if (k % 2 === 1) {
      _cosBeamBox(mb, [mx, my, mz], [mx + 0.10, my + 0.09, mz - 0.03], 0.016, 0.02, C.cyanHi, 4.6, 0);
      _cosBeamBox(mb, [mx + 0.04, my - 0.02, mz], [mx - 0.07, my - 0.10, mz + 0.04], 0.012, 0.016, C.cyanHi, 4.2, 0);
    }
  }
  // plasma core at chain end
  const e = pts[pts.length - 1];
  mb.sphere(e[0], e[1] + 0.01, e[2] + 0.02, 0.08, 0.08, 0.10, C.cyan, 3.4, 0.2, 9, 5);
  mb.sphere(e[0], e[1] + 0.01, e[2] + 0.04, 0.05, 0.05, 0.07, C.cyanHi, 4.8, 0.1, 8, 4);
  // plasma blade tip
  mb.cylinder([e[0], e[1] + 0.02, e[2] + 0.06], [e[0] + 0.035, e[1] + 0.16, e[2] + 0.46], 0.055, 0.008, C.cyan, 4.0, 0.1, 8, true);
  mb.cylinder([e[0], e[1] + 0.02, e[2] + 0.08], [e[0] + 0.032, e[1] + 0.15, e[2] + 0.42], 0.024, 0.004, C.white, 5.0, 0, 6, true);
  // dark cage fins around the core
  for (const sx of [-1, 1]) {
    mb.cylinder([e[0] + sx * 0.055, e[1] - 0.05, e[2] - 0.02], [e[0] + sx * 0.10, e[1] + 0.09, e[2] + 0.16], 0.022, 0.004, C.gunmetal, 0, 0.90, 5, true);
  }
  // arc forks at the tip
  _cosBeamBox(mb, [e[0] + 0.01, e[1] + 0.10, e[2] + 0.26], [e[0] + 0.16, e[1] + 0.22, e[2] + 0.38], 0.014, 0.018, C.cyanHi, 4.6, 0);
  _cosBeamBox(mb, [e[0] + 0.01, e[1] + 0.08, e[2] + 0.22], [e[0] - 0.12, e[1] + 0.18, e[2] + 0.32], 0.014, 0.018, C.cyanHi, 4.4, 0);
}

function _buildWpnDragonBlade(mb) {
  const C = _MC;
  // grip + gold pommel
  mb.cylinder([0.088, -0.425, 0.24], [0.10, -0.365, 0.50], 0.042, 0.040, C.rubber, 0, 0.60, 7, true);
  for (let k = 0; k < 3; k++) {
    const t = 0.2 + k * 0.3;
    mb.cylinder(
      [lerp(0.088, 0.10, t), lerp(-0.425, -0.365, t), lerp(0.24, 0.50, t)],
      [lerp(0.088, 0.10, t + 0.07), lerp(-0.425, -0.365, t + 0.07), lerp(0.24, 0.50, t + 0.07)],
      0.048, 0.048, C.goldDim, 1.4, 0.85, 7, false);
  }
  mb.sphere(0.086, -0.435, 0.225, 0.055, 0.055, 0.05, C.gold, 1.6, 0.88, 7, 4);
  mb.torus(0.086, -0.45, 0.205, 0.042, 0.012, 'z', C.goldHi, 2.2, 0.85, 8, 4);

  // ornate dragon-fang crossguard
  const g = [0.105, -0.34, 0.565];
  mb.box(g[0], g[1], g[2], 0.32, 0.07, 0.10, C.gold, 1.8, 0.86, -0.2, 0, 0);
  mb.box(g[0], g[1] + 0.01, g[2] + 0.03, 0.20, 0.09, 0.075, C.crimsonDark, 0.2, 0.75, -0.2, 0, 0);
  mb.sphere(g[0], g[1] + 0.035, g[2] + 0.075, 0.04, 0.04, 0.03, C.lavaHot, 4.6, 0.15, 8, 4);
  for (const sx of [-1, 1]) {
    mb.cylinder([g[0] + sx * 0.13, g[1] + 0.02, g[2]], [g[0] + sx * 0.22, g[1] + 0.16, g[2] + 0.10], 0.036, 0.006, C.goldHi, 2.6, 0.85, 6, true);
    mb.cylinder([g[0] + sx * 0.08, g[1] + 0.02, g[2] + 0.02], [g[0] + sx * 0.14, g[1] + 0.13, g[2] + 0.06], 0.026, 0.004, C.gold, 2.0, 0.85, 5, true);
    mb.sphere(g[0] + sx * 0.13, g[1] + 0.02, g[2] + 0.005, 0.028, 0.028, 0.024, C.goldHi, 2.2, 0.88, 5, 4);
  }

  // curved crimson blade in 3 tapered segments
  const p0 = [0.108, -0.31, 0.64];
  const p1 = [0.13, -0.285, 1.12];
  const p2 = [0.155, -0.22, 1.62];
  const p3 = [0.185, -0.12, 2.10];
  const tipEnd = [0.195, -0.05, 2.30];
  _cosBeamBox(mb, p0, p1, 0.16, 0.036, C.crimsonDark, 0.25, 0.85);
  _cosBeamBox(mb, p1, p2, 0.135, 0.032, [0.52, 0.06, 0.03], 0.7, 0.80);
  _cosBeamBox(mb, p2, p3, 0.075, 0.026, C.crimson, 2.4, 0.40);
  mb.cylinder(p3, tipEnd, 0.036, 0.004, C.lavaHot, 4.4, 0.15, 7, true);

  // molten core strip + white-hot centreline (protrude on both faces)
  _cosBeamBox(mb, p0, p3, 0.036, 0.050, C.lavaHot, 4.6, 0.1);
  _cosBeamBox(mb, [0.108, -0.30, 0.66], [0.183, -0.125, 2.04], 0.014, 0.058, [1.0, 0.9, 0.6], 5.2, 0);
  _cosBeamBox(mb, p3, tipEnd, 0.016, 0.040, [1.0, 0.9, 0.6], 5.2, 0);

  // flame serrations sweeping off the back edge (+x), bases embedded in the blade
  const serr = [
    [0.186, -0.30, 0.82, 0.09, 0.11],
    [0.190, -0.288, 1.04, 0.11, 0.14],
    [0.192, -0.268, 1.27, 0.10, 0.13],
    [0.190, -0.236, 1.50, 0.085, 0.11],
    [0.186, -0.198, 1.72, 0.07, 0.09],
    [0.200, -0.158, 1.92, 0.055, 0.07],
  ];
  for (let i = 0; i < serr.length; i++) {
    const s = serr[i];
    _cosBeamBox(mb, [s[0], s[1], s[2]], [s[0] + s[3], s[1] + s[4], s[2] - 0.06], 0.03, 0.045, i % 2 ? C.lava : C.crimson, 3.0 + i * 0.18, 0.1);
  }
  // glowing runes embedded along the blade
  for (const r of [[0.128, -0.27, 0.92], [0.19, -0.20, 1.38], [0.23, -0.13, 1.78]]) {
    mb.box(r[0], r[1], r[2], 0.045, 0.028, 0.026, C.lavaHot, 5.0, 0, 0.05, 0, 0);
  }
  // dragon-head pommel horn accents
  mb.sphere(0.075, -0.42, 0.215, 0.026, 0.026, 0.03, C.lava, 3.6, 0.1, 6, 4);
  mb.sphere(0.10, -0.43, 0.218, 0.026, 0.026, 0.03, C.lava, 3.6, 0.1, 6, 4);
}

function _buildWpnYunqueHalberd(mb) {
  const C = _MC;
  const butt = [0.088, -0.43, 0.18];
  const handP = [0.098, -0.38, 0.40];
  const mid = [0.126, -0.24, 1.26];
  const top = [0.15, -0.12, 2.10];
  // shaft in 3 sections
  mb.cylinder(butt, handP, 0.036, 0.034, C.rubber, 0, 0.25, 7, true);
  mb.cylinder(handP, mid, 0.034, 0.032, [0.04, 0.13, 0.16], 0.05, 0.88, 7, true);
  mb.cylinder(mid, top, 0.032, 0.028, [0.05, 0.17, 0.20], 0.05, 0.88, 7, true);
  // butt spike
  mb.cylinder(butt, [0.078, -0.50, 0.02], 0.036, 0.008, C.steel, 0.1, 0.90, 6, true);
  // grip wraps + gold bands
  for (let k = 0; k < 3; k++) {
    const t = 0.14 + k * 0.22;
    mb.cylinder(
      [lerp(handP[0], mid[0], t), lerp(handP[1], mid[1], t), lerp(handP[2], mid[2], t)],
      [lerp(handP[0], mid[0], t + 0.06), lerp(handP[1], mid[1], t + 0.08), lerp(handP[2], mid[2], t + 0.18)],
      0.040, 0.040, C.goldDim, 0.8, 0.85, 7, false);
  }
  mb.cylinder([0.12, -0.30, 1.12], [0.13, -0.21, 1.32], 0.048, 0.048, C.gold, 1.6, 0.88, 8, true);
  const mount = [0.15, -0.14, 2.00];
  mb.cylinder([0.144, -0.19, 1.90], [0.152, -0.10, 2.10], 0.056, 0.050, C.gold, 1.8, 0.88, 8, true);
  mb.sphere(mount[0], mount[1], mount[2], 0.06, 0.07, 0.06, C.gunmetal, 0, 0.90, 7, 4);

  // frost spear tip
  const tipBase = [0.15, -0.12, 2.10];
  const tipEnd = [0.172, 0.04, 2.56];
  _cosBeamBox(mb, tipBase, tipEnd, 0.09, 0.035, C.ice, 3.2, 0.30);
  _cosBeamBox(mb, tipBase, tipEnd, 0.034, 0.050, C.iceHi, 4.8, 0.1);
  mb.cylinder(tipEnd, [0.18, 0.13, 2.78], 0.038, 0.004, C.iceHi, 4.8, 0.1, 6, true);

  // crescent frost halberd blade sweeping inward (-x) and down
  const b0 = [0.15, -0.14, 2.00];
  const b1 = [-0.15, -0.02, 2.03];
  const b2 = [-0.42, -0.10, 2.04];
  const b3 = [-0.58, -0.34, 2.03];
  const b4 = [-0.42, -0.52, 2.02];
  const cres = [[b0, b1, 0.15, 0.3], [b1, b2, 0.14, 0.7], [b2, b3, 0.12, 1.2], [b3, b4, 0.075, 1.8]];
  for (let i = 0; i < cres.length; i++) {
    const [a, b, w, e] = cres[i];
    _cosBeamBox(mb, a, b, 0.032, w, C.ice, 2.2 + e, 0.55);
    _cosBeamBox(mb, a, b, 0.048, Math.max(0.022, w * 0.26), i < 2 ? C.iceHi : C.white, 4.2 + i * 0.2, 0.1);
  }
  // dark steel spine rails on outer curve
  for (let i = 0; i < 2; i++) {
    const a = cres[i][0], b = cres[i][1];
    _cosBeamBox(mb, [a[0], a[1] + 0.055, a[2] - 0.02], [b[0], b[1] + 0.055, b[2] - 0.02], 0.04, 0.035, C.steel, 0.2, 0.88);
  }
  // frost crystal cluster around the mount
  const crys = [
    [[0.10, -0.20, 2.02], [0.02, -0.26, 2.22], 0.032],
    [[0.16, -0.20, 2.00], [0.24, -0.30, 2.20], 0.028],
    [[0.14, -0.08, 2.08], [0.20, 0.06, 2.26], 0.028],
    [[0.12, -0.12, 2.02], [0.02, -0.06, 2.20], 0.026],
    [[-0.20, -0.20, 2.02], [-0.30, -0.02, 2.12], 0.030],
  ];
  for (let i = 0; i < crys.length; i++) {
    const c = crys[i];
    mb.cylinder(c[0], c[1], c[2], 0.004, C.ice, 4.0, 0.15, 6, true);
  }
  // jade tassel hanging from mount
  mb.torus(mount[0], mount[1] - 0.06, mount[2], 0.03, 0.01, 'z', C.goldHi, 2.0, 0.85, 8, 4);
  _cosBeamBox(mb, [mount[0], mount[1] - 0.06, mount[2]], [mount[0] - 0.03, mount[1] - 0.30, mount[2] - 0.06], 0.024, 0.02, C.jade, 3.0, 0.15);
  _cosBeamBox(mb, [mount[0], mount[1] - 0.06, mount[2]], [mount[0] + 0.04, mount[1] - 0.24, mount[2] - 0.01], 0.02, 0.018, C.jade, 2.8, 0.15);
  mb.sphere(mount[0] - 0.03, mount[1] - 0.31, mount[2] - 0.06, 0.022, 0.022, 0.022, C.iceHi, 3.8, 0.1, 5, 4);
  // floating ice motes
  mb.sphere(-0.30, 0.06, 2.10, 0.02, 0.02, 0.02, C.iceHi, 4.4, 0, 5, 4);
  mb.sphere(-0.56, -0.22, 2.10, 0.018, 0.018, 0.018, C.ice, 4.2, 0, 5, 4);
  mb.sphere(-0.52, -0.56, 2.06, 0.016, 0.016, 0.016, C.jade, 4.0, 0, 5, 4);
}

function _buildWpnAbyssScythe(mb) {
  const C = _MC;
  const butt = [0.082, -0.45, 0.08];
  const handP = [0.096, -0.40, 0.38];
  const mid = [0.126, -0.24, 1.18];
  const top = [0.16, -0.08, 2.05];
  // shaft in 3 sections
  mb.cylinder(butt, handP, 0.038, 0.034, C.rubber, 0, 0.25, 7, true);
  mb.cylinder(handP, mid, 0.033, 0.031, [0.03, 0.06, 0.14], 0, 0.88, 7, true);
  mb.cylinder(mid, top, 0.031, 0.028, [0.035, 0.075, 0.17], 0.05, 0.88, 7, true);
  // butt spike
  mb.cylinder(butt, [0.072, -0.52, -0.02], 0.038, 0.008, C.steel, 0.1, 0.90, 6, true);
  // rune bands along shaft
  for (const t of [0.26, 0.52, 0.76]) {
    const p = [lerp(handP[0], top[0], t), lerp(handP[1], top[1], t), lerp(handP[2], top[2], t)];
    mb.cylinder(p, [p[0] + 0.003, p[1] + 0.07, p[2] + 0.16], 0.042, 0.042, C.gunmetal, 0, 0.90, 7, true);
    mb.cylinder([p[0], p[1] + 0.012, p[2] + 0.028], [p[0] + 0.001, p[1] + 0.042, p[2] + 0.095], 0.045, 0.045, C.ghost, 3.0, 0.1, 7, false);
  }
  // mount housing + bioluminescent core
  mb.box(0.16, -0.10, 2.04, 0.12, 0.12, 0.16, C.gunmetal, 0, 0.90, -0.3, 0, 0);
  mb.sphere(0.16, -0.09, 2.12, 0.045, 0.045, 0.035, C.ghost, 4.4, 0.15, 7, 4);
  // counter hook spike pointing out (+x)
  _cosBeamBox(mb, [0.17, -0.09, 2.02], [0.36, -0.25, 1.98], 0.055, 0.08, C.gunmetal, 0.05, 0.90);
  _cosBeamBox(mb, [0.36, -0.25, 1.98], [0.42, -0.40, 1.94], 0.03, 0.035, C.ghost, 3.0, 0.15);

  // huge crescent scythe sweeping inward (-x) and curving down
  const arc = [
    [0.15, -0.06, 2.04],
    [-0.24, 0.02, 2.07],
    [-0.56, -0.10, 2.08],
    [-0.78, -0.38, 2.06],
    [-0.70, -0.66, 2.02],
  ];
  const widths = [0.17, 0.18, 0.15, 0.10];
  const cols = [[0.06, 0.22, 0.42], [0.07, 0.42, 0.55], [0.10, 0.68, 0.68], [0.16, 0.90, 0.78]];
  for (let i = 0; i < arc.length - 1; i++) {
    const a = arc[i], b = arc[i + 1], w = widths[i];
    _cosBeamBox(mb, a, b, 0.034, w, cols[i], 1.2 + i * 0.8, 0.55);
    // ghost-green cutting edge
    _cosBeamBox(mb, a, b, 0.052, Math.max(0.02, w * 0.24), i >= 2 ? C.white : C.ghost, 4.0 + i * 0.3, 0.1);
    // deep-blue spine rail along outer (top) edge
    _cosBeamBox(mb, [a[0], a[1] + w * 0.42, a[2] - 0.01], [b[0], b[1] + w * 0.42, b[2] - 0.01], 0.042, 0.032, C.deepBlue, 1.0, 0.85);
  }
  // wave crest fins along top of blade
  const fins = [
    [[-0.20, 0.06, 2.06], [-0.30, 0.26, 2.04], 0.055, 0.035],
    [[-0.50, -0.02, 2.06], [-0.62, 0.20, 2.03], 0.048, 0.030],
    [[-0.70, -0.32, 2.04], [-0.88, -0.18, 2.00], 0.040, 0.026],
  ];
  for (let i = 0; i < fins.length; i++) {
    const f = fins[i];
    _cosBeamBox(mb, f[0], f[1], f[3], f[2], C.ghost, 3.4, 0.2);
  }
  // scythe tip spike
  mb.cylinder(arc[4], [-0.60, -0.86, 1.98], 0.04, 0.006, C.ghost, 4.2, 0.15, 6, true);
  // ghost mist motes along the blade
  const motes = [
    [-0.34, 0.22, 2.08, 0.022], [-0.68, 0.06, 2.06, 0.020],
    [-0.86, -0.30, 2.04, 0.020], [-0.60, -0.56, 2.03, 0.018],
    [0.30, -0.06, 2.10, 0.018],
  ];
  for (let i = 0; i < motes.length; i++) {
    const m = motes[i];
    mb.sphere(m[0], m[1], m[2], m[3], m[3], m[3], C.ghost, 4.4, 0, 5, 4);
  }
}

function _buildWpnHellGreatsword(mb) {
  const C = _MC;
  // grip + gold wrap rings + obsidian pommel spike
  const gripA = [0.088, -0.44, 0.20];
  const gripB = [0.10, -0.36, 0.56];
  mb.cylinder(gripA, gripB, 0.044, 0.050, [0.07, 0.02, 0.02], 0, 0.55, 8, true);
  for (let k = 0; k < 3; k++) {
    const t = 0.18 + k * 0.3;
    mb.cylinder(
      [lerp(gripA[0], gripB[0], t), lerp(gripA[1], gripB[1], t), lerp(gripA[2], gripB[2], t)],
      [lerp(gripA[0], gripB[0], t + 0.08), lerp(gripA[1], gripB[1], t + 0.08), lerp(gripA[2], gripB[2], t + 0.08)],
      0.056, 0.056, C.gold, 1.4, 0.90, 8, false);
  }
  mb.sphere(0.088, -0.455, 0.18, 0.065, 0.06, 0.065, C.gold, 1.8, 0.90, 8, 5);
  mb.cylinder([0.088, -0.46, 0.18], [0.082, -0.56, 0.03], 0.038, 0.008, C.obsidian, 0.03, 0.92, 6, true);
  mb.torus(0.088, -0.445, 0.22, 0.06, 0.014, 'z', C.goldHi, 2.2, 0.9, 10, 4);

  // wide obsidian-gold crossguard with demon horns
  const g = [0.105, -0.32, 0.62];
  mb.box(g[0], g[1] + 0.005, g[2], 0.48, 0.085, 0.11, C.gold, 1.8, 0.90, -0.18, 0, 0);
  mb.box(g[0], g[1] + 0.02, g[2] + 0.03, 0.20, 0.13, 0.13, C.obsidian, 0.04, 0.88, -0.18, 0, 0);
  mb.box(g[0], g[1] + 0.085, g[2] + 0.02, 0.15, 0.035, 0.09, C.goldHi, 2.4, 0.90, -0.18, 0, 0);
  // burning core gem in the guard + gold cage ring
  mb.sphere(g[0], g[1] + 0.06, g[2] + 0.08, 0.075, 0.075, 0.06, C.lavaHot, 4.8, 0.15, 9, 6);
  mb.sphere(g[0], g[1] + 0.06, g[2] + 0.105, 0.034, 0.034, 0.03, C.goldHi, 5.0, 0.1, 7, 4);
  mb.torus(g[0], g[1] + 0.06, g[2] + 0.08, 0.095, 0.013, 'z', C.goldHi, 2.6, 0.9, 12, 4);
  for (const sx of [-1, 1]) {
    // sweeping demon horns from guard tips
    const h0 = [g[0] + sx * 0.21, -0.30, 0.62];
    const h1 = [g[0] + sx * 0.36, -0.14, 0.68];
    const h2 = [g[0] + sx * 0.43, 0.04, 0.72];
    mb.cylinder(h0, h1, 0.048, 0.034, C.obsidian, 0.03, 0.92, 7, true);
    mb.cylinder(h1, h2, 0.034, 0.012, C.goldHi, 2.6, 0.85, 7, true);
    mb.sphere(h1[0], h1[1], h1[2], 0.040, 0.040, 0.036, C.gold, 1.8, 0.90, 6, 4);
    mb.sphere(h2[0], h2[1], h2[2], 0.022, 0.03, 0.022, C.lavaHot, 4.6, 0.1, 6, 4);
    // secondary downward hook
    mb.cylinder([g[0] + sx * 0.17, -0.29, 0.62], [g[0] + sx * 0.28, -0.44, 0.68], 0.030, 0.006, C.obsidianHi, 0.05, 0.90, 6, true);
    // gold guard end-caps
    mb.box(g[0] + sx * 0.225, g[1] + 0.01, g[2], 0.055, 0.10, 0.11, C.goldHi, 1.8, 0.90, -0.18, 0, 0);
  }

  // broad cracked obsidian blade in 3 segments
  const p0 = [0.105, -0.28, 0.70];
  const p1 = [0.13, -0.24, 1.28];
  const p2 = [0.16, -0.18, 1.84];
  const p3 = [0.19, -0.10, 2.28];
  const tipEnd = [0.20, -0.02, 2.62];
  _cosBeamBox(mb, p0, p1, 0.34, 0.055, C.obsidian, 0.03, 0.88);
  _cosBeamBox(mb, p1, p2, 0.30, 0.050, [0.04, 0.032, 0.045], 0.04, 0.88);
  _cosBeamBox(mb, p2, p3, 0.20, 0.042, C.obsidian, 0.05, 0.88);
  mb.cylinder(p3, tipEnd, 0.062, 0.004, C.obsidianHi, 0.2, 0.90, 6, true);

  // gold edge rails (left & right) running the blade length
  _cosBeamBox(mb, [0.105 - 0.155, -0.27, 0.72], [0.17 - 0.095, -0.11, 2.22], 0.036, 0.072, C.gold, 2.2, 0.92);
  _cosBeamBox(mb, [0.105 + 0.155, -0.27, 0.72], [0.17 + 0.095, -0.11, 2.22], 0.036, 0.072, C.gold, 2.2, 0.92);
  // dark-gold fuller spine
  _cosBeamBox(mb, p0, p3, 0.055, 0.068, C.goldDim, 1.0, 0.90);
  _cosBeamBox(mb, p3, tipEnd, 0.036, 0.050, C.goldHi, 2.8, 0.85);

  // molten lava crack network (protrudes through both faces)
  _cosBeamBox(mb, [0.105, -0.22, 0.80], [0.188, -0.12, 2.20], 0.046, 0.074, C.lavaHot, 4.4, 0.1);
  _cosBeamBox(mb, [0.11, -0.20, 0.86], [0.185, -0.13, 2.14], 0.016, 0.082, [1.0, 0.86, 0.55], 5.2, 0);
  _cosBeamBox(mb, p3, tipEnd, 0.020, 0.056, [1.0, 0.86, 0.55], 5.2, 0);
  // zigzag crack offshoots
  const cracks = [
    [[0.115, -0.20, 0.92], [0.22, -0.25, 1.02], 0.030, 4.0],
    [[0.13, -0.192, 1.16], [0.03, -0.21, 1.26], 0.028, 4.0],
    [[0.14, -0.17, 1.42], [0.27, -0.20, 1.52], 0.026, 3.8],
    [[0.155, -0.145, 1.68], [0.06, -0.15, 1.78], 0.026, 3.8],
    [[0.17, -0.12, 1.94], [0.28, -0.13, 2.02], 0.022, 3.6],
    [[0.18, -0.095, 2.14], [0.12, -0.08, 2.22], 0.020, 3.6],
  ];
  for (let i = 0; i < cracks.length; i++) {
    const c = cracks[i];
    _cosBeamBox(mb, c[0], c[1], c[2], 0.070, i % 2 ? C.lava : C.lavaHot, c[3], 0.1);
  }

  // jagged obsidian barbs on both blade edges: [z, halfWidth, barbLen, backLen]
  const barbs = [
    [0.95, 0.170, 0.105, 0.12], [1.28, 0.170, 0.100, 0.11], [1.58, 0.155, 0.090, 0.10],
    [1.86, 0.147, 0.080, 0.09], [2.12, 0.110, 0.070, 0.08],
  ];
  for (let i = 0; i < barbs.length; i++) {
    const b = barbs[i];
    const t = (b[0] - 0.70) / (2.28 - 0.70);
    const bx = lerp(0.105, 0.19, t);
    const by = lerp(-0.28, -0.10, t);
    for (const sx of [-1, 1]) {
      const x0 = bx + sx * (b[1] - 0.012);
      const x1 = bx + sx * (b[1] + b[2]);
      _cosBeamBox(mb, [x0, by, b[0]], [x1, by + 0.05, b[0] - b[3]], 0.045, 0.032, C.obsidianHi, 0.08, 0.90);
      _cosBeamBox(mb, [lerp(x0, x1, 0.58), by + 0.03, b[0] - b[3] * 0.58], [x1, by + 0.05, b[0] - b[3]], 0.05, 0.014, C.lavaHot, 4.0, 0.1);
    }
  }

  // floating ember shards around blade
  const embers = [
    [-0.16, -0.10, 1.10, 0.032], [0.40, -0.14, 1.34, 0.030],
    [-0.11, -0.02, 1.72, 0.028], [0.34, -0.02, 1.98, 0.026],
    [0.10, 0.14, 2.42, 0.028], [0.25, -0.28, 0.86, 0.026],
  ];
  for (let i = 0; i < embers.length; i++) {
    const e = embers[i];
    mb.box(e[0], e[1], e[2], e[3], e[3], e[3], i % 2 ? C.lavaHot : C.goldHi, 4.6, 0.1, 0.7, 0.5, 0.4);
  }
}
