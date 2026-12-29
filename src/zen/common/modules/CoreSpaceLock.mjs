// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * Locking a space.
 * Each part is started by gZenUIManager, which is `this` in it.
 */

import { BRAND_NAME } from "chrome://browser/content/zen-components/CoreBrand.sys.mjs";
import { accentNow } from "chrome://browser/content/zen-components/CoreMasterColor.sys.mjs";

/**
 * 3 Dec 2026: locked spaces, a secret feature with shortcuts only.
 * ⌃⌥⌘K locks the space you are in (and hides every locked space); ⌃⌥⌘L
 * asks for the password (or Touch ID) and shows them again. A locked space
 * vanishes completely: its icon, its tabs, its place in menus, the Library
 * and the address bar's "Switch to Tab", and switching skips it.
 *
 * core.spaces.locked: the locked spaces (uuids). The password is
 * stored only as a PBKDF2 hash (core.spaces.lock-key). "Unlocked" is a
 * default-branch pref, so it is never saved: quitting locks again, and the
 * Mac going to sleep locks too.
 */
export function initCoreSpaceLock() {
  const LOCKED = "core.spaces.locked";
  const KEY = "core.spaces.lock-key";
  const TOUCH = "core.spaces.lock-touchid";
  const OPEN = "core.spaces.unlocked";
  const defaults = Services.prefs.getDefaultBranch("");
  if (defaults.getPrefType(OPEN) == Services.prefs.PREF_INVALID) {
    defaults.setBoolPref(OPEN, false);
  }
  const lockedIds = () => {
    try {
      const list = JSON.parse(Services.prefs.getStringPref(LOCKED, "[]"));
      return Array.isArray(list) ? list.filter(id => typeof id == "string") : [];
    } catch (e) {
      return [];
    }
  };
  const isOpen = () => defaults.getBoolPref(OPEN, false);
  const hidden = () => (isOpen() ? [] : lockedIds());
  const isHidden = uuid => hidden().includes(uuid);

  // Hiding: one generated stylesheet for every element that carries a
  // locked space's id (its tabs, icon, menu items, Library card, panel).
  const style = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
  style.id = "core-space-lock-style";
  document.documentElement.append(style);
  const css = id =>
    `[zen-workspace-id="${id}"], zen-workspace[id="${id}"], [data-uuid="${id}"] { display: none !important; }`;

  const visibleSpaces = () => gZenWorkspaces.getWorkspaces().filter(w => !isHidden(w.uuid));
  const apply = async () => {
    const ids = hidden().filter(id => /^[{}0-9a-f-]+$/i.test(id));
    // Leave a locked space before it disappears.
    const active = gZenWorkspaces.activeWorkspace;
    if (ids.includes(active)) {
      const target = visibleSpaces()[0];
      if (target) {
        await original.changeWorkspace.call(gZenWorkspaces, target);
      }
    }
    style.textContent = ids.map(css).join("\n");
  };

  // Switching never lands on a hidden space; swipes and shortcuts skip it.
  const original = {
    changeWorkspace: gZenWorkspaces.changeWorkspace,
    changeWorkspaceShortcut: gZenWorkspaces.changeWorkspaceShortcut,
  };
  gZenWorkspaces.changeWorkspace = function (workspace, ...args) {
    if (workspace && isHidden(workspace.uuid)) {
      return Promise.resolve();
    }
    return original.changeWorkspace.call(this, workspace, ...args);
  };
  gZenWorkspaces.changeWorkspaceShortcut = function (offset = 1, whileScrolling = false, disableWrap = false) {
    if (!hidden().length) {
      return original.changeWorkspaceShortcut.call(this, offset, whileScrolling, disableWrap);
    }
    const spaces = visibleSpaces();
    const index = spaces.findIndex(w => w.uuid == this.activeWorkspace);
    let target = index + offset;
    if (this.shouldWrapAroundNavigation && !disableWrap) {
      target = (target + spaces.length) % spaces.length;
    } else {
      target = Math.max(0, Math.min(spaces.length - 1, target));
    }
    return original.changeWorkspace.call(this, spaces[target], { whileScrolling });
  };

  // The address bar: no "Switch to Tab" to a tab of a hidden space.
  const controller = gURLBar?.controller;
  if (controller) {
    const notify = controller.notify;
    controller.notify = function (notification, ...params) {
      try {
        const results = params[0]?.results;
        if (Array.isArray(results) && hidden().length) {
          const secret = new Set();
          for (const tab of gBrowser.tabs) {
            if (isHidden(tab.getAttribute("zen-workspace-id"))) {
              secret.add(tab.linkedBrowser?.currentURI?.spec);
            }
          }
          for (let i = results.length - 1; i >= 0; i--) {
            const r = results[i];
            if (r?.type == 1 /* UrlbarShared.RESULT_TYPE.TAB_SWITCH */ && secret.has(r.payload?.url)) {
              results.splice(i, 1);
            }
          }
        }
      } catch (e) {
        console.error("locked spaces (address bar)", e);
      }
      return notify.call(this, notification, ...params);
    };
  }

  // Password: PBKDF2-SHA256, 200 000 rounds, random salt.
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  const derive = async (password, saltHex, rounds) => {
    const salt = new Uint8Array(saltHex.match(/../g).map(h => parseInt(h, 16)));
    const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, material, 256));
  };
  const setPassword = async password => {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const rounds = 200000;
    Services.prefs.setStringPref(KEY, `${salt}:${rounds}:${await derive(password, salt, rounds)}`);
  };
  const checkPassword = async password => {
    const [salt, rounds, digest] = Services.prefs.getStringPref(KEY, "").split(":");
    if (!salt || !digest) {
      return false;
    }
    return (await derive(password, salt, Number(rounds))) == digest;
  };
  const touchId = async () => {
    try {
      const { OSKeyStore } = ChromeUtils.importESModule("resource://gre/modules/OSKeyStore.sys.mjs");
      const result = await OSKeyStore.ensureLoggedIn("show your locked spaces", BRAND_NAME, window, false);
      return !!result?.authenticated;
    } catch (e) {
      return false;
    }
  };

  // 3 Dec 2026 (11.18 recording): the lock screen, redone. The browser is
  // veiled (frosted) behind one card: the locked space's picture and name,
  // one password field with Touch ID and an arrow inside it, and Touch ID
  // asked for at once when allowed. With several locked spaces the card
  // first shows them to pick from. Nothing else changes until it opens.
  const HTML = "http://www.w3.org/1999/xhtml";
  const make = (tag, props = {}, ...kids) => {
    const node = document.createElementNS(HTML, tag);
    for (const [k, v] of Object.entries(props)) {
      if (k == "text") {
        node.textContent = v;
      } else if (v != null) {
        node.setAttribute(k, v);
      }
    }
    node.append(...kids.filter(k => k != null && k !== ""));
    return node;
  };
  const ICONS = {
    lock: "M7 10V7a5 5 0 0 1 10 0v3M6.5 10h11A1.5 1.5 0 0 1 19 11.5v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5v-7A1.5 1.5 0 0 1 6.5 10Z",
    touch: "M12 11v3.5M8.5 12c0-2 1.6-3.5 3.5-3.5s3.5 1.5 3.5 3.5v1.5c0 2.2-.6 4.3-1.7 6M6 10.5a6.3 6.3 0 0 1 12 1.3v1.4M9.2 20a10 10 0 0 0 1.3-5.5V12a1.5 1.5 0 0 1 3 0M5.5 15.5c.3-1 .5-2.2.5-3.4M18 17.5c.2-.9.3-1.8.3-2.7",
    arrow: "M5 12h14M13 6l6 6-6 6",
    back: "M15 6l-6 6 6 6",
  };
  const icon = (name, size = 18) => {
    const SVG = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.75");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  };
  const photoOf = uuid => this.coreSpacePhotos.photoOf(uuid);
  const faceOf = (ws, size) => {
    const el = make("span", { class: "dk-lock-face" });
    el.style.setProperty("--size", `${size}px`);
    let h = 0;
    for (const ch of ws?.uuid || "") {
      h = (h * 31 + ch.charCodeAt(0)) % 360;
    }
    if (ws) {
      el.style.setProperty("--face", `hsl(${h} 55% 50%)`);
    }
    const photo = ws && photoOf(ws.uuid);
    if (photo) {
      el.style.backgroundImage = `url("${photo}")`;
      el.setAttribute("photo", "");
    } else if (ws) {
      el.textContent = ws.icon && !/^(chrome|moz|data|resource|file):/.test(ws.icon) ? ws.icon : (ws.name || "?").trim().charAt(0).toUpperCase();
    } else {
      el.append(icon("lock", Math.round(size * 0.45)));
    }
    return el;
  };
  const lockedSpaces = () => {
    const ids = lockedIds();
    return gZenWorkspaces.getWorkspaces().filter(w => ids.includes(w.uuid));
  };

  let veil = null;
  let box = null;
  const close = () => {
    const old = veil;
    veil = null;
    box = null;
    if (old) {
      old.setAttribute("closing", "");
      setTimeout(() => old.remove(), 160);
    }
  };
  const dialog = ({ face, title, note, fields = [], actions = [], onKey, back }) => {
    const reuse = veil && !veil.hasAttribute("closing");
    if (!reuse) {
      veil?.remove();
      veil = make("div", { id: "core-space-lock-veil" });
      // 8.36 recording: the card follows the skin or Settings' Master colour
      // (its actions, focus and rings), with dark or light ink for contrast.
      const accent = accentNow();
      if (accent) {
        veil.style.setProperty("--lk-master", accent.hex);
        veil.style.setProperty("--lk-master-ink", accent.ink);
        veil.style.setProperty("--lk-depth", accent.depth);
        veil.setAttribute("master", "");
      }
      veil.addEventListener("mousedown", e => {
        if (e.target == veil) {
          close();
        }
      });
      (document.getElementById("zen-main-app-wrapper") ?? document.documentElement).append(veil);
    }
    const msg = make("div", { class: "dk-lock-msg", role: "alert" });
    const backButton = back ? make("button", { class: "dk-lock-back", title: "Back", "aria-label": "Back" }, icon("back", 16)) : null;
    backButton?.addEventListener("click", back);
    box = make(
      "div",
      { id: "core-space-lock-box", role: "dialog", "aria-label": title },
      backButton,
      face ?? faceOf(null, 64),
      make("div", { class: "dk-lock-title", text: title }),
      note ? make("div", { class: "dk-lock-note", text: note }) : null,
      ...fields,
      msg,
      actions.length ? make("div", { class: "dk-lock-actions" }, ...actions) : null
    );
    box.addEventListener("keydown", e => {
      if (e.key == "Escape") {
        e.preventDefault();
        close();
      } else if (e.key == "Enter" && e.target.localName != "button") {
        e.preventDefault();
        onKey?.();
      }
      e.stopPropagation();
    });
    veil.replaceChildren(box);
    (box.querySelector("input") ?? box.querySelector("button.dk-lock-primary, .dk-lock-tile"))?.focus();
    return {
      say: text => {
        msg.textContent = text;
      },
      shake: () => box?.animate([{ transform: "translateX(-8px)" }, { transform: "translateX(8px)" }, { transform: "translateX(-4px)" }, { transform: "none" }], { duration: 260 }),
    };
  };
  const field = (placeholder, type = "password") =>
    make("input", { type, class: "dk-lock-input", placeholder, spellcheck: "false", autocomplete: "off", "aria-label": placeholder });
  const button = (text, onclick, primary = false) => {
    const b = make("button", { class: primary ? "dk-lock-btn dk-lock-primary" : "dk-lock-btn", text });
    b.addEventListener("click", onclick);
    return b;
  };
  const setLocked = list => Services.prefs.setStringPref(LOCKED, JSON.stringify([...new Set(list)]));

  // First time: create the password (and say whether Touch ID may open).
  const createPassword = then => {
    const one = field("New password");
    const two = field("Repeat password");
    const touch = make("input", { type: "checkbox", class: "dk-lock-switch" });
    touch.checked = true;
    const save = async () => {
      if (one.value.length < 4) {
        ui.say("Use at least 4 characters.");
        ui.shake();
        return;
      }
      if (one.value != two.value) {
        ui.say("The two passwords are not the same.");
        ui.shake();
        return;
      }
      await setPassword(one.value);
      Services.prefs.setBoolPref(TOUCH, touch.checked);
      close();
      then?.();
    };
    const ui = dialog({
      title: `Create your ${BRAND_NAME} password`,
      note: "Locked spaces stay hidden until this password, or Touch ID, opens them.",
      fields: [one, two, make("label", { class: "dk-lock-check" }, make("span", { text: "Also open with Touch ID" }), touch)],
      actions: [button("Cancel", close), button("Save", save, true)],
      onKey: save,
    });
  };

  const lockCurrent = () => {
    if (!Services.prefs.getStringPref(KEY, "")) {
      createPassword(lockCurrent);
      return;
    }
    const current = gZenWorkspaces.activeWorkspace;
    const list = lockedIds();
    const others = gZenWorkspaces.getWorkspaces().filter(w => w.uuid != current && !list.includes(w.uuid));
    if (!list.includes(current) && !others.length) {
      dialog({
        title: "Keep one space visible",
        note: "This is your last visible space, so it can't be locked. Make another space first.",
        actions: [button("OK", close, true)],
        onKey: close,
      });
      return;
    }
    if (!list.includes(current)) {
      setLocked([...list, current]);
    }
    defaults.setBoolPref(OPEN, false);
  };

  // Opens the locked spaces and, when one was picked, goes to it.
  // 8.02 recording: "Remove the lock" takes the space off the locked
  // list for good, so it stays open after a restart. "Just this time"
  // opens the locked spaces until MYRA quits, as before.
  const openAndGo = (target, forGood = false) => {
    if (forGood && target) {
      setLocked(lockedIds().filter(id => id != target.uuid));
    }
    close();
    defaults.setBoolPref(OPEN, true);
    if (target) {
      // The pref observer shows the spaces again first.
      setTimeout(() => gZenWorkspaces.changeWorkspace(target), 60);
    }
  };

  const unlockPrompt = targetUuid => {
    if (!Services.prefs.getStringPref(KEY, "")) {
      createPassword();
      return;
    }
    // Already open: the card offers to stop locking the space you are in.
    if (isOpen()) {
      const current = gZenWorkspaces.activeWorkspace;
      const here = gZenWorkspaces.getWorkspaces().find(w => w.uuid == current);
      const isLockedHere = lockedIds().includes(current);
      dialog({
        face: isLockedHere ? faceOf(here, 64) : null,
        title: "Locked spaces are open",
        note: isLockedHere ? "This space is locked. ⌃⌥⌘K hides your locked spaces again." : "⌃⌥⌘K locks this space and hides your locked spaces.",
        actions: [
          ...(isLockedHere
            ? [button("Stop locking this space", () => {
                setLocked(lockedIds().filter(id => id != current));
                close();
              })]
            : []),
          button("Lock now", () => {
            close();
            defaults.setBoolPref(OPEN, false);
          }),
          button("Done", close, true),
        ],
        onKey: close,
      });
      return;
    }
    const spaces = lockedSpaces();
    const target = spaces.find(w => w.uuid == targetUuid) ?? (spaces.length == 1 ? spaces[0] : null);
    // Several locked spaces: pick one first.
    if (!target && spaces.length > 1) {
      const tiles = spaces.map(ws => {
        const tile = make("button", { class: "dk-lock-tile" }, faceOf(ws, 40), make("span", { class: "dk-lock-tile-name", text: ws.name }), icon("arrow", 15));
        tile.addEventListener("click", () => unlockPrompt(ws.uuid));
        return tile;
      });
      dialog({
        title: "Locked spaces",
        note: "Choose the space to open.",
        fields: [make("div", { class: "dk-lock-tiles" }, ...tiles)],
      });
      return;
    }
    const input = field("Password");
    const canTouch = Services.prefs.getBoolPref(TOUCH, false);
    let busy = false;
    const tryPassword = async () => {
      if (busy || !input.value) {
        return;
      }
      busy = true;
      const ok = await checkPassword(input.value);
      busy = false;
      if (ok) {
        openAndGo(target, forGood());
      } else {
        input.value = "";
        ui.say("Wrong password. Try again.");
        ui.shake();
        input.focus();
      }
    };
    const tryTouch = async () => {
      if (busy) {
        return;
      }
      busy = true;
      const ok = await touchId();
      busy = false;
      if (ok) {
        openAndGo(target, forGood());
      } else if (box) {
        ui.say("Touch ID didn't open it. Use your password.");
        input.focus();
      }
    };
    const go = make("button", { class: "dk-lock-go", title: "Open", "aria-label": "Open" }, icon("arrow", 16));
    go.addEventListener("click", tryPassword);
    const row = make("div", { class: "dk-lock-field" }, input);
    if (canTouch) {
      const finger = make("button", { class: "dk-lock-touch", title: "Touch ID", "aria-label": "Touch ID" }, icon("touch", 18));
      finger.addEventListener("click", tryTouch);
      row.append(finger);
    }
    row.append(go);
    // How to open: just this time, or take the lock off for good.
    const choice = make("div", { class: "dk-lock-choice", role: "radiogroup", "aria-label": "How to open" });
    const option = (value, text) => {
      const b = make("button", { class: "dk-lock-option", role: "radio", value, text });
      b.addEventListener("click", () => {
        for (const o of choice.children) {
          o.setAttribute("aria-checked", o == b);
        }
        choice.setAttribute("value", value);
        input.focus();
      });
      return b;
    };
    choice.append(option("once", "Just this time"), option("forever", "Remove the lock"));
    choice.firstChild.setAttribute("aria-checked", "true");
    choice.lastChild.setAttribute("aria-checked", "false");
    choice.setAttribute("value", "once");
    const forGood = () => choice.getAttribute("value") == "forever";
    const ui = dialog({
      face: faceOf(target, 72),
      title: target ? target.name : "Locked spaces",
      note: canTouch ? `Enter your ${BRAND_NAME} password or use Touch ID.` : `Enter your ${BRAND_NAME} password.`,
      fields: target ? [row, choice] : [row],
      onKey: tryPassword,
      back: spaces.length > 1 ? () => unlockPrompt() : null,
    });
    if (canTouch) {
      setTimeout(() => box && tryTouch(), 250);
    }
  };

  // Locked spaces are a hidden feature: only the shortcuts open them
  // (⌃⌥⌘L / ⌃⌥⌘K), so no button shows them.
  this.coreSpaceLock = { lockCurrent, unlockPrompt, isHidden };

  // Lock again when the Mac goes to sleep.
  const sleep = { observe: () => defaults.setBoolPref(OPEN, false) };
  Services.obs.addObserver(sleep, "sleep_notification");
  const changed = () => apply();
  Services.prefs.addObserver(LOCKED, changed);
  Services.prefs.addObserver(OPEN, changed);
  window.addEventListener(
    "unload",
    () => {
      Services.obs.removeObserver(sleep, "sleep_notification");
      Services.prefs.removeObserver(LOCKED, changed);
      Services.prefs.removeObserver(OPEN, changed);
    },
    { once: true }
  );
  // Once the spaces exist, hide the locked ones (also at start-up).
  gZenWorkspaces.promiseInitialized?.then(() => apply());
}
