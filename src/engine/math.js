// ==================== math.js ====================
// ============================================================================
// math.js — math, matrices, deterministic RNG and colour helpers
// ============================================================================
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const invLerp = (a, b, v) => clamp01((v - a) / (b - a));
const smooth01 = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const smoothstep = smooth01;
const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));
const sign = v => (v < 0 ? -1 : 1);
const randRange = (rng, a, b) => a + (b - a) * rng();
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];
const easeOutCubic = t => 1 - Math.pow(1 - clamp01(t), 3);
const easeOutQuint = t => 1 - Math.pow(1 - clamp01(t), 5);
const easeInQuad = t => clamp01(t) * clamp01(t);

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function hash2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7 + 74.7) * 43758.5453123; return s - Math.floor(s); }

// ---------------------------------------------------------------------------
// Colours: hex -> linear-ish float rgb arrays; helpers accept multipliers.
// ---------------------------------------------------------------------------
function hex(h) {
  const n = parseInt(h.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function mulc(c, k) { return [c[0] * k, c[1] * k, c[2] * k]; }
function mixc(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function addc(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function cssc(c, a = 1) {
  return `rgba(${Math.round(clamp(c[0], 0, 1) * 255)},${Math.round(clamp(c[1], 0, 1) * 255)},${Math.round(clamp(c[2], 0, 1) * 255)},${a})`;
}

// ---------------------------------------------------------------------------
// Mat4 (column-major Float32Array)
// ---------------------------------------------------------------------------
const m4 = {
  create() { const o = new Float32Array(16); o[0] = o[5] = o[10] = o[15] = 1; return o; },
  identity(o) {
    o[0] = 1; o[1] = 0; o[2] = 0; o[3] = 0; o[4] = 0; o[5] = 1; o[6] = 0; o[7] = 0;
    o[8] = 0; o[9] = 0; o[10] = 1; o[11] = 0; o[12] = 0; o[13] = 0; o[14] = 0; o[15] = 1;
    return o;
  },
  // o = a * b (safe when o aliases a or b)
  mul(o, a, b) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    const b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3];
    o[0] = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
    o[1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
    o[2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
    o[3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
    const c0 = b[4], c1 = b[5], c2 = b[6], c3 = b[7];
    o[4] = a00 * c0 + a10 * c1 + a20 * c2 + a30 * c3;
    o[5] = a01 * c0 + a11 * c1 + a21 * c2 + a31 * c3;
    o[6] = a02 * c0 + a12 * c1 + a22 * c2 + a32 * c3;
    o[7] = a03 * c0 + a13 * c1 + a23 * c2 + a33 * c3;
    const d0 = b[8], d1 = b[9], d2 = b[10], d3 = b[11];
    o[8] = a00 * d0 + a10 * d1 + a20 * d2 + a30 * d3;
    o[9] = a01 * d0 + a11 * d1 + a21 * d2 + a31 * d3;
    o[10] = a02 * d0 + a12 * d1 + a22 * d2 + a32 * d3;
    o[11] = a03 * d0 + a13 * d1 + a23 * d2 + a33 * d3;
    const e0 = b[12], e1 = b[13], e2 = b[14], e3 = b[15];
    o[12] = a00 * e0 + a10 * e1 + a20 * e2 + a30 * e3;
    o[13] = a01 * e0 + a11 * e1 + a21 * e2 + a31 * e3;
    o[14] = a02 * e0 + a12 * e1 + a22 * e2 + a32 * e3;
    o[15] = a03 * e0 + a13 * e1 + a23 * e2 + a33 * e3;
    return o;
  },
  basis(o, rx, ry, rz, ux, uy, uz, fx, fy, fz, px, py, pz) {
    o[0] = rx; o[1] = ry; o[2] = rz; o[3] = 0;
    o[4] = ux; o[5] = uy; o[6] = uz; o[7] = 0;
    o[8] = fx; o[9] = fy; o[10] = fz; o[11] = 0;
    o[12] = px; o[13] = py; o[14] = pz; o[15] = 1;
    return o;
  },
  perspective(o, fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    o[0] = f / aspect; o[1] = 0; o[2] = 0; o[3] = 0;
    o[4] = 0; o[5] = f; o[6] = 0; o[7] = 0;
    o[8] = 0; o[9] = 0; o[10] = (far + near) * nf; o[11] = -1;
    o[12] = 0; o[13] = 0; o[14] = 2 * far * near * nf; o[15] = 0;
    return o;
  },
  lookAt(o, ex, ey, ez, cx, cy, cz, ux, uy, uz) {
    let fx = cx - ex, fy = cy - ey, fz = cz - ez;
    let l = 1 / Math.hypot(fx, fy, fz); fx *= l; fy *= l; fz *= l;
    // s = normalize(cross(f, up))
    let sx = fy * uz - fz * uy, sy = fz * ux - fx * uz, sz = fx * uy - fy * ux;
    l = 1 / Math.hypot(sx, sy, sz); sx *= l; sy *= l; sz *= l;
    // u = cross(s, f)
    const px = sy * fz - sz * fy, py = sz * fx - sx * fz, pz = sx * fy - sy * fx;
    o[0] = sx; o[1] = px; o[2] = -fx; o[3] = 0;
    o[4] = sy; o[5] = py; o[6] = -fy; o[7] = 0;
    o[8] = sz; o[9] = pz; o[10] = -fz; o[11] = 0;
    o[12] = -(sx * ex + sy * ey + sz * ez);
    o[13] = -(px * ex + py * ey + pz * ez);
    o[14] = fx * ex + fy * ey + fz * ez;
    o[15] = 1;
    return o;
  },
  translation(o, x, y, z) {
    m4.identity(o); o[12] = x; o[13] = y; o[14] = z; return o;
  },
  rotX(o, a) {
    const c = Math.cos(a), s = Math.sin(a);
    m4.identity(o); o[5] = c; o[6] = s; o[9] = -s; o[10] = c; return o;
  },
  rotY(o, a) {
    const c = Math.cos(a), s = Math.sin(a);
    m4.identity(o); o[0] = c; o[2] = -s; o[8] = s; o[10] = c; return o;
  },
  rotZ(o, a) {
    const c = Math.cos(a), s = Math.sin(a);
    m4.identity(o); o[0] = c; o[1] = s; o[4] = -s; o[5] = c; return o;
  },
  scale(o, x, y, z) {
    m4.identity(o); o[0] = x; o[5] = y; o[10] = z; return o;
  },
};

// Transform a world point by a matrix, returning [x,y,z,w]
function xform4(m, x, y, z, out) {
  out[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  out[3] = m[3] * x + m[7] * y + m[11] * z + m[15];
  return out;
}

// Project a world point to CSS pixel coordinates. Returns {x,y,visible,scale}.
const _proj = [0, 0, 0, 0];
function projectToScreen(vp, x, y, z, w, h) {
  xform4(vp, x, y, z, _proj);
  const cw = _proj[3];
  const visible = cw > 0.05;
  const iw = visible ? 1 / cw : 0;
  return {
    x: (_proj[0] * iw * 0.5 + 0.5) * w,
    y: (0.5 - _proj[1] * iw * 0.5) * h,
    depth: cw,
    visible,
  };
}

// Deterministic 2D value noise for JS-side procedural bits
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

// Format helpers for UI
function fmtTime(sec, decimals = 2) {
  if (!isFinite(sec)) sec = 0;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  const ss = s.toFixed(decimals);
  return `${String(m).padStart(2, '0')}:${s < 10 ? '0' : ''}${ss}`;
}
function fmtNum(n) { return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
// Arcade speedometer conversion: world m/s -> dramatic km/h display
const SPEED_DISPLAY = 1.95;
const speedToKmh = s => Math.round(s * 3.6 * SPEED_DISPLAY);


