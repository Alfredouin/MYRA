/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this file,
 * You can obtain one at http://mozilla.org/MPL/2.0/. */

/* eslint-disable consistent-return */

const lazy = {};

XPCOMUtils.defineLazyPreferenceGetter(
  lazy,
  "COMPACT_MODE_FLASH_DURATION",
  "zen.view.compact.toolbar-flash-popup.duration",
  800
);

XPCOMUtils.defineLazyPreferenceGetter(
  lazy,
  "COMPACT_MODE_FLASH_ENABLED",
  "zen.view.compact.toolbar-flash-popup",
  true
);

XPCOMUtils.defineLazyPreferenceGetter(
  lazy,
  "COMPACT_MODE_CAN_ANIMATE_SIDEBAR",
  "zen.view.compact.animate-sidebar",
  true
);

XPCOMUtils.defineLazyPreferenceGetter(
  lazy,
  "COMPACT_MODE_SHOW_SIDEBAR_AND_TOOLBAR_ON_HOVER",
  "zen.view.compact.show-sidebar-and-toolbar-on-hover",
  true
);

// Distance (in CSS pixels) the mouse can travel past the window bounds after
// leaving the window before the hovered element is collapsed
XPCOMUtils.defineLazyPreferenceGetter(
  lazy,
  "COMPACT_MODE_OUTSIDE_WINDOW_HORIZONTAL_OFFSET",
  "zen.view.compact.outside-window-edge-offset.horizontal",
  250
);

XPCOMUtils.defineLazyPreferenceGetter(
  lazy,
  "COMPACT_MODE_OUTSIDE_WINDOW_VERTICAL_OFFSET",
  "zen.view.compact.outside-window-edge-offset.vertical",
  150
);

XPCOMUtils.defineLazyServiceGetter(
  lazy,
  "zenMouseTracker",
  "@mozilla.org/zen/mouse-tracker;1",
  Ci.nsIZenMouseTracker
);

ChromeUtils.defineLazyGetter(lazy, "mainAppWrapper", () =>
  document.getElementById("zen-main-app-wrapper")
);

ChromeUtils.defineESModuleGetters(
  lazy,
  { ZenLibrary: "moz-src:///zen/library/ZenLibrary.mjs" },
  { global: "current" }
);

/**
 * slides elements with the browser's own animations, which run
 * on the compositor, so a busy moment can't drop frames. Same curve and
 * length as the Dia-like show/hide. Each item is [element, from, to]
 * (transforms); resolves once all finish, with the animations removed.
 */
/**
 * while the page card slides, it already has its final width,
 * so its right side would stick out past the window's margin (covering the
 * thin dark edge at the right) until the slide ends. For the moment of the
 * slide, the window's content is cut at the card's resting right edge (with
 * its rounded corners), so that edge, the top and the bottom stay exactly
 * where they are, like Zen; only the left side moves. The cut never moves,
 * so it stays in step with the slide (which runs on the compositor). The
 * window background is lifted out of the cut while it lasts (it is see-
 * through glass and would vanish there), and a still copy of the card's
 * soft shadow is drawn where the cut removed it. Returns a function that
 * puts everything back.
 */
function holdCardRightEdge(card) {
  const browser = document.getElementById("browser");
  const background = document.getElementById("zen-browser-background");
  if (!browser || !background || background.parentNode != browser) {
    return () => {};
  }
  // The rounded page you see: the card itself in the browser's look; in
  // the Zen look the card is the whole area and the page sits inside it
  // with its own margin and corners.
  let visible = card;
  let corners = card;
  if (!(parseFloat(getComputedStyle(card).borderTopRightRadius) > 0)) {
    visible = document.getElementById("zen-tabbox-wrapper") ?? card;
    corners =
      gBrowser.selectedBrowser?.closest(".browserSidebarContainer") ?? visible;
  }
  const box = browser.getBoundingClientRect();
  const rect = visible.getBoundingClientRect();
  const style = getComputedStyle(corners);
  const rTop = Math.min(parseFloat(style.borderTopRightRadius) || 0, rect.height / 2);
  const rBottom = Math.min(parseFloat(style.borderBottomRightRadius) || 0, rect.height / 2);
  const w = rect.width;
  const h = rect.height;
  // Everything left of the edge, minus the two pieces outside the rounded
  // corners (in the window content's coordinates).
  const right = rect.right - box.left;
  const top = rect.top - box.top;
  const bottom = rect.bottom - box.top;
  const keep =
    `path("M -1000 -1000 H ${right} V ${top} H ${right - rTop} ` +
    `A ${rTop} ${rTop} 0 0 1 ${right} ${top + rTop} V ${bottom - rBottom} ` +
    `A ${rBottom} ${rBottom} 0 0 1 ${right - rBottom} ${bottom} H ${right} ` +
    `V ${bottom + 1000} H -1000 Z")`;
  // Lift the background out (just before the window content, so it still
  // paints behind it) while the cut is on.
  const next = background.nextSibling;
  browser.before(background);
  browser.style.clipPath = keep;
  // The shadow copy: only right of the edge and in the two corner pieces,
  // exactly what the cut takes away.
  let shade = null;
  const shadow = [visible, corners]
    .map(el => getComputedStyle(el).boxShadow)
    .find(s => s && s != "none");
  if (shadow) {
    shade = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    Object.assign(shade.style, {
      position: "fixed",
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${w}px`,
      height: `${h}px`,
      borderRadius: `0 ${rTop}px ${rBottom}px 0`,
      boxShadow: shadow,
      clipPath:
        `path("M ${w} -1000 H ${w + 1000} V ${h + 1000} H ${w} Z ` +
        `M ${w - rTop} 0 H ${w} V ${rTop} A ${rTop} ${rTop} 0 0 0 ${w - rTop} 0 Z ` +
        `M ${w} ${h - rBottom} V ${h} H ${w - rBottom} A ${rBottom} ${rBottom} 0 0 0 ${w} ${h - rBottom} Z")`,
      pointerEvents: "none",
      zIndex: "2147483647",
    });
    browser.after(shade);
  }
  return () => {
    browser.style.removeProperty("clip-path");
    browser.insertBefore(background, next?.parentNode == browser ? next : null);
    shade?.remove();
  };
}

/**
 * how long the sidebar takes to hide or show, in ms (Settings >
 * Sidebar & Tabs > Hide and show speed). 0 means at once.
 */
function sidebarSlideDuration() {
  const speed = Services.prefs.getStringPref("core.sidebar.speed", "normal");
  return { "very-fast": 120, fast: 180, relaxed: 400, instant: 0 }[speed] ?? 260;
}

async function slideOnCompositor(items) {
  // Let the frame with the layout work draw first (everything still in its
  // start place), then start the clock: started at once, the first frame
  // reached the screen late and the slide skipped its first half.
  const frame = () => new Promise(r => requestAnimationFrame(r));
  await frame();
  await frame();
  const animations = items.map(([element, from, to]) =>
    element.animate([{ transform: from }, { transform: to }], {
      duration: sidebarSlideDuration(),
      easing: "cubic-bezier(0.15, 0.6, 0.3, 1)",
      fill: "forwards",
    })
  );
  return Promise.all(animations.map(a => a.finished.catch(() => {})))
    // Hand back inside a frame callback, like the old JS-driven animation:
    // the cleanup turns off the sidebar's own CSS slide for exactly one
    // frame, and finishing earlier in the frame let that slide replay (the
    // sidebar flashed back and slid away again after hiding).
    .then(() => new Promise(r => requestAnimationFrame(r)))
    .then(() => {
      // The caller clears the inline styles in the same frame.
      queueMicrotask(() => animations.forEach(a => a.cancel()));
    });
}

window.gZenCompactModeManager = {
  _flashTimeouts: {},
  _removeHoverFrames: {},

  // Delay to avoid flickering when hovering over the sidebar
  HOVER_HACK_DELAY: Services.prefs.getIntPref(
    "zen.view.compact.hover-hack-delay",
    0
  ),

  preInit() {
    this._wasInCompactMode = Services.prefs.getBoolPref(
      "zen.view.compact.enable-at-startup",
      false
    );
    this._canDebugLog = Services.prefs.getBoolPref(
      "zen.view.compact.debug",
      false
    );

    this.addContextMenu();
  },

  init() {
    this.addMouseActions();
    // know where the shown sidebar and page rest from the start.
    requestAnimationFrame(() => this.watchShownRest());

    const tabIsRightObserver = this._updateSidebarIsOnRight.bind(this);
    Services.prefs.addObserver(
      "zen.tabs.vertical.right-side",
      tabIsRightObserver
    );

    const outsideMouseTrackerExitObserver =
      this._onOutsideMouseTrackerExit.bind(this);
    Services.obs.addObserver(
      outsideMouseTrackerExitObserver,
      "zen-mouse-tracker:exited"
    );

    window.addEventListener(
      "unload",
      () => {
        this._stopTrackingMouseOutsideWindow();
        Services.obs.removeObserver(
          outsideMouseTrackerExitObserver,
          "zen-mouse-tracker:exited"
        );
        Services.prefs.removeObserver(
          "zen.tabs.vertical.right-side",
          tabIsRightObserver
        );
      },
      { once: true }
    );

    gZenUIManager.addPopupTrackingAttribute(this.sidebar);
    gZenUIManager.addPopupTrackingAttribute(
      document.getElementById("zen-appcontent-navbar-wrapper")
    );

    this.addHasPolyfillObserver();

    // Clear hover states when window state changes (minimize, maximize, etc.)
    window.addEventListener("sizemodechange", () =>
      this._clearAllHoverStates()
    );

    // Hide any element kept open by the outside mouse tracking as soon as the
    // window loses focus
    window.addEventListener("deactivate", () => this._collapseTrackedElement());

    this._canShowBackgroundTabToast = Services.prefs.getBoolPref(
      "zen.view.compact.show-background-tab-toast",
      true
    );

    SessionStore.promiseAllWindowsRestored.then(() => {
      this.preference = this._wasInCompactMode;
    });
  },

  log(...args) {
    if (this._canDebugLog) {
      // eslint-disable-next-line no-console
      console.debug("[Zen Compact Mode]", ...args);
    }
  },

  get preference() {
    return document.documentElement.getAttribute("zen-compact-mode") === "true";
  },

  get shouldBeCompact() {
    return !document.documentElement.hasAttribute("popup-window");
  },

  set preference(value) {
    if (lazy.ZenLibrary.isLibrarySlightlyOpen) {
      return;
    }
    if (!this.shouldBeCompact) {
      value = false;
    }
    this.log("Setting compact mode preference to", value);
    if (
      this.preference === value ||
      document.documentElement.hasAttribute("zen-compact-animating")
    ) {
      if (typeof this._wasInCompactMode !== "undefined") {
        // We wont do anything with it anyway, so we remove it
        delete this._wasInCompactMode;
      }
      delete this._ignoreNextHover;
      // We dont want the user to be able to spam the button
      return;
    }
    delete this._isTabBeingDragged;
    this._stopTrackingMouseOutsideWindow();
    this.sidebar.removeAttribute("zen-user-show");
    this._updateEvent();
  },

  get sidebarIsOnRight() {
    if (typeof this._sidebarIsOnRight !== "undefined") {
      return this._sidebarIsOnRight;
    }
    this._sidebarIsOnRight = Services.prefs.getBoolPref(
      "zen.tabs.vertical.right-side"
    );
    return this._sidebarIsOnRight;
  },

  get sidebar() {
    return gNavToolbox;
  },

  addHasPolyfillObserver() {
    const attributes = [
      "panelopen",
      "open",
      "breakout-extend",
      "zen-floating-urlbar",
    ];
    this.sidebarObserverId = ZenHasPolyfill.observeSelectorExistence(
      this.sidebar,
      [
        {
          selector:
            ":where([panelopen], [open], [breakout-extend])" +
            ":not(#urlbar[zen-floating-urlbar='true']):not(tab):not(.zen-compact-mode-ignore)",
        },
      ],
      "zen-compact-mode-active",
      attributes
    );
    this.toolbarObserverId = ZenHasPolyfill.observeSelectorExistence(
      document.getElementById("zen-appcontent-navbar-wrapper"),
      [
        {
          selector:
            ":where([panelopen], [open], #urlbar:focus-within, [breakout-extend])" +
            ":not(.zen-compact-mode-ignore)",
        },
      ],
      "zen-compact-mode-active",
      attributes
    );
    // Always connect this observer, we need it even if compact mode is disabled
    ZenHasPolyfill.connectObserver(this.toolbarObserverId);
  },

  flashSidebarIfNecessary(aInstant = false) {
    // This function is called after exiting DOM fullscreen mode,
    // so we do a bit of a hack to re-calculate the URL height
    if (aInstant) {
      gZenVerticalTabsManager.recalculateURLBarHeight(true);
    }
    if (
      !aInstant &&
      this.preference &&
      lazy.COMPACT_MODE_FLASH_ENABLED &&
      !gZenGlanceManager._animating
    ) {
      this.flashSidebar();
    }
  },

  addContextMenu() {
    const fragment = window.MozXULElement.parseXULToFragment(`
      <menu id="zen-context-menu-compact-mode" data-l10n-id="zen-toolbar-context-compact-mode">
        <menupopup>
          <menuitem id="zen-context-menu-compact-mode-toggle" data-l10n-id="zen-toolbar-context-compact-mode-enable" type="checkbox" command="cmd_zenCompactModeToggle"/>
          <menuseparator/>
          <menuitem id="zen-context-menu-compact-mode-hide-sidebar" data-l10n-id="zen-toolbar-context-compact-mode-just-tabs" type="radio" />
          <menuitem id="zen-context-menu-compact-mode-hide-toolbar" data-l10n-id="zen-toolbar-context-compact-mode-just-toolbar" type="radio" />
          <menuitem id="zen-context-menu-compact-mode-hide-both" data-l10n-id="zen-toolbar-context-compact-mode-hide-both" type="radio" />
        </menupopup>
      </menu>
      <menuseparator />
    `);

    const idToAction = {
      "zen-context-menu-compact-mode-hide-sidebar": this.hideSidebar.bind(this),
      "zen-context-menu-compact-mode-hide-toolbar": this.hideToolbar.bind(this),
      "zen-context-menu-compact-mode-hide-both": this.hideBoth.bind(this),
    };

    for (let menuitem of fragment.querySelectorAll("menuitem")) {
      if (menuitem.id in idToAction) {
        menuitem.addEventListener("command", idToAction[menuitem.id]);
      }
    }

    document.getElementById("toolbar-context-menu").prepend(fragment);
    this.updateContextMenu();
  },

  updateCompactModeContext(isSingleToolbar) {
    const isIllegalState = this.checkIfIllegalState();
    const menuitem = document.getElementById(
      "zen-context-menu-compact-mode-toggle"
    );
    const menu = document.getElementById("zen-context-menu-compact-mode");
    if (!menu) {
      return;
    }
    if (isSingleToolbar) {
      menu.setAttribute("hidden", "true");
      menu.before(menuitem);
    } else {
      menu.removeAttribute("hidden");
      menu.querySelector("menupopup").prepend(menuitem);
    }
    const hideToolbarMenuItem = document.getElementById(
      "zen-context-menu-compact-mode-hide-toolbar"
    );
    if (isIllegalState) {
      hideToolbarMenuItem.setAttribute("disabled", "true");
    } else {
      hideToolbarMenuItem.removeAttribute("disabled");
    }
  },

  hideSidebar() {
    Services.prefs.setBoolPref("zen.view.compact.hide-tabbar", true);
    Services.prefs.setBoolPref("zen.view.compact.hide-toolbar", false);
    this._dispatchLayoutUpdate();
  },

  hideToolbar() {
    Services.prefs.setBoolPref("zen.view.compact.hide-toolbar", true);
    Services.prefs.setBoolPref("zen.view.compact.hide-tabbar", false);
    this._dispatchLayoutUpdate();
  },

  hideBoth() {
    Services.prefs.setBoolPref("zen.view.compact.hide-tabbar", true);
    Services.prefs.setBoolPref("zen.view.compact.hide-toolbar", true);
    this._dispatchLayoutUpdate();
  },

  /**
   * Check for illegal states and fix them
   *
   * @returns {boolean} If the context menu should just show the "toggle" item
   *    instead of a submenu with hide options
   */
  checkIfIllegalState() {
    // Due to how we layout the sidebar and toolbar, there are some states
    // that are not allowed mainly due to the caption buttons not being accessible
    // at the top left/right of the window.
    const isSidebarExpanded = gZenVerticalTabsManager._prefsSidebarExpanded;
    if (isSidebarExpanded) {
      // Fast exit if the sidebar is expanded, as we dont have illegal states then
      return false;
    }
    const canHideSidebar = this.canHideSidebar;
    const canHideToolbar = this.canHideToolbar;
    const isLeftSideButtons = !gZenVerticalTabsManager.isWindowsStyledButtons;
    const isRightSidebar = gZenVerticalTabsManager._prefsRightSide;
    // on macos: collapsed + left side + only toolbar
    // on windows: collapsed + right side + only toolbar
    const closelyIllegalState =
      (isLeftSideButtons && !isRightSidebar) ||
      (!isLeftSideButtons && isRightSidebar);
    if (closelyIllegalState && canHideToolbar && !canHideSidebar) {
      // This state is illegal
      Services.prefs.setBoolPref("zen.view.compact.hide-tabbar", true);
      Services.prefs.setBoolPref("zen.view.compact.hide-toolbar", false);
      this._dispatchLayoutUpdate();
      return true;
    }
    return closelyIllegalState;
  },

  /**
   * Tells the rest of the window that the compact mode layout changed, either
   * because compact mode was toggled or because which toolbars it hides
   * changed.
   */
  _dispatchLayoutUpdate() {
    window.dispatchEvent(new CustomEvent("ZenCompactMode:LayoutUpdate"));
  },

  async _updateEvent() {
    const value = !this.preference;
    const setAttrs = () => {
      // We use this element in order to make it persis across restarts, by using the XULStore.
      // main-window can't store attributes other than window sizes, so we use this instead
      lazy.mainAppWrapper.setAttribute("zen-compact-mode", value);
      document.documentElement.setAttribute("zen-compact-mode", value);
      if (typeof this._wasInCompactMode === "undefined") {
        Services.prefs.setBoolPref("zen.view.compact.enable-at-startup", value);
      }
    };
    const isUrlbarFocused = gURLBar.focused;
    // IF we are animating IN, call the callbacks first so we can calculate the width
    // once the window buttons are shown
    gZenWorkspaces._processingResize = true;
    if (!this.preference) {
      setAttrs();
      this._dispatchLayoutUpdate();
      await this.animateCompactMode(value);
    } else {
      await this.animateCompactMode(value);
      setAttrs();
      this._dispatchLayoutUpdate();
    }
    this.updateContextMenu();
    gZenWorkspaces._processingResize = false;
    if (isUrlbarFocused) {
      gURLBar.focus();
    }
    if (this.preference) {
      ZenHasPolyfill.connectObserver(this.sidebarObserverId);
    } else {
      ZenHasPolyfill.disconnectObserver(this.sidebarObserverId);
    }
    window.dispatchEvent(
      new CustomEvent("ZenCompactMode:Toggled", { detail: this.preference })
    );
  },

  get canHideSidebar() {
    return (
      Services.prefs.getBoolPref("zen.view.compact.hide-tabbar") ||
      gZenVerticalTabsManager._hasSetSingleToolbar
    );
  },

  get canHideToolbar() {
    return (
      Services.prefs.getBoolPref("zen.view.compact.hide-toolbar") &&
      !gZenVerticalTabsManager._hasSetSingleToolbar
    );
  },

  /**
   * while the sidebar is shown and still, remember where it and
   * the page rest, so a hide slides from exactly there.
   */
  watchShownRest() {
    if (this._shownRestObserver) {
      return;
    }
    const card = document.getElementById("zen-appcontent-wrapper");
    if (!card) {
      return;
    }
    const record = () => {
      if (
        this.preference ||
        this.sidebarIsOnRight ||
        document.documentElement.hasAttribute("zen-compact-animating")
      ) {
        return;
      }
      this._shownRest = {
        card: window.windowUtils.getBoundsWithoutFlushing(card).left,
        sidebar: window.windowUtils.getBoundsWithoutFlushing(this.sidebar).left,
      };
    };
    // Sizes change with the window and the sidebar's width; positions with them.
    this._shownRestObserver = new ResizeObserver(() => requestAnimationFrame(record));
    this._shownRestObserver.observe(card);
    this._shownRestObserver.observe(this.sidebar);
    this._recordShownRest = () => requestAnimationFrame(() => requestAnimationFrame(record));
    this._recordShownRest();
  },

  animateCompactMode(isCompactMode) {
    this.watchShownRest();
    return new Promise(resolve => {
      // where the page and sidebar were last drawn before a
      // hide. The hide's styles are already pending, so read the last
      // layout without flushing it.
      // By now the page may already be laid out where it ends up (other
      // listeners of this change run first), so the place it rested while
      // the sidebar was shown is remembered ahead of time (see
      // #watchShownRest). Read it fresh only as a fallback.
      const lastDrawn = el => window.windowUtils.getBoundsWithoutFlushing(el).left;
      const hideStart =
        isCompactMode && !this.sidebarIsOnRight
          ? (this._shownRest ?? {
              card: lastDrawn(document.getElementById("zen-appcontent-wrapper")),
              sidebar: lastDrawn(this.sidebar),
            })
          : null;
      document.documentElement.setAttribute("zen-compact-animating", "true");
      // hiding while the pointer is on the sidebar (the toggle
      // button lives there in the Zen look) skipped the slide and the
      // sidebar vanished at once. Slide it out anyway and ignore that hover,
      // as when the toggle asks to.
      if (
        isCompactMode &&
        this.sidebar.hasAttribute("zen-has-hover") &&
        !this.sidebar.hasAttribute("zen-user-show")
      ) {
        this._ignoreNextHover = true;
      }
      const canHideSidebar = this.canHideSidebar;
      let canAnimate =
        lazy.COMPACT_MODE_CAN_ANIMATE_SIDEBAR &&
        // an empty new tab no longer keeps the hidden sidebar
        // out, so it must not stop the show/hide animation either.
        (this.isSidebarPotentiallyOpen(),
        !(
          this.sidebar.hasAttribute("zen-user-show") ||
          this.sidebar.hasAttribute("zen-has-hover")
        )) &&
        !this._preventAnimateCollapse;
      delete this._preventAnimateCollapse;
      if (typeof this._wasInCompactMode !== "undefined") {
        canAnimate = false;
        delete this._wasInCompactMode;
      }
      // "Instant" speed hides and shows at once.
      if (sidebarSlideDuration() == 0) {
        canAnimate = false;
      }
      // Do this so we can get the correct width ONCE compact mode styled have been applied
      if (canAnimate) {
        this.sidebar.setAttribute("animate", "true");
      } else {
        this.sidebar.style.transition = "none";
      }
      if (this._ignoreNextHover) {
        this._setElementExpandAttribute(this.sidebar, false);
      }
      this.sidebar.style.removeProperty("margin-right");
      this.sidebar.style.removeProperty("margin-left");
      this.sidebar.style.removeProperty("transform");
      let sidebarWidth = window.windowUtils.getBoundsWithoutFlushing(
        this.sidebar
      ).width;
      // animate from/to the sidebar's real resting margin so the
      // page does not snap a few pixels when the animation ends.
      const restingMargin =
        parseFloat(
          window.getComputedStyle(this.sidebar)[
            this.sidebarIsOnRight ? "marginRight" : "marginLeft"
          ]
        ) || 0;
      const elementSeparation = ZenThemeModifier.elementSeparation;
      if (!canAnimate) {
        this.sidebar.removeAttribute("animate");
        document.documentElement.removeAttribute("zen-compact-animating");

        setTimeout(() => {
          this.sidebar.style.transition = "";
          delete this._ignoreNextHover;
        }, 500);

        resolve();
        return;
      }
      sidebarWidth -= elementSeparation * (isCompactMode ? 1 : 3);
      if (canHideSidebar && isCompactMode) {
        this._setElementExpandAttribute(this.sidebar, false);
        const slideCard = !!hideStart;
        let hideEnd = null;
        // end the hide exactly where the page card rests once the
        // sidebar is hidden, so the card does not snap at the end.
        {
          const card = document.getElementById("zen-appcontent-wrapper");
          const side = this.sidebarIsOnRight ? "marginRight" : "marginLeft";
          const edge = rect =>
            this.sidebarIsOnRight ? -rect.right : rect.left;
          const root = document.documentElement;
          // aim for where the page you SEE rests. In the Zen look
          // the page sits inside the card with its own left margin, which is
          // 0 while animating and the window's frame (8px) once hidden; aiming
          // for the card left the page 8px too far left at the end, then it
          // snapped back and the window's left stroke blinked.
          const seen = document.getElementById("zen-tabbox-wrapper") ?? card;
          this.sidebar.style[side] = `${restingMargin - sidebarWidth}px`;
          const animationEnd = edge(seen.getBoundingClientRect());
          // Read in the same layout as the line above (no extra pass).
          const sidebarAtEnd = this.sidebar.getBoundingClientRect().left;
          const cardAtEnd = card.getBoundingClientRect().left;
          const compactAttr = root.getAttribute("zen-compact-mode");
          root.setAttribute("zen-compact-mode", "true");
          this.sidebar.removeAttribute("animate");
          root.removeAttribute("zen-compact-animating");
          const atRest = edge(seen.getBoundingClientRect());
          if (compactAttr === null) {
            root.removeAttribute("zen-compact-mode");
          } else {
            root.setAttribute("zen-compact-mode", compactAttr);
          }
          this.sidebar.setAttribute("animate", "true");
          root.setAttribute("zen-compact-animating", "true");
          this.sidebar.style.removeProperty(
            this.sidebarIsOnRight ? "margin-right" : "margin-left"
          );
          sidebarWidth += animationEnd - atRest;
          // With that margin the page ends at its resting spot, and the
          // sidebar moves the same extra distance.
          hideEnd = {
            card: cardAtEnd - (animationEnd - atRest),
            sidebar: sidebarAtEnd - (animationEnd - atRest),
          };
        }
        // animating the margin resized the web page on every
        // frame, and heavy pages (YouTube, Gmail) redrew at ~15 fps while
        // the sidebar slid. Instead the page gets its final size once, up
        // front (the new width starts off-screen), and the sidebar and page
        // only slide, which the compositor does smoothly.
        let slide = null;
        if (slideCard) {
          const card = document.getElementById("zen-appcontent-wrapper");
          this.sidebar.style.marginLeft = `${restingMargin - sidebarWidth}px`;
          const shift = hideStart.card - hideEnd.card;
          const sidebarShift = hideStart.sidebar - hideEnd.sidebar;
          // Hold both where they were until the slide's first frame, or the
          // page shows at its end spot for one frame.
          this.sidebar.style.transform = `translateX(${sidebarShift}px)`;
          // the right edge stays put while the page slides.
          const releaseEdge = holdCardRightEdge(card);
          const page = gZenVerticalTabsManager.slidingPage;
          page.style.transform = `translateX(${shift}px)`;
          document.getElementById("browser").style.overflow = "clip";
          slide = slideOnCompositor([
            [this.sidebar, `translateX(${sidebarShift}px)`, "translateX(0px)"],
            [page, `translateX(${shift}px)`, "translateX(0px)"],
          ]).then(() => {
            page.style.removeProperty("transform");
            releaseEdge();
            document.getElementById("browser").style.removeProperty("overflow");
          });
        }
        (slide ?? gZenUIManager.motion
          .animate(
            this.sidebar,
            this.sidebarIsOnRight
              ? {
                  marginRight: [
                    `${restingMargin}px`,
                    `${restingMargin - sidebarWidth}px`,
                  ],
                }
              : {
                  marginLeft: [
                    `${restingMargin}px`,
                    `${restingMargin - sidebarWidth}px`,
                  ],
                },
            {
              // Dia-like hide, quick start and a soft landing.
              ease: [0.15, 0.6, 0.3, 1],
              duration: sidebarSlideDuration() / 1000,
            }
          ))
          .then(() => {
            this.sidebar.style.transition = "none";
            this.sidebar.style.pointEvents = "none";
            this.sidebar.removeAttribute("animate");

            if (this._ignoreNextHover) {
              setTimeout(() => {
                delete this._ignoreNextHover;
              });
            }

            document.documentElement.removeAttribute("zen-compact-animating");
            this.sidebar.style.removeProperty("margin-right");
            this.sidebar.style.removeProperty("margin-left");
            this.sidebar.style.removeProperty("transform");
            this.sidebar.style.removeProperty("point-events");

            requestAnimationFrame(() => {
              this.sidebar.style.removeProperty("transition");
            });

            resolve();
          });
      } else if (canHideSidebar && !isCompactMode) {
        // Shouldn't be ever true, but just in case
        delete this._ignoreNextHover;
        document.getElementById("browser").style.overflow = "clip";
        // measure where the page card will finally rest, and end
        // the animation exactly there (no snap when the animation finishes).
        let endMargin = restingMargin;
        let showRest = null;
        {
          const card = document.getElementById("zen-appcontent-wrapper");
          const side = this.sidebarIsOnRight ? "marginRight" : "marginLeft";
          const edge = rect =>
            this.sidebarIsOnRight ? -rect.right : rect.left;
          this.sidebar.style[side] = `${restingMargin}px`;
          const duringAnimation = edge(card.getBoundingClientRect());
          // Lay out the final (sidebar shown) state for a moment to read it.
          const root = document.documentElement;
          const compactAttr = root.getAttribute("zen-compact-mode");
          root.setAttribute("zen-compact-mode", "false");
          this.sidebar.removeAttribute("animate");
          root.removeAttribute("zen-compact-animating");
          this.sidebar.style.removeProperty(
            this.sidebarIsOnRight ? "margin-right" : "margin-left"
          );
          const atRest = edge(card.getBoundingClientRect());
          showRest = {
            card: card.getBoundingClientRect().left,
            sidebar: this.sidebar.getBoundingClientRect().left,
          };
          if (compactAttr === null) {
            root.removeAttribute("zen-compact-mode");
          } else {
            root.setAttribute("zen-compact-mode", compactAttr);
          }
          this.sidebar.setAttribute("animate", "true");
          root.setAttribute("zen-compact-animating", "true");
          endMargin = restingMargin - (duringAnimation - atRest);
        }
        if (this.sidebarIsOnRight) {
          this.sidebar.style.marginRight = `${endMargin - sidebarWidth}px`;
        } else {
          this.sidebar.style.marginLeft = `${endMargin - sidebarWidth}px`;
        }
        // like the hide, slide instead of resizing the page on
        // every frame; the page takes its narrower width once, at the end.
        let slide = null;
        if (!this.sidebarIsOnRight) {
          const card = document.getElementById("zen-appcontent-wrapper");
          // Slide both to exactly where they rest once shown, so nothing
          // snaps when the animation ends.
          const shift = showRest.card - card.getBoundingClientRect().left;
          const sidebarShift = showRest.sidebar - this.sidebar.getBoundingClientRect().left;
          // the right edge stays put while the page slides right.
          const releaseEdge = holdCardRightEdge(card);
          const page = gZenVerticalTabsManager.slidingPage;
          slide = slideOnCompositor([
            [this.sidebar, "translateX(0px)", `translateX(${sidebarShift}px)`],
            [page, "translateX(0px)", `translateX(${shift}px)`],
          ]).then(() => {
            page.style.removeProperty("transform");
            releaseEdge();
          });
        }
        (slide ?? gZenUIManager.motion
          .animate(
            this.sidebar,
            this.sidebarIsOnRight
              ? {
                  marginRight: [
                    `${endMargin - sidebarWidth}px`,
                    `${endMargin}px`,
                  ],
                  transform: ["translateX(100%)", "translateX(0)"],
                }
              : {
                  marginLeft: [
                    `${endMargin - sidebarWidth}px`,
                    `${endMargin}px`,
                  ],
                },
            {
              // Dia-like show.
              ease: [0.15, 0.6, 0.3, 1],
              duration: sidebarSlideDuration() / 1000,
            }
          ))
          .then(() => {
            this._recordShownRest?.();
            this.sidebar.removeAttribute("animate");
            document.getElementById("browser").style.removeProperty("overflow");
            this.sidebar.style.transition = "none";
            this.sidebar.style.removeProperty("margin-right");
            this.sidebar.style.removeProperty("margin-left");
            this.sidebar.style.removeProperty("transform");
            document.documentElement.removeAttribute("zen-compact-animating");
            setTimeout(() => {
              this.sidebar.style.removeProperty("transition");
            });
            resolve();
          });
      } else {
        this.sidebar.removeAttribute("animate"); // remove the attribute if we are not animating
        document.documentElement.removeAttribute("zen-compact-animating");
        delete this._ignoreNextHover;
        resolve();
      }
    });
  },

  updateContextMenu() {
    const toggle = document.getElementById(
      "zen-context-menu-compact-mode-toggle"
    );
    if (!toggle) {
      return;
    }
    toggle.toggleAttribute("checked", this.preference);

    const hideTabBar = this.canHideSidebar;
    const hideToolbar = this.canHideToolbar;
    const hideBoth = hideTabBar && hideToolbar;

    const idName = "zen-context-menu-compact-mode-hide-";
    const sidebarItem = document.getElementById(idName + "sidebar");
    const toolbarItem = document.getElementById(idName + "toolbar");
    const bothItem = document.getElementById(idName + "both");
    sidebarItem.toggleAttribute("checked", !hideBoth && hideTabBar);
    toolbarItem.toggleAttribute("checked", !hideBoth && hideToolbar);
    bothItem.toggleAttribute("checked", hideBoth);
  },

  toggle(ignoreHover = false) {
    // ⌘S with the Library (Easels, Downloads…) open just goes
    // back to the sidebar, like closing the Library; the sidebar stays.
    if (lazy.ZenLibrary.isLibrarySlightlyOpen) {
      lazy.ZenLibrary.close();
      return this.preference;
    }
    // Only ignore the next hover when we are enabling compact mode
    this._ignoreNextHover = ignoreHover && !this.preference;
    return (this.preference = !this.preference);
  },

  _updateSidebarIsOnRight() {
    this._sidebarIsOnRight = Services.prefs.getBoolPref(
      "zen.tabs.vertical.right-side"
    );
  },

  toggleSidebar() {
    this.sidebar.toggleAttribute("zen-user-show");
  },

  get hideAfterHoverDuration() {
    if (this._hideAfterHoverDuration) {
      return this._hideAfterHoverDuration;
    }
    return Services.prefs.getIntPref(
      "zen.view.compact.toolbar-hide-after-hover.duration"
    );
  },

  get hoverableElements() {
    return [
      {
        element: this.sidebar,
        screenEdge: this.sidebarIsOnRight ? "right" : "left",
        keepHoverDuration: Services.prefs.getIntPref(
          "zen.view.compact.sidebar-keep-hover.duration"
        ),
      },
      {
        element: document.getElementById("zen-appcontent-navbar-wrapper"),
        screenEdge: "top",
      },
      {
        element: gZenVerticalTabsManager.actualWindowButtons,
      },
    ];
  },

  flashSidebar(duration = lazy.COMPACT_MODE_FLASH_DURATION) {
    let tabPanels = document.getElementById("tabbrowser-tabpanels");
    if (!tabPanels.matches("[zen-split-view='true']")) {
      this.flashElement(this.sidebar, duration, this.sidebar.id);
    }
  },

  flashElement(element, duration, id, attrName = "flash-popup") {
    if (this._flashTimeouts[id]) {
      clearTimeout(this._flashTimeouts[id]);
    } else {
      requestAnimationFrame(() =>
        this._setElementExpandAttribute(element, true, attrName)
      );
    }
    this._flashTimeouts[id] = setTimeout(() => {
      window.requestAnimationFrame(() => {
        this._setElementExpandAttribute(element, false, attrName);
        this._flashTimeouts[id] = null;
      });
    }, duration);
  },

  clearFlashTimeout(id) {
    clearTimeout(this._flashTimeouts[id]);
    this._flashTimeouts[id] = null;
  },

  _setElementExpandAttribute(element, value, attr = "zen-has-hover") {
    const kVerifiedAttributes = [
      "zen-has-hover",
      "has-popup-menu",
      "zen-compact-mode-active",
    ];
    const isToolbar = element.id === "zen-appcontent-navbar-wrapper";
    this.log("Setting", attr, "to", value, "on element", element?.id);
    if (value) {
      if (attr === "zen-has-hover") {
        if (element === gZenVerticalTabsManager.actualWindowButtons) {
          window.addEventListener(
            "mouseover",
            event => {
              if (
                event.target.closest(".titlebar-buttonbox-container") ===
                gZenVerticalTabsManager.actualWindowButtons
              ) {
                return;
              }
              this._setElementExpandAttribute(
                gZenVerticalTabsManager.actualWindowButtons,
                false
              );
            },
            { once: true }
          );
        } else {
          element.setAttribute("zen-has-implicit-hover", "true");
          if (!lazy.COMPACT_MODE_SHOW_SIDEBAR_AND_TOOLBAR_ON_HOVER) {
            return;
          }
        }
      }
      element.setAttribute(attr, "true");
      if (
        isToolbar &&
        ((gZenVerticalTabsManager._hasSetSingleToolbar &&
          (element.hasAttribute("should-hide") ||
            document.documentElement.hasAttribute("zen-has-bookmarks"))) ||
          (this.preference &&
            Services.prefs.getBoolPref("zen.view.compact.hide-toolbar") &&
            !gZenVerticalTabsManager._hasSetSingleToolbar))
      ) {
        gBrowser.tabpanels.setAttribute("has-toolbar-hovered", "true");
      }
    } else {
      if (attr === "zen-has-hover") {
        if (element === this._outsideTrackedElement) {
          this._stopTrackingMouseOutsideWindow();
        }
        element.removeAttribute("zen-has-implicit-hover");
        gURLBar.updateTextOverflow();
      }
      element.removeAttribute(attr);
      // Only remove if none of the verified attributes are present
      if (
        isToolbar &&
        !kVerifiedAttributes.some(verifiedAttr =>
          element.hasAttribute(verifiedAttr)
        )
      ) {
        gBrowser.tabpanels.removeAttribute("has-toolbar-hovered");
      }
    }
  },

  addMouseActions() {
    gURLBar.addEventListener("mouseenter", event => {
      this.log("Mouse entered URL bar:", event.target);
      if (event.target.closest("#urlbar[zen-floating-urlbar]")) {
        this._hasHoveredUrlbar = true;
      }
    });

    for (let i = 0; i < this.hoverableElements.length; i++) {
      let target = this.hoverableElements[i].element;
      let pendingEnter = null;
      let isHovering = false;
      let lastEnterX = null;
      let lastEnterType = null;

      // Add the attribute on startup if the mouse is already over the element
      if (target.matches(":hover")) {
        this._setElementExpandAttribute(target, true);
      }

      const onEnter = event => {
        isHovering = true;
        lastEnterX = event.clientX;
        lastEnterType = event.type;
        this.clearFlashTimeout("has-hover" + target.id);
        if (target.hasAttribute("zen-has-hover")) {
          return;
        }
        if (pendingEnter) {
          clearTimeout(pendingEnter);
        }
        pendingEnter = setTimeout(() => {
          pendingEnter = null;
          if (!isHovering) {
            return;
          }
          if (event.target.closest("panel")) {
            return;
          }
          if (
            document.documentElement.getAttribute(
              "supress-primary-adjustment"
            ) === "true" ||
            this._hasHoveredUrlbar ||
            this._ignoreNextHover ||
            target.hasAttribute("zen-has-hover")
          ) {
            return;
          }
          // like Dia: a hidden sidebar only slides in when the
          // pointer reaches the window edge. It must not jump back under the
          // pointer right after it was hidden with the toggle button.
          if (
            target === this.sidebar &&
            lastEnterType === "mouseover" &&
            lastEnterX !== null &&
            !gZenVerticalTabsManager._hasSetSingleToolbar
          ) {
            const CORE_EDGE_ZONE = 16;
            const nearEdge = this.sidebarIsOnRight
              ? lastEnterX >= window.innerWidth - CORE_EDGE_ZONE
              : lastEnterX <= CORE_EDGE_ZONE;
            if (!nearEdge) {
              return;
            }
          }
          this._setElementExpandAttribute(target, true);
        }, this.HOVER_HACK_DELAY);
      };

      const onLeave = event => {
        isHovering = false;
        if (AppConstants.platform == "macosx") {
          const buttonRect = window.windowUtils.getBoundsWithoutFlushing(
            gZenVerticalTabsManager.actualWindowButtons
          );
          const MAC_WINDOW_BUTTONS_X_BORDER = buttonRect.width + buttonRect.x;
          const MAC_WINDOW_BUTTONS_Y_BORDER = buttonRect.height + buttonRect.y;
          if (
            event.clientX < MAC_WINDOW_BUTTONS_X_BORDER &&
            event.clientY < MAC_WINDOW_BUTTONS_Y_BORDER &&
            event.clientX > buttonRect.x &&
            event.clientY > buttonRect.y
          ) {
            return;
          }
        }

        // See bug https://bugzilla.mozilla.org/show_bug.cgi?id=1979340 and issue https://github.com/zen-browser/desktop/issues/7746.
        // If we want the toolbars to be draggable, we need to make sure to check the hover state after a short delay.
        // This is because the mouse is left to be handled natively so firefox thinks the mouse left the window for a split second.
        setTimeout(() => {
          if (isHovering || target.matches(":hover")) {
            return;
          }
          if (pendingEnter) {
            clearTimeout(pendingEnter);
            pendingEnter = null;
            return;
          }

          if (
            event.explicitOriginalTarget?.closest?.(
              "#urlbar[zen-floating-urlbar]"
            ) ||
            (document.documentElement.getAttribute(
              "supress-primary-adjustment"
            ) === "true" &&
              gZenVerticalTabsManager._hasSetSingleToolbar) ||
            this._ignoreNextHover ||
            (event.type === "dragleave" &&
              event.explicitOriginalTarget !== target &&
              target.contains?.(event.explicitOriginalTarget))
          ) {
            return;
          }

          if (this._isTabBeingDragged) {
            return;
          }

          if (
            !target.hasAttribute("zen-has-implicit-hover") &&
            !target.hasAttribute("zen-has-hover")
          ) {
            return;
          }

          if (
            this.hoverableElements[i].keepHoverDuration &&
            !this._hasHoveredUrlbar &&
            target.hasAttribute("zen-has-hover")
          ) {
            this.flashElement(
              target,
              this.hoverableElements[i].keepHoverDuration,
              "has-hover" + target.id,
              "zen-has-hover"
            );
          } else {
            this._removeHoverFrames[target.id] = window.requestAnimationFrame(
              () => this._setElementExpandAttribute(target, false)
            );
          }
        }, this.HOVER_HACK_DELAY);
      };

      target.addEventListener("mouseover", onEnter);
      target.addEventListener("dragover", onEnter);

      target.addEventListener("mouseleave", onLeave);
      target.addEventListener("dragleave", onLeave);
    }

    document.documentElement.addEventListener("mouseleave", event => {
      setTimeout(() => {
        const screenEdgeCrossed = this._getCrossedEdge(
          event.pageX,
          event.pageY
        );
        if (!screenEdgeCrossed) {
          return;
        }
        for (let entry of this.hoverableElements) {
          if (screenEdgeCrossed !== entry.screenEdge) {
            continue;
          }
          const target = entry.element;
          const boundAxis =
            entry.screenEdge === "right" || entry.screenEdge === "left"
              ? "y"
              : "x";
          if (
            !this._positionInBounds(
              boundAxis,
              target,
              event.pageX,
              event.pageY,
              7
            )
          ) {
            continue;
          }
          window.cancelAnimationFrame(this._removeHoverFrames[target.id]);

          if (!this._trackMouseOutsideWindow(entry.screenEdge, target)) {
            // We can't track the mouse position outside of the window on
            // this platform, fall back to hiding after a fixed duration
            this.flashElement(
              target,
              this.hideAfterHoverDuration,
              "has-hover" + target.id,
              "zen-has-hover"
            );
          }
          document.addEventListener(
            "mousemove",
            () => {
              if (target.matches(":hover")) {
                return;
              }
              // Closing the element also stops the outside mouse tracking
              this._setElementExpandAttribute(target, false);
              this.clearFlashTimeout("has-hover" + target.id);
            },
            { once: true }
          );
        }
      }, this.HOVER_HACK_DELAY);
    });

    gURLBar.addEventListener("mouseleave", () => {
      setTimeout(() => {
        setTimeout(() => {
          requestAnimationFrame(() => {
            delete this._hasHoveredUrlbar;
          });
        }, 10);
      }, 0);
    });
  },

  _getCrossedEdge(
    posX,
    posY,
    element = document.documentElement,
    maxDistance = 10
  ) {
    const targetBox = element.getBoundingClientRect();
    posX = Math.max(targetBox.left, Math.min(posX, targetBox.right));
    posY = Math.max(targetBox.top, Math.min(posY, targetBox.bottom));
    return ["top", "bottom", "left", "right"].find((edge, i) => {
      const distance = Math.abs((i < 2 ? posY : posX) - targetBox[edge]);
      return distance <= maxDistance;
    });
  },

  _positionInBounds(axis = "x", element, x, y, error = 0) {
    const bBox = element.getBoundingClientRect();
    if (axis === "y") {
      return bBox.top - error < y && y < bBox.bottom + error;
    }
    return bBox.left - error < x && x < bBox.right + error;
  },

  _trackMouseOutsideWindow(screenEdge, target) {
    this._stopTrackingMouseOutsideWindow();
    const maxEdgeOffset =
      screenEdge === "left" || screenEdge === "right"
        ? lazy.COMPACT_MODE_OUTSIDE_WINDOW_HORIZONTAL_OFFSET
        : lazy.COMPACT_MODE_OUTSIDE_WINDOW_VERTICAL_OFFSET;
    try {
      lazy.zenMouseTracker.registerWindow(window, screenEdge, maxEdgeOffset);
    } catch (e) {
      // The platform can't track the global mouse position (e.g. Linux)
      return false;
    }
    this._outsideTrackedElement = target;
    this.clearFlashTimeout("has-hover" + target.id);
    window.requestAnimationFrame(() => {
      if (this._outsideTrackedElement === target) {
        this._setElementExpandAttribute(target, true);
      }
    });
    return true;
  },

  _stopTrackingMouseOutsideWindow() {
    const target = this._outsideTrackedElement;
    if (!target) {
      return;
    }
    this._outsideTrackedElement = null;
    lazy.zenMouseTracker.unregisterWindow(window);
  },

  _collapseTrackedElement() {
    const target = this._outsideTrackedElement;
    if (!target) {
      return;
    }
    // Closing the element also unregisters us from the mouse tracker
    this._setElementExpandAttribute(target, false);
    this.clearFlashTimeout("has-hover" + target.id);
  },

  _onOutsideMouseTrackerExit(subject) {
    if (subject === window) {
      this._collapseTrackedElement();
    }
  },

  _clearAllHoverStates() {
    this._stopTrackingMouseOutsideWindow();
    // Clear hover attributes from all hoverable elements
    for (let entry of this.hoverableElements) {
      const target = entry.element;
      if (
        target &&
        !target.matches(":hover") &&
        target.hasAttribute("zen-has-hover")
      ) {
        this._setElementExpandAttribute(target, false);
        this.clearFlashTimeout("has-hover" + target.id);
      }
    }
  },

  isSidebarPotentiallyOpen() {
    if (this._ignoreNextHover) {
      this._setElementExpandAttribute(this.sidebar, false);
    }
    return (
      this.sidebar.hasAttribute("zen-user-show") ||
      this.sidebar.hasAttribute("zen-has-hover") ||
      this.sidebar.hasAttribute("zen-has-empty-tab")
    );
  },

  async _onTabOpen(tab, inBackground, beforeRouteResult = {}) {
    const isSidebarHidden = this.preference && !this.isSidebarPotentiallyOpen();

    if (
      inBackground &&
      (isSidebarHidden || beforeRouteResult.isRouteFound) &&
      this._canShowBackgroundTabToast &&
      !gZenGlanceManager._animating &&
      !this._nextTimeWillBeActive
    ) {
      const isTabRoutedToCurrentSpace =
        beforeRouteResult.targetRoute === gZenWorkspaces.activeWorkspace;
      // Do not show the toast if the sidebar is not hidden and
      // the tab is being routed to the current space
      if (!isSidebarHidden && isTabRoutedToCurrentSpace) {
        return;
      }

      let messageId = "zen-background-tab-opened-toast";
      let toastOptions = {
        button: {
          id: "zen-open-background-tab-button",
          command: () => {
            const targetWindow = window.parent || window;
            targetWindow.gBrowser.selectedTab = tab;
          },
        },
      };

      if (beforeRouteResult.isRouteFound && !isTabRoutedToCurrentSpace) {
        messageId = "zen-space-routing-tab-routed-toast";
        toastOptions = {
          l10nArgs: { targetWorkspace: beforeRouteResult.targetWorkspaceName },
        };
      }

      gZenUIManager.showToast(messageId, toastOptions);
    }
    delete this._nextTimeWillBeActive;
  },
};

document.addEventListener(
  "MozBeforeInitialXULLayout",
  () => {
    gZenCompactModeManager.preInit();
  },
  { once: true }
);
