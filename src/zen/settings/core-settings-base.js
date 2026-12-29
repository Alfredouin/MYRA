/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * What every part of Settings builds on: reading and saving settings, icons, and
 * the plain rows and controls.
 */

"use strict";
var { BRAND_NAME } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreBrand.sys.mjs");
// 12 Dec 2026 (7.28 recording): the note on every customisation page while a skin is on.
const SKIN_LOCK_ALL = "A skin is a finished look, so your own customisation is switched off while it is on. Pick No skin on the Skins page to change these again.";

// Everything lives in its own scope: on macOS the window also loads
// browser.js (for the menu bar), which defines many global names.
var SettingsKit = {};
(() => {

const { AppConstants } = ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs");
const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ShellService: "moz-src:///browser/components/shell/ShellService.sys.mjs",
  ShortcutUtils: "resource://gre/modules/ShortcutUtils.sys.mjs",
  BrowserWindowTracker: "resource:///modules/BrowserWindowTracker.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
  CustomKeys: "moz-src:///browser/components/customkeys/CustomKeys.sys.mjs",
  AddonManager: "resource://gre/modules/AddonManager.sys.mjs",
  LoginHelper: "resource://gre/modules/LoginHelper.sys.mjs",
  OSKeyStore: "resource://gre/modules/OSKeyStore.sys.mjs",
  LaunchOnLogin: "resource://gre/modules/LaunchOnLogin.sys.mjs",
  MigrationUtils: "moz-src:///browser/components/migration/MigrationUtils.sys.mjs",
  FileUtils: "resource://gre/modules/FileUtils.sys.mjs",
  UpdateUtils: "resource://gre/modules/UpdateUtils.sys.mjs",
});
const FileUtils = { get File() { return lazy.FileUtils.File; } };

const HTML_NS = "http://www.w3.org/1999/xhtml";
const ICONS = "chrome://browser/skin/zen-icons/";
// Drawn icons (24x24 outlines) for the buttons whose own icon is a picture (Top Bar > Buttons).
const DK_TB_ICONS = {
  "library": '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
  "download": '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
  "sidebar-right": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>',
  "puzzle": '<path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z"/>',
  "menu": '<path d="M4 5h16"/><path d="M4 12h16"/><path d="M4 19h16"/>',
};
// A drawn icon as a real SVG element (data-URI masks do not paint in this window).
const dkTbGlyph = id => {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${DK_TB_ICONS[id]}</svg>`, "image/svg+xml");
  const svg = document.importNode(doc.documentElement, true);
  svg.setAttribute("class", "ba-tbl-glyph");
  return svg;
};
/** The choices of a menu, from { value: name }. */
const menuChoices = names => Object.entries(names).map(([value, label]) => ({ value, label }));
const TAB_LOOKS = menuChoices({ chrome: "Chrome", firefox: "Firefox", proton: "Proton", opera: "Opera One", gx: "Opera GX" });
const GROUP_LOOKS = menuChoices({ classic: "Classic", glow: "Glow", brave: "Brave", chrome: "Chrome", outline: "Outline", aurora: "Aurora", island: "Island", badge: "Badge" });
/** Tabs > Colour: the colours of the browser. */
const { ORIGINAL, PAINT_COLOURS, PAINT_PREFS, PAINT_STYLES, PARTS, TAB_LOOK, TAB_STYLES, isPaintTheme, paintNow, paintPicture, resetPrefs, setOwnTheme, setPaintStyle, setPaintTheme, setPartColour, setSeeThrough, setTabStyle, styleOf, wordsOf } =
  ChromeUtils.importESModule("chrome://browser/content/zen-components/CorePaint.sys.mjs");
const ADDRESS_LOOKS = menuChoices({ original: "Original", filled: "Filled", outline: "Outline", glass: "Glass", minimal: "Minimal", raised: "Raised", accent: "Accent", sunken: "Sunken" });
/**
 * Appearance > Search Box: the floating search, from a finished look. Any
 * change makes the search use your design (core.search.look = "custom").
 */
const SEARCH_CUSTOM_PREF = "core.search.custom";
const SEARCH_CUSTOM_DEFAULTS = { radius: 10, width: 765, row: 46, font: 18, title: 13, opacity: 89, blur: 28, glass: false, family: "system", style: "plain" };
const SEARCH_CUSTOM_PRESETS = [
  { id: "arc", label: "Arc", design: {} },
  { id: "spotlight", label: "Spotlight", design: { radius: 24, width: 720, row: 52, font: 21, title: 14, opacity: 78, blur: 40, glass: true } },
  { id: "compact", label: "Compact", design: { radius: 12, width: 580, row: 36, font: 15, title: 12.5, opacity: 95, blur: 20 } },
  // 6.30 recording: the special one, drawn after the owner's picture: the
  // search bar and the list as two glass pieces, a glowing chosen row,
  // round arrow buttons and a ⌘ key.
  { id: "glow", label: "Glow", design: { style: "glow", radius: 20, width: 745, row: 46, font: 17, title: 15, opacity: 62, blur: 30 } },
];
// 6.30 recording: the fonts the search can use (all ship with macOS; Inter
// only if it is installed, otherwise the system font).
const SEARCH_FONTS = {
  system: "-apple-system, system-ui, sans-serif",
  rounded: "ui-rounded, \"SF Pro Rounded\", -apple-system, sans-serif",
  serif: "ui-serif, \"New York\", Georgia, serif",
  mono: "ui-monospace, \"SF Mono\", Menlo, monospace",
  inter: "Inter, \"Inter Variable\", -apple-system, sans-serif",
};

/**
 * Appearance > Menus: the right-click menus, from a finished look (Default,
 * Easel, Glass) or your own saved ones. Default is macOS's own menu; any
 * change makes the browser draw the menus in your design (core.menus.style =
 * "custom", the design in core.menus.custom). Colours, shadow and opening are
 * the look's own. The browser turns the design into the same CSS variables
 * the preview uses (ZenUIManager, initCoreMenuStyle); keep the two in step.
 */
const MENU_CUSTOM_PREF = "core.menus.custom";
const MENU_DESIGN_DEFAULTS = {
  radius: 14, row: 32, pad: 6, width: 200, font: 13.5, weight: 400, ink: "auto", accel: true,
  bg: "auto", opacity: 100, glass: false, border: true, shadow: 30,
  hover: "auto", effect: "fill", hoverRadius: 8, separators: true, anim: "none",
};
const MENU_PRESETS = [
  // macOS's own menu; its look here is how it starts if you change it.
  { id: "default", label: "Default", design: { radius: 10, row: 24, pad: 5, font: 13, opacity: 82, glass: true, shadow: 25, hoverRadius: 5 } },
  { id: "easel", label: "Easel", design: {} },
  { id: "glass", label: "Glass", design: { radius: 12, row: 30, pad: 5, font: 13, ink: "#f4f4f7", bg: "#1b1b22", opacity: 64, glass: true, shadow: 45, effect: "tint", hoverRadius: 7, anim: "pop" } },
];

// The skins. `light` and `dark` are the colours of its small window: strip, row, field, text, page.
// `own`: its two colours you can change; `sets`: ready pairs of them (the first is the skin as it comes).
const skinTones = (strip, row, field, ink, pg, more) => ({ strip, row, field, ink, pg, ...more });
const CORE_SKINS = [
  { id: "", name: "No skin", blurb: "Your own look, as you set it up." },
  { id: "kinesthetica", name: "Folio", blurb: "White folder tabs on soft grey, the address in the middle.", kind: "tab", light: skinTones("#ececef", "#ffffff", "#f0f0f3", "#1b1c20", "#f7f7f9"), dark: skinTones("#08080b", "#111116", "#1b1b22", "#e9e9ee", "#0d0d11") },
  { id: "wireframe", name: "Blueprint", blurb: "Navy, drawn with thin grey lines.", kind: "line", dark: skinTones("#0b131b", "#0b131b", "transparent", "#f4f5f6", "#0b131b", { edge: "#4f5256" }) },
  { id: "paper", name: "Daylight", blurb: "Bright and calm, with a wide white address field.", kind: "tab", light: skinTones("#dee1e6", "#f1f3f6", "#ffffff", "#202124", "#ffffff") },
  { id: "chromedark", name: "Graphite", blurb: "Charcoal and near-black.", kind: "tab", dark: skinTones("#202124", "#35363a", "#202124", "#e8eaed", "#292a2d"), own: { strip: ["core.skin.graphite.strip", "Top bar colour"], row: ["core.skin.graphite.toolbar", "Toolbar colour"] } },
  { id: "fern", name: "Fern", blurb: "Deep teal with a pale mint toolbar.", kind: "card", dark: skinTones("#1a4f50", "#dff3e3", "#1a4f50", "#1a4f50", "#f4faf5"), own: { strip: ["core.skin.fern.strip", "Row colour"], row: ["core.skin.fern.toolbar", "Toolbar colour"] }, sets: [["Teal and mint", "#1a4f50", "#dff3e3"], ["White and orange", "#ffffff", "#ff4f00"]] },
  { id: "heliumcompact", name: "Helium", blurb: "Everything in one slim bar.", kind: "slim", light: skinTones("#e9eeff", "#e9eeff", "#d1daf1", "#1f2125", "#ffffff"), dark: skinTones("#17181d", "#17181d", "#2a2c35", "#e9eaf0", "#111216") },
  { id: "hive", name: "Hive", blurb: "A quiet, pale grey sidebar and one white card.", kind: "side", light: skinTones("#ececec", "#fbfbfb", "#fbfbfb", "#3f3f42", "#fbfbfb", { on: "#dadada", edge: "#dadada" }) },
  { id: "meadow", name: "Meadow", blurb: "A bar across the window over a cool grey sidebar.", kind: "over", light: skinTones("#f4f6f8", "#ffffff", "#eeeeef", "#3a3d49", "#ffffff", { on: "#ffffff", edge: "#d2d4d9" }), dark: skinTones("#151517", "#191c1f", "#2a2d32", "#d6d6dc", "#191c1f", { on: "#272732", edge: "#3a3b48" }) },
];
const TOPBAR_P = "core.top.";

// ---------------------------------------------------------------------------
// Pref helpers
// ---------------------------------------------------------------------------

function getPref(name, fallback) {
  try {
    switch (Services.prefs.getPrefType(name)) {
      case Services.prefs.PREF_BOOL:
        return Services.prefs.getBoolPref(name);
      case Services.prefs.PREF_INT:
        return Services.prefs.getIntPref(name);
      case Services.prefs.PREF_STRING:
        return Services.prefs.getStringPref(name);
    }
  } catch (e) {}
  return fallback;
}

function setPref(name, value) {
  if (typeof value == "boolean") {
    Services.prefs.setBoolPref(name, value);
  } else if (typeof value == "number") {
    Services.prefs.setIntPref(name, value);
  } else {
    Services.prefs.setStringPref(name, String(value));
  }
}

/** The most recent browser window, used to open pages and run commands. */
function browserWindow() {
  return lazy.BrowserWindowTracker.getTopWindow();
}

function openInBrowser(url) {
  const win = browserWindow();
  if (!win) {
    return;
  }
  win.openTrustedLinkIn(url, "tab");
  win.focus();
}



/**
 * Firefox's own settings dialogs expect to sit inside its preferences page
 * and borrow helpers from it (window.top.LangPackMatcher for the browser
 * language list). Opened as their own window here, they get those helpers
 * on their window before their scripts run.
 */
const DIALOG_HELPERS = {
  LangPackMatcher: () =>
    ChromeUtils.importESModule("moz-src:///intl/locale/LangPackMatcher.sys.mjs").LangPackMatcher,
};
const dialogHelperObserver = {
  observe(doc) {
    const win = doc?.defaultView;
    if (!win || !String(doc.documentURI).startsWith("chrome://browser/content/preferences/dialogs/")) {
      return;
    }
    for (const [name, get] of Object.entries(DIALOG_HELPERS)) {
      try {
        if (!(name in win)) {
          win[name] = get();
        }
      } catch (e) {
        console.error(`${BRAND_NAME} settings: ${name} for a dialog`, e);
      }
    }
  },
};
Services.obs.addObserver(dialogHelperObserver, "document-element-inserted");
window.addEventListener(
  "unload",
  () => Services.obs.removeObserver(dialogHelperObserver, "document-element-inserted"),
  { once: true }
);

/** Opens one of Firefox's own settings dialogs over this window. */
function openDialog(url, ...args) {
  window.browsingContext.topChromeWindow.openDialog(url, "", "chrome,titlebar,dialog,modal,centerscreen,resizable", ...args);
}

/** Exceptions list for one site permission (e.g. camera, cookie). */
function openSitePermissions(permissionType) {
  openDialog(
    "chrome://browser/content/preferences/dialogs/sitePermissions.xhtml",
    { permissionType }
  );
}

function openExceptions(permissionType, extra = {}) {
  openDialog("chrome://browser/content/preferences/dialogs/permissions.xhtml", {
    blockVisible: false,
    sessionVisible: false,
    allowVisible: true,
    prefilledHost: "",
    permissionType,
    ...extra,
  });
}

/**
 * Opens Firefox's full settings page in its own window, on one page. Used
 * for the few list editors (file types, containers, mods, sync account) that
 * are whole pages rather than single options.
 */
function openFullSettings(pane) {
  const win = Services.ww.openWindow(
    null,
    "about:preferences",
    "_blank",
    "chrome,titlebar,resizable,centerscreen,width=980,height=760",
    null
  );
  win.addEventListener(
    "load",
    () => setTimeout(() => win.gotoPref?.(pane), 200),
    { once: true }
  );
}

const launchOnLogin = { enabled: false };
try {
  lazy.LaunchOnLogin.isEnabled()
    .then(value => (launchOnLogin.enabled = value))
    .catch(() => {});
} catch (e) {}

function dohProviders() {
  const list = [];
  try {
    for (const r of JSON.parse(getPref("network.trr.resolvers", "[]"))) {
      list.push({ value: r.url, label: r.name });
    }
  } catch (e) {}
  const def = getPref("network.trr.default_provider_uri", "");
  if (def && !list.some(o => o.value == def)) {
    list.unshift({ value: def, label: "Default" });
  }
  list.push({ value: "custom", label: "Custom" });
  return list;
}


function buildSiteDataSizeRow() {
  const text = el("span", { class: "ba-row-description", text: "Calculating…" });
  whenShown(text, async () => {
    try {
      const { SiteDataManager } = ChromeUtils.importESModule(
        "resource:///modules/SiteDataManager.sys.mjs"
      );
      await SiteDataManager.updateSites();
      const bytes = await SiteDataManager.getTotalUsage();
      const mb = bytes / 1024 / 1024;
      text.textContent = `Websites are using ${
        mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb.toFixed(1) + " MB"
      } of disk space.`;
    } catch (e) {
      text.textContent = "";
    }
  });
  return el(
    "div",
    { class: "ba-row" },
    iconNode("persistent-storage.svg"),
    el(
      "span",
      { class: "ba-row-text" },
      el("span", { class: "ba-row-label", text: "Stored website data" }),
      text
    )
  );
}

/**
 * Settings > Passwords: the saved passwords, in Settings itself (9.01
 * recording), in place of Firefox's about:logins page. Search, a row for
 * each saved login; a click opens its details in place: username, password
 * (hidden until you confirm with your Mac password or Touch ID, as Firefox
 * does), Copy, Edit and Remove. "Add" saves a new one.
 */
let passwordsAuthUntil = 0;
const PASSWORD_AUTH_MS = 5 * 60 * 1000;

/** Asks for your Mac password (or primary password) before a password is
 * shown, copied or changed; once said, it is not asked again for 5 min. */
async function confirmPasswordAccess(reason) {
  try {
    const { isAuthorized } = await lazy.LoginHelper.requestReauth(
      { documentGlobal: window, ownerGlobal: window },
      passwordsAuthUntil,
      reason,
      BRAND_NAME,
      "reveal_logins"
    );
    if (isAuthorized) {
      passwordsAuthUntil = Date.now() + PASSWORD_AUTH_MS;
    }
    return isAuthorized;
  } catch (e) {
    console.error(e);
    return false;
  }
}

function copySensitive(text) {
  const helper = Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper);
  helper.copyString(text, window.browsingContext?.currentWindowContext ?? null, Ci.nsIClipboardHelper.Sensitive);
}

function buildPasswordList() {
  const search = el("input", { type: "search", class: "ba-search", placeholder: "Search passwords", "aria-label": "Search passwords" });
  const count = el("span", { class: "ba-pw-count" });
  const add = el("button", { type: "button", class: "ba-button", "data-quick": "Add password", "data-main": "", text: "Add…" });
  const list = el("div", { class: "ba-pw-list", role: "list" });
  const empty = el("p", { class: "ba-pw-empty" });
  const form = el("div", { class: "ba-pw-form", hidden: "" });
  let logins = [];
  let openGuid = null;

  const hostOf = origin => {
    try {
      return new URL(origin).host || origin;
    } catch (e) {
      return origin;
    }
  };
  const flash = (button, text) => {
    const was = button.textContent;
    button.textContent = text;
    button.disabled = true;
    setTimeout(() => {
      button.textContent = was;
      button.disabled = false;
    }, 1200);
  };

  // A small form, for a new login or for changing one.
  const showForm = (login = null) => {
    const site = el("input", { type: "url", class: "ba-text-input", placeholder: "https://www.example.com", value: login?.origin ?? "" });
    const user = el("input", { type: "text", class: "ba-text-input", placeholder: "Username", value: login?.username ?? "" });
    const pass = el("input", { type: "password", class: "ba-text-input", placeholder: "Password", value: login?.password ?? "" });
    const error = el("p", { class: "ba-pw-error", hidden: "" });
    const save = el("button", { type: "button", class: "ba-button ba-button-primary", text: login ? "Save" : "Add" });
    const cancel = el("button", { type: "button", class: "ba-button", text: "Cancel" });
    if (login) {
      site.disabled = true;
    }
    const field = (label, input) => el("label", { class: "ba-pw-field" }, el("span", { text: label }), input);
    form.replaceChildren(
      el("div", { class: "ba-pw-form-title", text: login ? `Edit ${hostOf(login.origin)}` : "Add a password" }),
      field("Website", site),
      field("Username", user),
      field("Password", pass),
      error,
      el("div", { class: "ba-pw-form-buttons" }, cancel, save)
    );
    form.hidden = false;
    (login ? user : site).focus();
    cancel.addEventListener("click", () => (form.hidden = true));
    save.addEventListener("click", async () => {
      error.hidden = true;
      try {
        if (!pass.value) {
          throw new Error("The password can't be empty.");
        }
        if (login) {
          await Services.logins.modifyLoginAsync(login, lazy.LoginHelper.newPropertyBag({ username: user.value, password: pass.value }));
        } else {
          let value = site.value.trim();
          if (value && !/^[a-z][a-z0-9+.-]*:/i.test(value)) {
            value = `https://${value}`;
          }
          const origin = lazy.LoginHelper.getLoginOrigin(value);
          if (!origin) {
            throw new Error("Type the website's address, like https://www.example.com.");
          }
          const newLogin = lazy.LoginHelper.vanillaObjectToLogin({
            origin,
            formActionOrigin: "",
            httpRealm: null,
            username: user.value,
            password: pass.value,
            usernameField: "",
            passwordField: "",
          });
          await Services.logins.addLoginAsync(newLogin);
        }
        form.hidden = true;
      } catch (e) {
        error.textContent = /already exists/i.test(String(e?.message)) ? "A password for this website and username is already saved." : e?.message || "This could not be saved.";
        error.hidden = false;
      }
    });
    form.addEventListener("keydown", event => {
      if (event.key == "Enter") {
        save.click();
      } else if (event.key == "Escape") {
        event.stopPropagation();
        cancel.click();
      }
    });
  };
  add.addEventListener("click", () => showForm());

  // The details of one login, opened under its row.
  const details = login => {
    const shown = el("span", { class: "ba-pw-secret", text: "••••••••" });
    let visible = false;
    const reveal = el("button", { type: "button", class: "ba-button", text: "Show" });
    reveal.addEventListener("click", async () => {
      if (!visible && !(await confirmPasswordAccess("show your saved password"))) {
        return;
      }
      visible = !visible;
      shown.textContent = visible ? login.password : "••••••••";
      shown.classList.toggle("ba-pw-shown", visible);
      reveal.textContent = visible ? "Hide" : "Show";
    });
    const copyUser = el("button", { type: "button", class: "ba-button", text: "Copy" });
    copyUser.addEventListener("click", () => {
      copySensitive(login.username);
      flash(copyUser, "Copied");
    });
    const copyPass = el("button", { type: "button", class: "ba-button", text: "Copy" });
    copyPass.addEventListener("click", async () => {
      if (await confirmPasswordAccess("copy your saved password")) {
        copySensitive(login.password);
        flash(copyPass, "Copied");
      }
    });
    const edit = el("button", { type: "button", class: "ba-button", text: "Edit…" });
    edit.addEventListener("click", async () => {
      if (await confirmPasswordAccess("edit your saved password")) {
        showForm(login);
        form.scrollIntoView({ block: "nearest" });
      }
    });
    const remove = el("button", { type: "button", class: "ba-button ba-button-danger", text: "Remove" });
    remove.addEventListener("click", async () => {
      const ok = Services.prompt.confirm(window, "Remove this password?", `The password for ${login.username || "(no username)"} on ${hostOf(login.origin)} will be removed. This can't be undone.`);
      if (ok) {
        await Services.logins.removeLoginAsync(login);
      }
    });
    const created = new Date(login.timeCreated).toLocaleDateString();
    const used = new Date(login.timeLastUsed).toLocaleDateString();
    return el(
      "div",
      { class: "ba-pw-details" },
      el("div", { class: "ba-pw-line" }, el("span", { class: "ba-pw-key", text: "Website" }), el("a", { class: "ba-pw-value ba-pw-link", text: login.origin, href: "#" })),
      el("div", { class: "ba-pw-line" }, el("span", { class: "ba-pw-key", text: "Username" }), el("span", { class: "ba-pw-value", text: login.username || "(no username)" }), login.username ? copyUser : null),
      el("div", { class: "ba-pw-line" }, el("span", { class: "ba-pw-key", text: "Password" }), shown, reveal, copyPass),
      el("div", { class: "ba-pw-line ba-pw-meta" }, el("span", { text: `Saved ${created} · Last used ${used}` }), el("span", { class: "ba-pw-spacer" }), edit, remove)
    );
  };

  const draw = () => {
    const query = search.value.trim().toLowerCase();
    const shownLogins = logins.filter(l => !query || l.origin.toLowerCase().includes(query) || l.username.toLowerCase().includes(query));
    list.replaceChildren();
    for (const login of shownLogins) {
      const icon = el("img", { class: "ba-pw-icon", alt: "", src: `page-icon:${login.origin}` });
      icon.addEventListener("error", () => (icon.src = "chrome://global/skin/icons/defaultFavicon.svg"), { once: true });
      const row = el(
        "button",
        { type: "button", class: "ba-pw-row", role: "listitem", "aria-expanded": String(openGuid == login.guid) },
        icon,
        el("span", { class: "ba-row-text" }, el("span", { class: "ba-row-label", text: hostOf(login.origin) }), el("span", { class: "ba-row-description", text: login.username || "(no username)" })),
        el("span", { class: "ba-pw-chevron" })
      );
      row.addEventListener("click", () => {
        openGuid = openGuid == login.guid ? null : login.guid;
        draw();
      });
      const item = el("div", { class: "ba-pw-item" }, row);
      if (openGuid == login.guid) {
        item.classList.add("ba-pw-open");
        item.append(details(login));
        const link = item.querySelector(".ba-pw-link");
        link?.addEventListener("click", event => {
          event.preventDefault();
          openInBrowser(login.origin);
        });
      }
      list.append(item);
    }
    count.textContent = `${logins.length} ${logins.length == 1 ? "password" : "passwords"}`;
    empty.hidden = shownLogins.length > 0;
    empty.textContent = logins.length ? "No passwords match your search." : `No saved passwords yet. ${BRAND_NAME} offers to save one when you sign in to a website.`;
  };

  const load = async () => {
    try {
      logins = (await Services.logins.getAllLogins()).filter(l => !l.origin.startsWith("chrome://"));
    } catch (e) {
      console.error(e);
      logins = [];
    }
    logins.sort((a, b) => hostOf(a.origin).localeCompare(hostOf(b.origin)) || a.username.localeCompare(b.username));
    draw();
  };
  search.addEventListener("input", draw);
  const node = el(
    "div",
    { class: "ba-titled ba-pw" },
    el("h2", { class: "ba-section-title", text: "Saved passwords" }),
    el("div", { class: "ba-card ba-pw-card" }, el("div", { class: "ba-pw-top" }, search, count, add), form, list, empty)
  );
  whenShown(node, () => {
    const observer = () => load();
    Services.obs.addObserver(observer, "passwordmgr-storage-changed");
    paneCleanups.push(() => Services.obs.removeObserver(observer, "passwordmgr-storage-changed"));
    load();
  });
  return node;
}




function buildPrimaryPasswordRow() {
  const label = el("span", { class: "ba-row-label" });
  const change = el("button", { class: "ba-button" });
  const remove = el("button", { class: "ba-button", text: "Remove…" });
  const update = () => {
    const set = lazy.LoginHelper.isPrimaryPasswordSet();
    label.textContent = set ? "Primary password is on" : "Use a primary password";
    change.textContent = set ? "Change…" : "Set…";
    remove.hidden = !set;
  };
  const open = url => {
    openDialog(url);
    update();
  };
  change.addEventListener("click", () =>
    open("chrome://mozapps/content/preferences/changemp.xhtml")
  );
  remove.addEventListener("click", () =>
    open("chrome://mozapps/content/preferences/removemp.xhtml")
  );
  update();
  return el(
    "div",
    { class: "ba-row" },
    iconNode("permissions.svg"),
    el(
      "span",
      { class: "ba-row-text" },
      label,
      el("span", {
        class: "ba-row-description",
        text: "Protects your saved passwords with one password.",
      })
    ),
    remove,
    change
  );
}

const cps2 = Cc["@mozilla.org/content-pref/service;1"].getService(
  Ci.nsIContentPrefService2
);

function getDefaultZoom() {
  return new Promise(resolve => {
    let value = 1;
    cps2.getGlobal("browser.content.full-zoom", null, {
      handleResult: pref => (value = pref.value ?? 1),
      handleCompletion: () => resolve(Math.round(value * 100)),
    });
  });
}

function setDefaultZoom(percent) {
  return new Promise(resolve =>
    cps2.setGlobal("browser.content.full-zoom", percent / 100, null, {
      handleCompletion: resolve,
    })
  );
}

async function chooseDownloadFolder() {
  const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  fp.init(window.browsingContext, "Choose a folder for downloads", Ci.nsIFilePicker.modeGetFolder);
  try {
    const current = getPref("browser.download.dir", "");
    if (current) {
      fp.displayDirectory = new FileUtils.File(current);
    }
  } catch (e) {}
  const result = await new Promise(resolve => fp.open(resolve));
  if (result == Ci.nsIFilePicker.returnOK && fp.file) {
    Services.prefs.setStringPref("browser.download.dir", fp.file.path);
    Services.prefs.setIntPref("browser.download.folderList", 2);
  }
}

// ---------------------------------------------------------------------------
// Building the UI
// ---------------------------------------------------------------------------

const prefObservers = [];
/** Things to undo when another section is shown (e.g. key listeners). */
const paneCleanups = [];

function el(tag, props = {}, ...children) {
  const node = document.createElementNS(HTML_NS, tag);
  for (const [key, value] of Object.entries(props)) {
    if (key == "class") {
      node.className = value;
    } else if (key == "text") {
      node.textContent = value;
    } else if (key.startsWith("on")) {
      node.addEventListener(key.slice(2), value);
    } else if (value !== undefined && value !== null && value !== false) {
      node.setAttribute(key, value === true ? "" : value);
    }
  }
  node.append(...children.filter(Boolean));
  return node;
}

// 10 Dec 2026 (replace_icons recording): Settings' own sharp line icons
// (src/zen/settings/line-icons, drawn by tools/core-line-icons.py).
const LINE_ICONS = "chrome://browser/content/zen-components/line-icons/";
const LINE_ICON_NAMES = new Set(["algorithm.svg", "arrow-rotate-anticlockwise.svg", "arrows-expand.svg", "autoplay-media.svg", "blank.svg", "block.svg", "bolt.svg", "camera.svg", "check.svg", "close.svg", "container-tab.svg", "cookies-fill.svg", "desktop-notification.svg", "dice.svg", "downloads.svg", "duplicate-tab.svg", "edit-theme.svg", "essential-add.svg", "extension.svg", "eyedropper.svg", "face-sun.svg", "folder.svg", "forget.svg", "geo.svg", "hammer.svg", "history.svg", "home.svg", "info.svg", "library.svg", "lightbulb.svg", "link.svg", "mail.svg", "manage.svg", "media-next.svg", "media-play.svg", "media-unmute.svg", "menu.svg", "microphone.svg", "moon-stars.svg", "move-cursor.svg", "open.svg", "paintbrush.svg", "palette.svg", "passwords.svg", "permissions-fill.svg", "permissions.svg", "persistent-storage.svg", "pin.svg", "plus.svg", "popup.svg", "private-window.svg", "reader-mode.svg", "reload.svg", "save.svg", "screen.svg", "screenshot.svg", "search-glass.svg", "search-page.svg", "security-broken.svg", "security-fill.svg", "security-warning.svg", "security.svg", "send-to-device.svg", "settings.svg", "sidebar.svg", "sidebars-right.svg", "signature.svg", "sliders.svg", "sparkles.svg", "spell-check.svg", "split.svg", "square-wand-sparkle.svg", "tab.svg", "text-size.svg", "text-title-case.svg", "text-uppercase.svg", "tool-profiler.svg", "tracking-protection-fill.svg", "tracking-protection.svg", "translations.svg", "trash.svg", "video-fill.svg", "wand-sparkle.svg", "window.svg", "xr.svg", "zoom-out.svg"]);
function iconNode(name, tone) {
  if (!name) {
    return null;
  }
  const icon = el("span", { class: "ba-icon" + (tone ? ` ba-tone-${tone}` : "") });
  icon.style.setProperty("--ba-icon", LINE_ICON_NAMES.has(name) ? `url("${LINE_ICONS}${name}")` : `url("${ICONS}mask/${name}")`);
  return icon;
}

/** Keeps a control in sync when its pref changes elsewhere. */
function watchPref(name, update) {
  const observer = { observe: () => update() };
  Services.prefs.addObserver(name, observer);
  prefObservers.push([name, observer]);
}

/**
 * Starts a part's work (reading passwords, looking up accounts, a clock) once it
 * is on the page. The Settings search draws the pages only to read their names:
 * they are never shown, so nothing starts.
 */
const whenShown = (node, start) => requestAnimationFrame(() => node.isConnected && start());

function buildSwitch(row) {
  const isOn = () => {
    if (row.get) {
      return !!row.get();
    }
    const value = getPref(row.pref, row.off ?? false);
    const on = "on" in row ? value === row.on : !!value;
    return row.invert ? !on : on;
  };
  const input = el("input", {
    type: "checkbox",
    role: "switch",
    class: "ba-switch",
    "aria-label": row.label,
  });
  input.checked = isOn();
  input.addEventListener("change", async () => {
    if (row.set) {
      await row.set(input.checked);
      input.checked = isOn();
      return;
    }
    const checked = row.invert ? !input.checked : input.checked;
    const value = "on" in row ? (checked ? row.on : row.off) : checked;
    setPref(row.pref, value);
    for (const other of row.alsoSet ?? []) {
      setPref(other, value);
    }
  });
  for (const name of [row.pref, ...(row.watch ?? [])].filter(Boolean)) {
    watchPref(name, () => (input.checked = isOn()));
  }
  return el(
    "label",
    { class: "ba-row" },
    iconNode(row.icon, row.tone),
    el(
      "span",
      { class: "ba-row-text" },
      el("span", { class: "ba-row-label", text: row.label }),
      row.description &&
        el("span", { class: "ba-row-description", text: row.description })
    ),
    input
  );
}

/**
 * A native macOS pop-up menu (XUL menulist). An HTML <select> cannot open
 * its list in a separate chrome window like this one.
 */
function makeMenu(label, options) {
  const menulist = document.createXULElement("menulist");
  menulist.className = "ba-select";
  menulist.setAttribute("aria-label", label);
  const popup = document.createXULElement("menupopup");
  for (const option of options) {
    const item = document.createXULElement("menuitem");
    item.setAttribute("label", option.label);
    item.setAttribute("value", String(option.value));
    popup.append(item);
  }
  menulist.append(popup);
  return menulist;
}

function buildSelectControl(row) {
  const menulist = makeMenu(row.label, row.options);
  const sync = async () => {
    const value = row.get ? await row.get() : getPref(row.pref, row.options[0].value);
    menulist.value = String(value);
  };
  // The menu only accepts a value once it is in the document.
  requestAnimationFrame(sync);
  menulist.addEventListener("command", async () => {
    const option = row.options.find(o => String(o.value) == menulist.value);
    if (!option) {
      return;
    }
    if (row.set) {
      await row.set(option.value);
      sync();
    } else {
      setPref(row.pref, option.value);
    }
  });
  for (const name of [row.pref, ...(row.watch ?? [])].filter(Boolean)) {
    watchPref(name, sync);
  }
  return menulist;
}

function buildCardRow(row) {
  const node = buildCardRowContent(row);
  // A row shown only while another setting has a value (it slides in and
  // out, like the form rows).
  if (node && row.showWhen) {
    const wrap = el("div", { class: "ba-form-reveal" }, el("div", { class: "ba-form-reveal-inner" }, node));
    const conditions = [].concat(row.showWhen);
    const sync = () =>
      wrap.toggleAttribute(
        "open",
        conditions.every(c => [].concat(c.value).includes(getPref(c.pref, c.pref == "zen.tabs.vertical" ? true : "")))
      );
    sync();
    for (const c of conditions) {
      watchPref(c.pref, sync);
    }
    return wrap;
  }
  return node;
}

// A row's description: plain text, or a function read again whenever one of
// the row's settings changes (the ⌘T row names the tab layout it is for).
function rowDescription(row) {
  if (!row.description) {
    return null;
  }
  const text = () => (typeof row.description == "function" ? row.description() : row.description);
  const node = el("span", { class: "ba-row-description", text: text() });
  if (typeof row.description == "function") {
    for (const name of [row.pref, ...(row.watch ?? [])].filter(Boolean)) {
      watchPref(name, () => (node.textContent = text()));
    }
  }
  return node;
}

function buildCardRowContent(row) {
  switch (row.kind) {
    case "switch":
      return buildSwitch(row);
    case "select":
      return el(
        "div",
        { class: "ba-row" },
        iconNode(row.icon, row.tone),
        el(
          "span",
          { class: "ba-row-text" },
          el("span", { class: "ba-row-label", text: row.label }),
          rowDescription(row)
        ),
        buildSelectControl(row),
        // A "Sites…" button on the same row (settings review: one row per
        // permission, its default and its list of sites).
        row.sites &&
          el("button", { class: "ba-button", text: "Sites…", onclick: () => openSitePermissions(row.sites) })
      );
    case "link":
      return el(
        "div",
        {
          class: "ba-row ba-plugin-row",
          role: "button",
          tabindex: "0",
          onclick: () => {
            SettingsKit.pluginToExpand = row.expand ?? null;
            SettingsKit.showPane(row.pane);
          },
          onkeydown: event => {
            if (event.key == "Enter" || event.key == " ") {
              event.preventDefault();
              SettingsKit.pluginToExpand = row.expand ?? null;
              SettingsKit.showPane(row.pane);
            }
          },
        },
        iconNode(row.icon, row.tone),
        el(
          "span",
          { class: "ba-row-text" },
          el("span", { class: "ba-row-label", text: row.label }),
          row.description &&
            el("span", { class: "ba-row-description", text: row.description })
        ),
        el("span", { class: "ba-plugin-chevron", "aria-hidden": "true" })
      );
    case "action":
      return el(
        "div",
        { class: "ba-row" },
        iconNode(row.icon, row.tone),
        el(
          "span",
          { class: "ba-row-text" },
          el("span", { class: "ba-row-label", text: row.label }),
          row.description &&
            el("span", {
              class: "ba-row-description",
              text: typeof row.description == "function" ? row.description() : row.description,
            })
        ),
        // (button: null shows the text alone, no button.)
        row.button !== null &&
          el("button", {
            class: "ba-button",
            "data-quick": row.quick,
            "data-main": row.main,
            text: row.button ?? "Open…",
            onclick: () => row.action(),
          })
      );
    case "input": {
      const input = el("input", {
        type: "text",
        class: "ba-text-input",
        placeholder: row.placeholder ?? "",
        "aria-label": row.label,
      });
      input.value = getPref(row.pref, "");
      input.addEventListener("change", () => setPref(row.pref, input.value.trim()));
      watchPref(row.pref, () => (input.value = getPref(row.pref, "")));
      return el(
        "div",
        { class: "ba-row" },
        iconNode(row.icon, row.tone),
        el(
          "span",
          { class: "ba-row-text" },
          el("span", { class: "ba-row-label", text: row.label }),
          row.description &&
            el("span", { class: "ba-row-description", text: row.description })
        ),
        input
      );
    }
    case "custom":
      return row.build();
  }
  return null;
}

function buildButton(row) {
  return el("button", {
    class: "ba-button",
    "data-quick": row.quick,
    text: row.label,
    onclick: () => row.action(),
  });
}

function buildFormRow(row) {
  const group = el("div", { class: "ba-form-group" });
  let control;
  switch (row.kind) {
    case "check": {
      const input = el("input", { type: "checkbox", class: "ba-check" });
      const sync = () => {
        const value = row.get ? !!row.get() : !!getPref(row.pref, false);
        input.checked = row.invert ? !value : value;
      };
      sync();
      input.addEventListener("change", () => {
        if (row.set) {
          row.set(input.checked);
          return;
        }
        setPref(row.pref, row.invert ? !input.checked : input.checked);
      });
      watchPref(row.pref, sync);
      control = el("label", { class: "ba-check-label" }, input, row.label);
      break;
    }
    case "select":
      control = buildSelectControl(row);
      break;
    case "custom":
      control = row.build();
      break;
    case "button":
      control = el(
        "div",
        { class: "ba-form-button" },
        buildButton(row),
        row.description &&
          el("span", { class: "ba-row-description", text: row.description })
      );
      break;
  }
  if (row.kind == "select" || row.kind == "custom") {
    group.textContent = row.label;
    if (row.kind == "select") {
      const description = rowDescription(row);
      if (description) {
        description.classList.add("ba-form-description");
        group.append(description);
      }
    }
  }
  const node = el(
    "div",
    { class: "ba-form-row" + (row.kind == "select" ? " ba-form-row-start" : ""), "data-kind": row.kind },
    group,
    el("div", { class: "ba-form-control" }, control)
  );
  // A row shown only while another setting has a value (it slides in and
  // out under that setting).
  if (row.showWhen) {
    const wrap = el("div", { class: "ba-form-reveal" }, el("div", { class: "ba-form-reveal-inner" }, node));
    const conditions = [].concat(row.showWhen);
    const sync = () =>
      wrap.toggleAttribute(
        "open",
        conditions.every(c => [].concat(c.value).includes(getPref(c.pref, c.pref == "zen.tabs.vertical" ? true : "")))
      );
    sync();
    for (const c of conditions) {
      watchPref(c.pref, sync);
    }
    return wrap;
  }
  return node;
}

/**
 * A section for one tab layout only ("vertical" or "horizontal"): shown while
 * that layout is in use; it comes and goes the moment the layout is switched.
 */
function forLayout(layout, node) {
  const wrap = el("div", { class: "ba-layout-section" }, node);
  const wanted = () => (layout == "vertical") == getPref("zen.tabs.vertical", true);
  wrap.hidden = !wanted();
  // On a switch, the old layout's sections go out first, then the new
  // one's come in, one after another (Settings > Tabs > Layout).
  const OUT_MS = 150;
  let token = 0;
  const sync = () => {
    const show = wanted();
    const mine = ++token;
    const quiet = !wrap.isConnected || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    wrap.getAnimations().forEach(a => a.cancel());
    if (quiet) {
      wrap.hidden = !show;
      return;
    }
    if (!show) {
      if (wrap.hidden) {
        return;
      }
      wrap
        .animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px) scale(0.99)" }], { duration: OUT_MS, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" })
        .finished.then(() => {
          if (mine == token) {
            wrap.hidden = true;
            wrap.getAnimations().forEach(a => a.cancel());
          }
        }, () => {});
      return;
    }
    if (!wrap.hidden) {
      return;
    }
    // Wait for the old sections to leave, then come in, staggered by
    // the place among the sections that are coming in.
    const siblings = [...(wrap.parentNode?.children ?? [])].filter(n => n.classList.contains("ba-layout-section") && n.hidden);
    const order = Math.max(0, siblings.indexOf(wrap));
    setTimeout(() => {
      if (mine != token) {
        return;
      }
      wrap.hidden = false;
      wrap.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], {
        duration: 260,
        delay: Math.min(order, 6) * 35,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        fill: "backwards",
      });
    }, OUT_MS);
  };
  watchPref("zen.tabs.vertical", sync);
  return wrap;
}

Object.assign(SettingsKit, {
  ADDRESS_LOOKS, AppConstants, browserWindow, buildButton, buildCardRow, buildFormRow,
  buildPasswordList, buildPrimaryPasswordRow, buildSiteDataSizeRow, buildSwitch,
  chooseDownloadFolder, CORE_SKINS, dkTbGlyph, dohProviders, el, forLayout, getDefaultZoom, getPref,
  GROUP_LOOKS, iconNode, isPaintTheme, launchOnLogin, lazy, makeMenu, MENU_CUSTOM_PREF,
  MENU_DESIGN_DEFAULTS, MENU_PRESETS, openDialog, openExceptions, openFullSettings, openInBrowser,
  openSitePermissions, ORIGINAL, PAINT_COLOURS, PAINT_PREFS, PAINT_STYLES, paintNow, paintPicture,
  paneCleanups, PARTS, prefObservers, resetPrefs, SEARCH_CUSTOM_DEFAULTS, SEARCH_CUSTOM_PREF,
  SEARCH_CUSTOM_PRESETS, SEARCH_FONTS, setDefaultZoom, setOwnTheme, setPaintStyle, setPaintTheme,
  setPartColour, setPref, setSeeThrough, setTabStyle, skinTones, styleOf, TAB_LOOK, TAB_LOOKS,
  TAB_STYLES, TOPBAR_P, watchPref, whenShown, wordsOf,
});
})();
