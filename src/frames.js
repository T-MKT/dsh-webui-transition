/**
 * src/frames.js — 纯帧函数：关键帧构造 + 动画规格拆分。
 *
 * 只依赖 `SURFACE_DEFS` 与计算样式，不写 DOM、不创建动画、不做门卫。
 * `splitFade` / `animateShadow` 等策略一律读 `SURFACE_DEFS[kind]`，
 * 不再出现 `kind === "menu" || kind === "listbox"` 这类硬编码分支
 * （.plan/v0.2.0/plan-b-rewrite.md §3.6，冻结签名见 §4）。
 *
 * v0.2.0 追加「伪元素玻璃」模式（.plan/v0.2.0/pseudo-glass-blur.md）：
 * 表面自身无 backdrop-filter、但 ::before/::after 带 backdrop-filter 时，表面不能做
 * opacity 动画（会成为 backdrop-root，使伪元素无法采样页面背景）；改为表面几何/阴影 +
 * 直接子级 opacity + 伪元素自身 opacity（后者由 runtime 用 WAAPI pseudoElement 播放）。
 *
 * v0.3.0 追加「原点感知」几何（.agents/plan/v0.3.0/origin-aware-and-settings.md §3.3）：
 * 几何帧接受 `geometry = { originX, originY }`，写 `transformOrigin` 与缩放；
 * geometry 为空时不做表面几何动画（仅淡入）。
 *
 * v2.1.0 追加「开合模糊」（.agents/plan/v2.1.0/blur.md §3.2.2）：只有 splitFade 表面
 * （菜单与列表）把 `timing.blurPx` 挂到直接元素子级的淡入淡出帧上，共同驱动 opacity 与 filter。
 */

import { SURFACE_DEFS } from "./defs.js";
import { defaultComputedStyle, isElement, readBackdropFilter } from "./utils.js";

// 未知 kind 回退到 menu 描述符（§3.6）。
function surfaceDefFor(kind) {
  return SURFACE_DEFS[kind] || SURFACE_DEFS.menu;
}

// timing 快照里的几何参数缺失/非有限数时，回退到该 kind 的 SURFACE_DEFS 值；
// 不再硬编码 0 / 1（§3.6）。
function geometryValuesFor(def, timing) {
  const source = timing && typeof timing === "object" ? timing : {};
  return {
    scaleFrom: Number.isFinite(source.scaleFrom) ? source.scaleFrom : def.scaleFrom,
    opacityFrom: Number.isFinite(source.opacityFrom) ? source.opacityFrom : def.opacityFrom,
  };
}

// 像素值格式化：整数不带小数，其余保留原值（geometry 由 origin.js 计算，可能是小数）。
function px(value) {
  return String(value) + "px";
}

function originValue(geometry) {
  return px(geometry.originX) + " " + px(geometry.originY);
}

// 表面级几何帧（transform-origin + 缩放 + 可选 boxShadow），不含 opacity：
// splitFade 表面与伪元素玻璃表面共用。direction 为 "out" 时是入场帧的镜像。
// geometry 为空（无法推断触发源且回退为仅淡入）或浏览器不支持独立 transform 时返回 []。
function geometryKeyframesFor(kind, timing, independentTransforms, boxShadow, out, geometry) {
  if (!geometry || !independentTransforms) return [];
  const def = surfaceDefFor(kind);
  const values = geometryValuesFor(def, timing);
  const origin = originValue(geometry);
  const first = { transformOrigin: origin };
  const last = { transformOrigin: origin };
  if (values.scaleFrom !== 1) {
    first.scale = out ? "1" : String(values.scaleFrom);
    last.scale = out ? String(values.scaleFrom) : "1";
  }
  if (boxShadow) {
    first.boxShadow = out ? boxShadow : "none";
    last.boxShadow = out ? "none" : boxShadow;
  }
  return [first, last];
}

// 直接元素子级（只含 nodeType===1）。splitFade 语义把透明度下沉到这一层：
// 透明度动画若落在玻璃层的祖先上，祖先会成为 backdrop-root，子级 backdrop-filter
// 便只能在该 root 内采样（空背景）→ 过渡期间模糊失效。
function directElementChildren(element) {
  if (!isElement(element) || !element.childNodes) return [];
  const children = [];
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === 1) children.push(child);
  }
  return children;
}

// 判断伪元素是否真的生成（content 非 none/normal 等）：只有生成的伪元素才可能是玻璃层。
function isGeneratedPseudoElement(style) {
  if (!style) return false;
  let content = "";
  try {
    content = style.content || "";
  } catch (error) {
    content = "";
  }
  const trimmed = String(content).trim().toLowerCase();
  return (
    trimmed !== "" &&
    trimmed !== "none" &&
    trimmed !== "normal" &&
    trimmed !== "initial" &&
    trimmed !== "inherit" &&
    trimmed !== "unset"
  );
}

// 伪元素玻璃检测：表面自身即玻璃层时返回 null（自身 opacity 动画不阻断自身
// backdrop-filter，见 .plan/v0.1.0/blur-during-transition.md A2）；
// 否则返回第一个生成且带 backdrop-filter 的伪元素选择器（"::before" / "::after"）。
function pseudoGlassFor(surface, computedStyle) {
  try {
    if (readBackdropFilter(computedStyle(surface))) return null;
    for (const pseudo of ["::before", "::after"]) {
      const style = computedStyle(surface, pseudo);
      if (isGeneratedPseudoElement(style) && readBackdropFilter(style)) return pseudo;
    }
  } catch (error) {
    return null;
  }
  return null;
}

// 元素的自然 opacity（读取失败/非数 → 1）；动画收尾回到元素自然态，而非硬编码 1。
function naturalOpacity(element, pseudoElement = null, computedStyle = defaultComputedStyle) {
  const style = computedStyle(element, pseudoElement || null);
  if (!style) return 1;
  let value = NaN;
  try {
    value = parseFloat(style.opacity);
  } catch (error) {
    value = NaN;
  }
  return Number.isFinite(value) ? value : 1;
}

// 元素的自然 box-shadow（none/空/读取失败 → null，表示阴影不参与动画）。
function naturalBoxShadow(element, computedStyle = defaultComputedStyle) {
  const style = computedStyle(element);
  if (!style) return null;
  let value = "";
  try {
    value = style.boxShadow || "";
  } catch (error) {
    return null;
  }
  const trimmed = String(value).trim();
  if (!trimmed || trimmed.toLowerCase() === "none") return null;
  return trimmed;
}

// 模糊半径（px）：timing.blurPx 非有限数 / ≤0 → 0（不写 filter 帧，视觉与之前一致）。
function blurPxFor(timing) {
  const source = timing && typeof timing === "object" ? timing : {};
  return Number.isFinite(source.blurPx) && source.blurPx > 0 ? source.blurPx : 0;
}

// 给一对关键帧挂 filter：入场首帧 blur(Npx) → 末帧 blur(0px)，退场镜像。
// blurPx ≤ 0 或帧数 < 2 时原样返回（不写 filter 键）。
function withBlur(frames, direction, blurPx) {
  if (!Array.isArray(frames) || frames.length < 2) return frames;
  if (!Number.isFinite(blurPx) || blurPx <= 0) return frames;
  const from = direction === "out" ? "blur(0px)" : "blur(" + px(blurPx) + ")";
  const to = direction === "out" ? "blur(" + px(blurPx) + ")" : "blur(0px)";
  const next = frames.map((frame) => Object.assign({}, frame));
  next[0].filter = from;
  next[next.length - 1].filter = to;
  return next;
}

// 淡入 / 淡出关键帧：'in' 从起点到自然值，'out' 从自然值到 0。
// 起点是自然值的比例（opacityFrom ∈ [0,1]，缺省 0 = 从完全透明开始，与 v1.0.0 一致），
// 只作用于入场；退场终点恒为 0——停在 0.x 会留下半透明残影，用户无法得知该值还兼作终点。
// blurPx > 0 时同一对帧再带 filter（入场模糊 → 清晰，退场镜像）。
export function fadeKeyframesFor(direction, opacity, opacityFrom = 0, blurPx = 0) {
  const value = Number.isFinite(opacity) ? opacity : 1;
  if (direction === "out") {
    return withBlur([{ opacity: value }, { opacity: 0 }], direction, blurPx);
  }
  const ratio = Number.isFinite(opacityFrom) ? Math.min(1, Math.max(0, opacityFrom)) : 0;
  return withBlur([{ opacity: value * ratio }, { opacity: value }], direction, blurPx);
}

// 入场关键帧（§3.6 + v0.3.0 原点感知）：
// - splitFade 表面只写几何（transform-origin/scale）+ 可选阴影淡入，不写 opacity；
// - 非 splitFade 表面维持整体关键帧（opacity [+ 几何]）。
// geometry 为空时：splitFade 表面无表面帧；非 splitFade 表面只出 opacity 帧（仅淡入）。
export function keyframesFor(kind, timing, independentTransforms, boxShadow = null, geometry = null) {
  const def = surfaceDefFor(kind);
  if (def.splitFade) {
    return geometryKeyframesFor(kind, timing, independentTransforms, boxShadow, false, geometry);
  }

  const values = geometryValuesFor(def, timing);
  const first = { opacity: values.opacityFrom };
  const last = { opacity: 1 };
  if (geometry) {
    if (independentTransforms) {
      const origin = originValue(geometry);
      first.transformOrigin = origin;
      last.transformOrigin = origin;
      if (values.scaleFrom !== 1) {
        first.scale = String(values.scaleFrom);
        last.scale = "1";
      }
    }
    if (boxShadow) {
      first.boxShadow = "none";
      last.boxShadow = boxShadow;
    }
  }
  return [first, last];
}

// 退场关键帧 = 入场镜像（splitFade 表面同样不含 opacity，末帧阴影回到 "none"）；
// 透明度终点恒为 0，不取 opacityFrom（见 fadeKeyframesFor）。
export function exitKeyframesFor(kind, timing, independentTransforms, boxShadow = null, geometry = null) {
  const def = surfaceDefFor(kind);
  if (def.splitFade) {
    return geometryKeyframesFor(kind, timing, independentTransforms, boxShadow, true, geometry);
  }

  const values = geometryValuesFor(def, timing);
  const first = { opacity: 1 };
  const last = { opacity: 0 };
  if (geometry) {
    if (independentTransforms) {
      const origin = originValue(geometry);
      first.transformOrigin = origin;
      last.transformOrigin = origin;
      if (values.scaleFrom !== 1) {
        first.scale = "1";
        last.scale = String(values.scaleFrom);
      }
    }
    if (boxShadow) {
      first.boxShadow = boxShadow;
      last.boxShadow = "none";
    }
  }
  return [first, last];
}

// 把一个表面拆成若干条 WAAPI 动画规格（§3.6 + v0.2.0 伪元素玻璃 + v0.3.0 原点感知）：
// - splitFade 表面：表面几何/阴影一条（geometry 非空时）+ 每个直接元素子级一条
//   opacity（入场 opacityFrom → 自然值，退场自然值 → 0；blurPx > 0 时同一对帧带 filter）；
//   无直接元素子级时回退为「表面整体」（opacity 并入表面帧；无几何帧时单独 opacity 帧，
//   同样带 filter）。
// - 伪元素玻璃表面（非 splitFade 且玻璃在 ::before/::after）：同 splitFade 的拆分，
//   另加伪元素自身 opacity 规格（带 pseudoElement 字段，由 runtime 播放）。
// - 非 splitFade 表面（玻璃在自身或不是玻璃）：仅表面整体一条。
// 只有 animateShadow 为 true 的表面（或伪元素玻璃表面）且 geometry 非空时才读取并传入
// naturalBoxShadow，使阴影与玻璃/内容同步淡入淡出，避免「先出现只有阴影的轮廓」。
// options.timing（policy.timing 快照）提供时决定缩放与入场透明度起点，缺省回退 SURFACE_DEFS。
export function animationSpecsFor(surface, kind, direction, independentTransforms, options = {}) {
  if (!isElement(surface)) return [];
  const def = surfaceDefFor(kind);
  const out = direction === "out";
  const computedStyle =
    options && typeof options.computedStyle === "function" ? options.computedStyle : defaultComputedStyle;
  const geometry = options && options.geometry ? options.geometry : null;
  // v1.1.0：policy.timing 提供缩放/透明度起点时直接用它；缺省回退 SURFACE_DEFS。
  const timing = options && options.timing && typeof options.timing === "object" ? options.timing : null;
  // v2.1.0：模糊只作用于 splitFade 表面（菜单与列表），其它 surface 恒 0。
  const blurPx = def.splitFade ? blurPxFor(timing) : 0;
  // 只有「整体 opacity 动画」的表面才需要伪元素玻璃检测（splitFade 表面本就不动画自身 opacity）。
  const pseudoGlass = def.splitFade ? null : pseudoGlassFor(surface, computedStyle);
  const boxShadow =
    geometry && (def.animateShadow || pseudoGlass !== null)
      ? naturalBoxShadow(surface, computedStyle)
      : null;

  if (!def.splitFade && pseudoGlass === null) {
    const surfaceFrames = out
      ? exitKeyframesFor(kind, timing, independentTransforms, boxShadow, geometry)
      : keyframesFor(kind, timing, independentTransforms, boxShadow, geometry);
    return surfaceFrames.length > 0 ? [{ element: surface, keyframes: surfaceFrames }] : [];
  }

  const surfaceFrames = geometryKeyframesFor(kind, timing, independentTransforms, boxShadow, out, geometry);
  const children = directElementChildren(surface);
  const values = geometryValuesFor(def, timing);
  const specs = [];
  if (surfaceFrames.length > 0) specs.push({ element: surface, keyframes: surfaceFrames });
  for (const child of children) {
    specs.push({
      element: child,
      keyframes: fadeKeyframesFor(
        direction,
        naturalOpacity(child, null, computedStyle),
        values.opacityFrom,
        blurPx,
      ),
    });
  }
  if (pseudoGlass !== null) {
    specs.push({
      element: surface,
      pseudoElement: pseudoGlass,
      keyframes: fadeKeyframesFor(
        direction,
        naturalOpacity(surface, pseudoGlass, computedStyle),
        values.opacityFrom,
      ),
    });
  }
  if (children.length > 0 || pseudoGlass !== null) return specs;

  // 无直接元素子级：没有可下沉的层级，淡入淡出回到表面自身（退场终点恒为 0）。
  const from = out ? 1 : values.opacityFrom;
  const to = out ? 0 : 1;
  if (surfaceFrames.length === 0) {
    return [
      {
        element: surface,
        keyframes: withBlur([{ opacity: from }, { opacity: to }], direction, blurPx),
      },
    ];
  }
  const frames = surfaceFrames.map((frame) => Object.assign({}, frame));
  frames[0].opacity = from;
  frames[frames.length - 1].opacity = to;
  return [{ element: surface, keyframes: withBlur(frames, direction, blurPx) }];
}
