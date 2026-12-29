/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The parts the pages are made of, and the pages of General.
 */

"use strict";
(() => {
const {
  browserWindow, buildToolbarLayoutSettings, el, getPref, launchOnLogin, lazy, openColorPicker, openDialog, openFullSettings,
  openInBrowser, setPref, watchPref,
} = SettingsKit;

// ===========================================================================
// The browser pages, written from zero (10.14 recording, 10 Dec 2026). Built only
// from the approved design (design-tries/settings-window-full.html): its
// own toggle, menu, slider, colour dots, button, row, box and page head.
// Nothing here reuses the old rows or controls; it reads and writes the
// same saved settings (prefs), so the browser behaves exactly as before.
// Section done so far: General (New Tab, Startup & Home, Window, Language).
// ===========================================================================
const MY_ICON = name => `url("chrome://browser/content/zen-components/line-icons/${name}")`;

function myToggle({ get, set, watch = [] }) {
  const t = el("button", { type: "button", class: "my-toggle", role: "switch" });
  const sync = () => {
    const on = !!get();
    t.classList.toggle("on", on);
    t.setAttribute("aria-checked", String(on));
  };
  t.addEventListener("click", async e => {
    e.stopPropagation();
    await set(!t.classList.contains("on"));
    sync();
  });
  sync();
  watch.forEach(w => watchPref(w, sync));
  return t;
}

/** A pref toggle; on/off may be other values than true/false. */
function myPrefToggle(pref, { on = true, off = false, fallback = off, invert = false } = {}) {
  return myToggle({
    get: () => (getPref(pref, fallback) === on) != invert,
    set: v => setPref(pref, v != invert ? on : off),
    watch: [pref],
  });
}

let myOpenMenu = null;
function myCloseMenu() {
  myOpenMenu?.remove();
  myOpenMenu = null;
}
window.addEventListener("pointerdown", e => {
  if (myOpenMenu && !e.target.closest?.(".my-menu, .my-select")) {
    myCloseMenu();
  }
}, true);
window.addEventListener("keydown", e => {
  if (e.key == "Escape" && myOpenMenu) {
    // Esc closes only the open menu, not the Settings window.
    e.preventDefault();
    e.stopImmediatePropagation();
    myOpenMenu.undo?.();
    myCloseMenu();
  }
}, true);

/**
 * A menu: the chosen option on a button; a click shows the list under it.
 * search: a search field on top (its placeholder), for long lists; there the
 * up and down arrows try each option at once, Enter keeps it and Esc goes
 * back. An option may carry a font (its name is drawn in it) and a sample shown at the end.
 */
function mySelect({ options, get, set, watch = [], search = "", onOpen }) {
  const label = el("span", { class: "my-select-label" });
  const b = el("button", { type: "button", class: "my-select" }, label, el("span", { class: "my-chev" }));
  // For the Settings search (a list with a search of its own is not part of it).
  b.choices = search ? [] : options.map(o => o.label);
  const sync = () => {
    const v = get();
    label.textContent = (options.find(o => o.value === v) ?? options.find(o => String(o.value) == String(v)) ?? { label: String(v ?? "") }).label;
  };
  b.addEventListener("click", e => {
    e.stopPropagation();
    if (myOpenMenu?.owner == b) {
      myCloseMenu();
      return;
    }
    myCloseMenu();
    onOpen?.();
    const current = get();
    const menu = el("div", { class: "my-menu", role: "listbox" });
    menu.owner = b;
    for (const o of options) {
      const item = el("button", { type: "button", class: "my-menu-item", role: "option", "aria-selected": String(String(o.value) == String(current)) }, el("span", { text: o.label }));
      if (o.sample) {
        item.append(el("span", { class: "my-menu-sample", text: o.sample }));
      }
      if (o.font) {
        item.style.fontFamily = `"${o.font}", system-ui`;
      }
      item.addEventListener("click", async ev => {
        ev.stopPropagation();
        myCloseMenu();
        await set(o.value);
        sync();
      });
      menu.append(item);
    }
    document.getElementById("ba-settings").append(menu);
    const r = b.getBoundingClientRect();
    const w = Math.max(r.width, search ? 280 : 180);
    const h = menu.getBoundingClientRect().height;
    menu.style.width = w + "px";
    menu.style.left = Math.min(window.innerWidth - w - 8, r.right - w) + "px";
    myOpenMenu = menu;
    if (!search) {
      const below = r.bottom + 6 + h < window.innerHeight - 8;
      menu.style.top = (below ? r.bottom + 6 : r.top - 6 - h) + "px";
    } else {
      // Under the page's live preview, so you see what you try. The list
      // keeps its height while you search, so it stays in place.
      const preview = document.querySelector(".my-pv-sticky:not([hidden]) > .my-preview");
      const highest = Math.max(8, (preview?.getBoundingClientRect().bottom ?? 0) + 8);
      const height = Math.min(h, window.innerHeight - 8 - highest);
      menu.style.height = height + "px";
      menu.style.top = Math.max(highest, Math.min(r.bottom + 6, window.innerHeight - 8 - height)) + "px";
      menu.undo = async () => {
        await set(current);
        sync();
      };
      const items = [...menu.children];
      const field = el("input", { type: "search", class: "my-input my-menu-search", placeholder: search, spellcheck: "false" });
      field.addEventListener("input", () => {
        const q = field.value.trim().toLowerCase();
        items.forEach(i => (i.hidden = !i.firstChild.textContent.toLowerCase().includes(q)));
        menu.scrollTop = 0;
      });
      field.addEventListener("keydown", async ev => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[ev.key];
        const shown = items.filter(i => !i.hidden);
        const at = shown.findIndex(i => i.getAttribute("aria-selected") == "true");
        if (ev.key == "Enter") {
          ev.preventDefault();
          (shown[at] ?? shown[0])?.click();
        } else if (step) {
          ev.preventDefault();
          const next = shown[at < 0 ? 0 : at + step];
          if (next) {
            items.forEach(i => i.setAttribute("aria-selected", String(i == next)));
            next.scrollIntoView({ block: "nearest" });
            await set(options[items.indexOf(next)].value);
            sync();
          }
        }
      });
      menu.prepend(field);
      field.focus();
    }
    menu.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "center" });
  });
  sync();
  b.addEventListener("my-sync", sync);
  watch.forEach(w => watchPref(w, sync));
  return b;
}

/** The names of the fonts installed on this Mac (read once). */
let installedFontNames = null;
function installedFonts() {
  installedFontNames ??= Cc["@mozilla.org/gfx/fontenumerator;1"]
    .getService(Ci.nsIFontEnumerator)
    .EnumerateAllFontsAsync()
    .then(
      all => [...new Set(all)].filter(n => n && !n.startsWith(".")).sort((a, b) => a.localeCompare(b)),
      e => {
        console.error("font list", e);
        return [];
      }
    );
  return installedFontNames;
}

/** Which of these fonts have Arabic letters of their own. */
function fontsWithArabic(names) {
  const box = el("div", { style: "position: fixed; visibility: hidden; contain: strict;" });
  const spans = names.map(name => {
    const span = el("span", { text: "\u0628" });
    span.style.fontFamily = `"${name}"`;
    return span;
  });
  box.append(...spans);
  document.getElementById("ba-settings").append(box);
  const found = new Set();
  const range = document.createRange();
  spans.forEach((span, i) => {
    range.selectNodeContents(span);
    if (InspectorUtils.getUsedFontFaces(range)[0]?.CSSFamilyName == names[i]) {
      found.add(names[i]);
    }
  });
  box.remove();
  return found;
}

function myPrefSelect(pref, options, fallback) {
  return mySelect({ options, get: () => getPref(pref, fallback), set: v => setPref(pref, v), watch: [pref] });
}

/** quick: the button's name beside the page's title, in the look that has quick buttons there; main: the page's chief one. */
function myButton(text, onclick, { primary = false, quick, main } = {}) {
  const b = el("button", { type: "button", class: "my-btn" + (primary ? " primary" : ""), "data-quick": quick, "data-main": main, text });
  b.addEventListener("click", e => {
    e.stopPropagation();
    onclick(b);
  });
  return b;
}

/** A slider; each look of Settings draws it its own way (shell.sliderFace). */
function mySlider({ min, max, step = 1, get, set, format = v => String(v), watch = [] }) {
  const s = el("div", { class: "my-slider", role: "slider", tabindex: "0", "aria-valuemin": min, "aria-valuemax": max });
  const put = v => {
    v = Math.max(min, Math.min(max, v));
    paint(v);
    set(v);
  };
  const face = SettingsKit.shell.sliderFace(s, { min, max, step, format, get, put });
  s.append(...face.nodes);
  const paint = v => {
    face.paint((v - min) / (max - min), format(v));
    s.setAttribute("aria-valuenow", v);
  };
  const sync = () => paint(Math.max(min, Math.min(max, Number(get()) || 0)));
  const at = e => {
    const r = (face.track ?? s).getBoundingClientRect();
    put(+(min + Math.round((Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (max - min)) / step) * step).toFixed(2));
  };
  s.addEventListener("pointerdown", e => {
    try {
      s.setPointerCapture(e.pointerId);
    } catch (err) {}
    s.classList.add("moving");
    at(e);
    s.onpointermove = at;
  });
  const end = () => {
    s.onpointermove = null;
    s.classList.remove("moving");
  };
  s.addEventListener("pointerup", end);
  s.addEventListener("pointercancel", end);
  s.addEventListener("keydown", e => {
    const d = e.key == "ArrowRight" || e.key == "ArrowUp" ? 1 : e.key == "ArrowLeft" || e.key == "ArrowDown" ? -1 : 0;
    if (d) {
      e.preventDefault();
      put(+((Number(get()) || 0) + d * step).toFixed(2));
    }
  });
  sync();
  s.addEventListener("my-sync", sync);
  watch.forEach(w => watchPref(w, sync));
  return s;
}

/**
 * One setting: icon box, name, what it does, control. `when` hides it
 * while it changes nothing (e.g. the picture rows without a picture).
 */
/**
 * Shows or hides a settings row; with `anim` it opens and closes smoothly
 * (3.24 recording: rows that come with a choice slide in, not pop in).
 */
function mySetShown(row, shown, anim) {
  if (row.hidden == !shown) {
    return;
  }
  row._myAnim?.cancel();
  if (!anim || !row.isConnected || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    row.hidden = !shown;
    return;
  }
  row.hidden = false;
  const cs = getComputedStyle(row);
  // A cap, not a fixed height: the row keeps its own height as the page
  // around it changes (a scroll bar coming or going re-wraps its words), so
  // it never jumps at the end.
  const full = { maxHeight: `${row.offsetHeight}px`, minHeight: "0px", paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, opacity: 1 };
  const none = { maxHeight: "0px", minHeight: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: 0 };
  row.style.overflow = "clip";
  const a = row.animate(shown ? [none, full] : [full, none], { duration: shown ? 300 : 220, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
  row._myAnim = a;
  a.finished.then(
    () => {
      row.style.overflow = "";
      row.hidden = !shown;
      row._myAnim = null;
    },
    () => (row.style.overflow = "")
  );
}

function myRow({ icon = "sliders.svg", title, desc, control, when, lock, watch = [], anim = false }) {
  const ic = el("span", { class: "my-ic" });
  ic.style.setProperty("--ic", MY_ICON(icon));
  const d = el("span", { class: "my-desc" });
  const text = el("div", { class: "my-text" }, el("b", { class: "my-name" }), d);
  const row = el("div", { class: "my-row" }, ic, text, el("div", { class: "my-ctl" }, ...[].concat(control).filter(Boolean)));
  const sync = () => {
    row.querySelector(".my-name").textContent = typeof title == "function" ? title() : title;
    const dt = typeof desc == "function" ? desc() : desc;
    d.textContent = dt ?? "";
    d.hidden = !dt;
    if (when) {
      mySetShown(row, when(), anim);
    }
    // A locked row shows why (lock() returns the reason) and can't be used.
    const why = lock?.();
    row.toggleAttribute("my-locked", !!why);
    row.querySelector(".my-ctl").inert = !!why;
    if (why) {
      d.textContent = (dt ? dt + " " : "") + why;
      d.hidden = false;
    }
  };
  sync();
  watch.forEach(w => watchPref(w, sync));
  return row;
}

function myGroup(title, rows, { when, watch = [] } = {}) {
  const g = el("section", { class: "my-group" }, el("h4", { class: "my-group-title", text: title }), el("div", { class: "my-box" }, ...rows));
  if (when) {
    const sync = () => (g.hidden = !when());
    sync();
    watch.forEach(w => watchPref(w, sync));
  }
  return g;
}

function myPage(section, title, sub, groups) {
  return el(
    "div",
    { class: "my-page" },
    SettingsKit.shell.pageHead(section, title, sub),
    ...groups.filter(Boolean)
  );
}

// ---- General ---------------------------------------------------------------
const lastTabsOpen = () => getPref("browser.startup.page", 3) == 3;
/** With tabs on top the page can fill the window: then it has no corners or margin. */
const pageHasFrame = () => getPref("zen.tabs.vertical", true) || !getPref("core.top.flush-page", true);
const MY_SPECIAL = () => !getPref("zen.urlbar.replace-newtab", true);
const MY_CUSTOM = () => getPref("core.newtab.special-source", "pack") == "custom";
const { CoreWallpapers, PACK_EDITS } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreWallpapers.sys.mjs");

function myChoosePicture() {
  const PREF = "core.newtab.special-image";
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, "Choose a picture for the Special Tab Page", Ci.nsIFilePicker.modeOpen);
  picker.appendFilters(Ci.nsIFilePicker.filterImages);
  picker.open(async result => {
    if (result != Ci.nsIFilePicker.returnOK || !picker.file) {
      return;
    }
    try {
      // Copied into the profile, so moving the original changes nothing.
      const ext = (picker.file.leafName.match(/\.(png|jpe?g|webp|gif|avif)$/i)?.[1] || "png").toLowerCase();
      const target = PathUtils.join(PathUtils.profileDir, `core-special-picture.${ext}`);
      for (const old of ["png", "jpg", "jpeg", "webp", "gif", "avif"]) {
        await IOUtils.remove(PathUtils.join(PathUtils.profileDir, `core-special-picture.${old}`), { ignoreAbsent: true });
      }
      await IOUtils.copy(picker.file.path, target);
      setPref(PREF, `${PathUtils.toFileURI(target)}?v=${Date.now()}`);
      setPref("core.newtab.special-source", "custom");
    } catch (e) {
      console.error("special page picture", e);
    }
  });
}

/** Pictures of yours for the pack; the first new one is shown at once. */
function myAddToPack() {
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, "Add pictures to the pack", Ci.nsIFilePicker.modeOpenMultiple);
  picker.appendFilters(Ci.nsIFilePicker.filterImages);
  picker.open(async result => {
    if (result != Ci.nsIFilePicker.returnOK) {
      return;
    }
    const before = CoreWallpapers.list().length;
    try {
      await CoreWallpapers.add([...picker.files].map(file => file.path));
      setPref("core.newtab.special-pack", before);
    } catch (e) {
      console.error("wallpaper pack", e);
    }
  });
}

/**
 * Special Tab Page > the wallpaper pack (3.04 recording): one picture at a
 * time with arrows on its sides and dots under it. An arrow slides to the
 * next picture here and on every open Special Tab Page, from the same side.
 * Under it: add your own pictures, take one out, or bring MYRA's back.
 */
function myWallpaperCarousel() {
  const PACK = "core.newtab.special-pack";
  let papers = [];
  const at = () => Math.min(papers.length - 1, Math.max(0, getPref(PACK, 0)));
  const track = el("div", { class: "my-wp-track" });
  const name = el("b", { class: "my-wp-name" });
  const dots = el("div", { class: "my-wp-dots" });
  const arrow = (dir, label) => {
    const b = el("button", { type: "button", class: `my-wp-arrow my-wp-${dir}`, "aria-label": label, title: label });
    b.addEventListener("click", () => {
      const n = papers.length;
      Services.obs.notifyObservers(null, "core-wallpaper-swipe", dir);
      setPref(PACK, (at() + (dir == "next" ? 1 : -1) + n) % n);
    });
    return b;
  };
  const view = el("div", { class: "my-wp-view" }, track, arrow("prev", "Previous wallpaper"), arrow("next", "Next wallpaper"));
  const remove = myButton("Remove", async () => {
    const n = at();
    await CoreWallpapers.remove(papers[n]);
    setPref(PACK, Math.min(n, papers.length - 1));
  });
  const restore = myButton(`Bring back ${BRAND_NAME}'s`, () => CoreWallpapers.restore());
  const box = el("div", { class: "my-wp" }, view, el("div", { class: "my-wp-foot" }, name, dots), el("div", { class: "my-wp-acts" }, myButton("Add pictures\u2026", myAddToPack), remove, restore));
  const row = el("div", { class: "my-row my-wp-row" }, box);
  const sync = () => {
    mySetShown(row, !MY_CUSTOM(), true);
    track.style.translate = `${-100 * at()}% 0`;
    name.textContent = `${papers[at()].name}  \u00b7  ${at() + 1} of ${papers.length}`;
    [...dots.children].forEach((d, i) => d.toggleAttribute("on", i == at()));
  };
  const fill = () => {
    papers = CoreWallpapers.list();
    track.replaceChildren(
      ...papers.map(p => {
        const slide = el("div", { class: "my-wp-slide" });
        slide.style.backgroundImage = `url("${p.url}")`;
        return slide;
      })
    );
    // More than ten dots would not fit beside the name, which counts them.
    dots.replaceChildren(...(papers.length > 10 ? [] : papers.map(() => el("i"))));
    box.toggleAttribute("single", papers.length < 2);
    remove.disabled = papers.length < 2;
    restore.hidden = !CoreWallpapers.hasHidden();
    sync();
  };
  fill();
  watchPref(PACK_EDITS, fill);
  [PACK, "core.newtab.special-source"].forEach(p => watchPref(p, sync));
  return row;
}

/** The Special Tab Page's big line (two lines at most, saved as you type). */
function myPosterText() {
  const PREF = "core.newtab.poster-text";
  const box = el("textarea", { class: "my-input my-poster-text", rows: "2", spellcheck: "false", "aria-label": "Text" });
  box.value = getPref(PREF, "").replace(/\\n/g, "\n");
  box.addEventListener("input", () => {
    const lines = box.value.split("\n");
    if (lines.length > 2) {
      box.value = lines.slice(0, 2).join("\n");
    }
    setPref(PREF, box.value);
  });
  return box;
}

/** The big line's font: any on this Mac; those with Arabic first when the line is Arabic. */
function myPosterFont() {
  const PREF = "core.newtab.poster-font";
  const options = [{ value: "", label: "Default" }];
  let names = [];
  let arabic = null;
  installedFonts().then(all => (names = all));
  return mySelect({
    options,
    get: () => getPref(PREF, ""),
    set: v => setPref(PREF, v),
    watch: [PREF],
    search: "Search your fonts",
    onOpen: () => {
      if (!names.length) {
        return;
      }
      arabic ??= fontsWithArabic(names);
      const isArabic = /\p{Script=Arabic}/u.test(getPref("core.newtab.poster-text", ""));
      const sorted = isArabic ? [...names.filter(n => arabic.has(n)), ...names.filter(n => !arabic.has(n))] : names;
      options.length = 1;
      options.push(...sorted.map(name => ({ value: name, label: name, font: name, sample: arabic.has(name) ? "\u0623\u0628\u062C\u062F" : "" })));
    },
  });
}

/**
 * Keeps a still picture up to date: `take` draws it, never twice at once, and
 * once more when it is quiet (small pictures can load after the change).
 */
function myKeepStill(take) {
  let busy = false;
  let again = false;
  let settle = 0;
  return async () => {
    clearTimeout(settle);
    settle = setTimeout(take, 300);
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    do {
      again = false;
      await new Promise(requestAnimationFrame);
      await take().catch(console.error);
    } while (again);
    busy = false;
  };
}
/** Waits, the first time, for the picture of a CSS background to be there. */
const myReadyPictures = new Set();
async function myPictureReady(css) {
  const url = css.match(/^url\("(.+?)"\)/)?.[1];
  if (url && !myReadyPictures.has(url)) {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {});
    myReadyPictures.add(url);
  }
}
/**
 * The New Tab page at the top of its settings: a still picture of the real
 * page (an unseen frame), taken again only when that page changes. The page
 * itself on screen (a full-size photo, a zoom, glass) made every scroll slow.
 */
let newTabShot = null;
function myNewTabPreview() {
  const frame = el("iframe", { src: "chrome://browser/content/zen-components/core-newtab.html#preview", tabindex: "-1", "aria-hidden": "true" });
  // Kept, so it is there at once the next time you open these settings.
  const shot = (newTabShot ??= el("canvas"));
  const stage = el("div", { class: "my-nt-stage" }, shot);
  const update = myKeepStill(async () => {
    const page = frame.contentDocument;
    await myPictureReady(page?.documentElement?.style.getPropertyValue("--ba-picture") ?? "");
    const dpr = window.devicePixelRatio;
    const [W, H] = [stage.clientWidth * dpr, stage.clientHeight * dpr];
    const [w, h] = [frame.clientWidth, frame.clientHeight];
    if (!frame.contentWindow || !W || !w) {
      return;
    }
    page.getAnimations().forEach(animation => animation.finish());
    const scale = Math.min(W / w, H / h);
    const still = await frame.browsingContext.currentWindowGlobal.drawSnapshot(new DOMRect(0, 0, w, h), scale, "black");
    [shot.width, shot.height] = [W, H];
    const ctx = shot.getContext("2d");
    // The sides: the same picture, large, soft and darker.
    const cover = Math.max(W / still.width, H / still.height) * 1.15;
    const [cw, ch] = [still.width * cover, still.height * cover];
    ctx.filter = `blur(${24 * dpr}px) brightness(.55)`;
    ctx.drawImage(still, (W - cw) / 2, (H - ch) / 2, cw, ch);
    ctx.filter = "none";
    ctx.drawImage(still, (W - still.width) / 2, (H - still.height) / 2);
    still.close();
  });
  frame.addEventListener("load", () => {
    new frame.contentWindow.MutationObserver(update).observe(frame.contentDocument, { attributes: true, childList: true, characterData: true, subtree: true });
    update();
  });
  // As big as the page in your window; the picture is made smaller to fit.
  const fit = () => {
    const page = Services.wm.getMostRecentWindow("navigator:browser")?.gBrowser.selectedBrowser.getBoundingClientRect();
    frame.style.width = (page?.width || 1280) + "px";
    frame.style.height = (page?.height || 800) + "px";
    update();
  };
  new ResizeObserver(fit).observe(stage);
  // Once the page has come in, so its movement stays smooth.
  setTimeout(() => stage.append(frame), 300);
  const section = el("section", { class: "my-group my-pv-sticky my-nt-pv ba-blk" }, el("div", { class: "my-box my-preview" }, stage));
  const sync = () => (section.hidden = !MY_SPECIAL());
  sync();
  watchPref("zen.urlbar.replace-newtab", sync);
  return section;
}

/** The big text's size and the place of each line and of the search box (right after its font). */
function myPosterPlaceRows() {
  const P = "core.newtab.poster-";
  const hasSecond = () => /\S\s*(\\n|\n)\s*\S/.test(getPref(P + "text", ""));
  const places = ["line1", "line2", "search"].flatMap(part => [`${part}-y`, `${part}-x`]);
  const prefs = ["size", ...places].map(n => P + n);
  const placeRow = (part, axis, title, [more, less]) => {
    const pref = `${P}${part}-${axis}`;
    return myRow({
      icon: "move-cursor.svg",
      title,
      desc: `Moves it ${more} or ${less}.`,
      anim: true,
      when: () => part != "line2" || hasSecond(),
      watch: [P + "text"],
      control: mySlider({ min: -45, max: 45, get: () => getPref(pref, 0), set: v => setPref(pref, v), format: v => (v ? `${Math.abs(v)}% ${v > 0 ? more : less}` : "Usual place"), watch: [pref] }),
    });
  };
  return [
    myRow({
      icon: "text-size.svg",
      title: "Text size",
      desc: "How big the text is.",
      control: mySlider({ min: 50, max: 200, step: 5, get: () => getPref(P + "size", 100), set: v => setPref(P + "size", v), format: v => `${v}%`, watch: [P + "size"] }),
    }),
    placeRow("line1", "y", "First line: up and down", ["up", "down"]),
    placeRow("line1", "x", "First line: left and right", ["right", "left"]),
    placeRow("line2", "y", "Second line: up and down", ["up", "down"]),
    placeRow("line2", "x", "Second line: left and right", ["right", "left"]),
    placeRow("search", "y", "Search box: up and down", ["up", "down"]),
    placeRow("search", "x", "Search box: left and right", ["right", "left"]),
    myRow({
      icon: "arrow-rotate-anticlockwise.svg",
      title: "Reset text and search box",
      desc: "Back to their usual size and place. Your words and font stay.",
      anim: true,
      when: () => prefs.some(p => Services.prefs.prefHasUserValue(p)),
      watch: prefs,
      control: myButton("Reset", () => prefs.forEach(p => Services.prefs.clearUserPref(p)), { quick: "Reset" }),
    }),
  ];
}

/** Window > Match each website. With tabs on top a fixed row has its own colour (Tabs > Colour). */
function myTopBarColourRow() {
  const VERTICAL = "zen.tabs.vertical", FLOATING = "core.top.hide-toolbar";
  return myRow({
    icon: "paintbrush.svg",
    title: "Match each website",
    desc: "The bar with the buttons and the address takes the colour of the page.",
    when: () => getPref(VERTICAL, true) || getPref(FLOATING, false),
    watch: [VERTICAL, FLOATING],
    control: myPrefToggle("core.view.match-site-color"),
  });
}

const MY_PAGES = {
  "tabs-newtab": () =>
    myPage("General", "New Tab", "What ⌘T opens, and how the New Tab page looks.", [
      myNewTabPreview(),
      myGroup("New tab", [
        myRow({
          icon: "plus.svg",
          title: "⌘T opens",
          desc: () => (getPref("zen.tabs.vertical", true) ? "Applies to vertical tabs. Tabs on top keep their own choice." : "Applies to tabs on top. Vertical tabs keep their own choice."),
          watch: ["zen.tabs.vertical"],
          control: mySelect({
            options: [{ value: "floating", label: "Floating Search" }, { value: "special", label: "Special Tab Page" }],
            get: () => (getPref("zen.urlbar.replace-newtab", true) ? "floating" : "special"),
            set: v => {
              // 3.04 recording: the Special Tab Page always has a picture.
              setPref("core.newtab.special", v == "special");
              setPref("zen.urlbar.replace-newtab", v == "floating");
            },
            watch: ["zen.urlbar.replace-newtab", "zen.tabs.vertical"],
          }),
        }),
      ]),
      myGroup(
        "Special Tab Page",
        [
          // 2.40 recording: the big line, yours to write.
          myRow({
            icon: "text-size.svg",
            title: "Text",
            desc: "The big line. Press Return for a second line.",
            control: [SettingsKit.shell.textTools?.(), myPosterText()],
          }),
          myRow({
            icon: "text-title-case.svg",
            title: "Text font",
            desc: "Any font on this Mac. Open the list and press \u2191 or \u2193 to try them.",
            control: myPosterFont(),
          }),
          ...myPosterPlaceRows(),
          // 3.04 recording: the picture, from the wallpaper pack (a carousel) or one of your own.
          myRow({
            icon: "screenshot.svg",
            title: "Picture",
            desc: () => (MY_CUSTOM() ? "One picture of your own." : "Use the arrows to pick one. Add your pictures, or remove any."),
            watch: ["core.newtab.special-source"],
            control: SettingsKit.myPrefSeg("core.newtab.special-source", [["pack", "Default pack"], ["custom", "Custom image"]], "pack"),
          }),
          myWallpaperCarousel(),
          myRow({
            icon: "open.svg",
            title: "Your picture",
            desc: () => (getPref("core.newtab.special-image", "") ? "Shown on the Special Tab Page." : "None chosen yet."),
            anim: true,
            when: MY_CUSTOM,
            watch: ["core.newtab.special-image", "core.newtab.special-source"],
            control: myButton("Choose…", myChoosePicture),
          }),
          myRow({
            icon: "sliders.svg",
            title: "Blur",
            desc: "Softens the picture behind the search box.",
            control: mySlider({ min: 0, max: 40, get: () => getPref("core.newtab.special-blur", 0), set: v => setPref("core.newtab.special-blur", v), format: v => (v ? `${v} px` : "None"), watch: ["core.newtab.special-blur"] }),
          }),
          myRow({
            icon: "moon-stars.svg",
            title: "Darkness",
            desc: "Darkens the picture so text stays easy to read.",
            control: mySlider({ min: 0, max: 80, get: () => getPref("core.newtab.special-dim", 0), set: v => setPref("core.newtab.special-dim", v), format: v => (v ? `${v}%` : "None"), watch: ["core.newtab.special-dim"] }),
          }),
        ],
        { when: MY_SPECIAL, watch: ["zen.urlbar.replace-newtab"] }
      ),
    ]),

  "browse-start": () => {
    const isDefault = () => {
      try {
        return lazy.ShellService.isDefaultBrowser(false, false);
      } catch (e) {
        return false;
      }
    };
    const defRow = myRow({
      icon: "check.svg",
      title: () => (isDefault() ? `${BRAND_NAME} is your default browser` : `${BRAND_NAME} is not your default browser`),
      desc: () => (isDefault() ? "Links from other apps open here." : "Links from other apps open in another browser."),
      control: myButton("Make default", async b => {
        try {
          await lazy.ShellService.setDefaultBrowser(false);
        } catch (e) {
          console.error("could not set the default browser", e);
        }
        setTimeout(() => {
          const fresh = MY_PAGES["browse-start"]();
          document.querySelector(".my-page")?.replaceWith(fresh);
        }, 1000);
      }, { primary: true }),
    });
    defRow.querySelector(".my-btn").hidden = isDefault();
    return myPage("General", "Startup & Home", `What you see when ${BRAND_NAME} opens.`, [
      myGroup("Default browser", [defRow]),
      myGroup(`When ${BRAND_NAME} opens`, [
        myRow({
          icon: "window.svg",
          title: "Open with",
          desc: "Your last tabs and windows, or a fresh window.",
          control: myPrefSelect("browser.startup.page", [{ value: 3, label: "Last tabs and windows" }, { value: 1, label: "A new window" }], 3),
        }),
        // Settings review (11 Dec 2026): "Continue where you left off" and
        // "Start with the search open" answered one question (which tab you
        // see first), so they are one choice that sets both prefs.
        myRow({
          icon: "search-glass.svg",
          title: "Start on",
          desc: () => (lastTabsOpen() ? "The tab you were on, or an empty tab with the search ready." : "The home page, or an empty tab with the search ready."),
          watch: ["browser.startup.page"],
          control: mySelect({
            // (A new window has no tab you were on: it opens the home page.)
            options: [{ value: "tab", get label() { return lastTabsOpen() ? "The tab I was on" : "The home page"; } }, { value: "search", label: "A new tab with search" }],
            get: () => (getPref("zen.urlbar.open-on-startup", true) ? "search" : "tab"),
            set: v => {
              Services.prefs.setBoolPref("zen.urlbar.open-on-startup", v == "search");
              Services.prefs.setBoolPref("zen.workspaces.continue-where-left-off", v == "tab");
            },
            watch: ["zen.urlbar.open-on-startup", "browser.startup.page"],
          }),
        }),
        myRow({
          icon: "bolt.svg",
          title: `Open ${BRAND_NAME} at login`,
          desc: `Starts ${BRAND_NAME} when you log in to your Mac.`,
          control: myToggle({
            get: () => launchOnLogin.enabled,
            set: async v => {
              try {
                v ? await lazy.LaunchOnLogin.enable() : await lazy.LaunchOnLogin.disable();
              } catch (e) {
                console.error("launch on login", e);
              }
              launchOnLogin.enabled = await lazy.LaunchOnLogin.isEnabled().catch(() => false);
            },
          }),
        }),
        myRow({ icon: "check.svg", title: "Check the default browser", desc: `Asks at start when ${BRAND_NAME} is not your default browser.`, control: myPrefToggle("browser.shell.checkDefaultBrowser") }),
      ]),
      myGroup("Home page", [
        // One row (settings review): the old "Built-in new tab page",
        // "Custom addresses" and "Reset the home page" rows live here now.
        myRow({
          icon: "home.svg",
          title: "New windows open",
          desc: () => {
            const v = getPref("browser.startup.homepage", "about:home");
            return ["about:home", "about:blank"].includes(v) ? "The page a new window starts on." : v.split("|").join(", ");
          },
          watch: ["browser.startup.homepage"],
          control: [
            mySelect({
              options: [{ value: "about:home", label: "Home" }, { value: "about:blank", label: "Blank page" }, { value: "custom", label: "My own address…" }],
              get: () => {
                const v = getPref("browser.startup.homepage", "about:home");
                return ["about:home", "about:blank"].includes(v) ? v : "custom";
              },
              set: v => {
                if (v == "custom") {
                  openFullSettings("paneCustomHomepage");
                  return;
                }
                Services.prefs.setStringPref("browser.startup.homepage", v);
                if (v == "about:home") {
                  Services.prefs.clearUserPref("browser.startup.homepage");
                  Services.prefs.clearUserPref("browser.newtabpage.enabled");
                }
              },
              watch: ["browser.startup.homepage"],
            }),
            (() => {
              const edit = myButton("Edit…", () => openFullSettings("paneCustomHomepage"));
              const sync = () => (edit.hidden = ["about:home", "about:blank"].includes(getPref("browser.startup.homepage", "about:home")));
              sync();
              watchPref("browser.startup.homepage", sync);
              return edit;
            })(),
          ],
        }),
      ]),
    ]);
  },

  "look-window": () =>
    myPage("General", "Window", "The page's corners and frame, and the top bar's colour.", [
      myGroup("Page", [
        myRow({
          icon: "window.svg",
          title: "Page fills the window",
          desc: "With tabs on top: no frame around the page.",
          when: () => !getPref("zen.tabs.vertical", true),
          watch: ["zen.tabs.vertical"],
          control: myPrefToggle("core.top.flush-page", { fallback: true }),
        }),
        myRow({
          icon: "screen.svg",
          title: "Page corners",
          desc: "How round the corners of the web page are.",
          when: pageHasFrame,
          watch: ["zen.tabs.vertical", "core.top.flush-page"],
          control: myPrefSelect("core.page.corners", [{ value: "sharp", label: "Sharp" }, { value: "rounded", label: "Rounded" }, { value: "round", label: "Extra round" }, { value: "window", label: "Match window" }], "rounded"),
        }),
        myRow({
          icon: "arrows-expand.svg",
          title: "Page margin",
          desc: "The thin frame around the web page.",
          when: pageHasFrame,
          watch: ["zen.tabs.vertical", "core.top.flush-page"],
          control: myPrefSelect("core.page.margin", [{ value: "normal", label: "Normal" }, { value: "none", label: "None" }], "normal"),
        }),
      ]),
      myGroup("Buttons", [
        el("p", { class: "my-note", text: "The ones you see now. Turn off any you don't use; turn it on here to bring it back." }),
        buildToolbarLayoutSettings({ places: false }),
      ]),
      myGroup("Window", [
        myTopBarColourRow(),
        myRow({ icon: "arrows-expand.svg", title: "Hide scroll bars", desc: `On every website and in ${BRAND_NAME} itself. Scrolling still works.`, control: myPrefToggle("core.view.hide-scrollbars") }),
        myRow({
          icon: "sidebar.svg",
          title: "Stay see-through with Reduce transparency",
          desc: "Keeps the blurred desktop behind the window when macOS asks for solid windows.",
          when: () => getPref("core.theme.style", "") == "glass",
          watch: ["core.theme.style"],
          control: myPrefToggle("zen.widget.macos.glass-over-reduce-transparency"),
        }),
        myRow({ icon: "move-cursor.svg", title: "Drag the window from web pages", desc: "Move the window by dragging an empty part of a page.", control: myPrefToggle("zen.view.drag-window-from-content") }),
        myRow({ icon: "sidebar.svg", title: "Flash the toolbar in compact mode", desc: "Shows the toolbar for a moment when you switch tabs.", control: myPrefToggle("zen.view.compact.toolbar-flash-popup") }),
      ]),
    ]),

  "system-language": () =>
    myPage("General", "Language", "Menus, websites, translation and spelling.", [
      myGroup("Language", [
        myRow({
          icon: "text-title-case.svg",
          title: `${BRAND_NAME}'s language`,
          desc: "Menus, buttons and messages.",
          control: myButton("Choose…", () => openDialog("chrome://browser/content/preferences/dialogs/browserLanguages.xhtml", { selectedLocalesForRestart: null, search: true })),
        }),
        myRow({ icon: "settings.svg", title: "Use your Mac's formats", desc: "Dates, times and numbers as set in macOS.", control: myPrefToggle("intl.regional_prefs.use_os_locales") }),
        myRow({
          icon: "text-title-case.svg",
          title: "Languages for websites",
          desc: () => {
            // Show names (English, Dutch), never raw codes like "und".
            const codes = (getPref("intl.accept_languages", "") || "").split(",").map(c => c.trim()).filter(c => c && c != "und" && !c.startsWith("chrome:"));
            let names = [];
            try {
              const dn = new Intl.DisplayNames(["en"], { type: "language" });
              names = codes.map(c => dn.of(c));
            } catch (e) {
              names = codes;
            }
            return names.length ? `Websites are asked for: ${names.join(", ")}.` : "Websites are asked for your Mac's language.";
          },
          watch: ["intl.accept_languages"],
          control: myButton("Choose…", () => openDialog("chrome://browser/content/preferences/dialogs/languages.xhtml")),
        }),
      ]),
      myGroup("Translation", [
        myRow({ icon: "text-title-case.svg", title: "Offer to translate pages", desc: "When a page is in another language.", control: myPrefToggle("browser.translations.automaticallyPopup") }),
        myRow({ icon: "sliders.svg", title: "Translation settings", desc: "Languages to always or never translate, and downloaded languages.", control: myButton("Open…", () => openFullSettings("paneTranslations")) }),
      ]),
      myGroup("Spelling", [
        myRow({ icon: "spell-check.svg", title: "Check spelling as you type", desc: "Underlines mistakes in text fields on websites.", control: myPrefToggle("layout.spellcheckDefault", { on: 1, off: 0, fallback: 1 }) }),
        myRow({ icon: "downloads.svg", title: "Dictionaries", desc: "Add spelling dictionaries for more languages.", control: myButton("Get…", () => openInBrowser(Services.urlFormatter.formatURLPref("browser.dictionaries.download.url"))) }),
      ]),
    ]),
};

Object.assign(SettingsKit, {
  installedFonts, MY_ICON, MY_PAGES, myButton, myCloseMenu, myGroup, myKeepStill, myPage,
  myPictureReady, myPrefSelect, myPrefToggle, myRow, mySelect, mySlider, myToggle,
});
})();
