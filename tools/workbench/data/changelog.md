## 2026-12-19 — feat(workbench): isolated preview stages

- Effects: 163 live entries (`preview.stage`), representative thumbnails `cos.boost.boost_hellfire`, `post.bloom`
- Why: 把实时预览升级为可隔离、可循环、可点击重播、可开关背景场景的当前特效舞台，默认纯特效+最小载体并支持自动回退完整场景。
- Verification: `npm run workbench:check`；`npm run test:smoke`；`node tests/features/workbench.mjs`；`npm run workbench:shots -- --id cos.boost.boost_hellfire,post.bloom`。

## 2026-12-19 — chore: initialize visualization workbench

- Effects: `post.bloom`, `post.glitch-slices`, `fx.nitro.flame-plume`, `cos.boost.boost_hellfire`, `env.neon.atmosphere`, `ui.result-burst`
- Why: 建立五层特效档案、自动抽取快照与历史对比的首个基线，覆盖 24 套换装预设与 4 张地图氛围。
- Verification: `npm run workbench:check`；`node build.mjs` 生成初始 `vfx.snapshot.json`；浏览器端工作台与 live preview 冒烟验证。
