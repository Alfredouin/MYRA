/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Cinema (native plugin), ported from the earlier design's: a dark, quiet room
 * for your own videos and YouTube links. The library (cinema.json in the
 * profile) remembers where you stopped; videos stay where they are on disk
 * and play from there. Posters are kept in the profile's cinema/ folder.
 *
 * The page (core-cinema.html) asks for everything through
 * `CoreCinema.call(command, payload, window)`, the same commands as
 * The earlier design's `nova.call("cinema:…")`.
 */

const VIDEO_TYPES = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  ogv: "video/ogg",
};
const SUBTITLE_EXT = ["srt", "vtt"];
const MAX_SCAN = 500;
const PREFS = {
  // 11.09 recording: an episode opens in the window; the player's full
  // screen button takes it to full screen. (Settings > Cinema can turn
  // this back on.)
  fullscreen: ["core.cinema.fullscreen", false],
  ambient: ["core.cinema.ambient", true],
  autoplayNext: ["core.cinema.autoplay-next", true],
  quietTabs: ["core.cinema.quiet-tabs", true],
};
const YT_ORIGIN = "https://www.youtube-nocookie.com";

let data = null; // { items: [], shows: [] }
let saving = null;

const dir = () => PathUtils.profileDir;
const libraryFile = () => PathUtils.join(dir(), "cinema.json");
const posterDir = () => PathUtils.join(dir(), "cinema");
// 16 hex characters, as the earlier design's.
const newId = () => Services.uuid.generateUUID().toString().replace(/[^0-9a-f]/g, "").slice(0, 16);
const extOf = file => {
  const name = PathUtils.filename(file);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};
const baseOf = file => {
  const name = PathUtils.filename(file);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
};

async function items() {
  if (!data) {
    try {
      data = await IOUtils.readJSON(libraryFile());
    } catch (e) {
      data = { items: [] };
    }
    if (!Array.isArray(data.items)) {
      data.items = [];
    }
    if (!Array.isArray(data.shows)) {
      data.shows = [];
    }
  }
  return data.items;
}
async function shows() {
  await items();
  return data.shows;
}

function save() {
  // Writes are queued so two quick changes never race.
  saving = (saving ?? Promise.resolve()).then(() =>
    IOUtils.writeJSON(libraryFile(), data, { tmpPath: libraryFile() + ".tmp" }).catch(console.error)
  );
  Services.obs.notifyObservers(null, "core-cinema-changed");
  return saving;
}

async function find(id) {
  const item = (await items()).find(i => i.id === id);
  if (!item) {
    throw new Error("That video is no longer in your library");
  }
  return item;
}

function niceTitle(file) {
  return baseOf(file).replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
}

// Subtitles next to the video: Movie.srt, Movie.en.srt, Movie.vtt …
async function siblingSubtitles(file) {
  const base = baseOf(file).toLowerCase();
  try {
    const children = await IOUtils.getChildren(PathUtils.parent(file));
    return children
      .filter(p => SUBTITLE_EXT.includes(extOf(p)) && PathUtils.filename(p).toLowerCase().startsWith(base))
      .slice(0, 12);
  } catch (e) {
    return [];
  }
}

// 10.46 recording: "Movie.ar.srt" is called Arabic, not "AR".
const LANGUAGES = {
  ar: "Arabic", ara: "Arabic", en: "English", eng: "English", fr: "French", fre: "French", fra: "French",
  es: "Spanish", spa: "Spanish", de: "German", ger: "German", deu: "German", it: "Italian", ita: "Italian",
  pt: "Portuguese", por: "Portuguese", tr: "Turkish", tur: "Turkish", ru: "Russian", rus: "Russian",
  ja: "Japanese", jpn: "Japanese", ko: "Korean", kor: "Korean", zh: "Chinese", chi: "Chinese", zho: "Chinese",
  nl: "Dutch", dut: "Dutch", nld: "Dutch", fa: "Persian", per: "Persian", ur: "Urdu", hi: "Hindi", id: "Indonesian",
};
function subtitleLabel(file, videoFile) {
  const rest = baseOf(file).slice(baseOf(videoFile).length).replace(/^[._\s-]+/, "");
  if (!rest) {
    return "Subtitles";
  }
  const parts = rest.toLowerCase().split(/[._\s-]+/);
  const lang = parts.map(x => LANGUAGES[x]).find(Boolean);
  return lang ? lang + (parts.includes("forced") ? " (forced)" : parts.includes("sdh") ? " (SDH)" : "") : rest.toUpperCase();
}

// SubRip to WebVTT: a header, and commas to dots in the timings.
function toVTT(text) {
  const clean = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  if (/^WEBVTT/.test(clean)) {
    return clean;
  }
  return `WEBVTT\n\n${clean
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2")
    .replace(/^\d+\n(?=\d{2}:\d{2})/gm, "")}`;
}

// What the page gets: addresses it can load (file: for your own videos and
// posters, data: for subtitles turned into WebVTT).
async function forPage(item) {
  const out = { ...item };
  delete out.path;
  delete out.subtitles;
  if (item.kind === "file") {
    out.src = PathUtils.toFileURI(item.path);
    out.missing = !(await IOUtils.exists(item.path));
    out.subtitles = [];
    for (const file of item.subtitles || []) {
      try {
        const text = await IOUtils.readUTF8(file);
        out.subtitles.push({
          label: subtitleLabel(file, item.path),
          src: "data:text/vtt;charset=utf-8," + encodeURIComponent(toVTT(text)),
        });
      } catch (e) {
        // A subtitle file that was moved: left out.
      }
    }
  }
  if (item.kind === "web") {
    out.src = item.url;
    try {
      out.site = new URL(item.url).hostname.replace(/^www\./, "");
    } catch (e) {}
  }
  if (item.showId) {
    const show = (data.shows || []).find(x => x.id === item.showId);
    out.showTitle = show?.title || "";
  }
  out.posterURL = item.poster
    ? PathUtils.toFileURI(PathUtils.join(posterDir(), item.poster))
    : item.thumb || "";
  return out;
}

async function list() {
  const all = [...(await items())].sort((a, b) => b.added - a.added);
  return Promise.all(all.map(forPage));
}

/* ---- Shows (10.46 recording) ------------------------------------------------
 * A folder of a series ("Generator Rex/season_01/Generator Rex S01E01 Day
 * That Everything Changed.mkv"): its episodes, by season, play one after
 * another. A show remembers its folder; new episodes put there are picked up
 * the next time Cinema opens. Episodes are ordinary items with showId,
 * season, episode and epTitle. */

const SXE = /(?:^|[^a-z0-9])s(\d{1,2})[\s._-]*e(\d{1,3})(?:[\s._-]*e?(\d{1,3}))?(?![0-9])/i;
const XNUM = /(?:^|[^0-9])(\d{1,2})x(\d{1,3})(?![0-9])/i;
const SEASON_DIR = /(?:season|series|saison|temporada|staffel)[\s._-]*(\d{1,2})|^s(\d{1,2})$/i;

function cleanName(text) {
  return String(text || "").replace(/[._]+/g, " ").replace(/\s+/g, " ").replace(/^[\s-–—:]+|[\s-–—:]+$/g, "").trim();
}

// Season, episode and the episode's own title, from its file name and folder.
function parseEpisode(file, showTitle, ordinal) {
  const base = baseOf(file);
  let season = 0;
  let episode = 0;
  let rest = "";
  let m = SXE.exec(base);
  if (m) {
    season = Number(m[1]);
    episode = Number(m[2]);
    rest = base.slice(m.index + m[0].length);
  } else if ((m = XNUM.exec(base))) {
    season = Number(m[1]);
    episode = Number(m[2]);
    rest = base.slice(m.index + m[0].length);
  }
  if (!season) {
    const dir = PathUtils.filename(PathUtils.parent(file));
    const d = SEASON_DIR.exec(dir);
    season = d ? Number(d[1] || d[2]) : 1;
  }
  if (!episode) {
    const e = /(?:^|[^a-z0-9])(?:ep|episode|e)[\s._-]*(\d{1,3})(?![0-9])/i.exec(base) || /^(\d{1,3})(?![0-9])/.exec(base.trim());
    if (e) {
      episode = Number(e[1]);
      rest = base.slice(e.index + e[0].length);
    } else {
      episode = ordinal;
      rest = base;
    }
  }
  // The title is what is left, without the show's name or quality tags.
  let title = cleanName(rest)
    .replace(/\b(480p|720p|1080p|2160p|4k|x264|x265|h264|h265|hevc|web[- ]?dl|webrip|bluray|brrip|hdtv|aac|ac3|dts|10bit)\b.*$/i, "")
    .trim();
  const show = cleanName(showTitle).toLowerCase();
  if (show && title.toLowerCase().startsWith(show)) {
    title = title.slice(show.length).trim();
  }
  return { season, episode, epTitle: cleanName(title) || `Episode ${episode}` };
}

// A folder is a series when its videos are named like episodes, or sit in
// season folders.
async function looksLikeShow(folder, files) {
  if (files.length < 2) {
    return false;
  }
  const named = files.filter(f => SXE.test(baseOf(f)) || XNUM.test(baseOf(f))).length;
  if (named >= 2 && named >= files.length * 0.6) {
    return true;
  }
  try {
    const children = await IOUtils.getChildren(folder);
    return children.some(c => SEASON_DIR.test(PathUtils.filename(c)));
  } catch (e) {
    return false;
  }
}

async function scanShow(show) {
  const files = await scan(show.folder);
  const all = await items();
  const added = [];
  // Episode numbers for files without one: their place in their folder.
  const perFolder = new Map();
  for (const f of files) {
    const parent = PathUtils.parent(f);
    perFolder.set(parent, (perFolder.get(parent) || 0) + 1);
    const info = parseEpisode(f, show.title, perFolder.get(parent));
    let item = all.find(i => i.kind === "file" && i.path === f);
    if (!item) {
      item = await addFile(f);
      if (!item) {
        continue;
      }
      added.push(item);
    } else if (!item.subtitles?.length) {
      item.subtitles = await siblingSubtitles(f);
    }
    Object.assign(item, { showId: show.id, season: info.season, episode: info.episode, epTitle: info.epTitle });
    item.title = `${show.title} S${String(info.season).padStart(2, "0")}E${String(info.episode).padStart(2, "0")} ${info.epTitle}`;
  }
  show.scanned = Date.now();
  return added;
}

async function addShow(folder) {
  const list = await shows();
  let show = list.find(x => x.folder === folder);
  if (!show) {
    show = { id: newId(), title: cleanName(PathUtils.filename(folder)) || "Show", folder, added: Date.now() };
    list.push(show);
  }
  await scanShow(show);
  await save();
  return show;
}

// New episodes put in a show's folder since: picked up when Cinema opens.
let refreshed = 0;
async function refreshShows(force = false) {
  if (!force && Date.now() - refreshed < 60 * 1000) {
    return;
  }
  refreshed = Date.now();
  let changed = false;
  for (const show of await shows()) {
    if (!(await IOUtils.exists(show.folder))) {
      continue;
    }
    const before = (await items()).length;
    await scanShow(show);
    changed ||= (await items()).length != before;
  }
  if (changed) {
    await save();
  }
}

// Takes a show out of your library (its files stay where they are).
async function removeShow(id) {
  const list = await shows();
  const show = list.find(x => x.id === id);
  if (!show) {
    return false;
  }
  for (const item of (await items()).filter(i => i.showId === id)) {
    if (item.poster) {
      IOUtils.remove(PathUtils.join(posterDir(), item.poster)).catch(() => {});
    }
  }
  data.items = data.items.filter(i => i.showId !== id);
  data.shows = list.filter(x => x !== show);
  await save();
  return true;
}

function showsForPage() {
  return (data.shows || []).map(x => ({ id: x.id, title: x.title, added: x.added }));
}

async function addFile(file) {
  if (!VIDEO_TYPES[extOf(file)]) {
    return null;
  }
  const all = await items();
  const existing = all.find(i => i.kind === "file" && i.path === file);
  if (existing) {
    return existing;
  }
  const item = {
    id: newId(),
    kind: "file",
    path: file,
    title: niceTitle(file),
    duration: 0,
    position: 0,
    added: Date.now(),
    watchedAt: 0,
    poster: "",
    subtitles: await siblingSubtitles(file),
  };
  all.push(item);
  return item;
}

async function scan(folder, depth = 0, out = []) {
  if (depth > 3 || out.length >= MAX_SCAN) {
    return out;
  }
  let children = [];
  try {
    children = await IOUtils.getChildren(folder);
  } catch (e) {
    return out;
  }
  for (const child of children.sort()) {
    if (PathUtils.filename(child).startsWith(".")) {
      continue;
    }
    let info = null;
    try {
      info = await IOUtils.stat(child);
    } catch (e) {
      continue;
    }
    if (info.type == "directory") {
      await scan(child, depth + 1, out);
    } else if (VIDEO_TYPES[extOf(child)]) {
      out.push(child);
    }
    if (out.length >= MAX_SCAN) {
      break;
    }
  }
  return out;
}

// Files and folders, from the picker or dropped on the page.
async function addPaths(paths) {
  const added = [];
  for (const p of paths) {
    let info = null;
    try {
      info = await IOUtils.stat(p);
    } catch (e) {
      continue;
    }
    const files = info.type == "directory" ? await scan(p) : [p];
    // 10.46 recording: a series' folder becomes a show (seasons, episodes).
    if (info.type == "directory" && (await looksLikeShow(p, files))) {
      const show = await addShow(p);
      added.push(...(await items()).filter(i => i.showId === show.id));
      continue;
    }
    for (const f of files) {
      const item = await addFile(f);
      if (item) {
        added.push(item);
      }
    }
  }
  await save();
  return Promise.all(added.map(forPage));
}

function filePicker(win, title, mode, filters) {
  return new Promise(resolve => {
    const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
    fp.init(win.browsingContext, title, mode);
    for (const [name, exts] of filters) {
      fp.appendFilter(name, exts.map(e => `*.${e}`).join("; "));
    }
    fp.open(result => {
      if (result != Ci.nsIFilePicker.returnOK) {
        resolve([]);
        return;
      }
      if (mode == Ci.nsIFilePicker.modeOpenMultiple) {
        resolve([...fp.files].map(f => f.QueryInterface(Ci.nsIFile).path));
      } else {
        resolve(fp.file ? [fp.file.path] : []);
      }
    });
  });
}

async function pickShow(win) {
  const [folder] = await filePicker(win, "Choose the folder of a series", Ci.nsIFilePicker.modeGetFolder, []);
  if (!folder) {
    return null;
  }
  const show = await addShow(folder);
  const count = (await items()).filter(i => i.showId === show.id).length;
  if (!count) {
    await removeShow(show.id);
    throw new Error("No videos Cinema can play in that folder");
  }
  return { id: show.id, title: show.title, count };
}

async function pick(win, folder) {
  const paths = folder
    ? await filePicker(win, "Add a folder of videos", Ci.nsIFilePicker.modeGetFolder, [])
    : await filePicker(win, "Add videos", Ci.nsIFilePicker.modeOpenMultiple, [["Videos", Object.keys(VIDEO_TYPES)]]);
  if (!paths.length) {
    return [];
  }
  return addPaths(paths);
}

// youtube.com/watch?v=…, youtu.be/…, /shorts/…, /live/…, /embed/…, with ?t=.
function parseYouTube(text) {
  let url;
  const t0 = String(text || "").trim();
  try {
    url = new URL(/^https?:\/\//i.test(t0) ? t0 : `https://${t0}`);
  } catch (e) {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, "");
  let id = "";
  if (host === "youtu.be") {
    id = url.pathname.slice(1).split("/")[0];
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = url.searchParams.get("v") || (url.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/) || [])[1] || "";
  }
  if (!/^[\w-]{11}$/.test(id)) {
    return null;
  }
  const t = url.searchParams.get("t") || url.searchParams.get("start") || "";
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t);
  const start = m ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : 0;
  return { id, start };
}

async function addYouTube(text) {
  const parsed = parseYouTube(text);
  if (!parsed) {
    throw new Error("That doesn’t look like a YouTube video link");
  }
  const all = await items();
  let item = all.find(i => i.kind === "youtube" && i.videoId === parsed.id);
  if (!item) {
    item = {
      id: newId(),
      kind: "youtube",
      videoId: parsed.id,
      title: "YouTube video",
      channel: "",
      duration: 0,
      position: 0,
      added: Date.now(),
      watchedAt: 0,
      thumb: `https://i.ytimg.com/vi/${parsed.id}/maxresdefault.jpg`,
    };
    all.push(item);
    try {
      const res = await fetch(
        `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${parsed.id}`)}`,
        { credentials: "omit" }
      );
      if (res.ok) {
        const info = await res.json();
        item.title = String(info.title || item.title).slice(0, 300);
        item.channel = String(info.author_name || "").slice(0, 120);
      }
    } catch (e) {
      // Offline: the title can wait.
    }
  }
  if (parsed.start) {
    item.position = parsed.start;
  }
  await save();
  return forPage(item);
}

// A video from another website, by the address of the video itself
// (…/movie.mp4): it plays in Cinema's own player.
const WEB_VIDEO = /\.(mp4|m4v|webm|mov|ogv|mkv)(\?|#|$)/i;
async function addWebVideo(text) {
  let url;
  try {
    url = new URL(String(text || "").trim());
  } catch (e) {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !WEB_VIDEO.test(url.pathname + url.search)) {
    return null;
  }
  const all = await items();
  let item = all.find(i => i.kind === "web" && i.url === url.href);
  if (!item) {
    const name = decodeURIComponent(url.pathname.split("/").pop() || url.hostname);
    item = {
      id: newId(),
      kind: "web",
      url: url.href,
      // (niceTitle wants a file path; this is a name from an address.)
      title: name.replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[._]+/g, " ").replace(/\s+/g, " ").trim() || url.hostname,
      duration: 0,
      position: 0,
      added: Date.now(),
      watchedAt: 0,
      poster: "",
    };
    all.push(item);
    await save();
  }
  return forPage(item);
}

// A pasted link: YouTube, or a video file on another website.
async function addLink(text) {
  if (parseYouTube(text)) {
    return addYouTube(text);
  }
  const web = await addWebVideo(text);
  if (web) {
    return web;
  }
  throw new Error("Paste a YouTube link, or the address of a video file (.mp4, .webm…)");
}

// Where you stopped, how long it is, a better title.
async function update(id, changes) {
  const item = await find(id);
  if (Number.isFinite(changes.position) && changes.position >= 0) {
    item.position = Math.round(changes.position * 10) / 10;
  }
  if (Number.isFinite(changes.duration) && changes.duration > 0) {
    item.duration = Math.round(changes.duration * 10) / 10;
  }
  if (typeof changes.title === "string" && changes.title.trim()) {
    item.title = changes.title.trim().slice(0, 300);
  }
  if (changes.watched) {
    item.watchedAt = Date.now();
  }
  // Watched to the end (an episode gets its check mark).
  if (typeof changes.finished === "boolean") {
    item.finished = changes.finished;
  }
  if (typeof changes.error === "string") {
    item.error = changes.error.slice(0, 200);
  }
  await save();
  return forPage(item);
}

async function setPoster(id, bytes) {
  const item = await find(id);
  // The page's bytes come from another realm (instanceof would say no).
  if (!ArrayBuffer.isView(bytes) || !bytes.byteLength || bytes.byteLength > 4 * 1024 * 1024) {
    throw new Error("Bad poster");
  }
  bytes = new Uint8Array(bytes);
  await IOUtils.makeDirectory(posterDir(), { ignoreExisting: true });
  const old = item.poster;
  item.poster = `${id}-${Date.now()}.jpg`;
  await IOUtils.write(PathUtils.join(posterDir(), item.poster), bytes);
  if (old) {
    IOUtils.remove(PathUtils.join(posterDir(), old)).catch(() => {});
  }
  await save();
  return forPage(item);
}

async function addSubtitle(win, id) {
  const item = await find(id);
  const [file] = await filePicker(win, "Choose a subtitle file", Ci.nsIFilePicker.modeOpen, [["Subtitles", SUBTITLE_EXT]]);
  if (file) {
    item.subtitles = [...new Set([...(item.subtitles || []), file])];
    await save();
  }
  return forPage(item);
}

// Takes it out of your library. The video file itself is never touched.
async function remove(id) {
  const item = await find(id);
  if (item.poster) {
    IOUtils.remove(PathUtils.join(posterDir(), item.poster)).catch(() => {});
  }
  data.items = (await items()).filter(i => i !== item);
  await save();
  return true;
}

// While Cinema plays, other tabs go quiet.
function quietOtherTabs(win) {
  const own = win?.browsingContext?.top;
  for (const browserWin of Services.wm.getEnumerator("navigator:browser")) {
    for (const tab of browserWin.gBrowser?.tabs ?? []) {
      const browser = tab.linkedBrowser;
      if (!browser || browser.browsingContext === own || tab.hasAttribute("pending")) {
        continue;
      }
      if (tab.hasAttribute("soundplaying")) {
        try {
          browser.pauseMedia(true);
        } catch (e) {}
      }
    }
  }
}

// Once: the old default (on) was saved in profiles; the user asked for off.
if (!Services.prefs.getBoolPref("core.cinema.fullscreen-off-1109", false)) {
  Services.prefs.setBoolPref("core.cinema.fullscreen", false);
  Services.prefs.setBoolPref("core.cinema.fullscreen-off-1109", true);
}

function config() {
  const out = {};
  for (const [key, [pref, fallback]] of Object.entries(PREFS)) {
    out[key] = Services.prefs.getBoolPref(pref, fallback);
  }
  return out;
}

function setConfig(key, value) {
  const entry = PREFS[key];
  if (!entry) {
    throw new Error(`Unknown option "${key}"`);
  }
  Services.prefs.setBoolPref(entry[0], !!value);
}

/**
 * YouTube plays in its embedded player inside a separate (remote) browser in
 * the page; CoreCinemaYT carries the player's postMessage talk both ways
 * (see CoreCinemaYTChild.sys.mjs).
 */
let registered = false;
function registerActor() {
  if (registered) {
    return;
  }
  registered = true;
  try {
    ChromeUtils.registerWindowActor("CoreCinemaYT", {
      parent: { esModuleURI: "resource:///modules/zen/cinema/CoreCinemaYTParent.sys.mjs" },
      child: {
        esModuleURI: "resource:///modules/zen/cinema/CoreCinemaYTChild.sys.mjs",
        events: { DOMContentLoaded: {}, pageshow: {}, pagehide: {} },
      },
      // YouTube's watch page (the embedded player refuses to play without a
      // website around it), and its "oops" page, which Cinema retries.
      matches: ["https://www.youtube.com/watch*", "https://www.youtube.com/oops*"],
      allFrames: false,
      safeForUntrustedWebProcess: true,
    });
  } catch (e) {
    // Already registered by another window.
  }
}

export const CoreCinema = {
  YT_ORIGIN,
  registerActor,
  parseYouTube,

  /** One command from the page (the earlier design's nova.call names). */
  async call(command, payload = {}, win = null) {
    switch (command) {
      case "cinema:list":
        await refreshShows(Boolean(payload.refresh));
        return { items: await list(), shows: showsForPage(), config: config() };
      case "cinema:pick-show":
        return pickShow(win);
      case "cinema:show-remove":
        return removeShow(payload.id);
      case "cinema:pick":
        return pick(win, Boolean(payload.folder));
      case "cinema:add-paths":
        return addPaths((payload.paths || []).filter(p => typeof p === "string").slice(0, 200));
      case "cinema:youtube":
        return addYouTube(String(payload.url || ""));
      case "cinema:link":
        return addLink(String(payload.url || ""));
      case "cinema:update":
        return update(payload.id, payload);
      case "cinema:poster":
        return setPoster(payload.id, payload.data);
      case "cinema:subtitle":
        return addSubtitle(win, payload.id);
      case "cinema:remove":
        return remove(payload.id);
      case "cinema:quiet":
        quietOtherTabs(win);
        return true;
      case "plugins:set":
        setConfig(payload.key, payload.value);
        return true;
      case "navigate": {
        const browserWin = Services.wm.getMostRecentWindow("navigator:browser");
        browserWin?.openTrustedLinkIn(String(payload.url || ""), payload.newTab ? "tab" : "current");
        return true;
      }
    }
    throw new Error(`Unknown command "${command}"`);
  },
};
