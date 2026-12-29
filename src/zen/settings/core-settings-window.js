/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The frame of the Settings window (the "Studio" look): the sections on top, the
 * logo card on the left, the section's pages in the side list. The pages come
 * from core-settings.js, which loads after this and calls it.
 */

"use strict";

var CoreSettingsShell = ({ appIconModule, buildSearchBox, canStep, CORE_ICONS, CORE_SECTIONS, coreSectionOf, coreSvg, current, el, expandPlugin, getPref, iconNode, myPluginsMenuGroup, pagesOf, pluginColor, pluginDetail, pluginGlyph, setPref, showPane, step, watchPref }) => {
const { AppConstants } = ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs");

// The window is a little bigger since 2 Dec 2026 (was 940 x 820, then 1020 x 880).
// It needs room for the preview beside the controls.
const COMMAND_SIZE = [1360, 840];

function buildRoomHead(pane) {
  let head = document.getElementById("ba-room-head");
  if (!head) {
    head = el("div", { id: "ba-room-head" });
    document.getElementById("ba-content").before(head);
  }
  head.replaceChildren(
    el(
      "div",
      { class: "ba-cmd-head-row" },
      el(
        "div",
        { class: "ba-cmd-head-text" },
        el("div", { class: "ba-cmd-crumb", text: coreSectionOf(pane).label }),
        el("h1", { text: pane.label }),
        el("p", { text: pane.about })
      ),
    ),
    el("div", { class: "ba-cmd-head-gap" })
  );
}

/**
 * The window opens big enough to show every page (940 x 820, or as tall as
 * the screen allows); an older, smaller saved size never makes it smaller.
 * It stays fully on the screen.
 */
function fitWindow() {
  try {
    const top = screen.availTop ?? 0;
    const left = screen.availLeft ?? 0;
    const [w, h] = COMMAND_SIZE;
    window.resizeTo(Math.min(w, screen.availWidth - 40), Math.min(h, screen.availHeight - 40));
    const offRight = window.screenX + window.outerWidth > left + screen.availWidth;
    const offBottom = window.screenY + window.outerHeight > top + screen.availHeight;
    if (offRight || offBottom || window.screenY < top) {
      window.moveTo(
        Math.max(left, left + (screen.availWidth - window.outerWidth) / 2),
        Math.max(top, top + (screen.availHeight - window.outerHeight) / 2)
      );
    }
  } catch (e) {}
}

// The brand mark (the same shape as the app icon), centred and scaled to
// 2 units tall: drawn by the logo card and the small mark next to the name.
const coreMarkShape = () => {
  const { CORE_MARK_PATH, CORE_MARK_SIZE } = appIconModule();
  const [w, h] = CORE_MARK_SIZE;
  return { d: CORE_MARK_PATH, transform: `scale(${2 / h}) translate(${-w / 2} ${-h / 2})`, w, h };
};

/** A page in the side list: nothing happens when it is open already. */
function openPage(pane) {
  if (pane != current()) {
    showPane(pane.id);
  }
}

/** The side list: every page of every section; coreSync shows one section's. */
function buildNav() {
  const nav = document.getElementById("ba-nav");
  nav.before(buildSearchBox());
  for (const section of CORE_SECTIONS) {
    for (const page of pagesOf(section, true)) {
      nav.append(
        el(
          "li",
          {
            class: "ba-nav-item ba-room-item",
            role: "tab",
            tabindex: "0",
            "data-pane": page.id,
            onclick: () => openPage(page),
            onkeydown: event => {
              if (event.key == "Enter" || event.key == " ") {
                openPage(page);
              }
            },
          },
          el("span", { class: "ba-room-chip" }, iconNode(page.icon)),
          el("span", { class: "ba-room-names" }, el("span", { class: "ba-room-name", text: page.label }), el("span", { class: "ba-room-hint", text: page.about }))
        )
      );
    }
  }
}

function buildCoreShell() {
  const settings = document.getElementById("ba-settings");
  const nav = document.getElementById("ba-nav");
  // Top bar: six section buttons, the search box on the right.
  const tabs = el("div", { id: "core-sections", role: "tablist" });
  for (const sec of CORE_SECTIONS) {
    tabs.append(
      el(
        "button",
        {
          class: "core-sec",
          role: "tab",
          "data-section": sec.id,
          onclick: () => {
            const search = document.getElementById("ba-search");
            // 12.59 recording: a click on the section you are already in
            // left the page redrawn; it now stays as it is.
            if (!search?.value && coreSectionOf(current()) == sec) {
              return;
            }
            if (search?.value) {
              search.value = "";
            }
            showPane(pagesOf(sec)[0].id);
          },
        },
        coreSvg(CORE_ICONS[sec.id]),
        el("span", { text: sec.label })
      )
    );
  }
  const top = el("div", { id: "core-top" }, el("div", { class: "core-top-gap" }), tabs, el("div", { class: "core-top-end" }));
  const searchWrap = document.querySelector(".ba-search-wrap");
  if (searchWrap) {
    top.lastChild.append(searchWrap);
  }
  // The side list's heading: number and name of the section.
  nav.before(el("div", { id: "core-rail-head" }, el("div", { class: "core-cap" }), el("h2", { class: "core-rail-title" })));
  document.getElementById("ba-sidebar").append(el("div", { class: "core-note", text: "Changes are saved as you make them." }));
  settings.prepend(top, buildCoreCard());
  // macOS's close / minimize / zoom buttons sit at the left of the top bar.
  const buttons = document.getElementById("ba-window-buttons");
  if (buttons) {
    top.firstChild.append(buttons);
  }
  const layoutObserver = { observe: () => coreSync(current()) };
  Services.prefs.addObserver("zen.tabs.vertical", layoutObserver);
  window.addEventListener("unload", () => Services.prefs.removeObserver("zen.tabs.vertical", layoutObserver), { once: true });
}

function buildCoreCard() {
  const canvas = el("canvas", { id: "core-mark" });
  const word = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  word.setAttribute("viewBox", "-1.2 -1.2 2.4 2.4");
  word.setAttribute("class", "core-smallmark");
  const mark = coreMarkShape();
  word.innerHTML = `<path fill="currentColor" transform="${mark.transform}" d="${mark.d}"/>`;
  let profile = "Default";
  try {
    profile = Services.dirsvc.get("ProfD", Ci.nsIFile).leafName.replace(/^[a-z0-9]+\./, "");
  } catch (e) {}
  const fact = (k, v) => el("div", { class: "core-fact" }, el("span", { text: k }), el("b", { text: v }));
  const update = el("button", { class: "core-btn", text: "Check for updates" });
  update.addEventListener("click", () => {
    try {
      window.openDialog("chrome://browser/content/aboutDialog.xhtml", "", "chrome,centerscreen,dependent");
    } catch (e) {
      console.error(e);
    }
  });
  const card = el(
    "aside",
    { id: "core-card" },
    el("div", { class: "core-stage" }, canvas),
    el("div", { class: "core-brand" }, el("div", { class: "core-word" }, word, el("b", { text: BRAND_NAME })), el("p", { text: "Everything comes together." })),
    el(
      "div",
      { class: "core-facts" },
      fact("Version", AppConstants.MOZ_APP_VERSION_DISPLAY ?? Services.appinfo.version),
      fact("Engine", "Gecko " + String(Services.appinfo.platformVersion).split(".")[0]),
      fact("Profile", profile),
      fact("Updates", "Manual")
    ),
    update,
    buildCoreStamp(mark, profile),
    buildCoreCardTools(() => startMark())
  );
  // The turning mark only runs while it is the card's look.
  let markStarted = false;
  const startMark = () => {
    if (!markStarted && document.documentElement.getAttribute("core-card-look") == "mark") {
      markStarted = true;
      requestAnimationFrame(() => runCoreMark(canvas));
    }
  };
  startMark();
  return card;
}

/* 2.14 / 2.23 recordings: a second look for the card. The whole card
   becomes a postage stamp (punched edges), a picture you can change in the
   middle and the same facts written the stamp's way under it. */
const CARD_LOOK_PREF = "core.settings.card-look";
const CARD_PICTURE_PREF = "core.settings.card-picture";
const CARD_VIDEO = /\.(mp4|m4v|mov|webm|ogv)$/i;
// The card's looks, in the order the look button goes through them; Glass
// (14 Dec 2026) uses the stamp's picture and facts, drawn another way.
const CARD_LOOKS = ["mark", "stamp", "glass"];

function applyCardLook() {
  const look = getPref(CARD_LOOK_PREF, "mark");
  document.documentElement.setAttribute("core-card-look", CARD_LOOKS.includes(look) ? look : "mark");
}

function buildCoreStamp(mark, profile) {
  const now = new Date();
  const two = n => String(n).padStart(2, "0");
  const date = el("div", { class: "core-stamp-date" });
  for (const part of [two(now.getDate()), two(now.getMonth() + 1), two(now.getFullYear() % 100)]) {
    date.append(el("span", { text: part }));
  }
  const pic = el("div", { class: "core-stamp-pic" });
  // A picture or (2.38 recording) a video, which plays on a loop, muted.
  const drawPicture = () => {
    const path = getPref(CARD_PICTURE_PREF, "");
    if (path) {
      const video = CARD_VIDEO.test(path);
      const media = video
        ? el("video", { class: "core-stamp-img", muted: "", loop: "", autoplay: "", playsinline: "" })
        : el("img", { class: "core-stamp-img", alt: "" });
      if (video) {
        media.muted = true;
        media.defaultMuted = true;
      }
      media.src = PathUtils.toFileURI(path);
      media.addEventListener("error", () => pic.replaceChildren(coreStampScene(mark), date), { once: true });
      pic.replaceChildren(media, date);
      if (video) {
        media.play().catch(() => {});
      }
    } else {
      pic.replaceChildren(coreStampScene(mark), date);
    }
  };
  drawPicture();
  // 2.32 recording: a soft light follows the pointer over the picture and
  // fades away when it leaves.
  pic.addEventListener("mousemove", event => {
    const r = pic.getBoundingClientRect();
    pic.style.setProperty("--lx", `${event.clientX - r.left}px`);
    pic.style.setProperty("--ly", `${event.clientY - r.top}px`);
  });
  const fact = (k, v) => el("div", { class: "core-stamp-fact" }, el("span", { text: k }), el("b", { text: v }));
  const update = el("button", { type: "button", class: "core-stamp-btn", text: "Check for updates" });
  update.addEventListener("click", () => {
    try {
      window.openDialog("chrome://browser/content/aboutDialog.xhtml", "", "chrome,centerscreen,dependent");
    } catch (e) {
      console.error(e);
    }
  });
  const stamp = el(
    "div",
    { class: "core-stamp" },
    pic,
    el(
      "div",
      { class: "core-stamp-head" },
      el("div", { class: "core-stamp-name" }, el("b", { text: BRAND_NAME }), el("span", { text: "Browser" })),
      el("div", { class: "core-stamp-sign" }, el("span", { text: "Everything" }), el("b", { text: "\u2665 together" }))
    ),
    el(
      "div",
      { class: "core-stamp-facts" },
      fact("Version", AppConstants.MOZ_APP_VERSION_DISPLAY ?? Services.appinfo.version),
      fact("Engine", "Gecko " + String(Services.appinfo.platformVersion).split(".")[0]),
      fact("Profile", profile),
      fact("Updates", "Manual")
    ),
    update
  );
  // 2.38 recording: a click answers where it lands, a ripple from that
  // spot and the stamp gives a little, like pressing on paper.
  stamp.addEventListener("pointerdown", event => {
    if (event.button != 0 || event.target.closest("button, a, input")) {
      return;
    }
    const r = stamp.getBoundingClientRect();
    const onPicture = !!event.target.closest(".core-stamp-pic");
    const size = Math.hypot(r.width, r.height) * 0.9;
    const ripple = el("span", { class: "core-stamp-ripple" });
    ripple.toggleAttribute("paper", !onPicture);
    ripple.style.cssText = `left:${event.clientX - r.left - size / 2}px;top:${event.clientY - r.top - size / 2}px;width:${size}px;height:${size}px`;
    stamp.append(ripple);
    ripple.animate([{ transform: "scale(0)", opacity: 1 }, { transform: "scale(1)", opacity: 0 }], {
      duration: 700,
      easing: "cubic-bezier(0.2, 0.7, 0.3, 1)",
    }).finished.then(() => ripple.remove(), () => ripple.remove());
    const ox = ((event.clientX - r.left) / r.width) * 100;
    const oy = ((event.clientY - r.top) / r.height) * 100;
    stamp.style.transformOrigin = `${ox}% ${oy}%`;
    stamp.animate([{ transform: "none" }, { transform: "scale(0.975)", offset: 0.28 }, { transform: "scale(1.008)", offset: 0.66 }, { transform: "none" }], {
      duration: 460,
      easing: "ease-out",
    });
  });
  const watch = { observe: (subject, topic, name) => (name == CARD_PICTURE_PREF ? drawPicture() : applyCardLook()) };
  Services.prefs.addObserver(CARD_LOOK_PREF, watch);
  Services.prefs.addObserver(CARD_PICTURE_PREF, watch);
  window.addEventListener("unload", () => {
    Services.prefs.removeObserver(CARD_LOOK_PREF, watch);
    Services.prefs.removeObserver(CARD_PICTURE_PREF, watch);
  }, { once: true });
  applyCardLook();
  return stamp;
}

/**
 * Switching looks: the card turns over and the other look is on its back
 * (2.32 recording: the drop-and-fade was not liked). Half a turn to its
 * edge, the look changes there, then the other half.
 */
function switchCardLook(next, onMark) {
  const card = document.getElementById("core-card");
  if (!card || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    setPref(CARD_LOOK_PREF, next);
    if (next == "mark") {
      onMark();
    }
    return;
  }
  if (card.getAnimations().some(a => a.id == "core-card-flip")) {
    return;
  }
  const first = card.animate(
    [{ transform: "perspective(1400px) rotateY(0deg)" }, { transform: "perspective(1400px) rotateY(90deg) scale(0.97)" }],
    { duration: 200, easing: "cubic-bezier(0.5, 0, 0.9, 0.5)", fill: "forwards", id: "core-card-flip" }
  );
  first.finished.then(() => {
    setPref(CARD_LOOK_PREF, next);
    if (next == "mark") {
      onMark();
    }
    const second = card.animate(
      [{ transform: "perspective(1400px) rotateY(-90deg) scale(0.97)" }, { transform: "perspective(1400px) rotateY(0deg)" }],
      { duration: 300, easing: "cubic-bezier(0.15, 0.6, 0.3, 1)", fill: "forwards", id: "core-card-flip" }
    );
    first.cancel();
    second.finished.then(() => second.cancel(), () => {});
  }, () => {});
}

/** The stamp's own picture until you choose one: a sign with the mark. */
function coreStampScene(mark) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 200 180");
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  svg.setAttribute("class", "core-stamp-scene");
  svg.innerHTML = `
    <rect width="200" height="180" fill="#94aed3"/>
    <rect y="96" width="200" height="84" fill="#a9c0df"/>
    <path d="M0 92h120c10 0 10 6 20 6h60v4H0z" fill="#b9cbe6"/>
    <path d="M118 58h82v3h-82z" fill="#a7bddd"/>
    <circle cx="36" cy="150" r="20" fill="#2f7a5c"/><rect x="14" y="128" width="16" height="52" rx="8" fill="#3e8f63"/>
    <path d="M40 180c0-30 8-48 12-48s12 18 12 48z" fill="#1f5d52"/>
    <circle cx="170" cy="142" r="26" fill="#63a83f"/><circle cx="150" cy="150" r="22" fill="#1f5d52"/>
    <rect x="166" y="150" width="4" height="30" fill="#8a5a3c"/>
    <rect x="96" y="104" width="8" height="76" fill="#4b4f68"/>
    <circle cx="100" cy="86" r="34" fill="#ec3f4a"/>
    <circle cx="100" cy="86" r="22" fill="#f4f1ea"/>
    <path fill="#2b3a7a" transform="translate(100 86) scale(15) ${mark.transform}" d="${mark.d}"/>
    <path d="M104 43l22 9-3 3-21-4z" fill="#e9ecf3"/>
    <ellipse cx="99" cy="45" rx="13" ry="8.5" fill="#ffffff"/>
    <circle cx="89" cy="36" r="6" fill="#ffffff"/>
    <path d="M90 41c4 4 12 4 15 1-3 6-11 9-17 5z" fill="#ffffff"/>
    <path d="M96 43c6-3 14-2 19 3-6 2-13 2-19-3z" fill="#e3e7ef"/>
    <path d="M83.5 35.5l-4.5 1.6 4.6 1.2z" fill="#f29a3a"/>
    <circle cx="87.6" cy="34.6" r="1" fill="#2b2b33"/>
    <path d="M97 53v1.6M101 53v1.6" stroke="#f29a3a" stroke-width="1.4" stroke-linecap="round"/>`;
  return svg;
}

/** Two small buttons on the card: its look, and the stamp's picture. */
function buildCoreCardTools(onMark) {
  const look = el("button", { type: "button", class: "core-card-tool", title: "Change the card's look" });
  look.append(coreSvg('<path d="M17 2.5l3.5 3.5L17 9.5"/><path d="M3.5 11V9a3 3 0 0 1 3-3h14"/><path d="M7 21.5L3.5 18 7 14.5"/><path d="M20.5 13v2a3 3 0 0 1-3 3h-14"/>'));
  look.addEventListener("click", () => {
    const now = document.documentElement.getAttribute("core-card-look");
    switchCardLook(CARD_LOOKS[(CARD_LOOKS.indexOf(now) + 1) % CARD_LOOKS.length], onMark);
  });
  const picture = el("button", { type: "button", class: "core-card-tool core-card-picture", title: "Change the card's picture or video" });
  picture.append(coreSvg('<rect x="2.5" y="4.5" width="15" height="15" rx="3.5"/><path d="M2.5 15.5l3.8-3.8a1.8 1.8 0 0 1 2.5 0l4.7 4.7"/><circle cx="8" cy="9" r="1.3"/><path d="M17.5 10l4-2.4v8.8l-4-2.4"/>'));
  picture.addEventListener("click", () => {
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext, "Choose a picture or a video for the stamp", Ci.nsIFilePicker.modeOpen);
    fp.appendFilter("Pictures and videos", "*.png; *.jpg; *.jpeg; *.webp; *.gif; *.avif; *.heic; *.mp4; *.m4v; *.mov; *.webm; *.ogv");
    fp.appendFilters(Ci.nsIFilePicker.filterImages | Ci.nsIFilePicker.filterVideo);
    fp.open(async result => {
      if (result != Ci.nsIFilePicker.returnOK || !fp.file) {
        return;
      }
      try {
        // 2.38 recording: a new choice did not always show. Each one now
        // gets its own file name (the same name, written over, left the
        // setting unchanged, so the card was never told); the last one is
        // removed once the new one is in place.
        const ext = (fp.file.leafName.match(/\.[a-z0-9]+$/i)?.[0] ?? ".png").toLowerCase();
        const target = PathUtils.join(PathUtils.profileDir, `core-card-picture-${Date.now()}${ext}`);
        const old = getPref(CARD_PICTURE_PREF, "");
        await IOUtils.copy(fp.file.path, target);
        setPref(CARD_PICTURE_PREF, target);
        if (old && old != target && PathUtils.filename(old).startsWith("core-card-picture")) {
          await IOUtils.remove(old, { ignoreAbsent: true });
        }
      } catch (e) {
        console.error(e);
      }
    });
  });
  // Right-click the picture button: back to the stamp's own picture.
  picture.addEventListener("contextmenu", event => {
    event.preventDefault();
    const old = getPref(CARD_PICTURE_PREF, "");
    Services.prefs.clearUserPref(CARD_PICTURE_PREF);
    if (old && PathUtils.filename(old).startsWith("core-card-picture")) {
      IOUtils.remove(old, { ignoreAbsent: true }).catch(() => {});
    }
  });
  return el("div", { class: "core-card-tools" }, picture, look);
}

/**
 * The browser's mark drawn with letters and numbers, turning in 3D. It is
 * drawn on its own thread (core-mark-worker.js): drawn here, every picture of
 * it made the whole window be built again and pages stuttered (4.36 recording).
 */
function runCoreMark(cv) {
  const worker = new Worker("chrome://browser/content/zen-components/windows/core-mark-worker.js");
  const canvas = cv.transferControlToOffscreen();
  const { d, w, h } = coreMarkShape();
  const root = document.documentElement;
  const view = () => ({
    width: cv.clientWidth,
    height: cv.clientHeight,
    dpr: window.devicePixelRatio || 1,
    // The logo colour (lime, or the Master colour: 7.54 recording).
    ink: getComputedStyle(cv).color,
    lightMode: root.hasAttribute("core-light"),
  });
  worker.postMessage(
    {
      canvas,
      mark: { d, w, h },
      glyphs: BRAND_NAME.toUpperCase() + "0123456789",
      quiet: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      view: view(),
    },
    [canvas]
  );
  const tell = () => worker.postMessage({ view: view() });
  new ResizeObserver(tell).observe(cv);
  // Light or dark, and the Master colour, are all set on the root.
  new MutationObserver(tell).observe(root, { attributes: true });
}

/** Shows the open page's section: its button, its pages, its heading. */
function coreSync(pane) {
  const coreSection = coreSectionOf(pane);
  for (const b of document.querySelectorAll(".core-sec")) {
    b.setAttribute("aria-selected", b.dataset.section == coreSection.id);
  }
  const pages = pagesOf(coreSection).map(page => page.id);
  for (const item of document.querySelectorAll("#ba-nav .ba-room-item")) {
    // Its own attribute: other code sets "hidden" on these items.
    item.toggleAttribute("core-off", !pages.includes(item.dataset.pane));
  }
  const i = CORE_SECTIONS.indexOf(coreSection);
  document.querySelector("#core-rail-head .core-cap").textContent = `0${i + 1} / 0${CORE_SECTIONS.length}`;
  document.querySelector("#core-rail-head .core-rail-title").textContent = coreSection.label;
}

/** The ruler slider; the number shows above the handle only while dragging. */
function sliderFace() {
  const track = el("div", { class: "my-ruler" }, ...Array.from({ length: 31 }, () => el("i")));
  const handle = el("div", { class: "my-handle" });
  const tip = el("div", { class: "my-tip" });
  return {
    nodes: [track, handle, tip],
    paint(f, text) {
      [...track.children].forEach((t, i) => t.classList.toggle("lit", i / 30 <= f + 1e-6));
      handle.style.left = tip.style.left = f * 100 + "%";
      tip.textContent = text;
    },
  };
}

/** The same ruler over a native range input (its lit part follows --f). */
function rangeFace(wrap) {
  const tip = el("span", { class: "core-tip" });
  return {
    nodes: [tip],
    paint(f, text) {
      wrap.style.setProperty("--f", f);
      tip.textContent = text;
    },
  };
}

/** Every plugin as a tile; the settings of the chosen one are under them. */
function pluginsPage(plugins, wanted) {
  const list = el("div", { class: "my-pl-list", role: "tablist", "aria-label": "Plugins" });
  const box = el("div", { class: "my-pl" }, list);
  const open = plugin => {
    // 11.29 recording: a click on the plugin already shown redrew its card.
    if (list.querySelector("[on-page]")?.dataset.plugin == plugin.id) {
      return;
    }
    setPref("core.settings.last-plugin", plugin.id);
    for (const item of list.querySelectorAll(".my-pl-item")) {
      item.toggleAttribute("on-page", item.dataset.plugin == plugin.id);
      item.setAttribute("aria-selected", String(item.dataset.plugin == plugin.id));
    }
    const detail = pluginDetail(plugin);
    box.replaceChildren(list, detail);
    detail.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" });
  };
  for (const plugin of plugins) {
    const dot = el("span", { class: "my-pl-dot" });
    const item = el("button", { type: "button", role: "tab", class: "my-pl-item", "data-plugin": plugin.id }, el("span", { class: "my-pl-glow" }), el("span", { class: "my-pl-tile" }, pluginGlyph(plugin.id, "my-pl-g")), el("span", { class: "my-pl-name", text: plugin.title }), dot);
    item.style.setProperty("--pc", pluginColor(plugin));
    item.addEventListener("click", () => open(plugin));
    const sync = () => {
      const on = !!getPref(plugin.pref, true);
      item.toggleAttribute("plugin-off", !on);
      dot.title = on ? "On" : "Off";
    };
    sync();
    watchPref(plugin.pref, sync);
    list.append(item);
  }
  list.append(el("div", { class: "my-pl-soon" }, el("span", { class: "my-pl-soon-plus" }), el("span", { text: "More coming" })));
  open(wanted ?? plugins.find(p => p.id == getPref("core.settings.last-plugin", "shield")) ?? plugins[0]);
  return [myPluginsMenuGroup(), box];
}

function pageHead(section, title, sub) {
  return el("header", { class: "my-page-head" }, el("div", { class: "my-crumb", text: section }), el("h1", { text: title }), el("p", { text: sub }));
}

/** A page is on screen: its place in the side list, its title, its way in. */
function shown(pane, { own }) {
  for (const item of document.querySelectorAll(".ba-nav-item")) {
    const selected = item.dataset.pane == pane.id;
    item.toggleAttribute("selected", selected);
    item.setAttribute("aria-selected", selected);
  }
  document.getElementById("ba-title").textContent = pane.label;
  document.getElementById("ba-titlebar-space").setAttribute("data-title", pane.label);
  document.getElementById("ba-main").toggleAttribute("my-page", own);
  buildRoomHead(pane);
  document.getElementById("ba-back").disabled = !canStep(-1);
  document.getElementById("ba-forward").disabled = !canStep(1);
  const content = document.getElementById("ba-content");
  content.scrollTop = 0;
  content.classList.remove("ba-enter");
  void content.offsetWidth;
  content.classList.add("ba-enter");
  // 10.17 recording: a page that takes a while to build (Top Bar) showed
  // up at once, its underline too: their animations' clocks start before
  // the build, so they were nearly over by the first frame. Hold them at
  // their start until that frame, then play them.
  try {
    const anims = [...content.getAnimations(), ...(document.getElementById("ba-room-head")?.getAnimations({ subtree: true }) ?? [])].filter(a => a.animationName);
    for (const a of anims) {
      a.pause();
      a.currentTime = 0;
    }
    // Start them from now (play() alone took the frame clock from before
    // the build, and they jumped ahead again).
    requestAnimationFrame(() =>
      anims.forEach(a => {
        try {
          // Its first state until it starts (no flash of the end state).
          a.effect?.updateTiming({ fill: "backwards" });
          a.startTime = performance.now();
        } catch (e) {
          a.play();
        }
      })
    );
  } catch (e) {}
  coreSync(pane);
}

function searching(query) {
  document.getElementById("ba-title").textContent = "Search";
  document.getElementById("ba-room-head").replaceChildren(el("div", { class: "ba-room-title" }, el("h1", { text: "Search" }), el("p", { text: `Settings that match \u201c${query}\u201d` })));
  document.querySelector(".ba-nav-item[selected]")?.removeAttribute("selected");
  document.getElementById("ba-content").scrollTop = 0;
}

function build() {
  fitWindow();
  buildNav();
  buildCoreShell();
  document.getElementById("ba-back").addEventListener("click", () => step(-1));
  document.getElementById("ba-forward").addEventListener("click", () => step(1));
  // Cmd+W / Escape close the window, like any macOS settings window. An
  // Escape that already closed something (the colour picker) stops there.
  window.addEventListener("keydown", event => {
    if (
      (event.key == "Escape" && !event.defaultPrevented) ||
      (event.key == "w" && (AppConstants.platform == "macosx" ? event.metaKey : event.ctrlKey))
    ) {
      window.close();
    }
  });
  // Other windows can open a page here, e.g. from the sidebar's menu.
  window.coreOpenPane = (pane, expand = null) => {
    expandPlugin(expand);
    showPane(pane);
  };
  const { pane, expand } = window.arguments[0].wrappedJSObject;
  window.coreOpenPane(pane || "general", expand);
}

return { build, pageHead, pluginsPage, rangeFace, searching, shown, sliderFace };
};
