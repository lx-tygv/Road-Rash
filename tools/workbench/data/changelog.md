## 2026-12-24 — feat(fx): add free Astral Thunder Circle boost preset

- Effects: new free 8th boost preset `boost_astral_circle`（星穹霆阵）with carrier-locked magic circle (kind 15) + 6 anchored 24Hz lightning ribbons (kind 16) in the same particle draw call, icy blue sustain flames/short sparks, ignition burst; workbench catalog adds `cos.boost.boost_astral_circle` and updates snapshot.
- Why: add an astral thunder-circle nitro fantasy inspired by the lightning-strike reference without long white spark streaks; keeps single draw call and fast tier parity.
- Tuning: shrunk the astral circle overlay from 1.7 to 0.90 world units and anchored it at the twin-exhaust midpoint; confined the six anchored ribbons to a exhaust-aligned rear cone (±50°, 220°–320° offsets, instead of lateral/upper rays) and narrowed sustain lightning/spark spreads so the nitro plume releases as a compact cone.
- Verification: `node build.mjs`；`node tests/features/fx-system.mjs`；`node tests/features/achievements.mjs`；`node tests/features/workbench.mjs`；`npm run workbench:check`.

## 2026-12-20 — fix(workbench): isolate speed lines from unrelated previews

- Effects: 163 live entries; post recipes `post.bloom`, `post.streak`, `post.motion-blur`, `post.chromatic-aberration`, `post.speed-lines`, `post.fov-kick`
- Why: 隔离舞台的速度线后处理此前与 `uBoost` 耦合，`boost=1` recipe 与冻结后不衰减的 `boostVis/overdriveFlash` 让四周放射线泄漏到 motion-blur/overdrive/nitro 等无关条目；现将速度线拆为独立 `uSpeedLines`（正常玩法随 boost，舞台仅 `post.speed-lines` 点亮）、冻结/重置清零并衰减 boost 屏幕字段、post recipe 移除 `boost=1`。
- Verification: `node build.mjs`；`npm run workbench:check`；`npm run test:smoke`；`npm run test:features`；`npm run test:perf`；`workbench:shots --id post.bloom,cos.boost.boost_hellfire` 与抽测截图（motion-blur/overdrive 无速度线，speed-lines 保留）。

## 2026-12-19 — feat(workbench): static backdrop frozen stages

- Effects: 163 live entries (`preview.plate` presets + `plates.json` 14 scenes / 24 WebP plates), representative thumbnails `post.bloom`, `cos.boost.boost_hellfire`
- Why: 把实时预览升级为模拟冻结 + 静态底图分层合成：背景开时 post/fx/cosmetic/env/ui 按层合成静态底图（3 档风格 raw/dim/clean，post 恒 raw；post 支持 pulse/compare），彻底停止 AI/物理/计分/随机事件等玩法模拟，仅目标特效继续动画；新增底图预设/风格/后处理控件与 `/api/plates`。
- Verification: `npm run workbench:check`；`npm run workbench:plates`；`npm run test:smoke`；`npm run test:features`；`npm run test:perf`；`npm run workbench:shots -- --id post.bloom,cos.boost.boost_hellfire`（含 `--scene`）。

## 2026-12-19 — feat(workbench): isolated preview stages

- Effects: 163 live entries (`preview.stage`), representative thumbnails `cos.boost.boost_hellfire`, `post.bloom`
- Why: 把实时预览升级为可隔离、可循环、可点击重播、可开关背景场景的当前特效舞台，默认纯特效+最小载体并支持自动回退完整场景。
- Verification: `npm run workbench:check`；`npm run test:smoke`；`node tests/features/workbench.mjs`；`npm run workbench:shots -- --id cos.boost.boost_hellfire,post.bloom`。

## 2026-12-19 — chore: initialize visualization workbench

- Effects: `post.bloom`, `post.glitch-slices`, `fx.nitro.flame-plume`, `cos.boost.boost_hellfire`, `env.neon.atmosphere`, `ui.result-burst`
- Why: 建立五层特效档案、自动抽取快照与历史对比的首个基线，覆盖 24 套换装预设与 4 张地图氛围。
- Verification: `npm run workbench:check`；`node build.mjs` 生成初始 `vfx.snapshot.json`；浏览器端工作台与 live preview 冒烟验证。
