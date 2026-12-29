/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Super Tab: separate device and VPN (2.36 PM recording, 17 Dec 2026).
 *
 * Separate device: a Super Tab's pages live in their own container (own
 * cookies, logins, storage and cache), kept between restarts, so sites see
 * a visitor they have never met. Its id is saved on the board.
 * 18 Dec 2026 (10.02 recording): every device is new and random. Turning it
 * on makes a fresh container with a random screen, system and browser
 * signature (and the VPN country's time zone and language); turning it off
 * or forgetting it deletes it, so a device is never used twice.
 *
 * VPN: only that Super Tab's pages go out through a local SOCKS proxy:
 *   Tor (bundled, any country): one tor per country, exits there only.
 *   Proton VPN free: a WireGuard file of the owner's, run by wireproxy.
 * The programs sit in MYRA.app/Contents/Resources/vpn (scripts/vpn-tools.sh).
 * A page is matched by its tab browser (browserId) and, for a separate
 * device, by its container too (workers and background requests).
 */

import { clearTimeout, setTimeout } from "resource://gre/modules/Timer.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ContextualIdentityService: "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs",
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
});

const RESOURCES = Services.dirsvc.get("GreD", Ci.nsIFile).path;
const TOOLS = PathUtils.join(RESOURCES, "vpn");
const DATA = PathUtils.join(PathUtils.profileDir, "core-vpn");
const PROTON = PathUtils.join(DATA, "proton");

/** Countries offered for Tor (it exits only there). */
export const TOR_COUNTRIES = [
  ["us", "United States", "America/New_York", "en-US"], ["ca", "Canada", "America/Toronto", "en-CA"], ["mx", "Mexico", "America/Mexico_City", "es-MX"], ["br", "Brazil", "America/Sao_Paulo", "pt-BR"], ["ar", "Argentina", "America/Argentina/Buenos_Aires", "es-AR"],
  ["gb", "United Kingdom", "Europe/London", "en-GB"], ["ie", "Ireland", "Europe/Dublin", "en-IE"], ["fr", "France", "Europe/Paris", "fr-FR"], ["de", "Germany", "Europe/Berlin", "de-DE"], ["nl", "Netherlands", "Europe/Amsterdam", "nl-NL"],
  ["be", "Belgium", "Europe/Brussels", "nl-BE"], ["lu", "Luxembourg", "Europe/Luxembourg", "fr-LU"], ["ch", "Switzerland", "Europe/Zurich", "de-CH"], ["at", "Austria", "Europe/Vienna", "de-AT"], ["it", "Italy", "Europe/Rome", "it-IT"],
  ["es", "Spain", "Europe/Madrid", "es-ES"], ["pt", "Portugal", "Europe/Lisbon", "pt-PT"], ["se", "Sweden", "Europe/Stockholm", "sv-SE"], ["no", "Norway", "Europe/Oslo", "nb-NO"], ["dk", "Denmark", "Europe/Copenhagen", "da-DK"],
  ["fi", "Finland", "Europe/Helsinki", "fi-FI"], ["is", "Iceland", "Atlantic/Reykjavik", "is-IS"], ["pl", "Poland", "Europe/Warsaw", "pl-PL"], ["cz", "Czechia", "Europe/Prague", "cs-CZ"], ["ro", "Romania", "Europe/Bucharest", "ro-RO"],
  ["bg", "Bulgaria", "Europe/Sofia", "bg-BG"], ["hu", "Hungary", "Europe/Budapest", "hu-HU"], ["md", "Moldova", "Europe/Chisinau", "ro-MD"], ["ua", "Ukraine", "Europe/Kyiv", "uk-UA"], ["lt", "Lithuania", "Europe/Vilnius", "lt-LT"],
  ["lv", "Latvia", "Europe/Riga", "lv-LV"], ["ee", "Estonia", "Europe/Tallinn", "et-EE"], ["gr", "Greece", "Europe/Athens", "el-GR"], ["tr", "Turkey", "Europe/Istanbul", "tr-TR"], ["il", "Israel", "Asia/Jerusalem", "he-IL"],
  ["ae", "United Arab Emirates", "Asia/Dubai", "ar-AE"], ["in", "India", "Asia/Kolkata", "en-IN"], ["sg", "Singapore", "Asia/Singapore", "en-SG"], ["hk", "Hong Kong", "Asia/Hong_Kong", "zh-HK"], ["tw", "Taiwan", "Asia/Taipei", "zh-TW"],
  ["jp", "Japan", "Asia/Tokyo", "ja-JP"], ["kr", "South Korea", "Asia/Seoul", "ko-KR"], ["th", "Thailand", "Asia/Bangkok", "th-TH"], ["my", "Malaysia", "Asia/Kuala_Lumpur", "ms-MY"], ["id", "Indonesia", "Asia/Jakarta", "id-ID"],
  ["au", "Australia", "Australia/Sydney", "en-AU"], ["nz", "New Zealand", "Pacific/Auckland", "en-NZ"], ["za", "South Africa", "Africa/Johannesburg", "en-ZA"], ["ru", "Russia", "Europe/Moscow", "ru-RU"],
];

// A device nobody has had before: one of the systems people really use,
// with one of that system's common screens. The browser stays MYRA's own
// engine and version (claiming another one breaks sites).
function randomIdentity() {
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const version = Services.appinfo.platformVersion.split(".")[0] + ".0";
  const system = pick([
    { os: "Windows NT 10.0; Win64; x64", platform: "Win32", screens: [[1920, 1080], [1366, 768], [1536, 864], [2560, 1440], [1600, 900], [1280, 720]] },
    { os: "Macintosh; Intel Mac OS X 10.15", platform: "MacIntel", screens: [[1440, 900], [1512, 982], [1728, 1117], [1680, 1050], [2560, 1440], [1920, 1080]] },
    { os: "X11; Linux x86_64", platform: "Linux x86_64", screens: [[1920, 1080], [2560, 1440], [1366, 768], [1600, 900]] },
  ]);
  return {
    userAgent: `Mozilla/5.0 (${system.os}; rv:${version}) Gecko/20100101 Firefox/${version}`,
    platform: system.platform,
    screen: pick(system.screens),
  };
}

// "tor:de" / "proton:<file>" -> { proc, port, state: "connecting"|"on"|"failed", error }
const tunnels = new Map();
// What goes through which tunnel: browserId or "ucid:<container id>" ->
// { board, key } (the board, so changing one board drops only its lines).
const routes = new Map();
const listeners = new Set();
let filterOn = false;

function tell() {
  for (const f of listeners) {
    try {
      f();
    } catch (e) {
      console.error(e);
    }
  }
}

function freePort() {
  const s = Cc["@mozilla.org/network/server-socket;1"].createInstance(Ci.nsIServerSocket);
  s.init(-1, true, -1);
  const port = s.port;
  s.close();
  return port;
}

/**
 * True once a connection through the tunnel really reaches a site. Tor says
 * "Bootstrapped 100%" before it has a route out of the chosen country, and
 * pages opened then fail.
 */
function reachable(port) {
  return new Promise(resolve => {
    const proxy = Cc["@mozilla.org/network/protocol-proxy-service;1"]
      .getService(Ci.nsIProtocolProxyService)
      .newProxyInfo("socks", "127.0.0.1", port, "", "", Ci.nsIProxyInfo.TRANSPARENT_PROXY_RESOLVES_HOST, 0xffffffff, null);
    const transport = Cc["@mozilla.org/network/socket-transport-service;1"]
      .getService(Ci.nsISocketTransportService)
      .createTransport([], "www.mozilla.org", 443, proxy, null);
    const done = ok => {
      clearTimeout(timer);
      transport.close(Cr.NS_OK);
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), 20000);
    // "Connected" comes only after the tunnel reached the site; a failure
    // wakes the input stream with an error.
    transport.setEventSink({ onTransportStatus: (t, status) => status == Ci.nsISocketTransport.STATUS_CONNECTED_TO && done(true) }, Services.tm.mainThread);
    const input = transport.openInputStream(0, 0, 0).QueryInterface(Ci.nsIAsyncInputStream);
    input.asyncWait({ onInputStreamReady: () => done(false) }, 0, 0, Services.tm.mainThread);
  });
}

const filter = {
  QueryInterface: ChromeUtils.generateQI(["nsIProtocolProxyChannelFilter"]),
  applyFilter(channel, proxy, callback) {
    let key;
    try {
      const info = channel.loadInfo;
      const bc = info?.browsingContext?.top ?? (info?.browsingContextID && BrowsingContext.get(info.browsingContextID)?.top);
      key = ((bc && routes.get(bc.browserId)) ?? routes.get("ucid:" + (info?.originAttributes?.userContextId ?? 0)))?.key;
    } catch (e) {}
    const tunnel = key && tunnels.get(key);
    if (tunnel) {
      // DNS goes through the tunnel too; nothing falls back to a direct line.
      proxy = Cc["@mozilla.org/network/protocol-proxy-service;1"]
        .getService(Ci.nsIProtocolProxyService)
        .newProxyInfo("socks", "127.0.0.1", tunnel.port, "", "", Ci.nsIProxyInfo.TRANSPARENT_PROXY_RESOLVES_HOST, 0xffffffff, null);
    }
    callback.onProxyFilterResult(proxy);
  },
};

function syncFilter() {
  const pps = Cc["@mozilla.org/network/protocol-proxy-service;1"].getService(Ci.nsIProtocolProxyService);
  const want = routes.size > 0;
  if (want && !filterOn) {
    pps.registerChannelFilter(filter, 0);
  } else if (!want && filterOn) {
    pps.unregisterChannelFilter(filter);
  }
  filterOn = want;
}

async function startTor(key, country) {
  const port = freePort();
  const dir = PathUtils.join(DATA, "tor-" + country);
  await IOUtils.makeDirectory(dir, { createAncestors: true, permissions: 0o700 });
  const tunnel = { port, state: "connecting" };
  tunnels.set(key, tunnel);
  tell();
  const data = PathUtils.join(TOOLS, "tor", "data");
  tunnel.proc = await lazy.Subprocess.call({
    command: PathUtils.join(TOOLS, "tor", "tor", "tor"),
    arguments: [
      "-f", "/dev/null", "--ignore-missing-torrc",
      "--SocksPort", `127.0.0.1:${port}`,
      "--DataDirectory", dir,
      "--GeoIPFile", PathUtils.join(data, "geoip"),
      "--GeoIPv6File", PathUtils.join(data, "geoip6"),
      "--ExitNodes", `{${country}}`,
      "--StrictNodes", "1",
      "--ClientOnly", "1",
      // Tor quits by itself if MYRA ever goes away without stopping it.
      "--__OwningControllerProcess", String(Services.appinfo.processID),
      "--Log", "notice stdout",
    ],
    stderr: "stdout",
  });
  tunnel.proc.wait().then(() => {
    if (tunnels.get(key) == tunnel && tunnel.state != "failed") {
      tunnel.state = "failed";
      tunnel.error = "Tor stopped.";
      tell();
    }
  });
  // Tor's output is read only so it never fills up.
  (async () => {
    while (await tunnel.proc.stdout.readString()) {}
  })().catch(() => {});
  // On once a page can really be reached through the country; Tor's own
  // "Bootstrapped 100%" comes before it has a way out of that country.
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline && tunnels.get(key) == tunnel && tunnel.state == "connecting") {
    if (await reachable(port)) {
      tunnel.state = "on";
      tell();
      return;
    }
    await new Promise(r => setTimeout(r, 2000));
  }
  if (tunnels.get(key) == tunnel && tunnel.state == "connecting") {
    tunnel.state = "failed";
    tunnel.error = "No way out through this country right now. Try again or pick another.";
    tunnel.proc.kill();
    tell();
  }
}

async function startProton(key, file) {
  const port = freePort();
  const info = freePort();
  // wireproxy's own file: the owner's WireGuard file, a keepalive so it
  // shakes hands with Proton at once (that is how "on" is known), and the
  // local proxy the Super Tab uses.
  let wg = await IOUtils.readUTF8(PathUtils.join(PROTON, file));
  if (!/^\s*PersistentKeepalive/im.test(wg)) {
    wg = wg.replace(/^\s*\[Peer\]\s*$/im, "[Peer]\nPersistentKeepalive = 25");
  }
  const run = PathUtils.join(DATA, file + ".wireproxy");
  await IOUtils.writeUTF8(run, `${wg}\n\n[Socks5]\nBindAddress = 127.0.0.1:${port}\n`, { mode: "overwrite" });
  await IOUtils.setPermissions(run, 0o600);
  const tunnel = { port, state: "connecting" };
  tunnels.set(key, tunnel);
  tell();
  tunnel.proc = await lazy.Subprocess.call({ command: PathUtils.join(TOOLS, "wireproxy"), arguments: ["-s", "-c", run, "-i", `127.0.0.1:${info}`], stderr: "stdout" });
  let done = false;
  tunnel.proc.wait().then(() => {
    done = true;
    if (tunnels.get(key) == tunnel && tunnel.state != "failed") {
      tunnel.state = "failed";
      tunnel.error = "The Proton file did not start (is it a WireGuard file?).";
      tell();
    }
  });
  // On once Proton answered (a handshake time); 20 s without one is a failure.
  for (let i = 0; i < 40 && !done; i++) {
    await new Promise(r => setTimeout(r, 500));
    try {
      const metrics = await (await fetch(`http://127.0.0.1:${info}/metrics`)).text();
      if (/^last_handshake_time_sec=[1-9]/m.test(metrics)) {
        tunnel.state = "on";
        tell();
        return;
      }
    } catch (e) {}
  }
  if (!done && tunnels.get(key) == tunnel) {
    tunnel.proc.kill();
    tunnel.state = "failed";
    tunnel.error = "Proton did not answer. Check the file, and that it is not in use on another device (the free plan allows one).";
    tell();
  }
}

function stopUnused() {
  const used = new Set([...routes.values()].map(r => r.key));
  for (const [key, tunnel] of tunnels) {
    if (!used.has(key)) {
      tunnel.proc?.kill();
      tunnels.delete(key);
    }
  }
  tell();
}

Services.obs.addObserver(() => {
  for (const tunnel of tunnels.values()) {
    tunnel.proc?.kill();
  }
}, "quit-application");

export const CoreSuperTab = {
  /** Calls f whenever a tunnel changes state; returns a function to stop. */
  watch(f) {
    listeners.add(f);
    return () => listeners.delete(f);
  },

  /** Is the VPN (the bundled programs) in this app? */
  hasTools() {
    return Promise.all([IOUtils.exists(PathUtils.join(TOOLS, "tor", "tor", "tor")), IOUtils.exists(PathUtils.join(TOOLS, "wireproxy"))]).then(([t, w]) => t && w);
  },

  /** The Proton VPN free WireGuard files the owner added. */
  async protonFiles() {
    try {
      return (await IOUtils.getChildren(PROTON)).filter(p => /\.conf$/i.test(p)).map(p => PathUtils.filename(p)).sort();
    } catch (e) {
      return [];
    }
  },

  /** Copies a WireGuard file picked by the owner into the profile. */
  async addProtonFile(path) {
    await IOUtils.makeDirectory(PROTON, { createAncestors: true, permissions: 0o700 });
    // Only letters, digits, "." and "-": wireproxy's settings file reads "#"
    // as the start of a comment (Proton names files like NL-FREE#12.conf).
    const name = PathUtils.filename(path).replace(/[^\w.-]+/g, "-");
    const target = PathUtils.join(PROTON, /\.conf$/i.test(name) ? name : name + ".conf");
    await IOUtils.copy(path, target);
    await IOUtils.setPermissions(target, 0o600);
    return PathUtils.filename(target);
  },

  /** "NL" from Proton's names (NL-FREE#12.conf, wg-NL-FREE-12.conf). */
  protonCountry(file) {
    return file.match(/(?:^|[^A-Za-z])([A-Za-z]{2})[-_#]?FREE/i)?.[1]?.toUpperCase() ?? "";
  },

  /** The key of a board's tunnel, or "" when its VPN is off. */
  keyOf(vpn) {
    return vpn?.via == "tor" ? "tor:" + vpn.country : vpn?.via == "proton" ? "proton:" + vpn.file : "";
  },

  /** State of a board's tunnel: off, connecting, on or failed. */
  stateOf(vpn) {
    const t = tunnels.get(this.keyOf(vpn));
    return t ? { state: t.state, error: t.error } : { state: "off" };
  },

  /**
   * Sends a board's pages (their browsers, and its container when it is a
   * separate device) through its VPN, starting the tunnel when needed, or
   * back to the normal line when vpn is off. Routes are set at once, so no
   * request goes out directly while the tunnel connects.
   */
  async route(boardId, browserIds, userContextId, vpn) {
    for (const [k, v] of routes) {
      if (v.board == boardId) {
        routes.delete(k);
      }
    }
    const key = this.keyOf(vpn);
    if (key) {
      browserIds.forEach(id => routes.set(id, { board: boardId, key }));
      if (userContextId) {
        routes.set("ucid:" + userContextId, { board: boardId, key });
      }
    }
    syncFilter();
    // Picking it again after it failed tries again.
    if (tunnels.get(key)?.state == "failed") {
      tunnels.delete(key);
    }
    if (key && !tunnels.has(key)) {
      await (vpn.via == "tor" ? startTor(key, vpn.country) : startProton(key, vpn.file));
    }
    stopUnused();
  },

  /**
   * A board's separate device: its container and its random signature. A
   * board without one (or whose container is gone) gets a brand-new one.
   */
  deviceOf(board) {
    const id = board.device?.id;
    if (!id || !lazy.ContextualIdentityService.getPublicIdentityFromId(id)) {
      const made = lazy.ContextualIdentityService.create(`Super Tab · ${board.name}`, "fingerprint", "purple");
      board.device = { on: true, id: made.userContextId, identity: randomIdentity() };
    } else if (!board.device.identity) {
      // A device made before 18 Dec keeps its logins and gets a signature.
      board.device.identity = randomIdentity();
    }
    return board.device;
  },

  /**
   * Makes a page look like the board's device: its browser signature,
   * system, screen, and (with the VPN on) the VPN country's time zone and
   * language. Set on the page's top browsing context, which its frames and
   * workers follow; set again when the page gets a new one.
   */
  dressPage(browser, board) {
    const bc = browser.browsingContext;
    const identity = board.device?.on ? board.device.identity : null;
    if (!bc || !identity) {
      return;
    }
    const code = board.vpn?.via == "tor" ? board.vpn.country : board.vpn?.via == "proton" ? this.protonCountry(board.vpn.file).toLowerCase() : "";
    const [, , zone = "", language = ""] = TOR_COUNTRIES.find(([c]) => c == code) ?? [];
    try {
      bc.customUserAgent = identity.userAgent;
      bc.customPlatform = identity.platform;
      bc.setScreenAreaOverride(identity.screen[0], identity.screen[1]);
      bc.timezoneOverride = zone;
      bc.languageOverride = language;
    } catch (e) {
      console.error("Super Tab device", e);
    }
  },

  /** Deletes everything a separate device kept, and its container. */
  async forgetDevice(id) {
    await new Promise(r => Services.clearData.deleteDataFromOriginAttributesPattern({ userContextId: id }, r));
    lazy.ContextualIdentityService.remove(id);
  },
};
