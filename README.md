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
- `src/runtime/head.js` → `src/engine/*.js`（math、builder、cosmetics、achievements、world、render、entities、game、ui、audio、mapruntime、main）→ `src/maps/registry.js` → `src/maps/*.js` → `src/runtime/tail.js`

所有引擎模块与地图模块共用同一个 IIFE，通过 `defineMap({...})` 注册地图。新增或修改地图前请阅读 [`docs/MAP_CONTRACT.md`](docs/MAP_CONTRACT.md)。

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
│  └─ maps/              # 地图定义：neon / yunque / chixiu / youchao + registry.js
├─ tests/
│  ├─ smoke/             # 地图冒烟测试（map-*.mjs、yunque-smoke.mjs）
│  ├─ features/          # 功能与回归测试（成就、AI、道具、LAN、移动端、近身擦碰等）
│  └─ perf/              # 性能基准（perf-bench.mjs）
├─ tools/
│  └─ split-source.mjs   # 旧版反向拆分工具：从单文件还原 src/
├─ docs/
│  └─ MAP_CONTRACT.md    # 地图模块契约（字段、主题、世界钩子、音乐）
├─ artifacts/            # 测试截图/报告/日志输出（gitignore）
└─ package.json          # npm scripts
```

## 测试

测试均为独立的无头浏览器脚本（Node 内置 fetch + WebSocket 驱动 CDP，无 npm 依赖），先构建再运行。默认启动 `C:\Program Files\Google\Chrome\Application\chrome.exe`，所有测试都可用 `CHROME_PATH` 覆盖（`tests/smoke/yunque-smoke.mjs` 仍兼容旧的 `RR_CHROME`）。

```bash
npm run test:smoke      # 地图运行时 + 4 张地图冒烟
npm run test:features   # 功能与回归测试
npm run test:perf       # 性能基准（对比基线）
```

也可以单独运行：

```bash
node tests/smoke/map-runtime.mjs
CHROME_PATH="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" node tests/features/near-miss.mjs
RR_LAN_MAP=chixiu RR_LAN_NEXT_MAP=yunque node tests/features/lan-mp.mjs
```

常用环境变量：

- `CHROME_PATH`：浏览器可执行文件路径（所有测试支持，未设置时回退到 Chrome 默认安装路径）
- `RR_*_PORT`：各测试的 CDP 调试端口，避免并行冲突
- `RR_LAN_MAP` / `RR_LAN_NEXT_MAP`：LAN 测试使用的地图与下一局地图
- `RR_SHOT` / `RR_SHOT_DIR` / `RR_CHIXIU_SHOTS`：截图开关与输出目录

`artifacts/` 已被 Git 忽略：`tests/features/mobile-layout.mjs` 的截图与校验 JSON 写入 `artifacts/verification/`，`tests/features/achievements.mjs` 的截图默认写入 `artifacts/screenshots/achievements/`；其他测试的截图输出由各自环境变量指定，未指定时写到系统临时目录。
