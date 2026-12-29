/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Dark Mode (native plugin): the browser side.
 *
 * Keeps the settings (colours, filters, when and where it applies, sites
 * turned off or on) and shares them with every page process.
 * CoreDarkModeChild runs the Dark Reader engine (darkreader/, MIT) inside
 * each page; CoreDarkModeParent hands it the fixes for that site.
 */

const PREFIX = "core.darkmode.";
const KEY = "CoreDarkMode:settings";

export const DARK_THEMES = {
  // MYRA's own colours while it is dark (browserColors).
  myra: { label: "MYRA", bg: "#1e1f22", fg: "#e3e4e8" },
  slate: { label: "Slate", bg: "#16181d", fg: "#e6e7ea" },
  classic: { label: "Classic", bg: "#1e1e1e", fg: "#dadada" },
  midnight: { label: "Midnight", bg: "#000000", fg: "#e8e8e8" },
  dim: { label: "Dim", bg: "#2a2c33", fg: "#d6d9e0" },
  warm: { label: "Warm", bg: "#1f1a14", fg: "#ebdfc9" },
};

const prefs = Services.prefs;
const bool = (name, fallback) => prefs.getBoolPref(PREFIX + name, fallback);
const int = (name, fallback) => prefs.getIntPref(PREFIX + name, fallback);
const str = (name, fallback) => prefs.getStringPref(PREFIX + name, fallback);
const list = name =>
  str(name, "")
    .split(",")
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);

const topWindow = () => Services.wm.getMostRecentWindow("navigator:browser");

/** Is MYRA itself dark now? (Settings > Appearance > Theme) */
function browserIsDark() {
  const scheme = prefs.getIntPref("zen.view.window.scheme", 2);
  return scheme == 2 ? !!topWindow()?.matchMedia("(-moz-system-dark-theme)").matches : scheme == 0;
}

/** The toolbar's colour and its text, or null while MYRA is light. */
function browserColors() {
  const win = topWindow();
  if (!win || !browserIsDark()) {
    return null;
  }
  const style = win.getComputedStyle(win.document.documentElement);
  const [bg, fg] = ["--dk-toolbar", "--dk-text"].map(name => {
    const c = win.InspectorUtils.colorToRGBA(style.getPropertyValue(name).trim());
    return c && "#" + [c.r, c.g, c.b].map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
  });
  return bg && fg ? { bg, fg } : null;
}

function normalizeHost(host) {
  return (host || "").replace(/^www\./, "").toLowerCase();
}

export const CoreDarkMode = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    ChromeUtils.registerWindowActor("CoreDarkMode", {
      child: {
        esModuleURI: "resource:///modules/zen/darkmode/CoreDarkModeChild.sys.mjs",
        events: {
          DOMDocElementInserted: { capture: true },
        },
      },
      parent: {
        esModuleURI: "resource:///modules/zen/darkmode/CoreDarkModeParent.sys.mjs",
      },
      matches: ["http://*/*", "https://*/*", "about:blank", "about:srcdoc"],
      allFrames: true,
      // The parent side only reads the page's address.
      safeForUntrustedWebProcess: true,
    });
    prefs.addObserver(PREFIX, this);
    prefs.addObserver("zen.view.window.scheme", this);
    Services.obs.addObserver(this, "look-and-feel-changed");
    Services.obs.addObserver(this, "core-space-colors");
    this.publish();
  },

  observe() {
    this.publish();
  },

  /** The colours of one of DARK_THEMES. */
  colors(key = str("theme", "slate")) {
    const theme = DARK_THEMES[key] ?? DARK_THEMES.slate;
    return (theme == DARK_THEMES.myra && browserColors()) || theme;
  },

  get settings() {
    const { bg, fg } = this.colors();
    const where = str("where", "every");
    return {
      enabled: bool("enabled", true) && (str("when", "always") == "always" || browserIsDark()),
      // As Dark Reader takes them.
      theme: {
        darkSchemeBackgroundColor: bg,
        darkSchemeTextColor: fg,
        brightness: int("brightness", 100),
        contrast: int("contrast", 100),
        sepia: int("sepia", 0),
        grayscale: int("grayscale", 0),
        textStroke: int("text-weight", 0) / 100,
        styleSystemControls: true,
      },
      dimImages: int("dim-images", 0),
      where,
      // "every": the sites you turned off. "chosen": the sites you turned on.
      sites: list(this.sitesName),
      leaveDark: bool("leave-dark", true),
    };
  },

  /** The list of sites in use: the ones turned off, or the ones turned on. */
  get sitesName() {
    return str("where", "every") == "every" ? "excluded" : "included";
  },

  /** Every page process gets the settings; open pages update at once. */
  publish() {
    const { settings } = this;
    const now = JSON.stringify(settings);
    if (now != this._published) {
      this._published = now;
      Services.ppmm.sharedData.set(KEY, settings);
      Services.ppmm.sharedData.flush();
    }
  },

  /** Is dark mode on for this site, with the current settings? */
  isOnFor(host) {
    const s = this.settings;
    if (!s.enabled || !host) {
      return false;
    }
    host = normalizeHost(host);
    const listed = s.sites.some(site => host == site || host.endsWith("." + site));
    return s.where == "every" ? !listed : listed;
  },

  /** Settings: puts an address or a site's name on the list in use. */
  addSite(text) {
    const uri = URL.parse(/^https?:/.test(text) ? text : "https://" + text.trim());
    const host = normalizeHost(uri?.hostname);
    if (!host.includes(".")) {
      return false;
    }
    const { sitesName } = this;
    prefs.setStringPref(PREFIX + sitesName, [...new Set([...list(sitesName), host])].join(","));
    return true;
  },

  /** The moon button and ⌥⇧D: turn dark mode on or off for one site. */
  toggleSite(host) {
    host = normalizeHost(host);
    if (!host) {
      return;
    }
    const name = this.sitesName;
    const sites = list(name);
    // Remove any entry covering this host (e.g. a parent domain), or add it.
    const covering = sites.filter(site => host == site || host.endsWith("." + site));
    const next = covering.length ? sites.filter(s => !covering.includes(s)) : [...sites, host];
    prefs.setStringPref(PREFIX + name, next.join(","));
    if (!bool("enabled", true)) {
      prefs.setBoolPref(PREFIX + "enabled", true);
    }
  },
};
