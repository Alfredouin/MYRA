/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";
var { BRAND_NAME } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreBrand.sys.mjs");

/*
 * Easel, built like Arc's Easel: a page 1000 points wide that
 * fills the window width and grows downwards. Every object's frame is a
 * fraction of that width, so the Easel looks the same at any size. Saved as
 * <profile>/core-easels/<id>.json in the same shape as Arc's own Easel
 * export (easel.json).
 */
(() => {
  const $ = id => document.getElementById(id);
  const EASEL_POINTS = 1000;
  const ID = new URLSearchParams(location.search).get("id");
  // Opened out of sight by the Library (to draw its picture or make a PDF):
  // closing it must not count as an edit.
  const QUIET = ["picture", "quiet"].some(key => new URLSearchParams(location.search).has(key));
  const DIR = () => PathUtils.join(PathUtils.profileDir, "core-easels");
  const FILE = id => PathUtils.join(DIR(), `${id}.json`);
  const SNAP_PX = 5;
  const UNDO_LIMIT = 200;
  const CLIP_PREFIX = "core-easel-objects:";

  // Font families and paragraph styles: [size in points, weight].
  const TEXT_PARAMS = {
    clean: {
      family: '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
      lineHeight: 1.2,
      styles: { ultra: [80, "800"], h0: [60, "800"], h1: [44, "800"], h2: [24, "bold"], body: [15, "normal"] },
    },
    hip: {
      family: '"Inter", -apple-system, BlinkMacSystemFont, sans-serif',
      lineHeight: 1.28,
      styles: { ultra: [80, "900"], h0: [60, "900"], h1: [44, "900"], h2: [21, "bold"], body: [18, "normal"] },
    },
    fancy: {
      family: '"EB Garamond", Garamond, "Iowan Old Style", Georgia, serif',
      lineHeight: 1.32,
      styles: { ultra: [80, "normal"], h0: [60, "normal"], h1: [48, "normal"], h2: [28, "normal"], body: [16, "normal"] },
    },
    mono: {
      family: '"Space Mono", ui-monospace, Menlo, monospace',
      lineHeight: 1.48,
      styles: { ultra: [80, "bold"], h0: [60, "bold"], h1: [44, "bold"], h2: [24, "bold"], body: [15, "normal"] },
    },
  };
  const FAMILY_LABELS = [
    ["clean", "Aa", "System"],
    ["hip", "Aa", "Hip"],
    ["fancy", "Aa", "Fancy"],
    ["mono", "Aa", "Mono"],
  ];
  const SIZE_LABELS = [
    ["body", "Body"],
    ["h2", "H2"],
    ["h1", "H1"],
    ["h0", "H0"],
  ];
  const COLORS = [
    "black", "gray", "pink", "red", "yellow", "lightGreen",
    "darkGreen", "lightBlue", "darkBlue", "purple", "white",
  ];
  const DEFAULT_SHAPE_COLORS = {
    rectangle: "lightGreen",
    circle: "red",
    triangle: "yellow",
    arrow: "lightBlue",
    line: "lightBlue",
    freehand: "black",
  };

  const ICONS = {
    pointer: '<path d="M6 3.5l9.5 7.2-4.4.8 2.5 5-2 1-2.5-5.1L6 15.6z"/>',
    image: '<rect x="3.5" y="3.5" width="13" height="13" rx="2.5"/><circle cx="7.6" cy="7.6" r="1.3"/><path d="M4 14.6l4.2-4 3 2.6 1.8-1.4 3.4 3"/>',
    text: '<path d="M10 3.5L4.6 16.5M10 3.5l5.4 13M6.6 12h6.8"/>',
    circle: '<circle cx="10" cy="10" r="6.4"/>',
    rectangle: '<rect x="4" y="4" width="12" height="12" rx="0.5"/>',
    arrow: '<path d="M4.5 15.5L15.5 4.5M9 4.5h6.5V11"/>',
    freehand: '<path d="M5 12.5c2.2-4.6 4.2-7 5.3-6.3 1.3.8-2.6 6.4-1.2 7.3 1.1.7 2.4-3.4 3.9-3 1 .3-.2 2.6.8 2.9.6.2 1.3-.8 2.2-1.9"/>',
    capture: '<rect x="3.5" y="3.5" width="10" height="10" rx="2.4"/><rect x="6.5" y="6.5" width="10" height="10" rx="2.4" style="fill: var(--tray)"/><path d="M11.5 9.3v4.4M9.3 11.5h4.4"/>',
    more: '<circle cx="5" cy="10" r="1.1"/><circle cx="10" cy="10" r="1.1"/><circle cx="15" cy="10" r="1.1"/>',
    trash: '<path d="M4.5 6h11M8 6V4.5h4V6M6 6l.8 10h6.4L14 6"/>',
    front: '<rect x="7" y="7" width="9" height="9" rx="1.5"/><path d="M13 4H5.5A1.5 1.5 0 0 0 4 5.5V13"/>',
    fill: '<path d="M5 9l5-5 6 6-5 5z"/><path d="M15.5 13.5c.8 1.1 1.2 1.9 1.2 2.4a1.2 1.2 0 0 1-2.4 0c0-.5.4-1.3 1.2-2.4z"/>',
    // Layout tools (10.23 recording).
    alignLeft: '<path d="M4 3.5v13"/><rect x="6.5" y="5.5" width="9" height="3" rx="1"/><rect x="6.5" y="11.5" width="5.5" height="3" rx="1"/>',
    alignCenter: '<path d="M10 3.5v13"/><rect x="5" y="5.5" width="10" height="3" rx="1"/><rect x="7" y="11.5" width="6" height="3" rx="1"/>',
    alignRight: '<path d="M16 3.5v13"/><rect x="4.5" y="5.5" width="9" height="3" rx="1"/><rect x="8" y="11.5" width="5.5" height="3" rx="1"/>',
    alignTop: '<path d="M3.5 4h13"/><rect x="5.5" y="6.5" width="3" height="9" rx="1"/><rect x="11.5" y="6.5" width="3" height="5.5" rx="1"/>',
    alignMiddle: '<path d="M3.5 10h13"/><rect x="5.5" y="5" width="3" height="10" rx="1"/><rect x="11.5" y="7" width="3" height="6" rx="1"/>',
    alignBottom: '<path d="M3.5 16h13"/><rect x="5.5" y="4.5" width="3" height="9" rx="1"/><rect x="11.5" y="8" width="3" height="5.5" rx="1"/>',
    spreadH: '<path d="M3.5 4v12M16.5 4v12"/><rect x="8.5" y="6.5" width="3" height="7" rx="1"/>',
    spreadV: '<path d="M4 3.5h12M4 16.5h12"/><rect x="6.5" y="8.5" width="7" height="3" rx="1"/>',
    sameSize: '<rect x="3.5" y="5" width="5.5" height="10" rx="1.2"/><rect x="11" y="5" width="5.5" height="10" rx="1.2"/>',
    grid: '<rect x="3.5" y="3.5" width="5" height="5" rx="1"/><rect x="11.5" y="3.5" width="5" height="5" rx="1"/><rect x="3.5" y="11.5" width="5" height="5" rx="1"/><rect x="11.5" y="11.5" width="5" height="5" rx="1"/>',
    replace: '<rect x="3.5" y="5" width="10" height="9" rx="2"/><path d="M5 12l2.6-2.4 2 1.7 1.4-1 2 1.8"/><path d="M13 3.5h3.5V7M16.5 3.5l-4 4"/>',
    centerPage: '<rect x="2.5" y="4" width="15" height="12" rx="2"/><rect x="7" y="7.5" width="6" height="5" rx="1"/><path d="M10 4v2M10 14v2"/>',
  };
  const OPEN_ICON = "M5 3h8v8h-2V6.4l-6.3 6.3-1.4-1.4L9.6 5H5z";
  const svgIcon = name =>
    `<svg viewBox="0 0 20 20" aria-hidden="true">${ICONS[name]}</svg>`;

  const TOOLS = [
    ["pointer", "Select", "V"],
    ["image", "Image", "I"],
    ["text", "Text", "T"],
    ["circle", "Ellipse", "O"],
    ["rectangle", "Rectangle", "R"],
    ["arrow", "Arrow", "A"],
    ["freehand", "Draw", "P"],
    null,
    ["capture", "Capture a Tab", "C"],
  ];

  /* ------------------------------------------------------------------ */

  function topWindow() {
    try {
      return window.browsingContext.topChromeWindow;
    } catch (e) {
      return null;
    }
  }

  function newId() {
    return Services.uuid.generateUUID().toString().slice(1, -1);
  }

  function theme() {
    let scheme = 2;
    try {
      scheme = Services.prefs.getIntPref("zen.view.window.scheme", 2);
    } catch (e) {}
    document.documentElement.style.colorScheme =
      scheme == 0 ? "dark" : scheme == 1 ? "light" : "light dark";
  }

  function el(tag, className, attrs = {}) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    for (const [k, v] of Object.entries(attrs)) {
      if (k == "text") {
        node.textContent = v;
      } else {
        node.setAttribute(k, v);
      }
    }
    return node;
  }

  function svg(tag, attrs = {}) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
    return node;
  }

  function hostname(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch (e) {
      return url || "";
    }
  }

  function safeURL(url) {
    try {
      const u = new URL(url);
      return ["http:", "https:", "mailto:"].includes(u.protocol) ? u.href : "";
    } catch (e) {
      return "";
    }
  }

  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function loadImage(src) {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  /* ------------------------------------------------------------------ */
  /* The Easel                                                            */
  /* ------------------------------------------------------------------ */

  const paper = $("paper");
  const scroller = $("scroller");
  const titleInput = $("title");

  let doc = null;
  let fresh = false;
  let tool = "pointer";
  let selection = new Set();
  let arranging = null; // { columns, gap (points), before } while arranging as a grid
  let canvasPanel = null; // Easel options > Canvas
  let undoStack = [];
  let redoStack = [];
  let saveTimer = 0;
  let editing = null;
  let drag = null;
  let zoom = 1;
  let titleSelected = false;
  const nodes = new Map(); // object id -> element
  const page = $("page");
  const titleBox = $("title-box");

  const W = () => paper.clientWidth || 1;
  const PT = () => W() / EASEL_POINTS;

  async function load() {
    try {
      doc = await IOUtils.readJSON(FILE(ID));
    } catch (e) {}
    if (!doc) {
      fresh = true;
      doc = {
        id: ID,
        title: "",
        palette: "chill",
        created: Date.now(),
        edited: Date.now(),
        objects: [],
      };
    }
    doc.objects ??= [];
    doc.palette ??= "chill";
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 400);
  }

  async function save({ pictureOnly = false } = {}) {
    clearTimeout(saveTimer);
    if (!pictureOnly) {
      doc.edited = Date.now();
    }
    try {
      doc.thumbnail = await renderImage(480, 300);
    } catch (e) {}
    try {
      await IOUtils.makeDirectory(DIR(), { ignoreExisting: true });
      await IOUtils.writeJSON(FILE(ID), doc);
      Services.obs.notifyObservers(null, "core-easels-changed", ID);
    } catch (e) {
      console.error("Easel: save", e);
    }
  }

  // Undo covers the items and the title (its text and style).
  function snapshot() {
    return JSON.stringify({ objects: doc.objects, title: doc.title ?? "", titleStyle: doc.titleStyle ?? null });
  }

  function pushUndo() {
    undoStack.push(snapshot());
    if (undoStack.length > UNDO_LIMIT) {
      undoStack.shift();
    }
    redoStack = [];
  }

  function restore(json) {
    const state = JSON.parse(json);
    if (Array.isArray(state)) {
      doc.objects = state;
    } else {
      doc.objects = state.objects;
      doc.title = state.title;
      doc.titleStyle = state.titleStyle ?? undefined;
      titleInput.value = doc.title || "";
      document.title = doc.title || "Untitled Easel";
      applyTitleStyle();
    }
    selection = new Set([...selection].filter(id => objectById(id)));
    renderAll();
    scheduleSave();
  }

  function undo() {
    if (undoStack.length) {
      redoStack.push(snapshot());
      restore(undoStack.pop());
    }
  }

  function redo() {
    if (redoStack.length) {
      undoStack.push(snapshot());
      restore(redoStack.pop());
    }
  }

  const objectById = id => doc.objects.find(o => o.id == id);
  const maxZ = () => doc.objects.reduce((m, o) => Math.max(m, o.zIndex ?? 0), 0);

  /* ---- layout ------------------------------------------------------ */

  function updateScale() {
    document.documentElement.style.setProperty("--pt", `${PT()}px`);
    const bottom = Math.max(
      0.25,
      ...doc.objects.map(o => o.frame.y + o.frame.height)
    );
    // At least as tall as the window, so you can draw anywhere you see.
    const visible = scroller.clientHeight - paper.offsetTop - 8;
    paper.style.height = `${Math.max((bottom + 0.25) * W(), visible)}px`;
    // Things sticking out past the sides: room to scroll to them, without
    // moving what you see now.
    const minX = 0; // (endless canvas: room on every side already)
    void Math.min;
    const maxX = 1;
    const outLeft = minX < 0 ? `${Math.ceil(-minX * W()) + 24}px` : "0px";
    const outRight = maxX > 1 ? `${Math.ceil((maxX - 1) * W()) + 24}px` : "0px";
    const root = document.documentElement.style;
    if (root.getPropertyValue("--out-left") != outLeft || root.getPropertyValue("--out-right") != outRight) {
      const before = page.getBoundingClientRect().left;
      root.setProperty("--out-left", outLeft);
      root.setProperty("--out-right", outRight);
      scroller.scrollLeft += page.getBoundingClientRect().left - before;
    }
    for (const object of doc.objects) {
      const node = nodes.get(object.id);
      if (node) {
        place(node, object.frame);
        if (object.content.type == "text") {
          fitText(node.firstChild, object);
        }
      }
    }
    positionHandles();
    positionObjectMenu();
    fitTitle();
  }

  function place(node, frame) {
    const w = W();
    node.style.left = `${frame.x * w}px`;
    node.style.top = `${frame.y * w}px`;
    node.style.width = `${frame.width * w}px`;
    node.style.height = `${frame.height * w}px`;
  }

  /* ---- rendering --------------------------------------------------- */

  function renderAll() {
    paper.textContent = "";
    nodes.clear();
    for (const object of [...doc.objects].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))) {
      paper.append(renderObject(object));
    }
    updateScale();
    showSelection();
  }

  function renderObject(object, { appear = false } = {}) {
    const node = el("div", "object");
    node.dataset.id = object.id;
    node.style.zIndex = object.zIndex ?? 0;
    if (appear) {
      node.classList.add("appearing");
      node.addEventListener("animationend", () => node.classList.remove("appearing"), { once: true });
    }
    const c = object.content;
    node.classList.toggle(
      "is-line",
      c.type == "shape" && ["arrow", "line", "freehand"].includes(c.kind)
    );
    node.append(renderContent(object));
    nodes.set(object.id, node);
    place(node, object.frame);
    if (c.type == "text") {
      requestAnimationFrame(() => fitText(node.firstChild, object));
    }
    return node;
  }

  function rerender(object) {
    const old = nodes.get(object.id);
    const node = renderObject(object);
    if (old) {
      old.replaceWith(node);
    } else {
      paper.append(node);
    }
    if (selection.has(object.id)) {
      node.classList.add("selected");
    }
  }

  function renderContent(object) {
    const c = object.content;
    switch (c.type) {
      case "text":
        return renderText(c);
      case "shape":
        return renderShape(c, object.frame);
      case "image":
        if (!c.src) {
          return el("div", "placeholder", { text: c.altText || "Image unavailable" });
        }
        return el("img", "image", { src: c.src, alt: c.altText || "", draggable: "false" });
      case "webCard":
        return renderWebCard(c);
      case "link":
        return renderLink(c);
    }
    return el("div", "placeholder", { text: "Unsupported object" });
  }

  function textStyle(c) {
    const params = TEXT_PARAMS[c.fontFamily] || TEXT_PARAMS.clean;
    const [size, weight] = params.styles[c.paragraphStyle] || params.styles.body;
    return { params, size, weight };
  }

  function renderText(c) {
    const { params, size, weight } = textStyle(c);
    const node = el("div", "text", { "data-placeholder": "Type something" });
    node.style.fontFamily = params.family;
    node.style.fontWeight = weight;
    node.style.lineHeight = params.lineHeight;
    node.style.textAlign = (c.paragraphStyle ?? "body") == "body" ? "left" : "center";
    node.style.fontSize = `${size * TEXT_SCALE}px`;
    if (c.color && c.color != "black") {
      node.style.color = `var(--easel-${c.color})`;
    }
    node.textContent = c.string ?? "";
    return node;
  }

  // Text boxes keep their frame; text that would overflow gets smaller.
  /**
   * Text is laid out once at the Easel's own size (1 point = 1 pixel) and
   * then scaled to the page, like a picture. So it wraps the same way at
   * every zoom and window size, and things placed on it (a highlight, an
   * arrow) stay on the same words.
   */
  // Goes up when fonts arrive: every text is fitted again with them.
  let fontEpoch = 0;
  // Pixels per Easel point that text is laid out at: about what a page is at
  // 100% in a usual window, so it wraps just as it did when it was written.
  const TEXT_SCALE = 1.34;

  function layoutText(node, object) {
    node.style.width = `${object.frame.width * EASEL_POINTS * TEXT_SCALE}px`;
    node.style.height = `${object.frame.height * EASEL_POINTS * TEXT_SCALE}px`;
    node.style.paddingInline = `${5 * TEXT_SCALE}px`;
    node.style.transform = `scale(${PT() / TEXT_SCALE})`;
  }

  function fitText(node, object) {
    if (!node || object.content.type != "text") {
      return;
    }
    layoutText(node, object);
    if (node.isContentEditable) {
      return;
    }
    const { size } = textStyle(object.content);
    // Fitted once for this text and box; zooming only scales it.
    const key = [fontEpoch, object.content.string, object.content.fontFamily, object.content.paragraphStyle, object.frame.width, object.frame.height].join("|");
    if (node.dataset.fit == key) {
      return;
    }
    node.dataset.fit = key;
    node.style.fontSize = `${size * TEXT_SCALE}px`;
    const maxHeight = node.clientHeight + size * 0.11 * TEXT_SCALE;
    if (node.scrollHeight <= maxHeight) {
      return;
    }
    let low = 0;
    let high = size;
    let fit = size;
    while (high - low > 0.2) {
      const mid = (low + high) / 2;
      node.style.fontSize = `${mid * TEXT_SCALE}px`;
      if (node.scrollHeight > maxHeight) {
        high = mid;
      } else {
        low = mid;
        fit = mid;
      }
    }
    node.style.fontSize = `${fit * TEXT_SCALE}px`;
  }

  function shapeColor(c) {
    return c.color || DEFAULT_SHAPE_COLORS[c.kind] || "black";
  }

  function arrowPath(arrow, w, h) {
    const start = { x: arrow.start.x * w, y: arrow.start.y * h };
    const end = { x: arrow.end.x * w, y: arrow.end.y * h };
    const back = { x: start.x - end.x, y: start.y - end.y };
    const len = Math.hypot(back.x, back.y) || 1;
    const flare = Math.min(32, 0.3 * len) / len;
    const f = { x: back.x * flare, y: back.y * flare };
    const rot = (p, r) => ({
      x: p.x * Math.cos(r) - p.y * Math.sin(r),
      y: p.x * Math.sin(r) + p.y * Math.cos(r),
    });
    const n1 = rot(f, Math.PI / 4);
    const n2 = rot(f, -Math.PI / 4);
    return `M${start.x},${start.y} L${end.x},${end.y} M${end.x + n1.x},${end.y + n1.y} L${end.x},${end.y} L${end.x + n2.x},${end.y + n2.y}`;
  }

  function smoothPath(points) {
    if (!points.length) {
      return "";
    }
    let d = `M${points[0].x},${points[0].y}`;
    if (points.length == 1) {
      return d + ` L${points[0].x + 0.01},${points[0].y}`;
    }
    for (let i = 1; i < points.length - 1; i++) {
      const mx = (points[i].x + points[i + 1].x) / 2;
      const my = (points[i].y + points[i + 1].y) / 2;
      d += ` Q${points[i].x},${points[i].y} ${mx},${my}`;
    }
    const last = points.at(-1);
    return d + ` L${last.x},${last.y}`;
  }

  function renderShape(c, frame) {
    const w = Math.max(frame.width * EASEL_POINTS, 0.01);
    const h = Math.max(frame.height * EASEL_POINTS, 0.01);
    const color = shapeColor(c);
    const paint = `var(--easel-${color})`;
    const stroke = color == "white" ? "var(--easel-white-stroke)" : paint;
    const root = svg("svg", { class: "shape", viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: "none" });
    const strokeAttrs = {
      stroke,
      "stroke-width": 2.5,
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
      "vector-effect": "non-scaling-stroke",
    };
    const fillOpacity = c.fill === false ? 0 : 0.75;
    let main;
    switch (c.kind) {
      case "rectangle":
        main = svg("rect", { width: w, height: h, fill: paint, "fill-opacity": fillOpacity, ...strokeAttrs });
        break;
      case "circle":
        main = svg("ellipse", { cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2, fill: paint, "fill-opacity": fillOpacity, ...strokeAttrs });
        break;
      case "triangle":
        main = svg("polygon", { points: `${w / 2},0 ${w},${h} 0,${h}`, fill: paint, "fill-opacity": fillOpacity, ...strokeAttrs });
        break;
      case "line":
        main = svg("path", { d: `M${c.arrow.start.x * w},${c.arrow.start.y * h} L${c.arrow.end.x * w},${c.arrow.end.y * h}`, fill: "none", ...strokeAttrs });
        break;
      case "arrow":
        main = svg("path", { d: arrowPath(c.arrow, w, h), fill: "none", ...strokeAttrs });
        break;
      case "freehand":
        main = svg("path", { d: smoothPath((c.points || []).map(p => ({ x: p.x * w, y: p.y * h }))), fill: "none", ...strokeAttrs });
        break;
    }
    if (main) {
      root.append(main);
      // A wider invisible copy makes thin lines easy to grab.
      const hit = main.cloneNode();
      hit.setAttribute("stroke", "transparent");
      hit.setAttribute("stroke-width", 14);
      hit.setAttribute("fill", "none");
      hit.setAttribute("class", "hit");
      root.append(hit);
      if (["rectangle", "circle", "triangle"].includes(c.kind) && fillOpacity) {
        main.setAttribute("class", "hit-fill");
      }
    }
    return root;
  }

  function renderWebCard(c) {
    const card = el("div", "card webcard");
    if (c.image?.src) {
      card.append(el("img", "", { src: c.image.src, alt: c.title || "", draggable: "false" }));
    } else {
      card.append(el("div", "placeholder", { text: c.title || hostname(c.url) }));
    }
    const overlay = el("div", "webcard-overlay");
    if (c.favicon?.src) {
      overlay.append(el("img", "", { src: c.favicon.src, alt: "" }));
    }
    overlay.append(el("span", "", { text: c.title || hostname(c.url) }));
    overlay.append(openChip(c.url));
    card.append(overlay);
    return card;
  }

  function openChip(url) {
    const chip = el("button", "chip", { type: "button", title: "Open link", "aria-label": "Open link" });
    const s = svg("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" });
    s.append(svg("path", { d: OPEN_ICON }));
    chip.append(s);
    chip.addEventListener("pointerdown", e => e.stopPropagation());
    chip.addEventListener("click", e => {
      e.stopPropagation();
      openURL(url);
    });
    return chip;
  }

  function openURL(url) {
    const safe = safeURL(url);
    const win = topWindow();
    if (!safe || !win) {
      return;
    }
    win.gBrowser.selectedTab = win.gBrowser.addTab(safe, {
      triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}),
    });
  }

  function renderLink(c) {
    const card = el("div", "card link");
    const image = el("div", "link-image");
    if (c.image?.src) {
      image.style.backgroundImage = `url("${c.image.src}")`;
    }
    const labels = el("div", "link-labels");
    labels.append(
      el("div", "link-title", { text: c.title || hostname(c.source) }),
      el("div", "link-description", { text: c.description || "" }),
      el("div", "link-host", { text: hostname(c.source) })
    );
    card.append(image, labels);
    card.addEventListener("dblclick", e => {
      e.stopPropagation();
      openURL(c.source);
    });
    return card;
  }

  /* ---- adding and removing ------------------------------------------ */

  function addObject(object, { select = true, undoable = true } = {}) {
    if (undoable) {
      pushUndo();
    }
    object.id ??= newId();
    object.zIndex ??= maxZ() + 1;
    doc.objects.push(object);
    paper.append(renderObject(object, { appear: true }));
    updateScale();
    if (select) {
      setSelection([object.id]);
    }
    scheduleSave();
    return object;
  }

  function removeObjects(ids) {
    if (!ids.size) {
      return;
    }
    pushUndo();
    doc.objects = doc.objects.filter(o => !ids.has(o.id));
    for (const id of ids) {
      const node = nodes.get(id);
      nodes.delete(id);
      if (node) {
        node.classList.add("leaving");
        node.addEventListener("animationend", () => node.remove(), { once: true });
        setTimeout(() => node.remove(), 300);
      }
    }
    setSelection([]);
    updateScale();
    scheduleSave();
  }

  // Where new things go: the middle of what you can see.
  function visibleCenter() {
    const w = W();
    const rect = scroller.getBoundingClientRect();
    const paperTop = paper.getBoundingClientRect().top;
    const paperLeft = paper.getBoundingClientRect().left;
    // Endless canvas: the middle of the window, wherever you are.
    const visibleRight = props && !props.hidden ? props.getBoundingClientRect().left : rect.right;
    const x = ((rect.left + visibleRight) / 2 - paperLeft) / w;
    const y = (rect.top + rect.height / 2 - paperTop) / w;
    return { x, y };
  }

  /* ---- selection ----------------------------------------------------- */

  function setSelection(ids) {
    const next = new Set(ids);
    if (arranging && (next.size != selection.size || [...next].some(id => !selection.has(id)))) {
      arranging = null;
    }
    selection = next;
    showSelection();
  }

  function showSelection() {
    for (const [id, node] of nodes) {
      node.classList.toggle("selected", selection.has(id));
    }
    positionHandles();
    showObjectMenu();
    drawProps();
  }

  function positionHandles() {
    paper.querySelectorAll(".handle").forEach(h => h.remove());
    if (selection.size != 1 || editing) {
      return;
    }
    const object = objectById([...selection][0]);
    if (!object) {
      return;
    }
    const w = W();
    const f = object.frame;
    const c = object.content;
    let points;
    if (c.type == "shape" && (c.kind == "arrow" || c.kind == "line")) {
      points = [
        ["start", f.x + c.arrow.start.x * f.width, f.y + c.arrow.start.y * f.height],
        ["end", f.x + c.arrow.end.x * f.width, f.y + c.arrow.end.y * f.height],
      ];
    } else {
      points = [
        ["nw", f.x, f.y],
        ["ne", f.x + f.width, f.y],
        ["sw", f.x, f.y + f.height],
        ["se", f.x + f.width, f.y + f.height],
      ];
    }
    for (const [corner, x, y] of points) {
      const handle = el("div", "handle");
      handle.dataset.corner = corner;
      handle.style.left = `${x * w}px`;
      handle.style.top = `${y * w}px`;
      paper.append(handle);
    }
  }

  /* ---- the floating menu for the selected object --------------------- */

  const objectMenu = $("object-menu");

  function showObjectMenu() {
    objectMenu.textContent = "";
    const selected = [...selection].map(objectById).filter(Boolean);
    if (!selected.length || drag || editing) {
      objectMenu.hidden = true;
      return;
    }
    const allText = selected.every(o => o.content.type == "text");
    const allShapes = selected.every(o => o.content.type == "shape");
    const button = (label, title, pressed, action, html = false) => {
      const b = el("button", "om-button", { type: "button", title, "aria-label": title });
      if (html) {
        b.innerHTML = label;
      } else {
        b.textContent = label;
      }
      if (pressed !== null) {
        b.setAttribute("aria-pressed", pressed);
      }
      b.addEventListener("pointerdown", e => e.preventDefault());
      b.addEventListener("click", action);
      return b;
    };
    const divider = () => objectMenu.append(el("span", "om-divider"));
    const change = fn => () => {
      pushUndo();
      for (const o of selected) {
        fn(o);
        rerender(o);
      }
      showSelection();
      scheduleSave();
    };

    if (allText) {
      const first = selected[0].content;
      for (const [family, label, title] of FAMILY_LABELS) {
        const b = button(label, title, (first.fontFamily || "clean") == family, change(o => (o.content.fontFamily = family)));
        b.style.fontFamily = TEXT_PARAMS[family].family;
        b.style.fontWeight = family == "hip" ? 900 : family == "fancy" ? 400 : 600;
        objectMenu.append(b);
      }
      divider();
      for (const [style, label] of SIZE_LABELS) {
        objectMenu.append(
          button(label, `Size ${label}`, (first.paragraphStyle || "body") == style, change(o => (o.content.paragraphStyle = style)))
        );
      }
      divider();
    }
    if (allText || allShapes) {
      const current = allShapes ? shapeColor(selected[0].content) : selected[0].content.color || "black";
      for (const color of COLORS) {
        const b = button("", color, current == color, change(o => (o.content.color = color)));
        const sw = el("span", "swatch");
        sw.style.setProperty("--sw", `var(--easel-${color})`);
        b.append(sw);
        objectMenu.append(b);
      }
      if (allShapes && selected.some(o => ["rectangle", "circle", "triangle"].includes(o.content.kind))) {
        divider();
        const filled = selected[0].content.fill !== false;
        objectMenu.append(
          button(svgIcon("fill"), filled ? "Outline only" : "Fill", filled, change(o => (o.content.fill = !filled)), true)
        );
      }
      divider();
    }
    objectMenu.append(
      button(svgIcon("trash"), "Delete", null, () => removeObjects(new Set(selection)), true)
    );
    for (const b of objectMenu.querySelectorAll("svg")) {
      b.setAttribute("width", "16");
      b.setAttribute("height", "16");
      b.style.fill = "none";
      b.style.stroke = "currentColor";
      b.style.strokeWidth = "1.6";
      b.style.strokeLinecap = "round";
      b.style.strokeLinejoin = "round";
    }
    objectMenu.hidden = false;
    positionObjectMenu();
  }

  function positionObjectMenu() {
    if (objectMenu.hidden || !selection.size) {
      return;
    }
    let top = Infinity;
    let left = Infinity;
    let right = -Infinity;
    for (const id of selection) {
      const r = nodes.get(id)?.getBoundingClientRect();
      if (r) {
        top = Math.min(top, r.top);
        left = Math.min(left, r.left);
        right = Math.max(right, r.right);
      }
    }
    const menu = objectMenu.getBoundingClientRect();
    let x = (left + right) / 2 - menu.width / 2;
    x = Math.max(8, Math.min(innerWidth - menu.width - 8, x));
    let y = top - menu.height - 12;
    if (y < 8) {
      y = top + 12;
    }
    objectMenu.style.left = `${x}px`;
    objectMenu.style.top = `${y}px`;
  }

  /* ---- text editing -------------------------------------------------- */

  function beginEditing(object, { isNew = false } = {}) {
    stopEditing();
    const node = nodes.get(object.id)?.firstChild;
    if (!node) {
      return;
    }
    editing = { object, node, isNew, before: snapshot() };
    setSelection([object.id]);
    node.contentEditable = "true";
    const { size } = textStyle(object.content);
    node.style.fontSize = `${size * TEXT_SCALE}px`;
    delete node.dataset.fit;
    layoutText(node, object);
    node.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    positionHandles();
    objectMenu.hidden = true;
  }

  function growWhileEditing() {
    if (!editing) {
      return;
    }
    const { object, node } = editing;
    const needed = node.scrollHeight / (EASEL_POINTS * TEXT_SCALE);
    if (needed > object.frame.height) {
      object.frame.height = needed;
      place(nodes.get(object.id), object.frame);
      layoutText(node, object);
      updateScale();
    }
  }

  function stopEditing() {
    if (!editing) {
      return;
    }
    const { object, node, isNew, before } = editing;
    editing = null;
    node.contentEditable = "false";
    const text = node.innerText.replace(/\n$/, "");
    if (!text.trim()) {
      if (isNew) {
        doc.objects = doc.objects.filter(o => o !== object);
        nodes.get(object.id)?.remove();
        nodes.delete(object.id);
        undoStack.pop();
        setSelection([]);
        updateScale();
        scheduleSave();
        return;
      }
    }
    if (text !== object.content.string) {
      if (!isNew) {
        undoStack.push(before);
        redoStack = [];
      }
      object.content.string = text;
    }
    fitText(node, object);
    showSelection();
    scheduleSave();
  }

  paper.addEventListener("input", growWhileEditing);
  paper.addEventListener("focusout", e => {
    if (editing && e.target === editing.node) {
      stopEditing();
    }
  });

  /* ---- pointer --------------------------------------------------------- */

  function paperPoint(e) {
    const r = paper.getBoundingClientRect();
    const w = W();
    return { x: (e.clientX - r.left) / w, y: (e.clientY - r.top) / w };
  }

  function objectAt(target) {
    const node = target.closest?.(".object");
    return node ? objectById(node.dataset.id) : null;
  }

  paper.addEventListener("pointerdown", e => {
    if (e.button != 0) {
      return;
    }
    hideMenus();
    selectTitle(false);
    if (editing && e.target.closest(".text") === editing.node) {
      return;
    }
    stopEditing();
    const p = paperPoint(e);
    try {
      paper.setPointerCapture(e.pointerId);
    } catch (ex) {}

    if (tool == "text" || tool == "circle" || tool == "rectangle" || tool == "arrow" || tool == "freehand") {
      e.preventDefault();
      drag = { kind: "create", start: p, last: p, points: [p], preview: null };
      return;
    }

    // Select tool
    const handle = e.target.closest(".handle");
    if (handle) {
      e.preventDefault();
      const object = objectById([...selection][0]);
      drag = {
        kind: "resize",
        corner: handle.dataset.corner,
        object,
        start: p,
        frame: { ...object.frame },
        content: JSON.parse(JSON.stringify(object.content)),
        before: snapshot(),
      };
      return;
    }
    const hit = objectAt(e.target);
    if (hit) {
      e.preventDefault();
      // ⇧ or ⌘ click adds an item; on one already picked it takes it off
      // only when the mouse goes up without moving, so ⇧ + drag moves the
      // picked items in a straight line (Photoshop).
      let toggleOff = null;
      if (e.shiftKey || e.metaKey) {
        if (selection.has(hit.id)) {
          toggleOff = hit.id;
        } else {
          setSelection([...selection, hit.id]);
        }
      } else if (!selection.has(hit.id)) {
        setSelection([hit.id]);
      }
      drag = {
        kind: "move",
        start: p,
        frames: new Map([...selection].map(id => [id, { ...objectById(id).frame }])),
        before: snapshot(),
        moved: false,
        toggleOff,
      };
      objectMenu.hidden = true;
      return;
    }
    if (!e.shiftKey) {
      setSelection([]);
    }
    drag = { kind: "marquee", start: p, base: new Set(selection), box: null };
  });

  paper.addEventListener("pointermove", e => {
    if (!drag) {
      return;
    }
    const p = paperPoint(e);
    switch (drag.kind) {
      case "create":
        updateCreation(p, e);
        break;
      case "move":
        moveSelection(p, e);
        break;
      case "resize":
        resizeObject(p, e);
        break;
      case "marquee":
        updateMarquee(p);
        break;
    }
  });

  function endDrag(e) {
    if (!drag) {
      return;
    }
    const d = drag;
    setTimeout(drawProps, 0);
    drag = null;
    document.documentElement.classList.remove("grabbing");
    clearSnapLines();
    paper.querySelector(".marquee")?.remove();
    if (d.kind == "marquee") {
      if (d.title && !selection.size) {
        selectTitle(true);
      } else if (d.title) {
        // Picked up along with items: selected (for copying), no title tools.
        titleSelected = true;
        titleBox.classList.add("selected");
      } else if (titleSelected) {
        selectTitle(false);
      }
    }
    switch (d.kind) {
      case "create":
        finishCreation(d, e);
        break;
      case "move":
        if (d.moved) {
          undoStack.push(d.before);
          redoStack = [];
          updateScale();
          scheduleSave();
        }
        if (d.duplicated) {
          setSelection([...selection]);
        } else if (!d.moved && d.toggleOff) {
          setSelection([...selection].filter(id => id != d.toggleOff));
        }
        break;
      case "resize":
        undoStack.push(d.before);
        redoStack = [];
        rerender(d.object);
        updateScale();
        scheduleSave();
        break;
    }
    showSelection();
  }
  paper.addEventListener("pointerup", endDrag);
  paper.addEventListener("pointercancel", endDrag);

  paper.addEventListener("dblclick", e => {
    const hit = objectAt(e.target);
    if (hit?.content.type == "text") {
      beginEditing(hit);
    }
  });

  /* creating */

  function frameFromPoints(a, b) {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(b.x - a.x),
      height: Math.abs(b.y - a.y),
    };
  }

  function updateCreation(p, e) {
    const d = drag;
    if (e.shiftKey && (tool == "circle" || tool == "rectangle")) {
      const size = Math.max(Math.abs(p.x - d.start.x), Math.abs(p.y - d.start.y));
      p = {
        x: d.start.x + Math.sign(p.x - d.start.x || 1) * size,
        y: d.start.y + Math.sign(p.y - d.start.y || 1) * size,
      };
    }
    d.last = p;
    if (tool == "freehand") {
      const prev = d.points.at(-1);
      if (Math.hypot(p.x - prev.x, p.y - prev.y) * W() > 1.5) {
        d.points.push(p);
      }
    }
    const object = buildCreation(d);
    if (!object) {
      return;
    }
    const node = renderObject(object);
    node.style.pointerEvents = "none";
    if (d.preview) {
      d.preview.replaceWith(node);
    } else {
      paper.append(node);
    }
    nodes.delete(object.id);
    d.preview = node;
  }

  function buildCreation(d) {
    const pad = 2 / EASEL_POINTS;
    switch (tool) {
      case "circle":
      case "rectangle": {
        const frame = frameFromPoints(d.start, d.last);
        if (frame.width < pad && frame.height < pad) {
          return null;
        }
        return { id: "preview", zIndex: maxZ() + 1, frame, content: { type: "shape", kind: tool, color: DEFAULT_SHAPE_COLORS[tool] } };
      }
      case "arrow": {
        const frame = frameFromPoints(d.start, d.last);
        if (Math.hypot(frame.width, frame.height) < pad * 3) {
          return null;
        }
        frame.width = Math.max(frame.width, pad);
        frame.height = Math.max(frame.height, pad);
        const rel = q => ({ x: (q.x - frame.x) / frame.width, y: (q.y - frame.y) / frame.height });
        return {
          id: "preview",
          zIndex: maxZ() + 1,
          frame,
          content: { type: "shape", kind: "arrow", color: DEFAULT_SHAPE_COLORS.arrow, arrow: { start: rel(d.start), end: rel(d.last) } },
        };
      }
      case "freehand": {
        const xs = d.points.map(q => q.x);
        const ys = d.points.map(q => q.y);
        const frame = {
          x: Math.min(...xs),
          y: Math.min(...ys),
          width: Math.max(Math.max(...xs) - Math.min(...xs), pad),
          height: Math.max(Math.max(...ys) - Math.min(...ys), pad),
        };
        return {
          id: "preview",
          zIndex: maxZ() + 1,
          frame,
          content: {
            type: "shape",
            kind: "freehand",
            color: DEFAULT_SHAPE_COLORS.freehand,
            points: d.points.map(q => ({ x: (q.x - frame.x) / frame.width, y: (q.y - frame.y) / frame.height })),
          },
        };
      }
      case "text": {
        const frame = frameFromPoints(d.start, d.last);
        if (frame.width * W() < 12) {
          return null;
        }
        return { id: "preview", zIndex: maxZ() + 1, frame, content: { type: "text", string: "", fontFamily: "clean", paragraphStyle: "body" } };
      }
    }
    return null;
  }

  function finishCreation(d) {
    d.preview?.remove();
    let object = buildCreation(d);
    if (!object) {
      // A click without dragging makes a default-sized object.
      const c = d.start;
      if (tool == "text") {
        object = {
          frame: { x: c.x, y: c.y - 0.012, width: 0.3, height: 0.03 },
          content: { type: "text", string: "", fontFamily: "clean", paragraphStyle: "body" },
        };
      } else if (tool == "circle" || tool == "rectangle") {
        object = {
          frame: { x: c.x - 0.075, y: c.y - 0.075, width: 0.15, height: 0.15 },
          content: { type: "shape", kind: tool, color: DEFAULT_SHAPE_COLORS[tool] },
        };
      } else {
        return;
      }
    }
    delete object.id;
    delete object.zIndex;
    const added = addObject(object, { select: tool != "freehand" });
    if (tool == "text") {
      setTool("pointer");
      beginEditing(added, { isNew: true });
    } else if (tool != "freehand") {
      setTool("pointer");
      setSelection([added.id]);
    }
  }

  /* moving, with snap guides */

  function bounds(frames) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const f of frames) {
      x1 = Math.min(x1, f.x);
      y1 = Math.min(y1, f.y);
      x2 = Math.max(x2, f.x + f.width);
      y2 = Math.max(y2, f.y + f.height);
    }
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  }

  function moveSelection(p, e) {
    const d = drag;
    let dx = p.x - d.start.x;
    let dy = p.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) * W() < 3) {
      return;
    }
    if (!d.moved) {
      d.moved = true;
      document.documentElement.classList.add("grabbing");
      // ⌥ + drag (as in Figma): copies of the items are dragged away and the
      // originals stay where they were. One undo removes the copies.
      if (e.altKey) {
        const copies = new Map();
        let z = maxZ();
        for (const [id, frame] of d.frames) {
          const original = objectById(id);
          if (!original) {
            continue;
          }
          const copy = JSON.parse(JSON.stringify(original));
          copy.id = newId();
          copy.zIndex = ++z;
          copy.frame = { ...frame };
          doc.objects.push(copy);
          paper.append(renderObject(copy));
          copies.set(copy.id, { ...frame });
        }
        d.frames = copies;
        selection = new Set(copies.keys());
        for (const [id, node] of nodes) {
          node.classList.toggle("selected", selection.has(id));
        }
        d.duplicated = true;
      }
    }
    // ⇧: straight across or straight down, whichever the pointer is
    // further along (it can change while you drag, as in Photoshop).
    if (e.shiftKey) {
      if (Math.abs(dx) >= Math.abs(dy)) {
        dy = 0;
      } else {
        dx = 0;
      }
    }
    const moving = bounds(d.frames.values());
    const target = { x: moving.x + dx, y: moving.y + dy, width: moving.width, height: moving.height };
    clearSnapLines();
    // ⌘ while dragging: no snapping (⌥ duplicates now).
    const noSnap = e.metaKey;
    if (!noSnap && gridSnapOn()) {
      // Snap to the canvas grid (Canvas > Snap to grid): the group's top
      // left corner lands on a grid point.
      const step = gridStep();
      dx = Math.round(target.x / step) * step - moving.x;
      dy = Math.round(target.y / step) * step - moving.y;
    } else if (!noSnap) {
      const snapped = snap(target, new Set(d.frames.keys()));
      dx += snapped.dx;
      dy += snapped.dy;
    }
    if (e.shiftKey) {
      // Snapping never pulls it off its line.
      if (Math.abs(p.x - d.start.x) >= Math.abs(p.y - d.start.y)) {
        dy = 0;
      } else {
        dx = 0;
      }
    }
    for (const [id, f] of d.frames) {
      const object = objectById(id);
      object.frame = { ...f, x: f.x + dx, y: f.y + dy };
      place(nodes.get(id), object.frame);
    }
    positionHandles();
  }

  function snap(box, ignore) {
    const threshold = SNAP_PX / W();
    const xs = [];
    const ys = [];
    xs.push(0.5);
    for (const o of doc.objects) {
      if (ignore.has(o.id)) {
        continue;
      }
      const f = o.frame;
      xs.push(f.x, f.x + f.width / 2, f.x + f.width);
      ys.push(f.y, f.y + f.height / 2, f.y + f.height);
    }
    const best = (candidates, edges) => {
      let result = null;
      for (const edge of edges) {
        for (const c of candidates) {
          const delta = c - edge;
          if (Math.abs(delta) <= threshold && (!result || Math.abs(delta) < Math.abs(result.delta))) {
            result = { delta, at: c };
          }
        }
      }
      return result;
    };
    const sx = best(xs, [box.x, box.x + box.width / 2, box.x + box.width]);
    const sy = best(ys, [box.y, box.y + box.height / 2, box.y + box.height]);
    const w = W();
    if (sx) {
      const line = el("div", "snap vertical");
      line.style.left = `${sx.at * w}px`;
      line.style.top = "0";
      line.style.height = paper.style.height;
      paper.append(line);
    }
    if (sy) {
      const line = el("div", "snap horizontal");
      line.style.top = `${sy.at * w}px`;
      line.style.left = "0";
      line.style.width = "100%";
      paper.append(line);
    }
    return { dx: sx?.delta ?? 0, dy: sy?.delta ?? 0 };
  }

  function clearSnapLines() {
    paper.querySelectorAll(".snap").forEach(n => n.remove());
  }

  /* resizing */

  function resizeObject(p, e) {
    const d = drag;
    const object = d.object;
    const f0 = d.frame;
    const c = object.content;
    if (d.corner == "start" || d.corner == "end") {
      // Move one end of an arrow or line.
      const abs = q => ({ x: f0.x + q.x * f0.width, y: f0.y + q.y * f0.height });
      const start = d.corner == "start" ? p : abs(d.content.arrow.start);
      const end = d.corner == "end" ? p : abs(d.content.arrow.end);
      const frame = frameFromPoints(start, end);
      const pad = 2 / EASEL_POINTS;
      frame.width = Math.max(frame.width, pad);
      frame.height = Math.max(frame.height, pad);
      const rel = q => ({ x: (q.x - frame.x) / frame.width, y: (q.y - frame.y) / frame.height });
      object.frame = frame;
      c.arrow = { start: rel(start), end: rel(end) };
    } else {
      let x1 = f0.x, y1 = f0.y, x2 = f0.x + f0.width, y2 = f0.y + f0.height;
      if (d.corner.includes("w")) x1 = p.x;
      if (d.corner.includes("e")) x2 = p.x;
      if (d.corner.includes("n")) y1 = p.y;
      if (d.corner.includes("s")) y2 = p.y;
      const min = 8 / W();
      let frame = {
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        width: Math.max(Math.abs(x2 - x1), min),
        height: Math.max(Math.abs(y2 - y1), min),
      };
      const keepRatio =
        e.shiftKey || ["image", "webCard"].includes(c.type);
      if (keepRatio && f0.height > 0) {
        const ratio = f0.width / f0.height;
        frame.height = frame.width / ratio;
        if (d.corner.includes("n")) {
          frame.y = f0.y + f0.height - frame.height;
        }
      }
      // ⌥ while resizing (Photoshop, Figma): from the centre; the item grows
      // or shrinks evenly on both sides and its middle stays put.
      if (e.altKey) {
        const cx = f0.x + f0.width / 2;
        const cy = f0.y + f0.height / 2;
        const horizontal = /[we]/.test(d.corner);
        const vertical = /[ns]/.test(d.corner);
        let w = horizontal ? Math.max(min, 2 * Math.abs(p.x - cx)) : f0.width;
        let h = vertical ? Math.max(min, 2 * Math.abs(p.y - cy)) : f0.height;
        if (keepRatio && f0.height > 0) {
          const ratio = f0.width / f0.height;
          if (horizontal) {
            h = w / ratio;
          } else {
            w = h * ratio;
          }
        }
        frame = { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
      }
      object.frame = frame;
    }
    const node = nodes.get(object.id);
    if (c.type == "shape") {
      node.firstChild.replaceWith(renderShape(c, object.frame));
    }
    place(node, object.frame);
    if (c.type == "text") {
      fitText(node.firstChild, object);
    }
    positionHandles();
  }

  /* marquee */

  function updateMarquee(p) {
    const d = drag;
    const box = frameFromPoints(d.start, p);
    const w = W();
    let node = paper.querySelector(".marquee");
    if (!node) {
      node = el("div", "marquee");
      paper.append(node);
    }
    place(node, box);
    const ids = new Set(d.base);
    for (const o of doc.objects) {
      const f = o.frame;
      if (f.x < box.x + box.width && f.x + f.width > box.x && f.y < box.y + box.height && f.y + f.height > box.y) {
        ids.add(o.id);
      }
    }
    selection = ids;
    for (const [id, n] of nodes) {
      n.classList.toggle("selected", ids.has(id));
    }
    // The title is picked up too, like any item.
    const mr = node.getBoundingClientRect();
    const tr = titleBox.getBoundingClientRect();
    d.title = mr.left < tr.right && mr.right > tr.left && mr.top < tr.bottom && mr.bottom > tr.top;
    titleBox.classList.toggle("selected", d.title);
    void w;
  }

  /* ---- tools ----------------------------------------------------------- */

  const toolbar = $("toolbar");

  function setTool(name) {
    if (name == "image") {
      $("file").click();
      return;
    }
    if (name == "capture") {
      openCaptureMenu();
      return;
    }
    tool = name;
    paper.dataset.tool = name;
    for (const b of toolbar.querySelectorAll(".tool")) {
      b.setAttribute("aria-pressed", b.dataset.tool == name);
    }
    if (name != "pointer") {
      setSelection([]);
    }
  }

  for (const entry of TOOLS) {
    if (!entry) {
      toolbar.append(el("span", "tool-divider"));
      continue;
    }
    const [name, label, key] = entry;
    const b = el("button", "tool", { type: "button", "aria-label": label });
    b.dataset.tool = name;
    b.dataset.label = label;
    b.dataset.key = key;
    b.innerHTML = svgIcon(name);
    b.setAttribute("aria-pressed", name == tool);
    b.addEventListener("click", () => setTool(name));
    toolbar.append(b);
  }

  // Tooltips that fade in just above the button, like Arc's.
  const tooltip = $("tooltip");
  let tipTimer = 0;
  document.addEventListener("pointerover", e => {
    const target = e.target.closest?.("[data-label]");
    clearTimeout(tipTimer);
    if (!target) {
      tooltip.hidden = true;
      return;
    }
    tipTimer = setTimeout(() => {
      tooltip.textContent = target.dataset.label;
      if (target.dataset.key) {
        tooltip.append(el("kbd", "", { text: target.dataset.key }));
      }
      tooltip.hidden = false;
      const r = target.getBoundingClientRect();
      const t = tooltip.getBoundingClientRect();
      if (target.closest("#toolbar")) {
        // The tool rail is on the left: tips appear to its right.
        tooltip.style.left = `${r.right + 10}px`;
        tooltip.style.top = `${r.top + r.height / 2 - t.height / 2}px`;
      } else if (target.closest("#props")) {
        tooltip.style.left = `${Math.max(6, r.left + r.width / 2 - t.width / 2)}px`;
        tooltip.style.top = `${r.bottom + 8}px`;
      } else {
        tooltip.style.left = `${Math.max(6, Math.min(innerWidth - t.width - 6, r.left + r.width / 2 - t.width / 2))}px`;
        tooltip.style.top = `${r.top - t.height - 8}px`;
      }
    }, 450);
  });
  document.addEventListener("pointerdown", () => {
    clearTimeout(tipTimer);
    tooltip.hidden = true;
  });

  /* ---- images ------------------------------------------------------------ */

  async function addImageFromBlob(blob, at) {
    if (!blob?.type?.startsWith("image/")) {
      return;
    }
    const src = await blobToDataURL(blob);
    const img = await loadImage(src);
    if (!img) {
      return;
    }
    const width = Math.min(0.45, img.naturalWidth / EASEL_POINTS);
    const height = width * (img.naturalHeight / img.naturalWidth);
    const c = at ?? visibleCenter();
    addObject({
      frame: { x: c.x - width / 2, y: c.y - height / 2, width, height },
      content: { type: "image", src, altText: blob.name || "" },
    });
  }

  $("file").addEventListener("change", async e => {
    for (const file of e.target.files) {
      await addImageFromBlob(file);
    }
    e.target.value = "";
  });

  /* ---- capture a tab (web card) ------------------------------------------ */

  const captureMenu = $("capture-menu");

  function openCaptureMenu() {
    hideMenus();
    const win = topWindow();
    captureMenu.textContent = "";
    const tabs = (win?.gBrowser?.tabs ?? []).filter(t =>
      /^https?:/.test(t.linkedBrowser?.currentURI?.spec ?? "")
    );
    if (!tabs.length) {
      captureMenu.append(el("div", "menu-empty", { text: "Open a web page in another tab to capture it" }));
    }
    for (const tab of tabs) {
      const item = el("button", "menu-item", { type: "button" });
      const icon = tab.getAttribute("image");
      if (icon) {
        item.append(el("img", "", { src: icon, alt: "" }));
      }
      item.append(document.createTextNode(tab.label || tab.linkedBrowser.currentURI.spec));
      item.addEventListener("click", () => {
        captureMenu.hidden = true;
        captureTab(tab);
      });
      captureMenu.append(item);
    }
    captureMenu.classList.remove("closing");
    captureMenu.hidden = false;
    const button = toolbar.querySelector('[data-tool="capture"]').getBoundingClientRect();
    const menu = captureMenu.getBoundingClientRect();
    captureMenu.style.left = `${button.left}px`;
    captureMenu.style.top = `${button.top - menu.height - 8}px`;
  }

  async function captureTab(tab) {
    try {
      const browser = tab.linkedBrowser;
      const wg = browser.browsingContext.currentWindowGlobal;
      const bitmap = await wg.drawSnapshot(null, 1, "white");
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext("2d").drawImage(bitmap, 0, 0);
      const src = canvas.toDataURL("image/jpeg", 0.88);
      let favicon = null;
      const icon = tab.getAttribute("image");
      if (icon && /^(data|https?):/.test(icon)) {
        favicon = { src: icon.startsWith("data:") ? icon : await fetchAsDataURL(icon) };
      }
      const width = 0.5;
      const height = width * (bitmap.height / bitmap.width);
      const c = visibleCenter();
      addObject({
        frame: { x: c.x - width / 2, y: c.y - height / 2, width, height },
        content: {
          type: "webCard",
          url: browser.currentURI.spec,
          title: tab.label,
          image: { src },
          favicon,
        },
      });
    } catch (e) {
      console.error("Easel: capture", e);
    }
  }

  /* ---- links ---------------------------------------------------------------- */

  async function fetchAsDataURL(url) {
    try {
      const response = await fetch(url, { credentials: "omit" });
      if (!response.ok) {
        return null;
      }
      const blob = await response.blob();
      if (!blob.type.startsWith("image/") || blob.size > 4e6) {
        return null;
      }
      return await blobToDataURL(blob);
    } catch (e) {
      return null;
    }
  }

  async function addLink(url, at) {
    const safe = safeURL(url);
    if (!safe) {
      return;
    }
    const c = at ?? visibleCenter();
    const object = addObject({
      frame: { x: c.x - 0.175, y: c.y - 0.045, width: 0.35, height: 0.09 },
      content: { type: "link", source: safe, title: hostname(safe), description: "" },
    });
    try {
      const response = await fetch(safe, { credentials: "omit" });
      const html = await response.text();
      const page = new DOMParser().parseFromString(html, "text/html");
      const meta = name =>
        page.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute("content");
      const title = meta("og:title") || page.title || hostname(safe);
      const description = meta("og:description") || meta("description") || "";
      let image = meta("og:image") || meta("twitter:image");
      image = image ? new URL(image, safe).href : null;
      object.content.title = title.trim();
      object.content.description = description.trim();
      if (image) {
        const src = await fetchAsDataURL(image);
        if (src) {
          object.content.image = { src };
        }
      }
      if (objectById(object.id)) {
        rerender(object);
        scheduleSave();
      }
    } catch (e) {}
  }

  /* ---- clipboard, paste and drop ----------------------------------------------- */

  let internalClipboard = null;

  function copySelection(cut = false) {
    const objects = [...selection].map(objectById).filter(Boolean);
    // A selected title is copied as a text item (it stays as the title).
    if (titleSelected && titleInput.readOnly) {
      objects.push(titleAsObject());
    }
    if (!objects.length) {
      return;
    }
    internalClipboard = JSON.parse(JSON.stringify(objects));
    navigator.clipboard?.writeText?.(CLIP_PREFIX + JSON.stringify(objects)).catch(() => {});
    if (cut) {
      removeObjects(new Set(selection));
    }
  }

  function pasteObjects(objects) {
    pushUndo();
    const ids = [];
    const top = maxZ();
    for (const [i, o] of objects.entries()) {
      const copy = JSON.parse(JSON.stringify(o));
      copy.id = newId();
      copy.zIndex = top + 1 + i;
      copy.frame.x += 0.02;
      copy.frame.y += 0.02;
      doc.objects.push(copy);
      paper.append(renderObject(copy, { appear: true }));
      ids.push(copy.id);
    }
    updateScale();
    setSelection(ids);
    scheduleSave();
  }

  function duplicateSelection() {
    const objects = [...selection].map(objectById).filter(Boolean);
    if (objects.length) {
      pasteObjects(objects);
    }
  }

  window.addEventListener("paste", e => {
    if (editing || e.target === titleInput) {
      return;
    }
    e.preventDefault();
    const files = [...(e.clipboardData?.files ?? [])];
    if (files.length) {
      files.forEach(f => addImageFromBlob(f));
      return;
    }
    pasteText(e.clipboardData?.getData("text/plain") ?? "");
  });

  function pasteText(text) {
    if (text.startsWith(CLIP_PREFIX)) {
      try {
        pasteObjects(JSON.parse(text.slice(CLIP_PREFIX.length)));
      } catch (ex) {}
      return;
    }
    if (internalClipboard && !text) {
      pasteObjects(internalClipboard);
      return;
    }
    if (/^https?:\/\/\S+$/.test(text.trim())) {
      addLink(text.trim());
    } else if (text.trim()) {
      const c = visibleCenter();
      addObject({
        frame: { x: c.x - 0.2, y: c.y - 0.03, width: 0.4, height: 0.06 },
        content: { type: "text", string: text, fontFamily: "clean", paragraphStyle: "body" },
      });
    }
  }

  window.addEventListener("dragover", e => e.preventDefault());
  window.addEventListener("drop", e => {
    e.preventDefault();
    const at = paperPoint(e);
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) {
      files.forEach(f => addImageFromBlob(f, at));
      return;
    }
    const url = e.dataTransfer?.getData("text/uri-list")?.split("\n")[0] || e.dataTransfer?.getData("text/plain");
    if (url && /^https?:/.test(url.trim())) {
      addLink(url.trim(), at);
    }
  });

  /* ---- keyboard ------------------------------------------------------------------ */

  // The app's Edit menu (Undo, Redo, Cut, Copy, Paste, Select All, Delete)
  // acts on the easel like the shortcuts do, except while text is typed.
  {
    const typing = () =>
      !!editing ||
      !titleInput.readOnly ||
      !!document.activeElement?.matches?.("input:not([readonly]), textarea, [contenteditable='true']");
    const commands = {
      cmd_undo: { run: () => undo(), enabled: () => undoStack.length > 0 },
      cmd_redo: { run: () => redo(), enabled: () => redoStack.length > 0 },
      cmd_copy: { run: () => copySelection(), enabled: () => selection.size > 0 || titleSelected },
      cmd_cut: { run: () => copySelection(true), enabled: () => selection.size > 0 },
      cmd_paste: { run: () => pasteFromMenu(), enabled: () => true },
      cmd_selectAll: {
        run: () => {
          setTool("pointer");
          setSelection(doc.objects.map(o => o.id));
        },
        enabled: () => doc.objects.length > 0,
      },
      cmd_delete: { run: () => removeObjects(new Set(selection)), enabled: () => selection.size > 0 },
    };
    const controller = {
      // Not before the easel has loaded.
      supportsCommand: name => !!doc && name in commands && !typing(),
      isCommandEnabled: name => !!doc && !!commands[name]?.enabled(),
      doCommand: name => commands[name]?.run(),
      onEvent() {},
    };
    window.controllers.insertControllerAt(0, controller);
    // The title's field keeps focus after a click; while you're not typing
    // in it, the menu's commands go to the easel, not to that field.
    titleInput.controllers.insertControllerAt(0, controller);
  }

  window.addEventListener("keydown", e => {
    const mod0 = e.metaKey || e.ctrlKey;
    // Zoom (the browser's own page zoom would do nothing useful here).
    if (mod0 && !e.altKey && ["=", "+", "-", "_", "0"].includes(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key == "0") {
        setZoom(1);
      } else {
        setZoom(zoom * (e.key == "-" || e.key == "_" ? 1 / 1.25 : 1.25));
      }
      return;
    }
    if (e.target === titleInput && !titleInput.readOnly) {
      if (e.key == "Enter" || e.key == "Escape") {
        e.preventDefault();
        stopTitleEditing();
      }
      return;
    }
    if (titleSelected && !editing) {
      if (e.key == "Enter") {
        e.preventDefault();
        startTitleEditing();
        return;
      }
      if (e.key == "Escape") {
        selectTitle(false);
        return;
      }
    }
    if (editing) {
      if (e.key == "Escape") {
        e.preventDefault();
        editing.node.blur();
      }
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && key == "z") {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if (mod && key == "a") {
      e.preventDefault();
      setTool("pointer");
      setSelection(doc.objects.map(o => o.id));
    } else if (mod && e.shiftKey && (e.key == "]" || e.key == "}" || e.code == "BracketRight")) {
      e.preventDefault();
      reorder(new Set(selection), true);
    } else if (mod && e.shiftKey && (e.key == "[" || e.key == "{" || e.code == "BracketLeft")) {
      e.preventDefault();
      reorder(new Set(selection), false);
    } else if (mod && key == "d") {
      e.preventDefault();
      duplicateSelection();
    } else if (mod && key == "c") {
      if (selection.size || titleSelected) {
        e.preventDefault();
        copySelection();
      }
    } else if (mod && key == "x") {
      if (selection.size) {
        e.preventDefault();
        copySelection(true);
      }
    } else if (e.key == "Backspace" || e.key == "Delete") {
      if (selection.size) {
        e.preventDefault();
        removeObjects(new Set(selection));
      }
    } else if (e.key == "Escape") {
      hideMenus();
      setSelection([]);
      setTool("pointer");
    } else if (e.key == "Enter" && selection.size == 1) {
      const object = objectById([...selection][0]);
      if (object?.content.type == "text") {
        e.preventDefault();
        beginEditing(object);
      }
    } else if (e.key.startsWith("Arrow") && selection.size) {
      e.preventDefault();
      const step = (e.shiftKey ? 10 : 1) / EASEL_POINTS;
      const dx = e.key == "ArrowLeft" ? -step : e.key == "ArrowRight" ? step : 0;
      const dy = e.key == "ArrowUp" ? -step : e.key == "ArrowDown" ? step : 0;
      pushUndo();
      for (const id of selection) {
        const o = objectById(id);
        o.frame.x += dx;
        o.frame.y += dy;
        place(nodes.get(id), o.frame);
      }
      positionHandles();
      positionObjectMenu();
      scheduleSave();
    } else if (!mod && !e.altKey) {
      const entry = TOOLS.find(t => t && t[2].toLowerCase() == key);
      if (entry) {
        setTool(entry[0]);
      }
    }
  });

  /* ---- the "more" menu (bottom right) ------------------------------------------------ */

  const moreMenu = $("more-menu");

  // Menus fade and shrink away (11.29 PM recording), as they come in.
  function closeMenu(menu) {
    if (!menu || menu.hidden || menu.classList.contains("closing")) {
      return;
    }
    menu.classList.add("closing");
    setTimeout(() => {
      menu.classList.remove("closing");
      menu.hidden = true;
    }, 120);
  }

  function hideMenus() {
    if (canvasPanel) {
      canvasPanel.hidden = true;
    }
    closeMenu(moreMenu);
    closeMenu(captureMenu);
    closeMenu(contextMenu);
    closeMenu(titleMenu);
  }

  $("more").innerHTML = svgIcon("more");
  $("more").dataset.label = "Easel Options";
  $("more").addEventListener("click", e => {
    e.stopPropagation();
    const open = moreMenu.hidden || moreMenu.classList.contains("closing");
    hideMenus();
    if (!open) {
      return;
    }
    moreMenu.classList.remove("closing");
    moreMenu.textContent = "";
    const item = (label, action, checked) => {
      const b = el("button", "menu-item", { type: "button" });
      b.textContent = label;
      if (checked !== undefined) {
        b.setAttribute("aria-checked", checked);
      }
      b.addEventListener("click", () => {
        closeMenu(moreMenu);
        action();
      });
      moreMenu.append(b);
    };
    item("Canvas…", () => {
      setSelection([]);
      showProps(true);
    });
    moreMenu.append(el("div", "menu-separator"));
    item("Chill Colors", () => setPalette("chill"), doc.palette == "chill");
    item("Vibrant Colors", () => setPalette("vibrant"), doc.palette == "vibrant");
    moreMenu.append(el("div", "menu-separator"));
    item("Export as Image…", exportImage);
    item("Export Easel…", exportEasel);
    item("Export as PDF…", exportPDF);
    item("All Easels", () => topWindow()?.document.getElementById("cmd_zenToggleLibrary")?.doCommand());
    moreMenu.append(el("div", "menu-separator"));
    item("Delete Easel", deleteEasel);
    moreMenu.classList.remove("closing");
    moreMenu.hidden = false;
  });
  document.addEventListener("pointerdown", e => {
    if (!e.target.closest("#more-wrap, #capture-menu, #context-menu, #title-menu, #title-tools")) {
      hideMenus();
    }
  });

  function setPalette(palette) {
    doc.palette = palette;
    document.documentElement.dataset.palette = palette;
    scheduleSave();
  }

  async function deleteEasel() {
    try {
      await IOUtils.remove(FILE(ID), { ignoreAbsent: true });
      Services.obs.notifyObservers(null, "core-easels-changed", ID);
    } catch (e) {}
    doc = null;
    const win = topWindow();
    const tab = win?.gBrowser?.getTabForBrowser(window.browsingContext.embedderElement);
    if (tab) {
      win.gBrowser.removeTab(tab);
    }
  }


  /* ---- layers: Bring to Front / Send to Back --------------------------- */

  function reorder(ids, toFront) {
    if (!ids.size) {
      return;
    }
    pushUndo();
    const sorted = [...doc.objects].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
    const moving = sorted.filter(o => ids.has(o.id));
    const rest = sorted.filter(o => !ids.has(o.id));
    const order = toFront ? [...rest, ...moving] : [...moving, ...rest];
    order.forEach((o, i) => {
      o.zIndex = i + 1;
      const node = nodes.get(o.id);
      if (node) {
        node.style.zIndex = o.zIndex;
      }
    });
    for (const o of moving) {
      const node = nodes.get(o.id);
      if (node) {
        node.classList.remove("reordered");
        void node.offsetWidth;
        node.classList.add("reordered");
        node.addEventListener("animationend", () => node.classList.remove("reordered"), { once: true });
      }
    }
    showSelection();
    scheduleSave();
  }

  /* ---- right-click menu ------------------------------------------------- */

  const contextMenu = $("context-menu");

  function menuItem(menu, label, action, { shortcut = "", disabled = false } = {}) {
    const b = el("button", "menu-item", { type: "button" });
    b.append(document.createTextNode(label));
    if (shortcut) {
      b.append(el("span", "shortcut", { text: shortcut }));
    }
    if (disabled) {
      b.setAttribute("disabled", "true");
    }
    b.addEventListener("click", () => {
      closeMenu(menu);
      action();
    });
    menu.append(b);
    return b;
  }

  /**
   * The clipboard's text, read directly (this is a built-in page). The web
   * clipboard API waits for an extra "Paste" click when the paste comes
   * from a menu rather than a key press, so the menu's Paste did nothing.
   */
  function readClipboardText() {
    try {
      const trans = Cc["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
      trans.init(null);
      trans.addDataFlavor("text/plain");
      Services.clipboard.getData(trans, Ci.nsIClipboard.kGlobalClipboard, window.browsingContext.currentWindowContext);
      const data = {};
      trans.getTransferData("text/plain", data);
      return data.value?.QueryInterface(Ci.nsISupportsString).data ?? "";
    } catch (e) {
      return null;
    }
  }

  async function pasteFromMenu() {
    let text = readClipboardText();
    if (text === null) {
      text = "";
      try {
        text = await navigator.clipboard.readText();
      } catch (e) {}
    }
    if (text) {
      pasteText(text);
    } else if (internalClipboard) {
      pasteObjects(internalClipboard);
    }
  }

  function openContextMenu(e) {
    hideMenus();
    stopEditing();
    contextMenu.textContent = "";
    const hit = objectAt(e.target);
    if (hit && !selection.has(hit.id)) {
      setSelection([hit.id]);
    }
    const has = hit || selection.size;
    if (has) {
      const one = selection.size == 1 ? objectById([...selection][0]) : null;
      if (one?.content.type == "image") {
        menuItem(contextMenu, "Replace Image…", () => replaceImage(one));
        contextMenu.append(el("div", "menu-separator"));
      }
      menuItem(contextMenu, "Bring to Front", () => reorder(new Set(selection), true), { shortcut: "⇧⌘]" });
      menuItem(contextMenu, "Send to Back", () => reorder(new Set(selection), false), { shortcut: "⇧⌘[" });
      contextMenu.append(el("div", "menu-separator"));
      menuItem(contextMenu, "Cut", () => copySelection(true), { shortcut: "⌘X" });
      menuItem(contextMenu, "Copy", () => copySelection(), { shortcut: "⌘C" });
      menuItem(contextMenu, "Paste", pasteFromMenu, { shortcut: "⌘V" });
      menuItem(contextMenu, "Duplicate", duplicateSelection, { shortcut: "⌘D" });
      contextMenu.append(el("div", "menu-separator"));
      menuItem(contextMenu, "Delete", () => removeObjects(new Set(selection)), { shortcut: "⌫" });
    } else {
      menuItem(contextMenu, "Paste", pasteFromMenu, { shortcut: "⌘V" });
      menuItem(contextMenu, "Select All", () => {
        setTool("pointer");
        setSelection(doc.objects.map(o => o.id));
      }, { shortcut: "⌘A", disabled: !doc.objects.length });
    }
    contextMenu.classList.remove("closing");
    contextMenu.hidden = false;
    const r = contextMenu.getBoundingClientRect();
    contextMenu.style.left = `${Math.min(e.clientX, innerWidth - r.width - 6)}px`;
    contextMenu.style.top = `${Math.min(e.clientY, innerHeight - r.height - 6)}px`;
  }

  // Our own menu replaces the browser's (Back, Reload, View Source...).
  window.addEventListener("contextmenu", e => {
    if (e.target.closest?.("#title:not([readonly]), .text[contenteditable='true']")) {
      return;
    }
    e.preventDefault();
    if (e.target.closest?.("#paper")) {
      openContextMenu(e);
    }
  });

  /* ---- zoom (pinch, ⌘+ / ⌘−, ⌘-scroll; ⌘0 fits) ------------------------- */

  const zoomBadge = $("zoom-badge");
  let badgeTimer = 0;

  /* Zooming with a pinch or ⌘ + scroll (11.29 PM recording): while the
   * gesture goes on, the drawn page is only scaled (instant, no layout);
   * when it stops, the page is laid out once at the new zoom, with the
   * same point under the pointer. Laying out every item on every step
   * made zooming heavy on big Easels. */
  let live = null; // { base, scale, cx, cy, ox, oy, timer }
  function liveZoom(next, cx, cy) {
    next = Math.min(4, Math.max(0.1, next));
    const r = scroller.getBoundingClientRect();
    cx ??= r.left + r.width / 2;
    cy ??= r.top + r.height / 2;
    if (live && Math.hypot(cx - live.cx, cy - live.cy) > 6) {
      commitLiveZoom();
    }
    if (!live) {
      const box = page.getBoundingClientRect();
      live = { base: zoom, cx, cy, ox: cx - box.left, oy: cy - box.top, target: zoom };
      page.style.transformOrigin = `${live.ox}px ${live.oy}px`;
      page.style.willChange = "transform";
      objectMenu.hidden = true;
    }
    live.target = next;
    page.style.transform = `scale(${next / live.base})`;
    const label = `${Math.round(next * 100)}%`;
    if (zoomLabel) {
      zoomLabel.textContent = label;
    }
    clearTimeout(live.timer);
    live.timer = setTimeout(commitLiveZoom, 140);
  }
  function commitLiveZoom() {
    if (!live) {
      return;
    }
    const { target, cx, cy } = live;
    clearTimeout(live.timer);
    live = null;
    page.style.transform = "";
    page.style.transformOrigin = "";
    page.style.willChange = "";
    setZoom(target, cx, cy);
    showObjectMenu();
  }

  function setZoom(next, cx, cy) {
    next = Math.min(4, Math.max(0.1, next));
    if (Math.abs(next - zoom) < 0.001) {
      return;
    }
    const r = scroller.getBoundingClientRect();
    cx ??= r.left + r.width / 2;
    cy ??= r.top + r.height / 2;
    const before = page.getBoundingClientRect();
    // The point under the pointer, as a fraction of the page.
    const fx = (cx - before.left) / before.width;
    const fy = (cy - before.top) / before.width;
    zoom = next;
    document.documentElement.style.setProperty("--zoom", zoom);
    updateScale();
    const after = page.getBoundingClientRect();
    scroller.scrollLeft += after.left + fx * after.width - cx;
    scroller.scrollTop += after.top + fy * after.width - cy;
    positionObjectMenu();
    zoomBadge.textContent = `${Math.round(zoom * 100)}%`;
    zoomBadge.hidden = false;
    if (zoomLabel) {
      zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    }
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => (zoomBadge.hidden = true), 900);
  }

  window.addEventListener(
    "wheel",
    e => {
      // A trackpad pinch arrives as a wheel with Ctrl held.
      if (!e.ctrlKey && !e.metaKey) {
        return;
      }
      e.preventDefault();
      const step = e.deltaMode ? e.deltaY * 16 : e.deltaY;
      const from = live ? live.target : zoom;
      liveZoom(from * Math.exp(-step * (e.ctrlKey ? 0.01 : 0.002)), e.clientX, e.clientY);
    },
    { passive: false }
  );
  for (const type of ["MozMagnifyGestureStart", "MozMagnifyGestureUpdate", "MozMagnifyGesture"]) {
    window.addEventListener(type, e => {
      e.preventDefault();
      if (type != "MozMagnifyGestureStart") {
        liveZoom((live ? live.target : zoom) * (1 + (e.delta || 0) / 100));
      }
    }, true);
  }

  /* ---- the title: an object like Arc's ------------------------------------ */

  const titleMenu = $("title-menu");
  const TITLE_SIZES = [["h2", "Small"], ["h1", "Medium"], ["h0", "Large"], ["ultra", "Huge"]];
  const titleStyle = () => ({ family: "clean", size: "h1", spacing: "normal", underline: false, x: 0, y: 0, ...(doc.titleStyle || {}) });
  const TITLE_SPACING = { tight: -0.04, normal: -0.01, wide: 0.06, wider: 0.14 };

  function applyTitleStyle() {
    const t = titleStyle();
    const params = TEXT_PARAMS[t.family] || TEXT_PARAMS.clean;
    const [presetSize, weight] = params.styles[t.size] || params.styles.h1;
    // A size set by dragging the title's corners, or one of the presets.
    const size = t.points > 0 ? t.points : presetSize;
    const root = document.documentElement.style;
    root.setProperty("--title-family", params.family);
    root.setProperty("--title-weight", weight);
    root.setProperty("--title-size", size * 0.8);
    root.setProperty("--title-spacing", `${TITLE_SPACING[t.spacing] ?? -0.01}em`);
    titleBox.style.setProperty("--title-x", t.x);
    titleBox.style.setProperty("--title-y", t.y);
    titleBox.dataset.underline = !!t.underline;
    fitTitle();
  }

  function setTitleStyle(change, { undoable = true } = {}) {
    if (undoable) {
      pushUndo();
    }
    doc.titleStyle = { ...titleStyle(), ...change };
    applyTitleStyle();
    scheduleSave();
  }

  function fitTitle() {
    const measure = $("title-measure");
    measure.textContent = titleInput.value || titleInput.placeholder;
    titleInput.style.width = `${Math.ceil(measure.getBoundingClientRect().width) + 4}px`;
  }

  function selectTitle(on) {
    titleSelected = on;
    titleBox.classList.toggle("selected", on);
    $("title-tools").hidden = !on;
    if (!on) {
      titleMenu.hidden = true;
      stopTitleEditing();
    } else {
      setSelection([]);
      stopEditing();
    }
    if (!titleBox.querySelector(".title-dot")) {
      for (const [x, y] of [[0, 0], [100, 0], [0, 100], [100, 100]]) {
        const dot = el("span", "title-dot");
        dot.style.left = `${x}%`;
        dot.style.top = `${y}%`;
        dot.dataset.side = x ? "right" : "left";
        dot.addEventListener("pointerdown", startTitleResize);
        titleBox.append(dot);
      }
    }
  }

  /** Dragging a corner dot makes the title bigger or smaller. */
  function startTitleResize(e) {
    if (e.button != 0) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const t = titleStyle();
    const params = TEXT_PARAMS[t.family] || TEXT_PARAMS.clean;
    const startPoints = t.points > 0 ? t.points : (params.styles[t.size] || params.styles.h1)[0];
    const startWidth = titleBox.getBoundingClientRect().width || 1;
    const sign = e.currentTarget.dataset.side == "left" ? -1 : 1;
    const startX = e.clientX;
    let points = startPoints;
    document.documentElement.classList.add("resizing-title");
    const onMove = ev => {
      // Both sides grow (the title is centred), so a corner moves half as far.
      const width = Math.max(20, startWidth + 2 * sign * (ev.clientX - startX));
      points = Math.round(Math.min(220, Math.max(10, (startPoints * width) / startWidth)) * 10) / 10;
      document.documentElement.style.setProperty("--title-size", points * 0.8);
      fitTitle();
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.documentElement.classList.remove("resizing-title");
      if (points != startPoints) {
        setTitleStyle({ points });
      } else {
        applyTitleStyle();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  /**
   * The title as a text item (for copying): its words, font and size, where
   * it sits on the page.
   */
  function titleAsObject() {
    const t = titleStyle();
    const r = titleBox.getBoundingClientRect();
    const pr = paper.getBoundingClientRect();
    const w = W();
    const sizes = Object.entries((TEXT_PARAMS[t.family] || TEXT_PARAMS.clean).styles);
    const points = t.points > 0 ? t.points : null;
    // The paragraph style closest to the title's size.
    const paragraphStyle = points
      ? sizes.filter(([k]) => k != "body").sort((a, b) => Math.abs(a[1][0] - points) - Math.abs(b[1][0] - points))[0][0]
      : t.size;
    return {
      id: newId(),
      zIndex: maxZ() + 1,
      frame: { x: (r.left - pr.left) / w, y: (r.top - pr.top) / w, width: r.width / w, height: r.height / w },
      content: { type: "text", string: titleInput.value || titleInput.placeholder || "", fontFamily: t.family, paragraphStyle },
    };
  }

  function startTitleEditing() {
    selectTitle(true);
    $("title-tools").hidden = true;
    titleBox.classList.add("editing");
    titleInput.readOnly = false;
    titleInput.focus();
    titleInput.select();
  }

  function stopTitleEditing() {
    if (titleInput.readOnly) {
      return;
    }
    titleInput.readOnly = true;
    titleInput.setSelectionRange(0, 0);
    titleInput.blur();
    titleBox.classList.remove("editing");
    if (titleSelected) {
      $("title-tools").hidden = false;
    }
  }
  titleInput.addEventListener("blur", () => {
    if (!titleInput.readOnly) {
      stopTitleEditing();
    }
  });

  // Click selects; drag moves it; double-click types.
  // Pressing on the title (when not typing in it) never selects its words
  // or starts the browser's own text drag: that drag took the mouse away,
  // so the title lagged behind and left a ghost of its words (11.21 PM).
  titleBox.addEventListener("mousedown", e => {
    if (titleInput.readOnly && !e.target.closest("#title-tools")) {
      e.preventDefault();
    }
  });
  titleBox.addEventListener("dragstart", e => e.preventDefault());
  titleBox.addEventListener("pointerdown", e => {
    if (e.button != 0 || e.target.closest("#title-tools") || !titleInput.readOnly) {
      return;
    }
    e.preventDefault();
    try {
      titleBox.setPointerCapture(e.pointerId);
    } catch (ex) {}
    titleInput.setSelectionRange?.(0, 0);
    hideMenus();
    selectTitle(true);
    const t = titleStyle();
    const start = { x: e.clientX, y: e.clientY, tx: t.x, ty: t.y };
    let moved = false;
    // ⌥ + drag (11.13 recording): a text copy of the title (its words and
    // style) is dragged away; the title stays. ⇧: in a straight line.
    let copy = null;
    let copyFrom = null;
    const before = snapshot();
    const offset = ev => {
      let dx = ev.clientX - start.x;
      let dy = ev.clientY - start.y;
      if (ev.shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) {
          dy = 0;
        } else {
          dx = 0;
        }
      }
      return { dx, dy };
    };
    const onMove = ev => {
      const { dx, dy } = offset(ev);
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) {
        return;
      }
      if (!moved) {
        moved = true;
        document.documentElement.classList.add("grabbing");
        if (ev.altKey || e.altKey) {
          const r = titleInput.getBoundingClientRect();
          const pr = paper.getBoundingClientRect();
          const w = W();
          copyFrom = { x: (r.left - pr.left) / w, y: (r.top - pr.top) / w, width: r.width / w + 0.01, height: r.height / w };
          const style = titleStyle();
          copy = {
            id: newId(),
            zIndex: maxZ() + 1,
            frame: { ...copyFrom },
            content: {
              type: "text",
              string: titleInput.value || "Untitled Easel",
              fontFamily: style.family,
              paragraphStyle: style.size,
              color: "black",
            },
          };
          doc.objects.push(copy);
          paper.append(renderObject(copy));
          selectTitle(false);
        }
      }
      if (copy) {
        const w = W();
        copy.frame = { ...copyFrom, x: copyFrom.x + dx / w, y: copyFrom.y + dy / w };
        place(nodes.get(copy.id), copy.frame);
        return;
      }
      titleBox.style.setProperty("--title-x", start.tx + dx / PT());
      titleBox.style.setProperty("--title-y", start.ty + dy / PT());
    };
    const onUp = ev => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.documentElement.classList.remove("grabbing");
      if (copy) {
        undoStack.push(before);
        redoStack = [];
        updateScale();
        setSelection([copy.id]);
        scheduleSave();
        return;
      }
      if (moved) {
        const { dx, dy } = offset(ev);
        setTitleStyle({ x: start.tx + dx / PT(), y: start.ty + dy / PT() });
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });
  titleBox.addEventListener("dblclick", e => {
    if (!e.target.closest("#title-tools")) {
      startTitleEditing();
    }
  });
  document.addEventListener("pointerdown", e => {
    if (titleSelected && !e.target.closest("#title-box, #title-menu")) {
      selectTitle(false);
    }
  });

  $("title-add").innerHTML = '<svg viewBox="0 0 16 16"><path d="M8 3v10M3 8h10"/></svg>';
  $("title-add").addEventListener("click", () => {
    selectTitle(false);
    const added = addObject({
      frame: { x: 0.3, y: 0.01, width: 0.4, height: 0.03 },
      content: { type: "text", string: "", fontFamily: titleStyle().family, paragraphStyle: "body" },
    });
    beginEditing(added, { isNew: true });
  });

  $("title-font").addEventListener("click", e => {
    e.stopPropagation();
    if (!titleMenu.hidden) {
      titleMenu.hidden = true;
      return;
    }
    titleMenu.textContent = "";
    const t = titleStyle();
    titleMenu.append(el("div", "menu-label", { text: "Font" }));
    for (const [family, , label] of FAMILY_LABELS) {
      const b = menuItem(titleMenu, label, () => setTitleStyle({ family }));
      b.style.fontFamily = TEXT_PARAMS[family].family;
      b.style.fontWeight = family == "hip" ? 900 : 500;
      b.setAttribute("aria-checked", t.family == family);
    }
    titleMenu.append(el("div", "menu-separator"));
    titleMenu.append(el("div", "menu-label", { text: "Size" }));
    for (const [size, label] of TITLE_SIZES) {
      menuItem(titleMenu, label, () => setTitleStyle({ size, points: 0 })).setAttribute("aria-checked", !(t.points > 0) && t.size == size);
    }
    titleMenu.append(el("div", "menu-separator"));
    titleMenu.append(el("div", "menu-label", { text: "Spacing" }));
    for (const [spacing, label] of [["tight", "Tight"], ["normal", "Normal"], ["wide", "Wide"], ["wider", "Wider"]]) {
      menuItem(titleMenu, label, () => setTitleStyle({ spacing })).setAttribute("aria-checked", t.spacing == spacing);
    }
    titleMenu.append(el("div", "menu-separator"));
    menuItem(titleMenu, "Underline", () => setTitleStyle({ underline: !t.underline })).setAttribute("aria-checked", !!t.underline);
    menuItem(titleMenu, "Reset Position", () => setTitleStyle({ x: 0, y: 0 }), { disabled: !t.x && !t.y });
    titleMenu.classList.remove("closing");
    titleMenu.hidden = false;
    const r = $("title-font").getBoundingClientRect();
    const m = titleMenu.getBoundingClientRect();
    titleMenu.style.left = `${Math.max(6, r.left - m.width - 10)}px`;
    titleMenu.style.top = `${Math.max(6, Math.min(r.top - 8, innerHeight - m.height - 6))}px`;
  });

  /* ---- export the Easel (Arc's easel.json) ---------------------------------- */

  async function exportEasel() {
    const win = topWindow();
    if (!win) {
      return;
    }
    await save();
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(win.browsingContext, "Export Easel", Ci.nsIFilePicker.modeSave);
    fp.defaultString = `${(doc.title || "Untitled Easel").replace(/[\\/:*?"<>|]/g, "-")}.json`;
    fp.appendFilter("Easel", "*.json");
    const result = await new Promise(resolve => fp.open(resolve));
    if (result == Ci.nsIFilePicker.returnCancel || !fp.file) {
      return;
    }
    const { thumbnail, ...rest } = doc;
    await IOUtils.writeJSON(fp.file.path, rest);
  }

  /* ---- drawing to an image (thumbnails and export) ------------------------------------ */

  const imageCache = new Map();
  async function cachedImage(src) {
    if (!imageCache.has(src)) {
      imageCache.set(src, loadImage(src));
    }
    return imageCache.get(src);
  }

  function resolveColor(name) {
    const probe = el("span");
    probe.style.color = `var(--easel-${name})`;
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }

  async function renderImage(width, maxHeight = Infinity) {
    const scale = width / EASEL_POINTS;
    const bottom = Math.max(0.3, ...doc.objects.map(o => o.frame.y + o.frame.height));
    const height = Math.min(maxHeight, Math.ceil((bottom + 0.05) * width));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
    ctx.fillRect(0, 0, width, height);
    for (const o of [...doc.objects].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))) {
      const f = { x: o.frame.x * width, y: o.frame.y * width, w: o.frame.width * width, h: o.frame.height * width };
      if (f.y > height) {
        continue;
      }
      const c = o.content;
      ctx.save();
      if (c.type == "shape") {
        const color = resolveColor(shapeColor(c));
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = Math.max(1, 2.5 * scale);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        if (c.kind == "rectangle") {
          ctx.rect(f.x, f.y, f.w, f.h);
        } else if (c.kind == "circle") {
          ctx.ellipse(f.x + f.w / 2, f.y + f.h / 2, f.w / 2, f.h / 2, 0, 0, Math.PI * 2);
        } else if (c.kind == "triangle") {
          ctx.moveTo(f.x + f.w / 2, f.y);
          ctx.lineTo(f.x + f.w, f.y + f.h);
          ctx.lineTo(f.x, f.y + f.h);
          ctx.closePath();
        } else if (c.kind == "freehand") {
          (c.points || []).forEach((p, i) => ctx[i ? "lineTo" : "moveTo"](f.x + p.x * f.w, f.y + p.y * f.h));
        } else if (c.arrow) {
          const path = new Path2D(c.kind == "arrow" ? arrowPath(c.arrow, f.w / scale, f.h / scale) : `M${c.arrow.start.x * f.w / scale},${c.arrow.start.y * f.h / scale} L${c.arrow.end.x * f.w / scale},${c.arrow.end.y * f.h / scale}`);
          ctx.translate(f.x, f.y);
          ctx.scale(scale, scale);
          ctx.lineWidth = 2.5;
          ctx.stroke(path);
          ctx.restore();
          continue;
        }
        if (["rectangle", "circle", "triangle"].includes(c.kind) && c.fill !== false) {
          ctx.globalAlpha = 0.75;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.stroke();
      } else if (c.type == "text") {
        const { params, size, weight } = textStyle(c);
        const node = nodes.get(o.id)?.firstChild;
        const px = node ? (parseFloat(node.style.fontSize) / TEXT_SCALE) * scale : size * scale;
        ctx.font = `${weight} ${px}px ${params.family}`;
        ctx.fillStyle = resolveColor(c.color || "black");
        ctx.textBaseline = "top";
        const center = (c.paragraphStyle ?? "body") != "body";
        ctx.textAlign = center ? "center" : "left";
        const lines = [];
        for (const para of String(c.string || "").split("\n")) {
          let line = "";
          for (const word of para.split(/(\s+)/)) {
            if (line && ctx.measureText(line + word).width > f.w - 10 * scale) {
              lines.push(line);
              line = word.trimStart();
            } else {
              line += word;
            }
          }
          lines.push(line);
        }
        lines.forEach((line, i) => {
          const y = f.y + i * px * params.lineHeight;
          if (y < f.y + f.h) {
            ctx.fillText(line, center ? f.x + f.w / 2 : f.x + 5 * scale, y);
          }
        });
      } else {
        const src = c.type == "image" ? c.src : c.image?.src;
        const img = src ? await cachedImage(src) : null;
        if (img) {
          ctx.beginPath();
          ctx.roundRect(f.x, f.y, f.w, f.h, 8 * scale);
          ctx.clip();
          if (c.type == "link") {
            ctx.drawImage(img, f.x, f.y, f.h, f.h);
          } else {
            const r = Math.max(f.w / img.naturalWidth, f.h / img.naturalHeight);
            const w = img.naturalWidth * r;
            const h = img.naturalHeight * r;
            ctx.drawImage(img, f.x + (f.w - w) / 2, f.y + (f.h - h) / 2, w, h);
          }
        } else {
          ctx.fillStyle = "rgba(128,128,128,0.25)";
          ctx.fillRect(f.x, f.y, f.w, f.h);
        }
      }
      ctx.restore();
    }
    return canvas.toDataURL("image/jpeg", 0.8);
  }

  /* ---- PDF ------------------------------------------------------------------ */

  // Each line of the Easel itself, hidden in the PDF as comments (which PDF
  // readers skip), so Import Easels can bring it back exactly.
  const PDF_MARK = "%BAEASEL1 ";
  // A PDF page can be at most 200 inches long.
  const PDF_MAX_INCHES = 199;

  /** Prints this Easel, as it looks, to a PDF file at `path`. */
  async function savePDF(path) {
    stopEditing();
    setSelection([]);
    hideMenus?.();
    await document.fonts?.ready;
    await Promise.all(
      [...document.images].map(img => (img.complete ? null : img.decode().catch(() => {})))
    );
    // Endless canvas (11.29 PM recording): the PDF is drawn at 100%, as
    // big as everything on the canvas (items can be anywhere, also left of
    // or above the page), without the 20000px of room around the page.
    const zoomBefore = zoom;
    const scrollBefore = [scroller.scrollLeft, scroller.scrollTop];
    if (Math.abs(zoom - 1) > 0.001) {
      setZoom(1);
    }
    fontEpoch++;
    updateScale();
    const w = W();
    const titleH = paper.offsetTop;
    const frames = doc.objects.map(o => o.frame);
    const minX = Math.min(0, ...frames.map(f => f.x));
    const maxX = Math.max(1, ...frames.map(f => f.x + f.width));
    const minY = Math.min(0, ...frames.map(f => f.y));
    const maxY = Math.max(0.25, ...frames.map(f => f.y + f.height));
    const MARGIN = 24;
    const left = minX < 0 ? Math.ceil(-minX * w) + MARGIN : 0;
    const right = maxX > 1 ? Math.ceil((maxX - 1) * w) + MARGIN : 0;
    // Items above the canvas's top (over or above the title).
    const top = Math.max(0, Math.ceil(-minY * w - titleH)) + (minY * w < -titleH ? MARGIN : 0);
    const paperHeight = Math.ceil((maxY + 0.05) * w);
    const width = left + Math.ceil(w) + right;
    const height = top + titleH + paperHeight + 2;
    const layout = document.createElement("style");
    layout.textContent = `@media print {
      #page { width: ${w}px !important; margin: ${top}px 0 0 ${left}px !important; }
      #paper { height: ${paperHeight}px !important; }
      #paper::before { display: none !important; }
      #props, #props-toggle, #zoom-control, #canvas-panel { display: none !important; }
    }`;
    document.head.append(layout);
    const PSSVC = Cc["@mozilla.org/gfx/printsettings-service;1"].getService(Ci.nsIPrintSettingsService);
    const ps = PSSVC.createNewPrintSettings();
    ps.printerName = "Mozilla Save to PDF";
    ps.outputDestination = Ci.nsIPrintSettings.kOutputDestinationFile;
    ps.outputFormat = Ci.nsIPrintSettings.kOutputFormatPDF;
    ps.toFileName = path;
    ps.printSilent = true;
    ps.paperSizeUnit = Ci.nsIPrintSettings.kPaperSizeInches;
    // One page as big as the Easel (very long ones go on to more pages).
    ps.paperWidth = width / 96;
    ps.paperHeight = Math.min(height / 96, PDF_MAX_INCHES);
    for (const side of ["Top", "Bottom", "Left", "Right"]) {
      ps[`margin${side}`] = 0;
      ps[`unwriteableMargin${side}`] = 0;
      ps[`edge${side}`] = 0;
    }
    for (const part of ["headerStrLeft", "headerStrCenter", "headerStrRight", "footerStrLeft", "footerStrCenter", "footerStrRight"]) {
      ps[part] = "";
    }
    ps.printBGColors = true;
    ps.printBGImages = true;
    ps.shrinkToFit = false;
    ps.scaling = 1;
    document.documentElement.setAttribute("printing-pdf", "true");
    try {
      await window.browsingContext.print(ps);
    } finally {
      document.documentElement.removeAttribute("printing-pdf");
      layout.remove();
      if (Math.abs(zoomBefore - 1) > 0.001) {
        setZoom(zoomBefore);
      }
      updateScale();
      scroller.scrollLeft = scrollBefore[0];
      scroller.scrollTop = scrollBefore[1];
    }
    await addEaselToPDF(path);
  }

  async function addEaselToPDF(path) {
    const bytes = await IOUtils.read(path);
    const end = new TextDecoder("latin1").decode(bytes.subarray(Math.max(0, bytes.length - 1024)));
    const at = [...end.matchAll(/startxref\s+(\d+)/g)].pop()?.[1];
    if (!at) {
      return;
    }
    const { thumbnail, ...easel } = doc;
    const utf8 = new TextEncoder().encode(JSON.stringify(easel));
    let binary = "";
    for (let i = 0; i < utf8.length; i += 0x8000) {
      binary += String.fromCharCode(...utf8.subarray(i, i + 0x8000));
    }
    const base64 = btoa(binary);
    let tail = `\n% ${BRAND_NAME} Easel: the Easel itself, so it can be imported back.\n`;
    for (let i = 0; i < base64.length; i += 76) {
      tail += PDF_MARK + base64.slice(i, i + 76) + "\n";
    }
    tail += `startxref\n${at}\n%%EOF\n`;
    await IOUtils.write(path, new TextEncoder().encode(tail), { mode: "append" });
  }

  async function exportPDF() {
    const win = topWindow();
    if (!win) {
      return;
    }
    await save();
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(win.browsingContext, "Export as PDF", Ci.nsIFilePicker.modeSave);
    fp.defaultString = `${(doc.title || "Untitled Easel").replace(/[\\/:*?"<>|]/g, "-")}.pdf`;
    fp.appendFilter("PDF", "*.pdf");
    const result = await new Promise(resolve => fp.open(resolve));
    if (result == Ci.nsIFilePicker.returnCancel || !fp.file) {
      return;
    }
    try {
      await savePDF(fp.file.path);
    } catch (e) {
      console.error("Easel: PDF", e);
    }
  }

  async function exportImage() {
    const url = await renderImage(2000);
    const a = el("a", "", { href: url, download: `${doc.title || "Untitled Easel"}.jpg` });
    document.body.append(a);
    a.click();
    a.remove();
  }

  /* ---- start ---------------------------------------------------------------- */

  /* ---- layout tools (10.23 recording) --------------------------------- */


  // Moves items to new frames as one undo step.
  function setFrames(changes, { undoable = true } = {}) {
    if (!changes.size) {
      return;
    }
    if (undoable) {
      pushUndo();
    }
    for (const [object, frame] of changes) {
      object.frame = frame;
      place(nodes.get(object.id), frame);
    }
    updateScale();
    positionHandles();
    positionObjectMenu();
    drawProps();
    scheduleSave();
  }

  const selectedObjects = () => [...selection].map(objectById).filter(Boolean);

  function alignSelection(edge) {
    const items = selectedObjects();
    const box = bounds(items.map(o => o.frame));
    const changes = new Map();
    for (const o of items) {
      const f = { ...o.frame };
      if (edge == "left") f.x = box.x;
      if (edge == "center") f.x = box.x + box.width / 2 - f.width / 2;
      if (edge == "right") f.x = box.x + box.width - f.width;
      if (edge == "top") f.y = box.y;
      if (edge == "middle") f.y = box.y + box.height / 2 - f.height / 2;
      if (edge == "bottom") f.y = box.y + box.height - f.height;
      changes.set(o, f);
    }
    setFrames(changes);
  }

  // Equal room between items, first and last staying where they are.
  function spreadSelection(axis) {
    const size = axis == "x" ? "width" : "height";
    const items = selectedObjects().sort((a, b) => a.frame[axis] - b.frame[axis]);
    if (items.length < 3) {
      return;
    }
    const start = items[0].frame[axis];
    const end = Math.max(...items.map(o => o.frame[axis] + o.frame[size]));
    const total = items.reduce((sum, o) => sum + o.frame[size], 0);
    const gap = (end - start - total) / (items.length - 1);
    let at = start;
    const changes = new Map();
    for (const o of items) {
      changes.set(o, { ...o.frame, [axis]: at });
      at += o.frame[size] + gap;
    }
    setFrames(changes);
  }

  // Every item takes the first picked item's size (pictures keep their
  // crop; they fill the new frame).
  function sameSizeSelection() {
    const items = selectedObjects();
    const first = items[0].frame;
    const changes = new Map();
    for (const o of items.slice(1)) {
      changes.set(o, { ...o.frame, width: first.width, height: first.height });
    }
    setFrames(changes);
  }

  // Rows and columns, in reading order (top to bottom, left to right),
  // from the group's top left corner; each cell is as big as the largest
  // item, each item centred in its cell.
  function arrangeGrid(options = {}) {
    const items = selectedObjects();
    if (items.length < 2) {
      return;
    }
    if (!arranging) {
      arranging = { columns: Math.ceil(Math.sqrt(items.length)), gap: 16, before: snapshot() };
      undoStack.push(arranging.before);
      redoStack = [];
    }
    Object.assign(arranging, options);
    const rowTolerance = Math.min(...items.map(o => o.frame.height)) / 2;
    const ordered = items.sort((a, b) =>
      Math.abs(a.frame.y - b.frame.y) > rowTolerance ? a.frame.y - b.frame.y : a.frame.x - b.frame.x
    );
    const box = bounds(ordered.map(o => o.frame));
    const cellW = Math.max(...ordered.map(o => o.frame.width));
    const cellH = Math.max(...ordered.map(o => o.frame.height));
    const gap = arranging.gap / EASEL_POINTS;
    const changes = new Map();
    ordered.forEach((o, i) => {
      const col = i % arranging.columns;
      const row = Math.floor(i / arranging.columns);
      changes.set(o, {
        ...o.frame,
        x: box.x + col * (cellW + gap) + (cellW - o.frame.width) / 2,
        y: box.y + row * (cellH + gap) + (cellH - o.frame.height) / 2,
      });
    });
    setFrames(changes, { undoable: false });
    drawProps();
  }

  function centerOnPage(object) {
    setFrames(new Map([[object, { ...object.frame, x: 0.5 - object.frame.width / 2 }]]));
  }

  /* ---- replace an image in place ---------------------------------------- */

  const replaceInput = el("input", "", { type: "file", accept: "image/*", hidden: "" });
  document.body.append(replaceInput);
  let replacing = null;
  function replaceImage(object) {
    replacing = object;
    replaceInput.value = "";
    replaceInput.click();
  }
  // Also used by tests: replaces with a picture given as a Blob.
  async function replaceImageWith(object, blob) {
    if (!object || !blob?.type?.startsWith("image/")) {
      return;
    }
    const src = await blobToDataURL(blob);
    if (!(await loadImage(src))) {
      return;
    }
    pushUndo();
    // Same place and size: the new picture fills the frame, cropped.
    object.content = { ...object.content, src, altText: blob.name || object.content.altText || "" };
    rerender(object);
    showSelection();
    scheduleSave();
  }
  replaceInput.addEventListener("change", async () => {
    const file = replaceInput.files?.[0];
    const object = replacing;
    replacing = null;
    await replaceImageWith(object, file);
  });

  /* ---- canvas: background colour and grid --------------------------------- */

  const GRID_SIZES = [8, 16, 32, 64];
  const BACKGROUNDS = [
    ["", "Default"],
    ["#ffffff", "White"],
    ["#f4f1ea", "Paper"],
    ["#e9edf2", "Mist"],
    ["#1d1f24", "Graphite"],
    ["#0b1a33", "Navy"],
    ["#000000", "Black"],
  ];
  const gridSnapOn = () => !!(doc?.grid?.snap && doc.grid.type && doc.grid.type != "none");
  const gridStep = () => (doc?.grid?.size || 16) / EASEL_POINTS;

  function applyCanvas() {
    const root = document.documentElement;
    const bg = /^#[0-9a-f]{6}$/i.test(doc.background || "") ? doc.background : "";
    if (bg) {
      root.style.setProperty("--page", bg);
      const n = parseInt(bg.slice(1), 16);
      const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
      // Text, tools and menus follow the canvas: dark on a light one.
      root.style.colorScheme = lum > 0.55 ? "light" : "dark";
    } else {
      root.style.removeProperty("--page");
      root.style.colorScheme = "";
    }
    const type = doc.grid?.type || "none";
    paper.dataset.grid = type;
    root.style.setProperty("--grid-size", String(doc.grid?.size || 16));
  }

  function openCanvasPanel() {
    hideMenus();
    if (!canvasPanel) {
      canvasPanel = el("div", "", { id: "canvas-panel", role: "dialog", "aria-label": "Canvas" });
      canvasPanel.addEventListener("pointerdown", e => e.stopPropagation());
      document.body.append(canvasPanel);
    }
    drawCanvasPanel();
    canvasPanel.hidden = false;
  }

  function drawCanvasPanel(panel = canvasPanel) {
    panel.textContent = "";
    doc.grid ??= { type: "none", size: 16, snap: false };
    const change = fn => {
      fn();
      applyCanvas();
      drawCanvasPanel(panel);
      scheduleSave();
    };
    const section = title => panel.append(el("div", "cp-title", { text: title }));
    const seg = (items, current, onPick) => {
      const row = el("div", "cp-seg");
      for (const [value, label] of items) {
        const b = el("button", "cp-seg-button", { type: "button", text: label });
        b.setAttribute("aria-pressed", String(value) == String(current));
        b.addEventListener("click", () => onPick(value));
        row.append(b);
      }
      panel.append(row);
    };

    section("Background");
    const swatches = el("div", "cp-swatches");
    for (const [hex, name] of BACKGROUNDS) {
      const b = el("button", "cp-swatch", { type: "button", title: name, "aria-label": name });
      b.style.setProperty("--sw", hex || "light-dark(#fefdfe, #000000)");
      b.toggleAttribute("data-default", !hex);
      b.setAttribute("aria-pressed", (doc.background || "") == hex);
      b.addEventListener("click", () => change(() => (doc.background = hex)));
      swatches.append(b);
    }
    // Any colour.
    const custom = el("label", "cp-swatch cp-custom", { title: "Any colour" });
    const known = BACKGROUNDS.some(([hex]) => hex == (doc.background || ""));
    custom.setAttribute("aria-pressed", !known);
    if (!known) {
      custom.style.setProperty("--sw", doc.background);
    }
    const input = el("input", "", { type: "color", value: /^#[0-9a-f]{6}$/i.test(doc.background || "") ? doc.background : "#336699" });
    input.addEventListener("input", () => {
      doc.background = input.value;
      applyCanvas();
      scheduleSave();
    });
    input.addEventListener("change", () => drawCanvasPanel(panel));
    custom.append(input);
    swatches.append(custom);
    panel.append(swatches);

    section("Grid");
    seg([["none", "None"], ["dots", "Dots"], ["lines", "Lines"]], doc.grid.type, v => change(() => (doc.grid.type = v)));
    if (doc.grid.type != "none") {
      section("Grid size");
      seg(GRID_SIZES.map(n => [n, String(n)]), doc.grid.size, v => change(() => (doc.grid.size = Number(v))));
      const snapRow = el("label", "cp-check");
      const box = el("input", "", { type: "checkbox" });
      box.checked = !!doc.grid.snap;
      box.addEventListener("change", () => change(() => (doc.grid.snap = box.checked)));
      snapRow.append(box, document.createTextNode("Snap items to the grid"));
      panel.append(snapRow);
    }
  }

  /* ---- Properties panel (10.34 recording) ------------------------------
   * On the right, like Photoshop's: with nothing selected, the Canvas
   * (background, grid, snap); with a selection, its position and size in
   * Easel points, Replace Image, Align, Arrange and Order. */

  function showProps(on) {
    props.hidden = !on;
    document.documentElement.classList.toggle("props-open", on);
    try {
      localStorage.setItem("easel-props", on ? "1" : "0");
    } catch (e) {}
    propsToggle.setAttribute("aria-pressed", on);
    drawProps();
  }

  function drawProps() {
    if (!props || props.hidden || !doc) {
      return;
    }
    props.textContent = "";
    const items = selectedObjects();
    const head = (title, sub) => {
      const h = el("div", "pp-head");
      h.append(el("div", "pp-name", { text: title }));
      if (sub) {
        h.append(el("div", "pp-sub", { text: sub }));
      }
      props.append(h);
    };
    const section = title => {
      const box = el("section", "pp-section");
      box.append(el("div", "cp-title", { text: title }));
      props.append(box);
      return box;
    };
    const iconButton = (icon, title, action, pressed = null) => {
      const b = el("button", "pp-icon", { type: "button", title, "aria-label": title, "data-label": title });
      b.innerHTML = svgIcon(icon);
      if (pressed !== null) {
        b.setAttribute("aria-pressed", pressed);
      }
      b.addEventListener("click", action);
      return b;
    };
    const wideButton = (label, action) => {
      const b = el("button", "pp-button", { type: "button", text: label });
      b.addEventListener("click", action);
      return b;
    };

    if (!items.length) {
      head(doc.title || "Untitled Easel", `${doc.objects.length} ${doc.objects.length == 1 ? "item" : "items"}`);
      const box = section("Canvas");
      const inner = el("div", "pp-canvas");
      box.append(inner);
      drawCanvasPanel(inner);
      const view = section("View");
      const row = el("div", "pp-row");
      row.append(wideButton("Fit All", fitAll), wideButton("100%", () => setZoom(1)));
      view.append(row);
      return;
    }

    const kind = o => ({ text: "Text", shape: o.content.kind ? o.content.kind[0].toUpperCase() + o.content.kind.slice(1) : "Shape", image: "Image", webCard: "Web Card", link: "Link" })[o.content.type] || "Item";
    head(items.length == 1 ? kind(items[0]) : `${items.length} items`, items.length == 1 && items[0].content.type == "image" ? items[0].content.altText || "" : "");

    // Position and size, in Easel points (the page is 1000 wide).
    const box = bounds(items.map(o => o.frame));
    const geo = section("Position & Size");
    const grid = el("div", "pp-geo");
    const field = (label, key) => {
      const wrap = el("label", "pp-field");
      const input = el("input", "", { type: "number", step: "1", value: String(Math.round(box[key] * EASEL_POINTS)) });
      input.addEventListener("change", () => {
        const value = Number(input.value) / EASEL_POINTS;
        if (!Number.isFinite(value) || ((key == "width" || key == "height") && value <= 0)) {
          return;
        }
        const changes = new Map();
        for (const o of items) {
          const f = { ...o.frame };
          if (key == "x") f.x += value - box.x;
          if (key == "y") f.y += value - box.y;
          if (key == "width") {
            const k = value / box.width;
            f.x = box.x + (f.x - box.x) * k;
            f.width *= k;
            if (lockRatio) {
              f.y = box.y + (f.y - box.y) * k;
              f.height *= k;
            }
          }
          if (key == "height") {
            const k = value / box.height;
            f.y = box.y + (f.y - box.y) * k;
            f.height *= k;
            if (lockRatio) {
              f.x = box.x + (f.x - box.x) * k;
              f.width *= k;
            }
          }
          changes.set(o, f);
        }
        setFrames(changes);
      });
      wrap.append(el("span", "", { text: label }), input);
      return wrap;
    };
    grid.append(field("X", "x"), field("Y", "y"), field("W", "width"), field("H", "height"));
    const lock = el("button", "pp-lock", { type: "button", title: "Keep proportions", "aria-label": "Keep proportions", text: lockRatio ? "🔗" : "⛓︎" });
    lock.setAttribute("aria-pressed", lockRatio);
    lock.addEventListener("click", () => {
      lockRatio = !lockRatio;
      drawProps();
    });
    grid.append(lock);
    geo.append(grid);
    if (items.length == 1) {
      const row = el("div", "pp-row");
      row.append(wideButton("Centre on Page", () => centerOnPage(items[0])));
      geo.append(row);
    }

    if (items.length == 1 && items[0].content.type == "image") {
      const image = section("Image");
      const row = el("div", "pp-row");
      row.append(wideButton("Replace Image…", () => replaceImage(items[0])));
      image.append(row);
    }

    if (items.length >= 2) {
      const align = section("Align");
      const row = el("div", "pp-icons");
      for (const [icon, title, edge] of [
        ["alignLeft", "Align Left", "left"],
        ["alignCenter", "Align Centres", "center"],
        ["alignRight", "Align Right", "right"],
        ["alignTop", "Align Top", "top"],
        ["alignMiddle", "Align Middles", "middle"],
        ["alignBottom", "Align Bottom", "bottom"],
      ]) {
        row.append(iconButton(icon, title, () => alignSelection(edge)));
      }
      align.append(row);

      const arrange = section("Arrange");
      const row2 = el("div", "pp-icons");
      if (items.length >= 3) {
        row2.append(iconButton("spreadH", "Spread Evenly Across", () => spreadSelection("x")));
        row2.append(iconButton("spreadV", "Spread Evenly Down", () => spreadSelection("y")));
      }
      row2.append(iconButton("sameSize", "Same Size as the First", sameSizeSelection));
      row2.append(iconButton("grid", "Arrange as Grid", () => arrangeGrid(), arranging ? true : null));
      arrange.append(row2);
      if (arranging) {
        const stepper = (label, value, onMinus, onPlus) => {
          const r = el("div", "pp-stepper");
          const minus = el("button", "pp-step", { type: "button", text: "−", "aria-label": `Fewer ${label.toLowerCase()}` });
          const plus = el("button", "pp-step", { type: "button", text: "+", "aria-label": `More ${label.toLowerCase()}` });
          minus.addEventListener("click", onMinus);
          plus.addEventListener("click", onPlus);
          r.append(el("span", "pp-step-label", { text: label }), minus, el("span", "pp-step-value", { text: String(value) }), plus);
          return r;
        };
        arrange.append(
          stepper("Columns", arranging.columns, () => arrangeGrid({ columns: Math.max(1, arranging.columns - 1) }), () => arrangeGrid({ columns: Math.min(items.length, arranging.columns + 1) })),
          stepper("Gap", arranging.gap, () => arrangeGrid({ gap: Math.max(0, arranging.gap - 4) }), () => arrangeGrid({ gap: Math.min(200, arranging.gap + 4) }))
        );
      }
    }

    const order = section("Order");
    const row3 = el("div", "pp-row");
    row3.append(
      wideButton("Bring to Front", () => reorder(new Set(selection), true)),
      wideButton("Send to Back", () => reorder(new Set(selection), false))
    );
    order.append(row3);
    const row4 = el("div", "pp-row");
    const del = wideButton("Delete", () => removeObjects(new Set(selection)));
    del.classList.add("pp-danger");
    row4.append(wideButton("Duplicate", duplicateSelection), del);
    order.append(row4);
  }

  let lockRatio = true;
  const props = el("aside", "", { id: "props", "aria-label": "Properties" });
  props.addEventListener("pointerdown", e => e.stopPropagation());
  props.addEventListener("keydown", e => e.stopPropagation());
  document.body.append(props);
  const propsToggle = el("button", "", { id: "props-toggle", type: "button", "aria-label": "Properties", "data-label": "Properties" });
  propsToggle.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="4" width="13" height="12" rx="2"/><path d="M12 4v12"/></svg>';
  propsToggle.addEventListener("click", () => showProps(props.hidden));
  $("more-wrap").prepend(propsToggle);

  // Zoom control (bottom right): − 100% +; the number goes back to 100%.
  const zoomBox = el("div", "", { id: "zoom-control" });
  const zoomOut = el("button", "zc-button", { type: "button", "aria-label": "Zoom Out", "data-label": "Zoom Out", text: "−" });
  const zoomLabel = el("button", "zc-label", { type: "button", "aria-label": "Zoom to 100%", "data-label": "Zoom to 100%", text: "100%" });
  const zoomIn = el("button", "zc-button", { type: "button", "aria-label": "Zoom In", "data-label": "Zoom In", text: "+" });
  zoomOut.addEventListener("click", () => setZoom(zoom / 1.25));
  zoomIn.addEventListener("click", () => setZoom(zoom * 1.25));
  zoomLabel.addEventListener("click", () => setZoom(1));
  zoomBox.append(zoomOut, zoomLabel, zoomIn);
  $("more-wrap").prepend(zoomBox);

  // Everything in view: the title and every item, centred.
  function fitAll({ maxZoom = 2 } = {}) {
    const r = scroller.getBoundingClientRect();
    const visibleWidth = (props.hidden ? r.width : props.getBoundingClientRect().left - r.left) - 120;
    const all = doc.objects.length ? bounds(doc.objects.map(o => o.frame)) : { x: 0, y: 0, width: 1, height: 0.6 };
    const k = Math.min(visibleWidth / (all.width * W()), (r.height - 160) / (Math.max(0.05, all.height) * W()));
    setZoom(Math.min(maxZoom, zoom * k));
    centreOn(all);
  }

  // Scrolls so that a box (in page fractions) is in the middle of the view.
  function centreOn(box) {
    const r = scroller.getBoundingClientRect();
    const p = paper.getBoundingClientRect();
    const w = W();
    const right = props.hidden ? r.right : props.getBoundingClientRect().left;
    scroller.scrollLeft += p.left + (box.x + box.width / 2) * w - (r.left + right) / 2;
    scroller.scrollTop += p.top + (box.y + box.height / 2) * w - (r.top + r.bottom) / 2;
  }

  // Panning: two fingers on the trackpad (the canvas scrolls natively),
  // or hold Space, or the middle mouse button, and drag.
  let spaceDown = false;
  let pan = null;
  document.addEventListener("keydown", e => {
    if (e.code == "Space" && !editing && !e.target.closest?.("input, textarea, [contenteditable='true']")) {
      if (!spaceDown) {
        spaceDown = true;
        document.documentElement.classList.add("panning");
      }
      e.preventDefault();
    }
  });
  document.addEventListener("keyup", e => {
    if (e.code == "Space") {
      spaceDown = false;
      document.documentElement.classList.remove("panning");
    }
  });
  scroller.addEventListener(
    "pointerdown",
    e => {
      if (!(spaceDown && e.button == 0) && e.button != 1) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      pan = { x: e.clientX, y: e.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };
      document.documentElement.classList.add("panning-now");
      scroller.setPointerCapture(e.pointerId);
    },
    true
  );
  scroller.addEventListener("pointermove", e => {
    if (pan) {
      scroller.scrollLeft = pan.left - (e.clientX - pan.x);
      scroller.scrollTop = pan.top - (e.clientY - pan.y);
    }
  });
  const endPan = () => {
    pan = null;
    document.documentElement.classList.remove("panning-now");
  };
  scroller.addEventListener("pointerup", endPan);
  scroller.addEventListener("pointercancel", endPan);

  // Clicking anywhere empty (around the page too, not only on the canvas)
  // deselects (10.23 recording).
  $("scroller").addEventListener("pointerdown", e => {
    if (e.button != 0 || e.target.closest("#paper, #title-box")) {
      return;
    }
    hideMenus();
    stopEditing();
    selectTitle(false);
    setSelection([]);
  });

  async function start() {
    theme();
    try {
      Services.prefs.addObserver("zen.view.window.scheme", theme);
      window.addEventListener("unload", () => Services.prefs.removeObserver("zen.view.window.scheme", theme));
    } catch (e) {}
    if (!ID) {
      location.replace(new URL(`?id=${newId()}`, location.href).href);
      return;
    }
    await load();
    document.documentElement.dataset.palette = doc.palette;
    applyCanvas();
    titleInput.value = doc.title || "";
    document.title = doc.title || "Untitled Easel";
    titleInput.addEventListener("input", () => {
      doc.title = titleInput.value.trim();
      document.title = doc.title || "Untitled Easel";
      fitTitle();
      scheduleSave();
    });
    applyTitleStyle();
    paper.dataset.tool = tool;
    renderAll();
    new ResizeObserver(() => updateScale()).observe(paper);
    // Endless canvas: open on the page (its title at the top, centred).
    let propsOn = true;
    try {
      propsOn = localStorage.getItem("easel-props") != "0";
    } catch (e) {}
    showProps(propsOn);
    requestAnimationFrame(() => {
      if (doc.objects.length) {
        // Everything in view, never larger than 100%; the title above.
        fitAll({ maxZoom: 1 });
        const all = bounds(doc.objects.map(o => o.frame));
        const titleTop = page.getBoundingClientRect().top;
        const contentTop = paper.getBoundingClientRect().top + all.y * W();
        if (contentTop - titleTop < scroller.clientHeight / 2) {
          scroller.scrollTop += titleTop - scroller.getBoundingClientRect().top - 16;
        }
        return;
      }
      const r = scroller.getBoundingClientRect();
      const right = props.hidden ? r.right : props.getBoundingClientRect().left;
      scroller.scrollLeft = page.offsetLeft - ((right - r.left) - page.offsetWidth) / 2;
      scroller.scrollTop = page.offsetTop - 16;
    });
    // The Easel's own fonts can arrive after the first layout: fit the text
    // again then, or words get cut off.
    const refit = () => {
      fontEpoch++;
      updateScale();
    };
    document.fonts?.ready.then(refit);
    document.fonts?.addEventListener("loadingdone", refit);
    scroller.addEventListener("scroll", positionObjectMenu, { passive: true });
    window.addEventListener("beforeunload", () => {
      if (doc && !QUIET) {
        stopEditing();
        save();
      }
    });
    if (fresh) {
      save();
      startTitleEditing();
    } else if (!doc.thumbnail || new URLSearchParams(location.search).has("picture")) {
      // Brought in from a file (exports have no picture): draw its picture
      // for the Library, without counting as an edit.
      await document.fonts?.ready;
      save({ pictureOnly: true });
    }
    // For tests.
    // For tests, and for the Library (pictures and PDFs).
    window.coreEasel = { get doc() { return doc; }, get zoom() { return zoom; }, addObject, setTool, save, renderImage, savePDF, setZoom, reorder, setSelection, alignSelection, spreadSelection, sameSizeSelection, arrangeGrid, replaceImageWith, openCanvasPanel, applyCanvas, showProps, fitAll, centreOn };
  }

  window.addEventListener("DOMContentLoaded", () => {
    start().catch(e => console.error("Easel:", e));
  });
})();
