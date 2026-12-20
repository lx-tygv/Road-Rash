const NEON_FX_PROFILE = {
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

defineMap({
  id: 'neon',
  name: '暴走夜城',
  en: 'CYBER RASH',
  length: 6320,
  segmentCount: 5,
  districts: NEON_DISTRICTS,
  sectors: NEON_SECTORS,
  grades: NEON_GRADES,
  roster: NEON_AI_ROSTER,
  fxProfile: NEON_FX_PROFILE,
  objects: {
    trafficCount: 95,
    hazardCount: 26,
    pickupGap: [205, 265],
    pickupThreeChance: 0.65,
    pickupWeights: { health: 0.21, nitro: 0.24, shield: 0.16, weapon: 0.14, ram: 0.11, emp: 0.10, lightning: 0.04 },
  },
});
