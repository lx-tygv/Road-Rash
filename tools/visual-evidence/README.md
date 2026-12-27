# 视觉证据归档与持续维护面板（`tools/visual-evidence/`）

零依赖（Node.js 22+、Chrome/Edge 无头 + CDP）的视觉证据生成器，用于持续维护
`docs/VFX_UPGRADE.md` §4 / §7（0.3、7）/ §8 的视觉验收证据。

产物写入**已忽略**的 `artifacts/visual-evidence/`（`git add` 不会提交截图、帧序列、
manifest 或日志）；本目录只提交生成器、场景清单、文档与测试。面板入口为
`artifacts/visual-evidence/index.html`，可直接离线打开，无需启动服务器。

## 面板与版本模型（manifest schema v2）

- `manifest.json` 是追加式发布清单：每个 `release`（`r0001`、`r0002`、…）保存该版本的
  `from`（上一版 commit）→ `to`（当前构建 commit，含 dirty 标记）、`scope`（受影响条目与
  捕获范围）、`stages` / `mapPairs` / `sequences` 与 `notes`。
- 初始版本 `r0001` 由旧版 v1 清单无损迁移而来（`2839d85` 基线 → `1880e4e`），文件仍保留
  在 `stages/`、`maps/`、`sequences/` 根布局；后续版本写入 `releases/rNNNN/…`。
- 每次追加版本只拍**当前构建的 after**；before 自动继承历史上该条目最新的 after，因此旧
  版本文件永不覆盖、历史对照持续可用。面板顶部可按版本切换；每个版本有独立
  `data-release-pane`，导航只作用于当前选中版本。
- `reviews/` 保存三轮独立只读评审原始输出（未改写，记录 sha256），面板底部常驻展示。
- 清单顶层同时镜像最新版本数据（`stages` / `mapPairs` / `sequences` / `commits`），兼容旧读取方。

## 常用命令

```bash
# 自动检测视觉变更并追加一个版本（推荐日常使用）
npm run visual:update

# 完整巡检：全部预置舞台/实景/序列 + 所有 live catalog 条目的通用工作台舞台
npm run visual:update:all

# 显式指定条目 / 自定义版本标题（绕过 git diff 检测）
npm run visual:update -- --entries fx.combat.hit --label "命中参数调整"

# 只重建面板 index.html / 校验清单与文件 / 列出所有版本
npm run visual:index
npm run visual:verify
node tools/visual-evidence/capture.mjs list

# 先看计划，不拍图不写盘
node tools/visual-evidence/capture.mjs update --dry-run
node tools/visual-evidence/capture.mjs update --all --dry-run
```

`CHROME_PATH` 可覆盖浏览器路径（默认 Chrome 安装路径）。`--out <dir>` 可指向临时目录做
工具自测（默认 `artifacts/visual-evidence`）。

### 自动检测（`lib/detect.mjs`）

`visual:update` 默认比较「上一版本 `to.commit`」与「当前工作区」：

- `tools/workbench/data/vfx.catalog.json`：逐条比较 `preview` / `anchors` / 质量备注 /
  元数据，生成 `new-entry`、`catalog:preview`、`catalog:anchors` 等原因；删除条目记为
  `removed-entry`。
- `tools/workbench/data/vfx.snapshot.json`：比较 `extracted.params`、`preview`、来源 sha256
  与新增条目。
- 锚点源文件：catalog `anchors[].file` 或 snapshot 来源文件若出现在 `git diff` 列表中，标记
  `source:<file>`。
- 受影响条目通过 `lib/scenarios.mjs` 的 `RACE_COVERS` / 预置 `STAGE_SPECS` / `SEQ_SPECS`
  映射到要重拍的实景/舞台/序列；未命中预置场景的 live catalog 条目会进入**通用舞台**列表。
- 若只有文档/引擎无关文件变化，检测为空则直接退出且不创建空版本。

> 建议在 `node build.mjs` 之后运行 `npm run visual:update`，确保 `Road Rash.html` 与
> `vfx.snapshot.json` 是本次构建的最新状态。

### 捕获内容

| 类型 | 预置内容 | 实现 |
|---|---|---|
| 工作台独立舞台 | 12 组预置 `STAGE_SPECS`（三条试点 + 批次 1–5 代表条目） | 直接打开当前/上一版构建，`previewStage` 配置与原画廊一致（`background=false`、`muted=true`） |
| 通用工作台舞台 | 任意 `preview.mode === 'live' && preview.stage` 的 catalog 条目 | 启动 `tools/workbench/server.mjs`，通过 `preview.html?id=…&capture=1&bg=0&loop=0&sound=0` 的 `__previewSession.retriggerTarget()` 触发后按层等待并冻结；`--all` 时对未预置的 live 条目自动收录；`--no-generic` 可关闭 |
| 实机/对应地图 | 17 组 `RACE_SCENARIOS`（四/五张地图环境、氮气、超频、护盾、武器、紫雷、结算页等） | 真实游戏流程触发（`attack`/命中/boost/overdrive/shield/`triggerPurpleLightning`/`finishNow→results`），high 档采样 |
| 三段节奏序列 | `pilot-a-combat`、`pilot-a-heavy`、`pilot-b-nitro`、`pilot-c-overdrive` 及 5 个 combat 预设 | ultra 档单次连续命中、真实 rAF 推进，在目标仿真龄同帧 canvas 读帧（JPEG）生成 3×3 `contact.png` + `contact.html` + 逐帧 `player.html` + `meta.json`（记录 `relMs`/`simAgeMs`、commit/dirty/sourceTreeHash 与容差校验） |
| 评审原文 | `reviews/round1-needs-fix.md` / `round2-needs-fix.md` / `round3-pass.md` | 初始迁移时保留；后续随工具不重写 |

所有捕获记录 `__game.__fxStats()`（core/secondary/ambient、lights、distortion、draw calls、
postPasses、overflowEvictions、vboRebuilds 等）与 `glErrors`/`errors`；`visual:verify`
会检查清单中每个 before/after/contact/player/meta/review 文件、序列帧以及 `index.html`
中所有相对链接和版本面板是否存在。

## 新增特效条目时

1. 在 catalog 中登记条目并运行 `node build.mjs`（同步 `vfx.snapshot.json`），再按
   `npm run workbench:check` 通过。
2. 运行 `npm run visual:update`：
   - 若条目属于已有 `RACE_COVERS` 前缀（如 `fx.combat.*`、`env.*`、`post.*`），对应实景
     组会自动重拍；
   - 若条目没有预置场景，live 条目会被自动收录到通用工作台舞台（`auto__<id>`）；
   - **image-only**（无 live 舞台）条目会在版本 `scope.affectedEntries` 中记录，但无截图。
3. 若要为特殊条目增加更精确的工作台/实机/序列镜头，在 `lib/scenarios.mjs` 补充
   `STAGE_SPECS` / `RACE_SCENARIOS` / `SEQ_SPECS`（含 `covers`、触发脚本、采样时长），
   再运行 `npm run visual:update -- --entries <id>`。
4. 运行 `npm run visual:verify` 确认 `errors=0`；提交时只提交源码/场景清单/文档变更，
   **不要提交 `artifacts/`**。

## 目录

```
tools/visual-evidence/
├─ capture.mjs            # CLI：update/all/index/verify/migrate/list
├─ lib/
│  ├─ browser.mjs         # CDP 客户端、Chrome 启动、游戏引导、waitFor/sleep
│  ├─ scenarios.mjs       # 预置舞台/实景/序列清单、触发脚本、接触表/播放器模板、RACE_COVERS
│  ├─ detect.mjs          # git diff / catalog / snapshot / 锚点源文件差异检测与计划生成
│  ├─ manifest.mjs        # schema v2 迁移、版本创建、资产路径解析、verifyEvidence
│  ├─ capture.mjs         # 舞台/实景/序列/通用工作台舞台捕获实现
│  └─ index-render.mjs    # 静态离线面板 index.html 渲染（版本切换/导航/评审常驻）
└─ README.md
```

测试：`node tests/features/visual-evidence-tool.mjs`（零浏览器快速单元测试：v1→v2 迁移、
版本追加、面板版本面板/链接、verify 缺文件报错、自动检测函数）。

## 限制与口径

- 基线 `r0001` 的 before 来自 `2839d85` 构建；无头环境没有 ffmpeg/ImageMagick，帧序列以
  原始 JPEG + PNG 接触表 + HTML 播放器呈现。
- 通用舞台依赖工作台 `/preview.html` 的 `previewState.status === 'ready'` 与
  `__previewSession.retriggerTarget()`；`previewStageState().stageActive && !fallback` 必须
  为真，否则捕获直接失败（避免把回退全屏场景误记为独立舞台）。
- 通用舞台按层使用保守等待（post 40ms、ui 220ms、env 150ms、shield 720ms、discrete 140ms、
  continuous 650ms）；若新条目需要精确峰值时刻，请加入预置 `STAGE_SPECS`。
- 环境闪电对照两侧都会设置 `lightning=2.2`；护盾实景使用低速长驻留以看清 BUBBLE；
  详细口径见 `artifacts/visual-evidence/README.md`（忽略目录，本地可读）。
- 面板把 `artifacts/` 视为本地可重建缓存；提交记录中只保留生成器与文档，不包含图片。
