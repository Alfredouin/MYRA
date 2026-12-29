/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Shield in web pages: hides ad elements and runs scriptlets
 * (uBlock Origin / Brave) inside the page before the page's own scripts,
 * the way extensions' "MAIN world" scripts run: precompiled, so the page's
 * Content Security Policy cannot block them.
 */

const PREFIX = "CoreShield:";
const LIBRARY_KEY = PREFIX + "library";
const CLASS_ID_BATCH_MS = 250;

/** Per page process: the scriptlet library, compiled once, ahead of time. */
export const CoreShieldProcess = {
  source: null,
  script: null,
  compiling: null,

  warmUp() {
    this.ensure();
    Services.cpmm.sharedData.addEventListener("change", event => {
      if (event.changedKeys.includes(LIBRARY_KEY)) {
        this.ensure();
      }
    });
  },

  /** @returns {Promise<PrecompiledScript|null>} */
  ensure() {
    const source = Services.cpmm.sharedData.get(LIBRARY_KEY);
    if (!source) {
      return Promise.resolve(null);
    }
    if (source === this.source && this.compiling) {
      return this.compiling;
    }
    this.source = source;
    this.script = null;
    this.compiling = ChromeUtils.compileScript(
      `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`,
      { hasReturnValue: true, filename: "<anonymous code>" }
    ).then(
      script => {
        if (this.source === source) {
          this.script = script;
        }
        return script;
      },
      e => {
        console.error("Shield: scriptlets", e);
        return null;
      }
    );
    return this.compiling;
  },
};

function pageKey(url) {
  return PREFIX + url.replace(/#.*$/, "");
}

export class CoreShieldChild extends JSWindowActorChild {
  #data = null;
  #seenClasses = new Set();
  #seenIds = new Set();
  #pendingClasses = new Set();
  #pendingIds = new Set();
  #timer = null;
  #observer = null;

  handleEvent(event) {
    if (event.target !== this.document) {
      return;
    }
    if (event.type == "DOMDocElementInserted") {
      this.#start();
    } else if (event.type == "DOMContentLoaded") {
      this.#watchClassesAndIds();
    }
  }

  didDestroy() {
    this.#observer?.disconnect();
    // The timer lives on the page window, which may already be gone here.
    try {
      this.contentWindow?.clearTimeout(this.#timer);
    } catch (e) {}
    this.#timer = null;
  }

  async #start() {
    const url = this.document.documentURI;
    if (!/^https?:/.test(url)) {
      return;
    }
    let data = Services.cpmm.sharedData.get(pageKey(url));
    if (!data) {
      // Not prepared in time (rare): ask, and apply as soon as it arrives.
      data = await this.sendQuery("cosmetic", { url }).catch(() => null);
    }
    if (!data || !this.contentWindow) {
      return;
    }
    this.#data = data;
    this.#runScriptlets(data.calls);
    this.#hide(data.hide);
    this.#watchYouTubeWall(url);
  }

  /** YouTube's ad-blocker wall: tell Shield once per page. */
  #watchYouTubeWall(url) {
    if (!/^https:\/\/(www\.|m\.|music\.)?youtube\.com\//.test(url)) {
      return;
    }
    const win = this.contentWindow;
    let told = false;
    const check = () => {
      if (told || !this.document?.body) {
        return;
      }
      if (
        this.document.querySelector("ytd-enforcement-message-view-model") ||
        /Ad blockers violate YouTube|ad blockers are not allowed on YouTube/i.test(
          this.document.querySelector("#error-screen, .ytp-error, yt-playability-error-supported-renderers")?.textContent ?? ""
        )
      ) {
        told = true;
        this.sendAsyncMessage("youtubeWall", {});
      }
    };
    try {
      const timer = win.setInterval(check, 2000);
      win.addEventListener("pagehide", () => win.clearInterval(timer), { once: true });
    } catch (e) {}
  }

  #runScriptlets(calls) {
    if (!calls?.length) {
      return;
    }
    const run = script => {
      const win = this.contentWindow;
      if (!script || !win) {
        return;
      }
      try {
        const runner = script.executeInGlobal(win, { reportExceptions: false });
        runner(Cu.cloneInto(calls, win));
      } catch (e) {}
    };
    const ready = CoreShieldProcess.script;
    if (ready && CoreShieldProcess.source === Services.cpmm.sharedData.get(LIBRARY_KEY)) {
      run(ready);
    } else {
      CoreShieldProcess.ensure().then(run);
    }
  }

  #hide(selectors) {
    if (!selectors?.length || !this.contentWindow) {
      return;
    }
    // One rule per selector: a selector this engine does not understand
    // only drops its own rule, never the others.
    const css = selectors.map(sel => `${sel} { display: none !important; }`);
    try {
      this.contentWindow.windowUtils.loadSheetUsingURIString(
        `data:text/css;charset=utf-8,${encodeURIComponent(css.join("\n"))}`,
        Ci.nsIDOMWindowUtils.USER_SHEET
      );
    } catch (e) {}
  }

  /* Generic hiding: rules matched by class names and ids on the page. */

  #watchClassesAndIds() {
    if (!this.#data || this.#data.generichide || this.#observer) {
      return;
    }
    const collect = root => {
      if (root.nodeType != 1) {
        return;
      }
      const elements = [root, ...root.querySelectorAll("[class],[id]")];
      for (const el of elements) {
        if (el.id && !this.#seenIds.has(el.id)) {
          this.#seenIds.add(el.id);
          this.#pendingIds.add(el.id);
        }
        for (const name of el.classList ?? []) {
          if (!this.#seenClasses.has(name)) {
            this.#seenClasses.add(name);
            this.#pendingClasses.add(name);
          }
        }
      }
    };
    if (this.document.documentElement) {
      collect(this.document.documentElement);
    }
    this.#flush();
    this.#observer = new this.contentWindow.MutationObserver(mutations => {
      for (const m of mutations) {
        if (m.type == "attributes") {
          collect(m.target);
        } else {
          m.addedNodes.forEach(collect);
        }
      }
      this.#scheduleFlush();
    });
    this.#observer.observe(this.document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "id"],
    });
  }

  #scheduleFlush() {
    if (this.#timer || (!this.#pendingClasses.size && !this.#pendingIds.size)) {
      return;
    }
    this.#timer = this.contentWindow?.setTimeout(() => {
      this.#timer = null;
      this.#flush();
    }, CLASS_ID_BATCH_MS);
  }

  async #flush() {
    if (!this.#pendingClasses.size && !this.#pendingIds.size) {
      return;
    }
    const classes = [...this.#pendingClasses];
    const ids = [...this.#pendingIds];
    this.#pendingClasses.clear();
    this.#pendingIds.clear();
    const selectors = await this.sendQuery("classid", {
      classes,
      ids,
      exceptions: this.#data?.exceptions ?? [],
    }).catch(() => []);
    this.#hide(selectors);
  }
}
