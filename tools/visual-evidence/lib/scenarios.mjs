// Visual evidence capture scenarios (tracked, zero dependencies).

function stageCfg(spec) {
  return {
    layer: spec.layer,
    target: spec.target,
    background: false,
    carrier: spec.carrier || 'none',
    components: spec.components || [],
    context: spec.context || '',
    targetSelector: spec.targetSelector || '',
    contextSelector: spec.contextSelector || '',
    muted: true,
    plate: null,
    postMode: spec.postMode || 'pulse',
    pulseLoopMs: spec.loopMs || 2000,
  };
}

const BASE_STAGE_SPECS = [
  {
    id: 'pilot-a__fx.combat.hit', group: 'Pilot A / 批次 1 战斗打击', layer: 'fx', target: 'fx.combat.hit',
    carrier: 'rider', equip: { slot: 'fxCombat', id: 'combat_default' },
    trigger: `dbg.previewRiderFx('combat');`, waitMs: 24,
    note: '工作台独立舞台（rider / 无背景板 / muted）。在瞬爆首帧峰值窗口（~24ms）捕获 fx.combat.hit 轻击：Kinetic Neon Impact L0 暖琥珀接触闪光 + L1 非对称冲击楔片 + L2 锥形动能拖尾（无圆环/星芒）。',
  },
  {
    id: 'batch1__fx.weapon.slash', group: '批次 1 战斗打击', layer: 'fx', target: 'fx.weapon.slash',
    carrier: 'rider+weapon', equip: { slot: 'weapon', id: 'wpn_chain' },
    trigger: `dbg.previewRiderFx('weapon');`, waitMs: 80,
    note: '装备 wpn_chain 试挥，展示武器弧形拖尾（kind 6 ribbon）与火花。',
  },
  {
    id: 'batch1__fx.lightning.purple-strike', group: '批次 1 战斗打击', layer: 'fx', target: 'fx.lightning.purple-strike',
    carrier: 'none', trigger: `dbg.triggerPurpleLightning(dbg.G.player);`, waitMs: 70,
    note: '紫雷道具命中/嘲讽爆发的分层闪电。',
  },
  {
    id: 'pilot-b__fx.nitro.flame-plume', group: 'Pilot B / 批次 2 载具竞速', layer: 'fx', target: 'fx.nitro.flame-plume',
    carrier: 'rider', equip: { slot: 'fxBoost', id: 'boost_default' },
    trigger: ``, waitMs: 650,
    note: '独立舞台持续预览（target 自动维持 boosting）。基线旧喷焰 vs 当前分层羽流/火星/烟雾。',
  },
  {
    id: 'pilot-c__fx.overdrive.rings', group: 'Pilot C / 批次 3 持续状态', layer: 'fx', target: 'fx.overdrive.rings',
    carrier: 'rider', equip: { slot: 'fxAura', id: 'aura_cyber_matrix' },
    trigger: `dbg.G.player.overdriveT = 6; dbg.previewRiderFx('aura');`, waitMs: 160,
    note: '超频光环环脉冲（持续 emitRiderFX，160ms 展示激活爆发 + 首环扩散 + 余烬/火柱层次）。',
  },
  {
    id: 'batch3__fx.shield.energy', group: '批次 3 持续状态', layer: 'fx', target: 'fx.shield.energy',
    carrier: 'rider', trigger: `dbg.G.player.shieldT = 8;`, waitMs: 720,
    note: '护盾能量泡泡（kind 11 fresnel + kind 2 点光晕 + 火花）。',
  },
  {
    id: 'batch4__env.sky.lightning-veins', group: '批次 4 环境氛围', layer: 'env', target: 'env.sky.lightning-veins',
    components: ['lightning'], carrier: 'none', trigger: `dbg.G.fx.lightning = 3;`, waitMs: 55,
    note: '天穹闪电脉络（previewUpdateFlow 将 lightning 保持在 0.65 以上）。',
  },
  {
    id: 'batch5__post.hit-flash', group: '批次 5 后期/UI', layer: 'post', target: 'post.hit-flash',
    carrier: 'none', trigger: `dbg.G.fx.hitFlash = 3.5; dbg.G.fx.flash = 1.5;`, waitMs: 18,
    note: '命中闪白 + 色散 + 泛光叠加，当前 clamp 上限已收敛（基线更强白屏）。',
  },
];

// Every cosmetic preset gets its own isolated stage card that truly equips the
// preset via dbg.equipCosmetic(slot, id). Keep this table in sync with the 26
// catalog cosmetic presets; the fast test fails when a catalog preset has no spec.
const COSMETIC_STAGE_DEFS = [
  // fxBoost (8)
  { slot: 'fxBoost', kind: 'boost', preset: 'boost_default', name: '赛博青焰', legacyId: 'batch2__cos.boost.boost_default', waitMs: 330 },
  { slot: 'fxBoost', kind: 'boost', preset: 'boost_dragon_fire', name: '赤龙焚焰', waitMs: 330 },
  { slot: 'fxBoost', kind: 'boost', preset: 'boost_void_lightning', name: '幽紫雷霆', waitMs: 330 },
  { slot: 'fxBoost', kind: 'boost', preset: 'boost_storm_sigil', name: '苍雷符印', waitMs: 330 },
  { slot: 'fxBoost', kind: 'boost', preset: 'boost_astral_circle', name: '星穹霆阵', waitMs: 420 },
  { slot: 'fxBoost', kind: 'boost', preset: 'boost_jade_mist', name: '云阙仙岚', waitMs: 330 },
  { slot: 'fxBoost', kind: 'boost', preset: 'boost_prism_nova', name: '棱镜彩虹流光', waitMs: 330 },
  { slot: 'fxBoost', kind: 'boost', preset: 'boost_hellfire', name: '炼狱黑炎', waitMs: 330 },
  // weapon (7)
  { slot: 'weapon', kind: 'weapon', preset: 'wpn_none', name: '徒手铁拳', carrier: 'rider', waitMs: 100 },
  { slot: 'weapon', kind: 'weapon', preset: 'wpn_pipe', name: '电镀重铁管', carrier: 'rider+weapon', waitMs: 100 },
  { slot: 'weapon', kind: 'weapon', preset: 'wpn_chain', name: '电弧等离子链', carrier: 'rider+weapon', waitMs: 100 },
  { slot: 'weapon', kind: 'weapon', preset: 'wpn_dragon_blade', name: '赤龙炎刃', carrier: 'rider+weapon', waitMs: 110 },
  { slot: 'weapon', kind: 'weapon', preset: 'wpn_yunque_halberd', name: '玄冥霜戟', carrier: 'rider+weapon', waitMs: 110 },
  { slot: 'weapon', kind: 'weapon', preset: 'wpn_abyss_scythe', name: '幽潮断浪镰', carrier: 'rider+weapon', waitMs: 110 },
  { slot: 'weapon', kind: 'weapon', preset: 'wpn_hell_greatsword', name: '焚世魔剑', carrier: 'rider+weapon', waitMs: 110 },
  // fxCombat (6)
  { slot: 'fxCombat', kind: 'combat', preset: 'combat_default', name: '经典火花', legacyId: 'batch1__cos.combat.combat_default', waitMs: 150 },
  { slot: 'fxCombat', kind: 'combat', preset: 'combat_thunder', name: '雷暴崩碎', legacyId: 'batch1__cos.combat.combat_thunder', waitMs: 120 },
  { slot: 'fxCombat', kind: 'combat', preset: 'combat_crimson_lotus', name: '赤焰莲爆', waitMs: 150 },
  { slot: 'fxCombat', kind: 'combat', preset: 'combat_golden_stamp', name: '碎金星爆', waitMs: 150 },
  { slot: 'fxCombat', kind: 'combat', preset: 'combat_abyss_tide', name: '幽潮漩涡', waitMs: 150 },
  { slot: 'fxCombat', kind: 'combat', preset: 'combat_hell_shatter', name: '天崩狱灭', waitMs: 150 },
  // fxAura (5)
  { slot: 'fxAura', kind: 'aura', preset: 'aura_default', name: '炽橙余烬', legacyId: 'batch3__cos.aura.aura_default', waitMs: 110 },
  { slot: 'fxAura', kind: 'aura', preset: 'aura_cyber_matrix', name: '矩阵脉冲环', waitMs: 140 },
  { slot: 'fxAura', kind: 'aura', preset: 'aura_solar_flare', name: '赤阳神光', waitMs: 140 },
  { slot: 'fxAura', kind: 'aura', preset: 'aura_phantom_mist', name: '归墟幽焰', waitMs: 140 },
  { slot: 'fxAura', kind: 'aura', preset: 'aura_hell_domain', name: '业火领域', waitMs: 140 },
];

const COSMETIC_SLOT_META = {
  fxBoost: { prefix: 'cos.boost', group: '预设专属卡 · 氮气 fxBoost' },
  weapon: { prefix: 'cos.weapon', group: '预设专属卡 · 武器 weapon' },
  fxCombat: { prefix: 'cos.combat', group: '预设专属卡 · 战斗 fxCombat' },
  fxAura: { prefix: 'cos.aura', group: '预设专属卡 · 光环 fxAura' },
};

function buildCosmeticStageSpecs() {
  return COSMETIC_STAGE_DEFS.map(def => {
    const meta = COSMETIC_SLOT_META[def.slot];
    const target = `${meta.prefix}.${def.preset}`;
    return {
      id: def.legacyId || `preset__${target}`,
      group: meta.group,
      layer: 'cosmetic',
      target,
      title: `${def.name} · ${def.preset}`,
      preset: def.preset,
      presetName: def.name,
      carrier: def.carrier || 'rider',
      equip: { slot: def.slot, id: def.preset },
      trigger: `dbg.previewRiderFx('${def.kind}');`,
      waitMs: def.waitMs,
      note: `${def.name}（${def.preset}）专属预设舞台：equip ${def.slot}=${def.preset} 后触发 previewRiderFx('${def.kind}')，只覆盖该 preset 自身。`,
    };
  });
}

const STAGE_SPECS = [...BASE_STAGE_SPECS, ...buildCosmeticStageSpecs()];

const RACE_SCENARIOS = [
  {
    id: 'batch1_pilotA_combat_kick_neon', group: 'Pilot A / 批次 1 战斗打击', map: 'neon', z: 360, lat: 1.1, speed: 24,
    kind: 'combat', side: 1, waitAfterHitMs: 20,
    note: '实机重击 kick 命中 AI（真实 attack→hitEnemy→fxImpactEvent 路径，正常速度 24）捕获 Kinetic Neon Impact 峰值：L0 暖琥珀接触闪光 + L1 冲击楔片 + L2 动能拖尾，无圆环/星芒。',
  },
  {
    id: 'batch1_combat_light_punch_neon', group: 'Pilot A / 批次 1 战斗打击', map: 'neon', z: 360, lat: 1.1, speed: 24,
    kind: 'combat', side: -1, waitAfterHitMs: 16,
    note: '实机轻击 punch 命中 AI（真实 attack→hitEnemy→fxImpactEvent 路径，正常速度 24）捕获 Kinetic Neon Impact 峰值：FX_HIT_LIGHT_SPEC L0-L4 暖琥珀层。',
  },
  {
    id: 'batch1_kinetic_heavy_highspeed_neon', group: 'Pilot A / 批次 1 战斗打击', map: 'neon', z: 360, lat: 1.1, speed: 70,
    kind: 'combat', side: 1, waitAfterHitMs: 20,
    note: '高速实机重击 kick 命中 AI（neon speed=70，真实 attack→hitEnemy→fxImpactEvent 路径）捕获 Kinetic Neon Impact 峰值。',
  },
  {
    id: 'batch1_weapon_bat_chixiu', group: '批次 1 武器/闪电', map: 'chixiu', z: 3600, lat: 0.5, speed: 26,
    kind: 'weapon_bat', side: 0, equip: { slot: 'weapon', id: 'wpn_chain' }, waitAfterHitMs: 110,
    note: '装备 wpn_chain 后球棒横扫（bat 重击 + 武器拖尾 + 特殊火花/环）。',
  },
  {
    id: 'batch1_lightning_strike_yunque', group: '批次 1 武器/闪电', map: 'yunque', z: 1650, lat: 0.4, speed: 24,
    kind: 'lightning', waitAfterTriggerMs: 95,
    note: '紫雷命中前方领先 AI（真实 triggerPurpleLightning 路径），展示竖雷柱 + 地面环/电弧。',
  },
  {
    id: 'pilotB_batch2_boost_yunque', group: 'Pilot B / 批次 2 载具竞速', map: 'yunque', z: 1650, lat: 0.3, speed: 42,
    kind: 'boost', waitAfterTriggerMs: 240,
    note: '按住 Space 实机氮气：预热 80ms→爆发 120ms→240ms 采样（爆发段），分层火焰羽流 + 火星 + 轮胎水雾/烟雾 + boost 包络。',
  },
  {
    id: 'batch2_ai_exhaust_neon', group: '批次 2 载具竞速', map: 'neon', z: 360, lat: 0.8, speed: 10,
    kind: 'ai_exhaust', waitAfterTriggerMs: 650,
    note: '前方 AI 尾焰（cyan/fiery LOD；distance<60 全量层）。',
  },
  {
    id: 'pilotC_batch3_overdrive_yunque', group: 'Pilot C / 批次 3 持续状态', map: 'yunque', z: 1700, lat: 0.2, speed: 40,
    kind: 'overdrive', equip: { slot: 'fxAura', id: 'aura_cyber_matrix' }, waitAfterTriggerMs: 100,
    note: 'overdrive 达到 100 自动 activateOverdrive：激活爆发 + 环/轨道/火柱（high 档 Secondary 层已收敛）。',
  },
  {
    id: 'batch3_shield_energy_chixiu', group: '批次 3 持续状态', map: 'chixiu', z: 3600, lat: 0.2, speed: 4,
    kind: 'shield', waitAfterTriggerMs: 720,
    note: '低速实机采样 p.shieldT=8（展示护盾泡泡 + 光晕 + 火花环绕车手；高速时呈拖尾轨迹）。',
  },
  {
    id: 'batch3_aura_hell_domain_youchao', group: '批次 3 持续状态', map: 'youchao', z: 3300, lat: 0.2, speed: 38,
    kind: 'overdrive', equip: { slot: 'fxAura', id: 'aura_hell_domain' }, waitAfterTriggerMs: 120,
    note: 'aura_hell_domain 预设实景：地狱火环/火柱/余烬（预设纯字面量 layers）。',
  },
  {
    id: 'batch4_env_neon', group: '批次 4 环境氛围', map: 'neon', z: 360, lat: 1.0, speed: 0,
    kind: 'env', envTime: 12.5, note: '暴走夜城实景（high 档，G.time=12.5，lightning=0）。',
  },
  {
    id: 'batch4_env_yunque', group: '批次 4 环境氛围', map: 'yunque', z: 1650, lat: 0.0, speed: 0,
    kind: 'env', envTime: 12.5, note: '云阙天路实景（high 档，云海/松林/灯笼/牌楼）。',
  },
  {
    id: 'batch4_env_chixiu', group: '批次 4 环境氛围', map: 'chixiu', z: 3650, lat: 0.0, speed: 0,
    kind: 'env', envTime: 12.5, note: '赤锈荒原实景（high 档，夕阳/抽油机/骨肋/广告牌）。',
  },
  {
    id: 'batch4_env_youchao', group: '批次 4 环境氛围', map: 'youchao', z: 3300, lat: 0.0, speed: 0,
    kind: 'env', envTime: 12.5, note: '幽潮沉船滩实景（high 档，黑雨/船骸/鲸骨/灯塔）。',
  },
  {
    id: 'batch4_env_lightning_neon', group: '批次 4 环境氛围', map: 'neon', z: 360, lat: 1.0, speed: 0,
    kind: 'env', envTime: 12.5, lightning: 2.2, note: '闪电天穹高光（lightning=2.2）：天穹/城市 emissive 增益与闪电脉络。',
  },
  {
    id: 'batch4_env_lightning_youchao', group: '批次 4 环境氛围', map: 'youchao', z: 3300, lat: 0.0, speed: 0,
    kind: 'env', envTime: 12.5, lightning: 2.2, note: '幽潮风暴闪电高光（lightning=2.2）。',
  },
  {
    id: 'batch5_post_combat_flash_neon', group: '批次 5 后期/UI', map: 'neon', z: 360, lat: 1.1, speed: 24,
    kind: 'combat', side: 0, waitAfterHitMs: 25,
    note: '命中后 ~25ms 采样（post hit flash + chroma + bloom 叠加）：当前限幅避免基线式白屏过曝。',
  },
  {
    id: 'batch5_ui_results_neon', group: '批次 5 后期/UI', map: 'neon', z: 300, lat: 1.0, speed: 24,
    kind: 'ui_results', waitResultsMs: 1050, waitAfterHitMs: 0,
    note: '结算页实际 DOM 流程（finishNow→enterResults→1050ms）：当前 76 sparks / 130 shards 单容器节点池 + easing token；基线旧节点。',
  },
];

function raceSetupScript(sc) {
  const equip = sc.equip || null;
  return `
    dbg.freeze(false);
    dbg.previewStage && dbg.previewStage(null);
    dbg.previewSetMuted && dbg.previewSetMuted(true);
    if (G.state !== 'title') { try { dbg.returnToTitle(); } catch (e) {} await sleep(160); }
    const mapId = ${JSON.stringify(sc.map)};
    const card = document.querySelector('#map-select .map-card[data-map-id="' + mapId + '"]');
    if (!card) throw new Error('missing map card ' + mapId);
    card.click();
    await sleep(140);
    dbg.setQuality(${JSON.stringify(sc.quality || 'high')});
    dbg.start(0);
    if (G.state === 'countdown') dbg.skipCountdown();
    dbg.auto(false);
    const bn = document.getElementById('banner');
    if (bn) { bn.classList.remove('show'); bn.style.display = 'none'; }
    await sleep(180);
    const equiv = ${JSON.stringify(equip)};
    if (equiv && dbg.equipCosmetic) dbg.equipCosmetic(equiv.slot, equiv.id);
    const p = G.player;
    dbg.INPUT.keys = {};
    p.invuln = 99; p.health = 100; p.alive = true; p.crashTimer = 0; p.attackAnim = null; p.attackCooldown = 0;
    p.boosting = false; p.overdrive = 0; p.overdriveT = 0; p.shieldT = 0; p.weaponCharges = 0; p.weaponT = 0;
    p._previewBoostT = 0; p._previewAuraT = 0; p._auraPulseT = 0; p._auraOrbitT = 0; p._auraPillarT = 0;
    p._plumeT = 0; p._plumeOnT = 0; p._plumeOffT = 0; p._sprayAcc = 0; p._smokeAcc = 0;
    p.combo = 0; p.comboTime = 0; p.attackCooldown = 0; p.hitFlinch = 0; p.latVel = 0;
    p.z = ${sc.z}; p.lat = ${sc.lat}; p.speed = ${sc.speed || 0}; G.camLat = ${sc.lat};
    const f = G.fx;
    f.hitStop = 0; f.slowMo = 0; f.shake = 0; f.shakeDx = 0; f.shakeDy = 0; f.shakeVx = 0; f.shakeVy = 0;
    f.flash = 0; f.hitFlash = 0; f.glitch = 0; f.chroma = 0; f.camKick = 0; f.damageFlash = 0; f.lightning = 0;
    f.lightningPhase = 0; f.lightningTimer = 0; f.boostVis = 0; f.overdriveFlash = 0; f.letterbox = 0; f.fade = 0;
    if (f.lights) for (let i = 0; i < f.lights.length; i++) { const L = f.lights[i]; L.x = 0; L.y = 0; L.z = 0; L.r = 0; L.g = 0; L.b = 0; L.radius = 0; L.life = 0; L.maxLife = 0; }
    dbg.PARTS.count = 0;
    if (typeof fxResetRateAcc === 'function') { try { fxResetRateAcc(); } catch (e) {} }
    if (typeof dbg.resetAchLock === 'function') {}
    dbg.warp(${sc.z}, ${sc.lat}, 0);
    p.z = ${sc.z}; p.lat = ${sc.lat}; p.speed = ${sc.speed || 0}; p.latVel = 0; G.camLat = ${sc.lat};
    for (let i = 0; i < G.ais.length; i++) {
      const a = G.ais[i];
      a.z = ${sc.z} - 36 - i * 12; a.lat = -2.5 + i * 1.4; a.latVel = 0; a.alive = true; a.finished = false;
      a.invuln = 0; a.stunT = 0; a.hitFlinch = 0; a.crashTimer = 0; a.blockingBlockLock = false;
    }
    await sleep(${sc.waitSetupMs || 380});
    p.z = ${sc.z}; p.lat = ${sc.lat}; p.speed = ${sc.speed || 0}; p.latVel = 0; G.camLat = ${sc.lat};
  `;
}

function raceTriggerScript(sc) {
  if (sc.kind === 'combat' || sc.kind === 'weapon_bat') {
    const side = sc.side ?? 0;
    return `
      const p = G.player;
      if (${JSON.stringify(sc.kind)} === 'weapon_bat') { p.weaponCharges = 1; p.weaponT = 6; }
      p.attackAnim = null; p.attackCooldown = 0;
      const ai = G.ais[0];
      ai.z = p.z + 1.55; ai.lat = p.lat + ${side < 0 ? -1.05 : 1.05}; ai.speed = p.speed; ai.latVel = 0;
      ai.alive = true; ai.finished = false; ai.invuln = 0; ai.blockChance = 0; ai.stunT = 0;
      ai.hitFlinch = 0; ai.crashTimer = 0; ai.atk = null; ai.blockingBlockLock = false;
      if (ai.healthMax) ai.health = ai.healthMax; else ai.health = 100;
      for (let i = 1; i < G.ais.length; i++) { const a = G.ais[i]; a.z = p.z - 40 - i * 12; a.alive = true; a.finished = false; a.invuln = 0; }
      const hits0 = (G.stats && G.stats.hits) || 0;
      dbg.attack(${side});
      const t0 = performance.now();
      while (performance.now() - t0 < 15000 && (((G.stats && G.stats.hits) || 0) <= hits0)) {
        // Keep the target in strike range through the attack windup (at high speed the AI pace
        // can lag the player); this only positions the target, the real attack/hit path runs.
        if (ai.alive) { ai.z = p.z + 1.55; ai.lat = p.lat + ${side < 0 ? '-1.05' : '1.05'}; ai.speed = p.speed; ai.latVel = 0; ai.invuln = 0; ai.blockChance = 0; }
        // Slow/headless frames can delay the hit frame past a short wall-clock poll; re-issue the
        // attack only if it never started (cooldown clear, no swing anim, no hitstop).
        if (!p.attackAnim && !(p.attackCooldown > 0.02) && !(G.fx.hitStop > 0)) dbg.attack(${side});
        await sleep(4);
      }
      const hit = (((G.stats && G.stats.hits) || 0) > hits0);
      if (!hit) throw new Error('combat attack did not hit (stats.hits unchanged; state=' + G.state + ' alive=' + p.alive + ' frozen=' + !!G.frozen + ' anim=' + !!p.attackAnim + ' cooldown=' + p.attackCooldown + ' hitstop=' + G.fx.hitStop + ')');
      await sleep(${sc.waitAfterHitMs ?? 120});
    `;
  }
  if (sc.kind === 'boost') {
    return `
      const p = G.player;
      p.nitro = 100; p.nitroMax = 100; p.boosting = false; p._wasBoost = false; p._plumeT = 0; p._plumeOnT = 0; p._plumeOffT = 0;
      dbg.INPUT.keys.Space = true;
      await sleep(${sc.waitAfterTriggerMs ?? 240});
      const info = { boosting: !!p.boosting, nitro: +(p.nitro || 0).toFixed(1), speed: +(p.speed || 0).toFixed(1), plumeOnT: +(p._plumeOnT || 0).toFixed(3), plumeOffT: +(p._plumeOffT || 0).toFixed(3) };
      dbg.INPUT.keys.Space = false;
    `;
  }
  if (sc.kind === 'ai_exhaust') {
    return `
      const p = G.player;
      const ai = G.ais[0];
      ai.alive = true; ai.finished = false; ai.invuln = 0; ai.crashTimer = 0; ai.stunT = 0; ai.latVel = 0;
      ai.z = p.z + 8.5; ai.lat = p.lat + 0.65; ai.speed = 10.5; ai.boosting = false;
      if (ai.healthMax) ai.health = ai.healthMax; else ai.health = 100;
      for (let i = 1; i < G.ais.length; i++) { const a = G.ais[i]; a.z = p.z - 40 - i * 12; a.alive = true; a.finished = false; }
      await sleep(${sc.waitAfterTriggerMs ?? 650});
    `;
  }
  if (sc.kind === 'overdrive') {
    return `
      const p = G.player;
      p.overdrive = 100; p.overdriveT = 0; p.boosting = false;
      const t0 = performance.now();
      while (performance.now() - t0 < 500 && !(p.overdriveT > 0)) { await sleep(4); }
      if (!(p.overdriveT > 0)) throw new Error('overdrive did not activate');
      const burstAt = performance.now();
      await sleep(${sc.waitAfterTriggerMs ?? 300});
    `;
  }
  if (sc.kind === 'shield') {
    return `
      const p = G.player;
      p.shieldT = 8; p.shieldBreakT = 0;
      await sleep(${sc.waitAfterTriggerMs ?? 420});
    `;
  }
  if (sc.kind === 'lightning') {
    return `
      const p = G.player;
      const ai = G.ais[0];
      ai.alive = true; ai.finished = false; ai.invuln = 0; ai.crashTimer = 0; ai.stunT = 0; ai.latVel = 0;
      ai.z = p.z + 5.5; ai.lat = p.lat + 0.5; ai.speed = p.speed;
      if (ai.healthMax) ai.health = ai.healthMax; else ai.health = 100;
      for (let i = 1; i < G.ais.length; i++) { const a = G.ais[i]; a.z = p.z - 40 - i * 12; a.alive = true; a.finished = false; a.invuln = 0; }
      dbg.triggerPurpleLightning(p);
      await sleep(${sc.waitAfterTriggerMs ?? 95});
    `;
  }
  if (sc.kind === 'env') {
    return `
      dbg.freeze(true);
      G.time = ${sc.envTime || 12.5};
      G.fx.lightning = ${sc.lightning || 0}; G.fx.lightningPhase = 0; G.fx.lightningTimer = 0;
      const p = G.player;
      p.z = ${sc.z}; p.lat = ${sc.lat}; p.speed = 0; G.camLat = ${sc.lat};
      await sleep(40);
    `;
  }
  if (sc.kind === 'ui_results') {
    return `
      dbg.finishNow();
      await sleep(50);
      dbg.results();
      await sleep(${sc.waitResultsMs ?? 1050});
      dbg.freeze(true);
    `;
  }
  return `await sleep(100);`;
}


const COMBAT_SEQ_TARGETS = [-50, 0, 17, 35, 50, 80, 120, 200, 240, 320, 500];
const COMBAT_CONTACT_TARGETS = [-50, 0, 17, 50, 80, 120, 200, 320, 500];
const COMBAT_PHASE_NOTE = 'Kinetic Neon Impact（L0–L5，L5 可选省略）：L0 暖琥珀接触闪光（28–44ms，0.37–0.45 头盔直径）→ L1 主楔 + 小副楔（42–64ms，主楔沿力轴、副楔 ±26°，留负形缝）→ L2 细长动能拖尾（55–115ms，解析风阻位移，7 主轴 ±30° 力锥 + 2 条缩短切向短线）→ L3 材质火花（80–150ms，亮琥珀自发光 + 重力弧线短拖尾，力向锥内发射，默认骑手材质 + 预留接口）→ L4 暗色三角微碎屑（105–220ms，非自发光，力向锥内旋转/重力抛洒 + 1 片短反向碎屑，慢衰减余烬可读至 +200ms）；总时长约 200–240ms，≤500ms 回收；单次命中仅点亮 1 盏灯；无完整圆环/星芒/机械放射。';
const KINETIC_PHASE_NOTE = COMBAT_PHASE_NOTE + ' 全序列真实 rAF 连续单次命中，0/+17/+35ms 为峰值/楔片窗口，+120ms 核心不可见，+200ms 残留 ≤5%，+320ms 无残留，+500ms 已回收。';
const COMBAT_PRESET_SEQS = [
  { slug: 'thunder', title: '雷暴崩碎', note: '主题保留电光青蓝/雷蓝主色与紫蓝边缘，几何使用 Kinetic Neon Impact L0-L4 暖色主题坡（无星芒/圆环）。' },
  { slug: 'crimson_lotus', title: '赤焰莲爆', note: '主题保留绯红/金橙主色与洋红边缘，几何使用 Kinetic Neon Impact L0-L4 主题坡（无星芒/圆环）。' },
  { slug: 'golden_stamp', title: '碎金星爆', note: '主题保留黄金/琥珀主色与暖橙边缘，几何使用 Kinetic Neon Impact L0-L4 主题坡（无星芒/圆环）。' },
  { slug: 'abyss_tide', title: '幽潮漩涡', note: '主题保留幽潮青碧/深海蓝主色与青蓝边缘，几何使用 Kinetic Neon Impact L0-L4 主题坡（无星芒/圆环）。' },
  { slug: 'hell_shatter', title: '天崩狱灭', note: '地狱限定主题保留黑红/熔金主色与暗色描边，几何使用 Kinetic Neon Impact L0-L4 主题坡（无星芒/圆环）。' },
];
const SEQ_SPECS = [
  {
    id: 'pilot-a-combat', title: 'Pilot A — 战斗打击 Kinetic Neon Impact 节奏（fx.combat.hit）', buildKeyTargets: ['baseline', 'current'],
    layer: 'fx', target: 'fx.combat.hit', carrier: 'rider', equip: { slot: 'fxCombat', id: 'combat_default' },
    trigger: `dbg.previewRiderFx('combat');`, durationMs: 520,
    phaseNote: KINETIC_PHASE_NOTE,
    targets: COMBAT_SEQ_TARGETS, contactTargets: COMBAT_CONTACT_TARGETS,
  },
  {
    id: 'pilot-a-heavy', title: 'Pilot A — 重击 Kinetic Neon Impact 节奏（fx.combat.heavy）', buildKeyTargets: ['baseline', 'current'],
    layer: 'fx', target: 'fx.combat.heavy', carrier: 'rider', equip: { slot: 'fxCombat', id: 'combat_default' },
    trigger: `dbg.previewRiderFx('combat');`, durationMs: 520,
    phaseNote: KINETIC_PHASE_NOTE + ' 重击档：L1 3 楔片、L3 6 火花、L4 5 碎屑，点光峰值 7.5 且在 90ms 内指数归零。',
    targets: COMBAT_SEQ_TARGETS, contactTargets: COMBAT_CONTACT_TARGETS,
  },
  ...COMBAT_PRESET_SEQS.map(p => ({
    id: `preset-combat-${p.slug}`, title: `战斗预设 · ${p.title}（cos.combat.combat_${p.slug}）`, buildKeyTargets: ['baseline', 'current'],
    layer: 'cosmetic', target: `cos.combat.combat_${p.slug}`, carrier: 'rider', equip: { slot: 'fxCombat', id: `combat_${p.slug}` },
    trigger: `dbg.previewRiderFx('combat');`, durationMs: 520,
    phaseNote: KINETIC_PHASE_NOTE + ' ' + p.note,
    targets: COMBAT_SEQ_TARGETS, contactTargets: COMBAT_CONTACT_TARGETS,
  })),
  {
    id: 'kinetic-isolated-high', title: 'Kinetic Neon Impact — 孤立接触表（fx.combat.hit / high）', buildKeyTargets: ['current'],
    layer: 'fx', target: 'fx.combat.hit', carrier: 'rider', equip: { slot: 'fxCombat', id: 'combat_default' },
    trigger: `dbg.previewRiderFx('combat');`, durationMs: 520, quality: 'high',
    phaseNote: KINETIC_PHASE_NOTE,
    targets: COMBAT_SEQ_TARGETS, contactTargets: COMBAT_CONTACT_TARGETS,
  },
  {
    id: 'kinetic-isolated-ultra', title: 'Kinetic Neon Impact — 孤立接触表（fx.combat.hit / ultra）', buildKeyTargets: ['current'],
    layer: 'fx', target: 'fx.combat.hit', carrier: 'rider', equip: { slot: 'fxCombat', id: 'combat_default' },
    trigger: `dbg.previewRiderFx('combat');`, durationMs: 520, quality: 'ultra',
    phaseNote: KINETIC_PHASE_NOTE,
    targets: COMBAT_SEQ_TARGETS, contactTargets: COMBAT_CONTACT_TARGETS,
  },
  {
    id: 'kinetic-isolated-fast', title: 'Kinetic Neon Impact — 孤立降级接触表（fx.combat.hit / fast）', buildKeyTargets: ['current'],
    layer: 'fx', target: 'fx.combat.hit', carrier: 'rider', equip: { slot: 'fxCombat', id: 'combat_default' },
    trigger: `dbg.previewRiderFx('combat');`, durationMs: 520, quality: 'fast',
    phaseNote: KINETIC_PHASE_NOTE + ' fast 档降级验证：保留 L0–L4 形状（tierLocked），无 distort/point light/smoke。',
    targets: COMBAT_SEQ_TARGETS, contactTargets: COMBAT_CONTACT_TARGETS,
  },
  {
    id: 'kinetic-gameplay-light-neon', title: '实机正常速度 — 轻击 punch（fx.combat.hit / neon / speed 24）', buildKeyTargets: ['current'],
    layer: 'fx', target: 'fx.combat.hit', carrier: 'rider', equip: { slot: 'fxCombat', id: 'combat_default' },
    gameplay: true, map: 'neon', z: 360, lat: 1.1, speed: 24, side: -1, quality: 'high',
    trigger: `dbg.attack(-1);`, durationMs: 520,
    phaseNote: KINETIC_PHASE_NOTE + ' 真实游戏内赛道霓虹（speed 24 正常速度），真实 attack→hitEnemy→fxImpactEvent，连续单次命中。',
    targets: COMBAT_SEQ_TARGETS, contactTargets: COMBAT_CONTACT_TARGETS,
    captionNote: '真实游戏内场景（neon / race / high / speed 24 / punch 轻击） · 3×3 接触表（全 11 帧见 player.html 与 meta.json）',
  },
  {
    id: 'kinetic-gameplay-heavy-neon', title: '实机正常速度 — 重击 kick（fx.combat.heavy / neon / speed 24）', buildKeyTargets: ['current'],
    layer: 'fx', target: 'fx.combat.heavy', carrier: 'rider', equip: { slot: 'fxCombat', id: 'combat_default' },
    gameplay: true, map: 'neon', z: 360, lat: 1.1, speed: 24, side: 1, quality: 'high',
    trigger: `dbg.attack(1);`, durationMs: 520,
    phaseNote: KINETIC_PHASE_NOTE + ' 真实游戏内赛道霓虹（speed 24 正常速度），真实 attack→hitEnemy→fxImpactEvent，连续单次命中（heavy kick）。',
    targets: COMBAT_SEQ_TARGETS, contactTargets: COMBAT_CONTACT_TARGETS,
    captionNote: '真实游戏内场景（neon / race / high / speed 24 / kick 重击） · 3×3 接触表（全 11 帧见 player.html 与 meta.json）',
  },
  {
    id: 'kinetic-gameplay-heavy-highspeed', title: '实机高速 — 重击 kick（fx.combat.heavy / neon / speed 70）', buildKeyTargets: ['current'],
    layer: 'fx', target: 'fx.combat.heavy', carrier: 'rider', equip: { slot: 'fxCombat', id: 'combat_default' },
    gameplay: true, map: 'neon', z: 360, lat: 1.1, speed: 70, side: 1, quality: 'high',
    trigger: `dbg.attack(1);`, durationMs: 520,
    phaseNote: KINETIC_PHASE_NOTE + ' 最严苛高速实机场景（neon speed 70），真实 attack→hitEnemy→fxImpactEvent，连续单次命中（heavy kick）。',
    targets: COMBAT_SEQ_TARGETS, contactTargets: COMBAT_CONTACT_TARGETS,
    captionNote: '真实游戏内高速场景（neon / race / high / speed 70 / kick 重击） · 3×3 接触表（全 11 帧见 player.html 与 meta.json）',
  },
  {
    id: 'pilot-b-nitro', title: 'Pilot B — 氮气烈焰三段节奏（fx.nitro.flame-plume）', buildKeyTargets: ['baseline', 'current'],
    layer: 'fx', target: 'fx.nitro.flame-plume', carrier: 'rider', equip: { slot: 'fxBoost', id: 'boost_default' },
    trigger: `dbg.previewRiderFx('boost');`, durationMs: 1260,
    phaseNote: '预热 0–80ms（短焰、低速率 0.6→0.9）→ 爆发 80–200ms（速率 ×1.6、纵向拉伸 1.2）→ 稳态/释放 ~200ms 后（长羽流 + 火星/烟雾）。',
    targets: [-45, 20, 60, 95, 135, 185, 260, 420, 760],
  },
  {
    id: 'pilot-c-overdrive', title: 'Pilot C — 超频激活/持续三段节奏（fx.overdrive.rings）', buildKeyTargets: ['baseline', 'current'],
    layer: 'fx', target: 'fx.overdrive.rings', carrier: 'rider', equip: { slot: 'fxAura', id: 'aura_cyber_matrix' },
    trigger: `dbg.previewRiderFx('aura');`, durationMs: 1260,
    phaseNote: '激活瞬时爆发（0–120ms 冲击环/星芒）→ 脉冲环/轨道/火柱过冲（120–420ms）→ 持续余烬/轨道衰减（420–1200ms）。',
    targets: [-45, 25, 65, 110, 165, 240, 360, 560, 880],
  },
];

function pickNearestFrames(frames, targets) {
  const used = new Set();
  const selected = [];
  for (const t of targets) {
    let best = null, bestD = Infinity;
    for (let i = 0; i < frames.length; i++) {
      if (used.has(i)) continue;
      const d = Math.abs(frames[i].relMs - t);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best == null) continue;
    used.add(best);
    selected.push(frames[best]);
  }
  selected.sort((a, b) => a.relMs - b.relMs);
  return selected;
}

function buildContactHTML(title, subtitle, phaseNote, selected, samples, build, spec, labelText) {
  const cells = selected.map(f => {
    const frameAge = f.simAgeMs != null ? f.simAgeMs : f.relMs;
    const nearest = build !== 'baseline' && samples && samples.length ? samples.reduce((a, s) => {
      const sa = s.simAgeMs != null && f.simAgeMs != null ? s.simAgeMs : (s.rel ?? s.relMs ?? 1e9);
      return Math.abs(sa - frameAge) < Math.abs(((a.simAgeMs != null && f.simAgeMs != null ? a.simAgeMs : (a.rel ?? a.relMs ?? 1e9))) - frameAge) ? s : a;
    }, samples[0]) : null;
    const metaBits = [];
    if (f.simAgeMs != null) metaBits.push('sim ' + Math.round(f.simAgeMs) + ' ms');
    if (nearest && (nearest.rel != null || nearest.relMs != null)) {
      if (nearest.parts != null) metaBits.push('parts ' + nearest.parts);
      if (nearest.core != null) metaBits.push('core ' + nearest.core);
      if (nearest.sec != null) metaBits.push('sec ' + nearest.sec);
      if (nearest.amb != null) metaBits.push('amb ' + nearest.amb);
      if (nearest.lights != null) metaBits.push('lights ' + nearest.lights);
    }
    const sign = f.relMs >= 0 ? '+' : '';
    return `<figure><div class="thumb"><img src="${f.file}" loading="eager"></div><figcaption><b>${sign}${Math.round(f.relMs)} ms</b> <span>${metaBits.join(' · ')}</span></figcaption></figure>`;
  }).join('');
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><title>${title} — ${build}</title>
<style>
  *{box-sizing:border-box} html,body{margin:0;background:#080c12;color:#dbe7f5;font-family:'Segoe UI',system-ui,'Microsoft YaHei',sans-serif;overflow:hidden}
  .wrap{width:1500px;padding:16px 22px 18px;background:radial-gradient(circle at 50% 0%,#132234 0%,#080c12 64%)}
  h1{font-size:19px;margin:0 0 3px;letter-spacing:.02em;color:#f1f7ff}
  .sub{font-size:12px;color:#8fa6be;margin-bottom:4px}
  .note{font-size:12px;color:#c7d6e6;margin-bottom:8px;line-height:1.35}
  .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:9px 10px}
  figure{margin:0;background:#0d141d;border:1px solid #223247;border-radius:6px;overflow:hidden}
  .thumb{width:100%;aspect-ratio:16/9;overflow:hidden;background:#000}
  .thumb img{display:block;width:100%;height:100%;object-fit:cover;transform:scale(1.55);transform-origin:50% 56%;background:#000}
  figcaption{display:flex;justify-content:space-between;align-items:center;padding:4px 8px;font-size:12px;color:#a8bdd4;line-height:1.2}
  figcaption b{color:#7fe0ff;font-family:Consolas,monospace}
  figcaption span{font-family:Consolas,monospace;font-size:11px;color:#8ea4bb}
</style>
<div class="wrap">
  <h1>${title}</h1>
  <div class="sub">${labelText || (build === 'baseline' ? 'BEFORE · baseline 2839d85' : 'AFTER · current ' + (subtitle || ''))} · ${spec.captionNote || ('工作台独立舞台（previewStage: layer=' + spec.layer + ', target=' + spec.target + ', carrier=' + spec.carrier + ', background=false, muted=true）')} · 3×3 接触表（中心 1.55× 放大，便于查看短促前摇/爆发/侵蚀）</div>
  <div class="note">${phaseNote}</div>
  <div class="grid">${cells}</div>
</div></html>`;
}

function buildPlayerHTML(title, subtitle, phaseNote, frames, samples, build, spec, triggerInfo, labelText) {
  const data = {
    title, build, buildLabel: labelText || '', target: spec.target, phaseNote,
    frames: frames.map(f => ({ file: f.file, relMs: Math.round(f.relMs), simAgeMs: f.simAgeMs != null ? Math.round(f.simAgeMs) : null })),
    samples: (samples || []).filter(s => (s.rel != null || s.relMs != null)).map(s => ({
      rel: Math.round(s.rel ?? s.relMs), simAgeMs: s.simAgeMs != null ? Math.round(s.simAgeMs) : null,
      parts: s.parts, core: s.core, sec: s.sec, amb: s.amb, lights: s.lights,
      distort: s.distort, hitstop: s.hitstop, slowMo: s.slowMo, boostT: s.boostT, auraT: s.auraT,
    })),
    triggerInfo: triggerInfo || null,
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><title>${title} — ${build} — frame player</title>
<style>
  *{box-sizing:border-box} body{margin:0;background:#080c12;color:#dbe7f5;font-family:'Segoe UI',system-ui,'Microsoft YaHei',sans-serif;padding:16px 20px}
  h1{font-size:18px;margin:0 0 4px} .sub{font-size:12px;color:#8fa6be;margin-bottom:8px} .note{font-size:12px;color:#b9cadd;margin-bottom:10px}
  .stage{position:relative;width:960px;height:540px;background:#000;border:1px solid #223247;border-radius:6px;overflow:hidden}
  .stage img{width:100%;height:100%;object-fit:contain;display:block;background:#000}
  .badge{position:absolute;left:10px;top:10px;background:rgba(0,0,0,.66);border:1px solid #2e4a64;border-radius:4px;padding:4px 8px;font:12px Consolas,monospace;color:#7fe0ff}
  .controls{width:960px;margin-top:10px;display:flex;gap:10px;align-items:center}
  button{background:#14263a;border:1px solid #345a7e;color:#dff2ff;border-radius:4px;padding:6px 14px;cursor:pointer;font-size:13px}
  button:hover{background:#1d3854} input[type=range]{flex:1}
  .stats{font:12px Consolas,monospace;color:#9eb4ca;margin-top:7px;width:960px;min-height:18px}
  .meta{font:11px Consolas,monospace;color:#6f879e;margin-top:6px;width:960px}
</style>
<h1>${title}</h1>
<div class="sub">${labelText || (build === 'baseline' ? 'BEFORE · baseline 2839d85' : 'AFTER · current ' + (subtitle || ''))} · ${spec.captionNote || '多帧录制播放器'} · 多帧录制播放器（原始 JPEG 帧序列，时间戳相对触发时刻）</div>
<div class="note">${phaseNote}</div>
<div class="stage"><img id="frame"><div class="badge" id="badge">—</div></div>
<div class="controls">
  <button id="play">▶ 播放</button>
  <button id="prev">◀ 上一帧</button>
  <button id="next">下一帧 ▶</button>
  <input id="scrub" type="range" min="0" max="1" value="0">
</div>
<div class="stats" id="stats"></div>
<div class="meta" id="meta"></div>
<script>
const D = ${json};
const img = document.getElementById('frame'), badge = document.getElementById('badge'), stats = document.getElementById('stats');
const scrub = document.getElementById('scrub'), meta = document.getElementById('meta');
scrub.max = Math.max(0, D.frames.length - 1);
let idx = 0, playing = false, timer = null;
function sampleAt(ms) {
  if (!D.samples || !D.samples.length) return null;
  let best = D.samples[0];
  for (const s of D.samples) if (Math.abs(s.rel - ms) < Math.abs(best.rel - ms)) best = s;
  return best;
}
function show(i, keepPlaying) {
  if (!D.frames.length) return;
  idx = Math.max(0, Math.min(D.frames.length - 1, i));
  const f = D.frames[idx];
  img.src = f.file;
  scrub.value = idx;
  badge.textContent = (f.relMs >= 0 ? '+' : '') + f.relMs + ' ms' + (f.simAgeMs != null ? ' · sim ' + f.simAgeMs + ' ms' : '');
  const s = sampleAt(f.simAgeMs != null ? f.simAgeMs : f.relMs);
  if (s) {
    stats.textContent = 'parts ' + (s.parts ?? '-') + ' · core ' + (s.core ?? '-') + ' · sec ' + (s.sec ?? '-') + ' · amb ' + (s.amb ?? '-') + ' · lights ' + (s.lights ?? '-') + (s.hitstop ? ' · hitstop ' + s.hitstop : '') + (s.slowMo ? ' · slowMo ' + s.slowMo : '');
  } else stats.textContent = '';
  meta.textContent = (D.buildLabel ? D.buildLabel + ' · ' : '') + 'frame ' + (idx + 1) + '/' + D.frames.length + ' · ' + f.file + (D.triggerInfo ? ' · trigger=' + JSON.stringify(D.triggerInfo) : '');
}
function stop() { playing = false; if (timer) clearTimeout(timer); timer = null; const b = document.getElementById('play'); if (b) b.textContent = '▶ 播放'; }
function playFrom(i) {
  if (!D.frames.length) return;
  playing = true; document.getElementById('play').textContent = '❚❚ 暂停';
  let cur = i;
  function step() {
    if (!playing) return;
    show(cur);
    cur++;
    if (cur >= D.frames.length) { stop(); return; }
    const dt = Math.max(8, D.frames[cur].relMs - D.frames[cur - 1].relMs);
    timer = setTimeout(step, dt);
  }
  step();
}
document.getElementById('play').onclick = () => { if (playing) stop(); else playFrom(idx >= D.frames.length - 1 ? 0 : idx); };
document.getElementById('prev').onclick = () => { stop(); show(idx - 1); };
document.getElementById('next').onclick = () => { stop(); show(idx + 1); };
scrub.oninput = () => { stop(); show(+scrub.value); };
show(0);
</script></html>`;
}

// Real-flow scenes declare ONLY exact catalog IDs that are genuinely visible in
// that captured frame. No prefix wildcards: cosmetic presets are covered solely
// by their own dedicated STAGE_SPECS cards, and shared map cards never absorb
// unrelated entries.
const RACE_COVERS = {
  batch1_pilotA_combat_kick_neon: { exact: ['fx.combat.hit'], prefixes: ['fx.combat.'] },
  batch1_combat_light_punch_neon: { exact: ['fx.combat.hit'], prefixes: ['fx.combat.'] },
  batch1_kinetic_heavy_highspeed_neon: { exact: ['fx.combat.hit'], prefixes: ['fx.combat.'] },
  batch1_weapon_bat_chixiu: { exact: ['fx.weapon.slash'], prefixes: ['fx.weapon.'] },
  batch1_lightning_strike_yunque: { exact: ['fx.lightning.purple-strike'], prefixes: ['fx.lightning.'] },
  pilotB_batch2_boost_yunque: { exact: ['fx.nitro.flame-plume'], prefixes: ['fx.nitro.', 'fx.emitter.', 'fx.particle.'] },
  batch2_ai_exhaust_neon: { exact: ['fx.ai.exhaust-glow'], prefixes: ['fx.ai.', 'fx.nitro.'] },
  pilotC_batch3_overdrive_yunque: { exact: ['fx.overdrive.rings'], prefixes: ['fx.overdrive.'] },
  batch3_shield_energy_chixiu: { exact: ['fx.shield.energy'], prefixes: ['fx.shield.'] },
  batch3_aura_hell_domain_youchao: { exact: ['fx.overdrive.rings'], prefixes: ['fx.overdrive.'] },
  batch4_env_neon: { exact: [], prefixes: ['env.'] },
  batch4_env_yunque: { exact: [], prefixes: ['env.'] },
  batch4_env_chixiu: { exact: [], prefixes: ['env.'] },
  batch4_env_youchao: { exact: [], prefixes: ['env.'] },
  batch4_env_lightning_neon: { exact: ['env.sky.lightning-veins'], prefixes: ['env.'] },
  batch4_env_lightning_youchao: { exact: ['env.sky.lightning-veins'], prefixes: ['env.'] },
  batch5_post_combat_flash_neon: { exact: ['post.hit-flash', 'fx.combat.hit'], prefixes: ['post.', 'fx.combat.'] },
  batch5_ui_results_neon: { exact: ['ui.results.sparks-confetti'], prefixes: ['ui.results.'] },
};
for (const sc of RACE_SCENARIOS) sc.covers = RACE_COVERS[sc.id] || { exact: [], prefixes: [] };

export {
  stageCfg,
  STAGE_SPECS,
  COSMETIC_STAGE_DEFS,
  RACE_COVERS,
  RACE_SCENARIOS,
  raceSetupScript,
  raceTriggerScript,
  SEQ_SPECS,
  pickNearestFrames,
  buildContactHTML,
  buildPlayerHTML,
};

