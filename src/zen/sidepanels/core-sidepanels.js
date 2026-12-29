/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

/*
 * Side Panels (native plugin), after the earlier design's.
 *
 * A small browser floating at the side of the window, over whatever tab
 * you're on (the page keeps its full width). It has its own tabs, address bar
 * and buttons. Each of its tabs is signed in on its own: a hidden container
 * with its own cookies (kept between launches), and nothing it visits goes
 * into history. Pages open in the right kind of process straight away (with
 * their container), so nothing loads twice.
 *
 * Kept in prefs: the panels, recently closed ones (⌘⇧T, signed in as they
 * were), which one is open, the width, the side, and whether it's shown.
 */
var gCoreSidePanels = {
  PREF_PANELS: "core.sidepanels.panels",
  PREF_CLOSED: "core.sidepanels.closed",
  PREF_ACTIVE: "core.sidepanels.active",
  PREF_ENABLED: "core.sidepanels.enabled",
  PREF_OPEN: "core.sidepanels.open",
  PREF_WIDTH: "core.sidepanels.width",
  PREF_SIDE: "core.sidepanels.side",

  MAX_PANELS: 12,
  MAX_CLOSED: 10,
  MIN_WIDTH: 320,
  PAGE_SLIVER: 40,
  MARGIN: 12,
  SLIDE_MS: 260,
  CLOSE_MS: 260,

  // Quick picks on a new tab.
  PICKS: [
    ["Drive", "https://drive.google.com/"],
    ["Gmail", "https://mail.google.com/"],
    ["Calendar", "https://calendar.google.com/"],
    ["Keep", "https://keep.google.com/"],
    ["WhatsApp", "https://web.whatsapp.com/"],
    ["Notion", "https://www.notion.so/"],
  ],

  panels: [],
  closed: [],
  selected: null,
  adding: false,
  browsers: new Map(),
  loading: new Set(),
  root: null,

  get lazy() {
    if (!this._lazy) {
      this._lazy = {};
      ChromeUtils.defineESModuleGetters(this._lazy, {
        ContextualIdentityService:
          "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs",
      });
    }
    return this._lazy;
  },

  // ---- Start ----------------------------------------------------------------

  init() {
    if (PrivateBrowsingUtils.isWindowPrivate(window)) {
      return;
    }
    this.load();
    this.build();
    this.buildTabMenuItem();
    Services.prefs.addObserver("core.sidepanels.", this);
    window.addEventListener(
      "unload",
      () => Services.prefs.removeObserver("core.sidepanels.", this),
      { once: true }
    );
    // ⌥⌘S (changeable in Settings > Shortcuts) calls toggle(): it is the
    // "core-sidepanels-toggle" key in zen-keysets.inc.xhtml.
    // You are using the panel from your first click in it until you click
    // anywhere else: then the browser's shortcuts act on it.
    for (const type of ["mousedown", "focusin"]) {
      window.addEventListener(
        type,
        e => {
          const t = e.composedTarget ?? e.target;
          if (t && t !== document && t !== window) {
            this._using = !!this.root?.contains(t);
          }
        },
        true
      );
    }
    for (const type of ["keydown", "keypress"]) {
      window.addEventListener(type, event => this.onShortcut(event), true);
    }
    window.addEventListener("resize", () => this.applyWidth());
    if (Services.prefs.getBoolPref(this.PREF_OPEN, false) && this.enabled) {
      this.show({ animate: false, focus: false });
    }
  },

  get enabled() {
    return Services.prefs.getBoolPref(this.PREF_ENABLED, true);
  },

  get side() {
    return Services.prefs.getStringPref(this.PREF_SIDE, "right") == "left" ? "left" : "right";
  },

  // ---- Saved state ----------------------------------------------------------

  cleanURL(input) {
    let text = String(input || "").trim();
    if (!text) {
      return "";
    }
    if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      text = "https://" + text;
    }
    try {
      const url = new URL(text);
      return /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url.href : "";
    } catch {
      return "";
    }
  },

  /** An address, or words to search for with your default search engine. */
  toURL(text) {
    text = String(text || "").trim();
    if (!text) {
      return "";
    }
    const direct = /\s/.test(text) ? "" : this.cleanURL(text);
    if (direct && (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^[^\s/]+\.[a-z]{2,}(?::\d+)?(\/.*)?$/i.test(text))) {
      return direct;
    }
    try {
      const info = Services.uriFixup.getFixupURIInfo(
        text,
        Services.uriFixup.FIXUP_FLAG_ALLOW_KEYWORD_LOOKUP | Services.uriFixup.FIXUP_FLAG_FIX_SCHEME_TYPOS
      );
      const spec = info.preferredURI?.spec;
      if (spec && /^https?:/.test(spec)) {
        return spec;
      }
    } catch (e) {}
    return "https://www.google.com/search?q=" + encodeURIComponent(text);
  },

  readList(pref) {
    try {
      const list = JSON.parse(Services.prefs.getStringPref(pref, "[]"));
      return Array.isArray(list) ? list.filter(p => p && p.id && (p.url || p.home)) : [];
    } catch (e) {
      return [];
    }
  },

  load() {
    this.panels = this.readList(this.PREF_PANELS).slice(0, this.MAX_PANELS);
    // Older panels: their start page is where they were first opened.
    for (const p of this.panels) {
      if (!p.home || p.home == "core:minispace") {
        p.home = p.url == "core:minispace" ? "" : p.url;
      }
      if (p.url == "core:minispace") {
        p.url = "";
      }
      p.email ??= "";
    }
    this.panels = this.panels.filter(p => p.url || p.home);
    this.closed = this.readList(this.PREF_CLOSED).slice(-this.MAX_CLOSED);
    const active = Services.prefs.getStringPref(this.PREF_ACTIVE, "");
    this.selected = this.panels.some(p => p.id == active) ? active : this.panels[0]?.id ?? null;
  },

  save() {
    this._saving = true;
    try {
      const strip = p => ({
        id: p.id,
        url: p.url,
        home: p.home,
        title: p.title || "",
        icon: p.icon || "",
        email: p.email || "",
        ucid: p.ucid,
      });
      Services.prefs.setStringPref(this.PREF_PANELS, JSON.stringify(this.panels.map(strip)));
      Services.prefs.setStringPref(this.PREF_CLOSED, JSON.stringify(this.closed.map(strip)));
      Services.prefs.setStringPref(this.PREF_ACTIVE, this.selected ?? "");
    } finally {
      this._saving = false;
    }
  },

  observe(_subject, _topic, pref) {
    if (pref == this.PREF_ENABLED && !this.enabled) {
      this.hide();
    }
    if (pref == this.PREF_SIDE) {
      this.root?.setAttribute("side", this.side);
      this.applyWidth();
    }
    if (pref == this.PREF_WIDTH && !this._resizing) {
      this.applyWidth();
    }
    if ((pref == this.PREF_PANELS || pref == this.PREF_CLOSED) && !this._saving) {
      // Another window (or Settings) changed the list.
      this.load();
      for (const [id, browser] of this.browsers) {
        if (!this.panels.some(p => p.id == id)) {
          browser.remove();
          this.browsers.delete(id);
        }
      }
      this.render();
    }
  },

  // ---- Building the card -----------------------------------------------------

  el(tag, cls, props = {}) {
    const n = document.createElementNS("http://www.w3.org/1999/xhtml", tag);
    if (cls) {
      n.className = cls;
    }
    Object.assign(n, props);
    return n;
  },

  icon(name) {
    const i = this.el("span", "basp-ico");
    i.style.setProperty("--basp-icon", `url("${name}")`);
    return i;
  },

  /** The close button names the shortcut as it is now (set in Settings). */
  updateHideTitle() {
    const button = document.getElementById("basp-hide");
    if (!button) {
      return;
    }
    let keys = "";
    const keyEl = document.getElementById("core-sidepanels-toggle");
    if (keyEl?.hasAttribute("key") || keyEl?.hasAttribute("keycode")) {
      try {
        keys = ` (${ShortcutUtils.prettifyShortcut(keyEl)})`;
      } catch (e) {}
    }
    button.title = `Close the side panel${keys}`;
    button.setAttribute("aria-label", button.title);
  },

  roundButton(id, title, icon, onClick) {
    const b = this.el("button", "basp-round");
    b.id = id;
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    b.append(this.icon(icon));
    b.addEventListener("click", e => {
      e.stopPropagation();
      onClick(e);
    });
    return b;
  },

  build() {
    const Z = "chrome://browser/skin/zen-icons/";
    const root = this.el("div", "basp");
    root.id = "core-sidepanel";
    root.hidden = true;
    root.setAttribute("side", this.side);

    // The grip on the inner edge: drag to change the width.
    const grip = this.el("div", "basp-grip", { title: "Drag to change the width" });
    grip.append(this.el("i"));
    grip.addEventListener("pointerdown", e => this.startResize(e));

    const card = this.el("div", "basp-card");

    // The bar: tabs, then the address bar.
    const bar = this.el("div", "basp-bar");
    const tabsrow = this.el("div", "basp-tabsrow");
    this.tabStrip = this.el("div", "basp-tabs");
    this.glider = this.el("span", "basp-glider");
    this.glider.setAttribute("aria-hidden", "true");
    this.newBtn = this.roundButton("basp-new", "New tab in the panel (⌘T)", `${Z}plus.svg`, () =>
      this.setAdding(!this.adding)
    );
    const more = this.roundButton("basp-more", "More", "chrome://global/skin/icons/more.svg", e => {
      const id = this.activePanel()?.id;
      if (id) {
        this.openPanelMenu(id, e.currentTarget);
      }
    });
    const hide = this.roundButton("basp-hide", "Close the side panel (⌥⌘S)", `${Z}close.svg`, () =>
      this.hide()
    );
    tabsrow.append(this.tabStrip, this.newBtn, this.el("div", "basp-fill"), more, hide);

    const urlrow = this.el("div", "basp-urlrow");
    this.backBtn = this.roundButton("basp-back", "Back (⌘[)", `${Z}back.svg`, () => this.current?.goBack());
    this.fwdBtn = this.roundButton("basp-forward", "Forward (⌘])", `${Z}forward.svg`, () =>
      this.current?.goForward()
    );
    this.reloadBtn = this.roundButton("basp-reload", "Reload (⌘R)", `${Z}reload.svg`, () =>
      this.current?.reload()
    );
    for (const b of [this.backBtn, this.fwdBtn, this.reloadBtn]) {
      b.classList.replace("basp-round", "basp-hb");
    }
    this.urlForm = this.el("form", "basp-urlform");
    this.lock = this.icon(`${Z}security.svg`);
    this.lock.classList.add("basp-lock");
    this.input = this.el("input", "basp-url", {
      type: "text",
      placeholder: "Search or type a URL",
      spellcheck: false,
    });
    this.input.setAttribute("autocomplete", "off");
    this.input.addEventListener("focus", () => {
      const p = this.activePanel();
      if (p) {
        this.input.value = this.current?.currentURI?.spec ?? p.url;
      }
      requestAnimationFrame(() => this.input.select());
    });
    this.input.addEventListener("blur", () => this.renderBar());
    this.input.addEventListener("keydown", e => {
      if (e.key == "Escape") {
        this.input.blur();
      }
    });
    this.urlForm.addEventListener("submit", e => {
      e.preventDefault();
      const url = this.toURL(this.input.value);
      if (url) {
        this.navigate(url);
      }
      this.input.blur();
    });
    this.urlForm.append(this.lock, this.input);
    const open = this.roundButton("basp-open", "Open in a new tab", `${Z}open.svg`, () =>
      this.openInTab(this.activePanel()?.id)
    );
    open.classList.replace("basp-round", "basp-hb");
    urlrow.append(this.backBtn, this.fwdBtn, this.reloadBtn, this.urlForm, open);

    this.loadbar = this.el("div", "basp-loadbar");
    bar.append(tabsrow, urlrow, this.loadbar);

    // The page area: the panels' pages, or a new tab's search page.
    this.deck = this.el("div", "basp-deck");
    this.addPage = this.buildAddPage();
    this.deck.append(this.addPage);

    card.append(bar, this.deck);
    root.append(grip, card);
    const host = document.getElementById("zen-appcontent-wrapper") ?? document.getElementById("browser");
    host.append(root);
    this.root = root;
    this.card = card;

    // Right-click a tab: its menu.
    this.tabStrip.addEventListener("contextmenu", e => {
      const tab = e.target.closest(".basp-tab");
      if (tab) {
        e.preventDefault();
        this.openPanelMenu(tab.dataset.id, null, e);
      }
    });
    this.applyWidth();
    this.render();
  },

  buildAddPage() {
    const Z = "chrome://browser/skin/zen-icons/";
    const form = this.el("form", "basp-add");
    form.hidden = true;
    const home = this.el("div", "basp-home");
    const mark = this.el("div", "basp-home-mark");
    mark.append(this.icon(`${Z}search-glass.svg`));
    const search = this.el("div", "basp-home-search");
    const glass = this.icon(`${Z}search-glass.svg`);
    glass.classList.add("basp-home-glass");
    this.addInput = this.el("input", "basp-add-url", {
      placeholder: "Search or type a URL",
      spellcheck: false,
    });
    this.addInput.setAttribute("autocomplete", "off");
    const go = this.el("button", "basp-home-go", { type: "submit", title: "Go" });
    go.append(this.icon(`${Z}forward.svg`));
    search.append(glass, this.addInput, go);
    this.addError = this.el("div", "basp-error");
    const picks = this.el("div", "basp-picks");
    for (const [name, url] of this.PICKS) {
      const b = this.el("button", "basp-pick", { type: "button", title: name });
      const ico = this.el("span", "basp-pick-ico");
      const img = this.el("img", "", { alt: "" });
      img.crossOrigin = "anonymous";
      img.referrerPolicy = "no-referrer";
      img.dataset.src = new URL("/favicon.ico", url).href;
      img.addEventListener(
        "error",
        () => img.replaceWith(this.el("span", "basp-pick-letter", { textContent: name[0] })),
        { once: true }
      );
      ico.append(img);
      b.append(ico, this.el("span", "basp-pick-name", { textContent: name }));
      b.addEventListener("click", () => this.addPanel(url));
      picks.append(b);
    }
    this.addCancel = this.el("button", "basp-home-cancel", { type: "button", textContent: "Cancel" });
    this.addCancel.addEventListener("click", () => this.setAdding(false));
    home.append(mark, search, this.addError, picks, this.addCancel);
    form.append(home);
    form.addEventListener("submit", e => {
      e.preventDefault();
      this.addError.textContent = "";
      const text = this.addInput.value.trim();
      if (!text) {
        return;
      }
      const url = this.toURL(text);
      if (!url) {
        this.addError.textContent = "Enter a web address, like drive.google.com";
        return;
      }
      this.addPanel(url);
    });
    this.addInput.addEventListener("keydown", e => {
      if (e.key == "Escape" && this.panels.length) {
        e.preventDefault();
        this.setAdding(false);
      }
    });
    return form;
  },

  // ---- Width and side -------------------------------------------------------

  maxWidth() {
    const host = this.root?.parentElement;
    const room = host ? host.clientWidth : window.innerWidth;
    return Math.max(this.MIN_WIDTH, room - 2 * this.MARGIN - this.PAGE_SLIVER);
  },

  applyWidth(width = Services.prefs.getIntPref(this.PREF_WIDTH, 420)) {
    if (!this.root) {
      return;
    }
    const w = Math.round(Math.max(this.MIN_WIDTH, Math.min(this.maxWidth(), width)));
    this.root.style.setProperty("--basp-width", w + "px");
  },

  startResize(e) {
    if (e.button != 0) {
      return;
    }
    e.preventDefault();
    const grip = e.currentTarget;
    grip.setPointerCapture(e.pointerId);
    const startX = e.screenX;
    const startW = this.card.getBoundingClientRect().width;
    const dir = this.side == "right" ? 1 : -1;
    let width = startW;
    let frame = 0;
    this._resizing = true;
    this.root.setAttribute("resizing", "true");
    const move = ev => {
      width = startW + dir * (startX - ev.screenX);
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        this.applyWidth(width);
        this.placeGlider();
      });
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      this.root.removeAttribute("resizing");
      Services.prefs.setIntPref(this.PREF_WIDTH, Math.round(this.card.getBoundingClientRect().width));
      this._resizing = false;
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  },

  setSide(side) {
    Services.prefs.setStringPref(this.PREF_SIDE, side == "left" ? "left" : "right");
  },

  // ---- Drawing ----------------------------------------------------------------

  host(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return url || "";
    }
  },

  /** A short name for a tab: the site, not a long page title. */
  shortName(p) {
    const site = this.host(p.url || p.home);
    const title = (p.title || "").split(/ [-–—|·] /)[0].trim();
    return title && title.length <= 22 ? title : site;
  },

  activePanel() {
    return this.panels.find(p => p.id == this.selected) ?? this.panels[0] ?? null;
  },

  get current() {
    const p = this.adding ? null : this.activePanel();
    return p ? this.browsers.get(p.id) ?? null : null;
  },

  render() {
    if (!this.root) {
      return;
    }
    const adding = this.adding || !this.panels.length;
    this.root.toggleAttribute("adding", adding);
    this.addPage.hidden = !adding;
    this.addCancel.hidden = !this.panels.length;
    this.renderTabs();
    this.renderBar();
    this.showPage();
  },

  renderTabs() {
    const list = this.tabStrip;
    const old = new Map([...list.querySelectorAll(".basp-tab")].map(b => [b.dataset.id, b]));
    const adding = this.adding || !this.panels.length;
    const tabs = this.panels.map(p => {
      let b = old.get(p.id);
      if (!b) {
        b = this.tabButton(p.id);
        // A new tab grows in; the first draw doesn't animate.
        if (this._rendered) {
          b.classList.add("enter");
        }
      }
      b.classList.toggle("on", p.id == this.selected && !adding);
      b.classList.toggle("busy", this.loading.has(p.id));
      b.title = [p.title || this.host(p.url || p.home), p.email].filter(Boolean).join("\n");
      const key = `${p.icon}|${this.shortName(p)}`;
      if (b.dataset.key != key) {
        b.dataset.key = key;
        b.replaceChildren();
        const letter = () =>
          this.el("span", "basp-letter", { textContent: (this.shortName(p)[0] || "?").toUpperCase() });
        if (p.icon) {
          const img = this.el("img", "basp-fav", { alt: "" });
          img.crossOrigin = "anonymous";
          img.referrerPolicy = "no-referrer";
          img.src = p.icon;
          img.addEventListener("error", () => img.replaceWith(letter()), { once: true });
          b.append(img);
        } else {
          b.append(letter());
        }
        b.append(this.el("span", "basp-name", { textContent: this.shortName(p) }));
        const x = this.el("span", "basp-x", { title: "Close tab (⌘W)" });
        x.append(this.icon("chrome://browser/skin/zen-icons/close.svg"));
        x.addEventListener("click", e => {
          e.stopPropagation();
          this.closeTab(p.id);
        });
        b.append(x);
      }
      return b;
    });
    // Only move what changed: putting a tab back into the list restarts
    // its grow-in animation (it jumped back to nothing when the page's
    // title came in).
    const wanted = [this.glider, ...tabs];
    for (const child of [...list.children]) {
      if (!wanted.includes(child)) {
        child.remove();
      }
    }
    wanted.forEach((node, i) => {
      if (list.children[i] !== node) {
        list.insertBefore(node, list.children[i] ?? null);
      }
    });
    this.newBtn.classList.toggle("on", adding);
    this._rendered = true;
    this.placeGlider();
  },

  tabButton(id) {
    const b = this.el("button", "basp-tab", { type: "button" });
    b.dataset.id = id;
    b.addEventListener("click", () => this.select(id));
    b.addEventListener("auxclick", e => {
      if (e.button == 1) {
        this.closeTab(id);
      }
    });
    b.addEventListener("animationend", () => b.classList.remove("enter"));
    return b;
  },

  /** The raised pill under the open tab glides to it. */
  placeGlider() {
    const list = this.tabStrip;
    const g = this.glider;
    if (!list || !g) {
      return;
    }
    const step = () => {
      const on = list.querySelector(".basp-tab.on:not(.leaving)");
      list.classList.toggle("has-glider", !!on);
      if (on) {
        g.style.width = `${on.offsetWidth}px`;
        g.style.transform = `translateX(${on.offsetLeft}px)`;
      }
      if (performance.now() < this._gliderUntil) {
        requestAnimationFrame(step);
      }
    };
    if (!g.dataset.placed) {
      g.style.transition = "none";
      step();
      g.getBoundingClientRect();
      g.style.transition = "";
      g.dataset.placed = "1";
    }
    this._gliderUntil = performance.now() + 450;
    requestAnimationFrame(step);
  },

  renderBar() {
    const p = this.activePanel();
    const b = this.current;
    this.backBtn.disabled = !b?.canGoBack;
    this.fwdBtn.disabled = !b?.canGoForward;
    this.reloadBtn.disabled = !b;
    if (!p) {
      this.input.value = "";
      this.lock.hidden = true;
      this.root.classList.remove("loading");
      return;
    }
    let url = p.url || p.home;
    try {
      const spec = b?.currentURI?.spec;
      if (spec && spec != "about:blank") {
        url = spec;
      }
    } catch (e) {}
    if (document.activeElement !== this.input) {
      this.input.value = url.replace(/^https:\/\//, "").replace(/\/$/, "");
    }
    this.lock.hidden = !url.startsWith("https:");
    // Changing panel: the bar's contents slide in.
    if (this._lastActive && this._lastActive != p.id) {
      this.root.classList.remove("swap");
      void this.root.offsetWidth;
      this.root.classList.add("swap");
      clearTimeout(this._swapTimer);
      this._swapTimer = setTimeout(() => this.root.classList.remove("swap"), 400);
    }
    this._lastActive = p.id;
    this.root.classList.toggle("loading", !this.adding && this.loading.has(p.id));
  },

  /** Shows the open tab's page (made the first time it's shown). */
  showPage() {
    const adding = this.adding || !this.panels.length;
    const p = adding ? null : this.activePanel();
    const shown = p && this.isOpen ? this.browserFor(p) : p ? this.browsers.get(p.id) : null;
    for (const [id, browser] of this.browsers) {
      const on = !!p && id == p.id;
      browser.toggleAttribute("selected", on);
      // Hidden pages don't paint or run their timers at full speed.
      browser.docShellIsActive = on && this.isOpen;
    }
    // Another page comes into the card: it fades and rises into place.
    if (shown && shown !== this._lastShown && this.isOpen && !gReduceMotion) {
      shown.animate(
        [
          { opacity: 0.25, transform: "translateY(12px) scale(0.99)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 300, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }
      );
    }
    this._lastShown = shown ?? null;
  },

  // ---- Panels and their pages -----------------------------------------------

  /** Each panel gets a hidden container: its own cookies and sign-ins. */
  newContainer(id) {
    return this.lazy.ContextualIdentityService.createForPolicy(`core-sidepanel-${id}`).userContextId;
  },

  forgetContainer(panel) {
    try {
      Services.clearData.deleteDataFromOriginAttributesPattern({ userContextId: panel.ucid });
      this.lazy.ContextualIdentityService.remove(panel.ucid);
    } catch (e) {
      console.error("side panel", e);
    }
  },

  /**
   * The process a page needs. Told the panel's container up front, the page
   * opens in the right process at once (otherwise it started in a process
   * without the container, and was thrown away and loaded again).
   */
  remoteTypeFor(url, panel) {
    return ChromeUtils.predictRemoteTypeForURI(url, { window, userContextId: panel.ucid });
  },

  browserFor(panel) {
    let browser = this.browsers.get(panel.id);
    if (browser) {
      return browser;
    }
    const url = panel.url || panel.home;
    browser = document.createXULElement("browser");
    browser.className = "basp-browser";
    browser.setAttribute("type", "content");
    browser.setAttribute("remote", "true");
    browser.setAttribute("maychangeremoteness", "true");
    browser.setAttribute("messagemanagergroup", "browsers");
    // Nothing goes into history.
    browser.setAttribute("disableglobalhistory", "true");
    browser.setAttribute("usercontextid", String(panel.ucid));
    browser.setAttribute("context", "contentAreaContextMenu");
    browser.setAttribute("tooltip", "aHTMLTooltip");
    browser.setAttribute("autocompletepopup", "PopupAutoComplete");
    browser.setAttribute("remoteType", this.remoteTypeFor(url, panel));
    browser.setAttribute("selectmenulist", "ContentSelectDropdown");
    this.deck.append(browser);
    this.browsers.set(panel.id, browser);

    const id = panel.id;
    const remember = () => {
      const p = this.panels.find(x => x.id == id);
      if (!p) {
        return;
      }
      let changed = false;
      try {
        const spec = browser.currentURI?.spec;
        if (spec && /^https?:/.test(spec) && p.url != spec) {
          p.url = spec;
          changed = true;
        }
        const title = browser.contentTitle;
        if (title && p.title != title) {
          p.title = title;
          changed = true;
          // A page that names its account (Gmail does) fills an empty label.
          const email = !p.email && /[\w.+-]+@[\w-]+(\.[\w-]+)+/.exec(title)?.[0];
          if (email) {
            p.email = email;
          }
        }
      } catch (e) {}
      if (changed) {
        this.save();
      }
      if (this.isOpen) {
        this.renderTabs();
        if (id == this.activePanel()?.id) {
          this.renderBar();
        }
      }
    };
    const setIcon = () => {
      try {
        const uri = browser.currentURI;
        const p = this.panels.find(x => x.id == id);
        if (p && /^https?$/.test(uri.scheme)) {
          const icon = `${uri.prePath}/favicon.ico`;
          if (p.icon != icon) {
            p.icon = icon;
            this.save();
            this.renderTabs();
          }
        }
      } catch (e) {}
    };
    const { STATE_START, STATE_STOP, STATE_IS_NETWORK } = Ci.nsIWebProgressListener;
    browser._baspListener = {
      onLocationChange: (wp, req, loc, flags) => {
        if (wp.isTopLevel) {
          remember();
          if (!(flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT)) {
            setIcon();
          }
        }
      },
      onStateChange: (wp, req, flags) => {
        if (!wp.isTopLevel || !(flags & STATE_IS_NETWORK)) {
          return;
        }
        if (flags & STATE_START) {
          this.loading.add(id);
        } else if (flags & STATE_STOP) {
          this.loading.delete(id);
          remember();
        }
        this.renderTabs();
        if (id == this.activePanel()?.id) {
          this.renderBar();
        }
      },
      QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
    };
    browser.addProgressListener(
      browser._baspListener,
      Ci.nsIWebProgress.NOTIFY_LOCATION | Ci.nsIWebProgress.NOTIFY_STATE_NETWORK
    );
    browser.addEventListener("pagetitlechanged", remember);
    browser.fixupAndLoadURIString(url, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
    return browser;
  },

  dropBrowser(id) {
    const browser = this.browsers.get(id);
    if (!browser) {
      return;
    }
    this.browsers.delete(id);
    this.loading.delete(id);
    browser.remove();
  },

  setAdding(on) {
    this.adding = !!on && true;
    if (!this.panels.length) {
      this.adding = true;
    }
    if (this.adding) {
      this.addInput.value = "";
      this.addError.textContent = "";
    }
    this.render();
    if (this.adding) {
      requestAnimationFrame(() => this.addInput.focus());
    } else {
      this.focusPage();
    }
  },

  addPanel(url) {
    url = this.cleanURL(url) || this.toURL(url);
    if (!url) {
      this.addError.textContent = "Enter a web address, like drive.google.com";
      return null;
    }
    if (this.panels.length >= this.MAX_PANELS) {
      this.addError.textContent = `You can have up to ${this.MAX_PANELS} panels`;
      return null;
    }
    const id = Math.random().toString(16).slice(2, 14).padEnd(12, "0");
    const panel = { id, url, home: url, title: "", icon: "", email: "", ucid: this.newContainer(id) };
    this.panels.push(panel);
    this.selected = id;
    this.adding = false;
    this.save();
    if (!this.isOpen) {
      this.show();
    } else {
      this.render();
      this.focusPage();
    }
    return panel;
  },

  select(id) {
    if (!this.panels.some(p => p.id == id)) {
      return;
    }
    this.selected = id;
    this.adding = false;
    this.save();
    this.render();
    this.focusPage();
  },

  navigate(url) {
    const p = this.activePanel();
    if (!p) {
      this.addPanel(url);
      return;
    }
    const browser = this.browserFor(p);
    // A page in another site may need another process: told the container,
    // The browser switches only when it has to.
    browser.fixupAndLoadURIString(url, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
    this.focusPage();
  },

  /** ⌘W, the ×, middle-click: the tab folds away, keeping its sign-in for ⌘⇧T. */
  closeTab(id = this.activePanel()?.id) {
    if (!id || this._closing?.has(id)) {
      return;
    }
    (this._closing ||= new Set()).add(id);
    const b = this.tabStrip.querySelector(`.basp-tab[data-id="${id}"]`);
    const ms = gReduceMotion ? 0 : this.CLOSE_MS;
    if (b && ms) {
      b.style.maxWidth = `${b.getBoundingClientRect().width}px`;
      b.getBoundingClientRect();
      b.classList.add("leaving");
      // The open tab's pill follows its tab as the others close up.
      this.placeGlider();
    }
    setTimeout(() => {
      this._closing.delete(id);
      const i = this.panels.findIndex(p => p.id == id);
      if (i < 0) {
        return;
      }
      const [panel] = this.panels.splice(i, 1);
      this.dropBrowser(id);
      this.closed = [...this.closed.filter(p => p.id != id), panel];
      // Only the last few are kept; older ones are signed out for good.
      for (const old of this.closed.splice(0, Math.max(0, this.closed.length - this.MAX_CLOSED))) {
        this.forgetContainer(old);
      }
      if (this.selected == id) {
        this.selected = (this.panels[i] ?? this.panels[i - 1])?.id ?? null;
      }
      if (!this.panels.length) {
        this.adding = true;
      }
      this.save();
      this.render();
      if (this.adding) {
        requestAnimationFrame(() => this.addInput.focus());
      }
    }, ms);
  },

  /** ⌘⇧T: the last closed tab comes back, signed in as it was. */
  reopen() {
    const panel = this.closed.at(-1);
    if (!panel || this.panels.length >= this.MAX_PANELS) {
      return;
    }
    this.closed = this.closed.slice(0, -1);
    this.panels.push(panel);
    this.selected = panel.id;
    this.adding = false;
    this.save();
    if (!this.isOpen) {
      this.show();
    } else {
      this.render();
      this.focusPage();
    }
  },

  /** "Close and Sign Out…": asks, then forgets the panel's cookies and data. */
  removePanel(id) {
    const panel = this.panels.find(p => p.id == id);
    if (!panel) {
      return;
    }
    const name = panel.title || this.host(panel.home || panel.url);
    const ok = Services.prompt.confirmEx(
      window,
      `Remove the ${name} panel?`,
      "It signs out and forgets the panel’s cookies and site data.",
      Services.prompt.BUTTON_POS_0 * Services.prompt.BUTTON_TITLE_IS_STRING +
        Services.prompt.BUTTON_POS_1 * Services.prompt.BUTTON_TITLE_CANCEL,
      "Remove",
      null,
      null,
      null,
      {}
    );
    if (ok != 0) {
      return;
    }
    const i = this.panels.indexOf(panel);
    this.panels.splice(i, 1);
    this.dropBrowser(id);
    this.forgetContainer(panel);
    if (this.selected == id) {
      this.selected = (this.panels[i] ?? this.panels[i - 1])?.id ?? null;
    }
    if (!this.panels.length) {
      this.adding = true;
    }
    this.save();
    this.render();
  },

  /** Opens the panel's page as a tab that keeps the panel's sign-in. */
  openInTab(id, url = null) {
    const panel = this.panels.find(p => p.id == id);
    if (!panel) {
      return;
    }
    const spec = url ?? this.browsers.get(id)?.currentURI?.spec ?? panel.url;
    gBrowser.selectedTab = gBrowser.addTrustedTab(spec, {
      userContextId: panel.ucid,
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
  },

  goHome(id) {
    const panel = this.panels.find(p => p.id == id);
    if (!panel) {
      return;
    }
    this.selected = id;
    this.adding = false;
    this.render();
    this.browserFor(panel).fixupAndLoadURIString(panel.home || panel.url, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
  },

  setEmail(id) {
    const panel = this.panels.find(p => p.id == id);
    if (!panel) {
      return;
    }
    const value = { value: panel.email || "" };
    if (
      Services.prompt.prompt(
        window,
        "Email for this panel",
        "Which account is this panel for? (Shown when you point at its tab.)",
        value,
        null,
        {}
      )
    ) {
      panel.email = value.value.trim().slice(0, 200);
      this.save();
      this.renderTabs();
    }
  },

  /** A tab's menu (right-click a tab, or •••). */
  openPanelMenu(id, anchor = null, event = null) {
    const panel = this.panels.find(p => p.id == id);
    if (!panel) {
      return;
    }
    const menu = document.createXULElement("menupopup");
    const item = (label, fn, attrs = {}) => {
      const m = document.createXULElement("menuitem");
      m.setAttribute("label", label);
      for (const [k, v] of Object.entries(attrs)) {
        m.setAttribute(k, v);
      }
      m.addEventListener("command", fn);
      menu.append(m);
      return m;
    };
    const sep = () => menu.append(document.createXULElement("menuseparator"));
    item("Reload", () => this.browsers.get(id)?.reload() ?? this.select(id));
    item("Go to Start Page", () => this.goHome(id));
    item("Open in New Tab", () => this.openInTab(id));
    sep();
    item(panel.email ? `Email: ${panel.email}…` : "Set Email…", () => this.setEmail(id));
    item(this.side == "right" ? "Move Panels to the Left" : "Move Panels to the Right", () =>
      this.setSide(this.side == "right" ? "left" : "right")
    );
    sep();
    item("Close Tab", () => this.closeTab(id), { acceltext: "⌘W" });
    if (this.closed.length) {
      item("Reopen Closed Tab", () => this.reopen(), { acceltext: "⇧⌘T" });
    }
    sep();
    item("Close and Sign Out…", () => this.removePanel(id));
    document.getElementById("mainPopupSet").append(menu);
    menu.addEventListener("popuphidden", () => menu.remove(), { once: true });
    if (anchor) {
      menu.openPopup(anchor, "after_end", 0, 4);
    } else {
      menu.openPopupAtScreen(event.screenX, event.screenY, true, event);
    }
  },

  /** Right-click a tab → "Move to Side Panel": the page moves into a new panel. */
  buildTabMenuItem() {
    const menu = document.getElementById("tabContextMenu");
    if (!menu) {
      return;
    }
    const item = document.createXULElement("menuitem");
    item.id = "core-move-to-sidepanel";
    item.setAttribute("label", "Move to Side Panel");
    item.addEventListener("command", () => {
      const tab = TabContextMenu.contextTab;
      const url = tab?.linkedBrowser?.currentURI?.spec;
      if (!url || !/^https?:/.test(url)) {
        return;
      }
      if (this.panels.length >= this.MAX_PANELS) {
        Services.prompt.alert(window, "Mini Browser", `You can have up to ${this.MAX_PANELS} panels`);
        return;
      }
      this.addPanel(url);
      gBrowser.removeTab(tab, { animate: true });
    });
    const anchor = document.getElementById("context_moveTabOptions") ?? menu.firstElementChild;
    anchor?.after(item);
    menu.addEventListener("popupshowing", () => {
      const tab = TabContextMenu.contextTab;
      const url = tab?.linkedBrowser?.currentURI?.spec ?? "";
      item.hidden =
        !this.enabled ||
        !/^https?:/.test(url) ||
        tab?.hasAttribute("zen-essential") ||
        (gBrowser.multiSelectedTabsCount ?? 0) > 1;
    });
  },

  focusPage() {
    if (!this.isOpen) {
      return;
    }
    const b = this.current;
    if (b) {
      setTimeout(() => this.isOpen && b.focus(), 30);
    }
  },

  // ---- Shortcuts while you use the panel ------------------------------------

  get focused() {
    return this.isOpen && this._using;
  },

  onShortcut(event) {
    if (!this.focused || event.ctrlKey == event.metaKey) {
      // ⌃Tab is the one ⌃ shortcut handled here.
      if (!(this.focused && event.ctrlKey && !event.metaKey && event.key == "Tab")) {
        return;
      }
    }
    const key = event.key.toLowerCase();
    const shift = event.shiftKey;
    const alt = event.altKey;
    const b = this.current;
    const at = this.panels.findIndex(p => p.id == this.activePanel()?.id);
    const selectAt = i => this.panels.length && this.select(this.panels[(i + this.panels.length) % this.panels.length].id);
    const move = dir => {
      const p = this.activePanel();
      if (!p) {
        return;
      }
      const to = Math.max(0, Math.min(this.panels.length - 1, at + dir));
      this.panels.splice(at, 1);
      this.panels.splice(to, 0, p);
      this.save();
      this.renderTabs();
    };
    const zoom = step => {
      if (!b) {
        return;
      }
      b.fullZoom = step ? Math.max(0.3, Math.min(5, Math.round((b.fullZoom + step) * 10) / 10)) : 1;
    };
    let action = null;
    if (event.ctrlKey && key == "tab") {
      action = () => selectAt(at + (shift ? -1 : 1));
    } else if (!alt && !shift) {
      action = {
        t: () => this.setAdding(true),
        w: () => (this.adding && this.panels.length ? this.setAdding(false) : this.activePanel() ? this.closeTab() : this.hide()),
        l: () => {
          if (this.adding || !this.panels.length) {
            this.addInput.focus();
          } else {
            this.input.focus();
          }
        },
        r: () => b?.reload(),
        "[": () => b?.goBack(),
        "]": () => b?.goForward(),
        "=": () => zoom(0.1),
        "+": () => zoom(0.1),
        "-": () => zoom(-0.1),
        0: () => zoom(0),
        ".": () => b?.stop(),
        9: () => this.panels.length && this.select(this.panels.at(-1).id),
      }[key];
      if (!action && /^[1-8]$/.test(key)) {
        const p = this.panels[+key - 1];
        action = p ? () => this.select(p.id) : () => {};
      }
    } else if (shift && !alt) {
      action = {
        t: () => this.reopen(),
        r: () => b?.reloadWithFlags(Ci.nsIWebNavigation.LOAD_FLAGS_BYPASS_CACHE),
        "]": () => selectAt(at + 1),
        "}": () => selectAt(at + 1),
        "[": () => selectAt(at - 1),
        "{": () => selectAt(at - 1),
        c: () => b && navigator.clipboard.writeText(b.currentURI.spec),
        h: () => this.activePanel() && this.goHome(this.activePanel().id),
      }[key];
    } else if (alt && !shift) {
      action = {
        arrowright: () => selectAt(at + 1),
        arrowleft: () => selectAt(at - 1),
      }[key];
    } else if (alt && shift) {
      action = {
        arrowright: () => move(1),
        arrowleft: () => move(-1),
      }[key];
    }
    if (!action) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    if (event.type == "keydown") {
      action();
    }
  },

  // ---- Show / hide ------------------------------------------------------------

  get isOpen() {
    return !!this.root && !this.root.hidden && this.root.hasAttribute("open");
  },

  show({ animate = true, focus = true } = {}) {
    if (!this.enabled || !this.root) {
      return;
    }
    clearTimeout(this._hideTimer);
    this.updateHideTitle();
    this.root.hidden = false;
    // The quick picks' icons come from their sites: asked for when the panel
    // is first opened, never when the browser starts.
    for (const img of this.root.querySelectorAll("img[data-src]")) {
      img.src = img.dataset.src;
      delete img.dataset.src;
    }
    this.root.toggleAttribute("instant", !animate || gReduceMotion);
    this.applyWidth();
    if (!this.panels.length) {
      this.adding = true;
    }
    // A fresh start: no message left over from before.
    this.addError.textContent = "";
    const open = () => {
      this.root.setAttribute("open", "true");
      this.render();
      if (focus) {
        if (this.adding || !this.panels.length) {
          requestAnimationFrame(() => this.addInput.focus());
        } else {
          this.focusPage();
        }
      }
    };
    if (!animate) {
      open();
    } else {
      // It slides in from the edge.
      requestAnimationFrame(() => requestAnimationFrame(open));
    }
    Services.prefs.setBoolPref(this.PREF_OPEN, true);
  },

  hide() {
    if (!this.root || this.root.hidden) {
      return;
    }
    this.root.removeAttribute("instant");
    this.root.removeAttribute("open");
    this.adding = false;
    for (const b of this.browsers.values()) {
      b.docShellIsActive = false;
    }
    // It slides out before it goes, and the keyboard goes back to the page.
    this._hideTimer = setTimeout(() => {
      this.root.hidden = true;
      if (this._using) {
        this._using = false;
        gBrowser.selectedBrowser?.focus();
      }
    }, gReduceMotion ? 0 : this.SLIDE_MS);
    Services.prefs.setBoolPref(this.PREF_OPEN, false);
  },

  toggle() {
    if (this.isOpen) {
      this.hide();
    } else {
      this.show();
    }
  },
};
