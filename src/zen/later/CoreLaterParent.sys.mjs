/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** Later: saves what a page's ⌃⌥-click caught and shows the toast. */
let last = 0;

export class CoreLaterParent extends JSWindowActorParent {
  async receiveMessage(message) {
    if (message.name != "CoreLater:Save" || typeof message.data?.url != "string") {
      return;
    }
    // A person clicks; a page flooding saves does not get them stored.
    if (Date.now() - last < 250) {
      return;
    }
    last = Date.now();
    const { CoreLater } = ChromeUtils.importESModule(
      "chrome://browser/content/zen-components/CoreLater.sys.mjs"
    );
    const result = await CoreLater.add(message.data);
    const win = this.browsingContext.topChromeWindow;
    if (result && win?.gZenUIManager?.coreLaterToast) {
      win.gZenUIManager.coreLaterToast(result);
    }
  }
}
