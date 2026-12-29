/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The browser's icon set (Settings > Appearance > Icons, 19 Dec 2026).
 * "myra" (default): the icons in zen-icons/. "zen": Zen's original icons,
 * kept in zen-icons/zen-original/ under the same names. Before the first
 * window opens, every icon found there replaces the one of the same name, so
 * every place that shows an icon follows. Settings draws its own line icons
 * (settings/line-icons/, named like the browser's); in the Zen set they are
 * Zen's originals too, from the one-colour copies in zen-original/mask/.
 * MYRA's own icons (Super Tab, Easel, the toolbar picker, the Create menu,
 * the plugins) have no Zen original and stay. A change shows after a restart.
 */

const PREF = "core.icons.set";
const ROOT = "chrome://browser/skin/zen-icons/";
const ZEN = ROOT + "zen-original/";
const SETTINGS = "chrome://browser/content/zen-components/line-icons/";

// Kept alive: the replacements last as long as this object.
let registered = null;

/**
 * Every file under a folder, as paths relative to it. The folder is a plain
 * folder in a development build and a folder inside omni.ja in a packaged
 * one; both list their content in the same index format.
 */
function listFiles(dirURI, prefix = "") {
  const channel = Services.io.newChannelFromURI(
    Services.io.newURI(prefix, null, dirURI),
    null,
    Services.scriptSecurityManager.getSystemPrincipal(),
    null,
    Ci.nsILoadInfo.SEC_ALLOW_CROSS_ORIGIN_SEC_CONTEXT_IS_NULL,
    Ci.nsIContentPolicy.TYPE_OTHER
  );
  const stream = Cc["@mozilla.org/binaryinputstream;1"].createInstance(
    Ci.nsIBinaryInputStream
  );
  stream.setInputStream(channel.open());
  // A folder inside omni.ja can say more bytes are waiting than it then
  // gives, so read what comes rather than insist on that count.
  let listing = "";
  const decoder = new TextDecoder();
  while (stream.available()) {
    const chunk = new ArrayBuffer(stream.available());
    const got = stream.readArrayBuffer(chunk.byteLength, chunk);
    if (!got) {
      break;
    }
    listing += decoder.decode(new Uint8Array(chunk, 0, got), { stream: true });
  }
  stream.close();
  const files = [];
  for (const line of listing.split("\n")) {
    // "201: <name> <size> <date> <FILE|DIRECTORY>"
    const [code, name, , , kind] = line.trim().split(/\s+/);
    if (code != "201:") {
      continue;
    }
    // omni.ja names a folder "name/", a plain folder "name".
    const path = prefix + decodeURIComponent(name).replace(/\/$/, "");
    if (kind == "DIRECTORY") {
      files.push(...listFiles(dirURI, path + "/"));
    } else {
      files.push(path);
    }
  }
  return files;
}

export const CoreIconSet = {
  init() {
    if (Services.prefs.getStringPref(PREF, "myra") != "zen") {
      return;
    }
    const chrome = Cc["@mozilla.org/chrome/chrome-registry;1"].getService(
      Ci.nsIChromeRegistry
    );
    // Where a folder really is (a file: or jar: address).
    const folder = file =>
      Services.io.newURI(
        ".",
        null,
        chrome.convertChromeURL(Services.io.newURI(file))
      );
    const base = folder(ZEN + "back.svg");
    const zen = listFiles(base);
    const at = path => Services.io.newURI(path, null, base).spec;
    const entries = zen.map(path => ["override", ROOT + path, at(path)]);
    for (const name of listFiles(folder(SETTINGS + "palette.svg"))) {
      if (zen.includes("mask/" + name)) {
        entries.push(["override", SETTINGS + name, at("mask/" + name)]);
      }
    }
    registered = Cc["@mozilla.org/addons/addon-manager-startup;1"]
      .getService(Ci.amIAddonManagerStartup)
      .registerChrome(base, entries);
  },
};
