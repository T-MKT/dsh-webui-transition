# v2.1.0：菜单与列表的开合模糊（`filter: blur()`）动画：代码结构与开发进度

> 本文档是本次编码的真源：确定后直接照着它编码；节点编号在编码期间保持不变（提交信息用它指明完成到哪）。
> 状态：`- [ ]` 未完成 / `- [x]` 已完成。一个最小节点完成 = 其下全部要点已勾选，且「完成判据」成立。
> 版本/分支：`v2.1.0` / `feat/v2.1.0`（已确认不在 main）；基线 dsh `0.2.3-alpha.3`（宿主菜单 DOM 与该安装的 client 产物核对），`engines.dsh` 不变。

## 1 需求与范围

**需求**：给**菜单与列表**（`role="menu"` / `role="listbox"`）的开合再叠一层模糊动画。设置一个**模糊半径**（像素）后：

- 入场：`filter: blur(半径)` → `filter: blur(0)`，即从模糊过渡到清晰；
- 退场：`filter: blur(0)` → `filter: blur(半径)`，即从清晰过渡到模糊；
- 未设置（自动）或半径 `0`：不产生任何 `filter` 帧，视觉与现状完全一致。

**不做的事**：

- 不作用于对话框与遮罩：全局与 `dialog` / `mask` 两组都不新增该字段，`policy.timing("dialog"|"mask").blurPx` 恒为 `0`，`frames.js` 也只对 `splitFade` 表面（menu / listbox）出模糊帧。
- 不做全局层（`settings.blurPx`）：模糊的作用范围按需求锁死在菜单与列表，做一个只对一种表面生效的「全局」值只会误导。
- 不改动画架构：触发源解析、origin 缓存、退场幽灵、`splitFade` 拆分、伪元素玻璃、阴影淡入、门卫四重、tracker、`reduced-motion` 语义、`SETTINGS_KEY` 全部不变；不新增源文件、不新增依赖、不新增动画对象。
- 不把 `filter` 加在**表面元素**上（见关键假设 A1）；不给伪元素玻璃规则（`::before` / `::after`）加模糊——它只服务对话框类表面，本期不在范围。
- 不做模糊曲线/多段模糊（每段动画仍只有一个起点与终点）。
- 不 bump 版本号：`package.json` 保持 `2.1.0`（v2.1.0 尚未打 tag），本期是本版本的第二个特性；只更新 `description`。
- 不做数据迁移：旧存档没有 `blurPx`，清洗后即 `null` = 自动（不模糊）。

**关键假设**（与事实不符时先改本节再编码）：

- A1. 宿主菜单表面 `div[data-menu-material]`（class `_62tZbq_surface`）的玻璃层是它的**直接子元素** `div.material`（class `_62tZbq_material`，`backdrop-filter: var(--dsw-menu-backdrop-filter)`、`position:absolute; inset:0; z-index:-1`），另有一个内容容器子级。`filter` 非 `none` 会给元素建立 **backdrop root**（与 `opacity < 1` 同类机制），表面一旦带 `filter`，子级玻璃层的 `backdrop-filter` 只能在该 root 内采样（空背景）→ 动画期间玻璃失效，这是 v0.1.0 修过的同一类故障。因此模糊只能落在**已承担淡入淡出的直接元素子级**上（它们是玻璃层本身或玻璃层的兄弟），模糊随子级 opacity 一起播放，不新增动画对象。
- A2. 元素自身的 `filter` 不阻断**自身**的 `backdrop-filter`（backdrop root 取最近**祖先**，与 v0.1.0 A2 同一条语义）。故菜单直接子级里那个玻璃层 `.material` 同时被 blur 与 opacity 动画是安全的；表面无直接元素子级时的回退路径（把 opacity 并回表面自己）也安全。
- A3. `filter` 在 WAAPI 关键帧里是一等属性，`blur(Npx) ↔ blur(0px)` 可插值；不需要 CSS 变量、`<style>` 注入或字符串改写。动画结束仍由 runtime 的 `cancelAnimation` 释放填充态，`filter` 自然回到元素计算值。
- A4. 模糊加在子级上不会裁剪：`filter` 不像 `overflow:hidden` 那样裁边，模糊像素会**略微溢出**菜单圆角边界；入场时子级 opacity 从低值开始，溢出随透明度一起减弱，视觉上可接受（写进 README 已知边界）。
- A5. 宿主菜单无自带 `filter`（`.material` 与内容容器均未设 `filter`）；若某个宿主子元素自带 `filter`，动画期间会被临时覆盖、结束释放——与现有「直接子元素自带 CSS animation 会被短暂覆盖」同类，写进 README 已知边界。
- A6. 门卫不需要扩展：第四重门卫检查的是**表面自身**的 `transition-property`，而模糊落在表面**子级**上；这与现有的子级 opacity 动画一致（子级本来就不参与门卫）。表面无子级的回退路径才在表面写 `filter`，该路径极罕见且 WAAPI 优先级高于同一属性的 CSS transition 的抖动风险可忽略。
- A7. 设置页的 `SettingsValueField` 与数字字段提交逻辑可原样复用：`blurPx` 走 `commitNumber` + `SETTINGS_RANGES.blurPx` 的 clamp/取整，无需新分支。

## 2 代码结构

### 2.1 目录树（只改现有文件）

```text
dsh-webui-transition/
├── src/
│   ├── settings.js          # 修改：SETTINGS_RANGES.blurPx；菜单组新增 blurPx（其余组不增）
│   ├── policy.js            # 修改：timing(kind) 返回 blurPx（只有菜单组有该字段，其余恒 0）
│   ├── frames.js            # 修改：blurPxFor / withBlur；子级淡入淡出帧挂 filter；无子级回退帧同样挂
│   ├── settings-page.js     # 修改：字段按目标分派（菜单与列表多一个模糊半径字段）
│   ├── settings-locale.js   # 修改：新增 2 个 key（blur / blurHint）+ 两处文案补充
│   ├── defs.js / utils.js / gate.js / tracker.js / origin.js / marker.js /
│   │   panel-marker.js / runtime.js / browser.js    # 不变
├── test/
│   ├── settings.test.mjs        # 修改：菜单组 blurPx 默认/清洗/clamp/canonical JSON
│   ├── policy.test.mjs          # 修改：四个 kind 的 blurPx（菜单继承、其余恒 0）
│   ├── frames.test.mjs          # 修改：模糊帧入场/退场/关闭态/回退路径/dialog 不生效
│   ├── runtime.test.mjs         # 修改：新增 blurPx 透传到子级动画与幽灵的端到端用例
│   ├── settings-page.test.mjs   # 修改：菜单目标多一个字段 + 提交/回退/重置
│   └── bundle.test.mjs          # 修改：LOCALE_KEYS 追加 2 个 key
├── README.md / README.en.md     # 修改：v2.1.0 段落、设置表、存储 JSON、已知边界
├── locale/{zh,en}.json          # 修改：清单描述补模糊
├── AGENTS.md                    # 修改：项目地图中 settings / policy / frames / settings-page 的职责
└── client.js                    # 构建产物（pnpm build 重新生成）
```

### 2.2 文件职责

| 文件 | 新增/修改 | 职责 |
| --- | --- | --- |
| `src/settings.js` | 修改 | `SETTINGS_RANGES` 增 `blurPx: { min: 0, max: 40, decimals: 0 }`；`DEFAULT_SETTINGS.surfaces.menu` 与 `defaults()` 的菜单组增 `blurPx: null`；`normalizeSurfaceGroup(value, withBlur)` 只在菜单组时清洗 `blurPx`（`normalizeNumber` 同一套 clamp + 取整）。全局与 dialog / mask 组没有该字段。 |
| `src/policy.js` | 修改 | `timing(kind)` 返回值增加 `blurPx: surface.blurPx ?? 0`；菜单组以外的组没有该字段，天然得到 0。 |
| `src/frames.js` | 修改 | 新增内部 `blurPxFor(timing)`（非有限数 / ≤0 → 0）与 `withBlur(frames, direction, blurPx)`（入场首帧 `blur(Npx)`、末帧 `blur(0px)`，退场镜像）；`fadeKeyframesFor` 增加第 4 参 `blurPx`；`animationSpecsFor` 只对 `splitFade` 表面把该值传给子级淡入淡出帧与无子级回退帧。 |
| `src/settings-page.js` | 修改 | 字段按目标分派：菜单与列表为 `[durationMs, scaleFrom, opacityFrom, blurPx, easing]`，其余为 `[durationMs, scaleFrom, opacityFrom, easing]`；`PARAM_LABEL_KEYS` / `hintKeyFor` 增 `blurPx`；`numeric` 覆盖 `blurPx`。 |
| `src/settings-locale.js` | 修改 | 新增 `blur`（字段名）与 `blurHint`；`description` / `paramsHint` 补一句模糊只作用于菜单与列表。 |
| `test/settings.test.mjs` | 修改 | 默认形状（菜单组含 `blurPx: null`、其余组无该键）、clamp / 取整 / 非法 → null、dialog / mask 上的 `blurPx` 被丢弃、canonical JSON。 |
| `test/policy.test.mjs` | 修改 | 默认四个 kind `blurPx === 0`；`surfaces.menu.blurPx = 8` 时 menu 与 listbox 为 8、dialog / mask 仍 0；reduced-motion 只影响时长。 |
| `test/frames.test.mjs` | 修改 | 菜单子级帧含 `filter`、表面几何帧不含；退场镜像；0 / 缺失 / NaN / 负数不写 `filter`；无子级回退帧含 `filter`；dialog 传 `blurPx` 时不产生 `filter`。 |
| `test/runtime.test.mjs` | 修改 | 设置 `surfaces.menu.blurPx` 后：入场表面几何帧无 `filter`、子级动画含 `filter`；退场幽灵子级镜像；`blurPx` 随 `timing` 变化即时生效。 |
| `test/settings-page.test.mjs` | 修改 | 菜单目标字段数/顺序含 `blurPx`，其余三个目标没有该字段；默认空串 + 徽标语义；合法提交写 `surfaces.menu.blurPx` 并 `emit`；非法标红不写、失焦回退；空串与「改为自动」→ null。 |
| `test/bundle.test.mjs` | 修改 | `LOCALE_KEYS` 追加 `blur`、`blurHint`（保持字典序）。 |
| `README.md`、`README.en.md` | 修改 | v2.1.0 段落补模糊；设置表增一行；存储 JSON 示例菜单组补 `blurPx`；已知边界补两条（模糊落在内容子级、略有溢出；子级自带 `filter` 会被临时覆盖）。 |
| `locale/{zh,en}.json` | 修改 | 清单描述补「开合模糊可配」。 |
| `AGENTS.md` | 修改 | 项目地图中 `settings.js`（五参数）、`policy.js`、`frames.js`、`settings-page.js` 的职责描述。 |
| `package.json` | 修改 | 只改 `description`（补模糊）；版本保持 `2.1.0`。 |

### 2.3 数据流

```text
设置页（菜单与列表目标）输入模糊半径 → normalizeSettings（clamp 0–40、取整）
  → writeSettings 写 localStorage + ctx.emit(SETTINGS_EVENT)
  → browser.js 的 settings 闭包更新
  → 下一次动画：runtime.timingFor(kind) → policy.timing(kind)
      └─ blurPx = settings.surfaces.menu ? (surfaces.menu.blurPx ?? 0) : 0
  → frames.animationSpecsFor(surface, kind, direction, …, { timing })
      ├─ 菜单/列表（splitFade）：每个直接元素子级的 opacity 帧同时带 filter
      │    入场 blur(Npx) → blur(0px)，退场 blur(0px) → blur(Npx)
      └─ 无直接元素子级：opacity 回退到表面自身，同一对帧带 filter
  → runtime.animator(element, keyframes, timing) → 一条 WAAPI 动画同时驱动 opacity 与 filter
```

- 退场幽灵复用同一条 `timingFor(kind)` 与同一套 `animationSpecsFor`，出入场模糊天然对称。
- 所有动画仍在 settle 后 `cancelAnimation`，`filter` 随之回到元素计算值。

### 2.4 冻结的契约与签名

`src/settings.js`：

```js
export const SETTINGS_RANGES = Object.freeze({
  durationMs: Object.freeze({ min: 0, max: 1000, decimals: 0 }),
  scaleFrom: Object.freeze({ min: 0.5, max: 1, decimals: 2 }),
  opacityFrom: Object.freeze({ min: 0, max: 1, decimals: 2 }),
  blurPx: Object.freeze({ min: 0, max: 40, decimals: 0 }),   // 新增
});

// 只有菜单组（菜单与列表）有这个字段；全局 / dialog / mask 组没有。
export const DEFAULT_SETTINGS = Object.freeze({
  fallback: "fade", durationMs: null, scaleFrom: null, opacityFrom: null, easing: null,
  surfaces: Object.freeze({
    menu: Object.freeze({ durationMs: null, scaleFrom: null, opacityFrom: null, easing: null, blurPx: null }),
    dialog: Object.freeze({ durationMs: null, scaleFrom: null, opacityFrom: null, easing: null }),
    mask:   Object.freeze({ durationMs: null, scaleFrom: null, opacityFrom: null, easing: null }),
  }),
});

// 存储形状示例（菜单组多一个 blurPx）
// {
//   "fallback": "fade", "durationMs": null, "scaleFrom": null, "opacityFrom": null, "easing": null,
//   "surfaces": {
//     "menu":   { "durationMs": null, "scaleFrom": null, "opacityFrom": null, "easing": null, "blurPx": 6 },
//     "dialog": { "durationMs": null, "scaleFrom": null, "opacityFrom": null, "easing": null },
//     "mask":   { "durationMs": null, "scaleFrom": null, "opacityFrom": null, "easing": null }
//   }
// }
```

`src/policy.js`（返回形状在此前基础上多一个字段，其余不变）：

```js
return {
  durationMs: readReducedMotion() ? 0 : duration,
  easing: …,
  scaleFrom: …,
  opacityFrom: …,
  blurPx: surface.blurPx ?? 0,   // 只有 menu 组带该字段；listbox 共用 menu 组，dialog/mask 恒 0
};
```

`src/frames.js`：

```js
// 模糊半径（px）：timing.blurPx 非有限数 / ≤0 → 0（不做模糊动画、不写 filter 帧）。
function blurPxFor(timing) // → number

// 给一对关键帧挂 filter：direction "in" 首帧 blur(Npx)、末帧 blur(0px)；"out" 镜像。
// blurPx <= 0 或帧数 < 2 时原样返回（不写 filter 键）。
function withBlur(frames, direction, blurPx) // → frames

// 签名变化：新增可选第 4 参；缺省 0 时行为与现在完全一致。
export function fadeKeyframesFor(direction, opacity, opacityFrom = 0, blurPx = 0)
```

`animationSpecsFor(surface, kind, direction, independentTransforms, options)` 的签名不变；`options.timing.blurPx` 只对 `SURFACE_DEFS[kind].splitFade === true` 的表面生效（菜单与列表）。

### 2.5 设置页 UI 契约（并行前提）

- 字段顺序：菜单与列表为 **动画时长 → 初始缩放 → 透明度起点 → 模糊半径 → 缓动曲线**；全局 / 对话框 / 遮罩仍是 **动画时长 → 初始缩放 → 透明度起点 → 缓动曲线**。缓动预设按钮行仍是最末的兄弟节点。
- 模糊字段：`id = "dsh-webui-transition-menu-blurPx"`，`label = t("blur")`，`hint = t("blurHint")`，`placeholder = t("auto")`，`numeric: true`；`overridden = 值 !== null`（与其它数字字段一致，显示「已自定义」徽标与「改为自动」）。
- 提交规则完全复用数字字段：空串 → `null`；非有限数 → `invalid`、不写、失焦回退为已存值；有限数 → 按 `SETTINGS_RANGES.blurPx` clamp 到 0–40 并取整；与已存值相同 → 只规范化草稿、不写 storage、不广播。
- 新增 locale key（zh/en 同集合，按字典序追加进 `test/bundle.test.mjs` 的 `LOCALE_KEYS`）：`blur`、`blurHint`。
- 文案要点（不必逐字）：字段名「模糊半径（像素）」/ “Blur radius (px)”；hint 说明**只作用于菜单与列表**，留空或 `0` 表示不做模糊动画，入场从该半径过渡到清晰、退场从清晰过渡到该半径。

## 3 开发进度

### 3.0 计划文档入仓（线性，编码前）

#### 3.0.1 单独提交 plan 文档

- [x] 只 `git add .agents/plan/v2.1.0/blur.md`，提交 `docs(plan): v2.1.0 菜单与列表的开合模糊动画`；不 push。
- **完成判据**：`git log -1 --name-only` 只显示该文件。

### 3.1 设置契约（线性主干）

#### 3.1.1 settings.js 菜单组增加 blurPx

- [x] `src/settings.js`：`SETTINGS_RANGES` 增 `blurPx`；`DEFAULT_SETTINGS.surfaces.menu` 与 `defaults()` 的菜单组增 `blurPx: null`；`normalizeSurfaceGroup(value, withBlur)` 在 `withBlur` 为真时用 `normalizeNumber(group.blurPx, SETTINGS_RANGES.blurPx)` 清洗，`normalizeSettings` 里传 `key === "menu"`；全局、`dialog`、`mask` 组不加字段。文件头注释补一行。
- [x] `test/settings.test.mjs`：`fullDefaults()` / `full()` 的菜单组补 `blurPx: null`、`SETTINGS_RANGES` 期望补 `blurPx`；新增用例——菜单组默认 `blurPx: null` 且 `dialog` / `mask` 上 `"blurPx" in group === false`；`surfaces.menu.blurPx` 的 clamp 与取整（`-5 → 0`、`100 → 40`、`6.4 → 6`、`6.6 → 7`）；非法值 → `null`（`"8"`、`NaN`、`Infinity`、`true`、`{}`、`[]`）；写进 `dialog` / `mask` 的 `blurPx` 被丢弃；`blurPx` 非法不影响同组其它字段；canonical JSON 里菜单组末位是 `blurPx`。
- **完成判据**：`node --test test/settings.test.mjs` 通过。

### 3.2 生效链路（线性主干）

#### 3.2.1 policy.timing 返回 blurPx

- [x] `src/policy.js`：`timing(kind)` 返回值增加 `blurPx: surface.blurPx ?? 0`；注释说明只有菜单组带该字段、`listbox` 共用菜单组、`dialog` / `mask` 恒 0；文件头注释补一行。
- [x] `test/policy.test.mjs`：无设置时四个 kind 的 `blurPx` 都是 `0`；`surfaces.menu.blurPx = 8` 时 `menu` 与 `listbox` 都是 `8`、`dialog` / `mask` 仍为 `0`；非法值（存盘前会被清洗）经设置对象直接传入时也回落到 `0`；reduced-motion 只把 `durationMs` 归零、`blurPx` 不变。
- **完成判据**：`node --test test/policy.test.mjs` 通过。

#### 3.2.2 frames.js 生成模糊帧

- [x] `src/frames.js`：新增 `blurPxFor` / `withBlur`；`fadeKeyframesFor` 增第 4 参 `blurPx` 并在返回前 `withBlur`；`animationSpecsFor` 里 `const blurPx = def.splitFade ? blurPxFor(timing) : 0`，把它传给每个直接子级的淡入淡出帧；无直接元素子级的两条回退分支（合并进表面几何帧 / 纯 opacity 帧）同样对最终帧 `withBlur`；伪元素玻璃帧保持不带模糊。文件头注释补一行。
- [x] `test/frames.test.mjs`：菜单 + `timing: { blurPx: 8 }` 时子级帧为 `[{ opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)" }]`、表面几何帧无 `filter` 键；退场镜像 `blur(0px) → blur(8px)`；`blurPx` 为 `0` / 缺失 / `NaN` / `-4` 时任何帧都不含 `filter`；无直接元素子级的回退路径表面帧含 `filter`；`dialog` 传 `{ blurPx: 8 }` 时仍不含 `filter`；`fadeKeyframesFor` 直接调用时第 4 参生效、缺省不变。
- **完成判据**：`node --test test/frames.test.mjs` 通过。

#### 3.2.3 runtime 端到端透传

- [x] `test/runtime.test.mjs`：新增用例（放在 v1.1.0 透传 describe 之后，标题形如「菜单模糊半径：入场/退场子级帧带 filter，表面帧不带」）——设置 `{ surfaces: { menu: { blurPx: 8 } } }`，入场后表面几何动画的 `keyframes` 无 `filter`，每个直接子级动画的 `keyframes` 为 `[{ opacity: …, filter: "blur(8px)" }, { opacity: …, filter: "blur(0px)" }]`；移除菜单后幽灵的子级动画镜像为 `blur(0px) → blur(8px)`；`duration` 仍来自 `timing`。
- **完成判据**：`node --test test/runtime.test.mjs` 通过。

> 说明：`src/runtime.js`、`src/gate.js` 无需改动（动画器已透传 `keyframes`，门卫只检查表面自身属性，见 A6）。

### 3.3 设置页与测试（节点内并行，依赖 §2.4 契约与 §2.5 UI 契约）

#### 3.3.1 UI、页面测试、产物测试三路并行

- [x] **Agent A**：`src/settings-page.js` — 按 §2.5 把字段改为按目标分派（`FIELDS_BY_TARGET` 或等价写法），菜单目标增加 `blurPx` 字段，`PARAM_LABEL_KEYS` / `hintKeyFor` / `numeric` 补该字段；`src/settings-locale.js` — 补 `blur`、`blurHint` 的 zh/en 文案，并在 `description` / `paramsHint` 里补「模糊半径只作用于菜单与列表」。（依赖：§2.4 冻结契约、§2.5 UI 契约）
- [x] **Agent B**：`test/settings-page.test.mjs` — 菜单目标渲染 5 个字段且顺序为 时长 → 缩放 → 透明度 → 模糊 → 缓动，模糊字段 id / label / hint / placeholder / 默认空串与无徽标；全局、对话框、遮罩三个目标不含 `blurPx` 字段；合法值 `10` 提交后 `surfaces.menu.blurPx === 10` 且 `emit` 一次；越界 `99` → `40`、`-1` → `0`；非数字 `"abc"` 标 `invalid` 且不写、失焦回退为已存值；空串与「改为自动」→ `null`。（依赖：§2.5 UI 契约与 locale key 集合）
- [x] **Agent C**：`test/bundle.test.mjs` — `LOCALE_KEYS` 追加 `blur`、`blurHint`（保持字典序）。（依赖：§2.5 locale key 集合）
- **完成判据**：三路收敛后 `pnpm build && node --test test/settings-page.test.mjs test/bundle.test.mjs` 通过。

### 3.4 文档、构建与验证（线性主干）

#### 3.4.1 文档 + 构建 + 全量单测

- [x] `README.md` / `README.en.md`：v2.1.0 段落补开合模糊；设置表增「模糊半径」行（`0–40` 像素整数，默认自动 = 0 = 不模糊，仅菜单与列表）；「优先级」段落说明模糊没有全局层、只在「菜单与列表」目标上出现；存储 JSON 示例的菜单组补 `blurPx`；已知边界补两条（模糊落在直接元素子级、会略微溢出圆角；子级自带 `filter` 时动画期间被临时覆盖）。
- [x] `locale/{zh,en}.json`：清单描述补「开合模糊可配」。
- [x] `AGENTS.md`：项目地图中 `settings.js`（五参数 + 菜单组模糊半径）、`policy.js`（收口含模糊半径）、`frames.js`（含模糊帧）、`settings-page.js`（字段按目标分派）的职责描述。
- [x] `package.json`：`description` 补模糊（版本保持 `2.1.0`）。
- [x] `pnpm build` 重新生成 `client.js`；逐条确认产物差异只有预期内容（`blurPx` 字段、模糊帧、文案）。
- **完成判据**：`pnpm test` 全绿；`git status` 的改动文件 = §2.1 所列文件，无其它改动。

#### 3.4.2 实机确认

- [x] 用户在 GUI 刷新后确认：菜单 / 列表入场由模糊过渡到清晰、退场反之；把该值改成 `0` 或留空后不再有模糊；玻璃层在动画期间仍磨砂；对话框与遮罩没有模糊；未设置时视觉与之前一致。
- **完成判据**：用户确认；若可见问题按反馈在 §3.1–§3.3 内修正后重验。

### 3.5 提交（线性主干）

#### 3.5.1 一次实现提交

- [x] `git add` §3.4 验证过的源码、测试、文档、`locale/*.json`、`client.js`（plan 文档已在 §3.0 单独提交，不混入）；提交信息 body 注明完成 `plan: v2.1.0/blur.md §3.1–3.4`；不 push。
- **完成判据**：`git log -1 --stat` 的文件清单与 §2.1 一致；`pnpm test` 在提交前最后一次运行仍全绿。
