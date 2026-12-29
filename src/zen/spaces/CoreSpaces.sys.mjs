/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/*
 * spaces kept apart, like separate browsers.
 *
 * Every space has its own container (its own cookies, sign-ins and site
 * data). Firefox keeps one history, one search history, one list of saved
 * logins and one form history for the whole browser, so this module records
 * which space (container) each page visit, site, search, bookmark, saved
 * login and form entry came from, and hides the ones from other spaces:
 * in the address bar, the Library's history, login fill and the form
 * dropdown. Shared on purpose: Easels, Downloads and media.
 *
 * Anything recorded before this existed belongs to the first space
 * (container 0).
 */

import { BRAND_NAME } from "chrome://browser/content/zen-components/CoreBrand.sys.mjs";
const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AsyncShutdown: "resource://gre/modules/AsyncShutdown.sys.mjs",
  DeferredTask: "resource://gre/modules/DeferredTask.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
  UrlbarShared: "chrome://browser/content/urlbar/UrlbarShared.mjs",
});

const PREF = "core.spaces.separate";
const FILE_NAME = "core-spaces.json";
// Per kind; the oldest records go first past this.
const MAX_KEYS = 50000;
const KINDS = ["url", "host", "search", "bookmark", "login", "form"];

function urlKey(url) {
  try {
    const u = new URL(url);
    u.hash = "";
    return u.href.replace(/\/$/, "");
  } catch (e) {
    return String(url);
  }
}

function hostKey(urlOrHost) {
  let host = String(urlOrHost);
  try {
    host = new URL(urlOrHost).host;
  } catch (e) {}
  return host.toLowerCase().replace(/^www\./, "");
}

export const CoreSpaces = {
  /** kind -> Map(key -> Set(userContextId)) */
  _where: null,
  _ready: null,
  _saveTask: null,
  // The space a login was last submitted from, for the save that follows.
  _lastLoginContext: null,
  // Pages just shown, and in which space: url key -> { context, at }.
  _recent: new Map(),

  get enabled() {
    return Services.prefs.getBoolPref(PREF, true);
  },

  /** Loads the records and installs the hooks; safe to call from every window. */
  init() {
    if (this._ready) {
      return this._ready;
    }
    this._where = Object.fromEntries(KINDS.map(kind => [kind, new Map()]));
    this._ready = this._load();
    // Each hook on its own, so one failing never leaves the others out.
    for (const [name, install] of [
      ["logins", () => this._patchLogins()],
      ["form history", () => this._patchFormHistory()],
      ["saved logins", () => Services.obs.addObserver(this, "passwordmgr-storage-changed")],
      ["bookmarks", () => PlacesObservers.addListener(["bookmark-added"], this._onBookmarkAdded)],
      ["redirects", () => PlacesObservers.addListener(["page-visited"], this._onPageVisited)],
      ["main Google account", () => Services.obs.addObserver(this._mainAccount, "http-on-modify-request")],
    ]) {
      try {
        install();
      } catch (e) {
        console.error(`${BRAND_NAME}: separate spaces (${name})`, e);
      }
    }
    return this._ready;
  },

  async _load() {
    const path = PathUtils.join(PathUtils.profileDir, FILE_NAME);
    try {
      const data = await IOUtils.readJSON(path);
      for (const kind of KINDS) {
        for (const [key, contexts] of Object.entries(data[kind] ?? {})) {
          this._where[kind].set(key, new Set(contexts));
        }
      }
    } catch (e) {
      // First run: nothing recorded yet.
    }
    this._saveTask = new lazy.DeferredTask(() => this._save(path), 1500);
    lazy.AsyncShutdown.profileBeforeChange.addBlocker(
      "CoreSpaces: save",
      () => this._saveTask.finalize()
    );
  },

  async _save(path) {
    const data = {};
    for (const kind of KINDS) {
      data[kind] = {};
      for (const [key, contexts] of this._where[kind]) {
        data[kind][key] = [...contexts];
      }
    }
    await IOUtils.writeJSON(path, data, { tmpPath: path + ".tmp" });
  },

  _record(kind, context, key) {
    if (!key || !this._where) {
      return;
    }
    const map = this._where[kind];
    let contexts = map.get(key);
    if (contexts?.has(context)) {
      // Keep it fresh (the oldest records are dropped first).
      map.delete(key);
      map.set(key, contexts);
      return;
    }
    if (!contexts) {
      contexts = new Set();
      if (map.size >= MAX_KEYS) {
        map.delete(map.keys().next().value);
      }
    }
    contexts.add(context);
    map.delete(key);
    map.set(key, contexts);
    this._saveTask?.arm();
  },

  /**
   * Whether something of this kind belongs to the space with this container.
   * Unrecorded things belong to the first space (container 0).
   */
  _belongs(kind, context, key) {
    if (!this.enabled || !this._where) {
      return true;
    }
    const contexts = this._where[kind].get(key);
    if (!contexts) {
      return context == 0;
    }
    return contexts.has(context);
  },

  contextOfBrowser(browser) {
    return (
      browser?.browsingContext?.originAttributes?.userContextId ??
      (parseInt(browser?.getAttribute?.("usercontextid")) || 0)
    );
  },

  /** The container of the space shown in a window. */
  contextOfWindow(win) {
    const space = win?.gZenWorkspaces?.getActiveWorkspaceFromCache?.();
    if (typeof space?.containerTabId == "number") {
      return space.containerTabId;
    }
    return this.contextOfBrowser(win?.gBrowser?.selectedBrowser);
  },

  // ---- Recording -------------------------------------------------------

  recordVisit(context, uri) {
    if (!/^https?$/.test(uri?.scheme)) {
      return;
    }
    const key = urlKey(uri.spec);
    this._recent.set(key, { context, at: Date.now() });
    if (this._recent.size > 200) {
      this._recent.delete(this._recent.keys().next().value);
    }
    this._record("url", context, key);
    this._record("host", context, hostKey(uri.spec));
    // Searches are recorded from their results page, whichever way they
    // were made (address bar, new tab page, search box).
    try {
      const terms = lazy.SearchService.parseSubmissionURL(uri.spec)?.terms;
      if (terms) {
        this._record("search", context, terms.trim().toLowerCase());
      }
    } catch (e) {}
  },

  /**
   * History also stores the pages a load was redirected through
   * (gmail.com -> mail.google.com -> accounts.google.com). The visit at the
   * end of a redirect points back to the one before it: follow those links
   * and give each hop the space of the page that was shown.
   */
  _onPageVisited: events => {
    const { TRANSITIONS } = lazy.PlacesUtils.history;
    const redirected = [TRANSITIONS.REDIRECT_PERMANENT, TRANSITIONS.REDIRECT_TEMPORARY];
    for (const event of events) {
      if (!redirected.includes(event.transitionType) || !event.referringVisitId) {
        continue;
      }
      CoreSpaces._recordRedirectChain(event.url, event.referringVisitId, redirected).catch(
        e => console.error("separate spaces (redirects)", e)
      );
    }
  },

  async _recordRedirectChain(url, fromVisitId, redirected, tries = 0) {
    const shown = this._recent.get(urlKey(url));
    if (!shown || Date.now() - shown.at > 60000) {
      // The page may be reported a moment before it is shown.
      if (tries < 3) {
        await new Promise(resolve => lazy.setTimeout(resolve, 700));
        return this._recordRedirectChain(url, fromVisitId, redirected, tries + 1);
      }
      return;
    }
    const db = await lazy.PlacesUtils.promiseDBConnection();
    let visitId = fromVisitId;
    for (let hop = 0; visitId && hop < 10; hop++) {
      const [row] = await db.executeCached(
        `SELECT p.url, v.visit_type, v.from_visit FROM moz_historyvisits v
         JOIN moz_places p ON p.id = v.place_id WHERE v.id = :id`,
        { id: visitId }
      );
      if (!row) {
        break;
      }
      this._record("url", shown.context, urlKey(row.getResultByName("url")));
      this._record("host", shown.context, hostKey(row.getResultByName("url")));
      // Keep going while this hop was itself reached by a redirect.
      visitId = redirected.includes(row.getResultByName("visit_type"))
        ? row.getResultByName("from_visit")
        : 0;
    }
  },

  _onBookmarkAdded: events => {
    const win = Services.wm.getMostRecentBrowserWindow();
    const context = CoreSpaces.contextOfWindow(win);
    for (const event of events) {
      if (event.url) {
        CoreSpaces._record("bookmark", context, urlKey(event.url));
      }
    }
  },

  observe(subject, topic, data) {
    if (topic != "passwordmgr-storage-changed" || data != "addLogin") {
      return;
    }
    let guid;
    try {
      guid = subject.QueryInterface(Ci.nsILoginMetaInfo).guid;
    } catch (e) {
      return;
    }
    // Saved right after a sign-in: that page's space. Otherwise (saved from
    // the passwords list) the space shown in the front window.
    const recent =
      this._lastLoginContext && Date.now() - this._lastLoginContext.at < 10 * 60 * 1000;
    const context = recent
      ? this._lastLoginContext.context
      : this.contextOfWindow(Services.wm.getMostRecentBrowserWindow());
    this._record("login", context, guid);
  },

  // ---- Main Google account per space -------------------------------------

  /** {"<userContextId>": "email"}: the account each space opens Google with. */
  MAIN_ACCOUNTS_PREF: "core.spaces.main-accounts",

  mainAccounts() {
    try {
      const value = JSON.parse(Services.prefs.getStringPref(this.MAIN_ACCOUNTS_PREF, "{}"));
      return value && typeof value == "object" ? value : {};
    } catch (e) {
      return {};
    }
  },

  /**
   * The Google accounts last found in each space, in Google's order
   * ({context: [email, …]}): Settings shows them at once, and the main
   * account's number in that order is what YouTube needs.
   */
  ACCOUNTS_CACHE_PREF: "core.spaces.accounts-cache",
  cachedAccounts() {
    try {
      const value = JSON.parse(Services.prefs.getStringPref(this.ACCOUNTS_CACHE_PREF, "{}"));
      return value && typeof value == "object" ? value : {};
    } catch (e) {
      return {};
    }
  },
  _cacheAccounts(context, emails) {
    const all = this.cachedAccounts();
    if (JSON.stringify(all[String(context)] ?? []) == JSON.stringify(emails)) {
      return;
    }
    all[String(context)] = emails;
    Services.prefs.setStringPref(this.ACCOUNTS_CACHE_PREF, JSON.stringify(all));
  },

  setMainAccount(context, email) {
    const all = this.mainAccounts();
    if (email) {
      all[String(context)] = email;
    } else {
      delete all[String(context)];
    }
    Services.prefs.setStringPref(this.MAIN_ACCOUNTS_PREF, JSON.stringify(all));
    // YouTube is set to the new main account on its next page.
    this._mainAccount._checked.clear();
  },

  /** Finds a space's accounts in the background (once per session). */
  _findAccountsSoon(context) {
    this._finding ??= new Set();
    if (this._finding.has(context)) {
      return;
    }
    this._finding.add(context);
    lazy.setTimeout(async () => {
      const win = Services.wm.getMostRecentWindow("navigator:browser");
      if (win) {
        await this.accountsOfSpace(win, context);
        this._mainAccount._checked.clear();
      }
    }, 1500);
  },

  /**
   * A space with a main Google account: Google pages (Gmail, Drive, Docs,
   * Calendar, Meet, Photos, Search) and YouTube always use that account.
   * Google pages get Google's own "authuser" in their address. YouTube
   * ignores that and remembers the account picked in its menu, so it is
   * switched the way its menu does it (its own sign-in switch), on its
   * first page, every 30 minutes, and right after the main account
   * changes; a switch to another account goes to the main one.
   */
  _mainAccount: {
    // YouTube's own account switch is used again after this long, or at
    // once when the main account changes (see _checked).
    RECHECK_MS: 30 * 60 * 1000,
    // Google pages given the main account just now (see the observer).
    REWRITE_MEMORY_MS: 15 * 1000,
    _rewritten: new Map(),
    _checked: new Map(),
    YOUTUBE: new Set(["www.youtube.com", "youtube.com", "m.youtube.com"]),
    HOSTS: new Set([
      "www.youtube.com",
      "youtube.com",
      "m.youtube.com",
      "music.youtube.com",
      "mail.google.com",
      "drive.google.com",
      "docs.google.com",
      "calendar.google.com",
      "meet.google.com",
      "photos.google.com",
      "keep.google.com",
      "contacts.google.com",
      "www.google.com",
    ]),
    observe(subject) {
      let channel;
      try {
        channel = subject.QueryInterface(Ci.nsIHttpChannel);
      } catch (e) {
        return;
      }
      try {
        const info = channel.loadInfo;
        if (
          info?.externalContentPolicyType != Ci.nsIContentPolicy.TYPE_DOCUMENT ||
          channel.requestMethod != "GET"
        ) {
          return;
        }
        const uri = channel.URI;
        if (!this.HOSTS.has(uri.host)) {
          return;
        }
        // Only pages you open in a tab. The browser's own hidden Gmail pages
        // (they find the accounts in each space and feed the Mail screen)
        // must load exactly what they ask for, or they never answer.
        if (uri.filePath == "/robots.txt") {
          return;
        }
        try {
          const browser = info.browsingContext?.top?.embedderElement;
          if (browser?.getAttribute("aria-hidden") == "true") {
            return;
          }
        } catch (e) {
          return;
        }
        const attrs = info.originAttributes || {};
        if (attrs.privateBrowsingId) {
          return;
        }
        const email = CoreSpaces.mainAccounts()[String(attrs.userContextId || 0)];
        if (!email) {
          return;
        }
        const context = attrs.userContextId || 0;
        // Just came through one of these redirects: leave it (no loops).
        const chain = info.redirectChain ?? [];
        const cameFrom = chain.map(entry => {
          try {
            return entry.principal?.URI?.spec ?? "";
          } catch (e) {
            return "";
          }
        });

        // YouTube remembers the account picked in its own menu and ignores
        // the account in the address. So it is set the way YouTube's menu
        // does it: through its own sign-in switch, to the main account.
        if (this.YOUTUBE.has(uri.host)) {
          const index = (CoreSpaces.cachedAccounts()[String(context)] ?? []).indexOf(email);
          if (index < 0) {
            // Not known yet: find the accounts of this space for next time.
            CoreSpaces._findAccountsSoon(context);
            return;
          }
          const params = new URLSearchParams(uri.query || "");
          if (uri.filePath == "/signin") {
            // A switch to another account (YouTube's menu): the main one.
            if (params.has("authuser") && params.get("authuser") != String(index)) {
              params.set("authuser", String(index));
              channel.redirectTo(Services.io.newURI(`https://${uri.host}/signin?${params}`));
            }
            this._checked.set(`${context}:${index}`, Date.now());
            return;
          }
          if (cameFrom.some(url => /youtube\.com\/signin/.test(url))) {
            return;
          }
          const key = `${context}:${index}`;
          if (Date.now() - (this._checked.get(key) ?? 0) < this.RECHECK_MS) {
            return;
          }
          this._checked.set(key, Date.now());
          const next = encodeURIComponent(uri.pathQueryRef || "/");
          channel.redirectTo(
            Services.io.newURI(
              `https://www.youtube.com/signin?action_handle_signin=true&skip_identity_prompt=true&authuser=${index}&next=${next}`
            )
          );
          return;
        }

        // Google pages: the main account in the address ("authuser").
        if (cameFrom.some(url => /[?&]authuser=/.test(url))) {
          return;
        }
        if (/[?&]authuser=/.test(uri.spec) || /\/u\/\d+(\/|$)/.test(uri.pathQueryRef)) {
          return;
        }
        // Gmail's own web address chooses the account in its path.
        if (uri.host == "mail.google.com" && /^\/mail\/?(\?|$)/.test(uri.pathQueryRef || "")) {
          channel.redirectTo(Services.io.newURI(`https://mail.google.com/mail/u/?authuser=${encodeURIComponent(email)}`));
          return;
        }
        const sep = uri.spec.includes("?") ? "&" : "?";
        const hashAt = uri.spec.indexOf("#");
        const base = hashAt >= 0 ? uri.spec.slice(0, hashAt) : uri.spec;
        const hash = hashAt >= 0 ? uri.spec.slice(hashAt) : "";
        // Never the same page twice in a row: some Google pages (Drive
        // folders) answer the account by sending back to the plain address,
        // and adding it again looped until Firefox gave up ("redirecting in
        // a way that will never complete"). The redirect history does not
        // show our own rewrite, so it is remembered here.
        const key = `${context}|${base}`;
        const now = Date.now();
        for (const [k, t] of this._rewritten) {
          if (now - t > this.REWRITE_MEMORY_MS) {
            this._rewritten.delete(k);
          }
        }
        if (this._rewritten.has(key)) {
          return;
        }
        this._rewritten.set(key, now);
        channel.redirectTo(Services.io.newURI(`${base}${sep}authuser=${encodeURIComponent(email)}${hash}`));
      } catch (e) {
        console.error("main Google account", e);
      }
    },
  },

  /**
   * The Google accounts signed into one space, in Google's own order:
   * [email, …] (asks Gmail, as the Mail screen does).
   */
  async accountsOfSpace(win, context) {
    try {
      const { CoreMail } = ChromeUtils.importESModule(
        "resource:///modules/zen/screen/CoreMail.sys.mjs"
      );
      // The Gmail helper is otherwise only set up by the Mail screen.
      CoreMail.init();
      const out = [];
      for (let u = 0; u < (CoreMail.MAX_ACCOUNTS || 5); u++) {
        const result = await CoreMail._readHidden(win, "https://mail.google.com/robots.txt", context, u);
        if (!result?.email || out.includes(result.email)) {
          break;
        }
        out.push(result.email);
      }
      // The small hidden Gmail pages used to ask are closed again (unless
      // the Mail screen keeps them for its own checks).
      if (
        Services.prefs.getStringPref("core.screen.mode", "off") == "off" ||
        !Services.prefs.getBoolPref("core.screen.mail-on", false)
      ) {
        CoreMail.closeHidden(win);
      }
      if (out.length) {
        this._cacheAccounts(context, out);
      }
      return out;
    } catch (e) {
      console.error("Google accounts of a space", e);
      return [];
    }
  },

  // ---- Filtering -------------------------------------------------------

  /**
   * Drops address-bar results from other spaces, in place.
   *
   * @param {object[]} results
   * @param {number} context
   */
  filterUrlbarResults(results, context) {
    if (!this.enabled || !Array.isArray(results)) {
      return;
    }
    const { RESULT_TYPE, RESULT_SOURCE } = lazy.UrlbarShared;
    const keep = result => {
      const payload = result.payload ?? {};
      if (result.type == RESULT_TYPE.TAB_SWITCH) {
        return (payload.userContext?.id ?? payload.userContextId ?? 0) == context;
      }
      // Site search shortcuts ("yt lofi") work in every space.
      if (result.type == RESULT_TYPE.KEYWORD) {
        return true;
      }
      if (result.autofill) {
        return this._belongs("host", context, hostKey(payload.url));
      }
      if (result.source == RESULT_SOURCE.HISTORY) {
        if (result.type == RESULT_TYPE.SEARCH) {
          const term = (payload.lowerCaseSuggestion ?? payload.suggestion ?? "")
            .trim()
            .toLowerCase();
          return !term || this._belongs("search", context, term);
        }
        return !payload.url || this._belongs("url", context, urlKey(payload.url));
      }
      if (result.source == RESULT_SOURCE.BOOKMARKS && payload.url) {
        return this._belongs("bookmark", context, urlKey(payload.url));
      }
      if (result.providerName == "UrlbarProviderTopSites" && payload.url) {
        return this._belongs("host", context, hostKey(payload.url));
      }
      return true;
    };
    for (let i = results.length - 1; i >= 0; i--) {
      if (!keep(results[i])) {
        results.splice(i, 1);
      }
    }
  },

  /** The Library's history list: an array, or a Map of grouped arrays. */
  filterVisits(visits, context) {
    if (!this.enabled) {
      return visits;
    }
    const mine = visit => this._belongs("url", context, urlKey(visit.url));
    if (Array.isArray(visits)) {
      return visits.filter(mine);
    }
    if (visits instanceof Map) {
      const out = new Map();
      for (const [group, list] of visits) {
        const kept = list.filter(mine);
        if (kept.length) {
          out.set(group, kept);
        }
      }
      return out;
    }
    return visits;
  },

  // ---- Logins and form history (parent actors, shared by all windows) ----

  _actorContext(actor) {
    return actor.browsingContext?.top?.originAttributes?.userContextId ?? 0;
  },

  _patchLogins() {
    const { LoginManagerParent } = ChromeUtils.importESModule(
      "resource://gre/modules/LoginManagerParent.sys.mjs"
    );
    const proto = LoginManagerParent.prototype;
    if (proto._coreSpaces) {
      return;
    }
    proto._coreSpaces = true;
    const spaces = this;
    const filterLogins = (actor, result) => {
      try {
        if (result && Array.isArray(result.logins) && spaces.enabled) {
          const context = spaces._actorContext(actor);
          result.logins = result.logins.filter(login =>
            spaces._belongs("login", context, login.guid)
          );
        }
      } catch (e) {
        console.error("separate spaces (logins)", e);
      }
      return result;
    };
    // On page load (fill) and in the dropdown: only this space's logins.
    for (const name of ["sendLoginDataToChild", "doAutocompleteSearch"]) {
      const original = proto[name];
      proto[name] = async function (...args) {
        return filterLogins(this, await original.apply(this, args));
      };
    }
    // Remember which space a sign-in came from, for the save that follows.
    const receive = proto.receiveMessage;
    proto.receiveMessage = function (message) {
      try {
        if (/FormSubmit|PasswordEditedOrGenerated/i.test(message?.name ?? "")) {
          spaces._lastLoginContext = {
            context: spaces._actorContext(this),
            at: Date.now(),
          };
        }
      } catch (e) {
        console.error("separate spaces (logins)", e);
      }
      return receive.call(this, message);
    };
  },

  _patchFormHistory() {
    const { FormHistoryParent } = ChromeUtils.importESModule(
      "resource://gre/actors/FormHistoryParent.sys.mjs"
    );
    const proto = FormHistoryParent.prototype;
    if (proto._coreSpaces) {
      return;
    }
    proto._coreSpaces = true;
    const spaces = this;
    const formKey = (field, value) => `${field}\n${String(value).trim().toLowerCase()}`;
    const receive = proto.receiveMessage;
    proto.receiveMessage = function (message) {
      let context = 0;
      try {
        context = spaces._actorContext(this);
        if (message?.name == "FormHistory:FormSubmitEntries" && Array.isArray(message.data)) {
          for (const entry of message.data) {
            spaces._record("form", context, formKey(entry.name, entry.value));
          }
        }
      } catch (e) {
        console.error("separate spaces (forms)", e);
      }
      const result = receive.call(this, message);
      if (message?.name == "FormHistory:AutoCompleteSearchAsync" && result?.then) {
        const field = message.data?.params?.fieldname;
        return result.then(found => {
          try {
            if (found?.formHistoryEntries && spaces.enabled) {
              found.formHistoryEntries = found.formHistoryEntries.filter(entry =>
                spaces._belongs("form", context, formKey(field, entry.text))
              );
            }
          } catch (e) {
            console.error("separate spaces (forms)", e);
          }
          return found;
        });
      }
      return result;
    };
  },

  // ---- A container for every space ------------------------------------

  // Containers made for spaces (the icon and colour the browser gives them).
  _isSpaceContainer(identity) {
    return identity?.icon == "fingerprint" && identity?.color == "toolbar";
  },

  _ensuring: null,

  /**
   * Gives every space its own container. The first space keeps the default
   * one (and with it everything it is signed in to); any other space without
   * a container of its own gets a new, empty one, and its tabs move into it.
   */
  ensureContainers(win) {
    if (this._ensuring) {
      return this._ensuring;
    }
    this._ensuring = this._ensureContainers(win).finally(() => {
      this._ensuring = null;
    });
    return this._ensuring;
  },

  async _ensureContainers(win) {
    const spaces = win.gZenWorkspaces;
    if (
      !this.enabled ||
      !spaces ||
      win.PrivateBrowsingUtils.isWindowPrivate(win) ||
      spaces.privateWindowOrDisabled
    ) {
      return;
    }
    await spaces.promiseInitialized;
    // Tabs are moved into a new container: wait until they are all back.
    await win.SessionStore.promiseAllWindowsRestored;
    const CIS = win.ContextualIdentityService;
    const used = new Set();
    let defaultTaken = false;
    for (const space of spaces.getWorkspaces()) {
      const id = space.containerTabId || 0;
      const identity = id ? CIS.getPublicIdentityFromId(id) : null;
      if (identity && !used.has(id)) {
        used.add(id);
        continue;
      }
      if (!id && !defaultTaken) {
        defaultTaken = true;
        continue;
      }
      const created = CIS.create(space.name || "Space", "fingerprint", "toolbar");
      space.containerTabId = created.userContextId;
      used.add(created.userContextId);
      spaces.saveWorkspace(space);
      this._moveSpaceTabs(win, space);
    }
  },

  /** Reopens a space's tabs in its own container, in the same places. */
  _moveSpaceTabs(win, space) {
    const { gBrowser, SessionStore } = win;
    const context = space.containerTabId;
    const tabs = gBrowser.tabs.filter(
      tab =>
        tab.getAttribute("zen-workspace-id") == space.uuid &&
        !tab.hasAttribute("zen-essential") &&
        !tab.hasAttribute("zen-empty-tab") &&
        (parseInt(tab.getAttribute("usercontextid")) || 0) != context
    );
    for (const old of tabs) {
      let url = old.linkedBrowser?.currentURI?.spec;
      let title = old.label;
      try {
        const state = JSON.parse(SessionStore.getTabState(old));
        const entry = state.entries?.[(state.index || 1) - 1];
        url = entry?.url || url;
        title = entry?.title || title;
      } catch (e) {}
      if (!url || url == "about:blank") {
        url = "about:newtab";
      }
      const tab = gBrowser.addTrustedTab(url, {
        userContextId: context,
        createLazyBrowser: !old.selected,
        lazyTabTitle: title,
        skipAnimation: true,
        inBackground: true,
      });
      tab.setAttribute("zen-workspace-id", space.uuid);
      if (old.pinned) {
        gBrowser.pinTab(tab);
      }
      const group = old.group;
      if (group && !group.hasAttribute("split-view-group")) {
        gBrowser.moveTabToExistingGroup(tab, group);
      }
      gBrowser.moveTabTo(tab, { elementIndex: old.elementIndex + 1 });
      if (old.selected) {
        gBrowser.selectedTab = tab;
      }
      gBrowser.removeTab(old, { animate: false });
    }
  },

  // ---- Per window --------------------------------------------------------

  /** Records this window's page visits and filters its address bar. */
  attachWindow(win) {
    this.init();
    // Every space gets its own container, now and whenever spaces change.
    this.ensureContainers(win).catch(console.error);
    win.addEventListener("ZenWorkspaceDataChanged", () => {
      win.setTimeout(() => this.ensureContainers(win).catch(console.error), 300);
    });
    // Zen brings a space's tabs back only when the space is opened, and a
    // tab can be moved here from another space: whenever a space is shown
    // (a tab in it gets selected), any of its tabs still in another
    // container move into its own.
    let pending = false;
    win.gBrowser.tabContainer.addEventListener("TabSelect", () => {
      if (pending) {
        return;
      }
      pending = true;
      win.setTimeout(() => {
        pending = false;
        try {
          const space = win.gZenWorkspaces?.getActiveWorkspaceFromCache?.();
          if (this.enabled && space?.containerTabId > 0) {
            this._moveSpaceTabs(win, space);
          }
        } catch (e) {
          console.error("separate spaces (moving tabs)", e);
        }
      }, 200);
    });
    // Deleting a space deletes its container and that space's cookies and
    // site data with it (only containers made for spaces, and only when no
    // other space uses it).
    const spacesApi = win.gZenWorkspaces;
    if (spacesApi && !spacesApi._coreSpaces) {
      spacesApi._coreSpaces = true;
      const remove = spacesApi.removeWorkspace;
      spacesApi.removeWorkspace = async function (id, ...rest) {
        const context = this.getWorkspaces().find(space => space.uuid == id)?.containerTabId;
        const result = await remove.call(this, id, ...rest);
        try {
          const CIS = win.ContextualIdentityService;
          const identity = context ? CIS.getPublicIdentityFromId(context) : null;
          if (
            CoreSpaces._isSpaceContainer(identity) &&
            !this.getWorkspaces().some(space => space.containerTabId == context)
          ) {
            Services.clearData.deleteDataFromOriginAttributesPattern({ userContextId: context });
            CIS.remove(context);
          }
        } catch (e) {
          console.error("removing a space's container", e);
        }
        return result;
      };
    }
    win.gBrowser.addTabsProgressListener({
      // History also keeps the pages a load was redirected through (gmail.com
      // -> mail.google.com -> accounts.google.com): record those too.
      onStateChange(browser, webProgress, request, stateFlags) {
        const { STATE_STOP, STATE_IS_WINDOW } = Ci.nsIWebProgressListener;
        if (
          !webProgress?.isTopLevel ||
          !(stateFlags & STATE_STOP) ||
          !(stateFlags & STATE_IS_WINDOW) ||
          win.PrivateBrowsingUtils.isWindowPrivate(win)
        ) {
          return;
        }
        // The address the load started from. The hops in between are
        // recovered from History (see _onPageVisited).
        try {
          CoreSpaces.recordVisit(
            CoreSpaces.contextOfBrowser(browser),
            request.QueryInterface(Ci.nsIChannel).originalURI
          );
        } catch (e) {}
      },
      onLocationChange(browser, webProgress, request, location, flags) {
        if (
          webProgress?.isTopLevel &&
          !(flags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT) &&
          !win.PrivateBrowsingUtils.isWindowPrivate(win)
        ) {
          CoreSpaces.recordVisit(CoreSpaces.contextOfBrowser(browser), location);
        }
      },
    });
    const controller = win.gURLBar?.controller;
    if (controller && !controller._coreSpaces) {
      controller._coreSpaces = true;
      const notify = controller.notify;
      controller.notify = function (notification, ...params) {
        // Never in the way of the address bar: on any error, no filtering.
        try {
          if (Array.isArray(params[0]?.results)) {
            CoreSpaces.filterUrlbarResults(
              params[0].results,
              CoreSpaces.contextOfWindow(win)
            );
          }
        } catch (e) {
          console.error("separate spaces (address bar)", e);
        }
        return notify.call(this, notification, ...params);
      };
    }
  },
};
