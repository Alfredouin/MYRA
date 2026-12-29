// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

import checkForZenUpdates, {
  createWindowUpdateAnimation,
  playWindowSweepAnimation,
} from "chrome://browser/content/ZenUpdates.mjs";

/**
 * Drives the parts of Zen's per-window startup that have to happen in a fixed
 * order relative to Firefox's own startup.
 */
class ZenStartup {
  #watermarkIgnoreElements = ["zen-toast-container", "zen-browser-background"];
  #hasInitializedLayout = false;
  #initialized = Promise.withResolvers();

  isReady = false;

  /**
   * Resolves once the window has been laid out, the session restored and
   * every startup-ordered Zen feature initialized.
   */
  get promiseInitialized() {
    return this.#initialized.promise;
  }

  init() {
    this.openWatermark();
    this.#zenInitBrowserLayout();
  }

  get #shouldUseWatermark() {
    return (
      Services.prefs.getBoolPref("zen.watermark.enabled", false) &&
      gZenWorkspaces.shouldHaveWorkspaces
    );
  }

  #zenInitBrowserLayout() {
    if (this.#hasInitializedLayout) {
      return;
    }
    this.#hasInitializedLayout = true;
    try {
      const kNavbarItems = ["nav-bar", "PersonalToolbar"];
      const kNewContainerId = "zen-appcontent-navbar-container";
      let newContainer = document.getElementById(kNewContainerId);
      for (let id of kNavbarItems) {
        const node = document.getElementById(id);
        if (!node) {
          console.error("Could not find node with id: " + id);
          continue;
        }
        newContainer.appendChild(node);
      }
      // Fix notification deck
      const deckTemplate =
        document.getElementById("tab-notification-deck-template") ||
        document.getElementById("tab-notification-deck");

      // overlap and interaction issues with vertical tabs
      document.getElementById("browser").prepend(deckTemplate);

      // global notifications (e.g. captive portal) live in this toolbar, keep it
      // out of the sidebar so compact mode doesn't hide them along with it
      document
        .getElementById("browser")
        .prepend(document.getElementById("notifications-toolbar"));

      gZenWorkspaces.init().then(() => {
        gZenUIManager.init();
        this.#checkForWelcomePage();
      });
    } catch (e) {
      console.error("ZenStartup: Error initializing browser layout", e);
    }
    if (gBrowserInit.delayedStartupFinished) {
      this.delayedStartupFinished();
    } else {
      Services.obs.addObserver(this, "browser-delayed-startup-finished");
    }
  }

  observe(aSubject, aTopic) {
    // This nsIObserver method allows us to defer initialization until after
    // this window has finished painting and starting up.
    if (aTopic == "browser-delayed-startup-finished" && aSubject == window) {
      Services.obs.removeObserver(this, "browser-delayed-startup-finished");
      this.delayedStartupFinished();
    }
  }

  delayedStartupFinished() {
    gZenWorkspaces.promiseInitialized.then(async () => {
      await delayedStartupPromise;
      await SessionStore.promiseAllWindowsRestored;
      gZenCompactModeManager.init();
      // Fix for https://github.com/zen-browser/desktop/issues/7605, specially in compact mode
      if (gURLBar.hasAttribute("breakout-extend")) {
        gURLBar.focus();
      }
      // A bit of a hack to make sure the tabs toolbar is updated.
      // Just in case we didn't get the right size.
      gZenUIManager.updateTabsToolbar();
      this.closeWatermark();
      document
        .getElementById("tabbrowser-arrowscrollbox")
        .setAttribute("orient", "vertical");
      this.isReady = true;
      this.#initialized.resolve();

      setTimeout(() => {
        // Wait for the natural PlacesToolbar rebuild before invalidating, so
        // the two async rebuilds don't interleave and duplicate bookmarks.
        // promiseRebuilt() returns undefined when no rebuild is in flight.
        const rebuilt =
          document
            .getElementById("PlacesToolbar")
            ?._placesView?.promiseRebuilt() ?? Promise.resolve();
        rebuilt
          .catch(console.error)
          .then(() => gZenWorkspaces._invalidateBookmarkContainers());
      });
    });
  }

  openWatermark() {
    if (!this.#shouldUseWatermark) {
      document.documentElement.removeAttribute("zen-before-loaded");
      return;
    }
    for (let elem of document.querySelectorAll(
      `#browser > *:not(${this.#watermarkIgnoreElements.map(id => "#" + id).join(", ")}), #urlbar`
    )) {
      elem.style.opacity = 0;
    }
  }

  closeWatermark() {
    document.documentElement.removeAttribute("zen-before-loaded");
    if (this.#shouldUseWatermark) {
      let elementsToIgnore = this.#watermarkIgnoreElements
        .map(id => "#" + id)
        .join(", ");
      gZenUIManager.motion
        .animate(
          "#browser > *:not(" +
            elementsToIgnore +
            "), #urlbar, #tabbrowser-tabbox > *",
          {
            opacity: [0, 1],
          },
          {
            duration: 0.1,
          }
        )
        .then(() => {
          for (let elem of document.querySelectorAll(
            "#browser > *, #urlbar, #tabbrowser-tabbox > *"
          )) {
            elem.style.removeProperty("opacity");
          }
        });
    }
    window.requestAnimationFrame(() => {
      window.dispatchEvent(new window.Event("resize")); // To recalculate the layout
    });
  }

  #playCoreIntro() {
    // The app window itself (the docshell's own tree owner can't hide it).
    const baseWindow = window.docShell.treeOwner
      .QueryInterface(Ci.nsIInterfaceRequestor)
      .getInterface(Ci.nsIAppWindow)
      .QueryInterface(Ci.nsIBaseWindow);
    const home = {
      x: window.screenX,
      y: window.screenY,
      w: window.outerWidth,
      h: window.outerHeight,
    };
    let revealed = false;
    let intro = null;
    // Keep the browser window hidden until the intro hands over. macOS can
    // show it again (while it finishes opening, or when the app comes to
    // the front) while Gecko still thinks it is hidden; the page's own
    // visibility tells the truth, and show-then-hide puts both back in step.
    // Only on those moments (never a loop), and at most once at a time.
    let hiding = false;
    const hide = () => {
      if (revealed || hiding || document.visibilityState != "visible") {
        return;
      }
      hiding = true;
      baseWindow.visibility = true;
      baseWindow.visibility = false;
      intro?.focus();
      setTimeout(() => (hiding = false), 250);
    };
    baseWindow.visibility = false;
    document.addEventListener("visibilitychange", () => setTimeout(hide, 0));
    window.addEventListener("activate", () => setTimeout(hide, 0));
    // A few checks while the window finishes opening.
    for (const ms of [200, 600, 1200, 2500, 4000]) {
      setTimeout(hide, ms);
    }
    // Called by the intro: show this window at `from` (the intro window's
    // spot on screen) and grow it to its own place.
    window.coreRevealFromIntro = from => {
      if (revealed) {
        return;
      }
      revealed = true;
      if (from) {
        window.resizeTo(Math.round(from.w), Math.round(from.h));
        window.moveTo(Math.round(from.x), Math.round(from.y));
      }
      baseWindow.visibility = true;
      window.focus();
      if (!from || window.gReduceMotion) {
        window.resizeTo(home.w, home.h);
        window.moveTo(home.x, home.y);
        return;
      }
      const start = performance.now();
      const DURATION = 520;
      const ease = t => 1 - Math.pow(1 - t, 3);
      const step = now => {
        const t = Math.min(1, (now - start) / DURATION);
        const k = ease(t);
        const lerp = (a, b) => Math.round(a + (b - a) * k);
        window.resizeTo(lerp(from.w, home.w), lerp(from.h, home.h));
        window.moveTo(lerp(from.x, home.x), lerp(from.y, home.y));
        if (t < 1) {
          window.requestAnimationFrame(step);
        }
      };
      window.requestAnimationFrame(step);
    };
    const { width, height } = window.screen;
    intro = window.openDialog(
      "chrome://browser/content/zen-components/core-intro.html",
      "_blank",
      `chrome,dialog=no,titlebar=no,resizable=no,alwaysRaised,left=0,top=0,width=${width},height=${height}`,
      window
    );
    // If the intro window goes away some other way, never leave the browser
    // hidden. (Watched only once the intro has loaded: the new window first
    // holds an empty page, and swapping it out also counts as "unload".)
    intro?.addEventListener(
      "load",
      () => {
        intro.addEventListener("unload", () => setTimeout(() => window.coreRevealFromIntro(null), 50), {
          once: true,
        });
      },
      { once: true }
    );
  }

  #checkForWelcomePage() {
    const kWelcomeScreenSeenPref = "zen.welcome-screen.seen";
    const kWelcomeScreenAlwaysShowPref = "zen.welcome-screen.always-show";
    if (Services.env.get("MOZ_HEADLESS")) {
      Services.prefs.setBoolPref(kWelcomeScreenSeenPref, true);
      return;
    }
    // The welcome wizard resizes and locks the window, which breaks the fullscreen
    // kiosk window. Firefox's ASRouter stays off in kiosk mode too (gh-15976).
    if (BrowserHandler.kiosk) {
      return;
    }
    // the first time the browser starts (a new install), its own
    // intro plays over the whole desktop, like Arc's, instead of Zen's
    // welcome screen. The browser window waits hidden; at the end it
    // appears where the intro's window was and grows to its size.
    if (!Services.prefs.getBoolPref("core.intro.seen", false)) {
      Services.prefs.setBoolPref(kWelcomeScreenSeenPref, true);
      Services.prefs.setStringPref("zen.updates.last-build-id", Services.appinfo.appBuildID);
      Services.prefs.setStringPref("zen.updates.last-version", Services.appinfo.version);
      this.#playCoreIntro();
      return;
    }
    if (
      !Services.prefs.getBoolPref(kWelcomeScreenSeenPref, false) ||
      Services.prefs.getBoolPref(kWelcomeScreenAlwaysShowPref, false)
    ) {
      Services.prefs.setBoolPref(kWelcomeScreenSeenPref, true);
      Services.prefs.setStringPref(
        "zen.updates.last-build-id",
        Services.appinfo.appBuildID
      );
      Services.prefs.setStringPref(
        "zen.updates.last-version",
        Services.appinfo.version
      );
      Services.scriptloader.loadSubScript(
        "chrome://browser/content/zen-components/ZenWelcome.mjs",
        window
      );
    } else {
      this.#createUpdateAnimation();
    }
  }

  async #createUpdateAnimation() {
    checkForZenUpdates();
    return await createWindowUpdateAnimation();
  }

  /**
   * Entry point for privileged modules (e.g. the sync applier) to play the
   * update sweep animation in this window.
   */
  playWindowSweepAnimation() {
    return playWindowSweepAnimation();
  }
}

window.gZenStartup = new ZenStartup();

window.addEventListener(
  "MozBeforeInitialXULLayout",
  () => {
    gZenStartup.init();
  },
  { once: true }
);
