// ==================== maps/20-chixiu.js ====================
// 赤锈 RUSTLAND — 落日荒原公路
// 纯自定义废土场景：不用霓虹楼群；每一段都是自己的骨架、油田、跑道与废墟。

const CHIXIU_DISTRICTS = [
  { key: 'rustgate', index: '01', name: '锈门岭', en: 'RUSTGATE', start: 0, end: 1600,
    a: [1.00, 0.60, 0.26], b: [1.00, 0.36, 0.16], fog: [0.075, 0.040, 0.035], hexA: '#ffb347', hexB: '#ff6a3a', accent: '#ffcf8a',
    tagline: '锈蚀的闸门还在吱呀作响',
    brief: '从拆车场冲出去的铁皮骑手，油门就是唯一的告别。废车堆满路肩，远处的水塔还挂着半截招牌。' },
  { key: 'boneflat', index: '02', name: '白骨盐滩', en: 'BONEFLAT', start: 1600, end: 3300,
    a: [0.98, 0.85, 0.58], b: [0.55, 0.80, 0.80], fog: [0.120, 0.078, 0.055], hexA: '#ffe0a6', hexB: '#7fd6d1', accent: '#ffe9c2',
    tagline: '巨兽的肋骨横在盐壳上',
    brief: '白得晃眼的盐滩没有影子，只有风、旧涡轮机，和插在路边的铁签。一整排肋骨从路沟里拱起来。' },
  { key: 'tarwells', index: '03', name: '焦油油田', en: 'TARWELLS', start: 3300, end: 5000,
    a: [1.00, 0.46, 0.12], b: [0.38, 0.64, 0.70], fog: [0.070, 0.036, 0.030], hexA: '#ff8a2f', hexB: '#6fb7c4', accent: '#ffc37a',
    tagline: '地面在渗黑，塔顶在烧',
    brief: '磕头机和储罐排到天边，火炬把半边黄昏染成焦糖色。暗处的油塘泛着紫光，别压上去。' },
  { key: 'runway', index: '04', name: '坠机跑道', en: 'FALLEN RUNWAY', start: 5000, end: 6700,
    a: [1.00, 0.62, 0.30], b: [0.95, 0.34, 0.22], fog: [0.085, 0.045, 0.040], hexA: '#ffb14f', hexB: '#ff5e4a', accent: '#ffd6a1',
    tagline: '跑道尽头是一架没落地的大鸟',
    brief: '导航塔还亮着，旧客机断成三截躺在路肩。碎石与胎痕把应急跑道染成灰色，风里都是煤油味。' },
  { key: 'canyon', index: '05', name: '铁骸峡谷', en: 'IRONBONE CANYON', start: 6700, end: 8300,
    a: [1.00, 0.42, 0.18], b: [0.93, 0.65, 0.32], fog: [0.085, 0.035, 0.030], hexA: '#ff7a3a', hexB: '#e6a35a', accent: '#ffb988',
    tagline: '红岩像骨头一样插进天空',
    brief: '层层石柱夹着公路，天然石拱在头顶合拢。车灯只照得到下一个弯，和石壁上凿出的信号灯。' },
  { key: 'cinder', index: '06', name: '焚城废墟', en: 'CINDER CITY', start: 8300, end: 9800,
    a: [1.00, 0.36, 0.12], b: [0.80, 0.20, 0.20], fog: [0.050, 0.042, 0.048], hexA: '#ff8a45', hexB: '#c9443c', accent: '#ffb27a',
    tagline: '楼塌了一半，窗还亮着',
    brief: '烧空的塔楼歪在两侧，余烬顺着裂缝往下掉。灰色尘土掩住隔壁街区，只剩霓虹的残骸还在闪。' },
  { key: 'sunfall', index: '07', name: '落日尽头', en: 'SUNFALL', start: 9800, end: 12000,
    a: [1.00, 0.72, 0.30], b: [0.95, 0.30, 0.26], fog: [0.120, 0.050, 0.045], hexA: '#ffd17a', hexB: '#ff5a4a', accent: '#ffe2ad',
    tagline: '太阳压在地平线上，等你撞线',
    brief: '公路抛开所有废墟，笔直指向落日。石塔与火盆排在两旁，最后一座巨门横在天与地之间。' },
];

const CHIXIU_SECTORS = [1600, 3300, 5000, 6700, 8300, 9800];

const CHIXIU_GRADES = [
  { g: 'D', min: 0, title: '油渍菜鸟', sub: '刚下车，先擦干净护目镜' },
  { g: 'C', min: 50, title: '盐滩过客', sub: '荒地记住了你的车辙' },
  { g: 'B', min: 95, title: '公路拾荒者', sub: '从废铁堆里捡回一条命' },
  { g: 'A', min: 140, title: '废土快刀', sub: '弯道开始对你客气了' },
  { g: 'S', min: 185, title: '赤锈车神', sub: '整条公路都在给你让道' },
  { g: 'SS', min: 228, title: '落日骑士', sub: '落日只为你多留了一秒' },
  { g: 'SSS', min: 265, title: '荒原传说', sub: '废土从此只传你的名字' },
];

const CHIXIU_AI_ROSTER = [
  { name: '铁皮', title: '拆车场学徒', tier: 0, style: 'kick', speedMax: 44, healthMax: 56, aggr: 0.36, dmg: 0.78, block: 0.02, preferSide: -1, startZ: 23, startLat: -1.8,
    pal: { primary: [0.22, 0.20, 0.17], accent: [0.92, 0.62, 0.25], visor: [1.00, 0.72, 0.32], suit: [0.045, 0.040, 0.035], scarf2: [0.86, 0.30, 0.16] } },
  { name: '锈钉', title: '拾荒女骑', tier: 0, style: 'combo', speedMax: 45, healthMax: 50, aggr: 0.44, dmg: 0.70, block: 0.04, preferSide: 1, startZ: 25.5, startLat: 5.4,
    pal: { primary: [0.30, 0.10, 0.06], accent: [1.00, 0.40, 0.18], visor: [1.00, 0.50, 0.25], suit: [0.050, 0.030, 0.025], scarf2: [0.95, 0.80, 0.30] } },
  { name: '飞沙', title: '盐滩飞仔', tier: 0, style: 'punch', speedMax: 43, healthMax: 58, aggr: 0.35, dmg: 0.80, block: 0.03, preferSide: -1, startZ: 28, startLat: -5.4,
    pal: { primary: [0.25, 0.21, 0.12], accent: [0.95, 0.85, 0.60], visor: [1.00, 0.90, 0.65], suit: [0.045, 0.040, 0.030], scarf2: [0.35, 0.55, 0.55] } },
  { name: '灰鼠', title: '荒原邮差', tier: 0, style: 'brawler', speedMax: 44.5, healthMax: 60, aggr: 0.40, dmg: 0.84, block: 0.05, preferSide: 1, startZ: 33, startLat: 1.8,
    pal: { primary: [0.10, 0.14, 0.13], accent: [0.55, 0.75, 0.45], visor: [0.70, 0.90, 0.55], suit: [0.030, 0.040, 0.035], scarf2: [0.90, 0.55, 0.20] } },
  { name: '老烟', title: '油井护工', tier: 1, style: 'pipe', weapon: 'pipe', speedMax: 46, healthMax: 88, aggr: 0.56, dmg: 0.98, block: 0.16, preferSide: 1, startZ: 35.5, startLat: -5.4,
    pal: { primary: [0.15, 0.10, 0.08], accent: [1.00, 0.55, 0.25], visor: [1.00, 0.65, 0.35], suit: [0.040, 0.034, 0.030], scarf2: [0.70, 0.55, 0.30] } },
  { name: '沙暴', title: '盐湖猎手', tier: 1, style: 'combo', speedMax: 46.5, healthMax: 74, aggr: 0.63, dmg: 0.92, block: 0.15, preferSide: -1, startZ: 38, startLat: 5.4,
    pal: { primary: [0.30, 0.20, 0.07], accent: [1.00, 0.78, 0.32], visor: [1.00, 0.85, 0.50], suit: [0.045, 0.035, 0.025], scarf2: [0.80, 0.25, 0.12] } },
  { name: '铁牛', title: '废料场恶霸', tier: 1, style: 'ram', speedMax: 45.5, healthMax: 92, aggr: 0.60, dmg: 1.00, block: 0.12, preferSide: 1, startZ: 41.5, startLat: -1.8,
    pal: { primary: [0.18, 0.07, 0.05], accent: [0.90, 0.25, 0.12], visor: [1.00, 0.35, 0.20], suit: [0.035, 0.025, 0.022], scarf2: [0.95, 0.75, 0.25], spikes: true } },
  { name: '野狗', title: '改车狂徒', tier: 1, style: 'kickCombo', speedMax: 47, healthMax: 80, aggr: 0.64, dmg: 0.95, block: 0.13, preferSide: -1, startZ: 44.5, startLat: 1.8,
    pal: { primary: [0.10, 0.08, 0.18], accent: [0.75, 0.45, 0.90], visor: [0.90, 0.60, 1.00], suit: [0.035, 0.030, 0.045], scarf2: [1.00, 0.50, 0.15] } },
  { name: '钢骨', title: '废铁拳王', tier: 2, style: 'slam', weapon: 'pipe', speedMax: 48, healthMax: 114, aggr: 0.72, dmg: 1.08, block: 0.18, preferSide: -1, startZ: 47.5, startLat: -5.4,
    pal: { primary: [0.10, 0.12, 0.17], accent: [0.55, 0.72, 0.95], visor: [0.65, 0.85, 1.00], suit: [0.030, 0.035, 0.045], scarf2: [1.00, 0.40, 0.15], spikes: true } },
  { name: '火蜥', title: '拖车链煞', tier: 2, style: 'chain', weapon: 'chain', speedMax: 48.5, healthMax: 104, aggr: 0.76, dmg: 1.12, block: 0.20, preferSide: 1, startZ: 51, startLat: 5.4,
    pal: { primary: [0.30, 0.08, 0.04], accent: [1.00, 0.50, 0.10], visor: [1.00, 0.60, 0.20], suit: [0.045, 0.025, 0.020], scarf2: [1.00, 0.85, 0.30] } },
  { name: '绞盘', title: '公路判官', tier: 3, style: 'lunge', speedMax: 50.5, healthMax: 144, aggr: 0.85, dmg: 1.25, block: 0.30, preferSide: 1, startZ: 54, startLat: -1.8,
    pal: { primary: [0.20, 0.10, 0.12], accent: [1.00, 0.32, 0.30], visor: [1.00, 0.40, 0.30], suit: [0.040, 0.028, 0.030], scarf2: [1.00, 0.70, 0.20], spikes: true } },
  { name: '赤锈王', title: '落日暴君', tier: 4, style: 'boss', weapon: 'blade', speedMax: 51.5, healthMax: 196, aggr: 0.97, dmg: 1.30, block: 0.40, preferSide: 1, startZ: 58, startLat: 1.8, boss: true,
    pal: { primary: [0.33, 0.07, 0.035], accent: [1.00, 0.48, 0.10], visor: [1.00, 0.25, 0.08], suit: [0.035, 0.022, 0.020], scarf2: [1.00, 0.74, 0.22], spikes: true, boss: true } },
];

const CHIXIU_ATTACK_DEFS = typeof NEON_ATTACK_DEFS === 'undefined' ? undefined : {
  ...NEON_ATTACK_DEFS,
  jab: { ...NEON_ATTACK_DEFS.jab, label: '生锈刺拳' },
  haymaker: { ...NEON_ATTACK_DEFS.haymaker, label: '重锤摆拳' },
  combo: { ...NEON_ATTACK_DEFS.combo, label: '盐粒连打' },
  shove: { ...NEON_ATTACK_DEFS.shove, label: '顶肩' },
  kick: { ...NEON_ATTACK_DEFS.kick, label: '铁靴鞭腿' },
  kickCombo: { ...NEON_ATTACK_DEFS.kickCombo, label: '连环骨踢' },
  pipe: { ...NEON_ATTACK_DEFS.pipe, label: '铁管横扫' },
  chain: { ...NEON_ATTACK_DEFS.chain, label: '拖车链刃' },
  slam: { ...NEON_ATTACK_DEFS.slam, label: '碎骨重锤' },
  ramCharge: { ...NEON_ATTACK_DEFS.ramCharge, label: '焦油冲撞' },
  bossSweep: { ...NEON_ATTACK_DEFS.bossSweep, label: '锈焰横斩' },
  bossRush: { ...NEON_ATTACK_DEFS.bossRush, label: '落日突进' },
  bossFury: { ...NEON_ATTACK_DEFS.bossFury, label: '赤锈灭世' },
};

const CHIXIU_THEME_CSS = `
html[data-map="chixiu"] #app{background:#0b0607;}
html[data-map="chixiu"] #title{
  background:
    linear-gradient(90deg, rgba(12,6,8,.94) 0%, rgba(18,8,8,.72) 31%, rgba(38,15,9,.28) 52%, rgba(20,8,8,.5) 76%, rgba(12,5,7,.84) 100%),
    linear-gradient(180deg, rgba(12,5,8,.8) 0%, rgba(20,8,8,0) 22%, rgba(20,8,8,0) 68%, rgba(10,4,5,.94) 100%);
}
html[data-map="chixiu"] #title::before{
  opacity:.45;
  background-image:linear-gradient(rgba(255,150,70,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(255,110,50,.05) 1px,transparent 1px);
  background-size:72px 72px;
}
html[data-map="chixiu"] .eyebrow-tag{border-color:rgba(255,140,60,.55);color:#ffd09a;background:rgba(255,110,40,.1);}
html[data-map="chixiu"] .title-record{color:#c7a88c;}
html[data-map="chixiu"] .title-kicker{color:#e2c7ae;}
html[data-map="chixiu"] .logo-cn{
  background-image:linear-gradient(180deg,#fff6dc 0%,#ffd58a 24%,#ff9a3c 52%,#ff5a2a 76%,#8f2a1a 100%);
  -webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;
  filter:drop-shadow(0 5px 0 rgba(24,8,5,.88)) drop-shadow(0 0 36px rgba(255,120,40,.36)) drop-shadow(11px 12px 0 rgba(255,60,30,.35));
}
html[data-map="chixiu"] .logo-cn::before{color:#ff9a4a;text-shadow:0 0 22px rgba(255,120,50,.7);}
html[data-map="chixiu"] .logo-cn::after{color:#ff6036;text-shadow:0 0 22px rgba(255,70,40,.65);}
html[data-map="chixiu"] .logo-en{color:transparent;-webkit-text-stroke:1.6px rgba(255,170,90,.86);text-shadow:0 0 18px rgba(255,110,40,.36);}
html[data-map="chixiu"] .title-sub{color:#fff2dc;text-shadow:0 0 18px rgba(255,80,40,.52),2px 3px 0 #3a1009;}
html[data-map="chixiu"] .title-blurb{color:#dcc6b5;}
html[data-map="chixiu"] .title-blurb b{color:var(--cyan);text-shadow:0 0 10px rgba(255,140,60,.5);}
html[data-map="chixiu"] .title-feats div{border-left-color:rgba(255,150,70,.45);}
html[data-map="chixiu"] .title-feats b{text-shadow:0 0 14px rgba(255,130,50,.45);}
html[data-map="chixiu"] .title-feats span{color:#b99d8c;}
html[data-map="chixiu"] .title-side{
  background:linear-gradient(155deg,rgba(30,14,12,.9),rgba(16,8,9,.72) 55%,rgba(30,11,9,.84));
  border-color:rgba(255,140,60,.22);border-top-color:rgba(255,150,70,.45);
  box-shadow:inset 0 0 60px rgba(255,110,40,.05);
}
html[data-map="chixiu"] .title-side::before{background:linear-gradient(90deg,#ff9a3c,transparent 45%,#ff4a2a);}
html[data-map="chixiu"] .side-title small{color:rgba(255,186,140,.62);}
html[data-map="chixiu"] .map-card{background:rgba(20,10,9,.78);}
html[data-map="chixiu"] .map-card.active{
  border-color:#ff9a4a;background:linear-gradient(155deg,rgba(255,140,50,.2),rgba(255,55,30,.12));
  box-shadow:inset 0 0 16px rgba(255,120,40,.14);
}
html[data-map="chixiu"] .map-card.active .mc-en{color:#ffd9b0;}
html[data-map="chixiu"] .bike-card{background:#140b09;}
html[data-map="chixiu"] .bike-desc{color:#d4bcaa;}
html[data-map="chixiu"] .title-marquee{background:rgba(12,6,7,.75);border-top-color:rgba(255,140,60,.2);border-bottom-color:rgba(255,50,30,.16);}
html[data-map="chixiu"] .marquee-track{color:#c9b29f;}
html[data-map="chixiu"] .cta-btn{background:linear-gradient(100deg,#ff6a2a 0%,#ff9a3c 46%,#ffd27a 100%);color:#1b0a05;}
html[data-map="chixiu"] .hud-tl{background:linear-gradient(90deg,rgba(18,9,8,.72),rgba(18,9,8,.18) 75%,transparent);}
html[data-map="chixiu"] #pos-num{background-image:linear-gradient(180deg,#fff6dc 15%,#ffc16a 55%,#ff5a3a 100%);filter:drop-shadow(0 0 16px rgba(255,110,40,.5));}
html[data-map="chixiu"] .tl-time{text-shadow:0 0 12px rgba(255,120,50,.45);}
html[data-map="chixiu"] .dn-name{text-shadow:0 0 15px rgba(255,110,40,.6),0 2px 6px #000;}
html[data-map="chixiu"] .dn-en{color:#e8b58e;}
html[data-map="chixiu"] .progress-track{background:linear-gradient(90deg,#9c3f1c 0%,#ff8a2c 13.33%,#ffb957 13.33%,#ffe0a6 27.5%,#ff8a2f 27.5%,#ffad4a 41.67%,#ffb14f 41.67%,#ff5e4a 55.83%,#ff7a3a 55.83%,#e6a35a 69.17%,#ff8a45 69.17%,#c9443c 81.67%,#ffd17a 81.67%,#ff5a4a 100%);border-color:rgba(255,150,70,.2);}
html[data-map="chixiu"] .progress-seg{background:transparent !important;border-right-color:transparent;}
html[data-map="chixiu"] .progress-player i{background:linear-gradient(180deg,#fff8e0 0%,#ffb347 58%,rgba(255,140,50,0) 100%);box-shadow:0 0 14px #ff9a3c;}
html[data-map="chixiu"] .progress-player::after{background:#fff4dc;box-shadow:0 0 12px #ff9a3c;}
html[data-map="chixiu"] .pf-arrow{font-size:0;letter-spacing:0;}
html[data-map="chixiu"] .pf-arrow::after{content:"残阳尽头 // 12000 m";font-size:9.5px;letter-spacing:.14em;}
html[data-map="chixiu"] .hud-bl{background:linear-gradient(135deg,rgba(18,9,8,.8),rgba(18,9,8,.32));border-left-color:#ff9a45 !important;}
html[data-map="chixiu"] .bl-bike-emblem{background:linear-gradient(135deg,#ffb347,#c03a1c) !important;color:#180806 !important;}
html[data-map="chixiu"] #hp-fill{background:linear-gradient(90deg,#ff3b23 0%,#ff7a2a 26%,#ffc23d 58%,#9bd66b 100%);background-size:334px 100%;}
html[data-map="chixiu"] .guard-bar i{background:linear-gradient(90deg,#ffb347,#ff5a36);box-shadow:0 0 8px rgba(255,120,40,.5);}
html[data-map="chixiu"] .guard-val{color:#ffc48a;}
html[data-map="chixiu"] .speed-num{text-shadow:0 0 18px rgba(255,120,40,.55),3px 4px 0 rgba(255,70,40,.36);}
html[data-map="chixiu"] .speed-unit{color:#e0b694;}
html[data-map="chixiu"] .speed-gear{background:rgba(255,140,60,.14);border-color:rgba(255,150,70,.52);color:#ffe0b8;}
html[data-map="chixiu"] .speedo.boosting{filter:drop-shadow(0 0 24px rgba(255,110,40,.5));}
html[data-map="chixiu"] .speedo.boosting .speed-boost-tag{color:#ffe3ba;text-shadow:0 0 12px #ff9a3c;}
html[data-map="chixiu"] .sp-fg{filter:drop-shadow(0 0 6px rgba(255,120,40,.7));}
html[data-map="chixiu"] .nitro-wrap{background:linear-gradient(135deg,rgba(18,9,8,.8),rgba(18,9,8,.34));border-color:rgba(255,140,60,.22);}
html[data-map="chixiu"] .nitro-label .nk{border-color:rgba(255,140,60,.45);color:#ffd9a8;}
html[data-map="chixiu"] .nitro-cells i.on{background:linear-gradient(180deg,#ffe7b8,#ffb347 48%,#ff5a36);box-shadow:0 0 8px rgba(255,120,40,.65);}
html[data-map="chixiu"] .nitro-wrap.boosting{border-color:rgba(255,150,70,.7);box-shadow:0 0 18px rgba(255,110,40,.2);}
html[data-map="chixiu"] .chip-btn:hover{border-color:#ff9a45;color:#ffe3ba;background:rgba(255,120,50,.1);}
html[data-map="chixiu"] .ghost-btn:hover{border-color:#ff9a45;color:#ffe3ba;background:rgba(255,120,50,.09);}
html[data-map="chixiu"] #speedGrad stop:nth-child(1){stop-color:#ffd27a !important;}
html[data-map="chixiu"] #speedGrad stop:nth-child(2){stop-color:#ff9a3c !important;}
html[data-map="chixiu"] #speedGrad stop:nth-child(3){stop-color:#ff3b23 !important;}
html[data-map="chixiu"] #cd-ring{border-color:rgba(255,150,70,.32);box-shadow:0 0 80px rgba(255,110,40,.18),inset 0 0 70px rgba(255,40,20,.14);}
html[data-map="chixiu"] #cd-ring::before{border-color:rgba(255,150,70,.45);}
html[data-map="chixiu"] #cd-ring::after{border-color:rgba(255,70,40,.35);}
html[data-map="chixiu"] .cd-label{text-shadow:0 0 18px rgba(255,120,40,.6),0 2px 8px #000;}
html[data-map="chixiu"] .banner-title{background-image:linear-gradient(180deg,#fff5dc 5%,#ffc36a 40%,#ff5a2a 96%);filter:drop-shadow(0 5px 0 rgba(18,6,5,.65)) drop-shadow(0 0 34px rgba(255,110,40,.42));}
html[data-map="chixiu"] .banner-sub{color:#ffe3c2;text-shadow:0 2px 12px rgba(0,0,0,.95),0 0 14px rgba(255,110,40,.3);}
html[data-map="chixiu"] #banner.sector .banner-idx{text-shadow:0 0 12px rgba(255,90,40,.5);}
html[data-map="chixiu"] .res-backdrop{background:linear-gradient(180deg,rgba(10,4,5,.68) 0%,rgba(10,4,5,0) 20%,rgba(10,4,5,0) 74%,rgba(10,4,5,.9) 100%);}
html[data-map="chixiu"] .res-grid{background-image:linear-gradient(rgba(255,150,70,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(255,70,40,.05) 1px,transparent 1px);}
html[data-map="chixiu"] .res-meta-top{color:#b9a696;}
html[data-map="chixiu"] .res-eyebrow{color:#e7d3c0;}
html[data-map="chixiu"] .pause-card{background:linear-gradient(155deg,rgba(28,13,11,.95),rgba(14,7,8,.92));border-color:rgba(255,140,60,.3);}
html[data-map="chixiu"] .pause-card h2{background-image:linear-gradient(180deg,#fff4dc,#ffb757 55%,#ff4a2a);filter:drop-shadow(0 0 20px rgba(255,110,40,.35));}
html[data-map="chixiu"] .pause-stats div{border-left-color:rgba(255,140,60,.45);color:#c4ac99;}
html[data-map="chixiu"] .pause-tip{color:#bfa794;}
html[data-map="chixiu"] .boss-name{font-size:0;}
html[data-map="chixiu"] .boss-name::after{content:"赤锈王";font-size:15px;}
html[data-map="chixiu"] .boss-title{font-size:0;}
html[data-map="chixiu"] .boss-title::after{content:"落日暴君";font-size:10px;}
html[data-map="chixiu"] .combo-box{background:linear-gradient(135deg,rgba(26,9,8,.82),rgba(10,4,5,.4));border-bottom-color:rgba(255,90,54,.5);}
html[data-map="chixiu"] .combo-label i{color:#ff7a3a;}
html[data-map="chixiu"] .combo-num{background-image:linear-gradient(180deg,#fff 8%,#ffd07a 45%,#ff6a3a 100%);}
html[data-map="chixiu"] .combo-time i{background:linear-gradient(90deg,#ffb347,#ff5a36);}
html[data-map="chixiu"] .overdrive-box{background:linear-gradient(135deg,rgba(24,10,8,.76),rgba(24,10,8,.3));}
html[data-map="chixiu"] .od-bar i{background:linear-gradient(90deg,#ff7a2a 0%,#ffb347 55%,#ffe4a8 100%);box-shadow:0 0 10px rgba(255,120,40,.55);}
`;

const CHIXIU_COPY = {
  pageTitle: '赤锈 RUSTLAND // 暴力摩托',
  eyebrowMain: 'RUSTLAND <i>//</i> ROAD RASH <i>//</i> 落日荒原',
  eyebrowTag: '废土黄昏公路',
  recordLabel: '赤锈公路最佳纪录',
  kickerMain: '旧世界烧成灰，公路还活着',
  kickerEm: '油门到底，别回头',
  subHtml: '<span>赤锈</span><i>◆</i><span>落日荒原</span>',
  blurbHtml: '<b>12.0 公里</b>七段荒原公路，十二名亡命车手。<b>别让落日等你。</b>',
  feats: [{ b: '12.0', s: '公里长直道' }, { b: '7', s: '荒原赛段' }, { b: '6', s: '检查点' }, { b: '12', s: '亡命对手' }],
  marquee: [
    '锈门岭的闸门只开一次',
    '盐滩上的风比排气管还烫',
    '油田的火炬给落日续命',
    '客机残骸躺在跑道旁',
    '铁骸峡谷之后就是焚城',
    '油门到底，别回头',
  ],
  startLabel: '点火出发',
  countdownTopHtml: '<span>RUSTLAND HIGHWAY SERIES</span><i>//</i><span>荒原公路联赛</span><i>//</i><span>ROUND 01 · 赤锈狂飙</span>',
  finishTopHtml: 'FINISH LINE <i>//</i> 落日终点',
  resTitleHtml: 'RUSTLAND HIGHWAY SERIES <i>//</i> 落日裁定',
  resTag: 'FINAL VERDICT',
  resMetaHtml: '<span>赤锈狂飙</span><i>·</i><span>锈门岭 → 落日尽头</span><i>·</i><span>12.0 KM</span>',
  ringText: 'RUSTLAND ROAD RASH ✦ 暴走评级 ✦ OFFICIAL VERDICT ✦ 荒原认证 ✦',
};

const CHIXIU_FX_PROFILE = {
  shape: 'sharp',
  phases: { a: 0.09, i: 0.26, overshoot: 1.10 },
  pulseHz: 0.28,
  sky: { doublePulseMs: 60, afterglow: 0.32, flashGain: 0.70, starGain: 0.45, cloudGain: 0.95, moonGain: 1.15 },
  weather: { rainGain: 0.1, streakGain: 0.08, fogGain: 1.2 },
  road: { wetGain: 0.06, reflectGain: 0.08, ringGain: 0.04, fastRing: 0 },
  signs: { flickerDepth: 0.18, glitchRate: 0.018 },
  boards: { glitchGain: 0.9, holoGain: 0.85, warningGain: 1.1, ringGain: 0.9 },
  holo: { fresnelGain: 0.5, scanGain: 0.35, glitchRate: 0.02, pulseGain: 0.9 },
  city: { windowGain: 0.7, shopGain: 0.38, neonGain: 0.6, fastScale: 0.5 },
  landmarks: { glowBudget: 1.08, pulseHz: 0.34, fastLod: 0.52 },
  tierBudget: { ultra: 1.0, high: 0.86, fast: 0.54 },
};

const CHIXIU_SKY = {
  zen: [0.035, 0.020, 0.070],
  horA: [0.740, 0.320, 0.120],
  horB: [0.370, 0.120, 0.200],
  glowA: [0.950, 0.420, 0.120],
  glowB: [0.900, 0.220, 0.140],
  cloudDark: [0.075, 0.034, 0.045],
  cloudLitA: [0.720, 0.280, 0.110],
  cloudLitB: [0.450, 0.150, 0.190],
  moon: [1.000, 0.750, 0.400],
  moonHalo: [1.000, 0.420, 0.140],
};

const CHIXIU_MUSIC = {
  bpm: { title: 104, race: 136, finish: 88, results: 116 },
  chords: [
    { root: 45, notes: [57, 60, 64] },
    { root: 41, notes: [53, 57, 60] },
    { root: 36, notes: [48, 52, 55] },
    { root: 43, notes: [55, 59, 62] },
  ],
  bass: [0, 0, 0, 7, 0, 0, 7, 0, 0, 0, 0, 12, 7, 0, 10, 0],
  arp: [24, 31, 36, 31, 24, 31, 36, 43, 24, 31, 36, 31, 29, 31, 36, 31],
  lead: [76, 81, 84, 88],
};

const CHIXIU_GEOMETRY = {
  centerX(z) {
    return 40 * Math.sin(0.0020 * z + 0.25) + 16 * Math.sin(0.0048 * z + 1.9) + 8.5 * Math.sin(0.0089 * z + 4.2);
  },
  elev(z) {
    return 2.6 * Math.sin(0.0019 * z + 0.4) + 1.1 * Math.sin(0.0047 * z + 2.0);
  },
  tunnel: 0,
};

// ---------------------------------------------------------------------------
// gear palette
const CX_GROUND = {
  rustgate: [0.24, 0.13, 0.07],
  boneflat: [0.43, 0.36, 0.27],
  tarwells: [0.13, 0.10, 0.085],
  runway: [0.27, 0.22, 0.155],
  canyon: [0.31, 0.15, 0.08],
  cinder: [0.15, 0.13, 0.13],
  sunfall: [0.25, 0.11, 0.075],
};
const CX_DARK = [0.06, 0.045, 0.035];
const CX_BONE = [0.60, 0.55, 0.42];
const CX_STEEL = [0.08, 0.07, 0.06];

// The road edge banks with the road; flatten the shoulder into a plain after ~18m.
function cxGroundY(z, lat) {
  const a = Math.abs(lat);
  // Runway apron is a dead-flat pan so the strip does not clip through the dirt.
  if (z > 5240 && z < 6430 && a >= 20) return baseElev(z) - 0.40;
  const flat = baseElev(z) - 0.20 - Math.max(0, a - 8.4) * 0.016;
  const edge = roadY(z, lat) - 0.12;
  const t = clamp((a - 8.4) / 10, 0, 1);
  return edge + (flat - edge) * t;
}
function cxAt(z, lat) {
  return [centerX(z) - lat, cxGroundY(z, lat), z];
}
function cxSideLat(side, latAbs) { return side * latAbs; }

function cxTerrain(ctx) {
  const { z0, z1, dc, sideB, rng } = ctx;
  const base = CX_GROUND[dc.key] || [0.22, 0.12, 0.07];
  const bands = [8.4, 12.5, 20, 32, 52, 92, 150, 230];
  for (const side of [-1, 1]) {
    const lats = side > 0 ? bands : bands.map(v => -v).reverse();
    const shades = side > 0 ? [1.06, 1.0, 0.93, 0.86, 0.78, 0.68, 0.56] : [0.56, 0.68, 0.78, 0.86, 0.93, 1.0, 1.06];
    for (let z = z0; z < z1; z += 8) {
      const zb = Math.min(z + 8, z1);
      for (let i = 0; i < lats.length - 1; i++) {
        const k = shades[i] * (0.88 + rng() * 0.22);
        const col = [base[0] * k, base[1] * k, base[2] * k];
        sideB.quad(cxAt(z, lats[i]), cxAt(z, lats[i + 1]), cxAt(zb, lats[i + 1]), cxAt(zb, lats[i]), col, 0, 0);
      }
    }
  }
}

function cxBarriers(ctx) {
  const body = [0.058, 0.045, 0.036];
  ctx.addBarrier(1, 8.75, 0.78, body, ctx.accA, 1.35, 0.32);
  ctx.addBarrier(-1, 8.75, 0.78, body, ctx.accB, 1.35, 0.32);
}

function cxLamp(ctx, z, side, latAbs = 11.4, h = 5.2) {
  const { propsB, accA, accB } = ctx;
  const lat = side * latAbs;
  const y = cxGroundY(z, lat);
  const x = centerX(z) - lat;
  const dark = [0.065, 0.05, 0.04];
  propsB.cylinder([x, y - 0.2, z], [x, y + h, z], 0.12, 0.075, dark, 0, 0.25, 5, false);
  const px = x + side * 1.9;
  propsB.cylinder([x, y + h, z], [px, y + h + 0.35, z], 0.06, 0.06, dark, 0, 0.2, 5, false);
  propsB.sphere(px, y + h + 0.28, z, 0.28, 0.24, 0.28, side > 0 ? accA : accB, 2.6, 0, 8, 5);
  propsB.box(px, y + h + 0.58, z, 0.72, 0.1, 0.5, dark, 0, 0.2);
}

function cxPole(ctx, z, side, latAbs = 15, h = 7.5) {
  const { propsB } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat);
  const wood = [0.11, 0.07, 0.045];
  propsB.box(x, y + h / 2, z, 0.22, h, 0.22, wood, 0, 0.1);
  propsB.box(x, y + h - 1.0, z, 2.0, 0.16, 0.16, wood, 0, 0.1);
  propsB.box(x, y + h - 1.8, z, 1.4, 0.14, 0.14, wood, 0, 0.1);
  for (const ox of [-0.8, 0, 0.8]) propsB.box(x + ox, y + h - 0.86, z, 0.12, 0.2, 0.12, [0.2, 0.22, 0.2], 0, 0.3);
  propsB.box(x, y + h - 2.4, z - 0.12, 0.34, 0.3, 0.26, [0.85, 0.45, 0.16], 1.6, 0);
}

function cxFlag(ctx, z, side, latAbs = 11.2) {
  const { propsB, accA, accB } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat) - 0.1;
  propsB.cylinder([x, y, z], [x, y + 3.6, z], 0.07, 0.045, [0.09, 0.07, 0.05], 0, 0.2, 4, false);
  propsB.box(x + side * 0.72, y + 2.9, z, 1.4, 0.55, 0.06, side > 0 ? accA : accB, 1.5, 0, 0, 0, 0.12);
  propsB.box(x + side * 0.75, y + 2.25, z, 1.1, 0.35, 0.06, [0.8, 0.55, 0.3], 0.8, 0, 0, 0, -0.1);
  propsB.sphere(x, y + 3.7, z, 0.11, 0.11, 0.11, [1, 0.65, 0.3], 2.4, 0, 5, 3);
}

function cxDeadTree(ctx, z, side, latAbs, s = 1) {
  const { propsB, rng } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat) - 0.2;
  const bark = [0.12, 0.08, 0.055];
  const tx = x + 0.25 * s;
  const ty = y + 3.4 * s;
  propsB.cylinder([x, y, z], [tx, ty, z], 0.18 * s, 0.09 * s, bark, 0, 0, 5, false);
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + rng() * 0.8;
    const ex = tx + Math.cos(a) * (1.2 + rng()) * s;
    const ey = ty + (0.8 + rng() * 1.0) * s;
    const ez = z + Math.sin(a) * (1.0 + rng()) * s;
    propsB.cylinder([tx, ty - rng() * 0.7 * s, z], [ex, ey, ez], 0.07 * s, 0.02 * s, bark, 0, 0, 4, false);
  }
}

function cxTurbine(ctx, z, side, latAbs, h = 34) {
  const { propsB, accA } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat);
  const white = [0.36, 0.33, 0.30];
  const steel = [0.16, 0.15, 0.14];
  propsB.cylinder([x, y - 0.5, z], [x, y + h, z], 1.5, 0.55, white, 0, 0.15, 8, true);
  propsB.box(x, y + h + 0.5, z + 0.4, 1.6, 1.6, 3.4, steel, 0, 0.35);
  const hub = [x, y + h + 0.7, z - 1.4];
  propsB.sphere(hub[0], hub[1], hub[2], 0.7, 0.7, 0.7, accA, 1.5, 0, 8, 6);
  const ang0 = (z * 0.37) % 1.57 + 0.4;
  for (let k = 0; k < 3; k++) {
    const a = ang0 + k * Math.PI * 2 / 3;
    const L = h * 0.42;
    propsB.box(hub[0] - Math.sin(a) * L * 0.5, hub[1] + Math.cos(a) * L * 0.5, hub[2], 0.9, L, 0.22, [0.42, 0.39, 0.33], 0, 0.15, 0, 0, a);
  }
}

function cxPumpjack(ctx, z, side, latAbs, s = 1.4) {
  const { propsB, accA } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat);
  const steel = [0.14, 0.10, 0.07];
  const rust = [0.25, 0.11, 0.055];
  const dark = [0.06, 0.045, 0.035];
  propsB.box(x, y + 0.35 * s, z, 5.6 * s, 0.7 * s, 2.4 * s, dark, 0, 0.2);
  const topY = y + 4.6 * s;
  for (const sg of [-1, 1]) {
    propsB.cylinder([x - 1.3 * s, y + 0.6 * s, z + sg * 0.5 * s], [x, topY, z + sg * 0.5 * s], 0.22 * s, 0.16 * s, steel, 0, 0.25, 5, false);
    propsB.cylinder([x + 1.3 * s, y + 0.6 * s, z + sg * 0.5 * s], [x, topY, z + sg * 0.5 * s], 0.22 * s, 0.16 * s, steel, 0, 0.25, 5, false);
  }
  const tilt = 0.22 * (((z | 0) % 3) > 1 ? 1 : -1);
  propsB.box(x, topY + 0.85 * s, z, 6.4 * s, 0.34 * s, 0.5 * s, rust, 0, 0.3, 0, 0, tilt);
  const hx = x + Math.cos(tilt) * 3.0 * s;
  const hy = topY + 0.85 * s + Math.sin(tilt) * 3.0 * s;
  propsB.box(hx, hy - 0.5 * s, z, 0.7 * s, 1.3 * s, 0.55 * s, rust, 0, 0.3);
  propsB.box(x - Math.cos(tilt) * 2.8 * s, topY + 0.85 * s - Math.sin(tilt) * 2.8 * s, z, 1.4 * s, 1.2 * s, 0.7 * s, dark, 0, 0.35);
  propsB.box(x - 2.0 * s, y + 1.2 * s, z + 0.6 * s, 1.2 * s, 1.0 * s, 0.9 * s, steel, 0, 0.3);
  propsB.box(x, topY - 0.9 * s, z, 0.5 * s, 1.8 * s, 0.6 * s, steel, 0, 0.25);
  propsB.sphere(x + 2.7 * s, y + 1.3 * s, z - 0.4 * s, 0.16 * s, 0.16 * s, 0.16 * s, accA, 2.8, 0, 6, 4);
}

function cxTank(ctx, z, side, latAbs, r = 5, h = 7) {
  const { propsB, accA } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat);
  const steel = [0.18, 0.14, 0.10];
  const stripe = [0.30, 0.13, 0.07];
  propsB.cylinder([x, y - 0.5, z], [x, y + h, z], r, r, steel, 0, 0.45, 14, true);
  propsB.cylinder([x, y + h, z], [x, y + h + 0.5, z], r * 1.03, r * 0.6, stripe, 0, 0.3, 14, true);
  propsB.cylinder([x, y + 0.5, z], [x, y + 0.9, z], r * 1.02, r * 1.02, stripe, 0, 0.3, 14, false);
  propsB.cylinder([x, y + h * 0.6, z], [x, y + h * 0.66, z], r * 1.02, r * 1.02, [0.40, 0.28, 0.12], 0.2, 0.2, 14, false);
  propsB.box(x + r * 0.7, y + h * 0.5, z - r * 0.95, 0.14, h, 0.14, [0.08, 0.07, 0.06], 0, 0.3);
  propsB.box(x, y + h + 0.9, z, r * 1.5, 0.1, 0.1, [0.07, 0.06, 0.05], 0, 0.3);
  propsB.sphere(x - r * 0.5, y + h + 1.2, z, 0.25, 0.25, 0.25, accA, 2.6, 0, 6, 4);
}

function cxFlare(ctx, z, side, latAbs, h = 38) {
  const { propsB } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat);
  const dark = [0.06, 0.045, 0.035];
  propsB.cylinder([x, y - 1, z], [x, y + h * 0.6, z], 1.1, 0.5, dark, 0, 0.3, 6, false);
  propsB.cylinder([x, y + h * 0.6, z], [x, y + h, z], 0.35, 0.2, dark, 0, 0.3, 5, false);
  propsB.box(x, y + h + 0.2, z, 2.0, 0.3, 2.0, dark, 0, 0.2);
  propsB.sphere(x, y + h + 1.4, z, 1.3, 2.2, 1.3, [1.0, 0.42, 0.12], 3.2, 0, 8, 6);
  propsB.sphere(x, y + h + 3.4, z, 0.8, 1.6, 0.8, [1.0, 0.64, 0.22], 3.6, 0, 7, 5);
  propsB.sphere(x, y + h + 5.0, z, 0.4, 1.0, 0.4, [1.0, 0.82, 0.4], 4.0, 0, 6, 4);
}

function cxDerrick(ctx, z, side, latAbs, h = 32) {
  const { propsB, accA } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const gy = cxGroundY(z, lat) - 0.4;
  const steel = [0.09, 0.075, 0.06];
  const rust = [0.20, 0.11, 0.06];
  const rr = 6.5, topR = 1.6;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    propsB.cylinder([x + sx * rr, gy, z + sz * rr], [x + sx * topR, gy + h, z + sz * topR], 0.28, 0.16, steel, 0, 0.3, 6, false);
  }
  for (let i = 1; i <= 4; i++) {
    const t = i / 5;
    const y = gy + h * t;
    const rr2 = rr + (topR - rr) * t;
    for (const sg of [-1, 1]) {
      propsB.box(x, y, z + sg * rr2, rr2 * 2.2, 0.16, 0.16, rust, 0, 0.2);
      propsB.box(x + sg * rr2, y, z, 0.16, 0.16, rr2 * 2.2, rust, 0, 0.2);
    }
  }
  for (let i = 0; i < 4; i++) {
    const y0 = gy + h * i / 5, y1 = gy + h * (i + 1) / 5;
    const r0 = rr + (topR - rr) * i / 5, r1 = rr + (topR - rr) * (i + 1) / 5;
    propsB.cylinder([x - r0, y0, z - r0], [x + r1, y1, z - r1], 0.07, 0.07, steel, 0, 0.2, 4, false);
    propsB.cylinder([x + r0, y0, z - r0], [x - r1, y1, z - r1], 0.07, 0.07, steel, 0, 0.2, 4, false);
    propsB.cylinder([x - r0, y0, z + r0], [x + r1, y1, z + r1], 0.07, 0.07, steel, 0, 0.2, 4, false);
  }
  propsB.box(x, gy + h + 0.4, z, 4.2, 0.5, 4.2, steel, 0, 0.25);
  propsB.box(x, gy + h + 1.3, z, 2.6, 1.3, 2.6, rust, 0, 0.2);
  propsB.cylinder([x, gy + h + 1.8, z], [x, gy + h + 6.2, z], 0.28, 0.14, steel, 0, 0.25, 5, false);
  propsB.sphere(x, gy + h + 7.3, z, 1.1, 1.9, 1.1, [1, 0.42, 0.12], 3.3, 0, 8, 5);
  propsB.sphere(x, gy + h + 9.1, z, 0.6, 1.2, 0.6, [1, 0.66, 0.25], 3.8, 0, 6, 4);
  for (const sx of [-1, 1]) propsB.sphere(x + sx * 2.0, gy + h + 0.9, z - 2.0, 0.2, 0.2, 0.2, accA, 2.6, 0, 5, 3);
}

function cxMesa(ctx, z, side, latAbs, r = 14, h = 26, tone = 0) {
  const { propsB, rng } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat) - 1.5;
  const c1 = [0.19, 0.085, 0.05];
  const c2 = [0.34, 0.155, 0.075];
  const c3 = [0.42, 0.21, 0.10];
  const s1 = 0.72 + (tone % 3) * 0.06;
  propsB.cylinder([x, y, z], [x + 1.2, y + h * 0.35, z], r, r * s1, [c1[0] * 0.9, c1[1] * 0.9, c1[2] * 0.9], 0, 0.02, 7, false);
  propsB.cylinder([x + 1.2, y + h * 0.35, z], [x - 1.5, y + h * 0.72, z], r * s1 * 0.95, r * s1 * 0.8, c2, 0, 0.02, 7, false);
  propsB.cylinder([x - 1.5, y + h * 0.72, z], [x - 2.0, y + h, z], r * s1 * 0.8 * 0.96, r * s1 * 0.55, c3, 0, 0.02, 7, false);
  propsB.cylinder([x - 2.0, y + h, z], [x - 2.0, y + h + 1.6, z], r * s1 * 0.55 * 0.94, r * s1 * 0.42, [c2[0] * 1.05, c2[1] * 1.05, c2[2] * 1.05], 0, 0.02, 6, false);
  const bx = x + (rng() - 0.5) * r * 1.8;
  propsB.box(bx, y + h * 0.4, z + r * 0.6, r * 0.5, r * 0.35, r * 0.4, [c2[0] * 0.8, c2[1] * 0.8, c2[2] * 0.8], 0, 0.02, rng() * 0.6, rng() * 0.7, rng() * 0.5);
}

function cxScrapPile(ctx, z, side, latAbs) {
  const { propsB, rng, accA } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat);
  const cols = [[0.18, 0.10, 0.06], [0.11, 0.08, 0.06], [0.24, 0.17, 0.09], [0.14, 0.12, 0.11], [0.28, 0.14, 0.07], [0.09, 0.07, 0.06]];
  propsB.sphere(x, y + 0.2, z, 2.4, 0.9, 2.2, cols[0], 0, 0.05, 8, 4);
  const n = 4 + Math.floor(rng() * 4);
  for (let i = 0; i < n; i++) {
    const w = 0.7 + rng() * 1.6, hh = 0.45 + rng() * 1.2, dd = 0.7 + rng() * 1.8;
    propsB.box(x + (rng() - 0.5) * 4.4, y + 0.2 + hh * 0.4 + i * 0.13, z + (rng() - 0.5) * 4, w, hh, dd, cols[Math.floor(rng() * cols.length)], 0, 0.25, rng() * 0.7, rng() * 2, rng() * 0.6);
  }
  const tx = x + (rng() - 0.5) * 3.2, tz = z + (rng() - 0.5) * 2.6;
  for (let i = 0; i < 3; i++) propsB.torus(tx, y + 0.25 + i * 0.34, tz, 0.52, 0.22, 'x', [0.025, 0.02, 0.018], 0, 0.1, 12, 5, Math.PI * 2);
  if (rng() < 0.5) propsB.sphere(x + (rng() - 0.5) * 3, y + 1.8, z, 0.16, 0.3, 0.16, accA, 2.4, 0, 5, 4);
}

function cxCarWreck(ctx, z, side, latAbs, tilt = 0) {
  const { propsB, rng } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat);
  const body = rng() < 0.5 ? [0.20, 0.11, 0.06] : [0.13, 0.09, 0.07];
  const dark = [0.03, 0.028, 0.025];
  const ry = (rng() - 0.5) * 0.9;
  const rz = tilt || (rng() < 0.35 ? (rng() < 0.5 ? 1 : -1) * 0.35 : 0);
  propsB.box(x, y + 0.75, z, 1.9, 0.7, 4.4, body, 0, 0.35, 0, ry, rz);
  propsB.box(x, y + 1.35, z + 0.1, 1.6, 0.62, 2.2, body, 0, 0.3, 0, ry, rz);
  propsB.box(x, y + 1.36, z + 0.1, 1.64, 0.38, 1.8, [0.05, 0.06, 0.07], 0, 0.6, 0, ry, rz);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) propsB.torus(x + sx * 0.9, y + 0.38, z + sz * 1.4, 0.37, 0.17, 'x', dark, 0, 0.05, 10, 4, Math.PI * 2);
  propsB.box(x, y + 0.8, z + 2.22, 1.5, 0.12, 0.08, [1, 0.35, 0.12], 1.1, 0);
}

function cxWaterTower(ctx, z, side, latAbs) {
  const { propsB, accA, accB } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat);
  const steel = [0.08, 0.065, 0.05];
  const rust = [0.24, 0.11, 0.06];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    propsB.cylinder([x + sx * 4.5, y, z + sz * 4.5], [x + sx * 3.2, y + 15, z + sz * 3.2], 0.32, 0.22, steel, 0, 0.3, 6, false);
  }
  for (let yy = 4; yy < 15; yy += 4.5) {
    for (const sg of [-1, 1]) propsB.cylinder([x - 3.8, y + yy, z + sg * 3.9], [x + 3.8, y + yy + 1.5, z + sg * 3.9], 0.09, 0.09, steel, 0, 0.2, 4, false);
  }
  propsB.cylinder([x, y + 15, z], [x, y + 23, z], 5.2, 5.2, rust, 0, 0.25, 16, true);
  propsB.cylinder([x, y + 23, z], [x, y + 25.5, z], 5.5, 0.6, steel, 0, 0.3, 16, true);
  propsB.cylinder([x, y + 17, z], [x, y + 17.6, z], 5.25, 5.25, accA, 1.3, 0, 16, false);
  propsB.cylinder([x, y + 19.5, z], [x, y + 20.1, z], 5.25, 5.25, accB, 1.1, 0, 16, false);
  propsB.box(x + 5.0, y + 19, z, 0.18, 8, 0.18, steel, 0, 0.25);
  propsB.sphere(x, y + 26.4, z, 0.4, 0.4, 0.4, accA, 2.5, 0, 6, 4);
}

function cxBillboard(ctx, z, side, latAbs, w = 11, h = 4.4, mode = 0, tile = 4, lift = 6.5) {
  const { propsB, boardsB, accA, rng } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const cy = cxGroundY(z, lat) + lift;
  for (const sx of [-0.33, 0.33]) {
    propsB.box(x + sx * w, cy - h * 0.5 - lift * 0.5 - 0.5, z + 0.15, 0.3, lift + 1.2, 0.3, [0.06, 0.05, 0.04], 0, 0.3, 0, 0, sx * 0.08);
  }
  boardsB.facing(x, cy, z - 0.3, w, h, signRectUV(mode === 0 ? tile : 0, false), mode === 0 ? [1, 0.82, 0.6] : [1, 0.9, 0.7], mode, rng() * 10, 1.9);
  ctx.addBoardFrame(x, cy, z - 0.3, w, h, accA);
}

function cxStartGate(ctx, z) {
  const { propsB, boardsB, accA, accB } = ctx;
  const cx = centerX(z), gy = baseElev(z);
  const steel = [0.06, 0.045, 0.035], rust = [0.22, 0.10, 0.055], gold = accA;
  for (const sx of [-1, 1]) {
    const x = cx + sx * 11.5;
    propsB.box(x, gy + 7.5, z, 1.6, 15, 1.8, rust, 0, 0.2);
    propsB.box(x, gy + 1.5, z, 3.8, 3, 3.4, steel, 0, 0.2);
    propsB.box(x - sx * 1.0, gy + 7.0, z - 1.0, 0.18, 12, 0.12, gold, 2.2, 0);
    propsB.sphere(x, gy + 16.4, z, 0.5, 0.8, 0.5, accA, 2.6, 0, 6, 4);
  }
  propsB.box(cx, gy + 14.3, z, 24, 1.4, 1.5, steel, 0, 0.25);
  propsB.box(cx, gy + 13.2, z - 0.4, 22, 0.22, 0.25, gold, 2.2, 0);
  for (let k = -3; k <= 3; k++) {
    propsB.box(cx + k * 3.1, gy + 11.8, z - 0.6, 1.8, 2.2, 0.1, [0.27, 0.11, 0.06], 0, 0, 0, 0, k * 0.05);
    propsB.box(cx + k * 3.1, gy + 12.9, z - 0.68, 1.8, 0.16, 0.06, gold, 1.5, 0);
  }
  boardsB.facing(cx, gy + 9.0, z - 0.7, 12.5, 4.6, signRectUV(4, false), [1, 0.82, 0.62], 0, 0.77, 2.0);
  ctx.addBoardFrame(cx, gy + 9.0, z - 0.7, 12.5, 4.6, accB);
  propsB.box(cx, gy + 0.08, z - 1, 17.6, 0.06, 0.3, gold, 1.5, 0);
}

function cxFinishGate(ctx, z) {
  const { propsB, boardsB, accA } = ctx;
  const cx = centerX(z), gy = baseElev(z);
  const steel = [0.07, 0.05, 0.04], rust = [0.22, 0.09, 0.05], gold = [1.0, 0.66, 0.22], ember = [1.0, 0.40, 0.14];
  for (const sx of [-1, 1]) {
    const x = cx + sx * 12.2;
    propsB.box(x, gy + 12, z, 2.2, 26, 2.6, rust, 0, 0.2);
    propsB.box(x - sx * 1.2, gy + 11, z + 1, 0.8, 24, 1.2, steel, 0, 0.3, 0, 0, sx * 0.14);
    propsB.box(x, gy + 2, z, 5.5, 2.2, 4.2, steel, 0, 0.2);
    propsB.box(x - sx * 1.25, gy + 13, z - 1.4, 0.22, 18, 0.12, gold, 2.8, 0);
    propsB.sphere(x - sx * 0.2, gy + 26.4, z - 0.2, 0.9, 1.4, 0.9, ember, 3.4, 0, 7, 5);
  }
  propsB.box(cx, gy + 24, z, 28, 2.4, 2.2, steel, 0, 0.25);
  propsB.box(cx, gy + 22.3, z - 0.5, 26, 0.28, 0.3, gold, 2.6, 0);
  propsB.torus(cx, gy + 32.5, z, 6.4, 0.33, 'z', gold, 3.2, 0, 24, 5, Math.PI * 2);
  propsB.torus(cx, gy + 32.5, z + 0.2, 7.6, 0.13, 'z', ember, 2.4, 0, 24, 4, Math.PI * 2);
  for (let k = 0; k < 12; k++) {
    const a = k * Math.PI * 2 / 12 + 0.13;
    propsB.box(cx + Math.sin(a) * 9.3, gy + 32.5 + Math.cos(a) * 9.3, z + 0.1, 0.22, 2.0, 0.16, ember, 2.1, 0, 0, 0, -a);
  }
  boardsB.facing(cx, gy + 27.8, z - 0.6, 13.5, 4.2, signRectUV(4, false), [1, 0.78, 0.55], 0, 0.31, 2.0);
  ctx.addBoardFrame(cx, gy + 27.8, z - 0.6, 13.5, 4.2, ember);
  for (const sx of [-1, 1]) {
    propsB.box(cx + sx * 4.4, gy + 0.1, z - 1.5, 5.6, 0.12, 0.32, gold, 2.6, 0);
    propsB.box(cx + sx * 10.0, gy + 13.0, z - 1.35, 2.4, 9.5, 0.16, [0.34, 0.10, 0.06], 0, 0.1);
    propsB.box(cx + sx * 10.0, gy + 17.9, z - 1.48, 2.1, 0.2, 0.08, gold, 2.2, 0);
    propsB.box(cx + sx * 10.0, gy + 8.4, z - 1.48, 2.4, 0.25, 0.08, gold, 1.8, 0);
  }
  propsB.cylinder([cx, gy + 38.9, z], [cx + 0.3, gy + 46, z], 0.12, 0.04, steel, 0, 0.3, 4, false);
  propsB.sphere(cx + 0.3, gy + 46.3, z, 0.3, 0.3, 0.3, accA, 3.0, 0, 6, 4);
}

function cxControlTower(ctx, z, side, latAbs) {
  const { propsB, accA } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const gy = cxGroundY(z, lat) - 0.4;
  const steel = [0.11, 0.095, 0.08], concrete = [0.17, 0.14, 0.115], glass = [0.03, 0.045, 0.055], gold = accA;
  propsB.box(x, gy + 3.0, z, 9, 6, 10, concrete, 0, 0.1);
  propsB.box(x, gy + 6.3, z, 9.3, 0.3, 10.3, steel, 0, 0.2);
  propsB.cylinder([x, gy + 6, z], [x, gy + 25, z], 2.4, 1.8, concrete, 0, 0.15, 10, true);
  propsB.cylinder([x, gy + 11, z], [x, gy + 11.5, z], 2.42, 2.36, gold, 1.2, 0, 10, false);
  propsB.cylinder([x, gy + 17, z], [x, gy + 17.4, z], 2.1, 2.06, gold, 1.1, 0, 10, false);
  propsB.cylinder([x, gy + 25, z], [x, gy + 28.5, z], 4.2, 4.8, glass, 0, 0.35, 12, true);
  propsB.cylinder([x, gy + 26.2, z], [x, gy + 26.6, z], 4.48, 4.52, [1, 0.62, 0.26], 1.25, 0, 12, false);
  propsB.cylinder([x, gy + 27.6, z], [x, gy + 27.9, z], 4.7, 4.72, [1, 0.5, 0.18], 0.9, 0, 12, false);
  propsB.cylinder([x, gy + 28.6, z], [x, gy + 29.1, z], 5.2, 3.2, steel, 0, 0.25, 12, true);
  propsB.cylinder([x + 1.5, gy + 29.2, z], [x + 4.5, gy + 31.4, z], 1.8, 1.8, [0.14, 0.13, 0.12], 0, 0.35, 10, true);
  propsB.cylinder([x, gy + 29.2, z], [x, gy + 36, z], 0.14, 0.05, steel, 0, 0.3, 4, false);
  propsB.sphere(x, gy + 36.2, z, 0.3, 0.3, 0.3, [1, 0.25, 0.15], 3.0, 0, 6, 4);
}

function cxHangar(ctx, z, side, latAbs) {
  const { propsB, accA } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const gy = cxGroundY(z, lat) - 0.2;
  const shell = [0.16, 0.145, 0.12], dark = [0.035, 0.03, 0.028], gold = accA;
  propsB.cylinder([x, gy + 0.8, z - 22], [x, gy + 0.8, z + 22], 11, 11, shell, 0, 0.22, 14, true);
  propsB.box(x, gy + 3.6, z - 22.4, 8.0, 7.2, 0.3, dark, 0, 0.05);
  propsB.box(x, gy + 7.35, z - 22.5, 8.6, 0.35, 0.2, gold, 2.0, 0);
  for (const sx of [-1, 1]) propsB.box(x + sx * 4.25, gy + 3.6, z - 22.5, 0.35, 7.4, 0.2, gold, 1.8, 0);
  propsB.cylinder([x, gy + 0.8, z - 2], [x, gy + 0.8, z + 2], 11.08, 11.08, [0.23, 0.11, 0.06], 0, 0.2, 14, false);
  propsB.box(x, gy + 11.8, z, 1.2, 0.35, 30, shell, 0, 0.15);
}

function cxWreckPlane(ctx, zTail, zNose, side, latTailAbs, latNoseAbs) {
  const { propsB, rng } = ctx;
  const pA = cxAt(zTail, side * latTailAbs);
  const pB = cxAt(zNose, side * latNoseAbs);
  const a = [pA[0], pA[1] + 4.2, zTail];
  const b = [pB[0], pB[1] + 2.6, zNose];
  const dir = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const body = [0.30, 0.29, 0.27], dark = [0.10, 0.09, 0.085], rust = [0.24, 0.11, 0.06], ember = [1, 0.42, 0.14];
  const R = 3.1;
  const seg = (t0, t1, r0, r1) => {
    const p0 = [a[0] + dir[0] * t0, a[1] + dir[1] * t0, a[2] + dir[2] * t0];
    const p1 = [a[0] + dir[0] * t1, a[1] + dir[1] * t1, a[2] + dir[2] * t1];
    propsB.cylinder(p0, p1, r0, r1, body, 0, 0.4, 14, true);
  };
  seg(0, 0.12, 1.2, 2.4);
  seg(0.12, 0.32, 2.4, R);
  seg(0.38, 0.68, R, R * 0.96);
  seg(0.68, 0.72, R * 0.96, R * 0.88);
  seg(0.76, 0.93, R * 0.85, R * 0.62);
  seg(0.93, 1, R * 0.62, R * 0.3);
  for (const t of [0.42, 0.50, 0.61]) {
    const p0 = [a[0] + dir[0] * t, a[1] + dir[1] * t, a[2] + dir[2] * t];
    const p1 = [a[0] + dir[0] * (t + 0.015), a[1] + dir[1] * (t + 0.015), a[2] + dir[2] * (t + 0.015)];
    propsB.cylinder(p0, p1, R * 1.012, R * 1.012, rust, 0, 0.35, 14, false);
  }
  const ry = Math.atan2(dir[0], dir[2]);
  const cxF = a[0] + dir[0] * 0.06, cyF = a[1] + dir[1] * 0.06, czF = a[2] + dir[2] * 0.06;
  propsB.box(cxF, cyF + 5.0, czF, 0.5, 9.0, 6.0, rust, 0, 0.3, 0, ry, -side * 0.12);
  propsB.box(cxF, cyF + 0.7, czF, 13, 0.32, 3.4, dark, 0, 0.3, 0, ry, 0);
  const t = 0.55;
  const wx = a[0] + dir[0] * t, wy = a[1] + dir[1] * t, wz = a[2] + dir[2] * t;
  const flen = Math.hypot(dir[0], dir[2]);
  const ux = dir[2] / flen, uz = -dir[0] / flen;
  const wry = Math.atan2(-uz, ux);
  for (const sg of [-1, 1]) {
    const span = sg === (side > 0 ? 1 : -1) ? 18 : 9;
    propsB.box(wx + ux * sg * span * 0.5, wy + 0.2, wz + uz * sg * span * 0.5, span, 0.45, 5.6, body, 0, 0.35, 0, wry, sg * 0.06);
    propsB.cylinder([wx + ux * sg * span * 0.55, wy - 1.5, wz + uz * sg * span * 0.55],
      [wx + ux * sg * span * 0.55 + dir[0] / flen * 3.5, wy - 1.5 + dir[1] / flen * 3.5, wz + uz * sg * span * 0.55 + dir[2] / flen * 3.5],
      0.95, 0.8, dark, 0, 0.4, 10, true);
  }
  for (const tt of [0.35, 0.74]) propsB.sphere(a[0] + dir[0] * tt, a[1] + dir[1] * tt - R * 0.5, a[2] + dir[2] * tt, 1.2, 0.8, 1.2, ember, 2.6, 0, 7, 4);
  for (let i = 0; i < 7; i++) {
    const tt = rng();
    propsB.box(a[0] + dir[0] * tt + (rng() - 0.5) * 8, cxGroundY(a[2] + dir[2] * tt, side * latTailAbs) + 0.4, a[2] + dir[2] * tt + (rng() - 0.5) * 10, 1 + rng() * 3, 0.3 + rng() * 0.6, 1 + rng() * 2, rng() < 0.5 ? dark : rust, 0, 0.25, rng() * 0.4, rng() * 3, rng() * 0.4);
  }
}

function cxRuin(ctx, z, side, latAbs, w, h, d, lit = 1) {
  const { propsB, rng, accA } = ctx;
  const lat = side * (latAbs + w / 2);
  const x = centerX(z) - lat;
  const gy = cxGroundY(z, side * (latAbs + w / 2)) - 0.5;
  const concrete = [0.12, 0.115, 0.11], concrete2 = [0.17, 0.14, 0.12], steel = [0.06, 0.055, 0.05];
  const h1 = h * (0.48 + rng() * 0.1), h2 = h * 0.22;
  propsB.box(x, gy + h1 / 2, z, w, h1, d, concrete, 0, 0.05);
  propsB.box(x + (rng() - 0.5) * w * 0.08, gy + h1 + h2 / 2, z, w * 0.92, h2, d * 0.92, concrete2, 0, 0.05);
  const topY = gy + h1 + h2;
  const segs = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < segs; i++) {
    const sw = w * (0.42 - i * 0.09 + rng() * 0.06);
    const sh = h * (0.08 + rng() * 0.13);
    const sx = x + (rng() - 0.5) * w * 0.5;
    const sz = z + (rng() - 0.5) * d * 0.35;
    propsB.box(sx, topY + sh / 2, sz, sw, sh, d * 0.42, concrete, 0, 0.04);
    for (let k = 0; k < 2; k++) {
      propsB.cylinder([sx - sw * 0.3 + k * sw * 0.5, topY + sh - 0.2, sz], [sx - sw * 0.3 + k * sw * 0.5 + (rng() - 0.5) * 1.2, topY + sh + 1.2 + rng() * 0.8, sz], 0.06, 0.03, steel, 0, 0.3, 4, false);
    }
  }
  for (let yv = gy + h * 0.2; yv < gy + h * 0.65; yv += h * 0.22) {
    propsB.box(x, yv, z, w + 0.7, 0.18, d + 0.5, concrete2, 0, 0.05);
  }
  const faceZ = z - d / 2 - 0.08;
  const rows = Math.min(5, Math.max(2, Math.round(h / 9)));
  for (let r = 0; r < rows; r++) {
    const wy = gy + h1 * 0.15 + r * (h1 * 0.66 / Math.max(1, rows - 1));
    for (let c = -1; c <= 1; c++) {
      if (rng() < 0.45) continue;
      propsB.box(x + c * w * 0.28, wy, faceZ, w * 0.15, 1.15, 0.08, rng() < 0.3 ? [0.95, 0.5, 0.2] : [1.0, 0.7, 0.3], lit * (0.35 + rng() * 0.8), 0);
    }
  }
  propsB.box(x + (side > 0 ? 1 : -1) * w * 0.35, gy + h * 0.15, z - d * 0.2, w * 0.35, h * 0.3, 0.55, concrete2, 0, 0.03, 0, 0, (side > 0 ? 1 : -1) * 0.5 + (rng() - 0.5) * 0.2);
  if (rng() < 0.6) {
    const ay = topY + h * 0.16;
    propsB.cylinder([x, ay, z], [x + (rng() - 0.5) * 1.5, ay + 6 + rng() * 4, z], 0.12, 0.04, steel, 0, 0.3, 4, false);
  }
  if (lit > 0) propsB.sphere(x, topY + h * 0.15, z - d * 0.1, 0.22, 0.22, 0.22, accA, 2.6, 0, 6, 4);
}

function cxRubble(ctx, z, side, latAbs) {
  const { propsB, rng } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat) - 0.2;
  const cols = [[0.12, 0.11, 0.105], [0.17, 0.14, 0.12], [0.2, 0.11, 0.07], [0.08, 0.075, 0.07]];
  const n = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < n; i++) {
    const w = 1 + rng() * 2.6, hh = 0.4 + rng() * 1.3, dd = 1 + rng() * 2.4;
    propsB.box(x + (rng() - 0.5) * 4, y + hh * 0.45, z + (rng() - 0.5) * 5, w, hh, dd, cols[Math.floor(rng() * cols.length)], 0, 0.08, rng() * 0.5, rng() * 2, rng() * 0.5);
  }
  for (let i = 0; i < 2; i++) propsB.cylinder([x + (rng() - 0.5) * 3, y + 0.5, z + (rng() - 0.5) * 3], [x + (rng() - 0.5) * 4, y + 1.6 + rng() * 1.2, z + (rng() - 0.5) * 3], 0.06, 0.02, [0.08, 0.075, 0.07], 0, 0.3, 4, false);
  if (rng() < 0.35) propsB.sphere(x + (rng() - 0.5) * 2, y + 0.3, z + (rng() - 0.5) * 3, 0.5, 0.35, 0.5, [1, 0.38, 0.12], 2.4, 0, 6, 4);
}

function cxLeaningTower(ctx, z, side, latAbs, h = 70) {
  const { propsB, accA, rng } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const gy = cxGroundY(z, lat) - 0.6;
  const layers = [[16, 16, 15], [14, 13, 14], [12, 13, 12], [10, 11, 11], [8, 10, 9], [5, 11, 7]];
  let px = x, y = gy;
  const sum = layers.reduce((a, l) => a + l[1], 0);
  for (let i = 0; i < layers.length; i++) {
    const L = layers[i];
    const hh = h * L[1] / sum;
    propsB.box(px, y + hh / 2, z, L[0], hh, L[2], i % 2 ? [0.13, 0.12, 0.11] : [0.16, 0.145, 0.13], 0, 0.05);
    propsB.box(px, y + hh, z, L[0] + 0.6, 0.22, L[2] + 0.5, [0.1, 0.09, 0.085], 0, 0.1);
    for (let r = 0; r < Math.max(1, Math.floor(hh / 8)); r++) {
      if (rng() < 0.35) continue;
      const wy = y + 3 + r * 8;
      if (wy > y + hh - 1.5) break;
      propsB.box(px + (rng() - 0.5) * L[0] * 0.4, wy, z - L[2] / 2 - 0.06, L[0] * 0.3, 1.4, 0.08, rng() < 0.5 ? [1, 0.66, 0.3] : [1, 0.45, 0.16], 0.8 + rng() * 0.6, 0);
    }
    px += side * 0.9;
    y += hh;
  }
  propsB.cylinder([px, y, z], [px + side * 1.6, y + 9, z], 0.18, 0.06, [0.08, 0.075, 0.07], 0, 0.3, 4, false);
  propsB.sphere(px + side * 1.6, y + 9.4, z, 0.42, 0.42, 0.42, [1, 0.22, 0.12], 3.2, 0, 6, 4);
  propsB.sphere(x, y + 2.0, z - 1, 0.2, 0.2, 0.2, accA, 2.4, 0, 5, 3);
}

function cxObelisk(ctx, z, side, latAbs, h = 12) {
  const { propsB, accA, accB } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const y = cxGroundY(z, lat) - 0.3;
  const stone = [0.16, 0.11, 0.085];
  const gold = side > 0 ? accA : accB;
  propsB.cylinder([x, y, z], [x, y + h * 0.12, z], 1.9, 1.6, stone, 0, 0.15, 4, true);
  propsB.box(x, y + h * 0.14, z, 3.0, 0.5, 3.0, stone, 0, 0.2);
  propsB.cylinder([x, y + h * 0.16, z], [x, y + h * 0.9, z], 0.9, 0.35, stone, 0, 0.1, 4, false);
  propsB.cylinder([x, y + h * 0.32, z], [x, y + h * 0.34, z], 0.92, 0.92, gold, 2.0, 0, 4, false);
  propsB.cylinder([x, y + h * 0.62, z], [x, y + h * 0.64, z], 0.62, 0.62, gold, 1.6, 0, 4, false);
  propsB.sphere(x, y + h * 0.95, z, 0.42, 0.42, 0.42, [1, 0.62, 0.25], 3.0, 0, 6, 4);
}

function cxBrazier(ctx, z, side, latAbs) {
  const { propsB } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const gy = cxGroundY(z, lat) - 0.2;
  propsB.box(x, gy + 1.1, z, 1.4, 2.2, 1.4, [0.15, 0.1, 0.075], 0, 0.15);
  propsB.box(x, gy + 2.35, z, 1.8, 0.3, 1.8, [0.08, 0.06, 0.05], 0, 0.2);
  propsB.sphere(x, gy + 3.3, z, 0.7, 1.1, 0.7, [1, 0.42, 0.12], 3.0, 0, 7, 5);
  propsB.sphere(x, gy + 4.4, z, 0.38, 0.8, 0.38, [1, 0.7, 0.3], 3.6, 0, 6, 4);
}

function cxSunRing(ctx, z, side, latAbs, R = 7, pedH = 10) {
  const { propsB, accA, accB } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const gy = cxGroundY(z, lat) - 0.3;
  const stone = [0.17, 0.12, 0.09];
  const gold = side > 0 ? accA : accB;
  propsB.box(x, gy + 1.2, z, R * 1.5, 2.4, R * 1.1, stone, 0, 0.12);
  propsB.box(x, gy + 2.6, z, R * 1.15, 0.5, R * 0.8, [0.2, 0.13, 0.09], 0, 0.18);
  const cy = gy + 2.8 + R * 1.15;
  propsB.torus(x, cy, z, R, 0.22, 'z', gold, 2.8, 0, 26, 5, Math.PI * 2);
  propsB.torus(x, cy, z + 0.4, R * 0.78, 0.1, 'z', [1, 0.8, 0.45], 1.8, 0, 24, 4, Math.PI * 2);
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4 + 0.2;
    propsB.box(x + Math.sin(a) * R * 0.55, cy + Math.cos(a) * R * 0.55, z + 0.1, 0.16, R * 0.55, 0.14, [1, 0.65, 0.3], 1.5, 0, 0, 0, -a);
  }
  propsB.sphere(x, cy, z, R * 0.32, R * 0.32, R * 0.2, [1, 0.55, 0.2], 2.6, 0, 10, 6);
  for (const sx of [-1, 1]) propsB.cylinder([x + sx * R * 0.42, gy + 2.8, z + 0.3], [x + sx * R * 0.32, cy - R * 0.55, z + 0.3], 0.1, 0.08, stone, 0, 0.2, 4, false);
}

function cxRib(ctx, z, side, latAbs, R, i) {
  const { propsB } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const gy = cxGroundY(z, lat);
  const shades = [0.95, 1.0, 1.04, 0.98, 1.02][i % 5];
  const col = [CX_BONE[0] * shades, CX_BONE[1] * shades, CX_BONE[2] * shades];
  propsB.torus(x, gy - 0.3, z, R, 0.42, 'z', col, 0.12, 0, 18, 6, Math.PI);
}

function cxSkull(ctx, z, side, latAbs) {
  const { propsB } = ctx;
  const lat = side * latAbs;
  const x = centerX(z) - lat;
  const gy = cxGroundY(z, lat);
  propsB.sphere(x, gy + 4.2, z, 4.6, 3.8, 5.2, CX_BONE, 0.12, 0, 12, 7);
  propsB.box(x, gy + 2.0, z - 5.5, 3.6, 2.2, 4.0, CX_BONE, 0.12, 0, 0, 0, 0.05);
  propsB.sphere(x - 1.6, gy + 5.2, z - 4.6, 1.0, 1.1, 0.6, [0.05, 0.04, 0.035], 0, 0, 8, 5);
  propsB.sphere(x + 1.6, gy + 5.2, z - 4.6, 1.0, 1.1, 0.6, [0.05, 0.04, 0.035], 0, 0, 8, 5);
  for (const sg of [-1, 1]) propsB.cylinder([x + sg * 3.0, gy + 7.0, z + 1.0], [x + sg * 6.6, gy + 11.5, z + 3.2], 0.7, 0.12, CX_BONE, 0.1, 0, 7, true);
  for (let k = -2; k <= 2; k++) propsB.box(x + k * 0.9, gy + 1.0, z - 7.6, 0.35, 1.0, 0.2, [0.72, 0.66, 0.5], 0.15, 0);
}

// ---------------------------------------------------------------------------
const CHIXIU_BOARDS = [
  { z: 600, side: 1, lat: 16, mode: 0, tile: 4, w: 12, h: 4.8, lift: 6.5 },
  { z: 1150, side: -1, lat: 16, mode: 2, w: 11, h: 4.4, lift: 6.5 },
  { z: 1760, side: 1, lat: 16, mode: 2, w: 11, h: 4.4, lift: 6.5 },
  { z: 2080, side: -1, lat: 15, mode: 0, tile: 4, w: 11, h: 4.4, lift: 6.5 },
  { z: 2700, side: 1, lat: 17, mode: 3, w: 12, h: 4.8, lift: 6.5 },
  { z: 3060, side: -1, lat: 15, mode: 0, tile: 2, w: 12, h: 4.8, lift: 6.5 },
  { z: 3470, side: 1, lat: 15, mode: 2, w: 11, h: 4.4, lift: 6.5 },
  { z: 3800, side: -1, lat: 16, mode: 0, tile: 4, w: 11, h: 4.4, lift: 6.5 },
  { z: 4260, side: 1, lat: 16, mode: 3, w: 12, h: 4.8, lift: 6.5 },
  { z: 4600, side: -1, lat: 15, mode: 0, tile: 2, w: 12, h: 4.8, lift: 6.5 },
  { z: 4890, side: 1, lat: 15, mode: 3, w: 11, h: 4.4, lift: 6.5 },
  { z: 5090, side: 1, lat: 16, mode: 2, w: 11, h: 4.4, lift: 6.5 },
  { z: 5510, side: -1, lat: 17, mode: 0, tile: 4, w: 12, h: 4.8, lift: 6.5 },
  { z: 6130, side: 1, lat: 18, mode: 3, w: 12, h: 4.8, lift: 6.5 },
  { z: 6300, side: -1, lat: 15, mode: 2, w: 11, h: 4.4, lift: 6.5 },
  { z: 6560, side: 1, lat: 15, mode: 0, tile: 4, w: 11, h: 4.4, lift: 6.5 },
  { z: 6850, side: 1, lat: 15, mode: 2, w: 11, h: 4.4, lift: 6.5 },
  { z: 7120, side: -1, lat: 16, mode: 0, tile: 4, w: 11, h: 4.4, lift: 6.5 },
  { z: 7450, side: 1, lat: 16, mode: 3, w: 12, h: 4.8, lift: 6.5 },
  { z: 7770, side: -1, lat: 15, mode: 2, w: 11, h: 4.4, lift: 6.5 },
  { z: 8050, side: 1, lat: 15, mode: 0, tile: 4, w: 11, h: 4.4, lift: 6.5 },
  { z: 8270, side: -1, lat: 15, mode: 3, w: 11, h: 4.4, lift: 6.5 },
  { z: 8420, side: 1, lat: 16, mode: 3, w: 12, h: 4.8, lift: 6.5 },
  { z: 8680, side: -1, lat: 15, mode: 0, tile: 2, w: 12, h: 4.8, lift: 6.5 },
  { z: 8970, side: 1, lat: 16, mode: 0, tile: 4, w: 11, h: 4.4, lift: 6.5 },
  { z: 9200, side: -1, lat: 16, mode: 2, w: 11, h: 4.4, lift: 6.5 },
  { z: 9460, side: 1, lat: 15, mode: 3, w: 11, h: 4.4, lift: 6.5 },
  { z: 9710, side: -1, lat: 16, mode: 0, tile: 4, w: 11, h: 4.4, lift: 6.5 },
  { z: 10030, side: 1, lat: 16, mode: 2, w: 11, h: 4.4, lift: 6.5 },
  { z: 10370, side: -1, lat: 17, mode: 0, tile: 4, w: 12, h: 4.8, lift: 6.5 },
  { z: 10720, side: 1, lat: 16, mode: 3, w: 12, h: 4.8, lift: 6.5 },
  { z: 11080, side: -1, lat: 16, mode: 0, tile: 4, w: 11, h: 4.4, lift: 6.5 },
  { z: 11420, side: 1, lat: 17, mode: 2, w: 11, h: 4.4, lift: 6.5 },
  { z: 11700, side: -1, lat: 15, mode: 0, tile: 4, w: 11, h: 4.4, lift: 6.5 },
];

function cxDressRustgate(ctx) {
  const { z0, z1, rng } = ctx;
  for (let zz = Math.ceil(z0 / 40) * 40; zz < z1; zz += 40) {
    if (zz >= 20) cxLamp(ctx, zz, (Math.floor(zz / 40) % 2 === 0) ? 1 : -1, 11.4);
  }
  for (const side of [-1, 1]) {
    cxScrapPile(ctx, z0 + 14 + rng() * 20, side, 16 + rng() * 8);
    if (rng() < 0.7) cxScrapPile(ctx, z0 + 44 + rng() * 24, side, 26 + rng() * 14);
  }
  if (z0 <= 520 && z1 > 520) { cxCarWreck(ctx, 520, 1, 15, 0); cxCarWreck(ctx, 545, -1, 17, 0.15); }
  if (z0 <= 900 && z1 > 900) cxWaterTower(ctx, 900, -1, 24);
  if (z0 <= 1100 && z1 > 1100) { cxCarWreck(ctx, 1110, 1, 16, 0.2); cxScrapPile(ctx, 1140, 1, 20); }
  if (z0 <= 1440 && z1 > 1440) cxDeadTree(ctx, 1460, 1, 13, 1.1);
  if (z0 >= 80 && Math.floor(z0 / 80) % 2 === 0) {
    const mz = z0 + 30 + rng() * 30;
    cxMesa(ctx, mz, rng() < 0.5 ? 1 : -1, 88 + rng() * 40, 24 + rng() * 14, 26 + rng() * 22, Math.floor(rng() * 3));
  }
  if (z0 <= 34 && z1 > 34) cxStartGate(ctx, 34);
}

function cxDressBoneflat(ctx) {
  const { z0, z1, rng, sideB } = ctx;
  for (let zz = Math.ceil(z0 / 32) * 32; zz < z1; zz += 32) if (zz >= 1650) cxFlag(ctx, zz, (Math.floor(zz / 32) % 2 === 0) ? 1 : -1, 11.2);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const zz = z0 + rng() * 80, latA = side * (14 + rng() * 40);
      const gy = cxGroundY(zz, latA);
      sideB.box(centerX(zz) - latA, gy + 0.035, zz, 6 + rng() * 12, 0.07, 6 + rng() * 16, rng() < 0.5 ? [0.55, 0.48, 0.38] : [0.62, 0.55, 0.45], 0, 0.5, 0, (rng() - 0.5) * 0.5, 0);
    }
  }
  for (let zz = Math.ceil(z0 / 96) * 96; zz < z1; zz += 96) {
    if (zz >= 1700 && zz < 3200) cxTurbine(ctx, zz, (Math.floor(zz / 96) % 2 === 0) ? -1 : 1, 44 + rng() * 32, 30 + rng() * 12);
  }
  if (z1 > 2220 && z0 < 2480) {
    for (let i = 0; i < 11; i++) {
      const rz = 2250 + i * 15;
      if (rz >= z0 && rz < z1) cxRib(ctx, rz, -1, 33, 11.5 - Math.abs(i - 5) * 0.8, i);
    }
    const sa = Math.max(z0, 2244), sb = Math.min(z1, 2419);
    if (sb - sa > 0.5) {
      const lat0 = -33;
      const yAt = (cz) => cxGroundY(cz, lat0) + 11.2 - Math.abs(((cz - 2250) / 15) - 5) * 0.75;
      ctx.propsB.cylinder([centerX(sa) - lat0, yAt(sa), sa], [centerX(sb) - lat0, yAt(sb), sb], 0.45, 0.45, CX_BONE, 0.12, 0, 8, true);
    }
    if (z0 <= 2432 && z1 > 2432) cxSkull(ctx, 2432, -1, 33);
  }
  if (rng() < 0.35) cxDeadTree(ctx, z0 + 20 + rng() * 50, rng() < 0.5 ? 1 : -1, 14 + rng() * 10, 0.8 + rng() * 0.6);
  if (rng() < 0.2) cxCarWreck(ctx, z0 + 30 + rng() * 40, rng() < 0.5 ? 1 : -1, 15 + rng() * 6, 0.1);
}

function cxDressTarwells(ctx) {
  const { z0, z1, rng, sideB } = ctx;
  for (let zz = Math.ceil(z0 / 64) * 64; zz < z1; zz += 64) cxLamp(ctx, zz, (Math.floor(zz / 64) % 2 === 0) ? 1 : -1, 11.6);
  for (const side of [-1, 1]) {
    if (rng() < 0.8) {
      const zz = z0 + 10 + rng() * 60, latA = side * (13 + rng() * 28);
      const gy = cxGroundY(zz, latA);
      sideB.box(centerX(zz) - latA, gy + 0.03, zz, 4 + rng() * 10, 0.05, 5 + rng() * 15, [0.028, 0.026, 0.03], 0, 0.75, 0, (rng() - 0.5) * 0.6, 0);
    }
  }
  const mainSide = (Math.floor((z0 + 80) / 80) % 2 === 0) ? 1 : -1;
  cxPumpjack(ctx, z0 + 34 + rng() * 14, mainSide, 23 + rng() * 7, 1.4 + rng() * 0.5);
  if (rng() < 0.55) cxPumpjack(ctx, z0 + 56 + rng() * 18, -mainSide, 42 + rng() * 16, 1.8 + rng() * 0.5);
  if (z0 <= 3860 && z1 > 3860) cxDerrick(ctx, 3860, -1, 32, 32);
  if (z0 <= 4050 && z1 > 4050) cxFlare(ctx, 4050, 1, 42, 40);
  if (z0 <= 4410 && z1 > 4410) cxFlare(ctx, 4410, -1, 26, 32);
  if (z0 <= 4790 && z1 > 4790) cxFlare(ctx, 4790, 1, 50, 46);
  if (z0 <= 3560 && z1 > 3560) { cxTank(ctx, 3560, 1, 34, 5.5, 8); cxTank(ctx, 3592, 1, 48, 4.5, 7); }
  if (z0 <= 4220 && z1 > 4220) { cxTank(ctx, 4220, -1, 40, 6, 9); cxTank(ctx, 4252, -1, 52, 4.5, 7); cxTank(ctx, 4210, -1, 58, 4, 6); }
  if (z0 <= 4640 && z1 > 4640) { cxTank(ctx, 4640, 1, 46, 6, 8); cxTank(ctx, 4675, 1, 60, 5, 7); }
  if (rng() < 0.25) cxDeadTree(ctx, z0 + 30 + rng() * 40, rng() < 0.5 ? 1 : -1, 12 + rng() * 8, 0.9);
}

function cxDressRunway(ctx) {
  const { z0, z1, zMid, rng, sideB, propsB } = ctx;
  for (let zz = Math.ceil(z0 / 48) * 48; zz < z1; zz += 48) cxLamp(ctx, zz, (Math.floor(zz / 48) % 2 === 0) ? 1 : -1, 11.5);
  const RW_L0 = 24, RW_L1 = 60, RW_MID = 42;
  const RA = Math.max(z0, 5300), RB = Math.min(z1, 6372);
  if (RB > RA) {
    for (let zz = RA; zz < RB; zz += 8) {
      const zb = Math.min(zz + 8, RB);
      const zm = (zz + zb) / 2;
      const x = centerX(zm) - RW_MID;
      const gy = baseElev(zm) - 0.40;
      const yaw = Math.atan(centerXd(zm));
      sideB.box(x, gy + 0.03, zm, RW_L1 - RW_L0, 0.09, (zb - zz) + 0.06, [0.052, 0.052, 0.058], 0, 0.22, 0, yaw, 0);
      if (Math.floor((zz - 5300) / 8) % 2 === 0) sideB.box(x, gy + 0.1, zm, 0.55, 0.05, Math.min(5, zb - zz - 0.5), [0.62, 0.56, 0.44], 0.35, 0, 0, yaw, 0);
      for (const ll of [RW_L0 + 1.2, RW_L1 - 1.2]) sideB.box(centerX(zm) - ll, gy + 0.085, zm, 0.22, 0.04, zb - zz, [0.40, 0.34, 0.25], 0.2, 0, 0, yaw, 0);
      for (const ll of [RW_L0 - 0.6, RW_L1 + 0.6]) propsB.sphere(centerX(zm) - ll, gy + 0.22, zm, 0.26, 0.22, 0.26, [1, 0.58, 0.22], 2.6, 0, 5, 3);
    }
  }
  for (const tz of [5312, 6364]) {
    if (z0 <= tz && z1 > tz) {
      const gy = baseElev(tz) - 0.40 + 0.10;
      for (let k = 0; k < 8; k++) propsB.box(centerX(tz) - (26 + k * 4.6), gy, tz, 2.9, 0.04, 3.2, [0.6, 0.55, 0.44], 0.3, 0);
    }
  }
  if (z0 <= 5230 && z1 > 5230) cxControlTower(ctx, 5230, 1, 40);
  if (z0 <= 5845 && z1 > 5845) cxWreckPlane(ctx, 5845, 5916, -1, 60, 27);
  if (z0 <= 6420 && z1 > 6420) cxHangar(ctx, 6420, -1, 42);
  if (rng() < 0.3) cxCarWreck(ctx, z0 + 20 + rng() * 40, rng() < 0.5 ? 1 : -1, 14 + rng() * 6, 0.1);
  if (rng() < 0.4) cxScrapPile(ctx, z0 + 25 + rng() * 45, rng() < 0.5 ? 1 : -1, 18 + rng() * 12);
}

function cxDressCanyon(ctx) {
  const { z0, z1, zMid, rng, propsB, sideB } = ctx;
  for (let zz = Math.ceil(z0 / 64) * 64; zz < z1; zz += 64) {
    const sd = (Math.floor(zz / 64) % 2 === 0) ? 1 : -1;
    cxLamp(ctx, zz, sd, 11.5);
    if (Math.floor(zz / 64) % 2 === 0) cxPole(ctx, zz + 13, -sd, 15, 8);
  }
  for (const side of [-1, 1]) {
    cxMesa(ctx, zMid + (rng() - 0.5) * 18, side, 34 + rng() * 12, 11 + rng() * 6, 20 + rng() * 16, Math.floor(rng() * 3));
    if (rng() < 0.75) cxMesa(ctx, zMid + (rng() - 0.5) * 50, side, 62 + rng() * 20, 14 + rng() * 8, 28 + rng() * 24, Math.floor(rng() * 3));
    for (let i = 0; i < 2; i++) {
      const zz = z0 + rng() * 80, latA = side * (12 + rng() * 5), gy = cxGroundY(zz, latA), sz = 0.5 + rng() * 1.1;
      sideB.box(centerX(zz) - latA, gy + sz * 0.4, zz, sz, sz * 0.8, sz * 1.2, [0.24, 0.11, 0.06], 0, 0, rng() * 0.4, rng() * 2, rng() * 0.4);
    }
  }
  if (z0 <= 7850 && z1 > 7850) {
    const cx0 = centerX(7850), gy = baseElev(7850) - 1.2;
    propsB.torus(cx0, gy, 7853.5, 17.5, 4.6, 'z', [0.18, 0.085, 0.05], 0, 0.02, 22, 7, Math.PI);
    propsB.torus(cx0, gy, 7847.5, 16.6, 4.0, 'z', [0.28, 0.13, 0.07], 0, 0.02, 22, 7, Math.PI);
    propsB.torus(cx0 + 0.5, gy + 0.6, 7850.5, 15.8, 3.4, 'z', [0.36, 0.17, 0.09], 0, 0.02, 22, 6, Math.PI);
    for (const sg of [-1, 1]) propsB.sphere(cx0 + sg * 17.5, gy + 1.5, 7850, 5.0, 3.4, 5.0, [0.25, 0.12, 0.06], 0, 0.02, 7, 5);
  }
  if (z0 <= 7310 && z1 > 7310) {
    cxMesa(ctx, 7310, 1, 36, 6.5, 46, 1);
    const gy = cxGroundY(7310, 36);
    propsB.sphere(centerX(7310) - 36, gy + 49, 7310, 0.4, 0.5, 0.4, [1, 0.55, 0.2], 2.5, 0, 6, 4);
  }
  if (rng() < 0.35) cxDeadTree(ctx, z0 + 20 + rng() * 50, rng() < 0.5 ? 1 : -1, 12 + rng() * 6, 0.9);
  if (rng() < 0.22) cxCarWreck(ctx, z0 + 30 + rng() * 40, rng() < 0.5 ? 1 : -1, 14 + rng() * 6, 0.1);
}

function cxDressCinder(ctx) {
  const { z0, z1, rng, propsB } = ctx;
  for (let zz = Math.ceil(z0 / 64) * 64; zz < z1; zz += 64) cxLamp(ctx, zz, (Math.floor(zz / 64) % 2 === 0) ? 1 : -1, 11.5);
  for (const side of [-1, 1]) {
    if (rng() < 0.9) {
      const w = 9 + rng() * 7, d = 9 + rng() * 7, h = 18 + rng() * 28;
      const lat = 18 + rng() * 13;
      cxRuin(ctx, z0 + 25 + rng() * 35, side, lat, w, h, d, 0.8 + rng() * 0.5);
    }
    cxRubble(ctx, z0 + 8 + rng() * 12, side, 12 + rng() * 5);
    if (rng() < 0.6) {
      const zz = z0 + 50 + rng() * 25, latA = side * (14 + rng() * 9), gy = cxGroundY(zz, latA);
      propsB.box(centerX(zz) - latA, gy + 1.6, zz, 0.6, 3.8, 5 + rng() * 6, [0.13, 0.12, 0.11], 0, 0.05, rng() * 0.3, rng() * 0.3, side * 0.42);
    }
  }
  if (Math.floor(z0 / 80) % 2 === 0) {
    cxRuin(ctx, z0 + 40 + rng() * 20, rng() < 0.5 ? 1 : -1, 52 + rng() * 28, 14 + rng() * 8, 42 + rng() * 26, 15 + rng() * 7, 0.45 + rng() * 0.3);
  }
  if (z0 <= 8730 && z1 > 8730) cxLeaningTower(ctx, 8730, -1, 27, 70);
  if (rng() < 0.5) {
    const zz = z0 + 10 + rng() * 60, latA = (rng() < 0.5 ? 1 : -1) * (13 + rng() * 10), gy = cxGroundY(zz, latA);
    propsB.sphere(centerX(zz) - latA, gy + 0.5, zz, 0.7, 0.9, 0.7, [1, 0.36, 0.1], 2.8, 0, 7, 4);
  }
}

function cxDressSunfall(ctx) {
  const { z0, z1, rng } = ctx;
  for (let zz = Math.ceil(z0 / 48) * 48; zz < z1; zz += 48) if (zz > 9840) cxLamp(ctx, zz, (Math.floor(zz / 48) % 2 === 0) ? 1 : -1, 11.5);
  for (let k = 0; k < 9; k++) {
    const oz = 9940 + k * 200;
    if (oz >= z0 && oz < z1) cxObelisk(ctx, oz, k % 2 ? 1 : -1, 15 + (k % 3) * 2.5, 11 + (k % 4) * 2.2);
  }
  for (let k = 0; k < 10; k++) {
    const bz = 10040 + k * 160;
    if (bz >= z0 && bz < z1) cxBrazier(ctx, bz, k % 2 ? -1 : 1, 12.3);
  }
  if (z0 <= 10640 && z1 > 10640) cxSunRing(ctx, 10640, -1, 34, 7.6);
  if (z0 <= 11280 && z1 > 11280) cxSunRing(ctx, 11280, 1, 36, 5.2);
  if (rng() < 0.18) cxCarWreck(ctx, z0 + 20 + rng() * 50, rng() < 0.5 ? 1 : -1, 15 + rng() * 7, 0.1);
  if (rng() < 0.14) cxScrapPile(ctx, z0 + 30 + rng() * 40, rng() < 0.5 ? 1 : -1, 17 + rng() * 7);
  if (rng() < 0.28) cxDeadTree(ctx, z0 + 20 + rng() * 50, rng() < 0.5 ? 1 : -1, 13 + rng() * 6, 0.8);
  if (Math.floor(z0 / 80) % 2 === 1) cxMesa(ctx, z0 + 40 + rng() * 30, rng() < 0.5 ? 1 : -1, 95 + rng() * 40, 26 + rng() * 16, 30 + rng() * 26, 0);
}

function chixiuDressChunk(ctx) {
  const { z0, z1, dc } = ctx;
  cxTerrain(ctx);
  cxBarriers(ctx);
  switch (dc.key) {
    case 'rustgate': cxDressRustgate(ctx); break;
    case 'boneflat': cxDressBoneflat(ctx); break;
    case 'tarwells': cxDressTarwells(ctx); break;
    case 'runway': cxDressRunway(ctx); break;
    case 'canyon': cxDressCanyon(ctx); break;
    case 'cinder': cxDressCinder(ctx); break;
    case 'sunfall': cxDressSunfall(ctx); break;
    default: break;
  }
  for (const b of CHIXIU_BOARDS) {
    if (b.z >= z0 && b.z < z1) cxBillboard(ctx, b.z, b.side, b.lat, b.w, b.h, b.mode, b.tile, b.lift);
  }
  if (z0 <= FINISH_Z - 2 && z1 > FINISH_Z - 2) cxFinishGate(ctx, FINISH_Z - 2);
}

defineMap({
  id: 'chixiu',
  name: '赤锈',
  en: 'RUSTLAND',
  length: 12000,
  startZ: 18,
  roadHalf: 8.4,
  districts: CHIXIU_DISTRICTS,
  sectors: CHIXIU_SECTORS,
  grades: CHIXIU_GRADES,
  roster: CHIXIU_AI_ROSTER,
  attackDefs: CHIXIU_ATTACK_DEFS,
  copy: CHIXIU_COPY,
  theme: {
    vars: {
      '--bg': '#120a08',
      '--cyan': '#ffb347',
      '--pink': '#ff5a36',
      '--gold': '#ffd27a',
      '--violet': '#a861a8',
      '--red': '#ff3b23',
      '--green': '#9bd66b',
      '--orange': '#ff7a1a',
    },
    css: CHIXIU_THEME_CSS,
  },
  sky: CHIXIU_SKY,
  fxProfile: CHIXIU_FX_PROFILE,
  atmosphere: {
    skyMix: [0, 0.12, 0.22, 0.30, 0.42, 0.58, 0.80],
    fogBase: 0.00175,
    fogTunnel: 0,
    rain: 0,
  },
  objects: {
    seed: 486211,
    trafficCount: 132,
    trafficStart: 140,
    trafficMix: [0.42, 0.33],
    trafficSpeeds: [[13, 20], [9, 14], [10, 17]],
    pickupStart: 240,
    pickupGap: [160, 205],
    pickupThreeChance: 0.70,
    pickupWeights: { health: 0.11, nitro: 0.28, shield: 0.10, weapon: 0.11, ram: 0.24, emp: 0.12, lightning: 0.04 },
    pickupNitroShare: 0.7,
    pickupEndMargin: 150,
    hazardCount: 26,
    hazardStart: 330,
    hazardEndMargin: 230,
    hazardSkip: [],
    hazardPickupGap: 26,
    hazardMinGap: 42,
    trafficEndMargin: 190,
  },
  geometry: CHIXIU_GEOMETRY,
  world: { dressChunk: chixiuDressChunk, noFinishGate: true },
  music: CHIXIU_MUSIC,
});
