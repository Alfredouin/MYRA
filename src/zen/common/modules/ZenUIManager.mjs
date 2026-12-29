// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
import { BRAND_NAME } from "chrome://browser/content/zen-components/CoreBrand.sys.mjs";
import { ACCENT_PREFS, matchEverything, paintStrong, selectionNow } from "chrome://browser/content/zen-components/CoreMasterColor.sys.mjs";
import { CoreWallpapers, PACK_EDITS } from "chrome://browser/content/zen-components/CoreWallpapers.sys.mjs";
import { PAINT_PREFS, TAB_LOOK, paintBar, startShape } from "chrome://browser/content/zen-components/CorePaint.sys.mjs";

import { nsZenMenuBar } from "chrome://browser/content/zen-components/ZenMenubar.mjs";
import { nsZenToastManager } from "resource:///modules/zen/ZenToasts.mjs";
import { nsZenUrlbarController } from "resource:///modules/zen/urlbar/ZenUrlbarController.mjs";
import { UrlbarShared } from "chrome://browser/content/urlbar/UrlbarShared.mjs";
import { initCoreLayoutNames, initCoreToolbarLayout, initCoreSkins } from "chrome://browser/content/zen-components/CoreWindowLook.mjs";
import { initCoreSiteColor, initCoreNewTab, initCoreNewTabCover } from "chrome://browser/content/zen-components/CoreNewTabWindow.mjs";
import { initCoreTabLook, initCoreTabHoverCard, initCoreLetterIcons, initCoreIconHue, initCoreSplitPaint, initCorePaneCorners } from "chrome://browser/content/zen-components/CoreTabLooks.mjs";
import { initCoreStartReveal, initCoreTopTabs, initCoreFold, initCoreTabSlide, initCoreGroupEditor, initCorePinnedArrow } from "chrome://browser/content/zen-components/CoreTopTabs.mjs";
import { initCoreFolderColors } from "chrome://browser/content/zen-components/CoreFolders.mjs";
import { initCoreScreen } from "chrome://browser/content/zen-components/CoreScreenWindow.mjs";
import { initCoreTabMenu, initCorePageMenu, initCoreMenuStyle, initCoreMenuGlide, initCoreSplitMenu, initCorePluginsMenu } from "chrome://browser/content/zen-components/CoreMenus.mjs";
import { initCoreTabSwitcher } from "chrome://browser/content/zen-components/CoreTabSwitcher.mjs";
import { initCoreRowDrag } from "chrome://browser/content/zen-components/CoreRowDrag.mjs";
import { initCoreSiteStacks } from "chrome://browser/content/zen-components/CoreSiteStacks.mjs";
import { initCoreSpaceLock } from "chrome://browser/content/zen-components/CoreSpaceLock.mjs";

// 10.07 recording: the floating search is placed for this height (its field
// and the usual list of open tabs), whatever it shows at that moment, so its
// top never moves: not while typing, nor when a longer list came in first.
const FLOATING_URLBAR_HEIGHT = 377;
const FLOATING_URLBAR_MAX_WIDTH = 750;

// Panels shown as native NSPopovers on macOS, which clip instead of scroll.
const NATIVE_POPOVER_PANELS = [
  "appMenu-popup",
  "customizationui-widget-panel",
  "widget-overflow",
];

/**
 * Window-level UI glue for Zen.
 */
export class nsZenUIManager {
  testingEnabled = Services.prefs.getBoolPref("zen.testing.enabled", false);
  profilingEnabled = Services.prefs.getBoolPref(
    "zen.testing.profiling.enabled",
    false
  );

  /** Where the user last pressed the mouse, so animations can start there. */
  _lastClickPosition = null;
  /** True once spaces are initialized. */
  _hasLoadedDOM = false;
  /** Set by spaces to skip the tab container rebuild of the next toolbar update. */
  _preventToolbarRebuild = false;

  #toasts = new nsZenToastManager();
  #urlbar = new nsZenUrlbarController();

  /**
   * Each space's picture and its short description (9.04 recording),
   * written once and used by the space button, its card, the lock screen
   * and the Library's Spaces page.
   *
   * A picture is kept sharp: a square of up to 640 px, saved as a file in the
   * profile (core-space-photos/<space>.jpg). Its address is kept in
   * core.top.space-photos; descriptions are in core.top.space-notes.
   */
  coreSpacePhotos = (() => {
    const PHOTO_PREF = "core.top.space-photos";
    const NOTE_PREF = "core.top.space-notes";
    const SIZE = 640;
    const read = pref => {
      try {
        const value = JSON.parse(Services.prefs.getStringPref(pref, "") || "{}");
        return value && typeof value == "object" ? value : {};
      } catch (e) {
        return {};
      }
    };
    const write = (pref, uuid, value) => {
      const all = read(pref);
      if (value) {
        all[uuid] = value;
      } else {
        delete all[uuid];
      }
      Services.prefs.setStringPref(pref, JSON.stringify(all));
    };
    const folder = () => PathUtils.join(PathUtils.profileDir, "core-space-photos");
    const fileOf = uuid => PathUtils.join(folder(), `${uuid.replace(/[^a-z0-9-]/gi, "")}.jpg`);
    return {
      PHOTO_PREF,
      NOTE_PREF,
      photoOf: uuid => read(PHOTO_PREF)[uuid] || "",
      noteOf: uuid => read(NOTE_PREF)[uuid] || "",
      setNote: (uuid, text) => write(NOTE_PREF, uuid, (text || "").trim().slice(0, 160)),
      async remove(uuid) {
        await IOUtils.remove(fileOf(uuid)).catch(() => {});
        write(PHOTO_PREF, uuid, "");
      },
      /** Asks for a picture and keeps it for the space. */
      choose(uuid) {
        const win = Services.wm.getMostRecentWindow("navigator:browser");
        const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
        picker.init(win.browsingContext, "Choose a picture for this space", Ci.nsIFilePicker.modeOpen);
        picker.appendFilters(Ci.nsIFilePicker.filterImages);
        return new Promise(resolve => picker.open(async result => {
          if (result != Ci.nsIFilePicker.returnOK || !picker.file) {
            resolve(false);
            return;
          }
          try {
            const doc = win.document;
            const img = new win.Image();
            await new Promise((ok, fail) => {
              img.onload = ok;
              img.onerror = fail;
              img.src = Services.io.newFileURI(picker.file).spec;
            });
            const side = Math.min(img.naturalWidth, img.naturalHeight);
            const size = Math.min(SIZE, side);
            const canvas = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
            canvas.width = canvas.height = size;
            const g = canvas.getContext("2d");
            g.imageSmoothingQuality = "high";
            g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
            const blob = await new Promise(done => canvas.toBlob(done, "image/jpeg", 0.92));
            await IOUtils.makeDirectory(folder(), { ignoreExisting: true });
            await IOUtils.write(fileOf(uuid), new Uint8Array(await blob.arrayBuffer()));
            // The time makes the new picture show at once everywhere.
            write(PHOTO_PREF, uuid, `${PathUtils.toFileURI(fileOf(uuid))}?v=${Date.now()}`);
            resolve(true);
          } catch (e) {
            console.error("space picture", e);
            resolve(false);
          }
        }));
      },
    };
  })();

  // Elements that get `has-popup-menu` while a popup opened from them is up.
  #popupTrackingElements = new Set();
  #currentPopup = null;
  #currentPopupTrackElement = null;
  #removeHasPopupAttribute = null;

  constructor() {
    ChromeUtils.defineLazyGetter(this, "tabsWrapper", () =>
      document.getElementById("zen-tabs-wrapper")
    );
  }

  init() {
    window.gZenMenubar = new nsZenMenuBar();

    document.addEventListener("popupshowing", this);
    document.addEventListener("popuphidden", this);
    document.addEventListener("mousedown", this, true);
    window.addEventListener("TabClose", this);

    gZenWorkspaces.promiseInitialized.finally(() => {
      this._hasLoadedDOM = true;
      this.updateTabsToolbar();
      // "Add to Essentials" box stays visible while empty.
      try {
        ChromeUtils.importESModule(
          "chrome://browser/content/zen-components/ZenEssentialsPromo.mjs",
          { global: "current" }
        ).keepZenEssentialsPromoVisible();
      } catch (e) {
        console.error("essentials box", e);
      }
    });

    gZenVerticalTabsManager.init();
    this.#urlbar.init();

    this.#initCreateNewPopup();
    this.#debloatContextMenus();
    this.#addCompactModeButtonIfNeeded();
    this.#initBookmarkCollapseListener();

    document
      .getElementById("PersonalToolbar")
      .setAttribute("fullscreentoolbar", "true");

    this.#initCoreScrollbars();
    this.#initCoreSettingsMenu();
    this.#initCoreMenuRoutes();
    initCoreLayoutNames.call(this);
    this.#initCoreNewTabPerLayout();
    this.#initCoreSingleSearch();
    this.#initCoreCloseKey();
    this.#initCoreSpecialPicture();
    // Settings > Websites > Media > Show the media player (10.53 recording).
    {
      const PREF = "core.media-controls.show";
      const apply = () =>
        document.documentElement.toggleAttribute("ba-hide-media-controls", !Services.prefs.getBoolPref(PREF, true));
      apply();
      Services.prefs.addObserver(PREF, apply);
      window.addEventListener("unload", () => Services.prefs.removeObserver(PREF, apply), { once: true });
    }
    initCoreSiteColor.call(this);
    initCoreTabLook.call(this);
    // Spaces kept apart: history, searches, logins and form entries per space.
    try {
      ChromeUtils.importESModule(
        "chrome://browser/content/zen-components/CoreSpaces.sys.mjs"
      ).CoreSpaces.attachWindow(window);
    } catch (e) {
      console.error("separate spaces", e);
    }
    try {
      initCoreStartReveal.call(this);
    } catch (e) {
      document.documentElement.setAttribute("core-ready", "true");
    }
    this.#ensureCoreSearchEngines();
    initCoreNewTab.call(this);
    initCoreTabHoverCard.call(this);
    initCoreFolderColors.call(this);
    initCoreScreen.call(this);
    initCoreLetterIcons.call(this);
    this.#initCoreStrong();
    this.#initCoreLibrarySize();
    // 10 Dec 2026, "increase smoothness": while the window is being
    // resized (maximise, minimise, dragging its edge) the bars' animations
    // and glass blurs pause, so each frame is drawn fast; they come back
    // 180 ms after the size settles.
    {
      let t = 0;
      let size = `${innerWidth}x${innerHeight}`;
      window.addEventListener("resize", () => {
        // Only a real change of size: opening a tab sends the event too,
        // and stopped the bars' animations each time (10.11 recording).
        const now = `${innerWidth}x${innerHeight}`;
        if (now == size) {
          return;
        }
        size = now;
        document.documentElement.setAttribute("dk-resizing", "");
        clearTimeout(t);
        t = setTimeout(() => document.documentElement.removeAttribute("dk-resizing"), 180);
      });
    }
    initCoreTabMenu.call(this);
    initCorePageMenu.call(this);
    initCoreMenuStyle.call(this);
    initCoreMenuGlide.call(this);
    this.#initCoreGroupMenuColors();
    initCoreIconHue.call(this);
    this.#initCoreShortWindowTitle();
    initCoreTabSwitcher.call(this);
    this.#initCoreMemorySaver();
    this.#initCoreMemoryLimit();
    this.#initCoreLanguagePacks();
    this.#initCoreExtensionsButton();
    this.#initCoreTabOpenMotion();
    initCoreTopTabs.call(this);
    initCoreRowDrag.call(this);
    initCoreSiteStacks.call(this);
    initCoreFold.call(this);
    initCoreTabSlide.call(this);
    initCoreSplitPaint.call(this);
    initCorePaneCorners.call(this);
    this.#initCoreOmnibox();
    this.#initCoreMax();
    this.#initCoreNoCustomize();
    initCoreGroupEditor.call(this);
    initCoreNewTabCover.call(this);
    initCoreSplitMenu.call(this);
    this.#initCoreCinemaMenu();
    initCorePluginsMenu.call(this);
    try {
      initCoreSpaceLock.call(this);
      this.#initCoreHideToolbar();
    } catch (e) {
      console.error("locked spaces", e);
    }
    try {
      this.#initCoreLater();
    } catch (e) {
      console.error("Later", e);
    }
    try {
      this.#initCoreImpressive();
    } catch (e) {
      console.error("Impressive Tab", e);
    }
    try {
      initCorePinnedArrow.call(this);
    } catch (e) {
      console.error("pinned arrow", e);
    }
    try {
      this.#initCoreTopShape();
      initCoreToolbarLayout.call(this);
    } catch (e) {
      console.error("top shape", e);
    }
    try {
      initCoreSkins.call(this);
    } catch (e) {
      console.error("Native Skins", e);
    }
    this.#initCoreQuitDialogColor();
    try {
      ChromeUtils.importESModule(
        "resource:///modules/zen/shield/CoreShield.sys.mjs"
      ).CoreShield.init();
    } catch (e) {
      console.error("Shield", e);
    }
    try {
      ChromeUtils.importESModule(
        "resource:///modules/zen/darkmode/CoreDarkMode.sys.mjs"
      ).CoreDarkMode.init();
    } catch (e) {
      console.error("Dark Mode", e);
    }
    try {
      ChromeUtils.importESModule(
        "resource:///modules/zen/youtube/CoreYouTube.sys.mjs"
      ).CoreYouTube.init();
    } catch (e) {
      console.error("YouTube Enhanced", e);
    }
    try {
      ChromeUtils.importESModule(
        "resource:///modules/zen/youtube/CoreYouTube.sys.mjs"
      ).CoreYouTubeAccent.init();
    } catch (e) {
      console.error("YouTube Enhanced: tone", e);
    }
    try {
      ChromeUtils.importESModule(
        "resource:///modules/zen/downloader/CoreDownloader.sys.mjs"
      ).CoreDownloader.init();
    } catch (e) {
      console.error("Downloader", e);
    }
    this.#initCoreDownloader();
    this.#initCoreDarkModeKey();
    // Plugins live in the sidebar's Plugins button only; the old "icons next
    // to the address bar" choice is gone, so clear it if it was set.
    Services.prefs.clearUserPref("core.plugins.toolbar-icons");
    Services.prefs.clearUserPref("core.plugins.toolbar-order");
    try {
      const link = document.createElementNS("http://www.w3.org/1999/xhtml", "link");
      link.rel = "stylesheet";
      link.href = "chrome://browser/content/zen-styles/core-sidepanels.css";
      document.head?.append(link) ?? document.documentElement.append(link);
      Services.scriptloader.loadSubScript(
        "chrome://browser/content/zen-components/core-sidepanels.js",
        window
      );
      window.gCoreSidePanels.init();
    } catch (e) {
      console.error("side panels", e);
    }
    try {
      const { CoreAppIcon } = ChromeUtils.importESModule(
        "resource:///modules/zen/appicon/CoreAppIcon.sys.mjs"
      );
      // Once after the change to the browser: old icon choices and the Custom icon
      // are brought over first, then the Dock shows the chosen one.
      CoreAppIcon.migrateToCore(document).finally(() => CoreAppIcon.init());
    } catch (e) {
      console.error("app icon", e);
    }
    try {
      ChromeUtils.importESModule(
        "resource:///modules/CoreSiteShortcuts.sys.mjs"
      ).CoreSiteShortcuts.init();
    } catch (e) {
      console.error("site search shortcuts", e);
    }
  }

  /**
   * Special Tab Page (10.36 recording): its picture is kept loaded and
   * unpacked here, so a new tab shows it from its first frame (the page is
   * in this same process and shares the image cache). A large picture you
   * chose is turned once into a lighter JPEG (no wider than 2880px), which
   * unpacks much faster.
   */
  #specialPicture = null;

  /** Download Manager: its own window (like Internet Download Manager), or brings it forward. */
  openCoreDownloadManager() {
    ChromeUtils.importESModule("resource:///modules/zen/downloader/CoreDownloader.sys.mjs").CoreDownloader.openManager();
  }

  /** Later: opens the page, or switches to it. */
  openCoreLater() {
    const url = "chrome://browser/content/zen-components/core-later.html";
    for (const tab of gBrowser.tabs) {
      if (tab.linkedBrowser?.currentURI?.spec.split("#")[0] == url) {
        gBrowser.selectedTab = tab;
        return;
      }
    }
    gBrowser.selectedTab = gBrowser.addTrustedTab(url, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
  }

  /**
   * Impressive Tab (4 Dec 2026, 14.34 recording): a tab that is a big
   * canvas of live pages, each resizable and usable at the same time.
   * Opens a board (by id), a new one, or a new one holding the given pages.
   */
  openImpressiveTab(boardId = "", urls = []) {
    const base = "chrome://browser/content/zen-components/core-impressive.html";
    const query = urls.length ? "?" + urls.map(u => "u=" + encodeURIComponent(u)).join("&") : "";
    if (boardId) {
      for (const tab of gBrowser.tabs) {
        if (tab.linkedBrowser?.currentURI?.spec.endsWith("#" + boardId)) {
          gBrowser.selectedTab = tab;
          return tab;
        }
      }
    }
    const id = boardId || Services.uuid.generateUUID().toString().slice(1, 9);
    const tab = gBrowser.addTrustedTab(base + query + "#" + id, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
    gBrowser.selectedTab = tab;
    return tab;
  }

  /** Adds pages to an Impressive Tab that is open (or opens it with them). */
  addToImpressiveTab(boardId, urls) {
    for (const tab of gBrowser.tabs) {
      const b = tab.linkedBrowser;
      const host = tab._coreImpressiveFrame?.contentWindow;
      if (b?.currentURI?.spec.endsWith("#" + boardId) && host?.coreImpressiveAdd) {
        urls.forEach(u => host.coreImpressiveAdd(u));
        gBrowser.selectedTab = tab;
        return;
      }
    }
    // closed: add to its saved panels, then open it
    const file = PathUtils.join(PathUtils.profileDir, "core-impressive.json");
    IOUtils.readJSON(file)
      .catch(() => ({ boards: [] }))
      .then(async store => {
        const board = store.boards?.find(b => b.id == boardId);
        if (board) {
          for (const u of urls) {
            const last = board.panels.at(-1);
            board.panels.push({ id: Services.uuid.generateUUID().toString().slice(1, 9), url: u, x: last ? last.x + last.w + 16 : 0, y: last?.y ?? 0, w: last?.w ?? 520, h: last?.h ?? 700, zoom: 1 });
          }
          board.view = null;
          await IOUtils.writeJSON(file, store);
        }
        this.openImpressiveTab(boardId, board ? [] : urls);
      });
  }

  #initCoreImpressive() {
    // The live canvas: a chrome frame laid over the Impressive tab's page
    // (web pages can only be hosted in a chrome frame, not inside a tab's
    // page). It stays alive while you visit other tabs, so pages keep running.
    const BASE = "chrome://browser/content/zen-components/core-impressive.html";
    const ensure = tab => {
      const browser = tab?.linkedBrowser;
      const spec = browser?.currentURI?.spec || "";
      tab?.toggleAttribute("core-impressive", spec.startsWith(BASE));
      if (!spec.startsWith(BASE)) {
        tab?._coreImpressiveFrame?.remove();
        if (tab) {
          tab._coreImpressiveFrame = null;
        }
        return;
      }
      if (tab._coreImpressiveFrame?.isConnected && tab._coreImpressiveSpec == spec.split("#")[1]) {
        return;
      }
      tab._coreImpressiveFrame?.remove();
      const url = new URL(spec);
      url.searchParams.set("host", "1");
      const frame = document.createElementNS("http://www.w3.org/1999/xhtml", "iframe");
      frame.className = "core-impressive-frame";
      frame.setAttribute("src", url.href);
      for (const [k, v] of Object.entries({ position: "absolute", inset: "0", width: "100%", height: "100%", border: "0", "z-index": "5", background: "transparent" })) {
        frame.style.setProperty(k, v);
      }
      const box = browser.parentNode;
      if (getComputedStyle(box).position == "static") {
        box.style.position = "relative";
      }
      box.append(frame);
      tab._coreImpressiveFrame = frame;
      tab._coreImpressiveSpec = spec.split("#")[1];
    };
    // Its own look in the tab bar: an animated gradient in the wallpaper's
    // colours (6 Dec 2026: orange, red, magenta, violet; was purple, blue,
    // green), soft when not selected.
    const style = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
    style.textContent = `
      @keyframes core-impressive-flow { 0% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } 100% { background-position: 0% 50%; } }
:root #tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs .tabbrowser-tab[core-impressive] > .tab-stack > .tab-background {
        background: linear-gradient(110deg, #ff6a2c, #ee2f55, #b22a9a, #5b2bd0, #ff6a2c) !important;
        background-size: 300% 100% !important;
        animation: core-impressive-flow 9s ease-in-out infinite;
        opacity: .32; outline: none !important;
        box-shadow: inset 0 0 0 1px rgba(255,255,255,.25) !important;
        transition: opacity .3s, box-shadow .3s;
      }
:root #tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs .tabbrowser-tab[core-impressive]:hover > .tab-stack > .tab-background { opacity: .55; }
:root #tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs .tabbrowser-tab[core-impressive]:is([selected], [visuallyselected]) > .tab-stack > .tab-background {
        opacity: 1;
        box-shadow: inset 0 0 0 1px rgba(255,255,255,.35), 0 4px 16px -4px rgba(238,47,85,.55), 0 0 14px -2px rgba(91,43,208,.45) !important;
      }
:root #tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs .tabbrowser-tab[core-impressive]:is([selected], [visuallyselected]) :is(.tab-label, .tab-close-button) { color: #fff !important; fill: #fff !important; }
:root #tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs .tabbrowser-tab[core-impressive]:is([selected], [visuallyselected]) .tab-label { font-weight: 600; text-shadow: 0 1px 2px rgba(0,0,0,.25); }
:root #tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs .tabbrowser-tab[core-impressive]:is([selected], [visuallyselected]) .tab-icon-image { filter: brightness(0) invert(1) drop-shadow(0 1px 2px rgba(0,0,0,.25)); }
      @media (prefers-reduced-motion: reduce) { :root #tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs#tabbrowser-tabs .tabbrowser-tab[core-impressive] > .tab-stack > .tab-background { animation: none; } }
    `;
    document.documentElement.append(style);
    gBrowser.tabContainer.addEventListener("TabSelect", e => ensure(e.target));
    gBrowser.addTabsProgressListener({
      onLocationChange: (browser, webProgress) => {
        if (webProgress?.isTopLevel) {
          ensure(gBrowser.getTabForBrowser(browser));
        }
      },
    });
    for (const tab of gBrowser.tabs) {
      const spec = tab.linkedBrowser?.currentURI?.spec || "";
      // tabs not loaded yet (restored) still get the look
      // The icon is kept encoded (moz-remote-image, base64), so read it.
      let icon = tab.getAttribute("image") || "";
      try {
        const inner = decodeURIComponent(icon.match(/[?&]url=([^&]*)/)?.[1] || "");
        icon += inner.startsWith("data:image/svg+xml;base64,") ? atob(inner.split(",")[1]) : decodeURIComponent(inner);
      } catch (e) {}
      if (spec.startsWith(BASE) || /8b3dff|coresuper/.test(icon)) {
        tab.setAttribute("core-impressive", "");
      }
      if (spec.startsWith(BASE)) {
        ensure(tab);
      }
    }
    // 6 Dec 2026: tabs restored after this ran (a restart) get the look too.
    const markSuper = () => {
      for (const tab of gBrowser.tabs) {
        if ((tab.linkedBrowser?.currentURI?.spec || "").startsWith(BASE)) {
          tab.setAttribute("core-impressive", "");
        }
      }
    };
    gBrowser.tabContainer.addEventListener("SSTabRestored", markSuper);
    for (const wait of [1500, 4000, 10000]) {
      setTimeout(markSuper, wait);
    }
    ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs")
      .SessionStore.promiseAllWindowsRestored?.then(() => setTimeout(markSuper, 300));
    const plain = t => t.linkedBrowser?.currentURI?.spec;
    const urlsOf = tabs =>
      tabs.map(plain).filter(u => u && /^https?:/.test(u));
    // Tab menu: "Add to Super Tab" › New Super Tab / existing ones.
    // (6 Dec 2026: Impressive Tab is now called Super Tab.)
    const menu = document.getElementById("tabContextMenu");
    const sub = document.createXULElement("menu");
    sub.id = "core-impressive-menu";
    sub.setAttribute("label", "Add to Super Tab");
    const popup = document.createXULElement("menupopup");
    sub.append(popup);
    document.getElementById("context_moveTabOptions")?.before(sub);
    let menuTab = null;
    const selected = () => (menuTab?.multiselected ? gBrowser.selectedTabs : menuTab ? [menuTab] : []);
    menu?.addEventListener("popupshowing", e => {
      if (e.target == menu) {
        menuTab = TabContextMenu.contextTab;
        sub.hidden = !menuTab || !urlsOf([menuTab]).length;
      }
    });
    popup.addEventListener("popupshowing", async () => {
      popup.replaceChildren();
      const add = (label, fn) => {
        const mi = document.createXULElement("menuitem");
        mi.setAttribute("label", label);
        mi.addEventListener("command", fn);
        popup.append(mi);
      };
      add("New Super Tab", () => this.openImpressiveTab("", urlsOf(selected())));
      let boards = [];
      try {
        boards = (await IOUtils.readJSON(PathUtils.join(PathUtils.profileDir, "core-impressive.json"))).boards || [];
      } catch (e) {}
      if (boards.length) {
        popup.append(document.createXULElement("menuseparator"));
        for (const b of boards.slice(-12).reverse()) {
          const shown = b.name == "Impressive Tab" ? "Super Tab" : b.name;
          add(`${shown} (${b.panels.length})`, () => this.addToImpressiveTab(b.id, urlsOf(selected())));
        }
      }
    });
    // File menu: New Super Tab.
    const fileMenu = document.getElementById("menu_FilePopup");
    if (fileMenu) {
      const mi = document.createXULElement("menuitem");
      mi.id = "core-new-impressive";
      mi.setAttribute("label", "New Super Tab");
      mi.addEventListener("command", () => this.openImpressiveTab());
      (document.getElementById("menu_newNavigatorTab")?.nextElementSibling ?? fileMenu.firstElementChild)?.before(mi);
    }
  }

  #initCoreTopShape() {
    // the adjustable glass blur was removed; make sure nothing keeps it on.
    Services.prefs.clearUserPref("zen.widget.macos.glass-custom-blur");
    Services.prefs.clearUserPref("zen.widget.macos.glass-blur-radius");
    const root = document.documentElement;
    const P = "core.top.";
    // Once (26 Dec 2026): the parts you paint (CorePaint) took the place of the
    // Black and White styles, and of the old colours of the bar under the tabs.
    if (!Services.prefs.getBoolPref(P + "paint-once", false)) {
      Services.prefs.setBoolPref(P + "paint-once", true);
      const colour = { white: "#ffffff", black: "#111114" }[Services.prefs.getStringPref(P + "style", "")];
      if (colour) {
        Services.prefs.setStringPref(P + "tab-color", colour);
      }
      for (const n of ["style", "style-once", "bar-color", "bar-custom"]) {
        Services.prefs.clearUserPref(P + n);
      }
    }
    startShape();
    const apply = () => {
      const flush = Services.prefs.getBoolPref(P + "flush-page", true);
      root.toggleAttribute("core-flush-page", flush);
      root.style.setProperty("--dk-row-tabs", Services.prefs.getIntPref(P + "tabs-height", 40) + "px");
      root.style.setProperty("--dk-row-bar", Services.prefs.getIntPref(P + "bar-height", 46) + "px");
      // Fixed address row (not floating): a full-width glass row with a
      // centred pill, like the design the owner showed (Punloka).
      const fixed = !Services.prefs.getBoolPref(P + "hide-toolbar", false);
      root.toggleAttribute("core-docked-bar", fixed);
      if (fixed) root.removeAttribute("ba-bar-ink");
      root.style.setProperty("--dk-pill-w", Services.prefs.getIntPref(P + "pill-width", 32) + "%");
      root.style.setProperty("--dk-pill-r", Services.prefs.getIntPref(P + "pill-radius", 12) + "px");
      root.style.setProperty("--dk-pill-h", Services.prefs.getIntPref(P + "pill-height", 34) + "px");
      root.style.setProperty("--dk-pill-tint-n", String(Services.prefs.getIntPref(P + "pill-tint", 28)));
      paintBar(window);
    };
    const names = [...ACCENT_PREFS, P + "flush-page", P + "tabs-height", P + "bar-height", P + "hide-toolbar", P + "pill-width", P + "pill-radius", P + "pill-height", P + "pill-tint", TAB_LOOK, ...PAINT_PREFS];
    for (const n of names) Services.prefs.addObserver(n, apply);
    window.addEventListener("unload", () => names.forEach(n => Services.prefs.removeObserver(n, apply)), { once: true });
    // Another look or colour glides in ([core-look-morph], core-top-tabs.css; CorePaint calls it too).
    const glided = ["tab-look", "group-look", "group-colors", "custom-colors", "urlbar-look"].map(n => P + n);
    let morph = 0;
    this.coreGlide = () => {
      root.setAttribute("core-look-morph", "true");
      clearTimeout(morph);
      morph = setTimeout(() => root.removeAttribute("core-look-morph"), 400);
    };
    for (const n of glided) Services.prefs.addObserver(n, this.coreGlide);
    window.addEventListener("unload", () => glided.forEach(n => Services.prefs.removeObserver(n, this.coreGlide)), { once: true });
    apply();
  }

  /**
   * Later (8 Dec 2026, 18.21 recording): ⌃⌥-click any video or link
   * and it is saved to Later (CoreLater.sys.mjs) without opening a tab. A
   * small card pops up where you clicked; right-click a link for "Save to
   * Later" too.
   */
  #initCoreLater() {
    const PREF = "core.later.enabled";
    const later = () =>
      ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreLater.sys.mjs").CoreLater;
    // Loading the module registers the page side (the click catcher).
    later().warm();

    const card = document.createElement("div");
    card.id = "core-later-toast";
    card.setAttribute("popover", "manual");
    (document.getElementById("zen-main-app-wrapper") ?? document.documentElement).append(card);
    let hideTimer = 0;
    let closeTimer = 0;
    const hide = () => {
      card.classList.remove("shown");
      clearTimeout(hideTimer);
      clearTimeout(closeTimer);
      // Its own timer: hovering the fading card must not keep it open.
      closeTimer = setTimeout(() => card.matches(":popover-open") && !card.classList.contains("shown") && card.hidePopover(), 250);
    };
    card.addEventListener("mouseenter", () => card.classList.contains("shown") && clearTimeout(hideTimer));
    card.addEventListener("mouseleave", () => (hideTimer = setTimeout(hide, 600)));

    this.coreLaterToast = ({ item, existed, head = null, undoIds = null }) => {
      clearTimeout(hideTimer);
      clearTimeout(closeTimer);
      const el = (tag, cls, text) => {
        const n = document.createElement(tag);
        if (cls) {
          n.className = cls;
        }
        if (text != null) {
          n.textContent = text;
        }
        return n;
      };
      const pic = el("span", "dlt-pic");
      if (item.thumb || item.icon) {
        const img = el("img");
        img.src = item.thumb || item.icon;
        img.addEventListener("error", () => img.remove());
        pic.append(img);
      }
      pic.append(el("span", "dlt-tick", existed ? "•" : "✓"));
      const text = el("span", "dlt-text");
      text.append(
        el("span", "dlt-head", head ?? (existed ? "Already in Media Dock" : "Saved to Media Dock")),
        el("span", "dlt-title", item.title)
      );
      const buttons = el("span", "dlt-buttons");
      if (!existed) {
        const undo = el("button", "dlt-btn", "Undo");
        undo.addEventListener("click", async () => {
          await later().remove(undoIds ?? item.id);
          hide();
        });
        buttons.append(undo);
      }
      const open = el("button", "dlt-btn dlt-open", "Open Media Dock");
      open.addEventListener("click", () => {
        hide();
        this.openCoreLater();
      });
      buttons.append(open);
      card.replaceChildren(pic, text, buttons);
      card.toggleAttribute("existed", !!existed);
      if (!card.matches(":popover-open")) {
        card.showPopover();
      }
      // In the middle of the window (7.37 recording), in Later's colour.
      const [a1, a2] = later().theme();
      card.style.setProperty("--dlt-a1", a1);
      card.style.setProperty("--dlt-a2", a2);
      card.classList.remove("shown");
      card.getBoundingClientRect();
      card.classList.add("shown");
      // Gone after about a second (stays while the mouse is on it).
      hideTimer = setTimeout(hide, 1000);
    };

    // Right-click a tab (7.49 recording): save it, the selected tabs, or every
    // tab of a merged tab to Later at once. The tabs stay open.
    const tabMenu = document.getElementById("tabContextMenu");
    if (tabMenu) {
      const tabItem = document.createXULElement("menuitem");
      tabItem.id = "core-later-tabs";
      document.getElementById("context_moveTabOptions")?.before(tabItem);
      const everyTab = () => [...new Set([...(window.gZenWorkspaces?.allStoredTabs ?? []), ...gBrowser.tabs])];
      const tabsFor = tab => {
        if (!tab) {
          return [];
        }
        const merge = tab.getAttribute("ba-merge");
        if (merge) {
          return everyTab().filter(t => t.getAttribute("ba-merge") == merge && !t.closing);
        }
        return tab.multiselected ? gBrowser.selectedTabs : [tab];
      };
      const urlOf = tab => {
        let url = tab.linkedBrowser?.currentURI?.spec || "";
        if (!/^https?:/.test(url)) {
          try {
            url = SessionStore.getLazyTabValue(tab, "url") || url;
          } catch (e) {}
        }
        return /^https?:/.test(url) ? url : "";
      };
      let menuTabs = [];
      tabMenu.addEventListener("popupshowing", event => {
        if (event.target != tabMenu) {
          return;
        }
        const tab = TabContextMenu.contextTab;
        menuTabs = tabsFor(tab).filter(t => urlOf(t));
        const n = menuTabs.length;
        tabItem.hidden = !Services.prefs.getBoolPref(PREF, true) || !n;
        tabItem.setAttribute(
          "label",
          tab?.hasAttribute("ba-merge") && n > 1
            ? `Save ${n} Merged Tabs to Media Dock`
            : n > 1
              ? `Save ${n} Tabs to Media Dock`
              : "Save Tab to Media Dock"
        );
      });
      tabItem.addEventListener("command", async () => {
        const added = [];
        let first = null;
        for (const tab of menuTabs) {
          const icon = tab.getAttribute("image") || "";
          const result = await later().add({
            url: urlOf(tab),
            title: tab.getAttribute("label") || tab.label,
            icon: icon.startsWith("data:") ? "" : icon,
            from: "tab",
          });
          if (result) {
            first ??= result.item;
            if (!result.existed) {
              added.push(result.item.id);
            }
          }
        }
        if (!first) {
          return;
        }
        const total = menuTabs.length;
        const skipped = total - added.length;
        this.coreLaterToast({
          item: total > 1 ? { ...first, title: skipped ? `${skipped} were already there` : first.title + (total > 1 ? ` and ${total - 1} more` : "") } : first,
          existed: !added.length,
          head: added.length ? `Saved ${added.length} ${added.length == 1 ? "tab" : "tabs"} to Media Dock` : total > 1 ? "Already in Media Dock" : null,
          undoIds: added,
        });
      });
    }

    // Right-click a link: "Save to Later".
    const menu = document.getElementById("contentAreaContextMenu");
    if (menu) {
      const item = document.createXULElement("menuitem");
      item.id = "core-save-to-later";
      item.setAttribute("label", "Save to Media Dock");
      (menu.querySelector("#context-openlinkintab") ?? menu.firstElementChild)?.before(item);
      menu.addEventListener("popupshowing", event => {
        if (event.target != menu) {
          return;
        }
        const ctx = window.gContextMenu;
        item.hidden = !ctx?.onLink || !/^https?:/.test(ctx.linkURL || "") || !Services.prefs.getBoolPref(PREF, true);
        item._ctx = ctx
          ? { url: ctx.linkURL, title: ctx.linkTextStr || ctx.linkURL, from: ctx.browser?.currentURI?.spec }
          : null;
      });
      item.addEventListener("command", async () => {
        if (!item._ctx) {
          return;
        }
        const result = await later().add(item._ctx);
        if (result) {
          this.coreLaterToast(result);
        }
      });
    }
  }

  /**
   * 4 Dec 2026, 5.57 recording: ⌃⌥⌘T hides the address bar row
   * (address field and its buttons) for more room, and shows it again.
   * Remembered (core.top.hide-toolbar). While hidden, only ⌃⌥⌘T shows it.
   */
  #initCoreHideToolbar() {
    const PREF = "core.top.hide-toolbar";
    const sync = () => {
      const hidden = Services.prefs.getBoolPref(PREF, false);
      document.documentElement.toggleAttribute("ba-hide-toolbar", hidden);
      if (!hidden) {
        document.documentElement.removeAttribute("ba-toolbar-peek");
      }
    };
    // ⌃⌥⌘T: in place → hidden; hidden → the floating bar shows / hides.
    // ⇧⌃⌥⌘T: back in place.
    this.coreToolbar = {
      toggle: () => {
        if (!Services.prefs.getBoolPref(PREF, false)) {
          Services.prefs.setBoolPref(PREF, true);
          return;
        }
        const root = document.documentElement;
        const show = !root.hasAttribute("ba-toolbar-peek");
        root.toggleAttribute("ba-toolbar-peek", show);
        if (!show && gURLBar.focused) {
          gBrowser.selectedBrowser.focus();
        }
      },
      dock: () => Services.prefs.setBoolPref(PREF, false),
    };
    sync();
    Services.prefs.addObserver(PREF, sync);
    window.addEventListener("unload", () => Services.prefs.removeObserver(PREF, sync), { once: true });
  }

  /**
   * A copy of the chosen picture no bigger than the screen, in the profile:
   * a 13 MB photo took too long to load in every new tab. The picture you
   * chose is never touched. One window makes it for all.
   */
  async #makeReadyPicture() {
    const from = this.#chosenPicture();
    if (!from.startsWith("file:") || nsZenUIManager.#makingPicture) {
      return;
    }
    nsZenUIManager.#makingPicture = true;
    try {
      const path = Services.io.newURI(from).QueryInterface(Ci.nsIFileURL).file.path;
      const { lastModified, size } = await IOUtils.stat(path);
      const stamp = `${lastModified}-${size}`;
      const target = PathUtils.join(PathUtils.profileDir, "core-newtab-ready.jpg");
      const ready = nsZenUIManager.#readyPicture();
      if (ready?.from == from && ready.stamp == stamp && (await IOUtils.exists(target))) {
        return;
      }
      const image = new Image();
      image.src = from;
      await image.decode();
      const wide = Math.min(3456, Math.max(1920, Math.round(screen.width * window.devicePixelRatio)));
      const scale = Math.min(1, wide / image.naturalWidth);
      const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.92));
      await IOUtils.write(target, new Uint8Array(await blob.arrayBuffer()));
      Services.prefs.setStringPref("core.newtab.special-ready", JSON.stringify({ from, stamp, to: `${PathUtils.toFileURI(target)}?v=${Date.now()}` }));
    } catch (e) {
      console.error("special page picture", e);
    } finally {
      nsZenUIManager.#makingPicture = false;
    }
    // Another picture was picked meanwhile.
    if (this.#chosenPicture() != from) {
      this.#makeReadyPicture();
    }
  }

  static #makingPicture = false;

  static #readyPicture() {
    try {
      return JSON.parse(Services.prefs.getStringPref("core.newtab.special-ready", ""));
    } catch (e) {
      return null;
    }
  }

  #initCoreSpecialPicture() {
    const PREFS = ["core.newtab.special", "core.newtab.special-image", "core.newtab.special-source", "core.newtab.special-pack", "core.newtab.special-ready", PACK_EDITS, "zen.urlbar.replace-newtab", "core.newtab.special-blur", "core.newtab.special-dim"];
    const keep = async () => {
      // 3.04 recording: the Special Tab Page always has a picture.
      const on = !Services.prefs.getBoolPref("zen.urlbar.replace-newtab", true);
      const root = document.documentElement;
      if (!on) {
        this.#specialPicture?.unlockImage();
        this.#specialPicture = null;
        root.removeAttribute("ba-special-cover");
        root.style.removeProperty("--ba-special-cover");
        return;
      }
      const url = this.coreSpecialPicture();
      // The loading cover of a new tab shows the picture (zen-browser-ui.css).
      root.setAttribute("ba-special-cover", "");
      root.style.setProperty("--ba-special-cover", `url("${url.replace(/"/g, "%22")}")`);
      root.style.setProperty("--ba-special-blur", `${Math.max(0, Math.min(40, Services.prefs.getIntPref("core.newtab.special-blur", 0)))}px`);
      root.style.setProperty("--ba-special-dim", String(Math.max(0, Math.min(80, Services.prefs.getIntPref("core.newtab.special-dim", 0))) / 100));
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
      } catch (e) {
        return;
      }
      if (url != this.coreSpecialPicture()) {
        return;
      }
      // Kept decoded in memory, so a new tab draws it at once (10.11
      // recording: it was decoded again for each tab, and the tab was blue
      // until then).
      const request = image.getRequest(Ci.nsIImageLoadingContent.CURRENT_REQUEST);
      request?.lockImage();
      this.#specialPicture?.unlockImage();
      this.#specialPicture = request;
      this.#makeReadyPicture();
    };
    keep();
    for (const pref of PREFS) {
      Services.prefs.addObserver(pref, keep);
      window.addEventListener("unload", () => Services.prefs.removeObserver(pref, keep), { once: true });
    }
  }

  /**
   * ⌘W, both tab layouts (3.09 recording):
   * - on the empty page (the start page, or the last tab closed) it goes to
   *   the tab you were on last instead of closing the window;
   * - with the floating search open over a page it closes the search, not
   *   the page under it.
   * With nothing else to go to, ⌘W does what it always did.
   */
  #initCoreCloseKey() {
    if (typeof BrowserCommands == "undefined" || BrowserCommands._coreCloseKey) {
      return;
    }
    const original = BrowserCommands.closeTabOrWindow;
    BrowserCommands._coreCloseKey = true;
    const closeSearch = () => {
      gURLBar.handleRevert?.();
      gURLBar.view.close();
      gBrowser.selectedBrowser.focus();
    };
    BrowserCommands.closeTabOrWindow = function (event) {
      try {
        if (window.location.href == AppConstants.BROWSER_CHROME_URL && !gBrowser.multiSelectedTabsCount) {
          const current = gBrowser.selectedTab;
          const searchOpen = gURLBar.getAttribute("zen-floating-urlbar") == "true" && gURLBar.hasAttribute("open");
          const emptyPage = current.hasAttribute("zen-empty-tab") && !current.hasAttribute("split-view");
          if (emptyPage) {
            const last = gBrowser.visibleTabs
              .filter(tab => tab != current && !tab.hasAttribute("zen-empty-tab") && !tab.closing)
              .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
            if (last) {
              if (searchOpen) {
                closeSearch();
              }
              gBrowser.selectedTab = last;
              return;
            }
          } else if (searchOpen) {
            closeSearch();
            return;
          }
        }
      } catch (e) {
        console.error("⌘W", e);
      }
      return original.call(this, event);
    };
  }

  /**
   * The floating search is the same feature in both tab layouts (2.16
   * recording). With vertical tabs and the Zen address bar (in the sidebar)
   * it uses Zen's own floating search; tabs on top always took the browser's
   * other design (its own fade, padding, rows and place). With tabs on top
   * and the Zen address bar chosen, the root gets [ba-single-search] and the
   * floating search follows the vertical one (zen-browser-ui.css).
   */
  #initCoreSingleSearch() {
    const root = document.documentElement;
    const PREF = "zen.view.use-single-toolbar";
    const apply = () =>
      root.toggleAttribute(
        "ba-single-search",
        root.hasAttribute("core-top-tabs") && Services.prefs.getBoolPref(PREF, false)
      );
    apply();
    new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ["core-top-tabs"] });
    Services.prefs.addObserver(PREF, apply);
    window.addEventListener("unload", () => Services.prefs.removeObserver(PREF, apply), { once: true });
  }

  /**
   * What ⌘T opens is kept per tab layout (2.03 recording): vertical and tabs
   * on top each keep their own choice (Floating Search, New Tab Page or
   * Special Tab Page). Changing it saves it for the layout in use; switching
   * layouts puts that layout's choice back. Stored in
   * core.newtab.opens-vertical / -horizontal.
   */
  #initCoreNewTabPerLayout() {
    const REPLACE = "zen.urlbar.replace-newtab";
    const SPECIAL = "core.newtab.special";
    const keyFor = vertical => `core.newtab.opens-${vertical ? "vertical" : "horizontal"}`;
    const isVertical = () => Services.prefs.getBoolPref("zen.tabs.vertical", true);
    const current = () =>
      Services.prefs.getBoolPref(REPLACE, false) ? "floating" : Services.prefs.getBoolPref(SPECIAL, false) ? "special" : "page";
    const apply = value => {
      if (current() == value) {
        return;
      }
      Services.prefs.setBoolPref(SPECIAL, value == "special");
      Services.prefs.setBoolPref(REPLACE, value == "floating");
    };
    // The first time: the layout in use keeps what is set now, the other
    // gets the owner's choice for it (vertical: Floating Search, on top:
    // Special Tab Page).
    for (const vertical of [true, false]) {
      if (!Services.prefs.prefHasUserValue(keyFor(vertical))) {
        Services.prefs.setStringPref(keyFor(vertical), vertical == isVertical() ? current() : vertical ? "floating" : "special");
      }
    }
    const save = () => {
      const value = current();
      if (Services.prefs.getStringPref(keyFor(isVertical()), "") != value) {
        Services.prefs.setStringPref(keyFor(isVertical()), value);
      }
    };
    // A change is saved once both prefs have been written (a microtask
    // later: the Settings row writes them one after the other).
    let queued = false;
    const onChange = () => {
      if (!queued) {
        queued = true;
        queueMicrotask(() => {
          queued = false;
          save();
        });
      }
    };
    const onSwitch = () => {
      const value = Services.prefs.getStringPref(keyFor(isVertical()), "");
      if (["floating", "page", "special"].includes(value)) {
        apply(value);
      }
    };
    Services.prefs.addObserver(REPLACE, onChange);
    Services.prefs.addObserver(SPECIAL, onChange);
    Services.prefs.addObserver("zen.tabs.vertical", onSwitch);
    window.addEventListener(
      "unload",
      () => {
        Services.prefs.removeObserver(REPLACE, onChange);
        Services.prefs.removeObserver(SPECIAL, onChange);
        Services.prefs.removeObserver("zen.tabs.vertical", onSwitch);
      },
      { once: true }
    );
  }

  /**
   * 9.01 recording: the ⋯ menu, its shortcuts and Firefox's own
   * entry points open the browser's pages instead of Firefox's:
   *   Extensions and Themes (⌘⇧A) -> Settings > Extensions & Mods;
   *   Passwords (and every "Manage passwords" link) -> Settings > Passwords.
   * Downloads and History already open the Library (zen-sets.js).
   */
  #initCoreMenuRoutes() {
    const ROUTES = {
      "Tools:Addons": () => {
        this.openCoreSettingsPane("extensions");
        return true;
      },
    };
    document.addEventListener(
      "command",
      event => {
        const route = ROUTES[event.target?.id];
        if (route && route()) {
          event.stopPropagation();
          event.preventDefault();
        }
      },
      true
    );
    // Passwords: one place for every window (LoginHelper is shared).
    try {
      const { LoginHelper } = ChromeUtils.importESModule("resource://gre/modules/LoginHelper.sys.mjs");
      if (!LoginHelper.coreOpenPasswordManager) {
        LoginHelper.coreOpenPasswordManager = LoginHelper.openPasswordManager;
        LoginHelper.openPasswordManager = (win, options = {}) => {
          const top = win?.gZenUIManager ? win : Services.wm.getMostRecentWindow("navigator:browser");
          if (top?.gZenUIManager) {
            top.gZenUIManager.openCoreSettingsPane("passwords");
            return;
          }
          LoginHelper.coreOpenPasswordManager(win, options);
        };
      }
    } catch (e) {
      console.error("passwords in Settings", e);
    }
  }

  /** Opens Settings on a page (and a plugin opened), in the look you chose. */
  openCoreSettingsPane(pane, expand = null) {
    ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreSettings.sys.mjs").CoreSettings.open(pane, expand);
  }

  /**
   * right-clicking the sidebar also lists every settings page
   * (the sidebar's own actions stay as they are; nothing appears twice).
   */
  #initCoreSettingsMenu() {
    const menu = document.getElementById("toolbar-context-menu");
    if (!menu || document.getElementById("core-context-settings")) {
      return;
    }
    // The same pages and groups as the settings window (a line between groups).
    const PAGES = [
      ["appearance", "Appearance"],
      ["tabs", "Tabs"],
      ["screen", "Sidebar", null, true],
      ["general", "General"],
      ["tab-behaviour", "Tabs & Spaces"],
      ["search", "Search"],
      ["browsing", "Websites", null, true],
      ["privacy", "Privacy & Security", null, true],
      ["plugins", "Plugins"],
      ["plugins", `${BRAND_NAME} Firewall`, "shield"],
      ["extensions", "Extensions & Mods", null, true],
      ["shortcuts", "Shortcuts"],
      ["performance", "Performance"],
      ["profiles", "Profiles"],
      ["advanced", "Advanced"],
    ];
    const XUL = tag => document.createXULElement(tag);
    const separator = XUL("menuseparator");
    separator.id = "core-context-settings-separator";
    const settings = XUL("menu");
    settings.id = "core-context-settings";
    settings.setAttribute("label", "Settings");
    const popup = XUL("menupopup");
    for (const [pane, label, expand, groupEnd] of PAGES) {
      const item = XUL("menuitem");
      item.setAttribute("label", label);
      item.addEventListener("command", () =>
        this.openCoreSettingsPane(pane, expand ?? null)
      );
      popup.append(item);
      if (groupEnd || expand) {
        popup.append(XUL("menuseparator"));
      }
    }
    settings.append(popup);
    const sidebar = document.getElementById("navigator-toolbox");
    menu.addEventListener("popupshowing", event => {
      if (event.target !== menu) {
        return;
      }
      // Only when the menu belongs to the sidebar.
      const inSidebar = !!sidebar?.contains(menu.triggerNode);
      settings.hidden = separator.hidden = !inSidebar;
    });
    menu.append(separator, settings);
  }

  /**
   * The Special Tab Page's picture: your own, or the one picked in the pack.
   * Its ready copy (made once) when there is one.
   */
  coreSpecialPicture() {
    const chosen = this.#chosenPicture();
    const ready = chosen && nsZenUIManager.#readyPicture();
    return ready?.from == chosen ? ready.to : chosen;
  }

  #chosenPicture() {
    if (Services.prefs.getStringPref("core.newtab.special-source", "pack") == "custom") {
      const chosen = Services.prefs.getStringPref("core.newtab.special-image", "");
      if (/^(file|chrome):/.test(chosen)) {
        return chosen;
      }
    }
    const pack = CoreWallpapers.list();
    return (pack[Services.prefs.getIntPref("core.newtab.special-pack", 0)] ?? pack[0]).url;
  }

  static CORE_NEWTAB_URL =
    "chrome://browser/content/zen-components/core-newtab.html";

  /**
   * The browser, tabs on top: the colour sets for tab groups (Settings >
   * Sidebar & Tabs > Top bar > Group colours). A group without a colour of
   * its own takes one from the chosen set.
   */
  static CORE_GROUP_SETS = {
    // The earlier design's palettes (its groups.js): nine colours each; "chrome" has a
    // lighter set for dark spaces, as Brave and Chrome do.
    classic: { on: "#ffffff", label: "Classic", colors: ["#4c8dff", "#f0524a", "#e9a800", "#2fb36b", "#ec4c94", "#a463f2", "#19b5c8", "#f78c3c", "#8e939b"] },
    pastel: { on: "#1d1f24", label: "Pastel", colors: ["#9cbcff", "#ffa8a3", "#ffd98a", "#9be0b8", "#ffb0d3", "#cdb4ff", "#9fe3ec", "#ffc49b", "#c3c8d0"] },
    vivid: { on: "#ffffff", label: "Vivid", colors: ["#2f7bff", "#ff3b5c", "#f5b800", "#00c565", "#ff2d95", "#9b51ff", "#00bfe0", "#ff7a1a", "#8f97a6"] },
    earthy: { on: "#ffffff", label: "Earthy", colors: ["#5b7f9e", "#b5543c", "#b8921f", "#6b8f5e", "#b86b85", "#7e6aa3", "#4f9a94", "#c77b3b", "#8a8178"] },
    muted: { on: "#ffffff", label: "Muted", colors: ["#7d93b5", "#c08481", "#bba36b", "#86a68f", "#b98aa5", "#9d8bb8", "#7fa8ad", "#c39a7a", "#9aa0a8"] },
    neon: { on: "#0b0b14", label: "Neon", colors: ["#33b5ff", "#ff3d6e", "#ffe14d", "#3dff9a", "#ff4df0", "#b866ff", "#2ef2ff", "#ff9a2e", "#a9b2c3"] },
    ocean: { on: "#ffffff", label: "Ocean", colors: ["#2a6fdb", "#e0607e", "#d9a93e", "#21a691", "#d26aa6", "#6c63d9", "#1fa9c6", "#e7814f", "#7a90a3"] },
    sunset: { on: "#ffffff", label: "Sunset", colors: ["#5b6ee1", "#ef4f5e", "#eaa521", "#6aa84f", "#f05a92", "#9a5bd6", "#3fa9b8", "#f57330", "#998c97"] },
    chrome: {
      label: "Chrome & Brave",
      on: "#ffffff",
      onDark: "#202124",
      colors: ["#1a73e8", "#d93025", "#e37400", "#188038", "#b80672", "#a142f4", "#007b83", "#fa903e", "#5f6368"],
      dark: ["#8ab4f8", "#f28b82", "#fdd663", "#81c995", "#ff8bcb", "#d7aefb", "#78d9ec", "#fcad70", "#dadce0"],
    },
    graphite: { on: "#ffffff", label: "Graphite", colors: ["#64748b", "#8b6363", "#8b8263", "#638b72", "#8b6380", "#73638b", "#63858b", "#8b7463", "#7c7f86"] },
  };

  /** The colours of the chosen set ("custom": your own, from Settings). */
  static coreGroupColors(dark = null) {
    const name = Services.prefs.getStringPref("core.top.group-colors", "chrome");
    if (name == "custom") {
      try {
        const own = JSON.parse(Services.prefs.getStringPref("core.top.custom-colors", "[]"));
        const valid = Array.isArray(own) ? own.filter(c => /^#[0-9a-f]{6}$/i.test(c)) : [];
        if (valid.length) {
          return valid;
        }
      } catch (e) {}
    }
    const set = nsZenUIManager.CORE_GROUP_SETS[name] ?? nsZenUIManager.CORE_GROUP_SETS.chrome;
    if (dark === null) {
      const win = Services.wm.getMostRecentWindow("navigator:browser");
      dark = win?.document.documentElement.getAttribute("zen-should-be-dark-mode") == "true";
    }
    return dark && set.dark ? set.dark : set.colors;
  }

  /**
   * The colour group names are written in for the chosen set: one for every
   * group, as in the earlier design (white on most sets, dark on Pastel and Neon).
   */
  static coreGroupInk(dark = false) {
    const name = Services.prefs.getStringPref("core.top.group-colors", "chrome");
    if (name == "custom") {
      return "#ffffff";
    }
    const set = nsZenUIManager.CORE_GROUP_SETS[name] ?? nsZenUIManager.CORE_GROUP_SETS.chrome;
    return (dark && set.dark && set.onDark) || set.on || "#ffffff";
  }

  /**
   * A colour picked for a group is kept as its place in the set ("slot:3",
   * green), as the earlier design keeps a colour's name, so choosing another set
   * recolours it too. Colours picked before this (kept as #rrggbb) are
   * found in the sets and read as their place.
   *
   * @returns {number} the place, or -1 when it is not one of the sets'
   */
  static coreGroupSlot(value) {
    const m = /^slot:(\d+)$/.exec(value || "");
    if (m) {
      return Number(m[1]);
    }
    if (!/^#[0-9a-f]{6}$/i.test(value || "")) {
      return -1;
    }
    const hex = value.toLowerCase();
    for (const set of Object.values(nsZenUIManager.CORE_GROUP_SETS)) {
      for (const list of [set.colors, set.dark]) {
        const i = list ? list.indexOf(hex) : -1;
        if (i >= 0) {
          return i;
        }
      }
    }
    return -1;
  }

  static CORE_EASEL_URL =
    "chrome://browser/content/zen-components/core-easel.html";

  get isCoreTopBar() {
    return !gZenVerticalTabsManager._hasSetSingleToolbar;
  }

  get isOnCoreNewTabPage() {
    return (
      gBrowser.selectedBrowser?.currentURI?.spec ==
      nsZenUIManager.CORE_NEWTAB_URL
    );
  }

  /**
   * Which address field to show (used by the URL bar when it opens):
   * "float" for the centred search (new tab), "inplace" for the Dia-style
   * card in the top bar, or null outside the browser's top-bar layout.
   */
  coreUrlbarMode() {
    if (!this.isCoreTopBar) {
      return null;
    }
    if (gURLBar.hasAttribute("zen-newtab") || this.isOnCoreNewTabPage) {
      return "float";
    }
    // Split view has a bar on each page and no shared bar: search floats.
    if (window.gZenViewSplitter?.currentView >= 0) {
      return "float";
    }
    return "inplace";
  }

  /**
   * Opens the connection to your search engine before you press Enter (8.23
   * recording), when a new tab opens and when you start to type. Nothing you
   * type is sent. In the tab's own container, or it would not be used.
   */
  async coreWarmSearch() {
    if (PrivateBrowsingUtils.isWindowPrivate(window) || !Services.prefs.getBoolPref("browser.urlbar.speculativeConnect.enabled", true)) {
      return;
    }
    const { SearchService } = ChromeUtils.importESModule("moz-src:///toolkit/components/search/SearchService.sys.mjs");
    const engine = await SearchService.getDefault();
    engine?.speculativeConnect({ window, originAttributes: { userContextId: gBrowser.selectedTab.userContextId } });
  }

  /**
   * The new tab page hands over to the browser's own search as soon as you
   * type: it opens in the same place with what you typed so far.
   */
  openCoreNewTabSearch(text = "") {
    this.coreWarmSearch();
    // The search opens exactly on the page's own search bar, see-through, so
    // typing never changes what you see (3.24 recording); the suggestions
    // open in their own glass card under it.
    try {
      const browser = gBrowser.selectedBrowser;
      const doc = browser.contentDocument;
      const card = doc?.getElementById("ba-newtab-search");
      const input = doc?.getElementById("ba-newtab-input");
      if (card && input) {
        // Typing while the page is still coming in (4.38 recording): its
        // box was measured mid-slide (14px low) and the search stayed there.
        // The page's entrance ends at once, so the box is in its real place.
        for (const anim of doc.getAnimations()) {
          if (anim.animationName == "ba-poster-in") {
            anim.finish();
          }
        }
        const b = browser.getBoundingClientRect();
        const r = card.getBoundingClientRect();
        const cs = doc.defaultView.getComputedStyle(card);
        const is = doc.defaultView.getComputedStyle(input);
        const row = doc.getElementById("ba-newtab-search-row")?.getBoundingClientRect();
        const style = gURLBar.style;
        style.setProperty("--ba-nt-x", `${Math.round(b.left + r.left)}px`);
        style.setProperty("--ba-nt-y", `${Math.round(b.top + r.top)}px`);
        style.setProperty("--ba-nt-w", `${Math.round(r.width)}px`);
        style.setProperty("--ba-nt-row", `${Math.round(row?.height || 52)}px`);
        style.setProperty("--ba-nt-bg", cs.backgroundColor);
        style.setProperty("--ba-nt-shadow", cs.boxShadow);
        style.setProperty("--ba-nt-font", is.fontSize);
        style.setProperty("--ba-nt-ink", is.color);
        // The card's edge (Special Tab Page). Its blur is not copied: a blur
        // over the page redrawn on every frame made typing lag (10.08
        // recording); the glass colour is solid enough to read on its own.
        style.setProperty("--ba-nt-outline", `${cs.outlineWidth} solid ${cs.outlineColor}`);
        gURLBar.setAttribute("ba-newtab-handoff", "");
        // A bar moved low on the page has no room for them there: they open
        // above it (450px: eight suggestions).
        const above = r.top;
        const below = b.height - r.bottom;
        gURLBar.toggleAttribute("ba-newtab-up", below < 450 && above > below + 200);
        // Deleting every letter goes back to the page (10.20 and 10.23
        // recordings), smoothly: the browser is not told about the empty
        // field (it swapped in its default suggestions and its own words);
        // the search closes and the page's words fade back in.
        const field = gURLBar.inputField;
        const placeholder = field.placeholder;
        field.placeholder = input.placeholder;
        let closing = false;
        const onInput = event => {
          if (event.target !== field || field.value !== "" || !gURLBar.hasAttribute("ba-newtab-handoff")) {
            return;
          }
          event.stopImmediatePropagation();
          if (closing) {
            return;
          }
          closing = true;
          setTimeout(() => {
            const page = gBrowser.selectedBrowser;
            gURLBar.view.close();
            gURLBar.handleRevert();
            if (page.contentDocument === doc) {
              page.focus();
              doc.getElementById("ba-newtab-input")?.focus({ preventScroll: true });
            }
          }, 230);
        };
        gURLBar.addEventListener("input", onInput, true);
        // 4.02 recording: the page's round button, under the search,
        // runs the search like Return.
        const onButton = event => {
          if (event.button != 0 || !gURLBar.hasAttribute("ba-newtab-handoff")) {
            return;
          }
          const box = gURLBar.querySelector(".urlbar-input-container").getBoundingClientRect();
          if (event.clientY < box.top || event.clientY > box.bottom || event.clientX < box.right - 54 || event.clientX > box.right - 8) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          if (event.type == "mouseup") {
            gURLBar.handleCommand(event);
          }
        };
        gURLBar.addEventListener("mousedown", onButton, true);
        gURLBar.addEventListener("mouseup", onButton, true);
        const done = () => {
          if (!gURLBar.hasAttribute("breakout-extend")) {
            gURLBar.removeAttribute("ba-newtab-handoff");
            gURLBar.removeAttribute("ba-newtab-up");
            gURLBar.removeEventListener("input", onInput, true);
            gURLBar.removeEventListener("mousedown", onButton, true);
            gURLBar.removeEventListener("mouseup", onButton, true);
            field.placeholder = placeholder;
            watch.disconnect();
          }
        };
        const watch = new MutationObserver(done);
        setTimeout(() => watch.observe(gURLBar, { attributes: true, attributeFilter: ["breakout-extend"] }), 0);
      }
    } catch (e) {
      console.error("new tab search", e);
    }
    gURLBar.focus();
    gURLBar.search(text);
  }

  /**
   * make sure privacy-friendly engines are in the search engine
   * list (Brave Search is not part of Firefox's built-in list).
   */
  async #ensureCoreSearchEngines() {
    const ENGINES = [
      {
        name: "Brave Search",
        url: "https://search.brave.com/search?q={searchTerms}",
        suggestUrl: "https://search.brave.com/api/suggest?q={searchTerms}",
        alias: "@brave",
      },
    ];
    try {
      const { SearchService } = ChromeUtils.importESModule(
        "moz-src:///toolkit/components/search/SearchService.sys.mjs"
      );
      await SearchService.init();
      for (const engine of ENGINES) {
        if (!SearchService.getEngineByName(engine.name)) {
          await SearchService.addUserEngine(engine);
        }
      }
    } catch (e) {
      console.error("could not add search engines", e);
    }
  }

  /**
   * Download Manager (native plugin): its Downloads window's "New download",
   * like Internet Download Manager's (core-download-info.html), for the
   * page, or a link, video or image on it. Opens from the Plugins menu,
   * its shortcut (⌥⇧S, changeable in Settings), a page's video button, or a right-click.
   */
  #initCoreDownloader() {
    this.openCoreDownloader = async (url = null, isImage = false) => {
      if (!Services.prefs.getBoolPref("core.downloader.enabled", true)) {
        return;
      }
      // YouTube's player already knows the video, so its window opens full.
      const browser = gBrowser.selectedBrowser;
      const page = url || browser.currentURI.spec;
      let player = null;
      if (page == browser.currentURI.spec) {
        try {
          player = await browser.browsingContext.currentWindowGlobal.getActor("CoreDownloader").sendQuery("CoreDownloader:Player");
        } catch (e) {}
      }
      ChromeUtils.importESModule("resource:///modules/zen/downloader/CoreDownloader.sys.mjs").CoreDownloader.openInfo(page, gBrowser.selectedTab.userContextId || 0, player, isImage ? browser.currentURI.spec : "");
    };

    // Right-click: "Download with the browser" for the page, a link, a video
    // or an image.
    const menu = document.getElementById("contentAreaContextMenu");
    if (menu) {
      const item = document.createXULElement("menuitem");
      item.id = "core-download-with";
      item.setAttribute("label", `Download with ${BRAND_NAME}`);
      menu.querySelector("#context-sep-navigation")?.after(item) ?? menu.prepend(item);
      menu.addEventListener("popupshowing", event => {
        if (event.target != menu) {
          return;
        }
        const ctx = window.gContextMenu;
        const on = Services.prefs.getBoolPref("core.downloader.enabled", true);
        item.hidden = !on || !ctx;
        if (ctx) {
          const target = ctx.onImage ? ctx.mediaURL : ctx.onVideo || ctx.onAudio ? ctx.browser.currentURI.spec : ctx.onLink ? ctx.linkURL : ctx.browser.currentURI.spec;
          item._baUrl = target;
          item._baImage = ctx.onImage;
          item.setAttribute(
            "label",
            ctx.onImage ? `Download Image with ${BRAND_NAME}` : ctx.onLink ? `Download Link with ${BRAND_NAME}` : `Download with ${BRAND_NAME}`
          );
        }
      });
      item.addEventListener("command", () => this.openCoreDownloader(item._baUrl, item._baImage));
    }
  }

  /**
   * the window title (what macOS lists in the Dock menu, the
   * Window menu and Mission Control) is cut after about 26 characters with
   * "…", so the Dock menu stays as narrow as Finder's. The full tab name is
   * still in the sidebar and the address bar.
   */
  #initCoreShortWindowTitle() {
    const MAX = 26;
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const shorten = title => {
      const parts = [...segmenter.segment(title ?? "")].map(s => s.segment);
      if (parts.length <= MAX + 1) {
        return title;
      }
      return parts.slice(0, MAX).join("").trimEnd() + "…";
    };
    const original = gBrowser.updateTitlebar.bind(gBrowser);
    gBrowser.updateTitlebar = () => {
      original();
      const short = shorten(document.title);
      if (short != document.title) {
        document.title = short;
      }
    };
    gBrowser.updateTitlebar();
  }

  /**
   * Tab menu > Add Tab to Group (8.33 recording): every group shows a dot in
   * its own colour (the colour its name is drawn in), a group with no name
   * shows "Group" so it is never an empty row, and groups inside groups are
   * indented under the group they are in.
   */
  #initCoreGroupMenuColors() {
    const style = item => {
      const id = item.getAttribute("tab-group-id");
      const group = item._group ?? (id ? document.getElementById(id) : null);
      if (!group) {
        return;
      }
      const label = group.querySelector(":scope > .tab-group-label-container .tab-group-label");
      const color = label ? getComputedStyle(label).backgroundColor : "";
      if (color && color != "rgba(0, 0, 0, 0)") {
        item.style.setProperty("--ba-group-dot", color);
        item.setAttribute("ba-group-dot", "");
      }
      if (!(group.label || "").trim()) {
        item.removeAttribute("data-l10n-id");
        item.setAttribute("label", "Group");
        item.removeAttribute("image");
        item.setAttribute("ba-group-unnamed", "");
      }
      let depth = 0;
      for (let f = group.parentElement?.closest?.("zen-folder"); f; f = f.parentElement?.closest?.("zen-folder")) {
        depth++;
      }
      item.style.setProperty("--ba-group-depth", String(depth));
    };
    document.addEventListener(
      "popupshown",
      event => {
        for (const item of event.target.querySelectorAll?.(":scope > menuitem:is([tab-group-id], .context-zen-move-to-folder-item)") ?? []) {
          item.setAttribute("ba-group-item", "");
          style(item);
        }
      },
      true
    );
  }

  /**
   * --core-strong: the Master colour as menus, tabs and the top bar draw it.
   * --my-master: the skin's or Master colour itself (selected text, the ring
   * of a skin's address field), light enough to be seen behind words; none
   * while it is MYRA's lime.
   */
  #initCoreStrong() {
    // Once (10.17 recording): every place that kept its own copy follows again.
    if (!Services.prefs.getBoolPref("core.master.matched", false)) {
      Services.prefs.setBoolPref("core.master.matched", true);
      matchEverything();
      Services.prefs.clearUserPref("core.newtab.accent");
      Services.prefs.clearUserPref("core.library.glass-color");
    }
    const apply = () => {
      const root = document.documentElement;
      paintStrong(root);
      const accent = selectionNow();
      for (const [name, value] of [["--my-master", accent?.hex], ["--my-master-ink", accent?.ink]]) {
        value ? root.style.setProperty(name, value) : root.style.removeProperty(name);
      }
    };
    apply();
    ACCENT_PREFS.forEach(pref => Services.prefs.addObserver(pref, apply));
    window.addEventListener("unload", () => ACCENT_PREFS.forEach(pref => Services.prefs.removeObserver(pref, apply)), { once: true });
  }

  /**
   * The floating Library's size, corners and how dark the browser gets
   * behind it (Settings > Personalization > Library).
   */
  #initCoreLibrarySize() {
    const root = document.documentElement;
    const P = "core.library.";
    const int = (name, def, lo, hi) => Math.max(lo, Math.min(hi, Services.prefs.getIntPref(P + name, def)));
    const apply = () => {
      root.style.setProperty("--dk-lib-w", int("width", 1040, 560, 1600) + "px");
      root.style.setProperty("--dk-lib-h", int("height", 640, 380, 1200) + "px");
      root.style.setProperty("--dk-lib-r", int("radius", 28, 0, 36) + "px");
      root.style.setProperty("--dk-lib-dim", int("dim", 24, 0, 70) / 100 + "");
    };
    apply();
    const names = ["width", "height", "radius", "dim"].map(n => P + n);
    for (const name of names) {
      Services.prefs.addObserver(name, apply);
    }
    window.addEventListener("unload", () => names.forEach(name => Services.prefs.removeObserver(name, apply)), { once: true });
  }

  /**
   * Memory Saver: a tab you have not looked at for a while (a
   * setting, 30 minutes to start with) is put to sleep: it stays in the
   * sidebar as it is and loads again when you click it. Never put to sleep:
   * the tab you are on (in each split view too), tabs playing sound or
   * using the camera, microphone or screen, the video shown in the sidebar
   * screen, and pages with something unsaved (Firefox's own check).
   */
  #initCoreMemorySaver() {
    const PREF = "core.memory.sleep-after";
    const minutes = () => Math.max(0, Services.prefs.getIntPref(PREF, 30));
    // Firefox's own safety net (sleep tabs when the Mac is low on memory) is
    // on by default; its default is reset at start-up, so set it here. The
    // checkbox in Settings > Tabs still turns it off.
    try {
      Services.prefs.getDefaultBranch("").setBoolPref("browser.tabs.unloadOnLowMemory", true);
    } catch (e) {}
    const keepAwake = tab => this.#coreMustStayAwake(tab);
    const sweep = () => {
      const after = minutes();
      if (!after) {
        return;
      }
      const limit = Date.now() - after * 60 * 1000;
      // (gBrowser.tabs holds only the space you are in.)
      for (const tab of gZenWorkspaces.allStoredTabs) {
        if (!keepAwake(tab) && (tab.lastAccessed || Date.now()) < limit) {
          try {
            gBrowser.discardBrowser(tab);
          } catch (e) {}
        }
      }
    };
    const timer = setInterval(sweep, 60 * 1000);
    window.addEventListener("unload", () => clearInterval(timer), { once: true });
    window.coreMemorySaver = { sweep };
  }

  /**
   * languages to download (Settings > Languages > the browser's
   * language > Search for more languages). The list is asked for by the
   * Firefox version underneath (159…), not Zen's own version number (1.24…),
   * for which there are no language packs.
   */
  #initCoreLanguagePacks() {
    try {
      const PREF = "extensions.getAddons.langpacks.url";
      const defaults = Services.prefs.getDefaultBranch("");
      const url = defaults.getStringPref(PREF, "");
      if (url.includes("%VERSION%")) {
        defaults.setStringPref(
          PREF,
          url.replace("%VERSION%", encodeURIComponent(Services.appinfo.platformVersion))
        );
      }
    } catch (e) {
      console.error("language packs", e);
    }
  }

  /**
   * the extensions (puzzle) button in the top bar. The browser keeps
   * the address bar clean, so Zen's site button (where Zen lists extensions)
   * is not shown; this button is the way to reach every extension's menu.
   * It only appears when at least one extension is installed.
   */
  #initCoreExtensionsButton() {
    const root = document.documentElement;
    const { AddonManager } = ChromeUtils.importESModule(
      "resource://gre/modules/AddonManager.sys.mjs"
    );
    const update = async () => {
      try {
        const addons = await AddonManager.getAddonsByTypes(["extension"]);
        const any = addons.some(a => a.isActive && !a.isSystem && !a.isBuiltin && !a.hidden);
        root.toggleAttribute("core-no-extensions", !any);
      } catch (e) {
        console.error("extensions button", e);
      }
    };
    const listener = {
      onEnabled: update,
      onDisabled: update,
      onInstalled: update,
      onUninstalled: update,
    };
    AddonManager.addAddonListener(listener);
    window.addEventListener("unload", () => AddonManager.removeAddonListener(listener), { once: true });
    update();
  }

  /**
   * tabs that Memory Saver and the Memory limit never put to
   * sleep: the tab you are on (and the one beside it in a split view), tabs
   * playing sound or sharing the camera, microphone or screen, the video
   * shown in the sidebar screen, tabs still loading, and tabs that are
   * already asleep or not real web pages.
   */
  #coreMustStayAwake(tab) {
    return (
      tab.selected ||
      tab.closing ||
      tab.hasAttribute("pending") ||
      tab.hasAttribute("soundplaying") ||
      tab.hasAttribute("activemedia-blocked") ||
      tab.hasAttribute("sharing") ||
      tab.hasAttribute("ba-mirrored") ||
      tab.hasAttribute("busy") ||
      // A tab shown in a split view next to the one you are on.
      (tab.group?.hasAttribute("split-view-group") && tab.group.tabs?.some(t => t.selected)) ||
      !tab.linkedBrowser?.isRemoteBrowser
    );
  }

  /**
   * Memory limit (Settings > Browsing > Performance): it never
   * puts tabs to sleep (only Memory Saver does, at the time you chose).
   * Instead, the browser quietly frees memory it does not need: the caches of
   * every process (above all the graphics helper's, which otherwise only
   * shrink when the Mac runs short of memory). Measured: about 350 MB back
   * after browsing 8 sites, with every tab still open and ready.
   * It runs only when you are not using the browser (another app in front,
   * or no mouse or keys for 20 seconds), so its short pause is never felt:
   *  - when memory is above your limit, at most every 2 minutes;
   *  - once after the browser has been in the background for a minute.
   * One window does the work for all.
   */
  #initCoreMemoryLimit() {
    const ON_PREF = "core.memory.limit.enabled";
    const LIMIT_PREF = "core.memory.limit";
    const IDLE_SECONDS = 20;
    const AT_MOST_EVERY = 2 * 60 * 1000;
    const BACKGROUND_AFTER = 60 * 1000;
    let busy = false;
    let lastClean = 0;
    let backgroundSince = 0;
    let cleanedThisBackground = false;
    const total = async () => {
      const info = await ChromeUtils.requestProcInfo();
      let bytes = info.memory || 0;
      for (const child of info.children) {
        bytes += child.memory || 0;
      }
      return bytes / 1048576;
    };
    const idleMs = () => {
      try {
        return Cc["@mozilla.org/widget/useridleservice;1"].getService(Ci.nsIUserIdleService).idleTime;
      } catch (e) {
        return 0;
      }
    };
    const clean = () =>
      new Promise(resolve => {
        lastClean = Date.now();
        try {
          Cc["@mozilla.org/memory-reporter-manager;1"]
            .getService(Ci.nsIMemoryReporterManager)
            .minimizeMemoryUsage(() => resolve(true));
        } catch (e) {
          resolve(false);
        }
      });
    const check = async () => {
      if (busy || window.closed || Services.wm.getMostRecentBrowserWindow() !== window) {
        return;
      }
      busy = true;
      try {
        const inBackground = !Services.focus.activeWindow || document.hidden;
        if (!inBackground) {
          backgroundSince = 0;
          cleanedThisBackground = false;
        } else if (!backgroundSince) {
          backgroundSince = Date.now();
        }
        const notInUse = inBackground || idleMs() >= IDLE_SECONDS * 1000;
        if (!notInUse || Date.now() - lastClean < AT_MOST_EVERY) {
          return;
        }
        // Once each time the browser has been in the background a minute.
        if (inBackground && !cleanedThisBackground && Date.now() - backgroundSince >= BACKGROUND_AFTER) {
          cleanedThisBackground = true;
          await clean();
          return;
        }
        // Above your limit.
        if (Services.prefs.getBoolPref(ON_PREF, false)) {
          const limit = Math.max(512, Services.prefs.getIntPref(LIMIT_PREF, 1536));
          if ((await total()) > limit) {
            await clean();
          }
        }
      } catch (e) {
        console.error("memory clean-up", e);
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(check, 10 * 1000);
    window.addEventListener("unload", () => clearInterval(timer), { once: true });
    window.coreMemoryLimit = {
      check,
      total,
      clean,
      state: () => ({ busy, lastClean, backgroundSince, cleanedThisBackground }),
    };
  }

  /**
   * the "Quit the browser" button in the ⌘Q (or close window)
   * dialog takes the New Tab colour (Settings > Appearance > New Tab
   * colour). With Automatic it keeps Zen's own look. Only that dialog.
   */
  #initCoreQuitDialogColor() {
    // Each window watches (the same dialog is styled again, harmlessly).
    let quitLabels = null;
    const observer = dialogWin => {
      try {
        const doc = dialogWin.document;
        const dialog = doc.getElementById("commonDialog");
        const accept = dialog?.getButton("accept");
        if (!accept || doc.documentElement.hasAttribute("ba-arc-quit")) {
          return;
        }
        // Is it the quit dialog? Its main button says "Quit the browser".
        quitLabels ??= new Localization(["branding/brand.ftl", "browser/tabbrowser.ftl"], true)
          .formatValuesSync([
            "tabbrowser-confirm-close-windows-warn-shortcut-button",
            "tabbrowser-confirm-close-windows-button",
            "tabbrowser-confirm-close-tabs-with-key-button",
            "tabbrowser-confirm-close-tabs-button",
          ])
          .filter(Boolean);
        if (!quitLabels.includes(accept.label)) {
          return;
        }
        this.#styleCoreQuitDialog(doc, dialog, accept);
      } catch (e) {
        console.error("quit dialog", e);
      }
    };
    Services.obs.addObserver(observer, "common-dialog-loaded");
    window.addEventListener("unload", () => Services.obs.removeObserver(observer, "common-dialog-loaded"), {
      once: true,
    });
  }

  /**
   * The quit dialog (24 Nov, second design, in the style of the clean
   * confirmation dialogs on Dribbble / Untitled UI): a 400 px card that the
   * frame fits exactly (the first design left an empty strip on the right),
   * the app icon picked in Settings (the Custom one too) at the top left in
   * soft rings of the Quit colour, "Quit the browser?" and one line, a real
   * "Don't ask me again" checkbox, and Cancel and Quit sharing the width.
   * Light or dark like the browser.
   */
  #styleCoreQuitDialog(doc, dialog, accept) {
    const root = doc.documentElement;
    const dialogWin = doc.defaultView;
    const HTML = "http://www.w3.org/1999/xhtml";
    root.setAttribute("ba-arc-quit", "");
    // Light or dark like the browser (Settings > Look > Theme).
    const scheme = Services.prefs.getIntPref("zen.view.window.scheme", 2);
    root.style.colorScheme = scheme == 0 ? "dark" : scheme == 1 ? "light" : "light dark";
    // The frame takes exactly this width (SubDialog reads the root's own
    // width), so the card has no empty strip beside it.
    root.style.width = "400px";
    root.style.minWidth = "400px";
    // 3 Dec 2026: Design 1 (compact sheet) – icon on the left, text beside
    // it, "Don't ask again" on the buttons' row.
    const brand = BRAND_NAME;
    const title = doc.getElementById("infoTitle");
    if (title) {
      title.textContent = `Quit ${brand}?`;
    }
    const titleText = doc.getElementById("titleText");
    if (titleText) {
      titleText.textContent = `Quit ${brand}?`;
    }
    const body = doc.getElementById("infoBody");
    if (body) {
      body.textContent = "Your tabs and spaces will be here when you come back.";
    }
    // The app icon you picked (Settings > Appearance > App icon); Custom is
    // the picture Settings draws into the profile in your colours.
    const icon = doc.getElementById("infoIcon");
    if (icon) {
      const picked = Services.prefs.getStringPref("core.app-icon", "stable");
      let src = "chrome://browser/content/zen-components/app-icon-stable.png";
      if (picked == "stable") {
        // 5.42 recording: MYRA as macOS draws it (glass); Flat is the flat one.
        src = "chrome://browser/content/zen-components/app-icon-glass.png";
      } else if (["light", "beta", "dev", "private", "mono"].includes(picked)) {
        src = `chrome://browser/content/zen-components/app-icon-${picked}.png`;
      } else if (picked == "flat") {
        src = "chrome://browser/content/zen-components/app-icon-stable.png";
      } else if (picked == "custom") {
        const stamp = Services.prefs.getIntPref("core.app-icon.custom-stamp", 0);
        src = `${PathUtils.toFileURI(PathUtils.join(PathUtils.profileDir, "core-app-icon-custom.png"))}?v=${stamp}`;
      }
      icon.setAttribute("src", src);
      icon.addEventListener(
        "error",
        () => icon.setAttribute("src", "chrome://browser/content/zen-components/app-icon-stable.png"),
        { once: true }
      );
    }
    doc.getElementById("infoRow")?.removeAttribute("hidden");
    accept.label = "Quit";
    const cancel = dialog.getButton("cancel");
    for (const extra of [dialog.getButton("extra1"), dialog.getButton("extra2")]) {
      if (extra) {
        extra.hidden = true;
      }
    }
    // "Don't ask me again": our own checkbox. Ticked, Quit also unticks the
    // dialog's "Ask before quitting" box, so the question stops.
    const checkbox = doc.getElementById("checkbox");
    if (checkbox) {
      const row = doc.createElementNS(HTML, "label");
      row.id = "ba-quit-never";
      const box = doc.createElementNS(HTML, "input");
      box.type = "checkbox";
      row.append(box, doc.createTextNode("Don’t ask again"));
      doc.getElementById("dialogGrid")?.append(row);
      doc.addEventListener(
        "dialogaccept",
        () => {
          if (box.checked && checkbox.checked) {
            checkbox.click();
            if (checkbox.checked) {
              checkbox.checked = false;
              checkbox.dispatchEvent(new dialogWin.Event("command", { bubbles: true }));
            }
          }
        },
        true
      );
    }
    // Cancel and Quit share the width of the card.
    const buttonBox = dialog.shadowRoot?.querySelector(".dialog-button-box:not([hidden])") || accept.parentElement;
    if (buttonBox) {
      buttonBox.style.cssText += "; display: flex !important; justify-content: flex-end !important; gap: 8px !important; width: 100% !important; margin: 16px 0 0 !important; padding: 0 !important;";
      for (const spacer of buttonBox.querySelectorAll(".button-spacer")) {
        spacer.hidden = true;
      }
    }
    for (const [button, order] of [[cancel, 1], [accept, 2]]) {
      if (button) {
        button.style.setProperty("order", String(order), "important");
        button.style.setProperty("flex", "0 0 auto", "important");
        button.style.setProperty("margin", "0", "important");
      }
    }
    // Quit in the browser's colour.
    paintStrong(root);
    const style = doc.createElementNS(HTML, "style");
    style.textContent = `
      :root[ba-arc-quit] {
        --q-bg: light-dark(#f6f6f8, #1e2028);
        --q-title: light-dark(#181d27, #f5f5f6);
        --q-text: light-dark(#535862, #94979c);
        --q-line: light-dark(#d5d7da, #373a41);
        --q-soft: light-dark(#ffffff, #22262f);
        background: var(--q-bg) !important;
        color: var(--q-title) !important;
      }
      :root[ba-arc-quit] #commonDialog {
        box-sizing: border-box; width: 100% !important; min-width: 0 !important; max-width: none !important;
        position: relative !important; padding: 18px 18px 18px 18px !important; background: transparent !important;
      }
      :root[ba-arc-quit] #dialogGrid { display: block !important; width: 100%; }
      :root[ba-arc-quit] #infoRow { display: flex !important; flex-direction: row !important; align-items: flex-start !important; gap: 14px; margin: 0 !important; }
      /* App icons carry a clear margin around the tile (about 12%): the
       * icon is drawn a little larger in a 44 px rounded window that trims
       * it, and the rings sit on that window, tight to the tile. */
      :root[ba-arc-quit] #iconContainer {
        display: flex !important; align-items: center; justify-content: center;
        flex: none; width: 44px; height: 44px; margin: 0 !important; border-radius: 11px; overflow: hidden;
        box-shadow: 0 0 0 1px light-dark(rgb(0 0 0 / 0.06), rgb(255 255 255 / 0.08)), 0 4px 12px -4px rgb(0 0 0 / 0.35);
      }
      :root[ba-arc-quit] #infoIcon {
        display: block !important; flex: none; width: 54px !important; height: 54px !important; margin: 0 !important;
      }
      :root[ba-arc-quit] #infoContainer { display: block !important; width: 100%; }
      :root[ba-arc-quit] #titleContainer, :root[ba-arc-quit] #checkboxContainer { display: none !important; }
      :root[ba-arc-quit] #infoTitle {
        display: block !important; margin: 0 0 4px !important; text-align: start;
        font-size: 15px !important; line-height: 20px; font-weight: 650 !important; color: var(--q-title) !important; margin-top: 2px !important;
      }
      :root[ba-arc-quit] #infoBody {
        display: block !important; margin: 0 !important; text-align: start;
        font-size: 13px; line-height: 18px; color: var(--q-text) !important;
      }
      :root[ba-arc-quit] #ba-quit-never {
        position: absolute; left: 76px; bottom: 18px; height: 30px;
        display: flex; align-items: center; gap: 7px; width: fit-content;
        font-size: 12.5px; font-weight: 500; color: var(--q-text); cursor: default; user-select: none;
      }
      :root[ba-arc-quit] #ba-quit-never > input {
        appearance: none; margin: 0; width: 16px; height: 16px; border-radius: 4px;
        border: 1px solid var(--q-line); background: var(--q-soft);
        transition: background-color 0.12s ease, border-color 0.12s ease;
      }
      :root[ba-arc-quit] #ba-quit-never > input:checked {
        background: oklch(from var(--core-strong) min(l, 0.6) c h) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 6.2 5 8.6l4.5-5.2' fill='none' stroke='white' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center / 12px no-repeat; border-color: var(--core-strong);
      }
      :root[ba-arc-quit] #ba-quit-never > input:focus-visible { outline: 2px solid color-mix(in srgb, var(--core-strong) 45%, transparent); outline-offset: 2px; }
      :root[ba-arc-quit] #commonDialog::part(dialog-button)::after { content: none !important; display: none !important; }
    `;
    root.append(style);
    // Cancel and Quit, styled inside the dialog's own button area
    // (::part() cannot be narrowed to one button from outside).
    if (dialog.shadowRoot) {
      const inner = doc.createElementNS(HTML, "style");
      inner.textContent = `
        button[dlgtype="cancel"], button[dlgtype="accept"] {
          appearance: none !important; -moz-default-appearance: none !important; outline: none;
          min-height: 30px !important; height: 30px !important; min-width: 74px !important; margin: 0 !important; padding: 0 14px !important; border-radius: 9px !important;
          font-size: 13px !important; font-weight: 600 !important;
          transition: background-color 0.12s ease, filter 0.12s ease, box-shadow 0.12s ease;
        }
        button[dlgtype="cancel"] {
          background-color: light-dark(rgb(0 0 0 / 0.06), rgb(255 255 255 / 0.09)) !important; color: var(--q-title) !important;
          border: 0 !important; box-shadow: none !important;
        }
        button[dlgtype="cancel"]:is([default], :focus, :active) { background-color: light-dark(rgb(0 0 0 / 0.06), rgb(255 255 255 / 0.09)) !important; border: 0 !important; box-shadow: none !important; }
        button[dlgtype="cancel"]:hover { background-color: light-dark(rgb(0 0 0 / 0.1), rgb(255 255 255 / 0.14)) !important; }
        button[dlgtype="accept"] {
          background-color: var(--core-strong) !important; color: var(--core-strong-ink) !important;
          border: 0 !important; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14) !important;
        }
        button[dlgtype="accept"]:hover { filter: brightness(1.07); }
        button:focus-visible { outline: 2px solid color-mix(in srgb, var(--core-strong) 45%, transparent) !important; outline-offset: 2px; }
      `;
      dialog.shadowRoot.append(inner);
    }
    // The frame was sized for Firefox's layout: fit it to this one.
    dialogWin.requestAnimationFrame?.(() => dialogWin.resizeDialog?.());
    setTimeout(() => dialogWin.resizeDialog?.(), 50);
  }

  /** Cinema: opens it, or switches to it if it is open. */
  openCoreCinema(hash = "") {
    // about:cinema (Firefox's about-page list, AboutRedirector-cpp.patch)
    // shows core-cinema.html; YouTube's player needs that address.
    const url = "about:cinema";
    for (const tab of gBrowser.tabs) {
      if (tab.linkedBrowser?.currentURI?.spec.split("#")[0] == url) {
        gBrowser.selectedTab = tab;
        if (hash) {
          tab.linkedBrowser.loadURI(Services.io.newURI(url + "#" + hash), {
            triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
          });
        }
        return;
      }
    }
    gBrowser.selectedTab = gBrowser.addTrustedTab(url + (hash ? "#" + hash : ""), {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
  }

  /** Right-click on a YouTube video: "Watch in Movie Mode" (Cinema plugin). */
  #initCoreCinemaMenu() {
    // Right-click on a YouTube video page, or on a link to one: "Watch in
    // Cinema" (Cinema plays it in its own room and keeps it in your library).
    const menu = document.getElementById("contentAreaContextMenu");
    if (menu) {
      const item = document.createXULElement("menuitem");
      item.id = "core-watch-in-cinema";
      item.setAttribute("label", "Watch in Movie Mode");
      menu.querySelector("#context-sep-navigation")?.after(item) ?? menu.prepend(item);
      const isVideo = url => /^https:\/\/(www\.|m\.|music\.)?youtube\.com\/(watch|shorts\/|live\/)|^https:\/\/youtu\.be\//.test(url || "");
      menu.addEventListener("popupshowing", event => {
        if (event.target != menu) {
          return;
        }
        const ctx = window.gContextMenu;
        const url = ctx?.onLink && isVideo(ctx.linkURL) ? ctx.linkURL : ctx?.browser?.currentURI?.spec;
        item._baUrl = url;
        item.hidden = !ctx || !Services.prefs.getBoolPref("core.cinema.enabled", true) || !isVideo(url);
      });
      item.addEventListener("command", async () => {
        const { CoreCinema } = ChromeUtils.importESModule(
          "chrome://browser/content/zen-components/CoreCinema.sys.mjs"
        );
        const video = await CoreCinema.call("cinema:youtube", { url: item._baUrl });
        this.openCoreCinema(`play=${video.id}`);
      });
    }
  }

  /** Dark Mode: its key (⌥⇧D, changeable in Settings) turns it on or off for the site you are on. */
  #initCoreDarkModeKey() {
    const { CoreDarkMode } = ChromeUtils.importESModule(
      "resource:///modules/zen/darkmode/CoreDarkMode.sys.mjs"
    );
    const host = () => {
      try {
        const uri = gBrowser.selectedBrowser.currentURI;
        return /^https?$/.test(uri.scheme) ? uri.host : "";
      } catch (e) {
        return "";
      }
    };
    // So you see it worked: the page dims for a moment and a moon (on) or a
    // sun (off) pops up in its middle, like YouTube's play button.
    const signal = on => {
      const stack = gBrowser.selectedBrowser?.closest(".browserStack");
      if (!stack) {
        return;
      }
      stack.querySelector(".ba-darkmode-signal")?.remove();
      const layer = document.createElement("div");
      layer.className = "ba-darkmode-signal";
      layer.toggleAttribute("dark-on", on);
      const badge = document.createElement("div");
      badge.className = "ba-darkmode-signal-badge";
      layer.append(badge);
      stack.append(layer);
      setTimeout(() => layer.remove(), 1300);
    };
    this.toggleSiteDarkMode = () => {
      const h = host();
      if (h && Services.prefs.getBoolPref("core.darkmode.enabled", true)) {
        CoreDarkMode.toggleSite(h);
        signal(CoreDarkMode.isOnFor(h));
      }
    };
  }

  /**
   * a new tab grows into its place in the sidebar, so the tabs
   * and the "New Tab" row below glide down instead of jumping.
   */
  #initCoreTabOpenMotion() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    gBrowser.tabContainer.addEventListener("TabOpen", event => {
      const tab = event.target;
      if (
        document.documentElement.hasAttribute("core-top-tabs") ||
        tab.pinned ||
        tab.hasAttribute("zen-essential") ||
        tab.hasAttribute("zen-glance-tab") ||
        tab.hidden ||
        !document.getElementById("tabbrowser-tabs")?.getAttribute("orient")?.includes("vertical")
      ) {
        return;
      }
      // Start before the first paint, so it never shows at full size first.
      {
        const height = tab.getBoundingClientRect().height || 36;
        tab.animate(
          [
            { height: "0px", minHeight: "0px", maxHeight: "0px", opacity: 0, transform: "translateY(-4px)" },
            { height: `${height}px`, minHeight: `${height}px`, maxHeight: `${height}px`, opacity: 1, transform: "none" },
          ],
          { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
      }
    });
  }

  /**
   * Settings > Max: the browser's special features, like Arc's Max (no AI):
   *  - Instant Links: Shift + Enter on a search opens its top result.
   *  - Tidy Tab Titles: a tab you keep (pin) gets a short, tidy name.
   * (Tidy Tabs, 5-Second Previews and Horizontal tabs switch existing
   * features; see buildMaxPage in the settings.)
   */
  #initCoreMax() {
    const on = name => Services.prefs.getBoolPref(`core.max.${name}`, true);
    // Instant Links.
    gURLBar?.inputField?.addEventListener(
      "keydown",
      event => {
        if (event.key != "Enter" || !event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || !on("instant-links")) {
          return;
        }
        const text = gURLBar.value.trim();
        // Addresses open as usual; only searches jump to their top result.
        if (!text || /^[a-z][a-z0-9+.-]*:\/\//i.test(text) || (!/\s/.test(text) && /\.[a-z]{2,}(\/|$)/i.test(text))) {
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        const url = `https://duckduckgo.com/?q=${encodeURIComponent("\\" + text)}`;
        const where = gURLBar.hasAttribute("zen-newtab") || gBrowser.selectedTab.hasAttribute("zen-empty-tab") ? "tab" : "current";
        gURLBar.handleRevert();
        gURLBar.view.close();
        openTrustedLinkIn(url, where);
      },
      true
    );
    // Tidy Tab Titles: "Inbox (3) - you@gmail.com - Gmail" becomes "Inbox".
    const tidy = title => {
      let t = (title || "").replace(/^\(\d+\)\s*/, "").trim();
      const parts = t.split(/\s+[-|\u2013\u2014\u00b7\u2022:]\s+/).filter(Boolean);
      if (parts.length > 1) {
        t = parts[0].length >= 3 ? parts[0] : parts[1];
      }
      return t.length > 40 ? t.slice(0, 38).trim() + "\u2026" : t;
    };
    const tidyTab = tab => {
      if (!on("tidy-titles") || !tab?.pinned || tab.hasAttribute("zen-essential")) {
        return;
      }
      // A name you gave yourself is never changed.
      if (tab.zenStaticLabel && !tab._baTidyLabel) {
        return;
      }
      const label = tidy(tab.linkedBrowser?.contentTitle || tab.label);
      if (label && label != tab.label) {
        tab.zenStaticLabel = label;
        tab._baTidyLabel = true;
        gBrowser._setTabLabel(tab, label, { _zenChangeLabelFlag: true });
      }
    };
    gBrowser.tabContainer.addEventListener("TabPinned", event => tidyTab(event.target));
    gBrowser.tabContainer.addEventListener("TabUnpinned", event => {
      const tab = event.target;
      if (tab._baTidyLabel) {
        delete tab.zenStaticLabel;
        delete tab._baTidyLabel;
        gBrowser.setTabTitle(tab);
      }
    });
  }

  /**
   * Tabs on top: Customize Toolbar is not offered (its layout is the
   * sidebar's and does not fit the top bar). The sidebar keeps it.
   */
  #initCoreNoCustomize() {
    const root = document.documentElement;
    // While spaces slide past on the top bar, the row's ends fade instead
    // of cutting the tabs off sharply ([ba-space-moving], see the CSS).
    const ws = window.gZenWorkspaces;
    if (ws && !ws._coreChange) {
      ws._coreChange = ws.changeWorkspace.bind(ws);
      let timer = 0;
      ws.changeWorkspace = (...args) => {
        root.setAttribute("ba-space-moving", "");
        clearTimeout(timer);
        const done = () => {
          clearTimeout(timer);
          timer = setTimeout(() => root.removeAttribute("ba-space-moving"), 120);
        };
        timer = setTimeout(() => root.removeAttribute("ba-space-moving"), 1500);
        const result = ws._coreChange(...args);
        Promise.resolve(result).then(done, done);
        return result;
      };
    }
    const onTop = () => root.hasAttribute("core-top-tabs");
    const IDS = ["toolbar-context-customize", "appmenu-customizetoolbar", "menu_customizeToolbars"];
    document.addEventListener(
      "popupshowing",
      () => {
        for (const id of IDS) {
          const item = document.getElementById(id);
          if (item) {
            item.hidden = onTop();
          }
        }
        for (const sep of document.querySelectorAll("#toolbar-context-menu > menuseparator")) {
          // A separator left last (before nothing) is hidden with it.
          const next = sep.nextElementSibling;
          if (next?.id == "toolbar-context-customize" || (!next && onTop())) {
            sep.hidden = onTop();
          }
        }
      },
      true
    );
    const mode = window.gCustomizeMode;
    if (mode && !mode._coreEnter) {
      mode._coreEnter = mode.enter.bind(mode);
      mode.enter = (...args) => (onTop() ? undefined : mode._coreEnter(...args));
    }
  }

  /**
   * Tabs on top: the address field works like the earlier design's. A click only puts
   * the cursor in it (no list of sites drops open, nothing grows); the
   * suggestions come once you type, in a card under the field (see the
   * top-bar stylesheet). The sidebar layout keeps Zen's own behaviour.
   */
  #initCoreOmnibox() {
    const root = document.documentElement;
    const view = window.gURLBar?.view;
    if (!view || view._coreAutoOpen) {
      return;
    }
    const autoOpen = view.autoOpen.bind(view);
    view._coreAutoOpen = autoOpen;
    view.autoOpen = options => (root.hasAttribute("core-top-tabs") ? false : autoOpen(options));
    // Never floats to the middle of the window (⌘L, or typing at once):
    // it stays where it is, like the earlier design's.
    let proto = Object.getPrototypeOf(gURLBar);
    let desc = null;
    while (proto && !(desc = Object.getOwnPropertyDescriptor(proto, "zenUrlbarBehavior"))) {
      proto = Object.getPrototypeOf(proto);
    }
    if (desc?.get) {
      Object.defineProperty(gURLBar, "zenUrlbarBehavior", {
        configurable: true,
        get() {
          return root.hasAttribute("core-top-tabs") ? "default" : desc.get.call(this);
        },
      });
    }
  }

  /**
   * Tabs on top: closes these tabs when one of them is in a group, and says
   * whether it took them on. Closing the last tab of a group deletes the
   * group, and asks first, as Brave does (owner, 27 Dec).
   */
  coreCloseInGroup(tabs) {
    const root = document.documentElement;
    if (!root.hasAttribute("core-top-tabs") || !tabs.some(tab => tab.closest("zen-folder"))) {
      return false;
    }
    const closing = new Set(tabs);
    // The biggest group each tab leaves empty (a group can be inside a group).
    const emptied = new Set();
    for (const tab of tabs) {
      let group = null;
      for (let folder = tab.closest("zen-folder"); folder; folder = folder.parentElement.closest("zen-folder")) {
        const inside = [...folder.querySelectorAll("tab.tabbrowser-tab:not([zen-empty-tab])")];
        if (inside.every(t => closing.has(t) || t.closing)) {
          group = folder;
        }
      }
      if (group) {
        emptied.add(group);
      }
    }
    const close = () => {
      for (const tab of tabs) {
        if (tab.isConnected && ![...emptied].some(group => group.contains(tab))) {
          gBrowser.removeTab(tab, { animate: true });
        }
      }
      for (const group of emptied) {
        this._coreGroupOut(group, () => group.isConnected && group.delete());
      }
    };
    if (emptied.size && Services.prefs.getBoolPref("core.top.group-close-ask", true)) {
      this.#askDeleteGroup(tabs.length > 1 ? "Tabs" : "Tab", emptied.size > 1 ? "Groups" : "Group", close);
    } else {
      close();
    }
    return true;
  }

  /** Brave's question before a group goes with its last tab. */
  #askDeleteGroup(tabWord, groupWord, onYes) {
    if (document.getElementById("core-group-ask")) {
      return;
    }
    const make = (tag, props = {}, ...children) => {
      const el = Object.assign(document.createElement(tag), props);
      el.append(...children);
      return el;
    };
    const dialog = make("dialog", { id: "core-group-ask" });
    const title = make("h2", { id: "core-group-ask-title", textContent: `Close ${tabWord} and Delete ${groupWord}?` });
    const never = make("input", { type: "checkbox" });
    const cancel = make("button", { type: "button", textContent: "Cancel" });
    const remove = make("button", { type: "button", className: "main", textContent: `Delete ${groupWord}`, autofocus: true });
    cancel.addEventListener("click", () => dialog.close());
    remove.addEventListener("click", () => {
      if (never.checked) {
        Services.prefs.setBoolPref("core.top.group-close-ask", false);
      }
      dialog.close();
      onYes();
    });
    dialog.addEventListener("close", () => dialog.remove());
    dialog.setAttribute("aria-labelledby", title.id);
    dialog.append(
      title,
      make("p", { textContent: `This will permanently delete the ${groupWord.toLowerCase()} from your device.` }),
      make("label", {}, never, "Don't Ask Again"),
      make("div", {}, cancel, remove)
    );
    document.documentElement.append(dialog);
    dialog.showModal();
  }

  #initCoreScrollbars() {
    const PREF = "core.view.hide-scrollbars";
    const sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(
      Ci.nsIStyleSheetService
    );
    const uri = Services.io.newURI(
      "data:text/css;charset=utf-8," +
        encodeURIComponent(
          "*, *::before, *::after, :root { scrollbar-width: none !important; }"
        )
    );
    const apply = () => {
      const hide = Services.prefs.getBoolPref(PREF, false);
      const registered = sss.sheetRegistered(uri, sss.AGENT_SHEET);
      if (hide && !registered) {
        sss.loadAndRegisterSheet(uri, sss.AGENT_SHEET);
      } else if (!hide && registered) {
        sss.unregisterSheet(uri, sss.AGENT_SHEET);
      }
    };
    apply();
    Services.prefs.addObserver(PREF, apply);
    window.addEventListener("unload", () =>
      Services.prefs.removeObserver(PREF, apply)
    );
  }

  handleEvent(event) {
    switch (event.type) {
      case "popupshowing":
        this.#onPopupShowing(event);
        break;
      case "popuphidden":
        this.#onPopupHidden(event);
        break;
      case "mousedown":
        this._lastClickPosition = {
          clientX: event.clientX,
          clientY: event.clientY,
        };
        break;
      case "TabClose":
        this.onTabClose(event);
        break;
    }
  }

  /**
   * how switching spaces looks (Settings > Appearance > Space
   * switch): "slide" (Zen's sideways slide) or "none" (at once). Reduced
   * motion always switches at once.
   */
  get coreSpaceSwitchPreset() {
    if (window.gReduceMotion) {
      return "slide";
    }
    return Services.prefs.getStringPref("core.spaces.switch-animation", "slide") == "none"
      ? "none"
      : "slide";
  }

  get motion() {
    if (!window.Motion) {
      Services.scriptloader.loadSubScript(
        "chrome://browser/content/zen-vendor/motion.min.mjs",
        window
      );
    }
    return window.Motion;
  }

  /**
   * Animate an element using Element.animate API.
   * This is not using gZenUIManager.motion, because motion library has some issues
   * with certain properties and we want to have a simple wrapper for that.
   *
   * @param {Element} element
   * @param {object} rawKeyframes - Property to keyframe values. `x`, `y`,
   *   `scaleX` and `scaleY` are folded into a `transform` keyframe.
   * @param {...any} args - Passed through to Element.animate.
   */
  async elementAnimate(element, rawKeyframes, ...args) {
    rawKeyframes = { ...rawKeyframes };
    if (
      (rawKeyframes.y || rawKeyframes.x || rawKeyframes.scale) &&
      !rawKeyframes.transform
    ) {
      const yValues = rawKeyframes.y || [];
      const xValues = rawKeyframes.x || [];
      const scaleYValues = rawKeyframes.scaleY || [];
      const scaleXValues = rawKeyframes.scaleX || [];
      delete rawKeyframes.y;
      delete rawKeyframes.x;
      delete rawKeyframes.scaleY;
      delete rawKeyframes.scaleX;
      rawKeyframes.transform = [];
      if (
        yValues.length !== 0 &&
        xValues.length !== 0 &&
        yValues.length !== xValues.length
      ) {
        console.error("y and x keyframes must have the same length");
      }
      const keyframeLength = Math.max(
        yValues.length,
        xValues.length,
        scaleYValues.length,
        scaleXValues.length
      );
      for (let i = 0; i < keyframeLength; i++) {
        const y = yValues[i] !== undefined ? `translateY(${yValues[i]}px)` : "";
        const x = xValues[i] !== undefined ? `translateX(${xValues[i]}px)` : "";
        const scaleY =
          scaleYValues[i] !== undefined ? `scaleY(${scaleYValues[i]})` : "";
        const scaleX =
          scaleXValues[i] !== undefined ? `scaleX(${scaleXValues[i]})` : "";
        rawKeyframes.transform.push(`${x} ${y} ${scaleX} ${scaleY}`.trim());
      }
    }
    const keyframes = [];
    for (let i = 0; i < Object.values(rawKeyframes)[0].length; i++) {
      const frame = {};
      for (const [property, values] of Object.entries(rawKeyframes)) {
        frame[property] = values[i];
      }
      keyframes.push(frame);
    }
    return new Promise(resolve => {
      const animation = element.animate(keyframes, ...args);
      animation.onfinish = () => resolve();
    });
  }

  /**
   * Shakes an element from side to side to catch the user's eye.
   *
   * @param {Element} element
   * @param {number} delay Milliseconds to wait before shaking.
   */
  shakeElement(element, delay = 0) {
    return this.elementAnimate(
      element,
      { x: [0, -12, 8, -4, 2, 0] },
      { duration: 600, delay, easing: "ease-out" }
    );
  }

  /**
   * Shows a toast message. See nsZenToastManager.show for the options.
   *
   * @param {string} messageId - Fluent id of the message.
   * @param {object} [options]
   */
  showToast(messageId, options = {}) {
    return this.#toasts.show(messageId, options);
  }

  /**
   * Repositions the floating URL bar and lets the sidebar recompute its
   * sizes. Called after layout-affecting changes such as resizes and tab
   * closes.
   *
   * @param {boolean} [fromResizeEvent] - True when triggered by a window
   *   resize, which only needs the URL bar repositioned.
   */
  updateTabsToolbar(fromResizeEvent = false) {
    gURLBar.style.setProperty(
      "--zen-urlbar-top",
      `${window.innerHeight / 2 - FLOATING_URLBAR_HEIGHT / 2}px`
    );
    gURLBar.style.setProperty(
      "--zen-urlbar-width",
      `${Math.min(window.innerWidth / 1.5, FLOATING_URLBAR_MAX_WIDTH)}px`
    );
    // Over the New Tab page the field sits around its middle.
    if (document.getElementById("zen-appcontent-wrapper")?.hasAttribute("core-newtab-page")) {
      const page = gBrowser.selectedBrowser.getBoundingClientRect();
      gURLBar.style.setProperty("--zen-urlbar-top", `${page.top + page.height / 2 - 120}px`);
    }
    // in the Dia-style layout, centre the floating command bar
    // over the page card instead of the whole window.
    const pageCard = document.getElementById("zen-appcontent-wrapper");
    if (
      pageCard &&
      !document.documentElement.hasAttribute("zen-single-toolbar") &&
      !document.documentElement.hasAttribute("ba-single-search")
    ) {
      const card = window.windowUtils.getBoundsWithoutFlushing(pageCard);
      if (card.width > 0) {
        gURLBar.style.setProperty(
          "--core-urlbar-left",
          `${card.left + card.width / 2}px`
        );
        gURLBar.style.setProperty(
          "--zen-urlbar-width",
          `${Math.min(card.width / 1.3, FLOATING_URLBAR_MAX_WIDTH)}px`
        );
      }
    } else {
      gURLBar.style.removeProperty("--core-urlbar-left");
    }
    gZenVerticalTabsManager.actualWindowButtons.removeAttribute(
      "zen-has-hover"
    );
    gZenVerticalTabsManager.recalculateURLBarHeight(!fromResizeEvent);
    if (!this._preventToolbarRebuild && !fromResizeEvent) {
      setTimeout(() => {
        gZenWorkspaces.updateTabsContainers();
      }, 0);
    }
    this._preventToolbarRebuild = false;
  }

  onTabClose(event = undefined) {
    if (!event?.target?._closedInMultiselection) {
      this.updateTabsToolbar();
    }
  }

  onFloatingURLBarOpen() {
    requestAnimationFrame(() => {
      this.updateTabsToolbar();
    });
  }

  /**
   * Adds the 'has-popup-menu' attribute to the element when popup is opened on it.
   *
   * @param {Element} element element to track
   */
  addPopupTrackingAttribute(element) {
    this.#popupTrackingElements.add(element);
  }

  // On macOS, the app menu panel is displayed as a native NSPopover which
  // silently clips content beyond the screen without informing Firefox's
  // layout engine. This makes bottom menu items unreachable by scrolling.
  // Setting max-height based on available screen space lets Firefox's layout
  // handle the constraint, enabling proper overflow scrolling.
  // See gh-12782
  #constrainNativePopoverHeight(panel) {
    if (!NATIVE_POPOVER_PANELS.includes(panel.id)) {
      return;
    }
    // NSPopover adds 13px of chrome on all sides (26px vertical total),
    // measured via Accessibility Inspector on macOS 26 (Tahoe).
    // Previous macOS versions have similar or smaller values, so this is a
    // conservative upper bound.
    const popoverChrome = 26;
    panel.style.maxHeight = `${window.screen.availHeight - popoverChrome}px`;
  }

  #onPopupShowing(showEvent) {
    if (
      AppConstants.platform === "macosx" &&
      Services.prefs.getBoolPref("widget.macos.native-context-menus", false)
    ) {
      this.#constrainNativePopoverHeight(showEvent.target);
    }
    const target = showEvent.explicitOriginalTarget;
    for (const el of this.#popupTrackingElements) {
      // target may be inside a shadow root, not directly under the element
      // we also ignore menus inside panels
      if (
        !el.contains(target) ||
        (Element.isInstance(target) && target?.closest("panel")) ||
        // See bug #7590: Ignore menupopup elements opening.
        // Also see #10612 for the exclusion of the zen-appcontent-navbar-wrapper
        (target.tagName === "menupopup" &&
          el.id !== "zen-appcontent-navbar-wrapper")
      ) {
        continue;
      }
      document.removeEventListener("mousemove", this.#removeHasPopupAttribute);
      gZenCompactModeManager._setElementExpandAttribute(
        el,
        true,
        "has-popup-menu"
      );
      this.#currentPopup = showEvent.target;
      this.#currentPopupTrackElement = el;
      break;
    }
  }

  #onPopupHidden(hideEvent) {
    if (!this.#currentPopup || this.#currentPopup !== hideEvent.target) {
      return;
    }
    const element = this.#currentPopupTrackElement;
    const collapse = () =>
      gZenCompactModeManager._setElementExpandAttribute(
        element,
        false,
        "has-popup-menu"
      );
    if (document.getElementById("main-window").matches(":hover")) {
      collapse();
    } else {
      // Keep the element open until the mouse comes back into the window.
      this.#removeHasPopupAttribute = collapse;
      document.addEventListener("mousemove", collapse, { once: true });
    }
    this.#currentPopup = null;
    this.#currentPopupTrackElement = null;
  }

  /**
   * Picks the anchor corner for panels so they open towards the content
   * area, depending on where the sidebar and toolbar are.
   *
   * @param {Element} panel
   * @param {Element} anchor
   * @returns {string} A XUL popup position such as "bottomleft topleft".
   */
  panelUIPosition(panel, anchor) {
    // The alignment position of the panel is determined during the "popuppositioned" event
    // when the panel opens. The alignment positions help us determine in which orientation
    // the panel is anchored to the screen space.
    //
    // *  "after_start": The panel is anchored at the top-left     corner in LTR locales, top-right    in RTL locales.
    // *    "after_end": The panel is anchored at the top-right    corner in LTR locales, top-left     in RTL locales.
    // * "before_start": The panel is anchored at the bottom-left  corner in LTR locales, bottom-right in RTL locales.
    // *   "before_end": The panel is anchored at the bottom-right corner in LTR locales, bottom-left  in RTL locales.
    //
    //   ┌─Anchor(LTR)          ┌─Anchor(RTL)
    //   │       Anchor(RTL)─┐  │       Anchor(LTR)─┐
    //   │                   │  │                   │
    //   x───────────────────x  x───────────────────x
    //   │                   │  │                   │
    //   │       Panel       │  │       Panel       │
    //   │   "after_start"   │  │    "after_end"    │
    //   │                   │  │                   │
    //   └───────────────────┘  └───────────────────┘
    //
    //   ┌───────────────────┐  ┌───────────────────┐
    //   │                   │  │                   │
    //   │       Panel       │  │       Panel       │
    //   │   "before_start"  │  │    "before_end"   │
    //   │                   │  │                   │
    //   x───────────────────x  x───────────────────x
    //   │                   │  │                   │
    //   │       Anchor(RTL)─┘  │       Anchor(LTR)─┘
    //   └─Anchor(LTR)          └─Anchor(RTL)
    //
    // The default choice for the panel is "after_start", to match the content context menu's alignment. However, it is
    // possible to end up with any of the four combinations. Before the panel is opened, the XUL popup manager needs to
    // make a determination about the size of the panel and whether or not it will fit within the visible screen area with
    // the intended alignment. The manager may change the panel's alignment before opening to ensure the panel is fully visible.
    //
    // For example, if the panel is opened such that the bottom edge would be rendered off screen, then the XUL popup manager
    // will change the alignment from "after_start" to "before_start", anchoring the panel's bottom corner to the target screen
    // location instead of its top corner. This transformation ensures that the whole of the panel is visible on the screen.
    //
    // When the panel is anchored by one of its bottom corners (the "before_..." options), then it causes unintentionally odd
    // behavior where dragging the text-area resizer downward with the mouse actually grows the panel's top edge upward, since
    // the bottom of the panel is anchored in place. We want to disable the resizer if the panel was positioned to be anchored
    // from one of its bottom corners.
    let block = "bottomleft";
    let inline = "topleft";
    if (anchor?.closest("#zen-sidebar-top-buttons")) {
      block = "topleft";
    }
    const singleToolbar = gZenVerticalTabsManager._hasSetSingleToolbar;
    if (
      (singleToolbar && gZenVerticalTabsManager._prefsRightSide) ||
      (panel?.id === "zen-unified-site-data-panel" && !singleToolbar) ||
      (panel?.id === "unified-extensions-panel" && singleToolbar)
    ) {
      block = "bottomright";
      inline = "topright";
    }
    return `${block} ${inline}`;
  }

  handleNewTab(...args) {
    return this.#urlbar.handleNewTab(...args);
  }

  /**
   * The clipboard text a new tab would be opened with, shaped the same way
   * BrowserCommands.openTab shapes it, or an empty string when there is
   * nothing to paste.
   *
   * @returns {string}
   */
  clipboardForNewTab() {
    const clipboard = readFromClipboard();
    if (!clipboard) {
      return "";
    }
    return UrlbarShared.stripUnsafeProtocolOnPaste(clipboard).trim();
  }

  /**
   * Whether a new tab request is the accel click on a new tab button that asks
   * for the clipboard to be pasted and searched, which the button advertises
   * while the accel key is held over it.
   *
   * @param {Event} [event] - The event that asked for the new tab.
   * @returns {boolean}
   */
  newTabButtonWantsClipboard(event) {
    // A XUL command event wraps the one that caused it, and only the innermost
    // of them is targeted at the button itself.
    let source = event;
    while (source?.sourceEvent) {
      source = source.sourceEvent;
    }
    if (source?.target?.id !== "tabs-newtab-button") {
      return false;
    }
    // Command events carry the modifiers but not getModifierState, so resolve
    // the accel key the way BrowserUtils.whereToOpenLink does.
    return AppConstants.platform === "macosx" ? source.metaKey : source.ctrlKey;
  }

  matchesCloseToken(closeToken, event) {
    return this.#urlbar.matchesCloseToken(closeToken, event);
  }

  _isOwner(closeSeq) {
    return this.#urlbar.isOwner(closeSeq);
  }

  onUrlbarOpen() {
    this.#urlbar.onUrlbarOpen();
  }

  onUrlbarClose() {
    this.#urlbar.onUrlbarClose();
  }

  enableCommandsMode(event) {
    this.#urlbar.enableCommandsMode(event);
  }

  getOpenUILinkWhere(url, browser, openUILinkWhere) {
    return this.#urlbar.getOpenUILinkWhere(url, browser, openUILinkWhere);
  }

  openAndChangeToTab(url, options) {
    const browserWindow = window.parent || window;
    const tab = browserWindow.gBrowser.addTrustedTab(url, options);
    browserWindow.gBrowser.selectedTab = tab;
    return tab;
  }

  generateUuidv4() {
    return Services.uuid.generateUUID().toString();
  }

  // Section: startup DOM tweaks

  #addCompactModeButtonIfNeeded() {
    const kPref = "zen.ui.migration.compact-mode-button-added";
    const navbarPlacements = CustomizableUI.getWidgetIdsInArea(
      "zen-sidebar-top-buttons"
    );
    try {
      if (
        !navbarPlacements.length &&
        !Services.prefs.getBoolPref(kPref, false)
      ) {
        CustomizableUI.addWidgetToArea(
          "zen-toggle-compact-mode",
          "zen-sidebar-top-buttons",
          0
        );
        gZenVerticalTabsManager._topButtonsSeparatorElement.before(
          document.getElementById("zen-toggle-compact-mode")
        );
      }
    } catch (e) {
      console.error("Error adding compact mode button to sidebar:", e);
    }
    Services.prefs.setBoolPref(kPref, true);
  }

  // Mirrors the bookmarks toolbar visibility on the root element for CSS.
  #initBookmarkCollapseListener() {
    const bookmarkToolbar = document.getElementById("PersonalToolbar");
    const update = visible => {
      document.documentElement.toggleAttribute("zen-has-bookmarks", visible);
    };
    // Set it initially if bookmarks toolbar is visible, customizable UI
    // is ran before this function.
    update(!bookmarkToolbar.hasAttribute("collapsed"));
    bookmarkToolbar.addEventListener("toolbarvisibilitychange", event =>
      update(event.detail.visible)
    );
  }

  #debloatContextMenus() {
    if (!Services.prefs.getBoolPref("zen.view.context-menu.refresh", false)) {
      return;
    }
    const contextMenusToClean = [
      // Remove the 'new tab below' context menu.
      // reason: It doesn't properly work with zen and it's philosophy of not having
      //   new tabs. It's also semi-not working as it doesn't create a new tab below
      //   the current one.
      "context_openANewTab",
    ];
    for (const id of contextMenusToClean) {
      document.getElementById(id)?.setAttribute("hidden", "true");
    }
  }

  // Rotates the "create new" plus icon while its popup is open.
  #initCreateNewPopup() {
    const onShowing = ({ currentTarget: popup }) => {
      const button = document.getElementById("zen-create-new-button");
      if (!button) {
        return;
      }
      const image = button.querySelector("image");
      button.setAttribute("open", "true");
      this.motion.animate(
        image,
        { transform: ["rotate(0deg)", "rotate(45deg)"] },
        { duration: 0.2 }
      );
      popup.addEventListener(
        "popuphidden",
        () => {
          button.removeAttribute("open");
          this.motion.animate(
            image,
            { transform: ["rotate(45deg)", "rotate(0deg)"] },
            { duration: 0.2 }
          );
        },
        { once: true }
      );
    };
    for (const id of ["zenCreateNewPopup", "coreCreateArcPopup"]) {
      document.getElementById(id).addEventListener("popupshowing", onShowing);
    }
    document
      .getElementById("core-create-arc-boost")
      .addEventListener("command", () =>
        document.getElementById("cmd_coreNewBoost").doCommand()
      );
  }

  // The + menu in Arc's look (17 Dec, 12.33 recording), measured from Arc: its
  // right edge is 16 px past the middle of the +, its card ends 32 px above it,
  // and its arrow points 3 px left of it. Drawn in zen-browser-ui.css.
  openCoreCreateArcMenu(button, event) {
    const popup = document.getElementById("coreCreateArcPopup");
    document.getElementById("core-create-arc-boost").disabled =
      !Services.prefs.getBoolPref("zen.boosts.enabled", false) ||
      !/^https?$/.test(gBrowser.currentURI.scheme);
    const rect = button.getBoundingClientRect();
    const middle = rect.left + rect.width / 2;
    popup.setAttribute("core-open", "true"); // plays the opening
    popup.addEventListener(
      "popuphidden",
      () => popup.removeAttribute("core-open"),
      { once: true }
    );
    popup.addEventListener(
      "popupshown",
      () => {
        const card = popup.getOuterScreenRect();
        const left = card.left - window.mozInnerScreenX;
        popup.style.setProperty("--core-create-arrow", `${middle - 3 - left}px`);
        // With the + near the top the menu opens under it: no arrow then.
        popup.toggleAttribute(
          "core-below",
          card.top - window.mozInnerScreenY > rect.top
        );
        // Like Arc, New Tab (the last row) is picked when the menu opens.
        const tip = Cc["@mozilla.org/text-input-processor;1"].createInstance(
          Ci.nsITextInputProcessor
        );
        if (tip.beginInputTransaction(window, () => true)) {
          const up = new KeyboardEvent("", {
            key: "ArrowUp",
            code: "ArrowUp",
            keyCode: KeyEvent.DOM_VK_UP,
          });
          tip.keydown(up);
          tip.keyup(up);
        }
      },
      { once: true }
    );
    popup.openPopup(button, {
      position: "before_end",
      x: 16 - rect.width / 2,
      y: rect.height / 2 - 26,
      triggerEvent: event,
    });
  }
}

window.gZenUIManager = new nsZenUIManager();
