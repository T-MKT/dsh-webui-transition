/**
 * src/defs.js — 冻结常量与语义面描述符（`SURFACE_DEFS`）。
 *
 * 本文件是「数据」而不是「行为」：所有时长策略、缩放策略、拆分策略、阴影策略都从
 * `SURFACE_DEFS` 读取，其它模块不得再出现 `kind === "menu" || kind === "listbox"`
 * 这类硬编码分支（.plan/v0.2.0/plan-b-rewrite.md §3.1）。
 */

export const OBSERVED_ATTRIBUTES = [
  "hidden",
  "aria-hidden",
  "aria-expanded",
  "open",
  "role",
  "data-slot",
  "data-phase",
];

// 语义面硬排除（与 dsh-motion 一致，前缀改为 dsh-transition）。
export const HARD_EXCLUSION =
  '[data-dsh-transition="off"], [data-dsh-transition-ghost], [data-chat-flow],' +
  ' [data-chat-flow-key], [data-streaming], [data-trajectory-scroll], [data-trajectory-row-key],' +
  ' [role="tooltip"], [role="alert"]';

export const MOTION_MEDIA_QUERY = "(prefers-reduced-motion: reduce)";
// 仅作宿主缓动 token 的兜底：设置页可覆盖，四个语义面一视同仁。
export const DEFAULT_EASING = "cubic-bezier(.4, 0, .2, 1)";

// tokens() 缺失时的 token 级 fallback；kind 级 fallback 见 SURFACE_DEFS。
export const TOKEN_FALLBACK = {
  easing: DEFAULT_EASING,
  fastMs: 100,
  normalMs: 200,
  slowMs: 300,
};

// 冻结的时长/缩放策略表：kind → token / fallback / clamp / 入场缩放与透明度起点 / 动画拆分方式 /
// 原点策略。`origin` 只有两种取值：
// - `"trigger"`：按触发源（或指针回退）定位 `transform-origin`；
// - `"center"`：允许以表面正中心缩放，但**是否真的取中心由 runtime 判定表面形态**
//   （同级遮罩的模态卡片 / 铺满视口的全屏覆盖层）。dialog 的锚定弹层既无同级遮罩也不
//   铺满视口，仍走触发源，因此这里只能声明「可中心」，不能直接改原点算法。
export const SURFACE_DEFS = {
  menu: {
    role: "menu",
    property: "--ds-transition-duration-fast",
    fallbackMs: 150,
    minMs: 120,
    maxMs: 160,
    scaleFrom: 0.98,
    opacityFrom: 0,
    splitFade: true, // 透明度下沉到直接元素子级
    animateShadow: true,
    origin: "trigger",
  },
  listbox: {
    role: "listbox",
    property: "--ds-transition-duration-fast",
    fallbackMs: 150,
    minMs: 120,
    maxMs: 160,
    scaleFrom: 0.98,
    opacityFrom: 0,
    splitFade: true,
    animateShadow: true,
    origin: "trigger",
  },
  dialog: {
    role: "dialog",
    property: "--ds-transition-duration",
    fallbackMs: 220,
    minMs: 160,
    maxMs: 240,
    scaleFrom: 0.98,
    opacityFrom: 0,
    splitFade: false,
    animateShadow: false,
    // 模态卡片与全屏覆盖层取中心（判定在 runtime）；锚定弹层仍落到触发源。
    origin: "center",
  },
  mask: {
    role: null,
    property: "--ds-transition-duration",
    fallbackMs: 180,
    minMs: 140,
    maxMs: 220,
    scaleFrom: 1,
    opacityFrom: 0,
    splitFade: false,
    animateShadow: false,
  },
};

export const SURFACE_SELECTOR = '[role="menu"], [role="listbox"], [role="dialog"]';

// 宿主文档级 portal 包装层（`useDocumentPortal`）：`display: contents` 的 body 子级，
// 设置面板等弹层渲染在它内部。宿主卸载时 React 先移除包装层、再从已脱离的包装层里
// 摘掉弹层根节点，观察者只看到「已空的包装层」被移除，runtime 需靠入场记录补退场。
export const PORTAL_SELECTOR = "[data-document-portal]";

// 未知 kind 回退到 menu 描述符：所有读取表面策略的模块（frames / runtime）共用。
export function surfaceDefFor(kind) {
  return SURFACE_DEFS[kind] || SURFACE_DEFS.menu;
}

// 宿主菜单的视觉卡标记（`MenuSurface`）。a11y 要求 `role="menu"` / `role="listbox"`
// 落在卡内部的选项容器上，背景玻璃层 `div.material` 是卡的直接子级，因此动画目标
// 需从 role 元素上溯到这张卡（见 utils.visualSurface）。
export const MATERIAL_SELECTOR = "[data-menu-material]";
