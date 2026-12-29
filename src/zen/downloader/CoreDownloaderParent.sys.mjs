/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Download Manager: a page's video button showed (read what the page
 * offers now, so New download opens at once), was clicked (open
 * New download) or was dragged (its place is kept for that site).
 */
const PLACES = "core.downloader.button-places";
const MAX_SITES = 200;

function readPlaces() {
  try {
    return new Map(JSON.parse(Services.prefs.getStringPref(PLACES, "[]")));
  } catch (e) {
    return new Map();
  }
}

export class CoreDownloaderParent extends JSWindowActorParent {
  get site() {
    return this.manager.documentPrincipal.isContentPrincipal ? this.manager.documentPrincipal.host.replace(/^(www|m)\./, "") : "";
  }

  savePlace({ x, y } = {}) {
    const { site } = this;
    if (!site || this.browsingContext.usePrivateBrowsing || !Number.isFinite(x?.px) || !Number.isFinite(y?.px)) {
      return;
    }
    const places = readPlaces();
    places.delete(site);
    places.set(site, { x: { px: x.px, end: !!x.end }, y: { px: y.px, end: !!y.end } });
    Services.prefs.setStringPref(PLACES, JSON.stringify([...places].slice(-MAX_SITES)));
  }

  receiveMessage(message) {
    if (message.name == "CoreDownloader:Place") {
      return readPlaces().get(this.site) ?? null;
    }
    if (message.name == "CoreDownloader:Placed") {
      this.savePlace(message.data);
      return null;
    }
    const { page, src } = message.data ?? {};
    if (!["CoreDownloader:Video", "CoreDownloader:Seen"].includes(message.name) || typeof page != "string" || !/^https?:/.test(page)) {
      return null;
    }
    // A video that is a plain file (…/clip.mp4) is offered as it is; a
    // streamed one (YouTube and most sites) through its page.
    const url = typeof src == "string" && /^https?:\/\/[^?#]+\.(mp4|webm|mov|m4v|mkv)(\?|#|$)/i.test(src) ? src : page;
    if (message.name == "CoreDownloader:Seen") {
      if (page != this.browsingContext.currentWindowGlobal?.documentURI?.spec) {
        return null;
      }
      const { CoreDownloader } = ChromeUtils.importESModule("resource:///modules/zen/downloader/CoreDownloader.sys.mjs");
      CoreDownloader.inspect(url, { userContextId: this.browsingContext.originAttributes.userContextId ?? 0 });
      return null;
    }
    this.browsingContext.topChromeWindow?.gZenUIManager?.openCoreDownloader(url);
    return null;
  }
}
