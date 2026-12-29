/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Cinema: what YouTube's embedded player says reaches the Cinema page
 * as a "cinema-yt" event on the browser it plays in.
 */
export class CoreCinemaYTParent extends JSWindowActorParent {
  receiveMessage(message) {
    if (message.name !== "player") {
      return;
    }
    const browser = this.browsingContext.top?.embedderElement ?? this.browsingContext.embedderElement;
    // (ownerGlobal is only defined in the browser window's own scripts.)
    const win = browser?.ownerDocument?.defaultView;
    if (!browser || !win) {
      return;
    }
    browser.dispatchEvent(new win.CustomEvent("cinema-yt", { detail: String(message.data) }));
  }
}
