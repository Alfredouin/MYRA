/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The colours of the browser with tabs on top (owner, 26 Dec 2026). Two parts:
 * the bar behind the tabs, and the tab you are on. Each has a colour, or
 * matches by itself. The style is Glass, with one See-through for all of it, or
 * Solid. Chrome's tab is one piece with the address row (`joined`): on glass its
 * colour is the line along the row and around it. The other looks have a tab on
 * its own, filled, of glass or with an outline (TAB_STYLES); the row then
 * matches the bar. Settings > Tabs > Colour, the Theme panel (CorePaintPanel)
 * and the bar itself read it here.
 *
 * The bar's colour is the colour of the space (ZenGradientGenerator); the rest
 * are prefs.
 */
import { coreRgbToOklch } from "chrome://browser/content/zen-components/CoreMasterColor.sys.mjs";

const WINDOW_STYLE = "core.theme.style"; // "glass", or "chrome": a solid window
const TAB_COLOUR = "core.top.tab-color";
const SEE_THROUGH = "core.top.glass";
const TAB_STYLE = "core.top.tab-style";
export const TAB_LOOK = "core.top.tab-look";

/** What they are kept in, besides the space's colour. */
export const PAINT_PREFS = [TAB_COLOUR, SEE_THROUGH, TAB_STYLE];

/** How a tab on its own is painted. */
export const TAB_STYLES = [
  { value: "fill", label: "Colour" },
  { value: "glass", label: "Glass" },
  { value: "line", label: "Outline" },
];

/** The tab's other words: `alone`, not one piece with the row, and `line`, when its colour is a line. */
export const PARTS = [
  { id: "window", label: "Bar colour", desc: "Behind all your tabs." },
  { id: "tab", label: "Tab colour", desc: "Your open tab and the address row.", alone: { label: "Tab colour", desc: "Your open tab." }, line: { label: "Line colour", desc: "The line around your open tab." } },
];

/** A part's name and line of text, as it is painted now. */
export const wordsOf = (part, { joined, tab }) => (part.id == "tab" && ((tab.line && part.line) || (!joined && part.alone))) || part;

/** The ready colours; any other comes from the colour picker. */
export const PAINT_COLOURS = Object.entries({
  "#ffffff": "White", "#111114": "Black", "#e34fc8": "Pink", "#7c4dff": "Violet", "#2f6fe0": "Blue",
  "#0f8f86": "Teal", "#4c9a2a": "Green", "#e0752a": "Orange", "#d63c46": "Red",
}).map(([value, label]) => ({ value, label }));

/**
 * Brave's 14 colours, in its order: the bar, the toolbar, the address field and
 * a hovered tab, dark and light. Read from Brave itself (26 Dec 2026, 6.46
 * recording). `hue`: the strong ones, which any other colour is mixed from.
 */
const BRAVE = [
  { label: "Grey", seed: "#808080", dark: "#1f1f23 #39393b #1c1c1d #39393b", light: "#e4e4e5 #ffffff #f2f2f3 #f2f2f3" },
  { label: "Blue", seed: "#618df3", hue: 210, dark: "#172030 #333c4d #1d2636 #3b404e", light: "#dae2f9 #f9f9ff #e6e9f3 #f7f7fe" },
  { label: "Slate", seed: "#6980ae", dark: "#1c2027 #383b43 #23262d #3d3d4b", light: "#e0e2ec #fcf8fa #eae9ed #fef5f8" },
  { label: "Mist", seed: "#428e92", dark: "#182123 #343d3f #1e2729 #3b3b3c", light: "#dbe4e6 #faf9f9 #e9eaea #f2f0f0" },
  { label: "Teal", seed: "#14a999", hue: 172, dark: "#092421 #27403c #102a27 #394a45", light: "#cce8e3 #f4fbf8 #daede9 #f3fefa" },
  { label: "Green", seed: "#5aa840", hue: 120, dark: "#162312 #313f2c #1c2918 #404a39", light: "#d7e8cd #f8fbf1 #e4ecdc #fafef2" },
  { label: "Olive", seed: "#6c8b5d", dark: "#1b211a #373d35 #212720 #454a3b", light: "#dee5d8 #fbf9f6 #eaeae5 #fefaf4" },
  { label: "Gold", seed: "#ab910c", hue: 49, dark: "#251f07 #423b20 #2c250c #4b4535", light: "#eee2bc #fff9ee #eee8e1 #fefaf1" },
  { label: "Orange", seed: "#db7214", hue: 30, dark: "#2f1b0c #4f3625 #362112 #4f4036", light: "#ffdcc7 #fff8f5 #f2e7e4 #fff8f5" },
  { label: "Clay", seed: "#a57358", dark: "#281d16 #463931 #2f231c #4c413b", light: "#f4ded3 #fff8f5 #eee8ea #fef7f5" },
  { label: "Rose", seed: "#e06281", hue: 334, dark: "#30191e #4f3439 #371f24 #503b3d", light: "#ffd9df #fff8f7 #f2e6eb #fff7f8" },
  { label: "Mauve", seed: "#a86e73", dark: "#281c1f #46383a #2f2325 #4b3c40", light: "#f3dde0 #fff8f7 #eee8ec #fef6f6" },
  { label: "Pink", seed: "#cb68bb", hue: 300, dark: "#2b1a28 #493545 #32202f #4e3b47", light: "#f7daef #fff7f9 #f0e6f0 #fff6fb" },
  { label: "Violet", seed: "#a278e4", hue: 270, dark: "#231c2f #3f384c #292335 #453c4d", light: "#eadef7 #fef7ff #ede7f2 #fcf6fe" },
];
const STRONG = BRAVE.filter(({ hue }) => hue).sort((a, b) => a.hue - b.hue);
const tonesOf = ({ dark, light }, isDark) => (isDark ? dark : light).split(" ").map(toRgb);

/** Brave's shades of a colour ([r, g, b]; null is its plain grey), as [r, g, b] each. */
export function braveTones(rgb, isDark) {
  const named = ([frame, toolbar, omnibox, tabHover]) => ({ frame, toolbar, omnibox, tabHover });
  const grey = tonesOf(BRAVE[0], isDark);
  const known = rgb ? BRAVE.find(({ seed }) => seed == toHex(rgb)) : BRAVE[0];
  if (known) {
    return named(tonesOf(known, isDark));
  }
  const hue = hueOf(rgb);
  const next = STRONG.findIndex(item => item.hue > hue);
  const [from, to] = [STRONG.at(next < 0 ? -1 : next - 1), STRONG[Math.max(next, 0)]];
  const turn = degrees => (degrees + 360) % 360;
  const at = turn(hue - from.hue) / turn(to.hue - from.hue);
  // A greyish colour stays greyish.
  const strong = Math.min(1, coreRgbToOklch(rgb)[1] / 0.1);
  const ends = tonesOf(to, isDark);
  return named(tonesOf(from, isDark).map((tone, i) => mix(grey[i], mix(tone, ends[i], at), strong)));
}

/** The last of Solid's themes: any colour, in Brave's shades. */
const OWN_THEME = { label: "Custom", own: true, window: "", tab: "", glass: 0 };

/**
 * The two styles and their ready themes; "" matches by itself. A `seed` gives
 * Brave's shades of its colour, light or dark with the browser. `tabStyle`: the
 * theme needs that one for a tab on its own.
 */
export const PAINT_STYLES = [
  { label: "Glass", glass: true, themes: [
    { label: "Original", window: "", tab: "", glass: 85, tabStyle: "fill" },
    { label: "Frost", window: "#ffffff", tab: "", glass: 65 },
    { label: "Smoke", window: "#111114", tab: "", glass: 55 },
    { label: "Gold line", window: "#111114", tab: "#e8b64c", glass: 60, tabStyle: "line" },
    { label: "Night", window: "#0d1b3d", tab: "#5aa9ff", glass: 55, tabStyle: "line" },
    { label: "Ocean", window: "#2f6fe0", tab: "", glass: 55 },
    { label: "Violet", window: "#7c4dff", tab: "", glass: 55 },
    { label: "Rose", window: "#e34fc8", tab: "", glass: 55 },
    { label: "Forest", window: "#2f7d4f", tab: "", glass: 55 },
    { label: "Sunset", window: "#e0752a", tab: "", glass: 55 },
  ] },
  { label: "Solid", glass: false, themes: [
    ...BRAVE.map(({ label, seed }) => ({ label, seed, window: "", tab: "", glass: 0 })),
    { label: "Black", window: "#000000", tab: "", glass: 0 },
    OWN_THEME,
  ] },
];
/** The look MYRA came with. */
export const ORIGINAL = PAINT_STYLES[0].themes[0];

/**
 * The shape of the top bar belongs to the style: Solid starts as Brave's bar
 * (measured there too) with Proton's tabs, and each keeps what you change in Settings > Tabs and
 * Top Bar. The style that is off has its shape in OTHER_SHAPE.
 */
const SHAPE = "core.top.";
const OTHER_SHAPE = "core.top.shape-other";
const SOLID_SHAPE = { "tab-look": "proton", "group-look": "brave", "urlbar-look": "original", "bar-height": 40, "pill-width": 74, "pill-height": 32, "pill-radius": 8 };
const isNumber = name => typeof SOLID_SHAPE[name] == "number";
const setShape = shape => Object.entries(shape).forEach(([name, value]) => Services.prefs[isNumber(name) ? "setIntPref" : "setStringPref"](SHAPE + name, value));

/** The other style is on: its shape comes back, and this one's is kept. */
export function swapShape() {
  const kept = Services.prefs.getStringPref(OTHER_SHAPE, "");
  const now = Object.keys(SOLID_SHAPE).map(name => [name, Services.prefs[isNumber(name) ? "getIntPref" : "getStringPref"](SHAPE + name)]);
  Services.prefs.setStringPref(OTHER_SHAPE, JSON.stringify(Object.fromEntries(now)));
  setShape(kept ? JSON.parse(kept) : SOLID_SHAPE);
}
/** A browser that was solid before the styles had shapes. */
export function startShape() {
  if (!seeThrough() && !Services.prefs.getStringPref(OTHER_SHAPE, "")) {
    swapShape();
  }
}
/** Prefs back to how they came, in this style. */
export function resetPrefs(prefs) {
  prefs.forEach(pref => Services.prefs.clearUserPref(pref));
  if (!seeThrough()) {
    setShape(Object.fromEntries(Object.entries(SOLID_SHAPE).filter(([name]) => prefs.includes(SHAPE + name))));
  }
}

const toRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const toHex = rgb => "#" + rgb.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
const hueOf = ([r, g, b]) => {
  const [max, spread] = [Math.max(r, g, b), Math.max(r, g, b) - Math.min(r, g, b)];
  const sixth = !spread ? 0 : max == r ? (g - b) / spread : max == g ? 2 + (b - r) / spread : 4 + (r - g) / spread;
  return (sixth * 60 + 360) % 360;
};
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
const isDark = rgb => coreRgbToOklch(rgb)[0] < 0.62;
// At 100% a breath of the colour stays, so a part never disappears.
const strength = glass => 1 - glass * 0.009;

/** The colour next to it, for a part that matches: a clear step, never the same. */
function stepFrom(rgb) {
  const [lightness] = coreRgbToOklch(rgb);
  if (lightness > 0.94) {
    return mix(rgb, [0, 0, 0], 0.07);
  }
  // Black needs less.
  return mix(rgb, [255, 255, 255], lightness > 0.8 ? 0.7 : lightness < 0.12 ? 0.1 : 0.2);
}

// A breath of the row's ink in the address field, per step of its Darkness.
const FIELD_INK = 0.45;
const USUAL_DARKNESS = 28;

/** The address field on a solid row: `goal`, or near the bar's colour; a breath of the row's ink when the two are too alike, or too far apart. */
function fieldOn(bar, row, goal) {
  const [barLight, rowLight] = [bar.seen, row.seen].map(rgb => coreRgbToOklch(rgb)[0]);
  const apart = Math.abs(barLight - rowLight);
  if (!goal && (bar.dark != row.dark || apart < 0.05 || apart > 0.25)) {
    return { css: row.ink, step: FIELD_INK };
  }
  // The tint lies past the goal, as far as there is colour, so Darkness can go on.
  const aim = goal ?? mix(bar.seen, row.seen, 0.22);
  const reach = Math.min(2.5, ...aim.map((v, i) => (v == row.seen[i] ? 2.5 : ((v > row.seen[i] ? 255 : 0) - row.seen[i]) / (v - row.seen[i]))));
  return { css: `rgb(${mix(row.seen, aim, reach).map(Math.round).join(" ")})`, step: 100 / USUAL_DARKNESS / reach };
}

/**
 * How a theme looks. `hex`: the part's colour, `css`: as it is painted, `dark`:
 * whether it looks dark with what shows through, `ink`: the text on it. `tones`
 * are the bar's (`frame`), with a tab and field to match when it is a calm
 * shade. `line`: the tab is drawn by a line in its colour. `field` is what tints
 * the address field, in percent per step.
 */
function lookOf({ window, tab, glass, tabStyle }, tones, darkScheme, joined) {
  const part = (own, colour, through, behind) => {
    const seen = mix(behind, colour, strength(through));
    const dark = isDark(seen);
    return { own, seen, hex: toHex(colour), css: `rgb(${colour.map(Math.round).join(" ")} / ${strength(through).toFixed(3)})`, dark, ink: dark ? "#f4f4f7" : "#17181c" };
  };
  const colour = toRgb(tones.frame);
  // What macOS shows behind a see-through window.
  const bar = part(window, colour, glass, darkScheme ? [28, 28, 34] : [250, 250, 252]);
  // With a line, the tab itself is only a breath of the bar.
  const lined = () => {
    const open = part(tab, colour, 100, bar.seen);
    return { ...open, hex: tab || open.ink, line: tab || open.ink };
  };
  const fieldOf = (on, calm) => (glass ? { css: on.ink, step: FIELD_INK } : fieldOn(bar, on, calm && tones.omnibox ? toRgb(tones.omnibox) : null));
  const matching = tones.toolbar ? toRgb(tones.toolbar) : stepFrom(colour);
  if (joined) {
    const row = glass ? lined() : part(tab, tab ? toRgb(tab) : matching, 0, bar.seen);
    return { glass, joined, window: bar, tab: row, row, field: fieldOf(row, !tab) };
  }
  const row = glass ? part("", colour, 100, bar.seen) : part("", matching, 0, bar.seen);
  const alone = {
    fill: () => part(tab, tab ? toRgb(tab) : matching, 0, bar.seen),
    // Clear glass keeps the bar's text.
    glass: () => (tab ? part(tab, toRgb(tab), 60, bar.seen) : { ...part(tab, toRgb(bar.ink), 88, bar.seen), dark: bar.dark, ink: bar.ink }),
    line: lined,
  };
  return { glass, joined, window: bar, tab: alone[tabStyle](), row, field: fieldOf(row, true) };
}

const hexPref = name => Services.prefs.getStringPref(name, "").match(/^#[0-9a-f]{6}$/i)?.[0].toLowerCase() ?? "";
const tabStyleNow = () => TAB_STYLES.find(({ value }) => value == Services.prefs.getStringPref(TAB_STYLE, ""))?.value ?? "fill";
/** Chrome's tab is one piece with the address row. */
const isJoined = () => Services.prefs.getStringPref(TAB_LOOK, "chrome") == "chrome";
const seeThrough = () => Services.prefs.getStringPref(WINDOW_STYLE, "chrome") == "glass";
const tonesIn = (win, colour, exact, dark) => win?.gZenThemePicker?.coreTones(colour, exact, dark) ?? { frame: dark ? "#2b2c31" : "#dfe2e8" };
const darkIn = win => win?.gZenThemePicker?.isDarkMode ?? (win ?? Services.wm.getMostRecentWindow(null)).matchMedia("(prefers-color-scheme: dark)").matches;
const shownTheme = win => win?.gZenThemePicker && win.gZenWorkspaces?.getActiveWorkspaceFromCache?.()?.theme;

/** The colours in this window now (null: no window is open); `theme` is a space's (the one shown). */
export function paintNow(win, theme = shownTheme(win)) {
  const dark = darkIn(win);
  const colour = win?.gZenThemePicker?.coreThemeColor(theme) ?? "";
  const exact = !!theme?.chromeExact;
  const tones = tonesIn(win, colour, exact, dark);
  const glass = seeThrough() ? Services.prefs.getIntPref(SEE_THROUGH, ORIGINAL.glass) : 0;
  const tabStyle = tabStyleNow();
  const look = lookOf({ window: colour && tones.frame, tab: hexPref(TAB_COLOUR), glass, tabStyle }, tones, dark, isJoined());
  return { ...look, tabStyle, seed: exact ? "" : colour };
}
/** The same, for the space the Theme panel is open for. */
export const paintEdited = win => paintNow(win, win.gZenThemePicker?.workspaceBeingEdited?.theme);

/** Gives a part a colour; "" makes it match by itself. */
export function setPartColour(win, id, hex) {
  win.gZenUIManager.coreGlide();
  if (id == "tab") {
    Services.prefs.setStringPref(TAB_COLOUR, hex);
  } else if (hex) {
    win.gZenThemePicker.setSpaceColor(hex, { exact: true });
  } else {
    win.gZenThemePicker.clearSpaceColor();
  }
}

/** Fills a tab on its own, makes it glass or gives it an outline. */
export function setTabStyle(win, value) {
  win.gZenUIManager.coreGlide();
  Services.prefs.setStringPref(TAB_STYLE, value);
}

/** How much shows through a glass browser, in percent. */
export const setSeeThrough = value => Services.prefs.setIntPref(SEE_THROUGH, value);

/** Glass or Solid, in the same colours. */
export const styleOf = paint => PAINT_STYLES[paint.glass ? 0 : 1];
export function setPaintStyle(win, { glass }) {
  if (seeThrough() != glass) {
    win.gZenUIManager.coreGlide();
    win.gZenThemePicker.setGlass(glass);
  }
}

export function setPaintTheme(win, theme) {
  const paint = paintNow(win);
  const before = styleOf(paint).themes.find(item => isPaintTheme(paint, item));
  if (theme.glass) {
    setSeeThrough(theme.glass);
  }
  setPaintStyle(win, { glass: !!theme.glass });
  // A theme's own tab style goes with it; one you picked stays.
  if (theme.tabStyle || before?.tabStyle) {
    setTabStyle(win, theme.tabStyle ?? "fill");
  }
  setPartColour(win, "tab", theme.tab);
  if (theme.seed) {
    win.gZenThemePicker.setSpaceColor(theme.seed);
  } else {
    setPartColour(win, "window", theme.window);
  }
}
/** Solid, in Brave's shades of any colour. */
export const setOwnTheme = (win, hex) => setPaintTheme(win, { ...OWN_THEME, seed: hex });
export function isPaintTheme(paint, theme) {
  if (paint.glass != theme.glass || paint.tab.own != theme.tab || (theme.tabStyle && !paint.joined && theme.tabStyle != paint.tabStyle)) {
    return false;
  }
  if (theme.own) {
    return !!paint.seed && !BRAVE.some(({ seed }) => seed == paint.seed);
  }
  return theme.seed ? paint.seed == theme.seed : !paint.seed && paint.window.own == theme.window;
}

/** Writes them on a window's root (core-native-skins.css). */
export function paintBar(win, theme = shownTheme(win)) {
  const root = win.document.documentElement;
  const paint = paintNow(win, theme);
  for (const id of ["window", "tab", "row"]) {
    root.style.setProperty(`--dk-${id}-fill`, paint[id].css);
    root.style.setProperty(`--dk-${id}-ink`, paint[id].ink);
  }
  root.style.setProperty("--dk-field-tint", paint.field.css);
  root.style.setProperty("--dk-field-step", `${paint.field.step}%`);
  root.style.setProperty("--dk-tab-line", paint.tab.line ?? "transparent");
  root.toggleAttribute("core-tab-line", !!paint.tab.line);
  root.toggleAttribute("core-tab-glass", !paint.joined && paint.tabStyle == "glass");
  const glass = !!theme && seeThrough();
  root.toggleAttribute("core-glass-bar", glass);
  // A solid window has this from its own tones (ZenGradientGenerator).
  if (glass && root.hasAttribute("core-top-tabs")) {
    root.setAttribute("zen-should-be-dark-mode", paint.window.dark);
    root.style.setProperty("--toolbar-color-scheme", paint.window.dark ? "dark" : "light");
  }
  // The strip of the space shown has its own light/dark and text colour.
  const spaces = win.gZenWorkspaces;
  spaces?.workspaceElement?.(spaces.activeWorkspace)?.onGradientCacheChanged();
}

/**
 * A small drawing of a theme (core-paint.css), light or dark with the page when
 * the theme is. `redraw()` follows the tab look, and your colour.
 */
export function paintPicture(doc, win, theme) {
  const make = tag => doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
  const picture = make("span");
  picture.className = "core-paint-pic";
  picture.append(make("i"), make("b"));
  let drawn = "";
  picture.redraw = () => {
    const joined = isJoined();
    const tabStyle = theme.tabStyle ?? tabStyleNow();
    const paint = theme.own ? paintEdited(win) : null;
    const seed = theme.own ? (isPaintTheme(paint, theme) ? paint.seed : "") : theme.seed;
    const key = [joined, tabStyle, seed].join();
    if (key == drawn) {
      return;
    }
    drawn = key;
    const [look, light] = [true, false].map(dark => lookOf({ ...theme, tabStyle }, tonesIn(win, seed || theme.window, !seed, dark), dark, joined));
    for (const id of ["window", "tab", "row"]) {
      picture.style.setProperty(`--${id}`, seed ? `light-dark(${light[id].css}, ${look[id].css})` : look[id].css);
    }
    picture.style.setProperty("--line", look.tab.line ?? "transparent");
    picture.toggleAttribute("lined", !!look.tab.line);
    picture.toggleAttribute("alone", !joined);
    picture.toggleAttribute("pick", !!theme.own && !seed);
  };
  picture.redraw();
  return picture;
}
