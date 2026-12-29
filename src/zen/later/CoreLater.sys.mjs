/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Later (native plugin, 8 Dec 2026, 18.21 recording): a big pile of
 * everything you want to watch or read later. Hold Control + Option and
 * click any video or link: it is saved here instead of opening a tab.
 *
 * Everything lives in the profile, in core-later.json:
 *
 *   { version: 1, items: [{ id, url, title, site, kind ("video"|"link"),
 *       thumb, icon, duration, channel, from, added, session, watched }],
 *     sessions: { [id]: started } }
 *
 * A session is one run of the browser. Shared by every window;
 * "core-later-changed" is sent after each change.
 */

const { setTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");

const FILE = "core-later.json";
const TOPIC = "core-later-changed";
const PREF = "core.later.enabled";

const uid = () => Services.uuid.generateUUID().toString().slice(1, 9);
// This run of the browser.
const SESSION = uid();
const SESSION_STARTED = Date.now();

let data = null;
let loading = null;
let writing = Promise.resolve();

function path() {
  return PathUtils.join(PathUtils.profileDir, FILE);
}

// Previews kept on disk, small (8.02 recording): one JPEG per item.
const previewDir = () => PathUtils.join(PathUtils.profileDir, "core-later-previews");
const previewPath = id => PathUtils.join(previewDir(), id.replace(/[^\w-]/g, "") + ".jpg");

/** Removes previews of items that are gone (once a run, after loading). */
async function sweepPreviews() {
  try {
    const keep = new Set(data.items.map(i => previewPath(i.id)));
    for (const file of await IOUtils.getChildren(previewDir())) {
      if (file.endsWith(".jpg") && !keep.has(file)) {
        await IOUtils.remove(file, { ignoreAbsent: true });
      }
    }
  } catch (e) {}
}

async function load() {
  if (data) {
    return data;
  }
  loading ??= (async () => {
    try {
      const json = await IOUtils.readJSON(path());
      data = json && Array.isArray(json.items) ? json : null;
    } catch (e) {}
    data ??= { version: 1, items: [], sessions: {} };
    data.sessions ??= {};
    data.folders ??= [];
    setTimeout(sweepPreviews, 60000);
    return data;
  })();
  return loading;
}

function save() {
  const snapshot = JSON.stringify(data);
  writing = writing
    .then(() => IOUtils.writeUTF8(path(), snapshot, { tmpPath: path() + ".tmp" }))
    .catch(e => console.error("Later: save", e));
  Services.obs.notifyObservers(null, TOPIC);
  return writing;
}

/** The same page, however it was linked (YouTube adds &t=, &pp=, …). */
function key(url) {
  const id = youtubeId(url);
  if (id) {
    return "yt:" + id;
  }
  try {
    const u = new URL(url);
    u.hash = "";
    for (const p of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|si$|feature$)/.test(p)) {
        u.searchParams.delete(p);
      }
    }
    return u.href.replace(/\/$/, "");
  } catch (e) {
    return url;
  }
}

export function youtubeId(url) {
  try {
    const u = new URL(url);
    const host = u.host.replace(/^(www\.|m\.|music\.)/, "");
    if (host == "youtu.be") {
      return u.pathname.slice(1).split("/")[0] || null;
    }
    if (host == "youtube.com" || host == "youtube-nocookie.com") {
      if (u.pathname == "/watch") {
        return u.searchParams.get("v");
      }
      const m = u.pathname.match(/^\/(shorts|live|embed)\/([\w-]{6,})/);
      return m ? m[2] : null;
    }
  } catch (e) {}
  return null;
}

function site(url) {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch (e) {
    return "";
  }
}

/* ---------- page snapshots (14.15 recording + screenshot) ----------
 * A link with no picture of its own is loaded in a hidden browser and
 * photographed a moment after it finishes loading, once its scripts have
 * drawn the page. The JPEGs are kept in the profile; the folder keeps the
 * name it had under Stash (core-stash-shots/), which saved previews use. */
const SHOT_W = 1280;
const SHOT_H = 800;
const shotDir = () => PathUtils.join(PathUtils.profileDir, "core-stash-shots");
function shotPath(url) {
  let a = 5381,
    b = 52711;
  for (let i = 0; i < url.length; i++) {
    const ch = url.charCodeAt(i);
    a = (a * 33) ^ ch;
    b = (b * 31) ^ ch;
  }
  return PathUtils.join(shotDir(), (a >>> 0).toString(36) + (b >>> 0).toString(36) + ".jpg");
}

/** Draws a browser's page into a JPEG; null if it is blank. */
async function photograph(browser) {
  const wg = browser?.browsingContext?.currentWindowGlobal;
  if (!wg) {
    return null;
  }
  const bitmap = await wg.drawSnapshot(new DOMRect(0, 0, SHOT_W, SHOT_H), 0.5, "white");
  const doc = Services.appShell.hiddenDOMWindow.document;
  const canvas = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
  canvas.width = SHOT_W / 2;
  canvas.height = SHOT_H / 2;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  // Blank check: almost every pixel white/flat means nothing was drawn yet.
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let ink = 0;
  for (let i = 0; i < px.length; i += 64) {
    if (px[i] < 235 || Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 12) {
      ink++;
    }
  }
  if (ink < 40) {
    return null;
  }
  const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.82));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

async function storeShot(url, bytes) {
  await IOUtils.makeDirectory(shotDir(), { ignoreExisting: true });
  await IOUtils.write(shotPath(url), bytes);
}

let frame = null;
let queue = Promise.resolve();
const pending = new Map();

/** Loads a page in a hidden browser (with the user's sign-ins) and photographs it. */
function captureHidden(url) {
  const job = queue.then(async () => {
    const { HiddenFrame } = ChromeUtils.importESModule("resource://gre/modules/HiddenFrame.sys.mjs");
    frame ??= new HiddenFrame();
    const win = await frame.get();
    const browser = win.document.createXULElement("browser");
    browser.setAttribute("type", "content");
    browser.setAttribute("remote", "true");
    browser.setAttribute("maychangeremoteness", "true");
    browser.setAttribute("disableglobalhistory", "true");
    browser.setAttribute("manualactiveness", "true");
    // Never with the user's own cookies: loading signed-in pages (Google,
    // YouTube) in hidden browsers broke the YouTube sign-in (14.5x
    // screenshot). Snapshots use the private thumbnail container instead.
    try {
      const { ContextualIdentityService } = ChromeUtils.importESModule("resource://gre/modules/ContextualIdentityService.sys.mjs");
      const id = ContextualIdentityService.getPrivateIdentity("userContextIdInternal.thumbnail");
      if (id) {
        browser.setAttribute("usercontextid", id.userContextId);
      }
    } catch (e) {}
    browser.style.width = SHOT_W + "px";
    browser.style.height = SHOT_H + "px";
    win.document.documentElement.appendChild(browser);
    try {
      browser.browsingContext?.mediaController?.mute();
      browser.docShellIsActive = true;
      browser.loadURI(Services.io.newURI(url), {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
      });
      const start = Date.now();
      // wait for the load to finish (max 20 s) ...
      await new Promise(r => setTimeout(r, 1200));
      while (Date.now() - start < 20000 && browser.webProgress?.isLoadingDocument) {
        await new Promise(r => setTimeout(r, 300));
      }
      // ... then let scripts draw, trying a few times until it isn't blank
      for (const wait of [1500, 2000, 3000]) {
        await new Promise(r => setTimeout(r, wait));
        const bytes = await photograph(browser).catch(() => null);
        if (bytes) {
          await storeShot(url, bytes);
          return true;
        }
      }
      return false;
    } finally {
      browser.remove();
    }
  });
  queue = job.catch(() => {});
  return job;
}

export const CoreLater = {
  TOPIC,
  SESSION,

  get enabled() {
    return Services.prefs.getBoolPref(PREF, true);
  },

  /** Items, newest first. */
  /** The stored picture of a page as JPEG bytes, or null. */
  async shot(url) {
    try {
      return await IOUtils.read(shotPath(url));
    } catch (e) {
      return null;
    }
  },

  /** Takes a picture of a page if there is none yet; true when one exists. */
  async ensureShot(url) {
    // Google and YouTube are never loaded in the background.
    if (/(^|\.)(google\.[a-z.]+|youtube\.com|youtu\.be|gmail\.com)$/i.test(new URL(url).hostname)) {
      return false;
    }
    if (await IOUtils.exists(shotPath(url))) {
      return true;
    }
    if (!pending.has(url)) {
      pending.set(url, captureHidden(url).catch(() => false).finally(() => pending.delete(url)));
    }
    return pending.get(url);
  },

  async items() {
    await load();
    return data.items.slice().sort((a, b) => b.added - a.added);
  },

  async sessions() {
    await load();
    return data.sessions;
  },

  /**
   * Later's colour (7.37 recording): [start, end] of its gradient, from
   * core.later.theme ("#rrggbb,#rrggbb").
   */
  theme() {
    const [a, b] = Services.prefs.getStringPref("core.later.theme", "#ff8a3d,#e0457b").split(",");
    const ok = c => /^#[0-9a-f]{6}$/i.test(c || "");
    return ok(a) && ok(b) ? [a, b] : ["#ff8a3d", "#e0457b"];
  },

  setTheme(a, b) {
    Services.prefs.setStringPref("core.later.theme", `${a},${b}`);
  },

  /** Number of items not yet watched (for the Plugins menu). */
  count() {
    return data ? data.items.filter(i => !i.watched).length : 0;
  },

  /** Loads the file early so count() is ready. */
  async warm() {
    await load();
  },

  /**
   * Saves a link. Returns { item, existed }.
   */
  async add(info) {
    await load();
    const url = String(info.url || "");
    if (!/^https?:/.test(url)) {
      return null;
    }
    const k = key(url);
    const old = data.items.find(i => key(i.url) == k);
    if (old) {
      return { item: old, existed: true };
    }
    const yt = youtubeId(url);
    const item = {
      id: uid(),
      url,
      title: String(info.title || "").trim().slice(0, 300) || url,
      site: site(url),
      kind: yt || info.video ? "video" : "link",
      thumb: yt ? `https://i.ytimg.com/vi/${yt}/mqdefault.jpg` : String(info.thumb || "").slice(0, 2000),
      icon: String(info.icon || "").slice(0, 2000),
      duration: String(info.duration || "").trim().slice(0, 12),
      channel: String(info.channel || "").trim().slice(0, 120),
      from: String(info.from || "").slice(0, 2000),
      added: Date.now(),
      session: SESSION,
      watched: false,
    };
    if (item.icon.startsWith("data:") && item.icon.length > 1900) {
      item.icon = "";
    }
    data.sessions[SESSION] ??= SESSION_STARTED;
    data.items.push(item);
    await save();
    return { item, existed: false };
  },

  async remove(ids) {
    await load();
    const set = new Set([].concat(ids));
    data.items = data.items.filter(i => !set.has(i.id));
    const used = new Set(data.items.map(i => i.session));
    for (const s of Object.keys(data.sessions)) {
      if (!used.has(s) && s != SESSION) {
        delete data.sessions[s];
      }
    }
    return save();
  },

  /** Puts removed items back (Undo). */
  async restore(items) {
    await load();
    const have = new Set(data.items.map(i => i.id));
    for (const item of [].concat(items)) {
      if (!have.has(item.id)) {
        data.items.push(item);
        data.sessions[item.session] ??= item.added;
      }
    }
    return save();
  },

  async update(id, changes) {
    await load();
    const item = data.items.find(i => i.id == id);
    if (item) {
      Object.assign(item, changes);
      await save();
    }
    return item;
  },

  /**
   * Stores a link's preview (7.54 recording) without redrawing open pages:
   * { thumb } a picture address, or { shot: true } a page snapshot (see
   * ensureShot), or { noPreview: true } when there is none.
   */
  async setPreview(id, changes) {
    await load();
    const item = data.items.find(i => i.id == id);
    if (!item) {
      return;
    }
    Object.assign(item, changes);
    const snapshot = JSON.stringify(data);
    writing = writing
      .then(() => IOUtils.writeUTF8(path(), snapshot, { tmpPath: path() + ".tmp" }))
      .catch(e => console.error("Later: save", e));
  },

  /** Keeps a small preview picture (JPEG bytes) for an item. */
  async savePreview(id, bytes) {
    await IOUtils.makeDirectory(previewDir(), { ignoreExisting: true });
    await IOUtils.write(previewPath(id), bytes);
    await this.setPreview(id, { local: true });
  },

  /** The kept preview's bytes, or null. */
  async previewBytes(id) {
    try {
      return await IOUtils.read(previewPath(id));
    } catch (e) {
      return null;
    }
  },

  /* ---------- folders (7.55 recording) ---------- */

  async folders() {
    await load();
    return data.folders;
  },

  async createFolder(name) {
    await load();
    const folder = { id: uid(), name: String(name || "").trim().slice(0, 80) || "New folder", created: Date.now() };
    data.folders.push(folder);
    await save();
    return folder;
  },

  async renameFolder(id, name) {
    await load();
    const folder = data.folders.find(f => f.id == id);
    if (folder && String(name).trim()) {
      folder.name = String(name).trim().slice(0, 80);
      await save();
    }
  },

  /** Deletes a folder; its items stay, out of any folder. Returns what Undo needs. */
  async removeFolder(id) {
    await load();
    const index = data.folders.findIndex(f => f.id == id);
    if (index < 0) {
      return null;
    }
    const [folder] = data.folders.splice(index, 1);
    const members = data.items.filter(i => i.folder == id).map(i => i.id);
    for (const item of data.items) {
      if (item.folder == id) {
        delete item.folder;
      }
    }
    await save();
    return { folder, index, members };
  },

  async restoreFolder({ folder, index, members }) {
    await load();
    if (!data.folders.some(f => f.id == folder.id)) {
      data.folders.splice(Math.min(index, data.folders.length), 0, folder);
    }
    const set = new Set(members);
    for (const item of data.items) {
      if (set.has(item.id)) {
        item.folder = folder.id;
      }
    }
    await save();
  },

  /** Puts items in a folder (null: out of any folder). */
  async moveToFolder(ids, folderId) {
    await load();
    const set = new Set([].concat(ids));
    for (const item of data.items) {
      if (set.has(item.id)) {
        if (folderId) {
          item.folder = folderId;
        } else {
          delete item.folder;
        }
      }
    }
    await save();
  },

  async setWatched(ids, watched = true) {
    await load();
    const set = new Set([].concat(ids));
    for (const item of data.items) {
      if (set.has(item.id)) {
        item.watched = watched;
      }
    }
    return save();
  },

};

/* The ⌃⌥-click catcher runs inside web pages (CoreLaterChild). */
try {
  ChromeUtils.registerWindowActor("CoreLater", {
    parent: { esModuleURI: "resource:///modules/zen/later/CoreLaterParent.sys.mjs" },
    child: {
      esModuleURI: "resource:///modules/zen/later/CoreLaterChild.sys.mjs",
      events: {
        mousedown: { capture: true },
        mouseup: { capture: true },
        click: { capture: true },
        auxclick: { capture: true },
        contextmenu: { capture: true },
      },
    },
    matches: ["http://*/*", "https://*/*"],
    allFrames: true,
    // The parent side only saves an http(s) link the user clicked (at most
    // a few a second), so pages' processes may use it.
    safeForUntrustedWebProcess: true,
  });
} catch (e) {
  // Already registered.
}
