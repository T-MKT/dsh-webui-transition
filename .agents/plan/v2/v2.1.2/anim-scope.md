# v2.1.2：菜单 / 列表的动画作用域（视觉卡解析）：代码结构与开发进度

> 本文档是本次编码的真源：确定后直接照着它编码；节点编号在编码期间保持不变（提交信息用它指明完成到哪）。
> 状态：`- [ ]` 未完成 / `- [x]` 已完成。一个最小节点完成 = 其下全部要点已勾选，且「完成判据」成立。
> 版本/分支：`v2.1.2` / `fix/v2.1.2/anim-scope`（已确认不在 main）；基线 dsh `0.2.3-alpha.3`，`engines.dsh` 不变。

## 1 需求与范围

**需求**：让菜单与列表的开合动画作用在**整张视觉卡**上，而不是卡里那层滚动容器。

宿主把 `role="menu"` / `role="listbox"` 放在卡内部的选项容器上（a11y 要求：搜索框、面包屑、footer 都不是 option，不能混进 role 里），本插件却把 role 元素当成「表面」。而菜单/列表的 `splitFade` 语义是「容器自身不写 opacity，透明度下沉到直接子级」，于是被动画的那层透明滚动容器里只剩文字在淡入淡出，卡本身（背景玻璃层 `div.material`、圆角、阴影、卡内搜索框）全程静止。三处症状同源，都是「role 元素 ≠ 视觉卡」：

| 症状 | role 实际位置 | 视觉卡 |
| --- | --- | --- |
| 输入触发菜单 `._3e4SsG_menu` | `MenuView.tsx:132` 的 `.viewport`（`role="listbox"`） | `MenuView.tsx:97` 的 `<MenuSurface>`（`data-menu-material`） |
| 输入框上方工作区选择 | `WorkspacePicker.tsx:227` 给 `Menu` 传了 `search`；`Menu.tsx:589` 只在 `!hasSearch` 时把 role 放卡上，`Menu.tsx:630` 把 role 放到内层 `.searchRows` | `MenuSurface`（`Menu.tsx:581`） |
| chat-import 弹窗里的工作区选择 | 同一组件的 `workspace.picker` slot（`ImportSessions.tsx:216`），症状与上一行完全相同 | 同上（portal 卡 `_62tZbq_surface hRNjzW_list …`） |

修复方式：入场与退场在**解析动画目标时上溯到最近的宿主视觉卡** `[data-menu-material]`（`MenuSurface.tsx:43`），无则回退到 role 元素本身。卡做几何 / 阴影，卡的直接子级做 opacity（+模糊）——与宿主自己的 `.surface[data-menu-phase] > *`（`MenuSurface.module.css:51-57`）同一套做法，因此整卡一起过渡且玻璃层的 `backdrop-filter` 不会被破坏。

**不做的事**：

- 不改 tracker 的语义面模型：仍以 role 元素为语义面、仍以 role 元素做可见性状态机与去重；`classifyAdded` 仍返回 `{ element: role 元素, kind, trigger, state }`。
- 不改 `enqueue(intent)` / SurfaceIntent 形状，不新增 intent 字段。
- 不改 `frames.js` / `policy.js` / `gate.js` / `origin.js` / `marker.js` / `panel-marker.js` / `settings*.js` 的行为。
- 不处理 `role="dialog"` 与 mask（它们不在 `MenuSurface` 里，也没有该问题）。
- 不处理 macOS 的 `[data-menu-backing]` 独立 portal（不随卡缩放；WSL/Linux 上 `display:none`，本机无法验证）。
- 不处理「卡挂载时列表为空、role 还没出现 → 完全不播动画」这条既有缺口。
- 不改设置项、不改版本号（发布另做）、不顺手做其它重构。

**关键假设**（与事实不符时先改本节再编码）：

- A1. 所有宿主菜单卡都带 `data-menu-material`（`MenuSurface` 是唯一菜单材质组件，含主菜单、子菜单 `SubmenuPanel`、portal / 非 portal 两种）；背景玻璃层 `div.material` 是卡的**直接子级**，因此「卡做几何 + 直接子级淡入」就能覆盖整卡视觉。
- A2. 只对 `trigger === "mount"` 的入场解析视觉卡。`visibility` 触发（role 属性增删）必须继续只动 role 元素：带搜索框的菜单在「空结果 ↔ 有结果」之间切换时会反复增删内层 `.searchRows` 的 role，若解析成卡就会每次重播整卡动画。
- A3. 卡做独立 `scale` 只影响绘制，不改布局、不影响 portal 卡的 `position: fixed` + CSS anchor 定位；`transform-origin` 由卡 rect 计算。幽灵克隆的固定几何由 v2.1.1 的冻结逻辑处理（已测）。
- A4. 门卫改为对卡判定后：宿主右键菜单卡（`data-menu-phase`）自带 `dsh-context-menu-in` 动画名，会被第三重门卫拒绝、交给宿主自己播——与现状一致；搜索类菜单卡没有宿主动画，插件照播。
- A5. 卡挂载时 role 尚未出现（搜索菜单打开即空）→ 没有语义面 → 不播动画（现状，本期不处理）。
- A6. 第三方菜单卡没有 `data-menu-material` → `visualSurface` 回退到 role 元素，行为与现状一致。
- A7. 原点解析的输入从 role 元素换成卡：`entryGeometryFor` 用卡 rect，`origin.resolve` 的邻接判断对象也随之变成卡（portal 卡父节点是 body，本来就走不到邻接分支）。runtime 单测用 fake origin，`origin.test.mjs` 不涉及卡结构，预期不受影响。

## 2 代码结构

### 2.1 目录树（只改现有文件 + 新增 1 个测试文件）

```text
dsh-webui-transition/
├── src/
│   ├── defs.js              # 修改：新增 MATERIAL_SELECTOR
│   ├── utils.js             # 修改：新增 visualSurface(element)
│   ├── runtime.js           # 修改：applyEntry / playGhost 解析视觉卡
│   └── tracker.js           # 不变（仅补回归测试，锁定「mount intent 指向 role 元素」）
├── test/
│   ├── utils.test.mjs       # 新增：visualSurface 三个分支
│   ├── tracker.test.mjs     # 修改：搜索菜单卡内 role 的 mount intent 仍指向内层
│   └── runtime.test.mjs     # 修改：入场 / 属性切换 / 退场幽灵的作用域用例
├── README.md / README.en.md # 修改：覆盖范围表 + 已知边界
├── AGENTS.md                # 修改：项目地图中 utils.js / runtime.js 的职责
└── client.js                # 构建产物（pnpm build 重新生成，不手改）
```

### 2.2 文件职责

| 文件 | 新增/修改 | 职责 |
| --- | --- | --- |
| `src/defs.js` | 修改 | 在 `SURFACE_SELECTOR` 旁新增 `export const MATERIAL_SELECTOR = "[data-menu-material]"`，注释说明这是宿主 `MenuSurface` 的视觉卡标记（背景玻璃层是卡的直接子级）。 |
| `src/utils.js` | 修改 | 新增 `visualSurface(element)`：非元素 → `null`；命中最近的 `MATERIAL_SELECTOR` 祖先（含自身）→ 该元素；否则 → `element` 自身；`closest` 不可用或抛错 → `element` 自身。复用 `isElement` 与 `closest` 的既有防错风格。 |
| `src/runtime.js` | 修改 | `applyEntry`：`trigger === "mount"` 时把动画目标（`rememberFixedGeometry` / `canAnimate` / `entryGeometryFor` / `specsFor` 的入参）换成 `visualSurface(intent.element)`，其余触发仍用 role 元素；`geometryCache` / `lastApplied` / 去重仍以 role 元素为键。`playGhost`：`resolveClone` 之后再把动画目标解析为 `visualSurface(target)`（幽灵子树里就是卡克隆）；`exitGeometryFor(surface.element, 卡克隆)` 复用入场几何。头注释补一段「动画作用域」。 |
| `src/tracker.js` | 不变 | 语义面仍是 role 元素；不解析视觉卡。 |
| `test/utils.test.mjs` | 新增 | `visualSurface`：有 `[data-menu-material]` 祖先 → 返回卡（含「元素本身就是卡」）；无 → 返回自身；非元素 → `null`。 |
| `test/tracker.test.mjs` | 修改 | 新增一条：`div[data-menu-material] > (material, search, rows[role=menu])` 新增时，mount intent 的 `element` 是 `rows`、`trigger === "mount"`（锁定 tracker 不改语义面）。 |
| `test/runtime.test.mjs` | 修改 | 新增「动画作用域」用例组：① 搜索菜单卡 mount → 卡拿几何帧、卡的直接子级各一条 opacity、内层 `.searchRows` 没有几何帧（且几何按**卡** rect 计算，用不同 rect 区分）；② 卡内 role 属性切换 → 只动 `.searchRows`，卡不播；③ 退场幽灵 → 卡克隆拿退场几何（复用入场 transform-origin）、卡的直接子级淡出、settle 后幽灵移除。 |
| `README.md` / `README.en.md` | 修改 | 覆盖范围表菜单/列表行说明动画范围是整张视觉卡（向上找 `[data-menu-material]`）；已知边界补一条：role 在卡内层时按卡动画、无该标记的第三方卡回退到 role 元素、卡内 role 属性切换只在内容层淡入。 |
| `AGENTS.md` | 修改 | 项目地图：`utils.js` 补「视觉卡解析」；`runtime.js` 补「入场/退场按视觉卡解析」。 |

### 2.3 关键接口与数据流

```text
MutationObserver.childList(added)
  └→ tracker.classifyAdded(node) → SurfaceIntent { element: role 元素, kind, trigger: "mount", state: "mounted" }
     └→ runtime.enqueue → applyEntry
          target = trigger === "mount" ? visualSurface(intent.element) : intent.element
          ├ rememberFixedGeometry(target)
          ├ canAnimate(target, kind)                 // 门卫（含排除区 / 可见性 / 宿主动画 / transition 冲突）
          ├ entryGeometryFor(target)                 // 触发源投影到「卡」rect → transform-origin
          ├ specsFor(target, kind, "in", …)          // 卡：transform-origin + scale + box-shadow；卡的直接子级：opacity (+blur)
          └ geometryCache / lastApplied 仍以 role 元素为键

MutationObserver.childList(removed)
  └→ tracker.classifyRemoval(node) → RemovalGroup { root, surfaces: [{ element: role 元素, kind }] }
     └→ runtime.playGhost
          clone → prepareGhost → freezeFixedGhost → 插回原位
          ├ target  = resolveClone(root, ghost, surface.element)
          ├ animated = visualSurface(target)         // 幽灵子树里的卡克隆；无卡则 target 自身
          ├ exitGeometryFor(surface.element, animated) // 优先入场缓存，矩形从卡克隆读
          └ specsFor(animated, kind, "out", …)
```

### 2.4 冻结的签名（实现期间不得自行改动）

```js
// src/defs.js
export const MATERIAL_SELECTOR = "[data-menu-material]";

// src/utils.js
// 视觉卡：最近的 [data-menu-material] 祖先（含自身）；没有则返回元素自身；非元素 → null。
export function visualSurface(element) // → Element | null
```

不变：`createSurfaceTracker(options)`、`createTransitionRuntime(options)`、`enqueue(intent)`、SurfaceIntent / RemovalGroup 形状、`animationSpecsFor(surface, kind, direction, independentTransforms, options)`、`src/browser.js` 的 exports 清单（`client.js` 不新增导出）。

## 3 开发进度

### 3.0 计划文档入仓（线性，编码前）

#### 3.0.1 单独提交 plan 文档

- [x] 只 `git add` 本文件，提交 `docs(plan): 菜单列表文字过渡问题`；不 push。（当时位于 `.agents/v2/v2.1.2/`，后由 `115f893` 整批迁入 `.agents/plan/`。）
- **完成判据**：`git log -1 --name-only` 只显示该文件。

### 3.1 视觉卡契约（线性主干）

#### 3.1.1 defs / utils 提供 visualSurface，并用测试锁定语义面不变

- [x] `src/defs.js`：新增 `MATERIAL_SELECTOR`（见 §2.4），放在 `SURFACE_SELECTOR` 旁。
- [x] `src/utils.js`：新增 `visualSurface(element)`（见 §2.4）；从 `defs.js` 导入 `MATERIAL_SELECTOR`；防错风格与 `isExcluded` 一致（非元素 → null，`closest` 抛错 → 自身）。
- [x] `test/utils.test.mjs`：三条用例——`card[data-menu-material] > rows` 里的 `rows` 返回 `card`、`card` 自身返回 `card`；无该属性的元素返回自身；`null` / 文本节点 / 普通对象返回 `null`。
- [x] `test/tracker.test.mjs`：新增「搜索菜单：mount intent 指向卡内层 `role="menu"`」——`classifyAdded(card)` 只产出一个 intent，其 `element` 是内层 rows、`kind` 是 `menu`、`trigger` 是 `mount`（tracker 不解析视觉卡）。
- **完成判据**：`node --test test/utils.test.mjs test/tracker.test.mjs` 通过。

### 3.2 运行时作用域（线性主干）

#### 3.2.1 入场按视觉卡解析

- [x] `src/runtime.js`：导入 `visualSurface`；`applyEntry` 里 `const target = intent.trigger === "mount" ? visualSurface(element) || element : element;`，把 `rememberFixedGeometry` / `canAnimate` / `entryGeometryFor` / `specsFor` 的入参换成 `target`；`geometryCache.set(element, …)` 与 `markApplied(element, …)` 保持 role 元素为键。
- [x] 同文件注释：说明为什么只对 `mount` 解析（A2），以及卡做几何、卡的直接子级做透明度（A1）。
- [x] `test/runtime.test.mjs`：新增「动画作用域」用例组（夹具在本文件内新建：卡 `div[data-menu-material] > .material + 搜索框 wrapper + .searchRows[role=menu]`，不改 `test/helpers/env.mjs`）——
  - [x] 搜索菜单卡 mount：卡 rect 与内层 `.searchRows` rect 用不同值；断言卡的动画帧只有 `transformOrigin` / `scale`（无 `opacity`）、`transformOrigin` 按**卡** rect 计算（用内层 rect 会算出不同的原点，以此证明取的是卡），卡的直接子级（`.material`、搜索框 wrapper、`.searchRows`）各一条 `opacity`，且 `.searchRows` 的帧里没有 `transformOrigin`。
  - [x] 回归：`buildMenu()`（role 在卡上）的既有 mount 用例保持通过，无需改断言。
  - [x] 卡内 role 属性切换：先挂载没有 role 的卡，再给内层加 `role="menu"` 并 flush——动画落在 `.searchRows`（几何帧用它自己的 rect），卡上没有动画。
- **完成判据**：`node --test test/runtime.test.mjs` 通过。

#### 3.2.2 退场幽灵按视觉卡解析

- [x] `src/runtime.js`：`playGhost` 在 `resolveClone` 后计算 `const animated = visualSurface(target) || target;`；`exitGeometryFor(surface.element, animated)` 与 `specsFor(animated, surface.kind, "out", …)` 都用它。
- [x] `test/runtime.test.mjs`：新增用例——搜索菜单卡入场 settle 后整卡移除：幽灵根就是卡克隆（带 `data-menu-material`）；卡的退场帧有 `transformOrigin`（与入场一致，来自 `geometryCache`）、`scale` 从 `1` 到 `0.98`；卡的每个直接子级各一条淡出到 `0`；`.searchRows` 克隆没有几何帧；`settleAnimations()` 后幽灵从 DOM 移除。
  （jsdom 的 computed `box-shadow` 为空，`naturalBoxShadow` 返回 `null`，测试不断言阴影帧；真实浏览器里卡的 elevation 阴影随几何同步淡出。）
- **完成判据**：`node --test test/runtime.test.mjs` 通过。

### 3.3 文档、构建与验证（线性主干）

#### 3.3.1 README / AGENTS / 构建 / 全量单测

- [x] `README.md` / `README.en.md`：覆盖范围表的菜单行（`role="menu"`，`role="listbox"` 共用同一套设置）补「动画范围是整张视觉卡（向上找 `[data-menu-material]`，即宿主 `MenuSurface`），role 落在卡内层时也整卡过渡」；已知边界补一条（role 在卡内层 → 按卡动画；无该标记的第三方菜单卡回退到 role 元素；卡内 role 属性切换只在内容层淡入，不重播整卡）。
- [x] `AGENTS.md`：项目地图中 `utils.js` 补「视觉卡解析」、`runtime.js` 补「入场/退场按视觉卡解析（`visualSurface`）」。
- [x] `pnpm build` 重新生成 `client.js`；确认产物差异只来自 `visualSurface` 与 `runtime` 的调用点（无新增导出）。
- **完成判据**：`pnpm test` 全绿（pretest 会先 build）；`git status` 的改动文件与 §2.1 清单一致。

#### 3.3.2 实机确认（用户）

- [x] 用户在 GUI 刷新后确认：输入触发菜单（`/`、`@`）、hero 工作区选择、chat-import 弹窗里的工作区选择在打开时**整卡**缩放 + 淡入、关闭时整卡淡出，搜索框不再单独留在固定背景上；不带搜索框的菜单（右键菜单、模型菜单等）与之前一致；玻璃层在动画期间仍然磨砂。
- **完成判据**：用户确认；若有可见问题，按反馈在 §3.1–§3.2 内修正后重验。

### 3.4 提交（线性主干）

#### 3.4.1 一次实现提交

- [x] `git add` §3.3.1 验证过的源码、测试、文档、`client.js`（plan 文档已在 §3.0.1 单独提交）；提交信息 body 注明 `plan: v2.1.2/anim-scope.md §3.1–3.3`；不 push。
- **完成判据**：`git log -1 --stat` 的文件清单与 §2.1 一致；提交前最后一次 `pnpm test` 仍全绿。
