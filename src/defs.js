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

// 冻结的时长/缩放策略表：kind → token / fallback / clamp / 入场缩放与透明度起点 / 动画拆分方式。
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

// 宿主菜单的视觉卡标记（`MenuSurface`）。a11y 要求 `role="menu"` / `role="listbox"`
// 落在卡内部的选项容器上，背景玻璃层 `div.material` 是卡的直接子级，因此动画目标
// 需从 role 元素上溯到这张卡（见 utils.visualSurface）。
export const MATERIAL_SELECTOR = "[data-menu-material]";
