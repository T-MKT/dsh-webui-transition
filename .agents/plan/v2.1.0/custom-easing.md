# v2.1.0：可自定义动画缓动曲线：代码结构与开发进度

> 本文档是本次编码的真源：确定后直接照着它编码；节点编号在编码期间保持不变（提交信息用它指明完成到哪）。
> 状态：`- [ ]` 未完成 / `- [x]` 已完成。一个最小节点完成 = 其下全部要点已勾选，且「完成判据」成立。
> 版本/分支：`v2.1.0` / `feat/v2.1.0`；基线 dsh `0.2.3-alpha.2`（宿主事实按该安装的 client 产物核对），`engines.dsh` 不变。

## 1 需求与范围

**需求**：在插件详情页的配置表单里，为四个目标（全局 / 菜单与列表 / 对话框 / 遮罩）各增加一项**缓动曲线**配置。输入形式为「预设按钮 + 自由文本框」：四个预设按钮（线性 / 标准 / 减速 / 强调）点击即把对应曲线串写入；文本框可填任意合法 CSS 缓动（关键字、`cubic-bezier(...)`、`steps(...)`），留空表示自动。优先级为**分表面 → 全局 → 内置默认**，四个目标一视同仁：内置默认统一读宿主 token `--ds-ease-in-out`，读不到则用 `DEFAULT_EASING`，对话框不再有专属曲线。非法输入不落盘、当场标红，失焦回退为已存值。设置即时生效，无需重启。

对话框因此有一个**用户可见的默认变化**：v2.0.0 用强调曲线 `cubic-bezier(.22, 1, .36, 1)`，v2.1.0 起与其它表面一样用宿主 token 曲线（当前 DSH 为 `cubic-bezier(0.4, 0, 0.2, 1)`）。这是本期预期行为，写进 README。

**不做的事**：

- 不做多段缓动 / 关键帧级 `offset` 缓动：每个表面仍只给 WAAPI `AnimationOptions` 一个 `easing`。
- 不改变「一条表面动画 + 若干子级/伪元素动画共用同一 `easing`」的既有拆分方式。
- 不给时长 / 初始缩放 / 透明度起点加预设按钮，不动它们的取值、范围与 clamp 语义。
- 不做曲线可视化编辑器、不做曲线预览动画（如需要另立计划）。
- 不改 `SETTINGS_KEY`（仍为 `dsh.webui-transition.settings.v1`）、不做数据迁移：旧存档缺 `easing` 字段，清洗后即 `null` = 自动；唯一的行为变化是 §1 所述对话框默认曲线，同样是自动语义的自然结果。
- 删除对话框的专属曲线：`DIALOG_EASING` 常量与 `SURFACE_DEFS` 里的 `easing` 字段一并移除（不留兼容分支、不留恒为 `null` 的死字段）；`DEFAULT_EASING` / `TOKEN_FALLBACK.easing` 保留，只作为宿主 token 的兜底。
- 不改动画架构：触发源解析、origin 缓存、退场幽灵、`splitFade`、伪元素玻璃、门卫四重、tracker、`reduced-motion` 语义全部保持。
- 不新增源文件、不新增依赖、不新增图标或预览图。
- 不修改宿主 dsh 源码，不写进宿主 settings（仍是 localStorage）。

**关键假设**（与事实不符时先改本节再编码）：

- `parseEasing(value, fallback)`（`src/utils.js`）已是白名单校验器：非字符串 / 空串 / 白名单外一律返回 `fallback`。因此 `parseEasing(value, null)` 即为严格清洗，**不新增函数**。
- WAAPI 的 `AnimationOptions.easing` 接受白名单内全部形式（关键字 / `cubic-bezier()` / `steps()`），故运行时无需二次校验；`defaultAnimator` 既有 try/catch 不变。
- `SettingsValueField` 本身就是 `type="text"` 输入（`numeric` 只加 `inputMode`），传 `numeric: false` 即可承载字符串；它只透传 `onEdit`，分派提交仍由外层 wrapper 捕获 Enter 与 blur（现有模式不变）。
- primitives 有 `Button`：`variant ∈ ghost|outline|primary|toolbar`（默认 ghost）、`size ∈ md|sm`（默认 md），其余 props 透传给 `<button>`，故 `onClick` 可用。
- 所有表面一视同仁：无设置时统一用宿主 token（`--ds-ease-in-out`，当前 DSH 为 `cubic-bezier(0.4, 0, 0.2, 1)`），对话框没有专属默认；全局设置对所有表面（含对话框）生效。
- `SURFACE_DEFS` 的其它字段（`role` / `property` / `fallbackMs` / `minMs` / `maxMs` / `scaleFrom` / `opacityFrom` / `splitFade` / `animateShadow`）语义不变；删除 `easing` 字段不影响 `frames.js` / `gate.js`（两者都不读它）。
- `settings` 闭包 + `policy.timing(kind)` 每次读最新快照的即时生效链路不变，本功能不需要重建 runtime。

## 2 代码结构

### 2.1 目录树（只改现有文件）

```text
dsh-webui-transition/
├── src/
│   ├── settings.js          # 修改：设置契约增加 easing（全局 + 三组表面），严格清洗
│   ├── policy.js            # 修改：timing(kind) 缓动改为 分表面 → 全局 → token
│   ├── settings-page.js     # 修改：每个目标增加缓动文本字段 + 四个预设按钮
│   ├── settings-locale.js   # 修改：新增 8 个 key（zh/en 同集合）
│   ├── defs.js              # 修改：删除 DIALOG_EASING 与 SURFACE_DEFS.easing，DEFAULT_EASING 留作兜底
│   ├── utils.js             # 不变：复用 parseEasing
│   ├── browser.js           # 不变：settings 闭包 → policy 的接线已够用
│   └── frames.js / runtime.js / gate.js / tracker.js / origin.js / marker.js / panel-marker.js   # 不变
├── test/
│   ├── settings.test.mjs    # 修改：默认形状、easing 清洗用例、canonical JSON
│   ├── policy.test.mjs      # 修改：三级优先级，四个 kind 自动值都等于 token
│   ├── settings-page.test.mjs  # 修改：primitives 桩补 Button + 缓动字段/预设用例
│   └── bundle.test.mjs      # 修改：LOCALE_KEYS 冻结集合、PRIMITIVES_STUB 补 Button
├── README.md / README.en.md # 修改：设置表增一行、优先级与内置默认说明
├── locale/{zh,en}.json      # 修改：插件清单描述补「缓动曲线可配」
├── AGENTS.md                # 修改：项目地图里 settings / policy / settings-page 的职责与 plan 目录
├── package.json             # 修改：版本 2.1.0、描述补缓动
└── client.js                # 构建产物（pnpm build 重新生成）
```

### 2.2 文件职责

| 文件 | 新增/修改 | 职责 |
| --- | --- | --- |
| `src/settings.js` | 修改 | `DEFAULT_SETTINGS` / `defaults()` / `normalizeSettings` 增加 `easing` 字段（全局 + 每个表面组）；清洗规则 `parseEasing(value, null)`；`readSettings` / `writeSettings` 职责不变。 |
| `src/defs.js` | 修改 | 删除 `DIALOG_EASING` 导出与 `SURFACE_DEFS` 四个表面的 `easing` 字段；`DEFAULT_EASING` / `TOKEN_FALLBACK.easing` 保留为宿主 token 兜底。 |
| `src/policy.js` | 修改 | `timing(kind)` 里按 §2.4 优先级算 `easing`（不再读 `def.easing`），返回值形状不变。 |
| `src/settings-page.js` | 修改 | 每个目标面板增加缓动文本字段与预设按钮行；提交/校验/重置分支；导出 `EASING_PRESETS`（只读，供测试与页面共用）。 |
| `src/settings-locale.js` | 修改 | 新增缓动字段名、两级 hint、四个预设名、非法提示（中英同 key）。 |
| `test/settings.test.mjs` | 修改 | 默认形状含 `easing: null`；合法/非法/归一化清洗；逐字段隔离；canonical JSON 含 `easing`。 |
| `test/policy.test.mjs` | 修改 | 无设置时四个 kind 都等于宿主 token（含 dialog）；全局生效；分表面优先；`listbox` 归 menu 组；reduced-motion 只影响时长。 |
| `test/settings-page.test.mjs` | 修改 | primitives 桩补 `Button`；缓动字段渲染、合法提交、非法不写、空值自动、四个预设逐一点击、目标切换跟随。 |
| `test/bundle.test.mjs` | 修改 | `LOCALE_KEYS` 增 8 个 key；`PRIMITIVES_STUB` 补 `Button`。 |
| `README.md`、`README.en.md` | 修改 | 设置表增「缓动曲线」一行；第 36 行「时长与缓动优先读宿主 token」改为「时长读 token、缓动可覆盖」；特性段写明对话框默认曲线变化。 |
| `locale/{zh,en}.json` | 修改 | 清单描述补「缓动曲线可配」。 |
| `AGENTS.md` | 修改 | 项目地图中 `defs.js` / `settings.js` / `policy.js` / `settings-page.js` 的职责描述；plan 目录列表补 `v2.1.0`。 |
| `package.json` | 修改 | 版本 `2.1.0`；`description` 补缓动可配。 |

### 2.3 数据流

```text
设置页：点预设按钮 / 文本框回车或失焦
  → normalizeSettings(next)（easing 严格清洗）→ writeSettings 写 localStorage
  → ctx.emit(SETTINGS_EVENT, next)（同标签页）/ window storage（跨标签页）
  → browser.js 的 settings 闭包更新
  → 下一次动画：runtime.timingFor(kind) → policy.timing(kind)
      └─ easing = surface.easing ?? settings.easing ?? tokens().easing
  → runtime.animator(element, keyframes, timing) → WAAPI AnimationOptions.easing
```

- 运行时不需要任何改动：缓动本来就随 `timing` 进 `AnimationOptions`（`src/runtime.js` 的 `defaultAnimator`）。
- 退场幽灵复用同一个 `timingFor(kind)`，出入场缓动天然一致。

### 2.4 冻结的契约与签名

`src/settings.js`：

```js
// DEFAULT_SETTINGS 与 defaults() 的每个层级都增加 easing（字符串或 null）：
export const DEFAULT_SETTINGS = Object.freeze({
  fallback: "fade",
  durationMs: null,
  scaleFrom: null,
  opacityFrom: null,
  easing: null,                    // 新增：null = 自动
  surfaces: Object.freeze({
    menu:   Object.freeze({ durationMs: null, scaleFrom: null, opacityFrom: null, easing: null }),
    dialog: Object.freeze({ durationMs: null, scaleFrom: null, opacityFrom: null, easing: null }),
    mask:   Object.freeze({ durationMs: null, scaleFrom: null, opacityFrom: null, easing: null }),
  }),
});

// 清洗：easing 一律走 parseEasing(value, null)
//   合法 → 归一化字符串（关键字小写、首尾空白去掉）
//   非法（非字符串 / 空串 / 白名单外）→ null
export function normalizeSettings(value)

// 存储形状示例（writeSettings 写的完整 JSON）
// {
//   "fallback": "fade", "durationMs": null, "scaleFrom": null, "opacityFrom": null,
//   "easing": "cubic-bezier(.4, 0, .2, 1)",
//   "surfaces": {
//     "menu":   { "durationMs": 120, "scaleFrom": null, "opacityFrom": null, "easing": null },
//     "dialog": { "durationMs": null, "scaleFrom": null, "opacityFrom": null, "easing": "ease-out" },
//     "mask":   { "durationMs": null, "scaleFrom": null, "opacityFrom": null, "easing": null }
//   }
// }
```

`src/defs.js`（冻结）：`SURFACE_DEFS` 的四个表面都不再有 `easing` 字段，`DIALOG_EASING` 不再导出；`DEFAULT_EASING` 与 `TOKEN_FALLBACK.easing` 保留为宿主 token 兜底。

`src/policy.js`（`timing(kind)` 的返回形状不变：`{ durationMs, easing, scaleFrom, opacityFrom }`）：

```js
// 加法只有这一行；snapshot 即 tokens()，四个 kind（含 dialog）走同一条链路：
easing: surface.easing ?? settings.easing ?? snapshot.easing,
```

`src/settings-page.js`：

```js
// 预设即 UI 糖，不进设置契约、不进 policy；值是可直接被 parseEasing 接受的字符串。
export const EASING_PRESETS = Object.freeze([
  Object.freeze({ key: "linear",     value: "linear" }),
  Object.freeze({ key: "standard",   value: "cubic-bezier(.4, 0, .2, 1)" }),
  Object.freeze({ key: "decelerate", value: "cubic-bezier(0, 0, .2, 1)" }),
  Object.freeze({ key: "emphasized", value: "cubic-bezier(.22, 1, .36, 1)" }),
]);

export function createSettingsPage({ readSettings, writeSettings, emit })   // 签名不变
```

### 2.5 设置页 UI 契约（并行前提）

- 面板内字段顺序固定为：动画时长 → 初始缩放 → 透明度起点 → **缓动曲线**；四个目标一致。
- 缓动字段：`id = "dsh-webui-transition-<target>-easing"`，`label = t("easing")`，`placeholder = t("auto")`，`numeric: false`；`overridden = 值 !== null`（显示「已自定义」徽标与「改为自动」）。
- hint 映射：`global → easingHostHint`；`menu / dialog / mask → easingGlobalHint`。
- 预设按钮行是字段 wrapper 的**兄弟节点**（不嵌进带 blur 提交的 wrapper），`id = "dsh-webui-transition-<target>-easing-preset-<key>"`；点击等同于提交该预设的字符串值。
- 提交规则：`trim` 后为空 → `null`；`parseEasing(trimmed, null) === null` → 置 `invalid`、不写、失焦回退为已存值文本；与已存值相同 → 只规范化草稿，不写 storage、不广播；不同 → 写入。
- 新增 locale key（共 8 个，中英同集合，排序后追加进 `test/bundle.test.mjs` 的 `LOCALE_KEYS`）：`easing`、`easingHostHint`、`easingGlobalHint`、`easingPresetLinear`、`easingPresetStandard`、`easingPresetDecelerate`、`easingPresetEmphasized`、`invalidEasing`。
- 文案要点（不必逐字）：全局 hint 说明留空时读宿主 `--ds-ease-in-out`（四个目标一视同仁，对话框也不再有自己的曲线），并给出 `linear` / `ease-out` / `cubic-bezier(.4, 0, .2, 1)` 三个可照抄的例子；分表面 hint 说明留空跟随全局。

## 3 开发进度

### 3.0 计划文档入仓（线性，编码前）

#### 3.0.1 单独提交 plan 文档

- [x] 只 `git add .agents/plan/v2.1.0/custom-easing.md`，提交 `docs(plan): v2.1.0 可自定义缓动曲线`；不 push。
- **完成判据**：`git log -1 --name-only` 只显示该文件。

### 3.1 设置契约（线性主干）

#### 3.1.1 settings.js 增加 easing 字段

- [x] `src/settings.js`：`DEFAULT_SETTINGS` 与 `defaults()` 的全局层和三组表面都加 `easing: null`；`normalizeSurfaceGroup` 与 `normalizeSettings` 用 `parseEasing(value, null)` 清洗（新增 `import { globalScope, parseEasing } from "./utils.js"`）。
- [x] `test/settings.test.mjs`：`fullDefaults()` / `full()` 补 `easing`；新增用例——默认形状含 `easing: null`（全局与三组）；合法值保留（`ease-out`、`cubic-bezier(.22, 1, .36, 1)`、`steps(4, end)`）；归一化（`"  EASE-OUT  "` → `"ease-out"`）；非法值 → `null`（`"banana"`、`""`、`"   "`、`123`、`null`、`{}`、`"cubic-bezier(1,2)"`）；逐字段隔离（全局 `easing` 非法不影响 `durationMs` 合法值）；分表面 `easing` 存盘与未知 surface key 丢弃；canonical JSON 含 `easing`。
- **完成判据**：`node --test test/settings.test.mjs` 通过。

### 3.2 生效链路（线性主干）

#### 3.2.1 policy.timing 接入缓动优先级

- [x] `src/defs.js`：删除 `DIALOG_EASING` 导出与 `SURFACE_DEFS` 四个表面的 `easing` 字段；`DEFAULT_EASING` / `TOKEN_FALLBACK.easing` 保留。
- [x] `src/policy.js`：`timing(kind)` 按 §2.4 算出 `easing`（分表面 → 全局 → `tokens()`），删掉 `def.easing` 分支；其余字段与 reduced-motion 逻辑不动。
- [x] `test/policy.test.mjs`：改写 easing 用例——无设置时 `menu` / `listbox` / `dialog` / `mask` 都等于宿主 token（**删除原「dialog 专用缓动」用例**）；非法 token 时四个 kind 都回退 `DEFAULT_EASING`；全局 `easing` 生效（含对话框）；分表面优先（单独设置 dialog 后不被全局覆盖）；`menu` 组同时作用于 `listbox`；reduced-motion 只把 `durationMs` 归零、`easing` 不变。
- **完成判据**：`node --test test/policy.test.mjs` 通过。

### 3.3 设置页与测试（节点内并行，依赖 §2.4 契约与 §2.5 UI 契约）

#### 3.3.1 UI、页面测试、产物测试三路并行

- [x] **Agent A**：`src/settings-page.js` — 按 §2.5 加缓动文本字段（复用 `SettingsValueField`）、四个预设按钮（`Button`）、提交/校验/重置分支，导出 `EASING_PRESETS`；`src/settings-locale.js` — 补 8 个 key 的中英文案。（依赖：§2.4 冻结契约、§2.5 UI 契约）
- [x] **Agent B**：`test/settings-page.test.mjs` — primitives 桩补 `Button`（透传 `onClick` 与 children）；覆盖缓动字段渲染（id / label / hint / placeholder / overridden）、合法提交写入并广播、非法输入标红且不写、失焦回退、空串变自动、四个预设逐一点击写入对应串、目标切换后字段值跟随。（依赖：§2.5 UI 契约与 locale key 集合）
- [x] **Agent C**：`test/bundle.test.mjs` — `LOCALE_KEYS` 追加 8 个 key、`PRIMITIVES_STUB` 补 `Button`。（依赖：§2.5 locale key 集合）
- **完成判据**：三路收敛后 `pnpm build && node --test test/settings-page.test.mjs test/bundle.test.mjs` 通过。

### 3.4 文档、版本、构建与全量验证（线性主干）

#### 3.4.1 文档 + 版本 + 构建 + 全量验证

- [x] `README.md` / `README.en.md`：设置表增「缓动曲线」一行（取值：关键字 / `cubic-bezier` / `steps`，默认自动）；第 36 行改为「时长优先读宿主 token…缓动可在设置页覆盖」；特性段加 v2.1.0 一条并写明**对话框不再有专属曲线**（默认曲线由强调曲线变为宿主 token 曲线）这个可见变化；优先级一段说明四个目标一视同仁。
- [x] `locale/{zh,en}.json`：清单描述补「缓动曲线可配」。
- [x] `AGENTS.md`：项目地图中 `defs.js`（去 `DIALOG_EASING`）、`settings.js`（三参数 → 四参数）、`policy.js`（收口含缓动）、`settings-page.js`（字段与预设）的职责描述；plan 目录列表补 `v2.1.0`。
- [x] `package.json`：`version` → `2.1.0`，`description` 补缓动可配。
- [x] `pnpm build` 重新生成 `client.js`；逐条确认产物差异只有预期内容（新增缓动字段、预设、文案）。
- **完成判据**：`pnpm test` 全绿；`git status` 的改动文件 = §2.1 所列文件，无其它改动。

### 3.5 提交（线性主干）

#### 3.5.1 两次提交

- [x] 实现提交：`git add` §3.4 验证过的源码、测试、文档、`locale/*.json`、`client.js`（plan 文档已在 §3.0 单独提交，不混入）；提交信息 body 注明完成 `plan: v2.1.0/custom-easing.md §3.1–3.4`；不 push。
- [x] 版本提交：单独 `chore(release): 2.1.0`（与 v2.0.0 的做法一致），只含 `package.json`（与 `pnpm-lock.yaml`，若 install 改动了它）。
- **完成判据**：`git log -2 --stat` 显示两次提交，文件清单与预期一致。
