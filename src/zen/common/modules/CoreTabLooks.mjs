// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * How a tab looks: its colours, icons, letters and the card shown over it.
 * Each part is started by gZenUIManager, which is `this` in it.
 */

import { ACCENT_PREFS, skinAccent } from "chrome://browser/content/zen-components/CoreMasterColor.sys.mjs";

const SITE_NAMES = {
  youtube: "YouTube", "youtu": "YouTube", chatgpt: "ChatGPT", openai: "ChatGPT", facebook: "Facebook",
  instagram: "Instagram", github: "GitHub", linkedin: "LinkedIn", tiktok: "TikTok", whatsapp: "WhatsApp",
  x: "X", twitter: "X", reddit: "Reddit", wikipedia: "Wikipedia", netflix: "Netflix", claude: "Claude",
  figma: "Figma", notion: "Notion", pinterest: "Pinterest", duckduckgo: "DuckDuckGo", amazon: "Amazon",
  spotify: "Spotify", twitch: "Twitch", discord: "Discord", stackoverflow: "Stack Overflow", gmail: "Gmail",
  google: "Google", bing: "Bing", apple: "Apple", microsoft: "Microsoft", dribbble: "Dribbble",
  behance: "Behance", telegram: "Telegram", vimeo: "Vimeo", medium: "Medium", gemini: "Gemini",
  perplexity: "Perplexity", canva: "Canva", dropbox: "Dropbox", slack: "Slack", trello: "Trello",
};

/** The site a tab is on, by name: "Instagram", whatever the page's title says. */
export function siteName(tab) {
  try {
    const uri = tab.linkedBrowser?.currentURI;
    const host = uri?.host;
    if (!host || !/^https?$/.test(uri.scheme)) {
      return tab.label;
    }
    if (host == "mail.google.com") {
      return "Gmail";
    }
    if (host == "gemini.google.com") {
      return "Gemini";
    }
    let base = host;
    try {
      base = Services.eTLD.getBaseDomainFromHost(host);
    } catch (e) {}
    const word = base.split(".")[0].toLowerCase();
    return SITE_NAMES[word] ?? word.charAt(0).toUpperCase() + word.slice(1);
  } catch (e) {
    return tab.label;
  }
}

// Section: the browser

/**
 * Dia-style top bar colour: the bar above the page (buttons and address)
 * takes the colour of the website's own top edge, e.g. dark on YouTube's
 * dark theme and white on Wikipedia. The colour is read from a tiny
 * snapshot of the page's top rows, and the icons and text switch between
 * light and dark so they stay readable.
 */
// Every tab icon read so far: address -> {color: "r, g, b" or "", tone:
// "dark", "light" or ""}.
const iconColors = new Map();

/**
 * Tab looks (Settings > Tabs > Tab look): "default", "accent" (the chosen
 * tab takes the space's colour, with an outline) or "icon" (each tab is
 * tinted with its icon's colour). For "icon", each tab's favicon colour is
 * read once and kept on the tab as --core-tab-color.
 */
export function initCoreTabLook() {
  const PREF = "core.tabs.look";
  const root = document.documentElement;
  const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.width = canvas.height = 16;
  const colorOf = iconColors;
  const look = () => {
    const value = Services.prefs.getStringPref(PREF, "default");
    return ["accent", "solid", "icon", "dia", "arc", "studio"].includes(value) ? value : "default";
  };

  // The icon's main colour: the average of its coloured pixels, weighted
  // by how colourful they are (white, black and grey parts don't count).
  const readColor = src =>
    new Promise(resolve => {
      const image = new Image();
      image.onload = async () => {
        try {
          // Drawn straight from the image, an SVG without a size of its own
          // comes out squeezed to half its width (Firefox 162).
          const icon = await createImageBitmap(image, { resizeWidth: 16, resizeHeight: 16 });
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          ctx.clearRect(0, 0, 16, 16);
          ctx.drawImage(icon, 0, 0);
          icon.close();
          const data = ctx.getImageData(0, 0, 16, 16).data;
          let r = 0, g = 0, b = 0, weight = 0;
          // Also: is the icon dark (or light) all over? Then it can
          // vanish on a tab of the same colour. Thin lines are half
          // see-through at this size, so each pixel counts by its alpha.
          let opaque = 0, dark = 0, light = 0;
          for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3] / 255;
            const max = Math.max(data[i], data[i + 1], data[i + 2]);
            const min = Math.min(data[i], data[i + 1], data[i + 2]);
            const chroma = (max - min) / 255;
            opaque += a;
            if (max < 115) {
              dark += a;
            } else if (min > 190) {
              light += a;
            }
            if (a < 0.4 || chroma < 0.18 || max < 40) {
              continue;
            }
            const w = a * chroma;
            r += data[i] * w;
            g += data[i + 1] * w;
            b += data[i + 2] * w;
            weight += w;
          }
          let tone = "";
          if (opaque > 4) {
            tone = dark / opaque > 0.8 ? "dark" : light / opaque > 0.8 ? "light" : "";
          }
          resolve({
            color:
              weight > 3
                ? `${Math.round(r / weight)}, ${Math.round(g / weight)}, ${Math.round(b / weight)}`
                : "",
            tone,
          });
        } catch (e) {
          resolve({ color: "", tone: "" });
        }
      };
      image.onerror = () => resolve({ color: "", tone: "" });
      image.src = src;
    });

  // A plain black icon on a dark selected tab (or a white one on a light
  // tab) sits on a small contrasting tile so it stays visible. On a tab you
  // are not on, the icon itself turns white (or dark): "flip" (2.03
  // recording).
  // What a tab's icon needs (read only; see backing).
  const backingWanted = tab => {
    if (!tab?.isConnected) {
      return null;
    }
    const info = colorOf.get(tab.getAttribute("image") || "");
    let want = "";
    if (info?.tone && tab.hasAttribute("zen-essential")) {
      // Essentials sit on see-through tiles: the sidebar decides.
      // A skin's sidebar can be light whatever the theme is (Hive).
      const fixed = root.hasAttribute("core-skin") && /^(light|dark)$/.exec(getComputedStyle(gBrowser.tabContainer).colorScheme)?.[0];
      const attr = root.getAttribute("zen-should-be-dark-mode");
      const dark = fixed ? fixed == "dark" : attr ? attr == "true" : window.matchMedia("(prefers-color-scheme: dark)").matches;
      if (info.tone == "dark" && dark) {
        want = "light";
      } else if (info.tone == "light" && !dark) {
        want = "dark";
      }
    } else if (info?.tone && tab.matches("[selected], [visuallyselected]")) {
      const pill =
        tab.closest("tab-group[split-view-group]")?.querySelector(":scope > .tab-group-container") ?? null;
      let rgba = null;
      for (const el of [tab.querySelector(".tab-background"), pill]) {
        const m = el && getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
        if (m && (m[3] === undefined || +m[3] > 0.5)) {
          rgba = m.map(Number);
          break;
        }
      }
      if (rgba) {
        const lum = (rgba[0] * 0.2126 + rgba[1] * 0.7152 + rgba[2] * 0.0722) / 255;
        if (info.tone == "dark" && lum < 0.35) {
          want = "light";
        } else if (info.tone == "light" && lum > 0.7) {
          want = "dark";
        }
      }
    } else if (info?.tone && !tab.getAttribute("image").startsWith("chrome:")) {
      // The name is always readable, so its colour tells what is behind it
      // in every skin. (MYRA's own icons already take the name's colour.)
      const label = tab.querySelector(".tab-label");
      const ink = label && InspectorUtils.colorToRGBA(getComputedStyle(label).color);
      if (ink && (ink.r * 0.2126 + ink.g * 0.7152 + ink.b * 0.0722 > 127) == (info.tone == "dark")) {
        want = "flip";
      }
    }
    return want;
  };
  const setBacking = (tab, want) => {
    if (want === null || (tab.getAttribute("core-icon-backing") ?? "") == want) {
      return;
    }
    if (want) {
      tab.setAttribute("core-icon-backing", want);
    } else {
      tab.removeAttribute("core-icon-backing");
    }
  };
  // Checked now and again once the tab's colour has finished fading. All
  // are measured first and changed after: changing one between measuring
  // the next made the browser redo its styles for each tab (lag when a
  // tab opened, 7.20 recording).
  let recheckTimer = 0;
  const recheckNow = () => {
    const tabs = gBrowser.tabs.filter(
      tab =>
        tab.hasAttribute("core-icon-backing") ||
        tab.selected ||
        tab.hasAttribute("visuallyselected") ||
        colorOf.get(tab.getAttribute("image"))?.tone
    );
    const wants = tabs.map(backingWanted);
    tabs.forEach((tab, i) => setBacking(tab, wants[i]));
  };
  // Many calls in one frame (every restored tab sends one) check once.
  let recheckFrame = 0;
  // In an idle moment (soon after, never in the middle of drawing a frame
  // of a tab opening or switching).
  const recheck = () => {
    if (!recheckFrame) {
      recheckFrame = requestIdleCallback(
        () => {
          recheckFrame = 0;
          recheckNow();
        },
        { timeout: 150 }
      );
    }
    clearTimeout(recheckTimer);
    recheckTimer = setTimeout(recheckNow, 450);
  };

  const paint = async tab => {
    if (!tab?.isConnected) {
      return;
    }
    const src = tab.getAttribute("image") || "";
    if (!src) {
      tab.style.removeProperty("--core-tab-color");
      tab.removeAttribute("core-icon-backing");
      return;
    }
    if (!colorOf.has(src)) {
      colorOf.set(src, await readColor(src));
      tab.dispatchEvent(new CustomEvent("CoreIconRead", { bubbles: true }));
    }
    if (tab.getAttribute("image") != src) {
      return; // the icon changed meanwhile; that change paints again
    }
    recheck();
    if (look() != "icon" || tab.hasAttribute("zen-essential")) {
      return;
    }
    const color = colorOf.get(src).color;
    if (color) {
      tab.style.setProperty("--core-tab-color", color);
    } else {
      tab.style.removeProperty("--core-tab-color");
    }
  };

  const ACCENT_PREF = "core.tabs.accent-color";
  const applyAccent = () => {
    const own = skinAccent() ? "auto" : Services.prefs.getStringPref(ACCENT_PREF, "auto");
    root.style.setProperty("--core-tab-accent", own == "auto" ? "var(--core-bar-strong, var(--core-strong))" : own);
    recheck();
  };
  applyAccent();
  for (const pref of [ACCENT_PREF, ...ACCENT_PREFS]) {
    Services.prefs.addObserver(pref, applyAccent);
    window.addEventListener("unload", () => Services.prefs.removeObserver(pref, applyAccent), { once: true });
  }
  // Chameleon look: "auto" uses each tab's icon colour; a chosen colour
  // ("#rrggbb") tints every selected tab the same.
  const CHAMELEON_PREF = "core.tabs.chameleon-color";
  const applyChameleon = () => {
    const color = Services.prefs.getStringPref(CHAMELEON_PREF, "auto");
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
    if (m) {
      root.style.setProperty(
        "--core-chameleon-color",
        m.slice(1).map(h => parseInt(h, 16)).join(", ")
      );
    } else {
      root.style.removeProperty("--core-chameleon-color");
    }
    recheck();
  };
  applyChameleon();
  Services.prefs.addObserver(CHAMELEON_PREF, applyChameleon);
  window.addEventListener("unload", () => Services.prefs.removeObserver(CHAMELEON_PREF, applyChameleon), {
    once: true,
  });
  // With tabs on top the default is Chrome's look (the tab joined to the
  // page's bar); the sidebar's Tab look is used there only when asked
  // (Settings > Sidebar & Tabs > "Use my tab look on the top bar").
  const TOP_LOOK_PREF = "core.tabs.top-bar-use-look";
  const apply = () => {
    const onTop = !Services.prefs.getBoolPref("zen.tabs.vertical", true);
    // The sidebar's tab looks do not apply on top: the top bar has its own
    // (Settings > Sidebar & Tabs > Top bar). A skin draws its own tabs.
    const value = onTop || Services.prefs.getStringPref("core.skin", "") ? "default" : look();
    if (value == "default") {
      root.removeAttribute("core-tab-look");
    } else {
      root.setAttribute("core-tab-look", value);
    }
    for (const tab of gBrowser.tabs) {
      paint(tab);
    }
    recheck();
  };
  apply();
  for (const pref of [PREF, TOP_LOOK_PREF, "zen.tabs.vertical", "core.skin"]) {
    Services.prefs.addObserver(pref, apply);
    window.addEventListener("unload", () => Services.prefs.removeObserver(pref, apply), { once: true });
  }
  // Settings > Tabs > Tab size: "compact" makes tabs smaller, like Dia's.
  const SIZE_PREF = "core.tabs.size";
  const applySize = () => {
    const compact = Services.prefs.getStringPref(SIZE_PREF, "default") == "compact";
    root.toggleAttribute("core-tabs-compact", compact);
  };
  applySize();
  Services.prefs.addObserver(SIZE_PREF, applySize);
  // Settings > Tab Studio: your own selected-tab design, as variables.
  try {
    const scope = {};
    Services.scriptloader.loadSubScript("chrome://browser/content/zen-components/core-tab-studio.js", scope);
    const studio = scope.CoreTabStudio;
    const applyStudio = () => studio.apply(root, studio.read());
    applyStudio();
    Services.prefs.addObserver(studio.PREF, applyStudio);
    window.addEventListener("unload", () => Services.prefs.removeObserver(studio.PREF, applyStudio), {
      once: true,
    });
  } catch (e) {
    console.error("Tab Studio", e);
  }
  // Settings > Fonts: the browser, sidebar and address bar fonts.
  const applyFonts = () => {
    for (const part of ["ui", "sidebar", "urlbar"]) {
      const value = Services.prefs.getStringPref(`core.fonts.${part}`, "");
      if (value) {
        root.style.setProperty(`--core-font-${part}`, value);
        root.setAttribute(`core-font-${part}`, "true");
      } else {
        root.style.removeProperty(`--core-font-${part}`);
        root.removeAttribute(`core-font-${part}`);
      }
    }
  };
  applyFonts();
  Services.prefs.addObserver("core.fonts.", applyFonts);
  window.addEventListener("unload", () => Services.prefs.removeObserver("core.fonts.", applyFonts), {
    once: true,
  });
  // Settings > Appearance > Page corners and Page margin.
  const applyPage = () => {
    const corners = Services.prefs.getStringPref("core.page.corners", "rounded");
    if (corners == "sharp" || corners == "round" || corners == "window") {
      root.setAttribute("core-page-corners", corners);
    } else {
      root.removeAttribute("core-page-corners");
    }
    root.toggleAttribute(
      "core-page-no-margin",
      Services.prefs.getStringPref("core.page.margin", "normal") == "none"
    );
  };
  applyPage();
  Services.prefs.addObserver("core.page.", applyPage);
  window.addEventListener("unload", () => Services.prefs.removeObserver("core.page.", applyPage), {
    once: true,
  });
  // Settings > Tabs > Tab spacing: tight, normal or airy.
  const SPACING_PREF = "core.tabs.spacing";
  const applySpacing = () => {
    const value = Services.prefs.getStringPref(SPACING_PREF, "normal");
    if (value == "tight" || value == "airy") {
      root.setAttribute("core-tabs-spacing", value);
    } else {
      root.removeAttribute("core-tabs-spacing");
    }
  };
  applySpacing();
  Services.prefs.addObserver(SPACING_PREF, applySpacing);
  window.addEventListener("unload", () => Services.prefs.removeObserver(SPACING_PREF, applySpacing), {
    once: true,
  });
  // Settings > Tabs > Tab size, Tab spacing and Roundness sliders: a tab
  // height, a gap between tabs and corner roundness in pixels. 0 (height)
  // or -1 (gap, roundness) is Auto: the tab look's own (Arc's tabs are
  // taller and closer, for example).
  const applyMetrics = () => {
    const height = Services.prefs.getIntPref("core.tabs.height", 0);
    const gap = Services.prefs.getIntPref("core.tabs.gap", -1);
    if (height >= 20) {
      root.style.setProperty("--ba-tab-height", `${height}px`);
      root.setAttribute("core-tab-height", "");
    } else {
      root.style.removeProperty("--ba-tab-height");
      root.removeAttribute("core-tab-height");
    }
    // The chosen tab's whiteness in %, for the white-veil looks.
    const white = Services.prefs.getIntPref("core.tabs.whiteness", -1);
    if (white >= 0) {
      root.style.setProperty("--ba-tab-white", String(white / 100));
      root.setAttribute("core-tab-white", "");
    } else {
      root.style.removeProperty("--ba-tab-white");
      root.removeAttribute("core-tab-white");
    }
    const radius = Services.prefs.getIntPref("core.tabs.radius", -1);
    if (radius >= 0) {
      root.style.setProperty("--ba-tab-radius", `${radius}px`);
      root.setAttribute("core-tab-radius", "");
    } else {
      root.style.removeProperty("--ba-tab-radius");
      root.removeAttribute("core-tab-radius");
    }
    if (gap >= 0) {
      root.style.setProperty("--ba-tab-gap", `${gap}px`);
      root.setAttribute("core-tab-gap", "");
    } else {
      root.style.removeProperty("--ba-tab-gap");
      root.removeAttribute("core-tab-gap");
    }
  };
  applyMetrics();
  for (const pref of ["core.tabs.height", "core.tabs.gap", "core.tabs.radius", "core.tabs.whiteness"]) {
    Services.prefs.addObserver(pref, applyMetrics);
    window.addEventListener("unload", () => Services.prefs.removeObserver(pref, applyMetrics), { once: true });
  }
  // Settings > Tabs > Pinned tiles: rounded, sharp or circle.
  const SHAPE_PREF = "core.essentials.shape";
  const applyShape = () => {
    const shape = Services.prefs.getStringPref(SHAPE_PREF, "rounded");
    if (shape == "sharp" || shape == "circle") {
      root.setAttribute("core-essentials-shape", shape);
    } else {
      root.removeAttribute("core-essentials-shape");
    }
  };
  applyShape();
  Services.prefs.addObserver(SHAPE_PREF, applyShape);
  window.addEventListener("unload", () => Services.prefs.removeObserver(SHAPE_PREF, applyShape), { once: true });
  window.addEventListener("unload", () => Services.prefs.removeObserver(SIZE_PREF, applySize), { once: true });
  gBrowser.tabContainer.addEventListener("TabOpen", e => paint(e.target));
  gBrowser.tabContainer.addEventListener("TabAttrModified", e => {
    if (e.detail?.changed?.includes("image")) {
      paint(e.target);
    }
  });
  // Tabs restored or moved between spaces, and essentials turned back into
  // tabs, get their colour too.
  window.addEventListener("ZenWorkspaceAttached", () => apply());
  // The selected tab, the space's colour and light/dark change the
  // background the icon sits on.
  gBrowser.tabContainer.addEventListener("TabSelect", e => paint(e.target).then(recheck));
  window.addEventListener("ZenWorkspacesUIUpdate", recheck);
  // Some sites' icons change with light/dark themselves: read them again.
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    colorOf.clear();
    apply();
  });
  new MutationObserver(recheck).observe(root, { attributes: true, attributeFilter: ["style", "zen-should-be-dark-mode", "core-skin", "ba-bar-ink"] });
}

/**
 * Icon Colour (tab menu): turns the colours of a tab's icon
 * around the colour wheel, so they stay the icon's own colours, only in
 * another hue. Saved for that tab, also after a restart.
 */
export function initCoreIconHue() {
  const KEY = "ba-icon-hue";
  const show = (tab, hue) => {
    hue = Math.round(+hue || 0) % 360;
    if (hue) {
      tab.setAttribute(KEY, hue);
      tab.style.setProperty("--ba-icon-hue", `${hue}deg`);
    } else {
      tab.removeAttribute(KEY);
      tab.style.removeProperty("--ba-icon-hue");
    }
  };
  const save = (tab, hue) => {
    try {
      if (hue) {
        SessionStore.setCustomTabValue(tab, KEY, String(hue));
      } else {
        SessionStore.deleteCustomTabValue(tab, KEY);
      }
    } catch (e) {}
  };
  const restore = tab => {
    try {
      const value = SessionStore.getCustomTabValue(tab, KEY);
      if (value) {
        show(tab, value);
      }
    } catch (e) {}
  };
  const restoreAll = () => {
    for (const tab of gBrowser.tabs) {
      restore(tab);
    }
  };
  restoreAll();
  // Tabs come back from the last session after this runs.
  window.addEventListener("SSWindowRestored", restoreAll);
  gBrowser.tabContainer.addEventListener("SSTabRestoring", e => restore(e.target));
  SessionStore.promiseAllWindowsRestored?.then(restoreAll);

  // The menu item, after "Change Icon…".
  const item = document.createXULElement("menuitem");
  item.id = "core-icon-hue";
  item.setAttribute("label", "Icon Colour…");
  document.getElementById("context_zen-edit-tab-icon")?.after(item);
  this._coreTabMenuItems = { ...this._coreTabMenuItems, [item.id]: item };

  // The panel: a rainbow slider and Reset.
  const panel = document.createXULElement("panel");
  panel.id = "core-icon-hue-panel";
  panel.setAttribute("type", "arrow");
  panel.setAttribute("noautofocus", "true");
  const box = document.createElement("div");
  box.className = "ba-hue-box";
  const title = document.createElement("div");
  title.className = "ba-hue-title";
  title.textContent = "Icon colour";
  const preview = document.createElement("img");
  preview.className = "ba-hue-preview";
  preview.alt = "";
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = "359";
  slider.step = "1";
  slider.className = "ba-hue-slider";
  slider.setAttribute("aria-label", "Hue");
  const reset = document.createElement("button");
  reset.className = "ba-hue-reset";
  reset.textContent = "Reset";
  const row = document.createElement("div");
  row.className = "ba-hue-row";
  row.append(preview, slider);
  box.append(title, row, reset);
  panel.append(box);
  document.getElementById("mainPopupSet")?.append(panel);

  let target = null;
  const update = hue => {
    if (!target) {
      return;
    }
    show(target, hue);
    preview.style.filter = hue % 360 ? `hue-rotate(${hue}deg)` : "";
    reset.disabled = !(hue % 360);
  };
  slider.addEventListener("input", () => update(+slider.value));
  slider.addEventListener("change", () => target && save(target, +slider.value % 360));
  reset.addEventListener("click", () => {
    slider.value = "0";
    update(0);
    if (target) {
      save(target, 0);
    }
  });
  item.addEventListener("command", () => {
    target = TabContextMenu.contextTab;
    if (!target) {
      return;
    }
    const hue = +(target.getAttribute(KEY) || 0);
    slider.value = String(hue);
    preview.src = target.querySelector(".tab-icon-image")?.src || target.getAttribute("image") || "";
    preview.hidden = !preview.src;
    update(hue);
    // Beside the tab, so the tab and its icon stay in view.
    panel.openPopup(target, "end_before", 0, 0, false, false);
  });
  panel.addEventListener("popuphidden", () => {
    if (target) {
      save(target, +slider.value % 360);
    }
    target = null;
  });
}

/**
 * a site with no icon of its own gets a simple globe (drawn in
 * the sidebar's text colour by core-screen.css). Nothing is downloaded.
 */
export function initCoreLetterIcons() {
  const hostOf = tab => {
    let uri = tab.linkedBrowser?.currentURI;
    if ((!uri || uri.spec == "about:blank") && tab.hasAttribute("pending")) {
      try {
        const url = SessionStore.getLazyTabValue(tab, "url");
        uri = url ? Services.io.newURI(url) : uri;
      } catch (e) {}
    }
    try {
      return uri && /^(https?|file|ftp)$/.test(uri.scheme) ? uri.host || uri.filePath.split("/").filter(Boolean).pop() || "" : "";
    } catch (e) {
      return "";
    }
  };
  // While a page loads, its icon spot shows a small loading animation. The
  // globe only comes once the page has finished loading and a short
  // moment more has passed (many sites send their icon just after loading)
  // without the site giving an icon of its own.
  const GRACE_MS = 800;
  const graceUntil = new WeakMap();
  const arrivedTimers = new WeakMap();
  const update = tab => {
    if (!tab?.isConnected || tab.localName != "tab" || tab.closing) {
      return;
    }
    const hasImage = !!tab.getAttribute("image");
    const host = !hasImage ? hostOf(tab) : "";
    // Loading starts before the tab knows its new address, so the ring
    // shows from the first moment (not on the browser's own about: pages).
    const spec = tab.linkedBrowser?.currentURI?.spec ?? "";
    // Pages shown by the browser itself (the new tab page, Settings...)
    // load at once: no ring, and no fade-in of their icon (a new tab's
    // icon came in grey while the tab grew: 27 Nov recording). They are
    // the ones not shown in a web process.
    const ownPage =
      (spec.startsWith("about:") && spec != "about:blank") ||
      spec.startsWith("chrome:") ||
      tab.linkedBrowser?.isRemoteBrowser === false;
    const loading =
      !hasImage &&
      !ownPage &&
      !tab.hasAttribute("pending") &&
      (tab.hasAttribute("busy") || (!!host && (graceUntil.get(tab) ?? 0) > Date.now()));
    if (loading) {
      tab.setAttribute("ba-icon-loading", "true");
      tab.removeAttribute("ba-icon-arrived");
    } else if (tab.hasAttribute("ba-icon-loading")) {
      tab.removeAttribute("ba-icon-loading");
      // The real icon or the globe fades in where the loading was. The
      // mark goes once that has played: left on, the fade-in played again
      // each time the tab's box was rebuilt, e.g. after every drag (the
      // icon "flickered" on drop, 26 Nov recording).
      tab.setAttribute("ba-icon-arrived", "true");
      clearTimeout(arrivedTimers.get(tab));
      arrivedTimers.set(
        tab,
        setTimeout(() => {
          if (!tab.hasAttribute("ba-icon-loading")) {
            tab.removeAttribute("ba-icon-arrived");
          }
        }, 400)
      );
    }
    if (host && !loading) {
      tab.setAttribute("ba-letter-icon", "true");
    } else if (tab.hasAttribute("ba-letter-icon")) {
      tab.removeAttribute("ba-letter-icon");
    }
  };
  const loadEnded = tab => {
    graceUntil.set(tab, Date.now() + GRACE_MS);
    update(tab);
    setTimeout(() => update(tab), GRACE_MS + 50);
  };
  let all = 0;
  const updateAll = () => {
    all = 0;
    for (const tab of gBrowser.tabs) {
      update(tab);
    }
  };
  const soon = () => (all ||= setTimeout(updateAll, 200));
  updateAll();
  gBrowser.tabContainer.addEventListener("TabOpen", e => setTimeout(() => update(e.target), 50));
  // A moved tab's box is rebuilt, which played Zen's draw-in of the close
  // "×" again (one frame of a bent ×, on every drop). TabMove comes
  // before that rebuild is styled, so the draw-in is skipped for it.
  const movedTimers = new WeakMap();
  gBrowser.tabContainer.addEventListener("TabMove", e => {
    const tab = e.target;
    tab.setAttribute("ba-just-moved", "true");
    clearTimeout(movedTimers.get(tab));
    movedTimers.set(tab, setTimeout(() => tab.removeAttribute("ba-just-moved"), 300));
  });
  gBrowser.tabContainer.addEventListener("TabAttrModified", e => {
    const changed = e.detail?.changed ?? [];
    if (changed.includes("busy") && !e.target.hasAttribute("busy")) {
      loadEnded(e.target);
    } else if (changed.some(name => ["image", "label", "pending", "busy"].includes(name))) {
      update(e.target);
    }
  });
  gBrowser.addTabsProgressListener({
    onLocationChange(browser) {
      const tab = gBrowser.getTabForBrowser(browser);
      setTimeout(() => update(tab), 400);
    },
  });
  window.addEventListener("ZenWorkspacesUIUpdate", soon);
  setTimeout(updateAll, 3000);
}

/**
 * Dia-style card when you rest the pointer on a sidebar tab.
 * Title, site, and three actions: Essentials, bookmark, split view.
 */
export function initCoreTabHoverCard() {
  const DELAY = 500;
  // A plain card in the top layer (not a native pop-up, which adds its
  // own frame and arrow around it).
  const panel = document.createElement("div");
  panel.id = "core-tab-card";
  panel.setAttribute("popover", "manual");
  const isOpen = () => panel.matches(":popover-open");
  const box = document.createElement("div");
  box.className = "core-tab-card-box";
  const title = document.createElement("div");
  title.className = "core-tab-card-title";
  const host = document.createElement("div");
  host.className = "core-tab-card-host";
  const actions = document.createElement("div");
  actions.className = "core-tab-card-actions";
  // A small picture of the page (Settings > Tabs), for pages that are
  // loaded and not already on screen.
  const shot = document.createElement("div");
  shot.className = "core-tab-card-shot";
  const wantsShot = tab =>
    Services.prefs.getBoolPref("core.tabs.card-preview", true) &&
    !!tab.linkedBrowser &&
    !tab.hasAttribute("pending") &&
    !tab.selected &&
    !tab.hasAttribute("zen-empty-tab");
  const button = (name, label, onClick) => {
    const b = document.createElement("button");
    b.className = "core-tab-card-button";
    b.setAttribute("action", name);
    b.title = label;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", e => {
      e.stopPropagation();
      const tab = this._coreCardTab;
      hide(true);
      if (tab?.isConnected) {
        onClick(tab);
      }
    });
    actions.append(b);
    return b;
  };
  const pinButton = button("pin", "Add to Essentials", tab => {
    if (tab.hasAttribute("zen-essential")) {
      gZenPinnedTabManager.removeEssentials(tab);
    } else {
      gZenPinnedTabManager.addToEssentials(tab);
    }
  });
  const bookmarkButton = button("bookmark", "Bookmark", async tab => {
    const url = tab.linkedBrowser?.currentURI;
    if (!url) {
      return;
    }
    const existing = await PlacesUtils.bookmarks.fetch({ url });
    if (existing) {
      await PlacesUtils.bookmarks.remove(existing);
    } else {
      await PlacesUtils.bookmarks.insert({
        parentGuid: PlacesUtils.bookmarks.unfiledGuid,
        url,
        title: tab.label,
      });
    }
  });
  // Split: another tab splits with the current one straight away; on the
  // current tab, a menu asks which tab to split with (like Dia).
  const splitMenu = document.createXULElement("menupopup");
  splitMenu.id = "core-split-with-menu";
  document.getElementById("mainPopupSet").append(splitMenu);
  splitMenu.addEventListener("popuphidden", () => hide());
  const splitButton = document.createElement("button");
  splitButton.className = "core-tab-card-button";
  splitButton.setAttribute("action", "split");
  actions.append(splitButton);
  splitButton.addEventListener("click", e => {
    e.stopPropagation();
    const tab = this._coreCardTab;
    const current = gBrowser.selectedTab;
    if (!tab?.isConnected) {
      return;
    }
    if (tab !== current) {
      hide(true);
      gZenViewSplitter.splitTabs([current, tab], undefined, 1);
      return;
    }
    splitMenu.replaceChildren();
    const caption = document.createXULElement("menucaption");
    caption.setAttribute("label", "SPLIT WITH TAB");
    splitMenu.append(caption);
    for (const other of gBrowser.visibleTabs) {
      if (other === current || other.hasAttribute("zen-empty-tab") || other.hasAttribute("zen-glance-tab")) {
        continue;
      }
      const item = document.createXULElement("menuitem");
      item.className = "menuitem-iconic";
      item.setAttribute("label", other.label);
      const icon = other.getAttribute("image");
      if (icon) {
        item.setAttribute("image", icon);
      }
      item.addEventListener("command", () => {
        hide(true);
        gZenViewSplitter.splitTabs([current, other], undefined, 1);
      });
      splitMenu.append(item);
    }
    splitMenu.openPopup(splitButton, "after_start", 0, 6);
  });
  box.append(shot, title, host, actions);
  panel.append(box);
  (document.getElementById("zen-main-app-wrapper") ?? document.body ?? document.documentElement).append(panel);

  let timer = null;
  let hideTimer = null;
  this._coreCardHide = () => hide(true);
  const hide = (now = false) => {
    clearTimeout(timer);
    timer = null;
    clearTimeout(hideTimer);
    const close = () => {
      // Keep the card while its "split with" menu is open.
      if (splitMenu.state == "open" || splitMenu.state == "showing") {
        return;
      }
      this._coreCardTab = null;
      if (isOpen()) {
        panel.hidePopover();
      }
    };
    if (now) {
      close();
    } else {
      hideTimer = setTimeout(close, 150);
    }
  };
  const show = async tab => {
    if (!tab.isConnected || tab.hasAttribute("zen-empty-tab")) {
      return;
    }
    this._coreCardTab = tab;
    title.textContent = tab.label;
    // The picture's room is kept from the start so the card doesn't jump
    // when it arrives.
    const withShot = wantsShot(tab);
    shot.hidden = !withShot;
    shot.replaceChildren();
    shot.removeAttribute("ready");
    if (withShot) {
      const canvas = document.createElement("canvas");
      canvas.width = 320 * window.devicePixelRatio;
      canvas.height = 168 * window.devicePixelRatio;
      PageThumbs.captureTabPreviewThumbnail(tab.linkedBrowser, canvas)
        .then(captured => {
          if (captured && this._coreCardTab === tab) {
            shot.replaceChildren(canvas);
            shot.setAttribute("ready", "true");
          }
        })
        .catch(() => {});
    }
    let hostText = "";
    try {
      const uri = tab.linkedBrowser.currentURI;
      // Web pages show their site; browser pages (New Tab…) show nothing.
      hostText = /^https?$/.test(uri.scheme)
        ? uri.host.replace(/^www\./, "")
        : /^(about|chrome|moz-extension)$/.test(uri.scheme)
          ? ""
          : uri.spec;
    } catch (e) {}
    host.textContent = hostText;
    host.hidden = !hostText;
    pinButton.toggleAttribute("active", tab.hasAttribute("zen-essential"));
    pinButton.title = tab.hasAttribute("zen-essential")
      ? "Remove from Essentials"
      : "Add to Essentials";
    const isCurrent = tab === gBrowser.selectedTab;
    splitButton.toggleAttribute("current", isCurrent);
    splitButton.dataset.tip = isCurrent ? "Add Split with\u2026" : "Add as Split with current tab";
    splitButton.setAttribute("aria-label", splitButton.dataset.tip);
    bookmarkButton.removeAttribute("active");
    const essential = tab.hasAttribute("zen-essential");
    // Right at the sidebar's edge, centred on the tab (below Essentials).
    const rect = tab.getBoundingClientRect();
    if (!isOpen()) {
      panel.showPopover();
    }
    // Its own size, not the on-screen box (it pops in with a scale).
    const card = { width: panel.firstElementChild.offsetWidth };
    const cardHeight = panel.firstElementChild.offsetHeight;
    // Below the tab when tabs are on top; beside it in the sidebar, on the
    // page's side. A sidebar on the right (right-to-left, or the "sidebar
    // on the right" setting) used to get the card pushed back over its
    // own tabs, where it caught the mouse and tabs could not be dragged.
    const below = essential || document.documentElement.hasAttribute("core-top-tabs");
    const sidebarOnRight = rect.left + rect.width / 2 > window.innerWidth / 2;
    let left = below ? rect.left : sidebarOnRight ? rect.left - 6 - card.width : rect.right + 6;
    let top = below ? rect.bottom + 6 : rect.top + rect.height / 2 - cardHeight / 2;
    top = Math.max(6, Math.min(top, window.innerHeight - cardHeight - 6));
    left = Math.max(6, Math.min(left, window.innerWidth - 190));
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
    try {
      const bm = await PlacesUtils.bookmarks.fetch({ url: tab.linkedBrowser.currentURI });
      if (this._coreCardTab === tab) {
        bookmarkButton.toggleAttribute("active", !!bm);
      }
    } catch (e) {}
  };

  const tabsBox = document.getElementById("navigator-toolbox") ?? document;
  tabsBox.addEventListener("mouseover", event => {
    const tab = event.target.closest?.("tab.tabbrowser-tab");
    if (!tab) {
      return;
    }
    // Not while a tab is being dragged (the card sat on top of the drag).
    if (gBrowser.tabContainer.hasAttribute("movingtab") || gBrowser.tabContainer.hasAttribute("core-tab-sliding")) {
      clearTimeout(timer);
      hide();
      return;
    }
    clearTimeout(hideTimer);
    if (tab === this._coreCardTab && isOpen()) {
      return;
    }
    clearTimeout(timer);
    if (isOpen()) {
      // Moving between tabs: switch the card straight away.
      show(tab);
      return;
    }
    timer = setTimeout(() => show(tab), DELAY);
  });
  tabsBox.addEventListener("mouseout", event => {
    const tab = event.target.closest?.("tab.tabbrowser-tab");
    if (tab && !tab.contains(event.relatedTarget) && !panel.contains(event.relatedTarget)) {
      hide();
    }
  });
  panel.addEventListener("mouseover", () => clearTimeout(hideTimer));
  panel.addEventListener("mouseout", event => {
    if (!panel.contains(event.relatedTarget)) {
      hide();
    }
  });
  for (const type of ["mousedown", "dragstart", "TabSelect", "TabClose"]) {
    window.addEventListener(type, e => {
      if (!panel.contains(e.target)) {
        hide(true);
      }
    }, true);
  }
  window.addEventListener("wheel", () => hide(true), { capture: true, passive: true });
}

/**
 * Tabs on top: groups open, close, appear and go away the way the earlier design
 * does it (and Chrome and Brave): each tab's width runs to or from
 * nothing while it fades, so everything after it slides along with it.
 * While a piece moves it carries [ba-w-anim] and the top-bar stylesheet
 * takes its width, padding, margins and opacity from the variables set
 * here, frame by frame, over whatever else would size it.
 */
/**
 * 11 Dec 2026 (5.42 recording): switching tabs, the highlight of the tab you
 * are on slides from the tab you left to the new one, in every tab look
 * (on top and on the side). Only the tab's background moves; the text stays.
 * When the two tabs are far apart or not both shown, it fades in instead.
 */
/**
 * Split view recording (confirmed tweaks): with tabs on top, the split pair
 * you are on is ONE tab in the look's own selected-tab style, whatever the
 * tab look, colour, glass or address row: the look still draws the tab you
 * are on (its .tab-background), so its real fill, edge, shadow, corners
 * and height are copied onto the pair (--ba-sp-*), and that small chip is
 * hidden. Before, the pair was a faint box with a second shape inside it.
 */
/*
 * 10.04 recording: in split view the outline around the page you are on
 * follows the window's rounded corners where that page meets them (it was
 * square there and cut off by the window's curve). Each page that touches
 * the window's bottom-left or bottom-right gets ba-pane-bl / ba-pane-br.
 */
export function initCorePaneCorners() {
  const panels = document.getElementById("tabbrowser-tabpanels");
  if (!panels) {
    return;
  }
  let queued = false;
  // The window's own corner (measured on macOS Tahoe: about 17 pt), or the
  // page's own rounder corner when it has one.
  const R = () => {
    const own = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--core-card-radius")) || 0;
    return `${Math.max(17, own)}px`;
  };
  const mark = () => {
    queued = false;
    // Only a split's pages, and pages that were one: measuring every open
    // tab's page made each switch slower the more tabs were open.
    const panes = panels.querySelectorAll(':scope > .browserSidebarContainer:is([zen-split="true"], [ba-pane-bl], [ba-pane-br])');
    if (!panes.length) {
      return;
    }
    const W = window.innerWidth, H = window.innerHeight;
    for (const pane of panes) {
      const split = pane.getAttribute("zen-split") == "true";
      const r = pane.getBoundingClientRect();
      const bottom = split && r.height > 0 && r.bottom >= H - 2;
      // Set on the page itself: the page-card rules outrank any sheet rule.
      for (const [attr, prop, on] of [["ba-pane-bl", "border-bottom-left-radius", bottom && r.left <= 2], ["ba-pane-br", "border-bottom-right-radius", bottom && r.right >= W - 2]]) {
        if (on) {
          if (!pane.hasAttribute(attr)) {
            pane.setAttribute(attr, "");
          }
          const want = R();
          if (pane.style.getPropertyValue(prop) != want || pane.style.getPropertyPriority(prop) != "important") {
            pane.style.setProperty(prop, want, "important");
          }
        } else if (pane.hasAttribute(attr)) {
          pane.removeAttribute(attr);
          pane.style.removeProperty(prop);
        }
      }
    }
  };
  const queue = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(() => requestAnimationFrame(mark));
    }
  };
  // 10.27 recording: a new split slides into place, so check again once
  // it has settled (the first check saw it mid-slide and missed the corner).
  let later = [];
  const settle = () => {
    queue();
    later.forEach(clearTimeout);
    later = [120, 300, 600].map(ms => setTimeout(queue, ms));
  };
  const mo = new MutationObserver(settle);
  mo.observe(panels, { childList: true, attributes: true, subtree: true, attributeFilter: ["zen-split", "zen-split-view", "class"] });
  new MutationObserver(queue).observe(panels, { attributes: true, subtree: true, attributeFilter: ["style"] });
  panels.addEventListener("transitionend", queue);
  panels.addEventListener("animationend", queue);
  window.addEventListener("resize", queue);
  window.addEventListener("ZenSplitViewTabsSplit", settle);
  window.addEventListener("unload", () => mo.disconnect(), { once: true });
  queue();
}

export function initCoreSplitPaint() {
  const root = document.documentElement;
  let queued = false;
  // 9.36 recording: with tabs on top a split is ONE tab, a little wider,
  // with every site's icon and the sites' names only ("YouTube & ChatGPT").
  const ONE = ["ba-sp-icons", "ba-sp-title"];
  const ONE_PARTS = ONE.map(c => "." + c).join(",");
  // 3.18 and 4.12 recordings: the split is a NORMAL tab of the row, the same
  // size as any other; its icons on one white pill tell it apart.
  // Its group and box step aside (display: contents, attribute ba-one on
  // the group) and the other halves are hidden in CSS; the first tab
  // carries both icons and names.
  const unmirror = tab => {
    if (tab.hasAttribute("ba-sp-mirror")) {
      tab.removeAttribute("ba-sp-mirror");
      if (!tab.selected) {
        tab.removeAttribute("visuallyselected");
      }
    }
  };
  const undoOne = box => {
    const group = box.parentElement;
    group?.removeAttribute("ba-one");
    for (const el of box.querySelectorAll(ONE_PARTS)) {
      el.remove();
    }
    box.querySelectorAll(":scope > .tabbrowser-tab").forEach(unmirror);
  };
  const oneTab = box => {
    const tabs = [...box.querySelectorAll(":scope > .tabbrowser-tab")];
    if (!onTop || tabs.length < 2) {
      undoOne(box);
      return;
    }
    const first = tabs[0];
    const content = first.querySelector(".tab-content");
    if (!content) {
      return;
    }
    let icons = content.querySelector(".ba-sp-icons");
    if (!icons) {
      icons = document.createElement("span");
      icons.className = "ba-sp-icons no-squircles";
      (content.querySelector(".tab-icon-stack") ?? content.firstChild)?.after(icons);
    }
    const srcs = tabs.map(t => t.getAttribute("image") || "chrome://global/skin/icons/defaultFavicon.svg");
    if (icons.childElementCount != srcs.length || [...icons.children].some((img, i) => img.getAttribute("src") != srcs[i])) {
      icons.replaceChildren(...srcs.map(src => {
        const img = document.createElement("img");
        img.className = "ba-sp-icon";
        img.setAttribute("src", src);
        return img;
      }));
    }
    // They sit on white: a white icon turns black there.
    srcs.forEach((src, i) => icons.children[i].toggleAttribute("flip", iconColors.get(src)?.tone == "light"));
    let title = content.querySelector(".ba-sp-title");
    if (!title) {
      title = document.createElement("span");
      title.className = "ba-sp-title";
      (content.querySelector(".tab-label-container") ?? icons).after(title);
    }
    const text = tabs.map(tab => siteName.call(this, tab)).join(" & ");
    if (title.textContent != text) {
      title.textContent = text;
    }
    first.setAttribute("tooltiptext", tabs.map(t => t.label).join("\n"));
    box.parentElement?.setAttribute("ba-one", "");
    // The tab you are on is shown as on, whichever half has the focus.
    const on = tabs.some(t => t.selected);
    if (on && !first.selected) {
      // (Written only when missing: the observer below would run for ever.)
      if (!first.hasAttribute("visuallyselected")) {
        first.setAttribute("visuallyselected", "");
      }
      first.setAttribute("ba-sp-mirror", "");
    } else {
      unmirror(first);
    }
  };
  // × on the one tab closes the whole split.
  gBrowser.tabContainer.addEventListener("click", event => {
    const close = event.target.closest?.(".tab-close-button");
    const group = close?.closest("tab-group[split-view-group][ba-one]");
    if (!group || event.button != 0) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    gBrowser.removeTabs([...group.querySelectorAll(".tabbrowser-tab")]);
  }, true);
  // Clicking the one tab returns to the half you were on last.
  gBrowser.tabContainer.addEventListener("TabSelect", event => {
    const tab = event.target;
    const box = tab.closest("tab-group[split-view-group] > .tab-group-container");
    if (!box) {
      return;
    }
    const prev = event.detail?.previousTab;
    const last = box._baLast;
    if (box.parentElement?.hasAttribute("ba-one") && prev && !box.contains(prev) && last && last != tab && box.contains(last) && tab == box.querySelector(":scope > .tabbrowser-tab")) {
      gBrowser.selectedTab = last;
      return;
    }
    box._baLast = tab;
  });
  gBrowser.addTabsProgressListener({
    onLocationChange: () => queue(),
  });
  // 10.32 recording: no divider line on either side of a split drawn as
  // one tab. Its own line is hidden in CSS; the tab drawn just before it
  // (the row can be in another order than the list) is marked here.
  let sepQueued = false;
  const markSep = () => {
    sepQueued = false;
    const old = new Set(gBrowser.tabContainer.querySelectorAll(".tabbrowser-tab[ba-sp-before]"));
    if (root.hasAttribute("core-top-tabs")) {
      const ws = gZenWorkspaces.activeWorkspaceElement;
      const splits = ws?.querySelectorAll("tab-group[split-view-group][ba-one]") ?? [];
      const shown = [...(splits.length ? ws.querySelectorAll(".tabbrowser-tab:not([zen-essential], [zen-empty-tab])") : [])]
        .map(t => [t, t.getBoundingClientRect()])
        .filter(([, r]) => r.width > 6);
      for (const group of splits) {
        const head = group.querySelector(".tabbrowser-tab");
        const hr = head?.getBoundingClientRect();
        if (!hr?.width) {
          continue;
        }
        let best = null;
        for (const [t, r] of shown) {
          if (t != head && Math.abs(r.top - hr.top) < 8 && r.right <= hr.left + 4 && (!best || r.right > best[1].right)) {
            best = [t, r];
          }
        }
        if (best) {
          old.delete(best[0]);
          best[0].setAttribute("ba-sp-before", "");
        }
      }
    }
    for (const t of old) {
      t.removeAttribute("ba-sp-before");
    }
  };
  const queueSep = () => {
    if (!sepQueued) {
      sepQueued = true;
      requestAnimationFrame(() => requestAnimationFrame(markSep));
    }
  };
  for (const type of ["TabMove", "TabOpen", "TabClose", "TabSelect", "TabGrouped", "TabUngrouped", "ZenWorkspacesUIUpdate"]) {
    window.addEventListener(type, () => setTimeout(queueSep, 300));
  }
  let onTop = false;
  const paint = () => {
    queued = false;
    const wasOnTop = onTop;
    onTop = root.hasAttribute("core-top-tabs");
    // In the sidebar a split is drawn by Zen: only what the top row added
    // is taken off, once.
    if (!onTop && !wasOnTop) {
      return;
    }
    queueSep();
    // A tab that left a split keeps nothing of it.
    for (const el of gBrowser.tabContainer.querySelectorAll(ONE_PARTS)) {
      if (!el.closest("tab-group[split-view-group][ba-one]") || !onTop) {
        const tab = el.closest(".tabbrowser-tab");
        el.remove();
        if (tab && !tab.closest("tab-group[split-view-group]")) {
          tab.removeAttribute("tooltiptext");
        }
      }
    }
    for (const tab of gBrowser.tabContainer.querySelectorAll(".tabbrowser-tab[ba-sp-mirror]")) {
      if (!tab.closest("tab-group[split-view-group][ba-one]") || !onTop) {
        unmirror(tab);
      }
    }
    document.querySelectorAll("tab-group[split-view-group] > .tab-group-container").forEach(oneTab);
  };
  const queue = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(paint);
    }
  };
  for (const type of ["TabSelect", "TabGrouped", "TabUngrouped", "TabGroupCreate", "TabAttrModified", "TabMove", "CoreIconRead"]) {
    gBrowser.tabContainer.addEventListener(type, queue);
  }
  window.addEventListener("ZenSplitViewTabsSplit", queue);
  new MutationObserver(queue).observe(root, { attributes: true, attributeFilter: ["core-top-tabs"] });
  // The browser takes "visuallyselected" off the first half a moment after
  // the other half is picked.
  new MutationObserver(queue).observe(gBrowser.tabContainer, { childList: true, subtree: true, attributes: true, attributeFilter: ["visuallyselected"] });
  const branch = "core.top.";
  const observer = { observe: queue };
  Services.prefs.addObserver(branch, observer);
  Services.prefs.addObserver("zen.workspaces.active", observer);
  window.addEventListener("unload", () => {
    Services.prefs.removeObserver(branch, observer);
    Services.prefs.removeObserver("zen.workspaces.active", observer);
  }, { once: true });
  queue();
  setTimeout(queue, 1500);
}
