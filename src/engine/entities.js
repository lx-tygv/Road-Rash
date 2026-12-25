// ==================== entities.js ====================
// ============================================================================
// entities.js — procedural bikes, riders, scarves, traffic, obstacles, wrecks
// ============================================================================
const BIKE_SPECS = [
  {
    id: 'nightfalcon', name: '夜隼', en: 'NIGHTFALCON', cls: '均衡型', emblem: '隼',
    tagline: '夜之城巡游者的标配，攻守兼备，指哪打哪。',
    speedMax: 46.0, accel: 13.6, steerAccel: 47, latMax: 17.0, health: 100, nitroMax: 100,
    boostPower: 1.00, armor: 1.00, boostDrain: 23, regen: 1.0,
    rating: { speed: 4, accel: 4, handling: 5, armor: 3 },
    palette: {
      primary: [0.055, 0.14, 0.40], secondary: [0.035, 0.045, 0.085], accent: [0.10, 0.88, 1.0],
      visor: [0.35, 0.95, 1.0], suit: [0.03, 0.034, 0.052], scarf2: [0.9, 0.16, 0.62],
      weapon: null, spikes: false,
    },
  },
  {
    id: 'crimson', name: '赤焰', en: 'CRIMSON', cls: '极速型', emblem: '焰',
    tagline: '直道上的红色闪电，极速最高、氮气最猛，但车轻皮薄。',
    speedMax: 49.0, accel: 12.9, steerAccel: 41, latMax: 15.6, health: 88, nitroMax: 112,
    boostPower: 1.12, armor: 1.10, boostDrain: 25, regen: 1.04,
    rating: { speed: 5, accel: 4, handling: 3, armor: 2 },
    palette: {
      primary: [0.42, 0.035, 0.055], secondary: [0.09, 0.025, 0.028], accent: [1.0, 0.32, 0.08],
      visor: [1.0, 0.5, 0.16], suit: [0.045, 0.028, 0.032], scarf2: [1.0, 0.78, 0.2],
      weapon: null, spikes: true,
    },
  },
  {
    id: 'titan', name: '铁壁', en: 'TITAN', cls: '重装型', emblem: '壁',
    tagline: '重型装甲街车，血厚耐撞，转向略沉，但没人能轻易把你打下车。',
    speedMax: 43.5, accel: 12.0, steerAccel: 40, latMax: 15.0, health: 132, nitroMax: 90,
    boostPower: 0.95, armor: 0.78, boostDrain: 20, regen: 0.9,
    rating: { speed: 3, accel: 3, handling: 4, armor: 5 },
    palette: {
      primary: [0.15, 0.18, 0.10], secondary: [0.055, 0.06, 0.045], accent: [0.72, 1.0, 0.22],
      visor: [0.82, 1.0, 0.32], suit: [0.04, 0.045, 0.03], scarf2: [1.0, 0.55, 0.1],
      weapon: null, spikes: true,
    },
  },
];
const BIKE_CARD_GRAD = [
  'linear-gradient(135deg, #0b2b4d 0%, #062034 55%, #04101f 100%)',
  'linear-gradient(135deg, #4a0b1b 0%, #2a0612 55%, #12030a 100%)',
  'linear-gradient(135deg, #253018 0%, #141c0d 55%, #090d06 100%)',
];

const SEAT_COLORS = [
  { name: '青', css: '#24f0ff', rgb: [0.10, 0.88, 1.0] },
  { name: '橙', css: '#ff8a2a', rgb: [1.0, 0.50, 0.14] },
  { name: '品红', css: '#ff3fb4', rgb: [1.0, 0.22, 0.68] },
  { name: '黄绿', css: '#b6ff3b', rgb: [0.68, 1.0, 0.20] },
];
function seatColor(seat) { return SEAT_COLORS[((parseInt(seat, 10) || 0) % 4 + 4) % 4]; }
function makeSeatPalette(seat, spec) {
  const c = seatColor(seat).rgb, o = spec.palette;
  return {
    primary: mulc(c, 0.42), secondary: mulc(c, 0.16), accent: c.slice(),
    visor: mixc(c, [1, 1, 1], 0.55), suit: mulc(c, 0.09), scarf2: mixc(c, [1, 1, 1], 0.28),
    weapon: o.weapon || null, spikes: !!o.spikes, boss: false,
  };
}

function makePalette(o) {
  return {
    primary: o.primary, secondary: o.secondary || mulc(o.primary, 0.45), accent: o.accent,
    visor: o.visor || o.accent, suit: o.suit || [0.035, 0.035, 0.05],
    scarf2: o.scarf2 || o.accent, weapon: o.weapon || null, spikes: !!o.spikes, boss: !!o.boss,
  };
}

// ---------------------------------------------------------------------------
// Racer meshes
// ---------------------------------------------------------------------------
function buildRacerMeshes(gl, pal) {
  const P = {
    frame: buildBikeFrame(gl, pal),
    wheelF: buildWheelMesh(gl, pal, true),
    wheelR: buildWheelMesh(gl, pal, false),
    upper: buildRiderUpper(gl, pal),
    armL: buildArmMesh(gl, pal, -1, null),
    armR: buildArmMesh(gl, pal, 1, pal.weapon),
    legL: buildLegMesh(gl, pal, -1),
    legR: buildLegMesh(gl, pal, 1),
    // Baked idle pose of all four limbs in bike-root space: 1 draw call instead of 4.
    limbs: buildLimbsMesh(gl, pal),
    ragdoll: buildRagdoll(gl, pal),
  };
  return P;
}

function buildWheelMesh(gl, pal, front) {
  const mb = new MeshBuilder();
  const tire = [0.012, 0.013, 0.018], rim = pal.accent, rimDim = mulc(pal.accent, 0.55);
  const metal = [0.14, 0.15, 0.19], dark = [0.05, 0.055, 0.07];
  mb.torus(0, 0, 0, WHEEL_RADIUS - 0.115, 0.115, 'x', tire, 0, 0.08, 18, 7);
  mb.torus(0, 0, 0, 0.262, 0.03, 'x', rim, 2.6, 0.5, 18, 5);
  // inner rim ring
  mb.torus(front ? -0.07 : 0.07, 0, 0, 0.17, 0.022, 'x', rimDim, 1.2, 0.6, 14, 4);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU;
    mb.box(0, Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0.06, 0.27, 0.055, metal, 0, 0.9, a, 0, 0);
  }
  // hub
  mb.cylinder([-0.115, 0, 0], [0.115, 0, 0], 0.085, 0.085, dark, 0, 0.85, 8, true);
  mb.torus(0.112, 0, 0, 0.055, 0.016, 'x', rim, 2.2, 0.3, 10, 4);
  return mb.build(gl);
}

// Shared exhaust mouth centre (bike-local): mesh pipes and nitro VFX anchors both read this.
const BIKE_EXHAUST_X = 0.305, BIKE_EXHAUST_Y = 0.832, BIKE_EXHAUST_Z = -1.045;

function buildBikeFrame(gl, pal) {
  const mb = new MeshBuilder();
  const pr = pal.primary, sec = pal.secondary, acc = pal.accent;
  const dark = [0.022, 0.024, 0.034], metal = [0.075, 0.082, 0.105], chrome = [0.34, 0.37, 0.44];
  const prHi = mulc(pr, 1.30);
  // engine block
  mb.box(0, 0.66, -0.04, 0.52, 0.45, 0.72, metal, 0, 0.85);
  mb.box(0, 0.68, -0.04, 0.56, 0.09, 0.48, acc, 2.2, 0);
  mb.box(0, 0.46, -0.02, 0.34, 0.15, 0.92, dark, 0, 0.6);
  // cooling fins
  for (let k = 0; k < 4; k++) mb.box(0, 0.58 + k * 0.08, 0.33, 0.44, 0.035, 0.08, chrome, 0, 0.9);
  // swingarm + rear shock
  for (const sx of [-1, 1]) mb.box(sx * 0.22, 0.50, -0.53, 0.075, 0.12, 0.78, metal, 0, 0.9, -0.08, 0, 0);
  mb.cylinder([0, 0.60, -0.34], [0, 0.97, -0.72], 0.052, 0.045, chrome, 0, 0.95, 6, true);
  mb.cylinder([0.0, 0.74, -0.49], [0, 0.82, -0.56], 0.085, 0.085, acc, 2.4, 0.3, 6, false);
  // exhaust pipes both sides
  for (const sx of [-1, 1]) {
    mb.cylinder([sx * 0.19, 0.44, 0.18], [sx * 0.29, 0.80, -0.86], 0.07, 0.088, metal, 0.15, 0.9, 8, true);
    mb.cylinder([sx * 0.29, 0.80, -0.86], [sx * BIKE_EXHAUST_X, BIKE_EXHAUST_Y + 0.003, BIKE_EXHAUST_Z + 0.005], 0.098, 0.10, [0.16, 0.12, 0.1], 0, 0.9, 8, true);
    mb.torus(sx * BIKE_EXHAUST_X, BIKE_EXHAUST_Y, BIKE_EXHAUST_Z + 0.015, 0.075, 0.025, 'z', [1.0, 0.42, 0.10], 2.4, 0, 12, 4);
    mb.torus(sx * BIKE_EXHAUST_X, BIKE_EXHAUST_Y, BIKE_EXHAUST_Z, 0.04, 0.02, 'z', [1.0, 0.72, 0.4], 2.8, 0, 10, 4);
  }
  // tank
  mb.box(0, 1.02, 0.12, 0.44, 0.31, 0.84, prHi, 0.03, 0.85);
  mb.box(0, 1.18, 0.16, 0.30, 0.10, 0.52, sec, 0, 0.7);
  for (const sx of [-1, 1]) mb.box(sx * 0.226, 0.99, 0.18, 0.022, 0.055, 0.62, acc, 3.2, 0);
  // seat
  mb.box(0, 1.055, -0.48, 0.36, 0.12, 0.6, dark, 0, 0.2, 0.06, 0, 0);
  // tail
  mb.box(0, 1.0, -0.92, 0.30, 0.19, 0.38, prHi, 0, 0.8, -0.12, 0, 0);
  mb.box(0, 1.05, -1.11, 0.34, 0.065, 0.07, [1.0, 0.08, 0.13], 4.6, 0);
  mb.box(0, 0.985, -1.105, 0.22, 0.03, 0.06, [1.0, 0.5, 0.2], 3.0, 0);
  mb.box(0, 0.82, -0.87, 0.30, 0.07, 0.52, sec, 0, 0.7, 0.25, 0, 0);
  // rear plate accent
  mb.box(0, 0.90, -1.14, 0.2, 0.12, 0.025, acc, 2.4, 0);
  // front forks
  for (const sx of [-1, 1]) {
    mb.cylinder([sx * 0.155, 1.20, 0.50], [sx * 0.17, 0.44, 0.85], 0.045, 0.052, chrome, 0, 0.95, 8, true);
    mb.torus(sx * 0.165, 0.70, 0.64, 0.055, 0.018, 'x', acc, 2.4, 0.2, 8, 4);
  }
  // front fender
  mb.box(0, 0.71, 0.86, 0.27, 0.06, 0.52, sec, 0, 0.8, -0.16, 0, 0);
  mb.box(0, 0.755, 0.99, 0.30, 0.04, 0.20, acc, 2.6, 0, -0.36, 0, 0);
  // front cowl
  mb.box(0, 0.96, 0.65, 0.50, 0.34, 0.48, prHi, 0.02, 0.85, -0.22, 0, 0);
  mb.box(0, 0.88, 0.85, 0.35, 0.19, 0.3, sec, 0, 0.8, -0.36, 0, 0);
  mb.box(0, 1.19, 0.61, 0.38, 0.22, 0.035, [0.07, 0.11, 0.2], 0.4, 0.95, -0.55, 0, 0);
  // headlight
  mb.sphere(0, 0.90, 0.955, 0.165, 0.105, 0.07, [0.78, 0.93, 1.0], 5.8, 0, 8, 5);
  mb.box(0, 0.88, 0.97, 0.3, 0.045, 0.05, acc, 4.0, 0, 0, 0, 0);
  // small DRL brow above headlight
  mb.box(0, 1.04, 0.87, 0.42, 0.035, 0.05, acc, 3.6, 0, -0.35, 0, 0);
  // side fairings
  for (const sx of [-1, 1]) {
    mb.box(sx * 0.275, 0.80, 0.34, 0.10, 0.42, 0.64, prHi, 0.02, 0.85, 0, 0, sx * 0.14);
    mb.box(sx * 0.323, 0.83, 0.36, 0.025, 0.075, 0.48, acc, 3.3, 0, 0, 0, sx * 0.14);
    mb.box(sx * 0.35, 0.87, 0.55, 0.17, 0.05, 0.25, sec, 0, 0.7, 0, 0, sx * 0.38);
    // front brake disc glow ring visual
    mb.box(sx * 0.30, 0.69, 0.10, 0.03, 0.14, 0.34, sec, 0, 0.6);
  }
  // handlebar + grips + mirrors
  mb.cylinder([-0.36, 1.30, 0.42], [0.36, 1.30, 0.42], 0.034, 0.034, metal, 0, 0.85, 8, true);
  for (const sx of [-1, 1]) {
    mb.cylinder([sx * 0.335, 1.30, 0.35], [sx * 0.36, 1.30, 0.47], 0.056, 0.056, dark, 0, 0.35, 8, true);
    mb.box(sx * 0.37, 1.41, 0.50, 0.13, 0.05, 0.06, acc, 2.6, 0, 0, sx * 0.35, 0);
    mb.cylinder([sx * 0.33, 1.32, 0.44], [sx * 0.37, 1.40, 0.50], 0.018, 0.018, metal, 0, 0.8, 5, false);
  }
  // underglow bars
  mb.box(0, 0.345, 0.05, 0.26, 0.045, 0.92, acc, 3.0, 0);
  mb.box(0, 0.47, 0.72, 0.36, 0.05, 0.2, acc, 2.4, 0);
  // footpegs
  for (const sx of [-1, 1]) mb.cylinder([sx * 0.2, 0.5, 0.0], [sx * 0.33, 0.5, 0.0], 0.03, 0.025, metal, 0, 0.8, 6, true);
  // spikes / style kits
  if (pal.spikes) {
    for (const sx of [-1, 1]) {
      mb.box(sx * 0.29, 0.73, 0.68, 0.06, 0.28, 0.2, acc, 2.4, 0.2, -0.55, 0, sx * 0.25);
      mb.box(sx * 0.24, 1.05, -1.0, 0.05, 0.26, 0.14, prHi, 0, 0.7, 0.45, 0, sx * 0.2);
    }
  }
  if (pal.boss) {
    // extra golden fairing trim + twin exhaust glow + horns on cowl
    for (const sx of [-1, 1]) {
      mb.box(sx * 0.20, 1.18, 0.78, 0.045, 0.42, 0.08, [1.0, 0.78, 0.25], 3.2, 0.3, -0.5, 0, sx * 0.35);
      mb.torus(sx * 0.36, 0.80, 0.15, 0.22, 0.03, 'x', [1.0, 0.7, 0.2], 3.0, 0.2, 14, 4);
    }
    mb.box(0, 0.62, -0.3, 0.62, 0.2, 0.5, [0.12, 0.06, 0.05], 0, 0.6);
  }
  return mb.build(gl);
}

function buildRiderUpper(gl, pal) {
  const mb = new MeshBuilder();
  const suit = pal.suit, acc = pal.accent, pr = pal.primary, prHi = mulc(pr, 1.32), sec = pal.secondary;
  // torso (local origin = hip pivot; leaning forward)
  mb.box(0, 0.30, 0.15, 0.44, 0.62, 0.30, suit, 0.01, 0.3, 0.42, 0, 0);
  mb.box(0, 0.44, 0.288, 0.37, 0.23, 0.045, prHi, 0, 0.55, 0.42, 0, 0);
  mb.box(0, 0.47, 0.313, 0.075, 0.40, 0.03, acc, 2.9, 0, 0.42, 0, 0);
  mb.box(0, 0.59, 0.245, 0.30, 0.06, 0.11, sec, 0, 0.5, 0.42, 0, 0);
  // shoulder pads
  for (const sx of [-1, 1]) {
    mb.box(sx * 0.27, 0.53, 0.17, 0.17, 0.18, 0.31, prHi, 0.02, 0.6, 0.42, 0, sx * 0.2);
    mb.box(sx * 0.355, 0.55, 0.19, 0.025, 0.09, 0.24, acc, 2.8, 0, 0.42, 0, sx * 0.2);
  }
  // back pack / thruster
  mb.box(0, 0.35, -0.015, 0.30, 0.35, 0.15, [0.035, 0.04, 0.055], 0, 0.55, 0.42, 0, 0);
  mb.box(0, 0.25, -0.10, 0.22, 0.065, 0.05, acc, 3.4, 0);
  mb.box(0, 0.36, -0.10, 0.26, 0.04, 0.04, sec, 0, 0.5);
  // neck + collar
  mb.cylinder([0, 0.58, 0.28], [0, 0.68, 0.36], 0.088, 0.082, suit, 0, 0.2, 7, false);
  mb.box(0, 0.63, 0.30, 0.30, 0.09, 0.20, prHi, 0, 0.5, 0.42, 0, 0);
  // helmet
  mb.sphere(0, 0.775, 0.43, 0.205, 0.23, 0.24, pr, 0.06, 0.9, 10, 7);
  mb.sphere(0, 0.80, 0.42, 0.195, 0.19, 0.20, mulc(pr, 1.9), 0.03, 0.85, 10, 6);
  // visor
  mb.box(0, 0.785, 0.585, 0.31, 0.085, 0.085, pal.visor, 4.4, 0.2, 0.12, 0, 0);
  mb.box(0, 0.785, 0.625, 0.22, 0.035, 0.03, [1, 1, 1], 4.0, 0, 0.12, 0, 0);
  // jaw guard
  mb.box(0, 0.69, 0.535, 0.24, 0.10, 0.13, sec, 0, 0.7, 0.25, 0, 0);
  // crest
  mb.box(0, 0.985, 0.36, 0.06, 0.13, 0.38, acc, 2.8, 0, 0.3, 0, 0);
  if (pal.spikes || pal.boss) {
    for (const sx of [-1, 1]) {
      mb.box(sx * 0.18, 0.97, 0.36, 0.055, 0.30, 0.08, pal.boss ? [1.0, 0.72, 0.2] : acc, 2.7, 0.2, -0.4, 0, sx * 0.62);
    }
  }
  if (pal.boss) {
    mb.box(0, 0.66, 0.31, 0.46, 0.10, 0.22, [0.35, 0.06, 0.04], 0.05, 0.7, 0.42, 0, 0);
    mb.box(0, 0.35, 0.08, 0.24, 0.10, 0.05, [1.0, 0.65, 0.15], 2.8, 0);
  }
  return mb.build(gl);
}

function appendArmMesh(mb, pal, sx, weapon) {
  const suit = pal.suit, acc = pal.accent, prHi = mulc(pal.primary, 1.32);
  const elbow = [sx * 0.04, -0.235, 0.165];
  const hand = [elbow[0] + sx * 0.05, elbow[1] - 0.165, elbow[2] + 0.235];
  mb.limb([0, 0, 0], elbow, 0.075, suit, 0, 0.25, 7, true);
  mb.sphere(elbow[0], elbow[1], elbow[2], 0.086, 0.086, 0.086, prHi, 0.02, 0.55, 7, 5);
  mb.limb(elbow, hand, 0.066, prHi, 0.02, 0.5, 7, true);
  mb.box(elbow[0] + sx * 0.062, elbow[1] - 0.02, elbow[2] + 0.06, 0.025, 0.16, 0.10, acc, 2.6, 0, 0.35, 0, 0);
  // glove + knuckle glow
  mb.sphere(hand[0], hand[1], hand[2], 0.098, 0.092, 0.105, [0.028, 0.03, 0.04], 0, 0.3, 7, 5);
  mb.box(hand[0], hand[1] + 0.045, hand[2] + 0.035, 0.135, 0.042, 0.14, acc, 2.8, 0);
  if (weapon === 'pipe' && sx > 0) {
    const hx = hand[0], hy = hand[1] + 0.02, hz = hand[2];
    mb.cylinder([hx, hy, hz - 0.14], [hx + 0.12, hy + 0.26, hz + 0.98], 0.036, 0.042, [0.22, 0.24, 0.3], 0, 0.95, 6, true);
    mb.cylinder([hx + 0.10, hy + 0.23, hz + 0.84], [hx + 0.13, hy + 0.29, hz + 1.08], 0.07, 0.075, [0.3, 0.32, 0.4], 0.1, 0.95, 6, true);
    mb.torus(hx + 0.13, hy + 0.285, hz + 1.02, 0.055, 0.018, 'z', acc, 3.2, 0, 10, 4);
  } else if (weapon === 'chain' && sx > 0) {
    const hx = hand[0], hy = hand[1] + 0.02, hz = hand[2];
    mb.cylinder([hx, hy, hz - 0.10], [hx + 0.06, hy + 0.14, hz + 0.32], 0.036, 0.036, [0.12, 0.13, 0.17], 0, 0.85, 6, true);
    for (let k = 0; k < 5; k++) {
      const t = k / 4;
      mb.box(hx + 0.06 + t * 0.22, hy + 0.16 + t * 0.30 + Math.sin(k * 1.7) * 0.05, hz + 0.42 + t * 0.72, 0.07, 0.07, 0.20, k % 2 ? acc : [0.9, 0.95, 1.0], 3.2, 0, 0.4 + Math.sin(k) * 0.3, 0, 0.2);
      mb.torus(hx + 0.06 + t * 0.22, hy + 0.16 + t * 0.30, hz + 0.42 + t * 0.72, 0.075, 0.022, 'z', acc, 2.8, 0, 8, 4);
    }
  } else if (weapon === 'blade' && sx > 0) {
    const hx = hand[0], hy = hand[1] + 0.02, hz = hand[2];
    mb.cylinder([hx, hy, hz - 0.18], [hx + 0.06, hy + 0.14, hz + 0.30], 0.04, 0.044, [0.2, 0.12, 0.06], 0, 0.9, 6, true);
    mb.box(hx + 0.06, hy + 0.15, hz + 0.36, 0.26, 0.07, 0.10, [1.0, 0.72, 0.2], 3.0, 0.4, 0.35, 0, 0);
    mb.box(hx + 0.13, hy + 0.30, hz + 1.12, 0.055, 0.20, 1.52, [1.0, 0.28, 0.07], 3.0, 0.2, 0.34, 0, 0);
    mb.box(hx + 0.155, hy + 0.33, hz + 1.16, 0.028, 0.075, 1.42, [1.0, 0.86, 0.45], 5.2, 0.1, 0.34, 0, 0);
    mb.box(hx + 0.13, hy + 0.52, hz + 1.8, 0.03, 0.34, 0.18, [1.0, 0.5, 0.12], 2.6, 0, 0.9, 0, 0);
  }
  return mb;
}
function buildArmMesh(gl, pal, sx, weapon) {
  return appendArmMesh(new MeshBuilder(), pal, sx, weapon).build(gl);
}

function appendLegMesh(mb, pal, sx) {
  const suit = pal.suit, acc = pal.accent, prHi = mulc(pal.primary, 1.3);
  const knee = [sx * 0.10, -0.27, 0.32];
  const foot = [knee[0] - sx * 0.02, knee[1] - 0.285, knee[2] - 0.22];
  mb.limb([0, 0, 0], knee, 0.105, suit, 0.01, 0.2, 7, true);
  mb.sphere(knee[0], knee[1], knee[2], 0.115, 0.11, 0.115, prHi, 0.02, 0.5, 7, 5);
  mb.box(knee[0] + sx * 0.085, knee[1] - 0.01, knee[2] + 0.04, 0.03, 0.16, 0.14, acc, 2.5, 0, 0, 0, 0);
  mb.limb(knee, foot, 0.085, prHi, 0.02, 0.45, 7, true);
  // knee armor plate
  mb.box(knee[0], knee[1] + 0.035, knee[2] + 0.095, 0.16, 0.16, 0.05, pal.secondary, 0, 0.7, 0.2, 0, 0);
  // boot
  mb.box(foot[0], foot[1] - 0.035, foot[2] + 0.07, 0.16, 0.13, 0.34, [0.025, 0.027, 0.036], 0, 0.4, 0.08, 0, 0);
  mb.box(foot[0], foot[1] - 0.085, foot[2] + 0.07, 0.17, 0.045, 0.30, acc, 2.4, 0, 0.08, 0, 0);
  return mb;
}
function buildLegMesh(gl, pal, sx) {
  return appendLegMesh(new MeshBuilder(), pal, sx).build(gl);
}
// Merge armL/armR/legL/legR at their idle root offsets (arms & legs at rest).
function buildLimbsMesh(gl, pal) {
  const mb = new MeshBuilder();
  mb.ox = -0.27; mb.oy = 1.70; mb.oz = 0.06;
  appendArmMesh(mb, pal, -1, null);
  mb.ox = 0.27; mb.oy = 1.70; mb.oz = 0.06;
  appendArmMesh(mb, pal, 1, pal.weapon);
  mb.ox = -0.16; mb.oy = 1.13; mb.oz = -0.25;
  appendLegMesh(mb, pal, -1);
  mb.ox = 0.16; mb.oy = 1.13; mb.oz = -0.25;
  appendLegMesh(mb, pal, 1);
  mb.ox = 0; mb.oy = 0; mb.oz = 0;
  return mb.build(gl);
}

function buildRagdoll(gl, pal) {
  // merged rider for wreck tumbles (riding pose, bike-space coords)
  const mb = new MeshBuilder();
  const suit = pal.suit, acc = pal.accent, prHi = mulc(pal.primary, 1.32), sec = pal.secondary;
  // torso around (0, 1.42, -0.06) leaning
  mb.box(0, 1.42, -0.08, 0.44, 0.72, 0.30, suit, 0.01, 0.3, 0.5, 0, 0);
  mb.box(0, 1.55, 0.09, 0.34, 0.24, 0.05, prHi, 0, 0.55, 0.5, 0, 0);
  mb.box(0, 1.57, 0.12, 0.08, 0.38, 0.035, acc, 2.6, 0, 0.5, 0, 0);
  mb.box(0, 1.42, -0.25, 0.30, 0.34, 0.14, [0.035, 0.04, 0.055], 0, 0.5, 0.5, 0, 0);
  for (const sx of [-1, 1]) {
    mb.box(sx * 0.27, 1.65, 0.0, 0.17, 0.18, 0.31, prHi, 0, 0.6, 0.42, 0, sx * 0.2);
    // arms out
    mb.limb([sx * 0.28, 1.65, 0.05], [sx * 0.48, 1.38, 0.26], 0.075, suit, 0, 0.25, 6, true);
    mb.limb([sx * 0.48, 1.38, 0.26], [sx * 0.58, 1.22, 0.48], 0.064, prHi, 0, 0.45, 6, true);
    mb.sphere(sx * 0.58, 1.22, 0.48, 0.095, 0.09, 0.10, [0.03, 0.03, 0.04], 0, 0.3, 6, 4);
    // legs forward/down
    mb.limb([sx * 0.16, 1.15, -0.25], [sx * 0.27, 0.86, 0.08], 0.105, suit, 0, 0.2, 6, true);
    mb.limb([sx * 0.27, 0.86, 0.08], [sx * 0.24, 0.58, 0.13], 0.085, prHi, 0, 0.45, 6, true);
    mb.box(sx * 0.24, 0.54, 0.18, 0.16, 0.14, 0.34, [0.025, 0.027, 0.036], 0, 0.4, 0.08, 0, 0);
  }
  mb.cylinder([0, 1.78, 0.08], [0, 1.88, 0.16], 0.085, 0.08, suit, 0, 0.2, 6, false);
  mb.sphere(0, 1.97, 0.16, 0.205, 0.23, 0.24, mulc(pal.primary, 1.35), 0.04, 0.88, 9, 6);
  mb.box(0, 1.97, 0.31, 0.30, 0.085, 0.085, pal.visor, 4.2, 0.2, 0.1, 0, 0);
  mb.box(0, 2.17, 0.08, 0.06, 0.13, 0.36, acc, 2.6, 0.2, 0.3, 0, 0);
  if (pal.spikes || pal.boss) {
    for (const sx of [-1, 1]) mb.box(sx * 0.18, 2.16, 0.09, 0.055, 0.28, 0.08, pal.boss ? [1.0, 0.72, 0.2] : acc, 2.6, 0.2, -0.4, 0, sx * 0.6);
  }
  if (pal.weapon === 'blade') {
    mb.box(0.62, 1.35, 0.9, 0.05, 0.2, 1.5, [1.0, 0.3, 0.08], 3.0, 0.2, 0.34, 0, 0);
  } else if (pal.weapon === 'pipe') {
    mb.limb([0.58, 1.25, 0.5], [0.7, 1.5, 1.35], 0.04, [0.22, 0.24, 0.3], 0, 0.9, 6, true);
  } else if (pal.weapon === 'chain') {
    for (let k = 0; k < 4; k++) mb.box(0.6 + k * 0.04, 1.3 + k * 0.06, 0.7 + k * 0.2, 0.07, 0.07, 0.18, acc, 3.0, 0);
  }
  return mb.build(gl);
}

// ---------------------------------------------------------------------------
// Scarf ribbons (dynamic additive holo strips)
// ---------------------------------------------------------------------------
const SCARF_SEG = 15;
const SCARF_SLOT_VERTS = SCARF_SEG * 6;
// Single batched dynamic VBO/VAO shared by every scarf ribbon (1 upload + 1 draw per frame).
const SCARF = {
  pool: [], active: [], data: null, vao: null, vbo: null,
  maxSlots: 20, vertCount: 0,
};
function initScarves(gl, count = 20) {
  const slots = Math.max(1, count | 0);
  SCARF.maxSlots = slots;
  SCARF.pool.length = 0; SCARF.active.length = 0;
  for (let i = 0; i < slots; i++) SCARF.pool.push({ used: false });
  SCARF.data = new Float32Array(slots * SCARF_SLOT_VERTS * 11);
  SCARF.vertCount = 0;
  const vao = gl.createVertexArray(), vbo = gl.createBuffer();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, SCARF.data.byteLength, gl.DYNAMIC_DRAW);
  const st = 11 * 4;
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, st, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, st, 24);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, st, 36);
  gl.bindVertexArray(null);
  SCARF.vao = vao; SCARF.vbo = vbo;
}
function resetScarves() {
  SCARF.vertCount = 0;
  SCARF.active.length = 0;
  for (let i = 0; i < SCARF.pool.length; i++) SCARF.pool[i].used = false;
}
const _scStart = [0, 0, 0, 0];
function _scPut(data, o, x, y, z, nx, ny, nz, cr, cg, cb, e) {
  data[o] = x; data[o + 1] = y; data[o + 2] = z;
  data[o + 3] = nx; data[o + 4] = ny; data[o + 5] = nz;
  data[o + 6] = cr; data[o + 7] = cg; data[o + 8] = cb;
  data[o + 9] = e; data[o + 10] = 0;
  return o + 11;
}
function updateScarfFor(r, root, time) {
  const slotIdx = r.scarfSlot | 0;
  const data = SCARF.data;
  if (!data || !r.palette) return;
  if (slotIdx < 0 || slotIdx >= SCARF.maxSlots) return;
  if (SCARF.vertCount + SCARF_SLOT_VERTS > SCARF.maxSlots * SCARF_SLOT_VERTS) return;
  // start point = rider upper back in world space
  xform4(root, 0, 1.82, -0.22, _scStart);
  const sx = _scStart[0], sy = _scStart[1], sz = _scStart[2];
  // root axes: R at col 0, U col 1, F col 2
  const rx = root[0], ry = root[1], rz = root[2];
  const ux = root[4], uy = root[5], uz = root[6];
  const fx = root[8], fy = root[9], fz = root[10];
  const qp = (typeof getQualityPreset === 'function') ? getQualityPreset() : null;
  const fxTier = qp && qp.fxTier !== undefined ? (qp.fxTier | 0) : 2;
  const scarfLod = fxTier >= 2 ? 1 : (fxTier === 1 ? 0.85 : 0.68);
  const scarfEmis = fxTier >= 2 ? 1 : (fxTier === 1 ? 0.9 : 0.72);
  const sp = r.speed || 40;
  const wind = (0.65 + sp * 0.012) * scarfLod;
  const cA = r.palette.accent, cB = r.palette.scarf2 || r.palette.accent;
  const aR = cA[0], aG = cA[1], aB = cA[2];
  const bR = cB[0], bG = cB[1], bB = cB[2];
  const nx = -rx, ny = -ry, nz = -rz;
  const len = 2.5;
  let o = SCARF.vertCount * 11;
  // Streaming scratch scalars for the previous ribbon sample (zero arrays/objects per frame).
  let prevLx = 0, prevLy = 0, prevLz = 0, prevRx = 0, prevRy = 0, prevRz = 0, prevR = 0, prevG = 0, prevB = 0;
  for (let i = 0; i < SCARF_SEG; i++) {
    const t = i / (SCARF_SEG - 1);
    const back = t * len * (0.85 + wind * 0.3);
    const wave = Math.sin(time * (9.0 + wind * 4.0) - t * 7.5 + r.seedPhase) * (0.06 + t * 0.30) * wind;
    const wave2 = Math.cos(time * 6.3 - t * 5.0 + r.seedPhase * 1.7) * (0.03 + t * 0.16) * wind;
    const px = sx - fx * back + rx * wave + ux * (wave2 - t * 0.25);
    const py = sy - fy * back + ry * wave + uy * (wave2 - t * 0.25);
    const pz = sz - fz * back + rz * wave + uz * (wave2 - t * 0.25);
    const w = lerp(0.12, 0.025, t);
    const pLx = px + ux * w, pLy = py + uy * w, pLz = pz + uz * w;
    const pRx = px - ux * w, pRy = py - uy * w, pRz = pz - uz * w;
    const pR = aR + (bR - aR) * t, pG = aG + (bG - aG) * t, pB = aB + (bB - aB) * t;
    if (i > 0) {
      const eA = 1.7 * scarfEmis * (1 - ((i - 1) / SCARF_SEG) * 0.6);
      const eB = 1.7 * scarfEmis * (1 - (i / SCARF_SEG) * 0.6);
      // triangles (l_i, r_i, r_i+1), (l_i, r_i+1, l_i+1)
      o = _scPut(data, o, prevLx, prevLy, prevLz, nx, ny, nz, prevR, prevG, prevB, eA);
      o = _scPut(data, o, prevRx, prevRy, prevRz, nx, ny, nz, prevR, prevG, prevB, eA);
      o = _scPut(data, o, pRx, pRy, pRz, nx, ny, nz, pR, pG, pB, eB);
      o = _scPut(data, o, prevLx, prevLy, prevLz, nx, ny, nz, prevR, prevG, prevB, eA);
      o = _scPut(data, o, pRx, pRy, pRz, nx, ny, nz, pR, pG, pB, eB);
      o = _scPut(data, o, pLx, pLy, pLz, nx, ny, nz, pR, pG, pB, eB);
    }
    prevLx = pLx; prevLy = pLy; prevLz = pLz;
    prevRx = pRx; prevRy = pRy; prevRz = pRz;
    prevR = pR; prevG = pG; prevB = pB;
  }
  SCARF.vertCount = (o / 11) | 0;
  SCARF.pool[slotIdx].used = true;
  SCARF.active.push(slotIdx);
}
function drawScarves(cam, fx) {
  const n = SCARF.vertCount;
  if (!n || !SCARF.vao) { SCARF.vertCount = 0; SCARF.active.length = 0; return; }
  const gl = R.gl, p = R.programs.holo;
  gl.useProgram(p.program);
  setSceneGlobals(p, cam, fx);
  u1f(p, 'uHoloBoost', (fx.holoBoost ?? 1.0) * 1.25);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST);
  gl.bindBuffer(gl.ARRAY_BUFFER, SCARF.vbo);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, SCARF.data, 0, n * 11);
  uM4(p, 'uModel', IDENTITY_M4);
  gl.bindVertexArray(SCARF.vao);
  gl.drawArrays(gl.TRIANGLES, 0, n);
  R.stats.calls++;
  gl.depthMask(true); gl.disable(gl.BLEND);
  SCARF.active.length = 0;
  SCARF.vertCount = 0;
}

// ---------------------------------------------------------------------------
// Cosmetic loadout resolution (visual-only; never touches physics/stats)
// ---------------------------------------------------------------------------
function getRiderLoadout(r) {
  if (!r || !r.isHuman) return null;
  if (typeof G !== 'undefined' && G && r === G.player) {
    if (G.state === 'title' && typeof achGetEffectiveLoadout === 'function') {
      const eff = achGetEffectiveLoadout();
      if (eff) return eff;
    }
    if (typeof achGetEquipped === 'function') {
      const eq = achGetEquipped();
      if (eq) return eq;
    }
  }
  if (r.cosmetics) return r.cosmetics;
  return typeof defaultLoadout === 'function' ? defaultLoadout() : null;
}

// ---------------------------------------------------------------------------
// Draw a racer (bike + rider) with procedural animation
// ---------------------------------------------------------------------------
const _rmRoot = m4.create(), _rmL1 = m4.create(), _rmL2 = m4.create(), _rmL3 = m4.create(), _rmOut = m4.create(), _rmOut2 = m4.create(), _rmOut3 = m4.create();
const _rmCos1 = m4.create(), _rmCos2 = m4.create(), _rmCos3 = m4.create(), _rmCosOut = m4.create();
// Named hand grip sockets in arm-local space (shoulder pivot). Cosmetic weapon
// meshes are authored around the right hand origin (0.09, -0.40, 0.40); mounting
// through a socket shifts them to the active hand (Q = handL, E / idle = handR).
// The legacy bat mesh is centered at origin and uses batPos + hold rotation.
const GRIP_SOCKETS = {
  handR: { name: 'handR', arm: 'right', side: 1, pos: [0.09, -0.40, 0.40], meshShift: [0, 0, 0], batPos: [0.09, -0.39, 0.40] },
  handL: { name: 'handL', arm: 'left', side: -1, pos: [-0.09, -0.40, 0.40], meshShift: [-0.18, 0, 0], batPos: [-0.09, -0.39, 0.40] },
};
function gripSocketForWeaponState(st, anim) {
  if (!st || !st.armed) return null;
  if (anim) {
    const ak = anim.animKind || anim.kind;
    if (ak === 'weaponSwingLeft') return 'handL';
    if (ak === 'weaponSwingRight') return 'handR';
  }
  return 'handR';
}
const _heldDrawScratch = {};
const _COS_HEAD_PIVOT = [0, 1.05, 0.42];
const _COS_BACK_SPIN_PIVOT = [0, 0.48, -0.22];
const _COS_BACK_WINGS_ANCHOR = [0, 0.45, -0.10];
const _COS_TINT_WHITE = _WHITE3;
const _PICK_DIM = [0.45, 0.45, 0.5];
const _armRotOut = [0, 0, 0];
// Module-level arm pose helper reuses _armRotOut to avoid allocating per-arm arrays each frame.
// Human armed swings use animKind weaponSwingLeft / weaponSwingRight with explicit
// left / right pose families (per-weapon amplitudes from the moveset). AI attack
// kinds (weapon / boss / slam / kick / punch / ram) are kept untouched.
function computeArmRot(isLeft, time, seedPhase, block, kind, side, wind, strike, armed, batOnLeft, anim, flinch, pose) {
  const sx = isLeft ? -1 : 1;
  const pY = (pose && Number.isFinite(pose.ampY)) ? pose.ampY : 1;
  const pZ = (pose && Number.isFinite(pose.ampZ)) ? pose.ampZ : 1;
  const pX = (pose && Number.isFinite(pose.ampX)) ? pose.ampX : 1;
  let rY = 0, rZ = 0, rX = 0;
  if (block) {
    rY = isLeft ? 1.15 : -1.15; rZ = isLeft ? 0.45 : -0.45; rX = -0.25;
  } else if (kind === 'weaponSwingLeft' && isLeft) {
    // Left-hand (Q) sweep: lower horizontal arc across the body.
    rY = (0.18 * wind + 1.15 * strike) * pY;
    rZ = -(0.42 * wind + 0.95 * strike) * pZ;
    rX = -(0.22 * wind - 0.18 * strike) * pX;
  } else if (kind === 'weaponSwingRight' && !isLeft) {
    // Right-hand (E) diagonal overhand strike.
    rY = -(0.12 * wind + 0.62 * strike) * pY;
    rZ = (0.58 * wind + 1.32 * strike) * pZ;
    rX = -(0.28 * wind - 0.30 * strike) * pX;
  } else if (kind === 'bat' && side === sx) {
    rY = sx * (-0.10 * wind - 0.40 * strike);
    rZ = sx * (0.50 * wind + 1.10 * strike);
    rX = -(0.25 * wind - 0.30 * strike);
  } else if (kind === 'punch' && side === sx) {
    rY = sx * (-0.55 * wind + 1.85 * strike);
    rZ = sx * (0.25 * wind - 0.55 * strike);
    rX = -0.15 * wind - 0.25 * strike;
  } else if (kind === 'weapon' && !isLeft) {
    rY = 0.95 * wind - 2.25 * strike;
    rZ = 0.85 * wind + 0.50 * strike;
    rX = -0.35 * wind - 0.20 * strike;
  } else if (kind === 'ram') {
    rY = sx * 0.9 * strike; rZ = sx * (0.25 * wind + 0.65 * strike); rX = -0.3 * strike;
  } else if (kind === 'slam' && !isLeft) {
    rY = 0.3 * wind - 0.9 * strike;
    rZ = 1.25 * wind - 0.65 * strike;
    rX = -0.5 * wind - 0.5 * strike;
  } else if (kind === 'boss' && !isLeft) {
    rY = 1.1 * wind - 2.65 * strike;
    rZ = 1.0 * wind + 0.35 * strike;
    rX = -0.4 * wind - 0.25 * strike;
  } else if (armed && !isLeft && (kind === 'weaponSwingLeft' || (!anim && !batOnLeft))) {
    // Off-hand / idle hold pose: weapon rests in the right hand.
    rY = -0.15; rZ = 0.35; rX = -0.12;
  }
  rY += Math.sin(time * 3.1 + (isLeft ? 0.5 : 2.1) + seedPhase) * 0.035 + (flinch ? sx * 0.55 * flinch : 0);
  rZ += (flinch ? 0.35 * flinch : 0);
  _armRotOut[0] = rX; _armRotOut[1] = rY; _armRotOut[2] = rZ;
}

// Exact bike-root transform used by drawRacer (lean + pitch/bank + bob).
function bikeRootBasis(r, time, out) {
  const lean = r.lean || 0;
  const yOff = (r.yOff || 0) + 0.018 * Math.sin(time * 14.0 + r.z * 0.2) * Math.min(1, (r.speed || 0) / 20);
  return roadBasis(r.z, r.lat, yOff, lean, out);
}
// Transform a bike-local exhaust mouth centre into world space (side = -1 left, +1 right).
function bikeExhaustMouth(root, side, out) {
  return xform4(root, side * BIKE_EXHAUST_X, BIKE_EXHAUST_Y, BIKE_EXHAUST_Z, out);
}

function drawRacer(r, p, cam, fx, time) {
  const parts = r.parts;
  if (!parts || !r.alive) return;
  const gl = R.gl;
  const loadout = getRiderLoadout(r);
  const wst = r.isHuman ? heldWeaponState(r, _heldDrawScratch) : null;
  const tint = r.tint || _WHITE3;
  const emisBoost = fx.emisBoost ?? 1.0;
  // Distant racer LOD: far AI bikes keep frame/wheels/torso and drop small limbs.
  const distCam = r.z - cam.pos[2];
  const lodDist = typeof getQualityPreset === 'function' ? getQualityPreset().lodDist : 95;
  const farLod = !r.isHuman && distCam > lodDist;
  const skipLimbs = farLod && !r.attackAnim;
  const skipScarf = !r.isHuman && distCam > lodDist * 1.15;
  const lean = r.lean || 0;
  bikeRootBasis(r, time, _rmRoot);
  // frame
  drawMesh(p, parts.frame, _rmRoot, tint, emisBoost);
  // wheels
  const wf = r.wheelAngle || 0, steer = (r.steerVis || 0) * 0.14;
  m4.translation(_rmL1, 0, WHEEL_RADIUS, 0.86);
  m4.rotY(_rmL2, steer); m4.mul(_rmL1, _rmL1, _rmL2);
  m4.rotX(_rmL2, -wf); m4.mul(_rmOut, _rmRoot, _rmL1); m4.mul(_rmOut2, _rmOut, _rmL2);
  drawMesh(p, parts.wheelF, _rmOut2, tint, emisBoost);
  m4.translation(_rmL1, 0, WHEEL_RADIUS, -0.86);
  m4.rotX(_rmL2, -wf * 1.03); m4.mul(_rmOut, _rmRoot, _rmL1); m4.mul(_rmOut2, _rmOut, _rmL2);
  drawMesh(p, parts.wheelR, _rmOut2, tint, emisBoost);

  // ---- pose values ----
  const anim = r.attackAnim;
  let wind = 0, strike = 0, active = 0;
  if (anim) {
    const wPortion = Math.min(1, anim.windup / anim.dur);
    const prog = anim.t / anim.dur;
    if (prog < wPortion) {
      const k = prog / Math.max(0.001, wPortion);
      wind = easeOutCubic(k); strike = 0;
    } else if (prog < wPortion + 0.34) {
      const k = (prog - wPortion) / 0.34;
      wind = 1 - k; strike = Math.sin(Math.min(1, k * 1.4) * Math.PI * 0.5); active = 1;
    } else {
      const k = (prog - wPortion - 0.34) / Math.max(0.001, 1 - wPortion - 0.34);
      strike = 1 - easeOutCubic(k); wind = 0;
    }
  }
  const flinch = r.hitFlinch || 0;
  const block = r.blocking ? 1 : 0;
  const side = anim ? anim.side : 0;
  const kind = anim ? (anim.animKind || anim.kind) : 'punch';
  const armPose = anim && anim.pose ? anim.pose : null;
  const twistAmp = (armPose && Number.isFinite(armPose.twist)) ? armPose.twist : 1;
  const leanAmp = (armPose && Number.isFinite(armPose.lean)) ? armPose.lean : 1;
  const rollAmp = (armPose && Number.isFinite(armPose.roll)) ? armPose.roll : 1;
  const bob = Math.sin(time * 10.0 + r.seedPhase) * 0.012;
  const speedT = clamp((r.speed || 0) / 60, 0, 1);
  const weaponSwing = kind === 'weaponSwingLeft' || kind === 'weaponSwingRight' || kind === 'bat';

  // ---- rider upper ----
  // hip pivot in bike space
  m4.translation(_rmL1, 0, 1.16, -0.28);
  // hip rot: Y twist, X forward lean/bob, Z counter lean
  const twistY = (weaponSwing ? side * (-0.34 * wind + 0.62 * strike) * twistAmp : (kind === 'weapon' ? (0.34 * wind - 0.62 * strike) : (kind === 'punch' ? side * (0.22 * wind - 0.36 * strike) : side * (-0.10 * wind + 0.24 * strike))));
  const leanX = 0.03 * speedT + bob - (kind === 'ram' ? 0.42 * strike : 0) + (kind === 'punch' ? 0.10 * strike : (weaponSwing ? 0.10 * strike * leanAmp : 0)) + (block ? -0.10 : 0) + flinch * 0.22;
  const rollZ = -lean * 0.55 + (side * (kind === 'kick' ? -0.25 * strike : (weaponSwing ? 0.18 * strike * rollAmp : 0.18 * strike))) + Math.sin(time * 7.0 + r.seedPhase * 2.0) * 0.015 * speedT + (flinch ? Math.sin(time * 42.0) * 0.2 * flinch : 0);
  m4.rotY(_rmL2, twistY); m4.mul(_rmL1, _rmL1, _rmL2);
  m4.rotX(_rmL2, leanX); m4.mul(_rmL1, _rmL1, _rmL2);
  m4.rotZ(_rmL2, rollZ); m4.mul(_rmL1, _rmL1, _rmL2);
  m4.mul(_rmOut, _rmRoot, _rmL1);
  drawMesh(p, parts.upper, _rmOut, tint, emisBoost);

  // ---- 3D cosmetic attachments anchored to rider upper space ----
  if (loadout && !skipLimbs) {
    const upperEmis = emisBoost;
    // head gear (helmet-space mesh, pivot-animated per item)
    if (loadout.head && loadout.head !== 'head_none' && typeof getCosmeticMesh === 'function') {
      const mesh = getCosmeticMesh(gl, loadout.head);
      if (mesh) {
        const item = typeof getCosmetic === 'function' ? getCosmetic(loadout.head) : null;
        const anim = item && item.anim;
        const emisScale = (item && Number.isFinite(item.meshEmis)) ? item.meshEmis : 1.0;
        let mat = _rmOut;
        let emisMul = 1.0;
        if (anim && anim.kind) {
          const pv = (anim.pivot && anim.pivot.length >= 3) ? anim.pivot : _COS_HEAD_PIVOT;
          const seed = r.seedPhase || 0;
          if (anim.kind === 'float') {
            const bob = Math.sin(time * (anim.speed || 3.2) + seed) * (anim.amp || 0.025);
            m4.translation(_rmCosOut, 0, bob, 0);
            m4.mul(_rmCosOut, _rmOut, _rmCosOut);
            mat = _rmCosOut;
          } else if (anim.kind === 'spinHalo') {
            const bob = Math.sin(time * (anim.speed || 3.2) + seed) * (anim.amp || 0.02);
            const spin = time * (anim.spinSpeed || 1.8);
            // T(pivot) * bob * rotY(spin) * T(-pivot)
            m4.translation(_rmCos1, pv[0], pv[1] + bob, pv[2]);
            m4.rotY(_rmCos2, spin);
            m4.mul(_rmCos1, _rmCos1, _rmCos2);
            m4.translation(_rmCos3, -pv[0], -pv[1], -pv[2]);
            m4.mul(_rmCos1, _rmCos1, _rmCos3);
            m4.mul(_rmCosOut, _rmOut, _rmCos1);
            mat = _rmCosOut;
          } else if (anim.kind === 'pulseCrown') {
            const bob = Math.sin(time * (anim.speed || 4.5) + seed) * (anim.amp || 0.02);
            const auraBoost = (r.overdriveT > 0 || r._previewAuraT > 0) ? 0.15 : 0;
            emisMul = 1 + (anim.emisPulse || 0.35) * (0.5 + 0.5 * Math.sin(time * (anim.speed || 4.5))) + auraBoost;
            m4.translation(_rmCosOut, 0, bob, 0);
            m4.mul(_rmCosOut, _rmOut, _rmCosOut);
            mat = _rmCosOut;
          }
        }
        drawMesh(p, mesh, mat, tint, upperEmis * emisMul * emisScale);
      }
    }
    // back gear (torso-space mesh)
    if (loadout.back && loadout.back !== 'back_none' && typeof getCosmeticMesh === 'function') {
      const mesh = getCosmeticMesh(gl, loadout.back);
      if (mesh) {
        const item = typeof getCosmetic === 'function' ? getCosmetic(loadout.back) : null;
        const anim = item && item.anim;
        const emisScale = (item && Number.isFinite(item.meshEmis)) ? item.meshEmis : 1.0;
        let mat = _rmOut;
        let emisMul = 1.0;
        if (anim && anim.kind) {
          if (anim.kind === 'spinBack') {
            const pv = (anim.pivot && anim.pivot.length >= 3) ? anim.pivot : _COS_BACK_SPIN_PIVOT;
            const spin = time * (anim.spinSpeed || 1.4);
            // T(pivot) * rotZ(spin) * T(-pivot)
            m4.translation(_rmCos1, pv[0], pv[1], pv[2]);
            m4.rotZ(_rmCos2, spin);
            m4.mul(_rmCos1, _rmCos1, _rmCos2);
            m4.translation(_rmCos3, -pv[0], -pv[1], -pv[2]);
            m4.mul(_rmCos1, _rmCos1, _rmCos3);
            m4.mul(_rmCosOut, _rmOut, _rmCos1);
            mat = _rmCosOut;
          } else if (anim.kind === 'wings' || anim.kind === 'infernoWings') {
            const ap = _COS_BACK_WINGS_ANCHOR;
            const auraOn = (r.overdriveT > 0 || r._previewAuraT > 0);
            const sx = 1 + 0.04 * Math.sin(time * 4.2) + speedT * 0.05 + (auraOn ? 0.06 : 0);
            const sy = 1 + (sx - 1) * 0.45;
            const seed = r.seedPhase || 0;
            const tiltZ = 0.03 * Math.sin(time * 3.1 + seed);
            const tiltX = 0.018 * Math.sin(time * 4.2 + seed * 1.3);
            emisMul = 1 + (anim.emisPulse || 0.3) * (0.5 + 0.5 * Math.sin(time * 5.0)) + (auraOn ? 0.15 : 0);
            // T(anchor) * rotZ * rotX * scale * T(-anchor)
            m4.translation(_rmCos1, ap[0], ap[1], ap[2]);
            m4.rotZ(_rmCos2, tiltZ);
            m4.mul(_rmCos1, _rmCos1, _rmCos2);
            m4.rotX(_rmCos2, tiltX);
            m4.mul(_rmCos1, _rmCos1, _rmCos2);
            m4.scale(_rmCos2, sx, sy, sx);
            m4.mul(_rmCos1, _rmCos1, _rmCos2);
            m4.translation(_rmCos3, -ap[0], -ap[1], -ap[2]);
            m4.mul(_rmCos1, _rmCos1, _rmCos3);
            m4.mul(_rmCosOut, _rmOut, _rmCos1);
            mat = _rmCosOut;
          }
        }
        drawMesh(p, mesh, mat, tint, upperEmis * emisMul * emisScale);
      }
    }
  }

  // ---- arms & legs (skipped on distant AI LOD unless attacking) ----
  if (!skipLimbs) {
    const idleAiLimbs = !r.isHuman && !anim && !block && !(flinch > 0) && parts.limbs;
    if (idleAiLimbs) {
      // Idle AI riders: both arms + both legs are at rest relative to the bike root,
      // so one merged mesh draw replaces 4 limb draws (exact same geometry & pose).
      drawMesh(p, parts.limbs, _rmRoot, tint, emisBoost);
    } else {
    // Single source of truth: draw a weapon only when the rider is armed (gameplay
    // weaponCharges > 0, or cosmetic equipped in title / workbench preview). Unarmed
    // riders draw neither the cosmetic mesh nor the default bat mesh.
    const armed = !!(wst && wst.armed);
    const weaponId = armed ? wst.cosmeticId : null;
    const weaponMesh = (weaponId && typeof getCosmeticMesh === 'function') ? getCosmeticMesh(gl, weaponId) : null;
    const weaponItem = (weaponId && typeof getCosmetic === 'function') ? (wst.item || getCosmetic(weaponId)) : null;
    const weaponEmisScale = (weaponItem && Number.isFinite(weaponItem.meshEmis)) ? weaponItem.meshEmis : 1.0;
    const weaponEmis = emisBoost * ((r.attackAnim || r.overdriveT > 0 || r._previewAuraT > 0) ? 1.35 : 1.05) * weaponEmisScale;
    const activeSocketName = armed ? gripSocketForWeaponState(wst, anim) : null;
    const activeSocket = activeSocketName ? GRIP_SOCKETS[activeSocketName] : null;
    const batOnLeft = activeSocketName === 'handL';
    for (let sIdx = 0; sIdx < 2; sIdx++) {
      const isLeft = sIdx === 0;
      const sx = isLeft ? -1 : 1;
      computeArmRot(isLeft, time, r.seedPhase, block, kind, side, wind, strike, armed, batOnLeft, anim, flinch, armPose);
      m4.translation(_rmL1, sx * 0.27, 1.70, 0.06);
      m4.rotY(_rmL2, _armRotOut[1]); m4.mul(_rmL1, _rmL1, _rmL2);
      m4.rotZ(_rmL2, _armRotOut[2]); m4.mul(_rmL1, _rmL1, _rmL2);
      m4.rotX(_rmL2, _armRotOut[0]); m4.mul(_rmL1, _rmL1, _rmL2);
      m4.mul(_rmOut, _rmRoot, _rmL1);
      drawMesh(p, isLeft ? parts.armL : parts.armR, _rmOut, tint, emisBoost);
      if (armed && activeSocket && activeSocket.side === sx) {
        if (weaponId && weaponMesh) {
          // Cosmetic weapon mounts to the socket in arm-local space.
          m4.translation(_rmL1, activeSocket.meshShift[0], activeSocket.meshShift[1], activeSocket.meshShift[2]);
          m4.mul(_rmOut3, _rmOut, _rmL1);
          drawMesh(p, weaponMesh, _rmOut3, tint, weaponEmis);
        } else if (!weaponId && typeof WORLD !== 'undefined' && WORLD.batMesh) {
          // Default pickup bat mounts to the same socket with its legacy hold tilt.
          const swinging = !!(anim && (kind === 'weaponSwingLeft' || kind === 'weaponSwingRight') && side === sx);
          m4.translation(_rmL1, activeSocket.batPos[0], activeSocket.batPos[1], activeSocket.batPos[2]);
          m4.rotX(_rmL2, swinging ? (-0.20 - 0.30 * strike) : 0.05); m4.mul(_rmL1, _rmL1, _rmL2);
          m4.rotZ(_rmL2, sx * (swinging ? (-0.80 - 1.30 * strike) : -1.00)); m4.mul(_rmL1, _rmL1, _rmL2);
          m4.mul(_rmOut3, _rmOut, _rmL1);
          drawMesh(p, WORLD.batMesh, _rmOut3, tint, emisBoost * 1.1);
        }
      }
    }
    // ---- legs ----
    for (let sIdx = 0; sIdx < 2; sIdx++) {
      const isLeft = sIdx === 0;
      const sx = isLeft ? -1 : 1;
      let rX = 0, rY = 0, rZ = 0;
      // Upper-body layer: armed weapon swings never move the legs (ride pose kept).
      if (!block && !armed && kind === 'kick' && side === sx) {
        rZ = sx * (0.32 * wind + 0.95 * strike);
        rY = sx * (0.15 * wind + 0.82 * strike);
        rX = -0.35 * wind - 0.55 * strike;
      }
      if (flinch) { rZ += sx * 0.22 * flinch; rX += 0.25 * flinch; }
      m4.translation(_rmL1, sx * 0.16, 1.13, -0.25);
      m4.rotZ(_rmL2, rZ); m4.mul(_rmL1, _rmL1, _rmL2);
      m4.rotY(_rmL2, rY); m4.mul(_rmL1, _rmL1, _rmL2);
      m4.rotX(_rmL2, rX); m4.mul(_rmL1, _rmL1, _rmL2);
      m4.mul(_rmOut, _rmRoot, _rmL1);
      drawMesh(p, isLeft ? parts.legL : parts.legR, _rmOut, tint, emisBoost);
    }
    }
  }
  // scarf (tiny faraway AIs skip the ribbon entirely; nitro boost hides it so the plume owns the tail)
  const scarfBoostHidden = r.boosting || (r._previewBoostT > 0);
  if (r.scarfSlot !== undefined && r.scarfSlot !== null && !skipScarf && !scarfBoostHidden) {
    // only when reasonably close to camera
    const dx = (centerX(r.z) - r.lat) - cam.pos[0], dz = r.z - cam.pos[2];
    if (dx * dx + dz * dz < 130 * 130) updateScarfFor(r, _rmRoot, time);
  }
}

// Draw a wreck (tumbling bike + ragdoll)
const _wkRoot = m4.create(), _wkL = m4.create(), _wkOut = m4.create(), _wkOut2 = m4.create();
function drawWreck(w, p, fx, time) {
  const parts = w.parts;
  if (!parts) return;
  const fade = w.t > w.maxT ? 0 : 1;
  if (!fade) return;
  // root matrix: translation * rotY * rotX * rotZ (order arbitrary for tumble)
  m4.translation(_wkRoot, w.x, w.y, w.z);
  m4.rotY(_wkL, w.ry); m4.mul(_wkRoot, _wkRoot, _wkL);
  m4.rotX(_wkL, w.rx); m4.mul(_wkRoot, _wkRoot, _wkL);
  m4.rotZ(_wkL, w.rz); m4.mul(_wkRoot, _wkRoot, _wkL);
  drawMesh(p, parts.frame, _wkRoot, _WHITE3, fx.emisBoost ?? 1.0);
  m4.translation(_wkL, 0, WHEEL_RADIUS, 0.86); m4.rotX(_wkOut, w.wheelAngle || 0); m4.mul(_wkL, _wkL, _wkOut); m4.mul(_wkOut2, _wkRoot, _wkL);
  drawMesh(p, parts.wheelF, _wkOut2, _WHITE3, fx.emisBoost ?? 1.0);
  m4.translation(_wkL, 0, WHEEL_RADIUS, -0.86); m4.mul(_wkL, _wkL, _wkOut); m4.mul(_wkOut2, _wkRoot, _wkL);
  drawMesh(p, parts.wheelR, _wkOut2, _WHITE3, fx.emisBoost ?? 1.0);
  if (w.riderFly > 0.01) {
    // ragdoll flies independently in world space
    m4.translation(_wkOut2, w.x2, w.y2, w.z2);
    m4.rotX(_wkOut, w.rr1 || 0); m4.mul(_wkOut2, _wkOut2, _wkOut);
    m4.rotZ(_wkOut, w.rr2 || 0); m4.mul(_wkOut2, _wkOut2, _wkOut);
    m4.rotY(_wkOut, (w.rr1 || 0) * 0.5); m4.mul(_wkOut2, _wkOut2, _wkOut);
    drawMesh(p, parts.ragdoll, _wkOut2, _WHITE3, fx.emisBoost ?? 1.0);
  }
}

// ---------------------------------------------------------------------------
// Traffic vehicles
// ---------------------------------------------------------------------------
const TRAFFIC_COLORS = [
  [0.10, 0.62, 0.72], [0.85, 0.62, 0.10], [0.75, 0.14, 0.42], [0.75, 0.78, 0.84],
  [0.18, 0.24, 0.58], [0.85, 0.30, 0.10], [0.45, 0.22, 0.72], [0.22, 0.62, 0.28],
];
const TRAFFIC_DIMS = [
  { hw: 1.05, hl: 2.2, h: 1.35 }, // coupe
  { hw: 1.22, hl: 2.85, h: 2.65 }, // hauler van
  { hw: 1.00, hl: 2.0, h: 2.0 }, // cab
];
const TRAFFIC_MESHES = [[], [], []];
const OBSTACLE_MESHES = [];
function buildTrafficMesh(gl, type, col) {
  const mb = new MeshBuilder();
  const c = col, cHi = mulc(c, 1.22), dark = [0.022, 0.024, 0.032], glass = [0.025, 0.045, 0.075];
  const cyan = [0.25, 0.85, 1.0], red = [1.0, 0.1, 0.12], warm = [1.0, 0.82, 0.55];
  if (type === 0) {
    // sleek hover coupe
    mb.box(0, 0.62, 0, 2.0, 0.5, 4.25, c, 0.02, 0.85);
    mb.box(0, 0.90, 1.35, 1.86, 0.16, 1.45, cHi, 0, 0.85, 0.06, 0, 0);
    mb.box(0, 0.98, -0.30, 1.62, 0.50, 1.95, glass, 0.15, 0.95);
    mb.box(0, 1.27, -0.35, 1.42, 0.08, 1.62, cHi, 0, 0.85);
    mb.box(0, 0.32, 0, 2.06, 0.16, 3.65, dark, 0, 0.4);
    mb.box(0, 0.25, 0, 1.6, 0.05, 3.9, cyan, 2.6, 0);
    // side glow strips
    for (const sx of [-1, 1]) {
      mb.box(sx * 1.015, 0.56, 0, 0.03, 0.08, 3.3, cHi, 2.2, 0.2);
      mb.box(sx * 0.86, 0.39, -2.05, 0.3, 0.24, 0.16, [0.1, 0.12, 0.16], 0, 0.6);
      mb.torus(sx * 0.86, 0.39, -2.18, 0.12, 0.035, 'z', cyan, 3.4, 0, 10, 4);
    }
    // headlights & tail
    mb.box(-0.66, 0.68, 2.13, 0.5, 0.09, 0.05, [0.9, 0.97, 1.0], 5.5, 0);
    mb.box(0.66, 0.68, 2.13, 0.5, 0.09, 0.05, [0.9, 0.97, 1.0], 5.5, 0);
    mb.box(-0.62, 0.72, -2.13, 0.52, 0.07, 0.05, red, 4.4, 0);
    mb.box(0.62, 0.72, -2.13, 0.52, 0.07, 0.05, red, 4.4, 0);
    mb.box(0, 0.74, -2.14, 0.5, 0.035, 0.04, [1, 0.5, 0.3], 3.0, 0);
    // roof beacon / antenna
    mb.cylinder([0, 1.3, -0.9], [0, 1.6, -1.0], 0.02, 0.012, [0.14, 0.15, 0.2], 0, 0.7, 5, false);
    mb.sphere(0, 1.62, -1.0, 0.04, 0.04, 0.04, c, 3.5, 0, 5, 3);
  } else if (type === 1) {
    // hauler van / bus
    mb.box(0, 1.35, -0.35, 2.3, 2.3, 4.6, c, 0.02, 0.75);
    mb.box(0, 1.15, 2.05, 2.2, 1.65, 1.0, cHi, 0, 0.8, -0.06, 0, 0);
    mb.box(0, 1.62, 2.58, 2.0, 0.62, 0.06, glass, 0.2, 0.95, -0.16, 0, 0);
    mb.box(0, 2.56, -0.2, 2.15, 0.16, 5.5, dark, 0, 0.55);
    mb.box(0, 0.35, -0.1, 2.34, 0.3, 5.2, dark, 0, 0.4);
    mb.box(0, 0.2, -0.1, 1.7, 0.05, 4.8, cyan, 2.4, 0);
    for (const sx of [-1, 1]) {
      mb.box(sx * 1.165, 1.35, -0.35, 0.03, 0.16, 4.3, col, 1.9, 0.2);
      mb.box(sx * 1.165, 2.25, -0.35, 0.03, 0.08, 4.3, warm, 2.2, 0);
      mb.box(sx * 1.02, 0.42, -2.3, 0.34, 0.28, 0.18, [0.1, 0.12, 0.16], 0, 0.6);
      mb.torus(sx * 1.02, 0.42, -2.44, 0.13, 0.04, 'z', red, 3.2, 0, 10, 4);
    }
    mb.box(-0.7, 0.9, 2.58, 0.5, 0.16, 0.05, [0.9, 0.97, 1.0], 5.2, 0);
    mb.box(0.7, 0.9, 2.58, 0.5, 0.16, 0.05, [0.9, 0.97, 1.0], 5.2, 0);
    mb.box(0, 1.9, -2.67, 0.6, 0.36, 0.05, cHi, 2.0, 0.3);
    mb.box(0, 0.92, -2.67, 2.0, 0.1, 0.05, red, 4.0, 0);
    mb.box(0, 2.68, 0.8, 0.9, 0.22, 2.2, [1.0, 0.75, 0.25], 2.8, 0);
  } else {
    // cyber cab
    mb.box(0, 0.66, 0, 1.9, 0.58, 3.7, c, 0.02, 0.82);
    mb.box(0, 1.16, -0.15, 1.72, 0.62, 2.2, glass, 0.16, 0.95);
    mb.sphere(0, 1.56, -0.2, 0.86, 0.36, 1.22, cHi, 0, 0.85, 10, 5);
    mb.box(0, 1.9, -0.2, 0.85, 0.2, 0.7, [1.0, 0.82, 0.22], 2.8, 0.2);
    mb.box(0, 0.3, 0, 1.94, 0.18, 3.3, dark, 0, 0.4);
    mb.box(0, 0.2, 0, 1.5, 0.05, 3.5, [1.0, 0.82, 0.22], 2.5, 0);
    for (const sx of [-1, 1]) {
      mb.box(sx * 0.96, 0.58, 0, 0.03, 0.09, 3.0, [1.0, 0.8, 0.22], 2.3, 0.2);
      mb.box(sx * 0.9, 0.42, -1.8, 0.3, 0.25, 0.16, [0.1, 0.12, 0.16], 0, 0.6);
      mb.torus(sx * 0.9, 0.42, -1.94, 0.12, 0.035, 'z', cyan, 3.2, 0, 10, 4);
    }
    mb.box(-0.6, 1.02, 1.84, 0.42, 0.15, 0.05, [0.9, 0.97, 1.0], 5.2, 0);
    mb.box(0.6, 1.02, 1.84, 0.42, 0.15, 0.05, [0.9, 0.97, 1.0], 5.2, 0);
    mb.box(0, 1.04, 1.86, 0.62, 0.04, 0.03, [1.0, 0.85, 0.3], 3.4, 0);
    mb.box(-0.58, 0.78, -1.86, 0.45, 0.12, 0.05, red, 4.2, 0);
    mb.box(0.58, 0.78, -1.86, 0.45, 0.12, 0.05, red, 4.2, 0);
  }
  return mb.build(gl);
}
function buildObstacles(gl) {
  OBSTACLE_MESHES.length = 0;
  // 0: hazard barricade
  {
    const mb = new MeshBuilder();
    const orange = [1.0, 0.42, 0.06], yellow = [1.0, 0.8, 0.15], dark = [0.03, 0.032, 0.045], steel = [0.1, 0.11, 0.14];
    for (const sx of [-1, 1]) {
      mb.box(sx * 1.05, 0.55, 0, 0.16, 1.1, 0.5, steel, 0, 0.6, 0, 0, sx * 0.16);
      mb.box(sx * 1.05, 0.05, 0, 0.42, 0.1, 0.8, dark, 0, 0.3);
      mb.sphere(sx * 1.05, 1.24, 0, 0.11, 0.11, 0.11, orange, 4.2, 0, 6, 4);
    }
    mb.box(0, 0.95, 0, 2.5, 0.34, 0.14, orange, 1.5, 0.3);
    for (let k = -3; k <= 3; k++) mb.box(k * 0.36, 0.95, -0.085, 0.2, 0.34, 0.03, k % 2 ? dark : yellow, k % 2 ? 0 : 2.6, 0, 0, 0, 0.35);
    mb.box(0, 0.55, 0, 2.35, 0.16, 0.1, dark, 0, 0.4);
    mb.box(0, 0.95, 0.09, 2.5, 0.1, 0.03, yellow, 2.8, 0);
    mb.box(0, 1.62, 0, 0.8, 0.56, 0.08, yellow, 1.8, 0.2);
    mb.box(0, 1.62, -0.06, 0.52, 0.32, 0.04, dark, 0, 0.2);
    mb.box(0, 1.66, -0.09, 0.14, 0.26, 0.03, yellow, 3.2, 0);
    mb.box(0, 1.44, -0.09, 0.14, 0.08, 0.03, yellow, 3.2, 0);
    OBSTACLE_MESHES.push(mb.build(gl));
  }
  // 1: energy barrier pylons + beam
  {
    const mb = new MeshBuilder();
    const cyan = [0.12, 0.82, 1.0], red = [1.0, 0.12, 0.2], steel = [0.085, 0.09, 0.12], dark = [0.025, 0.028, 0.04];
    for (const sx of [-1, 1]) {
      mb.box(sx * 1.15, 0.9, 0, 0.36, 1.8, 0.42, steel, 0, 0.7, 0, 0, 0);
      mb.box(sx * 1.15, 0.1, 0, 0.6, 0.2, 0.7, dark, 0, 0.3);
      mb.box(sx * 1.15, 1.0, -0.22, 0.16, 1.3, 0.05, cyan, 3.2, 0);
      mb.sphere(sx * 1.15, 1.9, 0, 0.15, 0.2, 0.15, red, 4.4, 0, 7, 5);
      mb.torus(sx * 1.15, 1.9, 0, 0.24, 0.04, 'z', red, 3.6, 0, 14, 4);
    }
    mb.box(0, 1.2, 0, 2.3, 0.10, 0.10, cyan, 4.2, 0);
    mb.box(0, 0.85, 0, 2.3, 0.06, 0.08, red, 3.6, 0);
    mb.box(0, 1.5, 0, 2.3, 0.08, 0.08, red, 3.6, 0);
    mb.box(0, 2.0, 0, 0.7, 0.45, 0.08, [1.0, 0.75, 0.1], 2.0, 0.2);
    mb.box(0, 2.0, -0.06, 0.4, 0.24, 0.04, dark, 0, 0.2);
    mb.box(0, 2.05, -0.09, 0.12, 0.22, 0.03, [1.0, 0.8, 0.2], 3.4, 0);
    mb.box(0, 1.82, -0.09, 0.12, 0.07, 0.03, [1.0, 0.8, 0.2], 3.4, 0);
    OBSTACLE_MESHES.push(mb.build(gl));
  }
}
const _trRoot = m4.create();
function drawTrafficCar(carDef, mesh, p, fx, time) {
  const z = carDef.curZ, lat = carDef.lat;
  const yOff = 0.16 + 0.03 * Math.sin(time * 3.0 + carDef.def.id);
  roadBasis(z, lat, yOff, Math.sin(time * 1.7 + carDef.def.id) * 0.012, _trRoot);
  drawMesh(p, mesh, _trRoot, _WHITE3, fx.emisBoost ?? 1.0);
}
function drawObstacle(o, p, fx, time) {
  roadBasis(o.z, o.lat, 0, 0, _trRoot);
  drawMesh(p, OBSTACLE_MESHES[o.type], _trRoot, _WHITE3, fx.emisBoost ?? 1.0);
}
const _pkRoot = m4.create(), _pkL = m4.create(), _pkOut = m4.create();
function drawPickup(pk, p, fx, time) {
  const y = roadY(pk.z, pk.lat) + 1.15 + Math.sin(time * 3.0 + pk.phase) * 0.18;
  const mesh = WORLD.pickupMeshes[pk.type] || WORLD.pickupMeshes.nitro;
  const nodeClaimed = !!(G.player && G.player.pickedNodes && pk.nodeId != null && G.player.pickedNodes.has(pk.nodeId));
  m4.translation(_pkRoot, centerX(pk.z) - pk.lat, y, pk.z);
  m4.rotY(_pkL, time * 2.4 + pk.phase); m4.mul(_pkRoot, _pkRoot, _pkL);
  m4.rotX(_pkL, 0.3); m4.mul(_pkRoot, _pkRoot, _pkL);
  if (pk.type === 'weapon') { m4.rotZ(_pkL, 0.46); m4.mul(_pkRoot, _pkRoot, _pkL); }
  const s0 = 1.55 + 0.08 * Math.sin(time * 5.0 + pk.phase);
  const s = s0 * (nodeClaimed ? 0.78 : 1);
  m4.scale(_pkL, s, s, s); m4.mul(_pkRoot, _pkRoot, _pkL);
  const tint = nodeClaimed ? _PICK_DIM : _WHITE3;
  const emis = (fx.emisBoost ?? 1.0) * 1.15 * (nodeClaimed ? 0.35 : 1);
  drawMesh(p, mesh, _pkRoot, tint, emis);
}

function initEntityAssets(gl) {
  for (let t = 0; t < 3; t++) {
    TRAFFIC_MESHES[t] = [];
    for (let c = 0; c < TRAFFIC_COLORS.length; c++) TRAFFIC_MESHES[t].push(buildTrafficMesh(gl, t, TRAFFIC_COLORS[c]));
  }
  buildObstacles(gl);
  initScarves(gl, 20);
}

