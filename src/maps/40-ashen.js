// ============================================================================
// 40-ashen.js — 烬殿 / ASHEN SANCTUM
// 10.8 km through a drowned cathedral: cold moon-silver rain, candle gold,
// headless guardians, a golden eclipse altar and the Sanctum of Ash.
// Art direction: docs/ART_DIRECTION_ASHEN.md
// ============================================================================

const ASH_STONE_L = [0.38, 0.37, 0.33];
const ASH_STONE = [0.24, 0.25, 0.25];
const ASH_STONE_WARM = [0.29, 0.26, 0.23];
const ASH_STONE_D = [0.095, 0.11, 0.13];
const ASH_FLOOR_WET = [0.17, 0.20, 0.24];
const ASH_WATER = [0.035, 0.065, 0.10];
const ASH_IRON = [0.10, 0.11, 0.13];
const ASH_STEEL = [0.32, 0.36, 0.42];
const ASH_BRASS = [0.54, 0.40, 0.21];
const ASH_OAK = [0.17, 0.11, 0.07];
const ASH_CRIMSON = [0.26, 0.06, 0.065];
const ASH_CRIMSON_HI = [0.46, 0.18, 0.16];
const ASH_OAK_DARK = [0.18, 0.13, 0.08];
const ASH_MOSS = [0.09, 0.14, 0.09];
const ASH_MOSS_L = [0.17, 0.23, 0.14];
const ASH_IVY = [0.12, 0.18, 0.11];
const ASH_GLASS_WARM = [0.90, 0.58, 0.24];
const ASH_GLASS_ROSE = [1.00, 0.74, 0.40];
const ASH_GLASS_COOL = [0.24, 0.48, 0.72];
const ASH_GLASS_WINE = [0.46, 0.13, 0.17];
const ASH_GLASS_TEAL = [0.18, 0.35, 0.36];
const ASH_FLAME = [1.00, 0.38, 0.10];
const ASH_FLAME_CORE = [1.0, 0.78, 0.36];
const ASH_GRACE = [1.00, 0.82, 0.45];
const ASH_EMBER = [1.00, 0.70, 0.35];
const ASH_HOLO_GOLD = [0.30, 0.22, 0.12];
const ASH_HOLO_COOL = [0.16, 0.22, 0.32];

// ---------------------------------------------------------------------------
// Theme / copy
// ---------------------------------------------------------------------------
const ASH_THEME = {
  vars: {
    '--bg': '#070b12',
    '--cyan': '#b7d2f2',
    '--pink': '#c48882',
    '--gold': '#ffcf75',
    '--violet': '#6d5a7e',
    '--red': '#a1342c',
    '--green': '#8c9e7f',
    '--orange': '#ff9138',
  },
  css: `
html[data-map="ashen"] #title{background:linear-gradient(180deg,rgba(7,11,18,.94) 0%,rgba(7,11,18,0) 42%,rgba(4,7,12,.94) 100%);}
html[data-map="ashen"] #title::before{background-image:linear-gradient(rgba(196,159,92,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(196,159,92,.045) 1px,transparent 1px);background-size:96px 96px;}
html[data-map="ashen"] .logo-cn{font-family:"Palatino Linotype","Book Antiqua",Georgia,"SimSun","NSimSun","Songti SC","STSong","Noto Serif SC",serif;font-size:0;letter-spacing:.08em;transform:none;background:none;-webkit-background-clip:initial;background-clip:initial;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 0 30px rgba(255,207,117,.32));animation:none;line-height:.95;}
html[data-map="ashen"] .logo-cn::before{content:"烬殿";display:block;position:relative;left:auto;top:auto;width:auto;font-family:"Palatino Linotype","Book Antiqua",Georgia,"SimSun","NSimSun","Songti SC","STSong","Noto Serif SC",serif;font-weight:700;font-size:clamp(112px,15.5vw,220px);letter-spacing:.16em;line-height:.95;white-space:nowrap;background:linear-gradient(180deg,#fffaf0 0%,#fff5de 30%,#e8e0cf 55%,#ffcf75 82%,#c97832 100%);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 0 24px rgba(255,207,117,.38)) drop-shadow(0 4px 0 rgba(6,9,15,.65));text-shadow:none;opacity:1;animation:ashenCandle 6s ease-in-out infinite;}
html[data-map="ashen"] .logo-cn::after{content:none;display:none;animation:none;opacity:0;}
html[data-map="ashen"] .logo-en{font-size:0;color:transparent;-webkit-text-stroke:0;text-shadow:none;filter:none;transform:none;letter-spacing:.4em;margin-left:10px;}
html[data-map="ashen"] .logo-en::before{content:"ASHEN SANCTUM";display:block;font-family:"Palatino Linotype","Book Antiqua",Georgia,serif;font-weight:700;font-size:clamp(19px,2.3vw,38px);letter-spacing:.34em;color:transparent;-webkit-text-stroke:1px rgba(196,159,92,.85);text-shadow:0 0 14px rgba(255,207,117,.28);}
html[data-map="ashen"] .eyebrow-tag{border:1px solid rgba(196,159,92,.55);color:#e8dcc4;background:rgba(196,159,92,.10);clip-path:none;}
html[data-map="ashen"] .eyebrow .dot{background:var(--gold);box-shadow:0 0 12px rgba(255,207,117,.7);}
html[data-map="ashen"] .title-kicker{border-left-color:var(--gold);}
html[data-map="ashen"] .title-kicker em,.html[data-map="ashen"] .title-record b{color:var(--gold);}
html[data-map="ashen"] .title-sub{text-shadow:0 0 18px rgba(255,207,117,.5),2px 3px 0 #06090f;}
html[data-map="ashen"] .title-blurb b{color:var(--cyan);}
html[data-map="ashen"] .title-feats div{border-left:2px solid var(--cyan);}
html[data-map="ashen"] .title-feats div:nth-child(2n){border-left-color:var(--gold);}
html[data-map="ashen"] .eyebrow i{color:var(--pink);}
html[data-map="ashen"] .title-side{background:linear-gradient(160deg,rgba(10,14,21,.88),rgba(7,10,15,.82));border:1px solid rgba(196,159,92,.35);}
html[data-map="ashen"] .title-side::before{background:linear-gradient(90deg,var(--gold),transparent 55%,var(--cyan));}
html[data-map="ashen"][data-diff="hard"] .title-side::before{background:linear-gradient(90deg,var(--gold),rgba(161,52,44,.55) 45%,transparent);}
html[data-map="ashen"] .side-title::before{background:var(--gold);box-shadow:0 0 10px rgba(255,207,117,.6);}
html[data-map="ashen"] .side-title small{color:#b7ab93;}
html[data-map="ashen"] kbd{color:#f5eedf;background:linear-gradient(180deg,rgba(196,159,92,.16),rgba(196,159,92,.05));border-color:rgba(196,159,92,.5);box-shadow:0 0 8px rgba(255,207,117,.10);}
html[data-map="ashen"] .map-card.active{border-color:var(--gold);background:linear-gradient(155deg,rgba(196,159,92,.18),rgba(183,210,242,.10));box-shadow:inset 0 0 16px rgba(255,207,117,.12);}
html[data-map="ashen"] .map-card.active .mc-en{color:#e8dcc4;}
html[data-map="ashen"] .diff-card.normal.active{border-color:#b7d2f2;background:linear-gradient(155deg,rgba(183,210,242,.16),rgba(196,159,92,.06));box-shadow:inset 0 0 16px rgba(183,210,242,.10),0 0 12px rgba(183,210,242,.10);}
html[data-map="ashen"] .diff-card.normal.active .dc-en,html[data-map="ashen"] .diff-card.normal.active .dc-desc{color:#e8e0cf;}
html[data-map="ashen"] .diff-card.hard.active{border-color:var(--gold);background:linear-gradient(155deg,rgba(196,159,92,.22),rgba(161,52,44,.14));box-shadow:inset 0 0 18px rgba(255,207,117,.10),0 0 14px rgba(196,159,92,.16);}
html[data-map="ashen"] .diff-card.hard.active .dc-name{color:#fff5de;text-shadow:0 0 12px rgba(255,207,117,.4);}
html[data-map="ashen"] .diff-card.hard.active .dc-en,html[data-map="ashen"] .diff-card.hard.active .dc-desc{color:#e8dcc4;}
html[data-map="ashen"] .diff-card.nightmare.active{border-color:#c48882;background:linear-gradient(155deg,rgba(161,52,44,.30),rgba(60,36,24,.18));box-shadow:inset 0 0 18px rgba(161,52,44,.18),0 0 14px rgba(196,159,92,.14);}
html[data-map="ashen"] .diff-card.nightmare.active .dc-name{color:#fff5de;text-shadow:0 0 12px rgba(196,159,92,.45);}
html[data-map="ashen"] .diff-card.nightmare.active .dc-en,html[data-map="ashen"] .diff-card.nightmare.active .dc-desc{color:#e0b8a8;}
html[data-map="ashen"] .bike-card{background:#0a0f16 !important;border-color:rgba(196,159,92,.22);}
html[data-map="ashen"] .bike-card::after{background:linear-gradient(180deg,rgba(6,9,15,.74),rgba(6,9,15,.18) 46%,rgba(6,9,15,.5));}
html[data-map="ashen"] .bike-card::before{background:linear-gradient(90deg,var(--gold),rgba(196,159,92,.35));opacity:.65;box-shadow:none;}
html[data-map="ashen"] .bike-card.active{border-color:var(--gold);filter:drop-shadow(0 0 14px rgba(255,207,117,.22));}
html[data-map="ashen"] .bike-card.active::before{box-shadow:0 0 14px rgba(255,207,117,.5);}
html[data-map="ashen"] .bc-emblem{color:#e8dcc4 !important;text-shadow:0 0 14px rgba(255,207,117,.35) !important;}
html[data-map="ashen"] .bike-card:nth-child(1) .bc-emblem{color:#cbdcf2 !important;text-shadow:0 0 14px rgba(183,210,242,.35) !important;}
html[data-map="ashen"] .bike-card:nth-child(2) .bc-emblem{color:#ffcf75 !important;text-shadow:0 0 14px rgba(255,207,117,.4) !important;}
html[data-map="ashen"] .bike-card:nth-child(3) .bc-emblem{color:#dfc28c !important;text-shadow:0 0 14px rgba(223,194,140,.35) !important;}
html[data-map="ashen"] .bc-pips i.on{background:var(--gold) !important;box-shadow:0 0 6px rgba(255,207,117,.5) !important;}
html[data-map="ashen"] .bike-card:nth-child(1) .bc-pips i.on{background:#b7d2f2 !important;box-shadow:0 0 6px rgba(183,210,242,.5) !important;}
html[data-map="ashen"] .bike-card:nth-child(3) .bc-pips i.on{background:#dfc28c !important;box-shadow:0 0 6px rgba(223,194,140,.5) !important;}
html[data-map="ashen"] .bike-desc b{color:var(--gold) !important;}
html[data-map="ashen"] .cta-btn{border:1px solid rgba(196,159,92,.75);background:linear-gradient(100deg,rgba(22,28,38,.96) 0%,rgba(36,30,22,.96) 52%,rgba(58,36,24,.96) 100%);color:#fff5de;box-shadow:inset 0 0 0 1px rgba(255,207,117,.08),0 0 22px rgba(255,207,117,.10);clip-path:polygon(9px 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%,0 9px);}
html[data-map="ashen"] .cta-btn::before{background:linear-gradient(100deg,transparent,rgba(255,207,117,.24),transparent);animation:ctaSweep 4.8s linear infinite;}
html[data-map="ashen"] .cta-btn:hover{filter:brightness(1.08) drop-shadow(0 0 16px rgba(255,207,117,.25));}
html[data-map="ashen"] .cta-key{border-color:rgba(196,159,92,.55);color:#e8dcc4;background:rgba(255,207,117,.06);}
html[data-map="ashen"] .ghost-btn{border:1px solid rgba(196,159,92,.42);background:rgba(10,14,21,.72);color:#e8e0cf;}
html[data-map="ashen"] .ghost-btn .cta-key{border-color:rgba(196,159,92,.45);color:#d8c8ac;background:rgba(255,207,117,.05);}
html[data-map="ashen"] .ghost-btn:hover{border-color:var(--gold);color:#fff5de;background:rgba(196,159,92,.12);}
html[data-map="ashen"] .lan-card{border-color:rgba(196,159,92,.35);border-top-color:var(--gold);background:linear-gradient(155deg,rgba(10,14,21,.97),rgba(7,10,15,.94));}
html[data-map="ashen"] .lan-field input,html[data-map="ashen"] .lan-field select,html[data-map="ashen"] .lan-code{border-color:rgba(196,159,92,.35);color:#e8e0cf;background:rgba(7,10,15,.85);}
html[data-map="ashen"] .hud-tl{border-left-color:var(--cyan);background:rgba(7,11,18,.78);}
html[data-map="ashen"] #pos-num{background:linear-gradient(180deg,#fff5de 0%,#cbdcf2 55%,#ffcf75 100%);-webkit-background-clip:text;background-clip:text;}
html[data-map="ashen"] .tl-time{text-shadow:0 0 12px rgba(183,210,242,.6);}
html[data-map="ashen"] .tl-score b{color:var(--gold);}
html[data-map="ashen"] .progress-track{background:linear-gradient(90deg,#7e9cc4 0%,#b7d2f2 12.96%,#6694a2 12.96%,#8fb08c 26.85%,#8a98b0 26.85%,#b08e8e 40.74%,#b08b74 40.74%,#5c86b0 55.56%,#c98a5c 55.56%,#ffb44a 70.37%,#486480 70.37%,#8aa6c0 85.19%,#9a7a94 85.19%,#ffbb5a 100%);}
html[data-map="ashen"] .progress-track::after{background:linear-gradient(180deg,rgba(255,255,255,.26),transparent 45%,rgba(0,0,0,.3));}
html[data-map="ashen"] .progress-player i{background:linear-gradient(180deg,#fff5de 0%,var(--gold) 58%,rgba(255,207,117,0) 100%);box-shadow:0 0 14px rgba(255,207,117,.85);}
html[data-map="ashen"] .progress-player::after{box-shadow:0 0 12px var(--gold);}
html[data-map="ashen"] .pf-arrow{position:relative;color:transparent;}
html[data-map="ashen"] .pf-arrow::after{content:"ASHEN SANCTUM // 10800 m";position:absolute;right:0;top:0;color:var(--gold);white-space:nowrap;letter-spacing:.12em;}
html[data-map="ashen"] .hs-row.boss .hs-dot{color:var(--gold);background:linear-gradient(135deg,var(--gold),var(--red));transform:rotate(45deg);}
html[data-map="ashen"] .dn-idx{color:var(--pink);}
html[data-map="ashen"] .dn-en{color:var(--cyan);}
html[data-map="ashen"] .banner-title{background-image:linear-gradient(180deg,#fff5de 5%,#e8e0cf 40%,#ffcf75 96%);filter:drop-shadow(0 5px 0 rgba(6,9,15,.7)) drop-shadow(0 0 34px rgba(255,207,117,.4));}
html[data-map="ashen"] .banner-sub{color:#f5eedf;text-shadow:0 2px 12px rgba(0,0,0,.95),0 0 14px rgba(255,207,117,.25);}
html[data-map="ashen"] #banner.sector .banner-idx{color:var(--pink);text-shadow:0 0 12px rgba(196,136,130,.45);}
html[data-map="ashen"] #banner .banner-line{background:linear-gradient(90deg,transparent,var(--gold),var(--cyan),transparent);}
html[data-map="ashen"] #banner.boss .banner-title{background:linear-gradient(180deg,#fff5de 5%,#ffcf75 38%,#a1342c 92%);filter:drop-shadow(0 5px 0 rgba(6,3,3,.8)) drop-shadow(0 0 42px rgba(161,52,44,.45));}
html[data-map="ashen"] #banner.overdrive .banner-title{background:linear-gradient(180deg,#fff5de 5%,#ffcf75 45%,#ff9138 100%);}
html[data-map="ashen"] .res-backdrop{background:linear-gradient(180deg,rgba(7,11,18,.68) 0%,rgba(7,11,18,0) 20%,rgba(7,11,18,0) 74%,rgba(7,11,18,.9) 100%);}
html[data-map="ashen"] .res-grid{background-image:linear-gradient(rgba(255,207,117,.06) 1px,transparent 1px),linear-gradient(90deg,rgba(183,210,242,.045) 1px,transparent 1px);}
html[data-map="ashen"] #results{--g1:#e8e0cf;--g2:#c9a56d;--glow:rgba(255,207,117,.32);background:radial-gradient(ellipse 70% 80% at 24% 48%,rgba(7,11,18,.25) 0%,rgba(7,11,18,.72) 62%,rgba(7,11,18,.94) 100%),linear-gradient(90deg,rgba(7,11,18,.92) 0%,rgba(7,11,18,.62) 36%,rgba(7,11,18,.36) 52%,rgba(7,10,15,.88) 100%);}
html[data-map="ashen"] #results[data-grade="D"]{--g1:#d8d0c0;--g2:#8a8172;--glow:rgba(196,159,92,.24);}
html[data-map="ashen"] #results[data-grade="C"]{--g1:#e8e0cf;--g2:#b79b6a;--glow:rgba(196,159,92,.28);}
html[data-map="ashen"] #results[data-grade="B"]{--g1:#fff1d0;--g2:#dfc28c;--glow:rgba(255,207,117,.32);}
html[data-map="ashen"] #results[data-grade="A"]{--g1:#ffe8b0;--g2:#e2a84a;--glow:rgba(255,207,117,.38);}
html[data-map="ashen"] #results[data-grade="S"]{--g1:#fff5de;--g2:#ffcf75;--glow:rgba(255,207,117,.45);}
html[data-map="ashen"] #results[data-grade="SS"]{--g1:#fff5de;--g2:#ffb44a;--glow:rgba(255,180,74,.48);}
html[data-map="ashen"] #results[data-grade="SSS"]{--g1:#fffaf0;--g2:#ffcf75;--glow:rgba(255,207,117,.52);}
html[data-map="ashen"] .res-panel{background:linear-gradient(155deg,rgba(13,18,27,.92),rgba(7,10,15,.88));border-color:rgba(196,159,92,.45);color:#f5eedf;box-shadow:inset 0 0 22px rgba(255,207,117,.08),0 0 24px rgba(0,0,0,.45);}
html[data-map="ashen"] .res-panel::before{background:linear-gradient(90deg,var(--gold),rgba(196,159,92,.25),#9a302b);}
html[data-map="ashen"] .res-panel .panel-head{border-bottom-color:rgba(196,159,92,.3);}
html[data-map="ashen"] .res-eyebrow{color:#e8e0cf;}
html[data-map="ashen"] .res-tag{border-color:rgba(196,159,92,.55);color:#ffe3a8;background:rgba(255,207,117,.07);}
html[data-map="ashen"] .res-meta-top{color:#aab6c8;}
html[data-map="ashen"] .res-title{color:#fff5de;text-shadow:0 0 16px rgba(255,207,117,.35);}
html[data-map="ashen"] #results::after{background:linear-gradient(90deg,var(--gold),var(--g2),#9a302b);}
html[data-map="ashen"] .res-scan{display:none;}
html[data-map="ashen"] .grade-rays{opacity:.22;}
html[data-map="ashen"] .grade{background-image:linear-gradient(180deg,#fffaf0 0%,var(--g1) 26%,var(--g2) 72%,#8a3a2c 100%);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 6px 0 rgba(6,9,15,.82)) drop-shadow(0 0 34px var(--glow));transform:translate(-50%,-50%);font-family:"Palatino Linotype","Book Antiqua",Georgia,serif;}
html[data-map="ashen"] #results[data-grade="SSS"] .grade{background-image:linear-gradient(180deg,#fffaf0 0%,#fff0c8 22%,#ffcf75 50%,#c97832 78%,#9a302b 100%);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 6px 0 rgba(6,9,15,.82)) drop-shadow(0 0 42px rgba(255,207,117,.55));}
html[data-map="ashen"] .grade-shadow{transform:translate(-50%,-50%) scale(1.08);-webkit-text-stroke-color:var(--g2);animation:none !important;opacity:.28;}
html[data-map="ashen"] .grade::before,html[data-map="ashen"] .grade::after{color:#c9a56d;text-shadow:none;animation:none !important;opacity:0 !important;}
html[data-map="ashen"] #results.slam .grade{animation:ashenGradeIn .5s ease-out both;}
html[data-map="ashen"] .grade-caption{color:#fff5de;text-shadow:0 0 12px rgba(255,207,117,.4),0 2px 6px #000;}
html[data-map="ashen"] .grade-caption small{color:#b7ab93;}
html[data-map="ashen"] .grade-ring text{fill:#d8c7a4;}
html[data-map="ashen"] .rank-title{font-family:"Palatino Linotype","Book Antiqua",Georgia,"SimSun","NSimSun",serif;background-image:linear-gradient(180deg,#fffaf0 10%,#e8e0cf 46%,#ffcf75 100%);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 3px 0 rgba(6,9,15,.75)) drop-shadow(0 0 22px var(--glow));transform:none;}
html[data-map="ashen"] #results.active .rank-title{animation:none;opacity:1;}
html[data-map="ashen"] .cat-letter{color:#ffcf75 !important;-webkit-text-fill-color:#ffcf75 !important;background:none !important;}
html[data-map="ashen"] .rmp-btn.diff-btn.hard{border-color:rgba(196,159,92,.38);color:#e8dcc4;}
html[data-map="ashen"] .rmp-btn.diff-btn.nightmare{border-color:rgba(196,136,130,.42);color:#e0b8a8;background:rgba(40,22,20,.35);}
html[data-map="ashen"] .title-marquee{border-top-color:rgba(196,159,92,.25);border-bottom-color:rgba(196,159,92,.18);background:rgba(5,7,11,.78);}
html[data-map="ashen"] .marquee-track{color:#b7ab93;}
html[data-map="ashen"] .marquee-track i{color:var(--gold);text-shadow:0 0 8px rgba(255,207,117,.55);}
html[data-map="ashen"] .rank-sub{color:#c9c2b4;}
html[data-map="ashen"] .cat-item{border-left-color:#c9a56d !important;background:linear-gradient(135deg,rgba(12,16,24,.88),rgba(9,12,18,.55));}
html[data-map="ashen"] .cat-letter{color:#ffcf75 !important;text-shadow:0 0 12px rgba(255,207,117,.45) !important;}
html[data-map="ashen"] .cat-bar i{background:linear-gradient(90deg,#ffcf75,#f5eedf) !important;box-shadow:0 0 8px rgba(255,207,117,.35) !important;}
html[data-map="ashen"] .score-value{background-image:linear-gradient(180deg,#fffaf0 10%,#e8e0cf 42%,#ffcf75 100%);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 0 18px rgba(255,207,117,.3));transform:none;font-family:"Palatino Linotype","Book Antiqua",Georgia,serif;}
html[data-map="ashen"] .score-best .nb{background:linear-gradient(90deg,#ffcf75,#c97832);color:#120b07;}
html[data-map="ashen"] .score-best .nb.keep{background:linear-gradient(90deg,#b7d2f2,#dfc28c);color:#0b1018;}
html[data-map="ashen"] .bd-fill{background:linear-gradient(90deg,#c9a56d,#fff5de) !important;box-shadow:0 0 8px rgba(255,207,117,.25) !important;}
html[data-map="ashen"] .badge.cyan,html[data-map="ashen"] .badge.pink,html[data-map="ashen"] .badge.purple,html[data-map="ashen"] .badge.green,html[data-map="ashen"] .badge.orange{--bgc:#c9a56d;color:#f5eedf;background:rgba(196,159,92,.10);}
html[data-map="ashen"] .res-strip b.strip-diff.normal{color:#e8e0cf;text-shadow:none;}
html[data-map="ashen"] .res-strip b.strip-diff.hard{color:#ffcf75;text-shadow:0 0 9px rgba(255,207,117,.35);}
html[data-map="ashen"] .res-strip b.strip-diff.nightmare{color:#e0b8a8;text-shadow:0 0 9px rgba(196,159,92,.3);}
html[data-map="ashen"] .rmp-btn:hover{border-color:var(--gold);color:#fff5de;}
html[data-map="ashen"] .rmp-btn.active{border-color:var(--gold);color:#120b07;background:var(--gold);box-shadow:0 0 12px rgba(255,207,117,.22);}
html[data-map="ashen"] .rmp-btn.diff-btn.hard.active{border-color:var(--gold);color:#120b07;background:linear-gradient(90deg,#9a302b,#c97832);box-shadow:0 0 14px rgba(255,207,117,.25);}
html[data-map="ashen"] .rmp-btn.diff-btn.nightmare.active{border-color:#c48882;color:#fff5de;background:linear-gradient(90deg,#6e2420,#a1342c);box-shadow:0 0 14px rgba(161,52,44,.3);}
html[data-map="ashen"] .res-ach-box{border-color:rgba(196,159,92,.4);border-left-color:var(--gold);background:linear-gradient(135deg,rgba(20,18,16,.65),rgba(7,10,15,.55));}
html[data-map="ashen"] .res-ach-item{border-left-color:var(--rc,#c9a56d);}
html[data-map="ashen"] .res-ach-equip{border-color:rgba(196,159,92,.55);background:linear-gradient(100deg,rgba(196,159,92,.20),rgba(161,52,44,.12));color:#ffe3a8;}
html[data-map="ashen"] .res-ach-equip:hover{background:linear-gradient(100deg,#ffcf75,#c97832);color:#120b07;}
html[data-map="ashen"] .spark{background:#ffcf75 !important;box-shadow:0 0 8px rgba(255,207,117,.6) !important;}
html[data-map="ashen"] .shard{background:#dfc28c !important;box-shadow:0 0 10px rgba(255,207,117,.4) !important;}
html[data-map="ashen"] .rarity-default{--rc:#9a9386;--rc2:#d8d0c0;}
html[data-map="ashen"] .rarity-common{--rc:#b7d2f2;--rc2:#e8e0cf;}
html[data-map="ashen"] .rarity-epic{--rc:#dfc28c;--rc2:#fff5de;}
html[data-map="ashen"] .rarity-legendary{--rc:#ffcf75;--rc2:#fff5de;}
html[data-map="ashen"] .rarity-mythic{--rc:#c97832;--rc2:#ffcf75;}
html[data-map="ashen"] .wd-rarity.rarity-mythic{border-color:transparent;background:linear-gradient(90deg,#9a302b 0%,#c97832 55%,#ffcf75 100%);color:#120b07;box-shadow:0 0 12px rgba(196,159,92,.35);}
html[data-map="ashen"] .ach-toast{border:1px solid rgba(196,159,92,.55);border-left:3px solid var(--gold);background:linear-gradient(145deg,rgba(13,18,27,.97),rgba(7,10,15,.95));box-shadow:0 14px 34px rgba(0,0,0,.6),0 0 20px rgba(255,207,117,.12);}
html[data-map="ashen"] .ach-toast::after{background:linear-gradient(90deg,rgba(196,159,92,.10),transparent);}
html[data-map="ashen"] .ach-toast-kicker{color:#e8e0cf;}
html[data-map="ashen"] .ach-toast-kicker b{color:#ffe3a8;border-color:rgba(196,159,92,.55);background:rgba(255,207,117,.06);}
html[data-map="ashen"] .ach-toast-title{color:#fff5de;text-shadow:0 0 12px rgba(255,207,117,.3),0 2px 6px rgba(0,0,0,.8);}
html[data-map="ashen"] .ach-toast-desc{color:#b8b3a8;}
html[data-map="ashen"] .ach-toast .wd-swatch,html[data-map="ashen"] .res-ach-reward .wd-swatch{background:radial-gradient(circle at 32% 30%,#fff5de,var(--gold) 72%) !important;box-shadow:0 0 8px rgba(255,207,117,.5),inset 0 0 3px rgba(0,0,0,.4) !important;border-color:rgba(196,159,92,.55) !important;}
@keyframes ashenCandle{0%,100%{opacity:.94;filter:drop-shadow(0 0 20px rgba(255,207,117,.32)) drop-shadow(0 4px 0 rgba(6,9,15,.65));}50%{opacity:1;filter:drop-shadow(0 0 30px rgba(255,207,117,.48)) drop-shadow(0 4px 0 rgba(6,9,15,.65));}}
@keyframes ashenGradeIn{0%{opacity:0;transform:translate(-50%,-50%) scale(1.5);filter:blur(8px) drop-shadow(0 0 40px var(--glow));}100%{opacity:1;transform:translate(-50%,-50%) scale(1);filter:drop-shadow(0 6px 0 rgba(6,9,15,.82)) drop-shadow(0 0 34px var(--glow));}}
`,
};

const ASH_COPY = {
  pageTitle: '烬殿 ASHEN SANCTUM — 沉没圣殿摩托决战',
  eyebrowMain: '烬殿 // ASHEN SANCTUM // 沉没圣殿',
  eyebrowTag: '沉没圣殿 · 金蚀月夜',
  recordLabel: '烬殿最佳纪录',
  kickerMain: '潮水漫过圣坛，烛火还没有熄',
  kickerEm: '穿过灰烬，把名字刻进玫瑰窗',
  subHtml: '<span>潮淹前庭</span><i>◆</i><span>圣灰之座</span>',
  blurbHtml: '<b>烬殿</b>的钟声沉在水底，守护圣像低垂着头，玫瑰窗还留着一盏不肯灭的金光。碾过 10.8 公里淹没圣殿，在雨、月蚀与风暴里，把名字刻进圣灰之座的最后一扇窗。',
  feats: [
    { b: '10.8 KM', s: '沉没圣殿中轴' },
    { b: '7 区 · 7 段', s: '潮淹前庭 → 圣灰之座' },
    { b: '12 名灰袍恶徒', s: '圣灰典狱长在终点等你' },
    { b: '冷月 × 金蚀', s: '雨幕 · 玫瑰窗 · 沉没圣殿' },
  ],
  marquee: ['潮水漫过圣坛', '烛火还没有熄', '玫瑰窗亮着最后一夜', '潮淹前庭 · 圣灰之座', '把名字刻进灰烬'],
  startLabel: '驶入烬殿',
  countdownTopHtml: 'ASHEN SANCTUM // 沉没圣殿 <span>ROUND 01 · 潮淹前庭</span>',
  finishTopHtml: 'FINISH LINE // 圣灰之座',
  resTitleHtml: 'ASHEN SANCTUM // 终局裁定',
  resTag: 'FINAL VERDICT · 烛火未熄',
  resMetaHtml: '烬殿 · 10.8 KM · 圣灰之座',
  ringText: 'ASHEN SANCTUM ✦ 烬殿评级 ✦ OFFICIAL VERDICT ✦ 沉没圣殿认证 ✦ ',
};

// ---------------------------------------------------------------------------
// Districts / sectors / grades
// ---------------------------------------------------------------------------
const ASH_DISTRICTS = [
  {
    key: 'forecourt', name: '潮淹前庭', en: 'FLOODED FORECOURT', start: 0, end: 1400, index: '01',
    tagline: '月雾冷银 · 镜水映殿', brief: '潮水没过石板栈桥，火盆在水面摇晃。远处大教堂立面露出玫瑰窗，第一尊持剑守护圣像立在雾里。',
    a: [0.14, 0.22, 0.34], b: [0.42, 0.54, 0.72], fog: [0.018, 0.028, 0.044],
    hexA: '#7e9cc4', hexB: '#b7d2f2', accent: [0.72, 0.82, 0.95],
  },
  {
    key: 'cloister', name: '垂藤回廊', en: 'IVY CLOISTER', start: 1400, end: 2900, index: '02',
    tagline: '银雨湿苔 · 尖拱连绵', brief: '连续尖拱回廊夹着赛道，断柱与垂苔在雨里滴答。暖光只留在火盆和回廊深处的远窗里。',
    a: [0.14, 0.26, 0.32], b: [0.26, 0.40, 0.34], fog: [0.016, 0.028, 0.036],
    hexA: '#6694a2', hexB: '#8fb08c', accent: [0.55, 0.74, 0.66],
  },
  {
    key: 'headless', name: '断首巡道', en: 'HEADLESS WAY', start: 2900, end: 4400, index: '03',
    tagline: '无首圣像 · 酒红旗阵', brief: '左右守护圣像依次退成残像，半沉巨首倒卧水边，酒红旗阵在风里撕出缺口。',
    a: [0.18, 0.24, 0.32], b: [0.42, 0.32, 0.34], fog: [0.018, 0.026, 0.040],
    hexA: '#8a98b0', hexB: '#b08e8e', accent: [0.68, 0.62, 0.68],
  },
  {
    key: 'nave', name: '沉钟中殿', en: 'DROWNED NAVE', start: 4400, end: 6000, index: '04',
    tagline: '巨门洞穿 · 束柱钟环', brief: '穿过带玫瑰窗的巨门进入中殿。束柱列、悬吊烛环、湿石板地镜、蓝与酒红柳叶窗，破顶漏下雨与冷光。',
    a: [0.30, 0.24, 0.22], b: [0.16, 0.26, 0.42], fog: [0.022, 0.024, 0.034],
    hexA: '#b08b74', hexB: '#5c86b0', accent: [0.72, 0.62, 0.50],
  },
  {
    key: 'eclipse', name: '金蚀祭坛', en: 'ALTAR OF ECLIPSE', start: 6000, end: 7600, index: '05',
    tagline: '金蚀月环 · 巨翼圣像', brief: '高坛上圣奥蕾莉亚展开巨翼，巨剑与光环浸在琥珀金光里。恩典之根与金色指引线横贯路肩。',
    a: [0.34, 0.22, 0.18], b: [0.78, 0.44, 0.20], fog: [0.036, 0.026, 0.022],
    hexA: '#c98a5c', hexB: '#ffb44a', accent: [1.0, 0.68, 0.32],
  },
  {
    key: 'breach', name: '裂穹拱顶', en: 'SKYBREACH VAULT', start: 7600, end: 9200, index: '06',
    tagline: '风暴断顶 · 倾斜钟楼', brief: '穹顶被撕开，断拱与悬空横梁裸露在深蓝黑风暴里。倾斜钟楼立在地平线上，冷月光柱扫过残窗。',
    a: [0.10, 0.16, 0.24], b: [0.26, 0.36, 0.50], fog: [0.012, 0.018, 0.028],
    hexA: '#486480', hexB: '#8aa6c0', accent: [0.38, 0.52, 0.72],
  },
  {
    key: 'sanctum', name: '圣灰之座', en: 'SANCTUM OF ASH', start: 9200, end: 10800, index: '07',
    tagline: '后殿收束 · 金烬终门', brief: '半圆后殿列柱向终局巨门收束，玫瑰窗悬在门顶，金焰余烬飘散。留出的仪式空场尽头，圣灰典狱长在等你。',
    a: [0.22, 0.19, 0.26], b: [0.82, 0.50, 0.24], fog: [0.028, 0.022, 0.026],
    hexA: '#9a7a94', hexB: '#ffbb5a', accent: [1.0, 0.74, 0.42],
  },
];

const ASH_SECTORS = [1380, 2850, 4350, 5950, 7550, 9150, 10350];

const ASH_GRADES = [
  { g: 'D', min: 0, title: '灰袍侍从', sub: '你只是路过圣殿，烛火都懒得为你晃一下。' },
  { g: 'C', min: 48, title: '点灯人', sub: '至少你从潮淹前庭活着摸进了回廊。' },
  { g: 'B', min: 92, title: '巡道者', sub: '断首圣像看了你一眼，雨也给你让了一步。' },
  { g: 'A', min: 136, title: '守殿骑士', sub: '中殿的钟为你响了半声，回声追着你跑。' },
  { g: 'S', min: 180, title: '金蚀行者', sub: '月蚀把整座祭坛镀成琥珀色，你在光里冲了出来。' },
  { g: 'SS', min: 220, title: '银雨裁决', sub: '裂穹的风暴没能合上你，圣灰典狱长退了一步。' },
  { g: 'SSS', min: 258, title: '圣灰传说', sub: '传说不会熄灭。下一夜，整座烬殿还会为你点灯。' },
];

// ---------------------------------------------------------------------------
// Attacks / roster
// ---------------------------------------------------------------------------
const ASH_ATTACK_DEFS = {
  jab: { kind: 'punch', windup: 0.32, dur: 0.64, range: 2.65, cooldown: 1.0, label: '银烛短拳', hits: [{ dmg: 6.5, kb: 2.3 }], color: [0.60, 0.72, 0.88] },
  haymaker: { kind: 'punch', windup: 0.60, dur: 1.02, range: 2.8, cooldown: 1.9, label: '烛台重击', hits: [{ dmg: 13.5, kb: 7.2 }], color: [1.0, 0.68, 0.30] },
  combo: { kind: 'punch', windup: 0.37, dur: 0.98, range: 2.68, cooldown: 1.85, label: '藤蔓连打', hits: [{ dmg: 6.4, kb: 2.2 }, { dmg: 7.5, kb: 3.9 }], hitGap: 0.26, color: [0.55, 0.70, 0.42] },
  shove: { kind: 'ram', windup: 0.29, dur: 0.66, range: 2.4, cooldown: 1.55, label: '石屑推撞', hits: [{ dmg: 6.4, kb: 2.7 }], push: 9.5, color: [0.60, 0.62, 0.60] },
  kick: { kind: 'kick', windup: 0.48, dur: 0.93, range: 2.92, cooldown: 1.95, label: '灰袍扫腿', hits: [{ dmg: 11.5, kb: 7.7 }], color: [0.60, 0.72, 0.88] },
  kickCombo: { kind: 'kick', windup: 0.45, dur: 1.06, range: 2.96, cooldown: 2.05, label: '无面连踢', hits: [{ dmg: 8.5, kb: 5.2 }, { dmg: 10.5, kb: 8.8 }], hitGap: 0.29, color: [0.55, 0.62, 0.72] },
  pipe: { kind: 'weapon', windup: 0.64, dur: 1.22, range: 3.68, cooldown: 2.65, label: '烛台横扫', hits: [{ dmg: 15.5, kb: 8.2 }], weaponArc: true, color: [1.0, 0.72, 0.34] },
  chain: { kind: 'weapon', windup: 0.56, dur: 1.12, range: 4.05, cooldown: 2.45, label: '钟绳绞杀', hits: [{ dmg: 17.5, kb: 8.2 }], weaponArc: true, color: [0.75, 0.58, 0.32] },
  slam: { kind: 'slam', windup: 0.80, dur: 1.42, range: 3.35, cooldown: 3.3, label: '铜烛台压顶', hits: [{ dmg: 21.5, kb: 11.2 }], weaponArc: true, color: [0.92, 0.64, 0.28] },
  ramCharge: { kind: 'ram', windup: 0.41, dur: 0.88, range: 3.25, cooldown: 2.75, label: '银雨冲撞', hits: [{ dmg: 12.5, kb: 5.2 }], push: 12.5, lunge: true, color: [0.78, 0.86, 0.95] },
  bossSweep: { kind: 'boss', windup: 0.69, dur: 1.23, range: 4.55, cooldown: 2.95, label: '圣灰·裁决', hits: [{ dmg: 22.5, kb: 11.2 }], weaponArc: true, color: [1.0, 0.74, 0.34] },
  bossRush: { kind: 'boss', windup: 0.54, dur: 1.08, range: 4.35, cooldown: 2.55, label: '圣灰·裂穹', hits: [{ dmg: 18.5, kb: 9.2 }], lunge: true, weaponArc: true, color: [0.46, 0.18, 0.16] },
  bossFury: { kind: 'boss', windup: 0.9, dur: 1.58, range: 4.95, cooldown: 4.1, label: '圣灰·万烛灭', hits: [{ dmg: 28.5, kb: 13.2 }], weaponArc: true, hyper: true, color: [1.0, 0.70, 0.35] },
};

const ASH_STYLE_POOLS = {
  punch: ['jab', 'haymaker', 'combo'],
  kick: ['kick', 'kickCombo', 'shove'],
  kickCombo: ['kickCombo', 'kick', 'shove'],
  combo: ['jab', 'kick', 'haymaker'],
  brawler: ['jab', 'haymaker', 'shove'],
  pipe: ['pipe', 'slam'],
  chain: ['chain', 'pipe'],
  slam: ['slam', 'pipe'],
  lunge: ['kick', 'shove', 'combo'],
  ram: ['ramCharge', 'shove', 'haymaker'],
  boss: ['bossSweep', 'bossRush', 'bossFury'],
};

const ASH_ROSTER = [
  {
    name: '灰袍', title: '见习侍僧', tier: 0, style: 'kick', weapon: null,
    speedMax: 45.2, healthMax: 62, aggr: 0.42, dmg: 0.82, block: 0.04, preferSide: -1, startZ: 23, startLat: -1.8,
    pal: { primary: [0.10, 0.13, 0.18], accent: [0.60, 0.72, 0.88], visor: [0.78, 0.88, 1.0], suit: [0.04, 0.05, 0.07], scarf2: [0.22, 0.08, 0.08] },
  },
  {
    name: '残烛', title: '点灯童', tier: 0, style: 'punch', weapon: null,
    speedMax: 46.2, healthMax: 66, aggr: 0.45, dmg: 0.86, block: 0.05, preferSide: 1, startZ: 25.5, startLat: 5.4,
    pal: { primary: [0.16, 0.12, 0.08], accent: [1.0, 0.68, 0.30], visor: [1.0, 0.78, 0.42], suit: [0.05, 0.045, 0.04], scarf2: [0.28, 0.10, 0.10] },
  },
  {
    name: '苔痕', title: '回廊园丁', tier: 0, style: 'combo', weapon: null,
    speedMax: 47.2, healthMax: 70, aggr: 0.48, dmg: 0.90, block: 0.06, preferSide: -1, startZ: 28, startLat: -5.4,
    pal: { primary: [0.08, 0.13, 0.09], accent: [0.55, 0.70, 0.42], visor: [0.65, 0.85, 0.50], suit: [0.04, 0.055, 0.045], scarf2: [0.12, 0.22, 0.16] },
  },
  {
    name: '石屑', title: '采石坊学徒', tier: 0, style: 'brawler', weapon: null,
    speedMax: 48.0, healthMax: 76, aggr: 0.50, dmg: 0.92, block: 0.07, preferSide: 1, startZ: 30.5, startLat: 1.8,
    pal: { primary: [0.18, 0.18, 0.17], accent: [0.60, 0.62, 0.60], visor: [0.85, 0.88, 0.90], suit: [0.05, 0.05, 0.05], scarf2: [0.35, 0.30, 0.20] },
  },
  {
    name: '提灯', title: '巡夜人', tier: 1, style: 'pipe', weapon: 'pipe',
    speedMax: 49.2, healthMax: 86, aggr: 0.54, dmg: 0.96, block: 0.10, preferSide: -1, startZ: 35, startLat: -5.4,
    pal: { primary: [0.12, 0.11, 0.10], accent: [1.0, 0.72, 0.34], visor: [1.0, 0.82, 0.45], suit: [0.04, 0.04, 0.035], scarf2: [0.36, 0.12, 0.10] },
  },
  {
    name: '钟绳', title: '敲钟手', tier: 1, style: 'chain', weapon: 'chain',
    speedMax: 50.2, healthMax: 94, aggr: 0.58, dmg: 1.00, block: 0.11, preferSide: 1, startZ: 37.5, startLat: 5.4,
    pal: { primary: [0.14, 0.10, 0.08], accent: [0.75, 0.58, 0.32], visor: [0.90, 0.72, 0.42], suit: [0.04, 0.035, 0.03], scarf2: [0.25, 0.12, 0.09] },
  },
  {
    name: '断首', title: '无面骑士', tier: 1, style: 'kickCombo', weapon: null,
    speedMax: 51.2, healthMax: 104, aggr: 0.62, dmg: 1.04, block: 0.13, preferSide: -1, startZ: 41, startLat: -1.8,
    pal: { primary: [0.13, 0.15, 0.19], accent: [0.55, 0.62, 0.72], visor: [0.72, 0.80, 0.90], suit: [0.035, 0.04, 0.05], scarf2: [0.30, 0.08, 0.08] },
  },
  {
    name: '铁烛台', title: '执灯力士', tier: 1, style: 'slam', weapon: 'pipe',
    speedMax: 52.0, healthMax: 114, aggr: 0.66, dmg: 1.08, block: 0.15, preferSide: 1, startZ: 43.5, startLat: 1.8,
    pal: { primary: [0.10, 0.10, 0.11], accent: [0.92, 0.64, 0.28], visor: [1.0, 0.76, 0.40], suit: [0.04, 0.04, 0.045], scarf2: [0.20, 0.10, 0.08] },
  },
  {
    name: '石像鬼', title: '廊桥猎手', tier: 2, style: 'lunge', weapon: null,
    speedMax: 53.2, healthMax: 128, aggr: 0.70, dmg: 1.12, block: 0.18, preferSide: -1, startZ: 47.5, startLat: -5.4,
    pal: { primary: [0.12, 0.14, 0.16], accent: [0.48, 0.60, 0.72], visor: [0.66, 0.80, 0.94], suit: [0.035, 0.04, 0.05], scarf2: [0.16, 0.20, 0.28] },
  },
  {
    name: '裂穹', title: '破顶狂徒', tier: 2, style: 'chain', weapon: 'chain',
    speedMax: 54.2, healthMax: 138, aggr: 0.74, dmg: 1.16, block: 0.20, preferSide: 1, startZ: 50, startLat: 5.4,
    pal: { primary: [0.06, 0.09, 0.14], accent: [0.68, 0.80, 0.95], visor: [0.78, 0.90, 1.0], suit: [0.025, 0.035, 0.05], scarf2: [0.12, 0.16, 0.26] },
  },
  {
    name: '银雨', title: '圣殿裁决者', tier: 3, style: 'ram', weapon: null,
    speedMax: 55.4, healthMax: 156, aggr: 0.80, dmg: 1.22, block: 0.24, preferSide: -1, startZ: 54, startLat: -1.8,
    pal: { primary: [0.16, 0.18, 0.22], accent: [0.78, 0.86, 0.95], visor: [0.85, 0.93, 1.0], suit: [0.04, 0.045, 0.06], scarf2: [0.36, 0.10, 0.10] },
  },
  {
    name: '灰烬', title: '圣灰典狱长', tier: 4, style: 'boss', weapon: 'blade',
    speedMax: 56.6, healthMax: 188, aggr: 0.94, dmg: 1.32, block: 0.34, preferSide: 1, startZ: 58, startLat: 1.8, boss: true,
    pal: { primary: [0.04, 0.055, 0.075], accent: [1.0, 0.74, 0.34], visor: [1.0, 0.84, 0.46], suit: [0.02, 0.025, 0.035], scarf2: [0.40, 0.07, 0.06], spikes: true, boss: true },
  },
];

const ASH_DIALOGUE = {
  angry: [
    '放肆！谁准你把灰袍骑进烬殿前庭的？',
    '潮淹前庭的烛火还没灭，你的车灯倒先晃到我了！',
    '站住！玫瑰窗下不是你撒野的地方！',
    '再踩一脚油门，圣灰典狱长可不会替你收尸。',
  ],
  fierce: [
    '银雨还没把我浇透，你休想从我身边过去！',
    '断首巡道的石像都看着呢，这一撞我绝不退！',
    '金蚀的祭坛已经亮了，我们就在光里分个高下！',
    '钟绳绷紧了——下一鞭就落在你的车尾！',
  ],
  taunt: [
    '就这点速度，也配去敲圣灰之座的门？',
    '你的尾灯晃得玫瑰窗都嫌刺眼。',
    '回廊这么窄，你这种车技还是回去点灯吧。',
    '别急，圣灰典狱长正在终点门前替你留位置呢。',
  ],
  boss: [
    '灰袍们听令——把前头那辆不洁的铁骑围死在沉钟中殿！',
    '谁敢越我圣灰典狱长一步，就让他留在裂穹的风暴里！',
    '今夜烬殿的每一根烛，都为埋葬你而点。',
    '把玫瑰窗关紧，别让这家伙的血溅上圣坛！',
  ],
  reply: [
    '遵命！典狱长的金令一下，我们立刻封路！',
    '来了来了！烬殿的灰袍全听您号令！',
    '交给我们吧，他连前庭的石板都骑不出去！',
    '让开让开！圣灰典狱长的人到了！',
  ],
};
AI_DIALOGUE.ashen = ASH_DIALOGUE;

// ---------------------------------------------------------------------------
// Sky / atmosphere / music / geometry / objects
// ---------------------------------------------------------------------------
// Two endpoints blended by the engine's skyMix:
//   A (Moonlit Vigil / Storm): horA/glowA/cloudLitA cold side at skyMix 0
//   B (Golden Eclipse): horB/glowB/cloudLitB + warm zen/moon used as skyMix -> 1
// skyMix=[.08,.24,.38,.42,.92,.22,.74] thus walks cold -> warm altar (.92) -> storm -> warm sanctum.
const ASH_SKY = {
  zen: [0.060, 0.036, 0.055],
  horA: [0.16, 0.22, 0.32],
  horB: [0.58, 0.34, 0.20],
  glowA: [0.42, 0.32, 0.20],
  glowB: [1.0, 0.76, 0.44],
  cloudDark: [0.06, 0.04, 0.055],
  cloudLitA: [0.28, 0.34, 0.44],
  cloudLitB: [0.84, 0.54, 0.30],
  moon: [1.0, 0.82, 0.56],
  moonHalo: [0.70, 0.46, 0.26],
};

const ASH_ATMOSPHERE = {
  skyMix: [0.08, 0.24, 0.38, 0.42, 0.92, 0.22, 0.74],
  fogBase: 0.0024,
  fogTunnel: 0,
  tunnelDry: 0.93,
  rain: 1.1,
  rainColor: [0.58, 0.68, 0.82],
};

const ASH_MUSIC = {
  bpm: { title: 92, race: 124, finish: 84, results: 104 },
  chords: [
    { root: 38, notes: [50, 57, 62, 65] },
    { root: 34, notes: [46, 53, 58, 62] },
    { root: 41, notes: [53, 60, 65, 69] },
    { root: 43, notes: [55, 62, 67, 70] },
  ],
  bass: [0, 0, 0, 7, 0, 0, 12, 0, 0, 0, 7, 0, 0, 12, 7, 0],
  arp: [0, 7, 12, 19, 12, 7, 12, 24, 0, 7, 12, 19, 15, 12, 7, 12],
  lead: [74, 77, 81, 84],
};

function ashSmoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const ASH_GEOMETRY = {
  tunnel: 0,
  bankMax: 0.065,
  centerX: (z) => 26 * Math.sin(z * 0.0038 + 0.4) + 10 * Math.sin(z * 0.0082 + 1.9) + 3.5 * Math.sin(z * 0.015 + 0.8),
  centerXd: (z) => 26 * 0.0038 * Math.cos(z * 0.0038 + 0.4) + 10 * 0.0082 * Math.cos(z * 0.0082 + 1.9) + 3.5 * 0.015 * Math.cos(z * 0.015 + 0.8),
  centerXdd: (z) => -26 * 0.0038 * 0.0038 * Math.sin(z * 0.0038 + 0.4) - 10 * 0.0082 * 0.0082 * Math.sin(z * 0.0082 + 1.9) - 3.5 * 0.015 * 0.015 * Math.sin(z * 0.015 + 0.8),
  elev: (z) => 2.0 + 1.2 * Math.sin(z * 0.0022 + 0.6) + 0.5 * Math.sin(z * 0.006 + 1.7) + 4.0 * ashSmoothstep(8800, 10800, z),
  elevD: (z) => 1.2 * 0.0022 * Math.cos(z * 0.0022 + 0.6) + 0.5 * 0.006 * Math.cos(z * 0.006 + 1.7) + (z > 8800 && z < 10800 ? 4.0 * 6 * ((z - 8800) / 2000) * (1 - (z - 8800) / 2000) / 2000 : 0),
};

const ASH_OBJECTS = {
  seed: 909001,
  length: 10800,
  trafficCount: 132,
  trafficStart: 140,
  trafficEndMargin: 190,
  trafficMix: [0.50, 0.35],
  trafficSpeeds: [[12, 20], [9, 14], [12, 20]],
  pickupStart: 240,
  pickupGap: [205, 265],
  pickupEndMargin: 160,
  pickupThreeChance: 0.62,
  // Exact §7.2 weights (sum 1.0); explicit lightning:0 suppresses the engine default 0.04
  // rare-spawn share so only the engine's guaranteed single lightning pickup appears.
  pickupWeights: { health: 0.24, nitro: 0.18, shield: 0.22, weapon: 0.14, ram: 0.10, emp: 0.12, lightning: 0 },
  hazardCount: 36,
  hazardStart: 330,
  hazardEndMargin: 230,
};

// ============================================================================
// World kit — all coordinates world-space; x = centerX(z) - side*lat
// ============================================================================
function ashGround(z, lat) { return roadY(z, lat); }
function ashSideX(z, side, lat) { return centerX(z) - side * lat; }

function ashArch(sideB, propsB, holoB, z, side, lat, span, height, stoneCol, glowCol, opts) {
  void sideB; void glowCol;
  opts = opts || {};
  const roadCx = centerX(z);
  const wantCx = roadCx - side * lat;
  const y0 = roadY(z, 0);
  // Supports must stay outside lat >= 10.5 m: column base half-width 1.2 => center >= 11.9 m.
  // Clamp both column centers to at least 11.9 m from the road centre, keeping clear opening >= 21 m.
  const leftX = Math.min(wantCx - span * 0.5, roadCx - 11.9);
  const rightX = Math.max(wantCx + span * 0.5, roadCx + 11.9);
  const cx = (leftX + rightX) * 0.5;
  const half = (rightX - leftX) * 0.5;
  const spring = y0 + height * 0.62;
  const apex = y0 + height;
  for (const sx of [-1, 1]) {
    const x = cx + sx * half;
    propsB.box(x, y0 + height * 0.31, z, 1.5, height * 0.62, 1.6, stoneCol, 0, 0);
    propsB.box(x, y0 + height * 0.04, z, 2.4, 0.8, 2.4, ASH_STONE_D, 0, 0);
    // outer buttress strip
    propsB.box(x + sx * 0.95, y0 + height * 0.34, z, 0.45, height * 0.56, 0.5, ASH_STONE_L, 0, 0);
  }
  // two-tier pointed arch ribs: outer ends spring from column tops, centre rises to apex
  const ribLen = Math.hypot(half, apex - spring) * 1.02;
  const ang = Math.atan2(apex - spring, half);
  for (const sx of [-1, 1]) {
    propsB.box(cx + sx * half * 0.5, (spring + apex) * 0.5, z, ribLen, 0.95, 1.25, stoneCol, 0, 0, 0, 0, -sx * ang);
    propsB.box(cx + sx * half * 0.36, spring + (apex - spring) * 0.36, z - 0.15, ribLen * 0.72, 0.55, 0.9, ASH_STONE_L, 0, 0, 0, 0, -sx * (ang + 0.1));
  }
  propsB.box(cx, apex + 0.25, z, 1.4, 1.4, 1.6, ASH_STONE_D, 0, 0, 0, 0, Math.PI / 4);
  // slim additive accent on the arch crown only; the opening stays fully clear
  if (opts.glow !== 0) {
    holoB.box(cx, y0 + height * 0.94, z + 0.4, Math.min(6, half * 0.5), 0.22, 0.02, ASH_HOLO_GOLD, 0.8, 0);
  }
}

function ashRoseWindow(sideB, propsB, holoB, x, y, z, radius, facing, warm) {
  void sideB;
  const axis = Math.abs(facing) > 1.2 ? 'x' : 'z';
  const base = [0.05, 0.06, 0.08];
  propsB.torus(x, y, z, radius, radius * 0.11, axis, ASH_STONE_L, 0, 0, 16, 5, TAU);
  propsB.torus(x, y, z, radius * 0.86, radius * 0.06, axis, ASH_BRASS, 0.05, 0.65, 16, 4, TAU);
  holoB.torus(x, y, z + (axis === 'z' ? 0.3 : 0), radius * 1.08, 0.18, axis, ASH_HOLO_GOLD, 1.0, 0, 8, 2, TAU);
  propsB.cylinder([x, y, z - 0.25], [x, y, z + 0.05], radius * 0.94, radius * 0.94, base, 0, 0, 16, false);
  const spokes = 12;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * TAU;
    const ca = Math.cos(a), sa = Math.sin(a);
    const col = i % 4 === 0 ? ASH_GLASS_WARM : (i % 4 === 2 ? (warm ? ASH_GLASS_ROSE : ASH_GLASS_TEAL) : (warm ? ASH_GLASS_ROSE : ASH_GLASS_COOL));
    if (axis === 'z') {
      propsB.box(x + ca * radius * 0.46, y + sa * radius * 0.46, z, radius * 0.54, Math.max(0.25, radius * 0.09), 0.2, col, warm ? 2.4 : 1.6, 0, 0, 0, a);
      propsB.box(x + ca * radius * 0.24, y + sa * radius * 0.24, z, radius * 0.2, radius * 0.2, 0.16, col, warm ? 2.2 : 1.5, 0, 0, 0, a);
    } else {
      propsB.box(x, y + sa * radius * 0.46, z + ca * radius * 0.46, 0.2, Math.max(0.25, radius * 0.09), radius * 0.54, col, warm ? 2.4 : 1.6, 0);
      propsB.box(x, y + sa * radius * 0.24, z + ca * radius * 0.24, 0.16, radius * 0.2, radius * 0.2, col, warm ? 2.2 : 1.5, 0);
    }
  }
  propsB.sphere(x, y, z, radius * 0.17, radius * 0.17, radius * 0.17, ASH_GLASS_ROSE, 3.0, 0, 10, 5);
}

function ashLancetWindow(propsB, holoB, x, y, z, w, h, facing, tone) {
  void facing;
  const glass = tone === 'cool' ? ASH_GLASS_COOL : ASH_GLASS_WINE;
  const emis = tone === 'cool' ? 1.5 : 1.3;
  propsB.box(x, y + h * 0.5, z, w + 0.5, h + 0.5, 0.35, ASH_STONE_D, 0, 0);
  propsB.box(x, y + h * 0.5, z + 0.2, w, h * 0.82, 0.12, glass, emis, 0);
  propsB.box(x, y + h * 0.94, z + 0.2, w * 0.55, h * 0.2, 0.12, glass, emis * 0.9, 0);
  propsB.tri([x - w * 0.42, y + h * 1.02, z + 0.22], [x + w * 0.42, y + h * 1.02, z + 0.22], [x, y + h * 1.28, z + 0.22], glass, emis * 0.85, 0);
  propsB.box(x, y + h * 0.5, z + 0.26, 0.16, h * 0.82, 0.24, ASH_STONE_D, 0, 0);
  propsB.box(x, y + h * 0.5, z + 0.26, w, 0.16, 0.24, ASH_STONE_D, 0, 0);
  if (holoB) holoB.box(x, y + h * 0.6, z + 0.45, w * 0.7, h * 0.8, 0.02, tone === 'cool' ? ASH_HOLO_COOL : ASH_HOLO_GOLD, 0.7, 0);
}

function ashGuardian(sideB, propsB, holoB, z, side, lat, height, variant, accent, glow) {
  void sideB;
  const x = ashSideX(z, side, lat);
  const y0 = roadY(z, side * lat);
  const plinthH = Math.min(8, Math.max(4, height * 0.22));
  const figureH = height;
  const yb = y0 + plinthH;
  // stepped plinth with drape rings
  propsB.cylinder([x, y0 - 1.5, z], [x, y0 + plinthH * 0.28, z], height * 0.16, height * 0.14, ASH_STONE_D, 0, 0, 10);
  propsB.cylinder([x, y0 + plinthH * 0.28, z], [x, y0 + plinthH * 0.62, z], height * 0.13, height * 0.1, ASH_STONE, 0, 0, 10);
  propsB.cylinder([x, y0 + plinthH * 0.62, z], [x, y0 + plinthH, z], height * 0.09, height * 0.075, ASH_STONE_L, 0, 0, 10);
  // robe body (stacked cones)
  const tilt = variant === 'tilted' ? 0.14 : 0;
  const cx = x + side * (tilt ? -height * 0.08 : 0);
  propsB.cylinder([cx, yb, z], [cx, yb + figureH * 0.34, z], height * 0.1, height * 0.075, ASH_STONE, 0, 0, 9);
  propsB.cylinder([cx, yb + figureH * 0.34, z], [cx, yb + figureH * 0.56, z], height * 0.075, height * 0.06, ASH_STONE_L, 0, 0, 9);
  propsB.box(cx, yb + figureH * 0.66, z, height * 0.24, figureH * 0.16, height * 0.18, ASH_STONE, 0, 0);
  propsB.box(cx, yb + figureH * 0.82, z, height * 0.19, figureH * 0.12, height * 0.13, ASH_STONE_D, 0, 0);
  // arms
  const armX = height * 0.13;
  for (const sx of [-1, 1]) {
    if (variant === 'armless' && sx === side) continue;
    propsB.cylinder([cx + sx * armX, yb + figureH * 0.72, z], [cx + sx * armX * 1.1, yb + figureH * 0.42, z], height * 0.035, height * 0.028, ASH_STONE, 0, 0, 7);
  }
  // hood / head
  if (variant !== 'headless') {
    propsB.sphere(cx, yb + figureH * 0.91, z, height * 0.055, height * 0.07, height * 0.055, ASH_STONE_L, 0, 0, 10, 5);
    propsB.box(cx, yb + figureH * 0.9, z - height * 0.05, height * 0.07, height * 0.09, 0.2, [0.015, 0.018, 0.025], 0, 0);
  } else {
    propsB.box(cx, yb + figureH * 0.9, z, height * 0.09, 0.4, height * 0.09, ASH_CRIMSON_HI, 0, 0);
  }
  // great sword (complete / tilted) planted in front
  if (variant === 'complete' || variant === 'tilted') {
    const sw = height * 0.055;
    propsB.box(cx - side * height * 0.08, yb + figureH * 0.55, z - height * 0.12, sw, figureH * 0.62, 0.35, ASH_STEEL, 0.02, 0.78);
    propsB.box(cx - side * height * 0.08, yb + figureH * 0.88, z - height * 0.12, sw * 2.6, 0.4, 0.45, ASH_BRASS, 0.05, 0.65);
    propsB.box(cx - side * height * 0.08, yb + figureH * 0.2, z - height * 0.12, sw * 1.5, 0.6, 0.4, ASH_STONE_D, 0, 0);
  }
  if (variant === 'complete' && holoB) {
    propsB.torus(x, yb + figureH * 1.04, z, height * 0.13, 0.32, 'z', ASH_BRASS, 0.2, 0.65, 18, 4, TAU);
    holoB.torus(x, yb + figureH * 1.04, z + 0.12, height * 0.145, 0.22, 'z', ASH_HOLO_GOLD, 1.1, 0, 12, 2, TAU);
  }
  if (glow && holoB) holoB.box(x, yb + figureH * 0.88, z, height * 0.18, height * 0.12, 0.03, accent, 0.45, 0);
}

function ashAurelia(sideB, propsB, holoB, x, y, z, height, facing, accent) {
  void sideB; void facing;
  const H = height;
  // pedestal
  propsB.cylinder([x, y - 2, z], [x, y + H * 0.16, z], H * 0.2, H * 0.15, ASH_STONE_D, 0, 0, 12);
  propsB.cylinder([x, y + H * 0.16, z], [x, y + H * 0.24, z], H * 0.14, H * 0.11, ASH_STONE, 0, 0, 12);
  const yb = y + H * 0.24;
  // figure
  propsB.cylinder([x, yb, z], [x, yb + H * 0.4, z], H * 0.09, H * 0.07, ASH_STONE_L, 0, 0, 10);
  propsB.cylinder([x, yb + H * 0.4, z], [x, yb + H * 0.58, z], H * 0.07, H * 0.055, ASH_STONE, 0, 0, 10);
  propsB.box(x, yb + H * 0.66, z, H * 0.22, H * 0.14, H * 0.17, ASH_STONE_L, 0, 0);
  propsB.sphere(x, yb + H * 0.82, z, H * 0.052, H * 0.066, H * 0.052, ASH_STONE_L, 0, 0, 10, 5);
  // wings: 2 fans of stepped plates
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const len = H * (0.44 - k * 0.07);
      const wy = yb + H * (0.62 + k * 0.06);
      propsB.box(x + sx * (H * 0.13 + k * H * 0.09), wy, z + k * 0.2, len, H * 0.075, 0.45, k % 2 ? ASH_STONE : ASH_STONE_L, 0, 0, 0, 0, sx * (0.35 + k * 0.16));
      if (k === 0) holoB.box(x + sx * (H * 0.2 + k * H * 0.09), wy + H * 0.02, z + 0.35, len * 0.7, H * 0.02, 0.02, ASH_HOLO_GOLD, 0.8, 0);
    }
  }
  // great sword
  propsB.box(x, yb + H * 0.5, z - H * 0.1, H * 0.05, H * 0.7, 0.4, ASH_STEEL, 0.02, 0.78);
  propsB.box(x, yb + H * 0.84, z - H * 0.1, H * 0.15, 0.5, 0.5, ASH_BRASS, 0.05, 0.65);
  // large halo
  propsB.torus(x, yb + H * 0.98, z, H * 0.2, 0.45, 'z', ASH_BRASS, 0.25, 0.65, 20, 4, TAU);
  holoB.torus(x, yb + H * 0.98, z + 0.15, H * 0.23, 0.3, 'z', ASH_HOLO_GOLD, 1.3, 0, 8, 2, TAU);
  holoB.box(x, yb + H * 0.86, z, H * 0.22, H * 0.16, 0.03, accent, 0.6, 0);
}

function ashFallHead(sideB, propsB, holoB, z, side, lat, length, accent) {
  void sideB;
  const x = ashSideX(z, side, lat);
  const y0 = roadY(z, side * lat) - length * 0.15;
  propsB.sphere(x, y0 + length * 0.3, z, length * 0.36, length * 0.34, length * 0.42, ASH_STONE, 0, 0, 12, 6);
  propsB.box(x, y0 + length * 0.12, z - length * 0.22, length * 0.52, length * 0.22, length * 0.34, ASH_STONE_D, 0, 0, 0.15, 0, 0);
  propsB.box(x, y0 + length * 0.34, z - length * 0.4, length * 0.1, length * 0.24, length * 0.16, ASH_STONE_L, 0, 0);
  for (const sx of [-1, 1]) propsB.box(x + sx * length * 0.23, y0 + length * 0.42, z - length * 0.26, length * 0.15, length * 0.1, length * 0.18, ASH_STONE, 0, 0);
  propsB.box(x, y0 + length * 0.45, z - length * 0.34, length * 0.36, length * 0.06, 0.3, [0.02, 0.025, 0.035], 0, 0);
  if (holoB) holoB.box(x, y0 + length * 0.46, z, length * 0.3, length * 0.14, 0.03, accent, 0.35, 0);
}

function ashBrazier(propsB, holoB, x, y, z, height, warm, scale) {
  scale = scale || 1;
  const H = height || 3.2;
  propsB.cylinder([x, y, z], [x, y + H * 0.55, z], 0.34 * scale, 0.22 * scale, ASH_IRON, 0, 0.72, 8);
  propsB.cylinder([x, y + H * 0.55, z], [x, y + H * 0.66, z], 0.26 * scale, 0.72 * scale, ASH_IRON, 0, 0.72, 10);
  propsB.cylinder([x, y + H * 0.66, z], [x, y + H * 0.76, z], 0.68 * scale, 0.42 * scale, [0.22, 0.11, 0.06], 0.9, 0, 9);
  propsB.cylinder([x, y + H * 0.76, z], [x, y + H * 0.94, z], 0.34 * scale, 0.08 * scale, ASH_FLAME, 2.8, 0, 7);
  propsB.cylinder([x, y + H * 0.76, z], [x, y + H * 0.88, z], 0.2 * scale, 0.05 * scale, ASH_FLAME_CORE, 3.0, 0, 6);
  if (holoB) holoB.box(x, y + H * 0.95, z, 1.0 * scale, H * 0.9, 0.04, warm || ASH_HOLO_GOLD, 0.8, 0);
}

function ashChandelier(propsB, holoB, x, y, z, radius) {
  propsB.torus(x, y, z, radius, 0.16, 'y', ASH_IRON, 0, 0.72, 16, 4, TAU);
  propsB.torus(x, y - 0.3, z, radius * 0.72, 0.1, 'y', ASH_BRASS, 0.05, 0.65, 14, 3, TAU);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU;
    propsB.cylinder([x + Math.cos(a) * radius * 0.7, y + 0.2, z + Math.sin(a) * radius * 0.7], [x + Math.cos(a) * radius * 0.25, y + 7, z + Math.sin(a) * radius * 0.25], 0.07, 0.07, ASH_IRON, 0, 0.7, 5);
  }
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * TAU;
    const cx = x + Math.cos(a) * radius, cz = z + Math.sin(a) * radius;
    propsB.box(cx, y + 0.32, cz, 0.2, 0.5, 0.2, ASH_GLASS_WARM, 1.9, 0);
    if (k % 2 === 0 && holoB) holoB.box(cx, y + 0.7, cz, 0.5, 0.5, 0.04, ASH_HOLO_GOLD, 0.9, 0);
  }
}

function ashBanner(propsB, holoB, x, y, z, facing, w, h, accent) {
  void facing;
  propsB.box(x, y + h * 0.5, z, w, h, 0.12, ASH_CRIMSON, 0, 0);
  propsB.box(x - w * 0.18, y + h * 0.5, z - 0.1, w * 0.32, h * 0.94, 0.2, ASH_CRIMSON_HI, 0, 0);
  propsB.box(x + w * 0.32, y + h * 0.55, z - 0.08, w * 0.22, h * 0.8, 0.18, [0.20, 0.05, 0.055], 0, 0);
  propsB.tri([x - w * 0.45, y, z], [x + w * 0.45, y, z], [x, y - h * 0.16, z], ASH_CRIMSON, 0, 0);
  propsB.box(x, y + h * 0.72, z - 0.16, w * 0.22, w * 0.22, 0.1, accent || ASH_BRASS, 0.5, 0.5);
  propsB.box(x, y + h * 1.02, z, w * 1.1, 0.18, 0.25, ASH_IRON, 0, 0.7);
  if (holoB) holoB.box(x, y + h * 0.65, z - 0.3, w * 0.5, h * 0.55, 0.02, ASH_HOLO_GOLD, 0.5, 0);
}

function ashIvy(sideB, propsB, x, y, z, w, h, rng) {
  void sideB;
  const n = Math.max(2, Math.round(h / 3));
  for (let k = 0; k < n; k++) {
    const yy = y + (k / n) * h;
    const ox = (rng() - 0.5) * w * 0.6;
    propsB.cylinder([x + ox * 0.4, yy + h * 0.1, z], [x + ox, yy, z + (rng() - 0.5) * 0.6], 0.16, 0.06, ASH_IVY, 0, 0, 5);
    for (let j = 0; j < 3; j++) {
      propsB.box(x + ox + (rng() - 0.5) * w * 0.5, yy - rng() * 1.2, z + (rng() - 0.5) * 0.5, 0.6 + rng() * 0.5, 0.5 + rng() * 0.7, 0.25, j % 2 ? ASH_MOSS : ASH_MOSS_L, 0, 0, 0, rng() * 3, 0);
    }
  }
}

function ashDeadTree(sideB, propsB, holoB, x, y, z, height, accent, rng) {
  void sideB;
  const H = height || 12;
  propsB.cylinder([x, y - 1, z], [x + (rng() - 0.5) * 1.5, y + H * 0.5, z], H * 0.055, H * 0.04, ASH_OAK_DARK, 0, 0, 7);
  propsB.cylinder([x, y + H * 0.45, z], [x + (rng() - 0.5) * 3.5, y + H * 0.88, z + (rng() - 0.5) * 2], H * 0.04, H * 0.018, ASH_OAK_DARK, 0, 0, 6);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU + rng();
    const bx = x + Math.cos(a) * H * 0.3, bz = z + Math.sin(a) * H * 0.22;
    propsB.cylinder([x + (rng() - 0.5) * 1.5, y + H * (0.5 + k * 0.1), z], [bx, y + H * (0.78 + k * 0.05), bz], H * 0.025, H * 0.01, ASH_OAK_DARK, 0, 0, 5);
    propsB.cylinder([bx, y + H * (0.75 + k * 0.05), bz], [bx + (rng() - 0.5) * 2, y + H * (0.6 + k * 0.04), bz], 0.08, 0.03, ASH_IVY, 0, 0, 5);
  }
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + 0.4;
    propsB.cylinder([x, y + 0.2, z], [x + Math.cos(a) * H * 0.28, y - 0.2, z + Math.sin(a) * H * 0.22], H * 0.05, H * 0.02, ASH_OAK_DARK, 0, 0, 5);
  }
  if (holoB && accent) holoB.box(x, y + H * 0.72, z, H * 0.22, H * 0.2, 0.03, ASH_HOLO_COOL, 0.45, 0);
}

function ashRuinArch(sideB, propsB, holoB, z, side, lat, height, accent) {
  void sideB;
  const x = ashSideX(z, side, lat);
  const y0 = roadY(z, side * lat);
  const H = height || 14;
  propsB.cylinder([x, y0 - 1, z], [x, y0 + H * 0.55, z], H * 0.07, H * 0.055, ASH_STONE_D, 0, 0, 8);
  propsB.box(x, y0 + H * 0.66, z, H * 0.06, H * 0.42, H * 0.065, ASH_STONE, 0, 0, 0, 0, side * 0.45);
  propsB.box(x - side * H * 0.22, y0 + H * 0.85, z, H * 0.4, H * 0.06, H * 0.065, ASH_STONE, 0, 0, 0, 0, -side * 0.3);
  propsB.box(x - side * H * 0.5, y0 + H * 0.75, z, H * 0.05, H * 0.3, H * 0.06, ASH_STONE_D, 0, 0, 0, 0, side * 0.25);
  if (holoB && accent) holoB.box(x, y0 + H * 0.62, z, H * 0.2, H * 0.9, 0.02, ASH_HOLO_COOL, 0.55, 0);
}

function ashGraceRoot(sideB, propsB, holoB, x, y, z, height, gold) {
  void sideB;
  const H = height || 3.2;
  for (const sx of [-1, 1]) {
    propsB.cylinder([x + sx * H * 0.5, y - 0.2, z + 0.2], [x + sx * H * 0.08, y + H * 0.7, z], H * 0.09, H * 0.05, ASH_OAK_DARK, 0, 0, 6);
    propsB.cylinder([x + sx * H * 0.1, y + H * 0.68, z], [x, y + H * 1.15, z], H * 0.05, H * 0.02, ASH_OAK_DARK, 0, 0, 5);
  }
  propsB.sphere(x, y + H * 1.12, z, H * 0.16, H * 0.16, H * 0.16, ASH_GRACE, 3.2, 0, 8, 5);
  propsB.torus(x, y + H * 1.12, z, H * 0.3, 0.07, 'y', ASH_BRASS, 0.3, 0.65, 14, 3, TAU);
  holoB.torus(x, y + H * 1.12, z, H * 0.42, 0.14, 'y', ASH_HOLO_GOLD, 1.1, 0, 6, 2, TAU);
  holoB.box(x, y + H * 1.12, z, H * 0.5, H * 0.5, H * 0.3, gold || ASH_HOLO_GOLD, 0.9, 0);
  propsB.box(x, y + 0.03, z, H * 1.4, 0.05, 0.18, ASH_GRACE, 2.4, 0);
  holoB.box(x, y + 0.1, z - 2, H * 0.08, 0.03, 6, ASH_HOLO_GOLD, 0.8, 0);
}

function ashRelicCore(sideB, propsB, holoB, x, y, z, height, gold) {
  void sideB;
  const H = height || 3.2;
  propsB.cylinder([x, y, z], [x, y + H * 0.5, z], H * 0.1, H * 0.06, ASH_STONE, 0, 0, 6);
  propsB.cylinder([x, y + H * 0.5, z], [x, y + H * 0.82, z], H * 0.06, H * 0.02, ASH_STONE_L, 0, 0, 6);
  propsB.sphere(x, y + H * 1.02, z, H * 0.13, H * 0.16, H * 0.13, ASH_GRACE, 3.0, 0, 8, 5);
  propsB.torus(x, y + H * 1.02, z, H * 0.23, 0.05, 'z', ASH_BRASS, 0.3, 0.65, 14, 3, TAU);
  holoB.torus(x, y + H * 1.02, z, H * 0.34, 0.11, 'z', ASH_HOLO_GOLD, 1.0, 0, 8, 2, TAU);
  holoB.box(x, y + H * 1.02, z, H * 0.42, H * 0.42, H * 0.12, gold || ASH_HOLO_GOLD, 0.85, 0);
}

function ashBellTower(sideB, propsB, holoB, x, y, z, height, tilt, accent) {
  void sideB;
  const H = height || 40;
  const lean = tilt || 0;
  let yy = y - 2;
  const segs = 5;
  for (let k = 0; k < segs; k++) {
    const sh = H * (0.2 - k * 0.018);
    const sw = H * (0.16 - k * 0.022);
    const ox = lean * k * H * 0.08;
    propsB.box(x + ox, yy + sh * 0.5, z, sw, sh, sw * 0.92, k % 2 ? ASH_STONE : ASH_STONE_D, 0, 0, 0, 0, lean * 0.12 * k);
    if (k > 0) {
      propsB.box(x + ox, yy + sh * 0.5, z - sw * 0.46, sw * 0.34, sh * 0.55, 0.25, [0.02, 0.025, 0.035], 0, 0);
      propsB.box(x + ox, yy + sh * 0.5, z - sw * 0.48, sw * 0.86, sh * 0.42, 0.18, ASH_GLASS_COOL, 1.2, 0);
    }
    yy += sh;
  }
  const top = yy + H * 0.03;
  propsB.cylinder([x + lean * H * 0.38, top, z], [x + lean * H * 0.5, top + H * 0.24, z], H * 0.085, 0.35, ASH_STONE_D, 0, 0, 8);
  propsB.cylinder([x + lean * H * 0.5, top + H * 0.24, z], [x + lean * H * 0.56, top + H * 0.36, z], 0.35, 0.05, ASH_STEEL, 0, 0.78, 6);
  // crow silhouettes
  for (let k = 0; k < 3; k++) {
    const cx = x + (k - 1) * H * 0.1 + lean * H * 0.4, cy = top + H * (0.12 + k * 0.07), cz = z - 1;
    propsB.box(cx, cy, cz, H * 0.09, 0.4, 0.5, ASH_IRON, 0, 0.5, 0, 0, k % 2 ? 0.2 : -0.2);
    propsB.box(cx, cy + 0.2, cz, 0.35, 0.4, 0.55, ASH_IRON, 0, 0.5);
  }
  if (holoB && accent) holoB.box(x + lean * H * 0.3, y + H * 0.55, z, H * 0.14, H * 0.8, 0.02, ASH_HOLO_COOL, 0.5, 0);
}

function ashWaterMirror(sideB, propsB, holoB, z0, z1, side, lat0, lat1, gold) {
  void sideB;
  const midLat = (lat0 + lat1) * 0.5;
  const wide = Math.abs(lat1 - lat0);
  for (let z = z0; z < z1; z += 24) {
    const zb = Math.min(z + 24, z1);
    const zm = (z + zb) * 0.5;
    const len = zb - z;
    const x = centerX(zm) - side * midLat;
    const y = roadY(zm, side * midLat) - 0.25;
    propsB.box(x, y, zm, wide, 0.08, len, ASH_WATER, 0.04, 0.55);
    // reflection slivers
    const n = 3;
    for (let k = 0; k < n; k++) {
      const rx = x + (k - 1) * wide * 0.22 + ((k % 2) ? 1.2 : -0.8);
      const rz = zm + (k - 0.5) * len * 0.15;
      propsB.box(rx, y + 0.08, rz, wide * 0.06, 0.03, len * 0.22, gold ? ASH_GRACE : ASH_GLASS_COOL, gold ? 1.3 : 0.9, 0);
      if (k === 1) holoB.box(rx, y + 0.16, rz, wide * 0.09, 0.02, len * 0.26, gold ? ASH_HOLO_GOLD : ASH_HOLO_COOL, 0.7, 0);
    }
  }
  // wet shoulder edge strip
  const s = side;
  for (let z = z0; z < z1; z += 16) {
    const zb = Math.min(z + 16, z1);
    const x = centerX((z + zb) * 0.5) - s * 9.1;
    propsB.box(x, roadY((z + zb) * 0.5, s * 9.1) + 0.04, (z + zb) * 0.5, 0.7, 0.05, zb - z, ASH_FLOOR_WET, 0.25, 0.35);
  }
}

function ashGodRay(propsB, holoB, x, y0, z, length, width, color, tiltX, tiltZ) {
  void propsB;
  const dx = Math.sin(tiltZ || 0), dz = Math.sin(tiltX || 0);
  const mx = x + dx * length * 0.5, mz = z + dz * length * 0.5;
  holoB.box(mx, y0 + length * 0.5, mz, width, length, width * 0.6, color || ASH_HOLO_GOLD, 0.85, 0, tiltX || 0, 0, tiltZ || 0);
  holoB.box(mx, y0 + length * 0.5, mz, width * 0.45, length, width * 1.1, color || ASH_HOLO_GOLD, 0.65, 0, tiltX || 0, 0, tiltZ || 0);
}

function ashFinishGate(sideB, propsB, holoB, z, accent) {
  void sideB;
  const y0 = roadY(z, 0);
  const cx = centerX(z);
  // paired gold beams
  for (const sx of [-1, 1]) {
    const px = cx + sx * 12.2;
    propsB.box(px, y0 + 9, z, 2.2, 18, 2.6, ASH_STONE_D, 0, 0);
    propsB.box(px - sx * 0.9, y0 + 9, z - 0.6, 0.45, 17, 0.5, ASH_GRACE, 2.6, 0);
    propsB.box(px, y0 + 0.5, z, 3.2, 1.0, 3.2, ASH_STONE_L, 0, 0);
    propsB.box(px, y0 + 17.4, z, 1.4, 1.4, 1.6, ASH_BRASS, 0.1, 0.6, 0, 0, Math.PI / 4);
  }
  // lintel arch
  propsB.box(cx, y0 + 18.2, z, 26, 1.2, 2.4, ASH_STONE, 0, 0);
  propsB.box(cx, y0 + 19.0, z - 0.8, 25.2, 0.35, 0.4, ASH_GRACE, 2.8, 0);
  for (const sx of [-1, 1]) {
    propsB.box(cx + sx * 7.2, y0 + 19.8, z, 10.6, 1.1, 2.2, ASH_STONE, 0, 0, 0, 0, sx * 0.5);
    propsB.box(cx + sx * 7.2, y0 + 20.35, z - 0.85, 10.2, 0.35, 0.4, ASH_GRACE, 2.8, 0, 0, 0, sx * 0.5);
  }
  propsB.box(cx, y0 + 21.4, z, 1.6, 1.6, 2.4, ASH_BRASS, 0.1, 0.6, 0, 0, Math.PI / 4);
  // giant rose window 14-16m
  ashRoseWindow(sideB, propsB, holoB, cx, y0 + 24.6, z, 7.6, 0, true);
  // gold beams through opening
  holoB.box(cx, y0 + 10, z, 0.45, 18, 0.3, ASH_HOLO_GOLD, 1.0, 0);
  holoB.box(cx, y0 + 10, z, 15, 0.35, 0.25, ASH_HOLO_GOLD, 0.85, 0);
  holoB.box(cx, y0 + 22, z + 0.4, 22, 0.4, 0.2, accent || ASH_HOLO_GOLD, 1.0, 0);
}

function ashenBuildChunkBuildings(ctx) { void ctx; }

// ---------------------------------------------------------------------------
// Dress chunk — district landmarks + per-chunk rhythm
// ---------------------------------------------------------------------------
function ashenDressChunk(ctx) {
  const { z0, z1, zMid, rng, dc, sideB, propsB, holoB, accA, accB, addEdgeStrip } = ctx;
  const at = (z) => z >= z0 && z < z1;
  const inR = (a, b) => zMid >= a && zMid <= b;
  const kind = dc.key;

  // wet shoulder light strips on both edges every chunk
  for (const s of [-1, 1]) {
    addEdgeStrip(z0, z1, s, 9.1, 0.045, ASH_FLOOR_WET, 0.22, 0.65, 0.05);
    addEdgeStrip(z0, z1, s, 9.75, 0.05, ASH_HOLO_COOL, 0.55, 0.08, 0.03);
  }
  // low stone curb, lat >= 9.5 (decorative)
  for (let z = z0 + 10; z < z1 - 6; z += 20) {
    for (const s of [-1, 1]) {
      const x = ashSideX(z, s, 10.95);
      propsB.box(x, roadY(z, s * 10.95) + 0.25, z, 0.5, 0.55, 5.5, ASH_STONE_D, 0, 0);
    }
  }

  // per-chunk near rhythm: braziers spaced 16-24m on both shoulders
  const bStep = kind === 'eclipse' ? 15 : (kind === 'breach' ? 23 : 19);
  for (let z = z0 + 7; z < z1 - 4; z += bStep) {
    const s1 = rng() > 0.5 ? 1 : -1;
    const lat = 11.8 + rng() * 1.8;
    const x = ashSideX(z, s1, lat);
    const y = roadY(z, s1 * lat);
    if (kind === 'breach' && rng() > 0.55) continue;
    ashBrazier(propsB, holoB, x, y, z, 2.8 + rng() * 1.0, ASH_HOLO_GOLD, 0.85 + rng() * 0.25);
    if (rng() > 0.45) {
      const s2 = -s1, z2 = z + 5;
      ashBrazier(propsB, holoB, ashSideX(z2, s2, 12.2), roadY(z2, s2 * 12.2), z2, 2.8, ASH_HOLO_GOLD, 0.85);
    }
  }

  // far skyline anchors: bell tower every 1.2-1.6 km
  const towers = [1120, 2620, 4020, 5560, 7180, 8680, 9820];
  for (const tz of towers) {
    if (at(tz)) {
      const side = (Math.floor(tz / 100) % 2) ? 1 : -1;
      const x = ashSideX(tz, side, 54 + rng() * 16);
      const y = roadY(tz, side * 54) - 4;
      ashBellTower(sideB, propsB, holoB, x, y, tz, 34 + rng() * 12, side * (0.05 + rng() * 0.06), accA);
    }
  }

  // district-specific dressing
  if (kind === 'forecourt') {
    // Water mirrors + gold reflections both sides
    const w1a = Math.max(60, z0), w1b = Math.min(820, z1);
    if (w1a < w1b) ashWaterMirror(sideB, propsB, holoB, w1a, w1b, 1, 36, 62, true);
    const w2a = Math.max(80, z0), w2b = Math.min(700, z1);
    if (w2a < w2b) ashWaterMirror(sideB, propsB, holoB, w2a, w2b, -1, 34, 56, false);
    // Cathedral facade + rose window + twin spires at z=140, centered on the road axis
    // so the opening view (camera z~12) sees the silhouette ~128m ahead.
    if (at(140)) {
      const zc = 140;
      const cx = centerX(zc), gy = roadY(zc, 0);
      for (const s of [-1, 1]) {
        const tx = ashSideX(zc, s, 20.5);
        propsB.box(tx, gy + 21, zc + 2.5, 7.5, 42, 6.5, ASH_STONE, 0, 0);
        propsB.box(tx, gy + 43.5, zc + 2.5, 9.0, 3.0, 8.0, ASH_STONE_L, 0, 0);
        propsB.cylinder([tx, gy + 45, zc + 2.5], [tx, gy + 61, zc + 2.5], 3.6, 0.25, ASH_STONE_D, 0, 0, 8);
        for (let k = 0; k < 4; k++) propsB.box(tx - s * 3.9, gy + 8 + k * 9, zc + 2.2, 1.1, 1.0, 6.0, ASH_STONE_WARM, 0, 0);
        ashLancetWindow(propsB, holoB, tx, gy + 26, zc - 0.9, 2.6, 9, s, 'wine');
        const wx = ashSideX(zc, s, 15.4);
        propsB.box(wx, gy + 10.5, zc + 3.2, 5.2, 21, 3.2, ASH_STONE_D, 0, 0);
        propsB.box(wx, gy + 21.4, zc + 3.2, 6.2, 1.3, 4.2, ASH_STONE_L, 0, 0);
      }
      // upper facade wall + gable above the portal opening (clear height y0+19.5 > 14m)
      propsB.box(cx, gy + 28.5, zc + 4.0, 24, 18, 1.6, ASH_STONE_WARM, 0.06, 0);
      propsB.box(cx, gy + 37.8, zc + 3.9, 26, 1.4, 1.2, ASH_STONE_L, 0.05, 0);
      propsB.tri([cx - 16, gy + 38.5, zc + 2.9], [cx + 16, gy + 38.5, zc + 2.9], [cx, gy + 47.0, zc + 2.9], ASH_STONE_WARM, 0.08, 0);
      propsB.box(cx, gy + 47.2, zc + 2.9, 1.0, 4.2, 0.7, ASH_STONE_L, 0, 0);
      propsB.box(cx, gy + 48.3, zc + 2.9, 2.4, 0.9, 0.7, ASH_STONE_L, 0, 0);
      for (const sx of [-1, 1]) {
        propsB.box(cx + sx * 9.2, gy + 28.5, zc + 3.1, 1.1, 17.0, 0.7, ASH_STONE_L, 0, 0);
        ashLancetWindow(propsB, holoB, cx + sx * 8.2, gy + 26.4, zc + 2.3, 2.2, 6.6, 0, 'wine');
      }
      ashRoseWindow(sideB, propsB, holoB, cx, gy + 29.6, zc + 1.9, 8.2, 0, true);
      ashGodRay(propsB, holoB, cx, gy + 21, zc + 2.5, 34, 2.6, ASH_HOLO_GOLD, 0.2, 0.2);
      ashArch(sideB, propsB, holoB, zc, 0, 0, 26, 19, ASH_STONE_WARM, ASH_GLASS_WARM, { glow: 1 });
      for (const s of [-1, 1]) {
        const bx = ashSideX(zc, s, 13.6);
        ashBanner(propsB, holoB, bx, gy + 12, zc - 1.2, 0, 3.2, 9, ASH_BRASS);
      }
      ashGuardian(sideB, propsB, holoB, 60, 1, 14.5, 16, 'complete', accA, ASH_HOLO_GOLD);
    }
    if (at(300)) ashGuardian(sideB, propsB, holoB, 300, 1, 20, 24, 'complete', accA, ASH_HOLO_GOLD);
    if (at(420)) ashGuardian(sideB, propsB, holoB, 420, -1, 22, 22, 'headless', accB, ASH_HOLO_COOL);
    if (at(640)) {
      ashDeadTree(sideB, propsB, holoB, ashSideX(640, 1, 25), roadY(640, 25), 640, 12, accA, rng);
      ashGuardian(sideB, propsB, holoB, 660, -1, 19, 18, 'armless', accB, ASH_HOLO_COOL);
    }
    if (at(1120)) ashRuinArch(sideB, propsB, holoB, 1140, 1, 17, 13, accA);
    if (at(1280)) ashArch(sideB, propsB, holoB, 1360, 0, 0, 21, 16, ASH_STONE, ASH_GLASS_COOL, { glow: 1 });
  } else if (kind === 'cloister') {
    // continuous half-arch cloister both sides every 18-22m with gaps
    for (let z = z0 + 4; z < z1 - 2; z += 18) {
      if (rng() < 0.16) continue;
      for (const s of [-1, 1]) {
        const x = ashSideX(z, s, 16.5);
        const y = roadY(z, s * 16.5);
        propsB.torus(x, y + 8.5, z, 3.6, 0.42, 'x', ASH_STONE, 0, 0, 12, 4, Math.PI);
        propsB.cylinder([x, y - 0.5, z], [x, y + 8.5, z], 0.7, 0.55, ASH_STONE_L, 0, 0, 7);
        propsB.box(x, y + 0.3, z, 1.6, 0.8, 1.6, ASH_STONE_D, 0, 0);
        if (rng() < 0.55) ashIvy(sideB, propsB, x - s * 0.3, y + 6, z + 1, 3.5, 7, rng);
        if (rng() < 0.4) ashBanner(propsB, holoB, x - s * 1.2, y + 9.5, z, 0, 2.2, 5.5, ASH_BRASS);
      }
    }
    // gnarled trees + ivy midlat
    for (let z = z0 + 20; z < z1 - 10; z += 46) {
      const s = rng() > 0.5 ? 1 : -1;
      const lat = 23 + rng() * 6;
      ashDeadTree(sideB, propsB, holoB, ashSideX(z, s, lat), roadY(z, s * lat), z, 10 + rng() * 5, accA, rng);
    }
    // far ruined arcade
    if (zMid % 240 < 80) {
      const s = (Math.floor(zMid / 80) % 2) ? 1 : -1;
      ashRuinArch(sideB, propsB, holoB, zMid + 20, s, 34, 16, accA);
    }
    if (at(2800) || at(2780)) ashArch(sideB, propsB, holoB, 2840, 0, 0, 16, 14, ASH_STONE, ASH_GLASS_COOL, { glow: 1 });
  } else if (kind === 'headless') {
    const gz = [3060, 3300, 3780, 4060];
    for (const z of gz) {
      if (!at(z)) continue;
      const s = (Math.floor(z / 60) % 2) ? 1 : -1;
      const variant = z === 3060 ? 'complete' : (z === 3300 ? 'headless' : (z === 3780 ? 'armless' : 'tilted'));
      ashGuardian(sideB, propsB, holoB, z, s, 19 + rng() * 3, 20 + rng() * 6, variant, accA, ASH_HOLO_COOL);
      ashGuardian(sideB, propsB, holoB, z + 26, -s, 20 + rng() * 3, 18 + rng() * 5, 'headless', accB, ASH_HOLO_COOL);
    }
    if (at(3560)) ashFallHead(sideB, propsB, holoB, 3560, 1, 23, 11, accB);
    for (let z = z0 + 15; z < z1 - 8; z += 52) {
      const s = rng() > 0.5 ? 1 : -1;
      const x = ashSideX(z, s, 13.5), y = roadY(z, s * 13.5);
      ashRelicCore(sideB, propsB, holoB, x, y, z, 3.4, ASH_HOLO_GOLD);
      ashBanner(propsB, holoB, ashSideX(z + 14, -s, 12.4), roadY(z + 14, 12.4), z + 14, 0, 2.6, 7, ASH_BRASS);
    }
    if (at(4320)) ashArch(sideB, propsB, holoB, 4360, 0, 0, 18, 14, ASH_STONE, ASH_GLASS_WINE, { glow: 1 });
  } else if (kind === 'nave') {
    // giant entry portal with rose window at district start z=4480
    if (at(4480)) {
      ashArch(sideB, propsB, holoB, 4480, 0, 0, 20, 18, ASH_STONE_WARM, ASH_GLASS_COOL, { glow: 1 });
      const cx = centerX(4480), cy = roadY(4480, 0);
      ashRoseWindow(sideB, propsB, holoB, cx, cy + 19.8, 4480, 8.2, 0, false);
      for (const sx of [-1, 1]) {
        propsB.box(cx + sx * 12.1, cy + 9, 4480, 2.2, 18, 2.8, ASH_STONE, 0, 0);
        propsB.box(cx + sx * 12.6, cy + 8, 4480, 3.0, 16, 3.2, ASH_STONE_D, 0, 0);
      }
      ashBanner(propsB, holoB, cx - 12.8, cy + 8, 4478, 0, 3.0, 10, ASH_BRASS);
      ashBanner(propsB, holoB, cx + 12.8, cy + 8, 4478, 0, 3.0, 10, ASH_BRASS);
    }
    // bundled columns every ~14m, both sides lat >= 10.5
    for (let z = z0 + 6; z < z1 - 4; z += 14) {
      for (const s of [-1, 1]) {
        const x = ashSideX(z, s, 11.6), y = roadY(z, s * 11.6);
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * TAU;
          propsB.cylinder([x + Math.cos(a) * 0.55, y - 0.5, z + Math.sin(a) * 0.55], [x + Math.cos(a) * 0.55, y + 11, z + Math.sin(a) * 0.55], 0.42, 0.36, k === 1 ? ASH_STONE : ASH_STONE_WARM, 0, 0, 6);
        }
        propsB.box(x, y + 11.4, z, 2.2, 1.1, 2.2, ASH_STONE_L, 0, 0);
      }
    }
    // chandeliers and lancet windows every ~2 chunks
    if (zMid % 160 < 80) {
      ashChandelier(propsB, holoB, centerX(zMid + 40), roadY(zMid + 40, 0) + 12.5, zMid + 40, 3.4);
    }
    for (let z = z0 + 20; z < z1 - 6; z += 58) {
      const s = (Math.floor(z / 58) % 2) ? 1 : -1;
      const x = ashSideX(z, s, 14.4), y = roadY(z, s * 14.4) + 2.5;
      ashLancetWindow(propsB, holoB, x, y, z, 2.6 + rng() * 0.8, 8 + rng() * 3.5, s, rng() < 0.5 ? 'cool' : 'wine');
    }
    // wet floor reflections + 2 cold light shafts per chunk
    for (let z = z0 + 12; z < z1 - 6; z += 32) {
      const s = rng() > 0.5 ? 1 : -1;
      holoB.box(ashSideX(z, s, 9.3), roadY(z, s * 9.3) + 0.12, z, 0.5, 0.02, 9, ASH_HOLO_COOL, 0.55, 0);
    }
    if (zMid % 160 < 80) ashGodRay(propsB, holoB, centerX(zMid + 30) - 3, roadY(zMid + 30, 0) + 10, zMid + 30, 22, 1.3, ASH_HOLO_COOL, 0.15, 0.25);
  } else if (kind === 'eclipse') {
    // altar plinth z~6800 + Aurelia + rose + gold rays
    if (at(6800)) {
      const cx = centerX(6800) - 28, cy = roadY(6800, 28);
      propsB.cylinder([cx, cy - 2, 6800], [cx, cy + 4, 6800], 9, 8, ASH_STONE_D, 0, 0, 12);
      propsB.box(cx, cy + 4.4, 6800, 12, 0.8, 5, ASH_BRASS, 0.05, 0.6);
      ashAurelia(sideB, propsB, holoB, cx, cy + 5, 6840, 26, 0, accB);
      ashRoseWindow(sideB, propsB, holoB, cx, cy + 26, 6842, 8.4, 0, true);
      ashGodRay(propsB, holoB, cx + 4, cy + 18, 6798, 30, 2.6, ASH_HOLO_GOLD, 0.2, 0.22);
      ashGodRay(propsB, holoB, cx - 6, cy + 18, 6812, 26, 2.2, ASH_HOLO_GOLD, -0.18, 0.18);
      ashGodRay(propsB, holoB, centerX(6830), roadY(6830, 0) + 14, 6830, 24, 1.8, ASH_HOLO_GOLD, 0.1, 0.3);
    }
    if (inR(6700, 6900) || (z0 > 6700 && z1 < 6900)) {
      for (const s of [-1, 1]) {
        for (let z = z0 + 6; z < z1 - 4; z += 24) {
          const x = ashSideX(z, s, 12.6), y = roadY(z, s * 12.6);
          ashGraceRoot(sideB, propsB, holoB, x, y, z, 3.0, ASH_HOLO_GOLD);
          if (rng() > 0.5) ashBrazier(propsB, holoB, ashSideX(z + 8, s, 12.8), roadY(z + 8, s * 12.8), z + 8, 3.4, ASH_HOLO_GOLD, 1.0);
        }
      }
    }
    // relic cores + dense braziers throughout eclipse
    for (let z = z0 + 18; z < z1 - 10; z += 38) {
      const s = rng() > 0.5 ? 1 : -1;
      const lat = 13.2 + rng() * 1.6;
      ashRelicCore(sideB, propsB, holoB, ashSideX(z, s, lat), roadY(z, s * lat), z, 3.3, ASH_HOLO_GOLD);
      if (rng() > 0.35) ashBrazier(propsB, holoB, ashSideX(z + 12, -s, 13.4), roadY(z + 12, s * 13.4), z + 12, 3.1, ASH_HOLO_GOLD, 0.95);
    }
    if (at(6080)) ashArch(sideB, propsB, holoB, 6140, 0, 0, 18, 14, ASH_STONE_WARM, ASH_GLASS_WARM, { glow: 1 });
    if (at(7480)) ashArch(sideB, propsB, holoB, 7520, 0, 0, 18, 15, ASH_STONE_D, ASH_GLASS_COOL, { glow: 1 });
  } else if (kind === 'breach') {
    // leaning bell tower z=8240
    if (at(8240)) {
      const x = ashSideX(8240, 1, 30), y = roadY(8240, 30) - 2;
      ashBellTower(sideB, propsB, holoB, x, y, 8240, 42, 0.13, accA);
    }
    // broken arches / floating ribs / beams
    for (let z = z0 + 12; z < z1 - 8; z += 34) {
      const s = rng() > 0.5 ? 1 : -1;
      if (rng() < 0.65) ashRuinArch(sideB, propsB, holoB, z, s, 17 + rng() * 6, 12 + rng() * 10, accA);
      if (rng() < 0.5) {
        const x = ashSideX(z + 12, -s, 24 + rng() * 8), y = roadY(z + 12, 24) + 10 + rng() * 8;
        propsB.box(x, y, z + 12, 9 + rng() * 4, 0.55, 0.7, ASH_STONE_D, 0, 0, 0.25, 0.3, s * 0.2);
        holoB.box(x, y, z + 12, 7, 0.04, 0.25, ASH_HOLO_COOL, 0.5, 0);
      }
      if (rng() < 0.35) {
        const x = ashSideX(z, s, 15.5), y = roadY(z, s * 15.5) + 7;
        ashLancetWindow(propsB, holoB, x, y, z, 2.2, 7, s, 'cool');
      }
    }
    // cold moon shafts, sparse braziers handled above
    if (zMid % 160 < 80) ashGodRay(propsB, holoB, centerX(zMid + 40) + 4, roadY(zMid + 40, 0) + 12, zMid + 40, 26, 1.6, ASH_HOLO_COOL, 0.12, 0.2);
    if (at(9120)) ashArch(sideB, propsB, holoB, 9160, 0, 0, 18, 14, ASH_STONE_D, ASH_GLASS_COOL, { glow: 1 });
  } else if (kind === 'sanctum') {
    // semicircular apse colonnade approaching finish: columns in a gentle converging arc
    for (let z = z0 + 8; z < Math.min(z1 - 4, 10720); z += 16) {
      const prog = (z - 9200) / 1600;
      const arc = 11.85 + Math.sin(prog * Math.PI) * 2.2;
      for (const s of [-1, 1]) {
        const x = ashSideX(z, s, arc), y = roadY(z, s * arc);
        propsB.cylinder([x, y - 0.5, z], [x, y + 12.5, z], 0.92, 0.74, ASH_STONE, 0, 0, 8);
        propsB.box(x, y + 12.9, z, 2.4, 1.0, 2.4, ASH_STONE_L, 0, 0);
        propsB.torus(x, y + 7.2, z, 1.25, 0.16, 'y', ASH_BRASS, 0.08, 0.65, 10, 3, TAU);
      }
    }
    // ritual low/open space just before gate: sparse near field, gold embers
    if (z0 > 9600) {
      for (let z = z0 + 16; z < z1 - 8; z += 26) {
        for (const s of [-1, 1]) {
          const x = ashSideX(z, s, 13.8), y = roadY(z, s * 13.8);
          ashBrazier(propsB, holoB, x, y, z, 2.6, ASH_HOLO_GOLD, 0.8);
          if (rng() < 0.5) holoB.box(x + (rng() - 0.5) * 4, y + 3 + rng() * 4, z + rng() * 6, 0.2, 0.2, 0.04, ASH_EMBER, 1.8, 0);
        }
      }
    }
    // final gate near finish line (last chunk)
    if (at(10760)) {
      ashFinishGate(sideB, propsB, holoB, 10760, accB);
      ashRoseWindow(sideB, propsB, holoB, centerX(10760), roadY(10760, 0) + 40, 10760, 6.0, 0, true);
    }
  } else {
    // unknown district fallback: generic ruins
    ashRuinArch(sideB, propsB, holoB, zMid + 20, 1, 22, 14, accA);
  }

  // occasional far silhouette / arch on every chunk (keeps skyline dense without overdraw)
  if (zMid % 240 < 80 && kind !== 'forecourt') {
    const s = (Math.floor(zMid / 80) % 2) ? -1 : 1;
    const z = zMid + 40;
    const x = ashSideX(z, s, 38 + rng() * 14), y = roadY(z, s * 38) - 2;
    ashRuinArch(sideB, propsB, holoB, z, s, 38 + rng() * 12, 18 + rng() * 10, accA);
    if (rng() < 0.5) ashDeadTree(sideB, propsB, holoB, x, y, z + 12, 11 + rng() * 6, accA, rng);
  }
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------
defineMap({
  id: 'ashen',
  name: '烬殿',
  en: 'ASHEN SANCTUM',
  length: 10800,
  roadHalf: 8.4,
  districts: ASH_DISTRICTS,
  sectors: ASH_SECTORS,
  grades: ASH_GRADES,
  roster: ASH_ROSTER,
  attackDefs: ASH_ATTACK_DEFS,
  stylePools: ASH_STYLE_POOLS,
  theme: ASH_THEME,
  copy: ASH_COPY,
  sky: ASH_SKY,
  atmosphere: ASH_ATMOSPHERE,
  music: ASH_MUSIC,
  geometry: ASH_GEOMETRY,
  objects: ASH_OBJECTS,
  world: {
    noFinishGate: true,
    buildChunkBuildings: ashenBuildChunkBuildings,
    dressChunk: ashenDressChunk,
  },
});
