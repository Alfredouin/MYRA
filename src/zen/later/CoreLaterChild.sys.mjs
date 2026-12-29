/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Later, inside web pages: Control + Option + click on a video or link
 * saves it to Later instead of opening it. The click never reaches the page
 * (and on a Mac, Control-click's context menu is held back too).
 * Clicked on nothing that links anywhere: the page itself is saved.
 */

const MODS = {
  // Settings > Later > Shortcut.
  "ctrl-alt": e => e.ctrlKey && e.altKey && !e.metaKey && !e.shiftKey,
  "meta-alt": e => e.metaKey && e.altKey && !e.ctrlKey && !e.shiftKey,
  "shift-alt": e => e.shiftKey && e.altKey && !e.ctrlKey && !e.metaKey,
};

const CARDS = [
  "ytd-rich-item-renderer",
  "ytd-compact-video-renderer",
  "ytd-video-renderer",
  "ytd-grid-video-renderer",
  "ytd-playlist-video-renderer",
  "ytd-playlist-panel-video-renderer",
  "ytd-reel-item-renderer",
  "ytd-rich-grid-media",
  "yt-lockup-view-model",
  "ytm-shorts-lockup-view-model",
  "ytm-shorts-lockup-view-model-v2",
  "ytd-movie-renderer",
].join(",");

const text = el => (el?.textContent || "").replace(/\s+/g, " ").trim();

export class CoreLaterChild extends JSWindowActorChild {
  #swallow = 0;

  handleEvent(event) {
    const on = Services.prefs.getBoolPref("core.later.enabled", true);
    if (!on || !event.isTrusted) {
      return;
    }
    const mods = MODS[Services.prefs.getStringPref("core.later.shortcut", "ctrl-alt")] ?? MODS["ctrl-alt"];
    if (event.type == "mousedown") {
      if (!mods(event) || event.button == 1) {
        return;
      }
      this.#stop(event);
      // The mouseup, click and (Control-click) context menu that follow.
      this.#swallow = Date.now();
      this.#released = false;
      try {
        this.#save(event);
      } catch (e) {
        console.error("Later", e);
      }
      return;
    }
    // The mouseup, click and context menu right after a caught mousedown
    // belong to it. After the mouseup, only a click in the next moment does.
    if (this.#swallow && Date.now() < this.#swallow + (this.#released ? 300 : 3000)) {
      this.#stop(event);
      if (event.type == "mouseup") {
        this.#released = true;
        this.#swallow = Date.now();
      } else if (event.type == "click" || event.type == "auxclick") {
        this.#swallow = 0;
      }
    } else {
      this.#swallow = 0;
    }
  }

  #released = false;

  #stop(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    event.stopPropagation();
  }

  #save(event) {
    const doc = this.document;
    const win = this.contentWindow;
    const target = event.composedTarget ?? event.originalTarget ?? event.target;
    const el = target?.nodeType == 1 ? target : target?.parentElement;
    let link = el?.closest?.("a[href]");
    // Shadow DOM (YouTube's new cards): walk out of shadow roots.
    let node = el;
    while (!link && node) {
      const root = node.getRootNode?.();
      node = root?.host ?? null;
      link = node?.closest?.("a[href]");
    }
    const info = { from: doc.location.href, icon: this.#pageIcon() };
    if (link && /^https?:/.test(link.href)) {
      info.url = link.href;
      this.#describeLink(link, info);
    } else {
      // Not a link: the video under the mouse, or this page.
      info.url = doc.location.href;
      info.title = doc.title;
      const video = el?.closest?.("video") ?? (el?.querySelector?.("video") || null);
      if (video || doc.querySelector("video")) {
        info.video = true;
      }
      const og = doc.querySelector('meta[property="og:image"]')?.content;
      if (og) {
        info.thumb = og;
      }
      if (/youtube\.com$/.test(doc.location.host)) {
        info.channel = text(doc.querySelector("ytd-watch-metadata #channel-name a, #owner #channel-name a"));
        const len = doc.querySelector(".ytp-time-duration");
        info.duration = text(len);
      }
    }
    // The page's own icon only fits links to the same site.
    try {
      if (new URL(info.url).host != doc.location.host) {
        info.icon = "";
      }
    } catch (e) {}
    this.sendAsyncMessage("CoreLater:Save", {
      ...info,
      x: event.screenX,
      y: event.screenY,
      dpr: win.devicePixelRatio,
    });
  }

  #describeLink(link, info) {
    const card = link.closest(CARDS) ?? this.#hostCard(link);
    if (card) {
      info.title =
        text(
          card.querySelector(
            "#video-title, .yt-lockup-metadata-view-model__title, .yt-lockup-metadata-view-model-wiz__title, h3 a, .shortsLockupViewModelHostMetadataTitle, .shortsLockupViewModelHostOutsideMetadataTitle"
          )
        ) || card.querySelector("#video-title")?.getAttribute("title");
      info.channel = text(
        card.querySelector(
          "ytd-channel-name #text, #channel-name #text, .yt-content-metadata-view-model__metadata-row a, .yt-content-metadata-view-model-wiz__metadata-row a, .yt-content-metadata-view-model__metadata-text"
        )
      );
      for (const badge of card.querySelectorAll(
        "ytd-thumbnail-overlay-time-status-renderer #text, .yt-badge-shape__text, .badge-shape-wiz__text, .ytd-thumbnail-overlay-time-status-renderer"
      )) {
        const t = text(badge);
        if (/^\d{1,2}(:\d\d){1,2}$/.test(t)) {
          info.duration = t;
          break;
        }
      }
      info.video = true;
    }
    info.title ||=
      link.getAttribute("title") ||
      link.getAttribute("aria-label") ||
      text(link).slice(0, 200) ||
      link.querySelector("img[alt]")?.alt ||
      "";
    const img = [...(card ?? link).querySelectorAll("img")].find(
      i => i.currentSrc && /^https?:/.test(i.currentSrc) && (i.naturalWidth || i.width) >= 80
    );
    if (img) {
      info.thumb = img.currentSrc;
    }
  }

  #hostCard(link) {
    let node = link;
    while (node) {
      const card = node.closest?.(CARDS);
      if (card) {
        return card;
      }
      node = node.getRootNode?.()?.host ?? null;
    }
    return null;
  }

  #pageIcon() {
    const doc = this.document;
    const icon = doc.querySelector('link[rel~="icon"][href]');
    try {
      return icon ? new URL(icon.getAttribute("href"), doc.baseURI).href : new URL("/favicon.ico", doc.location.href).href;
    } catch (e) {
      return "";
    }
  }
}
