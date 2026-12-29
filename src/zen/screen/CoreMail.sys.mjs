/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * your inbox for the sidebar screen's Mail mode. You give your
 * email and its password (for Gmail, an App Password) once in Settings; the
 * password is kept in the browser's own password store (encrypted, like your
 * saved logins), never in settings. The inbox is read with IMAP, the
 * standard way mail apps read mail, read-only: nothing is marked as read.
 * Used by the browser window (the screen) and by Settings (Connect).
 */

import { setTimeout, clearTimeout } from "resource://gre/modules/Timer.sys.mjs";

// The mail server for well-known addresses (any other can be typed in).
const SERVERS = [
  [/@(gmail|googlemail)\.com$/i, "imap.gmail.com"],
  [/@(outlook|hotmail|live|msn)\.[a-z.]+$/i, "outlook.office365.com"],
  [/@(icloud|me|mac)\.com$/i, "imap.mail.me.com"],
  [/@yahoo\.[a-z.]+$/i, "imap.mail.yahoo.com"],
  [/@aol\.com$/i, "imap.aol.com"],
  [/@(gmx)\.[a-z.]+$/i, "imap.gmx.com"],
  [/@zoho\.[a-z.]+$/i, "imap.zoho.com"],
];

// The key saved logins are stored under. Fixed on purpose: it must not
// follow the brand name, or a rename would lose saved mail passwords.
const LOGIN_REALM = "Core Mail";
const TIMEOUT = 25 * 1000;

// "=?UTF-8?B?…?=" and "=?ISO-8859-1?Q?…?=" in mail headers.
function decodeWords(text) {
  return text
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (m, charset, kind, data) => {
      try {
        let bytes;
        if (kind.toUpperCase() == "B") {
          bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        } else {
          const raw = data.replace(/_/g, " ").replace(/=([0-9a-f]{2})/gi, (x, h) => String.fromCharCode(parseInt(h, 16)));
          bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
        }
        return new TextDecoder(charset).decode(bytes);
      } catch (e) {
        return m;
      }
    });
}

// One header's value from raw header bytes (as a "binary" string).
function header(raw, name) {
  const unfolded = raw.replace(/\r?\n[ \t]+/g, " ");
  const m = unfolded.match(new RegExp(`^${name}:[ \\t]*(.*)$`, "im"));
  if (!m) {
    return "";
  }
  // 8-bit text is UTF-8 most of the time.
  let value = m[1];
  try {
    value = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(value, c => c.charCodeAt(0)));
  } catch (e) {}
  return decodeWords(value).trim();
}

function senderName(from) {
  const named = from.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  if (named) {
    return named[1].trim() || named[2].trim();
  }
  return from.replace(/[<>]/g, "").trim();
}

const quote = text => `"${String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const toBinary = text => String.fromCharCode(...new TextEncoder().encode(text));

/** A small IMAP conversation: send a command, wait for its tagged answer. */
class Connection {
  #transport = null;
  #input = null;
  #output = null;
  #buffer = "";
  #waiter = null;
  #closed = false;
  #tag = 0;

  open(host, port, tls) {
    const sts = Cc["@mozilla.org/network/socket-transport-service;1"].getService(Ci.nsISocketTransportService);
    this.#transport = sts.createTransport(tls ? ["ssl"] : [], host, port, null, null);
    this.#output = this.#transport.openOutputStream(0, 0, 0);
    const raw = this.#transport.openInputStream(0, 0, 0);
    this.#input = Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
    this.#input.setInputStream(raw);
    const asyncIn = raw.QueryInterface(Ci.nsIAsyncInputStream);
    const pump = {
      onInputStreamReady: stream => {
        try {
          const n = stream.available();
          if (n) {
            const bytes = this.#input.readByteArray(n);
            for (let i = 0; i < bytes.length; i += 0x4000) {
              this.#buffer += String.fromCharCode(...bytes.slice(i, i + 0x4000));
            }
            this.#wake();
          }
          asyncIn.asyncWait(pump, 0, 0, Services.tm.mainThread);
        } catch (e) {
          this.#closed = e;
          this.#wake();
        }
      },
    };
    asyncIn.asyncWait(pump, 0, 0, Services.tm.mainThread);
  }

  #wake() {
    const waiter = this.#waiter;
    this.#waiter = null;
    waiter?.();
  }

  async #until(test) {
    for (;;) {
      const found = test(this.#buffer);
      if (found) {
        return found;
      }
      if (this.#closed) {
        throw new Error("closed");
      }
      await new Promise(resolve => (this.#waiter = resolve));
    }
  }

  /** The server's greeting ("* OK …"). */
  async greeting() {
    const line = await this.#until(b => (b.indexOf("\r\n") >= 0 ? b.slice(0, b.indexOf("\r\n")) : null));
    this.#buffer = this.#buffer.slice(line.length + 2);
    if (!/^\* (OK|PREAUTH)/i.test(line)) {
      throw new Error("greeting");
    }
  }

  /** Sends one command; returns {status, text} (text: everything before the tagged line). */
  async command(text) {
    const tag = `ba${++this.#tag}`;
    const line = toBinary(`${tag} ${text}\r\n`);
    this.#output.write(line, line.length);
    const re = new RegExp(`(^|\\r\\n)${tag} (OK|NO|BAD)([^\\r]*)\\r\\n`, "i");
    const m = await this.#until(b => b.match(re));
    const end = m.index + m[0].length;
    const body = this.#buffer.slice(0, m.index);
    this.#buffer = this.#buffer.slice(end);
    return { status: m[2].toUpperCase(), info: m[3].trim(), text: body };
  }

  close() {
    try {
      this.#transport?.close(Cr.NS_OK);
    } catch (e) {}
  }
}

// Gmail's short list of unread mail (its "atom" feed): a small fixed format.
const decodeXml = text =>
  String(text ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
const xmlTag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decodeXml(m[1]) : "";
};
function parseFeed(text) {
  if (!/<feed[\s>]/i.test(text || "")) {
    return null;
  }
  const head = text.split(/<entry[\s>]/i)[0];
  const email = (`${xmlTag(head, "title")} ${xmlTag(head, "tagline")}`.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/) || [])[0] || "";
  const entries = [...text.matchAll(/<entry[\s>]([\s\S]*?)<\/entry>/gi)].map(([, xml]) => {
    const author = (xml.match(/<author[\s>]([\s\S]*?)<\/author>/i) || [])[1] || "";
    return {
      id: xmlTag(xml, "id") || (xml.match(/<link[^>]*href=["']([^"']+)/i) || [])[1] || "",
      from: xmlTag(author, "name") || xmlTag(author, "email"),
      subject: xmlTag(xml, "title") || "(no subject)",
    };
  });
  return { email, unread: parseInt(xmlTag(head, "fullcount")) || entries.length, entries };
}

let actorRegistered = false;

export const CoreMail = {
  /** Lets the browser ask open Gmail tabs for their unread mail. */
  init() {
    if (actorRegistered) {
      return;
    }
    actorRegistered = true;
    try {
      const test = Services.prefs.getStringPref(this.PREF_TEST_ORIGIN, "");
      ChromeUtils.registerWindowActor("CoreGmail", {
        child: { esModuleURI: "resource:///modules/zen/screen/CoreGmailChild.sys.mjs" },
        // (Address patterns have no port: the test page's host alone.)
        matches: ["https://mail.google.com/*", ...(test ? [`${new URL(test).protocol}//${new URL(test).hostname}/*`] : [])],
        allFrames: false,
        // Web pages run in "web" processes: the helper may live there.
        safeForUntrustedWebProcess: true,
      });
    } catch (e) {
      // Already there (another window registered it first).
    }
  },

  /**
   * Every Gmail you are signed into, in every space (each space keeps its
   * own sign-ins): [{email, unread, entries}]. Open Gmail tabs first, then
   * a hidden page in each space's container.
   */
  async allAccounts(win) {
    const found = [];
    const add = account => {
      if (account?.email && !found.some(a => a.email == account.email)) {
        found.push(account);
      }
    };
    for (const account of await this.fromTabs(win)) {
      if (account.entries) {
        add(account);
      }
    }
    const test = Services.prefs.getStringPref(this.PREF_TEST_ORIGIN, "");
    const page = test ? `${test}/robots.txt` : "https://mail.google.com/robots.txt";
    const contexts = [];
    for (const tab of win.gBrowser.tabs) {
      const url = tab.linkedBrowser?.currentURI?.spec || "";
      if (/mail\.google\.com/.test(url) || /gmail/i.test(tab.label)) {
        contexts.push(tab.userContextId || 0);
      }
    }
    contexts.push(...this.contextsOf(win));
    // Each space can have several Gmail accounts signed in (Gmail numbers
    // them 0, 1, 2…): ask for each until one repeats or does not answer.
    const perSpace = async ctx => {
      const accounts = [];
      for (let u = 0; u < this.MAX_ACCOUNTS; u++) {
        const result = await this._readHidden(win, page, ctx, u);
        if (!result || accounts.some(a => a.email == result.email)) {
          break;
        }
        accounts.push(result);
      }
      return accounts;
    };
    (await Promise.all([...new Set(contexts)].map(perSpace))).flat().forEach(add);
    return found;
  },

  /** The containers of every space in a browser window (and the default one). */
  contextsOf(win) {
    const ids = [0];
    try {
      for (const space of win.gZenWorkspaces.getWorkspaces()) {
        ids.push(space.containerTabId || 0);
      }
    } catch (e) {}
    return [...new Set(ids)];
  },

  /** Closes this window's hidden Gmail pages (and the processes behind them). */
  closeHidden(win) {
    const pages = this._hidden.get(win);
    if (!pages) {
      return;
    }
    for (const browser of pages.values()) {
      try {
        browser.remove();
      } catch (e) {}
    }
    pages.clear();
  },

  // One hidden page per window and container, kept for the next checks.
  _hidden: new WeakMap(),

  async _readHidden(win, page, ctx, u = 0) {
    let pages = this._hidden.get(win);
    if (!pages) {
      pages = new Map();
      this._hidden.set(win, pages);
    }
    let browser = pages.get(ctx);
    if (!browser?.isConnected) {
      browser = win.document.createXULElement("browser");
      for (const [name, value] of Object.entries({
        type: "content",
        remote: "true",
        maychangeremoteness: "true",
        disableglobalhistory: "true",
        nodefaultsrc: "true",
        usercontextid: String(ctx),
        "aria-hidden": "true",
      })) {
        browser.setAttribute(name, value);
      }
      browser.style.cssText = "position:fixed;left:-10000px;top:0;width:10px;height:10px;visibility:hidden;pointer-events:none";
      win.document.documentElement.append(browser);
      pages.set(ctx, browser);
      win.addEventListener("unload", () => browser.remove(), { once: true });
    }
    const ready = () => {
      try {
        return browser.currentURI?.spec == page && browser.browsingContext?.currentWindowGlobal;
      } catch (e) {
        return null;
      }
    };
    if (!ready()) {
      browser.loadURI(Services.io.newURI(page), {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
      for (let i = 0; i < 100 && !ready(); i++) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }
    const wgp = ready();
    if (!wgp) {
      return null;
    }
    try {
      const answer = await Promise.race([
        wgp.getActor("CoreGmail").sendQuery("Read", { u }),
        new Promise(resolve => setTimeout(resolve, 8000, null)),
      ]);
      const feed = answer && parseFeed(answer.feed);
      return feed?.email ? { email: feed.email, unread: feed.unread, entries: feed.entries } : null;
    } catch (e) {
      return null;
    }
  },

  /**
   * The Gmail open in this window's tabs (any space), signed in as you:
   * [{email, unread, entries (newest first; empty if only the count is known)}].
   */
  async fromTabs(win) {
    this.init();
    const found = [];
    for (const tab of win.gBrowser.tabs) {
      let host = "";
      try {
        host = tab.linkedBrowser?.currentURI?.host;
      } catch (e) {}
      const test = Services.prefs.getStringPref(this.PREF_TEST_ORIGIN, "");
      let prePath = "";
      try {
        prePath = tab.linkedBrowser?.currentURI?.prePath;
      } catch (e) {}
      const isGmail = host == "mail.google.com" || (test && prePath == test);
      const wgp = isGmail && tab.linkedBrowser.browsingContext?.currentWindowGlobal;
      if (!wgp) {
        continue;
      }
      try {
        const answer = await Promise.race([
          wgp.getActor("CoreGmail").sendQuery("Read"),
          new Promise(resolve => setTimeout(resolve, 8000, null)),
        ]);
        if (!answer) {
          continue;
        }
        const feed = parseFeed(answer.feed);
        const email = feed?.email || answer.email;
        if (!email || found.some(f => f.email == email)) {
          continue;
        }
        found.push(
          feed
            ? { email, unread: feed.unread, entries: feed.entries }
            : { email, unread: answer.titleCount ?? 0, entries: null }
        );
      } catch (e) {}
    }
    return found;
  },

  // The inbox the screen watches: {"email", "host", "port", "tls"}. The
  // password is in the password store, not here.
  PREF_ACCOUNT: "core.screen.mail.account",
  // Which Gmail the screen watches when several are signed in (its email;
  // "*" for all of them; empty for the first one found).
  PREF_GMAIL: "core.screen.mail.gmail",
  // Only for tests: another address treated as Gmail (a local test page).
  PREF_TEST_ORIGIN: "core.screen.mail.test-origin",
  // Gmail accounts tried per space.
  MAX_ACCOUNTS: 5,
  // The container (space) where Gmail answered last time.
  APP_PASSWORDS: "https://myaccount.google.com/apppasswords",

  serverFor(email) {
    return SERVERS.find(([re]) => re.test(email))?.[1] ?? "";
  },

  account(prefs = Services.prefs) {
    try {
      const value = JSON.parse(prefs.getStringPref(this.PREF_ACCOUNT, "") || "null");
      return value?.email && value?.host ? value : null;
    } catch (e) {
      return null;
    }
  },

  /* ---- the password store ---- */

  _origin(account) {
    return `imap://${account.host}`;
  },

  async password(account) {
    try {
      const logins = await Services.logins.searchLoginsAsync({
        origin: this._origin(account),
        httpRealm: LOGIN_REALM,
      });
      return logins.find(l => l.username == account.email)?.password ?? "";
    } catch (e) {
      return "";
    }
  },

  async _storePassword(account, password) {
    const origin = this._origin(account);
    const logins = await Services.logins.searchLoginsAsync({ origin, httpRealm: LOGIN_REALM });
    for (const login of logins) {
      Services.logins.removeLogin(login);
    }
    const info = Cc["@mozilla.org/login-manager/loginInfo;1"].createInstance(Ci.nsILoginInfo);
    info.init(origin, null, LOGIN_REALM, account.email, password, "", "");
    await Services.logins.addLoginAsync(info);
  },

  /** Saves the inbox and its password (after checking they work). */
  async connect({ email, password, host, port = 993, tls = true }) {
    email = String(email).trim();
    host = String(host || this.serverFor(email)).trim();
    const account = { email, host, port: Number(port) || 993, tls: tls !== false };
    const result = await this.check(account, password);
    if (result.ok) {
      await this._storePassword(account, password);
      Services.prefs.setStringPref(this.PREF_ACCOUNT, JSON.stringify(account));
    }
    return result;
  },

  /** Forgets the inbox and removes its password. */
  async disconnect() {
    const account = this.account();
    if (account) {
      try {
        const logins = await Services.logins.searchLoginsAsync({ origin: this._origin(account), httpRealm: LOGIN_REALM });
        for (const login of logins) {
          Services.logins.removeLogin(login);
        }
      } catch (e) {}
    }
    Services.prefs.clearUserPref(this.PREF_ACCOUNT);
  },

  /**
   * The inbox's unread mail: {ok, unread, entries: [{id, from, subject}]}
   * (newest first), or {ok: false, error: "password" | "server" | "network"}.
   */
  async check(account = this.account(), password = null) {
    if (!account) {
      return { ok: false, error: "none" };
    }
    password ??= await this.password(account);
    if (!password) {
      return { ok: false, error: "password" };
    }
    const connection = new Connection();
    let timer;
    const timeout = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT);
    });
    try {
      return await Promise.race([this._talk(connection, account, password), timeout]);
    } catch (e) {
      return { ok: false, error: e?.message == "password" ? "password" : e?.message == "server" ? "server" : "network" };
    } finally {
      clearTimeout(timer);
      connection.close();
    }
  },

  async _talk(connection, account, password) {
    connection.open(account.host, account.port, account.tls);
    await connection.greeting();
    const login = await connection.command(`LOGIN ${quote(account.email)} ${quote(password)}`);
    if (login.status != "OK") {
      throw new Error("password");
    }
    // Read-only: looking does not mark anything as read.
    const box = await connection.command("EXAMINE INBOX");
    if (box.status != "OK") {
      throw new Error("server");
    }
    const search = await connection.command("UID SEARCH UNSEEN");
    if (search.status != "OK") {
      throw new Error("server");
    }
    const uids = (search.text.match(/^\* SEARCH([\d ]*)/im)?.[1] ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(Number)
      .sort((a, b) => b - a);
    const entries = [];
    const latest = uids.slice(0, 10);
    if (latest.length) {
      const fetch = await connection.command(`UID FETCH ${latest.join(",")} (UID BODY.PEEK[HEADER.FIELDS (FROM SUBJECT)])`);
      const re = /\* \d+ FETCH \(([^{]*)\{(\d+)\}\r\n/g;
      let m;
      while ((m = re.exec(fetch.text))) {
        const uid = m[1].match(/UID (\d+)/i)?.[1] ?? "";
        const raw = fetch.text.slice(re.lastIndex, re.lastIndex + Number(m[2]));
        re.lastIndex += Number(m[2]);
        entries.push({
          id: `${account.email}:${uid}`,
          uid: Number(uid),
          from: senderName(header(raw, "From")),
          subject: header(raw, "Subject") || "(no subject)",
        });
      }
      entries.sort((a, b) => b.uid - a.uid);
    }
    await connection.command("LOGOUT").catch(() => {});
    return { ok: true, unread: uids.length, entries };
  },
};
