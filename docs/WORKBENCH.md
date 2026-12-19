# 项目可视化工作台设计文档

> 状态：**已实施**（2026-12-19；实际偏差见 §11）  
> 范围：项目驾驶舱骨架 + 特效档案与演变历史  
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
- 修改 `src/` 或在游戏里增加工作台专用触发桥接。
- 自动 `git commit` / `git push` / `git merge`。
- 每次构建自动截图。

## 2. 已确认的设计决定

| 主题 | 决定 |
|---|---|
| 工作台形态 | 独立本地工具，放在 `tools/workbench/`，通过 `npm run workbench` 启动 |
| 运行载体 | 零依赖 Node 内置 HTTP 服务，默认只监听 `127.0.0.1` |
| 视觉方向 | 中性开发者工具风格：灰阶、克制、高信息密度，不用霓虹发光装饰 |
| 第一期边界 | 项目驾驶舱骨架 + 特效档案完整模块；不做任务看板/登录/协作 |
| 特效覆盖 | 五层完整覆盖：后处理与镜头、粒子与战斗反馈、24 套换装特效、地图环境与材质、UI/屏幕反馈 |
| 条目粒度 | 两级：系统分组 → 原子子项（可独立调参、验证的最小单元） |
| 数据分工 | 人工语义侧车 + 自动技术抽取；语义字段手写，参数/位置/哈希自动生成 |
| 交互深度 | 列表检索 + 详情 + iframe 实时预览 + 版本对比；不做网页内编辑和命令执行 |
| 实时预览 | 内嵌可交互 iframe，按 recipe 一键进入状态；仅使用 URL 参数和现有 `__game` 调试 API |
| 预览触发边界 | 不改游戏源码；无法实时触发的条目降级为静态缩略图并标记 |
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
| 粒子与战斗反馈 | `fx.*` | 7 类粒子原型、发射器、氮气尾焰与余烬、超频光环/法阵/光柱/轨道粒子、护盾、冲撞、武器附能、命中/格挡/招架、撞车烟雾、雷电、烟花、胎雾、气流线、动态光带 |
| 换装特效 | `cos.*` | 24 套预设：`cos.boost.*`（6）、`cos.combat.*`（6）、`cos.aura.*`（5）、`cos.weapon.*`（7） |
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
    "cosmeticPresets": { "expected": 24, "mapped": 24 }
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

- 命令：`npm run workbench:shots -- [--changed|--all|--id <id>]`。
- 实现：临时起本地服务 + 按现有测试约定寻找无头 Chromium（`CHROME_PATH` 优先，回退 Chrome/Edge 默认路径），通过 CDP 打开 `/preview.html?id=<id>`，执行同一条 recipe，等待动画稳定后以 `960×540`、WebP 质量约 78 截取画面。
- 输出：`data/media/<当前快照 fingerprint>/<entryId>.webp`。
- 默认 `--changed`：对比 HEAD 快照，仅捕获新增或修改且变化的条目；无 HEAD 快照时退化为 `--all`。缺少浏览器时给出明确报错，不影响构建。
- 媒体文件随仓库提交；`artifacts/` 仍只放临时输出，不入库。

## 7. HTTP 服务与 API

- 启动：`npm run workbench` → `node tools/workbench/server.mjs`；默认 `127.0.0.1:4173`，可用 `WB_PORT` 或 `--port` 覆盖。
- 所有接口只读 GET，不做 POST/文件写入/命令执行；严格校验请求路径防目录穿越。

| 路由 | 说明 |
|---|---|
| `/` | 工作台静态页面与资源 |
| `/game/` | 以同源方式提供根目录 `Road Rash.html`（只读流式返回） |
| `/preview.html` | 缩略图捕获用的最小预览页（同一 recipe 执行器） |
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
  - 覆盖率：24 套换装预设全部有对应条目（6 尾焰 / 6 战斗 / 5 光环 / 7 武器斩击）；4 张地图 atmosphere 条目存在。
  - 快照中所有条目 `validation.ok === true`。
- 新增 `tests/features/workbench.mjs`（无头浏览器 + CDP，零依赖，遵循现有测试风格）：
  - 默认构建生成快照且重复构建不写盘；`--only/--out` 构建不触碰快照。
  - 启动服务并访问关键 API；页面能渲染概览、档案列表、历史 A/B 对比与 changelog。
  - 预览 recipe 至少验证一个 live 条目（如换装尾焰）可加载并触发无页面错误，一个 image-only 条目显示降级占位。
- 由于不改 `src/`，不要求重跑性能基线；但需执行 `node --check` 于新增脚本及 `node build.mjs` 确认主产物仍正常生成。

## 9. 验收标准

1. `npm run workbench` 启动零依赖本地服务，浏览器打开即可看到概览与快照状态。
2. 特效档案覆盖五层且 24 套换装预设映射完整；可搜索、按层/组/标签筛选。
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
