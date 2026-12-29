/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/*
 * The Downloads window (21 Dec 2026, the Classic design), like Internet
 * Download Manager's. There is one, and everything happens in it (23 Dec
 * 2026, 10.11 PM recording). Its sections: New download (the page's video
 * qualities, audio, images and subtitles in tables, the Options, and where
 * it is saved), then your downloads from every site: LISTS. A download's
 * details open in its list's place; a finished one flies to Completed.
 */
const { CoreDownloader, CATEGORIES, LISTS, describe, formatBytes, hostOf, progressBar, safeName } = ChromeUtils.importESModule("resource:///modules/zen/downloader/CoreDownloader.sys.mjs");
const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
const { FileUtils } = ChromeUtils.importESModule("resource://gre/modules/FileUtils.sys.mjs");

let pageUrl = "";
let imagePage = ""; // the page a picture is on, when New download is for a picture
let space = 0;

const $ = s => document.querySelector(s);
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k == "text") {
      e.textContent = v;
    } else if (k.startsWith("on")) {
      e.addEventListener(k.slice(2), v);
    } else if (v !== false && v != null) {
      e.setAttribute(k, v === true ? "" : v);
    }
  }
  e.append(...kids.filter(k => k != null && k !== ""));
  return e;
};

const label = height => (height == 2160 ? "4K" : height == 4320 ? "8K" : `${height}p`);
const quality = height => (height >= 4320 ? "8K" : height >= 2160 ? "Ultra HD" : height >= 1440 ? "Quad HD" : height >= 1080 ? "Full HD" : height >= 720 ? "HD" : "");
const clock = seconds => {
  const s = Math.round(seconds);
  const two = n => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};
const seconds = text => {
  const parts = text.trim().split(":").map(Number);
  return parts.length <= 3 && parts.every(n => Number.isFinite(n) && n >= 0) ? parts.reduce((sum, n) => sum * 60 + n, 0) : NaN;
};
const ago = date => {
  const m = /^(\d{4})(\d\d)(\d\d)$/.exec(date ?? "");
  if (!m) {
    return "";
  }
  const days = (Date.now() - Date.UTC(m[1], m[2] - 1, m[3])) / 864e5;
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  return days >= 365 ? rtf.format(-Math.floor(days / 365), "year") : days >= 30 ? rtf.format(-Math.floor(days / 30), "month") : rtf.format(-Math.floor(days), "day");
};
const views = new Intl.NumberFormat("en", { notation: "compact" });
const lang = code => code.replace(/-orig$/, "");

// The kind of download each tab makes, and its usual folder.
const KIND = { video: "video", audio: "audio", images: "file", subtitles: "subtitles" };
const CATEGORY = { video: "Video", audio: "Music", images: "Pictures", subtitles: "Video" };

let info = null;
let section = "page"; // "page", or one of LISTS
let detail = 0; // the download whose details are shown
let tab = "video"; // This page's tab on screen
let kind = "video"; // the tab whose download Start makes (Options keeps it)
let pick = {};
let downloads = "";

/** The choices a page starts with: the last ones used, where they fit. */
function choose() {
  const last = CoreDownloader.choices;
  pick = {
    height: (info.videos.find(v => v.height <= (last.height ?? Infinity)) ?? info.videos.at(-1))?.height ?? 0,
    // A plain file keeps its own format.
    container: info.file ? info.format : last.container == "webm" && !info.webm ? "mp4" : (last.container ?? "mp4"),
    subtitle: info.subtitles.find(s => last.subtitle && lang(s.code) == last.subtitle)?.code ?? "",
    audio: Math.max(0, info.audio.findIndex(a => `${a.format}-${a.bitrate ?? ""}` == last.audio)),
    images: new Set(info.images),
    languages: new Set(info.subtitles.filter(s => last.languages?.includes(lang(s.code))).map(s => s.code)),
    from: 0,
    to: info.duration ?? 0,
    playlist: false,
    chapters: false,
    name: safeName(info.title || "Download"),
    folder: "",
    chosenFolder: false,
    connections: 0,
    limit: 0,
    whenDone: "",
    remember: true,
  };
  kind = tab = info.videos.length ? "video" : info.audio.length ? "audio" : info.images.length ? "images" : "subtitles";
  pick.folder = folderOf(CATEGORY[kind]);
}

function folderOf(category) {
  return category && Services.prefs.getBoolPref("core.downloader.sort", true) ? PathUtils.join(downloads, category) : downloads;
}

/** The file name's end for the download Start makes ("" when there are many files). */
function extension() {
  if (kind == "images" || (kind == "video" && pick.playlist)) {
    return "";
  }
  return { video: `.${pick.container}`, audio: { mp3: ".mp3", m4a: ".m4a" }[info.audio[pick.audio]?.format] ?? "", subtitles: ".srt" }[kind];
}

/** One saved file, or a folder of them. */
const many = () => kind == "images" || (kind == "video" && pick.playlist);

/* ---------- the parts every tab has ---------- */

function radioTable(heads, rows, isOn, onPick) {
  return h(
    "table",
    { class: "tbl" },
    h("tr", {}, h("th", { class: "mark" }), ...heads.map(([text, cls]) => h("th", { class: cls, text }))),
    ...rows.map((cells, i) =>
      h(
        "tr",
        {
          role: "radio",
          tabindex: "0",
          "aria-checked": String(isOn(i)),
          onclick: () => onPick(i),
          onkeydown: e => (e.key == " " || e.key == "Enter") && (e.preventDefault(), onPick(i)),
        },
        h("td", { class: "mark" }, h("span", { class: "radio" })),
        ...cells.map(([content, cls]) => h("td", { class: cls }, ...[content].flat()))
      )
    )
  );
}

function select(items, value, onChange) {
  const s = h("select", { onchange: () => onChange(s.value) }, ...items.map(([key, text]) => h("option", { value: key, text })));
  s.value = value;
  return s;
}

function check(text, on, onChange) {
  const box = h("input", { type: "checkbox", onchange: () => onChange(box.checked) });
  box.checked = on;
  return h("label", { class: "chk" }, box, h("span", { text }));
}

const row = (name, ...controls) => [h("span", { class: "dim", text: name }), h("span", { class: "ctl" }, ...controls)];

/** Category, Save as, and the "remember" box, under a tab's table. */
function saveRows() {
  const categories = [...Object.keys(CATEGORIES).map(c => [c, c]), ["", "Downloads"]];
  const shown = Object.keys(CATEGORIES).find(c => pick.folder == folderOf(c)) ?? (pick.folder == downloads ? "" : null);
  if (shown == null) {
    categories.push(["custom", PathUtils.filename(pick.folder)]);
  }
  // The home folder shows as ~, as in Finder's paths.
  const home = PathUtils.homeDir;
  const path = h("input", { class: "path", dir: "auto", spellcheck: "false" });
  path.value = (many() ? pick.folder : PathUtils.join(pick.folder, pick.name + extension())).replace(home, "~");
  path.addEventListener("change", () => {
    const text = path.value.trim().replace(/^~(?=\/|$)/, home);
    if (many()) {
      pick.folder = text || pick.folder;
    } else {
      pick.folder = PathUtils.parent(text) || pick.folder;
      pick.name = PathUtils.filename(text).replace(new RegExp(`${extension().replace(".", "\\.")}$`), "") || pick.name;
    }
    pick.chosenFolder = true;
    render();
  });
  const browse = h("button", {
    text: "…",
    title: "Choose a folder",
    onclick: () => {
      const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
      fp.init(window.browsingContext, "Save in", Ci.nsIFilePicker.modeGetFolder);
      fp.open(result => {
        if (result == Ci.nsIFilePicker.returnOK) {
          pick.folder = fp.file.path;
          pick.chosenFolder = true;
          render();
        }
      });
    },
  });
  const rows = [
    ...row(
      "Category",
      select(categories, shown ?? "custom", value => {
        if (value != "custom") {
          pick.folder = folderOf(value);
          pick.chosenFolder = true;
          render();
        }
      }),
      h("span", { class: "dim", text: "sets the folder" })
    ),
    ...row(many() ? "Save in" : "Save as", path, browse),
  ];
  const checks = [check("Remember these choices", pick.remember, on => (pick.remember = on))];
  if (kind == "video" && info.chapters.length && !pick.playlist) {
    checks.push(check(`Chapters as separate files (${info.chapters.length})`, pick.chapters, on => (pick.chapters = on)));
  }
  if (kind != "images") {
    rows.push(h("span"), h("span", { class: "ctl checks" }, ...checks));
  }
  return rows;
}

/* ---------- the tabs ---------- */

function renderVideo(body) {
  const rows = info.videos.map(v => [
    [[h("b", { text: label(v.height) }), " ", h("span", { class: "dim", text: quality(v.height) })]],
    [pick.container.toUpperCase()],
    [v.fps ? `${v.fps} fps` : ""],
    [v.codec],
    [v.size > 0 ? formatBytes(v.size) : "", "num"],
  ]);
  const table = radioTable(
    [["Quality"], ["Format"], ["Frame rate"], ["Codec"], ["Size", "num"]],
    rows,
    i => pick.height == info.videos[i].height,
    i => {
      pick.height = info.videos[i].height;
      render();
    }
  );
  const grid = h("div", { class: "grid" });
  if (!info.file) {
    const formats = [
      ["mp4", "MP4 (plays everywhere)"],
      ["mkv", "MKV (the best picture)"],
    ];
    if (info.webm) {
      formats.push(["webm", "WebM"]);
    }
    grid.append(
      ...row(
        "Container",
        select(formats, pick.container, value => {
          pick.container = value;
          render();
        })
      )
    );
  }
  if (info.subtitles.length) {
    grid.append(...row("Subtitles", select([["", "None"], ...info.subtitles.map(s => [s.code, `${s.name}, built in`])], pick.subtitle, value => (pick.subtitle = value))));
  }
  grid.append(...saveRows());
  body.append(h("div", { class: "table-box" }, table), h("hr"), grid);
}

function renderAudio(body) {
  const rows = info.audio.map(a => {
    const [format, ...rest] = a.label.split(" · ");
    return [[[h("b", { text: format }), a.format == "mp3" ? h("span", { class: "dim", text: " with cover" }) : ""]], [rest.join(" · ")], [a.size > 0 ? formatBytes(a.size) : "", "num"]];
  });
  const table = radioTable(
    [["Format"], ["Quality"], ["Size", "num"]],
    rows,
    i => pick.audio == i,
    i => {
      pick.audio = i;
      render();
    }
  );
  body.append(h("div", { class: "table-box" }, table), h("hr"), h("div", { class: "grid" }, ...saveRows()));
}

function renderImages(body) {
  const all = pick.images.size == info.images.length;
  const top = h(
    "div",
    { class: "images-top" },
    h("span", { text: `${pick.images.size} of ${info.images.length} selected` }),
    h("button", {
      text: all ? "Select none" : "Select all",
      onclick: () => {
        pick.images = new Set(all ? [] : info.images);
        render();
      },
    })
  );
  const grid = h(
    "div",
    { class: "images" },
    ...info.images.slice(0, 40).map(url =>
      h(
        "button",
        {
          class: "image",
          "aria-pressed": String(pick.images.has(url)),
          onclick: () => {
            pick.images.has(url) ? pick.images.delete(url) : pick.images.add(url);
            render();
          },
        },
        h("img", { src: url, alt: "" })
      )
    )
  );
  body.append(h("div", { class: "table-box" }, top, grid), h("hr"), h("div", { class: "grid" }, ...saveRows()));
}

function renderSubtitles(body) {
  const table = h(
    "table",
    { class: "tbl" },
    h("tr", {}, h("th", { class: "mark" }), h("th", { text: "Language" }), h("th", { text: "Made by" }), h("th", { text: "Format" })),
    ...info.subtitles.map(s => {
      const toggle = () => {
        pick.languages.has(s.code) ? pick.languages.delete(s.code) : pick.languages.add(s.code);
        render();
      };
      return h(
        "tr",
        {
          role: "checkbox",
          tabindex: "0",
          "aria-checked": String(pick.languages.has(s.code)),
          onclick: toggle,
          onkeydown: e => (e.key == " " || e.key == "Enter") && (e.preventDefault(), toggle()),
        },
        h("td", { class: "mark" }, h("span", { class: "box" })),
        h("td", { text: s.name.replace(/ \(automatic\)$/, "") }),
        h("td", { class: "dim", text: s.code.endsWith("-orig") ? "Automatic captions" : "The video's maker" }),
        h("td", { text: "SRT" })
      );
    })
  );
  body.append(h("div", { class: "table-box" }, table), h("hr"), h("div", { class: "grid" }, ...saveRows()));
}

function renderOptions(body) {
  const grid = h("div", { class: "grid" });
  if (info.duration && !info.file && (kind == "video" || kind == "audio")) {
    const time = (value, onChange) => {
      const input = h("input", { class: "time" });
      input.value = clock(value);
      input.addEventListener("change", () => {
        const n = seconds(input.value);
        Number.isFinite(n) && n <= info.duration ? onChange(n) : (input.value = clock(value));
      });
      return input;
    };
    grid.append(
      ...row(
        "Only a part",
        time(pick.from, n => (pick.from = Math.min(n, pick.to))),
        h("span", { text: "to" }),
        time(pick.to, n => (pick.to = Math.max(n, pick.from))),
        h("span", { class: "dim", text: `of ${clock(info.duration)}` })
      )
    );
  }
  if (info.playlist && kind == "video") {
    const radio = (text, on, value) => {
      const input = h("input", { type: "radio", name: "playlist", onchange: () => ((pick.playlist = value), render()) });
      input.checked = on;
      return h("label", { class: "chk" }, input, h("span", { text }));
    };
    grid.append(...row("Playlist", radio("This video", !pick.playlist, false), radio(`All ${info.playlist.count} videos`, pick.playlist, true)));
  }
  const usual = Services.prefs.getIntPref("core.downloader.connections", 8);
  grid.append(
    ...row(
      "Connections",
      select([["0", `${usual} (Settings)`], ...[1, 2, 4, 8, 16, 32].filter(n => n != usual).map(n => [String(n), String(n)])], String(pick.connections), value => (pick.connections = +value)),
      h("span", { class: "dim", text: "more = faster" })
    ),
    ...row(
      "Speed limit",
      select(
        [
          ["0", "No limit"],
          ...[128, 256, 512, 1024, 2048, 5120, 10240].map(k => [String(k), `${formatBytes(k * 1024)}/s`]),
        ],
        String(pick.limit),
        value => (pick.limit = +value)
      )
    ),
    ...row(
      "When done",
      select(
        [
          ["", "Nothing"],
          ["reveal", "Show in Finder"],
          ["open", "Open the file"],
        ],
        pick.whenDone,
        value => (pick.whenDone = value)
      )
    )
  );
  body.append(grid);
}

/* ---------- your downloads, from every site ---------- */

const jobsOf = key => CoreDownloader.jobs.filter(LISTS[key][1]).reverse();

const EMPTY = {
  downloading: "Nothing is downloading.",
  later: "Nothing saved for later. Save for later keeps a download here until you start it.",
  stopped: "Nothing failed or was cancelled.",
  finished: "Nothing completed yet.",
};

function open(job, reveal) {
  try {
    const file = new FileUtils.File(job.file);
    reveal ? file.reveal() : file.launch();
  } catch (e) {}
}

/** One download: its name and site, its bar while it isn't finished, and what can be done with it. */
function jobRow(job) {
  const button = (text, title, onclick) => h("button", { text, title, onclick });
  const running = ["queued", "starting", "downloading", "joining", "converting"].includes(job.state);
  const acts = [];
  if (job.state == "done") {
    acts.push(button("Open", "", () => open(job)), button("Show in Finder", "", () => open(job, true)));
  } else {
    if (running && !job.browser) {
      acts.push(button("Pause", "", () => CoreDownloader.pause(job.id)));
    } else if (!running && !job.browser) {
      acts.push(button(job.later ? "Start" : "Resume", "", () => CoreDownloader.resume(job.id)));
    }
    if (job.state != "cancelled") {
      acts.push(button("Details", "Speed, connections and options", () => go(section, job.id)));
    }
  }
  acts.push(running ? button("✕", "Cancel this download", () => CoreDownloader.cancel(job.id)) : button("✕", "Take off the list (a finished file stays)", () => CoreDownloader.remove([job.id])));
  const ext = (job.name || "").split(".").pop();
  return h(
    "div",
    { class: "job", state: job.state, "data-id": job.id },
    h("img", { src: `moz-icon://.${/^[a-z0-9]{1,5}$/i.test(ext) ? ext : "bin"}?size=32`, alt: "" }),
    h("div", { class: "job-text" }, h("b", { dir: "auto" }), h("div", { class: "job-bar" }), h("div", { class: "job-state" })),
    h("div", { class: "acts" }, ...acts)
  );
}

/** The parts of a download's row that move. */
function refreshRow(row, job) {
  row.querySelector("b").textContent = job.name || job.title;
  row.querySelector(".job-bar").replaceChildren(...(job.state == "done" ? [] : [progressBar(document, job)]));
  row.querySelector(".job-state").textContent = [job.state == "done" ? formatBytes(job.size) : describe(job), hostOf(job.referrer || job.url)].filter(Boolean).join(" · ");
}

function renderJobs(body) {
  const jobs = jobsOf(section);
  body.append(
    jobs.length ? h("div", { class: "table-box jobs" }, ...jobs.map(jobRow)) : h("div", { class: "message" }, h("span", { class: "dim", text: EMPTY[section] }))
  );
  if (section == "later" && jobs.length) {
    body.append(h("div", { class: "btns" }, h("span", { class: "sp" }), h("button", { text: `Start all (${jobs.length})`, onclick: () => jobs.forEach(j => CoreDownloader.resume(j.id)) })));
  }
  refreshJobs();
}

function refreshJobs() {
  for (const job of jobsOf(section)) {
    refreshRow($(`.job[data-id="${job.id}"]`), job);
  }
}

/** A download's details, in its list's place. */
function renderDetail(body) {
  const frame = h("iframe", { class: "detail", src: `chrome://browser/content/zen-components/core-download-progress.html?id=${detail}` });
  body.append(h("div", {}, h("button", { text: `‹ ${LISTS[section][0]}`, onclick: () => go(section) })), frame);
}

/** Takes the finished (or stopped) downloads on screen off the list; their files stay. */
async function clearHistory() {
  const ids = jobsOf(section).map(j => j.id);
  const rows = [...document.querySelectorAll(".job")].slice(0, 12);
  rows.forEach((row, i) => animate(row, [{}, { opacity: 0, translate: "40px 0" }], { duration: 180, delay: i * 25, fill: "forwards" }));
  await wait(180 + rows.length * 25);
  CoreDownloader.remove(ids);
}

/* ---------- movement ---------- */

/**
 * Animates e, unless the Mac is set to reduce motion. What comes after waits
 * for a timer, not for the animation's end: animations stand still while the
 * window is behind others.
 */
const animate = (e, frames, options) => matchMedia("(prefers-reduced-motion: reduce)").matches || e.animate(frames, { easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", ...options });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** What just came on screen slides in from the side its tab is on. */
const slideIn = (e, side) => animate(e, [{ opacity: 0, translate: `${side * 36}px 0` }, {}], { duration: 220 });

/** Goes to a section, or to a download's details in it. */
function go(next, id = 0) {
  if (next == section && id == detail) {
    return;
  }
  const order = ["page", ...Object.keys(LISTS)];
  const side = Math.sign(order.indexOf(next) - order.indexOf(section)) || (id ? 1 : -1);
  section = next;
  detail = id;
  render();
  // The sheet itself stays: fading in, it let the lighter window flash through.
  for (const part of $("main").children) {
    slideIn(part, side);
  }
}

/** A finished download flies from its row (or its details) to the Completed tab. */
async function fly(job, from) {
  const tab = $("#sections [data-key=finished]");
  if (from) {
    const to = tab.getBoundingClientRect();
    const ghost = jobRow(job);
    ghost.classList.add("flying");
    Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px` });
    refreshRow(ghost, job);
    ghost.querySelector(".job-bar").replaceChildren(progressBar(document, job));
    document.body.append(ghost);
    const x = to.left + to.width / 2 - (from.left + from.width / 2);
    const y = to.top + to.height / 2 - (from.top + ghost.offsetHeight / 2);
    animate(ghost, [{}, { scale: 0.97, offset: 0.2 }, { translate: `${x * 0.35}px ${y * 0.55}px`, scale: 0.4, offset: 0.6 }, { translate: `${x}px ${y}px`, scale: 0.08, opacity: 0.4 }], { duration: 800, easing: "ease-in-out" });
    await wait(790);
    ghost.remove();
  }
  animate(tab, [{}, { scale: 1.12, background: "#2fb36b", color: "#fff" }, {}], { duration: 450 });
}

/** What the window shows of the lists: a row is only built again when this changes, so its buttons stay under the pointer. */
const shape = () => JSON.stringify([Object.keys(LISTS).map(key => jobsOf(key).length), section != "page" && jobsOf(section).map(j => [j.id, j.state])]);

/* ---------- the window ---------- */

function renderHead() {
  $("#title").textContent = info?.title || "This page";
  $("#sub").textContent = info ? [info.uploader, info.site, info.views >= 0 && `${views.format(info.views)} views`, ago(info.date)].filter(Boolean).join(" · ") : "";
  $("#link").textContent = pageUrl.slice(0, 2000); // (a data: picture is its whole file)
  $("#thumb").hidden = !info?.thumbnail;
  if (info?.thumbnail) {
    $("#thumb img").src = info.thumbnail;
  }
  $("#thumb .dur").hidden = !info?.duration;
  $("#thumb .dur").textContent = info?.duration ? clock(info.duration) : "";
  const badges = [info?.playlist && `Playlist · ${info.playlist.count} videos`, info?.chapters?.length && `${info.chapters.length} chapters`].filter(Boolean);
  $("#sub").append(...badges.map(text => h("span", { class: "badge", text })));
}

/** New download, then your downloads with how many each list holds, and the blue pill that slides to the open one. */
function renderSections() {
  const bar = $("#sections");
  if (!bar.childElementCount) {
    const button = (key, text) => h("button", { "data-key": key, onclick: () => go(key) }, h("span", { text }), h("small"));
    bar.append(h("i", { class: "pill" }), button("page", "New download"), h("span", { class: "sp" }), ...Object.entries(LISTS).map(([key, [name]]) => button(key, name)));
  }
  for (const button of bar.querySelectorAll("button")) {
    const { key } = button.dataset;
    button.setAttribute("aria-pressed", String(key == section));
    button.querySelector("small").textContent = (key != "page" && jobsOf(key).length) || "";
  }
  const open = bar.querySelector("[aria-pressed=true]");
  Object.assign(bar.querySelector(".pill").style, { left: `${open.offsetLeft}px`, width: `${open.offsetWidth}px` });
}

function renderTabs() {
  const offered = [
    ["video", "Video", info.videos.length],
    ["audio", "Audio", info.audio.length],
    ["images", `Images (${info.images.length})`, info.images.length],
    ["subtitles", `Subtitles (${info.subtitles.length})`, info.subtitles.length],
    ["options", "Options", 1],
  ].filter(([, , count]) => count);
  $("#tabs").replaceChildren(
    ...offered.map(([key, text]) =>
      h("button", {
        role: "tab",
        "aria-selected": String(key == tab),
        text,
        onclick: () => {
          const side = Math.sign(offered.findIndex(([k]) => k == key) - offered.findIndex(([k]) => k == tab));
          tab = key;
          if (KIND[key] && key != kind) {
            kind = key;
            if (!pick.chosenFolder) {
              pick.folder = folderOf(CATEGORY[kind]);
            }
          }
          render();
          slideIn($("#body"), side);
        },
      })
    )
  );
}

let shown = ""; // shape() of what is on screen

function render() {
  const body = $("#body");
  body.replaceChildren();
  const ready = info && !info.error;
  const page = section == "page";
  shown = shape();
  document.body.classList.toggle("lists", !page);
  $("#start").disabled = $("#later").disabled = !ready;
  $("#start").hidden = $("#later").hidden = !page;
  $("#all").hidden = page;
  $("#clear").hidden = !!detail || !["stopped", "finished"].includes(section) || !jobsOf(section).length;
  $("#cancel").textContent = page ? "Cancel" : "Close";
  renderSections();
  if (!page) {
    detail ? renderDetail(body) : renderJobs(body);
    return;
  }
  renderHead();
  $("#tabs").hidden = !ready;
  if (!info) {
    body.append(h("div", { class: "message" }, h("span", { class: "spinner" }), h("span", { text: "Looking at this page for videos, audio, images and subtitles…" })));
    return;
  }
  if (info.error) {
    const messages = {
      "missing-tools": "The download tools are missing from this copy of MYRA.",
      "sign-in": "This needs you to be signed in to the site in this space. Sign in, then try again.",
      nothing: "Nothing to download was found on this page.",
    };
    body.append(h("div", { class: "message" }, h("span", { text: messages[info.error] ?? messages.nothing })));
    if (info.detail) {
      body.append(h("div", { class: "message dim", text: info.detail }));
    }
    return;
  }
  renderTabs();
  ({ video: renderVideo, audio: renderAudio, images: renderImages, subtitles: renderSubtitles, options: renderOptions })[tab](body);
  renderFooter();
}

function renderFooter() {
  try {
    let folder = new FileUtils.File(pick.folder);
    while (!folder.exists()) {
      folder = folder.parent;
    }
    $("#free").textContent = `Free on disk: ${formatBytes(folder.diskSpaceAvailable)}`;
  } catch (e) {
    $("#free").textContent = "";
  }
  const size = kind == "video" && !pick.playlist ? info.videos.find(v => v.height == pick.height)?.size : kind == "audio" ? info.audio[pick.audio]?.size : 0;
  const count = kind == "images" ? pick.images.size : kind == "subtitles" ? pick.languages.size : 1;
  const plural = (n, word) => `${n} ${word}${n == 1 ? "" : "s"}`;
  $("#start").textContent =
    kind == "images"
      ? `Start download · ${plural(count, "image")}`
      : kind == "subtitles"
        ? `Start download · ${plural(count, "subtitle")}`
        : kind == "video" && pick.playlist
          ? `Start download · ${info.playlist.count} videos`
          : size > 0
            ? `Start download · ${formatBytes(size)}`
            : "Start download";
  $("#start").disabled = $("#later").disabled = !count;
}

/** Hands the download to CoreDownloader (later: it waits in the queue), and shows it in its list. */
function start(later) {
  const named = pick.name.trim() && pick.name.trim() != safeName(info.title || "Download") ? pick.name.trim() : "";
  const common = {
    url: pageUrl,
    userContextId: space,
    title: info.title,
    referrer: imagePage || pageUrl,
    folder: pick.folder,
    name: named,
    thumbnail: info.thumbnail ?? "",
    connections: pick.connections,
    limit: pick.limit,
    whenDone: pick.whenDone,
    later,
  };
  const part = pick.from > 0 || pick.to < (info.duration ?? 0);
  const choices = {};
  if (kind == "video" && info.file) {
    CoreDownloader.add({ ...common, url: info.file, kind: "file", name: pick.name + extension() });
  } else if (kind == "video") {
    CoreDownloader.add({
      ...common,
      kind: "video",
      folder: pick.playlist ? PathUtils.join(pick.folder, safeName(info.playlist.title)) : pick.folder,
      name: pick.playlist ? "" : named,
      height: pick.height,
      container: pick.container,
      subtitle: pick.subtitle,
      from: part ? pick.from : 0,
      to: part ? pick.to : 0,
      playlist: pick.playlist,
      chapters: pick.chapters && !pick.playlist,
    });
    Object.assign(choices, { height: pick.height, container: pick.container, subtitle: lang(pick.subtitle) });
  } else if (kind == "audio") {
    const a = info.audio[pick.audio];
    CoreDownloader.add({ ...common, kind: "audio", format: a.format, bitrate: a.bitrate ?? 320, from: part ? pick.from : 0, to: part ? pick.to : 0 });
    choices.audio = `${a.format}-${a.bitrate ?? ""}`;
  } else if (kind == "images") {
    for (const url of pick.images) {
      CoreDownloader.add({ ...common, url, kind: "file", title: imagePage && info.title, name: "", thumbnail: "" });
    }
  } else {
    CoreDownloader.add({ ...common, kind: "subtitles", languages: [...pick.languages] });
    choices.languages = [...pick.languages].map(lang);
  }
  if (pick.remember && Object.keys(choices).length) {
    CoreDownloader.remember(choices);
  }
  go(later ? "later" : "downloading");
}

/** Reads what a page offers, and shows it. */
async function load(url, userContextId, imageOn) {
  pageUrl = url;
  imagePage = imageOn;
  space = userContextId;
  info = null;
  render();
  const isNamed = /^https?:.*\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(url);
  if (imageOn || isNamed) {
    // A picture: offered as it is.
    info = { title: isNamed ? Services.textToSubURI.unEscapeURIForUI(url.split("/").pop().split("?")[0]) : "Image", site: hostOf(imageOn || url), videos: [], audio: [], subtitles: [], chapters: [], images: [url] };
  } else if (!/^https?:/.test(url)) {
    info = { title: "This page", error: "nothing" };
  } else {
    // YouTube: shown at once from its player, then the rest (chapters,
    // the playlist) joins when inspect() has it.
    const quick = CoreDownloader.quickLook(url, space);
    if (quick) {
      info = quick;
      choose();
      render();
    }
    const full = await CoreDownloader.inspect(url, { userContextId });
    // (Another page was asked for meanwhile.)
    if (url != pageUrl || userContextId != space) {
      return;
    }
    if (quick) {
      if (!full.error) {
        Object.assign(info, { chapters: full.chapters, playlist: full.playlist });
        section == "page" && render();
      }
      return;
    }
    info = full;
  }
  if (!info.error) {
    choose();
  } else if (info.error == "nothing" && section == "page" && jobsOf("downloading").length) {
    // Opened on a page that only gives files: what is downloading.
    section = "downloading";
  }
  section == "page" || !detail ? render() : renderSections();
}

/** Shows what CoreDownloader asked for: a page, a download, or what is in progress. */
function answer() {
  const { url, space: userContextId, imageOn, id } = CoreDownloader.asked;
  if (url != null) {
    go("page");
    // (The page already on screen keeps your choices.)
    if (url != pageUrl || userContextId != space || !info || info.error) {
      load(url, userContextId, imageOn);
    }
    return;
  }
  const job = CoreDownloader.jobs.find(j => j.id == id);
  const list = Object.keys(LISTS).find(key => job && LISTS[key][1](job)) ?? "downloading";
  go(list, job && !["done", "cancelled"].includes(job.state) ? id : 0);
}

let done = new Set(); // the downloads already finished

/** The downloads changed: moves what is on screen along. */
function refresh() {
  const finished = jobsOf("finished").filter(j => !done.has(j.id));
  done = new Set(jobsOf("finished").map(j => j.id));
  const box = e => e?.getBoundingClientRect();
  // Where each finished download, and every other row, is before the list changes.
  const from = new Map(finished.map(j => [j, box(detail == j.id ? $("#body") : $(`.job[data-id="${j.id}"]`))]));
  const tops = new Map([...document.querySelectorAll(".jobs .job")].map(row => [row.dataset.id, box(row).top]));
  const open = detail && CoreDownloader.jobs.find(j => j.id == detail);
  if (detail && (!open || open.stopping == "cancelled" || ["done", "cancelled"].includes(open.state))) {
    detail = 0;
    section = "downloading";
    render();
  } else if (detail || (section == "page" && shape() != shown)) {
    shown = shape();
    renderSections();
  } else if (shape() != shown) {
    render();
    for (const row of document.querySelectorAll(".jobs .job")) {
      const moved = tops.get(row.dataset.id) - box(row).top;
      moved && animate(row, [{ translate: `0 ${moved}px` }, {}], { duration: 260 });
    }
  } else if (section != "page") {
    refreshJobs();
  }
  for (const [job, rect] of from) {
    fly(job, rect);
  }
}

function onKey(e) {
  if (e.key == "Escape") {
    detail ? go(section) : window.close();
  } else if (e.key == "Enter" && section == "page" && !$("#start").disabled && !e.target.matches("input, select, button, tr")) {
    start(false);
  }
}

const ready = async () => {
  $("#cancel").addEventListener("click", () => window.close());
  $("#start").addEventListener("click", () => start(false));
  $("#later").addEventListener("click", () => start(true));
  $("#clear").addEventListener("click", clearHistory);
  $("#all").addEventListener("click", () => CoreDownloader.openManager());
  addEventListener("keydown", onKey);
  downloads = await Downloads.getPreferredDownloadsDirectory();
  done = new Set(jobsOf("finished").map(j => j.id));
  let timer = 0;
  const stop = CoreDownloader.listen(() => {
    timer ||= setTimeout(() => {
      timer = 0;
      refresh();
    }, 250);
  });
  addEventListener("unload", stop);
  window.answer = answer;
  answer();
};
// (Once: a download's details, a page inside this one, would call it again.)
window.addEventListener("DOMContentLoaded", ready, { once: true });
