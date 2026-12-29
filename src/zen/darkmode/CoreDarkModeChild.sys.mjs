/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Dark Mode, inside web pages: runs the Dark Reader engine (darkreader/) on
 * a page, the way a browser add-on would. The engine lives in a sandbox of
 * its own, so the page can neither see nor break it. Pages that are dark by
 * themselves are left alone.
 */

const KEY = "CoreDarkMode:settings";
const ENGINE = "chrome://browser/content/zen-components/darkreader/darkreader.js";

// What the engine asks for from outside the page. Style sheets come from the
// browser, which has them loaded already; pictures only from sites that share them.
const PLUGINS = `window.DarkReader = {
  Plugins: {
    runInPage,
    async fetch({ url, responseType }) {
      if (responseType == "text") {
        const css = styleSheetText(url);
        if (css === null) {
          throw new Error("Style sheet not loaded: " + url);
        }
        return css;
      }
      const response = await fetch(url, { cache: "force-cache", credentials: "omit" });
      if (!response.ok) {
        throw new Error("Could not load " + url);
      }
      const blob = await response.blob();
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    },
  },
};`;

let engineScript = null;

function rgb(value) {
  const m = value.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/);
  return m && { light: (Math.max(+m[1], +m[2], +m[3]) + Math.min(+m[1], +m[2], +m[3])) / 510, alpha: +(m[4] ?? 1) };
}

export class CoreDarkModeChild extends JSWindowActorChild {
  #sandbox = null;
  #engine = null;
  #on = false;
  #run = 0;
  // Style sheets of ours on this page, by name.
  #sheets = new Map();

  #onSettings = event => {
    if (event.changedKeys.includes(KEY)) {
      this.#update();
    }
  };

  actorCreated() {
    Services.cpmm.sharedData.addEventListener("change", this.#onSettings);
  }

  didDestroy() {
    Services.cpmm.sharedData.removeEventListener("change", this.#onSettings);
    this.#run++;
    if (this.#sandbox) {
      Cu.nukeSandbox(this.#sandbox);
      this.#sandbox = this.#engine = null;
    }
  }

  get settings() {
    return Services.cpmm.sharedData.get(KEY);
  }

  handleEvent(event) {
    if (event.target === this.document) {
      this.#update({ early: true });
    }
  }

  /** Can this page be darkened at all? Which sites are is up to CoreDarkModeParent. */
  #possible() {
    const doc = this.document;
    if (!this.settings?.enabled || !this.contentWindow || !doc?.documentElement || doc.contentType != "text/html") {
      return false;
    }
    const isFrame = this.browsingContext.parent;
    if (!/^https?:/.test(doc.documentURI) && !(isFrame && /^about:(blank|srcdoc)/.test(doc.documentURI))) {
      return false;
    }
    // YouTube Enhanced draws YouTube in its own colours.
    const host = doc.location?.hostname?.replace(/^www\./, "");
    return !((host == "youtube.com" || host == "m.youtube.com") && Services.cpmm.sharedData.get("CoreYouTube:settings")?.on);
  }

  /** Turns the page dark, updates its look or turns it back, as the settings say. */
  async #update({ early = false } = {}) {
    const run = ++this.#run;
    if (!this.#possible()) {
      this.#stop();
      return;
    }
    const s = this.settings;
    if (early && this.#isListedOn(s)) {
      // No white flash while the engine starts.
      this.#sheet("early", `:where(html, body) { background-color: ${s.theme.darkSchemeBackgroundColor} !important; }`);
    }
    const [fix, script] = await Promise.all([
      this.sendQuery("Fix"),
      (engineScript ??= ChromeUtils.compileScript(ENGINE)),
    ]);
    if (run != this.#run) {
      return;
    }
    if (!fix || (!early && s.leaveDark && !this.#on && this.#looksDark())) {
      this.#stop();
      return;
    }
    if (!this.#engine) {
      this.#start(script);
    }
    this.#engine.enable(Cu.cloneInto(s.theme, this.#sandbox), Cu.cloneInto(fix, this.#sandbox));
    this.#on = true;
    this.#sheet("dim", s.dimImages ? `:where(img) { filter: brightness(${100 - s.dimImages}%); }` : "");
    if (this.document.head) {
      this.#sheet("early", "");
    }
    if (s.leaveDark) {
      this.#checkWhileLoading(run);
    }
  }

  #stop() {
    this.#sheet("early", "");
    this.#sheet("dim", "");
    if (this.#on) {
      this.#on = false;
      this.#engine.disable();
    }
  }

  /** The top page's own guess, before the browser answers. */
  #isListedOn({ where, sites }) {
    if (this.browsingContext.parent) {
      return false;
    }
    const host = this.document.location.hostname.replace(/^www\./, "");
    const listed = sites.some(site => host == site || host.endsWith("." + site));
    return where == "every" ? !listed : listed;
  }

  #start(script) {
    const win = this.contentWindow;
    const sandbox = Cu.Sandbox([win], {
      sandboxPrototype: win,
      sameZoneAs: win,
      wantGlobalProperties: ["fetch"],
      sandboxName: "MYRA Dark Mode",
    });
    // The engine watches scripts that change style sheets from inside the page.
    const runInPage = code => {
      Cu.evalInSandbox(code, Cu.Sandbox(win, { sandboxPrototype: win, sameZoneAs: win, wantXrays: false }));
    };
    Cu.exportFunction(runInPage, sandbox, { defineAs: "runInPage" });
    Cu.exportFunction(url => this.#styleSheetText(url), sandbox, { defineAs: "styleSheetText" });
    Cu.evalInSandbox(PLUGINS, sandbox);
    script.executeInGlobal(sandbox);
    this.#sandbox = sandbox;
    this.#engine = Cu.waiveXrays(sandbox.DarkReader);
  }

  #styleSheetText(url) {
    const sheets = InspectorUtils.getAllStyleSheets(this.document, true);
    for (const sheet of sheets) {
      let rules;
      try {
        rules = [...sheet.cssRules];
      } catch (e) {
        continue; // Still loading.
      }
      if (sheet.href == url) {
        return rules.map(rule => rule.cssText).join("\n");
      }
      // Sheets it imports are looked through as well (they join the list).
      sheets.push(...rules.map(rule => rule.styleSheet).filter(Boolean));
    }
    return null;
  }

  /** Adds, replaces or ("") removes one of our sheets. */
  #sheet(name, css) {
    const utils = this.contentWindow?.windowUtils;
    if (!utils) {
      return;
    }
    const url = css && "data:text/css;charset=utf-8," + encodeURIComponent(css);
    const old = this.#sheets.get(name) ?? "";
    if (url == old) {
      return;
    }
    if (old) {
      utils.removeSheetUsingURIString(old, utils.AUTHOR_SHEET);
      this.#sheets.delete(name);
    }
    if (url) {
      utils.loadSheetUsingURIString(url, utils.AUTHOR_SHEET);
      this.#sheets.set(name, url);
    }
  }

  // ---- Is the page dark by itself? ----------------------------------------

  /** A page shows its own colours only once it has loaded. */
  #checkWhileLoading(run) {
    const { document: doc, contentWindow: win } = this;
    const check = () => {
      if (run == this.#run && this.#on && this.#looksDark()) {
        this.#stop();
      }
    };
    const ready = () => {
      if (run != this.#run) {
        return;
      }
      this.#sheet("early", "");
      check();
      win.setTimeout(check, 900);
    };
    if (doc.readyState == "loading") {
      doc.addEventListener("DOMContentLoaded", ready, { once: true, mozSystemGroup: true });
    }
    if (doc.readyState != "complete") {
      win.addEventListener("load", () => win.setTimeout(check, 300), { once: true, mozSystemGroup: true });
    }
  }

  /** Looks behind a few points of the page, with the engine's colours off for a moment. */
  #looksDark() {
    const { document: doc, contentWindow: win } = this;
    const { innerWidth: width, innerHeight: height } = win;
    if (!doc.body || !width || !height) {
      return false;
    }
    const ours = [...doc.querySelectorAll("style.darkreader")].filter(style => !style.disabled);
    this.#sheet("still", "*, ::before, ::after { transition: none !important; }");
    ours.forEach(style => (style.disabled = true));
    try {
      const behind = el => {
        for (; el; el = el.parentElement) {
          const color = rgb(win.getComputedStyle(el).backgroundColor);
          if (color?.alpha >= 0.5) {
            return color.light < 0.38;
          }
        }
        const scheme = win.getComputedStyle(doc.documentElement).colorScheme;
        return scheme.includes("dark") && (!scheme.includes("light") || win.matchMedia("(prefers-color-scheme: dark)").matches);
      };
      const points = [[0.5, 0.5], [0.3, 0.22], [0.7, 0.22], [0.5, 0.82], [0.12, 0.6], [0.88, 0.6]];
      return points.filter(([x, y]) => behind(doc.elementFromPoint(width * x, height * y))).length > points.length / 2;
    } finally {
      ours.forEach(style => (style.disabled = false));
      // Settle the colours before animations may run again.
      win.getComputedStyle(doc.body).backgroundColor;
      this.#sheet("still", "");
    }
  }
}
