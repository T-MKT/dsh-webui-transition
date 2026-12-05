# v2.1.2：dialog 的缩放原点修复：代码结构与开发进度

> 本文档是本次编码的真源：确定后直接照着它编码；节点编号在编码期间保持不变（提交信息用它指明完成到哪）。
> 状态：`- [ ]` 未完成 / `- [x]` 已完成。一个最小节点完成 = 其下全部要点已勾选，且“完成判据”成立。
> 版本/分支：`v2.1.2` / `fix/v2.1.2/dialog`（worktree：`.agents/worktrees/fix/v2.1.2/dialog`）；基线 `637ab98`（与 `fix/v2.1.2/main` 是同一提交），**不含** sibling 分支 `fix/v2.1.2/anim-scope` 的视觉卡改动；dsh 基线 `0.2.3-alpha.3`，`engines.dsh` 不变。
> 环境：本 worktree 没有 `node_modules`，第一次验证前先在 worktree 内 `pnpm install`（§3.0.1）。

## 1 需求与范围

**需求**：修复 dialog 的缩放原点。当前只有设置面板靠 `data-dsh-transition-origin="center"` 打标才从中心缩放；其余 `role="dialog"` 表面一律按触发源（或指针回退）定位 `transform-origin`，于是 Modal 卡片（安装/更新向导、目录选择器、风险确认）、图片灯箱、PlatformOverlay 这类**居中或全屏**的表面会从角落/侧边缩放，方向明显错误。

修复后按**形态**决定原点，菜单与列表不受影响：

| dialog 形态 | 判定依据 | 修复后原点 | 示例 |
| --- | --- | --- | --- |
| 模态卡片 | 同级有宿主遮罩（`findMask`：`aria-hidden="true"` + class 含 `mask`、无 role） | 自身正中心 | 设置面板、安装/更新向导、目录选择器、风险确认 |
| 全屏覆盖层 | 矩形铺满 client 视口（两轴 ±1px） | 自身正中心（接受收放期间约 1% 的对称露边，用户已确认） | 图片灯箱、PlatformOverlay |
| 锚定弹层 | 既无同级遮罩、也不铺满视口 | **保持现状**：触发源最近边/点 → 指针回退 → 仅淡入 | 统计气泡、turn usage、上下文计量、日程 picker、子智能体切换器、缺字体提示、文件搜索设置、批准警告 |

同时下线设置面板专用的自动打标器 `src/panel-marker.js`（设置面板现在由 dialog 规则自动覆盖）；**表面级标记机制保留**：`src/marker.js` 与 `runtime` 里对 `isCenterOriginSurface` 的检查不动，任何表面手动打 `data-dsh-transition-origin="center"` 仍无条件以中心缩放（供以后使用，本期没有自动打标方）。

**不做的事**：

- 不改菜单 / 列表的原点解析（仍触发源优先、可回退、模糊照旧）。
- 不改 mask 表面：遮罩仍是独立 surface（opacity 动画），`SURFACE_DEFS.mask` 不动。
- 不改锚定弹层、侧栏抽屉、office 播放视图的行为：它们没有同级遮罩、也不铺满视口，继续走原路径。
- 不给全屏 dialog 加“只淡入不缩放”的保护（按用户选择，接受约 1% 露边）。
- 不改 `marker.js`、不改 runtime 里对标记的检查（机制保留，只删自动打标方）。
- 不改设置项、设置页、`settings*.js`；不改 `policy.js` / `gate.js` / `origin.js` 的解析算法（只在 runtime 里决定“用不用触发源”）。
- 不碰 sibling 分支 `fix/v2.1.2/anim-scope` 的视觉卡（`visualSurface`）改动；两个改动的合并由用户处理。
- 不改版本号（发布另做）、不改 `engines.dsh`、不顺手重构；不处理 macOS `[data-menu-backing]` 等既有边界。

**关键假设**：

- A1. 宿主所有**模态卡片** dialog 都以“容器 > mask + dialog”的同级结构出现（Modal 原语与设置面板同构）；tracker 的 `isMaskElement` / `findMask` 已按此判定并用于 mask 动画配对，可直接复用。
- A2. 图片灯箱（`role="dialog"` 的固定定位 backdrop）与 PlatformOverlay 的矩形铺满 `documentElement.clientWidth/clientHeight`（±1px）。灯箱的 mask 是**后代**、平台页背景在**自身**，因此不能靠同级遮罩识别，只能按几何判。
- A3. 8 个锚定弹层都没有同级遮罩，且矩形不会铺满视口：日程 picker 的 CSS 四边固定 12px inset；文件搜索设置宽 = 侧栏宽度、绝对定位在导航器内（没有 `position-anchor`）；其余按内容宽度与上限。几何判定不会误伤它们（用测试锁定）。
- A4. jsdom 的 `document.documentElement.clientWidth/clientHeight` 为 `0`，运行时必须回退 `document.defaultView.innerWidth/innerHeight`；测试环境的 jsdom 默认是 1024×768，全屏用例按这个尺寸写。
- A5. 标记机制保留且优先级最高（任何 kind、含 menu；行为与现状一致）；本期只删自动打标方 `panel-marker.js`。
- A6. 本树基线 `637ab98`。若开工前先把 `fix/v2.1.2/anim-scope` 合入本 worktree，几何函数签名不变，只有 §3.1.2 的两处调用点入参改为视觉卡 target（`entryGeometryFor(target, intent.kind)` / `exitGeometryFor(surface.element, animated, surface.kind)`），本表节点编号与完成判据不变。
- A7. 退场幽灵正常命中入场缓存；缓存未命中时（插件在 dialog 已打开后才启用）按同一判定从克隆体 rect 重算——幽灵克隆的子树保留 mask 同级结构，判定仍成立。

## 2 代码结构

### 2.1 目录树（只改现有文件 + 删打标器与它的测试）

```text
.agents/worktrees/fix/v2.1.2/dialog/
├── src/
│   ├── defs.js               # 修改：SURFACE_DEFS 增加 origin 字段；导出 surfaceDefFor
│   ├── frames.js             # 修改：去掉本地 surfaceDefFor，改用 defs 的导出
│   ├── tracker.js            # 修改：模块级 findMask 加 export（行为不变）
│   ├── runtime.js            # 修改：几何函数加 kind；新增模态/全屏判定接线
│   ├── marker.js             # 不变：标记机制（属性 + 中心几何）
│   ├── panel-marker.js       # 删除：设置面板自动打标器下线
│   └── browser.js            # 修改：删除 startPanelMarker 的 import 与 effect
├── test/
│   ├── panel-marker.test.mjs # 删除
│   ├── runtime.test.mjs      # 修改：dialog 原点用例 + 标记机制改测 opt-in
│   └── bundle.test.mjs       # 修改：effect 4 → 3
├── README.md / README.en.md  # 修改：效果范围 / 标记段 / 回退段 / 已知边界 / 架构清单 / 测试段
├── AGENTS.md                 # 修改：项目地图
└── client.js                 # 构建产物（pnpm build 重新生成，不手改）
```

### 2.2 文件职责

| 文件 | 新增/修改 | 职责 |
| --- | --- | --- |
| `src/defs.js` | 修改 | `SURFACE_DEFS` 每个表面加 `origin: "trigger" \| "center"`：`menu` / `listbox` 用 `"trigger"`，`dialog` 用 `"center"`（注释说明 center 只对模态卡片与全屏覆盖层生效，判定在 runtime，锚定弹层仍走触发源）；新增导出 `surfaceDefFor(kind)`（`SURFACE_DEFS[kind] \|\| SURFACE_DEFS.menu`，与 frames 原来的回退一致）。`mask` 不加该字段。 |
| `src/frames.js` | 修改 | 删除本地 `surfaceDefFor`，改为从 `./defs.js` 导入；若 `SURFACE_DEFS` 不再被直接使用则一并去掉对应 import。帧构造逻辑一行不改。 |
| `src/tracker.js` | 修改 | 给既有模块级 `findMask(dialog)` 加 `export`（返回 dialog 的同级 mask 或 null）；其余不动，`isMaskElement` 不导出。 |
| `src/runtime.js` | 修改 | 见 §2.3：几何函数加 `kind`；新增 `viewportSize` / `isModalOrFullscreen`；标记检查保留并优先；调用点传 kind；头注释补“dialog 原点按形态”段。 |
| `src/marker.js` | 不变 | 标记机制保留，无自动打标方。 |
| `src/panel-marker.js` | 删除 | 设置面板不再打标。 |
| `src/browser.js` | 修改 | 删 `import { startPanelMarker }` 与 `dsh-webui-transition: settings panel origin marker` 这条 `ctx.effect`；exports 清单不变。 |
| `test/panel-marker.test.mjs` | 删除 | 打标器已不存在。 |
| `test/runtime.test.mjs` | 修改 | 见 §3.3.1：标记用例改为测试 opt-in 机制（用无遮罩的 `buildGlassPanel`），新增“dialog 原点”用例组（遮罩卡片 / 全屏 / 四周留 12px / 卡片幽灵）。既有玻璃用例断言 `DIALOG_ORIGIN` 保持不变，作为“锚定弹层行为不变”的回归。 |
| `test/bundle.test.mjs` | 修改 | effect 断言从 4 个改为 3 个（删 `settings panel origin marker`），用例标题同步改。 |
| `README.md` / `README.en.md` | 修改 | 效果范围表：菜单行保留，dialog 改成三行（模态卡片中心 / 全屏覆盖层中心 / 锚定弹层触发源）；原点段补“dialog 按形态”；标记段改为“opt-in 机制保留、当前无自动打标”；回退段注明 dialog 中心路径不消费回退；已知边界补“全屏层动画期间约 1% 露边”；架构清单删 `panel-marker.js`、更新 `defs.js` / `runtime.js` 职责；测试段删 `panel-marker.test.mjs`。 |
| `AGENTS.md` | 修改 | 项目地图：删 `panel-marker.js` 与 `panel-marker.test.mjs` 两行；更新 `defs.js`（含 `origin` 策略与 `surfaceDefFor`）、`tracker.js`（导出 `findMask`）、`runtime.js`（dialog 按形态取原点）、`marker.js`（opt-in，无自动打标）的职责描述。 |
| `client.js` | 构建产物 | `pnpm build` 生成，不手改。 |

### 2.3 关键接口与数据流

**入场**：

```text
tracker.classifyAdded → { element, kind, trigger: "mount", state }
  └ runtime.applyEntry → entryGeometryFor(element, intent.kind)
       rect = readSurfaceRect(element)                     // 0 尺寸 → null（仅淡入）
       marker? → centerGeometryFor(rect)                    // 标记机制最高优先，任何 kind
       surfaceDefFor(kind).origin === "center"
         && isModalOrFullscreen(element, rect)             // findMask(el) || rect≈视口
           → centerGeometryFor(rect)                       // 不调用 origin.resolve、不做指针回退
       否则：origin.resolve → geometryForSource → 指针回退（现状）
```

**退场**（幽灵）：

```text
tracker.classifyRemoval → group { root, surfaces }
  └ runtime.playGhost → exitGeometryFor(surface.element, target, surface.kind)
       geometryCache 命中 → 入场几何（中心或触发源，原样复用）
       否则 rect = readSurfaceRect(克隆体)
             marker（原表面或克隆体）→ centerGeometryFor(rect)
             dialog 判定（克隆体 + 克隆的 mask 兄弟）→ centerGeometryFor(rect)
             否则 activeElement → 指针回退（现状）
```

**新增的模块内纯函数（不导出）**：

```js
// 与 frames 原来一致的回退；defs.surfaceDefFor 已导出，本文件直接复用。
// const definition = surfaceDefFor(kind);

// 视口尺寸：优先 layout viewport（排除滚动条），非正数回退 visual window。
function viewportSize(documentNode) // → { width, height } | null

// 铺满判定：矩形与视口两轴都在 1px 容差内对齐（left/top≈0 且宽高≈视口）。
const VIEWPORT_COVER_TOLERANCE_PX = 1;

// 模态卡片（同级遮罩）或全屏覆盖层。
function isModalOrFullscreen(element, rect) // → boolean
```

实现要点：

- `entryGeometryFor(element, kind)` 与 `exitGeometryFor(original, rectElement, kind)` 只在 `surfaceDefFor(kind).origin === "center"` 时尝试 `isModalOrFullscreen`；判定失败就原样落到既有触发源/回退逻辑，不新增第三套路径。
- `isModalOrFullscreen` 内 `findMask(element)` 复用 tracker 的判定；`coversViewport` 用 `rect.left` / `rect.top` / `rect.width` / `rect.height` 与 `viewportSize` 比对（fixed `inset:0` 元素在视口坐标下就是 0 与视口尺寸）。
- `viewportSize`：取 `element.ownerDocument.documentElement.clientWidth/clientHeight`；任一非正数时回退 `ownerDocument.defaultView.innerWidth/innerHeight`；仍不可用返回 null（视为“非全屏”，安全回退到触发源）。
- 标记检查必须在 dialog 判定之前（保持 `marker.js` 契约：命中标记 → 无条件中心）。
- `applyEntry` 的调用点改为 `entryGeometryFor(element, intent.kind)`；`playGhost` 改为 `exitGeometryFor(surface.element, target, surface.kind)`。若 A6 的合并发生，入参换成视觉卡 target/animated，签名不变。

### 2.4 冻结的签名（实现期间不得自行改动）

```js
// src/defs.js
// SURFACE_DEFS[kind].origin: "trigger" | "center"
// menu / listbox → "trigger"；dialog → "center"；mask 无此字段
export function surfaceDefFor(kind) // → SurfaceDef（SURFACE_DEFS[kind] || SURFACE_DEFS.menu）

// src/tracker.js
export function findMask(dialog) // → Element | null（dialog 的同级 mask，行为不变）

// src/runtime.js（模块内，不导出）
function entryGeometryFor(element, kind)              // → { originX, originY } | null
function exitGeometryFor(original, rectElement, kind) // → { originX, originY } | null
function isModalOrFullscreen(element, rect)           // → boolean
const VIEWPORT_COVER_TOLERANCE_PX = 1
```

不变：`marker.js` 的全部导出与契约、`createTransitionRuntime(options)`、`enqueue` / SurfaceIntent / RemovalGroup 形状、`animationSpecsFor`、`SURFACE_SELECTOR`、`browser.js` 的 exports（`client.js` 不新增导出）。

## 3 开发进度

### 3.0 环境与计划入仓（线性，编码前）

#### 3.0.1 worktree 环境准备

- [x] 在 `.agents/worktrees/fix/v2.1.2/dialog` 内执行 `pnpm install`（本 worktree 没有 `node_modules`）。
- **完成判据**：`node --test test/gate.test.mjs` 全绿（不需要构建产物）。

#### 3.0.2 单独提交 plan 文档

- [x] 只 `git add .agents/v2/v2.1.2/dialog.md`，提交 `docs(plan): v2.1.2 dialog 缩放原点修复`；不 push。
- **完成判据**：`git log -1 --name-only` 只显示该文件。

### 3.1 数据与几何接线（线性主干）

#### 3.1.1 defs 增加 origin、导出 surfaceDefFor；tracker 导出 findMask；frames 改用导出

- [x] `src/defs.js`：`SURFACE_DEFS` 的 `menu` / `listbox` 加 `origin: "trigger"`、`dialog` 加 `origin: "center"`（注释见 §2.2）；在 `SURFACE_SELECTOR` 旁新增导出 `surfaceDefFor(kind)`。
- [x] `src/frames.js`：删本地 `surfaceDefFor`，改从 `./defs.js` 导入；清理不再使用的 `SURFACE_DEFS` import。
- [x] `src/tracker.js`：`function findMask` 改为 `export function findMask`，注释补一句“runtime 判定模态卡片（同级遮罩）时复用”。
- **完成判据**：`node -e "import('./src/defs.js').then(m => console.log(m.surfaceDefFor('dialog').origin, m.surfaceDefFor('menu').origin))"` 输出 `center trigger`；`node --test test/frames.test.mjs test/tracker.test.mjs` 全绿。

#### 3.1.2 runtime 按形态决定 dialog 原点

- [x] `src/runtime.js`：import 改为 `{ OBSERVED_ATTRIBUTES, surfaceDefFor } from "./defs.js"`、`{ createSurfaceTracker, findMask } from "./tracker.js"`；保留 `centerGeometryFor, isCenterOriginSurface` 的 marker import。
- [x] 新增模块内 `VIEWPORT_COVER_TOLERANCE_PX`、`viewportSize(documentNode)`、`isModalOrFullscreen(element, rect)`（见 §2.3）；`coversViewport` 逻辑内联进 `isModalOrFullscreen` 即可。
- [x] `entryGeometryFor(element)` → `entryGeometryFor(element, kind)`：marker 检查后，`surfaceDefFor(kind).origin === "center" && isModalOrFullscreen(element, rect)` 时返回 `centerGeometryFor(rect)`；其余保持现状。
- [x] `exitGeometryFor(original, rectElement)` → `exitGeometryFor(original, rectElement, kind)`：缓存 → rect → marker（原/克隆）→ dialog 判定 → 现有 activeElement/指针回退；顺序见 §2.3。
- [x] 调用点：`applyEntry` 传 `intent.kind`；`playGhost` 传 `surface.kind`。
- [x] 文件头注释补一段“dialog 原点”：模态卡片/全屏覆盖层中心、锚定弹层触发源；说明为什么用“同级遮罩 + 铺满视口”而不是猜触发源。
- **完成判据**：`node --test test/runtime.test.mjs` 全绿（既有用例一条都不能改坏：标记用例、玻璃用例都应继续通过）。

### 3.2 下线设置面板自动打标（线性主干）

#### 3.2.1 删除 panel-marker 与 browser effect

- [x] 删除 `src/panel-marker.js` 与 `test/panel-marker.test.mjs`。
- [x] `src/browser.js`：删 `import { startPanelMarker } from "./panel-marker.js";` 与第 97 行附近的 `ctx.effect(() => startPanelMarker(), "dsh-webui-transition: settings panel origin marker");`。
- [x] `test/bundle.test.mjs`：effect 名单删 `dsh-webui-transition: settings panel origin marker`，用例标题“四个 effect”→“三个 effect”。
- **完成判据**：`pnpm build && node --test test/bundle.test.mjs` 全绿；`grep -rn "panel-marker" src test` 无输出。

### 3.3 测试与文档（线性主干）

#### 3.3.1 runtime 测试：dialog 规则与标记机制

- [x] 改写“runtime：中心原点标记表面”为“runtime：表面级中心原点标记（opt-in）”：夹具用无遮罩的 `buildGlassPanel()`（stubRect 为 `DIALOG_RECT`）并手动设 `data-dsh-transition-origin="center"`；保留三条断言——无触发源时中心、有触发源时仍中心且 `resolveCalls === 0`、退场幽灵复用中心。
- [x] 新增“runtime：dialog 原点”用例组（夹具在本文件内建，不改 `test/helpers/env.mjs`）：
  - [x] 模态卡片：`buildSettingsOverlay()`（有同级 mask、无标记、`DIALOG_RECT`），fake origin 给 `DIALOG_SOURCE`；断言 `transformOrigin === CENTER_ORIGIN`、`resolveCalls === 0`、`pointCalls === 0`。
  - [x] 全屏覆盖层：新建 `role="dialog"` 元素，`stubRect` 为 `{ left: 0, top: 0, width: 1024, height: 768 }`（jsdom 的 `innerWidth/innerHeight`，走 A4 的回退），无 mask；fake origin 给 `DIALOG_SOURCE`；断言 `transformOrigin === "512px 384px"` 且 `resolveCalls === 0`。
  - [x] 四周留 12px 的大 dialog（模拟日程 picker）：`stubRect` 为 `{ left: 12, top: 12, width: 1000, height: 744 }`，无 mask；fake origin 给 `DIALOG_SOURCE`；断言仍按触发源得到 `"338px 78px"` 且 `resolveCalls === 1`（证明几何判定没有把“几乎铺满”误判为全屏）。
  - [x] 模态卡片退场幽灵：`buildSettingsOverlay()` 放进 stage → 入场 settle → `resetAnimationLog()` → 移除 overlay → 断言幽灵上的表面帧 `transformOrigin === CENTER_ORIGIN`。
  - [x] 回归：既有玻璃用例（`buildGlassPanel`，无遮罩、`DIALOG_RECT`）继续断言 `DIALOG_ORIGIN`，一行不改，作为“锚定弹层行为不变”的证据。
- **完成判据**：`node --test test/runtime.test.mjs` 全绿。

#### 3.3.2 README / AGENTS 同步

- [x] `README.md` / `README.en.md`：
  - [x] 效果范围表：菜单行保留；dialog 改三行——模态卡片（`role="dialog"` + 同级遮罩）→ 中心缩放；全屏覆盖层（灯箱 / PlatformOverlay）→ 中心缩放；锚定弹层（列出现有 8 类）→ 保持触发源原点；设置面板并入模态卡片行并删掉“由本插件打标”。
  - [x] “表面级原点标记”段：标记机制保留为 **opt-in**，当前本插件不再自动打标（设置面板改由 dialog 规则覆盖）；标记命中仍无条件中心、跳过触发源。
  - [x] “回退模式”段补一句：模态卡片与全屏覆盖层的中心路径不消费回退设置，回退只影响菜单/列表与锚定弹层。
  - [x] 已知边界补：灯箱 / PlatformOverlay / 窄屏设置面板这类“自身即遮罩”的 dialog，动画期间四周约 1% 露边（有意接受，不另加保护）。
  - [x] 架构清单删 `panel-marker.js`；`defs.js` 职责补 `origin` 策略与 `surfaceDefFor`；`runtime.js` 职责补“dialog 按形态取中心/触发源原点”；测试段删 `panel-marker.test.mjs` 的说明。
- [x] `AGENTS.md`（worktree 根）：项目地图删 `panel-marker.js` / `panel-marker.test.mjs` 两行；更新 `defs.js`、`tracker.js`、`runtime.js`、`marker.js`、`runtime.test.mjs` 的职责描述（见 §2.2）。
- **完成判据**：`grep -rn "panel-marker\|给设置面板打中心原点标记" src test README.md README.en.md AGENTS.md` 无输出。

### 3.4 构建、全量验证与实机确认（线性主干）

#### 3.4.1 构建与全量单测

- [x] `pnpm build` 重建 `client.js`；检查 `git diff client.js` 只有本计划的预期变化（无新增导出、无 marker 打标逻辑）。
- [x] `pnpm test`（pretest 会先 build）全绿；`git status --short` 的改动文件与 §2.1 清单一致（不含 `node_modules` 等忽略项）。
- **完成判据**：`pnpm test` 全绿；`git status` 文件清单与 §2.1 一致。

#### 3.4.2 实机确认（用户）

- [x] 用户在 GUI 刷新后确认（加载本 worktree 的 `client.js`，按当前开发流程）：
  - [x] 打开设置面板：中心缩放 + 淡入，不再依赖打标；关闭镜像。
  - [x] 插件管理里的安装/更新向导、目录选择器、风险确认：中心缩放。
  - [x] 若能在桌面端触发 PlatformOverlay、或点开图片灯箱：中心缩放（收放期间四周约 1% 露边属预期）。
  - [x] 统计气泡、token 用量、上下文计量、日程 picker、子智能体切换器、缺字体提示、文件搜索设置、批准警告：与修复前一致（从触发源侧缩放）。
  - [x] 菜单/列表与修复前一致。
- **完成判据**：用户确认；若有可见问题，按反馈在 §3.1–§3.3 内修正后重验。

### 3.5 提交（线性主干）

#### 3.5.1 一次实现提交

- [x] `git add` §3.4.1 验证过的 `src/`、`test/`、`README*.md`、`AGENTS.md`、`client.js`（plan 文档已在 §3.0.2 单独提交）；提交信息 `fix(dialog): dialog 缩放原点按形态取中心或触发源`，body 注明 `plan: v2.1.2/dialog.md §3.1–§3.4`；不 push。
- **完成判据**：`git log -1 --stat` 的文件清单与 §2.1 一致；提交前最后一次 `pnpm test` 仍全绿。

## 4 缺陷修复：document-portal 包装层卸载导致关闭动画缺失（2026-12-05 实机）

> 本节是计划执行完毕后的缺陷记录，追加在 §3 之后；§1–§3 的已完成条目保持原样。

**现象**：打开动画正常，但关闭动画完全消失（设置面板等经宿主 `useDocumentPortal` 渲染的弹层）。

**根因**：宿主把弹层渲染在 body 下 `div[data-document-portal]`（`display: contents`）里。React 卸载弹层时先移除包装层、再从已脱离文档的包装层里摘掉弹层根节点；`MutationObserver` 只看到「已空的包装层」被移除，`tracker.classifyRemoval` 收集不到语义面，`playGhost` 无从产生 → 关闭瞬时完成。宿主直挂 body 的 `createPortal`（通用 Modal、菜单）不受影响。

**修复**：runtime 在入场时登记「包装层 → 期间入场过的表面元素」；包装层被移除且自身没有语义面时，用记录中的表面反查已脱离但结构完整的根节点（overlay），重建退场组交给既有的幽灵流程。

### 4.1 修复与验证（线性）

#### 4.1.1 defs / runtime 补门户退场

- [ ] `src/defs.js`：新增 `PORTAL_SELECTOR = "[data-document-portal]"`（宿主文档级 portal 包装层标记）。
- [ ] `src/runtime.js`：入场登记包装层内的表面（含门卫拒绝的宿主自播表面）；`handleRecord` 的 removedNodes 分支在 `classifyRemoval` 为空且节点是包装层时补出退场组；`stop()` 清空登记。
- **完成判据**：`node --test test/runtime.test.mjs` 中新增用例通过。

#### 4.1.2 测试：模拟宿主卸载顺序

- [ ] `test/runtime.test.mjs`：新增「document-portal 包装层退场」用例——`div[data-document-portal]`（`display: contents`）包 `buildSettingsOverlay()`，入场 settle 后按宿主顺序先 `layer.remove()` 再 `overlay.remove()`，断言幽灵插回 body、面板克隆按入场中心 origin 退场、遮罩克隆同时淡出、settle 后幽灵移除。
- **完成判据**：`pnpm test` 全绿。

#### 4.1.3 文档、构建与提交

- [ ] `README.md` / `README.en.md`：已知边界补「宿主 document-portal 包装层的卸载顺序与补退场」；架构清单 `runtime.js` 补一句。
- [ ] `AGENTS.md`：项目地图 `runtime.js` 补「document-portal 包装层卸载时按入场记录补退场」。
- [ ] `pnpm build` 重建 `client.js`；提交 `fix(ghost): document-portal 包装层卸载时补出退场幽灵`，body 注明 `plan: .agents/plan/v2/v2.1.2/dialog.md §4`；不 push。
- **完成判据**：`pnpm test` 全绿；`git status` 只含本节涉及的文件。
