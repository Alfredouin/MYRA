/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Mail, the part inside an open Gmail tab: asks Gmail, as the
 * page itself (so with exactly your sign-in), for its short list of unread
 * mail. Nothing is changed in your mailbox. When that list is not
 * available, the unread count in the tab's title is used.
 */
export class CoreGmailChild extends JSWindowActorChild {
  async receiveMessage(message) {
    if (message.name != "Read") {
      return null;
    }
    const win = this.contentWindow;
    const doc = this.document;
    if (!win || !doc) {
      return null;
    }
    const title = doc.title || "";
    const email = (title.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/) || [])[0] || "";
    const count = parseInt((title.match(/\((\d+)\)/) || [])[1]);
    // Gmail numbers the accounts signed in together: 0, 1, 2…
    const account = Number.isInteger(message.data?.u)
      ? message.data.u
      : ((win.location.pathname.match(/\/mail\/u\/(\d+)/) || [])[1] ?? "0");
    let feed = "";
    try {
      const response = await win.fetch(`/mail/u/${account}/feed/atom`, { credentials: "include", cache: "no-store" });
      if (response.ok) {
        feed = await response.text();
      }
    } catch (e) {}
    return { email, titleCount: Number.isNaN(count) ? null : count, feed };
  }
}
