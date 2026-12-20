# 暴力摩托 · 暴走夜城 CYBER RASH

单文件 WebGL2 摩托格斗竞速游戏。全部引擎、地图、样式与资源内联在一个 `Road Rash.html` 中，无需服务器或安装依赖即可游玩。

## 快速开始

用支持 WebGL2 的 Chrome / Edge 直接打开根目录的 `Road Rash.html`。

| 按键 | 操作 |
|---|---|
| `W` / `S` | 油门 / 刹车 |
| `A` / `D` | 左右压弯 |
| `Q` / `E` | 左勾拳（快） / 右鞭腿（重） |
| `Space` | 氮气加速 |
| `Shift` | 格挡（时机精准 = 招架） |
| `Esc` / `M` / `F3` | 暂停 / 静音 / 性能 HUD |

标题界面支持切换地图、难度、座驾与画质档位（ultra / high / fast），并可进入衣柜成就与局域网对战（WebRTC，无服务器）。

## 构建

需要 Node.js 22+。

```bash
node build.mjs                              # 全量构建 → Road Rash.html
node build.mjs --only neon,yunque           # 只打包指定地图（neon 始终包含）
node build.mjs --only chixiu --out test.html
```

`build.mjs` 按固定顺序拼接源码：

- `src/template.html` + `src/style.css`
- `src/runtime/head.js` → `src/engine/*.js`（math、fx、builder、cosmetics、achievements、world、render、entities、game、ui、audio、mapruntime、main）→ `src/maps/registry.js` → `src/maps/*.js` → `src/runtime/tail.js`

所有引擎模块与地图模块共用同一个 IIFE，通过 `defineMap({...})` 注册地图。新增或修改地图前请阅读 [`docs/MAP_CONTRACT.md`](docs/MAP_CONTRACT.md)。

默认全量构建（未传 `--only` / `--out`）会在写完 `Road Rash.html` 后同步 `tools/workbench/data/vfx.snapshot.json`：内容未变打印 `workbench snapshot: unchanged` 且不写盘；内容变化时写盘并提示随本次改动提交。`--only` / `--out` 临时构建不触碰快照；快照同步失败只 warning、不阻断游戏构建。

## 可视化工作台

本地只读观察层，零新增 npm 依赖；[`docs/WORKBENCH.md`](docs/WORKBENCH.md) 记录完整契约与实施偏差。

```bash
npm run workbench                 # 启动本地服务 http://127.0.0.1:4173（可用 WB_PORT 或 --port 覆盖）
npm run workbench:check           # 严格校验语义侧车、锚点、164/164 舞台与底图、24/24 换装与 5/5 地图 atmosphere
npm run workbench:plates          # 采集/重建 24 张静态底图（960×540 WebP，post/env/hud）
npm run workbench:shots -- --id cos.boost.boost_hellfire,post.bloom   # 按需生成 WebP 缩略图入库（默认独立特效舞台）
npm run workbench:shots -- --scene --id post.bloom   # 捕获静态底图场景（要求底图已加载、无回退）
npm run workbench:shots -- --changed                 # 对比 HEAD 快照，仅捕获 preview（含 stage/plate）/extracted 变化的 live 条目
```

详情页实时预览默认进入模拟冻结的独立特效舞台（深灰底，背景关、循环开、静音）；背景开时按层合成静态底图（post 完整高光底图、fx/cosmetic/env 环境底图、ui HUD 底图），并彻底停止 AI/物理/计分/随机事件等玩法模拟，只保留目标特效动画。支持底图预设、底图风格（raw/dim/clean；post 恒 raw）、post 的 pulse/compare 模式，以及循环/暂停/声音/点击重播；舞台配置无效或底图/舞台失败时自动回退完整场景并提示。偏好保存在 `localStorage.workbench.preview`（`background/loop/sound/style/postMode`），底图预设按条目重置，不记录播放进度。

全量特效升级的设计、分层粒子契约与验收标准见 [`docs/VFX_UPGRADE.md`](docs/VFX_UPGRADE.md)：`src/engine/fx.js` 提供纯数据描述符与质量档位参数，运行时通过 `fxEmitLayered` / `fxImpactEvent` 接入 40 条 `fx.*`、24 套换装、61 条 `env.*`（含合并自 master 的 `env.ashen.atmosphere`）、46 条 `ui.*` 与 15 条 `post.*` 条目；五张地图中 neon/yunque/chixiu/youchao 通过 `fxProfile` 声明环境氛围预算与节奏，ashen 使用默认 `ENV_DEFAULT_FX_PROFILE` 回退。

视觉验收证据与持续维护面板见 `tools/visual-evidence/`（零依赖 Chrome headless + CDP，说明见 [`tools/visual-evidence/README.md`](tools/visual-evidence/README.md)）：产物写入忽略目录 `artifacts/visual-evidence/`，入口 `index.html` 以追加式版本清单（schema v2：`r0001` 为基线 `2839d85 → 1880e4e`；后续每次特效更新追加 `r0002`…，before 自动继承上一版对应条目的 after）展示工作台独立舞台、对应地图实机对照、试点三段节奏帧序列与原始独立评审存档。

```bash
npm run visual:update          # 自动检测 catalog/snapshot/锚点变更并追加一个版本
npm run visual:update:all      # 完整巡检（全部预置场景 + live catalog 通用工作台舞台）
npm run visual:index           # 只重建 artifacts/visual-evidence/index.html
npm run visual:verify          # 校验 manifest 资产、序列帧与面板链接
npm run visual:update -- --entries fx.combat.hit --label "命中调参"   # 显式条目
```

工作台入口 `tools/workbench/`：

- `tools/workbench/server.mjs`：零依赖 HTTP 服务（静态 SPA、`/game/` 构建产物、只读 API、`/api/media/`、`/api/plates` 与静态底图）。
- `tools/workbench/public/`：中性灰阶 SPA、实时预览 recipe 执行器、共享预览控制器 `preview-controller.js` 与 `preview.html`（含精简控件与 URL 参数 `id/bg/loop/sound/preset/style/postmode/controls/capture`）。
- `tools/workbench/lib/`：`extract`（语义侧车 + 锚点抽取 + 底图/清单校验）、`snapshot`（快照/去重/状态）、`diff`、`git`、`check`、`shots`（无头 Chromium + CDP WebP 捕获）、`capture-plates`（真实游戏冻结帧静态底图采集）。
- `tools/workbench/data/`：`vfx.catalog.json`（人工语义侧车，含 164 条 live 的 `preview.stage` 与 `preview.plate`）、`plates.json` + `plates/<post|env|hud>/*.webp`（14 场景 / 24 张静态底图，入库）、`vfx.snapshot.json`（自动快照，入库）、`changelog.md`、`media/<64hex fingerprint>/<id>.webp`（按需生成并入库）。

快照指纹格式为 `sha256:<64hex>`；Windows 安全的媒体目录与 `/api/media/` URL 使用去掉冒号前缀的 `<64hex>`。历史媒体缺失时按版本回退到最近的历史 fingerprint。

## 目录结构

```
Road-Rash/
├─ Road Rash.html        # 构建产物（根目录，可直接打开）
├─ build.mjs             # 单文件打包脚本
├─ src/
│  ├─ template.html      # HTML 模板
│  ├─ style.css          # 样式
│  ├─ runtime/           # IIFE 前后缀（head.js / tail.js）
│  ├─ engine/            # 引擎模块（世界、渲染、实体、游戏逻辑、UI、音频等）
│  └─ maps/              # 地图定义：neon / yunque / chixiu / youchao / ashen + registry.js
├─ tests/
│  ├─ smoke/             # 地图冒烟测试（map-*.mjs、yunque-smoke.mjs）
│  ├─ features/          # 功能与回归测试（成就、AI、道具、LAN、移动端、近身擦碰等）
│  └─ perf/              # 性能基准（perf-bench.mjs）
├─ tools/
│  ├─ split-source.mjs   # 旧版反向拆分工具：从单文件还原 src/
│  ├─ workbench/         # 可视化工作台（server.mjs / public / lib / data）
│  └─ visual-evidence/   # 视觉证据归档与持续维护面板生成器（零依赖）
├─ docs/
│  ├─ MAP_CONTRACT.md    # 地图模块契约（字段、主题、世界钩子、音乐）
│  ├─ VFX_UPGRADE.md     # 全量 VFX 升级设计与验收契约
│  └─ WORKBENCH.md       # 工作台设计契约与实施偏差
├─ artifacts/            # 测试截图/报告/日志输出（gitignore）
└─ package.json          # npm scripts
```

## 测试

测试均为独立的无头浏览器脚本（Node 内置 fetch + WebSocket 驱动 CDP，无 npm 依赖），先构建再运行。默认启动 `C:\Program Files\Google\Chrome\Application\chrome.exe`，所有测试都可用 `CHROME_PATH` 覆盖。

```bash
npm run test:smoke      # 地图运行时 + 5 张地图冒烟
npm run test:features   # 功能与回归测试（含 tests/features/workbench.mjs、tests/features/visual-evidence-tool.mjs、tests/features/fx-system.mjs）
npm run test:perf       # 性能基准（对比基线）
npm run test:fx         # 单独运行分层特效与三档预算验证
```

也可以单独运行：

```bash
node tests/smoke/map-runtime.mjs
node tests/features/fx-system.mjs
CHROME_PATH="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" node tests/features/near-miss.mjs
RR_LAN_MAP=chixiu RR_LAN_NEXT_MAP=yunque node tests/features/lan-mp.mjs
```

常用环境变量：

- `CHROME_PATH`：浏览器可执行文件路径（所有测试支持，未设置时回退到 Chrome 默认安装路径）
- `RR_*_PORT`：各测试的 CDP 调试端口，避免并行冲突
- `RR_LAN_MAP` / `RR_LAN_NEXT_MAP`：LAN 测试使用的地图与下一局地图
- `RR_SHOT` / `RR_SHOT_DIR` / `RR_CHIXIU_SHOTS`：截图开关与输出目录

`artifacts/` 已被 Git 忽略：`tests/features/mobile-layout.mjs` 的截图与校验 JSON 写入 `artifacts/verification/`，`tests/features/achievements.mjs` 的截图默认写入 `artifacts/screenshots/achievements/`，`tests/features/workbench.mjs` 的截图与证据写入 `artifacts/workbench/`（含五层独立舞台截图与校验 JSON），`tools/visual-evidence` 的舞台/实景/帧序列/面板写入 `artifacts/visual-evidence/`；其他测试的截图输出由各自环境变量指定，未指定时写到系统临时目录。
