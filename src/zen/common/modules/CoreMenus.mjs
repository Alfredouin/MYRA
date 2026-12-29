// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * The browser's menus: tabs, page, split view and plugins.
 * Each part is started by gZenUIManager, which is `this` in it.
 */

import { ACCENT_PREFS, skinAccent } from "chrome://browser/content/zen-components/CoreMasterColor.sys.mjs";
import { BRAND_NAME } from "chrome://browser/content/zen-components/CoreBrand.sys.mjs";

/**
 * a shorter tab menu (right-click on a tab), in clear groups:
 * everyday actions, organize, customize, then "Move & Share" and "More"
 * sub-menus for what is used less, and closing last. Nothing is removed;
 * Firefox still decides which items show for the tab. It is put in order
 * each time the menu opens, after Firefox's own arranging.
 */
export function initCoreTabMenu() {
  const menu = document.getElementById("tabContextMenu");
  if (!menu) {
    return;
  }
  const GROUPS = [
    ["context_openANewTab", "context_reloadTab", "context_reloadSelectedTabs", "context_playTab",
      "context_playSelectedTabs", "context_toggleMuteTab", "context_toggleMuteSelectedTabs",
      "context_duplicateTab", "context_duplicateTabs"],
    ["context_pinTab", "context_unpinTab", "context_pinSelectedTabs", "context_unpinSelectedTabs",
      "context_zen-add-essential", "context_zen-remove-essential", "context_zenMoveToFolder",
      "context_moveTabToNewGroup", "context_moveSplitViewToNewGroup", "context_moveTabToGroup",
      "context_ungroupTab", "context_ungroupSplitView", "context_zenSplitTabs", "context_zenShareSplitView",
      "context_moveTabToSplitView", "context_separateSplitView", "context_reverseSplitView",
      "core-later-tabs", "core-impressive-menu"],
    ["context_zen-edit-tab-title", "context_zen-edit-tab-icon", "core-icon-hue",
      "context_zen-edit-pinned-page", "context_zen-reset-pinned-tab"],
    ["core-menu-move-share", "core-menu-more"],
    ["context_closeTab", "context_closeTabOptions", "context_undoCloseTab"],
  ];
  const MOVE_SHARE = ["context_moveTabOptions", "core-move-to-sidepanel", "context_reopenInContainer",
    "context_bookmarkTab", "context_bookmarkSelectedTabs", "context_addNote", "context_editNote",
    "context_shareSelectedTabs", "context_sendTabToDevice"];
  // (Firefox puts its Share item right after "Move Tab" by itself.)
  const MORE = ["context_unloadTab", "context_selectAllTabs", "context_zen-add-domain-to-routing",
    "context_askChat", "context_askChatSummarize", "context_createAITab"];
  // Separators Firefox and Zen put between their own groups: ours replace them.
  const OLD_SEPARATORS = ["context_openAndOrganizeSeparator", "context_tabStateSeparator", "context_aiSeparator",
    "context_tabToolsSeparator", "context_shareSelectedTabsSeparator", "context_sendTabToDeviceSeparator"];

  const submenu = (id, label) => {
    const m = document.createXULElement("menu");
    m.id = id;
    m.setAttribute("label", label);
    m.append(document.createXULElement("menupopup"));
    return m;
  };
  const moveShare = submenu("core-menu-move-share", "Move & Share");
  const more = submenu("core-menu-more", "More");
  // Items the browser made that may not be in the menu yet (Icon Colour).
  const find = key =>
    key.startsWith(".")
      ? menu.querySelector(key)
      : document.getElementById(key) ?? this._coreTabMenuItems?.[key] ?? null;
  const shown = el => el && !el.hidden && !el.collapsed && el.getAttribute("hidden") != "true";

  const arrange = () => {
    // Our groups, in order, at the top; each starts with its separator.
    let after = null;
    GROUPS.forEach((ids, index) => {
      let sep = document.getElementById(`core-menu-sep-${index}`);
      if (index > 0) {
        if (!sep) {
          sep = document.createXULElement("menuseparator");
          sep.id = `core-menu-sep-${index}`;
        }
        after ? after.after(sep) : menu.prepend(sep);
        after = sep;
      }
      for (const id of ids) {
        const el = id == moveShare.id ? moveShare : id == more.id ? more : find(id);
        if (el) {
          after ? after.after(el) : menu.prepend(el);
          after = el;
        }
      }
    });
    for (const id of MOVE_SHARE) {
      const el = find(id);
      if (el && el.parentNode != moveShare.menupopup) {
        moveShare.menupopup.append(el);
      }
    }
    for (const id of MORE) {
      const el = find(id);
      if (el && el.parentNode != more.menupopup) {
        more.menupopup.append(el);
      }
    }
    // Only one Share item.
    for (const extra of [...menu.querySelectorAll(".share-tab-url-item")].slice(1)) {
      extra.remove();
    }
    // "Close Duplicate Tabs" lives in "Close Multiple Tabs".
    const dupes = document.getElementById("context_closeDuplicateTabs");
    const closeMany = document.getElementById("context_closeTabOptions")?.menupopup;
    if (dupes && closeMany && dupes.parentNode != closeMany) {
      closeMany.prepend(dupes);
    }
    for (const id of OLD_SEPARATORS) {
      const el = document.getElementById(id);
      if (el) {
        el.hidden = true;
      }
    }
  };

  const tidy = () => {
    // Greyed-out items that do nothing for this tab are hidden.
    const dupes = document.getElementById("context_closeDuplicateTabs");
    if (dupes) {
      dupes.hidden = dupes.disabled;
    }
    // A sub-menu with nothing to show is hidden.
    for (const m of [moveShare, more]) {
      m.hidden = ![...m.menupopup.children].some(c => c.localName != "menuseparator" && shown(c));
    }
    // Separators: only between groups that show something, never doubled
    // or at the ends (the leftover Zen separators included).
    let lastWasItem = false;
    let pending = null;
    for (const child of menu.children) {
      if (child.localName == "menuseparator") {
        if (OLD_SEPARATORS.includes(child.id)) {
          continue;
        }
        child.hidden = true;
        if (lastWasItem) {
          pending = child;
          lastWasItem = false;
        }
      } else if (shown(child)) {
        if (pending) {
          pending.hidden = false;
          pending = null;
        }
        lastWasItem = true;
      }
    }
  };

  // Firefox adds its Share item the first time the menu opens, after this
  // has run, at the bottom: it goes next to "Move Tab".
  new MutationObserver(() => {
    const share = [...menu.children].find(c => c.classList.contains("share-tab-url-item"));
    if (!share) {
      return;
    }
    const inner = moveShare.menupopup.querySelector(".share-tab-url-item");
    if (inner) {
      share.remove();
    } else {
      (document.getElementById("context_moveTabOptions") ?? moveShare.menupopup.firstChild)?.after(share);
    }
    tidy();
  }).observe(menu, { childList: true });

  menu.addEventListener("popupshowing", event => {
    if (event.target != menu) {
      return;
    }
    try {
      arrange();
      tidy();
    } catch (e) {
      console.error("tab menu", e);
    }
  });
}

/**
 * Settings > Appearance > Menu style. "easel" draws every
 * right-click menu as a white rounded card (like the menu in Easels);
 * macOS's own menus are turned off for that, and back on for "default".
 */
/**
 * Drawn menus (Easel, Glass, Custom): one highlight per menu that glides
 * from row to row with the cursor (4.12 recording), instead of each row
 * lighting up on its own. Crossing a separator it waits a moment, so it
 * never vanishes and reappears; it fades only when the cursor leaves the
 * menu. macOS's own menus (Default) cannot be drawn on.
 */
export function initCoreMenuGlide() {
  const root = document.documentElement;
  const drawn = popup =>
    root.hasAttribute("ba-menu-easel") &&
    popup?.localName == "menupopup" &&
    popup.getAttribute("type") != "arrow" &&
    !popup.closest("#ContentSelectDropdown") &&
    !popup.classList.contains("autocomplete-richlistbox");
  const make = (popup, className) => {
    let el = popup.querySelector(`:scope > .${className}`);
    if (!el) {
      el = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
      el.className = className;
      popup.prepend(el);
    }
    return el;
  };
  const pillOf = popup => make(popup, "ba-menu-glide");
  // A still point at the list's 0, 0: the glide is placed against it (the
  // glide's own place is mid-animation while it moves).
  const originOf = popup => make(popup, "ba-menu-glide-origin");
  const hideTimers = new WeakMap();
  const moveTo = (popup, item) => {
    const pill = pillOf(popup);
    clearTimeout(hideTimers.get(popup));
    const base = originOf(popup).getBoundingClientRect();
    const r = item.getBoundingClientRect();
    const first = !pill.hasAttribute("shown");
    if (first) {
      // Appears where the cursor is (no slide in from the top).
      pill.style.transition = "none";
    }
    pill.style.width = `${r.width}px`;
    pill.style.height = `${r.height}px`;
    pill.style.transform = `translate(${r.left - base.left}px, ${r.top - base.top}px)`;
    pill.toggleAttribute("menu", item.localName == "menu");
    if (first) {
      pill.getBoundingClientRect();
      pill.style.transition = "";
    }
    pill.setAttribute("shown", "");
  };
  const hide = popup => {
    clearTimeout(hideTimers.get(popup));
    hideTimers.set(
      popup,
      setTimeout(() => {
        const pill = popup.querySelector(":scope > .ba-menu-glide");
        if (pill && !popup.querySelector(":scope > :is(menu, menuitem)[_moz-menuactive]:not([disabled])")) {
          pill.removeAttribute("shown");
        }
      }, 90)
    );
  };
  document.addEventListener(
    "DOMMenuItemActive",
    event => {
      const item = event.target;
      const popup = item?.parentElement;
      if (!drawn(popup) || item.hasAttribute("disabled") || !["menu", "menuitem"].includes(item.localName)) {
        return;
      }
      root.setAttribute("ba-menu-glide", "");
      moveTo(popup, item);
    },
    true
  );
  document.addEventListener(
    "DOMMenuItemInactive",
    event => {
      const popup = event.target?.parentElement;
      if (drawn(popup)) {
        hide(popup);
      }
    },
    true
  );
  document.addEventListener(
    "popuphidden",
    event => {
      const pill = event.target?.querySelector?.(":scope > .ba-menu-glide");
      if (pill) {
        pill.removeAttribute("shown");
        pill.style.transition = "none";
      }
    },
    true
  );
}

export function initCoreMenuStyle() {
  const PREF = "core.menus.style";
  const DESIGN = "core.menus.custom";
  // Customize > Menus (21 Nov): "custom" draws the menus in your design.
  // Easel's look is the design's defaults, so "easel" is that design.
  // The same variables as the Settings preview (menuDesignVars there).
  const DEFAULTS = {
    radius: 14, row: 32, pad: 6, width: 200, font: 13.5, weight: 400, ink: "auto", accel: true,
    bg: "auto", opacity: 100, glass: false, border: true, shadow: 30,
    hover: "auto", effect: "fill", hoverRadius: 8, separators: true, anim: "none",
  };
  const hex = v => /^#[0-9a-f]{6}$/i.test(v || "");
  const inkOn = c => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
    return (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255 > 0.6 ? "#1c1c1c" : "#ffffff";
  };
  const menuRoot = document.documentElement;
  const apply = () => {
    const style = Services.prefs.getStringPref(PREF, "default");
    const drawn = style == "easel" || style == "custom";
    menuRoot.toggleAttribute("ba-menu-easel", drawn);
    if (Services.prefs.getBoolPref("widget.macos.native-context-menus", true) == drawn) {
      Services.prefs.setBoolPref("widget.macos.native-context-menus", !drawn);
    }
    let d = { ...DEFAULTS };
    if (style == "custom") {
      try {
        d = { ...DEFAULTS, ...(JSON.parse(Services.prefs.getStringPref(DESIGN, "") || "{}") || {}) };
      } catch {}
    }
    // A skin brings its own colour for the row under the mouse.
    const hover = hex(d.hover) && !skinAccent() ? d.hover : "";
    const vars = {
      "--bam-radius": `${d.radius}px`,
      "--bam-row": `${d.row}px`,
      "--bam-pad": `${d.pad}px`,
      "--bam-minw": `${d.width}px`,
      "--bam-font": `${d.font}px`,
      "--bam-weight": String(d.weight),
      "--bam-ink": hex(d.ink) ? d.ink : "light-dark(rgb(28, 28, 32), rgb(238, 238, 242))",
      "--bam-bg-base": hex(d.bg) ? d.bg : "light-dark(rgb(255, 255, 255), rgb(38, 38, 42))",
      "--bam-opacity": `${d.opacity}%`,
      "--bam-border": d.border ? "light-dark(rgba(0, 0, 0, 0.08), rgba(255, 255, 255, 0.12))" : "transparent",
      "--bam-shadow": String(d.shadow / 100),
      "--bam-hover": hover || "var(--core-strong)",
      "--bam-hover-ink": hover ? inkOn(hover) : "var(--core-strong-ink)",
      "--bam-hover-radius": `${d.hoverRadius}px`,
    };
    for (const [k, v] of Object.entries(vars)) {
      if (drawn) {
        menuRoot.style.setProperty(k, v);
      } else {
        menuRoot.style.removeProperty(k);
      }
    }
    const attrs = {
      // "Side bar" was removed (21 Nov): Soft tint.
      "ba-menu-effect": drawn ? (["fill", "tint", "outline", "slide"].includes(d.effect) ? d.effect : "tint") : null,
      "ba-menu-anim": drawn && d.anim != "none" ? d.anim : null,
      "ba-menu-glass": drawn && d.glass ? "" : null,
      "ba-menu-noaccel": drawn && !d.accel ? "" : null,
      "ba-menu-noseps": drawn && !d.separators ? "" : null,
    };
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null) {
        menuRoot.removeAttribute(k);
      } else {
        menuRoot.setAttribute(k, v);
      }
    }
  };
  apply();
  const designPrefs = [PREF, DESIGN, ...ACCENT_PREFS];
  designPrefs.forEach(pref => Services.prefs.addObserver(pref, apply));
  window.addEventListener("unload", () => designPrefs.forEach(pref => Services.prefs.removeObserver(pref, apply)), { once: true });
}

/**
 * a shorter right-click menu on pages, links, videos and
 * images. Less-used items go into small sub-menus (Open Link in, Save &
 * Share Link, Video, Image, Inspect); nothing is removed, and Firefox still
 * decides which items apply. Greyed-out items, empty sub-menus and
 * doubled separators are hidden each time the menu opens.
 */
export function initCorePageMenu() {
  const menu = document.getElementById("contentAreaContextMenu");
  if (!menu) {
    return;
  }
  const GROUPS = [
    ["core-ctx-open-in", "Open Link in", "context-sep-open", [
      "context-openlinkinusercontext-menu", "context-openlink",
      "context-openlinkprivate", "context-openlinksmartwindow", "context-previewlink"]],
    ["core-ctx-link-more", "Save & Share Link", "context-sep-copylink", [
      "context-bookmarklink", "context-savelink", "context-sendlinktodevice"]],
    ["core-ctx-media", "Video", "context-media-sep-commands", [
      "context-media-play", "context-media-pause", "context-media-mute", "context-media-unmute",
      "context-media-playbackrate", "context-media-loop", "context-leave-dom-fullscreen",
      "context-video-fullscreen", "context-media-hidecontrols", "context-media-showcontrols",
      "context-video-pictureinpicture", "context-viewvideo", "context-video-saveimage",
      "context-savevideo", "context-saveaudio", "context-copyvideourl", "context-copyaudiourl",
      "context-sendvideo", "context-sendaudio"]],
    ["core-ctx-image-more", "More for Image", "context-sep-setbackground", [
      "context-reloadimage", "context-sendimage", "context-imagetext", "context-viewimageinfo",
      "context-viewimagedesc", "context-visual-search", "context-setDesktopBackground"]],
    ["core-ctx-inspect", "Inspect", "inspect-separator", [
      "context-viewpartialsource-selection", "context-viewsource", "context-inspect-a11y", "context-inspect"]],
  ];
  const subs = [];
  let built = false;
  const build = () => {
    built = true;
    for (const [id, label, anchorId, items] of GROUPS) {
      const sub = document.createXULElement("menu");
      sub.id = id;
      sub.setAttribute("label", label);
      const popup = document.createXULElement("menupopup");
      sub.append(popup);
      const anchor = document.getElementById(anchorId);
      // In the place of its first item that exists.
      const first = items.map(i => document.getElementById(i)).find(Boolean);
      (first ?? anchor)?.before(sub);
      for (const itemId of items) {
        const el = document.getElementById(itemId);
        if (el) {
          popup.append(el);
        }
      }
      subs.push(sub);
    }
    // A line under "Download with the browser".
    const dl = document.getElementById("core-download-with");
    if (dl && !document.getElementById("core-ctx-sep-dl")) {
      const sep = document.createXULElement("menuseparator");
      sep.id = "core-ctx-sep-dl";
      dl.after(sep);
    }
  };
  const shown = el => !el.hidden && !el.collapsed && el.getAttribute("hidden") != "true";
  const tidySeparators = list => {
    let lastItem = false;
    let pending = null;
    for (const child of list.children) {
      if (child.localName == "menuseparator") {
        if (lastItem) {
          child.hidden = false;
          if (pending) {
            pending.hidden = true;
          }
          pending = child;
          lastItem = false;
        } else {
          child.hidden = true;
        }
      } else if (shown(child)) {
        lastItem = true;
        pending = null;
      }
    }
    if (pending) {
      pending.hidden = true;
    }
  };
  const tidy = () => {
    for (const sub of subs) {
      const popup = sub.menupopup;
      // Greyed-out items do nothing here: hidden.
      for (const item of popup.children) {
        if (item.localName == "menuitem" && item.disabled && shown(item)) {
          item.hidden = true;
          item.setAttribute("ba-greyed", "true");
        }
      }
      tidySeparators(popup);
      sub.hidden = ![...popup.children].some(c => c.localName != "menuseparator" && shown(c));
    }
    // "Video" or "Audio".
    const media = document.getElementById("core-ctx-media");
    if (media) {
      const audio = window.gContextMenu?.onAudio && !window.gContextMenu?.onVideo;
      media.setAttribute("label", audio ? "Audio" : "Video");
    }
    // Greyed-out items do nothing here (Back and Forward stay, as usual).
    for (const item of menu.children) {
      if (item.localName == "menuitem" && item.disabled && shown(item) && !/^context-(back|forward|reload|stop)$/.test(item.id)) {
        item.hidden = true;
        item.setAttribute("ba-greyed", "true");
      }
    }
    tidySeparators(menu);
  };
  // Some items grey out (Select All) or light up (Copy Link to Highlight)
  // a moment after the menu opens: tidy again when that happens.
  const greyWatch = new MutationObserver(records => {
    let changed = false;
    for (const { target } of records) {
      if (target.localName != "menuitem") {
        continue;
      }
      if (target.hasAttribute("ba-greyed") && !target.disabled) {
        target.removeAttribute("ba-greyed");
        target.hidden = false;
        changed = true;
      } else if (target.disabled && shown(target)) {
        changed = true;
      }
    }
    if (changed) {
      for (const sub of subs) {
        for (const item of sub.menupopup.children) {
          if (item.hasAttribute("ba-greyed") && !item.disabled) {
            item.removeAttribute("ba-greyed");
            item.hidden = false;
          }
        }
      }
      tidy();
    }
  });
  menu.addEventListener("popuphidden", event => {
    if (event.target != menu) {
      return;
    }
    greyWatch.disconnect();
    // Give back what was hidden only for being greyed, for next time.
    for (const item of menu.querySelectorAll("[ba-greyed]")) {
      item.removeAttribute("ba-greyed");
      item.hidden = false;
    }
  });
  menu.addEventListener("popupshowing", event => {
    if (event.target != menu) {
      return;
    }
    try {
      if (!built) {
        build();
      }
      // After Firefox decided what shows.
      tidy();
      greyWatch.observe(menu, { subtree: true, attributes: true, attributeFilter: ["disabled"] });
    } catch (e) {
      console.error("page menu", e);
    }
  });
}

/**
 * right-clicking a split pair in the sidebar shows a short,
 * Dia-style menu for the pair (no AI items).
 */
export function initCoreSplitMenu() {
  const menu = document.createXULElement("menupopup");
  menu.id = "core-split-context-menu";
  document.getElementById("mainPopupSet").append(menu);
  let tabs = [];

  const item = (label, onCommand, { key, disabled } = {}) => {
    const node = document.createXULElement("menuitem");
    node.setAttribute("label", label);
    if (key) {
      node.setAttribute("acceltext", key);
    }
    if (disabled) {
      node.setAttribute("disabled", "true");
    }
    node.addEventListener("command", () => onCommand());
    return node;
  };
  const submenu = (label, fill) => {
    const node = document.createXULElement("menu");
    node.setAttribute("label", label);
    const popup = document.createXULElement("menupopup");
    node.append(popup);
    popup.addEventListener("popupshowing", e => {
      if (e.target === popup) {
        popup.replaceChildren();
        fill(popup);
        if (!popup.childElementCount) {
          popup.append(item("None", () => {}, { disabled: true }));
        }
      }
    });
    return node;
  };
  const separator = () => document.createXULElement("menuseparator");
  const caption = label => {
    const node = document.createXULElement("menucaption");
    node.setAttribute("label", label);
    return node;
  };

  const separate = () => {
    const index = gZenViewSplitter._data.findIndex(group =>
      group.tabs.includes(tabs[0])
    );
    if (index >= 0) {
      gZenViewSplitter.removeGroup(index);
    }
  };

  const build = () => {
    menu.replaceChildren();
    const allPinned = tabs.every(t => t.pinned);
    menu.append(
      item(allPinned ? "Unpin" : "Pin", () => {
        for (const t of tabs) {
          if (allPinned) {
            gBrowser.unpinTab(t);
          } else {
            gBrowser.pinTab(t);
          }
        }
      }, { key: "⇧⌘D" }),
      separator(),
      item("Separate Tabs", separate),
      item("Duplicate", () => {
        const copies = tabs.map(t => gBrowser.duplicateTab(t));
        setTimeout(() => gZenViewSplitter.splitTabs(copies, undefined, 0), 300);
      }),
      separator(),
      item("New Folder with Tabs", () => gZenFolders.createFolder(tabs, { renameFolder: true }), {
        key: "⌃⌘N",
      }),
      submenu("Move to Folder", popup => {
        for (const group of gBrowser.tabGroups) {
          if (
            !group?.isZenFolder ||
            group.isLiveFolder ||
            group.getAttribute("zen-workspace-id") !== gZenWorkspaces.activeWorkspace ||
            tabs.some(t => t.group === group)
          ) {
            continue;
          }
          const node = item(group.label, () => group.addTabs(tabs));
          if (group.iconURL) {
            node.className = "menuitem-iconic";
            node.setAttribute("image", group.iconURL);
          }
          popup.append(node);
        }
      }),
      submenu("Move to Space", popup => {
        for (const space of gZenWorkspaces.getWorkspaces()) {
          if (space.uuid == gZenWorkspaces.activeWorkspace) {
            continue;
          }
          popup.append(
            item(`${space.icon ? space.icon + "  " : ""}${space.name}`, () =>
              gZenWorkspaces.moveTabsToWorkspace(tabs, space.uuid)
            )
          );
        }
      }),
      submenu("Move to Window", popup => {
        popup.append(item("New Window", () => gBrowser.replaceTabsWithWindow(tabs)));
        for (const win of BrowserWindowTracker.orderedWindows) {
          if (win === window || win.closed || PrivateBrowsingUtils.isWindowPrivate(win)) {
            continue;
          }
          popup.append(
            item(win.gBrowser.selectedTab.label, () => {
              for (const t of tabs) {
                win.gBrowser.adoptTab(t);
              }
            })
          );
        }
      }),
      separator(),
      caption("Tabs")
    );
    for (const t of tabs) {
      const node = submenu(t.label, popup => {
        popup.append(
          item("Reload", () => gBrowser.reloadTab(t)),
          item(t.muted ? "Unmute" : "Mute", () => t.toggleMuteAudio()),
          item("Copy Link", () => {
            Cc["@mozilla.org/widget/clipboardhelper;1"]
              .getService(Ci.nsIClipboardHelper)
              .copyString(t.linkedBrowser.currentURI.spec);
          }),
          item("Remove from Split", () => gZenViewSplitter.removeTabFromGroup(t)),
          separator(),
          item("Close Tab", () => gBrowser.removeTab(t))
        );
      });
      const icon = t.getAttribute("image");
      if (icon) {
        node.className = "menu-iconic";
        node.setAttribute("image", icon);
      }
      menu.append(node);
    }
    menu.append(
      separator(),
      item("Close", () => gBrowser.removeTabs(tabs), { key: "⌘W" }),
      item("Close Other Tabs", () => {
        const others = gBrowser.visibleTabs.filter(
          t => !tabs.includes(t) && !t.pinned && !t.hasAttribute("zen-essential")
        );
        gBrowser.removeTabs(others);
      }),
      item("Close Tabs Below", () => {
        const visible = gBrowser.visibleTabs;
        const last = Math.max(...tabs.map(t => visible.indexOf(t)));
        gBrowser.removeTabs(
          visible.slice(last + 1).filter(t => !t.pinned && !t.hasAttribute("zen-essential"))
        );
      })
    );
  };

  document.getElementById("navigator-toolbox")?.addEventListener(
    "contextmenu",
    event => {
      const tab = event.target.closest?.("tab.tabbrowser-tab");
      if (!tab?.splitView || !tab.group?.hasAttribute("split-view-group")) {
        return;
      }
      const group = gZenViewSplitter._data.find(g => g.tabs.includes(tab));
      if (!group) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      tabs = [...group.tabs];
      build();
      menu.openPopupAtScreen(event.screenX, event.screenY, true, event);
    },
    true
  );
}

/**
 * The Plugins menu: the native plugins you use, in the middle of the
 * window, opened and closed by its shortcut (⌥⌘P, changeable in Settings).
 */
export function initCorePluginsMenu() {
  const PLUGINS = [
    {
      id: "shield",
      title: `${BRAND_NAME} Firewall`,
      description: "Blocks ads, trackers and fingerprinting.",
      icon: "chrome://browser/content/zen-components/line-icons/plugins/shield.svg",
      pref: "core.shield.enabled",
      open: () => this.openCoreSettingsPane("plugins", "shield"),
    },
    {
      id: "later",
      title: "Media Dock",
      get description() {
        const n = ChromeUtils.importESModule(
          "chrome://browser/content/zen-components/CoreLater.sys.mjs"
        ).CoreLater.count();
        return n ? `${n} waiting to be watched.` : "Hold \u2303\u2325 and click a video to keep it.";
      },
      icon: "chrome://browser/content/zen-components/core-later-icon.svg",
      pref: "core.later.enabled",
      open: () => this.openCoreLater(),
    },
    {
      id: "cinema",
      title: "Movie Mode",
      description: "A dark room for your movies and YouTube.",
      icon: "chrome://browser/content/zen-components/core-cinema-icon.svg",
      pref: "core.cinema.enabled",
      open: () => this.openCoreCinema(),
    },
    {
      id: "darkmode",
      title: "Dark Mode",
      description: "Every website, dark \u2014 in colors that fit.",
      icon: "chrome://browser/content/zen-components/core-darkmode-icon.svg",
      pref: "core.darkmode.enabled",
      open: () => this.openCoreSettingsPane("plugins", "darkmode"),
    },
    {
      id: "sidepanels",
      title: "Mini Browser",
      description: "A small browser floating beside your tabs.",
      icon: "chrome://browser/skin/zen-icons/sidebars-right.svg",
      pref: "core.sidepanels.enabled",
      open: () => window.gCoreSidePanels?.show(),
    },
    {
      id: "youtube",
      title: "YouTube Enhanced",
      description: "YouTube in your colour, denser and calmer.",
      icon: "chrome://browser/content/zen-components/core-youtube-icon.svg",
      pref: "core.youtube.enabled",
      open: () => this.openCoreSettingsPane("plugins", "youtube"),
    },
    {
      id: "downloader",
      title: "Download Manager",
      description: "Save videos, audio and images from this page.",
      icon: "chrome://browser/content/zen-components/core-downloader-icon.svg",
      pref: "core.downloader.enabled",
      open: () => this.openCoreDownloader(),
    },
  ];

  // Clear line icons for the floating Plugins menu (2 Dec 2026: it used the
  // square app pictures as stencils, which showed as plain squares).
  const LINE_ICON = {
    "shield": "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M12%203l7%203v5.5c0%204.4-3%208-7%209.5-4-1.5-7-5.1-7-9.5V6z%22%2F%3E%3Cpath%20d%3D%22M8.8%2012.2l2.3%202.3%204.3-4.6%22%2F%3E%3C%2Fsvg%3E",
    "later": "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M5%203h14v18l-7-5-7%205z%22%2F%3E%3Cpath%20d%3D%22M12%207v4h3%22%2F%3E%3C%2Fsvg%3E",
    "cinema": "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%223.5%22%20y%3D%229%22%20width%3D%2217%22%20height%3D%2211%22%20rx%3D%221.5%22%2F%3E%3Cpath%20d%3D%22M3.5%209l1.4-4.6%2015.2%200%20.4%204.6%22%2F%3E%3Cpath%20d%3D%22M8.3%204.4L7%209M13%204.4L11.7%209M17.7%204.4L16.4%209%22%2F%3E%3C%2Fsvg%3E",
    "darkmode": "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M19.5%2014.2A7.8%207.8%200%201%201%209.8%204.5a6.2%206.2%200%200%200%209.7%209.7z%22%2F%3E%3C%2Fsvg%3E",
    "sidepanels": "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%223%22%20y%3D%224.5%22%20width%3D%2218%22%20height%3D%2215%22%20rx%3D%222%22%2F%3E%3Cpath%20d%3D%22M14.5%204.5v15%22%2F%3E%3Cpath%20d%3D%22M16.8%208.5h2M16.8%2011.5h2%22%2F%3E%3C%2Fsvg%3E",
    "youtube": "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%222.8%22%20y%3D%225.5%22%20width%3D%2215.5%22%20height%3D%2212%22%20rx%3D%223%22%2F%3E%3Cpath%20d%3D%22M9%209l4.5%202.5L9%2014z%22%2F%3E%3Cpath%20d%3D%22M20.6%203.2l.6%201.5%201.5.6-1.5.6-.6%201.5-.6-1.5-1.5-.6%201.5-.6z%22%2F%3E%3C%2Fsvg%3E",
    "downloader": "data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M1.5%2012.5a7%207%200%201%200%2014%200a7%207%200%201%200-14%200%22%2F%3E%3Cpath%20d%3D%22M8.5%205.5c-1.9%201.8-2.9%204.2-2.9%207s1%205.2%202.9%207c1.9-1.8%202.9-4.2%202.9-7s-1-5.2-2.9-7M1.5%2012.5h14%22%2F%3E%3Cpath%20d%3D%22M19.5%207v13M16.5%2017l3%203%203-3%22%2F%3E%3C%2Fsvg%3E",
  };
  // Two looks for the Plugins menu: "list" (Command bar) and "ring" (Drop of
  // ink). Their colours are their own, whatever the Master colour.
  const LOOK_PREF = "core.plugins.menu-look";
  const pluginsLook = () => (Services.prefs.getStringPref(LOOK_PREF, "list") == "ring" ? "ring" : "list");
  const shownPlugins = () => {
    const hidden = Services.prefs.getStringPref("core.plugins.menu-hidden", "").split(",").filter(Boolean);
    return PLUGINS.filter(plugin => !hidden.includes(plugin.id));
  };
  const pluginOn = plugin => Services.prefs.getBoolPref(plugin.pref, true);
  const MARK = "chrome://browser/content/zen-components/core-mark.svg";
  const shortcutText = () => {
    try {
      const key = document.getElementById("core-plugins-menu");
      if (key?.hasAttribute("key") || key?.hasAttribute("keycode")) {
        return ShortcutUtils.prettifyShortcut(key);
      }
    } catch (e) {}
    return "";
  };
  const makeMark = () => {
    const mark = document.createElement("span");
    mark.className = "ba-plugins-mark";
    mark.style.setProperty("--mark", `url("${MARK}")`);
    return mark;
  };
  const iconOf = plugin => `url("${LINE_ICON[plugin.id] ?? plugin.icon}")`;
  // The Drop of ink: one drop with the mark in it. A plugin that is on
  // melts into it, one that is off drips away (zen-browser-ui.css draws
  // both from [on]). A click on a plugin turns it on or off; the middle
  // tells what the pointed one is, and opens it. Returns what its keys do.
  const buildRing = (box, close) => {
    const shown = shownPlugins();
    const ink = document.createElement("div");
    ink.className = "ba-ink";
    const core = document.createElement("div");
    core.className = "ba-ring-core";
    const name = document.createElement("span");
    name.className = "ba-ring-name";
    const desc = document.createElement("span");
    desc.className = "ba-ring-desc";
    const open = document.createElement("button");
    open.className = "ba-ring-open";
    open.textContent = "Open";
    core.append(makeMark(), name, desc, open);
    box.replaceChildren(ink, core);
    box.style.setProperty("--n", shown.length);
    let current = -1;
    const show = x => {
      current = x;
      nodes.forEach((node, i) => node.toggleAttribute("pointed", i == x));
      const plugin = shown[x];
      const on = !!plugin && pluginOn(plugin);
      open.hidden = !on;
      if (plugin) {
        name.textContent = plugin.title;
        desc.textContent = on ? plugin.description : "Off";
      } else {
        name.textContent = "Plugins";
        desc.textContent = shown.length
          ? `${shown.filter(pluginOn).length} of ${shown.length} on`
          : "No plugins chosen for this menu.";
      }
    };
    const nodes = shown.map((plugin, x) => {
      const blob = document.createElement("span");
      blob.className = "ba-ink-blob";
      ink.append(blob);
      const node = document.createElement("button");
      node.className = "ba-ring-node";
      node.setAttribute("role", "switch");
      node.setAttribute("aria-label", plugin.title);
      node.style.setProperty("--icon", iconOf(plugin));
      const paint = () => {
        const on = pluginOn(plugin);
        blob.toggleAttribute("on", on);
        node.toggleAttribute("on", on);
        node.setAttribute("aria-checked", on);
      };
      for (const part of [blob, node]) {
        part.style.setProperty("--i", x);
      }
      paint();
      node.addEventListener("mouseenter", () => show(x));
      node.addEventListener("click", () => {
        Services.prefs.setBoolPref(plugin.pref, !pluginOn(plugin));
        paint();
        show(x);
      });
      box.append(node);
      return node;
    });
    const manage = makeManage(close);
    const shortcut = shortcutText();
    if (shortcut) {
      const key = document.createElement("span");
      key.className = "ba-plugins-key";
      key.textContent = shortcut;
      manage.append(key);
    }
    box.append(manage);
    open.addEventListener("click", () => {
      close();
      shown[current].open();
    });
    show(-1);
    const walk = step => {
      if (shown.length) {
        show(current < 0 ? (step > 0 ? 0 : shown.length - 1) : (current + step + shown.length) % shown.length);
      }
    };
    return {
      ArrowRight: () => walk(1),
      ArrowDown: () => walk(1),
      ArrowLeft: () => walk(-1),
      ArrowUp: () => walk(-1),
      Enter: () => nodes[current]?.click(),
    };
  };

  // The Command bar: type to find a plugin. A click on a row (or Return)
  // opens it, its switch (or Space) turns it on or off; one that is off
  // turns on first. The glow behind the card leans to the chosen row (--p).
  // Returns what its keys do.
  const buildBar = (box, close) => {
    const shown = shownPlugins();
    const glow = document.createElement("div");
    glow.className = "ba-bar-glow";
    const card = document.createElement("div");
    card.className = "ba-bar-card";
    const head = document.createElement("div");
    head.className = "ba-bar-head";
    const search = document.createElement("input");
    search.className = "ba-bar-search";
    search.placeholder = "Search plugins";
    search.setAttribute("aria-label", "Search plugins");
    const list = document.createElement("div");
    list.className = "ba-bar-list";
    const empty = document.createElement("div");
    empty.className = "ba-bar-empty";
    const foot = document.createElement("div");
    foot.className = "ba-bar-foot";
    const hint = (key, text) => {
      const span = document.createElement("span");
      span.className = "ba-bar-hint";
      const cap = document.createElement("kbd");
      cap.textContent = key;
      span.append(cap, text);
      return span;
    };
    head.append(makeMark(), search, hint("esc", ""));
    foot.append(hint("↑↓", "Move"), hint("↵", "Open"), hint("space", "On or off"), makeManage(close));
    card.append(head, list, foot);
    box.replaceChildren(glow, card);
    box.style.setProperty("--n", Math.max(shown.length, 1));

    let current = null;
    // Space writes a space while a name is being typed.
    let typing = false;
    const found = () => rows.filter(row => !row.node.hidden);
    const choose = row => {
      current = row;
      rows.forEach(other => other.node.toggleAttribute("chosen", other == row));
      const at = Math.max(found().indexOf(row), 0);
      box.style.setProperty("--y", at);
      box.style.setProperty("--p", at / Math.max(shown.length - 1, 1));
    };
    const rows = shown.map(plugin => {
      const node = document.createElement("div");
      node.className = "ba-bar-row";
      const open = document.createElement("button");
      open.className = "ba-bar-open";
      open.tabIndex = -1;
      open.style.setProperty("--icon", iconOf(plugin));
      const name = document.createElement("span");
      name.className = "ba-bar-name";
      name.textContent = plugin.title;
      const desc = document.createElement("span");
      desc.className = "ba-bar-desc";
      desc.textContent = plugin.description;
      open.append(name, desc);
      const toggle = document.createElement("input");
      toggle.type = "checkbox";
      toggle.className = "ba-bar-switch";
      toggle.tabIndex = -1;
      toggle.setAttribute("role", "switch");
      toggle.setAttribute("aria-label", plugin.title);
      toggle.checked = pluginOn(plugin);
      toggle.addEventListener("change", () => Services.prefs.setBoolPref(plugin.pref, toggle.checked));
      open.addEventListener("click", () => {
        if (toggle.checked) {
          close();
          plugin.open();
        } else {
          toggle.click();
        }
      });
      node.append(open, toggle);
      const row = { node, open, toggle, words: `${plugin.title} ${plugin.description}`.toLowerCase() };
      node.addEventListener("mousemove", () => current != row && choose(row));
      return row;
    });
    list.append(...rows.map(row => row.node), empty);
    const filter = () => {
      const words = search.value.trim().toLowerCase();
      typing = !!words;
      rows.forEach(row => (row.node.hidden = !row.words.includes(words)));
      empty.hidden = !!found().length;
      empty.textContent = shown.length ? "No plugin found." : "No plugins chosen for this menu.";
      choose(found()[0]);
    };
    search.addEventListener("input", filter);
    // The keyboard stays in the search box.
    list.addEventListener("mousedown", e => e.preventDefault());
    filter();
    const walk = step => {
      const now = found();
      if (now.length) {
        typing = false;
        choose(now[(now.indexOf(current) + step + now.length) % now.length]);
      }
    };
    return {
      focus: () => search.focus(),
      ArrowDown: () => walk(1),
      ArrowUp: () => walk(-1),
      Enter: () => current?.open.click(),
      get " "() {
        return typing ? null : () => current?.toggle.click();
      },
    };
  };

  const float = document.createElement("div");
  float.id = "core-plugins-float";
  float.setAttribute("popover", "manual");
  float.setAttribute("role", "dialog");
  float.setAttribute("aria-label", "Plugins");
  let keys = null; // what the keys do in the open look
  let focused = null; // where the keyboard was before the menu
  const makeManage = close => {
    const manage = document.createElement("button");
    manage.className = "ba-plugins-manage";
    manage.textContent = "Manage plugins";
    manage.addEventListener("click", () => {
      close();
      this.openCoreSettingsPane("plugins");
    });
    return manage;
  };
  (document.getElementById("zen-main-app-wrapper") ?? document.documentElement).append(float);
  const floatOpen = () => float.matches(":popover-open") && !float.classList.contains("closing");
  const openFloat = () => {
    clearTimeout(float._closeTimer);
    float.setAttribute("look", pluginsLook());
    keys = pluginsLook() == "ring" ? buildRing(float, closeFloat) : buildBar(float, closeFloat);
    float.classList.remove("closing");
    if (!float.matches(":popover-open")) {
      focused = document.activeElement;
      float.showPopover();
    }
    keys.focus?.();
    float.classList.remove("opening");
    void float.offsetWidth; // restart the pop-in
    float.classList.add("opening");
  };
  function closeFloat() {
    if (!floatOpen()) {
      return;
    }
    if (float.contains(document.activeElement)) {
      focused?.focus();
    }
    float.classList.remove("opening");
    float.classList.add("closing");
    float._closeTimer = setTimeout(() => {
      float.classList.remove("closing");
      float.hidePopover();
    }, 220);
  }
  this.togglePluginsMenu = () => {
    if (floatOpen()) {
      closeFloat();
    } else {
      openFloat();
    }
  };
  window.addEventListener(
    "mousedown",
    e => {
      if (!floatOpen()) {
        return;
      }
      // A click on the dimmed layer behind it lands on the menu itself, so
      // the point decides: anywhere outside the card closes it.
      const r = float.getBoundingClientRect();
      const inside =
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) {
        closeFloat();
      }
    },
    true
  );
  window.addEventListener("keydown", e => e.key == "Escape" && closeFloat(), true);
  window.addEventListener(
    "keydown",
    e => {
      // "Manage plugins", reached with Tab, keeps its own Return and Space.
      if (
        !floatOpen() ||
        e.isComposing ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.target.classList?.contains("ba-plugins-manage")
      ) {
        return;
      }
      const act = keys[e.key];
      if (act) {
        act();
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true
  );
}
