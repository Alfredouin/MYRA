/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * YouTube Enhanced (native plugin): YouTube on a canvas of your colour, its
 * red in your tone (CoreYouTubeAccent, below) and, unless you keep YouTube's
 * own design, a redesign: a dense grid, a slim icon sidebar, big
 * recommendations on the watch page and a spotlight search. The look lives
 * in core-youtube.css; this turns the settings into its variables and
 * hands both to YouTube pages, which update without a reload.
 */

import { ACCENT_PREFS, strongNow } from "chrome://browser/content/zen-components/CoreMasterColor.sys.mjs";

const PREFIX = "core.youtube.";
export const YOUTUBE_KEY = "CoreYouTube:settings";
const CSS_URL = "chrome://browser/content/zen-components/core-youtube.css";

// Canvas colours offered in Settings (any colour can be picked too).
export const YOUTUBE_SWATCHES = [
  ["#22368d", "Royal"],
  ["#1b1f3b", "Midnight"],
  ["#4a2a8c", "Violet"],
  ["#0f5560", "Teal"],
  ["#1d5238", "Forest"],
  ["#7a1f33", "Wine"],
  ["#5b3a24", "Cocoa"],
  ["#242629", "Graphite"],
];

const prefs = Services.prefs;
const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The mesh canvas default, and a safe read of the saved one. */
export const YOUTUBE_MESH_DEFAULT = {
  dots: [
    { c: "#3b5bdb", x: 20, y: 25 },
    { c: "#9c36b5", x: 80, y: 30 },
    { c: "#0ca678", x: 50, y: 85 },
  ],
};
const HEX = /^#[0-9a-f]{6}$/i;
export function readYouTubeMesh() {
  try {
    const m = JSON.parse(prefs.getStringPref(PREFIX + "mesh", ""));
    const dots = (m.dots ?? [])
      .filter(d => HEX.test(d.c))
      .slice(0, 3)
      .map(d => ({ c: d.c.toLowerCase(), x: Math.min(100, Math.max(0, +d.x || 0)), y: Math.min(100, Math.max(0, +d.y || 0)) }));
    if (dots.length >= 2) {
      return { dots };
    }
  } catch (e) {}
  return structuredClone(YOUTUBE_MESH_DEFAULT);
}
/** The mesh's average colour: it stands for the mesh and lies under it. */
export function youTubeMeshAverage(mesh) {
  const all = mesh.dots.map(d => d.c);
  return "#" + [1, 3, 5].map(i => Math.round(all.reduce((s, c) => s + parseInt(c.slice(i, i + 2), 16), 0) / all.length).toString(16).padStart(2, "0")).join("");
}
/** The mesh as a background: its colours (11.04 / 3.28 recordings), blended. */
export function youTubeMeshCss(mesh) {
  return [...mesh.dots.map(d => `radial-gradient(circle at ${d.x}% ${d.y}%, ${d.c}, transparent 75%)`), youTubeMeshAverage(mesh)].join(", ");
}

/** Your own picture as the canvas (3.28 recording), kept in the profile. */
export const YOUTUBE_PICTURE_FILE = "core-youtube-picture.jpg";

export const CoreYouTube = {
  _initialized: false,
  _css: "",
  _picture: "", // your picture as a data: address, when there is one

  /** Reads your picture from the profile (the pages cannot read files). */
  async loadPicture() {
    try {
      const bytes = await IOUtils.read(PathUtils.join(PathUtils.profileDir, YOUTUBE_PICTURE_FILE));
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      this._picture = "data:image/jpeg;base64," + btoa(bin);
    } catch (e) {
      this._picture = "";
    }
  },

  async init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    ChromeUtils.registerWindowActor("CoreYouTube", {
      // The parent tells each YouTube page its space's sidebar colours.
      parent: {
        esModuleURI: "resource:///modules/zen/youtube/CoreYouTube.sys.mjs",
      },
      child: {
        esModuleURI: "resource:///modules/zen/youtube/CoreYouTubeChild.sys.mjs",
        events: {
          DOMDocElementInserted: { capture: true },
          DOMContentLoaded: {},
          pageshow: {},
        },
      },
      matches: ["https://www.youtube.com/*", "https://youtube.com/*"],
      // Only the page itself, not the video player's frames.
      allFrames: false,
      safeForUntrustedWebProcess: true,
    });
    prefs.addObserver(PREFIX, this);
    // The sidebar's colours changed (theme, solid colour, Dia or Arc, a
    // switch of space): pages matching the sidebar follow at once.
    Services.obs.addObserver(() => this.sidebarChanged(), "core-space-colors");
    try {
      this._css = await (await fetch(CSS_URL)).text();
    } catch (e) {
      console.error("YouTube Enhanced: stylesheet", e);
    }
    await this.loadPicture();
    this.publish();
  },

  async observe(subject, topic, name) {
    if (name == PREFIX + "picture-version") {
      // A new picture was saved.
      await this.loadPicture();
    }
    this.publish();
    this.sidebarChanged();
  },

  /** Live YouTube pages (their parent actors). */
  _parents: new Set(),
  _sidebarTimer: null,

  sidebarChanged() {
    if (this._sidebarTimer || !this._parents.size || !this.settings.match) {
      return;
    }
    // Dragging a colour in the theme picker changes it many times a second.
    this._sidebarTimer = lazy.setTimeout(() => {
      this._sidebarTimer = null;
      if (this.settings.match) {
        this.publish();
      }
      for (const actor of this._parents) {
        try {
          actor.sendAsyncMessage("CoreYouTube:theme", this.themeFor(actor.browsingContext.top.embedderElement));
        } catch (e) {}
      }
    }, 120);
  },

  /**
   * What the sidebar of this page's space looks like: its background (a
   * gradient or a solid colour, as drawn), one colour that stands for it and
   * whether its text is light. For the space the window shows, it is read
   * from the window itself (so it follows the theme picker live).
   */
  sidebarLook(win, uuid = null) {
    const picker = win?.gZenThemePicker;
    const spaces = win?.gZenWorkspaces;
    if (!picker || !spaces) {
      return null;
    }
    uuid ||= spaces.activeWorkspace;
    const root = win.document.documentElement;
    let bg = "";
    let dark = picker.isDarkMode;
    if (uuid == spaces.activeWorkspace) {
      bg =
        picker.browserBackgroundElement?.style.getPropertyValue("--zen-main-browser-background") ||
        win.getComputedStyle(picker.browserBackgroundElement ?? root).getPropertyValue("--zen-main-browser-background");
      if (root.hasAttribute("zen-should-be-dark-mode")) {
        dark = root.getAttribute("zen-should-be-dark-mode") == "true";
      }
    } else {
      const workspace = spaces.getWorkspaceFromId(uuid);
      const data = workspace && picker.getGradientForWorkspace(workspace);
      if (data) {
        bg = data.gradient;
        dark = data.isDarkMode;
      }
    }
    bg = String(bg || "").trim();
    // A see-through sidebar sits on the window: give the page a base under it.
    const base = dark ? "#131313" : "#e9e9e9";
    // The colour that stands for it: the average of its colours, each mixed
    // with the base as much as it is see-through.
    const found = [...bg.matchAll(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)|#([0-9a-f]{6})\b/gi)];
    const baseRgb = dark ? [19, 19, 19] : [233, 233, 233];
    const mixed = found.map(m => {
      let rgb;
      let a = 1;
      if (m[5]) {
        rgb = [0, 2, 4].map(i => parseInt(m[5].slice(i, i + 2), 16));
      } else {
        rgb = [+m[1], +m[2], +m[3]];
        if (m[4] !== undefined) {
          a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : +m[4];
        }
      }
      return rgb.map((c, i) => c * a + baseRgb[i] * (1 - a));
    });
    const avg = mixed.length
      ? [0, 1, 2].map(i => Math.round(mixed.reduce((sum, c) => sum + c[i], 0) / mixed.length))
      : baseRgb;
    const accent = "#" + avg.map(c => Math.min(255, Math.max(0, c)).toString(16).padStart(2, "0")).join("");
    // Over the base (a plain colour becomes a flat gradient: only the last
    // layer of a background can be a colour).
    let canvas = base;
    if (bg && bg != "transparent") {
      canvas = /gradient\(/.test(bg) ? `${bg}, ${base}` : `linear-gradient(${bg}, ${bg}), ${base}`;
    }
    return { canvas, accent, dark };
  },

  /** The colours of one YouTube page, when it matches its space's sidebar. */
  themeFor(browser) {
    if (!this.settings.match || !browser) {
      return null;
    }
    const win = browser.ownerDocument?.defaultView;
    const tab = win?.gBrowser?.getTabForBrowser(browser);
    const look = this.sidebarLook(win, tab?.getAttribute("zen-workspace-id"));
    return look ? { vars: this.varsFor(look.accent, look.dark, look.canvas), dark: look.dark } : null;
  },

  /** The colour variables of the look, for one canvas. */
  varsFor(accent, dark, canvas = accent) {
    const ink = dark ? "255, 255, 255" : "15, 15, 20";
    return `html:not(#ba-a):not(#ba-b) {
  --ba-accent: ${accent};
  --ba-canvas: ${canvas};
  --ba-fg: rgb(${ink});
  --ba-on-fg: ${dark ? "#0f0f0f" : "#ffffff"};
  --ba-fg-2: rgba(${ink}, 0.7);
  --ba-layer-1: rgba(${ink}, 0.1);
  --ba-layer-2: rgba(${ink}, 0.15);
  --ba-menu: color-mix(in srgb, ${accent} 78%, ${dark ? "black" : "white"});
  /* 2 Dec 2026: the search box, its open state and the suggestions are
     shades of the canvas colour (they were fixed near-black and navy). */
  --ba-deep: ${dark ? "rgb(8, 8, 10)" : "rgb(255, 255, 255)"};
  /* 6 Dec 2026 (11.44 recording): on a dark canvas the search box is now the
     same colour made brighter (it was mixed toward black, so on a very dark
     custom colour it could not be seen). */
  ${dark ? `--ba-search: oklch(from ${accent} min(calc(l + 0.12), 0.72) calc(c * 1.1) h);
  --ba-search-open: oklch(from ${accent} min(calc(l + 0.16), 0.76) calc(c * 1.1) h);
  --ba-suggest: oklch(from ${accent} min(calc(l + 0.08), 0.68) c h);` : `--ba-search: color-mix(in oklab, ${accent} 18%, var(--ba-deep));
  --ba-search-open: color-mix(in oklab, ${accent} 24%, var(--ba-deep));
  --ba-suggest: color-mix(in oklab, ${accent} 14%, var(--ba-deep));`}
}
`;
  },

  get settings() {
    let accent = prefs.getStringPref(PREFIX + "accent", "#22368d");
    // "sidebar": each page takes its space's sidebar colours.
    const match = accent == "sidebar";
    const mesh = accent == "mesh" ? readYouTubeMesh() : null;
    if (mesh) {
      accent = youTubeMeshAverage(mesh);
    }
    // Your picture: the colour that stands for it was measured when picked.
    const picture = accent == "picture" && !!this._picture;
    if (picture) {
      accent = prefs.getStringPref(PREFIX + "picture-color", "#202020");
    }
    if (!/^#[0-9a-f]{6}$/i.test(accent)) {
      accent = "#22368d";
    }
    // Off: YouTube keeps its own design, on your canvas colour.
    const redesign = prefs.getBoolPref(PREFIX + "redesign", true);
    const columns = Math.min(7, Math.max(3, prefs.getIntPref(PREFIX + "columns", 5)));
    return {
      enabled: prefs.getBoolPref(PREFIX + "enabled", true),
      accent: accent.toLowerCase(),
      match,
      mesh,
      picture,
      columns,
      redesign,
      slim: redesign && prefs.getBoolPref(PREFIX + "slim-sidebar", true),
      spotlight: redesign && prefs.getBoolPref(PREFIX + "spotlight", true),
      noShorts: prefs.getBoolPref(PREFIX + "hide-shorts", false),
      noPreview: !prefs.getBoolPref(PREFIX + "hover-preview", true),
    };
  },

  /** The stylesheet with its variables, and whether YouTube is kept dark. */
  pageConfig() {
    const s = this.settings;
    if (!s.enabled || !this._css) {
      return { on: false };
    }
    let dark = luminance(s.accent) < 0.4;
    const canvas = s.picture ? `url("${this._picture}") center / cover no-repeat fixed, ${s.accent}` : s.mesh ? youTubeMeshCss(s.mesh) : s.accent;
    let vars = this.varsFor(s.accent, dark, canvas);
    if (s.match) {
      // Matching the sidebar: pages start with the colours of the space the
      // front window shows; each then gets its own space's colours from its
      // parent actor (a second, small stylesheet).
      const look = this.sidebarLook(Services.wm.getMostRecentWindow("navigator:browser"));
      if (look) {
        dark = look.dark;
        vars = this.varsFor(look.accent, look.dark, look.canvas);
      }
    }
    vars +=
      `html:not(#ba-a):not(#ba-b) {
  --ba-cols: ${s.columns};
}
`;
    return {
      on: true,
      dark,
      css: vars + this._css,
      match: s.match,
      attrs: {
        "ba-yt": true,
        "ba-yt-design": s.redesign,
        "ba-yt-slim": s.slim,
        "ba-yt-spotlight": s.spotlight,
        "ba-yt-noshorts": s.noShorts,
        "ba-yt-nopreview": s.noPreview,
      },
    };
  },

  /** Every page process gets it; open YouTube tabs update at once. */
  publish() {
    Services.ppmm.sharedData.set(YOUTUBE_KEY, this.pageConfig());
    Services.ppmm.sharedData.flush();
  },
};

/** The parent side of a YouTube page: answers with its space's colours. */
export class CoreYouTubeParent extends JSWindowActorParent {
  actorCreated() {
    CoreYouTube._parents.add(this);
  }

  didDestroy() {
    CoreYouTube._parents.delete(this);
  }

  receiveMessage(message) {
    if (message.name == "CoreYouTube:theme?") {
      return CoreYouTube.themeFor(this.browsingContext.top.embedderElement);
    }
    return null;
  }
}

/* ------------------------------------------------------------------------ */

/**
 * The tone of YouTube Enhanced: every red part of YouTube (the timeline and
 * its dot, the logo, the notification count, the HD mark, LIVE badges, the
 * watched bar on thumbnails...) in a colour you pick, or in the browser's New
 * Tab colour. Also in YouTube players embedded on other sites.
 */
const ACCENT_PREFIX = "core.youtube-accent.";
export const YOUTUBE_ACCENT_KEY = "CoreYouTubeAccent:settings";

// Ready-made colours offered in Settings (any colour can be picked too).
export const YOUTUBE_ACCENT_SWATCHES = [
  ["#2f5bff", "Blue"],
  ["#8b5cf6", "Violet"],
  ["#ec4899", "Pink"],
  ["#00b37e", "Green"],
  ["#f59e0b", "Amber"],
  ["#ff6a1f", "Orange"],
  ["#e8e8e8", "White"],
];

export const CoreYouTubeAccent = {
  _initialized: false,

  init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    ChromeUtils.registerWindowActor("CoreYouTubeAccent", {
      child: {
        esModuleURI: "resource:///modules/zen/youtube/CoreYouTubeChild.sys.mjs",
        events: {
          DOMDocElementInserted: { capture: true },
          pageshow: {},
        },
      },
      matches: [
        "https://www.youtube.com/*",
        "https://youtube.com/*",
        "https://m.youtube.com/*",
        "https://www.youtube-nocookie.com/*",
      ],
      // Also YouTube players embedded in other sites.
      allFrames: true,
      safeForUntrustedWebProcess: true,
    });
    for (const pref of [ACCENT_PREFIX, PREFIX + "enabled", ...ACCENT_PREFS]) {
      prefs.addObserver(pref, this);
    }
    this.publish();
  },

  observe() {
    this.publish();
  },

  /** The colour in use: the one picked, or the browser's own. */
  get color() {
    const picked = prefs.getStringPref(ACCENT_PREFIX + "color", "browser");
    if (/^#[0-9a-f]{6}$/i.test(picked)) {
      return picked.toLowerCase();
    }
    return this.browserColor;
  },

  /** The Master colour (Settings > Appearance), as the browser draws what is chosen. */
  get browserColor() {
    return strongNow();
  },

  /** The stylesheet that turns YouTube's reds into the colour. */
  cssFor(c) {
    const ink = luminance(c) > 0.45 ? "#0f0f0f" : "#ffffff";
    const light = `color-mix(in srgb, ${c} 70%, white)`;
    const bar = `linear-gradient(90deg, ${c} 80%, ${light})`;
    // The HD mark has white letters: on a light colour, a deeper shade of it.
    const badge = ink == "#ffffff" ? c : `color-mix(in srgb, ${c} 55%, black)`;
    const R = "html:not(#ba-ya):not(#ba-yb)";
    return `${R}, ${R}[dark], ${R}[light] {
  --yt-sys-color-baseline--static-brand-red: ${c} !important;
  --yt-sys-color-baseline--red-indicator: ${c} !important;
  --yt-sys-color-baseline--brand-red-contrast: ${c} !important;
  --yt-sys-color-baseline--overlay-background-brand: color-mix(in srgb, ${c} 90%, transparent) !important;
  --yt-spec-static-brand-red: ${c} !important;
  --yt-spec-red-indicator: ${c} !important;
  --yt-spec-brand-icon-active: ${c} !important;
  --yt-spec-static-overlay-background-brand: color-mix(in srgb, ${c} 90%, transparent) !important;
  --yt-deprecated-brand-youtube-red: ${c} !important;
  --yt-brand-youtube-red: ${c} !important;
  --ytw-labs-logomark-spark-grad-stop-1: ${c} !important;
}
/* The logo's play button (and the Premium, Kids, Music logos). */
path[fill="#FF0033" i], path[fill="#FF0000" i], path[fill="#F03" i], path[fill="#F00" i], path[fill="red" i],
rect[fill="#FF0033" i], rect[fill="#FF0000" i] {
  fill: ${c} !important;
}
/* A light colour: the logo's white triangle turns dark so it still shows. */
:is(path[fill="#FF0033" i], path[fill="#FF0000" i]) ~ :is(path[fill="white" i], path[fill="#fff" i], path[fill="#ffffff" i]),
.ytp-large-play-button-red-bg .ytp-large-play-button-bg ~ path,
.ytp-cued-thumbnail-overlay:hover .ytp-large-play-button-bg ~ path {
  fill: ${ink} !important;
}
/* The timeline: played part, its dot, chapters, live buffer. */
.ytp-play-progress, .ytp-play-progress.ytp-swatch-background-color,
.ytChapteredProgressBarChapteredPlayerBarChapterSeen, .ytChapteredProgressBarChapteredPlayerBarFill,
.ytFocusedChapterProgressBarLineProgressBarPlayed, .ytProgressBarLineProgressBarPlayed,
#progress.yt-page-navigation-progress, .yt-page-navigation-progress #progress {
  background: ${bar} !important;
}
.ytp-swatch-background-color, .ytp-scrubber-button, .ytp-scrubber-button.ytp-swatch-background-color,
.ytProgressBarPlayheadProgressBarPlayheadDot, .ytp-progress-linear-live-buffer,
.ytGenAiVideoOverviewViewModelInnerProgressBar {
  background-color: ${c} !important;
}
.ytp-progress-linear-live-buffer { background-image: none !important; }
/* The bubble that counts the seconds ("+5") while you skip with the arrow keys. */
.ytp-unified-seek-wrapper {
  background: ${bar} !important;
  color: ${ink} !important;
}
/* Ads keep YouTube's yellow bar, so an ad still looks like an ad. */
.ad-interrupting .ytp-play-progress, .ad-interrupting .ytp-scrubber-button,
.ad-showing .ytp-play-progress, .ad-showing .ytp-scrubber-button {
  background: rgb(255, 204, 0) !important;
}
.ytp-swatch-color, .ytp-video-menu-item-now-playing { color: ${c} !important; }
.ytp-large-play-button-red-bg .ytp-large-play-button-bg,
.ytp-cued-thumbnail-overlay:hover .ytp-large-play-button-bg,
.ytp-muted-autoplay-endscreen-overlay:hover .ytp-large-play-button-bg,
.ytp-large-play-button.ytp-touch-device .ytp-large-play-button-bg {
  fill: ${c} !important;
}
/* The HD (4K, HDR, 3D...) mark on the settings gear. */
.ytp-settings-button.ytp-hd-quality-badge::after, .ytp-settings-button.ytp-4k-quality-badge::after,
.ytp-settings-button.ytp-5k-quality-badge::after, .ytp-settings-button.ytp-8k-quality-badge::after,
.ytp-settings-button.ytp-3d-badge::after, .ytp-settings-button.ytp-hbr-quality-badge::after,
.ytp-settings-button.ytp-hdr-quality-badge::after {
  background-color: ${badge} !important;
  border-color: ${badge} !important;
}
/* Switches in the player menu, subtitles on. */
.ytp-menuitem[aria-checked="true"] .ytp-menuitem-toggle-checkbox,
.ytp-chrome-controls .ytp-button[aria-pressed]::after {
  background-color: ${c} !important;
}
/* LIVE badges. */
.ytp-live-badge.ytp-live-badge-is-livehead::before,
.ytp-videowall-still-info-live, .ytp-modern-videowall-still-info-live,
.ytp-suggestion-duration[data-is-live="true"],
.ytp-autonav-live-stamp, .ytp-ce-live-video-duration,
.badge-style-type-live-now-alternate, .yt-badge-shape--thumbnail-live,
.yt-thumbnail-overlay-badge-view-model .yt-badge-shape--live,
ytd-thumbnail-overlay-time-status-renderer[overlay-style="LIVE"] {
  background: color-mix(in srgb, ${c} 92%, transparent) !important;
  color: ${ink} !important;
}
.badge-style-type-live-now, .yt-badge-shape--live:not(.yt-badge-shape--thumbnail-live) {
  color: ${c} !important;
  border-color: ${c} !important;
}
/* The watched bar on thumbnails. */
.ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment,
.ytwThumbnailOverlayResumePlaybackRendererThumbnailOverlayResumePlaybackProgress,
.ytwGoalProgressProgressBarFill {
  background: ${bar} !important;
}
ytd-thumbnail-overlay-resume-playback-renderer #progress,
ytw-thumbnail-overlay-resume-playback-renderer #progress {
  background-color: ${c} !important;
}
/* The notification count on the bell. */
.yt-spec-icon-badge-shape__badge, .yt-spec-icon-badge-shape--type-notification .yt-spec-icon-badge-shape__badge,
ytd-notification-topbar-button-renderer .yt-spec-icon-badge-shape__badge, #notification-count.ytd-notification-topbar-button-renderer,
/* (its newer names) */
.ytIconBadgeShapeBadge, [class*="IconBadgeShapeBadge"], [class*="icon-badge-shape__badge"] {
  background-color: ${c} !important;
  color: ${ink} !important;
}
/* Hearts from the creator, the old red Subscribe button, live chat. */
#hearted.ytd-creator-heart-renderer, #hearted.yt-live-chat-creator-heart-view-model,
#icon.yt-live-chat-viewer-engagement-message-renderer, #icon.yt-bumper-user-edu-content-view-model {
  color: ${c} !important;
}
tp-yt-paper-button.ytd-subscribe-button-renderer:not([subscribed]) {
  background-color: ${c} !important;
  color: ${ink} !important;
}
`;
  },

  /** Every page process gets it; open YouTube tabs update at once. */
  publish() {
    const on = prefs.getBoolPref(PREFIX + "enabled", true) && prefs.getBoolPref(ACCENT_PREFIX + "enabled", true);
    Services.ppmm.sharedData.set(YOUTUBE_ACCENT_KEY, on ? { on: true, css: this.cssFor(this.color) } : { on: false });
    Services.ppmm.sharedData.flush();
  },
};
