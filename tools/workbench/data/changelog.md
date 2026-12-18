## 2026-12-19 — chore: initialize visualization workbench

- Effects: `post.bloom`, `post.glitch-slices`, `fx.nitro.flame-plume`, `cos.boost.boost_hellfire`, `env.neon.atmosphere`, `ui.result-burst`
- Why: 建立五层特效档案、自动抽取快照与历史对比的首个基线，覆盖 24 套换装预设与 4 张地图氛围。
- Verification: `npm run workbench:check`；`node build.mjs` 生成初始 `vfx.snapshot.json`；浏览器端工作台与 live preview 冒烟验证。
