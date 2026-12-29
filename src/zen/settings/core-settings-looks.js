/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The pages of Appearance: skins, Library, search box, menus, tabs and top bar.
 */

"use strict";
(() => {
const {
  ADDRESS_LOOKS, browserWindow, buildLibraryPreview, buildToolbarLayoutSettings, CORE_SKINS, el,
  fixMenuDesign, FONT_STYLES, getPref, GROUP_LOOKS, installedFonts, isPaintTheme, isSideSkin, LIME,
  MASTER_PREF, MENU_CUSTOM_PREF, MENU_DESIGN_DEFAULTS, MENU_PRESETS, menuDesignVars, MY_ICON,
  MY_PAGES, myButton, myGroup, myKeepStill, myPage, myPictureReady, myPrefSelect, myRow,
  mySelect, mySlider, myToggle, NEWTAB_ACCENTS, openColorPicker, ORIGINAL, PAINT_COLOURS,
  PAINT_PREFS, PAINT_STYLES, paintNow, paintPicture, paneCleanups, PARTS, PLACES, readMenuDesign,
  resetPrefs, SEARCH_CUSTOM_DEFAULTS, SEARCH_CUSTOM_PREF, SEARCH_CUSTOM_PRESETS, SEARCH_FONTS,
  setOwnTheme, setPaintStyle, setPaintTheme, setPartColour, setPref, setSeeThrough, setTabStyle,
  skinAccent, skinTones, strongNow, styleOf, TAB_LOOK, TAB_LOOKS, TAB_STYLES, TOPBAR_P, watchPref,
  wordsOf,
} = SettingsKit;

// ---- Appearance › Skins ("Small grid", owner, 28 Dec 2026) -------------------
// The window, the Library and the profile menu, a part each: small pictures with
// their names, as many in a row as fit. A click puts one on.
const SKIN_BIT = name => el("i", { class: `my-sk-${name}` });
/** A small window: its open tab, its address row and its page. */
function skinWindow(kind) {
  const bar = () => el("div", { class: "my-sk-bar" }, SKIN_BIT("field"));
  const parts = {
    side: () => [SKIN_BIT("tab"), SKIN_BIT("page")],
    over: () => [bar(), SKIN_BIT("tab"), SKIN_BIT("page")],
    slim: () => [el("div", { class: "my-sk-strip" }, SKIN_BIT("field"), SKIN_BIT("tab")), SKIN_BIT("page")],
  }[kind]?.() ?? [el("div", { class: "my-sk-strip" }, SKIN_BIT("tab")), bar(), SKIN_BIT("page")];
  return el("span", { class: "my-sk", kind, "aria-hidden": "true" }, ...parts);
}
/** A part of the browser in one of its looks: its card, with a photo and two rows. */
function partPicture(kind, look, ...behind) {
  return el("span", { class: "my-sk", kind, "aria-hidden": "true" }, ...behind, el("div", { class: "my-sk-card", look }, SKIN_BIT("photo"), SKIN_BIT("line"), SKIN_BIT("line")));
}
/** Your own look, in the colours the browser has now. */
function ownLookTones(bw) {
  const { window: bar, tab, row, field, glass } = paintNow(bw);
  const dark = browserDark(bw);
  return skinTones(bar.css, row.css, `color-mix(in srgb, ${field.css} ${Math.min(100, getPref("core.top.pill-tint", 28) * field.step)}%, transparent)`,
    row.ink, dark ? "#1a1b1f" : "#ffffff",
    { tab: tab.css, tabedge: tab.line ?? "transparent", on: `color-mix(in srgb, ${bar.ink} 14%, transparent)`, edge: (glass && row.line) || "transparent", behind: glass ? "var(--my-pv-bg, url(chrome://browser/content/zen-components/core-studio-wallpaper.svg) center / cover)" : "none" });
}
/** How light a colour is, 0 to 1. */
function lightOf(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** A skin's colours, with your own two when you picked them (Graphite, Fern). */
function skinTonesNow(k, dark) {
  const tones = { ...(dark ? k.dark : k.light) };
  const own = Object.entries(k.own ?? {}).filter(([, [pref]]) => getPref(pref, ""));
  if (!own.length) {
    return tones;
  }
  for (const [part, [pref]] of own) {
    tones[part] = getPref(pref, "");
  }
  const { strip, row } = tones;
  const [low, high] = [lightOf(strip), lightOf(row)].sort((a, b) => a - b);
  const ink = k.kind == "card" && (high + 0.05) / (low + 0.05) >= 3 ? strip : lightOf(row) > 0.4 ? "#202124" : "#ffffff";
  return Object.assign(tones, { field: strip, ink }, k.kind == "card" && { pg: `color-mix(in srgb, ${strip} 4%, white)` });
}
/** Graphite and Fern: their two colours, with ready pairs (`sets`) or a way back. */
function skinColours(k) {
  const prefs = Object.values(k.own).map(([pref]) => pref);
  const own = k.dark ?? k.light;
  const clear = () => prefs.forEach(pref => Services.prefs.clearUserPref(pref));
  const now = part => getPref(k.own[part][0], "") || own[part];
  const sets = (k.sets ?? []).map(([label, strip, row]) => {
    const dot = el("button", { type: "button", class: "my-dot my-sk-set", title: label, "aria-label": `${k.name}: ${label}` });
    dot.style.setProperty("--a", strip);
    dot.style.setProperty("--b", row);
    dot._on = () => now("strip") == strip && now("row") == row;
    dot.addEventListener("click", () => {
      clear();
      if (!dot._on()) {
        setPref(k.own.strip[0], strip);
        setPref(k.own.row[0], row);
      }
    });
    return dot;
  });
  const reset = el("button", { type: "button", class: "my-sk-reset", title: "Back to its own colours", "aria-label": `Back to ${k.name}'s own colours`, onclick: clear });
  reset.style.setProperty("--ic", MY_ICON("arrow-rotate-anticlockwise.svg"));
  const dots = Object.entries(k.own).map(([part, [pref, label]]) => {
    const dot = el("button", { type: "button", class: "my-dot", "data-part": part, title: label, "aria-label": `${k.name}: ${label}` });
    dot.addEventListener("click", () => openColorPicker(dot, now(part), v => setPref(pref, v)));
    return dot;
  });
  // A skin with ready pairs goes back with the first one.
  const node = el("span", { class: "my-sk-colours" }, ...(sets.length ? sets : [reset]), ...dots);
  const paint = () => {
    reset.hidden = !prefs.some(pref => getPref(pref, ""));
    sets.forEach(dot => dot.toggleAttribute("selected", dot._on()));
    dots.forEach(dot => dot.style.setProperty("--c", now(dot.dataset.part)));
  };
  return { node, paint };
}
/** A skin's colours as its small window shows them: the one in use is as your window is now, the others with both show their light side. */
function skinTonesShown(k, bw) {
  return k.id ? skinTonesNow(k, !k.light || (k.dark && getPref("core.skin", "") == k.id && browserDark(bw))) : ownLookTones(bw);
}
// The parts of the browser with looks of their own; the first is how each one comes.
const PART_SKINS = [
  {
    title: "Library",
    pref: "core.library.look",
    looks: [
      { id: "", name: "Classic", blurb: "Your wallpaper on the left, the list beside it." },
      { id: "banner", name: "Banner", blurb: "Your wallpaper across the top, the pages as tabs under it." },
      { id: "glass", name: "Glass", blurb: "Your wallpaper behind frosted glass, the pages in a small dock." },
    ],
    draw: look => partPicture("library", look),
    photo: () => getPref("core.library.wallpaper", "").replace(/"/g, "%22"),
  },
  {
    title: "Profile menu",
    pref: "core.top.space-card",
    looks: [
      { id: "", name: "Classic", blurb: "Boxes on a card of its own colour." },
      { id: "plain", name: "Plain", blurb: "Simple rows, like the ⋯ menu, in the window's colours." },
      { id: "cover", name: "Cover", blurb: "The space's photo across the top, in the window's colours." },
    ],
    draw: look => partPicture("menu", look, el("div", { class: "my-sk-bar" }, SKIN_BIT("field"), SKIN_BIT("face"))),
    photo: bw => bw?.gZenUIManager?.coreSpacePhotos.photoOf(bw.gZenWorkspaces.activeWorkspace),
  },
];
/** A look's button: its picture and its name. */
const skinButton = ({ name, blurb }, pic, put) => el("button", { type: "button", class: "my-skin", title: blurb, "aria-label": `${name}. ${blurb}`, onclick: put }, pic, name);
/** Draws a picture in a skin's colours. */
function paintSkin(pic, tones) {
  for (const [name, value] of Object.entries(tones)) {
    pic.style.setProperty(`--${name}`, value);
  }
}
/** The looks of one part; a click puts one on. */
function partSkins({ title, pref, looks, draw, photo }) {
  const cards = looks.map(look => {
    const pic = draw(look.id);
    return { id: look.id, pic, button: skinButton(look, pic, () => setPref(pref, look.id)) };
  });
  // Both parts belong to tabs on top: with tabs on the side they stay to be seen, but can't be picked.
  const note = SettingsKit.myNote("Only with tabs on top.");
  const grid = el("div", { class: "my-skins" }, ...cards.map(c => c.button));
  const paint = bw => {
    grid.inert = getPref("zen.tabs.vertical", true);
    note.hidden = !grid.inert;
    const tones = skinTonesShown(CORE_SKINS.find(k => k.id == getPref("core.skin", "")) ?? CORE_SKINS[0], bw);
    const picture = photo(bw);
    for (const { id, pic, button } of cards) {
      button.setAttribute("aria-pressed", String(getPref(pref, "") == id));
      paintSkin(pic, tones);
      pic.style.setProperty("--photo", picture ? `url("${picture}")` : "linear-gradient(160deg, #d98a63, #6d4350)");
    }
  };
  return { part: [title, note, grid], paint };
}
MY_PAGES["skins-pick"] = () => {
  // A skin moves the tabs to its own side; without one they are where you put them.
  const saved = JSON.parse(getPref("core.skin.saved", "") || "{}");
  const ownSide = saved["zen.tabs.vertical"] ?? getPref("zen.tabs.vertical", true);
  const cards = CORE_SKINS.map(k => {
    const pic = skinWindow(k.kind ?? (ownSide ? "side" : "tab"));
    return { k, pic, side: k.id ? isSideSkin(k.id) : ownSide, button: skinButton(k, pic, () => setPref("core.skin", k.id)), colours: k.own && skinColours(k) };
  });
  const parts = PART_SKINS.map(partSkins);
  const paint = () => {
    const bw = browserWindow();
    for (const { k, pic, button, colours } of cards) {
      button.setAttribute("aria-pressed", String(getPref("core.skin", "") == k.id));
      paintSkin(pic, skinTonesShown(k, bw));
      if (!k.id && !ownSide) {
        pic.setAttribute("kind", paintNow(bw).joined ? "tab" : "alone");
      }
      colours?.paint();
    }
    parts.forEach(p => p.paint(bw));
  };
  watchWindow(paint);
  paint();
  const shelves = [["Tabs on top", false], ["Tabs on the side", true]].map(([title, side]) => {
    const own = cards.filter(c => c.side == side);
    return { own, title: el("h5", { class: "my-skins-title", text: title }), grid: el("div", { class: "my-skins" }, ...own.map(c => c.button)) };
  });
  const none = SettingsKit.myNote("No skin with that name.");
  none.hidden = true;
  const search = el("input", { type: "search", class: "my-input my-skins-search", placeholder: "Search skins", "aria-label": "Search skins", spellcheck: "false" });
  search.addEventListener("input", () => {
    const words = search.value.trim().toLowerCase();
    for (const { own, title, grid } of shelves) {
      own.forEach(c => (c.button.hidden = !c.k.name.toLowerCase().includes(words)));
      title.hidden = grid.hidden = own.every(c => c.button.hidden);
    }
    none.hidden = shelves.some(s => !s.grid.hidden);
  });
  // The two colours of the skin that is on, if it lets you change them.
  const colours = cards.filter(c => c.colours).map(({ k, colours: { node } }) =>
    myRow({
      icon: "palette.svg",
      title: `${k.name} colours`,
      desc: k.sets ? "Ready pairs, then the top bar and the toolbar." : "The top bar and the toolbar.",
      control: node,
      when: () => getPref("core.skin", "") == k.id,
      watch: ["core.skin"],
    }));
  return myPage("Appearance", "Skins", "Finished looks for the window, the Library and the profile menu.", [
    myParts("skins-pick", [["Window", search, ...shelves.flatMap(s => [s.title, s.grid]), none, ...colours], ...parts.map(p => p.part)]),
  ]);
};

// ---- Shared pieces for the design pages (10.41 recording) -------------------
/** Is the browser (not Settings) dark now? */
const browserDark = bw => (bw?.gZenThemePicker ? !!bw.gZenThemePicker.isDarkMode : !!bw?.matchMedia("(prefers-color-scheme: dark)").matches);
/** Calls `paint` after anything about the browser's look changes, until the page is left. */
function watchWindow(paint) {
  let timer = 0;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(paint, 60);
  };
  const observer = { observe: soon };
  for (const branch of ["core.", "zen.view.", "zen.workspaces."]) {
    Services.prefs.addObserver(branch, observer);
  }
  // The space colour and light/dark live in the window, not in prefs.
  const root = Services.wm.getMostRecentWindow("navigator:browser")?.document.documentElement;
  const colours = new MutationObserver(soon);
  if (root) {
    colours.observe(root, { attributes: true });
  }
  let done = false;
  const stop = () => {
    if (done) {
      return;
    }
    done = true;
    colours.disconnect();
    clearTimeout(timer);
    for (const branch of ["core.", "zen.view.", "zen.workspaces."]) {
      Services.prefs.removeObserver(branch, observer);
    }
  };
  paneCleanups.push(stop);
  window.addEventListener("unload", stop, { once: true });
}
/** The colour a place (PLACES) is drawn in now; picking one makes it the place's own. */
function myPlaceColor(id) {
  const place = PLACES[id];
  const b = el("button", { type: "button", class: "my-swatch", title: "Pick its own colour", "aria-label": "Pick its own colour" });
  const value = () => (place.follows() ? "" : place.own()) || place.shade();
  const sync = () => b.style.setProperty("--c", value());
  b.addEventListener("click", e => {
    e.stopPropagation();
    openColorPicker(b, value(), hex => place.pick(hex));
  });
  sync();
  [...place.prefs, MASTER_PREF].forEach(pref => watchPref(pref, sync));
  return b;
}
/** The space in front takes this colour, when the window follows the Master colour. */
function colourSpace(hex) {
  if (PLACES.window.follows()) {
    browserWindow()?.gZenThemePicker?.setSpaceColor(hex);
  }
}
/** A place that follows the Master colour, or has its own (a dot beside the switch). */
function myFollowRow(id, row) {
  const place = PLACES[id];
  const colour = place.pick ? myPlaceColor(id) : null;
  const follow = myToggle({
    get: () => place.follows(),
    set: on => {
      if (!on) {
        place.pick ? place.pick(place.shade()) : place.leave();
        return;
      }
      place.follow();
      if (id == "window") {
        colourSpace(getPref(MASTER_PREF, "") || LIME);
      }
    },
    watch: place.prefs,
  });
  if (colour) {
    const sync = () => (colour.hidden = place.follows());
    sync();
    place.prefs.forEach(pref => watchPref(pref, sync));
  }
  return myRow({ ...row, control: el("div", { class: "my-inline" }, follow, colour) });
}
/** A slider that writes a whole number to a pref. */
function myPrefSlider(pref, min, max, def, format) {
  return mySlider({ min, max, get: () => getPref(pref, def), set: v => setPref(pref, v), format, watch: [pref] });
}
/** The live picture at the top of a design page: one fixed, small frame. */
// ---- Previews (3.45 recording, 11 Dec 2026) ---------------------------------
// Every design page (Tabs, Search Box, Menus, Library, Top Bar) shows its
// preview the same way: a frame that stays while the settings scroll, and a
// button in its corner to pick what is behind it (a built-in background or your own picture). The
// choice is one for all these pages.
const MY_PV_PREF = "core.settings.preview-bg";
const MY_PV_PIC_PREF = "core.settings.preview-picture";
// 4.29 recording: only MYRA's own background, Forest, Dark and your picture.
// 5.06 recording: in the MYRA brand colours (Deep #253126, Forest #3D533A,
// Lime #D8F594, Moss #5F7359, Night #1A231C).
const MY_PV_BGS = [
  { id: "wallpaper", label: `${BRAND_NAME}`, css: "radial-gradient(55% 85% at 82% 12%, rgb(216 245 148 / .5) 0, transparent 70%), radial-gradient(60% 90% at 8% 100%, rgb(95 115 89 / .9) 0, transparent 70%), linear-gradient(150deg, #3D533A, #253126 60%, #1A231C)" },
  { id: "forest", label: "Forest", css: "radial-gradient(70% 90% at 75% 15%, #7d9175 0, transparent 70%), linear-gradient(135deg, #5F7359, #3D533A)" },
  { id: "dark", label: "Dark", css: "radial-gradient(60% 80% at 80% 10%, rgb(61 83 58 / .55) 0, transparent 70%), linear-gradient(180deg, #253126, #1A231C)" },
];
function myPreviewBgCss() {
  const id = getPref(MY_PV_PREF, "wallpaper");
  const own = getPref(MY_PV_PIC_PREF, "");
  if (id == "own" && own) {
    return `url("${own}") center / cover no-repeat, #2a2a30`;
  }
  return (MY_PV_BGS.find(b => b.id == id) ?? MY_PV_BGS[0]).css;
}
function myApplyPreviewBg() {
  document.documentElement.style.setProperty("--my-pv-bg", myPreviewBgCss());
}
function myChoosePreviewPicture(done) {
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, "Choose a picture to show behind the previews", Ci.nsIFilePicker.modeOpen);
  picker.appendFilters(Ci.nsIFilePicker.filterImages);
  picker.open(async result => {
    if (result != Ci.nsIFilePicker.returnOK || !picker.file) {
      return;
    }
    try {
      // Copied into the profile, so moving the original changes nothing.
      const ext = (picker.file.leafName.match(/\.(png|jpe?g|webp|gif|avif)$/i)?.[1] || "png").toLowerCase();
      for (const old of ["png", "jpg", "jpeg", "webp", "gif", "avif"]) {
        await IOUtils.remove(PathUtils.join(PathUtils.profileDir, `core-preview-picture.${old}`), { ignoreAbsent: true });
      }
      const target = PathUtils.join(PathUtils.profileDir, `core-preview-picture.${ext}`);
      await IOUtils.copy(picker.file.path, target);
      setPref(MY_PV_PIC_PREF, `${PathUtils.toFileURI(target)}?v=${Date.now()}`);
      setPref(MY_PV_PREF, "own");
      done?.();
    } catch (e) {
      console.error("preview picture", e);
    }
  });
}
function myPreviewBgMenu(box, button) {
  box.querySelector(".my-pv-menu")?.remove();
  const menu = el("div", { class: "my-pv-menu", role: "menu" }, el("div", { class: "my-pv-menu-title", text: "Background" }));
  const grid = el("div", { class: "my-pv-menu-grid" });
  const current = getPref(MY_PV_PREF, "wallpaper");
  const own = getPref(MY_PV_PIC_PREF, "");
  // "Your picture" is always there: with no picture yet it asks for one.
  const choices = [...MY_PV_BGS, { id: "own", label: "Your picture", css: own ? `url("${own}") center / cover no-repeat` : "" }];
  const swatches = [];
  for (const b of choices) {
    const sw = el("button", { type: "button", class: "my-pv-swatch" + (b.id == "own" && !own ? " my-pv-swatch-add" : ""), title: b.label, "aria-label": b.label });
    sw.toggleAttribute("picked", current == b.id && (b.id != "own" || !!own));
    if (b.css) {
      sw.style.setProperty("--bg", b.css);
    }
    swatches.push([sw, b.id]);
    // 4.29 recording: the menu stays open while you try them; a click outside closes it.
    sw.addEventListener("click", e => {
      e.stopPropagation();
      if (b.id == "own" && !own) {
        myChoosePreviewPicture(() => menu.isConnected && myPreviewBgMenu(box, button));
        return;
      }
      setPref(MY_PV_PREF, b.id);
      for (const [s2, id] of swatches) {
        s2.toggleAttribute("picked", id == b.id);
      }
    });
    grid.append(el("label", { class: "my-pv-choice" }, sw, el("span", { text: b.label })));
  }
  const pick = el("button", { type: "button", class: "my-btn my-pv-pick", text: own ? "Choose another picture…" : "Your own picture…" });
  pick.addEventListener("click", e => {
    e.stopPropagation();
    myChoosePreviewPicture(() => menu.isConnected && myPreviewBgMenu(box, button));
  });
  menu.append(grid, pick);
  const close = () => {
    menu.remove();
    button.removeAttribute("open");
    document.removeEventListener("mousedown", outside, true);
  };
  const outside = e => {
    if (!menu.contains(e.target) && e.target != button) {
      close();
    }
  };
  document.addEventListener("mousedown", outside, true);
  menu.addEventListener("click", e => e.stopPropagation());
  button.setAttribute("open", "");
  box.append(menu);
}
/**
 * The glass behind a panel of a preview: the preview's picture, blurred once
 * and cut to where the panel is. It goes just before the panel in its stage.
 */
function myFrost(panel, of = null) {
  const frost = el("div", { class: "my-pv-frost", "data-of": of });
  const fit = new ResizeObserver(() => {
    const stage = frost.parentNode;
    let [x, y] = [0, 0];
    for (let node = panel; node && node != stage; node = node.offsetParent) {
      x += node.offsetLeft;
      y += node.offsetTop;
    }
    const right = stage.clientWidth - x - panel.offsetWidth;
    const bottom = stage.clientHeight - y - panel.offsetHeight;
    frost.style.setProperty("--frost-box", `${y}px ${right}px ${bottom}px ${x}px`);
  });
  fit.observe(panel);
  fit.observe(frost);
  return frost;
}
/**
 * The picture at the top of a design page. `node` is drawn out of sight, below
 * the window, and copied to a canvas each time it changes: scrolling then only
 * moves a picture, whatever glass and shadows are in it.
 * `under`: rows to show below the picture.
 */
function myPreview(node, size = "", ...under) {
  myApplyPreviewBg();
  watchPref(MY_PV_PREF, myApplyPreviewBg);
  watchPref(MY_PV_PIC_PREF, myApplyPreviewBg);
  const shot = el("canvas");
  const room = el("div", { class: "my-pv-room", "aria-hidden": "true" }, node);
  const root = document.documentElement;
  const fit = () => {
    room.style.width = shot.clientWidth + "px";
    room.style.height = shot.clientHeight + "px";
  };
  const update = myKeepStill(async () => {
    await myPictureReady(root.style.getPropertyValue("--my-pv-bg"));
    // Its size first: drawn at another one, the picture was stretched to fit.
    fit();
    const { left, top, width, height } = room.getBoundingClientRect();
    if (!width || !shot.isConnected) {
      return;
    }
    const dpr = window.devicePixelRatio;
    [shot.width, shot.height] = [width * dpr, height * dpr];
    const ctx = shot.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.drawWindow(window, left, top, width, height, "transparent");
    // A setting that moves (a menu opening) is drawn until it is still.
    if (room.getAnimations({ subtree: true }).some(a => a.playState == "running" && a.effect.getComputedTiming().endTime != Infinity)) {
      update();
    }
  });
  // Only when it looks different: the example window is painted more often than it changes.
  let last = "";
  const changed = () => {
    const now = root.cloneNode(false).outerHTML + room.outerHTML;
    if (now != last) {
      last = now;
      update();
    }
  };
  const watcher = new MutationObserver(changed);
  watcher.observe(room, { attributes: true, childList: true, characterData: true, subtree: true });
  watcher.observe(root, { attributes: true });
  new ResizeObserver(() => requestAnimationFrame(fit)).observe(shot);
  root.append(room);
  paneCleanups.push(() => {
    watcher.disconnect();
    room.remove();
  });
  const button = el("button", { type: "button", class: "my-pv-bg-btn", title: "Change the background", "aria-label": "Change the background" });
  const box = el("div", { class: "my-box my-preview" }, shot, button);
  button.addEventListener("click", e => {
    e.stopPropagation();
    if (button.hasAttribute("open")) {
      box.querySelector(".my-pv-menu")?.remove();
      button.removeAttribute("open");
      return;
    }
    myPreviewBgMenu(box, button);
  });
  return el("section", { class: `my-group my-pv-sticky ba-blk ${size}` }, box, ...under);
}

/*
 * The Tabs and Top Bar previews: one small window with the Essentials arrow, a
 * group with one tab, the tab you are on and the address row. It follows every
 * setting on those pages and the window's own colours (space colour, light or
 * dark, Glass style).
 */
function myExampleWindow() {
  if (!window.CorePinnedArrowSVG) {
    Services.scriptloader.loadSubScript("chrome://browser/content/zen-components/core-pinned-arrow.js", window);
  }
  const ICON = n => el("img", { class: "my-ex-ico", alt: "", src: `chrome://browser/content/zen-components/site-icons/${n}.svg` });
  const BTN = n => el("img", { class: "my-ex-btn", alt: "", src: `chrome://browser/skin/zen-icons/${n}.svg` });
  const tab = (name, label, on) => el("div", { class: "my-ex-tab" + (on ? " on" : "") }, el("i", { class: "my-ex-tab-bg" }), ICON(name), el("span", { class: "my-ex-label", text: label }));
  const arrow = el("span", { class: "my-ex-arrow" });
  const win = el("div", { class: "my-ex-win" },
    el("div", { class: "my-ex-strip" },
      arrow,
      el("div", { class: "my-ex-gwrap" }, el("em", { class: "my-ex-chip", text: "Work" }), tab("youtube", "YouTube"), el("i", { class: "my-ex-gline" })),
      tab("google", "Google", true),
      el("span", { class: "my-ex-plus", text: "+" })),
    el("div", { class: "my-ex-nav" }, BTN("back"), BTN("forward"), BTN("reload"), el("span", { class: "my-ex-fill" }),
      el("div", { class: "my-ex-url" }, BTN("security"), el("span", { class: "my-ex-addr", text: "google.com" })),
      el("span", { class: "my-ex-fill" }), BTN("bookmark-hollow"), BTN("menu")),
    el("div", { class: "my-ex-page" }, el("i"), el("i"), el("i")));
  const stage = el("div", { class: "my-ex-stage" }, el("div", { class: "ba-scz-backdrop" }), myFrost(win), win);
  const P = TOPBAR_P;
  const paint = () => {
    const bw = browserWindow();
    const root = bw?.document.documentElement;
    const cs = root ? bw.getComputedStyle(root) : null;
    const v = n => cs?.getPropertyValue(n).trim() || "";
    const dark = browserDark(bw);
    // The colours, as the real bar draws them (CorePaint).
    const look = getPref(P + "tab-look", "chrome");
    const parts = paintNow(bw);
    win.toggleAttribute("dark", dark);
    win.toggleAttribute("glass", parts.glass > 0);
    win.dataset.look = look;
    win.dataset.tab = parts.tabStyle;
    win.dataset.group = getPref(P + "group-look", "chrome");
    win.dataset.url = getPref(P + "urlbar-look", "original");
    win.toggleAttribute("floating", getPref(P + "hide-toolbar", false));
    const width = getPref(P + "tab-width", 0);
    const height = getPref(P + "bar-height", 46);
    const vars = {
      frame: parts.window.css,
      text: parts.window.ink,
      sel: parts.tab.css,
      line: parts.tab.line ?? "transparent",
      "sel-text": parts.tab.ink,
      toolbar: parts.row.css,
      "bar-text": parts.row.ink,
      accent: v("--ba-ui-accent") || strongNow(),
      tint: v("--bt-tint"),
      "tab-w": `${Math.round(50 + (width || 240) * 0.27)}px`,
      gc: bw?.gZenUIManager.constructor.coreGroupColors(dark)[0],
      "nav-h": `${Math.round(height * 0.85)}px`,
      "pill-w": `${Math.round(40 + (getPref(P + "pill-width", 32) - 20) * (50 / 60))}%`,
      "pill-h": `${Math.round(getPref(P + "pill-height", 34) * 0.85)}px`,
      "pill-r": `${Math.round(getPref(P + "pill-radius", 12) * 0.85)}px`,
      "field-tint": parts.field.css,
      "pill-tint": `${Math.min(100, getPref(P + "pill-tint", 28) * parts.field.step)}%`,
    };
    for (const [name, value] of Object.entries(vars)) {
      win.style.setProperty(`--ex-${name}`, value);
    }
    const shape = [getPref("core.pinned-arrow.look", "chevron"), getPref("core.pinned-arrow.size", 12), getPref("core.pinned-arrow.weight", 20) / 10];
    if (arrow.dataset.shape != shape.join()) {
      arrow.dataset.shape = shape.join();
      arrow.replaceChildren(window.CorePinnedArrowSVG(...shape));
    }
  };
  watchWindow(paint);
  paint();
  return stage;
}
function myResetRow(prefs, text = "Puts every setting on this page back to how it came.") {
  return myRow({ icon: "arrow-rotate-anticlockwise.svg", title: "Reset this page", desc: text, control: myButton("Reset", () => resetPrefs(prefs), { quick: "Reset page" }) });
}

// ---- Appearance › Library ----------------------------------------------------
MY_PAGES["custom-library"] = () => {
  const P = "core.library.";
  const pct = v => v + "%";
  const px = v => v + " px";
  return myPage("Appearance", "Library", "The Library window: its size, corners and wallpaper.", [
    myPreview(buildLibraryPreview()),
    myGroup("Size and shape", [
      myRow({ icon: "arrows-expand.svg", title: "Width", desc: "Never wider than the window.", control: myPrefSlider(P + "width", 560, 1600, 1040, px) }),
      myRow({ icon: "arrows-expand.svg", title: "Height", desc: "Never taller than the window.", control: myPrefSlider(P + "height", 380, 1200, 640, px) }),
      myRow({ icon: "square-wand-sparkle.svg", title: "Corner roundness", desc: "From square to round corners.", control: myPrefSlider(P + "radius", 0, 36, 28, px) }),
      myRow({ icon: "move-cursor.svg", title: "Dim the browser behind", desc: "How dark the browser gets around the Library.", control: myPrefSlider(P + "dim", 0, 70, 24, pct) }),
    ]),
    myGroup("Try it", [
      myRow({ icon: "library.svg", title: "Open the Library", desc: "Shows your changes as you make them (⌥⇧L).",
        control: myButton("Open", () => Services.wm.getMostRecentWindow("navigator:browser")?.document.getElementById("cmd_zenToggleLibrary")?.doCommand(), { quick: "Open the Library", main: true }) }),
      myResetRow(["width", "height", "radius", "dim"].map(n => P + n)),
    ]),
  ]);
};

/**
 * A design kept as one object in one pref (Search Box, Menus). Every
 * control reads and writes the same object; the page redraws on any change.
 */
function myDesignKit({ read, write }) {
  let design = read();
  const syncs = [];
  let timer = 0;
  const kit = {
    get: () => design,
    syncAll: () => syncs.forEach(f => f()),
    set(key, value) {
      design = { ...design, [key]: value };
      kit.syncAll();
      clearTimeout(timer);
      timer = setTimeout(() => write(design), 80);
    },
    apply(next) {
      clearTimeout(timer);
      design = next;
      write(design);
      kit.syncAll();
    },
    reload() {
      const next = read();
      if (JSON.stringify(next) != JSON.stringify(design)) {
        design = next;
        kit.syncAll();
      }
    },
    on: f => (syncs.push(f), f()),
    /** Any control that redraws from its get() when told "my-sync". */
    follow(control) {
      kit.on(() => control.dispatchEvent(new CustomEvent("my-sync")));
      return control;
    },
    slider: (key, min, max, step, unit) => kit.follow(mySlider({ min, max, step, get: () => design[key], set: v => kit.set(key, v), format: v => `${v}${unit}` })),
    /** How much shows through: none of it is solid. */
    glass: () => kit.follow(mySlider({ min: 0, max: 70, get: () => 100 - design.opacity, set: v => kit.set("opacity", 100 - v), format: v => `${v}%` })),
    /** The finished look the design is now (`skip`: a value that may differ). */
    lookIn: (presets, defaults, skip) =>
      presets.find(p => Object.entries({ ...defaults, ...p.design }).every(([key, value]) => key == skip || design[key] == value))?.id ?? "Your own",
    toggle: key => {
      const t = myToggle({ get: () => design[key], set: v => kit.set(key, v) });
      kit.on(() => {
        t.classList.toggle("on", !!design[key]);
        t.setAttribute("aria-checked", String(!!design[key]));
      });
      return t;
    },
    seg: (key, options) => {
      const g = el("div", { class: "my-seg", role: "radiogroup" });
      for (const [value, label] of options) {
        const b = el("button", { type: "button", role: "radio", text: label });
        b.addEventListener("click", () => kit.set(key, value));
        g.append(b);
        kit.on(() => {
          b.toggleAttribute("on", String(design[key]) == String(value));
          b.setAttribute("aria-checked", String(String(design[key]) == String(value)));
        });
      }
      return g;
    },
    /** Ready colours as dots; the first may be "auto"/"space"; the last dot is your own. */
    dots: (key, values, labels = {}, looks = {}) => {
      const box = el("div", { class: "my-dots" });
      for (const v of values) {
        const d = el("button", { type: "button", class: "my-dot", title: labels[v] ?? v, "aria-label": labels[v] ?? v });
        if (looks[v]) {
          d.style.background = looks[v];
        } else {
          d.style.setProperty("--c", v);
        }
        d.addEventListener("click", () => kit.set(key, v));
        box.append(d);
        kit.on(() => d.toggleAttribute("selected", design[key] == v));
      }
      const own = el("button", { type: "button", class: "my-dot my-dot-custom", title: "Your colour", "aria-label": "Your colour" });
      own.addEventListener("click", e => {
        e.stopPropagation();
        openColorPicker(own, /^#[0-9a-f]{6}$/i.test(design[key]) ? design[key] : "#D8F594", hex => kit.set(key, hex));
      });
      box.append(own);
      kit.on(() => {
        const mine = /^#[0-9a-f]{6}$/i.test(design[key] ?? "") && !values.includes(design[key]);
        own.toggleAttribute("selected", mine);
        own.style.setProperty("--c", mine ? design[key] : "transparent");
      });
      return box;
    },
  };
  return kit;
}
function mySavedPresets({ pref, what, getDesign, apply }) {
  const read = () => {
    try {
      const list = JSON.parse(getPref(pref, "") || "[]");
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  };
  const save = myButton("Save as preset…", () => {
    const name = { value: `My ${what} ${read().length + 1}` };
    if (!Services.prompt.prompt(window, `Save ${what} design`, "Name this design:", name, null, {}) || !name.value.trim()) {
      return;
    }
    setPref(pref, JSON.stringify([...read(), { name: name.value.trim().slice(0, 24), design: { ...getDesign() } }]));
  }, { quick: "Save as preset…", main: true });
  const box = el("div", { class: "my-saved" }, save);
  const draw = () => {
    box.querySelectorAll(".my-chip").forEach(chip => chip.remove());
    box.prepend(
      ...read().map((item, i) => {
        const chip = el("span", { class: "my-chip" });
        const use = el("button", { type: "button", class: "my-chip-name", text: item.name, title: `Use ${item.name}` });
        use.addEventListener("click", () => apply(item.design));
        const x = el("button", { type: "button", class: "my-chip-x", title: `Remove ${item.name}`, "aria-label": `Remove ${item.name}` });
        x.addEventListener("click", () => {
          const list = read();
          list.splice(i, 1);
          setPref(pref, JSON.stringify(list));
        });
        chip.append(use, x);
        return chip;
      })
    );
  };
  draw();
  watchPref(pref, draw);
  return box;
}
/**
 * A page's settings in parts: their names on one line, the rows of one part
 * below it. The part you were on stays open. parts: [name, ...rows].
 */
const myOpenParts = {};
function myParts(page, parts) {
  const groups = parts.map(([name, ...rows]) => el("section", { class: "my-group", role: "tabpanel", "aria-label": name }, el("div", { class: "my-box" }, ...rows)));
  const names = parts.map(([name]) => el("button", { type: "button", role: "tab", "data-part": name, text: name }));
  const open = index => {
    const last = names.find(button => button.getAttribute("aria-selected") == "true");
    const from = last && [last.offsetLeft, last.offsetTop, last.offsetWidth];
    myOpenParts[page] = index;
    groups.forEach((group, i) => (group.hidden = i != index));
    names.forEach((button, i) => button.setAttribute("aria-selected", String(i == index)));
    const next = names[index];
    if (!last || last == next || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    // The line slides to the new name, and its settings come in from that side.
    const glide = { duration: 340, easing: "cubic-bezier(.2, .8, .2, 1)" };
    const [left, top, width] = from;
    next.animate([{ translate: `${left - next.offsetLeft}px ${top - next.offsetTop}px`, width: `${width}px` }, { translate: "0 0", width: `${next.offsetWidth}px` }], { ...glide, pseudoElement: "::after" });
    groups[index].animate([{ opacity: 0, translate: `${left < next.offsetLeft ? 28 : -28}px 0` }, {}], glide);
  };
  names.forEach((button, i) => button.addEventListener("click", () => open(i)));
  open(myOpenParts[page] ?? 0);
  return el("div", {}, el("div", { class: "my-parts", role: "tablist" }, ...names), ...groups);
}
/** Square preset cards; each has a small drawing. */
function myPresetCards(presets, { isOn, pick, draw }) {
  const grid = el("div", { class: "my-preset-grid" });
  const cards = presets.map(p => {
    const c = el("button", { type: "button", class: "my-preset" }, el("span", { class: "my-preset-pic" }, draw(p)), el("b", { text: p.label }));
    c.addEventListener("click", event => pick(p, event));
    grid.append(c);
    return [c, p];
  });
  grid.sync = () => cards.forEach(([c, p]) => {
    c.toggleAttribute("on", isOn(p));
    c.querySelector(".core-paint-pic")?.redraw();
  });
  return grid;
}

// ---- Appearance › Search Box -------------------------------------------------
MY_PAGES["custom-search"] = () => {
  const LOOK = "core.search.look";
  const look = () => getPref(LOOK, "custom");
  const kit = myDesignKit({
    // Arc's own look is where a design starts.
    read: () => {
      try {
        return { ...SEARCH_CUSTOM_DEFAULTS, ...(look() == "custom" && JSON.parse(getPref(SEARCH_CUSTOM_PREF, "") || "{}")) };
      } catch (e) {
        return { ...SEARCH_CUSTOM_DEFAULTS };
      }
    },
    write: d => {
      setPref(SEARCH_CUSTOM_PREF, JSON.stringify(d));
      setPref(LOOK, "custom");
    },
  });
  watchPref(SEARCH_CUSTOM_PREF, kit.reload);
  watchPref(LOOK, kit.reload);
  // The preview: the search with three results over a picture (same drawing
  // rules as the real search).
  const rows = ["YouTube", `${BRAND_NAME} — Settings`, "Pinterest"].map((name, i) =>
    el("div", { class: "ba-scz-row", selected: i == 0 ? "" : null }, el("span", { class: "ba-scz-fav" }), el("span", { class: "ba-scz-name", text: name }), el("span", { class: "ba-scz-switch", text: "Switch to Tab" }), el("span", { class: "ba-scz-arrow", text: "→" }))
  );
  const input = el("div", { class: "ba-scz-input" }, el("span", { class: "ba-scz-glass" }), el("span", { class: "ba-scz-ph", text: "Search or Enter URL…" }), el("span", { class: "ba-scz-cmd", text: "⌘" }));
  const results = el("div", { class: "ba-scz-results" }, ...rows);
  const box = el("div", { class: "ba-scz-box" }, input, results);
  // Glow has two glass pieces, the other looks one.
  const stage = el("div", { class: "ba-scz-stage" }, el("div", { class: "ba-scz-backdrop" }), myFrost(box, "box"), myFrost(input, "input"), myFrost(results, "results"), box);
  kit.on(() => {
    const d = kit.get();
    stage.toggleAttribute("glow", d.style == "glow");
    stage.toggleAttribute("glass", d.glass);
    stage.style.setProperty("--fam", SEARCH_FONTS[d.family] || SEARCH_FONTS.system);
    stage.style.setProperty("--r", `${d.radius}px`);
    stage.style.setProperty("--w", `${Math.round(d.width * 0.62)}px`);
    stage.style.setProperty("--row", `${Math.round(d.row * 0.8)}px`);
    stage.style.setProperty("--font", `${Math.round(d.font * 0.8)}px`);
    stage.style.setProperty("--title", `${(d.title * 0.85).toFixed(1)}px`);
    stage.style.setProperty("--alpha", String(d.opacity / 100));
    stage.style.setProperty("--blur", `${Math.round(d.blur * 0.6)}px`);
  });
  // The chosen row: the Master colour, your own, or the look's.
  const paintRow = () => {
    const skin = skinAccent();
    const own = !skin && PLACES.search.own();
    const looks = { arc: "rgb(37, 50, 168)" };
    const lookOwn = looks[look() == "custom" ? kit.get().style : look()] ?? "var(--core-strong)";
    stage.style.setProperty("--sel", own ? `oklch(from ${own} clamp(0.32, l, 0.78) c h)` : !skin && PLACES.search.follows() ? "var(--core-strong)" : lookOwn);
  };
  kit.on(paintRow);
  [LOOK, ...PLACES.search.prefs].forEach(pref => watchPref(pref, paintRow));
  const use = design => kit.apply({ ...SEARCH_CUSTOM_DEFAULTS, ...design });
  return myPage("Appearance", "Search Box", "The floating search: its shape, glass, colour and text.", [
    myPreview(stage, "my-pv-short", myRow({ icon: "save.svg", title: "Your presets", desc: "Save this design to use it again.", control: mySavedPresets({ pref: "core.search.custom-saved", what: "search", getDesign: kit.get, apply: use }) })),
    myParts("custom-search", [
      ["Shape",
        myRow({ icon: "search-glass.svg", title: "Look", desc: "A finished search to start from.",
          control: kit.follow(mySelect({
            options: SEARCH_CUSTOM_PRESETS.map(({ id, label }) => ({ value: id, label })),
            get: () => ({ arc: "arc", custom: kit.lookIn(SEARCH_CUSTOM_PRESETS, SEARCH_CUSTOM_DEFAULTS) })[look()],
            set: id => (id == "arc" ? setPref(LOOK, "arc") : use(SEARCH_CUSTOM_PRESETS.find(p => p.id == id).design)),
            watch: [LOOK],
          })) }),
        myRow({ icon: "arrows-expand.svg", title: "Width", desc: "How wide the search is.", control: kit.slider("width", 480, 960, 5, " px") }),
        myRow({ icon: "arrows-expand.svg", title: "Row height", desc: "The height of each row.", control: kit.slider("row", 30, 64, 1, " px") }),
        myRow({ icon: "square-wand-sparkle.svg", title: "Roundness", desc: "From square to round.", control: kit.slider("radius", 0, 32, 1, " px") }),
      ],
      ["Glass and colour",
        myRow({ icon: "sparkles.svg", title: "Glass", desc: "How much shows through.", control: kit.glass() }),
        myRow({ icon: "sparkles.svg", title: "Blur", desc: "How soft the page behind is.", control: kit.slider("blur", 0, 60, 1, " px") }),
        myRow({ icon: "palette.svg", title: "Chosen row", desc: "The Master colour, the look's own, or yours.",
          control: [myPlaceColor("search"), myButton("Master colour", () => PLACES.search.follow()), myButton("Look's own", () => setPref("core.search.row-color", ""))] }),
      ],
      ["Text",
        myRow({ icon: "text-title-case.svg", title: "Font", desc: "Only for the search.", control: kit.seg("family", [["system", "System"], ["rounded", "Rounded"], ["serif", "Serif"], ["mono", "Mono"], ["inter", "Inter"]]) }),
        myRow({ icon: "text-size.svg", title: "Text size", desc: "What you type.", control: kit.slider("font", 13, 26, 0.5, " px") }),
        myRow({ icon: "text-size.svg", title: "List text size", desc: "The names in the list.", control: kit.slider("title", 11, 19, 0.5, " px") }),
      ],
    ]),
  ]);
};

// ---- Appearance › Menus ------------------------------------------------------
MY_PAGES["custom-menus"] = () => {
  const STYLE = "core.menus.style";
  const kit = myDesignKit({
    read: readMenuDesign,
    write: d => {
      setPref(MENU_CUSTOM_PREF, JSON.stringify(d));
      setPref(STYLE, "custom");
    },
  });
  watchPref(MENU_CUSTOM_PREF, kit.reload);
  watchPref(STYLE, kit.reload);
  const item = (label, accel, extra = {}) => el("div", { class: "ba-mcz-item", ...extra }, el("span", { class: "ba-mcz-label", text: label }), el("span", { class: "ba-mcz-accel", text: accel }));
  const menu = el("div", { class: "ba-mcz-menu" }, item("Back", "⌘["), item("Reload", "⌘R"), el("div", { class: "ba-mcz-sep" }), item("Open Link in", "›", { hovered: "", sub: "" }), item("Save Page As…", "⌘S"), item("Select All", "⌘A"));
  const stage = el("div", { class: "ba-scz-stage ba-mcz-stage" }, el("div", { class: "ba-scz-backdrop" }), myFrost(menu), menu);
  kit.on(() => {
    const { vars, attrs } = menuDesignVars(kit.get());
    for (const [k, v] of Object.entries(vars)) {
      stage.style.setProperty(k, v);
    }
    for (const [k, v] of Object.entries(attrs)) {
      v === null ? stage.removeAttribute(k) : stage.setAttribute(k, v);
    }
  });
  const halves = "conic-gradient(#ffffff 0 50%, #26262a 0)";
  return myPage("Appearance", "Menus", "The right-click menus: shape, colours and text.", [
    myPreview(stage, "my-pv-short", myRow({ icon: "save.svg", title: "Your presets", desc: "Save this design to use it again.", control: mySavedPresets({ pref: "core.menus.custom-saved", what: "menu", getDesign: kit.get, apply: d => kit.apply(fixMenuDesign(d)) }) })),
    myParts("custom-menus", [
      ["Shape",
        myRow({ icon: "menu.svg", title: "Look", desc: "A finished menu to start from.",
          control: kit.follow(mySelect({
            options: MENU_PRESETS.map(({ id, label }) => ({ value: id, label })),
            get: () => (getPref(STYLE, "default") == "default" ? "default" : kit.lookIn(MENU_PRESETS, MENU_DESIGN_DEFAULTS, "hover")),
            // The highlight has a colour of its own: a look leaves it.
            set: id => (id == "default" ? setPref(STYLE, "default") : kit.apply(fixMenuDesign({ ...MENU_PRESETS.find(p => p.id == id).design, hover: kit.get().hover }))),
            watch: [STYLE],
          })) }),
        myRow({ icon: "text-size.svg", title: "Row height", desc: "The height of each row.", control: kit.slider("row", 20, 44, 1, " px") }),
        myRow({ icon: "square-wand-sparkle.svg", title: "Roundness", desc: "From square to round.", control: kit.slider("radius", 0, 24, 1, " px") }),
        myRow({ icon: "arrows-expand.svg", title: "Inner spacing", desc: "Room around the rows.", control: kit.slider("pad", 0, 14, 1, " px") }),
        myRow({ icon: "arrows-expand.svg", title: "Width", desc: "The narrowest a menu gets.", control: kit.slider("width", 140, 340, 5, " px") }),
        myRow({ icon: "sparkles.svg", title: "Opening", desc: "How a menu appears.", control: kit.seg("anim", [["none", "At once"], ["fade", "Fade"], ["pop", "Pop"]]) }),
      ],
      ["Background",
        myRow({ icon: "palette.svg", title: "Menu colour", desc: "The first dot follows light and dark.", control: kit.dots("bg", ["auto", "#ffffff", "#f2f0ea", "#1b1b22", "#101828", "#2a1240"], { auto: "Follows light and dark" }, { auto: halves }) }),
        myRow({ icon: "palette.svg", title: "Glass", desc: "How much shows through.", control: kit.glass() }),
        myRow({ icon: "moon-stars.svg", title: "Shadow", desc: "From none to deep.", control: kit.slider("shadow", 0, 80, 1, "%") }),
        myRow({ icon: "sparkles.svg", title: "Blur", desc: "Softens what is behind.", control: kit.toggle("glass") }),
        myRow({ icon: "square-wand-sparkle.svg", title: "Border", desc: "A thin line round the menu.", control: kit.toggle("border") }),
        myRow({ icon: "menu.svg", title: "Separators", desc: "Lines between groups of rows.", control: kit.toggle("separators") }),
      ],
      ["Text",
        myRow({ icon: "text-size.svg", title: "Text size", desc: "The size of the names.", control: kit.slider("font", 11, 17, 0.5, " px") }),
        myRow({ icon: "text-title-case.svg", title: "Weight", desc: "From light to bold.", control: kit.seg("weight", [[300, "Light"], [400, "Regular"], [500, "Medium"], [600, "Bold"]]) }),
        myRow({ icon: "palette.svg", title: "Text colour", desc: "The first dot follows light and dark.", control: kit.dots("ink", ["auto", "#1c1c20", "#f4f4f7", "#c7d2fe", "#fde68a"], { auto: "Follows light and dark" }, { auto: halves }) }),
        myRow({ icon: "text-size.svg", title: "Shortcuts", desc: "Show the keys on the right.", control: kit.toggle("accel") }),
      ],
      ["Highlight",
        myRow({ icon: "palette.svg", title: "Highlight colour", desc: "The first dot is the Master colour.", control: kit.dots("hover", ["auto", "#0a84ff", "#6b5cff", "#e5484d", "#f97316", "#22a06b", "#8e8e93"], { auto: "Master colour" }, { auto: "var(--core-strong)" }) }),
        myRow({ icon: "sparkles.svg", title: "Effect", desc: "How the row under the mouse is drawn.", control: kit.seg("effect", [["fill", "Fill"], ["tint", "Soft tint"], ["outline", "Outline"], ["slide", "Slide"]]) }),
        myRow({ icon: "square-wand-sparkle.svg", title: "Row roundness", desc: "The corners of that row.", control: kit.slider("hoverRadius", 0, 14, 1, " px") }),
      ],
    ]),
  ]);
};

// ---- Appearance › Tabs -------------------------------------------------------
// One page, two layouts. Tabs on top: one short list. Vertical tabs: the tab
// look, its size and shape, pinned tiles and your own design (Studio). It
// redraws when you switch.
/** Cards that set one pref; each has a picture. */
function myPrefCards(pref, fallback, items) {
  const grid = myPresetCards(items.map(([value, label, pic]) => ({ value, label, pic })), {
    isOn: p => String(getPref(pref, fallback)) == String(p.value),
    pick: p => setPref(pref, p.value),
    draw: p => p.pic,
  });
  grid.sync();
  watchPref(pref, grid.sync);
  return grid;
}
/** A block of cards or drawings; its name shows in the look that names every row. */
function myBlock(name, ...nodes) {
  return el("div", { class: "my-row my-row-block", "data-name": name }, ...nodes);
}

/**
 * 9.24 recording (17 Dec 2026): a part of a page that a skin draws itself
 * (a group, or one block of cards). While a skin is on it fades, can't be
 * used, and its group's title says so. It follows the skin live.
 */
function mySkinOff(node) {
  const part = node.classList.contains("my-group") ? node.querySelector(".my-box") : node;
  const sync = () => {
    const on = !!getPref("core.skin", "");
    part.toggleAttribute("my-skin-off", on);
    part.inert = on;
  };
  sync();
  watchPref("core.skin", sync);
  return node;
}

function myTabLookTop() {
  const P = TOPBAR_P, A = "core.pinned-arrow.";
  const LOOK = P + "tab-look", WIDTH = P + "tab-width", SPEED = P + "tab-speed";
  const GROUP = P + "group-look", SET = P + "group-colors", SET_OWN = P + "custom-colors";
  const px = v => v + " px";
  const autoWidth = () => !getPref(WIDTH, 0);
  const widthAuto = myButton("Auto", () => setPref(WIDTH, 0));
  const syncAuto = () => widthAuto.toggleAttribute("on", autoWidth());
  syncAuto();
  watchPref(WIDTH, syncAuto);
  const preview = myPreview(myExampleWindow(), "my-pv-short");
  const parts = myParts("custom-tabs", [
    ["Shape",
      mySkinOff(myRow({ icon: "tab.svg", title: "Tab look", desc: "The shape of your tabs.", control: myPrefSelect(LOOK, TAB_LOOKS, "chrome") })),
      myRow({ icon: "arrows-expand.svg", title: "Tab width", desc: () => (autoWidth() ? "Auto: as wide as the row allows." : "Every tab is this wide."), watch: [WIDTH], control: [mySlider({ min: 60, max: 320, step: 4, get: () => getPref(WIDTH, 0) || 180, set: v => setPref(WIDTH, v), format: px, watch: [WIDTH] }), widthAuto] }),
      myRow({ icon: "sparkles.svg", title: "Speed", desc: "How fast tabs open and close.", control: SettingsKit.myPrefSeg(SPEED, [["fast", "Fast"], ["normal", "Normal"], ["relaxed", "Relaxed"]], "normal") }),
      myResetRow([LOOK, WIDTH, SPEED, ...PAINT_PREFS, GROUP, SET, SET_OWN, A + "seat", A + "look", A + "size", A + "weight"]),
    ],
    ["Colour", ...myPaintRows()],
    ["Groups",
      myRow({ icon: "folder.svg", title: "Group look", desc: "The label of a tab group.", control: myPrefSelect(GROUP, GROUP_LOOKS, "chrome") }),
      myRow({ icon: "palette.svg", title: "Group colours", desc: "For groups without a colour of their own.", control: myGroupSets(SET, SET_OWN) }),
      myRow({ icon: "eyedropper.svg", title: "Your colours", desc: "Click to change one, right-click to remove it.", control: myOwnColours(SET, SET_OWN) }),
    ],
    ["Arrow",
      myRow({ icon: "tab.svg", title: "Current Essential", desc: "How the Essential or pinned tab you are on looks in the row.", control: mySeatCards(A + "seat") }),
      ...[
        myRow({ icon: "move-cursor.svg", title: "Arrow shape", desc: "It shows and hides your Essentials.", control: SettingsKit.myPrefSeg(A + "look", window.CorePinnedArrowLooks, "chevron") }),
        myRow({ icon: "arrows-expand.svg", title: "Arrow size", desc: "How big the arrow is.", control: myPrefSlider(A + "size", 8, 20, 12, px) }),
        myRow({ icon: "edit-theme.svg", title: "Arrow thickness", desc: "From thin to bold.", control: myPrefSlider(A + "weight", 10, 35, 20, v => (v / 10).toFixed(1)) }),
      ].map(mySkinOff),
    ],
  ]);
  return [preview, parts];
}

/** The looks of the Essential you are on, each drawn in a small piece of the row. */
function mySeatCards(pref) {
  const icon = name => `chrome://browser/content/zen-components/site-icons/${name}.svg`;
  const tabs = [["pinterest", "Pinterest"], ["youtube", "YouTube"], ["google", "Google"]].map(([id, name]) => ({ icon: icon(id), name, on: id == "youtube" }));
  const pics = [];
  const cards = myPresetCards(window.CorePinnedSeatLooks.map(([id, label]) => ({ id, label })), {
    isOn: ({ id }) => getPref(pref, "tab") == id,
    pick: ({ id }) => setPref(pref, id),
    draw: ({ id }) => {
      const seat = el("span", { class: "core-seat" });
      const pic = el("span", { class: "my-seat-pic" }, seat);
      pics.push(() => window.CorePinnedSeat(seat, { look: id, joined: getPref(TAB_LOOK, "chrome") == "chrome", tabs, arrow: window.CorePinnedArrowSVG("chevron", 11, 1.8) }));
      return pic;
    },
  });
  cards.classList.add("my-sets", "my-seats");
  const paint = () => {
    const win = browserWindow();
    if (!win) {
      return;
    }
    const { window: frame, tab, row } = paintNow(win);
    const accent = win.getComputedStyle(win.document.documentElement);
    const vars = { "--seat-frame": frame.css, "--seat-text": frame.ink, "--seat-fill": tab.css, "--seat-ink": tab.ink, "--seat-row": row.css,
      "--ba-ui-accent": accent.getPropertyValue("--ba-ui-accent"), "--core-strong-ink": accent.getPropertyValue("--core-strong-ink"),
      "--seat-edge": accent.getPropertyValue("--bt-tab-edge"), "--seat-r": accent.getPropertyValue("--seat-r"), "--seat-corner": accent.getPropertyValue("--seat-corner"),
      "--seat-l": accent.getPropertyValue("--seat-l"), "--seat-bar": accent.getPropertyValue("--seat-bar") };
    for (const [name, value] of Object.entries(vars)) {
      cards.style.setProperty(name, value);
    }
    pics.forEach(draw => draw());
    cards.sync();
  };
  watchWindow(paint);
  paint();
  return cards;
}

/** Tabs > Colour: the style, its themes, and a colour of your own for each part (CorePaint). */
function myPaintRows() {
  const mark = (button, on, name) => {
    button.toggleAttribute(name, on);
    button.setAttribute("aria-checked", String(on));
  };
  const styles = PAINT_STYLES.map(style => [style, el("button", { type: "button", role: "radio", text: style.label, onclick: () => setPaintStyle(browserWindow(), style) })]);
  const sets = PAINT_STYLES.map(({ themes }) => myPresetCards(themes, {
    isOn: theme => isPaintTheme(paintNow(browserWindow()), theme),
    pick: (theme, event) => {
      const win = browserWindow();
      if (!theme.own) {
        setPaintTheme(win, theme);
        return;
      }
      event.stopPropagation();
      openColorPicker(event.currentTarget, paintNow(win).seed || "#2f6fe0", hex => setOwnTheme(win, hex));
    },
    draw: theme => paintPicture(document, browserWindow(), theme),
  }));
  sets.forEach(set => set.classList.add("my-sets", "my-paint-themes"));

  const colours = PARTS.map(part => {
    const { id } = part;
    const pick = hex => setPartColour(browserWindow(), id, hex);
    const none = el("button", { type: "button", role: "radio", class: "my-paint-none", text: "Automatic", onclick: () => pick("") });
    const dots = PAINT_COLOURS.map(({ value, label }) => {
      const dot = el("button", { type: "button", role: "radio", class: "my-dot", title: label, "aria-label": label, onclick: () => pick(value) });
      dot.style.setProperty("--c", value);
      return [value, dot];
    });
    const own = el("button", { type: "button", role: "radio", class: "my-dot my-dot-custom", title: "Any colour", "aria-label": "Any colour", onclick: event => {
      event.stopPropagation();
      openColorPicker(own, paintNow(browserWindow())[id].hex, pick);
    } });
    const words = () => wordsOf(part, paintNow(browserWindow()));
    const row = myRow({ icon: "palette.svg", title: () => words().label, desc: () => words().desc, watch: ["core.theme.style", TAB_LOOK, ...PAINT_PREFS], control: el("div", { class: "my-dots my-paint-dots", role: "radiogroup" }, none, ...dots.map(([, dot]) => dot), own) });
    const show = colour => {
      mark(none, !colour, "selected");
      dots.forEach(([value, dot]) => mark(dot, value == colour, "selected"));
      const ready = !colour || dots.some(([value]) => value == colour);
      mark(own, !ready, "selected");
      own.style.setProperty("--c", ready ? "transparent" : colour);
    };
    return { id, row, show };
  });
  const tabStyles = TAB_STYLES.map(({ value, label }) => [value, el("button", { type: "button", role: "radio", text: label, onclick: () => setTabStyle(browserWindow(), value) })]);
  const slider = mySlider({
    min: 10, max: 100, format: v => v + "%",
    get: () => paintNow(browserWindow()).glass,
    set: setSeeThrough,
  });

  const sync = () => {
    const win = browserWindow();
    if (!win) {
      return;
    }
    const paint = paintNow(win);
    const style = styleOf(paint);
    styles.forEach(([item, button]) => mark(button, item == style, "on"));
    sets.forEach((set, i) => {
      set.hidden = PAINT_STYLES[i] != style;
      set.sync();
    });
    tabStyles.forEach(([value, button]) => mark(button, value == paint.tabStyle, "on"));
    colours.forEach(({ id, show }) => show(paint[id].own));
    slider.dispatchEvent(new Event("my-sync"));
  };
  sync();
  [...PAINT_PREFS, TAB_LOOK].forEach(pref => watchPref(pref, sync));
  // Every repaint of a space, in any window.
  Services.obs.addObserver(sync, "core-space-colors");
  paneCleanups.push(() => Services.obs.removeObserver(sync, "core-space-colors"));
  return [
    myRow({ icon: "square-wand-sparkle.svg", title: "Style", desc: "See-through, or one solid colour.", control: [
      el("div", { class: "my-seg", role: "radiogroup" }, ...styles.map(([, button]) => button)),
      myButton("Back to original", () => setPaintTheme(browserWindow(), ORIGINAL)),
    ] }),
    myRow({ icon: "sparkles.svg", title: "Themes", desc: "Ready to use. Click one.", control: sets }),
    colours[0].row,
    myRow({ icon: "tab.svg", title: "Tab style", desc: "Your open tab: a colour, glass or an outline.", when: () => !paintNow(browserWindow()).joined, watch: [TAB_LOOK],
      control: el("div", { class: "my-seg", role: "radiogroup" }, ...tabStyles.map(([, button]) => button)) }),
    colours[1].row,
    myRow({ icon: "moon-stars.svg", title: "See-through", desc: "How much shows through the glass.", when: () => paintNow(browserWindow()).glass > 0, watch: ["core.theme.style"], control: slider }),
  ].map(mySkinOff);
}

/** Your own set of group colours. */
function myReadColours(pref) {
  try {
    const list = JSON.parse(getPref(pref, "[]"));
    return Array.isArray(list) ? list.filter(c => /^#[0-9a-f]{6}$/i.test(c)) : [];
  } catch (e) {
    return [];
  }
}
/** The colour sets for tab groups: the ready ones and yours. */
function myGroupSets(pref, ownPref) {
  const sets = Object.entries(browserWindow()?.gZenUIManager.constructor.CORE_GROUP_SETS ?? {});
  const items = [
    ...sets.map(([id, { label, colors }]) => ({ id, label, colors: () => colors })),
    { id: "custom", label: "Your colours", colors: () => myReadColours(ownPref), watch: ownPref },
  ];
  const cards = myPresetCards(items, {
    isOn: item => getPref(pref, "chrome") == item.id,
    pick: item => setPref(pref, item.id),
    draw: item => {
      const pic = el("span", { class: "my-set-dots" });
      const paint = () => pic.replaceChildren(...item.colors().slice(0, 5).map(c => el("i", { style: `background: ${c}` })));
      paint();
      if (item.watch) {
        watchPref(item.watch, paint);
      }
      return pic;
    },
  });
  cards.classList.add("my-sets");
  cards.sync();
  watchPref(pref, cards.sync);
  return cards;
}
/** The dots of your own set; changing one uses the set. */
function myOwnColours(pref, ownPref) {
  const box = el("div", { class: "my-dots" });
  const save = list => setPref(ownPref, JSON.stringify(list));
  const pick = (dot, index, from) => event => {
    event.stopPropagation();
    setPref(pref, "custom");
    openColorPicker(dot, from, hex => {
      const list = myReadColours(ownPref);
      list[index] = hex;
      save(list);
    });
  };
  const draw = () => {
    const list = myReadColours(ownPref);
    box.replaceChildren(...list.map((colour, i) => {
      const dot = el("button", { type: "button", class: "my-dot", title: "Change (right-click to remove)", "aria-label": `Colour ${i + 1}` });
      dot.style.setProperty("--c", colour);
      dot.addEventListener("click", pick(dot, i, colour));
      dot.addEventListener("contextmenu", event => {
        event.preventDefault();
        save(list.toSpliced(i, 1));
      });
      return dot;
    }));
    if (list.length < 9) {
      const add = el("button", { type: "button", class: "my-dot my-dot-custom", title: "Add a colour", "aria-label": "Add a colour" });
      add.addEventListener("click", pick(add, list.length, "#8ab4f8"));
      box.append(add);
    }
  };
  draw();
  watchPref(ownPref, draw);
  return box;
}

// ---- Appearance › Top Bar ----------------------------------------------------
MY_PAGES["topbar-all"] = () => {
  const P = TOPBAR_P;
  const LOOK = P + "urlbar-look", FLOATING = P + "hide-toolbar", HEIGHT = P + "bar-height";
  const FIELD_W = P + "pill-width", FIELD_H = P + "pill-height", FIELD_R = P + "pill-radius", FIELD_T = P + "pill-tint";
  const px = v => v + " px", pct = v => v + "%";
  const look = () => getPref(LOOK, "original");
  return myPage("Appearance", "Top Bar", "The address row: its place, its field and its buttons.", [
    myPreview(myExampleWindow(), "my-pv-short"),
    myParts("topbar-all", [
      ["Row",
        myRow({ icon: "move-cursor.svg", title: "Place", desc: "Under the tabs, or floating.", control: SettingsKit.myPrefSeg(FLOATING, [[false, "Fixed"], [true, "Floating"]], false) }),
        myRow({ icon: "arrows-expand.svg", title: "Row height", desc: "How tall the row is.", control: myPrefSlider(HEIGHT, 36, 60, 46, px) }),
        myResetRow([LOOK, FLOATING, HEIGHT, FIELD_W, FIELD_H, FIELD_R, FIELD_T, P + "toolbar-layout"]),
      ],
      ["Address field",
        myRow({ icon: "search-glass.svg", title: "Look", desc: "The field with the address.", control: myPrefSelect(LOOK, ADDRESS_LOOKS, "original") }),
        myRow({ icon: "arrows-expand.svg", title: "Width", desc: "How wide the field is.", control: myPrefSlider(FIELD_W, 20, 80, 32, pct) }),
        myRow({ icon: "text-size.svg", title: "Height", desc: "How tall the field is.", control: myPrefSlider(FIELD_H, 24, 42, 34, px) }),
        myRow({ icon: "edit-theme.svg", title: "Roundness", desc: "From square to round.", lock: () => (look() == "minimal" ? "Minimal has no corners." : ""), watch: [LOOK], control: myPrefSlider(FIELD_R, 0, 21, 12, px) }),
        myRow({ icon: "moon-stars.svg", title: "Darkness", desc: "How dark the field is.", lock: () => (look() == "original" ? "" : "For the Original look."), watch: [LOOK], control: myPrefSlider(FIELD_T, 0, 60, 28, pct) }),
      ],
      ["Buttons",
        el("p", { class: "my-note", text: "Slide a button to move it. Left of the middle sits before the address, right of it after." }),
        buildToolbarLayoutSettings(),
      ],
    ]),
  ]);
};

/** Colour dots; the chosen one has a ring. "Your colour" opens a picker. */
function myDots(pref, colors) {
  const box = el("div", { class: "my-dots", role: "radiogroup" });
  const custom = el("button", { type: "button", class: "my-dot my-dot-custom", title: "Your colour", "aria-label": "Your colour" });
  const sync = () => {
    const cur = getPref(pref, "auto");
    const preset = colors.some(([v]) => v == cur);
    for (const d of box.children) {
      d.toggleAttribute("selected", d == custom ? !preset : d.dataset.value == cur);
    }
    custom.style.setProperty("--c", preset ? "transparent" : cur);
  };
  for (const [value, label] of colors) {
    const d = el("button", { type: "button", class: "my-dot" + (value == "auto" ? " my-dot-auto" : ""), "data-value": value, title: label, "aria-label": label });
    if (value != "auto") {
      d.style.setProperty("--c", value);
    }
    d.addEventListener("click", e => {
      e.stopPropagation();
      setPref(pref, value);
    });
    box.append(d);
  }
  custom.addEventListener("click", e => {
    e.stopPropagation();
    const cur = getPref(pref, "auto");
    openColorPicker(custom, /^#/.test(cur) ? cur : "#D8F594", hex => setPref(pref, hex));
  });
  box.append(custom);
  sync();
  watchPref(pref, sync);
  return box;
}

function myTabLookSide() {
  const studio = window.CoreTabStudio;
  const LOOK = "core.tabs.look";
  // Preview: three tabs in the chosen look (same drawing rules as the sidebar).
  const side = el("div", { class: "ba-tl-side" });
  ["YouTube", "Google", "Pinterest"].forEach((label, i) => {
    side.append(el("div", { class: "ba-studio-tab ba-tl-tab", selected: i == 1 ? "" : null }, el("div", { class: "tab-background" }),
      el("div", { class: "ba-studio-tab-content" }, el("img", { class: "tab-icon-image", alt: "", src: `chrome://browser/content/zen-components/site-icons/${label.toLowerCase()}.svg` }), el("span", { class: "tab-label", text: label }))));
  });
  const preview = el("div", { class: "ba-tl-preview" }, el("div", { class: "ba-scz-backdrop" }), side);
  const paint = () => {
    const look = getPref(LOOK, "default");
    const h = getPref("core.tabs.height", 0), g = getPref("core.tabs.gap", -1), r = getPref("core.tabs.radius", -1), w = getPref("core.tabs.whiteness", -1);
    const compact = getPref("core.tabs.size", "default") == "compact", spacing = getPref("core.tabs.spacing", "normal");
    preview.dataset.look = look;
    preview.style.setProperty("--h", `${h >= 20 ? h : look == "arc" ? 36 : compact ? 28 : 32}px`);
    preview.style.setProperty("--gap", `${g >= 0 ? g : look == "arc" ? 5 : spacing == "tight" ? 2 : spacing == "airy" ? 8 : 4}px`);
    preview.style.setProperty("--rad", `${r >= 0 ? r : look == "arc" || compact ? 8 : look == "dia" ? 9 : 10}px`);
    // The Studio preview reads the same Roundness as the real tab.
    if (r >= 0) {
      preview.style.setProperty("--ba-tab-radius", `${r}px`);
    } else {
      preview.style.removeProperty("--ba-tab-radius");
    }
    preview.style.setProperty("--white", String((w >= 0 ? w : look == "arc" ? 9 : look == "dia" ? 12 : 13) / 100));
    preview.style.setProperty("--acc", getPref("core.tabs.accent-color", "") || "#2f6bff");
    const cham = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(getPref("core.tabs.chameleon-color", "auto"));
    preview.style.setProperty("--tint", cham ? cham.slice(1).map(x => parseInt(x, 16)).join(", ") : "66, 133, 244");
    side.id = look == "studio" ? "ba-studio-preview" : "";
    if (look == "studio" && studio) {
      studio.apply(side, studio.read());
    }
  };
  paint();
  [LOOK, "core.tabs.height", "core.tabs.gap", "core.tabs.radius", "core.tabs.whiteness", "core.tabs.accent-color", "core.tabs.size", "core.tabs.spacing", "core.tabs.studio", "core.tabs.chameleon-color"].forEach(x => watchPref(x, paint));

  // Size, spacing, roundness, whiteness: a slider and Automatic (the look's own).
  const METRIC = {
    height: { pref: "core.tabs.height", auto: 0, min: 24, max: 48, unit: " px", title: "Tab size", desc: "How tall each tab is." },
    gap: { pref: "core.tabs.gap", auto: -1, min: 0, max: 14, unit: " px", title: "Tab spacing", desc: "Room between tabs." },
    radius: { pref: "core.tabs.radius", auto: -1, min: 0, max: 18, unit: " px", title: "Roundness", desc: "How round each tab is." },
    white: { pref: "core.tabs.whiteness", auto: -1, min: 0, max: 40, unit: "%", title: "Tab whiteness", desc: "How white the tab you are on is." },
  };
  const own = kind => {
    const look = getPref(LOOK, "default"), compact = getPref("core.tabs.size", "default") == "compact";
    if (kind == "height") return look == "arc" ? 36 : compact ? 28 : 32;
    if (kind == "white") return look == "arc" ? 9 : look == "dia" ? 12 : 13;
    if (kind == "radius") return look == "studio" ? studio.read().radius : look == "arc" || compact ? 8 : look == "dia" ? 9 : 10;
    if (look == "arc") return 5;
    const sp = getPref("core.tabs.spacing", "normal");
    return sp == "tight" ? 2 : sp == "airy" ? 8 : 4;
  };
  const metric = (kind, icon, when) => {
    const M = METRIC[kind];
    const isAuto = () => (kind == "height" ? getPref(M.pref, M.auto) < 20 : getPref(M.pref, M.auto) < 0);
    const watch = [M.pref, LOOK, "core.tabs.size", "core.tabs.spacing"];
    const slider = mySlider({ min: M.min, max: M.max, get: () => (isAuto() ? own(kind) : getPref(M.pref, M.auto)), set: v => {
      setPref(M.pref, v);
      if (kind == "height") setPref("core.tabs.size", "default");
      if (kind == "gap") setPref("core.tabs.spacing", "normal");
    }, format: v => v + M.unit, watch });
    const auto = myButton("Auto", () => setPref(M.pref, M.auto));
    const syncAuto = () => auto.toggleAttribute("on", isAuto());
    syncAuto();
    watch.forEach(x => watchPref(x, syncAuto));
    return myRow({ icon, title: M.title, desc: () => (isAuto() ? `${M.desc} Auto: the look's own (${own(kind)}${M.unit}).` : M.desc), when, watch: [...watch, LOOK], control: [slider, auto] });
  };

  // Your own design (Studio): every value in one saved object.
  const kit = myDesignKit({
    read: () => studio.read(),
    write: d => {
      studio.write(d);
      if (getPref(LOOK, "default") != "studio") {
        setPref(LOOK, "studio");
      }
    },
  });
  watchPref("core.tabs.studio", () => kit.reload());
  const kColor = (key, auto) => {
    const sw = el("button", { type: "button", class: "my-swatch", title: "Pick a colour", "aria-label": "Pick a colour" });
    let last = "#ffffff";
    sw.addEventListener("click", e => {
      e.stopPropagation();
      openColorPicker(sw, kit.get()[key] == "auto" ? last : kit.get()[key], hex => {
        const strength = { stroke: "strokeOpacity", shadow: "shadowOpacity" }[key];
        if (strength && !kit.get()[strength]) {
          kit.set(strength, key == "stroke" ? 100 : 40);
        }
        kit.set(key, hex);
      });
    });
    const out = [sw];
    let autoBtn;
    if (auto) {
      autoBtn = myButton("Auto", () => kit.set(key, kit.get()[key] == "auto" ? last : "auto"));
      out.unshift(autoBtn);
    }
    kit.on(() => {
      const v = kit.get()[key];
      if (v != "auto") last = v;
      sw.style.setProperty("--c", v == "auto" ? "transparent" : v);
      sw.toggleAttribute("auto", v == "auto");
      autoBtn?.toggleAttribute("on", v == "auto");
    });
    return out;
  };
  const kSelect = (key, options, search) => kit.follow(mySelect({ options, search, get: () => kit.get()[key], set: v => kit.set(key, v) }));
  const fontOptions = [{ value: "", label: "Same as browser" }, ...FONT_STYLES.slice(1).map(f => ({ value: f.ui, label: f.label }))];
  installedFonts().then(names => {
    fontOptions.push(...names.map(name => ({ value: `"${name}", system-ui, sans-serif`, label: name })));
    kit.syncAll();
  });
  const studioCards = myPresetCards(studio.PRESETS, {
    isOn: p => getPref(LOOK, "default") == "studio" && Object.entries({ ...studio.DEFAULTS, ...p.design }).every(([k, v]) => kit.get()[k] == v),
    pick: p => {
      kit.apply({ ...studio.DEFAULTS, ...p.design });
      setPref(LOOK, "studio");
    },
    draw: p => {
      const d = { ...studio.DEFAULTS, ...p.design };
      const pill = el("span", { class: "my-mini-tab" });
      pill.style.setProperty("--fill", d.fill == "auto" ? "rgba(255,255,255,.85)" : d.fill);
      pill.style.setProperty("--r", `${Math.min(d.radius, 12)}px`);
      pill.style.setProperty("--stroke", d.strokeOpacity ? d.stroke : "transparent");
      return pill;
    },
  });
  kit.on(studioCards.sync);
  watchPref(LOOK, studioCards.sync);
  const isStudioLook = () => getPref(LOOK, "default") == "studio";
  const studioWhen = { when: isStudioLook, watch: [LOOK] };
  const second = () => !!kit.get().gradient;
  const gradRow = (title, desc, control) => {
    const r = myRow({ icon: "palette.svg", title, desc, control });
    kit.on(() => (r.hidden = !second()));
    return r;
  };

  return [
    myPreview(preview),
    myGroup("Tab look", [
      myBlock("Look", myPrefCards(LOOK, "default", [["default", BRAND_NAME], ["accent", "Halo"], ["solid", "Ink"], ["icon", "Chameleon"], ["dia", "Glass"], ["arc", "Arc"], ["studio", "Your own"]].map(([v, l]) => {
        const pic = el("span", { class: "my-look-pic", "data-look": v }, el("i"), el("i", { class: "on" }), el("i"));
        return [v, l, pic];
      }))),
      myRow({ icon: "palette.svg", title: "Accent colour", desc: "The colour of the tab you are on. Automatic: the Master colour.", when: () => ["accent", "solid"].includes(getPref(LOOK, "default")), watch: [LOOK], control: myDots("core.tabs.accent-color", NEWTAB_ACCENTS) }),
      myRow({ icon: "palette.svg", title: "Colour", desc: "Automatic: each tab takes its site icon's colour.", when: () => getPref(LOOK, "default") == "icon", watch: [LOOK], control: myDots("core.tabs.chameleon-color", NEWTAB_ACCENTS) }),
    ]),
    myGroup("Size and shape", [
      metric("height", "text-size.svg"),
      metric("gap", "arrows-expand.svg"),
      metric("radius", "square-wand-sparkle.svg"),
      metric("white", "lightbulb.svg", () => ["default", "dia", "arc"].includes(getPref(LOOK, "default"))),
      myRow({ icon: "window.svg", title: "Pinned tiles", desc: "The shape of the tiles at the top of the sidebar.", control: myPrefSelect("core.essentials.shape", [{ value: "rounded", label: "Rounded" }, { value: "sharp", label: "Sharp" }, { value: "circle", label: "Circle" }], "rounded") }),
    ]),
    myGroup("Your own design", [
      myBlock("Design", studioCards),
      myRow({ icon: "save.svg", title: "Your presets", desc: "Save this design to use it again.", control: mySavedPresets({ pref: "core.tabs.studio-saved", what: "tab", getDesign: kit.get, apply: d => { kit.apply({ ...studio.DEFAULTS, ...d }); setPref(LOOK, "studio"); } }) }),
    ]),
    myGroup("Fill", [
      myRow({ icon: "palette.svg", title: "Colour", desc: `Auto: ${BRAND_NAME}'s own soft pill.`, control: kColor("fill", true) }),
      myRow({ icon: "sparkles.svg", title: "Opacity", desc: "Lower is more see-through.", control: kit.slider("fillOpacity", 0, 100, 1, "%") }),
      myRow({ icon: "palette.svg", title: "Gradient", desc: "Blend into a second colour.", control: kit.toggle("gradient") }),
      gradRow("Second colour", "Where the gradient ends.", kColor("fill2")),
      gradRow("Gradient angle", "Its direction.", kit.slider("angle", 0, 360, 5, "°")),
      myRow({ icon: "sparkles.svg", title: "Glass blur", desc: "Blurs what is behind the tab.", control: kit.slider("blur", 0, 30, 1, " px") }),
    ], studioWhen),
    myGroup("Stroke", [
      myRow({ icon: "palette.svg", title: "Colour", desc: "The line round the tab.", control: kColor("stroke") }),
      myRow({ icon: "sparkles.svg", title: "Opacity", desc: "0 hides the line.", control: kit.slider("strokeOpacity", 0, 100, 1, "%") }),
      myRow({ icon: "edit-theme.svg", title: "Width", desc: "How thick the line is.", control: kit.slider("strokeWidth", 0.5, 4, 0.5, " px") }),
      myRow({ icon: "edit-theme.svg", title: "Style", desc: "A solid, dashed or dotted line.", control: kSelect("strokeStyle", [{ value: "solid", label: "Solid" }, { value: "dashed", label: "Dashed" }, { value: "dotted", label: "Dotted" }]) }),
    ], studioWhen),
    myGroup("Shape", [
      myRow({ icon: "arrows-expand.svg", title: "Side inset", desc: "Space at the sides of the tab.", control: kit.slider("inset", 0, 10, 1, " px") }),
    ], studioWhen),
    myGroup("Shadow and glow", [
      myRow({ icon: "palette.svg", title: "Colour", desc: "A dark shadow or a bright glow.", control: kColor("shadow") }),
      myRow({ icon: "sparkles.svg", title: "Strength", desc: "0 hides it.", control: kit.slider("shadowOpacity", 0, 100, 1, "%") }),
      myRow({ icon: "arrows-expand.svg", title: "Size", desc: "How far it spreads.", control: kit.slider("shadowBlur", 0, 30, 1, " px") }),
      myRow({ icon: "move-cursor.svg", title: "Offset", desc: "Moves it down (or up).", control: kit.slider("shadowY", -4, 10, 1, " px") }),
    ], studioWhen),
    myGroup("Text", [
      myRow({ icon: "palette.svg", title: "Colour", desc: "Auto: follows light and dark.", control: kColor("text", true) }),
      myRow({ icon: "text-size.svg", title: "Size", desc: "The tab name's size.", control: kit.slider("fontSize", 10, 18, 0.5, " px") }),
      myRow({ icon: "text-title-case.svg", title: "Weight", desc: "From light to heavy.", control: kit.slider("fontWeight", 300, 800, 50, "") }),
      myRow({ icon: "text-title-case.svg", title: "Font", desc: "Any font on this Mac.", control: kSelect("font", fontOptions, "Search your fonts") }),
      myRow({ icon: "arrows-expand.svg", title: "Letter spacing", desc: "Room between letters.", control: kit.slider("spacing", -10, 30, 1, "") }),
    ], studioWhen),
    myGroup("Effects", [
      myRow({ icon: "sparkles.svg", title: "Icon effect", desc: "Around the site icon.", control: kSelect("iconFx", studio.ICON_EFFECTS.map(([value, label]) => ({ value, label }))) }),
      myRow({ icon: "sparkles.svg", title: "Animation", desc: "Loops on the tab you are on.", control: kSelect("fx", studio.EFFECTS.map(([value, label]) => ({ value, label }))) }),
      myRow({ icon: "sparkles.svg", title: "Animation speed", desc: "Seconds per loop.", control: kit.slider("speed", 1, 10, 0.5, " s") }),
      myRow({ icon: "arrow-rotate-anticlockwise.svg", title: "Reset the design", desc: `Back to ${BRAND_NAME}'s own tab.`, control: myButton("Reset", () => kit.apply({ ...studio.DEFAULTS })) }),
    ], studioWhen),
  ];
}

MY_PAGES["custom-tabs"] = () => {
  const page = myPage("Appearance", "Tabs", "How your tabs look, for the layout you use now.", []);
  const draw = () => {
    page.querySelectorAll(":scope > .my-group").forEach(g => g.remove());
    page.append(...(getPref("zen.tabs.vertical", true) ? myTabLookSide() : myTabLookTop()));
  };
  draw();
  watchPref("zen.tabs.vertical", () => {
    if (page.isConnected) {
      draw();
      SettingsKit.shell.quickButtons?.();
    }
  });
  return page;
};

Object.assign(SettingsKit, {
  colourSpace, myBlock, myFollowRow, myFrost, myPlaceColor, myPrefSlider, mySkinOff,
});
})();
