/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

/*
 * The browser new tab page. The search box is a real text field, so clicking
 * the page never makes anything appear, move or blink. As soon as you type,
 * The browser's own search takes over in exactly the same place (with all
 * its suggestions), and the page's box steps aside until it closes.
 */
(() => {
  // Settings shows a picture of this page: it only displays.
  const PREVIEW = location.hash == "#preview";
  function browserWindow() {
    try {
      if (PREVIEW) {
        return Services.wm.getMostRecentWindow("navigator:browser");
      }
      return window.browsingContext.topChromeWindow;
    } catch (e) {
      return null;
    }
  }

  function applyTheme() {
    let scheme = 2;
    try {
      scheme = Services.prefs.getIntPref("zen.view.window.scheme", 2);
    } catch (e) {}
    document.documentElement.style.colorScheme =
      scheme == 0 ? "dark" : scheme == 1 ? "light" : "light dark";
  }

  // Special Tab Page (Settings > New Tab > ⌘T opens); with Floating Search
  // chosen this page, which the browser starts on, is empty (9.53 recording).
  const SPECIAL = "core.newtab.special";
  const SPECIAL_IMAGE = "core.newtab.special-image";
  const SPECIAL_BLUR = "core.newtab.special-blur";
  const SPECIAL_DIM = "core.newtab.special-dim";
  function applyPictureLook() {
    let blur = 0;
    let dim = 0;
    try {
      blur = Services.prefs.getIntPref(SPECIAL_BLUR, 0);
      dim = Services.prefs.getIntPref(SPECIAL_DIM, 0);
    } catch (e) {}
    const root = document.documentElement;
    root.style.setProperty("--ba-picture-blur", `${Math.max(0, Math.min(40, blur))}px`);
    root.style.setProperty("--ba-picture-dim", String(Math.max(0, Math.min(80, dim)) / 100));
  }
  const DEFAULT_PICTURE = "chrome://browser/content/zen-components/core-wallpaper-01.jpg";
  // The big line (2.40 recording).
  const POSTER_TEXT = "core.newtab.poster-text";
  const POSTER_FONT = "core.newtab.poster-font";
  const POSTER_SIZE = "core.newtab.poster-size";
  const POSTER_STYLE = "core.newtab.poster-style";
  const POSTER_ALIGN = "core.newtab.poster-align";
  // Each line's own place, in % of the page: x to the right, y up.
  const POSTER_LINES = [1, 2].map(n => ({ x: `core.newtab.poster-line${n}-x`, y: `core.newtab.poster-line${n}-y` }));
  // The search bar's own place, counted the same way.
  const POSTER_SEARCH = { x: "core.newtab.poster-search-x", y: "core.newtab.poster-search-y" };
  const POSTER_PREFS = [POSTER_TEXT, POSTER_FONT, POSTER_SIZE, POSTER_STYLE, POSTER_ALIGN, ...[...POSTER_LINES, POSTER_SEARCH].flatMap(l => [l.x, l.y])];
  const PICTURE_PREFS = [SPECIAL_IMAGE, "core.newtab.special-source", "core.newtab.special-pack", "core.newtab.pack-edits", "core.newtab.special-ready"];
  // The last colour the search box took, so it is right from the first frame.
  const SPECIAL_TINT = "core.newtab.special-tint";
  function specialState() {
    let on = false;
    let url = DEFAULT_PICTURE;
    try {
      on = !Services.prefs.getBoolPref("zen.urlbar.replace-newtab", true);
      url = browserWindow()?.gZenUIManager?.coreSpecialPicture?.() ?? url;
    } catch (e) {}
    return { on, url };
  }
  function applyPosterText() {
    const h = document.getElementById("ba-newtab-poster");
    if (!h) {
      return;
    }
    let text = "";
    let font = "";
    let size = 100;
    let style = [];
    let align = "center";
    let places = [];
    let search = { x: 0, y: 0 };
    try {
      text = Services.prefs.getStringPref(POSTER_TEXT, "");
      font = Services.prefs.getStringPref(POSTER_FONT, "").replace(/["\\]/g, "");
      size = Services.prefs.getIntPref(POSTER_SIZE, 100);
      style = Services.prefs.getStringPref(POSTER_STYLE, "").split(" ");
      align = Services.prefs.getStringPref(POSTER_ALIGN, "center");
      places = POSTER_LINES.map(l => `${Services.prefs.getIntPref(l.x, 0)}vw ${-Services.prefs.getIntPref(l.y, 0)}vh`);
      search = { x: Services.prefs.getIntPref(POSTER_SEARCH.x, 0), y: Services.prefs.getIntPref(POSTER_SEARCH.y, 0) };
    } catch (e) {}
    const bar = document.getElementById("ba-newtab-search");
    bar.style.setProperty("--ba-poster-search-x", `${search.x}vw`);
    bar.style.setProperty("--ba-poster-search-y", `${-search.y}vh`);
    measureTint();
    h.style.setProperty("--ba-poster-size", String(Math.max(50, Math.min(200, size)) / 100));
    h.style.setProperty("--ba-poster-font", font ? `"${font}"` : "ui-serif");
    h.style.setProperty("--ba-poster-weight", style.includes("bold") ? "700" : "400");
    h.style.setProperty("--ba-poster-slant", style.includes("italic") ? "italic" : "normal");
    h.style.setProperty("--ba-poster-under", style.includes("underline") ? "underline" : "none");
    h.style.setProperty("--ba-poster-align", align == "left" ? "left" : "center");
    // A font you picked keeps its own line height: Arabic ones are tall.
    h.style.setProperty("--ba-poster-line", font ? "normal" : "1.02");
    const lines = (text.trim() || "Wander freely.\nThe web is yours.").replace(/\\n/g, "\n").split("\n").slice(0, 2);
    h.replaceChildren(
      ...lines.map((line, i) => {
        const span = document.createElement("span");
        span.textContent = line;
        span.style.translate = places[i] ?? "";
        return span;
      })
    );
    const name = document.getElementById("ba-newtab-brand-name");
    if (name && !name.textContent) {
      try {
        name.textContent = Services.strings.createBundle("chrome://branding/locale/brand.properties").GetStringFromName("brandShortName");
      } catch (e) {
        name.textContent = "MYRA";
      }
    }
  }
  // Applied the moment the page starts (this script is in <head>), before
  // anything is drawn, so a new tab opens straight on its picture (10.36
  // recording): the browser keeps the picture ready in memory
  // (ZenUIManager), and the zoom-out starts with the page.
  function applySpecialNow() {
    const { on, url } = specialState();
    const root = document.documentElement;
    root.toggleAttribute("data-special", on);
    if (on) {
      root.style.setProperty("--ba-picture", `url("${url.replace(/"/g, "%22")}")`);
      try {
        applyTint(Services.prefs.getStringPref(SPECIAL_TINT, ""));
      } catch (e) {}
    } else {
      root.style.removeProperty("--ba-picture");
    }
    return { on, url };
  }
  applySpecialNow();
  // Shown without the browser's loading cover (a restored tab, a reload):
  // start the zoom-out on its own.
  setTimeout(() => document.documentElement.setAttribute("data-revealed", ""), PREVIEW ? 0 : 700);

  // Settings' wallpaper carousel (3.04 recording): the arrow pressed says
  // which way the next picture comes in (1 = from the right).
  let swipeDir = 0;
  function onSwipe(subject, topic, data) {
    swipeDir = data == "prev" ? -1 : 1;
  }
  function slidePicture(from, to, dir) {
    const box = document.getElementById("ba-newtab-picture");
    if (!box || from == to || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    box.querySelectorAll(".ba-newtab-slide").forEach(n => n.remove());
    const layer = url => {
      const n = document.createElement("div");
      n.className = "ba-newtab-slide";
      n.style.backgroundImage = `url("${url.replace(/"/g, "%22")}")`;
      box.append(n);
      return n;
    };
    const old = layer(from);
    const next = layer(to);
    const timing = { duration: 720, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "both" };
    old.animate([{ translate: "0 0", filter: "brightness(1)" }, { translate: `${-30 * dir}% 0`, filter: "brightness(0.6)" }], timing);
    next.animate([{ translate: `${100 * dir}% 0` }, { translate: "0 0" }], timing).finished.then(
      () => {
        old.remove();
        next.remove();
      },
      () => {}
    );
  }

  let shownPicture = "";
  function applySpecial() {
    const before = shownPicture;
    const { on, url } = applySpecialNow();
    shownPicture = on ? url : "";
    if (on && before && swipeDir && before != url) {
      slidePicture(before, url, swipeDir);
    }
    swipeDir = 0;
    if (on) {
      // Only to measure what is behind the search box.
      const probe = new Image();
      probe.onload = () => {
        specialImage = probe;
        measureTint();
      };
      probe.onerror = () => {
        document.documentElement.style.setProperty("--ba-picture", `url("${DEFAULT_PICTURE}")`);
      };
      probe.src = url;
    } else {
      specialImage = null;
    }
  }

  // The search box takes its colour from the picture behind it (8.23
  // recording), never the Master colour: the hue there is most of, counted by
  // how colourful each point is. A grey picture gives a grey.
  let specialImage = null;
  function applyTint(tint) {
    document.documentElement.style.setProperty("--ba-tint", tint);
  }
  function measureTint() {
    const box = document.getElementById("ba-newtab-search");
    if (!specialImage || !box) {
      return;
    }
    const r = box.getBoundingClientRect();
    const around = r.height * 2;
    const data = pictureUnder({ left: r.left, top: r.top - around, width: r.width, height: r.height + around * 2 }, 32);
    const hues = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
    const all = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      const [red, green, blue] = data.subarray(i, i + 3);
      const max = Math.max(red, green, blue);
      const chroma = max - Math.min(red, green, blue);
      const hue = !chroma ? 0 : max == red ? ((green - blue) / chroma + 6) % 6 : max == green ? (blue - red) / chroma + 2 : (red - green) / chroma + 4;
      for (const [sum, weight] of [[hues[Math.floor(hue * 2) % 12], chroma], [all, 1]]) {
        [red, green, blue].forEach((v, n) => (sum[n] += v * weight));
        sum[3] += weight;
      }
    }
    const main = hues.reduce((a, b) => (b[3] > a[3] ? b : a));
    const sum = main[3] > all[3] * 4 ? main : all;
    const tint = "#" + sum.slice(0, 3).map(v => Math.round(v / sum[3]).toString(16).padStart(2, "0")).join("");
    applyTint(tint);
    if (Services.prefs.getStringPref(SPECIAL_TINT, "") != tint) {
      Services.prefs.setStringPref(SPECIAL_TINT, tint);
    }
  }
  /** The picture's points behind a part of the page, as the page shows it (cover, centred). */
  function pictureUnder(part, size) {
    const scale = Math.max(innerWidth / specialImage.naturalWidth, innerHeight / specialImage.naturalHeight);
    const x = (part.left - (innerWidth - specialImage.naturalWidth * scale) / 2) / scale;
    const y = (part.top - (innerHeight - specialImage.naturalHeight * scale) / 2) / scale;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(specialImage, x, y, part.width / scale, part.height / scale, 0, 0, size, size);
    return ctx.getImageData(0, 0, size, size).data;
  }
  let measureTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(measureTimer);
    measureTimer = setTimeout(measureTint, 150);
  });

  window.addEventListener("DOMContentLoaded", () => {
    applySpecial();
    applyPosterText();
    applyTheme();
    applyPictureLook();
    try {
      Services.prefs.addObserver("zen.view.window.scheme", applyTheme);
      for (const pref of [SPECIAL, "zen.urlbar.replace-newtab", ...PICTURE_PREFS]) {
        Services.prefs.addObserver(pref, applySpecial);
      }
      Services.obs.addObserver(onSwipe, "core-wallpaper-swipe");
      for (const pref of POSTER_PREFS) {
        Services.prefs.addObserver(pref, applyPosterText);
      }
      for (const pref of [SPECIAL_BLUR, SPECIAL_DIM]) {
        Services.prefs.addObserver(pref, applyPictureLook);
      }
      window.addEventListener("unload", () => {
        Services.prefs.removeObserver("zen.view.window.scheme", applyTheme);
        for (const pref of [SPECIAL, "zen.urlbar.replace-newtab", ...PICTURE_PREFS]) {
          Services.prefs.removeObserver(pref, applySpecial);
        }
        Services.obs.removeObserver(onSwipe, "core-wallpaper-swipe");
        for (const pref of POSTER_PREFS) {
          Services.prefs.removeObserver(pref, applyPosterText);
        }
        for (const pref of [SPECIAL_BLUR, SPECIAL_DIM]) {
          Services.prefs.removeObserver(pref, applyPictureLook);
        }
      });
    } catch (e) {}

    if (PREVIEW) {
      return;
    }
    const input = document.getElementById("ba-newtab-input");
    const win = browserWindow();
    const urlbar = win?.gURLBar;

    // While the browser's search is open on top of this page, the page's
    // own words are hidden so there is only ever one box on screen.
    win?.gZenUIManager?.coreWarmSearch();
    const syncHandoff = () => {
      const open =
        !!urlbar?.hasAttribute("breakout-extend") &&
        win.gBrowser?.selectedBrowser?.contentDocument === document;
      const root = document.documentElement;
      if (!open && root.hasAttribute("data-handoff")) {
        // Coming back: the words of the box fade in (see the CSS).
        root.setAttribute("data-back", "");
        setTimeout(() => root.removeAttribute("data-back"), 300);
      }
      root.toggleAttribute("data-handoff", open);
      if (!open && document.hasFocus() && document.activeElement !== input) {
        input.focus({ preventScroll: true });
      }
    };
    if (urlbar) {
      const observer = new MutationObserver(syncHandoff);
      observer.observe(urlbar, {
        attributes: true,
        attributeFilter: ["breakout-extend"],
      });
      window.addEventListener("unload", () => observer.disconnect());
    }

    // The round button (4.02 recording): with words, it searches;
    // empty, it puts the cursor in the box.
    document.getElementById("ba-newtab-send").addEventListener("mousedown", event => {
      event.preventDefault();
      input.focus({ preventScroll: true });
      if (input.value) {
        handOff();
      }
    });
    const handOff = () => {
      const text = input.value;
      if (!text || !win?.gZenUIManager?.openCoreNewTabSearch) {
        return;
      }
      input.value = "";
      // The page's box stays until the browser's search is on screen in
      // its place (syncHandoff), so there is never a frame with no box
      // (10.52 recording).
      win.gZenUIManager.openCoreNewTabSearch(text);
    };
    input.addEventListener("input", handOff);

    // Clicking anywhere on the page keeps the cursor in the search box.
    window.addEventListener("mousedown", event => {
      if (event.target !== input) {
        event.preventDefault();
        input.focus({ preventScroll: true });
      }
    });

    window.addEventListener("focus", () => {
      if (!document.documentElement.hasAttribute("data-handoff")) {
        input.focus({ preventScroll: true });
      }
    });
    input.focus({ preventScroll: true });
  });
})();
