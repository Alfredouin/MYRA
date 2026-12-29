/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The Theme panel with tabs on top (right-click > Theme, the Library's spaces):
 * the same colours as Settings > Tabs > Colour. What it reads and writes is in
 * CorePaint; its look in core-paint.css.
 */
import { colorPicker } from "chrome://browser/content/zen-components/CoreColorPicker.sys.mjs";
import {
  ORIGINAL, PAINT_COLOURS, PAINT_PREFS, PAINT_STYLES, PARTS, TAB_LOOK, TAB_STYLES,
  isPaintTheme, paintEdited, paintPicture, setOwnTheme, setPaintStyle, setPaintTheme, setPartColour, setSeeThrough, setTabStyle, styleOf, wordsOf,
} from "chrome://browser/content/zen-components/CorePaint.sys.mjs";

const SCHEME = "zen.view.window.scheme";
const SCHEMES = [[1, "Light"], [0, "Dark"], [2, "Automatic"]];

/** Opens it at `anchor`, or under the address row; `closed` runs when it goes. */
export function openPaintPanel(win, { event, anchor, closed }) {
  const doc = win.document;
  doc.getElementById("core-paint-panel")?.hidePopup();
  const el = (tag, props = {}, ...children) => {
    const node = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
    const { text, onclick, ...attributes } = props;
    for (const [name, value] of Object.entries(attributes)) {
      node.setAttribute(name, value);
    }
    if (text) {
      node.textContent = text;
    }
    if (onclick) {
      node.addEventListener("click", onclick);
    }
    node.append(...children);
    return node;
  };
  const mark = (button, on) => button.setAttribute("aria-checked", String(on));
  const row = (name, ...controls) => el("div", { class: "cpp-row" }, el("b", { text: name }), ...controls);
  let picker = null;
  const closePicker = () => {
    picker?.finish();
    picker?.panel.remove();
    picker = null;
  };
  /** Any colour, picked under `line`; a second click closes it. */
  const pickUnder = (line, value, pick) => {
    const open = picker?.line == line;
    closePicker();
    if (!open) {
      picker = Object.assign(colorPicker(doc, value, pick), { line });
      line.after(picker.panel);
    }
  };
  const schemes = SCHEMES.map(([value, label]) => [value, el("button", { role: "radio", text: label, onclick: () => Services.prefs.setIntPref(SCHEME, value) })]);
  const styles = PAINT_STYLES.map(style => [style, el("button", { role: "radio", text: style.label, onclick: () => { closePicker(); setPaintStyle(win, style); } })]);
  const themes = PAINT_STYLES.flatMap(style => style.themes).map(theme => [theme, el("button", { class: "cpp-theme", role: "radio", onclick: () => {
    if (theme.own) {
      pickUnder(themeRow, paintEdited(win).seed || "#2f6fe0", hex => setOwnTheme(win, hex));
      return;
    }
    closePicker();
    setPaintTheme(win, theme);
  } }, paintPicture(doc, win, theme), el("span", { text: theme.label }))]);
  const themeRow = row("Themes", el("div", { class: "cpp-themes", role: "radiogroup" }, ...themes.map(([, card]) => card)));
  const tabStyles = TAB_STYLES.map(({ value, label }) => [value, el("button", { role: "radio", text: label, onclick: () => { closePicker(); setTabStyle(win, value); } })]);
  const tabStyle = row("Tab style", el("div", { class: "cpp-seg", role: "radiogroup" }, ...tabStyles.map(([, button]) => button)));
  const colours = PARTS.map(part => {
    const { id } = part;
    const pick = hex => setPartColour(win, id, hex);
    const choose = hex => {
      closePicker();
      pick(hex);
    };
    const none = el("button", { class: "cpp-none", role: "radio", text: "Automatic", onclick: () => choose("") });
    const dots = PAINT_COLOURS.map(({ value, label }) => [value, el("button", { class: "cpp-dot", role: "radio", style: `--c: ${value}`, title: label, "aria-label": label, onclick: () => choose(value) })]);
    const own = el("button", { class: "cpp-dot cpp-own", role: "radio", title: "Any colour", "aria-label": "Any colour", onclick: () => pickUnder(line, paintEdited(win)[id].hex, pick) });
    const line = row(part.label, el("div", { class: "cpp-dots", role: "radiogroup" }, none, ...dots.map(([, dot]) => dot), own));
    const show = paint => {
      const now = paint[id];
      line.firstChild.textContent = wordsOf(part, paint).label;
      mark(none, !now.own);
      dots.forEach(([value, dot]) => mark(dot, value == now.own));
      const ready = !now.own || dots.some(([value]) => value == now.own);
      mark(own, !ready);
      own.style.setProperty("--c", ready ? "transparent" : now.own);
    };
    return { line, show };
  });
  const slider = el("input", { type: "range", min: 10, max: 100, "aria-label": "See-through" });
  const amount = el("span");
  slider.addEventListener("input", () => setSeeThrough(Number(slider.value)));
  const through = row("See-through", slider, amount);
  const original = el("button", { class: "cpp-none", text: "Back to original", onclick: () => { closePicker(); setPaintTheme(win, ORIGINAL); } });
  const controls = el("div", { class: "cpp-controls" },
    row("Style", el("div", { class: "cpp-seg", role: "radiogroup" }, ...styles.map(([, button]) => button))),
    themeRow, colours[0].line, tabStyle, colours[1].line,
    through, original);
  // A skin paints the whole bar itself.
  const skinned = el("p", { text: "A skin is on, and it has its own colours. Turn it off in Settings > Appearance > Skins to paint your browser." });

  const panel = doc.createXULElement("panel");
  panel.id = "core-paint-panel";
  panel.setAttribute("type", "arrow");
  panel.setAttribute("noautofocus", "true");
  panel.append(el("div", { class: "cpp" },
    el("header", {}, el("h2", { text: "Theme" }), el("div", { class: "cpp-seg", role: "radiogroup" }, ...schemes.map(([, button]) => button))),
    controls, skinned));

  function sync() {
    const paint = paintEdited(win);
    const scheme = Services.prefs.getIntPref(SCHEME, 2);
    const skin = !!Services.prefs.getStringPref("core.skin", "");
    controls.hidden = skin;
    skinned.hidden = !skin;
    schemes.forEach(([value, button]) => mark(button, value == scheme));
    const style = styleOf(paint);
    styles.forEach(([item, button]) => mark(button, item == style));
    themes.forEach(([theme, card]) => {
      card.hidden = !style.themes.includes(theme);
      mark(card, isPaintTheme(paint, theme));
      card.firstChild.redraw();
    });
    tabStyle.hidden = paint.joined;
    tabStyles.forEach(([value, button]) => mark(button, value == paint.tabStyle));
    colours.forEach(({ show }) => show(paint));
    through.hidden = !paint.glass;
    slider.value = paint.glass;
    amount.textContent = `${paint.glass}%`;
  }
  const watched = [...PAINT_PREFS, TAB_LOOK, SCHEME, "core.skin"];
  watched.forEach(pref => Services.prefs.addObserver(pref, sync));
  // Every repaint of a space, in any window.
  Services.obs.addObserver(sync, "core-space-colors");
  panel.addEventListener("popuphidden", hidden => {
    if (hidden.target != panel) {
      return;
    }
    closePicker();
    watched.forEach(pref => Services.prefs.removeObserver(pref, sync));
    Services.obs.removeObserver(sync, "core-space-colors");
    panel.remove();
    closed();
  });
  sync();
  doc.getElementById("mainPopupSet").append(panel);
  if (anchor) {
    panel.openPopup(anchor, { position: "bottomleft topleft", triggerEvent: event });
  } else {
    const docked = doc.documentElement.hasAttribute("core-docked-bar");
    panel.openPopup(doc.getElementById(docked ? "nav-bar" : "TabsToolbar"), { position: "bottomright topright", x: -12, y: 6, triggerEvent: event });
  }
}
