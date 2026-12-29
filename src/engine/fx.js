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
  SIGIL: 12, ARC: 13, GROUND_SIGIL: 14, STREAM: 15,
  STAR_SPIKE: 16, FLASH_HEX: 17, ERODED_RING: 18, CRESCENT: 19,
  FACET_SHARD: 20, WIND_SPARK: 21,
  CONTACT_FLASH: 22, IMPACT_WEDGE: 23, KINETIC_STREAK: 24, MATERIAL_SPARK: 25, MICRO_DEBRIS: 26,
  MAGIC_CIRCLE: 27, TAIL_RIBBON: 28,
};
const FX_TIER = { FAST: 0, HIGH: 1, ULTRA: 2 };
const FX_SHAPE_FAMILY = [
  'round', 'sharp', 'round', 'sharp', 'broken', 'fluid',
  'fluid', 'sharp', 'fluid', 'sharp', 'broken', 'round',
  'round', 'sharp', 'broken', 'fluid',
  'sharp', 'sharp', 'broken', 'sharp', 'broken', 'sharp',
  'sharp', 'sharp', 'sharp', 'broken', 'broken',
  'round', 'sharp',
];

// HDR ceilings per layer role (Core <= 2.2; ordinary strikes target <= 1.9, high-energy/heavy may reach 2.2).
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
// Cyber-impact combat ramps: white-hot core (capped at Core 2.2) -> neon yellow #FFE600 ->
// electric orange-red #FF3D00; magenta edge is added procedurally in FS_PARTICLE for flow>0.5.
const FX_NITRO_RAMP_CORE = [[2.1, 2.2, 2.2], [0.02, 0.6, 2.15], [0.01, 0.08, 0.35]];
const FX_NITRO_RAMP_SECONDARY = [[0.35, 1.0, 1.35], [0.02, 0.42, 1.35], [0.01, 0.06, 0.28]];
const FX_NITRO_RAMP_STREAK = [[1.4, 1.9, 2.1], [0.05, 0.55, 1.9], [0.02, 0.1, 0.4]];
const FX_NITRO_RAMP_SPARK = [[0.52, 0.6, 0.6], [0.3, 0.48, 0.56], [0.08, 0.12, 0.16]];
const FX_NITRO_RAMP_SMOKE = [[0.3, 0.34, 0.36], [0.15, 0.17, 0.18], [0.04, 0.05, 0.06]];
const FX_HIT_LIGHT_RAMP_CORE_STAR = [[1.9, 1.9, 1.9], [1.0, 0.78, 0.5], [0.35, 0.12, 0.08]];
const FX_HIT_RAMP_SECONDARY = [[1.3, 0.75, 0.3], [1.0, 0.45, 0.18], [0.2, 0.08, 0.06]];
const FX_HIT_RAMP_SHARD = [[0.42, 0.28, 0.55], [0.24, 0.16, 0.32], [0.06, 0.05, 0.08]];
const FX_HIT_RAMP_SMOKE = [[0.35, 0.28, 0.32], [0.18, 0.15, 0.18], [0.06, 0.05, 0.08]];
const FX_OVER_RAMP_CORE = [[1.35, 1.3, 1.25], [1.0, 0.45, 0.1], [0.35, 0.08, 0.05]];
const FX_OVER_RAMP_SECONDARY = [[1.15, 1.08, 0.95], [1.0, 0.42, 0.1], [0.2, 0.08, 0.05]];
const FX_OVER_RAMP_EMBER = [[0.45, 0.3, 0.15], [0.26, 0.16, 0.08], [0.1, 0.05, 0.03]];
const FX_OVER_RAMP_SMOKE = [[0.25, 0.2, 0.2], [0.12, 0.1, 0.1], [0.04, 0.03, 0.04]];
const FX_CYBER_RAMP_CORE = [[2.2, 2.2, 2.2], [1.9, 1.72, 0.02], [1.9, 0.44, 0.0]];
const FX_CYBER_RAMP_SEC = [[1.35, 1.05, 0.02], [1.35, 0.62, 0.01], [1.2, 0.18, 0.01]];
const FX_CYBER_RAMP_AMB = [[0.6, 0.42, 0.02], [0.6, 0.25, 0.01], [0.55, 0.06, 0.14]];
const FX_CYBER_RAMP_SMOKE = [[0.34, 0.24, 0.30], [0.2, 0.13, 0.18], [0.07, 0.05, 0.07]];
const FX_CYBER_RAMP_DARK = [[0.6, 0.16, 0.30], [0.5, 0.14, 0.04], [0.42, 0.05, 0.02]];

// Kinetic Neon Impact — warm amber default palette, organic physical shapes,
// per-layer lifetimes tuned to the frozen +50/+80/+120/+200/+240/+320/+500ms anchors.
const FX_KINETIC_HELMET_DIAMETER = 0.48;
const FX_KINETIC_PALETTE = {
  hot: '#FFF9E8', light: '#FFE4A3', amber: '#FFB437', orange: '#FF741A', ember: '#C94316',
  debrisA: '#67251A', debrisB: '#322626',
};
// HDR ceilings preserved: Core <= 2.2, Secondary <= 1.35, Ambient <= 0.6.
const FX_KINETIC_RAMP_CORE = [[1.70, 1.66, 1.55], [1.35, 1.21, 0.86], [1.00, 0.706, 0.216]];
const FX_KINETIC_RAMP_CORE_HEAVY = [[1.88, 1.82, 1.68], [1.44, 1.27, 0.88], [1.03, 0.72, 0.22]];
// R5 heat ramps: amber-white hot root -> amber/orange body -> ember tip (all inside ceilings).
// Light/heavy tiers split the ramps slightly (heavy <= 1.35 secondary) so a heavy strike
// reads warmer/brighter than a light one while keeping the same amber palette.
const FX_KINETIC_RAMP_WEDGE_LIGHT = [[1.20, 0.715, 0.26], [0.97, 0.425, 0.103], [0.65, 0.217, 0.072]];
const FX_KINETIC_RAMP_WEDGE_HEAVY = [[1.34, 0.81, 0.30], [1.12, 0.50, 0.118], [0.75, 0.24, 0.088]];
const FX_KINETIC_RAMP_STREAK_LIGHT = [[1.02, 0.65, 0.228], [0.87, 0.395, 0.093], [0.62, 0.197, 0.062]];
const FX_KINETIC_RAMP_STREAK_HEAVY = [[1.22, 0.81, 0.305], [1.04, 0.48, 0.116], [0.74, 0.232, 0.068]];
const FX_KINETIC_RAMP_SPARK_LIGHT = [[1.18, 0.775, 0.33], [0.99, 0.65, 0.186], [0.765, 0.258, 0.072]];
const FX_KINETIC_RAMP_SPARK_HEAVY = [[1.34, 0.94, 0.44], [1.18, 0.80, 0.235], [0.90, 0.315, 0.088]];
const FX_KINETIC_RAMP_SPARK = FX_KINETIC_RAMP_SPARK_LIGHT;
const FX_KINETIC_RAMP_DEBRIS = [[0.404, 0.145, 0.102], [0.32, 0.12, 0.08], [0.26, 0.115, 0.075]];
// Reserved material interface (default rider, generic fallback, extensible by registration).
// Six full material variants are intentionally out of scope for this round.
const FX_MATERIAL_PROFILES = {
  rider: { id: 'rider', label: 'Rider armor', sparkRamp: FX_KINETIC_RAMP_SPARK, sparkScatter: 1.0, custom: false },
  generic: { id: 'generic', label: 'Generic surface', sparkRamp: FX_KINETIC_RAMP_SPARK, sparkScatter: 1.0, custom: false },
};
function fxResolveMaterial(type) {
  const t = (typeof type === 'string' && type) ? type : 'rider';
  return FX_MATERIAL_PROFILES[t] || FX_MATERIAL_PROFILES.rider;
}
function fxRegisterMaterial(type, profile) {
  if (typeof type !== 'string' || !type || !profile || typeof profile !== 'object') return false;
  const sparkRamp = profile.sparkRamp !== undefined ? profile.sparkRamp : FX_KINETIC_RAMP_SPARK;
  if (!Array.isArray(sparkRamp) || sparkRamp.length < 3) return false;
  const scatter = profile.sparkScatter !== undefined ? profile.sparkScatter : 1.0;
  if (!Number.isFinite(scatter) || scatter < 0) return false;
  FX_MATERIAL_PROFILES[type] = Object.assign({ id: type, label: type, sparkRamp, sparkScatter: scatter }, profile, { id: type, sparkRamp, sparkScatter: scatter, custom: true });
  return true;
}
// Closed-form air-drag displacement: v0 * (1 - exp(-drag * age)) / drag.
function fxDragDisplacement(speed, drag, age) {
  const a = age > 0 ? age : 0;
  if (!(drag > 1e-6)) return speed * a;
  return speed * (1 - Math.exp(-drag * a)) / drag;
}
function fxMakeKineticLayers(heavy, ramps) {
  const r = ramps || {};
  const coreRamp = r.core || (heavy ? FX_KINETIC_RAMP_CORE_HEAVY : FX_KINETIC_RAMP_CORE);
  const wedgeRamp = r.wedge || (heavy ? FX_KINETIC_RAMP_WEDGE_HEAVY : FX_KINETIC_RAMP_WEDGE_LIGHT);
  const streakRamp = r.streak || (heavy ? FX_KINETIC_RAMP_STREAK_HEAVY : FX_KINETIC_RAMP_STREAK_LIGHT);
  const sparkRamp = r.spark || (heavy ? FX_KINETIC_RAMP_SPARK_HEAVY : FX_KINETIC_RAMP_SPARK_LIGHT);
  const debrisRamp = r.debris || FX_KINETIC_RAMP_DEBRIS;
  const heavyN = heavy ? 1 : 0;
  // 9 streaks: 7 main inside the +/-30deg force sector (77.8%), 2 shortened tangent (22.2%),
  // 0 reverse, so every streak reads along attacker -> victim in a single frame.
  const streakMix = { main: 0.7778, tangent: 0.2222, reverse: 0, spreadDeg: 30 };
  return [
    // L0 Contact Flash: 1 compact asymmetric warm core, 28-44ms, 0.37-0.45 helmet diameter.
    { layer: 'L0', name: 'contact-flash', role: FX_ROLE.CORE, kind: FX_SHAPE.CONTACT_FLASH, count: 1, life: heavyN ? [0.032, 0.044] : [0.028, 0.040], size: heavyN ? [0.098, 0.108] : [0.092, 0.104], sizeY: heavyN ? [0.098, 0.108] : [0.092, 0.104], speed: [0, 0], ramp: coreRamp, alpha: heavyN ? 1.0 : 0.94, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 0, drag: 0, growX: 0, growY: 0, endScale: 0.86, spin: 0, alphaPow: 1.6, phaseI: 0.38, tierLocked: true, kineticLayer: 'L0' },
    // L1 Impact Wedge: 2-3 wedges with clear hierarchy — 1 main wedge along the force axis + 1-2
    // smaller secondary wedges lifted to opposite sides at wider angle, leaving negative gaps; 42-64ms.
    { layer: 'L1', name: 'impact-wedge', role: FX_ROLE.SECONDARY, kind: FX_SHAPE.IMPACT_WEDGE, count: heavyN ? 3 : 2, life: heavyN ? [0.048, 0.064] : [0.042, 0.060], size: heavyN ? [0.228, 0.256] : [0.19, 0.205], sizeY: heavyN ? [0.348, 0.360] : [0.255, 0.315], speed: [0, 0], ramp: wedgeRamp, alpha: heavyN ? 1.0 : 0.86, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 0, drag: 0, growX: 0, growY: 0, endScale: 0.88, spin: 0, alphaPow: 1.8, phaseI: 0.32, tierLocked: true, kineticLayer: 'L1' },
    // L2 Kinetic Streaks: 9 thin conical trails with exact analytic drag displacement; 55-115ms.
    // 7 main lines sit inside +/-30deg of the force axis, 2 tangent lines are shortened to dashes.
    { layer: 'L2', name: 'kinetic-streaks', role: FX_ROLE.SECONDARY, kind: FX_SHAPE.KINETIC_STREAK, count: 9, life: heavyN ? [0.100, 0.115] : [0.095, 0.115], size: heavyN ? [0.018, 0.026] : [0.016, 0.024], sizeY: heavyN ? [0.36, 0.56] : [0.32, 0.50], speed: heavyN ? [26, 46] : [22, 40], ramp: streakRamp, alpha: heavyN ? 1.0 : 0.80, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 0, drag: 5.0, growX: 0, growY: 0, endScale: 0.62, spin: 0, alphaPow: 2.5, phaseI: 0.10, tierLocked: true, kineticLayer: 'L2', axisMix: streakMix, dragModel: 'analytic', dragFormula: 'v0*(1-exp(-drag*age))/drag' },
    // L3 Material Sparks: 5/6 bright self-lit amber sparks with gravity-arcing velocity tails,
    // 80-150ms, launched inside the +/-35deg force cone, default rider material + reserved interface.
    // R4: larger head + ~30% longer tail + brighter hot-head ramp for readable motion at +35/+50/+80ms.
    { layer: 'L3', name: 'material-sparks', role: FX_ROLE.SECONDARY, kind: FX_SHAPE.MATERIAL_SPARK, count: heavyN ? 6 : 5, life: heavyN ? [0.085, 0.130] : [0.080, 0.118], size: heavyN ? [0.060, 0.082] : [0.050, 0.060], sizeY: heavyN ? [0.34, 0.50] : [0.28, 0.40], speed: heavyN ? [24, 38] : [20, 32], ramp: sparkRamp, alpha: 1.0, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 14, drag: 1.8, growX: 0, growY: 0, endScale: 0.50, spin: 9, alphaPow: 4.5, phaseI: 0.10, tierLocked: true, kineticLayer: 'L3', material: 'spark', spread: heavyN ? 0.48 : 0.44 },
    // L4 Micro Debris: 4/5 dark non-emissive tumbling chip shards, 215-220ms, launched along
    // the force cone with gravity/drag/spin; one short reverse chip keeps the +17ms silhouette
    // asymmetric. R6: higher early speed + drag (clears the victim torso/shoulder by +50ms while
    // holding the same ~1.6-2.3m screen-space drift at +200ms), plus render.js early-life alpha
    // ramp (never solid orange over the rider at +50/+80ms) and late-life ember lift (readable
    // dark-orange embers at +200ms, 3 chips remain) while keeping the R5 analytical redlines.
    { layer: 'L4', name: 'micro-debris', role: FX_ROLE.AMBIENT, kind: FX_SHAPE.MICRO_DEBRIS, count: heavyN ? 5 : 4, life: [0.215, 0.220], size: heavyN ? [0.27, 0.35] : [0.22, 0.29], sizeY: heavyN ? [0.22, 0.29] : [0.17, 0.23], speed: heavyN ? [36, 44] : [32, 40], ramp: debrisRamp, alpha: heavyN ? 0.66 : 0.60, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 1, flow: 0, gravity: 88, drag: 12.0, growX: 0, growY: 0, endScale: 0.92, spin: 24, alphaPow: 0.5, phaseI: 0.02, tierLocked: true, kineticLayer: 'L4', nonEmissive: true, material: 'debris', spread: heavyN ? 0.50 : 0.46 },
  ];
}
const FX_KINETIC_META = {
  kinetic: true, template: 'kinetic-neon-impact', shape: 'sharp',
  materialType: 'rider', helmetDiameter: FX_KINETIC_HELMET_DIAMETER,
  palette: FX_KINETIC_PALETTE,
  materialInterface: { defaultType: 'rider', types: ['rider', 'generic'], extensible: true, resolver: 'fxResolveMaterial', register: 'fxRegisterMaterial' },
  budget: { layers: 'L0-L5', l5Optional: true, visibleElementsMin: 14, visibleElementsMax: 26, drawCallsAddedMin: 1, drawCallsAddedMax: 4, lightsMin: 0, lightsMax: 1, fullscreenPasses: 0, totalDurationMs: [200, 240], recycleMs: 500 },
  timingAnchors: { t50MaxPeakPct: 35, t80MaxPct: 12, t120CoreVisible: false, t200ResidualPct: 5, t240NearEndMs: 240, t320NoResidual: true, t500Recycled: true },
};

// Kinetic Neon Impact — light strike (5 active layers L0-L4, L5 optional/omitted).
const FX_HIT_LIGHT_SPEC = Object.assign({}, FX_KINETIC_META, {
  lightExp: true, wind: [0, 0, 0],
  phases: { a: 0.001, i: 0.055, overshoot: 1.20 },
  layers: fxMakeKineticLayers(0, null),
  feedback: { hitstop: 0.05, slowMo: 0, shake: 0.38, camKick: 0.22, flash: 0.16, chroma: 0.28, light: [5.5, 1.8, 0.09], lightColor: [1.0, 0.78, 0.50] },
});

const FX_HIT_HEAVY_SPEC = Object.assign({}, FX_KINETIC_META, {
  lightExp: true, wind: [0, 0, 0],
  phases: { a: 0.001, i: 0.055, overshoot: 1.24 },
  layers: fxMakeKineticLayers(1, null),
  feedback: { hitstop: 0.075, slowMo: 0, shake: 0.55, camKick: 0.35, flash: 0.24, chroma: 0.42, light: [7.5, 2.8, 0.09], lightColor: [1.0, 0.52, 0.22] },
});

// Dual-layer high-pressure nitro jet:
//   Inner nozzle cone  : short-lived STREAM cones hugging each exhaust (white-hot filament ->
//                        electric blue body), high flow + jitter, strong endScale taper.
//   Outer streaked wake: velocity-stretched STREAK(1) sparks launched far faster backward with
//                        compressed lateral spread, short life, hard taper + noise erosion.
// Core rate sum = 142/s, Secondary sum = 34.5/s (per exhaust; owner cap trims steady state).
const FX_NITRO_PLUME_SPEC = {
  shape: 'fluid', backAxis: true,
  phases: { a: 0.01, i: 0.03, overshoot: 1.0 },
  layers: [
    // Secondary outer streaked wake (emitted first so the owner cap never starves it).
    { role: 1, kind: 1, count: 1, rate: 16, spread: 0.06, life: [0.09,0.15], size: [0.022,0.034], sizeY: [0.55,0.9], speed: [24,34], ramp: FX_NITRO_RAMP_SECONDARY, alpha: 0.55, erosion: 0.45, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 0.28, minTier: 0 },
    { role: 1, kind: 15, count: 1, rate: 8, spread: 0.045, life: [0.09,0.15], size: [0.075,0.11], sizeY: [0.7,1.05], speed: [8,11], ramp: FX_NITRO_RAMP_SECONDARY, alpha: 0.34, erosion: 0.25, disturb: 0.18, fresnel: 0, distort: 0, mode: 0, flow: 1.8, gravity: 0, drag: 0.24, growX: 0, growY: 0, endScale: 0.4, follow: 1, minTier: 0 },
    { role: 1, kind: 1, count: 1, rate: 10.5, spread: 0.085, life: [0.1,0.16], size: [0.026,0.04], sizeY: [0.5,0.85], speed: [20,28], ramp: FX_NITRO_RAMP_SECONDARY, alpha: 0.42, erosion: 0.5, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 0, drag: 0.85, growX: 0, growY: 0, endScale: 0.26, minTier: 0 },
    // Ambient embers + fast-eroding smoke (kept before Core so the reserve stays available).
    { role: 2, kind: 1, count: 1, rate: 18, spread: 0.14, life: [0.2,0.3], size: [0.012,0.02], sizeY: [0.28,0.5], speed: [20,28], ramp: FX_NITRO_RAMP_SPARK, alpha: 0.75, erosion: 0.3, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.2, gravity: 1.6, drag: 0.5, growX: 0, growY: 0, endScale: 0.45, minTier: 0 },
    { role: 2, kind: 10, count: 1, rate: 0.35, spread: 0.06, life: [0.12,0.2], size: [0.08,0.14], sizeY: [0.08,0.14], speed: [10,16], ramp: FX_NITRO_RAMP_SMOKE, alpha: 0.06, erosion: 0.65, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.2, drag: 1.8, growX: 0, growY: 0, endScale: 0.45, minTier: 1 },
    // Core inner nozzle cone: outer sheath, body cone, white-hot filament, nozzle bloom, streak.
    { role: 0, kind: 15, count: 1, rate: 22, spread: 0.03, life: [0.075,0.12], size: [0.1,0.14], sizeY: [0.85,1.25], speed: [8,11], ramp: FX_NITRO_RAMP_SECONDARY, alpha: 0.45, erosion: 0.15, disturb: 0.16, fresnel: 0, distort: 0, mode: 0, flow: 1.9, gravity: 0, drag: 0.22, growX: 0, growY: 0, endScale: 0.42, follow: 1, minTier: 0 },
    { role: 0, kind: 15, count: 1, rate: 42, spread: 0.012, life: [0.06,0.1], size: [0.085,0.12], sizeY: [0.7,1.05], speed: [10,14], ramp: FX_NITRO_RAMP_CORE, alpha: 0.9, erosion: 0.05, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 2.8, gravity: 0, drag: 0.18, growX: 0, growY: 0, endScale: 0.42, follow: 1, minTier: 0 },
    { role: 0, kind: 15, count: 1, rate: 28, spread: 0.006, life: [0.04,0.065], size: [0.035,0.05], sizeY: [0.5,0.75], speed: [12,16], ramp: FX_NITRO_RAMP_CORE, alpha: 1.0, erosion: 0, disturb: 0.04, fresnel: 0, distort: 0, mode: 0, flow: 3.6, gravity: 0, drag: 0.14, growX: 0, growY: 0, endScale: 0.4, follow: 1, minTier: 0 },
    { role: 0, kind: 0, count: 1, rate: 22, spread: 0.008, life: [0.03,0.055], size: [0.1,0.15], sizeY: [0.1,0.15], speed: [1.8,3], ramp: FX_NITRO_RAMP_CORE, alpha: 0.8, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: 0, drag: 0.4, growX: 0, growY: 0, endScale: 0.55, follow: 1, minTier: 0 },
    { role: 0, kind: 1, count: 1, rate: 28, spread: 0.05, life: [0.075,0.12], size: [0.022,0.034], sizeY: [0.6,1.0], speed: [28,40], ramp: FX_NITRO_RAMP_STREAK, alpha: 0.8, erosion: 0.35, disturb: 0.06, fresnel: 0, distort: 0, mode: 0, flow: 0.3, gravity: 0, drag: 0.8, growX: 0, growY: 0, endScale: 0.25, follow: 1, minTier: 0 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
};

const FX_OVERDRIVE_RINGS_SPEC = {
  slot: 'fxAura',
  shape: 'round',
  phases: { a: 0.145, i: 0.348, overshoot: 1.25 },
  layers: [
    { role: 0, kind: 2, count: 1, rate: 1 / 1.2, activationCount: 3, life: [0.52, 0.58], size: [1.5, 1.5], sizeY: [1.5, 1.5], speed: [0, 0], growX: 28, growY: 28, ramp: FX_OVER_RAMP_CORE, alpha: 0.95, erosion: 0.35, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 1, kind: 3, count: 4, rate: 10, activationCount: 4, life: [0.26, 0.44], size: [0.12, 0.2], sizeY: [0.12, 0.2], speed: [2.2, 3.0], ramp: FX_OVER_RAMP_SECONDARY, alpha: 0.9, erosion: 0.25, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.6, gravity: 0, drag: 0.8, endScale: 1.0, minTier: 1 },
    { role: 1, kind: 5, count: 1, rate: 14, activationCount: 8, life: [0.30, 0.50], size: [0.12, 0.18], sizeY: [0.25, 0.36], speed: [1.5, 3.0], ramp: FX_OVER_RAMP_SECONDARY, alpha: 0.85, erosion: 0.2, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.8, gravity: -1.0, drag: 1.0, endScale: 1.15, minTier: 1 },
    { role: 1, kind: 1, count: 1, rate: 12, activationCount: 6, life: [0.34, 0.52], size: [0.05, 0.08], sizeY: [1.2, 2.0], speed: [1.5, 3.0], ramp: FX_OVER_RAMP_SECONDARY, alpha: 0.75, erosion: 0.25, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: -2.0, drag: 1.1, endScale: 1.15, minTier: 1 },
    { role: 2, kind: 5, count: 1, rate: 14, activationCount: 6, life: [0.30, 0.50], size: [0.07, 0.12], sizeY: [0.14, 0.22], speed: [1.0, 2.4], ramp: FX_OVER_RAMP_EMBER, alpha: 0.7, erosion: 0.3, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: -1.4, drag: 1.2, endScale: 0.9 },
    { role: 2, kind: 10, count: 2, rate: 2 / 1.2, activationCount: 2, life: [0.30, 0.50], size: [0.25, 0.55], sizeY: [0.25, 0.55], speed: [0.5, 1.2], ramp: FX_OVER_RAMP_SMOKE, alpha: 0.12, erosion: 0.45, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, endScale: 1.3, minTier: 1 },
  ],
  feedback: { hitstop: 0, slowMo: 0.35, shake: 0.42, camKick: 0.12, flash: 0.16, chroma: 0.55, light: [9, 2.2, 0.22], lightColor: [1.0, 0.45, 0.10] },
};

// ---------------------------------------------------------------------------
// Batch 1 combat / weapon / crash / lightning / firework / ram descriptors.
// Internal effects share the same three-layer schema and feedback contract.
// HDR ceilings: Core <= 2.2, Secondary <= 1.35, Ambient <= 0.6; smoke <= 0.28.
// ---------------------------------------------------------------------------
const FX_PARRY_CORE_RAMP = [[1.9, 2.0, 2.0], [0.45, 0.95, 1.0], [0.2, 0.35, 0.5]];
const FX_PARRY_SEC_RAMP = [[0.45, 1.15, 1.35], [0.3, 0.8, 1.0], [0.08, 0.2, 0.32]];
const FX_GUARD_CORE_RAMP = [[1.8, 1.9, 2.0], [0.45, 0.85, 1.0], [0.2, 0.3, 0.45]];
const FX_GUARD_SEC_RAMP = [[0.45, 1.0, 1.35], [0.25, 0.65, 0.95], [0.07, 0.15, 0.25]];
const FX_HURT_CORE_RAMP = [[2.1, 1.1, 0.95], [1.3, 0.25, 0.2], [0.35, 0.08, 0.08]];
const FX_HURT_SEC_RAMP = [[1.35, 0.65, 0.5], [0.95, 0.22, 0.18], [0.25, 0.06, 0.06]];
const FX_HURT_AMB_RAMP = [[0.5, 0.22, 0.22], [0.26, 0.1, 0.1], [0.08, 0.03, 0.04]];
const FX_WRECK_CORE_RAMP = [[2.0, 1.8, 1.4], [1.15, 0.55, 0.2], [0.35, 0.12, 0.05]];
const FX_WRECK_SEC_RAMP = [[1.35, 0.95, 0.45], [1.0, 0.42, 0.16], [0.22, 0.08, 0.04]];
const FX_WRECK_AMB_RAMP = [[0.5, 0.36, 0.3], [0.25, 0.17, 0.16], [0.07, 0.05, 0.05]];
const FX_LIGHTNING_CORE_RAMP = [[1.9, 1.8, 2.0], [0.75, 0.3, 1.0], [0.22, 0.1, 0.35]];
const FX_LIGHTNING_SEC_RAMP = [[1.2, 1.1, 1.35], [0.68, 0.28, 0.95], [0.18, 0.08, 0.28]];
const FX_LIGHTNING_AMB_RAMP = [[0.48, 0.34, 0.56], [0.24, 0.16, 0.34], [0.06, 0.04, 0.1]];
const FX_FIREWORK_CORE_RAMP = [[2.0, 1.75, 1.2], [1.2, 0.55, 0.85], [0.3, 0.12, 0.2]];
const FX_FIREWORK_SEC_RAMP = [[1.35, 0.9, 1.1], [1.1, 0.4, 0.7], [0.25, 0.08, 0.16]];
const FX_FIREWORK_AMB_RAMP = [[0.42, 0.36, 0.48], [0.22, 0.18, 0.28], [0.06, 0.05, 0.08]];
const FX_RAM_CORE_RAMP = [[2.0, 1.75, 1.1], [1.25, 0.5, 0.12], [0.35, 0.1, 0.04]];
const FX_RAM_SEC_RAMP = [[1.35, 0.95, 0.4], [1.0, 0.42, 0.15], [0.24, 0.08, 0.04]];
const FX_RAM_AMB_RAMP = [[0.5, 0.34, 0.22], [0.25, 0.16, 0.1], [0.07, 0.04, 0.04]];
const FX_INFUSE_CORE_RAMP = [[1.9, 1.1, 1.9], [1.1, 0.3, 0.95], [0.3, 0.08, 0.34]];
const FX_INFUSE_SEC_RAMP = [[1.2, 0.85, 1.3], [0.85, 0.35, 0.95], [0.2, 0.1, 0.3]];
const FX_INFUSE_AMB_RAMP = [[0.45, 0.34, 0.55], [0.22, 0.16, 0.36], [0.06, 0.04, 0.1]];
const FX_AIRSWING_CORE_RAMP = [[1.8, 1.9, 2.0], [0.35, 0.85, 1.0], [0.12, 0.28, 0.42]];
const FX_AIRSWING_SEC_RAMP = [[1.1, 1.25, 1.35], [0.3, 0.75, 0.95], [0.08, 0.18, 0.28]];
const FX_AIRSWING_AMB_RAMP = [[0.4, 0.42, 0.48], [0.2, 0.22, 0.28], [0.06, 0.07, 0.09]];
const FX_SLASH_FALLBACK_CORE_RAMP = [[1.9, 1.9, 2.0], [0.45, 0.85, 1.0], [0.12, 0.24, 0.38]];
const FX_SLASH_FALLBACK_SEC_RAMP = [[1.2, 1.2, 1.35], [0.35, 0.75, 0.95], [0.1, 0.18, 0.26]];
const FX_SLASH_FALLBACK_AMB_RAMP = [[0.42, 0.36, 0.45], [0.22, 0.18, 0.24], [0.06, 0.05, 0.08]];

const FX_PARRY_SPEC = {
  shape: 'sharp',
  phases: { a: 0.10, i: 0.32, overshoot: 1.28 },
  layers: [
    { role: 0, kind: 3, count: 2, life: [0.07, 0.12], size: [0.65, 1.0], speed: [0, 2], ramp: FX_PARRY_CORE_RAMP, alpha: 1, erosion: 0, disturb: 0.1, fresnel: 0.3, distort: 0.35, mode: 0, flow: 0.4, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 0, kind: 2, count: 2, life: [0.09, 0.16], size: [0.5, 0.8], speed: [0, 0], growX: 22, growY: 22, ramp: FX_PARRY_CORE_RAMP, alpha: 0.95, erosion: 0.2, disturb: 0.12, fresnel: 0, distort: 0.25, mode: 0, flow: 0.5, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 1, kind: 1, count: 18, life: [0.16, 0.34], size: [0.05, 0.075], sizeY: [0.9, 1.5], speed: [10, 17], ramp: FX_PARRY_SEC_RAMP, alpha: 1, erosion: 0.3, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.45, gravity: 6, drag: 1.3, endScale: 1.0 },
    { role: 2, kind: 4, count: 5, life: [0.35, 0.65], size: [0.09, 0.15], speed: [3, 6], ramp: FX_LIGHTNING_AMB_RAMP, alpha: 0.6, erosion: 0.55, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 8, drag: 1.1, endScale: 0.95 },
    { role: 2, kind: 10, count: 2, life: [0.35, 0.65], size: [0.35, 0.9], speed: [0.6, 1.6], ramp: FX_WRECK_AMB_RAMP, alpha: 0.22, erosion: 0.55, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, endScale: 1.1, minTier: 1 },
  ],
  feedback: { hitstop: 0.10, slowMo: 0.22, shake: 0.48, camKick: 0.30, flash: 0.32, chroma: 0.62, light: [6.5, 2.4, 0.14], lightColor: [0.45, 0.9, 1.0] },
};

const FX_GUARD_SPEC = {
  shape: 'sharp',
  phases: { a: 0.08, i: 0.25, overshoot: 1.18 },
  layers: [
    { role: 0, kind: 3, count: 1, life: [0.06, 0.10], size: [0.55, 0.85], speed: [0, 1.5], ramp: FX_GUARD_CORE_RAMP, alpha: 1, erosion: 0, disturb: 0, fresnel: 0.2, distort: 0.25, mode: 0, flow: 0.2, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 0, kind: 2, count: 1, life: [0.08, 0.13], size: [0.4, 0.6], speed: [0, 0], growX: 12, growY: 12, ramp: FX_GUARD_CORE_RAMP, alpha: 0.9, erosion: 0, disturb: 0.1, fresnel: 0, distort: 0.18, mode: 0, flow: 0, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 1, kind: 1, count: 12, life: [0.14, 0.28], size: [0.04, 0.06], sizeY: [0.7, 1.1], speed: [8, 13], ramp: FX_GUARD_SEC_RAMP, alpha: 1, erosion: 0.25, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 6, drag: 1.3, endScale: 1.0 },
    { role: 2, kind: 10, count: 1, life: [0.3, 0.5], size: [0.3, 0.7], speed: [0.5, 1.2], ramp: FX_WRECK_AMB_RAMP, alpha: 0.16, erosion: 0.4, disturb: 0.15, fresnel: 0, distort: 0, mode: 1, flow: 0.1, gravity: -0.1, drag: 1.4, endScale: 1.1, minTier: 1 },
  ],
  feedback: { hitstop: 0.03, slowMo: 0, shake: 0.26, camKick: 0.12, flash: 0.16, chroma: 0.1, light: [4.5, 1.4, 0.08], lightColor: [0.5, 0.85, 1.0] },
};

const FX_HURT_SPEC = {
  shape: 'sharp',
  phases: { a: 0.08, i: 0.28, overshoot: 1.22 },
  layers: [
    { role: 0, kind: 3, count: 1, life: [0.06, 0.10], size: [0.65, 1.0], speed: [0, 1.6], ramp: FX_HURT_CORE_RAMP, alpha: 1, erosion: 0, disturb: 0.1, fresnel: 0.25, distort: 0.3, mode: 0, flow: 0.3, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 0, kind: 2, count: 1, life: [0.08, 0.14], size: [0.5, 0.7], speed: [0, 0], growX: 16, growY: 16, ramp: FX_HURT_CORE_RAMP, alpha: 0.92, erosion: 0.15, disturb: 0.1, fresnel: 0, distort: 0.22, mode: 0, flow: 0.2, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 1, kind: 1, count: 18, life: [0.15, 0.32], size: [0.045, 0.07], sizeY: [0.8, 1.4], speed: [9, 15], ramp: FX_HURT_SEC_RAMP, alpha: 1, erosion: 0.3, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 8, drag: 1.2, endScale: 1.0 },
    { role: 2, kind: 4, count: 3, life: [0.35, 0.62], size: [0.08, 0.13], speed: [2.5, 5], ramp: FX_HURT_AMB_RAMP, alpha: 0.55, erosion: 0.5, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 9, drag: 1.1, endScale: 0.95 },
    { role: 2, kind: 10, count: 2, life: [0.35, 0.62], size: [0.32, 0.85], speed: [0.6, 1.5], ramp: FX_WRECK_AMB_RAMP, alpha: 0.2, erosion: 0.5, disturb: 0.18, fresnel: 0, distort: 0, mode: 1, flow: 0.12, gravity: -0.1, drag: 1.4, endScale: 1.1, minTier: 1 },
  ],
  feedback: { hitstop: 0.035, slowMo: 0, shake: 0.42, camKick: 0.26, flash: 0.26, chroma: 0.58, light: [6.0, 2.2, 0.10], lightColor: [1.0, 0.32, 0.26] },
};

const FX_HURT_HEAVY_SPEC = {
  shape: 'sharp',
  phases: { a: 0.08, i: 0.28, overshoot: 1.26 },
  layers: [
    { role: 0, kind: 3, count: 2, life: [0.07, 0.12], size: [0.75, 1.15], speed: [0, 2], ramp: FX_HURT_CORE_RAMP, alpha: 1, erosion: 0, disturb: 0.12, fresnel: 0.3, distort: 0.35, mode: 0, flow: 0.3, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 0, kind: 2, count: 2, life: [0.09, 0.15], size: [0.55, 0.8], speed: [0, 0], growX: 20, growY: 20, ramp: FX_HURT_CORE_RAMP, alpha: 0.95, erosion: 0.18, disturb: 0.1, fresnel: 0, distort: 0.25, mode: 0, flow: 0.2, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 1, kind: 1, count: 24, life: [0.16, 0.36], size: [0.05, 0.075], sizeY: [0.9, 1.5], speed: [10, 16], ramp: FX_HURT_SEC_RAMP, alpha: 1, erosion: 0.35, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 8, drag: 1.2, endScale: 1.0 },
    { role: 2, kind: 4, count: 5, life: [0.38, 0.68], size: [0.09, 0.15], speed: [3, 6], ramp: FX_HURT_AMB_RAMP, alpha: 0.6, erosion: 0.55, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 9, drag: 1.1, endScale: 0.95 },
    { role: 2, kind: 10, count: 3, life: [0.4, 0.7], size: [0.38, 0.95], speed: [0.7, 1.7], ramp: FX_WRECK_AMB_RAMP, alpha: 0.22, erosion: 0.55, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.14, gravity: -0.1, drag: 1.4, endScale: 1.12, minTier: 1 },
  ],
  feedback: { hitstop: 0.07, slowMo: 0, shake: 0.70, camKick: 0.42, flash: 0.38, chroma: 0.58, light: [7.0, 2.6, 0.12], lightColor: [1.0, 0.32, 0.26] },
};

const FX_WRECK_SPEC = {
  shape: 'broken',
  phases: { a: 0.09, i: 0.28, overshoot: 1.35 },
  layers: [
    { role: 0, kind: 3, count: 2, life: [0.10, 0.16], size: [0.9, 1.4], speed: [0, 2.2], ramp: FX_WRECK_CORE_RAMP, alpha: 1, erosion: 0.15, disturb: 0.15, fresnel: 0.35, distort: 0.4, mode: 0, flow: 0.4, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 0, kind: 2, count: 2, life: [0.22, 0.42], size: [0.7, 1.0], speed: [0, 0], growX: 24, growY: 24, ramp: FX_WRECK_CORE_RAMP, alpha: 0.9, erosion: 0.3, disturb: 0.15, fresnel: 0, distort: 0.3, mode: 0, flow: 0.4, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 1, kind: 1, count: 28, life: [0.25, 0.55], size: [0.05, 0.085], sizeY: [0.9, 1.7], speed: [11, 18], ramp: FX_WRECK_SEC_RAMP, alpha: 1, erosion: 0.35, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.45, gravity: 9, drag: 1.2, endScale: 1.0 },
    { role: 1, kind: 4, count: 8, life: [0.32, 0.62], size: [0.1, 0.17], speed: [4, 8], ramp: FX_WRECK_SEC_RAMP, alpha: 0.95, erosion: 0.4, disturb: 0.12, fresnel: 0.2, distort: 0, mode: 0, flow: 0.1, gravity: 10, drag: 1.1, endScale: 0.9 },
    { role: 2, kind: 4, count: 5, life: [0.4, 0.7], size: [0.08, 0.13], speed: [2.5, 5.5], ramp: FX_WRECK_AMB_RAMP, alpha: 0.55, erosion: 0.55, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 10, drag: 1.1, endScale: 0.95 },
    { role: 2, kind: 10, count: 6, life: [0.5, 0.9], size: [0.45, 1.1], speed: [0.8, 2.0], ramp: FX_WRECK_AMB_RAMP, alpha: 0.24, erosion: 0.58, disturb: 0.22, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, endScale: 1.35, minTier: 1 },
  ],
  feedback: { hitstop: 0.09, slowMo: 0, shake: 0.7, camKick: 0.45, flash: 0.26, chroma: 0.6, light: [8.5, 3.0, 0.16], lightColor: [1.0, 0.58, 0.24] },
};

const FX_PLAYER_WRECK_SPEC = {
  shape: 'broken',
  phases: { a: 0.10, i: 0.28, overshoot: 1.38 },
  layers: [
    { role: 0, kind: 3, count: 2, life: [0.11, 0.18], size: [1.0, 1.5], speed: [0, 2.4], ramp: FX_WRECK_CORE_RAMP, alpha: 1, erosion: 0.15, disturb: 0.16, fresnel: 0.4, distort: 0.45, mode: 0, flow: 0.45, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 0, kind: 2, count: 2, life: [0.24, 0.45], size: [0.8, 1.1], speed: [0, 0], growX: 28, growY: 28, ramp: FX_WRECK_CORE_RAMP, alpha: 0.9, erosion: 0.32, disturb: 0.15, fresnel: 0, distort: 0.32, mode: 0, flow: 0.4, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 1, kind: 1, count: 32, life: [0.28, 0.6], size: [0.055, 0.09], sizeY: [1.0, 1.8], speed: [12, 20], ramp: FX_WRECK_SEC_RAMP, alpha: 1, erosion: 0.35, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.45, gravity: 9, drag: 1.2, endScale: 1.0 },
    { role: 1, kind: 4, count: 10, life: [0.34, 0.66], size: [0.11, 0.18], speed: [4, 9], ramp: FX_WRECK_SEC_RAMP, alpha: 0.95, erosion: 0.42, disturb: 0.12, fresnel: 0.2, distort: 0, mode: 0, flow: 0.1, gravity: 10, drag: 1.1, endScale: 0.9 },
    { role: 2, kind: 4, count: 6, life: [0.42, 0.74], size: [0.085, 0.14], speed: [2.5, 5.5], ramp: FX_WRECK_AMB_RAMP, alpha: 0.58, erosion: 0.55, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 10, drag: 1.1, endScale: 0.95 },
    { role: 2, kind: 10, count: 8, life: [0.55, 1.0], size: [0.5, 1.25], speed: [0.8, 2.2], ramp: FX_WRECK_AMB_RAMP, alpha: 0.26, erosion: 0.6, disturb: 0.24, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, endScale: 1.45, minTier: 1 },
  ],
  feedback: { hitstop: 0.12, slowMo: 0, shake: 0.9, camKick: 0.55, flash: 0.34, chroma: 0.74, light: [9.0, 3.4, 0.18], lightColor: [1.0, 0.55, 0.2] },
};

const FX_LIGHTNING_STRIKE_SPEC = {
  shape: 'broken',
  phases: { a: 0.12, i: 0.28, overshoot: 1.4 },
  layers: [
    { role: 0, kind: 2, count: 2, life: [0.42, 0.6], size: [1.1, 1.6], speed: [0, 0], growX: 36, growY: 36, ramp: FX_LIGHTNING_CORE_RAMP, alpha: 0.95, erosion: 0.3, disturb: 0.18, fresnel: 0, distort: 0.4, mode: 0, flow: 0.5, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 0, kind: 3, count: 2, life: [0.14, 0.24], size: [1.4, 2.2], speed: [0, 1.5], ramp: FX_LIGHTNING_CORE_RAMP, alpha: 1, erosion: 0, disturb: 0.1, fresnel: 0.35, distort: 0.35, mode: 0, flow: 0.4, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 1, kind: 9, count: 12, life: [0.2, 0.36], size: [0.08, 0.12], sizeY: [1.5, 2.4], speed: [2, 6], ramp: FX_LIGHTNING_SEC_RAMP, alpha: 1, erosion: 0.3, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 1, kind: 1, count: 24, life: [0.26, 0.52], size: [0.05, 0.08], sizeY: [1.1, 1.8], speed: [12, 20], ramp: FX_LIGHTNING_SEC_RAMP, alpha: 1, erosion: 0.35, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.45, gravity: 8, drag: 1.2, endScale: 1.0 },
    { role: 2, kind: 4, count: 6, life: [0.4, 0.72], size: [0.085, 0.14], speed: [3, 6.5], ramp: FX_LIGHTNING_AMB_RAMP, alpha: 0.6, erosion: 0.55, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 9, drag: 1.1, endScale: 0.95 },
    { role: 2, kind: 10, count: 3, life: [0.45, 0.8], size: [0.42, 1.0], speed: [0.7, 1.8], ramp: FX_LIGHTNING_AMB_RAMP, alpha: 0.22, erosion: 0.6, disturb: 0.22, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.4, endScale: 1.2, minTier: 1 },
  ],
  feedback: { hitstop: 0.08, slowMo: 0.15, shake: 0.65, camKick: 0.35, flash: 0.18, chroma: 0.55, light: [8.0, 3.0, 0.16], lightColor: [0.78, 0.34, 1.0] },
};

const FX_LIGHTNING_TAUNT_SPEC = {
  shape: 'sharp',
  phases: { a: 0.09, i: 0.28, overshoot: 1.24 },
  layers: [
    { role: 0, kind: 2, count: 2, life: [0.32, 0.46], size: [0.75, 1.05], speed: [0, 0], growX: 26, growY: 26, ramp: FX_LIGHTNING_CORE_RAMP, alpha: 0.9, erosion: 0.25, disturb: 0.15, fresnel: 0, distort: 0.25, mode: 0, flow: 0.4, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 0, kind: 3, count: 1, life: [0.3, 0.5], size: [0.95, 1.4], speed: [0, 1.5], ramp: FX_LIGHTNING_CORE_RAMP, alpha: 0.9, erosion: 0, disturb: 0.1, fresnel: 0.2, distort: 0.2, mode: 0, flow: 0.3, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 1, kind: 1, count: 18, life: [0.24, 0.44], size: [0.045, 0.07], sizeY: [0.9, 1.5], speed: [10, 16], ramp: FX_LIGHTNING_SEC_RAMP, alpha: 1, erosion: 0.3, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.45, gravity: 7, drag: 1.2, endScale: 1.0 },
    { role: 1, kind: 9, count: 6, life: [0.16, 0.28], size: [0.06, 0.09], sizeY: [0.9, 1.4], speed: [3, 7], ramp: FX_LIGHTNING_SEC_RAMP, alpha: 0.9, erosion: 0.25, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 2, drag: 1.0, endScale: 1.0 },
    { role: 2, kind: 4, count: 4, life: [0.34, 0.6], size: [0.08, 0.13], speed: [2.5, 5], ramp: FX_LIGHTNING_AMB_RAMP, alpha: 0.55, erosion: 0.5, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 8, drag: 1.1, endScale: 0.95 },
    { role: 2, kind: 10, count: 2, life: [0.38, 0.65], size: [0.35, 0.85], speed: [0.5, 1.5], ramp: FX_LIGHTNING_AMB_RAMP, alpha: 0.2, erosion: 0.55, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.12, gravity: -0.1, drag: 1.4, endScale: 1.1, minTier: 1 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0.08, camKick: 0.05, flash: 0.12, chroma: 0.16, light: [5.0, 1.6, 0.08], lightColor: [0.78, 0.34, 1.0] },
};

const FX_FIREWORK_SPEC = {
  shape: 'round',
  phases: { a: 0.12, i: 0.28, overshoot: 1.35 },
  layers: [
    { role: 0, kind: 3, count: 1, life: [0.16, 0.28], size: [1.9, 2.9], speed: [0, 1], ramp: FX_FIREWORK_CORE_RAMP, alpha: 1, erosion: 0, disturb: 0.15, fresnel: 0.2, distort: 0.25, mode: 0, flow: 0.3, gravity: 0, drag: 0.6, endScale: 1.0 },
    { role: 1, kind: 1, count: 32, life: [0.75, 1.25], size: [0.075, 0.115], sizeY: [0.55, 0.95], speed: [9, 20], ramp: FX_FIREWORK_SEC_RAMP, alpha: 1, erosion: 0.35, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 5.5, drag: 1.25, endScale: 0.9 },
    { role: 1, kind: 3, count: 4, life: [0.28, 0.48], size: [0.4, 0.7], speed: [4, 8], ramp: FX_FIREWORK_SEC_RAMP, alpha: 0.85, erosion: 0.25, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.25, gravity: 2, drag: 1.2, endScale: 0.8 },
    { role: 2, kind: 10, count: 5, life: [0.6, 1.1], size: [1.2, 2.4], speed: [0.5, 2.0], ramp: FX_FIREWORK_AMB_RAMP, alpha: 0.2, erosion: 0.5, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.1, drag: 1.5, endScale: 2.0, minTier: 1 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [10.0, 1.4, 0.08], lightColor: [1.0, 0.78, 0.45] },
};

const FX_RAM_SPEC = {
  shape: 'sharp',
  phases: { a: 0.08, i: 0.24, overshoot: 1.2 },
  layers: [
    { role: 0, kind: 2, count: 1, rate: 0, activationCount: 2, life: [0.36, 0.5], size: [1.05, 1.35], speed: [0, 0], growX: 32, growY: 32, ramp: FX_RAM_CORE_RAMP, alpha: 0.9, erosion: 0.25, disturb: 0.15, fresnel: 0, distort: 0.3, mode: 0, flow: 0.35, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 0, kind: 1, count: 1, rate: 26, activationCount: 10, life: [0.18, 0.3], size: [0.08, 0.12], sizeY: [1.4, 2.2], speed: [8, 14], ramp: FX_RAM_CORE_RAMP, alpha: 0.95, erosion: 0.25, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.45, gravity: 0, drag: 1.6, endScale: 1.2 },
    { role: 1, kind: 3, count: 1, rate: 18, activationCount: 10, life: [0.2, 0.38], size: [0.12, 0.2], speed: [3, 6], ramp: FX_RAM_SEC_RAMP, alpha: 0.9, erosion: 0.25, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 2, drag: 1.4, endScale: 0.9 },
    { role: 1, kind: 5, count: 1, rate: 12, activationCount: 8, life: [0.22, 0.36], size: [0.15, 0.25], sizeY: [0.3, 0.42], speed: [2, 5], ramp: FX_RAM_SEC_RAMP, alpha: 0.85, erosion: 0.3, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: -0.5, drag: 1.2, endScale: 1.2 },
    { role: 2, kind: 10, count: 1, rate: 3, activationCount: 2, life: [0.34, 0.6], size: [0.32, 0.8], speed: [0.7, 1.8], ramp: FX_RAM_AMB_RAMP, alpha: 0.22, erosion: 0.5, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.2, drag: 1.5, endScale: 1.4, minTier: 1 },
  ],
  feedback: { hitstop: 0.03, slowMo: 0, shake: 0.45, camKick: 0.24, flash: 0.18, chroma: 0.35, light: [6.0, 2.0, 0.12], lightColor: [1.0, 0.6, 0.2] },
};

const FX_WEAPON_INFUSE_SPEC = {
  shape: 'sharp',
  phases: { a: 0.08, i: 0.25, overshoot: 1.18 },
  layers: [
    { role: 0, kind: 1, count: 1, rate: 18, life: [0.18, 0.32], size: [0.05, 0.075], sizeY: [0.8, 1.3], speed: [4, 9], ramp: FX_INFUSE_CORE_RAMP, alpha: 0.95, erosion: 0.2, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 0, drag: 1.6, endScale: 1.0 },
    { role: 1, kind: 3, count: 1, rate: 8, life: [0.18, 0.32], size: [0.1, 0.16], speed: [2, 4.5], ramp: FX_INFUSE_SEC_RAMP, alpha: 0.85, erosion: 0.2, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.25, gravity: 0, drag: 1.5, endScale: 0.85 },
    { role: 2, kind: 10, count: 1, rate: 1.2, life: [0.3, 0.55], size: [0.24, 0.6], speed: [0.5, 1.5], ramp: FX_INFUSE_AMB_RAMP, alpha: 0.16, erosion: 0.45, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.12, gravity: -0.1, drag: 1.5, endScale: 1.2, minTier: 1 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
};

const FX_AIR_SWING_SPEC = {
  shape: 'sharp',
  phases: { a: 0.08, i: 0.26, overshoot: 1.22 },
  layers: [
    { role: 0, kind: 7, count: 1, life: [0.10, 0.17], size: [0.55, 0.85], sizeY: [1.1, 1.6], speed: [8, 13], ramp: FX_AIRSWING_CORE_RAMP, alpha: 0.95, erosion: 0.1, disturb: 0.08, fresnel: 0.2, distort: 0.1, mode: 0, flow: 0.25, gravity: 0, drag: 1.8, endScale: 1.0 },
    { role: 1, kind: 1, count: 6, life: [0.14, 0.28], size: [0.04, 0.065], sizeY: [0.8, 1.3], speed: [8, 13], ramp: FX_AIRSWING_SEC_RAMP, alpha: 0.9, erosion: 0.25, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.3, gravity: 4, drag: 1.5, endScale: 1.0 },
    { role: 2, kind: 10, count: 1, life: [0.3, 0.5], size: [0.24, 0.55], speed: [0.5, 1.4], ramp: FX_AIRSWING_AMB_RAMP, alpha: 0.14, erosion: 0.45, disturb: 0.18, fresnel: 0, distort: 0, mode: 1, flow: 0.1, gravity: -0.1, drag: 1.5, endScale: 1.2, minTier: 1 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
};

const FX_SLASH_FALLBACK_SPEC = {
  shape: 'sharp',
  phases: { a: 0.09, i: 0.31, overshoot: 1.22 },
  layers: [
    { role: 0, kind: 7, count: 2, life: [0.09, 0.16], size: [0.55, 0.9], sizeY: [1.0, 1.5], speed: [6, 12], ramp: FX_SLASH_FALLBACK_CORE_RAMP, alpha: 0.95, erosion: 0.1, disturb: 0.08, fresnel: 0.2, distort: 0.1, mode: 0, flow: 0.25, gravity: 0, drag: 1.8, endScale: 1.0 },
    { role: 1, kind: 1, count: 10, life: [0.16, 0.32], size: [0.05, 0.075], sizeY: [0.8, 1.3], speed: [8, 14], ramp: FX_SLASH_FALLBACK_SEC_RAMP, alpha: 0.92, erosion: 0.28, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.3, gravity: 4, drag: 1.5, endScale: 1.0 },
    { role: 2, kind: 10, count: 1, life: [0.32, 0.55], size: [0.26, 0.6], speed: [0.5, 1.5], ramp: FX_SLASH_FALLBACK_AMB_RAMP, alpha: 0.15, erosion: 0.45, disturb: 0.18, fresnel: 0, distort: 0, mode: 1, flow: 0.1, gravity: -0.1, drag: 1.5, endScale: 1.25, minTier: 1 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
};

// ---------------------------------------------------------------------------
// Batch 2 vehicle / racing descriptors (tire spray, streamline ribbons, AI exhausts).
// Six boost cosmetics define their own layers in cosmetics.js; these cover shared
// runtime emitters and AI LOD fallbacks.
// ---------------------------------------------------------------------------
const FX_TIRE_CORE_RAMP = [[1.2, 1.55, 1.85], [0.45, 0.75, 1.0], [0.15, 0.25, 0.35]];
const FX_TIRE_SEC_RAMP = [[1.0, 1.25, 1.35], [0.35, 0.75, 0.95], [0.08, 0.18, 0.28]];
const FX_TIRE_AMB_RAMP = [[0.34, 0.4, 0.48], [0.18, 0.22, 0.28], [0.05, 0.06, 0.08]];
const FX_STREAM_CORE_RAMP = [[1.5, 1.9, 2.0], [0.45, 0.85, 1.0], [0.12, 0.28, 0.42]];
const FX_STREAM_SEC_RAMP = [[1.0, 1.25, 1.35], [0.35, 0.75, 0.95], [0.08, 0.18, 0.28]];
const FX_STREAM_AMB_RAMP = [[0.45, 0.5, 0.58], [0.22, 0.27, 0.34], [0.06, 0.08, 0.1]];
const FX_AI_CYAN_CORE_RAMP = [[0.65, 1.55, 2.1], [0.05, 0.56, 1.5], [0.01, 0.1, 0.34]];
const FX_AI_CYAN_SEC_RAMP = [[0.4, 1.1, 1.35], [0.06, 0.46, 1.25], [0.02, 0.1, 0.26]];
const FX_AI_CYAN_STREAK_RAMP = [[1.2, 1.75, 2.0], [0.15, 0.6, 1.3], [0.03, 0.13, 0.34]];
const FX_AI_CYAN_AMB_RAMP = [[0.45, 0.52, 0.6], [0.22, 0.27, 0.34], [0.06, 0.08, 0.1]];
const FX_AI_CYAN_SMOKE_RAMP = [[0.24, 0.28, 0.32], [0.12, 0.14, 0.16], [0.04, 0.05, 0.06]];
const FX_AI_FIERY_CORE_RAMP = [[2.05, 1.9, 1.25], [1.15, 0.42, 0.08], [0.3, 0.08, 0.02]];
const FX_AI_FIERY_SEC_RAMP = [[1.35, 0.95, 0.42], [0.95, 0.38, 0.1], [0.22, 0.07, 0.03]];
const FX_AI_FIERY_STREAK_RAMP = [[1.85, 1.45, 0.75], [1.1, 0.46, 0.12], [0.28, 0.08, 0.03]];
const FX_AI_FIERY_AMB_RAMP = [[0.56, 0.42, 0.3], [0.28, 0.2, 0.14], [0.07, 0.05, 0.04]];
const FX_AI_FIERY_SMOKE_RAMP = [[0.26, 0.18, 0.12], [0.13, 0.08, 0.05], [0.04, 0.03, 0.02]];

const FX_TIRE_SPRAY_SPEC = {
  shape: 'fluid',
  phases: { a: 0.07, i: 0.22, overshoot: 1.15 },
  layers: [
    { role: 0, kind: 1, count: 1, rate: 8, life: [0.16, 0.28], size: [0.035, 0.06], sizeY: [0.45, 0.75], speed: [5, 9], ramp: FX_TIRE_CORE_RAMP, alpha: 0.85, erosion: 0.2, disturb: 0.2, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 3, drag: 1.8, endScale: 1.0 },
    { role: 1, kind: 1, count: 1, rate: 16, life: [0.22, 0.38], size: [0.04, 0.07], sizeY: [0.5, 0.9], speed: [4, 8], ramp: FX_TIRE_SEC_RAMP, alpha: 0.8, erosion: 0.35, disturb: 0.25, fresnel: 0, distort: 0, mode: 0, flow: 0.3, gravity: 2, drag: 2.0, endScale: 1.15 },
    { role: 2, kind: 10, count: 1, rate: 5, life: [0.4, 0.7], size: [0.25, 0.55], sizeY: [0.2, 0.4], speed: [1, 2.5], ramp: FX_TIRE_AMB_RAMP, alpha: 0.22, erosion: 0.5, disturb: 0.3, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.1, drag: 1.8, endScale: 1.4, minTier: 1 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
};

const FX_STREAMLINE_SPEC = {
  shape: 'fluid',
  phases: { a: 0.09, i: 0.28, overshoot: 1.22 },
  layers: [
    { role: 0, kind: 6, count: 2, life: [0.28, 0.36], size: [0.045, 0.06], sizeY: [1.2, 1.6], speed: [10, 14], ramp: FX_STREAM_CORE_RAMP, alpha: 0.75, erosion: 0.2, disturb: 0.18, fresnel: 0.1, distort: 0.12, mode: 0, flow: 0.6, gravity: 0, drag: 1.2, endScale: 1.0 },
    { role: 1, kind: 6, count: 16, life: [0.22, 0.32], size: [0.03, 0.045], sizeY: [0.9, 1.35], speed: [8, 12], ramp: FX_STREAM_SEC_RAMP, alpha: 0.68, erosion: 0.2, disturb: 0.18, fresnel: 0, distort: 0, mode: 0, flow: 0.55, gravity: 0, drag: 1.3, endScale: 1.0 },
    { role: 2, kind: 1, count: 3, life: [0.3, 0.45], size: [0.03, 0.05], sizeY: [0.5, 0.9], speed: [4, 7], ramp: FX_STREAM_AMB_RAMP, alpha: 0.5, erosion: 0.35, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 0.3, gravity: 0, drag: 1.4, endScale: 1.0 },
    { role: 2, kind: 10, count: 2, life: [0.3, 0.45], size: [0.2, 0.45], sizeY: [0.2, 0.45], speed: [1, 2.5], ramp: FX_TIRE_AMB_RAMP, alpha: 0.18, erosion: 0.5, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.15, gravity: -0.1, drag: 1.6, endScale: 1.25, minTier: 1 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
};

const FX_AI_EXHAUST_CYAN_SPEC = {
  shape: 'fluid', backAxis: true,
  phases: { a: 0.01, i: 0.03, overshoot: 1.0 },
  layers: [
    { role: 1, kind: 1, count: 1, rate: 8, spread: 0.06, life: [0.075,0.125], size: [0.015,0.024], sizeY: [0.85,1.4], speed: [26,34], ramp: FX_AI_CYAN_SEC_RAMP, alpha: 0.5, erosion: 0.45, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 0, drag: 0.65, growX: 0, growY: 0, endScale: 0.3, minTier: 0 },
    { role: 1, kind: 15, count: 1, rate: 4, spread: 0.05, life: [0.1,0.16], size: [0.04,0.06], sizeY: [0.45,0.7], speed: [8,11], ramp: FX_AI_CYAN_SEC_RAMP, alpha: 0.24, erosion: 0.25, disturb: 0.16, fresnel: 0, distort: 0, mode: 0, flow: 1.4, gravity: 0, drag: 0.2, growX: 0, growY: 0, endScale: 0.42, follow: 1, minTier: 0 },
    { role: 1, kind: 1, count: 1, rate: 4, spread: 0.085, life: [0.09,0.15], size: [0.018,0.028], sizeY: [0.65,1.0], speed: [22,30], ramp: FX_AI_CYAN_SEC_RAMP, alpha: 0.4, erosion: 0.5, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 0, drag: 0.68, growX: 0, growY: 0, endScale: 0.28, minTier: 0 },
    { role: 2, kind: 1, count: 1, rate: 4, spread: 0.14, life: [0.16,0.24], size: [0.011,0.018], sizeY: [0.24,0.42], speed: [18,26], ramp: FX_AI_CYAN_AMB_RAMP, alpha: 0.7, erosion: 0.3, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.2, gravity: 2, drag: 0.5, growX: 0, growY: 0, endScale: 0.45, minTier: 0 },
    { role: 2, kind: 10, count: 1, rate: 0.3, spread: 0.06, life: [0.12,0.18], size: [0.07,0.12], sizeY: [0.07,0.12], speed: [10,15], ramp: FX_AI_CYAN_SMOKE_RAMP, alpha: 0.05, erosion: 0.65, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.2, drag: 1.8, growX: 0, growY: 0, endScale: 0.45, minTier: 1 },
    { role: 0, kind: 15, count: 1, rate: 8, spread: 0.025, life: [0.08,0.12], size: [0.055,0.08], sizeY: [0.5,0.75], speed: [9,12], ramp: FX_AI_CYAN_SEC_RAMP, alpha: 0.3, erosion: 0.15, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 1.7, gravity: 0, drag: 0.22, growX: 0, growY: 0, endScale: 0.45, follow: 1, minTier: 0 },
    { role: 0, kind: 15, count: 1, rate: 10, spread: 0.012, life: [0.05,0.085], size: [0.05,0.078], sizeY: [0.38,0.6], speed: [11,14], ramp: FX_AI_CYAN_CORE_RAMP, alpha: 0.7, erosion: 0.05, disturb: 0.09, fresnel: 0, distort: 0, mode: 0, flow: 2.4, gravity: 0, drag: 0.18, growX: 0, growY: 0, endScale: 0.5, follow: 1, minTier: 0 },
    { role: 0, kind: 15, count: 1, rate: 8, spread: 0.006, life: [0.03,0.055], size: [0.02,0.03], sizeY: [0.26,0.42], speed: [13,17], ramp: FX_AI_CYAN_CORE_RAMP, alpha: 0.85, erosion: 0, disturb: 0.04, fresnel: 0, distort: 0, mode: 0, flow: 3.2, gravity: 0, drag: 0.14, growX: 0, growY: 0, endScale: 0.45, follow: 1, minTier: 0 },
    { role: 0, kind: 0, count: 1, rate: 12, spread: 0.008, life: [0.035,0.06], size: [0.055,0.08], sizeY: [0.055,0.08], speed: [1.4,2.4], ramp: FX_AI_CYAN_CORE_RAMP, alpha: 0.55, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: 0, drag: 0.4, growX: 0, growY: 0, endScale: 0.55, follow: 1, minTier: 0 },
    { role: 0, kind: 1, count: 1, rate: 14, spread: 0.045, life: [0.07,0.11], size: [0.013,0.02], sizeY: [1.0,1.7], speed: [30,40], ramp: FX_AI_CYAN_STREAK_RAMP, alpha: 0.8, erosion: 0.35, disturb: 0.05, fresnel: 0, distort: 0, mode: 0, flow: 0.3, gravity: 0, drag: 0.6, growX: 0, growY: 0, endScale: 0.32, follow: 1, minTier: 0 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
};

const FX_AI_EXHAUST_FIERY_SPEC = {
  shape: 'fluid', backAxis: true,
  phases: { a: 0.01, i: 0.03, overshoot: 1.0 },
  layers: [
    { role: 1, kind: 1, count: 1, rate: 8, spread: 0.06, life: [0.075,0.125], size: [0.015,0.024], sizeY: [0.85,1.4], speed: [26,34], ramp: FX_AI_FIERY_SEC_RAMP, alpha: 0.5, erosion: 0.45, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 0, drag: 0.65, growX: 0, growY: 0, endScale: 0.3, minTier: 0 },
    { role: 1, kind: 15, count: 1, rate: 4, spread: 0.05, life: [0.1,0.16], size: [0.04,0.06], sizeY: [0.45,0.7], speed: [8,11], ramp: FX_AI_FIERY_SEC_RAMP, alpha: 0.24, erosion: 0.25, disturb: 0.16, fresnel: 0, distort: 0, mode: 0, flow: 1.4, gravity: 0, drag: 0.2, growX: 0, growY: 0, endScale: 0.42, follow: 1, minTier: 0 },
    { role: 1, kind: 1, count: 1, rate: 4, spread: 0.085, life: [0.09,0.15], size: [0.018,0.028], sizeY: [0.65,1.0], speed: [22,30], ramp: FX_AI_FIERY_SEC_RAMP, alpha: 0.4, erosion: 0.5, disturb: 0.12, fresnel: 0, distort: 0, mode: 0, flow: 0.35, gravity: 0, drag: 0.68, growX: 0, growY: 0, endScale: 0.28, minTier: 0 },
    { role: 2, kind: 1, count: 1, rate: 4, spread: 0.14, life: [0.16,0.24], size: [0.011,0.018], sizeY: [0.24,0.42], speed: [18,26], ramp: FX_AI_FIERY_AMB_RAMP, alpha: 0.7, erosion: 0.3, disturb: 0.08, fresnel: 0, distort: 0, mode: 0, flow: 0.2, gravity: 2, drag: 0.5, growX: 0, growY: 0, endScale: 0.45, minTier: 0 },
    { role: 2, kind: 10, count: 1, rate: 0.3, spread: 0.06, life: [0.12,0.18], size: [0.07,0.12], sizeY: [0.07,0.12], speed: [10,15], ramp: FX_AI_FIERY_SMOKE_RAMP, alpha: 0.05, erosion: 0.65, disturb: 0.25, fresnel: 0, distort: 0, mode: 1, flow: 0.2, gravity: -0.2, drag: 1.8, growX: 0, growY: 0, endScale: 0.45, minTier: 1 },
    { role: 0, kind: 15, count: 1, rate: 8, spread: 0.025, life: [0.08,0.12], size: [0.055,0.08], sizeY: [0.5,0.75], speed: [9,12], ramp: FX_AI_FIERY_SEC_RAMP, alpha: 0.3, erosion: 0.15, disturb: 0.15, fresnel: 0, distort: 0, mode: 0, flow: 1.7, gravity: 0, drag: 0.22, growX: 0, growY: 0, endScale: 0.45, follow: 1, minTier: 0 },
    { role: 0, kind: 15, count: 1, rate: 10, spread: 0.012, life: [0.05,0.085], size: [0.05,0.078], sizeY: [0.38,0.6], speed: [11,14], ramp: FX_AI_FIERY_CORE_RAMP, alpha: 0.7, erosion: 0.05, disturb: 0.09, fresnel: 0, distort: 0, mode: 0, flow: 2.4, gravity: 0, drag: 0.18, growX: 0, growY: 0, endScale: 0.5, follow: 1, minTier: 0 },
    { role: 0, kind: 15, count: 1, rate: 8, spread: 0.006, life: [0.03,0.055], size: [0.02,0.03], sizeY: [0.26,0.42], speed: [13,17], ramp: FX_AI_FIERY_CORE_RAMP, alpha: 0.85, erosion: 0, disturb: 0.04, fresnel: 0, distort: 0, mode: 0, flow: 3.2, gravity: 0, drag: 0.14, growX: 0, growY: 0, endScale: 0.45, follow: 1, minTier: 0 },
    { role: 0, kind: 0, count: 1, rate: 12, spread: 0.008, life: [0.035,0.06], size: [0.055,0.08], sizeY: [0.055,0.08], speed: [1.4,2.4], ramp: FX_AI_FIERY_CORE_RAMP, alpha: 0.55, erosion: 0, disturb: 0, fresnel: 0, distort: 0, mode: 0, flow: 0.5, gravity: 0, drag: 0.4, growX: 0, growY: 0, endScale: 0.55, follow: 1, minTier: 0 },
    { role: 0, kind: 1, count: 1, rate: 14, spread: 0.045, life: [0.07,0.11], size: [0.013,0.02], sizeY: [1.0,1.7], speed: [30,40], ramp: FX_AI_FIERY_STREAK_RAMP, alpha: 0.8, erosion: 0.35, disturb: 0.05, fresnel: 0, distort: 0, mode: 0, flow: 0.3, gravity: 0, drag: 0.6, growX: 0, growY: 0, endScale: 0.32, follow: 1, minTier: 0 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0], lightColor: [0, 0, 0] },
};

// ---------------------------------------------------------------------------
// Batch 3 persistent status descriptors: shield bubble/energy and shield break.
// ---------------------------------------------------------------------------
const FX_SHIELD_CORE_RAMP = [[1.45, 1.95, 2.05], [0.35, 0.92, 1.0], [0.08, 0.24, 0.38]];
const FX_SHIELD_SEC_RAMP = [[0.85, 1.28, 1.35], [0.28, 0.72, 0.95], [0.07, 0.17, 0.28]];
const FX_SHIELD_AMB_RAMP = [[0.44, 0.52, 0.6], [0.22, 0.27, 0.34], [0.06, 0.08, 0.1]];
const FX_SHIELD_SMOKE_RAMP = [[0.24, 0.32, 0.36], [0.12, 0.16, 0.2], [0.04, 0.05, 0.06]];

// Carrier-locked energy shield: rendered by the persistent shield aura overlay in
// render.js (one low-HDR bubble shell + 3 orbiting glints appended into the single
// particle draw call, zero world-space trailing rings). Descriptor kept for FX_SPECS.
const FX_SHIELD_ENERGY_SPEC = {
  shape: 'bubble',
  phases: { a: 0.18, i: 0.42, overshoot: 1.06 },
  carrier: 'shieldAura',
  layers: [],
  feedback: { hitstop: 0, slowMo: 0, shake: 0, camKick: 0, flash: 0, chroma: 0, light: [0, 0, 0] },
};

const FX_SHIELD_BREAK_SPEC = {
  shape: 'broken',
  phases: { a: 0.09, i: 0.28, overshoot: 1.32 },
  layers: [
    { role: 0, kind: 3, count: 2, life: [0.07, 0.12], size: [0.8, 1.2], speed: [0, 1.8], ramp: FX_SHIELD_CORE_RAMP, alpha: 0.96, erosion: 0, disturb: 0.1, fresnel: 0.4, distort: 0.25, mode: 0, flow: 0.35, gravity: 0, drag: 0.8, endScale: 1.0 },
    { role: 0, kind: 2, count: 2, life: [0.22, 0.34], size: [0.65, 0.95], speed: [0, 0], growX: 32, growY: 32, ramp: FX_SHIELD_CORE_RAMP, alpha: 0.86, erosion: 0.2, disturb: 0.12, fresnel: 0, distort: 0.2, mode: 0, flow: 0.35, gravity: 0, drag: 0, endScale: 1.0 },
    { role: 1, kind: 4, count: 14, life: [0.24, 0.5], size: [0.09, 0.15], sizeY: [0.09, 0.15], speed: [6, 12], ramp: FX_SHIELD_SEC_RAMP, alpha: 0.95, erosion: 0.35, disturb: 0.12, fresnel: 0.25, distort: 0, mode: 0, flow: 0.1, gravity: 9, drag: 1.2, endScale: 0.9 },
    { role: 1, kind: 1, count: 10, life: [0.16, 0.32], size: [0.045, 0.07], sizeY: [0.8, 1.3], speed: [10, 16], ramp: FX_SHIELD_SEC_RAMP, alpha: 0.95, erosion: 0.3, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0.4, gravity: 7, drag: 1.2, endScale: 1.0 },
    { role: 2, kind: 4, count: 4, life: [0.36, 0.62], size: [0.08, 0.13], speed: [2.5, 5.5], ramp: FX_SHIELD_AMB_RAMP, alpha: 0.58, erosion: 0.52, disturb: 0.1, fresnel: 0, distort: 0, mode: 0, flow: 0, gravity: 10, drag: 1.1, endScale: 0.95 },
    { role: 2, kind: 10, count: 2, life: [0.36, 0.62], size: [0.32, 0.85], speed: [0.6, 1.5], ramp: FX_SHIELD_SMOKE_RAMP, alpha: 0.16, erosion: 0.52, disturb: 0.2, fresnel: 0, distort: 0, mode: 1, flow: 0.12, gravity: -0.1, drag: 1.4, endScale: 1.1, minTier: 1 },
  ],
  feedback: { hitstop: 0, slowMo: 0, shake: 0.45, camKick: 0.24, flash: 0.14, chroma: 0.3, light: [6.8, 2.2, 0.12], lightColor: [0.35, 0.90, 1.0] },
};

const FX_SPECS = {
  'fx.combat.hit': FX_HIT_LIGHT_SPEC,
  'fx.combat.heavy': FX_HIT_HEAVY_SPEC,
  'fx.nitro.flame-plume': FX_NITRO_PLUME_SPEC,
  'fx.overdrive.rings': FX_OVERDRIVE_RINGS_SPEC,
  'fx.overdrive.embers': FX_OVERDRIVE_RINGS_SPEC,
  'fx.overdrive.orbit': FX_OVERDRIVE_RINGS_SPEC,
  'fx.overdrive.pillars': FX_OVERDRIVE_RINGS_SPEC,
  'fx.overdrive.burst': FX_OVERDRIVE_RINGS_SPEC,
  'fx.overdrive.activation': FX_OVERDRIVE_RINGS_SPEC,
  'fx.combat.parry': FX_PARRY_SPEC,
  'fx.combat.block': FX_GUARD_SPEC,
  'fx.combat.hurt': FX_HURT_SPEC,
  'fx.combat.hurt-heavy': FX_HURT_HEAVY_SPEC,
  'fx.crash.player-wreck': FX_PLAYER_WRECK_SPEC,
  'fx.collision.wreck': FX_WRECK_SPEC,
  'fx.lightning.purple-strike': FX_LIGHTNING_STRIKE_SPEC,
  'fx.lightning.taunt-burst': FX_LIGHTNING_TAUNT_SPEC,
  'fx.firework.celebration': FX_FIREWORK_SPEC,
  'fx.ram.juggernaut': FX_RAM_SPEC,
  'fx.weapon.infuse': FX_WEAPON_INFUSE_SPEC,
  'fx.weapon.air-swing': FX_AIR_SWING_SPEC,
  'fx.weapon.slash': FX_SLASH_FALLBACK_SPEC,
  'fx.tire.spray': FX_TIRE_SPRAY_SPEC,
  'fx.streamline.ribbons': FX_STREAMLINE_SPEC,
  'fx.ai.exhaust-glow': FX_AI_EXHAUST_CYAN_SPEC,
  'fx.shield.energy': FX_SHIELD_ENERGY_SPEC,
  'fx.shield.break': FX_SHIELD_BREAK_SPEC,
};
const FX_PILOT_SPECS = FX_SPECS;

function fxGetSpec(id) {
  return FX_SPECS[id] || FX_HIT_LIGHT_SPEC;
}
