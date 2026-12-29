/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Shield: native ad, tracker, annoyance and fingerprint
 * protection, built into the browser the way Brave does it.
 *
 *  - Brave's adblock-rust engine runs natively (libcore_shield_engine)
 *    and checks every request before it leaves the browser.
 *  - Per-site cosmetic rules and uBlock Origin / Brave scriptlets (which
 *    remove YouTube's ads from the player data) are applied by
 *    CoreShieldChild.mjs before the page's own scripts run.
 *  - Trackers additionally use Firefox's Enhanced Tracking Protection, and
 *    fingerprinting uses Firefox's fingerprint randomization.
 *
 * Prefs (Settings > Native Plugins > Shield):
 *  core.shield.enabled          on / off
 *  core.shield.level            "balanced" | "strict"
 *  core.shield.ads              block ads (YouTube included)
 *  core.shield.trackers         block trackers
 *  core.shield.annoyances       block cookie banners and pop-ups
 *  core.shield.fingerprinting   randomize the fingerprint
 *  core.shield.allowlist        sites where Shield is off (comma list)
 */

import { BRAND_NAME } from "chrome://browser/content/zen-components/CoreBrand.sys.mjs";
import { clearTimeout, setTimeout } from "resource://gre/modules/Timer.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  ctypes: "resource://gre/modules/ctypes.sys.mjs",
});

const PREFIX = "core.shield.";
const ENGINE_LIB = "core_shield_engine";
const SHARED_PREFIX = "CoreShield:";
const LIBRARY_KEY = SHARED_PREFIX + "library";
const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000;

const BLOCK = 1;
const REDIRECT = 8;
const REWRITE = 16;

// [file, trusted, url]. Trusted lists (uBlock Origin's own) may use trusted
// scriptlets, exactly like in uBlock Origin and Brave.
const UBO = "https://ublockorigin.github.io/uAssets";
const LISTS = {
  base: [
    ["ubo-unbreak", true, `${UBO}/filters/unbreak.txt`],
    ["brave-unbreak", false, "https://raw.githubusercontent.com/brave/adblock-lists/master/brave-unbreak.txt"],
  ],
  ads: [
    // Built into the browser, never downloaded: YouTube with no ads and no
    // ad-blocker wall (3 Dec 2026).
    ["core-youtube", true, null],
    ["ubo-filters", true, `${UBO}/filters/filters.txt`],
    ["ubo-quick-fixes", true, `${UBO}/filters/quick-fixes.txt`],
    ["ubo-badware", true, `${UBO}/filters/badware.txt`],
    ["easylist", false, "https://easylist.to/easylist/easylist.txt"],
  ],
  trackers: [
    ["ubo-privacy", true, `${UBO}/filters/privacy.txt`],
    ["easyprivacy", false, "https://easylist.to/easylist/easyprivacy.txt"],
    // A plain list of domains: turned into "||domain^" rules (see
    // #domainListAsRules), or short names like "t.co" would match any address
    // that merely contains them.
    ["peter-lowe", false, "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=nohtml&showintro=0&mimetype=plaintext", "domains"],
  ],
  annoyances: [
    ["ubo-annoyances-cookies", true, `${UBO}/filters/annoyances-cookies.txt`],
    ["ubo-annoyances-others", true, `${UBO}/filters/annoyances-others.txt`],
    ["easylist-cookies", false, `${UBO}/thirdparties/easylist-cookies.txt`],
  ],
};

// Extra fingerprint protections for Strict, on top of Firefox's defaults
// (which already randomize canvas per site and per session).
const STRICT_FINGERPRINT_TARGETS = [
  "+CanvasRandomization",
  "+WebGLRandomization",
  "+WebGLVendorSanitize",
  "+WebGLRendererConstant",
  "+AudioContext",
  "+FontVisibilityRestrictGenerics",
  "+MediaDevices",
  "+NetworkConnection",
  "+DeviceSensors",
  "+Gamepad",
].join(",");
const BALANCED_FINGERPRINT_TARGETS =
  "+CanvasRandomization,+WebGLRandomization,+WebGLVendorSanitize";

const TYPES = (() => {
  const P = Ci.nsIContentPolicy;
  return new Map([
    [P.TYPE_DOCUMENT, "document"],
    [P.TYPE_SUBDOCUMENT, "sub_frame"],
    [P.TYPE_SCRIPT, "script"],
    [P.TYPE_IMAGE, "image"],
    [P.TYPE_IMAGESET, "image"],
    [P.TYPE_STYLESHEET, "stylesheet"],
    [P.TYPE_FONT, "font"],
    [P.TYPE_MEDIA, "media"],
    [P.TYPE_OBJECT, "object"],
    [P.TYPE_XMLHTTPREQUEST, "xmlhttprequest"],
    [P.TYPE_FETCH, "xmlhttprequest"],
    [P.TYPE_WEBSOCKET, "websocket"],
    [P.TYPE_PING, "ping"],
    [P.TYPE_BEACON, "ping"],
    [P.TYPE_CSP_REPORT, "csp_report"],
  ]);
})();

function bool(name, fallback = true) {
  return Services.prefs.getBoolPref(PREFIX + name, fallback);
}

/** Path of a file shipped in the app's core folder (a plain folder, also in a packaged app). */
function appPath(...parts) {
  return PathUtils.join(Services.dirsvc.get("XCurProcD", Ci.nsIFile).path, "core", ...parts);
}

/** The native engine (adblock-rust), through its C interface. */
class NativeEngine {
  #lib;
  #fn = {};
  #engine = null;

  constructor() {
    const { ctypes } = lazy;
    this.#lib = ctypes.open(appPath(ctypes.libraryName(ENGINE_LIB)));
    const P = ctypes.voidptr_t;
    const S = ctypes.char.ptr;
    const declare = (name, ret, ...args) => {
      this.#fn[name] = this.#lib.declare(name, ctypes.default_abi, ret, ...args);
    };
    declare("bas_string_free", ctypes.void_t, S);
    declare("bas_filter_set_new", P);
    declare("bas_filter_set_add_file", ctypes.int64_t, P, S, ctypes.bool);
    declare("bas_filter_set_add_text", ctypes.void_t, P, S);
    declare("bas_engine_from_filter_set", P, P);
    declare("bas_engine_new", P);
    declare("bas_engine_free", ctypes.void_t, P);
    declare("bas_engine_use_resources_file", ctypes.bool, P, S);
    declare("bas_engine_save", ctypes.bool, P, S);
    declare("bas_engine_load", ctypes.bool, P, S);
    declare("bas_engine_check", ctypes.int32_t, P, S, S, S, S.ptr);
    declare("bas_engine_cosmetic", S, P, S);
    declare("bas_engine_hidden_class_id", S, P, S, S, S);
  }

  #take(ptr) {
    if (ptr.isNull()) {
      return null;
    }
    const value = ptr.readString();
    this.#fn.bas_string_free(ptr);
    return value;
  }

  /** @returns {number} rules (lines) read */
  build(lists, userRules) {
    const set = this.#fn.bas_filter_set_new();
    let lines = 0;
    for (const [path, trusted] of lists) {
      lines += Math.max(0, Number(this.#fn.bas_filter_set_add_file(set, path, trusted)));
    }
    if (userRules) {
      this.#fn.bas_filter_set_add_text(set, userRules);
    }
    this.#replace(this.#fn.bas_engine_from_filter_set(set));
    return lines;
  }

  load(path) {
    const engine = this.#fn.bas_engine_new();
    if (!this.#fn.bas_engine_load(engine, path)) {
      this.#fn.bas_engine_free(engine);
      return false;
    }
    this.#replace(engine);
    return true;
  }

  save(path) {
    return !!this.#engine && this.#fn.bas_engine_save(this.#engine, path);
  }

  useResources(path) {
    return !!this.#engine && this.#fn.bas_engine_use_resources_file(this.#engine, path);
  }

  #replace(engine) {
    if (this.#engine) {
      this.#fn.bas_engine_free(this.#engine);
    }
    this.#engine = engine;
  }

  check(url, sourceURL, type) {
    if (!this.#engine) {
      return { flags: 0 };
    }
    const extra = new (lazy.ctypes.char.ptr)();
    const flags = this.#fn.bas_engine_check(
      this.#engine,
      url,
      sourceURL,
      type,
      extra.address()
    );
    return { flags, extra: this.#take(extra) };
  }

  cosmetic(url) {
    if (!this.#engine) {
      return null;
    }
    const json = this.#take(this.#fn.bas_engine_cosmetic(this.#engine, url));
    return json ? JSON.parse(json) : null;
  }

  hiddenClassIdSelectors(classes, ids, exceptions) {
    if (!this.#engine) {
      return [];
    }
    const json = this.#take(
      this.#fn.bas_engine_hidden_class_id(
        this.#engine,
        JSON.stringify(classes),
        JSON.stringify(ids),
        JSON.stringify(exceptions)
      )
    );
    return json ? JSON.parse(json) : [];
  }
}

/**
 * The scriptlet library each page process compiles ahead of time: every
 * scriptlet function, and a call table. Running it in a page returns a
 * function that runs the page's scriptlets: ([[name, args], ...]) => void.
 */
async function buildScriptletLibrary(resourcesPath) {
  const resources = JSON.parse(await IOUtils.readUTF8(resourcesPath));
  const sources = [];
  const callable = [];
  const decoder = new TextDecoder();
  for (const r of resources) {
    const mime = r.kind?.mime;
    if (mime != "application/javascript" && mime != "fn/javascript") {
      continue;
    }
    const source = decoder.decode(
      Uint8Array.from(atob(r.content), c => c.charCodeAt(0))
    );
    const name = /^function\s+([^\(\)\{\}\s]+)\s*\(/.exec(source)?.[1];
    if (!name && !/^class\s/.test(source)) {
      continue;
    }
    sources.push(source);
    if (name && mime == "application/javascript") {
      callable.push(name);
    }
  }
  return `(function () {
${sources.join("\n")}
const table = { ${[...new Set(callable)].join(", ")} };
return function coreShieldRun(calls) {
  for (const [name, args] of calls) {
    try { table[name](...args); } catch (e) {}
  }
};
})()`;
}

/** Turns adblock-rust's injected script into [[function, args], ...]. */
function parseScriptletCalls(script) {
  const calls = [];
  const re = /^try \{\n([\s\S]*?)\n\} catch \( e \) \{ \}$/gm;
  for (const [, expression] of script.matchAll(re)) {
    const m = /^([^\(\)\{\}\s]+)\(([\s\S]*)\)$/.exec(expression.trim());
    if (!m) {
      continue;
    }
    try {
      calls.push([m[1], JSON.parse(`[${m[2]}]`)]);
    } catch (e) {}
  }
  return calls;
}

class CoreShieldService {
  #initialized = false;
  #engine = null;
  #ready = false;
  #rules = 0;
  #building = null;
  #blocked = 0;
  #allowlist = new Set();
  #published = new Map();
  #applying = false;

  get enabled() {
    return bool("enabled");
  }

  get level() {
    return Services.prefs.getStringPref(PREFIX + "level", "balanced");
  }

  get #filtering() {
    return this.enabled && (bool("ads") || bool("trackers") || bool("annoyances", false));
  }

  init() {
    if (this.#initialized) {
      return;
    }
    this.#initialized = true;
    Services.prefs.addObserver(PREFIX, this);
    this.#readAllowlist();
    ChromeUtils.registerWindowActor("CoreShield", {
      parent: {
        esModuleURI: "resource:///modules/zen/shield/CoreShieldParent.sys.mjs",
      },
      child: {
        esModuleURI: "resource:///modules/zen/shield/CoreShieldChild.sys.mjs",
        events: {
          DOMDocElementInserted: { capture: true },
          DOMContentLoaded: {},
        },
      },
      matches: ["http://*/*", "https://*/*"],
      allFrames: true,
      // The parent side only answers read-only questions (rules for a URL,
      // selectors for class names), so pages' processes may use it.
      safeForUntrustedWebProcess: true,
    });
    // Every page process compiles the scriptlet library as soon as it starts.
    Services.ppmm.loadProcessScript(
      "resource:///modules/zen/shield/CoreShieldProcess.js",
      true
    );
    Services.obs.addObserver(this, "http-on-modify-request");
    // The site panel's Protections switch (Firefox's per-site tracking
    // protection exception) also turns Shield off for that site.
    Services.obs.addObserver(this, "perm-changed");
    this.#removeOldExtensionEngine();
    this.apply();
    this.#scheduleListUpdate();
  }

  observe(subject, topic, data) {
    if (topic == "nsPref:changed") {
      if (data == PREFIX + "allowlist") {
        this.#readAllowlist();
      } else if (
        ![PREFIX + "lists-updated", PREFIX + "rules", PREFIX + "farbling"].includes(data)
      ) {
        this.apply();
      }
    } else if (topic == "http-on-modify-request") {
      this.#onRequest(subject);
    } else if (topic == "perm-changed") {
      try {
        const type = subject?.QueryInterface(Ci.nsIPermission).type;
        if (type == "trackingprotection" || type == "trackingprotection-pb") {
          this.#protectionOff.clear();
        }
      } catch (e) {
        this.#protectionOff.clear();
      }
    }
  }

  /* ---- settings ---------------------------------------------------- */

  apply() {
    if (this.#applying) {
      return;
    }
    this.#applying = true;
    try {
      const on = this.enabled;
      const strict = this.level == "strict";
      this.#applyTrackers(on && bool("trackers"), strict);
      this.#applyFingerprinting(on && bool("fingerprinting"), strict);
    } finally {
      this.#applying = false;
    }
    this.#rebuild().catch(e => console.error("Shield: engine", e));
  }

  #applyTrackers(on, strict) {
    const p = Services.prefs;
    if (!on) {
      p.setStringPref("browser.contentblocking.category", "standard");
      return;
    }
    if (strict) {
      p.setStringPref("browser.contentblocking.category", "strict");
    } else {
      p.setStringPref("browser.contentblocking.category", "custom");
      p.setBoolPref("privacy.trackingprotection.enabled", true);
      p.setBoolPref("privacy.trackingprotection.pbmode.enabled", true);
      p.setBoolPref("privacy.trackingprotection.socialtracking.enabled", true);
      p.setBoolPref("privacy.trackingprotection.cryptomining.enabled", true);
      p.setBoolPref("privacy.trackingprotection.fingerprinting.enabled", true);
      // Total Cookie Protection.
      p.setIntPref("network.cookie.cookieBehavior", 5);
    }
    // Remove tracking parameters from links (fbclid, utm_*, ...).
    p.setBoolPref("privacy.query_stripping.enabled", true);
    p.setBoolPref("privacy.query_stripping.enabled.pbmode", true);
    // Send only the site name, not the full page, to other sites.
    p.setIntPref("network.http.referer.XOriginTrimmingPolicy", strict ? 2 : 1);
    p.setBoolPref("privacy.globalprivacycontrol.enabled", true);
  }

  #applyFingerprinting(on, strict) {
    const p = Services.prefs;
    p.setBoolPref("privacy.fingerprintingProtection", on);
    p.setBoolPref("privacy.fingerprintingProtection.pbmode", on);
    // Like Brave: CPU cores, audio and plugins also differ per site.
    p.setBoolPref(PREFIX + "farbling", on);
    p.setStringPref(
      "privacy.fingerprintingProtection.overrides",
      on ? (strict ? STRICT_FINGERPRINT_TARGETS : BALANCED_FINGERPRINT_TARGETS) : ""
    );
  }

  #readAllowlist() {
    this.#allowlist = new Set(
      Services.prefs
        .getStringPref(PREFIX + "allowlist", "")
        .split(",")
        .map(s => s.trim().toLowerCase())
        .filter(Boolean)
    );
  }

  isSiteAllowed(host) {
    host = (host || "").replace(/^www\./, "").toLowerCase();
    for (const site of this.#allowlist) {
      if (host == site || host.endsWith("." + site)) {
        return true;
      }
    }
    return this.#siteProtectionOff(host);
  }

  // Protections turned off for the site in its site panel (Firefox keeps a
  // "trackingprotection" exception for it): Shield stays out of it too, so
  // a site that does not work with protections works like in any browser
  // (sign-ins that check the device, 19 Nov). Cached; cleared on changes.
  #protectionOff = new Map();
  #siteProtectionOff(host) {
    if (!host) {
      return false;
    }
    let off = this.#protectionOff.get(host);
    if (off === undefined) {
      off = false;
      try {
        for (const candidate of [host, "www." + host]) {
          const principal = Services.scriptSecurityManager.createContentPrincipalFromOrigin(`https://${candidate}`);
          if (
            Services.perms.testExactPermissionFromPrincipal(principal, "trackingprotection") == Services.perms.ALLOW_ACTION ||
            Services.perms.testExactPermissionFromPrincipal(principal, "trackingprotection-pb") == Services.perms.ALLOW_ACTION
          ) {
            off = true;
            break;
          }
        }
      } catch (e) {}
      if (this.#protectionOff.size > 500) {
        this.#protectionOff.clear();
      }
      this.#protectionOff.set(host, off);
    }
    return off;
  }

  /* ---- the engine -------------------------------------------------- */

  #profileDir(...parts) {
    return PathUtils.join(PathUtils.profileDir, "core-shield", ...parts);
  }

  /**
   * A list of plain domain names, as blocking rules for those domains (and
   * their subdomains) only.
   */
  async #domainListAsRules(name, path) {
    const out = this.#profileDir("lists", `${name}.rules.txt`);
    const source = await IOUtils.stat(path);
    try {
      const built = await IOUtils.stat(out);
      if (built.lastModified >= source.lastModified) {
        return out;
      }
    } catch (e) {}
    const rules = new Set();
    for (let line of (await IOUtils.readUTF8(path)).split(/\r?\n/)) {
      line = line.trim();
      if (!line || /^[![#]/.test(line)) {
        continue;
      }
      // "0.0.0.0 example.com", "*.example.com", "||example.com^" or "example.com"
      line = line.split(/\s+/).pop().replace(/^\|\|/, "").replace(/\^.*$/, "").replace(/^\*\./, "");
      if (/^[a-z0-9.-]+\.[a-z0-9-]+$/i.test(line)) {
        rules.add(`||${line.toLowerCase()}^`);
      }
    }
    await IOUtils.makeDirectory(this.#profileDir("lists"), { ignoreExisting: true });
    await IOUtils.writeUTF8(out, [...rules].join("\n") + "\n");
    return out;
  }

  async #listPath(name) {
    const updated = this.#profileDir("lists", `${name}.txt`);
    if (await IOUtils.exists(updated)) {
      return updated;
    }
    return appPath("lists", `${name}.txt`);
  }

  #chosenLists() {
    const chosen = [...LISTS.base];
    if (bool("ads")) {
      chosen.push(...LISTS.ads);
    }
    if (bool("trackers")) {
      chosen.push(...LISTS.trackers);
    }
    if (bool("annoyances", false) || this.level == "strict") {
      chosen.push(...LISTS.annoyances);
    }
    return chosen;
  }

  async #rebuild() {
    // One build at a time; the latest settings win.
    const previous = this.#building;
    const build = (async () => {
      await previous?.catch(() => {});
      if (!this.#filtering) {
        this.#ready = false;
        return;
      }
      this.#engine ??= new NativeEngine();
      const lists = [];
      const stamp = [Services.appinfo.appBuildID];
      for (const [name, trusted, , format] of this.#chosenLists()) {
        let path = await this.#listPath(name);
        if (format == "domains") {
          path = await this.#domainListAsRules(name, path);
        }
        const info = await IOUtils.stat(path);
        lists.push([path, trusted]);
        stamp.push(`${name}:${info.size}:${info.lastModified}`);
      }
      const userRules = Services.prefs.getStringPref(PREFIX + "custom-rules", "");
      stamp.push(userRules);
      const key = await this.#hash(stamp.join("|"));
      const cache = this.#profileDir(`engine-${key}.dat`);
      if (!(await IOUtils.exists(cache)) || !this.#engine.load(cache)) {
        this.#rules = this.#engine.build(lists, userRules);
        await IOUtils.makeDirectory(this.#profileDir(), { ignoreExisting: true });
        // Old caches go; the new one makes the next start instant.
        for (const child of await IOUtils.getChildren(this.#profileDir())) {
          if (/engine-.*\.dat$/.test(child)) {
            await IOUtils.remove(child, { ignoreAbsent: true });
          }
        }
        this.#engine.save(cache);
        Services.prefs.setIntPref(PREFIX + "rules", this.#rules);
      } else {
        this.#rules = Services.prefs.getIntPref(PREFIX + "rules", 0);
      }
      const resources = appPath("resources.json");
      this.#engine.useResources(resources);
      if (!Services.ppmm.sharedData.has(LIBRARY_KEY)) {
        Services.ppmm.sharedData.set(LIBRARY_KEY, await buildScriptletLibrary(resources));
        Services.ppmm.sharedData.flush();
      }
      this.#ready = true;
    })();
    this.#building = build;
    return build;
  }

  async #hash(text) {
    const hasher = Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
    hasher.init(Ci.nsICryptoHash.SHA256);
    const bytes = new TextEncoder().encode(text);
    hasher.update(bytes, bytes.length);
    return Array.from(hasher.finish(false), c => c.charCodeAt(0).toString(16).padStart(2, "0"))
      .join("")
      .slice(0, 16);
  }

  /* ---- network ----------------------------------------------------- */

  #onRequest(subject) {
    if (!this.#ready) {
      return;
    }
    let channel;
    try {
      channel = subject.QueryInterface(Ci.nsIHttpChannel);
    } catch (e) {
      return;
    }
    const loadInfo = channel.loadInfo;
    const browsingContext = loadInfo?.browsingContext;
    // Only what web pages load; never the browser's own requests.
    if (!browsingContext) {
      return;
    }
    const url = channel.URI.spec;
    const type = TYPES.get(loadInfo.externalContentPolicyType) ?? "other";
    const topURL = browsingContext.top?.currentURI?.spec ?? "";
    // Pages like about:newtab have no host, and reading it throws.
    let topHost = "";
    try {
      topHost = browsingContext.top?.currentURI?.host ?? "";
    } catch (e) {}

    if (type == "document") {
      let host = "";
      try {
        host = channel.URI.host;
      } catch (e) {}
      if (!this.isSiteAllowed(host)) {
        this.#publishCosmetic(url);
      }
      return;
    }
    if (this.isSiteAllowed(topHost)) {
      return;
    }
    if (type == "sub_frame") {
      this.#publishCosmetic(url);
    }
    let source = topURL;
    try {
      const principal = loadInfo.loadingPrincipal;
      if (principal?.schemeIs("http") || principal?.schemeIs("https")) {
        source = principal.spec;
      }
    } catch (e) {}
    if (!/^https?:/.test(source)) {
      return;
    }
    const { flags, extra } = this.#engine.check(url, source, type);
    if (flags & BLOCK) {
      this.#blocked++;
      if (Services.prefs.getBoolPref(PREFIX + "debug", false)) {
        console.log(`${BRAND_NAME} Shield blocked ${type} ${url} (on ${source})`);
      }
      if (flags & REDIRECT && extra) {
        try {
          channel.redirectTo(Services.io.newURI(extra));
          return;
        } catch (e) {}
      }
      channel.cancel(Cr.NS_ERROR_TRACKING_URI);
    } else if (flags & REWRITE && extra) {
      try {
        channel.redirectTo(Services.io.newURI(extra));
      } catch (e) {}
    }
  }

  /* ---- per-page rules ---------------------------------------------- */

  /** Rules and scriptlets for a page, ready before the page arrives. */
  #publishCosmetic(url) {
    const data = this.cosmeticFor(url);
    if (!data) {
      return;
    }
    const key = SHARED_PREFIX + url;
    Services.ppmm.sharedData.set(key, data);
    Services.ppmm.sharedData.flush();
    clearTimeout(this.#published.get(key));
    this.#published.set(
      key,
      setTimeout(() => {
        this.#published.delete(key);
        Services.ppmm.sharedData.delete(key);
        Services.ppmm.sharedData.flush();
      }, 60000)
    );
  }

  cosmeticFor(url) {
    if (!this.#ready) {
      return null;
    }
    let host = "";
    try {
      host = Services.io.newURI(url).host;
    } catch (e) {
      return null;
    }
    if (this.isSiteAllowed(host)) {
      return null;
    }
    const r = this.#engine.cosmetic(url);
    if (!r) {
      return null;
    }
    return {
      hide: r.hide,
      calls: parseScriptletCalls(r.script),
      exceptions: r.exceptions,
      generichide: r.generichide,
    };
  }

  hiddenClassIdSelectors(classes, ids, exceptions) {
    return this.#ready ? this.#engine.hiddenClassIdSelectors(classes, ids, exceptions) : [];
  }

  /* ---- list updates ------------------------------------------------ */

  #scheduleListUpdate() {
    const last = Services.prefs.getIntPref(PREFIX + "lists-updated", 0) * 1000;
    const wait = Math.max(60000, last + UPDATE_INTERVAL_MS - Date.now());
    setTimeout(() => {
      this.updateLists().finally(() => this.#scheduleListUpdate());
    }, wait);
  }

  /** Downloads fresh copies of every filter list, then rebuilds. */
  async updateLists() {
    const dir = this.#profileDir("lists");
    await IOUtils.makeDirectory(dir, { ignoreExisting: true });
    let updated = 0;
    for (const [name, , url] of Object.values(LISTS).flat()) {
      if (!url) {
        continue;
      }
      try {
        const response = await fetch(url, { cache: "no-cache" });
        const text = response.ok ? await response.text() : "";
        // A real list is never tiny; never replace a good copy with junk.
        if (text.length > 1000 && !/^\s*</.test(text)) {
          await IOUtils.writeUTF8(PathUtils.join(dir, `${name}.txt`), text);
          updated++;
        }
      } catch (e) {
        console.warn("Shield: list update", name, e);
      }
    }
    Services.prefs.setIntPref(PREFIX + "lists-updated", Math.floor(Date.now() / 1000));
    await this.#rebuild();
    return updated;
  }

  /**
   * YouTube showed its ad-blocker wall (3 Dec 2026): fetch the newest lists
   * (uBlock Origin keeps up with YouTube's detector within hours), at most
   * once every 30 minutes, then reload that tab once.
   */
  async youtubeWall(browser) {
    try {
      const now = Date.now();
      if (!this._lastWallUpdate || now - this._lastWallUpdate > 30 * 60 * 1000) {
        this._lastWallUpdate = now;
        await this.updateLists();
      }
      if (browser && !browser._coreWallReloaded) {
        browser._coreWallReloaded = true;
        browser.reload();
      }
    } catch (e) {
      console.error("Shield: YouTube wall", e);
    }
  }

  /* ---- status ------------------------------------------------------ */

  /** Numbers for the settings page. */
  async status() {
    await this.#building?.catch(() => {});
    return {
      enabled: this.enabled,
      level: this.level,
      active: this.#ready,
      rules: this.#rules,
      blocked: this.#blocked,
      listsUpdated: Services.prefs.getIntPref(PREFIX + "lists-updated", 0),
    };
  }

  /** The ad-block extension earlier versions installed is no longer used. */
  async #removeOldExtensionEngine() {
    try {
      const addon = await lazy.AddonManager.getAddonByID("uBlock0@raymondhill.net");
      if (addon?.sourceURI?.spec?.includes("/core/")) {
        await addon.uninstall();
      }
    } catch (e) {}
  }
}

export const CoreShield = new CoreShieldService();
