/**
 * test/utils.test.mjs — 通用小工具单测。
 *
 * 当前覆盖 v2.1.2 的 `visualSurface`（.agents/v2/v2.1.2/anim-scope.md §3.1.1）：
 * 动画目标从 role 元素上溯到宿主菜单视觉卡 `[data-menu-material]`。
 */

import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";

import { visualSurface } from "../src/utils.js";
import { disposeEnvironment, document, resetEnvironment } from "./helpers/env.mjs";

beforeEach(() => {
  resetEnvironment();
});

after(() => {
  disposeEnvironment();
});

describe("visualSurface：视觉卡解析", () => {
  test("卡内元素：返回最近的 [data-menu-material] 祖先", () => {
    const card = document.createElement("div");
    card.setAttribute("data-menu-material", "");
    const rows = document.createElement("div");
    rows.setAttribute("role", "menu");
    card.append(rows);

    assert.equal(visualSurface(rows), card);
  });

  test("元素自身即卡：返回自身", () => {
    const card = document.createElement("div");
    card.setAttribute("data-menu-material", "");

    assert.equal(visualSurface(card), card);
  });

  test("无该标记：返回元素自身", () => {
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");

    assert.equal(visualSurface(menu), menu);
  });

  test("非元素：返回 null", () => {
    assert.equal(visualSurface(null), null);
    assert.equal(visualSurface(undefined), null);
    assert.equal(visualSurface(document.createTextNode("x")), null);
    assert.equal(visualSurface({}), null);
  });
});
