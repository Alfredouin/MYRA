/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import {
  html,
  nothing,
  repeat,
} from "chrome://global/content/vendor/lit.all.mjs";
import { MozLitElement } from "chrome://global/content/lit-utils.mjs";

const { ZenLibraryWidget } = ChromeUtils.importESModule(
  "moz-src:///zen/library/ZenLibraryWidget.sys.mjs"
);

let lazy = {};

ChromeUtils.defineESModuleGetters(
  lazy,
  {
    ZenLibraryHistorySection:
      "moz-src:///zen/library/sections/ZenLibraryHistorySection.mjs",
    ZenLibraryDownloadsSection:
      "moz-src:///zen/library/sections/ZenLibraryDownloadsSection.mjs",
    ZenLibraryBoostsSection:
      "moz-src:///zen/library/sections/ZenLibraryBoostsSection.mjs",
    ZenLibraryEaselsSection:
      "moz-src:///zen/library/sections/ZenLibraryEaselsSection.mjs",
    ZenLibraryMediaSection:
      "moz-src:///zen/library/sections/ZenLibraryMediaSection.mjs",
    ZenLibrarySpacesSection:
      "moz-src:///zen/library/sections/ZenLibrarySpacesSection.mjs",
    ZenLibrarySpacesListSection:
      "moz-src:///zen/library/sections/ZenLibrarySpacesListSection.mjs",
    ZenLibrarySpaceRoutingSection:
      "moz-src:///zen/library/sections/ZenLibrarySpaceRoutingSection.mjs",
  },
  { global: "current" }
);

const LAST_TAB_PREF = "zen.library.last-tab";
// 12 Dec 2026 (8.33 recording): with tabs on top the Library is one solid
// window in MYRA's colours: a picture of your own on the left with the
// section's big title, and on the right the search, the sections as pills
// and the list. Its look is all in zen-library.css ("MYRA Library").
const WALLPAPER_PREF = "core.library.wallpaper";
// Its look (Settings > Appearance > Skins): empty is Classic, or one of these.
const LOOK_PREF = "core.library.look";
const LOOKS = ["banner", "glass"];
const CORE_HERO = {
  history: ["History", "Your browsing journey, all in one place."],
  downloads: ["Downloads", "Every file you saved, ready to open."],
  media: ["Media", "The pictures and videos of your tabs."],
  easels: ["Easels", "Your boards and sketches, kept safe."],
  boosts: ["Boosts", "Your own touches on the sites you love."],
  spaces: ["Spaces", "Each space with its picture and a few words."],
  "space-routing": ["Routing", "Links land in the space they belong to."],
};
const HIDDEN_TABS_PREF = "zen.library.hidden-tabs";
const CLEANUP_DELAY_MS = 30000;
const IDLE_CLEANUP_TIMEOUT_MS = 2000;


ChromeUtils.defineLazyGetter(lazy, "toastContainer", function () {
  return document.getElementById("zen-toast-container");
});

export class ZenLibrary extends MozLitElement {
  static instance = null;
  static getInstance() {
    this.instance ??= document.querySelector("zen-library");
    return this.instance;
  }

  #contentMounted = false;
  #mounted = new Set();

  #springControls = null;

  #toolboxWidth = 0;

  #originalButtonsNextSibling = null;

  #shouldUnfreezeSwipe = false;
  #canSwipe = false;
  #beforeSwipeState = 0;

  #progress = 0;
  #isOpen = false;
  // Where the last request to open or close is heading, which #isOpen only
  // catches up with once that request has waited for styles and a flush.
  #target = 0;
  // Bumped by every request, so one that has been overtaken by a newer one,
  // or a spring that has been replaced, no longer touches the library.
  #animation = 0;
  #initialized = false;

  #wrapperSwipeAttached = false;
  #tabMenu = null;
  #tabMenuItems = [];

  #resizeObserver = new ResizeObserver(() => {
    this.openProgress = this.#progress;
  });

  static queries = {
    _content: "#zen-library-content",
    _header: "#zen-library-header",
    _footer: "#zen-library-footer",
  };

  static properties = {
    _activeTab: { type: String },
    customizing: { type: Boolean, state: true },
  };

  constructor() {
    super();
    this.zenLibrarySections = {
      ...(!window.gZenWorkspaces.privateWindowOrDisabled
        ? { "space-routing": lazy.ZenLibrarySpaceRoutingSection }
        : {}),
      media: lazy.ZenLibraryMediaSection,
      easels: lazy.ZenLibraryEaselsSection,
      downloads: lazy.ZenLibraryDownloadsSection,
      boosts: lazy.ZenLibraryBoostsSection,
      ...(!window.gZenWorkspaces.privateWindowOrDisabled
        ? {
            spaces: lazy.ZenLibrarySpacesSection,
          }
        : {}),
      history: lazy.ZenLibraryHistorySection,
    };
    this.customizing = false;
    const lastTab = Services.prefs.getStringPref(LAST_TAB_PREF, "history");
    this.activeTab = lastTab in this.zenLibrarySections ? lastTab : "history";
    this.#mounted.add(this.activeTab);
  }

  #tabsObserver = {
    observe: () => this.requestUpdate(),
  };

  /** Another look: the sections have parts of their own in it (Filter). */
  #lookObserver = {
    observe: () => {
      this.requestUpdate();
      for (const section of this._content?.children ?? []) {
        section.requestUpdate?.();
      }
    },
  };

  /** @returns {Set<string>} The sections taken out of the rail */
  get #hiddenTabs() {
    return new Set(
      Services.prefs
        .getStringPref(HIDDEN_TABS_PREF, "")
        .split(",")
        .map(id => id.trim())
        .filter(Boolean)
    );
  }

  /** @returns {object[]} The sections the rail shows as it stands */
  get #railSections() {
    const hidden = this.#hiddenTabs;
    return Object.values(this.zenLibrarySections).filter(
      Section => this.customizing || !hidden.has(Section.id)
    );
  }

  #toggleCustomizing() {
    this.customizing = !this.customizing;
    this.toggleAttribute("customizing", this.customizing);
    if (this.#customizeButton) {
      this.#customizeButton.toggleAttribute("checked", this.customizing);
    }
  }

  /**
   * Takes a section out of the rail, or puts it back.
   *
   * @param {string} id - The section a tab stands for
   */
  #toggleTabHidden(id) {
    const hidden = this.#hiddenTabs;
    if (hidden.has(id)) {
      hidden.delete(id);
    } else {
      // The rail is of no use with nothing left in it.
      const sections = Object.values(this.zenLibrarySections);
      if (sections.length - hidden.size < 2) {
        return;
      }
      hidden.add(id);
    }
    Services.prefs.setStringPref(HIDDEN_TABS_PREF, [...hidden].join(","));
    if (hidden.has(this.activeTab)) {
      const next = Object.values(this.zenLibrarySections).find(
        Section => !hidden.has(Section.id)
      );
      if (next) {
        this.activeTab = next.id;
      }
    }
    this.requestUpdate();
  }

  static get isLibraryOpen() {
    const lib = this.getInstance();
    return lib?.#isOpen;
  }

  static get isLibrarySlightlyOpen() {
    const lib = this.getInstance();
    return lib?.openProgress > 0.001;
  }

  static get libraryProgress() {
    return this.getInstance()?.openProgress;
  }

  static get libraryOnRight() {
    return this.getInstance()?.#libraryOnRight;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("unload", this, { once: true });
    Services.prefs.addObserver(HIDDEN_TABS_PREF, this.#tabsObserver);
    Services.prefs.addObserver(WALLPAPER_PREF, this.#tabsObserver);
    Services.prefs.addObserver(LOOK_PREF, this.#lookObserver);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    Services.prefs.removeObserver(HIDDEN_TABS_PREF, this.#tabsObserver);
    Services.prefs.removeObserver(WALLPAPER_PREF, this.#tabsObserver);
    Services.prefs.removeObserver(LOOK_PREF, this.#lookObserver);
  }

  set isHidden(value) {
    this.requestUpdate();
    this.hidden = value;
  }

  set activeTab(value) {
    if (this._activeTab === value) {
      return;
    }

    this._activeTab = value;
    this.#mounted.add(value);
    Services.prefs.setStringPref(LAST_TAB_PREF, value);
  }

  get activeTab() {
    return this._activeTab;
  }

  get openProgress() {
    return this.#progress;
  }

  set openProgress(value) {
    let p = value;

    const stealWindowButtonsPastPoint = 0.6;
    this.#progress = p;
    const isPastWindowButtonSwitchPoint = p > stealWindowButtonsPastPoint;

    if (this.#topTabs) {
      // The browser, tabs on top: the Library is a floating window in the
      // middle of the browser. Nothing else moves; it fades and grows in
      // (see zen-library.css).
      this.style.removeProperty("transform");
      this.style.setProperty("--library-progress", `${Math.max(0, Math.min(1.05, p))}`);
      this.#restoreWindowButtons();
      return;
    }
    this.style.removeProperty("--library-progress");

    if (this.#stylesLoaded && p !== 0) {
      let libraryWidth =
        window.windowUtils.getBoundsWithoutFlushing(this).width;
      const compactModeOffsetDirection = this.#libraryOnRight
        ? -this.#toolboxWidth + ZenThemeModifier.elementSeparation
        : this.#toolboxWidth - ZenThemeModifier.elementSeparation;
      const compactModeOffset = this.#isCompactMode
        ? compactModeOffsetDirection
        : 0;

      const leftAligned = this.#libraryOnRight ? -1 : 1;
      let webOffset =
        leftAligned * (libraryWidth - this.#toolboxWidth) + compactModeOffset;

      this.style.setProperty(
        "transform",
        `translateX(calc(${leftAligned} * -100% * (1 - ${value})))`
      );
      gZenVerticalTabsManager.slidingPage.style.setProperty(
        "transform",
        `translateX(${value * webOffset}px)`
      );
      lazy.toastContainer.style.setProperty(
        "transform",
        `translateX(${-(value * webOffset)}px)`
      );

      const toolboxProgress = Math.min(1, value * 3);
      if (this.#isCompactMode) {
        if (this.#libraryOnRight) {
          gNavToolbox.style.setProperty(
            "transform",
            `translateX(calc(100% * ${toolboxProgress}))`
          );
        } else {
          gNavToolbox.style.setProperty(
            "transform",
            `translateX(calc(-100% * ${toolboxProgress}))`
          );
        }
        gNavToolbox?.style.removeProperty("opacity");
      } else {
        const toolboxScale = 1 - toolboxProgress * 0.04;
        const toolboxOpacity = 1 - toolboxProgress;
        gNavToolbox?.style.setProperty("transform", `scale(${toolboxScale})`);
        gNavToolbox?.style.setProperty("opacity", `${toolboxOpacity}`);
      }
    }

    if (isPastWindowButtonSwitchPoint && this.#coversWindowButtons) {
      this.#adoptWindowButtons();
    } else if (!isPastWindowButtonSwitchPoint) {
      this.#restoreWindowButtons();
    }
  }

  get #hasAdoptedButtons() {
    return this.#originalButtonsNextSibling !== null;
  }

  get #libraryOnRight() {
    // Tabs on top: the Library floats in the middle, on neither side.
    return gZenVerticalTabsManager._prefsRightSide && !this.#topTabs;
  }

  get #topTabs() {
    return document.documentElement.hasAttribute("core-top-tabs");
  }

  get #isCompactMode() {
    return (
      window.gZenCompactModeManager.preference &&
      (Services.prefs.getBoolPref("zen.view.compact.hide-tabbar") ||
        Services.prefs.getBoolPref("zen.view.use-single-toolbar"))
    );
  }

  /**
   * Whether the window buttons sit in the sidebar column the library covers.
   */
  get #coversWindowButtons() {
    if (this.#topTabs || gZenVerticalTabsManager.barOverWindow) {
      return false;
    }
    if (!gZenVerticalTabsManager.isWindowsStyledButtons) {
      return !this.#libraryOnRight;
    }
    return this.#libraryOnRight && !this.#isCompactMode;
  }

  /**
   * Right clicking a tab offers what that section has for the whole of what it
   * lists, as its static `tabMenu` says, and the way back to the library window
   * Firefox came with.
   *
   * @param {MouseEvent} event - The right click on a tab
   * @param {object} Section - The section the tab stands for
   */
  #openTabMenu(event, Section) {
    const offered = Section.tabMenu ?? [];
    if (!offered.length && !this.#topTabs) {
      return;
    }
    event.preventDefault();
    const items = [...offered];
    if (this.#topTabs) {
      // The pills' own menu is where they are chosen.
      items.push({
        label: this.customizing ? "Done choosing sections" : "Choose sections…",
        separatorBefore: true,
        command: () => this.#toggleCustomizing(),
      });
    }
    if (Section.legacyLibraryView) {
      items.push({
        l10nId: "library-open-legacy",
        separatorBefore: true,
        command: () =>
          window.PlacesCommandHook.showPlacesOrganizer(
            Section.legacyLibraryView
          ),
      });
    }
    if (!this.#tabMenu) {
      this.#tabMenu = window.MozXULElement.parseXULToFragment(
        `<menupopup class="zen-library-tab-menu"/>`
      ).firstElementChild;
      this.#tabMenu.addEventListener("command", menuEvent => {
        this.#tabMenuItems[menuEvent.target.dataset.index]?.command();
      });
      document.getElementById("mainPopupSet").appendChild(this.#tabMenu);
    }
    this.#tabMenuItems = [];
    this.#tabMenu.replaceChildren(...this.#buildTabMenuItems(items));
    this.#tabMenu.openPopupAtScreen(event.screenX, event.screenY, true);
  }

  /**
   * Turns what a section offers into menu nodes, an item carrying `items`
   * becoming a submenu. Each command keeps its own index in `#tabMenuItems`,
   * which is what the popup's single command listener looks it up by.
   *
   * @param {object[]} items - What the menu, or one of its submenus, offers
   * @returns {Element[]} The nodes for it
   */
  #buildTabMenuItems(items) {
    const nodes = [];
    for (const item of items) {
      if (item.separatorBefore && nodes.length) {
        nodes.push(document.createXULElement("menuseparator"));
      }
      if (item.items) {
        const menu = document.createXULElement("menu");
        menu.setAttribute("data-l10n-id", item.l10nId);
        const popup = document.createXULElement("menupopup");
        popup.append(...this.#buildTabMenuItems(item.items));
        menu.appendChild(popup);
        nodes.push(menu);
        continue;
      }
      const menuitem = document.createXULElement("menuitem");
      menuitem.dataset.index = this.#tabMenuItems.push(item) - 1;
      if (item.label) {
        menuitem.setAttribute("label", item.label);
      } else {
        menuitem.setAttribute("data-l10n-id", item.l10nId);
      }
      nodes.push(menuitem);
    }
    return nodes;
  }

  #clearStyleProperties() {
    gZenVerticalTabsManager.slidingPage.style.removeProperty("transform");
    lazy.toastContainer.style.removeProperty("transform");
    gNavToolbox.style.removeProperty("transform");
    gNavToolbox.style.removeProperty("opacity");
  }

  /**
   * Clones the window button element to avoid layout issues
   * and moves the original to the library sidebar.
   */
  #adoptWindowButtons() {
    if (this.#hasAdoptedButtons) {
      return;
    }

    const realButtons = gZenVerticalTabsManager.actualWindowButtons;
    if (!this.#originalButtonsNextSibling) {
      this.#originalButtonsNextSibling = {
        isNext: realButtons.nextSibling,
        sibling: realButtons.nextSibling || realButtons.previousSibling,
        clone: realButtons.cloneNode(true),
      };

      this.#originalButtonsNextSibling.clone.classList.add(
        "zen-library-window-buttons-clone"
      );
      if (this.#originalButtonsNextSibling.isNext) {
        this.#originalButtonsNextSibling.sibling.before(
          this.#originalButtonsNextSibling.clone
        );
      } else {
        this.#originalButtonsNextSibling.sibling.after(
          this.#originalButtonsNextSibling.clone
        );
      }

      this._header.appendChild(realButtons);
    }
  }

  #restoreWindowButtons() {
    if (!this.#hasAdoptedButtons) {
      return;
    }

    const realButtons = gZenVerticalTabsManager.actualWindowButtons;
    if (this.#originalButtonsNextSibling) {
      this.#originalButtonsNextSibling.clone.remove();
      if (this.#originalButtonsNextSibling.isNext) {
        this.#originalButtonsNextSibling.sibling.before(realButtons);
      } else {
        this.#originalButtonsNextSibling.sibling.after(realButtons);
      }
      this.#originalButtonsNextSibling = null;
    }
  }

  #stylesLoaded = null;

  /**
   * @returns {Promise} A promise that is resolved once the styles have been loaded
   */
  #whenStylesLoaded() {
    this.#stylesLoaded ??= this.updateComplete.then(() => {
      const link = this.querySelector("link[rel='stylesheet']");
      if (!link || link.sheet) {
        return undefined;
      }
      return new Promise(resolve => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", resolve, { once: true });
      });
    });
    return this.#stylesLoaded;
  }

  #cleanupTimer = null;
  #idleCleanup = null;

  #scheduleIdleCleanup() {
    this.#cancelIdleCleanup();
    this.#cleanupTimer = window.setTimeout(() => {
      this.#cleanupTimer = null;
      this.#idleCleanup = window.requestIdleCallback(
        () => {
          this.#idleCleanup = null;
          this.#stylesLoaded = null;

          this.#contentMounted = false;
          this.#mounted = new Set([this.activeTab]);
          this.requestUpdate();
        },
        { timeout: IDLE_CLEANUP_TIMEOUT_MS }
      );
    }, CLEANUP_DELAY_MS);
  }

  #cancelIdleCleanup() {
    if (this.#cleanupTimer) {
      window.clearTimeout(this.#cleanupTimer);
      this.#cleanupTimer = null;
    }
    if (this.#idleCleanup) {
      window.cancelIdleCallback(this.#idleCleanup);
      this.#idleCleanup = null;
    }
  }

  /**
   * Opens or closes the library. With a tab id, opens the library on that
   * tab, switches to it if already open on another, or closes if it is
   * already the open one. Without one, plainly toggles open and closed.
   *
   * @param {string?} [tab] - A section id to open on
   */
  /**
   * private windows have no Library (it would show history,
   * Easels and media from normal browsing). Downloads open the private
   * window's own downloads panel instead.
   */
  static get isBlockedInThisWindow() {
    return window.PrivateBrowsingUtils.isWindowPrivate(window);
  }

  static showPrivateDownloads() {
    try {
      // In a private window this page lists that window's downloads only.
      window.switchToTabHavingURI("about:downloads", true, {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
    } catch (e) {
      console.error("private downloads", e);
    }
  }

  static #lastToggle = 0;

  static toggle(tab = undefined) {
    if (!Services.prefs.getBoolPref("zen.library.enabled")) {
      return;
    }
    // One press of a shortcut (⌘Y) can arrive twice, from its key and from
    // the menu bar item that flashes; the second flip closed what the first
    // had just opened (4.55 recording). Flips this close together are one.
    const now = performance.now();
    if (now - this.#lastToggle < 300) {
      return;
    }
    this.#lastToggle = now;
    if (this.isBlockedInThisWindow) {
      if (tab == "downloads") {
        this.showPrivateDownloads();
      }
      return;
    }

    const lib = this.getInstance();
    const opening = lib.#target === 1;
    if (tab && tab in lib.zenLibrarySections) {
      if (opening && lib.activeTab === tab) {
        this.animateProgress(0);
      } else if (opening) {
        lib.activeTab = tab;
      } else {
        lib.activeTab = tab;
        this.animateProgress(1);
      }
      return;
    }
    this.animateProgress(opening ? 0 : 1);
  }

  /**
   * Animates the openProgress value of the
   * library using a spring based animation.
   * Handles initialization and cleanup.
   *
   * @param {number} target - The target end value
   */
  static async animateProgress(target) {
    const lib = this.getInstance();

    const settled =
      target === lib.#target &&
      target === lib.openProgress &&
      lib.#isOpen === (target === 1) &&
      !lib.#springControls;
    if (settled) {
      return;
    }

    const animation = ++lib.#animation;
    lib.#target = target;
    lib.#cancelIdleCleanup();
    await lib.#whenStylesLoaded();
    await window.promiseDocumentFlushed(() => {});
    if (animation !== lib.#animation) {
      return;
    }

    if (lib.#springControls) {
      lib.#springControls.stop();
      lib.#springControls = null;
    }

    if (target === 1) {
      lib.#onOpenInit();
      lib.#isOpen = true;
    } else if (target === 0) {
      lib.#isOpen = false;
      lib.#canSwipe = false;
      // Choosing the rail's tabs is over with the library it was done in.
      if (lib.customizing) {
        lib.#toggleCustomizing();
      }
      lib.#tellSection("onLibraryClosing");
    }

    const finish = () => {
      if (animation !== lib.#animation) {
        return;
      }
      if (target === 0) {
        lib.#cleanup();
      }

      lib.openProgress = target;
      lib.#springControls = null;
      lib.removeAttribute("transitioning");
    };

    lib.setAttribute("transitioning", "true");
    if (lib.openProgress === target) {
      finish();
      return;
    }
    lib.#springControls = gZenUIManager.motion.animate(
      lib.openProgress,
      target,
      {
        type: "spring",
        stiffness: 720,
        damping: 47,
        mass: 1.2,
        onUpdate: latest => {
          if (animation === lib.#animation) {
            lib.openProgress = latest;
          }
        },
        onComplete: finish,
      }
    );
  }

  static close() {
    let lib = this.getInstance();
    if (lib) {
      this.animateProgress(0);
    }
  }

  /**
   * Checks if the library can be opened
   * if a swipe would happen right now.
   *
   * @returns {boolean} True if library can be swiped
   */
  static readySwipeOpenLibrary() {
    const spaces = gZenWorkspaces.getWorkspaces();
    const current = gZenWorkspaces.getActiveWorkspaceFromCache();
    const libraryEnabled = Services.prefs.getBoolPref("zen.library.enabled");
    const libraryOnRight = this.libraryOnRight;

    // Tabs on top: a swipe only switches spaces; the Library is a floating
    // window opened from its button or shortcut.
    if (document.documentElement.hasAttribute("core-top-tabs")) {
      return false;
    }
    return (
      !this.isBlockedInThisWindow &&
      spaces.indexOf(current) === (libraryOnRight ? spaces.length - 1 : 0) &&
      libraryEnabled &&
      gZenWorkspaces.shouldSwipeEdgeActions
    );
  }

  /**
   * Resets the swipe which avoids the library getting
   * stuck after a swipe is interrupted by another swipe.
   */
  static async swipeReset() {
    const lib = this.getInstance();
    if (!lib.#shouldUnfreezeSwipe) {
      return;
    }
    lib.#shouldUnfreezeSwipe = false;

    // If a swipe is cancelled and instantly interrupted by a new swipe
    // that doesn't involve library (space switch),
    // which will cancel but not reset the ongoing revert animation,
    // the library will end up stuck.
    // To counteract this, we set the progress manually.
    this.animateProgress(lib.openProgress > 0.5 ? 1 : 0);
  }

  /**
   * Callback for when a swipe action is started.
   */
  static async startSwipe() {
    if (this.isBlockedInThisWindow) {
      return;
    }
    const lib = this.getInstance();
    const animation = ++lib.#animation;
    lib.#cancelIdleCleanup();
    lib.#canSwipe = true;
    lib.#beforeSwipeState = this.isLibraryOpen ? 1 : 0;

    await lib.#whenStylesLoaded();
    await window.promiseDocumentFlushed(() => {});
    // The swipe may already have ended, its own animation taking over.
    if (animation !== lib.#animation) {
      return;
    }

    lib.#onOpenInit();

    if (lib.#springControls) {
      lib.#springControls.stop();
      lib.#springControls = null;
    }

    lib.setAttribute("transitioning", "true");
    lib.style.pointerEvents = "none";
    lib.#shouldUnfreezeSwipe = true;
  }

  /**
   * Helper function to create an overshoot /
   * rubber band effect for the swipe interaction.
   *
   * @param {number} offset - The amount that overshot
   * @param {number} dimension - Reference scale
   * @param {number} constant - Rubber constant
   * @returns {number} The damped value
   */
  static #rubberBand(offset, dimension, constant = 0.55) {
    if (offset === 0 || dimension === 0) {
      return 0;
    }
    return (
      dimension *
      (1 - Math.exp(-(Math.abs(offset) * constant) / dimension)) *
      Math.sign(offset)
    );
  }

  /**
   * Calculates the correct progress based on the
   * normalized swipe translation and updates the
   * swipe progress with additional rubber banding.
   *
   * @param {number} rawProgress - The swipe translation
   */
  static swipeProgress(rawProgress) {
    const lib = this.getInstance();
    if (!lib.#canSwipe) {
      return;
    }

    const DAMPING_DIMENSION = 0.2;
    const RUBBER_BAND_CONSTANT = 0.08;
    const LIBRARY_SWIPE_FULL = 0.8;

    const translation = lib.#libraryOnRight ? -rawProgress : rawProgress;
    const deltaProgress = translation * LIBRARY_SWIPE_FULL;
    const progress = lib.#beforeSwipeState + deltaProgress;

    let progressDamped;
    if (progress < 0) {
      progressDamped =
        0 + this.#rubberBand(progress, DAMPING_DIMENSION, RUBBER_BAND_CONSTANT);
    } else if (progress > 1) {
      progressDamped =
        1 +
        this.#rubberBand(progress - 1, DAMPING_DIMENSION, RUBBER_BAND_CONSTANT);
    } else {
      progressDamped = progress;
    }

    lib.openProgress = progressDamped;
  }

  /**
   * Callback for when a swipe is
   * successfully stopped.
   *
   * @param {number} direction - The swipe direction
   * @returns {boolean} True if the new library state is open
   */
  static stopSwipe(direction) {
    const lib = this.getInstance();

    if (lib.#libraryOnRight) {
      direction = direction * -1;
    }

    const target = Math.max(-direction, 0);
    this.animateProgress(target);
    lib.#endSwipeAction();

    lib.#shouldUnfreezeSwipe = false;

    return lib.#isOpen;
  }

  /**
   * Callback for whenever the cancel
   * swipe animation is completed.
   */
  static swipeAnimationEnd() {
    const lib = this.getInstance();
    lib.#endSwipeAction();
  }

  /**
   * Callback for whenever the swipe ends, called
   * either after a successful swipe (instantly),
   * cancelled swipe (after the cancel animation ends)
   * or when the swipe is interrupted (instant)
   */
  #endSwipeAction() {
    this.style.pointerEvents = "";
    this.#canSwipe = false;
    this.#beforeSwipeState = null;
    this.removeAttribute("transitioning");

    // This will only run if the swipe was
    // cancelled, otherwise cleanup will happen
    // in animateProgress (onComplete). A spring still running may dip
    // below zero on its way closed, and stopping it there would strand it.
    if (!ZenLibrary.isLibrarySlightlyOpen && !this.#springControls) {
      this.#cleanup();
    }
  }

  /**
   * Attaches the swipe callbacks to the
   * main app wrapper to avoid the swipe
   * ending unexpectedly mid-swipe.
   */
  #attachWrapperToSwipe() {
    if (this.#wrapperSwipeAttached) {
      return;
    }
    const appWrapper = document.getElementById("zen-main-app-wrapper");
    window.gZenWorkspaces._swipeManager?.attachWorkspaceSwipeGestures(
      appWrapper
    );
    this.#wrapperSwipeAttached = true;
  }

  /**
   * Detaches the swipe callbacks from
   * the main app wrapper.
   */
  #detachWrapperOfSwipe() {
    if (!this.#wrapperSwipeAttached) {
      return;
    }
    const appWrapper = document.getElementById("zen-main-app-wrapper");
    window.gZenWorkspaces._swipeManager?.detachWorkspaceSwipeGestures(
      appWrapper
    );
    this.#wrapperSwipeAttached = false;
  }

  /**
   * Fetches the actual width of the
   * navigator-toolbox and caches it.
   */
  #refreshToolboxWidth() {
    // On top, the strip stays where it is, so nothing has to make room for it.
    this.#toolboxWidth = this.#topTabs
      ? 0
      : window.windowUtils.getBoundsWithoutFlushing(gNavToolbox).width;
  }

  createRenderRoot() {
    return this;
  }

  static SIDEBAR_COMMANDS = [
    "cmd_zenToggleSidebar",
    "cmd_zenToggleTabsOnRight",
  ];

  #disabledCommands = [];
  #swipeOnSelf = false;

  /** Tabs on top: a click on the dimmed area around the window closes it. */
  #onBackdrop = event => {
    if (event.target === this && event.button == 0) {
      ZenLibrary.animateProgress(0);
    }
  };

  /** Turns those commands off for as long as the library is up. */
  #holdSidebarCommands() {
    this.#disabledCommands = [];
    for (const id of ZenLibrary.SIDEBAR_COMMANDS) {
      const command = document.getElementById(id);
      if (command && !command.hasAttribute("disabled")) {
        command.setAttribute("disabled", "true");
        this.#disabledCommands.push(command);
      }
    }
  }

  /** Hands them back once the library is out of the way. */
  #releaseSidebarCommands() {
    for (const command of this.#disabledCommands) {
      command.removeAttribute("disabled");
    }
    this.#disabledCommands = [];
  }

  /**
   * Internal callback for whenever the
   * library is about to be opened.
   */
  #onOpenInit() {
    this.#tellSection("onLibraryOpening");
    if (!this.#initialized) {
      this.#initialized = true;
      this.isHidden = false;

      gURLBar.view.close();

      this.#cancelIdleCleanup();
      if (!this.#contentMounted) {
        this.#contentMounted = true;
        this.requestUpdate();
      }

      this.setAttribute("open", "true");
      this.#holdSidebarCommands();
      document.addEventListener("keydown", this, true);
      window.addEventListener("TabOpen", this);

      if (!this.#topTabs) {
        this.#attachWrapperToSwipe();
        window.gZenWorkspaces._swipeManager?.attachWorkspaceSwipeGestures(this);
        this.#swipeOnSelf = true;
      } else {
        // The floating window closes with a click outside it.
        this.addEventListener("mousedown", this.#onBackdrop);
      }
      this.#resizeObserver.observe(this);
      ZenLibraryWidget.attachLibrary(this);
      this.#refreshToolboxWidth();
    }
    this.#focusActiveSection();
  }

  async #focusActiveSection() {
    // On the first open the sections are only being mounted now.
    await this.updateComplete;
    this.#tellSection("onLibraryOpened");
  }

  /**
   * Internal callback for cleaning up the library
   * after the library was just closed.
   */
  #cleanup() {
    // Even an already cleaned up library may have been restyled since, by the
    // last frames of a spring that outlived a swipe.
    this.#clearStyleProperties();
    if (!this.#initialized) {
      return;
    }
    this.#initialized = false;
    this.removeAttribute("open");
    this.#releaseSidebarCommands();
    for (const tab of this.querySelectorAll(".zen-library-tab[animate]")) {
      tab.removeAttribute("animate");
    }
    this.#mounted = new Set([this.activeTab]);
    this.requestUpdate();

    if (this.#springControls) {
      this.#springControls.stop();
      this.#springControls = null;
    }
    this.removeAttribute("transitioning");

    this.#detachWrapperOfSwipe();
    if (this.#swipeOnSelf) {
      this.#swipeOnSelf = false;
      window.gZenWorkspaces._swipeManager?.detachWorkspaceSwipeGestures(this);
    }
    this.removeEventListener("mousedown", this.#onBackdrop);

    this.#restoreWindowButtons();
    ZenLibraryWidget.detachLibrary(this);
    this.#resizeObserver.disconnect();
    document.removeEventListener("keydown", this, true);
    window.removeEventListener("TabOpen", this);
    this.isHidden = true;
    this.#scheduleIdleCleanup();
  }

  handleEvent(e) {
    switch (e.type) {
      case "TabOpen":
        this.onTabOpen();
        break;
      case "unload":
        this.#teardown();
        break;
      case "keydown":
        this.onKeyDown(e);
        break;
    }
  }

  #teardown() {
    this.#cleanup();
    this.#cancelIdleCleanup();
    this.#contentMounted = false;
    this.#mounted = new Set([this.activeTab]);
    this._content?.replaceChildren();
  }

  onTabOpen() {
    if (this.#isOpen && !this.#keepingOpen) {
      ZenLibrary.animateProgress(0);
    }
  }

  #keepingOpen = false;

  /**
   * Opens something in a tab without the library taking that as a reason to
   * close itself, for a tab asked for from inside it that stays in the
   * background.
   *
   * @param {function()} openTab - Opens the tab
   */
  keepOpenWhile(openTab) {
    this.#keepingOpen = true;
    try {
      openTab();
    } finally {
      this.#keepingOpen = false;
    }
  }

  onKeyDown(e) {
    if (
      !this.hasAttribute("open") ||
      e.key !== "Escape" ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.shiftKey
    ) {
      return;
    }
    for (const section of this._content?.children ?? []) {
      if (section.dataset?.section === this.activeTab && section.onEscape?.()) {
        e.preventDefault();
        return;
      }
    }
    const focused = document.activeElement;
    if (
      focused?.closest("zen-library") === this &&
      !focused.closest(".zen-library-search-box")
    ) {
      return;
    }
    ZenLibrary.animateProgress(0);
  }

  firstUpdated() {
    if (super.firstUpdated) {
      super.firstUpdated();
    }
    this.#buildFooterButtons();
  }

  /**
   * Helper for preparing the XUL buttons
   * at the bottom of the Library sidebar.
   */
  #buildFooterButtons() {
    const footer = this.querySelector("#zen-library-footer");
    if (!footer) {
      // Tabs on top: the window has its own pin and close buttons.
      return;
    }

    const buttons = [
      {
        image: "chrome://browser/skin/zen-icons/back.svg",
        l10nId: "library-footer-close-button",
        command: () => ZenLibrary.animateProgress(0),
      },
      {
        image: "chrome://browser/skin/zen-icons/paintbrush-fill.svg",
        l10nId: "library-footer-customize-button",
        id: "zen-library-customize-button",
        command: () => this.#toggleCustomizing(),
      },
    ];

    for (const { image, l10nId, id, command } of buttons) {
      const button = document.createXULElement("toolbarbutton");
      button.className = "toolbarbutton-1";
      button.setAttribute("image", image);
      button.setAttribute("data-l10n-id", l10nId);
      if (id) {
        button.id = id;
        this.#customizeButton = button;
      }
      button.addEventListener("command", command);
      footer.appendChild(button);
    }
  }

  #customizeButton = null;

  updated(changedProperties) {
    super.updated?.(changedProperties);
    this.#updateMountedSections();
    if (this.#topTabs) {
      const switched =
        changedProperties.has("_activeTab") &&
        changedProperties.get("_activeTab") !== undefined;
      this.#placeGlider(switched);
      if (switched) {
        this.#animateSwitch().catch(console.error);
      }
    }
  }

  /**
   * 9.04 recording: the green shape behind the active pill slides to the
   * pill you pick (and follows it when the pills change).
   *
   * @param {boolean} slide - Move with a slide, not at once
   */
  #gliderObserver = null;

  #placeGlider(slide) {
    const glider = this.querySelector(".my-library-pill-glider");
    const pill = this.querySelector(".my-library-pill[active]");
    if (!glider) {
      return;
    }
    if (!pill) {
      glider.style.opacity = "0";
      return;
    }
    // New sizes (labels arriving, a narrower window): follow at once.
    this.#gliderObserver ??= new ResizeObserver(() => this.#placeGlider(false));
    for (const each of this.querySelectorAll(".my-library-pill")) {
      this.#gliderObserver.observe(each);
    }
    glider.toggleAttribute("sliding", slide);
    glider.style.opacity = "";
    glider.style.width = `${pill.offsetWidth}px`;
    glider.style.transform = `translateX(${pill.offsetLeft}px)`;
  }

  /**
   * 9.04 recording: picking a section changes everything with a motion: the
   * big title, the line under it, the search and the list come in one after
   * the other.
   */
  async #animateSwitch() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const easing = "cubic-bezier(0.22, 1, 0.36, 1)";
    const rise = (el, delay, distance = 10) =>
      el?.animate(
        [
          { opacity: 0, transform: `translateY(${distance}px)`, filter: "blur(4px)" },
          { opacity: 1, transform: "none", filter: "none" },
        ],
        { duration: 420, delay, easing, fill: "backwards" }
      );
    rise(this.querySelector(".my-library-title"), 0, 14);
    rise(this.querySelector(".my-library-line"), 60);
    const section = this.querySelector(".zen-library-section[showing]");
    // A section opened for the first time draws its parts just after.
    await section?.updateComplete;
    rise(section?.querySelector(":scope > .zen-library-search-top"), 40, 6);
    rise(
      section?.querySelector(":scope > .zen-library-search-results") ?? section,
      90,
      16
    );
  }

  /**
   * Tells the section being looked at that the library is opening or closing,
   * for one that would rather not be dragged along as it slides.
   *
   * @param {"onLibraryOpening"|"onLibraryClosing"} hook
   */
  #tellSection(hook) {
    for (const section of this._content?.children ?? []) {
      if (section.dataset?.section === this.activeTab) {
        section[hook]?.();
      }
    }
  }

  #updateMountedSections() {
    for (const section of this._content?.children ?? []) {
      const id = section.dataset?.section;
      if (!id) {
        continue;
      }
      const showing = id === this.activeTab;
      const wasShowing = section.hasAttribute("showing");
      section.hidden = !showing;
      section.toggleAttribute("showing", showing);
      if (showing !== wasShowing) {
        (showing ? section.onShown : section.onHidden)?.call(section);
      }
    }
  }

  /**
   * Your own picture for the left panel: a copy is kept in the profile
   * (core-library-wallpaper.<ext>), so moving or deleting the original
   * changes nothing.
   */
  async #pickWallpaper() {
    const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    picker.init(window.browsingContext, "Choose a wallpaper for the Library", Ci.nsIFilePicker.modeOpen);
    picker.appendFilters(Ci.nsIFilePicker.filterImages);
    const result = await new Promise(resolve => picker.open(resolve));
    if (result != Ci.nsIFilePicker.returnOK || !picker.file) {
      return;
    }
    const ext = (picker.file.leafName.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? "jpg").toLowerCase();
    await this.#forgetWallpaperFiles();
    const target = PathUtils.join(PathUtils.profileDir, `core-library-wallpaper.${ext}`);
    await IOUtils.copy(picker.file.path, target);
    // The time makes a new picture show even when the name stays the same.
    Services.prefs.setStringPref(WALLPAPER_PREF, `${PathUtils.toFileURI(target)}?v=${Date.now()}`);
  }

  async #removeWallpaper() {
    await this.#forgetWallpaperFiles();
    Services.prefs.clearUserPref(WALLPAPER_PREF);
  }

  async #forgetWallpaperFiles() {
    for (const child of await IOUtils.getChildren(PathUtils.profileDir)) {
      if (PathUtils.filename(child).startsWith("core-library-wallpaper.")) {
        await IOUtils.remove(child).catch(() => {});
      }
    }
  }

  /** The pills: History first, as in the design, then the rest. */
  get #pillSections() {
    const sections = this.#railSections;
    return [
      ...sections.filter(Section => Section.id == "history"),
      ...sections.filter(Section => Section.id != "history"),
    ];
  }

  #renderPill(Section, look) {
    const hidden = this.#hiddenTabs.has(Section.id);
    return html`
      <button
        class="my-library-pill"
        data-section=${Section.id}
        title=${look == "glass" ? CORE_HERO[Section.id][0] : nothing}
        ?active=${this.activeTab === Section.id}
        ?hidden-tab=${hidden}
        @contextmenu=${event => this.#openTabMenu(event, Section)}
        @click=${() => {
          if (this.customizing) {
            this.#toggleTabHidden(Section.id);
          } else {
            this.activeTab = Section.id;
          }
        }}
      >
        <span class="my-library-pill-icon"></span>
        <span
          class="my-library-pill-label"
          data-l10n-id=${Section.tabLabel ?? Section.label}
        ></span>
        ${this.customizing
          ? html`<span class="my-library-pill-toggle" ?restore=${hidden}></span>`
          : nothing}
      </button>
    `;
  }

  /** Tabs on top: the MYRA Library window. */
  #renderMyraLibrary() {
    const [title, line] = CORE_HERO[this.activeTab] ?? CORE_HERO.history;
    const wallpaper = Services.prefs.getStringPref(WALLPAPER_PREF, "");
    const saved = Services.prefs.getStringPref(LOOK_PREF, "");
    const look = LOOKS.includes(saved) ? saved : nothing;
    return html`
      <link
        rel="stylesheet"
        href="chrome://browser/content/zen-styles/zen-library.css"
      />
      <hbox
        id="zen-library-panel"
        class="my-library"
        look=${look}
        ?has-wallpaper=${!!wallpaper}
        style=${wallpaper ? `--my-wallpaper: url("${wallpaper.replace(/"/g, "%22")}")` : ""}
      >
        <vbox id="my-library-hero">
          <h1 class="my-library-title" style=${`--my-title-len: ${title.length}`}>${title}</h1>
          <p class="my-library-line">${line}</p>
          <hbox class="my-library-wallpaper-bar">
            <button
              class="my-library-wallpaper-button"
              @click=${() => this.#pickWallpaper().catch(console.error)}
            >
              <span class="my-library-wallpaper-icon"></span>
              ${wallpaper ? "Change wallpaper" : "Add wallpaper"}
            </button>
            ${wallpaper
              ? html`<button
                  class="my-library-wallpaper-remove"
                  title="Remove the wallpaper"
                  @click=${() => this.#removeWallpaper().catch(console.error)}
                ></button>`
              : nothing}
          </hbox>
        </vbox>
        <vbox id="my-library-main">
          <hbox class="my-library-corner">
            <button
              class="my-library-corner-button my-library-close"
              title="Close"
              @click=${() => ZenLibrary.animateProgress(0)}
            ></button>
          </hbox>
          <div class="my-library-search-room"></div>
          <hbox class="my-library-pills" ?customizing=${this.customizing}>
            <span class="my-library-pill-glider"></span>
            ${this.#pillSections.map(Section => this.#renderPill(Section, look))}
          </hbox>
          <vbox id="zen-library-content">
            ${this.#contentMounted
              ? repeat(
                  [...this.#mounted],
                  id => id,
                  id =>
                    // 9.04 recording (design B): one row per space.
                    (id == "spaces"
                      ? lazy.ZenLibrarySpacesListSection
                      : this.zenLibrarySections[id]
                    ).render(this)
                )
              : nothing}
          </vbox>
        </vbox>
      </hbox>
    `;
  }

  render() {
    if (this.#topTabs) {
      return this.#renderMyraLibrary();
    }
    return html`
      <link
        rel="stylesheet"
        href="chrome://browser/content/zen-styles/zen-library.css"
      />
      <hbox id="zen-library-panel">
        <vbox id="zen-library-side">
          <vbox id="zen-library-header"></vbox>
          <vbox id="zen-library-sidebar-tabs">
            ${this.#railSections.map(
              Section => html`
                <vbox
                  class="zen-library-tab"
                  ?active=${this.activeTab === Section.id}
                  ?hidden-tab=${this.#hiddenTabs.has(Section.id)}
                  data-section=${Section.id}
                  @contextmenu=${event => this.#openTabMenu(event, Section)}
                  @click=${event => {
                    if (this.customizing) {
                      return;
                    }
                    if (this.activeTab !== Section.id) {
                      this.activeTab = Section.id;
                      const previousTab =
                        event.currentTarget.parentNode.querySelector(
                          `.zen-library-tab[animate="true"]`
                        );
                      if (previousTab) {
                        previousTab.removeAttribute("animate");
                      }
                      event.currentTarget.setAttribute("animate", "true");
                    }
                  }}
                >
                  <div class="zen-library-tab-icon">
                    <div class="zen-library-tab-icon-image"></div>
                  </div>
                  <label
                    data-l10n-id=${Section.tabLabel ?? Section.label}
                  ></label>
                  ${
                    this.customizing
                      ? html`
                          <button
                            class="zen-library-tab-toggle no-squircles"
                            data-l10n-id=${
                              this.#hiddenTabs.has(Section.id)
                                ? "library-tab-restore-button"
                                : "library-tab-remove-button"
                            }
                            @click=${event => {
                              event.stopPropagation();
                              this.#toggleTabHidden(Section.id);
                            }}
                          >
                            <img
                              src=${
                                this.#hiddenTabs.has(Section.id)
                                  ? "chrome://browser/skin/zen-icons/plus.svg"
                                  : "chrome://browser/skin/zen-icons/close.svg"
                              }
                              alt=""
                            />
                          </button>
                        `
                      : nothing
                  }
                </vbox>
              `
            )}
          </vbox>
          <toolbar
            id="zen-library-footer"
            class="chromeclass-location"
            mode="icons"
            fullscreentoolbar="true"
          ></toolbar>
        </vbox>
        <vbox id="zen-library-content">
          ${
            this.#contentMounted
              ? repeat(
                  [...this.#mounted],
                  id => id,
                  id => this.zenLibrarySections[id].render(this)
                )
              : nothing
          }
        </vbox>
      </hbox>
    `;
  }
}

customElements.define("zen-library", ZenLibrary);
