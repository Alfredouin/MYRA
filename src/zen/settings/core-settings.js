/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The browser's settings, for both looks of Settings: moving between pages,
 * the search, and the start. The pages and controls are in the
 * core-settings-*.js files next to this one, loaded before it in this order:
 * base, rows, controls, data, general, looks, pages. What they share is on
 * SettingsKit.
 * The frame around them (the shell) is one of two scripts, and only the one in
 * use is loaded: core-settings-window.js (the floating window) or
 * core-settings-workspace.js (the tab). Every setting is described as data, in core-settings-data.js.
 */

"use strict";
(() => {
const {
  ACCENT_PREFS, AppConstants, appIconModule, buildButton, buildCardRow, buildFormRow, CORE_SKINS,
  el, forLayout, getPref, iconNode, MY_ICON, MY_PAGES, myButton, myCloseMenu, myGroup,
  myPluginsMenuGroup, NATIVE_PLUGINS, OLD_NAMES, paintStrong, paneCleanups, PANES, pluginColor,
  pluginDetail, pluginGlyph, pluginStatus, pluginToggle, prefObservers, ROW_PAGES, setPref,
  watchPref,
} = SettingsKit;

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

const paneHistory = [];
let historyIndex = -1;

// The page on screen now (set by showPane).
let shownPane = null;

/**
 * A click on a page tab or in the side list (8.15 recording): the page you
 * are already on stays as it is, with no flicker, reload or jump to the top.
 */
function openPage(id) {
  if (shownPane == paneOf(id)) {
    return;
  }
  showPane(id);
}



/** A page by its name, or by an older name of it; the first page if there is none. */
const paneOf = id => PANES.find(p => p.id == (OLD_NAMES[id] ?? id)) ?? PANES[0];

/** A page's settings, drawn: by its own code or from its rows. */
const buildPane = pane => (MY_PAGES[pane.id] ? [MY_PAGES[pane.id]()] : ROW_PAGES[pane.id].map(coreBuildSection));

function showPane(id, { fromHistory = false } = {}) {
  const pane = paneOf(id);
  for (const [name, observer] of prefObservers.splice(0)) {
    Services.prefs.removeObserver(name, observer);
  }
  for (const cleanup of paneCleanups.splice(0)) {
    cleanup();
  }
  const content = document.getElementById("ba-content");
  myCloseMenu();
  searched = "";
  content.replaceChildren(...buildPane(pane));
  applySkinLock(pane, content);

  if (!fromHistory) {
    paneHistory.splice(historyIndex + 1);
    paneHistory.push(pane.id);
    historyIndex = paneHistory.length - 1;
  }
  shownPane = pane;
  shell.shown(pane, { own: pane.id in MY_PAGES });
}

/**
 * 6.00 recording (6 Dec 2026): a page that a skin overrides (Customize >
 * Tab Look, Top Bar) is switched off while a skin is on: a note under the
 * page's tabs says why and when it works, the settings fade and can't be
 * used. It follows the skin live. A page with skinLockParts (9.24
 * recording, 17 Dec 2026) keeps working; only the parts it marks with
 * mySkinOff are off, and the note says so.
 */
function applySkinLock(pane, content) {
  document.getElementById("ba-skin-lock")?.remove();
  content.removeAttribute("ba-skin-locked");
  content.inert = false;
  const why = pane.skinLock;
  if (!why) {
    return;
  }
  const parts = pane.skinLockParts;
  const title = el("b", { class: "my-name" });
  const icon = el("span", { class: "my-ic" });
  icon.style.setProperty("--ic", MY_ICON("wand-sparkle.svg"));
  const notice = el(
    "div",
    { id: "ba-skin-lock", role: "note" },
    icon,
    el("div", { class: "my-text" }, title, el("span", { class: "my-desc", text: why })),
    myButton("Change skin", () => openPage("skins-pick"))
  );
  // Under the page's own title when the page keeps working; above the faded
  // page (and still usable) when all of it is off.
  const head = parts && content.querySelector(".my-page-head");
  if (head) {
    head.after(notice);
  } else {
    content.before(notice);
  }
  const sync = () => {
    const id = getPref("core.skin", "");
    const on = !!id;
    const name = CORE_SKINS.find(k => k.id == id)?.name ?? id;
    title.textContent = parts ? `Some settings are off while the ${name} skin is on` : `Off while the ${name} skin is on`;
    notice.hidden = !on;
    content.toggleAttribute("ba-skin-locked", on && !parts);
    content.inert = on && !parts;
  };
  sync();
  watchPref("core.skin", sync);
  paneCleanups.push(() => notice.remove());
}

/** The settings window follows the browser's Theme setting. */
function applyTheme() {
  const scheme = getPref("zen.view.window.scheme", 2);
  document.documentElement.style.colorScheme =
    scheme == 0 ? "dark" : scheme == 1 ? "light" : "light dark";
  // The browser light mode (11 Dec 2026): same layout, light colours.
  const sysDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.toggleAttribute("core-light", scheme == 1 || (scheme == 2 && !sysDark));
}
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme());

// ---------------------------------------------------------------------------
// Search: a box above the page list finds any setting on any page.
// ---------------------------------------------------------------------------

/** The settings on a drawn page: {row, label, description, choices, section, part}. A hidden one (it would do nothing now) is left out. */
function settingsOn(page) {
  const text = node => node?.textContent.replace(/\s+/g, " ").trim() ?? "";
  return [...page.querySelectorAll(".my-row, .m-row, .ba-row")].flatMap(row => {
    // (A part of a page that is not open is hidden too, but can be opened.)
    if (row.closest("[hidden]:not([role=tabpanel]), .ba-reveal[collapsed], [screen-off] .ba-screen-more")) {
      return [];
    }
    const own = selector => [...row.querySelectorAll(selector)].find(node => node.closest(".my-row, .m-row, .ba-row") == row);
    const label = row.dataset.name || text(own(".my-name, .m-text > b, .ba-row-label, .ba-form-group"));
    const group = row.closest(".my-group, .m-group");
    return label
      ? {
          row,
          label,
          description: text(own(".my-desc, .m-desc, .ba-row-description")),
          choices: [...row.querySelectorAll("button, menuitem")].flatMap(node => node.choices ?? node.getAttribute("label") ?? text(node)).filter(Boolean),
          section: group?.getAttribute("aria-label") ?? text(group?.querySelector(".my-group-title, .m-head > h4")),
          part: group?.matches("[role=tabpanel]") ? group : null,
          quick: row.querySelector("[data-quick]")?.dataset.quick,
        }
      : [];
  });
}

/**
 * Everything the search finds: the pages, the plugins and every setting. The
 * names are read from the pages themselves, drawn once for this and not kept,
 * so what a page says and what the search knows are always the same.
 */
function readSettings() {
  const [observers, cleanups] = [prefObservers.length, paneCleanups.length];
  const found = [];
  const read = (pane, where, nodes, plugin) => {
    const page = el("div", {}, ...nodes);
    for (const { label, description, choices, section, quick } of settingsOn(page)) {
      found.push({ pane, plugin, quick, label, description, choices, where: [...where, section] });
    }
  };
  for (const pane of CORE_SECTIONS.flatMap(section => pagesOf(section))) {
    const where = [coreSectionOf(pane).label];
    found.push({ pane, page: true, label: pane.label, description: `${pane.about} ${pane.words ?? ""}`, choices: [], where });
    if (pane.id != "plugins") {
      read(pane, [...where, pane.label], buildPane(pane));
      continue;
    }
    for (const plugin of NATIVE_PLUGINS) {
      found.push({ pane, plugin, page: true, label: plugin.title, description: plugin.tagline, choices: [], where: [...where, pane.label] });
      read(pane, [...where, pane.label, plugin.title], [pluginDetail(plugin, { banner: false })], plugin);
    }
  }
  for (const [name, observer] of prefObservers.splice(observers)) {
    Services.prefs.removeObserver(name, observer);
  }
  paneCleanups.splice(cleanups).forEach(cleanup => cleanup());
  return found;
}

function runSearch(query, settings) {
  const content = document.getElementById("ba-content");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const has = text => words.every(word => text.toLowerCase().includes(word));
  const results = [];
  for (const item of settings) {
    const about = [item.label, item.description, ...item.where].join(" ");
    // A choice is found too ("Glass", "Compact"…), under its setting.
    const choice = !has(about) && item.choices.find(name => has(`${about} ${name}`));
    if (choice || has(about)) {
      results.push({ item, choice, rank: item.label.toLowerCase() == query.toLowerCase() ? 0 : has(item.label) ? 1 : choice ? 3 : 2 });
    }
  }
  // Settings whose own name matches come first.
  results.sort((a, b) => a.rank - b.rank);
  shell.searching(query);
  if (!results.length) {
    content.replaceChildren(el("p", { class: "ba-search-empty", text: `No setting matches “${query}”.` }));
    return;
  }
  const card = el("div", { class: "ba-card ba-search-results" });
  for (const { item, choice } of results.slice(0, 60)) {
    card.append(
      el(
        "button",
        {
          class: "ba-row ba-search-result",
          onclick: () => openSearchResult(item),
        },
        el(
          "span",
          { class: "ba-row-text" },
          el("span", { class: "ba-row-label", text: item.label }),
          el("span", {
            class: "ba-row-description",
            text: item.where.filter(Boolean).join(" › ") + (choice ? ` · ${choice}` : ""),
          })
        ),
        el("span", { class: "ba-search-go", text: "›" })
      )
    );
  }
  content.replaceChildren(card);
}

/** What is searched now; "" when a page is shown. */
let searched = "";

/** Opens the page of a result and briefly highlights the setting on it. */
function openSearchResult(item) {
  document.getElementById("ba-search").value = "";
  SettingsKit.pluginToExpand = item.plugin?.id ?? null;
  showPane(item.pane.id);
  if (item.page) {
    return;
  }
  const content = document.getElementById("ba-content");
  const show = () => {
    const setting = settingsOn(content).find(({ label, section }) => label == item.label && section == item.where.at(-1));
    if (setting?.part?.hidden) {
      content.querySelector(`[data-part="${CSS.escape(setting.section)}"]`).click();
    }
    // A button that stands beside the page's title is there instead of its row.
    const row = setting?.row.getClientRects().length ? setting.row : item.quick && document.querySelector(`[data-quick="${CSS.escape(item.quick)}"]`);
    if (!row) {
      return false;
    }
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    row.classList.add("ba-search-hit");
    row.addEventListener("animationend", () => row.classList.remove("ba-search-hit"), { once: true });
    return true;
  };
  // A plugin's settings open a moment after its page.
  if (!show()) {
    const watcher = new MutationObserver(() => show() && watcher.disconnect());
    watcher.observe(content, { childList: true, subtree: true });
    paneCleanups.push(() => watcher.disconnect());
  }
}

function buildSearchBox() {
  const box = el("input", {
    id: "ba-search",
    type: "search",
    placeholder: "Search settings",
    "aria-label": "Search settings",
    autocomplete: "off",
    spellcheck: "false",
  });
  let settings = [];
  box.addEventListener("input", () => {
    const query = box.value.trim();
    if (query == searched) {
      return;
    }
    // Read when a search starts: some settings depend on others.
    if (!searched) {
      settings = readSettings();
    }
    searched = query;
    if (query) {
      runSearch(query, settings);
    } else {
      showPane(paneHistory[historyIndex] ?? "general", { fromHistory: true });
    }
  });
  box.addEventListener("keydown", event => {
    if (event.key == "Escape" && box.value) {
      event.preventDefault();
      box.value = "";
      box.dispatchEvent(new Event("input"));
    } else if (event.key == "Enter") {
      document.querySelector(".ba-search-result")?.click();
    }
  });
  // ⌘F (Ctrl+F) goes to the search box.
  window.addEventListener("keydown", event => {
    if (event.key == "f" && (AppConstants.platform == "macosx" ? event.metaKey : event.ctrlKey)) {
      event.preventDefault();
      box.focus();
      box.select();
    }
  });
  return el("div", { class: "ba-search-wrap" }, box);
}

function init() {
  // The styles of the pages' parts are written for these.
  document.documentElement.setAttribute("ba-rooms", "");
  document.documentElement.setAttribute("ba-command", "");
  document.documentElement.setAttribute("core", "");
  applyTheme();
  // For the previews; Settings itself has its own colour.
  const masterObserver = { observe: () => paintStrong(document.documentElement) };
  masterObserver.observe();
  ACCENT_PREFS.forEach(pref => Services.prefs.addObserver(pref, masterObserver));
  window.addEventListener("unload", () => ACCENT_PREFS.forEach(pref => Services.prefs.removeObserver(pref, masterObserver)), { once: true });
  const themeObserver = { observe: applyTheme };
  Services.prefs.addObserver("zen.view.window.scheme", themeObserver);
  window.addEventListener("unload", () =>
    Services.prefs.removeObserver("zen.view.window.scheme", themeObserver)
  );
  watchCoreRanges();
  shell.build();
}

// ---------------------------------------------------------------------------
// Settings window (10 Dec 2026, design-tries/settings-window-full.html).
// A layer over the Studio layout: it only groups the rooms into six
// sections and adds the top bar and the logo card. No setting is moved out
// of its room; a room missing from CORE_SECTIONS goes to the last section.
// ---------------------------------------------------------------------------
const CORE_ICONS = {
  general: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  appearance: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  profiles: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  browsing: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  tools: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/><path d="M16.5 4v7M13 7.5h7"/>',
  advanced: '<path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
};
const CORE_SECTIONS = [
  { id: "general", label: "General", pages: ["browse-start", "tabs-newtab", "look-window", "system-language"] },
  { id: "appearance", label: "Appearance", pages: ["look-theme", "tabs-layout", "look-text", "skins-pick", "custom-tabs", "custom-search", "custom-menus", "custom-library", "custom-folders", "tabs-sidebar", "topbar-all"] },
  { id: "profiles", label: "Profiles", pages: ["profiles", "system-data"] },
  { id: "browsing", label: "Browsing", pages: ["tabs-behaviour", "browse-search", "browse-reading"] },
  { id: "tools", label: "Tools", pages: ["plugins", "addons-extensions", "addons-mods", "shortcuts", "system-downloads", "spaces-main", "spaces-containers"] },
  { id: "advanced", label: "Advanced", pages: ["protect-privacy", "protect-permissions", "protect-passwords", "protect-security", "system-speed", "advanced"] },
];

const coreSectionOf = pane => CORE_SECTIONS.find(section => section.pages.includes(pane.id));
/** The pages of a section, in order; only those for the tab layout in use, unless all are asked for. */
const pagesOf = (section, all = false) => section.pages.map(paneOf).filter(pane => all || inLayout(pane));
const inLayout = pane => !pane.layout || (pane.layout == "vertical") == getPref("zen.tabs.vertical", true);

function coreSvg(paths, cls = "core-i") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", cls);
  svg.innerHTML = paths;
  return svg;
}



/**
 * The browser slider: the native range input stays (so every page's own code
 * still works); each look of Settings draws it its own way (shell.rangeFace).
 */
function coreRange(input) {
  if (input.coreDone) {
    return;
  }
  input.coreDone = true;
  const wrap = el("span", { class: "core-range" });
  input.replaceWith(wrap);
  const face = shell.rangeFace(wrap);
  wrap.append(input, ...face.nodes);
  const paint = () => {
    const min = +input.min || 0, max = input.max === "" ? 100 : +input.max;
    const f = max > min ? (input.valueAsNumber - min) / (max - min) : 0;
    // The number with its unit (46 px, 26%), as the setting writes it.
    const own = wrap.closest(".ba-special-slider-row, .ba-row, .m-row")?.querySelector(".ba-special-value")?.textContent;
    face.paint(Math.max(0, Math.min(1, f)), own || input.value);
  };
  paint();
  input.addEventListener("input", () => setTimeout(paint));
  input.addEventListener("change", () => setTimeout(paint));
  // A value set by code (a reset) shows too.
  const proto = Object.getPrototypeOf(input);
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  try {
    Object.defineProperty(input, "value", {
      configurable: true,
      get() { return desc.get.call(this); },
      set(v) { desc.set.call(this, v); paint(); },
    });
  } catch (e) {}
  void proto;
  input.addEventListener("pointerdown", () => {
    wrap.setAttribute("moving", "");
    const up = () => {
      wrap.removeAttribute("moving");
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
  });
}

function watchCoreRanges() {
  // Every settings row gets the design's icon box (a plain one if it has none).
  const iconRows = node => {
    for (const row of node.querySelectorAll?.(".ba-row") ?? []) {
      if (row.closest("#ba-content") && row.querySelector(":scope > .ba-row-text") && !row.querySelector(":scope > :is(.ba-icon, .ba-tbl-icon)")) {
        const icon = el("span", { class: "ba-icon core-auto-icon" });
        icon.style.setProperty("--ba-icon", 'url("chrome://browser/content/zen-components/line-icons/sliders.svg")');
        row.prepend(icon);
      }
    }
  };
  const scan = node => {
    node.querySelectorAll?.("input[type=range]").forEach(coreRange);
    iconRows(node);
  };
  const content = document.getElementById("ba-settings");
  scan(content);
  new MutationObserver(list => {
    for (const m of list) {
      for (const n of m.addedNodes) {
        if (n.nodeType == 1) {
          n.localName == "input" && n.type == "range" ? coreRange(n) : (scan(n), n.classList?.contains("ba-row") && iconRows(n.parentNode));
        }
      }
    }
  }).observe(content, { childList: true, subtree: true });
}

// ---------------------------------------------------------------------------
// The browser rows (9.59 recording): the settings list is drawn fresh in the
// design's own markup: a small heading, one black box, rows of icon box +
// name + description + control. Each row's control is the working one
// built by the setting's own code, moved into the new row, so every
// setting keeps doing exactly what it did. Big designers (previews,
// plugin lists, shortcuts, profiles) keep their own drawing.
// ---------------------------------------------------------------------------
function coreBuildSection(section) {
  if (section.layout) {
    const { layout, ...rest } = section;
    return forLayout(layout, coreBuildSection(rest));
  }
  if (section.rows) {
    const box = el("div", { class: "m-box" });
    for (const row of section.rows) {
      const node = coreRow(row, section.kind);
      node && box.append(node);
    }
    const group = el("section", { class: "m-group" });
    if (section.title) {
      group.append(el("div", { class: "m-head" }, el("h4", { text: section.title }), section.blurb && el("span", { text: section.blurb })));
    }
    group.append(box);
    if (section.footer) {
      group.append(el("div", { class: "m-foot" }, ...section.footer.map(buildButton)));
    }
    if (section.note) {
      group.append(el("p", { class: "m-note", text: section.note }));
    }
    return group;
  }
  if (section.kind == "text") {
    return el("p", { class: "m-intro", text: section.text });
  }
  // Its own drawing.
  const node = section.build();
  return el("section", { class: "m-free" }, node.classList.contains("ba-blk") ? node : el("section", { class: "ba-blk ba-blk-wide", "data-kind": "node" }, node));
}

function coreRow(row, kind) {
  let built = kind == "form" ? buildFormRow(row) : buildCardRow(row);
  if (!built) {
    return null;
  }
  // A row shown only while another setting has a value keeps its slot.
  const reveal = built.classList?.contains("ba-form-reveal") ? built : null;
  const node = reveal ? reveal.querySelector(".ba-form-reveal-inner > *") : built;
  const icon = el("span", { class: "m-ic" });
  icon.style.setProperty("--ba-icon", `url("chrome://browser/content/zen-components/line-icons/${row.icon || "sliders.svg"}")`);
  const text = el("div", { class: "m-text" });
  const control = el("div", { class: "m-ctl" });
  let mrow;
  const known = node.classList?.contains("ba-row") || node.classList?.contains("ba-form-row");
  if (!known || row.kind == "custom" || row.kind == "node") {
    // Its own drawing: the whole width of the box.
    mrow = el("div", { class: "m-row m-row-wide" }, node);
    const name = node.querySelector?.(".ba-form-group");
    if (name) {
      name.textContent = name.textContent.replace(/:\s*$/, "");
    }
  } else {
    let label = row.label ?? "";
    if (node.classList.contains("ba-form-row") && !label) {
      label = node.querySelector(".ba-form-group")?.firstChild?.textContent ?? "";
    }
    if (typeof label != "string") {
      label = node.querySelector(".ba-row-label, .ba-form-group")?.textContent ?? "";
    }
    text.append(el("b", { text: String(label).replace(/:\s*$/, "") }));
    const desc = node.querySelector(".ba-row-description");
    if (desc) {
      desc.className = "m-desc";
      text.append(desc);
    }
    if (node.classList.contains("ba-row")) {
      for (const child of [...node.children]) {
        if (!child.matches(".ba-icon, .ba-row-text")) {
          control.append(child);
        }
      }
    } else {
      const ctl = node.querySelector(".ba-form-control");
      // A tick: its own name is the row's name; the box is the control.
      const check = ctl?.querySelector(".ba-check-label > input");
      if (check) {
        check.className = "ba-switch";
        control.append(check);
      } else if (ctl) {
        control.append(...ctl.childNodes);
      }
    }
    mrow = el("div", { class: "m-row" }, icon, text, control);
    // A switch row: a click anywhere on the row flips it, as before.
    const sw = control.querySelector(":scope > input.ba-switch");
    if (sw && node.localName == "label") {
      mrow.addEventListener("click", e => {
        if (!e.target.closest(".m-ctl")) {
          sw.click();
        }
      });
      mrow.classList.add("m-click");
    }
  }
  // The old row's "hidden" (set by its own code) shows on the new row.
  const mirror = () => (mrow.hidden = !!node.hidden);
  mirror();
  new MutationObserver(mirror).observe(node, { attributes: true, attributeFilter: ["hidden"] });
  if (reveal) {
    const sync = () => (mrow.hidden = !reveal.hasAttribute("open") || !!node.hidden);
    sync();
    new MutationObserver(sync).observe(reveal, { attributes: true, attributeFilter: ["open"] });
    // The old wrapper stays out of the page; it only tells the new row when to show.
    reveal.coreKeep = mrow;
  }
  return mrow;
}

const shell = window.CoreSettingsShell({
  CORE_ICONS,
  CORE_SECTIONS,
  appIconModule,
  buildSearchBox,
  coreSectionOf,
  coreSvg,
  el,
  getPref,
  iconNode,
  myGroup,
  myPluginsMenuGroup,
  pluginColor,
  pluginDetail,
  pluginGlyph,
  pluginStatus,
  pagesOf,
  pluginToggle,
  setPref,
  showPane,
  watchPref,
  current: () => shownPane,
  expandPlugin: id => (SettingsKit.pluginToExpand = id),
  step: by => {
    if (paneHistory[historyIndex + by]) {
      historyIndex += by;
      showPane(paneHistory[historyIndex], { fromHistory: true });
    }
  },
  canStep: by => historyIndex + by in paneHistory,
});

window.addEventListener("DOMContentLoaded", init, { once: true });

// Settings > Fonts: this window uses the browser font as well.
{
  const applyFont = () => {
    const ui = Services.prefs.getStringPref("core.fonts.ui", "");
    if (ui) {
      document.documentElement.style.setProperty("--core-font-ui", ui);
      document.documentElement.setAttribute("core-font-ui", "true");
    } else {
      document.documentElement.style.removeProperty("--core-font-ui");
      document.documentElement.removeAttribute("core-font-ui");
    }
  };
  applyFont();
  Services.prefs.addObserver("core.fonts.ui", applyFont);
  window.addEventListener("unload", () => Services.prefs.removeObserver("core.fonts.ui", applyFont), {
    once: true,
  });
}

Object.assign(SettingsKit, { shell, showPane });
})();
