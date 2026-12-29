/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* Cinema: what the earlier design's page had from Electron.
 *
 * - window.nova: call(command, payload) runs in CoreCinema.sys.mjs;
 *   filePath(file) is where a dropped file lives; on(callback) hears when
 *   the library changes elsewhere.
 * - #yt: YouTube's embedded player. The earlier design used an <iframe>; here web
 *   content has to play in a separate (remote) <browser>, so #yt is one, and
 *   it answers what the page uses of the iframe: hidden, style, src (loads
 *   the player) and contentWindow.postMessage (reaches the player through
 *   the CoreCinemaYT actor). What the player says comes back as
 *   "cinema-yt" events, turned into the page's usual "message" handling. */

"use strict";

{
  const { CoreCinema } = ChromeUtils.importESModule(
    "chrome://browser/content/zen-components/CoreCinema.sys.mjs"
  );
  CoreCinema.registerActor();

  window.nova = {
    call: async (command, payload) => {
      try {
        return await CoreCinema.call(command, payload ?? {}, window);
      } catch (e) {
        throw new Error(e?.message || String(e));
      }
    },
    filePath: file => {
      try {
        return file.mozFullPath || "";
      } catch (e) {
        return "";
      }
    },
    on: callback => {
      const observer = () => callback("cinema");
      Services.obs.addObserver(observer, "core-cinema-changed");
      window.addEventListener("unload", () => Services.obs.removeObserver(observer, "core-cinema-changed"), { once: true });
    },
  };

  // Full screen covers the whole screen, as for any video (27 Nov recording:
  // the tabs and toolbar stayed). Cinema runs in the browser's own process,
  // where Firefox never starts watching a page's full screen (it starts on a
  // message only web pages send), so Cinema starts that watch itself: the
  // window then hides its bars on the way in and brings them back after.
  const requestFullscreen = Element.prototype.requestFullscreen;
  Element.prototype.requestFullscreen = function (...args) {
    try {
      const actor = window.browsingContext.currentWindowGlobal?.getActor("DOMFullscreen");
      const top = window.browsingContext.topChromeWindow;
      if (actor && top) {
        actor.requestOrigin = actor;
        actor.addListeners(top);
      }
    } catch (e) {
      console.error("Cinema: full screen", e);
    }
    return requestFullscreen.apply(this, args);
  };

  // The player's browser.
  const yt = document.createXULElement("browser");
  yt.id = "yt";
  yt.setAttribute("type", "content");
  yt.setAttribute("remote", "true");
  yt.setAttribute("maychangeremoteness", "true");
  // As Firefox's own pages do (Add-ons, embedded browsers): the process the
  // player will run in is named up front; without it the browser had no
  // process to run in and crashed.
  yt.setAttribute(
    "remoteType",
    ChromeUtils.predictRemoteTypeForURI("https://www.youtube.com/", { window })
  );
  yt.setAttribute("messagemanagergroup", "browsers");
  // The same container as Cinema's tab (each space has its own), so YouTube
  // sees the account you use in this space.
  const userContextId = window.browsingContext?.originAttributes?.userContextId ?? 0;
  if (userContextId) {
    yt.setAttribute("usercontextid", String(userContextId));
  }
  yt.setAttribute("disableglobalhistory", "true");
  yt.setAttribute("nodefaultsrc", "true");
  yt.setAttribute("tooltip", "aHTMLTooltip");
  yt.hidden = true;
  document.getElementById("stage").append(yt);

  const system = Services.scriptSecurityManager.getSystemPrincipal();
  let current = "about:blank";
  let token = 0;
  // A browser can only load once it is laid out (the player starts hidden):
  // the load waits for that, a few frames at most.
  const load = url => {
    current = url;
    const mine = ++token;
    const tryLoad = (tries = 0) => {
      if (mine !== token) {
        return;
      }
      if (!yt.frameLoader?.remoteTab && tries < 60) {
        yt.getBoundingClientRect();
        requestAnimationFrame(() => tryLoad(tries + 1));
        return;
      }
      loadNow(url);
    };
    tryLoad();
  };
  const loadNow = url => {
    if (url === "about:blank") {
      try {
        yt.loadURI(Services.io.newURI("about:blank"), { triggeringPrincipal: system });
      } catch (e) {}
      return;
    }
    yt.loadURI(Services.io.newURI(url), { triggeringPrincipal: system });
  };
  const fakeWindow = {
    postMessage(data) {
      try {
        yt.browsingContext?.currentWindowGlobal?.getActor("CoreCinemaYT").sendAsyncMessage("post", String(data));
      } catch (e) {
        // The player is not there yet; the page keeps saying hello.
      }
    },
  };
  Object.defineProperty(yt, "src", {
    get: () => current,
    set: url => load(String(url)),
  });
  Object.defineProperty(yt, "contentWindow", { get: () => fakeWindow });

  // What the player says, for the page's message handler (core-cinema.js
  // listens for "cinema-yt-message").
  let retries = 0;
  let retriedFor = "";
  yt.addEventListener("cinema-yt", event => {
    if (String(event.detail).includes('"coreRetry"')) {
      if (retriedFor != current) {
        retriedFor = current;
        retries = 0;
      }
      if (retries++ < 2 && current != "about:blank") {
        setTimeout(() => loadNow(current), 300);
      }
      return;
    }
    window.dispatchEvent(new CustomEvent("cinema-yt-message", { detail: event.detail }));
  });
}
