// ==================== fx.js ====================
// ============================================================================
// fx.js — pure FX data & math: roles, shapes, phase curves, color ramps,
// frozen pilot descriptors and deterministic noise data. No GL dependencies.
// Loaded after math.js and before builder.js/cosmetics.js/render.js.
// ============================================================================

const FX_ROLE = { CORE: 0, SECONDARY: 1, AMBIENT: 2 };
const FX_SHAPE = {
  ROUND: 0, STREAK: 1, RING: 2, STAR: 3, SHARD: 4, FLAME: 5,
  RIBBON: 6, BLADE: 7, PETAL: 8, BOLT: 9, SMOKE: 10, BUBBLE: 11,
};
const FX_TIER = { FAST: 0, HIGH: 1, ULTRA: 2 };
const FX_SHAPE_FAMILY = [
  'round', 'sharp', 'round', 'sharp', 'broken', 'fluid',
  'fluid', 'sharp', 'fluid', 'sharp', 'broken', 'round',
];

// HDR ceilings per layer role (Core allows heavy-hit 2.2, others stay lower).
function fxRoleLimit(role) {
  return role === FX_ROLE.CORE ? 2.2 : (role === FX_ROLE.SECONDARY ? 1.35 : 0.6);
}
function fxTierIndex(id) {
  if (id === 'ultra') return FX_TIER.ULTRA;
  if (id === 'fast') return FX_TIER.FAST;
  return FX_TIER.HIGH;
}

// ---------------------------------------------------------------------------
// Three-phase timing curves (pure numeric; all inputs clamped to 0..1)
// ---------------------------------------------------------------------------
function fxEaseOutCubic(u) {
  const v = 1 - clamp(u, 0, 1);
  return 1 - v * v * v;
}
function fxEaseOutExpo(u) {
  const v = clamp(u, 0, 1);
  return v >= 1 ? 1 : 1 - Math.pow(2, -10 * v);
}
function fxEaseInOutSine(u) {
  const v = clamp(u, 0, 1);
  return 0.5 - 0.5 * Math.cos(Math.PI * v);
}
// Anticipation contracts (0.72→1), impact overshoots via easeOutExpo,
// dissipation eases back down with easeInOutSine.
function fxPhaseScale(t, aEnd, iEnd, overshoot) {
  const x = clamp(t, 0, 1);
  const a = clamp(aEnd, 0, 1);
  const i = clamp(iEnd, a, 1);
  const ov = Math.max(1, Number.isFinite(overshoot) ? overshoot : 1);
  if (x < a) {
    const u = a > 1e-6 ? x / a : 1;
    return 0.72 + 0.28 * fxEaseOutCubic(u);
  }
  if (x < i) {
    const u = i > a + 1e-6 ? (x - a) / (i - a) : 1;
    return 1 + (ov - 1) * fxEaseOutExpo(u);
  }
  const u = i < 1 - 1e-6 ? (x - i) / (1 - i) : 1;
  return ov - (ov - 0.82) * fxEaseInOutSine(u);
}
// Anticipation fades in, impact holds peak 1, dissipation decays by power.
function fxPhaseAlpha(t, aEnd, iEnd, power) {
  const x = clamp(t, 0, 1);
  const a = clamp(aEnd, 0, 1);
  const i = clamp(iEnd, a, 1);
  const pw = Number.isFinite(power) && power > 0 ? power : 1.5;
  if (x <= 0) return 0;
  if (x < a) {
    const u = a > 1e-6 ? x / a : 1;
    return fxEaseOutCubic(u);
  }
  if (x < i) return 1;
  const u = i < 1 - 1e-6 ? (x - i) / (1 - i) : 1;
  return Math.pow(clamp(1 - u, 0, 1), pw);
}
// Sample a three-stop ramp (hot → theme → dark) into an existing out array.
function fxRamp3(out, c0, c1, c2, t) {
  const x = clamp(t, 0, 1);
  if (x <= 0.5) {
    const u = x * 2;
    out[0] = c0[0] + (c1[0] - c0[0]) * u;
    out[1] = c0[1] + (c1[1] - c0[1]) * u;
    out[2] = c0[2] + (c1[2] - c0[2]) * u;
  } else {
    const u = (x - 0.5) * 2;
    out[0] = c1[0] + (c2[0] - c1[0]) * u;
    out[1] = c1[1] + (c2[1] - c1[1]) * u;
    out[2] = c1[2] + (c2[2] - c1[2]) * u;
  }
}

// ---------------------------------------------------------------------------
// Deterministic 64×64 tileable seed noise (RGBA8, init-time only)
// ---------------------------------------------------------------------------
function fxMakeNoiseData() {
  const size = 64;
  const cell = 8;
  const rnd = mulberry32(0x9e3779b9);
  const grid = new Float32Array(cell * cell);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const gy = (y / size) * cell;
    const y0 = Math.floor(gy) % cell;
    const y1 = (y0 + 1) % cell;
    const fy = gy - Math.floor(gy);
    const wy = fy * fy * (3 - 2 * fy);
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cell;
      const x0 = Math.floor(gx) % cell;
      const x1 = (x0 + 1) % cell;
      const fx = gx - Math.floor(gx);
      const wx = fx * fx * (3 - 2 * fx);
      const a = grid[y0 * cell + x0], b = grid[y0 * cell + x1];
      const c = grid[y1 * cell + x0], d = grid[y1 * cell + x1];
      const v = (a + (b - a) * wx) * (1 - wy) + (c + (d - c) * wx) * wy;
      const q = Math.max(0, Math.min(255, Math.round(v * 255)));
      const o = (y * size + x) * 4;
      data[o] = q; data[o + 1] = q; data[o + 2] = q; data[o + 3] = 255;
    }
  }
  return data;
}

// ---------------------------------------------------------------------------
// Pilot descriptors (§4 of docs/VFX_UPGRADE.md)
// ---------------------------------------------------------------------------
const FX_HIT_LIGHT_RAMP_CORE_STAR = [[1.9, 1.9, 1.9], [1.0, 0.78, 0.5], [0.35, 0.12, 0.08]];
const FX_HIT_RAMP_SECONDARY = [[1.3, 0.75, 0.3], [1.0, 0.45, 0.18], [0.2, 0.08, 0.06]];
const FX_HIT_RAMP_SHARD = [[0.42, 0.28, 0.55], [0.24, 0.16, 0.32], [0.06, 0.05, 0.08]];
const FX_HIT_RAMP_SMOKE = [[0.35, 0.28, 0.32], [0.18, 0.15, 0.18], [0.06, 0.05, 0.08]];
const FX_NITRO_RAMP_CORE = [[1.8, 2.0, 2.0], [0.15, 0.9, 1.0], [0.02, 0.25, 0.3]];
const FX_NITRO_RAMP_SECONDARY = [[0.3, 1.25, 1.35], [0.1, 0.75, 0.95], [0.02, 0.16, 0.22]];
const FX_NITRO_RAMP_SPARK = [[0.42, 0.6, 0.6], [0.25, 0.4, 0.45], [0.06, 0.08, 0.1]];
const FX_NITRO_RAMP_SMOKE = [[0.3, 0.34, 0.36], [0.15, 0.17, 0.18], [0.04, 0.05, 0.06]];
const FX_OVER_RAMP_CORE = [[1.35, 1.3, 1.25], [1.0, 0.45, 0.1], [0.35, 0.08, 0.05]];
const FX_OVER_RAMP_SECONDARY = [[1.15, 1.08, 0.95], [1.0, 0.42, 0.1], [0.2, 0.08, 0.05]];
const FX_OVER_RAMP_EMBER = [[0.45, 0.3, 0.15], [0.26, 0.16, 0.08], [0.1, 0.05, 0.03]];
const FX_OVER_RAMP_SMOKE = [[0.25, 0.2, 0.2], [0.12, 0.1, 0.1], [0.04, 0.03, 0.04]];

const FX_HIT_LIGHT_SPEC = {
  shape: 'sharp',
  phases: { a: 0.09375, i: 0.3125, overshoot: 1.22 },
  layers: [
    { role: 0, kind: 3, count: 1, life: [0.06, 0.10], size: [0.65, 1.15], speed: [0, 1.5], ramp: FX_HIT_LIGHT_RAMP_CORE_STAR, alpha: 1, erosion: 0, disturb: 0, fresnel: 0, distort: 0.35, mode: 0, flow: 0.3, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 0, kind: 2, count: 1, life: [0.06, 0.10], size: [0.45, 0.65], sizeY: [0.45, 0.65], speed: [0, 0], growX: 13, growY: 13, ramp: FX_HIT_LIGHT_RAMP_CORE_STAR, alpha: 0.95, erosion: 0, disturb: 0, fresnel: 0, distort: 0.25, mode: 0, flow: 0, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 1, kind: 1, count: 10, life: [0.14, 0.32], size: [0.045, 0.06], sizeY: [0.8, 1.4], speed: [9, 15], ramp: FX_HIT_RAMP_SECONDARY, alpha: 1, erosion: 0.35, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 8, drag: 1.2, endScale: 1.0 },
    { role: 2, kind: 4, count: 3, life: [0.35, 0.65], size: [0.09, 0.14], sizeY: [0.09, 0.14], speed: [2.5, 5.5], ramp: FX_HIT_RAMP_SHARD, alpha: 0.75, erosion: 0.55, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 10, drag: 1.1, endScale: 0.95 },
    { role: 2, kind: 10, count: 2, life: [0.35, 0.65], size: [0.35, 0.9], sizeY: [0.35, 0.9], speed: [0.6, 1.6], ramp: FX_HIT_RAMP_SMOKE, alpha: 0.22, erosion: 0.55, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, endScale: 1.1, minTier: 1 },
  ],
  feedback: { hitstop: 0.05, slowMo: 0, shake: 0.38, camKick: 0.22, flash: 0.16, chroma: 0.28, light: [5.5, 1.8, 0.10], lightColor: [1.0, 0.78, 0.50] },
};

const FX_HIT_HEAVY_SPEC = {
  shape: 'sharp',
  phases: { a: 0.095238, i: 0.309524, overshoot: 1.32 },
  layers: [
    { role: 0, kind: 3, count: 2, life: [0.07, 0.11], size: [0.8, 1.35], speed: [0, 2], ramp: FX_HIT_LIGHT_RAMP_CORE_STAR, alpha: 1, erosion: 0, disturb: 0, fresnel: 0, distort: 0.4, mode: 0, flow: 0.35, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 0, kind: 2, count: 2, life: [0.07, 0.11], size: [0.55, 0.8], sizeY: [0.55, 0.8], speed: [0, 0], growX: 19, growY: 19, ramp: FX_HIT_LIGHT_RAMP_CORE_STAR, alpha: 0.95, erosion: 0, disturb: 0, fresnel: 0, distort: 0.3, mode: 0, flow: 0, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 1, kind: 1, count: 16, life: [0.14, 0.34], size: [0.05, 0.07], sizeY: [0.9, 1.5], speed: [10, 16], ramp: FX_HIT_RAMP_SECONDARY, alpha: 1, erosion: 0.35, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.45, gravity: 8, drag: 1.2, endScale: 1.0 },
    { role: 1, kind: 1, count: 4, life: [0.16, 0.36], size: [0.055, 0.08], sizeY: [1.0, 1.6], speed: [12, 18], ramp: FX_HIT_RAMP_SECONDARY, alpha: 1, erosion: 0.4, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.45, gravity: 7, drag: 1.1, endScale: 1.0 },
    { role: 2, kind: 4, count: 5, life: [0.38, 0.7], size: [0.1, 0.16], sizeY: [0.1, 0.16], speed: [3, 6.5], ramp: FX_HIT_RAMP_SHARD, alpha: 0.78, erosion: 0.58, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 10, drag: 1.1, endScale: 0.95 },
    { role: 2, kind: 10, count: 4, life: [0.4, 0.75], size: [0.4, 1.0], sizeY: [0.4, 1.0], speed: [0.7, 1.9], ramp: FX_HIT_RAMP_SMOKE, alpha: 0.24, erosion: 0.58, disturb: 0.22, fresnel: 0, distort: 0, mode: 1, flow: 0.18, gravity: -0.2, drag: 1.4, endScale: 1.12, minTier: 1 },
  ],
  feedback: { hitstop: 0.075, slowMo: 0, shake: 0.55, camKick: 0.35, flash: 0.24, chroma: 0.42, light: [7.5, 2.8, 0.14], lightColor: [1.0, 0.52, 0.22] },
};

const FX_NITRO_PLUME_SPEC = {
  shape: 'fluid',
  phases: { a: 0.08, i: 0.2, overshoot: 1.25 },
  layers: [
    { role: 0, kind: 5, count: 1, rate: 28, life: [0.10, 0.18], size: [0.10, 0.16], sizeY: [0.26, 0.38], speed: [8.5, 9.5], ramp: FX_NITRO_RAMP_CORE, alpha: 1, erosion: 0, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.9, gravity: 0, drag: 2.2, endScale: 1.2 },
    { role: 1, kind: 5, count: 1, rate: 46, life: [0.16, 0.30], size: [0.15, 0.23], sizeY: [0.26, 0.38], speed: [9, 11], ramp: FX_NITRO_RAMP_SECONDARY, alpha: 0.9, erosion: 0.25, disturb: 0.25, fresnel: 0, distort: 0, mode: 0, flow: 1.2, gravity: 0, drag: 2.4, endScale: 1.45 },
    { role: 2, kind: 1, count: 1, rate: 8, life: [0.35, 0.60], size: [0.04, 0.07], sizeY: [0.3, 0.5], speed: [9, 12], ramp: FX_NITRO_RAMP_SPARK, alpha: 0.8, erosion: 0.3, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: 3, drag: 1.4, endScale: 1.0 },
    { role: 2, kind: 10, count: 1, rate: 2, life: [0.35, 0.55], size: [0.2, 0.5], sizeY: [0.2, 0.5], speed: [0.7, 1.8], ramp: FX_NITRO_RAMP_SMOKE, alpha: 0.16, erosion: 0.45, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.3, drag: 1.7, endScale: 1.5, minTier: 1 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
};

const FX_OVERDRIVE_RINGS_SPEC = {
  shape: 'round',
  phases: { a: 0.145, i: 0.348, overshoot: 1.25 },
  layers: [
    { role: 0, kind: 2, count: 1, rate: 1 / 1.2, activationCount: 3, life: [0.52, 0.58], size: [1.5, 1.5], sizeY: [1.5, 1.5], speed: [0, 0], growX: 28, growY: 28, ramp: FX_OVER_RAMP_CORE, alpha: 0.95, erosion: 0.35, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 1, kind: 3, count: 4, life: [0.26, 0.44], size: [0.12, 0.2], sizeY: [0.12, 0.2], speed: [2.2, 3.0], ramp: FX_OVER_RAMP_SECONDARY, alpha: 0.9, erosion: 0.25, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.6, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 1, kind: 5, count: 1, rate: 14, life: [0.30, 0.50], size: [0.12, 0.18], sizeY: [0.25, 0.36], speed: [1.5, 3.0], ramp: FX_OVER_RAMP_SECONDARY, alpha: 0.85, erosion: 0.2, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: -1.0, drag: 1.0, endScale: 1.15 },
    { role: 2, kind: 5, count: 1, rate: 14, life: [0.30, 0.50], size: [0.07, 0.12], sizeY: [0.14, 0.22], speed: [1.0, 2.4], ramp: FX_OVER_RAMP_EMBER, alpha: 0.7, erosion: 0.3, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: -1.4, drag: 1.2, endScale: 0.9 },
    { role: 2, kind: 10, count: 2, rate: 2 / 1.2, life: [0.30, 0.50], size: [0.25, 0.55], sizeY: [0.25, 0.55], speed: [0.5, 1.2], ramp: FX_OVER_RAMP_SMOKE, alpha: 0.12, erosion: 0.45, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, endScale: 1.3, minTier: 1 },
  ],
  feedback: { hitstop: 0, slowMo: 0.35, shake: 0.42, camKick: 0.12, flash: 0.16, chroma: 0.55, light: [9, 2.2, 0.22], lightColor: [1.0, 0.45, 0.10] },
};

const FX_SPECS = {
  'fx.combat.hit': FX_HIT_LIGHT_SPEC,
  'fx.combat.heavy': FX_HIT_HEAVY_SPEC,
  'fx.nitro.flame-plume': FX_NITRO_PLUME_SPEC,
  'fx.overdrive.rings': FX_OVERDRIVE_RINGS_SPEC,
};
const FX_PILOT_SPECS = FX_SPECS;

function fxGetSpec(id) {
  return FX_SPECS[id] || FX_HIT_LIGHT_SPEC;
}
