// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

import { UrlbarShared } from "chrome://browser/content/urlbar/UrlbarShared.mjs";
import { ACCENT_PREFS, skinAccent, strongNow } from "chrome://browser/content/zen-components/CoreMasterColor.sys.mjs";

const SEARCH_MODE_ANIMATION_RESET_MS = 1000;

/**
 * Zen's behaviour on top of Firefox's URL bar.
 */
export class nsZenUrlbarController {
  // The URL bar session that currently replaces a new tab.
  #prevUrlbarLabel = null;
  #clearTimeout = null;
  #lastTab = null;
  #sessionCounter = 0;
  #owner = null;

  // Search mode animation.
  #animatingSearchMode = false;
  #animatingSearchModeTimeout = null;

  constructor() {
    XPCOMUtils.defineLazyPreferenceGetter(
      this,
      "waitToClear",
      "zen.urlbar.wait-to-clear",
      0
    );
    XPCOMUtils.defineLazyPreferenceGetter(
      this,
      "showDomainOnly",
      "zen.urlbar.show-domain-only-in-sidebar",
      true
    );
  }

  init() {
    const { registerZenUrlbarProviders } = ChromeUtils.importESModule(
      "resource:///modules/ZenUBProvider.sys.mjs"
    );
    const { nsZenSiteDataPanel: ZenSiteDataPanel } = ChromeUtils.importESModule(
      "resource:///modules/ZenSiteDataPanel.sys.mjs"
    );
    registerZenUrlbarProviders();
    window.gZenSiteDataPanel = new ZenSiteDataPanel(window);
    gURLBar._zenTrimURL = this.trimURL.bind(this);
    gURLBar._setPlaceholder(null);

    window.addEventListener("Zen:UrlbarSearchModeChanged", event =>
      this.#onSearchModeChanged(event)
    );
    this.#watchCardRect();
    this.#initCoreClickToClose();
    this.#initCoreCloseSnapshot();
    this.#initCoreSearchColors();
    this.#initCoreFrost();
    this.#initCoreRowIcons();
  }

  /**
   * a "Search with ..." row never shows an empty square (6.12
   * recording). It shows the logo of the site you typed when that site is
   * in the list (typing "dribble" shows Dribbble's logo), else the search
   * engine's own logo, else a globe.
   */
  #initCoreRowIcons() {
    const GLOBE = "chrome://global/skin/icons/defaultFavicon.svg";
    const norm = s => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(.)\1+/g, "$1");
    const labelsOf = url => {
      try {
        const u = new URL(url);
        if (!/^https?:$/.test(u.protocol)) {
          return [];
        }
        const parts = u.hostname.replace(/^www\./, "").split(".");
        return parts.length > 1 ? parts.slice(0, -1) : parts;
      } catch (e) {
        return [];
      }
    };
    // "dribble" is dribbble, "flaticons" is flaticon, "youtu" is youtube.
    const sameSite = (label, t) => {
      const l = norm(label);
      return l.startsWith(t) || (l.length >= 4 && t.startsWith(l));
    };
    const siteIconFor = (text, rows) => {
      const words = (text || "").trim().split(/\s+/);
      for (const t of [words.join(""), words[0]].map(norm)) {
        if (t.length < 3) {
          continue;
        }
        for (const row of rows) {
          const url = row.result?.payload?.url;
          const icon = row.querySelector(".urlbarView-favicon")?.getAttribute("src");
          if (!url || !icon || row.getAttribute("type") == "search" || icon.includes("search-glass") || icon == GLOBE) {
            continue;
          }
          if (labelsOf(url).some(l => sameSite(l, t))) {
            return icon;
          }
        }
      }
      return null;
    };
    // Sites you have visited, looked up once per word: "dribble" finds
    // dribbble.com even when no Dribbble row is in the list.
    const known = new Map();
    const lookUp = t => {
      if (known.has(t)) {
        return known.get(t);
      }
      known.set(t, undefined);
      if (known.size > 200) {
        known.delete(known.keys().next().value);
      }
      (async () => {
        let icon = null;
        try {
          const db = await PlacesUtils.promiseDBConnection();
          const pat = "%" + t.slice(0, 3).replace(/[%_\\]/g, "\\$&") + "%";
          const rows = await db.executeCached(
            "SELECT prefix, host FROM moz_origins WHERE host LIKE :pat ESCAPE '\\' AND prefix IN ('https://', 'http://') ORDER BY frecency DESC LIMIT 40",
            { pat }
          );
          for (const r of rows) {
            const host = r.getResultByName("host");
            if (labelsOf("https://" + host).some(l => sameSite(l, t))) {
              icon = "page-icon:" + r.getResultByName("prefix") + host + "/";
              break;
            }
          }
        } catch (e) {}
        known.set(t, icon);
        if (icon) {
          fix();
        }
      })();
      return undefined;
    };
    const historyIconFor = text => {
      const words = (text || "").trim().split(/\s+/);
      for (const t of new Set([words.join(""), words[0]].map(norm))) {
        if (t.length < 3) {
          continue;
        }
        const icon = lookUp(t);
        if (icon) {
          return icon;
        }
      }
      return null;
    };
    const fix = () => {
      const rows = [...(gURLBar.view?.panel?.querySelectorAll(".urlbarView-row") || [])];
      for (const row of rows) {
        if (row.getAttribute("type") != "search") {
          continue;
        }
        const img = row.querySelector(".urlbarView-favicon");
        if (!img) {
          continue;
        }
        const src = img.getAttribute("src") || "";
        // (A globe is looked at again: the site may be found a moment later.)
        if (src && src == img.coreIcon && src != GLOBE) {
          continue;
        }
        // The engine's own logo stays, unless the site itself is known.
        const plain = !src || src.includes("search-glass");
        const p = row.result?.payload || {};
        const text = p.suggestion || p.query || "";
        const want = siteIconFor(text, rows) || historyIconFor(text) || (plain ? GLOBE : null);
        if (want && want != src) {
          img.coreIcon = want;
          img.setAttribute("src", want);
        }
      }
    };
    const results = document.getElementById("urlbar-results");
    if (!results) {
      return;
    }
    new MutationObserver(fix).observe(results, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "type"],
    });
  }

  /**
   * the floating search shows the page behind it blurred, like
   * Arc. The browser cannot blur a web page behind its own window parts
   * (backdrop-filter shows it sharp), so when the search opens a small
   * picture of the page is taken; the CSS blurs it under the dark surface
   * (zen-browser-ui.css, "Every floating search look").
   */
  #frostUrl = null;
  #frostRun = 0;

  #initCoreFrost() {
    const bar = document.getElementById("urlbar");
    const isOpen = () =>
      bar.hasAttribute("open") &&
      bar.getAttribute("zen-floating-urlbar") == "true" &&
      !bar.hasAttribute("ba-newtab-handoff");
    let wasOpen = false;
    let wasFloating = false;
    let wasRawFloating = false;
    const check = () => {
      // 5.42 recording: like Arc, the empty floating search lists the open
      // tabs (ZenUrlbarProviderOpenTabs). Opened by a key, the address bar
      // asks for no results, so it asks here.
      const floating = bar.getAttribute("zen-floating-urlbar") == "true" && !bar.hasAttribute("ba-newtab-handoff");
      // 6.19 recording: the Arc search shows once, whole. It stayed hidden
      // until its list and frosted backdrop were ready (a bare bar with the
      // old placeholder flashed first, then the panel jumped into place),
      // then fades in quickly; closing, it just goes (no ghost box) and
      // the hidden address row does not flash up.
      if (floating && !wasFloating) {
        this.#arcWait(bar);
      } else if (floating && bar.hasAttribute("ba-arc-wait") && bar.hasAttribute("open") && bar.hasAttribute("ba-frost-ready")) {
        this.#arcReveal(bar);
      } else if (!floating && wasFloating) {
        this.#arcReveal(bar, false);
      }
      // The hidden address row stays hidden while any floating search
      // closes, the New Tab page's one included (7.18 recording: its
      // buttons faded out over the page).
      const rawFloating = bar.getAttribute("zen-floating-urlbar") == "true";
      if (!rawFloating && wasRawFloating) {
        const root = document.documentElement;
        root.setAttribute("ba-float-closing", "");
        clearTimeout(this.#arcClosingTimer);
        this.#arcClosingTimer = setTimeout(() => root.removeAttribute("ba-float-closing"), 450);
      }
      wasRawFloating = rawFloating;
      if (floating && !wasFloating) {
        setTimeout(() => {
          if (bar.getAttribute("zen-floating-urlbar") == "true" && gURLBar.value === "") {
            gURLBar.startQuery({ allowAutofill: false, searchString: "" });
          }
        }, 0);
      }
      wasFloating = floating;
      const open = isOpen();
      if (open && !wasOpen) {
        this.#takeFrost();
        this.#arcPlaceholder(true);
      } else if (!open && wasOpen) {
        this.#clearFrost();
        this.#arcPlaceholder(false);
      }
      wasOpen = open;
    };
    new MutationObserver(check).observe(bar, {
      attributes: true,
      attributeFilter: ["open", "zen-floating-urlbar", "ba-newtab-handoff", "ba-frost-ready"],
    });
    // The picture is placed against the page; keep it there if the window
    // changes size while the search is open.
    window.addEventListener("resize", () => {
      if (bar.hasAttribute("ba-frost-ready")) {
        this.#placeFrost();
      }
    });
  }

  #arcWaitTimer = 0;
  #arcClosingTimer = 0;
  #arcWait(bar) {
    bar.setAttribute("ba-arc-wait", "");
    clearTimeout(this.#arcWaitTimer);
    // Shown anyway if the list or the backdrop never comes (no open tabs).
    this.#arcWaitTimer = setTimeout(() => this.#arcReveal(bar), 300);
  }
  #arcReveal(bar, fade = true) {
    clearTimeout(this.#arcWaitTimer);
    if (!bar.hasAttribute("ba-arc-wait")) {
      return;
    }
    bar.removeAttribute("ba-arc-wait");
    if (fade && !gReduceMotion) {
      bar.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 90, easing: "ease-out" });
    }
  }

  // The Arc search look says what Arc says: "Search or Enter URL...". The
  // usual text comes back when it closes.
  #savedPlaceholder = null;
  #arcPlaceholder(on) {
    const input = gURLBar.inputField;
    if (!input) {
      return;
    }
    if (on) {
      this.#savedPlaceholder ??= input.placeholder;
      input.placeholder = "Search or Enter URL...";
    } else if (!on && this.#savedPlaceholder !== null) {
      input.placeholder = this.#savedPlaceholder;
      this.#savedPlaceholder = null;
    }
  }

  // Where the page sits, measured from the search box (the picture covers
  // the page; the box only shows the part behind it).
  #placeFrost() {
    const bar = document.getElementById("urlbar");
    const background = bar.querySelector(".urlbar-background");
    const browser = gBrowser.selectedBrowser;
    if (!background || !browser) {
      return;
    }
    const box = window.windowUtils.getBoundsWithoutFlushing(background);
    const page = window.windowUtils.getBoundsWithoutFlushing(browser);
    bar.style.setProperty("--ba-frost-x", `${page.left - box.left}px`);
    bar.style.setProperty("--ba-frost-y", `${page.top - box.top}px`);
    bar.style.setProperty("--ba-frost-w", `${page.width}px`);
    bar.style.setProperty("--ba-frost-h", `${page.height}px`);
    // The Glow look draws the bar and the list as two pieces, each with
    // its own share of the picture.
    const pill = bar.querySelector(".urlbar-input-container");
    if (pill) {
      const p = window.windowUtils.getBoundsWithoutFlushing(pill);
      bar.style.setProperty("--ba-frost-px", `${page.left - p.left}px`);
      bar.style.setProperty("--ba-frost-py", `${page.top - p.top}px`);
    }
  }

  async #takeFrost() {
    const run = ++this.#frostRun;
    const bar = document.getElementById("urlbar");
    try {
      const browser = gBrowser.selectedBrowser;
      const global = browser?.browsingContext?.currentWindowGlobal;
      const page = window.windowUtils.getBoundsWithoutFlushing(browser);
      if (!global || page.width < 40 || page.height < 40) {
        return;
      }
      // Small: it is blurred anyway, and small is quick.
      const bitmap = await global.drawSnapshot(null, 0.25, "rgb(24, 24, 28)");
      if (run != this.#frostRun || !bar.hasAttribute("open")) {
        bitmap.close?.();
        return;
      }
      const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext("2d").drawImage(bitmap, 0, 0);
      bitmap.close?.();
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.8));
      if (!blob || run != this.#frostRun || !bar.hasAttribute("open")) {
        return;
      }
      if (this.#frostUrl) {
        URL.revokeObjectURL(this.#frostUrl);
      }
      this.#frostUrl = URL.createObjectURL(blob);
      bar.style.setProperty("--ba-frost-img", `url("${this.#frostUrl}")`);
      this.#placeFrost();
      bar.setAttribute("ba-frost-ready", "true");
      // Again once the opening animation has settled.
      setTimeout(() => run == this.#frostRun && this.#placeFrost(), 350);
    } catch (e) {
      // No picture (a page that can't be drawn): the plain surface stays.
    }
  }

  #clearFrost() {
    this.#frostRun++;
    const bar = document.getElementById("urlbar");
    bar.removeAttribute("ba-frost-ready");
    bar.style.removeProperty("--ba-frost-img");
    if (this.#frostUrl) {
      const url = this.#frostUrl;
      this.#frostUrl = null;
      // After the closing animation, which may still show it.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  /**
   * one click on the address field of the open box closes it,
   * as long as nothing was typed or moved in it yet (then clicks edit text
   * as usual).
   */
  #edited = false;

  #initCoreClickToClose() {
    const input = gURLBar.inputField;
    if (!input) {
      return;
    }
    input.addEventListener("input", () => (this.#edited = true));
    input.addEventListener("keydown", event => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        this.#edited = true;
      }
    });
    // Anywhere on the box's top row (the address text, the search icon,
    // the space around them), heard before Firefox's own handlers.
    window.addEventListener(
      "mousedown",
      event => {
        const target = event.composedTarget ?? event.target;
        if (!target?.closest?.("#urlbar .urlbar-input-container")) {
          return;
        }
        if (
          event.button != 0 ||
          event.detail > 1 ||
          event.shiftKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          this.#edited ||
          !gURLBar.hasAttribute("breakout-extend") ||
          gURLBar.hasAttribute("zen-floating-urlbar")
        ) {
          return;
        }
        // Not the click that opened it.
        if (performance.now() - this.#openedAt < 150) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        this.#takeCloseSnapshot();
        gURLBar.view.close();
        gBrowser.selectedBrowser.focus();
      },
      true
    );
  }

  #openedAt = 0;

  /**
   * Firefox hides the open box the moment it closes, so a
   * picture of it is taken just before (the click or key that closes it),
   * and that picture folds back into the bar.
   */
  #closeSnapshot = null;

  #takeCloseSnapshot() {
    if (gReduceMotion || !gURLBar.hasAttribute("breakout-extend")) {
      return;
    }
    const background = gURLBar.querySelector(":scope > .urlbar-background");
    const rect = (background ?? gURLBar).getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return;
    }
    try {
      const dpr = window.devicePixelRatio || 1;
      const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
      canvas.width = Math.ceil(rect.width * dpr);
      canvas.height = Math.ceil(rect.height * dpr);
      const ctx = canvas.getContext("2d");
      ctx.scale(dpr, dpr);
      // Drawn from the browser's own layout (not read back from the screen,
      // where see-through parts of the window came out black).
      ctx.drawWindow(window, rect.left, rect.top, rect.width, rect.height, "transparent");
      const style = window.getComputedStyle(background ?? gURLBar);
      this.#closeSnapshot = {
        canvas,
        rect,
        at: performance.now(),
        // The box's own colours, behind the picture.
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage,
      };
    } catch (e) {
      this.#closeSnapshot = null;
    }
  }

  #initCoreCloseSnapshot() {
    const open = () => gURLBar.hasAttribute("breakout-extend");
    window.addEventListener(
      "mousedown",
      event => {
        const target = event.composedTarget ?? event.target;
        if (!open() || gURLBar.contains(target)) {
          return;
        }
        this.#takeCloseSnapshot();
        // A click on a part that cannot take focus (the empty sidebar, the
        // top strip) left the box open until a second click: close it once
        // the click is done, if nothing else did. Menus and panels opened
        // from the box are left alone.
        if (event.button != 0 || target?.closest?.("panel, menupopup, #PanelUI-popup")) {
          return;
        }
        setTimeout(() => {
          if (open() && gURLBar.focused) {
            gURLBar.view.close();
            gBrowser.selectedBrowser.focus();
          }
        }, 0);
      },
      true
    );
    window.addEventListener(
      "keydown",
      event => {
        if (open() && ["Escape", "Enter", "Tab"].includes(event.key)) {
          this.#takeCloseSnapshot();
        }
      },
      true
    );
  }

  /** The picture taken just now, if there is one. */
  #freshSnapshot() {
    const snap = this.#closeSnapshot;
    this.#closeSnapshot = null;
    return snap && performance.now() - snap.at < 600 ? snap : null;
  }

  /**
   * Settings > Search > Match browser colours: the open address
   * box and the floating search take the sidebar's colours (its gradient or
   * solid colour, and light or dark text), for the space shown.
   */
  #initCoreSearchColors() {
    const MATCH = "core.search.match-colors";
    const LOOK = "core.search.look";
    const CUSTOM = "core.search.custom";
    const root = document.documentElement;
    // 11 Dec 2026 (6.06 recording): the Search Box page now only has its
    // three presets. A design that was the Arc preset (only the chosen-row
    // colour changed, e.g. green) becomes the real Arc look, once.
    try {
      const ONCE = "core.search.arc-once";
      if (!Services.prefs.getBoolPref(ONCE, false)) {
        Services.prefs.setBoolPref(ONCE, true);
        if (Services.prefs.getStringPref(LOOK, "") == "custom") {
          const d = JSON.parse(Services.prefs.getStringPref(CUSTOM, "") || "{}") || {};
          const arc = { radius: 10, width: 765, row: 46, font: 18, title: 13, opacity: 89, blur: 28, glass: false };
          if (d.style != "glow" && Object.entries(arc).every(([k, v]) => d[k] === undefined || d[k] == v)) {
            Services.prefs.setStringPref(LOOK, "arc");
          }
        }
      }
    } catch (e) {}
    // 6.06 recording: moving through the open tabs with the arrow keys
    // leaves the field empty, as in Arc (it filled in "Switch to tab:" and
    // the address). Enter still switches to the chosen tab.
    if (!gURLBar._coreKeepEmpty) {
      // 6.26 recording: ↑ on the first open tab goes straight to the last
      // (and ↓ on the last to the first), as in Arc; it stopped on "nothing
      // chosen" first, so it took two presses.
      const view = gURLBar.view;
      const emptyGetter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(view), "allowEmptySelection")?.get;
      if (emptyGetter) {
        Object.defineProperty(view, "allowEmptySelection", {
          configurable: true,
          get() {
            if (
              gURLBar.getAttribute("zen-floating-urlbar") == "true" &&
              gURLBar.value === "" &&
              view.getResultAtIndex?.(0)?.providerName == "ZenUrlbarProviderOpenTabs"
            ) {
              return false;
            }
            return emptyGetter.call(view);
          },
        });
      }
      // 6.19 recording: the first row looks chosen, so it is chosen: the
      // first ↓ goes to the second row (it took two presses).
      gURLBar.controller.addListener({
        onQueryFinished(ctx) {
          if (ctx.searchString !== "" || gURLBar.getAttribute("zen-floating-urlbar") != "true") {
            return;
          }
          requestAnimationFrame(() => {
            const view = gURLBar.view;
            if (view.isOpen && view.selectedRowIndex < 0 && view.visibleRowCount > 0 && view.getResultAtIndex?.(0)?.providerName == "ZenUrlbarProviderOpenTabs") {
              view.selectedRowIndex = 0;
            }
          });
        },
      });
      const setValueFromResult = gURLBar.setValueFromResult.bind(gURLBar);
      gURLBar.setValueFromResult = (options = {}) => {
        if (options.result?.providerName == "ZenUrlbarProviderOpenTabs" && !options.event) {
          gURLBar.value = "";
          gURLBar.setResultForCurrentValue(options.result);
          return false;
        }
        return setValueFromResult(options);
      };
    }
    let timer = 0;
    const sync = () => {
      timer = 0;
      // Two looks: Arc's own, or your design (the other presets are designs).
      const look = Services.prefs.getStringPref(LOOK, "") == "arc" ? "arc" : "custom";
      root.setAttribute("ba-search-look", look);
      // Settings > Customize > Search Box: your own design (look "custom"),
      // as CSS variables on the window.
      let custom = {};
      try {
        custom = JSON.parse(Services.prefs.getStringPref(CUSTOM, "") || "{}") || {};
      } catch (e) {}
      const d = { radius: 10, width: 765, row: 46, font: 18, title: 13, opacity: 89, blur: 28, glass: false, select: "space", ...custom };
      const px = v => `${Number(v) || 0}px`;
      root.style.setProperty("--ba-sc-radius", px(d.radius));
      root.style.setProperty("--ba-sc-width", px(d.width));
      root.style.setProperty("--ba-sc-row", px(d.row));
      root.style.setProperty("--ba-sc-font", px(d.font));
      root.style.setProperty("--ba-sc-title", px(d.title));
      root.style.setProperty("--ba-sc-alpha", String(Math.min(100, Math.max(0, Number(d.opacity) || 0)) / 100));
      root.style.setProperty("--ba-sc-blur", px(d.blur));
      root.toggleAttribute("ba-sc-glass", !!d.glass);
      // 6.30 recording: the font, and the special Glow style.
      const FONTS = {
        system: "-apple-system, system-ui, sans-serif",
        rounded: 'ui-rounded, "SF Pro Rounded", -apple-system, sans-serif',
        serif: 'ui-serif, "New York", Georgia, serif',
        mono: 'ui-monospace, "SF Mono", Menlo, monospace',
        inter: 'Inter, "Inter Variable", -apple-system, sans-serif',
      };
      root.style.setProperty("--ba-sc-family", FONTS[d.family] || FONTS.system);
      // 7.23 recording: the chosen row in the Master colour (or the one
      // picked on the Search Box page), for every look. A skin's own colour
      // takes the place of both picks (it comes in as the space's colour).
      const skin = skinAccent();
      const pick = Services.prefs.getStringPref("core.search.row-color", "master");
      const row = skin ? "" : pick == "master" ? strongNow() : pick;
      if (/^#[0-9a-f]{6}$/i.test(row)) {
        root.setAttribute("ba-search-row", "");
        root.style.setProperty("--ba-search-rowpick", row);
      } else {
        root.removeAttribute("ba-search-row");
        root.style.removeProperty("--ba-search-rowpick");
      }
      if (d.style == "glow") {
        root.setAttribute("ba-sc-style", "glow");
      } else {
        root.removeAttribute("ba-sc-style");
      }
      if (!skin && /^#[0-9a-f]{6}$/i.test(d.select)) {
        root.style.setProperty("--ba-sc-select", d.select);
      } else {
        root.style.removeProperty("--ba-sc-select");
      }
      if (!Services.prefs.getBoolPref(MATCH, true)) {
        root.removeAttribute("ba-search-match");
        return;
      }
      let colors = null;
      try {
        const { CoreYouTube } = ChromeUtils.importESModule(
          "resource:///modules/zen/youtube/CoreYouTube.sys.mjs"
        );
        colors = CoreYouTube.sidebarLook(window);
      } catch (e) {}
      if (!colors) {
        root.removeAttribute("ba-search-match");
        return;
      }
      root.setAttribute("ba-search-match", colors.dark ? "dark" : "light");
      root.style.setProperty("--ba-search-bg", colors.canvas);
      root.style.setProperty("--ba-search-accent", skin?.css ?? colors.accent);
      root.style.setProperty("--ba-search-ink", colors.dark ? "rgb(242, 242, 246)" : "rgb(24, 24, 30)");
      root.style.setProperty(
        "--ba-search-muted",
        colors.dark ? "rgba(242, 242, 246, 0.62)" : "rgba(24, 24, 30, 0.6)"
      );
    };
    const soon = () => (timer ||= setTimeout(sync, 80));
    sync();
    Services.obs.addObserver(soon, "core-space-colors");
    Services.prefs.addObserver(MATCH, soon);
    Services.prefs.addObserver(LOOK, soon);
    Services.prefs.addObserver(CUSTOM, soon);
    for (const pref of ["core.search.row-color", ...ACCENT_PREFS]) {
      Services.prefs.addObserver(pref, soon);
    }
    window.addEventListener(
      "unload",
      () => {
        Services.obs.removeObserver(soon, "core-space-colors");
        Services.prefs.removeObserver(MATCH, soon);
        Services.prefs.removeObserver(LOOK, soon);
        Services.prefs.removeObserver(CUSTOM, soon);
        for (const pref of ["core.search.row-color", ...ACCENT_PREFS]) {
          Services.prefs.removeObserver(pref, soon);
        }
      },
      { once: true }
    );
  }

  // Section: the browser (Dia-style address card)

  /** The Zen look (Settings > Tabs > Look): the address bar in the sidebar. */
  get #isZenLook() {
    return (
      gZenVerticalTabsManager._hasSetSingleToolbar &&
      document.getElementById("tabbrowser-tabs")?.getAttribute("orient") ===
        "vertical"
    );
  }

  /**
   * Tabs on top with the Zen address bar chosen ([ba-single-search],
   * ZenUIManager): the floating search opens and closes exactly as with
   * vertical tabs (2.16 and 2.27 recordings). The top bar's own field,
   * clicked, keeps its own in-place look.
   */
  get #isSingleSearchOnTop() {
    return document.documentElement.hasAttribute("ba-single-search");
  }

  /** Where the address bar sits in the sidebar (the Zen look). */
  #sidebarBarRect() {
    const rect = document.getElementById("urlbar-container")?.getBoundingClientRect();
    return rect?.width ? rect : null;
  }

  /**
   * The Zen look: the search grows out of the sidebar's address bar into the
   * big centred search. Runs once the open has laid out, before it paints.
   *
   * @param {DOMRect} from - The address bar in the sidebar before opening
   */
  #playZenLookOpenAnimation(from) {
    // The New Tab page's search opens in the page's own box and grows from
    // it (zen-browser-ui.css), in both layouts (12.02 recording): no pop-in.
    if (!from || !gURLBar.hasAttribute("breakout-extend") || gURLBar.hasAttribute("ba-newtab-handoff")) {
      return;
    }
    // 6.19 recording: the Arc search has its own quick fade (#arcReveal).
    if (gURLBar.getAttribute("zen-floating-urlbar") == "true") {
      return;
    }
    const to = gURLBar.getBoundingClientRect();
    if (!to.width) {
      return;
    }
    if (!gURLBar.hasAttribute("zen-floating-urlbar")) {
      if (!this.#isZenLook) {
        return;
      }
      // Clicked: it opens in place, like Zen, over the page from the
      // sidebar's bar. Only movement and fading, which the graphics card does by itself:
      // redrawing the box, its big shadow and the sidebar's gradient on every
      // frame (a reveal) made the opening heavy. It drops down a little from
      // the bar and fades in, shadow included.
      const originX = Math.max(0, from.left - to.left + from.width / 2);
      gURLBar.animate(
        [
          { transformOrigin: `${originX}px 0px`, transform: "translateY(-6px) scale(0.97)", opacity: 0 },
          { transformOrigin: `${originX}px 0px`, transform: "none", opacity: 1 },
        ],
        { duration: 170, easing: "cubic-bezier(0.2, 0.9, 0.3, 1)" }
      );
      return;
    }
    // The centred search (New Tab, ⌘T, typing) appears from the middle,
    // as in the browser's look: a slight grow and fade around its centre.
    gURLBar.animate(
      [
        { transformOrigin: "50% 30%", transform: "scale(0.965)", opacity: 0 },
        { transformOrigin: "50% 30%", transform: "none", opacity: 1 },
      ],
      { duration: 180, easing: "cubic-bezier(0.2, 0.9, 0.25, 1)" }
    );
  }

  /**
   * The Zen look: a ghost of the open search (in place or centred) shrinks
   * back into the sidebar's address bar as it closes.
   */
  #playZenLookCloseAnimation() {
    const card = this.#lastCardRect;
    const to = this.#sidebarBarRect();
    const snap = this.#freshSnapshot();
    if (snap && to) {
      this.#playSnapshotClose(snap, to, !!card?.floating, card?.radius);
      return;
    }
    if (!card || !to) {
      return;
    }
    const from = card.rect;
    document.getElementById("core-urlbar-ghost")?.remove();
    const ghost = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    ghost.id = "core-urlbar-ghost";
    if (card.radius) {
      ghost.style.borderRadius = card.radius;
    }
    if (card.color && card.color != "rgba(0, 0, 0, 0)") {
      ghost.style.backgroundColor = card.color;
    }
    // Matching the sidebar, the colour is a gradient over a dark base: copy
    // both, or the closing box flashed black.
    if (card.image && card.image != "none") {
      ghost.style.backgroundImage = card.image;
    }
    if (card.floating) {
      // The centred search closes where it is: it shrinks a little and
      // fades around its centre (not back into the sidebar).
      Object.assign(ghost.style, {
        left: `${from.left}px`,
        top: `${from.top}px`,
        width: `${from.width}px`,
        height: `${from.height}px`,
      });
      document.documentElement.appendChild(ghost);
      ghost
        .animate(
          [
            { opacity: 1, scale: 1 },
            { opacity: 0, scale: 0.97 },
          ],
          { duration: 140, easing: "cubic-bezier(0.4, 0, 0.6, 1)", fill: "forwards" }
        )
        .finished.finally(() => ghost.remove());
      return;
    }
    Object.assign(ghost.style, {
      left: "0px",
      top: "0px",
      width: `${from.width}px`,
      height: `${from.height}px`,
      transformOrigin: "0 0",
    });
    document.documentElement.appendChild(ghost);
    ghost
      .animate(
        [
          { transform: `translate(${from.left}px, ${from.top}px)`, opacity: 0.85 },
          {
            transform: `translate(${to.left}px, ${to.top}px) scale(${to.width / from.width}, ${to.height / from.height})`,
            opacity: 0,
          },
        ],
        // Shrinks quickly and fades early, so it reads as the card folding
        // back into the bar rather than a block over the sidebar.
        { duration: 170, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)", fill: "forwards" }
      )
      .finished.finally(() => ghost.remove());
  }

  /**
   * The closing box, from the picture taken just before it closed: the
   * in-place box folds back into the bar (the opening, reversed) and its
   * shadow fades with it; the floating search shrinks a little and fades.
   */
  #playSnapshotClose(snap, to, floating, radius = "12px") {
    document.getElementById("core-urlbar-ghost")?.remove();
    const from = snap.rect;
    const ghost = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    ghost.id = "core-urlbar-ghost";
    ghost.setAttribute("snapshot", "true");
    Object.assign(ghost.style, {
      left: `${from.left}px`,
      top: `${from.top}px`,
      width: `${from.width}px`,
      height: `${from.height}px`,
      borderRadius: radius,
    });
    // The box's real colours sit behind the picture, so a gap in it never
    // shows black.
    if (snap.backgroundImage && snap.backgroundImage != "none") {
      ghost.style.backgroundImage = snap.backgroundImage;
    }
    if (snap.backgroundColor) {
      ghost.style.backgroundColor = snap.backgroundColor;
    }
    snap.canvas.style.cssText = "width:100%;height:100%;display:block;border-radius:inherit";
    ghost.append(snap.canvas);
    document.documentElement.appendChild(ghost);
    if (floating) {
      ghost
        .animate(
          [
            { opacity: 1, scale: 1 },
            { opacity: 0, scale: 0.96 },
          ],
          { duration: 170, easing: "cubic-bezier(0.4, 0, 0.6, 1)", fill: "forwards" }
        )
        .finished.finally(() => ghost.remove());
      return;
    }
    const top = Math.max(0, to.top - from.top);
    const left = Math.max(0, to.left - from.left);
    const right = Math.max(0, from.right - to.right);
    const bottom = Math.max(0, from.bottom - to.bottom);
    ghost
      .animate(
        [
          // Solid while it folds up, then it fades into the bar.
          { clipPath: `inset(-160px -160px -160px -160px round ${radius})`, opacity: 1, easing: "cubic-bezier(0.4, 0, 0.2, 1)" },
          { clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius})`, opacity: 1, offset: 0.7 },
          { clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius})`, opacity: 0 },
        ],
        { duration: 210, fill: "forwards" }
      )
      .finished.finally(() => ghost.remove());
  }

  get #isCoreTopBar() {
    return (
      !gZenVerticalTabsManager._hasSetSingleToolbar &&
      document.getElementById("tabbrowser-tabs")?.getAttribute("orient") ===
        "vertical"
    );
  }

  /**
   * Remembers where the open card is drawn: when the floating search closes,
   * Zen moves it back to the top bar before we can animate it.
   */
  #watchCardRect() {
    const background = gURLBar.querySelector(":scope > .urlbar-background");
    if (background) {
      new ResizeObserver(() => {
        if (gURLBar.hasAttribute("breakout-extend")) {
          this.#lastCardRect = {
            rect: background.getBoundingClientRect(),
            floating: gURLBar.hasAttribute("zen-floating-urlbar"),
          };
        }
      }).observe(background);
    }
  }

  #lastCardRect = null;

  /**
   * Closing animation: a ghost of the floating search shrinks a little and
   * fades out, so it does not just vanish.
   */
  #playCoreCloseAnimation() {
    // The New Tab page's search closes into the page's own box (it shrinks
    // there itself), never back into the sidebar or the top bar (12.02).
    if (gURLBar.hasAttribute("ba-newtab-handoff")) {
      this.#closeSnapshot = null;
      return;
    }
    // 6.19 recording: the Arc search closes at once, like Arc (the fading
    // ghost box was left behind on the page).
    if (gURLBar.hasAttribute("zen-floating-urlbar") || this.#lastCardRect?.floating) {
      this.#closeSnapshot = null;
      return;
    }
    // The closing picture is already playing (the close can come twice).
    if (document.querySelector("#core-urlbar-ghost[snapshot]")) {
      this.#closeSnapshot = null;
      return;
    }
    if (
      !gReduceMotion &&
      (this.#isZenLook ||
        (this.#isSingleSearchOnTop && (gURLBar.hasAttribute("zen-floating-urlbar") || this.#lastCardRect?.floating)))
    ) {
      this.#playZenLookCloseAnimation();
      return;
    }
    if (
      gReduceMotion ||
      !this.#isCoreTopBar ||
      !gURLBar.hasAttribute("breakout-extend") ||
      // Clicked in the top bar, the field never changed: nothing to close.
      !gURLBar.hasAttribute("zen-floating-urlbar")
    ) {
      return;
    }
    // On the browser's new tab page the card sits on the page's own box:
    // closing it shows that box, so no animation is needed.
    if (
      document
        .getElementById("zen-appcontent-wrapper")
        ?.hasAttribute("core-newtab-page")
    ) {
      return;
    }
    const background = gURLBar.querySelector(":scope > .urlbar-background");
    const container = document.getElementById("urlbar-container");
    if (!background || !container) {
      return;
    }
    let from = background.getBoundingClientRect();
    // The floating card may already have been moved; use where it was seen.
    if (this.#lastCardRect?.floating) {
      from = this.#lastCardRect.rect;
    }
    const to = container.getBoundingClientRect();
    if (!from.width || !to.width) {
      return;
    }
    document.getElementById("core-urlbar-ghost")?.remove();
    const ghost = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    ghost.id = "core-urlbar-ghost";
    Object.assign(ghost.style, {
      left: `${from.left}px`,
      top: `${from.top}px`,
      width: `${from.width}px`,
      height: `${from.height}px`,
    });
    const style = window.getComputedStyle(background);
    ghost.style.borderRadius = style.borderTopLeftRadius;
    ghost.style.backgroundColor = style.backgroundColor;
    ghost.style.backgroundImage = style.backgroundImage;
    document.documentElement.appendChild(ghost);
    ghost
      // The floating search fades and shrinks a little, around its centre.
      .animate(
        [
          { opacity: 1, scale: 1 },
          { opacity: 0, scale: 0.97 },
        ],
        { duration: 140, easing: "cubic-bezier(0.4, 0, 0.6, 1)", fill: "forwards" }
      )
      .finished.finally(() => ghost.remove());
  }

  get #newtabButtons() {
    return gNavToolbox.querySelectorAll("#tabs-newtab-button");
  }

  // Section: new tab replacement

  /**
   * Whether closeSeq is the URL bar session currently replacing a new tab.
   *
   * @param {number} closeSeq
   * @returns {boolean}
   */
  isOwner(closeSeq) {
    return this.#owner === closeSeq;
  }

  /**
   * Opens the floating URL bar instead of a new tab when the preference
   * allows it.
   *
   * @param {boolean} werePassedURL - Whether the new tab already has a URL.
   * @param {boolean} searchClipboard - Whether the clipboard is being searched.
   * @param {string} where - Where the tab would open ("tab", "window", ...).
   * @param {boolean} [overridePreferance] - Open regardless of the preference.
   * @param {object} [closeToken] - Receives the session id for matchesCloseToken.
   * @returns {boolean} Whether the URL bar handled the new tab.
   */
  handleNewTab(
    werePassedURL,
    searchClipboard,
    where,
    overridePreferance = false,
    closeToken = {}
  ) {
    // Keep this here. It's better to make sure every
    // call has a different token rather then forgetting
    // to increment it in one of the early returns.
    const closeSeq = ++this.#sessionCounter;
    closeToken.id = closeSeq;

    if (gZenUIManager.testingEnabled && !overridePreferance) {
      return false;
    }

    if (document.documentElement.hasAttribute("zen-welcome-stage")) {
      return false;
    }

    const shouldOpenURLBar =
      overridePreferance ||
      (gZenVerticalTabsManager._canReplaceNewTab &&
        !werePassedURL &&
        !searchClipboard &&
        where === "tab");

    if (!shouldOpenURLBar) {
      return false;
    }

    // Close the new tab popup on cmd/ctrl + t
    if (!overridePreferance && gURLBar.hasAttribute("zen-newtab")) {
      // The _zenHandleUrlbarClose holds a token in it's closure.
      // Call that instead.
      if (gURLBar._zenHandleUrlbarClose) {
        gURLBar._zenHandleUrlbarClose();
      } else {
        this.handleUrlbarClose(closeSeq);
      }
      return true;
    }

    if (this.#clearTimeout) {
      clearTimeout(this.#clearTimeout);
      this.#clearTimeout = null;
    }

    this.#lastTab = gBrowser.selectedTab;
    if (!this.#lastTab) {
      console.warn("No selected tab found when creating new tab");
      return false;
    }

    if (!this.#lastTab.closing) {
      this.#lastTab._visuallySelected = false;
    }

    this.#prevUrlbarLabel = gURLBar._untrimmedValue || "";

    gURLBar._zenHandleUrlbarClose = (onSwitch, onElementPicked) =>
      this.handleUrlbarClose(closeSeq, onSwitch, onElementPicked);
    this.#owner = closeSeq;
    gURLBar.setAttribute("zen-newtab", true);

    for (const button of this.#newtabButtons) {
      button.setAttribute("in-urlbar", true);
    }

    try {
      // Like Arc: a new tab's search always starts empty (it kept the last
      // thing typed, so ⌘T opened on an old address and its results).
      gURLBar.search("");
      document.getElementById("Browser:OpenLocation").doCommand();
    } catch (e) {
      console.error("Error opening location in new tab:", e);
      this.handleUrlbarClose(closeSeq, false, false);
      return false;
    }
    return true;
  }

  /**
   * Check whether the closeToken given by handleNewTab
   * corresponds to a close event.
   *
   * @param {object} closeToken - Token previously passed to handleNewTab.
   * @param {CustomEvent} event - A ZenURLBarClosed event.
   * @returns {boolean}
   */
  matchesCloseToken(closeToken, event) {
    return (
      typeof closeToken?.id === "number" &&
      event?.detail?.closeSeq === closeToken.id
    );
  }

  #clearSessionData() {
    this.#prevUrlbarLabel = null;
  }

  /**
   * Closes the URL bar session started by handleNewTab and restores the tab
   * and URL bar state it replaced.
   *
   * @param {number} closeSeq - Session id from handleNewTab.
   * @param {boolean} [onSwitch] - Closing because the user switched tabs.
   * @param {boolean} [onElementPicked] - Closing because a result was picked.
   */
  handleUrlbarClose(closeSeq, onSwitch = false, onElementPicked = false) {
    if (gURLBar._zenHandleUrlbarClose) {
      gURLBar._zenHandleUrlbarClose = null;
    }

    const isFocusedBefore = gURLBar.focused;
    setTimeout(() => {
      /* If someone else opened the url bar in the meantime don't be
       * stingy and leave it open for them.*/
      if (this.isOwner(closeSeq)) {
        // We use this attribute on Tabbrowser::addTab
        gURLBar.removeAttribute("zen-newtab");

        const lastTab = this.#lastTab;
        if (
          lastTab &&
          !lastTab.closing &&
          lastTab.documentGlobal &&
          !lastTab.documentGlobal.closed &&
          gBrowser.selectedTab === lastTab
        ) {
          lastTab._visuallySelected = true;
          this.#lastTab = null;
        }

        for (const button of this.#newtabButtons) {
          button.removeAttribute("in-urlbar");
        }

        if (onSwitch) {
          this.#clearSessionData();
        } else {
          if (this.#clearTimeout) {
            clearTimeout(this.#clearTimeout);
          }
          this.#clearTimeout = setTimeout(
            () => this.#clearSessionData(),
            this.waitToClear
          );
        }

        if (this.#prevUrlbarLabel) {
          gURLBar.setURI({
            uri: this.#prevUrlbarLabel,
            dueToTabSwitch: onSwitch,
            isSameDocument: !onSwitch,
          });
        }

        gURLBar.handleRevert();
      }

      if (isFocusedBefore) {
        setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent("ZenURLBarClosed", {
              detail: { onSwitch, onElementPicked, closeSeq },
            })
          );

          if (!this.isOwner(closeSeq)) {
            return;
          }
          this.#owner = null;

          gURLBar.view.close({ elementPicked: onElementPicked });
          gURLBar.updateTextOverflow();

          if (onElementPicked && onSwitch) {
            gURLBar.setURI({ dueToTabSwitch: onSwitch });
          }

          const selectedTab = gBrowser.selectedTab;
          if (
            selectedTab &&
            selectedTab.linkedBrowser &&
            !selectedTab.closing &&
            onSwitch
          ) {
            const browserState = gURLBar.getBrowserState(
              selectedTab.linkedBrowser
            );
            if (browserState) {
              browserState.urlbarFocused = false;
            }
          }
        }, 0);
      } else if (this.isOwner(closeSeq)) {
        this.#owner = null;
      }
    }, 0);
  }

  // Section: open and close

  onUrlbarOpen() {
    this.#openedAt = performance.now();
    this.#edited = false;
    if ((this.#isZenLook || this.#isSingleSearchOnTop) && !gReduceMotion) {
      // The open decides "floating" right after this call; animate once it
      // has, before the first paint.
      const from = this.#sidebarBarRect();
      queueMicrotask(() => this.#playZenLookOpenAnimation(from));
    }
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const background = gURLBar.querySelector(":scope > .urlbar-background");
        if (background && gURLBar.hasAttribute("breakout-extend")) {
          const style = window.getComputedStyle(background);
          this.#lastCardRect = {
            rect: background.getBoundingClientRect(),
            floating: gURLBar.hasAttribute("zen-floating-urlbar"),
            // How the open card looks, for the Zen look's closing ghost
            // (once closed, the bar in the sidebar has no background).
            color: style.backgroundColor,
            image: style.backgroundImage,
            radius: style.borderTopLeftRadius,
          };
        }
      })
    );
    setTimeout(() => {
      const hadValid = gURLBar.getAttribute("pageproxystate") === "valid";
      gURLBar.setPageProxyState("invalid", false);
      gURLBar.setAttribute("had-proxystate", hadValid);
    }, 0);
  }

  onUrlbarClose() {
    this.#playCoreCloseAnimation();
    if (gURLBar.getAttribute("had-proxystate") == "true") {
      gURLBar.setPageProxyState("valid", false);
    }
    gURLBar.removeAttribute("had-proxystate");
  }

  // Section: search mode

  #onSearchModeChanged(event) {
    if (gReduceMotion) {
      return;
    }
    const { searchMode } = event.detail;
    if (!gURLBar.hasAttribute("breakout-extend") || this.#animatingSearchMode) {
      return;
    }
    this.#animatingSearchMode = true;
    gZenUIManager.motion
      .animate(gURLBar, { scale: [1, 0.98, 1] }, { duration: 0.25 })
      .then(() => {
        this.#animatingSearchMode = false;
      });
    if (searchMode) {
      gURLBar.setAttribute("animate-searchmode", "true");
      this.#animatingSearchModeTimeout = setTimeout(() => {
        requestAnimationFrame(() => {
          gURLBar.removeAttribute("animate-searchmode");
          this.#animatingSearchModeTimeout = null;
        });
      }, SEARCH_MODE_ANIMATION_RESET_MS);
    }
  }

  /**
   * Switches the floating URL bar into Zen's commands search mode.
   *
   * @param {Event} event - The keyboard event that requested commands mode.
   */
  enableCommandsMode(event) {
    event.preventDefault();
    if (!gURLBar.hasAttribute("breakout-extend") || this.#animatingSearchMode) {
      return;
    }
    const currentSearchMode = gURLBar.getSearchMode(gBrowser.selectedBrowser);
    let searchMode = null;
    if (!currentSearchMode) {
      searchMode = {
        source: UrlbarShared.RESULT_SOURCE.ZEN_ACTIONS,
        isPreview: true,
      };
    }
    gURLBar.removeAttribute("animate-searchmode");
    if (this.#animatingSearchModeTimeout) {
      clearTimeout(this.#animatingSearchModeTimeout);
      this.#animatingSearchModeTimeout = null;
    }
    gURLBar.searchMode = searchMode;
    gURLBar.startQuery({
      allowAutofill: false,
      event,
    });
  }

  // Section: URL display and link handling

  /**
   * Trims the URL shown in the URL bar. In the single toolbar layout only
   * the domain is shown unless the URL bar is expanded.
   *
   * @param {string} aURL
   * @returns {string}
   */
  trimURL(aURL) {
    if (gURLBar.hasAttribute("breakout-extend")) {
      // like Dia, the open address field shows the whole
      // address but without "https://" and "www.".
      if (
        !gZenVerticalTabsManager._hasSetSingleToolbar &&
        document.getElementById("tabbrowser-tabs")?.getAttribute("orient") ===
          "vertical" &&
        aURL.startsWith("https://")
      ) {
        let trimmed = BrowserUIUtils.removeSingleTrailingSlashFromURL(
          aURL.substring("https://".length)
        );
        if (trimmed.startsWith("www.")) {
          trimmed = trimmed.substring(4);
        }
        return trimmed;
      }
      return aURL;
    }
    // the Dia-style top bar (vertical tabs, toolbar above the
    // page) also shows only the domain, like Dia.
    const coreTopBar =
      !gZenVerticalTabsManager._hasSetSingleToolbar &&
      document.getElementById("tabbrowser-tabs")?.getAttribute("orient") ===
        "vertical";
    if (
      (gZenVerticalTabsManager._hasSetSingleToolbar || coreTopBar) &&
      this.showDomainOnly
    ) {
      let url = BrowserUIUtils.removeSingleTrailingSlashFromURL(aURL);
      let stripped = url.startsWith("https://") ? url.split("/")[2] : url;
      if (stripped.startsWith("www.")) {
        stripped = stripped.substring(4);
      }
      return stripped;
    }
    return BrowserUIUtils.trimURL(aURL);
  }

  #urlStringsDomainMatch(url1, url2) {
    if (!url1.startsWith("http") || !url2?.startsWith("http")) {
      return false;
    }
    return Services.io.newURI(url1).host === Services.io.newURI(url2).host;
  }

  /**
   * Opens links to other domains from a pinned tab in a new tab, when the
   * preference asks for it.
   *
   * @param {string} url - The URL about to load.
   * @param {MozBrowser} browser - The browser the load was requested in.
   * @param {string} openUILinkWhere - Firefox's choice of where to open.
   * @returns {string} Where the link should open.
   */
  getOpenUILinkWhere(url, browser, openUILinkWhere) {
    try {
      const tab = gBrowser.getTabForBrowser(browser);
      if (
        openUILinkWhere === "current" &&
        !this.#urlStringsDomainMatch(url, browser.currentURI.spec) &&
        tab.pinned &&
        Services.prefs.getBoolPref("zen.tabs.open-pinned-in-new-tab")
      ) {
        return "tab";
      }
    } catch (e) {
      console.error("Error in getOpenUILinkWhere:", e);
    }
    return openUILinkWhere;
  }
}
