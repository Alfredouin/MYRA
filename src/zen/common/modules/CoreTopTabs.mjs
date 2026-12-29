// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * The tab row on top: how it opens and closes tabs, its groups and its animations.
 * Each part is started by gZenUIManager, which is `this` in it.
 */

import { nsZenUIManager } from "chrome://browser/content/ZenUIManager.mjs";
import { siteName } from "chrome://browser/content/zen-components/CoreTabLooks.mjs";

/**
 * 6.25 recording: on launch the window showed every tab separated, a
 * plain address field and grey colours for a moment before the session,
 * the merges and the look came back. The window's contents stay hidden
 * (zen-browser-ui.css, :root:not([core-ready])) until the session is
 * back and the merges are drawn, then fade in once. CSS shows them after
 * 4 s whatever happens, so a window can never stay empty.
 */
export function initCoreStartReveal() {
  const root = document.documentElement;
  let done = false;
  const show = () => {
    if (done) {
      return;
    }
    done = true;
    requestAnimationFrame(() => requestAnimationFrame(() => root.setAttribute("core-ready", "true")));
  };
  setTimeout(show, 3500);
  const restored = SessionStore.promiseAllWindowsRestored;
  if (!restored) {
    show();
    return;
  }
  // 10.01 recording: closing the window and opening it again (the Dock)
  // showed every tab separated for a moment, then the merges snapped
  // back. The whole session was already back then, so the window showed
  // at once; its own tabs only came back a moment later (SessionStore
  // restores the closed window into it after "load"). So: wait for the
  // page to load, and if this window is being restored, for that to end.
  // Then put the merges back and lay out the row at once, and only then
  // show the window.
  let restoring = false;
  let windowBack = false;
  let loaded = document.readyState == "complete";
  let sessionBack = false;
  const reveal = () => {
    if (done) {
      return;
    }
    try {
      this._coreMergeFlush?.();
    } catch (e) {}
    show();
  };
  const check = () => {
    if (sessionBack && loaded && (!restoring || windowBack)) {
      // A moment more for a restore that starts just after load.
      setTimeout(() => {
        if (!restoring || windowBack) {
          reveal();
        }
      }, 120);
    }
  };
  window.addEventListener("SSWindowStateBusy", () => {
    restoring = true;
  });
  window.addEventListener("SSWindowRestoring", () => {
    restoring = true;
  });
  window.addEventListener("SSWindowRestored", () => {
    windowBack = true;
    reveal();
  });
  if (!loaded) {
    window.addEventListener(
      "load",
      () => {
        loaded = true;
        check();
      },
      { once: true }
    );
  }
  restored.then(
    () => {
      sessionBack = true;
      check();
    },
    show
  );
}

/**
 * The browser pinned arrow (4 Dec 2026): with tabs on top, pinned tabs and
 * Essentials fold into one small arrow. Click it for the list (the same card
 * a merge opens, see initCoreSiteStacks); the one you
 * pick shows in its place until you leave it.
 */
export function initCorePinnedArrow() {
  const root = document.documentElement;
  const target = document.getElementById("TabsToolbar-customization-target");
  const tabs = document.getElementById("tabbrowser-tabs");
  if (!target || !tabs) return;
  const HTML = "http://www.w3.org/1999/xhtml";
  const P = "core.pinned-arrow.";
  // The skins whose open tab is one piece with the address row.
  const JOINED_SKINS = ["kinesthetica", "wireframe", "paper", "chromedark", "fern"];
  if (!window.CorePinnedArrowSVG) {
    Services.scriptloader.loadSubScript("chrome://browser/content/zen-components/core-pinned-arrow.js", window);
  }
  const btn = document.createXULElement("toolbarbutton");
  btn.id = "core-pinned-arrow";
  btn.className = "toolbarbutton-1";
  btn.setAttribute("tooltiptext", "Essentials & pinned");
  btn.setAttribute("ba-stack-name", "Essentials & pinned");
  btn.setAttribute("removable", "false");
  const glyph = document.createElementNS(HTML, "span");
  glyph.className = "core-pa-glyph";
  const seat = document.createElementNS(HTML, "span");
  seat.className = "core-seat";
  btn.append(glyph, seat);
  target.insertBefore(btn, tabs);
  // Its place, first on the row: without one, Firefox puts it last each time
  // it rebuilds the row (switching to vertical tabs and back).
  CustomizableUI.addWidgetToArea(btn.id, CustomizableUI.AREA_TABSTRIP, 0);
  // What folds into the arrow: Essentials, and pinned tabs outside a group.
  const isFolded = t => t.hasAttribute("zen-essential") || (t.pinned && !t.hasAttribute("zen-empty-tab") && !!t.parentElement?.classList.contains("zen-workspace-pinned-tabs-section"));
  const folded = () =>
    gBrowser.tabs.filter(t => isFolded(t) && !t.hidden && !t.closing && (t.hasAttribute("zen-essential") || gZenWorkspaces.activeWorkspaceElement?.contains(t)));
  let drawn = ""; // what the arrow was last drawn for
  // A tile shows its site's name and icon only (12.28 recording: page titles
  // come and go with messages). Both stay as they were while a sleeping tab
  // wakes: it is blank, with no icon, until its page is back.
  const known = new WeakMap();
  const siteOf = tab => {
    const uri = tab.linkedBrowser?.currentURI;
    const was = known.get(tab);
    if (was && (!uri || uri.spec == "about:blank")) {
      return was;
    }
    const site = uri?.prePath ?? "";
    const icon = tab.getAttribute("image") || (was?.site == site ? was.icon : "");
    const now = { site, icon, name: tab.zenStaticLabel || siteName.call(this, tab) };
    known.set(tab, now);
    return now;
  };
  // The tile grows out of the arrow, turns from one tab into the next, and
  // folds back into the arrow (same recording); alike for all eight looks.
  let seated = null;
  let moves = [];
  const stopMoves = () => {
    moves.forEach(a => a.cancel());
    moves = [];
  };
  const px = n => `${n.toFixed(1)}px`;
  const play = (to, paint) => {
    const was = seated;
    seated = to;
    if (btn.hidden || (was && was == to) || (!was && !to) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      if (!to) {
        stopMoves();
      }
      paint();
      return;
    }
    // Where it is now, also halfway through an earlier move.
    const w0 = seat.getBoundingClientRect().width;
    const face = seat.querySelector(".core-seat-face");
    const faceBox = face?.getBoundingClientRect();
    const faceLeft = w0 ? faceBox.left - seat.getBoundingClientRect().left : 0;
    stopMoves();
    const anim = (el, frames, more) => {
      const a = el.animate(frames, { duration: 280, easing: "cubic-bezier(.2, .8, .2, 1)", ...more });
      moves.push(a);
      return a;
    };
    if (to && w0) {
      // From one tab to the next: the width turns, the names cross.
      paint();
      anim(seat, { width: [px(w0), px(seat.getBoundingClientRect().width)] });
      const next = seat.querySelector(".core-seat-face");
      if (next != face) {
        face.classList.add("core-seat-gone");
        Object.assign(face.style, { left: px(faceLeft), width: px(faceBox.width) });
        seat.append(face);
        const out = anim(face, { opacity: [1, 0], translate: ["0 0", "0 -8px"] }, { duration: 160 });
        out.onfinish = out.oncancel = () => face.remove();
        anim(next, { opacity: [0, 1], translate: ["0 8px", "0 0"] });
      }
    } else {
      btn.removeAttribute("seated");
      const rest = btn.getBoundingClientRect();
      const ink = getComputedStyle(btn).color;
      if (to) {
        paint();
      } else {
        btn.setAttribute("seated", "true");
      }
      const tip = seat.querySelector(".core-seat-arrow");
      const tipBox = tip?.getBoundingClientRect();
      const now = getComputedStyle(seat);
      // Folded: only the arrow, where the plain one stands.
      const folded = {
        width: px(rest.width), paddingInlineStart: "0px", paddingInlineEnd: px(tip ? (rest.width - tipBox.width) / 2 : 0),
        gap: "0px", backgroundColor: "transparent", boxShadow: "none", color: ink,
      };
      const open = Object.fromEntries(Object.keys(folded).map(name => [name, now[name]]));
      const way = to ? {} : { direction: "reverse", easing: "cubic-bezier(.8, 0, .8, .2)", duration: 240 };
      const main = anim(seat, [folded, open], way);
      for (const pseudoElement of ["::before", "::after"]) {
        anim(seat, { opacity: [0, 1] }, { ...way, pseudoElement });
      }
      anim(seat.querySelector(".core-seat-face"), { opacity: [0, 0, 1] }, way);
      if (tip) {
        const middle = box => box.top + box.height / 2;
        anim(tip, { translate: [`0 ${px(middle(rest) - middle(tipBox))}`, "0 0"], borderColor: ["transparent", getComputedStyle(tip).borderInlineStartColor] }, way);
      }
      if (!to) {
        main.onfinish = () => {
          stopMoves();
          paint();
          if (!tip) {
            anim(glyph, [{ opacity: 0 }, {}]);
          }
        };
      }
    }
    // The groups' lines follow the row as it moves.
    const [first] = moves;
    const lines = () => {
      this._coreDrawNow?.();
      if (first.playState == "running") {
        requestAnimationFrame(lines);
      }
    };
    requestAnimationFrame(lines);
  };
  // On an Essential or a pinned tab, that tab shows in the arrow's place
  // (owner, 28 Dec: eight looks, Settings > Tabs > Arrow).
  const draw = on => {
    const shape = [
      Services.prefs.getStringPref(P + "look", "chevron"),
      Services.prefs.getIntPref(P + "size", 12),
      Services.prefs.getIntPref(P + "weight", 20) / 10,
    ];
    const wanted = Services.prefs.getStringPref(P + "seat", "tab");
    const look = window.CorePinnedSeatLooks.some(([id]) => id == wanted) ? wanted : "tab";
    const skin = Services.prefs.getStringPref("core.skin", "");
    const joined = skin ? JOINED_SKINS.includes(skin) : root.getAttribute("ba-top-look") == "chrome";
    const all = folded().map(tab => ({ tab, on: tab == on, ...siteOf(tab) }));
    const tabs = on ? all : [];
    const now = JSON.stringify([shape, on && [look, joined, tabs.map(t => [t.tab.id, t.on, t.name, t.icon])]]);
    if (now == drawn) {
      return;
    }
    drawn = now;
    if (on) {
      btn.setAttribute("context", "tabContextMenu");
    } else {
      btn.removeAttribute("context");
    }
    btn.setAttribute("tooltiptext", on ? siteOf(on).name : "Essentials & pinned");
    play(on, () => {
      btn.toggleAttribute("seated", !!on);
      const arrow = window.CorePinnedArrowSVG(...shape);
      if (on) {
        window.CorePinnedSeat(seat, { look, joined, tabs, arrow });
      } else {
        glyph.replaceChildren(arrow);
      }
    });
  };
  btn.addEventListener("mousedown", e => {
    if (e.button != 0) return;
    e.preventDefault();
    // The mini dock: another icon goes to its tab.
    const tab = e.target.closest(".core-seat-tab")?.tab;
    if (tab && !tab.selected) {
      gBrowser.selectedTab = tab;
      return;
    }
    btn._coreStack = folded();
    this._coreTabList.toggle(btn);
  });
  // ⌘W on an Essential or a pinned tab only returns to the tab you were on
  // (no unload, so no reload).
  let lastPlain = null;
  gBrowser.tabContainer.addEventListener("TabSelect", () => {
    const t = gBrowser.selectedTab;
    if (t && !isFolded(t)) lastPlain = t;
  });
  const backToLast = () => {
    const plain = lastPlain?.isConnected && !lastPlain.closing && !lastPlain.hidden ? lastPlain : gBrowser.visibleTabs.findLast(t => !t.hasAttribute("zen-essential") && !t.pinned);
    if (plain) gBrowser.selectedTab = plain;
  };
  window.addEventListener(
    "keydown",
    e => {
      if (!root.hasAttribute("core-pinned-fold") || !e.metaKey || e.key.toLowerCase() != "w" || e.shiftKey || e.altKey) return;
      if (!isFolded(gBrowser.selectedTab)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      backToLast();
    },
    true
  );
  const { list } = this._coreTabList;
  list.addEventListener("toggle", e => btn.toggleAttribute("open", e.newState == "open" && list._head == btn));
  const sync = () => {
    const on = root.hasAttribute("core-top-tabs") && !Services.prefs.getBoolPref("zen.tabs.vertical", true);
    root.toggleAttribute("core-pinned-fold", on);
    btn.hidden = !on;
    if (on) {
      const sel = gBrowser.selectedTab;
      draw(isFolded(sel) ? sel : null);
    }
  };
  const later = () => setTimeout(sync, 0);
  for (const ev of ["TabSelect", "TabPinned", "TabUnpinned", "TabClose", "TabOpen", "TabMove", "TabAttrModified"]) gBrowser.tabContainer.addEventListener(ev, later);
  new MutationObserver(later).observe(root, { attributes: true, attributeFilter: ["core-top-tabs", "ba-top-look"] });
  const watched = ["zen.tabs.vertical", "core.skin", ...["look", "size", "weight", "seat"].map(n => P + n)];
  for (const n of watched) Services.prefs.addObserver(n, later);
  window.addEventListener("unload", () => {
    for (const n of watched) Services.prefs.removeObserver(n, later);
  }, { once: true });
  sync();
}

export function initCoreTopTabs() {
  const link = document.createElementNS("http://www.w3.org/1999/xhtml", "link");
  link.rel = "stylesheet";
  link.href = "chrome://browser/content/zen-styles/core-top-tabs.css";
  (document.head ?? document.documentElement).append(link);
  const tabs = gBrowser.tabContainer;
  // The browser's own XUL rules (flex="1", orient="vertical") win over any
  // page style, so in top mode those attributes are changed, and put back
  // for the sidebar.
  const update = ({ fresh = false } = {}) => {
    const top = tabs.getAttribute("orient") == "horizontal";
    document.documentElement.toggleAttribute("core-top-tabs", top);
    // Put the sidebar's own values back explicitly (Zen can rebuild these
    // elements meanwhile, so remembered values are not reliable).
    const buttons = document.getElementById("zen-sidebar-top-buttons");
    if (top) {
      buttons?.removeAttribute("flex");
    } else {
      buttons?.setAttribute("flex", "1");
    }
    for (const box of document.querySelectorAll(".workspace-arrowscrollbox")) {
      box.setAttribute("orient", top ? "horizontal" : "vertical");
    }
    // The sidebar's scroll position would leave the tabs above the strip
    // (and the strip's would hide the top of the sidebar): start fresh.
    // Only when the layout really changes: a space being added must not
    // throw away where you scrolled.
    if (!fresh) {
      return;
    }
    requestAnimationFrame(() => {
      for (const box of [
        document.getElementById("zen-tabs-wrapper"),
        gBrowser.tabContainer.arrowScrollbox,
        ...document.querySelectorAll(".workspace-arrowscrollbox"),
      ]) {
        const scroller = box?.scrollbox ?? box;
        if (scroller) {
          scroller.scrollTop = 0;
          scroller.scrollLeft = 0;
        }
      }
      if (top) {
        gBrowser.selectedTab?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      }
    });
  };
  update({ fresh: true });
  // Tabs on top: the "now playing" control floats over the page and can
  // be dragged anywhere; the spot is kept (as fractions of the window, so
  // it holds when the window changes size) and is the same on every tab.
  {
    const POS_PREF = "core.media.float-position";
    const media = document.getElementById("zen-media-controls-toolbar");
    const VARS = ["--ba-media-left", "--ba-media-top", "--ba-media-right", "--ba-media-bottom"];
    const setSpot = (left, top) => {
      const box = media.getBoundingClientRect();
      const width = box.width || 170;
      const height = box.height || 38;
      left = Math.max(6, Math.min(left, window.innerWidth - width - 6));
      top = Math.max(6, Math.min(top, window.innerHeight - height - 6));
      media.style.setProperty("--ba-media-left", `${Math.round(left)}px`);
      media.style.setProperty("--ba-media-top", `${Math.round(top)}px`);
      media.style.setProperty("--ba-media-right", "auto");
      media.style.setProperty("--ba-media-bottom", "auto");
      return [left, top];
    };
    const placeMedia = () => {
      if (!media) {
        return;
      }
      const saved = /^(0?\.\d+|[01]),(0?\.\d+|[01])$/.exec(Services.prefs.getStringPref(POS_PREF, ""));
      if (!document.documentElement.hasAttribute("core-top-tabs") || !saved) {
        for (const name of VARS) {
          media.style.removeProperty(name);
        }
        return;
      }
      setSpot(+saved[1] * window.innerWidth, +saved[2] * window.innerHeight);
    };
    if (media) {
      placeMedia();
      window.addEventListener("resize", placeMedia);
      Services.prefs.addObserver(POS_PREF, placeMedia);
      window.addEventListener("unload", () => Services.prefs.removeObserver(POS_PREF, placeMedia), { once: true });
      new MutationObserver(placeMedia).observe(document.documentElement, { attributes: true, attributeFilter: ["core-top-tabs"] });
      new MutationObserver(placeMedia).observe(media, { attributes: true, attributeFilter: ["hidden"] });
      let grab = null;
      media.addEventListener("mousedown", event => {
        if (event.button != 0 || !document.documentElement.hasAttribute("core-top-tabs")) {
          return;
        }
        const box = media.getBoundingClientRect();
        grab = { x: event.clientX, y: event.clientY, dx: event.clientX - box.left, dy: event.clientY - box.top, moved: false };
      });
      window.addEventListener(
        "mousemove",
        event => {
          if (!grab) {
            return;
          }
          if (!grab.moved && Math.hypot(event.clientX - grab.x, event.clientY - grab.y) < 5) {
            return;
          }
          grab.moved = true;
          media.setAttribute("ba-dragging", "true");
          setSpot(event.clientX - grab.dx, event.clientY - grab.dy);
          event.preventDefault();
        },
        true
      );
      window.addEventListener(
        "mouseup",
        () => {
          if (!grab) {
            return;
          }
          const moved = grab.moved;
          grab = null;
          if (!moved) {
            return;
          }
          media.removeAttribute("ba-dragging");
          const box = media.getBoundingClientRect();
          Services.prefs.setStringPref(
            POS_PREF,
            `${(box.left / window.innerWidth).toFixed(4)},${(box.top / window.innerHeight).toFixed(4)}`
          );
          // The release ends the drag; it must not also press a button.
          const swallow = e => {
            e.stopPropagation();
            e.preventDefault();
          };
          window.addEventListener("click", swallow, { capture: true, once: true });
          setTimeout(() => window.removeEventListener("click", swallow, true), 0);
        },
        true
      );
    }
  }

  // The address field opens where it is (its top-layer copy gets the
  // field's own place), with tabs on top and in the sidebar.
  {
    const container = document.getElementById("urlbar-container");
    const placeUrlbar = () => {
      const urlbar = document.getElementById("urlbar");
      if (urlbar?.hasAttribute("breakout-extend")) {
        return;
      }
      const r = container.getBoundingClientRect();
      const u = urlbar?.getBoundingClientRect();
      if (!r.width || !u?.width) {
        return;
      }
      // 7 Dec 2026: exact, not rounded: the field rests at half pixels
      // (44.5px), so rounding made it jump half a pixel when it opened.
      // On the field itself: on the window, every step of a resize
      // restyled the whole browser.
      urlbar.style.setProperty("--ba-urlbar-top", `${u.top}px`);
      urlbar.style.setProperty("--ba-urlbar-left", `${u.left}px`);
      urlbar.style.setProperty("--ba-urlbar-width", `${u.width}px`);
    };
    if (container) {
      new ResizeObserver(placeUrlbar).observe(container);
      window.addEventListener("resize", placeUrlbar);
      document.getElementById("urlbar")?.addEventListener("focus", placeUrlbar, true);
      document.getElementById("urlbar")?.addEventListener("mousedown", placeUrlbar, true);
      new MutationObserver(() => requestAnimationFrame(placeUrlbar)).observe(document.documentElement, { attributes: true, attributeFilter: ["core-top-tabs", "core-skin"] });
      setTimeout(placeUrlbar, 500);
    }
  }

  // With tabs on top a folder is a tab group: the menus say "Group"
  // there ("Add Tabs to Group", "New Group"), and "Folder" in the sidebar.
  const regroup = menu => {
    const onTop = document.documentElement.hasAttribute("core-top-tabs");
    for (const item of menu.querySelectorAll("menu, menuitem")) {
      const label = item.getAttribute("label");
      if (label && item.dataset.baFolderLabel === undefined && /Folder/.test(label)) {
        item.dataset.baFolderLabel = label;
      }
      const original = item.dataset.baFolderLabel;
      if (original === undefined) {
        continue;
      }
      const many = gBrowser.selectedTabs.length > 1;
      const grouped =
        item.id == "context_zenMoveToFolder"
          ? many
            ? "Add Tabs to Group"
            : "Add Tab to Group"
          : original.replace(/Live Folder/g, "Live Group").replace(/Folder/g, "Group");
      const wanted = onTop ? grouped : original;
      if (item.getAttribute("label") != wanted) {
        item.setAttribute("label", wanted);
      }
    }
  };
  for (const id of ["tabContextMenu", "toolbar-context-menu", "zenFolderActions"]) {
    document.getElementById(id)?.addEventListener("popupshowing", event => {
      // After the menu's own code has filled it in.
      const menu = event.currentTarget;
      regroup(menu);
      setTimeout(() => regroup(menu), 0);
    });
  }

  // Switching layouts fades the window's content in, so it never jumps.
  let lastOrient = tabs.getAttribute("orient");
  new MutationObserver(() => {
    // Zen re-applies the same value often (compact mode does too): only a
    // real switch between sidebar and top counts.
    const orient = tabs.getAttribute("orient");
    if (orient == lastOrient) {
      return;
    }
    lastOrient = orient;
    // The Library is drawn differently in each layout (a sidebar panel, or
    // a floating window with tabs on top): an open one closes first.
    try {
      const Library = customElements.get("zen-library");
      if (Library?.isLibraryOpen) {
        Library.close();
      }
    } catch (e) {}
    // Each layout starts clean: no compact sidebar.
    const root = document.documentElement;
    // Compact mode belongs to the sidebar: remember it when leaving for the
    // top, and give it back on return (it used to stay off for good).
    const REMEMBER = "core.layout.sidebar-was-compact";
    const goingTop = orient == "horizontal";
    if (goingTop && root.getAttribute("zen-compact-mode") == "true") {
      Services.prefs.setBoolPref(REMEMBER, true);
    }
    const restoreCompact = !goingTop && Services.prefs.getBoolPref(REMEMBER, false);
    if (!goingTop) {
      Services.prefs.clearUserPref(REMEMBER);
    }
    if (root.getAttribute("zen-compact-mode") == "true" || root.hasAttribute("zen-compact-animating")) {
      // Turn compact off at once (no slide-out), so the new layout starts clean.
      const sidebar = gZenCompactModeManager.sidebar;
      root.removeAttribute("zen-compact-animating");
      sidebar?.removeAttribute("animate");
      sidebar?.removeAttribute("zen-user-show");
      sidebar?.removeAttribute("zen-has-hover");
      for (const prop of ["margin-left", "margin-right", "transform", "transition", "pointer-events", "left", "right"]) {
        sidebar?.style.removeProperty(prop);
      }
      document.getElementById("zen-main-app-wrapper")?.setAttribute("zen-compact-mode", "false");
      root.setAttribute("zen-compact-mode", "false");
      Services.prefs.setBoolPref("zen.view.compact.enable-at-startup", false);
      window.dispatchEvent(new CustomEvent("ZenCompactMode:LayoutUpdate"));
      gZenCompactModeManager.updateContextMenu?.();
    }
    update({ fresh: true });
    // Folders opened or closed on the top bar get the sidebar's layout.
    if (!goingTop) {
      // The tab list shows once its folders have their sidebar state.
      const tabsEl = gBrowser.tabContainer;
      tabsEl.style.visibility = "hidden";
      const show = () => tabsEl.style.removeProperty("visibility");
      Promise.race([
        Promise.resolve(gZenFolders.rebuildSidebarFolders?.()),
        new Promise(r => setTimeout(r, 400)),
      ]).then(() => requestAnimationFrame(show), show);
    }
    if (restoreCompact) {
      gZenCompactModeManager.preference = true;
    }
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const id of ["navigator-toolbox", "zen-appcontent-wrapper"]) {
        document.getElementById(id)?.animate(
          [
            { opacity: 0, transform: id == "navigator-toolbox" ? "translateY(-6px)" : "scale(0.99)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
      }
    }
  }).observe(tabs, { attributes: true, attributeFilter: ["orient"] });
  // Spaces created later get the same treatment.
  new MutationObserver(() => {
    if (document.documentElement.hasAttribute("core-top-tabs")) {
      update();
    }
  }).observe(document.getElementById("tabbrowser-arrowscrollbox"), { childList: true });
}

/**
 * The time a move has had: a frame that came late (the browser was busy,
 * e.g. a new tab's page loading) counts as one normal frame, so the move
 * carries on from where it stopped instead of jumping to its end
 * (27 Nov recording: it froze, then the tab was suddenly full width).
 */
export function moveClock() {
  let last = null;
  let t = 0;
  return now => {
    if (last !== null) {
      t += Math.min(now - last, 17);
    }
    last = now;
    return t;
  };
}

/**
 * The shape of the tab you are on slides from the tab you left to the one
 * you picked, in every tab look and every skin (15 Dec 2026, 7.49
 * recording: skins had no slide, and a busy page switch hid it).
 */
export function initCoreTabSlide() {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let last = gBrowser.selectedTab;
  let sliding = [];
  // The slide that starts with the next frame: the tab left, and where its
  // shape was if it was still sliding.
  let next = null;
  const rectOf = tab => {
    const bg = tab?.querySelector(".tab-background");
    if (!bg || !tab.isConnected || tab.hidden || tab.hasAttribute("ba-merged")) {
      return null;
    }
    const r = bg.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : null;
  };
  const inkOf = tab => getComputedStyle(tab.querySelector(".tab-label")).color;
  // A tab that is opening or closing changes size itself: its shape stays
  // on it (10.11 recording: opening and closing fast, the shape was
  // stretched over the row and away from its name).
  const still = tab => tab?.isConnected && !tab.closing && !tab.hasAttribute("ba-w-hold") && !tab.hasAttribute("ba-w-anim");
  const stopSlide = () => {
    sliding.forEach(a => a.cancel());
    sliding = [];
  };
  // Closing picks the next tab first, then closes the one you were on.
  gBrowser.tabContainer.addEventListener("TabClose", () => {
    next = null;
    stopSlide();
  });
  gBrowser.tabContainer.addEventListener("TabSelect", event => {
    const left = event.detail?.previousTab || last;
    last = event.target;
    // Two picks within one frame: it leaves the tab that was on screen.
    const waiting = !!next;
    if (!waiting) {
      // Picked again before the last slide ended: it goes on from there.
      const going = sliding.length && sliding[0].effect.target == left?.querySelector(".tab-background");
      next = { left, from: going ? rectOf(left) : null };
      // Measured with the frame's own layout: measuring here made the
      // browser lay the whole row out one time more on every switch.
      requestAnimationFrame(slide);
    }
    stopSlide();
  });
  const slide = () => {
    if (!next) {
      return;
    }
    const tab = last;
    let { left, from } = next;
    next = null;
    // Another space's row is not on screen: nothing to slide from.
    const space = t => !t.hasAttribute("zen-essential") && t.getAttribute("zen-workspace-id");
    const to = rectOf(tab);
    if (reduce.matches || !to || !rectOf(left) || !still(tab) || !still(left) || (space(left) && space(tab) && space(left) != space(tab))) {
      return;
    }
    if (!from) {
      // The tab you left is already drawn as a plain one, and some skins
      // draw the tab you are on bigger: give it that size in its place.
      const a = left.getBoundingClientRect();
      const b = tab.getBoundingClientRect();
      from = new DOMRect(a.left + to.left - b.left, a.top + to.top - b.top, a.width + to.width - b.width, a.height + to.height - b.height);
    }
    const start = {
      transform: `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${from.width / to.width}, ${from.height / to.height})`,
    };
    const timing = { duration: 280, easing: "cubic-bezier(0.4, 0, 0.2, 1)" };
    // Both names change ink as the shape leaves one and reaches the other,
    // so they can be read all along.
    const [inkTab, inkLeft] = [inkOf(tab), inkOf(left)];
    sliding = [
      tab.querySelector(".tab-background").animate([start, {}], timing),
      tab.querySelector(".tab-label").animate([{ color: inkLeft }, {}], timing),
      left.querySelector(".tab-label").animate([{ color: inkTab }, {}], timing),
    ];
    // Opera One's bar goes along with the shape, and the names glide over
    // the room it takes.
    const stack = tab.querySelector(".tab-stack");
    if (getComputedStyle(stack, "::before").content != "none") {
      const [content, contentLeft] = [tab, left].map(t => t.querySelector(".tab-content"));
      const room = parseFloat(getComputedStyle(content).paddingInlineStart) - parseFloat(getComputedStyle(contentLeft).paddingInlineStart);
      sliding.push(
        stack.animate([{ transform: `translateX(${from.left - to.left}px)` }, {}], { ...timing, pseudoElement: "::before" }),
        content.animate([{ transform: `translateX(${-room}px)` }, {}], timing),
        contentLeft.animate([{ transform: `translateX(${room}px)` }, {}], timing),
      );
    }
    const anims = sliding;
    // Moved by hand, so the page loading behind cannot hide it.
    anims.forEach(a => a.pause());
    const elapsed = moveClock();
    const step = now => {
      if (anims != sliding) {
        return;
      }
      const t = elapsed(now);
      if (t >= timing.duration) {
        stopSlide();
        return;
      }
      anims.forEach(a => (a.currentTime = t));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
}

export function initCoreFold() {
  const bezier = (x1, y1, x2, y2) => t => {
    // Newton steps on x, then y for the found parameter.
    let u = t;
    for (let i = 0; i < 6; i++) {
      const x = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u - t;
      const dx = 3 * (1 - u) * (1 - u) * x1 + 6 * (1 - u) * u * (x2 - x1) + 3 * u * u * (1 - x2);
      if (Math.abs(x) < 1e-4 || !dx) {
        break;
      }
      u = Math.min(1, Math.max(0, u - x / dx));
    }
    return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
  };
  // An even curve (the earlier design's did most of the move in the first frames,
  // which read as a jump on a row of tabs).
  const FOLD = { ms: 240, ease: bezier(0.4, 0, 0.2, 1) };
  const UNFOLD = { ms: 280, ease: bezier(0.4, 0, 0.2, 1) };
  // A tab opens and closes at once, and settles softly.
  const TAB_EASE = bezier(0.25, 0.1, 0.25, 1);
  // Opening and closing tabs: Settings > Tabs > Tab animation speed.
  const SPEED_PREF = "core.top.tab-speed";
  // In ms (220 to open and 280 to close felt long: 26 Dec recording).
  const SPEEDS = { fast: 110, normal: 160, relaxed: 260 };
  const tabSpeed = () => SPEEDS[Services.prefs.getStringPref(SPEED_PREF, "normal")] ?? SPEEDS.normal;
  const PROPS = [
    "--ba-w", "--ba-o", "--ba-k", "--ba-pl", "--ba-pr", "--ba-ml", "--ba-mr", "--ba-inner", "--ba-label-w",
    // The fold's own frames are written as the piece's real sizes (below).
    "width", "min-width", "max-width", "flex", "opacity",
    "padding-inline-start", "padding-inline-end", "margin-inline-start", "margin-inline-end",
  ];
  const running = new Map();
  const finish = el => {
    running.get(el)?.();
  };
  // Hand back to the stylesheet with its transitions held off for that
  // one style change, or they would replay the last bit of the move. All
  // at once with one layout (one layout per piece stuttered at the end of
  // a group's fold).
  const clearAll = els => {
    for (const el of els) {
      running.delete(el);
      el.setAttribute("ba-w-measure", "");
      el.removeAttribute("ba-w-anim");
      for (const prop of PROPS) {
        el.style.removeProperty(prop);
      }
    }
    els[0]?.getBoundingClientRect();
    for (const el of els) {
      el.removeAttribute("ba-w-measure");
    }
  };
  const clear = el => clearAll([el]);
  const box = el => {
    const cs = getComputedStyle(el);
    return {
      pl: parseFloat(cs.paddingInlineStart) || 0,
      pr: parseFloat(cs.paddingInlineEnd) || 0,
      ml: parseFloat(cs.marginInlineStart) || 0,
      mr: parseFloat(cs.marginInlineEnd) || 0,
    };
  };
  /**
   * @param {Element[]} els - what moves
   * @param {boolean} hide - true: from its width to nothing; false: back
   * @param {object} [o] - before: widths measured before the change (when
   *   the change is already made); done: called once all have finished;
 *   solid: no fade, only the width moves; ms, ease: its own pace.
   */
  const fold = (els, hide, o = {}) => {
    els = els.filter(el => el?.isConnected);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!els.length || reduce) {
      clearAll(els);
      o.done?.();
      return;
    }
    els.forEach(finish);
    // Measure everything first, then start, so nothing is measured mid-way.
    // The stylesheet's own width transitions are held off while measuring
    // (a tab that was folded away would read as still nothing wide).
    for (const el of els) {
      el.setAttribute("ba-w-measure", "");
      // A piece held at nothing (a tab just opened) is measured at its
      // real size.
      if (!hide && el.hasAttribute("ba-w-hold")) {
        el.removeAttribute("ba-w-hold");
        el.removeAttribute("ba-w-anim");
      }
    }
    const jobs = els.map((el, i) => {
      const full = o.before?.[i] ?? el.getBoundingClientRect().width;
      // A tab's name keeps the width it has when open, so it is revealed
      // by the moving edge rather than squeezed (as laid out last when
      // closing: by now its group already reads as closed).
      const name = el.localName == "tab" ? el.querySelector(".tab-label-container") : null;
      const nameW = name && !o.before ? name.getBoundingClientRect().width : 0;
      return { el, full, name, nameW, ...box(el) };
    }).filter(j => j.full > 0.5 || !hide);
    for (const el of els) {
      el.removeAttribute("ba-w-measure");
    }
    const ease = o.ease ?? (hide ? FOLD : UNFOLD).ease;
    const ms = o.ms ?? (hide ? FOLD : UNFOLD).ms;
    // Only what changed is written: each write restyles the whole tab,
    // and most of these stay the same (a tab's paddings are often 0, its
    // fade 1), which made every other frame late (27 Nov recording).
    const put = (job, prop, value) => {
      const last = (job.last ??= {});
      if (last[prop] !== value) {
        last[prop] = value;
        job.el.style.setProperty(prop, value);
      }
    };
    // The sizes are written as the piece's own width, spacing and
    // opacity: written as style variables, which everything inside a tab
    // inherits, every frame restyled whole tabs (4.6 ms a frame against
    // 0.8, 27 Nov recording: groups opened and closed heavily).
    const putReal = (job, prop, value) => {
      const last = (job.last ??= {});
      if (last[prop] !== value) {
        last[prop] = value;
        job.el.style.setProperty(prop, value, "important");
      }
    };
    const paint = (job, k, fade) => {
      const { full, pl, pr, ml, mr } = job;
      const w = `${(full * k).toFixed(1)}px`;
      putReal(job, "width", w);
      putReal(job, "min-width", w);
      putReal(job, "max-width", w);
      putReal(job, "flex", `0 0 ${w}`);
      putReal(job, "opacity", fade.toFixed(2));
      putReal(job, "padding-inline-start", `${(pl * k).toFixed(1)}px`);
      putReal(job, "padding-inline-end", `${(pr * k).toFixed(1)}px`);
      putReal(job, "margin-inline-start", `${(ml * k).toFixed(1)}px`);
      putReal(job, "margin-inline-end", `${(mr * k).toFixed(1)}px`);
      // Only the feet of the tab you are on use this, while it is narrow.
      put(job, "--ba-k", k < 0.25 ? k.toFixed(2) : "1");
    };
    // Opacity, as in the earlier design: gone by 55% of a fold, back from 30% of an
    // unfold (so a half-wide tab never shows a squeezed name).
    // The contents fade with the width (so no empty gap shows): nearly
    // gone by the time the tab is half as wide, back as it reaches its size.
    const fadeAt = (t, k) => (hide ? Math.max(0, Math.min(1, (k - 0.25) / 0.6)) : Math.max(0, Math.min(1, (k - 0.35) / 0.6)));
    for (const job of jobs) {
      job.el.setAttribute("ba-w-anim", "");
      // Its contents keep their full width while it grows or shrinks
      // (they are revealed, not squeezed to "ani…"; 6.41 recording).
      if (job.nameW > 0.5) {
        job.el.style.setProperty("--ba-label-w", `${job.nameW.toFixed(1)}px`);
      }
      paint(job, hide ? 1 : 0, hide || o.solid ? 1 : 0);
    }
    // Closing: its group already reads as closed, so the names are
    // measured now, with the tabs held at their full width (once).
    if (o.before && jobs.some(j => j.name)) {
      jobs[0].el.getBoundingClientRect();
      const widths = jobs.map(job => job.name?.getBoundingClientRect().width ?? 0);
      jobs.forEach((job, i) => {
        if (widths[i] > 0.5) {
          job.el.style.setProperty("--ba-label-w", `${widths[i].toFixed(1)}px`);
        }
      });
    }
    const elapsed = moveClock();
    // It counts from here, so the next frame already moves.
    elapsed(performance.now());
    let frame = 0;
    let left = jobs.length;
    const stop = (job, ended) => {
      if (job.stopped) {
        return;
      }
      job.stopped = true;
      // A piece on its way out stays folded until it is removed.
      if (ended && o.keep) {
        running.delete(job.el);
      } else {
        clear(job.el);
      }
      if (--left == 0) {
        cancelAnimationFrame(frame);
        if (ended) {
          o.done?.();
        }
      }
    };
    for (const job of jobs) {
      running.set(job.el, () => stop(job, false));
    }
    if (!jobs.length) {
      o.done?.();
      return;
    }
    const step = now => {
      const t = Math.min(1, elapsed(now) / ms);
      const p = ease(t);
      for (const job of jobs) {
        if (!job.stopped) {
          const k = hide ? 1 - p : p;
          paint(job, k, o.solid ? 1 : fadeAt(t, k));
        }
      }
      // A group's line is drawn from the widths of this very frame (it
      // lagged a frame behind the tabs, longer or shorter than them).
      if (this._coreDrawNow && jobs.some(j => j.el.closest?.("zen-folder"))) {
        jobs[0].el.getBoundingClientRect();
        this._coreDrawNow();
      }
      if (t < 1) {
        frame = requestAnimationFrame(step);
        return;
      }
      // All end together: one layout for all of them.
      const ending = jobs.filter(job => !job.stopped);
      for (const job of ending) {
        job.stopped = true;
        if (o.keep) {
          running.delete(job.el);
        }
      }
      if (!o.keep) {
        clearAll(ending.map(job => job.el));
      }
      left -= ending.length;
      if (ending.length && left == 0) {
        cancelAnimationFrame(frame);
        o.done?.();
      }
    };
    frame = requestAnimationFrame(step);
  };
  this._coreFold = fold;
  /**
   * Moves row items from where they were (rects taken before a change) to
   * where they are now: width and place together, frame by frame.
   *
   * @param {Map<Element, DOMRect>} before
   */
  this._coreMorph = before => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const el of before.keys()) {
      el.style.transform = "";
    }
    if (reduce) {
      return;
    }
    // Held where they were drawn until the next frame (the change can
    // still lay the row out again before then), then moved from there.
    const held = [...before].filter(([el]) => el.isConnected);
    for (const [el, r0] of held) {
      const b = box(el);
      el.setAttribute("ba-w-anim", "");
      el.style.setProperty("--ba-w", `${r0.width}px`);
      el.style.setProperty("--ba-o", "1");
      el.style.setProperty("--ba-pl", `${b.pl}px`);
      el.style.setProperty("--ba-pr", `${b.pr}px`);
      el.style.setProperty("--ba-ml", `${b.ml}px`);
      el.style.setProperty("--ba-mr", `${b.mr}px`);
    }
    const heldLefts = held.map(([el]) => el.getBoundingClientRect().left);
    held.forEach(([el, r0], i) => {
      const off = r0.left - heldLefts[i];
      el.style.transform = Math.abs(off) > 0.3 ? `translateX(${off.toFixed(2)}px)` : "";
    });
    requestAnimationFrame(() => {
      for (const [el] of held) {
        el.style.transform = "";
      }
      clearAll(held.map(([el]) => el));
      run(before);
    });
  };
  const run = before => {
    const jobs = [];
    // The final layout, measured with the stylesheet's own width
    // transitions held off (they fought the move: the tab shrank, then grew).
    for (const el of before.keys()) {
      el.setAttribute("ba-w-measure", "");
    }
    const finals = new Map([...before.keys()].map(el => [el, el.getBoundingClientRect()]));
    for (const el of before.keys()) {
      el.removeAttribute("ba-w-measure");
    }
    for (const [el, r0] of before) {
      if (!el.isConnected) {
        continue;
      }
      finish(el);
      const r1 = finals.get(el);
      if (r1.width < 0.5 && r0.width < 0.5) {
        continue;
      }
      const dx = r0.left - r1.left;
      const dw = r0.width - r1.width;
      if (Math.abs(dx) < 1 && Math.abs(dw) < 1) {
        continue;
      }
      jobs.push({ el, w0: r0.width, w1: r1.width, l0: r0.left, l1: r1.left, ...box(el), resize: Math.abs(dw) >= 1 });
    }
    if (!jobs.length) {
      return;
    }
    const ms = 240;
    const ease = bezier(0.2, 0.8, 0.2, 1);
    const elapsed = moveClock();
    let frame = 0;
    const apply = p => {
      // Widths first, then each item is shifted so its left edge is where
      // it should be at this point of the move.
      for (const j of jobs) {
        if (j.resize) {
          j.el.setAttribute("ba-w-anim", "");
          const w = j.w0 + (j.w1 - j.w0) * p;
          j.el.style.setProperty("--ba-w", `${w.toFixed(2)}px`);
          j.el.style.setProperty("--ba-o", "1");
          j.el.style.setProperty("--ba-pl", `${j.pl}px`);
          j.el.style.setProperty("--ba-pr", `${j.pr}px`);
          j.el.style.setProperty("--ba-ml", `${j.ml}px`);
          j.el.style.setProperty("--ba-mr", `${j.mr}px`);
        }
        j.el.style.transform = "";
      }
      const lefts = jobs.map(j => j.el.getBoundingClientRect().left);
      jobs.forEach((j, i) => {
        const want = j.l0 + (j.l1 - j.l0) * p;
        const off = want - lefts[i];
        j.el.style.transform = Math.abs(off) > 0.3 ? `translateX(${off.toFixed(2)}px)` : "";
      });
    };
    const end = () => {
      cancelAnimationFrame(frame);
      for (const j of jobs) {
        j.el.style.transform = "";
        running.delete(j.el);
      }
      clearAll(jobs.filter(j => j.resize).map(j => j.el));
    };
    for (const j of jobs) {
      running.set(j.el, end);
    }
    apply(0);
    const step = now => {
      const t = Math.min(1, elapsed(now) / ms);
      apply(ease(t));
      if (t < 1) {
        frame = requestAnimationFrame(step);
      } else {
        end();
      }
    };
    frame = requestAnimationFrame(step);
  };
  // A tab opened on the top bar grows in from nothing (it popped in at
  // its full size and pushed the others at once). Held at nothing the
  // moment it is made, it grows once it has been laid out.
  const started = Date.now();
  // A tab being closed narrows and fades out together, in the shape it has.
  // Its width is taken before the browser starts closing it.
  this.coreFoldClosed = tab =>
    new Promise(resolve => {
      const width = parseFloat(tab.getAttribute("ba-closing"));
      fold([tab], true, { before: [width], ms: tabSpeed(), ease: TAB_EASE, keep: true, done: resolve });
    });
  if (!gBrowser._coreRemoveTab) {
    gBrowser._coreRemoveTab = gBrowser.removeTab;
    gBrowser.removeTab = function (tab, ...rest) {
      if (!document.documentElement.hasAttribute("core-top-tabs") || !tab?.isConnected || (tab.pinned && !tab.closest("zen-folder")) || tab.closing) {
        return gBrowser._coreRemoveTab.call(this, tab, ...rest);
      }
      const hold = holdRow();
      const width = tab.getBoundingClientRect().width;
      if (width > 1) {
        tab.setAttribute("ba-closing", width);
      }
      const selected = tab.hasAttribute("selected");
      try {
        return gBrowser._coreRemoveTab.call(this, tab, ...rest);
      } finally {
        if (!tab.closing) {
          // The page asked to stay.
          tab.removeAttribute("ba-closing");
        } else if (selected) {
          // The tab you were on keeps its shape while it leaves (the next
          // tab is picked first, and it vanished at once: 26 Dec recording).
          tab.setAttribute("selected", "");
        }
        hold();
      }
    };
  }
  // While tabs close, the browser moved the row by itself (by up to a
  // tab's width at once) when a tab started closing, when the next tab got
  // selected and when a closed tab was taken out, while others were still
  // shrinking (27 Nov recording: closing tabs fast, the row jumped). The
  // row is kept where it was across those steps; it still follows the
  // shrinking tabs, as its end comes in with them.
  const holdRow = () => {
    const strip = gZenWorkspaces.activeWorkspaceElement?.querySelector(".workspace-arrowscrollbox")?.scrollbox;
    // A row that fits has nowhere to jump to.
    if (!strip?.scrollLeftMax) {
      return () => {};
    }
    const was = strip.scrollLeft;
    return () => {
      const max = strip.scrollWidth - strip.clientWidth;
      const want = Math.max(0, Math.min(was, max));
      if (Math.abs(strip.scrollLeft - want) > 0.5) {
        strip.scrollTo({ left: want, behavior: "instant" });
      }
    };
  };
  if (!gBrowser._coreEndRemoveTab) {
    gBrowser._coreEndRemoveTab = gBrowser._endRemoveTab;
    gBrowser._endRemoveTab = function (...args) {
      if (!document.documentElement.hasAttribute("core-top-tabs")) {
        return gBrowser._coreEndRemoveTab.apply(this, args);
      }
      const hold = holdRow();
      try {
        return gBrowser._coreEndRemoveTab.apply(this, args);
      } finally {
        hold();
      }
    };
  }
  gBrowser.tabContainer.addEventListener("TabOpen", event => {
    const tab = event.target;
    if (!document.documentElement.hasAttribute("core-top-tabs") || Date.now() - started < 4000 || tab.pinned) {
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    tab.setAttribute("ba-w-hold", "");
    tab.setAttribute("ba-w-anim", "");
    for (const [prop, value] of [["--ba-w", "0px"], ["--ba-o", "1"], ["--ba-k", "0"], ["--ba-pl", "0px"], ["--ba-pr", "0px"], ["--ba-ml", "0px"], ["--ba-mr", "0px"]]) {
      tab.style.setProperty(prop, value);
    }
    requestAnimationFrame(() => {
      if (tab.isConnected && tab.hasAttribute("ba-w-hold")) {
        // Firefox gives a tab its width with this, for a New Tab page only
        // a frame later: the row stood still until then.
        tab.setAttribute("fadein", "true");
        // It looks as it will once there, only narrower (it faded in,
        // pale with a grey icon: 27 Nov recording).
        fold([tab], false, { ms: tabSpeed(), ease: TAB_EASE, solid: true });
      }
    });
  });
  // What a group shows on the row when open: its own tabs and, for each
  // group inside it (1.47 recording: sub-groups), that group's label and,
  // if that one is open too, what it shows.
  const tabsOf = folder =>
    [...(folder.groupContainer?.children ?? [])].flatMap(el => {
      if (el.localName == "tab") {
        return el.hasAttribute("zen-empty-tab") ? [] : [el];
      }
      if (el.isZenFolder) {
        return [labelOf(el), ...(el.collapsed ? [] : tabsOf(el))].filter(Boolean);
      }
      return [];
    });
  const labelOf = folder => folder.querySelector(":scope > .tab-group-label-container");
  // ---- One line per open group (6.35 recording) ----
  // Each label and tab drew its own piece of line, so while groups opened
  // and closed the pieces grew and shrank on their own and looked like two
  // lines or more. Now a group's whole line is drawn once, on its label,
  // from the label to the last thing it shows, measured on every frame
  // while anything on the row moves. Under an open group inside it the
  // line takes that group's colour, fading from one colour to the next.
  const lineColor = folder => {
    const cs = window.getComputedStyle(folder);
    return (cs.getPropertyValue("--ba-gline-c") || cs.getPropertyValue("--ba-group") || "currentColor").trim();
  };
  const visible = el => el && window.windowUtils.getBoundsWithoutFlushing(el).width > 0.5;
  const lineAnims = new WeakMap();
  // How much of the line is drawn: 0 to 1 while its group opens, 1 to 0
  // while it closes, 1 otherwise.
  const lineShare = folder => {
    const a = lineAnims.get(folder);
    if (!a) {
      return 1;
    }
    const t = Math.min(1, (performance.now() - a.start) / a.ms);
    if (t >= 1) {
      lineAnims.delete(folder);
      return a.opening ? 1 : 0;
    }
    const p = (a.opening ? UNFOLD : FOLD).ease(t);
    return a.opening ? p : 1 - p;
  };
  // Returns whether any group's line is on screen.
  const drawLines = () => {
    const ws = gZenWorkspaces.activeWorkspaceElement;
    if (!ws || !document.documentElement.hasAttribute("core-top-tabs")) {
      return false;
    }
    let any = false;
    // Everything is measured first and written after: writing between
    // reads made the browser redo its styles once per group, every frame
    // (lag while tabs moved, 26 Nov recording).
    const writes = [];
    for (const folder of ws.querySelectorAll("zen-folder")) {
      if (folder.parentElement?.closest("zen-folder")) {
        continue;
      }
      const label = labelOf(folder);
      if (!label) {
        continue;
      }
      // Open, or still folding away (closed ones are skipped before
      // anything of theirs is measured).
      // (lineShare forgets a move once it has played.)
      lineShare(folder);
      const animating = lineAnims.has(folder);
      const showing = !folder.collapsed || animating || folder.querySelector("[ba-w-anim]");
      if (!showing) {
        if (label.hasAttribute("ba-span")) {
          writes.push([label, null]);
        }
        continue;
      }
      any = true;
      const items = tabsOf(folder).filter(visible);
      const l0 = window.windowUtils.getBoundsWithoutFlushing(label);
      const start = 6;
      let end = l0.width;
      const base = lineColor(folder);
      // Coloured runs, left to right: [from, to, colour].
      const runs = [[0, l0.width, base]];
      for (const el of items) {
        const r = window.windowUtils.getBoundsWithoutFlushing(el);
        const from = r.left - l0.left;
        const to = r.right - l0.left;
        end = Math.max(end, to);
        // An open group inside this one colours its own label and tabs.
        let owner = el.localName == "tab" ? el.group : el.parentElement;
        const inner = owner && owner != folder && owner.isZenFolder && !owner.collapsed ? owner : null;
        const color = inner ? lineColor(inner) : base;
        const last = runs.at(-1);
        if (last[2] == color && from - last[1] < 12) {
          last[1] = Math.max(last[1], to);
        } else {
          runs.push([from, to, color]);
        }
      }
      end -= 6;
      // The line follows the group's tabs as they grow or fold (it was
      // also scaled on its own clock, so it ran shorter than the tabs,
      // then vanished: 27 Nov recording). A closing group's line goes once
      // its tabs have folded away.
      const full = Math.max(0, end - start);
      if (folder.collapsed && (!items.length || (!animating && !items.some(el => el.hasAttribute("ba-w-anim"))))) {
        if (label.hasAttribute("ba-span")) {
          writes.push([label, null]);
        }
        continue;
      }
      const width = full;
      // Stops relative to the line; neighbouring colours fade over 22px.
      const stops = [];
      runs.forEach(([from, to, color], i) => {
        const a = Math.max(0, from - start);
        const b = Math.min(width, to - start);
        const fadeIn = i > 0 ? 11 : 0;
        const fadeOut = i < runs.length - 1 ? 11 : 0;
        stops.push(`${color} ${(a + fadeIn).toFixed(1)}px`, `${color} ${Math.max(a + fadeIn, b - fadeOut).toFixed(1)}px`);
      });
      const bg = runs.length == 1 ? runs[0][2] : `linear-gradient(to right, ${stops.join(", ")})`;
      writes.push([label, `${width.toFixed(1)}px`, bg]);
    }
    for (const [label, w, bg] of writes) {
      if (w === null) {
        label.removeAttribute("ba-span");
        continue;
      }
      if (!label.hasAttribute("ba-span")) {
        label.setAttribute("ba-span", "");
      }
      if (label.style.getPropertyValue("--ba-span-w") != w) {
        label.style.setProperty("--ba-span-w", w);
      }
      if (label.style.getPropertyValue("--ba-span-bg") != bg) {
        label.style.setProperty("--ba-span-bg", bg);
      }
    }
    return any;
  };
  this._coreDrawNow = drawLines;
  let lineFrame = 0;
  let lineUntil = 0;
  // What carries [ba-w-anim] right now, kept by an observer: looking it up
  // in the whole tab row on every frame was most of this loop's cost.
  const widthMoving = new Set();
  new MutationObserver(records => {
    for (const { target } of records) {
      if (target.hasAttribute("ba-w-anim")) {
        widthMoving.add(target);
      } else {
        widthMoving.delete(target);
      }
    }
  }).observe(gBrowser.tabContainer, { subtree: true, attributes: true, attributeFilter: ["ba-w-anim"] });
  const anyWidthMoving = () => {
    for (const el of widthMoving) {
      if (el.isConnected && el.hasAttribute("ba-w-anim")) {
        return true;
      }
      widthMoving.delete(el);
    }
    return false;
  };
  const lineLoop = () => {
    lineFrame = 0;
    // Only the top bar draws these lines, and only for an open group.
    if (drawLines() && (anyWidthMoving() || performance.now() < lineUntil)) {
      lineFrame = requestAnimationFrame(lineLoop);
    }
  };
  this._coreDrawLines = (ms = 450) => {
    lineUntil = Math.max(lineUntil, performance.now() + ms);
    lineFrame ||= requestAnimationFrame(lineLoop);
  };
  for (const type of ["TabOpen", "TabClose", "TabMove", "TabSelect", "TabGrouped", "TabUngrouped", "TabGroupExpand", "TabGroupCollapse", "TabAttrModified"]) {
    gBrowser.tabContainer.addEventListener(type, () => this._coreDrawLines());
  }
  window.addEventListener("resize", () => this._coreDrawLines(200));
  new MutationObserver(() => this._coreDrawLines()).observe(document.getElementById("tabbrowser-arrowscrollbox") ?? gBrowser.tabContainer, {
    subtree: true,
    attributes: true,
    attributeFilter: ["collapsed", "ba-w-anim"],
    childList: true,
  });
  Services.prefs.addObserver("zen.tabs.vertical", () => this._coreDrawLines(800));
  this._coreDrawLines(2000);
  // A group opened or closed (called as the change is made, before any
  // layout: the widths it had are still the ones last laid out).
  // Where each row was scrolled to, as last drawn: a group that starts to
  // close lays its tabs out at no width for a moment before they fold, and
  // a scrolled row was pulled back by that and jumped (27 Nov recording).
  const rowScroll = new WeakMap();
  gBrowser.tabContainer.addEventListener(
    "scroll",
    event => {
      if (event.target?.scrollLeft !== undefined) {
        rowScroll.set(event.target, event.target.scrollLeft);
      }
    },
    { capture: true, passive: true }
  );
  this._coreFoldGroup = folder => {
    // The group's line grows from nothing as it opens and goes back to
    // nothing as it closes, in step with the tabs (6.41 recording).
    const opening = !folder.collapsed;
    lineAnims.set(folder, { start: performance.now(), opening, ms: (opening ? UNFOLD : FOLD).ms });
    this._coreDrawLines?.(opening ? UNFOLD.ms + 80 : FOLD.ms + 80);
    const strip = folder.closest("zen-workspace")?.querySelector(".workspace-arrowscrollbox")?.scrollbox;
    // (Read as last drawn: reading it now would lay the whole row out.)
    const was = strip ? (rowScroll.get(strip) ?? 0) : 0;
    const tabs = tabsOf(folder);
    if (folder.collapsed) {
      const before = tabs.map(t => window.windowUtils.getBoundsWithoutFlushing(t).width);
      fold(tabs, true, { before });
    } else {
      fold(tabs, false);
    }
    if (strip && was > 0.5) {
      const want = Math.max(0, Math.min(was, strip.scrollWidth - strip.clientWidth));
      if (Math.abs(strip.scrollLeft - want) > 0.5) {
        strip.scrollTo({ left: want, behavior: "instant" });
      }
    }
  };
  // A new group: its label grows in.
  this._coreGroupIn = folder => fold([labelOf(folder)], false);
  // A group going away: label and tabs fold to nothing, then it goes.
  this._coreGroupOut = (folder, then, { tabs = true } = {}) => {
    const els = [labelOf(folder), ...(tabs && !folder.collapsed ? tabsOf(folder) : [])];
    let called = false;
    const go = () => {
      if (!called) {
        called = true;
        then();
      }
    };
    fold(els, true, { done: go, keep: true });
    // Never leave it waiting (a frame that never comes, a hidden window).
    setTimeout(go, FOLD.ms + 200);
  };
}

/**
 * The browser, tabs on top: right-clicking a group's label opens a small
 * editor like Brave's: its name (typed in place), its colour, and New tab
 * in group, Ungroup and Close group.
 */
export function initCoreGroupEditor() {
  const root = document.documentElement;
  const panel = document.createElement("div");
  panel.id = "core-group-editor";
  // Manual: the right-click's own release must not close it at once.
  panel.setAttribute("popover", "manual");
  const name = document.createElement("input");
  name.type = "text";
  name.className = "bage-name";
  name.placeholder = "Name this group";
  name.spellcheck = false;
  const colors = document.createElement("div");
  colors.className = "bage-colors";
  const button = (label, onClick) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "bage-action";
    b.textContent = label;
    b.addEventListener("click", () => {
      const folder = panel._folder;
      panel.hidePopover();
      if (folder?.isConnected) {
        onClick(folder);
      }
    });
    return b;
  };
  const line = () => {
    const hr = document.createElement("div");
    hr.className = "bage-line";
    return hr;
  };
  panel.append(
    name,
    colors,
    line(),
    button("New tab in group", folder => {
      const tab = gBrowser.addTrustedTab(BROWSER_NEW_TAB_URL, { inBackground: false });
      folder.addTabs([tab]);
      folder.collapsed = false;
    }),
    button("Ungroup", folder =>
      this._coreGroupOut(
        folder,
        () => {
          if (!folder.isConnected) {
            return;
          }
          // Its tabs stay where the group was on the row.
          let before = folder.previousElementSibling;
          while (before && before.localName != "zen-folder") {
            before = before.previousElementSibling;
          }
          const tabs = folder.tabs.filter(t => !t.hasAttribute("zen-empty-tab"));
          folder.unpackTabs();
          for (const tab of tabs) {
            this._coreRowAnchor?.set(tab, before?.id || "^");
          }
          this._coreRowOrder?.();
        },
        { tabs: false }
      )
    ),
    button("Unload all tabs", folder => folder.unloadAllTabs(new MouseEvent("click"))),
    line(),
    button("Close group", folder => this._coreGroupOut(folder, () => folder.isConnected && folder.delete()))
  );
  document.documentElement.append(panel);
  const commitName = () => {
    const folder = panel._folder;
    const value = name.value.trim();
    // An empty name is allowed: the group shows as a square in its colour.
    if (folder?.isConnected && value != folder.label) {
      folder.label = value;
      this._coreMarkUnnamed?.();
    }
  };
  name.addEventListener("input", commitName);
  name.addEventListener("keydown", event => {
    if (event.key == "Enter" || event.key == "Escape") {
      event.preventDefault();
      commitName();
      panel.hidePopover();
    }
  });
  panel.addEventListener("toggle", event => {
    if (event.newState == "closed") {
      commitName();
      panel._folder = null;
      window.removeEventListener("mousedown", outside, true);
      window.removeEventListener("blur", close);
    }
  });
  const close = () => panel.matches(":popover-open") && panel.hidePopover();
  // A press anywhere else closes it (after the right-click that opened it).
  const outside = event => {
    if (!panel.contains(event.target)) {
      close();
    }
  };
  const drawColors = folder => {
    colors.replaceChildren();
    const current = this._coreTopGroupColor?.(folder) || "";
    // Each dot is a place in the set, so the group follows the set.
    const currentSlot = nsZenUIManager.coreGroupSlot(current);
    const choices = [["", "Automatic"], ...nsZenUIManager.coreGroupColors().map((c, i) => [`slot:${i}`, c])];
    for (const [color, label] of choices) {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "bage-dot";
      dot.title = color ? `Colour ${Number(color.slice(5)) + 1}` : label;
      dot.toggleAttribute(
        "selected",
        color ? nsZenUIManager.coreGroupSlot(color) == currentSlot : !current
      );
      dot.style.setProperty("--dot", color ? label : getComputedStyle(folder).getPropertyValue("--ba-group-auto") || "#888");
      if (!color) {
        dot.classList.add("auto");
      }
      dot.addEventListener("click", () => {
        this._coreSetTopGroupColor?.(folder, color);
        for (const d of colors.children) {
          d.toggleAttribute("selected", d == dot);
        }
      });
      colors.append(dot);
    }
  };
  gBrowser.tabContainer.addEventListener(
    "contextmenu",
    event => {
      if (!root.hasAttribute("core-top-tabs")) {
        return;
      }
      const label = event.target.closest?.("zen-folder > .tab-group-label-container");
      if (!label) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      open(label.parentElement);
    },
    true
  );
  // "New Group" and "Rename" open this too (like the earlier design): the name is
  // typed in a clear field, never on the small label itself.
  const open = folder => {
    const label = folder.labelElement?.closest(".tab-group-label-container") || folder.labelElement;
    if (!label) {
      return;
    }
    if (panel.matches(":popover-open")) {
      panel.hidePopover();
    }
    panel._folder = folder;
    name.value = folder.label || "";
    drawColors(folder);
    {
      const r = label.getBoundingClientRect();
      panel.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - 268)))}px`;
      panel.style.top = `${Math.round(r.bottom + 6)}px`;
      panel.showPopover();
      name.focus();
      name.select();
      setTimeout(() => {
        window.addEventListener("mousedown", outside, true);
        window.addEventListener("blur", close);
      }, 0);
    }
  };
  this._coreOpenGroupEditor = open;
  const markUnnamed = () => {
    for (const folder of document.querySelectorAll("zen-folder")) {
      const name = (folder.label || "").trim();
      folder.toggleAttribute("ba-unnamed", !name);
      // The Badge group look shows the name's first letter in a square.
      const label = folder.querySelector(":scope > .tab-group-label-container .tab-group-label");
      if (label) {
        const initial = name ? [...name][0].toLocaleUpperCase() : "";
        if (label.getAttribute("ba-initial") != initial) {
          label.setAttribute("ba-initial", initial);
        }
      }
    }
  };
  this._coreMarkUnnamed = markUnnamed;
  markUnnamed();
  window.addEventListener("TabGroupCreate", () => setTimeout(markUnnamed, 0));
  setTimeout(markUnnamed, 2000);
}
