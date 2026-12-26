/**
 * test/settings-page.test.mjs — 设置页渲染 / 目标切换 / 字段提交 / 跨标签同步（真实 React）。
 *
 * Node 直接 import 源码时解析不到 shell 的 baseline 共享模块
 * `@deepseek-ai/dsh-client-ui-primitives/client`，用 Node 24 的 module.registerHooks
 * 把该 specifier 重定向到内联的 data: 模块桩（SegmentedControl / SegmentedTabs /
 * Button / SettingsValueField，按真实组件的 DOM 契约实现），不新增 helper 文件。
 *
 * 依据：.agents/plan/v0.3.0/origin-aware-and-settings.md §2.4 / §3.6.1；
 * 动画参数字段见 .agents/plan/v1.1.0/animation-params.md §2.5 / §3.3.1 Agent B；
 * 缓动曲线字段与预设按钮见 .agents/plan/v2.1.0/custom-easing.md §2.5 / §3.3.1 Agent B；
 * 菜单与列表的模糊半径字段见 .agents/plan/v2.1.0/blur.md §2.5 / §3.3.1 Agent B。
 */

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, beforeEach, describe, test } from "node:test";

import React from "react";

import { document, disposeEnvironment, resetEnvironment, window } from "./helpers/env.mjs";
// react-dom 必须在 jsdom 全局装配之后求值：它在模块初始化时探测 document 与 input 事件支持，
// 否则会退回 IE 的 propertychange 兼容路径（jsdom 没有 attachEvent，事件会抛错）。
import { createRoot } from "react-dom/client";

import { normalizeSettings } from "../src/settings.js";

const PRIMITIVES = "@deepseek-ai/dsh-client-ui-primitives/client";
const SETTINGS_KEY = "dsh.webui-transition.settings.v1";

// 桩用 globalThis 上的 React（由本测试注入），避免 data: 模块解析 bare specifier。
const STUB_SOURCE = `
const React = globalThis.__DSH_SETTINGS_TEST_REACT__;

export function SegmentedControl({ id, label, value, options, onChange }) {
  return React.createElement(
    "div",
    { "data-testid": "segmented-control", "data-id": id },
    React.createElement("span", { "data-testid": "segmented-label" }, label),
    React.createElement(
      "div",
      { role: "tablist", "aria-label": label },
      (options || []).map((option) =>
        React.createElement(
          "button",
          {
            key: option.value,
            type: "button",
            role: "tab",
            "data-value": option.value,
            "aria-selected": option.value === value ? "true" : "false",
            onClick: () => onChange(option.value),
          },
          option.label,
        ),
      ),
    ),
  );
}

export function SegmentedTabs({ items, value, onChange, label }) {
  return React.createElement(
    "div",
    { "data-testid": "segmented-tabs" },
    React.createElement(
      "div",
      { role: "tablist", "aria-label": label },
      (items || []).map((item) =>
        React.createElement(
          "button",
          {
            key: item.value,
            type: "button",
            role: "tab",
            id: item.id,
            "data-value": item.value,
            "aria-selected": item.value === value ? "true" : "false",
            "aria-controls": item.panelId,
            onClick: () => onChange(item.value),
          },
          item.label,
        ),
      ),
    ),
  );
}

// 真实 Button：variant（ghost|outline|primary|toolbar）/ size 由组件消费，
// 其余 props（id / data-* / onClick / disabled…）透传给 <button>。
export function Button({ children, variant, size, ...props }) {
  return React.createElement("button", Object.assign({ type: "button" }, props), children);
}

export function SettingsValueField(props) {
  return React.createElement(
    "div",
    { "data-testid": "value-field", "data-id": props.id },
    React.createElement("label", { htmlFor: props.id }, props.label),
    React.createElement("input", {
      id: props.id,
      value: props.text,
      placeholder: props.placeholder,
      "aria-invalid": props.invalid ? true : undefined,
      onChange: (event) => props.onEdit(event.target.value),
    }),
    props.invalid
      ? React.createElement("p", { "data-testid": "invalid" }, props.invalidLabel)
      : props.hint
        ? React.createElement("p", { "data-testid": "hint" }, props.hint)
        : null,
    props.overridden
      ? React.createElement("span", { "data-testid": "overridden" }, props.overriddenLabel)
      : null,
    props.overridden
      ? React.createElement(
          "button",
          { type: "button", "data-testid": "reset", onClick: props.onReset },
          props.resetLabel,
        )
      : null,
  );
}
`;

const STUB_URL = `data:text/javascript;base64,${Buffer.from(STUB_SOURCE).toString("base64")}`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === PRIMITIVES) return { url: STUB_URL, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

globalThis.__DSH_SETTINGS_TEST_REACT__ = React;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// 必须在 registerHooks 之后动态 import，源码里的 primitives 依赖才会命中桩。
const { EASING_PRESETS, createSettingsPage } = await import("../src/settings-page.js");

// 冻结的预设契约（.agents/plan/v2.1.0/custom-easing.md §2.4）：UI 糖，值可直接被 parseEasing 接受。
const CONTRACT_PRESETS = [
  { key: "linear", value: "linear" },
  { key: "standard", value: "cubic-bezier(.4, 0, .2, 1)" },
  { key: "decelerate", value: "cubic-bezier(0, 0, .2, 1)" },
  { key: "emphasized", value: "cubic-bezier(.22, 1, .36, 1)" },
];
const EASING = "cubic-bezier(.4, 0, .2, 1)";
const MENU_BLUR_ID = "dsh-webui-transition-menu-blurPx";

const act = React.act;
const valueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;

function createHarness(initial = {}) {
  let settings = normalizeSettings(initial);
  const writes = [];
  const emits = [];
  const Page = createSettingsPage({
    readSettings: () => normalizeSettings(settings),
    writeSettings: (next) => {
      const normalized = normalizeSettings(next);
      writes.push(normalized);
      settings = normalized;
      return true;
    },
    emit: (payload) => {
      emits.push(normalizeSettings(payload));
    },
  });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    Page,
    container,
    root,
    writes,
    emits,
    stored: () => settings,
    setStored(next) {
      settings = normalizeSettings(next);
    },
  };
}

const translate = (key) => key;

async function renderPage(harness, props = { t: translate }) {
  await act(async () => {
    harness.root.render(React.createElement(harness.Page, props));
  });
  return harness.container;
}

async function unmount(harness) {
  await act(async () => {
    harness.root.unmount();
  });
  harness.container.remove();
}

function field(harness, id) {
  const input = harness.container.querySelector("#" + id);
  assert.ok(input, `找不到字段 #${id}`);
  return input;
}

// 字段包装（桩的 [data-testid="value-field"]）：label / hint / invalid / 徽标都挂在里面。
function valueField(harness, id) {
  const node = harness.container.querySelector('[data-testid="value-field"][data-id="' + id + '"]');
  assert.ok(node, `找不到字段 #${id} 的包装`);
  return node;
}

function fieldLabelText(harness, id) {
  const label = valueField(harness, id).querySelector("label");
  return label ? label.textContent : null;
}

function hintText(harness, id) {
  const hint = valueField(harness, id).querySelector('[data-testid="hint"]');
  return hint ? hint.textContent : null;
}

function invalidIn(harness, id) {
  return valueField(harness, id).querySelector('[data-testid="invalid"]');
}

function easingOverridden(harness, target) {
  return valueField(harness, "dsh-webui-transition-" + target + "-easing").querySelector(
    '[data-testid="overridden"]',
  );
}

function presetButton(harness, target, key) {
  const id = "dsh-webui-transition-" + target + "-easing-preset-" + key;
  const button = harness.container.querySelector("#" + id);
  assert.ok(button, `找不到预设按钮 #${id}`);
  return button;
}

async function clickNode(node) {
  await act(async () => {
    node.click();
  });
}

function openTarget(harness, target) {
  return harness.container.querySelector("#dsh-webui-transition-target-" + target);
}

async function clickTarget(harness, target) {
  await act(async () => {
    openTarget(harness, target).click();
  });
}

async function changeValue(input, text) {
  await act(async () => {
    valueSetter.call(input, text);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}

// React 的 onBlur 由冒泡的 focusout 触发（组件的提交 wrapper 依赖这一点）。
async function blur(input) {
  await act(async () => {
    input.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }));
  });
}

async function pressEnter(input) {
  await act(async () => {
    input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
}

async function dispatchStorage(key) {
  await act(async () => {
    window.dispatchEvent(new window.StorageEvent("storage", { key }));
  });
}

beforeEach(() => {
  resetEnvironment();
});

after(() => {
  disposeEnvironment();
});

describe("createSettingsPage：结构", () => {
  test("渲染回退方式与四个目标 tab（默认全局），四个字段默认为空串", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);

      const fallbackTabs = harness.container.querySelectorAll(
        '[data-testid="segmented-control"] [role="tab"]',
      );
      assert.equal(fallbackTabs.length, 2, "回退方式仍是两个选项");
      assert.equal(fallbackTabs[0].getAttribute("aria-selected"), "true");

      const tabs = harness.container.querySelectorAll('[data-testid="segmented-tabs"] [role="tab"]');
      assert.equal(tabs.length, 4);
      assert.deepEqual(
        [...tabs].map((tab) => tab.getAttribute("data-value")),
        ["global", "menu", "dialog", "mask"],
      );
      assert.deepEqual(
        [...tabs].map((tab) => tab.getAttribute("aria-selected")),
        ["true", "false", "false", "false"],
      );
      assert.deepEqual(
        [...tabs].map((tab) => tab.textContent),
        ["targetGlobal", "targetMenu", "targetDialog", "targetMask"],
      );

      const panel = harness.container.querySelector('[role="tabpanel"]');
      assert.equal(panel.id, "dsh-webui-transition-panel-global");
      assert.equal(panel.getAttribute("aria-labelledby"), "dsh-webui-transition-target-global");

      for (const param of ["durationMs", "scaleFrom", "opacityFrom", "easing"]) {
        const input = field(harness, "dsh-webui-transition-global-" + param);
        assert.equal(input.value, "", `${param} 默认应为自动（空串）`);
      }
      assert.equal(
        harness.container.querySelectorAll('[data-testid="value-field"]').length,
        4,
        "当前目标显示四个字段",
      );
    } finally {
      await unmount(harness);
    }
  });

  test("缓动字段：id / label / hint / placeholder / 预设按钮符合契约", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);
      const EASING_ID = "dsh-webui-transition-global-easing";

      // 字段顺序：动画时长 → 初始缩放 → 透明度起点 → 缓动曲线。
      const fieldIds = [...harness.container.querySelectorAll('[data-testid="value-field"]')].map(
        (node) => node.getAttribute("data-id"),
      );
      assert.deepEqual(fieldIds, [
        "dsh-webui-transition-global-durationMs",
        "dsh-webui-transition-global-scaleFrom",
        "dsh-webui-transition-global-opacityFrom",
        EASING_ID,
      ]);

      assert.equal(fieldLabelText(harness, EASING_ID), "easing");
      assert.equal(hintText(harness, EASING_ID), "easingHostHint", "全局缓动提示读宿主 token");
      assert.equal(field(harness, EASING_ID).getAttribute("placeholder"), "auto");
      assert.equal(easingOverridden(harness, "global"), null, "默认自动，不显示徽标");

      const presetIds = EASING_PRESETS.map(
        (preset) => "dsh-webui-transition-global-easing-preset-" + preset.key,
      );
      assert.deepEqual(
        [...harness.container.querySelectorAll('[id^="dsh-webui-transition-global-easing-preset-"]')].map(
          (button) => button.id,
        ),
        presetIds,
      );
      for (const id of presetIds) {
        const button = field(harness, id);
        assert.equal(button.tagName, "BUTTON");
        assert.equal(button.getAttribute("type"), "button");
        assert.equal(
          valueField(harness, EASING_ID).contains(button),
          false,
          "预设按钮是字段包装的兄弟节点",
        );
      }
    } finally {
      await unmount(harness);
    }
  });

  test("缺 t 时用 key 兜底，不抛错", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness, {});
      const tabs = harness.container.querySelectorAll('[data-testid="segmented-tabs"] [role="tab"]');
      assert.equal(tabs[0].textContent, "targetGlobal");
      assert.equal(field(harness, "dsh-webui-transition-global-durationMs").value, "");
      assert.equal(field(harness, "dsh-webui-transition-global-easing").value, "");
    } finally {
      await unmount(harness);
    }
  });
});

describe("createSettingsPage：已存值与目标切换", () => {
  test("按已存值渲染全局与分表面字段；切换目标不写 storage", async () => {
    const harness = createHarness({
      durationMs: 120,
      surfaces: { menu: { scaleFrom: 0.96 }, mask: { opacityFrom: 0.5 } },
    });
    try {
      await renderPage(harness);
      assert.equal(field(harness, "dsh-webui-transition-global-durationMs").value, "120");
      assert.equal(field(harness, "dsh-webui-transition-global-scaleFrom").value, "");

      await clickTarget(harness, "menu");
      assert.equal(field(harness, "dsh-webui-transition-menu-durationMs").value, "");
      assert.equal(field(harness, "dsh-webui-transition-menu-scaleFrom").value, "0.96");
      assert.equal(
        harness.container.querySelector('[role="tabpanel"]').id,
        "dsh-webui-transition-panel-menu",
      );

      await clickTarget(harness, "mask");
      assert.equal(field(harness, "dsh-webui-transition-mask-opacityFrom").value, "0.5");

      assert.deepEqual(harness.writes, [], "切换目标不应写设置");
      assert.deepEqual(harness.emits, [], "切换目标不应广播设置");
    } finally {
      await unmount(harness);
    }
  });

  test("回退方式切换写入完整设置并 emit", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);
      const fallbackTabs = harness.container.querySelectorAll(
        '[data-testid="segmented-control"] [role="tab"]',
      );
      await act(async () => {
        fallbackTabs[1].click();
      });

      assert.equal(harness.writes.length, 1);
      assert.equal(harness.writes[0].fallback, "pointer");
      assert.deepEqual(harness.emits[0], harness.writes[0]);
      assert.equal(harness.stored().fallback, "pointer");
    } finally {
      await unmount(harness);
    }
  });
});

describe("createSettingsPage：字段提交", () => {
  test("失焦提交：写入完整设置对象并规范化输入框", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);
      const input = field(harness, "dsh-webui-transition-global-durationMs");
      await changeValue(input, "240");
      await blur(input);

      assert.equal(harness.writes.length, 1);
      assert.equal(harness.writes[0].durationMs, 240);
      assert.equal(harness.writes[0].fallback, "fade");
      assert.equal(harness.writes[0].scaleFrom, null);
      assert.deepEqual(harness.emits[0], harness.writes[0]);
      assert.equal(field(harness, "dsh-webui-transition-global-durationMs").value, "240");
      assert.ok(
        harness.container.querySelector('[data-testid="overridden"]'),
        "有值时显示「已自定义」徽标",
      );
    } finally {
      await unmount(harness);
    }
  });

  test("Enter 提交：分表面字段写入对应 surfaces 组", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);
      await clickTarget(harness, "menu");
      const input = field(harness, "dsh-webui-transition-menu-scaleFrom");
      await changeValue(input, "0.91");
      await pressEnter(input);

      assert.equal(harness.writes.length, 1);
      assert.equal(harness.writes[0].surfaces.menu.scaleFrom, 0.91);
      assert.equal(field(harness, "dsh-webui-transition-menu-scaleFrom").value, "0.91");
    } finally {
      await unmount(harness);
    }
  });

  test("值未变化时提交不写 storage、不 emit", async () => {
    const harness = createHarness({ durationMs: 120 });
    try {
      await renderPage(harness);
      const input = field(harness, "dsh-webui-transition-global-durationMs");
      await changeValue(input, "120");
      await blur(input);
      assert.deepEqual(harness.writes, []);
      assert.deepEqual(harness.emits, []);
    } finally {
      await unmount(harness);
    }
  });

  test("有限数按 SETTINGS_RANGES 四舍五入并 clamp", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);

      const duration = field(harness, "dsh-webui-transition-global-durationMs");
      await changeValue(duration, "5000");
      await blur(duration);
      assert.equal(harness.writes.at(-1).durationMs, 1000);

      const scale = field(harness, "dsh-webui-transition-global-scaleFrom");
      await changeValue(scale, "0.1");
      await blur(scale);
      assert.equal(harness.writes.at(-1).scaleFrom, 0.5);

      const rounded = field(harness, "dsh-webui-transition-global-opacityFrom");
      await changeValue(rounded, "0.456");
      await blur(rounded);
      assert.equal(harness.writes.at(-1).opacityFrom, 0.46);
    } finally {
      await unmount(harness);
    }
  });

  test("非有限数：显示 invalid、不写、失焦回退到已存值", async () => {
    const harness = createHarness({ durationMs: 120 });
    try {
      await renderPage(harness);
      const input = field(harness, "dsh-webui-transition-global-durationMs");
      await changeValue(input, "abc");
      assert.ok(
        harness.container.querySelector('[data-testid="invalid"]'),
        "输入非数字时显示 invalid 提示",
      );
      await blur(input);

      assert.deepEqual(harness.writes, [], "非法值不得写入");
      assert.equal(field(harness, "dsh-webui-transition-global-durationMs").value, "120");
      assert.equal(
        harness.container.querySelector('[data-testid="invalid"]'),
        null,
        "回退后 invalid 提示消失",
      );
    } finally {
      await unmount(harness);
    }
  });

  test("空串提交为自动（null），徽标消失", async () => {
    const harness = createHarness({ durationMs: 120 });
    try {
      await renderPage(harness);
      assert.ok(harness.container.querySelector('[data-testid="overridden"]'));

      const input = field(harness, "dsh-webui-transition-global-durationMs");
      await changeValue(input, "");
      await blur(input);

      assert.equal(harness.writes.length, 1);
      assert.equal(harness.writes[0].durationMs, null);
      assert.equal(
        harness.container.querySelector('[data-testid="overridden"]'),
        null,
        "自动值不再显示徽标",
      );
    } finally {
      await unmount(harness);
    }
  });

  test("重置按钮把字段改为自动（null）", async () => {
    const harness = createHarness({ durationMs: 120 });
    try {
      await renderPage(harness);
      const reset = harness.container.querySelector('[data-testid="reset"]');
      assert.ok(reset, "有值时显示重置按钮");
      await act(async () => {
        reset.click();
      });

      assert.equal(harness.writes.at(-1).durationMs, null);
      assert.equal(harness.stored().durationMs, null);
      assert.equal(
        harness.container.querySelector('[data-testid="reset"]'),
        null,
        "重置后按钮消失",
      );
    } finally {
      await unmount(harness);
    }
  });
});

describe("createSettingsPage：缓动曲线", () => {
  test("EASING_PRESETS 与冻结契约一致", () => {
    assert.deepEqual(
      EASING_PRESETS.map((preset) => ({ key: preset.key, value: preset.value })),
      CONTRACT_PRESETS,
      "预设 key 与曲线串是 §2.4 冻结值",
    );
  });

  test("合法缓动失焦提交：写入全局 easing 并 emit", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);
      const input = field(harness, "dsh-webui-transition-global-easing");
      await changeValue(input, EASING);
      await blur(input);

      assert.equal(harness.writes.length, 1);
      assert.equal(harness.writes[0].easing, EASING);
      assert.equal(harness.stored().easing, EASING);
      assert.deepEqual(harness.emits[0], harness.writes[0], "提交后广播同一份设置");
      assert.equal(field(harness, "dsh-webui-transition-global-easing").value, EASING);
      assert.ok(easingOverridden(harness, "global"), "有值时显示「已自定义」徽标");
      const reset = valueField(harness, "dsh-webui-transition-global-easing").querySelector(
        '[data-testid="reset"]',
      );
      assert.ok(reset, "有值时显示「改为自动」按钮");
      assert.equal(reset.textContent, "useAuto");
      assert.equal(
        hintText(harness, "dsh-webui-transition-global-easing"),
        "easingHostHint",
        "有值时仍显示 hint",
      );
    } finally {
      await unmount(harness);
    }
  });

  test("Enter 提交：分表面缓动写入对应 surfaces 组", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);
      await clickTarget(harness, "menu");
      const input = field(harness, "dsh-webui-transition-menu-easing");
      await changeValue(input, "ease-out");
      await pressEnter(input);

      assert.equal(harness.writes.length, 1);
      assert.equal(harness.writes[0].surfaces.menu.easing, "ease-out");
      assert.equal(harness.writes[0].easing, null, "全局缓动不受分表面提交影响");
      assert.equal(field(harness, "dsh-webui-transition-menu-easing").value, "ease-out");
      assert.ok(easingOverridden(harness, "menu"));
    } finally {
      await unmount(harness);
    }
  });

  test("非法缓动：即时标红、失焦不写并回退已存值、提示消失", async () => {
    const harness = createHarness({ easing: "ease-in" });
    try {
      await renderPage(harness);
      const input = field(harness, "dsh-webui-transition-global-easing");
      await changeValue(input, "banana");
      assert.ok(invalidIn(harness, "dsh-webui-transition-global-easing"), "非法输入立即标红");

      await blur(input);
      assert.deepEqual(harness.writes, [], "非法值不得写入");
      assert.deepEqual(harness.emits, [], "非法值不得广播");
      assert.equal(field(harness, "dsh-webui-transition-global-easing").value, "ease-in");
      assert.equal(
        invalidIn(harness, "dsh-webui-transition-global-easing"),
        null,
        "回退后 invalid 提示消失",
      );
      assert.equal(hintText(harness, "dsh-webui-transition-global-easing"), "easingHostHint");
    } finally {
      await unmount(harness);
    }
  });

  test("空串提交：已存缓动变 null（自动），徽标消失", async () => {
    const harness = createHarness({ easing: EASING });
    try {
      await renderPage(harness);
      assert.ok(easingOverridden(harness, "global"));

      const input = field(harness, "dsh-webui-transition-global-easing");
      await changeValue(input, "");
      await blur(input);

      assert.equal(harness.writes.length, 1);
      assert.equal(harness.writes[0].easing, null);
      assert.equal(harness.stored().easing, null);
      assert.equal(field(harness, "dsh-webui-transition-global-easing").value, "");
      assert.equal(easingOverridden(harness, "global"), null, "自动值不再显示徽标");
    } finally {
      await unmount(harness);
    }
  });

  test("四个预设按钮逐一点击：写入对应曲线串并 emit", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);
      for (const preset of CONTRACT_PRESETS) {
        const button = presetButton(harness, "global", preset.key);
        assert.equal(
          button.id,
          "dsh-webui-transition-global-easing-preset-" + preset.key,
          "预设按钮 id 带目标与 key",
        );
        await clickNode(button);

        assert.equal(harness.writes.at(-1).easing, preset.value, `预设 ${preset.key} 写入对应曲线串`);
        assert.equal(harness.emits.at(-1).easing, preset.value, `预设 ${preset.key} 广播`);
        assert.equal(field(harness, "dsh-webui-transition-global-easing").value, preset.value);
        assert.ok(easingOverridden(harness, "global"));
      }
    } finally {
      await unmount(harness);
    }
  });

  test("切换目标后缓动字段值与提示跟随各自设置", async () => {
    const harness = createHarness({
      easing: "ease-out",
      surfaces: { menu: { easing: "steps(4, end)" } },
    });
    try {
      await renderPage(harness);

      const assertTarget = (target, expected, hintKey, overridden) => {
        const id = "dsh-webui-transition-" + target + "-easing";
        assert.equal(field(harness, id).value, expected, `${target} 缓动初值`);
        assert.equal(hintText(harness, id), hintKey, `${target} 缓动提示`);
        assert.equal(!!easingOverridden(harness, target), overridden, `${target} 徽标`);
        for (const preset of EASING_PRESETS) presetButton(harness, target, preset.key);
      };

      assertTarget("global", "ease-out", "easingHostHint", true);
      await clickTarget(harness, "menu");
      assertTarget("menu", "steps(4, end)", "easingGlobalHint", true);
      await clickTarget(harness, "dialog");
      assertTarget("dialog", "", "easingGlobalHint", false);
      await clickTarget(harness, "mask");
      assertTarget("mask", "", "easingGlobalHint", false);

      assert.deepEqual(harness.writes, [], "切换目标不应写设置");
      assert.deepEqual(harness.emits, [], "切换目标不应广播设置");
    } finally {
      await unmount(harness);
    }
  });
});

describe("createSettingsPage：菜单模糊半径字段", () => {
  test("菜单目标渲染五个字段：动画时长 → 初始缩放 → 透明度起点 → 模糊半径 → 缓动曲线", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);
      await clickTarget(harness, "menu");

      assert.deepEqual(
        [...harness.container.querySelectorAll('[data-testid="value-field"]')].map((node) =>
          node.getAttribute("data-id"),
        ),
        [
          "dsh-webui-transition-menu-durationMs",
          "dsh-webui-transition-menu-scaleFrom",
          "dsh-webui-transition-menu-opacityFrom",
          MENU_BLUR_ID,
          "dsh-webui-transition-menu-easing",
        ],
        "模糊半径在透明度起点与缓动曲线之间",
      );
      assert.equal(
        harness.container.querySelectorAll('[data-testid="value-field"]').length,
        5,
        "菜单目标共五个字段",
      );
    } finally {
      await unmount(harness);
    }
  });

  test("模糊字段：label / hint / placeholder / 默认空串且无徽标", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);
      await clickTarget(harness, "menu");

      assert.equal(fieldLabelText(harness, MENU_BLUR_ID), "blur");
      assert.equal(hintText(harness, MENU_BLUR_ID), "blurHint");
      assert.equal(field(harness, MENU_BLUR_ID).getAttribute("placeholder"), "auto");
      assert.equal(field(harness, MENU_BLUR_ID).value, "", "默认自动 = 空串");
      assert.equal(
        valueField(harness, MENU_BLUR_ID).querySelector('[data-testid="overridden"]'),
        null,
        "自动值不显示「已自定义」徽标",
      );
      assert.equal(
        valueField(harness, MENU_BLUR_ID).querySelector('[data-testid="reset"]'),
        null,
        "自动值不显示「改为自动」按钮",
      );
    } finally {
      await unmount(harness);
    }
  });

  test("全局 / 对话框 / 遮罩三个目标不渲染模糊字段", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);

      const assertNoBlur = (target) => {
        assert.deepEqual(
          [...harness.container.querySelectorAll('[data-testid="value-field"]')].map((node) =>
            node.getAttribute("data-id"),
          ),
          [
            "dsh-webui-transition-" + target + "-durationMs",
            "dsh-webui-transition-" + target + "-scaleFrom",
            "dsh-webui-transition-" + target + "-opacityFrom",
            "dsh-webui-transition-" + target + "-easing",
          ],
          `${target} 仍是四个字段，不含模糊半径`,
        );
        assert.equal(
          harness.container.querySelector("#dsh-webui-transition-" + target + "-blurPx"),
          null,
          `${target} 不得渲染模糊字段`,
        );
      };

      assertNoBlur("global");
      await clickTarget(harness, "dialog");
      assertNoBlur("dialog");
      await clickTarget(harness, "mask");
      assertNoBlur("mask");

      assert.deepEqual(harness.writes, [], "查看目标不写设置");
      assert.deepEqual(harness.emits, [], "查看目标不广播设置");
    } finally {
      await unmount(harness);
    }
  });
});

describe("createSettingsPage：模糊半径提交", () => {
  test("合法值 10：写入 surfaces.menu.blurPx 并 emit 一次", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);
      await clickTarget(harness, "menu");
      const input = field(harness, MENU_BLUR_ID);
      await changeValue(input, "10");
      await blur(input);

      assert.equal(harness.writes.length, 1);
      assert.equal(harness.writes[0].surfaces.menu.blurPx, 10);
      assert.equal(harness.stored().surfaces.menu.blurPx, 10);
      assert.deepEqual(harness.emits[0], harness.writes[0], "提交后广播同一份设置");
      assert.equal(harness.emits.length, 1, "只广播一次");
      assert.equal(field(harness, MENU_BLUR_ID).value, "10");
      assert.ok(
        valueField(harness, MENU_BLUR_ID).querySelector('[data-testid="overridden"]'),
        "有值时显示「已自定义」徽标",
      );
      const reset = valueField(harness, MENU_BLUR_ID).querySelector('[data-testid="reset"]');
      assert.ok(reset, "有值时显示「改为自动」按钮");
      assert.equal(reset.textContent, "useAuto");
    } finally {
      await unmount(harness);
    }
  });

  test("按 SETTINGS_RANGES.blurPx 取整并 clamp：99 → 40、-1 → 0", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);
      await clickTarget(harness, "menu");

      const high = field(harness, MENU_BLUR_ID);
      await changeValue(high, "99");
      await blur(high);
      assert.equal(harness.writes.length, 1);
      assert.equal(harness.writes[0].surfaces.menu.blurPx, 40, "上界 clamp 到 40");
      assert.equal(field(harness, MENU_BLUR_ID).value, "40");

      const low = field(harness, MENU_BLUR_ID);
      await changeValue(low, "-1");
      await blur(low);
      assert.equal(harness.writes.length, 2);
      assert.equal(harness.writes[1].surfaces.menu.blurPx, 0, "下界 clamp 到 0");
      assert.equal(field(harness, MENU_BLUR_ID).value, "0");
    } finally {
      await unmount(harness);
    }
  });

  test("非数字：显示 invalid、不写、不失焦回退到已存值", async () => {
    const harness = createHarness({ surfaces: { menu: { blurPx: 6 } } });
    try {
      await renderPage(harness);
      await clickTarget(harness, "menu");
      assert.equal(field(harness, MENU_BLUR_ID).value, "6");

      const input = field(harness, MENU_BLUR_ID);
      await changeValue(input, "abc");
      assert.ok(invalidIn(harness, MENU_BLUR_ID), "非数字输入立即标红");
      await blur(input);

      assert.deepEqual(harness.writes, [], "非法值不得写入");
      assert.deepEqual(harness.emits, [], "非法值不得广播");
      assert.equal(field(harness, MENU_BLUR_ID).value, "6", "失焦回退为已存值");
      assert.equal(invalidIn(harness, MENU_BLUR_ID), null, "回退后 invalid 提示消失");
    } finally {
      await unmount(harness);
    }
  });

  test("空串提交为自动（null），徽标与「改为自动」消失", async () => {
    const harness = createHarness({ surfaces: { menu: { blurPx: 6 } } });
    try {
      await renderPage(harness);
      await clickTarget(harness, "menu");
      assert.ok(valueField(harness, MENU_BLUR_ID).querySelector('[data-testid="overridden"]'));

      const input = field(harness, MENU_BLUR_ID);
      await changeValue(input, "");
      await blur(input);

      assert.equal(harness.writes.length, 1);
      assert.equal(harness.writes[0].surfaces.menu.blurPx, null);
      assert.equal(harness.stored().surfaces.menu.blurPx, null);
      assert.deepEqual(harness.emits[0], harness.writes[0]);
      assert.equal(field(harness, MENU_BLUR_ID).value, "");
      assert.equal(
        valueField(harness, MENU_BLUR_ID).querySelector('[data-testid="overridden"]'),
        null,
        "自动值不再显示徽标",
      );
      assert.equal(
        valueField(harness, MENU_BLUR_ID).querySelector('[data-testid="reset"]'),
        null,
        "自动值不再显示「改为自动」按钮",
      );
    } finally {
      await unmount(harness);
    }
  });

  test("「改为自动」按钮把已存模糊半径改为 null", async () => {
    const harness = createHarness({ surfaces: { menu: { blurPx: 12 } } });
    try {
      await renderPage(harness);
      await clickTarget(harness, "menu");

      const reset = valueField(harness, MENU_BLUR_ID).querySelector('[data-testid="reset"]');
      assert.ok(reset, "有值时显示「改为自动」按钮");
      await clickNode(reset);

      assert.equal(harness.writes.length, 1);
      assert.equal(harness.writes[0].surfaces.menu.blurPx, null);
      assert.equal(harness.stored().surfaces.menu.blurPx, null);
      assert.deepEqual(harness.emits[0], harness.writes[0]);
      assert.equal(field(harness, MENU_BLUR_ID).value, "");
    } finally {
      await unmount(harness);
    }
  });

  test("与已存值相同：只规范化草稿，不写 storage、不广播", async () => {
    const harness = createHarness({ surfaces: { menu: { blurPx: 12 } } });
    try {
      await renderPage(harness);
      await clickTarget(harness, "menu");
      assert.equal(field(harness, MENU_BLUR_ID).value, "12");

      const same = field(harness, MENU_BLUR_ID);
      await changeValue(same, "12");
      await blur(same);
      assert.deepEqual(harness.writes, []);
      assert.deepEqual(harness.emits, []);
      assert.equal(field(harness, MENU_BLUR_ID).value, "12");

      // 12.4 取整后等于 12：仍不写，草稿被规范化为已存值的文本。
      const rounded = field(harness, MENU_BLUR_ID);
      await changeValue(rounded, "12.4");
      await blur(rounded);
      assert.deepEqual(harness.writes, [], "取整后与已存值相同，不得写入");
      assert.deepEqual(harness.emits, []);
      assert.equal(field(harness, MENU_BLUR_ID).value, "12", "草稿规范化为规范文本");
    } finally {
      await unmount(harness);
    }
  });
});

describe("createSettingsPage：跨标签同步", () => {
  test("storage 事件（key 为 SETTINGS_KEY 或 null）刷新字段，其它 key 忽略", async () => {
    const harness = createHarness();
    try {
      await renderPage(harness);

      harness.setStored({ durationMs: 300 });
      await dispatchStorage(SETTINGS_KEY);
      assert.equal(field(harness, "dsh-webui-transition-global-durationMs").value, "300");

      harness.setStored({ durationMs: 50 });
      await dispatchStorage("some.other.key");
      assert.equal(
        field(harness, "dsh-webui-transition-global-durationMs").value,
        "300",
        "其它 key 不应刷新",
      );

      await dispatchStorage(null);
      assert.equal(
        field(harness, "dsh-webui-transition-global-durationMs").value,
        "50",
        "key 为 null（clear）时也刷新",
      );
    } finally {
      await unmount(harness);
    }
  });

  test("storage 同步会清理正在编辑的草稿", async () => {
    const harness = createHarness({ durationMs: 120 });
    try {
      await renderPage(harness);
      await changeValue(field(harness, "dsh-webui-transition-global-durationMs"), "900");
      harness.setStored({ durationMs: 400 });
      await dispatchStorage(SETTINGS_KEY);
      assert.equal(field(harness, "dsh-webui-transition-global-durationMs").value, "400");
    } finally {
      await unmount(harness);
    }
  });
});
