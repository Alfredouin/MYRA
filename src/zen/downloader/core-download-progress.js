/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/*
 * A download's details (21 Dec 2026, the Classic design), like Internet
 * Download Manager's: its status, the bar with a block a connection, the
 * speed of the last 30 seconds and each connection's part; its speed limiter
 * and what happens when it is done. The Downloads window shows it inside
 * itself, and goes back to its lists when the download is over.
 */
const { CoreDownloader, formatBytes, formatTime, hostOf, percentOf, progressBar } = ChromeUtils.importESModule("resource:///modules/zen/downloader/CoreDownloader.sys.mjs");
const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");

const id = Number(new URLSearchParams(location.search).get("id"));
const job = () => CoreDownloader.jobs.find(j => j.id == id);
const RUNNING = ["queued", "starting", "downloading", "joining", "converting"];

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k == "text") {
      e.textContent = v;
    } else if (v !== false && v != null) {
      e.setAttribute(k, v === true ? "" : v);
    }
  }
  e.append(...kids.filter(k => k != null && k !== ""));
  return e;
};
const speed = n => (n > 0 ? `${formatBytes(n)}/sec` : "–");

let downloads = "";
const samples = []; // the speed, once a second
const partSpeeds = new Map(); // connection → bytes a second
let lastParts = new Map();

/** "Downloads › Video", or the folder's own path. */
function place(folder) {
  if (downloads && folder?.startsWith(downloads)) {
    return ["Downloads", ...folder.slice(downloads.length).split("/").filter(Boolean)].join(" › ");
  }
  return (folder ?? "").replace(PathUtils.homeDir, "~");
}

function status(j) {
  switch (j.state) {
    case "downloading":
      return j.count > 1 ? `Receiving data… (video ${j.index} of ${j.count})` : "Receiving data…";
    case "queued":
      return "Waiting in the queue";
    case "starting":
      return "Connecting…";
    case "joining":
      return "Putting the parts together…";
    case "converting":
      return `Making it play on every Mac app · ${Math.round(j.convert || 0)}%`;
    case "paused":
      return j.later ? "Waiting to be started" : "Paused";
    case "cancelled":
      return "Cancelled";
    case "done":
      return "Complete";
    default:
      return j.error || "Failed";
  }
}

function average(j) {
  const seconds = (Date.now() - j.started) / 1000;
  return j.started && seconds > 0 ? (j.done - (j.startDone ?? 0)) / seconds : 0;
}

/** The bar, with how far it is written on it. */
function bar(j) {
  const box = progressBar(document, j);
  const percent = j.size > 0 ? `${Math.floor(percentOf(j))}%` : formatBytes(j.done);
  box.append(h("span", { class: "pct", text: j.state == "paused" ? `${percent} · Paused` : percent }));
  return box;
}

/** Each connection: what it has, its own bar and speed. A video is one (yt-dlp's). */
function connections(j) {
  const parts = j.kind == "file" && j.segments?.length ? j.segments : [{ start: 0, end: j.size - 1, done: j.done, busy: j.state == "downloading", media: true }];
  return parts.map((s, i) => {
    const length = s.end - s.start + 1;
    const left = length > 0 ? length - s.done : 1;
    const info = s.busy ? (s.media && j.count > 1 ? `Video ${j.index} of ${j.count}` : "Receiving data…") : left <= 0 ? "Finished" : j.state == "downloading" ? "Waiting" : "–";
    const fill = h("u");
    fill.style.width = `${length > 0 ? Math.min(100, (s.done / length) * 100) : 0}%`;
    return h(
      "tr",
      { finished: left <= 0 },
      h("td", { text: String(i + 1) }),
      h("td", { text: formatBytes(s.done) }),
      h("td", {}, h("div", { class: "mini" }, fill)),
      h("td", { text: s.busy ? speed(s.media ? j.speed : partSpeeds.get(i)) : "–" }),
      h("td", { text: info })
    );
  });
}

function render() {
  const j = job();
  if (!j) {
    return;
  }
  // (A file's name is known once the site answers.)
  $(".name").textContent = j.name || j.title;
  const running = j.state == "downloading";
  const facts = [
    ["Status", status(j)],
    ["File size", j.size > 0 ? formatBytes(j.size) : "Unknown"],
    ["Downloaded", `${formatBytes(j.done)}${j.size > 0 ? ` (${percentOf(j).toFixed(2)}%)` : ""}`],
    ["Transfer rate", running ? speed(j.speed) : "–"],
    ["Time left", running && j.eta >= 0 ? formatTime(j.eta) : "–"],
    ["Resume capability", j.kind != "file" || j.ranges ? "Yes" : "No"],
    ["Average speed", running ? speed(average(j)) : "–"],
    ["Saving to", place(j.folder)],
  ];
  $("#facts").replaceChildren(...facts.map(([name, value]) => h("div", {}, h("dt", { text: name }), h("dd", { text: value, dir: "auto" }))));
  $("#facts dd").toggleAttribute("failed", j.state == "failed");
  $("#facts div:nth-child(6) dd").toggleAttribute("yes", j.kind != "file" || !!j.ranges);
  $("#bar").replaceChildren(bar(j));
  $("#conns").replaceChildren(
    h("tr", {}, h("th", { text: "N." }), h("th", { text: "Downloaded" }), h("th", { text: "Progress" }), h("th", { text: "Speed" }), h("th", { text: "Info" })),
    ...connections(j)
  );
  const paused = ["paused", "failed", "cancelled"].includes(j.state);
  $("#pause").textContent = j.later && j.state == "paused" ? "Start" : paused ? "Resume" : "Pause";
  $("#pause").disabled = !paused && !["queued", "starting", "downloading", "converting"].includes(j.state);
  // (The browser's own download can't be paused or slowed: its page makes the file.)
  $("#pause").hidden = $("[data-sheet=limit]").hidden = !!j.browser;
  $("#cancel").disabled = ["cancelled", "joining"].includes(j.state);
  drawGraph();
}

function drawGraph() {
  const top = Math.max(1, ...samples) * 1.15;
  const points = samples.map((v, i) => `${(i / 29) * 600},${64 - (v / top) * 60}`);
  $("#graph polyline").setAttribute("points", points.join(" "));
  $("#graph polygon").setAttribute("points", points.length ? `0,64 ${points.join(" ")} ${((points.length - 1) / 29) * 600},64` : "");
}

/** The speed graph and each connection's speed, once a second. */
function sample() {
  const j = job();
  if (!j) {
    return;
  }
  samples.push(j.state == "downloading" ? j.speed : 0);
  if (samples.length > 30) {
    samples.shift();
  }
  const parts = new Map((j.segments ?? []).map((s, i) => [i, s.done]));
  for (const [i, done] of parts) {
    partSpeeds.set(i, Math.max(0, done - (lastParts.get(i) ?? done)));
  }
  lastParts = parts;
  render();
}

function setUpLimiter(j) {
  const host = hostOf(j.referrer || j.url);
  const limits = () => CoreDownloader.choices.limits ?? {};
  const kb = () => Math.max(16, Math.round(Number($("#limit-kb").value)) || 1024);
  const keepForSite = () => {
    const next = { ...limits() };
    if ($("#limit-site").checked) {
      next[host] = $("#use-limit").checked ? kb() : 0;
    } else {
      delete next[host];
    }
    CoreDownloader.remember({ limits: next });
  };
  const apply = () => {
    CoreDownloader.change(id, { limit: $("#use-limit").checked ? kb() : 0 });
    $("#limit-kb").disabled = !$("#use-limit").checked;
    if ($("#limit-site").checked) {
      keepForSite();
    }
  };
  $("#use-limit").checked = j.limit > 0;
  $("#limit-kb").value = j.limit > 0 ? j.limit : 1024;
  $("#limit-kb").disabled = !(j.limit > 0);
  $("#limit-site").checked = host in limits();
  $("#limit-site + span").textContent = `Remember for ${host || "this site"}`;
  $("#limit-site").disabled = !host;
  $("#use-limit").addEventListener("change", apply);
  $("#limit-kb").addEventListener("change", apply);
  $("#limit-site").addEventListener("change", keepForSite);
  const all = Services.prefs.getIntPref("core.downloader.speed-limit", 0);
  $("#limit-all").textContent = all ? `All downloads are also limited to ${formatBytes(all * 1024)}/s in Settings.` : "";
  $("#limit-all").hidden = !all;
}

function setUpFinish(j) {
  $("#when-done").value = j.whenDone ?? "";
  $("#when-done").addEventListener("change", () => CoreDownloader.change(id, { whenDone: $("#when-done").value }));
  $("#sleep").checked = CoreDownloader.sleepWhenDone;
  $("#sleep").addEventListener("change", () => (CoreDownloader.sleepWhenDone = $("#sleep").checked));
}

function file(path, open) {
  try {
    const f = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    f.initWithPath(path);
    open ? f.launch() : f.reveal();
  } catch (e) {}
}

window.addEventListener("DOMContentLoaded", async () => {
  const j = job();
  if (!j) {
    return;
  }
  downloads = await Downloads.getPreferredDownloadsDirectory();
  const ext = (j.name || j.url).split("?")[0].split(".").pop();
  $(".thumb img").src = j.thumbnail || `moz-icon://.${/^[a-z0-9]{1,5}$/i.test(ext) ? ext : "bin"}?size=64`;
  $(".thumb").classList.toggle("icon", !j.thumbnail);
  $(".link").textContent = j.url;
  for (const tab of $$("#tabs button")) {
    tab.addEventListener("click", () => {
      for (const other of $$("#tabs button")) {
        other.setAttribute("aria-selected", String(other == tab));
      }
      for (const section of $$("section")) {
        section.hidden = section.id != tab.dataset.sheet;
      }
    });
  }
  $("#folder").addEventListener("click", () => file(job().file || job().folder, false));
  $("#pause").addEventListener("click", () => (RUNNING.includes(job().state) ? CoreDownloader.pause(id) : CoreDownloader.resume(id)));
  $("#cancel").addEventListener("click", () => CoreDownloader.cancel(id));
  setUpLimiter(j);
  setUpFinish(j);
  render();
  let timer = 0;
  const stop = CoreDownloader.listen(changed => {
    if ((changed.id == id || changed.id == null) && !timer) {
      timer = setTimeout(() => {
        timer = 0;
        render();
      }, 200);
    }
  });
  const ticks = setInterval(sample, 1000);
  addEventListener("unload", () => {
    stop();
    clearInterval(ticks);
  });
});
