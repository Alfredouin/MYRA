/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* Impressive Tab (4 Dec 2026, 14.34 recording): one tab that is a big
 * canvas of live pages. Each page is a real browser you can use; drag it by
 * its top bar, resize it from any edge (the page reflows to the new size),
 * move around the canvas and zoom. Every page stays active at the same time.
 *
 * Boards are kept in the profile, in core-impressive.json:
 *   { boards: [{ id, name, view: {x, y, z}, panels: [{ id, url, x, y, w, h, zoom }] }] }
 * The tab's address says which board: core-impressive.html#<board id>. */

"use strict";

// The XUL <browser> element needs its custom element in this HTML page.
if (new URLSearchParams(location.search).has("host")) {
  Services.scriptloader.loadSubScript("chrome://global/content/customElements.js", window);
}
// Separate device and VPN (2.36 PM recording, 17 Dec 2026).
const { CoreSuperTab, TOR_COUNTRIES } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreSuperTab.sys.mjs");

const FILE = PathUtils.join(PathUtils.profileDir, "core-impressive.json");
const $ = s => document.querySelector(s);
const uid = () => Services.uuid.generateUUID().toString().slice(1, 9);
const MIN_W = 280;
const MIN_H = 200;
const GAP = 16;

let store = { boards: [] };
let board = null;
const view = { x: 40, y: 80, z: 1 };
const live = new Map(); // panel id -> { panel, node, browser, title, icon }

/* ---------- saving ---------- */

async function load() {
  try {
    const json = await IOUtils.readJSON(FILE);
    if (Array.isArray(json?.boards)) {
      store = json;
    }
  } catch (e) {}
}
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    board.view = { ...view };
    for (const { panel, browser } of live.values()) {
      const url = browser.currentURI?.spec;
      if (url && url != "about:blank") {
        panel.url = url;
      }
    }
    IOUtils.writeJSON(FILE, store, { tmpPath: FILE + ".tmp" }).catch(e => console.error("Impressive Tab: save", e));
  }, 400);
}

/* ---------- helpers ---------- */

function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) {
      continue;
    }
    if (k == "text") {
      n.textContent = v;
    } else if (k.startsWith("on")) {
      n.addEventListener(k.slice(2), v);
    } else {
      n.setAttribute(k, v);
    }
  }
  n.append(...kids.flat().filter(k => k != null));
  return n;
}

function toURL(text) {
  text = text.trim();
  if (!text) {
    return null;
  }
  if (/^[a-z]+:\/\//i.test(text) || text.startsWith("about:")) {
    return text;
  }
  if (/^[^\s]+\.[a-z]{2,}(\/.*)?$/i.test(text) || text.startsWith("localhost")) {
    return "https://" + text;
  }
  return "https://www.google.com/search?q=" + encodeURIComponent(text);
}
const hostOf = url => {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch (e) {
    return url;
  }
};

/* ---------- the canvas ---------- */

// 18 Dec 2026 (10.02 recording): moving the canvas lagged. The dots' size
// and place were set on <body>, so every step restyled the whole page and
// every frame around the pages; they are now set on the dots' own layer.
// Pages far off screen stop drawing (their scripts keep running) and start
// again before they come into view.
function applyView(animate = false) {
  const world = $("#world");
  world.classList.toggle("glide", animate);
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`;
  $("#zoom-level").textContent = Math.round(view.z * 100) + "%";
  const dots = $("#dots").style;
  dots.backgroundSize = `${22 * view.z}px ${22 * view.z}px`;
  dots.backgroundPosition = `${view.x}px ${view.y}px`;
  showNearPages();
  save();
}

let nearTimer = 0;
function showNearPages() {
  clearTimeout(nearTimer);
  nearTimer = setTimeout(() => {
    const margin = Math.max(innerWidth, innerHeight);
    for (const { panel, browser } of live.values()) {
      const left = panel.x * view.z + view.x;
      const top = panel.y * view.z + view.y;
      const near = left < innerWidth + margin && left + panel.w * view.z > -margin && top < innerHeight + margin && top + panel.h * view.z > -margin;
      const tab = browser.frameLoader?.remoteTab;
      if (tab && tab.renderLayers != near) {
        tab.renderLayers = near;
      }
    }
  }, 60);
}

function zoomAt(factor, cx = innerWidth / 2, cy = innerHeight / 2, animate = false) {
  const z = Math.min(2, Math.max(0.2, view.z * factor));
  view.x = cx - ((cx - view.x) * z) / view.z;
  view.y = cy - ((cy - view.y) * z) / view.z;
  view.z = z;
  applyView(animate);
}

function fitAll(animate = true) {
  const panels = board.panels;
  if (!panels.length) {
    Object.assign(view, { x: 40, y: 80, z: 1 });
    applyView(animate);
    return;
  }
  const minX = Math.min(...panels.map(p => p.x));
  const minY = Math.min(...panels.map(p => p.y));
  const maxX = Math.max(...panels.map(p => p.x + p.w));
  const maxY = Math.max(...panels.map(p => p.y + p.h));
  const top = 76;
  const z = Math.min(1, (innerWidth - 48) / (maxX - minX), (innerHeight - top - 24) / (maxY - minY));
  view.z = Math.max(0.2, z);
  view.x = (innerWidth - (maxX - minX) * view.z) / 2 - minX * view.z;
  view.y = top + (innerHeight - top - 24 - (maxY - minY) * view.z) / 2 - minY * view.z;
  applyView(animate);
}

/** Side by side, filling the screen's height (like the recording). */
function tile() {
  const ps = board.panels;
  if (!ps.length) {
    return;
  }
  const top = 76;
  const hgt = innerHeight - top - 24;
  const w = Math.max(MIN_W, (innerWidth - 48 - GAP * (ps.length - 1)) / ps.length);
  ps.forEach((p, i) => Object.assign(p, { x: i * (w + GAP), y: 0, w, h: hgt }));
  layoutAll(true);
  Object.assign(view, { x: 24, y: top, z: 1 });
  if (24 + ps.length * (w + GAP) > innerWidth) {
    fitAll(true);
  } else {
    applyView(true);
  }
}

function grid() {
  const ps = board.panels;
  if (!ps.length) {
    return;
  }
  const cols = Math.ceil(Math.sqrt(ps.length));
  const rows = Math.ceil(ps.length / cols);
  const top = 76;
  const w = (innerWidth - 48 - GAP * (cols - 1)) / cols;
  const hgt = (innerHeight - top - 24 - GAP * (rows - 1)) / rows;
  ps.forEach((p, i) => Object.assign(p, { x: (i % cols) * (w + GAP), y: Math.floor(i / cols) * (hgt + GAP), w: Math.max(MIN_W, w), h: Math.max(MIN_H, hgt) }));
  layoutAll(true);
  Object.assign(view, { x: 24, y: top, z: 1 });
  applyView(true);
}

/**
 * Tidy (2.36 PM recording, 17 Dec 2026): the same layout, with every gap the
 * same. The pages are read as columns and rows (a cut runs between them),
 * each keeps its share of the space it had, and the whole stays where it was.
 */
function tidy() {
  const ps = board.panels;
  if (ps.length < 2) {
    return;
  }
  const box = {
    x: Math.min(...ps.map(p => p.x)),
    y: Math.min(...ps.map(p => p.y)),
  };
  box.w = Math.max(...ps.map(p => p.x + p.w)) - box.x;
  box.h = Math.max(...ps.map(p => p.y + p.h)) - box.y;
  // Groups along one axis: a new group starts where a page begins past the
  // end of the ones before it (a little overlap still counts as a gap).
  const cut = (list, pos, size) => {
    const sorted = [...list].sort((a, b) => a[pos] - b[pos]);
    const groups = [[sorted[0]]];
    let end = sorted[0][pos] + sorted[0][size];
    for (const p of sorted.slice(1)) {
      if (p[pos] >= end - Math.min(120, p[size] * 0.3)) {
        groups.push([p]);
      } else {
        groups.at(-1).push(p);
      }
      end = Math.max(end, p[pos] + p[size]);
    }
    return groups;
  };
  const span = (g, pos, size) => Math.max(...g.map(p => p[pos] + p[size])) - Math.min(...g.map(p => p[pos]));
  const fill = (list, area) => {
    if (list.length == 1) {
      Object.assign(list[0], area);
      return;
    }
    for (const [pos, size] of [["x", "w"], ["y", "h"]]) {
      const groups = cut(list, pos, size);
      if (groups.length < 2) {
        continue;
      }
      const room = area[size] - GAP * (groups.length - 1);
      const total = groups.reduce((t, g) => t + span(g, pos, size), 0);
      let at = area[pos];
      for (const g of groups) {
        const length = (room * span(g, pos, size)) / total;
        fill(g, { ...area, [pos]: at, [size]: length });
        at += length + GAP;
      }
      return;
    }
    // Pages piled on each other: no rows or columns to keep, so they stay.
  };
  fill(ps, box);
  layoutAll(true);
}

function layoutAll(animate) {
  for (const l of live.values()) {
    place(l, animate);
  }
  save();
}

function place({ panel, node }, animate = false) {
  node.classList.toggle("glide", animate);
  node.style.left = panel.x + "px";
  node.style.top = panel.y + "px";
  node.style.width = panel.w + "px";
  node.style.height = panel.h + "px";
  if (animate) {
    setTimeout(() => node.classList.remove("glide"), 450);
  }
}

/* ---------- panels ---------- */

let topZ = 1;
function focusPanel(l) {
  for (const o of live.values()) {
    o.node.classList.toggle("active", o == l);
  }
  l.node.style.zIndex = String(++topZ);
}

function addPanel(panel, { animate = true } = {}) {
  const title = h("span", { class: "p-title", text: hostOf(panel.url) });
  const icon = h("img", { class: "p-icon", alt: "", src: "chrome://global/skin/icons/defaultFavicon.svg" });
  const urlField = h("input", { class: "p-url", spellcheck: "false", value: panel.url });
  const zoomLabel = h("span", { class: "p-zoom", text: Math.round((panel.zoom || 1) * 100) + "%" });
  const head = h(
    "div",
    { class: "p-head" },
    h("div", { class: "p-nav" }, h("button", { title: "Back", text: "‹", "data-act": "back" }), h("button", { title: "Forward", text: "›", "data-act": "fwd" }), h("button", { title: "Reload", text: "↻", "data-act": "reload" })),
    icon,
    h("div", { class: "p-label" }, title, urlField),
    h(
      "div",
      { class: "p-tools" },
      h("button", { title: "Smaller text", text: "−", "data-act": "zout" }),
      zoomLabel,
      h("button", { title: "Bigger text", text: "+", "data-act": "zin" }),
      h("button", { title: "Open as a normal tab", text: "↗", "data-act": "pop" }),
      h("button", { title: "Fill the screen / back", text: "⤢", "data-act": "max" }),
      h("button", { class: "close", title: "Remove from this Super Tab", text: "✕", "data-act": "close" })
    )
  );
  const body = h("div", { class: "p-body" });
  const node = h("section", { class: "panel" + (animate ? " born" : "") }, head, body, ...["n", "s", "e", "w", "ne", "nw", "se", "sw"].map(d => h("div", { class: "rs rs-" + d, "data-dir": d })));
  $("#world").append(node);

  const browser = document.createXULElement("browser");
  for (const [k, v] of Object.entries({
    type: "content",
    remote: "true",
    maychangeremoteness: "true",
    messagemanagergroup: "browsers",
    manualactiveness: "true",
    autocompletepopup: "PopupAutoComplete",
  })) {
    browser.setAttribute(k, v);
  }
  // A separate device's pages live in its own container (set before the
  // browser is attached; it can't change after).
  if (board.device?.on) {
    browser.setAttribute("usercontextid", String(CoreSuperTab.deviceOf(board).id));
  }
  body.append(browser);
  CoreSuperTab.dressPage(browser, board);
  browser.docShellIsActive = true; // every page stays live, not just the focused one
  const l = { panel, node, browser, title, icon, urlField, zoomLabel, dressed: browser.browsingContext };
  live.set(panel.id, l);
  place(l);
  // Through the VPN from the very first request.
  route();

  const go = url => {
    try {
      browser.fixupAndLoadURIString(url, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    } catch (e) {
      browser.loadURI(Services.io.newURI(url), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
    }
  };
  go(panel.url);
  if (panel.zoom && panel.zoom != 1) {
    setTimeout(() => browser.browsingContext && (browser.browsingContext.fullZoom = panel.zoom), 800);
  }

  // Title, icon and address follow the page.
  const refresh = () => {
    if (!browser.isConnected) {
      return;
    }
    // A page that moved to a new browsing context is dressed again.
    if (l.dressed != browser.browsingContext) {
      l.dressed = browser.browsingContext;
      CoreSuperTab.dressPage(browser, board);
    }
    const url = browser.currentURI?.spec || panel.url;
    const t = browser.contentTitle || hostOf(url);
    if (title.textContent != t) {
      title.textContent = t;
    }
    const src = /^https?:/.test(url) ? "page-icon:" + url : "chrome://global/skin/icons/defaultFavicon.svg";
    if (icon.dataset.src != src) {
      icon.dataset.src = src;
      icon.src = src;
    }
    if (document.activeElement != urlField) {
      urlField.value = url;
    }
    if (url != "about:blank" && url != panel.url) {
      panel.url = url;
      save();
    }
    node.classList.toggle("loading", !!browser.webProgress?.isLoadingDocument);
  };
  l.timer = setInterval(refresh, 700);
  icon.addEventListener("error", () => (icon.src = "chrome://global/skin/icons/defaultFavicon.svg"));

  head.addEventListener("click", e => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) {
      return;
    }
    e.stopPropagation();
    const bc = browser.browsingContext;
    if (act == "back") {
      browser.goBack();
    } else if (act == "fwd") {
      browser.goForward();
    } else if (act == "reload") {
      browser.reload();
    } else if (act == "zin" || act == "zout") {
      panel.zoom = Math.round(Math.min(3, Math.max(0.3, (panel.zoom || 1) + (act == "zin" ? 0.1 : -0.1))) * 10) / 10;
      if (bc) {
        bc.fullZoom = panel.zoom;
      }
      zoomLabel.textContent = Math.round(panel.zoom * 100) + "%";
      save();
    } else if (act == "pop") {
      const w = Services.wm.getMostRecentWindow("navigator:browser");
      w?.gBrowser.addTrustedTab(browser.currentURI?.spec || panel.url, { inBackground: false });
    } else if (act == "max") {
      toggleMax(l);
    } else if (act == "close") {
      removePanel(l);
    }
  });
  urlField.addEventListener("keydown", e => {
    if (e.key == "Enter") {
      const url = toURL(urlField.value);
      if (url) {
        go(url);
        urlField.blur();
      }
    } else if (e.key == "Escape") {
      urlField.value = browser.currentURI?.spec || panel.url;
      urlField.blur();
    }
  });
  urlField.addEventListener("focus", () => urlField.select());
  title.addEventListener("click", () => urlField.focus());

  // Drag by the top bar; resize from any edge or corner.
  head.addEventListener("pointerdown", e => {
    if (e.button != 0 || e.target.closest("button, input")) {
      return;
    }
    if (l.maxed) {
      toggleMax(l);
    }
    drag(e, node, (dx, dy, start) => {
      panel.x = start.x + dx / view.z;
      panel.y = start.y + dy / view.z;
      place(l);
    }, { x: panel.x, y: panel.y });
  });
  head.addEventListener("dblclick", e => !e.target.closest("button, input") && toggleMax(l));
  node.querySelectorAll(".rs").forEach(rs =>
    rs.addEventListener("pointerdown", e => {
      if (e.button != 0) {
        return;
      }
      const d = rs.dataset.dir;
      drag(e, node, (dx, dy, s) => {
        dx /= view.z;
        dy /= view.z;
        let { x, y, w, h: hh } = s;
        if (d.includes("e")) {
          w = Math.max(MIN_W, s.w + dx);
        }
        if (d.includes("s")) {
          hh = Math.max(MIN_H, s.h + dy);
        }
        if (d.includes("w")) {
          w = Math.max(MIN_W, s.w - dx);
          x = s.x + s.w - w;
        }
        if (d.includes("n")) {
          hh = Math.max(MIN_H, s.h - dy);
          y = s.y + s.h - hh;
        }
        Object.assign(panel, { x, y, w, h: hh });
        place(l);
      }, { x: panel.x, y: panel.y, w: panel.w, h: panel.h });
    })
  );
  node.addEventListener("pointerdown", () => focusPanel(l), true);
  focusPanel(l);
  if (animate) {
    setTimeout(() => node.classList.remove("born"), 600);
  }
  return l;
}

/** Pointer drag helper; pages under the pointer are shielded while dragging. */
function drag(e, node, move, start) {
  e.preventDefault();
  document.body.classList.add("dragging");
  node.classList.add("moving");
  const sx = e.clientX;
  const sy = e.clientY;
  const onMove = ev => move(ev.clientX - sx, ev.clientY - sy, start);
  const onUp = () => {
    removeEventListener("pointermove", onMove);
    removeEventListener("pointerup", onUp);
    document.body.classList.remove("dragging");
    node.classList.remove("moving");
    save();
  };
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp);
}

function toggleMax(l) {
  const { panel } = l;
  if (l.maxed) {
    Object.assign(panel, l.maxed);
    l.maxed = null;
    l.node.classList.remove("maxed");
  } else {
    l.maxed = { x: panel.x, y: panel.y, w: panel.w, h: panel.h };
    Object.assign(panel, {
      x: (16 - view.x) / view.z,
      y: (76 - view.y) / view.z,
      w: (innerWidth - 32) / view.z,
      h: (innerHeight - 92) / view.z,
    });
    l.node.classList.add("maxed");
    focusPanel(l);
  }
  place(l, true);
  save();
}

function removePanel(l) {
  l.node.classList.add("leaving");
  clearInterval(l.timer);
  setTimeout(() => {
    l.browser.remove();
    l.node.remove();
  }, 260);
  live.delete(l.panel.id);
  board.panels = board.panels.filter(p => p != l.panel);
  route();
  save();
  empty();
}

/* ---------- separate device and VPN ---------- */

/** Tells the VPN which pages are this board's. */
function route() {
  CoreSuperTab.route(board.id, [...live.values()].map(l => l.browser.browserId), board.device?.on ? board.device.id : 0, board.vpn).catch(e => console.error("Super Tab VPN", e));
}

/** Makes every page again (a container can only be set on a new browser). */
function rebuild() {
  for (const l of live.values()) {
    clearInterval(l.timer);
    l.browser.remove();
    l.node.remove();
  }
  live.clear();
  board.panels.forEach(p => addPanel(p, { animate: false }));
  route();
  showNearPages();
}

const vpnName = vpn =>
  vpn?.via == "tor"
    ? TOR_COUNTRIES.find(([c]) => c == vpn.country)?.[1] ?? vpn.country.toUpperCase()
    : vpn?.via == "proton"
      ? "Proton " + (CoreSuperTab.protonCountry(vpn.file) || vpn.file)
      : "";

/** The bar's two buttons say what is on. */
let vpnWas = "off";
function paintSwitches() {
  const device = $("#device");
  device.toggleAttribute("on", !!board.device?.on);
  device.lastChild.textContent = board.device?.on ? "Separate device" : "Device";
  const vpn = $("#vpn");
  const { state, error } = CoreSuperTab.stateOf(board.vpn);
  // Pages that waited while it connected load once it is ready.
  if (state == "on" && vpnWas == "connecting") {
    for (const l of live.values()) {
      l.browser.reload();
    }
  }
  vpnWas = state;
  vpn.setAttribute("state", state);
  vpn.lastChild.textContent = board.vpn ? "VPN · " + vpnName(board.vpn) : "VPN";
  vpn.title = state == "connecting" ? "Connecting… (Tor can take up to a minute)" : state == "failed" ? error : state == "on" ? "Connected" : "Off";
  const line = $("#vpn-state");
  if (line) {
    line.textContent = { off: "Off: pages use your own connection.", connecting: "Connecting… pages wait until it is ready.", on: `On: these pages appear to be in ${vpnName(board.vpn)}.`, failed: "Could not connect: " + error }[state];
    line.dataset.state = state;
  }
}

/** Opens a small panel under its button. */
function openPop(pop, button) {
  const r = button.getBoundingClientRect();
  pop.style.left = Math.min(innerWidth - 340, Math.max(12, r.left)) + "px";
  pop.style.top = r.bottom + 10 + "px";
  pop.showPopover();
}

function buildDevicePop() {
  const pop = $("#device-pop");
  const on = !!board.device?.on;
  const others = store.boards.filter(b => b != board && b.device?.on);
  // Deletes this board's device (asked first); a new one is made if wanted.
  const replace = async (makeNew, question) => {
    if (board.device?.id && !confirm(question)) {
      buildDevicePop();
      return;
    }
    if (board.device?.id) {
      await CoreSuperTab.forgetDevice(board.device.id);
    }
    board.device = null;
    if (makeNew) {
      CoreSuperTab.deviceOf(board);
    }
    save();
    rebuild();
    paintSwitches();
    buildDevicePop();
  };
  const identity = board.device?.identity;
  pop.replaceChildren(
    h("h3", { text: "Separate device" }),
    h("p", { text: "Each time you turn it on, this Super Tab becomes a brand-new device: its own cookies, logins, storage and cache, and a random screen, system and browser signature (with the VPN on, that country's time zone and language). Turning it off deletes the device, so it is never used again." }),
    h("label", { class: "switch" }, h("input", { type: "checkbox", checked: on, onchange: e =>
      replace(e.target.checked, "Turn off and delete this device and everything it kept (logins, cookies, storage)? This can't be undone.") }),
    h("span", { text: "Use a separate device here" })),
    identity ? h("p", { class: "help", text: `Now: ${identity.platform.replace("Win32", "Windows").replace("MacIntel", "Mac").replace("Linux x86_64", "Linux")}, ${identity.screen[0]} × ${identity.screen[1]} screen.` }) : "",
    on ? h("button", { class: "quiet", text: "Forget it and use a new device…", onclick: () =>
      replace(true, "Delete this device and everything it kept (logins, cookies, storage), and use a new one? This can't be undone.") }) : "",
    others.length ? h("h4", { text: "Your other devices" }) : "",
    ...others.map(b => h("div", { class: "row" }, h("span", { text: b.name }), h("button", { text: "Open", onclick: () => {
      pop.hidePopover();
      window.browsingContext.topChromeWindow.gZenUIManager.openImpressiveTab(b.id);
    } })))
  );
}

async function buildVpnPop() {
  const pop = $("#vpn-pop");
  if (!(await CoreSuperTab.hasTools())) {
    pop.replaceChildren(h("h3", { text: "VPN" }), h("p", { text: "The VPN programs are missing from this copy of MYRA (scripts/vpn-tools.sh puts them in)." }));
    return;
  }
  const set = vpn => {
    board.vpn = vpn;
    save();
    route();
    // The device takes the new country's time zone and language.
    for (const l of live.values()) {
      CoreSuperTab.dressPage(l.browser, board);
    }
    // Pages load again through the new line.
    for (const l of live.values()) {
      l.browser.reload();
    }
    paintSwitches();
    buildVpnPop();
  };
  const files = await CoreSuperTab.protonFiles();
  const via = board.vpn?.via ?? "off";
  const choice = (value, label, note) =>
    h("label", { class: "choice" }, h("input", { type: "radio", name: "via", checked: via == value, onchange: () =>
      set(value == "off" ? null : value == "tor" ? { via: "tor", country: board.vpn?.country ?? "us" } : files.length ? { via: "proton", file: files[0] } : (pickProton(), board.vpn)) }),
    h("span", {}, h("b", { text: label }), h("small", { text: note })));
  const countries = h("select", { onchange: e => set({ via: "tor", country: e.target.value }) },
    ...TOR_COUNTRIES.map(([c, n]) => h("option", { value: c, text: n, selected: board.vpn?.via == "tor" && board.vpn.country == c })));
  const protons = h("select", { onchange: e => set({ via: "proton", file: e.target.value }) },
    ...files.map(f => h("option", { value: f, text: (CoreSuperTab.protonCountry(f) ? CoreSuperTab.protonCountry(f) + " · " : "") + f, selected: board.vpn?.file == f })));
  const pickProton = () => {
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext, "Add a Proton VPN WireGuard file", Ci.nsIFilePicker.modeOpen);
    fp.appendFilter("WireGuard file", "*.conf");
    fp.open(async r => {
      if (r == Ci.nsIFilePicker.returnOK && fp.file) {
        set({ via: "proton", file: await CoreSuperTab.addProtonFile(fp.file.path) });
      }
    });
  };
  pop.replaceChildren(
    h("h3", { text: "VPN for this Super Tab" }),
    h("p", { text: "Only this Super Tab's pages go through it; your other tabs keep your own connection." }),
    choice("off", "Off", "Your own connection."),
    choice("tor", "Tor", "Free, any country. Slower; some sites block it or ask for a captcha."),
    via == "tor" ? h("div", { class: "sub" }, countries) : "",
    choice("proton", "Proton VPN free", "Free and fast, in Proton's free countries. Uses your Proton WireGuard file."),
    via == "proton" ? h("div", { class: "sub" }, files.length ? protons : "", h("button", { class: "quiet", text: "Add a Proton file…", onclick: pickProton })) : "",
    via == "proton" || !files.length ? h("p", { class: "help", text: "Proton file: sign in at account.proton.me (free account) › Downloads › WireGuard configuration › pick a free server › Create, then add the .conf file here." }) : "",
    h("p", { id: "vpn-state" })
  );
  paintSwitches();
}

/** Adds a page to the right of the others, sized like the last one. */
function addUrl(url) {
  const last = board.panels.at(-1);
  const w = last?.w || Math.min(560, innerWidth / 3);
  const hgt = last?.h || innerHeight - 100;
  const panel = { id: uid(), url, x: last ? last.x + last.w + GAP : 0, y: last ? last.y : 0, w, h: hgt, zoom: 1 };
  board.panels.push(panel);
  addPanel(panel);
  // bring the new page into view
  const right = (panel.x + panel.w) * view.z + view.x;
  if (right > innerWidth - 16) {
    view.x -= right - innerWidth + 24;
    applyView(true);
  }
  save();
  empty();
}

window.coreImpressiveAdd = url => addUrl(url);

function empty() {
  document.body.classList.toggle("empty", !board.panels.length);
}

/* ---------- start ---------- */

// The tab itself only shows the backdrop; the browser's window lays this same page
// over it with ?host=1 (a chrome frame, where live pages are allowed).
const HOST = new URLSearchParams(location.search).has("host");

/* ---------- look (10.02 recording) ---------- */

// The background (your Master colour, or a picture of yours) and the design
// of the bar and the page frames (light, dark or glass), the same in every
// Super Tab. The colours follow the skin or the Master colour; MYRA's own lime counts as
// none, and the Super Tab keeps its own colours then.
const LOOK = "core.supertab.";
const { ACCENT_PREFS, accentNow } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreMasterColor.sys.mjs");
const PICTURE = PathUtils.join(PathUtils.profileDir, "core-supertab-picture");
function paintLook() {
  const root = document.documentElement;
  const accent = accentNow();
  if (accent) {
    root.style.setProperty("--accent", accent.hex);
    root.style.setProperty("--accent-ink", accent.ink);
    root.setAttribute("master", "");
  } else {
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-ink");
    root.removeAttribute("master");
  }
  const bg = Services.prefs.getStringPref(LOOK + "background", "master");
  const picture = Services.prefs.getStringPref(LOOK + "picture", "");
  root.setAttribute("bg", bg == "picture" && picture ? "picture" : "master");
  if (picture) {
    root.style.setProperty("--picture", `url("${PathUtils.toFileURI(picture)}?${Services.prefs.getIntPref(LOOK + "picture-time", 0)}")`);
  } else {
    root.style.removeProperty("--picture");
  }
  root.setAttribute("design", Services.prefs.getStringPref(LOOK + "design", "glass"));
}

function buildLookPop() {
  const pop = $("#look-pop");
  const bg = document.documentElement.getAttribute("bg");
  const design = document.documentElement.getAttribute("design");
  const setPref = (name, value) => Services.prefs.setStringPref(LOOK + name, value);
  const pickPicture = () => {
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext, "Choose a background picture", Ci.nsIFilePicker.modeOpen);
    fp.appendFilters(Ci.nsIFilePicker.filterImages);
    fp.open(async r => {
      if (r != Ci.nsIFilePicker.returnOK || !fp.file) {
        return;
      }
      // A copy in the profile, so moving or deleting the file changes nothing.
      const ext = fp.file.leafName.match(/\.\w+$/)?.[0]?.toLowerCase() ?? "";
      const old = Services.prefs.getStringPref(LOOK + "picture", "");
      const target = PICTURE + ext;
      if (old && old != target) {
        await IOUtils.remove(old, { ignoreAbsent: true });
      }
      await IOUtils.copy(fp.file.path, target);
      Services.prefs.setIntPref(LOOK + "picture-time", Math.floor(Date.now() / 1000));
      Services.prefs.setStringPref(LOOK + "picture", target);
      setPref("background", "picture");
    });
  };
  const choice = (value, label, note) =>
    h("label", { class: "choice" }, h("input", { type: "radio", name: "bg", checked: bg == value, onchange: () =>
      value == "picture" && !Services.prefs.getStringPref(LOOK + "picture", "") ? pickPicture() : setPref("background", value) }),
    h("span", {}, h("b", { text: label }), h("small", { text: note })));
  pop.replaceChildren(
    h("h3", { text: "Look" }),
    h("h4", { text: "Background" }),
    choice("master", "Master colour", "A gradient made from your Master colour."),
    choice("picture", "Your picture", "Any picture from your Mac."),
    bg == "picture" ? h("div", { class: "sub" }, h("button", { class: "quiet", text: "Choose another picture…", onclick: pickPicture })) : "",
    h("h4", { text: "Design" }),
    h("div", { class: "seg" }, ...[["light", "Light"], ["dark", "Dark"], ["glass", "Glass"]].map(([value, label]) =>
      h("button", { text: label, "aria-pressed": String(design == value), onclick: () => setPref("design", value) })))
  );
}

window.addEventListener("DOMContentLoaded", async () => {
  // The tab under the live canvas shows the same background.
  paintLook();
  const onLook = () => {
    paintLook();
    if ($("#look-pop").matches(":popover-open")) {
      buildLookPop();
    }
  };
  for (const name of [...ACCENT_PREFS, LOOK]) {
    Services.prefs.addObserver(name, onLook);
  }
  addEventListener("unload", () => [...ACCENT_PREFS, LOOK].forEach(name => Services.prefs.removeObserver(name, onLook)));
  if (!HOST) {
    document.body.classList.add("placeholder");
    return;
  }
  await load();
  const id = location.hash.slice(1);
  board = store.boards.find(b => b.id == id);
  if (!board) {
    board = { id: id || uid(), name: "Super Tab", panels: [], view: null };
    store.boards.push(board);
    history.replaceState(null, "", "#" + board.id);
    // A page passed in the address (from "Add to Super Tab").
    const start = new URLSearchParams(location.search).getAll("u");
    // (the window passes the tab's own address on)
    for (const u of start) {
      const last = board.panels.at(-1);
      board.panels.push({ id: uid(), url: u, x: last ? last.x + last.w + GAP : 0, y: 0, w: Math.min(560, innerWidth / 3), h: innerHeight - 100, zoom: 1 });
    }
  }
  // 6 Dec 2026: Impressive Tab is now called Super Tab; boards still
  // carrying the old default name take the new one.
  if (board.name == "Impressive Tab") {
    board.name = "Super Tab";
    save();
  }
  document.title = board.name;
  const name = $("#name");
  name.value = board.name;
  name.addEventListener("change", () => {
    board.name = name.value.trim() || "Super Tab";
    name.value = board.name;
    document.title = board.name;
    save();
  });
  name.addEventListener("keydown", e => e.key == "Enter" && name.blur());

  board.panels.forEach((p, i) => setTimeout(() => addPanel(p), i * 90));
  if (board.view) {
    Object.assign(view, board.view);
    applyView();
  } else if (board.panels.length) {
    setTimeout(() => tile(), 50);
  } else {
    applyView();
  }
  empty();

  $("#add").addEventListener("submit", e => {
    e.preventDefault();
    const url = toURL($("#url").value);
    if (url) {
      addUrl(url);
      $("#url").value = "";
    }
  });
  $("#tidy").addEventListener("click", tidy);
  $("#device").addEventListener("click", () => (buildDevicePop(), openPop($("#device-pop"), $("#device"))));
  $("#vpn").addEventListener("click", async () => (await buildVpnPop(), openPop($("#vpn-pop"), $("#vpn"))));
  const unwatch = CoreSuperTab.watch(paintSwitches);
  addEventListener("unload", unwatch);
  $("#look").addEventListener("click", () => (buildLookPop(), openPop($("#look-pop"), $("#look"))));
  paintSwitches();
  $("#tile").addEventListener("click", tile);
  $("#grid").addEventListener("click", grid);
  $("#fit").addEventListener("click", () => fitAll(true));
  $("#zoom-in").addEventListener("click", () => zoomAt(1.2, undefined, undefined, true));
  $("#zoom-out").addEventListener("click", () => zoomAt(1 / 1.2, undefined, undefined, true));

  // Move around: drag the background, or scroll over it; ⌘/Ctrl + scroll zooms.
  const stage = $("#stage");
  stage.addEventListener("pointerdown", e => {
    if (e.target != stage && e.target != $("#world")) {
      return;
    }
    const start = { x: view.x, y: view.y };
    stage.classList.add("panning");
    drag(e, stage, (dx, dy) => {
      view.x = start.x + dx;
      view.y = start.y + dy;
      applyView();
    }, start);
    addEventListener("pointerup", () => stage.classList.remove("panning"), { once: true });
  });
  // 10.02 recording: a pan stopped as soon as the pointer reached a page.
  // A scroll that starts on the background now moves the canvas until the
  // fingers rest (pages are shielded meanwhile); one that starts on a page
  // scrolls the page.
  let wheelOwner = "";
  let wheelTimer = 0;
  addEventListener(
    "wheel",
    e => {
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        wheelOwner = "";
        document.body.classList.remove("wheeling");
      }, 180);
      wheelOwner ||= e.target.closest?.(".panel") ? "page" : "canvas";
      if (wheelOwner == "page") {
        return; // the page scrolls itself
      }
      document.body.classList.add("wheeling");
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
      } else {
        view.x -= e.deltaX;
        view.y -= e.deltaY;
        applyView();
      }
    },
    { passive: false }
  );

  // Drop links or tabs onto the canvas to add them.
  stage.addEventListener("dragover", e => {
    if (e.dataTransfer.types.includes("text/uri-list") || e.dataTransfer.types.includes("text/x-moz-url")) {
      e.preventDefault();
      stage.classList.add("drop");
    }
  });
  stage.addEventListener("dragleave", () => stage.classList.remove("drop"));
  stage.addEventListener("drop", e => {
    stage.classList.remove("drop");
    const urls = (e.dataTransfer.getData("text/uri-list") || "").split("\n").map(s => s.trim()).filter(s => s && !s.startsWith("#"));
    if (urls.length) {
      e.preventDefault();
      urls.forEach(addUrl);
    }
  });

  addEventListener("keydown", e => {
    if ((e.metaKey || e.ctrlKey) && e.key == "l") {
      e.preventDefault();
      $("#url").focus();
    }
  });
  addEventListener("resize", () => save());
  addEventListener("unload", () => {
    for (const l of live.values()) {
      clearInterval(l.timer);
    }
  });
});
