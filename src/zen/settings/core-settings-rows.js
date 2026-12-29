/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The rows that are more than a switch or a list: folders, shortcuts, plugins,
 * profiles and the others that draw themselves.
 */

"use strict";
(() => {
const {
  AppConstants, browserWindow, el, getPref, iconNode, lazy, MENU_CUSTOM_PREF, MENU_DESIGN_DEFAULTS,
  MENU_PRESETS, paneCleanups, setPref, watchPref, whenShown,
} = SettingsKit;

/** Shield's one-line status, e.g. "216,097 rules · 12 blocked · lists updated Nov 7". */
async function shieldStatus() {
  if (!getPref("core.shield.enabled", true)) {
    return "Off: ads, trackers and fingerprinting are not blocked";
  }
  const parts = ["Blocks ads (YouTube included), trackers and fingerprinting"];
  try {
    const { CoreShield } = ChromeUtils.importESModule(
      "resource:///modules/zen/shield/CoreShield.sys.mjs"
    );
    const info = await CoreShield.status();
    if (info.active) {
      parts.push(`${info.rules.toLocaleString()} rules`, `${info.blocked.toLocaleString()} blocked`);
    }
  } catch (e) {}
  return parts.join(" \u00b7 ");
}

// ---------------------------------------------------------------------------
// Special rows
// ---------------------------------------------------------------------------



/**
 * The keyboard shortcuts of the browser window, in groups: everything the
 * browser can do from the keyboard (the same list as about:keyboard, plus
 * The browser's split view, spaces and native plugins). Search, change, reset.
 */

// The groups the browser adds come first, in this order.
const SHORTCUT_GROUP_ORDER = [
  "zenCKSOption-group-core-plugins",
  "zenCKSOption-group-zen-split-view",
  "zenCKSOption-group-zen-compact-mode",
  "zenCKSOption-group-zen-workspace",
  "zenCKSOption-group-zen-other",
];

/** A letter or digit from a key code ("" for any other key). */
function shortcutAlphanumeric(keyCode, shift) {
  const letter = keyCode >= 65 && keyCode <= 90; // A to Z
  const digit = !shift && keyCode >= 48 && keyCode <= 57; // 0 to 9
  return letter || digit ? String.fromCharCode(keyCode) : "";
}

/** The keys behind Shortcuts: the list (about:keyboard's), conflicts, recording. Shared by the old page and the browser's. */
function shortcutEngine() {
  const win = browserWindow();
  const isMac = AppConstants.platform == "macosx";
  const l10n = new Localization(
    ["browser/customkeys.ftl", "browser/preferences/zen-preferences.ftl", "branding/brand.ftl"],
    true
  );
  const text = (id, attr) => {
    try {
      const [message] = l10n.formatMessagesSync([{ id }]);
      return message?.value || message?.attributes?.find(a => a.name == attr)?.value || id;
    } catch (e) {
      return id;
    }
  };

  const keyData = id => {
    const keyEl = win.document.getElementById(id);
    if (!keyEl) {
      return null;
    }
    let shortcut = "";
    if (keyEl.hasAttribute("key") || keyEl.hasAttribute("keycode")) {
      try {
        shortcut = lazy.ShortcutUtils.prettifyShortcut(keyEl);
      } catch (e) {}
    }
    return {
      shortcut,
      isCustomized: !!lazy.CustomKeys.getDefaultKey(id),
      internal: keyEl.getAttribute("internal") == "true",
    };
  };

  // [{title, entries: [{id, label, shortcut, customized}]}]
  const collect = async () => {
    if (!win) {
      return [];
    }
    // The same lists about:keyboard shows: Firefox's menus and extra keys,
    // then Zen's and the browser's groups.
    const actor = { browsingContext: { topChromeWindow: win }, getKeyData: keyData };
    let keys = {};
    try {
      const { CustomKeysParent } = ChromeUtils.importESModule(
        "moz-src:///browser/components/customkeys/CustomKeysParent.sys.mjs"
      );
      keys = CustomKeysParent.prototype.getKeys.call(actor);
    } catch (e) {
      console.error("shortcuts: browser keys", e);
    }
    const browserGroups = Object.keys(keys);
    try {
      const { ZenKeyboardShortcuts } = ChromeUtils.importESModule(
        "resource:///modules/zen/kbs/ZenKeyboardShortcuts.sys.mjs"
      );
      keys = await ZenKeyboardShortcuts.addKeys(actor, keys);
    } catch (e) {
      console.error(`${BRAND_NAME} shortcuts: ${BRAND_NAME} keys`, e);
    }
    // Spaces take the name of their menu, like Zen does.
    const ownTitles = SHORTCUT_GROUP_ORDER.map(id =>
      id == "zenCKSOption-group-zen-workspace"
        ? win.document.getElementById("zen-spaces-menubar")?.label || text(id)
        : text(id)
    );
    const order = name => {
      const own = ownTitles.indexOf(name);
      if (own >= 0) {
        return own;
      }
      const i = browserGroups.indexOf(name);
      return ownTitles.length + (i >= 0 ? i : browserGroups.length);
    };
    const groups = [];
    const listed = new Set();
    for (const name of Object.keys(keys).sort((a, b) => order(a) - order(b))) {
      const title = name.startsWith("customkeys-") ? text(name, "heading") : name;
      const entries = [];
      const counts = new Map();
      for (const [id, data] of Object.entries(keys[name])) {
        if (!data || data.internal || listed.has(id)) {
          continue;
        }
        let label = data.title?.startsWith("customkeys-") ? text(data.title) : data.title;
        // The browser has no AI features, so AI shortcuts are not listed.
        if (!label || /\bAI\b|chatbot/i.test(label)) {
          continue;
        }
        listed.add(id);
        // A second key for the same thing (e.g. F5 and ⌘R both reload).
        const n = (counts.get(label) ?? 0) + 1;
        counts.set(label, n);
        if (n > 1) {
          label += n == 2 ? " (second key)" : ` (key ${n})`;
        }
        entries.push({ id, label, shortcut: data.shortcut, customized: data.isCustomized });
      }
      if (entries.length) {
        groups.push({ title, entries });
      }
    }
    return groups;
  };

  const findConflict = (id, data) => {
    for (const key of win.document.querySelectorAll("key[id]")) {
      if (key.id == id || key.getAttribute("disabled") == "true") {
        continue;
      }
      const mods = (key.getAttribute("modifiers") || "")
        .split(/[,\s]+/)
        .filter(Boolean)
        .sort()
        .join(",");
      const sameKey = data.key
        ? (key.getAttribute("key") || "").toUpperCase() == data.key
        : data.keycode && key.getAttribute("keycode") == data.keycode;
      if (sameKey && mods == data.modifiers) {
        return key;
      }
    }
    return null;
  };

  return { win, isMac, collect, findConflict };
}

/** One key press while a shortcut is being recorded. */
function handleShortcutKey(event, { isMac, findConflict }, recordingId, { stop, done, labelOf }) {
    if (!recordingId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (["Alt", "Control", "Meta", "Shift"].includes(event.key)) {
      return;
    }
    if (event.key == "Escape") {
      stop();
      return;
    }
    if (event.key == "Backspace" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      lazy.CustomKeys.clearKey(recordingId);
      done();
      return;
    }
    const modifiers = [];
    if (event.altKey) modifiers.push("alt");
    if (event.ctrlKey) modifiers.push(isMac ? "control" : "accel");
    if (event.metaKey) modifiers.push(isMac ? "accel" : "meta");
    if (event.shiftKey) modifiers.push("shift");
    const data = { modifiers: modifiers.sort().join(",") };
    // With Option (AltGraph on the Mac) held, event.key is the special
    // character it types ("ß" for ⌥S), so the letter comes from the key code.
    const alphanumeric = event.getModifierState("AltGraph")
      ? shortcutAlphanumeric(event.keyCode, event.shiftKey)
      : "";
    if (alphanumeric || [...event.key].length == 1) {
      data.key = alphanumeric || event.key.toUpperCase();
      if (!modifiers.length || (event.shiftKey && modifiers.length == 1)) {
        return; // A plain letter is not a shortcut; keep listening.
      }
    } else {
      data.keycode = lazy.ShortcutUtils.getKeycodeAttribute(event.key);
      if (!data.keycode) {
        return;
      }
    }
    const conflict = findConflict(recordingId, data);
    if (conflict) {
      const other = labelOf(conflict.id) || conflict.id;
      if (!window.confirm(`This shortcut is used by “${other}”. Use it here instead?`)) {
        stop();
        return;
      }
      lazy.CustomKeys.clearKey(conflict.id);
    }
    lazy.CustomKeys.changeKey(recordingId, data);
    done();
}

/**
 * Every native plugin the browser has. Each one is a row with its own on/off
 * switch; clicking the row opens the plugin's own settings page.
 */
const NATIVE_PLUGINS = [
  {
    id: "shield",
    title: `${BRAND_NAME} Firewall`,
    tagline: "Blocks ads, trackers and fingerprinting.",
    badge: "ba-shield-badge",
    pref: "core.shield.enabled",
    sections: () => SettingsKit.FIREWALL_SECTIONS,
    status: shieldStatus,
    watch: ["enabled", "ads", "trackers", "annoyances", "level", "lists-updated"].map(
      pref => `core.shield.${pref}`
    ),
  },
  {
    id: "later",
    title: "Media Dock",
    tagline: "Everything to watch later, in one pile.",
    badge: "ba-later-badge",
    pref: "core.later.enabled",
    sections: () => [
      {
        kind: "text",
        text: "Hold Control and Option and click any video or link: it is saved to Media Dock instead of opening a tab, and a small card shows it was kept. Clicking where there is no link saves the page itself. You can also right-click a link and choose Save to Media Dock. The Media Dock page groups everything by day, session, site or name, with search and filters for videos, links and what you have watched.",
      },
      { kind: "cards", rows: [{ kind: "custom", build: SettingsKit.buildLaterOpenRow }] },
      {
        kind: "cards",
        rows: [
          {
            kind: "select",
            label: "Shortcut",
            description: "The keys you hold while clicking",
            pref: "core.later.shortcut",
            options: [
              { value: "ctrl-alt", label: "\u2303 Control + \u2325 Option" },
              { value: "meta-alt", label: "\u2318 Command + \u2325 Option" },
              { value: "shift-alt", label: "\u21e7 Shift + \u2325 Option" },
            ],
          },
          // 11.29 recording: the page can be light or dark on its own.
          {
            kind: "select",
            label: "Light or dark",
            description: "Auto follows MYRA's own setting",
            pref: "core.later.page.scheme",
            options: [
              { value: "auto", label: "Auto" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ],
          },
        ],
      },
    ],
    status: async () => (getPref("core.later.enabled", true) ? "Everything to watch later, in one pile." : "Off"),
    watch: ["core.later.enabled"],
  },
  {
    id: "cinema",
    title: "Movie Mode",
    tagline: "A quiet, dark room for your movies.",
    badge: "ba-cinema-badge",
    pref: "core.cinema.enabled",
    sections: () => [
      {
        kind: "text",
        text: "Watch your own videos and YouTube links in a full-screen cinema: a library that remembers where you stopped, ambient light, subtitles, picture controls (brightness, contrast, colour, hue, warmth, sharpness) and nothing else on screen. Add files or whole folders, drop them on the page, or paste a YouTube link. Your videos stay where they are on your Mac.",
      },
      { kind: "cards", rows: [{ kind: "custom", build: SettingsKit.buildCinemaOpenRow }] },
      {
        kind: "cards",
        rows: [
          { kind: "switch", label: "Full screen", description: "A video opened from your library fills the screen", pref: "core.cinema.fullscreen" },
          { kind: "switch", label: "Ambient light", description: "The video's colours glow softly around it", pref: "core.cinema.ambient" },
          { kind: "switch", label: "Play the next one", description: "When a video ends, the next one in the row starts", pref: "core.cinema.autoplay-next" },
          { kind: "switch", label: "Quiet other tabs", description: "Other tabs stop playing when a film starts", pref: "core.cinema.quiet-tabs" },
        ],
        note: "Right-click a YouTube video page and choose Watch in Movie Mode to bring it here.",
      },
    ],
    status: async () => (getPref("core.cinema.enabled", true) ? "A quiet, dark room for your movies." : "Off"),
    watch: ["core.cinema.enabled"],
  },
  {
    id: "sidepanels",
    title: "Mini Browser",
    tagline: "A small window over your other apps.",
    badge: "ba-sidepanels-badge",
    pref: "core.sidepanels.enabled",
    sections: () => [
      {
        kind: "text",
        text: "Keep pages like Gmail, WhatsApp or ChatGPT in a floating panel at the right of the window, with its own tabs and address bar, without squeezing the page. Each tab keeps its own sign-in, whatever your tabs are signed into.",
      },
      { kind: "cards", rows: [{ kind: "custom", build: SettingsKit.buildSidePanelsRow }] },
      {
        kind: "cards",
        rows: [
          { kind: "custom", build: SettingsKit.buildSidePanelsSideRow },
        ],
        note: "\u2325\u2318S shows or hides it, also from the Plugins menu. It floats beside the page without squeezing it. Each of its tabs has its own cookies and sign-in, kept in this profile, and nothing it visits goes into your history. Closing a tab keeps its sign-in so \u21e7\u2318T can bring it back; \u201cClose and Sign Out\u201d forgets it. Right-click a tab in the panel (or \u2022\u2022\u2022) for more, and right-click a browser tab to move it into the panel.",
      },
    ],
    status: async () =>
      getPref("core.sidepanels.enabled", true)
        ? "A small browser floating beside your tabs, each tab on its own account."
        : "Off",
    watch: ["core.sidepanels.enabled"],
  },
  {
    id: "darkmode",
    title: "Dark Mode",
    tagline: "Makes every website dark.",
    badge: "ba-darkmode-badge",
    pref: "core.darkmode.enabled",
    sections: () => [
      {
        kind: "text",
        text: "Turns light websites dark with the Dark Reader engine: it works out a dark version of every color on the page, so text stays sharp and pictures stay natural, and it knows the fixes for thousands of single sites.",
      },
      { kind: "node", build: SettingsKit.buildDarkModePreview },
      { kind: "node", build: SettingsKit.buildDarkModeColors },
      {
        kind: "cards",
        rows: [
          {
            kind: "custom",
            build: () =>
              SettingsKit.buildDarkModeChoice("when", "When", [
                ["always", "Always", "Websites are dark in a light MYRA too"],
                ["dark", "With MYRA", "Websites turn dark only while MYRA itself is dark"],
              ]),
          },
          {
            kind: "custom",
            build: () =>
              SettingsKit.buildDarkModeChoice("where", "Where", [
                ["every", "Every website", "Websites turn dark unless you turn a site off"],
                ["chosen", "Only sites I choose", "Only the sites you turn on with the moon (\u2325\u21e7D) or below turn dark"],
              ]),
          },
          { kind: "custom", build: SettingsKit.buildDarkModeSites },
          {
            kind: "switch",
            label: "Leave dark sites alone",
            description: "Sites that already have a dark design keep their own look",
            pref: "core.darkmode.leave-dark",
          },
        ],
      },
    ],
    status: async () =>
      getPref("core.darkmode.enabled", true)
        ? "Every website, dark \u2014 in colors that fit."
        : "Off",
    watch: ["core.darkmode.enabled"],
  },
  {
    id: "youtube",
    title: "YouTube Enhanced",
    tagline: "A cleaner, stronger YouTube.",
    badge: "ba-youtube-badge",
    pref: "core.youtube.enabled",
    sections: () => [
      {
        kind: "text",
        text: "YouTube on your background and in your tone. Its redesign adds a dense grid of videos, a slim icon sidebar, big recommendations next to the video, and a spotlight search. Changes show in open YouTube tabs at once, no reload needed.",
      },
      {
        kind: "cards",
        title: "Redesign",
        rows: [
          {
            kind: "switch",
            label: "New YouTube design",
            description: "Off: YouTube keeps its own design, on your background and in your tone",
            pref: "core.youtube.redesign",
          },
        ],
      },
      { kind: "cards", title: "Background", rows: [{ kind: "custom", build: buildYouTubeColors }] },
      {
        kind: "cards",
        title: "Tone",
        rows: [
          {
            kind: "switch",
            label: "Change YouTube\u2019s red",
            description: "The timeline and its dot, the logo, the notification count, LIVE badges and the watched bar, also in YouTube videos on other sites",
            pref: "core.youtube-accent.enabled",
          },
          { kind: "custom", build: buildYouTubeAccentColors },
        ],
      },
      {
        kind: "cards",
        title: "Design",
        when: () => getPref("core.youtube.redesign", true),
        watch: ["core.youtube.redesign"],
        rows: [
          { kind: "custom", build: buildYouTubeColumnsRow },
          {
            kind: "switch",
            label: "Slim sidebar",
            description: "Just icons, with your subscriptions as avatars",
            pref: "core.youtube.slim-sidebar",
          },
          {
            kind: "switch",
            label: "Spotlight search",
            description: "The page blurs and the search bar glides down while you search",
            pref: "core.youtube.spotlight",
          },
        ],
      },
      {
        kind: "cards",
        title: "Videos",
        rows: [
          {
            kind: "switch",
            label: "Hide Shorts",
            description: "Removes Shorts shelves and the Shorts link",
            pref: "core.youtube.hide-shorts",
          },
          {
            kind: "switch",
            label: "Video preview on hover",
            description: "Off: hovering a video keeps its thumbnail, no moving preview",
            pref: "core.youtube.hover-preview",
          },
        ],
      },
    ],
    status: async () =>
      getPref("core.youtube.enabled", true)
        ? "YouTube on your background, in your tone."
        : "Off",
    watch: ["core.youtube.enabled"],
  },
  {
    id: "downloader",
    title: "Download Manager",
    tagline: "Faster downloads, all in one place.",
    badge: "ba-downloader-badge",
    pref: "core.downloader.enabled",
    sections: () => [
      {
        kind: "text",
        text: `A download manager like Internet Download Manager: files download in several parts at once, pause and resume (also after quitting), and are sorted into folders. It also saves videos (any quality, always with sound), audio (MP3 or M4A) and images from YouTube, Instagram, TikTok, X, Facebook, Vimeo and many more: use a video's Download button, the Plugins menu, ⌥⇧S (changeable in Shortcuts), or right-click a page, link or image › Download with ${BRAND_NAME}.`,
      },
      {
        kind: "cards",
        rows: [
          {
            kind: "action",
            label: "All downloads",
            description: "Every download with its progress, speed and time left; pause, resume, search.",
            button: "Open",
            action: () => window.browsingContext.topChromeWindow.gZenUIManager.openCoreDownloadManager(),
          },
          {
            kind: "switch",
            label: "Download files faster",
            description: `Files you download in ${BRAND_NAME} go through the Download Manager: several parts at once, pause and resume`,
            get: () => getPref("core.downloader.takeover", true),
            set: on => setPref("core.downloader.takeover", on),
          },
          {
            kind: "select",
            label: "Connections",
            description: "How many parts of one file download at once",
            options: [4, 8, 16].map(n => ({ value: n, label: String(n) })),
            get: () => getPref("core.downloader.connections", 8),
            set: n => setPref("core.downloader.connections", n),
          },
          {
            kind: "select",
            label: "Downloads at once",
            description: "More wait in the queue and start by themselves",
            options: [1, 2, 3, 5, 8].map(n => ({ value: n, label: String(n) })),
            get: () => getPref("core.downloader.max-active", 3),
            set: n => setPref("core.downloader.max-active", n),
          },
          {
            kind: "select",
            label: "Speed limit",
            description: "For all downloads together",
            options: [
              { value: 0, label: "No limit" },
              ...[256, 512, 1024, 2048, 5120, 10240].map(k => ({ value: k, label: k < 1024 ? `${k} KB/s` : `${k / 1024} MB/s` })),
            ],
            get: () => getPref("core.downloader.speed-limit", 0),
            set: k => setPref("core.downloader.speed-limit", k),
          },
          {
            kind: "switch",
            label: "Sort into folders",
            description: "Inside Downloads: Video, Music, Pictures, Documents, Programs and Compressed",
            get: () => getPref("core.downloader.sort", true),
            set: on => setPref("core.downloader.sort", on),
          },
          {
            kind: "switch",
            label: "Download button on videos",
            description: "A Download this video button over the video under the pointer, on any site. Drag it where you want it; each site remembers its place",
            get: () => getPref("core.downloader.video-button", true),
            set: on => setPref("core.downloader.video-button", on),
          },
          {
            kind: "switch",
            label: "Make videos play on every Mac app",
            description: "Instagram and YouTube above 1080p send a format QuickTime, Photos and iPhone can't play; it's converted to HEVC after the download, using your Mac's video chip",
            get: () => getPref("core.downloader.convert", true),
            set: on => setPref("core.downloader.convert", on),
          },
        ],
      },
      { kind: "node", build: buildDownloaderTools },
    ],
    status: async () => (getPref("core.downloader.enabled", true) ? "Faster downloads, and videos, audio and images from any site." : "Off"),
    watch: ["core.downloader.enabled"],
  },
];

/** Downloader: the tools it uses, their versions, and updating them. */
function buildDownloaderTools() {
  const { CoreDownloader } = ChromeUtils.importESModule(
    "resource:///modules/zen/downloader/CoreDownloader.sys.mjs"
  );
  const status = el("span", { class: "ba-row-description", text: "Checking…" });
  const button = el("button", { class: "ba-button", text: "Update now" });
  const row = el(
    "div",
    { class: "ba-row" },
    iconNode("downloads.svg"),
    el("span", { class: "ba-row-text" }, el("span", { class: "ba-row-label", text: "Download tools" }), status),
    button
  );
  const refresh = async () => {
    const t = await CoreDownloader.tools();
    status.textContent = t.ytdlp
      ? `Built into ${BRAND_NAME}: yt-dlp ${t.ytdlp} (kept up to date every day) · gallery-dl ${t.galleryDl ?? "needs the Mac's developer tools"} · ffmpeg ${t.ffmpeg ? "ready" : "missing"}`
      : `Missing from this copy of ${BRAND_NAME}.`;
  };
  button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = "Updating…";
    await CoreDownloader.updateTools({ force: true });
    await refresh();
    button.disabled = false;
  });
  refresh();
  return el("div", { class: "ba-card" }, row);
}

/**
 * Controls for a designer page (Customize > Folders, 21 Nov 9.04 recording):
 * every control reads the design through get() and changes it with set();
 * sync() brings them all up to date.
 */
function designerKit(get, set) {
  const syncers = [];
  const line = (label, description, control) =>
    el("div", { class: "ba-row ba-scz-line" }, el("span", { class: "ba-row-text" }, el("span", { class: "ba-row-label", text: label }), description && el("span", { class: "ba-row-description", text: description })), control);
  const slider = (key, min, max, step, unit, ends) => {
    const input = el("input", { type: "range", min, max, step, class: "ba-dm-range ba-special-slider", "aria-label": key });
    const out = el("span", { class: "ba-special-value" });
    syncers.push(() => {
      input.value = get()[key];
      out.textContent = `${get()[key]}${unit}`;
    });
    input.addEventListener("input", () => set(key, Number(input.value)));
    return el("div", { class: "ba-special-slider-row" }, el("span", { class: "ba-special-end", text: ends[0] }), input, el("span", { class: "ba-special-end", text: ends[1] }), out);
  };
  const toggle = key => {
    const input = el("input", { type: "checkbox", role: "switch", class: "ba-switch", "aria-label": key });
    input.addEventListener("change", () => set(key, input.checked));
    syncers.push(() => (input.checked = !!get()[key]));
    return input;
  };
  const choice = (key, options) => {
    const seg = el("div", { class: "ba-seg ba-mcz-seg", role: "radiogroup" });
    for (const [value, label] of options) {
      seg.append(el("button", { type: "button", role: "radio", "data-value": String(value), text: label, onclick: () => set(key, value) }));
    }
    syncers.push(() => {
      for (const b of seg.children) {
        const on = b.dataset.value == String(get()[key]);
        b.toggleAttribute("selected", on);
        b.setAttribute("aria-checked", on);
      }
    });
    return seg;
  };
  const colors = (key, autoLabel, autoBackground, swatches) => {
    const row = el("div", { class: "ba-dots" });
    const custom = SettingsKit.ownColorDot(() => get()[key], hex => set(key, hex));
    for (const value of ["auto", ...swatches]) {
      const dot = el("button", { type: "button", class: "ba-dot", "data-value": value, title: value == "auto" ? autoLabel : value, "aria-label": value == "auto" ? autoLabel : value, onclick: () => set(key, value) });
      dot.style.background = value == "auto" ? autoBackground : value;
      row.append(dot);
    }
    row.append(custom);
    syncers.push(() => {
      for (const dot of row.querySelectorAll(".ba-dot")) {
        dot.toggleAttribute("selected", dot.dataset.value == get()[key]);
      }
      custom.sync();
      custom.toggleAttribute("selected", /^#/.test(get()[key]) && !swatches.includes(get()[key]));
    });
    return row;
  };
  const group = (title, blurb, ...lines) =>
    el("section", { class: "ba-cmd-group" }, el("div", { class: "ba-cmd-group-head" }, el("h2", { text: title }), blurb && el("p", { text: blurb })), el("div", { class: "ba-card" }, ...lines));
  const sync = () => {
    for (const f of syncers) {
      f();
    }
  };
  return { line, slider, toggle, choice, colors, group, sync, syncers };
}

/** A copy of the folder drawing that keeps its styles (see buildFolderIcons). */
function folderIconDrawing() {
  const { FOLDER_ICON } = ChromeUtils.importESModule("chrome://browser/content/zen-components/ZenFolderIcon.sys.mjs");
  const svg = new DOMParser().parseFromString(FOLDER_ICON, "image/svg+xml").documentElement;
  svg.querySelector(".icon").remove();
  svg.setAttribute("state", "close");
  // This window's security rules drop styles written in markup (also when
  // copied in): read them from the parsed drawing and set them through the
  // style object on the copy.
  const styles = [...svg.querySelectorAll("*")].map(node => node.getAttribute("style"));
  const copy = document.importNode(svg, true);
  [...copy.querySelectorAll("*")].forEach((node, i) => {
    if (styles[i]) {
      node.style.cssText = styles[i];
      // Kept as an attribute too, so line-thickness rules can find it.
      node.setAttribute("data-style", styles[i]);
    }
  });
  return copy;
}

/** A folder colour as the three colours the drawing is painted with. */
function folderIconColors(hex, dark) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const mix = (t, [r2, g2, b2]) => `rgb(${Math.round(r * t + r2 * (1 - t))}, ${Math.round(g * t + g2 * (1 - t))}, ${Math.round(b * t + b2 * (1 - t))})`;
  return {
    "--zen-folder-behind-bgcolor": mix(0.85, [0, 0, 0]),
    "--zen-folder-front-bgcolor": dark ? `rgb(${r}, ${g}, ${b})` : mix(0.65, [255, 255, 255]),
    "--zen-folder-stroke": dark ? mix(0.7, [255, 255, 255]) : mix(0.55, [0, 0, 0]),
  };
}

/**
 * Customize > Folders > Folder icon (21 Nov): the seven icons are the
 * presets (core.folders.icon); the options go on top of any of them
 * (core.folders.icon-custom), with your own saved designs. The browser
 * reads both in ZenFolders.mjs (keep FOLDER_ICON_DEFAULTS in step).
 */
const FOLDER_ICON_CUSTOM_PREF = "core.folders.icon-custom";
const FOLDER_ICON_DEFAULTS = { color: "auto", size: 28, stroke: 100, fill: "filled", anim: "own", speed: 320, showIcon: true };
const FOLDER_ICON_SHAPES = [
  ["classic", "Classic"],
  ["solid", "Solid"],
  ["paper", "Paper"],
  ["stack", "Stack"],
  ["box", "Box"],
  ["badge", "Badge"],
  ["arrow", "Arrow"],
];

function buildFolderIcons() {
  const PREF = "core.folders.icon";
  const readDesign = () => {
    try {
      return { ...FOLDER_ICON_DEFAULTS, ...(JSON.parse(getPref(FOLDER_ICON_CUSTOM_PREF, "") || "{}") || {}) };
    } catch (e) {
      return { ...FOLDER_ICON_DEFAULTS };
    }
  };
  let design = readDesign();
  const shape = () => getPref(PREF, "classic");
  const root = el("div", { class: "ba-scz ba-fcz" });

  // The preview: a folder in the sidebar that opens and closes.
  const art = el("span", { class: "ba-folder-icon-art ba-fcz-icon", "data-icon": shape() });
  const drawing = folderIconDrawing();
  art.append(drawing);
  const row = el("div", { class: "ba-fcz-folder" }, art, el("span", { class: "ba-fcz-folder-name", text: "Projects" }));
  const tabs = el(
    "div",
    { class: "ba-fcz-folder-tabs" },
    ...["Design notes", "Roadmap"].map(t => el("div", { class: "ba-fcz-folder-tab" }, el("span", { class: "ba-fcz-tab-dot" }), el("span", { text: t })))
  );
  const stage = el("div", { class: "ba-fcz-stage" }, el("div", { class: "ba-fcz-sidebar" }, row, tabs));
  // It opens and closes by itself, and when you point at it.
  let open = false;
  const setOpen = on => {
    open = on;
    drawing.setAttribute("state", on ? "open" : "close");
    stage.toggleAttribute("open", on);
  };
  whenShown(stage, () => {
    const timer = setInterval(() => !stage.matches(":hover") && setOpen(!open), 1600);
    paneCleanups.push(() => clearInterval(timer));
  });
  stage.addEventListener("mouseenter", () => setOpen(true));
  stage.addEventListener("mouseleave", () => setOpen(false));

  const paint = () => {
    const d = design;
    art.dataset.icon = shape();
    const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    for (const k of ["--zen-folder-behind-bgcolor", "--zen-folder-front-bgcolor", "--zen-folder-stroke"]) {
      art.style.removeProperty(k);
    }
    if (/^#[0-9a-f]{6}$/i.test(d.color)) {
      for (const [k, v] of Object.entries(folderIconColors(d.color, dark))) {
        art.style.setProperty(k, v);
      }
    }
    stage.style.setProperty("--ba-fi-scale", String(d.size / 28));
    stage.style.setProperty("--ba-fi-stroke", String(d.stroke / 100));
    stage.style.setProperty("--ba-fi-speed", `${d.speed}ms`);
    stage.toggleAttribute("ba-fi-outline", d.fill == "outline");
    stage.toggleAttribute("ba-fi-still", d.anim == "none");
  };

  let saveTimer = 0;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => setPref(FOLDER_ICON_CUSTOM_PREF, JSON.stringify(design)), 80);
  };
  const kit = designerKit(() => design, (key, value) => {
    design = { ...design, [key]: value };
    paint();
    save();
    kit.sync();
  });
  const applyDesign = (next, nextShape) => {
    clearTimeout(saveTimer);
    design = { ...FOLDER_ICON_DEFAULTS, ...next };
    if (nextShape) {
      setPref(PREF, nextShape);
    }
    setPref(FOLDER_ICON_CUSTOM_PREF, JSON.stringify(design));
    paint();
    kit.sync();
  };

  // Presets: the seven icons, each a small tile that opens when you point at it.
  const grid = el("div", { class: "ba-search-looks ba-folder-icons", role: "radiogroup", "aria-label": "Folder icon" });
  for (const [value, label] of FOLDER_ICON_SHAPES) {
    const tile = el("span", { class: "ba-folder-icon-art", "data-icon": value });
    tile.append(folderIconDrawing());
    const b = el("button", { type: "button", class: "ba-search-look", role: "radio", "data-value": value }, tile, el("span", { text: label }));
    b.addEventListener("click", () => applyDesign({}, value));
    b.addEventListener("mouseenter", () => tile.firstChild.setAttribute("state", "open"));
    b.addEventListener("mouseleave", () => tile.firstChild.setAttribute("state", "close"));
    grid.append(b);
  }
  kit.syncers.push(() => {
    for (const b of grid.children) {
      const on = b.dataset.value == shape();
      b.toggleAttribute("selected", on);
      b.setAttribute("aria-checked", on);
    }
  });
  const { line, slider, toggle, choice, colors, group } = kit;
  root.append(
    el("h2", { class: "ba-section-title", text: "Folder icon" }),
    el("p", { class: "ba-note", text: "The icon of folders in the sidebar. Pick one, then change anything below." }),
    stage,
    group(
      "Start from",
      "",
      line("Icon", "Point at one to see it open", grid),
      line(
        "Your presets",
        "Save the icon and its options to use them again",
        buildSavedPresets({
          pref: "core.folders.icon-saved",
          what: "folder icon",
          getDesign: () => ({ ...design, shape: shape() }),
          apply: saved => {
            const { shape: savedShape, ...rest } = saved;
            applyDesign(rest, FOLDER_ICON_SHAPES.some(([v]) => v == savedShape) ? savedShape : null);
          },
        })
      )
    ),
    group(
      "Look",
      "",
      line("Colour", "A folder's own colour (right-click > Folder Colour) still wins", colors("color", "The space's colour", "conic-gradient(#2f6bff, #6b5cff, #e5484d, #f97316, #22a06b, #2f6bff)", ["#5b6cff", "#8b5cf6", "#ec4899", "#ef4444", "#f59e0b", "#22a06b", "#64748b"])),
      line("Size", "", slider("size", 20, 34, 1, " px", ["Small", "Large"])),
      line("Line thickness", "", slider("stroke", 50, 200, 5, "%", ["Thin", "Thick"])),
      line("Fill", "", choice("fill", [["filled", "Filled"], ["outline", "Outline only"]])),
      line("Folder's own small icon", "The picture you can give a folder", toggle("showIcon"))
    ),
    group(
      "Opening",
      "When a folder opens and closes.",
      line("Animation", "", choice("anim", [["own", "The icon's own"], ["none", "None"]])),
      line("Speed", "", slider("speed", 120, 800, 20, " ms", ["Fast", "Slow"]))
    )
  );
  paint();
  kit.sync();
  watchPref(PREF, () => {
    paint();
    kit.sync();
  });
  watchPref(FOLDER_ICON_CUSTOM_PREF, () => {
    const next = readDesign();
    if (JSON.stringify(next) != JSON.stringify(design)) {
      design = next;
      paint();
      kit.sync();
    }
  });
  return root;
}

/**
 * Customize > Folders > Folder look (21 Nov): the panel that opens when you
 * click a folder. Three looks are the presets (core.folders.look:
 * Classic, Glass, Spotlight); every option changed is kept on top of the
 * look (core.folders.look-custom, only the options you changed). The
 * browser reads them in ZenFolders.mjs, #applyFolderPanelDesign.
 */
const FOLDER_LOOK_CUSTOM_PREF = "core.folders.look-custom";
const FOLDER_LOOK_BASES = {
  classic: { width: 250, radius: 12, pad: 4, row: 40, rowRadius: 6, layout: "list", iconSize: 16, font: 13, search: true, searchSize: "normal", bg: "auto", opacity: 100, shine: false, border: true, shadow: true, sel: "auto", selEffect: "tint" },
  glass: { radius: 18, bg: "auto", opacity: 62, shine: true },
  spotlight: { width: 340, radius: 22, row: 48, rowRadius: 14, font: 14, searchSize: "large" },
};
const FOLDER_LOOK_PRESETS = [
  ["classic", "Classic"],
  ["glass", "Glass"],
  ["spotlight", "Spotlight"],
];

function buildFolderLooks() {
  const PREF = "core.folders.look";
  const base = () => {
    const look = getPref(PREF, "classic");
    return FOLDER_LOOK_BASES[look] ? look : "classic";
  };
  const readOverrides = () => {
    try {
      return JSON.parse(getPref(FOLDER_LOOK_CUSTOM_PREF, "") || "{}") || {};
    } catch (e) {
      return {};
    }
  };
  let overrides = readOverrides();
  const effective = () => ({ ...FOLDER_LOOK_BASES.classic, ...FOLDER_LOOK_BASES[base()], ...overrides });
  const root = el("div", { class: "ba-scz ba-fcz" });

  // The preview: the folder panel with its search and four pages.
  const PAGES = [
    ["YouTube", "youtube.com", "#e5484d"],
    [`Figma — ${BRAND_NAME}`, "figma.com", "#a259ff"],
    ["Pinterest", "pinterest.com", "#e60023"],
    ["Google Docs", "docs.google.com", "#2f6bff"],
  ];
  const list = el(
    "div",
    { class: "ba-flp-list" },
    ...PAGES.map(([name, host, color], i) => {
      const icon = el("span", { class: "ba-flp-icon" });
      icon.style.background = color;
      return el("div", { class: "ba-flp-item", selected: i == 1 ? "" : null }, icon, el("span", { class: "ba-flp-labels" }, el("span", { class: "ba-flp-label", text: name }), el("span", { class: "ba-flp-host", text: host })));
    })
  );
  const panel = el(
    "div",
    { class: "ba-flp" },
    el("div", { class: "ba-flp-head" }, el("span", { class: "ba-scz-glass" }), el("span", { text: "Search in Projects…" })),
    list
  );
  const stage = el("div", { class: "ba-fcz-stage ba-flp-stage" }, el("div", { class: "ba-scz-backdrop" }), SettingsKit.myFrost(panel), panel);
  const paint = () => {
    const d = effective();
    stage.dataset.look = base();
    const hex = /^#[0-9a-f]{6}$/i.test(d.bg) ? d.bg : null;
    const vars = {
      "--flp-w": `${Math.round(d.width * 0.82)}px`,
      "--flp-r": `${d.radius}px`,
      "--flp-pad": `${d.pad}px`,
      "--flp-row": `${Math.round(d.row * 0.9)}px`,
      "--flp-row-r": `${d.rowRadius}px`,
      "--flp-icon": `${d.iconSize}px`,
      "--flp-font": `${d.font}px`,
      "--flp-search": { small: "12px", normal: "13px", large: "16px" }[d.searchSize] ?? "13px",
      "--flp-bg": hex ?? "light-dark(rgb(250, 250, 252), rgb(36, 36, 42))",
      "--flp-alpha": `${d.opacity}%`,
      "--flp-sel": /^#[0-9a-f]{6}$/i.test(d.sel) ? d.sel : "currentColor",
      "--flp-sel-ink": /^#[0-9a-f]{6}$/i.test(d.sel) ? inkOn(d.sel) : "inherit",
    };
    for (const [k, v] of Object.entries(vars)) {
      stage.style.setProperty(k, v);
    }
    // Frosted: the system material, which Classic uses until you give it a colour.
    stage.toggleAttribute("frosted", d.bg == "auto" && base() == "classic" && !("opacity" in overrides));
    stage.toggleAttribute("shine", !!d.shine);
    stage.toggleAttribute("noborder", !d.border);
    stage.toggleAttribute("noshadow", !d.shadow);
    stage.toggleAttribute("nosearch", !d.search);
    stage.toggleAttribute("grid", d.layout == "grid");
    stage.dataset.sel = d.selEffect;
  };

  let saveTimer = 0;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => setPref(FOLDER_LOOK_CUSTOM_PREF, JSON.stringify(overrides)), 80);
  };
  const kit = designerKit(effective, (key, value) => {
    overrides = { ...overrides, [key]: value };
    paint();
    save();
    kit.sync();
  });
  const applyLook = (look, next = {}) => {
    clearTimeout(saveTimer);
    overrides = { ...next };
    setPref(PREF, look);
    setPref(FOLDER_LOOK_CUSTOM_PREF, JSON.stringify(overrides));
    paint();
    kit.sync();
  };
  const presets = el("div", { class: "ba-seg ba-scz-presets" });
  for (const [value, label] of FOLDER_LOOK_PRESETS) {
    presets.append(el("button", { type: "button", "data-id": value, text: label, onclick: () => applyLook(value) }));
  }
  kit.syncers.push(() => {
    for (const b of presets.children) {
      b.toggleAttribute("selected", b.dataset.id == base() && !Object.keys(overrides).length);
    }
  });
  const { line, slider, toggle, choice, colors, group } = kit;
  root.append(
    el("h2", { class: "ba-section-title", text: "Folder look" }),
    el("p", { class: "ba-note", text: "The panel that opens when you click a folder in the sidebar. Pick a look, then change anything below." }),
    stage,
    group(
      "Start from",
      "",
      line("Preset", "", presets),
      line(
        "Your presets",
        "Save the look and its options to use them again",
        buildSavedPresets({
          pref: "core.folders.look-saved",
          what: "folder look",
          getDesign: () => ({ base: base(), overrides }),
          apply: saved => applyLook(FOLDER_LOOK_BASES[saved?.base] ? saved.base : "classic", saved?.overrides ?? {}),
        })
      )
    ),
    group(
      "Shape",
      "",
      line("Width", "", slider("width", 200, 420, 5, " px", ["Narrow", "Wide"])),
      line("Corner roundness", "", slider("radius", 0, 28, 1, " px", ["Square", "Round"])),
      line("Inner spacing", "Room around the pages", slider("pad", 0, 16, 1, " px", ["None", "Roomy"]))
    ),
    group(
      "Pages",
      "",
      line("Layout", "", choice("layout", [["list", "List"], ["grid", "Grid"]])),
      line("Row height", "", slider("row", 26, 60, 1, " px", ["Tight", "Tall"])),
      line("Row roundness", "", slider("rowRadius", 0, 18, 1, " px", ["Square", "Round"])),
      line("Icon size", "", slider("iconSize", 12, 28, 1, " px", ["Small", "Large"])),
      line("Font size", "", slider("font", 11, 17, 0.5, " px", ["Small", "Large"]))
    ),
    group(
      "Search",
      "",
      line("Search box", "At the top of the panel", toggle("search")),
      line("Size", "", choice("searchSize", [["small", "Small"], ["normal", "Normal"], ["large", "Large"]]))
    ),
    group(
      "Background",
      "",
      line("Colour", "First dot: frosted (Classic) or the look's own glass", colors("bg", "The look's own", "conic-gradient(#ffffff 0 50%, #26262a 0)", ["#ffffff", "#f2f0ea", "#1b1b22", "#101828", "#2a1240"])),
      line("Solid", "100% is fully solid", slider("opacity", 30, 100, 1, "%", ["See-through", "Solid"])),
      line("Shine", "A light sheen across the top", toggle("shine")),
      line("Border", "A thin line round the panel", toggle("border")),
      line("Shadow", "", toggle("shadow"))
    ),
    group(
      "Chosen page",
      "The page you are on, and the one under the mouse.",
      line("Colour", "", colors("sel", "Text colour, softly", "conic-gradient(#9ca3af 0 50%, #374151 0)", ["#2f6bff", "#6b5cff", "#e5484d", "#f97316", "#22a06b"])),
      line("Effect", "", choice("selEffect", [["tint", "Soft tint"], ["fill", "Fill"], ["outline", "Outline"]]))
    )
  );
  paint();
  kit.sync();
  watchPref(PREF, () => {
    paint();
    kit.sync();
  });
  watchPref(FOLDER_LOOK_CUSTOM_PREF, () => {
    const next = readOverrides();
    if (JSON.stringify(next) != JSON.stringify(overrides)) {
      overrides = next;
      paint();
      kit.sync();
    }
  });
  return root;
}

/**
 * Your own saved designs, by name (21 Nov recording: "create my own presets
 * and give any preset a name, like Tabs"): a button for each one (loads it),
 * a cross to remove it, and "Save as preset…". Kept in `pref` as a list of
 * { name, design }.
 */
function buildSavedPresets({ pref, what, getDesign, apply }) {
  const read = () => {
    try {
      const list = JSON.parse(getPref(pref, "") || "[]");
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  };
  const row = el("div", { class: "ba-studio-presets ba-studio-saved" });
  const draw = () => {
    row.replaceChildren(
      ...read().map((item, i) =>
        el(
          "span",
          { class: "ba-studio-saved-item" },
          el("button", { type: "button", class: "ba-button", text: item.name, title: `Use ${item.name}`, onclick: () => apply(item.design) }),
          el("button", {
            type: "button",
            class: "ba-studio-saved-remove",
            text: "\u2715",
            title: `Remove ${item.name}`,
            "aria-label": `Remove ${item.name}`,
            onclick: () => {
              const list = read();
              list.splice(i, 1);
              setPref(pref, JSON.stringify(list));
            },
          })
        )
      ),
      el("button", {
        type: "button",
        class: "ba-button ba-studio-save",
        text: "Save as preset\u2026",
        onclick: () => {
          const name = { value: `My ${what} ${read().length + 1}` };
          if (!Services.prompt.prompt(window, `Save ${what} design`, "Name this design:", name, null, {}) || !name.value.trim()) {
            return;
          }
          setPref(pref, JSON.stringify([...read(), { name: name.value.trim().slice(0, 24), design: { ...getDesign() } }]));
        },
      })
    );
  };
  draw();
  watchPref(pref, draw);
  return row;
}

/** A design as saved, with only what a design has now; "Side bar" hover was removed (21 Nov): Soft tint. */
function fixMenuDesign(d) {
  const out = Object.fromEntries(Object.entries(MENU_DESIGN_DEFAULTS).map(([key, value]) => [key, d[key] ?? value]));
  if (!["fill", "tint", "outline", "slide"].includes(out.effect)) {
    out.effect = "tint";
  }
  return out;
}

function readMenuDesign() {
  if (getPref("core.menus.style", "default") == "default") {
    return fixMenuDesign(MENU_PRESETS[0].design);
  }
  try {
    return fixMenuDesign(JSON.parse(getPref(MENU_CUSTOM_PREF, "") || "{}") || {});
  } catch (e) {
    return fixMenuDesign({});
  }
}

/**
 * Master colour (7.23 recording): one colour, set at the top of Appearance
 * or by the colour picked in Theme and colours (4.24 recording); what it
 * colours is in CoreMasterColor. Picking it here also sets the theme of the
 * space in front. Each place can still be changed on its own page afterwards
 * (the next pick sets them all again). Lime, MYRA's colour, is where it
 * starts: nothing changes until you pick another.
 */
const { ACCENT_PREFS, LIME, MASTER_PREF, PLACES, isSideSkin, matchEverything, paintStrong, skinAccent, strongNow } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreMasterColor.sys.mjs");

/** Light or dark text on a colour. */
function inkOn(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "");
  if (!m) {
    return null;
  }
  const [r, g, b] = m.slice(1).map(h => parseInt(h, 16));
  return (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255 > 0.6 ? "#1c1c1c" : "#ffffff";
}

/** The design as CSS variables and attributes (also in ZenUIManager). */
function menuDesignVars(d) {
  const hex = v => /^#[0-9a-f]{6}$/i.test(v || "");
  const hover = hex(d.hover) && !skinAccent() ? d.hover : "";
  return {
    vars: {
      "--bam-radius": `${d.radius}px`,
      "--bam-row": `${d.row}px`,
      "--bam-pad": `${d.pad}px`,
      "--bam-minw": `${d.width}px`,
      "--bam-font": `${d.font}px`,
      "--bam-weight": String(d.weight),
      "--bam-ink": hex(d.ink) ? d.ink : "light-dark(rgb(28, 28, 32), rgb(238, 238, 242))",
      "--bam-bg-base": hex(d.bg) ? d.bg : "light-dark(rgb(255, 255, 255), rgb(38, 38, 42))",
      "--bam-opacity": `${d.opacity}%`,
      "--bam-border": d.border ? "light-dark(rgba(0, 0, 0, 0.08), rgba(255, 255, 255, 0.12))" : "transparent",
      "--bam-shadow": String(d.shadow / 100),
      "--bam-hover": hover || "var(--core-strong)",
      "--bam-hover-ink": hover ? inkOn(hover) : "var(--core-strong-ink)",
      "--bam-hover-radius": `${d.hoverRadius}px`,
    },
    attrs: {
      "ba-menu-effect": d.effect,
      "ba-menu-anim": d.anim,
      "ba-menu-glass": d.glass ? "" : null,
      "ba-menu-noaccel": d.accel ? null : "",
      "ba-menu-noseps": d.separators ? null : "",
    },
  };
}




/** Search: how the floating search (⌘T, New Tab) looks. */
/** YouTube Enhanced: the canvas colour, a ready-made one or your own. */
function buildYouTubeColors() {
  const PREF = "core.youtube.accent";
  const { YOUTUBE_SWATCHES, CoreYouTube, readYouTubeMesh, youTubeMeshCss, YOUTUBE_PICTURE_FILE } = ChromeUtils.importESModule(
    "resource:///modules/zen/youtube/CoreYouTube.sys.mjs"
  );
  const row = el("div", { class: "ba-yt-swatches", role: "radiogroup", "aria-label": "Canvas colour" });
  const make = (value, label) => {
    const b = el("button", { type: "button", class: "ba-yt-swatch", role: "radio", "data-value": value, "aria-label": label });
    const chip = el("span", { class: "ba-yt-swatch-chip" });
    b.append(chip, el("span", { text: label }));
    b.addEventListener("click", e => {
      e.stopPropagation();
      if (b.dataset.value == "custom") {
        // Your own colour: the picker, with the eyedropper.
        SettingsKit.openColorPicker(chip, getPref(PREF, "#22368d"), hex => setPref(PREF, hex));
        return;
      }
      if (b.dataset.value == "picture") {
        myChooseYouTubePicture(YOUTUBE_PICTURE_FILE);
        return;
      }
      setPref(PREF, value);
    });
    return b;
  };
  // Match sidebar: each YouTube page takes its space's sidebar colours.
  const match = make("sidebar", "Match sidebar");
  const paintMatch = () => {
    const look = CoreYouTube.sidebarLook(Services.wm.getMostRecentWindow("navigator:browser"));
    match.firstChild.style.background = look?.canvas ?? "linear-gradient(135deg, #6c5ce7, #00b894)";
  };
  paintMatch();
  row.append(match);
  for (const [value, label] of YOUTUBE_SWATCHES) {
    const b = make(value, label);
    b.firstChild.style.background = value;
    row.append(b);
  }
  const custom = make("custom", "Custom");
  // 11.04 recording: Mesh, two or three soft colours you place yourself.
  const meshChip = make("mesh", "Mesh");
  // 3.28 recording: a picture from your Mac as the canvas.
  const pictureChip = make("picture", "Picture");
  const picturePath = PathUtils.join(PathUtils.profileDir, YOUTUBE_PICTURE_FILE);
  const paintPicture = () => {
    const version = getPref("core.youtube.picture-version", 0);
    pictureChip.firstChild.style.background = version
      ? `url("${PathUtils.toFileURI(picturePath)}?v=${version}") center / cover`
      : "linear-gradient(135deg, #8e9eab, #eef2f3)";
  };
  row.append(custom, meshChip, pictureChip);
  const mesh = buildYouTubeMesh(readYouTubeMesh, youTubeMeshCss);
  const sync = () => {
    const current = getPref(PREF, "#22368d").toLowerCase();
    const preset = ["sidebar", "mesh", "picture"].includes(current) || YOUTUBE_SWATCHES.some(([v]) => v == current);
    paintPicture();
    meshChip.firstChild.style.background = youTubeMeshCss(readYouTubeMesh());
    mesh.hidden = current != "mesh";
    for (const b of row.children) {
      const on = b === custom ? !preset : b.dataset.value == current;
      b.toggleAttribute("selected", on);
      b.setAttribute("aria-checked", on);
    }
    custom.firstChild.style.background = preset
      ? "conic-gradient(#ff5f6d, #ffc371, #47e891, #3ab0ff, #9b6bff, #ff5f6d)"
      : current;
  };
  sync();
  watchPref(PREF, sync);
  watchPref("core.youtube.mesh", sync);
  watchPref("core.youtube.picture-version", sync);
  // The Match sidebar chip shows the sidebar as it is now.
  const onColors = () => paintMatch();
  whenShown(row, () => {
    Services.obs.addObserver(onColors, "core-space-colors");
    paneCleanups.push(() => Services.obs.removeObserver(onColors, "core-space-colors"));
  });
  return el("div", {}, row, mesh);
}

/**
 * The Mesh editor: a small board with the canvas on it. Drag a colour to
 * move it, click it to change it; add a third colour or remove one (two
 * at least). The mesh is only its colours (3.28 recording).
 */
function buildYouTubeMesh(read, css) {
  const PREF = "core.youtube.mesh";
  const save = m => setPref(PREF, JSON.stringify(m));
  const board = el("div", { class: "ba-yt-mesh-board" });
  const add = SettingsKit.myButton("Add colour", () => {
    const m = read();
    if (m.dots.length < 3) {
      m.dots.push({ c: "#e8590c", x: 50, y: 50 });
      save(m);
    }
  });
  const remove = SettingsKit.myButton("Remove colour", () => {
    const m = read();
    if (m.dots.length > 2) {
      m.dots.pop();
      save(m);
    }
  });
  const draw = () => {
    const m = read();
    board.style.background = css(m);
    add.disabled = m.dots.length >= 3;
    remove.disabled = m.dots.length <= 2;
    board.replaceChildren(
      ...m.dots.map((d, i) => {
        const dot = el("button", { type: "button", class: "ba-yt-mesh-dot", title: "Drag to move, click to change" });
        dot.style.left = d.x + "%";
        dot.style.top = d.y + "%";
        dot.style.setProperty("--c", d.c);
        dot.addEventListener("pointerdown", e => {
          e.preventDefault();
          e.stopPropagation();
          const box = board.getBoundingClientRect();
          let moved = false;
          dot.setPointerCapture(e.pointerId);
          const move = ev => {
            moved = true;
            dot.style.left = Math.min(100, Math.max(0, ((ev.clientX - box.left) / box.width) * 100)) + "%";
            dot.style.top = Math.min(100, Math.max(0, ((ev.clientY - box.top) / box.height) * 100)) + "%";
          };
          const up = () => {
            dot.removeEventListener("pointermove", move);
            dot.removeEventListener("pointerup", up);
            const cur = read();
            if (moved) {
              cur.dots[i].x = Math.round(parseFloat(dot.style.left));
              cur.dots[i].y = Math.round(parseFloat(dot.style.top));
              save(cur);
              return;
            }
            SettingsKit.openColorPicker(dot, cur.dots[i].c, hex => {
              const now = read();
              now.dots[i].c = hex;
              save(now);
            });
          };
          dot.addEventListener("pointermove", move);
          dot.addEventListener("pointerup", up);
        });
        return dot;
      })
    );
  };
  draw();
  watchPref(PREF, draw);
  return el(
    "div",
    { class: "ba-yt-mesh" },
    board,
    el("div", { class: "ba-yt-mesh-tools" }, add, remove)
  );
}

/**
 * Your picture as the YouTube canvas: made smaller (YouTube gets it whole),
 * saved in the profile, with the colour that stands for it.
 */
function myChooseYouTubePicture(fileName) {
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, "Choose a picture for YouTube's background", Ci.nsIFilePicker.modeOpen);
  picker.appendFilters(Ci.nsIFilePicker.filterImages);
  picker.open(async result => {
    if (result != Ci.nsIFilePicker.returnOK || !picker.file) {
      return;
    }
    try {
      const img = new Image();
      img.src = PathUtils.toFileURI(picker.file.path);
      await img.decode();
      const scale = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.85));
      await IOUtils.write(PathUtils.join(PathUtils.profileDir, fileName), new Uint8Array(await blob.arrayBuffer()));
      // Its average colour, from a tiny copy.
      const tiny = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
      tiny.width = tiny.height = 1;
      tiny.getContext("2d").drawImage(img, 0, 0, 1, 1);
      const [r, g, b] = tiny.getContext("2d").getImageData(0, 0, 1, 1).data;
      const hex = "#" + [r, g, b].map(c => c.toString(16).padStart(2, "0")).join("");
      setPref("core.youtube.picture-color", hex);
      // Written last: tells YouTube Enhanced a new picture is saved.
      setPref("core.youtube.picture-version", Math.floor(Date.now() / 1000));
      setPref("core.youtube.accent", "picture");
    } catch (e) {
      console.error("YouTube picture", e);
    }
  });
}

/** YouTube Enhanced: the tone, the colour that replaces YouTube's red. */
function buildYouTubeAccentColors() {
  const PREF = "core.youtube-accent.color";
  const { YOUTUBE_ACCENT_SWATCHES, CoreYouTubeAccent } = ChromeUtils.importESModule(
    "resource:///modules/zen/youtube/CoreYouTube.sys.mjs"
  );
  const row = el("div", { class: "ba-yt-swatches", role: "radiogroup", "aria-label": "YouTube accent colour" });
  const make = (value, label) => {
    const b = el("button", { type: "button", class: "ba-yt-swatch", role: "radio", "data-value": value, "aria-label": label });
    const chip = el("span", { class: "ba-yt-swatch-chip" });
    b.append(chip, el("span", { text: label }));
    b.addEventListener("click", e => {
      e.stopPropagation();
      if (value == "custom") {
        // Your own colour: the picker, with the eyedropper.
        SettingsKit.openColorPicker(chip, CoreYouTubeAccent.color, hex => setPref(PREF, hex));
        return;
      }
      setPref(PREF, value);
    });
    return b;
  };
  // Browser colour: the New Tab colour (Settings > Appearance).
  const browser = make("browser", "Browser colour");
  row.append(browser);
  for (const [value, label] of YOUTUBE_ACCENT_SWATCHES) {
    const b = make(value, label);
    b.firstChild.style.background = value;
    row.append(b);
  }
  const custom = make("custom", "Custom");
  row.append(custom);
  const sync = () => {
    const current = getPref(PREF, "browser").toLowerCase();
    const preset = current == "browser" || YOUTUBE_ACCENT_SWATCHES.some(([v]) => v == current);
    for (const b of row.children) {
      const on = b === custom ? !preset : b.dataset.value == current;
      b.toggleAttribute("selected", on);
      b.setAttribute("aria-checked", on);
    }
    browser.firstChild.style.background = CoreYouTubeAccent.browserColor;
    custom.firstChild.style.background = preset
      ? "conic-gradient(#ff5f6d, #ffc371, #47e891, #3ab0ff, #9b6bff, #ff5f6d)"
      : current;
  };
  sync();
  watchPref(PREF, sync);
  watchPref(MASTER_PREF, sync);
  return row;
}

/** YouTube Enhanced: how many videos in a row. */
function buildYouTubeColumnsRow() {
  const PREF = "core.youtube.columns";
  const seg = el("div", { class: "ba-seg", role: "radiogroup", "aria-label": "Videos per row" });
  for (const n of [4, 5, 6]) {
    const b = el("button", { type: "button", role: "radio", text: String(n), "data-value": n });
    b.addEventListener("click", () => setPref(PREF, n));
    seg.append(b);
  }
  const sync = () => {
    const current = getPref(PREF, 5);
    for (const b of seg.children) {
      const on = +b.dataset.value == current;
      b.toggleAttribute("selected", on);
      b.setAttribute("aria-checked", on);
    }
  };
  sync();
  watchPref(PREF, sync);
  return el(
    "div",
    { class: "ba-row" },
    el(
      "span",
      { class: "ba-row-text" },
      el("span", { class: "ba-row-label", text: "Videos per row" }),
      el("span", { class: "ba-row-description", text: "On the home page, subscriptions and channels" })
    ),
    seg
  );
}

/** Like Arc: pick the app icon; it changes in the Dock right away. The
 * third one is yours: any background and logo colour. */
const CUSTOM_BG_PREF = "core.app-icon.custom-bg";
const CUSTOM_FG_PREF = "core.app-icon.custom-fg";
const CUSTOM_DEFAULT_BG = "#253126";
const CUSTOM_DEFAULT_FG = "#D8F594";


/** The Custom app icon: the browser's mark on its squircle. */
function drawAppIcon(bg, fg, size = 1024) {
  // The Custom icon: the browser's mark on its squircle, in your two colours (the
  // same drawing the browser saves for the Dock).
  return appIconModule().drawCustomIcon(document, bg, fg, size);
}

function appIconModule() {
  return ChromeUtils.importESModule("resource:///modules/zen/appicon/CoreAppIcon.sys.mjs");
}

/** Draws the custom icon into the profile; the Dock picks it up. */
async function saveCustomIcon() {
  await appIconModule().saveCustomIcon(
    document,
    getPref(CUSTOM_BG_PREF, CUSTOM_DEFAULT_BG),
    getPref(CUSTOM_FG_PREF, CUSTOM_DEFAULT_FG)
  );
}

Object.assign(SettingsKit, {
  ACCENT_PREFS, appIconModule, buildFolderIcons, buildFolderLooks, CUSTOM_BG_PREF,
  CUSTOM_DEFAULT_BG, CUSTOM_DEFAULT_FG, CUSTOM_FG_PREF, drawAppIcon, fixMenuDesign,
  handleShortcutKey, isSideSkin, LIME, MASTER_PREF, matchEverything, menuDesignVars, NATIVE_PLUGINS,
  paintStrong, PLACES, readMenuDesign, saveCustomIcon, shortcutEngine, skinAccent, strongNow,
});
})();
