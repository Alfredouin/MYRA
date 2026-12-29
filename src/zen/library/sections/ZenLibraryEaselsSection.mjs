/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { html, repeat } from "chrome://global/content/vendor/lit.all.mjs";
import { ZenLibrarySearchSection } from "moz-src:///zen/library/sections/ZenLibrarySearchSection.mjs";

const EASEL_URL = "chrome://browser/content/zen-components/core-easel.html";
const TOPIC = "core-easels-changed";

const easelsDir = () => PathUtils.join(PathUtils.profileDir, "core-easels");
const WIDTH_PREF = "core.library.easels-width";
const MIN_WIDTH = 418;
const MAX_WIDTH = 900;
const fileName = title => `${(title || "Untitled Easel").replace(/[\\/:*?"<>|]/g, "-").trim() || "Untitled Easel"}`;

/** every Easel, as a grid of thumbnails (like Arc's Library). */
export class ZenLibraryEaselsSection extends ZenLibrarySearchSection {
  static id = "easels";
  static label = "library-easels-section-title";

  static render(library) {
    return html`
      <zen-library-easels-section
        class="zen-library-section"
        data-section="easels"
        .library=${library}
      ></zen-library-easels-section>
    `;
  }

  #easels = [];
  #observer = { observe: () => this.#load() };
  #menu = null;
  #menuEasel = null;
  #selected = new Set();

  connectedCallback() {
    super.connectedCallback();
    Services.obs.addObserver(this.#observer, TOPIC);
    this.#load();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    Services.obs.removeObserver(this.#observer, TOPIC);
    this.#menu?.remove();
    this.#menu = null;
  }

  onShown() {
    super.onShown?.();
    this.#applyWidth(Services.prefs.getIntPref(WIDTH_PREF, MIN_WIDTH));
  }

  onHidden() {
    this.library?.style.removeProperty("--zen-library-content-width");
  }

  /** The panel's width, from its right edge (left edge when on the right). */
  #applyWidth(width) {
    width = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(width)));
    this.library?.style.setProperty("--zen-library-content-width", `${width}px`);
    return width;
  }

  #startResize(event) {
    if (event.button != 0) {
      return;
    }
    event.preventDefault();
    const library = this.library;
    const onRight = library.getBoundingClientRect().left > window.innerWidth / 2;
    const startX = event.clientX;
    const startWidth = library.getBoundingClientRect().width;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    library.style.transition = "none";
    library.setAttribute("sizing", "true");
    document.documentElement.style.cursor = "ew-resize";
    let width = startWidth;
    const move = e => {
      const dx = e.clientX - startX;
      width = this.#applyWidth(startWidth + (onRight ? -dx : dx));
      // The page beside the Library moves with its edge.
      library.openProgress = library.openProgress;
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      library.style.transition = "";
      library.removeAttribute("sizing");
      document.documentElement.style.cursor = "";
      Services.prefs.setIntPref(WIDTH_PREF, width);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  }

  get searchPlaceholderL10nId() {
    return "library-easels-search-placeholder";
  }

  onSearchChanged() {
    this.requestUpdate();
  }

  async #load() {
    const easels = [];
    try {
      if (await IOUtils.exists(easelsDir())) {
        for (const path of await IOUtils.getChildren(easelsDir())) {
          if (!path.endsWith(".json")) {
            continue;
          }
          try {
            const doc = await IOUtils.readJSON(path);
            easels.push({
              id: doc.id,
              title: doc.title || "",
              edited: doc.edited ?? doc.created ?? 0,
              thumbnail: doc.thumbnail || "",
            });
          } catch (e) {}
        }
      }
    } catch (e) {
      console.error("Easels:", e);
    }
    easels.sort((a, b) => b.edited - a.edited);
    this.#easels = easels;
    this.requestUpdate();
  }

  #open(easel) {
    const url = `${EASEL_URL}?id=${easel.id}`;
    const open = gBrowser.tabs.find(t => t.linkedBrowser.currentURI.spec == url);
    gBrowser.selectedTab = open ?? gBrowser.addTrustedTab(url);
  }

  #new() {
    document.getElementById("cmd_coreNewEasel").doCommand();
  }

  async #delete(easel) {
    await IOUtils.remove(PathUtils.join(easelsDir(), `${easel.id}.json`), {
      ignoreAbsent: true,
    });
    const url = `${EASEL_URL}?id=${easel.id}`;
    for (const tab of gBrowser.tabs.filter(t => t.linkedBrowser.currentURI.spec == url)) {
      gBrowser.removeTab(tab);
    }
    Services.obs.notifyObservers(null, TOPIC, easel.id);
  }

  async #pick(mode, title, defaultName, filterName = "Easel", filter = "*.json") {
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext, title, mode);
    if (defaultName) {
      fp.defaultString = defaultName;
      fp.appendFilter(filterName, filter);
    }
    const result = await new Promise(resolve => fp.open(resolve));
    return result == Ci.nsIFilePicker.returnCancel ? null : fp.file?.path;
  }

  async #readEasel(easel) {
    const doc = await IOUtils.readJSON(PathUtils.join(easelsDir(), `${easel.id}.json`));
    // The thumbnail is ours; the export is the Easel itself (Arc's easel.json).
    delete doc.thumbnail;
    return doc;
  }

  /** One Easel: a file. Several: a folder with one file each. */
  async #export(easels) {
    if (!easels.length) {
      return;
    }
    try {
      if (easels.length == 1) {
        const path = await this.#pick(Ci.nsIFilePicker.modeSave, "Export Easel", `${fileName(easels[0].title)}.json`);
        if (path) {
          await IOUtils.writeJSON(path, await this.#readEasel(easels[0]));
        }
        return;
      }
      const dir = await this.#pick(Ci.nsIFilePicker.modeGetFolder, `Export ${easels.length} Easels`);
      if (!dir) {
        return;
      }
      const used = new Set();
      for (const easel of easels) {
        let name = fileName(easel.title);
        for (let i = 2; used.has(name); i++) {
          name = `${fileName(easel.title)} ${i}`;
        }
        used.add(name);
        await IOUtils.writeJSON(PathUtils.join(dir, `${name}.json`), await this.#readEasel(easel));
      }
    } catch (e) {
      console.error("Easels: export", e);
    }
  }

  /** One Easel: a PDF. Several: a folder with one PDF each. */
  async #exportPDF(easels) {
    if (!easels.length) {
      return;
    }
    try {
      const targets = [];
      if (easels.length == 1) {
        const path = await this.#pick(Ci.nsIFilePicker.modeSave, "Export as PDF", `${fileName(easels[0].title)}.pdf`, "PDF", "*.pdf");
        if (path) {
          targets.push([easels[0], path]);
        }
      } else {
        const dir = await this.#pick(Ci.nsIFilePicker.modeGetFolder, `Export ${easels.length} Easels as PDF`);
        if (dir) {
          const used = new Set();
          for (const easel of easels) {
            let name = fileName(easel.title);
            for (let i = 2; used.has(name); i++) {
              name = `${fileName(easel.title)} ${i}`;
            }
            used.add(name);
            targets.push([easel, PathUtils.join(dir, `${name}.pdf`)]);
          }
        }
      }
      await this.savePDFs(targets.map(([easel, path]) => [easel.id, path]));
    } catch (e) {
      console.error("Easels: PDF export", e);
    }
  }

  /** Writes each [Easel id, PDF path] (also used by tests). */
  async savePDFs(pairs) {
    for (const [id, path] of pairs) {
      await this.#withEaselPage(id, page => page.savePDF(path));
    }
  }

  /**
   * Opens an Easel out of sight, lets `use` work with it, then closes it.
   * A page of its own (not a frame of this window): only those can print.
   */
  async #withEaselPage(id, use) {
    const browser = document.createXULElement("browser");
    browser.setAttribute("type", "content");
    browser.setAttribute("disableglobalhistory", "true");
    browser.setAttribute("nodefaultsrc", "true");
    browser.setAttribute("aria-hidden", "true");
    browser.style.cssText =
      "position:fixed;left:-20000px;top:0;width:1200px;height:800px;pointer-events:none;visibility:hidden";
    document.documentElement.append(browser);
    try {
      browser.loadURI(Services.io.newURI(`${EASEL_URL}?id=${id}&quiet=1`), {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
      const started = Date.now();
      while (!browser.contentWindow?.coreEasel) {
        if (Date.now() - started > 15000) {
          throw new Error("Easel did not open");
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      return await use(browser.contentWindow.coreEasel);
    } finally {
      browser.remove();
    }
  }

  /**
   * Easel files back in: one, several, or every file of an exported folder
   * (⌘A in the picker). Each comes back as its own Easel; one that is still
   * here keeps it and comes back as a copy. Its picture in the grid is drawn
   * straight away (exports leave it out).
   */
  async #import() {
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext, "Import Easels", Ci.nsIFilePicker.modeOpenMultiple);
    fp.appendFilter("Easels (files and PDFs)", "*.json; *.pdf");
    const result = await new Promise(resolve => fp.open(resolve));
    if (result == Ci.nsIFilePicker.returnCancel) {
      return;
    }
    const paths = [];
    for (const file of fp.files) {
      paths.push(file.QueryInterface(Ci.nsIFile).path);
    }
    await this.importFiles(paths);
  }

  /** Brings these Easel files in (also used by tests). */
  async importFiles(paths) {
    const imported = [];
    const failed = [];
    await IOUtils.makeDirectory(easelsDir(), { ignoreExisting: true });
    for (const path of paths) {
      try {
        const doc = await this.#readEaselFile(path);
        if (!doc || typeof doc != "object" || !Array.isArray(doc.objects)) {
          throw new Error("not an Easel");
        }
        let id = typeof doc.id == "string" && /^[0-9a-f-]{8,64}$/i.test(doc.id) ? doc.id : null;
        if (!id || (await IOUtils.exists(PathUtils.join(easelsDir(), `${id}.json`)))) {
          id = Services.uuid.generateUUID().toString().slice(1, -1);
        }
        doc.id = id;
        if (typeof doc.title != "string") {
          doc.title = PathUtils.filename(path).replace(/\.(json|pdf)$/i, "");
        }
        doc.created ??= Date.now();
        doc.edited = Date.now();
        await IOUtils.writeJSON(PathUtils.join(easelsDir(), `${id}.json`), doc);
        imported.push(doc);
      } catch (e) {
        console.error("Easels: import", path, e);
        failed.push(PathUtils.filename(path));
      }
    }
    if (imported.length) {
      Services.obs.notifyObservers(null, TOPIC);
      this.#drawPictures(imported.filter(doc => !doc.thumbnail).map(doc => doc.id));
    }
    if (failed.length) {
      Services.prompt.alert(
        window,
        "Import Easels",
        `${failed.length == 1 ? "This file is" : "These files are"} not an Easel (a PDF must come from Export as PDF):\n${failed.join("\n")}`
      );
    }
    return { imported: imported.map(doc => doc.id), failed };
  }

  /**
   * An Easel file, or a PDF made by Export as PDF (the Easel rides along in
   * it, see savePDF in core-easel.js).
   */
  async #readEaselFile(path) {
    const bytes = await IOUtils.read(path);
    const isPDF = bytes[0] == 0x25 && bytes[1] == 0x50 && bytes[2] == 0x44 && bytes[3] == 0x46;
    if (!isPDF) {
      return JSON.parse(new TextDecoder().decode(bytes));
    }
    const text = new TextDecoder("latin1").decode(bytes);
    const base64 = [...text.matchAll(/%BAEASEL1 ([A-Za-z0-9+\/=]+)/g)].map(m => m[1]).join("");
    if (!base64) {
      return null;
    }
    const binary = atob(base64);
    const utf8 = Uint8Array.from(binary, c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(utf8));
  }

  /** Each Easel opens out of sight once, which draws its picture, then closes. */
  async #drawPictures(ids) {
    for (const id of ids) {
      const frame = document.createElementNS("http://www.w3.org/1999/xhtml", "iframe");
      frame.setAttribute("aria-hidden", "true");
      frame.style.cssText =
        "position:fixed;left:-20000px;top:0;width:1000px;height:640px;border:0;pointer-events:none;visibility:hidden";
      await new Promise(resolve => {
        const done = { observe: (subject, topic, data) => data == id && finish() };
        const timer = setTimeout(() => finish(), 8000);
        function finish() {
          clearTimeout(timer);
          Services.obs.removeObserver(done, TOPIC);
          frame.remove();
          resolve();
        }
        Services.obs.addObserver(done, TOPIC);
        frame.src = `${EASEL_URL}?id=${id}&picture=1`;
        document.documentElement.append(frame);
      });
    }
  }

  #targets(easel) {
    return this.#selected.has(easel.id) && this.#selected.size > 1
      ? this.#easels.filter(e => this.#selected.has(e.id))
      : [easel];
  }

  #openMenu(easel, event) {
    if (!this.#menu) {
      this.#menu = window.MozXULElement.parseXULToFragment(`
        <menupopup class="zen-library-easels-menu">
          <menuitem data-action="open" label="Open"/>
          <menuitem data-action="export" label="Export Easel…"/>
          <menuitem data-action="export-pdf" label="Export as PDF…"/>
          <menuseparator/>
          <menuitem data-action="delete" label="Delete Easel"/>
        </menupopup>
      `).firstElementChild;
      this.#menu.addEventListener("command", e => {
        const target = this.#menuEasel;
        if (!target) {
          return;
        }
        const targets = this.#targets(target);
        switch (e.target.dataset.action) {
          case "open":
            targets.forEach(t => this.#open(t));
            break;
          case "export":
            this.#export(targets);
            break;
          case "export-pdf":
            this.#exportPDF(targets);
            break;
          case "delete":
            targets.forEach(t => this.#delete(t));
            this.#selected.clear();
            break;
        }
      });
      document.getElementById("mainPopupSet").appendChild(this.#menu);
    }
    this.#menuEasel = easel;
    const count = this.#targets(easel).length;
    const label = (action, one, many) =>
      (this.#menu.querySelector(`[data-action="${action}"]`).label = count > 1 ? many : one);
    label("open", "Open", `Open ${count} Easels`);
    label("export", "Export Easel…", `Export ${count} Easels…`);
    label("export-pdf", "Export as PDF…", `Export ${count} Easels as PDF…`);
    label("delete", "Delete Easel", `Delete ${count} Easels`);
    this.#menu.openPopupAtScreen(event.screenX, event.screenY, true, event);
  }

  #click(easel, event) {
    // ⌘-click (Ctrl elsewhere) picks Easels; a plain click opens one.
    if (event.metaKey || event.ctrlKey || event.shiftKey) {
      this.#selected.has(easel.id) ? this.#selected.delete(easel.id) : this.#selected.add(easel.id);
      this.requestUpdate();
      return;
    }
    this.#selected.clear();
    this.requestUpdate();
    this.#open(easel);
  }

  #renderEasel(easel) {
    return html`
      <div
        class="zen-library-easel"
        role="button"
        tabindex="0"
        ?selected=${this.#selected.has(easel.id)}
        title=${easel.title || "Untitled Easel"}
        @click=${e => this.#click(easel, e)}
        @keydown=${e => e.key == "Enter" && this.#open(easel)}
        @contextmenu=${e => {
          e.preventDefault();
          this.#openMenu(easel, e);
        }}
      >
        <div class="zen-library-easel-thumb">
          ${easel.thumbnail
            ? html`<img src=${easel.thumbnail} alt="" decoding="async" />`
            : ""}
        </div>
        <span class="zen-library-easel-title">${easel.title || "Untitled Easel"}</span>
      </div>
    `;
  }

  render() {
    // The edge handle sits on the section, not in the list that scrolls.
    return html`${super.render()}
      <div class="zen-library-easels-resize" @pointerdown=${e => this.#startResize(e)}></div>`;
  }

  renderItems() {
    const query = this.searchQuery.toLowerCase();
    const easels = this.#easels.filter(e =>
      (e.title || "untitled easel").toLowerCase().includes(query)
    );
    const picked = this.#selected.size;
    return html`
      ${query
        ? ""
        : html`
            <div class="zen-library-easels-keep">
              <div class="zen-library-easels-keep-title">Your Easels are yours to keep</div>
              <div class="zen-library-easels-keep-text">
                Save them as files or PDFs to back them up or open them anywhere, and bring them back in.
              </div>
              <div class="zen-library-easels-keep-actions">
                ${this.#easels.length
                  ? html`<button
                      class="zen-library-easels-export"
                      @click=${() =>
                        this.#export(picked ? this.#easels.filter(e => this.#selected.has(e.id)) : this.#easels)}
                    >
                      ${picked ? `Export ${picked} Selected` : "Export All Easels"} →
                    </button>`
                  : ""}
                ${this.#easels.length
                  ? html`<button
                      class="zen-library-easels-export"
                      @click=${() =>
                        this.#exportPDF(picked ? this.#easels.filter(e => this.#selected.has(e.id)) : this.#easels)}
                    >
                      ${picked ? `${picked} as PDF` : "All as PDF"}
                    </button>`
                  : ""}
                <button class="zen-library-easels-export" @click=${() => this.#import()}>Import Easels…</button>
              </div>
            </div>
          `}
      <div
        class="zen-library-easels-grid"
        @click=${e => {
          // A click on the empty space between Easels clears the selection.
          if (e.target === e.currentTarget && this.#selected.size) {
            this.#selected.clear();
            this.requestUpdate();
          }
        }}
      >
        ${query
          ? ""
          : html`
              <div
                class="zen-library-easel zen-library-easel-new"
                role="button"
                tabindex="0"
                @click=${() => this.#new()}
                @keydown=${e => e.key == "Enter" && this.#new()}
              >
                <div class="zen-library-easel-thumb"><span>+</span></div>
                <span class="zen-library-easel-title">New Easel</span>
              </div>
            `}
        ${repeat(easels, e => e.id, e => this.#renderEasel(e))}
      </div>
    `;
  }
}

customElements.define("zen-library-easels-section", ZenLibraryEaselsSection);
