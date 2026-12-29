/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";
var { BRAND_NAME } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreBrand.sys.mjs");

/*
 * Tab Studio. Your own look for the selected tab (Settings >
 * Tab Studio). One saved design becomes CSS variables and two attributes
 * (icon effect, looping effect). Used by the browser window and by the live
 * preview in Settings, so both always look the same; the styles themselves
 * are in core-tab-studio.css.
 */
var CoreTabStudio = {
  PREF: "core.tabs.studio",

  DEFAULTS: {
    // "auto": the browser's own pill, white in light mode and soft in dark.
    fill: "auto",
    fillOpacity: 90,
    gradient: false,
    fill2: "#c7d2fe",
    angle: 120,
    blur: 0,
    radius: 10,
    inset: 0,
    stroke: "#ffffff",
    strokeOpacity: 0,
    strokeWidth: 1,
    // "solid", "dashed" or "dotted".
    strokeStyle: "solid",
    shadow: "#000000",
    shadowOpacity: 14,
    shadowBlur: 10,
    shadowY: 3,
    text: "auto",
    fontSize: 14,
    fontWeight: 500,
    font: "",
    spacing: 0,
    iconFx: "none",
    fx: "none",
    speed: 3,
  },

  PRESETS: [
    { id: "core", label: BRAND_NAME, design: {} },
    {
      // 11.14 recording: Zen's own look, a white tab with a dashed line.
      id: "zen",
      label: "Zen",
      design: {
        fill: "#ffffff", fillOpacity: 100, stroke: "#9a9a9a", strokeOpacity: 80, strokeWidth: 1.5,
        strokeStyle: "dashed", text: "#1c1c1e", shadowOpacity: 8, shadowBlur: 6, shadowY: 1,
      },
    },
    {
      id: "neon",
      label: "Neon",
      design: {
        fill: "#0b0b16", fillOpacity: 88, stroke: "#00ffd5", strokeOpacity: 90, strokeWidth: 1.5,
        shadow: "#00ffd5", shadowOpacity: 55, shadowBlur: 16, shadowY: 0, text: "#eafffb",
        fontWeight: 600, iconFx: "glow", fx: "pulse", speed: 2.4,
      },
    },
    {
      id: "frost",
      label: "Frost",
      design: {
        fill: "#ffffff", fillOpacity: 42, blur: 18, stroke: "#ffffff", strokeOpacity: 75, strokeWidth: 1,
        shadowOpacity: 12, shadowBlur: 12, radius: 12, fx: "shimmer", speed: 3.5,
      },
    },
    {
      id: "sunset",
      label: "Sunset",
      design: {
        gradient: true, fill: "#ff7e5f", fill2: "#feb47b", angle: 120, fillOpacity: 100, text: "#ffffff",
        fontWeight: 650, shadow: "#ff7e5f", shadowOpacity: 40, shadowBlur: 14, iconFx: "shadow", fx: "aurora", speed: 6,
      },
    },
    {
      id: "candy",
      label: "Candy",
      design: {
        gradient: true, fill: "#f78ca0", fill2: "#a18cd1", angle: 100, fillOpacity: 100, text: "#ffffff",
        radius: 16, fontWeight: 600, shadow: "#a18cd1", shadowOpacity: 35, iconFx: "float", fx: "pulse", speed: 3,
      },
    },
    {
      id: "midnight",
      label: "Midnight",
      design: {
        fill: "#111117", fillOpacity: 96, text: "#ffffff", strokeWidth: 1.5, radius: 9,
        shadowOpacity: 30, iconFx: "tile", fx: "rainbow", speed: 4,
      },
    },
    {
      id: "matrix",
      label: "Matrix",
      design: {
        fill: "#001a06", fillOpacity: 92, text: "#39ff14", font: "ui-monospace, \"SF Mono\", Menlo, monospace",
        fontWeight: 600, stroke: "#39ff14", strokeOpacity: 45, radius: 4, shadow: "#39ff14", shadowOpacity: 30,
        shadowBlur: 12, shadowY: 0, iconFx: "glow", fx: "pulse", speed: 2,
      },
    },
  ],

  ICON_EFFECTS: [
    ["none", "None"],
    ["glow", "Glow"],
    ["shadow", "Shadow"],
    ["tile", "Tile"],
    ["float", "Float (loops)"],
  ],

  EFFECTS: [
    ["none", "None"],
    ["shimmer", "Shimmer"],
    ["pulse", "Pulse glow"],
    ["rainbow", "Rainbow border"],
    ["aurora", "Aurora"],
  ],

  /** The saved design, with every value filled in. */
  read(prefs = Services.prefs) {
    let saved = {};
    try {
      saved = JSON.parse(prefs.getStringPref(this.PREF, "") || "{}") || {};
    } catch (e) {}
    const design = { ...this.DEFAULTS, ...saved };
    // Effects that were removed (Spin, Breathe, Neon flicker; 21 Nov) fall
    // back to none; the rest of a saved design stays as it was.
    if (!this.ICON_EFFECTS.some(([v]) => v == design.iconFx)) {
      design.iconFx = "none";
    }
    if (!this.EFFECTS.some(([v]) => v == design.fx)) {
      design.fx = "none";
    }
    return design;
  },

  write(design, prefs = Services.prefs) {
    prefs.setStringPref(this.PREF, JSON.stringify(design));
  },

  rgba(hex, opacity) {
    const n = parseInt(String(hex).replace("#", "").padEnd(6, "0").slice(0, 6), 16);
    const a = Math.max(0, Math.min(100, Number(opacity))) / 100;
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  },

  /** Light (true) or dark colour, for "auto" text. */
  isLight(hex) {
    const n = parseInt(String(hex).replace("#", "").slice(0, 6), 16);
    const lin = c => {
      c /= 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return l > 0.4;
  },

  /** CSS variables and attributes for a design. */
  styleOf(d) {
    const autoFill = d.fill == "auto";
    const fill = autoFill
      ? `light-dark(rgba(255, 255, 255, ${d.fillOpacity / 100}), rgba(255, 255, 255, ${(d.fillOpacity / 100) * 0.15}))`
      : this.rgba(d.fill, d.fillOpacity);
    const fill2 = this.rgba(d.fill2, d.fillOpacity);
    // The text follows the fill when "auto"; see-through fills count less.
    const solidEnough = d.fillOpacity >= 55 && !autoFill;
    const autoText = solidEnough ? (this.isLight(d.fill) ? "rgb(24, 24, 28)" : "rgb(250, 250, 252)") : "inherit";
    return {
      vars: {
        "--bast-fill":
          d.gradient && !autoFill
            ? `linear-gradient(${d.angle}deg, ${fill}, ${fill2})`
            : `linear-gradient(${fill}, ${fill})`,
        "--bast-fill-1": fill,
        "--bast-fill-2": d.gradient && !autoFill ? fill2 : fill,
        "--bast-blur": `${d.blur}px`,
        "--bast-radius": `${d.radius}px`,
        "--bast-inset": `${d.inset}px`,
        "--bast-stroke": this.rgba(d.stroke, d.strokeOpacity),
        "--bast-stroke-width": `${d.strokeOpacity > 0 ? d.strokeWidth : 0}px`,
        "--bast-stroke-style": ["dashed", "dotted"].includes(d.strokeStyle) ? d.strokeStyle : "solid",
        "--bast-shadow": this.rgba(d.shadow, d.shadowOpacity),
        "--bast-shadow-solid": this.rgba(d.shadow, Math.min(100, d.shadowOpacity * 1.8 + 20)),
        "--bast-shadow-blur": `${d.shadowBlur}px`,
        "--bast-shadow-y": `${d.shadowY}px`,
        "--bast-text": d.text == "auto" ? autoText : d.text,
        "--bast-font-size": `${d.fontSize}px`,
        "--bast-font-weight": String(d.fontWeight),
        "--bast-font": d.font || "inherit",
        "--bast-spacing": `${d.spacing / 10}px`,
        "--bast-speed": `${d.speed}s`,
      },
      iconFx: d.iconFx,
      fx: d.fx,
    };
  },

  /** Puts a design on an element (the window's root, or the preview). */
  apply(element, design) {
    const { vars, iconFx, fx } = this.styleOf(design);
    for (const [name, value] of Object.entries(vars)) {
      element.style.setProperty(name, value);
    }
    element.setAttribute("core-studio-icon", iconFx);
    element.setAttribute("core-studio-fx", fx);
  },
};
