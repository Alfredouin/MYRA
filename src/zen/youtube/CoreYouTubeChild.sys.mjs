/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * YouTube Enhanced, the part inside YouTube pages: adds the look
 * as a stylesheet of the page's own (after YouTube's, so it can win, and
 * untouched by the page's security rules) and keeps YouTube in the dark (or,
 * for a light canvas, light) mode the look is drawn for.
 */

const KEY = "CoreYouTube:settings";
const ATTRS = ["ba-yt", "ba-yt-design", "ba-yt-slim", "ba-yt-spotlight", "ba-yt-noshorts", "ba-yt-nopreview"];

export class CoreYouTubeChild extends JSWindowActorChild {
  #sheet = null; // the data: address of the stylesheet in use
  #themeSheet = null; // its space's sidebar colours, when matching the sidebar
  #theme = null;
  #asked = false;
  #observer = null;
  #holding = false;
  #wasDark = null;
  #dark = true;

  #onSettings = event => {
    if (event.changedKeys.includes(KEY)) {
      this.#apply();
    }
  };

  actorCreated() {
    Services.cpmm.sharedData.addEventListener("change", this.#onSettings);
  }

  get config() {
    return Services.cpmm.sharedData.get(KEY) ?? { on: false };
  }

  handleEvent(event) {
    if (event.target !== this.document && event.type != "pageshow") {
      return;
    }
    this.#apply();
  }

  get #utils() {
    return this.contentWindow?.windowUtils;
  }

  #apply() {
    const doc = this.document;
    const root = doc?.documentElement;
    if (!root) {
      return;
    }
    const cfg = this.config;
    if (!cfg.on) {
      this.#remove();
      return;
    }
    // The look: one stylesheet, swapped when the settings change.
    const uri = "data:text/css;charset=utf-8," + encodeURIComponent(cfg.css);
    if (uri != this.#sheet) {
      try {
        if (this.#sheet) {
          this.#utils.removeSheetUsingURIString(this.#sheet, this.#utils.AUTHOR_SHEET);
        }
        this.#utils.loadSheetUsingURIString(uri, this.#utils.AUTHOR_SHEET);
        this.#sheet = uri;
      } catch (e) {
        console.error("YouTube Enhanced", e);
      }
    }
    for (const name of ATTRS) {
      root.toggleAttribute(name, !!cfg.attrs[name]);
    }
    this.#dark = cfg.dark;
    if (cfg.match) {
      if (!this.#asked) {
        this.#asked = true;
        this.sendQuery("CoreYouTube:theme?")
          .then(theme => this.#applyTheme(theme))
          .catch(() => {});
      }
      if (this.#theme) {
        this.#dark = this.#theme.dark;
      }
      this.#loadThemeSheet(this.#theme?.vars ?? null);
    } else {
      this.#theme = null;
      this.#asked = false;
      this.#loadThemeSheet(null);
    }
    if (!this.#observer) {
      // YouTube switches its own dark mode back; keep it on ours.
      this.#observer = new this.contentWindow.MutationObserver(() => {
        if (this.#holding && root.hasAttribute("dark") !== this.#dark) {
          root.toggleAttribute("dark", this.#dark);
        }
      });
      this.#observer.observe(root, { attributes: true, attributeFilter: ["dark"] });
      // YouTube reloads itself if its dark mode changes while it starts up,
      // so hold it only once its first page is ready.
      const hold = () => {
        if (this.#holding || !this.#observer) {
          return;
        }
        this.#wasDark = root.hasAttribute("dark");
        this.#holding = true;
        root.toggleAttribute("dark", this.#dark);
      };
      if (doc.readyState == "complete" && doc.querySelector("ytd-app")) {
        hold();
      } else {
        doc.addEventListener("yt-navigate-finish", hold, { once: true });
      }
    } else if (this.#holding && root.hasAttribute("dark") !== this.#dark) {
      root.toggleAttribute("dark", this.#dark);
    }
  }

  receiveMessage(message) {
    if (message.name == "CoreYouTube:theme") {
      this.#applyTheme(message.data);
    }
  }

  /** Its space's sidebar colours arrived (or changed). */
  #applyTheme(theme) {
    if (!this.config.match || !this.document?.documentElement) {
      return;
    }
    this.#theme = theme ?? null;
    this.#apply();
  }

  /** The small stylesheet of colours, after the look so it wins. */
  #loadThemeSheet(vars) {
    // One step stronger than the look's own colours, whichever loads last.
    vars = vars?.replaceAll("html:not(#ba-a):not(#ba-b)", "html:not(#ba-a):not(#ba-b):not(#ba-c)");
    const uri = vars ? "data:text/css;charset=utf-8," + encodeURIComponent(vars) : null;
    if (uri == this.#themeSheet) {
      return;
    }
    try {
      if (this.#themeSheet) {
        this.#utils.removeSheetUsingURIString(this.#themeSheet, this.#utils.AUTHOR_SHEET);
      }
      if (uri) {
        this.#utils.loadSheetUsingURIString(uri, this.#utils.AUTHOR_SHEET);
      }
      this.#themeSheet = uri;
    } catch (e) {
      console.error("YouTube Enhanced: colours", e);
    }
  }

  #remove() {
    this.#loadThemeSheet(null);
    this.#theme = null;
    this.#asked = false;
    const root = this.document?.documentElement;
    if (this.#sheet) {
      try {
        this.#utils.removeSheetUsingURIString(this.#sheet, this.#utils.AUTHOR_SHEET);
      } catch (e) {}
      this.#sheet = null;
    }
    this.#observer?.disconnect();
    this.#observer = null;
    if (root) {
      for (const name of ATTRS) {
        root.removeAttribute(name);
      }
      if (this.#holding && this.#wasDark !== null) {
        root.toggleAttribute("dark", this.#wasDark);
      }
    }
    this.#holding = false;
  }

  didDestroy() {
    Services.cpmm.sharedData.removeEventListener("change", this.#onSettings);
    this.#observer?.disconnect();
    this.#observer = null;
  }
}

/**
 * The tone, the part inside YouTube pages (and players
 * embedded elsewhere): one small stylesheet with the colour, swapped when
 * the colour changes.
 */
const ACCENT_KEY = "CoreYouTubeAccent:settings";

export class CoreYouTubeAccentChild extends JSWindowActorChild {
  #sheet = null;

  #onSettings = event => {
    if (event.changedKeys.includes(ACCENT_KEY)) {
      this.#apply();
    }
  };

  actorCreated() {
    Services.cpmm.sharedData.addEventListener("change", this.#onSettings);
  }

  handleEvent(event) {
    if (event.target !== this.document && event.type != "pageshow") {
      return;
    }
    this.#apply();
  }

  #apply() {
    const utils = this.contentWindow?.windowUtils;
    if (!utils || !this.document?.documentElement) {
      return;
    }
    const cfg = Services.cpmm.sharedData.get(ACCENT_KEY) ?? { on: false };
    const uri = cfg.on ? "data:text/css;charset=utf-8," + encodeURIComponent(cfg.css) : null;
    if (uri == this.#sheet) {
      return;
    }
    try {
      if (this.#sheet) {
        utils.removeSheetUsingURIString(this.#sheet, utils.AUTHOR_SHEET);
      }
      if (uri) {
        utils.loadSheetUsingURIString(uri, utils.AUTHOR_SHEET);
      }
      this.#sheet = uri;
    } catch (e) {
      console.error("YouTube Enhanced: tone", e);
    }
  }

  didDestroy() {
    Services.cpmm.sharedData.removeEventListener("change", this.#onSettings);
  }
}
