/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { nsZenMultiWindowFeature } from "chrome://browser/content/zen-components/ZenCommonUtils.mjs";
import {
  ACCENT_PREFS,
  MASTER_PREF,
  matchEverything,
  PLACES,
  coreOklchToCss,
  coreRgbToOklch,
  masterNow,
  skinAccent,
  strongInk,
  strongOf,
  strongOnBar,
} from "chrome://browser/content/zen-components/CoreMasterColor.sys.mjs";
import { braveTones, paintBar, swapShape } from "chrome://browser/content/zen-components/CorePaint.sys.mjs";
import { openPaintPanel } from "chrome://browser/content/zen-components/CorePaintPanel.sys.mjs";

const kMaxLayerAlpha = 0.88;
const kMinTranslucentLayerAlpha = 0.85;
const kMinWindowAlpha = 0.35;
const kMaxWindowAlpha = 1;
// The browser, Arc: how much of the window the colour covers, from the
// intensity slider on the left (mostly see-through) to the right (strong,
// the desktop only just shows through). Measured against Arc, 21 Nov.
const kArcMinWindowAlpha = 0.3;
const kArcMaxWindowAlpha = 0.9;
const kTextOpacity = 0.9;
const kTextTint = 0.12;
const kGradientStops = 12;
const kGradientChroma = 0;
const kGradientHueEase = 0;
const kBaseGradientStart = 0;
const kBaseGradientEnd = 0.75;
const kOverlayStart = 0;
const kOverlayEnd = 1;
const kOverlayMaxAlpha = 0.9;
const kOverlayStrips = 64;
const kOverlayAngle = 180;
const kOverlayReferenceAspect = 16 / 10;
const kTextures = ["none", "grain", "sand", "denim", "tweed"];
const kDefaultTexture = "grain";
const kGrainDefault = 10 / 16;

/* ---- Chrome-style colours (1 Dec 2026 recording) ----------------
 * Like Chrome and Brave, one colour per space seeds a whole family of solid
 * tones (frame, toolbar and selected tab, address field, menus, text,
 * accent). Tones are built in OKLCH so every hue reads the same in Light,
 * Dark and Ultra dark. Style pref: core.theme.style = "chrome"
 * or "glass" (the see-through Arc look, the default). */
export const kCoreStylePref = "core.theme.style";
export const kCoreUltraDarkPref = "core.theme.ultra-dark";
// Brave's presets, in its order. "neutral" is the plain grey one.
export const kCoreChromePresets = [
  { id: "neutral", seed: null },
  { id: "blue", seed: "#3b6fd8" },
  { id: "slate", seed: "#5a6a82" },
  { id: "sage", seed: "#6b7f76" },
  { id: "teal", seed: "#14897d" },
  { id: "green", seed: "#3f8a3a" },
  { id: "olive", seed: "#7c8150" },
  { id: "gold", seed: "#b4952a" },
  { id: "amber", seed: "#c0682a" },
  { id: "sand", seed: "#a48a72" },
  { id: "rose", seed: "#c2416b" },
  { id: "mauve", seed: "#9b6b7d" },
  { id: "magenta", seed: "#b03f96" },
  { id: "violet", seed: "#7a52c7" },
];

/**
 * The tones for one seed colour, as CSS colours.
 *
 * @param {number[]|null} seed [r,g,b] 0..255, or null for the neutral grey
 * @param {"light"|"dark"} scheme
 * @param {boolean} ultra Ultra dark (dark scheme only)
 */
export function coreChromePalette(seed, scheme, ultra = false) {
  // With no colour picked ("neutral") the accents are a calm blue.
  let [, C, h] = seed ? coreRgbToOklch(seed) : [0, 0.045, 255];
  // Greyish picks stay grey; any real colour gets a steady tint, as in Chrome.
  if (seed && C < 0.02) {
    C = 0;
  }
  const tint = k => (C ? Math.min(C * k, k * 0.16) : 0);
  const at = (L, k) => coreOklchToCss(L, tint(k) * 0.6, h);
  // Accents keep full strength.
  const ac = (L, k) => coreOklchToCss(L, tint(k), h);
  const dark = scheme == "dark";
  // The bar's own tones are Brave's; `lift` is a step up or down from one.
  const tones = braveTones(seed, dark);
  const bar = (tone, lift = 0) => {
    const [L, C2, h2] = coreRgbToOklch(tones[tone]);
    return coreOklchToCss(L + lift - (ultra ? 0.104 : 0), C2, h2);
  };
  const same = { frame: bar("frame"), toolbar: bar("toolbar"), tabHover: bar("tabHover"), omnibox: bar("omnibox"), dark };
  if (dark) {
    return {
      ...same,
      frameInactive: bar("frame", -0.025),
      omniboxHover: bar("omnibox", 0.03),
      omniboxFocus: bar("omnibox", -0.015),
      panel: bar("frame", 0.06),
      border: bar("frame", 0.14),
      text: at(0.95, 0.06),
      textSoft: at(0.84, 0.08),
      accent: ac(0.8, 0.9),
      accentStrong: ac(0.7, 1),
    };
  }
  return {
    ...same,
    frameInactive: bar("frame", 0.025),
    omniboxHover: bar("omnibox", -0.015),
    omniboxFocus: at(0.995, 0.04),
    panel: bar("toolbar", -0.01),
    border: bar("frame", -0.055),
    text: at(0.24, 0.12),
    textSoft: at(0.45, 0.14),
    accent: ac(0.5, 0.9),
    accentStrong: ac(0.45, 1),
  };
}

/**
 * 2 Dec 2026: a colour applied exactly as picked ("Any colour" in
 * the panel). The window frame is that very colour; the toolbar is one small
 * step lighter (dark colours) or darker (light ones) so it still shows, and
 * text is light or dark from the colour itself, so even pure black works.
 */
export function coreExactPalette(rgb) {
  const [L, C, h0] = coreRgbToOklch(rgb);
  // Black, white and greys have no hue: their accent is the browser's calm blue
  // (black gave a pink accent).
  const h = C < 0.02 ? 255 : h0;
  const dark = L < 0.62;
  // Near black a small step is invisible (pure black gave a black toolbar),
  // so dark colours step up to at least a clearly lifted tone.
  const step = d => coreOklchToCss(Math.min(1, Math.max(0, dark ? Math.max(L + d, 0.1 + d * 1.2) : L - d)), C, h);
  const ink = (l, k = 1) => coreOklchToCss(l, Math.min(C, 0.03) * k, h);
  return {
    frame: `rgb(${rgb.map(Math.round).join(", ")})`,
    frameInactive: step(0.015),
    toolbar: step(0.065),
    tabHover: step(0.04),
    omnibox: step(0.03),
    omniboxHover: step(0.05),
    omniboxFocus: step(0.09),
    panel: step(0.06),
    border: step(0.14),
    text: dark ? ink(0.95) : ink(0.2),
    // Middle tones need more: the soft text was hard to read on them.
    textSoft: dark ? ink(L > 0.4 ? 0.92 : 0.78) : ink(L < 0.8 ? 0.3 : 0.42),
    accent: dark ? coreOklchToCss(0.82, Math.min(Math.max(C, 0.06), 0.14), h) : coreOklchToCss(0.46, Math.min(Math.max(C, 0.08), 0.16), h),
    accentStrong: dark ? coreOklchToCss(0.72, Math.min(Math.max(C, 0.06), 0.16), h) : coreOklchToCss(0.4, Math.min(Math.max(C, 0.08), 0.18), h),
    dark,
  };
}

/** White, black and greys have no hue: nothing else is drawn in them. */
const hasHue = hex => !!hex && coreRgbToOklch(nsZenThemePicker.hexToRgb(hex))[1] >= 0.02;

function toLinear(c) {
  const a = Math.abs(c);
  return (
    Math.sign(c) * (a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4)
  );
}

function toGamma(c) {
  const a = Math.abs(c);
  return (
    Math.sign(c) * (a <= 0.0031308 ? a * 12.92 : 1.055 * a ** (1 / 2.4) - 0.055)
  );
}

function srgbToLinear(channel) {
  return toLinear(channel / 255);
}

function linearToSrgb(c) {
  return Math.min(255, Math.max(0, toGamma(c) * 255));
}

function rgbToOklab([r, g, b]) {
  const [lr, lg, lb] = [r, g, b].map(srgbToLinear);
  const l = Math.cbrt(
    0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
  );
  const m = Math.cbrt(
    0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
  );
  const s = Math.cbrt(
    0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb
  );
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(linearToSrgb);
}

function parseSinePath(pathStr) {
  const points = [];
  const commands = pathStr.match(/[MCL]\s*[\d\s.\-,]+/g);
  if (!commands) {
    return points;
  }

  commands.forEach(command => {
    const type = command.charAt(0);
    const coordsStr = command.slice(1).trim();
    const coords = coordsStr.split(/[\s,]+/).map(Number);

    switch (type) {
      case "M":
        points.push({ x: coords[0], y: coords[1], type: "M" });
        break;
      case "C":
        if (coords.length >= 6 && coords.length % 6 === 0) {
          for (let i = 0; i < coords.length; i += 6) {
            points.push({
              x1: coords[i],
              y1: coords[i + 1],
              x2: coords[i + 2],
              y2: coords[i + 3],
              x: coords[i + 4],
              y: coords[i + 5],
              type: "C",
            });
          }
        }
        break;
      case "L":
        points.push({ x: coords[0], y: coords[1], type: "L" });
        break;
    }
  });
  return points;
}

const lazy = {};

ChromeUtils.defineLazyGetter(lazy, "MAX_OPACITY", () => {
  return parseFloat(
    document.getElementById("PanelUI-zen-gradient-generator-opacity").max
  );
});

ChromeUtils.defineLazyGetter(lazy, "MIN_OPACITY", () => {
  return parseFloat(
    document.getElementById("PanelUI-zen-gradient-generator-opacity").min
  );
});

ChromeUtils.defineLazyGetter(lazy, "browserBackgroundElement", () => {
  return document.getElementById("zen-browser-background");
});

ChromeUtils.defineLazyGetter(lazy, "toolbarBackgroundElement", () => {
  return document.getElementById("zen-toolbar-background");
});

const EXPLICIT_LIGHTNESS_TYPE = "explicit-lightness";
const EXPLICIT_BLACKWHITE_TYPE = "explicit-black-white";

/**
 * A class that manages the theme picker for Zen Workspaces.
 * It allows users to create and customize gradients for their workspace themes.
 */
export class nsZenThemePicker extends nsZenMultiWindowFeature {
  static MAX_DOTS = 3;

  currentOpacity = 0.5;
  // the picker's Solid switch. On, the colours are solid (no
  // see-through) and the slider sets their saturation (solidOpacity, in the
  // slider's own range); off, Arc's see-through colours (currentOpacity).
  currentSolid = false;
  solidOpacity = 0.8;
  dots = [];
  useAlgo = "";
  #lastNoiseTexture = null;
  #lastNoiseTextureType = null;
  currentTextureType = kDefaultTexture;
  #currentLightness = 50;
  // shows the chosen colour's code in the Code row.
  #syncColorCode = null;

  #allowTransparencyOnSidebar = Services.prefs.getBoolPref(
    "zen.theme.acrylic-sidebar",
    false
  );

  #linePath = `M 51.373 27.395 L 367.037 27.395`;
  #sinePath = `M 51.373 27.395 C 60.14 -8.503 68.906 -8.503 77.671 27.395 C 86.438 63.293 95.205 63.293 103.971 27.395 C 112.738 -8.503 121.504 -8.503 130.271 27.395 C 139.037 63.293 147.803 63.293 156.57 27.395 C 165.335 -8.503 174.101 -8.503 182.868 27.395 C 191.634 63.293 200.4 63.293 209.167 27.395 C 217.933 -8.503 226.7 -8.503 235.467 27.395 C 244.233 63.293 252.999 63.293 261.765 27.395 C 270.531 -8.503 279.297 -8.503 288.064 27.395 C 296.83 63.293 305.596 63.293 314.363 27.395 C 323.13 -8.503 331.896 -8.503 340.662 27.395 M 314.438 27.395 C 323.204 -8.503 331.97 -8.503 340.737 27.395 C 349.503 63.293 358.27 63.293 367.037 27.395`;

  #sinePoints = parseSinePath(this.#sinePath);

  #colorPage = 0;
  #gradientsCache = new Map();
  #nativeAccentColorCache = null;

  constructor() {
    super();
    this.#initNativeAccentColorInvalidation();
    if (
      !gZenWorkspaces.shouldHaveWorkspaces ||
      gZenWorkspaces.privateWindowOrDisabled
    ) {
      return;
    }
    this.promiseInitialized = new Promise(resolve => {
      this._resolveInitialized = resolve;
    });
    this.dragStartPosition = null;

    this.isLegacyVersion =
      Services.prefs.getIntPref("zen.theme.gradient-legacy-version", 1) === 0;

    ChromeUtils.defineLazyGetter(this, "panel", () =>
      document.getElementById("PanelUI-zen-gradient-generator")
    );
    ChromeUtils.defineLazyGetter(this, "toolbox", () =>
      document.getElementById("TabsToolbar")
    );
    ChromeUtils.defineLazyGetter(this, "customColorInput", () =>
      document.getElementById("PanelUI-zen-gradient-generator-custom-input")
    );
    ChromeUtils.defineLazyGetter(this, "customColorList", () =>
      document.getElementById("PanelUI-zen-gradient-generator-custom-list")
    );

    ChromeUtils.defineLazyGetter(this, "sliderWavePath", () =>
      document
        .getElementById("PanelUI-zen-gradient-slider-wave")
        .querySelector("path")
    );

    this.panel.addEventListener(
      "popupshowing",
      this.handlePanelOpen.bind(this)
    );
    this.panel.addEventListener(
      "popuphidden",
      this.handlePanelClose.bind(this)
    );
    this.panel.addEventListener("command", this.handlePanelCommand.bind(this));

    document
      .getElementById("PanelUI-zen-gradient-generator-opacity")
      .addEventListener("input", this.onOpacityChange.bind(this));

    // Call the rest of the initialization
    this.initContextMenu();
    this.initPredefinedColors();

    this._resolveInitialized();
    delete this._resolveInitialized;

    this.initCustomColorInput();
    this.#migrateOldSolidColors();
    this.#initSolidColor();
    this.#initColorCode();
    this.initTextureInput();
    this.initSchemeButtons();
    this.initColorPages();
    this.#initCorePresets();
    try {
      this.#initCoreChromePicker();
    } catch (e) {
      console.error("Chrome-style colour picker", e);
    }

    const darkModeChange = this.handleDarkModeChange.bind(this);
    window
      .matchMedia("(prefers-color-scheme: dark)")
      .addEventListener("change", darkModeChange);

    XPCOMUtils.defineLazyPreferenceGetter(
      this,
      "windowSchemeType",
      "zen.view.window.scheme",
      2,
      darkModeChange
    );
    // switching Chrome-style / glass, Ultra dark, or a skin, repaints too.
    const repaintPrefs = [kCoreStylePref, kCoreUltraDarkPref, ...ACCENT_PREFS.filter(pref => pref != MASTER_PREF)];
    for (const pref of repaintPrefs) {
      Services.prefs.addObserver(pref, darkModeChange);
    }
    // Only a plain space is drawn in the Master colour. Another one gave it its
    // own: a repaint then made the dots again, and the one being dragged was gone.
    const masterChange = () => {
      if (!this.coreThemeColor(gZenWorkspaces.getActiveWorkspaceFromCache()?.theme)) {
        this.handleDarkModeChange();
      }
    };
    Services.prefs.addObserver(MASTER_PREF, masterChange);
    window.addEventListener(
      "unload",
      () => {
        for (const pref of repaintPrefs) {
          Services.prefs.removeObserver(pref, darkModeChange);
        }
        Services.prefs.removeObserver(MASTER_PREF, masterChange);
      },
      { once: true }
    );

    XPCOMUtils.defineLazyPreferenceGetter(
      this,
      "darkModeBias",
      "zen.theme.dark-mode-bias",
      "0.5"
    );
  }

  handleDarkModeChange() {
    this.#nativeAccentColorCache = null;
    // only repaint. This used to save the space from this
    // window's picker, so with two windows open, Light / Dark / Auto put back
    // the other window's old colours and strength.
    for (const workspace of gZenWorkspaces.getWorkspaces()) {
      this.invalidateGradientCache(workspace.uuid);
    }
    this.onWorkspaceChange(this.workspaceBeingEdited);
    Services.obs.notifyObservers(null, "zen-theme-change");
  }

  get isDarkMode() {
    if (PrivateBrowsingUtils.isWindowPrivate(window)) {
      return true;
    }
    switch (this.windowSchemeType) {
      case 0:
        return true;
      case 1:
        return false;
      default:
    }
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  get colorHarmonies() {
    return [
      { type: "complementary", angles: [180] },
      { type: "singleAnalogous", angles: [310] },
      { type: "splitComplementary", angles: [150, 210] },
      { type: "analogous", angles: [50, 310] },
      { type: "triadic", angles: [120, 240] },
      { type: "floating", angles: [] },
    ];
  }

  initContextMenu() {
    const menu = window.MozXULElement.parseXULToFragment(`
        <menuitem id="zenToolbarThemePicker"
                  data-lazy-l10n-id="zen-workspaces-change-theme"
                  command="cmd_zenOpenZenThemePicker"/>
      `);
    document.getElementById("zen-toolbar-context-set-profile").before(menu);
  }

  openThemePicker(event) {
    const fromForm = event.explicitOriginalTarget?.classList?.contains(
      "zen-workspace-creation-edit-theme-button"
    );
    if (this.#openPaintPanel(event)) {
      return;
    }
    const isRightSide = window.gZenVerticalTabsManager._prefsRightSide;
    PanelMultiView.openPopup(this.panel, this.toolbox, {
      position: isRightSide ? "topleft topright" : "topright topleft",
      triggerEvent: event,
      y: fromForm ? -160 : 0,
      x: -10,
    });
  }

  /**
   * With tabs on top, Theme is the browser's colours (CorePaint), the same
   * controls as Settings > Tabs > Colour. The wheel is for vertical tabs.
   */
  #openPaintPanel(event, anchor = null) {
    if (!document.documentElement.hasAttribute("core-top-tabs")) {
      return false;
    }
    openPaintPanel(window, { event, anchor, closed: () => this.#stopEditing() });
    return true;
  }

  initCustomColorInput() {
    this.customColorInput.addEventListener("change", event => {
      // Prevent the popup from closing when the input is focused
      this.openThemePicker(event);
    });
  }

  initPredefinedColors() {
    document
      .getElementById("PanelUI-zen-gradient-generator-color-pages")
      .addEventListener("click", async event => {
        const target = event.target;
        const rawPosition = target.getAttribute("data-position");
        if (!rawPosition) {
          return;
        }
        const algo = target.getAttribute("data-algo");
        const lightness = target.getAttribute("data-lightness");
        const numDots = parseInt(target.getAttribute("data-num-dots"));
        if (numDots < this.dots.length) {
          for (let i = numDots; i < this.dots.length; i++) {
            this.dots[i].element.remove();
          }
          this.dots = this.dots.slice(0, numDots);
        }
        const type =
          target.getAttribute("data-type") || EXPLICIT_LIGHTNESS_TYPE;
        const exactColor = target.getAttribute("data-color");
        // Generate new gradient from the single color given
        let [x, y] = rawPosition.split(",").map(pos => parseInt(pos));
        if (type === EXPLICIT_BLACKWHITE_TYPE && lightness !== null) {
          // Placed on the wheel as it is now (the pages are built before the
          // picker has its size; black landed on a grey, 3.09 recording).
          const gradient = this.panel.querySelector(".zen-theme-picker-gradient");
          const rect = window.windowUtils.getBoundsWithoutFlushing(gradient);
          if (rect.width) {
            const radius = (rect.width + 60 - 30) / 2;
            x = Math.round((rect.width + 60) / 2 - 29 + (lightness / 100) * radius + 0.2);
            y = Math.round((rect.height + 60) / 2 - 29);
          }
        }
        let dots = [
          {
            ID: 0,
            position: { x, y },
            isPrimary: true,
            type,
          },
        ];
        for (let i = 1; i < numDots; i++) {
          dots.push({
            ID: i,
            position: { x: 0, y: 0 },
            type,
          });
        }
        this.useAlgo = algo;
        if (lightness !== null) {
          this.#currentLightness = lightness;
        }
        dots = this.calculateCompliments(dots, "update", this.useAlgo);
        this.handleColorPositions(dots, true);
        if (exactColor) {
          this.dots[0]?.element.style.setProperty(
            "--zen-theme-picker-dot-color",
            `rgb(${exactColor})`
          );
        }
        this.updateCurrentWorkspace();
      });
  }

  initColorPages() {
    const leftButton = document.getElementById(
      "PanelUI-zen-gradient-generator-color-page-left"
    );
    const rightButton = document.getElementById(
      "PanelUI-zen-gradient-generator-color-page-right"
    );
    const pagesWrapper = document.getElementById(
      "PanelUI-zen-gradient-generator-color-pages"
    );
    const pages = pagesWrapper.children;
    pagesWrapper.addEventListener("wheel", event => {
      event.preventDefault();
      event.stopPropagation();
    });
    leftButton.addEventListener("command", () => {
      this.#colorPage = (this.#colorPage - 1 + pages.length) % pages.length;
      // Scroll to the next page, by using scrollLeft
      pagesWrapper.scrollLeft =
        (this.#colorPage * pagesWrapper.scrollWidth) / pages.length;
      rightButton.disabled = false;
      leftButton.disabled = this.#colorPage === 0;
    });
    rightButton.addEventListener("command", () => {
      this.#colorPage = (this.#colorPage + 1) % pages.length;
      // Scroll to the next page, by using scrollLeft
      pagesWrapper.scrollLeft =
        (this.#colorPage * pagesWrapper.scrollWidth) / pages.length;
      leftButton.disabled = false;
      rightButton.disabled = this.#colorPage === pages.length - 1;
    });
  }

  /**
   * the ready-made colours under the wheel follow the mode you
   * pick above it. Dark (or Auto in the dark) shows deep colours, Light
   * shows soft ones; each mode has 3 pages: one colour, a blend of colours
   * (other hues, not the same ones again) and greys. Zen's 7 pages mixed
   * every mode and repeated the same colours page after page.
   */
  #initCorePresets() {
    const pagesWrapper = document.getElementById("PanelUI-zen-gradient-generator-color-pages");
    const left = document.getElementById("PanelUI-zen-gradient-generator-color-page-left");
    const right = document.getElementById("PanelUI-zen-gradient-generator-color-page-right");
    if (!pagesWrapper) {
      return;
    }
    // Where a colour sits on the wheel: the reverse of getColorFromPosition,
    // from the wheel's real size (known once the picker is open; before
    // that, the size Zen's own presets were made for).
    const wheel = () => {
      const gradient = this.panel?.querySelector(".zen-theme-picker-gradient");
      const rect = gradient ? window.windowUtils.getBoundsWithoutFlushing(gradient) : null;
      const width = rect?.width || 300;
      const height = rect?.height || 300;
      return {
        cx: (width + 60) / 2 - 29,
        cy: (height + 60) / 2 - 29,
        radius: (width + 60 - 30) / 2,
      };
    };
    const SETS = {
      dark: {
        // Deep colours, inside the darkness Dark mode keeps (fitToScheme),
        // so none is changed when picked and no two end up the same.
        single: { hues: [220, 245, 270, 300, 340, 10, 30, 150, 180], s: 0.66, v: 0.42 },
        blend: { hues: [200, 232, 258, 285, 320, 355, 20, 165, 125], s: 0.6, v: 0.4 },
        // White to true black in both modes (3.09 recording: black could
        // not be reached); these are painted exactly as picked.
        greys: [100, 88, 75, 62, 50, 37, 25, 12, 0],
      },
      light: {
        single: { hues: [220, 245, 270, 300, 340, 10, 30, 150, 180], s: 0.24, v: 0.97 },
        blend: { hues: [200, 232, 258, 285, 320, 355, 20, 165, 125], s: 0.28, v: 0.95 },
        greys: [100, 88, 75, 62, 50, 37, 25, 12, 0],
      },
    };
    const css = rgb => `rgb(${rgb.join(", ")})`;
    let geo = wheel();
    const colorBox = (hue, sat, val, dots) => {
      const rad = (hue * Math.PI) / 180;
      const dist = (1 - sat) * geo.radius + 0.2;
      const x = Math.round(geo.cx + dist * Math.cos(rad));
      const y = Math.round(geo.cy + dist * Math.sin(rad));
      const box = document.createXULElement("box");
      box.className = "no-squircles";
      box.setAttribute("data-lightness", String(Math.round(val * 100)));
      box.setAttribute("data-algo", dots > 1 ? "analogous" : "float");
      box.setAttribute("data-num-dots", String(dots));
      box.setAttribute("data-position", `${x},${y}`);
      const main = this.hsbToRgb(hue, sat, val);
      box.setAttribute("data-color", main.join(", "));
      // Shown as it will look once picked (Dia fits colours to the mode).
      const shown = rgb => css(this.fitToScheme(rgb));
      if (dots > 1) {
        box.style.setProperty("--c1", shown(main));
        box.style.setProperty("--c2", shown(this.hsbToRgb((hue + 32) % 360, sat, val)));
        box.style.setProperty("--c3", shown(this.hsbToRgb((hue + 328) % 360, sat, val)));
      } else {
        box.style.background = shown(main);
      }
      return box;
    };
    const greyBox = lightness => {
      const box = document.createXULElement("box");
      box.className = "no-squircles";
      box.setAttribute("data-type", "explicit-black-white");
      box.setAttribute("data-algo", "float");
      box.setAttribute("data-num-dots", "1");
      const dist = (lightness / 100) * geo.radius + 0.2;
      box.setAttribute("data-position", `${Math.round(geo.cx + dist)},${Math.round(geo.cy)}`);
      const g = Math.round((lightness / 100) * 255);
      // Shown exactly: these are painted as picked (#colorToRGB).
      box.style.background = css([g, g, g]);
      box.setAttribute("data-lightness", String(lightness));
      box.setAttribute("data-color", `${g}, ${g}, ${g}`);
      return box;
    };
    const build = () => {
      geo = wheel();
      const set = SETS[this.isDarkMode ? "dark" : "light"];
      const pages = [
        set.single.hues.map(h => colorBox(h, set.single.s, set.single.v, 1)),
        set.blend.hues.map(h => colorBox(h, set.blend.s, set.blend.v, 3)),
        set.greys.map(greyBox),
      ];
      pagesWrapper.replaceChildren(
        ...pages.map(boxes => {
          const page = document.createXULElement("hbox");
          page.append(...boxes);
          return page;
        })
      );
      // Back to the first page.
      this.#colorPage = 0;
      pagesWrapper.scrollLeft = 0;
      if (left && right) {
        left.disabled = true;
        right.disabled = false;
      }
    };
    build();
    this._coreRebuildPresets = build;
    // Once open, the wheel's real size is known.
    this.panel?.addEventListener("popupshown", event => {
      if (event.target == this.panel) {
        build();
      }
    });
    let timer = 0;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(build, 50);
    };
    Services.prefs.addObserver("zen.view.window.scheme", soon);
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", soon);
    window.addEventListener(
      "unload",
      () => {
        Services.prefs.removeObserver("zen.view.window.scheme", soon);
      },
      { once: true }
    );
  }

  initSchemeButtons() {
    const buttons = document.getElementById(
      "PanelUI-zen-gradient-generator-scheme"
    );
    buttons.addEventListener("click", event => {
      const target = event.target.closest(".subviewbutton");
      if (!target) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const scheme = target.id.replace(
        "PanelUI-zen-gradient-generator-scheme-",
        ""
      );
      if (!scheme) {
        return;
      }
      const themeInt = {
        auto: 2,
        light: 1,
        dark: 0,
      }[scheme];
      if (themeInt === undefined) {
        return;
      }
      Services.prefs.setIntPref("zen.view.window.scheme", themeInt);
    });
  }

  initTextureInput() {
    const wrapper = document.getElementById(
      "PanelUI-zen-gradient-generator-texture-wrapper"
    );
    const wrapperWidth =
      window.windowUtils.getBoundsWithoutFlushing(wrapper).width;
    // Add elements in a circular pattern, where the center is the center of the wrapper
    for (let i = 0; i < 16; i++) {
      const dot = document.createElement("div");
      dot.classList.add("zen-theme-picker-texture-dot", "no-squircles");
      const position = (i / 16) * Math.PI * 2 + wrapperWidth;
      dot.style.left = `${Math.cos(position) * 50 + 50}%`;
      dot.style.top = `${Math.sin(position) * 50 + 50}%`;
      wrapper.appendChild(dot);
    }
    this._textureFace = document.createElement("div");
    this._textureFace.classList.add(
      "zen-theme-picker-texture-face",
      "no-squircles"
    );
    wrapper.appendChild(this._textureFace);
    this._textureHandler = document.createElement("div");
    this._textureHandler.id = "PanelUI-zen-gradient-generator-texture-handler";
    this._textureHandler.classList.add("no-squircles");
    this._textureHandler.addEventListener(
      "mousedown",
      this.onTextureHandlerMouseDown.bind(this)
    );
    wrapper.appendChild(this._textureHandler);
    wrapper.addEventListener("click", this.onTextureWrapperClick.bind(this));
    wrapper.addEventListener("wheel", this.onTextureWrapperWheel.bind(this), {
      passive: true,
    });
  }

  onTextureWrapperClick(event) {
    if (event.target === this._textureHandler || this._textureMoved) {
      this._textureMoved = false;
      return;
    }
    this.cycleTexture(1);
  }

  // Trackpad swipes over the knob step through the texture styles.
  onTextureWrapperWheel(event) {
    const now = Date.now();
    if (now - (this._lastTextureWheelEvent ?? 0) > 200) {
      this._textureWheelDelta = 0;
    }
    this._lastTextureWheelEvent = now;
    this._textureWheelDelta = (this._textureWheelDelta ?? 0) + event.deltaX;
    if (
      Math.abs(this._textureWheelDelta) < 40 ||
      now - (this._lastTextureCycle ?? 0) < 350
    ) {
      return;
    }
    this.cycleTexture(Math.sign(this._textureWheelDelta));
    this._textureWheelDelta = 0;
    this._lastTextureCycle = now;
  }

  cycleTexture(step) {
    const index = kTextures.indexOf(this.currentTextureType);
    this.currentTextureType =
      kTextures[(index + step + kTextures.length) % kTextures.length];
    if (this.currentTextureType === "none") {
      this.currentTexture = 0;
    } else if (!this.currentTexture) {
      this.currentTexture = kGrainDefault;
    }
    /* eslint-disable-next-line mozilla/valid-services */
    Services.zen.playHapticFeedback();
    this.updateCurrentWorkspace();
  }

  onTextureHandlerMouseDown(event) {
    this._textureMoved = false;
    event.preventDefault();
    this._onTextureMouseMove = this.onTextureMouseMove.bind(this);
    this._onTextureMouseUp = this.onTextureMouseUp.bind(this);
    document.addEventListener("mousemove", this._onTextureMouseMove);
    document.addEventListener("mouseup", this._onTextureMouseUp);
  }

  onTextureMouseMove(event) {
    this._textureMoved = true;
    event.preventDefault();
    const wrapper = document.getElementById(
      "PanelUI-zen-gradient-generator-texture-wrapper"
    );
    const wrapperRect = window.windowUtils.getBoundsWithoutFlushing(wrapper);
    // Determine how much rotation there is based on the mouse position and the center of the wrapper
    const rotation = Math.atan2(
      event.clientY - wrapperRect.top - wrapperRect.height / 2,
      event.clientX - wrapperRect.left - wrapperRect.width / 2
    );
    const previousTexture = this.currentTexture;
    this.currentTexture = (rotation * 180) / Math.PI + 90;
    // if it's negative, add 360 to make it positive
    if (this.currentTexture < 0) {
      this.currentTexture += 360;
    }
    // make it go from 1 to 0 instead of being in degrees
    this.currentTexture /= 360;
    // We clip it to the closest button out of 16 possible buttons
    this.currentTexture = Math.round(this.currentTexture * 16) / 16;
    if (this.currentTexture === 1) {
      this.currentTexture = 0;
    }
    if (this.currentTexture > 0 && this.currentTextureType === "none") {
      this.currentTextureType = kDefaultTexture;
    }
    if (previousTexture !== this.currentTexture) {
      this.updateCurrentWorkspace();
      /* eslint-disable mozilla/valid-services */
      Services.zen.playHapticFeedback();
    }
  }

  onTextureMouseUp(event) {
    event.preventDefault();
    document.removeEventListener("mousemove", this._onTextureMouseMove);
    document.removeEventListener("mouseup", this._onTextureMouseUp);
    this._onTextureMouseMove = null;
    this._onTextureMouseUp = null;
  }

  initThemePicker() {
    const themePicker = this.panel.querySelector(".zen-theme-picker-gradient");
    this._onDotMouseMove = this.onDotMouseMove.bind(this);
    this._onDotMouseUp = this.onDotMouseUp.bind(this);
    this._onDotMouseDown = this.onDotMouseDown.bind(this);
    this._onThemePickerClick = this.onThemePickerClick.bind(this);
    document.addEventListener("mousemove", this._onDotMouseMove);
    document.addEventListener("mouseup", this._onDotMouseUp);
    themePicker.addEventListener("mousedown", this._onDotMouseDown);
    themePicker.addEventListener("click", this._onThemePickerClick);
  }

  uninitThemePicker() {
    const themePicker = this.panel.querySelector(".zen-theme-picker-gradient");
    document.removeEventListener("mousemove", this._onDotMouseMove);
    document.removeEventListener("mouseup", this._onDotMouseUp);
    themePicker.removeEventListener("mousedown", this._onDotMouseDown);
    themePicker.removeEventListener("click", this._onThemePickerClick);
    this._onDotMouseMove = null;
    this._onDotMouseUp = null;
    this._onDotMouseDown = null;
    this._onThemePickerClick = null;
  }

  /**
   * Converts an HSL color value to RGB. Conversion formula
   * adapted from https://en.wikipedia.org/wiki/HSL_color_space.
   * Assumes h, s, and l are contained in the set [0, 1] and
   * returns r, g, and b in the set [0, 255].
   *
   * @param   {number}  h       The hue
   * @param   {number}  s       The saturation
   * @param   {number}  l       The lightness
   * @returns  {Array}           The RGB representation
   */
  hslToRgb(h, s, l) {
    const { round } = Math;
    let r, g, b;

    if (s === 0) {
      r = g = b = l; // achromatic
    } else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = this.hueToRgb(p, q, h + 1 / 3);
      g = this.hueToRgb(p, q, h);
      b = this.hueToRgb(p, q, h - 1 / 3);
    }

    return [round(r * 255), round(g * 255), round(b * 255)];
  }

  rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    let max = Math.max(r, g, b);
    let min = Math.min(r, g, b);
    let d = max - min;
    let h;
    if (d === 0) {
      h = 0;
    } else if (max === r) {
      h = ((g - b) / d) % 6;
    } else if (max === g) {
      h = (b - r) / d + 2;
    } else if (max === b) {
      h = (r - g) / d + 4;
    }
    let l = (min + max) / 2;
    let s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    return [h * 60, s, l];
  }

  hueToRgb(p, q, t) {
    if (t < 0) {
      t += 1;
    }
    if (t > 1) {
      t -= 1;
    }
    if (t < 1 / 6) {
      return p + (q - p) * 6 * t;
    }
    if (t < 1 / 2) {
      return q;
    }
    if (t < 2 / 3) {
      return p + (q - p) * (2 / 3 - t) * 6;
    }
    return p;
  }

  calculateInitialPosition([r, g, b]) {
    // This function is called before the picker is even rendered, so we hard code the dimensions
    // important: If any sort of sizing is changed, make sure changes are reflected here
    const padding = 0;
    const rect = {
      width: 364 + padding * 2,
      height: 364 + padding * 2,
    };
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    const radius = (rect.width - padding) / 2;
    const [hue, saturation] = this.rgbToHsl(r, g, b);
    const angle = (hue / 360) * 2 * Math.PI; // Convert to radians
    const normalizedSaturation = saturation / 100; // Convert to [0, 1]
    const x =
      centerX + radius * normalizedSaturation * Math.cos(angle) - padding;
    const y =
      centerY + radius * normalizedSaturation * Math.sin(angle) - padding;
    return { x, y };
  }

  getColorFromPosition(x, y, type = undefined) {
    // Return a color as hsl based on the position in the gradient
    const gradient = this.panel.querySelector(".zen-theme-picker-gradient");
    const rect = window.windowUtils.getBoundsWithoutFlushing(gradient);
    const padding = 30; // each side
    const dotHalfSize = 29; // half the size of the dot. -11 for correct centering
    x += dotHalfSize;
    y += dotHalfSize;
    rect.width += padding * 2; // Adjust width and height for padding
    rect.height += padding * 2; // Adjust width and height for padding
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    const radius = (rect.width - padding) / 2;
    const distance = Math.sqrt((x - centerX) ** 2 + (y - centerY) ** 2) - 0.2;
    let angle = Math.atan2(y - centerY, x - centerX);
    angle = (angle * 180) / Math.PI;
    if (angle < 0) {
      angle += 360;
    }
    const normalizedDistance = 1 - Math.min(distance / radius, 1);
    let hue = (angle / 360) * 360;
    let saturation = normalizedDistance * 100;
    if (type !== EXPLICIT_LIGHTNESS_TYPE) {
      saturation = 90 + (1 - normalizedDistance) * 10;
      // Set the current lightness to how far we are from the center of the circle
      // For example, moving the dot outside will have higher lightness, while moving it inside will have lower lightness
      this.#currentLightness = Math.round((1 - normalizedDistance) * 100);
    }
    let lightness = this.#currentLightness;
    if (type === EXPLICIT_BLACKWHITE_TYPE) {
      // We can only get grayscales from white to black
      saturation = 0;
      lightness = Math.round((1 - normalizedDistance) * 100);
    }
    let r, g, b;
    if (type === EXPLICIT_LIGHTNESS_TYPE) {
      [r, g, b] = this.hsbToRgb(hue, normalizedDistance, lightness / 100);
    } else {
      [r, g, b] = this.hslToRgb(hue / 360, saturation / 100, lightness / 100);
    }
    return [
      Math.min(255, Math.max(0, r)),
      Math.min(255, Math.max(0, g)),
      Math.min(255, Math.max(0, b)),
    ];
  }

  hsbToRgb(hue, saturation, brightness) {
    const c = brightness * saturation;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = brightness - c;
    const sector = Math.floor((((hue % 360) + 360) % 360) / 60) % 6;
    const [r, g, b] = [
      [c, x, 0],
      [x, c, 0],
      [0, c, x],
      [0, x, c],
      [x, 0, c],
      [c, 0, x],
    ][sector];
    return [r + m, g + m, b + m].map(v => Math.round(v * 255));
  }

  getJSONPos(x, y) {
    // Return a JSON string with the position
    return JSON.stringify({ x: Math.round(x), y: Math.round(y) });
  }

  createDot(color, fromWorkspace = false) {
    const [r, g, b] = color.c;
    const dot = document.createElement("div");
    if (color.isPrimary) {
      dot.classList.add("primary");
    }
    if (color.isCustom) {
      if (!color.c) {
        return;
      }
      dot.classList.add("custom");
      dot.style.opacity = 0;
      dot.style.setProperty("--zen-theme-picker-dot-color", color.c);
    } else {
      const { x, y } =
        color.position || this.calculateInitialPosition([r, g, b]);
      const dotPad = this.panel.querySelector(".zen-theme-picker-gradient");

      dot.classList.add("zen-theme-picker-dot", "no-squircles");

      dot.style.left = `${x}px`;
      dot.style.top = `${y}px`;

      if (this.dots.length < 1) {
        dot.classList.add("primary");
      }

      dotPad.appendChild(dot);
      let id = this.dots.length;

      // A saved colour stays as it was picked (painting fits it to light or
      // dark): the panel saves its dots, so opening it darkened the colour.
      dot.style.setProperty(
        "--zen-theme-picker-dot-color",
        fromWorkspace ? `rgb(${r}, ${g}, ${b})` : this.dotColor([r, g, b])
      );
      dot.setAttribute("data-position", this.getJSONPos(x, y));
      dot.setAttribute("data-type", color.type);

      this.dots.push({
        ID: id,
        element: dot,
        position: { x, y },
        type: color.type,
        lightness: color.lightness,
      });
    }
    if (!fromWorkspace) {
      this.updateCurrentWorkspace(true);
    }
  }

  addColorToCustomList(color) {
    const listItems = window.MozXULElement.parseXULToFragment(`
        <hbox class="zen-theme-picker-custom-list-item">
          <html:div class="zen-theme-picker-dot custom"></html:div>
          <label class="zen-theme-picker-custom-list-item-label"></label>
          <toolbarbutton class="zen-theme-picker-custom-list-item-remove toolbarbutton-1"></toolbarbutton>
        </hbox>
      `);
    listItems
      .querySelector(".zen-theme-picker-custom-list-item")
      .setAttribute("data-color", color);
    listItems
      .querySelector(".zen-theme-picker-dot")
      .style.setProperty("--zen-theme-picker-dot-color", color);
    listItems.querySelector(
      ".zen-theme-picker-custom-list-item-label"
    ).textContent = color;
    listItems
      .querySelector(".zen-theme-picker-custom-list-item-remove")
      .addEventListener("command", this.removeCustomColor.bind(this));

    this.customColorList.appendChild(listItems);
  }

  async addCustomColor() {
    let color = this.customColorInput.value;

    if (!color) {
      return;
    }

    let colorOpacity =
      document.getElementById("PanelUI-zen-gradient-generator-custom-opacity")
        ?.value ?? 1;
    // Convert the opacity into a hex value if it's not already
    if (colorOpacity < 1) {
      // e.g. if opacity is 1, we add to the color FF, if it's 0.5 we add 80, etc.
      const hexOpacity = Math.round(colorOpacity * 255)
        .toString(16)
        .padStart(2, "0")
        .toUpperCase();
      // If the color is in hex format
      if (color.startsWith("#")) {
        // If the color is already in hex format, we just append the opacity
        if (color.length === 7) {
          color += hexOpacity;
        }
      }
    }

    // Add '#' prefix if it's missing and the input appears to be a hex color
    if (!color.startsWith("#") && /^[0-9A-Fa-f]{3,6}$/.test(color)) {
      color = "#" + color;
    }

    // can be any color format, we just add it to the list as a dot, but hidden
    const dot = document.createElement("div");
    dot.classList.add("zen-theme-picker-dot", "hidden", "custom");
    dot.style.opacity = 0;
    dot.style.setProperty("--zen-theme-picker-dot-color", color);
    this.panel
      .querySelector("#PanelUI-zen-gradient-generator-custom-list")
      .prepend(dot);
    this.customColorInput.value = "";
    document.getElementById(
      "PanelUI-zen-gradient-generator-custom-opacity"
    ).value = 1;
    this.updateCurrentWorkspace();
  }

  handlePanelCommand(event) {
    const target = event.target.closest("toolbarbutton");
    if (!target) {
      return;
    }
    switch (target.id) {
      case "PanelUI-zen-gradient-generator-color-custom-add":
        this.addCustomColor();
        break;
    }
  }

  spawnDot(dotData, primary = false) {
    const dotPad = this.panel.querySelector(".zen-theme-picker-gradient");
    const relativePosition = {
      x: dotData.x,
      y: dotData.y,
    };

    const dot = document.createElement("div");
    dot.classList.add("zen-theme-picker-dot", "no-squircles");

    dot.style.left = `${dotData.x}px`;
    dot.style.top = `${dotData.y}px`;

    dotPad.appendChild(dot);

    let id = this.dots.length;

    if (primary) {
      id = 0;
      dot.classList.add("primary");

      const existingPrimaryDot = this.dots.find(d => d.ID === 0);
      if (existingPrimaryDot) {
        existingPrimaryDot.ID = this.dots.length;
        existingPrimaryDot.element.classList.remove("primary");
      }
    }

    const colorFromPos = this.getColorFromPosition(
      relativePosition.x,
      relativePosition.y,
      dotData.type
    );
    dot.style.setProperty(
      "--zen-theme-picker-dot-color",
      this.dotColor(colorFromPos)
    );
    dot.setAttribute(
      "data-position",
      this.getJSONPos(relativePosition.x, relativePosition.y)
    );
    dot.setAttribute("data-type", dotData.type);

    this.dots.push({
      ID: id,
      element: dot,
      position: { x: relativePosition.x, y: relativePosition.y },
      lightness: this.#currentLightness,
      type: dotData.type,
    });
  }

  calculateCompliments(dots, action = "update", useHarmony = "") {
    const colorHarmonies = this.colorHarmonies;

    if (dots.length === 0) {
      return [];
    }

    /* eslint-disable no-shadow */
    function getColorHarmonyType(numDots, dots) {
      if (useHarmony !== "") {
        const selectedHarmony = colorHarmonies.find(
          harmony => harmony.type === useHarmony
        );

        if (selectedHarmony) {
          if (action === "remove") {
            if (dots.length !== 0) {
              return colorHarmonies.find(
                harmony =>
                  harmony.angles.length === selectedHarmony.angles.length - 1
              );
            }
            return { type: "floating", angles: [] };
          }
          if (action === "add") {
            return colorHarmonies.find(
              harmony =>
                harmony.angles.length === selectedHarmony.angles.length + 1
            );
          }
          if (action === "update") {
            return selectedHarmony;
          }
        }
      }

      if (action === "remove") {
        let harmony = colorHarmonies.find(h => h.angles.length === numDots);
        // If we are coming from 3 analogous dots, we should now go to singleAnalogous if
        // there are 2 dots left
        if (harmony.type === "analogous" && numDots === 1) {
          harmony = colorHarmonies.find(h => h.type === "singleAnalogous");
        }
        return harmony;
      }
      if (action === "add") {
        return colorHarmonies.find(h => h.angles.length + 1 === numDots);
      }
      if (action === "update") {
        return colorHarmonies.find(h => h.angles.length + 1 === numDots);
      }
      return null;
    }

    function getAngleFromPosition(position, centerPosition) {
      let deltaX = position.x - centerPosition.x;
      let deltaY = position.y - centerPosition.y;
      let angle = Math.atan2(deltaY, deltaX) * (180 / Math.PI);
      return (angle + 360) % 360;
    }

    function getDistanceFromCenter(position, centerPosition) {
      const deltaX = position.x - centerPosition.x;
      const deltaY = position.y - centerPosition.y;
      return Math.sqrt(deltaX * deltaX + deltaY * deltaY);
    }

    const dotPad = this.panel.querySelector(".zen-theme-picker-gradient");
    const rect = window.windowUtils.getBoundsWithoutFlushing(dotPad);
    const padding = 0;

    let updatedDots = [...dots];
    const centerPosition = { x: rect.width / 2, y: rect.height / 2 };

    const harmonyAngles = getColorHarmonyType(
      /* eslint-disable no-nested-ternary */
      dots.length + (action === "add" ? 1 : action === "remove" ? -1 : 0),
      this.dots
    );
    this.useAlgo = harmonyAngles.type;
    if (!harmonyAngles || harmonyAngles.angles.length === 0) {
      return dots;
    }

    let primaryDot = dots.find(dot => dot.ID === 0);
    if (!primaryDot) {
      return [];
    }

    if (action === "add" && this.dots.length) {
      updatedDots.push({ ID: this.dots.length, position: centerPosition });
    }
    const baseAngle = getAngleFromPosition(primaryDot.position, centerPosition);
    let distance = getDistanceFromCenter(primaryDot.position, centerPosition);
    const radius = (rect.width - padding) / 2;
    if (distance > radius) {
      distance = radius;
    }
    if (this.dots.length) {
      updatedDots = [
        {
          ID: 0,
          position: primaryDot.position,
          type: primaryDot.type,
        },
      ];
    }

    harmonyAngles.angles.forEach((angleOffset, index) => {
      let newAngle = (baseAngle + angleOffset) % 360;
      let radian = (newAngle * Math.PI) / 180;

      let newPosition = {
        x: centerPosition.x + distance * Math.cos(radian),
        y: centerPosition.y + distance * Math.sin(radian),
      };

      updatedDots.push({
        ID: index + 1,
        position: newPosition,
        type: primaryDot.type,
      });
    });

    return updatedDots;
  }

  /**
   * every dot stays where it is (21 Nov recording: "control the
   * other colour position in free way"). Before, moving one dot moved the
   * others round the wheel with it (Zen's colour harmonies).
   */
  freeDotPositions() {
    this.useAlgo = "floating";
    return this.dots.map(dot => ({
      ID: dot.ID,
      position: { ...dot.position },
      type: dot.type,
    }));
  }

  /** Where a new dot goes: round the wheel from the main one, away from the others. */
  newDotPosition() {
    const rect = window.windowUtils.getBoundsWithoutFlushing(
      this.panel.querySelector(".zen-theme-picker-gradient")
    );
    const center = { x: rect.width / 2, y: rect.height / 2 };
    const primary = this.dots.find(dot => dot.ID === 0) ?? this.dots[0];
    const from = primary?.position ?? center;
    const radius = rect.width / 2;
    let distance = Math.hypot(from.x - center.x, from.y - center.y);
    distance = Math.min(radius, Math.max(distance, radius * 0.45));
    const base = Math.atan2(from.y - center.y, from.x - center.x);
    // The golden angle keeps each new dot well away from the earlier ones.
    const angle = base + this.dots.length * ((137.5 * Math.PI) / 180);
    return {
      x: center.x + distance * Math.cos(angle),
      y: center.y + distance * Math.sin(angle),
    };
  }

  handleColorPositions(colorPositions, ignoreLegacy = false) {
    colorPositions.sort((a, b) => a.ID - b.ID);

    if (this.isLegacyVersion && !ignoreLegacy) {
      this.isLegacyVersion = false;
      Services.prefs.setIntPref("zen.theme.gradient-legacy-version", 1);
    }

    colorPositions.forEach(dotPosition => {
      const existingDot = this.dots.find(dot => dot.ID === dotPosition.ID);

      if (existingDot) {
        existingDot.type = dotPosition.type;
        existingDot.position = dotPosition.position;
        const colorFromPos = this.getColorFromPosition(
          dotPosition.position.x,
          dotPosition.position.y,
          dotPosition.type
        );
        existingDot.lightness = this.#currentLightness;
        existingDot.element.style.setProperty(
          "--zen-theme-picker-dot-color",
          this.dotColor(colorFromPos)
        );
        existingDot.element.setAttribute(
          "data-position",
          this.getJSONPos(dotPosition.position.x, dotPosition.position.y)
        );
        existingDot.element.setAttribute("data-type", dotPosition.type);

        if (!this.dragging) {
          gZenUIManager.motion.animate(
            existingDot.element,
            {
              left: existingDot.element.style.left
                ? [
                    existingDot.element.style.left,
                    `${dotPosition.position.x}px`,
                  ]
                : `${dotPosition.position.x}px`,
              top: existingDot.element.style.top
                ? [existingDot.element.style.top, `${dotPosition.position.y}px`]
                : `${dotPosition.position.y}px`,
            },
            {
              duration: 0.4,
              type: "spring",
              bounce: 0.3,
            }
          );
        } else {
          existingDot.element.style.left = `${dotPosition.position.x}px`;
          existingDot.element.style.top = `${dotPosition.position.y}px`;
        }
      } else {
        this.spawnDot({
          type: dotPosition.type,
          ...dotPosition.position,
        });
      }
    });
  }

  onThemePickerClick(event) {
    if (this._rotating) {
      return;
    }
    if (event.target.closest("#PanelUI-zen-gradient-generator-scheme")) {
      return;
    }
    event.preventDefault();
    const target = event.target;
    if (target.id === "PanelUI-zen-gradient-generator-color-add") {
      if (this.dots.length >= nsZenThemePicker.MAX_DOTS) {
        return;
      }
      const colorPositions = this.freeDotPositions();
      const primaryType = this.dots.find(dot => dot.ID === 0)?.type;
      colorPositions.push({
        ID: this.dots.length,
        position: this.newDotPosition(),
        type: primaryType,
      });
      this.handleColorPositions(colorPositions);
      this.updateCurrentWorkspace();
      return;
    } else if (target.id === "PanelUI-zen-gradient-generator-color-remove") {
      this.dots.sort((a, b) => a.ID - b.ID);
      if (this.dots.length === 0) {
        return;
      }

      const lastDot = this.dots.pop();
      lastDot.element.remove();

      this.dots.forEach((dot, index) => {
        dot.ID = index;
        if (index === 0) {
          dot.element.classList.add("primary");
        } else {
          dot.element.classList.remove("primary");
        }
      });

      this.handleColorPositions(this.freeDotPositions());
      this.updateCurrentWorkspace();
      return;
    } else if (
      target.id === "PanelUI-zen-gradient-generator-color-toggle-algo"
    ) {
      const applicableHarmonies = this.colorHarmonies.filter(
        harmony => harmony.angles.length + 1 === this.dots.length
      );

      let currentIndex = applicableHarmonies.findIndex(
        harmony => harmony.type === this.useAlgo
      );

      const nextIndex =
        currentIndex === -1
          ? 0
          : (currentIndex + 1) % applicableHarmonies.length;
      this.useAlgo = applicableHarmonies[nextIndex].type;

      let colorPositions = this.calculateCompliments(
        this.dots,
        "update",
        this.useAlgo
      );
      this.handleColorPositions(colorPositions);
      this.updateCurrentWorkspace();
      return;
    }

    if (event.button !== 0 || this.dragging || this.recentlyDragged) {
      return;
    }

    const gradient = this.panel.querySelector(".zen-theme-picker-gradient");
    const rect = window.windowUtils.getBoundsWithoutFlushing(gradient);
    const padding = 0;

    const centerX = rect.left + rect.width / 2 - padding;
    const centerY = rect.top + rect.height / 2 - padding;
    const radius = (rect.width - padding) / 2;
    let pixelX = event.clientX;
    let pixelY = event.clientY;

    const clickedElement = event.target;
    let clickedDot = null;
    const existingPrimaryDot = this.dots.find(d => d.ID === 0);

    clickedDot = this.dots.find(dot => dot.element === clickedElement);

    if (clickedDot) {
      // a click on a dot (without dragging) changes nothing.
      // Zen's "make it the main colour" swap here never worked.
      return;
    }

    const distance = Math.sqrt(
      (pixelX - centerX) ** 2 + (pixelY - centerY) ** 2
    );
    if (distance > radius) {
      const angle = Math.atan2(pixelY - centerY, pixelX - centerX);
      pixelX = centerX + Math.cos(angle) * radius;
      pixelY = centerY + Math.sin(angle) * radius;
    }

    const relativeX = pixelX - rect.left;
    const relativeY = pixelY - rect.top;

    if (!clickedDot && this.dots.length < 1) {
      this.spawnDot({ x: relativeX, y: relativeY }, this.dots.length === 0);

      this.updateCurrentWorkspace(true);
    } else if (!clickedDot && existingPrimaryDot) {
      existingPrimaryDot.position = {
        x: relativeX,
        y: relativeY,
      };

      this.handleColorPositions(this.freeDotPositions());
      this.updateCurrentWorkspace(true);

      gZenUIManager.motion.animate(
        existingPrimaryDot.element,
        {
          left: `${existingPrimaryDot.position.x}px`,
          top: `${existingPrimaryDot.position.y}px`,
        },
        {
          duration: 0.4,
          type: "spring",
          bounce: 0.3,
        }
      );
    }
  }

  onDotMouseDown(event) {
    if (event.button === 2) {
      return;
    }
    const draggedDot = this.dots.find(dot => dot.element === event.target);
    if (draggedDot) {
      event.preventDefault();
      this.dragging = true;
      this.draggedDot = event.target;
      this.draggedDot.classList.add("dragging");
    }

    // Store the starting position of the drag
    this.dragStartPosition = {
      x: event.clientX,
      y: event.clientY,
    };
  }

  onDotMouseUp(event) {
    if (this._rotating) {
      return;
    }
    if (event.button === 2) {
      if (!event.target.classList.contains("zen-theme-picker-dot")) {
        return;
      }
      this.dots = this.dots.filter(dot => dot.element !== event.target);
      event.target.remove();

      this.dots.sort((a, b) => a.ID - b.ID);

      // Reassign the IDs after sorting
      this.dots.forEach((dot, index) => {
        dot.ID = index;
        if (index === 0) {
          dot.element.classList.add("primary");
        } else {
          dot.element.classList.remove("primary");
        }
      });

      this.handleColorPositions(this.freeDotPositions());

      this.updateCurrentWorkspace();
      return;
    }

    if (this.dragging) {
      event.preventDefault();
      event.stopPropagation();
      this.dragging = false;
      this.draggedDot.classList.remove("dragging");
      this.draggedDot = null;
      this.dragStartPosition = null; // Reset the drag start position

      this.recentlyDragged = true;
      setTimeout(() => {
        this.recentlyDragged = false;
      }, 100);
    }
  }

  onDotMouseMove(event) {
    if (this.dragging) {
      event.preventDefault();
      const rect = window.windowUtils.getBoundsWithoutFlushing(
        this.panel.querySelector(".zen-theme-picker-gradient")
      );
      const padding = 0; // each side
      // do NOT let the ball be draged outside of an imaginary circle. You can drag it anywhere inside the circle
      // if the distance between the center of the circle and the dragged ball is bigger than the radius, then the ball
      // should be placed on the edge of the circle. If it's inside the circle, then the ball just follows the mouse

      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const radius = (rect.width - padding) / 2;
      let pixelX = event.clientX;
      let pixelY = event.clientY;
      const distance = Math.sqrt(
        (pixelX - centerX) ** 2 + (pixelY - centerY) ** 2
      );
      if (distance > radius) {
        const angle = Math.atan2(pixelY - centerY, pixelX - centerX);
        pixelX = centerX + Math.cos(angle) * radius;
        pixelY = centerY + Math.sin(angle) * radius;
      }

      // set the location of the dot in pixels
      const relativeX = pixelX - rect.left;
      const relativeY = pixelY - rect.top;

      const draggedDot = this.dots.find(dot => dot.element === this.draggedDot);
      draggedDot.element.style.left = `${relativeX}px`;
      draggedDot.element.style.top = `${relativeY}px`;
      draggedDot.position = {
        x: relativeX,
        y: relativeY,
      };
      this.handleColorPositions(this.freeDotPositions());

      this.updateCurrentWorkspace();
    }
  }

  themedColors(colors) {
    // For non-Mica themes, we return the colors as they are
    return [...colors];
  }

  /** The wave slider: saturation with Solid on, Arc's strength off. */
  get sliderValue() {
    return this.currentSolid ? this.solidOpacity : this.currentOpacity;
  }

  onOpacityChange(event) {
    const value = parseFloat(event.target.value);
    if (this.currentSolid) {
      this.solidOpacity = value;
    } else {
      this.currentOpacity = value;
    }
    // If we reached a whole number (e.g., 0.1, 0.2, etc.), send a haptic feedback.
    if (Math.round(value * 10) !== this._lastHapticFeedback) {
      Services.zen.playHapticFeedback();
      this._lastHapticFeedback = Math.round(value * 10);
    }
    this.updateCurrentWorkspace();
  }

  getToolbarModifiedBaseRaw() {
    const opacity = this.#allowTransparencyOnSidebar ? 0.6 : 1;
    return this.isDarkMode ? [23, 23, 26, opacity] : [240, 240, 244, opacity];
  }

  getToolbarModifiedBase() {
    const baseColor = this.getToolbarModifiedBaseRaw();
    return `rgba(${baseColor[0]}, ${baseColor[1]}, ${baseColor[2]}, ${baseColor[3]})`;
  }

  get isMica() {
    return window.matchMedia("(-moz-windows-mica)").matches;
  }

  get canBeTransparent() {
    return (
      this.isMica ||
      window.matchMedia(
        '(-moz-platform: macos) or ((-moz-platform: linux) and -moz-pref("zen.widget.linux.transparency"))'
      ).matches
    );
  }

  // Position of the intensity slider inside its allowed range, 0 to 1.
  get layerIntensity() {
    const range = lazy.MAX_OPACITY - lazy.MIN_OPACITY;
    if (!range) {
      return 1;
    }
    const intensity = Math.min(
      1,
      Math.max(0, (this.currentOpacity - lazy.MIN_OPACITY) / range)
    );
    return intensity;
  }

  // Alpha of the colour layer over the underlay.
  get layerAlpha() {
    // The browser, Arc: the colour is painted as it is (arcColor makes it
    // Arc-like); how much of the desktop shows through is windowAlpha, and
    // with Solid nothing does.
    return 1;
  }

  get translucentLayerAlpha() {
    return (
      kMinTranslucentLayerAlpha +
      (kMaxLayerAlpha - kMinTranslucentLayerAlpha) * this.layerIntensity ** 2
    );
  }

  // Alpha used for the colour layer where the window itself shows through.
  get windowAlpha() {
    // The browser, Arc: from mostly see-through to strong.
    if (!this.currentSolid) {
      return kArcMinWindowAlpha + (kArcMaxWindowAlpha - kArcMinWindowAlpha) * this.layerIntensity;
    }
    return (
      kMinWindowAlpha +
      (kMaxWindowAlpha - kMinWindowAlpha) * this.layerIntensity ** 2
    );
  }

  get underlay() {
    return this.isDarkMode ? [19, 19, 19] : [255, 255, 255];
  }

  // Composites an [r, g, b] colour over the underlay at the current layer
  // alpha, which is the colour that ends up painted.
  compositeOverUnderlay(rgb, alpha = this.layerAlpha) {
    const underlay = this.underlay;
    return rgb.map((channel, i) =>
      Math.round(channel * alpha + underlay[i] * (1 - alpha))
    );
  }

  #compositeExact(rgb, alpha) {
    const underlay = this.underlay;
    return rgb.map((channel, i) => channel * alpha + underlay[i] * (1 - alpha));
  }

  mixInLinear(rgb1, rgb2, t) {
    return rgb1.map((v, i) =>
      linearToSrgb(
        srgbToLinear(v) + (srgbToLinear(rgb2[i]) - srgbToLinear(v)) * t
      )
    );
  }

  mixBase(rgb1, rgb2, t, via = null) {
    const lab1 = rgbToOklab(rgb1);
    const lab2 = rgbToOklab(rgb2);
    const plain = lab1.map((v, i) => v + (lab2[i] - v) * t);
    const [c1, c2] = [
      Math.hypot(lab1[1], lab1[2]),
      Math.hypot(lab2[1], lab2[2]),
    ];
    const [h1, h2] = [
      Math.atan2(lab1[2], lab1[1]),
      Math.atan2(lab2[2], lab2[1]),
    ];
    const wrap = angle => {
      while (angle > Math.PI) {
        angle -= 2 * Math.PI;
      }
      while (angle < -Math.PI) {
        angle += 2 * Math.PI;
      }
      return angle;
    };
    let dh = wrap(h2 - h1);
    const labVia = via && rgbToOklab(via);
    if (labVia && Math.hypot(labVia[1], labVia[2]) > 1e-4) {
      const toVia = wrap(Math.atan2(labVia[2], labVia[1]) - h1);
      const onShortArc =
        dh >= 0 ? toVia >= 0 && toVia <= dh : toVia <= 0 && toVia >= dh;
      if (!onShortArc) {
        dh -= Math.sign(dh || 1) * 2 * Math.PI;
      }
    }
    // Ease the hue so the gradient lingers near both end hues and crosses the
    // ones in between more quickly, keeping them a tint rather than a band.
    const smooth = t * t * (3 - 2 * t);
    const eased = t + (smooth - t) * kGradientHueEase;
    // A colour with no chroma has no hue of its own, so follow the other one.
    const hue = c1 < 1e-4 ? h2 : c2 < 1e-4 ? h1 : h1 + dh * eased;
    const chroma = c1 + (c2 - c1) * t;
    const vivid = [plain[0], chroma * Math.cos(hue), chroma * Math.sin(hue)];
    return oklabToRgb(
      plain.map((v, i) => v + (vivid[i] - v) * kGradientChroma)
    );
  }

  #colorToRGB(color) {
    let rgb;
    if (typeof color.c !== "string") {
      // 3.09 recording: the black-and-white colours are painted
      // exactly as picked, so true black (and true white) can be reached in
      // Light and Dark too; the text then follows the colour (see
      // shouldBeDarkMode).
      rgb = color.type === EXPLICIT_BLACKWHITE_TYPE ? color.c : this.fitToScheme(color.c);
    } else {
      const rgba = InspectorUtils.colorToRGBA(color.c, document);
      rgb = this.fitToScheme(rgba ? [rgba.r, rgba.g, rgba.b] : [0, 0, 0]);
    }
    if (!Array.isArray(rgb)) {
      return rgb;
    }
    // Solid paints the colour itself, as saturated as the slider
    // says; otherwise Arc's see-through colour.
    return this.currentSolid ? this.saturate(rgb, this.solidSaturation) : this.arcColor(rgb);
  }

  /** The browser, Solid: the slider's place in its range, 0 (grey) to 1. */
  get solidSaturation() {
    const range = lazy.MAX_OPACITY - lazy.MIN_OPACITY;
    return range ? Math.min(1, Math.max(0, (this.solidOpacity - lazy.MIN_OPACITY) / range)) : 1;
  }

  /** The colour with its chroma scaled (0 = its grey, 1 = as picked). */
  saturate(rgb, amount) {
    const [L, a, b] = rgbToOklab(rgb.slice(0, 3));
    return oklabToRgb([L, a * amount, b * amount]).map(v => Math.round(Math.min(255, Math.max(0, v))));
  }

  /** Light or Dark chosen in the picker (Auto lets the colour decide, as Arc). */
  // Light, Dark, and (24 Nov, 5.36 recording) Auto too: Auto follows the
  // Mac's light or dark mode (isDarkMode), so with the Mac in Dark mode the
  // bars are dark whatever colour the space has. Before, on Auto the
  // colour decided, and a light colour kept the bars light in Dark mode.
  get schemeChosen() {
    return true;
  }

  /**
   * a picked colour is shown light in Light mode and deep in
   * Dark mode (Auto follows the Mac). Before, the darker spots of the picker
   * turned the window dark in Light mode and the brighter ones light in
   * Dark mode. The hue stays; only how light it is changes.
   */
  fitToScheme(rgb) {
    // Light and Dark (and Auto, following the Mac) make the colour light or
    // deep.
    if (!Array.isArray(rgb) || rgb.length < 3 || !this.schemeChosen) {
      return rgb;
    }
    let [h, sat, l] = this.rgbToHsl(rgb[0], rgb[1], rgb[2]);
    h = (((h || 0) % 360) + 360) % 360;
    const dark = this.isDarkMode;
    const tooFar = c => {
      const lum = this.luminance(c);
      return dark ? lum > 0.05 : lum < 0.32;
    };
    if (!tooFar(rgb)) {
      return rgb;
    }
    l = dark ? Math.min(l, 0.42) : Math.max(l, 0.62);
    let out = this.hslToRgb(h / 360, sat, l);
    for (let i = 0; i < 20 && tooFar(out); i++) {
      l = dark ? Math.max(0, l - 0.03) : Math.min(1, l + 0.03);
      out = this.hslToRgb(h / 360, sat, l);
    }
    return out;
  }

  /**
   * The browser, Arc colour style: the colour Arc paints for a picked colour.
   * Measured from Arc with the same pick side by side: the hue stays exactly,
   * the colour is half as strong and a little lighter (OKLCH lightness +0.07,
   * chroma x0.5 with the intensity slider on the left). The slider takes it
   * up to the full colour on the right.
   */
  arcColor(rgb) {
    const range = lazy.MAX_OPACITY - lazy.MIN_OPACITY;
    const intensity = range
      ? Math.min(1, Math.max(0, (this.currentOpacity - lazy.MIN_OPACITY) / range))
      : 0;
    const [L, a, b] = rgbToOklab(rgb.slice(0, 3));
    const chroma = 0.5 + 0.5 * intensity;
    const lift = 0.07 * (1 - intensity);
    return oklabToRgb([Math.min(0.97, L + lift), a * chroma, b * chroma]).map(
      Math.round
    );
  }

  /** The picker dot's colour, as it will look (see fitToScheme). */
  dotColor([r, g, b]) {
    const [fr, fg, fb] = this.fitToScheme([r, g, b]);
    return `rgb(${fr}, ${fg}, ${fb})`;
  }

  #isTranslucent(forToolbar = false) {
    // The browser, Arc: the whole window, sidebar included, is see-through
    // (the desktop shows through, blurred) unless Solid is on.
    if (this.currentSolid) {
      return false;
    }
    return this.canBeTransparent || (forToolbar && this.#allowTransparencyOnSidebar);
  }

  #paint(rgb, forToolbar = false) {
    return this.#compositeExact(rgb, this.#paintAlpha(forToolbar));
  }

  #paintAlpha(forToolbar = false) {
    return this.#isTranslucent(forToolbar)
      ? this.translucentLayerAlpha
      : this.layerAlpha;
  }

  #colorStop(rgb, forToolbar = false, alphaScale = 1) {
    const [r, g, b] = this.compositeOverUnderlay(
      rgb,
      this.#paintAlpha(forToolbar)
    );
    if (this.#isTranslucent(forToolbar)) {
      const alpha = this.windowAlpha * alphaScale;
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    return alphaScale === 1
      ? `rgb(${r}, ${g}, ${b})`
      : `rgba(${r}, ${g}, ${b}, ${alphaScale})`;
  }

  #baseMixAt(u, v) {
    const tan = 1 / kOverlayReferenceAspect;
    const dx = Math.min(1, 1 / tan);
    const dy = Math.min(1, tan);
    const ax = 0.5 - dx / 2;
    const ay = 0.5 - dy / 2;
    const t = Math.min(
      1,
      Math.max(0, ((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy))
    );
    return Math.min(
      1,
      Math.max(
        0,
        (t - kBaseGradientStart) / (kBaseGradientEnd - kBaseGradientStart)
      )
    );
  }

  #overlayLayers(rgbs, forToolbar = false) {
    const layers = [];
    const width = `round(up, var(--zen-gradient-width) / ${kOverlayStrips}, 1px)`;
    for (let i = 0; i < kOverlayStrips; i++) {
      const u = (i + 0.5) / kOverlayStrips;
      const stops = [`transparent ${kOverlayStart * 100}%`];
      for (let j = 1; j < kGradientStops; j++) {
        const t = j / (kGradientStops - 1);
        const v = kOverlayStart + t * (kOverlayEnd - kOverlayStart);
        const base = this.mixBase(
          rgbs[0],
          rgbs[1],
          this.#baseMixAt(u, v),
          rgbs[2]
        );
        const [color, alpha] = this.#solveOverlayStop(
          base,
          rgbs[2],
          t,
          forToolbar
        );
        stops.push(
          `${this.#paintedStop(color, alpha, forToolbar)} ${(v * 100).toFixed(1)}%`
        );
      }
      layers.push(
        `linear-gradient(${kOverlayAngle}deg, ${stops.join(", ")}) calc(${i} * ${width}) 0 / ${width} 100% no-repeat`
      );
    }
    return layers;
  }

  #solveOverlayStop(base, overlay, t, forToolbar = false) {
    const under = this.#paint(base, forToolbar);
    const target = this.#paint(
      this.mixInLinear(base, overlay, t * kOverlayMaxAlpha),
      forToolbar
    );
    let alpha = t * kOverlayMaxAlpha;
    for (let channel = 0; channel < 3; channel++) {
      const u = under[channel];
      const v = target[channel];
      if (v < u && u > 0) {
        alpha = Math.max(alpha, (u - v) / u);
      } else if (v > u && u < 255) {
        alpha = Math.max(alpha, (v - u) / (255 - u));
      }
    }
    alpha = Math.min(1, alpha);
    const color = target.map((v, channel) =>
      Math.min(255, Math.max(0, (v - under[channel] * (1 - alpha)) / alpha))
    );
    return [color, alpha];
  }

  #paintedStop(rgb, alpha, forToolbar) {
    const [r, g, b] = rgb.map(v => v.toFixed(2));
    const value = this.#isTranslucent(forToolbar)
      ? this.windowAlpha * alpha
      : alpha;
    return `rgba(${r}, ${g}, ${b}, ${value.toFixed(4)})`;
  }

  #getSingleRGBColor(color, forToolbar = false) {
    return this.#colorStop(this.#colorToRGB(color), forToolbar);
  }

  luminance([r, g, b]) {
    // These magic numbers are extracted from the wikipedia article on relative luminance
    // https://en.wikipedia.org/wiki/Relative_luminance
    var a = [r, g, b].map(v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
  }

  contrastRatio(rgb1, rgb2) {
    const lum1 = this.luminance(rgb1);
    const lum2 = this.luminance(rgb2);
    const brightest = Math.max(lum1, lum2);
    const darkest = Math.min(lum1, lum2);
    return (brightest + 0.05) / (darkest + 0.05);
  }

  blendColors(rgb1, rgb2, percentage) {
    const p = percentage / 100;
    return [
      Math.round(rgb1[0] * p + rgb2[0] * (1 - p)),
      Math.round(rgb1[1] * p + rgb2[1] * (1 - p)),
      Math.round(rgb1[2] * p + rgb2[2] * (1 - p)),
    ];
  }

  getGradient(colors, forToolbar = false) {
    const themedColors = this.themedColors(colors);
    this.useAlgo = themedColors[0]?.algorithm ?? "";
    this.#currentLightness = themedColors[0]?.lightness ?? 50;

    if (themedColors.length === 0) {
      const getBrowserBg = () => {
        if (this.canBeTransparent) {
          if (this.isDarkMode) {
            return "rgba(0, 0, 0, 0.4)";
          }
          // On macOS (vibrancy) and Windows (Mica) a transparent light background
          // sits over a compositor material that keeps UI text readable. Linux has no
          // such material when zen.widget.linux.transparency is enabled, so a fully
          // transparent light theme leaves dark UI text unreadable (gh-15334).
          return AppConstants.platform === "linux"
            ? "rgba(255, 255, 255, 0.4)"
            : "transparent";
        }
        return this.isDarkMode ? "#131313" : "#e9e9e9";
      };
      return forToolbar ? this.getToolbarModifiedBase() : getBrowserBg();
    } else if (themedColors.length === 1) {
      return this.#getSingleRGBColor(themedColors[0], forToolbar);
    }
    const ordered = [...themedColors].sort(
      (a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0)
    );
    const rgbs = ordered.map(color => this.#colorToRGB(color));
    const baseStops = [];
    for (let i = 0; i < kGradientStops; i++) {
      const position = i / (kGradientStops - 1);
      const color = this.#colorStop(
        this.mixBase(
          rgbs[0],
          rgbs[1],
          Math.min(
            1,
            Math.max(
              0,
              (position - kBaseGradientStart) /
                (kBaseGradientEnd - kBaseGradientStart)
            )
          ),
          rgbs[2]
        ),
        forToolbar
      );
      baseStops.push(
        `${color} calc(var(--zen-gradient-base-start) + ${position} * var(--zen-gradient-base-span))`
      );
    }
    const layers = [
      `linear-gradient(var(--zen-gradient-base-angle), ${baseStops.join(", ")}) 0 0 / 100% 100% no-repeat`,
    ];
    if (rgbs.length > 2) {
      layers.unshift(...this.#overlayLayers(rgbs, forToolbar));
    }
    return layers.join(", ");
  }

  shouldBeDarkMode(accentColor) {
    // The browser, Arc: Light and Dark in the picker decide, and Auto follows
    // the Mac (the colours are fitted to them, see fitToScheme).
    // A black, white or grey window (the black-and-white colours are painted
    // as picked) gets the text that reads on it, whatever the scheme.
    const grey =
      Array.isArray(accentColor) &&
      Math.max(...accentColor.slice(0, 3)) - Math.min(...accentColor.slice(0, 3)) <= 3;
    if (this.schemeChosen && !grey) {
      return this.isDarkMode;
    }
    if (this.currentSolid && Array.isArray(accentColor)) {
      return this.shouldBeDarkModeFromColor(this.saturate(accentColor, this.solidSaturation));
    }
    return this.shouldBeDarkModeFromColor(accentColor);
  }

  // Zen's original choice: light or dark text from the colour itself.
  shouldBeDarkModeFromColor(accentColor) {
    if (Services.prefs.getBoolPref("zen.theme.use-system-colors")) {
      return this.isDarkMode;
    }

    // judge the colour as it is seen. In a see-through window the
    // colour sits over the dark or light window behind it, so a bright pick
    // can still look dark (it used to get black text).
    const bg = this.compositeOverUnderlay(accentColor);
    const titles = this.titleColors(accentColor);
    const bias = this.canBeTransparent ? parseFloat(this.darkModeBias) || 0 : 0;
    const darkText = this.blendColors(titles.dark, bg, kTextOpacity * 100);
    const lightText = this.blendColors(
      titles.light,
      bg,
      (kTextOpacity - bias) * 100
    );

    const darkContrast = this.contrastRatio(bg, darkText);
    const lightContrast = this.contrastRatio(bg, lightText);

    return darkContrast > lightContrast;
  }

  static getTheme(
    colors = [],
    opacity = 0.5,
    texture = 0,
    textureType = kDefaultTexture,
    solid = false,
    solidOpacity = undefined
  ) {
    const theme = {
      type: "gradient",
      gradientColors: colors ? colors.filter(color => color) : [], // remove undefined
      opacity,
      texture,
      textureType,
    };
    // the picker's Solid switch, and its saturation slider.
    if (solid) {
      theme.solid = true;
    }
    if (solidOpacity !== undefined) {
      theme.solidOpacity = solidOpacity;
    }
    return theme;
  }

  updateNoise(texture, textureType = kDefaultTexture) {
    if (
      texture === this.#lastNoiseTexture &&
      textureType === this.#lastNoiseTextureType
    ) {
      return;
    }
    this.#lastNoiseTexture = texture;
    this.#lastNoiseTextureType = textureType;
    for (const element of [
      lazy.browserBackgroundElement,
      lazy.toolbarBackgroundElement,
    ]) {
      this.setGrainLayer(element, texture, textureType);
    }
  }

  setGrainLayer(
    element,
    texture,
    textureType = kDefaultTexture,
    { old = false } = {}
  ) {
    const suffix = old ? "-old" : "";
    element.setAttribute(`zen-grain-texture${suffix}`, textureType);
    element.style.setProperty(
      `--zen-grainy-background-opacity${suffix}`,
      texture
    );
    const strength = slot =>
      parseFloat(
        element.style.getPropertyValue(`--zen-grainy-background-opacity${slot}`)
      ) || 0;
    element.setAttribute(
      "zen-show-grainy-background",
      strength("") > 0 || strength("-old") > 0 ? "true" : "false"
    );
  }

  keepGrainAsOld(element) {
    this.setGrainLayer(
      element,
      parseFloat(
        element.style.getPropertyValue("--zen-grainy-background-opacity")
      ) || 0,
      element.getAttribute("zen-grain-texture") ?? kDefaultTexture,
      { old: true }
    );
  }

  hexToRgb(hex) {
    if (hex.startsWith("#")) {
      hex = hex.substring(1);
    }
    if (hex.length === 3) {
      hex = hex
        .split("")
        .map(char => char + char)
        .join("");
    }
    return [
      parseInt(hex.substring(0, 2), 16),
      parseInt(hex.substring(2, 4), 16),
      parseInt(hex.substring(4, 6), 16),
    ];
  }

  getAccentColorForUI(accentColor, isDarkMode) {
    let [r, g, b] = accentColor;
    if (isDarkMode) {
      return `rgb(${r}, ${g}, ${b})`;
    }
    // gh-15142: Special case for grayscale colors
    if (r == g && g == b) {
      return `rgb(${r}, ${g}, ${b})`;
    }
    const [h, s, l] = this.rgbToHsl(...accentColor);
    const saturation = Math.min(1, s + 0.3);
    const targetLightness = this.isDarkMode ? 0.62 : 0.42;
    const lightness = l * 0.4 + targetLightness * 0.6;
    [r, g, b] = this.hslToRgb(h / 360, saturation, lightness);
    return `rgb(${r}, ${g}, ${b})`;
  }

  titleColors(accentColor) {
    return {
      light: this.blendColors(accentColor, [0, 0, 0], kTextTint * 100),
      dark: this.blendColors(accentColor, [255, 255, 255], kTextTint * 100),
    };
  }

  // The toolbar text colour as a style map, for the window, space elements
  // and library previews alike.
  toolbarTextStyles(accentColor, isDarkMode) {
    const titles = this.titleColors(accentColor);
    const [r, g, b] = isDarkMode ? titles.dark : titles.light;
    return { "--toolbox-textcolor": `rgba(${r}, ${g}, ${b}, ${kTextOpacity})` };
  }

  getMostDominantColor(allColors) {
    const color = this.getPrimaryColor(allColors);
    if (typeof color === "string") {
      // We found a custom color, we should rather return the native accent color
      return this.getNativeAccentColor();
    }
    return color;
  }

  /**
   * the Chrome-style part of the colour panel (Brave's "Theme and
   * colors"): Light / Dark / Device, the presets and your own colour for the
   * space being edited, Ultra dark, and the switch to the glass style.
   */
  #initCoreChromePicker() {
    const doc = document;
    const root = doc.getElementById("core-chrome-picker");
    if (!root) {
      return;
    }
    const grid = doc.getElementById("core-chrome-grid");
    const customRow = doc.getElementById("core-chrome-custom");
    const hue = doc.getElementById("core-chrome-hue");
    const closeCustom = doc.getElementById("core-chrome-custom-close");
    // A hue on the slider becomes a vivid mid-tone colour, like Brave's.
    const hueToHex = deg => {
      const css = coreOklchToCss(0.58, 0.15, deg);
      return toHex(css.match(/\d+/g).map(Number));
    };
    const ultra = doc.getElementById("core-chrome-ultra");
    const glass = doc.getElementById("core-chrome-glass");
    const toHex = rgb => "#" + rgb.map(v => v.toString(16).padStart(2, "0")).join("");
    const space = () => this.workspaceBeingEdited ?? gZenWorkspaces.getActiveWorkspace();
    const currentSeed = () => {
      const seed = this.coreChromeSeed(space()?.theme);
      return seed ? toHex(seed) : null;
    };
    const presetOf = hex => kCoreChromePresets.find(p => p.seed?.toLowerCase() == hex?.toLowerCase());

    // Each swatch is drawn like Brave's: the colour's light frame tone above
    // and its strong tone below, split on the diagonal.
    const swatches = [];
    for (const preset of kCoreChromePresets) {
      const button = doc.createElementNS("http://www.w3.org/1999/xhtml", "button");
      button.className = "dk-cp-swatch";
      button.setAttribute("role", "radio");
      button.setAttribute("aria-label", preset.id);
      button.dataset.preset = preset.id;
      button.addEventListener("click", () => {
        customRow.hidden = true;
        apply(preset.seed ?? "neutral");
      });
      grid.append(button);
      swatches.push([preset, button]);
    }
    const custom = doc.createElementNS("http://www.w3.org/1999/xhtml", "button");
    custom.className = "dk-cp-swatch dk-cp-swatch-custom";
    custom.setAttribute("role", "radio");
    custom.setAttribute("aria-label", "Your own colour");
    custom.addEventListener("click", () => {
      customRow.hidden = !customRow.hidden;
      if (!customRow.hidden) {
        const theme = space()?.theme;
        const seed = this.coreChromeSeed(theme);
        if (theme?.chromeExact && seed) {
          // An exact colour stays as it is; the card opens on "Any colour".
          setMode("any");
          showAny(toHex(seed));
        } else {
          setMode("hue");
          hue.value = Math.round(seed ? coreRgbToOklch(seed)[2] : 255);
          apply(hueToHex(Number(hue.value)));
        }
      }
    });
    grid.append(custom);

    const paint = () => {
      const dark = this.isDarkMode;
      for (const [preset, button] of swatches) {
        const seed = preset.seed ? [1, 3, 5].map(i => parseInt(preset.seed.slice(i, i + 2), 16)) : null;
        const light = coreChromePalette(seed, "light");
        const deep = coreChromePalette(seed, "dark");
        button.style.setProperty("--dk-sw-a", dark ? deep.toolbar : light.frame);
        button.style.setProperty("--dk-sw-b", preset.seed ? light.accent : dark ? deep.textSoft : light.textSoft);
      }
    };
    const sync = () => {
      const hex = currentSeed();
      const preset = hex ? presetOf(hex) : kCoreChromePresets[0];
      for (const [p, button] of swatches) {
        const on = p === preset;
        button.toggleAttribute("selected", on);
        button.setAttribute("aria-checked", on);
      }
      custom.toggleAttribute("selected", !preset);
      custom.setAttribute("aria-checked", !preset);
      custom.style.setProperty("--dk-sw-own", !preset && hex ? hex : "transparent");
      hue.style.setProperty("--dk-sw-own", hex ?? "#5a6a82");
      const scheme = { 0: "dark", 1: "light" }[this.windowSchemeType] ?? "device";
      for (const button of root.querySelectorAll(".dk-cp-seg-btn")) {
        button.toggleAttribute("selected", button.dataset.scheme == scheme);
      }
      ultra.checked = Services.prefs.getBoolPref(kCoreUltraDarkPref, false);
      ultra.disabled = !this.isDarkMode;
      glass.checked = !this.coreChromeMode;
      root.toggleAttribute("glass", glass.checked);
      this.panel?.toggleAttribute("core-chrome", !glass.checked);
      paint();
    };

    let saveTimer = 0;
    const apply = (seed, { save = true, exact = false } = {}) => {
      const workspace = space();
      if (!workspace) {
        return;
      }
      workspace.theme = { ...(workspace.theme ?? nsZenThemePicker.getTheme([])), chromeSeed: seed, chromeExact: !!exact };
      this.onWorkspaceChange(workspace);
      clearTimeout(saveTimer);
      if (save) {
        saveTimer = setTimeout(() => gZenWorkspaces.saveWorkspace(workspace), 250);
      }
      this.#colorPicked(workspace);
      sync();
    };
    this.#applyChromeSeed = apply;

    for (const button of root.querySelectorAll(".dk-cp-seg-btn")) {
      button.addEventListener("click", () => {
        const value = { dark: 0, light: 1, device: 2 }[button.dataset.scheme];
        Services.prefs.setIntPref("zen.view.window.scheme", value);
      });
    }
    hue.addEventListener("input", () => apply(hueToHex(Number(hue.value))));

    // "Any colour": a square for lightness and strength, a hue bar, the
    // colour's code and the eyedropper; the colour is applied exactly.
    const pad = doc.getElementById("core-chrome-pad");
    const huebar = doc.getElementById("core-chrome-huebar");
    const hexField = doc.getElementById("core-chrome-hex");
    const chip = doc.getElementById("core-chrome-chip");
    const eyedrop = doc.getElementById("core-chrome-eyedrop");
    const hexToHsv = hex => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
      const max = Math.max(r, g, b);
      const d = max - Math.min(r, g, b);
      let h = 0;
      if (d) {
        h = max == r ? ((g - b) / d) % 6 : max == g ? (b - r) / d + 2 : (r - g) / d + 4;
        h = (h * 60 + 360) % 360;
      }
      return { h, s: max ? d / max : 0, v: max };
    };
    const hsvToHex = ({ h, s, v }) => {
      const f = n => {
        const k = (n + h / 60) % 6;
        return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
      };
      return toHex([f(5), f(3), f(1)]);
    };
    let hsv = { h: 220, s: 0.4, v: 0.3 };
    const paintAny = () => {
      const color = hsvToHex(hsv);
      pad.style.setProperty("--hue", Math.round(hsv.h));
      pad.firstChild.style.left = `${hsv.s * 100}%`;
      pad.firstChild.style.top = `${(1 - hsv.v) * 100}%`;
      huebar.firstChild.style.left = `${(hsv.h / 360) * 100}%`;
      chip.style.background = color;
      if (doc.activeElement !== hexField) {
        hexField.value = color.toUpperCase();
      }
      return color;
    };
    const showAny = hex => {
      hsv = hexToHsv(hex);
      paintAny();
    };
    const applyAny = () => apply(paintAny(), { exact: true });
    const drag = (target, move) => {
      target.addEventListener("pointerdown", e => {
        e.preventDefault();
        target.setPointerCapture(e.pointerId);
        move(e);
        const onMove = ev => move(ev);
        const onUp = () => {
          target.removeEventListener("pointermove", onMove);
          target.removeEventListener("pointerup", onUp);
        };
        target.addEventListener("pointermove", onMove);
        target.addEventListener("pointerup", onUp);
      });
    };
    const clamp01 = x => Math.max(0, Math.min(1, x));
    drag(pad, e => {
      const r = pad.getBoundingClientRect();
      hsv = { ...hsv, s: clamp01((e.clientX - r.left) / r.width), v: 1 - clamp01((e.clientY - r.top) / r.height) };
      applyAny();
    });
    drag(huebar, e => {
      const r = huebar.getBoundingClientRect();
      hsv = { ...hsv, h: clamp01((e.clientX - r.left) / r.width) * 359.9 };
      applyAny();
    });
    hexField.addEventListener("change", () => {
      let value = hexField.value.trim();
      if (!value.startsWith("#")) {
        value = "#" + value;
      }
      if (/^#[0-9a-f]{6}$/i.test(value)) {
        showAny(value.toLowerCase());
        apply(value.toLowerCase(), { exact: true });
      } else {
        paintAny();
      }
    });
    eyedrop.addEventListener("click", () => {
      try {
        const dock = Cc["@mozilla.org/widget/macdocksupport;1"].getService(Ci.nsIMacDockSupport);
        dock.sampleScreenColor({
          onSampled: picked => {
            if (/^#[0-9a-f]{6}$/i.test(picked || "")) {
              showAny(picked.toLowerCase());
              apply(picked.toLowerCase(), { exact: true });
            }
          },
        });
      } catch (e) {
        console.error("eyedropper", e);
      }
    });
    const setMode = mode => {
      customRow.setAttribute("mode", mode);
      for (const b of customRow.querySelectorAll(".dk-cp-mode")) {
        b.toggleAttribute("selected", b.dataset.mode == mode);
      }
    };
    for (const b of customRow.querySelectorAll(".dk-cp-mode")) {
      b.addEventListener("click", () => {
        setMode(b.dataset.mode);
        const seed = this.coreChromeSeed(space()?.theme);
        const hex = seed ? toHex(seed) : "#2b3240";
        if (b.dataset.mode == "any") {
          // The colour in use becomes exact, ready to adjust.
          showAny(hex);
          apply(hex, { exact: true });
        } else {
          hue.value = Math.round(seed ? coreRgbToOklch(seed)[2] : 255);
          apply(hueToHex(Number(hue.value)));
        }
      });
    }
    setMode("hue");
    closeCustom.addEventListener("click", () => {
      customRow.hidden = true;
    });
    ultra.addEventListener("change", () => Services.prefs.setBoolPref(kCoreUltraDarkPref, ultra.checked));
    glass.addEventListener("change", () => this.setGlass(glass.checked));

    this.panel?.addEventListener("popupshowing", event => {
      if (event.target == this.panel) {
        customRow.hidden = true;
        sync();
      }
    });
    const prefs = ["zen.view.window.scheme", kCoreStylePref, kCoreUltraDarkPref];
    const soon = () => setTimeout(sync, 0);
    for (const pref of prefs) {
      Services.prefs.addObserver(pref, soon);
    }
    window.addEventListener(
      "unload",
      () => {
        for (const pref of prefs) {
          Services.prefs.removeObserver(pref, soon);
        }
      },
      { once: true }
    );
    sync();
  }

  /** Chrome-style colours are on (glass is the other style). */
  get coreChromeMode() {
    return (
      Services.prefs.getStringPref(kCoreStylePref, "chrome") == "chrome" &&
      !PrivateBrowsingUtils.isWindowPrivate(window)
    );
  }

  /** The space's seed colour, [r,g,b], or null for the neutral grey. */
  coreChromeSeed(theme) {
    const seed = theme?.chromeSeed;
    if (seed == "neutral") {
      return null;
    }
    if (typeof seed == "string" && /^#[0-9a-f]{6}$/i.test(seed)) {
      return [1, 3, 5].map(i => parseInt(seed.slice(i, i + 2), 16));
    }
    // Nothing picked in the Chrome-style panel: the default bluish grey
    // (2 Dec 2026: taking the old glass colour gave a brownish default).
    return null;
  }

  /** The Chrome-style tones for a space's theme, or null in glass style. */
  corePaletteFor(theme) {
    if (!this.coreChromeMode) {
      return null;
    }
    return this.#windowPalette(theme);
  }

  /** The window's tones, solid or glass: the space's colour, or a plain grey. */
  #windowPalette(theme) {
    const color = this.coreThemeColor(theme);
    const seed = color ? nsZenThemePicker.hexToRgb(color) : null;
    // "Any colour": applied exactly as picked, light or dark by itself.
    if (seed && theme.chromeExact) {
      return coreExactPalette(seed);
    }
    return this.#calmPalette(seed, this.isDarkMode);
  }

  #calmPalette(seed, dark) {
    return coreChromePalette(
      seed,
      dark ? "dark" : "light",
      dark && Services.prefs.getBoolPref(kCoreUltraDarkPref, false)
    );
  }

  /** For CorePaint: the bar in a colour, that very one or its calm shades ("" is the plain grey). */
  coreTones(color, exact, dark) {
    if (color && exact) {
      return { frame: color };
    }
    const palette = this.#calmPalette(color ? nsZenThemePicker.hexToRgb(color) : null, dark);
    const hex = tone => "#" + palette[tone].match(/\d+/g).map(v => Number(v).toString(16).padStart(2, "0")).join("");
    return { frame: hex("frame"), toolbar: hex("toolbar"), omnibox: hex("omnibox") };
  }

  // The space colour the Master colour last took.
  #lastSpaceColor = null;

  /**
   * The colour of the space the front window shows is the Master colour, and
   * so the colour of everything (26 Dec 2026), unless Settings > Appearance
   * keeps the window apart. A plain, white, black or grey one has none to give.
   */
  coreSyncMaster(theme, docElement, win, palette) {
    try {
      if (PrivateBrowsingUtils.isWindowPrivate(win)) {
        return;
      }
      const own = this.coreThemeColor(theme);
      const color = hasHue(own) ? own : "";
      // What the top bar draws the space with.
      docElement.style.setProperty("--ba-space-color", skinAccent()?.css ?? strongOf(color || masterNow()));
      // The tab you are on and the space's picture, told apart from the bar.
      const strong = strongOnBar((PLACES.window.follows() && color) || masterNow(), palette?.frame.match(/\d+/g).map(Number));
      docElement.style.setProperty("--core-bar-strong", skinAccent() ? "var(--core-strong)" : strong);
      docElement.style.setProperty("--core-bar-ink", skinAccent() ? "var(--core-strong-ink)" : strongInk(strong));
      // Only a new colour counts: this also runs when the Master colour is
      // picked in Settings, before the space has taken it.
      if (color == this.#lastSpaceColor || win != Services.wm.getMostRecentWindow("navigator:browser")) {
        return;
      }
      this.#lastSpaceColor = color;
      if (color && PLACES.window.follows()) {
        Services.prefs.setStringPref(MASTER_PREF, color);
      }
    } catch (e) {
      console.error("Master colour", e);
    }
  }

  /**
   * The theme's own colour as #rrggbb, or "" when it is plain: Chrome style,
   * the colour picked in the panel; glass style, the space's glass colour.
   */
  coreThemeColor(theme) {
    const toHex = rgb => "#" + rgb.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
    if (this.coreChromeMode) {
      const seed = this.coreChromeSeed(theme);
      return seed ? toHex(seed) : "";
    }
    const colors = theme?.gradientColors ?? [];
    const color = colors.length ? this.getPrimaryColor(colors) : null;
    if (Array.isArray(color)) {
      return toHex(color.slice(0, 3));
    }
    // A colour typed in the glass picker is kept as text ("#3e5f9a").
    const typed = typeof color == "string" ? color.match(/#[0-9a-f]{6}/i)?.[0] : null;
    return typed ? typed.toLowerCase() : "";
  }

  /** Writes (or clears) the Chrome-style tones on a window's root. */
  coreApplyPalette(docElement, palette) {
    const VARS = {
      frame: "--dk-frame",
      frameInactive: "--dk-frame-inactive",
      toolbar: "--dk-toolbar",
      tabHover: "--dk-tab-hover",
      omnibox: "--dk-omnibox",
      omniboxHover: "--dk-omnibox-hover",
      omniboxFocus: "--dk-omnibox-focus",
      panel: "--dk-panel",
      border: "--dk-border",
      text: "--dk-text",
      textSoft: "--dk-text-soft",
      accent: "--dk-accent",
      accentStrong: "--dk-accent-strong",
    };
    for (const [key, name] of Object.entries(VARS)) {
      if (palette) {
        docElement.style.setProperty(name, palette[key]);
      } else {
        docElement.style.removeProperty(name);
      }
    }
    docElement.toggleAttribute("core-chrome-colors", !!palette);
    if (palette) {
      docElement.setAttribute("core-chrome-scheme", palette.dark ? "dark" : "light");
    } else {
      docElement.removeAttribute("core-chrome-scheme");
    }
  }

  get browserBackgroundElement() {
    return lazy.browserBackgroundElement;
  }

  get toolbarBackgroundElement() {
    return lazy.toolbarBackgroundElement;
  }

  onWorkspaceChange(workspace, skipUpdate = false, theme = null) {
    const uuid = workspace.uuid;
    // Use theme from workspace object or passed theme
    let workspaceTheme = theme || workspace.theme;

    /* eslint-disable complexity */
    this.forEachWindowSync(browser => {
      if (!browser.gZenThemePicker?.promiseInitialized) {
        return;
      }

      if (browser.closing) {
        return;
      }

      if (theme === null) {
        browser.gZenThemePicker.invalidateGradientCache(uuid);
      }

      // Only rebuild for the workspace the window shows, or the one its
      // picker is editing without showing it.
      const windowWorkspace = browser.gZenWorkspaces.getActiveWorkspace();
      const appliesToWindow = windowWorkspace.uuid === uuid;
      if (
        !appliesToWindow &&
        browser.gZenThemePicker.editingWorkspaceId !== uuid
      ) {
        return;
      }

      // get the theme from the window
      workspaceTheme = this.fixTheme(
        theme || (appliesToWindow ? windowWorkspace : workspace).theme
      );
      const docElement = browser.document.documentElement;

      if (!skipUpdate) {
        for (const dot of browser.gZenThemePicker.panel.querySelectorAll(
          ".zen-theme-picker-dot"
        )) {
          dot.remove();
        }
      }

      if (theme && appliesToWindow) {
        const workspaceElement = browser.gZenWorkspaces.workspaceElement(
          windowWorkspace.uuid
        );
        if (workspaceElement) {
          workspaceElement.clearThemeStyles();
        }
      }

      if (!skipUpdate && appliesToWindow) {
        let backgroundElement =
          browser.gZenThemePicker.browserBackgroundElement;
        let toolbarElement = browser.gZenThemePicker.toolbarBackgroundElement;
        backgroundElement.style.setProperty(
          "--zen-main-browser-background-old",
          backgroundElement.style.getPropertyValue(
            "--zen-main-browser-background"
          )
        );
        toolbarElement.style.setProperty(
          "--zen-main-browser-background-toolbar-old",
          toolbarElement.style.getPropertyValue(
            "--zen-main-browser-background-toolbar"
          )
        );
        [backgroundElement, toolbarElement].forEach(element => {
          browser.gZenThemePicker.keepGrainAsOld(element);
          element.style.setProperty(
            "--zen-background-opacity",
            browser.gZenThemePicker.previousBackgroundOpacity ?? 1
          );
        });
        if (browser.gZenThemePicker.previousBackgroundResolve) {
          browser.gZenThemePicker.previousBackgroundResolve();
        }
        delete browser.gZenThemePicker.previousBackgroundOpacity;
      }

      browser.gZenThemePicker.resetCustomColorList();

      browser.gZenThemePicker.currentOpacity = workspaceTheme.opacity ?? 0.5;
      // glass style is only see-through now (2 Dec 2026: Solid colour
      // looked the same as Chrome-style colours, so it was removed).
      browser.gZenThemePicker.currentSolid = false;
      browser.gZenThemePicker.solidOpacity = workspaceTheme.solidOpacity ?? lazy.MAX_OPACITY;
      browser.gZenThemePicker.currentTexture = workspaceTheme.texture ?? 0;
      browser.gZenThemePicker.currentTextureType =
        workspaceTheme.textureType ?? kDefaultTexture;

      let dominantColor = this.getMostDominantColor(
        workspaceTheme.gradientColors
      );
      const isDefaultTheme = !dominantColor;
      if (isDefaultTheme) {
        dominantColor = this.#plainColor();
      }

      const opacitySlider = browser.document.getElementById(
        "PanelUI-zen-gradient-generator-opacity"
      );

      {
        let opacity = browser.gZenThemePicker.sliderValue;
        const svg = browser.gZenThemePicker.sliderWavePath;
        /* eslint-disable no-unused-vars */
        const [_, secondStop, thirdStop] = document.querySelectorAll(
          "#PanelUI-zen-gradient-generator-slider-wave-gradient stop"
        );
        // Opacity can only be between lazy.MIN_OPACITY to lazy.MAX_OPACITY. Make opacity relative to that range
        if (opacity < lazy.MIN_OPACITY) {
          opacity = 0;
        } else if (opacity > lazy.MAX_OPACITY) {
          opacity = 1;
        } else {
          opacity =
            (opacity - lazy.MIN_OPACITY) /
            (lazy.MAX_OPACITY - lazy.MIN_OPACITY);
        }
        if (isDefaultTheme) {
          opacity = 1; // If it's the default theme, we want the wave to be
        }
        // Since it's sine waves, we can't just set the offset to the opacity, we need to calculate it
        // The offset is the percentage of the wave that is visible, so we need to multiply
        // the opacity by 100 to get the percentage.
        // Set the offset of the stops
        secondStop.setAttribute("offset", `${opacity * 100}%`);
        thirdStop.setAttribute("offset", `${opacity * 100}%`);
        const interpolatedPath = this.#interpolateWavePath(opacity);
        svg.setAttribute("d", interpolatedPath);
        opacitySlider.style.setProperty(
          "--zen-thumb-height",
          `${40 + opacity * 15}px`
        );
        opacitySlider.style.setProperty(
          "--zen-thumb-width",
          `${10 + opacity * 15}px`
        );
        svg.style.stroke =
          interpolatedPath === this.#linePath
            ? thirdStop.getAttribute("stop-color")
            : "url(#PanelUI-zen-gradient-generator-slider-wave-gradient)";
      }

      for (const button of browser.document.querySelectorAll(
        "#PanelUI-zen-gradient-generator-color-actions button"
      )) {
        // disable if there are no buttons
        button.disabled =
          workspaceTheme.gradientColors.length === 0 ||
          (button.id === "PanelUI-zen-gradient-generator-color-add"
            ? workspaceTheme.gradientColors.length >= nsZenThemePicker.MAX_DOTS
            : false) ||
          (button.id === "PanelUI-zen-gradient-generator-color-toggle-algo"
            ? workspaceTheme.gradientColors.length < 2
            : false);
      }
      const clickToAdd = browser.document.getElementById(
        "PanelUI-zen-gradient-generator-color-click-to-add"
      );
      if (workspaceTheme.gradientColors.length) {
        clickToAdd.setAttribute("hidden", "true");
      } else {
        clickToAdd.removeAttribute("hidden");
      }

      opacitySlider.value = browser.gZenThemePicker.sliderValue;
      browser.gZenThemePicker.syncSolidSwitch?.();
      const textureSelectWrapper = browser.document.getElementById(
        "PanelUI-zen-gradient-generator-texture-wrapper"
      );
      textureSelectWrapper.setAttribute(
        "zen-grain-texture",
        browser.gZenThemePicker.currentTextureType
      );
      const textureWrapperWidth =
        browser.windowUtils.getBoundsWithoutFlushing(
          textureSelectWrapper
        ).width;
      // Dont show when hidden
      if (textureWrapperWidth) {
        // rotate and trasnform relative to the wrapper width depending on the texture value
        let textureValue = this.currentTexture;
        let textureHandler = browser.gZenThemePicker._textureHandler;
        let rotation = textureValue * 360 - 90;
        textureHandler.style.transform = `rotate(${rotation + 90}deg)`;
        // add top and left to center the texture handler in relation with textureWrapperWidth
        // based on the rotation
        /* eslint-disable no-shadow */
        let top =
          Math.sin((rotation * Math.PI) / 180) * (textureWrapperWidth / 2) - 6;
        let left =
          Math.cos((rotation * Math.PI) / 180) * (textureWrapperWidth / 2) - 3;
        textureHandler.style.top = `${textureWrapperWidth / 2 + top}px`;
        textureHandler.style.left = `${textureWrapperWidth / 2 + left}px`;
        // Highlight the 16 buttons based on the texture value
        let buttons = browser.document.querySelectorAll(
          ".zen-theme-picker-texture-dot"
        );
        let i = 4;
        for (const button of buttons) {
          button.classList.toggle("active", i / 16 <= textureValue);
          i++;
          // We start at point 4 because that's the first point that is not in the middle of the texture
          if (i === 16) {
            i = 0;
          }
        }
      }

      // Chrome-style colours paint the window with solid tones
      // built from the space's colour instead of the see-through gradient.
      const chromePalette = browser.gZenThemePicker.corePaletteFor(workspaceTheme);
      const gradient = chromePalette
        ? chromePalette.frame
        : browser.gZenThemePicker.getGradient(workspaceTheme.gradientColors);
      const gradientToolbar = chromePalette
        ? chromePalette.frame
        : browser.gZenThemePicker.getGradient(
            workspaceTheme.gradientColors,
            true
          );
      if (appliesToWindow) {
        browser.gZenThemePicker.updateNoise(
          workspaceTheme.texture,
          workspaceTheme.textureType
        );
      }

      browser.gZenThemePicker.customColorList.innerHTML = "";
      for (const dot of workspaceTheme.gradientColors) {
        if (dot.isCustom) {
          browser.gZenThemePicker.addColorToCustomList(dot.c);
        }
      }

      if (appliesToWindow) {
        browser.gZenThemePicker.toolbarBackgroundElement.style.setProperty(
          "--zen-main-browser-background-toolbar",
          gradientToolbar
        );
        browser.gZenThemePicker.browserBackgroundElement.style.setProperty(
          "--zen-main-browser-background",
          gradient
        );
        const isDarkModeWindow = browser.gZenThemePicker.isDarkMode;
        if (isDefaultTheme) {
          docElement.setAttribute("zen-default-theme", "true");
        } else {
          docElement.removeAttribute("zen-default-theme");
        }
        if (dominantColor) {
          // Should be set to `this.isLegacyVersion` but for some reason it is set to undefined if we open a private window,
          // so instead get the pref value directly.
          browser.gZenThemePicker.isLegacyVersion =
            Services.prefs.getIntPref(
              "zen.theme.gradient-legacy-version",
              1
            ) === 0;

          let isDarkMode = isDarkModeWindow;
          if (!isDefaultTheme && !this.isLegacyVersion) {
            // Check for the primary color
            isDarkMode =
              browser.gZenThemePicker.shouldBeDarkMode(dominantColor);
            docElement.setAttribute("zen-should-be-dark-mode", isDarkMode);
            browser.gZenThemePicker.panel.removeAttribute(
              "invalidate-controls"
            );
          } else {
            docElement.removeAttribute("zen-should-be-dark-mode");
            if (!this.isLegacyVersion) {
              browser.gZenThemePicker.panel.setAttribute(
                "invalidate-controls",
                "true"
              );
            }
          }

          docElement.style.setProperty(
            "--zen-primary-color",
            skinAccent()?.css ?? this.getAccentColorForUI(dominantColor, isDarkMode)
          );
          // the space's own colour (what tints the top bar), for
          // the bar under the tabs (Settings > Tabs > Bar under the tabs).
          docElement.style.setProperty("--ba-space-color", skinAccent()?.css ?? `rgb(${dominantColor.slice(0, 3).join(", ")})`);
          // Solid colour on (the theme picker's switch): the top bar takes
          // Brave's colours from it (core-top-tabs.css).
          docElement.toggleAttribute("ba-space-solid", false);
          for (const [property, value] of Object.entries(
            browser.gZenThemePicker.toolbarTextStyles(dominantColor, isDarkMode)
          )) {
            docElement.style.setProperty(property, value);
          }
          docElement.style.setProperty(
            "--toolbar-color-scheme",
            isDarkMode ? "dark" : "light"
          );
        }
        // Chrome-style colours follow Light / Dark / Device, not the
        // colour's own brightness, and set every tone of the window.
        browser.gZenThemePicker.coreApplyPalette(docElement, chromePalette);
        browser.gZenThemePicker.coreSyncMaster(workspaceTheme, docElement, browser, chromePalette);
        if (chromePalette) {
          docElement.setAttribute("zen-should-be-dark-mode", chromePalette.dark);
          docElement.style.setProperty("--zen-primary-color", skinAccent()?.css ?? chromePalette.accent);
          docElement.style.setProperty("--toolbar-color-scheme", chromePalette.dark ? "dark" : "light");
          docElement.toggleAttribute("ba-space-solid", true);
        }
        paintBar(browser, workspaceTheme);
      }

      if (!skipUpdate) {
        browser.gZenThemePicker.dots = [];
        browser.gZenThemePicker.recalculateDots(workspaceTheme.gradientColors);
      }
    });

    // Notify observers that gradient updated
    // note: We just notify if we are not skipping the update,
    //   because otherwise, it can get pretty laggy if we notify on every change
    //   when the user is dragging a dot.
    // TODO(cheff): We should probably find a better way to handle this
    if (!skipUpdate) {
      Services.obs.notifyObservers(null, "zen-space-gradient-update");
    }
    // pages that match the sidebar (YouTube Enhanced) follow,
    // also while a colour is dragged (they wait a moment themselves).
    Services.obs.notifyObservers(null, "core-space-colors");
  }

  fixTheme(theme) {
    // add a primary color if there isn't one
    if (
      !theme.gradientColors.find(color => color.isPrimary) &&
      theme.gradientColors.length
    ) {
      theme.gradientColors[0].isPrimary = true;
    }
    return theme;
  }

  #initNativeAccentColorInvalidation() {
    const invalidate = () => {
      this.#nativeAccentColorCache = null;
    };
    Services.obs.addObserver(invalidate, "look-and-feel-changed");
    Services.prefs.addObserver("zen.theme.accent-color", invalidate);
    window.addEventListener(
      "unload",
      () => {
        Services.obs.removeObserver(invalidate, "look-and-feel-changed");
        Services.prefs.removeObserver("zen.theme.accent-color", invalidate);
      },
      { once: true }
    );
  }

  /**
   * Resolves the raw `AccentColor` system color for this document.
   */
  #resolveSystemAccentColor() {
    const rgba = InspectorUtils.colorToRGBA("AccentColor", document);
    if (!rgba) {
      return [0, 0, 0];
    }
    return [rgba.r, rgba.g, rgba.b];
  }

  /** What a plain space draws its accents in: the Master colour, or macOS's own. */
  #plainColor() {
    return PLACES.window.follows() ? this.hexToRgb(masterNow()) : this.getNativeAccentColor();
  }

  getNativeAccentColor() {
    let rgb = this.#nativeAccentColorCache;
    if (!rgb) {
      const accentColor = Services.prefs.getStringPref(
        "zen.theme.accent-color"
      );
      if (accentColor === "AccentColor") {
        rgb = this.blendColors(
          this.#resolveSystemAccentColor(),
          this.getToolbarModifiedBaseRaw().slice(0, 3),
          this.isDarkMode ? 80 : 50
        );
      } else {
        rgb = this.hexToRgb(accentColor);
      }
      this.#nativeAccentColorCache = rgb;
    }
    if (this.isDarkMode) {
      // If the theme is dark, we want to use a lighter color
      return this.blendColors(rgb, [0, 0, 0], 40);
    }
    return [...rgb];
  }

  resetCustomColorList() {
    this.customColorList.innerHTML = "";
  }

  removeCustomColor(event) {
    const target = event.target.closest(".zen-theme-picker-custom-list-item");
    const color = target.getAttribute("data-color");
    const dots = this.panel.querySelectorAll(".zen-theme-picker-dot");
    for (const dot of dots) {
      if (
        dot.style.getPropertyValue("--zen-theme-picker-dot-color") === color
      ) {
        dot.remove();
        break;
      }
    }
    target.remove();
    this.updateCurrentWorkspace();
  }

  getPrimaryColor(colors) {
    const primaryColor = colors.find(color => color.isPrimary);
    if (primaryColor) {
      return primaryColor.c;
    }
    if (colors.length === 0) {
      return undefined;
    }
    // Get the middle color
    return colors[Math.floor(colors.length / 2)].c;
  }

  recalculateDots(colors) {
    for (const color of colors) {
      this.createDot(color, true);
    }
  }

  #editingWorkspaceId = null;

  // ---- Solid --------------------------------------------------
  // The picker's Solid switch (Arc's colours, truly solid) lives in each
  // space's theme: { solid: true, solidOpacity }. Before 21 Nov a space's
  // solid colours were kept apart in this pref, with their own picker.
  static SOLID_PREF = "core.spaces.solid-colors";

  static hexToRgb(hex) {
    return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  }

  /** Spaces that had the old Solid colour get the same colours, Solid on. */
  #migrateOldSolidColors() {
    let all;
    try {
      all = JSON.parse(Services.prefs.getStringPref(nsZenThemePicker.SOLID_PREF, "{}")) || {};
    } catch {
      all = {};
    }
    if (!Object.keys(all).length) {
      return;
    }
    gZenWorkspaces.promiseInitialized.then(() => {
      // Another window may have done it already.
      if (Services.prefs.getStringPref(nsZenThemePicker.SOLID_PREF, "{}") == "{}") {
        return;
      }
      Services.prefs.setStringPref(nsZenThemePicker.SOLID_PREF, "{}");
      for (const [uuid, entry] of Object.entries(all)) {
        const workspace = gZenWorkspaces.getWorkspaceFromId(uuid);
        const hexes = (entry?.colors ?? (entry?.color ? [entry.color] : []))
          .filter(c => /^#[0-9a-f]{6}$/i.test(c))
          .slice(0, 3);
        if (!workspace || !hexes.length) {
          continue;
        }
        const old = workspace.theme ?? {};
        const colors = hexes.map((hex, i) => ({
          c: nsZenThemePicker.hexToRgb(hex),
          isCustom: false,
          algorithm: "floating",
          isPrimary: i == 0,
          lightness: 50,
          position: { x: 172 + 60 * i, y: 172 },
          type: EXPLICIT_LIGHTNESS_TYPE,
        }));
        workspace.theme = nsZenThemePicker.getTheme(
          colors,
          old.opacity ?? 0.5,
          old.texture ?? 0,
          old.textureType ?? kDefaultTexture,
          true,
          lazy.MAX_OPACITY
        );
        gZenWorkspaces.saveWorkspace(workspace);
        this.invalidateGradientCache(uuid);
        if (uuid == gZenWorkspaces.activeWorkspace) {
          this.onWorkspaceChange(workspace);
        }
      }
    });
  }

  /**
   * one exact colour for the space, from a colour code or the
   * picker (the Code row under the ready-made colours). It is placed on the
   * wheel like a ready-made colour: its hue and strength set where the dot
   * sits, its brightness is kept exactly.
   */
  setExactColor(hex) {
    const [R, G, B] = nsZenThemePicker.hexToRgb(hex);
    const [r, g, b] = [R / 255, G / 255, B / 255];
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    let h = 0;
    if (d) {
      h = max == r ? ((g - b) / d) % 6 : max == g ? (b - r) / d + 2 : (r - g) / d + 4;
    }
    h = (h * 60 + 360) % 360;
    const sat = max ? d / max : 0;
    // The inverse of getColorFromPosition for a ready-made (exact) colour.
    const gradient = this.panel.querySelector(".zen-theme-picker-gradient");
    const rect = window.windowUtils.getBoundsWithoutFlushing(gradient);
    // The wheel is 342 px when the panel is open (it has no size closed).
    const width = (rect.width || 342) + 60;
    const height = (rect.height || 342) + 60;
    const radius = (width - 30) / 2;
    const distance = (1 - sat) * radius + 0.2;
    const angle = (h * Math.PI) / 180;
    const x = width / 2 + distance * Math.cos(angle) - 29;
    const y = height / 2 + distance * Math.sin(angle) - 29;
    for (let i = 1; i < this.dots.length; i++) {
      this.dots[i].element.remove();
    }
    this.dots = this.dots.slice(0, 1);
    this.useAlgo = "float";
    this.#currentLightness = max * 100;
    let dots = [{ ID: 0, position: { x, y }, isPrimary: true, type: EXPLICIT_LIGHTNESS_TYPE }];
    dots = this.calculateCompliments(dots, "update", this.useAlgo);
    this.handleColorPositions(dots, true);
    this.dots[0]?.element.style.setProperty("--zen-theme-picker-dot-color", `rgb(${R}, ${G}, ${B})`);
    this.updateCurrentWorkspace();
  }

  /**
   * A colour was picked for this space. For the space you are in, the whole
   * browser takes it (11.12 recording): the Master colour becomes it, and a
   * place that had a colour of its own follows again. Without a colour
   * it is MYRA's own again.
   */
  #colorPicked(workspace) {
    if (workspace?.uuid != gZenWorkspaces.activeWorkspace || PrivateBrowsingUtils.isWindowPrivate(window)) {
      return;
    }
    const color = this.coreThemeColor(workspace.theme);
    // The same colour again (Glass turned on or off) changes no place, and
    // white, black and grey have no hue to give.
    if (color && (color == masterNow() || !hasHue(color))) {
      return;
    }
    matchEverything();
    if (color) {
      Services.prefs.setStringPref(MASTER_PREF, color);
    } else {
      Services.prefs.clearUserPref(MASTER_PREF);
    }
  }

  // Set by #initCoreChromePicker: gives the space a Chrome-style colour.
  #applyChromeSeed = null;

  /**
   * The space takes this colour, on glass or solid, and keeps it. `exact`: the
   * window is that very colour (painted as a part), else a calm shade of it
   * (Settings > Master colour).
   */
  setSpaceColor(hex, { exact = false } = {}) {
    if (this.coreChromeMode) {
      this.#applyChromeSeed?.(hex, { exact });
      return;
    }
    const workspace = this.workspaceBeingEdited;
    workspace.theme = { ...(workspace.theme ?? nsZenThemePicker.getTheme([])), chromeSeed: hex, chromeExact: exact };
    this.setExactColor(hex);
    this.updateCurrentWorkspace(false);
  }

  /** Takes the colour off the space in front. */
  clearSpaceColor() {
    const workspace = this.workspaceBeingEdited;
    workspace.theme = { ...(workspace.theme ?? nsZenThemePicker.getTheme([])), gradientColors: [], chromeSeed: "neutral", chromeExact: false };
    this.onWorkspaceChange(workspace);
    gZenWorkspaces.saveWorkspace(workspace);
    this.#colorPicked(workspace);
  }

  /** Glass on or off; the space keeps its colour in the other style. */
  setGlass(on) {
    const theme = () => this.workspaceBeingEdited?.theme;
    const color = this.coreThemeColor(theme());
    Services.prefs.setStringPref(kCoreStylePref, on ? "glass" : "chrome");
    swapShape();
    if (this.coreThemeColor(theme()) == color) {
      return;
    }
    if (color) {
      this.setSpaceColor(color, { exact: theme().chromeExact });
    } else {
      this.clearSpaceColor();
    }
  }

  #initColorCode() {
    const $ = id => document.getElementById(id);
    const hexInput = $("core-code-hex");
    if (!hexInput) {
      return;
    }
    const chip = $("core-code-chip");
    const pickButton = $("core-code-pick");
    const picker = $("core-code-picker");
    const pad = $("core-code-pad");
    const padDot = $("core-code-pad-dot");
    const hue = $("core-code-hue");
    const hueThumb = $("core-code-hue-thumb");
    let hsv = { h: 0, s: 0, v: 0 };
    let dragging = false;
    const toHsv = hex => {
      const [r, g, b] = nsZenThemePicker.hexToRgb(hex).map(c => c / 255);
      const max = Math.max(r, g, b);
      const d = max - Math.min(r, g, b);
      let h = 0;
      if (d) {
        h = max == r ? ((g - b) / d) % 6 : max == g ? (b - r) / d + 2 : (r - g) / d + 4;
      }
      return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
    };
    const toHex = ({ h, s, v }) => {
      const f = n => {
        const k = (n + h / 60) % 6;
        return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
      };
      return "#" + [f(5), f(3), f(1)].map(x => x.toString(16).padStart(2, "0")).join("");
    };
    const show = (hex, { keepHue = false } = {}) => {
      const next = toHsv(hex);
      // Greys have no hue: keep the hue bar where it was.
      hsv = keepHue || !next.s ? { ...next, h: hsv.h } : next;
      chip.style.background = hex;
      picker.style.setProperty("--hue", Math.round(hsv.h));
      padDot.style.left = `${hsv.s * 100}%`;
      padDot.style.top = `${(1 - hsv.v) * 100}%`;
      padDot.style.background = hex;
      hueThumb.style.left = `${(hsv.h / 360) * 100}%`;
      if (document.activeElement !== hexInput) {
        hexInput.value = hex.toUpperCase();
      }
    };
    // The chosen (primary) dot's colour, as a code.
    this.#syncColorCode = () => {
      if (dragging) {
        return;
      }
      const dot = this.panel.querySelector(".zen-theme-picker-dot.primary:not(.custom)");
      const rgb = dot?.style.getPropertyValue("--zen-theme-picker-dot-color").match(/\d+(\.\d+)?/g);
      if (!rgb || rgb.length < 3) {
        return;
      }
      show("#" + rgb.slice(0, 3).map(c => Math.round(+c).toString(16).padStart(2, "0")).join(""));
    };
    let frame = 0;
    let pending = null;
    const apply = hex => {
      pending = hex;
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        // While dragging in the picker, the dot follows without its spring.
        const was = this.dragging;
        this.dragging = was || dragging;
        try {
          this.setExactColor(pending);
        } finally {
          this.dragging = was;
        }
      });
    };
    hexInput.addEventListener("input", () => {
      let v = hexInput.value.trim();
      if (v && !v.startsWith("#")) {
        v = "#" + v;
      }
      if (/^#[0-9a-f]{3}$/i.test(v)) {
        v = "#" + [...v.slice(1)].map(c => c + c).join("");
      }
      if (/^#[0-9a-f]{6}$/i.test(v)) {
        show(v.toLowerCase());
        apply(v.toLowerCase());
      }
    });
    hexInput.addEventListener("keydown", e => {
      if (e.key == "Enter") {
        hexInput.blur();
      }
    });
    hexInput.addEventListener("blur", () => this.#syncColorCode?.());
    pickButton.addEventListener("click", () => {
      const open = picker.hidden;
      picker.hidden = !open;
      pickButton.setAttribute("aria-expanded", open);
    });
    const clamp = x => Math.max(0, Math.min(1, x));
    const dragOn = (target, move) => {
      target.addEventListener("pointerdown", e => {
        if (e.button != 0) {
          return;
        }
        e.preventDefault();
        dragging = true;
        target.setPointerCapture(e.pointerId);
        move(e);
        const onMove = ev => move(ev);
        const onUp = () => {
          dragging = false;
          target.removeEventListener("pointermove", onMove);
          target.removeEventListener("pointerup", onUp);
        };
        target.addEventListener("pointermove", onMove);
        target.addEventListener("pointerup", onUp);
      });
    };
    dragOn(pad, e => {
      const r = pad.getBoundingClientRect();
      hsv = { ...hsv, s: clamp((e.clientX - r.left) / r.width), v: 1 - clamp((e.clientY - r.top) / r.height) };
      const hex = toHex(hsv);
      show(hex, { keepHue: true });
      apply(hex);
    });
    dragOn(hue, e => {
      const r = hue.getBoundingClientRect();
      hsv = { ...hsv, h: clamp((e.clientX - r.left) / r.width) * 359.9 };
      if (hsv.s < 0.05) {
        hsv.s = 0.7;
      }
      if (hsv.v < 0.05) {
        hsv.v = 0.6;
      }
      const hex = toHex(hsv);
      show(hex, { keepHue: true });
      apply(hex);
    });
    this.panel.addEventListener("popupshown", () => this.#syncColorCode?.());
  }

  #initSolidColor() {
    const toggle = document.getElementById("core-solid-toggle");
    if (!toggle) {
      return;
    }
    this.syncSolidSwitch = () => {
      toggle.checked = this.currentSolid;
      this.panel.toggleAttribute("core-solid", this.currentSolid);
      const slider = document.getElementById("PanelUI-zen-gradient-generator-opacity");
      slider?.setAttribute("aria-label", this.currentSolid ? "Saturation" : "Colour strength");
    };
    toggle.addEventListener("change", () => {
      this.currentSolid = toggle.checked;
      // The slider now shows the other value (saturation or strength).
      this.updateCurrentWorkspace();
    });
  }

  get editingWorkspaceId() {
    return this.#editingWorkspaceId;
  }

  get workspaceBeingEdited() {
    return (
      gZenWorkspaces.getWorkspaceFromId(this.#editingWorkspaceId) ??
      gZenWorkspaces.getActiveWorkspace()
    );
  }

  /**
   * Opens the picker for a space without switching to it.
   *
   * @param {object} workspace - The space to edit
   * @param {Element} anchor - Element to anchor the panel to
   * @param {Event} event - The triggering event
   */
  openThemePickerForWorkspace(workspace, anchor, event) {
    this.#editingWorkspaceId = workspace.uuid;
    this.onWorkspaceChange(workspace);
    if (this.#openPaintPanel(event, anchor)) {
      return;
    }
    this.panel.removeAttribute("hidepopovertail");
    PanelMultiView.openPopup(this.panel, anchor, {
      position: "bottomleft topleft",
      triggerEvent: event,
    });
  }

  updateCurrentWorkspace(skipSave = true) {
    this.updated = skipSave;
    const dots = this.panel.querySelectorAll(".zen-theme-picker-dot");
    const colors = Array.from(dots)
      .sort(
        (a, b) => a.getAttribute("data-index") - b.getAttribute("data-index")
      )
      .map(dot => {
        const color = dot.style.getPropertyValue(
          "--zen-theme-picker-dot-color"
        );
        const isPrimary = dot.classList.contains("primary");

        if (color === "undefined") {
          return null;
        }
        const isCustom = dot.classList.contains("custom");
        const algorithm = this.useAlgo;
        const position =
          dot.getAttribute("data-position") &&
          JSON.parse(dot.getAttribute("data-position"));
        const type = dot.getAttribute("data-type");
        return {
          c: isCustom ? color : color.match(/\d+/g).map(Number),
          isCustom,
          algorithm,
          isPrimary,
          lightness: this.#currentLightness,
          position,
          type,
        };
      })
      .filter(color => Boolean(color)); // remove nulls
    const gradient = nsZenThemePicker.getTheme(
      colors,
      this.currentOpacity,
      this.currentTexture,
      this.currentTextureType,
      this.currentSolid,
      this.solidOpacity
    );
    let currentWorkspace = this.workspaceBeingEdited;

    // the Chrome-style colour is kept while the glass picker edits.
    if (currentWorkspace.theme?.chromeSeed) {
      gradient.chromeSeed = currentWorkspace.theme.chromeSeed;
    }
    // ...and whether it is applied exactly ("Any colour"): closing the panel
    // saves through here, and the exact colour turned back into shades.
    if (currentWorkspace.theme?.chromeExact) {
      gradient.chromeExact = true;
    }
    const before = this.coreThemeColor(currentWorkspace.theme);
    currentWorkspace.theme = gradient;
    // Also called when the panel opens and closes: only a new colour counts.
    if (this.coreThemeColor(gradient) != before) {
      this.#colorPicked(currentWorkspace);
    }
    if (!skipSave) {
      gZenWorkspaces.saveWorkspace(currentWorkspace);
    }

    this.onWorkspaceChange(
      currentWorkspace,
      skipSave,
      skipSave ? gradient : null
    );
    this.#syncColorCode?.();
    if (currentWorkspace.uuid !== gZenWorkspaces.activeWorkspace) {
      this.invalidateGradientCache(currentWorkspace.uuid);
      Services.obs.notifyObservers(null, "zen-space-gradient-update");
    }
  }

  handlePanelClose() {
    if (this.updated) {
      this.updateCurrentWorkspace(false);
    }
    this.uninitThemePicker();
    this.panel.setAttribute("hidepopovertail", "true");
    this.#stopEditing();
  }

  /** The panel closed: back from the space it was open for to the one shown. */
  #stopEditing() {
    if (this.#editingWorkspaceId) {
      this.#editingWorkspaceId = null;
      this.onWorkspaceChange(gZenWorkspaces.getActiveWorkspace());
    }
  }

  handlePanelOpen() {
    this.initThemePicker();
    setTimeout(() => {
      this.updateCurrentWorkspace();
    }, 200);
  }

  #interpolateWavePath(progress) {
    const linePath = this.#linePath;
    const sinePath = this.#sinePath;
    const referenceY = 27.3;
    if (this.#sinePoints.length === 0) {
      return progress < 0.5 ? linePath : sinePath;
    }
    if (progress <= 0.001) {
      return linePath;
    }
    if (progress >= 0.999) {
      return sinePath;
    }
    const t = progress;
    let newPathData = "";
    this.#sinePoints.forEach(p => {
      switch (p.type) {
        case "M": {
          const interpolatedY = referenceY + (p.y - referenceY) * t;
          newPathData += `M ${p.x} ${interpolatedY} `;
          break;
        }
        case "C": {
          const y1 = referenceY + (p.y1 - referenceY) * t;
          const y2 = referenceY + (p.y2 - referenceY) * t;
          const y = referenceY + (p.y - referenceY) * t;
          newPathData += `C ${p.x1} ${y1} ${p.x2} ${y2} ${p.x} ${y} `;
          break;
        }
        case "L":
          newPathData += `L ${p.x} ${p.y} `;
          break;
      }
    });
    return newPathData.trim();
  }

  invalidateGradientCache(uuid) {
    delete this.#gradientsCache[uuid];
    gZenWorkspaces.workspaceElement(uuid)?.onGradientCacheChanged();
  }

  getGradientForWorkspace(workspace, { getGradient = true } = {}) {
    const uuid = workspace.uuid;
    let cachedData = this.#gradientsCache[uuid];
    if (cachedData && !(getGradient && !cachedData.gradient)) {
      return cachedData;
    }
    const previousOpacity = this.currentOpacity;
    const previousSolid = this.currentSolid;
    const previousSolidOpacity = this.solidOpacity;
    const previousLightness = this.#currentLightness;
    const previousAlgo = this.useAlgo;
    const theme = workspace.theme ?? {};
    const colors = theme.gradientColors ?? [];
    this.currentOpacity = theme.opacity ?? 0.5;
    this.currentSolid = false;
    this.solidOpacity = theme.solidOpacity ?? lazy.MAX_OPACITY;
    this.#currentLightness = theme.lightness ?? 50;
    let gradient;
    let toolbarGradient;
    if (getGradient) {
      gradient = this.getGradient(colors);
      toolbarGradient = this.getGradient(colors, true);
    }
    let dominantColor = this.getMostDominantColor(colors);
    const isDefaultTheme = !dominantColor;
    if (isDefaultTheme) {
      dominantColor = this.#plainColor();
    }
    let isDarkMode = this.isDarkMode;
    let isExplicitMode = false;
    if (!isDefaultTheme && !this.isLegacyVersion) {
      // Check for the primary color
      isDarkMode = this.shouldBeDarkMode(dominantColor);
      isExplicitMode = true;
    }
    const skin = skinAccent();
    const primaryColor = skin?.css ?? this.getAccentColorForUI(dominantColor, isDarkMode);
    const paletteStyles = {
      ...this.toolbarTextStyles(dominantColor, isDarkMode),
      "--zen-primary-color": primaryColor,
      "--ba-space-color": skin?.css ?? `rgb(${dominantColor.slice(0, 3).join(", ")})`,
    };
    this.#gradientsCache[uuid] = {
      gradient,
      toolbarGradient,
      grain: theme.texture ?? 0,
      grainTexture: theme.textureType ?? kDefaultTexture,
      isDarkMode,
      isExplicitMode,
      primaryColor,
      paletteStyles,
    };
    this.currentOpacity = previousOpacity;
    this.currentSolid = previousSolid;
    this.solidOpacity = previousSolidOpacity;
    this.#currentLightness = previousLightness;
    this.useAlgo = previousAlgo;
    return this.#gradientsCache[uuid];
  }
}
