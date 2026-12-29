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
- 面板包含由 `tools/workbench/data/vfx.catalog.json` 驱动的「全量特效目录」离线视图：渲染
  `index.html` 时内嵌 catalog 全部条目与每个 release 的精确覆盖映射（`#veCatalogState`），
  按真实特效种类分组（氮气 fxBoost / 武器 weapon / 战斗 fxCombat / 光环 fxAura / fx / post /
  env / ui）。页面离线渲染，不会在运行时 fetch；搜索框按 ID / 中文名 / en / summary / trigger /
  tags 过滤，搜索时忽略分类与状态筛选以便任意 catalog ID 都能搜到，清空搜索恢复全部。
- 目录条目状态按当前选中 release 动态计算：
  - **已捕获**：该 release 的 `stages`（含通用舞台）/ `mapPairs` / `sequences` 精确覆盖了该 ID，
    显示卡片 ID 并可点击跳转到当前版本对应卡片；
  - **仅占位**：`preview.mode === 'image-only'`，无截图，必须展示 catalog 给出的非空占位原因；
  - **未捕获**：live 条目在当前 release 没有实际捕获卡片（切到未覆盖它的版本时如实显示，
    不伪造覆盖）。
- 旧四大捕获分类导航（stages/sequences/maps）仍是捕获方式分组，全量目录按特效种类独立分组，
  两者互不替代；导航新增「全量特效目录」入口。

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
| 工作台独立舞台 | 34 组预置 `STAGE_SPECS`：8 组基础条目（三条试点 + 批次 1–5 代表条目）+ **26 组 cosmetic 预设专属卡** | 直接打开当前/上一版构建，`previewStage` 配置与原画廊一致（`background=false`、`muted=true`）；每个 cosmetic 预设（fxBoost 8 / weapon 7 / fxCombat 6 / fxAura 5）有独立 spec，`equip:{slot,id}` 真正装备该 preset 后捕获，卡片标题带「中文名 · preset id」，覆盖仅记该精确 ID |
| 通用工作台舞台 | 任意 `preview.mode === 'live' && preview.stage` 的 catalog 条目 | 启动 `tools/workbench/server.mjs`，通过 `preview.html?id=…&capture=1&bg=0&loop=0&sound=0` 的 `__previewSession.retriggerTarget()` 触发后按层等待并冻结；`--all` 时对未预置的 live 条目自动收录；`--no-generic` 可关闭 |
| 实机/对应地图 | 17 组 `RACE_SCENARIOS`（四/五张地图环境、氮气、超频、护盾、武器、紫雷、结算页等） | 真实游戏流程触发（`attack`/命中/boost/overdrive/shield/`triggerPurpleLightning`/`finishNow→results`），high 档采样 |
| 三段节奏序列 | `pilot-a-combat`、`pilot-a-heavy`、`pilot-b-nitro`、`pilot-c-overdrive` 及 5 个 combat 预设 | ultra 档单次连续命中、真实 rAF 推进，在目标仿真龄同帧 canvas 读帧（JPEG）生成 3×3 `contact.png` + `contact.html` + 逐帧 `player.html` + `meta.json`（记录 `relMs`/`simAgeMs`、commit/dirty/sourceTreeHash 与容差校验） |
| 评审原文 | `reviews/round1-needs-fix.md` / `round2-needs-fix.md` / `round3-pass.md` | 初始迁移时保留；后续随工具不重写 |

所有捕获记录 `__game.__fxStats()`（core/secondary/ambient、lights、distortion、draw calls、
postPasses、overflowEvictions、vboRebuilds 等）与 `glErrors`/`errors`；舞台捕获还会校验孤立
预览已激活（`preview.enabled && preview.isolated && target` 匹配）以及 `equip` 成功（返回
 true 且装备 loadout 对应 slot/id 一致），同时记录在清单中。
- `visual:verify` 保留文件/链接/版本面板完整性校验，并新增严格检查：
  1. **陈旧检查**：最新 release 的 `to.commit`（去掉 ` dirty` 后缀）必须等于当前仓库 HEAD，
     顶层 `manifest.currentCommit` 必须等于该 commit；工作区 dirty 或 release 标记 dirty 也报错，
     错误信息包含 latest 与 HEAD 的 hash（无 git 仓库时同样报错）；
  2. **覆盖率检查**：最新 release 必须用**精确 ID** 覆盖 catalog 中每一个 live 条目（出现在
     `stages` / `mapPairs.scenarios[].covers.exact` / `sequences` 的实际捕获覆盖里，前缀/通配
     不参与覆盖）；缺失时非 0 退出并列出全部缺失 ID；`image-only` 条目必须有明确非空占位原因
     （`preview.reason/note/...` 或条目 `notes` 等），缺原因同样报错并列出 ID；
  3. **目录完整性检查**：生成的 `index.html` 必须包含全部 catalog 条目的
     `data-catalog-id`，且每个 image-only 条目块标记为 `placeholder` 并展示其原因；缺失报错。
- 内部增量捕获后的校验会临时跳过新鲜度与覆盖率（增量版本本就不承诺全覆盖），但 CLI `verify`
  始终执行完整严格检查；页面目录状态与跳转按当前选中版本计算，未捕获的 live 条目或旧版本
  不会伪造覆盖，image-only 条目始终为「仅占位 + 原因」。

## 新增特效条目时

1. 在 catalog 中登记条目并运行 `node build.mjs`（同步 `vfx.snapshot.json`），再按
   `npm run workbench:check` 通过。
2. 运行 `npm run visual:update`：
   - 非 cosmetic 条目若属于 `RACE_COVERS` 前缀（如 `fx.combat.*`、`env.*`、`post.*`），只用于
     选择要重拍的实景组；覆盖统计只看各场景 `covers.exact` 的精确 ID，前缀不会把不相关条目算作已覆盖；
   - 若 live 条目没有预置场景，会被自动收录到通用工作台舞台（`auto__<id>`）；
   - **image-only**（无 live 舞台）条目会在版本 `scope.affectedEntries` 中记录，无截图，但必须在
     catalog 中给出非空占位原因（`preview.notes`/`preview.reason` 等），否则 `visual:verify` 失败。
3. **新增 cosmetic 预设（关键流程）**：
   - 每个 cosmetic 预设必须有自己的独立 `STAGE_SPEC`：在 `lib/scenarios.mjs` 的
     `COSMETIC_STAGE_DEFS` 增加一条（`slot` 为 `fxBoost`/`weapon`/`fxCombat`/`fxAura`、
     `kind` 对应 boost/weapon/combat/aura、`preset` 为 catalog 中的 preset id、中文名 `name`），
     并同步 catalog/snapshot；
   - **禁止**用 `RACE_COVERS` 前缀/通配把 `cos.boost.*`、`cos.weapon.*` 等 cosmetic 前缀映射到
     共享默认卡（测试会断言不存在此类规则）；每个 preset 的覆盖只来自它自己的专属卡精确 ID；
   - 若新增 preset 未配 `STAGE_SPEC`，`node tests/features/visual-evidence-tool.mjs` 会直接失败，
     防止静默漏拍。
4. 若要为特殊条目增加更精确的实机/序列镜头，在 `lib/scenarios.mjs` 补充 `RACE_SCENARIOS` /
   `SEQ_SPECS`（含 `covers.exact`、触发脚本、采样时长），再运行
   `npm run visual:update -- --entries <id>`。
5. 运行 `npm run visual:verify`（必须在干净且已提交的 HEAD 上执行；最新 full release 需精确覆盖
   全部 live 条目）确认 `errors=0`；提交时只提交源码/场景清单/文档变更，**不要提交 `artifacts/`**。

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
版本追加、面板版本面板/链接、verify 缺文件报错、自动检测函数；并覆盖：191 条 catalog 全量
渲染/搜索/分组/占位原因、snapshot 与 catalog 的 26 个 cosmetic preset 必须有唯一独立
`STAGE_SPEC`（含新增 preset 缺 spec 的夹具模拟）、`RACE_COVERS` 禁止 cosmetic 前缀映射、
verify 的 fresh 完整夹具通过 / stale commit 与 dirty 失败 / 缺 live 覆盖失败 / image-only
缺原因失败 / index 缺 catalog 条目失败）。注意：在本 lane 的真实旧 `artifacts/visual-evidence`
上运行 `node tools/visual-evidence/capture.mjs verify` 报 stale/缺覆盖属于预期，需要后续刷新
`npm run visual:update:all` 生成新的干净 release 后才会通过。

## 限制与口径

- 基线 `r0001` 的 before 来自 `2839d85` 构建；无头环境没有 ffmpeg/ImageMagick，帧序列以
  原始 JPEG + PNG 接触表 + HTML 播放器呈现。
- 通用舞台依赖工作台 `/preview.html` 的 `previewState.status === 'ready'` 与
  `__previewSession.retriggerTarget()`；`previewStageState().stageActive && !fallback` 必须
  为真，否则捕获直接失败（避免把回退全屏场景误记为独立舞台）。
- 通用舞台按层使用保守等待（post 40ms、ui 220ms、env 150ms、shield 720ms、discrete 140ms、
  continuous 650ms）；若新条目需要精确峰值时刻，请加入预置 `STAGE_SPECS`。
- `verify` 的陈旧/覆盖率检查针对最新 release；它在增量 `update` 捕获结束后的内部校验中会临时
  跳过新鲜度与覆盖率（因为增量版本本就不承诺全覆盖），但 CLI `verify` 始终执行完整严格检查。
- 面板 `index.html` 的目录状态与跳转按当前选中版本计算；未捕获的 live 条目或旧版本不会伪造
  覆盖，image-only 条目始终为「仅占位 + 原因」。
- 环境闪电对照两侧都会设置 `lightning=2.2`；护盾实景使用低速长驻留以看清 BUBBLE；
  详细口径见 `artifacts/visual-evidence/README.md`（忽略目录，本地可读）。
- 面板把 `artifacts/` 视为本地可重建缓存；提交记录中只保留生成器与文档，不包含图片。
