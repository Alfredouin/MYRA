/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * the video you were watching keeps playing in the sidebar
 * screen when you switch to another tab (Settings > Appearance > Sidebar
 * screen). The page's own video is mirrored, like Picture-in-Picture does:
 * nothing is downloaded twice and the sound stays with the page. This
 * registers the helper that runs in pages (CoreVideoMirrorChild) and
 * tells the window when the video stops.
 */

export const MIRROR_GROUP = "ba-mirror";

export const CoreVideoMirror = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    ChromeUtils.registerWindowActor("CoreVideoMirror", {
      parent: {
        esModuleURI: "resource:///modules/zen/screen/CoreVideoMirror.sys.mjs",
      },
      child: {
        esModuleURI: "resource:///modules/zen/screen/CoreVideoMirrorChild.sys.mjs",
      },
      // Tabs, and the little mirror inside the sidebar screen.
      messageManagerGroups: ["browsers", MIRROR_GROUP],
      allFrames: true,
      safeForUntrustedWebProcess: true,
    });
  },
};

export class CoreVideoMirrorParent extends JSWindowActorParent {
  receiveMessage(message) {
    if (message.name == "Stopped") {
      this.#stopped();
    }
  }

  didDestroy() {
    this.#stopped();
  }

  #stopped() {
    try {
      Services.obs.notifyObservers(this.browsingContext, "core-video-mirror-stopped");
    } catch (e) {}
  }
}
