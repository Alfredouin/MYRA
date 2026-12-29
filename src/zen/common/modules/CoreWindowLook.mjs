// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * Skins, the toolbar's layout and the layouts' names.
 * Each part is started by gZenUIManager, which is `this` in it.
 */

import { isSideSkin } from "chrome://browser/content/zen-components/CoreMasterColor.sys.mjs";

/**
 * The browser top shape (4 Dec 2026), tabs on top only: the page runs to the
 * window's edges (no frame around it) under the two top rows, whose
 * heights are settings.
 */
/**
 * 2.19 recording: the address row's buttons can be arranged by hand
 * (Settings > Top Bar > Toolbar): their order, left or right of the
 * address, shown or hidden, and the thin line as an item of its own.
 * Pref core.top.toolbar-layout = [{id, pos, hidden, size, gap}]; its default is
 * the row's usual places. A button that is not in it goes to the far right.
 * `hidden` counts everywhere: tabs on top or on the side, and with a skin
 * (29 Dec, 10.28 recording; Settings > Window > Buttons).
 */
export function initCoreToolbarLayout() {
  const PREF = "core.top.toolbar-layout";
  const root = document.documentElement;
  const target = document.getElementById("nav-bar-customization-target") ?? document.getElementById("nav-bar");
  if (!target) {
    return;
  }
  const line = document.createXULElement("hbox");
  line.id = "core-nav-line";
  line.setAttribute("label", "Line");
  target.append(line);
  const style = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
  style.id = "core-toolbar-layout-style";
  root.append(style);
  const NAMES = {
    "core-top-space-button": "Space picture",
    "core-nav-line": "Line",
    "back-button": "Back",
    "forward-button": "Forward",
    "stop-reload-button": "Reload",
    "unified-extensions-button": "Extensions",
    "downloads-button": "Downloads",
    "core-top-downloads-button": "Downloads",
    "core-top-panels-button": "Mini Browser",
    "core-top-library-button": "Library",
    "PanelUI-button": "Menu",
    "zen-toggle-compact-mode": "Sidebar",
    "zen-library-button": "Library",
    "zen-create-new-button": "New",
  };
  const layoutNow = () => {
    try {
      return JSON.parse(Services.prefs.getStringPref(PREF, ""));
    } catch (e) {
      console.error(e);
      return [];
    }
  };
  // The menu and the sidebar's own buttons can only be shown or hidden.
  const fixed = () => (root.hasAttribute("core-top-tabs") ? ["PanelUI-button"] : ["zen-library-button", "zen-create-new-button"]).map(id => document.getElementById(id)).filter(Boolean);
  // Some buttons are only for tabs on top, or wait for something (extensions).
  const isHere = el => window.getComputedStyle(el).display != "none" || (layoutNow().some(i => i.id == el.id && i.hidden) && (root.hasAttribute("core-top-tabs") || !/^core-(top|nav)-/.test(el.id)));
  const items = () =>
    [...target.children, ...fixed()]
      .filter(el => el.id && el.id != "urlbar-container" && !/spring|spacer/i.test(el.localName + el.id) && el.localName != "toolbarspring")
      .map(el => {
        // Its own icon, so Settings shows exactly what you are changing.
        let icon = "";
        let photo = "";
        try {
          const img = el.querySelector(".toolbarbutton-icon") ?? el;
          const li = window.getComputedStyle(img).listStyleImage;
          icon = li && li != "none" ? li : "";
          if (!icon && img.src) icon = `url("${img.src}")`;
          const av = el.querySelector(".ba-space-avatar");
          if (av) {
            const bg = window.getComputedStyle(av).backgroundImage;
            photo = bg && bg != "none" ? bg : "";
          }
        } catch (e) {}
        return {
          id: el.id,
          label: NAMES[el.id] || el.getAttribute("label") || el.getAttribute("tooltiptext") || el.id,
          icon,
          photo,
          here: isHere(el),
          fixed: !target.contains(el),
        };
      });
  window.gCoreToolbarItems = items;
  const apply = () => {
    const layout = layoutNow();
    const K = ":root[core-top-tabs]:not([core-skin], [ba-hide-toolbar]) #nav-bar#nav-bar#nav-bar#nav-bar#nav-bar";
    const css = [
      "#core-nav-line { display: none; }",
      // The room between the two sides (the address floats over it).
      `${K} #nav-bar-customization-target::after { content: ""; flex: 1; }`,
      `${K} #nav-bar-customization-target > * { order: 400; }`,
      `${K} #core-nav-line { display: flex; width: 1px; min-width: 1px; align-self: stretch; margin: 11px 6px !important; background: color-mix(in srgb, var(--dk-text, currentColor) 22%, transparent); }`,
    ];
    // Each button has a place from 0 (far left) to 100 (far right); the
    // address sits at 50. (Older layouts stored a side instead.)
    const posOf = (item, i) => (typeof item.pos == "number" ? item.pos : item.side == "right" ? 60 + i : i);
    const sorted = layout.map((item, i) => ({ item, pos: posOf(item, i), i })).sort((a, b) => a.pos - b.pos || a.i - b.i);
    sorted.forEach(({ item, pos }, i) => {
      const sel = `${K} #${CSS.escape(item.id)}`;
      if (item.size >= 10 && item.size <= 30) {
        css.push(`${sel} .toolbarbutton-icon { width: ${item.size}px !important; height: ${item.size}px !important; }`);
      }
      if (item.hidden) {
        css.push(`:root #${CSS.escape(item.id)} { display: none !important; }`);
        return;
      }
      if (item.gap >= 0 && item.gap <= 24) {
        css.push(`${sel} { margin-inline-end: ${item.gap}px !important; }`);
      }
      css.push(`${sel} { order: ${(pos >= 50 ? 200 : -200) + i}; }`);
    });
    style.textContent = css.join("\n");
  };
  apply();
  Services.prefs.addObserver(PREF, apply);
  window.addEventListener("unload", () => Services.prefs.removeObserver(PREF, apply), { once: true });
}

/**
 * Native Skins (4 Dec 2026): a fixed, finished look for the window.
 * While a skin is on, the look prefs it needs are forced and the user's
 * own values are kept in core.skin.saved, then put back on "No skin".
 * A skin is made for one layout: tabs on top, or in the sidebar (isSideSkin).
 */
export function initCoreSkins() {
  const SKIN = "core.skin", CRISP = "core.crisp", SAVED = "core.skin.saved";
  const FORCED_TOP = { "zen.tabs.vertical": false, "core.top.hide-toolbar": false };
  const FORCED_SIDE = { "zen.tabs.vertical": true, "zen.view.use-single-toolbar": false };
  const LOCKED = new Set([...Object.keys(FORCED_TOP), ...Object.keys(FORCED_SIDE)]);
  for (const sheet of ["core-pinned-seat", "core-native-skins", "core-side-skins"]) {
    try {
      window.windowUtils.loadSheetUsingURIString(
        `chrome://browser/content/zen-styles/${sheet}.css`,
        window.windowUtils.AUTHOR_SHEET
      );
    } catch (e) {
      console.error(e);
    }
  }
  const root = document.documentElement;
  const getB = n => Services.prefs.getPrefType(n) == Services.prefs.PREF_BOOL ? Services.prefs.getBoolPref(n) : null;
  const apply = () => {
    // 9.53 recording: Helium, Noir and Frame were removed; a saved one
    // goes back to No skin (your own look comes back).
    if (["helium", "noir", "frame"].includes(Services.prefs.getStringPref(SKIN, ""))) {
      Services.prefs.clearUserPref(SKIN);
    }
    const skin = Services.prefs.getStringPref(SKIN, "");
    const forced = !skin ? {} : isSideSkin(skin) ? FORCED_SIDE : FORCED_TOP;
    let saved = {};
    try {
      saved = JSON.parse(Services.prefs.getStringPref(SAVED, "") || "{}");
    } catch (e) {
      console.error(e);
    }
    // Your own values: kept for what this skin forces, put back for the rest.
    const keep = {};
    for (const n of Object.keys(forced)) keep[n] = n in saved ? saved[n] : getB(n);
    if (skin) {
      Services.prefs.setStringPref(SAVED, JSON.stringify(keep));
    } else {
      Services.prefs.clearUserPref(SAVED);
    }
    for (const [n, v] of Object.entries(saved)) {
      if (n in forced) continue;
      if (v === null) Services.prefs.clearUserPref(n);
      else if (getB(n) !== v) Services.prefs.setBoolPref(n, v);
    }
    for (const [n, v] of Object.entries(forced)) if (getB(n) !== v) Services.prefs.setBoolPref(n, v);
    if (skin) {
      root.setAttribute("core-skin", skin);
      root.removeAttribute("ba-sel-ink");
      root.removeAttribute("ba-bar-ink");
    } else {
      root.removeAttribute("core-skin");
    }
    root.setAttribute("core-crisp", "");
  };
  const obs = () => apply();
  const lock = () => {
    // Someone tried to change a locked look pref while a skin is on: put it back.
    if (Services.prefs.getStringPref(SKIN, "")) apply();
  };
  // Keep the lock right beside the centred domain: half the text's width.
  const measure = () => {
    if (!root.hasAttribute("core-skin")) return;
    const input = gURLBar?.inputField;
    if (!input) return;
    const c = (measure.c ??= document.createElementNS("http://www.w3.org/1999/xhtml", "canvas")).getContext("2d");
    const cs = getComputedStyle(input);
    c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    // 7 Dec 2026: an emptied field shows its placeholder, centred too; the lock
    // goes beside that (it sat on top of it, measured as no text).
    root.style.setProperty("--k-half", Math.round(c.measureText(input.value || input.placeholder || "").width / 2) + "px");
  };
  // 12 Dec 2026 (7.28 recording): measured again a little later too; the
  // address is filled in after the page changes, and the lock jumped when
  // you clicked the field.
  const later = () => {
    setTimeout(measure, 0);
    setTimeout(measure, 120);
    setTimeout(measure, 400);
  };
  gBrowser.addTabsProgressListener({ onLocationChange: later });
  gBrowser.tabContainer.addEventListener("TabSelect", later);
  gURLBar?.inputField?.addEventListener("blur", later);
  gURLBar?.inputField?.addEventListener("focus", later);
  gURLBar?.inputField?.addEventListener("input", measure);
  // 12 Dec 2026 (8.04 recording): Helium's one row. The tabs start just
  // after the address pill and may reach right up to the first icon on
  // the right (Library, profile, menu…), with no empty space left over.
  const fitHeliumRow = () => {
    if (root.getAttribute("core-skin") != "heliumcompact") {
      root.style.removeProperty("--hc-tabs-pad");
      root.style.removeProperty("--hc-right");
      return;
    }
    const bar = document.getElementById("TabsToolbar")?.getBoundingClientRect();
    const pill = document.getElementById("urlbar-container")?.getBoundingClientRect();
    const icons = [...(document.getElementById("nav-bar-customization-target")?.children ?? []), document.getElementById("PanelUI-button")]
      .filter(e => e && e.id != "urlbar-container" && e.getBoundingClientRect().width > 0 && pill && e.getBoundingClientRect().left > pill.right);
    if (!bar?.width || !pill) {
      return;
    }
    const firstIcon = Math.min(bar.right, ...icons.map(e => e.getBoundingClientRect().left));
    root.style.setProperty("--hc-tabs-pad", Math.round(pill.right - bar.left + 6) + "px");
    root.style.setProperty("--hc-right", Math.round(bar.right - firstIcon + 4) + "px");
  };
  const fitLater = () => requestAnimationFrame(fitHeliumRow);
  new ResizeObserver(fitLater).observe(document.getElementById("nav-bar"));
  new MutationObserver(fitLater).observe(document.getElementById("nav-bar-customization-target"), { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "collapsed"] });
  new MutationObserver(fitLater).observe(root, { attributes: true, attributeFilter: ["core-skin"] });
  window.addEventListener("resize", fitLater);
  fitLater();
  // 6 Dec 2026 (5.06 recording): Graphite's two main colours, chosen on
  // Settings > Skins: the top bar (tab strip, also the address field) and
  // the toolbar (with the tab you are on). Empty = Graphite's own colours.
  // On a light colour the text and icons turn dark so they stay readable.
  const GR_STRIP = "core.skin.graphite.strip";
  const GR_ROW = "core.skin.graphite.toolbar";
  const grHex = n => {
    const v = Services.prefs.getStringPref(n, "");
    return /^#[0-9a-f]{6}$/i.test(v) ? v : "";
  };
  const grLight = hex => {
    const lin = c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const [r, g, b] = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4;
  };
  const applyGraphite = () => {
    const strip = grHex(GR_STRIP);
    const row = grHex(GR_ROW);
    const set = (name, value) => (value ? root.style.setProperty(name, value) : root.style.removeProperty(name));
    set("--dk-gr-strip", strip);
    set("--dk-gr-card", strip);
    set("--dk-gr-soft", strip && grLight(strip) ? "#5f6368" : "");
    set("--dk-gr-field-ink", strip && grLight(strip) ? "#202124" : "");
    set("--dk-gr-strip-icon", strip && grLight(strip) ? "#3c4043" : "");
    set("--dk-gr-row", row);
    set("--dk-gr-ink", row && grLight(row) ? "#202124" : "");
    set("--dk-gr-icon", row && grLight(row) ? "#3c4043" : "");
  };
  for (const n of [GR_STRIP, GR_ROW]) {
    Services.prefs.addObserver(n, applyGraphite);
    window.addEventListener("unload", () => Services.prefs.removeObserver(n, applyGraphite), { once: true });
  }
  applyGraphite();
  // 7 Dec 2026: Fern's two colours (Settings > Skins), the same way: the
  // row (also the address field) and the toolbar (with the tab you are on).
  // Text keeps the other colour of the pair when it reads well on it
  // (contrast 3 or more), else it turns near-black or white.
  const lum = hex => {
    const lin = c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const [r, g, b] = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const inkOn = (bg, other) => (contrast(bg, other) >= 3 ? other : lum(bg) > 0.4 ? "#202124" : "#ffffff");
  const FERN_STRIP = "core.skin.fern.strip";
  const FERN_ROW = "core.skin.fern.toolbar";
  const applyFern = () => {
    const own = [grHex(FERN_STRIP), grHex(FERN_ROW)];
    const set = (name, value) => (value ? root.style.setProperty(name, value) : root.style.removeProperty(name));
    const strip = own[0] || "#1a4f50";
    const row = own[1] || "#dff3e3";
    const any = own[0] || own[1];
    const side = hex => (lum(hex) > 0.4 ? "light" : "dark");
    set("--dk-fern-strip", own[0]);
    set("--dk-fern-row", own[1]);
    set("--dk-fern-ink", any ? inkOn(row, strip) : "");
    set("--dk-fern-field-ink", any ? inkOn(strip, row) : "");
    set("--dk-fern-strip-ink", any ? (side(strip) == "light" ? "#202124" : inkOn(strip, row)) : "");
    // The address field follows the row, the pop-ups the toolbar: the light
    // or dark side for Firefox's own colours inside them.
    set("--dk-fern-strip-scheme", any ? side(strip) : "");
    set("--dk-fern-scheme", any ? side(row) : "");
  };
  for (const n of [FERN_STRIP, FERN_ROW]) {
    Services.prefs.addObserver(n, applyFern);
    window.addEventListener("unload", () => Services.prefs.removeObserver(n, applyFern), { once: true });
  }
  applyFern();
  // Fern shows a home button after reload, as in its picture.
  // It is added only if it is not on the toolbar already, and taken away
  // again when you leave the skin (only if the browser added it).
  const HOME = "core.skin.added-home";
  const homeSync = () => {
    try {
      const want = Services.prefs.getStringPref(SKIN, "") == "fern";
      const place = CustomizableUI.getPlacementOfWidget("home-button");
      if (want && !place) {
        const after = CustomizableUI.getPlacementOfWidget("stop-reload-button");
        CustomizableUI.addWidgetToArea("home-button", "nav-bar", after?.area == "nav-bar" ? after.position + 1 : undefined);
        Services.prefs.setBoolPref(HOME, true);
      } else if (!want && place && Services.prefs.getBoolPref(HOME, false)) {
        CustomizableUI.removeWidgetFromArea("home-button");
        Services.prefs.clearUserPref(HOME);
      } else if (!want) {
        Services.prefs.clearUserPref(HOME);
      }
    } catch (e) {
      console.error(e);
    }
  };
  Services.prefs.addObserver(SKIN, homeSync);
  window.addEventListener("unload", () => Services.prefs.removeObserver(SKIN, homeSync), { once: true });
  homeSync();
  Services.prefs.addObserver(SKIN, () => {
    later();
    // Where the window buttons are (Meadow keeps them in its bar), and the
    // open address card, as wide as the field, which a skin resizes.
    window.gZenVerticalTabsManager?._updateEvent({ dontRebuildAreas: true });
    window.gZenVerticalTabsManager?.recalculateURLBarHeight();
  });
  Services.prefs.addObserver(SKIN, obs);
  Services.prefs.addObserver(CRISP, obs);
  for (const n of LOCKED) Services.prefs.addObserver(n, lock);
  window.addEventListener("unload", () => {
    Services.prefs.removeObserver(SKIN, obs);
    Services.prefs.removeObserver(CRISP, obs);
    for (const n of LOCKED) Services.prefs.removeObserver(n, lock);
  }, { once: true });
  apply();
}

/**
 * Each group keeps one name for vertical tabs and one for tabs on top
 * (6.44 recording). It is the same group (same tabs, colour, place); only
 * its name is kept per layout. On a switch, the name it had is saved for
 * the layout you leave and the other layout's name is put back. A group
 * that existed before this kept its name in both; a group made after it
 * has no name in the layout it was not made in, until you give it one.
 * Names live in core.folders.layout-names (JSON, by group id).
 */
export function initCoreLayoutNames() {
  const PREF = "core.folders.layout-names";
  const layoutNow = () => (Services.prefs.getBoolPref("zen.tabs.vertical", true) ? "vertical" : "horizontal");
  const read = () => {
    try {
      const value = JSON.parse(Services.prefs.getStringPref(PREF, "") || "{}");
      return value && typeof value == "object" ? value : {};
    } catch (e) {
      return {};
    }
  };
  const write = map => Services.prefs.setStringPref(PREF, JSON.stringify(map));
  let current = layoutNow();
  const startedAt = Date.now();
  // A new group remembers the layout it was made in (not the groups
  // restored as the browser starts).
  window.addEventListener("TabGroupCreate", event => {
    const folder = event.target;
    if (!folder?.isZenFolder || !folder.id || Date.now() - startedAt < 8000) {
      return;
    }
    const map = read();
    if (!map[folder.id]) {
      map[folder.id] = { born: current };
      write(map);
    }
  });
  const onSwitch = () => {
    const next = layoutNow();
    if (next == current) {
      return;
    }
    const leaving = current;
    current = next;
    const map = read();
    // The first window to see the switch saves the names; the others
    // (their groups are the same) only put the other layout's names back.
    const recent = map._switch && map._switch.to == next && Date.now() - map._switch.at < 3000;
    for (const folder of document.querySelectorAll("zen-folder")) {
      if (!folder.id || folder.hasAttribute("split-view-group")) {
        continue;
      }
      const entry = (map[folder.id] ??= {});
      if (!recent) {
        entry[leaving] = folder.label || "";
      }
      let name;
      if (typeof entry[next] == "string") {
        name = entry[next];
      } else {
        // 1.47 recording: a folder made in the sidebar keeps its name on
        // the top bar (it showed as an unnamed square) until renamed there.
        name = entry[leaving] ?? folder.label ?? "";
      }
      if ((folder.label || "") != name) {
        folder.label = name;
      }
    }
    if (!recent) {
      map._switch = { to: next, at: Date.now() };
      // Forget groups that no longer exist anywhere.
      const alive = new Set(
        [...Services.wm.getEnumerator("navigator:browser")].flatMap(w => [...w.document.querySelectorAll("zen-folder")].map(f => f.id))
      );
      for (const id of Object.keys(map)) {
        if (id != "_switch" && !alive.has(id)) {
          delete map[id];
        }
      }
    }
    write(map);
    this._coreMarkUnnamed?.();
  };
  Services.prefs.addObserver("zen.tabs.vertical", onSwitch);
  window.addEventListener("unload", () => Services.prefs.removeObserver("zen.tabs.vertical", onSwitch), { once: true });
  // Once the groups are restored, each one not known yet keeps its name
  // for both layouts, so renaming it in one leaves the other as it was.
  setTimeout(() => {
    const map = read();
    let changed = false;
    for (const folder of document.querySelectorAll("zen-folder")) {
      if (!folder.id || folder.hasAttribute("split-view-group") || map[folder.id]) {
        continue;
      }
      map[folder.id] = { vertical: folder.label || "", horizontal: folder.label || "" };
      changed = true;
    }
    // 1.47 recording: groups left unnamed on the top bar only because they
    // were made in the sidebar get their sidebar name there, once.
    const FILLED = "core.folders.layout-names-filled";
    if (!Services.prefs.getBoolPref(FILLED, false)) {
      const onTop = layoutNow() == "horizontal";
      for (const [id, entry] of Object.entries(map)) {
        if (id.startsWith("_") || !entry || entry.horizontal !== "" || !entry.vertical) {
          continue;
        }
        entry.horizontal = entry.vertical;
        changed = true;
        const folder = onTop && document.getElementById(id);
        if (folder?.isZenFolder && !folder.label) {
          folder.label = entry.vertical;
        }
      }
      Services.prefs.setBoolPref(FILLED, true);
      this._coreMarkUnnamed?.();
    }
    if (changed) {
      write(map);
    }
  }, 6000);
}
