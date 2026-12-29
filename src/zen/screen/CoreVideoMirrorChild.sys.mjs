/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The browser video mirror, the part inside pages. In a tab: finds the video
 * that is playing and says when it stops. In the sidebar screen's little
 * page (same process as the tab): shows that video, mirrored, with nothing
 * to click.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ContentDOMReference: "resource://gre/modules/ContentDOMReference.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

// A video smaller than this is a preview or an icon, not what you watch.
const MIN_AREA = 160 * 90;

export class CoreVideoMirrorChild extends JSWindowActorChild {
  #watched = null; // the tab's video, weakly
  #onStop = null;
  #stopTimer = null;
  #shown = null; // in the mirror: the tab's video it shows, weakly

  receiveMessage(message) {
    switch (message.name) {
      case "Find":
        return this.#find();
      case "Show":
        return this.#show(message.data.videoRef);
      case "Hide":
        this.#hide();
        return null;
    }
    return null;
  }

  didDestroy() {
    this.#unwatch();
    this.#hide();
  }

  // ---- In the tab ----

  #find() {
    const doc = this.document;
    if (!doc) {
      return null;
    }
    let best = null;
    let bestArea = 0;
    for (const video of doc.querySelectorAll("video")) {
      if (video.paused || video.ended || video.readyState < 2 || !video.videoWidth) {
        continue;
      }
      const r = video.getBoundingClientRect();
      const area = r.width * r.height;
      if (area >= MIN_AREA && area > bestArea) {
        best = video;
        bestArea = area;
      }
    }
    if (!best) {
      return null;
    }
    this.#watch(best);
    return {
      videoRef: lazy.ContentDOMReference.get(best),
      width: best.videoWidth,
      height: best.videoHeight,
    };
  }

  // Paused (for more than a moment: a site changing videos pauses briefly)
  // or finished: the screen goes back to its scene.
  #watch(video) {
    this.#unwatch();
    this.#watched = Cu.getWeakReference(video);
    this.#onStop = () => {
      lazy.clearTimeout(this.#stopTimer);
      this.#stopTimer = lazy.setTimeout(() => {
        const v = this.#watched?.get();
        if (!v || v.paused || v.ended) {
          this.#unwatch();
          try {
            this.sendAsyncMessage("Stopped");
          } catch (e) {}
        }
      }, 1500);
    };
    for (const type of ["pause", "ended", "emptied"]) {
      video.addEventListener(type, this.#onStop);
    }
  }

  #unwatch() {
    lazy.clearTimeout(this.#stopTimer);
    const video = this.#watched?.get();
    if (video && this.#onStop) {
      for (const type of ["pause", "ended", "emptied"]) {
        video.removeEventListener(type, this.#onStop);
      }
    }
    this.#watched = null;
    this.#onStop = null;
  }

  // ---- In the sidebar screen ----

  async #show(videoRef) {
    const source = await lazy.ContentDOMReference.resolve(videoRef);
    if (!source || !this.contentWindow) {
      return false;
    }
    this.#hide();
    // A fresh page first (as Picture-in-Picture does): the very first blank
    // page has no size yet, so the video in it would be 0 by 0.
    const loaded = new Promise(resolve =>
      this.contentWindow.addEventListener("load", resolve, { once: true, mozSystemGroup: true, capture: true })
    );
    this.contentWindow.location.reload();
    await loaded;
    const doc = this.document;
    if (!doc || !source.isConnected) {
      return false;
    }
    const body = doc.body ?? doc.documentElement.appendChild(doc.createElement("body"));
    body.style.cssText = "margin:0;overflow:hidden;background:#000;pointer-events:none;user-select:none";
    const mirror = doc.createElement("video");
    mirror.style.cssText = "display:block;width:100vw;height:100vh;object-fit:cover;background:#000;pointer-events:none";
    body.replaceChildren(mirror);
    await source.cloneElementVisually(mirror);
    this.#shown = Cu.getWeakReference(source);
    return true;
  }

  #hide() {
    const source = this.#shown?.get();
    this.#shown = null;
    if (source) {
      try {
        source.stopCloningElementVisually();
      } catch (e) {}
    }
  }
}
