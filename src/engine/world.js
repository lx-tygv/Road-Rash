// ==================== world.js ====================
// ============================================================================
// world.js — track geometry maths, district definitions, sign atlas and the
// procedural Chinese cyberpunk city (buildings, signs, billboards, tunnel,
// maglev, finish gate, holograms).
// Coordinate convention: +z is racing direction. `lat` is SCREEN-RIGHT
// lateral offset in metres and maps to world x = centerX(z) - lat.
// ============================================================================
let TRACK_LEN = 6320;
let FINISH_Z = 6320;
let START_Z = 18;
const CHUNK_LEN = 80;
const CHUNK_MIN = -80;
let CHUNK_COUNT = 83; // covers -80 .. 6560
let ROAD_HALF = 8.4;
let DRIVE_LIMIT = 7.3;
let LANE_X = [-5.4, -1.8, 1.8, 5.4];
const WHEEL_BASE = 1.78;
const WHEEL_RADIUS = 0.43;

const NEON_DISTRICTS = [
  {
    key: 'bazaar', name: '霓虹街市', en: 'NEON BAZAAR', start: 0, end: 1280, index: '01',
    tagline: '灯红酒绿 · 刀光剑影', brief: '赤龙会的地盘，每块招牌背后都藏着刀。先学会在人群里活下来。',
    a: [0.10, 0.85, 1.00], b: [1.00, 0.12, 0.52], fog: [0.085, 0.028, 0.135],
    hexA: '#24f0ff', hexB: '#ff2d95', accent: [1.0, 0.18, 0.55],
  },
  {
    key: 'skyway', name: '磁浮高架', en: 'MAGLEV SKYWAY', start: 1280, end: 2680, index: '02',
    tagline: '云端之上 · 没有规矩', brief: '离地十五米，护栏只有半人高。磁浮列车掠过时，连风都在替你加速。',
    a: [0.10, 0.56, 1.00], b: [0.62, 0.26, 1.00], fog: [0.050, 0.032, 0.140],
    hexA: '#3fa9ff', hexB: '#9d5cff', accent: [0.45, 0.40, 1.0],
  },
  {
    key: 'axis', name: '全息中轴', en: 'HOLO AXIS', start: 2680, end: 4080, index: '03',
    tagline: '霓虹之神 · 正在俯视', brief: '百层巨塔夹道，全息巨龙从头顶游过。精英杀手在这里等你。',
    a: [1.00, 0.14, 0.62], b: [0.10, 0.82, 1.00], fog: [0.090, 0.025, 0.140],
    hexA: '#ff4aa8', hexB: '#24f0ff', accent: [1.0, 0.2, 0.65],
  },
  {
    key: 'tunnel', name: '龙脊隧道', en: 'DRAGON SPINE', start: 4080, end: 5080, index: '04',
    tagline: '隧道尽头 · 只有火光', brief: '没有天空，没有退路。拱顶的光环一排排砸过来，撑住就是赢。',
    a: [1.00, 0.34, 0.08], b: [1.00, 0.08, 0.14], fog: [0.105, 0.026, 0.040],
    hexA: '#ff8a2a', hexB: '#ff3344', accent: [1.0, 0.35, 0.1],
  },
  {
    key: 'finale', name: '赤龙终局', en: 'CRIMSON FINALE', start: 5080, end: 6320, index: '05',
    tagline: '把名字 · 刻进夜之城', brief: '赤龙太子在终点前等你。冲过赤龙门，整座城都会记住你的尾灯。',
    a: [1.00, 0.62, 0.12], b: [1.00, 0.08, 0.16], fog: [0.110, 0.028, 0.060],
    hexA: '#ffc23d', hexB: '#ff2a3c', accent: [1.0, 0.55, 0.12],
  },
];
let DISTRICTS = NEON_DISTRICTS;

function districtAt(z) {
  for (let i = 0; i < DISTRICTS.length; i++) if (z < DISTRICTS[i].end) return i;
  return DISTRICTS.length - 1;
}
function _mixArr3(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function districtBlend(z, field) {
  const di = districtAt(z);
  const d = DISTRICTS[di];
  let col = d[field].slice();
  const edge = 130;
  if (di > 0 && z < d.start + edge) {
    const t = 0.5 + 0.5 * ((z - d.start) / edge);
    col = _mixArr3(DISTRICTS[di - 1][field], d[field], t);
  } else if (di < DISTRICTS.length - 1 && z > d.end - edge) {
    const t = 0.5 * ((z - (d.end - edge)) / edge);
    col = _mixArr3(d[field], DISTRICTS[di + 1][field], t);
  }
  return col;
}

// ---------------------------------------------------------------------------
// Environment FX profile helpers (pure reads; no GL, no per-frame allocation).
// Maps declare a top-level fxProfile; render reads WORLD.fxProfile, while
// world building scales landmark emissive/rhythm/LOD budgets from it.
// ---------------------------------------------------------------------------
const ENV_DEFAULT_FX_PROFILE = {
  shape: 'sharp',
  phases: { a: 0.08, i: 0.24, overshoot: 1.08 },
  pulseHz: 0.35,
  sky: { doublePulseMs: 55, afterglow: 0.30, flashGain: 0.8, starGain: 0.9, cloudGain: 0.9, moonGain: 1.0 },
  weather: { rainGain: 1.0, streakGain: 1.0, fogGain: 1.0 },
  road: { wetGain: 0.35, reflectGain: 0.24, ringGain: 0.35, fastRing: 0 },
  signs: { flickerDepth: 0.14, glitchRate: 0.012 },
  boards: { glitchGain: 1.0, holoGain: 1.0, warningGain: 1.0, ringGain: 1.0 },
  holo: { fresnelGain: 0.74, scanGain: 0.42, glitchRate: 0.015, pulseGain: 1.0 },
  city: { windowGain: 0.95, shopGain: 0.62, neonGain: 1.0, fastScale: 0.55 },
  landmarks: { glowBudget: 1.0, pulseHz: 0.4, fastLod: 0.55 },
  tierBudget: { ultra: 1.0, high: 0.85, fast: 0.55 },
};

function envFxProfile() {
  const m = (typeof currentMap === 'function') ? currentMap() : null;
  return (m && m.fxProfile && typeof m.fxProfile === 'object') ? m.fxProfile : ENV_DEFAULT_FX_PROFILE;
}

function envFxTierId() {
  if (typeof getQualityId === 'function') {
    const id = getQualityId();
    if (id === 'ultra' || id === 'high' || id === 'fast') return id;
  }
  if (typeof getQualityPreset === 'function') {
    const qp = getQualityPreset();
    if (qp && Number.isFinite(qp.fxTier)) return qp.fxTier >= 2 ? 'ultra' : qp.fxTier >= 1 ? 'high' : 'fast';
    if (qp && (qp.id === 'ultra' || qp.id === 'high' || qp.id === 'fast')) return qp.id;
  }
  return 'high';
}

function envGlowScale(profile) {
  const p = profile || envFxProfile();
  const lm = p.landmarks || {};
  const tiers = p.tierBudget || {};
  const budget = Number.isFinite(lm.glowBudget) ? lm.glowBudget : 1.0;
  const tierId = envFxTierId();
  const tierK = Number.isFinite(tiers[tierId]) ? tiers[tierId] : 1.0;
  return clamp(budget * tierK, 0.2, 1.5);
}

function envDetailGlowScale(profile) {
  const p = profile || envFxProfile();
  const base = envGlowScale(p);
  if (envFxTierId() !== 'fast') return base;
  const lod = envFastLod(p);
  return base * (0.6 + 0.4 * lod);
}

function envFastLod(profile) {
  const p = profile || envFxProfile();
  const lm = p.landmarks || {};
  return Number.isFinite(lm.fastLod) ? clamp(lm.fastLod, 0.2, 1.0) : 0.55;
}

function envPulseHz(profile) {
  const p = profile || envFxProfile();
  const lm = p.landmarks || {};
  return Number.isFinite(lm.pulseHz) ? lm.pulseHz : 0.4;
}

function envPulseRhythm(z, profile) {
  const p = profile || envFxProfile();
  const hz = envPulseHz(p);
  return 0.88 + 0.12 * Math.sin(z * hz * 0.12 + 0.7);
}

// ---------------------------------------------------------------------------
// Track centre-line and elevation
// ---------------------------------------------------------------------------
function _neonCenterX(z) {
  return 34 * Math.sin(z * 0.0040) + 14 * Math.sin(z * 0.0102 + 1.7) + 5.5 * Math.sin(z * 0.0205 + 0.3);
}
function _neonCenterXd(z) {
  return 34 * 0.0040 * Math.cos(z * 0.0040) + 14 * 0.0102 * Math.cos(z * 0.0102 + 1.7) + 5.5 * 0.0205 * Math.cos(z * 0.0205 + 0.3);
}
function _neonCenterXdd(z) {
  return -34 * 0.0040 * 0.0040 * Math.sin(z * 0.0040) - 14 * 0.0102 * 0.0102 * Math.sin(z * 0.0102 + 1.7) - 5.5 * 0.0205 * 0.0205 * Math.sin(z * 0.0205 + 0.3);
}
function _geo() { return currentMap().geometry || null; }
function centerX(z) {
  const g = _geo();
  return g && g.centerX ? g.centerX(z) : _neonCenterX(z);
}
function centerXd(z) {
  const g = _geo();
  if (!g) return _neonCenterXd(z);
  if (g.centerXd) return g.centerXd(z);
  if (g.centerX) return (g.centerX(z + 0.5) - g.centerX(z - 0.5));
  return _neonCenterXd(z);
}
function centerXdd(z) {
  const g = _geo();
  if (!g) return _neonCenterXdd(z);
  if (g.centerXdd) return g.centerXdd(z);
  if (g.centerX) return (g.centerX(z + 1) - 2 * g.centerX(z) + g.centerX(z - 1));
  return _neonCenterXdd(z);
}
function _neonElevRaw(z) {
  const up = smooth01(1190, 1450, z);
  const down = smooth01(2580, 2860, z);
  const down2 = smooth01(3900, 4180, z);
  return 15.5 * up * (1 - down) + 7.5 * down * (1 - down2);
}
function _baseElevRaw(z) {
  const g = _geo();
  return g && g.elev ? g.elev(z) : _neonElevRaw(z);
}
function baseElev(z) { return _baseElevRaw(z); }
function baseElevD(z) {
  const g = _geo();
  if (g && g.elevD) return g.elevD(z);
  return (_baseElevRaw(z + 0.6) - _baseElevRaw(z - 0.6)) / 1.2;
}
function bankSlope(z) {
  const g = _geo();
  if (g && g.bank) return g.bank(z);
  const maxBank = g && g.bankMax != null ? g.bankMax : 0.082;
  return clamp(-centerXdd(z) * 19, -maxBank, maxBank);
}
function bankSlopeD(z) { return (bankSlope(z + 1) - bankSlope(z - 1)) * 0.5; }
function roadY(z, lat = 0) { return baseElev(z) + lat * bankSlope(z); }
function surfX(z, lat = 0) { return centerX(z) - lat; }
// World position of a road point
function roadPos(z, lat, out) {
  out = out || [0, 0, 0];
  out[0] = centerX(z) - lat; out[1] = roadY(z, lat); out[2] = z; return out;
}
function _neonTunnel(z) {
  return smooth01(4020, 4200, z) * (1 - smooth01(4980, 5160, z));
}
function tunnelFactor(z) {
  const g = _geo();
  if (g && g.tunnel !== undefined) return typeof g.tunnel === 'function' ? g.tunnel(z) : g.tunnel;
  return _neonTunnel(z);
}
function zoneKind(z) { // which structural style to use
  const d = DISTRICTS[districtAt(z)];
  if (d.kind) return d.kind;
  if (currentMap().id === 'neon' && z >= 4090 && z <= 5070) return 'tunnel';
  return d.key || 'bazaar';
}
// Half-width of lateral space for the camera / barriers etc.
function roadHalfAt(z) { return ROAD_HALF; }

// Yaw of the road's forward direction (rotation around Y for boxes aligned to road)
function roadYaw(z) { return Math.atan(centerXd(z)); }

// Build an orthonormal road-aligned basis [R, U, F] + position.
// R points SCREEN-RIGHT (bike local +x), U up, F forward. Roll (lean) rotates around F.
const _BF = [0, 0, 0], _BR = [0, 0, 0], _BU = [0, 0, 0];
function roadBasis(z, lat, yOff, lean, out) {
  const dx = centerXd(z);
  const dy = baseElevD(z) + lat * bankSlopeD(z);
  let fx = dx, fy = dy, fz = 1;
  let l = 1 / Math.hypot(fx, fy, fz); fx *= l; fy *= l; fz *= l;
  // R = normalize(cross(F, up)) with up=(0,1,0): (-fz, 0, fx)
  let rx = -fz, ry = 0, rz = fx;
  l = 1 / Math.hypot(rx, rz); rx *= l; rz *= l;
  // U = cross(R, F)
  const ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
  const px = centerX(z) - lat, py = roadY(z, lat) + yOff, pz = z;
  const cl = Math.cos(lean || 0), sl = Math.sin(lean || 0);
  // Roll around forward axis F: R' = R*cl + U*sl? lean>0 should tilt top towards screen right (+R).
  // Tilt top (+U) toward +R means U' = U*cl - R*sl and R' = R*cl + U*sl.
  const r2x = rx * cl + ux * sl, r2y = ry * cl + uy * sl, r2z = rz * cl + uz * sl;
  const u2x = ux * cl - rx * sl, u2y = uy * cl - ry * sl, u2z = uz * cl - rz * sl;
  m4.basis(out, r2x, r2y, r2z, u2x, u2y, u2z, fx, fy, fz, px, py, pz);
  return out;
}
// Basis without lean for decals/glows aligned to road plane
function roadFlatBasis(z, lat, yOff, out) {
  const dx = centerXd(z), dy = baseElevD(z) + lat * bankSlopeD(z);
  let fx = dx, fy = dy, fz = 1; const l = 1 / Math.hypot(fx, fy, fz); fx *= l; fy *= l; fz *= l;
  let rx = -fz, rz = fx; const rl = 1 / Math.hypot(rx, rz); rx *= rl; rz *= rl;
  const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
  return m4.basis(out, rx, 0, rz, ux, uy, uz, fx, fy, fz, centerX(z) - lat, roadY(z, lat) + yOff, z);
}

// ---------------------------------------------------------------------------
// Sign texture atlas (canvas -> texture). 2048x2048:
//   left half  : 4x4 vertical tiles of 256x512 (16 designs)
//   right half : 2x4 horizontal tiles of 512x256 (8 designs)
// ---------------------------------------------------------------------------
const NEON_SIGN_V = [
  { text: '不夜城', c1: '#ff2d95', c2: '#24f0ff', sub: 'NEON CITY' },
  { text: '义体诊所', c1: '#2dffb0', c2: '#2aa8ff', sub: 'CYBER CLINIC 24H', icon: 'cross' },
  { text: '拉面', c1: '#ffd23f', c2: '#ff6a1a', sub: '深夜食堂', icon: 'bowl' },
  { text: '神经网吧', c1: '#a66bff', c2: '#25e6ff', sub: 'NEURO NET CAFE' },
  { text: '黑市', c1: '#ff3347', c2: '#ffd7d7', sub: 'BLACK MARKET' },
  { text: '霓虹旅馆', c1: '#ff3fa4', c2: '#ff9d3f', sub: 'HOTEL' },
  { text: '酒', c1: '#ffcc33', c2: '#ff5a1f', sub: 'BAR · 24H', single: true },
  { text: '赌', c1: '#ff2a3c', c2: '#22e8ff', sub: 'LUCKY 8', single: true },
  { text: '夜巡', c1: '#28f0ff', c2: '#3867ff', sub: 'NIGHT PATROL' },
  { text: '天火', c1: '#ff9a2e', c2: '#ff2a2a', sub: 'SKYFIRE' },
  { text: '鬼火', c1: '#5cff9a', c2: '#ffe32e', sub: 'GHOST RIDER' },
  { text: '极道', c1: '#c06bff', c2: '#ff3a5e', sub: 'EXTREME WAY' },
  { text: '龍', c1: '#ffcf4a', c2: '#ff3048', sub: 'CRIMSON DRAGON', single: true, emblem: 'dragon' },
  { text: '梦', c1: '#ff5bb0', c2: '#3de6ff', sub: 'DREAM CO.' , single: true },
  { text: '药', c1: '#3ef2d0', c2: '#4a9bff', sub: 'PHARMA', single: true },
  { text: '网', c1: '#b06bff', c2: '#ff4ab0', sub: 'LINK-9', single: true },
];
const NEON_SIGN_H = [
  { text: '赤龙会', c1: '#ffc23d', c2: '#ff3048', sub: 'CRIMSON DRAGON SYNDICATE', emblem: 'dragon' },
  { text: '鬼火摩托', c1: '#59ff9e', c2: '#ff48a8', sub: 'GHOSTFIRE MOTORS' },
  { text: '悬赏通缉', c1: '#ffe03a', c2: '#ff2f2f', sub: 'WANTED · DEAD OR ALIVE', wanted: true },
  { text: '未来药业', c1: '#33f0ff', c2: '#4b7dff', sub: 'FUTURE PHARMA CORP.' },
  { text: '暴走', c1: '#ff3ea5', c2: '#ffe03a', sub: 'ROAD RASH · 2099', big: true },
  { text: '极道联盟', c1: '#fff0e8', c2: '#ff2b3d', sub: 'UNDERWORLD UNION' },
  { text: '夜之城', c1: '#ff4ab0', c2: '#2ce6ff', sub: 'NEO NIGHT CITY' },
  { text: '义体改造', c1: '#ff9a2e', c2: '#35e6ff', sub: 'CHROME & STEEL' },
];
let SIGN_V = NEON_SIGN_V;
let SIGN_H = NEON_SIGN_H;

// Pixel rects in the 2048x2048 atlas (top-left origin). Converted to GL UVs on upload.
const ATLAS_SIZE = 4096;
function signRect(tile, vertical) {
  if (vertical) {
    const col = tile % 4, row = Math.floor(tile / 4);
    return { px: col * 512, py: row * 1024, pw: 512, ph: 1024 };
  }
  const col = tile % 2, row = Math.floor(tile / 2);
  return { px: 2048 + col * 1024, py: row * 512, pw: 1024, ph: 512 };
}
// GL uv rect (with flipY upload): u0,v0 = bottom-left corner of tile
function signRectUV(tile, vertical) {
  const r = signRect(tile, vertical);
  const u0 = r.px / ATLAS_SIZE, u1 = (r.px + r.pw) / ATLAS_SIZE;
  const vTop = 1 - r.py / ATLAS_SIZE, vBot = 1 - (r.py + r.ph) / ATLAS_SIZE;
  return { u0, v0: vBot, u1, v1: vTop };
}

const _CN_FONT = '"Microsoft YaHei", "SimHei", "Noto Sans SC", "PingFang SC", sans-serif';
const _EN_FONT = '"Arial Black", "Impact", "Segoe UI", sans-serif';

function _cutRectPath(ctx, x, y, w, h, cut) {
  ctx.beginPath();
  ctx.moveTo(x + cut, y); ctx.lineTo(x + w - cut, y); ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h - cut); ctx.lineTo(x + w - cut, y + h); ctx.lineTo(x + cut, y + h);
  ctx.lineTo(x, y + h - cut); ctx.lineTo(x, y + cut); ctx.closePath();
}
function _drawEmblem(ctx, cx, cy, r, c1, c2, type) {
  ctx.save();
  if (type === 'dragon') {
    // coiled dragon: concentric broken arcs + horn-like helixes
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      ctx.strokeStyle = k % 2 ? c2 : c1; ctx.lineWidth = 5 - k * 0.8;
      ctx.shadowColor = k % 2 ? c2 : c1; ctx.shadowBlur = 14;
      ctx.beginPath();
      const rr = r * (1 - k * 0.24);
      for (let i = 0; i <= 40; i++) {
        const a = i / 40 * Math.PI * 1.55 + k * 1.3;
        const rad = rr * (1 - 0.35 * (i / 40));
        const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.fillStyle = c1; ctx.shadowColor = c1; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(cx + r * 0.15, cy - r * 0.1, 6, 0, TAU); ctx.fill();
  } else if (type === 'cross') {
    ctx.fillStyle = c1; ctx.shadowColor = c1; ctx.shadowBlur = 12;
    const t = r * 0.3;
    ctx.fillRect(cx - t / 2, cy - r, t, r * 2); ctx.fillRect(cx - r, cy - t / 2, r * 2, t);
  } else if (type === 'bowl') {
    ctx.strokeStyle = c1; ctx.lineWidth = 5; ctx.shadowColor = c1; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.85, 0.05 * Math.PI, 0.95 * Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - r, cy + 2); ctx.lineTo(cx + r, cy + 2); ctx.stroke();
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath(); ctx.moveTo(cx + k * r * 0.4, cy - 4);
      ctx.bezierCurveTo(cx + k * r * 0.4 + 12, cy - 20, cx + k * r * 0.4 - 12, cy - 32, cx + k * r * 0.4, cy - 48); ctx.stroke();
    }
  }
  ctx.restore();
}

function _drawSignTile(ctx, x, y, w, h, def, vertical) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  // deep panel background
  const bg = ctx.createLinearGradient(x, y, x + w, y + h);
  bg.addColorStop(0, 'rgba(5,4,16,0.94)'); bg.addColorStop(0.55, 'rgba(9,6,22,0.90)'); bg.addColorStop(1, 'rgba(3,2,10,0.95)');
  ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
  // decorative scanlines / circuitry
  ctx.globalAlpha = 0.12; ctx.strokeStyle = def.c2; ctx.lineWidth = 1;
  for (let yy = y + 8; yy < y + h; yy += 7) { ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); ctx.stroke(); }
  ctx.globalAlpha = 1;
  // corner diagonal accents
  ctx.fillStyle = def.c1; ctx.globalAlpha = 0.20;
  for (let k = 0; k < 3; k++) {
    ctx.beginPath();
    if (vertical) { ctx.moveTo(x + w - 36 - k * 9, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + 46 + k * 9); ctx.closePath(); }
    else { ctx.moveTo(x, y + 26 + k * 7); ctx.lineTo(x + 26 + k * 7, y); ctx.lineTo(x + 60 + k * 8, y); ctx.lineTo(x, y + 60 + k * 8); ctx.closePath(); }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // frame
  const m = vertical ? 12 : 10, cut = vertical ? 22 : 20;
  _cutRectPath(ctx, x + m, y + m, w - m * 2, h - m * 2, cut);
  ctx.fillStyle = 'rgba(2,1,8,0.55)'; ctx.fill();
  const fg = ctx.createLinearGradient(x, y, x + w, y + h);
  fg.addColorStop(0, def.c1); fg.addColorStop(1, def.c2);
  ctx.strokeStyle = fg; ctx.lineWidth = vertical ? 5 : 5;
  ctx.shadowColor = def.c1; ctx.shadowBlur = 18; ctx.stroke();
  ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5;
  _cutRectPath(ctx, x + m + 8, y + m + 8, w - m * 2 - 16, h - m * 2 - 16, cut - 5); ctx.stroke();
  // tiny markings
  ctx.font = `700 ${vertical ? 11 : 12}px ${_EN_FONT}`; ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText('NC-2099 // ' + String(Math.floor(hash2(x, y) * 899) + 100), x + 26, y + 22);
  ctx.textAlign = 'right'; ctx.fillText(vertical ? '▲' : '◆◆◆', x + w - 24, y + 22);

  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.22, def.c1); grad.addColorStop(0.72, def.c2); grad.addColorStop(1, '#ffffff');

  if (vertical) {
    const chars = [...def.text];
    const n = chars.length;
    const top = y + (def.emblem ? 100 : 74);
    const bottom = y + h - (def.sub ? 92 : 48);
    const area = bottom - top;
    const size = Math.min(w * 0.60, area / n * 0.88, n === 1 ? 168 : n === 2 ? 132 : 106);
    const step = area / n;
    // emblem icon at top for special tiles
    if (def.emblem) _drawEmblem(ctx, x + w / 2, y + 82, 38, def.c1, def.c2, def.emblem);
    else if (def.icon) _drawEmblem(ctx, x + w / 2, y + 72, 30, def.c1, def.c2, def.icon);
    for (let i = 0; i < n; i++) {
      const cx = x + w / 2, cy = top + step * (i + 0.5) + (def.emblem || def.icon ? 0 : 0);
      const ch = chars[i];
      ctx.font = `900 ${size}px ${_CN_FONT}`;
      // glow passes
      ctx.shadowColor = def.c1; ctx.shadowBlur = 36; ctx.fillStyle = def.c1;
      ctx.fillText(ch, cx, cy + 4); ctx.fillText(ch, cx, cy + 4);
      ctx.shadowColor = def.c2; ctx.shadowBlur = 22; ctx.fillStyle = def.c2; ctx.fillText(ch, cx, cy + 4);
      ctx.shadowBlur = 0; ctx.fillStyle = grad; ctx.fillText(ch, cx, cy + 4);
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.72)'; ctx.strokeText(ch, cx, cy + 4);
    }
    if (def.sub) {
      ctx.font = `800 17px ${_EN_FONT}`; ctx.fillStyle = def.c2; ctx.shadowColor = def.c2; ctx.shadowBlur = 10;
      ctx.fillText(def.sub, x + w / 2, y + h - 52);
      ctx.shadowBlur = 0; ctx.fillRect(x + 46, y + h - 34, w - 92, 2);
      ctx.fillStyle = ctx.createLinearGradient(x + 40, 0, x + w - 40, 0);
      const bl = ctx.createLinearGradient(x + 40, 0, x + w - 40, 0); bl.addColorStop(0, def.c1); bl.addColorStop(1, def.c2);
      ctx.fillStyle = bl; ctx.fillRect(x + 40, y + h - 56, w - 80, 3);
    }
  } else {
    const chars = [...def.text];
    const n = chars.length;
    const big = def.big || n <= 3;
    const size = big ? (n <= 2 ? 148 : 136) : (n === 4 ? 98 : 108);
    const baseY = y + h * (def.big ? 0.51 : 0.50) + (def.sub ? -8 : 10);
    // background decoration: diagonal speed bars for 暴走
    if (def.big) {
      ctx.globalAlpha = 0.22; ctx.strokeStyle = def.c1; ctx.lineWidth = 4;
      for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.moveTo(x + 30 + k * 28, y + h - 20); ctx.lineTo(x + 100 + k * 28, y + 24); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    if (def.emblem) _drawEmblem(ctx, x + w - 64, y + 62, 34, def.c1, def.c2, def.emblem);
    if (def.wanted) {
      // mug silhouette
      ctx.fillStyle = 'rgba(255,224,58,0.18)'; ctx.strokeStyle = def.c1; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x + w - 66, y + 60, 26, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + w - 66, y + 100, 38, Math.PI, TAU); ctx.fill(); ctx.stroke();
    }
    // horizontal neon text with squeeze for 5 chars
    ctx.font = `900 ${size}px ${_CN_FONT}`;
    const totalW = Math.min(w - 76, chars.length * size * 1.02);
    const step = totalW / Math.max(1, n - 1 || 1);
    const startX = x + w / 2 - (n - 1) * step / 2;
    for (let i = 0; i < n; i++) {
      const cx = n === 1 ? x + w / 2 : startX + i * step;
      const ch = chars[i];
      ctx.save();
      ctx.translate(cx, baseY); ctx.transform(1, 0, -0.12, 1, 0, 0); // italic slant
      ctx.shadowColor = def.c1; ctx.shadowBlur = 34; ctx.fillStyle = def.c1; ctx.fillText(ch, 0, 0); ctx.fillText(ch, 0, 0);
      ctx.shadowColor = def.c2; ctx.shadowBlur = 22; ctx.fillStyle = def.c2; ctx.fillText(ch, 0, 0);
      ctx.shadowBlur = 0; ctx.fillStyle = grad; ctx.fillText(ch, 0, 0);
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.strokeText(ch, 0, 0);
      ctx.restore();
    }
    if (def.sub) {
      ctx.font = `800 ${def.big ? 24 : 19}px ${_EN_FONT}`;
      ctx.fillStyle = def.c2; ctx.shadowColor = def.c2; ctx.shadowBlur = 10;
      ctx.textAlign = 'center'; ctx.fillText(def.sub, x + w / 2, y + h - 34);
      ctx.shadowBlur = 0;
    }
  }
  ctx.restore();
}

function createSignAtlasCanvas() {
  const cv = document.createElement('canvas');
  cv.width = ATLAS_SIZE; cv.height = ATLAS_SIZE;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  for (let i = 0; i < SIGN_V.length; i++) {
    const r = signRect(i, true);
    ctx.save(); ctx.translate(r.px, r.py); ctx.scale(2, 2);
    _drawSignTile(ctx, 0, 0, 256, 512, SIGN_V[i], true);
    ctx.restore();
  }
  for (let i = 0; i < SIGN_H.length; i++) {
    const r = signRect(i, false);
    ctx.save(); ctx.translate(r.px, r.py); ctx.scale(2, 2);
    _drawSignTile(ctx, 0, 0, 512, 256, SIGN_H[i], false);
    ctx.restore();
  }
  return cv;
}

// ---------------------------------------------------------------------------
// Quad batch helpers for signs and billboards
// ---------------------------------------------------------------------------
class SignBatch {
  constructor() { this.data = []; this.count = 0; }
  // corners: [BL, BR, TR, TL] in world coordinates, uv rect in GL coords, color tint, glow
  quad(bl, br, tr, tl, uv, color = [1, 1, 1], glow = 1.7) {
    const pts = [bl, br, tr, bl, tr, tl];
    const uvs = [[uv.u0, uv.v0], [uv.u1, uv.v0], [uv.u1, uv.v1], [uv.u0, uv.v0], [uv.u1, uv.v1], [uv.u0, uv.v1]];
    for (let i = 0; i < 6; i++) {
      const p = pts[i], u = uvs[i];
      this.data.push(p[0], p[1], p[2], u[0], u[1], color[0], color[1], color[2], glow);
      this.count++;
    }
  }
  // Blade sign facing oncoming traffic (normal -z). Center x,y,z; size w,h.
  blade(cx, cy, cz, w, h, uv, color, glow, tilt = 0) {
    // Screen-left edge is world +x
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    const hw = w * 0.5, hh = h * 0.5;
    // corners in sign-local (lx = screen-right => world -x)
    const pt = (lx, ly) => [cx - lx * ct - ly * st, cy + ly * ct - lx * st, cz];
    this.quad(pt(-hw, -hh), pt(hw, -hh), pt(hw, hh), pt(-hw, hh), uv, color, glow);
  }
  // Facade sign parallel to road, mounted on building side. side:+1 right (lat>0), -1 left.
  facade(z, latAbs, side, yCenter, w, h, uv, color, glow) {
    const x = centerX(z) - side * latAbs;
    const y0 = yCenter - h / 2, y1 = yCenter + h / 2;
    if (side > 0) {
      // building on screen-right (world x smaller), facade normal +x. screen-right = -z.
      const BL = [x, y0, z + w / 2], BR = [x, y0, z - w / 2], TR = [x, y1, z - w / 2], TL = [x, y1, z + w / 2];
      this.quad(BL, BR, TR, TL, uv, color, glow);
    } else {
      const BL = [x, y0, z - w / 2], BR = [x, y0, z + w / 2], TR = [x, y1, z + w / 2], TL = [x, y1, z - w / 2];
      this.quad(BL, BR, TR, TL, uv, color, glow);
    }
  }
  build(gl) {
    const vao = gl.createVertexArray(), vbo = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.data), gl.STATIC_DRAW);
    const st = 9 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, st, 20);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, st, 32);
    gl.bindVertexArray(null);
    return { vao, vbo, count: this.count };
  }
}

class BillboardBatch {
  constructor() { this.data = []; this.count = 0; }
  // mode: 0 = atlas tile ad, 1 = holo waveform/data ad with tile, 2 = warning/hazard procedural, 3 = pure holo pattern
  quad(bl, br, tr, tl, rectUV, color, mode, seed, glow) {
    const pts = [bl, br, tr, bl, tr, tl];
    const uvs = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
    for (let i = 0; i < 6; i++) {
      const p = pts[i], u = uvs[i];
      this.data.push(p[0], p[1], p[2], u[0], u[1], rectUV.u0, rectUV.v0, rectUV.u1, rectUV.v1, color[0], color[1], color[2], mode, seed, glow);
    }
    this.count++;
  }
  // Facing oncoming traffic (normal -z), centered at (cx,cy,cz)
  facing(cx, cy, cz, w, h, rectUV, color, mode, seed, glow) {
    const hw = w * 0.5, hh = h * 0.5;
    // screen left = world +x
    const BL = [cx + hw, cy - hh, cz], BR = [cx - hw, cy - hh, cz], TR = [cx - hw, cy + hh, cz], TL = [cx + hw, cy + hh, cz];
    this.quad(BL, BR, TR, TL, rectUV, color, mode, seed, glow);
  }
  build(gl) {
    const vao = gl.createVertexArray(), vbo = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.data), gl.STATIC_DRAW);
    const st = 15 * 4;
    let off = 0;
    const attr = (loc, n) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, st, off); off += n * 4; };
    attr(0, 3); attr(1, 2); attr(2, 4); attr(3, 3); attr(4, 3);
    gl.bindVertexArray(null);
    return { vao, vbo, count: this.count * 6 };
  }
}

// Road strip batch: pos3, normal3, uv2 (uv = lat, z)
class RoadBatch {
  constructor() { this.data = []; this.count = 0; }
  strip(z0, z1, step, latHalf) {
    // lateral subdivisions (for banking smoothness) from -latHalf..+latHalf
    const cols = [-latHalf, -latHalf * 0.5, 0, latHalf * 0.5, latHalf];
    for (let z = z0; z < z1 - 1e-4; z += step) {
      const zA = z, zB = Math.min(z + step, z1);
      for (let c = 0; c < cols.length - 1; c++) {
        const l0 = cols[c], l1 = cols[c + 1];
        const A = [surfX(zA, l0), roadY(zA, l0), zA];
        const B = [surfX(zA, l1), roadY(zA, l1), zA];
        const C = [surfX(zB, l1), roadY(zB, l1), zB];
        const D = [surfX(zB, l0), roadY(zB, l0), zB];
        // Winding: normal should be up (+y). Viewed from above with camera looking +z: screen-right = -x.
        // Let's compute cross for (A,D,C): D-A=(dx,dy,dz), C-A=(dx2,dy2,dz2) -> check numeric flat: A=(0,0,0), B=(-1,0,0), C=(-1,0,1), D=(0,0,1).
        // For triangle A,C,B? Let's use (A,C,B): C-A=(-1,0,1), B-A=(-1,0,0); cross = (0*0-1*0=0, 1*(-1)-(-1)*0=-1, 0) -> -y. Wrong.
        // (A,B,C): B-A=(-1,0,0), C-A=(-1,0,1): cross = (0*1-0*0=0, 0*(-1)-(-1)*1=1, 0) -> +y. good.
        const nA = [-(centerXd(zA)), 1, 0]; // approximate up-ish; shader doesn't rely heavily
        const verts = [
          [A, l0, zA], [B, l1, zA], [C, l1, zB],
          [A, l0, zA], [C, l1, zB], [D, l0, zB],
        ];
        for (const v of verts) {
          const p = v[0];
          this.data.push(p[0], p[1], p[2], 0, 1, 0, v[1], v[2]);
          this.count++;
        }
      }
    }
  }
  build(gl) {
    const vao = gl.createVertexArray(), vbo = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.data), gl.STATIC_DRAW);
    const st = 8 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, st, 24);
    gl.bindVertexArray(null);
    return { vao, vbo, count: this.count };
  }
}

// ---------------------------------------------------------------------------
// Holo helpers: glowing primitive batches used with additive holo shader
// ---------------------------------------------------------------------------
function addHoloRing(mb, cx, cy, cz, R, tube, color, emis, seg = 36) {
  mb.torus(cx, cy, cz, R, tube, 'z', color, emis, 0, seg, 5);
}
function addHoloDragonPath(mb, zStart, zEnd, opts) {
  const {
    step = 6, radius = 1.5, latFn, yFn, colorA, colorB, emis = 2.4,
    bodySpark = 1.0, startT = 0, endT = 1, head = false, fins = true, legs = true, offsetFollow = 0,
  } = opts;
  const total = zEnd - zStart;
  let prev = null;
  let idx = 0;
  for (let z = zStart; z <= zEnd + 0.01; z += step) {
    const t = (z - zStart) / total;
    if (t < startT || t > endT) { prev = null; continue; }
    const lat = latFn(z, t), y = yFn(z, t);
    const x = centerX(z) - lat;
    const col = mixc(colorA, colorB, 0.5 + 0.5 * Math.sin(t * 9.0 + offsetFollow));
    const r = radius * (0.72 + 0.28 * Math.sin(t * 26.0)) * (0.9 + 0.1 * Math.sin(z * 0.07));
    mb.sphere(x, y, z, r, r * 0.95, r * 1.08, col, emis * (0.8 + 0.2 * Math.sin(t * 40 + offsetFollow)), 0, 7, 5);
    // continuous glowing body tube between samples
    if (prev) mb.cylinder([prev.x, prev.y, prev.z], [x, y, z], prev.r * 0.52, r * 0.56, col, emis * 0.86, 0, 6, false);
    // dorsal spines / fins
    if (fins && idx % 2 === 0) {
      mb.box(x, y + r * 1.05, z - step * 0.2, 0.2, r * 1.05, step * 0.62, mixc(col, [1, 1, 1], 0.2), emis * 1.2, 0, 0.35, 0, 0.2 * Math.sin(t * 20));
    }
    // legs / whisker-like tendrils every few segments
    if (legs && idx % 6 === 3) {
      const s = Math.sin(t * 31) > 0 ? 1 : -1;
      mb.cylinder([x, y - r * 0.5, z], [x + s * 0.9, y - r * 2.0, z - 1.2], 0.14, 0.035, col, emis * 0.9, 0, 5, false);
    }
    prev = { x, y, z, r, col };
    idx++;
  }
  return prev;
}
function addHoloDragonHead(mb, x, y, z, scale, color, color2, emis = 2.6, facingBack = false) {
  // facing +z unless facingBack
  const s = scale;
  const d = facingBack ? -1 : 1;
  mb.sphere(x, y, z, 1.25 * s, 0.95 * s, 1.8 * s, color, emis, 0, 9, 6);
  mb.sphere(x, y - 0.35 * s, z + d * 1.9 * s, 0.85 * s, 0.5 * s, 1.25 * s, color2, emis, 0, 8, 5);
  // horns
  mb.cylinder([x - 0.6 * s, y + 0.65 * s, z - d * 0.2 * s], [x - 1.3 * s, y + 2.1 * s, z - d * 1.2 * s], 0.22 * s, 0.04 * s, color2, emis * 1.3, 0, 5, false);
  mb.cylinder([x + 0.6 * s, y + 0.65 * s, z - d * 0.2 * s], [x + 1.3 * s, y + 2.1 * s, z - d * 1.2 * s], 0.22 * s, 0.04 * s, color2, emis * 1.3, 0, 5, false);
  // eyes
  mb.sphere(x - 0.62 * s, y + 0.28 * s, z + d * 1.15 * s, 0.2 * s, 0.16 * s, 0.2 * s, [1, 0.95, 0.8], emis * 2.6, 0, 6, 4);
  mb.sphere(x + 0.62 * s, y + 0.28 * s, z + d * 1.15 * s, 0.2 * s, 0.16 * s, 0.2 * s, [1, 0.95, 0.8], emis * 2.6, 0, 6, 4);
  // whiskers
  for (const sg of [-1, 1]) {
    mb.cylinder([x + sg * 0.7 * s, y - 0.1 * s, z + d * 1.9 * s], [x + sg * 2.3 * s, y + 0.8 * s, z + d * 3.0 * s], 0.07 * s, 0.02 * s, color2, emis, 0, 4, false);
    mb.cylinder([x + sg * 0.6 * s, y - 0.3 * s, z + d * 1.8 * s], [x + sg * 2.8 * s, y - 1.1 * s, z + d * 2.5 * s], 0.06 * s, 0.02 * s, color, emis, 0, 4, false);
  }
  // mane spikes
  for (let i = 0; i < 5; i++) {
    const a = (i / 5 - 0.5) * 1.6;
    mb.box(x + Math.sin(a) * 1.1 * s, y + 0.8 * s + Math.cos(a) * 0.5 * s, z - d * 0.9 * s, 0.22 * s, 1.2 * s, 0.4 * s, color2, emis, 0, 0.5, 0, -a * 0.6);
  }
}

// ---------------------------------------------------------------------------
// World generation
// ---------------------------------------------------------------------------
const WORLD = {
  chunks: [], atlasTex: null, builtCount: 0, roadMesh: null,
  koi: null, trainCar: null, pickupMeshes: {}, batMesh: null,
  lightPillars: [], fxProfile: null,
};

// Map-independent GPU assets cached across map switches. disposeWorld()
// intentionally leaves these alive so switching maps never rebuilds pickups,
// the held bat, the maglev car, the koi holo or the sign atlas texture.
const WORLD_SHARED = {
  pickupMeshes: null,
  batMesh: null,
  trainCar: null,
  koi: null,
  atlasCache: {},
  roadCache: {},
};

function disposeWorld(gl) {
  if (!gl) return;
  const seen = new Set();
  for (const ch of WORLD.chunks) {
    for (const k of ['road', 'city', 'side', 'props', 'staticScene', 'signs', 'boards', 'holo']) {
      const m = ch[k];
      if (!m || m.shared) continue;
      disposeMesh(gl, m, seen);
    }
    if (ch.extraHolo) for (const h of ch.extraHolo) disposeMesh(gl, h && h.mesh, seen);
  }
  // Road ribbon meshes are cached per map in WORLD_SHARED.roadCache; keep alive.
  WORLD.roadMesh = null;
  // WORLD_SHARED meshes and atlas textures persist across maps; never dispose them here.
  WORLD.chunks = [];
  WORLD.builtCount = 0;
  WORLD.atlasTex = null;
  WORLD.fxProfile = null;
  WORLD.koi = null;
  WORLD.trainCar = null;
  WORLD.pickupMeshes = {};
  WORLD.batMesh = null;
}

function _chunkForZ(z) {
  const idx = Math.floor((z - CHUNK_MIN) / CHUNK_LEN);
  return clamp(idx, 0, CHUNK_COUNT - 1);
}

function _pumpViewDist() {
  if (typeof getQualityPreset === 'function') {
    const qp = getQualityPreset();
    if (qp && Number.isFinite(qp.viewDist) && qp.viewDist > 0) return qp.viewDist;
  }
  if (typeof VIEW_DIST !== 'undefined' && Number.isFinite(VIEW_DIST)) return VIEW_DIST;
  if (typeof viewDist !== 'undefined' && Number.isFinite(viewDist)) return viewDist;
  return 560;
}

function ensureChunk(gl, idx) {
  if (!gl || !WORLD.chunks.length) return null;
  idx = clamp(idx | 0, 0, WORLD.chunks.length - 1);
  const ch = WORLD.chunks[idx];
  if (!ch) return null;
  if (!ch.built) buildSingleChunk(gl, ch);
  return ch;
}

function ensureChunkWindow(gl, zMin, zMax) {
  if (!gl || !WORLD.chunks.length) return;
  if (zMax < zMin) { const tmp = zMin; zMin = zMax; zMax = tmp; }
  const c0 = _chunkForZ(zMin);
  const c1 = _chunkForZ(zMax);
  for (let c = c0; c <= c1; c++) ensureChunk(gl, c);
}

function ensureAllChunks(gl) {
  if (!gl || !WORLD.chunks.length) return WORLD.chunks;
  for (let c = 0; c < WORLD.chunks.length; c++) ensureChunk(gl, c);
  return WORLD.chunks;
}

function pumpChunks(gl, camZ, budgetMs = 1.5, viewDistOverride) {
  if (!gl || !WORLD.chunks.length) return 0;
  const viewDist = (Number.isFinite(viewDistOverride) && viewDistOverride > 0) ? viewDistOverride : _pumpViewDist();
  // Zero pop-in: every chunk in the priority window [camZ - 80, camZ + viewDist + 240] builds immediately.
  ensureChunkWindow(gl, camZ - 80, camZ + viewDist + 240);
  const total = WORLD.chunks.length;
  if (WORLD.builtCount >= total) return 0;
  // Spend idle frame budget pre-building ahead of the camera first, wrapping
  // around to quietly finish the rest of the track without frame spikes.
  const hasPerf = typeof performance !== 'undefined' && !!performance.now;
  const t0 = hasPerf ? performance.now() : Date.now();
  const startIdx = _chunkForZ(camZ + viewDist + 240);
  let built = 0;
  for (let step = 0; step < total; step++) {
    if (WORLD.builtCount >= total) break;
    if ((hasPerf ? performance.now() : Date.now()) - t0 >= budgetMs) break;
    const idx = (startIdx + step) % total;
    const ch = WORLD.chunks[idx];
    if (!ch || ch.built) continue;
    ensureChunk(gl, idx);
    built++;
  }
  return built;
}

function buildWorld(gl) {
  WORLD.chunks = [];
  WORLD.builtCount = 0;
  WORLD.fxProfile = envFxProfile();
  for (let c = 0; c < CHUNK_COUNT; c++) {
    WORLD.chunks.push({
      index: c, z0: CHUNK_MIN + c * CHUNK_LEN, z1: CHUNK_MIN + (c + 1) * CHUNK_LEN,
      built: false, buildings: [], road: null, city: null, side: null, props: null,
      staticScene: null, signs: null, boards: null, holo: null, extraHolo: null,
      visibleFrom: 0, visibleTo: 0,
    });
  }

  // Map-independent assets are built once and reused across every map switch.
  WORLD.pickupMeshes = WORLD_SHARED.pickupMeshes || {};
  WORLD.batMesh = WORLD_SHARED.batMesh || null;
  if (!WORLD_SHARED.pickupMeshes) {
    buildPickupMeshes(gl);
    WORLD_SHARED.pickupMeshes = WORLD.pickupMeshes;
    WORLD_SHARED.batMesh = WORLD.batMesh;
  }

  // Koi + maglev train belong to the neon default map; cache and reuse them.
  if (!currentMap().world?.dressChunk) {
    if (!WORLD_SHARED.trainCar) WORLD_SHARED.trainCar = buildTrainCar(gl);
    WORLD.trainCar = WORLD_SHARED.trainCar;
    if (!WORLD_SHARED.koi) WORLD_SHARED.koi = buildKoiMesh(gl);
    WORLD.koi = WORLD_SHARED.koi;
  } else {
    WORLD.koi = null;
    WORLD.trainCar = null;
  }

  // Sign atlas: map-independent in the current maps (SIGN_V/SIGN_H live only
  // here), so paint + upload once and share the texture across every map. If a
  // future map swaps the sign tables, keep a per-map cache entry instead.
  const atlasKey = (SIGN_V === NEON_SIGN_V && SIGN_H === NEON_SIGN_H)
    ? '__shared'
    : ((typeof activeMapId !== 'undefined' ? activeMapId : 'neon') + ':' + SIGN_V.length + ':' + SIGN_H.length);
  let atlasTex = WORLD_SHARED.atlasCache[atlasKey];
  if (!atlasTex) {
    atlasTex = createCanvasTexture(gl, createSignAtlasCanvas(), true);
    WORLD_SHARED.atlasCache[atlasKey] = atlasTex;
  }
  WORLD.atlasTex = atlasTex;

  // The road ribbon is cheap to generate for the whole track upfront: one
  // streamed VBO lets every frame draw the visible road slice in 1 call
  // instead of one draw per chunk. Cached per map so revisits skip generation.
  _ensureRoadMesh(gl);

  // Only the first few chunks are built synchronously on map switch to keep
  // the click snappy; pumpChunks() immediately fills the current view window
  // (zero pop-in) before the first draw and streams the rest on idle frames.
  ensureChunkWindow(gl, CHUNK_MIN, START_Z + 160);
  return WORLD;
}

function _ensureRoadMesh(gl) {
  const mapKey = (typeof activeMapId !== 'undefined' ? activeMapId : 'neon') + ':' + WORLD.chunks.length + ':' + ROAD_HALF;
  let entry = WORLD_SHARED.roadCache[mapKey];
  if (!entry) {
    const rb = new RoadBatch();
    const starts = new Int32Array(WORLD.chunks.length);
    const counts = new Int32Array(WORLD.chunks.length);
    for (let c = 0; c < WORLD.chunks.length; c++) {
      const ch = WORLD.chunks[c];
      const startVert = rb.count;
      rb.strip(ch.z0, ch.z1, 8, ROAD_HALF);
      starts[c] = startVert;
      counts[c] = rb.count - startVert;
    }
    entry = { mesh: rb.build(gl), starts, counts };
    WORLD_SHARED.roadCache[mapKey] = entry;
  }
  for (let c = 0; c < WORLD.chunks.length; c++) {
    const ch = WORLD.chunks[c];
    ch.roadStart = entry.starts[c];
    ch.roadCount = entry.counts[c];
  }
  WORLD.roadMesh = entry.mesh;
}

// Precomputed unit-cube face corners (6 faces x 4 corners x xyz), face normals
// and triangle index order used by the fast building vertex writer.
const _BLDG_CORNERS = new Float32Array([
   0.5, -0.5,  0.5,  0.5, -0.5, -0.5,  0.5,  0.5, -0.5,  0.5,  0.5,  0.5,
  -0.5, -0.5, -0.5, -0.5, -0.5,  0.5, -0.5,  0.5,  0.5, -0.5,  0.5, -0.5,
  -0.5,  0.5,  0.5,  0.5,  0.5,  0.5,  0.5,  0.5, -0.5, -0.5,  0.5, -0.5,
  -0.5, -0.5, -0.5,  0.5, -0.5, -0.5,  0.5, -0.5,  0.5, -0.5, -0.5,  0.5,
  -0.5, -0.5,  0.5,  0.5, -0.5,  0.5,  0.5,  0.5,  0.5, -0.5,  0.5,  0.5,
   0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5,  0.5, -0.5,  0.5,  0.5, -0.5,
]);
const _BLDG_NORMALS = new Float32Array([
  1, 0, 0,  -1, 0, 0,  0, 1, 0,  0, -1, 0,  0, 0, 1,  0, 0, -1,
]);
const _BLDG_TRI_ORDER = [0, 1, 2, 0, 2, 3];
const _BLDG_COLORS = [
  [0.025, 0.028, 0.062], [0.035, 0.026, 0.07], [0.022, 0.034, 0.075],
  [0.036, 0.03, 0.05], [0.028, 0.022, 0.045],
];

// Keeps every tower strictly inside its own 80m chunk so facades never overlap/z-fight.
function _fitBuildingZ(zStart, d, z0, z1) {
  return clamp(zStart + d * 0.5, z0 + d * 0.5 + 0.4, z1 - d * 0.5 - 0.4);
}

function buildChunkBuildings(gl, ch, rng) {
  const z0 = ch.z0, z1 = ch.z1, zMid = (z0 + z1) * 0.5;
  const mkBuilding = (ch, z, side, latInner, w, h, d, style, lit, seed, accentIdx, baseOverride) => {
    const cx = centerX(z);
    const x = cx - side * (latInner + w * 0.5);
    const base = baseOverride !== undefined ? baseOverride : -2.5;
    const y = base + h * 0.5;
    const dc = pick(rng, _BLDG_COLORS);
    ch.buildings.push({
      x, y, z, w, h, d, color: dc,
      style, lit, seed, accent: accentIdx,
    });
  };
  const fitZ = _fitBuildingZ;
  const kind = zoneKind(clamp(zMid, 0, TRACK_LEN));
  const mapWorld = currentMap().world || {};

  if (mapWorld.buildChunkBuildings) {
    mapWorld.buildChunkBuildings({ ch, z0, z1, zMid, kind, rng, mkBuilding, fitZ, dc: DISTRICTS[districtAt(clamp(zMid, 0, TRACK_LEN))] });
  } else if (kind === 'bazaar') {
    for (const side of [-1, 1]) {
      // near row: dense low/mid rise
      let z = z0 + 0.5 + rng() * 3.5;
      while (z < z1 - 4) {
        let d = randRange(rng, 11, 17); { const rem = z1 - z - 0.4; if (rem < d) { if (rem < 8) break; d = rem; } }
        const w = randRange(rng, 10, 17);
        const h = rng() < 0.14 ? randRange(rng, 42, 62) : randRange(rng, 13, 34);
        const latInner = randRange(rng, 12.6, 14.4);
        mkBuilding(ch, fitZ(z, d, z0, z1), side, latInner, w, h, d, Math.floor(rng() * 3), randRange(rng, 0.3, 0.55), rng() * 100, Math.floor(rng() * 3));
        z += d + randRange(rng, 1.2, 3.6);
      }
      // far row
      z = z0 + 0.5 + rng() * 5;
      while (z < z1 - 6) {
        let d = randRange(rng, 15, 24); { const rem = z1 - z - 0.4; if (rem < d) { if (rem < 8) break; d = rem; } } const w = randRange(rng, 16, 28); const h = randRange(rng, 48, 108);
        mkBuilding(ch, fitZ(z, d, z0, z1), side, randRange(rng, 42, 62), w, h, d, Math.floor(rng() * 3), randRange(rng, 0.32, 0.55), rng() * 100, Math.floor(rng() * 3));
        z += d + randRange(rng, 5, 14);
      }
    }
  } else if (kind === 'skyway') {
    for (const side of [-1, 1]) {
      // near mid-rise, tops around deck level or above
      let z = z0 + 0.5 + rng() * 4;
      while (z < z1 - 5) {
        let d = randRange(rng, 14, 22); { const rem = z1 - z - 0.4; if (rem < d) { if (rem < 8) break; d = rem; } } const w = randRange(rng, 13, 22); const h = randRange(rng, 34, 64);
        mkBuilding(ch, fitZ(z, d, z0, z1), side, randRange(rng, 27, 38), w, h, d, Math.floor(rng() * 3), randRange(rng, 0.3, 0.55), rng() * 100, Math.floor(rng() * 3));
        z += d + randRange(rng, 4, 10);
      }
      // far mega towers
      z = z0 + 0.5 + rng() * 6;
      while (z < z1 - 8) {
        let d = randRange(rng, 20, 34); { const rem = z1 - z - 0.4; if (rem < d) { if (rem < 8) break; d = rem; } } const w = randRange(rng, 22, 38); const h = randRange(rng, 80, 170);
        mkBuilding(ch, fitZ(z, d, z0, z1), side, randRange(rng, 66, 105), w, h, d, Math.floor(rng() * 3), randRange(rng, 0.35, 0.6), rng() * 100, Math.floor(rng() * 3));
        z += d + randRange(rng, 10, 24);
      }
    }
  } else if (kind === 'axis') {
    for (const side of [-1, 1]) {
      let z = z0 + 0.5 + rng() * 3;
      while (z < z1 - 5) {
        let d = randRange(rng, 17, 25); { const rem = z1 - z - 0.4; if (rem < d) { if (rem < 8) break; d = rem; } } const w = randRange(rng, 15, 24); const h = randRange(rng, 62, 140);
        mkBuilding(ch, fitZ(z, d, z0, z1), side, randRange(rng, 15.5, 19.5), w, h, d, Math.floor(rng() * 3), randRange(rng, 0.35, 0.6), rng() * 100, Math.floor(rng() * 3));
        z += d + randRange(rng, 2.5, 6);
      }
      // far giants
      z = z0 + 0.5 + rng() * 5;
      while (z < z1 - 8) {
        let d = randRange(rng, 22, 34); { const rem = z1 - z - 0.4; if (rem < d) { if (rem < 8) break; d = rem; } } const w = randRange(rng, 24, 40); const h = randRange(rng, 130, 230);
        mkBuilding(ch, fitZ(z, d, z0, z1), side, randRange(rng, 46, 72), w, h, d, Math.floor(rng() * 3), randRange(rng, 0.35, 0.6), rng() * 100, Math.floor(rng() * 3));
        z += d + randRange(rng, 14, 30);
      }
    }
  } else if (kind === 'finale') {
    for (const side of [-1, 1]) {
      let z = z0 + 0.5 + rng() * 3;
      while (z < z1 - 5) {
        let d = randRange(rng, 15, 22); { const rem = z1 - z - 0.4; if (rem < d) { if (rem < 8) break; d = rem; } } const w = randRange(rng, 13, 21); const h = rng() < 0.45 ? randRange(rng, 85, 140) : randRange(rng, 38, 80);
        mkBuilding(ch, fitZ(z, d, z0, z1), side, randRange(rng, 14.5, 18), w, h, d, Math.floor(rng() * 3), randRange(rng, 0.34, 0.58), rng() * 100, Math.floor(rng() * 3));
        z += d + randRange(rng, 2.4, 5.5);
      }
      z = z0 + 0.5 + rng() * 5;
      while (z < z1 - 8) {
        let d = randRange(rng, 20, 32); { const rem = z1 - z - 0.4; if (rem < d) { if (rem < 8) break; d = rem; } } const w = randRange(rng, 22, 38); const h = randRange(rng, 110, 200);
        mkBuilding(ch, fitZ(z, d, z0, z1), side, randRange(rng, 44, 68), w, h, d, Math.floor(rng() * 3), randRange(rng, 0.35, 0.58), rng() * 100, Math.floor(rng() * 3));
        z += d + randRange(rng, 12, 26);
      }
    }
  }

  const bCount = ch.buildings.length;
  if (!bCount) { ch.city = null; return; }
  // Write the expanded city geometry directly into a pre-sized typed array:
  // layout per vertex: aWorldPos3, aNormal3, aLocal3, aSize3, aColor3, aParams4 = 19 floats.
  const stride = 19;
  const out = new Float32Array(bCount * 36 * stride);
  let o = 0;
  for (let bi = 0; bi < bCount; bi++) {
    const b = ch.buildings[bi];
    const bx = b.x, by = b.y, bz = b.z, bw = b.w, bh = b.h, bd = b.d;
    const cR = b.color[0], cG = b.color[1], cB = b.color[2];
    const style = b.style, lit = b.lit, seed = b.seed, accent = b.accent;
    for (let fi = 0; fi < 6; fi++) {
      const nOff = fi * 3;
      const nx = _BLDG_NORMALS[nOff], ny = _BLDG_NORMALS[nOff + 1], nz = _BLDG_NORMALS[nOff + 2];
      const fOff = fi * 12;
      for (let ti = 0; ti < 6; ti++) {
        const ci = fOff + _BLDG_TRI_ORDER[ti] * 3;
        const lx = _BLDG_CORNERS[ci], ly = _BLDG_CORNERS[ci + 1], lz = _BLDG_CORNERS[ci + 2];
        out[o++] = bx + lx * bw;
        out[o++] = by + ly * bh;
        out[o++] = bz + lz * bd;
        out[o++] = nx; out[o++] = ny; out[o++] = nz;
        out[o++] = lx; out[o++] = ly; out[o++] = lz;
        out[o++] = bw; out[o++] = bh; out[o++] = bd;
        out[o++] = cR; out[o++] = cG; out[o++] = cB;
        out[o++] = style; out[o++] = lit; out[o++] = seed; out[o++] = accent;
      }
    }
  }
  ch.buildingCount = bCount;
  ch.buildingStride = stride;
  ch.city = makeCityBuffers(gl, out, stride);
  // `out` is intentionally discarded: never retain ch.buildingVerts on the JS heap.
}

function buildSingleChunk(gl, ch) {
  if (!ch || ch.built) return ch;
  // Deterministic per-chunk PRNG: chunk c always yields identical geometry
  // regardless of the order chunks stream in.
  const rng = mulberry32((20991108 ^ Math.imul(ch.index + 1, 2654435761)) >>> 0);
  const z0 = ch.z0, z1 = ch.z1, zMid = (z0 + z1) * 0.5;
  // 1. Road strip: prebuilt once for the whole track in WORLD.roadMesh.
  ch.road = null;
  // 2. Buildings + city shader buffers
  if (zMid >= -20 && zMid <= FINISH_Z + 140) buildChunkBuildings(gl, ch, rng);
  // 3. Landmarks & city dressing (merges sideB + propsB into ch.staticScene)
  if (zMid >= -10 && zMid <= FINISH_Z + 160) buildChunkDressing(gl, ch, z0, z1, zMid, rng);
  // 4. Neon-only extra holograms (sky/finale/tunnel dragons + dragon heads)
  if (!currentMap().world?.dressChunk) buildChunkExtraHolo(gl, ch);
  ch.built = true;
  WORLD.builtCount++;
  return ch;
}

// Single-VBO/VAO opaque scene mesh (pos3 normal3 color3 emis1 metal1).
function _buildSceneMesh(gl, data, count) {
  const vao = gl.createVertexArray(), vbo = gl.createBuffer();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const stride = 11 * 4;
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 36);
  gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 40);
  gl.bindVertexArray(null);
  return { vao, vbo, count };
}

function makeCityBuffers(gl, data, strideFloats) {
  const vao = gl.createVertexArray(), vbo = gl.createBuffer();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const st = strideFloats * 4;
  let off = 0;
  const attr = (loc, n) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, st, off); off += n * 4; };
  attr(0, 3); attr(1, 3); attr(2, 3); attr(3, 3); attr(4, 3); attr(5, 4);
  gl.bindVertexArray(null);
  return { vao, vbo, count: data.length / strideFloats };
}

// Builds all non-building city dressing for one chunk.
function buildChunkDressing(gl, ch, z0, z1, zMid, rng) {
  const kind = zoneKind(clamp(zMid, 0, TRACK_LEN));
  const sideB = new MeshBuilder();
  const propsB = new MeshBuilder();
  const signsB = new SignBatch();
  const boardsB = new BillboardBatch();
  const holoB = new MeshBuilder();
  const dark = [0.03, 0.033, 0.06];
  const steel = [0.08, 0.09, 0.12];
  const steelDark = [0.035, 0.04, 0.055];
  const accents = [
    [0.10, 0.85, 1.0], [1.0, 0.14, 0.58], [1.0, 0.75, 0.2], [0.65, 0.3, 1.0],
  ];
  const dc = DISTRICTS[districtAt(clamp(zMid, 0, TRACK_LEN))];
  const accA = dc.a, accB = dc.b;
  const rnd = () => rng();

  // helpers -----------------------------------------------------------------
  const edgeX = (z, lat) => centerX(z) - lat;
  const addEdgeStrip = (zA, zB, side, lat, yOff, color, emis, thickness = 0.12, height = 0.1) => {
    const zm = (zA + zB) * 0.5;
    const pA = roadPos(zA, side * lat), pB = roadPos(zB, side * lat);
    const dx = pB[0] - pA[0], dy = pB[1] - pA[1], dz = pB[2] - pA[2];
    const len = Math.hypot(dx, dy, dz);
    // center and orient along segment: use cylinder-like rotated box via basis: approximate with rotated box around Y & X
    const ry = Math.atan2(dx, dz);
    const rx = -Math.atan2(dy, Math.hypot(dx, dz));
    // box rotated Rz*Ry*Rx; yaw around Y maps +z toward (sin ry, 0, cos ry) = (dx, ?, dz)/len good.
    // pitch around X after? Use Euler rx = atan2(dy, horiz)?? rotX maps z -> (0,-sin,cos); to lift +z, rx negative.
    sideB.box((pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5 + yOff, zm, thickness, height, len, color, emis, 0, rx, ry, 0);
  };
  // barrier / rail along the road edge
  const addBarrier = (side, latEdge, height, bodyCol, glowCol, glowEmis, width = 0.38, zStart = null, zEnd = null) => {
    const a = zStart !== null ? zStart : z0, b = zEnd !== null ? zEnd : z1;
    const segLen = 8;
    for (let z = a; z < b - 0.01; z += segLen) {
      const zb = Math.min(z + segLen, b);
      const zm = (z + zb) * 0.5;
      addEdgeStrip(z, zb, side, latEdge, height * 0.5 + 0.03, bodyCol, 0, width, height);
      // neon strip on top & inner face
      addEdgeStrip(z, zb, side, latEdge, height + 0.055, glowCol, glowEmis, width * 0.55, 0.06);
      // support posts every 16m
      if (Math.floor(z / segLen) % 2 === 0) {
        const p = roadPos(z + 0.4, side * latEdge);
        sideB.box(p[0], p[1] + height * 0.62, p[2] + 0.4, width + 0.22, height * 1.1, 0.34, steelDark, 0, 0.4, 0, 0, 0);
      }
    }
  };
  // metal bracket arm from facade/sky to sign
  const addSignBracket = (z, side, latInner, latOuter, y, color) => {
    const xa = centerX(z) - side * latInner, xb = centerX(z) - side * latOuter;
    propsB.box((xa + xb) * 0.5, y, z, Math.abs(xb - xa) + 0.4, 0.12, 0.12, [0.07, 0.075, 0.1], 0, 0.5);
    propsB.box(xb, y - 0.1, z, 0.16, 0.5, 0.16, color, 2.4, 0, 0, 0, 0);
  };
  // billboard frame around facing billboard
  const addBoardFrame = (cx, cy, cz, w, h, color) => {
    const t = 0.35, d = 0.45;
    propsB.box(cx, cy + h * 0.5 + t * 0.5, cz, w + t * 2, t, d, steelDark, 0, 0.5);
    propsB.box(cx, cy - h * 0.5 - t * 0.5, cz, w + t * 2, t, d, steelDark, 0, 0.5);
    propsB.box(cx - w * 0.5 - t * 0.5, cy, cz, t, h + t, d, steelDark, 0, 0.5);
    propsB.box(cx + w * 0.5 + t * 0.5, cy, cz, t, h + t, d, steelDark, 0, 0.5);
    // glowing corner accents
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      propsB.box(cx + sx * (w * 0.5 + t * 0.5), cy + sy * (h * 0.5 + t * 0.5), cz - d * 0.5 - 0.06, 0.22, 0.22, 0.12, color, 3.0, 0);
    }
    // support struts going up/back
    propsB.box(cx - w * 0.3, cy + h * 0.5 + 2.5, cz + 1.2, 0.3, 5.0, 0.3, steelDark, 0, 0.4);
    propsB.box(cx + w * 0.3, cy + h * 0.5 + 2.5, cz + 1.2, 0.3, 5.0, 0.3, steelDark, 0, 0.4);
  };
  const addBladeSign = (z, side, lat, yBot, w, h, tile, vertical, colorTint, glow, tilt = 0) => {
    const uv = signRectUV(tile, vertical);
    signsB.blade(edgeX(z, side * lat), yBot + h * 0.5, z, w, h, uv, colorTint || [1, 1, 1], glow || 1.75, tilt);
  };
  const addGantrySign = (z, latCenter, yCenter, w, h, tile, vertical, glow = 1.9) => {
    const uv = signRectUV(tile, vertical);
    const x = centerX(z) - latCenter;
    signsB.blade(x, yCenter, z, w, h, uv, [1, 1, 1], glow);
    // gantry truss
    propsB.box(x, yCenter + h * 0.5 + 0.3, z + 0.15, w + 1.6, 0.26, 0.32, steelDark, 0, 0.5);
    propsB.box(x, yCenter - h * 0.5 - 0.3, z + 0.15, w + 1.6, 0.26, 0.32, steelDark, 0, 0.5);
    // legs down to shoulders
    for (const sg of [-1, 1]) {
      const px = x + sg * (w * 0.5 + 0.6);
      propsB.box(px, yCenter - 1.5, z + 0.2, 0.32, yCenter + h * 0.5 + 3.2, 0.32, steelDark, 0, 0.5);
      propsB.box(px, yCenter - h * 0.5 - 0.3, z + 0.2, 0.5, 0.5, 0.5, accA, 2.2, 0);
    }
  };
  const addBoard = (z, latCenter, yCenter, w, h, tile, vertical, color, mode, glow) => {
    const uv = signRectUV(tile, vertical);
    const x = centerX(z) - latCenter;
    boardsB.facing(x, yCenter, z, w, h, uv, color || [1, 1, 1], mode, rnd() * 10, glow || 1.8);
    addBoardFrame(x, yCenter, z + 0.05, w, h, color || accA);
  };
  const addLanternString = (z, yOff = 8.2, count = 5) => {
    const y = baseElev(z) + yOff;
    const L = ROAD_HALF + 3.3;
    propsB.box(centerX(z), y, z, L * 2, 0.07, 0.07, steelDark, 0, 0.4);
    for (let i = 0; i < count; i++) {
      const lat = lerp(-L + 1.6, L - 1.6, i / (count - 1));
      const sag = Math.sin((i + 0.5) / count * Math.PI) * 0.55;
      const x = edgeX(z, lat), yy = y - 0.4 - sag;
      propsB.box(x, yy - 0.3, z, 0.05, 0.5, 0.05, steelDark, 0, 0.3);
      const lr = 0.27 + (i % 2) * 0.06;
      propsB.sphere(x, yy - 0.85, z, lr, lr * 1.35, lr, i % 2 ? [0.95, 0.22, 0.05] : [0.95, 0.1, 0.18], 1.9, 0, 8, 5);
      propsB.box(x, yy - 0.85 - lr * 1.5, z, 0.075, 0.28, 0.075, [1.0, 0.62, 0.16], 1.5, 0);
    }
  };
  const addStreetLamp = (z, side, lat = 9.6) => {
    const base = roadPos(z, side * lat);
    const gy = base[1];
    const x = base[0];
    propsB.box(x, gy + 3.6, z, 0.22, 7.2, 0.22, steelDark, 0, 0.6);
    propsB.box(x, gy + 7.15, z - 0.8, 0.16, 0.16, 1.9, steelDark, 0, 0.6);
    propsB.box(x, gy + 7.02, z - 1.65, 0.5, 0.12, 0.7, accA, 3.4, 0);
    propsB.sphere(x, gy + 6.95, z - 1.65, 0.25, 0.1, 0.4, [0.85, 0.95, 1.0], 5.0, 0, 6, 4);
  };
  const addPillarUnderRoad = (z, latA = -3.2, latB = 3.2) => {
    const yTop = baseElev(z) - 0.6;
    const xA = edgeX(z, latA), xB = edgeX(z, latB);
    const col = [0.035, 0.038, 0.06];
    // pier cap
    sideB.box((xA + xB) * 0.5, yTop - 0.6, z, Math.abs(xB - xA) + 5.5, 1.2, 1.8, col, 0, 0.3);
    // twin columns
    for (const sx of [xA - 1.2, xB + 1.2]) {
      sideB.box(sx, (yTop - 1.0) * 0.5, z, 1.35, Math.max(2, yTop - 1.0), 1.35, col, 0, 0.25);
    }
    // accent light ring
    sideB.box((xA + xB) * 0.5, yTop - 1.35, z + 0.92, 1.6, 0.18, 0.08, accA, 2.6, 0);
  };

  // ----- DISTRICT SPECIFIC DRESSING ----------------------------------------
  if (kind === 'bazaar') {
    // sidewalks
    for (const side of [-1, 1]) {
      const latMid = 10.2, p = roadPos(zMid, side * latMid);
      sideB.box(p[0], -0.05, zMid, 3.5, 0.34, z1 - z0, [0.035, 0.035, 0.055], 0, 0.15);
      // curb edge glow
      addEdgeStrip(z0, z1, side, 8.48, 0.12, accA, 2.2, 0.1, 0.14);
    }
    // lanterns, lamps, signs
    for (let z = z0 + 18; z < z1; z += 36) addLanternString(z + rnd() * 6, 8.4, 5);
    let zL = z0 + 10;
    for (; zL < z1; zL += 22) {
      addStreetLamp(zL, (Math.floor(zL / 22) % 2) ? 1 : -1, 9.5);
    }
    // dense blade signs both sides
    for (const side of [-1, 1]) {
      let z = z0 + rnd() * 10;
      while (z < z1 - 5) {
        const isV = rnd() < 0.72;
        const lat = randRange(rng, 9.9, 11.6);
        if (isV) {
          const w = randRange(rng, 2.4, 3.6), h = w * 2;
          const yBot = randRange(rng, 3.8, 13.5);
          const tile = Math.floor(rnd() * SIGN_V.length);
          addBladeSign(z, side, lat, yBot, w, h, tile, true, [1, 1, 1], 1.8 + rnd() * 0.35, randRange(rng, -0.04, 0.04));
          addSignBracket(z, side, lat + 1.4 + rnd() * 2.2, lat, yBot + h + 0.15, accA);
        } else {
          const tile = Math.floor(rnd() * SIGN_H.length);
          const w = randRange(rng, 4.6, 7.2), h = w * 0.5;
          const yBot = randRange(rng, 4.5, 12.5);
          addBladeSign(z, side, lat + 0.6, yBot, w, h, tile, false, [1, 1, 1], 1.8 + rnd() * 0.3, randRange(rng, -0.03, 0.03));
          addSignBracket(z, side, lat + 2.4, lat, yBot + h + 0.12, accB);
        }
        z += randRange(rng, 5.5, 11);
      }
    }
    // storefront facade signs facing road
    for (let z = z0 + 8; z < z1 - 6; z += 16) {
      const side = rnd() < 0.5 ? 1 : -1;
      const tile = Math.floor(rnd() * SIGN_H.length);
      signsB.facade(z + rnd() * 5, randRange(rng, 12.5, 13.2), side, randRange(rng, 4.0, 6.5), 6.5, 3.25, signRectUV(tile, false), [1, 1, 1], 1.5);
    }
    // big billboards
    if (rnd() < 0.9) {
      const side = rnd() < 0.5 ? 1 : -1;
      const tile = Math.floor(rnd() * SIGN_H.length);
      const zB = z0 + randRange(rng, 24, 56);
      addBoard(zB, side * randRange(rng, 16.5, 19), randRange(rng, 17, 23), randRange(rng, 9, 12), randRange(rng, 4.5, 6), tile, false, accB, 0, 1.65);
    }
    // overhead gantries at district markers
    if (Math.abs(zMid - 360) < 40 || Math.abs(zMid - 820) < 40) {
      addGantrySign(zMid + 20, 0, 9.4, 9.5, 4.75, 6, false, 1.9);
    }
  } else if (kind === 'skyway') {
    // barriers both sides
    addBarrier(1, 8.72, 0.95, steelDark, accA, 2.6, 0.34);
    addBarrier(-1, 8.72, 0.95, steelDark, accB, 2.6, 0.34);
    // structural piers under the deck
    addPillarUnderRoad(zMid + 12);
    // street lights on outer barrier
    for (let z = z0 + 6; z < z1; z += 27) {
      const side = (Math.floor(z / 27) % 2) ? 1 : -1;
      const p = roadPos(z, side * 9.1);
      propsB.box(p[0], p[1] + 3.6, z, 0.2, 7.2, 0.2, steelDark, 0, 0.6);
      propsB.box(p[0] - side * 0.7, p[1] + 7.1, z, 1.5, 0.14, 0.16, steelDark, 0, 0.6);
      propsB.box(p[0] - side * 1.35, p[1] + 6.96, z, 0.55, 0.12, 0.55, accA, 3.2, 0);
    }
    // maglev guideway on the right at lat ~ 23, elevated
    const latRail = 23.5;
    for (let z = z0; z < z1; z += 20) {
      const zb = z + 20, zm = z + 10;
      const yRail = baseElev(zm) + 6.2;
      const xRail = edgeX(zm, latRail);
      // beam segments with yaw
      const dx = centerX(zb) - centerX(z), ry = Math.atan2(dx, 20);
      // deck beam
      sideB.box(xRail, yRail, zm, 4.2, 0.9, 20.5, [0.05, 0.055, 0.08], 0, 0.4, 0, ry, 0);
      sideB.box(xRail - 2.12, yRail + 0.25, zm, 0.1, 0.16, 20, accA, 3.0, 0, 0, ry, 0);
      // rails
      sideB.box(xRail - 1.1, yRail + 0.62, zm, 0.22, 0.18, 20, steel, 0, 0.8, 0, ry, 0);
      sideB.box(xRail + 1.1, yRail + 0.62, zm, 0.22, 0.18, 20, steel, 0, 0.8, 0, ry, 0);
      // pier every 40m
      if (Math.floor(z / 20) % 2 === 0) {
        sideB.box(xRail, (yRail - 0.45) * 0.5, zm, 1.7, Math.max(4, yRail - 0.45), 1.7, [0.035, 0.038, 0.06], 0, 0.3);
        sideB.box(xRail, yRail - 1.2, zm - 0.95, 2.2, 0.18, 0.08, accB, 2.6, 0);
      }
    }
    // big holo billboards floating above skyway
    for (let i = 0; i < 2; i++) {
      const zB = z0 + 20 + i * 40 + rnd() * 8;
      const side = (i + Math.floor(z0 / 80)) % 2 ? 1 : -1;
      const cy = baseElev(zB) + randRange(rng, 11, 17);
      const mode = i === 0 ? 1 : 0;
      const tile = Math.floor(rnd() * SIGN_H.length);
      addBoard(zB, side * randRange(rng, 17, 23), cy, randRange(rng, 14, 19), randRange(rng, 7, 9.5), tile, false, side > 0 ? accA : accB, mode, 1.65);
    }
    // distant sky-sign pylons
    if (rnd() < 0.6) {
      const zB = z0 + randRange(rng, 20, 60);
      addBoard(zB, -randRange(rng, 30, 42), baseElev(zB) + randRange(rng, 18, 28), 12, 6.4, 4, false, accB, 3, 1.8);
    }
    // occasional blade sign on lamp posts
    for (let z = z0 + 14; z < z1; z += 38) {
      const side = rnd() < 0.5 ? 1 : -1;
      addBladeSign(z, side, 10.7, baseElev(z) + 3.6, 2.6, 5.2, Math.floor(rnd() * SIGN_V.length), true, [1, 1, 1], 1.75, 0);
    }
    // gantry marker at district entry
    if (Math.abs(zMid - 1400) < 40) addGantrySign(zMid + 14, 0, baseElev(zMid) + 9.6, 9.5, 4.75, 6, false, 1.9);
  } else if (kind === 'axis') {
    addBarrier(1, 8.72, 0.95, steelDark, accA, 2.5, 0.34);
    addBarrier(-1, 8.72, 0.95, steelDark, accB, 2.5, 0.34);
    addPillarUnderRoad(zMid + 14);
    // mega holo rings framing the road (portal gates)
    const ringZs = [2940, 3300, 3660, 3940];
    for (const rz of ringZs) {
      if (rz >= z0 && rz < z1) {
        const x = centerX(rz), y = baseElev(rz) + 24;
        const cols = [accA, accB, [1, 0.82, 0.3]];
        for (let k = 0; k < 3; k++) {
          const R = 15.5 - k * 2.6;
          const rot = k * 0.5 + rz * 0.01;
          // ring in XY plane with colored holo; add segmented ticks instead of rotating for simplicity
          const nseg = 28;
          for (let s = 0; s < nseg; s++) {
            const a0 = (s / nseg) * TAU + rot, a1 = ((s + 0.72) / nseg) * TAU + rot;
            const steps = 2;
            for (let q = 0; q < steps; q++) {
              const aa = lerp(a0, a1, q / steps), ab = lerp(a0, a1, (q + 1) / steps);
              const pA = [x + Math.cos(aa) * R, y + Math.sin(aa) * R, rz];
              const pB = [x + Math.cos(ab) * R, y + Math.sin(ab) * R, rz];
              holoB.cylinder(pA, pB, 0.22 - k * 0.03, 0.22 - k * 0.03, cols[k], 2.2, 0, 4, false);
            }
          }
        }
        // vertical anchor pylons
        propsB.box(x, y, rz + 0.3, 0.4, 30, 0.4, steelDark, 0, 0.4);
      }
    }
    // huge billboards alternating sides
    let i = 0;
    for (let zB = z0 + 24; zB < z1 - 10; zB += 52, i++) {
      const side = i % 2 === 0 ? (Math.floor(z0 / 80) % 2 ? 1 : -1) : (Math.floor(z0 / 80) % 2 ? -1 : 1);
      const cy = randRange(rng, 19, 31);
      const w = randRange(rng, 17, 23), h = randRange(rng, 8.5, 11.5);
      const tile = Math.floor(rnd() * SIGN_H.length);
      const mode = (i + Math.floor(zB)) % 3 === 0 ? 2 : ((i + Math.floor(zB)) % 2 ? 1 : 0);
      addBoard(zB + rnd() * 8, side * randRange(rng, 16.5, 21), cy, w, h, tile, false, side > 0 ? accA : accB, mode, 1.7);
    }
    // vertical neon blades (tall)
    for (let z = z0 + 12; z < z1; z += 26) {
      const side = rnd() < 0.5 ? 1 : -1;
      const yBot = randRange(rng, 9, 24);
      const w = randRange(rng, 3.2, 4.4);
      addBladeSign(z + rnd() * 8, side, randRange(rng, 11.2, 13.8), yBot, w, w * 2, Math.floor(rnd() * SIGN_V.length), true, [1, 1, 1], 1.9, 0);
    }
    // street lights
    for (let z = z0 + 10; z < z1; z += 32) {
      const side = (Math.floor(z / 32) % 2) ? 1 : -1;
      const p = roadPos(z, side * 9.4);
      propsB.box(p[0], p[1] + 4, z, 0.22, 8, 0.22, steelDark, 0, 0.6);
      propsB.box(p[0] - side * 0.8, p[1] + 7.9, z, 1.7, 0.14, 0.16, steelDark, 0, 0.6);
      propsB.box(p[0] - side * 1.5, p[1] + 7.75, z, 0.55, 0.12, 0.55, accA, 3.2, 0);
    }
    if (Math.abs(zMid - 2760) < 40) addGantrySign(zMid + 16, 0, baseElev(zMid) + 9.8, 9.5, 4.75, 6, false, 1.9);
  } else if (kind === 'tunnel') {
    buildTunnelChunk(gl, ch, z0, z1, zMid, sideB, propsB, signsB, boardsB, holoB, rng);
  } else if (kind === 'finale') {
    for (const side of [-1, 1]) {
      const p = roadPos(zMid, side * 10.2);
      sideB.box(p[0], -0.05, zMid, 3.5, 0.34, z1 - z0, [0.04, 0.032, 0.045], 0, 0.15);
      addEdgeStrip(z0, z1, side, 8.48, 0.12, accB, 2.4, 0.1, 0.14);
    }
    for (let z = z0 + 12; z < z1; z += 28) {
      const side = (Math.floor(z / 28) % 2) ? 1 : -1;
      addStreetLamp(z, side, 9.4);
    }
    // dense dramatic blade signs gold/red
    for (const side of [-1, 1]) {
      let z = z0 + rnd() * 8;
      while (z < z1 - 4) {
        const isV = rnd() < 0.65;
        const lat = randRange(rng, 10.2, 12.2);
        if (isV) {
          const w = randRange(rng, 2.8, 4.2);
          addBladeSign(z, side, lat, randRange(rng, 4.5, 16), w, w * 2, Math.floor(rnd() * SIGN_V.length), true, [1.05, 0.96, 0.9], 1.9, 0);
        } else {
          const w = randRange(rng, 5.0, 7.8);
          addBladeSign(z, side, lat + 0.8, randRange(rng, 5, 15), w, w * 0.5, Math.floor(rnd() * SIGN_H.length), false, [1.05, 0.95, 0.9], 1.85, 0);
        }
        z += randRange(rng, 6, 12);
      }
    }
    // mega billboards every 40m alternating
    let i = 0;
    for (let zB = z0 + 26; zB < z1 - 12; zB += 46, i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const w = randRange(rng, 16, 21), h = randRange(rng, 8, 10.5);
      const cy = randRange(rng, 15, 27);
      const mode = i % 3;
      addBoard(zB + rnd() * 6, side * randRange(rng, 16.5, 20), cy, w, h, Math.floor(rnd() * SIGN_H.length), false, accB, mode, 1.75);
    }
    // hanging festive lights / strings across road
    for (let z = z0 + 20; z < z1; z += 40) {
      const y = baseElev(z) + 9.0;
      propsB.box(centerX(z), y, z, (ROAD_HALF + 4.5) * 2, 0.08, 0.08, steelDark, 0, 0.4);
      for (let k = -4; k <= 4; k++) {
        const lat = k * 2.2;
        propsB.sphere(edgeX(z, lat), y - 0.45 - Math.cos(k * 0.4) * 0.3, z, 0.2, 0.2, 0.2, k % 2 ? [1.0, 0.25, 0.15] : [1.0, 0.8, 0.25], 3.4, 0, 6, 4);
      }
    }
    if (Math.abs(zMid - 5160) < 40) addGantrySign(zMid + 16, 0, baseElev(zMid) + 9.8, 9.5, 4.75, 6, false, 1.9);
  }

  const mapWorld = currentMap().world || {};
  if (mapWorld.dressChunk) {
    mapWorld.dressChunk({
      gl, ch, z0, z1, zMid, rng, dc, sideB, propsB, signsB, boardsB, holoB, accA, accB,
      edgeX, addEdgeStrip, addBarrier, addSignBracket, addBoardFrame, addBladeSign, addGantrySign,
      addBoard, addLanternString, addStreetLamp, addPillarUnderRoad,
    });
  }

  // ----- FINISH GATE (global landmark added to chunk containing FINISH_Z) -----
  if (!mapWorld.noFinishGate && FINISH_Z >= z0 && FINISH_Z < z1) {
    buildFinishGate(propsB, holoB, signsB, boardsB, accA, accB, z0, z1);
  }

  // ----- Upload chunk meshes -----
  // sideB + propsB are merged into one staticScene VBO/VAO (1 draw call);
  // ch.side / ch.props stay as lightweight metadata so audits & tooling keep
  // reading vertex counts without touching GPU buffers.
  const sideCount = sideB.data.length / 11;
  const propCount = propsB.data.length / 11;
  ch.side = sideCount > 0 ? { count: sideCount, shared: true } : null;
  ch.props = propCount > 0 ? { count: propCount, shared: true } : null;
  if (sideCount + propCount > 0) {
    const sData = sideB.data, pData = propsB.data;
    const merged = new Float32Array(sData.length + pData.length);
    merged.set(sData, 0);
    merged.set(pData, sData.length);
    ch.staticScene = _buildSceneMesh(gl, merged, sideCount + propCount);
  } else {
    ch.staticScene = null;
  }
  if (signsB.count) ch.signs = signsB.build(gl);
  if (boardsB.count) ch.boards = boardsB.build(gl);
  if (!holoB.empty) ch.holo = holoB.build(gl);
  ch.visibleFrom = z0 - 40; ch.visibleTo = z1 + 40;
  ch.kind = kind;
}

function buildTunnelChunk(gl, ch, z0, z1, zMid, sideB, propsB, signsB, boardsB, holoB, rng) {
  const accA = [1.0, 0.34, 0.08], accB = [1.0, 0.08, 0.14], accC = [0.12, 0.82, 1.0];
  const wallCol = [0.032, 0.028, 0.04], ribCol = [0.055, 0.045, 0.06], dark = [0.02, 0.02, 0.03];
  const seg = 8;
  // walls + ceiling per 8m
  for (let z = z0; z < z1 - 0.01; z += seg) {
    const zb = Math.min(z + seg, z1), zm = (z + zb) * 0.5;
    const dx = centerX(zb) - centerX(z), ry = Math.atan2(dx, seg);
    const len = seg + 0.15;
    const xL = centerX(zm) + 9.6, xR = centerX(zm) - 9.6; // left side (screen left, lat negative) has x larger
    // side walls
    sideB.box(xL, 4.9, zm, 1.4, 9.8, len, wallCol, 0, 0.2, 0, ry, 0);
    sideB.box(xR, 4.9, zm, 1.4, 9.8, len, wallCol, 0, 0.2, 0, ry, 0);
    // ceiling
    sideB.box(centerX(zm), 9.9, zm, 21.0, 0.7, len, dark, 0, 0.1, 0, ry, 0);
    // wall horizontal neon strips
    sideB.box(centerX(zm) + 8.88, 1.05, zm, 0.08, 0.12, len, accA, 2.6, 0, 0, ry, 0);
    sideB.box(centerX(zm) - 8.88, 1.05, zm, 0.08, 0.12, len, accA, 2.6, 0, 0, ry, 0);
    sideB.box(centerX(zm) + 8.88, 3.6, zm, 0.08, 0.22, len, accB, 2.2, 0, 0, ry, 0);
    sideB.box(centerX(zm) - 8.88, 3.6, zm, 0.08, 0.22, len, accB, 2.2, 0, 0, ry, 0);
    // hazard chevron panels every 16m
    if (Math.floor(z / seg) % 2 === 0) {
      for (const sx of [centerX(zm) + 8.86, centerX(zm) - 8.86]) {
        for (let k = 0; k < 3; k++) {
          propsB.box(sx, 5.2 + k * 0.6, zm, 0.08, 0.24, seg * 0.72, k % 2 ? accB : accA, 1.9, 0, 0.5, 0, 0);
        }
      }
    }
  }
  // neon rib arches every 16m
  for (let z = Math.ceil(z0 / 16) * 16; z < z1; z += 16) {
    const cx = centerX(z);
    const col = Math.floor(z / 16) % 2 === 0 ? accA : accB;
    // pillars
    propsB.box(cx + 8.75, 4.4, z, 0.55, 8.8, 0.65, ribCol, 0, 0.5);
    propsB.box(cx - 8.75, 4.4, z, 0.55, 8.8, 0.65, ribCol, 0, 0.5);
    propsB.box(cx + 8.42, 4.4, z, 0.09, 8.4, 0.24, col, 3.0, 0);
    propsB.box(cx - 8.42, 4.4, z, 0.09, 8.4, 0.24, col, 3.0, 0);
    // top beam
    propsB.box(cx, 8.75, z, 18.4, 0.6, 0.7, ribCol, 0, 0.5);
    propsB.box(cx, 8.4, z, 17.6, 0.1, 0.3, col, 3.2, 0);
    // slanted shoulder braces
    for (const sx of [-1, 1]) {
      propsB.box(cx + sx * 7.1, 8.2, z, 3.0, 0.36, 0.5, ribCol, 0, 0.5, 0, 0, sx * -0.72);
      propsB.box(cx + sx * 6.9, 7.94, z, 2.5, 0.09, 0.22, col, 2.6, 0, 0, 0, sx * -0.72);
    }
    // hanging ceiling lamps
    propsB.box(cx, 9.35, z, 4.2, 0.16, 0.5, [0.9, 0.95, 1.0], 4.0, 0);
  }
  // tunnel ceiling holographic dragon weaving across
  // one segment of the long dragon per chunk (handled in buildSpecialHolo via global, skip here)

  // wall-mounted signs facing the road
  for (let z = z0 + 12; z < z1 - 6; z += 22) {
    for (const side of [-1, 1]) {
      if (rng() < 0.45) continue;
      const tile = Math.floor(rng() * SIGN_V.length);
      signsB.facade(z + rng() * 6, 8.82, side, 6.2 + rng() * 0.8, 3.0, 6.0, signRectUV(tile, true), [1, 0.96, 0.9], 1.7);
    }
  }
  // overhead signs
  if (Math.floor(z0 / 80) % 2 === 0) {
    const z = z0 + 38;
    boardsB.facing(centerX(z), 8.0, z, 8.5, 2.8, signRectUV(2, false), [1, 0.9, 0.85], 3, rng() * 10, 1.9);
  } else {
    const z = z0 + 30;
    boardsB.facing(centerX(z), 7.9, z, 9.0, 3.0, signRectUV(4, false), [1, 1, 1], 1, rng() * 10, 1.8);
  }
  // finish portal side if entering tunnel
  if (z0 <= 4090 && z1 > 4090) {
    // portal frame facade
    const z = 4088;
    const cx = centerX(z);
    for (const sx of [-1, 1]) {
      propsB.box(cx + sx * 11.8, 6.0, z - 0.5, 8.0, 12, 2.2, [0.04, 0.035, 0.05], 0, 0.3);
      propsB.box(cx + sx * 9.2, 5.5, z - 1.65, 0.4, 11, 0.2, accA, 2.8, 0);
    }
    propsB.box(cx, 11.8, z - 0.5, 32, 5.0, 2.2, [0.04, 0.035, 0.05], 0, 0.3);
    propsB.box(cx, 9.2, z - 1.65, 26, 0.35, 0.2, accB, 3.0, 0);
    signsB.blade(cx, 12.0, z - 1.9, 9.0, 4.5, signRectUV(6, false), [1, 1, 1], 2.0);
    signsB.blade(cx - 10.2, 10.0, z - 1.9, 2.9, 5.8, signRectUV(9, true), [1, 1, 1], 1.9);
    signsB.blade(cx + 10.2, 10.0, z - 1.9, 2.9, 5.8, signRectUV(12, true), [1, 1, 1], 1.9);
  }
  // exit portal
  if (z0 <= 5072 && z1 > 5072) {
    const z = 5074;
    const cx = centerX(z);
    for (const sx of [-1, 1]) {
      propsB.box(cx + sx * 11.8, 6.0, z + 0.5, 8.0, 12, 2.2, [0.04, 0.035, 0.05], 0, 0.3);
      propsB.box(cx + sx * 9.2, 5.5, z + 1.65, 0.4, 11, 0.2, accC, 2.8, 0);
    }
    propsB.box(cx, 11.8, z + 0.5, 32, 5.0, 2.2, [0.04, 0.035, 0.05], 0, 0.3);
    signsB.blade(cx, 12.0, z + 1.9, 10, 5, signRectUV(6, false), [1, 1, 1], 2.0);
  }
}

function buildFinishGate(propsB, holoB, signsB, boardsB, accA, accB, z0, z1) {
  const z = FINISH_Z;
  const cx = centerX(z);
  const fz = z - 2; // gate slightly before the line so players ride through
  const gold = [1.0, 0.65, 0.18], red = [1.0, 0.1, 0.16], dark = [0.045, 0.03, 0.035], steel = [0.09, 0.07, 0.06];
  // main pillars
  for (const sx of [-1, 1]) {
    const x = cx + sx * 11.4;
    propsB.box(x, 13.5, fz, 3.6, 27, 4.0, dark, 0, 0.35);
    propsB.box(x - sx * 1.65, 13.5, fz - 1.2, 0.22, 25, 0.22, gold, 3.4, 0);
    propsB.box(x - sx * 1.45, 13.5, fz - 2.02, 0.5, 23, 0.1, red, 2.2, 0);
    // stacked decorative blocks
    for (let k = 0; k < 6; k++) {
      propsB.box(x, 2.2 + k * 4.2, fz - 2.06, 2.6, 0.35, 0.25, k % 2 ? gold : red, 2.6, 0, 0, 0, 0.0);
    }
    // dragon-head finials on top of pillars
    addHoloDragonHead(holoB, x, 28.8, fz, 1.55, red, gold, 2.6, true);
    // flame braziers
    propsB.box(x, 1.1, fz - 1.9, 1.4, 2.2, 1.2, steel, 0, 0.5);
    holoB.sphere(x, 2.9, fz - 1.9, 0.55, 0.9, 0.55, [1.0, 0.35, 0.08], 3.4, 0, 8, 5);
  }
  // top lintel / giant beam
  propsB.box(cx, 25.6, fz, 27.5, 3.6, 4.2, dark, 0, 0.35);
  propsB.box(cx, 23.6, fz - 2.15, 26.5, 0.35, 0.18, gold, 3.4, 0);
  propsB.box(cx, 27.6, fz - 2.15, 26.5, 0.45, 0.18, red, 2.8, 0);
  // upper crown arcs & holo rings
  addHoloRing(holoB, cx, 26, fz - 2.4, 14.5, 0.32, gold, 2.8, 44);
  addHoloRing(holoB, cx, 26, fz - 2.5, 11.0, 0.22, red, 2.4, 40);
  addHoloRing(holoB, cx, 26, fz - 2.6, 7.6, 0.16, gold, 2.2, 36);
  // giant FINISH screen on the lintel
  boardsB.facing(cx, 25.6, fz - 2.24, 22.0, 3.3, signRectUV(4, false), [1.08, 1.0, 0.95], 1, 4.2, 2.1);
  // hanging vertical banners
  for (const sx of [-1, 1]) {
    signsB.blade(cx + sx * 6.6, 18.6, fz - 2.0, 3.6, 7.2, signRectUV(sx < 0 ? 12 : 9, true), [1, 1, 1], 1.9);
  }
  // glowing gate floor strips
  for (const lat of [-7.2, 7.2]) {
    const p = roadPos(z, lat);
    // (kept in props for simplicity; they sit above road)
  }
}

// Koi hologram (built once, cached in WORLD_SHARED.koi across map switches).
function buildKoiMesh(gl) {
  // ---- giant KOI in Holo Axis ----
  const kb = new MeshBuilder();
  const kc1 = [1.0, 0.28, 0.55], kc2 = [1.0, 0.72, 0.25], kc3 = [0.3, 0.85, 1.0];
  // body along +z? Use +x as forward axis for easier animation? We'll orient with model yaw; build along +z.
  kb.sphere(0, 0, 0, 2.6, 3.4, 8.5, kc1, 1.9, 0, 14, 9);
  kb.sphere(0, 0.8, 4.0, 1.9, 2.4, 4.2, kc2, 1.75, 0, 12, 8);
  kb.sphere(0, -0.4, -5.0, 1.2, 1.8, 3.2, kc1, 1.65, 0, 10, 7);
  // tail fins (two flat fan boxes)
  for (const sy of [-1, 1]) {
    kb.box(0, sy * 2.6, -9.5, 0.25, 4.2, 5.2, kc2, 2.4, 0, sy * 0.55, 0, 0.15 * sy);
    kb.box(0, sy * 4.0, -11.5, 0.18, 3.0, 3.4, kc3, 2.2, 0, sy * 0.9, 0, 0);
  }
  // pectoral fins
  for (const sx of [-1, 1]) {
    kb.box(sx * 3.6, -1.8, 1.0, 4.4, 0.22, 2.8, kc2, 2.2, 0, 0.15, sx * 0.35, sx * -0.35);
    kb.sphere(sx * 1.9, 0.7, 4.4, 0.35, 0.35, 0.35, kc3, 2.8, 0, 6, 4);
  }
  // dorsal fin
  kb.box(0, 3.5, -1.0, 0.22, 2.6, 5.0, kc2, 2.2, 0, 0.25, 0, 0);
  // scale ridges (rings along body)
  for (let i = -5; i <= 5; i++) {
    kb.torus(0, 0, i * 1.25, 3.2 - Math.abs(i) * 0.15, 0.1, 'z', mixc(kc1, kc3, 0.5 + i * 0.08), 1.9, 0, 18, 4);
  }
  return { mesh: kb.build(gl), data: [] };
}

const _NEON_DRAGON1_A = [0.12, 0.85, 1.0], _NEON_DRAGON1_B = [1.0, 0.16, 0.62];
const _NEON_DRAGON2_A = [1.0, 0.16, 0.12], _NEON_DRAGON2_B = [1.0, 0.72, 0.2];
const _NEON_DRAGON3_A = [1.0, 0.25, 0.08], _NEON_DRAGON3_B = [0.15, 0.85, 1.0];
function _neonDragon1Lat(z) { return 12.5 * Math.sin(z * 0.024 + 0.8); }
function _neonDragon1Y(z) { return baseElev(z) + 26 + 7.0 * Math.sin(z * 0.019 + 0.4); }

// Builds the neon map's per-chunk extra holograms (sky/finale/tunnel dragons +
// dragon heads) so streaming chunks carries every landmark with it.
function buildChunkExtraHolo(gl, ch) {
  const kind = ch.kind;
  const z0 = ch.z0, z1 = ch.z1;
  const addExtra = (mesh, k) => {
    if (!ch.extraHolo) ch.extraHolo = [];
    ch.extraHolo.push({ mesh, kind: k });
  };
  // ---- sky dragon along Holo Axis (built in world coords per chunk) ----
  if (kind === 'axis') {
    const hb = new MeshBuilder();
    const za = Math.max(z0, 2820), zb = Math.min(z1, 4040);
    if (zb > za) {
      addHoloDragonPath(hb, za, zb, { step: 6, radius: 1.35, latFn: _neonDragon1Lat, yFn: _neonDragon1Y, colorA: _NEON_DRAGON1_A, colorB: _NEON_DRAGON1_B, emis: 2.6, head: false, offsetFollow: 0 });
    }
    if (!hb.empty) addExtra(hb.build(gl), 'dragon1');
  }
  // ---- finish dragon (red/gold) wrapping tower and gate ----
  if (kind === 'finale') {
    const hb = new MeshBuilder();
    const za = Math.max(z0, 5330), zb = Math.min(z1, FINISH_Z - 8);
    if (zb > za) {
      const path2 = (z, t) => 13.5 * Math.sin((z - 5240) * 0.024) + 1.5 * Math.sin(z * 0.06);
      const y2 = (z, t) => 16 + 9.0 * Math.sin((z - 5240) * 0.017) + 3.0 * Math.cos(z * 0.03);
      addHoloDragonPath(hb, za, zb, { step: 6, radius: 1.9, latFn: path2, yFn: y2, colorA: _NEON_DRAGON2_A, colorB: _NEON_DRAGON2_B, emis: 2.7, head: false, offsetFollow: 2.0 });
    }
    if (!hb.empty) addExtra(hb.build(gl), 'dragon2');
  }
  // ---- tunnel ceiling dragon ----
  if (kind === 'tunnel') {
    const hb = new MeshBuilder();
    const za = Math.max(z0, 4110), zb = Math.min(z1, 5060);
    if (zb > za) {
      const latFn = (z) => 5.4 * Math.sin(z * 0.045);
      const yFn = (z) => 7.6 + 0.5 * Math.cos(z * 0.05);
      addHoloDragonPath(hb, za, zb, { step: 2.4, radius: 0.4, latFn, yFn, colorA: _NEON_DRAGON3_A, colorB: _NEON_DRAGON3_B, emis: 2.3, fins: true, legs: false, offsetFollow: 1.2 });
      addExtra(hb.build(gl), 'tunnelDragon');
    }
  }
  // dragon heads for axis & finale placed in their ending chunks
  if (ch.index === _chunkForZ(4056)) {
    const hb = new MeshBuilder();
    const zHead = 4056;
    const lat = _neonDragon1Lat(zHead);
    addHoloDragonHead(hb, centerX(zHead) - lat, _neonDragon1Y(zHead), zHead, 2.3, _NEON_DRAGON1_A, _NEON_DRAGON1_B, 2.8);
    addExtra(hb.build(gl), 'dragon1head');
  }
  if (ch.index === _chunkForZ(FINISH_Z + 2)) {
    const hb = new MeshBuilder();
    // heroic dragon head hovering over the finish gate
    addHoloDragonHead(hb, centerX(FINISH_Z), 32.8, FINISH_Z - 4.5, 2.8, _NEON_DRAGON2_A, _NEON_DRAGON2_B, 3.0, true);
    addExtra(hb.build(gl), 'dragon2head');
  }
}

function buildTrainCar(gl) {
  // One sleek maglev car, forward +z. Actual colors set per car; slightly different accent.
  const mb = new MeshBuilder();
  const body = [0.12, 0.14, 0.2], bodyHi = [0.3, 0.35, 0.45], glass = [0.02, 0.03, 0.05], cyan = [0.15, 0.85, 1.0], pink = [1.0, 0.18, 0.55];
  // main hull (long box with slanted roof boxes)
  mb.box(0, 1.25, 0, 3.4, 2.1, 18.0, body, 0.02, 0.85);
  mb.box(0, 2.1, -0.5, 2.9, 0.9, 17.0, bodyHi, 0, 0.9);
  mb.box(0, 2.65, -1.0, 2.2, 0.4, 15.5, body, 0, 0.9);
  // nose wedge (front +z)
  mb.box(0, 1.2, 9.4, 3.0, 1.5, 2.4, bodyHi, 0, 0.9, 0.16, 0, 0);
  mb.box(0, 0.85, 10.6, 2.3, 0.55, 1.4, body, 0, 0.8);
  // window bands on both sides (emissive strips + individual windows)
  for (const sx of [-1, 1]) {
    mb.box(sx * 1.72, 1.55, 0, 0.06, 0.55, 16.4, [0.25, 0.75, 1.0], 1.9, 0);
    mb.box(sx * 1.75, 0.72, 0, 0.07, 0.16, 17.2, sx > 0 ? cyan : pink, 3.2, 0);
    mb.box(sx * 1.74, 2.35, -0.5, 0.06, 0.1, 15.5, [1, 0.85, 0.6], 2.6, 0);
    // door seams
    for (let k = -2; k <= 2; k++) mb.box(sx * 1.735, 1.25, k * 3.3 + 0.4, 0.04, 1.9, 0.08, glass, 0, 0.5);
  }
  // roof lights / pantograph-like fins
  mb.box(0, 2.95, 3.0, 0.18, 0.5, 4.5, pink, 2.5, 0);
  mb.box(0, 2.95, -5.0, 2.6, 0.12, 4.0, steelDark(0.2), 0, 0.5);
  // undercarriage glow
  mb.box(0, 0.18, 0, 2.4, 0.2, 15.5, cyan, 2.8, 0);
  for (let k = -2; k <= 2; k++) mb.box(0, 0.3, k * 3.4, 2.8, 0.28, 1.2, [0.03, 0.035, 0.06], 0, 0.4);
  // headlights
  mb.box(-0.9, 1.05, 11.15, 0.6, 0.22, 0.1, [0.9, 0.97, 1.0], 5.0, 0);
  mb.box(0.9, 1.05, 11.15, 0.6, 0.22, 0.1, [0.9, 0.97, 1.0], 5.0, 0);
  return mb.build(gl);
}
function steelDark(k = 1) { return [0.07 * k, 0.075 * k, 0.095 * k]; }

function buildPickupMeshes(gl) {
  // medkit: glowing green cross in a diamond frame
  {
    const mb = new MeshBuilder();
    const c = [0.25, 1.0, 0.65], c2 = [0.65, 1.0, 0.85];
    mb.box(0, 0, 0, 0.55, 0.2, 0.2, c, 3.2, 0.2);
    mb.box(0, 0, 0, 0.2, 0.2, 0.55, c, 3.2, 0.2);
    mb.box(0, 0, 0, 0.2, 0.55, 0.2, c, 3.2, 0.2);
    mb.torus(0, 0, 0, 0.72, 0.05, 'y', c2, 3.0, 0, 20, 4);
    mb.torus(0, 0, 0, 0.72, 0.05, 'x', c2, 2.4, 0, 20, 4);
    WORLD.pickupMeshes.health = mb.build(gl);
  }
  // nitro: cyan canister / lightning shape
  {
    const mb = new MeshBuilder();
    const c = [0.1, 0.75, 1.0], c2 = [0.8, 0.95, 1.0], c3 = [1.0, 0.45, 0.1];
    mb.cylinder([0, -0.5, 0], [0, 0.45, 0], 0.24, 0.24, c, 3.0, 0.4, 8, true);
    mb.cylinder([0, 0.45, 0], [0, 0.62, 0], 0.12, 0.08, c2, 3.8, 0.4, 8, true);
    mb.box(0, 0, 0, 0.34, 0.34, 0.34, c2, 4.0, 0, 0.6, 0.6, 0.4);
    mb.torus(0, -0.15, 0, 0.36, 0.045, 'y', c3, 3.2, 0, 16, 4);
    mb.torus(0, 0.2, 0, 0.36, 0.045, 'y', c2, 3.0, 0, 16, 4);
    WORLD.pickupMeshes.nitro = mb.build(gl);
  }
  // shield: sky-cyan octahedral energy core inside hexagonal / tilted force-field rings
  {
    const mb = new MeshBuilder();
    const c = [0.25, 0.72, 1.0], c2 = [0.75, 0.96, 1.0];
    mb.cylinder([0, 0.62, 0], [0, 0, 0], 0.0, 0.44, c, 3.4, 0.35, 6, false);
    mb.cylinder([0, 0, 0], [0, -0.62, 0], 0.44, 0.0, c, 3.4, 0.35, 6, false);
    mb.sphere(0, 0, 0, 0.3, 0.3, 0.3, c2, 4.4, 0.1, 8, 4);
    mb.torus(0, 0, 0, 0.58, 0.06, 'y', c2, 3.6, 0.15, 6, 4);
    mb.torus(0, 0, 0, 0.74, 0.05, 'x', c, 3.2, 0.15, 20, 4);
    mb.torus(0, 0, 0, 0.74, 0.05, 'z', c2, 3.0, 0.15, 20, 4);
    WORLD.pickupMeshes.shield = mb.build(gl);
  }
  // helper: cyber-alloy baseball bat oriented along +Y from y0 to y0 + len
  const addCyberBat = (mb, y0, len, rScale = 1.0) => {
    const s = len / 1.36;
    const y = t => y0 + t * len;
    const r = v => v * rScale * s;
    const gripCol = [0.045, 0.048, 0.062];
    const gripWrap = [0.38, 0.07, 0.25];
    const alloyDark = [0.12, 0.14, 0.19];
    const alloyMid = [0.25, 0.29, 0.38];
    const alloyHi = [0.43, 0.49, 0.62];
    const neon = [0.95, 0.20, 0.58];
    const neonHi = [1.0, 0.60, 0.84];
    // pommel knob + subtle neon collar
    mb.sphere(0, y(0.012), 0, r(0.068), r(0.042), r(0.068), alloyDark, 0.04, 0.9, 10, 5);
    mb.torus(0, y(0.048), 0, r(0.058), r(0.011), 'y', neon, 1.9, 0.25, 12, 4);
    // wrapped slim rubber handle grip
    mb.cylinder([0, y(0.035), 0], [0, y(0.30), 0], r(0.034), r(0.040), gripCol, 0, 0.18, 10, true);
    for (let k = 0; k < 3; k++) {
      mb.torus(0, y(0.10 + k * 0.07), 0, r(0.041), r(0.0085), 'y', gripWrap, 0.55, 0.2, 12, 4);
    }
    // alloy handle collar with neon ring
    mb.cylinder([0, y(0.29), 0], [0, y(0.325), 0], r(0.048), r(0.054), alloyDark, 0.03, 0.95, 12, true);
    mb.torus(0, y(0.307), 0, r(0.055), r(0.013), 'y', neon, 2.0, 0.2, 14, 4);
    // tapered alloy throat
    mb.cylinder([0, y(0.32), 0], [0, y(0.56), 0], r(0.046), r(0.086), alloyMid, 0.03, 0.95, 12, false);
    // thick metallic baseball bat barrel
    mb.cylinder([0, y(0.55), 0], [0, y(0.92), 0], r(0.093), r(0.100), alloyHi, 0.03, 0.98, 14, true);
    // glowing cyber-alloy rings at throat and crown of barrel
    mb.torus(0, y(0.575), 0, r(0.095), r(0.010), 'y', neon, 1.5, 0.25, 16, 4);
    mb.torus(0, y(0.895), 0, r(0.101), r(0.010), 'y', neon, 1.6, 0.25, 16, 4);
    // longitudinal energy vents around the barrel (cyber-alloy detail)
    const ventOff = r(0.096), ventH = len * 0.17, ventW = r(0.028), ventT = r(0.012);
    mb.box(ventOff, y(0.735), 0, ventT, ventH, ventW, neonHi, 0.9, 0.2);
    mb.box(-ventOff, y(0.735), 0, ventT, ventH, ventW, neonHi, 0.9, 0.2);
    mb.box(0, y(0.735), ventOff, ventW, ventH, ventT, neonHi, 0.9, 0.2);
    mb.box(0, y(0.735), -ventOff, ventW, ventH, ventT, neonHi, 0.9, 0.2);
    // rounded alloy barrel endcap + neon core
    mb.sphere(0, y(0.925), 0, r(0.102), r(0.072), r(0.102), alloyHi, 0.02, 0.98, 12, 6);
    mb.torus(0, y(0.965), 0, r(0.078), r(0.008), 'y', neon, 1.5, 0.25, 14, 4);
    mb.sphere(0, y(0.992), 0, r(0.044), r(0.026), r(0.044), neonHi, 1.8, 0.1, 8, 4);
  };
  // weapon pickup: glowing cyber-alloy baseball bat + orbital neon ring
  {
    const mb = new MeshBuilder();
    const c = [1.0, 0.24, 0.64], c2 = [1.0, 0.74, 0.90];
    addCyberBat(mb, -0.74, 1.48, 1.45);
    mb.torus(0, 0.02, 0, 0.58, 0.028, 'y', c, 1.5, 0.15, 20, 4);
    mb.torus(0, 0.02, 0, 0.58, 0.022, 'x', c2, 1.25, 0.15, 20, 4);
    WORLD.pickupMeshes.weapon = mb.build(gl);
  }
  // standalone held baseball bat mesh (grip centered at origin, barrel along +Y)
  {
    const mb = new MeshBuilder();
    addCyberBat(mb, -0.22, 1.38, 1.12);
    WORLD.batMesh = mb.build(gl);
  }
  // ram: bold orange-gold wedge / chevron bumper armour + twin flame rings
  {
    const mb = new MeshBuilder();
    const c = [1.0, 0.58, 0.12], c2 = [1.0, 0.9, 0.45];
    mb.box(0, -0.06, 0.1, 1.22, 0.32, 0.72, c, 3.0, 0.5);
    mb.box(0, 0.14, 0.28, 0.86, 0.18, 0.42, c2, 3.8, 0.35, -0.28, 0, 0);
    mb.box(-0.34, 0.04, 0.42, 0.42, 0.3, 0.9, c, 3.4, 0.45, 0, -0.5, 0);
    mb.box(0.34, 0.04, 0.42, 0.42, 0.3, 0.9, c, 3.4, 0.45, 0, 0.5, 0);
    mb.box(-0.3, -0.16, -0.32, 0.3, 0.26, 0.5, c2, 3.2, 0.4, 0, 0.55, 0);
    mb.box(0.3, -0.16, -0.32, 0.3, 0.26, 0.5, c2, 3.2, 0.4, 0, -0.55, 0);
    mb.sphere(0, 0.12, 0, 0.26, 0.26, 0.26, c2, 4.4, 0.1, 8, 5);
    mb.torus(0, 0, 0, 0.66, 0.06, 'y', c2, 3.6, 0.1, 20, 4);
    mb.torus(0, 0, 0, 0.8, 0.05, 'x', c, 3.4, 0.1, 20, 4);
    WORLD.pickupMeshes.ram = mb.build(gl);
  }
  // emp: electric violet-white Tesla coil core + dual concentric pulse rings
  {
    const mb = new MeshBuilder();
    const c = [0.72, 0.35, 1.0], c2 = [0.92, 0.82, 1.0];
    mb.cylinder([0, -0.66, 0], [0, -0.46, 0], 0.3, 0.26, c, 3.2, 0.5, 10, true);
    mb.cylinder([0, -0.46, 0], [0, 0.02, 0], 0.16, 0.14, c, 3.6, 0.4, 10, true);
    mb.torus(0, -0.2, 0, 0.28, 0.05, 'y', c2, 3.8, 0.2, 16, 4);
    mb.torus(0, 0.0, 0, 0.22, 0.05, 'y', c2, 3.8, 0.2, 16, 4);
    mb.cylinder([0, 0.02, 0], [0, 0.36, 0], 0.1, 0.08, c2, 4.2, 0.2, 8, true);
    mb.sphere(0, 0.52, 0, 0.24, 0.24, 0.24, c2, 4.8, 0.1, 10, 6);
    mb.box(0, 0.52, 0, 0.06, 0.5, 0.06, c, 5.2, 0, 0, 0, 0.6);
    mb.box(0, 0.52, 0, 0.06, 0.5, 0.06, c, 5.2, 0, 0, 0, -0.6);
    mb.torus(0, 0.15, 0, 0.6, 0.055, 'y', c, 3.6, 0.15, 24, 4);
    mb.torus(0, 0.15, 0, 0.86, 0.045, 'y', c2, 3.4, 0.15, 24, 4);
    mb.torus(0, 0, 0, 0.74, 0.045, 'x', c2, 3.2, 0.15, 20, 4);
    WORLD.pickupMeshes.emp = mb.build(gl);
  }
  // lightning: jagged vertical 3-segment Z-bolt in neon purple with a white-lavender core,
  // framed by twin angled energy halos (distinct silhouette from EMP's Tesla coil)
  {
    const mb = new MeshBuilder();
    const outer = [0.76, 0.22, 1.0], core = [0.96, 0.88, 1.0];
    const halo = [0.64, 0.18, 1.0], haloHi = [0.92, 0.78, 1.0];
    const pts = [
      [0.34, 0.94, 0.12],
      [-0.36, 0.30, -0.14],
      [0.32, -0.06, 0.12],
      [-0.28, -0.94, -0.10],
    ];
    const radii = [0.18, 0.15, 0.13];
    for (let i = 0; i < 3; i++) {
      const a = pts[i], b = pts[i + 1], r = radii[i];
      mb.cylinder(a, b, r, r * 0.78, outer, i === 1 ? 4.9 : 4.5, 0.15, 6, true);
      mb.cylinder(a, b, r * 0.40, r * 0.34, core, 5.2, 0, 6, true);
      mb.sphere(b[0], b[1], b[2], r * 0.86, r * 0.86, r * 0.86, i === 1 ? core : outer, i === 1 ? 5.0 : 4.6, 0.1, 7, 4);
    }
    mb.sphere(pts[0][0], pts[0][1] + 0.04, pts[0][2], 0.16, 0.16, 0.16, core, 5.2, 0, 7, 4);
    mb.sphere(pts[3][0], pts[3][1] - 0.04, pts[3][2], 0.14, 0.14, 0.14, outer, 4.8, 0, 7, 4);
    // crisp tilted boxes at the Z-kinks catch the light on bright maps
    mb.box(pts[1][0] - 0.05, pts[1][1] + 0.03, pts[1][2], 0.30, 0.17, 0.17, outer, 4.4, 0.1, 0, 0, 0.55);
    mb.box(pts[1][0] - 0.04, pts[1][1] + 0.03, pts[1][2], 0.16, 0.08, 0.16, core, 5.0, 0, 0, 0, 0.55);
    mb.box(pts[2][0] + 0.05, pts[2][1] - 0.03, pts[2][2], 0.26, 0.16, 0.16, outer, 4.4, 0.1, 0, 0, -0.55);
    mb.box(pts[2][0] + 0.04, pts[2][1] - 0.03, pts[2][2], 0.14, 0.07, 0.14, core, 5.0, 0, 0, 0, -0.55);
    // twin angled energy rings/halos flanking the Z-bolt
    for (const s of [-1, 1]) {
      mb.torus(s * 0.78, 0, s * 0.10, 0.47, 0.052, 'x', haloHi, 4.7, 0.15, 20, 4);
      mb.torus(s * 0.72, 0, -s * 0.04, 0.35, 0.034, 'x', halo, 4.3, 0.15, 16, 4);
    }
    WORLD.pickupMeshes.lightning = mb.build(gl);
  }
}

// ---------------------------------------------------------------------------
// Traffic + pickups + hazards definitions (static world data for gameplay)
// ---------------------------------------------------------------------------
const TRAFFIC_DEFS = [];
const PICKUP_DEFS = [];
const HAZARD_DEFS = [];
const PICKUP_TYPES = ['health', 'nitro', 'shield', 'weapon', 'ram', 'emp', 'lightning'];
const DEFAULT_PICKUP_WEIGHTS = { health: 0.21, nitro: 0.24, shield: 0.16, weapon: 0.14, ram: 0.11, emp: 0.10, lightning: 0.04 };
function resolvePickupWeights(o) {
  const w = {};
  if (o.pickupWeights && typeof o.pickupWeights === 'object') {
    let total = 0;
    for (const t of PICKUP_TYPES) {
      const v = Number(o.pickupWeights[t]);
      w[t] = Number.isFinite(v) && v > 0 ? v : (o.pickupWeights[t] == null ? DEFAULT_PICKUP_WEIGHTS[t] : 0);
      total += w[t];
    }
    if (total > 0) return w;
  }
  if (o.pickupNitroShare != null) {
    // Legacy maps tune only nitro/health; keep the 7-type pool and rebalance the health+nitro mass.
    const share = clamp(Number(o.pickupNitroShare) || 0, 0, 1);
    const mass = DEFAULT_PICKUP_WEIGHTS.health + DEFAULT_PICKUP_WEIGHTS.nitro;
    for (const t of PICKUP_TYPES) w[t] = DEFAULT_PICKUP_WEIGHTS[t];
    w.nitro = mass * share;
    w.health = mass * (1 - share);
    return w;
  }
  for (const t of PICKUP_TYPES) w[t] = DEFAULT_PICKUP_WEIGHTS[t];
  return w;
}
function sampleWeightedTypes(rng, weights, count) {
  const remaining = PICKUP_TYPES.slice();
  const out = [];
  for (let n = 0; n < count && remaining.length; n++) {
    let total = 0;
    for (const t of remaining) total += weights[t] || 0;
    let idx = remaining.length - 1;
    if (total > 0) {
      let roll = rng() * total;
      for (let i = 0; i < remaining.length; i++) {
        roll -= weights[remaining[i]] || 0;
        if (roll < 0) { idx = i; break; }
      }
    } else {
      idx = Math.min(remaining.length - 1, Math.floor(rng() * remaining.length));
    }
    out.push(remaining.splice(idx, 1)[0]);
  }
  return out;
}
function sampleLanes(rng, k) {
  const lanes = [];
  for (let i = 0; i < LANE_X.length; i++) lanes.push(i);
  for (let i = lanes.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = lanes[i]; lanes[i] = lanes[j]; lanes[j] = tmp;
  }
  return lanes.slice(0, Math.min(k, lanes.length));
}
function initTrackObjects() {
  TRAFFIC_DEFS.length = 0;
  PICKUP_DEFS.length = 0;
  HAZARD_DEFS.length = 0;
  const o = currentMap().objects || {};
  const rng = mulberry32(o.seed ?? 777001);
  // traffic cars spread along the track (clear of the starting grid), moving slowly in lanes
  const count = o.trafficCount ?? 95;
  const trafficEndMargin = o.trafficEndMargin ?? 190;
  for (let i = 0; i < count; i++) {
    const start = o.trafficStart ?? 140;
    const z = start + i * ((TRACK_LEN - trafficEndMargin) / count) + randRange(rng, -11, 11);
    const lane = Math.floor(rng() * 4);
    let type;
    if (o.trafficMix) {
      const roll = rng(), cut1 = o.trafficMix[0] || 0, cut2 = cut1 + (o.trafficMix[1] || 0);
      type = roll < cut1 ? 0 : (roll < cut2 ? 1 : 2);
    } else {
      type = rng() < 0.55 ? 0 : (rng() < 0.7 ? 1 : 2);
    }
    const speedRange = o.trafficSpeeds && o.trafficSpeeds[type] || (type === 1 ? [9, 13.5] : [12, 19]);
    const speed = randRange(rng, speedRange[0], speedRange[1]);
    TRAFFIC_DEFS.push({ z, lane, lat: LANE_X[lane] + randRange(rng, -0.25, 0.25), speed, type, colorIdx: Math.floor(rng() * 8), id: i });
  }
  // pickup nodes every pickupGap metres: 2-3 distinct types on distinct lanes, sharing a nodeId
  const pickupWeights = resolvePickupWeights(o);
  const pickupGap = o.pickupGap ?? [205, 265];
  const pickupThreeChance = clamp(Number(o.pickupThreeChance ?? 0.65), 0, 1);
  const laneCount = LANE_X.length;
  const maxK = Math.max(1, Math.min(3, laneCount));
  const minK = Math.max(1, Math.min(2, laneCount));
  let pz = o.pickupStart ?? 240, nodeId = 0;
  let lightningCd = 0;
  while (pz < FINISH_Z - (o.pickupEndMargin ?? 150)) {
    const k = rng() < pickupThreeChance ? maxK : minK;
    const lanes = sampleLanes(rng, k);
    // Purple Lightning node spacing: block it for the 3 nodes after a lightning spawn.
    let nodeWeights = pickupWeights;
    if (lightningCd > 0) nodeWeights = Object.assign({}, pickupWeights, { lightning: 0 });
    const types = sampleWeightedTypes(rng, nodeWeights, k);
    if (types.includes('lightning')) lightningCd = 3;
    else if (lightningCd > 0) lightningCd--;
    for (let j = 0; j < lanes.length && j < types.length; j++) {
      PICKUP_DEFS.push({
        z: pz + randRange(rng, -1.8, 1.8),
        lat: LANE_X[lanes[j]] + randRange(rng, -0.3, 0.3),
        type: types[j],
        taken: false,
        phase: rng() * TAU,
        nodeId,
      });
    }
    pz += randRange(rng, pickupGap[0], pickupGap[1]);
    nodeId++;
  }
  // Guarantee at least one lightning pickup per map even under unlucky RNG.
  if (!PICKUP_DEFS.some(pk => pk.type === 'lightning')) {
    const mid = PICKUP_DEFS[Math.floor(PICKUP_DEFS.length / 2)];
    if (mid) mid.type = 'lightning';
  }
  // hazards in open districts (barricades / sparking barriers), not blocking pickups
  const hazardZones = [];
  let guardN = 0;
  const hazardCount = o.hazardCount ?? 26;
  const hazardStart = o.hazardStart ?? 330;
  const hazardEndMargin = o.hazardEndMargin ?? 230;
  const hazardSkip = o.hazardSkip ?? [[4060, 5130]];
  const guardLimit = Math.max(500, hazardCount * 28);
  while (hazardZones.length < hazardCount && guardN++ < guardLimit) {
    const z = randRange(rng, hazardStart, FINISH_Z - hazardEndMargin);
    if (hazardSkip.some(([a, b]) => z > a && z < b)) continue;
    const lat = pick(rng, LANE_X) + randRange(rng, -0.5, 0.5);
    if (PICKUP_DEFS.some(pk => Math.abs(pk.z - z) < (o.hazardPickupGap ?? 26) && Math.abs(pk.lat - lat) < 4.2)) continue;
    if (hazardZones.some(h => Math.abs(h.z - z) < (o.hazardMinGap ?? 42) && Math.abs(h.lat - lat) < 3.2)) continue;
    hazardZones.push({ z, lat, w: randRange(rng, 2.2, 2.8), type: Math.floor(rng() * 2) });
  }
  hazardZones.sort((a, b) => a.z - b.z);
  HAZARD_DEFS.push(...hazardZones);
  // sort traffic
  TRAFFIC_DEFS.sort((a, b) => a.z - b.z);
  PICKUP_DEFS.sort((a, b) => a.z - b.z);
}
