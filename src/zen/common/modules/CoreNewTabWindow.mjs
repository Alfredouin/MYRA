// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * The window's side of New Tab: its search, its cover and its colours.
 * Each part is started by gZenUIManager, which is `this` in it.
 */

import { nsZenUIManager } from "chrome://browser/content/ZenUIManager.mjs";

/**
 * "New tab" setting (zen.urlbar.replace-newtab):
 *  - true: ⌘T shows the floating search; a tab opens only once you pick a
 *    result (Zen's behaviour, redesigned below in CSS).
 *  - false: ⌘T opens a real new tab with the browser's page: no top bar,
 *    just a search box in the middle with the cursor already in it.
 */
export function initCoreNewTab() {
  const URL = nsZenUIManager.CORE_NEWTAB_URL;
  const PREF = "zen.urlbar.replace-newtab";
  const { AboutNewTab } = ChromeUtils.importESModule(
    "resource:///modules/AboutNewTab.sys.mjs"
  );
  for (const page of [URL, nsZenUIManager.CORE_EASEL_URL]) {
    if (!window.gInitialPages.includes(page)) {
      window.gInitialPages.push(page);
    }
  }
  const applyPref = () => {
    if (Services.prefs.getBoolPref(PREF, false)) {
      if (AboutNewTab.newTabURL == URL) {
        AboutNewTab.resetNewTabURL();
      }
    } else if (AboutNewTab.newTabURL != URL) {
      AboutNewTab.newTabURL = URL;
    }
  };
  applyPref();
  Services.prefs.addObserver(PREF, applyPref);

  const wrapper = document.getElementById("zen-appcontent-wrapper");
  const updatePageState = () => {
    wrapper?.toggleAttribute(
      "core-newtab-page",
      this.isCoreTopBar && this.isOnCoreNewTabPage
    );
    if (this._hasLoadedDOM) {
      this.updateTabsToolbar(true);
    }
  };

  // Firefox's own empty new tab (e.g. the tab shown when the browser starts)
  // becomes the browser's new tab page when that page is chosen.
  const replaceEmptyTab = (browser, { blankToo = false } = {}) => {
    const spec = browser?.currentURI?.spec ?? "";
    const tab = browser && gBrowser.getTabForBrowser(browser);
    const isEmptyStartTab =
      blankToo &&
      spec == "about:blank" &&
      tab &&
      !tab.hasAttribute("zen-empty-tab") &&
      !tab.hasAttribute("pending") &&
      !browser.canGoBack;
    // The tab shown at start-up is always the new tab page; other new
    // tabs follow the "New tab opens" setting.
    if (
      !browser ||
      (!isEmptyStartTab &&
        (Services.prefs.getBoolPref(PREF, false) ||
          !/^about:(newtab|home)$/.test(spec)))
    ) {
      return;
    }
    browser.loadURI(Services.io.newURI(URL), {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
  };
  // Every new tab page tab shows the brand's tab icon (brand guide, page 8).
  const ICON = "chrome://browser/content/zen-components/core-favicon.svg";
  const setNewTabIcon = tab => {
    const spec = tab?.linkedBrowser?.currentURI?.spec;
    // 9.53 recording: the tab was titled with the page's address
    // ("browser/content/zen-components/core-…"); it is always New Tab.
    if (spec == URL && tab.label != "New Tab" && gBrowser._setTabLabel) {
      gBrowser._setTabLabel(tab, "New Tab");
    }
    if (
      spec == URL ||
      tab?.getAttribute("label") == "New Tab" && tab.hasAttribute("pending")
    ) {
      if (tab.getAttribute("image") != ICON) {
        gBrowser.setIcon(tab, ICON);
      }
    }
  };
  gBrowser.tabContainer.addEventListener("TabAttrModified", event => {
    if (event.detail?.changed?.some(c => c == "image" || c == "label")) {
      setNewTabIcon(event.target);
    }
  });
  gZenWorkspaces.promiseInitialized.finally(() => {
    for (const tab of gBrowser.tabs) {
      setNewTabIcon(tab);
      // The blank tab Zen opens at start-up also becomes the new tab page.
      replaceEmptyTab(tab.linkedBrowser, {
        blankToo: !Services.prefs.getBoolPref("zen.urlbar.open-on-startup", true),
      });
    }
  });
  // The browser always starts on its new tab page (never on the empty tab
  // with the address field), once the last session's tabs are back.
  const { BrowserWindowTracker } = ChromeUtils.importESModule(
    "resource:///modules/BrowserWindowTracker.sys.mjs"
  );
  if (BrowserWindowTracker.windowCount <= 1 && !window.gZenStartupNewTabDone) {
    window.gZenStartupNewTabDone = true;
    const { SessionStore } = ChromeUtils.importESModule(
      "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs"
    );
    Promise.all([
      gZenWorkspaces.promiseInitialized,
      SessionStore.promiseAllWindowsRestored,
    ])
      .then(() => {
        // Restored tabs that have not loaded yet still say about:blank;
        // their real address is in the session data.
        const addressOf = tab => {
          const spec = tab.linkedBrowser?.currentURI?.spec ?? "";
          if (spec != "about:blank") {
            return spec;
          }
          try {
            const state = JSON.parse(SessionStore.getTabState(tab));
            return state.entries?.[(state.index ?? 1) - 1]?.url ?? spec;
          } catch (e) {
            return spec;
          }
        };
        const isNewTabPage = tab =>
          !tab.pinned &&
          !tab.hasAttribute("zen-essential") &&
          !tab.hasAttribute("zen-empty-tab") &&
          [URL, "about:newtab", "about:home", "about:blank"].includes(addressOf(tab));
        // Start like Arc (zen.urlbar.open-on-startup, on by default): an
        // empty window with the floating search open, no New Tab page.
        if (Services.prefs.getBoolPref("zen.urlbar.open-on-startup", true)) {
          for (const tab of gBrowser.visibleTabs.filter(isNewTabPage)) {
            gBrowser.removeTab(tab, { animate: false, skipSessionStore: true });
          }
          gZenWorkspaces.selectEmptyTab?.();
          // The search opens once the start-up focus work is done, and
          // again if that work closed it, until you do anything yourself.
          let touched = false;
          const touch = () => (touched = true);
          window.addEventListener("mousedown", touch, { capture: true, once: true });
          window.addEventListener("keydown", touch, { capture: true, once: true });
          const tryOpen = () => {
            if (window.closed || touched || document.documentElement.hasAttribute("zen-welcome-stage")) {
              return;
            }
            if (gBrowser.selectedTab.hasAttribute("zen-empty-tab") && !gURLBar.view.isOpen) {
              gZenUIManager.handleNewTab(false, false, "tab", true);
            }
          };
          for (const ms of [300, 900, 1800]) {
            setTimeout(tryOpen, ms);
          }
          return;
        }
        // With Floating Search chosen for ⌘T this is the same page, drawn
        // completely empty (core-newtab.js, 9.53 recording).
        const startTab =
          gBrowser.visibleTabs.find(isNewTabPage) ??
          gBrowser.addTrustedTab(URL, { inBackground: false });
        gBrowser.selectedTab = startTab;
        // One start page is enough: other empty new tabs (left from earlier
        // sessions or opened by the start-up itself) go away.
        for (const tab of gBrowser.visibleTabs.filter(isNewTabPage)) {
          if (tab !== startTab) {
            gBrowser.removeTab(tab, { animate: false, skipSessionStore: true });
          }
        }
      })
      .catch(e => console.error("start page", e));
  }
  gBrowser.tabContainer.addEventListener("TabSelect", updatePageState);
  this._coreNewTabListener = {
    QueryInterface: ChromeUtils.generateQI([
      "nsIWebProgressListener",
      "nsISupportsWeakReference",
    ]),
    onLocationChange: (webProgress, request, location) => {
      if (!webProgress?.isTopLevel) {
        return;
      }
      updatePageState();
      if (location?.spec == URL) {
        const tab = gBrowser.getTabForBrowser(
          webProgress.browsingContext?.embedderElement
        );
        setTimeout(() => setNewTabIcon(tab), 0);
      }
      if (/^about:(newtab|home)$/.test(location?.spec ?? "")) {
        replaceEmptyTab(webProgress.browsingContext?.embedderElement);
      }
      // The browser new tab page: the cursor goes straight into the page's
      // own search box (nothing opens on top of the page until you type).
      if (location?.spec == URL) {
        setTimeout(() => {
          if (
            this.isOnCoreNewTabPage &&
            !gURLBar.hasAttribute("breakout-extend")
          ) {
            gBrowser.selectedBrowser.focus();
          }
        }, 0);
      }
      // The browser never shows Firefox's old settings page: send it to the
      // settings window instead.
      const spec = location?.spec ?? "";
      if (/^about:(preferences|settings|logins)\b/.test(spec)) {
        const tab = gBrowser.selectedTab;
        if (spec.startsWith("about:logins")) {
          this.openCoreSettingsPane("passwords");
        } else {
          window.openPreferences();
        }
        setTimeout(() => {
          if (tab.linkedBrowser.canGoBack) {
            tab.linkedBrowser.goBack();
          } else if (gBrowser.tabs.length > 1) {
            gBrowser.removeTab(tab);
          } else {
            tab.linkedBrowser.loadURI(Services.io.newURI(URL), {
              triggeringPrincipal:
                Services.scriptSecurityManager.getSystemPrincipal(),
            });
          }
        }, 0);
      }
    },
  };
  gBrowser.addProgressListener(this._coreNewTabListener);
  updatePageState();
}

export function initCoreSiteColor() {
  const PREF = "core.view.match-site-color";
  const root = document.documentElement;
  const wrapper = document.getElementById("zen-appcontent-wrapper");
  if (!wrapper) {
    return;
  }
  const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  let sampling = false;
  let lastBrowser = null;
  // Each tab's last colour, so switching tabs shows it at once instead of
  // sampling a page that has not painted yet (which reads as white).
  const remembered = new WeakMap();
  // The New Tab page always has the same one, so a new tab has it from the
  // start (10.11 recording: it was white, then turned black).
  const NEWTAB_COLOR = "core.newtab.top-color";
  const isNewTab = browser => browser.currentURI?.spec == BROWSER_NEW_TAB_URL || browser.closest(".browserStack")?.hasAttribute("ba-newtab-cover");
  // What that colour comes from: the page's picture and its darkness.
  const newTabLook = () => [this.coreSpecialPicture(), Services.prefs.getIntPref("core.newtab.special-dim", 0), Services.prefs.getBoolPref("zen.urlbar.replace-newtab", true), root.getAttribute("zen-should-be-dark-mode")].join("|");
  const colorOf = browser => {
    if (!isNewTab(browser)) {
      return remembered.get(browser);
    }
    try {
      const { look, color } = JSON.parse(Services.prefs.getStringPref(NEWTAB_COLOR, ""));
      return look == newTabLook() ? color : null;
    } catch (e) {
      return null;
    }
  };
  let switchedAt = 0;
  // The Fixed glass address row keeps its own glass and light text, so the
  // site's colour must not turn its text black (8.19 recording).
  const glassDocked = () => {
    const R = document.documentElement;
    return R.hasAttribute("core-top-tabs") && R.hasAttribute("core-docked-bar") && !R.hasAttribute("ba-hide-toolbar") && !R.hasAttribute("core-skin");
  };
  const apply = (r, g, b) => {
    if (glassDocked()) {
      clear();
      return;
    }
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const tone = luminance < 0.55 ? "dark" : "light";
    const color = `rgb(${r}, ${g}, ${b})`;
    // Written only when it changes: each write restyles the window.
    if (root.getAttribute("core-site-tone") == tone && root.style.getPropertyValue("--core-site-color") == color && wrapper.getAttribute("core-site-tone") == tone) {
      return;
    }
    wrapper.style.setProperty("--core-site-color", color);
    wrapper.setAttribute("core-site-tone", tone);
    document.documentElement.style.setProperty("--core-site-color", color);
    document.documentElement.setAttribute("core-site-tone", tone);
  };

  const clear = () => {
    wrapper.style.removeProperty("--core-site-color");
    wrapper.removeAttribute("core-site-tone");
    // The selected tab on the top strip shares the bar's colour.
    document.documentElement.style.removeProperty("--core-site-color");
    document.documentElement.removeAttribute("core-site-tone");
  };

  // While the window is being resized (zoom, full screen, dragging its
  // edge) no snapshots are taken: each one stalls a frame of the resize.
  let resizing = false;
  let resizeTimer = null;
  // A skin paints its own bars and never uses the site's colour; under a
  // dark page the colour still turned the toolbar icons and their hover
  // white on Helium's light row, so they could not be seen (1.15 recording).
  const skinned = () => document.documentElement.hasAttribute("core-skin");
  const sample = async () => {
    if (sampling || resizing || !Services.prefs.getBoolPref(PREF, true) || skinned()) {
      if (!Services.prefs.getBoolPref(PREF, true) || skinned()) {
        clear();
      }
      return;
    }
    const browser = gBrowser.selectedBrowser;
    const windowGlobal = browser?.browsingContext?.currentWindowGlobal;
    // Without forcing a layout (clientWidth did, on every call).
    const width = browser ? Math.round(window.windowUtils.getBoundsWithoutFlushing(browser).width) : 0;
    // Still loading (a tab restored after restart reads as blank): keep
    // the current colour until the page is drawn. A snapshot of a page
    // that is still loading also forces its layout early (a console
    // warning); the page's load end samples again.
    if (
      browser?.webProgress?.isLoadingDocument ||
      gBrowser.selectedTab.hasAttribute("pending") ||
      (browser?.currentURI?.spec == "about:blank" && !gBrowser.selectedTab.hasAttribute("zen-empty-tab"))
    ) {
      return;
    }
    // A blank page has no colour of its own: keep the default bar.
    // Split panes each have their own light header, so the strip keeps
    // the card colour there instead of one page's colour.
    if (
      !windowGlobal ||
      !width ||
      browser.currentURI?.spec == "about:blank" ||
      gBrowser.selectedTab.hasAttribute("zen-empty-tab") ||
      gBrowser.selectedTab.group?.hasAttribute("split-view-group")
    ) {
      clear();
      return;
    }
    // The New Tab page's is known already: a snapshot of it draws the whole
    // picture again (~75 ms), several times for each new tab.
    const known = isNewTab(browser) && colorOf(browser);
    if (known) {
      apply(known.r, known.g, known.b);
      return;
    }
    sampling = true;
    try {
      // The top 8 rows of what is visible right now, at half size.
      const bitmap = await windowGlobal.drawSnapshot(
        new DOMRect(0, 0, width, 8),
        0.5,
        "rgb(255,255,255)"
      );
      if (browser != gBrowser.selectedBrowser) {
        return;
      }
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(bitmap, 0, 0);
      bitmap.close?.();
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      // The most common colour wins (logos and buttons are ignored).
      const buckets = new Map();
      for (let i = 0; i < data.length; i += 4) {
        const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
        const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
        bucket.n++;
        bucket.r += data[i];
        bucket.g += data[i + 1];
        bucket.b += data[i + 2];
        buckets.set(key, bucket);
      }
      let best = null;
      for (const bucket of buckets.values()) {
        if (!best || bucket.n > best.n) {
          best = bucket;
        }
      }
      if (!best) {
        clear();
        return;
      }
      const r = Math.round(best.r / best.n);
      const g = Math.round(best.g / best.n);
      const b = Math.round(best.b / best.n);
      // Mid-switch, or a page still loading (blank white until it draws):
      // keep the current colour; the page's own one is read once it stops.
      if (Date.now() - switchedAt < 400 || gBrowser.selectedTab.hasAttribute("busy")) {
        return;
      }
      remembered.set(browser, { r, g, b });
      if (isNewTab(browser)) {
        Services.prefs.setStringPref(NEWTAB_COLOR, JSON.stringify({ look: newTabLook(), color: { r, g, b } }));
      }
      apply(r, g, b);
    } catch (e) {
      // Pages that cannot be drawn (e.g. still loading) keep the default.
    } finally {
      sampling = false;
    }
  };

  // Many calls in a row (a folder restoring dozens of tabs at startup sent
  // one per tab, ~0.3 s of work) become one: now and three later looks.
  let soonTimers = [];
  let soonQueued = false;
  const sampleSoon = () => {
    if (soonQueued) {
      return;
    }
    soonQueued = true;
    for (const timer of soonTimers) {
      clearTimeout(timer);
    }
    Promise.resolve().then(() => {
      soonQueued = false;
      sample();
      soonTimers = [150, 500, 1200].map(delay => setTimeout(sample, delay));
    });
  };

  // Joining or separating split tabs changes the colour without a tab switch.
  // Only the open tab's split matters; other tabs moving into folders don't.
  for (const type of ["TabGrouped", "TabUngrouped", "TabGroupRemoved"]) {
    gBrowser.tabContainer.addEventListener(type, event => {
      const tab = event.detail?.tab ?? event.detail ?? event.target;
      const selected = gBrowser.selectedTab;
      if (type == "TabGroupRemoved" || tab == selected || !(tab instanceof Element) || tab.contains?.(selected)) {
        sampleSoon();
      }
    });
  }
  gBrowser.tabContainer.addEventListener("TabSelect", () => {
    if (lastBrowser == gBrowser.selectedBrowser) {
      return;
    }
    lastBrowser = gBrowser.selectedBrowser;
    const tab = gBrowser.selectedTab;
    const known = colorOf(lastBrowser);
    // A restored tab reads as about:blank until it loads, so only a real
    // empty tab (or a split) resets the colour; others keep it meanwhile.
    if (tab.hasAttribute("zen-empty-tab") || tab.group?.hasAttribute("split-view-group")) {
      clear();
    } else if (known) {
      apply(known.r, known.g, known.b);
    }
    // Right after a switch the page may not be drawn yet and reads wrong;
    // a known colour is trusted until then. Real changes show up later.
    switchedAt = known ? Date.now() : 0;
    for (const delay of [450, 900, 1600]) {
      setTimeout(sample, delay);
    }
  });
  // Kept on the manager: the browser only holds a weak reference to it.
  this._coreSiteColorListener = {
    QueryInterface: ChromeUtils.generateQI([
      "nsIWebProgressListener",
      "nsISupportsWeakReference",
    ]),
    onLocationChange: (webProgress, request, location, flags) => {
      if (webProgress?.isTopLevel) {
        sampleSoon();
      }
    },
    onStateChange: (webProgress, request, stateFlags) => {
      if (
        webProgress?.isTopLevel &&
        stateFlags & Ci.nsIWebProgressListener.STATE_STOP
      ) {
        sampleSoon();
      }
    },
  };
  gBrowser.addProgressListener(this._coreSiteColorListener);
  // Headers that change colour while you scroll or as the page updates.
  setInterval(() => {
    if (!document.hidden && Services.focus.activeWindow == window) {
      sample();
    }
  }, 1000);
  // One snapshot once the resize has settled.
  window.addEventListener("resize", () => {
    resizing = true;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizing = false;
      sample();
    }, 350);
  });
  Services.prefs.addObserver(PREF, sampleSoon);
  new MutationObserver(sampleSoon).observe(document.documentElement, { attributes: true, attributeFilter: ["core-skin"] });
  sampleSoon();
}

/** "Top of Window" tabs (Settings > Tabs), styled like Dia. */
/**
 * The New Tab page loads fresh each time, so for a moment the page area is
 * empty and flashes. Until it has drawn, its own background shows behind
 * it; then the page fades in on top.
 */
export function initCoreNewTabCover() {
  // Tabs on top close like Dia: the others move over at once. Firefox
  // would freeze their sizes and leave a spacer (the "+" and new tabs
  // then land after an empty gap) until the mouse leaves the strip.
  const tabs = gBrowser.tabContainer;
  const lock = tabs._lockTabSizing;
  const expand = tabs._expandSpacerBy;
  const topTabs = () => document.documentElement.hasAttribute("core-top-tabs");
  tabs._lockTabSizing = function (...args) {
    if (topTabs()) {
      return;
    }
    lock.apply(this, args);
  };
  // A full strip: folders give way step by step instead of the strip
  // scrolling (see [ba-tight] in core-top-tabs.css). Each fit
  // measures every level and picks the loosest that fits; it runs on tab
  // events only (never on its own size change), so it cannot loop.
  let fitTimer = 0;
  let shownTab = null;
  // Slides the row just enough to show the tab, and only the row (the
  // browser's own scroll-into-view moved the row by a tab's width while
  // tabs were closing, even with the tab already in view: 27 Nov
  // recording).
  const showInRow = (tab, strip) => {
    // A fresh profile lays out the row before the space's tab strip
    // exists: nothing to scroll yet.
    if (!tab || !strip?.isConnected) {
      return;
    }
    const s = strip.getBoundingClientRect();
    const r = tab.getBoundingClientRect();
    if (!r.width) {
      return;
    }
    let by = 0;
    if (r.left < s.left - 0.5) {
      by = r.left - s.left;
    } else if (r.right > s.right + 0.5) {
      by = Math.min(r.right - s.right, r.left - s.left);
    }
    if (by) {
      strip.scrollTo({ left: strip.scrollLeft + by, behavior: "smooth" });
    }
  };
  const setLevel = level => {
    tabs.toggleAttribute("ba-tight", level >= 1);
    tabs.toggleAttribute("ba-tighter", level >= 2);
    tabs.toggleAttribute("ba-tightest", level >= 3);
  };
  const fitNow = () => {
    // The browser, third horizontal version: the row works like Chrome's.
    // Tabs simply shrink as more open (then the row scrolls); nothing is
    // re-squeezed or slid around after a group opens or a tab is added.
    if (topTabs()) {
      setLevel(0);
      // The row is one scrolling line: keep the tab you are on in view
      // (clear of the "+" at its end).
      const selected = gBrowser.selectedTab;
      const strip = gZenWorkspaces.activeWorkspaceElement?.querySelector(".workspace-arrowscrollbox")?.scrollbox;
      if (!strip) {
        // The space's tab strip isn't built yet (fresh profile, early
        // start): try again on the next layout.
        return false;
      }
      if (strip.scrollWidth - strip.clientWidth <= 12) {
        // Everything fits (the last few pixels are the row's own sums):
        // it stays at its start, never cutting the first group or tab.
        // It slides there (it jumped when closing tabs made room).
        if (strip.scrollLeft > 0.5) {
          strip.scrollTo({ left: 0, behavior: "smooth" });
        }
      } else if (selected != shownTab && selected && !selected.pinned && !selected.hasAttribute("zen-essential")) {
        // Only when you go to another tab (as in Chrome): opening a group
        // or adding a tab does not slide the row (it slid left and cut
        // the first group under the edge).
        showInRow(selected, strip);
      }
      shownTab = selected;
      return false;
    }
    if (!topTabs()) {
      setLevel(0);
      return;
    }
    const box = gZenWorkspaces.activeWorkspaceElement?.querySelector(".workspace-arrowscrollbox");
    // Never measure while tabs are still growing or shrinking: measuring
    // turns animations off, which cut a folder's opening short (a visible
    // snap). Try again once they have settled.
    const moving = box?.getAnimations({ subtree: true }).some(
      a => a.playState == "running" && /width/.test(a.transitionProperty ?? "")
    );
    if (moving) {
      clearTimeout(fitTimer);
      fitTimer = setTimeout(fitNow, 100);
      return;
    }
    const scrollbox = box?.scrollbox;
    if (!scrollbox) {
      return;
    }
    const before = ["ba-tight", "ba-tighter", "ba-tightest"].filter(a => tabs.hasAttribute(a)).length;
    // The rows inside can overflow on their own (the outer box keeps its
    // width), so add up what each row needs.
    const sections = [...box.querySelectorAll(":scope > .zen-workspace-tabs-section")].filter(
      section => section.getBoundingClientRect().width
    );
    // What a row needs: from its start to the far edge of its last item
    // (a row never reports less than its own width).
    // Measured from the row's starting side, so it works right-to-left too
    // (there the row starts at its right edge and scrollLeft runs negative).
    const needed = section => {
      const rtl = getComputedStyle(section).direction == "rtl";
      const box = section.getBoundingClientRect();
      let extent = 0;
      let plus = 0;
      for (const child of section.children) {
        const r = child.getBoundingClientRect();
        if (!r.width) {
          continue;
        }
        // A full row moves "+" out beside it (see markCuts): count its room.
        if (child.id == "tabbrowser-arrowscrollbox-periphery" && section.hasAttribute("ba-overflow")) {
          plus = parseFloat(getComputedStyle(section).marginInlineEnd) || 0;
          continue;
        }
        extent = Math.max(extent, rtl ? box.right - r.left : r.right - box.left);
      }
      return extent + Math.abs(section.scrollLeft) + plus;
    };
    const overflows = () =>
      sections.reduce((sum, section) => sum + needed(section), 0) > scrollbox.clientWidth + 1;
    // Start from the level the strip is at: most of the time it is still
    // right, and that takes one measure. Trying other levels re-lays out
    // every tab (about 20ms each with 60 tabs), so only the neighbours are
    // tried, and only when they could be the answer. Other levels are
    // measured without the width animations, or they would be read
    // half-way through their change.
    let level = before;
    let tried = false;
    const tryLevel = l => {
      if (!tried) {
        tried = true;
        tabs.setAttribute("ba-fitting", "true");
      }
      setLevel(l);
    };
    if (overflows()) {
      while (level < 3) {
        tryLevel(++level);
        if (!overflows()) {
          break;
        }
      }
    } else {
      // Loosen only with room to spare, so the strip cannot flip back and
      // forth at the edge.
      while (level > 0) {
        tryLevel(level - 1);
        const fitsWithRoom = sections.reduce((sum, section) => sum + needed(section), 0) <= scrollbox.clientWidth - 2;
        if (!fitsWithRoom) {
          break;
        }
        level--;
      }
    }
    if (tried) {
      // The change itself animates: put the old level back, let the
      // styles settle, then switch.
      setLevel(before);
      tabs.getBoundingClientRect();
      tabs.removeAttribute("ba-fitting");
    }
    if (level != before && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // Everything on the strip glides from where it was to its new place.
      const items = [...box.querySelectorAll(".tabbrowser-tab, zen-folder > .tab-group-label-container, #tabbrowser-arrowscrollbox-periphery")]
        .filter(item => item.getBoundingClientRect().width);
      const was = new Map(items.map(item => [item, item.getBoundingClientRect().left]));
      setLevel(level);
      for (const item of items) {
        const dx = was.get(item) - item.getBoundingClientRect().left;
        if (Math.abs(dx) > 1) {
          item.animate([{ translate: `${dx}px 0` }, { translate: "0 0" }], {
            duration: 240,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          });
        }
      }
    } else {
      setLevel(level);
    }
    // The strip never scrolls as a whole; a part with too many tabs
    // scrolls on its own, keeping the tab you are on in view.
    scrollbox.scrollLeft = 0;
    // Bring the tab you are on into view when it changed or the strip was
    // re-squeezed, not on every re-measure (that undid your own scrolling).
    if (level != before || gBrowser.selectedTab != shownTab) {
      shownTab = gBrowser.selectedTab;
      showSelectedTab();
    }
    markCuts();

    return level != before;
  };
  // [ba-narrow]: which of the narrow-tab limits (core-top-tabs.css) a tab is
  // within, e.g. "120 104" at 100px.
  const LIMITS = [120, 104, 78, 76, 60, 52];
  const widths = new ResizeObserver(entries => {
    for (const { target: tab, contentRect } of entries) {
      const within = LIMITS.filter(limit => contentRect.width <= limit).join(" ");
      if (within != (tab.getAttribute("ba-narrow") ?? "")) {
        tab.setAttribute("ba-narrow", within);
      }
    }
  });
  gBrowser.tabs.forEach(tab => widths.observe(tab));
  tabs.addEventListener("TabOpen", ({ target: tab }) => widths.observe(tab));
  tabs.addEventListener("TabClose", ({ target: tab }) => widths.unobserve(tab));
  const activeSections = () =>
    [...(gZenWorkspaces.activeWorkspaceElement?.querySelectorAll(
      ".workspace-arrowscrollbox > .zen-workspace-tabs-section"
    ) ?? [])];
  // Fade the edge where a part is cut off.
  const markCuts = () => {
    for (const section of activeSections()) {
      // A row of tabs that does not fit keeps "+" just outside its scrolling
      // part, so tabs fade out before "+" instead of sliding under it.
      if (section.querySelector(":scope > #tabbrowser-arrowscrollbox-periphery")) {
        section.toggleAttribute("ba-overflow", topTabs() && section.scrollWidth - section.clientWidth > 1);
      }
      const max = section.scrollWidth - section.clientWidth;
      // Right-to-left rows scroll with negative values.
      const scrolled = Math.abs(section.scrollLeft);
      section.toggleAttribute("ba-cut-start", topTabs() && scrolled > 1);
      section.toggleAttribute("ba-cut-end", topTabs() && max - scrolled > 1);
    }
  };
  const showSelectedTab = () => {
    const tab = gBrowser.selectedTab;
    const section = tab?.closest(".zen-workspace-tabs-section");
    if (!topTabs() || !section || section.scrollWidth <= section.clientWidth) {
      return;
    }
    const s = section.getBoundingClientRect();
    const t = (tab.group?.isZenFolder ? tab.group : tab).getBoundingClientRect();
    const plus = section.querySelector("#tabbrowser-arrowscrollbox-periphery");
    const endRoom = plus ? plus.getBoundingClientRect().width + 8 : 8;
    // Distances from the row's start and end, in either direction.
    const rtl = getComputedStyle(section).direction == "rtl";
    const fromStart = rtl ? s.right - t.right : t.left - s.left;
    const toEnd = rtl ? t.left - s.left : s.right - t.right;
    const sign = rtl ? -1 : 1;
    if (fromStart < 8) {
      section.scrollBy({ left: sign * (fromStart - 24), behavior: "smooth" });
    } else if (toEnd < endRoom) {
      section.scrollBy({ left: sign * (endRoom + 16 - toEnd), behavior: "smooth" });
    }
  };
  // A plain wheel or trackpad swipe over the strip moves it sideways.
  tabs.addEventListener(
    "wheel",
    event => {
      const section = event.target.closest?.(".zen-workspace-tabs-section");
      if (!topTabs() || !section || section.scrollWidth <= section.clientWidth) {
        return;
      }
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      // Pixels, lines (about 16px) or pages (the row's width).
      const unit = [1, 16, section.clientWidth][event.deltaMode] ?? 1;
      section.scrollLeft += delta * unit;
      event.preventDefault();
      event.stopPropagation();
    },
    { capture: true, passive: false }
  );
  tabs.addEventListener("scroll", markCuts, { capture: true, passive: true });
  const fit = () => {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(fitNow, 60);
  };
  // The tab you go to is shown at once, not once the tabs have been quiet
  // for a moment (27 Nov recording: opening tabs fast, the new ones stayed
  // past the row's end for seconds). A new tab is followed on every frame
  // while it grows, with the "+" after it, as in Brave.
  // With a width of your own, tabs never shrink to make room, so the row
  // glides to a tab opened in the background too (24 Dec, 8.15 recording).
  let following = null;
  const follow = tab => {
    const row = gZenWorkspaces.activeWorkspaceElement?.querySelector(".workspace-arrowscrollbox");
    const strip = row?.scrollbox;
    if (!topTabs() || !strip || !row.contains(tab) || tab.pinned || tab.hasAttribute("zen-essential")) {
      return;
    }
    const run = (following = {});
    const growing = () => tab.hasAttribute("ba-w-hold") || tab.hasAttribute("ba-w-anim");
    if (tab.selected) {
      shownTab = tab;
      if (!growing()) {
        requestAnimationFrame(() => showInRow(tab, strip));
        return;
      }
    }
    const plus = row.querySelector("#tabbrowser-arrowscrollbox-periphery");
    let last = performance.now();
    const step = now => {
      if (following != run || !tab.isConnected || !topTabs()) {
        return;
      }
      const s = strip.getBoundingClientRect();
      const r = tab.getBoundingClientRect();
      let right = r.right;
      if (plus) {
        const pr = plus.getBoundingClientRect();
        if (pr.width && pr.left >= r.right - 1 && pr.left - r.right < 80) {
          right = pr.right;
        }
      }
      let by = 0;
      if (!r.width) {
        // Inside a closed group: nothing to show.
      } else if (right > s.right + 0.5) {
        by = right - s.right;
      } else if (r.left < s.left - 0.5) {
        by = r.left - s.left;
      }
      // The tab you are on is kept in view exactly; a background one is glided to.
      const part = tab.selected ? 1 : 1 - Math.exp((last - now) / 70);
      last = now;
      if (by) {
        strip.scrollTo({ left: strip.scrollLeft + (Math.abs(by) < 2 ? by : by * part), behavior: "instant" });
      }
      if (growing() || Math.abs(by) >= 2) {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  };
  tabs.addEventListener("TabSelect", () => follow(gBrowser.selectedTab));
  tabs.addEventListener("TabOpen", ({ target: tab }) => {
    // Once the tab is in its place; not for tabs coming back at the start.
    requestAnimationFrame(() => {
      if (document.documentElement.hasAttribute("ba-tab-width-fixed") && !tab.selected && !tab.hasAttribute("pending")) {
        follow(tab);
      }
    });
  });
  // Your own swipe on the row wins.
  tabs.addEventListener("wheel", () => (following = null), { capture: true, passive: true });
  for (const type of ["TabOpen", "TabClose", "TabSelect", "TabGroupExpand", "TabGroupCollapse", "TabGrouped", "TabUngrouped", "TabPinned", "TabUnpinned"]) {
    window.addEventListener(type, () => setTimeout(fit, 260));
  }
  window.addEventListener("resize", fit);
  const watch = () => fit();
  window.addEventListener("ZenWorkspaceAttached", watch);
  tabs.addEventListener("TabSelect", watch);
  window.addEventListener("SSWindowRestored", () => setTimeout(watch, 300));
  // Restored tabs fill in their titles and icons over the first seconds.
  tabs.addEventListener("TabAttrModified", fit);
  for (const delay of [1500, 3000, 6000]) {
    setTimeout(watch, delay);
  }
  new MutationObserver(fit).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["core-top-tabs"],
  });
  // Folders on the strip open and close with a small spring, like Dia.
  const bounce = event => {
    const folder = event.target;
    if (
      !topTabs() ||
      !folder?.isZenFolder ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const opening = event.type == "TabGroupExpand";
    const spring = "cubic-bezier(0.34, 1.56, 0.64, 1)";
    // The spring is sideways only (the tabs' widths overshoot a little);
    // nothing scales, so nothing moves up or down.
    if (opening) {
      // The tabs slide out from the folder, whichever way the strip runs.
      const from = getComputedStyle(folder).direction == "rtl" ? "8px" : "-8px";
      let i = 0;
      for (const tab of folder.tabs) {
        if (tab.hasAttribute("zen-empty-tab") || tab.selected) {
          continue;
        }
        tab.animate(
          [
            { transform: `translateX(${from})`, opacity: 0 },
            { transform: "none", opacity: 1 },
          ],
          { duration: 360, delay: 30 * i++, easing: spring, fill: "backwards" }
        );
      }
    }
  };
  // The Dia-style card already shows the title; no system tooltip on top.
  document.getElementById("tabbrowser-tab-tooltip")?.addEventListener("popupshowing", event => {
    // In both layouts: the system tooltip flashed up next to a tab before
    // the card replaced it.
    if (event.target.triggerNode?.closest?.(".tabbrowser-tab")) {
      event.preventDefault();
    }
  });
  // (A folder on the strip is always a closed chip; it lights up when
  // the tab you are on is inside it. See core-top-tabs.css.)
  // (A tab put into a group used to pop in with a bounce; the drop's own
  // move, ZenUIManager's morph, now carries it there in one motion.)
  // (No extra spring on groups: the row's own width animation is the only
  // one, so opening a group is one smooth movement.)
  void bounce;
  tabs._expandSpacerBy = function (...args) {
    if (topTabs()) {
      return;
    }
    expand.apply(this, args);
  };
  const { STATE_START, STATE_STOP, STATE_IS_DOCUMENT, STATE_IS_WINDOW, STATE_IS_NETWORK, STATE_IS_REDIRECTED_DOCUMENT } = Ci.nsIWebProgressListener;
  const stackOf = browser => browser?.closest(".browserStack");
  // 8.23 recording: Enter leaves the New Tab page at once, instead of
  // staying on it until the site answers. Stopped, the page comes back.
  const leaving = (browser, on) => {
    if (browser.currentURI?.spec == BROWSER_NEW_TAB_URL) {
      browser.contentDocument?.documentElement.toggleAttribute("data-leaving", on);
    }
  };
  const reveal = browser => {
    const stack = stackOf(browser);
    if (!stack?.hasAttribute("ba-newtab-cover")) {
      return;
    }
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        // The Special Tab Page goes on with the zoom-out from where the
        // cover's picture has got to, so it never pauses or jumps.
        try {
          const root = browser.contentDocument?.documentElement;
          if (root) {
            const elapsed = stack._baCoverStart ? Math.max(0, Date.now() - stack._baCoverStart) : 0;
            root.style.setProperty("--ba-zoom-delay", `-${elapsed}ms`);
            root.setAttribute("data-revealed", "");
          }
        } catch (e) {}
        stack.removeAttribute("ba-newtab-cover");
        stack._baCoverStart = 0;
      })
    );
  };
  gBrowser.addTabsProgressListener({
    onStateChange(browser, webProgress, request, flags) {
      if (!webProgress?.isTopLevel) {
        return;
      }
      if (flags & STATE_STOP) {
        if (flags & (STATE_IS_WINDOW | STATE_IS_NETWORK)) {
          leaving(browser, false);
          reveal(browser);
        }
        return;
      }
      if (!(flags & STATE_IS_DOCUMENT) || flags & STATE_IS_REDIRECTED_DOCUMENT) {
        return;
      }
      let url = "";
      try {
        url = request.QueryInterface(Ci.nsIChannel).originalURI.spec;
      } catch (e) {
        url = request?.name ?? "";
      }
      if (flags & STATE_START) {
        leaving(browser, url != BROWSER_NEW_TAB_URL);
        const stack = stackOf(browser);
        if (stack) {
          const on = url == BROWSER_NEW_TAB_URL;
          // The cover starts the picture's zoom at once (8.50 recording: it
          // waited, still, until the page had loaded); the page picks it up
          // from the same point (reveal).
          if (on && !stack.hasAttribute("ba-newtab-cover")) {
            stack._baCoverStart = Date.now();
          }
          stack.toggleAttribute("ba-newtab-cover", on);
        }
      }
    },
    QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
  });
}
