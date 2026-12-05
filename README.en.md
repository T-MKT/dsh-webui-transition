<div align="center">
<img src="assets/icons/logo.png" alt="dsh-webui-transition logo" width="96" height="96" />
<h1>dsh-webui-transition</h1>
</div>

<div align="center">

[![npm version](https://img.shields.io/npm/v/@tak1208/dsh-webui-transition)](https://www.npmjs.com/package/@tak1208/dsh-webui-transition)
[![CI](https://github.com/T-MKT/dsh-webui-transition/actions/workflows/ci.yml/badge.svg)](https://github.com/T-MKT/dsh-webui-transition/actions/workflows/ci.yml)

</div>

<div align="center">
Adds open/close transitions to the dropdown menus, lists, and `role="dialog"` surfaces of the <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> Web GUI.
</div>

---

Since v0.3.0 the animation is **origin-aware**: when the trigger element can be inferred, the popup scales from the **trigger's nearest edge/point** as `transform-origin`; the exit reuses the origin cached on entry. When no trigger can be inferred, the configured fallback applies: **fade only** (default) or **pointer origin**.

Since v1.0.0 the settings panel does a **center-origin scale**: it scales from its own center as `transform-origin` + fades in, independent of any trigger.

Since v1.1.0 the animation **duration, initial scale, and opacity start** are all configurable (global defaults with per-surface overrides, applied immediately).

Since v2.0.0 the configuration form is embedded in **Plugins**: open the sidebar's Plugins page → open the **Web UI transitions** entry in the list to configure it.

Since v2.1.0 the animation **easing curve** is configurable (global defaults with per-surface overrides, preset buttons plus custom CSS easing); all four semantic surfaces are treated equally and dialogs no longer have a dedicated curve.

Since v2.1.0 the open and close of **menus and lists** can be layered with a **blur**: with a blur radius of 0–40 px, entry goes from that radius to sharp and exit from sharp to that radius; when unset or `0`, no blur frames are produced and the visuals stay exactly as before. The blur applies to menus and lists only — dialogs and masks have neither the field nor a global blur layer.

Since v2.1.2 `role="dialog"` surfaces pick their origin by **shape**: modal cards with a sibling host mask (the settings panel, the install/update wizards in Plugins, the directory picker, risk confirmations) and full-screen overlays covering the viewport (the image lightbox, PlatformOverlay) scale from their own center; anchored popovers (statistics bubbles, turn usage, context metering, the schedule picker, the subagent switcher, the missing-font notice, file-search settings, approval warnings) keep the trigger-based origin.

## Scope

It only takes over the menus, lists, and `role="dialog"` surfaces the host does not animate, covering both enter and exit:

| Surface | Semantic selector | Enter | Exit |
| --- | --- | --- | --- |
| Dropdown menus (including the model menu inside Settings) | `role="menu"`, `role="listbox"` | Scales from the trigger's nearest edge/point (`.98`) + fades in, about 150ms by default, configurable; the animation scope is the **whole visual card** (walks up to `[data-menu-material]`, the host's `MenuSurface`), so a role nested inside the card still transitions as one card | Reuses the entry origin, mirrored |
| Modal cards | `role="dialog"` + sibling host mask (`aria-hidden="true"`, class containing `mask`, no role, a sibling element) | Scales from its own center (`.98`) + fades in (about 220ms by default, configurable), independent of any trigger; covers the settings panel, the install/update wizards in Plugins, the directory picker, and risk confirmations; the sibling mask fades in as its own surface | Mirrored |
| Full-screen overlays (the image lightbox, PlatformOverlay) | `role="dialog"` whose rect covers the client viewport (both axes within 1px) | Scales from its own center (`.98`) + fades in (about 220ms by default, configurable), independent of any trigger | Mirrored |
| Anchored popovers (statistics bubbles, turn usage, context metering, the schedule picker, the subagent switcher, the missing-font notice, file-search settings, approval warnings) | `role="dialog"` with neither a sibling mask nor viewport coverage | Scales from the trigger (`.98`) + fades in (about 220ms by default, configurable) | Reuses the entry origin, mirrored |

- **Origin-aware**: the trigger is inferred in priority order — DOM adjacency (submenu / non-portal wrapper) → `aria-controls` → `[aria-expanded="true"][aria-haspopup]` (24px adjacency gate + 1400px distance cap) → most recent pointer target (within 2.5s) → keyboard focus. When nothing can be inferred, the configured fallback applies.
- **Surface-level origin marker (opt-in)**: a plugin that owns a surface may set `data-dsh-transition-origin="center"` on it; the animation code then **unconditionally** uses the surface's own center as `transform-origin`, skipping trigger inference and the fallback. This plugin no longer marks any surface automatically (the settings panel is now covered by the dialog shape rules above); the contract remains for other plugins and future use.
- **Fallback modes**: `Fade only` (default, no geometry at all) or `Pointer origin` (scale from the most recent pointer position); if neither is available it still degrades to fade only. The fallback affects menus, lists, and anchored popovers only; the center path of modal cards and full-screen overlays does not consume this setting.
- Duration is read from the host tokens (`--ds-transition-duration`, `--ds-transition-duration-fast`) and clamped; easing defaults to `--ds-ease-in-out`. All of these defaults can be overridden in the settings page (see below).
- The host unmounts these nodes instantly on close, so exit uses a "ghost copy": an `inert` clone is inserted back in place and removed once the animation settles. It intercepts no input and stays out of the accessibility tree.
- Each element animates once per frame, so duplicate triggers do not replay it.

## Settings

The configuration form is embedded in the plugin manager: **Plugins (sidebar) → Web UI transitions → detail page**, below the plugin description.

| Setting | Values | Default | Meaning |
| --- | --- | --- | --- |
| Fallback when no anchor is found | `Fade only` / `Pointer origin` | `Fade only` | How a popup enters when its trigger cannot be inferred |
| Duration | integer 0–1000 ms | Auto | Transition duration; `0` disables transitions for that surface group |
| Initial scale | 0.5–1.0 (two decimals) | Auto | Start of the entry scale; `1` means no scaling |
| Opacity start | 0–1.0 (two decimals) | Auto | Start of the entry opacity; `0` means fully transparent. Closing always fades to `0` and ignores this value |
| Blur radius | integer 0–40 px | Auto | Blur radius for menus and lists on enter and exit; `0` or auto means no blur, entry goes from blurred to sharp and exit the other way round. Menus and lists only |
| Easing curve | a CSS easing keyword / `cubic-bezier(...)` / `steps(...)` | Auto | Transition easing; empty reads the host `--ds-ease-in-out` |

Animation parameters have two layers: **global** and **per surface group** (menus & lists / dialogs / masks; "menus & lists" covers both `role="menu"` and `role="listbox"`).

- **Priority**: surface value → global value → built-in default. An empty surface field follows the global value; an empty global field keeps the previous behaviour: duration from the host token (`--ds-transition-duration` / `--ds-transition-duration-fast`) clamped per surface, scale/opacity from built-in defaults (menus and dialogs 0.98, masks 1; opacity starts at 0), easing from the host `--ds-ease-in-out`. All four targets are treated equally: dialogs have no dedicated curve. **There is no global blur layer**: the blur radius appears only on the ‘Menus & lists’ target; dialogs and masks have no such field.
- An explicitly configured duration is validated against 0–1000 ms and does **not** use the per-surface 120–240 ms clamp; `0` disables both enter and exit transitions for that surface group.
- **Mask exception**: a full-screen mask entering from `scale(<1)` exposes the page edges, so the global scale does not apply to masks (masks stay fixed at 1); only an explicit mask scale overrides that.
- The easing curve has four presets (Linear / Standard / Decelerate / Emphasized) that fill the field in one click; any valid CSS easing can also be typed. Invalid input is not written and reverts on blur.
- Leaving a field empty means automatic; commit on blur or Enter; non-numeric / invalid easing input is not written and reverts on blur; the "restore to automatic" button resets one field to automatic.
- `prefers-reduced-motion` outranks settings: when it is on, every transition duration becomes 0.
- Storage: `localStorage` key `dsh.webui-transition.settings.v1`, JSON such as:

```json
{
  "fallback": "fade",
  "durationMs": null,
  "scaleFrom": 0.96,
  "opacityFrom": null,
  "easing": null,
  "surfaces": {
    "menu": { "durationMs": 120, "scaleFrom": null, "opacityFrom": null, "easing": "cubic-bezier(.4, 0, .2, 1)", "blurPx": 6 },
    "dialog": { "durationMs": null, "scaleFrom": null, "opacityFrom": null, "easing": null },
    "mask": { "durationMs": null, "scaleFrom": null, "opacityFrom": null, "easing": null }
  }
}
```

- Same-tab changes take effect immediately through a Cordis event; cross-tab changes fall back to the `storage` event; no restart is needed.
- **Before any setting is saved, the plugin runs normally with automatic parameters**; the configuration form is only an optional UI entry.
- Browser "clear browsing data / site data", closing incognito, changing origin (port/host), or switching browser/profile all clear the setting; the only consequence is falling back to automatic parameters, and the plugin keeps working.
- Older plugin versions (v1.0.0 and earlier) drop the new fields when they write settings back; this is a known and accepted degradation (the key stays `…v1` and no migration is performed).

## Installation

This repository is a dsh bundle: the root `package.json` declares `dsh.bundle.patch` (the Loader inserts one plugin row) and `dsh.client` (browser half, pointing at the build artifact `client.js`, classic script). The repository is a single package with no workspace dependency.
Compatible with dsh `0.2.3-alpha.1` and above.

### Install from npm

You can install it by entering `@tak1208/dsh-webui-transition` in DSH's plugin add page.

Or add it from the DSH command line:

```bash
dsh plugin --profile web add @tak1208/dsh-webui-transition
```


Uninstall: `dsh plugin --profile web remove @tak1208/dsh-webui-transition`.

### Install from source (during development)

This repository is a single package (with no workspace dependency), so the repository's absolute path can be installed into a profile directly:

1. Run `pnpm install && pnpm build` to generate `client.js`;
2. `dsh plugin --profile web add link:/path/to/dsh-webui-transition`;
3. Refresh the GUI page and it takes effect.

## Opting Out

Set `data-dsh-transition="off"` on any UI element or one of its ancestors and the whole subtree is left untouched (no enter animation, no exit ghost):

```html
<div data-dsh-transition="off">
  <div role="menu">…</div>
</div>
```

The attribute can also be added or removed at runtime.

## Reduced Motion

When the system "Reduce motion" setting is on (`prefers-reduced-motion: reduce`), no animation plays and no ghost node is created. Turning it on at runtime immediately cancels animations that are playing and removes exit ghosts; after that, new animations automatically stay off, and they resume once the setting is turned off.

## Known Limitations

- Only two semantic surface types: dropdown menus / lists and `role="dialog"` panels (split by shape into modal cards, full-screen overlays, and anchored popovers). No tab switching, toggles, or indicator bars inside Settings, and no menu pagination.
- No platform-native approach (CSS Anchor Positioning / View Transitions / full-rect clip-path morph), no FLIP, and no surfaces inside iframes or Shadow DOM.
- Apart from the plugin detail page's configuration form (`plugins.bundle.config`), it registers no other slots; the animation side is observation + WAAPI only.
- Coverage depends on the host's semantic DOM (`role="menu"`, `role="listbox"`, `role="dialog"`, plus whether a dialog has a sibling mask or covers the viewport); changes to that structure affect coverage.
- Trigger inference is heuristic: it keeps a 2.5s freshness window, a 24px adjacency gate, and a 1400px distance cap; when it cannot be sure it prefers the fallback over guessing.
- A glass surface's `backdrop-filter` (such as the menu's `.material` layer) stays blurred throughout the transition: the menu's fade is applied to its direct children and exit ghosts no longer strip `backdrop-filter`, so the page backdrop is sampled for the whole enter/exit animation.
- When the glass layer lives on a `::before` / `::after` pseudo-element, the plugin animates the pseudo-element's own opacity and keeps only scaling and shadow on the surface, so the blur holds during the animation; where WAAPI's `pseudoElement` option is unsupported (older non-Chromium implementations) that glass layer does not fade, but the blur still holds for the whole transition. Panels whose glass sits on the element itself (such as the context usage panel) keep their existing whole-surface fade.
- The menu container's `box-shadow` (the host elevation shadow) fades in/out together with the animation, so there is no "outline-only" frame at the start and no shadow left behind once the content has faded out.
- If a direct child of the menu carries its own host CSS animation, the plugin briefly overrides its `opacity` (the fill is released when the animation settles); this only affects the edge case where the host animates a child's `opacity`.
- The open/close blur lands on the **direct child elements** of menus and lists (the layer that already fades: the glass layer itself or a sibling of it), never on the surface element; `filter` would make the surface a backdrop root and break the child glass layer's `backdrop-filter` during the animation. `filter` does not clip, so the blurred pixels spill slightly past the menu's rounded corners; the child's opacity starts low on entry, so the spill fades with it.
- The animation scope of a menu is the whole visual card: when the role sits inside the card (search menus, the workspace picker, the picker inside the chat-import dialog), the plugin walks up from the role element to the nearest `[data-menu-material]` (the host's `MenuSurface`), scales the whole card and fades its direct children in; third-party menu cards without that marker fall back to animating the role element itself. Role toggles inside the card (empty results ↔ results) only fade the content layer and do not replay the whole card.
- If a direct child of the host already carries its own `filter`, that property is briefly overridden during the blur animation and released when the animation is cancelled.
- Full-screen dialogs that are themselves the mask (the image lightbox, PlatformOverlay, the settings panel on narrow screens) may show about 1% of the page edge around them during the scale animation; this is deliberate and accepted.
- DSH's `useDocumentPortal` renders panels inside a body-level `div[data-document-portal]` (`display: contents`); React removes that wrapper first and only then detaches the panel from the already-detached wrapper, so observers only see the emptied wrapper. The plugin records surfaces per wrapper on entry and recovers the exit ghost from it; otherwise panels portaled this way (such as the settings panel) would disappear instantly on close.

## Architecture and Development

The repository is a single package, one dsh bundle + one client plugin. The source is a set of ESM modules under `src/`, one responsibility per file:

- `defs.js` (constants and the `SURFACE_DEFS` surface descriptors, including the surface origin policy `origin`: trigger / center, and `surfaceDefFor`)
- `utils.js` (shared small utilities)
- `policy.js` (createPolicy: token / reduced-motion / reads settings to compute the final duration, geometry, and easing)
- `tracker.js` (surface state machine and DOM classification; exports `findMask` for the runtime's modal-card test)
- `gate.js` (WAAPI / CSS animation / CSS transition conflict gate)
- `settings.js` (localStorage settings contract: fallback mode + adjustable parameters (duration / initial scale / opacity start / easing curve, with an extra blur radius for menus and lists) + per-surface groups, with per-field normalisation and clamping)
- `settings-page.js` (the React configuration page: `SegmentedControl` fallback mode + `SegmentedTabs` global / per-surface targets + `SettingsValueField` numeric fields dispatched by target (menus and lists get an extra blur radius) and the easing field + easing preset buttons)
- `settings-locale.js` (zh/en copy for the configuration page)
- `origin.js` (interaction capture, trigger resolution, and origin geometry)
- `marker.js` (surface-level center-origin marker contract: opt-in, this plugin no longer marks automatically; a hit always takes the center, plus the center geometry)
- `frames.js` (pure keyframe functions, including origin-aware geometry, the pseudo-element glass split, blur frames, and timing overrides)
- `runtime.js` (observation, batching, enter animations, and exit ghosts; dialogs pick the center or trigger origin by shape; recovers exit ghosts for detached document-portal wrappers)
- `browser.js` (the single entry: runtime + configuration page registration). The entry is bundled by esbuild to cjs and wrapped in `__ModuleLoader__.load({ id, factory })`, producing the classic script `client.js` at the repository root.

`client.js` is a build artifact generated by `pnpm build`; **do not edit it by hand**. Change the implementation under `src/` and rebuild.

```bash
pnpm install
pnpm build   # the single client.js artifact
pnpm test    # pretest builds first, then runs node --test
```

Tests use Node's built-in `node --test` with `jsdom`: `test/helpers/env.mjs` sets up jsdom plus fake `__ModuleLoader__`, fake `animate`, fake storage, and other fixtures; each `src/` module has its own test file. `runtime.test.mjs` covers dialog origin by shape plus the opt-in marker, `bundle.test.mjs` smoke-tests the build artifact for the classic contract and the `apply` wiring (three effects), and `settings-page.test.mjs` covers configuration-page rendering, field commits, and cross-tab sync.

## Publishing

Single-package release: run `pnpm publish`; when npm's 2FA web authentication is needed, `pnpm pack` followed by `npm publish <tarball>`. Confirm `client.js` is rebuilt and matches the commit before publishing.

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs on pull requests and pushes to `main` / `feat/**`: `pnpm install --frozen-lockfile` → `pnpm build` → `pnpm test` → verify `client.js` matches the commit. It does not install dsh, publish, or use secrets.

## License

[MIT](./LICENSE) © tak1208
