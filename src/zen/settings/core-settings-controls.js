/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The bigger controls: the colour picker, the look and layout pickers, fonts,
 * mods, and the pieces of the Top Bar page.
 */

"use strict";
(() => {
const {
  appIconModule, browserWindow, buildSwitch, CORE_SKINS, CUSTOM_BG_PREF, CUSTOM_DEFAULT_BG,
  CUSTOM_DEFAULT_FG, CUSTOM_FG_PREF, dkTbGlyph, drawAppIcon, el, getPref, iconNode, isSideSkin,
  makeMenu, openDialog, openInBrowser, paneCleanups, saveCustomIcon, setPref, watchPref, whenShown,
} = SettingsKit;

// The browser's colour picker, at a button. Clicking outside or Esc closes it.
const { colorPicker } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreColorPicker.sys.mjs");
let openPicker = null;

function closeColorPicker() {
  if (!openPicker) {
    return;
  }
  const { panel, anchor, cleanup } = openPicker;
  openPicker = null;
  cleanup();
  anchor.removeAttribute("active");
  panel.setAttribute("closing", "");
  panel.addEventListener("animationend", () => panel.remove(), { once: true });
  setTimeout(() => panel.remove(), 300);
}

/**
 * "Your own colour" in a row of colour dots: a dot that opens the browser's own
 * colour picker (7.49 recording: some rows opened the macOS colour panel).
 * It shows the colour you picked, or a rainbow before you pick one.
 *
 * @param {() => string} current - the value in use (a #hex when your own)
 * @param {(hex: string) => void} onPick
 * @returns {HTMLButtonElement & { sync: () => void }}
 */
function ownColorDot(current, onPick) {
  const dot = el("button", { type: "button", class: "ba-dot ba-own-color", title: "Your own colour", "aria-label": "Your own colour" });
  dot.sync = () => {
    const value = current();
    const own = /^#[0-9a-f]{6}$/i.test(value ?? "");
    dot.style.background = own ? value : "";
    dot.toggleAttribute("ba-own-set", own);
  };
  dot.addEventListener("click", event => {
    event.stopPropagation();
    const value = current();
    openColorPicker(dot, /^#[0-9a-f]{6}$/i.test(value ?? "") ? value : "#8ab4f8", hex => {
      onPick(hex);
      dot.sync();
    });
  });
  dot.sync();
  return dot;
}

function openColorPicker(anchor, value, onChange, onDone = null, onClose = null) {
  const reopen = openPicker?.anchor === anchor;
  closeColorPicker();
  if (reopen) {
    return;
  }
  const picker = colorPicker(document, value, onChange, onDone);
  const { panel } = picker;
  document.documentElement.append(panel);
  let r = anchor.getBoundingClientRect();
  // No room above or below: scroll the page so it opens below, in full.
  if (r.bottom + 8 + panel.offsetHeight >= window.innerHeight && r.top - panel.offsetHeight - 8 < 0) {
    let scroller = anchor.parentElement;
    while (scroller && scroller.scrollHeight <= scroller.clientHeight) {
      scroller = scroller.parentElement;
    }
    scroller?.scrollBy({ top: r.bottom + 8 + panel.offsetHeight + 10 - window.innerHeight, behavior: "instant" });
    r = anchor.getBoundingClientRect();
  }
  const left = Math.min(r.left, window.innerWidth - panel.offsetWidth - 10);
  const below = r.bottom + 8 + panel.offsetHeight < window.innerHeight || r.top - panel.offsetHeight - 8 < 0;
  panel.style.left = `${Math.max(10, left)}px`;
  panel.style.top = below ? `${r.bottom + 8}px` : `${r.top - panel.offsetHeight - 8}px`;
  panel.style.transformOrigin = below ? "top left" : "bottom left";
  anchor.setAttribute("active", "");

  const outside = e => {
    if (!picker.sampling && !panel.contains(e.target) && !anchor.contains(e.target)) {
      closeColorPicker();
    }
  };
  const esc = e => {
    if (e.key == "Escape") {
      e.preventDefault();
      closeColorPicker();
    }
  };
  const onBlur = () => !picker.sampling && closeColorPicker();
  // Next tick, so the click that opened it does not close it.
  setTimeout(() => {
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", esc, true);
    window.addEventListener("blur", onBlur);
  });
  openPicker = {
    panel,
    anchor,
    cleanup() {
      picker.finish();
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", esc, true);
      window.removeEventListener("blur", onBlur);
      onClose?.();
    },
  };
}

function buildAppIconPicker() {
  const icons = [
    // The brand's four app icons (brand guide, page 8) and your own.
    // 5.42 recording: MYRA is macOS's own glass drawing; Flat is the old flat one.
    ...["stable", "flat", "light", "beta", "private"].map(k => {
      const icon = appIconModule().APP_ICONS[k];
      return [k, icon.label, icon.preview];
    }),
    ["custom", "Custom", ""],
  ];
  const grid = el("div", { class: "ba-appicons" });
  // Drawn straight onto the tile (this window does not load data: images).
  const customImg = el("canvas", { width: 228, height: 228, class: "ba-appicon-canvas" });
  for (const [value, label, src] of icons) {
    const img = value == "custom" ? customImg : el("img", { src, alt: "" });
    const b = el(
      "button",
      { class: "ba-appicon", "data-value": value, "aria-label": `${label} icon` },
      img,
      el("span", { text: label })
    );
    b.addEventListener("click", async () => {
      // The row and the colours answer the click at once; the full-size
      // icon is drawn and saved after (it took a moment, so the colours
      // seemed to pop in rather than slide).
      showSelected(value);
      if (value == "custom") {
        await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 320)));
        await saveCustomIcon();
      }
      setPref("core.app-icon", value);
    });
    grid.append(b);
  }

  // The two colours, shown while Custom is picked; each opens the picker.
  let lastSave = null;
  const picker = (label, pref, fallback) => {
    const swatch = el("span", { class: "ba-appicon-swatch" });
    const button = el("button", { class: "ba-appicon-color", type: "button" }, swatch, el("span", { text: label }));
    button.addEventListener("click", e => {
      e.stopPropagation();
      // While dragging only the tile and the swatch follow; the setting and
      // the Dock icon (written into the app, which is slow) change once the
      // colour settles. Saving on every move made the picker stutter.
      openColorPicker(
        button,
        getPref(pref, fallback),
        hex => refreshPreview({ [pref]: hex }),
        hex => {
          setPref(pref, hex);
          refreshPreview();
          // The Dock tile follows at once; macOS's saved copy (which restarts
          // the Dock) is refreshed only once, when the picker closes.
          lastSave = saveCustomIcon();
        },
        async () => {
          await lastSave;
          appIconModule().CoreAppIcon.commitRefresh();
        }
      );
    });
    return [button, swatch];
  };
  const [bgRow, bgInput] = picker("Background", CUSTOM_BG_PREF, CUSTOM_DEFAULT_BG);
  const [fgRow, fgInput] = picker("Icon", CUSTOM_FG_PREF, CUSTOM_DEFAULT_FG);
  const colors = el("div", { class: "ba-appicon-colors" }, bgRow, fgRow);

  function refreshPreview(live = {}) {
    const bg = live[CUSTOM_BG_PREF] ?? getPref(CUSTOM_BG_PREF, CUSTOM_DEFAULT_BG);
    const fg = live[CUSTOM_FG_PREF] ?? getPref(CUSTOM_FG_PREF, CUSTOM_DEFAULT_FG);
    const ctx = customImg.getContext("2d");
    ctx.clearRect(0, 0, 228, 228);
    ctx.drawImage(drawAppIcon(bg, fg, 228), 0, 0);
    bgInput.style.background = bg;
    fgInput.style.background = fg;
  }
  refreshPreview();

  function showSelected(current) {
    for (const b of grid.children) {
      b.toggleAttribute("selected", b.dataset.value == current);
    }
    colors.toggleAttribute("open", current == "custom");
    if (current != "custom") {
      closeColorPicker();
    }
  }
  const sync = () => {
    const value = getPref("core.app-icon", "stable");
    showSelected(["lime", "teal", "lime-stroke", "teal-stroke"].includes(value) ? "stable" : value);
  };
  sync();
  watchPref("core.app-icon", sync);
  return el("div", {}, el("h2", { class: "ba-section-title", text: "App Icon" }), grid, colors);
}


/** New Tab Colour: one accent becomes the two-shade wash on New Tab pages. */
const NEWTAB_ACCENTS = [
  ["auto", "Automatic"],
  ["#008b5d", "Green"],
  ["#007fbd", "Blue"],
  ["#625da5", "Purple"],
  ["#c98400", "Amber"],
  ["#bd556b", "Rose"],
  ["#cc4a55", "Red"],
  ["#c95125", "Orange"],
];





/**
 * Memory limit: how much memory the browser uses right now (all of its
 * processes together), against your limit, as a bar and in words. Updated
 * every two seconds while Settings is open.
 */
function buildMemoryUsageRow() {
  const text = el("span", { class: "ba-row-label" });
  const fill = el("span", { class: "ba-memory-fill" });
  const bar = el("span", { class: "ba-memory-bar" }, fill);
  const row = el(
    "div",
    { class: "ba-row ba-memory-row" },
    iconNode("tool-profiler.svg"),
    el("span", { class: "ba-row-text" }, text, bar)
  );
  const gb = mb => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`);
  const update = async () => {
    try {
      const info = await ChromeUtils.requestProcInfo();
      let bytes = info.memory || 0;
      for (const child of info.children) {
        bytes += child.memory || 0;
      }
      const used = bytes / 1048576;
      const limit = getPref("core.memory.limit", 1536);
      text.textContent = `Using now: ${gb(used)} of ${gb(limit)}`;
      fill.style.width = `${Math.min(100, (used / limit) * 100)}%`;
      row.toggleAttribute("over", used > limit);
    } catch (e) {}
  };
  whenShown(row, () => {
    const timer = setInterval(update, 2000);
    paneCleanups.push(() => clearInterval(timer));
    update();
  });
  return row;
}


/** Side Panels: "Show the side panel", and the panels with their site. */
function buildSidePanelsRow() {
  const wrap = el("div", { class: "ba-sp" });
  const render = () => {
    let panels = [];
    try {
      panels = JSON.parse(getPref("core.sidepanels.panels", "[]"));
    } catch (e) {}
    const list = el("div", { class: "ba-sp-list" });
    for (const p of panels) {
      let host = p.url || p.home;
      try {
        host = new URL(p.url || p.home).host.replace(/^www\./, "");
      } catch (e) {}
      const icon = el("img", { class: "ba-sp-icon", src: p.icon || "chrome://global/skin/icons/defaultFavicon.svg", alt: "" });
      icon.addEventListener("error", () => (icon.src = "chrome://global/skin/icons/defaultFavicon.svg"), { once: true });
      list.append(
        el(
          "div",
          { class: "ba-sp-item" },
          icon,
          el(
            "span",
            { class: "ba-row-text" },
            el("span", { class: "ba-row-label", text: host }),
            el("span", { class: "ba-row-description", text: [p.email, p.title].filter(Boolean).join(" \u00b7 ") || "Own sign-in" })
          )
        )
      );
    }
    wrap.replaceChildren(
      el(
        "div",
        { class: "ba-row" },
        el("button", {
          class: "ba-button ba-button-primary",
          text: "Show the side panel",
          onclick: () => browserWindow()?.gCoreSidePanels?.show(),
        }),
        el("span", { class: "ba-row-description", text: `${panels.length} panel${panels.length == 1 ? "" : "s"}` })
      ),
      list
    );
  };
  render();
  watchPref("core.sidepanels.panels", render);
  return wrap;
}

/** Side Panels: on the right of the window, or the left. */
function buildSidePanelsSideRow() {
  const PREF = "core.sidepanels.side";
  const seg = el("div", { class: "ba-seg", role: "radiogroup", "aria-label": "Side" });
  for (const [value, label] of [["left", "Left"], ["right", "Right"]]) {
    const b = el("button", { type: "button", role: "radio", text: label, "data-value": value });
    b.addEventListener("click", () => setPref(PREF, value));
    seg.append(b);
  }
  const sync = () => {
    const current = getPref(PREF, "right");
    for (const b of seg.children) {
      const on = b.dataset.value == current;
      b.toggleAttribute("selected", on);
      b.setAttribute("aria-checked", on);
    }
  };
  sync();
  watchPref(PREF, sync);
  return el(
    "div",
    { class: "ba-row" },
    el(
      "span",
      { class: "ba-row-text" },
      el("span", { class: "ba-row-label", text: "Side of the window" }),
      el("span", { class: "ba-row-description", text: "Where the side panel floats" })
    ),
    seg
  );
}

const { CoreDarkMode, DARK_THEMES } = ChromeUtils.importESModule("resource:///modules/zen/darkmode/CoreDarkMode.sys.mjs");

// The sliders of its look: name, words, lowest, highest, normal.
const DARK_SLIDERS = [
  ["brightness", "Brightness", 50, 150, 100],
  ["contrast", "Contrast", 50, 150, 100],
  ["sepia", "Sepia", 0, 100, 0],
  ["grayscale", "Grayscale", 0, 100, 0],
  ["dim-images", "Dim pictures", 0, 60, 0],
  ["text-weight", "Bolder text", 0, 100, 0],
];

/** A small sketch of a website, light, then with Dark Mode. */
function darkPreviewPage(dark) {
  const page = el("div", { class: "ba-dm-page" + (dark ? " dark" : "") });
  page.innerHTML =
    '<div class="ba-dm-bar"><i class="dot"></i><i></i><i></i><i></i></div>' +
    '<div class="ba-dm-body"><div class="ba-dm-text"><b></b><s></s><s></s><s class="short"></s><u></u></div>' +
    '<div class="ba-dm-image"></div></div>' +
    '<div class="ba-dm-cards"><span><s></s><s class="short"></s></span><span><s></s><s class="short"></s></span><span><s></s><s class="short"></s></span></div>';
  return page;
}

function buildDarkModePreview() {
  const light = darkPreviewPage(false);
  const dark = darkPreviewPage(true);
  const update = () => {
    const t = CoreDarkMode.colors();
    const [brightness, contrast, sepia, grayscale, dim, weight] = DARK_SLIDERS.map(([name, , , , normal]) => getPref("core.darkmode." + name, normal));
    dark.style.setProperty("--dm-bg", t.bg);
    dark.style.setProperty("--dm-fg", t.fg);
    dark.style.setProperty("--dm-image", `${100 - dim}%`);
    dark.style.setProperty("--dm-weight", `${weight / 100}px`);
    dark.style.filter = `brightness(${brightness}%) contrast(${contrast}%) sepia(${sepia}%) grayscale(${grayscale}%)`;
  };
  update();
  for (const name of ["theme", ...DARK_SLIDERS.map(([name]) => name)]) {
    watchPref("core.darkmode." + name, update);
  }
  return el(
    "div",
    { class: "ba-dm-preview" },
    el("div", { class: "ba-dm-col" }, el("div", { class: "ba-dm-cap", text: "Website" }), light),
    el("span", { class: "ba-dm-arrow", "aria-hidden": "true" }),
    el("div", { class: "ba-dm-col" }, el("div", { class: "ba-dm-cap", text: "With Dark Mode" }), dark)
  );
}

function buildDarkModeColors() {
  const wrap = el("div", { class: "ba-dm-colors" });
  const themes = el("div", { class: "ba-dm-themes" });
  for (const [key, { label }] of Object.entries(DARK_THEMES)) {
    const t = CoreDarkMode.colors(key);
    const b = el(
      "button",
      { class: "ba-dm-theme", "data-value": key },
      el("span", { class: "ba-dm-chip" }, el("i"), el("i", { class: "short" })),
      el("span", { class: "ba-dm-theme-label", text: label })
    );
    b.querySelector(".ba-dm-chip").style.background = t.bg;
    b.querySelector(".ba-dm-chip").style.color = t.fg;
    b.addEventListener("click", () => setPref("core.darkmode.theme", key));
    themes.append(b);
  }
  const syncThemes = () => {
    const current = getPref("core.darkmode.theme", "slate");
    for (const b of themes.children) {
      b.toggleAttribute("selected", b.dataset.value == current);
    }
  };
  syncThemes();
  watchPref("core.darkmode.theme", syncThemes);

  const slider = ([name, label, min, max, normal]) => {
    const pref = "core.darkmode." + name;
    const input = el("input", { type: "range", min, max, step: 1, class: "ba-dm-range" });
    const value = el("span", { class: "ba-dm-value" });
    const sync = () => {
      const v = getPref(pref, normal);
      input.value = v;
      value.textContent = v + "%";
      input.style.setProperty("--fill", `${((v - min) / (max - min)) * 100}%`);
    };
    sync();
    input.addEventListener("input", () => setPref(pref, +input.value));
    watchPref(pref, sync);
    return el("label", { class: "ba-dm-slider" }, el("span", { class: "ba-dm-slider-label", text: label }), input, value);
  };

  wrap.append(
    el("h2", { class: "ba-section-title", text: "Colors" }),
    themes,
    el("div", { class: "ba-dm-sliders" }, ...DARK_SLIDERS.map(slider)),
    el("button", {
      class: "ba-link ba-dm-reset",
      text: "Reset colors",
      onclick: () => {
        for (const name of ["theme", ...DARK_SLIDERS.map(([name]) => name)]) {
          Services.prefs.clearUserPref("core.darkmode." + name);
        }
      },
    })
  );
  return wrap;
}

/** A choice between two ways, each with its own words. The first is the normal one. */
function buildDarkModeChoice(name, label, options) {
  const pref = "core.darkmode." + name;
  const desc = el("span", { class: "ba-row-description" });
  const seg = el("div", { class: "ba-dm-seg" });
  for (const [value, text] of options) {
    seg.append(el("button", { "data-value": value, text, onclick: () => setPref(pref, value) }));
  }
  const sync = () => {
    const now = getPref(pref, options[0][0]);
    for (const b of seg.children) {
      b.toggleAttribute("selected", b.dataset.value == now);
    }
    desc.textContent = options.find(([value]) => value == now)?.[2] ?? "";
  };
  sync();
  watchPref(pref, sync);
  return el(
    "div",
    { class: "ba-row" },
    el("span", { class: "ba-row-text" }, el("span", { class: "ba-row-label", text: label }), desc),
    seg
  );
}

/** The sites you turned off (or on), each with a \u00d7, and a box to add one. */
function buildDarkModeSites() {
  const title = el("span", { class: "ba-row-label" });
  const chips = el("div", { class: "ba-dm-sites" });
  const input = el("input", { type: "text", class: "my-input", spellcheck: "false", placeholder: "Add a site, like example.com", "aria-label": "Add a site" });
  input.addEventListener("keydown", event => {
    if (event.key == "Enter" && CoreDarkMode.addSite(input.value)) {
      input.value = "";
    }
  });
  const sync = () => {
    const { where, sites } = CoreDarkMode.settings;
    title.textContent = where == "every" ? "Sites you turned off" : "Sites you turned on";
    chips.replaceChildren(
      ...sites.map(site =>
        el(
          "span",
          { class: "my-chip" },
          el("span", { class: "my-chip-name", text: site }),
          el("button", { type: "button", class: "my-chip-x", title: `Remove ${site}`, "aria-label": `Remove ${site}`, onclick: () => CoreDarkMode.toggleSite(site) })
        )
      ),
      input
    );
  };
  sync();
  for (const name of ["where", "excluded", "included"]) {
    watchPref("core.darkmode." + name, sync);
  }
  return el("div", { class: "ba-row" }, title, chips);
}

/** "Open Later" and how many things are waiting. */
function buildLaterOpenRow() {
  const count = el("span", { class: "ba-row-description" });
  const update = async () => {
    try {
      const { CoreLater } = ChromeUtils.importESModule(
        "chrome://browser/content/zen-components/CoreLater.sys.mjs"
      );
      await CoreLater.warm();
      const n = CoreLater.count();
      count.textContent = n ? `${n} waiting` : "Nothing waiting";
    } catch (e) {
      count.textContent = "";
    }
  };
  update();
  return el(
    "div",
    { class: "ba-row" },
    el("span", { class: "ba-row-text" }, el("span", { class: "ba-row-label", text: "Your pile" }), count),
    el("button", {
      class: "ba-button ba-button-primary",
      text: "Open Media Dock",
      onclick: () => browserWindow()?.gZenUIManager?.openCoreLater(),
    })
  );
}

/** Plugins > Cinema: open it, and how many videos your library has. */
function buildCinemaOpenRow() {
  const count = el("span", { class: "ba-row-description" });
  const update = async () => {
    let n = 0;
    try {
      const data = await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, "cinema.json"));
      n = (data.items || []).length;
    } catch (e) {}
    count.textContent = n ? `${n} video${n == 1 ? "" : "s"} in your library` : "Your library is empty";
  };
  whenShown(count, () => {
    const observer = () => update();
    Services.obs.addObserver(observer, "core-cinema-changed");
    paneCleanups.push(() => Services.obs.removeObserver(observer, "core-cinema-changed"));
    update();
  });
  return el(
    "div",
    { class: "ba-row" },
    el("button", {
      class: "ba-button ba-button-primary",
      text: "Open Movie Mode",
      onclick: () => browserWindow()?.gZenUIManager?.openCoreCinema(),
    }),
    count
  );
}

// Which plugin to open when Native Plugins shows (e.g. from Privacy).
SettingsKit.pluginToExpand = null;

/**
 * Settings > Tabs > Look: two big pictures of the two layouts. The browser:
 * the address bar and buttons sit on top of the page. Zen: they sit at the
 * top of the sidebar, and the page uses the full height.
 */
function buildLookPicker() {
  const PREF = "zen.view.use-single-toolbar";
  const picture = zen =>
    el(
      "span",
      { class: "ba-look-preview" + (zen ? " zen" : "") },
      el(
        "span",
        { class: "ba-look-side" },
        el("i", { class: "ba-look-dots" }),
        zen ? el("i", { class: "ba-look-url" }) : null,
        el("i", { class: "ba-look-tiles" }),
        el("i", { class: "ba-look-tabs" })
      ),
      el(
        "span",
        { class: "ba-look-page" },
        zen ? null : el("i", { class: "ba-look-bar" }, el("b"), el("i", { class: "ba-look-url" })),
        el("i", { class: "ba-look-body" })
      )
    );
  const row = el("div", { class: "ba-look-picker", role: "radiogroup", "aria-label": "Look" });
  for (const [zen, label, text] of [
    [false, BRAND_NAME, "Address bar on top"],
    [true, "Zen", "Address bar in sidebar"],
  ]) {
    const b = el(
      "button",
      { type: "button", class: "ba-look-choice", role: "radio", "data-zen": String(zen), "aria-label": label },
      picture(zen),
      el("span", { class: "ba-look-label", text: label }),
      el("span", { class: "ba-look-text", text })
    );
    b.addEventListener("click", () => Services.prefs.setBoolPref(PREF, zen));
    row.append(b);
  }
  const sync = () => {
    const zen = String(!!getPref(PREF, false));
    for (const b of row.children) {
      const on = b.dataset.zen == zen;
      b.toggleAttribute("selected", on);
      b.setAttribute("aria-checked", on);
    }
  };
  sync();
  watchPref(PREF, sync);
  return row;
}

/**
 * Appearance > Browser look: the browser, or Arc (everything at once: tabs,
 * search, colours, sidebar, start, Arc's own window colours). The browser
 * puts back what was there before.
 */
/** A built part with a section title above it. *//** A built part with a section title above it. */
function titledNode(title, node) {
  return el("div", { class: "ba-titled" }, el("h2", { class: "ba-section-title", text: title }), node);
}

/** Tab layout: tabs in the sidebar, or in a row on top of the window. */
function buildTabLayoutPicker() {
  const PREF = "zen.tabs.vertical";
  const wrap = el("div", { class: "ba-layout-picker", role: "radiogroup", "aria-label": "Tab layout" });
  for (const [vertical, label, cls] of [
    [true, "Vertical", "ba-layout-side"],
    [false, "Horizontal", "ba-layout-top"],
  ]) {
    const button = el(
      "button",
      { type: "button", class: "ba-layout-choice", role: "radio", "data-vertical": String(vertical), "aria-label": label },
      el("span", { class: `ba-layout-preview ${cls}` }, el("span", { class: "ba-layout-dots" }), el("span", { class: "ba-layout-tabs" })),
      el("span", { class: "ba-layout-label", text: label })
    );
    button.addEventListener("click", () => {
      // 4.28 recording: a skin keeps its own layout, so the other one did
      // nothing. Picking it now takes the skin off first (your own look
      // comes back), then moves the tabs.
      const skin = Services.prefs.getStringPref("core.skin", "");
      if (skin && vertical != isSideSkin(skin)) {
        Services.prefs.setStringPref("core.skin", "");
      }
      Services.prefs.setBoolPref(PREF, vertical);
    });
    wrap.append(button);
  }
  const note = el("p", { class: "ba-layout-skin-note" });
  const sync = () => {
    const vertical = String(!!getPref(PREF, true));
    for (const button of wrap.children) {
      const on = button.dataset.vertical == vertical;
      button.toggleAttribute("selected", on);
      button.setAttribute("aria-checked", on);
    }
    const skin = Services.prefs.getStringPref("core.skin", "");
    const name = CORE_SKINS.find(k => k.id == skin)?.name ?? "A skin";
    note.textContent = !skin
      ? ""
      : isSideSkin(skin)
        ? `The ${name} skin is on, and it is made for vertical tabs. Picking Horizontal turns the skin off.`
        : `The ${name} skin is on, and it is made for tabs on top. Picking Vertical turns the skin off.`;
    note.hidden = !skin;
  };
  sync();
  watchPref(PREF, sync);
  watchPref("core.skin", sync);
  return el("div", { class: "ba-layout-picker-wrap" }, wrap, note);
}

/**
 * Settings > Appearance > Sidebar screen: picture tiles to choose what the
 * screen shows (off, a scene, or the time over it), which scene (live
 * previews) and where it sits.
 */
function buildSidebarScreen() {
  const api = window.CoreScreen;
  api.migrate();
  const wrap = el("div", { class: "ba-screen-settings" });
  const group = (title, note, ...children) =>
    el("div", { class: "ba-screen-group" }, el("div", { class: "ba-screen-group-title", text: title }), note && el("p", { class: "ba-note", text: note }), ...children);
  const tiles = (label, pref, fallback, items, onChange) => {
    const row = el("div", { class: "ba-screen-tiles", role: "radiogroup", "aria-label": label });
    for (const item of items) {
      const b = el("button", { type: "button", class: "ba-screen-tile", role: "radio", "data-value": item.value, "aria-label": item.label }, item.preview, el("span", { class: "ba-screen-tile-label", text: item.label }));
      b.addEventListener("click", () => (item.onClick ? item.onClick() : setPref(pref, item.value)));
      row.append(b);
    }
    const sync = () => {
      const current = getPref(pref, fallback);
      for (const b of row.children) {
        const on = b.dataset.value == current;
        b.toggleAttribute("selected", on);
        b.setAttribute("aria-checked", on);
      }
      onChange?.(current);
    };
    sync();
    watchPref(pref, sync);
    return row;
  };
  // A real screen, drawn at half size.
  const live = (scene, mode, shape = "landscape") => {
    const screen = el("div", { class: "ba-screen" });
    api.render(screen, scene, mode, shape);
    return el("span", { class: "ba-screen-preview" + (shape == "portrait" ? " portrait" : "") }, screen);
  };
  const previews = [];
  const keepTime = () => {
    for (const p of previews) {
      api.tick(p);
    }
  };
  const timer = setInterval(keepTime, 15000);
  paneCleanups.push(() => clearInterval(timer));

  // A segmented choice (Off · Animation · …) for one setting.
  const seg = (label, pref, fallback, options, onChange) => {
    const box = el("div", { class: "ba-seg ba-screen-seg", role: "radiogroup", "aria-label": label });
    for (const [value, text] of options) {
      const b = el("button", { type: "button", role: "radio", text, "data-value": value });
      b.addEventListener("click", () => setPref(pref, value));
      box.append(b);
    }
    const sync = () => {
      const current = getPref(pref, fallback);
      for (const b of box.children) {
        const on = b.dataset.value == current;
        b.toggleAttribute("selected", on);
        b.setAttribute("aria-checked", on);
      }
      onChange?.(current);
    };
    sync();
    watchPref(pref, sync);
    return box;
  };
  const row = (label, control, note) =>
    el(
      "div",
      { class: "ba-screen-row" },
      el("span", { class: "ba-screen-row-label", text: label }),
      el("div", { class: "ba-screen-row-control" }, control, note ? el("span", { class: "ba-screen-row-note", text: note }) : "")
    );

  // A row shown only while the Custom shape is chosen.
  const customRow = (label, control) => {
    const node = row(label, control);
    const sync = () => (node.hidden = api.shapeOf() != "custom");
    sync();
    watchPref(api.PREF_SHAPE, sync);
    return node;
  };

  // The screen as you set it, live (shape, scene, function, brightness).
  const liveScreen = el("div", { class: "ba-screen" });
  const livePreview = el("div", { class: "ba-screen-live" }, liveScreen);
  const drawLive = () => {
    const mode = api.modeOf();
    const shape = api.shapeOf();
    livePreview.dataset.shape = shape;
    livePreview.toggleAttribute("off", mode == "off");
    api.render(liveScreen, api.sceneOf(), api.clockOn() ? "clock" : "animation", shape);
    // The Timer, as it shows on the screen.
    if (api.timerOn()) {
      liveScreen.setAttribute("timer", "running");
      liveScreen.toggleAttribute("timer-big", !api.clockOn());
      const t = el("div", { class: "ba-timer" }, el("span", { class: "ba-timer-icon" }), el("span", { class: "ba-timer-time", text: "04:59" }), el("span", { class: "ba-timer-note" }), el("i", { class: "ba-timer-bar" }));
      t.style.setProperty("--ba-timer-progress", "0.35");
      liveScreen.append(t);
    } else {
      liveScreen.removeAttribute("timer");
      liveScreen.removeAttribute("timer-big");
    }
    if (api.mailOn() && !api.clockOn()) {
      liveScreen.setAttribute("mail-notice", "true");
      liveScreen.append(
        el("div", { class: "ba-mail" },
          el("span", { class: "mail-kicker", text: "New email" }),
          el("span", { class: "mail-from", text: "From your inbox" }),
          el("span", { class: "mail-subject", text: "New emails show here as they come" }))
      );
    } else {
      liveScreen.removeAttribute("mail-notice");
    }
    document.documentElement.style.setProperty("--ba-shade", String(api.shadeOf()));
    document.documentElement.style.setProperty("--ba-screen-alpha", String(api.opacityOf()));
  };
  previews.push(liveScreen);
  for (const pref of [api.PREF_MODE, api.PREF_SHAPE, api.PREF_SCENE, api.PREF_SHADE, api.PREF_TRANSPARENCY, api.PREF_VIDEO, api.PREF_CLOCK_ON, api.PREF_MAIL_ON, api.PREF_TIMER_ON]) {
    watchPref(pref, drawLive);
  }
  // Glass and the clock style change every screen here at once.
  for (const pref of [api.PREF_GLASS, api.PREF_GLASS_SWEEP, api.PREF_CLOCK_STYLE]) {
    watchPref(pref, () => {
      api.applyLook(liveScreen);
      for (const preview of previews) {
        api.applyLook(preview);
      }
    });
  }
  // Custom height and corners change the preview without redrawing it.
  for (const pref of [api.PREF_CUSTOM_HEIGHT, api.PREF_CUSTOM_CORNERS, api.PREF_CUSTOM_WIDTH]) {
    watchPref(pref, () => {
      api.applyShape(liveScreen);
      for (const preview of previews) {
        api.applyShape(preview);
      }
    });
  }

  let mailGroup = null;
  // Off / On. With tabs on top of the window (horizontal mode) the screen
  // cannot run: it shows Off, and choosing On says why.
  const blockedNote = el("p", {
    class: "ba-note ba-screen-blocked",
    role: "status",
    text: "Sidebar Screen can\u2019t run in horizontal mode. Switch back to vertical tabs (Look \u203a Customize \u203a Layout) to use it.",
  });
  const modeSeg = el("div", { class: "ba-seg ba-screen-seg", role: "radiogroup", "aria-label": "Screen" });
  for (const [value, text] of [["off", "Off"], ["on", "On"]]) {
    const b = el("button", { type: "button", role: "radio", text, "data-value": value });
    b.addEventListener("click", () => {
      if (api.blocked()) {
        if (value == "on") {
          // Say it again, visibly.
          blockedNote.removeAttribute("pulse");
          void blockedNote.offsetWidth;
          blockedNote.setAttribute("pulse", "true");
        }
        return;
      }
      setPref(api.PREF_MODE, value);
    });
    modeSeg.append(b);
  }
  const syncMode = () => {
    const on = api.isOn();
    for (const b of modeSeg.children) {
      const selected = (b.dataset.value == "on") == on;
      b.toggleAttribute("selected", selected);
      b.setAttribute("aria-checked", selected);
    }
    blockedNote.hidden = !api.blocked();
    wrap.toggleAttribute("screen-off", !on);
  };
  syncMode();
  watchPref(api.PREF_MODE, syncMode);
  watchPref(api.PREF_LAYOUT, syncMode);
  watchPref(api.PREF_LAYOUT, () => drawLive());
  const shapeSeg = seg("Shape", api.PREF_SHAPE, "landscape", api.SHAPES);

  // Custom shape: Height (wide … square … tall) and Corners (sharp …
  // round). The screen and the preview follow while you drag.
  const customSlider = (pref, min, max, step, label, text) => {
    const input = el("input", { type: "range", min, max, step, class: "ba-dm-range ba-screen-bright", "aria-label": label });
    const value = el("span", { class: "ba-screen-bright-value" });
    const sync = () => {
      input.value = api.customOf()[pref == api.PREF_CUSTOM_HEIGHT ? "height" : pref == api.PREF_CUSTOM_WIDTH ? "width" : "corners"];
      value.textContent = text(Number(input.value));
    };
    input.addEventListener("input", () => {
      value.textContent = text(Number(input.value));
      setPref(pref, Number(input.value));
    });
    sync();
    watchPref(pref, sync);
    return el("div", { class: "ba-screen-bright-box" }, input, value);
  };
  const customHeight = customSlider(api.PREF_CUSTOM_HEIGHT, 50, 150, 5, "Height", v =>
    v == 100 ? "Square" : v < 100 ? "Wide" : "Tall"
  );
  const customWidth = customSlider(api.PREF_CUSTOM_WIDTH, 60, 100, 5, "Width", v =>
    v == 100 ? "Full" : `${v}%`
  );
  const customCorners = customSlider(api.PREF_CUSTOM_CORNERS, 0, 100, 5, "Corners", v =>
    v == 0 ? "Sharp" : v == 100 ? "Round" : `${v}%`
  );

  // Shade: the dark layer over the scene or video (it helps the clock and
  // emails stand out); the picture itself is not changed.
  const bright = el("input", { type: "range", min: 0, max: 100, step: 5, class: "ba-dm-range ba-screen-bright", "aria-label": "Shade" });
  const brightValue = el("span", { class: "ba-screen-bright-value" });
  const syncBright = () => {
    bright.value = Math.round(api.shadeOf() * 50);
    brightValue.textContent = `${bright.value}%`;
  };
  bright.addEventListener("input", () => {
    brightValue.textContent = `${bright.value}%`;
    document.documentElement.style.setProperty("--ba-shade", String(bright.value / 50));
  });
  bright.addEventListener("change", () => setPref(api.PREF_SHADE, Number(bright.value)));
  syncBright();
  watchPref(api.PREF_SHADE, syncBright);

  // Transparency: the screen lets the sidebar show through (text stays solid).
  const clear = el("input", { type: "range", min: 0, max: 80, step: 5, class: "ba-dm-range ba-screen-bright", "aria-label": "Transparency" });
  const clearValue = el("span", { class: "ba-screen-bright-value" });
  const syncClear = () => {
    clear.value = Math.round((1 - api.opacityOf()) * 100);
    clearValue.textContent = `${clear.value}%`;
  };
  clear.addEventListener("input", () => {
    clearValue.textContent = `${clear.value}%`;
    document.documentElement.style.setProperty("--ba-screen-alpha", String(1 - clear.value / 100));
  });
  clear.addEventListener("change", () => setPref(api.PREF_TRANSPARENCY, Number(clear.value)));
  syncClear();
  watchPref(api.PREF_TRANSPARENCY, syncClear);

  // Mail: your email and its password, kept in the browser's password store.
  const { CoreMail } = ChromeUtils.importESModule("resource:///modules/zen/screen/CoreMail.sys.mjs");
  const PROVIDERS = {
    "imap.gmail.com": "Gmail",
    "outlook.office365.com": "Outlook",
    "imap.mail.me.com": "iCloud Mail",
    "imap.mail.yahoo.com": "Yahoo Mail",
    "imap.aol.com": "AOL Mail",
    "imap.gmx.com": "GMX",
    "imap.zoho.com": "Zoho Mail",
  };
  const input = (type, placeholder, label) =>
    el("input", { type, class: "ba-mail-input", placeholder, "aria-label": label, spellcheck: "false", autocomplete: "off" });
  const field = (label, control, extra) =>
    el("label", { class: "ba-mail-field" }, el("span", { class: "ba-mail-label", text: label }), el("div", { class: "ba-mail-control" }, control, extra || ""));
  const mailEmail = input("email", "you@gmail.com", "Email");
  const mailPassword = input("password", "App password", "Password");
  const mailServer = input("text", "imap.yourmail.com", "Mail server");
  // Under the email: which service it is ("Gmail · set up automatically").
  const providerText = el("span");
  const providerChange = el("button", { class: "ba-link", type: "button", text: "Change" });
  const provider = el("div", { class: "ba-mail-provider" }, providerText, providerChange);
  const serverField = field("Mail server", mailServer, el("div", { class: "ba-mail-hint", text: "Only for other mail services: the IMAP server from your mail provider's help page." }));
  const mailConnect = el("button", { class: "ba-button ba-button-primary ba-mail-connect", type: "button", text: "Connect" });
  const mailRemove = el("button", { class: "ba-link ba-mail-remove", type: "button", text: "Disconnect" });
  const statusText = el("span");
  const mailStatus = el("div", { class: "ba-mail-status" }, el("i", { class: "ba-mail-dot" }), statusText);
  const setStatus = (text, tone = "info") => {
    statusText.textContent = text;
    mailStatus.dataset.tone = tone;
  };
  const gmailHelp = el(
    "div",
    { class: "ba-mail-help" },
    el("strong", { text: "Gmail needs an App Password" }),
    el(
      "span",
      {},
      document.createTextNode("Not your usual password. "),
      el("button", { class: "ba-link", type: "button", text: "Create one here", onclick: () => openInBrowser(CoreMail.APP_PASSWORDS) }),
      document.createTextNode(" (2-Step Verification must be on), then paste its 16 letters in Password.")
    )
  );
  let serverTyped = false;
  let showServer = false;
  const syncHelp = () => {
    const email = mailEmail.value.trim();
    const domain = (email.split("@")[1] || "").includes(".");
    const known = CoreMail.serverFor(email);
    if (!serverTyped) {
      mailServer.value = known;
    }
    const name = PROVIDERS[mailServer.value.trim()];
    // The server box only when it is needed: an address we do not know, or asked for.
    serverField.hidden = !(showServer || (domain && !known));
    provider.hidden = !domain || !serverField.hidden || !name;
    providerText.textContent = name ? `${name} \u00b7 set up automatically \u00b7 ` : "";
    gmailHelp.hidden = mailServer.value.trim() != "imap.gmail.com";
  };
  providerChange.addEventListener("click", () => {
    showServer = true;
    syncHelp();
    mailServer.focus();
  });
  mailServer.addEventListener("input", () => {
    serverTyped = !!mailServer.value;
    syncHelp();
  });
  mailEmail.addEventListener("input", () => {
    const saved = CoreMail.account();
    if (saved && mailEmail.value.trim() == saved.email) {
      // The saved address again: its saved server and password.
      mailServer.value = saved.host;
      serverTyped = true;
      mailPassword.placeholder = "Saved \u2014 type to change";
    } else {
      // A different address: its own server, and its password to type.
      serverTyped = false;
      showServer = false;
      mailPassword.placeholder = "App password";
    }
    syncHelp();
  });
  const showAccount = () => {
    const account = CoreMail.account();
    mailRemove.hidden = !account;
    mailConnect.textContent = account ? "Save" : "Connect";
    if (account) {
      mailEmail.value = account.email;
      mailServer.value = account.host;
      serverTyped = true; // keep the saved server
      showServer = account.host != CoreMail.serverFor(account.email);
      mailPassword.placeholder = "Saved \u2014 type to change";
      setStatus(`Connected to ${account.email}. New emails show on the screen for a few seconds.`, "ok");
    } else {
      mailPassword.placeholder = "App password";
      setStatus(`Type your email and its password, then Connect. The password stays in ${BRAND_NAME}'s password store.`);
    }
    syncHelp();
  };
  const ERRORS = {
    password: "The email or password was not accepted. For Gmail, use an App Password.",
    server: "Your mail service answered, but the inbox could not be opened.",
    network: "Could not reach your mail service. Check the address and your connection.",
    none: "Type your email first.",
  };
  mailConnect.addEventListener("click", async () => {
    const email = mailEmail.value.trim();
    const account = CoreMail.account();
    let password = mailPassword.value;
    if (!password && account?.email == email) {
      password = await CoreMail.password(account);
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setStatus("Type your full email address.", "error");
      return;
    }
    if (!password) {
      setStatus("Type the password too.", "error");
      return;
    }
    if (!mailServer.value.trim()) {
      showServer = true;
      syncHelp();
      setStatus("Type the mail server for this address.", "error");
      return;
    }
    mailConnect.disabled = true;
    setStatus("Connecting\u2026", "busy");
    const result = await CoreMail.connect({ email, password, host: mailServer.value.trim() });
    mailConnect.disabled = false;
    if (result.ok) {
      mailPassword.value = "";
      showAccount();
      setStatus(`Connected: ${result.unread} unread in ${email}. New emails show on the screen.`, "ok");
    } else {
      setStatus(ERRORS[result.error] ?? ERRORS.network, "error");
    }
  });
  mailRemove.addEventListener("click", async () => {
    await CoreMail.disconnect();
    delete passwordCard.dataset.open;
    mailEmail.value = "";
    mailPassword.value = "";
    serverTyped = false;
    showServer = false;
    showAccount();
  });
  // First: the Gmail you have open in the browser (no password at all).
  const autoText = el("div", { class: "ba-mail-auto-text" });
  const autoMenu = makeMenu("Gmail to watch", []);
  autoMenu.hidden = true;
  autoMenu.addEventListener("command", () => {
    setPref(CoreMail.PREF_GMAIL, autoMenu.value);
    refreshAuto();
  });
  const autoRefresh = el("button", { class: "ba-link", type: "button", text: "Look again" });
  const usePassword = el("button", { class: "ba-link", type: "button", text: "Use another email with a password instead" });
  const autoBox = el(
    "div",
    { class: "ba-mail-auto" },
    el("div", { class: "ba-mail-auto-icon" }),
    el("div", { class: "ba-mail-auto-body" }, autoText, el("div", { class: "ba-mail-auto-row" }, autoMenu, autoRefresh), usePassword)
  );
  let passwordCard = null;
  const refreshAuto = async () => {
    const account = CoreMail.account();
    if (passwordCard) {
      passwordCard.hidden = !account && !passwordCard.dataset.open;
    }
    usePassword.hidden = !!account || !!passwordCard?.dataset.open;
    if (account) {
      autoText.replaceChildren(
        el("strong", { text: "Using your email and password" }),
        el("span", { text: " for " + account.email + `. Disconnect below to use the Gmail open in ${BRAND_NAME} instead.` })
      );
      autoMenu.hidden = true;
      autoRefresh.hidden = true;
      return;
    }
    autoRefresh.hidden = false;
    autoText.textContent = "Looking for Gmail in your tabs\u2026";
    let found = [];
    try {
      found = await CoreMail.allAccounts(browserWindow());
    } catch (e) {}
    autoMenu.hidden = true;
    if (!found.length) {
      autoText.replaceChildren(
        el("strong", { text: "No password needed" }),
        el("span", { text: `: sign in to Gmail once in ${BRAND_NAME} (any space), then Look again. New emails then show on the screen.` })
      );
      return;
    }
    const list = found.map(f => f.email);
    const chosen = getPref(CoreMail.PREF_GMAIL, "");
    const watching = list.includes(chosen) ? chosen : "*";
    if (list.length == 1) {
      autoText.replaceChildren(
        el("strong", { text: "Connected to your Gmail" }),
        el("span", { text: ` \u2014 ${list[0]}. No password needed: it uses your Gmail sign-in in ${BRAND_NAME}.` })
      );
      return;
    }
    // Several Gmail accounts signed in: you choose the one for the screen.
    autoText.replaceChildren(
      el("strong", { text: `${list.length} Gmail accounts found` }),
      el("span", {
        text:
          watching == "*"
            ? " \u2014 new emails to any of them show on the screen. Choose one below to see only its emails, in every space. No password needed."
            : ` \u2014 only new emails to ${watching} show on the screen, in every space. No password needed.`,
      })
    );
    autoMenu.menupopup.replaceChildren(
      ...[...list, "*"].map(email => {
        const item = document.createXULElement("menuitem");
        item.setAttribute("label", email == "*" ? "All of them" : email);
        item.setAttribute("value", email);
        return item;
      })
    );
    autoMenu.hidden = false;
    requestAnimationFrame(() => (autoMenu.value = watching));
  };
  autoRefresh.addEventListener("click", refreshAuto);
  usePassword.addEventListener("click", () => {
    passwordCard.dataset.open = "true";
    refreshAuto();
    mailEmail.focus();
  });
  const mailPanel = group(
    "Email",
    null,
    autoBox,
    (passwordCard = el(
      "div",
      { class: "ba-mail-card" },
      el("div", { class: "ba-mail-form" }, field("Email", mailEmail, provider), field("Password", mailPassword), gmailHelp, serverField),
      el("div", { class: "ba-mail-footer" }, mailStatus, el("div", { class: "ba-mail-actions" }, mailRemove, mailConnect))
    ))
  );
  // It slides open when you choose Mail, and closed when you leave it.
  mailGroup = el("div", { class: "ba-reveal" }, el("div", { class: "ba-reveal-inner" }, mailPanel));
  const showMailGroup = (on, animate = true) => {
    mailGroup.toggleAttribute("no-motion", !animate);
    mailGroup.toggleAttribute("collapsed", !on);
    mailGroup.inert = !on;
  };
  showMailGroup(api.mailOn(), false);
  watchPref(api.PREF_MAIL_ON, () => showMailGroup(api.mailOn()));
  showAccount();
  watchPref(CoreMail.PREF_ACCOUNT, () => {
    showAccount();
    refreshAuto();
  });
  refreshAuto();
  watchPref(api.PREF_MAIL_ON, () => api.mailOn() && refreshAuto());

  // Your own video: any video file on this Mac.
  const chooseVideo = () => {
    const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    picker.init(window.browsingContext, "Choose a video for the sidebar screen", Ci.nsIFilePicker.modeOpen);
    picker.appendFilters(Ci.nsIFilePicker.filterVideo);
    picker.open(result => {
      if (result == Ci.nsIFilePicker.returnOK && picker.file) {
        Services.prefs.setStringPref(api.PREF_VIDEO, picker.file.path);
        Services.prefs.setStringPref(api.PREF_SCENE, "video");
      }
    });
  };

  // Which scene: each tile is the scene itself, playing (and the clock in
  // Clock mode), then your video.
  const sceneRow = el("div");
  const buildScenes = () => {
    const mode = api.clockOn() ? "clock" : "animation";
    const items = api.SCENES.map(([value, label]) => {
      const preview = live(value, mode);
      previews.push(preview.firstElementChild);
      return { value, label, preview };
    });
    const path = api.videoPath();
    const name = path ? PathUtils.filename(path) : "";
    items.push({
      value: "video",
      label: path ? "Your video" : "Add a video",
      preview: path
        ? live("video", mode)
        : el("span", { class: "ba-screen-preview ba-screen-preview-off" }, el("span", { text: "+ Video" })),
      // With no video yet (or clicked again while chosen): pick a file.
      onClick: () =>
        !path || getPref(api.PREF_SCENE, "") == "video" ? chooseVideo() : setPref(api.PREF_SCENE, "video"),
    });
    const change = path
      ? el("p", { class: "ba-note ba-screen-video-note" },
          document.createTextNode(`${name} \u2014 plays muted, on a loop. `),
          el("button", { class: "ba-link", text: "Choose another\u2026", onclick: chooseVideo }))
      : null;
    sceneRow.replaceChildren(tiles("Scene", api.PREF_SCENE, "nebula", items), change || "");
  };
  buildScenes();
  watchPref(api.PREF_CLOCK_ON, buildScenes);
  watchPref(api.PREF_VIDEO, buildScenes);

  // Clock style: each tile is the clock in that style, on your scene.
  const clockRow = el("div");
  const clockGroup = group("Clock style", null, clockRow);
  const buildClockStyles = () => {
    if (!api.clockOn()) {
      clockRow.replaceChildren();
      return;
    }
    const items = api.CLOCK_STYLES.map(([value, label]) => {
      const screen = el("div", { class: "ba-screen" });
      screen.dataset.fixedClockStyle = value;
      api.render(screen, api.sceneOf(), "clock", "landscape");
      previews.push(screen);
      return { value, label, preview: el("span", { class: "ba-screen-preview" }, screen) };
    });
    clockRow.replaceChildren(tiles("Clock style", api.PREF_CLOCK_STYLE, "classic", items));
  };
  buildClockStyles();
  watchPref(api.PREF_CLOCK_ON, buildClockStyles);
  watchPref(api.PREF_SCENE, buildClockStyles);
  watchPref(api.PREF_VIDEO, buildClockStyles);

  // Where (the browser's look only: the Zen look always puts it under).
  const positionRow = row(
    "Position",
    seg("Position", api.PREF_POSITION, "bottom", [
      ["bottom", "Under the tiles"],
      ["top", "Above the tiles"],
    ])
  );
  const syncPosition = () => (positionRow.hidden = !!getPref("zen.view.use-single-toolbar", false));
  syncPosition();
  watchPref("zen.view.use-single-toolbar", syncPosition);

  wrap.append(
    el("h2", { class: "ba-section-title", text: "Sidebar screen" }),
    el(
      "div",
      { class: "ba-card ba-screen-card" },
      // The preview beside the main choices.
      el(
        "div",
        { class: "ba-screen-top" },
        livePreview,
        el(
          "div",
          { class: "ba-screen-rows" },
          row("Screen", modeSeg),
          blockedNote,
          el("div", { class: "ba-screen-more" },
            row("Shape", shapeSeg),
            customRow("Width", customWidth),
            customRow("Height", customHeight),
            customRow("Corners", customCorners),
            row("Shade", el("div", { class: "ba-screen-bright-box" }, bright, brightValue)),
            row("Transparency", el("div", { class: "ba-screen-bright-box" }, clear, clearValue)),
            positionRow)
        )
      ),
      el("div", { class: "ba-screen-more" },
        group("Background", "The scene or your video, always behind the functions.", sceneRow),
        el(
          "div",
          { class: "ba-screen-group ba-screen-follow" },
          buildSwitch({
            pref: api.PREF_GLASS,
            off: true,
            label: "Glass effect",
            description:
              "The screen looks like real glass: a bright rim and a soft gloss. Works on every shape.",
          }),
          (() => {
            // The passing light, only while Glass is on.
            const sweep = buildSwitch({
              pref: api.PREF_GLASS_SWEEP,
              off: true,
              label: "Light sweep",
              description: "A soft light passes over the glass every few seconds.",
            });
            const sync = () => (sweep.hidden = !api.glassOf());
            sync();
            watchPref(api.PREF_GLASS, sync);
            return sweep;
          })(),
          buildSwitch({
            pref: "core.screen.always-animate",
            label: "Keep moving in the background",
            description:
              `Off saves energy: when ${BRAND_NAME} is behind another app or minimized, the screen and tab effects hold still and go on where they were when you come back.`,
          }),
          buildSwitch({
            pref: "core.screen.follow-video",
            off: true,
            label: "Keep watching in the screen",
            description:
              "When you switch away from a tab playing a video, the video keeps playing here. Back on its tab, the screen shows its scene again.",
          })
        ))
    )
  );

  // Functions: each switched on or off by itself, its options right under it.
  const reveal = (content, isOn, prefs) => {
    const box = el("div", { class: "ba-reveal" }, el("div", { class: "ba-reveal-inner" }, content));
    const sync = (animate = true) => {
      box.toggleAttribute("no-motion", !animate);
      box.toggleAttribute("collapsed", !isOn());
      box.inert = !isOn();
    };
    sync(false);
    for (const pref of prefs) {
      watchPref(pref, () => sync());
    }
    return box;
  };
  const timerOptions = el(
    "div",
    { class: "ba-screen-group" },
    buildSwitch({ pref: api.PREF_TIMER_SOUND, off: true, label: "Sound when it ends", description: `A soft chime. When ${BRAND_NAME} is behind another app, a notification too.` })
  );
  const functionsCard = el(
    "div",
    { class: "ba-card ba-screen-functions" },
    buildSwitch({ pref: api.PREF_CLOCK_ON, label: "Clock", description: "The time on the screen, in the style you choose." }),
    reveal(clockGroup, () => api.clockOn(), [api.PREF_CLOCK_ON]),
    buildSwitch({ pref: api.PREF_MAIL_ON, label: "Mail", description: "New emails show on the screen for a moment, then it goes back to the clock." }),
    mailGroup,
    buildSwitch({ pref: api.PREF_TIMER_ON, label: "Timer", description: "Click the screen to set, start, pause or cancel a timer." }),
    reveal(timerOptions, () => api.timerOn(), [api.PREF_TIMER_ON])
  );
  // Look: the glass and motion switches, after the functions.
  const followGroup = wrap.querySelector(".ba-screen-follow");
  wrap.append(
    el("div", { class: "ba-screen-more" },
      el("h2", { class: "ba-section-title", text: "Functions" }),
      functionsCard,
      el("h2", { class: "ba-section-title", text: "Look" }),
      el("div", { class: "ba-card ba-screen-look" }, followGroup))
  );
  drawLive();
  return wrap;
}

/**
 * Settings > Fonts: quick styles, and a font for the whole browser, the
 * sidebar and the address bar (any font installed on this Mac).
 */
const FONT_STYLES = [
  { id: "default", label: "Default", ui: "" },
  { id: "developer", label: "Developer", ui: "ui-monospace, \"SF Mono\", Menlo, monospace" },
  { id: "classic", label: "Classic", ui: "ui-serif, \"New York\", Georgia, serif" },
  { id: "friendly", label: "Friendly", ui: "ui-rounded, \"SF Pro Rounded\", system-ui, sans-serif" },
];
const FONT_PREFS = {
  ui: "core.fonts.ui",
  sidebar: "core.fonts.sidebar",
  urlbar: "core.fonts.urlbar",
};

function buildFontsCard() {
  const card = el("div", { class: "ba-card" });
  const row = (label, description, control) =>
    el(
      "div",
      { class: "ba-row" },
      el(
        "span",
        { class: "ba-row-text" },
        el("span", { class: "ba-row-label", text: label }),
        description && el("span", { class: "ba-row-description", text: description })
      ),
      control
    );

  // Quick styles: one click sets the browser font.
  const seg = el("div", { class: "ba-seg", role: "radiogroup", "aria-label": "Font style" });
  for (const style of FONT_STYLES) {
    const b = el("button", { type: "button", role: "radio", text: style.label, "data-value": style.ui });
    b.addEventListener("click", () => {
      Services.prefs.setStringPref(FONT_PREFS.ui, style.ui);
      Services.prefs.clearUserPref(FONT_PREFS.sidebar);
      Services.prefs.clearUserPref(FONT_PREFS.urlbar);
    });
    seg.append(b);
  }
  const syncSeg = () => {
    const ui = getPref(FONT_PREFS.ui, "");
    for (const b of seg.children) {
      const on = b.dataset.value == ui;
      b.toggleAttribute("selected", on);
      b.setAttribute("aria-checked", on);
    }
  };
  syncSeg();
  watchPref(FONT_PREFS.ui, syncSeg);
  card.append(row("Style", "Developer is monospaced, like a code editor", seg));

  // The font lists: quick styles first, then every installed font.
  const menus = [];
  const fontMenu = (pref, label, inheritLabel) => {
    const options = [{ value: "", label: inheritLabel }];
    for (const style of FONT_STYLES.slice(1)) {
      options.push({ value: style.ui, label: `${style.label} (${style.ui.split(",")[0].replace(/"/g, "")})` });
    }
    const menulist = makeMenu(label, options);
    const sync = () => {
      const value = getPref(pref, "");
      if (![...menulist.menupopup.children].some(i => i.getAttribute("value") == value)) {
        const item = document.createXULElement("menuitem");
        item.setAttribute("value", value);
        item.setAttribute("label", value.split(",")[0].replace(/"/g, ""));
        menulist.menupopup.append(item);
      }
      menulist.value = value;
    };
    requestAnimationFrame(sync);
    menulist.addEventListener("command", () => {
      const value = menulist.value;
      if (value) {
        Services.prefs.setStringPref(pref, value);
      } else {
        Services.prefs.clearUserPref(pref);
      }
    });
    watchPref(pref, sync);
    menus.push({ menulist, sync });
    return menulist;
  };
  card.append(
    row("Browser font", `Used everywhere in ${BRAND_NAME}`, fontMenu(FONT_PREFS.ui, "Browser font", "System (default)")),
    row("Sidebar font", "Tabs, folders and spaces", fontMenu(FONT_PREFS.sidebar, "Sidebar font", "Same as browser")),
    row("Address bar font", "The address bar and its suggestions", fontMenu(FONT_PREFS.urlbar, "Address bar font", "Same as browser"))
  );
  (async () => {
    const names = await SettingsKit.installedFonts();
    for (const { menulist, sync } of menus) {
      const popup = menulist.menupopup;
      // Hundreds of fonts in three lists: a list is filled the first time it opens.
      const fill = () => {
        popup.append(document.createXULElement("menuseparator"));
        for (const name of names) {
          const value = `"${name}", system-ui, sans-serif`;
          if ([...popup.children].some(i => i.getAttribute("value") == value)) {
            continue;
          }
          const item = document.createXULElement("menuitem");
          item.setAttribute("label", name);
          item.setAttribute("value", value);
          popup.append(item);
        }
        sync();
      };
      popup.addEventListener("popupshowing", fill, { once: true });
    }
  })();

  const websites = el("button", {
    class: "ba-button",
    text: "Fonts for Websites…",
    onclick: () => openDialog("chrome://browser/content/preferences/dialogs/fonts.xhtml"),
  });
  card.append(row("Websites", "The fonts web pages use", websites));
  return card;
}

/** The plugins the Plugins menu can list (every native plugin). */
const MENU_PLUGINS = ["shield", "later", "cinema", "darkmode", "sidepanels", "youtube", "downloader"];
const MENU_HIDDEN_PREF = "core.plugins.menu-hidden";

/** "Show in the Plugins menu": whether this plugin is listed there. */
/** Shield: the big on/off card at the top of its settings page. */
/** Firefox profiles: list, create, rename, open, make default. */
/** Installed extensions and themes: turn on/off, remove, find more. */
// ---------------------------------------------------------------------------
// Mods (Zen mods), managed right here instead of the old settings page.
// ---------------------------------------------------------------------------

const MODS_STORE_URL = "https://zen-browser.app/mods/";

function modsManager() {
  return browserWindow()?.gZenMods;
}

function buildModPreference(entry) {
  const { property, label, type, placeholder, defaultValue } = entry;
  if (!property || !type) {
    return null;
  }
  let control;
  switch (type) {
    case "checkbox": {
      control = el("input", { type: "checkbox", role: "switch", class: "ba-switch", "aria-label": label });
      control.checked = Services.prefs.getBoolPref(property, !!defaultValue);
      control.addEventListener("change", () => Services.prefs.setBoolPref(property, control.checked));
      break;
    }
    case "dropdown": {
      const options = [{ value: "none", label: placeholder || "Default" }];
      for (const option of entry.options ?? []) {
        if (["string", "number"].includes(typeof option.value)) {
          options.push({ value: String(option.value), label: option.label });
        }
      }
      control = makeMenu(label, options);
      requestAnimationFrame(() => {
        control.value = Services.prefs.getStringPref(property, "") || String(defaultValue ?? "none");
      });
      control.addEventListener("command", () =>
        Services.prefs.setStringPref(property, control.value == "none" ? "" : control.value)
      );
      break;
    }
    case "string": {
      control = el("input", { type: "text", class: "ba-text-input", placeholder: placeholder ?? "" });
      control.value = Services.prefs.getStringPref(property, defaultValue ?? "");
      control.addEventListener("change", () => Services.prefs.setStringPref(property, control.value));
      break;
    }
    default:
      return null;
  }
  return el(
    "div",
    { class: "ba-row ba-mod-pref" },
    el("span", { class: "ba-row-text" }, el("span", { class: "ba-row-label", text: label ?? property })),
    control
  );
}

// ---------------------------------------------------------------------------
// Rooms layout: the room's title and tabs, quick switches, question blocks,
// the live preview (Look) and the plugins list with its detail.
// ---------------------------------------------------------------------------





/* ---- Top bar shape (4 Dec 2026) ---- */
/* ---- Top Bar room (7.41 recording): shared bits ---- */


/** A small MYRA Library in its look, with your wallpaper (Library page). */
function smallLibrary() {
  const pills = el("div", { class: "ba-libp-pills" }, ...[0, 1, 2, 3, 4].map(i => el("span", { selected: i == 0 ? "" : null })));
  const lines = el("div", { class: "ba-libp-body" }, ...[78, 62, 70, 48, 66].map(w => {
    const bar = el("b");
    bar.style.width = `${w}%`;
    return el("div", { class: "ba-libp-line" }, el("i"), bar);
  }));
  const hero = el("div", { class: "ba-libp-hero" }, el("strong", { text: "History" }));
  const main = el("div", { class: "ba-libp-main" }, el("div", { class: "ba-libp-search" }), pills, lines);
  const panel = el("div", { class: "ba-libp-panel" }, hero, main);
  const paint = () => {
    panel.setAttribute("look", getPref("core.library.look", ""));
    const wallpaper = getPref("core.library.wallpaper", "");
    if (wallpaper) {
      panel.style.setProperty("--lwp", `url("${wallpaper.replace(/"/g, "%22")}")`);
    } else {
      panel.style.removeProperty("--lwp");
    }
  };
  paint();
  ["look", "wallpaper"].forEach(name => watchPref(`core.library.${name}`, paint));
  return panel;
}

/** Personalization > Library: the small Library over the picture, at the size its prefs give it. */
function buildLibraryPreview() {
  const P = "core.library.";
  const panel = smallLibrary();
  const stage = el("div", { class: "ba-scz-stage ba-libp-stage" }, el("div", { class: "ba-scz-backdrop" }), el("div", { class: "ba-libp-dim" }), panel);
  const paint = () => {
    stage.style.setProperty("--lw", `${Math.round((Services.prefs.getIntPref(P + "width", 1040) / 1600) * 100)}%`);
    stage.style.setProperty("--lh", `${Math.round((Services.prefs.getIntPref(P + "height", 640) / 1200) * 100)}%`);
    stage.style.setProperty("--lr", `${Math.round(Services.prefs.getIntPref(P + "radius", 28) * 0.6)}px`);
    stage.style.setProperty("--ld", String(Services.prefs.getIntPref(P + "dim", 24) / 100));
  };
  paint();
  for (const name of ["width", "height", "radius", "dim"]) {
    watchPref(P + name, paint);
  }
  return el("div", { class: "ba-libp" }, stage);
}

/**
 * Top Bar > Buttons: where each one sits, its size and the space after it.
 * Window > Buttons (`places` off): only which ones show, in both layouts.
 */
function buildToolbarLayoutSettings({ places = true } = {}) {
  const PREF = "core.top.toolbar-layout";
  const win = Services.wm.getMostRecentWindow("navigator:browser");
  const live = win?.gCoreToolbarItems?.() ?? [];
  const label = id => live.find(i => i.id == id)?.label || id;
  const NO_ICON = ["core-top-space-button", "core-nav-line"];
  // Buttons whose own icon is painted as a picture (nothing to read), so show a stand-in.
  const STAND_IN = { "core-top-library-button": "library", "downloads-button": "download", "core-top-downloads-button": "download", "core-top-panels-button": "sidebar-right", "unified-extensions-button": "puzzle", "PanelUI-button": "menu", "zen-library-button": "library" };
  const read = () => {
    let saved = null;
    try {
      saved = JSON.parse(Services.prefs.getStringPref(PREF, "") || "null");
    } catch (e) {}
    const list = Array.isArray(saved) ? saved.filter(i => live.some(l => l.id == i?.id)) : [];
    list.forEach((item, n) => {
      if (typeof item.pos != "number") item.pos = item.side == "right" ? Math.min(100, 62 + n * 3) : Math.min(46, 4 + n * 6);
      delete item.side;
    });
    for (const i of live) {
      if (!list.some(x => x.id == i.id)) list.push({ id: i.id, pos: 96 });
    }
    return list;
  };
  let list = read();
  const open = new Set();
  const box = el("div", { class: "ba-tbl" });
  let saving = false;
  const save = () => {
    saving = true;
    Services.prefs.setStringPref(PREF, JSON.stringify(list));
    saving = false;
  };
  const where = p => (p < 50 ? (p < 17 ? "Far left" : "Left of address") : p > 83 ? "Far right" : "Right of address");
  // What the tile should show for a button right now.
  const paintTile = (tile, item) => {
    const own = live.find(i => i.id == item.id) ?? {};
    tile.style.removeProperty("--ba-icon");
    tile.classList.remove("ba-tbl-icon-default", "ba-tbl-has-glyph");
    tile.querySelector(".ba-tbl-glyph")?.remove();
    const glyph = id => { tile.classList.add("ba-tbl-has-glyph"); tile.append(dkTbGlyph(id)); };
    if (own.icon) tile.style.setProperty("--ba-icon", own.icon.replace("zen-icons/", "zen-icons/mask/"));
    else if (STAND_IN[item.id]) glyph(STAND_IN[item.id]);
    else tile.classList.add("ba-tbl-icon-default");
  };
  const makePanel = item => {
    const inner = el("div", { class: "ba-tbl-panel-in" });
    const opt = (name, key, min, max, def, unit) => {
      const s = el("input", { type: "range", min, max, step: 1, class: "ba-dm-range ba-special-slider" });
      s.value = item[key] ?? def;
      const v = el("span", { class: "ba-special-value", text: (item[key] ?? def) + unit });
      const r = el("button", { type: "button", class: "ba-tb-one-reset", title: "Reset this one", text: "↺" });
      r.disabled = item[key] == null;
      s.addEventListener("input", () => { item[key] = +s.value; v.textContent = s.value + unit; r.disabled = false; save(); });
      r.addEventListener("click", () => { delete item[key]; s.value = def; v.textContent = def + unit; r.disabled = true; save(); });
      return el("div", { class: "ba-tbl-opt" }, el("span", { class: "ba-tbl-opt-name", text: name }), s, v, r);
    };
    const more = el("div", { class: "ba-tbl-more" });
    if (!NO_ICON.includes(item.id)) more.append(opt("Icon size", "size", 10, 28, 16, " px"));
    more.append(opt("Space after", "gap", 0, 24, 0, " px"));
    inner.append(more);
    return inner;
  };
  const draw = () => {
    box.replaceChildren();
    for (const item of list.filter(i => live.find(l => l.id == i.id).here).sort((a, b) => a.pos - b.pos)) {
      const row = el("div", { class: "ba-row ba-tbl-row" + (item.hidden ? " ba-tbl-off" : "") });
      const own = live.find(i => i.id == item.id);
      const movable = places && !own.fixed;
      let tile;
      if (item.id == "core-nav-line") {
        tile = el("span", { class: "ba-tbl-icon ba-tbl-icon-line", title: "The thin line" });
      } else if (item.id == "core-top-space-button") {
        tile = el("span", { class: "ba-tbl-icon ba-tbl-icon-photo", title: "Your space picture" });
        if (own.photo) tile.style.backgroundImage = own.photo;
      } else {
        tile = movable ? el("button", { type: "button", class: "ba-tbl-icon", title: "Size and space" }) : el("span", { class: "ba-tbl-icon ba-tbl-still" });
        paintTile(tile, item);
      }
      const show = el("input", { type: "checkbox", class: "ba-tb-switch", title: "Show", "aria-label": "Show " + label(item.id) });
      show.checked = !item.hidden;
      show.addEventListener("change", () => { item.hidden = !show.checked; save(); draw(); });
      if (!movable) {
        row.append(tile, el("span", { class: "ba-row-text ba-tbl-text" }, el("span", { class: "ba-row-label", text: label(item.id) })), el("span", { class: "ba-tbl-room" }), show);
        box.append(el("div", { class: "ba-tbl-item" }, row));
        continue;
      }
      const wrap = el("div", { class: "ba-tbl-panel" + (open.has(item.id) ? " open" : "") }, makePanel(item));
      const toggle = () => {
        const on = !wrap.classList.contains("open");
        wrap.classList.toggle("open", on);
        moreBtn.classList.toggle("on", on);
        if (on) open.add(item.id); else open.delete(item.id);
      };
      const moreBtn = el("button", { type: "button", class: "ba-tbl-morebtn" + (open.has(item.id) ? " on" : ""), title: "Size and space for this button", "aria-label": "Options for " + label(item.id) });
      moreBtn.addEventListener("click", toggle);
      if (tile.localName == "button") tile.addEventListener("click", toggle);
      const tag = el("span", { class: "ba-tbl-tag", text: where(item.pos) });
      const slider = el("input", { type: "range", min: 0, max: 100, step: 1, class: "ba-dm-range ba-special-slider ba-tbl-range", "aria-label": "Position of " + label(item.id) });
      slider.value = item.pos;
      slider.addEventListener("input", () => {
        item.pos = +slider.value;
        tag.textContent = where(item.pos);
        save();
      });
      slider.addEventListener("change", draw);
      row.append(tile, el("span", { class: "ba-row-text ba-tbl-text" }, el("span", { class: "ba-row-label", text: label(item.id) }), tag), el("div", { class: "ba-tbl-slide" }, el("span", { class: "ba-tbl-end", text: "Left" }), slider, el("span", { class: "ba-tbl-end", text: "Right" })), moreBtn, show);
      box.append(el("div", { class: "ba-tbl-item" }, row, wrap));
    }
  };
  draw();
  watchPref(PREF, () => {
    if (!saving) {
      list = read();
      draw();
    }
  });
  return box;
}


// Each plugin's colour and its line drawing (24 x 24).
const PLUGIN_LOOKS = {
  shield: ["#2f6bf0", '<path d="M5 3.5h14V13l-7 7.5-7-7.5z"/><path d="m9 10.5 3 2.5 3-2.5"/>'],
  sidepanels: ["#16a34a", '<path d="M3 4h18v16H3zM15 4v16"/><path d="M17 7.5h2M17 10.5h2M5 7.5h6"/>'],
  cinema: ["#d81f26", '<path d="M3 4h18v16H3zM7 4v16M17 4v16M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4"/>'],
  darkmode: ["#5b5bd6", '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/><path d="M17 3v4M15 5h4"/>'],
  youtube: ["#e5322d", '<path d="M2.5 5.5h19v13h-19z"/><path d="M10 9v6l5-3z"/>'],
  later: ["#3a3af0", '<path d="M5 3h14v18l-7-5-7 5z"/><path d="M12 7v4h3"/>'],
  // 21 Dec 2026: a globe and a down arrow, after the app icon.
  downloader: ["#0ea5a4", '<path d="M1.5 12.5a7 7 0 1 0 14 0a7 7 0 1 0-14 0"/><path d="M8.5 5.5c-1.9 1.8-2.9 4.2-2.9 7s1 5.2 2.9 7c1.9-1.8 2.9-4.2 2.9-7s-1-5.2-2.9-7M1.5 12.5h14"/><path d="M19.5 7v13M16.5 17l3 3 3-3"/>'],
};

/** A plugin's drawing as inline SVG (this window's CSP blocks data: images). */
function pluginGlyph(id, cls) {
  const [, paths] = PLUGIN_LOOKS[id] ?? PLUGIN_LOOKS.shield;
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${paths}</svg>`, "image/svg+xml");
  const svg = document.importNode(doc.documentElement, true);
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  return svg;
}

Object.assign(SettingsKit, {
  buildAppIconPicker, buildCinemaOpenRow, buildDarkModeChoice, buildDarkModeColors,
  buildDarkModePreview, buildDarkModeSites, buildFontsCard, buildLaterOpenRow, buildLibraryPreview,
  buildLookPicker, buildMemoryUsageRow, buildModPreference, buildSidebarScreen,
  buildSidePanelsRow, buildSidePanelsSideRow, buildTabLayoutPicker, buildToolbarLayoutSettings,
  FONT_STYLES, MENU_HIDDEN_PREF, MENU_PLUGINS, MODS_STORE_URL, modsManager, NEWTAB_ACCENTS,
  openColorPicker, ownColorDot, PLUGIN_LOOKS, pluginGlyph, titledNode,
});
})();
