/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The browser's colour picker: a colour pad, a hue slider, ready-made colours,
 * a hex box and the screen eyedropper (core-paint.css). Settings opens it at a
 * button, the Theme panel shows it in place.
 */
const PRESET_COLORS = [
  "#1f2a6b", "#3139fb", "#00c7f3", "#34e895", "#107a00",
  "#ffd335", "#ff994e", "#f53714", "#c0009f", "#111111",
  "#ffffff", "#f3fccd", "#e9f7a8", "#0a5a5f", "#5c4dff",
  "#ff5fa2", "#7a1f3d", "#ffd166", "#8d99ae", "#2b2d42",
];

function hexToHsv(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    h = max == r ? ((g - b) / d) % 6 : max == g ? (b - r) / d + 2 : (r - g) / d + 4;
  }
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}

function hsvToHex({ h, s, v }) {
  const f = n => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return "#" + [f(5), f(3), f(1)].map(x => x.toString(16).padStart(2, "0")).join("");
}

/** The macOS screen eyedropper, if this build has it. */
function screenSampler() {
  try {
    const dock = Cc["@mozilla.org/widget/macdocksupport;1"]?.getService(Ci.nsIMacDockSupport);
    return typeof dock?.sampleScreenColor == "function" ? dock : null;
  } catch {
    return null;
  }
}

/**
 * The picker, on `value` (a #hex). `finish()` before taking `panel` away;
 * `sampling` while the eyedropper is out, when a click elsewhere picks a colour.
 *
 * onChange(hex) runs at most once a frame while the colour moves; keep it
 * light. onDone(hex), if given, runs once the colour settles (mouse up, a
 * ready-made colour, a typed hex, or closing): do the heavy work there.
 */
export function colorPicker(doc, value, onChange, onDone = null) {
  const win = doc.defaultView;
  const el = (tag, props, ...children) => {
    const node = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
    for (const [name, content] of Object.entries(props)) {
      node.setAttribute(name, content);
    }
    node.append(...children);
    return node;
  };
  let hsv = hexToHsv(/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000");
  const pad = el("div", { class: "ba-cp-pad" });
  const dot = el("span", { class: "ba-cp-dot" });
  pad.append(dot);
  const hue = el("div", { class: "ba-cp-hue" });
  const hueThumb = el("span", { class: "ba-cp-thumb" });
  hue.append(hueThumb);
  const presets = el("div", { class: "ba-cp-presets" });
  const chip = el("span", { class: "ba-cp-chip" });
  const hex = el("input", { type: "text", maxlength: "7", spellcheck: "false", "aria-label": "Hex colour" });
  const hexRow = el("div", { class: "ba-cp-hex" }, chip, hex);
  const panel = el("div", { class: "ba-cp", role: "dialog", "aria-label": "Colour" },
    pad, hue, presets, hexRow);
  // Set while the eyedropper is out, so clicking elsewhere does not close us.
  let sampling = false;

  let frame = 0;
  let settled = hsvToHex(hsv);
  const done = () => {
    const color = hsvToHex(hsv);
    if (color != settled) {
      settled = color;
      onDone?.(color);
    }
  };
  const paint = (emit = true) => {
    const color = hsvToHex(hsv);
    panel.style.setProperty("--hue", Math.round(hsv.h));
    panel.style.setProperty("--current", color);
    dot.style.left = `${hsv.s * 100}%`;
    dot.style.top = `${(1 - hsv.v) * 100}%`;
    hueThumb.style.left = `${(hsv.h / 360) * 100}%`;
    if (doc.activeElement !== hex) {
      hex.value = color.toUpperCase();
    }
    if (emit) {
      onChange(color);
    }
  };
  // A mouse sends many moves per frame: only the last one each frame counts.
  const dragOn = (target, move) => {
    target.addEventListener("pointerdown", e => {
      e.preventDefault();
      target.setPointerCapture(e.pointerId);
      move(e);
      let latest = null;
      const onMove = ev => {
        latest = ev;
        frame ||= win.requestAnimationFrame(() => {
          frame = 0;
          if (latest) {
            move(latest);
            latest = null;
          }
        });
      };
      const onUp = ev => {
        target.removeEventListener("pointermove", onMove);
        target.removeEventListener("pointerup", onUp);
        target.removeEventListener("lostpointercapture", onUp);
        win.cancelAnimationFrame(frame);
        frame = 0;
        if (latest && ev.type == "pointerup") {
          move(latest);
        }
        latest = null;
        done();
      };
      target.addEventListener("lostpointercapture", onUp);
      target.addEventListener("pointermove", onMove);
      target.addEventListener("pointerup", onUp);
    });
  };
  const clamp = x => Math.max(0, Math.min(1, x));
  dragOn(pad, e => {
    const r = pad.getBoundingClientRect();
    hsv = { ...hsv, s: clamp((e.clientX - r.left) / r.width), v: 1 - clamp((e.clientY - r.top) / r.height) };
    paint();
  });
  dragOn(hue, e => {
    const r = hue.getBoundingClientRect();
    hsv = { ...hsv, h: clamp((e.clientX - r.left) / r.width) * 359.9 };
    paint();
  });
  for (const color of PRESET_COLORS) {
    const b = el("button", { type: "button", title: color.toUpperCase(), "aria-label": color });
    b.style.background = color;
    b.addEventListener("click", () => {
      hsv = hexToHsv(color);
      paint();
      done();
    });
    presets.append(b);
  }
  hex.addEventListener("input", () => {
    let v = hex.value.trim();
    if (!v.startsWith("#")) {
      v = "#" + v;
    }
    if (/^#[0-9a-f]{6}$/i.test(v)) {
      hsv = hexToHsv(v.toLowerCase());
      paint();
      done();
    }
  });
  hex.addEventListener("keydown", e => {
    if (e.key == "Enter") {
      hex.blur();
    }
  });

  // The eyedropper: the macOS one, with its loupe, so it picks from
  // anywhere on screen (the wallpaper, the Dock, other apps, pages).
  const dock = screenSampler();
  if (dock) {
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M10.2 2.6a1.9 1.9 0 0 1 2.7 2.7l-1.4 1.4.6.6-1.1 1.1-3.8-3.8 1.1-1.1.6.6zM7.9 5.9l-5 5V13h2.1l5-5");
    svg.append(path);
    const dropper = el("button", { type: "button", class: "ba-cp-eyedropper", title: "Pick a colour from the screen", "aria-label": "Pick a colour from the screen" }, svg);
    dropper.addEventListener("click", () => {
      if (sampling) {
        return;
      }
      sampling = true;
      dropper.setAttribute("sampling", "");
      dock.sampleScreenColor(picked => {
        // The click that picked the colour may land on this window.
        win.setTimeout(() => {
          sampling = false;
          dropper.removeAttribute("sampling");
        }, 100);
        if (/^#[0-9a-f]{6}$/i.test(picked) && panel.isConnected) {
          hsv = hexToHsv(picked.toLowerCase());
          paint();
          done();
        }
      });
    });
    hexRow.append(dropper);
  }
  paint(false);
  return {
    panel,
    get sampling() {
      return sampling;
    },
    finish() {
      win.cancelAnimationFrame(frame);
      done();
    },
  };
}
