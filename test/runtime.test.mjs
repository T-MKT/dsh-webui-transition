/**
 * test/runtime.test.mjs — createTransitionRuntime 单测（§5.5 + v0.3.0 §3.4）。
 *
 * 依据：.plan/v0.2.0/plan-b-rewrite.md §3.7（模块设计）、§4（冻结签名）、§5.5（runtime 测试要点）；
 * .agents/plan/v0.3.0/origin-aware-and-settings.md §3.4（origin 接线与回退）；
 * .agents/plan/v2.1.0/blur.md §3.2.3（菜单模糊半径的端到端透传）；
 * .agents/plan/v2/v2.1.2/dialog.md §3.3.1（dialog 按形态取原点、标记机制改测 opt-in）。
 *
 * 装配方式：
 * - jsdom / token / fake animate / fake matchMedia / 可控 rAF 全部来自 test/helpers/env.mjs；
 * - 依赖真实 tracker / gate / frames / origin，只注入可控 requestFrame / cancelFrame /
 *   matchMedia / computedStyle / origin / fallbackMode，不依赖真实帧与定时器；
 * - jsdom 的 getBoundingClientRect 返回全 0，测试用 stubRect 给表面与触发源注入矩形。
 */

import { after, afterEach, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  animateCalls,
  buildGlassPanel,
  buildMenu,
  buildSettingsOverlay,
  computedStyle,
  createFrameScheduler,
  createMatchMediaMock,
  disposeEnvironment,
  document,
  fakeAnimations,
  flushAllFrames,
  nextTask,
  pseudoGlassComputedStyle,
  resetAnimationLog,
  resetEnvironment,
  settleAnimations,
  window,
} from "./helpers/env.mjs";
import { createGate } from "../src/gate.js";
import { ORIGIN_MARKER_ATTRIBUTE, ORIGIN_MARKER_CENTER } from "../src/marker.js";
import { createPolicy } from "../src/policy.js";
import { createTransitionRuntime } from "../src/runtime.js";
import { createSurfaceTracker } from "../src/tracker.js";

// ---------------------------------------------------------------------------
// 矩形 / fake origin 装配
// ---------------------------------------------------------------------------

const MENU_RECT = { left: 100, top: 100, width: 200, height: 100 };
// 触发源在菜单正上方：origin=(100,0)。
const MENU_SOURCE = { kind: "element", rect: { left: 150, top: 60, width: 100, height: 30 } };
const MENU_ORIGIN = "100px 0px";

const DIALOG_RECT = { left: 100, top: 100, width: 400, height: 300 };
// 触发源在对话框正上方：origin=(200,0)。
const DIALOG_SOURCE = { kind: "element", rect: { left: 250, top: 60, width: 100, height: 30 } };
const DIALOG_ORIGIN = "200px 0px";

function stubRect(element, rect) {
  element.getBoundingClientRect = () => ({
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    x: rect.left,
    y: rect.top,
  });
  return element;
}

function createFakeOrigin(options = {}) {
  const state = {
    source: options.source === undefined ? null : options.source,
    point: options.point === undefined ? null : options.point,
    resolveCalls: 0,
    pointCalls: 0,
  };
  return {
    state,
    resolve() {
      state.resolveCalls += 1;
      return state.source;
    },
    lastPointerPoint() {
      state.pointCalls += 1;
      return state.point;
    },
  };
}

// ---------------------------------------------------------------------------
// 装配 / 清理
// ---------------------------------------------------------------------------

const activeHarnesses = [];

/**
 * 装配一个 runtime：真实 policy / tracker / gate / origin，注入可控帧调度器与 matchMedia 桩。
 */
function createHarness(overrides = {}) {
  const scheduler = createFrameScheduler();
  const media = createMatchMediaMock(false);
  const style = typeof overrides.computedStyle === "function" ? overrides.computedStyle : computedStyle;
  const policy = createPolicy({
    matchMedia: media.matchMedia,
    computedStyle: style,
    settings: overrides.settings,
  });
  const tracker = createSurfaceTracker();
  const gate = createGate({ computedStyle: style });
  const origin = overrides.origin === undefined ? createFakeOrigin() : overrides.origin;
  const fallbackMode =
    typeof overrides.fallbackMode === "function" ? overrides.fallbackMode : () => "fade";
  const runtime = createTransitionRuntime({
    root: document,
    policy,
    tracker,
    gate,
    computedStyle: style,
    animator: overrides.animator,
    requestFrame: scheduler.requestFrame,
    cancelFrame: scheduler.cancelFrame,
    origin,
    fallbackMode,
  });
  const harness = {
    scheduler,
    media,
    policy,
    tracker,
    gate,
    runtime,
    origin,
    stop: runtime.start(),
    disposed: false,
  };
  activeHarnesses.push(harness);
  return harness;
}

function disposeHarness(harness) {
  if (harness.disposed) return;
  harness.disposed = true;
  harness.runtime.dispose();
}

function normalizeEasing(value) {
  return String(value ?? "").replace(/\s+/g, "");
}

function elementChildren(element) {
  return Array.from(element.childNodes).filter((node) => node.nodeType === 1);
}

beforeEach(() => {
  resetEnvironment();
});

afterEach(async () => {
  for (const harness of activeHarnesses.splice(0).reverse()) {
    try {
      disposeHarness(harness);
    } catch (error) {
      // dispose 的异常不影响其它用例的环境复位
    }
  }
  await settleAnimations();
  resetAnimationLog();
});

after(() => {
  disposeEnvironment();
});

// ---------------------------------------------------------------------------
// §5.5 初始扫描 / mount 动画 / fill 释放
// ---------------------------------------------------------------------------

describe("runtime：观察与入场", () => {
  test("初始扫描：start() 前已存在的 menu 不播入场，新增 menu 播入场", async () => {
    const existing = buildMenu();
    stubRect(existing, MENU_RECT);
    document.body.appendChild(existing);

    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    assert.equal(animateCalls.length, 0, "启动前已存在的表面不应播入场");

    const added = buildMenu();
    stubRect(added, MENU_RECT);
    document.body.appendChild(added);
    await nextTask();
    flushAllFrames(harness.scheduler);

    assert.equal(
      animateCalls.filter((call) => call.element === existing).length,
      0,
      "基线表面永远不播入场",
    );
    assert.ok(
      animateCalls.some((call) => call.element === added),
      "启动后新增的 menu 应播入场",
    );
  });

  test("mount 动画：表面原点几何 + 直接子级 opacity，duration/easing/fill 来自 policy", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    document.body.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const timing = harness.policy.timing("menu");
    assert.ok(timing.durationMs > 0, "测试环境应解析出正时长");

    const surfaceCalls = animateCalls.filter((call) => call.element === menu);
    assert.equal(surfaceCalls.length, 1, "menu 表面只产生一条几何动画");
    const surfaceCall = surfaceCalls[0];
    assert.equal(surfaceCall.options.duration, timing.durationMs, "duration 来自 policy.timing");
    assert.equal(
      normalizeEasing(surfaceCall.options.easing),
      normalizeEasing(timing.easing),
      "easing 来自 policy.timing",
    );
    assert.equal(surfaceCall.options.fill, "both", "动画期间用 fill:both 维持首尾帧");

    // 原点感知：transform-origin 落在触发源最近边。
    assert.equal(surfaceCall.keyframes[0].transformOrigin, MENU_ORIGIN, "transform-origin 来自触发源");
    assert.equal(Number(surfaceCall.keyframes[0].scale), 0.98, "表面从 .98 放大");
    for (const frame of surfaceCall.keyframes) {
      assert.equal(frame.opacity, undefined, "menu 表面不写 opacity（透明度下沉到子级）");
    }

    const children = elementChildren(menu);
    const childCalls = animateCalls.filter((call) => children.includes(call.element));
    assert.equal(childCalls.length, children.length, "每个直接元素子级各一条 opacity 动画");
    for (const call of childCalls) {
      assert.equal(Number(call.keyframes[0].opacity), 0, "子级从透明开始");
      assert.equal(Number(call.keyframes[call.keyframes.length - 1].opacity), 1, "子级回到自然值");
      assert.equal(call.options.duration, timing.durationMs, "子级与表面共用 timing");
      assert.equal(call.options.fill, "both", "子级同样 fill:both");
    }
  });

  test("入场动画 settle 后 cancel 释放 fill（避免长期充当 backdrop-root）", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    document.body.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const animatedElements = [menu, ...elementChildren(menu)];
    const animations = fakeAnimations.filter((animation) => animatedElements.includes(animation.element));
    assert.equal(animations.length, animatedElements.length, "表面与子级各一条动画");
    assert.equal(menu.getAnimations().length, 1, "动画进行中可观测到填充态动画");

    await settleAnimations();

    for (const animation of animations) {
      assert.equal(animation.playState, "idle", "settle 后动画应回到 idle");
      assert.equal(animation.cancelled, true, "settle 后应 cancel 释放填充态");
    }
    assert.deepEqual(menu.getAnimations(), [], "不残留 fill:both 动画");
  });
});

// ---------------------------------------------------------------------------
// §5.5 去重修正
// ---------------------------------------------------------------------------

describe("runtime：去重与门卫重试", () => {
  test("门卫拒绝后重试不被去重抑制：不可见 mount 被拒，恢复可见后仍能播入场", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    menu.style.display = "none";
    document.body.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);
    assert.equal(animateCalls.length, 0, "display:none 时门卫应拒绝 mount 动画");

    // 恢复可见。style 不在 OBSERVED_ATTRIBUTES 内，直接由 tracker 生成 visibility intent。
    menu.style.display = "";
    const intents = harness.tracker.classifyAttributes(menu);
    assert.ok(
      intents.some(
        (intent) =>
          intent.element === menu && intent.trigger === "visibility" && intent.state === "visible",
      ),
      "tracker 应从 hidden → visible 发出入场意图",
    );
    for (const intent of intents) harness.runtime.enqueue(intent);
    flushAllFrames(harness.scheduler);

    assert.ok(
      animateCalls.some((call) => call.element === menu),
      "门卫拒绝不写 lastApplied，重试应能正常播入场",
    );
  });

  test("同帧去重：同一帧重复 enqueue 同一 intent 只产生一组动画", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    document.body.appendChild(menu);
    // 等观察器把 mount intent 入队（帧尚未 flush）。
    await nextTask();

    const intent = { element: menu, kind: "menu", trigger: "mount", state: "mounted" };
    harness.runtime.enqueue(intent);
    harness.runtime.enqueue({ ...intent });
    harness.runtime.enqueue({ ...intent });
    flushAllFrames(harness.scheduler);

    assert.equal(
      animateCalls.filter((call) => call.element === menu).length,
      1,
      "同一帧同元素同 kind 只 animate 一次",
    );
    assert.equal(animateCalls.length, 1 + elementChildren(menu).length, "只产生一组表面 + 子级动画");

    // flush 后 lastApplied 生效：后续重复意图不再播动画。
    harness.runtime.enqueue({ ...intent });
    flushAllFrames(harness.scheduler);
    assert.equal(
      animateCalls.filter((call) => call.element === menu).length,
      1,
      "lastApplied 应抑制已成功播放的同一意图",
    );
  });
});

// ---------------------------------------------------------------------------
// §5.5 reduced-motion 热切换
// ---------------------------------------------------------------------------

describe("runtime：reduced-motion 热切换", () => {
  test("动画在播时媒体查询变 true：在播动画被 cancel、退场幽灵被移除", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    stage.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);

    // 入场动画保持运行，再移除菜单以产生退场幽灵与退场动画。
    menu.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "移除菜单应产生退场幽灵");
    const runningBefore = fakeAnimations.filter((animation) => animation.playState === "running");
    assert.ok(runningBefore.length > 0, "切换前应存在在播动画（入场 + 退场）");

    harness.media.setMatches(true);

    assert.equal(
      document.querySelectorAll("[data-dsh-transition-ghost]").length,
      0,
      "reduced === true 时立即移除全部幽灵",
    );
    for (const animation of runningBefore) {
      assert.equal(animation.playState, "idle", "在播动画应被 cancel");
    }

    // reduced === false 不动作：后续动画自动恢复。
    harness.media.setMatches(false);
    resetAnimationLog();
    const next = buildMenu();
    stubRect(next, MENU_RECT);
    document.body.appendChild(next);
    await nextTask();
    flushAllFrames(harness.scheduler);
    assert.ok(
      animateCalls.some((call) => call.element === next),
      "关闭减少动态效果后新表面应恢复动画",
    );
  });
});

// ---------------------------------------------------------------------------
// §5.5 退场幽灵
// ---------------------------------------------------------------------------

describe("runtime：退场幽灵", () => {
  test("移除 menu 产生幽灵：克隆、退场动画、settle 后移除，且保留 backdrop-filter", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    menu.id = "runtime-menu";
    menu.style.boxShadow = "0 8px 24px rgba(0, 0, 0, 0.2)";
    const material = menu.querySelector(".material");
    material.id = "runtime-material";
    material.style.setProperty("backdrop-filter", "blur(24px)");
    stage.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations(); // 先结清入场动画
    resetAnimationLog();

    const naturalShadow = computedStyle(menu).boxShadow;
    menu.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "退场应插入幽灵副本");
    assert.equal(ghost.parentElement, stage, "幽灵插回原位置（原父节点）");
    assert.equal(ghost.getAttribute("aria-hidden"), "true", "幽灵应 aria-hidden");
    assert.ok(ghost.hasAttribute("inert"), "幽灵应 inert");
    assert.equal(ghost.style.pointerEvents, "none", "幽灵应 pointer-events:none");
    assert.equal(ghost.style.animation, "none", "幽灵禁用宿主 CSS animation");
    assert.equal(ghost.style.transition, "none", "幽灵禁用宿主 CSS transition");
    assert.equal(ghost.hasAttribute("id"), false, "幽灵根不应带 id（避免重复 id）");

    const ghostMaterial = ghost.querySelector(".material");
    assert.ok(ghostMaterial, "克隆应保留子级结构");
    assert.equal(ghostMaterial.hasAttribute("id"), false, "幽灵子级也不应带 id");
    assert.equal(
      ghostMaterial.style.getPropertyValue("backdrop-filter"),
      "blur(24px)",
      "幽灵不得剥离 backdrop-filter（退场期间仍需采样背景）",
    );

    const surfaceCall = animateCalls.find((call) => call.element === ghost);
    assert.ok(surfaceCall, "幽灵根应播表面退场动画");
    for (const frame of surfaceCall.keyframes) {
      assert.equal(frame.opacity, undefined, "menu 幽灵根同样不写 opacity");
    }
    // 退场复用入场缓存的 origin 几何（镜像）。
    assert.equal(surfaceCall.keyframes[0].transformOrigin, MENU_ORIGIN, "幽灵复用入场 origin");
    assert.equal(surfaceCall.keyframes[0].boxShadow, naturalShadow, "阴影从计算值开始淡出");

    const ghostChildren = elementChildren(ghost);
    const childCalls = animateCalls.filter((call) => ghostChildren.includes(call.element));
    assert.equal(childCalls.length, ghostChildren.length, "每个幽灵子级各一条淡出");
    for (const call of childCalls) {
      assert.equal(Number(call.keyframes[0].opacity), 1, "子级从自然值开始");
      assert.equal(Number(call.keyframes[call.keyframes.length - 1].opacity), 0, "子级淡出到 0");
    }

    await settleAnimations();
    assert.equal(
      document.querySelectorAll("[data-dsh-transition-ghost]").length,
      0,
      "全部动画 settle 后幽灵应被移除",
    );
  });

  test("固定定位表面退场幽灵冻结几何：按打开时的矩形钉住视口坐标", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const menu = buildMenu();
    menu.style.position = "fixed";
    stubRect(menu, MENU_RECT);
    stage.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations();

    menu.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "应产生退场幽灵");
    assert.equal(ghost.style.position, "fixed", "幽灵保持 fixed 定位");
    assert.equal(ghost.style.left, "100px", "left 用缓存矩形钉住");
    assert.equal(ghost.style.top, "100px", "top 用缓存矩形钉住");
    assert.equal(ghost.style.width, "200px", "宽度冻结");
    assert.equal(ghost.style.height, "100px", "高度冻结");
    assert.equal(ghost.style.right, "auto", "right 不参与定位");
    assert.equal(ghost.style.bottom, "auto", "bottom 不参与定位");
    assert.equal(ghost.style.boxSizing, "border-box", "矩形按 border-box 落位");
  });

  test("关闭前的指针事件刷新几何：幽灵使用最新矩形", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const menu = buildMenu();
    menu.style.position = "fixed";
    stubRect(menu, MENU_RECT);
    stage.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations();

    stubRect(menu, { left: 300, top: 40, width: 180, height: 90 });
    window.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
    menu.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "应产生退场幽灵");
    assert.equal(ghost.style.left, "300px", "关闭前指针事件应刷新 left");
    assert.equal(ghost.style.top, "40px", "关闭前指针事件应刷新 top");
    assert.equal(ghost.style.width, "180px", "关闭前指针事件应刷新宽度");
    assert.equal(ghost.style.height, "90px", "关闭前指针事件应刷新高度");
  });

  test("search 菜单：role=menu 在卡内层时按祖先 portal 卡冻结", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const surface = document.createElement("div");
    surface.style.position = "fixed";
    stubRect(surface, MENU_RECT);
    const rows = document.createElement("div");
    rows.setAttribute("role", "menu");
    surface.appendChild(rows);
    stage.appendChild(surface);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations();

    surface.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "应产生退场幽灵");
    assert.equal(ghost.style.left, "100px", "祖先卡 left 被冻结");
    assert.equal(ghost.style.top, "100px", "祖先卡 top 被冻结");
    assert.equal(ghost.style.width, "200px", "祖先卡宽度被冻结");
    assert.equal(ghost.style.height, "100px", "祖先卡高度被冻结");
  });

  test("非 fixed 表面不冻结几何：克隆保持宿主布局", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    stage.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations();

    menu.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "应产生退场幽灵");
    assert.equal(ghost.style.left, "", "非 fixed 表面不写 left");
    assert.equal(ghost.style.top, "", "非 fixed 表面不写 top");
    assert.equal(ghost.style.width, "", "非 fixed 表面不写 width");
    assert.equal(ghost.style.height, "", "非 fixed 表面不写 height");
  });
});

// ---------------------------------------------------------------------------
// §5.5 dispose 完整清理
// ---------------------------------------------------------------------------

describe("runtime：dispose", () => {
  test("dispose() 断开 observer、移除幽灵、清空动画，后续 mutation 不再动画", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    stage.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);
    assert.ok(fakeAnimations.some((animation) => animation.playState === "running"));

    menu.remove();
    await nextTask();
    assert.ok(document.querySelector("[data-dsh-transition-ghost]"), "dispose 前应存在幽灵");

    harness.runtime.dispose();
    harness.runtime.dispose(); // 幂等

    assert.equal(
      document.querySelectorAll("[data-dsh-transition-ghost]").length,
      0,
      "dispose 应移除全部幽灵",
    );
    assert.equal(
      fakeAnimations.filter((animation) => animation.playState === "running").length,
      0,
      "dispose 应 cancel 全部 owned/exit 动画",
    );

    const callsBefore = animateCalls.length;
    const late = buildMenu();
    stubRect(late, MENU_RECT);
    document.body.appendChild(late);
    await nextTask();
    flushAllFrames(harness.scheduler);
    assert.equal(animateCalls.length, callsBefore, "dispose 后 observer 已断开，不再产生动画");
  });
});

// ---------------------------------------------------------------------------
// v0.3.0 原点感知：入场解析 / 回退 / 幽灵复用
// ---------------------------------------------------------------------------

describe("runtime：原点感知与回退", () => {
  test("origin 入场：使用解析出的触发源几何（transform-origin）", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    document.body.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const surfaceCall = animateCalls.find((call) => call.element === menu);
    assert.ok(surfaceCall, "应播表面几何动画");
    assert.equal(surfaceCall.keyframes[0].transformOrigin, MENU_ORIGIN);
    assert.equal(harness.origin.state.resolveCalls > 0, true, "应调用 origin.resolve");
  });

  test("无 origin 时默认 fade：menu 只有子级 opacity，无表面几何帧", async () => {
    const harness = createHarness({ origin: null });
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    document.body.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);

    assert.equal(
      animateCalls.filter((call) => call.element === menu).length,
      0,
      "无 origin 时表面不做几何动画",
    );
    const children = elementChildren(menu);
    const childCalls = animateCalls.filter((call) => children.includes(call.element));
    assert.equal(childCalls.length, children.length, "子级仍淡入");
  });

  test("fade 回退：解析不到触发源且 fallbackMode=fade → 仅淡入", async () => {
    const harness = createHarness({
      origin: createFakeOrigin({ source: null }),
      fallbackMode: () => "fade",
    });
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    document.body.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);

    assert.equal(animateCalls.filter((call) => call.element === menu).length, 0);
    assert.equal(harness.origin.state.pointCalls, 0, "fade 模式不应读取指针点");
  });

  test("pointer 回退：解析不到触发源且 fallbackMode=pointer → 用最近指针点生成几何", async () => {
    const harness = createHarness({
      origin: createFakeOrigin({ source: null, point: { x: 200, y: 75 } }),
      fallbackMode: () => "pointer",
    });
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    document.body.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const surfaceCall = animateCalls.find((call) => call.element === menu);
    assert.ok(surfaceCall, "pointer 回退应播表面几何动画");
    assert.equal(surfaceCall.keyframes[0].transformOrigin, MENU_ORIGIN);
    assert.equal(harness.origin.state.pointCalls > 0, true, "应读取最近指针点");
  });

  test("退场幽灵复用入场 origin：入场后触发源变化也不影响退场几何", async () => {
    const origin = createFakeOrigin({ source: MENU_SOURCE });
    const harness = createHarness({ origin });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    stage.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations();
    resetAnimationLog();

    // 入场后把触发源换到别处：退场必须复用入场缓存，而不是重新解析。
    origin.state.source = { kind: "element", rect: { left: 0, top: 0, width: 10, height: 10 } };
    menu.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "应产生退场幽灵");
    const surfaceCall = animateCalls.find((call) => call.element === ghost);
    assert.ok(surfaceCall, "幽灵应播退场动画");
    assert.equal(surfaceCall.keyframes[0].transformOrigin, MENU_ORIGIN, "复用入场 origin");
  });
});

// ---------------------------------------------------------------------------
// 表面级中心原点标记（opt-in）：命中标记的表面无条件以正中心缩放
// （v1.0.0 §3.1.1 的机制保留；v2.1.2 起本插件不再自动打标）
// ---------------------------------------------------------------------------

const CENTER_ORIGIN = "200px 150px"; // DIALOG_RECT 400×300 的中心

/** opt-in 标记装配：无同级遮罩的玻璃面板 + 面板矩形 + 中心原点标记。 */
function markGlassPanel() {
  const panel = buildGlassPanel();
  stubRect(panel, DIALOG_RECT);
  panel.setAttribute(ORIGIN_MARKER_ATTRIBUTE, ORIGIN_MARKER_CENTER);
  return panel;
}

describe("runtime：表面级中心原点标记（opt-in）", () => {
  test("标记面板 + 无触发源：仍播表面几何动画，原点为面板中心且不解析触发源", async () => {
    const harness = createHarness({
      origin: createFakeOrigin({ source: null }),
      fallbackMode: () => "fade",
    });
    const panel = markGlassPanel();
    document.body.appendChild(panel);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const surfaceCall = animateCalls.find((call) => call.element === panel);
    assert.ok(surfaceCall, "解析不到触发源时标记表面也应播表面几何动画");
    assert.equal(surfaceCall.keyframes[0].transformOrigin, CENTER_ORIGIN, "origin 为面板正中心");
    assert.equal(harness.origin.state.resolveCalls, 0, "标记表面跳过触发源解析");
    assert.equal(harness.origin.state.pointCalls, 0, "标记表面不做指针回退");
  });

  test("标记面板 + 有触发源：忽略触发源，仍取面板中心", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: DIALOG_SOURCE }) });
    const panel = markGlassPanel();
    document.body.appendChild(panel);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const surfaceCall = animateCalls.find((call) => call.element === panel);
    assert.ok(surfaceCall, "标记面板应播表面几何动画");
    assert.equal(surfaceCall.keyframes[0].transformOrigin, CENTER_ORIGIN, "触发源不参与标记表面");
    assert.equal(harness.origin.state.resolveCalls, 0, "有触发源时同样不解析");
  });

  test("标记面板退场幽灵复用中心 origin", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: DIALOG_SOURCE }) });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const panel = markGlassPanel();
    stage.appendChild(panel);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations(); // 结清入场
    resetAnimationLog();

    // 入场后把触发源换到别处：退场必须复用入场缓存的中心几何。
    harness.origin.state.source = { kind: "element", rect: { left: 0, top: 0, width: 10, height: 10 } };
    panel.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "标记面板退场应产生幽灵");
    const surfaceCall = animateCalls.find((call) => call.element === ghost);
    assert.ok(surfaceCall, "幽灵应播退场动画");
    assert.equal(surfaceCall.keyframes[0].transformOrigin, CENTER_ORIGIN, "幽灵复用中心 origin");
  });
});

// ---------------------------------------------------------------------------
// v2.1.2 dialog 按形态取原点：模态卡片 / 全屏覆盖层取中心，锚定弹层仍走触发源
// ---------------------------------------------------------------------------

const FULLSCREEN_RECT = { left: 0, top: 0, width: 1024, height: 768 }; // jsdom 视口 1024×768
const FULLSCREEN_ORIGIN = "512px 384px";
// 四周各留 12px 的大弹层（日程 picker）：几乎铺满视图，但不是全屏。
const INSET_DIALOG_RECT = { left: 12, top: 12, width: 1000, height: 744 };
const INSET_DIALOG_ORIGIN = "338px 78px"; // DIALOG_SOURCE 投影到内缩 12px 的矩形

/** 全屏覆盖层的语义面：role=dialog 直接挂在 body 下，没有同级遮罩。 */
function buildCoverageDialog() {
  const dialog = document.createElement("div");
  dialog.className = "dialog-backdrop";
  dialog.setAttribute("role", "dialog");
  return dialog;
}

describe("runtime：dialog 按形态取原点", () => {
  test("模态卡片（同级遮罩）：取面板中心，不解析触发源、不做指针回退", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: DIALOG_SOURCE }) });
    const { overlay, panel } = buildSettingsOverlay();
    stubRect(panel, DIALOG_RECT);
    document.body.appendChild(overlay);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const surfaceCall = animateCalls.find((call) => call.element === panel);
    assert.ok(surfaceCall, "模态卡片应播表面几何动画");
    assert.equal(surfaceCall.keyframes[0].transformOrigin, CENTER_ORIGIN, "模态卡片取面板中心");
    assert.equal(harness.origin.state.resolveCalls, 0, "模态卡片跳过触发源解析");
    assert.equal(harness.origin.state.pointCalls, 0, "模态卡片不做指针回退");
  });

  test("全屏覆盖层（铺满视口）：取中心，视口尺寸回退 visual window", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: DIALOG_SOURCE }) });
    const dialog = buildCoverageDialog();
    stubRect(dialog, FULLSCREEN_RECT);
    document.body.appendChild(dialog);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const surfaceCall = animateCalls.find((call) => call.element === dialog);
    assert.ok(surfaceCall, "全屏覆盖层应播表面几何动画");
    assert.equal(surfaceCall.keyframes[0].transformOrigin, FULLSCREEN_ORIGIN, "全屏覆盖层取中心");
    assert.equal(harness.origin.state.resolveCalls, 0, "全屏覆盖层跳过触发源解析");
  });

  test("四周留 12px 的大弹层（日程 picker）：仍按触发源定位，不误判为全屏", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: DIALOG_SOURCE }) });
    const dialog = buildCoverageDialog();
    stubRect(dialog, INSET_DIALOG_RECT);
    document.body.appendChild(dialog);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const surfaceCall = animateCalls.find((call) => call.element === dialog);
    assert.ok(surfaceCall, "锚定弹层应播表面几何动画");
    assert.equal(
      surfaceCall.keyframes[0].transformOrigin,
      INSET_DIALOG_ORIGIN,
      "几乎铺满视图仍走触发源",
    );
    assert.equal(harness.origin.state.resolveCalls, 1, "锚定弹层解析一次触发源");
  });

  test("模态卡片退场幽灵：复用入场缓存的中心 origin", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: DIALOG_SOURCE }) });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const { overlay, panel } = buildSettingsOverlay();
    stubRect(panel, DIALOG_RECT);
    stage.appendChild(overlay);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations(); // 结清入场
    resetAnimationLog();

    overlay.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "模态卡片退场应产生幽灵");
    const geometryCalls = animateCalls.filter(
      (call) =>
        (call.element === ghost || (ghost.contains && ghost.contains(call.element))) &&
        call.keyframes[0] &&
        "transformOrigin" in call.keyframes[0],
    );
    assert.equal(geometryCalls.length, 1, "只有面板克隆播表面几何帧");
    assert.equal(
      geometryCalls[0].keyframes[0].transformOrigin,
      CENTER_ORIGIN,
      "幽灵复用入场缓存的中心 origin",
    );
  });
});

// ---------------------------------------------------------------------------
// v2.1.2 缺陷修复：宿主 document-portal 包装层卸载时补出退场
// 宿主先移除包装层、再从已脱离的包装层里摘掉弹层，观察者只看到「已空的包装层」。
// ---------------------------------------------------------------------------

describe("runtime：document-portal 包装层退场", () => {
  /** 宿主 useDocumentPortal 的结构：body > [data-document-portal](display:contents) > overlay。 */
  function buildPortalLayer() {
    const layer = document.createElement("div");
    layer.setAttribute("data-document-portal", "");
    layer.style.display = "contents";
    const { overlay, panel } = buildSettingsOverlay();
    stubRect(panel, DIALOG_RECT);
    layer.appendChild(overlay);
    return { layer, overlay };
  }

  test("宿主先移除包装层、再摘掉弹层：仍补出退场幽灵并按中心 origin 退场", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: DIALOG_SOURCE }) });
    const { layer, overlay } = buildPortalLayer();
    document.body.appendChild(layer);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations(); // 结清入场
    resetAnimationLog();

    // React 的卸载顺序：包装层先从 body 摘掉，弹层根节点随后才从（已脱离的）包装层里摘掉，
    // MutationObserver 只看到「已空的包装层」被移除。
    layer.remove();
    overlay.remove();
    await nextTask();
    flushAllFrames(harness.scheduler);

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "包装层卸载应补出退场幽灵");
    assert.equal(ghost.parentElement, document.body, "幽灵插回包装层原位置（body）");
    assert.equal(animateCalls.length, 2, "面板几何 + 遮罩透明度两条退场动画");

    const clonedPanel = ghost.querySelector('[role="dialog"]');
    const geometryCall = animateCalls.find((call) => call.element === clonedPanel);
    assert.ok(geometryCall, "补出的幽灵应播面板几何退场动画");
    assert.equal(geometryCall.keyframes[0].opacity, 1, "退场从自然透明度开始");
    assert.equal(
      geometryCall.keyframes[0].transformOrigin,
      CENTER_ORIGIN,
      "复用入场缓存的中心 origin",
    );

    const clonedMask = ghost.querySelector('[aria-hidden="true"]');
    assert.ok(
      animateCalls.some((call) => call.element === clonedMask),
      "遮罩克隆应播退场动画",
    );

    await settleAnimations();
    assert.equal(
      document.querySelectorAll("[data-dsh-transition-ghost]").length,
      0,
      "settle 后幽灵应被移除",
    );
  });
});

// ---------------------------------------------------------------------------
// v0.2.0 伪元素玻璃：表面不做 opacity，伪元素自身经 WAAPI pseudoElement 淡入淡出
// ---------------------------------------------------------------------------

const GLASS_SHADOW = "rgb(0, 0, 0) 0px 8px 24px";

describe("runtime：伪元素玻璃", () => {
  test("入场：表面几何 + 子级 opacity + 伪元素 pseudoElement 动画，表面无 opacity", async () => {
    const harness = createHarness({
      computedStyle: pseudoGlassComputedStyle(),
      origin: createFakeOrigin({ source: DIALOG_SOURCE }),
    });
    const panel = buildGlassPanel();
    stubRect(panel, DIALOG_RECT);
    panel.style.boxShadow = GLASS_SHADOW;
    document.body.appendChild(panel);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const panelCalls = animateCalls.filter((call) => call.element === panel);
    assert.equal(panelCalls.length, 2, "表面几何一条 + 伪元素一条");

    const geometryCall = panelCalls.find((call) => !call.options.pseudoElement);
    assert.ok(geometryCall, "应有表面几何动画");
    assert.equal(geometryCall.keyframes[0].transformOrigin, DIALOG_ORIGIN);
    assert.equal(Number(geometryCall.keyframes[0].scale), 0.98);
    assert.equal(geometryCall.keyframes[0].boxShadow, "none");
    for (const frame of geometryCall.keyframes) {
      assert.equal("opacity" in frame, false, "伪元素玻璃表面不得有 opacity 帧");
    }

    const pseudoCall = panelCalls.find((call) => call.options.pseudoElement === "::before");
    assert.ok(pseudoCall, "伪元素动画应带 pseudoElement 选项");
    assert.deepEqual(pseudoCall.keyframes, [{ opacity: 0 }, { opacity: 1 }]);
    assert.equal(
      pseudoCall.options.duration,
      harness.policy.timing("dialog").durationMs,
      "伪元素与表面共用 timing",
    );

    const children = Array.from(panel.children);
    const childCalls = animateCalls.filter((call) => children.includes(call.element));
    assert.equal(childCalls.length, children.length, "每个直接元素子级各一条 opacity 动画");
    for (const call of childCalls) {
      assert.deepEqual(call.keyframes, [{ opacity: 0 }, { opacity: 1 }]);
    }
  });

  test("伪元素动画不可用（浏览器忽略 pseudoElement）：落到宿主的动画被立即取消", async () => {
    // 模拟旧浏览器：pseudoElement 选项被忽略，动画落到宿主元素上（effect.pseudoElement 为空）。
    const ignoringAnimator = (element, keyframes, timing, pseudoElement) => {
      const animation = element.animate(keyframes, {
        duration: timing.durationMs,
        easing: timing.easing,
        fill: "both",
      });
      if (pseudoElement) animation.effect = { target: element, pseudoElement: null };
      return animation;
    };
    const harness = createHarness({
      computedStyle: pseudoGlassComputedStyle(),
      animator: ignoringAnimator,
      origin: createFakeOrigin({ source: DIALOG_SOURCE }),
    });
    const panel = buildGlassPanel();
    stubRect(panel, DIALOG_RECT);
    panel.style.boxShadow = GLASS_SHADOW;
    document.body.appendChild(panel);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const dropped = fakeAnimations.filter(
      (animation) =>
        animation.element === panel &&
        animation.cancelled &&
        animation.keyframes.some((frame) => "opacity" in frame),
    );
    assert.equal(dropped.length, 1, "伪元素动画落到宿主后应被取消一次");
    assert.equal(dropped[0].playState, "idle", "取消后不得留存宿主 opacity 动画");

    // 表面几何与子级动画仍在（模糊保障优先于玻璃淡入）。
    const running = fakeAnimations.filter(
      (animation) => animation.element === panel && animation.playState === "running",
    );
    assert.equal(running.length, 1, "仅表面几何动画仍在运行");
    for (const frame of running[0].keyframes) {
      assert.equal("opacity" in frame, false);
    }
  });

  test("退场幽灵：克隆体的伪元素同样淡出，settle 后移除幽灵", async () => {
    const harness = createHarness({
      computedStyle: pseudoGlassComputedStyle(),
      origin: createFakeOrigin({ source: DIALOG_SOURCE }),
    });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const panel = buildGlassPanel();
    stubRect(panel, DIALOG_RECT);
    panel.style.boxShadow = GLASS_SHADOW;
    stage.appendChild(panel);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations(); // 结清入场
    resetAnimationLog();

    panel.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "退场应插入幽灵副本");
    assert.equal(ghost.parentElement, stage, "幽灵插回原位置");

    const ghostCalls = animateCalls.filter(
      (call) => call.element === ghost || (ghost.contains && ghost.contains(call.element)),
    );
    const pseudoCall = ghostCalls.find((call) => call.options.pseudoElement === "::before");
    assert.ok(pseudoCall, "幽灵伪元素应播退场动画");
    assert.deepEqual(pseudoCall.keyframes, [{ opacity: 1 }, { opacity: 0 }]);

    const geometryCall = ghostCalls.find((call) => !call.options.pseudoElement);
    assert.ok(geometryCall, "幽灵表面应播几何/阴影退场动画");
    assert.equal(geometryCall.keyframes[0].transformOrigin, DIALOG_ORIGIN, "幽灵复用入场 origin");
    for (const frame of geometryCall.keyframes) {
      assert.equal("opacity" in frame, false, "幽灵宿主不得有 opacity 帧");
    }

    const ghostChildren = Array.from(ghost.children);
    const childCalls = animateCalls.filter((call) => ghostChildren.includes(call.element));
    assert.equal(childCalls.length, ghostChildren.length, "幽灵子级各一条淡出");
    assert.deepEqual(childCalls[0].keyframes, [{ opacity: 1 }, { opacity: 0 }]);

    await settleAnimations();
    assert.equal(
      document.querySelectorAll("[data-dsh-transition-ghost]").length,
      0,
      "全部动画 settle 后幽灵应被移除",
    );
  });
});

// ---------------------------------------------------------------------------
// v1.1.0 可调配动画参数：policy.timing 透传到关键帧与动画器
// ---------------------------------------------------------------------------

describe("runtime：可调配动画参数透传", () => {
  test("入场：设置的时长 / 缩放 / 透明度起点驱动表面与子级动画", async () => {
    const harness = createHarness({
      origin: createFakeOrigin({ source: MENU_SOURCE }),
      settings: { durationMs: 300, scaleFrom: 0.9, opacityFrom: 0.3 },
    });
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    document.body.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const surfaceCall = animateCalls.find((call) => call.element === menu);
    assert.ok(surfaceCall, "应播表面几何动画");
    assert.equal(surfaceCall.options.duration, 300, "时长来自设置而非 token");
    assert.equal(Number(surfaceCall.keyframes[0].scale), 0.9, "缩放起点来自设置");

    const children = elementChildren(menu);
    const childCalls = animateCalls.filter((call) => children.includes(call.element));
    assert.equal(childCalls.length, children.length);
    for (const call of childCalls) {
      assert.equal(call.options.duration, 300, "子级与表面共用设置时长");
      assert.deepEqual(call.keyframes, [{ opacity: 0.3 }, { opacity: 1 }], "透明度起点来自设置");
    }
  });

  test("退场幽灵复用同一 timing：镜像缩放，透明度终点恒为 0", async () => {
    const harness = createHarness({
      origin: createFakeOrigin({ source: MENU_SOURCE }),
      settings: { durationMs: 300, scaleFrom: 0.9, opacityFrom: 0.3 },
    });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    stage.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations();
    resetAnimationLog();

    menu.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "退场应插入幽灵副本");
    const surfaceCall = animateCalls.find((call) => call.element === ghost);
    assert.ok(surfaceCall, "幽灵应播表面退场动画");
    assert.equal(surfaceCall.options.duration, 300, "退场时长同样来自设置");
    assert.deepEqual(surfaceCall.keyframes, [
      { transformOrigin: MENU_ORIGIN, scale: "1" },
      { transformOrigin: MENU_ORIGIN, scale: "0.9" },
    ]);

    const ghostChildren = elementChildren(ghost);
    const childCalls = animateCalls.filter((call) => ghostChildren.includes(call.element));
    for (const call of childCalls) {
      assert.deepEqual(call.keyframes, [{ opacity: 1 }, { opacity: 0 }], "退场终点恒为 0");
    }
  });

  test("分表面时长为 0 时该表面不播动画（复用 timing 的门槛，无额外开关）", async () => {
    const harness = createHarness({
      origin: createFakeOrigin({ source: MENU_SOURCE }),
      settings: { surfaces: { menu: { durationMs: 0 } } },
    });
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    document.body.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);

    assert.equal(animateCalls.length, 0, "时长为 0 时不创建任何动画");
  });
});

// ---------------------------------------------------------------------------
// v2.1.0 菜单模糊半径：timing.blurPx 透传到子级与幽灵帧，表面帧不带 filter
// ---------------------------------------------------------------------------

describe("runtime：菜单模糊半径透传", () => {
  test("菜单模糊半径：入场/退场子级帧带 filter，表面帧不带", async () => {
    const harness = createHarness({
      origin: createFakeOrigin({ source: MENU_SOURCE }),
      settings: { surfaces: { menu: { blurPx: 8 } } },
    });
    const menuTiming = harness.policy.timing("menu");
    assert.equal(menuTiming.blurPx, 8, "设置的模糊半径进入 timing");

    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const menu = buildMenu();
    stubRect(menu, MENU_RECT);
    stage.appendChild(menu);
    await nextTask();
    flushAllFrames(harness.scheduler);

    // 入场：表面几何帧无 filter，子级帧 blur(8px) → blur(0px) 且保留 opacity。
    const surfaceCall = animateCalls.find((call) => call.element === menu);
    assert.ok(surfaceCall, "应播表面几何动画");
    assert.equal(surfaceCall.options.duration, menuTiming.durationMs, "时长仍来自 timing");
    for (const frame of surfaceCall.keyframes) {
      assert.equal("filter" in frame, false, "表面几何帧不得带 filter（避免 backdrop-root）");
    }

    const children = elementChildren(menu);
    const childCalls = animateCalls.filter((call) => children.includes(call.element));
    assert.equal(childCalls.length, children.length, "每个直接元素子级各一条动画");
    for (const call of childCalls) {
      assert.equal(call.options.duration, menuTiming.durationMs, "子级与表面共用 timing");
      assert.deepEqual(call.keyframes, [
        { opacity: 0, filter: "blur(8px)" },
        { opacity: 1, filter: "blur(0px)" },
      ]);
    }

    await settleAnimations(); // 结清入场
    resetAnimationLog();

    menu.remove();
    await nextTask();

    // 退场幽灵：子级帧镜像为 blur(0px) → blur(8px)，表面帧仍无 filter。
    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "退场应插入幽灵副本");
    const ghostSurfaceCall = animateCalls.find((call) => call.element === ghost);
    assert.ok(ghostSurfaceCall, "幽灵应播表面几何退场动画");
    for (const frame of ghostSurfaceCall.keyframes) {
      assert.equal("filter" in frame, false, "幽灵表面帧同样不得带 filter");
    }

    const ghostChildren = elementChildren(ghost);
    const ghostChildCalls = animateCalls.filter((call) => ghostChildren.includes(call.element));
    assert.equal(ghostChildCalls.length, ghostChildren.length, "幽灵子级各一条淡出");
    for (const call of ghostChildCalls) {
      assert.deepEqual(call.keyframes, [
        { opacity: 1, filter: "blur(0px)" },
        { opacity: 0, filter: "blur(8px)" },
      ]);
    }
  });
});

// ---------------------------------------------------------------------------
// v2.1.2 动画作用域：role 落在菜单卡内层时，入场/退场按整张视觉卡
// （[data-menu-material]）解析，卡做几何、卡的直接子级做透明度
// （.agents/v2/v2.1.2/anim-scope.md §3.2.1–§3.2.2）。
// ---------------------------------------------------------------------------

// 卡 rect 与内层 role 容器 rect 取不同值：若解析成内层，transform-origin 会变成
// SEARCH_ROWS_ORIGIN 而不是 SEARCH_CARD_ORIGIN。
const SEARCH_CARD_RECT = MENU_RECT; // { left: 100, top: 100, width: 200, height: 100 }
const SEARCH_ROWS_RECT = { left: 140, top: 120, width: 120, height: 60 };
const SEARCH_CARD_ORIGIN = MENU_ORIGIN; // "100px 0px"
const SEARCH_ROWS_ORIGIN = "60px 0px";

/**
 * 宿主搜索菜单卡：`div[data-menu-material] > .material + .search + .searchRows[role=menu]`。
 * role 在卡内层的选项容器上（a11y 要求搜索框不是 option），视觉卡是外层带标记的 div。
 */
function buildSearchMenuCard() {
  const card = document.createElement("div");
  card.setAttribute("data-menu-material", "");
  const material = document.createElement("div");
  material.className = "material";
  const search = document.createElement("div");
  search.className = "search";
  const rows = document.createElement("div");
  rows.className = "searchRows";
  rows.setAttribute("role", "menu");
  card.append(material, search, rows);
  stubRect(card, SEARCH_CARD_RECT);
  stubRect(rows, SEARCH_ROWS_RECT);
  return { card, material, search, rows };
}

describe("runtime：动画作用域（搜索菜单卡的视觉卡）", () => {
  test("卡 mount：几何按卡的 rect 落在卡上，卡的直接子级各自淡入，role 元素不拿几何帧", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const { card, material, search, rows } = buildSearchMenuCard();
    document.body.appendChild(card);
    await nextTask();
    flushAllFrames(harness.scheduler);

    const cardCalls = animateCalls.filter((call) => call.element === card);
    assert.equal(cardCalls.length, 1, "整卡只产生一条几何动画");
    const cardCall = cardCalls[0];
    assert.equal(
      cardCall.keyframes[0].transformOrigin,
      SEARCH_CARD_ORIGIN,
      "transform-origin 按卡的 rect 计算",
    );
    assert.notEqual(
      cardCall.keyframes[0].transformOrigin,
      SEARCH_ROWS_ORIGIN,
      "不应按内层 role 容器的 rect 计算",
    );
    assert.equal(Number(cardCall.keyframes[0].scale), 0.98, "卡从 .98 放大");
    for (const frame of cardCall.keyframes) {
      assert.equal(frame.opacity, undefined, "卡不写 opacity（透明度下沉到直接子级）");
    }

    const children = elementChildren(card);
    assert.deepEqual(children, [material, search, rows], "夹具结构：卡有三个直接元素子级");
    const childCalls = animateCalls.filter((call) => children.includes(call.element));
    assert.equal(childCalls.length, children.length, "卡的每个直接元素子级各一条 opacity 动画");
    for (const call of childCalls) {
      assert.deepEqual(call.keyframes, [{ opacity: 0 }, { opacity: 1 }], "子级从透明淡入到自然值");
    }
    const rowsCall = childCalls.find((call) => call.element === rows);
    assert.equal(
      Object.prototype.hasOwnProperty.call(rowsCall.keyframes[0], "transformOrigin"),
      false,
      "内层 role 容器只有 opacity 帧，没有几何帧",
    );
  });

  test("卡内 role 属性切换：只动 role 元素（按自身 rect 做几何），卡不重播", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const card = document.createElement("div");
    card.setAttribute("data-menu-material", "");
    const material = document.createElement("div");
    material.className = "material";
    const rows = document.createElement("div");
    rows.className = "searchRows";
    card.append(material, rows);
    stubRect(card, SEARCH_CARD_RECT);
    stubRect(rows, SEARCH_ROWS_RECT);
    document.body.appendChild(card);
    await nextTask();
    flushAllFrames(harness.scheduler);
    assert.equal(animateCalls.length, 0, "卡挂载时还没有 role，不播动画");

    // 「空结果 ↔ 有结果」：宿主只在卡内层增删 role，按 A2 不得解析成卡。
    rows.setAttribute("role", "menu");
    await nextTask();
    flushAllFrames(harness.scheduler);

    const rowsCalls = animateCalls.filter((call) => call.element === rows);
    assert.equal(rowsCalls.length, 1, "动画落在内层 role 容器上");
    assert.equal(
      rowsCalls[0].keyframes[0].transformOrigin,
      SEARCH_ROWS_ORIGIN,
      "几何按 role 元素自身的 rect 计算",
    );
    assert.equal(
      animateCalls.filter((call) => call.element === card).length,
      0,
      "卡不播动画（不重播整卡）",
    );
  });

  test("退场幽灵：整卡移除后卡克隆拿退场几何，直接子级淡出，role 容器无几何帧", async () => {
    const harness = createHarness({ origin: createFakeOrigin({ source: MENU_SOURCE }) });
    const stage = document.createElement("div");
    document.body.appendChild(stage);
    const { card, rows } = buildSearchMenuCard();
    stage.appendChild(card);
    await nextTask();
    flushAllFrames(harness.scheduler);
    await settleAnimations(); // 结清入场
    resetAnimationLog();

    card.remove();
    await nextTask();

    const ghost = document.querySelector("[data-dsh-transition-ghost]");
    assert.ok(ghost, "退场应插入幽灵副本");
    assert.ok(ghost.hasAttribute("data-menu-material"), "幽灵根是整卡克隆（保留视觉卡标记）");
    assert.equal(ghost.parentElement, stage, "幽灵插回原位置");

    const ghostSurfaceCall = animateCalls.find((call) => call.element === ghost);
    assert.ok(ghostSurfaceCall, "整卡克隆应播退场几何动画");
    assert.equal(
      ghostSurfaceCall.keyframes[0].transformOrigin,
      SEARCH_CARD_ORIGIN,
      "退场复用入场缓存的卡 origin",
    );
    assert.deepEqual(
      ghostSurfaceCall.keyframes.map((frame) => frame.scale),
      ["1", "0.98"],
      "退场从自然态缩回 .98",
    );

    const ghostChildren = elementChildren(ghost);
    const ghostChildCalls = animateCalls.filter((call) => ghostChildren.includes(call.element));
    assert.equal(ghostChildCalls.length, ghostChildren.length, "卡的每个直接子级各一条淡出");
    for (const call of ghostChildCalls) {
      assert.deepEqual(call.keyframes, [{ opacity: 1 }, { opacity: 0 }], "子级淡出到 0");
    }

    const ghostRows = ghost.querySelector(".searchRows");
    assert.ok(ghostRows, "幽灵保留内层 role 容器");
    const ghostRowsCall = animateCalls.find((call) => call.element === ghostRows);
    assert.ok(ghostRowsCall, "内层 role 容器仍参与淡出");
    assert.equal(
      Object.prototype.hasOwnProperty.call(ghostRowsCall.keyframes[0], "transformOrigin"),
      false,
      "内层 role 容器克隆没有几何帧",
    );
    assert.equal(ghostRows.getAttribute("role"), "menu", "克隆保留 role（语义面不改）");

    await settleAnimations();
    assert.equal(
      document.querySelectorAll("[data-dsh-transition-ghost]").length,
      0,
      "全部退场动画 settle 后幽灵应被移除",
    );
  });
});
