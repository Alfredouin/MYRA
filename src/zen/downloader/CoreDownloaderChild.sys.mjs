/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Download Manager's video button (20 Dec 2026, 9.10 PM recording, like
 * Internet Download Manager's): over a video the pointer is on, a small
 * "Download this video" button in its top-left corner. A click opens the
 * New download window for the page (or the video's own file). It can be
 * dragged off what it covers; CoreDownloaderParent keeps its place per site.
 * It lives in its own closed shadow root, so the page can't restyle it.
 */
const MIN_W = 200;
const MIN_H = 120;
const SHOW_MS = 2500;
const BUTTON_W = 186;
const BUTTON_H = 34;
const EDGE = 10;
// How far the pointer goes before a press is a drag and not a click.
const DRAG_FROM = 4;

/**
 * Where the button is along one side of the video: its distance from the
 * nearer edge (below 0: outside the video), so it fits a video of any size.
 */
function toPlace(at, start, size, button) {
  const near = at - start;
  const far = start + size - (at + button);
  return near <= far ? { px: Math.round(near) } : { px: Math.round(far), end: true };
}

function fromPlace({ px, end }, start, size, button) {
  const inset = Math.min(px, Math.max(px < 0 ? px : 0, size - button));
  return end ? start + size - button - inset : start + inset;
}

export class CoreDownloaderChild extends JSWindowActorChild {
  handleEvent(event) {
    if (event.type == "pagehide") {
      this.host?.remove();
      this.host = null;
      return;
    }
    if (this.frame || !Services.prefs.getBoolPref("core.downloader.enabled", true) || !Services.prefs.getBoolPref("core.downloader.video-button", true)) {
      return;
    }
    const { clientX: x, clientY: y } = event;
    this.frame = this.contentWindow.requestAnimationFrame(() => {
      this.frame = 0;
      this.check(x, y);
    });
  }

  receiveMessage(message) {
    return message.name == "CoreDownloader:Player" ? this.player() : null;
  }

  /**
   * YouTube: what its own player knows about the video on screen (every
   * quality with its size, the sound, subtitles, title), so Download file
   * info shows it at once (21 Dec 2026, 10.28 PM recording). Plain values
   * only; CoreDownloader's fromPlayer() reads them.
   */
  player() {
    const doc = this.document;
    if (!/(^|\.)youtube\.com$/.test(doc.location.hostname)) {
      return null;
    }
    const text = v => (typeof v == "string" ? v : "");
    const num = v => Number(v) || 0;
    for (const id of ["movie_player", "shorts-player"]) {
      try {
        const r = doc.getElementById(id)?.wrappedJSObject?.getPlayerResponse?.();
        const d = r?.videoDetails;
        if (!d?.videoId || !doc.location.href.includes(text(d.videoId))) {
          continue;
        }
        const formats = [...(r.streamingData?.formats ?? []), ...(r.streamingData?.adaptiveFormats ?? [])];
        return {
          title: text(d.title),
          author: text(d.author),
          length: num(d.lengthSeconds),
          views: num(d.viewCount),
          thumbnail: text([...(d.thumbnail?.thumbnails ?? [])].at(-1)?.url),
          date: text(r.microformat?.playerMicroformatRenderer?.publishDate),
          formats: formats.map(f => ({ itag: num(f.itag), mime: text(f.mimeType), height: num(f.height), fps: num(f.fps), bitrate: num(f.bitrate), size: num(f.contentLength), drc: !!f.isDrc })),
          captions: [...(r.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [])].map(c => ({ code: text(c.languageCode), name: text(c.name?.simpleText), auto: c.kind == "asr" })),
        };
      } catch (e) {}
    }
    return null;
  }

  async check(x, y) {
    const doc = this.document;
    if (this.drag || this.host?.matches(":hover")) {
      return;
    }
    const video = doc.elementsFromPoint(x, y).find(e => e.localName == "video");
    const r = video?.getBoundingClientRect();
    if (!video || r.width < MIN_W || r.height < MIN_H) {
      return;
    }
    this.video = video;
    // The first time the button shows for a page (YouTube changes page
    // without leaving it), MYRA starts reading what it offers, so Download
    // file info is ready when the button is clicked.
    if (this.seen != doc.location.href) {
      this.seen = doc.location.href;
      this.sendAsyncMessage("CoreDownloader:Seen", this.about());
    }
    const host = this.ensureHost();
    if (!this.shown) {
      this.place = await this.sendQuery("CoreDownloader:Place").catch(() => null);
      if (this.host != host || this.video != video || this.drag) {
        return;
      }
    }
    const { x: across, y: down } = this.place ?? { x: { px: EDGE }, y: { px: EDGE } };
    this.moveTo(fromPlace(across, r.left, r.width, BUTTON_W), fromPlace(down, r.top, r.height, BUTTON_H));
    this.shown = true;
    this.hideSoon();
  }

  /** Its own style: `all: initial` on the button's host beats [hidden]. */
  get shown() {
    return this.host?.style.display == "block";
  }

  set shown(on) {
    this.host.style.display = on ? "block" : "none";
  }

  /** Puts the button there, always whole inside the window. */
  moveTo(left, top) {
    const { clientWidth, clientHeight } = this.document.documentElement;
    const { innerWidth, innerHeight } = this.contentWindow;
    left = Math.max(0, Math.min(left, (clientWidth || innerWidth) - BUTTON_W));
    top = Math.max(0, Math.min(top, Math.max(clientHeight, innerHeight) - BUTTON_H));
    this.host.style.left = `${left}px`;
    this.host.style.top = `${top}px`;
    return { left, top };
  }

  hideSoon() {
    this.contentWindow.clearTimeout(this.hideTimer);
    this.hideTimer = this.contentWindow.setTimeout(() => {
      if (this.host && !this.drag && !this.host.matches(":hover")) {
        this.shown = false;
      }
    }, SHOW_MS);
  }

  /** Dragging the button moves it; a press that stays put is still a click. */
  makeDraggable(host, button) {
    button.addEventListener("pointerdown", e => {
      if (e.button != 0) {
        return;
      }
      const r = host.getBoundingClientRect();
      this.moved = false;
      this.drag = { x: e.clientX, y: e.clientY, left: r.left, top: r.top };
      button.setPointerCapture(e.pointerId);
    });
    button.addEventListener("pointermove", e => {
      const { drag } = this;
      if (!drag) {
        return;
      }
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!this.moved && Math.hypot(dx, dy) < DRAG_FROM) {
        return;
      }
      this.moved = true;
      button.classList.add("dragged");
      drag.at = this.moveTo(drag.left + dx, drag.top + dy);
    });
    // Also comes when the drag is cut short.
    button.addEventListener("lostpointercapture", () => {
      const at = this.drag?.at;
      this.drag = null;
      button.classList.remove("dragged");
      const r = this.video?.getBoundingClientRect();
      if (at && r?.width) {
        this.place = { x: toPlace(at.left, r.left, r.width, BUTTON_W), y: toPlace(at.top, r.top, r.height, BUTTON_H) };
        this.sendAsyncMessage("CoreDownloader:Placed", this.place);
      }
      this.hideSoon();
    });
    host.addEventListener("mouseleave", () => this.hideSoon());
  }

  ensureHost() {
    if (this.host?.isConnected) {
      return this.host;
    }
    const doc = this.document;
    const host = doc.createElement("div");
    host.style.cssText = "all: initial; position: fixed; z-index: 2147483647;";
    host.style.width = `${BUTTON_W}px`;
    host.style.height = `${BUTTON_H}px`;
    const root = host.attachShadow({ mode: "closed" });
    const style = doc.createElement("style");
    style.textContent = `
      button { all: initial; box-sizing: border-box; display: flex; align-items: center; gap: 7px; width: 100%; height: 100%;
        padding: 0 12px; border-radius: 10px; cursor: pointer; font: 600 12.5px -apple-system, system-ui, sans-serif; color: #fff;
        background: rgba(43, 123, 230, 0.92); box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35), inset 0 0 0 1px rgba(255, 255, 255, 0.18);
        transition: background-color 0.12s, scale 0.12s; touch-action: none; user-select: none; }
      button:hover { background: rgb(77, 150, 245); }
      button:active { scale: 0.96; }
      button.dragged { scale: 1; cursor: grabbing; }
      svg { width: 16px; height: 16px; flex: none; }`;
    const button = doc.createElement("button");
    const SVG = "http://www.w3.org/2000/svg";
    const icon = doc.createElementNS(SVG, "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    for (const [name, value] of Object.entries({ fill: "none", stroke: "currentColor", "stroke-width": "2.2", "stroke-linecap": "round", "stroke-linejoin": "round" })) {
      icon.setAttribute(name, value);
    }
    for (const d of ["M12 4v11", "M7.5 10.5 12 15l4.5-4.5", "M5 19h14"]) {
      const path = doc.createElementNS(SVG, "path");
      path.setAttribute("d", d);
      icon.append(path);
    }
    button.append(icon, "Download this video");
    button.title = "Drag to move";
    for (const type of ["mousedown", "mouseup", "pointerdown", "pointermove", "pointerup"]) {
      button.addEventListener(type, e => e.stopPropagation());
    }
    button.addEventListener("click", e => {
      e.preventDefault();
      e.stopPropagation();
      if (this.moved) {
        return;
      }
      this.shown = false;
      this.sendAsyncMessage("CoreDownloader:Video", this.about());
    });
    this.makeDraggable(host, button);
    root.append(style, button);
    (doc.body ?? doc.documentElement).append(host);
    this.host = host;
    this.shown = false;
    return host;
  }

  /** The page, and the video's own file when it is one. */
  about() {
    const src = this.video?.currentSrc ?? "";
    return { page: this.document.location.href, src: /^https?:/.test(src) ? src : "" };
  }
}
