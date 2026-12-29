/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/*
 * Download Manager window (21 Dec 2026, the Classic design), like Internet
 * Download Manager's main window: a toolbar, the categories on the left and
 * every download in a table. Double-click opens a file, or the download's
 * details in the Downloads window.
 */
const { CoreDownloader, CATEGORIES, LISTS, categoryOf, describe, formatBytes, formatTime, percentOf, progressBar } = ChromeUtils.importESModule(
  "resource:///modules/zen/downloader/CoreDownloader.sys.mjs"
);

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

const RUNNING = ["queued", "starting", "downloading", "joining", "converting"];
const ICONS = { Video: "▶", Music: "♪", Pictures: "▣", Documents: "▤", Programs: "⧉", Compressed: "▦" };
const SHOWS = [
  ["All downloads", () => true],
  ...Object.values(LISTS),
  ...Object.keys(CATEGORIES).map(c => [c, j => kindOf(j) == c]),
];
let show = "All downloads";
let selected = new Set();
let lastClicked = null;

function kindOf(job) {
  return job.kind == "audio" ? "Music" : job.kind == "file" ? categoryOf(job.name || job.url) : "Video";
}

function reveal(job, open = false) {
  try {
    const f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    f.initWithPath(job.file);
    open ? f.launch() : f.reveal();
  } catch (e) {}
}

function visible() {
  const filter = SHOWS.find(([name]) => name == show)[1];
  const q = $("#search").value.trim().toLowerCase();
  return CoreDownloader.jobs.filter(j => filter(j) && (!q || `${j.name} ${j.title} ${j.url}`.toLowerCase().includes(q))).reverse();
}

function renderTree() {
  const jobs = CoreDownloader.jobs;
  const item = (name, cls) =>
    h(
      "button",
      { class: `node ${cls}`, "aria-pressed": String(show == name), onclick: () => ((show = name), render()) },
      h("span", { text: `${ICONS[name] ?? ""} ${name}`.trim() }),
      h("small", { text: String(jobs.filter(SHOWS.find(([n]) => n == name)[1]).length) })
    );
  $("#tree").replaceChildren(
    item("All downloads", "top"),
    ...Object.values(LISTS).map(([name]) => item(name, "top")),
    h("span", { class: "tree-head dim", text: "By kind" }),
    ...Object.keys(CATEGORIES).map(c => item(c, "child"))
  );
}

/** A download's Status cell: its bar while it runs, else its state in words. */
function statusCell(job) {
  if (["downloading", "starting", "joining", "converting"].includes(job.state)) {
    return h("td", {}, progressBar(document, job));
  }
  const text = job.state == "done" ? "Complete" : job.state == "paused" && job.done && job.size > 0 ? `Paused ${Math.floor(percentOf(job))}%` : describe(job);
  return h("td", { class: "state", text, title: job.error || "" });
}

function row(job) {
  const done = job.state == "done";
  const running = job.state == "downloading";
  return h(
    "tr",
    {
      "aria-selected": String(selected.has(job.id)),
      state: job.state,
      title: job.url,
      onclick: e => pick(job.id, e),
      ondblclick: () => (done ? reveal(job, true) : CoreDownloader.showProgress(job.id)),
    },
    h("td", { class: "name" }, h("img", { src: `moz-icon://.${(job.name || "").split(".").pop() || "bin"}?size=16`, alt: "" }), h("span", { text: job.name || job.title, dir: "auto" })),
    h("td", { class: "num", text: formatBytes(job.size) }),
    statusCell(job),
    h("td", { text: running && job.eta >= 0 ? formatTime(job.eta) : "" }),
    h("td", { text: running && job.speed > 0 ? `${formatBytes(job.speed)}/s` : "" }),
    h("td", { class: "dim", text: new Date(job.added).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) })
  );
}

function render() {
  renderTree();
  const jobs = visible();
  selected = new Set([...selected].filter(id => jobs.some(j => j.id == id)));
  $("#rows").replaceChildren(...jobs.map(row));
  $("#empty").hidden = !!jobs.length;
  const picked = jobs.filter(j => selected.has(j.id));
  $("#resume").disabled = !picked.some(j => !j.browser && ["paused", "failed", "cancelled"].includes(j.state));
  $("#pause").disabled = !picked.some(j => !j.browser && RUNNING.includes(j.state));
  $("#remove").disabled = !picked.some(j => !RUNNING.includes(j.state));
  const all = CoreDownloader.jobs;
  const downloading = all.filter(j => j.state == "downloading");
  const waiting = all.filter(j => j.state == "queued" || (j.later && j.state == "paused"));
  $("#queue").disabled = !all.some(j => j.state == "paused");
  $("#count").textContent = `${downloading.length} downloading · ${waiting.length} queued`;
  const limit = Services.prefs.getIntPref("core.downloader.speed-limit", 0);
  const total = downloading.reduce((sum, j) => sum + j.speed, 0);
  $("#total").textContent = `Total ${formatBytes(total)}/s · Limit ${limit ? `${formatBytes(limit * 1024)}/s` : "off"}`;
}

function pick(id, event) {
  const ids = visible().map(j => j.id);
  if (event.shiftKey && lastClicked != null) {
    const [a, b] = [ids.indexOf(lastClicked), ids.indexOf(id)].sort((x, y) => x - y);
    ids.slice(a, b + 1).forEach(i => selected.add(i));
  } else if (event.metaKey) {
    selected.has(id) ? selected.delete(id) : selected.add(id);
    lastClicked = id;
  } else {
    selected = new Set([id]);
    lastClicked = id;
  }
  render();
}

/** Speed limit: the whole limit (Settings' own), and a way to Settings. */
function renderLimits() {
  const now = Services.prefs.getIntPref("core.downloader.speed-limit", 0);
  const choice = (kb, text) =>
    h("button", {
      role: "menuitemradio",
      "aria-checked": String(now == kb),
      text,
      onclick: () => {
        Services.prefs.setIntPref("core.downloader.speed-limit", kb);
        $("#limits").hidePopover();
        render();
      },
    });
  $("#limits").replaceChildren(
    choice(0, "No limit"),
    ...[256, 512, 1024, 2048, 5120].map(kb => choice(kb, `${formatBytes(kb * 1024)}/s`)),
    h("hr"),
    h("button", {
      text: "Download settings…",
      onclick: () => {
        $("#limits").hidePopover();
        const win = Services.wm.getMostRecentWindow("navigator:browser");
        win?.focus();
        win?.gZenUIManager.openCoreSettingsPane("plugins", "downloader");
      },
    })
  );
  const box = $("#limit").getBoundingClientRect();
  $("#limits").style.left = `${box.left}px`;
  $("#limits").style.top = `${box.bottom + 4}px`;
}

const picked = () => CoreDownloader.jobs.filter(j => selected.has(j.id));

window.addEventListener("DOMContentLoaded", async () => {
  render();
  let timer = 0;
  const stop = CoreDownloader.listen(() => {
    timer ||= setTimeout(() => {
      timer = 0;
      render();
    }, 250);
  });
  addEventListener("unload", stop);

  $("#add").addEventListener("click", () => {
    const answer = { value: "" };
    if (!Services.prompt.prompt(window, "Add URL", "The address to download:", answer, null, {}) || !answer.value.trim()) {
      return;
    }
    let url;
    try {
      url = new URL(answer.value.trim());
    } catch (e) {
      return;
    }
    // A file's address downloads at once; a page (a video on YouTube…)
    // opens New download with what it offers.
    if (/\.[a-z0-9]{2,5}$/i.test(url.pathname)) {
      CoreDownloader.add({ url: url.href });
    } else {
      CoreDownloader.openInfo(url.href);
    }
  });
  $("#resume").addEventListener("click", () => picked().forEach(j => CoreDownloader.resume(j.id)));
  $("#pause").addEventListener("click", () => picked().forEach(j => CoreDownloader.pause(j.id)));
  $("#remove").addEventListener("click", () => CoreDownloader.remove([...selected]));
  $("#queue").addEventListener("click", () => CoreDownloader.jobs.forEach(j => j.state == "paused" && CoreDownloader.resume(j.id)));
  $("#limits").addEventListener("beforetoggle", e => e.newState == "open" && renderLimits());
  $("#search").addEventListener("input", render);
  addEventListener("keydown", e => {
    if ((e.key == "Backspace" || e.key == "Delete") && e.target == $("#rows")) {
      CoreDownloader.remove([...selected]);
    } else if (e.key == "a" && e.metaKey && e.target == $("#rows")) {
      e.preventDefault();
      selected = new Set(visible().map(j => j.id));
      render();
    }
  });

  const tools = await CoreDownloader.tools();
  $("#tools").textContent = tools.ytdlp ? `yt-dlp ${tools.ytdlp}` : "Download tools missing";
});
