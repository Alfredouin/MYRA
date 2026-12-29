/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The browser's one colour (26 Dec 2026, 10.17 recording). Every place that
 * draws in a colour reads it from here, live, in the shade that suits it; no
 * place keeps a copy. It is the Master colour (Settings > Appearance), which is
 * also the colour of the space you are in (ZenGradientGenerator). A place can
 * be given a colour of its own (PLACES). Settings itself never uses it.
 */
export const MASTER_PREF = "core.master.color";
export const LIME = "#d8f594";

const dkSrgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const dkLinearToSrgb = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** [r,g,b] 0..255 -> [L, C, h] (OKLCH, h in degrees). */
export function coreRgbToOklch([r, g, b]) {
  const [lr, lg, lb] = [r, g, b].map(v => dkSrgbToLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  const h = ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return [L, C, h];
}

function dkOklchToLinear(L, C, h) {
  const A = C * Math.cos((h * Math.PI) / 180);
  const B = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** OKLCH -> "rgb(r, g, b)", lowering chroma until it fits sRGB. */
export function coreOklchToCss(L, C, h) {
  let c = C;
  let lin = dkOklchToLinear(L, c, h);
  for (let i = 0; i < 24 && lin.some(v => v < -1e-4 || v > 1 + 1e-4); i++) {
    c *= 0.85;
    lin = dkOklchToLinear(L, c, h);
  }
  const [r, g, b] = lin.map(v => Math.round(Math.min(1, Math.max(0, dkLinearToSrgb(Math.min(1, Math.max(0, v))))) * 255));
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * 24 Dec 2026 (8.13 recording): while a skin is on, everything drawn in an
 * accent takes the skin's own colour, not the Master colour or the space's.
 * Graphite and Fern follow the toolbar colour picked on
 * Settings > Skins ({ pref, base }); the others have one colour. `side`: made
 * for vertical tabs; the others for tabs on top.
 */
const SKIN_PREF = "core.skin";
const SKIN_COLORS = {
  kinesthetica: { base: "#c8c8cc" },
  wireframe: { base: "#c9cdd2" },
  paper: { base: "#bdc1c6" },
  chromedark: { pref: "core.skin.graphite.toolbar", base: "#35363a" },
  fern: { pref: "core.skin.fern.toolbar", base: "#dff3e3" },
  heliumcompact: { base: "#7d9cf0" },
  hive: { base: "#3f8cf5", side: true },
  meadow: { base: "#7a74ee", side: true },
};
/** Is this skin made for vertical tabs? */
export const isSideSkin = id => !!SKIN_COLORS[id]?.side;

/** Everything accentNow() reads: observe these to follow it. */
export const ACCENT_PREFS = [
  MASTER_PREF,
  SKIN_PREF,
  ...Object.values(SKIN_COLORS).flatMap(({ pref }) => pref ?? []),
];

const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const toHex = rgb => "#" + rgb.map(c => c.toString(16).padStart(2, "0")).join("");

function luminance(rgb) {
  const [r, g, b] = rgb.map(c => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// A toolbar can be near-black: the same tint, lightened until it can be seen
// on a dark panel (greys more, as they have no colour to tell them apart).
function visible(hex) {
  let rgb = channels(hex);
  const least = Math.max(...rgb) - Math.min(...rgb) < 40 ? 0.55 : 0.2;
  while (luminance(rgb) < least) {
    rgb = rgb.map(c => Math.min(255, Math.ceil(c + (255 - c) * 0.06)));
  }
  return toHex(rgb);
}

const withInk = hex => ({ hex, depth: "0.5", ink: luminance(channels(hex)) > 0.36 ? "#0e0e10" : "#ffffff" });

function hexPref(name) {
  const m = /^#?([0-9a-f]{6})$/i.exec(Services.prefs.getStringPref(name, "").trim());
  return m ? `#${m[1].toLowerCase()}` : "";
}

// How light the shade for light surfaces may be (OKLCH). A strong, not too
// light colour (Fern in orange) stays as it is: darkened, it turned red.
const depth = hex => {
  const rgb = channels(hex);
  return Math.max(...rgb) - Math.min(...rgb) > 100 && luminance(rgb) < 0.3 ? "0.7" : "0.5";
};

/**
 * The skin's accent, or null with no skin. `hex` and `ink` (text on it) are
 * for dark surfaces, `depth` is the lightest the shade for light ones may be;
 * `css` and `cssInk` pick a deeper shade on light ones.
 */
export function skinAccent() {
  const skin = SKIN_COLORS[Services.prefs.getStringPref(SKIN_PREF, "")];
  if (!skin) {
    return null;
  }
  const accent = withInk(visible((skin.pref && hexPref(skin.pref)) || skin.base));
  const lightest = depth(accent.hex);
  return {
    ...accent,
    depth: lightest,
    css: `light-dark(oklch(from ${accent.hex} min(l, ${lightest}) c h), ${accent.hex})`,
    cssInk: `light-dark(#ffffff, ${accent.ink})`,
  };
}

/** The skin's accent, else the Master colour, else null (MYRA's own colours). */
export function accentNow() {
  const master = hexPref(MASTER_PREF);
  return skinAccent() ?? (master && master != LIME ? withInk(master) : null);
}

/**
 * For selected text: the same, but a Master colour so dark or so pale that it
 * cannot be seen behind the words is made light. A dark one is first brought
 * to full strength: near-black navy reads as blue-violet, not as grey.
 */
export function selectionNow() {
  const accent = accentNow();
  if (!accent || skinAccent()) {
    return accent;
  }
  const rgb = channels(accent.hex);
  const [l] = coreRgbToOklch(rgb);
  if (l >= 0.4 && l <= 0.9) {
    return accent;
  }
  const full = rgb.map(c => Math.round((c * 255) / Math.max(...rgb, 1)));
  return withInk(shade(toHex(full), 0.78));
}

/** The colour itself: the skin's, else the Master colour. */
export const masterNow = () => skinAccent()?.hex ?? (hexPref(MASTER_PREF) || LIME);

/**
 * A colour at another lightness (OKLCH). A
 * pale colour made darker gets more chroma, or pink turns brown and lime olive.
 */
function shade(hex, lightness) {
  const [l, chroma, h] = coreRgbToOklch(channels(hex));
  const c = chroma * Math.min(2, Math.max(1, (1 - lightness) / Math.max(1 - l, 0.01)));
  return toHex(coreOklchToCss(lightness, c, h).match(/\d+/g).map(Number));
}

/**
 * For what is chosen (a tab, a row): the colour as it was picked, only never so
 * pale or so dark that it is lost in the bar. The text on it is strongInk().
 */
export const strongOf = hex => shade(hex, Math.min(0.78, Math.max(0.5, coreRgbToOklch(channels(hex))[0])));
export const strongNow = () => strongOf(masterNow());
export const strongInk = hex => (luminance(channels(hex)) > 0.3 ? "#0e0e10" : "#ffffff");

/**
 * The same, on the top bar. A solid bar can be that very colour ([r,g,b]), and
 * the tab you are on would vanish in it: then it is a clear step lighter (a
 * nearly white bar has nothing lighter: deeper).
 */
export function strongOnBar(hex, bar) {
  const strong = strongOf(hex);
  if (!bar) {
    return strong;
  }
  const [l] = coreRgbToOklch(bar);
  if (Math.abs(coreRgbToOklch(channels(strong))[0] - l) >= 0.15) {
    return strong;
  }
  return shade(hex, l > 0.95 ? 0.62 : Math.min(0.985, Math.max(0.5, l + 0.17)));
}

/** What is chosen, as CSS on a document's root: --core-strong and the text on it. */
export function paintStrong(root) {
  const skin = skinAccent();
  root.style.setProperty("--core-strong", skin?.css ?? strongNow());
  root.style.setProperty("--core-strong-ink", skin?.cssInk ?? strongInk(strongNow()));
}

const text = (pref, value) => Services.prefs.setStringPref(pref, value);

// A place whose pref holds "master" or a colour of its own.
const place = (pref, shade = strongNow, auto = "master") => ({
  prefs: [pref],
  shade,
  own: () => hexPref(pref),
  follows: () => Services.prefs.getStringPref(pref, auto) == auto,
  follow: () => text(pref, auto),
  pick: hex => text(pref, hex),
});

const MENU_STYLE = "core.menus.style";
const MENU_DESIGN = "core.menus.custom";
const WINDOW = "core.master.window";

function menuDesign() {
  try {
    return JSON.parse(Services.prefs.getStringPref(MENU_DESIGN, "") || "{}") || {};
  } catch (e) {
    return {};
  }
}
// The rest of the menu's design stays as it is. macOS's own menus have no
// colour to set, so MYRA draws them.
function setMenuHover(hover) {
  text(MENU_DESIGN, JSON.stringify({ ...menuDesign(), hover }));
  text(MENU_STYLE, "custom");
}

/**
 * Where the colour goes. `prefs` to watch, `follows()` it now, `follow()` it
 * again. `pick(hex)` gives a colour of its own, `own()` reads it, `shade()` is
 * the one it follows in; the window has `leave()` instead (its colour is picked
 * elsewhere).
 */
export const PLACES = {
  window: {
    prefs: [WINDOW],
    follows: () => Services.prefs.getBoolPref(WINDOW, true),
    follow: () => Services.prefs.setBoolPref(WINDOW, true),
    leave: () => Services.prefs.setBoolPref(WINDOW, false),
  },
  // In vertical tabs; on top the Style paints it (Settings > Tabs > Colour).
  tab: place("core.tabs.accent-color", strongNow, "auto"),
  search: place("core.search.row-color"),
  menus: {
    prefs: [MENU_DESIGN, MENU_STYLE],
    shade: strongNow,
    own: () => menuDesign().hover ?? "",
    follows: () => Services.prefs.getStringPref(MENU_STYLE, "default") != "default" && (menuDesign().hover ?? "auto") == "auto",
    follow: () => setMenuHover("auto"),
    pick: setMenuHover,
  },
};

export function matchEverything() {
  Object.values(PLACES).filter(p => !p.follows()).forEach(p => p.follow());
}
