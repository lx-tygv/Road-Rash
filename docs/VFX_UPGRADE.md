# 全游戏特效工业级品质升级方案

> 文档类型：特效升级设计文档（实施基线，已评审）
> 位置：`docs/VFX_UPGRADE.md`
> 范围：185 条特效档案的五层/三段/材质/性能升级设计、三档预算、试点参数与分批实施清单

## 0. 已确认决策

- 推进顺序：**底座 + 3 条试点确认视觉语言与性能预算，再按类分批**。
- 视觉方向：**保留赛博夜城 / 云阙 / 赤锈 / 幽潮的地图个性与题材配色**，升级集中在层级、剪影、节奏、材质与克制化发光，不做整体暗调电影化重写。
- 画质档位：**分级降级，保 high 流畅**；`ultra` 完整材质，`high` 核心材质 + 减层与降采样，`fast` 只保留形状、三段节奏与基础色。
- 范围：**185 条档案全量覆盖**（163 live + 22 image-only）；`post` 与 `env` 全部纳入，但环境分「Shader 深改」和「灯光节奏/预算统一」两种深度。
- 边界：纯视觉升级，**不改命中判定、伤害、AI、计分与网络同步逻辑**；沿用单文件 IIFE、零新依赖、`node build.mjs` 构建。
- **工程硬红线（Zero-GC & Instancing）**：FX 热路径每帧零新对象/零闭包/零临时数组；全部粒子共用单个实例化 VAO/VBO 与 1 次 `drawArraysInstanced`（distortion 仅在需要时额外 1 次小池实例化）；禁止按效果、层、角色拆分 draw call。

## 1. 现状问题（已核对源码）

- `src/engine/render.js`：`PARTS` 为 2600 上限的 SoA 池，7 种粒子原型（kind 0–6），默认加法混合、CPU 幂函数淡出；无侵蚀、UV 流动、菲涅尔、屏幕折射、局部点光。
- `src/engine/game.js`：hitstop/shake/flash/chroma/camKick 分散在多个命中分支硬编码；超频/尾焰/护盾/冲撞由 `emitRiderFX` 内联发射，层级和节奏未统一。
- `src/engine/cosmetics.js`：24 套预设是 `_make*Fx` 的平面对象，参数以数量/尺寸/颜色为主，没有阶段曲线、形状语义与材质参数。
- `post` 合成目前只有 scene + bloom + streak；全屏闪白和色散直接混入，容易与局部核心高光竞争。
- 性能基线测试要求：high 档 `avgCalls < 120`，`fast.postPasses < ultra.postPasses`、`fast.renderMs < ultra.renderMs`，零 WebGL/console 错误；新增 pass 必须保持这些不等式。
- 工作台：`vfx.catalog.json` 对未知字段报 error，`cosmeticFx` 提取器要求预设配置仍是可解析的纯对象字面量；改锚点/预设结构时需同步 `tools/workbench/lib/extract.mjs` 与目录锚点。

## 2. 五大准则的落地契约

### 2.1 视觉层级（所有效果强制声明三层）

| 层 | 职责 | 读法 | 混合/亮度 | 数量预算 |
|---|---|---|---|---|
| Core 核心层 | 决定轮廓、命中点与判定范围 | 白热中心 / 锐利边缘，最早出现、最晚消失 | 加法，HDR 峰值 ≤ 2.2（普通建议 ≤ 1.9；高能/重击可用至 2.2），Bloom 只允许从这一层触发 | 1–3 个主形状 + 最多 2 个环 |
| Secondary 次级层 | 主体色彩、形态变化 | 主题色拖尾、弧光、碎晶、火焰主体 | 加法或预乘透明，HDR ≤ 1.35，避免整层过曝 | 4–16 个，随档位减层 |
| Ambient 氛围层 | 火星、烟尘、残影、微粒 | 低亮度、慢速、延迟出现 | 预乘 alpha 混合（烟尘 alpha ≤ 0.28），亮度 ≤ 0.6 | 2–8 个，high×0.65、fast×0.35 |

规则：同屏同一事件只允许 **一个视觉焦点**；Core 不得被 Ambient 遮挡；Ambient 不得使用 Bloom 级亮度；`fast` 档至少保留 Core + 简化 Secondary。

### 2.2 三段式节奏（Anticipation → Impact → Dissipation）

每个关键效果声明 `phases: { a, i }`（前摇/爆发占总时长比例）与透明度/缩放曲线；默认比例：

| 类型 | 前摇 | 爆发 | 消散 | 曲线 |
|---|---|---|---|---|
| 瞬时打击 | 30–40ms | 70–90ms | 220–290ms | 前摇收缩 `easeOutCubic`，爆发过冲 `easeOutExpo`（scale 至 1.2–1.32），消散 `easeInOutSine` + 侵蚀 |
| 持续发射（尾焰/光环） | 起始 80–100ms 预燃/蓄能 | 120–150ms 过冲脉冲 | 尾流 180–450ms 衰减 | 连续粒子按生命周期逐颗走同一三段曲线；发射器本身有起始/收尾包络 |
| 环境天气/灯光 | 亮度预降 1 帧 | 双脉冲主峰（间隔 40–70ms） | 余辉 250–400ms | 禁止单次线性闪白 |

- 在 `src/engine/fx.js` 提供 `fxPhaseScale/Alpha/Ramp` 纯数值函数，`prepareParticles` 逐粒子求值，零对象分配。
- 命中顿帧期间粒子用 `dtReal * 0.15` 推进（当前是 `updateParticles(0)`），保证白热峰值在停顿中真实可见；玩法模拟仍保持冻结。

### 2.3 高级材质（Shader & Dynamics）

- **颜色随生命周期**：每层三段色 `hot → theme → dark/smoke`，CPU 在打包顶点前采样，避免每粒子传调色板。
- **边缘溶解/侵蚀**：64×64 可平铺种子噪声纹理 `uFxNoise`（初始化时由 `mulberry32` 生成），消散阶段按噪声阈值裁边，边缘保留 1 条主题色细边（hot edge），替代纯 alpha fade。
- **UV 流动/扰动**：`disturb` 驱动 UV 噪声偏移与流体形状涡旋；`flow` 驱动噪声滚动速度。
- **菲涅尔边缘光**：Billboard 用半球法线近似 `nz = sqrt(1 - dot(uv,uv))`，`rim = pow(1 - nz, p)`；护盾/圆润形状使用，锐利火花保持 rim=0。
- **屏幕折射扭曲**：只对 Core 级高能事件开放。独立低分辨率 distortion mask 渲染（复用粒子顶点缓冲，按 `distortion > 0` 打包进 96/48 上限的小池），合成阶段采样并偏移 scene UV。
- **混合统一**：改用预乘 `ONE, ONE_MINUS_SRC_ALPHA`；加法粒子输出 alpha=0（等效加法），烟尘输出 `rgb*cov, cov`（正常覆盖），单 pass 完成，不增加主粒子 draw call。
- **发光预算**：降低全局依赖——`bloomThreshold` 默认 1.15、`bloomAmt` 基础 0.42、`streakAmt` 基础 0.20；粒子亮度乘数从当前 1.8–2.6 统一收敛到 Core ≤ 2.2、Secondary ≤ 1.35、Ambient ≤ 0.6。

### 2.4 统一形状语言

在 `FX_SHAPE` 中固定 15 种 mask，禁止用同一种圆斑包办所有属性：

| 属性 | 形状语言 | 粒子 kind |
|---|---|---|
| 物理/雷电/斩击 | 锐利尖角、速度对齐、折线 | 1 火花、3 星芒、7 刀弧、9 折线电光 |
| 火焰/流体/仙岚 | 卷曲、上尖下宽、扰动 UV | 5 火焰团、8 花瓣、6 飘带 |
| 治疗/护盾/圆润能量 | 圆环、气泡、柔和边缘 | 0 柔光、2 冲击环、11 气泡（菲涅尔） |
| 暗影/毒雾/破碎 | 不规则、侵蚀缺口、多向碎块 | 4 碎晶、10 烟云（噪声蚀边） |

地图环境保留各自题材形状：霓虹/赤锈偏尖角与故障切片，云阙偏圆润云纹/卷曲，幽潮偏不规则流体与破碎触须。`fx.js` 的 `FX_SHAPE` 常量同时供 `cosmeticFx` 预设和测试引用。

### 2.5 工程性能契约（保持现有三档与测试不等式）

| 项目 | ultra | high（默认） | fast |
|---|---|---|---|
| `particleCap` | 2600 | 1600 | 700 |
| `fxTier`（Shader 分支） | 2 完整 | 1 核心材质 | 0 形状+基础色 |
| 侵蚀/UV 扰动/菲涅尔 | 全开 | 侵蚀+扰动+菲涅尔（1 次噪声采样） | 关 |
| 折射 mask 分辨率 | 1/4，1 次采样 | 1/8，1 次采样 | 关 |
| `fxDistortCap` | 96 | 48 | 0 |
| 同屏局部点光 | 4 | 2 | 0 |
| Ambient 数量倍率 | 1.0 | 0.65 | 0.35 |
| Bloom 级数 / composite taps | 4 / 6 | 3 / 1–3 | 1 / 1 |

- 复用现有 `PARTS` SoA 池；新增字段仍为 `Float32Array`，`prepareParticles` 保持零分配。
- 池满替换改为**按优先级淘汰**（`prio`: Core 0 > Secondary 1 > Ambient 2），Core 永不被随机覆盖；淘汰时优先回收最老的 Ambient。
- 禁止每帧创建对象/数组；FX 描述符、屏幕闪灯、distortion 小池全部预分配。
- 新增 distortion pass 仅 ultra/high 且存在扭曲粒子时执行，保证 `fast.postPasses < ultra.postPasses` 与 high `avgCalls < 120`。

### 2.6 零 GC 与极致批处理（Zero-GC & Instancing）

- **热路径零分配（硬约束）**：逐帧/逐粒子路径禁止创建对象、数组、闭包、临时字符串、展开语法与 `map/filter` 等分配型遍历；统一使用预分配 `Float32Array` SoA、固定长度 FX 事件环、4 槽灯光池、96/48 槽 distortion 小池与复用 scratch 输出参数。发射器继续走 `_pSpawnRaw` 纯数值入口；颜色/阶段采样写入复用 out 参数；描述符在初始化时预绑定，运行期不做 `Object.assign` 或预设合并。
- **单次实例化绘制（硬约束）**：所有粒子（三层、14 种形状、加法/预乘混合）共用同一 VAO/VBO 与一次 `drawArraysInstanced(TRIANGLES, 0, 6, count)`；不按效果、层、角色或材质拆 draw call；distortion 仅在存在扭曲粒子时追加一次小池实例化绘制；`fast` 为 0 次。GPU 上传复用同一持久 VBO 的 `bufferSubData`，不重建 buffer/VAO。
- **批处理而非逐粒子状态（硬约束）**：不使用逐粒子 uniform、逐粒子纹理切换、逐效果 shader 或逐粒子 draw call；共享单张 `uFxNoise`、共享 `uFxTier/uFxTime`，所有色带/阶段参数在 `prepareParticles` 打包进 22 float 实例属性；局部点光仅做每帧一次的定长 uniform 数组上传，灯光数组与颜色矩阵全部复用。
- **复用与合并**：复用现有围巾/尾流/雨/招牌的批量提交路径，不新增逐段或逐粒 DOM/网格 draw call；UI 星火/彩带改为固定上限的批量 DOM（或单容器 CSS 动画）并复用节点；`G.fx` 事件与灯光不产生长生命周期闭包；UI 星火节点池预建并按 `display/transform` 复用，不每帧 `createElement/appendChild`。
- **量化验收（硬指标）**：主粒子每帧实例化 draw call = 1，distortion draw call ∈ {0,1}（仅 ultra/high），`fast` distortion draw call = 0；FX 热路径每帧新分配对象/数组 = 0，300 帧持续发射后 JS 堆无持续增长且 `PARTS.count ≤ particleCap`；性能基准保持 `avgCalls` 不上升、`fast.postPasses < ultra.postPasses`。新增 `tests/features/fx-system.mjs` 通过 `__game.__fxStats()` 校验 draw call/池容量/灯光/扭曲开关，并用 CDP HeapProfiler 采样确认 `fx.js`、`emitRiderFX`、`prepareParticles`、`runPost` 热路径无逐帧分配。

## 3. 底座设计与关键代码接口

### 3.1 新模块 `src/engine/fx.js`

插入 `build.mjs` 的 engineFiles，位置：`math, fx, builder, cosmetics, ...`。仅放纯数据/数学，不依赖 GL：

```js
const FX_ROLE = { CORE: 0, SECONDARY: 1, AMBIENT: 2 };
const FX_SHAPE = { ROUND:0, STREAK:1, RING:2, STAR:3, SHARD:4, FLAME:5, RIBBON:6, BLADE:7, PETAL:8, BOLT:9, SMOKE:10, BUBBLE:11, SIGIL:12, ARC:13, GROUND_SIGIL:14 };
const FX_TIER = { FAST: 0, HIGH: 1, ULTRA: 2 };

function fxPhaseScale(t, aEnd, iEnd, overshoot) { /* 前摇收缩→爆发过冲→回落 */ }
function fxPhaseAlpha(t, aEnd, iEnd, power) { /* 前摇渐入→爆发 1→幂衰减 */ }
function fxRamp3(out, c0, c1, c2, t) { /* 3 段色，结果写 out，不分配 */ }
```

效果描述符保持为纯对象字面量（兼容工作台 `cosmeticFx` 解析器）：

```js
{
  shape: 'sharp',
  phases: { a: 0.09, i: 0.31, overshoot: 1.22 },
  layers: [
    { role: FX_ROLE.CORE, kind: FX_SHAPE.STAR, count: 1, life: [0.06, 0.10], size: [0.65, 1.15],
      ramp: [[2.2,2.2,2.2], [1.0,0.78,0.5], [0.35,0.12,0.08]], erosion: 0, disturb: 0, fresnel: 0, distort: 0.35, mode: 0 },
    { role: FX_ROLE.SECONDARY, kind: FX_SHAPE.STREAK, count: 10, life: [0.14, 0.32], speed: [9, 15],
      ramp: [[1.3,0.75,0.3], [1.0,0.45,0.18], [0.2,0.08,0.06]], erosion: 0.35, disturb: 0.12, mode: 0 },
    { role: FX_ROLE.AMBIENT, kind: FX_SHAPE.SMOKE, count: 2, life: [0.35, 0.65], alpha: 0.22,
      ramp: [[0.35,0.28,0.32], [0.18,0.15,0.18], [0.06,0.05,0.08]], erosion: 0.55, mode: 1 }
  ],
  feedback: { hitstop: 0.05, shake: 0.38, camKick: 0.22, flash: 0.16, chroma: 0.28, light: [5.5, 1.8, 0.10] }
}
```

### 3.2 粒子数据与 Shader v2（`src/engine/render.js`）

在现有 14 float 顶点格式上追加 8 float，共 **22 float/实例**：

```text
loc0 vec3 aPos          loc1 vec3 aVel
loc2 vec4 aColor        // 当前 rgb + 强度/覆盖率 alpha
loc3 vec4 aMisc         // sizeX, sizeY, kind, rot
loc4 vec4 aFx           // normAge, erosion, disturb, seed
loc5 vec4 aFx2          // fresnel, distortion, mode(0加法/1预乘), flow
```

SoA 池新增对应 `Float32Array`：`erosion, disturb, seed, fresnel, distort, mode, flow, p1, p2, prio`。`prepareParticles` 逐粒子计算三段 scale/alpha/色带并打包；Shader 负责空间 mask 与材质。

```glsl
// FS_PARTICLE 核心片段（示意）
float cov = shapeMask(vUV, vKind, vFx.w) * mask;
float keep = 1.0, edge = 0.0;
if (uFxTier > 0.5 && vFx.y > 0.001) {
  float cut = vFx.y * smoothstep(0.40, 1.0, vFx.x);
  float n = texture(uFxNoise, vUV * 0.85 + vFx.w * vec2(0.37, 0.71) + vFlow * uFxTime).r;
  keep = smoothstep(cut - 0.12, cut + 0.12, n);
  edge = keep * (1.0 - smoothstep(cut + 0.08, cut + 0.24, n));
}
float rim = vFx2.x > 0.0 ? pow(1.0 - max(sqrt(max(1.0 - dot(vUV,vUV), 0.0)), 0.0), 3.0) * vFx2.x : 0.0;
vec3 rgb = vColor.rgb + edgeHotColor + rimColor;
vec4 o = vFx2.z < 0.5
  ? vec4(rgb * cov, 0.0)                       // 加法层：alpha=0
  : vec4(rgb * cov, clamp(cov, 0.0, 0.85));    // 预乘透明层（烟尘/雾）
outColor = o; // 混合状态：ONE, ONE_MINUS_SRC_ALPHA
```

- `shapeMask` 增加 kind 7 刀弧、8 花瓣、9 折线电光、10 烟云、11 气泡、12 像素符阵（16×16 量化断环符文 + 中心亮点）、13 分叉电弧（分段折线主闪电 + 高斯辉光 + 上半段支路）；现有 0–11 轮廓保持兼容。
- `uNoise` 为一次性生成纹理，`uFxTier` 由当前档位传入；`fast` 直接跳过噪声采样。
- 失真粒子在 `prepareParticles` 中额外打包到 96/48/0 上限的小 buffer，不额外扫描主池。

### 3.3 屏幕折射与局部点光（`render.js` + `game.js` + `main.js`）

- **折射**：`buildRenderTargets` 新增 `targets.distort`（ultra 1/4、high 1/8，清除 `(0.5,0.5,0,0)`）。`runPost` 在 composite 前绘制失真池（仅 tier>0 且存在粒子）；`FS_COMPOSITE` 在模糊/色散采样前执行：
  ```glsl
  vec2 dist = (texture(uDistort, vUV).rg - 0.5) * uDistortStrength;
  uv = clamp(uv + dist, 0.0008, 0.9992);
  ```
- **局部点光**：`G.fx.lights` 预分配 4 槽 `{x,y,z,r,g,b,radius,life,maxLife}`，由 `_decayFX` 按 `exp(-t*10)` 衰减。`FS_SCENE` 与 `FS_ROAD` 增加最多 4 盏灯的距离平方衰减与 Lambert 项（fast `uFxLightCount=0` 跳过）：
  ```glsl
  vec3 Lv = uFxLightPos[i] - vWorld;
  float d = length(Lv);
  float att = clamp(1.0 - d / uFxLightRad[i], 0.0, 1.0); att *= att;
  float ndl = max(dot(N, Lv / max(d, 1e-4)), 0.0);
  lit += base * uFxLightCol[i] * att * (0.25 + 0.75 * ndl);
  ```
- **后处理**：只做受控发光与合成，不叠加多层全屏泛光。保留 ACES 调色和地图色板；新增 `uDistort/uDistortStrength`；减弱 `hitFlash` 对整屏 whiteout 的依赖，把能量转到局部灯与 Core。

### 3.4 反馈编排（`game.js`）

统一入口，供战斗/道具/撞毁复用，避免各分支手写不同数值：

```js
function fxImpactEvent(spec, wx, wy, wz, opts) {
  // spec.feedback: hitstop / shake / camKick / flash / chroma / light
  fxHitStop(spec.feedback.hitstop); fxShake(spec.feedback.shake);
  fxCameraKick(spec.feedback.camKick); fxHitFlash(spec.feedback.flash);
  fxChroma(spec.feedback.chroma);
  fxLight(wx, wy, wz, spec.feedback.light);
  fxEmitLayered(spec, wx, wy, wz, opts);
}
```

- `fxShake` 保留现有接口，内部改为方向冲量 + 指数衰减的多频扰动；`fxLight` 写入 4 槽池。
- 顿帧期间视觉钟 `dtReal * 0.15` 只影响粒子与灯光，不影响 `G.time`/物理逻辑。

## 4. 三条试点参数（先锁定视觉语言再批量铺开）

试点目标：`fx.combat.hit` + `cos.combat.combat_default`、`fx.nitro.flame-plume` + `cos.boost.boost_default`、`fx.overdrive.rings` + `cos.aura.aura_default`。每组先在工作台独立舞台截图对照，A/B 确认后再扩展到全部预设与事件。

### 试点 A：战斗命中（`fx.combat.hit`，轻击 / 重击）

| 层 | 形状 | 轻击数量 | 重击数量 | 寿命 | 尺寸 / 速度 | 色带 | 材质 |
|---|---|---|---|---|---|---|---|
| Core | 星芒 kind3 + 冲击环 kind2 | 1+1 | 2+2 | 0.06–0.10s | 0.65→1.15 / 环扩 13–19 | 白热→主题暖色→暗红 | 无侵蚀，distort 0.35 |
| Secondary | 火花 kind1 | 10 | 16 + 4 重击副火花 | 0.14–0.32s | 宽 0.045，长 0.8–1.4，速 9–15 | 主题橙→主题 B→暗红 | erosion 0.35，disturb 0.12 |
| Ambient | 碎晶 kind4 + 烟云 kind10 | 3 碎晶 + 2 烟 | 5 碎晶 + 4 烟 | 0.35–0.65s | 碎晶 0.09–0.14；烟 0.35→0.9，alpha 0.22 | 暗紫→炭黑 | 烟云预乘混合，erosion 0.55，不触发 Bloom |

节奏：轻击总 320ms（前摇 30 / 爆发 70 / 消散 220），重击总 420ms（40 / 90 / 290）；爆发期 scale 过冲至 1.22（轻）/1.32（重），消散期 erosion 0→0.85。

反馈（起始值，试点确认后锁定）：

| 项 | 轻击 | 重击 |
|---|---|---|
| Hitstop | 0.050s | 0.075s |
| Camera Shake | 0.38 | 0.55 |
| FOV kick | 0.22 | 0.35 |
| Hit flash | 0.16 | 0.24（不再靠整屏 0.5+ 白闪） |
| Chroma | 0.28 | 0.42 |
| 局部闪灯 | 颜色 `[1.0,0.78,0.50]`，强度 1.8，半径 5.5m，0.10s | 颜色 `[1.0,0.52,0.22]`，强度 2.8，半径 7.5m，0.14s |

`fxEmitLayered` 按档位缩放：high 减少 Secondary 至 60%（≥4）、Ambient 至 65%；fast 保留 Core + 6 颗火花、无烟云/侵蚀/折射/点光。

### 试点 B：氮气尾焰（`fx.nitro.flame-plume`，`boost_default`）

| 层 | 形状 | 发射率 / 双排气管 | 寿命 | 尺寸 / 长度 / 速度 | 色带 | 材质 |
|---|---|---|---|---|---|---|
| Core | 火焰团 kind5 | 28/s | 0.10–0.18s | 0.10–0.16 / 0.26–0.38 / 9 | 冰白→赛博青→深青 | HDR 1.8，disturb 0.15 |
| Secondary | 火焰团 kind5（流体） | 46/s | 0.16–0.30s | 0.15–0.23 / 0.26–0.38 / 9–11 | 青 A→冰青 B→暗青 | erosion 0.25，disturb 0.25，endScale 1.45 |
| Ambient | 火星 kind1 + 烟云 kind10 | 火星 8/s，烟 2/s | 火星 0.35–0.60s，烟 0.35–0.55s | 火星 0.04–0.07，重力 3；烟 0.2→0.5，alpha 0.16 | 浅青→炭黑 | 烟云预乘 alpha，erosion 0.45 |

- 总发射率 84/s（与现行 86/s 基本持平），峰值常住粒子约 27/车手；AI 距离 >60m 时发射率 ×0.6 且关闭烟云。
- 起步包络：80ms 喷口预燃（缩到 0.6→0.9 并渐入）→120ms 爆发（rate ×1.6，长度 ×1.2）→稳定；松开后 180ms 收尾（rate `easeOutCubic` 降为 0，余烬保留）。
- 预设覆盖只改参数：`hellfire` 暗红核 + 熔金尖、erosion 0.35；`jade_mist` 用烟云/菱形雾、disturb 0.4、alpha 0.55；`prism_nova` 保持 hue 循环；其余 boost 共用同一套三层结构。

### 试点 C：超频光环（`fx.overdrive.rings` + `aura_default`）

| 层 | 形状 | 数量 / 频率 | 寿命 | 尺寸 / 速度 | 色带 | 材质 |
|---|---|---|---|---|---|---|
| Core | 冲击环 kind2 | 每 1.2s 1 层（激活时 3 层） | 0.58s | 起始 1.5m，扩张 28m/s，环宽 0.08 | 白热→橙金→暗红 | HDR ≤1.35，erosion 0.35 |
| Secondary | 轨道星芒 kind3 + 火柱 kind5 | 轨道 4 颗；火柱 14/s | 轨道 0.26–0.44s；火柱 0.30–0.50s | 轨道半径 1.05m 切向 2.6；火柱 0.12–0.18 | 主题 A/B 交替→暗色 | disturb 0.2，HDR ≤1.15 |
| Ambient | 余烬 kind5 + 烟云 kind10 | 余烬 14/s；烟 2 团/周期 | 0.30–0.50s | 余烬 0.07–0.12；烟 alpha 0.12 | 余烬主题 C→炭黑 | 预乘混合，低亮度 |

- 节奏：环间隔从现有脉冲叠加改为**亮 0.58s + 静默 0.62s** 的呼吸节拍，避免长期满屏环；激活：100ms 蓄能内收 → 140ms 三环爆发 + 18 burst → 450ms 侵蚀消散。
- 反馈：慢动作 0.35s、shake 0.42、flash 0.16、chroma 0.55、局部灯 `[1.0,0.45,0.10]` 强度 2.2 / 半径 9m / 0.22s。
- high 减至 2–3 个轨道/火柱、Ambient 65%；fast 只保留 Core 环 + 少量余烬，无折射/侵蚀/点光。
- `aura_cyber_matrix` 走 `ROUND/RING` 圆润数据流，`aura_solar_flare` 走 `FLUID` 火柱，`aura_phantom_mist` 走 `BROKEN/FLUID` 噪声雾，形状语言直接来自 `FX_SHAPE`。

## 5. 185 条特效分批映射

| 批次 | 范围 | 条目数 | 深度 |
|---|---|---|---|
| 0 底座 | `fx.particle.*`(7) + `fx.emitter.*`(6) | 13 | 渲染底座与 3 条试点，所有批次共用 |
| 1 战斗打击 | `fx.weapon.*`(3)、`fx.combat.*`(5)、`fx.crash`(1)、`fx.collision`(1)、`fx.lightning.*`(2)、`fx.firework`(1)、`fx.ram`(1)；`cos.combat.*`(6)、`cos.weapon.*`(7) | 27 | 全量三层/三段参数化 + 反馈编排 |
| 2 竞速与载具 | `fx.nitro`(1)、`fx.tire`(1)、`fx.streamline`(1)、`fx.scarf`(1)、`fx.ai`(1)；`cos.boost.*`(6) | 11 | 全量参数化；速度相关 post（motion-blur/speed-lines/FOV）在批次 5 与镜头语汇统一调参 |
| 3 常驻状态 | `fx.overdrive.*`(6)、`fx.shield.*`(2)；`cos.aura.*`(5) | 13 | 全量参数化 + 常驻节拍/预算 |
| 4 环境氛围 | `env.*` 全部（含 4 张地图 atmosphere 与地标） | 60 | 分两层：A 类 Shader 深改（天空/雷暴/雨/湿路倒影/雨环/招牌故障/广告牌 4 模式/全息，约 15–20 条）；B 类地标灯光节奏、色板亮度预算、LOD/每档降级 |
| 5 UI 与屏幕 | `ui.*`(46) + `post.*`(15) | 61 | CSS 三段曲线/关键帧标准化 + HUD 脉冲对齐真实事件时长；post 全量受控 Bloom/闪白/震动/折射，地图调色不变 |

### 各批次验收重点

- **批次 1**：所有命中/招架/格挡/受击/撞毁分支统一走 `fxImpactEvent`；武器斩击弧改用 blade/petal/bolt mask；紫雷用折线电光 + 地面前摇环 + 双段回击闪光；撞毁烟尘用预乘混合且不盖住 Core。
- **批次 2**：6 套 boost 共用三层描述符，仅换形状/色带/erosion/disturb；围巾与尾流保持单次批量提交，不引入逐段 draw call；轮胎水雾与烟尘 alpha 预算纳入 Ambient 上限。
- **批次 3**：超频 6 项（余烬/环/轨道/柱/起爆/激活）共用光环节拍；护盾改为载体附着常驻 overlay（低亮度 `BUBBLE` + 菲涅尔 + 3 枚环绕星芒，随车移动、无世界空间冲击环拖尾），破碎用碎晶 + 短促局部灯；所有常驻效果同屏粒子总数按车手设上限（建议 64，high 48，fast 24）。
- **批次 4**：A 类统一复用 `GLSL_COMMON_NOISE` 与确定性种子；闪电/霓虹闪烁改为三段脉冲而非随机闪白；湿路面保留菲涅尔/倒影，fast 降采样/减少哈希次数；B 类地标只改配色、灯光节拍、自发光亮度与 `uPerfMode` 降级，不重做网格。
- **批次 5**：CSS 统一 easing token（前摇 `cubic-bezier(.5,0,.9,.4)`、爆发 `cubic-bezier(.16,1,.3,1)`、消散 `cubic-bezier(.22,.61,.36,1)`）；结果页/工坊星火与彩带限制 DOM 节点数和层级；post 的 15 项全部保留但降低全屏白闪/色散叠加，统一由 `fx` 曲线驱动。

## 6. 涉及文件与复用

- **新增**：`src/engine/fx.js`（常量/曲线/色带/形状字典）、`tests/features/fx-system.mjs`；本文档 `docs/VFX_UPGRADE.md` 作为准则、描述符 schema 与三档预算的设计基线。
- **修改**：
  - `build.mjs`：engineFiles 插入 `fx`。
  - `src/engine/render.js`：SoA 扩展、Shader v2、噪声纹理、预乘混合、distortion target、点光 uniform、`fxEmitLayered`、档位预设、后处理合成。
  - `src/engine/game.js`：`fxLight`/灯光池、`fxImpactEvent`、顿帧视觉钟、战斗/超频/武器/闪电/撞毁/尾焰/护盾/冲撞接入描述符。
  - `src/engine/cosmetics.js`：24 套预设补充 `shape/phases/layers/材质` 字段，保持纯对象字面量。
  - `src/engine/main.js`：`_decayFX` 灯光衰减、`previewUpdateFlow` 同步视觉钟/曝光与预览开关，暴露 `__game.__fxStats()` 供测试。
  - `src/engine/world.js` 与 `src/maps/*.js`：环境材质参数/灯光节拍/降级开关（批次 4）。
  - `src/engine/ui.js`、`src/style.css`：三段曲线 token 与关键帧统一（批次 5）。
  - `tools/workbench/lib/extract.mjs` 与 `tools/workbench/data/vfx.catalog.json`：若移动函数/锚点或预设嵌套字段影响提取器，同步解析器与锚点；`node build.mjs` 自动更新 `vfx.snapshot.json`。
  - `package.json`、`README.md`：将 `fx-system` 纳入 `test:features` 并补充 `docs/VFX_UPGRADE.md` 入口。
- **复用**：现有 `PARTS` SoA 池与 `_pSpawnRaw/pSpawn/fx*` 发射器、`fxShake/fxHitStop/fxFlash`、`sampleBoostColors`、`_riderCos/_customCombatFx`、`prepareParticles/drawParticles`、`runPost/FS_COMPOSITE`、`QUALITY_PRESETS`、工作台预览与快照链路。不引入打包器或外部资源。

## 7. 实施检查清单

- [x] **0.1 冻结基线**：记录 high/ultra/fast 的粒子数、draw calls、postPasses、renderMs，以及 3 条试点工作台截图（存 `artifacts/`）；基线构建 `artifacts/visual-evidence/baseline/road-rash-baseline.html` 可复现基线对照。
- [x] **0.2 底座**：新增 `fx.js`、噪声纹理、22 float 粒子格式与 Shader v2、预乘混合、优先级淘汰、distortion target、局部点光、Bloom 预算与档位参数；实现 Zero-GC 热路径（预绑定描述符、事件环、scratch out 参数）与单次实例化粒子绘制；构建 + 着色器零报错。
- [x] **0.3 试点**：命中/尾焰/超频光环按 §4 参数接入，工作台独立舞台 + 实机截图对照，确认轮廓清晰、无过曝、high 性能回退在预算内后锁定。视觉实证：`artifacts/visual-evidence/index.html`（`manifest.json` + `README.md`，由 `tools/visual-evidence/` 生成并持续维护；基线 `2839d85` vs 当前构建）包含 `r0001` 的 12 组独立舞台前后对照、17 组四地图实景真实流程前后对照，以及 4 组试点三段节奏帧序列（A 轻击/重击、B、C，8 套 `contact.png` + `player.html` + `meta.json`，560 保存帧/622 原始 screencast 帧）；全部当前 after 采样无 WebGL/console 错误。合并 master 后的 `r0002` 已追加新增 `env.ashen.atmosphere` 通用舞台与 6 组环境实景对照。
- [x] **1 战斗打击批**：27 条全量接入统一描述符与 `fxImpactEvent`；武器 7 套/战斗 6 套预设映射；紫雷/撞毁/烟花/冲撞；完成回归。
- [x] **2 竞速载具批**：11 条 + 6 套 boost；尾焰包络、AI LOD、围巾/尾流/水雾预算。
- [x] **3 常驻状态批**：13 条；护盾 BUBBLE/菲涅尔、超频节拍、常驻每车手粒子上限。
- [x] **4 环境氛围批**：A 类约 15–20 条 Shader 深改；B 类地标灯光节奏与每档降级；四地图逐一性能采样。
- [x] **5 UI/屏幕批**：46 条 CSS 曲线/关键帧与时长对齐；15 条 post 全量受控化，保留地图调色与现有预览行为。
- [x] **6 工作台与文档**：更新锚点/提取器/快照，`npm run workbench:check` 163 条 live 阶段与底图校验通过；更新 README 指向 `docs/VFX_UPGRADE.md`，并同步 package scripts。
- [x] **7 最终验收**：全套构建与测试通过，视觉验收证据包与 3 轮独立评审原始输出已归档到 `artifacts/visual-evidence/`（`reviews/`，含 sha256），生成器与版本面板已沉淀为仓库跟踪工具 `tools/visual-evidence/`（`npm run visual:update` 自动检测变更并追加 release，`visual:update:all` 全量巡检，`visual:verify` 校验），更新实现日志并本地 commit（不自动 push/merge）。

## 8. 验证与验收标准

```bash
node build.mjs
npm run workbench:check
npm run test:smoke
npm run test:features
npm run test:perf
```

- **结构验收**：所有 live 效果有显式三层/三段参数（或通过共享发射器继承）；`FX_SHAPE` 与形状属性匹配；cosmetic 25 套全部映射；`workbench:check` 零 error。
- **视觉验收**：每批在工作台独立舞台 + 对应地图实景截图对照（升级前/后，`artifacts/` 不提交）；Core 轮廓可读、Ambient 不抢焦、无持续全屏过曝；三段节奏在录制帧序列中可见（前摇收缩/爆发过冲/侵蚀消散）。实证归档在 `artifacts/visual-evidence/`（入口 `index.html`，追加式版本清单 `manifest.json` schema v2，说明 `README.md`；持续维护命令 `npm run visual:update` / `visual:update:all` / `visual:index` / `visual:verify`，生成器在 `tools/visual-evidence/`）：`r0001` 含 12 组工作台舞台对、17 组四地图实景真实流程对、`pilot-a-combat`/`pilot-a-heavy`/`pilot-b-nitro`/`pilot-c-overdrive` 四组 before/after 帧序列（原始 JPEG 帧 + 3×3 接触表 + 可逐帧播放的 `player.html`）与 `reviews/` 三轮评审原文；`r0002` 追加合并 master 新增的 `env.ashen.atmosphere` 自动舞台与 6 组环境实景对照（before 自动继承历史 after，旧版本资产不覆盖）。
- **反馈验收**：轻/重命中 hitstop、shake、局部灯、闪白/色散参数符合表值；顿帧内仍能看到 Core 峰值；命中逻辑/伤害与旧版一致。
- **性能与批处理验收**：零 WebGL/console 错误；high `avgCalls < 120`；`fast.postPasses < ultra.postPasses`、`fast.renderMs < ultra.renderMs` 保持；粒子池不超 caps、Core 不被淘汰；主粒子仅 1 次实例化 draw call（distortion 另计且 fast 为 0）；`prepareParticles` 不重建 VBO/VAO；FX 热路径无逐帧对象/数组分配；300 帧持续发射后无 JS 堆持续增长；新增测试 `tests/features/fx-system.mjs` 覆盖：
  - 三档切换后 `fxTier` 与 distortion target/灯数正确；
  - 每个试点三层粒子数与 HDR 上限在预算内；
  - 连续模拟无每帧对象分配导致的粒子上限溢出/池信息异常；
  - 低档关闭侵蚀/折射/点光且仍保留 Core；
  - 工作台对应 live 舞台可正常预览。
- **回退开关**：保留旧发射器行为兼容（未传新参数的调用按现有加法粒子路径执行），若某批出问题可按批次/档位关闭高级材质而不影响玩法；任何回退路径仍必须满足 Zero-GC 与单次实例化绘制约束。

## 9. 实施日志

- **2026-12-20 底座与三试点**（`cb1f597`）：新增 `src/engine/fx.js` 契约、22-float 粒子 v2、噪声纹理、distortion target、局部点光、质量档位与 `fxEmitLayered` / `fxImpactEvent`；三条试点接入并补充 `tests/features/fx-system.mjs`。
- **批次 1 战斗打击**（`5b3a4e8`）：17 条战斗/武器描述符与 7 套武器预设完成分层化，命中/伤害/计分语义不变。
- **批次 2 竞速载具**（`e817a1c`）：氮气包络、AI LOD、围巾/尾流/水雾预算与 6 套 boost 预设完成。
- **批次 3 常驻状态**（`11300e6`）：超频节拍、护盾能量/破碎与每车手常驻粒子上限完成。
- **批次 4 环境氛围**（`a821ac7`）：四地图 `fxProfile`、环境 shader 节奏/故障/雨雾与确定性闪电完成，全量地图冒烟与性能基准通过。
- **批次 5 UI/屏幕**（`590e535`）：结果页固定节点池（76 sparks / 130 shards 单容器）、easing/duration token 与 15 条 post 受控化完成。
- **工作台与文档集成**（`8c7545d`）：更新 README/package/docs 指向、快照与 `npm run workbench:check` 校验。
- **联机 guest 计时修复**（`c7474d4`）：guest 顿帧期间 `bubbleT` 改为按真实帧时长递减，避免联机标签滞留在顿帧中。
- **独立评审第 1 轮修复**（`72b4e42`）：guest 视觉钟与 host 对齐（hitstop 0.15× / slow-mo 0.36×）并补发自身常驻车手特效；预览组件 mask 改为模块级池化数组、消除每帧分配；fast 轻击保底 6 颗 Secondary 火花并补强断言；AI 尾焰/轮胎发射槽拆分（72×32）与 `overflowEvictions` 计数语义修正；测试补充 guest 视觉钟/车手特效、mask 引用复用与普通世界渲染 180 帧堆采样；同步 §2.1 Core 口径为统一 ≤2.2。
- **独立评审第 2 轮修复**（`328b5f1`）：装备/预览 loadout 增加 revision 缓存（`achGetEquipped` / `achGetEffectiveLoadout`）、`defaultLoadout` 共享常量，`emitRiderFX` 仅 boost/over 时解析装饰；超频 Secondary 层（默认描述符 + 5 套 aura 预设）加 `minTier: 1`，fast 只保留 Core 环 + Ambient 余烬；high 激活/稳态将轨道/火柱收敛到 2–3 个，连续 heavy 激活分支复用统一 role/tier 缩放；堆采样统计热函数后代并纳入 loadout 调用链，补充超频 fast/high 断言。
- **独立评审第 3 轮**（基线 `697bb22`）：全新只读评审结论 `PASS`，无阻塞项；确认第 2 轮 loadout 缓存、fast/high 超频收敛、后代堆采样与 `previewBoardMode` 修复，以及实例化绘制、档位/HDR 预算、185 锚点与快照 fresh、UI 节点池/CSS token、文档与脚本集成。保留两条非阻塞提示：事件驱动 `fxGlow` 计时路径的临时 opts 字面量、历史 media 指纹目录不影响工作台检查。
- **视觉验收证据与评审存档**（`908b570`）：新增 `artifacts/capture-visual-evidence.mjs`（零依赖 Chrome headless + CDP），以基线 `2839d85` 与当前构建 `1880e4e` 生成并归档 `artifacts/visual-evidence/`：`index.html` 画廊 + `manifest.json` + `README.md`、12 组独立舞台前后对照（24 PNG）、17 组四地图实景真实流程前后对照（34 PNG，含四地图环境与结算页 DOM）、4 组试点三段节奏帧序列（8 套 contact/player/meta，560 保存帧/622 原始 screencast 帧）、3 份原始独立评审存档（`round1-needs-fix.md` / `round2-needs-fix.md` / `round3-pass.md`，未改写并记录 sha256）。当前构建全部对照 after 采样 `glErrors=[]`/`errors=null`；按 §8 复核 Core 轮廓、Ambient 不抢焦、过曝收敛与三段节奏可见，并记录基线统计口径、`fx.combat.hit` 预览语义、环境闪电同级设置等限制。证据目录位于已忽略的 `artifacts/`，不随提交入库。
- **苍雷符印氮气预设**（2026-12-23）：参考 `dev/lightning-strike` 像素闪电语言，新增两种程序化 mask——kind=12 `SIGIL`（16×16 像素量化断环符文 + 中心亮点）与 kind=13 `ARC`（分段折线主闪电 + 高斯辉光 + 上半段分叉支路）；`FX_SHAPE` 由 12 种扩到 14 种，仍共用单 VAO/VBO 与一次实例化 draw call。`src/engine/cosmetics.js` 新增第 7 套 boost 预设 `boost_storm_sigil`（苍雷符印，`achId=null` 免费解锁，`style='stormSigil'`，9 层：Core ARC×16/FLAME×26/SIGIL×10、Secondary ARC×22/FLAME×40/STREAK×12+5、Ambient FLAME×6/SMOKE×2.4 minTier=1，HDR 上限内）。按用户要求点火为持续电弧，不含上方落雷或闪白反馈；`src/engine/ui.js` 对非 default 免费条目显示「免费解锁 · 初始可用」。新增工作台条目 `fx.particle.sigil-ring`、`fx.particle.arc-fork`、`cos.boost.boost_storm_sigil`，`tests/features/fx-system.mjs` 增加风暴符印描述符/HDR 上限/high+fast 发射断言，`tests/features/achievements.mjs` 与 `tests/features/workbench.mjs` 计数更新。
- **苍雷符印二次迭代**（2026-12-23）：按用户现场反馈改为「贴地符印 + 排气管后喷电弧」——`FX_SHAPE` 增加 `GROUND_SIGIL:14`（总 15 种），`VS_PARTICLE` 将 kind 14 沿道路平面投影并按 `rot` 旋转平铺车尾地面，`FS_PARTICLE` 与 kind 12 共用 24×24 量化符文环；kind 13 `ARC` 改为沿速度方向拉伸的 5 段锯齿主闪电 + 分叉支路；`fxEmitLayered` 增加每层可选 `spread`。`render.js` 新增预分配 `_fxGroundSigils` 常驻槽与 `fxGroundSigilOn/Off/Reset/Tick`，氮气期间持续渐入/脉动/旋转、关闭后淡出，作为额外 kind 14 实例并入同一粒子 VBO 与一次实例化 draw call，零每帧分配。`boost_storm_sigil` 设 `groundSigil:1`，重构 9 层为后喷电弧束（Core ARC rate34 spread0.11 / Secondary ARC rate24 spread0.14）+ 冷焰/圆光/星火/余烬/蓝烟；实景截图验证符印常亮与收气消失、电弧自双排气管向后喷射。
- **苍雷符印三次迭代：流水尾流 + 双排气管独立喷射**（2026-12-24）：`FX_SHAPE` 增加 `STREAM:15`（fluid 家族，总 16 种）；`FS_PARTICLE` 新增 kind 15 连续流幕 mask（水滴形收束 + 柔和焰体 + 高亮中心细丝 + 流动波纹/条纹，替换原先细碎虚线观感）；`VS_PARTICLE` 将 kind 15 与 STREAK 同样沿屏幕 -Z 投影拉长。`render.js fxEmitLayered` 支持 `opts.velX/velZ` 继承载体速度；`game.js emitRiderFX / emitAIBikeGlow` 改为每帧双排气管独立发射（左右锚点 `±0.31`，各自独立 rate 累加槽：玩家 `seatBase+1/+5`，AI `aiFlameSlot` 与 `72+id%24`，均 ≤95），预演冻结舞台时载体速度为 0。`fx.js` 的氮气/青色/赤焰 AI 尾流描述符与 `cosmetics.js` 全部 boost 预设的尾流层改用 STREAM（基础 7 层、风暴符印 9 层，HDR 上限：Core ≤2.2 / Secondary ≤1.35 / Ambient ≤0.6），`boost_storm_sigil` 调亮为电光冰蓝并降低符印环亮度（颜色 0.14,0.38,0.95 × alpha 0.68，脉动 0.9±0.1），仍以 kind 14 贴地常驻并入单次实例化绘制。同步更新 `docs/WORKBENCH.md`、`tests/features/fx-system.mjs` 与 `vfx.snapshot.json`。
- **苍雷符印四次迭代：稳态配额与层重排**（2026-12-24）：氮气粒子 owner 硬上限 ultra 64 / high 48 / fast 24；将烟雾与柔光 billboard 次级层前移到 Core 层之前，并在 `fxEmitLayered` 中通过 `opts.ownerReserve` 仅对 Core 预留配额（`game.js` 按档位设 14/10/8），保证 Secondary 不被饿死、双排气管流幕在持续氮气下不断裂；预演模式禁用 `rearView` 过滤以稳定显示后喷尾流；全部 boost 预设与氮气描述符最终 14 层。同步更新 `fx.particle.arc-fork` 锚点、`vfx.snapshot.json`（63 条刷新）、`docs/WORKBENCH.md` §18 与 `tests/features/fx-system.mjs`。
- **苍雷符印五次迭代：针状双束减法重调与路面湿滑反光**（2026-12-24）：修正追尾视角 STREAM/ARC/STREAK 轴向——不再沿屏幕向下（`uCamUp`）把几何插进路面，而在 VS 中以真实世界向后下方向量展开（长度保留深度与透视），宽度保持面向相机；`fxEmitLayered` 连续发射改为按粒子完整初速预补偿，新生头零帧贴合双排气管口；`game.js` 双喷口锚点对齐模型管口（±0.305 / 0.835 / 1.035）。`FS_PARTICLE` kind15 重写为细长针状高压锥：taper 指数改为 1.4/1.25 幂次收尖、径向白热核心收窄（cw 0.22/0.18）并沿针身渐隐、电光青蓝外缘，喷口暖白起燃由 kind0 暖光与白热丝 ramp 承担；kind1 改为头亮尾细的针状火星；kind14 在 `flow>0.5` 时渲染无硬边图案的纵向湿滑反光（双峰光池）。`boost_storm_sigil` 由 14 层精简为 5 层（Secondary 长针火花 ×36、Ambient 余烬 ×14、Core 喷口暖光 ×22 + 白热核心丝 ×24 + 主焰体 ×40），移除地面符印（`groundSigil:0`/不再调用）、移除 ARC 层与烟雾层，改用 `roadGlow:1` 激活路面色；基础 boost 预设同步收紧为同向针焰并统一 `phases {a:0.01,i:0.03,overshoot:1.0}`；氮气喷射期间隐藏玩家围巾光带（避免夜隼品红 scarf 被误认为残影）；同步更新 `tests/features/fx-system.mjs` 风暴符印断言（5 层/无 ARC/无烟雾/roadGlow 反光槽）、`vfx.catalog.json` 文案与 `vfx.snapshot.json`。
- **苍雷符印六次迭代：排气管口单源锚定与左右对称双束**（2026-12-24）：排查并修复双喷口起点错位/左右角度不对称——`entities.js` 抽出 `BIKE_EXHAUST_X/Y/Z` 与 `bikeRootBasis/bikeExhaustMouth`，车身网格双喷口与 `game.js` 发射点共用同一根变换（含 lean/pitch/bob）；`render.js` 粒子顶点新增 `aJetDir`（stride 22→25，含 distortion 池/拷贝同步）与 `uCamPos`，kind15 及锚定 kind1/13 沿每个喷口真实世界射流方向展开并保持头部锚点；`game.js _fxBikeExhaustSetup` 用相机图像平面求镜像 ±0.07 窄 V、再沿视线补回世界向后分量（保留旧透视长度且不插进路面），`main.js primeCameraForFx` 在发射前预测本帧追尾相机并还原平滑状态，避免一帧相机滞后打破左右对称；AI 双喷口同样复用该锚点/方向。验证：`tests/features/fx-system.mjs`、`tests/features/workbench.mjs`、`tests/smoke/map-runtime.mjs` 通过，`npm run workbench:check` fresh，实景截图（430 km/h）实测双束投影斜率 ±0.07、起点贴合橙色管口中心。
- **苍雷符印七次迭代：根部饱满化 + 双层高速针状火星丝**（2026-12-24）：按「实现 → 实拍截图 → 独立视觉验收」闭环精修（固定基准：直行、氮气开启、370 km/h 实景，全屏 + 车尾双喷焰局部放大图）。锁定双排气管口锚定、头部锚定与左右对称角度，不回退地面符印/烟雾/遮挡。`FS_PARTICLE` kind15 `STREAM` 增加 bell 宽度包络：`t=0` 贴合排气管口径，`t=0.08~0.30` 微微鼓起（白核加厚、蓝鞘更饱满），`t=0.35~1.0` 平滑收束为极细尖针（`taper=belly*pow(1-smoothstep(0.32,1.0,t),1.7)`），白热核心沿针身渐隐。`boost_storm_sigil` 由 5 层扩为 6 层：`Secondary` 新增内束（kind1 rate46 spread0.65 speed22~31）与外扇宽锥（kind1 rate34 spread1.15 speed18~27）两层极细针状青白火星丝；`Core` 喷口暖光×16 + 白热丝×16 + 主焰体×38；`Ambient` 短余烬×8。独立视觉验收 4.35/5.0 通过（一票否决全部通过，24 项细项：根部 1.4、尾段 1.3、火星丝 1.2、贴合度 0.45）。同步更新 `tests/features/fx-system.mjs` 风暴符印 6 层断言与精修上限、`vfx.catalog.json` 文案与快照、`docs/WORKBENCH.md` §21。
- **苍雷符印八次迭代：主焰排气管实时锚定，横移无分身残影**（2026-12-25）：排查确认主喷焰 Core 层（喷口暖光 kind0 + 白热丝 kind15 + 主焰体 kind15）为世界空间粒子，按一次性载体速度预补偿出生后留在旧世界 X，左右变道时在旧喷口位置拖出平行“分身残影”。新增实时排气管锚点表 `FX_ANCHORS`（64 槽、预分配零 GC）与 `fxSetExhaustAnchor`；`game.js emitRiderFX / emitAIBikeGlow` 每步登记左右喷口锚点（玩家 1..8、AI 9..56），`fxEmitLayered` 对声明 `follow:1` 的层扣除载体初速并令粒子每步继承当前喷口位移 `dx/dy/dz`，同时刷新射流方向，保持初速相对推进与头部锚定不变；`boost_storm_sigil` 三层 Core 启用 `follow:1`，外围双层针状火星丝与 Ambient 仍保持世界空间拖尾。直行视觉（根部包络/亮度/对齐）不变；`tests/features/fx-system.mjs` 增加 Core 锚定/Secondary 非锚定及预览锚定粒子计数断言；左右大幅变道实拍无分离残影。同步更新 `vfx.catalog.json`、`docs/WORKBENCH.md` §22 与快照。
- **苍雷符印九次迭代：压弯倾斜跟随（2026-12-25）**：排查压弯时喷焰僵硬竖直——排气管口锚点已取 `bikeRootBasis` 含 lean 的旋转后坐标，但 `_fxBikeExhaustSetup` 射流方向在相机图像平面写死为屏幕向下 `s0=(0,-1)` 与水平镜像 `±perp`，未应用车身 roll。改为计算未倾斜路面侧轴 `R0=normalize(cross(F, worldUp))` 与倾斜后 `R'` 在喷口中点相机投影平面的有符号 roll 角，将镜像双射流与外围火星丝发射方向整体旋转同一角度（正负号由 `R'` 决定，左右两侧同号同量，左/右压弯互换高低喷口），保留头部锚定、喷口暖光与反向世界分量；与横移锚定共用同一套随排气管姿态逻辑。`tests/features/fx-system.mjs` 新增 `__fxExhaustRig` 压弯探针断言；实景直行/左右变道/左右压弯截图 `artifacts/lean/after2/` 均无分身残影且喷焰与车身倾斜一致；`npm run workbench:check` fresh。
- **持续视觉证据面板与跟踪工具**（`tools/visual-evidence/`）：将上述一次性证据包无损迁移为 schema v2 追加式版本清单（`r0001` 基线 `2839d85 → 1880e4e`，保留原布局与 12/17/4 组及评审原文），新增零依赖生成器 `capture.mjs` 与 `lib/{browser,scenarios,detect,manifest,capture,index-render}.mjs`：`npm run visual:update` 自动检测 `vfx.catalog.json` / `vfx.snapshot.json` / 锚点源文件变化并追加 release（before 继承历史最新 after），`visual:update:all` 全量巡检并对未预置的 live catalog 条目自动执行工作台通用舞台（`preview.html` + `retriggerTarget`），`visual:verify` 校验清单资产/序列帧/面板链接；面板支持版本切换、导航仅滚动当前版本、评审原文常驻展示。合并 master（`77e4e3d`）新增 `env.ashen.atmosphere` 已由自动检测生成 `r0002`：通用舞台 1 组 + 环境实景 6 组，`visual:verify` 106 文件/100 链接/0 error；新增零浏览器快速测试 `tests/features/visual-evidence-tool.mjs` 并纳入 `npm run test:features`；同步 `README.md`、`docs/WORKBENCH.md`、`package.json` 与 `tools/visual-evidence/README.md`。面板与截图仍位于被忽略的 `artifacts/visual-evidence/`，不随提交入库。

- **全部氮气预设实时排气管锚定**（2026-12-25）：修复上一轮仅对 `boost_storm_sigil` 启用 `follow:1` 的遗漏——`_makeBoostFx` 基础层中所有主焰 Core 层（白热丝/主焰体/暖白核心 STREAM 与喷口光团 ROUND）及外焰鞘 Secondary STREAM 均加 `follow:1`，`fx.js` 三个描述符（氮气、AI 青蓝、AI 炽金）同步补齐；外围细针火星（Secondary kind1）与 Ambient 保持 `follow:0` 世界空间拖尾。`tests/features/fx-system.mjs` 新增全部 7 套 boost 预设与 2 个 descriptor 的分层 `follow` 断言及默认预设横移模拟断言（锚定主焰粒子随喷口 +1.6m 位移、世界空间火星不动）；构建后实景直行/左右变道截图无分离残影，`npm run workbench:check` fresh。

## 10. 已确认执行基线

- 批准上述底座接口、零 GC 与实例化要求、三档预算及三条试点参数作为实施基线。
- 试点通过后按「战斗 → 竞速 → 常驻 → 环境 → UI/屏幕」顺序推进；每批完成后重新构建 `Road Rash.html`、运行受影响测试（含工作台校验与性能基准），并完成一次本地 git 提交；不自动 push 或 merge。

- **武器特效速度继承与装扮武器拾取生效**（2026-12-25）：武器挥击/命中/常驻 infuse 粒子统一继承载体路面切线速度（`_riderCarryVel` → `fxEmitLayered` 的 `velX/velZ`；`fxSparks/fxBurst` 支持 `opts.vx/vz`），消除高速反向拖影；`entities.js` 与 `_weaponFxPreset/_weaponInfuseSpec/_emitWeaponHitFx` 使已装扮武器在拾取武器道具后仍绘制装扮模型/材质与 `weapon:*` 特效，未装扮保持默认球棒与默认特效。验证：`tests/features/weapon-fx.mjs` 29+23 断言、`tests/features/fx-system.mjs`、`map-runtime`、workbench check。
- **武器装扮持械门控与持械动作修复**（2026-12-25）：`game.js` 新增共享派生源 `heldWeaponState(r)`（唯一玩法持械条件 `weaponCharges > 0`，标题/衣柜/工作台 `PREVIEW.enabled` 为预览例外），`drawRacer / playerAttack / fxWeaponSlash / emitPlayerSlashFx / _emitWeaponHitFx / 常驻 infuse / debugWeaponFxState / previewRiderFx` 统一读取；race 空手不再绘制装扮或默认球棒网格，也不发射武器斩击/命中/常驻 Cue，充能耗尽后网格立即消失、既有挥击自然播完。攻击解耦为玩法 `attackClass`（light/heavy/weapon，保持原伤害/范围/计分/SFX/命中帧数值不变）与表现 `animKind`（punch/kick/weaponSwingLeft/weaponSwingRight），持械 Q/E 进入显式 `swingLeft/swingRight` 状态机的 windup → active → recovery → idle；每把武器在 `cosmetics.js` 配置独立 `attackSet`（profile/style/windup/hitAt/dur/lunge/pose，默认 `bat_default` 保持 0.075/0.13/0.48/+0.55），Q 经 `handL`、E 经 `handR` 握把 socket 挂载，待机/收招回到右手，上半身层保证持械时腿保持骑行姿态；`previewRiderFx('weapon')` 使用新持械挥击动作。文案按装扮名替换球棒/棒球棒/暴走球棒（拾取 pop/feed、命中 label、HUD buff pill、MP pickup feed、`debugWeaponFxState.itemName`），`wpn_none` 默认仍按球棒。验证：`tests/features/weapon-fx.mjs` 29+23+41+10+6 断言、`tests/features/fx-system.mjs`、`npm run test:features`、`npm run workbench:check` 均通过。
- **战斗打击特效重构：硬核风格化 Stylized Kinetic Cyber-Impact**（2026-12-27）：`fx.combat.hit` / `fx.combat.heavy` 与 5 个非默认 fxCombat 预设全部换到新的硬边赛璐璐基底（保留预设各自主题色系；`combat_default` 回退 `FX_HIT_LIGHT_SPEC` / `FX_HIT_HEAVY_SPEC`）。瞬爆三段包络总时长 ~320ms、取消预备收缩：`phases.a≈0.001` + `overshoot` 配合 `instant:1`/`spin` 使 t=0 首帧满峰值（Stage 1 0–30ms 非对称硬边星芒 + 过曝白核 + 扩张闪片；Stage 2 15–130ms 极坐标高频角向噪点 + `smoothstep(t, t+0.04)`/`discard` 硬边侵蚀环 + 沿 `opts.dirX/dirY/dirZ` 的定向新月斩痕 + 低模分面碎块；Stage 3 20–320ms 指数风阻 `vel *= exp(-drag*dt)` + 重力 + 随机湍流 + 行驶反向 Slipstream 风偏置的锥形拉伸火星/余烬）。`render.js` 扩展 `VS_PARTICLE`/`FS_PARTICLE` 程序化 SDF 形状 16–21（`STAR_SPIKE`/`FLASH_HEX`/`EROSION_RING`/`CRESCENT_ARC`/`FACET_SHARD`/`WIND_SPARK`），保持同一实例化批 1 次粒子 draw call、零 GC 预分配池（新增 `turb`/`wind` 字段与由速度矢量写入 `jetX/Y/Z` 拖尾通道，`updateParticles` 用指数 drag + slipstream）；三段式 HDR Color Ramp（纯白 2.2 封顶→#FFE600→#FF3D00→#FF007F，Core≤2.2 / Secondary≤1.35 / Ambient≤0.6，烟 alpha≤0.28，mode 1 仅 Ambient）；主星芒/翻片/侵蚀环/新月弧按角色排序 + 视线方向拉近（View-Space Pull-Forward），降低躯干裁切（同批单 draw 无法逐实例 renderOrder，采用视向拉近+按角色生成顺序+深度缓冲保留 3D 遮挡的方案）；渲染混合中 spark/star additive、dark facet/smoke premult NormalBlending。`game.js` 点光 `fxLight` 新增 `env` 指数包络：战斗命中的 PointLight 0ms 打满、`exp(-3.2*u)` 线性归一至 90ms 归零（`main.js _decayFxLights` 与 `render.js` 上传 fade 严格一致），fast 档 `fxLightCount=0` 无灯。同步更新 `tests/features/fx-system.mjs`（轻/重 Core 计数、fast 精确计数 Core 2 / Secondary 14 / Ambient 2、新增首帧峰值/星芒/新月/风阻/点光包络断言与冷启动预热帧，保留 HDR/烟/单 draw/无 GL 错/零 GC/owner cap 红线）、`tools/visual-evidence/lib/scenarios.mjs`（`pilot-a-combat` 采样 `[-50,4,20,39,57,112,148,230,343]ms` 与瞬爆三段 phaseNote，`pilot-a__fx.combat.hit` waitMs 22ms 捕峰值）、`tools/workbench/data/vfx.catalog.json`（fx.combat.hit 与 6 个 combat 预设描述）与 `vfx.snapshot.json`。验证：`node build.mjs`、`npm run test:fx`、`node tests/features/workbench.mjs`、`node tests/features/visual-evidence-tool.mjs`、`npm run workbench:check` 均通过；重生成 `pilot-a-combat` 3×3 contact sheet 并复核 9 帧无空帧、无 WebGL/console 错误。
- **战斗打击特效重构二轮修复：严格评审阻塞项收口**（2026-12-27）：针对首轮独立评审 7 项阻塞逐条修复。① 前景防裁切：`VS_PARTICLE` 对 kind 16–19 将视向拉近提升至 1.1m，并将裁剪空间深度压到近平面优先（`gl_Position.z = -0.999*w`，`depthWrite:false`），保持单实例化 draw call 同时彻底消除骑手/摩托躯干穿插；低模碎块/风阻火星仍走正常三维遮挡。② 节奏收紧：Stage 2 侵蚀环/新月弧寿命缩短至 ~120–185ms（色散侵蚀提前完成），由 Stage 3 接管；Stage 3 `WIND_SPARK`(kind 21) 改为面向相机沿速度矢量拉伸的锥形拖尾面片（头粗尾细、初速 11–21、`exp(-drag*dt)` 拉丝减速 + 重力 + 湍流 + 沿摩托行驶 -Z 的 slipstream 风偏置），数量/尺寸提升并延续至 ~320ms，无空帧。③ 色彩分离：核心 overexpose 混入纯白 `vec3(2.2)`（Core≤2.2 封顶）不再偏粉；Secondary/Ambient/Dark ramp 改为高饱和黄→橙→红与深红/橙红，暗色碎块不再发灰棕；`flow 0.6` 触发边缘品红段，并令全部 5 个非默认预设与默认基底继承 `wind`、`flow 0.6` 与各自主题饱和色带 + 高饱和深色 Ambient 碎块（mode 1 premult）。④ 点光源：`fxLight` 增加 `env` 指数包络并新增 `fxLightEnvFade` 共享公式（`exp(-3.2*u)` 归一，0ms 满峰值、90ms 内归零），`previewUpdateFlow` 改用与粒子同一 `visDt`（hitstop 0.15× / slow-mo 0.36×）；fast 档仍无灯无烟无畸变（精确计数 Core 2 / Secondary 14 / Ambient 4）。⑤ 调试与证据：`__fxSpecs` 暴露轻/重与 5 个预设（含 `cos.combat.combat_*` 键），`__fxStats` 增加 `simTime`/点光 `age/env/fade`；`tools/visual-evidence/lib/capture.mjs` 移除确定性回退与 `VE_SEQ_MODE`，改为一次连续命中、真实 rAF 推进、在 rAF 回调内于目标毫秒读取当前渲染帧（canvas 同帧读帧，不重触发/不冻结），meta 记录真实 `relMs`/`simAgeMs` 与 git `commit/dirty/branch/sourceTreeHash`，`sequenceCoversTargets` 收紧为 post `|simAgeMs-t|≤20ms` / pre `|relMs-t|≤18ms`，并记录 `rawFrameCount`/每帧原始时间；`scenarios.mjs` 为 `fx.combat.heavy` 与 5 个 `cos.combat.combat_<preset>` 增加 3×3 序列并让 `pilot-a__fx.combat.hit` 阶段卡在 24ms 捕峰值。`tests/features/fx-system.mjs` 修复 `test:fx` 偶发失败（采样改到发射同步快照读取计数/点光，风暴符印循环重臂，工作台预览重试），并新增运行时断言覆盖星芒白核、侵蚀环/新月弧消失时序、锥形拖尾火星与 -Z 尾流、点光 0→满→90ms 归零及 6 个 preset 的 wind/flow/mode 契约。同步更新 `vfx.catalog.json` 描述与 `vfx.snapshot.json`（由 `node build.mjs` 重建）。验证：`node build.mjs`、`npm run test:fx`、`node tests/features/workbench.mjs`、`node tests/features/visual-evidence-tool.mjs`、`npm run workbench:check`、真实连续 3×3 接触表（`pilot-a-combat`、`pilot-a-heavy` 与 5 个 preset，最终以干净 commit 重生成于 `artifacts/visual-evidence/`，meta 记录 commit/dirty/sourceTreeHash 与 simAgeMs）均通过，全程无 WebGL/console 错误。
