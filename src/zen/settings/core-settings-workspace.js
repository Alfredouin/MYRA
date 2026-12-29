/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The frame of Settings in a tab (about:workspace, the "Workspace" look): the
 * search and the six sections on the left; on the right the section's title with
 * the page's quick buttons, the theme switch at the end of that row, and the
 * section's pages as tabs under it. The pages
 * come from core-settings.js, which loads after this and calls it.
 * The page on screen is the tab's address (#shortcuts, #plugins/shield), so the
 * browser's own Back and Forward work. A plugin opens under its card.
 */

"use strict";

var CoreSettingsShell = ({
  CORE_ICONS,
  CORE_SECTIONS,
  buildSearchBox,
  coreSectionOf,
  coreSvg,
  current,
  el,
  expandPlugin,
  getPref,
  myPluginsMenuGroup,
  pluginDetail,
  pluginGlyph,
  pluginStatus,
  pluginToggle,
  pagesOf,
  setPref,
  showPane,
  watchPref,
}) => {

const tile = el("span", { class: "ws-tile" });
const title = el("h1");
const sub = el("p");
const acts = el("div", { class: "ws-acts" });
const tabs = el("nav", { class: "ws-tabs" });
const sections = el("nav", { class: "ws-sections", "aria-label": "Sections" });

const SEARCH = '<circle cx="10" cy="10" r="7"/><path d="M21 21l-6-6"/>';

// What the page on screen said about itself while it was built.
let pageSub = "";
// The plugin that is open.
let plugin = null;

const still = window.matchMedia("(prefers-reduced-motion: reduce)");
const EASE = "cubic-bezier(.2, .8, .2, 1)";
// The plugin cards' movement: a soft start and a soft landing.
const GLIDE = { duration: 420, easing: "cubic-bezier(.3, .1, .2, 1)" };

/** Marks the chosen button of a list; its highlight slides there from the last one. */
function choose(list, item) {
  const last = list.querySelector("[aria-current]");
  if (last == item) {
    return;
  }
  let from = null;
  if (last && item && !still.matches) {
    // Where the highlight is now, also in the middle of a slide.
    const { translate, width } = getComputedStyle(last, "::before");
    const [x = 0, y = 0] = translate == "none" ? [] : translate.split(" ").map(parseFloat);
    from = { translate: `${last.offsetLeft + x - item.offsetLeft}px ${last.offsetTop + y - item.offsetTop}px`, width };
  }
  last?.removeAttribute("aria-current");
  item?.setAttribute("aria-current", "page");
  if (from) {
    item.animate([from, {}], { pseudoElement: "::before", duration: 320, easing: EASE });
  }
}

/**
 * Another page: the old one melts into it (the time is in the CSS) while its
 * settings rise into place. Never an empty page in between.
 */
function turn(change) {
  if (still.matches || !tabs.childElementCount) {
    change();
    return;
  }
  // A quicker click ends this one early, which is fine.
  const rise = () => {
    change();
    document.getElementById("ba-content").animate([{ translate: "0 18px" }, {}], { duration: 420, easing: EASE });
  };
  document.startViewTransition(rise).ready.catch(() => {});
}

function openSection(section) {
  const search = document.getElementById("ba-search");
  if (search.value) {
    search.value = "";
  } else if (coreSectionOf(current()) == section) {
    return;
  }
  turn(() => showPane(pagesOf(section)[0].id));
}

function drawTabs() {
  const pane = current();
  const section = coreSectionOf(pane);
  title.textContent = section.label;
  tile.replaceChildren(coreSvg(CORE_ICONS[section.id]));
  tabs.setAttribute("aria-label", section.label);
  const pages = pagesOf(section);
  if (pages.map(page => page.id).join() != [...tabs.children].map(tab => tab.dataset.page).join()) {
    tabs.replaceChildren(
      ...pages.map(page =>
        el("button", {
          type: "button",
          "data-page": page.id,
          onclick: () => page != current() && turn(() => showPane(page.id)),
          text: page.label,
        })
      )
    );
  }
  choose(tabs, [...tabs.children].find(tab => tab.dataset.page == pane.id));
  choose(sections, [...sections.children].find(item => item.dataset.section == section.id));
}

const address = () => `#${current().id}${plugin ? `/${plugin.id}` : ""}`;

/**
 * The buttons a page wants at hand (data-quick on them) stand beside the title. A
 * row that has nothing else to offer goes, and its group with it.
 */
function quickButtons() {
  const rows = ".my-row, .m-row";
  acts.replaceChildren(...[...document.querySelectorAll("#ba-content [data-quick]")].map(button => {
    button.textContent = button.dataset.quick;
    const row = button.closest(rows);
    if (row) {
      const box = row.parentNode;
      const group = box.closest(".my-group, .m-group");
      button.title = row.querySelector(".my-desc, .m-desc")?.textContent ?? "";
      const follow = () => {
        button.hidden = row.hidden;
        button.disabled = box.inert;
      };
      follow();
      const watcher = new MutationObserver(follow);
      watcher.observe(row, { attributes: true, attributeFilter: ["hidden"] });
      watcher.observe(box, { attributes: true, attributeFilter: ["inert"] });
      if (!row.querySelector(".my-saved")) {
        (box.querySelectorAll(rows).length > 1 ? row : group).remove();
      }
    }
    return button;
  }));
}

/** The page the address names, or the first one. */
function openAddress(options) {
  const [pane, expand] = location.hash.slice(1).split("/");
  expandPlugin(expand);
  turn(() => showPane(pane || "general", options));
}

function shown(pane, { own }) {
  if (pane.id != "plugins") {
    plugin = null;
  }
  drawTabs();
  quickButtons();
  sub.textContent = own ? pageSub : pane.about;
  if (location.hash != address()) {
    location.hash = address();
  }
  document.getElementById("ba-main").scrollTop = 0;
}

function searching(query) {
  title.textContent = "Search";
  sub.textContent = `Settings that match \u201c${query}\u201d`;
  tile.replaceChildren(coreSvg(SEARCH));
  acts.replaceChildren();
  tabs.replaceChildren();
  choose(sections, null);
  document.getElementById("ba-main").scrollTop = 0;
}

function pageHead(_section, _title, text) {
  pageSub = text;
  return "";
}

/**
 * The plugins as cards, each with its switch. A click opens a card's settings
 * right under it, over the whole width; another click closes them. They stand
 * after the card in the page, and the grid (dense) fills the card's row with
 * the cards that follow. The Plugins menu is the last card.
 */
function pluginsPage(plugins, wanted) {
  plugin = wanted ?? null;
  const grid = el("div", { class: "ws-plugins" });
  const main = document.getElementById("ba-main");
  const topOf = part => part.getBoundingClientRect().top;
  // The open settings, and the last click (a slower one before it gives way).
  let drop = null;
  let turn = 0;
  // Changes the page and its scroll at once, then glides every part from where
  // it was to its new place: one movement, that a new click takes over midway.
  const glide = change => {
    const parts = [...main.querySelectorAll(".ws-head, .ws-tabs, .ws-plugin, .ws-plugin-drop")];
    const before = parts.map(topOf);
    parts.flatMap(part => part.getAnimations()).filter(a => a.id == "glide").forEach(a => a.cancel());
    change();
    if (still.matches) {
      return;
    }
    parts.forEach((part, i) => {
      const by = before[i] - topOf(part);
      if (by) {
        part.animate([{ translate: `0 ${by}px` }, {}], { ...GLIDE, id: "glide" });
      }
    });
  };
  // Takes the open settings out of the page (fixed, so they do not hold its
  // height); they fade away where they are, under the cards.
  const leave = () => {
    if (!drop) {
      return;
    }
    const last = drop;
    drop = null;
    last.previousElementSibling.firstChild.setAttribute("aria-expanded", "false");
    const { top, left, width } = last.getBoundingClientRect();
    Object.assign(last.style, { top: `${top}px`, left: `${left}px`, width: `${width}px` });
    last.classList.add("leaving");
    last.animate([{}, { opacity: 0 }], { duration: still.matches ? 0 : 110, fill: "forwards" }).finished.then(() => last.remove());
  };
  const show = chosen => {
    plugin = chosen;
    location.replace(address());
  };
  const close = () => {
    turn++;
    glide(leave);
    show(null);
  };
  const open = async (card, chosen, build) => {
    const now = ++turn;
    const next = el("section", { class: "ws-plugin-drop" }, ...(await build()));
    if (now != turn) {
      return;
    }
    glide(() => {
      const at = topOf(card);
      leave();
      card.after(next);
      drop = next;
      main.scrollTop += topOf(card) - at;
      // As much of the settings as fits, the card clear of the theme switch.
      const view = main.getBoundingClientRect();
      const hidden = Math.max(0, next.getBoundingClientRect().bottom - view.bottom + 24);
      main.scrollTop += Math.min(topOf(card) - view.top - 92, hidden);
    });
    card.firstChild.setAttribute("aria-expanded", "true");
    if (!still.matches) {
      next.animate([{ opacity: 0, translate: "0 -14px" }, { opacity: 0, offset: 0.2 }, {}], GLIDE);
    }
    show(chosen);
  };
  const cardOf = (icon, title, about, toggle, chosen, build) => {
    const pick = el("button", { type: "button", class: "ws-plugin-pick", "aria-expanded": "false" },
      el("span", { class: "ws-plugin-icon" }, icon), el("b", { text: title }), el("small", { text: about }));
    const card = el("div", { class: "ws-plugin" }, pick, toggle);
    pick.addEventListener("click", () =>
      pick.getAttribute("aria-expanded") == "true" ? close() : open(card, chosen, build));
    if (wanted && chosen == wanted) {
      requestAnimationFrame(() => pick.click());
    }
    return card;
  };
  const settings = async p => {
    const status = el("p");
    const sync = async () => {
      status.textContent = await pluginStatus(p);
      // The card says it already.
      status.hidden = status.textContent == p.tagline;
    };
    // Known before the card opens, so nothing moves after it.
    await sync();
    watchPref(p.pref, () => status.isConnected && sync());
    return [status, pluginDetail(p, { banner: false })];
  };
  grid.append(
    ...plugins.map(p => cardOf(pluginGlyph(p.id, "core-i"), p.title, p.tagline, pluginToggle(p), p, () => settings(p))),
    cardOf(
      coreSvg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 12h8M8 15h5"/>'),
      "Plugins menu",
      "How the menu of your plugins looks.",
      "",
      null,
      () => [myPluginsMenuGroup()]
    )
  );
  return [grid];
}

/** The box beside a slider: the number, to read or to type. */
function valueBox(set) {
  const box = el("input", { type: "text", class: "ws-value", spellcheck: "false", "aria-label": "Value" });
  // The slider around it takes clicks and arrow keys of its own.
  box.addEventListener("pointerdown", event => event.stopPropagation());
  box.addEventListener("focus", () => box.select());
  box.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key == "Enter") {
      box.blur();
    }
  });
  box.addEventListener("change", () => set(box.value.trim(), parseFloat(box.value)));
  return box;
}

function sliderFace(slider, { min, max, step, format, get, put }) {
  const box = valueBox((text, number) => {
    // What the slider would write for each place: "2.5" and "10% down" find theirs.
    const places = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => +(min + i * step).toFixed(2));
    put(
      places.find(v => format(v) == text) ??
        places.findLast(v => parseFloat(format(v)) == number) ??
        (isNaN(number) ? get() : number)
    );
  });
  const track = el("span", { class: "ws-track" }, el("span", { class: "ws-thumb" }));
  return {
    nodes: [track, box],
    track,
    paint(f, text) {
      slider.style.setProperty("--f", f);
      box.value = text;
    },
  };
}

/** The same on a native range input. */
function rangeFace(wrap) {
  const box = valueBox((_text, number) => {
    const range = wrap.querySelector("input[type=range]");
    range.value = isNaN(number) ? range.value : number;
    range.dispatchEvent(new Event("input", { bubbles: true }));
    range.dispatchEvent(new Event("change", { bubbles: true }));
  });
  return {
    nodes: [box],
    paint(f, text) {
      wrap.style.setProperty("--f", f);
      box.value = text;
    },
  };
}

/** New Tab > Text: bold, italic, underlined, and where its lines start. */
function textTools() {
  const STYLE = "core.newtab.poster-style", ALIGN = "core.newtab.poster-align";
  const styles = () => getPref(STYLE, "").split(" ").filter(Boolean);
  const tool = (label, drawing, pref, isOn, pick) => {
    const button = el("button", { type: "button", title: label, "aria-label": label, onclick: pick }, coreSvg(drawing));
    const sync = () => button.setAttribute("aria-pressed", isOn());
    sync();
    watchPref(pref, sync);
    return button;
  };
  const style = (name, label, drawing) =>
    tool(label, drawing, STYLE, () => styles().includes(name), () => {
      const now = styles();
      setPref(STYLE, (now.includes(name) ? now.filter(s => s != name) : [...now, name]).join(" "));
    });
  const align = (name, label, drawing) => tool(label, drawing, ALIGN, () => getPref(ALIGN, "center") == name, () => setPref(ALIGN, name));
  return el(
    "div",
    { class: "ws-tools", role: "group", "aria-label": "Text style" },
    style("bold", "Bold", '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM13 12h1a3.5 3.5 0 0 1 0 7H7v-7"/>'),
    style("italic", "Italic", '<path d="M11 5h6M7 19h6M14 5l-4 14"/>'),
    style("underline", "Underline", '<path d="M7 5v5a5 5 0 0 0 10 0V5M5 19h14"/>'),
    el("i"),
    align("left", "Left", '<path d="M4 6h16M4 12h10M4 18h14"/>'),
    align("center", "Centre", '<path d="M4 6h16M8 12h8M6 18h12"/>')
  );
}

/** Light, Dark or Automatic, at the end of the title's row on every page. */
function themeSwitch() {
  const THEME = "zen.view.window.scheme";
  const buttons = [
    [1, "Light", CORE_ICONS.appearance],
    [0, "Dark", '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'],
    [2, "Automatic", '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>'],
  ].map(([value, label, drawing]) =>
    el("button", { type: "button", title: label, "aria-label": label, "data-value": value, onclick: () => setPref(THEME, value) }, coreSvg(drawing))
  );
  const group = el("div", { class: "ws-theme", role: "group", "aria-label": "Theme" }, ...buttons);
  const observer = {
    observe() {
      const at = buttons.findIndex(button => button.dataset.value == getPref(THEME, 2));
      group.style.setProperty("--at", at);
      buttons.forEach((button, i) => button.setAttribute("aria-pressed", i == at));
    },
  };
  observer.observe();
  Services.prefs.addObserver(THEME, observer);
  window.addEventListener("unload", () => Services.prefs.removeObserver(THEME, observer), { once: true });
  return group;
}

// What only holds a page's parts together: arrive() moves the parts in it.
const HOLDERS = "#ba-content, .my-page, .my-page div:not([class]), .my-group:not(.ba-blk), .m-group, .m-box, .m-free, .my-box:not(.my-preview), .my-skins, .ws-plugins";
const partsOf = box => (box.matches(HOLDERS) ? [...box.children].flatMap(partsOf) : [box]);

/**
 * Settings opens (4.08 recording, 28 Dec 2026): the side panel glides in and the
 * browser's mark turns into place on it, its sections follow one by one, and the
 * page rises in a wave from the top. Everything can be clicked meanwhile.
 */
function arrive() {
  if (still.matches) {
    return;
  }
  const anims = [];
  const come = (part, from, delay, duration = 620, easing = EASE) =>
    anims.push(part.animate([from, {}], { delay, duration, easing, fill: "backwards" }));
  const side = document.getElementById("ba-sidebar");
  const [brand, search] = side.children;
  come(side, { translate: "-100% 0" }, 0, 700);
  come(brand.firstChild, { rotate: "-270deg", scale: 0.2, opacity: 0 }, 120, 900, "cubic-bezier(.3, 1.35, .5, 1)");
  [brand.lastChild, search, ...sections.children].forEach((part, i) => come(part, { translate: "-26px 0", opacity: 0 }, 100 + i * 45));
  come(tile, { scale: 0.4, opacity: 0 }, 60, 700, "cubic-bezier(.3, 1.35, .5, 1)");
  [title, sub].forEach((part, i) => come(part, { translate: "0 14px", opacity: 0 }, 80 + i * 40));
  [...tabs.children].forEach((part, i) => come(part, { translate: "0 16px", opacity: 0 }, 120 + i * 30));
  [...acts.children, document.querySelector(".ws-theme")].forEach(part => come(part, { translate: "26px 0", opacity: 0 }, 160));
  for (const part of partsOf(document.getElementById("ba-content"))) {
    const { top, left } = part.getBoundingClientRect();
    if (top < innerHeight) {
      come(part, { translate: "0 34px", opacity: 0 }, 130 + (Math.max(0, top) / innerHeight) * 300 + (left / innerWidth) * 80);
    }
  }
  // It starts once the page is on screen: loading it would eat the first frames.
  anims.forEach(anim => anim.pause());
  requestAnimationFrame(() => requestAnimationFrame(() => anims.forEach(anim => anim.play())));
}

function build() {
  for (const section of CORE_SECTIONS) {
    sections.append(el("button", { type: "button", "data-section": section.id, onclick: () => openSection(section) }, coreSvg(CORE_ICONS[section.id]), el("span", { text: section.label })));
  }
  const search = buildSearchBox();
  search.prepend(coreSvg(SEARCH));
  const brand = el("div", { class: "ws-brand" }, el("span", { class: "ws-mark" }), el("span", { text: "Settings" }));
  document.getElementById("ba-sidebar").append(brand, search, sections);
  document.getElementById("ba-main").before(themeSwitch());
  document.getElementById("ba-main").prepend(el("header", { class: "ws-head" }, tile, el("div", {}, title, sub), acts), tabs);
  const layoutObserver = { observe: () => tabs.childElementCount && drawTabs() };
  Services.prefs.addObserver("zen.tabs.vertical", layoutObserver);
  window.addEventListener("unload", () => Services.prefs.removeObserver("zen.tabs.vertical", layoutObserver), { once: true });
  window.addEventListener("hashchange", () => location.hash != address() && openAddress({ fromHistory: true }));
  // It watches for a change of look; a tab that came back with your session was not opened by it.
  ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreSettings.sys.mjs");
  openAddress();
  arrive();
}

return { build, hasTheme: true, pageHead, pluginsPage, quickButtons, rangeFace, searching, shown, sliderFace, textTools };
};
