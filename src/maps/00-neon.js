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
  objects: {
    trafficCount: 95,
    hazardCount: 26,
    pickupGap: [205, 265],
    pickupThreeChance: 0.65,
    pickupWeights: { health: 0.21, nitro: 0.24, shield: 0.16, weapon: 0.14, ram: 0.11, emp: 0.10, lightning: 0.04 },
  },
});
