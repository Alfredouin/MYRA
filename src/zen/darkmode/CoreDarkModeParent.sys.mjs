/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { CoreDarkMode } from "resource:///modules/zen/darkmode/CoreDarkMode.sys.mjs";
import { CoreDarkModeFixes } from "resource:///modules/zen/darkmode/CoreDarkModeFixes.sys.mjs";

/** Dark Mode, the browser's side of a page: says if it turns dark, and with which fixes. */
export class CoreDarkModeParent extends JSWindowActorParent {
  async receiveMessage() {
    // A frame does what its page does.
    const page = this.browsingContext?.top.currentWindowGlobal?.documentURI;
    const own = this.manager.documentURI;
    if (!page?.schemeIs("http") && !page?.schemeIs("https")) {
      return null;
    }
    const { leaveDark } = CoreDarkMode.settings;
    if (!CoreDarkMode.isOnFor(page.host) || (leaveDark && (await CoreDarkModeFixes.isDarkSite(page)))) {
      return null;
    }
    return CoreDarkModeFixes.fixFor(own.schemeIs("http") || own.schemeIs("https") ? own : page);
  }
}
