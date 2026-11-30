/**
 * test/frames.test.mjs — src/frames.js 纯净帧函数单测。
 *
 * 覆盖 .plan/v0.2.0/plan-b-rewrite.md §5.4 与
 * .agents/plan/v0.3.0/origin-aware-and-settings.md §3.3：
 * 原点感知几何帧（transform-origin / 缩放）、geometry 为空时仅淡入、
 * dialog 0.98、splitFade 拆分、伪元素玻璃、独立 transform 降级、fadeKeyframesFor 双向。
 * v2.1.0 追加开合模糊帧（.agents/plan/v2.1.0/blur.md §3.2.2）：只有 splitFade 表面
 * 的直接元素子级帧（含无子级回退帧）带 filter，表面几何帧与伪元素玻璃帧不带。
 */

import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";

import {
  animationSpecsFor,
  exitKeyframesFor,
  fadeKeyframesFor,
  keyframesFor,
} from "../src/frames.js";
import {
  buildGlassPanel,
  buildMenu,
  buildSettingsOverlay,
  computedStyle,
  document,
  disposeEnvironment,
  pseudoGlassComputedStyle,
  resetEnvironment,
} from "./helpers/env.mjs";

const MENU_TIMING = { scaleFrom: 0.98, opacityFrom: 0 };
const DIALOG_TIMING = { scaleFrom: 0.98, opacityFrom: 0 };
const MASK_TIMING = { scaleFrom: 1, opacityFrom: 0 };

// 原点感知几何：origin 为表面局部坐标（由 origin.js 计算）。
const MENU_GEOMETRY = { originX: 10, originY: 0 };
const DIALOG_GEOMETRY = { originX: 20, originY: 0 };
const MASK_GEOMETRY = { originX: 0, originY: 0 };

beforeEach(resetEnvironment);
after(disposeEnvironment);

// ---------------------------------------------------------------------------
// 原点感知几何帧
// ---------------------------------------------------------------------------

test("menu：geometry 非空时写 transform-origin + 缩放，不含 opacity", () => {
  const frames = keyframesFor("menu", MENU_TIMING, true, null, MENU_GEOMETRY);
  assert.deepEqual(frames, [
    { transformOrigin: "10px 0px", scale: "0.98" },
    { transformOrigin: "10px 0px", scale: "1" },
  ]);
  assert.equal("opacity" in frames[0], false);
  assert.equal("opacity" in frames[1], false);
});

test("menu：geometry 为空时不出表面几何帧（仅淡入由子级承担）", () => {
  assert.deepEqual(keyframesFor("menu", MENU_TIMING, true), []);
  assert.deepEqual(exitKeyframesFor("menu", MENU_TIMING, true), []);
});

test("menu：boxShadow 只在 geometry 非空时进入表面帧", () => {
  const shadow = "rgb(0, 0, 0) 0px 4px 8px";
  const frames = keyframesFor("menu", MENU_TIMING, true, shadow, MENU_GEOMETRY);
  assert.equal(frames[0].boxShadow, "none");
  assert.equal(frames[1].boxShadow, shadow);

  // geometry 为空时阴影不参与动画。
  assert.deepEqual(keyframesFor("menu", MENU_TIMING, true, shadow), []);
});

test("menu：退场关键帧是入场镜像（末帧阴影回到 none）", () => {
  const shadow = "rgb(0, 0, 0) 0px 4px 8px";
  assert.deepEqual(exitKeyframesFor("menu", MENU_TIMING, true, shadow, MENU_GEOMETRY), [
    { transformOrigin: "10px 0px", scale: "1", boxShadow: shadow },
    { transformOrigin: "10px 0px", scale: "0.98", boxShadow: "none" },
  ]);
});

test("timing 缺失或非有限数时回退 SURFACE_DEFS 的几何值", () => {
  assert.deepEqual(
    keyframesFor("menu", undefined, true, null, MENU_GEOMETRY),
    keyframesFor("menu", MENU_TIMING, true, null, MENU_GEOMETRY),
  );
  assert.deepEqual(
    keyframesFor("menu", { scaleFrom: NaN }, true, null, MENU_GEOMETRY),
    keyframesFor("menu", MENU_TIMING, true, null, MENU_GEOMETRY),
  );
  // dialog 的 scaleFrom 来自 SURFACE_DEFS（0.98）。
  assert.deepEqual(keyframesFor("dialog", null, true, null, DIALOG_GEOMETRY), [
    { opacity: 0, transformOrigin: "20px 0px", scale: "0.98" },
    { opacity: 1, transformOrigin: "20px 0px", scale: "1" },
  ]);
});

test("dialog：整体 opacity 帧 + 原点几何 + 0.98 缩放，退场镜像", () => {
  assert.deepEqual(keyframesFor("dialog", DIALOG_TIMING, true, null, DIALOG_GEOMETRY), [
    { opacity: 0, transformOrigin: "20px 0px", scale: "0.98" },
    { opacity: 1, transformOrigin: "20px 0px", scale: "1" },
  ]);
  assert.deepEqual(exitKeyframesFor("dialog", DIALOG_TIMING, true, null, DIALOG_GEOMETRY), [
    { opacity: 1, transformOrigin: "20px 0px", scale: "1" },
    { opacity: 0, transformOrigin: "20px 0px", scale: "0.98" },
  ]);
});

test("dialog：geometry 为空时只出 opacity 帧（无几何）", () => {
  assert.deepEqual(keyframesFor("dialog", DIALOG_TIMING, true), [
    { opacity: 0 },
    { opacity: 1 },
  ]);
  assert.deepEqual(exitKeyframesFor("dialog", DIALOG_TIMING, true), [
    { opacity: 1 },
    { opacity: 0 },
  ]);
});

test("mask：geometry 为空时只有 opacity；非空时只剩 transformOrigin（scaleFrom 1 无 scale）", () => {
  assert.deepEqual(keyframesFor("mask", MASK_TIMING, true), [{ opacity: 0 }, { opacity: 1 }]);
  assert.deepEqual(keyframesFor("mask", MASK_TIMING, true, null, MASK_GEOMETRY), [
    { opacity: 0, transformOrigin: "0px 0px" },
    { opacity: 1, transformOrigin: "0px 0px" },
  ]);
});

test("independentTransforms=false 降级：menu 无几何帧，dialog 仅 opacity 帧", () => {
  assert.deepEqual(keyframesFor("menu", MENU_TIMING, false, null, MENU_GEOMETRY), []);
  assert.deepEqual(exitKeyframesFor("menu", MENU_TIMING, false, null, MENU_GEOMETRY), []);
  assert.deepEqual(keyframesFor("dialog", DIALOG_TIMING, false, null, DIALOG_GEOMETRY), [
    { opacity: 0 },
    { opacity: 1 },
  ]);
});

// ---------------------------------------------------------------------------
// animationSpecsFor：几何帧 + 子级淡入拆分
// ---------------------------------------------------------------------------

test("animationSpecsFor(menu)：geometry 非空时表面几何 + 每个直接元素子级各 1 条 opacity", () => {
  const menu = buildMenu();
  document.body.append(menu);

  const specs = animationSpecsFor(menu, "menu", "in", true, { geometry: MENU_GEOMETRY });
  assert.equal(specs.length, 3);
  assert.equal(specs[0].element, menu);
  assert.deepEqual(specs[0].keyframes, [
    { transformOrigin: "10px 0px", scale: "0.98" },
    { transformOrigin: "10px 0px", scale: "1" },
  ]);

  const [material, content] = Array.from(menu.children);
  assert.equal(specs[1].element, material);
  assert.equal(specs[2].element, content);
  assert.deepEqual(specs[1].keyframes, [{ opacity: 0 }, { opacity: 1 }]);
  assert.deepEqual(specs[2].keyframes, [{ opacity: 0 }, { opacity: 1 }]);
});

test("animationSpecsFor(menu)：geometry 为空时不出表面几何帧，只保留子级淡入", () => {
  const menu = buildMenu();
  document.body.append(menu);

  const specs = animationSpecsFor(menu, "menu", "in", true);
  assert.equal(specs.length, 2, "只有两个子级 opacity 规格");
  assert.equal(specs.some((spec) => spec.element === menu), false);
  for (const spec of specs) {
    assert.deepEqual(spec.keyframes, [{ opacity: 0 }, { opacity: 1 }]);
  }
});

test("animationSpecsFor(menu)：子级自然 opacity 0.5 时 fade 终点回到 0.5", () => {
  const menu = buildMenu();
  const [material] = Array.from(menu.children);
  material.style.opacity = "0.5";
  document.body.append(menu);
  assert.equal(computedStyle(material).opacity, "0.5");

  const inSpecs = animationSpecsFor(menu, "menu", "in", true, { geometry: MENU_GEOMETRY });
  const inMaterial = inSpecs.find((spec) => spec.element === material);
  assert.deepEqual(inMaterial.keyframes, [{ opacity: 0 }, { opacity: 0.5 }]);

  const outSpecs = animationSpecsFor(menu, "menu", "out", true, { geometry: MENU_GEOMETRY });
  const outMaterial = outSpecs.find((spec) => spec.element === material);
  assert.deepEqual(outMaterial.keyframes, [{ opacity: 0.5 }, { opacity: 0 }]);
});

test("animationSpecsFor：无直接元素子级时回退为表面整体（opacity 并入几何帧）", () => {
  const menu = document.createElement("div");
  menu.setAttribute("role", "menu");
  document.body.append(menu);

  const specs = animationSpecsFor(menu, "menu", "in", true, { geometry: MENU_GEOMETRY });
  assert.equal(specs.length, 1);
  assert.equal(specs[0].element, menu);
  assert.deepEqual(specs[0].keyframes, [
    { transformOrigin: "10px 0px", scale: "0.98", opacity: 0 },
    { transformOrigin: "10px 0px", scale: "1", opacity: 1 },
  ]);

  // 无几何帧时单独 opacity 帧。
  const degraded = animationSpecsFor(menu, "menu", "out", false);
  assert.deepEqual(degraded[0].keyframes, [{ opacity: 1 }, { opacity: 0 }]);
});

test("animationSpecsFor：阴影缺失退化仍保留几何；有阴影时阴影进入表面帧", () => {
  const menu = buildMenu();
  menu.style.boxShadow = "none";
  document.body.append(menu);

  const missingSpecs = animationSpecsFor(menu, "menu", "in", true, { geometry: MENU_GEOMETRY });
  const missingFrames = missingSpecs[0].keyframes;
  assert.equal("boxShadow" in missingFrames[0], false);
  assert.equal(missingFrames[0].transformOrigin, "10px 0px");

  const shadow = "rgb(0, 0, 0) 0px 4px 8px";
  menu.style.boxShadow = shadow;
  assert.equal(computedStyle(menu).boxShadow, shadow);
  const shadowFrames = animationSpecsFor(menu, "menu", "in", true, { geometry: MENU_GEOMETRY })[0]
    .keyframes;
  assert.equal(shadowFrames[0].boxShadow, "none");
  assert.equal(shadowFrames[1].boxShadow, shadow);
});

test("animationSpecsFor(dialog/mask)：整体一条规格（geometry 非空 / 为空）", () => {
  const { overlay, mask, panel } = buildSettingsOverlay();
  document.body.append(overlay);

  assert.deepEqual(animationSpecsFor(panel, "dialog", "in", true, { geometry: DIALOG_GEOMETRY }), [
    {
      element: panel,
      keyframes: [
        { opacity: 0, transformOrigin: "20px 0px", scale: "0.98" },
        { opacity: 1, transformOrigin: "20px 0px", scale: "1" },
      ],
    },
  ]);
  assert.deepEqual(animationSpecsFor(panel, "dialog", "in", true), [
    { element: panel, keyframes: [{ opacity: 0 }, { opacity: 1 }] },
  ]);
  assert.deepEqual(animationSpecsFor(mask, "mask", "in", true), [
    { element: mask, keyframes: [{ opacity: 0 }, { opacity: 1 }] },
  ]);
});

test("fadeKeyframesFor：'out' 从自然值到 0，其余从 0 到自然值", () => {
  assert.deepEqual(fadeKeyframesFor("in", 0.5), [{ opacity: 0 }, { opacity: 0.5 }]);
  assert.deepEqual(fadeKeyframesFor("out", 0.5), [{ opacity: 0.5 }, { opacity: 0 }]);
  // 非有限 opacity 回退 1（与 v0.1.0 一致）。
  assert.deepEqual(fadeKeyframesFor("in", NaN), [{ opacity: 0 }, { opacity: 1 }]);
  assert.deepEqual(fadeKeyframesFor("out", undefined), [{ opacity: 1 }, { opacity: 0 }]);
});

test("未知 kind 回退 SURFACE_DEFS.menu", () => {
  assert.deepEqual(
    keyframesFor("popover", MENU_TIMING, true, null, MENU_GEOMETRY),
    keyframesFor("menu", MENU_TIMING, true, null, MENU_GEOMETRY),
  );
  assert.deepEqual(
    exitKeyframesFor("popover", MENU_TIMING, true, null, MENU_GEOMETRY),
    exitKeyframesFor("menu", MENU_TIMING, true, null, MENU_GEOMETRY),
  );
});

// ---------------------------------------------------------------------------
// v0.2.0 伪元素玻璃：表面不做 opacity，玻璃自身与子级分别淡入淡出
// ---------------------------------------------------------------------------

const GLASS_SHADOW = "rgb(0, 0, 0) 0px 8px 24px";

function buildShadowedGlassPanel() {
  const panel = buildGlassPanel();
  panel.style.boxShadow = GLASS_SHADOW;
  document.body.append(panel);
  return panel;
}

test("伪元素玻璃 dialog 入场：表面只做几何/阴影，子级与伪元素各自 opacity", () => {
  const panel = buildShadowedGlassPanel();
  const specs = animationSpecsFor(panel, "dialog", "in", true, {
    computedStyle: pseudoGlassComputedStyle(),
    geometry: DIALOG_GEOMETRY,
  });

  assert.equal(specs.length, 4, "表面几何 + 2 个子级 + 1 个伪元素");
  assert.equal(specs[0].element, panel);
  assert.equal(specs[0].pseudoElement, undefined);
  assert.deepEqual(specs[0].keyframes, [
    {
      transformOrigin: "20px 0px",
      scale: "0.98",
      boxShadow: "none",
    },
    { transformOrigin: "20px 0px", scale: "1", boxShadow: GLASS_SHADOW },
  ]);
  for (const frame of specs[0].keyframes) {
    assert.equal("opacity" in frame, false, "伪元素玻璃表面不得有 opacity 帧（否则成为 backdrop-root）");
  }

  const [header, body] = Array.from(panel.children);
  assert.deepEqual(specs[1], { element: header, keyframes: [{ opacity: 0 }, { opacity: 1 }] });
  assert.deepEqual(specs[2], { element: body, keyframes: [{ opacity: 0 }, { opacity: 1 }] });
  assert.deepEqual(specs[3], {
    element: panel,
    pseudoElement: "::before",
    keyframes: [{ opacity: 0 }, { opacity: 1 }],
  });
});

test("伪元素玻璃 dialog 退场：几何/阴影镜像，子级与伪元素淡出", () => {
  const panel = buildShadowedGlassPanel();
  const specs = animationSpecsFor(panel, "dialog", "out", true, {
    computedStyle: pseudoGlassComputedStyle(),
    geometry: DIALOG_GEOMETRY,
  });

  assert.deepEqual(specs[0].keyframes, [
    { transformOrigin: "20px 0px", scale: "1", boxShadow: GLASS_SHADOW },
    {
      transformOrigin: "20px 0px",
      scale: "0.98",
      boxShadow: "none",
    },
  ]);
  assert.deepEqual(specs[3].keyframes, [{ opacity: 1 }, { opacity: 0 }]);
  assert.equal(specs[3].pseudoElement, "::before");
});

test("伪元素玻璃：geometry 为空时不出表面几何帧，只保留子级与伪元素淡入", () => {
  const panel = buildShadowedGlassPanel();
  const specs = animationSpecsFor(panel, "dialog", "in", true, {
    computedStyle: pseudoGlassComputedStyle(),
  });
  assert.equal(specs.length, 3, "2 个子级 + 1 个伪元素");
  assert.equal(specs.some((spec) => spec.element === panel && spec.pseudoElement === undefined), false);
  assert.equal(specs[2].pseudoElement, "::before");
});

test("伪元素玻璃：::after 同样可被识别，伪元素自然 opacity 非 1 时回到计算值", () => {
  const panel = buildGlassPanel();
  document.body.append(panel);

  const afterSpecs = animationSpecsFor(panel, "dialog", "in", true, {
    computedStyle: pseudoGlassComputedStyle({ pseudo: "::after" }),
    geometry: DIALOG_GEOMETRY,
  });
  const afterSpec = afterSpecs.find((spec) => spec.pseudoElement !== undefined);
  assert.equal(afterSpec.pseudoElement, "::after");

  const halfSpecs = animationSpecsFor(panel, "dialog", "out", true, {
    computedStyle: pseudoGlassComputedStyle({ opacity: "0.5" }),
    geometry: DIALOG_GEOMETRY,
  });
  const halfSpec = halfSpecs.find((spec) => spec.pseudoElement !== undefined);
  assert.deepEqual(halfSpec.keyframes, [{ opacity: 0.5 }, { opacity: 0 }]);

  const inHalfSpecs = animationSpecsFor(panel, "dialog", "in", true, {
    computedStyle: pseudoGlassComputedStyle({ opacity: "0.5" }),
    geometry: DIALOG_GEOMETRY,
  });
  assert.deepEqual(
    inHalfSpecs.find((spec) => spec.pseudoElement !== undefined).keyframes,
    [{ opacity: 0 }, { opacity: 0.5 }],
  );
});

test("伪元素玻璃：表面自身带 backdrop-filter 时维持整体 opacity 帧（自身动画安全）", () => {
  const { overlay, panel } = buildSettingsOverlay();
  document.body.append(overlay);
  const selfGlassStyle = (element) => ({
    backdropFilter: "blur(40px) saturate(1.5)",
    opacity: "1",
    boxShadow: "none",
    content: "none",
    getPropertyValue: () => "",
  });

  const specs = animationSpecsFor(panel, "dialog", "in", true, {
    computedStyle: selfGlassStyle,
    geometry: DIALOG_GEOMETRY,
  });
  assert.deepEqual(specs, [
    {
      element: panel,
      keyframes: [
        { opacity: 0, transformOrigin: "20px 0px", scale: "0.98" },
        { opacity: 1, transformOrigin: "20px 0px", scale: "1" },
      ],
    },
  ]);
});

test("伪元素玻璃：无直接元素子级时仍有几何 + 伪元素两条规格", () => {
  const panel = document.createElement("div");
  panel.setAttribute("role", "dialog");
  document.body.append(panel);

  const specs = animationSpecsFor(panel, "dialog", "in", true, {
    computedStyle: pseudoGlassComputedStyle(),
    geometry: DIALOG_GEOMETRY,
  });
  assert.equal(specs.length, 2);
  assert.deepEqual(specs[0], {
    element: panel,
    keyframes: [
      { transformOrigin: "20px 0px", scale: "0.98" },
      { transformOrigin: "20px 0px", scale: "1" },
    ],
  });
  assert.equal(specs[1].pseudoElement, "::before");
});

test("伪元素玻璃：independentTransforms=false 时降级为子级 + 伪元素淡入（无表面规格）", () => {
  const panel = buildGlassPanel();
  document.body.append(panel);

  const specs = animationSpecsFor(panel, "dialog", "in", false, {
    computedStyle: pseudoGlassComputedStyle(),
    geometry: DIALOG_GEOMETRY,
  });
  assert.equal(specs.some((spec) => spec.element === panel && spec.pseudoElement === undefined), false);
  assert.equal(specs.length, 3, "2 个子级 + 1 个伪元素");
  assert.equal(specs[2].pseudoElement, "::before");
});

// ---------------------------------------------------------------------------
// v1.1.0 可调配参数：options.timing 覆盖缩放 / 透明度起点
// ---------------------------------------------------------------------------

test("animationSpecsFor：options.timing 覆盖 menu 缩放与子级透明度起点", () => {
  const menu = buildMenu();
  document.body.append(menu);

  const specs = animationSpecsFor(menu, "menu", "in", true, {
    geometry: MENU_GEOMETRY,
    timing: { scaleFrom: 0.9, opacityFrom: 0.3 },
  });
  assert.deepEqual(specs[0].keyframes, [
    { transformOrigin: "10px 0px", scale: "0.9" },
    { transformOrigin: "10px 0px", scale: "1" },
  ]);
  // 子级自然 opacity 为 1：透明度起点即 0.3。
  assert.deepEqual(specs[1].keyframes, [{ opacity: 0.3 }, { opacity: 1 }]);
  assert.deepEqual(specs[2].keyframes, [{ opacity: 0.3 }, { opacity: 1 }]);

  const outSpecs = animationSpecsFor(menu, "menu", "out", true, {
    geometry: MENU_GEOMETRY,
    timing: { scaleFrom: 0.9, opacityFrom: 0.3 },
  });
  assert.deepEqual(outSpecs[0].keyframes, [
    { transformOrigin: "10px 0px", scale: "1" },
    { transformOrigin: "10px 0px", scale: "0.9" },
  ]);
  // 退场透明度终点恒为 0，不取 opacityFrom。
  assert.deepEqual(outSpecs[1].keyframes, [{ opacity: 1 }, { opacity: 0 }]);
});

test("animationSpecsFor：options.timing 覆盖 dialog 入场透明度起点，退场终点恒为 0", () => {
  const { overlay, panel } = buildSettingsOverlay();
  document.body.append(overlay);

  assert.deepEqual(
    animationSpecsFor(panel, "dialog", "in", true, {
      geometry: DIALOG_GEOMETRY,
      timing: { scaleFrom: 1, opacityFrom: 0.25 },
    }),
    [
      {
        element: panel,
        keyframes: [
          { opacity: 0.25, transformOrigin: "20px 0px" },
          { opacity: 1, transformOrigin: "20px 0px" },
        ],
      },
    ],
  );
  assert.deepEqual(
    animationSpecsFor(panel, "dialog", "out", true, {
      timing: { scaleFrom: 1, opacityFrom: 0.25 },
    }),
    [{ element: panel, keyframes: [{ opacity: 1 }, { opacity: 0 }] }],
  );
});

test("animationSpecsFor：遮罩显式 timing 缩放仍生效（分表面覆盖）", () => {
  const { overlay, mask } = buildSettingsOverlay();
  document.body.append(overlay);

  const specs = animationSpecsFor(mask, "mask", "in", true, {
    geometry: MASK_GEOMETRY,
    timing: { scaleFrom: 0.96, opacityFrom: 0 },
  });
  assert.deepEqual(specs[0].keyframes, [
    { opacity: 0, transformOrigin: "0px 0px", scale: "0.96" },
    { opacity: 1, transformOrigin: "0px 0px", scale: "1" },
  ]);
});

test("animationSpecsFor：无直接元素子级时表面透明度起点跟随 timing", () => {
  const menu = document.createElement("div");
  menu.setAttribute("role", "menu");
  document.body.append(menu);

  const specs = animationSpecsFor(menu, "menu", "in", true, {
    geometry: MENU_GEOMETRY,
    timing: { scaleFrom: 0.98, opacityFrom: 0.4 },
  });
  assert.deepEqual(specs[0].keyframes, [
    { transformOrigin: "10px 0px", scale: "0.98", opacity: 0.4 },
    { transformOrigin: "10px 0px", scale: "1", opacity: 1 },
  ]);

  const outSpecs = animationSpecsFor(menu, "menu", "out", true, {
    timing: { scaleFrom: 0.98, opacityFrom: 0.4 },
  });
  // 退场透明度终点恒为 0，不取 opacityFrom。
  assert.deepEqual(outSpecs[0].keyframes, [{ opacity: 1 }, { opacity: 0 }]);
});

test("animationSpecsFor：timing 缺字段时逐项回退 SURFACE_DEFS", () => {
  const menu = buildMenu();
  document.body.append(menu);
  const specs = animationSpecsFor(menu, "menu", "in", true, {
    geometry: MENU_GEOMETRY,
    timing: { opacityFrom: 0.3 },
  });
  assert.equal(specs[0].keyframes[0].scale, "0.98", "缺失的 scaleFrom 回退内置默认");
  assert.deepEqual(specs[1].keyframes, [{ opacity: 0.3 }, { opacity: 1 }]);
});

test("fadeKeyframesFor：opacityFrom 作为自然值的比例（缺省 0）", () => {
  assert.deepEqual(fadeKeyframesFor("in", 1, 0.3), [{ opacity: 0.3 }, { opacity: 1 }]);
  // 'out' 忽略起点比例：退场终点恒为 0。
  assert.deepEqual(fadeKeyframesFor("out", 1, 0.3), [{ opacity: 1 }, { opacity: 0 }]);
  assert.deepEqual(fadeKeyframesFor("in", 0.5, 0.4), [{ opacity: 0.2 }, { opacity: 0.5 }]);
  assert.deepEqual(fadeKeyframesFor("in", 0.5), [{ opacity: 0 }, { opacity: 0.5 }]);
  // 非有限 / 越界的起点比例按 0 或 1 收敛。
  assert.deepEqual(fadeKeyframesFor("in", 1, NaN), [{ opacity: 0 }, { opacity: 1 }]);
  assert.deepEqual(fadeKeyframesFor("in", 1, -1), [{ opacity: 0 }, { opacity: 1 }]);
  assert.deepEqual(fadeKeyframesFor("in", 1, 2), [{ opacity: 1 }, { opacity: 1 }]);
});

// ---------------------------------------------------------------------------
// v2.1.0 开合模糊：timing.blurPx 挂到子级 fade 帧，表面几何帧不带 filter
// ---------------------------------------------------------------------------

const BLUR_MENU_TIMING = { scaleFrom: 0.98, opacityFrom: 0, blurPx: 8 };

// 「任何帧都不含 filter 键」：只看键是否存在，不受 filter 值影响。
function assertNoFilter(specs, label) {
  for (const spec of specs) {
    for (const frame of spec.keyframes) {
      assert.equal("filter" in frame, false, label + "：帧不得含 filter 键");
    }
  }
}

test("animationSpecsFor(menu)：timing.blurPx>0 时表面几何帧无 filter，子级帧带 filter", () => {
  const menu = buildMenu();
  document.body.append(menu);

  const specs = animationSpecsFor(menu, "menu", "in", true, {
    geometry: MENU_GEOMETRY,
    timing: BLUR_MENU_TIMING,
  });
  assert.equal(specs.length, 3);

  assert.deepEqual(specs[0].keyframes, [
    { transformOrigin: "10px 0px", scale: "0.98" },
    { transformOrigin: "10px 0px", scale: "1" },
  ]);
  for (const frame of specs[0].keyframes) {
    assert.equal("filter" in frame, false, "表面几何帧不得带 filter（会成为 backdrop-root）");
  }

  const [material, content] = Array.from(menu.children);
  assert.equal(specs[1].element, material);
  assert.equal(specs[2].element, content);
  for (const spec of [specs[1], specs[2]]) {
    assert.deepEqual(spec.keyframes, [
      { opacity: 0, filter: "blur(8px)" },
      { opacity: 1, filter: "blur(0px)" },
    ]);
  }
});

test("animationSpecsFor(menu)：退场子级帧镜像为 blur(0px) → blur(8px)", () => {
  const menu = buildMenu();
  document.body.append(menu);

  const specs = animationSpecsFor(menu, "menu", "out", true, {
    geometry: MENU_GEOMETRY,
    timing: BLUR_MENU_TIMING,
  });
  assert.deepEqual(specs[0].keyframes, [
    { transformOrigin: "10px 0px", scale: "1" },
    { transformOrigin: "10px 0px", scale: "0.98" },
  ]);
  for (const frame of specs[0].keyframes) {
    assert.equal("filter" in frame, false);
  }
  for (const spec of [specs[1], specs[2]]) {
    assert.deepEqual(spec.keyframes, [
      { opacity: 1, filter: "blur(0px)" },
      { opacity: 0, filter: "blur(8px)" },
    ]);
  }
});

test("animationSpecsFor(menu)：blurPx 为 0 / 缺失 / NaN / 负数时任何帧都不含 filter", () => {
  const invalidTimings = [
    { scaleFrom: 0.98, opacityFrom: 0, blurPx: 0 },
    { scaleFrom: 0.98, opacityFrom: 0 },
    { scaleFrom: 0.98, opacityFrom: 0, blurPx: NaN },
    { scaleFrom: 0.98, opacityFrom: 0, blurPx: -4 },
  ];
  for (const timing of invalidTimings) {
    const menu = buildMenu();
    document.body.append(menu);
    for (const direction of ["in", "out"]) {
      assertNoFilter(
        animationSpecsFor(menu, "menu", direction, true, { geometry: MENU_GEOMETRY, timing }),
        "menu " + direction + " blurPx=" + String(timing.blurPx),
      );
    }
    menu.remove();
  }
});

test("animationSpecsFor：无直接元素子级时回退帧同样带 filter（几何并入 / 纯 opacity 两条）", () => {
  const menu = document.createElement("div");
  menu.setAttribute("role", "menu");
  document.body.append(menu);

  const withGeometry = animationSpecsFor(menu, "menu", "in", true, {
    geometry: MENU_GEOMETRY,
    timing: BLUR_MENU_TIMING,
  });
  assert.equal(withGeometry.length, 1);
  assert.equal(withGeometry[0].element, menu);
  assert.deepEqual(withGeometry[0].keyframes, [
    { transformOrigin: "10px 0px", scale: "0.98", opacity: 0, filter: "blur(8px)" },
    { transformOrigin: "10px 0px", scale: "1", opacity: 1, filter: "blur(0px)" },
  ]);

  // 无几何帧（independentTransforms=false）：纯 opacity 帧同样带 filter。
  const degradedIn = animationSpecsFor(menu, "menu", "in", false, { timing: BLUR_MENU_TIMING });
  assert.deepEqual(degradedIn[0].keyframes, [
    { opacity: 0, filter: "blur(8px)" },
    { opacity: 1, filter: "blur(0px)" },
  ]);
  const degradedOut = animationSpecsFor(menu, "menu", "out", false, { timing: BLUR_MENU_TIMING });
  assert.deepEqual(degradedOut[0].keyframes, [
    { opacity: 1, filter: "blur(0px)" },
    { opacity: 0, filter: "blur(8px)" },
  ]);
});

test("animationSpecsFor(dialog/mask)：传 blurPx 也不产生任何 filter 帧", () => {
  const { overlay, mask, panel } = buildSettingsOverlay();
  document.body.append(overlay);

  const blurTiming = { scaleFrom: 0.98, opacityFrom: 0, blurPx: 8 };
  // 有几何：整体 opacity + 几何一条。
  assert.deepEqual(animationSpecsFor(panel, "dialog", "in", true, {
    geometry: DIALOG_GEOMETRY,
    timing: blurTiming,
  }), [
    {
      element: panel,
      keyframes: [
        { opacity: 0, transformOrigin: "20px 0px", scale: "0.98" },
        { opacity: 1, transformOrigin: "20px 0px", scale: "1" },
      ],
    },
  ]);
  // 无几何：纯 opacity 一条。
  assert.deepEqual(animationSpecsFor(panel, "dialog", "in", true, { timing: blurTiming }), [
    { element: panel, keyframes: [{ opacity: 0 }, { opacity: 1 }] },
  ]);

  assertNoFilter(
    animationSpecsFor(panel, "dialog", "in", true, { geometry: DIALOG_GEOMETRY, timing: blurTiming }),
    "dialog in",
  );
  assertNoFilter(
    animationSpecsFor(panel, "dialog", "out", true, { geometry: DIALOG_GEOMETRY, timing: blurTiming }),
    "dialog out",
  );
  assertNoFilter(animationSpecsFor(mask, "mask", "in", true, { timing: blurTiming }), "mask in");
  assertNoFilter(
    animationSpecsFor(mask, "mask", "out", true, { geometry: MASK_GEOMETRY, timing: blurTiming }),
    "mask out",
  );
});

test("animationSpecsFor(伪元素玻璃)：传 blurPx 时子级与伪元素帧都不含 filter", () => {
  const panel = buildGlassPanel();
  document.body.append(panel);

  for (const direction of ["in", "out"]) {
    const specs = animationSpecsFor(panel, "dialog", direction, true, {
      computedStyle: pseudoGlassComputedStyle(),
      geometry: DIALOG_GEOMETRY,
      timing: { scaleFrom: 0.98, opacityFrom: 0, blurPx: 8 },
    });
    const pseudoSpec = specs.find((spec) => spec.pseudoElement !== undefined);
    assert.ok(pseudoSpec, "伪元素玻璃应有伪元素规格");
    assertNoFilter(specs, "伪元素玻璃 " + direction);
  }
});

test("animationSpecsFor(menu)：子级自然 opacity 0.5 时 filter 与 opacity 同时存在", () => {
  const menu = buildMenu();
  const [material] = Array.from(menu.children);
  material.style.opacity = "0.5";
  document.body.append(menu);
  assert.equal(computedStyle(material).opacity, "0.5");

  const inSpecs = animationSpecsFor(menu, "menu", "in", true, {
    geometry: MENU_GEOMETRY,
    timing: BLUR_MENU_TIMING,
  });
  const inMaterial = inSpecs.find((spec) => spec.element === material);
  assert.deepEqual(inMaterial.keyframes, [
    { opacity: 0, filter: "blur(8px)" },
    { opacity: 0.5, filter: "blur(0px)" },
  ]);
  assert.equal(inMaterial.keyframes[1].opacity, 0.5, "淡入终点仍是子级自然透明度");

  const outSpecs = animationSpecsFor(menu, "menu", "out", true, {
    geometry: MENU_GEOMETRY,
    timing: BLUR_MENU_TIMING,
  });
  const outMaterial = outSpecs.find((spec) => spec.element === material);
  assert.deepEqual(outMaterial.keyframes, [
    { opacity: 0.5, filter: "blur(0px)" },
    { opacity: 0, filter: "blur(8px)" },
  ]);
});

test("fadeKeyframesFor：第 4 参 blurPx 生效，双向镜像；缺省 / 非正 / 非有限不写 filter", () => {
  assert.deepEqual(fadeKeyframesFor("in", 1, 0, 8), [
    { opacity: 0, filter: "blur(8px)" },
    { opacity: 1, filter: "blur(0px)" },
  ]);
  assert.deepEqual(fadeKeyframesFor("out", 1, 0, 8), [
    { opacity: 1, filter: "blur(0px)" },
    { opacity: 0, filter: "blur(8px)" },
  ]);
  // 自然透明度非 1 时只影响 opacity，filter 仍按方向挂。
  assert.deepEqual(fadeKeyframesFor("in", 0.5, 0, 8), [
    { opacity: 0, filter: "blur(8px)" },
    { opacity: 0.5, filter: "blur(0px)" },
  ]);

  for (const blurPx of [undefined, 0, -4, NaN]) {
    for (const direction of ["in", "out"]) {
      const frames = fadeKeyframesFor(direction, 1, 0, blurPx);
      for (const frame of frames) {
        assert.equal("filter" in frame, false, "blurPx=" + String(blurPx) + " 不得写 filter");
      }
    }
  }
});
