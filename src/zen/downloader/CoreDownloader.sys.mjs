/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Download Manager (native plugin). 20 Dec 2026 (9.10 PM recording): a
 * full download manager in the spirit of Internet Download Manager.
 * - Files download in several parts at once (Connections), pause and
 *   resume, also after quitting MYRA; the browser's own downloads are taken
 *   over (Download files faster).
 * - Videos (any quality, always with sound), audio (MP3 or M4A) and images
 *   from YouTube, Instagram and the many other sites yt-dlp and gallery-dl
 *   know. The page's sign-in (in its space) is passed along.
 * - A queue (Downloads at once), a speed limit, and folders by kind inside
 *   Downloads (Video, Music, Pictures, Documents, Programs, Compressed).
 * The tools come with MYRA (Contents/Resources/downloader, put there by
 * scripts/download-tools.sh); yt-dlp keeps an updated copy in the profile.
 * Every download is kept in the profile (core-downloader.json).
 */

import { Subprocess } from "resource://gre/modules/Subprocess.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  DownloadHistory: "resource://gre/modules/DownloadHistory.sys.mjs",
  Downloads: "resource://gre/modules/Downloads.sys.mjs",
  FileUtils: "resource://gre/modules/FileUtils.sys.mjs",
  NetUtil: "resource://gre/modules/NetUtil.sys.mjs",
  PlacesUtils: "resource://gre/modules/PlacesUtils.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const PREFIX = "core.downloader.";
const BUNDLED = PathUtils.join(Services.dirsvc.get("GreD", Ci.nsIFile).path, "downloader");
const UPDATED = PathUtils.join(PathUtils.profileDir, "core-downloader-tools");
const STORE = PathUtils.join(PathUtils.profileDir, "core-downloader.json");
// gallery-dl is a Python program: the Mac's developer tools' python3 runs it
// (never /usr/bin/python3, which asks to install them when they are missing).
const PYTHONS = [
  "/Library/Developer/CommandLineTools/usr/bin/python3",
  "/Applications/Xcode.app/Contents/Developer/usr/bin/python3",
  "/opt/homebrew/bin/python3",
  "/usr/local/bin/python3",
];
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|heic)(\?|$)/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|mkv)(\?|#|$)/i;
// A part smaller than this is not split again.
const MIN_SPLIT = 1024 * 1024;
// How long what a page offers is kept: read once when its video button
// shows, so New download opens at once (21 Dec 2026, 7.57 PM recording).
const READ_FOR_MS = 10 * 60 * 1000;

/** The folders inside Downloads, by file type. */
export const CATEGORIES = {
  Video: ["mp4", "mkv", "webm", "mov", "avi", "m4v", "flv", "wmv", "ts", "3gp", "mpg", "mpeg"],
  Music: ["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "wma", "aiff"],
  Pictures: ["jpg", "jpeg", "png", "gif", "webp", "avif", "heic", "svg", "bmp", "tif", "tiff"],
  Documents: ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "rtf", "odt", "ods", "epub", "csv", "pages", "numbers", "key", "md"],
  Programs: ["dmg", "pkg", "app", "exe", "msi", "apk", "ipa", "deb", "rpm"],
  Compressed: ["zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "zst", "iso"],
};

export function categoryOf(name) {
  const ext = /\.([a-z0-9]+)$/i.exec(name || "")?.[1]?.toLowerCase();
  return Object.keys(CATEGORIES).find(c => CATEGORIES[c].includes(ext)) ?? "Other";
}

/** 1.4 GB, 820 KB… */
export function formatBytes(n) {
  if (!(n >= 0)) {
    return "";
  }
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(Math.max(1, n)) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i > 1 ? 1 : 0)} ${units[i]}`;
}

/** 2 h 5 min, 3 min, 12 sec */
export function formatTime(s) {
  if (!(s >= 0)) {
    return "";
  }
  return s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} sec`;
}

/** A download's state in words, for the Download Manager's windows. */
export function describe(job) {
  // (Its connections are still closing.)
  if (job.stopping && ["starting", "downloading", "converting"].includes(job.state)) {
    return "Stopping…";
  }
  const of = job.size > 0 ? `${formatBytes(job.done)} of ${formatBytes(job.size)}` : formatBytes(job.done);
  switch (job.state) {
    case "queued":
      return "Waiting in the queue";
    case "starting":
      return "Starting…";
    case "downloading":
      return [job.count > 1 && `Video ${job.index} of ${job.count}`, job.size > 0 && `${Math.floor((job.done / job.size) * 100)}%`, of, job.speed > 0 && `${formatBytes(job.speed)}/s`, job.eta >= 0 && `${formatTime(job.eta)} left`]
        .filter(Boolean)
        .join(" · ");
    case "joining":
      return "Putting the parts together…";
    case "converting":
      return `Making it play on every Mac app · ${Math.round(job.convert || 0)}%`;
    case "paused":
      return job.done ? `Paused · ${of}` : job.later ? "Waiting to be started" : "Paused";
    case "done":
      return "Done";
    case "cancelled":
      return "Cancelled";
    default:
      return job.error || "Failed";
  }
}

const RUNNING = ["queued", "starting", "downloading", "joining", "converting"];

/** The lists every download is in one of, by the same names in every window: [name, whether a download is in it]. */
export const LISTS = {
  downloading: ["In progress", j => RUNNING.includes(j.state) || (j.state == "paused" && !j.later)],
  later: ["Saved for later", j => j.state == "paused" && !!j.later],
  stopped: ["Didn't finish", j => ["failed", "cancelled"].includes(j.state)],
  finished: ["Completed", j => j.state == "done"],
};

/** How far a download is, 0–100. */
export function percentOf(job) {
  if (job.state == "done") {
    return 100;
  }
  if (job.state == "converting") {
    return job.convert || 0;
  }
  const part = job.size > 0 ? Math.min(1, job.done / job.size) : 0;
  // A playlist counts by videos.
  return (job.count > 1 ? (job.index - 1 + part) / job.count : part) * 100;
}

/**
 * The progress bar's blocks, like Internet Download Manager's: one a
 * connection, drawn where its part of the file lies ({at, width, filled} in
 * %, busy while it downloads). A download without parts (videos, or a site
 * that sends a file in one piece) is one block.
 */
function progressPieces(job) {
  if (job.state != "done" && job.ranges && job.size > 0 && job.segments?.length) {
    return job.segments.map(s => {
      const length = s.end - s.start + 1;
      return { at: (s.start / job.size) * 100, width: (length / job.size) * 100, filled: Math.min(100, (s.done / length) * 100), busy: !!s.busy };
    });
  }
  return [{ at: 0, width: 100, filled: percentOf(job), busy: job.state == "downloading" }];
}

/**
 * The progress bar, built in one of the Download Manager's windows:
 * .dl-bar[state] > .dl-piece[busy] > .dl-fill.
 */
export function progressBar(doc, job) {
  const make = cls => {
    const e = doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
    e.className = cls;
    return e;
  };
  const bar = make("dl-bar");
  bar.setAttribute("state", job.state);
  for (const piece of progressPieces(job)) {
    const block = make("dl-piece");
    block.style.left = `${piece.at}%`;
    block.style.width = `${piece.width}%`;
    block.toggleAttribute("busy", piece.busy);
    const fill = make("dl-fill");
    fill.style.width = `${piece.filled}%`;
    block.append(fill);
    bar.append(block);
  }
  return bar;
}

/** Text that can be a file or folder name. */
export function safeName(text) {
  return String(text).replace(/[\/:\0]/g, "-").replace(/^[.\s]+/, "").trim().slice(0, 120) || "Download";
}

/** A site's name in an address ("" when it has none). */
export function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch (e) {
    return "";
  }
}

const pref = (name, fallback) => {
  const type = Services.prefs.getPrefType(PREFIX + name);
  return type == Services.prefs.PREF_INT
    ? Services.prefs.getIntPref(PREFIX + name)
    : type == Services.prefs.PREF_BOOL
      ? Services.prefs.getBoolPref(PREFIX + name)
      : fallback;
};

/** [command, ...arguments] that runs a tool, or null. */
async function tool(name) {
  if (name == "gallery-dl") {
    const pyz = PathUtils.join(BUNDLED, "gallery-dl.pyz");
    for (const python of PYTHONS) {
      if ((await IOUtils.exists(python)) && (await IOUtils.exists(pyz))) {
        return [python, pyz];
      }
    }
    return null;
  }
  // yt-dlp is a folder (its program and its Python); the profile's copy
  // is the updated one.
  const paths = name == "yt-dlp" ? [UPDATED, BUNDLED].map(dir => PathUtils.join(dir, "yt-dlp", "yt-dlp_macos")) : [PathUtils.join(BUNDLED, name)];
  for (const path of paths) {
    if (await IOUtils.exists(path)) {
      return [path];
    }
  }
  return null;
}

/** yt-dlp finds ffmpeg and deno (for YouTube) on its PATH. */
function environment() {
  return {
    PATH: [BUNDLED, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":"),
    HOME: Services.env.get("HOME") || PathUtils.homeDir,
    LANG: "en_US.UTF-8",
    // The bundled ffmpeg checks sites' certificates against the Mac's list
    // (it downloads a part of a video itself).
    SSL_CERT_FILE: "/etc/ssl/cert.pem",
  };
}

async function readAll(pipe, onLine = null) {
  let text = "";
  let pending = "";
  for (;;) {
    const chunk = await pipe.readString();
    if (!chunk) {
      break;
    }
    text += chunk;
    if (onLine) {
      pending += chunk;
      const lines = pending.split(/\r?\n|\r/);
      pending = lines.pop();
      for (const line of lines) {
        onLine(line);
      }
    }
  }
  if (onLine && pending) {
    onLine(pending);
  }
  return text;
}

/**
 * What ffmpeg says about a video (a file, or a file's address): {codec,
 * height, fps, duration (seconds), bitrate (kbps)}, or null. ffmpeg
 * describes it on its error output.
 */
async function describeMedia(ffmpeg, source) {
  const about = (await run(ffmpeg, ["-hide_banner", "-i", source], { timeoutMs: 20000 })).stderr;
  const video = /Stream #\S+.*?: Video: (\w+).*?, (\d+)x(\d+)/.exec(about);
  if (!video) {
    return null;
  }
  const length = /Duration: (\d+):(\d+):([\d.]+)/.exec(about);
  return {
    codec: video[1],
    height: +video[3],
    fps: Math.round(+(/([\d.]+) fps/.exec(about)?.[1] ?? 0)),
    duration: length ? +length[1] * 3600 + +length[2] * 60 + +length[3] : 0,
    bitrate: +(/bitrate: (\d+) kb\/s/.exec(about)?.[1] ?? 0),
  };
}

/** What New download shows about a video yt-dlp described (see inspect()). */
function pageOf(info) {
  return {
    ...offers(info),
    title: info.title ?? "",
    uploader: info.uploader ?? info.channel ?? "",
    site: info.webpage_url_domain ?? info.extractor_key ?? "",
    duration: info.duration ?? 0,
    views: info.view_count ?? -1,
    date: info.upload_date ?? "",
    thumbnail: info.thumbnail ?? info.thumbnails?.at(-1)?.url ?? "",
    chapters: (info.chapters ?? []).map(c => ({ title: c.title, start: c.start_time, end: c.end_time })),
  };
}

/** YouTube's own player's description (CoreDownloaderChild's player()), as yt-dlp would give it. */
function fromPlayer(p) {
  const subtitles = {};
  const automatic_captions = {};
  for (const c of p.captions) {
    // Automatic captions are in the video's own language.
    if (c.auto) {
      automatic_captions[`${c.code}-orig`] = [{ name: c.name.replace(/\s*\(auto-generated\)/i, "") }];
    } else {
      subtitles[c.code] = [{ name: c.name }];
    }
  }
  const formats = p.formats
    .map(f => {
      const [, type, ext, codecs] = /^(video|audio)\/(\w+); codecs="([^"]+)"/.exec(f.mime) ?? [];
      const [vcodec, acodec = "none"] = type == "video" ? codecs.split(/,\s*/) : ["none", codecs];
      return { format_id: `${f.itag}${f.drc ? "-drc" : ""}`, ext: type == "audio" && ext == "mp4" ? "m4a" : ext, vcodec, acodec, height: f.height, fps: f.fps, tbr: f.bitrate / 1000, filesize: f.size || undefined };
    })
    .filter(f => f.ext);
  return {
    title: p.title,
    uploader: p.author,
    webpage_url_domain: "youtube.com",
    duration: p.length,
    view_count: p.views,
    upload_date: p.date.slice(0, 10).replaceAll("-", ""),
    thumbnail: p.thumbnail,
    formats,
    subtitles,
    automatic_captions,
  };
}

/** Runs a tool to the end: {code, stdout, stderr}. */
async function run([command, ...first], args, { timeoutMs = 60000 } = {}) {
  const proc = await Subprocess.call({ command, arguments: [...first, ...args], environment: environment(), stderr: "pipe" });
  let timedOut = false;
  const timer = lazy.setTimeout(() => {
    timedOut = true;
    proc.kill();
  }, timeoutMs);
  const [stdout, stderr] = await Promise.all([readAll(proc.stdout), readAll(proc.stderr)]);
  const { exitCode } = await proc.wait();
  lazy.clearTimeout(timer);
  return { code: timedOut ? -1 : exitCode, stdout, stderr };
}

/**
 * The page's cookies (in its space) as a Netscape cookies.txt the tools
 * read, so signed-in content works. Written private, deleted after use.
 */
async function cookiesFile(url, userContextId = 0) {
  let host;
  try {
    host = Services.io.newURI(url).host;
  } catch (e) {
    return null;
  }
  const domains = new Set();
  try {
    domains.add(Services.eTLD.getBaseDomainFromHost(host));
  } catch (e) {
    domains.add(host);
  }
  // YouTube's sign-in lives on google.com too.
  if ([...domains].some(d => /youtube\.com$|youtu\.be$/.test(d))) {
    domains.add("youtube.com");
    domains.add("google.com");
  }
  const attrs = JSON.stringify({ userContextId });
  const lines = ["# Netscape HTTP Cookie File"];
  for (const domain of domains) {
    let cookies = [];
    try {
      cookies = Services.cookies.getCookiesWithOriginAttributes(attrs, domain);
    } catch (e) {}
    for (const c of cookies) {
      const d = c.isDomain ? (c.host.startsWith(".") ? c.host : `.${c.host}`) : c.host;
      const expiry = c.isSession ? 0 : Math.floor((c.expiry || 0) / (c.expiry > 1e12 ? 1000 : 1));
      lines.push([d, c.isDomain ? "TRUE" : "FALSE", c.path || "/", c.isSecure ? "TRUE" : "FALSE", expiry, c.name, c.value].join("\t"));
    }
  }
  if (lines.length == 1) {
    return null;
  }
  const path = PathUtils.join(PathUtils.tempDir, `ba-dl-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  await IOUtils.writeUTF8(path, lines.join("\n") + "\n");
  try {
    await IOUtils.setPermissions(path, 0o600);
  } catch (e) {}
  return path;
}

async function removeQuietly(path) {
  if (path) {
    try {
      await IOUtils.remove(path);
    } catch (e) {}
  }
}


/** A name that is free in the folder: "name (1).ext" and so on. */
async function freeName(folder, name, taken = new Set()) {
  name = (name || "download").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "").slice(-150) || "download";
  let target = PathUtils.join(folder, name);
  for (let i = 1; taken.has(target) || (await IOUtils.exists(target)); i++) {
    target = PathUtils.join(folder, name.replace(/(\.[^.]+)?$/, ` (${i})$1`));
  }
  return target;
}

/**
 * A speed limit (kbPerSecond() KB a second; 0 = none). It counts every byte
 * since the limit began, so the average stays at the limit (a pause of 2 s
 * starts the count again, so no burst is saved up).
 */
const makeLimiter = kbPerSecond => ({
  start: 0,
  last: 0,
  total: 0,
  limit: 0,
  /** How long to wait (ms) before taking more, after n bytes came. */
  take(n) {
    const limit = kbPerSecond() * 1024;
    if (!limit) {
      return 0;
    }
    const now = Date.now();
    if (limit != this.limit || now - this.last > 2000) {
      this.limit = limit;
      this.start = now;
      this.total = 0;
    }
    this.last = now;
    this.total += n;
    const ahead = this.total - ((now - this.start) / 1000) * limit;
    return ahead > 0 ? Math.ceil((ahead / limit) * 1000) : 0;
  },
});

/** The whole speed limit, shared by every download (Settings). */
const limiter = makeLimiter(() => pref("speed-limit", 0));

/** A download's connections: its own number, else Settings'. */
const connectionsOf = job => job.connections || pref("connections", 8);

const ReferrerInfo = Components.Constructor("@mozilla.org/referrer-info;1", "nsIReferrerInfo", "init");
const FileOutputStream = Components.Constructor("@mozilla.org/network/file-output-stream;1", "nsIFileOutputStream", "init");
const FileInputStream = Components.Constructor("@mozilla.org/network/file-input-stream;1", "nsIFileInputStream", "init");
const BufferedOutputStream = Components.Constructor("@mozilla.org/network/buffered-output-stream;1", "nsIBufferedOutputStream", "init");

/** A connection to a file, the way the browser's own downloads make it. */
function openChannel(job, range = "") {
  const channel = lazy.NetUtil.newChannel({
    uri: job.url,
    contentPolicyType: Ci.nsIContentPolicy.TYPE_SAVEAS_DOWNLOAD,
    loadUsingSystemPrincipal: true,
  });
  if (job.userContextId) {
    channel.loadInfo.originAttributes = { ...channel.loadInfo.originAttributes, userContextId: job.userContextId };
  }
  if (channel instanceof Ci.nsIHttpChannel) {
    if (job.referrer) {
      try {
        channel.referrerInfo = new ReferrerInfo(Ci.nsIReferrerInfo.UNSAFE_URL, true, Services.io.newURI(job.referrer));
      } catch (e) {}
    }
    if (range) {
      channel.setRequestHeader("Range", range, false);
      // Most file hosts send the file from another address: the part asked
      // for must go along, or the whole file comes back.
      channel.notificationCallbacks = {
        QueryInterface: ChromeUtils.generateQI(["nsIInterfaceRequestor", "nsIChannelEventSink"]),
        getInterface(iid) {
          return this.QueryInterface(iid);
        },
        asyncOnChannelRedirect(from, to, flags, callback) {
          if (to instanceof Ci.nsIHttpChannel) {
            to.setRequestHeader("Range", range, false);
          }
          callback.onRedirectVerifyCallback(Cr.NS_OK);
        },
      };
    }
  }
  if (channel instanceof Ci.nsIHttpChannelInternal) {
    channel.channelIsForDownload = true;
    channel.forceAllowThirdPartyCookie = true;
  }
  return channel;
}

/** The size, whether parts can be asked for, the kind of answer (its MIME type) and the server's file name. */
function probe(job) {
  return new Promise((resolve, reject) => {
    const channel = openChannel(job, "bytes=0-");
    channel.asyncOpen({
      // (After a redirect the answer is on the request, not on the channel.)
      onStartRequest(request) {
        try {
          const http = request instanceof Ci.nsIHttpChannel ? request : null;
          const status = http ? http.responseStatus : 200;
          if (status >= 400) {
            reject(new Error(`The site answered ${status} ${http.responseStatusText}`));
          } else {
            let total = -1;
            let ranges = false;
            if (status == 206) {
              const m = /\/(\d+)\s*$/.exec(http.getResponseHeader("Content-Range"));
              total = m ? +m[1] : -1;
              ranges = total > 0;
            } else {
              total = request.QueryInterface(Ci.nsIChannel).contentLength;
            }
            let name = "";
            try {
              name = request.QueryInterface(Ci.nsIChannel).contentDispositionFilename;
            } catch (e) {}
            resolve({ total, ranges, type: request.QueryInterface(Ci.nsIChannel).contentType, name });
          }
        } catch (e) {
          reject(e);
        }
        request.cancel(Cr.NS_BINDING_ABORTED);
      },
      onDataAvailable() {},
      onStopRequest(request, status) {
        if (!Components.isSuccessCode(status) && status != Cr.NS_BINDING_ABORTED) {
          reject(new Error("Could not reach the site."));
        }
      },
    });
  });
}

/** Appends one file to another, off the main thread. */
function appendFile(from, to) {
  return new Promise((resolve, reject) => {
    const input = new FileInputStream(new lazy.FileUtils.File(from), -1, -1, Ci.nsIFileInputStream.CLOSE_ON_EOF);
    const output = new FileOutputStream(new lazy.FileUtils.File(to), 0x02 | 0x08 | 0x10, 0o644, 0);
    lazy.NetUtil.asyncCopy(input, output, status => (Components.isSuccessCode(status) ? resolve() : reject(new Error("Could not join the parts."))));
  });
}

/**
 * What a video can be saved as: its qualities (one row a height, best
 * first, with the size of picture and sound together), whether it can be a
 * WebM, its sound in several forms and its subtitles.
 */
function offers(info) {
  const formats = (info.formats ?? []).filter(f => !/drc/.test(f.format_id ?? ""));
  const seconds = info.duration ?? 0;
  const has = (f, key) => f?.[key] && f[key] != "none";
  const rate = f => f.tbr || f.abr || 0;
  const sizeOf = f => (f ? (f.filesize ?? f.filesize_approx ?? rate(f) * 125 * seconds) : 0);
  const best = list => list.reduce((a, f) => (!a || rate(f) > rate(a) ? f : a), null);
  const codec = c => (/^avc/.test(c) ? "H.264" : /^vp0?9/.test(c) ? "VP9" : /^av01/.test(c) ? "AV1" : /^(hev|hvc)/.test(c) ? "HEVC" : /^mp4a/.test(c) ? "AAC" : /^opus/.test(c) ? "Opus" : c.split(".")[0].toUpperCase());
  const sounds = formats.filter(f => has(f, "acodec") && !has(f, "vcodec"));
  const m4a = best(sounds.filter(f => f.ext == "m4a"));
  const original = best(sounds) ?? best(formats.filter(f => has(f, "acodec")));
  const pictures = formats.filter(f => has(f, "vcodec") && f.height >= 144);
  const videos = [...new Set(pictures.map(f => f.height))]
    .sort((a, b) => b - a)
    .map(height => {
      const same = pictures.filter(f => f.height == height);
      // What an MP4 gets: H.264 when there is one, picture alone (its sound
      // comes apart) when the site offers that.
      const avc = same.filter(f => /^avc/.test(f.vcodec));
      const pick = best(avc.filter(f => !has(f, "acodec"))) ?? best(avc) ?? best(same.filter(f => !has(f, "acodec"))) ?? best(same);
      return {
        height,
        fps: Math.round(Math.max(...same.map(f => f.fps ?? 0))),
        codec: codec(pick.vcodec),
        size: Math.round(sizeOf(pick) + (has(pick, "acodec") ? 0 : sizeOf(m4a ?? original))),
      };
    });
  const audio = [];
  if (original) {
    for (const bitrate of [320, 192, 128]) {
      audio.push({ format: "mp3", bitrate, label: `MP3 · ${bitrate} kbps`, size: Math.round(seconds * bitrate * 125) });
    }
    audio.push({ format: "m4a", label: `M4A · AAC${m4a ? ` · ${Math.round(rate(m4a))} kbps` : ""}`, size: Math.round(m4a ? sizeOf(m4a) : seconds * 128 * 125) });
    audio.push({ format: "original", label: `Original · ${codec(original.acodec)} · ${Math.round(rate(original))} kbps`, size: Math.round(sizeOf(original)) });
  }
  const subtitles = Object.entries(info.subtitles ?? {})
    .filter(([code]) => code != "live_chat")
    .map(([code, tracks]) => ({ code, name: tracks[0]?.name || code }));
  // Automatic captions only in the video's own language (YouTube also
  // offers machine translations into every language).
  for (const [code, tracks] of Object.entries(info.automatic_captions ?? {})) {
    if (code.endsWith("-orig")) {
      subtitles.push({ code, name: `${(tracks[0]?.name || code).replace(/\s*\(original\)/i, "")} (automatic)` });
    }
  }
  return { videos, webm: pictures.some(f => /^(vp0?9|av01)/.test(f.vcodec)), audio, subtitles };
}

export const CoreDownloader = {
  _jobs: new Map(),
  _nextId: 1,
  _listeners: new Set(),

  get enabled() {
    return Services.prefs.getBoolPref(PREFIX + "enabled", true);
  },

  /** Which tools are ready, and their versions. */
  async tools() {
    const [ytdlp, gallery, ffmpeg, deno] = await Promise.all(["yt-dlp", "gallery-dl", "ffmpeg", "deno"].map(tool));
    const version = async t => (t ? (await run(t, ["--version"], { timeoutMs: 20000 })).stdout.trim().split("\n")[0] : null);
    return {
      ytdlp: ytdlp && (await version(ytdlp)),
      galleryDl: gallery && (await version(gallery)),
      ffmpeg: !!ffmpeg,
      deno: !!deno,
    };
  },

  /**
   * What a page offers, for the New download window: {title, thumbnail, uploader, site,
   * duration, views, date (YYYYMMDD), playlist: {count, title}, chapters:
   * [{title, start, end}], videos, webm, audio, subtitles (see offers()),
   * images: [url…], file (a video that is a plain file: its address, and
   * format, its extension), error}. Read once and kept for READ_FOR_MS (a failed
   * read is not kept, so trying again reads again).
   */
  inspect(url, { userContextId = 0 } = {}) {
    const key = `${userContextId} ${url}`;
    const now = Date.now();
    for (const [old, read] of this._reads) {
      if (now - read.at > READ_FOR_MS) {
        this._reads.delete(old);
      }
    }
    if (!this._reads.has(key)) {
      const info = this._inspect(url, userContextId);
      this._reads.set(key, { at: now, info });
      const forget = () => this._reads.delete(key);
      info.then(out => out.error && forget(), forget);
    }
    return this._reads.get(key).info;
  },

  _reads: new Map(),

  /**
   * What YouTube's player told about a video when its New download
   * opened (see openInfo), shown at once while inspect() reads the rest
   * (chapters, the playlist). null for other pages.
   */
  quickLook(url, userContextId = 0) {
    const seen = this._quick.get(`${userContextId} ${url}`);
    return seen ? structuredClone(seen.info) : null;
  },

  _quick: new Map(),

  async _inspect(url, userContextId) {
    const ytdlp = await tool("yt-dlp");
    const gallery = await tool("gallery-dl");
    if (!ytdlp) {
      return { error: "missing-tools" };
    }
    const cookies = await cookiesFile(url, userContextId);
    const cookieArgs = cookies ? ["--cookies", cookies] : [];
    const none = Promise.resolve({ code: 1, stdout: "" });
    try {
      const [video, images, list] = await Promise.all([
        run(ytdlp, ["-J", "--no-playlist", "--no-warnings", ...cookieArgs, url], { timeoutMs: 45000 }),
        gallery ? run(gallery, ["-g", "--range", "1-40", ...cookieArgs, url], { timeoutMs: 30000 }) : none,
        // A video in a playlist (YouTube's "list="): the list too.
        /[?&]list=/.test(url) ? run(ytdlp, ["-J", "--flat-playlist", "--yes-playlist", "--no-warnings", ...cookieArgs, url], { timeoutMs: 45000 }) : none,
      ]);
      const out = { url, videos: [], audio: [], subtitles: [], chapters: [], images: [] };
      if (video.code == 0) {
        let info = JSON.parse(video.stdout);
        // A post with several items: the first video, all pictures.
        if (info._type == "playlist" && info.entries?.length) {
          out.playlist = { count: info.entries.length, title: info.title ?? "" };
          info = info.entries.find(e => e?.formats?.length) ?? info.entries[0];
        }
        Object.assign(out, pageOf(info));
        // A video that is a plain file (…/clip.mp4): yt-dlp only gives its
        // address, so ffmpeg tells its picture. It is saved as it is.
        const direct = !out.videos.length && info.formats?.find(f => !f.vcodec && !f.height && VIDEO_EXT.test(f.url));
        const ffmpeg = direct && (await tool("ffmpeg"));
        const media = ffmpeg && (await describeMedia(ffmpeg, direct.url));
        if (media) {
          out.file = direct.url;
          out.format = direct.ext || "mp4";
          out.duration = media.duration;
          const codecs = { h264: "H.264", hevc: "HEVC", vp9: "VP9", av1: "AV1" };
          out.videos = [{ height: media.height, fps: media.fps, codec: codecs[media.codec] ?? media.codec.toUpperCase(), size: Math.round(media.bitrate * 125 * media.duration) }];
        }
        if (out.thumbnail && !out.videos.length) {
          out.images.push(out.thumbnail);
        }
      }
      if (list.code == 0) {
        const all = JSON.parse(list.stdout);
        if (all.entries?.length > 1) {
          out.playlist = { count: all.entries.length, title: all.title ?? "" };
        }
      }
      const listed = images.stdout
        .split("\n")
        .map(s => s.trim().replace(/^\|\s*/, ""))
        .filter(s => /^https?:/.test(s) && IMAGE_EXT.test(s));
      for (const image of listed) {
        if (!out.images.includes(image)) {
          out.images.push(image);
        }
      }
      if (out.thumbnail && out.videos.length && !out.images.length) {
        out.images.push(out.thumbnail);
      }
      if (!out.videos.length && !out.audio.length && !out.images.length) {
        const why = (video.stderr || "").split("\n").find(l => /ERROR/.test(l)) ?? "";
        out.error = /log in|login|sign in|cookies/i.test(why) ? "sign-in" : "nothing";
        out.detail = why.replace(/^ERROR:\s*/, "").slice(0, 200);
      }
      return out;
    } finally {
      removeQuietly(cookies);
    }
  },

  /**
   * The last choices (quality, format, subtitles, sound), kept for next
   * time, and the speed limits kept for sites (limits: {host: KB/s}).
   */
  choices: {},

  remember(choices) {
    Object.assign(this.choices, choices);
    this._save();
  },

  /** Listen to job updates: fn(job). Returns a function that stops. */
  listen(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  },

  get jobs() {
    return [...this._jobs.values()];
  },

  _update(job) {
    for (const fn of this._listeners) {
      try {
        fn(job);
      } catch (e) {}
    }
    this._save();
  },

  /* ---------- the list, kept between restarts ---------- */

  _save() {
    lazy.clearTimeout(this._saveTimer);
    this._saveTimer = lazy.setTimeout(() => {
      const jobs = this.jobs.map(({ proc, requests, ...rest }) => rest);
      IOUtils.writeJSON(STORE, { jobs, choices: this.choices }, { tmpPath: STORE + ".tmp" }).catch(e => console.error("Download Manager: save", e));
    }, 500);
  },

  async _load() {
    let jobs = [];
    try {
      const saved = await IOUtils.readJSON(STORE);
      jobs = saved.jobs ?? [];
      this.choices = saved.choices ?? {};
    } catch (e) {}
    for (const job of jobs) {
      // Downloads that were running when MYRA quit wait to be resumed.
      if (RUNNING.includes(job.state)) {
        job.state = job.browser ? "failed" : "paused";
        job.error = job.browser ? "MYRA was closed before it finished. Start it again from its page." : "";
        job.speed = 0;
      }
      this._jobs.set(job.id, job);
      this._nextId = Math.max(this._nextId, job.id + 1);
    }
  },

  /* ---------- the windows, like Internet Download Manager's ---------- */

  _windows: new Map(),

  /** Whether one of the Download Manager's windows is open. */
  _isOpen(page) {
    return this._windows.get(page)?.closed === false;
  },

  /** Opens one of the Download Manager's windows, or brings it forward. */
  _window(page, size) {
    if (this._isOpen(page)) {
      this._windows.get(page).focus();
      return;
    }
    this._windows.set(page, Services.ww.openWindow(null, `chrome://browser/content/zen-components/${page}.html`, "_blank", `chrome,dialog=no,centerscreen,${size}`, null));
  },

  /** All downloads: every download, sorted by kind. */
  openManager() {
    this._window("core-downloads", "resizable,width=1000,height=640");
  },

  /** What the Downloads window was last asked to show: {url, space, imageOn} (a page, or a picture), {id} (a download) or {} (what is in progress). */
  asked: {},

  /** The Downloads window: there is one, and everything happens in it (23 Dec 2026, 10.11 PM recording). */
  _ask(asked) {
    this.asked = asked;
    this._window("core-download-info", "width=680,height=660");
    // (A window still loading answers by itself when it is ready.)
    this._windows.get("core-download-info").answer?.();
  },

  /**
   * New download: what a page (or a link, video or image) offers.
   * player: YouTube's own description of the page's video, when it is one.
   * imageOn: the page a picture is on, when url is a picture (many have no
   * .jpg or .png in their address).
   */
  openInfo(url, userContextId = 0, player = null, imageOn = "") {
    const now = Date.now();
    for (const [old, seen] of this._quick) {
      if (now - seen.at > READ_FOR_MS) {
        this._quick.delete(old);
      }
    }
    if (player) {
      const info = fromPlayer(player);
      this._quick.set(`${userContextId} ${url}`, { at: now, info: { url, images: info.thumbnail ? [info.thumbnail] : [], ...pageOf(info) } });
      // The rest (chapters, the playlist) is read meanwhile.
      this.inspect(url, { userContextId });
    }
    this._ask({ url, space: userContextId, imageOn });
  },

  /** A download's details, in the Downloads window. */
  showProgress(id) {
    this._ask({ id });
  },

  /* ---------- starting, the queue, pause and resume ---------- */

  /**
   * Adds a download. kind: "file" (a file's address: an image, a program,
   * anything; name: its file name when known), "video", "audio" or
   * "subtitles". A video takes height (0 = the best), container ("mp4" |
   * "mkv" | "webm"), subtitle (a language built into it), from and to
   * (seconds: only that part), playlist (the whole list) and chapters (also
   * one file a chapter). Audio takes format ("mp3" | "m4a" | "original")
   * and bitrate (MP3's kbps); subtitles take languages. For videos, audio
   * and subtitles, name is the file name without its extension. folder
   * replaces the usual one. connections (0 = Settings'), limit (KB/s; -1 =
   * the one kept for the site), whenDone ("" | "reveal" | "open") and
   * later (wait in the queue until started).
   * browser: the browser itself is downloading it (see _follow).
   */
  add({
    url,
    kind = "file",
    name = "",
    title = "",
    folder = "",
    userContextId = 0,
    referrer = "",
    height = 0,
    container = "mp4",
    subtitle = "",
    from = 0,
    to = 0,
    playlist = false,
    chapters = false,
    format = "mp3",
    bitrate = 320,
    languages = [],
    thumbnail = "",
    connections = 0,
    limit = -1,
    whenDone = "",
    later = false,
    browser = false,
  }) {
    const job = {
      id: this._nextId++,
      url,
      kind,
      name,
      title: title || name || url,
      folder,
      userContextId,
      referrer,
      height,
      container,
      subtitle,
      from,
      to,
      playlist,
      chapters,
      format,
      bitrate,
      languages,
      thumbnail,
      connections,
      limit: limit < 0 ? (this.choices.limits?.[hostOf(referrer || url)] ?? 0) : limit,
      whenDone,
      later,
      browser,
      state: browser ? "downloading" : later ? "paused" : "queued",
      size: -1,
      done: 0,
      speed: 0,
      eta: -1,
      file: "",
      error: "",
      added: Date.now(),
    };
    this._jobs.set(job.id, job);
    this._update(job);
    if (!later) {
      this._pump();
      if (!this._isOpen("core-download-info")) {
        this._ask({});
      }
    }
    return job;
  },

  /** Changes a download's own settings (limit, whenDone). */
  change(id, changes) {
    const job = this._jobs.get(id);
    if (!job) {
      return;
    }
    Object.assign(job, changes);
    this._update(job);
    // yt-dlp takes its limit when it starts: it starts again from where it is.
    if ("limit" in changes && job.kind != "file" && job.state == "downloading") {
      job.again = true;
      this._stop(id, "paused");
    }
  },

  /** "Put the Mac to sleep when all are done" (until it happens). */
  sleepWhenDone: false,

  /** Starts queued downloads while fewer than "Downloads at once" run. */
  _pump() {
    const active = this.jobs.filter(j => j.state != "queued" && RUNNING.includes(j.state));
    const next = this.jobs.filter(j => j.state == "queued").slice(0, Math.max(0, pref("max-active", 3) - active.filter(j => !j.browser).length));
    for (const job of next) {
      this._run(job);
    }
    if (this.sleepWhenDone && !active.length && !next.length) {
      this.sleepWhenDone = false;
      run(["/usr/bin/pmset"], ["sleepnow"]).catch(e => console.error("Download Manager: sleep", e));
    }
  },

  async _run(job) {
    job.state = "starting";
    job.error = "";
    job.stopping = "";
    this._update(job);
    // (For the average speed and the time it took.)
    job.started = Date.now();
    job.startDone = job.done;
    try {
      job.folder ||= await this.folderFor(job);
      await IOUtils.makeDirectory(job.folder, { ignoreExisting: true });
      if (job.kind == "file") {
        await this._downloadFile(job);
      } else {
        await this._downloadMedia(job);
      }
    } catch (e) {
      if (!job.stopping) {
        job.state = "failed";
        // (The network's own errors carry a code, not words.)
        job.error = e?.result ? "Could not reach the site." : String(e?.message ?? e).slice(0, 200);
      }
    }
    if (job.stopping) {
      job.state = job.stopping;
      job.speed = 0;
      if (job.stopping == "cancelled") {
        await this._removePartial(job);
      }
    }
    if (job.again) {
      job.again = false;
      job.state = "queued";
    }
    this._update(job);
    this._pump();
  },

  /** Where a download goes: Downloads, or its folder for this kind of file (Settings > Sort into folders). */
  async folderFor(job) {
    const downloads = await lazy.Downloads.getPreferredDownloadsDirectory();
    if (!pref("sort", true)) {
      return downloads;
    }
    const category = job.kind == "audio" ? "Music" : job.kind == "file" ? categoryOf(job.name || new URL(job.url).pathname) : "Video";
    return category == "Other" ? downloads : PathUtils.join(downloads, category);
  },

  pause(id) {
    this._stop(id, "paused");
  },

  cancel(id) {
    this._stop(id, "cancelled");
  },

  _stop(id, state) {
    const job = this._jobs.get(id);
    if (!job) {
      return;
    }
    if (job.state == "queued" || (["paused", "failed"].includes(job.state) && state == "cancelled")) {
      job.state = state;
      if (state == "cancelled") {
        this._removePartial(job);
      }
      this._update(job);
      return;
    }
    if (!["starting", "downloading", "converting"].includes(job.state)) {
      return;
    }
    if (job.browser) {
      // (It can be cancelled, not paused: its page can't send the rest later.)
      const download = [...this._followed].find(([, followed]) => followed == id)?.[0];
      if (state == "cancelled" && download) {
        download.cancel().then(() => download.removePartialData()).catch(() => {});
      }
      return;
    }
    job.stopping = state;
    this._update(job);
    job.proc?.kill();
    for (const request of job.requests ?? []) {
      request.cancel(Cr.NS_BINDING_ABORTED);
    }
  },

  /** Resumes a paused, failed or cancelled download (from where it was). */
  resume(id) {
    const job = this._jobs.get(id);
    if (job && !job.browser && ["paused", "failed", "cancelled"].includes(job.state)) {
      job.later = false;
      job.stopping = "";
      if (job.state == "cancelled") {
        job.segments = null;
        job.done = 0;
      }
      job.state = "queued";
      this._update(job);
      this._pump();
    }
  },

  /** Takes downloads off the list (their files stay). */
  remove(ids) {
    for (const id of ids) {
      const job = this._jobs.get(id);
      if (job && !["starting", "downloading", "joining", "converting"].includes(job.state)) {
        if (job.state != "done") {
          this._removePartial(job);
        }
        this._jobs.delete(id);
      }
    }
    this._update({});
  },

  /* ---------- files, in several parts at once ---------- */

  _partPath(job, index) {
    return PathUtils.join(job.folder, `.${job.id}-${index}.myra-part`);
  },

  async _downloadFile(job) {
    if (!job.segments) {
      const info = await probe(job);
      let name = info.name || job.name || (/^https?:/.test(job.url) && Services.textToSubURI.unEscapeURIForUI(new URL(job.url).pathname.split("/").pop())) || "download";
      // A picture whose address and server give no .jpg or .png: from its type.
      if (info.type.startsWith("image/") && categoryOf(name) != "Pictures") {
        try {
          name += "." + Cc["@mozilla.org/mime;1"].getService(Ci.nsIMIMEService).getPrimaryExtension(info.type, "");
        } catch (e) {}
      }
      job.name = PathUtils.filename(await freeName(job.folder, name));
      job.title = job.name;
      job.size = info.total;
      job.ranges = info.ranges;
      const count = info.ranges ? Math.max(1, Math.min(connectionsOf(job), Math.floor(info.total / MIN_SPLIT))) : 1;
      const step = info.ranges ? Math.ceil(info.total / count) : 0;
      job.segments = Array.from({ length: count }, (_, i) => ({
        start: i * step,
        end: info.ranges ? Math.min(info.total, (i + 1) * step) - 1 : Infinity,
        done: 0,
      }));
    } else {
      // Resuming: trust only what is really on disk.
      for (const [i, segment] of job.segments.entries()) {
        const size = (await IOUtils.stat(this._partPath(job, i)).catch(() => null))?.size ?? 0;
        segment.done = job.ranges ? Math.min(size, segment.end - segment.start + 1) : 0;
        if (!job.ranges) {
          await removeQuietly(this._partPath(job, i));
        }
      }
    }
    job.state = "downloading";
    job.requests = new Set();
    job.done = job.segments.reduce((sum, s) => sum + s.done, 0);
    this._update(job);

    const left = s => s.end - s.start - s.done + 1;
    let lastDone = job.done;
    let lastTime = Date.now();
    const own = makeLimiter(() => job.limit);
    const tick = () => {
      const now = Date.now();
      job.speed = Math.round(((job.done - lastDone) * 1000) / Math.max(1, now - lastTime)) * 0.6 + job.speed * 0.4;
      lastDone = job.done;
      lastTime = now;
      job.eta = job.size > 0 && job.speed > 0 ? Math.round((job.size - job.done) / job.speed) : -1;
      this._update(job);
    };
    const timer = Cc["@mozilla.org/timer;1"].createInstance(Ci.nsITimer);
    timer.initWithCallback(tick, 500, Ci.nsITimer.TYPE_REPEATING_SLACK);

    let failure = null;
    await new Promise(resolve => {
      let running = 0;
      const next = () => {
        if (failure || job.stopping) {
          if (!running) {
            resolve();
          }
          return;
        }
        if (job.segments.every(s => left(s) <= 0 || (!job.ranges && s.finished))) {
          if (!running) {
            resolve();
          }
          return;
        }
        // A free connection takes the second half of the biggest part left.
        if (job.ranges && running < connectionsOf(job)) {
          const idle = job.segments.findIndex(s => !s.busy && left(s) > 0);
          if (idle >= 0) {
            start(idle);
            return;
          }
          const biggest = job.segments.filter(s => s.busy).sort((a, b) => left(b) - left(a))[0];
          if (biggest && left(biggest) > 2 * MIN_SPLIT) {
            const middle = biggest.start + biggest.done + Math.floor(left(biggest) / 2);
            job.segments.push({ start: middle, end: biggest.end, done: 0 });
            biggest.end = middle - 1;
            start(job.segments.length - 1);
            return;
          }
        }
        if (!running) {
          resolve();
        }
      };
      const start = index => {
        const segment = job.segments[index];
        segment.busy = true;
        running++;
        const from = segment.start + segment.done;
        const channel = openChannel(job, job.ranges ? `bytes=${from}-${segment.end}` : "");
        const file = new FileOutputStream(new lazy.FileUtils.File(this._partPath(job, index)), 0x02 | 0x08 | 0x10, 0o644, 0);
        const output = new BufferedOutputStream(file, 256 * 1024);
        channel.asyncOpen({
          onStartRequest(request) {
            job.requests.add(request);
            const status = request instanceof Ci.nsIHttpChannel ? request.responseStatus : 200;
            if (status >= 400 || (job.ranges && status != 206)) {
              failure ??= new Error(`The site answered ${status}.`);
              request.cancel(Cr.NS_BINDING_ABORTED);
            }
          },
          onDataAvailable(request, stream, offset, count) {
            const n = Math.min(count, left(segment));
            if (n > 0) {
              output.writeFrom(stream, n);
              segment.done += n;
              job.done += n;
            }
            if (n < count || left(segment) <= 0) {
              request.cancel(Cr.NS_BINDING_ABORTED);
              return;
            }
            const wait = Math.max(limiter.take(n), own.take(n));
            if (wait) {
              request.suspend();
              lazy.setTimeout(() => request.isPending() && request.resume(), wait);
            }
          },
          onStopRequest(request, status) {
            output.close();
            job.requests.delete(request);
            segment.busy = false;
            running--;
            if (!job.ranges && Components.isSuccessCode(status)) {
              segment.finished = true;
              job.size = job.done;
            } else if (!Components.isSuccessCode(status) && status != Cr.NS_BINDING_ABORTED) {
              failure ??= new Error("The connection was lost. Resume to go on.");
            }
            next();
          },
        });
      };
      for (let i = 0; i < Math.min(job.segments.length, connectionsOf(job)); i++) {
        if (left(job.segments[i]) > 0) {
          start(i);
        }
      }
      next();
    });
    timer.cancel();
    job.requests = null;
    job.speed = 0;
    if (job.stopping) {
      return;
    }
    if (failure) {
      throw failure;
    }
    // Join the parts, in order, into the file.
    job.state = "joining";
    this._update(job);
    const order = job.segments.map((s, i) => [s.start, i]).sort((a, b) => a[0] - b[0]);
    const target = await freeName(job.folder, job.name);
    await IOUtils.move(this._partPath(job, order[0][1]), target);
    for (const [, i] of order.slice(1)) {
      await appendFile(this._partPath(job, i), target);
      await removeQuietly(this._partPath(job, i));
    }
    job.file = target;
    job.name = PathUtils.filename(target);
    job.segments = null;
    this._finish(job);
  },

  async _finish(job) {
    job.state = "done";
    const about = await IOUtils.stat(job.file);
    // A playlist is a folder of videos.
    if (about.type == "directory") {
      const sizes = await Promise.all((await IOUtils.getChildren(job.file)).map(path => IOUtils.stat(path).then(s => s.size)));
      job.done = job.size = sizes.reduce((sum, size) => sum + size, 0);
    } else {
      job.done = job.size = about.size;
      if (!job.browser) {
        await this._addToDownloadsList(job);
      }
    }
    job.eta = -1;
    job.finished = Date.now();
    if (job.whenDone) {
      try {
        const file = new lazy.FileUtils.File(job.file);
        job.whenDone == "open" ? file.launch() : file.reveal();
      } catch (e) {}
    }
  },

  /** Half-finished pieces a cancelled download leaves behind. */
  async _removePartial(job) {
    if (!job.folder) {
      return;
    }
    try {
      for (const path of await IOUtils.getChildren(job.folder)) {
        const name = PathUtils.filename(path);
        if (name.startsWith(`.${job.id}-`) && name.endsWith(".myra-part")) {
          await IOUtils.remove(path);
        } else if (
          /\.(part|ytdl|temp)$|\.f\d+\.\w+(\.part)?$|\.part-Frag\d+/.test(name) &&
          (job.playlist || (job.mediaId && name.includes(`[${job.mediaId}]`)) || (job.name && name.startsWith(safeName(job.name) + ".")))
        ) {
          await IOUtils.remove(path);
        }
      }
    } catch (e) {}
    job.segments = null;
    job.done = 0;
  },

  /* ---------- videos and audio (yt-dlp) ---------- */

  async _downloadMedia(job) {
    const ytdlp = await tool("yt-dlp");
    if (!ytdlp) {
      throw new Error("The download tools are missing from this copy of MYRA.");
    }
    const cookies = await cookiesFile(job.url, job.userContextId);
    // The lower of the whole limit and the download's own.
    const limits = [pref("speed-limit", 0), job.limit].filter(n => n > 0);
    const limit = limits.length ? Math.min(...limits) : 0;
    // The file's name: the one given, else the title (and the playlist's order).
    const base = job.playlist ? "%(playlist_index)03d %(title).120B [%(id)s]" : job.name ? safeName(job.name).replace(/%/g, "%%") : "%(title).120B [%(id)s]";
    const args = [
      job.playlist ? "--yes-playlist" : "--no-playlist",
      "--newline",
      "--no-warnings",
      "--progress",
      // Pieces of a stream come in several at once.
      "-N",
      String(connectionsOf(job)),
      "-P",
      job.folder,
      "-o",
      `${base}.%(ext)s`,
      "--progress-template",
      "download:BA|%(progress.downloaded_bytes)s|%(progress.total_bytes,progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(info.playlist_index)s|%(info.n_entries)s",
      "--print",
      "video:BAID|%(id)s",
      "--print",
      "after_move:BAFILE|%(filepath)s",
      ...(limit ? ["-r", `${limit}K`] : []),
      ...(cookies ? ["--cookies", cookies] : []),
    ];
    if (job.from || job.to) {
      args.push("--download-sections", `*${job.from}-${job.to || "inf"}`);
    }
    if (job.kind == "subtitles") {
      args.push("--skip-download", "--no-simulate", "--write-subs", "--write-auto-subs", "--sub-langs", job.languages.join(","), "--convert-subs", "srt");
    } else if (job.kind == "audio") {
      const forms = {
        mp3: ["-x", "--audio-format", "mp3", "--audio-quality", `${job.bitrate}K`, "--embed-thumbnail"],
        m4a: ["-x", "--audio-format", "m4a"],
        original: ["-x"],
      };
      args.push("-f", job.format == "m4a" ? "ba[ext=m4a]/ba/b" : "ba/b", ...(forms[job.format] ?? forms.mp3), "--embed-metadata");
    } else {
      // Video with sound: the chosen height (or best). An MP4 takes the most
      // compatible codecs first (H.264 + AAC play everywhere), an MKV the
      // best picture, a WebM VP9 and Opus.
      const h = job.height;
      const pick = h ? `bv*[height<=${h}]+ba/b[height<=${h}]/bv*+ba/b` : "bv*+ba/b";
      const order = { mp4: "res,vcodec:h264,acodec:m4a", mkv: "res,fps", webm: "res,vcodec:vp9,acodec:opus" };
      args.push("-f", pick, "-S", order[job.container] ?? order.mp4, "--merge-output-format", order[job.container] ? job.container : "mp4");
      if (job.subtitle) {
        args.push("--write-subs", "--write-auto-subs", "--sub-langs", job.subtitle, "--embed-subs");
      }
      if (job.chapters) {
        args.push("--split-chapters", "-o", `chapter:${base} chapters/%(section_number)02d %(section_title).100B.%(ext)s`);
      }
    }
    args.push(job.url);
    const [command, ...first] = ytdlp;
    const proc = await Subprocess.call({ command, arguments: [...first, ...args], environment: environment(), stderr: "pipe" });
    job.proc = proc;
    job.state = "downloading";
    this._update(job);
    // A video comes as picture, then sound: the sizes add up.
    let before = 0;
    let lastDone = 0;
    const files = [];
    const errors = [];
    const number = s => (s && s != "NA" ? +s : -1);
    const onLine = line => {
      if (line.startsWith("BA|")) {
        const [, done, total, speed, eta, index, count] = line.split("|");
        // The next video of a playlist starts from nothing.
        if (job.playlist && number(index) > 0 && number(index) != job.index) {
          job.index = number(index);
          job.count = number(count);
          before = lastDone = 0;
        }
        if (number(done) + 1024 < lastDone) {
          before += lastDone;
        }
        lastDone = Math.max(0, number(done));
        job.done = before + lastDone;
        job.size = number(total) > 0 ? before + number(total) : -1;
        job.speed = Math.max(0, number(speed));
        job.eta = number(eta);
        this._update(job);
      } else if (line.startsWith("BAID|")) {
        job.mediaId = line.slice(5).trim();
      } else if (line.startsWith("BAFILE|")) {
        job.file = line.slice(7).trim();
        files.push(job.file);
      }
    };
    const [, stderr] = await Promise.all([readAll(proc.stdout, onLine), readAll(proc.stderr, line => /ERROR/.test(line) && errors.push(line))]);
    const { exitCode } = await proc.wait();
    job.proc = null;
    removeQuietly(cookies);
    if (job.stopping) {
      return;
    }
    if (job.kind == "subtitles") {
      const saved = await IOUtils.getChildren(job.folder);
      job.file = saved.find(path => path.endsWith(".srt") && (job.name ? PathUtils.filename(path).startsWith(safeName(job.name) + ".") : path.includes(`[${job.mediaId}]`))) ?? "";
    }
    if (exitCode != 0 || !job.file) {
      throw new Error((errors[0] || stderr.split("\n").find(Boolean) || "The download did not finish.").replace(/^ERROR:\s*/, ""));
    }
    if (job.kind == "video" && job.container == "mp4" && pref("convert", true)) {
      for (const file of files) {
        const final = await this._makePlayable(job, file);
        if (file == job.file) {
          job.file = final;
        }
      }
    }
    if (job.playlist) {
      job.file = job.folder;
    }
    job.name = PathUtils.filename(job.file);
    await this._finish(job);
  },

  /**
   * Some sites only offer VP9 or AV1 pictures (Instagram, YouTube above
   * 1080p), which QuickTime, Photos and iPhone don't play. Those are turned
   * into HEVC with the Mac's own video chip (fast), sound kept as it is.
   */
  async _makePlayable(job, file) {
    const ffmpeg = await tool("ffmpeg");
    if (!ffmpeg) {
      return file;
    }
    const media = await describeMedia(ffmpeg, file);
    if (!media || /^(h264|hevc)$/.test(media.codec)) {
      return file;
    }
    const { height, duration } = media;
    job.state = "converting";
    job.speed = 0;
    job.eta = -1;
    job.convert = 0;
    this._update(job);
    const out = file.replace(/\.[^.]+$/, "") + ".playable.mp4";
    // Quality that keeps the picture sharp (higher for bigger pictures).
    const bitrate = height >= 2000 ? "28M" : height >= 1400 ? "16M" : height >= 1000 ? "9M" : "5M";
    const [command] = ffmpeg;
    const proc = await Subprocess.call({
      command,
      arguments: ["-y", "-v", "error", "-progress", "pipe:1", "-i", file, "-c:v", "hevc_videotoolbox", "-b:v", bitrate, "-tag:v", "hvc1", "-c:a", "copy", "-c:s", "copy", "-movflags", "+faststart", out],
      environment: environment(),
      stderr: "pipe",
    });
    job.proc = proc;
    await Promise.all([
      readAll(proc.stdout, line => {
        const m = /^out_time_us=(\d+)/.exec(line);
        if (m && duration) {
          job.convert = Math.min(99, (+m[1] / 1e6 / duration) * 100);
          this._update(job);
        }
      }),
      readAll(proc.stderr),
    ]);
    const { exitCode } = await proc.wait();
    job.proc = null;
    if (exitCode == 0 && (await IOUtils.exists(out))) {
      await IOUtils.remove(file);
      const final = file.replace(/\.[^.]+$/, ".mp4");
      await IOUtils.move(out, final);
      return final;
    }
    await removeQuietly(out);
    return file;
  },

  /* ---------- the browser's own downloads ---------- */

  /** A finished file appears in the browser's downloads list. */
  async _addToDownloadsList(job) {
    try {
      const download = await lazy.Downloads.createDownload({
        source: { url: job.url },
        target: { path: job.file },
        succeeded: true,
        totalBytes: job.size,
        startTime: new Date(job.added),
      });
      download.target.exists = true;
      download.target.size = job.size;
      download.endTime = Date.now();
      const list = await lazy.Downloads.getList(lazy.Downloads.ALL);
      await list.add(download);
      // (The list is only kept until MYRA closes; history keeps it after.)
      await lazy.DownloadHistory.addDownloadToHistory(download);
      await lazy.DownloadHistory.updateMetaData(download);
    } catch (e) {
      console.error("Download Manager: downloads list", e);
    }
  },

  /**
   * A download the browser starts. Download files faster (Settings) hands it
   * to MYRA's downloader (several parts at once, pause and resume); one that
   * can't be handed over goes on in the browser and is followed, so every
   * download is in the same lists. Private windows' are left alone.
   */
  async _onBrowserDownload(download) {
    // (Finished, stopped and MYRA's own finished files are not new.)
    if (!this.enabled || download.source.isPrivate || download.succeeded || download.stopped) {
      return;
    }
    const canTakeOver = await this._canTakeOver(download);
    if (download.stopped && !download.succeeded) {
      return;
    }
    if (!canTakeOver || download.succeeded) {
      this._follow(download);
      return;
    }
    const { url, userContextId, referrerInfo } = download.source;
    // A folder you picked yourself (Ask where to save, Save as) is kept.
    const picked = PathUtils.parent(download.target.path);
    const sorts = Services.prefs.getBoolPref("browser.download.useDownloadDir", true) && picked == (await lazy.Downloads.getPreferredDownloadsDirectory());
    // Off the list first, so it isn't noted there as cancelled.
    const list = await lazy.Downloads.getList(lazy.Downloads.ALL);
    await list.remove(download);
    await download.finalize(true).catch(() => {});
    await lazy.PlacesUtils.history.removeVisitsByFilter({ url, transition: lazy.PlacesUtils.history.TRANSITIONS.DOWNLOAD }).catch(() => {});
    await removeQuietly(download.target.path);
    this.add({
      url,
      name: PathUtils.filename(download.target.path),
      folder: sorts ? "" : picked,
      userContextId: userContextId || 0,
      referrer: referrerInfo?.originalReferrer?.spec ?? "",
    });
  },

  /**
   * Whether the site gives the same file when asked again. Some pages make
   * the file themselves (SwissTransfer, Mega…) or give it only once: asked
   * again, the site answers with an error or a web page (22 Dec 2026, 4.50 PM
   * recording). The browser's download goes on until this is known.
   */
  async _canTakeOver(download) {
    const { url, userContextId, referrerInfo } = download.source;
    if (!pref("takeover", true) || !/^https?:/.test(url) || download.launchWhenSucceeded) {
      return false;
    }
    try {
      const answer = await probe({ url, userContextId: userContextId || 0, referrer: referrerInfo?.originalReferrer?.spec ?? "" });
      const isPage = answer.type == "text/html" && !/\.x?html?$/i.test(download.target.path);
      return !isPage && !(answer.total > 0 && download.totalBytes > 0 && answer.total != download.totalBytes);
    } catch (e) {
      return false;
    }
  },

  /** The browser's own downloads in MYRA's lists: Download → job id. */
  _followed: new Map(),

  /** Whether a browser's download is running in MYRA's lists. */
  follows(download) {
    return this._followed.has(download);
  },

  _follow(download) {
    const job = this.add({
      // (A data: address is the whole file.)
      url: download.source.url.slice(0, 2000),
      name: PathUtils.filename(download.target.path),
      folder: PathUtils.parent(download.target.path),
      referrer: download.source.referrerInfo?.originalReferrer?.spec ?? "",
      browser: true,
    });
    job.started = Date.now();
    job.startDone = download.currentBytes;
    this._followed.set(download, job.id);
    this._onBrowserProgress(download);
  },

  /** A followed download moved on, finished or stopped. */
  async _onBrowserProgress(download) {
    const job = this._jobs.get(this._followed.get(download));
    if (!job) {
      return;
    }
    job.done = download.currentBytes;
    job.size = download.totalBytes > 0 ? download.totalBytes : -1;
    job.speed = download.stopped ? 0 : download.speed;
    job.eta = job.size > 0 && job.speed > 0 ? Math.round((job.size - job.done) / job.speed) : -1;
    if (download.stopped) {
      this._followed.delete(download);
      if (download.succeeded) {
        job.file = download.target.path;
        await this._finish(job).catch(e => console.error("Download Manager: finish", e));
      } else {
        job.state = download.canceled ? "cancelled" : "failed";
        job.error = download.canceled ? "" : "The download stopped. Start it again from its page.";
      }
      this._pump();
    }
    this._update(job);
  },

  /* ---------- tools kept current ---------- */

  /**
   * Sites change often: yt-dlp is updated once a day, quietly. It cannot
   * change inside the app, so a newer release is put in the profile (and
   * used): its macOS build from GitHub, checked against the published sum.
   */
  async updateTools({ force = false } = {}) {
    const last = Services.prefs.getIntPref(PREFIX + "tools-updated", 0);
    const now = Math.floor(Date.now() / 1000);
    if (!force && now - last < 86400) {
      return null;
    }
    Services.prefs.setIntPref(PREFIX + "tools-updated", now);
    const target = PathUtils.join(UPDATED, "yt-dlp");
    const version = async dir => {
      const path = PathUtils.join(dir, "yt-dlp", "yt-dlp_macos");
      return (await IOUtils.exists(path)) ? (await run([path], ["--version"], { timeoutMs: 20000 })).stdout.trim() : "";
    };
    // A newer MYRA brings a newer yt-dlp than the profile's copy.
    const [bundled, updated] = [await version(BUNDLED), await version(UPDATED)];
    if (updated && bundled >= updated) {
      await IOUtils.remove(target, { recursive: true });
    }
    const installed = updated > bundled ? updated : bundled;
    const release = await (await fetch("https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest")).json();
    if (!release.tag_name || release.tag_name <= installed) {
      return false;
    }
    const base = `https://github.com/yt-dlp/yt-dlp/releases/download/${release.tag_name}/`;
    const sums = await (await fetch(base + "SHA2-256SUMS")).text();
    const want = /^(\w+)\s+yt-dlp_macos\.zip$/m.exec(sums)?.[1];
    const zip = await (await fetch(base + "yt-dlp_macos.zip")).arrayBuffer();
    const got = [...new Uint8Array(await crypto.subtle.digest("SHA-256", zip))].map(b => b.toString(16).padStart(2, "0")).join("");
    if (!want || want != got) {
      return false;
    }
    const file = PathUtils.join(PathUtils.tempDir, "myra-yt-dlp.zip");
    const fresh = PathUtils.join(UPDATED, "yt-dlp.new");
    await IOUtils.write(file, new Uint8Array(zip));
    await IOUtils.remove(fresh, { recursive: true, ignoreAbsent: true });
    await IOUtils.makeDirectory(UPDATED, { ignoreExisting: true });
    const unzipped = await run(["/usr/bin/ditto"], ["-x", "-k", file, fresh], { timeoutMs: 120000 });
    await removeQuietly(file);
    if (unzipped.code != 0) {
      return false;
    }
    await IOUtils.remove(target, { recursive: true, ignoreAbsent: true });
    await IOUtils.move(fresh, target);
    return true;
  },

  async init() {
    if (this._initialized) {
      return;
    }
    this._initialized = true;
    await this._load();
    const list = await lazy.Downloads.getList(lazy.Downloads.ALL);
    await list.addView({
      onDownloadAdded: download => this._onBrowserDownload(download).catch(e => console.error("Download Manager: browser's download", e)),
      onDownloadChanged: download => this._onBrowserProgress(download),
    });
    // A minute after start, never in the way.
    lazy.setTimeout(() => this.enabled && this.updateTools().catch(() => {}), 60000);
  },
};

/* The video button runs inside web pages (CoreDownloaderChild). */
try {
  ChromeUtils.registerWindowActor("CoreDownloader", {
    parent: { esModuleURI: "resource:///modules/zen/downloader/CoreDownloaderParent.sys.mjs" },
    child: {
      esModuleURI: "resource:///modules/zen/downloader/CoreDownloaderChild.sys.mjs",
      events: { mousemove: { capture: true }, pagehide: {} },
    },
    matches: ["http://*/*", "https://*/*"],
    allFrames: true,
    // The parent side only reads the http(s) page the tab shows (when the
    // button shows) and opens New download for it (when it is clicked).
    safeForUntrustedWebProcess: true,
  });
} catch (e) {
  // Already registered.
}
