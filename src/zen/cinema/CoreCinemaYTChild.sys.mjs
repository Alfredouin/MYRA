/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Cinema, inside YouTube's watch page (shown in Cinema's own browser). YouTube refuses its embedded player when it
 * has no website around it ("error 152"), so Cinema plays the normal watch
 * page instead: this actor hides everything but the video, and stands in for
 * the embedded player's postMessage API that Cinema speaks. Commands
 * ({event: "command", func, args}) are run on YouTube's own player; what the
 * player is doing comes back as "onReady" and "infoDelivery" messages, as the
 * embedded player would send them.
 */

const SHEET = `
html, body { overflow: hidden !important; background: #000 !important; }
#masthead-container, ytd-masthead, tp-yt-app-drawer, ytd-mini-guide-renderer,
#secondary, #below, #related, #comments, #chat, ytd-watch-metadata,
ytd-popup-container, tp-yt-iron-overlay-backdrop, #guide { display: none !important; }
#movie_player, #movie_player.ytp-fullscreen {
  position: fixed !important;
  inset: 0 !important;
  width: 100vw !important;
  height: 100vh !important;
  max-width: none !important;
  max-height: none !important;
  margin: 0 !important;
  z-index: 2147483647 !important;
  background: #000 !important;
}
#movie_player .html5-video-container, #movie_player video {
  width: 100% !important;
  height: 100% !important;
  left: 0 !important;
  top: 0 !important;
  object-fit: contain !important;
}
/* Cinema draws its own controls. YouTube's ads keep theirs (Skip). */
.ytp-chrome-top, .ytp-chrome-bottom, .ytp-gradient-top, .ytp-gradient-bottom,
.ytp-pause-overlay, .ytp-ce-element, .ytp-cards-teaser, .ytp-cards-button,
.ytp-endscreen-content, .ytp-watermark, .iv-branding, .ytp-paid-content-overlay,
.ytp-large-play-button, .ytp-spinner, .ytp-bezel, .ytp-bezel-text-wrapper,
.ytp-contextmenu, .ytp-tooltip, .ytp-autonav-endscreen, .ytp-videowall-still,
.ytp-show-cards-title, .ytp-title { display: none !important; }
`;

export class CoreCinemaYTChild extends JSWindowActorChild {
  #on = false;
  #ready = false;
  #timer = null;
  #lastState = null;

  // Only a watch page that Cinema talks to becomes a bare player (YouTube
  // drops unknown parts of the address at once, so it can't be marked).
  handleEvent(event) {
    if (event.type == "pagehide") {
      this.#stop();
      return;
    }
    // The first watch page a new player browser opens lands on YouTube's
    // "oops" page; Cinema then opens it again.
    if (this.document?.location?.pathname == "/oops") {
      this.#send({ event: "coreRetry" });
    }
  }

  #activate() {
    if (this.#on || !this.contentWindow) {
      return;
    }
    this.#on = true;
    try {
      const uri = "data:text/css;charset=utf-8," + encodeURIComponent(SHEET);
      this.contentWindow.windowUtils.loadSheetUsingURIString(uri, this.contentWindow.windowUtils.AUTHOR_SHEET);
    } catch (e) {
      console.error("Cinema: YouTube sheet", e);
    }
    this.#timer = this.contentWindow.setInterval(() => this.#tick(), 250);
  }

  didDestroy() {
    this.#stop();
  }

  #stop() {
    if (this.#timer) {
      try {
        this.contentWindow?.clearInterval(this.#timer);
      } catch (e) {}
      this.#timer = null;
    }
  }

  #gesture() {
    try {
      this.document?.notifyUserGestureActivation();
    } catch (e) {}
  }

  get #player() {
    const el = this.document?.getElementById("movie_player");
    const p = el?.wrappedJSObject;
    return p && typeof p.getPlayerState == "function" ? p : null;
  }

  #send(msg) {
    try {
      this.sendAsyncMessage("player", JSON.stringify(msg));
    } catch (e) {
      // Cinema went away.
    }
  }

  #tick() {
    const p = this.#player;
    if (!p) {
      return;
    }
    if (!this.#ready) {
      this.#ready = true;
      // The player fills the window it is now in.
      this.contentWindow.dispatchEvent(new this.contentWindow.Event("resize"));
      this.#send({ event: "onReady" });
      // It starts on its own, as the embedded player did (you chose it in
      // Cinema, so it counts as your click: Firefox blocks sound that starts
      // by itself).
      this.#gesture();
      try {
        p.playVideo?.();
      } catch (e) {}
    }
    let info;
    try {
      const data = p.getVideoData?.() ?? {};
      info = {
        currentTime: Number(p.getCurrentTime?.()) || 0,
        duration: Number(p.getDuration?.()) || 0,
        playerState: Number(p.getPlayerState?.()),
        videoLoadedFraction: Number(p.getVideoLoadedFraction?.()) || 0,
        videoData: { title: String(data.title || "") },
      };
    } catch (e) {
      return;
    }
    this.#send({ event: "infoDelivery", info });
    if (info.playerState !== this.#lastState) {
      this.#lastState = info.playerState;
      this.#send({ event: "onStateChange", info: info.playerState });
    }
  }

  receiveMessage(message) {
    if (message.name === "debug") {
      const el = this.document?.getElementById("movie_player");
      return {
        on: this.#on,
        ready: this.#ready,
        url: this.document?.documentURI,
        player: !!el,
        api: typeof el?.wrappedJSObject?.getPlayerState,
        state: (() => {
          try {
            return el?.wrappedJSObject?.getPlayerState?.();
          } catch (e) {
            return "ERR " + e;
          }
        })(),
      };
    }
    if (message.name !== "post") {
      return undefined;
    }
    this.#activate();
    let msg;
    try {
      msg = JSON.parse(String(message.data));
    } catch (e) {
      return;
    }
    if (msg?.event !== "command" || typeof msg.func !== "string") {
      return;
    }
    const p = this.#player;
    const fn = p?.[msg.func];
    if (typeof fn != "function") {
      return;
    }
    try {
      // Commands come from your clicks and keys in Cinema.
      this.#gesture();
      const args = Cu.cloneInto(Array.isArray(msg.args) ? msg.args : [], this.contentWindow);
      fn.apply(p, args);
    } catch (e) {
      console.error("Cinema: YouTube command", msg.func, e);
    }
  }
}
