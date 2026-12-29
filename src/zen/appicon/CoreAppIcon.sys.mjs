/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * the app icon you picked in Settings, applied live in the Dock and on
 * the app in Finder. Stable is the icon the app is built with.
 */

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";
import { setTimeout, clearTimeout } from "resource://gre/modules/Timer.sys.mjs";

const PREF = "core.app-icon";
// Bumped by Settings each time the custom icon's picture is redrawn.
const STAMP_PREF = "core.app-icon.custom-stamp";
// The choice macOS's saved picture of the app was last refreshed for.
const REFRESHED_PREF = "core.app-icon.refreshed";
export const CUSTOM_ICON_FILE = "core-app-icon-custom.png";
export const APP_ICONS = {
  // The brand's app icons (brand guide, page 8). Stable is the icon the app
  // is built with. ("beta" holds Paper; the key is kept for saved choices.)
  // MYRA has the glass edge and raised mark macOS Tahoe draws. Older macOS
  // draws no glass, so the app's icon file (configs/branding/release/
  // firefox.icns) is made from that drawing, glass.png, which is also the
  // preview (22 Dec 2026, 8.03 PM recording).
  stable: { label: "MYRA", preview: "chrome://browser/content/zen-components/app-icon-glass.png" },
  // The same icon drawn flat (the picture the app used to put in the Dock).
  flat: { label: "Flat", preview: "chrome://browser/content/zen-components/app-icon-stable.png", icns: "stable" },
  light: { label: "Light", preview: "chrome://browser/content/zen-components/app-icon-light.png" },
  beta: { label: "Paper", preview: "chrome://browser/content/zen-components/app-icon-beta.png" },
  private: { label: "Private", preview: "chrome://browser/content/zen-components/app-icon-private.png" },
  custom: { label: "Custom" },
};
// The browser's icons (Lime, Teal and their Stroke versions) became Stable.
const LEGACY = ["lime", "teal", "lime-stroke", "teal-stroke", "dev", "mono"];
const BUILT_IN = "stable";

// The brand mark (six arms), from the brand files, in a 156.73 x 180.00 box.
export const CORE_MARK_PATH = "M69.88 180.00C67.01 180.00 64.68 177.67 64.68 174.81C64.68 174.81 64.68 115.06 64.68 115.06C64.68 115.06 20.91 158.84 20.91 158.84C18.88 160.87 15.59 160.87 13.56 158.84C13.56 158.84 1.52 146.79 1.52 146.79C-0.51 144.76 -0.50 141.48 1.54 139.47C1.54 139.47 42.34 99.13 42.34 99.13C45.46 96.02 48.23 94.29 52.39 94.29C64.51 94.29 75.24 107.79 78.71 125.63C79.23 127.88 81.48 127.88 82.00 125.63C85.81 107.79 95.33 94.29 105.89 94.29C109.18 94.29 111.61 95.67 113.69 97.75C113.69 97.75 155.21 139.44 155.21 139.44C157.24 141.47 157.24 144.76 155.21 146.79C155.21 146.79 143.16 158.84 143.16 158.84C141.13 160.87 137.85 160.86 135.83 158.82C135.83 158.82 92.39 115.06 92.39 115.06C92.39 115.06 92.39 174.81 92.39 174.81C92.39 177.67 90.06 180.00 87.19 180.00C87.19 180.00 69.88 180.00 69.88 180.00ZM87.19 0.00C90.06 0.00 92.39 2.33 92.39 5.19C92.39 5.19 92.39 64.94 92.39 64.94C92.39 64.94 135.83 21.18 135.83 21.18C137.85 19.14 141.13 19.13 143.16 21.16C143.16 21.16 155.21 33.21 155.21 33.21C157.24 35.24 157.24 38.53 155.21 40.56C155.21 40.56 113.69 82.25 113.69 82.25C111.61 84.33 109.18 85.71 105.89 85.71C95.33 85.71 85.81 72.21 82.00 54.37C81.48 52.12 79.23 52.12 78.71 54.37C75.24 72.21 64.51 85.71 52.39 85.71C48.23 85.71 45.46 83.98 42.34 80.87C42.34 80.87 1.54 40.53 1.54 40.53C-0.50 38.52 -0.51 35.24 1.52 33.21C1.52 33.21 13.56 21.16 13.56 21.16C15.59 19.13 18.88 19.13 20.91 21.16C20.91 21.16 64.68 64.94 64.68 64.94C64.68 64.94 64.68 5.19 64.68 5.19C64.68 2.33 67.01 0.00 69.88 0.00C69.88 0.00 87.19 0.00 87.19 0.00Z";
export const CORE_MARK_SIZE = [156.73, 180.00];

/** A continuous-corner squircle (the brand's icon shell) as a Path2D. */
function squircle(win, cx, cy, size) {
  const path = new win.Path2D();
  const r = size / 2;
  for (let i = 0; i <= 240; i++) {
    const t = (i / 240) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const x = cx + Math.sign(c) * Math.abs(c) ** 0.4 * r;
    const y = cy + Math.sign(s) * Math.abs(s) ** 0.4 * r;
    if (i == 0) {
      path.moveTo(x, y);
    } else {
      path.lineTo(x, y);
    }
  }
  path.closePath();
  return path;
}

/**
 * The Custom app icon: the browser's mark in your colour on a squircle in your
 * colour, on the macOS icon grid (an 824 px shell in 1024, the mark at 58% of
 * the shell), with the soft shadow app icons have. Drawn into a canvas of
 * the given document; Settings shows it, the browser saves it.
 */
export function drawCustomIcon(doc, bg, fg, size = 1024) {
  const win = doc.defaultView;
  const canvas = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.scale(size / 1024, size / 1024);
  const shell = squircle(win, 512, 512, 824);
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
  ctx.shadowBlur = 24 * (size / 1024);
  ctx.shadowOffsetY = 10 * (size / 1024);
  ctx.fillStyle = bg;
  ctx.fill(shell);
  ctx.restore();
  const [w, h] = CORE_MARK_SIZE;
  // 500 px tall in the 1024 icon, as in the brand app icon.
  const scale = 500 / h;
  ctx.save();
  ctx.translate(512 - (w * scale) / 2, 512 - (h * scale) / 2);
  ctx.scale(scale, scale);
  ctx.fillStyle = fg;
  ctx.fill(new win.Path2D(CORE_MARK_PATH));
  ctx.restore();
  return canvas;
}

/** Draws the Custom icon into the profile (the Dock and Settings use it). */
export async function saveCustomIcon(doc, bg, fg) {
  const blob = await new Promise(resolve => drawCustomIcon(doc, bg, fg).toBlob(resolve, "image/png"));
  await IOUtils.write(customPath(), new Uint8Array(await blob.arrayBuffer()));
  Services.prefs.setIntPref(STAMP_PREF, (Services.prefs.getIntPref(STAMP_PREF, 0) + 1) % 1000000);
}

/** The custom icon, drawn by Settings in your colours (in the profile). */
function customPath() {
  return PathUtils.join(PathUtils.profileDir, CUSTOM_ICON_FILE);
}

function customExists() {
  try {
    const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    file.initWithPath(customPath());
    return file.exists();
  } catch (e) {
    return false;
  }
}

function icnsPath(name) {
  if (name == "custom") {
    return customPath();
  }
  return PathUtils.join(Services.dirsvc.get("XCurProcD", Ci.nsIFile).path, "core", "icons", `${APP_ICONS[name]?.icns || name}.icns`);
}

export const CoreAppIcon = {
  _initialized: false,

  init() {
    if (this._initialized || AppConstants.platform != "macosx") {
      return;
    }
    this._initialized = true;
    Services.prefs.addObserver(PREF, () => this.apply());
    // 10 Dec 2026 (wrong restart recording): a new Custom colour only changes
    // the Dock tile; the slow refresh that restarts the Dock waits for
    // commitRefresh() (Settings calls it once the colour picker closes).
    Services.prefs.addObserver(STAMP_PREF, () => this.current == "custom" && this.apply({ refresh: false }));
    // Every launch: the Dock tile starts from macOS's saved picture of the
    // app, which can be an old one, so the chosen icon (Lime too) is set
    // again at once.
    // macOS's saved picture is refreshed once per new choice (also the first
    // time this version runs, which clears an old stuck icon).
    // Setting the Dock picture blocks for ~0.2 s (it decodes the .icns), so
    // it waits until the window is on screen with its tabs restored and the
    // browser is idle
    // (21 Nov speed work: it held back the first paint).
    const refresh = Services.prefs.getStringPref(REFRESHED_PREF, "") != this._choiceKey;
    let done = false;
    const topic = "sessionstore-windows-restored";
    const later = () => {
      if (done) {
        return;
      }
      done = true;
      Services.obs.removeObserver(observer, topic);
      Services.tm.idleDispatchToMainThread(() => this.apply({ refresh }), 3000);
    };
    const observer = () => later();
    Services.obs.addObserver(observer, topic);
    // In case the tabs were already restored (or never are).
    setTimeout(later, 10000);
  },

  /** The chosen icon (and, for Custom, its picture's version). */
  get _choiceKey() {
    const current = this.current;
    return current == "custom" ? `custom:${Services.prefs.getIntPref(STAMP_PREF, 0)}` : current;
  },

  get current() {
    const value = Services.prefs.getStringPref(PREF, BUILT_IN);
    if (value == "custom") {
      return customExists() ? "custom" : BUILT_IN;
    }
    return value in APP_ICONS ? value : BUILT_IN;
  },

  /**
   * Once, after the brand change (11 Dec 2026): a retired icon choice becomes
   * Stable, a Custom icon is drawn again with the brand mark in the same
   * colours, and macOS's saved picture of the app is refreshed (the icon
   * files changed even where the choice did not).
   */
  async migrateToCore(doc) {
    const DONE = "core.app-icon.brand-1";
    if (Services.prefs.getBoolPref(DONE, false)) {
      return;
    }
    try {
      const value = Services.prefs.getStringPref(PREF, BUILT_IN);
      if (LEGACY.includes(value)) {
        Services.prefs.setStringPref(PREF, BUILT_IN);
      } else if (value == "custom" && doc) {
        await saveCustomIcon(
          doc,
          Services.prefs.getStringPref("core.app-icon.custom-bg", "#253126"),
          Services.prefs.getStringPref("core.app-icon.custom-fg", "#D8F594")
        );
      }
      Services.prefs.clearUserPref(REFRESHED_PREF);
      Services.prefs.setBoolPref(DONE, true);
    } catch (e) {
      console.error("app icon migration", e);
    }
  },

  apply({ refresh = true } = {}) {
    try {
      const dock = Cc["@mozilla.org/widget/macdocksupport;1"].getService(Ci.nsIMacDockSupport);
      if (this.current == BUILT_IN) {
        // macOS shows the app's own icon file when the app sets no picture.
        // So MYRA sets nothing, unless another icon was in use (then it is
        // cleared).
        const was = Services.prefs.getStringPref(REFRESHED_PREF, "");
        if (this._appliedOther || (was && was != BUILT_IN)) {
          dock.setAppIcon("");
        } else {
          return;
        }
        this._appliedOther = false;
      } else {
        dock.setAppIcon(icnsPath(this.current));
        this._appliedOther = true;
      }
    } catch (e) {
      console.error("app icon", e);
    }
    if (refresh) {
      this.refreshSavedIcon();
    }
  },

  /** Refreshes macOS's saved icon (and restarts the Dock) once, only if the
   * icon in use changed since the last refresh. */
  commitRefresh() {
    if (Services.prefs.getStringPref(REFRESHED_PREF, "") != this._choiceKey) {
      this.refreshSavedIcon();
    }
  },

  /** The app bundle: …/NAME.app. */
  get bundlePath() {
    const exe = Services.dirsvc.get("XREExeF", Ci.nsIFile); // …/Contents/MacOS/<program>
    return exe.parent.parent.parent.path;
  },

  /**
   * macOS keeps its own saved picture of each app (for the Dock, Launchpad
   * and the app switcher) and does not notice a new icon by itself: the old
   * one came back after a restart. Marking the app as changed and having
   * Launch Services read it again replaces that picture.
   */
  /** Restarts the Dock (with Launchpad) and Stage Manager, a moment later
   * and once for several quick changes. */
  restartIconHolders() {
    clearTimeout(this._restartTimer);
    this._restartTimer = setTimeout(() => {
      try {
        const killall = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
        killall.initWithPath("/usr/bin/killall");
        if (!killall.exists()) {
          return;
        }
        const process = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
        process.init(killall);
        process.startHidden = true;
        process.noShell = true;
        process.runAsync(["Dock", "WindowManager"], 2);
      } catch (e) {
        console.error("app icon restart", e);
      }
    }, 1500);
  },

  async refreshSavedIcon() {
    try {
      const bundle = this.bundlePath;
      await IOUtils.setModificationTime(bundle);
      const lsregister = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      lsregister.initWithPath(
        "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
      );
      if (!lsregister.exists()) {
        return;
      }
      const process = Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
      process.init(lsregister);
      process.startHidden = true;
      process.noShell = true;
      // Once Launch Services has the new icon, Launchpad (part of the Dock)
      // and Stage Manager (WindowManager) are restarted so they drop their own
      // saved copies; macOS starts both again at once (2 Dec 2026: they kept
      // showing the old icon while the Dock showed the new one).
      process.runAsync(["-f", bundle], 2, { observe: () => this.restartIconHolders() });
      Services.prefs.setStringPref(REFRESHED_PREF, this._choiceKey);
    } catch (e) {
      console.error("app icon refresh", e);
    }
  },
};
