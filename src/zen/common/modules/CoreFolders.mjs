// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * The colours of folders and groups.
 * Each part is started by gZenUIManager, which is `this` in it.
 */

import { nsZenUIManager } from "chrome://browser/content/ZenUIManager.mjs";
import { ACCENT_PREFS } from "chrome://browser/content/zen-components/CoreMasterColor.sys.mjs";

/**
 * a colour for each folder (right-click a folder > Folder
 * Colour). Saved per folder; "Automatic" follows the space's colour.
 */
export function initCoreFolderColors() {
  const PREF = "core.folders.colors";
  const COLORS = [
    ["Red", "#ff453a"],
    ["Orange", "#ff9f0a"],
    ["Yellow", "#ffd60a"],
    ["Green", "#30d158"],
    ["Mint", "#63e6e2"],
    ["Blue", "#0a84ff"],
    ["Indigo", "#5e5ce6"],
    ["Purple", "#bf5af2"],
    ["Pink", "#ff375f"],
    ["Brown", "#ac8e68"],
    ["Grey", "#8e8e93"],
  ];
  const read = () => {
    try {
      const value = JSON.parse(Services.prefs.getStringPref(PREF, "") || "{}");
      return value && typeof value == "object" ? value : {};
    } catch (e) {
      return {};
    }
  };
  // A folder without its own colour takes one from the top bar's colour
  // set, always the same one for the same folder.
  const hash = text => {
    let h = 0;
    for (const ch of String(text)) {
      h = (h * 31 + ch.charCodeAt(0)) | 0;
    }
    return Math.abs(h);
  };
  const paint = () => {
    const colors = read();
    const palette = nsZenUIManager.coreGroupColors(
      document.documentElement.getAttribute("zen-should-be-dark-mode") == "true"
    );
    const top = readTop();
    document.documentElement.style.setProperty(
      "--ba-group-on",
      nsZenUIManager.coreGroupInk(document.documentElement.getAttribute("zen-should-be-dark-mode") == "true")
    );
    for (const folder of document.querySelectorAll("zen-folder")) {
      folder.style.setProperty("--ba-group-auto", palette[hash(folder.id) % palette.length]);
      // A picked colour is a place in the set, drawn in the set's shade.
      const own = top[folder.id];
      const slot = nsZenUIManager.coreGroupSlot(own);
      if (slot >= 0) {
        folder.style.setProperty("--ba-top-group-color", palette[slot % palette.length]);
      } else if (own && /^#[0-9a-f]{6}$/i.test(own)) {
        folder.style.setProperty("--ba-top-group-color", own);
      } else {
        folder.style.removeProperty("--ba-top-group-color");
      }
      const color = folder.id && colors[folder.id];
      if (color && /^#[0-9a-f]{6}$/i.test(color)) {
        folder.setAttribute("core-folder-color", "true");
        folder.style.setProperty("--core-folder-color", color);
      } else {
        folder.removeAttribute("core-folder-color");
        folder.style.removeProperty("--core-folder-color");
      }
    }
  };
  const setColor = (folder, color) => {
    const colors = read();
    if (color) {
      colors[folder.id] = color;
    } else {
      delete colors[folder.id];
    }
    // Folders that no longer exist are forgotten.
    const ids = new Set([...document.querySelectorAll("zen-folder")].map(f => f.id));
    for (const id of Object.keys(colors)) {
      if (!ids.has(id) && id != folder.id) {
        delete colors[id];
      }
    }
    Services.prefs.setStringPref(PREF, JSON.stringify(colors));
  };
  this._coreSetFolderColor = setColor;
  this._coreFolderColor = folder => read()[folder?.id] || "";
  // Tabs on top: groups have colours of their own, apart from the
  // sidebar's folder colours.
  const TOP_PREF = "core.top.group-color-map";
  const readTop = () => {
    try {
      const value = JSON.parse(Services.prefs.getStringPref(TOP_PREF, "") || "{}");
      return value && typeof value == "object" ? value : {};
    } catch (e) {
      return {};
    }
  };
  // Colours picked before they were kept as places: kept as places now.
  {
    const colors = readTop();
    let changed = false;
    for (const [id, value] of Object.entries(colors)) {
      const slot = nsZenUIManager.coreGroupSlot(value);
      if (slot >= 0 && !/^slot:/.test(value)) {
        colors[id] = `slot:${slot}`;
        changed = true;
      }
    }
    if (changed) {
      Services.prefs.setStringPref(TOP_PREF, JSON.stringify(colors));
    }
  }
  this._coreTopGroupColor = folder => readTop()[folder?.id] || "";
  this._coreSetTopGroupColor = (folder, color) => {
    const colors = readTop();
    if (color) {
      colors[folder.id] = color;
    } else {
      delete colors[folder.id];
    }
    const ids = new Set([...document.querySelectorAll("zen-folder")].map(f => f.id));
    for (const id of Object.keys(colors)) {
      if (!ids.has(id) && id != folder.id) {
        delete colors[id];
      }
    }
    Services.prefs.setStringPref(TOP_PREF, JSON.stringify(colors));
  };

  const actions = document.getElementById("zenFolderActions");
  if (actions) {
    const menu = document.createXULElement("menu");
    menu.id = "context_coreFolderColor";
    menu.setAttribute("label", "Folder Colour");
    const popup = document.createXULElement("menupopup");
    menu.append(popup);
    const dot = color =>
      "data:image/svg+xml," +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.5" fill="${color}"/></svg>`
      );
    const item = (label, color) => {
      const mi = document.createXULElement("menuitem");
      mi.setAttribute("type", "radio");
      mi.setAttribute("name", "core-folder-color");
      mi.setAttribute("label", label);
      mi.dataset.color = color;
      if (color) {
        mi.className = "menuitem-iconic";
        mi.setAttribute("image", dot(color));
      }
      mi.addEventListener("command", () => {
        if (menu._folder?.id) {
          setColor(menu._folder, color);
        }
      });
      popup.append(mi);
    };
    item("Automatic", "");
    popup.append(document.createXULElement("menuseparator"));
    for (const [label, color] of COLORS) {
      item(label, color);
    }
    (document.getElementById("context_zenFolderChangeIcon") ?? actions.firstElementChild)?.after(menu);
    actions.addEventListener("popupshowing", event => {
      if (event.target !== actions) {
        return;
      }
      const target = actions.triggerNode ?? event.explicitOriginalTarget;
      const folder = target?.closest?.("zen-folder");
      menu._folder = folder?.isZenFolder ? folder : null;
      menu.hidden = !menu._folder;
      const current = (menu._folder && read()[menu._folder.id]) || "";
      for (const mi of popup.querySelectorAll("menuitem")) {
        mi.setAttribute("checked", mi.dataset.color == current);
      }
    });
  }

  paint();
  new MutationObserver(() => paint()).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["zen-should-be-dark-mode"],
  });
  for (const pref of [PREF, TOP_PREF, "core.top.group-colors", "core.top.custom-colors"]) {
    Services.prefs.addObserver(pref, paint);
    window.addEventListener("unload", () => Services.prefs.removeObserver(pref, paint), { once: true });
  }
  // The top bar's looks (Settings > Sidebar & Tabs > Top bar).
  const root = document.documentElement;
  const LOOKS = {
    "ba-top-look": ["core.top.tab-look", "chrome", ["chrome", "firefox", "proton", "opera", "gx"]],
    "ba-group-look": ["core.top.group-look", "chrome", ["classic", "glow", "brave", "chrome", "outline", "aurora", "island", "badge"]],
    // The address field's look (8.49 recording, after the earlier design's).
    // "original" (6.05 recording) = the browser's own pill, the look everyone had
    // (the others never showed over it until then).
    "ba-url-look": ["core.top.urlbar-look", "original", ["original", "filled", "outline", "glass", "minimal", "raised", "accent", "sunken"]],
  };
  // Once (6.25 recording): start on the tab you were on, not an empty tab
  // with the search open. Settings > New Tab & Start turns it back on.
  if (!Services.prefs.getBoolPref("core.startup.no-search-once", false)) {
    Services.prefs.setBoolPref("core.startup.no-search-once", true);
    Services.prefs.setBoolPref("zen.urlbar.open-on-startup", false);
  }
  // Once: everyone saw the browser's own pill whatever was picked, so keep it.
  if (!Services.prefs.getBoolPref("core.top.urlbar-look-original", false)) {
    Services.prefs.setBoolPref("core.top.urlbar-look-original", true);
    Services.prefs.setStringPref("core.top.urlbar-look", "original");
  }
  const applyLooks = () => {
    for (const [attr, [pref, fallback, allowed]] of Object.entries(LOOKS)) {
      const value = Services.prefs.getStringPref(pref, fallback);
      root.setAttribute(attr, allowed.includes(value) ? value : fallback);
    }
  };
  applyLooks();
  for (const [pref] of Object.values(LOOKS)) {
    Services.prefs.addObserver(pref, applyLooks);
    window.addEventListener("unload", () => Services.prefs.removeObserver(pref, applyLooks), { once: true });
  }
  // Tabs > Tab look > Width and Selected tab (tabs on top).
  const WIDTH_PREF = "core.top.tab-width";
  // Once (7.35 recording): every look's widest tab is now Brave's, so a
  // narrower width saved before goes back to it.
  if (!Services.prefs.getBoolPref("core.top.tab-width-brave", false)) {
    Services.prefs.setBoolPref("core.top.tab-width-brave", true);
    if (Services.prefs.getIntPref(WIDTH_PREF, 0) < 240) {
      Services.prefs.clearUserPref(WIDTH_PREF);
    }
  }
  const applyTabLook = () => {
    const width = Services.prefs.getIntPref(WIDTH_PREF, 0);
    if (width > 0) {
      root.style.setProperty("--bt-tab-max", `${Math.min(400, Math.max(60, width))}px`);
    } else {
      root.style.removeProperty("--bt-tab-max");
    }
    // A width you set holds (the row scrolls); the look's own shares a
    // full row as Brave does.
    root.toggleAttribute("ba-tab-width-fixed", width > 0);
    scheduleInk();
  };
  // Text and icons that read on the toolbar and on the tab you are on,
  // whatever their colour (26 Nov recording: dark colours in dark mode).
  // Measured from the colour each really is, since that can be the
  // space's, the accent's, a picked one or a page's own: the text gets
  // white or near-black, whichever stands out more.
  const inkOf = el => {
    if (!el) {
      return null;
    }
    const bg = window.getComputedStyle(el).backgroundColor;
    // rgb()/rgba(), or color(srgb r g b / a) for mixed colours (0 to 1).
    let m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?/.exec(bg);
    if (!m) {
      const c = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?/.exec(bg);
      m = c && [c[0], c[1] * 255, c[2] * 255, c[3] * 255, c[4]];
    }
    if (!m) {
      // oklch() (Solid colour's Brave tones): its lightness cubed is
      // close to the luminance.
      const o = /oklch\(([\d.]+)(%?)[^/)]*(?:\/ ([\d.]+))?/.exec(bg);
      if (o) {
        if (o[3] !== undefined && Number(o[3]) < 0.5) {
          return null;
        }
        const L = Number(o[1]) / (o[2] ? 100 : 1);
        const y = L ** 3;
        return 1.05 / (y + 0.05) >= (y + 0.05) / 0.059 ? "light" : "dark";
      }
    }
    if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) {
      return null;
    }
    const lin = v => {
      v /= 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const l = 0.2126 * lin(+m[1]) + 0.7152 * lin(+m[2]) + 0.0722 * lin(+m[3]);
    // Contrast with white against contrast with rgb(24, 24, 28).
    return 1.05 / (l + 0.05) >= (l + 0.05) / 0.059 ? "light" : "dark";
  };
  const setInk = (attr, ink) => {
    // A Native Skin brings its own text colours.
    if (root.hasAttribute("core-skin")) ink = null;
    if (attr == "ba-bar-ink" && root.hasAttribute("core-docked-bar") && root.hasAttribute("core-top-tabs") && !root.hasAttribute("ba-hide-toolbar")) ink = null;
    if (ink) {
      if (root.getAttribute(attr) != ink) {
        root.setAttribute(attr, ink);
      }
    } else if (root.hasAttribute(attr)) {
      root.removeAttribute(attr);
    }
  };
  const measureInk = () => {
    if (!root.hasAttribute("core-top-tabs")) {
      setInk("ba-bar-ink", null);
      setInk("ba-sel-ink", null);
      return;
    }
    const navbar = document.getElementById("zen-appcontent-navbar-wrapper");
    setInk("ba-bar-ink", inkOf(navbar));
    // The joined looks' tab you are on copies the toolbar's colour as it
    // is drawn (the New Tab colour tints the toolbar on the New Tab page
    // only, and the tab stayed white above a dark bar). Only that tab
    // reads it, never the toolbar, so this cannot feed back into itself.
    const live = navbar && window.getComputedStyle(navbar).backgroundColor;
    const opaque = live && !/rgba\([^)]*,\s*0(\.\d+)?\)$|\/ 0(\.\d+)?\)$|transparent/.test(live);
    // Set on the tab bar's container (not the window's root, whose style
    // changes are watched by other checks that then ran every frame).
    const holder = document.getElementById("navigator-toolbox") ?? root;
    if (opaque) {
      if (holder.style.getPropertyValue("--ba-bar-live") != live) {
        holder.style.setProperty("--ba-bar-live", live);
      }
    } else if (holder.style.getPropertyValue("--ba-bar-live")) {
      holder.style.removeProperty("--ba-bar-live");
    }
    // The tab you are on is measured as the toolbar is.
    setInk("ba-sel-ink", root.getAttribute("ba-bar-ink"));
  };
  let inkFrame = 0;
  let inkTimer = 0;
  // Once the change is drawn, and again when its colour fade has ended.
  const scheduleInk = () => {
    inkFrame ||= requestAnimationFrame(() => {
      inkFrame = 0;
      measureInk();
    });
    clearTimeout(inkTimer);
    inkTimer = setTimeout(measureInk, 380);
  };
  gBrowser.tabContainer.addEventListener("TabSelect", scheduleInk);
  window.addEventListener("ZenWorkspacesUIUpdate", scheduleInk);
  // While the toolbar fades to a new colour, the tab follows it frame by
  // frame.
  {
    const navbar = document.getElementById("zen-appcontent-navbar-wrapper");
    let fading = 0;
    let followFrame = 0;
    const follow = () => {
      followFrame = 0;
      measureInk();
      if (fading > 0) {
        followFrame = requestAnimationFrame(follow);
      }
    };
    const isOwnBackground = e => e.target == navbar && e.propertyName.startsWith("background");
    navbar?.addEventListener("transitionrun", e => {
      if (isOwnBackground(e)) {
        fading++;
        followFrame ||= requestAnimationFrame(follow);
      }
    });
    for (const type of ["transitionend", "transitioncancel"]) {
      navbar?.addEventListener(type, e => {
        if (isOwnBackground(e)) {
          fading = Math.max(0, fading - 1);
          if (!fading) {
            measureInk();
          }
        }
      });
    }
  }
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", scheduleInk);
  // A page's colour, the space's colour and the look all land on the
  // window's root.
  new MutationObserver(scheduleInk).observe(root, {
    attributes: true,
    attributeFilter: ["style", "core-top-tabs", "ba-top-look", "ba-space-solid", "zen-workspace-id", "lwtheme"],
  });
  for (const pref of [...ACCENT_PREFS, "zen.view.window.scheme"]) {
    Services.prefs.addObserver(pref, scheduleInk);
    window.addEventListener("unload", () => Services.prefs.removeObserver(pref, scheduleInk), { once: true });
  }
  applyTabLook();
  for (const pref of [WIDTH_PREF, "core.top.tab-look"]) {
    Services.prefs.addObserver(pref, applyTabLook);
    window.addEventListener("unload", () => Services.prefs.removeObserver(pref, applyTabLook), { once: true });
  }
  // The second row's Library button (tabs on top): opens the floating
  // Library window, as the sidebar's own button does.
  const target = document.getElementById("nav-bar-customization-target") ?? document.getElementById("nav-bar");
  if (target && !document.getElementById("core-top-library-button")) {
    const make = (id, tip, onCommand) => {
      const button = document.createXULElement("toolbarbutton");
      button.id = id;
      button.className = "toolbarbutton-1 chromeclass-toolbar-additional";
      button.setAttribute("tooltiptext", tip);
      button.setAttribute("removable", "false");
      button.addEventListener("command", onCommand);
      target.append(button);
      return button;
    };
    // The second row's tools, as in the earlier design: Downloads, Side Panels,
    // Library, then the space you are in (like a profile picture).
    make("core-top-downloads-button", "Downloads", () => customElements.get("zen-library")?.toggle("downloads"));
    make("core-top-panels-button", "Mini Browser (\u2325\u2318S)", () => window.gCoreSidePanels?.toggle());
    make("core-top-library-button", "Library (\u2325\u21e7L)", () =>
      document.getElementById("cmd_zenToggleLibrary")?.doCommand()
    );
    // The space you are in, shown like a profile picture; a click opens
    // a card like the earlier design's profile card (see openCard).
    const space = make("core-top-space-button", "Spaces", () => openCard());
    const avatar = document.createXULElement("hbox");
    avatar.className = "ba-space-avatar";
    space.append(avatar);
    // A picture for each space, like a profile picture (coreSpacePhotos).
    const photoOf = uuid => this.coreSpacePhotos.photoOf(uuid);
    const choosePhoto = () => this.coreSpacePhotos.choose(gZenWorkspaces.activeWorkspace);
    const paintAvatar = () => {
      const ws = gZenWorkspaces.getActiveWorkspaceFromCache?.();
      if (!ws) {
        return;
      }
      const photo = photoOf(ws.uuid);
      avatar.toggleAttribute("photo", !!photo);
      if (photo) {
        avatar.style.setProperty("--ba-space-photo", `url("${photo}")`);
      } else {
        avatar.style.removeProperty("--ba-space-photo");
      }
      const icon = ws.icon && !/^(chrome|moz|data|resource):/.test(ws.icon) ? ws.icon : (ws.name || "?").trim().charAt(0).toUpperCase();
      avatar.textContent = icon;
      space.setAttribute("tooltiptext", `Space: ${ws.name}`);
      // Live: read here, it made every colour change measure the window.
      avatar.style.setProperty("--ba-space-color", "var(--core-bar-strong, var(--core-strong))");
      avatar.style.setProperty("--avatar-ink", "var(--core-bar-ink, var(--core-strong-ink))");
    };
    // The card, as the earlier design's profile card: the space you are in (its
    // photo, name and main Google account), the other spaces to switch
    // to, and New space / Manage at the bottom.
    const card = document.createElement("div");
    card.id = "core-space-card";
    card.setAttribute("popover", "manual");
    document.documentElement.append(card);
    const mainAccount = ws => {
      try {
        const { CoreSpaces } = ChromeUtils.importESModule(
          "chrome://browser/content/zen-components/CoreSpaces.sys.mjs"
        );
        return CoreSpaces.mainAccounts()[String(ws.containerTabId || 0)] || "";
      } catch (e) {
        return "";
      }
    };
    const colorOf = ws => {
      if (ws.uuid == gZenWorkspaces.activeWorkspace) {
        return "var(--core-strong)";
      }
      let h = 0;
      for (const ch of ws.uuid || ws.name || "") {
        h = (h * 31 + ch.charCodeAt(0)) % 360;
      }
      return `hsl(${h} 55% 52%)`;
    };
    const face = (ws, size) => {
      const el = document.createElement("span");
      el.className = "bsc-avatar";
      el.style.setProperty("--size", `${size}px`);
      el.style.setProperty("--avatar", colorOf(ws));
      if (ws.uuid == gZenWorkspaces.activeWorkspace) {
        el.style.setProperty("--avatar-ink", "var(--core-strong-ink)");
      }
      const photo = photoOf(ws.uuid);
      if (photo) {
        el.style.backgroundImage = `url("${photo}")`;
        el.setAttribute("photo", "");
      } else {
        el.textContent =
          ws.icon && !/^(chrome|moz|data|resource|file):/.test(ws.icon)
            ? ws.icon
            : (ws.name || "?").trim().charAt(0).toUpperCase();
      }
      return el;
    };
    const node = (tag, cls, text) => {
      const el = document.createElement(tag);
      el.className = cls;
      if (text != null) {
        el.textContent = text;
      }
      return el;
    };
    const closeCard = () => card.matches(":popover-open") && card.hidePopover();
    const outside = event => {
      if (!card.contains(event.target) && !space.contains(event.target)) {
        closeCard();
      }
    };
    const onKey = event => {
      if (event.key == "Escape") {
        event.preventDefault();
        closeCard();
      }
    };
    card.addEventListener("toggle", event => {
      space.toggleAttribute("open", event.newState == "open");
      if (event.newState == "closed") {
        window.removeEventListener("mousedown", outside, true);
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("blur", closeCard);
      }
    });
    const act = fn => () => {
      closeCard();
      fn();
    };
    const button = (cls, text, run) => {
      const el = node("button", cls, text);
      el.addEventListener("click", run);
      return el;
    };
    const newSpace = act(() => gZenWorkspaces.openWorkspaceCreation());
    const manage = act(() => customElements.get("zen-library")?.toggle("spaces"));
    const pickPhoto = act(() => choosePhoto());
    const nameOf = ws => {
      const text = node("span", "bsc-text");
      text.append(node("span", "bsc-name", ws.name));
      const mail = mainAccount(ws);
      if (mail) {
        text.append(node("span", "bsc-email", mail));
      }
      return text;
    };
    // Its looks (Settings > Appearance > Skins, core.top.space-card). Each
    // gets the space you are in, the others, and the way to remove its photo
    // (null when it has none).
    const classicCard = (me, others, removePhoto) => {
      const head = node("div", "bsc-me");
      const big = face(me, 52);
      big.classList.add("bsc-photo");
      big.title = "Choose a photo for this space";
      big.addEventListener("click", pickPhoto);
      const who = node("div", "bsc-me-text");
      who.append(node("div", "bsc-me-name", me.name));
      const email = mainAccount(me);
      if (email) {
        who.append(node("div", "bsc-me-email", email));
      }
      const tags = node("div", "bsc-me-tags");
      tags.append(node("span", "bsc-pill", "This space"), button("bsc-link", removePhoto ? "Change photo" : "Add photo", pickPhoto));
      if (removePhoto) {
        tags.append(button("bsc-link", "Remove", removePhoto));
      }
      who.append(tags);
      head.append(big, who);
      card.append(head);
      if (others.length) {
        card.append(node("div", "bsc-label", "Switch to"));
        others.forEach((ws, i) => {
          const row = button("bsc-row", null, act(() => gZenWorkspaces.changeWorkspace(ws)));
          row.style.setProperty("--i", i);
          row.append(face(ws, 28), nameOf(ws));
          card.append(row);
        });
      } else {
        card.append(node("div", "bsc-hint", "Add a space to keep work, study or anything else apart: its own tabs, accounts and history."));
      }
      const foot = node("div", "bsc-foot");
      foot.append(button("bsc-button", "New space", newSpace), button("bsc-button", "Manage", manage));
      card.append(foot);
    };
    const icon = name => {
      const el = node("span", "bsc-icon");
      el.style.setProperty("--icon", `url("chrome://browser/content/zen-components/line-icons/${name}.svg")`);
      return el;
    };
    const actionItem = (name, text, run) => {
      const item = button("bsc-item", null, run);
      item.append(icon(name), node("span", "bsc-text", text));
      return item;
    };
    const spaceItem = ws => {
      const item = button("bsc-item", null, act(() => gZenWorkspaces.changeWorkspace(ws)));
      item.append(face(ws, 30), nameOf(ws));
      return item;
    };
    const lastItems = () => [node("div", "bsc-line"), actionItem("plus", "New space", newSpace), actionItem("grid", "Manage spaces", manage)];
    const plainCard = (me, others, removePhoto) => {
      const mine = spaceItem(me);
      mine.setAttribute("aria-current", "true");
      mine.append(icon("check"));
      card.append(
        mine,
        ...others.map(spaceItem),
        node("div", "bsc-line"),
        actionItem("picture", removePhoto ? "Change photo" : "Add photo", pickPhoto),
        ...(removePhoto ? [actionItem("trash", "Remove photo", removePhoto)] : []),
        ...lastItems()
      );
    };
    const coverCard = (me, others, removePhoto) => {
      const cover = node("div", "bsc-cover");
      const photo = photoOf(me.uuid);
      if (photo) {
        cover.style.setProperty("--photo", `url("${photo}")`);
      }
      const acts = node("div", "bsc-cover-acts");
      acts.append(button("bsc-cover-act", removePhoto ? "Change photo" : "Add photo", pickPhoto));
      if (removePhoto) {
        acts.append(button("bsc-cover-act", "Remove", removePhoto));
      }
      cover.append(nameOf(me), acts);
      card.append(cover, ...others.map(spaceItem), ...lastItems().slice(others.length ? 0 : 1));
    };
    const fillCard = () => {
      const spaces = gZenWorkspaces.getWorkspaces();
      const me = spaces.find(ws => ws.uuid == gZenWorkspaces.activeWorkspace) ?? spaces[0];
      // Locked spaces never show here while they are hidden (11.18 recording).
      const others = spaces.filter(ws => ws != me && !gZenUIManager.coreSpaceLock?.isHidden(ws.uuid));
      const removePhoto = photoOf(me.uuid)
        ? () => {
            this.coreSpacePhotos.remove(me.uuid);
            fillCard();
          }
        : null;
      const look = Services.prefs.getStringPref("core.top.space-card", "");
      const draw = { plain: plainCard, cover: coverCard }[look];
      card.replaceChildren();
      if (draw) {
        card.setAttribute("look", look);
      } else {
        card.removeAttribute("look");
      }
      (draw ?? classicCard)(me, others, removePhoto);
    };
    const openCard = () => {
      if (card.matches(":popover-open")) {
        closeCard();
        return;
      }
      fillCard();
      const r = space.getBoundingClientRect();
      card.style.top = `${Math.round(r.bottom + 6)}px`;
      // The avatar may sit at the left (Fixed address row): open the card
      // under it, growing to the right, instead of squeezing it at the edge.
      if (r.left + r.width / 2 < window.innerWidth / 2) {
        card.style.right = "auto";
        card.style.left = `${Math.round(Math.max(8, r.left))}px`;
        card.style.transformOrigin = "top left";
      } else {
        card.style.left = "auto";
        card.style.right = `${Math.round(Math.max(8, window.innerWidth - r.right))}px`;
        card.style.transformOrigin = "top right";
      }
      card.showPopover();
      setTimeout(() => {
        window.addEventListener("mousedown", outside, true);
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("blur", closeCard);
      }, 0);
    };
    this._coreSpaceCard = openCard;
    paintAvatar();
    window.addEventListener("ZenWorkspaceAttached", paintAvatar);
    window.addEventListener("ZenWorkspacesUIUpdate", paintAvatar);
    gBrowser.tabContainer.addEventListener("TabSelect", () => setTimeout(paintAvatar, 50));
    setTimeout(paintAvatar, 1500);
    // 8.20 recording: switching spaces (a swipe, a shortcut, the card)
    // must repaint the picture at once; nothing above fires for every
    // switch. The active space is saved to this pref on each switch.
    const onSpaceSwitch = () => {
      paintAvatar();
      requestAnimationFrame(paintAvatar);
    };
    Services.prefs.addObserver("zen.workspaces.active", onSpaceSwitch);
    // A picture changed here or in the Library.
    Services.prefs.addObserver(this.coreSpacePhotos.PHOTO_PREF, paintAvatar);
    // 9.08 recording (17 Dec 2026): the picture is round, or long: a very
    // rounded bar of the chosen length (Settings > Tools > Spaces). The
    // button's CSS reads --ba-space-w, --ba-space-r and, for its hover
    // (the same bar, 4px further out), --ba-space-hover-r.
    const shapeAvatar = () => {
      if (Services.prefs.getStringPref("core.top.space-shape", "round") == "long") {
        const length = Math.min(90, Math.max(30, Services.prefs.getIntPref("core.top.space-length", 56)));
        space.style.setProperty("--ba-space-w", `${length}px`);
        space.style.setProperty("--ba-space-r", "9px");
        space.style.setProperty("--ba-space-hover-r", "13px");
      } else {
        space.style.removeProperty("--ba-space-w");
        space.style.removeProperty("--ba-space-r");
        space.style.removeProperty("--ba-space-hover-r");
      }
    };
    shapeAvatar();
    Services.prefs.addObserver("core.top.space-shape", shapeAvatar);
    Services.prefs.addObserver("core.top.space-length", shapeAvatar);
    window.addEventListener("unload", () => {
      Services.prefs.removeObserver("zen.workspaces.active", onSpaceSwitch);
      Services.prefs.removeObserver(this.coreSpacePhotos.PHOTO_PREF, paintAvatar);
      Services.prefs.removeObserver("core.top.space-shape", shapeAvatar);
      Services.prefs.removeObserver("core.top.space-length", shapeAvatar);
    }, { once: true });
  }
  // Folders restored, created or moved between spaces.
  let queued = false;
  new MutationObserver(() => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        paint();
      });
    }
  }).observe(gBrowser.tabContainer, { childList: true, subtree: true });
}
