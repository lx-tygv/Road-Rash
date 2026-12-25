# 项目可视化工作台设计文档

> 状态：**已实施**（2026-12-19；初始偏差见 §11，独立特效舞台更新见 §12，静态底图冻结舞台升级见 §13）
> 范围：项目驾驶舱骨架 + 特效档案与演变历史 + 模拟冻结的静态底图独立特效舞台
> 关联文件：`build.mjs`、`package.json`、`src/engine/*`、`tools/workbench/*`、`README.md`

## 1. 目标与非目标

### 目标

- 打开一个本地工作台，就能快速掌握项目结构、地图、构建/测试入口与当前状态。
- 把散落在 `src/engine/`、`src/maps/`、`src/style.css` 中的全部可见特效，整理成可检索、可验证、可追踪的档案。
- 每次迭代自动生成结构化快照，用时间线和 A/B 对比展示新增、删除、参数变化与视觉前后差异。
- 工作台是只读观察层：不耦合进游戏主包，不改游戏源码，不引入 npm 依赖。

### 非目标（MVP 不做）

- 云端部署、账号体系、多人协作。
- 网页内编辑源码/参数、执行构建或测试命令。
- 把工作台耦合进游戏主包或添加常规游玩逻辑（`src/` 仅允许 §12 的最小预览调试钩子，正常游玩不进入该路径）。
- 自动 `git commit` / `git push` / `git merge`。
- 每次构建自动截图。

## 2. 已确认的设计决定

| 主题 | 决定 |
|---|---|
| 工作台形态 | 独立本地工具，放在 `tools/workbench/`，通过 `npm run workbench` 启动 |
| 运行载体 | 零依赖 Node 内置 HTTP 服务，默认只监听 `127.0.0.1` |
| 视觉方向 | 中性开发者工具风格：灰阶、克制、高信息密度，不用霓虹发光装饰 |
| 第一期边界 | 项目驾驶舱骨架 + 特效档案完整模块；不做任务看板/登录/协作 |
| 特效覆盖 | 五层完整覆盖：后处理与镜头、粒子与战斗反馈、25 套换装特效、地图环境与材质、UI/屏幕反馈 |
| 条目粒度 | 两级：系统分组 → 原子子项（可独立调参、验证的最小单元） |
| 数据分工 | 人工语义侧车 + 自动技术抽取；语义字段手写，参数/位置/哈希自动生成 |
| 交互深度 | 列表检索 + 详情 + iframe 实时预览 + 版本对比；不做网页内编辑和命令执行 |
| 实时预览 | 内嵌 iframe + 独立特效舞台（默认背景关、循环开、静音）；仅使用 URL 参数、现有 `__game` 调试 API 与 §12 的最小预览钩子 |
| 预览触发边界 | 无法实时触发的条目降级为静态缩略图并标记；舞台失败自动回退完整场景并提示 |
| 历史机制 | 以 git commit 为时间锚点；自动抽取快照 + 人工 Markdown 迭代日志 |
| 快照生成 | 仅默认全量 `node build.mjs` 自动生成；源码/档案未变则跳过；`--only` / `--out` 不更新快照 |
| 历史图片 | 构建不截图；通过单独命令按需生成 WebP 缩略图并入库 |
| 历史视图 | 时间线 + 任选 A/B 两版并排 + 条目级 diff + 前后缩略图 |
| 迭代日志 | `tools/workbench/data/changelog.md`；条目级备注放在语义侧车中 |

## 3. 总体架构

```text
┌──────────────────────┐      ┌──────────────────────────┐
│ src/**               │─────▶│ tools/workbench/lib/     │
│ Road Rash.html (构建) │      │ extract / snapshot / git │
└──────────────────────┘      └────────────┬─────────────┘
                                           │
┌──────────────────────┐                   ▼
│ data/vfx.catalog.json│──────▶ data/vfx.snapshot.json ──▶ git 历史（每次提交一份）
│ 人工语义侧车          │                   │
└──────────────────────┘                   ├──▶ data/media/<fingerprint>/<id>.webp
                                           │
┌──────────────────────┐                   ▼
│ 浏览器：工作台 SPA    │◀──── HTTP ── tools/workbench/server.mjs
│ 同源 iframe 预览游戏  │────▶ /game/Road Rash.html + 现有 __game API
└──────────────────────┘
```

### 3.1 目录规划

```text
tools/workbench/
├─ server.mjs                 # 零依赖 HTTP 服务（静态文件 + 只读 API）
├─ public/
│  ├─ index.html              # 工作台壳
│  ├─ app.js                  # 路由、数据加载、对比与预览 recipe 执行器
│  └─ style.css               # 中性灰阶工具风格
├─ lib/
│  ├─ extract.mjs             # 语义侧车 + 源码锚点 → 快照
│  ├─ snapshot.mjs            # 快照生成、指纹、去重、写入
│  ├─ diff.mjs                # 条目级/字段级 diff
│  ├─ git.mjs                 # git 历史读取（无 git 时降级）
│  ├─ check.mjs               # 侧车、锚点、覆盖率校验
│  └─ shots.mjs               # 按需缩略图捕获（无头 Chromium + CDP）
└─ data/
   ├─ vfx.catalog.json        # 人工语义侧车（入库）
   ├─ vfx.snapshot.json       # 当前自动快照（入库，内容不变不写）
   ├─ changelog.md            # 人工迭代日志（入库）
   └─ media/<fingerprint>/    # 历史缩略图（按需生成并入库）
```

### 3.2 构建接入

- `build.mjs` 仅在**默认全量构建**（未传 `--only` 且未传 `--out`）且 `Road Rash.html` 写完后调用快照同步。
- 同步逻辑先对比新生成的规范化快照内容与现有 `vfx.snapshot.json`：
  - 相同：不写盘，输出 `workbench snapshot: unchanged`。
  - 不同：写入，输出变更条数，并提示“将快照与本次改动一并提交”。
- 单地图/临时输出构建不触碰快照文件。
- 快照同步失败（例如侧车锚点失效）只打印 warning 并保留旧快照，**不阻断游戏构建**；严格校验由 `npm run workbench:check` 负责。

### 3.3 Git 历史模型

- `vfx.snapshot.json` 是当前快照，随每次有效迭代提交；**不**为每个版本另存一份副本。
- 历史版本通过 `git show <rev>:tools/workbench/data/vfx.snapshot.json` 按需读取；`git log --follow -- <snapshot>` 给出时间线。
- 工作树存在未提交变更时，工作台即时生成一份**临时快照（不写盘）**作为 `working tree` 伪版本，用来对比 HEAD 并提示快照状态。
- 没有 git 或不支持 `git show` 时，降级为仅展示当前快照。
- 缩略图路径使用快照 `fingerprint`：`data/media/<fingerprint>/<entryId>.webp`，历史提交中的快照可直接引用对应的媒体目录。

## 4. 数据模型

### 4.1 五层分类与 ID

| 层 | ID 前缀 | 覆盖内容示例 |
|---|---|---|
| 后处理与镜头语言 | `post.*` | Bloom、Streak、径向模糊、色散、故障切片、速度线、ACES/调色、暗角、受损边缘、慢动作调色、颗粒/扫描线、黑边、受击闪白、镜头抖动/FOV 冲击 |
| 粒子与战斗反馈 | `fx.*` | 9 条粒子原型（14 种 mask，含像素符阵与分叉电弧）、发射器、氮气尾焰与余烬、超频光环/法阵/光柱/轨道粒子、护盾、冲撞、武器附能、命中/格挡/招架、撞车烟雾、雷电、烟花、胎雾、气流线、动态光带 |
| 换装特效 | `cos.*` | 25 套预设：`cos.boost.*`（7）、`cos.combat.*`（6）、`cos.aura.*`（5）、`cos.weapon.*`（7） |
| 地图环境与材质 | `env.*` | 4 张地图的氛围配置、天空/云/月/闪电、湿路面与水洼倒影、GPU 雨、招牌/广告牌故障与全息、建筑窗灯、地图专属主题环境 |
| UI/屏幕反馈 | `ui.*` | 世界伤害数字、连击/近失增益反馈、结果页 Grade 粒子与彩带、标题/横幅故障字、成就 toast、HUD 脉冲与速度表/氮气/暴走动效 |

规则：

- ID 使用稳定小写 slug（如 `post.bloom`、`cos.boost.boost_hellfire`、`fx.lightning.purple-strike`），删除后不复用。
- 引擎已有常量 ID（如 `boost_hellfire`、`wpn_chain`）记录在 `sourceId` 字段，不改变其与原注册表的对应关系。
- 二级结构为 `layer`（系统层）→ `group`（分组）→ 叶条目；界面以分组折叠展示，叶条目为原子档案。

### 4.2 语义侧车 `vfx.catalog.json`

示意条目：

```json
{
  "schemaVersion": 1,
  "entries": [
    {
      "id": "cos.boost.boost_hellfire",
      "layer": "cosmetic",
      "group": "fxBoost",
      "name": "炼狱黑炎",
      "en": "HELLFIRE",
      "summary": "黑曜内芯裹挟赤金火舌的氮气尾焰。",
      "trigger": "装备后氮气加速 / 暴走时从排气管喷发。",
      "tags": ["cosmetic", "mythic", "boost"],
      "status": "active",
      "sourceId": "boost_hellfire",
      "anchors": [
        {
          "file": "src/engine/cosmetics.js",
          "extractor": "cosmeticFx",
          "symbol": "boost_hellfire"
        }
      ],
      "qualityNotes": {
        "ultra": "HDR + 4 级 Bloom，最高粒子上限。",
        "high": "2×MSAA + 3 级 Bloom。",
        "fast": "无 HDR/Streak，粒子上限 700。"
      },
      "preview": {
        "mode": "live",
        "url": "state=race&boost=1&w=1&invuln=1&z=300",
        "steps": [
          { "op": "waitReady" },
          { "op": "setQuality", "id": "ultra" },
          { "op": "skipCountdown" },
          { "op": "unlockAll" },
          { "op": "equip", "slot": "fxBoost", "id": "boost_hellfire" },
          { "op": "keys", "keys": ["Space", "KeyW"], "holdMs": 1400 }
        ]
      },
      "notes": "峰值叠加时需要关注 Bloom 过曝对剪影的影响。",
      "related": ["fx.boost.flame-plume", "post.bloom"]
    }
  ]
}
```

字段约定：

- 人工字段：`name / en / summary / trigger / tags / status / sourceId / anchors / qualityNotes / preview / notes / related`。
- `preview.mode`：`live`（iframe 可交互 + 静态图兜底）或 `image-only`（只显示缩略图/说明）。
- `status`：`active` / `deprecated` / `experimental`；`deprecated` 条目保留在历史中但默认隐藏。

### 4.3 自动抽取器

抽取器根据 `anchors` 定位源码，提取结构化信息并计算内容哈希，支持以下类型：

| extractor | 用途 | 降级策略 |
|---|---|---|
| `cosmeticFx` | 解析 `src/engine/cosmetics.js` 中 `_makeBoostFx / _makeCombatFx / _makeAuraFx / _makeSlashFx` 的配置对象 | 对象形状异常时退回 `range` 文本哈希并报 warning |
| `jsConst` | 提取 JS 顶层常量/对象块（如 `QUALITY_PRESETS`、`MAX_PARTS`） | 同上 |
| `shader` | 提取 GLSL 模板字符串块（如 `FS_COMPOSITE`、`FS_PARTICLE`、`FS_ROAD`） | 文本归一化后哈希 |
| `atmosphere` | 提取地图定义中的 `atmosphere` 块 | 同上 |
| `cssBlock` | 提取 `@keyframes` 或指定 CSS 规则块 | 文本归一化后哈希 |
| `range` | 通用源码区间（起止匹配模式），适合复杂事件函数 | 只产出 `$text` 参数与哈希，diff 按文本行展示 |

统一产出：

- `params`：可结构化时输出 JSON 对象；否则 `{ "$text": "归一化源码文本" }`。
- `sources`：`[{ file, startLine, endLine, sha256 }]`，用于详情展示源码定位与跨版本 diff。
- 锚点找不到、匹配到多处或解析报错时，条目带 `validation.ok=false`，严格校验失败，常规构建只 warning。

### 4.4 快照 `vfx.snapshot.json`

```json
{
  "schemaVersion": 1,
  "fingerprint": "sha256:...",
  "entries": {
    "cos.boost.boost_hellfire": {
      "id": "cos.boost.boost_hellfire",
      "layer": "cosmetic",
      "group": "fxBoost",
      "name": "炼狱黑炎",
      "en": "HELLFIRE",
      "summary": "...",
      "trigger": "...",
      "tags": ["cosmetic", "mythic", "boost"],
      "status": "active",
      "sourceId": "boost_hellfire",
      "qualityNotes": { "ultra": "...", "high": "...", "fast": "..." },
      "preview": { "mode": "live", "url": "...", "steps": [] },
      "notes": "...",
      "related": [],
      "extracted": {
        "params": {},
        "sources": [{ "file": "src/engine/cosmetics.js", "startLine": 425, "endLine": 433, "sha256": "..." }]
      },
      "validation": { "ok": true, "warnings": [] }
    }
  },
  "coverage": {
    "layers": { "post": 12, "fx": 28, "cosmetic": 24, "env": 16, "ui": 12 },
    "cosmeticPresets": { "expected": 25, "mapped": 25 }
  }
}
```

- 快照不写入时间戳等易变字段；指纹由规范化条目内容计算，内容相同则指纹相同。
- 文件排序与 JSON 缩进固定，保证 diff 可读、去重可靠。

## 5. 页面与交互

### 5.1 外壳

- 左侧导航：概览 / 特效档案 / 演变历史 / 迭代日志。
- 顶栏状态：分支与 HEAD 短哈希、快照状态（`clean` / `working tree` / `stale` / `error`）、条目总数、最近更新。
- 视觉：中性灰阶（无霓虹光晕/发光描边），系统色偏中性蓝；默认跟随系统明暗，也可手动切换浅/深主题；卡片、表格、代码块保持工具型排版。

### 5.2 概览

- 项目摘要：名称、简介（从 `package.json` / `README.md` 提取基础元信息）。
- 地图列表与规模：4 张地图名称、长度、区域/赛段数（从 `src/maps/` 与 `registry.js` 读取）。
- 构建与测试：列出 `npm run build / test:smoke / test:features / test:perf / workbench / workbench:shots / workbench:check`。
- 当前快照概况：五层条目数量、最近一次快照变更摘要、快照是否落后/脏。
- 最近迭代：最新几条 git commit 与 changelog 条目入口。

### 5.3 特效档案

- 左侧筛选：五层分组、标签、状态、预览类型（live/image-only）、仅看最近变更。
- 搜索：名称、ID、英文名、trigger、tag、sourceId。
- 卡片列表：名称、ID、分组、摘要、缩略图/预览标记、最近变更标记。
- 详情面板：
  - 语义信息：名称、说明、触发条件、标签、关联条目、备注。
  - 实时预览：同源 iframe 加载 `/game/Road Rash.html`，按 recipe 执行；支持点击画面交互、重新运行 recipe、新窗口全屏；失败或无 live recipe 时显示缩略图与原因。
  - 参数与画质：自动抽取参数表；`ultra / high / fast` 差异说明。
  - 源码定位：文件 + 行号 + 哈希前 8 位，可展开查看该区间源文（只读）。
  - 历史：该条目最近变更版本列表，可跳到对应 A/B 对比。

### 5.4 演变历史

- 时间线：按提交倒序排列；节点显示日期、短哈希、提交标题、changelog 摘要、变更条目数；支持选 A/B 两版（默认上一版 vs 当前版）。
- 差异总览：新增 / 删除 / 修改条目计数与列表；可按层筛选。
- 条目 diff：字段级改动（语义字段、`params` 逐字段、源码行号/哈希、preview、qualityNotes），源码或 `$text` 改动以行级 diff 展示。
- 视觉对比：若两版对应 fingerprint 下均有缩略图，并排显示；缺失时显示占位与生成提示命令。
- 工作树模式：当前工作树相对 HEAD 未提交时，提供 `HEAD → working tree` 对比。

### 5.5 迭代日志

- 渲染 `data/changelog.md`，按版本分组展示。
- 约定格式（解析约定，不是严格强校验）：

```md
## 2026-12-20 — fix: calm peak VFX stacking (d5fc908)

- Effects: `post.bloom`, `fx.boost.flame-plume`
- Why: 峰值叠加时主体剪影被泛光吞没。
- Verification: `node tests/features/near-miss.mjs` 通过；截图对比见 `cos.boost.boost_hellfire`。
```

- 标题行解析日期、标题与可选 commit 短哈希；条目中的反引号 ID 自动链接到档案条目。

## 6. 实时预览 recipe 与缩略图

### 6.1 recipe 执行器

- 仅在同源 iframe 中加载本地构建后的 `Road Rash.html`，等待 `contentWindow.__game` 就绪。
- 只允许白名单操作，不执行任意 JS、不访问网络：

| op | 映射 |
|---|---|
| `waitReady` / `wait` | 等待调试对象就绪或指定毫秒 |
| `setQuality` | `__game.setQuality(id)` |
| `start` / `skipCountdown` / `warp` | `__game.start / skipCountdown / warp` |
| `unlockAll` / `equip` | `__game.unlockAllAch()` / `__game.equipCosmetic(slot, id)`（仅作用于预览源自己的 localStorage） |
| `previewRiderFx` | `__game.previewRiderFx(kind)` |
| `lightning` | `__game.triggerPurpleLightning(__game.G.player)` |
| `finishNow` / `results` | `__game.finishNow()` / `__game.results()` |
| `keys` | 向 iframe 派发指定 `KeyboardEvent` 并持续 `holdMs` |
| `setFx` | 向 `G.fx` 白名单键写入数值（如 `chroma / glitch / flash / hitFlash / damageFlash / shake`） |
| `setPlayer` | 向玩家白名单键写入数值（如 `overdriveT / health / nitro / ramT / shieldT / weaponCharges`） |
| `waitState` | 等待 `G.state` 等于目标值 |

- 无法用以上白名单表达的条目，标记 `preview.mode = "image-only"`，不强行扩展游戏代码。
- iframe 与工作台同源同端口，预览保存进度与正常从 `file://` 打开的游戏 localStorage 隔离；详情页提供“重置预览存档”按钮。

### 6.2 缩略图生成

- 命令：`npm run workbench:shots -- [--changed|--all|--id <id>] [--scene]`。
- 实现：临时起本地服务 + 按现有测试约定寻找无头 Chromium（`CHROME_PATH` 优先，回退 Chrome/Edge 默认路径），通过 CDP 打开 `/preview.html?id=<id>...`，执行完整 recipe；默认等待独立特效舞台就绪（背景关、静音、无控件），`--scene` 捕获完整背景场景。等待稳定后以 `960×540`、WebP 质量约 78 截取画面。详见 §12.4。
- 输出：`data/media/<当前快照 fingerprint 去 sha256: 前缀的 64hex>/<entryId>.webp`。
- 默认 `--changed`：对比 HEAD 快照，仅捕获新增或修改且变化的条目；无 HEAD 快照时退化为 `--all`。缺少浏览器时给出明确报错，不影响构建。
- 媒体文件随仓库提交；`artifacts/` 仍只放临时输出，不入库。

## 7. HTTP 服务与 API

- 启动：`npm run workbench` → `node tools/workbench/server.mjs`；默认 `127.0.0.1:4173`，可用 `WB_PORT` 或 `--port` 覆盖。
- 所有接口只读 GET，不做 POST/文件写入/命令执行；严格校验请求路径防目录穿越。

| 路由 | 说明 |
|---|---|
| `/` | 工作台静态页面与资源 |
| `/game/` | 以同源方式提供根目录 `Road Rash.html`（只读流式返回） |
| `/preview-controller.js` | 共享预览舞台控制器模块（详情页与 `preview.html` 复用） |
| `/preview.html` | 独立预览页（精简控件、URL 参数 `id/bg/loop/sound/preset/style/postmode/controls/capture`；与详情页共享 `/preview-controller.js`） |
| `/api/plates` | 静态底图清单 `tools/workbench/data/plates.json`（no-store） |
| `/api/plates/<layer>/<file>.webp` | 静态底图读取（仅允许清单中的 `post|env|hud` 场景，拒绝遍历/未知场景） |
| `/api/overview` | 项目摘要、地图、脚本、HEAD/分支、快照状态 |
| `/api/catalog` | 当前语义侧车 + 自动快照合并后的完整条目 |
| `/api/history` | 触碰过快照/日志/媒体的提交列表与摘要 |
| `/api/snapshot?rev=<hash|HEAD|work>` | 指定版本快照（`work` 为当前临时快照） |
| `/api/diff?a=<rev>&b=<rev>` | 条目级与字段级 diff |
| `/api/changelog` | 解析后的迭代日志 |
| `/api/media/<fingerprint>/<id>.webp` | 缩略图读取（仅允许安全文件名） |

- 工作台打开时若发现当前临时快照与 `vfx.snapshot.json` 不一致，顶栏显示 `snapshot outdated`，提示重新运行 `node build.mjs`，不自动覆盖文件。

## 8. 命令、文档与校验

### 8.1 npm scripts

```json
{
  "workbench": "node tools/workbench/server.mjs",
  "workbench:shots": "node tools/workbench/lib/shots.mjs",
  "workbench:plates": "node tools/workbench/lib/capture-plates.mjs",
  "workbench:check": "node tools/workbench/lib/check.mjs"
}
```

### 8.2 文档更新

- 实现时同步更新 `README.md`（目录结构、命令、工作台入口）。
- 本文档状态从“草案，待确认后实施”改为“已实施”，并补充实际偏差。
- 若新增测试路径或流程，按 `AGENTS.md` 约定放到对应 `tests/` 子目录。

### 8.3 校验与测试

- `npm run workbench:check`：
  - 侧车 JSON 结构、ID 唯一性、必填字段、状态枚举、preview op 白名单。
  - 全部 anchor 可定位且无多义匹配。
  - 覆盖率：25 套换装预设全部有对应条目（7 尾焰 / 6 战斗 / 5 光环 / 7 武器斩击）；4 张地图 atmosphere 条目存在。
  - 快照中所有条目 `validation.ok === true`。
- 新增 `tests/features/workbench.mjs`（无头浏览器 + CDP，零依赖，遵循现有测试风格）：
  - 默认构建生成快照且重复构建不写盘；`--only/--out` 构建不触碰快照。
  - 启动服务并访问关键 API；页面能渲染概览、档案列表、历史 A/B 对比与 changelog。
  - 预览 recipe 至少验证一个 live 条目（如换装尾焰）可加载并触发无页面错误，一个 image-only 条目显示降级占位。
- 由于不改 `src/`，不要求重跑性能基线；但需执行 `node --check` 于新增脚本及 `node build.mjs` 确认主产物仍正常生成。

## 9. 验收标准

1. `npm run workbench` 启动零依赖本地服务，浏览器打开即可看到概览与快照状态。
2. 特效档案覆盖五层且 25 套换装预设映射完整；可搜索、按层/组/标签筛选。
3. 详情页展示语义、抽取参数、源码定位、画质档说明与本地源码节选。
4. live 条目可一键在 iframe 进入对应状态并交互；不可触发条目有明确标记与静态图占位，不改游戏源码。
5. 历史页能任选两版并排查看条目级/字段级 diff 与前后缩略图；工作树变更可与 HEAD 对比；changelog 页面可读且能跳转条目。
6. 默认 `node build.mjs` 仅在内容变化时更新快照；临时构建不污染快照；不会自动 git commit。
7. `npm run workbench:shots -- --changed` 可生成版本化 WebP 缩略图并入库。
8. `npm run workbench:check` 与新增工作台测试通过；无新增 npm 依赖；`Road Rash.html` 主产物保持正常生成。

## 10. 风险与应对

| 风险 | 应对 |
|---|---|
| 源码重构导致 anchor 失效 | `workbench:check` 报错 + 构建 warning；侧车集中在单一 JSON，修锚点成本低 |
| 无法自动解析复杂函数的参数 | 使用 `range` 文本快照兜底，diff 仍能发现源码变化；逐步增加专属 extractor |
| 部分效果无法仅靠现有 `__game` 触发 | 标记 `image-only` 或用 `setFx/setPlayer/keys` 组合近似；后续若确需精确触发，再单独确认是否加桥接 |
| 缩略图导致仓库膨胀 | 仅按需生成变更条目，960×540 WebP 质量约 78；不随默认构建截图 |
| 自动快照引发忘记提交 | 构建输出明确提示；工作台顶栏显示 working tree / outdated 状态；不代用户提交 |
| 无 git 环境 | 历史页降级为仅当前快照 + changelog |
| 无 Chrome/Edge | 仅 `workbench:shots` 报错提示，工作台与构建不受影响 |

## 11. 实施记录与实际偏差（2026-12-19）

- **实施规模**：`vfx.catalog.json` / `vfx.snapshot.json` 共 185 条：`post` 15、`fx` 40、`cosmetic` 24、`env` 60、`ui` 46；其中 live 163、image-only 22。24 套换装映射 6/6/5/7，4 张地图 atmosphere 全部存在。`workbench:check` 通过。
- **Windows 媒体路径**：快照 `fingerprint` 仍为 `sha256:<64hex>`，但磁盘目录与 URL 使用去掉 `sha256:` 的 `<64hex>`（Windows 不允许路径含冒号）：`tools/workbench/data/media/<64hex>/<id>.webp`、`/api/media/<64hex>/<id>.webp`。历史/当前版本缺失缩略图时按版本回退到最近的历史 fingerprint。
- **新增只读接口**：`GET /api/source?rev=<hash|HEAD|work>&file=src/...&start=<n>&end=<n>` 返回 `{ rev, resolvedRev, file, startLine, endLine, sha256, text, truncated }`，文件限制 `src/**`，上限 500 行 / 128 KiB（超出 413 `RANGE_TOO_LARGE`）；用于详情页只读源码展开与历史源码查看。
- **扩展预览白名单**：在文档表外加入现有 `__game` 方法：`openWardrobe(tab?, slot?)`、`closeWardrobe`、`unlockAch(id, diff?)`（`diff` 为 `standard|hell`）、`resetAch`、`clearAchToasts`。`openWardrobe/closeWardrobe` 以 `G.state==='title'` 与抽屉 DOM 状态判定；`resetAch/clearAchToasts` 仅作用于预览源。未新增游戏桥接、未修改 `src/`。
- **Recipe 细化**：`setFx` 白名单键为 `shake, hitStop, slowMo, flash, hitFlash, glitch, chroma, letterbox, fade, damageFlash, lightning, camKick, boostVis, overdriveFlash`；`setPlayer` 键为 `overdriveT, overdrive, health, nitro, ramT, shieldT, weaponT, weaponCharges`；`keys` 仅允许游戏控制键并保证 `keyup` 释放；`preview.url` 仅接受相对 query string。
- **neon atmosphere**：不改 `src/`，`env.neon.atmosphere` 使用 `range` 锚定 `src/engine/main.js` 的默认 fallback 区域，`env.neon.sky` 用 `jsConst` 锚定 `NEON_SKY`；`workbench:check` 的 4/4 按存在 `env.<mapId>.atmosphere` 条目判断。
- **快照数据**：`jsConst` 标量/字符串/数组统一归入 `params` 对象（非 plain object 包装为 `{ value }`），`params` 始终为对象；`sources.sha256` 为 LF 归一化原文哈希；快照规范化按对象键递归排序、entries 按 id 排序、tags/related 排序。
- **构建同步**：`build.mjs` 仅在未传 `--only`/`--out` 时同步；校验失败/读取失败/写盘失败只 warning 并保留旧快照，退出码 0；重复构建不写盘并输出 `workbench snapshot: unchanged`。
- **缩略图**：`npm run workbench:shots` 默认 `--changed`（仅 `preview`/`extracted` 变化，无 HEAD 快照退化为全部 live）；`--id` 支持重复或逗号分隔；image-only 跳过并汇总；首批入库 `cos.boost.boost_hellfire` 与 `post.bloom` 两个代表性 WebP（960×540 WebP 质量 78）。
- **服务端/测试**：`/api/overview` 地图数据从 `src/maps/*.js` + `registry.js` 解析；`/api/catalog.snapshot.coverage` 返回快照原始 `{ layers, cosmeticPresets }`（`/api/overview.snapshot.coverage` 为扁平层计数）；新增 `tests/features/workbench.mjs` 已纳入 `npm run test:features`，使用 `artifacts/workbench/` 下的隔离夹具与截图证据。
- **文档与依赖**：同步更新 `README.md`、`package.json` scripts；零新增 npm 依赖；`src/` 未改动。

## 12. 独立特效舞台更新（2026-12-19）

> 依据 `artifacts/workbench/STAGE_PLAN.md` 的 Q1–Q20 确认结论落地；本节记录实际实现与偏差。

### 12.1 默认行为与数据模型

- **覆盖范围**：163 条 live 条目全部写入显式 `preview.stage`（post 15 / fx 31 / cosmetic 24 / env 60 / ui 33；discrete 79 / continuous 84）；22 条 image-only 保持原样，不含 `preview.stage` 且继续显示静态占位与原因。
- **默认值**：独立舞台背景关、循环开、声音静音；`loopMs` 允许 300–10000ms（缺省 2000）；偏好 key 为 `localStorage.workbench.preview`，结构 `{ background:boolean, loop:boolean, sound:boolean }`，默认 `{false,true,false}`，不记录播放进度；非法 JSON 回退默认，写入失败静默降级。
- **`preview.stage` schema**：`kind`（`discrete|continuous`）、`target`（必须等于条目 id）、可选 `loopMs`、`carrier`（`none|rider|weapon|rider+weapon`，仅 fx/cosmetic）、`components`（仅 env，非空）、`context` / `targetSelector` / `contextSelector`（仅 ui，selector 禁止 `<>` 等字符）、`retrigger`（最多 16 条白名单 recipe 步骤）。
- **env 组件词表**：`sky, stars, clouds, moon, lightning, rain, road, road-puddles, road-lane, road-tunnel, road-finish, city, city-windows, city-shop, city-neon, signs, boards, board-glitch, board-holo, board-warning, board-ring, holo, props, maglev, atmosphere, theme`。
- **ui context 词表**：`world-pop, banner, feed, hud, title, countdown, finish, results, toast, wardrobe`，并在 `vfx.catalog.json` 中为每条 ui live 指定 `contextSelector` / `targetSelector`（如 `#banner`、`#feed`、`#wardrobe-drawer`、`.ach-toast` 等）。
- **校验/快照**：`extract.mjs` 的 `validatePreview/validateStage` 强制 live 必须有合法 stage、image-only 禁止 stage；`check.mjs` 输出 `stages: 163/163 live staged (...)`；`snapshot.mjs` 在 live 条目快照中保存克隆后的 `stage`；`build.mjs` 校验失败时只 warning 保留旧快照。
- **锚点/指纹**：`src/engine/render.js` 增加预览掩码后，更新 `env.city.facade-neon` range 锚点的结束模式为带 `uMaskNeon` 的新源码行；新快照 fingerprint 为 `sha256:4db542c69ea29a10761b532a3ff3517b146fd3f7c007fd56bb9b106d5985de67`，旧 `3e1ee7dc...` 媒体目录已删除。

### 12.2 `src/` 最小预览钩子

- **`src/engine/render.js`**：新增仅预览使用的 `PREVIEW` 状态（默认 `enabled:false`）；sky/road/city/board 着色器增加掩码 `uMaskStars/uMaskClouds/uMaskMoon/uMaskLightning`、`uMaskPuddle/uMaskLane/uMaskTunnel/uMaskFinish`、`uMaskWindows/uMaskShop/uMaskNeon`、`uModeFilter`；新增全屏 `FS_PREVIEW_CARD`（mode 0 中性后处理测试卡含 `uShake/uFovKick`，mode 1 env 深色底+极简地平线/网格，mode 2 深色棚拍底）与 `drawPreviewEnvStage`（按 `components` 渲染 sky/rain/road/city/props/boards/signs/holo 等）；背景关时使用更轻的 clear 色。
- **`src/engine/main.js`**：`buildCamera` 在背景关的 fx/cosmetic 使用棚拍取景；新增 `drawPreviewCarrier`（真实 racer/weapon）与 `drawPreviewMaglev`；`renderFrame` 仅在 `PREVIEW.enabled` 且背景关时走预览分支（ui 清灰底、post 测试卡、env 网格+目标组件、fx/cosmetic 棚拍+载体+围巾 `drawScarves`+粒子）；背景开或正常游玩路径保持原渲染。
- **静音/恢复**：`previewStage` / `previewSetMuted` 同步 `AUDIO.muted` 与 `AUDIO.master.gain`（0.0001/0.8）；`previewStage(null)` 清除舞台并恢复音频状态；`src/engine/audio.js` 的 `_audioPrepare` 按当前 `muted` 初始化 master 增益，`SFX.engine/engineIdle` 在 `AUDIO.muted` 时把引擎增益归零并提前返回，避免怠速/引擎合成音绕过静音。
- **暴露的调试 API**（仅工作台调用）：`__game.previewStage(cfg|null)`、`previewStageState()`、`previewSetMuted(v)`、`previewResetEffect(opts)`、`previewRetriggerStage(stage)`。UI 隔离通过注入 `#wb-preview-stage-style` CSS 切换真实 DOM 节点可见性（`html.wb-pv-stage` / `wb-pv-bg-off` / `wb-pv-bg-on` / `wb-pv-ui`，`data-wb-stage/wb-bg/wb-target`），不复制样式、不修改正常游玩逻辑。

### 12.3 共享预览控制器与控件

- **`tools/workbench/public/preview-controller.js`**：新增 `PreviewSession`（详情页与 `preview.html` 共用，零依赖），负责加载、完整执行原 recipe、应用/切换舞台、循环调度、暂停/恢复、静音、重播、回退与销毁。启动时先执行完整 `preview.steps` 再呈现舞台，确保背景开/关共享同一游戏状态。
- **循环/重触发**：仅 `stage.kind === 'discrete'` 自动循环，按 `stage.loopMs` 原地调用 `previewResetEffect` + `stage.retrigger`（ui 走 `previewRetriggerStage`），不重载 iframe、不重跑 recipe；连续型保持连续播放。点击舞台、从头播放均走原地重触发；循环关闭后停止定时器但点击仍可重播；暂停冻结 `__game.freeze(true)` 并注入 `animation-play-state: paused` CSS，恢复后继续。
- **背景无缝切换**：`setBackground` 在同一 iframe 调 `__game.previewStage({...current, background:next})`，不重载、不重置进度/迭代/暂停状态；`effectiveBackground` 在 fallback 时固定为 `true`。
- **回退**：舞台配置无效或运行失败时 `previewStage(null)`，自动重试完整原 recipe（不启用舞台），成功后显示“已回退完整场景”徽标与原因；原 recipe 也失败则状态为 `error`，显示原因可重试，不显示假 `ready`。回退循环在同一 iframe 内重新执行原 recipe（不重载整场游戏）；详情页恢复 `ready` 时同时恢复被错误遮罩隐藏的 frame / 点击层可见性。运行中切换背景偏好在 recipe 结束后用 `appliedBackground` 补齐，保证同一状态呈现一致。
- **详情页 DOM 钩子**：保留 `#preview-frame`、`#preview-status`、`#preview-run`、`#preview-reset`、`#preview-open`、`#preview-placeholder`、`#preview-fallback`；新增 `#preview-frame-wrap`、`#preview-click-layer`、`#preview-bg`、`#preview-loop`、`#preview-play`、`#preview-sound`、`#preview-stage-summary`、`#preview-fallback-badge`、`#preview-note`。`#preview-status` 通过 `dataset.state/stage/fallback/paused/iterations` 暴露状态；`#preview-stage-summary` 显示“独立舞台 · 离散重触发 · 2000ms”或“独立舞台 · 连续播放”等摘要；`recipe / stage` JSON 详情完整展示。
- **`preview.html`**：默认纯特效舞台+精简控件条（`#preview-bg/#preview-loop/#preview-play/#preview-restart/#preview-sound/#preview-fallback-badge/#preview-status` 与 `#preview-click-layer`）；URL 参数 `id`（必填）、`bg=0|1`、`loop=0|1`、`sound=0|1`、`controls=0` 隐藏控件条、`capture=1` 确定性单次捕获（强制 bg=0/loop=0/sound=0、隐藏控件条与点击层）。状态协议继续暴露 `window.__previewState` 与 `document.documentElement.dataset.previewStatus/previewMode/previewBackground/previewLoop/previewFallback/previewIterations`。
- **服务端**：`STATIC_FILES` 新增 `/preview-controller.js`；其余只读 API 不变。

### 12.4 缩略图与媒体

- `shots.mjs` 默认导航 `/preview.html?id=<id>&controls=0&bg=0&loop=0&sound=0&capture=1`，等待 `previewStatus=ready` 并校验 `stageActive === true`、`fallback === false`、`effectiveBackground !== true`（若回退则报错，不把完整场景冒充独立舞台缩略图）；截图 960×540 WebP quality 78，校验 RIFF/WEBP。
- 新增 `--scene`：导航 `controls=0&bg=1&loop=0&sound=0`，捕获完整场景（要求 `effectiveBackground === true`，回退场景也可捕获），同样 960×540 WebP；帮助文案已更新。
- `--changed` 语义保持：对比 HEAD 快照中 `preview`（含新增 `stage`）或 `extracted` 变化的 live 条目，无 HEAD 快照退化为全部 live，image-only 跳过并汇总。
- 按 Q11 删除旧 fingerprint 目录 `3e1ee7dc...` 下 2 张旧图，并用新快照重生成 `4db542c6.../cos.boost.boost_hellfire.webp` 与 `post.bloom.webp`（960×540 WebP q78，独立舞台背景关静音）；后续重生成以新 fingerprint 目录为准。

### 12.5 验证与测试

- `tests/features/workbench.mjs` 已扩展并保持既有回归：
  - 数据/API：185 条、163 live 全含合法 stage（分层 15/31/24/60/33、discrete 79 / continuous 84）、22 image-only 无 stage 占位正常；快照/媒体映射新 fingerprint。
  - 详情页：默认独立舞台与控件默认值；暂停冻结/恢复推进；离散型循环 `iterations` 增长、循环关闭不再自动重触发但点击仍重播；点击重播不重载 iframe；背景开/关无缝切换且 `timeOrigin`/进度/迭代保持；声音即时切换 `AUDIO.muted` 并写偏好；强制舞台失败显示“已回退完整场景”与原因并禁用 hook；回退循环原地执行（`timeOrigin` 不变、`iterations` 增长）；详情页 recipe 失败→错误遮罩（不假 ready）→点击“从头播放/重新运行”恢复可用舞台（frame/wrap/click-layer 重新可见）。
  - 五层隔离实拍：post（测试卡）、fx（棚拍载体+战斗粒子）、env（霓虹天空组件+网格）、ui（真实 `#wardrobe-drawer` 上下文/目标节点可见）、cosmetic（`cos.boost.boost_hellfire`），截图存 `artifacts/workbench/screenshots/layer-*.png`；另验证 `ui.wardrobe.mythic-shimmer`（舞台 CSS 下抽屉仍可被 recipe 视为打开、`#wd-hell-banner` 可见）与 `fx.scarf.lightband`（棚拍绘制围巾飘带 `drawScarves`），截图 `layer-mythic.png` / `layer-scarf.png`。
  - 连续型：post.bloom 在 `loop=1` 下不硬切（iters 保持 1，游戏时间推进）；偏好持久化/清除 localStorage 恢复默认；recipe 失败回退后报 `error`（含 `waitState` 超时原因）不假 ready，修正后可重试恢复 ready。
  - `preview.html`：控件存在、`controls=1` 显示、`controls=0` 隐藏、`bg=1` 完整场景、静音与 dataset/状态字段。
  - `shots` CLI：`--help` 含 `--scene`/`--changed`；隔离夹具验证默认独立舞台与 `--scene` 输出字节不同、`--changed` 仅捕获变更 live 条目；零新增 npm 依赖。
  - 校验：`check.mjs` 的 `stages.valid` 改用 `validateStage` 结果计数，不再只做形状检查。
- 命令验证结果（日志/证据在忽略目录 `artifacts/workbench/`）：`npm run workbench:check` 通过（185 条、185 anchors、163/163 staged、snapshot fresh）；`node build.mjs` 连续运行输出 `workbench snapshot: unchanged` 且快照字节/mtime 不变，`--only neon --out artifacts/workbench/temp-only.html` 不改快照；`npm run test:smoke` 四张地图全部通过；`npm run test:features`（含扩展后的 `tests/features/workbench.mjs`）全部通过；`npm run workbench:shots -- --id cos.boost.boost_hellfire,post.bloom` 退出 0；真实仓库无头浏览器检查（五层代表条目、详情/日志/媒体）`pageErrors=[]`、`loopErr=null`。
- `src/` 仅改 `src/engine/main.js`、`src/engine/render.js` 的上述预览钩子，以及 `src/engine/audio.js` 的 `AUDIO.muted` 引擎声保护；`Road Rash.html` 已重建；零新增 npm 依赖；无 `artifacts/`/日志入库。

### 12.6 审阅修复与已知近似

- 只读 reviewer 子 Agent 审阅发现并已修复的阻断项：`ui.wardrobe.mythic-shimmer` 在 UI 舞台 CSS 下被 `isDrawerVisible` 误判回退（`recipe.js` 在隔离 UI 舞台忽略由舞台 CSS 导致的祖先 `visibility:hidden`，仍检查 `.hidden`/`display:none`）；默认静音未静音引擎怠速/引擎声（`audio.js` 检查 `AUDIO.muted` 并在 `main.js` 同步 master gain）；fx/cosmetic 棚拍漏画围巾（补 `drawScarves`）；详情页错误重试后舞台仍隐藏（`hidePreviewFailure` 恢复 frame/wrap/click-layer）。同时把回退循环改为 iframe 内重放 recipe（不再每周期整页重载），并修正 `check.mjs` stages 计数。
- 已知近似：`env.*.theme` / `env.*.atmosphere` 的隔离舞台以天空/氛围组件与雨/雾视觉近似呈现（不重新定义 CSS 主题变量或地图整体氛围参数）；部分 `ui.countdown/finish/results` 循环重触发会恢复对应预览状态以展示目标 UI；这些条目仍通过显式 `preview.stage` 与背景开/关共享同一 iframe 状态工作，回退提示保持可见。

## 13. 静态底图与模拟冻结舞台升级（2026-12-19）

> 依据 `artifacts/workbench/STAGE_STATIC_PLAN.md`（v2）实施；先用独立原型 `artifacts/workbench/stage-demo/` 验证方向，再按引擎 / 底图数据 / 前端 / 测试文档四条 lane 并行落地后合并。

### 13.1 数据与校验

- **底图清单**：新增 `tools/workbench/data/plates.json`（`schemaVersion: 1`），定义 14 个场景（neon 5、yunque 3、chixiu 3、youchao 3；含 `label/en/map/z/order`）与 3 个底图层允许表（`post` 5、`env` 14、`hud` 5）。
- **底图资产**：`tools/workbench/data/plates/<layer>/<scene key 点换横线>.webp`，共 24 张 960×540 WebP（质量 78），均入库：post/env/hud 的 24 个允许组合。
- **`preview.plate`**：163 条 live 条目全部由确定性生成器写入 `{ default, presets }`：presets 3–5 个且必须包含 default；post/fx/cosmetic/env/ui 按层映射到 post/env/hud；22 条 image-only 禁止 `preview.plate`。快照 `normalizePreviewForSnapshot` 克隆 `plate`，因此 fingerprint 跟踪底图配置。
- **校验**：`extract.mjs` 新增 `validatePlate` / `validatePlateManifest` / `validateCatalogSchema(catalog,{root})` / `loadPlateManifest`，校验清单结构、场景键/地图、层允许表、catalog 引用以及 `data/plates` 文件存在性；`check.mjs` 汇总并打印 `plates: 163/163 live plated (...)`；`snapshot.mjs` 写快照前做完整校验。
- **采集脚本**：`tools/workbench/lib/capture-plates.mjs`（`npm run workbench:plates`），零依赖，复用 `shots.mjs` 的 Chromium 发现逻辑；在真实游戏中按清单 z 值冻结画面并截取 960×540 WebP（env 用 `previewStage` env 组件环境-only；post 隐藏 `#ui` 保留高光场景；hud 隐藏 banner/feed/world-ui/成就等保留安静 HUD），校验 RIFF/WEBP/VP8 头，支持 `--id <scene...>` 过滤。
- **API**：`GET /api/plates` 返回清单（no-store）；`GET /api/plates/<layer>/<file>.webp` 只允许清单允许且文件名对应场景的静态文件，拒绝遍历、未知层/场景与非 `.webp`（400/404 安全 JSON）。

### 13.2 引擎预览钩子

- **`src/engine/render.js`**：`PREVIEW` 扩展 `plateUrl/plateId/plateStyle/plateTex/plateLoaded/plateError/postMode/pulseLoopMs/pulseT/simFrozen`；新增 `FS_PLATE`（raw/dim/clean；dim=亮度 0.68/饱和 0.68/对比 0.96，clean=0.46/0.32/0.86 + 9-tap 模糊；post 恒 raw）、`previewUploadPlateImage` / `drawPreviewPlate`；`FS_COMPOSITE` 新增 `uPreviewCompare/uPreviewSplit`（左半原始 scene 纹理、右半处理后输出、中央亮分隔线）与 pulse 强调 uniforms（bloom 量/阈值、streak 量/扩散、speed-lines、曝光/饱和、vignette、grain/扫描线、letterbox、shake、fov-kick）；`FS_SKY` 新增 `uPreviewOverlay`，env 背景开时以加法混合叠加星/云/月/闪电/地平线辉光而不覆盖底图；`FS_PREVIEW_CARD` mode 0 替换为深灰高光载体（post.streak 为横向光条，其余为霓虹高光点/条）。`previewIsolated` 改为按层判断，使 env 组件掩码在背景开时同样生效。
- **`src/engine/main.js`**：`previewStage(cfg)` 校验并支持 `plate {url,id,style}`（url 必须匹配 `/api/plates/(post|env|hud)/[a-z0-9-]+\.webp`）、`postMode`、`pulseLoopMs`（300–10000ms）；异步加载底图，加载期间保留旧纹理实现无缝预设切换，失败记录 `plateError`；同 layer/target 配置更新保留游戏时间、粒子、暂停与 pulse 相位。新增 `previewWaitPlate(timeoutMs=6000)`、`previewFreezeSim(v)`、`previewUpdateFlow(dt)` 与 `previewPostParams()`；`previewStageState()` 增加 `isolated`（背景开也为 true）、`plateId/plateUrl/plateStyle/plateStyleEffective/plateLoaded/plateError/postMode/pulseLoopMs/pulse/compare/simFrozen`。
- **模拟冻结**：`_frame` 在 `PREVIEW.enabled && PREVIEW.simFrozen` 时只调用 `previewUpdateFlow(dt)`（否则正常 `updateFlow(dt)`）；`buildCamera` 收到 dt=0。`previewUpdateFlow` 只推进视觉时间 `G.time`、post pulse 相位、确定性衰减 `G.fx` 视觉字段、更新预览目标特效计时器/连续发射（boost/aura/shield/ram/weapon/combat 等）与 `updateParticles(dt)`；不修改玩家物理/位置/速度/生命/氮气/计分/`raceTime`/`G.state`/AI/车流/障碍/拾取物等玩法状态；post compare 模式完全静止（不推进时间/pulse）；冻结预览下 `emitRiderFX` 抑制非目标轮胎水雾（仅 `fx.tire.spray` 目标保留）。
- **渲染路径**：`renderFrame` 对 `PREVIEW.enabled` 的所有背景开/关情况都走舞台分支（不再回退完整场景渲染）：post 背景关深灰载体 + post 管线、背景开静态 post 底图 + post 管线；fx/cosmetic 棚拍取景在背景开时同样生效，背景开静态 env 底图 + 真实载体/围巾/粒子；env 背景关深色网格 + 目标组件、背景开 env 底图 + 目标环境组件（天空组件走加法叠加）；ui 背景关灰底/背景开在 `#ui` 后注入 `#wb-preview-plate` 固定图片并只显示 context/target 节点；`previewApplyDomStage` 统一设置 `wb-pv-stage/wb-pv-bg-on|off/wb-pv-ui` 与 `wbStage/wbBg/wbTarget` dataset 并清理图片/样式。
- **post pulse/compare**：pulse 以 `pulseT / pulseLoopMs` 循环，包络 8% attack / 8% hold / 34% decay / 其余 baseline；15 个 post 目标分别映射到 bloom、streak、motion-blur、speed-lines、aces-grade、vignette、grain-scanlines、letterbox 与离散型 chroma/glitch/damage/slowMo/hit/ flash/shake/fov-kick；`previewResetEffect` 重置 post pulse 相位（不解除冻结），点击重播/离散循环按此重启。compare 固定 0.5 竖线左右对比，控制器停止 post compare 自动循环。
- **兼容性**：`previewSetMuted` / `previewResetEffect` / `previewRetriggerStage` 保留；`previewStage(null)` 清理底图纹理、状态、DOM 图片与样式并恢复静音状态；`freeze(v)` 仍作为完整暂停（冻结包括目标动画与时间），暂停按钮继续使用。

### 13.3 控制器、详情页与 `preview.html`

- **偏好**：`normalizePrefs` 新增 `style`（`raw|dim|clean`，默认 `dim`）与 `postMode`（`pulse|compare`，默认 `pulse`），与既有 `background/loop/sound` 一起保存到 `localStorage.workbench.preview`；旧偏好缺新字段自动补默认；非法值回退默认；`platePreset` 仅会话内保存（按条目默认重置），可由 `preview.html` 的 `preset` URL 参数临时覆盖。
- **`PreviewSession`**：新增 `platePreset/platePresets/style/postMode/plateLayer/simFrozen` 快照字段；`stageConfig` 发送 `plate`、`postMode` 与 `pulseLoopMs`；`applyStage` 调用 `previewStage` 并在背景开时 `await previewWaitPlate(6000)`；recipe 完成后调用 `previewFreezeSim(true)` 再上报 ready；新增 `setPlatePreset/setStyle/setPostMode` 原地无缝应用（不重载 iframe、不重置进度/迭代）；`setBackground` 同样等待底图加载并保留时间/迭代；失败/回退/销毁/重启时重置冻结并 `previewStage(null)`；compare 模式禁止自动离散循环。
- **详情页**：预览操作行新增 `#preview-plate-preset`（底图预设，标签取 `/api/plates` 场景名 + key）、`#preview-bg-style`（raw 真实原色 / dim 轻压暗降饱和 / clean 简化降噪；post 禁用并提示固定原亮度）、`#preview-post-mode`（pulse 周期强调 / compare 静帧对比；仅 post 启用）；`updatePreviewControls` 同步选择值与 `dataset.plate/style/postMode/simFrozen`，状态说明区分 `独立特效舞台`（背景关）与 `独立特效舞台 · 静态底图`（背景开）；回退徽标/提示保持。
- **`preview.html`**：新增 `#preview-preset/#preview-style/#preview-post-mode` 控件；URL 参数新增 `preset/style/postmode`；`capture=1` 强制 `bg=0/loop=0/sound=0/style=dim/postmode=pulse` 并隐藏控件/点击层；状态文案背景开为 `ready · 静态底图`；`window.__previewState` 暴露新字段，`dataset` 新增 `previewPlate/previewStyle/previewPostMode`。
- **shots**：默认隔离截图 URL 加 `style=dim&postmode=pulse`；`--scene` 导航 `id=<id>&controls=0&bg=1&loop=0&sound=0&preset=<default>`，现要求 `stageActive && effectiveBackground && engine.background && plateLoaded && !plateError`（回退或底图失败直接报错）；日志保留 `· scene` 标记；`PREVIEW_STATUS_EXPR` 扩展读取引擎底图/风格/postMode/simFrozen 状态。

### 13.4 验证、测试与已知近似

- **测试扩展**：`tests/features/workbench.mjs` 新增 `/api/plates` 清单与 24 文件服务/坏路径校验；快照/catalog 163 live 全有合法 `preview.plate`、image-only 无 plate；详情页默认独立舞台且 `simFrozen`、模拟冻结探针（G.time 前进而 player.z/raceTime/AI/车流/得分不变、帧画面变化、粒子活动）、底图风格干净/轻压切换与预设切换的无缝性（`timeOrigin/gameTime/iterations` 保持、预设不持久化）、post 控件与 compare/pulse 相位重置、post 底图有效风格恒 raw、`preview.html` 新控件/URL 参数/静态底图文案、`--scene` 需真实底图且输出字节与默认舞台不同；隔离夹具运行 `workbench:check` 校验 `plates: 163/163`。
- **命令验证**（日志/证据在忽略目录 `artifacts/workbench/`）：`node build.mjs`（快照同步/重复构建 unchanged）；`npm run workbench:check`（185 条、185 anchors、163/163 staged、163/163 plated、snapshot fresh）；`npm run test:smoke`、`npm run test:features`、`npm run test:perf`；`node artifacts/workbench/verify-static-stage.mjs`（8 个代表条目背景开/关冻结探针 + 预设/compare 无缝，`STATIC STAGE VERIFY OK`、`pageErrors=[]`）；`npm run workbench:shots -- --id post.bloom,cos.boost.boost_hellfire` 默认与 `--scene` 均成功；零新增 npm 依赖；无 `artifacts/`/日志入库。
- **合并记录**：四条 lane 分支 `wb3/engine`、`wb3/frontend`、`wb3/plates`、`wb3/tests-docs` 在本地合并回 `master`（未 push）；`vfx.snapshot.json` 预期冲突在合并后用最终源码与 catalog 重建解决。
- **媒体/指纹**：合并后快照 fingerprint 为 `sha256:82d23fbc467fec8533a4d2104877d6effefbed8c819511ad1d82fd64aeeb4502`；`workbench:shots` 已重生成当前目录下 `post.bloom.webp` 与 `cos.boost.boost_hellfire.webp`（960×540 WebP q78，默认独立舞台背景关），旧 `4db542c6...` 媒体目录已随本轮替换删除，`--scene` 抽测输出日志带 `· scene`。
- **测试稳定性**：`tests/features/workbench.mjs` 的显式 A/B diff 等待上限提高至 20s（Windows 无头浏览器 CDP 轮询 + fixture git 读取偶发慢于 10s），其余断言与原语义不变。
- **已知近似**：底图采集来自真实游戏冻结帧（960×540 WebP q78），不是逐像素无后处理的离屏通道；env 底图本身经过游戏内渲染管线，背景开叠加时仍会再经过舞台 post，因此风格 dim/clean 与目标组件叠加以视觉近似为准；ui 背景开底图包含安静 HUD 画面（隐藏 banner/feed/world-ui/成就等），目标节点在原 DOM 上叠加并与底图 HUD 位置一致；env 天空叠加采用加法混合，可能比原始不透明天空更亮；post compare 左半为当前 scene 输入纹理（底图或深灰载体）未经 tonemap，右半为完整后处理输出，二者亮度基准不同属于对比语义。

### 13.5 预览速度线隔离修复（2026-12-20）

- **问题**：`FS_COMPOSITE` 的 58 条周向速度线只在 `uBoost > 0.01` 时绘制；隔离舞台里 post recipe 的 `boost=1` 使 `boostVis≈1`，冻结后不衰减，且 `motion-blur` 复用同一个 `uBoost` 驱动径向模糊，导致 `post.motion-blur` 等无关后处理以及 `fx.overdrive.*` / `fx.nitro.flame-plume` / boost 类换装预览都带上了四周放射线。
- **渲染隔离**：`FS_COMPOSITE` 新增独立 `uSpeedLines` uniform（速度线强度不再与径向模糊/色散共享 `uBoost`）；`runPost` 正常玩法保持 `uSpeedLines = boost`，独立舞台仅在 `layer === 'post' && target === 'post.speed-lines'` 时取 `boost`，其余层/目标恒为 0。
- **预览状态**：`previewFreezeSim(true)` 与 `previewResetEffect()` 清零 `G.fx.boostVis / overdriveFlash`，`previewUpdateFlow()` 对二者做确定性指数衰减（粒子/光环发射仍由 `player.boosting / overdriveT / _previewBoostT / _previewAuraT` 驱动，不依赖这两个屏幕字段）；`previewStageState()` 增加 `speedLines` 标志，`__game.previewPostParams` 暴露给测试探针。
- **Recipe**：`post.bloom / post.streak / post.motion-blur / post.chromatic-aberration / post.speed-lines / post.fov-kick` 六条 recipe 移除多余的 `boost=1`；`fx.nitro.flame-plume` 与 `ui.hud.boost-blink` 保留 `boost=1` 以触发自身发射器/HUD 闪烁，但隔离舞台不绘制速度线。
- **验证与媒体**：`tests/features/workbench.mjs` 新增速度线隔离断言（`post.motion-blur` 保留 speed/blur 参数但 `speedLines=false`，`post.speed-lines` 为 `true`，`fx.overdrive.activation` 与 `fx.nitro.flame-plume` 为 `false` 且仍产生目标粒子/状态、`boostVis/overdriveFlash=0`）；快照 fingerprint 更新为 `sha256:bf3ddce2f5d4c58e4da30f6007b316c388d8279be26cb895dc36b6e36aeded7a`，重新生成 `post.bloom.webp` / `cos.boost.boost_hellfire.webp` 到新指纹目录并删除旧目录；抽测 `post.motion-blur`、`post.speed-lines`、`fx.overdrive.activation` 截图确认仅 `post.speed-lines` 保留四周放射线。

## 14. VFX 升级工作台集成（2026-12-20）

- **覆盖与锚点**：合并 master 的 Ashen 地图后共 186 条（post 15 / fx 40 / cosmetic 24 / env 61 / ui 46；live 164 / image-only 22），包含 VFX 升级的 185 条与新增 `env.ashen.atmosphere`；`fx.particle.streamline-ribbon`、`fx.combat.hit`、`fx.boost.flame-plume`、`fx.overdrive.rings`、五层 UI/post 选择器与五张地图 atmosphere 锚点均唯一匹配，`npm run workbench:check` 零 error。
- **环境 profile**：`src/engine/world.js` 暴露 `envFxProfile()/envFxTierId()/envGlowScale()/envPulseHz()/envPulseRhythm()`，neon/yunque/chixiu/youchao 通过 `defineMap({ fxProfile })` 声明 sky/weather/road/signs/boards/holo/city/landmarks/tierBudget；ashen 未声明 `fxProfile` 时回退共享 `ENV_DEFAULT_FX_PROFILE`，`env.ashen.atmosphere` 已纳入工作台校验（5/5）。
- **UI 节点池**：结果页 `#grade-sparks`（76 个 `span.spark`）与单一 `.res-confetti-layer`（130 个 `span.shard`）由结果页节点池复用，不改变工作台 `ui.results.sparks-confetti` 的 `contextSelector`/`targetSelector` 与重触发行为。
- **测试与文档**：`tests/features/fx-system.mjs` 纳入 `test:features`，并新增 `npm run test:fx`；`README.md` 与 `docs/VFX_UPGRADE.md` 已同步构建模块顺序、目录结构与实施日志。
- **持续视觉证据面板（`tools/visual-evidence/`）**：工作台本身不改动；新增零依赖生成器复用 `preview.html` 的 `previewStage` / `__previewSession.retriggerTarget()`，对预置舞台/实景/试点帧序列及 live catalog 未预置条目（自动通用舞台 `auto__<id>`，要求 `stageActive && !fallback`）捕获 after，并把 before 继承到 schema v2 追加式版本清单（`artifacts/visual-evidence/manifest.json` 的 `r0001`、`r0002`…）。命令：`npm run visual:update`（自动检测 catalog/snapshot/锚点源文件变更）、`npm run visual:update:all`、`npm run visual:index`、`npm run visual:verify`；说明见 `tools/visual-evidence/README.md`，面板入口 `artifacts/visual-evidence/index.html`（忽略目录，不提交）。`r0001` 迁移原 12 舞台/17 实景/4 序列与三轮评审存档；`r0002` 已记录合并 master 新增的 `env.ashen.atmosphere` 通用舞台与 6 组环境实景。
- **工具测试**：新增零浏览器快速测试 `tests/features/visual-evidence-tool.mjs`（v1→v2 迁移、`nextReleaseId`、追加版本/顶层镜像、面板版本切换与继承标注、`verifyEvidence` 缺文件报错、`planCapture` 映射），纳入 `npm run test:features`。


## 15. 苍雷符印氮气特效接入（2026-12-23）

- **覆盖与锚点**：新增 `fx.particle.sigil-ring`（`FS_PARTICLE` kind=12 像素符阵分支）、`fx.particle.arc-fork`（kind=13 分叉电弧分支）与 `cos.boost.boost_storm_sigil`（`cosmeticFx` 锚点）三条 live 条目，全部 plate 默认 `neon.bazaar`（换装条目为 `neon.axis`）。当前共 189 条：`post` 15、`fx` 42、`cosmetic` 25、`env` 61、`ui` 46；其中 live 167、image-only 22；舞台 167/167、底图 167/167、换装映射 25/25（`fxBoost` 7/7），`npm run workbench:check` 零 error。
- **条目说明**：`fx.particle.sigil-ring` 描述 kind=12 的 16×16 量化符文环（断续外环/内环、四向指针、稀疏符文格与中心亮点）；`fx.particle.arc-fork` 描述 kind=13 的 9 段折线主闪电 + 高斯辉光 + 上半段分叉支路；`cos.boost.boost_storm_sigil` 记录第 7 套 boost 预设的 9 层结构与 `achId=null` 免费解锁语义。预览 recipe 统一 `equip fxBoost boost_storm_sigil → previewRiderFx boost → wait 750`，循环重触发同一操作。
- **验证**：`node build.mjs` 重建 `Road Rash.html` 并同步 `vfx.snapshot.json`；`npm run workbench:check` 通过；`tests/features/fx-system.mjs` 新增风暴符印描述符（9 层、HDR 上限、smoke 约束）与 high/fast 下 kind 12/13 实际发射断言；`tests/features/achievements.mjs` 增加免费条目计数（38 套 = 6 默认 + 31 成就 + 1 免费）；`tests/features/workbench.mjs` 计数更新为 189/167/25/7。

## 16. 苍雷符印二次迭代：贴地符印 + 排气管后喷电弧（2026-12-23）

- **用户反馈**：竖线电弧难看，改为从双排气管持续向后喷射；符印始终位于车尾中心、水平平铺地面，氮气结束才消失；适配游戏场景而非照搬素材竖屏构图。
- **实现**：`FX_SHAPE` 新增 `GROUND_SIGIL:14`（24 种 mask 不变，总 15 种）；`VS_PARTICLE` 增加贴地分支：由 `uCamRight` 在道路平面的水平投影构造正交基，再乘以每粒子 `rot` 沿地平面旋转，将 billboard 符阵平铺在路面；`FS_PARTICLE` 中 kind 14 与 kind 12 共用 24×24 量化符文环（外环 0.84 / 内环 0.58 / boss 0.06）。kind 13 `ARC` 改为沿速度方向拉伸（与 `STREAK` 同分支），`FS_PARTICLE` 改为 5 段锯齿折线主闪电 + 分叉支路 + 高斯辉光。`fxEmitLayered` 支持每层可选 `spread`（默认 0.35）控制喷射张角。
- **常驻符印状态**：`render.js` 预分配 `_fxGroundSigils`（最多 4 个槽），`fxGroundSigilOn/Off/Reset/Tick` 与 `updateParticles` 同步推进：激活时 alpha 以 6.5/s 渐入、脉动 0.84+0.16·sin(t·6)、旋转 -0.9 rad/s；关闭后以 5.0/s 淡出，槽位归零即停用。`prepareParticles` 将活跃符印作为额外 kind 14 实例追加到同一粒子 VBO，仍共用一次实例化 draw call，不新增任何每帧分配；`game.js emitRiderFX` 在 `bSpec.groundSigil` 时开启/关闭（车尾中心 `gsZ = p.z + backZ*1.02`，高度 `roadY + 0.05`，尺寸 1.42），`resetFX` 与 `previewResetEffect` 同步复位。
- **预设调整**：`boost_storm_sigil` 设 `groundSigil: 1`；9 层改为 Core ARC(rate34/spread0.11/life0.09~0.16s)、FLAME×20、圆光×26；Secondary ARC(rate24/spread0.14/life0.11~0.20s)、FLAME×14、STREAK×10；Ambient 余烬/琥珀/蓝烟。移除 billboard 符阵层与落雷。
- **验证**：`node build.mjs` 重建；`artifacts/nitro-storm-sigil/` v4r 实景截图确认贴地符印在氮气期间持续居中常亮、松开 Space 后淡出消失，双排气管向后喷出分叉蓝白电弧束，`errors: []`；`npm run workbench:check` 零 error。


## 17. 苍雷符印三次迭代：STREAM 流水尾流 + 双排气管持续喷射（2026-12-24）

- **用户反馈**：氮气尾流看起来断裂、稀疏，需要像流水一样持续释放；符印光环此前偏亮晃眼。
- **实现**：`FX_SHAPE` 新增 `STREAM:15`（fluid，总 16 种）。`VS_PARTICLE` 中 kind 15 与 STREAK 共用沿屏幕 -Z 投影拉伸分支；`FS_PARTICLE` 在 kind 12（符阵）之后新增 kind 15 连续流幕：`taper = pow(max(0,1-abs(y)*0.96),1.1)` 水滴收束，`body` 柔和焰体 + `core` 高亮中心细丝 + 流动 `ripple/streak` + `caps` 两端收束。`render.js` 的 `fxEmitLayered` 增加 `opts.velX/velZ` 继承载体速度，粒子在世界空间随车流保持连贯。
- **双排气管发射**：`game.js emitRiderFX` 与 `emitAIBikeGlow` 去掉左右交替翻面，改为每帧同时从左右排气管（`±0.31`，外扩 0.17）发射，使用独立 rate 累加槽（玩家 `seatBase+1/+5`，AI `aiFlameSlot` 与 `72 + id%24`，上限 95 不冲突）；冻结预演（`PREVIEW.simFrozen`）时 `carrySpeed = 0`，避免预演舞台粒子被高速甩离车辆。符印位置 `gsZ = p.z + backZ*1.45`、尺寸 1.34，颜色调暗为 `(0.14,0.38,0.95)`、alpha `g.alpha * pulse * 0.68`（pulse 0.9+0.1·sin(t·5)），氮气结束才关闭淡出。
- **预设与预算**：`fx.js` 的 `FX_NITRO_PLUME_SPEC`、`FX_AI_EXHAUST_CYAN_SPEC`、`FX_AI_EXHAUST_FIERY_SPEC` 与 `cosmetics.js` 全部 boost 预设基础层改用 STREAM 流幕（3 个 STREAM + 高光圆点 + 火花 + 余烬 + 烟雾，基础 7 层；`boost_storm_sigil` 9 层含 5 条 ARC 与 3 个 STREAM），逐层满足 HDR 天花板（Core ≤2.2 / Secondary ≤1.35 / Ambient ≤0.6）。`boost_storm_sigil` 改为电光冰蓝 ramp，核心流幕 alpha 0.88 / rate 16，外层 0.52 / rate 20，次级 0.34 / rate 15，ARC 降至 rate 5/4 并加宽为中心融合的持续电弧，烟雾仅 minTier=1。
- **锚点与快照**：`fx.particle.arc-fork` 的 VS 分支锚点与 `fx.particle.sigil-ring` 的 FS 结束锚点随 STREAM 分支插入更新；`vfx.snapshot.json` 同步刷新（189 条不变、`npm run workbench:check` 零 error）。
- **验证**：`tests/features/fx-system.mjs` 更新氮气分层总速率断言（Core 42 / Secondary 16.5）、STREAM 层存在断言、风暴符印 ARC rate 5/4 与 spread 0.05/0.08、groundSigil 尺寸 1.34、好友帧 boost 发射检测（连续两帧 0.1s）；`tests/features/achievements.mjs` 与 `tests/features/workbench.mjs` 计数保持 38 套 / 189 条 / 167 live。实景与预演截图（`artifacts/nitro-flow/`）确认双排气管持续流幕、符印贴地常亮而不刺眼。

## 18. 氮气尾流稳态配额迭代：层重排与核心预留（2026-12-24）

- **问题**：车手粒子硬上限为 ultra 64 / high 48 / fast 24；次级层排在 Core 层之前发射时，稳态下 Core 会挤占全部 owner 配额，导致 Secondary 被饿死、尾流只剩亮核或出现断裂感。
- **实现**：`cosmetics.js` 与 `fx.js` 将双排气管烟雾/柔光次级层移到 Core 层之前；`render.js fxEmitLayered` 新增 `opts.ownerReserve`，仅对 `FX_ROLE.CORE` 预留 owner 配额（secondary/ambient 不预留，先发射并占用剩余房间）；`game.js emitRiderFX` 按画质档设置 `ownerReserve` = ultra 14 / high 10 / fast 8，并仅在非预演模式启用 `rearView` 过滤，使工作台预演稳定呈现标准后喷尾流。
- **预设**：所有 boost 预设与氮气基础描述符最终保持 14 层（7 个基础层 + 7 个延展层），风暴符印为电光冰蓝 5 条 ARC + 3 条 STREAM + 高光圆点/星火/余烬/蓝烟；`tests/features/fx-system.mjs` 更新风暴符印层数断言为 14、放宽 smoke 层约束为 alpha ≤ 0.28 与 mode=1 仅限 Ambient minTier=1、fast 档要求保留连续柔光 billboard、好友帧 boost 判定纳入 kind 10。
- **锚点与快照**：`fx.particle.arc-fork` 的 VS 结束锚点同步 `longMul/sxMul` 写法，重建 `vfx.snapshot.json`（189 条不变，63 条条目因 `_makeBoostFx` 基础层重排与源码行号变化刷新）。
- **验证**：`tests/features/fx-system.mjs`、`tests/features/workbench.mjs` 通过；`npm run workbench:check` 零 error；实景截图 `artifacts/nitro-flow/c15*.png` 确认后喷流幕连续、贴地符印常亮。

## 19. 苍雷符印针焰减法与湿滑反光（2026-12-24）

- **形态根因**：追尾视角 VS 曾把 kind15/kind1/kind13 的轴向混成屏幕向下（世界 `uCamUp`），长条几何实际插进路面，被路面深度遮挡后只剩短胖光柱且长度随相机/速度变化；FS kind15 taper 指数曾为 0.55~0.78（前 70% 长度几乎不收窄）叠加宽外鞘/烟雾/14 层导致发糊。现 VS 沿真实世界向后下方向量展开并保留深度，宽度按屏幕投影垂直展开；`fxEmitLayered` 用粒子完整初速预补偿使新生头贴合管口；kind15 taper 改为幂次 1.4/1.25 收尖，核心径向收窄并沿针身渐隐。
- **预设减法**：`boost_storm_sigil` 由 14 层精简为 5 层——Secondary STREAK(kind1 rate36 spread0.42 sizeY1.8~2.3)、Ambient STREAK(kind1 rate14)、Core ROUND(kind0 rate22 暖白起燃→青蓝)、Core STREAM(kind15 细丝 rate24)、Core STREAM(kind15 主体 rate40，sizeY1.95~2.3，ramp 白热→电光蓝)；移除地面符印、ARC 电弧与烟雾层；基础 boost 预设同步改为同向针焰。
- **路面反光与围巾**：kind14 新增 `flow>0.5` 湿滑反光分支（无硬边图案、纵向双峰光池）；`game.js` 在 `roadGlow` 时以 `fxRoadGlowOn` 激活（中心 z=p.z+backZ*2.3，宽 0.56，半长 1.55，贴合路面 +0.035）；`entities.js` 在 `r.boosting || r._previewBoostT>0` 时隐藏围巾光带，消除骑士背部品红弧度残影。
- **验证**：`tests/features/fx-system.mjs` 更新风暴符印 5 层/无 ARC/无烟雾/无地面符印/roadGlow 模式断言并通过；`npm run workbench:check` 零 error、快照 fresh；实景截图确认双束修长针焰、白热核心与青蓝外缘、柔和路面反光、无符印与围巾覆盖。

## 20. 排气管口单源锚定与左右对称双束（2026-12-24）

- **根因**：`game.js` 旧发射点把 x/y/z 写死在路面近似坐标，未同步 `roadBasis` 的 lean/pitch/bob 与车身前进分量，导致压弯/起伏时偏离双喷口；追尾视角下 STREAM 轴向曾由相机前向/屏幕位置推导，在车体偏离相机中心时左焰被透视拉向左下、右焰近似垂直。
- **锚点单源**：`entities.js` 新增 `BIKE_EXHAUST_X/Y/Z = 0.305/0.832/-1.045`，`buildBikeFrame` 网格与 `bikeExhaustMouth` 共用；`bikeRootBasis` 与 `drawRacer` 共用同一 root（含 bob/lean），玩家与 AI 发射点经 `xform4` 直接变换管口中心。
- **射流方向与渲染**：`game.js _fxBikeExhaustSetup` 在相机图像平面为左右各取镜像 ±0.07 窄 V 屏幕方向，叠加沿视线指向相机的分量还原世界向后透视；`main.js primeCameraForFx` 在发射前预测本帧相机（还原 `camLat/camDist/camFov` 平滑状态，渲染再算一次结果一致）消除一帧滞后；`render.js` 粒子新增 vec3 `aJetDir` 属性（stride 25，含 distortion 池与 shield/ground 追加实例清零）与 `uCamPos`，kind15 与锚定 kind1/13 头部锚定沿真实射流方向展开，宽度按粒子位置投影垂直展开。
- **验证**：`tests/features/fx-system.mjs`、`tests/features/workbench.mjs`（`WORKBENCH E2E OK`）、`tests/smoke/map-runtime.mjs`（`MAP RUNTIME TEST OK`）通过；`npm run workbench:check` `189 entries, 189 ok, fresh`；实景 430 km/h 截图弹道投影斜率左 -0.070 / 右 +0.070，喷口起点贴合双橙色管口中心。

## 21. 苍雷符印根部饱满化与双层针状火星丝（2026-12-24）

- **精修闭环**：按固定基准（直行、氮气开启、370 km/h 实景，全屏 1366×933 + 车尾/双喷焰局部放大 634×628）由实现者修改并构建 → 实拍截图 → 独立视觉验收官仅基于截图打分（不传递实现者自述）。第 1 轮无一票否决项，总分 4.35/5.0 `PASS`（根部 1.4/1.5、尾段 1.3/1.5、火星丝 1.2/1.5、整体贴合 0.45/0.5），未触发后续轮次。
- **kind15 宽度包络**：`FS_PARTICLE` 流幕新增 `bellyRise/bellyFall` bell 包络——`t=0` 完整贴合排气管口径，`t=0.08~0.30` 微鼓（约 +28% 宽度，白核 `cw=0.30` 加厚、青蓝外鞘更饱满），`t=0.35~1.0` 以 `pow(1-smoothstep(0.32,1.0,t),1.7)` 平滑收成极细尖针；白热核心沿针身 `t=0.36~0.90` 渐隐。
- **预设 5→6 层**：`boost_storm_sigil` 新增双层极细针状青白火星丝——内束 kind1 rate46 spread0.65 sizeY2.5~3.2 speed22~31（锥角略宽于主焰）、外扇宽锥 kind1 rate34 spread1.15 sizeY2.3~3.0 speed18~27；主焰体 rate38、白热丝 rate16、喷口暖光 rate16、Ambient 短余烬 rate8。
- **锁定项不回退**：保持双排气管口单源锚定、头部锚定、左右对称 ±0.07 射流角度；无地面符印、无 ARC 层、无烟雾层、无骑士背部遮挡。
- **验证**：`tests/features/fx-system.mjs`（6 层 / 2 条 Secondary 火星丝 / 风暴精修上限 Core≤2.6、Secondary≤2.6、Ambient≤1.1）、`npm run workbench:check` 与 `tests/features/workbench.mjs` 通过；快照与目录同步。截图与评审存档位于已忽略的 `artifacts/nitro-final/`（`refs/`、`round-1/`、`round-1-review.txt`）。

## 22. 苍雷符印主焰实时锚定（2026-12-25）

- **根因**：主喷焰 Core 层为世界空间粒子，出生时按载体速度一次性预补偿后停留在旧世界坐标；氮气横移变道时旧帧粒子滞留在旧喷口 X，形成多条平行火焰分身残影。
- **锚定机制**：`render.js` 新增预分配 `FX_ANCHORS`（64 槽）与 `fxSetExhaustAnchor`，`PARTS` 增加 `anch` 槽位（生成/拷贝/视图同步）；`game.js emitRiderFX`（玩家槽 1..8）与 `emitAIBikeGlow`（AI 槽 9..56）每步登记左右喷口当前位置与射流方向；`fxEmitLayered` 对 `follow:1` 层扣除载体初速并令粒子每步跟随喷口位移 `dx/dy/dz`、刷新 `jetDir`，喷口头部零帧贴合保持不变。
- **分层**：`boost_storm_sigil` 的 Core 三层（暖光 kind0、白热丝 kind15、主焰体 kind15）设为 `follow:1`；Secondary 双层针状火星丝与 Ambient 保持世界空间拖尾。
- **验证**：`tests/features/fx-system.mjs` 增加 Core 全层 `follow:1`、Secondary `follow:0` 与预览中锚定 Core 粒子计数断言；实景直行 370 km/h 截图对比无回退，连续左右变道（横向速度约 ±6~8 m/s）无分离残影；`npm run workbench:check` fresh。

## 23. 苍雷符印压弯倾斜跟随（2026-12-25）

- **根因**：排气管口锚点虽已取 `bikeRootBasis` 含 `lean` 的旋转后坐标，但 `_fxBikeExhaustSetup` 的射流方向在相机图像平面被重写为固定屏幕向下 `s0=(0,-1)` 与水平 `±perp`，没有应用车身 roll，导致压弯时喷焰僵硬竖直、与倾斜车身脱节。
- **统一姿态挂载**：在 `_fxBikeExhaustSetup` 中取未倾斜路面侧轴投影 `R0=normalize(cross(F, worldUp))`，与倾斜后 `R'` 在喷口中点相机投影平面的有符号夹角 `rollAng`，将整组镜像双射流与外围火星丝发射方向旋转 `rollAng`（正负号与 `bikeRootBasis` 一致；非追尾相机模式同样生效）；射流仍保留沿视线的世界向后分量与头部锚定，左右对称不变。
- **验证**：`tests/features/fx-system.mjs` 增加 `__fxExhaustRig` 压弯探针（lean ±0.3/±0.5：双侧射流投影旋转角与车身侧轴投影 roll 同号同量，左高右低互换；直行保持 ±0.07 窄 V）；实景截图 `artifacts/lean/after2/` 直行、左右变道与压弯均无分身且喷焰随车身倾斜；`npm run workbench:check` fresh（快照刷新 26 条）。

## 24. 全部氮气预设实时排气管锚定（2026-12-25）

- **根因**：上一轮仅在 `boost_storm_sigil` 的 Core 层设置 `follow:1`；共享 `_makeBoostFx` 基础的其余 6 套 boost 预设以及 `FX_NITRO_PLUME_SPEC` / AI 青蓝 / AI 炽金描述的 Core 外焰鞘、白热丝、主体等 STREAM 粒子仍按一次性载体速度预补偿留在世界空间，横移变道时残留多条平行火焰分身。
- **分层 `follow`**：`cosmetics.js` 基础层的主焰 Core 层（白热丝、主焰体、暖白核心 STREAM 与喷口光团 ROUND）及外焰鞘 Secondary STREAM 全部 `follow:1`；`fx.js` 三个描述符同步补齐。外围细针火星（Secondary kind1）与 Ambient 余烬保持 `follow:0` 世界空间拖尾，保留气流甩尾。
- **共享机制**：沿用 `FX_ANCHORS` 与 `fxSetExhaustAnchor`，由 `emitRiderFX / emitAIBikeGlow` 每帧登记左右排气管口位置与射流方向；`fxEmitLayered` 对 `follow:1` 层每步继承喷口位移与方向，不缩短生命周期、无额外 draw call，保持零 GC 热路径。
- **验证**：`tests/features/fx-system.mjs` 新增全部 7 套 boost 预设与 2 个 descriptor 的 `follow` 分层断言，以及 `boost_default` 预览锚点位移实测（锚定主焰粒子随喷口 +1.6m 平移、世界空间火星不动）；实拍 `artifacts/strafe-presets/` 直行/左右变道对比无分身残影；`npm run workbench:check`（189 entries，快照 fresh）、`tests/smoke/map-runtime.mjs` 通过。

## 25. 武器特效继承速度与装扮武器拾取生效（2026-12-25）

- **问题 1（反向拖影）**：`fxWeaponSlash / emitPlayerSlashFx / emitAISlashFx / _emitWeaponHitFx / 武器常驻 infuse` 生成粒子时未继承载体前向速度，高速行驶时特效滞留在世界坐标后方拉出长条拖影。修复：`game.js` 新增 `_riderCarryVel(z, speed, out)` 读取路面切线得到载体 `(vx, vz)`，经 `_fxSlashOpts/_fxWeaponOpts` 的 `velX/velZ` 传入 `fxEmitLayered`；`render.js` 的 `fxSparks/fxBurst` 支持 `opts.vx/vy/vz` 基础速度（复用既有 `fxGlow/fxRing` 的载体速度机制）。玩家、AI、命中与常驻层统一生效，不改生命周期。
- **问题 2（拾取丢装扮）**：`entities.js drawRacer` 中 `hasBat` 分支原先无条件绘制默认 `WORLD.batMesh` 并跳过装扮武器；改为已装备武器装扮时在持械手臂局部空间绘制 `getCosmeticMesh(loadout.weapon)`（材质/自发光取装扮 `meshEmis`），未装扮才回退默认球棒；特效侧 `_weaponFxPreset / _weaponInfuseSpec / _emitWeaponHitFx` 依 `loadout.weapon` 选择 `weapon:<id>` / `weapon-infuse:<id>` / `weapon-hit:<id>`，未装扮保持 `fx.weapon.*` 与 `weapon-hit:default`。
- **验证**：新增 `tests/features/weapon-fx.mjs`（纳入 `test:features` 与 `test:weapon-fx`）：全部武器装扮 4 类发射器速度继承、AI 挥击、常驻 infuse、0.2s 相对漂移；装扮→拾取/重复拾取/命中/耗尽/多人克隆，未装扮→拾取/命中/耗尽。实机证据见 `artifacts/weapon-fix/round1/`（脚本 `artifacts/weapon-fix/round1-evidence.mjs`）。

## 26. 武器装扮持械门控与持械动作（2026-12-25）

- **单一持械状态源**：`game.js heldWeaponState(r)` 以 `weaponCharges > 0` 为唯一玩法持械条件，结合装扮槽派生 `cosmeticId/item/attackSet/cosmeticFx/meshKind`；`G.state === 'title'` 或 `PREVIEW.enabled` 为预览例外（0 充能也可显示/试挥装扮武器），race/countdown/results 严格门控，MP human 使用各自 `weaponCharges/cosmetics`。`entities.js drawRacer`、`playerAttack`、`fxWeaponSlash`、`emitPlayerSlashFx`、`_emitWeaponHitFx`、常驻 infuse、`debugWeaponFxState`、`previewRiderFx` 均只读该状态。
- **空手门控**：race 空手（`weaponCharges === 0`）不绘制装扮或默认球棒网格；`fxWeaponSlash` / 武器 air-swing / 命中爆裂 / 常驻 infuse 不产生武器粒子，Q/E 仍为轻拳/重腿 + 普通 air-swing 与命中特效；充能耗尽后武器网格立即消失、已开始的挥击姿态可自然播完。
- **动作解耦与状态机**：`attackAnim` 同时携带玩法 `attackClass`（`light/heavy/weapon`，保留原数值：Q 9.6/3.0/2.75/115/punch；E 15.5/3.25/2.95/165/kick；持械 15.5×1.8 + heavy 范围/击退/165/bat SFX/+0.55 lunge，命中 `weaponCharges-1` 归零清 `weaponT`）与表现 `animKind`（`punch/kick/weaponSwingLeft/weaponSwingRight`，旧 `kind='bat'` 保留兼容）。持械 Q/E 进入 `swingLeft/swingRight` 的 `windup → active → recovery → idle`，命中帧 `hitAt` 驱动 `resolvePlayerAttack`。`cosmetics.js` 为 6 把武器配置独立 `attackSet`（`pipe_heavy / chain_whip / dragon_slash / halberd_sweep / scythe_rend / greatsword_ruin`，节奏/命中帧/幅度均不同），默认无装扮使用 `DEFAULT_WEAPON_ATTACK_SET`（`bat_default` 0.075/0.13/0.48/+0.55）。
- **握把 socket 与上半身层**：`entities.js GRIP_SOCKETS` 定义 `handL/handR` 臂局部空间挂载常量，装扮网格与默认球棒统一经当前 socket 绘制；Q→`handL`、E→`handR`、待机/收招回到 `handR`；持械时 `legs=ride`，E 不再踢腿（仅上半身挥击）。`previewRiderFx('weapon')` 走新持械挥击（side=1）并在预览态显示武器网格。
- **文案替换**：持械装扮时拾取 `worldPop('<名> ×3')` / `addFeed('<名> · Q/E 双侧挥击强化 (3次命中)')`、命中 label `'<名> 横扫'`、HUD pill `<名> ×N`、MP pickup 事件按本地玩家当前装扮名动态生成、`debugWeaponFxState.itemName` 同步；默认 `wpn_none` 保持「棒球棒 ×3 / 暴走球棒 · Q/E 双侧挥棒强化 (3次命中) / 棒球棒横扫 / 球棒 ×N / 棒球棒」原样。`debugWeaponFxState` 新增 `attack.{profile,animKind,attackClass,state,phase,socket,upperBodyOnly,legs,label}`、`sockets.{left,right,active}`、`upperBodyOnly`。
- **MP 与验证**：`mpPackAnim/mpUnpackAnim` 追加 `animKind/attackClass/profile/setId/style/swingState/socket/upperBodyOnly/pose/lunge/phase` 往返字段。`vfx.catalog.json` 更新武器条目 trigger/notes；构建同步 `vfx.snapshot.json`；`tests/features/weapon-fx.mjs` 修正空手/耗尽旧断言并新增 [3]-[5] 段（持械门控、六套动作集、socket、上半身、hitAt、MP 往返、title 预览、文案）；`npm run test:weapon-fx`、`npm run test:fx`、`npm run test:features`、`npm run workbench:check` 全绿。
