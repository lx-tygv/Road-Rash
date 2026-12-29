// ==================== render.js ====================
// ============================================================================
// render.js — WebGL2 renderer: shaders, HDR targets, post-processing, particles
// ============================================================================
const R = {
  gl: null, canvas: null, cssW: 1, cssH: 1, dpr: 1, renderScale: 1.0, rw: 1, rh: 1, dw: 1, dh: 1,
  hdr: false, useMSAA: false, msaaSamples: 2, maxSamples: 0, quality: 'high',
  programs: {}, targets: null, quadVAO: null, atlasTex: null,
  fxNoiseTex: null, fxTime: 0,
  stats: { calls: 0, postPasses: 0 },
};
const _WHITE3 = [1, 1, 1];
// Pooled preview component masks: the normal render path and isolated preview
// stages both reuse these arrays so per-frame uniform setup never allocates.
const _PV_MASK_ALL4 = [1, 1, 1, 1];
const _PV_MASK_ZERO4 = [0, 0, 0, 0];
const _PV_MASK_SKY4 = [1, 1, 1, 1];
const _PV_MASK_ROAD4 = [1, 1, 1, 1];
const _PV_MASK_ALL3 = [1, 1, 1];
const _PV_MASK_ZERO3 = [0, 0, 0];
const _PV_MASK_CITY3 = [1, 1, 1];
const _PV_NO_COMPONENTS = [];
// Debug-only preview stage state. Inactive unless the workbench calls
// __game.previewStage(); normal gameplay never enters these paths.
const PREVIEW = {
  enabled: false, layer: '', target: '', background: false, carrier: 'none',
  components: [], context: '', targetSelector: '', contextSelector: '', muted: false,
  plateUrl: '', plateId: '', plateStyle: 'dim', plateTex: null,
  plateLoaded: false, plateLoading: false, plateError: '', plateReqId: 0,
  plateWaiters: [],
  postMode: 'pulse', pulseLoopMs: 2000, pulseT: 0, simFrozen: false, emittersOn: true,
  poseLocked: false, pose: null,
  probeDisabled: [],
};
function previewProbeOff(name) {
  return !!(PREVIEW.probeDisabled && PREVIEW.probeDisabled.includes(name));
}
function previewIsolated(layer) {
  return !!(PREVIEW.enabled && (!layer || PREVIEW.layer === layer));
}
function previewPlateStyleEffective() {
  if (PREVIEW.layer === 'post') return 'raw';
  return PREVIEW.plateStyle === 'raw' || PREVIEW.plateStyle === 'clean' ? PREVIEW.plateStyle : 'dim';
}
function previewPulseEnv(phase) {
  const p = ((phase % 1) + 1) % 1;
  if (p < 0.08) return p / 0.08;
  if (p < 0.16) return 1;
  if (p < 0.50) {
    const t = 1 - (p - 0.16) / 0.34;
    return t * t * (3 - 2 * t);
  }
  return 0;
}
function previewSkyMasks() {
  if (!previewIsolated('env')) return _PV_MASK_ALL4;
  const c = PREVIEW.components || _PV_NO_COMPONENTS;
  const fullSky = c.includes('sky') || c.includes('atmosphere') || c.includes('theme');
  const stars = !previewProbeOff('stars') && (fullSky ? !previewProbeOff('sky') : c.includes('stars'));
  const clouds = !previewProbeOff('clouds') && (fullSky ? !previewProbeOff('sky') : c.includes('clouds'));
  const moon = !previewProbeOff('moon') && (fullSky ? !previewProbeOff('sky') : c.includes('moon'));
  const lightning = !previewProbeOff('lightning') && (fullSky ? !previewProbeOff('sky') : c.includes('lightning'));
  if (!stars && !clouds && !moon && !lightning) return _PV_MASK_ZERO4;
  _PV_MASK_SKY4[0] = stars ? 1 : 0;
  _PV_MASK_SKY4[1] = clouds ? 1 : 0;
  _PV_MASK_SKY4[2] = moon ? 1 : 0;
  _PV_MASK_SKY4[3] = lightning ? 1 : 0;
  return _PV_MASK_SKY4;
}
function previewRoadMasks() {
  if (!previewIsolated('env')) return _PV_MASK_ALL4;
  const c = PREVIEW.components || _PV_NO_COMPONENTS;
  const hasSpec = c.includes('road-puddles') || c.includes('road-lane') || c.includes('road-tunnel') || c.includes('road-finish');
  if (!hasSpec) return _PV_MASK_ALL4;
  _PV_MASK_ROAD4[0] = (c.includes('road-puddles') && !previewProbeOff('road-puddles')) ? 1 : 0;
  _PV_MASK_ROAD4[1] = (c.includes('road-lane') && !previewProbeOff('road-lane')) ? 1 : 0;
  _PV_MASK_ROAD4[2] = (c.includes('road-tunnel') && !previewProbeOff('road-tunnel')) ? 1 : 0;
  _PV_MASK_ROAD4[3] = (c.includes('road-finish') && !previewProbeOff('road-finish')) ? 1 : 0;
  return _PV_MASK_ROAD4;
}
function previewCityMasks() {
  if (!previewIsolated('env')) return _PV_MASK_ALL3;
  const c = PREVIEW.components || _PV_NO_COMPONENTS;
  const hasSpec = c.includes('city-windows') || c.includes('city-shop') || c.includes('city-neon');
  if (!hasSpec) return _PV_MASK_ALL3;
  _PV_MASK_CITY3[0] = (c.includes('city-windows') && !previewProbeOff('city-windows')) ? 1 : 0;
  _PV_MASK_CITY3[1] = (c.includes('city-shop') && !previewProbeOff('city-shop')) ? 1 : 0;
  _PV_MASK_CITY3[2] = (c.includes('city-neon') && !previewProbeOff('city-neon')) ? 1 : 0;
  return _PV_MASK_CITY3;
}
function previewBoardMode() {
  if (!previewIsolated('env')) return -1;
  const c = PREVIEW.components || _PV_NO_COMPONENTS;
  if (previewProbeOff('boards')) return 99;
  if (c.includes('board-glitch')) return previewProbeOff('board-glitch') ? 99 : 0;
  if (c.includes('board-holo')) return previewProbeOff('board-holo') ? 99 : 1;
  if (c.includes('board-warning')) return previewProbeOff('board-warning') ? 99 : 2;
  if (c.includes('board-ring')) return previewProbeOff('board-ring') ? 99 : 3;
  return -1;
}

// ---------------------------------------------------------------------------
// Hot-switchable 3-tier quality system (ultra / high default / fast)
// ---------------------------------------------------------------------------
const QUALITY_STORAGE_KEY = 'baoli_moto_quality_v1';
const QUALITY_PRESETS = {
  ultra: { id: 'ultra', name: '原汁极致', en: 'ULTRA', desc: '4×MSAA · 完整泛光', msaaSamples: 4, bloomLevels: 4, useStreak: true, compositeTaps: 6, perfMode: 0, resScale: 1.0, useHdr: true, viewDist: 560, particleCap: 2600, rainScale: 1.0, lodDist: 145, fxTier: 2, fxDistortCap: 96, fxLightCount: 4, ambientScale: 1.0, secondaryScale: 1.0, bloomThreshold: 1.15, bloomAmt: 0.42, streakAmt: 0.20 },
  high: { id: 'high', name: '高画质', en: 'HIGH', desc: '推荐默认 · 无损加速', msaaSamples: 2, bloomLevels: 3, useStreak: true, compositeTaps: 3, perfMode: 0, resScale: 1.0, useHdr: true, viewDist: 460, particleCap: 1600, rainScale: 0.72, lodDist: 45, fxTier: 1, fxDistortCap: 48, fxLightCount: 2, ambientScale: 0.65, secondaryScale: 0.6, bloomThreshold: 1.15, bloomAmt: 0.42, streakAmt: 0.20 },
  fast: { id: 'fast', name: '极速', en: 'FAST', desc: '关MSAA · 极限帧率', msaaSamples: 0, bloomLevels: 1, useStreak: false, compositeTaps: 1, perfMode: 1, resScale: 0.72, useHdr: false, viewDist: 340, particleCap: 700, rainScale: 0.35, lodDist: 30, fxTier: 0, fxDistortCap: 0, fxLightCount: 0, ambientScale: 0.35, secondaryScale: 0.35, bloomThreshold: 1.15, bloomAmt: 0.42, streakAmt: 0.20 },
};
function loadQualitySelection() {
  try {
    const saved = localStorage.getItem(QUALITY_STORAGE_KEY);
    if (saved && QUALITY_PRESETS[saved]) return saved;
  } catch (e) { /* storage unavailable */ }
  return 'high';
}
function getQualityId() {
  return (R && QUALITY_PRESETS[R.quality]) ? R.quality : 'high';
}
function getQualityPreset(id) {
  return QUALITY_PRESETS[id] || QUALITY_PRESETS[getQualityId()] || QUALITY_PRESETS.high;
}
function setQualityTier(id, opts) {
  if (!QUALITY_PRESETS[id]) return false;
  R.quality = id;
  if (!(opts && opts.persist === false)) {
    try { localStorage.setItem(QUALITY_STORAGE_KEY, id); } catch (e) { /* storage unavailable */ }
  }
  const preset = QUALITY_PRESETS[id];
  R.msaaSamples = preset.msaaSamples > 1 ? Math.min(preset.msaaSamples, R.maxSamples || 0) : 0;
  if (R.gl) {
    buildRenderTargets();
    if (R.programs.particle && PARTS.vao) warmParticlePipelines(R.gl);
    _trimParticlesToCap(preset.particleCap);
  }
  if (typeof uiSyncQuality === 'function') uiSyncQuality();
  return true;
}

function compileShader(gl, type, src, name) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    console.error(`[shader:${name}] compile failed:\n${log}\n${src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n')}`);
    throw new Error(`Shader compile failed (${name}): ${log}`);
  }
  return sh;
}
function makeProgram(gl, name, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc, name + '.vs');
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc, name + '.fs');
  const program = gl.createProgram();
  gl.attachShader(program, vs); gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    console.error(`[shader:${name}] link failed: ${log}`);
    throw new Error(`Program link failed (${name}): ${log}`);
  }
  gl.deleteShader(vs); gl.deleteShader(fs);
  return { name, program, u: {} };
}
function U(p, name) {
  if (!(name in p.u)) p.u[name] = R.gl.getUniformLocation(p.program, name);
  return p.u[name];
}
function u1f(p, n, v) { const l = U(p, n); if (l) R.gl.uniform1f(l, v); }
function u1i(p, n, v) { const l = U(p, n); if (l) R.gl.uniform1i(l, v); }
function u2f(p, n, a, b) { const l = U(p, n); if (l) R.gl.uniform2f(l, a, b); }
function u3f(p, n, v) { const l = U(p, n); if (l) R.gl.uniform3f(l, v[0], v[1], v[2]); }
function u3fv(p, n, v) { const l = U(p, n); if (l) R.gl.uniform3fv(l, v); }
function u1fv(p, n, v) { const l = U(p, n); if (l) R.gl.uniform1fv(l, v); }
function u4f(p, n, a, b, c, d) { const l = U(p, n); if (l) R.gl.uniform4f(l, a, b, c, d); }
function uM4(p, n, m) { const l = U(p, n); if (l) R.gl.uniformMatrix4fv(l, false, m); }

// ---------------------------------------------------------------------------
// GLSL sources
// ---------------------------------------------------------------------------
const GLSL_COMMON_NOISE = `
float hash21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float hash11(float n){ return fract(sin(n*127.1+311.7)*43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash21(i), hash21(i+vec2(1.0,0.0)), u.x), mix(hash21(i+vec2(0.0,1.0)), hash21(i+vec2(1.0,1.0)), u.x), u.y);
}
float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s += a*vnoise(p); p = p*2.03+vec2(17.3,9.1); a*=0.5; } return s; }
float fbm2(vec2 p){ float s=0.5*vnoise(p); p = p*2.03+vec2(17.3,9.1); return (s + 0.25*vnoise(p)) * 1.25; }
// Deterministic three-stage env pulse: pre-dip -> double primary peak -> afterglow.
// Replaces random white flashes for lightning, neon signs, boards and holo.
float envPulse3(float ph){
  float p = fract(ph);
  float pre = 1.0 - smoothstep(0.015, 0.07, p);
  float a = smoothstep(0.10, 0.145, p) * (1.0 - smoothstep(0.145, 0.21, p));
  float b = smoothstep(0.25, 0.295, p) * (1.0 - smoothstep(0.295, 0.36, p));
  float tail = smoothstep(0.34, 0.40, p) * exp(-max(p - 0.40, 0.0) * 7.5) * 0.55;
  return max(a, max(b, tail)) - 0.14 * pre;
}
`;

const VS_SHADOW = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
uniform mat4 uVP;
out vec2 vUV;
void main(){ vUV = aUV; gl_Position = uVP * vec4(aPos, 1.0); }`;
const FS_SHADOW = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 outColor;
uniform float uStrength;
void main(){
  float d = length(vUV);
  float a = (1.0 - smoothstep(0.1, 1.0, d));
  a = a * a * uStrength;
  outColor = vec4(0.0, 0.0, 0.004, a);
}`;

const VS_FULLSCREEN = `#version 300 es
out vec2 vUV;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = p; gl_Position = vec4(p*2.0-1.0, 0.0, 1.0);
}`;

const FS_SKY = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 outColor;
uniform vec3 uCamRight, uCamUp, uCamForward;
uniform float uTanHalfFov, uAspect, uTime, uSkyFlash, uSkyMix, uPerfMode, uPreviewOverlay;
uniform float uEnvStarGain, uEnvCloudGain, uEnvMoonGain;
uniform float uMaskStars, uMaskClouds, uMaskMoon, uMaskLightning;
uniform vec3 uEdgeA, uEdgeB;
uniform vec3 uSkyZen, uSkyHorA, uSkyHorB, uSkyGlowA, uSkyGlowB;
uniform vec3 uSkyCloudDark, uSkyCloudLitA, uSkyCloudLitB, uSkyMoon, uSkyMoonHalo;
${GLSL_COMMON_NOISE}
void main(){
  vec2 ndc = vUV*2.0-1.0;
  vec3 dir = normalize(uCamForward + uCamRight*ndc.x*uAspect*uTanHalfFov + uCamUp*ndc.y*uTanHalfFov);
  float y = dir.y;
  vec3 zen = uSkyZen;
  vec3 hor = mix(uSkyHorA, uSkyHorB, uSkyMix);
  vec3 glow = mix(uSkyGlowA, uSkyGlowB, uSkyMix);
  float hy = max(y, 0.0);
  vec3 col = mix(hor, zen, pow(smoothstep(0.0, 0.62, hy), 0.62));
  col = mix(vec3(0.008,0.005,0.02), col, smoothstep(-0.45,-0.03,y));
  // horizon city glow
  float dome = exp(-hy*11.0);
  col += glow * dome * 0.26;
  col += mix(uEdgeB, uEdgeA, uSkyMix) * exp(-abs(y)*24.0) * 0.20;
  // stars
  vec2 sp = dir.xz / (max(dir.y, 0.05) + 0.35) * 42.0;
  vec2 sid = floor(sp); vec2 sf = fract(sp) - 0.5;
  float sh = hash21(sid);
  float star = step(0.93, sh) * smoothstep(0.12, 0.02, length(sf)) * smoothstep(0.08, 0.42, y);
  vec3 starAdd = vec3(0.72,0.82,1.0) * star * (0.45 + 0.55*sin(uTime*2.2 + sh*60.0)) * 0.9 * uMaskStars * uEnvStarGain;
  col += starAdd;
  // clouds
  vec2 cp = dir.xz / (max(dir.y, 0.0) + 0.2);
  float t = uTime*0.016;
  float n1, n2;
  if (uPerfMode > 0.5) {
    // fast tier: 2-octave cloud FBM + single-octave detail (keeps cloud silhouette)
    n1 = fbm2(cp*0.9 + vec2(t, -t*0.4));
    n2 = vnoise(cp*2.1 - vec2(t*1.6, t*0.3) + n1*1.4);
  } else {
    n1 = fbm(cp*0.9 + vec2(t, -t*0.4));
    n2 = fbm(cp*2.1 - vec2(t*1.6, t*0.3) + n1*1.4);
  }
  float cloud = smoothstep(0.40, 0.85, n1*0.62 + n2*0.56) * smoothstep(-0.03, 0.24, y);
  vec3 cloudDark = uSkyCloudDark;
  vec3 cloudLit = mix(uSkyCloudLitA, uSkyCloudLitB, uSkyMix) * (0.35 + 0.75*n2) * uEnvCloudGain;
  cloudLit += glow * 0.20 * exp(-hy*2.6) * uEnvCloudGain;
  vec3 cloudCol = mix(cloudDark, cloudLit, 0.35 + 0.55*n2);
  col = mix(col, cloudCol, cloud*0.86*uMaskClouds);
  vec3 cloudAdd = cloudCol * cloud * 0.8 * uMaskClouds;
  // moon
  vec3 md = normalize(vec3(0.30,0.34,0.89));
  float mdot = dot(dir, md);
  float disc = smoothstep(0.9986, 0.9992, mdot);
  float halo = pow(max(mdot,0.0), 300.0)*0.55 + pow(max(mdot,0.0), 30.0)*0.12;
  // crescent cutout
  vec3 md2 = normalize(vec3(0.275,0.36,0.89));
  float cut = smoothstep(0.9988, 0.9993, dot(dir, md2));
  vec3 moonAdd = (uSkyMoonHalo * halo * 1.1 * uMaskMoon + uSkyMoon * disc * (1.0-cut*0.82) * 1.15 * uMaskMoon) * uEnvMoonGain;
  col += moonAdd;
  // lightning veins
  if (uSkyFlash > 0.002) {
    vec2 lp = dir.xz/(dir.y+0.25)*3.5 + 11.0;
    float bolt;
    if (uPerfMode > 0.5) {
      // fast tier: one deterministic noise sample instead of the two-hash product
      bolt = pow(vnoise(vec2(lp.x*3.5 + floor(uTime*0.1)*0.17, lp.y*0.6)), 3.0) * 3.2;
    } else {
      bolt = pow(vnoise(vec2(lp.x*3.0, lp.y*0.5)) * vnoise(vec2(lp.x*7.0, lp.y*1.2)), 3.0) * 4.0;
    }
    col += vec3(0.55,0.5,1.0) * uSkyFlash * (0.35 + bolt) * smoothstep(-0.05, 0.3, y) * uMaskLightning;
  }
  if (uPreviewOverlay > 0.5) {
    vec3 overlay = starAdd + cloudAdd + moonAdd;
    if (uSkyFlash > 0.002) {
      vec2 lp2 = dir.xz/(dir.y+0.25)*3.5 + 11.0;
      float bolt2 = pow(vnoise(vec2(lp2.x*3.0, lp2.y*0.5)) * vnoise(vec2(lp2.x*7.0, lp2.y*1.2)), 3.0) * 4.0;
      overlay += vec3(0.55,0.5,1.0) * uSkyFlash * (0.35 + bolt2) * smoothstep(-0.05, 0.3, y) * uMaskLightning;
    }
    overlay += glow * exp(-hy*11.0) * 0.07;
    outColor = vec4(overlay, 1.0);
  } else {
    outColor = vec4(col, 1.0);
  }
}`;

const VS_SCENE = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
layout(location=3) in float aEmis;
layout(location=4) in float aMetal;
uniform mat4 uVP, uModel;
out vec3 vWorld; out vec3 vNormal; out vec3 vColor; out float vEmis; out float vMetal;
void main(){
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorld = wp.xyz;
  vNormal = mat3(uModel) * aNormal;
  vColor = aColor; vEmis = aEmis; vMetal = aMetal;
  gl_Position = uVP * wp;
}`;

let SKY_THEME = null;
const NEON_SKY = {
  zen: [0.006, 0.005, 0.022], horA: [0.26, 0.035, 0.19], horB: [0.025, 0.055, 0.19],
  glowA: [0.72, 0.12, 0.34], glowB: [0.06, 0.30, 0.66],
  cloudDark: [0.016, 0.011, 0.04], cloudLitA: [0.25, 0.055, 0.19], cloudLitB: [0.03, 0.10, 0.24],
  moon: [0.90, 0.93, 1.0], moonHalo: [0.62, 0.72, 1.0],
};

const FS_SCENE = `#version 300 es
precision highp float;
in vec3 vWorld; in vec3 vNormal; in vec3 vColor; in float vEmis; in float vMetal;
out vec4 outColor;
uniform vec3 uCamPos, uTint, uFogColor;
uniform float uFogDensity, uTime, uEmisBoost, uFlash, uAlpha, uEnvPulseHz, uEnvPulseGain;
uniform vec3 uEdgeA, uEdgeB;
uniform vec3 uFxLightPos[4];
uniform vec3 uFxLightCol[4];
uniform float uFxLightRad[4];
uniform int uFxLightCount;
void main(){
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  vec3 base = vColor * uTint * uAlpha;
  vec3 L = normalize(vec3(0.45, 0.85, -0.35));
  float ndl = max(dot(N, L), 0.0);
  // hemisphere ambient tinted by neon city
  vec3 ambTop = vec3(0.10, 0.09, 0.24);
  vec3 ambBot = vec3(0.16, 0.06, 0.16);
  vec3 amb = mix(ambBot, ambTop, N.y*0.5+0.5) * 1.55;
  amb += mix(uEdgeB, uEdgeA, smoothstep(-0.5,0.5,N.x)) * 0.22;
  vec3 lit = base * (amb * 0.86 + vec3(1.0,0.88,0.82) * ndl * 0.95);
  if (uFxLightCount > 0) {
    for (int i = 0; i < 4; i++) {
      if (i >= uFxLightCount) break;
      vec3 Lv = uFxLightPos[i] - vWorld;
      float ld = length(Lv);
      float att = clamp(1.0 - ld / max(uFxLightRad[i], 1e-4), 0.0, 1.0);
      att *= att;
      float lndl = max(dot(N, Lv / max(ld, 1e-4)), 0.0);
      lit += base * uFxLightCol[i] * att * (0.25 + 0.75 * lndl);
    }
  }
  // fake env reflection for metallic / glossy parts
  vec3 Rv = reflect(-V, N);
  vec3 env = mix(vec3(0.36,0.07,0.32), vec3(0.025,0.095,0.28), smoothstep(-0.25,0.75,Rv.y));
  env += uEdgeA * pow(max(Rv.x,0.0), 2.0) * 0.55;
  env += uEdgeB * pow(max(-Rv.x,0.0), 2.0) * 0.55;
  env += vec3(1.0,0.75,0.55) * pow(max(Rv.y,0.0), 14.0) * 0.8;
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N,H),0.0), mix(18.0, 90.0, vMetal));
  float fres = pow(1.0 - max(dot(N,V),0.0), 3.0);
  lit += env * (vMetal * (0.30 + 0.55*fres) + spec * mix(0.06, 1.15, vMetal));
  // rim neon
  float rim = pow(1.0 - max(dot(N,V),0.0), 2.8);
  lit += rim * mix(uEdgeB, uEdgeA, smoothstep(-0.6,0.6,N.x)) * 0.34;
  // emissive (HDR), with shared landmark beat (B-class profile pulseHz)
  float envBeat = 1.0 + (0.86 + 0.14 * sin(vWorld.z * uEnvPulseHz * 0.12 + 0.7) - 1.0) * uEnvPulseGain;
  vec3 emis = vColor * vEmis * uEmisBoost * uAlpha * envBeat;
  vec3 col = lit + emis;
  col += uFlash * (base * 0.6 + vec3(0.08,0.06,0.12));
  float dist = length(uCamPos - vWorld);
  float fog = 1.0 - exp(-dist * uFogDensity);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.96) * (1.0 - clamp(vEmis*0.12, 0.0, 0.7)));
  outColor = vec4(col, 1.0);
}`;

const VS_CITY = `#version 300 es
layout(location=0) in vec3 aWorld;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aLocal;
layout(location=3) in vec3 aSize;
layout(location=4) in vec3 aColor;
layout(location=5) in vec4 aParams;
uniform mat4 uVP;
out vec3 vWorld; out vec3 vLocal;
flat out vec3 vNormal; flat out vec3 vSize; flat out vec3 vColor; flat out vec4 vParams;
void main(){
  vWorld = aWorld; vNormal = aNormal; vLocal = aLocal; vSize = aSize; vColor = aColor; vParams = aParams;
  gl_Position = uVP * vec4(aWorld, 1.0);
}`;

const FS_CITY = `#version 300 es
precision highp float;
in vec3 vWorld; in vec3 vLocal;
flat in vec3 vNormal; flat in vec3 vSize; flat in vec3 vColor; flat in vec4 vParams;
out vec4 outColor;
uniform vec3 uCamPos, uFogColor, uEdgeA, uEdgeB;
uniform float uTime, uFogDensity, uFlash, uPerfMode;
uniform float uMaskWindows, uMaskShop, uMaskNeon;
uniform float uEnvWindowGain, uEnvShopGain, uEnvNeonGain;
${GLSL_COMMON_NOISE}
void main(){
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float H = vSize.y;
  float style = vParams.x; float lit = vParams.y; float seed = vParams.z; float accentId = vParams.w;
  vec3 accent = accentId < 0.5 ? uEdgeA : accentId < 1.5 ? uEdgeB : accentId < 2.5 ? vec3(1.0,0.72,0.25) : vec3(0.62,0.32,1.0);
  vec3 base = vColor;
  float dist0 = length(uCamPos - vWorld);
  float far = smoothstep(140.0, 440.0, dist0);
  vec3 col;
  if (N.y > 0.5) {
    // roof
    float mx = max(abs(vLocal.x), abs(vLocal.z));
    float edge = smoothstep(0.40, 0.485, mx);
    float crown = smoothstep(0.478, 0.5, mx);
    col = base * 0.7 + accent * edge * 0.55 * uMaskNeon + accent * crown * 1.25 * uMaskNeon;
    if (uPerfMode < 0.5) {
      float pn = step(0.55, hash21(floor(vLocal.xz * vec2(vSize.x, vSize.z) * 0.33) + seed));
      col += accent * pn * 0.07 * smoothstep(0.48, 0.2, mx);
      // rooftop strips
      float strip = step(0.9, hash21(vec2(floor(vLocal.x*6.0+seed), 3.0))) * step(abs(vLocal.x), 0.34) * step(abs(vLocal.z), 0.34);
      col += accent * strip * 0.5;
    }
  } else {
    float isX = step(0.5, abs(N.x));
    float u = mix(vLocal.x * vSize.x, vLocal.z * vSize.z, isX);
    float faceW = mix(vSize.x, vSize.z, isX);
    float v = (vLocal.y + 0.5) * H;
    float cellW = mix(2.15, 3.4, fract(seed*0.37));
    float floorH = 3.35;
    vec2 cell = vec2(floor(u/cellW), floor(v/floorH));
    vec2 f = vec2(fract(u/cellW), fract(v/floorH));
    float mx = smoothstep(0.20, 0.27, f.x) * (1.0 - smoothstep(0.76, 0.83, f.x));
    float my = smoothstep(0.26, 0.34, f.y) * (1.0 - smoothstep(0.68, 0.76, f.y));
    float winMask = mx * my;      
    winMask *= 1.0 - far * 0.55;
    if (style > 0.5 && style < 1.5) {
      winMask = smoothstep(0.04, 0.09, f.x) * (1.0 - smoothstep(0.91, 0.96, f.x)) * smoothstep(0.32, 0.4, f.y) * (1.0 - smoothstep(0.66, 0.74, f.y));
      winMask *= 1.0 - far * 0.55;
    }
    // Face id comes from the flat normal so hashed window cells stay bit-stable across the whole face.
    float faceSeed = seed + (N.x > 0.5 ? 17.0 : N.x < -0.5 ? 19.0 : N.z > 0.5 ? 13.0 : 11.0) + (isX > 0.5 ? 3.7 : 5.3);
    float r = hash21(cell + vec2(faceSeed*3.1, faceSeed*7.3));
    float r2 = hash21(cell*1.7 + faceSeed + 11.0);
    float isLit = step(1.0 - lit, r);
    if (style > 0.5 && style < 1.5) {
      float fl = hash21(vec2(cell.y, faceSeed));
      isLit = step(0.52, fl + (r-0.5)*0.35);
    }
    float flick = 0.82 + 0.18*sin(uTime*(1.2+r2*2.0) + r2*40.0);
    if (uPerfMode > 0.5) flick = 0.92;
    vec3 winCol;
    float pickc = r2;
    if (pickc < 0.36) winCol = vec3(1.0,0.72,0.4);
    else if (pickc < 0.6) winCol = vec3(0.32,0.84,1.0);
    else if (pickc < 0.8) winCol = vec3(1.0,0.28,0.66);
    else winCol = vec3(0.8,0.88,1.0);
    winCol = mix(winCol, accent, 0.28) * uEnvWindowGain;
    float bright = 0.30 + 0.74*r2*r2;
    float fres = pow(1.0 - max(dot(N,V),0.0), 3.0);
    vec3 glass = vec3(0.008,0.012,0.032) + accent*0.010;
    vec3 refl = mix(vec3(0.20,0.035,0.18), vec3(0.012,0.055,0.15), 0.5+0.5*N.x);
    vec3 facade = base * (0.70 + 0.28*N.y);
    // vertical architectural ribs & dark floor seams
    float ribs = 0.5;
    if (uPerfMode < 0.5) ribs += 0.5*sin(u*1.35 + seed*2.0);
    facade += base * ribs * 0.35;
    float seam = smoothstep(0.0, 0.06, f.y) * (1.0 - smoothstep(0.94, 1.0, f.y));
    col = mix(facade, glass + refl*fres*0.62 + facade*0.35, winMask*0.88);
    col *= mix(0.5, 1.0, seam);
    col += winCol * winMask * isLit * bright * flick * 0.95 * uMaskWindows;
    // far buildings: soft averaged window glow instead of noisy sub-pixel cells
    float farPulse = 0.86;
    if (uPerfMode < 0.5) farPulse = 0.72 + 0.28*sin(v*0.06 + u*0.025 + seed);
    col += mix(winCol, accent, 0.4) * far * (0.045 + 0.085*lit) * farPulse * uMaskWindows;
    // ground-level shop glow
    if (v < 5.2) {
      float bays = fract(u/4.4 + seed*0.17);
      float bayMask = smoothstep(0.07, 0.14, bays) * (1.0 - smoothstep(0.86, 0.93, bays));
      float shopOn = step(0.22, hash21(vec2(floor(u/4.4 + seed*0.17), seed)));
      vec3 shopCol = mix(vec3(1.0,0.55,0.24), accent, step(0.5, r2));
      col += shopCol * bayMask * shopOn * (1.0 - smoothstep(2.8, 5.2, v)) * 0.62 * uMaskShop * uEnvShopGain;
    }
    // crown band near the top
    float topBand = smoothstep(H - 1.5, H - 1.15, v);
    col += accent * topBand * 1.25 * uMaskNeon * uEnvNeonGain;
    // corner neon strips
    float cornerDist = faceW*0.5 - abs(u);
    float cornerLine = (1.0 - smoothstep(0.10, 0.42, cornerDist));
    if (style < 1.5) col += accent * cornerLine * 0.50 * uMaskNeon;
    else col += accent * cornerLine * 0.22 * uMaskNeon;
    // horizontal floor-line neon for style >= 2
    float bandLine = (1.0 - smoothstep(0.04, 0.12, abs(f.y - 0.94))) * step(1.5, style);
    col += accent * bandLine * 0.28 * uMaskNeon;
    float midBand = (1.0 - smoothstep(0.04, 0.12, abs(fract(v/22.0 + seed*0.3) - 0.5))) * step(2.5, style);
    col += accent * midBand * 0.45 * uMaskNeon;
    // height-based vertical gradient & top highlight
    col += accent * smoothstep(H*0.85, H, v) * 0.14 * uMaskNeon;
  }
  col += uFlash * accent * 0.12;
  float fog = 1.0 - exp(-dist0 * uFogDensity);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.95));
  outColor = vec4(col, 1.0);
}`;

const VS_ROAD = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUV;
uniform mat4 uVP;
out vec3 vWorld; out vec2 vUV;
void main(){ vWorld = aPos; vUV = aUV; gl_Position = uVP * vec4(aPos, 1.0); }`;

const FS_ROAD = `#version 300 es
precision highp float;
in vec3 vWorld; in vec2 vUV;
out vec4 outColor;
uniform vec3 uCamPos, uFogColor, uEdgeA, uEdgeB;
uniform float uTime, uFogDensity, uTunnel, uFinishZ, uStartZ, uFlash, uPerfMode;
uniform float uMaskPuddle, uMaskLane, uMaskTunnel, uMaskFinish;
uniform float uEnvWet, uEnvReflect, uEnvRing;
uniform vec3 uFxLightPos[4];
uniform vec3 uFxLightCol[4];
uniform float uFxLightRad[4];
uniform int uFxLightCount;
${GLSL_COMMON_NOISE}
float lineM(float d, float w, float aa){ return 1.0 - smoothstep(w, w + aa, d); }
void main(){
  float lat = vUV.x, z = vUV.y;
  float ax = abs(lat);
  float aa = max(fwidth(lat) * 1.15, 0.015);
  // asphalt
  float n1 = vnoise(vec2(lat*0.85, z*0.25));
  float n2 = 0.5;
  float grain = 0.5;
  float wetN;
  if (uPerfMode > 0.5) {
    // fast tier: drop secondary micro-noise + grain hash, keep puddle silhouette
    wetN = vnoise(vec2(lat*0.32 + 3.0, z*0.105));
  } else {
    n2 = vnoise(vec2(lat*3.1 + 11.0, z*1.6));
    grain = hash21(floor(vec2(lat*11.0, z*11.0)));
    wetN = fbm(vec2(lat*0.32 + 3.0, z*0.105));
  }
  vec3 asphalt = mix(vec3(0.015,0.016,0.028), vec3(0.05,0.048,0.078), n1*0.62 + n2*0.38);
  asphalt += (grain - 0.5) * 0.014;
  // wet puddles
  float puddle = smoothstep(0.43, 0.68, wetN) * uMaskPuddle;
  float wet = (0.35 + 0.65*puddle) * uMaskPuddle * uEnvWet;
  vec3 col = asphalt * (1.0 - puddle*0.30);
  // sky reflection (Fresnel)
  vec3 V = normalize(uCamPos - vWorld);
  float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.2);
  vec3 skyRef = mix(vec3(0.34,0.09,0.44), vec3(0.06,0.19,0.42), clamp(0.5+0.5*V.x, 0.0, 1.0)) * (0.45 + fres);
  col += skyRef * wet * 0.24 * (0.4 + 0.6*puddle);
  // long neon reflections (fast tier halves the cell/hash budget)
  vec3 refl = vec3(0.0);
  int reflCells = uPerfMode > 0.5 ? 2 : 5;
  for (int k=0; k<5; k++) {
    if (k >= reflCells) break;
    float fk = float(k);
    float cellLen = 9.5 + fk*3.1;
    float zc = floor(z/cellLen + fk*13.7 + 0.5);
    float h = hash21(vec2(zc, fk*7.3 + 1.0));
    float latPos = (hash21(vec2(zc+2.0, fk*3.1+4.0)) - 0.5) * 15.5;
    float wid = 0.35 + hash21(vec2(zc+5.0, fk+2.0)) * 0.95;
    float d = (lat - latPos) / wid;
    float colAt = exp(-d*d*1.7);
    float zphase = fract(z/cellLen + fk*13.7 + 0.5);
    float pulse = smoothstep(0.0, 0.22, zphase) * (1.0 - smoothstep(0.72, 1.0, zphase));
    pulse *= 0.68 + 0.32 * sin(z*0.85 - uTime*1.6 + h*21.0);
    vec3 c = h < 0.28 ? uEdgeA : (h < 0.56 ? uEdgeB : (h < 0.78 ? vec3(1.0,0.62,0.2) : vec3(0.62,0.3,1.0)));
    refl += c * colAt * pulse * (0.22 + 0.34*hash21(vec2(zc+9.0, fk)));
  }
  refl *= 0.70 + 0.30*sin(lat*5.0 + z*1.3 + uTime*2.0) * wetN;
  col += refl * (0.24 + puddle*0.65) * 0.92 * uMaskPuddle * uEnvReflect;
  // rain rings in puddles (fast tier skips the extra per-cell hashes)
  if (uPerfMode < 0.5) {
    vec2 rp = vec2(lat, z) * 1.1;
    vec2 rid = floor(rp); vec2 rf = fract(rp) - 0.5;
    float rh = hash21(rid + 3.0);
    float rt = fract(uTime*0.55 + rh);
    float rdist = length(rf + (vec2(hash21(rid+1.0), hash21(rid+2.0)) - 0.5)*0.34);
    float ring = smoothstep(0.045, 0.0, abs(rdist - rt*0.42)) * (1.0 - rt) * puddle;
    col += vec3(0.3,0.48,0.72) * ring * 0.35 * uEnvRing;
  }
  // lane markings: 4 lanes, separators at -3.6, 0, +3.6
  float dash = step(fract(z/10.0), 0.54);
  float laneDash = (lineM(abs(lat + 3.6), 0.075, aa) + lineM(abs(lat - 3.6), 0.075, aa)) * dash;
  float centerDash = lineM(ax, 0.085, aa) * step(fract(z/6.0 + 0.25), 0.62);
  vec3 markCol = mix(vec3(0.65,0.72,0.8), uEdgeA, 0.25);
  col += markCol * laneDash * 0.52 * uMaskLane;
  col += mix(uEdgeA, vec3(1.0), 0.25) * centerDash * 0.95 * uMaskLane;
  // edge line
  float edgeLine = lineM(abs(ax - 7.05), 0.11, aa);
  col += vec3(0.75,0.78,0.83) * edgeLine * 0.34 * (0.7 + 0.3*dash) * uMaskLane;
  // neon shoulder strips at |lat| 7.95..8.38
  float strip = smoothstep(7.95, 8.06, ax) * (1.0 - smoothstep(8.28, 8.39, ax));
  float sp = 0.78 + 0.22*sin(z*0.35 - uTime*5.0 + lat*1.5);
  col += uEdgeA * strip * 1.55 * sp * uMaskLane;
  col += uEdgeB * strip * 0.32 * (0.5 + 0.5*sin(z*0.9 + uTime*3.0)) * uMaskLane;
  // lane chevrons every 42m
  float az = mod(z, 42.0);
  if (az < 5.2) {
    float laneC = clamp(floor((lat + 7.2)/3.6), 0.0, 3.0)*3.6 - 5.4;
    float lx = lat - laneC;
    float ay = az - 1.0;
    float chev = abs(abs(lx) - (1.35 - ay*0.26));
    float arrow = (1.0 - smoothstep(0.07, 0.21, chev)) * step(0.0, ay) * step(ay, 2.7);
    float gate = step(0.5, fract(laneC*0.27 + 0.2 + floor(z/42.0)*0.31));
    col += uEdgeA * arrow * 0.85 * gate * uMaskLane;
  }
  // tunnel adaptation: hazard edges
  float tunnelM = uTunnel * uMaskTunnel;
  if (tunnelM > 0.01) {
    float hz = step(0.5, fract(z*0.5 + sign(lat)*0.5));
    float edgeBand = smoothstep(7.42, 7.52, ax) * (1.0 - smoothstep(7.95, 8.05, ax));
    vec3 hzCol = mix(uEdgeB, vec3(0.95,0.78,0.18), hz) * edgeBand * 1.5;
    col = mix(col, col*0.8 + hzCol, tunnelM*0.6);
    col += uEdgeB * strip * tunnelM * 1.2 * uMaskLane;
  }
  // finish checker line
  float fz = abs(z - uFinishZ);
  if (fz < 2.3 && uMaskFinish > 0.5) {
    vec2 ck = floor(vec2(lat*0.72, z*0.72));
    float chk = mod(ck.x + ck.y, 2.0);
    float inside = 1.0 - smoothstep(2.0, 2.08, fz);
    vec3 ckCol = mix(vec3(0.025,0.025,0.035), vec3(0.95,0.95,1.0), chk) * 1.45;
    col = mix(col, ckCol, inside);
    col += uEdgeA * (1.0 - smoothstep(0.0, 0.22, abs(fz - 2.14))) * 2.2;
  }
  float sz = abs(z - uStartZ);
  if (sz < 0.4) col += vec3(0.8,0.85,0.9) * (1.0 - smoothstep(0.1, 0.4, sz)) * 1.2 * uMaskFinish;
  if (uFxLightCount > 0) {
    vec3 roadN = vec3(0.0, 1.0, 0.0);
    for (int i = 0; i < 4; i++) {
      if (i >= uFxLightCount) break;
      vec3 Lv = uFxLightPos[i] - vWorld;
      float ld = length(Lv);
      float att = clamp(1.0 - ld / max(uFxLightRad[i], 1e-4), 0.0, 1.0);
      att *= att;
      float lndl = max(dot(roadN, Lv / max(ld, 1e-4)), 0.0);
      col += asphalt * uFxLightCol[i] * att * (0.25 + 0.75 * lndl);
    }
  }
  col += uFlash * 0.1 * (0.3 + 0.7*fres);
  float dist = length(uCamPos - vWorld);
  float fog = 1.0 - exp(-dist * uFogDensity);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.97));
  outColor = vec4(col, 1.0);
}`;

const VS_SIGN = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in vec3 aColor;
layout(location=3) in float aGlow;
uniform mat4 uVP;
out vec3 vWorld; out vec2 vUV; out vec3 vColor; out float vGlow;
void main(){ vWorld = aPos; vUV = aUV; vColor = aColor; vGlow = aGlow; gl_Position = uVP * vec4(aPos, 1.0); }`;

const FS_SIGN = `#version 300 es
precision highp float;
in vec3 vWorld; in vec2 vUV; in vec3 vColor; in float vGlow;
out vec4 outColor;
uniform sampler2D uAtlas;
uniform vec3 uCamPos, uFogColor;
uniform float uTime, uFogDensity, uPerfMode;
uniform float uEnvFlickerDepth, uEnvGlitchRate;
${GLSL_COMMON_NOISE}
void main(){
  vec4 tex = texture(uAtlas, vUV);
  if (tex.a < 0.02) discard;
  float h = hash21(vec2(floor(vWorld.x*0.37 + vWorld.z*0.11), floor(vWorld.y*0.23)));
  float fl = 0.86 + 0.14*sin(uTime*(2.2 + h*6.0) + h*31.0);
  float gp = envPulse3(uTime*(0.12 + h*0.08) + h*13.0 + hash21(vec2(vWorld.z*0.11, vWorld.x*0.37))*5.0);
  float glitch = clamp(abs(gp) * 1.35, 0.0, 1.0);
  if (uPerfMode > 0.5) glitch *= 0.6;
  vec3 col = tex.rgb * vColor * (vGlow * 0.72) * fl * (1.0 - glitch * (0.2 + uEnvFlickerDepth + uEnvGlitchRate * 4.0));
  col *= 0.88 + 0.12*sin(vWorld.y*8.0 - uTime*4.0 + vWorld.x*0.5);
  float dist = length(uCamPos - vWorld);
  float fog = 1.0 - exp(-dist * uFogDensity * 0.55);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.8));
  float alpha = tex.a * (1.0 - clamp(fog, 0.0, 0.85));
  outColor = vec4(col, alpha);
}`;

const VS_BOARD = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in vec4 aRect;
layout(location=3) in vec3 aColor;
layout(location=4) in vec3 aParams;
uniform mat4 uVP;
out vec3 vWorld; out vec2 vUV; out vec4 vRect; out vec3 vColor; out vec3 vParams;
void main(){ vWorld = aPos; vUV = aUV; vRect = aRect; vColor = aColor; vParams = aParams; gl_Position = uVP * vec4(aPos, 1.0); }`;

const FS_BOARD = `#version 300 es
precision highp float;
in vec3 vWorld; in vec2 vUV; in vec4 vRect; in vec3 vColor; in vec3 vParams;
out vec4 outColor;
uniform sampler2D uAtlas;
uniform vec3 uCamPos, uFogColor, uEdgeA, uEdgeB;
uniform float uTime, uFogDensity, uFlash, uModeFilter, uPerfMode;
uniform float uEnvBoardGlitch, uEnvBoardHolo, uEnvBoardWarning, uEnvBoardRing;
${GLSL_COMMON_NOISE}
vec4 sampleTile(vec2 uv, float ca){
  vec2 u1 = vec2(mix(vRect.x, vRect.z, clamp(uv.x + ca, 0.0, 1.0)), mix(vRect.y, vRect.w, uv.y));
  vec2 u2 = vec2(mix(vRect.x, vRect.z, clamp(uv.x - ca, 0.0, 1.0)), mix(vRect.y, vRect.w, uv.y));
  vec2 u0 = vec2(mix(vRect.x, vRect.z, uv.x), mix(vRect.y, vRect.w, uv.y));
  return vec4(texture(uAtlas, u1).r, texture(uAtlas, u0).g, texture(uAtlas, u2).b, texture(uAtlas, u0).a);
}
void main(){
  float mode = vParams.x; float seed = vParams.y; float glow = vParams.z;
  if (uModeFilter >= 0.0 && abs(mode - uModeFilter) > 0.25) discard;
  float t = uTime;
  vec2 uv = vUV;
  // deterministic three-stage pulse slices (no random white flash)
  float bp = envPulse3(t*(0.11 + seed*0.013) + seed*0.271 + fract(vWorld.z*0.013));
  float gl = smoothstep(0.32, 0.78, max(bp, 0.0)) * (0.55 + 0.45*uEnvBoardGlitch);
  if (uPerfMode > 0.5) gl *= 0.55;
  float lineGl = hash21(vec2(floor(uv.y*26.0), floor(t*22.0) + seed));
  if (gl > 0.5 && lineGl > 0.7) uv.x += (hash21(vec2(seed, floor(t*25.0))) - 0.5) * 0.13;
  float ca = 0.0045 + 0.004*sin(t*2.0 + seed);
  vec3 col;
  if (mode < 0.5) {
    vec4 tile = sampleTile(uv, ca);
    vec3 bg = mix(vec3(0.008,0.012,0.05), mix(uEdgeB, uEdgeA, uv.y) * 0.10, 0.5 + 0.5*sin(uv.x*5.0 + t*0.4 + seed));
    col = bg + tile.rgb * tile.a * 1.65;
    col += uEdgeA * 0.12 * smoothstep(0.03, 0.0, abs(fract(uv.y*34.0 - t*0.8) - 0.5));
    // moving bright scan bar
    float bar = fract(uv.y - t*0.22 + seed*0.1);
    col += mix(uEdgeA, vec3(1.0), 0.5) * smoothstep(0.94, 1.0, bar) * 0.35;
    col *= 0.85 + 0.15*uEnvBoardGlitch;
  } else if (mode < 1.5) {
    vec4 tile = sampleTile(uv, ca);
    vec2 p = uv - 0.5;
    float ang = atan(p.y, p.x);
    float rad = length(p);
    vec3 holo = mix(uEdgeA, uEdgeB, 0.5 + 0.5*sin(ang*2.0 + t + seed));
    float rings = smoothstep(0.78, 0.95, sin(rad*32.0 - t*3.0 + seed)) * smoothstep(0.58, 0.22, rad);
    float wy = 0.10*sin(uv.x*15.0 + t*2.0 + seed) + 0.05*sin(uv.x*41.0 - t*3.1);
    float wave = smoothstep(0.032, 0.0, abs(uv.y - (0.14 + wy)));
    vec3 bg = vec3(0.008,0.012,0.045) + holo*0.075;
    col = bg + tile.rgb * tile.a * 1.35 + holo * (rings*0.42 + wave*1.35 + 0.10);
    col += holo * 0.25 * smoothstep(0.025, 0.0, abs(fract(uv.y*44.0 - t*2.0) - 0.5));
    col *= 0.82 + 0.18*uEnvBoardHolo;
  } else if (mode < 2.5) {
    vec2 p = uv;
    float stripe = step(0.5, fract((p.x + p.y)*7.0 + t*0.22));
    vec3 warnA = vec3(1.0,0.72,0.08), warnB = vec3(0.02,0.018,0.028);
    col = mix(warnB, warnA, stripe*0.75) * 0.42;
    vec2 c = p - 0.5;
    float tri = max(abs(c.x)*1.15 + c.y*0.62, -c.y*1.05) - 0.29;
    float triLine = smoothstep(0.032, 0.0, abs(tri));
    float blink = 0.42 + 0.58 * clamp(envPulse3(fract(t*(0.14 + seed*0.02) + seed*0.29)), 0.0, 1.0);
    col *= 0.5 * (0.85 + 0.15*uEnvBoardWarning);
    col += vec3(1.0,0.22,0.08) * triLine * 1.9 * blink;
    float bar = (1.0 - smoothstep(0.028, 0.05, abs(c.x))) * smoothstep(-0.16, -0.10, c.y) * (1.0 - smoothstep(0.06, 0.11, c.y));
    float dot_ = 1.0 - smoothstep(0.036, 0.056, length(c - vec2(0.0, 0.19)));
    col += vec3(1.0,0.92,0.78) * (bar + dot_) * 2.1 * blink;
    col *= 0.86 + 0.14*sin(uv.y*95.0);
    col *= 1.0 + 0.12*sin(uv.x*30.0 + t*3.0);
  } else {
    vec2 p = uv - 0.5; float rad = length(p); float ang = atan(p.y, p.x);
    vec3 c1 = mix(uEdgeA, uEdgeB, 0.5 + 0.5*sin(ang*3.0 - t*0.8 + seed)) * uEnvBoardRing;
    col = vec3(0.008,0.01,0.035);
    float ring1 = smoothstep(0.028, 0.0, abs(rad - 0.30 - 0.03*sin(t*2.0 + seed)));
    float ring2 = smoothstep(0.016, 0.0, abs(rad - 0.385));
    float spokes = smoothstep(0.5, 0.95, sin(ang*24.0 + t*1.4 + seed)) * smoothstep(0.47, 0.3, rad) * smoothstep(0.21, 0.3, rad);
    col += c1 * (ring1*1.7 + ring2*0.9 + spokes*0.55 + 0.12);
    float scan = smoothstep(0.025, 0.0, abs(fract(uv.y*34.0 + t*0.35) - 0.5));
    col += uEdgeA * scan * 0.32;
    // center core
    float core = 1.0 - smoothstep(0.03, 0.12, rad);
    col += mix(c1, vec3(1.0), 0.4) * core * (0.6 + 0.4*sin(t*4.0));
  }
  col *= 0.88 + 0.12*sin(vWorld.y*5.0 - uTime*5.0);
  col *= vColor * glow * 0.68;
  vec2 euv = abs(vUV - 0.5) * 2.0;
  col += mix(uEdgeA, vec3(1.0,1.0,1.0), 0.3) * smoothstep(0.86, 1.0, max(euv.x, euv.y)) * 0.55 * glow;
  float dist = length(uCamPos - vWorld);
  float fog = 1.0 - exp(-dist * uFogDensity * 0.5);
  col = mix(col, uFogColor * 0.85, clamp(fog, 0.0, 0.8));
  col += uFlash * 0.08 * vec3(1.0, 0.9, 0.95);
  outColor = vec4(col, 1.0);
}`;

const VS_HOLO = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
layout(location=3) in float aEmis;
uniform mat4 uVP, uModel;
out vec3 vWorld; out vec3 vNormal; out vec3 vColor; out float vEmis;
void main(){
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorld = wp.xyz; vNormal = mat3(uModel) * aNormal; vColor = aColor; vEmis = aEmis;
  gl_Position = uVP * wp;
}`;

const FS_HOLO = `#version 300 es
precision highp float;
in vec3 vWorld; in vec3 vNormal; in vec3 vColor; in float vEmis;
out vec4 outColor;
uniform vec3 uCamPos, uFogColor;
uniform float uTime, uFogDensity, uHoloBoost, uPerfMode;
uniform float uEnvHoloFresnel, uEnvHoloScan, uEnvHoloPulse, uEnvHoloGlitch;
${GLSL_COMMON_NOISE}
void main(){
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float fres = pow(1.0 - abs(dot(N, V)), 1.5) * uEnvHoloFresnel;
  float scan = (0.58 + 0.42*sin(vWorld.y*2.4 + vWorld.z*0.22 - uTime*5.0)) * uEnvHoloScan;
  float fl = (0.8 + 0.2*sin(uTime*12.0 + vWorld.z*0.13)) * uEnvHoloPulse;
  float hp = envPulse3(uTime*(0.16 + fract(vWorld.z*0.017)*0.09) + fract(vWorld.z*0.013)*9.0);
  float gl = smoothstep(0.35, 0.85, max(hp, 0.0)) * (0.55 + 0.45*uEnvHoloGlitch);
  if (uPerfMode > 0.5) gl *= 0.5;
  vec3 col = vColor * vEmis * uHoloBoost * 0.74 * (0.22 + 0.78*fres) * scan * fl * (1.0 - gl*0.55);
  col += vColor * uHoloBoost * 0.24 * smoothstep(0.92, 1.0, sin(vWorld.y*4.2 + vWorld.z*0.34 - uTime*2.2));
  float dist = length(uCamPos - vWorld);
  col *= exp(-dist * uFogDensity * 0.35);
  outColor = vec4(col, 1.0);
}`;

const VS_PARTICLE = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aVel;
layout(location=2) in vec4 aColor;
layout(location=3) in vec4 aMisc; // sizeX, sizeY, kind, rot
layout(location=4) in vec4 aFx;   // normAge, erosion, disturb, seed
layout(location=5) in vec4 aFx2;  // fresnel, distortion, mode, flow
layout(location=6) in vec3 aJetDir; // world-space exhaust jet direction (0 = legacy camera-derived)
uniform mat4 uVP; uniform vec3 uCamPos, uCamRight, uCamUp, uCamForward;
out vec2 vUV; out vec4 vColor; out float vKind; out vec4 vFx; out vec4 vFx2; out float vAxis; out float vHeavyW;
void main(){
  int ci = gl_VertexID % 6;
  float cx = (ci==1 || ci==4) ? 1.0 : (ci==2 ? 1.0 : -1.0);
  float cy = (ci==2 || ci==4 || ci==5) ? 1.0 : -1.0;
  vec2 corner = vec2(cx, cy);
  float kind = aMisc.z;
  float rot = aMisc.w;
  vec2 uv = corner;
  vec3 wp = aPos;
  float axisView = clamp(1.0 - length(vec2(uCamRight.z, uCamUp.z)), 0.0, 1.0);
  float rearAxis = smoothstep(0.60, 0.92, axisView);
  bool hasJetDir = dot(aJetDir, aJetDir) > 0.25;
  vec3 jetW = hasJetDir ? normalize(aJetDir) : vec3(0.0);
  bool fgKind = (kind > 15.5 && kind < 19.5) || (kind > 21.5 && kind < 22.5);
  if (fgKind) {
    // View-space pull-forward: keep core bursts / strike ring / crescent in front of the
    // rider torso (all within the same single instanced draw call; shards & sparks stay 3D).
    vec3 toCamV = uCamPos - wp;
    float tdV = length(toCamV);
    if (tdV > 1e-3) wp += toCamV * (1.1 / tdV);
  }
  if ((kind > 0.5 && kind < 1.5) || (kind > 12.5 && kind < 13.5) || (kind > 14.5 && kind < 15.5)) {
    // Exhaust-aligned kinds (STREAM 15 and anchored STREAM/ARC with rot<0) extend along the
    // emitted world jet direction (head anchored at the particle), so the plume root stays at
    // the pipe mouth and both exhausts mirror symmetrically. Legacy emitters without a jet
    // direction fall back to the camera-derived rear/side axis.
    // Width stays a camera-facing billboard perpendicular to the projected axis.
    if (kind > 14.5 && kind < 15.5) {
      corner.y += 1.0; // root at particle anchor (uv.y=-1), tail trails backward (0..2*sizeY)
      vec3 dirW = jetW;
      if (!hasJetDir) {
        vec3 hb = normalize(vec3(-uCamForward.x, 0.0, -uCamForward.z));
        vec3 dirRear = normalize(hb + vec3(0.0, -0.055, 0.0));
        vec3 dirSide = normalize(vec3(0.0, -0.045, -1.0));
        dirW = normalize(mix(dirSide, dirRear, rearAxis));
      }
      vec3 rel = wp - uCamPos;
      float depth = max(0.05, dot(rel, uCamForward));
      vec2 pd = vec2(dot(dirW, uCamRight) - (dot(rel, uCamRight) / depth) * dot(dirW, uCamForward),
                      dot(dirW, uCamUp) - (dot(rel, uCamUp) / depth) * dot(dirW, uCamForward));
      float pl = length(pd);
      vec2 wd = pl > 1e-4 ? pd / pl : vec2(0.0, -1.0);
      vec2 side = vec2(-wd.y, wd.x);
      wp += dirW * (corner.y * aMisc.y);
      wp += uCamRight * (side.x * corner.x * aMisc.x) + uCamUp * (side.y * corner.x * aMisc.x);
    } else if (rot < 0.0) {
      corner.y += 1.0; // anchored spark/arc head; needle tail trails backward
      vec3 dirW = jetW;
      if (!hasJetDir) {
        vec3 hb = normalize(vec3(-uCamForward.x, 0.0, -uCamForward.z));
        vec3 dirRear = normalize(hb + vec3(0.0, -0.07, 0.0));
        vec3 dirSide = normalize(vec3(0.0, -0.055, -1.0));
        dirW = normalize(mix(dirSide, dirRear, rearAxis));
      }
      vec3 rel = wp - uCamPos;
      float depth = max(0.05, dot(rel, uCamForward));
      vec2 pd = vec2(dot(dirW, uCamRight) - (dot(rel, uCamRight) / depth) * dot(dirW, uCamForward),
                      dot(dirW, uCamUp) - (dot(rel, uCamUp) / depth) * dot(dirW, uCamForward));
      float pl = length(pd);
      vec2 wd = pl > 1e-4 ? pd / pl : vec2(0.0, -1.0);
      vec2 side = vec2(-wd.y, wd.x);
      float longMul = (kind > 12.5 && kind < 13.5) ? mix(1.0, 0.85, rearAxis) : mix(1.0, 0.78, rearAxis);
      wp += dirW * (corner.y * aMisc.y * longMul);
      wp += uCamRight * (side.x * corner.x * aMisc.x) + uCamUp * (side.y * corner.x * aMisc.x);
    } else {
      // Classic velocity-projected billboard streak for non-exhaust sparks/arcs.
      float rx = dot(aVel, uCamRight), ry = dot(aVel, uCamUp);
      float l = length(vec2(rx, ry));
      vec2 d = l > 1e-4 ? vec2(rx, ry) / l : vec2(0.0, -1.0);
      vec2 st = vec2(-d.y, d.x);
      wp += uCamRight * (d.x * corner.y * aMisc.y + st.x * corner.x * aMisc.x);
      wp += uCamUp * (d.y * corner.y * aMisc.y + st.y * corner.x * aMisc.x);
    }
  } else if (kind > 20.5 && kind < 21.5) {
    // WIND_SPARK: anchored head at particle pos, hard cone tail trails opposite screen velocity
    float rx = dot(aVel, uCamRight), ry = dot(aVel, uCamUp);
    float rl = length(vec2(rx, ry));
    vec2 sd = rl > 1e-4 ? vec2(rx, ry) / rl : vec2(0.0, 1.0);
    vec2 stv = vec2(-sd.y, sd.x);
    float spd = length(aVel);
    float trailLen = aMisc.y * clamp(spd * 0.115, 0.9, 2.8);
    float tt = clamp(corner.y * 0.5 + 0.5, 0.0, 1.0);
    wp += uCamRight * (stv.x * corner.x * aMisc.x) + uCamUp * (stv.y * corner.x * aMisc.x);
    wp += uCamRight * (-sd.x * tt * trailLen) + uCamUp * (-sd.y * tt * trailLen);
  } else if (kind > 21.5 && kind < 22.5) {
    // CONTACT_FLASH: compact contact light elongated along the strike axis (not a round bead);
    // vUV.y +1 points along the force direction so the shader can flare forward.
    vec3 dirW = jetW;
    if (!hasJetDir) {
      vec3 hb = normalize(vec3(-uCamForward.x, 0.0, -uCamForward.z));
      dirW = normalize(hb + vec3(0.0, -0.055, 0.0));
    }
    vec3 rel = wp - uCamPos;
    float depth = max(0.05, dot(rel, uCamForward));
    vec2 pd = vec2(dot(dirW, uCamRight) - (dot(rel, uCamRight) / depth) * dot(dirW, uCamForward),
                    dot(dirW, uCamUp) - (dot(rel, uCamUp) / depth) * dot(dirW, uCamForward));
    float pl = length(pd);
    vec2 wd = pl > 1e-4 ? pd / pl : vec2(1.0, 0.0);
    vec2 side = vec2(-wd.y, wd.x);
    wp += dirW * (corner.y * aMisc.y * 0.80);
    wp += uCamRight * (side.x * corner.x * aMisc.x * 0.52) + uCamUp * (side.y * corner.x * aMisc.x * 0.52);
  } else if (kind > 22.5 && kind < 23.5) {
    // IMPACT_WEDGE: anchored root at hit point, hard wedge extends along strike jet axis
    corner.y += 1.0;
    // R7: heavy strikes extend the outer wedge length +10% on top of the descriptor bump
    // (total +15-20% vs R6) and expand the halo quad +10%; light stays byte-identical.
    float heavyW = smoothstep(0.33, 0.36, aMisc.y);
    vec3 dirW = jetW;
    if (!hasJetDir) {
      vec3 hb = normalize(vec3(-uCamForward.x, 0.0, -uCamForward.z));
      dirW = normalize(hb + vec3(0.0, -0.055, 0.0));
    }
    vec3 rel = wp - uCamPos;
    float depth = max(0.05, dot(rel, uCamForward));
    vec2 pd = vec2(dot(dirW, uCamRight) - (dot(rel, uCamRight) / depth) * dot(dirW, uCamForward),
                    dot(dirW, uCamUp) - (dot(rel, uCamUp) / depth) * dot(dirW, uCamForward));
    float pl = length(pd);
    vec2 wd = pl > 1e-4 ? pd / pl : vec2(0.0, -1.0);
    vec2 side = vec2(-wd.y, wd.x);
    // R6 soft halo: expand the wedge quad 1.45x wide / 1.10x long while remapping vUV so the
    // hard blade keeps its exact R5 world footprint; the padding carries a warm outer glow.
    // R6 soft halo: expand the wedge quad 1.38x wide / 1.08x long in world space, with uv
    // carrying the padded coordinates ([-gw,gw] x [-gh,gh]). The R5 blade shape maps to
    // |uv.x|<=1, st in [0,1] inside this quad; the padding outside carries the warm glow.
    float gw = 1.30 * (1.0 + 0.10 * heavyW), gh = 1.06 * (1.0 + 0.10 * heavyW);
    uv = vec2(corner.x * gw, corner.y * gh);
    wp += dirW * ((uv.y + 1.0) * aMisc.y * (1.0 + 0.10 * heavyW));
    // R5: slimmer blade (0.34 vs 0.38) + shorter wedge + wider fan opens negative space
    // between the 2-3 peak shards so every silhouette stays separately readable.
    wp += uCamRight * (side.x * uv.x * aMisc.x * 0.32) + uCamUp * (side.y * uv.x * aMisc.x * 0.32);
  } else if (kind > 23.5 && kind < 24.5) {
    // KINETIC_STREAK: anchored head at particle pos, conical tail trails opposite screen velocity
    float rx = dot(aVel, uCamRight), ry = dot(aVel, uCamUp);
    float rl = length(vec2(rx, ry));
    vec2 sd = rl > 1e-4 ? vec2(rx, ry) / rl : vec2(0.0, 1.0);
    vec2 stv = vec2(-sd.y, sd.x);
    float spd = length(aVel);
    float trailLen = aMisc.y * clamp(spd * 0.06, 0.6, 1.5);
    float tt = clamp(corner.y * 0.5 + 0.5, 0.0, 1.0);
    wp += uCamRight * (stv.x * corner.x * aMisc.x) + uCamUp * (stv.y * corner.x * aMisc.x);
    wp += uCamRight * (-sd.x * tt * trailLen) + uCamUp * (-sd.y * tt * trailLen);
  } else if (kind > 17.5 && kind < 19.5) {
    // ERODED_RING / CRESCENT: long axis follows projected strike dir (opts.dirX/Y/Z)
    vec2 sd = hasJetDir ? vec2(dot(jetW, uCamRight), dot(jetW, uCamUp)) : vec2(1.0, 0.0);
    float sl = length(sd); sd = sl > 1e-4 ? sd / sl : vec2(1.0, 0.0);
    vec2 sp = vec2(-sd.y, sd.x);
    vec2 s = (kind < 18.5) ? vec2(corner.x * aMisc.x * 1.06, corner.y * aMisc.y * 0.92)
                           : vec2(corner.x * aMisc.x, corner.y * aMisc.y);
    wp += uCamRight * (sd.x * s.x + sp.x * s.y) + uCamUp * (sd.y * s.x + sp.y * s.y);
  } else if (kind > 15.5 && kind < 17.5) {
    // STAR_SPIKE / FLASH_HEX: rotated hard-edge billboards
    float cr = cos(rot), sr = sin(rot);
    vec2 r = vec2(corner.x * cr - corner.y * sr, corner.x * sr + corner.y * cr);
    wp += uCamRight * (r.x * aMisc.x) + uCamUp * (r.y * aMisc.y);
  } else if (kind > 5.5 && kind < 6.5) {
    // rotated ribbon: scale first, then rotate so the long axis follows rot
    float cr = cos(rot), sr = sin(rot);
    vec2 s = vec2(corner.x * aMisc.x, corner.y * aMisc.y);
    wp += uCamRight * (s.x*cr - s.y*sr) + uCamUp * (s.x*sr + s.y*cr);
  } else if (kind > 24.5 && kind < 25.5) {
    // MATERIAL_SPARK: bright head anchored at particle pos, short tapered trail opposite velocity
    float rx = dot(aVel, uCamRight), ry = dot(aVel, uCamUp);
    float rl = length(vec2(rx, ry));
    vec2 sd = rl > 1e-4 ? vec2(rx, ry) / rl : vec2(0.0, 1.0);
    vec2 stv = vec2(-sd.y, sd.x);
    float spd = length(aVel);
    float trailLen = aMisc.y * clamp(spd * 0.065, 0.72, 1.65);
    float tt = clamp(corner.y * 0.5 + 0.5, 0.0, 1.0);
    wp += uCamRight * (stv.x * corner.x * aMisc.x) + uCamUp * (stv.y * corner.x * aMisc.x);
    wp += uCamRight * (-sd.x * tt * trailLen) + uCamUp * (-sd.y * tt * trailLen);
  } else if (kind > 13.5 && kind < 14.5) {
    // ground-plane sigil: flat on the road, spinning around world up
    vec2 gr = vec2(uCamRight.x, uCamRight.z);
    float gl = length(gr);
    gr = gl > 1e-4 ? gr / gl : vec2(1.0, 0.0);
    vec3 flatR = vec3(gr.x, 0.0, gr.y);
    vec3 flatF = vec3(-gr.y, 0.0, gr.x);
    float cr = cos(rot), sr = sin(rot);
    vec2 s = vec2(corner.x * aMisc.x, corner.y * aMisc.y);
    wp += flatR * (s.x*cr - s.y*sr) + flatF * (s.x*sr + s.y*cr);
  } else if (kind > 28.5 && kind < 29.5) {
    // anchored astral ribbon: aPos is the root, rot is the screen-plane ray angle,
    // corner.y maps 0..1 from root to tip, corner.x is lateral envelope
    vec2 dir = vec2(cos(rot), sin(rot));
    vec2 side = vec2(-dir.y, dir.x);
    float along = (corner.y * 0.5 + 0.5) * aMisc.y;
    wp += (uCamRight * dir.x + uCamUp * dir.y) * along;
    wp += (uCamRight * side.x + uCamUp * side.y) * (corner.x * aMisc.x);
  } else {
    float cr = cos(rot), sr = sin(rot);
    vec2 r = vec2(corner.x*cr - corner.y*sr, corner.x*sr + corner.y*cr);
    wp += uCamRight * (r.x * aMisc.x) + uCamUp * (r.y * aMisc.y);
  }
  vUV = uv; vColor = aColor; vKind = kind; vFx = aFx; vFx2 = aFx2; vAxis = axisView;
  // R7: heavy-strike flag for the wedge layers only (light max sizeY 0.315 vs heavy min 0.348).
  vHeavyW = (kind > 22.5 && kind < 23.5) ? smoothstep(0.33, 0.36, aMisc.y) : 0.0;
  gl_Position = uVP * vec4(wp, 1.0);
  // Foreground impact layers (core star/flash, eroded ring, crescent) are forced to the
  // near-clip plane so they draw over the rider torso regardless of helmet/shoulder depth,
  // while shards & sparks stay depth-tested in normal 3D. Still one instanced draw call.
  if (fgKind) gl_Position.z = -0.999 * gl_Position.w;
  // R6: L4 ember chips only get the forward depth pull in late life (age > 0.52), so
  // +50/+80ms fragments stay depth-tested normally and never paint over the victim torso,
  // while +200ms embers clear rider/road occlusion in real races (same single draw call).
  if (kind > 25.5 && kind < 26.5) {
    float agePull = smoothstep(0.52, 0.84, aFx.x);
    gl_Position.z -= 0.035 * agePull * gl_Position.w;
  }
}`;

const FS_PARTICLE = `#version 300 es
precision highp float;
in vec2 vUV; in vec4 vColor; in float vKind; in vec4 vFx; in vec4 vFx2; in float vAxis; in float vHeavyW;
out vec4 outColor;
uniform sampler2D uFxNoise;
uniform float uFxTier, uFxTime;
float _fxBand(float d, float c, float w, float aa) {
  return 1.0 - smoothstep(w, w + aa, abs(d - c));
}
float _fxHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
vec2 _fxRot(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}
float _fxTriSdf(vec2 p, float R) {
  float a = R * 0.5;
  float f0 = -p.y - a;
  float f1 = p.x * 0.8660254 + p.y * 0.5 - a;
  float f2 = -p.x * 0.8660254 + p.y * 0.5 - a;
  return max(f0, max(f1, f2));
}
float fxHash11(float n){ return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
float fxHash21(vec2 p){ p = fract(p * vec2(127.1, 311.7)); p += dot(p, p + 34.45); return fract(p.x * p.y); }
float fxRay(vec2 p, float ang, float len, float wid){
  vec2 d = vec2(cos(ang), sin(ang));
  float al = dot(p, d);
  float ac = abs(p.x * (-d.y) + p.y * d.x);
  float t = clamp(al / max(len, 1e-3), 0.0, 1.0);
  float w = wid * (1.0 - t);
  return step(0.0, al) * step(al, len) * (1.0 - smoothstep(w, w + 0.018, ac));
}
void main(){
  float d = length(vUV);
  float a = 0.0;
  float hotCore = 0.0;
  float edgeMask = 0.0;
  if (vKind < 0.5) {
    // soft glow
    a = pow(max(0.0, 1.0 - d), 2.4) + exp(-d*d*11.0) * 0.55;
  } else if (vKind < 1.5) {
    // spark needle: x across, y along; bright head (y=-1) tapering to a razor tail (y=+1)
    float st = clamp(0.5 + 0.5 * vUV.y, 0.0, 1.0);
    float sw = mix(1.0, 0.08, pow(st, 0.85));
    float sx = vUV.x / max(sw, 0.05);
    a = exp(-sx * sx * 4.6) * smoothstep(1.0, 0.88, abs(vUV.y)) * (1.0 - smoothstep(0.9, 1.0, st) * 0.4);
  } else if (vKind < 2.5) {
    // shock ring
    a = exp(-pow((d - 0.78)*8.0, 2.0));
  } else if (vKind < 3.5) {
    // star flare
    a = exp(-abs(vUV.x)*8.0) * exp(-abs(vUV.y)*2.2) + exp(-abs(vUV.y)*8.0) * exp(-abs(vUV.x)*2.2) + pow(max(0.0, 1.0-d), 3.0) * 0.8;
  } else if (vKind < 4.5) {
    // shard / soft diamond
    float dd = abs(vUV.x) + abs(vUV.y);
    a = smoothstep(1.0, 0.2, dd);
  } else if (vKind > 5.5 && vKind < 6.5) {
    // screen-aligned streamline ribbon: x across, y along
    a = exp(-vUV.x*vUV.x*5.0) * smoothstep(1.0, 0.2, abs(vUV.y));
  } else {
    if (vKind > 15.5 && vKind < 27.5) {
    float sd = vFx.w;
    if (vKind < 16.5) {
      // 16 STAR_SPIKE: asymmetric sharp multi-spike star + overexposed white core (hard edges)
      float rotA = sd * 2.3;
      vec2 p = vUV;
      float m = 0.0;
      m = max(m, fxRay(p, rotA + 0.00, 0.98, 0.105));
      m = max(m, fxRay(p, rotA + 3.14159 + 0.22, 0.70, 0.082));
      m = max(m, fxRay(p, rotA + 1.5708 - 0.18, 0.60, 0.075));
      m = max(m, fxRay(p, rotA - 1.5708 + 0.14, 0.46, 0.060));
      m = max(m, fxRay(p, rotA + 0.82, 0.44, 0.052));
      m = max(m, fxRay(p, rotA + 2.46, 0.38, 0.048));
      m = max(m, fxRay(p, rotA - 0.92, 0.34, 0.044));
      float dc = length(p * vec2(1.18, 1.0));
      float core = 1.0 - smoothstep(0.34, 0.39, dc);
      float dia = abs(p.x) * 1.05 + abs(p.y) * 0.9;
      core = max(core, 1.0 - smoothstep(0.30, 0.34, dia));
      a = max(m, core);
      hotCore = clamp(core * 1.0, 0.0, 1.0);
      edgeMask = m * (1.0 - core) * smoothstep(0.60, 0.92, length(p));
    } else if (vKind < 17.5) {
      // 17 FLASH_HEX: expanding hard-edged diamond/hex shard: crisp rim + faceted wedge + hot core
      vec2 p = vUV;
      float ang = (fract(sd * 0.713) - 0.5) * 0.9;
      float c = cos(ang), s = sin(ang);
      vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
      float dia = abs(q.x) + abs(q.y);
      float hexy = max(abs(q.x) * 0.866 + abs(q.y) * 0.5, abs(q.y));
      float shapeM = min(hexy * 1.12, dia * 0.94);
      float body = 1.0 - smoothstep(0.90, 0.94, shapeM);
      float inner = 1.0 - smoothstep(0.46, 0.53, shapeM);
      float rim = body * (1.0 - inner);
      float facet = (q.x * q.y > 0.0) ? 0.30 : 0.0;
      float crease = 1.0 - smoothstep(0.022, 0.052, min(abs(q.x - q.y), abs(q.x + q.y)));
      float core = 1.0 - smoothstep(0.27, 0.33, dia);
      a = max(max(rim * (0.80 + 0.20 * crease), body * (facet * 0.55 + crease * 0.25)), core);
      hotCore = clamp(core * 1.0 + rim * crease * 0.1, 0.0, 1.0);
      edgeMask = clamp(rim * 0.78 + crease * body * 0.35, 0.0, 1.0) * (1.0 - core);
    } else if (vKind < 18.5) {
      // 18 ERODED_RING: polar-UV jagged ring, cel hard-clip angular erosion into shards
      vec2 p = vUV;
      float r = length(p);
      float ang = atan(p.y, p.x);
      float af = (ang + 3.14159265) / 6.2831853;
      float sectors = 26.0;
      float sf = floor(af * sectors);
      float h1 = fxHash11(sf + sd * 31.7);
      float h2 = fxHash11(sf * 1.73 + sd * 17.1 + 5.0);
      float radius = 0.73 + 0.06 * (h1 - 0.5) + 0.018 * sin(ang * 7.0 + sd * 9.0);
      float rw = 0.10 + 0.035 * (h2 - 0.5);
      float band = 1.0 - smoothstep(rw, rw + 0.025, abs(r - radius));
      float age = vFx.x;
      float ero = clamp(vFx.y, 0.0, 1.0);
      float cut = ero * clamp(age * age * 1.35 + age * 0.35, 0.0, 0.98);
      float angNoise = fract(h1 * 3.17 + h2 * 1.31 + af * 7.3);
      float grain = texture(uFxNoise, vec2(af * 3.2 + sd * 0.37, r * 1.4 + age * 0.55 * sd)).r;
      float val = clamp((mix(angNoise, grain, 0.45) + 0.16 * sin(ang * 27.0 + sd * 5.0)) * 0.9, 0.0, 1.0);
      float keep = smoothstep(cut, cut + 0.04, val);
      keep *= step(0.14, fract(h1 * 7.3 + h2 * 2.1 + 0.08));
      float lip = 1.0 - smoothstep(0.0, 0.035, abs(abs(r - radius) - rw * 0.35));
      a = band * keep * (0.82 + 0.3 * h2);
      edgeMask = band * keep * (0.45 + 0.55 * lip);
    } else if (vKind < 19.5) {
      // 19 CRESCENT: high-curvature directional impact slash with cel-clipped tail
      vec2 q = vUV;
      vec2 center = vec2(0.0, 0.35);
      float r = length(q - center);
      float ang = atan(q.y - center.y, q.x);
      float rel = atan(sin(ang + 1.5707963), cos(ang + 1.5707963));
      float span = 1.0 - smoothstep(0.92, 1.16, abs(rel));
      float R = 0.88;
      float w = 0.17 * (0.28 + 0.72 * cos(rel * 0.85));
      float band = 1.0 - smoothstep(w, w + 0.028, abs(r - R));
      float age = vFx.x;
      float ero = clamp(vFx.y, 0.0, 1.0);
      float cut = ero * smoothstep(0.18, 0.92, age);
      float chunk = fxHash11(floor(rel * 9.0 + sd * 5.0) + sd * 11.3);
      float keep = smoothstep(cut * 1.05, cut * 1.05 + 0.045, chunk + 0.35 * cos(rel * 2.4));
      float tipFade = 1.0 - smoothstep(0.72, 1.05, abs(rel));
      float leading = smoothstep(-0.95, -0.25, rel) * (0.55 + 0.45 * tipFade);
      a = band * span * keep * leading;
      edgeMask = band * span * keep * smoothstep(0.35, 0.9, abs(rel)) * 0.8;
      hotCore = 0.0; // keep the crescent saturated yellow/orange (no white/cream wash)
    } else if (vKind < 20.5) {
      // 20 FACET_SHARD: low-poly kite/tetra silhouette, flat-shaded hard brightness facets
      vec2 q = vUV;
      float ang = fract(sd * 0.731) * 6.2831853;
      float c = cos(ang), s = sin(ang);
      vec2 r = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
      float k = abs(r.x) * 0.86 + abs(r.y) * ((r.x * r.y > 0.0) ? 1.08 : 0.76);
      float shape = 1.0 - smoothstep(0.82, 0.87, k);
      float lvl = 0.45 + 0.22 * step(0.0, r.x * 0.7 + r.y * 0.3)
                       + 0.18 * step(0.0, r.y * 0.8 - r.x * 0.45);
      lvl = floor(lvl * 5.0) / 5.0 + 0.14;
      float ridge = 1.0 - smoothstep(0.025, 0.06, min(abs(r.x - r.y * 0.35), abs(r.y + r.x * 0.4)));
      a = shape * lvl * (0.86 + 0.18 * ridge);
      edgeMask = shape * ridge * 0.9;
    } else if (vKind < 21.5) {
      // 21 WIND_SPARK: hard-edged velocity-stretched cone (thick head -> razor tail)
      float st = clamp(0.5 + 0.5 * vUV.y, 0.0, 1.0);
      float w = mix(1.0, 0.06, pow(st, 0.72));
      float sx = vUV.x / max(w, 0.04);
      float body = 1.0 - smoothstep(0.74, 0.88, abs(sx));
      float head = 1.0 - smoothstep(0.05, 0.17, st);
      float inner = 1.0 - smoothstep(0.22, 0.36, abs(sx));
      float seg = 0.86 + 0.14 * step(0.5, fract(st * 5.0 + sd * 2.0));
      a = max(body * (0.62 + 0.38 * (1.0 - st)) * seg, body * inner * head);
      hotCore = clamp(head * body * 0.85, 0.0, 0.85);
      edgeMask = body * smoothstep(0.5, 0.95, st) * (1.0 - inner) * 0.9;
    } else if (vKind < 22.5) {
      // 22 CONTACT_FLASH: directional warm contact light — elongated along strike axis with a
      // forward flare and uneven lobes; reads as light spilling off the hit, never a round bead.
      vec2 p = vUV;
      float r = length(p * vec2(1.18, 0.80));
      float lobe = 0.90 + 0.08 * cos(p.y * 3.2 + sd * 1.9) + 0.05 * sin(p.x * 4.5 - sd * 2.3);
      float body = 1.0 - smoothstep(lobe * 0.72, lobe * 0.94, r);
      float inner = 1.0 - smoothstep(0.18, 0.42 + 0.04 * sin(sd * 5.0), length(p * vec2(1.75, 0.92)));
      float flare = (1.0 - smoothstep(0.10, 0.55, abs(p.x))) * smoothstep(0.10, 0.86, p.y) * (1.0 - smoothstep(0.86, 1.0, p.y)) * 0.45;
      float dent = 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.20, abs(p.x * 0.90 - p.y * 0.45 - (fract(sd * 0.7) - 0.5) * 0.30)));
      a = clamp(body * dent * (0.78 + 0.12 * inner) + body * flare, 0.0, 1.25);
      hotCore = clamp(inner * body * 0.16, 0.0, 0.16);
      edgeMask = body * (1.0 - inner) * smoothstep(0.50, 0.95, r) * 0.55;
    } else if (vKind < 23.5) {
      // 23 IMPACT_WEDGE: asymmetric hard-edge wedge, wide cut root at hit point -> pointed tip,
      // with a lit silhouette rim (edge bloom) plus a bright inner spine so the blade reads as
      // glowing layered material instead of a flat fill.
      float st = clamp(0.5 + 0.5 * vUV.y, 0.0, 1.0);
      float skew = (fract(sd * 0.731) - 0.5) * 0.6 * (1.0 - st);
      float w = mix(1.0, 0.045, pow(st, 0.66));
      float sx = (vUV.x + skew) / max(w, 0.05);
      float body = 1.0 - smoothstep(0.72, 0.90, abs(sx));
      float notch = 1.0 - smoothstep(0.03, 0.12, abs(vUV.x + skew - (fract(sd * 0.37) - 0.5) * 0.35)) * smoothstep(0.22, 0.78, st) * 0.72;
      float rootCut = smoothstep(-0.98, -0.86, vUV.y);
      // Root-weighted alpha + lit edge + transparent tip: dim contact root (so overlapping
      // shards do not sum to white at the shoulder) -> bright blade -> transparent ember tip.
      float tipTaper = 1.0 - smoothstep(0.80, 1.0, st) * 0.42;
      float rootLift = mix(0.62, 1.0, smoothstep(0.0, 0.20, st));
      float rimBand = body * smoothstep(0.50, 0.93, abs(sx));
      float innerLine = body * (1.0 - smoothstep(0.03, 0.14, abs(sx))) * smoothstep(0.03, 0.15, st) * (1.0 - smoothstep(0.72, 0.96, st));
      a = body * notch * rootCut * (0.68 + 0.32 * (1.0 - st)) * tipTaper * rootLift;
      a += innerLine * notch * rootCut * 0.24;
      edgeMask = clamp(rimBand * 0.95 + innerLine * 0.60, 0.0, 1.0);
      // R6 soft amber bloom: volumetric outer glow hugging the blade silhouette (wedge-shaped,
      // low intensity; never a ring, star or white ball). R7: heavy strikes expand the halo
      // radius +10% while light strikes stay byte-identical (vHeavyW=0).
      float hw = clamp(vHeavyW, 0.0, 1.0);
      float haloR = 1.0 + 0.10 * hw;
      float haloLat = exp(-pow(max(abs(sx) - 0.80, 0.0) / (0.26 * haloR), 2.0));
      // Halo hugs the outer blade half and fades at the contact root so it never puffs over
      // the victim's helmet/shoulder at the hit point.
      float haloLong = smoothstep(-0.30 - 0.04 * hw, 0.20, vUV.y) * (1.0 - smoothstep(1.0, 1.0 + 0.055 * haloR, vUV.y));
      float halo = haloLat * haloLong * (0.72 + 0.28 * (1.0 - st));
      a = min(a + halo * 0.12 * (1.0 + 0.10 * hw) * (1.0 - body), 1.35);
      edgeMask = clamp(edgeMask + halo * 0.14 * (1.0 + 0.10 * hw) * (1.0 - body), 0.0, 1.0);
      hotCore = 0.0;
    } else if (vKind < 24.5) {
      // 24 KINETIC_STREAK: conical streak, thick anchored head -> razor tail, analytic drag
      float st = clamp(0.5 + 0.5 * vUV.y, 0.0, 1.0);
      float w = mix(1.0, 0.05, pow(st, 0.68));
      float sx = vUV.x / max(w, 0.04);
      float body = 1.0 - smoothstep(0.74, 0.90, abs(sx));
      float inner = 1.0 - smoothstep(0.18, 0.36, abs(sx));
      float head = 1.0 - smoothstep(0.0, 0.10, st);
      float taper = 1.0 - 0.78 * st;
      a = body * taper * (0.82 + 0.18 * head) + body * inner * head * 0.30;
      edgeMask = body * smoothstep(0.42, 0.95, st) * (1.0 - inner) * 0.9;
      hotCore = 0.0;
    } else if (vKind < 25.5) {
      // 25 MATERIAL_SPARK: bright glowing head + short tapered warm tail (velocity-stretched)
      float st = clamp(0.5 + 0.5 * vUV.y, 0.0, 1.0);
      float w = mix(1.0, 0.14, pow(st, 0.80));
      float sx = vUV.x / max(w, 0.05);
      float body = 1.0 - smoothstep(0.70, 0.94, abs(sx));
      float head = 1.0 - smoothstep(0.22, 0.46, st);
      float taper = 1.0 - 0.58 * st;
      float fleck = 0.90 + 0.10 * step(0.0, vUV.x);
      float tailCut = 1.0 - smoothstep(0.80, 1.0, st) * 0.35;
      a = body * taper * (0.80 + 0.20 * head) * fleck * tailCut;
      edgeMask = body * (1.0 - head) * smoothstep(0.50, 0.95, st) * 0.7;
      hotCore = clamp(head * body * 0.34, 0.0, 0.34);
    } else if (vKind < 26.5) {
      // 26 MICRO_DEBRIS: irregular chipped shard (seed-perturbed 3-vertex polygon with edge
      // wobble) instead of a regular equilateral icon; two-tone material flip animates over
      // lifetime, with thick lit rim and semi-transparent warm fill.
      vec2 q = vUV;
      float s1 = fract(sd * 0.731), s2 = fract(sd * 1.137), s3 = fract(sd * 0.419), s4 = fract(sd * 0.913);
      float wob = 0.045 * sin(q.y * 7.3 + sd * 5.1) + 0.035 * sin(q.x * 9.1 - sd * 3.7);
      vec2 qq = q + vec2(wob, wob * 0.7);
      vec2 vA = vec2((s1 - 0.5) * 0.52, 0.90 + (s3 - 0.5) * 0.16);
      vec2 vB = vec2(-0.88 + s4 * 0.16, -0.72 + (s2 - 0.5) * 0.22);
      vec2 vC = vec2(0.84 - s2 * 0.18, -0.70 + (s4 - 0.5) * 0.24);
      vec2 eAB = vB - vA, eBC = vC - vB, eCA = vA - vC;
      float dAB = (eAB.x * (qq.y - vA.y) - eAB.y * (qq.x - vA.x)) / max(length(eAB), 1e-4);
      float dBC = (eBC.x * (qq.y - vB.y) - eBC.y * (qq.x - vB.x)) / max(length(eBC), 1e-4);
      float dCA = (eCA.x * (qq.y - vC.y) - eCA.y * (qq.x - vC.x)) / max(length(eCA), 1e-4);
      float inside = min(dAB, min(dBC, dCA));
      float m = smoothstep(0.0, 0.065, inside);
      float flip = fract(sd * 0.713 + vFx.x * 0.65) < 0.5 ? 1.0 : -1.0;
      float ridge = 1.0 - smoothstep(0.02, 0.075, abs(q.x * flip - (q.y + 0.05) * 0.20 + (s1 - 0.5) * 0.34));
      float inner = smoothstep(0.055, 0.20, inside);
      float rim = clamp(1.0 - inner + ridge * 0.25, 0.0, 1.0);
      // R7: solid ember-chip fill (<=0.75 of base, still semi-transparent) with a thicker
      // 1.5-2px lit rim so chips read as fragments instead of thin wireframe outlines.
      a = m * mix(0.74, 1.0, rim);
      edgeMask = clamp((1.0 - inner) * 0.98 + ridge * 0.30, 0.0, 1.0) * m;
      hotCore = 0.0;
    } else {
      // fallback flame blob
      a = pow(max(0.0, 1.0 - d), 1.5) + exp(-d*d*7.0) * 0.6;
    }
    } else if (vKind > 6.5 && vKind < 7.5) {
      // blade slash: crescent arc sweeping across
      float arc = exp(-pow((d - 0.78) * 5.0, 2.0));
      float sweep = smoothstep(-1.0, 0.85, vUV.x) * smoothstep(-1.0, -0.3, vUV.y);
      a = arc * sweep * 1.15;
    } else if (vKind > 7.5 && vKind < 8.5) {
      // petal: tapered leaf with soft central crease
      float width = 0.82 * max(0.0, 1.0 - vUV.y * vUV.y);
      float body = 1.0 - smoothstep(width * 0.45, width + 0.05, abs(vUV.x));
      float taper = smoothstep(-1.05, -0.15, vUV.y) * (1.0 - smoothstep(0.65, 1.0, vUV.y) * 0.25);
      float crease = 0.82 + 0.18 * smoothstep(0.0, 0.25, abs(vUV.x));
      a = body * taper * crease;
    } else if (vKind > 8.5 && vKind < 9.5) {
      // jagged bolt
      float center = sin(vUV.y * 8.0) * 0.20 + sin(vUV.y * 19.0 + 1.3) * 0.10;
      float width = 0.16 * (1.0 - 0.45 * abs(vUV.y));
      float line = 1.0 - smoothstep(width * 0.45, width, abs(vUV.x - center));
      float caps = smoothstep(1.0, 0.72, abs(vUV.y));
      a = line * caps * 1.25;
    } else if (vKind > 9.5 && vKind < 10.5) {
      // smoke puff
      float puff = pow(max(0.0, 1.0 - d * 0.92), 1.6);
      a = clamp(puff + exp(-d*d*2.4) * 0.35, 0.0, 1.15);
    } else if (vKind > 10.5 && vKind < 11.5) {
      // bubble shell
      float shell = smoothstep(1.0, 0.78, d) * (0.30 + 0.70 * smoothstep(0.45, 0.95, d));
      a = clamp(shell + exp(-d*d*3.2) * 0.22, 0.0, 1.2);
    } else if (vKind > 13.5 && vKind < 14.5 && vFx2.w > 0.5) {
      // road wet-reflection sheen: soft longitudinal pool under the twin jets; no hard pattern/edges
      float ex = vUV.x, ey = vUV.y;
      float across = exp(-ex * ex * 2.8);
      float along = exp(-abs(ey) * 1.05) * (0.70 + 0.30 * exp(-ey * ey * 2.0));
      float lobes = 0.12 + 0.88 * exp(-pow((abs(ex) - 0.32) / 0.22, 2.0));
      float wet = 0.84 + 0.16 * sin(ey * 8.0 + uFxTime * 2.4 + ex * 2.5);
      float edge = (1.0 - smoothstep(0.70, 1.0, abs(ex))) * (1.0 - smoothstep(0.76, 1.0, abs(ey)));
      a = clamp(across * lobes * along * wet * edge, 0.0, 1.0);
    } else if ((vKind > 11.5 && vKind < 12.5) || (vKind > 13.5 && vKind < 14.5)) {
      // arcane sigil: pixel-quantized rune ring — thin dashed bands, ticks, sparse glyph cells, bright boss
      vec2 q = floor(vUV * 24.0 + 0.5) / 24.0;
      float dq = length(q);
      float ang = atan(q.y, q.x);
      float sector = floor((ang + 3.14159265) / 6.2831853 * 24.0);
      float outerBand = 1.0 - smoothstep(0.022, 0.058, abs(dq - 0.84));
      float outerDash = step(0.32, fract(sector * 0.41 + sector * sector * 0.023));
      float innerBand = 1.0 - smoothstep(0.022, 0.052, abs(dq - 0.58));
      float innerDash = step(0.42, fract(sector * 0.618 + 0.2));
      float tick = step(0.93, abs(cos(ang * 3.0))) * step(0.60, dq) * step(dq, 0.90);
      float glyph = step(0.66, fract(sector * 0.27 + floor(dq * 6.0) * 0.41)) * step(0.64, dq) * step(dq, 0.78);
      float boss = 1.0 - smoothstep(0.0, 0.06, dq);
      a = max(max(outerBand * outerDash, innerBand * innerDash), max(tick * 0.9, glyph * 0.75)) + boss * 0.8;
      a *= smoothstep(1.0, 0.92, max(abs(vUV.x), abs(vUV.y)));
    } else if (vKind > 14.5 && vKind < 15.5) {
      // Sharp high-pressure needle jet: vUV.y=-1 is the anchored nozzle root, +1 the needle tip.
      // Width tapers with a power > 1 (fast collapse to a razor tip), hot core stays inside the
      // body and fades toward the tail; colors come from the layer ramp (warm root -> white core ->
      // electric cyan/blue edge) so no warm spots repeat on older particles.
      float y = vUV.y;
      float sd = vFx.w;
      float rear = smoothstep(0.60, 0.92, vAxis);
      float flowT = uFxTime * (1.0 + max(0.0, vFx2.w) * 1.35);
      float t = clamp(0.5 + 0.5 * y, 0.0, 1.0); // 0 = nozzle root, 1 = needle tip
      // Front-full / back-razor envelope: full pipe caliber at the root (t=0), a slight
      // belly bulge across t=0.08..0.30, then a fast smooth collapse into a razor tip.
      float bellyRise = smoothstep(0.0, 0.14, t);
      float bellyFall = smoothstep(0.20, 0.34, t);
      float belly = 1.0 + 0.28 * bellyRise * (1.0 - bellyFall);
      float taper = belly * pow(max(0.0, 1.0 - smoothstep(0.32, 1.0, t)), 1.7);
      float pulse = 1.0 + 0.055 * sin(uFxTime * 29.0 + sd * 8.3) * t;
      float w = taper * pulse;
      float jitter = sin(y * 11.0 + sd * 3.7 - flowT * 3.2) * 0.55
                   + sin(y * 24.0 - sd * 5.3 + flowT * 4.8) * 0.25
                   + sin(uFxTime * 31.0 + sd * 11.0 + y * 17.0) * 0.14;
      float sway = jitter * mix(0.10, 0.14, rear) * smoothstep(-0.85, 0.25, y);
      float dx = vUV.x - sway * w;
      float bx = dx / max(w, 0.015);
      float body = exp(-bx * bx * 2.35);
      float cw = max(w * mix(0.44, 0.30, rear), 0.004);
      float cx = dx / cw;
      float coreVis = 1.0 - smoothstep(0.36, 0.90, t);
      float core = exp(-cx * cx * 2.8) * coreVis;
      float ripple = mix(0.86 + 0.14 * sin(y * 9.0 + sd * 3.1 - flowT * 4.2),
                         0.78 + 0.22 * sin(y * 10.0 + sd * 3.1 - flowT * 5.4), rear);
      float streak = exp(-pow(dx / max(cw * 1.5, 0.004), 2.0)) * (0.5 + 0.5 * sin(y * 16.0 + sd * 4.0 - flowT * 5.0));
      float flicker = 1.0 - rear * 0.10 * (0.5 + 0.5 * sin(flowT * 7.1 + sd * 9.1));
      float head = smoothstep(-1.0, -0.985, y);
      float tip = 1.0 - smoothstep(0.9, 1.0, y);
      a = clamp((body * mix(0.76, 0.8, rear) * ripple + core * mix(1.0, 0.92, rear) * flicker + streak * 0.22) * head * tip * mix(1.0, 0.97, rear), 0.0, 1.35);
      hotCore = clamp(core * mix(0.80, 0.90, coreVis), 0.0, 0.97);
    } else if (vKind > 12.5 && vKind < 13.5) {
      // forked arc: angular zigzag primary bolt with a branching fork, seeded per particle
      float y = vUV.y;
      float sd = vFx.w;
      float segF = y * 5.0 + sd * 3.1;
      float seg = floor(segF);
      float sf = fract(segF);
      float h1 = fract(sin(seg * 12.9898 + sd * 78.233) * 43758.5453) - 0.5;
      float h2 = fract(sin((seg + 1.0) * 12.9898 + sd * 78.233) * 43758.5453) - 0.5;
      float c1 = mix(h1, h2, sf) * 0.62 + sin(y * 17.0 + sd * 2.0) * 0.06;
      float taper = 1.0 - 0.35 * abs(y);
      float w = 0.24 * taper;
      float core = 1.0 - smoothstep(w * 0.35, w, abs(vUV.x - c1));
      float glow = exp(-pow((vUV.x - c1) / (w * 2.0), 2.0)) * 0.50;
      float branchMask = smoothstep(0.05, 0.22, y) * (1.0 - smoothstep(0.55, 0.90, y));
      float c2 = c1 + (y - 0.1) * 0.75 + sin(y * 23.0 + sd * 2.3) * 0.08;
      float w2 = 0.14 * taper;
      float fork = (1.0 - smoothstep(w2 * 0.3, w2, abs(vUV.x - c2))) * branchMask;
      float caps = smoothstep(1.0, 0.86, abs(y));
      a = clamp((core * 1.2 + glow * 0.55 + fork * 0.85) * caps, 0.0, 1.5);
    } else if (vKind > 27.5 && vKind < 28.5) {
      // astral thunder circle: concentric bands, 56-tick ring, 18 rune cells,
      // counter-rotating hexagram + diamond, core boss, clockwise opening sweep
      vec2 p = vUV;
      float r = length(p);
      float aa = fwidth(r) * 0.9 + 0.002;
      float openP = clamp(vFx.x, 0.0, 1.0);
      float tm = vFx2.w;
      float sd = vFx.w;
      float ang0 = atan(p.x, p.y);
      if (ang0 < 0.0) ang0 += 6.2831853;
      float sweep = openP * 6.6831853 - 0.2;
      float reveal = 1.0 - smoothstep(sweep - 0.32, sweep, ang0);
      float outerRing = _fxBand(r, 0.885, 0.0105, aa);
      float midRing = _fxBand(r, 0.845, 0.004, aa);
      float innerRing = _fxBand(r, 0.700, 0.005, aa);
      float runeOuter = _fxBand(r, 0.660, 0.004, aa);
      float runeInner = _fxBand(r, 0.520, 0.0045, aa);
      // tick ring: 56 ticks, alternating long/short, slow rotation
      float tAng = atan(p.x, p.y) + tm * 0.32;
      float tickScale = 56.0 / 6.2831853;
      float tickRaw = tAng * tickScale;
      float tickIdx = floor(tickRaw);
      float tickD = abs(fract(tickRaw) - 0.5) / tickScale;
      float tickArc = tickD * max(r, 0.2);
      float tickAngMask = 1.0 - smoothstep(0.012, 0.028, tickArc);
      float tickHash = _fxHash(vec2(tickIdx, 3.7 + sd));
      float tickR0 = mix(0.735, 0.715, step(0.55, tickHash));
      float tickR1 = mix(0.812, 0.832, step(0.55, tickHash));
      float tickRad = smoothstep(tickR0 - 0.006, tickR0 + 0.006, r) * (1.0 - smoothstep(tickR1 - 0.006, tickR1 + 0.006, r));
      float ticks = tickAngMask * tickRad;
      // rune ring: 18 radial cells, each a 3x3 stroke glyph, counter-rotating
      float rAng = atan(p.x, p.y) - tm * 0.2;
      float runeRaw = rAng * (18.0 / 6.2831853);
      float runeIdx = floor(runeRaw);
      float runeU = fract(runeRaw);
      float runeV = clamp((r - 0.535) / 0.110, 0.0, 1.0);
      float runeMask = smoothstep(0.532, 0.536, r) * (1.0 - smoothstep(0.644, 0.648, r));
      float runeMarginU = smoothstep(0.08, 0.16, runeU) * (1.0 - smoothstep(0.84, 0.92, runeU));
      float runeMarginV = smoothstep(0.08, 0.16, runeV) * (1.0 - smoothstep(0.84, 0.92, runeV));
      vec2 gp = vec2((runeU - 0.5) * 0.78 + 0.5, runeV);
      vec2 gg = gp * 3.0;
      vec2 gi = floor(gg);
      vec2 gf = fract(gg);
      float gA = fwidth(gf.x) * 0.9 + 0.012;
      float gB = fwidth(gf.y) * 0.9 + 0.012;
      float hGlyph = _fxHash(vec2(runeIdx * 1.37 + gi.x * 3.1, gi.y * 5.7 + runeIdx * 0.71 + sd * 2.0));
      float gw = 0.105;
      float stroke = 0.0;
      stroke = max(stroke, (1.0 - smoothstep(gw - gA, gw + gA, abs(gf.x - 0.5))) * step(0.42, fract(hGlyph * 7.13)));
      stroke = max(stroke, (1.0 - smoothstep(gw - gB, gw + gB, abs(gf.y - 0.5))) * step(0.34, fract(hGlyph * 3.77)));
      stroke = max(stroke, (1.0 - smoothstep(0.055 - gA, 0.10 + gA, abs(gf.x - gf.y))) * step(0.56, fract(hGlyph * 11.9)));
      stroke = max(stroke, (1.0 - smoothstep(0.055 - gA, 0.10 + gA, abs(gf.x + gf.y - 1.0))) * step(0.62, fract(hGlyph * 5.3)));
      stroke *= smoothstep(0.06, 0.14, gf.x) * (1.0 - smoothstep(0.86, 0.94, gf.x));
      stroke *= smoothstep(0.06, 0.14, gf.y) * (1.0 - smoothstep(0.86, 0.94, gf.y));
      float cellSep = max(1.0 - smoothstep(0.0, 0.04, min(runeU, 1.0 - runeU)), 1.0 - smoothstep(0.0, 0.035, min(runeV, 1.0 - runeV))) * 0.32;
      float runes = max(stroke * runeMarginU * runeMarginV, cellSep * runeMarginV) * runeMask;
      // counter-rotating hexagram
      float t1 = _fxTriSdf(_fxRot(p, tm * 0.28), 0.465);
      float t2 = _fxTriSdf(_fxRot(p, -tm * 0.28 + 1.0471976), 0.465);
      float hw = 0.0065;
      float hex = (1.0 - smoothstep(hw, hw + aa * 1.1, abs(t1))) + (1.0 - smoothstep(hw, hw + aa * 1.1, abs(t2)));
      float hexGlow = exp(-pow(t1 / 0.038, 2.0)) * 0.09 + exp(-pow(t2 / 0.038, 2.0)) * 0.09;
      // diamond + center ring + boss + soft energy field
      vec2 dp = _fxRot(p, -tm * 0.55);
      float diamond = 1.0 - smoothstep(0.0055, 0.0055 + aa * 1.1, abs(abs(dp.x) + abs(dp.y) - 0.398));
      float ctrRing = _fxBand(r, 0.105, 0.0055, aa);
      float ctrDot = 1.0 - smoothstep(0.018, 0.038, r);
      float coreRay = max(exp(-abs(p.x) * 26.0) * exp(-abs(p.y) * 3.2), exp(-abs(p.y) * 26.0) * exp(-abs(p.x) * 3.2)) * 0.32;
      float field = exp(-r * r * 2.4) * 0.055 + (1.0 - smoothstep(0.15, 0.95, r)) * 0.025;
      float lines = outerRing * 0.95 + midRing * 0.55 + innerRing * 0.60 + runeOuter * 0.50 + runeInner * 0.50 + ticks * 0.78 + runes * 0.82 + hex * 0.74 + diamond * 0.55 + ctrRing * 0.65 + ctrDot * 0.78 + coreRay * 0.28;
      float glow = (outerRing * 0.12 + innerRing * 0.085 + runes * 0.10 + hexGlow + diamond * 0.065 + field) * (0.9 + 0.1 * sin(tm * 7.0 + sd * 6.283));
      a = (lines + glow) * reveal;
    } else if (vKind > 28.5 && vKind < 29.5) {
      // anchored lightning ribbon: root at vUV.y=-1, tip at +1, 24Hz crackle refit
      float t = clamp(vUV.y * 0.5 + 0.5, 0.0, 1.0);
      float x = vUV.x;
      float sd = vFx.w;
      float tm = vFx2.w;
      float openP = clamp(vFx.x, 0.0, 1.0);
      float tk = floor(tm * 24.0);
      float segF = t * 7.0 + sd * 3.1;
      float seg = floor(segF);
      float sf = fract(segF);
      float h1 = _fxHash(vec2(seg, sd * 9.1 + tk * 1.7)) - 0.5;
      float h2 = _fxHash(vec2(seg + 1.0, sd * 9.1 + tk * 1.7)) - 0.5;
      float c = mix(h1, h2, sf) * 1.42 + sin(t * 23.0 + sd * 2.0 + tk * 0.23) * 0.07;
      c *= (0.14 + 0.86 * t);
      float branchMask = smoothstep(0.08, 0.22, t) * (1.0 - smoothstep(0.58, 0.86, t));
      float c2 = clamp(c + mix(0.12, 0.64, smoothstep(0.10, 0.56, t)) + sin(t * 29.0 + sd * 2.3 + tk * 0.31) * 0.09, -0.94, 0.94);
      float branchMask2 = smoothstep(0.16, 0.30, t) * (1.0 - smoothstep(0.46, 0.74, t));
      float c3 = clamp(c - mix(0.08, 0.54, smoothstep(0.16, 0.52, t)) - sin(t * 25.0 + sd * 3.7 + tk * 0.47) * 0.08, -0.94, 0.94);
      float taper = 1.0 - 0.56 * t;
      float w = 0.078 * taper;
      float core = 1.0 - smoothstep(w * 0.30, w, abs(x - c));
      float glow = exp(-pow((x - c) / (w * 3.3 + 0.03), 2.0)) * 0.46;
      float fork = (1.0 - smoothstep(w * 0.12, w * 0.45, abs(x - c2))) * branchMask * 0.82;
      float fork2 = (1.0 - smoothstep(w * 0.10, w * 0.38, abs(x - c3))) * branchMask2 * 0.52;
      float rootFade = smoothstep(0.0, 0.05, t);
      float tipFade = 1.0 - smoothstep(0.80, 1.0, t);
      float span = 1.0 - smoothstep(openP - 0.10, openP + 0.05, t);
      if (openP >= 0.999) span = 1.0;
      float flicker = 0.78 + 0.22 * sin(tm * 27.0 + sd * 6.283 + t * 9.0);
      a = clamp((core * 1.22 + glow + fork + fork2) * rootFade * tipFade * span * flicker, 0.0, 1.5);
    } else {
      // flame blob (hotter core)
      a = pow(max(0.0, 1.0 - d), 1.5) + exp(-d*d*7.0) * 0.6;
    }
  }
  a = clamp(a, 0.0, 1.5);
  float rearFade = smoothstep(0.60, 0.92, vAxis);
  if (vKind > 0.5 && vKind < 1.5) a *= mix(1.0, 0.58, rearFade);
  else if (vKind > 12.5 && vKind < 13.5) a *= mix(1.0, 0.6, rearFade);
  else if (vKind > 20.5 && vKind < 21.5) a *= mix(1.0, 0.55, rearFade);
  float cov = a * vColor.a;
  vec3 rgb = vColor.rgb;
  if (vKind > 15.5 && vKind < 27.5) {
    float peak = max(max(rgb.r, rgb.g), rgb.b);
    if (hotCore > 0.001) {
      // Kinetic impact kinds keep a warm amber-white hot core (never a pure white blob);
      // sparks use a golden-amber hot head so L3 reads as embers, not white shards.
      vec3 hot = (vKind > 21.5 && vKind < 26.5)
        ? ((vKind > 24.5 && vKind < 25.5) ? vec3(1.90, 1.24, 0.50) : vec3(2.15, 1.82, 1.22))
        : vec3(2.2, 2.2, 2.2);
      rgb = mix(rgb, hot, clamp(hotCore, 0.0, 1.0));
    }
    if (vKind > 21.5 && vKind < 26.5) {
      // Kinetic edge treatment: lit warm rim on dark debris (capped <= 0.64, no emission),
      // subtle warm edge lift on glowing wedges/streaks/sparks that keeps preset theme hue.
      if (vKind > 25.5) {
        // Two-tone non-emissive chip: face uses the ramp colour at full value, shadow facet is
        // darkened, and the lit rim/crease lifts to a warm ember edge; late-life ember glow lets
        // the last sparse triangles read at +200ms without turning them emissive or blob-like.
        vec2 qd = vUV;
        float flipC = fract(vFx.w * 0.713 + vFx.x * 0.65) < 0.5 ? 1.0 : -1.0;
        float faceC = step(0.0, qd.x * flipC + qd.y * 0.18);
        float ageE = clamp(vFx.x, 0.0, 1.0);
        float glowE = smoothstep(0.35, 0.88, ageE);
        // R5: warm dark-orange semi-transparent fill (readable ember at +200ms without
        // emission) + thicker warm rim capped below 0.9 so it never becomes a bright blob.
        vec3 fillC = rgb * 1.62 + vec3(0.19, 0.070, 0.022) + glowE * vec3(0.15, 0.062, 0.021);
        vec3 shadeC = fillC * 0.56;
        vec3 rimC = min(fillC * (1.34 + 0.42 * glowE) + vec3(0.14, 0.068, 0.028) + glowE * vec3(0.11, 0.045, 0.016), vec3(0.88 + 0.10 * glowE, 0.52, 0.26));
        rgb = mix(mix(shadeC, fillC, faceC), rimC, clamp(edgeMask, 0.0, 1.0) * 0.90);
        rgb = mix(rgb, rimC, glowE * 0.22);
        rgb = min(rgb, vec3(1.35));
      } else if (vKind > 21.5 && vKind < 22.5) {
        // 22 Contact light: hot contact centre -> amber rim -> ember forward flare (never a bead).
        float gst = clamp(0.5 + 0.5 * vUV.y, 0.0, 1.0);
        // Outer halo stays amber; only the small inner contact spot mixes toward warm white.
        float heat = 1.0 - smoothstep(0.04, 0.34, length(vUV * vec2(1.32, 0.86)));
        rgb = mix(vec3(1.35, 0.74, 0.24), rgb, clamp(heat * 0.88, 0.0, 1.0));
        rgb = mix(rgb, vec3(1.45, 1.04, 0.52), 0.20 * heat * smoothstep(0.0, 0.45, gst + 0.22));
        rgb = mix(rgb, vec3(1.35, 0.68, 0.22), smoothstep(0.55, 1.0, gst) * 0.42);
        rgb = mix(rgb, vec3(1.35, 0.82, 0.36), clamp(edgeMask, 0.0, 1.0) * 0.45);
        rgb = min(rgb, vec3(2.2));
      } else {
        // 23/24/25 heat gradient along length: hot root -> amber body -> orange-red ember tip,
        // plus a lit warm edge; alpha tails fade out in shape/cov so the tip reads transparent,
        // not a flat solid sheet. Root colours derive from each theme ramp to keep preset hues.
        float gst = clamp(0.5 + 0.5 * vUV.y, 0.0, 1.0);
        // R5: keep the hot root amber-gold instead of pale yellow so stacked peak wedges read
        // as layered glowing material and never fuse into a white-yellow blob.
        vec3 hotC = min(rgb * 1.10 + vec3(0.05, 0.020, 0.006), vec3(1.35, 0.76, 0.30));
        vec3 emberC = rgb * vec3(0.78, 0.50, 0.38);
        vec3 gcol = mix(hotC, rgb, smoothstep(0.0, 0.36, gst));
        gcol = mix(gcol, emberC, smoothstep(0.46, 0.94, gst));
        if (vKind > 22.5 && vKind < 23.5) {
          cov *= mix(1.0, 0.42, smoothstep(0.52, 1.0, gst));
          // R5 wedge edge bloom + inner spine: lift the rim and inner line toward warm
          // amber-orange (capped <= 1.35) so the blade keeps material depth without a white blob.
          float em = clamp(edgeMask, 0.0, 1.0);
          gcol = mix(gcol, min(gcol * 1.16 + vec3(0.06, 0.025, 0.006), vec3(1.32)), em * 0.58);
          gcol += vec3(0.020, 0.009, 0.003) * em;
        } else if (vKind > 23.5 && vKind < 24.5) {
          cov *= mix(1.0, 0.32, smoothstep(0.35, 1.0, gst));
          gcol = mix(gcol, min(gcol * 1.18 + vec3(0.05, 0.020, 0.006), vec3(1.35)), clamp(edgeMask, 0.0, 1.0) * 0.55);
        } else {
          cov *= mix(1.0, 0.45, smoothstep(0.55, 1.0, gst));
          gcol = mix(gcol, min(gcol * 1.22 + vec3(0.06, 0.030, 0.010), vec3(1.35)), clamp(edgeMask, 0.0, 1.0) * 0.60);
        }
        rgb = min(gcol, vec3(1.35));
      }
      // R6: fast tier has no HDR/bloom; keep the amber strike readable with a modest warm lift
      // (still warm-coloured, never white-hot).
      if (uFxTier < 0.5) rgb *= 1.3;
    } else if (vFx2.w > 0.5) {
      // Sharp neon magenta #FF007F eroded-edge / outer-rim tint, capped to role peak.
      vec3 mag = vec3(peak, 0.0, peak * 0.5);
      rgb = mix(rgb, mag, clamp(edgeMask, 0.0, 1.0));
    }
  } else if (hotCore > 0.001) rgb = mix(rgb, vec3(2.05, 2.15, 2.2), clamp(hotCore, 0.0, 0.9));
  if (uFxTier > 0.5 && vKind < 15.5) {
    float ero = vFx.y;
    float dis = vFx.z;
    if (ero > 0.001 || dis > 0.001) {
      vec2 nuv = vUV * 0.85 + vFx.w * vec2(0.37, 0.71) + vFx2.w * uFxTime * vec2(0.45, 0.25);
      nuv += dis * 0.22 * vec2(vUV.y, -vUV.x);
      float n = texture(uFxNoise, nuv).r;
      float edge = 0.0;
      if (ero > 0.001) {
        float cut = ero * smoothstep(0.40, 1.0, vFx.x);
        float keep = smoothstep(cut - 0.12, cut + 0.12, n);
        edge = keep * (1.0 - smoothstep(cut + 0.08, cut + 0.24, n));
        cov *= keep;
      }
      cov *= mix(1.0, 0.75 + 0.35 * n, dis * 0.5);
      rgb += edge * (vColor.rgb * 1.45 + vec3(0.35, 0.22, 0.10));
    }
    if (vFx2.x > 0.001) {
      float nz = sqrt(max(0.0, 1.0 - dot(vUV, vUV)));
      float rim = pow(1.0 - clamp(nz, 0.0, 1.0), 3.0) * vFx2.x;
      rim *= smoothstep(1.02, 0.82, d);
      rgb += (vColor.rgb * 0.9 + vec3(0.12, 0.14, 0.18)) * rim;
    }
  }
  if (vFx2.z < 0.5) outColor = vec4(rgb * cov, 0.0);
  else outColor = vec4(rgb * cov, clamp(cov, 0.0, 0.85));
}`;

const FS_DISTORT = `#version 300 es
precision highp float;
in vec2 vUV; in vec4 vColor; in vec4 vFx2;
out vec4 outColor;
void main(){
  float d = length(vUV);
  float m = smoothstep(1.0, 0.15, d) * vColor.a;
  vec2 dir = vUV / max(d, 1e-4);
  float str = clamp(vFx2.y, 0.0, 2.0) * m;
  outColor = vec4(dir * str * 0.5, 0.0, m);
}`;

const VS_RAIN = `#version 300 es
layout(location=0) in vec4 aSeed;
uniform mat4 uVP; uniform vec3 uCamPos, uCamRight, uCamUp, uCamForward;
uniform float uTime, uSpeed, uRainAmount, uEnvRainStreak;
out vec2 vUV; out float vFade;
void main(){
  vec3 box = vec3(76.0, 32.0, 110.0);
  float spd = 26.0 + aSeed.w * 18.0;
  vec3 rel;
  rel.x = fract(aSeed.x + uTime * (0.8 + aSeed.w*0.4)) * box.x - box.x*0.5;
  rel.y = mod(aSeed.y * box.y - uTime * spd, box.y);
  rel.z = fract(aSeed.z + uTime * 0.01) * box.z;
  vec3 base;
  base.x = uCamPos.x + rel.x;
  base.y = uCamPos.y - 11.0 + rel.y;
  float ahead = rel.z;
  // align box with camera forward so rain always fills the view
  vec3 fwdFlat = normalize(vec3(uCamForward.x, 0.0, uCamForward.z) + vec3(0.0,0.0,1e-4));
  base.xz = uCamPos.xz + fwdFlat.xz * (ahead - 14.0) + vec2(-fwdFlat.z, fwdFlat.x) * rel.x;
  vec3 dir = normalize(vec3(0.32, -1.0, 0.18));
  float len = (1.0 + aSeed.w * 1.4 + uSpeed * 2.6) * uEnvRainStreak;
  int ci = gl_VertexID % 6;
  float t = (ci==2 || ci==4 || ci==5) ? 1.0 : 0.0;
  float side = (ci==0 || ci==3 || ci==5) ? -1.0 : 1.0;
  vec3 center = base + dir * len * 0.5;
  vec3 viewDir = normalize(uCamPos - center);
  vec3 axis = normalize(dir - viewDir * dot(dir, viewDir) + vec3(0.0,1e-5,0.0));
  vec3 sideAxis = normalize(cross(axis, viewDir));
  float width = 0.016 + aSeed.w * 0.018 + uSpeed * 0.012;
  vec3 wp = base + dir * len * t + sideAxis * side * width;
  vUV = vec2(side, t);
  float dist = length(uCamPos - center);
  vFade = smoothstep(0.8, 3.0, dist) * (1.0 - smoothstep(70.0, 95.0, dist)) * uRainAmount;
  gl_Position = uVP * vec4(wp, 1.0);
}`;

const FS_RAIN = `#version 300 es
precision highp float;
in vec2 vUV; in float vFade;
out vec4 outColor;
uniform vec3 uRainColor;
uniform float uPerfMode, uEnvRainStreak;
void main(){
  float edge = 1.0 - abs(vUV.x);
  float taper = smoothstep(0.0, 0.15, vUV.y) * (1.0 - smoothstep(0.7, 1.0, vUV.y));
  float a = edge * edge * taper * vFade * (uPerfMode > 0.5 ? 0.88 : 1.0) * clamp(uEnvRainStreak, 0.0, 1.6);
  outColor = vec4(uRainColor * a, 1.0);
}`;

// ---- post-processing shaders ----
const FS_BRIGHT = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 outColor;
uniform sampler2D uTex; uniform vec2 uTexel; uniform float uThreshold;
vec3 tap(vec2 uv){ return texture(uTex, uv).rgb; }
void main(){
  vec3 c = tap(vUV) * 0.25;
  c += tap(vUV + uTexel*vec2(1.0, 1.0)) * 0.1875;
  c += tap(vUV + uTexel*vec2(-1.0, 1.0)) * 0.1875;
  c += tap(vUV + uTexel*vec2(1.0, -1.0)) * 0.1875;
  c += tap(vUV + uTexel*vec2(-1.0, -1.0)) * 0.1875;
  c = max(c, vec3(0.0));
  float lum = max(c.r, max(c.g, c.b));
  float knee = 0.55;
  float soft = clamp(lum - uThreshold + knee, 0.0, 2.0*knee);
  soft = soft*soft / (4.0*knee + 1e-4);
  float contrib = max(soft, lum - uThreshold) / max(lum, 1e-4);
  c = min(c * contrib, vec3(24.0));
  outColor = vec4(c, 1.0);
}`;

const FS_BLUR = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 outColor;
uniform sampler2D uTex; uniform vec2 uDir;
void main(){
  vec3 c = texture(uTex, vUV).rgb * 0.227027;
  c += texture(uTex, vUV + uDir*1.3846).rgb * 0.316216;
  c += texture(uTex, vUV - uDir*1.3846).rgb * 0.316216;
  c += texture(uTex, vUV + uDir*3.2308).rgb * 0.070270;
  c += texture(uTex, vUV - uDir*3.2308).rgb * 0.070270;
  outColor = vec4(c, 1.0);
}`;

const FS_DOWN = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 outColor;
uniform sampler2D uTex; uniform vec2 uTexel;
void main(){
  vec3 c = texture(uTex, vUV + uTexel*vec2(-1.0,-1.0)).rgb;
  c += texture(uTex, vUV + uTexel*vec2(1.0,-1.0)).rgb;
  c += texture(uTex, vUV + uTexel*vec2(-1.0,1.0)).rgb;
  c += texture(uTex, vUV + uTexel*vec2(1.0,1.0)).rgb;
  outColor = vec4(c*0.25, 1.0);
}`;

const FS_STREAK = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 outColor;
uniform sampler2D uTex; uniform vec2 uDir;
void main(){
  // Unrolled 9-tap Gaussian anamorphic blur; bilinear taps at 1.4/3.3/5.4/7.6
  // fold pairs of texels per fetch (~2.5x faster than the old 17-tap loop).
  vec3 c = texture(uTex, vUV).rgb * 0.1373;
  c += texture(uTex, vUV + uDir*1.4).rgb * 0.2345;
  c += texture(uTex, vUV - uDir*1.4).rgb * 0.2345;
  c += texture(uTex, vUV + uDir*3.3).rgb * 0.1304;
  c += texture(uTex, vUV - uDir*3.3).rgb * 0.1304;
  c += texture(uTex, vUV + uDir*5.4).rgb * 0.0546;
  c += texture(uTex, vUV - uDir*5.4).rgb * 0.0546;
  c += texture(uTex, vUV + uDir*7.6).rgb * 0.0118;
  c += texture(uTex, vUV - uDir*7.6).rgb * 0.0118;
  outColor = vec4(c, 1.0);
}`;

const FS_COMPOSITE = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 outColor;
uniform sampler2D uScene, uB0, uB1, uB2, uB3, uStreak, uDistort;
uniform vec2 uRes;
uniform int uBlurTaps, uBloomCount;
uniform float uUseStreak, uPerfMode;
uniform float uTime, uSpeed, uBoost, uSpeedLines, uHit, uFlash, uDamage, uGlitch, uLetterbox, uSlowMo, uChroma, uExposure, uFade, uFocus;
uniform float uPreviewCompare, uPreviewSplit, uBloomAmt, uStreakAmt, uSatAmt, uVignetteAmt, uGrainAmt, uPreviewShake, uPreviewFovKick, uDistortStrength;
${GLSL_COMMON_NOISE}
float hash21b(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
vec3 ACES(vec3 x){
  x = max(x, vec3(0.0));
  return clamp((x*(2.51*x + 0.03)) / (x*(2.43*x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 sampleScene(vec2 uv, vec2 off){
  uv = clamp(uv, 0.0008, 0.9992);
  return vec3(
    texture(uScene, clamp(uv + off, 0.0008, 0.9992)).r,
    texture(uScene, uv).g,
    texture(uScene, clamp(uv - off, 0.0008, 0.9992)).b
  );
}
void main(){
  vec2 rawUV = vUV;
  vec2 uv = vUV;
  if (uPreviewFovKick > 0.0001) uv = (uv - 0.5) / (1.0 + uPreviewFovKick * 0.08) + 0.5;
  if (uPreviewShake > 0.0001) uv += vec2(sin(uTime*73.0), cos(uTime*61.0)) * uPreviewShake;
  if (uDistortStrength > 0.0001) {
    vec2 dist = (texture(uDistort, vUV).rg - 0.5) * uDistortStrength;
    uv = clamp(uv + dist, 0.0008, 0.9992);
  }
  vec2 c = uv - 0.5;
  float aspect = uRes.x / uRes.y;
  // glitch horizontal slices (controlled stacking: fx curve drives, never full-screen)
  float glitchAmt = clamp(uGlitch*0.82 + uHit*0.16, 0.0, 0.86);
  if (glitchAmt > 0.01) {
    float band = floor(uv.y * (18.0 + 8.0*sin(uTime*3.0)));
    float h = hash21b(vec2(band, floor(uTime*24.0)));
    if (h > 0.70 - glitchAmt*0.38) uv.x += (hash21b(vec2(band + 7.0, floor(uTime*30.0))) - 0.5) * 0.085 * glitchAmt;
  }
  vec2 dir = uv - 0.5;
  float rlen = length(dir) + 1e-5;
  vec2 rdir = dir / rlen;
  float caBase = 0.00035 + uChroma * 0.0022 + uBoost * 0.0008 + uHit * 0.0036;
  caBase = min(caBase, 0.0028);
  vec2 caOff = rdir * caBase * (0.35 + length(c) * 1.5);
  float blurStrength = clamp(uSpeed * 0.009 + uBoost * 0.016 + uHit * 0.004, 0.0, 0.045);
  vec3 col;
  if (uBlurTaps <= 1) {
    // fast tier (or calm high frames): one scene fetch, split RGB only on strong chroma
    if (caBase > 0.0012 && uPerfMode < 0.5) {
      col = sampleScene(uv, caOff);
    } else {
      col = texture(uScene, clamp(uv, 0.0008, 0.9992)).rgb;
    }
  } else {
    col = vec3(0.0); float wsum = 0.0;
    for (int i = 0; i < 6; i++) {
      if (i >= uBlurTaps) break;
      float t = float(i) / float(max(uBlurTaps - 1, 1));
      vec2 suv = 0.5 + dir * (1.0 - blurStrength * t);
      float w = 1.0 - t * 0.4;
      // Chroma split on the first tap (and last tap on ultra's 6-tap path); high stays lean.
      bool chromaTap = (uPerfMode < 0.5 && caBase > 0.001) && (i == 0 || (i >= uBlurTaps - 1 && uBlurTaps > 3));
      col += (chromaTap ? sampleScene(suv, caOff * (1.0 - t*0.35)) : texture(uScene, clamp(suv, 0.0008, 0.9992)).rgb) * w;
      wsum += w;
    }
    col /= wsum;
  }
  // bloom combine (gated on active pyramid levels: 4 / 3 / 1)
  vec3 bloom;
  if (uBloomCount > 3) {
    bloom = texture(uB0, vUV).rgb*0.30 + texture(uB1, vUV).rgb*0.27 + texture(uB2, vUV).rgb*0.23 + texture(uB3, vUV).rgb*0.19;
  } else if (uBloomCount > 2) {
    bloom = texture(uB0, vUV).rgb*0.375 + texture(uB1, vUV).rgb*0.3375 + texture(uB2, vUV).rgb*0.2875;
  } else {
    bloom = texture(uB0, vUV).rgb;
  }
  float bloomAmt = uBloomAmt;
  col += bloom * bloomAmt;
  if (uUseStreak > 0.5) {
    vec3 streak = texture(uStreak, vUV).rgb;
    col += streak * vec3(0.42, 0.72, 1.12) * uStreakAmt;
  }
  // anime speed lines during boost (preview stages isolate this to post.speed-lines)
  if (uSpeedLines > 0.01) {
    float ang = atan(c.y, c.x);
    float rad = length(vec2(c.x*aspect*0.75, c.y));
    float lines = 58.0;
    float a01 = (ang / 6.2831853 + 0.5) * lines;
    float id = floor(a01); float f = fract(a01);
    float h = hash21b(vec2(id, floor(uTime*18.0)));
    float present = step(0.60, h);
    float thin = smoothstep(0.13, 0.0, abs(f - 0.5)) * smoothstep(0.30, 0.52, rad) * smoothstep(0.74, 0.50, rad);
    float flick = 0.55 + 0.45*sin(uTime*21.0 + id*3.0);
    col += vec3(0.55, 0.82, 1.15) * thin * present * flick * uSpeedLines * 0.32;
  }
  col *= 1.0 + uBoost * 0.04;
  col *= uExposure;
  // ACES tonemap
  col = ACES(col);
  // grading: cool shadows, warm magenta highlights, extra saturation
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, col * vec3(0.92, 1.02, 1.12), smoothstep(0.38, 0.0, luma) * 0.5);
  col = mix(col, col * vec3(1.07, 0.99, 0.97), smoothstep(0.52, 1.0, luma) * 0.38);
  luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, uSatAmt);
  col = clamp(col, 0.0, 1.0);
  col = mix(col, col*col*(3.0 - 2.0*col), 0.34);
  // vignette
  float vig = smoothstep(0.28, 0.95, length(vec2(c.x*aspect*0.78, c.y)));
  col *= 1.0 - vig * clamp(uVignetteAmt - 0.5, 0.0, 4.0);
  col *= 1.0 - vig*0.5;
  // damage edge pulse
  float edge = smoothstep(0.36, 0.86, length(vec2(c.x*aspect*0.82, c.y)));
  col += vec3(1.0, 0.04, 0.07) * edge * uDamage * (0.55 + 0.35*sin(uTime*10.0));
  // slow-mo cool grade
  if (uSlowMo > 0.001) {
    float l2 = dot(col, vec3(0.3, 0.59, 0.11));
    col = mix(col, vec3(l2) * vec3(0.82, 0.95, 1.12), uSlowMo*0.42);
    col += vec3(0.025, 0.05, 0.1) * uSlowMo * (1.0 - edge);
  }
  // hit flash (toned down full-screen white stacking)
  col = mix(col, vec3(1.0, 0.9, 0.96), clamp(uHit*0.18, 0.0, 0.38));
  col += vec3(1.0, 0.95, 0.9) * uFlash * 0.55;
  // grain + scanlines + subtle dithering (skipped on fast tier)
  if (uPerfMode < 0.5) {
    float g = hash21b(uv*uRes + fract(uTime)*73.0);
    col += (g - 0.5) * uGrainAmt;
    col *= 1.0 - clamp(uGrainAmt - 0.04, 0.0, 0.3) * 1.8 * (0.5 + 0.5*sin(uv.y*uRes.y*3.14159));
    col *= 0.978 + 0.022*sin(uv.y*uRes.y*3.14159);
  }
  // letterbox
  if (uLetterbox > 0.001) {
    float bars = step(uv.y, 0.085*uLetterbox) + step(1.0 - 0.085*uLetterbox, uv.y);
    col = mix(col, vec3(0.0), clamp(bars, 0.0, 1.0));
  }
  col = mix(col, vec3(0.0), clamp(uFade, 0.0, 1.0));
  col = clamp(col, 0.0, 1.0);
  if (uPreviewCompare > 0.5) {
    vec3 raw = texture(uScene, clamp(rawUV, 0.0008, 0.9992)).rgb;
    float left = step(rawUV.x, uPreviewSplit);
    col = mix(col, raw, left);
    float line = 1.0 - smoothstep(0.0005, 0.0016, abs(rawUV.x - uPreviewSplit));
    col = mix(col, vec3(0.92, 0.94, 0.96), line * 0.9);
  }
  outColor = vec4(col, 1.0);
}`;

const FS_PREVIEW_CARD = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 outColor;
uniform float uMode, uTime, uShake, uFovKick, uVariant;
${GLSL_COMMON_NOISE}
void main(){
  vec2 uv = vUV;
  if (uMode < 0.5) {
    // minimal deep-gray highlight carrier for post-processing (no generic color bars)
    uv = (uv - 0.5) / (1.0 + max(0.0, uFovKick) * 0.08) + 0.5;
    uv += vec2(sin(uTime*73.0), cos(uTime*61.0)) * uShake * 0.012;
    vec3 bg = mix(vec3(0.034,0.036,0.042), vec3(0.068,0.071,0.080), clamp(uv.y, 0.0, 1.0));
    bg += vec3(0.06,0.063,0.072) * smoothstep(0.02, 0.0, abs(uv.y - 0.24));
    if (uVariant > 0.5) {
      // horizontal light strips for streak showcase
      for (int i = 0; i < 4; i++) {
        float fi = float(i);
        float y = 0.30 + fi * 0.13;
        float ex = smoothstep(0.06 + fi*0.03, 0.32, uv.x) * (1.0 - smoothstep(0.68 - fi*0.02, 0.94, uv.x));
        float bar = exp(-pow((uv.y - y) * (160.0 - fi*22.0), 2.0)) * ex;
        vec3 sc = i == 0 ? vec3(1.65,1.35,0.95) : i == 1 ? vec3(0.55,1.35,1.85) : i == 2 ? vec3(1.65,0.55,1.15) : vec3(0.9,1.5,1.6);
        bg += sc * bar * (1.6 + fi*0.15);
      }
      float core = exp(-pow(length((uv - vec2(0.5,0.60))*vec2(1.7,1.0))*4.2, 2.0));
      bg += vec3(1.45,1.3,1.15) * core * 1.5;
    } else {
      // neon highlight motif with HDR accents
      vec2 g = abs(fract(uv*vec2(12.0,7.0))-0.5);
      bg += vec3(0.045)*smoothstep(0.475,0.5,max(g.x,g.y));
      float h1 = exp(-pow(length((uv-vec2(0.28,0.62))*vec2(1.78,1.0))*7.5, 2.0));
      float h2 = exp(-pow(length((uv-vec2(0.70,0.58))*vec2(1.78,1.0))*8.5, 2.0));
      float h3 = exp(-pow(length((uv-vec2(0.50,0.80))*vec2(1.78,1.0))*12.0, 2.0));
      bg += vec3(1.55,1.28,1.05)*h1*1.45 + vec3(0.45,1.20,1.60)*h2*1.35 + vec3(1.55,0.52,1.20)*h3*1.15;
      float strip = exp(-pow((uv.y - 0.42)*24.0, 2.0)) * smoothstep(0.08,0.22,uv.x) * (1.0 - smoothstep(0.78,0.92,uv.x));
      bg += vec3(1.0,0.55,0.35) * strip * 0.9;
    }
    outColor = vec4(bg, 1.0);
  } else if (uMode < 1.5) {
    // minimal horizon + dark floor grid spatial reference for env components
    vec3 col = vec3(0.038,0.041,0.048);
    col += vec3(0.22,0.25,0.30)*smoothstep(0.008,0.0,abs(uv.y-0.38))*0.5;
    if (uv.y < 0.38) {
      float d = 0.38 - uv.y;
      float z = 0.06 / max(d, 0.02);
      float lz = abs(fract(z*0.18)-0.5);
      float gx = abs(fract((uv.x-0.5)*24.0/(0.5+d*2.5))-0.5);
      float line = min(smoothstep(0.48,0.5,gx), smoothstep(0.47,0.5,lz));
      col += vec3(0.18,0.21,0.26)*line*(0.8-d);
    }
    outColor = vec4(col, 1.0);
  } else {
    // dark neutral studio backdrop for carrier shots
    vec2 c = uv - 0.5;
    vec3 col = mix(vec3(0.052,0.055,0.062), vec3(0.024,0.026,0.032), smoothstep(0.0,0.75,length(vec2(c.x*1.2,c.y))));
    col += vec3(0.08,0.085,0.095)*smoothstep(0.02,0.0,abs(uv.y-0.18))*0.35;
    outColor = vec4(col, 1.0);
  }
}`;

const FS_PLATE = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 outColor;
uniform sampler2D uTex;
uniform float uStyle;
uniform vec2 uTexel;
vec3 gradePlate(vec3 c, float bright, float sat, float contrast){
  c *= bright;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, sat);
  c = (c - 0.5) * contrast + 0.5;
  return clamp(c, 0.0, 1.0);
}
void main(){
  if (uStyle < 0.5) {
    outColor = vec4(texture(uTex, clamp(vUV, 0.0005, 0.9995)).rgb, 1.0);
    return;
  }
  if (uStyle < 1.5) {
    outColor = vec4(gradePlate(texture(uTex, clamp(vUV, 0.0005, 0.9995)).rgb, 0.68, 0.68, 0.96), 1.0);
    return;
  }
  vec2 t = uTexel * 1.3;
  vec3 sum = texture(uTex, clamp(vUV, 0.0005, 0.9995)).rgb * 0.24;
  sum += (texture(uTex, clamp(vUV + vec2(t.x, 0.0), 0.0005, 0.9995)).rgb
        + texture(uTex, clamp(vUV - vec2(t.x, 0.0), 0.0005, 0.9995)).rgb
        + texture(uTex, clamp(vUV + vec2(0.0, t.y), 0.0005, 0.9995)).rgb
        + texture(uTex, clamp(vUV - vec2(0.0, t.y), 0.0005, 0.9995)).rgb) * 0.13;
  sum += (texture(uTex, clamp(vUV + t, 0.0005, 0.9995)).rgb
        + texture(uTex, clamp(vUV - t, 0.0005, 0.9995)).rgb
        + texture(uTex, clamp(vUV + vec2(t.x, -t.y), 0.0005, 0.9995)).rgb
        + texture(uTex, clamp(vUV + vec2(-t.x, t.y), 0.0005, 0.9995)).rgb) * 0.06;
  outColor = vec4(gradePlate(sum, 0.46, 0.32, 0.86), 1.0);
}`;

// ---------------------------------------------------------------------------
// Target management
// ---------------------------------------------------------------------------
function createTexture2D(gl, w, h, internal, filter = gl.LINEAR) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, R.hdr && internal === gl.RGBA16F ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}
function createColorTarget(gl, w, h, withDepth = false, useHdr = R.hdr) {
  w = Math.max(1, w); h = Math.max(1, h);
  const hdr = !!(R.hdr && useHdr);
  const internal = hdr ? gl.RGBA16F : gl.RGBA8;
  const type = hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  let depthRB = null;
  if (withDepth) {
    depthRB = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthRB);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRB);
  }
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (status !== gl.FRAMEBUFFER_COMPLETE) console.warn('FBO incomplete', status, w, h, withDepth);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex, depthRB, w, h };
}
function createMSAATarget(gl, w, h, samples, useHdr = R.hdr) {
  w = Math.max(1, w); h = Math.max(1, h);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  const internal = (R.hdr && useHdr) ? gl.RGBA16F : gl.RGBA8;
  const colorRB = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, colorRB);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, internal, w, h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colorRB);
  const depthRB = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depthRB);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRB);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(fbo); gl.deleteRenderbuffer(colorRB); gl.deleteRenderbuffer(depthRB);
    return null;
  }
  return { fbo, colorRB, depthRB, w, h, samples };
}
function destroyTarget(t) {
  if (!t) return;
  const gl = R.gl;
  if (t.fbo) gl.deleteFramebuffer(t.fbo);
  if (t.tex) gl.deleteTexture(t.tex);
  if (t.depthRB) gl.deleteRenderbuffer(t.depthRB);
  if (t.colorRB) gl.deleteRenderbuffer(t.colorRB);
}
function buildRenderTargets() {
  const gl = R.gl;
  const q = getQualityPreset();
  // 0 MSAA on fast skips both 4x VRAM and the multisample resolve blit.
  R.msaaSamples = q.msaaSamples > 1 ? Math.min(q.msaaSamples, R.maxSamples || 0) : 0;
  if (R.targets) {
    if (R.targets.scene) destroyTarget(R.targets.scene);
    if (R.targets.msaa) destroyTarget(R.targets.msaa);
    if (R.targets.distort) destroyTarget(R.targets.distort);
    if (R.targets.bloom) {
      for (let i = 0; i < R.targets.bloom.length; i++) {
        const l = R.targets.bloom[i];
        destroyTarget(l.a); destroyTarget(l.b); destroyTarget(l.out);
      }
    }
    if (R.targets.streakA) destroyTarget(R.targets.streakA);
    if (R.targets.streakB) destroyTarget(R.targets.streakB);
  }
  const resScale = q.resScale || 1.0;
  const useHdr = !!(R.hdr && q.useHdr !== false);
  const w = Math.max(320, Math.floor(R.rw * resScale));
  const h = Math.max(180, Math.floor(R.rh * resScale));
  const scene = createColorTarget(gl, w, h, true, useHdr);
  let msaa = null;
  if (R.msaaSamples > 1) msaa = createMSAATarget(gl, w, h, R.msaaSamples, useHdr);
  R.useMSAA = !!msaa;
  const levels = Math.max(1, Math.min(4, q.bloomLevels | 0));
  const fastQuarter = levels === 1;
  let distort = null;
  const fxTier = q.fxTier | 0;
  if (fxTier > 0 && (q.fxDistortCap | 0) > 0) {
    const div = fxTier >= 2 ? 4 : 8;
    distort = createColorTarget(gl, Math.max(2, Math.floor(w / div)), Math.max(2, Math.floor(h / div)), false, false);
  }
  R.targets = {
    scene, msaa, distort, bloom: [], streakA: null, streakB: null,
    bloomW: [], bloomH: [], bloomLevels: levels, useStreak: !!q.useStreak, fastQuarter, useHdr,
  };
  // fast tier: bright/bloom L0 starts at quarter-res (w/4 x h/4) for 16x less fillrate.
  let bw = fastQuarter ? Math.max(2, Math.floor(w / 4)) : w;
  let bh = fastQuarter ? Math.max(2, Math.floor(h / 4)) : h;
  for (let i = 0; i < levels; i++) {
    if (!fastQuarter) {
      bw = Math.max(2, Math.floor(bw / 2)); bh = Math.max(2, Math.floor(bh / 2));
    }
    R.targets.bloom.push({
      a: createColorTarget(gl, bw, bh, false, useHdr),
      b: createColorTarget(gl, bw, bh, false, useHdr),
      out: createColorTarget(gl, bw, bh, false, useHdr),
      w: bw, h: bh,
    });
    R.targets.bloomW.push(bw); R.targets.bloomH.push(bh);
  }
  if (q.useStreak) {
    const sw = Math.max(2, Math.floor(w / 4)), sh = Math.max(2, Math.floor(h / 4));
    R.targets.streakA = createColorTarget(gl, sw, sh, false, useHdr);
    R.targets.streakB = createColorTarget(gl, sw, sh, false, useHdr);
  }
}

function initFxNoiseTexture(gl) {
  const data = typeof fxMakeNoiseData === 'function' ? fxMakeNoiseData() : new Uint8Array(64 * 64 * 4);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  R.fxNoiseTex = tex;
  FX_FRAME.noiseReady = true;
  return tex;
}

function initRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) throw new Error('WebGL2 not supported');
  R.gl = gl; R.canvas = canvas;
  R.hdr = !!gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('OES_texture_float_linear');
  R.maxSamples = gl.getParameter(gl.MAX_SAMPLES) || 0;
  R.quality = loadQualitySelection();
  const initPreset = getQualityPreset();
  R.msaaSamples = initPreset.msaaSamples > 1 ? Math.min(initPreset.msaaSamples, R.maxSamples || 0) : 0;
  R.programs.sky = makeProgram(gl, 'sky', VS_FULLSCREEN, FS_SKY);
  R.programs.scene = makeProgram(gl, 'scene', VS_SCENE, FS_SCENE);
  R.programs.city = makeProgram(gl, 'city', VS_CITY, FS_CITY);
  R.programs.road = makeProgram(gl, 'road', VS_ROAD, FS_ROAD);
  R.programs.sign = makeProgram(gl, 'sign', VS_SIGN, FS_SIGN);
  R.programs.board = makeProgram(gl, 'board', VS_BOARD, FS_BOARD);
  R.programs.holo = makeProgram(gl, 'holo', VS_HOLO, FS_HOLO);
  R.programs.particle = makeProgram(gl, 'particle', VS_PARTICLE, FS_PARTICLE);
  R.programs.distort = makeProgram(gl, 'distort', VS_PARTICLE, FS_DISTORT);
  R.programs.rain = makeProgram(gl, 'rain', VS_RAIN, FS_RAIN);
  R.programs.shadow = makeProgram(gl, 'shadow', VS_SHADOW, FS_SHADOW);
  R.programs.bright = makeProgram(gl, 'bright', VS_FULLSCREEN, FS_BRIGHT);
  R.programs.blur = makeProgram(gl, 'blur', VS_FULLSCREEN, FS_BLUR);
  R.programs.down = makeProgram(gl, 'down', VS_FULLSCREEN, FS_DOWN);
  R.programs.streak = makeProgram(gl, 'streak', VS_FULLSCREEN, FS_STREAK);
  R.programs.composite = makeProgram(gl, 'composite', VS_FULLSCREEN, FS_COMPOSITE);
  R.programs.previewCard = makeProgram(gl, 'previewCard', VS_FULLSCREEN, FS_PREVIEW_CARD);
  R.programs.plate = makeProgram(gl, 'plate', VS_FULLSCREEN, FS_PLATE);
  R.quadVAO = gl.createVertexArray();
  // particle system + rain buffers + blob shadow batch
  initParticles(gl);
  initFxNoiseTexture(gl);
  initRain(gl);
  initShadowBatch(gl);
  resizeRenderer(canvas);
}

// Force GPU pipeline creation for the procedural particle/distortion programs at init,
// so the first combat hit presents its t=0 peak frame instead of dropping the first ~2 frames.
function warmParticlePipelines(gl) {
  try {
    const T = R.targets;
    if (!T) return;
    // Warm against the exact scene render target/state used by drawParticles so
    // the first combat hit doesn't pay GPU pipeline creation on its t=0 frame.
    const target = R.useMSAA ? T.msaa : T.scene;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.w, target.h);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.bindVertexArray(PARTS.vao);
    if (R.fxNoiseTex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, R.fxNoiseTex);
    }
    const pp = R.programs.particle;
    gl.useProgram(pp.program);
    u1i(pp, 'uFxNoise', 0);
    u1f(pp, 'uFxTier', getQualityPreset().fxTier | 0);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 1);
    if (T.distort) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.distort.fbo);
      gl.viewport(0, 0, T.distort.w, T.distort.h);
      const dp = R.programs.distort;
      gl.useProgram(dp.program);
      u1i(dp, 'uFxNoise', 0);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, 1);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.depthMask(true); gl.disable(gl.BLEND);
  } catch (e) { /* non-fatal */ }
}

function resizeRenderer(canvas) {
  canvas = canvas || R.canvas;
  const cw = Math.max(320, window.innerWidth), chh = Math.max(240, window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  R.cssW = cw; R.cssH = chh; R.dpr = dpr;
  R.dw = Math.floor(cw * dpr); R.dh = Math.floor(chh * dpr);
  const baseScale = (cw >= 2400 ? 0.85 : 1.0);
  R.rw = Math.max(320, Math.floor(cw * R.renderScale * baseScale));
  R.rh = Math.max(180, Math.floor(chh * R.renderScale * baseScale));
  if (canvas.width !== R.dw) canvas.width = R.dw;
  if (canvas.height !== R.dh) canvas.height = R.dh;
  buildRenderTargets();
  if (R.programs.particle && PARTS.vao) warmParticlePipelines(R.gl);
}

function setRenderScale(s) {
  s = clamp(s, 0.55, 1.2);
  if (Math.abs(s - R.renderScale) < 1e-9) return;
  R.renderScale = s;
  resizeRenderer(R.canvas);
  if (WORLD.atlasTex) { /* textures persist */ }
}

function createCanvasTexture(gl, canvas, flipY = true) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY ? 1 : 0);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  return tex;
}

// ---------------------------------------------------------------------------
// Particle system (instanced additive billboards)
// ---------------------------------------------------------------------------
const MAX_PARTS = 2600;
const DIST_MAX = 96;
const FX_FRAME = {
  distortionCount: 0, particleDrawCalls: 0, distortionDrawCalls: 0,
  vboRebuilds: 0, overflowEvictions: 0, coreEvictions: 0, noiseReady: false,
};
// Preallocated distortion small pool (same 25-float layout as PARTS.data).
const DIST = { data: new Float32Array(DIST_MAX * 25), count: 0 };
// Module-level scratch arrays for zero-GC phase/ramp sampling in prepareParticles.
const _fxScratchC0 = [0, 0, 0], _fxScratchC1 = [0, 0, 0], _fxScratchC2 = [0, 0, 0], _fxScratchOut = [0, 0, 0];
// Preallocated per-frame point-light uniform staging arrays (4 lights max).
const _fxLightPos = new Float32Array(12);
const _fxLightCol = new Float32Array(12);
const _fxLightRad = new Float32Array(4);
// Zero-GC Structure-of-Arrays particle pool: every field is a flat Float32Array.
const PARTS = {
  count: 0, capacity: MAX_PARTS, data: null, vao: null, vbo: null, drawCount: 0,
  px: new Float32Array(MAX_PARTS), py: new Float32Array(MAX_PARTS), pz: new Float32Array(MAX_PARTS),
  vx: new Float32Array(MAX_PARTS), vy: new Float32Array(MAX_PARTS), vz: new Float32Array(MAX_PARTS),
  life: new Float32Array(MAX_PARTS), maxLife: new Float32Array(MAX_PARTS),
  sx: new Float32Array(MAX_PARTS), sy: new Float32Array(MAX_PARTS),
  r: new Float32Array(MAX_PARTS), g: new Float32Array(MAX_PARTS), b: new Float32Array(MAX_PARTS), a: new Float32Array(MAX_PARTS),
  kind: new Float32Array(MAX_PARTS),
  grav: new Float32Array(MAX_PARTS), drag: new Float32Array(MAX_PARTS),
  gx: new Float32Array(MAX_PARTS), gy: new Float32Array(MAX_PARTS),
  rot: new Float32Array(MAX_PARTS), rvel: new Float32Array(MAX_PARTS),
  fpow: new Float32Array(MAX_PARTS), escale: new Float32Array(MAX_PARTS),
  baseA: new Float32Array(MAX_PARTS),
  r0: new Float32Array(MAX_PARTS), g0: new Float32Array(MAX_PARTS), b0: new Float32Array(MAX_PARTS),
  r1: new Float32Array(MAX_PARTS), g1: new Float32Array(MAX_PARTS), b1: new Float32Array(MAX_PARTS),
  r2: new Float32Array(MAX_PARTS), g2: new Float32Array(MAX_PARTS), b2: new Float32Array(MAX_PARTS),
  erosion: new Float32Array(MAX_PARTS), disturb: new Float32Array(MAX_PARTS), seed: new Float32Array(MAX_PARTS),
  fresnel: new Float32Array(MAX_PARTS), distort: new Float32Array(MAX_PARTS), mode: new Float32Array(MAX_PARTS),
  flow: new Float32Array(MAX_PARTS), p1: new Float32Array(MAX_PARTS), p2: new Float32Array(MAX_PARTS),
  p3: new Float32Array(MAX_PARTS), prio: new Float32Array(MAX_PARTS),
  jetX: new Float32Array(MAX_PARTS), jetY: new Float32Array(MAX_PARTS), jetZ: new Float32Array(MAX_PARTS),
  windX: new Float32Array(MAX_PARTS), windY: new Float32Array(MAX_PARTS), windZ: new Float32Array(MAX_PARTS),
  turb: new Float32Array(MAX_PARTS),
  owner: new Int16Array(MAX_PARTS),
  anch: new Int16Array(MAX_PARTS),
};
// Live exhaust anchors: anchored flame particles follow the current pipe-mouth world
// position (X/Y/lean included) instead of staying at stale spawn coordinates during strafing.
// Anchors are sampled once per simulation step; particles keep their relative jet velocity.
const FX_ANCHOR_MAX = 64;
const FX_ANCHORS = {
  step: 0,
  tick: new Int32Array(FX_ANCHOR_MAX).fill(-1048576),
  cx: new Float32Array(FX_ANCHOR_MAX), cy: new Float32Array(FX_ANCHOR_MAX), cz: new Float32Array(FX_ANCHOR_MAX),
  dx: new Float32Array(FX_ANCHOR_MAX), dy: new Float32Array(FX_ANCHOR_MAX), dz: new Float32Array(FX_ANCHOR_MAX),
  dirX: new Float32Array(FX_ANCHOR_MAX), dirY: new Float32Array(FX_ANCHOR_MAX), dirZ: new Float32Array(FX_ANCHOR_MAX),
};
function fxSetExhaustAnchor(id, x, y, z, dirX, dirY, dirZ) {
  id = id | 0;
  if (id <= 0 || id >= FX_ANCHOR_MAX) return;
  const A = FX_ANCHORS, t = A.step;
  if (A.tick[id] === t - 1) {
    A.dx[id] = x - A.cx[id]; A.dy[id] = y - A.cy[id]; A.dz[id] = z - A.cz[id];
  } else if (A.tick[id] !== t) {
    A.dx[id] = 0; A.dy[id] = 0; A.dz[id] = 0;
  }
  A.cx[id] = x; A.cy[id] = y; A.cz[id] = z;
  const dl = Math.sqrt(dirX * dirX + dirY * dirY + dirZ * dirZ);
  if (dl > 1e-5) { A.dirX[id] = dirX / dl; A.dirY[id] = dirY / dl; A.dirZ[id] = dirZ / dl; }
  A.tick[id] = t;
}
// Alive-particle count for one rider owner tag (per-rider constant FX budget scan).
function fxOwnerAlive(owner) {
  if (!PARTS.owner || !owner) return 0;
  const oa = PARTS.owner;
  let n = 0;
  for (let i = 0; i < PARTS.count; i++) if (oa[i] === owner) n++;
  return n;
}
// Compatibility shim: PARTS.list.length and PARTS.list.length = 0 stay O(1) & zero-GC.
const _partListShim = {
  get length() { return PARTS.count; },
  set length(v) { if (v <= 0) PARTS.count = 0; else if (v < PARTS.count) PARTS.count = v | 0; },
  filter(fn, thisArg) {
    const out = [];
    for (let i = 0; i < PARTS.count; i++) {
      const p = _partView(i);
      if (fn.call(thisArg, p, i, _partListShim)) out.push(p);
    }
    return out;
  },
};
function _partView(i) {
  const p = PARTS;
  return {
    x: p.px[i], y: p.py[i], z: p.pz[i], vx: p.vx[i], vy: p.vy[i], vz: p.vz[i],
    life: p.life[i], maxLife: p.maxLife[i], sx: p.sx[i], sy: p.sy[i],
    r: p.r[i], g: p.g[i], b: p.b[i], a: p.a[i], kind: p.kind[i],
    gravity: p.grav[i], drag: p.drag[i], growX: p.gx[i], growY: p.gy[i],
    rot: p.rot[i], rotVel: p.rvel[i], fadePow: p.fpow[i], endScale: p.escale[i],
    erosion: p.erosion[i], disturb: p.disturb[i], seed: p.seed[i], fresnel: p.fresnel[i],
    distort: p.distort[i], mode: p.mode[i], flow: p.flow[i], prio: p.prio[i], baseA: p.baseA[i],
    anchor: p.anch[i],
  };
}
PARTS.list = typeof Proxy === 'function'
  ? new Proxy(_partListShim, {
      get(target, prop, receiver) {
        if (typeof prop === 'string') {
          const idx = Number(prop);
          if (Number.isInteger(idx) && idx >= 0 && idx < PARTS.count) return _partView(idx);
        }
        return Reflect.get(target, prop, receiver);
      },
    })
  : _partListShim;

function initParticles(gl) {
  if (PARTS.vbo) FX_FRAME.vboRebuilds++;
  PARTS.data = new Float32Array(MAX_PARTS * 25);
  DIST.data = new Float32Array(DIST_MAX * 25);
  PARTS.count = 0;
  if (PARTS.owner) PARTS.owner.fill(0);
  PARTS.drawCount = 0;
  const vao = gl.createVertexArray(), vbo = gl.createBuffer();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, PARTS.data.byteLength, gl.DYNAMIC_DRAW);
  const stride = 25 * 4;
  let off = 0;
  const attr = (loc, n) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(loc, 1); off += n * 4; };
  attr(0, 3); attr(1, 3); attr(2, 4); attr(3, 4); attr(4, 4); attr(5, 4); attr(6, 3);
  gl.bindVertexArray(null);
  PARTS.vao = vao; PARTS.vbo = vbo;
}
// Priority eviction: Ambient(2) oldest -> Secondary(1) oldest -> Core(0) only for incoming Core.
// Lower priority incoming (Secondary/Ambient) can never overwrite Core slots.
function _pAcquireSlot(prio) {
  const q = getQualityPreset();
  const cap = Math.max(1, Math.min(MAX_PARTS, q.particleCap | 0 || MAX_PARTS));
  const count = PARTS.count;
  if (count < cap) { PARTS.count = count + 1; return count; }
  const prioA = PARTS.prio, lifeA = PARTS.life, maxA = PARTS.maxLife;
  let victim = -1, victimPrio = -1, victimAge = -1;
  for (let i = 0; i < count; i++) {
    const pr = prioA[i] | 0;
    if (pr < prio) continue;
    const ml = maxA[i];
    const age = ml > 0 ? 1 - lifeA[i] / ml : 1;
    if (pr > victimPrio || (pr === victimPrio && age > victimAge)) {
      victim = i; victimPrio = pr; victimAge = age;
    }
  }
  if (victim < 0) return -1;
  FX_FRAME.overflowEvictions++;
  if (victimPrio === 0) FX_FRAME.coreEvictions++;
  return victim;
}
function _pCopySlot(dst, src) {
  const p = PARTS;
  p.px[dst] = p.px[src]; p.py[dst] = p.py[src]; p.pz[dst] = p.pz[src];
  p.vx[dst] = p.vx[src]; p.vy[dst] = p.vy[src]; p.vz[dst] = p.vz[src];
  p.life[dst] = p.life[src]; p.maxLife[dst] = p.maxLife[src];
  p.sx[dst] = p.sx[src]; p.sy[dst] = p.sy[src];
  p.r[dst] = p.r[src]; p.g[dst] = p.g[src]; p.b[dst] = p.b[src]; p.a[dst] = p.a[src];
  p.kind[dst] = p.kind[src];
  p.grav[dst] = p.grav[src]; p.drag[dst] = p.drag[src];
  p.gx[dst] = p.gx[src]; p.gy[dst] = p.gy[src];
  p.rot[dst] = p.rot[src]; p.rvel[dst] = p.rvel[src];
  p.fpow[dst] = p.fpow[src]; p.escale[dst] = p.escale[src];
  p.baseA[dst] = p.baseA[src];
  p.r0[dst] = p.r0[src]; p.g0[dst] = p.g0[src]; p.b0[dst] = p.b0[src];
  p.r1[dst] = p.r1[src]; p.g1[dst] = p.g1[src]; p.b1[dst] = p.b1[src];
  p.r2[dst] = p.r2[src]; p.g2[dst] = p.g2[src]; p.b2[dst] = p.b2[src];
  p.erosion[dst] = p.erosion[src]; p.disturb[dst] = p.disturb[src]; p.seed[dst] = p.seed[src];
  p.fresnel[dst] = p.fresnel[src]; p.distort[dst] = p.distort[src]; p.mode[dst] = p.mode[src];
  p.flow[dst] = p.flow[src]; p.p1[dst] = p.p1[src]; p.p2[dst] = p.p2[src]; p.p3[dst] = p.p3[src];
  p.jetX[dst] = p.jetX[src]; p.jetY[dst] = p.jetY[src]; p.jetZ[dst] = p.jetZ[src];
  p.windX[dst] = p.windX[src]; p.windY[dst] = p.windY[src]; p.windZ[dst] = p.windZ[src];
  p.turb[dst] = p.turb[src];
  p.prio[dst] = p.prio[src];
  if (p.owner) p.owner[dst] = p.owner[src];
  if (p.anch) p.anch[dst] = p.anch[src];
}
function _trimParticlesToCap(cap) {
  cap = Math.max(1, Math.min(MAX_PARTS, cap | 0 || MAX_PARTS));
  while (PARTS.count > cap) {
    let victim = -1, bestPrio = -1, bestAge = -1;
    for (let i = 0; i < PARTS.count; i++) {
      const pr = PARTS.prio[i] | 0;
      const ml = PARTS.maxLife[i];
      const age = ml > 0 ? 1 - PARTS.life[i] / ml : 1;
      if (pr > bestPrio || (pr === bestPrio && age > bestAge)) {
        victim = i; bestPrio = pr; bestAge = age;
      }
    }
    const last = --PARTS.count;
    if (victim >= 0 && victim !== last) _pCopySlot(victim, last);
  }
}
// Core spawn: raw numeric parameters, zero object allocation (legacy 22-arg signature).
function _pSpawnRaw(x, y, z, vx, vy, vz, life, sx, sy, r, g, b, a, kind, gravity, drag, growX, growY, rot, rotVel, fadePow, endScale) {
  const idx = _pAcquireSlot(1);
  if (idx < 0) return -1;
  PARTS.px[idx] = x; PARTS.py[idx] = y; PARTS.pz[idx] = z;
  PARTS.vx[idx] = vx; PARTS.vy[idx] = vy; PARTS.vz[idx] = vz;
  PARTS.life[idx] = life; PARTS.maxLife[idx] = life;
  PARTS.sx[idx] = sx; PARTS.sy[idx] = sy;
  PARTS.r[idx] = r; PARTS.g[idx] = g; PARTS.b[idx] = b; PARTS.a[idx] = a;
  PARTS.kind[idx] = kind;
  PARTS.grav[idx] = gravity; PARTS.drag[idx] = drag;
  PARTS.gx[idx] = growX; PARTS.gy[idx] = growY;
  PARTS.rot[idx] = rot; PARTS.rvel[idx] = rotVel;
  PARTS.fpow[idx] = fadePow; PARTS.escale[idx] = endScale;
  PARTS.prio[idx] = 1; PARTS.mode[idx] = 0;
  PARTS.erosion[idx] = 0; PARTS.disturb[idx] = 0; PARTS.seed[idx] = 0;
  PARTS.fresnel[idx] = 0; PARTS.distort[idx] = 0; PARTS.flow[idx] = 0;
  PARTS.p1[idx] = 0; PARTS.p2[idx] = 0; PARTS.p3[idx] = 0;
  PARTS.jetX[idx] = 0; PARTS.jetY[idx] = 0; PARTS.jetZ[idx] = 0;
  PARTS.windX[idx] = 0; PARTS.windY[idx] = 0; PARTS.windZ[idx] = 0; PARTS.turb[idx] = 0;
  PARTS.baseA[idx] = a;
  PARTS.r0[idx] = r; PARTS.g0[idx] = g; PARTS.b0[idx] = b;
  PARTS.r1[idx] = r; PARTS.g1[idx] = g; PARTS.b1[idx] = b;
  PARTS.r2[idx] = r; PARTS.g2[idx] = g; PARTS.b2[idx] = b;
  if (PARTS.owner) PARTS.owner[idx] = 0;
  if (PARTS.anch) PARTS.anch[idx] = 0;
  return idx;
}
// Full FX spawn: raw numeric parameters, zero object allocation.
function _pSpawnFxRaw(x, y, z, vx, vy, vz, life, sx, sy, r, g, b, a, kind, gravity, drag, growX, growY, rot, rotVel, endScale, prio, mode, erosion, disturb, seed, fresnel, distort, flow, aEnd, iEnd, overshoot, r0, g0, b0, r1, g1, b1, r2, g2, b2, owner) {
  const idx = _pAcquireSlot(prio | 0);
  if (idx < 0) return -1;
  PARTS.px[idx] = x; PARTS.py[idx] = y; PARTS.pz[idx] = z;
  PARTS.vx[idx] = vx; PARTS.vy[idx] = vy; PARTS.vz[idx] = vz;
  PARTS.life[idx] = life; PARTS.maxLife[idx] = life;
  PARTS.sx[idx] = sx; PARTS.sy[idx] = sy;
  PARTS.r[idx] = r; PARTS.g[idx] = g; PARTS.b[idx] = b; PARTS.a[idx] = a;
  PARTS.kind[idx] = kind;
  PARTS.grav[idx] = gravity; PARTS.drag[idx] = drag;
  PARTS.gx[idx] = growX; PARTS.gy[idx] = growY;
  PARTS.rot[idx] = rot; PARTS.rvel[idx] = rotVel;
  PARTS.fpow[idx] = 0; PARTS.escale[idx] = endScale;
  PARTS.prio[idx] = prio | 0; PARTS.mode[idx] = mode | 0;
  PARTS.erosion[idx] = erosion; PARTS.disturb[idx] = disturb; PARTS.seed[idx] = seed;
  PARTS.fresnel[idx] = fresnel; PARTS.distort[idx] = distort; PARTS.flow[idx] = flow;
  PARTS.p1[idx] = aEnd; PARTS.p2[idx] = iEnd; PARTS.p3[idx] = overshoot;
  PARTS.jetX[idx] = 0; PARTS.jetY[idx] = 0; PARTS.jetZ[idx] = 0;
  PARTS.windX[idx] = 0; PARTS.windY[idx] = 0; PARTS.windZ[idx] = 0; PARTS.turb[idx] = 0;
  PARTS.baseA[idx] = a;
  PARTS.r0[idx] = r0; PARTS.g0[idx] = g0; PARTS.b0[idx] = b0;
  PARTS.r1[idx] = r1; PARTS.g1[idx] = g1; PARTS.b1[idx] = b1;
  PARTS.r2[idx] = r2; PARTS.g2[idx] = g2; PARTS.b2[idx] = b2;
  if (PARTS.owner) PARTS.owner[idx] = owner | 0;
  if (PARTS.anch) PARTS.anch[idx] = 0;
  return idx;
}
function pSpawn(x, y, z, vx, vy, vz, life, sx, sy, r, g, b, a, kind = 0, opts = null) {
  return _pSpawnRaw(x, y, z, vx, vy, vz, life, sx, sy, r, g, b, a, kind,
    opts ? (opts.gravity ?? 0) : 0,
    opts ? (opts.drag ?? 0) : 0,
    opts ? (opts.growX ?? 0) : 0,
    opts ? (opts.growY ?? 0) : 0,
    opts ? (opts.rot ?? 0) : 0,
    opts ? (opts.rotVel ?? 0) : 0,
    opts ? (opts.fadePow ?? 1.3) : 1.3,
    opts ? (opts.endScale ?? 1.0) : 1.0);
}
let _fxSimT = 0;
function updateParticles(dt) {
  fxGroundSigilTick(dt);
  fxShieldAuraTick(dt);
  fxArcaneSigilTick(dt);
  _fxSimT += dt;
  const simT = _fxSimT;
  const anch = PARTS.anch, A = FX_ANCHORS;
  const jetXA = PARTS.jetX, jetYA = PARTS.jetY, jetZA = PARTS.jetZ;
  const kindA = PARTS.kind, seedA = PARTS.seed;
  const windXA = PARTS.windX, windYA = PARTS.windY, windZA = PARTS.windZ, turbA = PARTS.turb;
  for (let i = 0; i < PARTS.count; i++) {
    const life = PARTS.life[i] - dt;
    if (life <= 0) {
      const last = --PARTS.count;
      if (i !== last) _pCopySlot(i, last);
      i--; continue;
    }
    PARTS.life[i] = life;
    PARTS.vy[i] -= PARTS.grav[i] * dt;
    const kd = kindA[i] | 0;
    let d;
    let analyticMul = 0;
    let preVx = 0, preVy = 0, preVz = 0;
    if (kd >= 16) {
      // Cyber-impact particles: exponential air drag (sharp initial stretch, quick slow-down).
      const dr = PARTS.drag[i];
      d = Math.exp(-dr * dt);
      // Slipstream wind vector (-z world travel direction) + per-particle turbulence.
      const wX = windXA[i], wY = windYA[i], wZ = windZA[i], tb = turbA[i];
      if (wX !== 0 || wY !== 0 || wZ !== 0 || tb !== 0) {
        let ax = wX, ay = wY, az = wZ;
        if (tb !== 0) {
          const ph = seedA[i];
          ax += tb * Math.sin(simT * 23.0 + ph * 5.1);
          ay += tb * Math.sin(simT * 19.0 + ph * 7.3) * 0.7;
          az += tb * Math.sin(simT * 17.0 + ph * 4.7);
        }
        PARTS.vx[i] += ax * dt; PARTS.vy[i] += ay * dt; PARTS.vz[i] += az * dt;
      }
      // KINETIC_STREAK analytic-drag displacement: v0*(1-exp(-drag*t))/drag, exact
      // across substeps (sum of per-step geometric series equals the closed form).
      if (kd === FX_SHAPE.KINETIC_STREAK && dr > 1e-6 && PARTS.grav[i] === 0 && wX === 0 && wY === 0 && wZ === 0 && tb === 0) {
        analyticMul = (1 - d) / dr;
        preVx = PARTS.vx[i]; preVy = PARTS.vy[i]; preVz = PARTS.vz[i];
      }
    } else {
      d = 1 - PARTS.drag[i] * dt; if (d < 0) d = 0;
    }
    PARTS.vx[i] *= d; PARTS.vy[i] *= d; PARTS.vz[i] *= d;
    const aid = anch ? (anch[i] | 0) : 0;
    if (aid > 0 && aid < FX_ANCHOR_MAX) {
      // Exhaust-anchored plasma: ride the pipe mouth delta only on steps where the
      // anchor was refreshed (emitter active); stale anchors must not keep applying
      // the last strafe delta to residual particles after boost ends or AI leaves LOD.
      const liveAnchor = A.tick[aid] === A.step;
      const adx = liveAnchor ? A.dx[aid] : 0, ady = liveAnchor ? A.dy[aid] : 0, adz = liveAnchor ? A.dz[aid] : 0;
      if (analyticMul > 0) {
        PARTS.px[i] += adx + preVx * analyticMul;
        PARTS.py[i] += ady + preVy * analyticMul;
        PARTS.pz[i] += adz + preVz * analyticMul;
      } else {
        PARTS.px[i] += adx + PARTS.vx[i] * dt;
        PARTS.py[i] += ady + PARTS.vy[i] * dt;
        PARTS.pz[i] += adz + PARTS.vz[i] * dt;
      }
      if (liveAnchor && (A.dirX[aid] !== 0 || A.dirY[aid] !== 0 || A.dirZ[aid] !== 0)) {
        jetXA[i] = A.dirX[aid]; jetYA[i] = A.dirY[aid]; jetZA[i] = A.dirZ[aid];
      }
    } else {
      if (analyticMul > 0) {
        PARTS.px[i] += preVx * analyticMul;
        PARTS.py[i] += preVy * analyticMul;
        PARTS.pz[i] += preVz * analyticMul;
      } else {
        PARTS.px[i] += PARTS.vx[i] * dt; PARTS.py[i] += PARTS.vy[i] * dt; PARTS.pz[i] += PARTS.vz[i] * dt;
      }
    }
    PARTS.sx[i] += PARTS.gx[i] * dt; PARTS.sy[i] += PARTS.gy[i] * dt;
    PARTS.rot[i] += PARTS.rvel[i] * dt;
  }
  A.step++;
}
function prepareParticles(gl) {
  const data = PARTS.data;
  let gsCount = 0;
  for (let gi = 0; gi < FX_GSIGIL_MAX; gi++) {
    const gs = _fxGroundSigils[gi];
    if (gs.owner > 0 && gs.alpha > 0.001) gsCount++;
  }
  let saCount = 0;
  for (let si = 0; si < FX_SHIELD_AURA_MAX; si++) {
    const sa = _fxShieldAuras[si];
    if (sa.owner > 0 && sa.alpha > 0.001) saCount++;
  }
  let acCount = 0;
  for (let ai = 0; ai < FX_ARCANE_MAX; ai++) {
    const ac = _fxArcaneSigils[ai];
    if (ac.owner > 0 && ac.alpha > 0.001) acCount++;
  }
  const n = Math.min(PARTS.count, Math.max(0, MAX_PARTS - gsCount - saCount * FX_SHIELD_AURA_INST - acCount * FX_ARCANE_INST));
  const q = getQualityPreset();
  const fxTier = q.fxTier | 0;
  const distortCap = Math.min(DIST_MAX, Math.max(0, q.fxDistortCap | 0));
  FX_FRAME.distortionCount = 0;
  const px = PARTS.px, py = PARTS.py, pz = PARTS.pz;
  const vx = PARTS.vx, vy = PARTS.vy, vz = PARTS.vz;
  const lifeA = PARTS.life, maxA = PARTS.maxLife;
  const sxA = PARTS.sx, syA = PARTS.sy;
  const rA = PARTS.r, gA = PARTS.g, bA = PARTS.b, aA = PARTS.a;
  const kindA = PARTS.kind, rotA = PARTS.rot, fpowA = PARTS.fpow, escaleA = PARTS.escale;
  const eroA = PARTS.erosion, disA = PARTS.disturb, seedA = PARTS.seed, fresA = PARTS.fresnel;
  const dstA = PARTS.distort, modeA = PARTS.mode, flowA = PARTS.flow;
  const p1A = PARTS.p1, p2A = PARTS.p2, p3A = PARTS.p3, baseAA = PARTS.baseA;
  const jetXA = PARTS.jetX, jetYA = PARTS.jetY, jetZA = PARTS.jetZ;
  const r0A = PARTS.r0, g0A = PARTS.g0, b0A = PARTS.b0;
  const r1A = PARTS.r1, g1A = PARTS.g1, b1A = PARTS.b1;
  const r2A = PARTS.r2, g2A = PARTS.g2, b2A = PARTS.b2;
  const c0 = _fxScratchC0, c1 = _fxScratchC1, c2 = _fxScratchC2, out = _fxScratchOut;
  const distData = DIST.data;
  for (let i = 0; i < n; i++) {
    const o = i * 25;
    const ml = maxA[i];
    let age = ml > 0 ? 1 - lifeA[i] / ml : 1;
    if (age < 0) age = 0; else if (age > 1) age = 1;
    const p1 = p1A[i], p2 = p2A[i];
    let rgbR, rgbG, rgbB, alpha, sc;
    if (p1 === 0 && p2 === 0) {
      // Legacy curve path (fadePow/endScale) kept bit-compatible for old emitters.
      const rem = 1 - age;
      const fp = fpowA[i];
      let fade;
      if (fp === 1.5) fade = rem * Math.sqrt(rem);
      else if (fp === 2) fade = rem * rem;
      else if (fp === 1) fade = rem;
      else fade = Math.pow(rem, fp);
      sc = 1.0 + (escaleA[i] - 1.0) * age;
      rgbR = rA[i]; rgbG = gA[i]; rgbB = bA[i];
      alpha = aA[i] * fade;
    } else {
      // Three-phase scale/alpha + hot->theme->dark ramp, sampled via fx.js pure helpers.
      // Negative overshoot encodes per-layer instant full-peak envelope (no anticipation):
      // hold overshoot peak for `hold=iEnd` of life, then non-linear shrink + power fade.
        const p3v = p3A[i];
      const inst = p3v < 0;
      const ov = inst ? -p3v : p3v;
      let ph, pa;
      if (inst) {
        const hold = p2 > 0 && p2 < 1 ? p2 : 0.3;
        if (age < hold) {
          ph = ov; pa = 1;
        } else {
          const u = (age - hold) / Math.max(1e-4, 1 - hold);
          ph = ov - (ov - 0.32) * fxEaseInOutSine(u);
          // R4: ember debris honors its slow layer fade power (0.5) so the last chips stay
          // readable at +200ms; broad neon layers keep the established 1.6 envelope fade.
          const fadePow = (kindA[i] === FX_SHAPE.MICRO_DEBRIS && fpowA[i] > 0) ? fpowA[i] : 1.6;
          pa = Math.pow(clamp(1 - u, 0, 1), fadePow);
        }
      } else {
        ph = fxPhaseScale(age, p1, p2, ov);
        pa = fxPhaseAlpha(age, p1, p2, fpowA[i] > 0 ? fpowA[i] : 1.5);
        if (kindA[i] === FX_SHAPE.MICRO_DEBRIS) {
          // R6/R7 early-life alpha ramp: chips are already readable by +35/+50ms (0.78x ->
          // full by ~110ms) so light strikes never show a one-frame debris gap, while +80ms
          // fill stays semi-transparent over the sky rather than a solid orange sheet.
          const ageS = age * ml;
          let eu = (ageS - 0.015) / 0.095;
          eu = eu < 0 ? 0 : eu > 1 ? 1 : eu;
          pa *= 0.78 + 0.22 * (eu * eu * (3 - 2 * eu));
          // R6 late-life ember lift: the R5 analytical fade (alphaPow 0.5) keeps t80/t200
          // redlines, while this lift keeps the last 3 chips readable dark-orange at +200ms.
          let lu = (age - 0.62) / 0.28;
          lu = lu < 0 ? 0 : lu > 1 ? 1 : lu;
          pa *= 1.0 + 3.2 * (lu * lu * (3 - 2 * lu));
        }
      }
      sc = ph * (1.0 + (escaleA[i] - 1.0) * age);
      c0[0] = r0A[i]; c0[1] = g0A[i]; c0[2] = b0A[i];
      c1[0] = r1A[i]; c1[1] = g1A[i]; c1[2] = b1A[i];
      c2[0] = r2A[i]; c2[1] = g2A[i]; c2[2] = b2A[i];
      fxRamp3(out, c0, c1, c2, age);
      rgbR = out[0]; rgbG = out[1]; rgbB = out[2];
      alpha = baseAA[i] * pa;
    }
    data[o] = px[i]; data[o + 1] = py[i]; data[o + 2] = pz[i];
    data[o + 3] = vx[i]; data[o + 4] = vy[i]; data[o + 5] = vz[i];
    data[o + 6] = rgbR; data[o + 7] = rgbG; data[o + 8] = rgbB; data[o + 9] = alpha;
    data[o + 10] = sxA[i] * sc; data[o + 11] = syA[i] * sc; data[o + 12] = kindA[i]; data[o + 13] = rotA[i];
    data[o + 14] = age; data[o + 15] = eroA[i]; data[o + 16] = disA[i]; data[o + 17] = seedA[i];
    data[o + 18] = fresA[i]; data[o + 19] = dstA[i]; data[o + 20] = modeA[i]; data[o + 21] = flowA[i];
    data[o + 22] = jetXA[i]; data[o + 23] = jetYA[i]; data[o + 24] = jetZA[i];
    if (dstA[i] > 0 && fxTier > 0 && distortCap > 0 && FX_FRAME.distortionCount < distortCap) {
      const d = FX_FRAME.distortionCount * 25;
      for (let k = 0; k < 25; k++) distData[d + k] = data[o + k];
      FX_FRAME.distortionCount++;
    }
  }
  let drawN = n;
  for (let gi = 0; gi < FX_GSIGIL_MAX && drawN < MAX_PARTS; gi++) {
    const g = _fxGroundSigils[gi];
    if (!(g.owner > 0) || g.alpha <= 0.001) continue;
    const o = drawN * 25;
    if (g.mode === 1) {
      // Wet-road reflection sheen: soft additive blue pool under the twin jets, no rune ring.
      const pulse = 0.88 + 0.12 * Math.sin(g.time * 6.0);
      data[o] = g.x; data[o + 1] = g.y; data[o + 2] = g.z;
      data[o + 3] = 0; data[o + 4] = 0; data[o + 5] = 0;
      data[o + 6] = 0.055; data[o + 7] = 0.30; data[o + 8] = 1.0; data[o + 9] = g.alpha * pulse * 0.36;
      data[o + 10] = g.sx; data[o + 11] = g.sy; data[o + 12] = FX_SHAPE.GROUND_SIGIL; data[o + 13] = 0;
      data[o + 14] = 0.5; data[o + 15] = 0; data[o + 16] = 0; data[o + 17] = 0;
      data[o + 18] = 0; data[o + 19] = 0; data[o + 20] = 0; data[o + 21] = 1.0;
      data[o + 22] = 0; data[o + 23] = 0; data[o + 24] = 0;
    } else {
      const pulse = 0.9 + 0.1 * Math.sin(g.time * 5.0);
      data[o] = g.x; data[o + 1] = g.y; data[o + 2] = g.z;
      data[o + 3] = 0; data[o + 4] = 0; data[o + 5] = 0;
      data[o + 6] = 0.14; data[o + 7] = 0.38; data[o + 8] = 0.95; data[o + 9] = g.alpha * pulse * 0.68;
      data[o + 10] = g.sx; data[o + 11] = g.sy; data[o + 12] = FX_SHAPE.GROUND_SIGIL; data[o + 13] = g.rot;
      data[o + 14] = 0.5 + 0.5 * Math.sin(g.time * 5.0); data[o + 15] = 0; data[o + 16] = 0; data[o + 17] = 0;
      data[o + 18] = 0; data[o + 19] = 0; data[o + 20] = 0; data[o + 21] = 0.35;
      data[o + 22] = 0; data[o + 23] = 0; data[o + 24] = 0;
    }
    drawN++;
  }
  // Carrier-locked shield auras: one low-HDR bubble shell + 3 orbiting glints per
  // shielded rider, all appended into the same single particle draw call.
  for (let si = 0; si < FX_SHIELD_AURA_MAX && drawN < MAX_PARTS; si++) {
    const sa = _fxShieldAuras[si];
    if (!(sa.owner > 0) || sa.alpha <= 0.001) continue;
    const fade = sa.alpha;
    const t = sa.time;
    const breathe = 1.0 + 0.022 * Math.sin(t * 2.7);
    const shellA = 0.34 * fade * (0.92 + 0.08 * Math.sin(t * 3.4));
    let o = drawN * 25;
    data[o] = sa.x; data[o + 1] = sa.y; data[o + 2] = sa.z;
    data[o + 3] = 0; data[o + 4] = 0; data[o + 5] = 0;
    data[o + 6] = 0.15; data[o + 7] = 0.56; data[o + 8] = 0.74; data[o + 9] = shellA;
    data[o + 10] = 1.18 * breathe; data[o + 11] = 1.46 * breathe; data[o + 12] = FX_SHAPE.BUBBLE; data[o + 13] = 0;
    data[o + 14] = 0.5; data[o + 15] = 0; data[o + 16] = 0; data[o + 17] = 0;
    data[o + 18] = 0.8; data[o + 19] = 0; data[o + 20] = 0; data[o + 21] = 0.12;
    data[o + 22] = 0; data[o + 23] = 0; data[o + 24] = 0;
    drawN++;
    for (let k = 0; k < 3 && drawN < MAX_PARTS; k++) {
      const ang = t * (0.92 + k * 0.18) + k * 2.094 + si * 0.7;
      const hgt = 0.06 + k * 0.24 + 0.12 * Math.sin(t * 1.7 + k * 2.1);
      const flick = 0.42 + 0.58 * Math.pow(0.5 + 0.5 * Math.sin(t * 4.0 + k * 2.4), 2.0);
      o = drawN * 25;
      data[o] = sa.x + Math.cos(ang) * 0.82; data[o + 1] = sa.y - 0.24 + hgt; data[o + 2] = sa.z + Math.sin(ang) * 0.82;
      data[o + 3] = 0; data[o + 4] = 0; data[o + 5] = 0;
      data[o + 6] = 0.52; data[o + 7] = 0.92; data[o + 8] = 1.0; data[o + 9] = 0.46 * fade * flick;
      data[o + 10] = 0.12 + 0.025 * Math.sin(t * 3.1 + k); data[o + 11] = 0.12 + 0.025 * Math.sin(t * 3.1 + k); data[o + 12] = FX_SHAPE.STAR; data[o + 13] = t * 0.45 + k;
      data[o + 14] = 0.5; data[o + 15] = 0; data[o + 16] = 0; data[o + 17] = k;
      data[o + 18] = 0; data[o + 19] = 0; data[o + 20] = 0; data[o + 21] = 0;
      data[o + 22] = 0; data[o + 23] = 0; data[o + 24] = 0;
      drawN++;
    }
  }
  // Carrier-locked astral circle + 6 anchored lightning ribbons per boosted rider,
  // appended into the same single particle draw call (no extra VBO / draw call).
  for (let ai = 0; ai < FX_ARCANE_MAX && drawN + FX_ARCANE_INST <= MAX_PARTS; ai++) {
    const ac = _fxArcaneSigils[ai];
    if (!(ac.owner > 0) || ac.alpha <= 0.001) continue;
    const op = ac.open;
    const omt = 1 - op;
    const ob = 1 - 2.70158 * omt * omt * omt + 1.70158 * omt * omt;
    const scl = 0.62 + 0.38 * ob;
    const eo = 1 - omt * omt * omt;
    const seedBase = (ac.owner * 0.6180339887) % 1;
    const tm = ac.time;
    const baseA = ac.alpha;
    let o = drawN * 25;
    data[o] = ac.x; data[o + 1] = ac.y; data[o + 2] = ac.z;
    data[o + 3] = 0; data[o + 4] = 0; data[o + 5] = 0;
    data[o + 6] = 0.50; data[o + 7] = 0.74; data[o + 8] = 1.55; data[o + 9] = baseA * 0.78;
    data[o + 10] = ac.size * scl; data[o + 11] = ac.size * scl; data[o + 12] = FX_SHAPE.MAGIC_CIRCLE; data[o + 13] = 0;
    data[o + 14] = op; data[o + 15] = 0; data[o + 16] = 0; data[o + 17] = seedBase;
    data[o + 18] = 0; data[o + 19] = 0; data[o + 20] = 0; data[o + 21] = tm;
    data[o + 22] = 0; data[o + 23] = 0; data[o + 24] = 0;
    drawN++;
    const lenGrow = (0.80 + 0.20 * eo) * (ac.size / FX_ARCANE_BASE_SIZE);
    for (let k = 0; k < FX_ARCANE_RAYS && drawN < MAX_PARTS; k++) {
      const rb = k * 4;
      const ang = _fxArcaneDirAngle + (_fxArcaneRays[rb] - 4.712389);
      const len = _fxArcaneRays[rb + 1], hw = _fxArcaneRays[rb + 2], rsd = _fxArcaneRays[rb + 3];
      o = drawN * 25;
      data[o] = ac.x; data[o + 1] = ac.y; data[o + 2] = ac.z;
      data[o + 3] = 0; data[o + 4] = 0; data[o + 5] = 0;
      data[o + 6] = 0.36; data[o + 7] = 0.62; data[o + 8] = 1.40; data[o + 9] = baseA * (0.70 - k * 0.01);
      data[o + 10] = hw; data[o + 11] = len * lenGrow; data[o + 12] = FX_SHAPE.TAIL_RIBBON; data[o + 13] = ang;
      data[o + 14] = op; data[o + 15] = 0; data[o + 16] = 0; data[o + 17] = rsd + seedBase * 2.0;
      data[o + 18] = 0; data[o + 19] = 0; data[o + 20] = 0; data[o + 21] = tm;
      data[o + 22] = 0; data[o + 23] = 0; data[o + 24] = 0;
      drawN++;
    }
  }
  PARTS.drawCount = drawN;
  if (drawN > 0) {
    gl.bindBuffer(gl.ARRAY_BUFFER, PARTS.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, drawN * 25);
  }
}

// emission helpers (raw spawn path: no temp opts objects per particle)
function fxSparks(x, y, z, nx, ny, nz, count, color, speed = 12, opts = null) {
  const up = opts ? (opts.up ?? 1.5) : 1.5;
  const width = opts ? (opts.width ?? 0.06) : 0.06;
  const len = opts ? (opts.len ?? 1.0) : 1.0;
  const gravity = opts ? (opts.gravity ?? 16) : 16;
  const bvx = opts ? (opts.vx ?? 0) : 0;
  const bvy = opts ? (opts.vy ?? 0) : 0;
  const bvz = opts ? (opts.vz ?? 0) : 0;
  const cr = color[0] * 1.65, cg = color[1] * 1.65, cb = color[2] * 1.65;
  for (let i = 0; i < count; i++) {
    const rx = (Math.random() - 0.5) * 2, ry = (Math.random() - 0.5) * 2, rz = (Math.random() - 0.5) * 2;
    const sp = speed * (0.35 + Math.random() * 0.9);
    const vx = bvx + nx * sp * 0.55 + rx * sp * 0.75, vy = bvy + ny * sp * 0.4 + Math.abs(ry) * sp * 0.5 + up, vz = bvz + nz * sp * 0.55 + rz * sp * 0.65;
    _pSpawnRaw(x + rx * 0.15, y + ry * 0.15, z + rz * 0.15, vx, vy, vz,
      0.28 + Math.random() * 0.42, width, (0.35 + Math.random() * 0.65) * len,
      cr, cg, cb, 1, 1, gravity, 1.6, 0, 0, 0, 0, 1.2, 1.0);
  }
}
function fxGlow(x, y, z, size, color, alpha, life = 0.12, opts = null) {
  // Keep flares compact and translucent so they read as accents instead of washing out the road.
  const s = size * 0.8;
  return _pSpawnRaw(x, y, z,
    opts ? (opts.vx ?? 0) : 0, opts ? (opts.vy ?? 0) : 0, opts ? (opts.vz ?? 0) : 0,
    life, s, (opts ? (opts.sizeY ?? size) : size) * 0.8,
    color[0], color[1], color[2], alpha * 0.82,
    opts ? (opts.kind ?? 0) : 0,
    opts ? (opts.gravity ?? 0) : 0,
    opts ? (opts.drag ?? 0) : 0,
    opts ? (opts.growX ?? 0) : 0, opts ? (opts.growY ?? 0) : 0,
    opts ? (opts.rot ?? 0) : 0, opts ? (opts.rotVel ?? 0) : 0,
    opts ? (opts.fadePow ?? 1.5) : 1.5, opts ? (opts.endScale ?? 1.0) : 1.0);
}
function fxRing(x, y, z, size, color, alpha, life = 0.35, grow = 18, kind = 2, opts = null) {
  const s = size * 0.85;
  return _pSpawnRaw(x, y, z,
    opts ? (opts.vx ?? 0) : 0, opts ? (opts.vy ?? 0) : 0, opts ? (opts.vz ?? 0) : 0,
    life, s, (opts ? (opts.sizeY ?? size) : size) * 0.85,
    color[0], color[1], color[2], alpha * 0.8, kind,
    0,
    opts ? (opts.drag ?? 0) : 0,
    opts ? (opts.growX ?? grow) : grow, opts ? (opts.growY ?? grow) : grow,
    opts ? (opts.rot ?? 0) : 0, opts ? (opts.rotVel ?? 0.5) : 0.5,
    opts ? (opts.fadePow ?? 1.4) : 1.4, 1.0);
}
function fxFlare(x, y, z, size, color, alpha, life = 0.22, opts = null) {
  return _pSpawnRaw(x, y, z,
    opts ? (opts.vx ?? 0) : 0, opts ? (opts.vy ?? 0) : 0, opts ? (opts.vz ?? 0) : 0,
    life, size, opts ? (opts.sizeY ?? size) : size,
    color[0], color[1], color[2], alpha,
    opts ? (opts.kind ?? 3) : 3,
    0, 0,
    opts ? (opts.growX ?? 0) : 0, opts ? (opts.growY ?? 0) : 0,
    opts ? (opts.rot ?? 0) : 0, opts ? (opts.rotVel ?? 2.0) : 2.0,
    opts ? (opts.fadePow ?? 1.6) : 1.6, opts ? (opts.endScale ?? 0.5) : 0.5);
}
function fxBurst(x, y, z, count, color, speed = 14, opts = null) {
  const up = opts ? (opts.up ?? 1) : 1;
  const life0 = opts ? (opts.life ?? 0.7) : 0.7;
  const len = opts ? (opts.len ?? 0.5) : 0.5;
  const gravity = opts ? (opts.gravity ?? 10) : 10;
  const drag = opts ? (opts.drag ?? 1.4) : 1.4;
  const bvx = opts ? (opts.vx ?? 0) : 0;
  const bvy = opts ? (opts.vy ?? 0) : 0;
  const bvz = opts ? (opts.vz ?? 0) : 0;
  const cr = color[0] * 1.6, cg = color[1] * 1.6, cb = color[2] * 1.6;
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU, el = (Math.random() - 0.35) * 1.3;
    const sp = speed * (0.3 + Math.random() * 0.9);
    _pSpawnRaw(x, y, z, bvx + Math.cos(a) * Math.cos(el) * sp, bvy + Math.sin(el) * sp + up, bvz + Math.sin(a) * Math.cos(el) * sp,
      life0 * (0.6 + Math.random() * 0.7), 0.075, len * (0.5 + Math.random()),
      cr, cg, cb, 1, 1, gravity, drag, 0, 0, 0, 0, 1.2, 1.0);
  }
}
function fxSmoke(x, y, z, count, color, size = 0.8, speed = 3) {
  for (let i = 0; i < count; i++) {
    _pSpawnRaw(x + (Math.random() - 0.5) * 0.6, y + Math.random() * 0.3, z + (Math.random() - 0.5) * 0.6,
      (Math.random() - 0.5) * speed, 1 + Math.random() * speed, (Math.random() - 0.5) * speed,
      0.55 + Math.random() * 0.5, size * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.6),
      color[0], color[1], color[2], 0.38, 4, 0, 1.2, size * 1.2, size * 1.2, 0, 0.6, 1.6, 1.0);
  }
}
// Preallocated per-rider/per-kind layer rate accumulators for continuous emitters.
// Layout: 96 slots x 32 layers (4 riders x 6 + 24 AI tire + 24 AI flame x 2 exhausts);
// zero allocations on the per-frame emission path.
const _fxRateAcc = new Float32Array(96 * 32);
function fxResetRateAcc() { _fxRateAcc.fill(0); }
// Persistent ground-plane sigils (boost presets with `groundSigil: 1`).
// State lives here so prepareParticles can append each sigil as one extra
// instance in the single particle draw call; no extra VBO/draw call is added.
const FX_GSIGIL_MAX = 4;
const _fxGroundSigils = [];
for (let _gi = 0; _gi < FX_GSIGIL_MAX; _gi++) {
  _fxGroundSigils.push({ owner: 0, on: 0, mode: 0, x: 0, y: 0, z: 0, sx: 2.4, sy: 2.4, rot: 0, time: 0, alpha: 0 });
}
function fxGroundSigilReset() {
  for (let i = 0; i < FX_GSIGIL_MAX; i++) {
    const g = _fxGroundSigils[i];
    g.owner = 0; g.on = 0; g.alpha = 0; g.mode = 0;
  }
}
function fxGroundSigilOn(owner, x, y, z, size) {
  owner = owner | 0;
  if (owner <= 0) return;
  let g = null;
  for (let i = 0; i < FX_GSIGIL_MAX; i++) {
    const s = _fxGroundSigils[i];
    if (s.owner === owner) { g = s; break; }
    if (!g && s.owner === 0) g = s;
  }
  if (!g) return;
  if (g.owner !== owner) { g.owner = owner; g.alpha = 0; g.time = 0; g.rot = 0; }
  g.on = 1; g.mode = 0; g.x = x; g.y = y; g.z = z; g.sx = size; g.sy = size;
}
// Soft longitudinal wet-road reflection under the exhaust jets (no rune pattern / hard edge).
function fxRoadGlowOn(owner, x, y, z, width, length) {
  owner = owner | 0;
  if (owner <= 0) return;
  let g = null;
  for (let i = 0; i < FX_GSIGIL_MAX; i++) {
    const s = _fxGroundSigils[i];
    if (s.owner === owner) { g = s; break; }
    if (!g && s.owner === 0) g = s;
  }
  if (!g) return;
  if (g.owner !== owner) { g.owner = owner; g.alpha = 0; g.time = 0; }
  g.on = 1; g.mode = 1; g.x = x; g.y = y; g.z = z; g.sx = width; g.sy = length; g.rot = 0;
}
function fxGroundSigilOff(owner) {
  owner = owner | 0;
  for (let i = 0; i < FX_GSIGIL_MAX; i++) {
    const s = _fxGroundSigils[i];
    if (s.owner === owner) s.on = 0;
  }
}
function fxRoadGlowOff(owner) { fxGroundSigilOff(owner); }
function fxGroundSigilTick(dt) {
  if (!(dt > 0)) return;
  for (let i = 0; i < FX_GSIGIL_MAX; i++) {
    const g = _fxGroundSigils[i];
    if (g.owner <= 0) continue;
    if (g.on > 0) {
      g.alpha += dt * (g.mode === 1 ? 7.5 : 6.5);
      if (g.alpha > 1) g.alpha = 1;
      g.time += dt;
      if (g.mode === 0) g.rot -= dt * 0.9;
    } else {
      g.alpha -= dt * (g.mode === 1 ? 7.0 : 5.0);
      if (g.alpha <= 0) { g.alpha = 0; g.owner = 0; g.mode = 0; }
    }
  }
}
// Persistent carrier-locked shield auras (energy shield). Appended by prepareParticles
// as 4 extra instances per shielded rider (1 bubble shell + 3 orbiting glints) inside
// the single particle draw call, so the shield never spawns world-space trailing rings.
const FX_SHIELD_AURA_MAX = 4;
const FX_SHIELD_AURA_INST = 4;
const _fxShieldAuras = [];
for (let _si = 0; _si < FX_SHIELD_AURA_MAX; _si++) {
  _fxShieldAuras.push({ owner: 0, on: 0, x: 0, y: 0, z: 0, time: 0, alpha: 0 });
}
function fxShieldAuraReset() {
  for (let i = 0; i < FX_SHIELD_AURA_MAX; i++) {
    const s = _fxShieldAuras[i];
    s.owner = 0; s.on = 0; s.alpha = 0; s.time = 0;
  }
}
function fxShieldAuraOn(owner, x, y, z) {
  owner = owner | 0;
  if (owner <= 0) return;
  let s = null;
  for (let i = 0; i < FX_SHIELD_AURA_MAX; i++) {
    const c = _fxShieldAuras[i];
    if (c.owner === owner) { s = c; break; }
    if (!s && c.owner === 0) s = c;
  }
  if (!s) return;
  if (s.owner !== owner) { s.owner = owner; s.alpha = 0; s.time = (owner & 3) * 0.37; }
  s.on = 1; s.x = x; s.y = y; s.z = z;
}
function fxShieldAuraOff(owner) {
  owner = owner | 0;
  for (let i = 0; i < FX_SHIELD_AURA_MAX; i++) {
    const s = _fxShieldAuras[i];
    if (s.owner === owner) s.on = 0;
  }
}
function fxShieldAuraTick(dt) {
  if (!(dt > 0)) return;
  for (let i = 0; i < FX_SHIELD_AURA_MAX; i++) {
    const s = _fxShieldAuras[i];
    if (s.owner <= 0) continue;
    if (s.on > 0) {
      s.alpha += dt * 5.5;
      if (s.alpha > 1) s.alpha = 1;
      s.time += dt;
    } else {
      s.alpha -= dt * 6.5;
      if (s.alpha <= 0) { s.alpha = 0; s.owner = 0; }
    }
  }
}
// Carrier-locked astral thunder circle (boost preset `arcaneCircle: 1`).
// The compact overlay (0.90 world) sits at the twin-exhaust midpoint, opens clockwise
// over 0.25s, sustains with rotating rings and a rearward downward cone of ribbons
// (220°-320°, ±50° around the camera-projected exhaust direction), and fades out over 0.30s after release. Appended
// by prepareParticles as 1 circle + 6 anchored ribbons in the particle draw call.
const FX_ARCANE_MAX = 4;
const FX_ARCANE_RAYS = 6;
const FX_ARCANE_INST = 1 + FX_ARCANE_RAYS;
const FX_ARCANE_BASE_SIZE = 0.90;
const _fxArcaneRays = new Float32Array([
  3.839724, 0.78, 0.24, 2.4,   // outer left (220°, -50°)
  4.223697, 0.98, 0.22, 4.1,   // mid left (242°, -28°)
  4.642576, 1.12, 0.28, 6.0,   // inner left (266°, -4°)
  4.782202, 0.90, 0.25, 2.9,   // inner right (274°, +4°)
  5.201081, 1.00, 0.23, 5.2,   // mid right (298°, +28°)
  5.585053, 0.76, 0.22, 7.3,   // outer right (320°, +50°)
]);
let _fxArcaneDirAngle = 4.712389;
const _fxArcaneSigils = [];
for (let _ai = 0; _ai < FX_ARCANE_MAX; _ai++) {
  _fxArcaneSigils.push({ owner: 0, on: 0, x: 0, y: 0, z: 0, size: FX_ARCANE_BASE_SIZE, time: 0, alpha: 0, open: 0 });
}
function fxArcaneSigilReset() {
  for (let i = 0; i < FX_ARCANE_MAX; i++) {
    const a = _fxArcaneSigils[i];
    a.owner = 0; a.on = 0; a.alpha = 0; a.time = 0; a.open = 0;
  }
}
function fxArcaneSigilOn(owner, x, y, z, size) {
  owner = owner | 0;
  if (owner <= 0) return;
  let s = null;
  for (let i = 0; i < FX_ARCANE_MAX; i++) {
    const c = _fxArcaneSigils[i];
    if (c.owner === owner) { s = c; break; }
    if (!s && c.owner === 0) s = c;
  }
  if (!s) return;
  if (s.owner !== owner) { s.owner = owner; s.alpha = 0; s.time = 0; s.open = 0; }
  s.on = 1; s.x = x; s.y = y; s.z = z; s.size = size;
}
function fxArcaneSigilTrack(owner, x, y, z, size) {
  owner = owner | 0;
  if (owner <= 0) return;
  for (let i = 0; i < FX_ARCANE_MAX; i++) {
    const s = _fxArcaneSigils[i];
    if (s.owner === owner) { s.x = x; s.y = y; s.z = z; s.size = size; break; }
  }
}
function fxArcaneSigilOff(owner) {
  owner = owner | 0;
  for (let i = 0; i < FX_ARCANE_MAX; i++) {
    const s = _fxArcaneSigils[i];
    if (s.owner === owner) s.on = 0;
  }
}
function fxArcaneSigilTick(dt) {
  if (!(dt > 0)) return;
  for (let i = 0; i < FX_ARCANE_MAX; i++) {
    const s = _fxArcaneSigils[i];
    if (s.owner <= 0) continue;
    if (s.on > 0) {
      s.alpha += dt * 6.0;
      if (s.alpha > 1) s.alpha = 1;
      s.open += dt * 4.0;
      if (s.open > 1) s.open = 1;
      s.time += dt;
    } else {
      s.alpha -= dt * 3.333333;
      if (s.alpha <= 0) { s.alpha = 0; s.owner = 0; }
      s.time += dt;
    }
  }
}
// Layered descriptor emitter (zero-GC: numeric opts only, preallocated scratch).
// Role/tier particle count scaling shared by burst mode and heavy activations in continuous mode.
function _fxScaleCount(count, role, L, tier, q, isAuraSpec) {
  if (L && L.tierLocked) return count > 0 ? (count | 0) : 0;
  if (role === FX_ROLE.SECONDARY) {
    if (tier === FX_TIER.HIGH) {
      count = Math.round(count * (q.secondaryScale ?? 0.6));
      if (isAuraSpec) {
        if (count > 3) count = 3;
      } else {
        if (count < 4 && count > 0 && L.count !== undefined && L.count >= 4) count = 4;
      }
      if (count < 1) count = 1;
    } else if (tier === FX_TIER.FAST) {
      count = Math.round(count * (q.secondaryScale ?? 0.35));
      if (isAuraSpec) {
        if (count > 3) count = 3;
        if (count < 1) count = 1;
      } else {
        if (count < 2 && count > 0) count = 2;
        if (count < 6 && L.count !== undefined && L.count >= 6) count = 6;
        if (count < 1) count = 1;
      }
    }
  } else if (role === FX_ROLE.AMBIENT) {
    count = Math.round(count * q.ambientScale);
    if (count < 1) count = 1;
  }
  return count <= 0 ? 0 : count;
}
function fxEmitLayered(spec, wx, wy, wz, opts) {
  if (!spec || !spec.layers) return 0;
  const materialType = (opts && typeof opts.materialType === 'string' && opts.materialType) ? opts.materialType
    : (typeof spec.materialType === 'string' && spec.materialType ? spec.materialType : 'rider');
  const materialProfile = fxResolveMaterial(materialType);
  const matCustom = !!(materialProfile && materialProfile.custom && Array.isArray(materialProfile.sparkRamp) && materialProfile.sparkRamp.length >= 3);
  const q = getQualityPreset();
  const tier = q.fxTier | 0;
  const heavy = opts && Number.isFinite(opts.heavy) ? opts.heavy : 0;
  const dt = opts && Number.isFinite(opts.dt) && opts.dt > 0 ? opts.dt : 0;
  const continuous = dt > 0;
  const accSlot = opts && Number.isFinite(opts.accSlot) ? Math.max(0, Math.min(95, opts.accSlot | 0)) : 0;
  const scale = opts && Number.isFinite(opts.scale) ? opts.scale : 1;
  const scaleY = opts && Number.isFinite(opts.scaleY) ? opts.scaleY : 1;
  const tierScale = opts && Number.isFinite(opts.tierScale) ? opts.tierScale : 1;
  const rateScale = opts && Number.isFinite(opts.rateScale) ? opts.rateScale : 1;
  const noSmoke = opts && Number.isFinite(opts.noSmoke) ? opts.noSmoke : 0;
  const fixedRot = opts && Number.isFinite(opts.rot) ? opts.rot : NaN;
  const ownerTag = opts && Number.isFinite(opts.owner) ? (opts.owner | 0) : 0;
  let ownerRoom = opts && Number.isFinite(opts.ownerRoom) ? (opts.ownerRoom | 0) : 0;
  const ownerReserve = opts && Number.isFinite(opts.ownerReserve) ? (opts.ownerReserve | 0) : 0;
  let dirX = opts && Number.isFinite(opts.dirX) ? opts.dirX : 0;
  let dirY = opts && Number.isFinite(opts.dirY) ? opts.dirY : 0;
  let dirZ = opts && Number.isFinite(opts.dirZ) ? opts.dirZ : 0;
  // Carrier velocity added to every emitted particle so exhaust plumes travel with
  // the moving rider instead of being smeared into sparse world-space dashes.
  const baseVx = opts && Number.isFinite(opts.velX) ? opts.velX : 0;
  const baseVy = opts && Number.isFinite(opts.velY) ? opts.velY : 0;
  const baseVz = opts && Number.isFinite(opts.velZ) ? opts.velZ : 0;
  const anchorId = opts && Number.isFinite(opts.anchor) ? (opts.anchor | 0) : 0;
  // Emission runs after the carrier already advanced this frame and updateParticles(dt)
  // integrates the new particle with its full velocity in the same frame. Pre-compensate
  // the spawn point by -carrierVel*dt so the carrier velocity does not teleport the
  // newborn past the exhaust (which previously pushed the plume onto/over the bike).
  const spawnShift = dt > 0 ? dt : 0;
  // Kinetic Neon Impact contact-space correction: hitEnemy passes dirX in lat direction
  // (+side = towards the victim), but world +x runs opposite to +lat (wx = centerX - lat).
  // Flip the X force axis and nudge the anchor from lat+1.2 to lat+0.8 so the burst roots at
  // the victim's near-side shoulder and fans attacker -> victim instead of back at the attacker.
  if ((spec.kinetic || spec.template === 'kinetic-neon-impact') && Math.abs(dirX) > 1e-6) {
    const sideSign = dirX > 0 ? 1 : -1;
    // R7: only heavy/isolated/pilot (side>0) keep the left-shoulder root nudge; the light
    // strike (side<0) already roots at the victim, so an extra +0.4 pushed its chips far
    // past the 0.5-1.5 helmet-diameter right/up-right band.
    if (sideSign > 0) wx += sideSign * 0.4;
    // R7: unify the kinetic force axis for every side/tier to world -x + up (screen
    // right / right-up ~30deg). Previously light strikes (side=-1) flipped to world +x and
    // launched their blade/chips to the victim's upper-left; heavy/isolated/pilot already
    // resolved to screen right-up, so light now matches the same attacker->victim fan.
    dirX = -1; dirY = 0.25; dirZ = 0.10;
  }
  const spawnX = wx - baseVx * spawnShift;
  const spawnY = wy - baseVy * spawnShift;
  const spawnZ = wz - baseVz * spawnShift;
  const dl = Math.sqrt(dirX * dirX + dirY * dirY + dirZ * dirZ);
  const hasDir = dl > 1e-6;
  if (hasDir) { dirX /= dl; dirY /= dl; dirZ /= dl; }
  const layers = spec.layers;
  const isAuraSpec = spec.slot === 'fxAura';
  const phases = spec.phases;
  const aEnd = phases && Number.isFinite(phases.a) ? phases.a : 0.09;
  const iEnd = phases && Number.isFinite(phases.i) ? phases.i : 0.31;
  const overshoot = phases && Number.isFinite(phases.overshoot) ? phases.overshoot : 1.22;
  const wind = spec.wind;
  const windX = wind && Number.isFinite(wind[0]) ? wind[0] : 0;
  const windY = wind && Number.isFinite(wind[1]) ? wind[1] : 0;
  const windZ = wind && Number.isFinite(wind[2]) ? wind[2] : 0;
  let emitted = 0;
  for (let li = 0; li < layers.length; li++) {
    const L = layers[li];
    if (!L) continue;
    const minTier = L.minTier !== undefined ? (L.minTier | 0) : 0;
    if (tier < minTier) continue;
    const kind = L.kind !== undefined ? (L.kind | 0) : 0;
    // Exhaust STREAM(15) jets and anchored STREAK(1)/ARC(13) layers carry the per-plume
    // world jet direction (aJetDir) so their heads stay at the pipe and both sides mirror.
    if (noSmoke > 0 && kind === 10) continue;
    const role = L.role | 0;
    const rate = L.rate !== undefined ? L.rate : 0;
    const hasAct = L.activationCount !== undefined && L.activationCount > 0;
    let count = 0;
    let scaled = false;
    if (continuous) {
      // Continuous mode: only rate-driven layers accumulate; burst-only layers
      // fire on activation (heavy) calls instead of every frame.
      if (!(rate > 0)) continue;
      if (heavy > 0 && hasAct) {
        count = L.activationCount | 0;
        scaled = true;
      } else {
        let rateMul = 1;
        if (role === FX_ROLE.SECONDARY) rateMul = q.secondaryScale ?? 0.6;
        else if (role === FX_ROLE.AMBIENT) rateMul = q.ambientScale ?? 0.35;
        if (isAuraSpec && tier === FX_TIER.HIGH && role === FX_ROLE.SECONDARY) rateMul *= 0.42;
        const ai = accSlot * 32 + (li & 31);
        let acc = _fxRateAcc[ai] + rate * rateMul * rateScale * dt;
        count = Math.floor(acc);
        if (count > 24) count = 24;
        _fxRateAcc[ai] = acc - count;
      }
      if (count <= 0) continue;
    } else {
      // Burst mode: rate-only layers are skipped unless they define an
      // activationCount and this is an activation (heavy) event.
      if (rate > 0) {
        if (!(heavy > 0 && hasAct)) continue;
        count = L.activationCount | 0;
      } else {
        count = L.count !== undefined ? (L.count | 0) : 0;
        if (count <= 0) continue;
      }
      scaled = true;
    }
    if (scaled) {
      count = _fxScaleCount(count, role, L, tier, q, isAuraSpec);
      count = Math.round(count * tierScale);
      if (count <= 0) continue;
    }
    const life = L.life, size = L.size, sizeY = L.sizeY || L.size, speed = L.speed;
    const lifeMin = life ? life[0] : 0.3, lifeMax = life ? life[1] : lifeMin;
    const sizeMin = size ? size[0] : 0.3, sizeMax = size ? size[1] : sizeMin;
    const sizeYMin = sizeY ? sizeY[0] : sizeMin, sizeYMax = sizeY ? sizeY[1] : sizeYMin;
    const speedMin = speed ? speed[0] : 0, speedMax = speed ? speed[1] : speedMin;
    const ramp = L.ramp;
    let r0, g0, b0, r1, g1, b1, r2, g2, b2;
    if (ramp && ramp.length >= 3) {
      r0 = ramp[0][0]; g0 = ramp[0][1]; b0 = ramp[0][2];
      r1 = ramp[1][0]; g1 = ramp[1][1]; b1 = ramp[1][2];
      r2 = ramp[2][0]; g2 = ramp[2][1]; b2 = ramp[2][2];
    } else {
      r0 = 1; g0 = 1; b0 = 1; r1 = r0; g1 = g0; b1 = b0; r2 = r0; g2 = g0; b2 = b0;
    }
    if (kind === FX_SHAPE.MATERIAL_SPARK && matCustom) {
      const mr = materialProfile.sparkRamp;
      r0 = mr[0][0]; g0 = mr[0][1]; b0 = mr[0][2];
      r1 = mr[1][0]; g1 = mr[1][1]; b1 = mr[1][2];
      r2 = mr[2][0]; g2 = mr[2][1]; b2 = mr[2][2];
    }
    const aEndL = L.phaseA !== undefined && Number.isFinite(L.phaseA) ? L.phaseA : aEnd;
    const iEndL = L.phaseI !== undefined && Number.isFinite(L.phaseI) ? L.phaseI : iEnd;
    const alphaPow = L.alphaPow !== undefined && L.alphaPow > 0 ? L.alphaPow : 0;
    const alpha = L.alpha !== undefined ? L.alpha : 1;
    const erosion = L.erosion || 0, disturb = L.disturb || 0, fresnel = L.fresnel || 0, distort = L.distort || 0;
    const mode = L.mode !== undefined ? (L.mode | 0) : 0;
    const flow = L.flow || 0;
    const gravity = L.gravity || 0, drag = L.drag || 0, growX = L.growX || 0, growY = L.growY || 0;
    const endScale = L.endScale !== undefined ? L.endScale : 1;
    const instant = L.instant ? 1 : 0;
    const spin = L.spin || 0;
    const turb = L.turb || 0;
    const prio = L.priority !== undefined ? (L.priority | 0) : role;
    const spread = L.spread !== undefined ? L.spread : 0.35;
    const backAxis = !!(L.back || spec.slot === 'fxBoost' || spec.backAxis);
    const follow = !!(L.follow && anchorId > 0 && anchorId < FX_ANCHOR_MAX && hasDir && FX_ANCHORS.tick[anchorId] === FX_ANCHORS.step);
    const kineticDir = kind === FX_SHAPE.IMPACT_WEDGE || kind === FX_SHAPE.KINETIC_STREAK || kind === FX_SHAPE.MATERIAL_SPARK || kind === FX_SHAPE.MICRO_DEBRIS;
    const kdirX = hasDir ? dirX : 1, kdirY = hasDir ? dirY : 0, kdirZ = hasDir ? dirZ : 0;
    let t1x = 0, t1y = 0, t1z = 0, t2x = 0, t2y = 0, t2z = 0;
    if (kineticDir) {
      if (Math.abs(kdirY) > 0.98) { t1x = 1; t1y = 0; t1z = 0; }
      else {
        const tx = -kdirZ, tz = kdirX;
        const tl = Math.sqrt(tx * tx + tz * tz) || 1;
        t1x = tx / tl; t1y = 0; t1z = tz / tl;
      }
      t2x = kdirY * t1z - kdirZ * t1y;
      t2y = kdirZ * t1x - kdirX * t1z;
      t2z = kdirX * t1y - kdirY * t1x;
    }
    const axisMix = (kind === FX_SHAPE.KINETIC_STREAK && L.axisMix) ? L.axisMix : null;
    const axisMainW = axisMix && Number.isFinite(axisMix.main) ? axisMix.main : 0.6667;
    const axisTanW = axisMix && Number.isFinite(axisMix.tangent) ? axisMix.tangent : 0.1667;
    const axisSpread = axisMix && Number.isFinite(axisMix.spreadDeg) ? axisMix.spreadDeg : 25;
    const mainCount = kind === FX_SHAPE.KINETIC_STREAK ? Math.max(1, Math.min(count, Math.round(count * axisMainW))) : 0;
    const tanCount = kind === FX_SHAPE.KINETIC_STREAK ? Math.max(0, Math.min(count - mainCount, Math.round(count * axisTanW))) : 0;
    for (let i = 0; i < count; i++) {
      if (ownerTag > 0 && ownerRoom <= (role === FX_ROLE.CORE ? ownerReserve : 0)) break;
      let tLife = lifeMin + Math.random() * (lifeMax - lifeMin);
      let tSize = (sizeMin + Math.random() * (sizeMax - sizeMin)) * scale;
      let tSizeY = (sizeYMin + Math.random() * (sizeYMax - sizeYMin)) * scale * scaleY;
      let sp = speedMin + Math.random() * (speedMax - speedMin);
      const rx = Math.random() * 2 - 1, ry = Math.random() * 2 - 1, rz = Math.random() * 2 - 1;
      let axX = dirX, axY = dirY, axZ = dirZ;
      if (kineticDir) {
        if (kind === FX_SHAPE.IMPACT_WEDGE) {
          // One dominant main wedge along the force axis + 1-2 smaller offset wedges leave gaps.
          // R5: wider fan angles (±1.28rad heavy / ±1.08rad light), smaller secondary footprint
          // and lateral root separation so peak-frame wedges never fuse at the rider shoulder.
          const fanA = count >= 3 ? (i === 0 ? 0.0 : (i === 1 ? 1.45 : -1.45)) : (i === 0 ? 0.0 : 1.15);
          const ca = Math.cos(fanA), sa = Math.sin(fanA);
          axX = kdirX * ca + t2x * sa; axY = kdirY * ca + t2y * sa; axZ = kdirZ * ca + t2z * sa;
          if (i > 0) { tSize *= 0.28; tSizeY *= 0.30; }
        } else if (kind === FX_SHAPE.KINETIC_STREAK) {
          if (i < mainCount) {
            const phi = (Math.random() * 1.6 - 0.8) * (axisSpread * Math.PI / 180);
            const cP = Math.cos(phi), sP = Math.sin(phi);
            const useV = Math.random() < 0.7;
            const pxn = useV ? t2x : t1x, pyn = useV ? t2y : t1y, pzn = useV ? t2z : t1z;
            const sideS = Math.random() < 0.5 ? -1 : 1;
            axX = kdirX * cP + pxn * sP * sideS;
            axY = kdirY * cP + pyn * sP * sideS;
            axZ = kdirZ * cP + pzn * sP * sideS;
          } else if (i < mainCount + tanCount) {
            // Tangent-bucket streaks stay exactly perpendicular to the force axis (dot=0);
            // bias most toward t1 (camera depth) and shorten them into short dashes so they
            // never widen the +17ms fan or read as a radial star.
            const tAng = Math.random() * TAU;
            const cT = Math.cos(tAng), sT = Math.sin(tAng);
            const tanDepthBias = Math.random() < 0.75;
            const sgn = tanDepthBias ? (cT < 0 ? -1 : 1) : (sT < 0 ? -1 : 1);
            axX = (tanDepthBias ? t1x : t2x) * sgn;
            axY = (tanDepthBias ? t1y : t2y) * sgn;
            axZ = (tanDepthBias ? t1z : t2z) * sgn;
            sp *= 0.42; tSize *= 0.72; tSizeY *= 0.38;
          } else {
            axX = -kdirX; axY = -kdirY; axZ = -kdirZ;
          }
        } else {
          // Material sparks & micro debris: force-direction cone. R7: debris never launches
          // a reverse chip; every chip stays in a tight +/-15deg right/up-right cone. One
          // shorter trailing chip retires before +195ms so exactly 3 embers remain at +200ms.
          const isTrail = kind === FX_SHAPE.MICRO_DEBRIS && i === count - 1;
          const isShort = kind === FX_SHAPE.MICRO_DEBRIS && count >= 5 && i === count - 2;
          const half = kind === FX_SHAPE.MATERIAL_SPARK ? Math.min(spread, 0.62)
            : (kind === FX_SHAPE.MICRO_DEBRIS ? Math.min(spread, 0.26) : Math.min(spread, 0.55));
          const phi = (Math.random() * 2 - 1) * half;
          const cP = Math.cos(phi), sP = Math.sin(phi);
          const useV = Math.random() < 0.68;
          const pxn = useV ? t2x : t1x, pyn = useV ? t2y : t1y, pzn = useV ? t2z : t1z;
          const sideS = Math.random() < 0.5 ? -1 : 1;
          if (kind === FX_SHAPE.MICRO_DEBRIS) {
            // R7b P2-2: steep right/up-right launch axis (world -X = screen right, +Y = up),
            // ~67deg effective elevation with the same +/-15deg cone so +80ms chips sit above/right of
            // the victim instead of drifting horizontally into the attacker helmet. Applies to
            // the short/trailing heavy chips too (they were still on the flat force axis).
            const ux = -0.423, uy = 0.902, uz = 0.08;
            const tl2 = Math.sqrt(ux * ux + uz * uz) || 1;
            const d1x = -uz / tl2, d1z = ux / tl2;
            const d2x = uy * d1z, d2y = uz * d1x - ux * d1z, d2z = -uy * d1x;
            const dx2 = useV ? d2x : d1x, dy2 = useV ? d2y : 0, dz2 = useV ? d2z : d1z;
            axX = ux * cP + dx2 * sP * sideS;
            axY = uy * cP + dy2 * sP * sideS;
            axZ = uz * cP + dz2 * sP * sideS;
          } else {
            axX = kdirX * cP + pxn * sP * sideS;
            axY = kdirY * cP + pyn * sP * sideS;
            axZ = kdirZ * cP + pzn * sP * sideS;
          }
          if (isShort) {
            // R5/R7b: heavy strike's short chip stays visible at +35/+50/+80ms (sp*0.82),
            // then retires before +195ms so exactly 3 larger embers remain at +200ms.
            sp *= 0.82; tSize *= 0.88; tSizeY *= 0.88; tLife *= 0.85;
          } else if (isTrail) { sp *= 0.92; tSize *= 0.70; tSizeY *= 0.70; tLife *= 0.78; }
        }
        if (kind === FX_SHAPE.MICRO_DEBRIS) {
          // R6/R7: keep chip trajectories clear of the victim torso/shoulder line — keep all
          // vertical components non-negative and hold the upward launch bias.
          if (axY < 0) axY *= 0.35;
          axY += 0.10;
        }
        const al = Math.sqrt(axX * axX + axY * axY + axZ * axZ) || 1;
        axX /= al; axY /= al; axZ /= al;
      }
      let vx, vy, vz;
      if (kineticDir) {
        if (kind === FX_SHAPE.IMPACT_WEDGE) { vx = 0; vy = 0; vz = 0; }
        else {
          const kspread = kind === FX_SHAPE.KINETIC_STREAK ? 0.08 : 0.12;
          vx = axX * sp + rx * sp * kspread;
          vy = axY * sp + ry * sp * kspread;
          vz = axZ * sp + rz * sp * kspread;
          // R6 gameplay camera carry: in real races the camera advances with the rider, so
          // world-anchored ember chips fall behind the camera at highspeed (70) and the
          // +200ms anchor goes empty. With L4 drag 12 the carry must match the camera travel
          // at the +200ms anchor: c = drag*t/(1-exp(-drag*t)) ≈ 2.7 at t=0.21s (the R5 1.25
          // factor was tuned for drag 2.2 and would let chips drop off-screen at drag 12).
          // Isolated / pilot preview stages keep the pure world-space debris (carry=0).
          if (kind === FX_SHAPE.MICRO_DEBRIS && !PREVIEW.enabled && typeof G !== 'undefined' && G && G.state === 'race' && G.player && G.player.alive) {
            const carry = (G.player.speed || 0) * 2.7;
            if (carry > 0) vz += carry;
          }
        }
      } else if (hasDir) {
        const spreadUse = (kind === FX_SHAPE.MATERIAL_SPARK && materialProfile && Number.isFinite(materialProfile.sparkScatter)) ? spread * materialProfile.sparkScatter : spread;
        if (follow) {
          vx = dirX * sp + rx * sp * spreadUse;
          vy = dirY * sp + ry * sp * spreadUse;
          vz = dirZ * sp + rz * sp * spreadUse;
        } else {
          vx = baseVx + dirX * sp + rx * sp * spreadUse;
          vy = baseVy + dirY * sp + ry * sp * spreadUse;
          vz = baseVz + dirZ * sp + rz * sp * spreadUse;
        }
      } else {
        const ang = Math.random() * TAU, el = (Math.random() - 0.35) * 1.3;
        const ce = Math.cos(el);
        vx = baseVx + Math.cos(ang) * ce * sp;
        vy = baseVy + Math.sin(el) * sp;
        vz = baseVz + Math.sin(ang) * ce * sp;
      }
      const seed = Math.random() * 8.0;
      // Back-axis specs (boost/AI exhaust) mark sparks & arcs as head-anchored via negative rot
      // and attach the emitted jet direction; an explicit rot=0 still counts as unspecified.
      const alignBack = backAxis && (kind === 1 || kind === 13) && (!Number.isFinite(fixedRot) || fixedRot === 0);
      const rot = alignBack ? -1.0 + (Math.random() - 0.5) * 0.2
        : (Number.isFinite(fixedRot) ? fixedRot + (Math.random() - 0.5) * 0.2 : Math.random() * TAU);
      const alignJet = kineticDir || (hasDir && (kind === 15 || alignBack || kind === 18 || kind === 19));
      const rotVel = kind >= 16 ? spin * (0.65 + Math.random() * 0.7) : 0;
      const ovEnc = instant ? -Math.abs(overshoot || 1) : overshoot;
      // Compensate the particle's FULL first-frame velocity (carrier + launch + spread) so the
      // newborn head sits exactly at the exhaust mouth after updateParticles(dt), with no gap.
      let sx0, sy0, sz0;
      if (follow) {
        sx0 = wx - FX_ANCHORS.dx[anchorId] - vx * spawnShift;
        sy0 = wy - FX_ANCHORS.dy[anchorId] - vy * spawnShift;
        sz0 = wz - FX_ANCHORS.dz[anchorId] - vz * spawnShift;
      } else {
        sx0 = spawnShift > 0 ? wx - vx * spawnShift : spawnX;
        sy0 = spawnShift > 0 ? wy - vy * spawnShift : spawnY;
        sz0 = spawnShift > 0 ? wz - vz * spawnShift : spawnZ;
      }
      // Kinetic spray spread: seed streaks & chips on a small ring around the contact point
      // so the burst fans outward as separate directional speed lines / chips instead of
      // overlapping at a single point (which would read as a radial star).
      if ((kind === FX_SHAPE.KINETIC_STREAK || kind === FX_SHAPE.MICRO_DEBRIS || kind === FX_SHAPE.MATERIAL_SPARK) && hasDir) {
        let b1x, b1y, b1z, b2x, b2y, b2z;
        if (kineticDir) {
          b1x = t1x; b1y = t1y; b1z = t1z; b2x = t2x; b2y = t2y; b2z = t2z;
        } else {
          const bl1 = Math.sqrt(dirZ * dirZ + dirX * dirX) || 1;
          b1x = -dirZ / bl1; b1y = 0; b1z = dirX / bl1;
          b2x = dirY * b1z - dirZ * b1y; b2y = dirZ * b1x - dirX * b1z; b2z = dirX * b1y - dirY * b1x;
          const bl2 = Math.sqrt(b2x * b2x + b2y * b2y + b2z * b2z) || 1;
          b2x /= bl2; b2y /= bl2; b2z /= bl2;
        }
        const rad = (kind === FX_SHAPE.KINETIC_STREAK ? (0.06 + Math.random() * 0.32) : (kind === FX_SHAPE.MATERIAL_SPARK ? (0.04 + Math.random() * 0.16) : (0.05 + Math.random() * 0.18))) * scale;
        const oa = Math.random() * TAU;
        const oc = Math.cos(oa) * rad, os = Math.sin(oa) * rad;
        sx0 += b1x * oc + b2x * os; sy0 += b1y * oc + b2y * os; sz0 += b1z * oc + b2z * os;
        if (kind === FX_SHAPE.MICRO_DEBRIS && kineticDir) {
          // R6/R7 outward root offset: start chips forward of the contact point and above the
          // shoulder line so +35/+50/+80ms fragments clear the victim helmet/body silhouette.
          sx0 += kdirX * 0.44 * scale;
          sy0 += kdirY * 0.44 * scale + 0.12 * scale;
          sz0 += kdirZ * 0.44 * scale;
          // R7b P2-1: stagger chip roots sideways/outward (world -X = screen right) so
          // +35/+50ms chips never fuse; vertical launch stays on the steep flight axis so
          // isolated +200ms embers remain inside the frame.
          const stag = (0.30 + Math.random() * 0.55) * scale;
          sx0 += kdirX * stag;
          sz0 += kdirZ * stag;
        }
      }
      // R5 peak-frame hierarchy: secondary wedges lift to opposite sides of the contact root
      // along t2 (-0.36*scale) and stagger FORWARD away from the victim shoulder (+0.14*scale
      // along kdir), so the peak reads as one dominant amber blade + 1-2 smaller separated
      // wedges with clear negative gaps and the rider silhouette stays uncovered.
      if (kind === FX_SHAPE.IMPACT_WEDGE && kineticDir && L.sizeY && L.sizeY[1] > 0.33) {
        // R7 P2-4: nudge the heavy fan root ~5-6px outward along the shoulder line so the
        // bright wedge starts clear of the victim's right shoulder block (light stays put).
        sx0 += kdirX * 0.09 * scale;
        sy0 += kdirY * 0.09 * scale + 0.04 * scale;
        sz0 += kdirZ * 0.09 * scale;
      }
      if (kind === FX_SHAPE.IMPACT_WEDGE && i > 0) {
        const ws = (i === 1 ? 1 : -1) * 0.36 * scale;
        sx0 += t2x * ws + kdirX * 0.14 * scale;
        sy0 += t2y * ws + kdirY * 0.14 * scale;
        sz0 += t2z * ws + kdirZ * 0.14 * scale;
      }
      const partAlpha = (kind === FX_SHAPE.IMPACT_WEDGE && i > 0) ? alpha * 0.52 : alpha;
      const idx = _pSpawnFxRaw(sx0, sy0, sz0, vx, vy, vz, tLife, tSize, tSizeY,
        r0, g0, b0, partAlpha, kind, gravity, drag, growX, growY, rot, rotVel, endScale,
        prio, mode, erosion, disturb, seed, fresnel, distort, flow,
        aEndL, iEndL, ovEnc, r0, g0, b0, r1, g1, b1, r2, g2, b2, ownerTag);
      if (idx >= 0) {
        if (alphaPow > 0) PARTS.fpow[idx] = alphaPow;
        if (alignJet) {
          if (kineticDir) { PARTS.jetX[idx] = axX; PARTS.jetY[idx] = axY; PARTS.jetZ[idx] = axZ; }
          else { PARTS.jetX[idx] = dirX; PARTS.jetY[idx] = dirY; PARTS.jetZ[idx] = dirZ; }
        }
        if (kind === 21 && (windX !== 0 || windY !== 0 || windZ !== 0)) {
          PARTS.windX[idx] = windX; PARTS.windY[idx] = windY; PARTS.windZ[idx] = windZ;
        }
        if (turb > 0) PARTS.turb[idx] = turb;
        if (follow) PARTS.anch[idx] = anchorId;
        emitted++; if (ownerTag > 0) ownerRoom--;
      }
    }
  }
  return emitted;
}

// Dynamic blob-shadow batch (grounding shadows under bikes & cars)
function initShadowBatch(gl) {
  const MAXQ = 48;
  R.shadowData = new Float32Array(MAXQ * 6 * 5);
  R.shadowCount = 0;
  const vao = gl.createVertexArray(), vbo = gl.createBuffer();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, R.shadowData.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
  gl.bindVertexArray(null);
  R.shadowVAO = vao; R.shadowVBO = vbo;
}
function drawShadowBatch(cam) {
  const gl = R.gl, n = R.shadowCount;
  if (!n) return;
  const p = R.programs.shadow;
  gl.useProgram(p.program);
  uM4(p, 'uVP', cam.vp); u1f(p, 'uStrength', 0.62);
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST);
  gl.bindBuffer(gl.ARRAY_BUFFER, R.shadowVBO);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, R.shadowData.subarray(0, n * 30));
  gl.bindVertexArray(R.shadowVAO);
  gl.drawArrays(gl.TRIANGLES, 0, n * 6);
  R.stats.calls++;
  gl.depthMask(true); gl.disable(gl.BLEND);
}

function initRain(gl) {
  const N = 850;
  const data = new Float32Array(N * 4);
  const rng = mulberry32(4242);
  for (let i = 0; i < N * 4; i++) data[i] = rng();
  const vao = gl.createVertexArray(), vbo = gl.createBuffer();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(0, 1);
  gl.bindVertexArray(null);
  R.rain = { vao, vbo, count: N };
}

// ---------------------------------------------------------------------------
// Frame orchestration helpers
// ---------------------------------------------------------------------------
function setSceneGlobals(p, cam, fx) {
  uM4(p, 'uVP', cam.vp);
  u3f(p, 'uCamPos', cam.pos);
  R.fxTime = fx.time || 0;
  u1f(p, 'uTime', fx.time);
  u3f(p, 'uFogColor', fx.fogColor);
  u1f(p, 'uFogDensity', fx.fogDensity);
  u3f(p, 'uEdgeA', fx.edgeA);
  u3f(p, 'uEdgeB', fx.edgeB);
  u1f(p, 'uFlash', fx.flash);
  u1f(p, 'uTunnel', fx.tunnel);
  u1f(p, 'uFinishZ', FINISH_Z);
  u1f(p, 'uStartZ', START_Z);
  if (U(p, 'uEmisBoost')) u1f(p, 'uEmisBoost', fx.emisBoost ?? 1.0);
  if (U(p, 'uHoloBoost')) u1f(p, 'uHoloBoost', fx.holoBoost ?? 1.0);
  if (U(p, 'uSkyFlash')) u1f(p, 'uSkyFlash', fx.skyFlash ?? 0);
  if (U(p, 'uSkyMix')) u1f(p, 'uSkyMix', fx.skyMix ?? 0.5);
  if (U(p, 'uAlpha')) u1f(p, 'uAlpha', 1.0);
  if (U(p, 'uPerfMode')) u1f(p, 'uPerfMode', getQualityPreset().perfMode);
  if (U(p, 'uModeFilter')) u1f(p, 'uModeFilter', previewBoardMode());
  if (typeof envFxProfile === 'function') {
    const envP = envFxProfile();
    const lm = envP.landmarks || {};
    if (U(p, 'uEnvPulseHz')) u1f(p, 'uEnvPulseHz', Number.isFinite(lm.pulseHz) ? lm.pulseHz : 0.4);
    if (U(p, 'uEnvPulseGain')) u1f(p, 'uEnvPulseGain', 1.0);
    const cityP = envP.city || {};
    if (U(p, 'uEnvWindowGain')) u1f(p, 'uEnvWindowGain', Number.isFinite(cityP.windowGain) ? cityP.windowGain : 0.95);
    if (U(p, 'uEnvShopGain')) u1f(p, 'uEnvShopGain', Number.isFinite(cityP.shopGain) ? cityP.shopGain : 0.62);
    if (U(p, 'uEnvNeonGain')) u1f(p, 'uEnvNeonGain', Number.isFinite(cityP.neonGain) ? cityP.neonGain : 1.0);
    const roadP = envP.road || {};
    if (U(p, 'uEnvWet')) u1f(p, 'uEnvWet', Number.isFinite(roadP.wetGain) ? roadP.wetGain : 0.35);
    if (U(p, 'uEnvReflect')) u1f(p, 'uEnvReflect', Number.isFinite(roadP.reflectGain) ? roadP.reflectGain : 0.24);
    if (U(p, 'uEnvRing')) u1f(p, 'uEnvRing', Number.isFinite(roadP.ringGain) ? roadP.ringGain : 0.35);
    const signP = envP.signs || {};
    if (U(p, 'uEnvFlickerDepth')) u1f(p, 'uEnvFlickerDepth', Number.isFinite(signP.flickerDepth) ? signP.flickerDepth : 0.14);
    if (U(p, 'uEnvGlitchRate')) u1f(p, 'uEnvGlitchRate', Number.isFinite(signP.glitchRate) ? signP.glitchRate : 0.012);
    const boardP = envP.boards || {};
    if (U(p, 'uEnvBoardGlitch')) u1f(p, 'uEnvBoardGlitch', Number.isFinite(boardP.glitchGain) ? boardP.glitchGain : 1.0);
    if (U(p, 'uEnvBoardHolo')) u1f(p, 'uEnvBoardHolo', Number.isFinite(boardP.holoGain) ? boardP.holoGain : 1.0);
    if (U(p, 'uEnvBoardWarning')) u1f(p, 'uEnvBoardWarning', Number.isFinite(boardP.warningGain) ? boardP.warningGain : 1.0);
    if (U(p, 'uEnvBoardRing')) u1f(p, 'uEnvBoardRing', Number.isFinite(boardP.ringGain) ? boardP.ringGain : 1.0);
    const holoP = envP.holo || {};
    if (U(p, 'uEnvHoloFresnel')) u1f(p, 'uEnvHoloFresnel', Number.isFinite(holoP.fresnelGain) ? holoP.fresnelGain : 0.74);
    if (U(p, 'uEnvHoloScan')) u1f(p, 'uEnvHoloScan', Number.isFinite(holoP.scanGain) ? holoP.scanGain : 0.42);
    if (U(p, 'uEnvHoloPulse')) u1f(p, 'uEnvHoloPulse', Number.isFinite(holoP.pulseGain) ? holoP.pulseGain : 1.0);
    if (U(p, 'uEnvHoloGlitch')) u1f(p, 'uEnvHoloGlitch', Number.isFinite(holoP.glitchRate) ? Math.min(1, holoP.glitchRate * 50) : 0.75);
  }
  if (U(p, 'uMaskPuddle')) {
    const rm = previewRoadMasks();
    u1f(p, 'uMaskPuddle', rm[0]); u1f(p, 'uMaskLane', rm[1]); u1f(p, 'uMaskTunnel', rm[2]); u1f(p, 'uMaskFinish', rm[3]);
  }
  if (U(p, 'uMaskWindows')) {
    const cm = previewCityMasks();
    u1f(p, 'uMaskWindows', cm[0]); u1f(p, 'uMaskShop', cm[1]); u1f(p, 'uMaskNeon', cm[2]);
  }
  if (U(p, 'uFxLightCount')) {
    const q = getQualityPreset();
    const maxL = Math.min(4, q.fxLightCount | 0);
    if (maxL <= 0) {
      // fast tier: zero local point lights, skip the upload loop entirely
      u1i(p, 'uFxLightCount', 0);
    } else {
      const gfx = (typeof G !== 'undefined') ? G.fx : null;
      const lights = gfx && gfx.lights ? gfx.lights : null;
      let n = 0;
      for (let i = 0; i < maxL; i++) {
        const L = lights ? lights[i] : null;
        if (!L || !(L.life > 0) || !(L.radius > 0)) continue;
        const k = n * 3;
        let fade;
        if (L.env > 0.5) {
          // Strict exponential combat-hit envelope: full at 0ms, ~0.34 at 30ms, 0 by maxLife (90ms).
          fade = fxLightEnvFade(L.age || 0, L.maxLife);
        } else {
          fade = L.maxLife > 0 ? Math.max(0, Math.min(1, L.life / L.maxLife)) : 1;
        }
        _fxLightPos[k] = L.x; _fxLightPos[k + 1] = L.y; _fxLightPos[k + 2] = L.z;
        _fxLightCol[k] = L.r * fade; _fxLightCol[k + 1] = L.g * fade; _fxLightCol[k + 2] = L.b * fade;
        _fxLightRad[n] = L.radius;
        n++;
      }
      u3fv(p, 'uFxLightPos[0]', _fxLightPos);
      u3fv(p, 'uFxLightCol[0]', _fxLightCol);
      u1fv(p, 'uFxLightRad[0]', _fxLightRad);
      u1i(p, 'uFxLightCount', n);
    }
  }
}

function beginScene() {
  const gl = R.gl, T = R.targets;
  const target = R.useMSAA ? T.msaa : T.scene;
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
  gl.viewport(0, 0, target.w, target.h);
  gl.disable(gl.BLEND);
  gl.disable(gl.CULL_FACE);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.depthMask(true);
  if (PREVIEW.enabled) gl.clearColor(0.034, 0.036, 0.042, 1.0);
  else gl.clearColor(0.012, 0.008, 0.03, 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
}

function drawPreviewBackdrop(mode) {
  const gl = R.gl, p = R.programs.previewCard;
  if (!p) return;
  gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
  gl.useProgram(p.program);
  u1f(p, 'uMode', mode); u1f(p, 'uTime', G.time || 0);
  u1f(p, 'uShake', (G.fx && G.fx.shake) || 0); u1f(p, 'uFovKick', (G.fx && G.fx.camKick) || 0);
  u1f(p, 'uVariant', PREVIEW.layer === 'post' && PREVIEW.target === 'post.streak' ? 1 : 0);
  gl.bindVertexArray(R.quadVAO);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  R.stats.calls++;
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
}

function previewUploadPlateImage(img) {
  const gl = R.gl;
  if (!gl || !img) return null;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function drawPreviewPlate() {
  const gl = R.gl, p = R.programs.plate;
  if (!p || !PREVIEW.enabled || !PREVIEW.background || !PREVIEW.plateTex) return;
  gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
  gl.useProgram(p.program);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, PREVIEW.plateTex); u1i(p, 'uTex', 0);
  const eff = previewPlateStyleEffective();
  u1f(p, 'uStyle', eff === 'raw' ? 0 : eff === 'clean' ? 2 : 1);
  u2f(p, 'uTexel', 1 / Math.max(1, R.rw), 1 / Math.max(1, R.rh));
  gl.bindVertexArray(R.quadVAO);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  R.stats.calls++;
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
}

function drawMesh(p, mesh, model, tint, emisBoost) {
  const gl = R.gl;
  if (!mesh || !mesh.count) return;
  uM4(p, 'uModel', model || IDENTITY_M4);
  if (tint) u3f(p, 'uTint', tint);
  if (emisBoost !== undefined) u1f(p, 'uEmisBoost', emisBoost);
  gl.bindVertexArray(mesh.vao);
  gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  R.stats.calls++;
}
const IDENTITY_M4 = m4.create();

function drawSky(cam, fx) {
  const gl = R.gl, p = R.programs.sky;
  gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
  gl.useProgram(p.program);
  u3f(p, 'uCamRight', cam.right); u3f(p, 'uCamUp', cam.up); u3f(p, 'uCamForward', cam.forward);
  u1f(p, 'uTanHalfFov', Math.tan(cam.fov * 0.5)); u1f(p, 'uAspect', cam.aspect);
  u1f(p, 'uTime', fx.time); u1f(p, 'uSkyFlash', fx.skyFlash ?? 0); u1f(p, 'uSkyMix', fx.skyMix ?? 0.5);
  if (U(p, 'uPerfMode')) u1f(p, 'uPerfMode', getQualityPreset().perfMode);
  if (typeof envFxProfile === 'function') {
    const skyP = envFxProfile().sky || {};
    if (U(p, 'uEnvStarGain')) u1f(p, 'uEnvStarGain', Number.isFinite(skyP.starGain) ? skyP.starGain : 0.9);
    if (U(p, 'uEnvCloudGain')) u1f(p, 'uEnvCloudGain', Number.isFinite(skyP.cloudGain) ? skyP.cloudGain : 0.9);
    if (U(p, 'uEnvMoonGain')) u1f(p, 'uEnvMoonGain', Number.isFinite(skyP.moonGain) ? skyP.moonGain : 1.0);
  }
  const sm = previewSkyMasks();
  u1f(p, 'uMaskStars', sm[0]); u1f(p, 'uMaskClouds', sm[1]); u1f(p, 'uMaskMoon', sm[2]); u1f(p, 'uMaskLightning', sm[3]);
  u3f(p, 'uEdgeA', fx.edgeA); u3f(p, 'uEdgeB', fx.edgeB);
  const sky = SKY_THEME || NEON_SKY;
  u3f(p, 'uSkyZen', sky.zen || NEON_SKY.zen);
  u3f(p, 'uSkyHorA', sky.horA || NEON_SKY.horA); u3f(p, 'uSkyHorB', sky.horB || NEON_SKY.horB);
  u3f(p, 'uSkyGlowA', sky.glowA || NEON_SKY.glowA); u3f(p, 'uSkyGlowB', sky.glowB || NEON_SKY.glowB);
  u3f(p, 'uSkyCloudDark', sky.cloudDark || NEON_SKY.cloudDark);
  u3f(p, 'uSkyCloudLitA', sky.cloudLitA || NEON_SKY.cloudLitA); u3f(p, 'uSkyCloudLitB', sky.cloudLitB || NEON_SKY.cloudLitB);
  u3f(p, 'uSkyMoon', sky.moon || NEON_SKY.moon); u3f(p, 'uSkyMoonHalo', sky.moonHalo || NEON_SKY.moonHalo);
  const overlay = PREVIEW.enabled && PREVIEW.background && PREVIEW.layer === 'env';
  u1f(p, 'uPreviewOverlay', overlay ? 1 : 0);
  if (overlay) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); }
  gl.bindVertexArray(R.quadVAO);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (overlay) { gl.disable(gl.BLEND); gl.depthMask(true); }
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
}

function drawWorldOpaque(cam, fx, cMin, cMax) {
  const gl = R.gl;
  // ---- road ----
  let p = R.programs.road;
  gl.useProgram(p.program);
  setSceneGlobals(p, cam, fx);
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.disable(gl.BLEND); gl.depthMask(true);
  if (WORLD.roadMesh && WORLD.roadMesh.count) {
    // Draw only the visible chunk slice of the single road VBO (1 draw call, -85%..92% road verts).
    const firstCh = WORLD.chunks[cMin], lastCh = WORLD.chunks[cMax];
    const start = firstCh && typeof firstCh.roadStart === 'number' ? firstCh.roadStart : 0;
    const end = lastCh && typeof lastCh.roadStart === 'number' ? (lastCh.roadStart + lastCh.roadCount) : WORLD.roadMesh.count;
    const cnt = Math.max(0, end - start);
    if (cnt > 0) {
      gl.bindVertexArray(WORLD.roadMesh.vao);
      gl.drawArrays(gl.TRIANGLES, start, cnt);
      R.stats.calls++;
    }
  } else {
    for (let c = cMin; c <= cMax; c++) {
      const ch = WORLD.chunks[c];
      if (!ch || !ch.road || !ch.road.vao) continue;
      gl.bindVertexArray(ch.road.vao);
      gl.drawArrays(gl.TRIANGLES, 0, ch.road.count);
      R.stats.calls++;
    }
  }
  // ---- city buildings ----
  p = R.programs.city;
  gl.useProgram(p.program);
  setSceneGlobals(p, cam, fx);
  for (let c = cMin; c <= cMax; c++) {
    const ch = WORLD.chunks[c];
    if (!ch || !ch.city) continue;
    gl.bindVertexArray(ch.city.vao);
    gl.drawArrays(gl.TRIANGLES, 0, ch.city.count);
    R.stats.calls++;
  }
  // ---- static scene meshes: merged staticScene or fallback sides + props ----
  p = R.programs.scene;
  gl.useProgram(p.program);
  setSceneGlobals(p, cam, fx);
  uM4(p, 'uModel', IDENTITY_M4);
  u3f(p, 'uTint', _WHITE3);
  u1f(p, 'uEmisBoost', fx.emisBoost ?? 1.0);
  for (let c = cMin; c <= cMax; c++) {
    const ch = WORLD.chunks[c];
    if (!ch) continue;
    if (ch.staticScene && ch.staticScene.count) {
      // P2 merges side + props per chunk: 1 draw call, 0 uniform calls.
      gl.bindVertexArray(ch.staticScene.vao);
      gl.drawArrays(gl.TRIANGLES, 0, ch.staticScene.count);
      R.stats.calls++;
    } else {
      // Fallback for worlds without merged staticScene VBOs (side/props carry VAOs).
      if (ch.side && ch.side.vao && ch.side.count) {
        gl.bindVertexArray(ch.side.vao);
        gl.drawArrays(gl.TRIANGLES, 0, ch.side.count);
        R.stats.calls++;
      }
      if (ch.props && ch.props.vao && ch.props.count) {
        gl.bindVertexArray(ch.props.vao);
        gl.drawArrays(gl.TRIANGLES, 0, ch.props.count);
        R.stats.calls++;
      }
    }
  }
  // ---- billboards ----
  p = R.programs.board;
  gl.useProgram(p.program);
  setSceneGlobals(p, cam, fx);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, WORLD.atlasTex); u1i(p, 'uAtlas', 0);
  gl.disable(gl.CULL_FACE);
  for (let c = cMin; c <= cMax; c++) {
    const ch = WORLD.chunks[c];
    if (!ch || !ch.boards) continue;
    gl.bindVertexArray(ch.boards.vao);
    gl.drawArrays(gl.TRIANGLES, 0, ch.boards.count);
    R.stats.calls++;
  }
}

const _koiM = [m4.create(), m4.create(), m4.create()];
const _koiT = m4.create(), _koiA = m4.create(), _koiB = m4.create(), _koiC = m4.create();
function drawWorldTransparent(cam, fx, cMin, cMax, passBoost = 1) {
  const gl = R.gl;
  // ---- signs ----
  let p = R.programs.sign;
  gl.useProgram(p.program);
  setSceneGlobals(p, cam, fx);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, WORLD.atlasTex); u1i(p, 'uAtlas', 0);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST);
  for (let c = cMin; c <= cMax; c++) {
    const ch = WORLD.chunks[c];
    if (!ch || !ch.signs) continue;
    gl.bindVertexArray(ch.signs.vao);
    gl.drawArrays(gl.TRIANGLES, 0, ch.signs.count);
    R.stats.calls++;
  }
  // ---- holo additive ----
  p = R.programs.holo;
  gl.useProgram(p.program);
  setSceneGlobals(p, cam, fx);
  u1f(p, 'uHoloBoost', (fx.holoBoost ?? 1.0) * passBoost);
  gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST);
  const drawHolo = (mesh, model) => {
    if (!mesh || !mesh.count) return;
    uM4(p, 'uModel', model || IDENTITY_M4);
    gl.bindVertexArray(mesh.vao); gl.drawArrays(gl.TRIANGLES, 0, mesh.count); R.stats.calls++;
  };
  for (let c = cMin; c <= cMax; c++) {
    const ch = WORLD.chunks[c];
    if (!ch) continue;
    if (ch.holo) drawHolo(ch.holo, IDENTITY_M4);
    if (ch.extraHolo) for (const h of ch.extraHolo) drawHolo(h.mesh, IDENTITY_M4);
  }
  // giant holographic koi circling the Holo Axis canyon
  if (WORLD.koi && WORLD.koi.mesh && cam.pos[2] > 2650 && cam.pos[2] < 4150) {
    const t = fx.time;
    for (let i = 0; i < 3; i++) {
      const kz = 3055 + i * 300 + 70 * Math.sin(t * 0.045 + i * 1.8);
      const dir = i % 2 === 0 ? -1 : 1;
      const klat = dir * (2.2 + 3.2 * Math.sin(t * 0.075 + i * 1.5 + 0.6));
      const ky = baseElev(kz) + 12.4 + 2.4 * Math.sin(t * 0.07 + i * 1.15);
      const kx = centerX(kz) - klat;
      const yaw = (i % 2 === 0 ? 0.72 : Math.PI - 0.55) + Math.sin(t * 0.055 + i) * 0.24;
      const pitch = 0.14 * Math.sin(t * 0.08 + i * 1.4);
      const roll = 0.24 * Math.sin(t * 0.065 + i * 1.9) + (i % 2 === 0 ? 0.22 : -0.22);
      const sc = i === 0 ? 1.42 : i === 1 ? 1.20 : 1.32;
      const M = _koiM[i];
      m4.translation(_koiT, kx, ky, kz);
      m4.rotY(_koiA, yaw); m4.mul(M, _koiT, _koiA);
      m4.rotX(_koiB, pitch); m4.mul(M, M, _koiB);
      m4.rotZ(_koiC, roll); m4.mul(M, M, _koiC);
      m4.scale(_koiB, sc, sc, sc); m4.mul(M, M, _koiB);
      drawHolo(WORLD.koi.mesh, M);
    }
  }
  gl.depthMask(true); gl.disable(gl.BLEND);
}

// ---------------------------------------------------------------------------
// Preview-only component renderer for env entries. Normal gameplay never calls
// this path; PREVIEW stays inactive unless __game.previewStage() enables it.
// ---------------------------------------------------------------------------
function drawPreviewEnvStage(cam, fxU, cMin, cMax) {
  const gl = R.gl;
  const comps = PREVIEW.components || [];
  const has = (...names) => names.some(n => comps.includes(n));
  const off = previewProbeOff;
  if (has('sky', 'stars', 'clouds', 'moon', 'lightning', 'theme', 'atmosphere') && !off('sky')) drawSky(cam, fxU);
  if (has('rain') && !off('rain')) {
    const rf = Object.assign({}, fxU, { rainAmount: Math.max(0.85, fxU.rainAmount || 0) });
    drawRain(cam, rf);
  }
  if (has('road', 'road-puddles', 'road-lane', 'road-tunnel', 'road-finish')) {
    const p = R.programs.road;
    gl.useProgram(p.program); setSceneGlobals(p, cam, fxU);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.disable(gl.BLEND); gl.depthMask(true);
    if (WORLD.roadMesh && WORLD.roadMesh.count) {
      const firstCh = WORLD.chunks[cMin], lastCh = WORLD.chunks[cMax];
      const start = firstCh && typeof firstCh.roadStart === 'number' ? firstCh.roadStart : 0;
      const end = lastCh && typeof lastCh.roadStart === 'number' ? (lastCh.roadStart + lastCh.roadCount) : WORLD.roadMesh.count;
      const cnt = Math.max(0, end - start);
      if (cnt > 0) {
        gl.bindVertexArray(WORLD.roadMesh.vao);
        gl.drawArrays(gl.TRIANGLES, start, cnt);
        R.stats.calls++;
      }
    } else {
      for (let c = cMin; c <= cMax; c++) {
        const ch = WORLD.chunks[c];
        if (!ch || !ch.road || !ch.road.vao) continue;
        gl.bindVertexArray(ch.road.vao);
        gl.drawArrays(gl.TRIANGLES, 0, ch.road.count);
        R.stats.calls++;
      }
    }
  }
  if (has('city', 'city-windows', 'city-shop', 'city-neon')) {
    const p = R.programs.city;
    gl.useProgram(p.program); setSceneGlobals(p, cam, fxU);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.disable(gl.BLEND); gl.depthMask(true);
    for (let c = cMin; c <= cMax; c++) {
      const ch = WORLD.chunks[c];
      if (!ch || !ch.city) continue;
      gl.bindVertexArray(ch.city.vao);
      gl.drawArrays(gl.TRIANGLES, 0, ch.city.count);
      R.stats.calls++;
    }
  }
  if (has('props') && !off('props')) {
    const p = R.programs.scene;
    gl.useProgram(p.program); setSceneGlobals(p, cam, fxU);
    uM4(p, 'uModel', IDENTITY_M4); u3f(p, 'uTint', _WHITE3); u1f(p, 'uEmisBoost', fxU.emisBoost ?? 1.0);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.disable(gl.BLEND); gl.depthMask(true);
    for (let c = cMin; c <= cMax; c++) {
      const ch = WORLD.chunks[c];
      if (!ch) continue;
      if (ch.staticScene && ch.staticScene.count) {
        gl.bindVertexArray(ch.staticScene.vao);
        gl.drawArrays(gl.TRIANGLES, 0, ch.staticScene.count);
        R.stats.calls++;
      } else {
        if (ch.side && ch.side.vao && ch.side.count) { gl.bindVertexArray(ch.side.vao); gl.drawArrays(gl.TRIANGLES, 0, ch.side.count); R.stats.calls++; }
        if (ch.props && ch.props.vao && ch.props.count) { gl.bindVertexArray(ch.props.vao); gl.drawArrays(gl.TRIANGLES, 0, ch.props.count); R.stats.calls++; }
      }
    }
  }
  if (has('boards', 'board-glitch', 'board-holo', 'board-warning', 'board-ring') &&
      !off('boards') && !off('board-glitch') && !off('board-holo') && !off('board-warning') && !off('board-ring')) {
    const p = R.programs.board;
    gl.useProgram(p.program); setSceneGlobals(p, cam, fxU);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, WORLD.atlasTex); u1i(p, 'uAtlas', 0);
    gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(true);
    for (let c = cMin; c <= cMax; c++) {
      const ch = WORLD.chunks[c];
      if (!ch || !ch.boards) continue;
      gl.bindVertexArray(ch.boards.vao);
      gl.drawArrays(gl.TRIANGLES, 0, ch.boards.count);
      R.stats.calls++;
    }
  }
  if (has('signs') && !off('signs')) {
    const p = R.programs.sign;
    gl.useProgram(p.program); setSceneGlobals(p, cam, fxU);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, WORLD.atlasTex); u1i(p, 'uAtlas', 0);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST);
    for (let c = cMin; c <= cMax; c++) {
      const ch = WORLD.chunks[c];
      if (!ch || !ch.signs) continue;
      gl.bindVertexArray(ch.signs.vao);
      gl.drawArrays(gl.TRIANGLES, 0, ch.signs.count);
      R.stats.calls++;
    }
    gl.depthMask(true); gl.disable(gl.BLEND);
  }
  if (has('holo') && !off('holo')) {
    const p = R.programs.holo;
    gl.useProgram(p.program); setSceneGlobals(p, cam, fxU);
    u1f(p, 'uHoloBoost', fxU.holoBoost ?? 1.0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.DEPTH_TEST);
    const drawHolo = (mesh) => {
      if (!mesh || !mesh.count) return;
      uM4(p, 'uModel', IDENTITY_M4);
      gl.bindVertexArray(mesh.vao); gl.drawArrays(gl.TRIANGLES, 0, mesh.count); R.stats.calls++;
    };
    for (let c = cMin; c <= cMax; c++) {
      const ch = WORLD.chunks[c];
      if (!ch) continue;
      if (ch.holo && !off('holo-rings')) drawHolo(ch.holo);
      if (ch.extraHolo && !off('holo-dragons')) for (const h of ch.extraHolo) drawHolo(h.mesh);
    }
    if (WORLD.koi && WORLD.koi.mesh && !off('holo-koi') && cam.pos[2] > 2650 && cam.pos[2] < 4150) {
      const t = fxU.time;
      for (let i = 0; i < 3; i++) {
        const kz = 3055 + i * 300 + 70 * Math.sin(t * 0.045 + i * 1.8);
        const dir = i % 2 === 0 ? -1 : 1;
        const klat = dir * (2.2 + 3.2 * Math.sin(t * 0.075 + i * 1.5 + 0.6));
        const ky = baseElev(kz) + 12.4 + 2.4 * Math.sin(t * 0.07 + i * 1.15);
        const kx = centerX(kz) - klat;
        const yaw = (i % 2 === 0 ? 0.72 : Math.PI - 0.55) + Math.sin(t * 0.055 + i) * 0.24;
        const pitch = 0.14 * Math.sin(t * 0.08 + i * 1.4);
        const roll = 0.24 * Math.sin(t * 0.065 + i * 1.9) + (i % 2 === 0 ? 0.22 : -0.22);
        const sc = i === 0 ? 1.42 : i === 1 ? 1.20 : 1.32;
        const M = _koiM[i];
        m4.translation(_koiT, kx, ky, kz);
        m4.rotY(_koiA, yaw); m4.mul(M, _koiT, _koiA);
        m4.rotX(_koiB, pitch); m4.mul(M, M, _koiB);
        m4.rotZ(_koiC, roll); m4.mul(M, M, _koiC);
        m4.scale(_koiB, sc, sc, sc); m4.mul(M, M, _koiB);
        if (WORLD.koi.mesh) { uM4(p, 'uModel', M); gl.bindVertexArray(WORLD.koi.mesh.vao); gl.drawArrays(gl.TRIANGLES, 0, WORLD.koi.mesh.count); R.stats.calls++; }
      }
    }
    gl.depthMask(true); gl.disable(gl.BLEND);
  }
  if (has('lightning') && !off('lightning')) drawParticles(cam);
}

function drawParticles(cam) {
  const gl = R.gl;
  if (cam && cam.right && cam.up) {
    const bl = 1 / Math.sqrt(0.16 * 0.16 + 1.0);
    const bx = 0, by = 0.16 * bl, bz = -bl;
    const sr = cam.right.x * bx + cam.right.y * by + cam.right.z * bz;
    const su = cam.up.x * bx + cam.up.y * by + cam.up.z * bz;
    if (sr * sr + su * su > 1e-6) _fxArcaneDirAngle = Math.atan2(su, sr);
  }
  prepareParticles(gl);
  if (!PARTS.drawCount) return;
  const p = R.programs.particle;
  gl.useProgram(p.program);
  uM4(p, 'uVP', cam.vp); u3f(p, 'uCamPos', cam.pos); u3f(p, 'uCamRight', cam.right); u3f(p, 'uCamUp', cam.up); u3f(p, 'uCamForward', cam.forward);
  if (R.fxNoiseTex) {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, R.fxNoiseTex);
  }
  u1i(p, 'uFxNoise', 0);
  u1f(p, 'uFxTier', getQualityPreset().fxTier | 0);
  const fTime = R.fxTime || ((typeof G !== 'undefined' && G.time) || 0);
  u1f(p, 'uFxTime', fTime);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
  gl.bindVertexArray(PARTS.vao);
  gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, PARTS.drawCount);
  gl.depthMask(true); gl.disable(gl.BLEND);
  FX_FRAME.particleDrawCalls++;
  R.stats.calls++;
}

function drawRain(cam, fx) {
  const gl = R.gl;
  const amount = (fx.rainAmount ?? 1.0);
  if (amount <= 0.01) return;
  const drawCount = Math.floor(R.rain.count * getQualityPreset().rainScale);
  if (drawCount <= 0) return;
  const p = R.programs.rain;
  gl.useProgram(p.program);
  uM4(p, 'uVP', cam.vp); u3f(p, 'uCamPos', cam.pos); u3f(p, 'uCamRight', cam.right); u3f(p, 'uCamUp', cam.up); u3f(p, 'uCamForward', cam.forward);
  u1f(p, 'uTime', fx.time); u1f(p, 'uSpeed', fx.speed ?? 0); u1f(p, 'uRainAmount', amount);
  if (U(p, 'uEnvRainStreak')) u1f(p, 'uEnvRainStreak', fx.rainStreakGain ?? 1.0);
  if (U(p, 'uPerfMode')) u1f(p, 'uPerfMode', getQualityPreset().perfMode);
  u3f(p, 'uRainColor', fx.rainColor || [0.42, 0.56, 0.85]);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
  gl.bindVertexArray(R.rain.vao);
  gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, drawCount);
  gl.depthMask(true); gl.disable(gl.BLEND);
  R.stats.calls++;
}

function postQuad(gl) {
  gl.bindVertexArray(R.quadVAO);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function bindPostTexture(gl, unit, tex) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
}

function runPost(cam, post) {
  const gl = R.gl, T = R.targets;
  const q = getQualityPreset();
  const speed = post.speed ?? 0, boost = post.boost ?? 0, hit = post.hit ?? 0;
  let passes = 0;
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthMask(false);
  gl.bindVertexArray(R.quadVAO);
  // resolve MSAA -> scene texture (fast tier has no MSAA target, skips the blit)
  if (R.useMSAA && T.msaa) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.msaa.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.scene.fbo);
    gl.blitFramebuffer(0, 0, T.msaa.w, T.msaa.h, 0, 0, T.scene.w, T.scene.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
  // bright extract: half res on ultra/high, quarter res on fast (16x less fillrate)
  const L0 = T.bloom[0];
  gl.bindFramebuffer(gl.FRAMEBUFFER, L0.a.fbo); gl.viewport(0, 0, L0.w, L0.h);
  let p = R.programs.bright; gl.useProgram(p.program);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.scene.tex); u1i(p, 'uTex', 0);
  const bloomThr = Number.isFinite(post.bloomThreshold) ? post.bloomThreshold : (q.bloomThreshold ?? 1.15);
  u2f(p, 'uTexel', 1 / T.scene.w, 1 / T.scene.h); u1f(p, 'uThreshold', T.useHdr ? bloomThr : Math.min(0.72, bloomThr));
  postQuad(gl); passes++;
  // blur chain over active pyramid levels (4 ultra / 3 high / 1 fast)
  const blur = R.programs.blur, down = R.programs.down;
  let srcTex = L0.a.tex, srcW = L0.w, srcH = L0.h;
  for (let i = 0; i < T.bloom.length; i++) {
    const lv = T.bloom[i];
    if (i > 0) {
      // downsample previous out -> lv.a
      gl.bindFramebuffer(gl.FRAMEBUFFER, lv.a.fbo); gl.viewport(0, 0, lv.w, lv.h);
      gl.useProgram(down.program);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex); u1i(down, 'uTex', 0);
      u2f(down, 'uTexel', 1 / srcW, 1 / srcH); postQuad(gl); passes++;
      srcTex = lv.a.tex;
    }
    // H blur a -> b
    gl.bindFramebuffer(gl.FRAMEBUFFER, lv.b.fbo); gl.viewport(0, 0, lv.w, lv.h);
    gl.useProgram(blur.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, lv.a.tex); u1i(blur, 'uTex', 0);
    u2f(blur, 'uDir', 1 / lv.w, 0); postQuad(gl); passes++;
    // V blur b -> out
    gl.bindFramebuffer(gl.FRAMEBUFFER, lv.out.fbo); gl.viewport(0, 0, lv.w, lv.h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, lv.b.tex); u1i(blur, 'uTex', 0);
    u2f(blur, 'uDir', 0, 1 / lv.h); postQuad(gl); passes++;
    srcTex = lv.out.tex; srcW = lv.w; srcH = lv.h;
  }
  // anamorphic streak at quarter res from L0.out (9-tap billinear blur); skipped on fast
  const SA = T.streakA, SB = T.streakB;
  const hasStreak = !!(q.useStreak && SA && SB);
  if (hasStreak) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, SA.fbo); gl.viewport(0, 0, SA.w, SA.h);
    gl.useProgram(down.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, L0.out.tex); u1i(down, 'uTex', 0);
    u2f(down, 'uTexel', 1 / L0.w, 1 / L0.h); postQuad(gl); passes++;
    const streakP = R.programs.streak;
    gl.useProgram(streakP.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, SB.fbo); gl.viewport(0, 0, SB.w, SB.h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, SA.tex); u1i(streakP, 'uTex', 0);
    u2f(streakP, 'uDir', (1.6 + (post.streakBoost || 0) * 2.5) / SA.w, 0); postQuad(gl); passes++;
    gl.bindFramebuffer(gl.FRAMEBUFFER, SA.fbo); gl.viewport(0, 0, SA.w, SA.h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, SB.tex); u1i(streakP, 'uTex', 0);
    u2f(streakP, 'uDir', (3.0 + (post.streakBoost || 0) * 3.5) / SA.w, 0); postQuad(gl); passes++;
  }
  // distortion mask pass: ultra/high only, one extra small instanced draw when distort particles exist
  const fxTier = q.fxTier | 0;
  const distortOn = fxTier > 0 && FX_FRAME.distortionCount > 0 && !!T.distort;
  if (distortOn) {
    const dT = T.distort;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dT.fbo);
    gl.viewport(0, 0, dT.w, dT.h);
    gl.clearColor(0.5, 0.5, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, PARTS.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, DIST.data, 0, FX_FRAME.distortionCount * 25);
    const dp = R.programs.distort;
    gl.useProgram(dp.program);
    uM4(dp, 'uVP', cam.vp); u3f(dp, 'uCamPos', cam.pos); u3f(dp, 'uCamRight', cam.right); u3f(dp, 'uCamUp', cam.up);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(PARTS.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, FX_FRAME.distortionCount);
    FX_FRAME.distortionDrawCalls++;
    R.stats.calls++;
    passes++;
    gl.disable(gl.BLEND);
  }
  // composite to screen
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, R.dw, R.dh);
  const comp = R.programs.composite; gl.useProgram(comp.program);
  bindPostTexture(gl, 0, T.scene.tex); u1i(comp, 'uScene', 0);
  bindPostTexture(gl, 1, T.bloom[0].out.tex); u1i(comp, 'uB0', 1);
  bindPostTexture(gl, 2, (T.bloom[1] || L0).out.tex); u1i(comp, 'uB1', 2);
  bindPostTexture(gl, 3, (T.bloom[2] || L0).out.tex); u1i(comp, 'uB2', 3);
  bindPostTexture(gl, 4, (T.bloom[3] || L0).out.tex); u1i(comp, 'uB3', 4);
  bindPostTexture(gl, 5, (SA || L0.b).tex); u1i(comp, 'uStreak', 5);
  bindPostTexture(gl, 6, T.distort ? T.distort.tex : T.scene.tex); u1i(comp, 'uDistort', 6);
  const distortStrength = distortOn ? (Number.isFinite(post.distortStrength) ? post.distortStrength : (fxTier >= 2 ? 0.012 : 0.008)) : 0;
  u1f(comp, 'uDistortStrength', distortStrength);
  u2f(comp, 'uRes', R.dw, R.dh);
  // adaptive composite blur taps: ultra 6, high 3 only when motion blur is visible else 1, fast 1.
  const blurStrength = Math.min(0.045, Math.max(0, speed * 0.009 + boost * 0.016 + hit * 0.004));
  let blurTaps;
  if (q.compositeTaps <= 1) blurTaps = 1;
  else if (q.bloomLevels >= 4) blurTaps = q.compositeTaps;
  else blurTaps = blurStrength > 0.014 ? 3 : 1;
  u1i(comp, 'uBlurTaps', blurTaps);
  u1i(comp, 'uBloomCount', T.bloom.length);
  u1f(comp, 'uPerfMode', q.perfMode);
  u1f(comp, 'uUseStreak', hasStreak ? 1 : 0);
  u1f(comp, 'uTime', post.time);
  u1f(comp, 'uSpeed', speed);
  u1f(comp, 'uBoost', boost);
  // Isolated previews only draw speed lines for the speed-lines target; normal
  // gameplay keeps the original boost-coupled behavior.
  const speedLines = PREVIEW.enabled && !(PREVIEW.layer === 'post' && PREVIEW.target === 'post.speed-lines') ? 0 : boost;
  u1f(comp, 'uSpeedLines', speedLines);
  u1f(comp, 'uHit', hit);
  u1f(comp, 'uFlash', post.flash ?? 0);
  u1f(comp, 'uDamage', post.damage ?? 0);
  u1f(comp, 'uGlitch', post.glitch ?? 0);
  u1f(comp, 'uLetterbox', post.letterbox ?? 0);
  u1f(comp, 'uSlowMo', post.slowMo ?? 0);
  u1f(comp, 'uChroma', post.chroma ?? 0);
  u1f(comp, 'uExposure', post.exposure ?? 1.0);
  u1f(comp, 'uFade', post.fade ?? 0);
  u1f(comp, 'uFocus', post.focus ?? 0);
  u1f(comp, 'uPreviewCompare', post.previewCompare ? 1 : 0);
  u1f(comp, 'uPreviewSplit', Number.isFinite(post.previewSplit) ? post.previewSplit : 0.5);
  u1f(comp, 'uBloomAmt', Number.isFinite(post.bloomAmt) ? post.bloomAmt : ((q.bloomAmt ?? 0.42) + boost * 0.16 + hit * 0.10));
  u1f(comp, 'uStreakAmt', Number.isFinite(post.streakAmt) ? post.streakAmt : ((q.streakAmt ?? 0.20) * (1 + boost * 0.35)));
  u1f(comp, 'uSatAmt', Number.isFinite(post.satAmt) ? post.satAmt : 1.16);
  u1f(comp, 'uVignetteAmt', Number.isFinite(post.vignetteAmt) ? post.vignetteAmt : 0.5);
  u1f(comp, 'uGrainAmt', Number.isFinite(post.grainAmt) ? post.grainAmt : 0.04);
  u1f(comp, 'uPreviewShake', Number.isFinite(post.previewShake) ? post.previewShake : 0);
  u1f(comp, 'uPreviewFovKick', Number.isFinite(post.previewFovKick) ? post.previewFovKick : 0);
  postQuad(gl); passes++;
  R.stats.postPasses = passes;
  gl.depthMask(true);
}

function fxResetFrameStats() {
  FX_FRAME.particleDrawCalls = 0;
  FX_FRAME.distortionDrawCalls = 0;
  FX_FRAME.distortionCount = 0;
  R.stats.postPasses = 0;
}

function fxLightEnvFade(age, maxLife) {
  const u = Math.max(0, Math.min(1, age / Math.max(1e-4, maxLife)));
  return Math.max(0, (Math.exp(-3.2 * u) - 0.040762) / (1 - 0.040762));
}

function fxGetStats() {
  const q = getQualityPreset();
  let core = 0, secondary = 0, ambient = 0;
  const n = PARTS.count;
  for (let i = 0; i < n; i++) {
    const pr = PARTS.prio[i] | 0;
    if (pr === 0) core++; else if (pr === 1) secondary++; else ambient++;
  }
  const gfx = (typeof G !== 'undefined') ? G.fx : null;
  const srcLights = (gfx && gfx.lights) ? gfx.lights : [];
  const lights = [];
  let activeLights = 0;
  const lim = Math.min(4, srcLights.length);
  const maxL = Math.min(4, q.fxLightCount | 0);
  for (let i = 0; i < lim; i++) {
    const L = srcLights[i];
    if (!L) {
      lights.push({ x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, radius: 0, life: 0, maxLife: 0, age: 0, env: 0, fade: 0 });
      continue;
    }
    const envFade = L.env > 0.5 ? fxLightEnvFade(L.age || 0, L.maxLife) : (L.maxLife > 0 ? Math.max(0, Math.min(1, L.life / L.maxLife)) : 1);
    lights.push({ x: L.x, y: L.y, z: L.z, r: L.r, g: L.g, b: L.b, radius: L.radius, life: L.life, maxLife: L.maxLife, age: L.age || 0, env: L.env > 0.5 ? 1 : 0, fade: envFade });
    if (i < maxL && L.life > 0 && L.radius > 0) activeLights++;
  }
  const bloomLevels = R.targets ? (R.targets.bloom ? R.targets.bloom.length : 0) : (q.bloomLevels | 0);
  let arcaneSigils = 0;
  for (let i = 0; i < FX_ARCANE_MAX; i++) {
    const ac = _fxArcaneSigils[i];
    if (ac.owner > 0 && ac.alpha > 0.001) arcaneSigils++;
  }
  return {
    quality: getQualityId(),
    simTime: _fxSimT,
    fxTier: q.fxTier | 0,
    fxDistortCap: q.fxDistortCap | 0,
    fxDistortEnabled: !!(q.fxTier > 0 && R.targets && R.targets.distort),
    distortionCount: FX_FRAME.distortionCount,
    particleCap: Math.max(1, Math.min(MAX_PARTS, q.particleCap | 0 || MAX_PARTS)),
    partsCount: PARTS.count,
    coreCount: core,
    secondaryCount: secondary,
    ambientCount: ambient,
    particleDrawCalls: FX_FRAME.particleDrawCalls,
    distortionDrawCalls: FX_FRAME.distortionDrawCalls,
    vboRebuilds: FX_FRAME.vboRebuilds,
    lightCount: q.fxLightCount | 0,
    activeLights,
    lights,
    bloomLevels,
    postPasses: R.stats.postPasses,
    noiseReady: FX_FRAME.noiseReady,
    overflowEvictions: FX_FRAME.overflowEvictions,
    coreEvictions: FX_FRAME.coreEvictions,
    arcaneSigils,
  };
}

// Debug/contract hooks exposed on render state (read-only helpers for tests; no hot-path cost).
R.fxResolveMaterial = fxResolveMaterial;
R.fxRegisterMaterial = fxRegisterMaterial;
R.fxDragDisplacement = fxDragDisplacement;
R.fxEmitLayered = fxEmitLayered;
