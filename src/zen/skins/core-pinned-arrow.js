/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* The browser pinned arrow glyphs (4 Dec 2026) and the tab shown in the arrow's
 * place (28 Dec 2026, core-pinned-seat.css), shared by the window and Settings. */
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const LOOKS = [
    ["chevron", "Chevron"],
    ["caret", "Triangle"],
    ["circle", "Circle"],
  ];
  function make(look, size, weight) {
    const svg = document.createElementNS(NS, "svg");
    const box = look == "circle" ? size * 1.6 : size;
    svg.setAttribute("width", box);
    svg.setAttribute("height", box);
    svg.setAttribute("viewBox", `0 0 ${box} ${box}`);
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", weight);
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const add = (tag, attrs) => {
      const e = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      svg.append(e);
      return e;
    };
    const chev = (cx, cy, r) => add("path", { d: `M${cx - r} ${cy - r / 2} L${cx} ${cy + r / 2} L${cx + r} ${cy - r / 2}` });
    if (look == "caret") {
      add("path", { d: `M${size * 0.18} ${size * 0.34} L${size * 0.82} ${size * 0.34} L${size / 2} ${size * 0.72} Z`, fill: "currentColor" });
    } else if (look == "circle") {
      add("circle", { cx: box / 2, cy: box / 2, r: box / 2 - weight / 2 - 0.5, "stroke-opacity": 0.45 });
      chev(box / 2, box / 2 + size * 0.04, size * 0.28);
    } else {
      chev(size / 2, size / 2 + size * 0.04, size * 0.36);
    }
    return svg;
  }
  const SEATS = [
    ["tab", "Real tab"],
    ["small", "Small tab"],
    ["underline", "Underline"],
    ["pill", "Name pill"],
    ["split", "Split button"],
    ["chip", "Group chip"],
    ["dock", "Mini dock"],
    ["ring", "Ring"],
  ];
  const NAMED = ["tab", "pill", "chip"];
  // The mini dock's most icons; the one you are on is always among them.
  const DOCK_MAX = 6;
  /** Draws the tab you are on into seat. tabs: { icon, name, on } for each Essential and pinned tab. */
  function drawSeat(seat, { look, joined, tabs, arrow }) {
    const el = (tag, name) => {
      const e = document.createElementNS("http://www.w3.org/1999/xhtml", tag);
      if (name) e.className = name;
      return e;
    };
    seat.dataset.look = look;
    seat.toggleAttribute("joined", joined);
    let shown = tabs.filter(t => t.on);
    if (look == "dock") {
      const from = Math.max(0, tabs.findIndex(t => t.on) - DOCK_MAX + 1);
      shown = tabs.slice(from, from + DOCK_MAX);
    }
    const icon = t => t.icon || "chrome://global/skin/icons/defaultFavicon.svg";
    const old = seat.querySelector(".core-seat-face:not(.core-seat-gone)");
    const items = [...(old?.querySelectorAll(".core-seat-tab") ?? [])];
    const lit = shown.findIndex(t => t.on);
    if (look == "dock" && old?.querySelector(".core-seat-light") && items.length == shown.length && items.every((item, i) => item.tab == shown[i].tab)) {
      // The same icons: the light slides from one to the other.
      items.forEach((item, i) => {
        item.toggleAttribute("on", shown[i].on);
        item.title = shown[i].name;
        if (item.firstChild.getAttribute("src") != icon(shown[i])) {
          item.firstChild.src = icon(shown[i]);
        }
      });
      old.style.setProperty("--at", lit);
      return;
    }
    const face = el("span", "core-seat-face");
    face.append(
      ...shown.map(t => {
        const item = el("span", "core-seat-tab");
        item.toggleAttribute("on", t.on);
        item.title = t.name;
        item.tab = t.tab; // its right-click menu acts on this tab
        const img = el("img");
        img.alt = "";
        img.decoding = "sync";
        img.src = icon(t);
        item.append(img);
        return item;
      })
    );
    if (NAMED.includes(look)) {
      const name = el("span", "core-seat-name");
      name.textContent = shown[0].name;
      face.append(name);
    }
    if (old) {
      old.replaceWith(face);
    } else {
      seat.prepend(face);
    }
    const tip = seat.querySelector(".core-seat-arrow") ?? el("span", "core-seat-arrow");
    if (look == "dock") {
      face.style.setProperty("--at", lit);
      face.prepend(el("span", "core-seat-light"));
      tip.remove();
      return;
    }
    tip.replaceChildren(arrow);
    if (!tip.isConnected) {
      seat.append(tip);
    }
  }
  window.CorePinnedSeat = drawSeat;
  window.CorePinnedSeatLooks = SEATS;
  window.CorePinnedArrowSVG = make;
  window.CorePinnedArrowLooks = LOOKS;
})();
