/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Opens Settings, in the look chosen on Settings > Advanced:
 *   "window"     its own floating window (core-settings.xhtml);
 *   "workspace"  a tab (about:workspace, core-settings-workspace.html).
 * Only the chosen one is ever loaded; changing the look closes the other.
 */

import { AppConstants } from "resource://gre/modules/AppConstants.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  BrowserWindowTracker: "resource:///modules/BrowserWindowTracker.sys.mjs",
});

const LOOK_PREF = "core.settings.look";
const TAB_URL = "about:workspace";

const settingsWindow = () => Services.wm.getMostRecentWindow("Core:Settings");

/** The page to show, as the tab's address: about:workspace#plugins/shield. */
const tabURL = (pane, expand) => TAB_URL + (pane ? `#${pane}${expand ? `/${expand}` : ""}` : "");

function openWindow(pane, expand) {
  const existing = settingsWindow();
  if (existing) {
    existing.focus();
    if (pane) {
      existing.coreOpenPane(pane, expand);
    }
    return;
  }
  const args = { pane, expand };
  args.wrappedJSObject = args;
  Services.ww.openWindow(
    null,
    "chrome://browser/content/zen-components/windows/core-settings.xhtml",
    "_blank",
    // Like Dia's settings: only the close button is active.
    "chrome,titlebar,centerscreen,resizable=no,minimizable=no",
    args
  );
}

const tabsIn = win =>
  [...(win.gZenWorkspaces?.allStoredTabs ?? win.gBrowser.tabs)].filter(
    tab => tab.linkedBrowser?.currentURI?.spec.split("#")[0] == TAB_URL
  );

function openTab(pane, expand) {
  const url = tabURL(pane, expand);
  const win = lazy.BrowserWindowTracker.getTopWindow();
  if (!win) {
    const address = Cc["@mozilla.org/supports-string;1"].createInstance(Ci.nsISupportsString);
    address.data = url;
    Services.ww.openWindow(null, AppConstants.BROWSER_CHROME_URL, "_blank", "chrome,dialog=no,all", address);
    return;
  }
  win.focus();
  // A sleeping tab wakes on the page it was left on: send it on from there.
  const asleep = pane && tabsIn(win).find(tab => tab.hasAttribute("pending"));
  asleep?.addEventListener("SSTabRestored", () => (asleep.linkedBrowser.contentWindow.location = url), { once: true });
  win.switchToTabHavingURI(url, true, {
    ignoreFragment: pane ? "whenComparingAndReplace" : "whenComparing",
    triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
  });
}

function closeTabs() {
  for (const win of lazy.BrowserWindowTracker.orderedWindows) {
    for (const tab of tabsIn(win)) {
      win.gBrowser.removeTab(tab);
    }
  }
}

const inTab = () => Services.prefs.getStringPref(LOOK_PREF, "workspace") == "workspace";

export const CoreSettings = {
  open(pane, expand = null) {
    (inTab() ? openTab : openWindow)(pane, expand);
  },
};

// The look was changed: the new one opens where the choice is, the other closes.
Services.prefs.addObserver(LOOK_PREF, () => {
  CoreSettings.open("advanced");
  if (inTab()) {
    settingsWindow()?.close();
  } else {
    closeTabs();
  }
});
