// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * The window's side of the lock screen: mail, timer and the video mirror.
 * Each part is started by gZenUIManager, which is `this` in it.
 */

import { BRAND_NAME } from "chrome://browser/content/zen-components/CoreBrand.sys.mjs";

/**
 * "Hide scroll bars" setting: one style sheet, applied to every page and to
 * The browser itself, that removes scroll bars while keeping scrolling.
 */
/**
 * the sidebar screen, a small dark scene (or a clock over it)
 * next to the pinned tiles (Settings > Appearance > Sidebar screen). The
 * tiles' box makes room for it (CSS); each space holds its own screen in
 * that room, so the screen slides with its space when you switch.
 */
export function initCoreScreen() {
  const tabs = document.getElementById("tabbrowser-tabs");
  if (!tabs) {
    return;
  }
  // Incognito windows have no sidebar screen (and so no Mail checks or
  // video in it either): just the tabs.
  if (PrivateBrowsingUtils.isWindowPrivate(window)) {
    return;
  }
  const scope = {};
  try {
    Services.scriptloader.loadSubScript("chrome://browser/content/zen-components/core-screen.js", scope);
  } catch (e) {
    console.error("sidebar screen", e);
    return;
  }
  const api = scope.CoreScreen;
  api.migrate();
  const root = document.documentElement;
  const watched = [api.PREF_MODE, api.PREF_LAYOUT, api.PREF_CLOCK_ON, api.PREF_SCENE, api.PREF_POSITION, api.PREF_SHAPE, api.PREF_SHADE, api.PREF_TRANSPARENCY, api.PREF_VIDEO, api.PREF_CUSTOM_HEIGHT, api.PREF_CUSTOM_CORNERS, api.PREF_CUSTOM_WIDTH, api.PREF_GLASS, api.PREF_GLASS_SWEEP, api.PREF_CLOCK_STYLE, "zen.view.use-single-toolbar"];

  const position = () =>
    // The Zen look: always under the pinned tiles.
    root.getAttribute("zen-single-toolbar") == "true" ||
    Services.prefs.getStringPref(api.PREF_POSITION, "bottom") != "top"
      ? "bottom"
      : "top";
  const screens = () => [...document.querySelectorAll("zen-workspace > .ba-screen")];

  // Every space gets its screen, showing the chosen scene and mode.
  const ensure = () => {
    const mode = api.modeOf();
    const scene = api.sceneOf();
    for (const space of document.querySelectorAll("zen-workspace")) {
      let screen = space.querySelector(":scope > .ba-screen");
      if (!screen) {
        screen = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
        screen.className = "ba-screen";
        screen.setAttribute("aria-hidden", "true");
        screen.addEventListener("click", () => {
          // Otherwise nothing: it stays on the scene you chose.
        });
        space.prepend(screen);
      }
      if (screen.hasAttribute("mirroring")) {
        // Back to its scene when the video leaves (see stopMirror).
        screen.setAttribute("shape", api.shapeOf());
        api.applyShape(screen);
        continue;
      }
      // Custom height and corners follow their settings straight away.
      api.applyShape(screen, api.shapeOf());
      if (
        screen.getAttribute("scene") != scene ||
        screen.getAttribute("mode") != mode ||
        screen.getAttribute("shape") != api.shapeOf() ||
        (scene == "video" && screen.dataset.video != api.videoPath())
      ) {
        api.render(screen, scene, mode);
      }
    }
    playVideos();
    mailPaint?.();
    timerPaint?.();
  };
  // Your video plays only in the space you see (the others hold still).
  // Each space has its own copy, so the one coming in picks up exactly
  // where the last one was: one video, going on.
  let videoTime = null;
  // Resting: the browser is not the app in front, or this window is hidden
  // or minimized. Then the screen, your video and the looping tab effects
  // hold still (they pick up where they were), unless "keep moving" is on.
  const ALWAYS_PREF = "core.screen.always-animate";
  const isResting = () =>
    document.hidden || (!Services.prefs.getBoolPref(ALWAYS_PREF, false) && !Services.focus.activeWindow);
  let resting = null;
  const syncResting = () => {
    const now = isResting();
    if (now !== resting) {
      resting = now;
      root.toggleAttribute("ba-resting", now);
      playVideos();
    }
  };
  const playVideos = () => {
    const videos = [...document.querySelectorAll("zen-workspace > .ba-screen > video")];
    const playing = videos.find(v => !v.dataset.held && !v.paused && v.readyState >= 1);
    if (playing) {
      videoTime = playing.currentTime;
    }
    for (const video of videos) {
      const inActiveSpace = video.parentElement.parentElement.hasAttribute("active");
      const shown = inActiveSpace && !isResting();
      if (inActiveSpace && video.dataset.parked) {
        // Its space came in: the video loads again, at the same moment.
        delete video.dataset.parked;
        video.src = video.dataset.src;
      } else if (!inActiveSpace && !video.dataset.parked && video.dataset.src) {
        // Another space: only a still of the current frame is kept (no
        // video loaded there), so a single copy plays at a time.
        try {
          if (video.videoWidth) {
            const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
            const scale = Math.min(1, 480 / video.videoWidth);
            canvas.width = Math.round(video.videoWidth * scale);
            canvas.height = Math.round(video.videoHeight * scale);
            canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
            video.poster = canvas.toDataURL("image/jpeg", 0.8);
          }
        } catch (e) {}
        video.dataset.held = "true";
        video.dataset.parked = "true";
        video.pause();
        video.removeAttribute("src");
        video.load();
        continue;
      }
      if (shown) {
        delete video.dataset.held;
        if (videoTime != null && video != playing) {
          const seek = () => {
            const d = video.duration;
            video.currentTime = Number.isFinite(d) && d > 0 ? videoTime % d : videoTime;
          };
          if (video.readyState >= 1) {
            seek();
          } else {
            video.addEventListener("loadedmetadata", seek, { once: true });
          }
        }
        video.play().catch(() => {});
      } else {
        video.dataset.held = "true";
        video.pause();
      }
    }
  };

  // Where the screen sits inside each space: from that space's own pinned
  // tiles (spaces can have different ones), so a space sliding in already
  // has its screen in place. The space starts where its tiles start.
  let frame = 0;
  const place = () => {
    frame = 0;
    if (api.modeOf() == "off") {
      return;
    }
    const gap = parseFloat(getComputedStyle(root).getPropertyValue("--ba-screen-gap")) || 14;
    // A tall screen is 3:4 of its width: the room kept for it follows.
    const first = screens()[0];
    const width = first ? window.windowUtils.getBoundsWithoutFlushing(first).width : 0;
    const shape = api.shapeOf();
    const height = !width
      ? ""
      : shape == "portrait"
        ? `${Math.round((width * 4) / 3)}px`
        : shape == "circle"
          ? `${Math.round(width)}px`
          : shape == "custom"
            ? `${Math.round((width * api.customOf().height) / api.customOf().width)}px`
            : "";
    if (root.style.getPropertyValue("--ba-screen-h") != height) {
      if (height) {
        root.style.setProperty("--ba-screen-h", height);
      } else {
        root.style.removeProperty("--ba-screen-h");
      }
      setTimeout(() => gZenWorkspaces.updateTabsContainers?.(), 30);
    }
    const top = position() == "top";
    for (const screen of screens()) {
      if (top) {
        screen.style.top = "8px";
        continue;
      }
      const space = screen.parentElement;
      const data = gZenWorkspaces.getWorkspaceFromId?.(space.id);
      // Looked up without Zen's getEssentialsSection(), which also shows or
      // hides the tiles box: that woke the observer below, which placed the
      // screen again… about 60 times a second, for nothing.
      const id = gZenWorkspaces.containerSpecificEssentials ? parseInt(data?.containerTabId, 10) || 0 : 0;
      const container =
        document.querySelector(`.zen-essentials-container[container="${id}"]`) ??
        gZenWorkspaces.getCurrentEssentialsContainer?.();
      let below = 2;
      if (container) {
        const c = window.windowUtils.getBoundsWithoutFlushing(container);
        const tiles = [...container.children].map(tile => window.windowUtils.getBoundsWithoutFlushing(tile));
        const lowest = Math.max(0, ...tiles.filter(r => r.height).map(r => r.bottom - c.top));
        below = lowest || parseFloat(getComputedStyle(container).paddingTop) || 2;
      }
      screen.style.top = `${Math.round(below + gap)}px`;
    }
  };
  // A timer, not the next frame: a window in the background draws no
  // frames, and the screen would then never move again.
  const placeSoon = () => {
    frame ||= setTimeout(place, 16);
  };

  let clockTimer = null;
  const tick = () => {
    clearTimeout(clockTimer);
    if (api.modeOf() != "clock") {
      return;
    }
    const now = new Date();
    for (const screen of screens()) {
      api.tick(screen, now);
    }
    // Again on the next minute.
    clockTimer = setTimeout(tick, (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 50);
  };

  const apply = () => {
    ensure();
    if (api.modeOf() == "off") {
      root.removeAttribute("ba-screen");
    } else {
      root.setAttribute("ba-screen", position());
    }
    // Wide, tall or round: the room kept for it under the tiles follows its height.
    root.setAttribute("ba-screen-shape", api.shapeOf());
    root.style.setProperty("--ba-shade", String(api.shadeOf()));
    root.style.setProperty("--ba-screen-alpha", String(api.opacityOf()));
    tick();
    placeSoon();
    // The tab list moves down (or back) once the tiles' box has grown.
    setTimeout(() => gZenWorkspaces.updateTabsContainers?.(), 50);
    setTimeout(placeSoon, 120);
  };
  apply();
  for (const pref of watched) {
    Services.prefs.addObserver(pref, apply);
  }
  window.addEventListener(
    "unload",
    () => {
      clearTimeout(clockTimer);
      for (const pref of watched) {
        Services.prefs.removeObserver(pref, apply);
      }
    },
    { once: true }
  );
  // The look switches a moment after its setting: follow the switch itself.
  new MutationObserver(apply).observe(root, { attributes: true, attributeFilter: ["zen-single-toolbar"] });
  // New spaces, and the tiles changing size.
  const observer = new ResizeObserver(placeSoon);
  const watch = () => {
    for (const c of document.querySelectorAll(".zen-essentials-container")) {
      observer.observe(c);
    }
    observer.observe(tabs);
  };
  watch();
  const essentials = document.getElementById("zen-essentials");
  if (essentials) {
    new MutationObserver(() => {
      watch();
      placeSoon();
    }).observe(essentials, { childList: true, attributes: true, subtree: true, attributeFilter: ["hidden"] });
  }
  // Spaces are created a moment after start-up (and when you add one):
  // each gets its screen as it appears.
  const spacesBox = document.getElementById("tabbrowser-arrowscrollbox") ?? tabs;
  new MutationObserver(records => {
    if (records.some(r => [...r.addedNodes].some(n => n.localName == "zen-workspace"))) {
      ensure();
      placeSoon();
    }
  }).observe(spacesBox, { childList: true, subtree: spacesBox == tabs });
  window.addEventListener("ZenWorkspacesUIUpdate", () => {
    ensure();
    setTimeout(placeSoon, 50);
  });
  // The space you see changes (and the incoming one starts playing).
  new MutationObserver(playVideos).observe(spacesBox, {
    attributes: true,
    subtree: true,
    attributeFilter: ["active"],
  });
  window.addEventListener("resize", placeSoon);
  // The pinned tiles' box is above the spaces, and the room it keeps for
  // the screen covers it: a click on that empty room is the screen's.
  const essentialsBox = document.getElementById("zen-essentials");
  essentialsBox?.addEventListener("click", event => {
    if (event.button != 0 || !event.target.classList?.contains("zen-essentials-container")) {
      return;
    }
    const screen = document.querySelector("zen-workspace[active] > .ba-screen");
    const r = screen && window.windowUtils.getBoundsWithoutFlushing(screen);
    if (r?.width && event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) {
      screen.click();
    }
  });
  // A guard: the video on the screen you see keeps playing (after the
  // window was minimized or covered, or if it stalled): every 2 seconds,
  // a paused or stuck one is started again where it was.
  let lastTime = -1;
  let stuck = 0;
  const guard = setInterval(() => {
    const video = document.querySelector("zen-workspace[active] > .ba-screen > video.vid");
    if (!video || isResting() || video.dataset.released) {
      lastTime = -1;
      stuck = 0;
      return;
    }
    delete video.dataset.held;
    if (video.paused) {
      video.play().catch(() => {});
    } else if (video.currentTime == lastTime) {
      if (++stuck >= 2) {
        // Stuck for 4 seconds: reload it at the same moment.
        const at = video.currentTime;
        stuck = 0;
        video.load();
        video.addEventListener("loadedmetadata", () => {
          video.currentTime = at;
          video.play().catch(() => {});
        }, { once: true });
      }
    } else {
      stuck = 0;
    }
    lastTime = video.currentTime;
  }, 2000);
  window.addEventListener("unload", () => clearInterval(guard), { once: true });
  // Coming to the front, going behind another app, being minimized.
  for (const type of ["activate", "deactivate", "focus", "blur"]) {
    window.addEventListener(type, () => setTimeout(syncResting, 50));
  }
  document.addEventListener("visibilitychange", syncResting);
  Services.prefs.addObserver(ALWAYS_PREF, syncResting);
  // Another the browser window (Settings…) can be the one in front: a light
  // check each second keeps this right whichever window it is.
  const restTimer = setInterval(syncResting, 1000);
  window.addEventListener(
    "unload",
    () => {
      clearInterval(restTimer);
      Services.prefs.removeObserver(ALWAYS_PREF, syncResting);
    },
    { once: true }
  );
  syncResting();
  // Back from sleep or after a while hidden: the right time straight away.
  document.addEventListener("visibilitychange", () => {
    playVideos();
    if (!document.hidden) {
      tick();
    }
  });
  initCoreVideoMirror.call(this, api, ensure);
  initCoreMail.call(this, api);
  initCoreScreenTimer.call(this, api);
}

let mailPaint = null;

let timerPaint = null;

/**
 * the sidebar screen as a little notification centre for your
 * Gmail (Settings > Appearance > Sidebar screen > Mail notifications). It
 * uses the Gmail you are signed into in no password here:
 * Gmail's own list of unread mail, checked every minute. A new email shows
 * its sender and subject for a few seconds, then the scene comes back with
 * a small dot and the unread count; with nothing new, a quiet line says
 * notifications will appear here.
 */
/**
 * the screen's Timer (Settings > Sidebar Screen > Timer).
 * Click the screen to start one (quick choices or your own time), pause
 * or cancel it. The countdown sits on the screen next to the clock; a
 * warning comes before the end, then "Timer done" with a soft sound (and
 * a macOS notification when the browser is not in front). The timer is
 * shared by all windows (one setting holds it).
 */
export function initCoreScreenTimer(api) {
  const HTML = "http://www.w3.org/1999/xhtml";
  const h = (tag, cls, text) => {
    const e = document.createElementNS(HTML, tag);
    if (cls) {
      e.className = cls;
    }
    if (text != null) {
      e.textContent = text;
    }
    return e;
  };
  const on = () => api.isOn() && api.timerOn();
  const save = state => Services.prefs.setStringPref(api.PREF_TIMER_STATE, state ? JSON.stringify(state) : "");
  const fmt = ms => {
    const total = Math.ceil(ms / 1000);
    const hh = Math.floor(total / 3600);
    const mm = Math.floor((total % 3600) / 60);
    const ss = total % 60;
    const two = n => String(n).padStart(2, "0");
    return hh ? `${hh}:${two(mm)}:${two(ss)}` : `${two(mm)}:${two(ss)}`;
  };
  const warnText = sec => (sec >= 60 ? `${Math.round(sec / 60)} minute${sec >= 120 ? "s" : ""} left` : `${sec} seconds left`);

  let warned = false;
  let doneAt = 0;
  let lastState = "";
  let ticker = 0;
  let doneTimer = 0;
  let warnTimer = 0;

  // Only one window plays the sound and sends the notification.
  const leader = () => Services.wm.getMostRecentWindow("navigator:browser") == window;

  const chime = () => {
    if (!Services.prefs.getBoolPref(api.PREF_TIMER_SOUND, true)) {
      return;
    }
    try {
      const ctx = new window.AudioContext();
      const notes = [[880, 0], [1175, 0.18], [1568, 0.36], [1175, 0.9], [1568, 1.08]];
      for (const [freq, at] of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
        gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.7);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + at);
        osc.stop(ctx.currentTime + at + 0.75);
      }
      setTimeout(() => ctx.close(), 2500);
    } catch (e) {}
  };
  const notify = (title, text) => {
    if (Services.focus.activeWindow) {
      return; // The browser is in front: the screen says it.
    }
    try {
      const alerts = Cc["@mozilla.org/alerts-service;1"].getService(Ci.nsIAlertsService);
      const alert = Cc["@mozilla.org/alert-notification;1"].createInstance(Ci.nsIAlertNotification);
      alert.init("core-timer", "chrome://branding/content/icon64.png", title, text);
      alerts.showAlert(alert);
    } catch (e) {}
  };

  const paint = () => {
    const state = api.timerState();
    const show = on() && (state || doneAt);
    for (const screen of document.querySelectorAll("zen-workspace > .ba-screen")) {
      let box = screen.querySelector(":scope > .ba-timer");
      if (!show) {
        box?.remove();
        screen.removeAttribute("timer");
        screen.removeAttribute("timer-warn");
        screen.removeAttribute("timer-done");
        continue;
      }
      if (!box) {
        box = h("div", "ba-timer");
        box.append(h("span", "ba-timer-icon"), h("span", "ba-timer-time"), h("span", "ba-timer-note"));
        box.append(h("i", "ba-timer-bar"));
      }
      if (box.parentNode != screen || screen.lastElementChild != box) {
        screen.append(box);
      }
      screen.setAttribute("timer", state?.running ? "running" : state ? "paused" : "done");
      screen.toggleAttribute("timer-big", !api.clockOn());
      screen.toggleAttribute("timer-done", !!doneAt);
      box.querySelector(".ba-timer-time").textContent = doneAt ? "Timer done" : fmt(state.left);
      box.querySelector(".ba-timer-note").textContent = doneAt
        ? "Click to close"
        : screen.hasAttribute("timer-warn")
          ? warnText(Services.prefs.getIntPref(api.PREF_TIMER_WARN, 60))
          : state.running
            ? ""
            : "Paused";
      box.style.setProperty("--ba-timer-progress", doneAt ? 1 : state ? 1 - state.left / state.total : 0);
    }
  };

  const tick = () => {
    clearTimeout(ticker);
    const state = api.timerState();
    if (!on() || !state) {
      paint();
      return;
    }
    if (state.running) {
      const warnAt = Services.prefs.getIntPref(api.PREF_TIMER_WARN, 60) * 1000;
      if (warnAt && !warned && state.left <= warnAt && state.total > warnAt + 1000 && state.left > 0) {
        warned = true;
        for (const screen of document.querySelectorAll("zen-workspace > .ba-screen")) {
          screen.setAttribute("timer-warn", "true");
        }
        clearTimeout(warnTimer);
        warnTimer = setTimeout(() => {
          for (const screen of document.querySelectorAll("zen-workspace > .ba-screen")) {
            screen.removeAttribute("timer-warn");
          }
          paint();
        }, 6000);
        if (leader()) {
          notify("Timer", warnText(warnAt / 1000));
        }
      }
      if (state.left <= 0) {
        // An email is showing: "Timer done" waits until it has gone (the
        // sound and notification come now).
        const mailShowing = !!document.querySelector("zen-workspace > .ba-screen[mail-notice]");
        if (mailShowing && !state.waited) {
          if (leader()) {
            chime();
            notify("Timer done", "Your timer has ended.");
            save({ ...JSON.parse(Services.prefs.getStringPref(api.PREF_TIMER_STATE, "{}")), waited: true });
          }
          ticker = setTimeout(tick, 500);
          return;
        }
        if (mailShowing) {
          ticker = setTimeout(tick, 500);
          return;
        }
        // Done: the screen says so (with a sound) until clicked, or a while.
        doneAt = Date.now();
        if (leader()) {
          if (!state.waited) {
            chime();
            notify("Timer done", "Your timer has ended.");
          }
          save(null);
        }
        clearTimeout(doneTimer);
        doneTimer = setTimeout(() => {
          doneAt = 0;
          paint();
        }, 30000);
        paint();
        return;
      }
    }
    paint();
    if (state.running) {
      // Again on the next second.
      ticker = setTimeout(tick, (state.left % 1000) + 20);
    }
  };

  const onPref = () => {
    const text = Services.prefs.getStringPref(api.PREF_TIMER_STATE, "");
    if (text != lastState) {
      lastState = text;
      // A new or changed timer: the warning starts over.
      clearTimeout(warnTimer);
      for (const screen of document.querySelectorAll("zen-workspace > .ba-screen[timer-warn]")) {
        screen.removeAttribute("timer-warn");
      }
      const state = api.timerState();
      if (state && state.left > Services.prefs.getIntPref(api.PREF_TIMER_WARN, 60) * 1000) {
        warned = false;
      }
      if (state) {
        doneAt = 0;
      }
    }
    tick();
  };

  // The picker: opens when you click the screen.
  const picker = h("div");
  picker.id = "core-timer-picker";
  picker.setAttribute("popover", "manual");
  picker.setAttribute("role", "dialog");
  picker.setAttribute("aria-label", "Timer");
  (document.getElementById("zen-main-app-wrapper") ?? document.documentElement).append(picker);
  let pickerOpen = false;
  const closePicker = () => {
    if (!pickerOpen) {
      return;
    }
    pickerOpen = false;
    picker.classList.remove("opening");
    picker.classList.add("closing");
    picker._t = setTimeout(() => {
      picker.classList.remove("closing");
      picker.hidePopover();
    }, 160);
  };
  const start = minutes => {
    const total = Math.round(minutes * 60000);
    if (total > 0) {
      save({ total, end: Date.now() + total });
    }
    closePicker();
  };
  // A chosen time waiting for Start (minutes); kept while the pop-up is open.
  let picked = 5;
  const buildPicker = () => {
    picker.replaceChildren();
    const state = api.timerState();
    const head = h("div", "ba-tp-head");
    head.append(h("span", "ba-tp-icon"), h("span", "ba-tp-title", state ? "Timer" : "New timer"));
    picker.append(head);
    if (state) {
      // Running or paused: a ring that empties, the time inside it.
      const ring = h("div", "ba-tp-ring");
      ring.toggleAttribute("paused", !state.running);
      ring.style.setProperty("--p", String(state.left / state.total));
      const time = h("div", "ba-tp-ring-time", fmt(state.left));
      const sub = h("div", "ba-tp-ring-sub", state.running ? `of ${fmt(state.total)}` : "Paused");
      ring.append(time, sub);
      picker.append(ring);
      const row = h("div", "ba-tp-row");
      const btn = (text, cls, fn) => {
        const b = h("button", "ba-tp-btn " + cls, text);
        b.addEventListener("click", fn);
        return b;
      };
      row.append(
        btn(state.running ? "Pause" : "Resume", "ba-tp-primary", () => {
          const t = api.timerState();
          t && save(t.running ? { total: t.total, left: t.left } : { total: t.total, end: Date.now() + t.left });
        }),
        btn("+1 min", "", () => {
          const t = api.timerState();
          t && save(t.running ? { total: t.total + 60000, end: t.end + 60000 } : { total: t.total + 60000, left: t.left + 60000 });
        }),
        btn("Cancel", "ba-tp-danger", () => save(null))
      );
      picker.append(row);
    } else {
      const grid = h("div", "ba-tp-grid");
      const startBtn = h("button", "ba-tp-btn ba-tp-primary ba-tp-start");
      const label = () => (startBtn.textContent = `Start ${fmt(picked * 60000)}`);
      for (const m of [1, 3, 5, 10, 15, 20, 25, 30, 45, 60]) {
        const b = h("button", "ba-tp-chip");
        b.append(h("b", null, m == 60 ? "1" : String(m)), h("span", null, m == 60 ? "hour" : "min"));
        b.toggleAttribute("selected", picked == m);
        b.addEventListener("click", () => {
          picked = m;
          for (const c of grid.children) {
            c.toggleAttribute("selected", c === b);
          }
          for (const i of inputs) {
            i.value = "";
          }
          label();
        });
        grid.append(b);
      }
      const own = h("div", "ba-tp-own");
      const inputs = [];
      for (const [unit, max] of [["h", 23], ["min", 59], ["sec", 59]]) {
        const input = h("input", "ba-tp-input");
        input.type = "number";
        input.min = "0";
        input.max = String(max);
        input.placeholder = "00";
        input.setAttribute("aria-label", unit);
        input.addEventListener("input", () => {
          const [hh, mm, ss] = inputs.map(i => +i.value || 0);
          const minutes = hh * 60 + mm + ss / 60;
          if (minutes > 0) {
            picked = minutes;
            for (const c of grid.children) {
              c.removeAttribute("selected");
            }
          }
          label();
        });
        input.addEventListener("keydown", e => e.key == "Enter" && startBtn.click());
        inputs.push(input);
        const cell = h("label", "ba-tp-cell");
        cell.append(input, h("span", null, unit));
        own.append(cell);
        if (unit != "sec") {
          own.append(h("span", "ba-tp-sep", ":"));
        }
      }
      startBtn.addEventListener("click", () => start(picked));
      label();
      picker.append(grid, h("div", "ba-tp-sub", "Custom"), own, startBtn);
    }
    // The warning before the end.
    const warn = h("div", "ba-tp-warn");
    warn.append(h("span", "ba-tp-warn-label", "Warn me before the end"));
    const seg = h("div", "ba-tp-seg");
    const current = Services.prefs.getIntPref(api.PREF_TIMER_WARN, 60);
    for (const [sec, text] of [[0, "Off"], [30, "30s"], [60, "1m"], [120, "2m"], [300, "5m"]]) {
      const b = h("button", null, text);
      b.toggleAttribute("selected", sec == current);
      b.addEventListener("click", () => {
        Services.prefs.setIntPref(api.PREF_TIMER_WARN, sec);
        for (const c of seg.children) {
          c.toggleAttribute("selected", c === b);
        }
      });
      seg.append(b);
    }
    warn.append(seg);
    picker.append(warn);
  };
  // While it is open, the pop-up follows the timer (and its seconds).
  let pickerTicker = 0;
  const refreshPicker = () => {
    clearTimeout(pickerTicker);
    if (!pickerOpen) {
      return;
    }
    const state = api.timerState();
    const ring = picker.querySelector(".ba-tp-ring");
    if (!!state != !!ring || (state && ring && ring.hasAttribute("paused") == state.running)) {
      buildPicker();
    } else if (state && ring) {
      ring.style.setProperty("--p", String(state.left / state.total));
      ring.querySelector(".ba-tp-ring-time").textContent = fmt(state.left);
    }
    if (state?.running) {
      pickerTicker = setTimeout(refreshPicker, (state.left % 1000) + 30);
    }
  };
  Services.prefs.addObserver(api.PREF_TIMER_STATE, refreshPicker);
  window.addEventListener("unload", () => Services.prefs.removeObserver(api.PREF_TIMER_STATE, refreshPicker), { once: true });
  const openPicker = screen => {
    clearTimeout(picker._t);
    buildPicker();
    picker.classList.remove("closing");
    if (!picker.matches(":popover-open")) {
      picker.showPopover();
    }
    const r = screen.getBoundingClientRect();
    const w = picker.offsetWidth;
    const right = gZenVerticalTabsManager?._prefsRightSide;
    const left = right ? r.left - w - 10 : r.right + 10;
    picker.style.left = `${Math.round(Math.max(8, Math.min(left, window.innerWidth - w - 8)))}px`;
    picker.style.top = `${Math.round(Math.max(8, r.top))}px`;
    picker.classList.remove("opening");
    void picker.offsetWidth;
    picker.classList.add("opening");
    pickerOpen = true;
    refreshPicker();
  };
  document.addEventListener(
    "click",
    event => {
      const screen = (event.composedTarget ?? event.target)?.closest?.("zen-workspace > .ba-screen");
      if (!screen || !on() || screen.hasAttribute("mirroring")) {
        return;
      }
      if (doneAt) {
        doneAt = 0;
        clearTimeout(doneTimer);
        paint();
        return;
      }
      pickerOpen ? closePicker() : openPicker(screen);
    },
    true
  );
  window.addEventListener(
    "mousedown",
    event => {
      const t = event.composedTarget ?? event.target;
      // A press on the screen is the toggle (the click closes it), even
      // where the pinned tiles' box lies over the screen.
      const onScreen = [...document.querySelectorAll("zen-workspace[active] > .ba-screen")].some(sc => {
        const r = sc.getBoundingClientRect();
        return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
      });
      if (pickerOpen && !picker.contains(t) && !onScreen) {
        closePicker();
      }
    },
    true
  );
  window.addEventListener("keydown", e => e.key == "Escape" && closePicker(), true);

  const PREFS = [api.PREF_TIMER_STATE, api.PREF_TIMER_ON, api.PREF_MODE, api.PREF_LAYOUT, api.PREF_CLOCK_ON, api.PREF_TIMER_WARN];
  // Mail steps aside while a countdown has the screen.
  const repaintMail = () => mailPaint?.();
  Services.prefs.addObserver(api.PREF_TIMER_STATE, repaintMail);
  window.addEventListener("unload", () => Services.prefs.removeObserver(api.PREF_TIMER_STATE, repaintMail), { once: true });
  for (const pref of PREFS) {
    Services.prefs.addObserver(pref, onPref);
  }
  window.addEventListener(
    "unload",
    () => {
      clearTimeout(ticker);
      for (const pref of PREFS) {
        Services.prefs.removeObserver(pref, onPref);
      }
    },
    { once: true }
  );
  timerPaint = () => paint();
  onPref();
}

export function initCoreMail(api) {
  // The emails already shown, per account (each is announced once, even
  // after a restart): {"email", "ids": [...]}.
  const SEEN_PREF = "core.screen.mail.seen";
  // Often, so a new email shows within seconds (Gmail's list is tiny).
  const CHECK_EVERY = 10 * 1000;
  // A check that has not finished after this long is given up.
  const CHECK_GIVE_UP = 40 * 1000;
  // A short log of the last checks (times and counts only, no email text),
  // to see where a delay comes from.
  const LOG_PREF = "core.screen.mail.log";
  let checkStarted = 0;
  const NOTICE_FOR = 10 * 1000;
  const { CoreMail } = ChromeUtils.importESModule("resource:///modules/zen/screen/CoreMail.sys.mjs");

  let signedIn = null; // unknown until the first check
  let unread = 0;
  let watching = ""; // the inbox's email
  let problem = ""; // why it could not be read
  let notice = null; // { from, subject, count }
  let noticeTimer = 0;
  let checkTimer = 0;
  let checking = false;

  const on = () => api.isOn() && api.mailOn();
  // {email: [ids already shown]} for every inbox watched.
  const readSeen = () => {
    try {
      const value = JSON.parse(Services.prefs.getStringPref(SEEN_PREF, "null"));
      if (value?.accounts && typeof value.accounts == "object") {
        return value.accounts;
      }
      if (value?.email && Array.isArray(value.ids)) {
        return { [value.email]: value.ids }; // the first format
      }
    } catch (e) {}
    return {};
  };
  const isGmail = tab => {
    try {
      return tab.linkedBrowser?.currentURI?.host == "mail.google.com";
    } catch (e) {
      return false; // an address with no host (a blank page…)
    }
  };

  const showNotice = (fresh, count) => {
    const latest = fresh[0] ?? {};
    notice = { from: latest.from || "", subject: latest.subject || "", count, to: latest.to || "" };
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      // It goes away with a little animation first.
      for (const screen of document.querySelectorAll("zen-workspace > .ba-screen[mail-notice]")) {
        screen.setAttribute("mail-leaving", "true");
      }
      noticeTimer = setTimeout(() => {
        notice = null;
        paint();
      }, 450);
    }, NOTICE_FOR);
    paint();
  };

  const check = async () => {
    clearTimeout(checkTimer);
    if (!on()) {
      paint();
      return;
    }
    if (checking && Date.now() - checkStarted < CHECK_GIVE_UP) {
      return;
    }
    checking = true;
    checkStarted = Date.now();
    const run = checkStarted;
    try {
      // An email + password set up in Settings, or else every Gmail you
      // are signed into in the browser (all spaces; no password).
      const account = CoreMail.account();
      let inboxes = [];
      let keep = false;
      if (account) {
        const result = await CoreMail.check(account);
        if (result.ok) {
          inboxes = [{ email: account.email, ...result }];
        } else if (result.error == "network" && signedIn) {
          // Offline for a moment: keep what we knew.
          keep = true;
        } else {
          problem = result.error;
        }
      } else {
        inboxes = await CoreMail.allAccounts(window);
        if (!inboxes.length) {
          problem = "no-tab";
        }
        // The one you chose in Settings, always the same in every space.
        // Not chosen yet: all of them (which one is found first depends on
        // the space you are in, so "the first one" kept changing).
        const chosen = Services.prefs.getStringPref(CoreMail.PREF_GMAIL, "");
        if (chosen && chosen != "*") {
          inboxes = inboxes.filter(i => i.email == chosen);
        }
      }
      if (keep) {
        throw new Error("offline"); // nothing new; the next check comes as usual
      }
      const seen = readSeen();
      const fresh = [];
      unread = 0;
      for (const inbox of inboxes) {
        unread += inbox.unread || 0;
        const known = seen[inbox.email];
        if (!inbox.entries) {
          continue;
        }
        // The first time for an inbox, what is already there is not "new".
        if (known) {
          const old = new Set(known);
          fresh.push(...inbox.entries.filter(e => e.id && !old.has(e.id)).map(e => ({ ...e, to: inbox.email })));
        }
        seen[inbox.email] = [...new Set([...inbox.entries.map(e => e.id).filter(Boolean), ...(known ?? [])])].slice(0, 300);
      }
      Services.prefs.setStringPref(SEEN_PREF, JSON.stringify({ accounts: seen }));
      watching = inboxes.map(i => i.email).join(", ");
      signedIn = inboxes.length > 0;
      if (signedIn) {
        problem = "";
      }
      if (fresh.length) {
        showNotice(fresh, fresh.length);
      }
      try {
        const log = JSON.parse(Services.prefs.getStringPref(LOG_PREF, "[]") || "[]");
        log.push({
          at: new Date(run).toISOString().slice(11, 19),
          ms: Date.now() - run,
          inboxes: inboxes.map(i => `${i.email.split("@")[0].slice(0, 3)}…:${i.unread}/${i.entries?.length ?? "-"}`),
          fresh: fresh.length,
        });
        Services.prefs.setStringPref(LOG_PREF, JSON.stringify(log.slice(-40)));
      } catch (e) {}
    } catch (e) {
      if (e?.message != "offline") {
        console.error("mail", e);
      }
    } finally {
      if (run == checkStarted) {
        checking = false;
      }
    }
    if (run != checkStarted) {
      return; // a newer check took over
    }
    paint();
    checkTimer = setTimeout(check, CHECK_EVERY);
  };

  const paint = () => {
    const show = on();
    for (const screen of document.querySelectorAll("zen-workspace > .ba-screen")) {
      let box = screen.querySelector(":scope > .ba-mail");
      if (!show) {
        box?.remove();
        screen.removeAttribute("mail");
        screen.removeAttribute("mail-notice");
        continue;
      }
      if (!box) {
        box = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
        box.className = "ba-mail";
      }
      if (box.parentNode != screen || screen.lastElementChild != box) {
        screen.append(box);
      }
      // With the clock on, the screen stays the clock: an email shows only
      // while its notification lasts, then the clock is back.
      // (A running timer with the clock off has the screen too.)
      const quiet = !notice && (api.clockOn() || (api.timerOn() && !!api.timerState()));
      screen.toggleAttribute("mail", !quiet);
      box.hidden = quiet;
      screen.toggleAttribute("mail-notice", !!notice);
      const span = (cls, text) => {
        const node = document.createElementNS("http://www.w3.org/1999/xhtml", "span");
        node.className = cls;
        node.textContent = text;
        return node;
      };
      screen.removeAttribute("mail-leaving");
      if (notice) {
        // The text comes in word by word.
        let n = 0;
        const words = (cls, text) => {
          const node = span(cls, "");
          for (const word of text.split(/\s+/).filter(Boolean)) {
            const w = span("w", word);
            w.style.setProperty("--i", n++);
            node.append(w, document.createTextNode(" "));
          }
          return node;
        };
        box.replaceChildren(
          words(
            "mail-kicker",
            (notice.count > 1 ? `${notice.count} new emails` : "New email") +
              (notice.to && watching.includes(",") ? ` \u00b7 ${notice.to.split("@")[0]}` : "")
          ),
          words("mail-from", notice.from ? `From ${notice.from}` : "You've got mail"),
          words("mail-subject", notice.subject || "Go check your inbox")
        );
      } else {
        const text =
          signedIn === false
            ? problem == "no-tab"
              ? `Sign in to Gmail in ${BRAND_NAME} to get email notifications`
              : problem == "password"
                ? "Your email password needs updating in Settings"
                : "Can't reach your mail right now"
            : "Email notifications will appear here";
        box.replaceChildren(span("mail-line", text));
      }
    }
  };
  mailPaint = paint;

  const onPref = () => {
    if (on()) {
      unread = 0;
      signedIn = null;
      check();
    } else {
      clearTimeout(checkTimer);
      notice = null;
      paint();
      // Not in Mail mode: the hidden Gmail pages go (and their memory).
      CoreMail.closeHidden(window);
    }
  };
  const PREFS = [api.PREF_MODE, api.PREF_LAYOUT, api.PREF_MAIL_ON, api.PREF_CLOCK_ON, CoreMail.PREF_ACCOUNT, CoreMail.PREF_GMAIL];
  for (const pref of PREFS) {
    Services.prefs.addObserver(pref, onPref);
  }
  window.addEventListener(
    "unload",
    () => {
      clearTimeout(checkTimer);
      clearTimeout(noticeTimer);
      for (const pref of PREFS) {
        Services.prefs.removeObserver(pref, onPref);
      }
    },
    { once: true }
  );
  // A Gmail tab's title changes when mail arrives: check straight away.
  gBrowser.tabContainer.addEventListener("TabAttrModified", event => {
    if (on() && event.detail?.changed?.includes("label") && isGmail(event.target)) {
      clearTimeout(checkTimer);
      checkTimer = setTimeout(check, 1500);
    }
  });
  // A Gmail tab opening or loading: look at it soon.
  gBrowser.addTabsProgressListener({
    onLocationChange(browser, webProgress) {
      if (on() && webProgress?.isTopLevel && browser.currentURI?.spec?.startsWith("https://mail.google.com/")) {
        clearTimeout(checkTimer);
        checkTimer = setTimeout(check, 3000);
      }
    },
  });
  // Switching spaces: a check straight away.
  const spaces = document.getElementById("tabbrowser-arrowscrollbox") ?? document.getElementById("tabbrowser-tabs");
  new MutationObserver(records => {
    if (on() && records.some(r => r.target.localName == "zen-workspace" && r.target.hasAttribute("active"))) {
      clearTimeout(checkTimer);
      checkTimer = setTimeout(check, 300);
    }
  }).observe(spaces, { attributes: true, subtree: true, attributeFilter: ["active"] });
  // A moment after start-up (the spaces and their screens first).
  checkTimer = setTimeout(check, 4000);
  // For tests.
  window.coreMail = { check, get state() { return { signedIn, unread, notice, watching }; } };
}

/**
 * the video you were watching keeps playing in the sidebar
 * screen while you are on another tab (and in another space). Back on its
 * tab, or once it stops, the screen shows its scene again. The page's own
 * video is mirrored, so the sound stays with the page and nothing on the
 * screen can be clicked or shows controls.
 */
export function initCoreVideoMirror(api, ensure) {
  const PREF = "core.screen.follow-video";
  let module;
  try {
    module = ChromeUtils.importESModule("resource:///modules/zen/screen/CoreVideoMirror.sys.mjs");
    module.CoreVideoMirror.init();
  } catch (e) {
    console.error("video mirror", e);
    return;
  }
  const on = () => Services.prefs.getBoolPref(PREF, true) && api.modeOf() != "off";
  // { tab, source (the video's frame), videoRef, browser, screen }
  let mirror = null;
  let busy = 0;

  const activeScreen = () =>
    document.querySelector("zen-workspace[active] > .ba-screen") ??
    gZenWorkspaces.activeWorkspaceElement?.querySelector?.(":scope > .ba-screen") ??
    null;

  const unhost = () => {
    if (!mirror?.browser) {
      return;
    }
    try {
      mirror.browser.browsingContext?.currentWindowGlobal?.getActor("CoreVideoMirror").sendAsyncMessage("Hide");
    } catch (e) {}
    mirror.browser.remove();
    mirror.browser = null;
    mirror.screen?.removeAttribute("mirroring");
    mirror.screen = null;
  };

  const stopMirror = () => {
    if (!mirror) {
      return;
    }
    unhost();
    mirror.tab?.removeAttribute("ba-mirrored");
    mirror = null;
    busy++;
    ensure();
  };

  // The little page inside the screen, in the same process as the video's
  // page (that is what lets it show the very same video).
  const host = async () => {
    const screen = activeScreen();
    const wgp = mirror?.source?.currentWindowGlobal;
    if (!screen || !wgp || mirror.screen == screen) {
      return;
    }
    unhost();
    const ticket = ++busy;
    const browser = document.createXULElement("browser");
    browser.className = "ba-mirror";
    for (const [name, value] of Object.entries({
      type: "content",
      remote: "true",
      nodefaultsrc: "true",
      disableglobalhistory: "true",
      messagemanagergroup: module.MIRROR_GROUP,
      tabindex: "-1",
      remoteType: wgp.domProcess.remoteType,
      initialBrowsingContextGroupId: wgp.browsingContext.group.id,
    })) {
      browser.setAttribute(name, value);
    }
    screen.append(browser);
    mirror.browser = browser;
    mirror.screen = screen;
    let shown = false;
    try {
      const actor = browser.browsingContext.currentWindowGlobal.getActor("CoreVideoMirror");
      shown = await actor.sendQuery("Show", { videoRef: mirror.videoRef });
    } catch (e) {
      console.error("video mirror", e);
    }
    if (ticket != busy || mirror?.browser != browser) {
      return;
    }
    if (shown) {
      screen.setAttribute("mirroring", "true");
    } else {
      stopMirror();
    }
  };

  // The video playing in a tab, if any (in the page or one of its frames).
  const findVideo = async tab => {
    const top = tab?.linkedBrowser?.browsingContext;
    if (!top) {
      return null;
    }
    // Every frame at once, each given a second at most (a page that is
    // busy or gone must not hold the screen up).
    const ask = async bc => {
      const wgp = bc.currentWindowGlobal;
      if (!wgp || wgp.isInProcess) {
        return null;
      }
      try {
        const found = await Promise.race([
          wgp.getActor("CoreVideoMirror").sendQuery("Find"),
          new Promise(resolve => setTimeout(resolve, 1000, null)),
        ]);
        return found ? { ...found, source: bc } : null;
      } catch (e) {
        return null;
      }
    };
    const results = await Promise.all(top.getAllBrowsingContextsInSubtree().map(ask));
    // The biggest video wins (the page's player, not a preview).
    const best = results.filter(Boolean).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (best) {
      return best;
    }
    return null;
  };

  const onTabSelect = async event => {
    const tab = event.target;
    if (!on()) {
      stopMirror();
      return;
    }
    if (mirror?.tab == tab) {
      // Back on the video's tab: it plays there, the screen shows its scene.
      stopMirror();
    }
    // The tab you just left plays a video: that one is shown (it takes over
    // from an older one).
    const previous = event.detail?.previousTab;
    if (previous && previous != tab && !previous.closing && previous != mirror?.tab) {
      const ticket = ++busy;
      const found = await findVideo(previous);
      if (ticket != busy || !on()) {
        return;
      }
      if (found && gBrowser.selectedTab != previous) {
        unhost();
        mirror?.tab?.removeAttribute("ba-mirrored");
    mirror = { tab: previous, source: found.source, videoRef: found.videoRef, browser: null, screen: null };
    previous.setAttribute("ba-mirrored", "true");
        await host();
        return;
      }
    }
    // Another tab (maybe in another space): the screen you see shows it.
    if (mirror) {
      setTimeout(host, 0);
    }
  };
  gBrowser.tabContainer.addEventListener("TabSelect", onTabSelect);
  gBrowser.tabContainer.addEventListener("TabClose", event => {
    if (mirror?.tab == event.target) {
      stopMirror();
    }
  });
  // The video paused, finished, or its page went away.
  const observer = subject => {
    if (mirror && subject && (subject == mirror.source || subject.top == mirror.source.top)) {
      stopMirror();
    }
  };
  Services.obs.addObserver(observer, "core-video-mirror-stopped");
  // The space you see changed: the mirror moves to its screen.
  const spacesBox = document.getElementById("tabbrowser-arrowscrollbox") ?? document.getElementById("tabbrowser-tabs");
  new MutationObserver(() => mirror && setTimeout(host, 0)).observe(spacesBox, {
    attributes: true,
    subtree: true,
    attributeFilter: ["active"],
  });
  // Turned off (or the screen hidden): back to the scene. A scene change
  // re-draws the screen, so the mirror is put back in.
  const onPref = () => {
    if (!on()) {
      stopMirror();
    } else if (mirror && !mirror.browser?.isConnected) {
      mirror.screen = null;
      setTimeout(host, 0);
    }
  };
  for (const pref of [PREF, api.PREF_MODE, api.PREF_LAYOUT]) {
    Services.prefs.addObserver(pref, onPref);
  }
  window.addEventListener(
    "unload",
    () => {
      Services.obs.removeObserver(observer, "core-video-mirror-stopped");
      for (const pref of [PREF, api.PREF_MODE, api.PREF_LAYOUT]) {
        Services.prefs.removeObserver(pref, onPref);
      }
    },
    { once: true }
  );
}
