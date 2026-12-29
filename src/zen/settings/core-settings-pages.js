/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The pages of Profiles, Browsing and Tools, and the theme page.
 */

"use strict";
(() => {
const {
  browserWindow, buildAppIconPicker, buildModPreference, chooseDownloadFolder, colourSpace, el,
  getPref, handleShortcutKey, lazy, LIME, MASTER_PREF, matchEverything, MENU_HIDDEN_PREF,
  MENU_PLUGINS, MODS_STORE_URL, modsManager, MY_PAGES, myBlock, myButton, myFollowRow, myGroup,
  myPage, myPrefSelect, myPrefSlider, myPrefToggle, myRow, mySelect, mySkinOff, myToggle,
  NATIVE_PLUGINS, openColorPicker, openDialog, openFullSettings, openInBrowser, paneCleanups,
  PLACES, PLUGIN_LOOKS, pluginGlyph, prefObservers, setPref, shortcutEngine, watchPref, whenShown,
} = SettingsKit;

// ---- Profiles section (11 Dec 2026, 6.12 recording) --------------------------
// ---- Appearance (11 Dec 2026): colours on top, app icon presets below.
// The app icon picker is the browser's existing
// one (it writes the Dock icon), restyled for the browser.
MY_PAGES["look-theme"] = () => {
  const icons = buildAppIconPicker();
  icons.querySelector(".ba-section-title")?.remove();
  // 7.23 recording: the Master colour, first on the page.
  const masterSwatch = el("button", { type: "button", class: "my-swatch", title: "Pick a colour", "aria-label": "Pick the master colour" });
  const masterValue = () => getPref(MASTER_PREF, "") || LIME;
  masterSwatch.addEventListener("click", e => {
    e.stopPropagation();
    // The space's theme is saved with the space, so it changes once, when the
    // colour is settled, not on every move in the picker.
    openColorPicker(masterSwatch, masterValue(), hex => setPref(MASTER_PREF, hex), colourSpace);
  });
  const masterReset = myButton("Reset", () => {
    Services.prefs.clearUserPref(MASTER_PREF);
    colourSpace(LIME);
  });
  masterReset.title = "Back to MYRA's lime";
  const masterSync = () => {
    masterSwatch.style.setProperty("--c", masterValue());
    masterReset.disabled = masterValue().toLowerCase() == LIME;
  };
  masterSync();
  watchPref(MASTER_PREF, masterSync);
  const matchAll = myButton("Match everything", () => {
    matchEverything();
    colourSpace(masterValue());
  });
  const matchSync = () => (matchAll.disabled = Object.values(PLACES).every(p => p.follows()));
  matchSync();
  new Set(Object.values(PLACES).flatMap(p => p.prefs)).forEach(pref => watchPref(pref, matchSync));
  return myPage("Appearance", "Appearance", "The Master colour, the icons and the app icon.", [
    myGroup("Master colour", [
      myRow({ icon: "palette.svg", title: "Master colour", desc: "One colour for the whole browser. Pick it here or in Theme: everything below follows it again.", control: el("div", { class: "my-inline" }, masterReset, masterSwatch) }),
    ]),
    mySkinOff(myGroup("What follows it", [
      myFollowRow("window", { icon: "edit-theme.svg", title: "Window and top bar", desc: "The space you are in." }),
      myFollowRow("tab", { icon: "arrows-expand.svg", title: "The tab you are on", desc: "In vertical tabs. On top, Tabs > Colour paints it." }),
      myFollowRow("search", { icon: "search-glass.svg", title: "Search box", desc: "The chosen row." }),
      myFollowRow("menus", { icon: "menu.svg", title: "Menus", desc: "The row under the mouse." }),
      myRow({ icon: "arrow-rotate-anticlockwise.svg", title: "Match everything", desc: "Every place follows the Master colour again.", control: matchAll }),
    ])),
    // The tab look has it beside every page's title.
    !SettingsKit.shell.hasTheme && myGroup("Theme", [
      myRow({
        icon: "face-sun.svg",
        title: "Theme",
        control: myPrefSelect("zen.view.window.scheme", [{ value: 2, label: "Automatic" }, { value: 1, label: "Light" }, { value: 0, label: "Dark" }], 2),
      }),
    ]),
    // Moved here from General > Window (settings review, 11 Dec 2026): it is
    // the same light-or-dark question, asked for websites.
    myGroup("Websites", [
      myRow({
        icon: "moon-stars.svg",
        title: "Website appearance",
        desc: "Light or dark versions of websites, when they have both. The Dark Mode plugin makes the others dark too.",
        control: myPrefSelect("layout.css.prefers-color-scheme.content-override", [{ value: 2, label: "Automatic" }, { value: 1, label: "Light" }, { value: 0, label: "Dark" }], 2),
      }),
    ]),
    // 19 Dec 2026 recording (9.10): MYRA's icons or Zen's originals, for the
    // whole browser. Applied at start-up (CoreIconSet.sys.mjs).
    myGroup("Icons", [
      myRow({
        icon: "palette.svg",
        title: "Icon set",
        desc: `The icons everywhere in ${BRAND_NAME}: the toolbar, the sidebar, menus, the search, the Library and Settings. ${BRAND_NAME}'s own, or Zen's originals. Shows after ${BRAND_NAME} restarts.`,
        control: el("div", { class: "my-inline" },
          myButton("Restart", () => Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit | Ci.nsIAppStartup.eRestart)),
          myPrefSelect("core.icons.set", [{ value: "myra", label: BRAND_NAME }, { value: "zen", label: "Zen" }], "myra")),
      }),
    ]),
    el("section", { class: "my-group" }, el("h4", { class: "my-group-title", text: "App icon" }),
      el("div", { class: "my-box my-icons" }, el("p", { class: "my-icons-note", text: `Shown in the Dock, the app switcher and inside ${BRAND_NAME}.` }), icons)),
  ]);
};

MY_PAGES["profiles"] = () => {
  const service = Cc["@mozilla.org/toolkit/profile-service;1"].getService(Ci.nsIToolkitProfileService);
  let list = el("section", { class: "my-group" });
  const draw = () => {
    let current = null, def = null;
    try {
      current = service.currentProfile;
      def = service.defaultProfile;
    } catch (e) {}
    const profiles = [...service.profiles];
    const rows = profiles.map(profile => {
      const isCurrent = !!current && profile.rootDir.equals(current.rootDir);
      const isDefault = !!def && profile.rootDir.equals(def.rootDir);
      const ctl = [
        myButton("Rename", () => {
          const name = window.prompt("Profile name", profile.name)?.trim();
          if (name && name != profile.name) {
            profile.name = name;
            service.flush();
            draw();
          }
        }),
      ];
      if (!isDefault) {
        ctl.push(myButton("Make default", () => {
          service.defaultProfile = profile;
          service.flush();
          draw();
        }));
      }
      if (!isCurrent) {
        ctl.push(myButton("Open", () => Services.startup.createInstanceWithProfile(profile)));
      }
      return myRow({ icon: "permissions.svg", title: profile.name, desc: [isCurrent && "In use now", isDefault && "Opens by default"].filter(Boolean).join(" · ") || "Not in use", control: ctl });
    });
    if (!rows.length) {
      rows.push(myRow({ icon: "permissions.svg", title: "Private profile", desc: "This window uses its own private profile." }));
    }
    const next = myGroup(`Your profiles · ${profiles.length}`, rows);
    list.replaceWith(next);
    list = next;
  };
  const create = () => {
    const name = window.prompt("Name of the new profile")?.trim();
    if (!name) {
      return;
    }
    try {
      service.createProfile(null, name);
      service.flush();
    } catch (e) {
      window.alert("That profile could not be created. Try another name.");
    }
    draw();
  };
  const page = myPage("Profiles", "Profiles", "Each one has its own history, logins and extensions.", [
    list,
    myGroup("New profile", [myRow({ icon: "plus.svg", title: "Create a profile", desc: "Starts empty: no history, logins or extensions.", control: myButton("Create…", create, { quick: "New profile", main: true }) })]),
  ]);
  draw();
  return page;
};

MY_PAGES["system-data"] = () =>
  myPage("Profiles", "Data", `Import, back up, sync and update ${BRAND_NAME}.`, [
    myGroup("Your data", [
      myRow({ icon: "library.svg", title: "Import browser data", desc: "Bookmarks, passwords, history and more from another browser.", control: myButton("Import…", () => lazy.MigrationUtils.showMigrationWizard(window, {}), { quick: "Import data…", main: true }) }),
      myRow({ icon: "save.svg", title: "Backup", desc: "Back up bookmarks, history, settings and more.", control: myButton("Backup settings…", () => openFullSettings("paneSync")) }),
      myRow({ icon: "send-to-device.svg", title: "Account and sync", desc: "Sign in to sync bookmarks, passwords, spaces and tabs.", control: myButton("Sync settings…", () => openFullSettings("paneSync")) }),
    ]),
    myGroup("Updates", [
      myRow({ icon: "reload.svg", title: `How ${BRAND_NAME} updates`, desc: `New versions are built from ${BRAND_NAME}'s own code, so your features and settings stay. Zen and Firefox updates are never installed: they would replace it.` }),
      myRow({ icon: "history.svg", title: "Update history", desc: "Every update installed so far.", control: myButton("Show…", () => openDialog("chrome://mozapps/content/update/history.xhtml")) }),
    ]),
    myGroup("Recommendations", [
      myRow({ icon: "extension.svg", title: "Recommend extensions", desc: "Suggests extensions that fit the sites you visit.", control: myPrefToggle("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", { fallback: true }) }),
      myRow({ icon: "lightbulb.svg", title: "Recommend features", desc: "Points out features while you browse.", control: myPrefToggle("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", { fallback: true }) }),
    ]),
  ]);

// ---- Browsing section --------------------------------------------------------
/** A toggle for an int pref: on/off are two numbers. */
function myIntToggle(pref, on, off, fallback) {
  return myToggle({ get: () => getPref(pref, fallback) == on, set: v => Services.prefs.setIntPref(pref, v ? on : off), watch: [pref] });
}

MY_PAGES["tabs-behaviour"] = () =>
  myPage("Browsing", "Tabs", "Where tabs open, and moving between them.", [
    myGroup("Opening", [
      myRow({ icon: "plus.svg", title: "Open links in tabs, not new windows", desc: "Links that ask for a new window open as a tab.", control: myIntToggle("browser.link.open_newwindow", 3, 2, 3) }),
      myRow({ icon: "tab.svg", title: "Switch to new tabs straight away", desc: "Off: new tabs open in the background.", control: myPrefToggle("browser.tabs.loadInBackground", { fallback: true, invert: true }) }),
      myRow({ icon: "duplicate-tab.svg", title: "Open new tabs next to the current one", desc: "Off: at the end of the list.", control: myPrefToggle("browser.tabs.insertAfterCurrent") }),
      myRow({ icon: "link.svg", title: "Links from other apps open next to the current tab", desc: "Off: they open at the end.", control: myIntToggle("browser.link.open_newwindow.override.external", 7, -1, -1) }),
    ]),
    myGroup("Closing", [
      myRow({ icon: "window.svg", title: "Warn before closing a window with several tabs", desc: "Asks first, so you don't lose them by accident.", control: myPrefToggle("browser.tabs.warnOnClose") }),
      myRow({ icon: "folder.svg", title: "Ask before deleting a tab group", desc: "When you close its last tab, with tabs on top.", control: myPrefToggle("core.top.group-close-ask", { fallback: true }) }),
      myRow({ icon: "history.svg", title: "Go to the last used tab after closing one", desc: "Off: the tab next to it.", control: myPrefToggle("zen.tabs.select-recently-used-on-close", { fallback: true }) }),
      myRow({ icon: "arrow-rotate-anticlockwise.svg", title: "Back with no history closes the tab", desc: "And returns to the tab that opened it.", control: myPrefToggle("zen.tabs.close-on-back-with-no-history", { fallback: true }) }),
      myRow({ icon: "permissions.svg", title: "Closing a pinned tab (⌘W)", desc: "What ⌘W does to a pinned tab.",
        control: myPrefSelect("zen.pinned-tab-manager.close-shortcut-behavior", [{ value: "reset-unload-switch", label: "Reset, unload and switch" }, { value: "unload-switch", label: "Unload and switch" }, { value: "reset-switch", label: "Reset and switch" }, { value: "switch", label: "Switch" }, { value: "reset", label: "Reset" }, { value: "close", label: "Close" }], "reset-unload-switch") }),
    ]),
    myGroup("Switching with ⌃Tab", [
      myRow({ icon: "history.svg", title: "Recently used order", desc: "Off: the order tabs sit in.", control: myPrefToggle("browser.ctrlTab.sortByRecentlyUsed") }),
      myRow({ icon: "tab.svg", title: "Skip tabs that aren't loaded", desc: "Goes only through tabs that are ready.", control: myPrefToggle("zen.tabs.ctrl-tab.ignore-pending-tabs") }),
      myRow({ icon: "container-tab.svg", title: "Stay in Essentials or the current space", desc: "Doesn't jump to other spaces.", control: myPrefToggle("zen.tabs.ctrl-tab.ignore-essential-tabs") }),
    ]),
    myGroup("Switching with ⌥Tab", [
      myRow({ icon: "screen.svg", title: "Switcher with previews", desc: "Shows a picture of each tab while you hold ⌥.", control: myPrefToggle("core.tabs.switcher", { fallback: true }) }),
    ]),
  ]);

/** Site search shortcuts: shortcut, name and address; saved when you leave a field. */
function mySiteShortcuts() {
  const { CoreSiteShortcuts, cleanKey, cleanUrl } = ChromeUtils.importESModule("resource:///modules/CoreSiteShortcuts.sys.mjs");
  const list = el("div", { class: "my-keys" });
  let saving = false;
  const save = () => {
    saving = true;
    try {
      CoreSiteShortcuts.list = [...list.querySelectorAll(".my-key")].map(r => ({ key: r.querySelector(".k").value, name: r.querySelector(".n").value, url: r.querySelector(".u").value }));
    } finally {
      saving = false;
    }
  };
  const check = r => {
    const k = r.querySelector(".k"), u = r.querySelector(".u");
    const keys = [...list.querySelectorAll(".k")].map(i => cleanKey(i.value));
    const dup = cleanKey(k.value) && keys.filter(x => x == cleanKey(k.value)).length > 1;
    k.toggleAttribute("invalid", !cleanKey(k.value) || dup);
    k.title = dup ? "Another shortcut uses this already" : "";
    u.toggleAttribute("invalid", !cleanUrl(u.value));
    u.title = cleanUrl(u.value) ? "" : "A web address, with %s where your search goes";
  };
  const make = item => {
    const r = el("div", { class: "my-key" });
    const k = el("input", { type: "text", class: "my-input k", spellcheck: "false", placeholder: "yt", "aria-label": "Shortcut" });
    const n = el("input", { type: "text", class: "my-input n", placeholder: "Name", "aria-label": "Name" });
    const u = el("input", { type: "text", class: "my-input u", spellcheck: "false", placeholder: "youtube.com", "aria-label": "Address" });
    k.value = item.key;
    n.value = item.name;
    u.value = item.url;
    const x = el("button", { type: "button", class: "my-chip-x", title: "Remove", "aria-label": "Remove" });
    x.addEventListener("click", () => {
      r.remove();
      save();
    });
    for (const i of [k, n, u]) {
      i.addEventListener("input", () => check(r));
      i.addEventListener("change", save);
      i.addEventListener("keydown", e => e.key == "Enter" && i.blur());
    }
    r.append(k, n, u, x);
    return r;
  };
  const render = () => {
    if (saving || list.contains(document.activeElement)) {
      return;
    }
    list.replaceChildren(...CoreSiteShortcuts.list.map(make));
    list.querySelectorAll(".my-key").forEach(check);
  };
  render();
  watchPref("core.search.site-shortcuts", render);
  return {
    list,
    add: myButton("Add shortcut", () => {
      const r = make({ key: "", name: "", url: "" });
      list.append(r);
      check(r);
      r.querySelector(".k").focus();
    }),
    reset: myButton("Reset", () => {
      document.activeElement?.blur();
      CoreSiteShortcuts.reset();
      render();
    }),
  };
}

MY_PAGES["browse-search"] = () => {
  const engines = [];
  let current = "";
  const engineSel = mySelect({
    options: engines,
    get: () => current,
    set: async name => {
      const engine = lazy.SearchService.getEngineByName(name);
      if (engine) {
        await lazy.SearchService.setDefault(engine, lazy.SearchService.CHANGE_REASON.USER);
        current = name;
      }
    },
  });
  (async () => {
    try {
      await lazy.SearchService.init();
      // No AI search engines.
      for (const e of (await lazy.SearchService.getVisibleEngines()).filter(e => !/perplexity|chatgpt|copilot/i.test(e.name))) {
        engines.push({ value: e.name, label: e.name });
      }
      current = (await lazy.SearchService.getDefault())?.name ?? "";
      engineSel.dispatchEvent(new CustomEvent("my-sync"));
    } catch (e) {
      console.error("search engines", e);
    }
  })();
  const keys = mySiteShortcuts();
  const sw = (pref, title, desc, opts) => myRow({ icon: "search-glass.svg", title, desc, control: myPrefToggle(pref, opts) });
  return myPage("Browsing", "Search", "Your search engine, shortcuts and suggestions.", [
    myGroup("Search engine", [
      myRow({ icon: "search-glass.svg", title: "Default search engine", desc: "Used when you type words, not an address.", control: engineSel }),
      myRow({ icon: "search-page.svg", title: "Engines and keywords", desc: "Add, edit, remove or turn off engines, and set their keywords.", control: myButton("Manage…", () => openFullSettings("paneSearch")) }),
      myRow({ icon: "plus.svg", title: "Add a search engine", desc: "From its search address.", control: myButton("Add…", () => openDialog("chrome://browser/content/search/addEngine.xhtml", { mode: "NEW" }), { quick: "Add search engine", main: true }) }),
    ]),
    myGroup("Site search shortcuts", [
      myRow({ icon: "link.svg", title: "Shortcut, space, then your search", desc: "“yt lofi beats” searches YouTube. A site like google.com is enough, or use %s where the words go.", control: keys.reset }),
      myBlock("Your shortcuts", keys.list, el("div", { class: "my-keys-add" }, keys.add)),
    ]),
    myGroup("Search suggestions", [
      sw("browser.search.suggest.enabled", "Show search suggestions", "From your search engine, as you type.", { fallback: true }),
      sw("browser.urlbar.showSearchSuggestionsFirst", "Suggestions before history", "Off: your history comes first.", { fallback: true }),
      sw("browser.search.suggest.enabled.private", "In private windows too", "Off: private windows don't ask the engine."),
    ]),
    myGroup("Address bar suggests", [
      sw("browser.urlbar.suggest.history", "Browsing history", "Pages you visited.", { fallback: true }),
      sw("browser.urlbar.suggest.bookmark", "Bookmarks", "Pages you saved.", { fallback: true }),
      sw("browser.urlbar.suggest.clipboard", "Clipboard", "An address you just copied.", { fallback: true }),
      sw("browser.urlbar.suggest.openpage", "Open tabs", "Switches to a tab you already have.", { fallback: true }),
      sw("browser.urlbar.suggest.topsites", "Shortcuts", "Your top sites.", { fallback: true }),
      sw("browser.urlbar.suggest.recentsearches", "Recent searches", "What you searched for lately.", { fallback: true }),
      sw("browser.urlbar.suggest.engines", "Search engines", "Suggests engines you could use.", { fallback: true }),
      myRow({ icon: "text-size.svg", title: "Tab key skips the results", desc: "⇥ moves straight out of the address bar.", control: myPrefToggle("browser.urlbar.resultMenu.keyboardAccessible", { fallback: true, invert: true }) }),
    ]),
  ]);
};

MY_PAGES["browse-reading"] = () =>
  myPage("Browsing", "Content", "Scrolling, link previews, video and sound.", [
    myGroup("Scrolling and typing", [
      myRow({ icon: "move-cursor.svg", title: "Smooth scrolling", desc: "Pages glide instead of jumping.", control: myPrefToggle("general.smoothScroll", { fallback: true }) }),
      myRow({ icon: "arrows-expand.svg", title: "Autoscrolling", desc: "Click the scroll wheel and move the mouse to scroll.", control: myPrefToggle("general.autoScroll") }),
      myRow({ icon: "link.svg", title: "Always underline links", desc: "Easier to see what you can click.", control: myPrefToggle("layout.css.always_underline_links") }),
      myRow({ icon: "search-page.svg", title: "Find text as you start typing", desc: "Typing on a page searches it.", control: myPrefToggle("accessibility.typeaheadfind") }),
      myRow({ icon: "move-cursor.svg", title: "Text cursor in pages", desc: "Move through a page with the arrow keys (F7).", control: myPrefToggle("accessibility.browsewithcaret") }),
      myRow({ icon: "algorithm.svg", title: "Tab moves to links too", desc: "Off: ⇥ moves only between form fields.", control: myIntToggle("accessibility.tabfocus", 7, 2, 2) }),
    ]),
    // Settings review (11 Dec 2026): "Link previews" (a summary) and Glance
    // (a floating window) were two groups for one question; one choice now.
    myGroup("Preview a link", [
      myRow({
        icon: "screen.svg",
        title: "Preview a link",
        desc: "Summary: hold a link for a second. Floating window: the page itself, over the one you're on.",
        control: mySelect({
          options: [{ value: "off", label: "Off" }, { value: "summary", label: "Summary" }, { value: "window", label: "Floating window" }],
          get: () => (getPref("zen.glance.enabled", true) ? "window" : getPref("browser.ml.linkPreview.enabled", false) ? "summary" : "off"),
          set: v => {
            Services.prefs.setBoolPref("zen.glance.enabled", v == "window");
            Services.prefs.setBoolPref("browser.ml.linkPreview.enabled", v == "summary");
            if (v == "summary") {
              Services.prefs.setBoolPref("browser.ml.linkPreview.longPress", true);
            }
          },
          watch: ["zen.glance.enabled", "browser.ml.linkPreview.enabled"],
        }),
      }),
      myRow({ icon: "move-cursor.svg", title: "Key to hold", desc: "Hold it while clicking a link to open the floating window.", when: () => getPref("zen.glance.enabled", true), watch: ["zen.glance.enabled"],
        control: myPrefSelect("zen.glance.activation-method", [{ value: "alt", label: "⌥ Option + click" }, { value: "ctrl", label: "⌃ Control + click" }, { value: "shift", label: "⇧ Shift + click" }, { value: "meta", label: "⌘ Command + click" }], "alt") }),
    ]),
    myGroup("Playing", [
      myRow({ icon: "media-play.svg", title: "Media player while something plays", desc: "Play, pause, skip and sound for a video or music in another tab.", control: myPrefToggle("core.media-controls.show", { fallback: true }) }),
      myRow({ icon: "screen.svg", title: "Picture-in-Picture", desc: "Pop a video out into its own small window.", control: myPrefToggle("media.videocontrols.picture-in-picture.video-toggle.enabled", { fallback: true }) }),
      myRow({ icon: "media-play.svg", title: "Picture-in-Picture when switching tabs", desc: "A playing video pops out when you leave its tab.", control: myPrefToggle("media.videocontrols.picture-in-picture.enable-when-switching-tabs.enabled") }),
      myRow({ icon: "media-next.svg", title: "Media keys", desc: "Keyboard and headset keys control what plays.", control: myPrefToggle("media.hardwaremediakeys.enabled", { fallback: true }) }),
      myRow({ icon: "media-play.svg", title: "Play DRM-protected content", desc: "Needed by Netflix, Spotify and other streaming sites.", control: myPrefToggle("media.eme.enabled", { fallback: true }) }),
    ]),
  ]);

// ---- Tools section (11 Dec 2026, 6.47 recording) -----------------------------
/** A segmented choice for a pref. */
function myPrefSeg(pref, options, fallback) {
  const g = el("div", { class: "my-seg", role: "radiogroup" });
  for (const [value, label] of options) {
    const b = el("button", { type: "button", role: "radio", text: label, "data-value": String(value) });
    b.addEventListener("click", () => setPref(pref, value));
    g.append(b);
  }
  const sync = () => {
    const v = getPref(pref, fallback);
    for (const b of g.children) {
      b.toggleAttribute("on", b.dataset.value == String(v));
      b.setAttribute("aria-checked", b.dataset.value == String(v));
    }
  };
  sync();
  watchPref(pref, sync);
  return g;
}
/** A small note under a group. */
const myNote = text => el("p", { class: "my-note", text });

MY_PAGES["addons-extensions"] = () => {
  let list = el("section", { class: "my-group" });
  const draw = async () => {
    let addons = [];
    try {
      addons = (await lazy.AddonManager.getAddonsByTypes(["extension", "theme"])).filter(a => !a.hidden && !a.isBuiltin && !a.isSystem);
    } catch (e) {
      console.error("extensions", e);
    }
    addons.sort((a, b) => a.name.localeCompare(b.name));
    const rows = addons.map(addon => {
      const row = myRow({
        title: addon.name + (addon.type == "theme" ? " · theme" : ""),
        desc: addon.description || (addon.version ? `Version ${addon.version}` : ""),
        control: [
          addon.optionsURL && addon.isActive && myButton("Options", () => openInBrowser(addon.optionsURL)),
          myButton("Remove", async () => {
            if (window.confirm(`Remove “${addon.name}” from ${BRAND_NAME}?`)) {
              await addon.uninstall();
              draw();
            }
          }),
          myToggle({ get: () => addon.isActive, set: async on => {
            await (on ? addon.enable() : addon.disable());
            draw();
          } }),
        ],
      });
      // The extension's own icon instead of a line icon.
      row.querySelector(".my-ic").style.setProperty("--ic", `url("${addon.iconURL || "chrome://mozapps/skin/extensions/extensionGeneric.svg"}")`);
      row.querySelector(".my-ic").setAttribute("picture", "");
      return row;
    });
    if (!rows.length) {
      rows.push(myRow({ icon: "extension.svg", title: "No extensions yet", desc: "Find one on Firefox Add-ons; it shows here once installed." }));
    }
    const next = myGroup(addons.length ? `Installed · ${addons.length}` : "Installed", rows);
    list.replaceWith(next);
    list = next;
  };
  whenShown(list, draw);
  return myPage("Tools", "Extensions", `Firefox add-ons that give ${BRAND_NAME} new features.`, [
    list,
    myGroup("Find more", [myRow({ icon: "search-page.svg", title: "Firefox Add-ons", desc: "Opens the add-ons site in a new tab.", control: myButton("Find extensions…", () => openInBrowser("https://addons.mozilla.org/firefox/extensions/"), { quick: "Find extensions", main: true }) })]),
  ]);
};

MY_PAGES["addons-mods"] = () => {
  const manager = modsManager();
  const status = myNote("");
  const say = t => (status.textContent = t);
  const page = myPage("Tools", "Mods", `Small changes to how ${BRAND_NAME} looks, made by others.`, [
    myGroup("Mods", [
      myRow({ icon: "paintbrush.svg", title: "Use mods", desc: "Off: every mod stops at once, without removing them.", control: myPrefToggle("zen.themes.disable-all", { invert: true }) }),
      myRow({ icon: "reload.svg", title: "Update mods on startup", desc: `Gets new versions of your mods when ${BRAND_NAME} starts.`, control: myPrefToggle("zen.mods.auto-update", { fallback: true }) }),
    ]),
  ]);
  const listGroup = el("div");
  const draw = async () => {
    let mods = {};
    try {
      mods = (await manager?.getMods()) ?? {};
    } catch (e) {
      console.error("mods", e);
    }
    const list = Object.values(mods).sort((a, b) => a.name.localeCompare(b.name));
    const rows = [];
    for (const mod of list) {
      const prefsBox = el("div", { class: "my-row my-row-block my-mod-prefs", hidden: true });
      rows.push(
        myRow({
          icon: "paintbrush.svg",
          title: `${mod.name} · v${mod.version ?? "1.0.0"}`,
          desc: mod.description || "",
          control: [
            mod.preferences && myButton("Settings", async () => {
              if (!prefsBox.childElementCount) {
                try {
                  for (const entry of (await manager.getModPreferences(mod)) ?? []) {
                    const r = buildModPreference(entry);
                    if (r) {
                      prefsBox.append(r);
                    }
                  }
                } catch (e) {
                  console.error("mod settings", e);
                }
                if (!prefsBox.childElementCount) {
                  prefsBox.append(myNote("This mod has no settings."));
                }
              }
              prefsBox.hidden = !prefsBox.hidden;
            }),
            mod.homepage && myButton("Website", () => openInBrowser(mod.homepage)),
            myButton("Remove", async () => {
              if (window.confirm(`Remove the mod “${mod.name}”?`)) {
                await manager.removeMod(mod.id);
                draw();
              }
            }),
            myToggle({ get: () => mod.enabled === undefined || mod.enabled, set: async on => {
              await (on ? manager.enableMod(mod.id) : manager.disableMod(mod.id));
              mod.enabled = on;
              manager.triggerModsUpdate();
            } }),
          ],
        }),
        prefsBox
      );
    }
    if (!rows.length) {
      rows.push(myRow({ icon: "paintbrush.svg", title: "No mods yet", desc: "Get one from the store, or import a file." }));
    }
    listGroup.replaceChildren(myGroup(list.length ? `Installed · ${list.length}` : "Installed", rows));
  };
  const pick = async (title, mode) => {
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(window.browsingContext, title, mode);
    if (mode == Ci.nsIFilePicker.modeSave) {
      fp.defaultString = "core-mods.json";
      fp.defaultExtension = "json";
    }
    fp.appendFilter("JSON Files", "*.json");
    const r = await new Promise(resolve => fp.open(resolve));
    return (r == Ci.nsIFilePicker.returnOK || r == Ci.nsIFilePicker.returnReplace) && fp.file ? fp.file.path : null;
  };
  const importMods = async () => {
    say("");
    const path = await pick("Import Mods", Ci.nsIFilePicker.modeOpen);
    if (!path) {
      return;
    }
    try {
      const imported = JSON.parse(await IOUtils.readUTF8(path));
      const current = await manager.getMods();
      let count = 0;
      for (const mod of Object.values(imported)) {
        if (mod?.id) {
          mod.enabled = mod.enabled ?? true;
          current[mod.id] = mod;
          count++;
        }
      }
      await manager.updateMods(current);
      manager.triggerModsUpdate();
      say(`Imported ${count} mod${count == 1 ? "" : "s"}.`);
    } catch (e) {
      say("Couldn't import mods from that file.");
    }
    draw();
  };
  const exportMods = async () => {
    say("");
    const path = await pick("Export Mods", Ci.nsIFilePicker.modeSave);
    if (path) {
      try {
        await IOUtils.writeUTF8(path, JSON.stringify(await manager.getMods(), null, 2));
        say("Mods exported.");
      } catch (e) {
        say("Couldn't export mods.");
      }
    }
  };
  const checkUpdates = async () => {
    say("Checking for updates…");
    try {
      const updates = await manager.checkForModsUpdates();
      manager.triggerModsUpdate();
      say(updates.length ? `Updated ${updates.length} mod${updates.length == 1 ? "" : "s"}.` : "All mods are up to date.");
    } catch (e) {
      say("Couldn't check for updates.");
    }
    draw();
  };
  page.append(
    listGroup,
    myGroup("Get and share", [
      myRow({ icon: "search-page.svg", title: "Mods store", desc: "Browse mods and install them in one click.", control: myButton("Visit store", () => openInBrowser(MODS_STORE_URL), { quick: "Visit store", main: true }) }),
      myRow({ icon: "save.svg", title: "Import or export", desc: `Move your mods to another ${BRAND_NAME} with a file.`, control: [myButton("Import…", importMods), myButton("Export…", exportMods)] }),
      myRow({ icon: "reload.svg", title: "Check for updates", desc: "Looks for new versions now.", control: myButton("Check", checkUpdates, { quick: "Check for updates" }) }),
    ]),
    status
  );
  draw();
  try {
    const pref = manager?.updatePref;
    if (pref) {
      watchPref(pref, draw);
    }
  } catch (e) {}
  return page;
};

// Settings review (11 Dec 2026): the Plugins Menu page was a second place to
// manage plugins (its "Shown in the menu" list repeats each plugin's own
// "Show in the Plugins menu" switch). Its menu rows sit on the Plugins page.
function myPluginsMenuGroup() {
  const keys = () => {
    const k = browserWindow()?.document.getElementById("core-plugins-menu");
    try {
      if (k?.hasAttribute("key") || k?.hasAttribute("keycode")) {
        return lazy.ShortcutUtils.prettifyShortcut(k);
      }
    } catch (e) {}
    return "its shortcut";
  };
  return myGroup("The Plugins menu", [
    // 9.06 recording: "How it opens" (Button / Floating) and "Button place"
    // are gone: the menu is always the floating one.
    // 8.49 recording: the menu's look (Command bar or Drop of ink).
    myRow({ icon: "palette.svg", title: "Menu look", watch: ["core.plugins.menu-look"],
      desc: () => (getPref("core.plugins.menu-look", "list") == "ring" ? "Your plugins as drops round the MYRA mark. One that is on melts into the big drop." : "Type to find a plugin, Return to open it, Space to turn it on or off.") + ` Press ${keys()} to open it in the middle of the window.`,
      control: myPrefSeg("core.plugins.menu-look", [["list", "Command bar"], ["ring", "Drop of ink"]], "list") }),
  ]);
}

MY_PAGES["shortcuts"] = () => {
  const engine = shortcutEngine();
  let groups = [];
  let recording = null;
  const labelOf = id => groups.flatMap(g => g.entries).find(e => e.id == id)?.label ?? null;
  const search = el("input", { type: "search", class: "my-input my-search", placeholder: "Search shortcuts" });
  const list = el("div");
  const refresh = async () => {
    groups = await engine.collect();
    render();
  };
  const onKey = event =>
    handleShortcutKey(event, engine, recording, {
      stop: () => {
        recording = null;
        render();
      },
      done: () => {
        recording = null;
        refresh();
      },
      labelOf,
    });
  window.addEventListener("keydown", onKey, true);
  paneCleanups.push(() => window.removeEventListener("keydown", onKey, true));
  const render = () => {
    const q = search.value.trim().toLowerCase();
    const parts = [];
    for (const g of groups) {
      const shown = g.entries.filter(e => !q || e.label.toLowerCase().includes(q) || e.shortcut.toLowerCase().includes(q));
      if (!shown.length) {
        continue;
      }
      parts.push(
        myGroup(g.title, shown.map(e => {
          const on = recording == e.id;
          const kbd = el("button", { type: "button", class: "my-kbd", text: on ? "Press keys…" : e.shortcut || "None" });
          kbd.toggleAttribute("recording", on);
          kbd.toggleAttribute("empty", !e.shortcut && !on);
          kbd.addEventListener("click", () => {
            recording = on ? null : e.id;
            render();
          });
          const row = el("div", { class: "my-row my-key-row" }, el("div", { class: "my-text" }, el("b", { class: "my-name", text: e.label })),
            el("div", { class: "my-ctl" }, e.customized ? myButton("Reset", () => {
              lazy.CustomKeys.resetKey(e.id);
              refresh();
            }) : null, kbd));
          return row;
        }))
      );
    }
    if (!parts.length && groups.length) {
      parts.push(myNote("No shortcuts match."));
    }
    list.replaceChildren(...parts);
  };
  search.addEventListener("input", render);
  refresh();
  const page = myPage("Tools", "Shortcuts", "Click one, press the new keys. Esc cancels, Delete removes.", []);
  page.append(
    el("div", { class: "my-search-bar" }, search, myButton("Reset all", () => {
      if (window.confirm("Reset every shortcut to its default?")) {
        lazy.CustomKeys.resetAll();
        refresh();
      }
    }, { quick: "Reset all" })),
    list
  );
  return page;
};

MY_PAGES["system-downloads"] = () => {
  const folder = () => {
    const dir = getPref("browser.download.dir", "");
    return !dir || getPref("browser.download.folderList", 1) != 2 ? "Downloads" : dir;
  };
  return myPage("Tools", "Downloads", "Where files are saved, and what happens next.", [
    myGroup("Saving", [
      myRow({ icon: "folder.svg", title: "Save files to", desc: folder, watch: ["browser.download.dir", "browser.download.folderList"], control: myButton("Choose…", () => chooseDownloadFolder()) }),
      myRow({ icon: "folder.svg", title: "Ask where to save each file", desc: "Off: files go straight to the folder above.", control: myPrefToggle("browser.download.useDownloadDir", { fallback: true, invert: true }) }),
      myRow({ icon: "save.svg", title: "Other file types", desc: "Files that have no rule under Files and applications.",
        control: mySelect({ options: [{ value: false, label: "Save automatically" }, { value: true, label: "Ask to open or save" }], get: () => getPref("browser.download.always_ask_before_handling_new_types", false), set: v => Services.prefs.setBoolPref("browser.download.always_ask_before_handling_new_types", v), watch: ["browser.download.always_ask_before_handling_new_types"] }) }),
      myRow({ icon: "open.svg", title: "Files and applications", desc: "What opens PDFs, images, mail links and more.", control: myButton("Manage…", () => openFullSettings("paneDownloads")) }),
    ]),
    myGroup("When a download starts", [
      myRow({ icon: "downloads.svg", title: "Show the downloads list", desc: "Opens the list so you can follow it.", control: myPrefToggle("browser.download.alwaysOpenPanel", { fallback: true }) }),
      myRow({ icon: "private-window.svg", title: "Delete private downloads on close", desc: "Files from a private window go when it closes.", control: myPrefToggle("browser.download.deletePrivate") }),
    ]),
  ]);
};

MY_PAGES["spaces-main"] = () => {
  const accounts = myGroup("Main Google account", []);
  const box = accounts.querySelector(".my-box");
  (() => {
    let CoreSpaces;
    try {
      ({ CoreSpaces } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreSpaces.sys.mjs"));
    } catch (e) {
      box.append(myRow({ icon: "container-tab.svg", title: "Not available", desc: "Accounts could not be read." }));
      return;
    }
    const win = Services.wm.getMostRecentBrowserWindow();
    const spaces = (win?.gZenWorkspaces?.getWorkspaces?.() ?? []).map(sp => ({ name: sp.name || "Space", context: sp.containerTabId || 0 }));
    if (!spaces.length) {
      box.append(myRow({ icon: "container-tab.svg", title: "No spaces yet" }));
      return;
    }
    const rows = new Map();
    const draw = (sp, found) => {
      const chosen = CoreSpaces.mainAccounts()[String(sp.context)];
      let control;
      if (!found) {
        control = el("span", { class: "my-note-inline", text: "Looking…" });
      } else {
        const options = [{ value: "", label: found.length ? "Not chosen" : "No Google account" }];
        for (const email of new Set([...found, ...(chosen ? [chosen] : [])])) {
          options.push({ value: email, label: email });
        }
        control = mySelect({ options, get: () => CoreSpaces.mainAccounts()[String(sp.context)] ?? "", set: v => CoreSpaces.setMainAccount(sp.context, v), watch: [CoreSpaces.MAIN_ACCOUNTS_PREF] });
      }
      const row = myRow({ icon: "container-tab.svg", title: sp.name, control });
      rows.get(sp.context)?.replaceWith(row) ?? box.append(row);
      rows.set(sp.context, row);
    };
    const cached = CoreSpaces.cachedAccounts();
    spaces.forEach(sp => draw(sp, cached[String(sp.context)] ?? null));
    whenShown(accounts, () => setTimeout(() => {
      for (const sp of spaces) {
        CoreSpaces.accountsOfSpace(win, sp.context)
          .then(found => {
            if (JSON.stringify(cached[String(sp.context)]) != JSON.stringify(found)) {
              draw(sp, found);
            }
          })
          .catch(() => !cached[String(sp.context)] && draw(sp, []));
      }
    }, 350));
  })();
  accounts.append(myNote("Google and YouTube pages in a space always use its main account, even after you switch account inside them."));
  return myPage("Tools", "Spaces", "Separate places for work, home and projects.", [
    myGroup("Moving between spaces", [
      myRow({ icon: "palette.svg", title: "Space switch animation", desc: "How the sidebar changes when you go to another space.",
        control: mySelect({ options: [{ value: "slide", label: "Slide" }, { value: "none", label: "None" }], get: () => (getPref("core.spaces.switch-animation", "slide") == "none" ? "none" : "slide"), set: v => setPref("core.spaces.switch-animation", v), watch: ["core.spaces.switch-animation"] }) }),
      myRow({ icon: "split.svg", title: "Follow a container to its space", desc: "Opening a container's tab takes you to the space that uses it.", control: myPrefToggle("zen.workspaces.force-container-workspace") }),
      myRow({ icon: "window.svg", title: "Sync only pinned tabs between windows", desc: "Off: every tab is the same in all windows.", control: myPrefToggle("zen.window-sync.sync-only-pinned-tabs") }),
    ]),
    accounts,
    // 9.08 recording (17 Dec 2026): the space picture next to the address bar.
    myGroup("Space picture", [
      myRow({ icon: "camera.svg", title: "Shape", desc: "Round, or a long, very rounded bar. Tabs on top.", control: myPrefSeg("core.top.space-shape", [["round", "Round"], ["long", "Long"]], "round") }),
      myRow({ icon: "arrows-expand.svg", title: "Length", desc: "How long the bar is.", when: () => getPref("core.top.space-shape", "round") == "long", watch: ["core.top.space-shape"], control: myPrefSlider("core.top.space-length", 30, 90, 56, v => v + " px") }),
    ]),
    myGroup("Pinned tabs and Essentials", [
      myRow({ icon: "pin.svg", title: "Restore pinned tabs on startup", desc: "Each pinned tab goes back to the address you pinned.", control: myPrefToggle("zen.pinned-tab-manager.restore-pinned-tabs-to-pinned-url") }),
      myRow({ icon: "essential-add.svg", title: "Essentials per container", desc: "Each container keeps its own Essentials.", control: myPrefToggle("zen.workspaces.separate-essentials") }),
      myRow({ icon: "essential-add.svg", title: "Always show “Add to Essentials”", desc: "Keeps the empty Essentials box visible.", control: myPrefToggle("core.essentials.always-show-promo") }),
    ]),
  ]);
};

MY_PAGES["spaces-containers"] = () =>
  myPage("Tools", "Containers", "Separate logins, so you can be signed in twice.", [
    myGroup("Container tabs", [
      myRow({ icon: "container-tab.svg", title: "Use container tabs", desc: "Off: every tab shares one set of cookies.", control: myPrefToggle("privacy.userContext.enabled", { fallback: true }) }),
      myRow({ icon: "plus.svg", title: "Choose a container for each new tab", desc: "Clicking + asks which container.", when: () => getPref("privacy.userContext.enabled", true), watch: ["privacy.userContext.enabled"], control: myPrefToggle("privacy.userContext.newTabContainerOnLeftClick.enabled") }),
      myRow({ icon: "link.svg", title: "No containers for links from other apps", desc: "Links from Mail, Slack and others open without one.", when: () => getPref("privacy.userContext.enabled", true), watch: ["privacy.userContext.enabled"], control: myPrefToggle("browser.link.force_default_user_context_id_for_external_opens") }),
      myRow({ icon: "container-tab.svg", title: "Hide the default container mark", desc: "No coloured line on tabs that use the default.", when: () => getPref("privacy.userContext.enabled", true), watch: ["privacy.userContext.enabled"], control: myPrefToggle("zen.workspaces.hide-default-container-indicator") }),
    ]),
    myGroup("Your containers", [
      myRow({ icon: "manage.svg", title: "Manage containers", desc: "Add, rename, recolour or remove containers.", control: myButton("Manage…", () => openFullSettings("paneContainers"), { quick: "Manage containers", main: true }) }),
    ]),
  ]);

// ---- Plugins (11 Dec 2026, 6.57 recording) -----------------------------------
// What each plugin itself does while a setting was never changed (read from
// the plugins' own code), so a toggle never shows the opposite.
const MY_PLUGIN_DEFAULTS = {
  "core.shield.ads": true, "core.shield.trackers": true, "core.shield.annoyances": false, "core.shield.fingerprinting": true,
  "core.darkmode.leave-dark": true,
  "core.cinema.fullscreen": false, "core.cinema.ambient": true, "core.cinema.autoplay-next": true, "core.cinema.quiet-tabs": true,
  "core.youtube.redesign": true, "core.youtube-accent.enabled": true, "core.youtube.slim-sidebar": true, "core.youtube.spotlight": true, "core.youtube.hide-shorts": false, "core.youtube.hover-preview": true,
};
/** One old-style settings row, drawn as a browser row. */
function myFromRow(r) {
  if (r.kind == "custom" || r.kind == "node") {
    const n = r.build();
    return el("div", { class: "my-row my-row-block my-legacy" }, n);
  }
  const title = String(r.label ?? "").replace(/:\s*$/, "");
  const icon = r.icon || (r.kind == "select" ? "sliders.svg" : r.kind == "button" ? "open.svg" : "sliders.svg");
  if (r.kind == "switch" || r.kind == "check") {
    const control = r.get
      ? myToggle({ get: r.get, set: r.set, watch: [r.pref, ...(r.watch ?? [])].filter(Boolean) })
      : myPrefToggle(r.pref, { invert: !!r.invert, fallback: MY_PLUGIN_DEFAULTS[r.pref] ?? false });
    return myRow({ icon, title, desc: r.description, control, lock: r.lock, watch: r.watch });
  }
  if (r.kind == "select") {
    const control = mySelect({
      options: r.options,
      get: r.get ?? (() => getPref(r.pref, r.options[0]?.value)),
      set: r.set ?? (v => (typeof v == "boolean" ? Services.prefs.setBoolPref(r.pref, v) : setPref(r.pref, v))),
      watch: r.pref ? [r.pref] : [],
    });
    return myRow({ icon, title, desc: r.description, control });
  }
  if (r.kind == "button" || r.kind == "action") {
    return myRow({ icon, title, desc: r.description, control: myButton(r.button || "Open", () => (r.action ?? r.onclick)?.()) });
  }
  return null;
}

/** A plugin's own settings (its old sections), as the browser groups. Returns {about, groups}. */
function myPluginBody(plugin) {
  let about = "";
  const groups = [];
  let loose = [];
  const flush = () => {
    if (loose.length) {
      groups.push(myGroup(groups.length ? "More" : "Use it", loose));
      loose = [];
    }
  };
  for (const sec of plugin.sections()) {
    if (sec.kind == "text") {
      about ||= sec.text;
      continue;
    }
    if (sec.kind == "node") {
      loose.push(el("div", { class: "my-row my-row-block my-legacy" }, sec.build()));
      continue;
    }
    if (sec.kind == "cards") {
      const rows = (sec.rows ?? []).map(myFromRow).filter(Boolean);
      for (const f of sec.footer ?? []) {
        const b = myButton(String(f.label).replace(/ Now$/, " now"), async ev => {
          const btn = ev.currentTarget;
          btn.disabled = true;
          try {
            await f.action();
          } finally {
            btn.disabled = false;
          }
        });
        rows.push(myRow({ icon: "reload.svg", title: f.label.replace(/ Now$/, ""), desc: "Gets the newest block lists now.", control: b }));
      }
      if (!sec.title && rows.every(r => r.classList.contains("my-legacy")) && !sec.note) {
        loose.push(...rows);
        continue;
      }
      flush();
      const g = myGroup(sec.title || (groups.length ? "Settings" : "Use it"), rows, sec);
      if (sec.note) {
        g.append(myNote(sec.note));
      }
      groups.push(g);
    }
  }
  flush();
  if (MENU_PLUGINS.includes(plugin.id)) {
    const HID = MENU_HIDDEN_PREF;
    const hidden = () => getPref(HID, "").split(",").filter(Boolean);
    groups.push(myGroup("Plugins menu", [myRow({ icon: "menu.svg", title: "Show in the Plugins menu", desc: "The Plugins menu lists it.",
      control: myToggle({ get: () => !hidden().includes(plugin.id), set: on => {
        const next = hidden().filter(h => h != plugin.id);
        if (!on) {
          next.push(plugin.id);
        }
        setPref(HID, next.join(","));
      }, watch: [HID] }) })]));
  }
  return { about, groups };
}

/** What a plugin is doing now, in a few words. */
async function pluginStatus(plugin) {
  if (!getPref(plugin.pref, true)) {
    return "Off";
  }
  let text = "";
  try {
    text = await plugin.status();
  } catch (e) {}
  return text && text != "Off" ? text : plugin.tagline || "On";
}

/** One plugin: its banner with the switch (unless its row in the list says it), what it does and its settings. */
function pluginDetail(plugin, { banner = true } = {}) {
  const detail = el("div", { class: "my-pl-detail" });
  detail.style.setProperty("--pc", pluginColor(plugin));
  const status = banner && el("span", { class: "my-pl-status" });
  const sync = async () => {
    detail.toggleAttribute("off", !getPref(plugin.pref, true));
    if (banner) {
      status.textContent = await pluginStatus(plugin);
    }
  };
  if (banner) {
    detail.append(el("div", { class: "my-pl-hero" },
      el("span", { class: "my-pl-wash" }),
      el("span", { class: "my-pl-big" }, pluginGlyph(plugin.id, "my-pl-big-g")),
      el("div", { class: "my-pl-hero-text" }, el("h3", { text: plugin.title }), status),
      pluginToggle(plugin)));
  }
  const { about, groups } = myPluginBody(plugin);
  detail.append(about ? el("p", { class: "my-pl-about", text: about }) : "", el("div", { class: "my-pl-body" }, ...groups));
  // A plugin that is off keeps its settings visible but quiet.
  sync();
  for (const pref of plugin.watch ?? [plugin.pref]) {
    watchPref(pref, () => detail.isConnected && setTimeout(sync, 250));
  }
  return detail;
}

const pluginColor = plugin => (PLUGIN_LOOKS[plugin.id] ?? PLUGIN_LOOKS.shield)[0];
const pluginToggle = plugin => myToggle({ get: () => !!getPref(plugin.pref, true), set: on => setPref(plugin.pref, on), watch: [plugin.pref] });

MY_PAGES["plugins"] = () => {
  const wanted = NATIVE_PLUGINS.find(p => p.id == SettingsKit.pluginToExpand);
  SettingsKit.pluginToExpand = null;
  const page = myPage("Tools", "Plugins", `Built into ${BRAND_NAME}. Pick one to set it up.`, []);
  page.append(...SettingsKit.shell.pluginsPage(NATIVE_PLUGINS, wanted));
  return page;
};

window.addEventListener("unload", () => {
  for (const [name, observer] of prefObservers.splice(0)) {
    Services.prefs.removeObserver(name, observer);
  }
  paneCleanups.splice(0).forEach(cleanup => cleanup());
});

Object.assign(SettingsKit, {
  myNote, myPluginsMenuGroup, myPrefSeg, pluginColor, pluginDetail, pluginStatus, pluginToggle,
});
})();
