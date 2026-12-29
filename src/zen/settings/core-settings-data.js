/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Every setting described as data, and the list of pages. A new setting is an
 * entry in PANES.
 */

"use strict";
(() => {
const {
  buildFolderIcons, buildFolderLooks, buildFontsCard, buildLookPicker, buildMemoryUsageRow,
  buildPasswordList, buildPrimaryPasswordRow, buildSidebarScreen, buildSiteDataSizeRow,
  buildTabLayoutPicker, dohProviders, getDefaultZoom, getPref, lazy, openDialog, openExceptions,
  openInBrowser, openSitePermissions, setDefaultZoom, setPref, titledNode,
} = SettingsKit;

// ---------------------------------------------------------------------------
// Settings, described as data
// ---------------------------------------------------------------------------

/*
 * The pages drawn from rows of data (coreBuildSection). A page that is not
 * here is drawn by its own code, in MY_PAGES.
 *
 * A page has sections: "cards" (switches, menus, buttons), "form" (ticks),
 * "text" (a line of text) or "node" (its own drawing). layout: only shown with
 * tabs on the side ("vertical") or on top ("horizontal").
 */
/** What "Use recommended performance settings" puts back. */
const ENGINE_PREFS = ["layers.acceleration.disabled", "dom.ipc.processCount"];
const ROW_PAGES = {
  "look-text": [
    {
      kind: "cards",
      title: "How big is everything?",
      blurb: "Zoom and font size for every website.",
      rows: [
        {
          kind: "select",
          label: "Default zoom",
          icon: "zoom-out.svg",
          options: [30, 50, 67, 80, 90, 100, 110, 120, 133, 150, 170, 200, 240, 300].map(
            v => ({ value: v, label: `${v}%` })
          ),
          get: getDefaultZoom,
          set: setDefaultZoom,
        },
        {
          kind: "switch",
          label: "Zoom text only",
          icon: "text-size.svg",
          pref: "browser.zoom.full",
          invert: true,
        },
        {
          kind: "select",
          label: "Font size",
          icon: "text-title-case.svg",
          pref: "font.size.variable.x-western",
          options: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 44, 48, 56, 64, 72].map(
            v => ({ value: v, label: String(v) })
          ),
        },
        {
          kind: "action",
          label: "Font family and advanced font settings",
          icon: "text-uppercase.svg",
          button: "Fonts…",
          action: () => openDialog("chrome://browser/content/preferences/dialogs/fonts.xhtml"),
        },
        {
          kind: "select",
          label: "Override website colours",
          icon: "eyedropper.svg",
          pref: "browser.display.document_color_use",
          options: [
            { value: 0, label: "Automatic" },
            { value: 1, label: "Off" },
            { value: 2, label: "Custom" },
          ],
        },
        {
          kind: "action",
          label: "Custom colours",
          icon: "palette.svg",
          button: "Colours…",
          action: () => openDialog("chrome://browser/content/preferences/dialogs/colors.xhtml"),
        },
      ],
    },
    {
      kind: "text",
      text: `Change the font everywhere in ${BRAND_NAME}: the sidebar, the address bar, menus, panels and Settings. Pick a quick style, or any font on your Mac.`,
    },
    { kind: "node", build: buildFontsCard },
  ],
  "tabs-layout": [
    {
      kind: "form",
      title: "Where do tabs sit?",
      blurb: "In the sidebar, or in a row along the top.",
      rows: [
        {
          // Tabs in the sidebar (Vertical) or in a row on top of the
          // window (Horizontal).
          kind: "custom",
          label: "Tab layout",
          build: buildTabLayoutPicker,
        },
      ],
    },
    {
      layout: "vertical",
      kind: "form",
      title: "Address bar",
      blurb: "Where the address bar sits with vertical tabs.",
      rows: [
        {
          // the address bar and buttons on top of the page, or
          // Zen's: buttons beside the window buttons and the address bar
          // above the pinned tabs, with the page using the full height.
          kind: "custom",
          label: "Look",
          build: buildLookPicker,
        },
      ],
    },
    {
      kind: "form",
      title: "In both layouts",
      blurb: "The “New Tab” button and page pictures.",
      rows: [
        {
          kind: "select",
          // (With tabs on top, "Above the Tabs" puts it before the tabs.)
          // Settings review (11 Dec 2026): also says whether the sidebar
          // shows it at all (was a second row, "Show the “New Tab” button
          // in the tab list", on the Sidebar page).
          label: "“New Tab” button",
          pref: "zen.view.show-newtab-button-top",
          watch: ["zen.tabs.show-newtab-vertical"],
          options: [
            { value: "end", label: "After the Last Tab" },
            { value: "top", label: "Above the Tabs" },
            { value: "hidden", label: "Hidden (sidebar only)" },
          ],
          get: () =>
            !getPref("zen.tabs.show-newtab-vertical", true) ? "hidden" : getPref("zen.view.show-newtab-button-top", false) ? "top" : "end",
          set: value => {
            Services.prefs.setBoolPref("zen.tabs.show-newtab-vertical", value != "hidden");
            if (value != "hidden") {
              Services.prefs.setBoolPref("zen.view.show-newtab-button-top", value == "top");
            }
          },
        },
        {
          // A small picture of the page in the card that appears when you
          // rest the mouse on a tab.
          kind: "check",
          label: "Show a picture of the page when you rest on a tab",
          pref: "core.tabs.card-preview",
        },
      ],
    },
  ],
  "custom-folders": [
    { layout: "vertical", kind: "node", build: () => titledNode("Folders", buildFolderLooks()) },
    { layout: "vertical", kind: "node", build: buildFolderIcons },
  ],
  "tabs-sidebar": [
    { layout: "horizontal", kind: "text", text: "These settings are for vertical tabs. Switch to vertical tabs in Appearance \u203a Layout to use them." },
    {
      layout: "vertical",
      kind: "form",
      title: "Sidebar",
      rows: [
        {
          kind: "check",
          label: "Show the sidebar on the right",
          pref: "zen.tabs.vertical.right-side",
        },
        {
          // How fast the sidebar slides away and back (⌘S, or the button).
          kind: "select",
          label: "Hide and show speed",
          pref: "core.sidebar.speed",
          options: [
            { value: "very-fast", label: "Very fast" },
            { value: "fast", label: "Fast" },
            { value: "normal", label: "Normal" },
            { value: "relaxed", label: "Relaxed" },
            { value: "instant", label: "Instant" },
          ],
        },
        {
          // The menu of the + at the bottom of the sidebar.
          kind: "select",
          label: "+ menu",
          pref: "core.create-menu.style",
          options: [
            { value: "default", label: "Default" },
            { value: "arc", label: "Arc" },
          ],
        },
      ],
    },
    { layout: "vertical", kind: "node", build: buildSidebarScreen },
  ],
  "protect-privacy": [
    {
      kind: "cards",
      rows: [
        {
          kind: "link",
          label: "Ads, trackers and fingerprinting",
          description: `Blocked by ${BRAND_NAME} Firewall in Native Plugins`,
          icon: "security-fill.svg",
          tone: "purple",
          pane: "plugins",
          expand: "shield",
        },
      ],
    },
    {
      kind: "cards",
      title: "Tracking Protection",
      rows: [
        // Settings review (11 Dec 2026): the Firewall sets Firefox's own
        // tracking protection itself (CoreShield #applyTrackers), so its
        // switches are not shown here; changing them fought the Firewall.
        {
          kind: "action",
          label: "Sites with tracking protection turned off",
          icon: "manage.svg",
          button: "Exceptions…",
          action: () =>
            openDialog("chrome://browser/content/preferences/dialogs/permissions.xhtml", {
              permissionType: "trackingprotection",
              disableETPVisible: true,
              prefilledHost: "",
              hideStatusColumn: true,
            }),
        },
        {
          kind: "action",
          label: "Protections dashboard",
          description: "See what has been blocked for you.",
          icon: "security.svg",
          button: "Open",
          action: () => openInBrowser("about:protections"),
        },
      ],
    },
    {
      kind: "cards",
      title: "History",
      rows: [
        {
          kind: "switch",
          label: "Remember browsing and download history",
          icon: "history.svg",
          tone: "red",
          pref: "places.history.enabled",
        },
        {
          kind: "switch",
          label: "Remember search and form history",
          icon: "search-glass.svg",
          pref: "browser.formfill.enable",
        },
        {
          kind: "switch",
          label: "Always use private browsing",
          description: `Never remember history. Restarts ${BRAND_NAME}.`,
          icon: "private-window.svg",
          pref: "browser.privatebrowsing.autostart",
        },
        {
          kind: "switch",
          // Also clears cookies when "What to clear" includes them (the
          // separate cookies switch used this same pref; settings review).
          label: `Clear data when ${BRAND_NAME} closes`,
          icon: "forget.svg",
          tone: "orange",
          pref: "privacy.sanitize.sanitizeOnShutdown",
        },
        {
          kind: "action",
          label: `What to clear when ${BRAND_NAME} closes`,
          icon: "sliders.svg",
          button: "Settings…",
          action: () =>
            openDialog("chrome://browser/content/sanitize_v2.xhtml", { mode: "clearOnShutdown" }),
        },
        {
          kind: "action",
          label: "Sites whose data is never cleared",
          icon: "manage.svg",
          button: "Exceptions…",
          action: () => openExceptions("persist-data-on-shutdown"),
        },
      ],
    },
    {
      kind: "cards",
      title: "Cookies and Site Data",
      rows: [
        { kind: "custom", build: buildSiteDataSizeRow },
        {
          kind: "action",
          label: "Clear browsing data",
          icon: "trash.svg",
          button: "Clear…",
          quick: "Clear browsing data",
          main: true,
          action: () =>
            openDialog("chrome://browser/content/sanitize_v2.xhtml", { mode: "clearSiteData" }),
        },
        {
          kind: "action",
          label: "Clear data for specific sites",
          icon: "persistent-storage.svg",
          button: "Manage…",
          action: () =>
            openDialog("chrome://browser/content/preferences/dialogs/siteDataSettings.xhtml"),
        },
        {
          kind: "action",
          label: "Cookie exceptions",
          icon: "manage.svg",
          button: "Exceptions…",
          action: () =>
            openExceptions("cookie", { blockVisible: true, sessionVisible: true }),
        },
      ],
    },
    {
      kind: "cards",
      title: "Additional protections",
      rows: [
        {
          kind: "switch",
          label: "Tell websites not to sell or share my data",
          icon: "security.svg",
          pref: "privacy.globalprivacycontrol.enabled",
        },
        {
          kind: "switch",
          label: "Suggest email masks (Firefox Relay)",
          icon: "mail.svg",
          pref: "signon.firefoxRelay.feature",
          get: () => getPref("signon.firefoxRelay.feature", "") != "disabled",
          set: checked =>
            Services.prefs.setStringPref("signon.firefoxRelay.feature", checked ? "available" : "disabled"),
        },
      ],
    },
  ],
  "protect-permissions": [
    {
      kind: "cards",
      title: "What sites may use",
      blurb: "The default for new sites, and the sites you allowed or blocked.",
      rows: [
        ...[
          ["Location", "permissions.default.geo", "geo.svg", "geo"],
          ["Camera", "permissions.default.camera", "camera.svg", "camera"],
          ["Microphone", "permissions.default.microphone", "microphone.svg", "microphone"],
          ["Notifications", "permissions.default.desktop-notification", "desktop-notification.svg", "desktop-notification"],
          ["Virtual reality", "permissions.default.xr", "xr.svg", "xr"],
        ].map(([label, pref, icon, sites]) => ({
          kind: "select",
          label,
          icon,
          pref,
          sites,
          options: [
            { value: 0, label: "Ask" },
            { value: 2, label: "Block" },
          ],
        })),
        {
          kind: "select",
          label: "Autoplay",
          icon: "autoplay-media.svg",
          pref: "media.autoplay.default",
          sites: "autoplay-media",
          options: [
            { value: 0, label: "Allow" },
            { value: 1, label: "Block Sound" },
            { value: 5, label: "Block All" },
          ],
        },
        // These have no default to choose, only their list of sites.
        ...[
          ["Speakers", "speaker", "media-unmute.svg"],
          ["Device apps and services", "loopback-network", "screen.svg"],
          ["Local network devices", "local-network", "send-to-device.svg"],
        ].map(([label, type, icon]) => ({
          kind: "action",
          label,
          icon,
          button: "Sites…",
          action: () => openSitePermissions(type),
        })),
      ],
    },
    {
      kind: "cards",
      title: "Pop-ups and extensions",
      rows: [
        {
          kind: "switch",
          label: "Block pop-ups and third-party redirects",
          icon: "popup.svg",
          pref: "dom.disable_open_during_load",
          alsoSet: ["dom.security.framebusting_intervention.enabled"],
        },
        {
          kind: "action",
          label: "Sites allowed to open pop-ups",
          icon: "manage.svg",
          button: "Exceptions…",
          action: () => openExceptions("popup"),
        },
        {
          kind: "switch",
          label: "Warn when websites try to install extensions",
          icon: "extension.svg",
          pref: "xpinstall.whitelist.required",
        },
        {
          kind: "action",
          label: "Sites allowed to install extensions",
          icon: "manage.svg",
          button: "Exceptions…",
          action: () => openExceptions("install"),
        },
      ],
    },
  ],
  "protect-passwords": [
    { kind: "node", build: buildPasswordList },
    {
      kind: "cards",
      title: "Passwords",
      rows: [
        { kind: "switch", label: "Ask to save passwords", icon: "passwords.svg", tone: "blue", pref: "signon.rememberSignons" },
        { kind: "switch", label: "Fill in usernames and passwords automatically", icon: "signature.svg", pref: "signon.autofillForms" },
        { kind: "switch", label: "Suggest strong passwords", icon: "dice.svg", pref: "signon.generation.enabled" },
        { kind: "switch", label: "Alerts about passwords for breached websites", icon: "security-warning.svg", pref: "signon.management.page.breach-alerts.enabled" },
        {
          kind: "switch",
          label: "Require your Mac password to see passwords",
          icon: "permissions.svg",
          get: () => lazy.LoginHelper.getOSAuthEnabled(),
          set: async checked => {
            try {
              await lazy.LoginHelper.trySetOSAuthEnabled(window, checked, "change the password settings", BRAND_NAME);
            } catch (e) {
              console.error(e);
            }
          },
        },
        {
          kind: "action",
          label: "Sites that never save passwords",
          icon: "manage.svg",
          button: "Exceptions…",
          action: () =>
            openExceptions("login-saving", { blockVisible: true, allowVisible: false, hideStatusColumn: true }),
        },
        { kind: "custom", build: buildPrimaryPasswordRow },
      ],
    },
    {
      kind: "cards",
      title: "Payment methods",
      rows: [
        { kind: "switch", label: "Save and fill in payment methods", icon: "save.svg", pref: "extensions.formautofill.creditCards.enabled" },
        {
          kind: "switch",
          label: "Require your Mac password to fill in payment methods",
          icon: "permissions.svg",
          pref: "extensions.formautofill.reauth.optout",
          get: () => {
            try {
              return ChromeUtils.importESModule("resource://gre/modules/shared/FormAutofillUtils.sys.mjs")
                .FormAutofillUtils.getOSAuthEnabled();
            } catch (e) {
              return false;
            }
          },
          set: async checked => {
            try {
              const { FormAutofillPreferences } = ChromeUtils.importESModule(
                "resource://autofill/FormAutofillPreferences.sys.mjs"
              );
              await FormAutofillPreferences.trySetOSAuthEnabled(window, checked);
            } catch (e) {
              console.error(e);
            }
          },
        },
        {
          kind: "action",
          label: "Saved payment methods",
          icon: "manage.svg",
          button: "Manage…",
          action: () => openDialog("chrome://formautofill/content/manageCreditCards.xhtml"),
        },
      ],
    },
    {
      kind: "cards",
      title: "Addresses",
      rows: [
        { kind: "switch", label: "Save and fill in addresses", icon: "home.svg", pref: "extensions.formautofill.addresses.enabled" },
        {
          kind: "action",
          label: "Saved addresses",
          icon: "manage.svg",
          button: "Manage…",
          action: () => openDialog("chrome://formautofill/content/manageAddresses.xhtml"),
        },
      ],
    },
  ],
  "protect-security": [
    {
      kind: "cards",
      title: "Secure connections",
      rows: [
        {
          kind: "select",
          label: "HTTPS-Only Mode",
          description: "Only connect to websites over a secure connection.",
          icon: "security-fill.svg",
          tone: "green",
          watch: ["dom.security.https_only_mode_pbm"],
          pref: "dom.security.https_only_mode",
          options: [
            { value: "all", label: "All Windows" },
            { value: "private", label: "Private Windows Only" },
            { value: "off", label: "Off" },
          ],
          get: () =>
            getPref("dom.security.https_only_mode", false)
              ? "all"
              : getPref("dom.security.https_only_mode_pbm", false)
                ? "private"
                : "off",
          set: value => {
            Services.prefs.setBoolPref("dom.security.https_only_mode", value == "all");
            Services.prefs.setBoolPref("dom.security.https_only_mode_pbm", value == "private");
          },
        },
        {
          kind: "action",
          label: "Sites allowed without HTTPS",
          icon: "manage.svg",
          button: "Exceptions…",
          action: () =>
            openDialog("chrome://browser/content/preferences/dialogs/permissions.xhtml", {
              blockVisible: false,
              sessionVisible: true,
              allowVisible: false,
              prefilledHost: "",
              permissionType: "https-only-load-insecure",
              forcedHTTP: true,
            }),
        },
        {
          kind: "select",
          label: "Secure DNS (DNS over HTTPS)",
          icon: "security.svg",
          pref: "network.trr.mode",
          options: [
            { value: 0, label: "Default" },
            { value: 2, label: "Increased Protection" },
            { value: 3, label: "Max Protection" },
            { value: 5, label: "Off" },
          ],
        },
        {
          kind: "select",
          label: "Secure DNS provider",
          icon: "sliders.svg",
          pref: "network.trr.uri",
          options: dohProviders(),
          get: () => {
            const uri = getPref("network.trr.uri", "") || getPref("network.trr.default_provider_uri", "");
            return dohProviders().some(o => o.value == uri) ? uri : "custom";
          },
          set: value => {
            if (value != "custom") {
              Services.prefs.setStringPref("network.trr.uri", value);
            }
          },
        },
        {
          kind: "input",
          label: "Custom provider address",
          icon: "link.svg",
          placeholder: "https://",
          pref: "network.trr.custom_uri",
        },
        {
          kind: "switch",
          label: "Warn me if secure DNS isn't available",
          icon: "security-warning.svg",
          pref: "network.trr_ui.fallback_was_checked",
        },
        {
          kind: "action",
          label: "Sites that skip secure DNS",
          icon: "manage.svg",
          button: "Exceptions…",
          action: () =>
            openDialog("chrome://browser/content/preferences/dialogs/dohExceptions.xhtml"),
        },
        {
          kind: "action",
          label: "Proxy",
          description: `Configure how ${BRAND_NAME} connects to the internet.`,
          icon: "sliders.svg",
          button: "Settings…",
          action: () =>
            openDialog("chrome://browser/content/preferences/dialogs/connection.xhtml"),
        },
      ],
    },
    {
      kind: "cards",
      title: "Dangerous content",
      rows: [
        {
          kind: "switch",
          label: "Block dangerous and deceptive content",
          icon: "security-warning.svg",
          tone: "red",
          pref: "browser.safebrowsing.malware.enabled",
          alsoSet: ["browser.safebrowsing.phishing.enabled"],
        },
        {
          kind: "switch",
          label: "Block dangerous downloads",
          icon: "downloads.svg",
          pref: "browser.safebrowsing.downloads.enabled",
        },
        {
          kind: "switch",
          label: "Warn about unwanted and uncommon software",
          icon: "security-broken.svg",
          pref: "browser.safebrowsing.downloads.remote.block_potentially_unwanted",
          alsoSet: ["browser.safebrowsing.downloads.remote.block_uncommon"],
        },
      ],
    },
    {
      kind: "cards",
      title: "Certificates",
      rows: [
        {
          kind: "switch",
          label: "Trust root certificates you install yourself",
          icon: "security.svg",
          pref: "security.enterprise_roots.enabled",
        },
        {
          kind: "action",
          label: "Certificates",
          icon: "manage.svg",
          button: "Manage…",
          action: () => openDialog("chrome://pippki/content/certManager.xhtml"),
        },
        {
          kind: "action",
          label: "Security devices",
          icon: "manage.svg",
          button: "Manage…",
          action: () => openDialog("chrome://pippki/content/device_manager.xhtml"),
        },
      ],
    },
  ],
  "system-speed": [
    {
      kind: "cards",
      title: "Save memory",
      blurb: "Sleeping tabs and the memory limit.",
      rows: [
        {
          kind: "select",
          label: "Put unused tabs to sleep",
          description:
            "Saves memory: a tab you have not looked at for a while sleeps and loads again when you click it. Tabs playing sound, sharing, or with something unsaved are never put to sleep.",
          icon: "bolt.svg",
          pref: "core.memory.sleep-after",
          options: [
            { value: 15, label: "After 15 minutes" },
            { value: 30, label: "After 30 minutes" },
            { value: 60, label: "After 1 hour" },
            { value: 120, label: "After 2 hours" },
            { value: 0, label: "Never" },
          ],
        },
        {
          // Memory limit: frees memory quietly (never sleeps tabs). Settings
          // review (11 Dec 2026): its switch and its size are one menu now.
          kind: "select",
          label: "Memory limit",
          description:
            `Above the memory you choose, ${BRAND_NAME} quietly frees memory it does not need while you are not using it. Your tabs stay open and ready.`,
          icon: "persistent-storage.svg",
          pref: "core.memory.limit",
          watch: ["core.memory.limit.enabled"],
          options: [
            { value: 0, label: "Off" },
            { value: 1024, label: "1 GB" },
            { value: 1536, label: "1.5 GB" },
            { value: 2048, label: "2 GB" },
            { value: 3072, label: "3 GB" },
            { value: 4096, label: "4 GB" },
          ],
          get: () => (getPref("core.memory.limit.enabled", false) ? getPref("core.memory.limit", 2048) : 0),
          set: value => {
            if (value) {
              Services.prefs.setIntPref("core.memory.limit", value);
            }
            Services.prefs.setBoolPref("core.memory.limit.enabled", !!value);
          },
        },
        {
          kind: "custom",
          showWhen: { pref: "core.memory.limit.enabled", value: [true] },
          build: buildMemoryUsageRow,
        },
        {
          kind: "switch",
          label: "Also sleep tabs when your Mac is low on memory",
          description: "Firefox's own safety net when your Mac runs short of memory.",
          icon: "persistent-storage.svg",
          pref: "browser.tabs.unloadOnLowMemory",
        },
      ],
    },
    {
      kind: "cards",
      title: "Engine",
      blurb: `How hard ${BRAND_NAME} works your Mac.`,
      rows: [
        {
          kind: "switch",
          label: "Use recommended performance settings",
          icon: "bolt.svg",
          description: "Puts the two settings below back to what suits your Mac.",
          pref: "browser.preferences.defaultPerformanceSettings.enabled",
          watch: ENGINE_PREFS,
          get: () => getPref("browser.preferences.defaultPerformanceSettings.enabled", true) && !ENGINE_PREFS.some(pref => Services.prefs.prefHasUserValue(pref)),
          set: on => {
            Services.prefs.setBoolPref("browser.preferences.defaultPerformanceSettings.enabled", on);
            if (on) {
              ENGINE_PREFS.forEach(pref => Services.prefs.clearUserPref(pref));
            }
          },
        },
        {
          kind: "switch",
          label: "Use hardware acceleration when available",
          icon: "tool-profiler.svg",
          pref: "layers.acceleration.disabled",
          invert: true,
        },
        {
          kind: "select",
          label: "Content process limit",
          icon: "sliders.svg",
          pref: "dom.ipc.processCount",
          options: [1, 2, 3, 4, 5, 6, 7, 8].map(v => ({ value: v, label: String(v) })),
        },
      ],
    },
    {
      kind: "cards",
      title: "Expert",
      blurb: "For people who know what these do.",
      rows: [
        { kind: "switch", label: "Draw everything on the graphics chip (WebRender)", pref: "gfx.webrender.all", icon: "bolt.svg" },
        { kind: "select", label: "Frame rate limit", pref: "layout.frame_rate", icon: "sliders.svg", options: [{ value: -1, label: "Automatic" }, { value: 60, label: "60 fps" }, { value: 120, label: "120 fps" }] },
        { kind: "select", label: "Disk cache", pref: "browser.cache.disk.capacity", icon: "save.svg", options: [{ value: 262144, label: "256 MB" }, { value: 524288, label: "512 MB" }, { value: 1048576, label: "1 GB" }, { value: 2097152, label: "2 GB" }] },
        { kind: "action", label: "Process manager", description: "Memory and power used by each tab", icon: "window.svg", button: "Open", quick: "Process manager", action: () => openInBrowser("about:processes") },
      ],
    },
  ],
  "advanced": [
    {
      kind: "form",
      title: "Advanced",
      blurb: "Quitting and expert preferences.",
      rows: [
        {
          kind: "select",
          label: "How Settings looks",
          description: "Workspace opens in a tab. Studio opens in its own window. Only the one you choose is ever loaded.",
          icon: "window.svg",
          pref: "core.settings.look",
          type: "string",
          options: [
            { label: "Studio (window)", value: "window" },
            { label: "Workspace (tab)", value: "workspace" },
          ],
        },
        {
          kind: "check",
          label: "Warn before quitting with ⌘Q",
          pref: "browser.warnOnQuitShortcut",
        },
        {
          kind: "button",
          label: "Open Advanced Preferences (about:config)",
          quick: "Advanced preferences",
          action: () => openInBrowser("about:config"),
        },
      ],
    },
    {
      kind: "cards",
      title: "Developer",
      rows: [
        { kind: "action", label: "Browser console", description: `Messages and errors from ${BRAND_NAME} itself`, icon: "settings.svg", button: "Open", action: () => {
          try {
            const { BrowserConsoleManager } = ChromeUtils.importESModule("resource://devtools/client/webconsole/browser-console-manager.sys.mjs");
            BrowserConsoleManager.openBrowserConsoleOrFocus();
          } catch (e) {
            console.error("browser console", e);
          }
        } },
        { kind: "switch", label: `Allow debugging ${BRAND_NAME} itself`, description: "Browser toolbox and remote debugging", pref: "devtools.chrome.enabled", alsoSet: ["devtools.debugger.remote-enabled"], icon: "settings.svg" },
        { kind: "action", label: "Support information", description: "about:support", icon: "info.svg", button: "Open", action: () => openInBrowser("about:support") },
      ],
    },
  ],
};

const firewallStrict = () => getPref("core.shield.level", "balanced") == "strict";
/** The Firewall's settings, on its card in Plugins. */
const FIREWALL_SECTIONS = [
  {
    kind: "cards",
    title: "Protections",
    rows: [
      {
        kind: "switch",
        label: "Block ads",
        description: "Every ad on every site, including YouTube video ads.",
        icon: "block.svg",
        tone: "red",
        pref: "core.shield.ads",
      },
      {
        kind: "switch",
        label: "Block trackers",
        description: "Invisible trackers, social trackers, cryptominers and cross-site cookies.",
        icon: "tracking-protection-fill.svg",
        tone: "orange",
        pref: "core.shield.trackers",
      },
      {
        kind: "switch",
        label: "Block cookie banners and pop-ups",
        description: "Cookie consent banners, newsletter pop-ups and other annoyances.",
        icon: "close.svg",
        tone: "purple",
        pref: "core.shield.annoyances",
        get: () => firewallStrict() || getPref("core.shield.annoyances", false),
        set: on => setPref("core.shield.annoyances", on),
        watch: ["core.shield.level"],
        lock: () => firewallStrict() && "Always on at the Strict level.",
      },
      {
        kind: "switch",
        label: "Randomize my fingerprint",
        description: "Sites see a different fingerprint each time, like Brave.",
        icon: "permissions-fill.svg",
        tone: "green",
        pref: "core.shield.fingerprinting",
      },
    ],
    footer: [
      {
        kind: "button",
        label: "Update Filter Lists Now",
        action: async () => {
          const { CoreShield } = ChromeUtils.importESModule(
            "resource:///modules/zen/shield/CoreShield.sys.mjs"
          );
          await CoreShield.updateLists();
        },
      },
    ],
  },
  {
    kind: "cards",
    title: "Level",
    rows: [
      {
        kind: "select",
        label: "Protection level",
        icon: "security.svg",
        pref: "core.shield.level",
        options: [
          { value: "balanced", label: "Balanced" },
          { value: "strict", label: "Strict" },
        ],
      },
    ],
    note: "Balanced works on every site. Strict blocks more (cookie banners and pop-ups, all third-party cookies, more fingerprint signals) and may break a few sites.",
  },
];

/** The lock on the pages a skin draws itself (see applySkinLock). */
const SKIN_LOCK_TOP = "A skin draws its own top bar, address row and toolbar, so these settings change nothing while it is on. They work again when no skin is on.";
const SKIN_LOCK_TABS = "A skin draws its own tabs, so the faded settings change nothing while it is on. The others work as usual.";

// ---------------------------------------------------------------------------
// Every page: its name, its icon and what it is for. CORE_SECTIONS puts them in
// order. layout: only with tabs on the side ("vertical") or on top
// ("horizontal"). words: more words the search finds it by.
// ---------------------------------------------------------------------------
const PANES = [
  { id: "look-theme", label: "Appearance", icon: "palette.svg", about: "The Master colour, the icons and the app icon.", words: "app icon dock logo color theme light dark" },
  { id: "skins-pick", label: "Skins", icon: "wand-sparkle.svg", about: "Finished looks for the window, the Library and the profile menu.", words: "space card photo banner glass cover plain" },
  { id: "look-window", label: "Window", icon: "window.svg", about: "The frame around websites and the window itself." },
  { id: "look-text", label: "Typography", icon: "text-size.svg", about: "How big things are and which fonts they use.", words: "font typeface zoom" },
  { id: "tabs-layout", label: "Layout", icon: "sidebar.svg", about: "Tabs in a sidebar (vertical) or along the top (horizontal).", skinLock: SKIN_LOCK_ALL, words: "horizontal vertical tabs on top sidebar" },
  { id: "custom-tabs", label: "Tabs", icon: "tab.svg", about: "Six ready looks, or your own design with a live preview.", skinLockParts: true, skinLock: SKIN_LOCK_TABS, words: "tab strip chrome brave firefox proton design shape border glow gradient group color" },
  { id: "custom-search", label: "Search Box", icon: "search-glass.svg", about: "The floating search: its look, size, glass and text." },
  { id: "custom-menus", label: "Menus", icon: "menu.svg", about: "The right-click menus: their look, size, glass and text.", words: "context menu" },
  { id: "custom-library", label: "Library", icon: "library.svg", about: "The Library window: size, corners and the dimming behind it.", words: "wallpaper history downloads media easels" },
  { id: "custom-folders", label: "Folders", icon: "folder.svg", about: "How folders look and open. Vertical tabs only.", layout: "vertical", skinLock: SKIN_LOCK_ALL },
  { id: "tabs-sidebar", label: "Sidebar", icon: "sidebars-right.svg", about: "Its side, its speed and the Sidebar Screen.", layout: "vertical", skinLock: SKIN_LOCK_ALL, words: "sidebar screen timer countdown clock video scene mail gmail" },
  { id: "topbar-all", label: "Top Bar", icon: "screen.svg", about: "The address row: its place, glass, field and buttons.", layout: "horizontal", skinLock: SKIN_LOCK_TOP, words: "url toolbar icons order position" },
  { id: "tabs-behaviour", label: "Tabs", icon: "duplicate-tab.svg", about: "Opening, closing and moving between tabs." },
  { id: "tabs-newtab", label: "New Tab", icon: "plus.svg", about: "What opens with \u2318T, and the New Tab page." },
  { id: "browse-start", label: "Startup & Home", icon: "home.svg", about: `What you see when ${BRAND_NAME} opens.` },
  { id: "spaces-main", label: "Spaces", icon: "container-tab.svg", about: "Spaces, accounts, pinned tabs and Essentials.", words: "workspaces google account email youtube gmail" },
  { id: "spaces-containers", label: "Containers", icon: "private-window.svg", about: "Keep logins apart, tab by tab." },
  { id: "browse-search", label: "Search", icon: "search-glass.svg", about: "Engines, shortcuts and suggestions." },
  { id: "browse-reading", label: "Content", icon: "media-play.svg", about: "How websites scroll, react and play." },
  { id: "system-downloads", label: "Downloads", icon: "downloads.svg", about: "Where files go and what happens next." },
  { id: "protect-privacy", label: "Privacy", icon: "tracking-protection.svg", about: "Tracking, cookies, history and site data.", words: "ads trackers fingerprint" },
  { id: "protect-permissions", label: "Site Permissions", icon: "permissions.svg", about: "What websites may use." },
  { id: "protect-passwords", label: "Passwords", icon: "passwords.svg", about: "Saved passwords, payment methods and addresses.", words: "login card" },
  { id: "protect-security", label: "Security", icon: "security.svg", about: "Safe connections, secure DNS and certificates." },
  { id: "plugins", label: "Plugins", icon: "sparkles.svg", about: `Powers built into ${BRAND_NAME}.` },
  { id: "addons-extensions", label: "Extensions", icon: "extension.svg", about: "Add-ons from others.", words: "addon store install firefox" },
  { id: "addons-mods", label: "Mods", icon: "hammer.svg", about: `Small changes to how ${BRAND_NAME} looks.`, words: "themes store install zen" },
  { id: "system-speed", label: "Performance", icon: "bolt.svg", about: "Sleeping tabs, the memory limit and the engine.", words: "speed memory" },
  { id: "shortcuts", label: "Shortcuts", icon: "move-cursor.svg", about: "Click a shortcut to change it.", words: "keyboard keys hotkey" },
  { id: "system-language", label: "Language", icon: "text-title-case.svg", about: "Language, translation and spelling." },
  { id: "profiles", label: "Profiles", icon: "manage.svg", about: "Separate Cores with their own everything." },
  { id: "system-data", label: "Data", icon: "save.svg", about: "Import, backup, sync and updates." },
  { id: "advanced", label: "Advanced", icon: "settings.svg", about: "Quitting and expert preferences." },
];

// Names of older pages, still in saved links.
const OLD_NAMES = {
  appearance: "look-theme",
  fonts: "look-text",
  tabs: "tabs-layout",
  "tabs-top": "tabs-layout",
  folders: "custom-tabs",
  "tab-studio": "custom-tabs",
  "tabs-folders": "custom-tabs",
  "topbar-rows": "topbar-all",
  "topbar-address": "topbar-all",
  "topbar-toolbar": "topbar-all",
  "topbar-arrow": "topbar-all",
  screen: "tabs-sidebar",
  "tab-behaviour": "tabs-behaviour",
  "tabs-opening": "tabs-behaviour",
  "tabs-switching": "tabs-behaviour",
  spaces: "spaces-main",
  "spaces-pinned": "spaces-main",
  general: "browse-start",
  search: "browse-search",
  browsing: "browse-reading",
  "browse-media": "browse-reading",
  privacy: "protect-privacy",
  permissions: "protect-permissions",
  passwords: "protect-passwords",
  security: "protect-security",
  "plugin-shield": "plugins",
  extensions: "addons-extensions",
  downloads: "system-downloads",
  languages: "system-language",
  performance: "system-speed",
  data: "system-data",
};

Object.assign(SettingsKit, { FIREWALL_SECTIONS, OLD_NAMES, PANES, ROW_PAGES });
})();
