/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

/*
 * the sidebar screen. A small, deep, dark scene next to the
 * pinned tiles, as wide as the address field. It shows either the scene
 * alone (Animation) or the time over it (Clock). Five scenes; each is a few
 * soft layers moved by looping CSS animations (core-screen.css), so it
 * stays light. Used by the browser window and by the previews in Settings.
 */
var CoreScreen = {
  PREF_MODE: "core.screen.mode",
  PREF_SCENE: "core.screen.scene",
  PREF_POSITION: "core.screen.position",
  // Its shape: "landscape" (wide), "portrait" (tall, 3:4), "circle" or
  // "custom" (your own height and corners).
  PREF_SHAPE: "core.screen.shape",
  SHAPES: [
    ["landscape", "Landscape"],
    ["portrait", "Portrait"],
    ["circle", "Circle"],
    // Your own shape: any height (wide, square or tall) and any corners.
    ["custom", "Custom"],
  ],
  // How strong the dark layer over the scene or video is, in percent:
  // 0 none, 50 as designed, 100 strong (the picture itself is not changed).
  PREF_SHADE: "core.screen.shade",
  // How see-through the screen is, in percent (0 solid, up to 80).
  PREF_TRANSPARENCY: "core.screen.transparency",
  // Custom shape: its height as a share of its width (50 wide … 100 square
  // … 150 tall), and how round its corners are (0 sharp … 100 fully round).
  PREF_CUSTOM_HEIGHT: "core.screen.custom-height",
  PREF_CUSTOM_CORNERS: "core.screen.custom-corners",
  PREF_CUSTOM_WIDTH: "core.screen.custom-width",
  // Glass: the screen looks like real glass (a bright rim, a gloss, and a
  // soft light passing over it now and then). On by default.
  PREF_GLASS: "core.screen.glass",
  // The light passing over the glass (with Glass on). On by default.
  PREF_GLASS_SWEEP: "core.screen.glass-sweep",
  // How the clock looks (Clock mode).
  PREF_CLOCK_STYLE: "core.screen.clock-style",
  // Ten whole clock designs: each has its own layout, sizes and parts.
  CLOCK_STYLES: [
    ["classic", "Classic"],
    ["lockscreen", "Lock Screen"],
    ["editorial", "Editorial"],
    ["panel", "Digital Panel"],
    ["flip", "Flip"],
    ["analog", "Analog"],
    ["ring", "Ring"],
    ["calendar", "Calendar"],
    ["words", "Words"],
    ["corner", "Corner"],
  ],
  // Styles of the first version, moved to the closest new design.
  OLD_CLOCK_STYLES: {
    bold: "classic",
    thin: "classic",
    neon: "classic",
    elegant: "classic",
    retro: "classic",
    stacked: "editorial",
    minimal: "corner",
    digital: "panel",
  },
  // A video file from this Mac (its path), shown as the scene "video".
  PREF_VIDEO: "core.screen.video",
  // Functions on the screen, each switched on or off by itself: the scene
  // (or your video) is always the background.
  PREF_CLOCK_ON: "core.screen.clock",
  PREF_MAIL_ON: "core.screen.mail-on",
  PREF_TIMER_ON: "core.screen.timer",
  // Timer: the warning before the end (seconds), its sound, and the timer
  // itself ({total, end} running, {total, left} paused, shared by windows).
  PREF_TIMER_WARN: "core.screen.timer-warn",
  PREF_TIMER_SOUND: "core.screen.timer-sound",
  PREF_TIMER_STATE: "core.screen.timer-state",

  // The screen itself: off, or on (with the functions switched on).
  MODES: [
    ["off", "Off"],
    ["on", "On"],
  ],

  SCENES: [
    ["nebula", "Nebula"],
    ["abyss", "Abyss"],
    ["aurora", "Aurora"],
    ["eclipse", "Eclipse"],
    ["liquid", "Liquid"],
  ],

  /** The layers of a scene, back to front. */
  layers(scene) {
    switch (scene) {
      case "nebula":
        return `
          <i class="base"></i>
          <i class="cloud c1"></i><i class="cloud c2"></i><i class="cloud c3"></i>
          <i class="stars far"></i><i class="stars near"></i>
          <i class="flare"></i><i class="vignette"></i>`;
      case "abyss":
        return `
          <i class="base"></i><i class="rays"></i>
          <i class="caustic k1"></i><i class="caustic k2"></i>
          <i class="snow"></i>
          <i class="jelly"><b></b></i>
          <i class="vignette"></i>`;
      case "aurora":
        return `
          <i class="base"></i><i class="stars far"></i>
          <i class="ribbon r1"></i><i class="ribbon r2"></i><i class="ribbon r3"></i>
          <i class="ridge"></i>
          <i class="lake"><b class="glint"></b></i>
          <i class="vignette"></i>`;
      case "eclipse":
        return `
          <i class="base"></i><i class="stars far"></i>
          <i class="halo"></i><i class="corona"></i><i class="corona inner"></i>
          <i class="disc"></i>
          <i class="orbit"><b></b></i>
          <i class="streak"></i><i class="vignette"></i>`;
      case "video":
        return `<i class="vignette"></i>`;
      case "liquid":
        return `
          <i class="base"></i>
          <i class="blob p1"></i><i class="blob p2"></i><i class="blob p3"></i><i class="blob p4"></i>
          <i class="sheen"></i><i class="grain"></i><i class="vignette"></i>`;
    }
    return "";
  },

  shapeOf(prefs = Services.prefs) {
    const value = prefs.getStringPref(this.PREF_SHAPE, "landscape");
    return this.SHAPES.some(([id]) => id == value) ? value : "landscape";
  },

  /**
   * Custom shape: {width (share of the sidebar, 60-100 %), height (share of
   * the sidebar width, %), corners (0-100)}. Width never goes under 60 % so
   * the clock and emails stay readable, and never wider than the sidebar.
   */
  customOf(prefs = Services.prefs) {
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    return {
      height: clamp(prefs.getIntPref(this.PREF_CUSTOM_HEIGHT, 100), 50, 150),
      corners: clamp(prefs.getIntPref(this.PREF_CUSTOM_CORNERS, 30), 0, 100),
      width: clamp(prefs.getIntPref(this.PREF_CUSTOM_WIDTH, 100), 60, 100),
    };
  },

  /**
   * Gives a screen its Custom size and corners (or takes them away for the
   * other shapes). The corners are set in pixels from the screen's real
   * size, so they stay round (not oval) at any height; 100 is fully round.
   */
  applyShape(element, shape = element.getAttribute("shape")) {
    this.applyLook(element);
    const win = element.ownerDocument.defaultView;
    win.__baCustomObserver ??= new win.ResizeObserver(entries => {
      for (const entry of entries) {
        const el = entry.target;
        const { width, height } = entry.contentRect;
        const corners = Number(el.dataset.customCorners || 0);
        el.style.setProperty("--ba-custom-radius", `${(Math.min(width, height) / 2) * (corners / 100)}px`);
      }
    });
    if (shape != "custom") {
      element.style.removeProperty("--ba-custom-height");
      element.style.removeProperty("--ba-custom-width");
      element.style.removeProperty("--ba-custom-radius");
      element.removeAttribute("custom-tall");
      element.removeAttribute("custom-narrow");
      win.__baCustomObserver.unobserve(element);
      return;
    }
    const { height, corners, width } = this.customOf();
    element.style.setProperty("--ba-custom-height", String(height));
    element.style.setProperty("--ba-custom-width", String(width));
    element.dataset.customCorners = String(corners);
    // Tall shapes use the Portrait clock and mail layout.
    element.toggleAttribute("custom-tall", height / width >= 1.1);
    // Narrow screens show the short date so it fits on one line.
    element.toggleAttribute("custom-narrow", width <= 80);
    const rect = element.getBoundingClientRect();
    if (rect.width) {
      element.style.setProperty("--ba-custom-radius", `${(Math.min(rect.width, rect.width * (height / width)) / 2) * (corners / 100)}px`);
    }
    win.__baCustomObserver.observe(element);
  },

  glassOf(prefs = Services.prefs) {
    return prefs.getBoolPref(this.PREF_GLASS, true);
  },

  glassSweepOf(prefs = Services.prefs) {
    return prefs.getBoolPref(this.PREF_GLASS_SWEEP, true);
  },

  clockStyleOf(prefs = Services.prefs) {
    let value = prefs.getStringPref(this.PREF_CLOCK_STYLE, "classic");
    value = this.OLD_CLOCK_STYLES[value] ?? value;
    return this.CLOCK_STYLES.some(([id]) => id == value) ? value : "classic";
  },

  /**
   * The glass effect and the clock style, on any shape. A preview can keep
   * its own clock style (data-fixed-clock-style), like the style tiles.
   */
  applyLook(element) {
    element.setAttribute("clock-style", element.dataset.fixedClockStyle || this.clockStyleOf());
    element.toggleAttribute("glass", this.glassOf());
    element.toggleAttribute("glass-sweep", this.glassSweepOf());
  },

  /** How solid the screen is: 1 (solid) down to 0.2. */
  opacityOf(prefs = Services.prefs) {
    return 1 - Math.min(80, Math.max(0, prefs.getIntPref(this.PREF_TRANSPARENCY, 0))) / 100;
  },

  /** 0 (no dark layer) to 2 (twice as strong); 1 is the design. */
  shadeOf(prefs = Services.prefs) {
    return Math.min(100, Math.max(0, prefs.getIntPref(this.PREF_SHADE, 50))) / 50;
  },

  /** Whether the screen shows at all. */
  isOn(prefs = Services.prefs) {
    return !this.blocked(prefs) && prefs.getStringPref(this.PREF_MODE, "off") != "off";
  },
  /**
   * The screen lives in the sidebar: with tabs on top of the window
   * (horizontal mode) it cannot run. Its settings are kept as they are, so
   * it comes back when the tabs return to the sidebar.
   */
  PREF_LAYOUT: "zen.tabs.vertical",
  blocked(prefs = Services.prefs) {
    return !prefs.getBoolPref(this.PREF_LAYOUT, true);
  },
  clockOn(prefs = Services.prefs) {
    return prefs.getBoolPref(this.PREF_CLOCK_ON, false);
  },
  mailOn(prefs = Services.prefs) {
    return prefs.getBoolPref(this.PREF_MAIL_ON, false);
  },
  timerOn(prefs = Services.prefs) {
    return prefs.getBoolPref(this.PREF_TIMER_ON, false);
  },

  /**
   * What the screen draws: "off", "clock" (the scene and the time) or
   * "animation" (the scene alone). Mail and Timer sit on top of either.
   */
  modeOf(prefs = Services.prefs) {
    if (!this.isOn(prefs)) {
      return "off";
    }
    return this.clockOn(prefs) ? "clock" : "animation";
  },

  /** The timer now: null, or {total, left (ms), running, end}. */
  timerState(prefs = Services.prefs) {
    try {
      const t = JSON.parse(prefs.getStringPref(this.PREF_TIMER_STATE, "") || "null");
      if (!t?.total) {
        return null;
      }
      const running = !!t.end;
      const left = running ? t.end - Date.now() : t.left;
      return { total: t.total, left: Math.max(0, left), running, end: t.end || 0, waited: !!t.waited };
    } catch (e) {
      return null;
    }
  },

  sceneOf(prefs = Services.prefs) {
    const value = prefs.getStringPref(this.PREF_SCENE, "nebula");
    if (value == "video" && this.videoPath(prefs)) {
      return "video";
    }
    return this.SCENES.some(([id]) => id == value) ? value : "nebula";
  },

  videoPath(prefs = Services.prefs) {
    return prefs.getStringPref(this.PREF_VIDEO, "");
  },

  /**
   * Settings saved by the first version (ten scenes, "off" as a scene) are
   * moved to this one: a chosen scene becomes Animation with Nebula.
   */
  migrate(prefs = Services.prefs) {
    // The Logo shape became Custom (your own height and corners).
    if (prefs.getStringPref(this.PREF_SHAPE, "") == "logo") {
      prefs.setStringPref(this.PREF_SHAPE, "custom");
    }
    // The first Mail version was a switch next to the modes: now a mode.
    if (prefs.getBoolPref("core.screen.mail", false)) {
      prefs.clearUserPref("core.screen.mail");
      prefs.setStringPref(this.PREF_MODE, "mail");
    }
    // One function at a time (Clock or Mail) became switches you combine:
    // the screen is on, with that function switched on (Mail over the clock).
    const mode = prefs.getStringPref(this.PREF_MODE, "off");
    if (mode == "clock" || mode == "mail") {
      prefs.setStringPref(this.PREF_MODE, "on");
      prefs.setBoolPref(this.PREF_CLOCK_ON, true);
      if (mode == "mail") {
        prefs.setBoolPref(this.PREF_MAIL_ON, true);
      }
    } else if (mode == "animation") {
      prefs.setStringPref(this.PREF_MODE, "on");
    }
    const scene = prefs.getStringPref(this.PREF_SCENE, "nebula");
    if (scene == "video" || this.SCENES.some(([id]) => id == scene)) {
      return;
    }
    if (scene != "off" && !prefs.prefHasUserValue(this.PREF_MODE)) {
      prefs.setStringPref(this.PREF_MODE, "on");
    }
    prefs.setStringPref(this.PREF_SCENE, "nebula");
  },

  /** Fills an element with a scene, and the clock when `mode` is "clock". */
  render(element, scene, mode, shape = this.shapeOf()) {
    element.setAttribute("scene", scene);
    element.setAttribute("mode", mode);
    element.setAttribute("shape", shape);
    this.applyShape(element, shape);
    const doc = element.ownerDocument;
    // The old video goes for good (else it would keep playing unseen).
    for (const old of element.querySelectorAll("video.vid")) {
      this.release(old);
    }
    element.innerHTML = mode == "off" ? "" : this.layers(scene);
    element.dataset.video = scene == "video" ? this.videoPath() : "";
    if (mode != "off" && scene == "video") {
      // Your video: muted, looping, nothing to click (it cannot be paused,
      // sped up or opened in a window).
      const video = doc.createElementNS("http://www.w3.org/1999/xhtml", "video");
      video.className = "vid";
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.autoplay = true;
      video.playsInline = true;
      video.disablePictureInPicture = true;
      video.controls = false;
      video.setAttribute("aria-hidden", "true");
      try {
        video.src = PathUtils.toFileURI(this.videoPath());
        video.dataset.src = video.src;
      } catch (e) {}
      element.prepend(video);
      video.addEventListener("pause", () => {
        // Taken off the screen: stop for good.
        if (!video.isConnected) {
          this.release(video);
          return;
        }
        // Only the browser pauses it (a space not shown); then it resumes.
        if (!video.dataset.held) {
          video.play().catch(() => {});
        }
      });
      video.play().catch(() => {});
    }
    if (mode == "clock") {
      const clock = doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
      clock.className = "clock";
      // Every design's parts; the clock style shows the ones it uses.
      clock.innerHTML =
        `<span class="time"><span class="h"></span><span class="colon">:</span><span class="m"></span><span class="ampm"></span></span>` +
        `<span class="date"></span>` +
        `<span class="dial"><b class="num n12">12</b><b class="num n6">6</b><b class="num n9">9</b><b class="dwin"></b>` +
        `<i class="hand hour"></i><i class="hand minute"></i><i class="pin"></i></span>` +
        `<span class="week">${"<i></i>".repeat(7)}</span>` +
        `<span class="cal"><b class="cal-top"></b><b class="cal-day"></b></span>` +
        `<span class="words"></span>` +
        `<span class="ring"></span>` +
        `<span class="ed"><b class="ed-h"></b><i class="ed-line"></i><span class="ed-side"><b class="ed-m"></b><b class="ed-day"></b></span></span>` +
        `<span class="flip"><b class="fl-h"></b><b class="fl-m"></b></span>` +
        `<i class="corner-line"></i>`;
      element.append(clock);
      this.tick(element);
    }
  },

  /** Stops a video for good and frees what it uses. */
  release(video) {
    video.dataset.held = "true";
    video.dataset.released = "true";
    try {
      video.pause();
      video.removeAttribute("src");
      video.load();
    } catch (e) {}
  },

  /** Puts the current time in a screen's clock. */
  tick(element, now = new Date()) {
    const clock = element.querySelector(".clock");
    if (!clock) {
      return;
    }
    const parts = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).formatToParts(now);
    const get = type => parts.find(p => p.type == type)?.value ?? "";
    // A number that changed (not the first time it is drawn) animates once.
    for (const [cls, value] of [[".h", get("hour")], [".m", get("minute")]]) {
      const node = clock.querySelector(cls);
      if (node.textContent != value) {
        const animate = node.textContent != "";
        node.textContent = value;
        if (animate) {
          node.classList.remove("tick-in");
          void node.offsetWidth;
          node.classList.add("tick-in");
          node.addEventListener("animationend", () => node.classList.remove("tick-in"), { once: true });
        }
      }
    }
    clock.querySelector(".ampm").textContent = get("dayPeriod");
    // The Analog style: where the hands point.
    const minutes = now.getHours() * 60 + now.getMinutes();
    clock.style.setProperty("--hour-turn", `${((minutes % 720) / 720) * 360}deg`);
    clock.style.setProperty("--minute-turn", `${(now.getMinutes() / 60) * 360}deg`);
    const date = clock.querySelector(".date");
    date.textContent = new Intl.DateTimeFormat(undefined, {
      weekday: "long",
      day: "numeric",
      month: "long",
    }).format(now);
    // A short date for narrow Custom screens ("Fri, Nov 13").
    date.dataset.short = new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(now);

    // The other designs' parts.
    const text = (sel, value) => {
      const node = clock.querySelector(sel);
      if (node && node.textContent != value) {
        node.textContent = value;
      }
    };
    const day = String(now.getDate());
    const weekdayLong = new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(now);
    const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(now);
    text(".dwin", day);
    text(".cal-top", weekdayLong);
    text(".cal-day", day);
    text(".ed-h", get("hour"));
    text(".ed-m", get("minute"));
    text(".ed-day", [weekdayShort, get("dayPeriod")].filter(Boolean).join(" \u00b7 "));
    text(".fl-h", get("hour"));
    text(".fl-m", get("minute"));
    // The week (Monday first), today lit.
    const week = clock.querySelectorAll(".week > i");
    const monday = new Date(now);
    monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    week.forEach((node, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      node.textContent = new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(d).slice(0, 3);
      node.toggleAttribute("today", i == (now.getDay() + 6) % 7);
    });
    // The time in words (to the nearest five minutes).
    const words = clock.querySelector(".words");
    if (words) {
      const HOURS = ["twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];
      const MINUTES = ["", "five past", "ten past", "quarter past", "twenty past", "twenty-five past", "half past", "twenty-five to", "twenty to", "quarter to", "ten to", "five to"];
      const step = Math.round(now.getMinutes() / 5) % 12;
      const carry = now.getMinutes() >= 58 ? 1 : 0;
      const hour = HOURS[(now.getHours() + (step > 6 || carry ? 1 : 0)) % 12];
      const lead = step == 0 ? "" : MINUTES[step];
      const key = `${lead}|${hour}`;
      if (words.dataset.key != key) {
        words.dataset.key = key;
        words.replaceChildren();
        const doc = words.ownerDocument;
        const add = (cls, value) => {
          const span = doc.createElementNS("http://www.w3.org/1999/xhtml", "span");
          span.className = cls;
          span.textContent = value;
          words.append(span);
        };
        add("w-its", "It's");
        if (lead) {
          add("w-lead", lead);
        }
        add("w-hour", hour);
        if (!lead) {
          add("w-lead", "o'clock");
        }
      }
    }
  },
};
