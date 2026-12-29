/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * site search shortcuts (like the earlier design). Type a shortcut, a space
 * and your search in the address bar ("yt lofi") to search that site
 * straight away. The list lives in a pref and is mirrored into the address
 * bar's own keywords, which already know how to fill "%s" in.
 */

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
});

const PREF = "core.search.site-shortcuts";
// The keywords this list added, so a removed shortcut is taken away again
// (and keywords you set on bookmarks yourself are left alone).
const OWNED_PREF = "core.search.site-shortcuts.owned";

export const DEFAULT_SITE_SHORTCUTS = [
  { key: "yt", name: "YouTube", url: "https://www.youtube.com/results?search_query=%s" },
  { key: "maps", name: "Google Maps", url: "https://www.google.com/maps/search/%s" },
  { key: "tr", name: "Google Translate", url: "https://translate.google.com/?sl=auto&text=%s" },
  { key: "gpt", name: "ChatGPT", url: "https://chatgpt.com/?q=%s" },
  { key: "go", name: "Google", url: "https://www.google.com/search?q=%s" },
  { key: "cl", name: "Claude", url: "https://claude.ai/new?q=%s" },
  { key: "pin", name: "Pinterest", url: "https://www.pinterest.com/search/pins/?q=%s" },
];

/** A shortcut is one word; it is matched without regard to case. */
export function cleanKey(key) {
  return String(key ?? "").trim().toLowerCase().replace(/\s+/g, "");
}

/**
 * The address to search: a web address, with "%s" where the words go. A
 * plain site ("google.com") searches that site on Google.
 */
export function cleanUrl(url) {
  let value = String(url ?? "").trim();
  if (!value) {
    return "";
  }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    value = "https://" + value;
  }
  try {
    const parsed = new URL(value.replace(/%s/g, "COREQUERY"));
    if (!/^https?:$/.test(parsed.protocol)) {
      return "";
    }
  } catch {
    return "";
  }
  if (!value.includes("%s")) {
    const host = new URL(value).host;
    return `https://www.google.com/search?q=site%3A${encodeURIComponent(host)}+%s`;
  }
  return value;
}

export const CoreSiteShortcuts = {
  _initialized: false,
  _syncing: Promise.resolve(),

  /** The shortcuts, in order: [{key, name, url}]. */
  get list() {
    try {
      const value = JSON.parse(Services.prefs.getStringPref(PREF, ""));
      if (Array.isArray(value)) {
        return value
          .filter(item => item && typeof item == "object")
          .map(item => ({
            key: String(item.key ?? ""),
            name: String(item.name ?? ""),
            url: String(item.url ?? ""),
          }));
      }
    } catch {}
    return DEFAULT_SITE_SHORTCUTS.map(item => ({ ...item }));
  },

  set list(value) {
    Services.prefs.setStringPref(PREF, JSON.stringify(value));
  },

  /** Back to the starting list. */
  reset() {
    Services.prefs.clearUserPref(PREF);
  },

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    Services.prefs.addObserver(PREF, () => this.sync());
    this.sync();
  },

  /** Mirrors the list into the address bar's keywords (one sync at a time). */
  sync() {
    this._syncing = this._syncing
      .then(() => this._sync())
      .catch(e => console.error("site search shortcuts", e));
    return this._syncing;
  },

  async _sync() {
    const { keywords } = lazy.PlacesUtils;
    let owned = {};
    try {
      owned = JSON.parse(Services.prefs.getStringPref(OWNED_PREF, "{}")) || {};
    } catch {}
    const wanted = new Map();
    for (const item of this.list) {
      const key = cleanKey(item.key);
      const url = cleanUrl(item.url);
      if (key && url && !wanted.has(key)) {
        wanted.set(key, url);
      }
    }
    // Shortcuts taken off the list (or changed): remove what we added.
    for (const [key, url] of Object.entries(owned)) {
      if (wanted.get(key) == url) {
        continue;
      }
      const entry = await keywords.fetch(key);
      if (entry && entry.url.href == new URL(url).href) {
        await keywords.remove(key);
      }
    }
    const nowOwned = {};
    for (const [key, url] of wanted) {
      const entry = await keywords.fetch(key);
      if (!entry || entry.url.href != new URL(url).href) {
        await keywords.insert({ keyword: key, url });
      }
      nowOwned[key] = url;
    }
    Services.prefs.setStringPref(OWNED_PREF, JSON.stringify(nowOwned));
  },
};
