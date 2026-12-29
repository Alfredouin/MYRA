/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Later page (8 Dec 2026): everything saved with ⌃⌥-click, grouped by
// day, session, site or name, with search, filters and multi-select.

const { CoreLater } = ChromeUtils.importESModule(
  "chrome://browser/content/zen-components/CoreLater.sys.mjs"
);
const { colorPicker } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreColorPicker.sys.mjs");

const $ = s => document.querySelector(s);
const PREFIX = "core.later.page.";
const state = {
  group: Services.prefs.getStringPref(PREFIX + "group", "day"),
  show: "all",
  size: Services.prefs.getStringPref(PREFIX + "size", "big"),
  query: "",
  selecting: false,
  selected: new Set(),
  place: "all", // "all" or a folder id (7.55 recording)
  editing: null, // folder id being renamed, or "new"
};
// Light or dark (11.29 recording): Auto follows MYRA's own setting.
const SCHEME_PREF = PREFIX + "scheme";
const lightQuery = window.matchMedia("(prefers-color-scheme: light)");
const schemeChoice = () => Services.prefs.getStringPref(SCHEME_PREF, "auto");
function applyScheme() {
  const v = schemeChoice();
  const light = v == "light" || (v != "dark" && lightQuery.matches);
  document.documentElement.dataset.scheme = light ? "light" : "dark";
}
applyScheme();
lightQuery.addEventListener("change", applyScheme);
const schemeObserver = { observe: () => (applyScheme(), setSeg("#scheme", schemeChoice())) };
Services.prefs.addObserver(SCHEME_PREF, schemeObserver);
window.addEventListener("unload", () => Services.prefs.removeObserver(SCHEME_PREF, schemeObserver));

let items = [];
let folders = [];
let sessions = {};

/* ---------- helpers ---------- */

function h(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) {
      continue;
    }
    if (k == "text") {
      node.textContent = v;
    } else if (k.startsWith("on")) {
      node.addEventListener(k.slice(2), v);
    } else {
      node.setAttribute(k, v === true ? "" : v);
    }
  }
  node.append(...kids.flat().filter(x => x != null && x !== false));
  return node;
}

const win = () => Services.wm.getMostRecentWindow("navigator:browser");
const KEYS = { "ctrl-alt": ["⌃", "⌥"], "meta-alt": ["⌘", "⌥"], "shift-alt": ["⇧", "⌥"] };
const keys = () => KEYS[Services.prefs.getStringPref("core.later.shortcut", "ctrl-alt")] ?? KEYS["ctrl-alt"];

function hue(text) {
  let n = 0;
  for (const ch of text) {
    n = (n * 31 + ch.charCodeAt(0)) % 360;
  }
  return n;
}

function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) {
    return "just now";
  }
  if (s < 3600) {
    return Math.floor(s / 60) + " min ago";
  }
  if (s < 86400) {
    return Math.floor(s / 3600) + " h ago";
  }
  const d = Math.floor(s / 86400);
  if (d < 7) {
    return d == 1 ? "yesterday" : d + " days ago";
  }
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function dayLabel(t) {
  const d = new Date(t);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  const diff = Math.round((today - day) / 86400000);
  if (diff == 0) {
    return "Today";
  }
  if (diff == 1) {
    return "Yesterday";
  }
  if (diff < 7) {
    return d.toLocaleDateString(undefined, { weekday: "long" });
  }
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: d.getFullYear() == today.getFullYear() ? undefined : "numeric",
  });
}

function siteName(site) {
  const known = { "youtube.com": "YouTube", "m.youtube.com": "YouTube", "youtu.be": "YouTube", "x.com": "X", "twitter.com": "X", "github.com": "GitHub", "reddit.com": "Reddit" };
  return known[site] || site;
}

function icon(item) {
  return item.icon || (/^https?:/.test(item.url) ? `page-icon:${item.url}` : "");
}

/* ---------- link previews (7.54 recording) ----------
 * A link without a picture gets one: the site's own share picture
 * (og:image) when it has one, otherwise a snapshot of the page taken
 * in the background (CoreLater.ensureShot). Found pictures are kept. */

const previews = new Map(); // item id -> Promise<src | null>
const blobs = new Map(); // url -> blob: address of a snapshot

/** Resolves to src if it loads and is not a blank picture. */
const imageLoads = src =>
  new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 8 ? src : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });

async function shareImage(url) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 8000);
  try {
    const res = await fetch(url, { signal: stop.signal, credentials: "omit" });
    if (!/html/.test(res.headers.get("content-type") || "")) {
      return null;
    }
    const text = (await res.text()).slice(0, 4000000);
    // Big pages (Pinterest, ~1.5 MB) put the tag far down: look for it in
    // the whole text first.
    for (const tag of text.matchAll(/<meta\b[^>]*>/gi)) {
      const t = tag[0];
      if (/(property|name|itemprop)\s*=\s*["'](og:image(:url|:secure_url)?|twitter:image(:src)?)["']/i.test(t)) {
        const m = t.match(/content\s*=\s*["']([^"']+)["']/i);
        if (m) {
          const src = m[1].replace(/&amp;/g, "&");
          const ok = await imageLoads(new URL(src, res.url || url).href);
          if (ok) {
            return ok;
          }
        }
      }
    }
    const html = text.slice(0, 800000);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const pick = sel => doc.querySelector(sel)?.getAttribute("content") || doc.querySelector(sel)?.getAttribute("href");
    const src =
      pick('meta[property="og:image"]') ||
      pick('meta[property="og:image:url"]') ||
      pick('meta[property="og:image:secure_url"]') ||
      pick('meta[name="twitter:image"]') ||
      pick('meta[name="twitter:image:src"]') ||
      pick('meta[itemprop="image"]') ||
      pick('link[rel="image_src"]');
    return src ? await imageLoads(new URL(src, res.url || url).href) : null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function snapshot(url) {
  if (blobs.has(url)) {
    return blobs.get(url);
  }
  const bytes = await CoreLater.shot(url);
  if (!bytes) {
    return null;
  }
  const src = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
  blobs.set(url, src);
  return src;
}

/* Every preview is made small once and kept on disk (8.02 recording):
 * after that it shows straight from the profile, never from the web. */
const PREVIEW_W = 480;
const localUrls = new Map(); // item id -> blob: address
let shrinking = Promise.resolve();

async function shrink(src) {
  const res = await fetch(src, { credentials: "omit" });
  if (!res.ok) {
    return null;
  }
  const bitmap = await createImageBitmap(await res.blob());
  const scale = Math.min(1, PREVIEW_W / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#14161c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.8));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/** Makes a kept copy of a picture for an item (one at a time). */
function keep(item, src) {
  if (item.local || !src) {
    return;
  }
  item.local = true;
  shrinking = shrinking.then(async () => {
    try {
      const bytes = await shrink(src);
      if (bytes) {
        await CoreLater.savePreview(item.id, bytes);
      } else {
        item.local = false;
      }
    } catch (e) {
      item.local = false;
    }
  });
}

async function localPreview(item) {
  if (localUrls.has(item.id)) {
    return localUrls.get(item.id);
  }
  const bytes = await CoreLater.previewBytes(item.id);
  if (!bytes) {
    return null;
  }
  const src = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
  localUrls.set(item.id, src);
  return src;
}

function preview(item) {
  if (!previews.has(item.id)) {
    previews.set(
      item.id,
      (async () => {
        if (item.shot) {
          const src = await snapshot(item.url);
          keep(item, src);
          return src;
        }
        const share = await shareImage(item.url);
        if (share) {
          item.thumb = share;
          CoreLater.setPreview(item.id, { thumb: share });
          keep(item, share);
          return share;
        }
        if (await CoreLater.ensureShot(item.url).catch(() => false)) {
          item.shot = true;
          CoreLater.setPreview(item.id, { shot: true });
          const src = await snapshot(item.url);
          keep(item, src);
          return src;
        }
        CoreLater.setPreview(item.id, { noPreview: true });
        return null;
      })()
    );
  }
  return previews.get(item.id);
}

function openUrls(list, { background = false } = {}) {
  const w = win();
  if (!w) {
    return;
  }
  const tabs = list.map(item =>
    w.gBrowser.addTrustedTab(item.url, {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      inBackground: true,
    })
  );
  if (!background && tabs[0]) {
    w.gBrowser.selectedTab = tabs[0];
  }
}

/* ---------- filtering and grouping ---------- */

function visible() {
  const q = state.query.toLowerCase();
  const inFolder = state.place != "all" && folders.some(f => f.id == state.place);
  return items.filter(i => {
    if (inFolder && i.folder != state.place) {
      return false;
    }
    if (state.show == "watched" ? !i.watched : state.show != "all" && i.kind != state.show) {
      return false;
    }
    if (q && !`${i.title} ${i.site} ${siteName(i.site)} ${i.channel} ${i.url}`.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });
}

function groups(list) {
  const map = new Map();
  const put = (key, meta, item) => {
    if (!map.has(key)) {
      map.set(key, { ...meta, items: [] });
    }
    map.get(key).items.push(item);
  };
  if (state.group == "day") {
    for (const i of list) {
      const d = new Date(i.added);
      put(d.toDateString(), { title: dayLabel(i.added), order: -i.added }, i);
    }
  } else if (state.group == "session") {
    const runs = Object.entries(sessions).sort((a, b) => b[1] - a[1]);
    for (const i of list) {
      const started = sessions[i.session] ?? i.added;
      const n = runs.findIndex(r => r[0] == i.session);
      const title =
        i.session == CoreLater.SESSION
          ? "This session"
          : "Session · " +
            new Date(started).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      put(i.session, { title, order: n < 0 ? -started : n }, i);
    }
  } else if (state.group == "site") {
    for (const i of list) {
      const name = siteName(i.site) || "Other";
      put(name, { title: name, icon: icon(i), order: 0 }, i);
    }
  } else {
    for (const i of list) {
      const ch = (i.title || "").trim().charAt(0).toUpperCase();
      const letter = /\p{L}/u.test(ch) ? ch : "#";
      put(letter, { title: letter, order: 0 }, i);
    }
  }
  const out = [...map.values()];
  if (state.group == "site") {
    out.sort((a, b) => b.items.length - a.items.length || a.title.localeCompare(b.title));
  } else if (state.group == "name") {
    out.sort((a, b) => (a.title == "#") - (b.title == "#") || a.title.localeCompare(b.title));
    for (const g of out) {
      g.items.sort((a, b) => a.title.localeCompare(b.title));
    }
  } else {
    out.sort((a, b) => a.order - b.order);
  }
  return out;
}

/* ---------- drawing ---------- */

function card(item, index) {
  const thumb = h("div", { class: "thumb" });
  const tile = () => {
    const t = h("div", { class: "tile" });
    t.style.setProperty("--h", hue(item.site || item.url));
    const ic = icon(item);
    if (ic) {
      const img = h("img", { src: ic, alt: "" });
      img.addEventListener("error", () => img.replaceWith(h("b", { text: (siteName(item.site) || "?").charAt(0).toUpperCase() })));
      t.append(img);
    } else {
      t.append(h("b", { text: (siteName(item.site) || "?").charAt(0).toUpperCase() }));
    }
    return t;
  };
  const show = src => {
    const img = h("img", { class: "shot", src, alt: "", loading: "lazy" });
    img.addEventListener("error", () => img.replaceWith(tile()));
    return img;
  };
  if (item.local) {
    // Kept on disk: shown from there.
    const t = tile();
    thumb.append(t);
    localPreview(item).then(src => {
      if (src && t.isConnected) {
        t.replaceWith(show(src));
      } else if (!src) {
        CoreLater.setPreview(item.id, { local: false });
      }
    });
  } else if (item.thumb) {
    thumb.append(show(item.thumb));
    keep(item, item.thumb);
  } else if (!item.noPreview && /^https?:/.test(item.url)) {
    // The site tile shows (shimmering) until the preview is ready.
    const t = tile();
    t.classList.add("loading");
    thumb.append(t);
    preview(item).then(src => {
      t.classList.remove("loading");
      if (src && t.isConnected) {
        const img = show(src);
        img.classList.add("arrive");
        t.replaceWith(img);
      }
    });
  } else {
    thumb.append(tile());
  }
  if (item.kind == "video") {
    thumb.append(h("span", { class: "play", text: "▶" }));
  }
  if (item.duration) {
    thumb.append(h("span", { class: "duration", text: item.duration }));
  }
  if (item.watched) {
    thumb.append(h("span", { class: "badge-watched", text: "✓ Watched" }));
  }
  thumb.append(h("span", { class: "check", text: state.selected.has(item.id) ? "✓" : "" }));

  const fav = icon(item);
  const favImg = fav ? h("img", { src: fav, alt: "" }) : null;
  favImg?.addEventListener("error", () => favImg.remove());
  const meta = h(
    "div",
    { class: "meta" },
    h("div", { class: "title", text: item.title, title: item.title }),
    h(
      "div",
      { class: "sub" },
      favImg,
      h("span", { class: "who", text: item.channel || siteName(item.site) }),
      state.place == "all" && item.folder && folders.find(f => f.id == item.folder)
        ? h("span", { class: "folder-chip", text: "📁 " + folders.find(f => f.id == item.folder).name })
        : null,
      h("span", { class: "dot", text: "·" }),
      h("span", { class: "when", text: ago(item.added), title: new Date(item.added).toLocaleString() })
    )
  );

  const act = (label, glyph, fn, cls) =>
    h("button", {
      title: label,
      "aria-label": label,
      class: cls,
      text: glyph,
      onclick: e => {
        e.stopPropagation();
        fn();
      },
    });
  const actions = h(
    "div",
    { class: "actions" },
    act("Move to folder", "📁", () => {}, "folder-btn"),
    act("Open and remove", "↗", () => openAndRemove([item])),
    act(item.watched ? "Mark not watched" : "Mark watched", item.watched ? "↺" : "✓", () => CoreLater.setWatched(item.id, !item.watched)),
    act("Remove", "✕", () => remove([item]), "danger")
  );

  const el = h(
    "article",
    {
      class: "card" + (item.watched ? " watched" : "") + (state.selected.has(item.id) ? " selected" : ""),
      tabindex: "0",
      title: item.url,
      "data-id": item.id,
    },
    thumb,
    meta,
    actions
  );
  el.style.setProperty("--i", Math.min(index, 24));
  actions.querySelector(".folder-btn").addEventListener("click", e => folderMenu(e.currentTarget, [item.id]));
  // Drag onto a folder in the side list (the selected cards go together).
  el.draggable = true;
  el.addEventListener("dragstart", e => {
    const ids = state.selected.has(item.id) ? [...state.selected] : [item.id];
    e.dataTransfer.setData("application/x-later-items", JSON.stringify(ids));
    e.dataTransfer.setData("text/uri-list", item.url);
    e.dataTransfer.effectAllowed = "copyMove";
    dragPicture(e, ids, el);
  });
  el.addEventListener("dragend", () => {
    for (const c of document.querySelectorAll(".card.dragging")) {
      c.classList.remove("dragging");
    }
  });
  el.addEventListener("click", e => {
    if (state.selecting || e.metaKey || e.shiftKey) {
      toggleSelect(item.id);
      return;
    }
    // 8.44 recording: clicking one of several selected cards opens them all.
    if (state.selected.has(item.id) && state.selected.size > 1) {
      openUrls(items.filter(i => state.selected.has(i.id)), { background: e.button == 1 });
      return;
    }
    openUrls([item], { background: e.button == 1 });
  });
  el.addEventListener("auxclick", e => {
    if (e.button == 1) {
      openUrls([item], { background: true });
    }
  });
  el.addEventListener("keydown", e => {
    if (e.key == "Enter") {
      openUrls([item]);
    } else if (e.key == "Backspace" || e.key == "Delete") {
      remove([item]);
    }
  });
  return el;
}

/**
 * 8.44 recording: the cards you drag travel with the cursor as a little
 * stack (up to 3 pictures and a count), and the ones left behind sink.
 */
function dragPicture(e, ids, from) {
  const cards = ids.map(id => document.querySelector(`.card[data-id="${CSS.escape(id)}"]`)).filter(Boolean);
  if (!cards.includes(from)) {
    cards.unshift(from);
  }
  const stack = h("div", { class: "drag-stack" });
  const top = [from, ...cards.filter(c => c != from)].slice(0, 3).reverse();
  top.forEach((c, n) => {
    const pic = c.querySelector(".thumb > img.shot, .thumb > .tile")?.cloneNode(true) ?? h("div", { class: "tile" });
    pic.classList.remove("arrive", "loading");
    const layer = h("div", { class: "drag-layer" }, pic);
    const k = top.length - 1 - n; // 0 = the front picture
    layer.style.setProperty("--r", `${[0, -6, 6][k]}deg`);
    layer.style.setProperty("--y", `${k * 5}px`);
    stack.append(layer);
  });
  if (ids.length > 1) {
    stack.append(h("span", { class: "drag-n", text: String(ids.length) }));
  }
  document.body.append(stack);
  e.dataTransfer.setDragImage(stack, 70, 46);
  setTimeout(() => stack.remove(), 0);
  for (const c of cards) {
    c.classList.add("dragging");
  }
}

/* ---------- folders (7.55 recording) ---------- */

let landed = null;
function drawSide() {
  const side = $("#side");
  const row = (id, glyph, name, n, extra = {}) => {
    const b = h(
      "button",
      { class: "place", "aria-current": String(state.place == id), "data-place": id, title: name },
      h("span", { class: "place-ico", text: glyph }),
      h("span", { class: "place-name", text: name }),
      h("span", { class: "place-n", text: String(n) }),
      extra.del ?? null
    );
    b.addEventListener("click", e => {
      if (e.target.closest(".place-del")) {
        return;
      }
      // A double-click renames (the first click may have redrawn the row).
      if (e.detail >= 2 && id != "all") {
        state.editing = id;
        drawSide();
        return;
      }
      // 8.44 recording: the place you are already in does not reload.
      if (state.place == id) {
        return;
      }
      state.place = id;
      state.selected.clear();
      draw(true);
      window.scrollTo({ top: 0 });
    });
    if (id != "all") {
      b.addEventListener("contextmenu", e => {
        e.preventDefault();
        placeMenu(b, id);
      });
    }
    // Drop cards here.
    b.addEventListener("dragover", e => {
      if (e.dataTransfer.types.includes("application/x-later-items")) {
        e.preventDefault();
        b.classList.add("drop");
      }
    });
    b.addEventListener("dragleave", () => b.classList.remove("drop"));
    b.addEventListener("drop", e => {
      e.preventDefault();
      b.classList.remove("drop");
      const ids = JSON.parse(e.dataTransfer.getData("application/x-later-items") || "[]");
      landed = id;
      moveTo(ids, id == "all" ? null : id);
    });
    if (landed == id) {
      // The folder you dropped on gives a little bounce.
      b.classList.add("landed");
      b.addEventListener("animationend", () => b.classList.remove("landed"), { once: true });
    }
    return b;
  };
  const editor = (value, done) => {
    const input = h("input", { value, spellcheck: "false", maxlength: "80", placeholder: "Folder name" });
    let finished = false;
    const finish = ok => {
      if (finished) {
        return;
      }
      finished = true;
      state.editing = null;
      done(ok ? input.value.trim() : null);
    };
    input.addEventListener("keydown", e => {
      if (e.key == "Enter") {
        finish(true);
      } else if (e.key == "Escape") {
        finish(false);
      }
      e.stopPropagation();
    });
    input.addEventListener("blur", () => finish(true));
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
    return h("div", { class: "place" }, h("span", { class: "place-ico", text: "📁" }), input);
  };

  const kids = [
    row("all", "◎", "Everything", items.length),
    h("div", { class: "side-sep" }),
    h(
      "div",
      { class: "side-title" },
      h("span", { text: "Folders" }),
      h("button", {
        class: "ghost",
        title: "New folder",
        "aria-label": "New folder",
        text: "+",
        onclick: () => {
          state.editing = "new";
          drawSide();
        },
      })
    ),
  ];
  for (const f of folders) {
    if (state.editing == f.id) {
      kids.push(editor(f.name, name => (name ? CoreLater.renameFolder(f.id, name) : drawSide())));
      continue;
    }
    const del = h("span", { class: "place-del", title: "Delete folder", text: "✕" });
    del.addEventListener("click", async e => {
      e.stopPropagation();
      if (state.place == f.id) {
        state.place = "all";
      }
      const undo = await CoreLater.removeFolder(f.id);
      toast(`Folder “${f.name}” deleted (its items stay)`, () => CoreLater.restoreFolder(undo));
    });
    kids.push(row(f.id, "📁", f.name, items.filter(i => i.folder == f.id).length, { del }));
  }
  if (state.editing == "new") {
    kids.push(
      editor("", async name => {
        if (name) {
          await CoreLater.createFolder(name);
        }
        drawSide();
      })
    );
  }
  if (!folders.length && state.editing != "new") {
    kids.push(h("p", { class: "side-hint", text: "Make folders with +, then drag cards onto them or use 📁 on a card. Double-click a folder to rename it." }));
  }
  kids.push(
    h("button", {
      class: "side-look",
      title: "Sidebar text size, width and font",
      onclick: e => lookPop(e.currentTarget),
    }, h("span", { class: "place-ico", text: "Aa" }), h("span", { text: "Sidebar look" }))
  );
  side.replaceChildren(...kids);
  setTimeout(() => (landed = null), 0);
}

/** Right-click on a folder: rename or delete it. */
function placeMenu(anchor, id) {
  const f = folders.find(x => x.id == id);
  if (!f) {
    return;
  }
  const pop = $("#folder-pop");
  pop.replaceChildren(
    h("div", { class: "head", text: f.name }),
    h("button", {
      text: "✎  Rename",
      onclick: () => {
        pop.hidePopover();
        state.editing = id;
        drawSide();
      },
    }),
    h("button", {
      text: "✕  Delete folder",
      onclick: async () => {
        pop.hidePopover();
        if (state.place == id) {
          state.place = "all";
        }
        const undo = await CoreLater.removeFolder(id);
        toast(`Folder “${f.name}” deleted (its items stay)`, () => CoreLater.restoreFolder(undo));
      },
    })
  );
  const r = anchor.getBoundingClientRect();
  pop.style.top = r.bottom + 4 + "px";
  pop.style.left = r.left + 10 + "px";
  pop.showPopover();
}

async function moveTo(ids, folderId) {
  if (!ids.length) {
    return;
  }
  const before = items.filter(i => ids.includes(i.id)).map(i => [i.id, i.folder ?? null]);
  if (state.place != "all" && folderId != state.place) {
    for (const id of ids) {
      document.querySelector(`.card[data-id="${CSS.escape(id)}"]`)?.classList.add("leaving");
    }
    await new Promise(r => setTimeout(r, 220));
  }
  await CoreLater.moveToFolder(ids, folderId);
  const name = folderId ? folders.find(f => f.id == folderId)?.name : null;
  toast(
    (ids.length == 1 ? "Moved" : `${ids.length} moved`) + (name ? ` to “${name}”` : " out of its folder"),
    async () => {
      for (const [id, old] of before) {
        await CoreLater.moveToFolder([id], old);
      }
    }
  );
}

function folderMenu(anchor, ids) {
  const pop = $("#folder-pop");
  const current = new Set(items.filter(i => ids.includes(i.id)).map(i => i.folder ?? null));
  const close = () => pop.hidePopover();
  const kids = [h("div", { class: "head", text: ids.length > 1 ? `Move ${ids.length} to` : "Move to" })];
  for (const f of folders) {
    kids.push(
      h("button", {
        text: "📁  " + f.name,
        "aria-checked": String(current.size == 1 && current.has(f.id)),
        onclick: () => {
          close();
          moveTo(ids, f.id);
        },
      })
    );
  }
  if (folders.length) {
    kids.push(h("hr"));
  }
  kids.push(
    h("button", {
      text: "＋  New folder…",
      onclick: async () => {
        close();
        const f = await CoreLater.createFolder(`Folder ${folders.length + 1}`);
        state.editing = f.id;
        await CoreLater.moveToFolder(ids, f.id);
        drawSide();
      },
    })
  );
  if ([...current].some(Boolean)) {
    kids.push(
      h("button", {
        text: "↩  Out of folder",
        onclick: () => {
          close();
          moveTo(ids, null);
        },
      })
    );
  }
  pop.replaceChildren(...kids);
  const r = anchor.getBoundingClientRect();
  pop.style.top = Math.min(r.bottom + 6, window.innerHeight - 40 - 36 * (folders.length + 3)) + "px";
  pop.style.left = Math.max(10, Math.min(r.left, window.innerWidth - 240)) + "px";
  pop.showPopover();
}

/** Cards already drawn, kept so a quiet redraw does not rebuild them. */
const drawn = new Map(); // id -> { key, el }
function cardKey(item) {
  const f = state.place == "all" && item.folder ? folders.find(x => x.id == item.folder)?.name : "";
  return JSON.stringify([item.title, item.url, item.watched, item.thumb, !!item.local, item.duration, item.noPreview, item.channel, f]);
}

/**
 * animate: true when you change what is shown (a folder, a filter, the
 * grouping). Saves, moves, renames and the like redraw quietly: no cards
 * flying in, same scroll place (8.44 recording).
 */
function draw(animate = false) {
  const y = window.scrollY;
  document.body.classList.toggle("quiet", !animate);
  if (animate) {
    drawn.clear();
  }
  drawSide();
  const list = visible();
  const main = $("#list");
  main.replaceChildren();
  document.body.classList.toggle("list", state.size == "list");
  document.body.classList.toggle("selecting", state.selecting);

  const waiting = items.filter(i => !i.watched).length;
  $("#summary").textContent = items.length
    ? `${waiting} waiting · ${items.length - waiting} watched · ${new Set(items.map(i => i.site)).size} sites`
    : "Your pile of things to watch later";
  for (const b of document.querySelectorAll("#show button")) {
    const v = b.dataset.v;
    const n = v == "all" ? items.length : v == "watched" ? items.filter(i => i.watched).length : items.filter(i => i.kind == v).length;
    b.replaceChildren(b.dataset.label, h("span", { class: "n", text: String(n) }));
  }

  if (!items.length) {
    const [k1, k2] = keys();
    main.append(
      h(
        "div",
        { class: "empty" },
        h("div", { class: "art" }, h("i"), h("i"), h("i", { text: "⏱" })),
        h("h3", { text: "Nothing saved yet" }),
        h(
          "p",
          {},
          "Hold ",
          h("span", { class: "keys" }, h("b", { text: k1 }), h("b", { text: k2 })),
          " and click any video or link. It lands here instead of opening a tab, so you can watch it later."
        )
      )
    );
    return;
  }
  if (!list.length) {
    const folder = folders.find(f => f.id == state.place);
    main.append(
      folder && !state.query
        ? h("div", { class: "empty" }, h("h3", { text: `“${folder.name}” is empty` }), h("p", { text: "Drag cards here from Everything, or use 📁 on a card." }))
        : h("div", { class: "empty" }, h("h3", { text: "No matches" }), h("p", { text: "Try another word or filter." }))
    );
    return;
  }
  let index = 0;
  for (const g of groups(list)) {
    const head = h(
      "div",
      { class: "group-head" },
      g.icon && state.group == "site" ? h("img", { src: g.icon, alt: "" }) : null,
      h("h2", { text: g.title }),
      h("span", { class: "count", text: String(g.items.length) }),
      h("span", { class: "line" }),
      h("button", { text: "Open all", onclick: () => openUrls(g.items, { background: true }) })
    );
    head.querySelector("img")?.addEventListener("error", e => e.target.remove());
    const cards = g.items.map(i => {
      const key = cardKey(i);
      const old = drawn.get(i.id);
      let el;
      if (old && old.key == key && !animate) {
        el = old.el;
        el.classList.remove("leaving", "dragging");
        el.classList.toggle("selected", state.selected.has(i.id));
        el.querySelector(".check").textContent = state.selected.has(i.id) ? "✓" : "";
      } else {
        el = card(i, index);
        if (!animate && !old) {
          el.classList.add("fresh"); // a newly saved card still slides in
        }
        drawn.set(i.id, { key, el });
      }
      index++;
      return el;
    });
    main.append(h("section", { class: "group" }, head, h("div", { class: "grid" }, cards)));
  }
  drawBulk();
  if (!animate && window.scrollY != y) {
    window.scrollTo({ top: y, behavior: "instant" });
  }
}

function drawBulk() {
  const bar = $("#bulk");
  const n = state.selected.size;
  bar.hidden = !n;
  if (!n) {
    return;
  }
  const chosen = () => items.filter(i => state.selected.has(i.id));
  bar.replaceChildren(
    h("span", { class: "n", text: `${n} selected` }),
    h("button", { text: "Open", onclick: () => openUrls(chosen(), { background: true }) }),
    h("button", { text: "Open & remove", onclick: () => openAndRemove(chosen()) }),
    h("button", { text: "Mark watched", onclick: () => CoreLater.setWatched([...state.selected], true) }),
    h("button", { text: "Move to folder", onclick: e => folderMenu(e.currentTarget, [...state.selected]) }),
    h("button", { class: "danger", text: "Remove", onclick: () => remove(chosen()) }),
    h("button", { class: "ghost", text: "Done", onclick: () => setSelecting(false) })
  );
}

function setSeg(id, value) {
  const seg = $(id);
  let on = null;
  for (const b of seg.querySelectorAll("button")) {
    const yes = b.dataset.v == value;
    b.setAttribute("aria-selected", yes);
    if (yes) {
      on = b;
    }
  }
  const pill = seg.querySelector(".seg-pill");
  if (pill && on) {
    pill.style.width = on.offsetWidth + "px";
    pill.style.transform = `translateX(${on.offsetLeft}px)`;
  }
}

function setChips() {
  for (const b of document.querySelectorAll("#show button")) {
    b.setAttribute("aria-pressed", b.dataset.v == state.show);
  }
}

/* ---------- actions ---------- */

let toastTimer = 0;
function toast(text, undo) {
  const t = $("#toast");
  t.replaceChildren(
    h("span", { text }),
    undo
      ? h("button", {
          text: "Undo",
          onclick: () => {
            t.hidden = true;
            undo();
          },
        })
      : null
  );
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 5000);
}

async function remove(list) {
  const ids = list.map(i => i.id);
  for (const id of ids) {
    document.querySelector(`.card[data-id="${id}"]`)?.classList.add("leaving");
    state.selected.delete(id);
  }
  await new Promise(r => setTimeout(r, 220));
  await CoreLater.remove(ids);
  toast(list.length == 1 ? "Removed from Media Dock" : `${list.length} removed from Media Dock`, () => CoreLater.restore(list));
}

function openAndRemove(list) {
  openUrls(list);
  remove(list);
}

function toggleSelect(id) {
  if (state.selected.has(id)) {
    state.selected.delete(id);
  } else {
    state.selected.add(id);
  }
  const el = document.querySelector(`.card[data-id="${id}"]`);
  el?.classList.toggle("selected", state.selected.has(id));
  if (el) {
    el.querySelector(".check").textContent = state.selected.has(id) ? "✓" : "";
  }
  drawBulk();
}

function setSelecting(on) {
  state.selecting = on;
  if (!on) {
    state.selected.clear();
  }
  $("#select").setAttribute("aria-pressed", on);
  $("#select").textContent = on ? "Cancel" : "Select";
  draw();
}

async function reload(first = false) {
  items = await CoreLater.items();
  sessions = await CoreLater.sessions();
  folders = (await CoreLater.folders()).slice();
  if (state.place != "all" && !folders.some(f => f.id == state.place)) {
    state.place = "all";
  }
  const ids = new Set(items.map(i => i.id));
  for (const id of state.selected) {
    if (!ids.has(id)) {
      state.selected.delete(id);
    }
  }
  draw(first);
}

/* ---------- theme colour (7.37 recording) ---------- */

const THEMES = [
  ["Sunset", "#ff8a3d", "#e0457b"],
  ["Ruby", "#ff4d6d", "#b3123c"],
  ["Gold", "#fbbf24", "#f97316"],
  ["Lime", "#a3e635", "#16a34a"],
  ["Mint", "#34d399", "#0ea5e9"],
  ["Ocean", "#38bdf8", "#4f46e5"],
  ["Blue", "#60a5fa", "#2563eb"],
  ["Violet", "#a78bfa", "#7c3aed"],
  ["Candy", "#f472b6", "#a855f7"],
  ["Silver", "#e5e7eb", "#6b7280"],
];

function applyTheme() {
  const [a1, a2] = CoreLater.theme();
  document.documentElement.style.setProperty("--a1", a1);
  document.documentElement.style.setProperty("--a2", a2);
  drawThemePop();
}

/** A darker partner for one picked colour. */
function partner(hex) {
  const n = parseInt(hex.slice(1), 16);
  const mix = c => Math.round(c * 0.62).toString(16).padStart(2, "0");
  return "#" + mix(n >> 16) + mix((n >> 8) & 255) + mix(n & 255);
}

/** Live preview while moving; the colour is saved once it settles. */
function previewTheme(hex) {
  document.documentElement.style.setProperty("--a1", hex);
  document.documentElement.style.setProperty("--a2", partner(hex));
}
function saveTheme(hex) {
  CoreLater.setTheme(hex, partner(hex));
}

/** The browser's own colour picker, on Media Dock's colour. */
function buildColorPicker() {
  pickerColor = CoreLater.theme()[0];
  const { panel } = colorPicker(document, pickerColor, previewTheme, hex => {
    pickerColor = hex;
    saveTheme(hex);
  });
  pickerBox.replaceChildren(panel);
}

let themeSwatches = null;
const pickerBox = h("div", { class: "cp-inner" });
let pickerColor = "";
function drawThemePop() {
  const pop = $("#theme-pop");
  const [a1, a2] = CoreLater.theme();
  if (!themeSwatches) {
    themeSwatches = h("div", { class: "swatches" });
    for (const [name, c1, c2] of THEMES) {
      const b = h("button", {
        class: "swatch",
        title: name,
        "aria-label": name,
        onclick: () => CoreLater.setTheme(c1, c2),
      });
      b.dataset.c1 = c1;
      b.dataset.c2 = c2;
      b.style.background = `linear-gradient(135deg, ${c1}, ${c2})`;
      themeSwatches.append(h("div", {}, b, h("span", { class: "swatch-name", text: name })));
    }
    // 8.37 recording: the picker stays closed until "Custom colour" opens it.
    const wrap = h("div", { class: "cp-wrap" }, pickerBox);
    const toggle = h("button", { type: "button", class: "cp-toggle", "aria-expanded": "false" },
      h("span", { class: "cp-toggle-chip" }), h("span", { text: "Custom colour" }), h("span", { class: "cp-chev" }));
    toggle.addEventListener("click", () => {
      const open = toggle.getAttribute("aria-expanded") != "true";
      toggle.setAttribute("aria-expanded", String(open));
      wrap.toggleAttribute("open", open);
    });
    pop.addEventListener("toggle", e => {
      if (e.newState == "closed") {
        toggle.setAttribute("aria-expanded", "false");
        wrap.removeAttribute("open");
      }
    });
    pop.replaceChildren(h("h4", { text: "Theme colour" }), themeSwatches, toggle, wrap);
  }
  for (const b of themeSwatches.querySelectorAll(".swatch")) {
    b.setAttribute("aria-pressed", String(b.dataset.c1 == a1 && b.dataset.c2 == a2));
  }
  // A colour chosen anywhere else: the picker starts again from it.
  if (a1 != pickerColor) {
    buildColorPicker();
  }
}

$("#theme").addEventListener("click", () => {
  const pop = $("#theme-pop");
  const r = $("#theme").getBoundingClientRect();
  pop.style.top = r.bottom + 8 + "px";
  pop.style.left = Math.max(12, r.right - 300) + "px";
  pop.togglePopover();
});
const themeWatch = () => applyTheme();
Services.prefs.addObserver("core.later.theme", themeWatch);
window.addEventListener("unload", () => Services.prefs.removeObserver("core.later.theme", themeWatch));
applyTheme();

/* ---------- sidebar look (8.44 recording) ---------- */

const LOOK = "core.later.side.";
const LOOK_DEFAULTS = { size: 14, width: 250 };
function applyLook() {
  const root = document.documentElement.style;
  root.setProperty("--side-size", Services.prefs.getIntPref(LOOK + "size", LOOK_DEFAULTS.size) + "px");
  root.setProperty("--side-w", Services.prefs.getIntPref(LOOK + "width", LOOK_DEFAULTS.width) + "px");
  const font = Services.prefs.getStringPref(LOOK + "font", "");
  if (font) {
    root.setProperty("--side-font", `"${font.replace(/["\\]/g, "")}", system-ui, sans-serif`);
  } else {
    root.removeProperty("--side-font");
  }
}

let fontNames = null;
async function installedFonts() {
  if (!fontNames) {
    try {
      const fe = Cc["@mozilla.org/gfx/fontenumerator;1"].createInstance(Ci.nsIFontEnumerator);
      fontNames = [...new Set(await fe.EnumerateAllFontsAsync())].filter(n => !n.startsWith(".")).sort((a, b) => a.localeCompare(b));
    } catch {
      fontNames = [];
    }
  }
  return fontNames;
}

function lookPop(anchor) {
  const pop = $("#look-pop");
  const slider = (label, pref, min, max, unit) => {
    const value = Services.prefs.getIntPref(LOOK + pref, LOOK_DEFAULTS[pref]);
    const out = h("output", { text: value + unit });
    const input = h("input", { type: "range", min: String(min), max: String(max), step: "1", value: String(value) });
    input.addEventListener("input", () => {
      out.textContent = input.value + unit;
      Services.prefs.setIntPref(LOOK + pref, Number(input.value));
    });
    return h("label", { class: "look-row" }, h("span", { text: label }), input, out);
  };
  const current = Services.prefs.getStringPref(LOOK + "font", "");
  const search = h("input", { type: "search", placeholder: "Search your fonts", spellcheck: "false" });
  const list = h("div", { class: "font-list", role: "listbox" });
  const pick = name => {
    Services.prefs.setStringPref(LOOK + "font", name);
    for (const b of list.children) {
      b.setAttribute("aria-selected", String(b.dataset.font == name));
    }
  };
  const fontButton = name => {
    const b = h("button", { type: "button", role: "option", "data-font": name, "aria-selected": String(name == current), onclick: () => pick(name) },
      h("span", { text: name || "Default" }), h("span", { class: "sample", text: "Aa أبجد" }));
    if (name) {
      b.style.setProperty("font-family", `"${name.replace(/["\\]/g, "")}"`);
    }
    return b;
  };
  const fill = names => {
    const q = search.value.trim().toLowerCase();
    list.replaceChildren(fontButton(""), ...names.filter(n => !q || n.toLowerCase().includes(q)).slice(0, 400).map(fontButton));
  };
  list.append(h("p", { class: "side-hint", text: "Loading your fonts…" }));
  installedFonts().then(names => {
    fill(names);
    search.addEventListener("input", () => fill(names));
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "center" });
  });
  pop.replaceChildren(
    h("h4", { text: "Sidebar look" }),
    slider("Text size", "size", 11, 22, "px"),
    slider("Width", "width", 180, 420, "px"),
    h("div", { class: "look-font" }, h("span", { text: "Font" }), search),
    list,
    h("button", {
      type: "button",
      class: "look-reset ghost",
      text: "Reset",
      onclick: () => {
        for (const k of ["size", "width", "font"]) {
          Services.prefs.clearUserPref(LOOK + k);
        }
        lookPop(anchor);
      },
    })
  );
  if (!pop.matches(":popover-open")) {
    pop.showPopover();
  }
  // Beside the sidebar, kept inside the window.
  const r = anchor.getBoundingClientRect();
  const side = $("#side").getBoundingClientRect();
  pop.style.left = Math.min(side.right + 8, window.innerWidth - pop.offsetWidth - 12) + "px";
  pop.style.top = Math.max(12, Math.min(r.bottom - pop.offsetHeight, window.innerHeight - pop.offsetHeight - 12)) + "px";
}
const lookWatch = () => applyLook();
Services.prefs.addObserver(LOOK, lookWatch);
window.addEventListener("unload", () => Services.prefs.removeObserver(LOOK, lookWatch));
applyLook();

/* ---------- start ---------- */

for (const b of document.querySelectorAll("#show button")) {
  b.dataset.label = b.textContent;
}
$("#group").addEventListener("click", e => {
  const v = e.target.closest("button")?.dataset.v;
  if (v && v != state.group) {
    state.group = v;
    Services.prefs.setStringPref(PREFIX + "group", v);
    setSeg("#group", v);
    draw(true);
  }
});
$("#size").addEventListener("click", e => {
  const v = e.target.closest("button")?.dataset.v;
  // 11.29 recording: the option already on does not redraw the page.
  if (v && v != state.size) {
    state.size = v;
    Services.prefs.setStringPref(PREFIX + "size", v);
    setSeg("#size", v);
    draw(true);
  }
});
$("#show").addEventListener("click", e => {
  const v = e.target.closest("button")?.dataset.v;
  if (v && v != state.show) {
    state.show = v;
    setChips();
    draw(true);
  }
});
$("#scheme").addEventListener("click", e => {
  const v = e.target.closest("button")?.dataset.v;
  if (v && v != schemeChoice()) {
    Services.prefs.setStringPref(SCHEME_PREF, v);
  }
});
$("#select").addEventListener("click", () => setSelecting(!state.selecting));
let typing = 0;
$("#search").addEventListener("input", e => {
  clearTimeout(typing);
  typing = setTimeout(() => {
    state.query = e.target.value.trim();
    draw(true);
  }, 120);
});
document.addEventListener("keydown", e => {
  if (e.key == "/" && document.activeElement != $("#search")) {
    e.preventDefault();
    $("#search").focus();
  } else if (e.key == "Escape") {
    if (state.selecting) {
      setSelecting(false);
    } else if (state.query) {
      $("#search").value = "";
      state.query = "";
      draw(true);
    }
  } else if ((e.metaKey || e.ctrlKey) && e.key == "a" && document.activeElement != $("#search")) {
    e.preventDefault();
    state.selecting = true;
    for (const i of visible()) {
      state.selected.add(i.id);
    }
    setSelecting(true);
  }
});
window.addEventListener("scroll", () => document.body.classList.toggle("scrolled", window.scrollY > 4), { passive: true });

const observer = { observe: () => reload() };
Services.obs.addObserver(observer, CoreLater.TOPIC);
window.addEventListener("unload", () => Services.obs.removeObserver(observer, CoreLater.TOPIC));
// Times like "5 min ago" stay fresh.
setInterval(() => {
  for (const el of document.querySelectorAll(".card .when")) {
    const item = items.find(i => i.id == el.closest(".card").dataset.id);
    if (item) {
      el.textContent = ago(item.added);
    }
  }
}, 60000);

setChips();
reload(true).then(() =>
  requestAnimationFrame(() => {
    setSeg("#group", state.group);
    setSeg("#size", state.size);
    setSeg("#scheme", schemeChoice());
  })
);
