// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * The Control-Tab switcher.
 * Each part is started by gZenUIManager, which is `this` in it.
 */

/**
 * Option+Tab, like Alt+Tab on Windows. Hold Option and press
 * Tab: the page dims and the tabs of this space (and Essentials) show as
 * previews, most recently used first. Tab / Shift+Tab or the arrows move,
 * letting go of Option (or Enter, or a click) switches, Escape cancels.
 * Settings > Tab Behaviour can turn it off.
 */
export function initCoreTabSwitcher() {
  const PREF = "core.tabs.switcher";
  const HTML = "http://www.w3.org/1999/xhtml";
  const overlay = document.createElementNS(HTML, "div");
  overlay.id = "core-tab-switcher";
  overlay.setAttribute("popover", "manual");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-label", "Switch tab");
  const grid = document.createElementNS(HTML, "div");
  grid.className = "ba-switcher-grid";
  overlay.append(grid);
  (document.getElementById("zen-main-app-wrapper") ?? document.documentElement).append(overlay);

  let tabs = [];
  let index = 0;
  let open = false;
  let closeTimer = 0;

  // A fresh picture of a tab as it is left, so its preview is ready.
  const capture = async tab => {
    try {
      if (!tab?.linkedBrowser?.browsingContext || tab.hasAttribute("pending")) {
        return;
      }
      const canvas = await tabPreviews.capture(tab, false);
      if (canvas) {
        tab._baSwitcherPreview = canvas;
        tab._baSwitcherPreviewURI = tab.linkedBrowser.currentURI.spec;
      }
    } catch (e) {}
  };
  // Loaded tabs get their picture soon after they finish loading too, so
  // the switcher has it ready the first time.
  gBrowser.addTabsProgressListener({
    onStateChange(browser, webProgress, request, flags) {
      if (
        webProgress?.isTopLevel &&
        flags & Ci.nsIWebProgressListener.STATE_STOP &&
        Services.prefs.getBoolPref(PREF, true)
      ) {
        const tab = gBrowser.getTabForBrowser(browser);
        setTimeout(() => tab && !tab.closing && capture(tab), 1500);
      }
    },
  });
  // The picture costs ~30ms of the main thread, which made a switch's or a
  // close's animation (and a drag) skip frames. So pictures wait until
  // the mouse and keyboard have been still for a moment, then are taken
  // one at a time. A tab being closed needs no picture at all.
  const waiting = new Set();
  let quietTimer = 0;
  const takeWaiting = () => {
    quietTimer = 0;
    const [tab] = waiting;
    if (!tab) {
      return;
    }
    waiting.delete(tab);
    requestIdleCallback(async () => {
      if (quietTimer) {
        // Something happened meanwhile: back in line.
        waiting.add(tab);
        return;
      }
      if (tab.isConnected && !tab.closing && !tab.selected) {
        await capture(tab);
      }
      if (waiting.size && !quietTimer) {
        quietTimer = setTimeout(takeWaiting, 300);
      }
    });
  };
  const waitForQuiet = () => {
    if (!waiting.size) {
      return;
    }
    clearTimeout(quietTimer);
    quietTimer = setTimeout(takeWaiting, 1500);
  };
  for (const type of ["pointerdown", "pointermove", "keydown", "wheel"]) {
    window.addEventListener(type, waitForQuiet, { capture: true, passive: true });
  }
  gBrowser.tabContainer.addEventListener("TabSelect", event => {
    const previous = event.detail?.previousTab;
    if (previous && !previous.closing && Services.prefs.getBoolPref(PREF, true)) {
      waiting.add(previous);
      waitForQuiet();
    }
  });
  gBrowser.tabContainer.addEventListener("TabClose", event => waiting.delete(event.target));

  const preview = async (tab, box) => {
    let picture = null;
    if (
      tab._baSwitcherPreview &&
      tab._baSwitcherPreviewURI == tab.linkedBrowser?.currentURI?.spec &&
      !tab.selected
    ) {
      picture = tab._baSwitcherPreview;
    } else if (tab.linkedBrowser?.browsingContext && !tab.hasAttribute("pending")) {
      await capture(tab);
      picture = tab._baSwitcherPreview ?? null;
    } else {
      try {
        picture = await tabPreviews.loadImage(
          SessionStore.getLazyTabValue?.(tab, "url") || tab.linkedBrowser.currentURI.spec
        );
      } catch (e) {}
    }
    if (!picture || !box.isConnected) {
      return;
    }
    let node = picture;
    if (picture.localName == "canvas") {
      // A copy: the same canvas can only be in one place.
      node = document.createElementNS(HTML, "canvas");
      node.width = picture.width;
      node.height = picture.height;
      node.getContext("2d").drawImage(picture, 0, 0);
    } else {
      node = picture.cloneNode();
    }
    node.className = "ba-switcher-picture";
    box.replaceChildren(node);
    box.toggleAttribute("has-picture", true);
  };

  const select = i => {
    if (!tabs.length) {
      return;
    }
    index = (i + tabs.length) % tabs.length;
    [...grid.children].forEach((card, n) => card.toggleAttribute("selected", n == index));
    grid.children[index]?.scrollIntoView({ block: "nearest" });
  };

  // What the switcher lists: the loaded tabs of this space's tab list (no
  // Essentials, nothing unloaded), a split view as one item.
  const loaded = tab =>
    tab.localName == "tab" &&
    !tab.closing &&
    !tab.hasAttribute("zen-empty-tab") &&
    !tab.hasAttribute("zen-essential") &&
    !tab.hasAttribute("pending") &&
    !!tab.linkedBrowser?.browsingContext;
  const items = () => {
    const seen = new Set();
    const out = [];
    for (const tab of gBrowser.visibleTabs) {
      if (seen.has(tab) || !loaded(tab)) {
        continue;
      }
      const group = window.gZenViewSplitter?._data?.find(g => g.tabs.includes(tab));
      const members = group ? group.tabs.filter(t => t.isConnected && !t.closing) : [tab];
      members.forEach(t => seen.add(t));
      out.push({
        tabs: members,
        current: members.includes(gBrowser.selectedTab),
        used: Math.max(...members.map(t => t.lastAccessed || 0)),
      });
    }
    out.sort((x, y) => (y.current ? 1 : 0) - (x.current ? 1 : 0) || y.used - x.used);
    return out;
  };

  const build = () => {
    tabs = items();
    grid.replaceChildren(
      ...tabs.map((item, n) => {
        const card = document.createElementNS(HTML, "button");
        card.className = "ba-switcher-card";
        card.setAttribute("tabindex", "-1");
        card.toggleAttribute("split", item.tabs.length > 1);
        const box = document.createElementNS(HTML, "div");
        box.className = "ba-switcher-preview";
        // One pane per page: a split view shows its pages side by side.
        for (const tab of item.tabs) {
          const pane = document.createElementNS(HTML, "div");
          pane.className = "ba-switcher-pane";
          const big = document.createElementNS(HTML, "img");
          big.className = "ba-switcher-big-icon";
          big.src = tab.getAttribute("image") || "chrome://global/skin/icons/defaultFavicon.svg";
          pane.append(big);
          pane._baTab = tab;
          box.append(pane);
        }
        const label = document.createElementNS(HTML, "div");
        label.className = "ba-switcher-label";
        for (const tab of item.tabs) {
          const icon = document.createElementNS(HTML, "img");
          icon.className = "ba-switcher-icon";
          icon.src = tab.getAttribute("image") || "chrome://global/skin/icons/defaultFavicon.svg";
          label.append(icon);
        }
        const title = document.createElementNS(HTML, "span");
        title.textContent = item.tabs.map(t => t.label).join("  |  ");
        label.append(title);
        card.append(box, label);
        card.addEventListener("mouseenter", () => select(n));
        card.addEventListener("mousedown", event => event.preventDefault());
        card.addEventListener("click", () => {
          select(n);
          commit();
        });
        return card;
      })
    );
    // Pictures once the cards are in place.
    for (const pane of grid.querySelectorAll(".ba-switcher-pane")) {
      preview(pane._baTab, pane);
    }
    // As many columns as fit nicely, up to 5.
    overlay.style.setProperty("--ba-switcher-cols", String(Math.min(5, Math.max(1, Math.ceil(Math.sqrt(tabs.length * 1.6))))));
  };

  const show = backwards => {
    clearTimeout(closeTimer);
    build();
    if (tabs.length < 1) {
      return;
    }
    open = true;
    overlay.classList.remove("closing");
    if (!overlay.matches(":popover-open")) {
      overlay.showPopover();
    }
    overlay.classList.remove("opening");
    void overlay.offsetWidth;
    overlay.classList.add("opening");
    select(backwards ? tabs.length - 1 : Math.min(1, tabs.length - 1));
  };

  const hide = () => {
    if (!open) {
      return;
    }
    open = false;
    overlay.classList.remove("opening");
    overlay.classList.add("closing");
    closeTimer = setTimeout(() => {
      overlay.classList.remove("closing");
      if (overlay.matches(":popover-open")) {
        overlay.hidePopover();
      }
      grid.replaceChildren();
    }, 160);
  };

  const commit = () => {
    const item = tabs[index];
    hide();
    const tab = item?.tabs.find(t => !t.closing);
    // A split view opens as it is (any of its tabs brings it back).
    if (tab && !item.tabs.includes(gBrowser.selectedTab)) {
      gBrowser.selectedTab = tab;
    }
  };

  window.addEventListener(
    "keydown",
    event => {
      if (event.key == "Tab" && event.altKey && !event.metaKey && !event.ctrlKey) {
        if (!Services.prefs.getBoolPref(PREF, true)) {
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!open) {
          show(event.shiftKey);
        } else {
          select(index + (event.shiftKey ? -1 : 1));
        }
        return;
      }
      if (!open) {
        return;
      }
      const moves = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 0, ArrowUp: 0 };
      if (event.key in moves) {
        const cols = +overlay.style.getPropertyValue("--ba-switcher-cols") || 1;
        const step = moves[event.key] || (event.key == "ArrowDown" ? cols : -cols);
        select(index + step);
      } else if (event.key == "Enter") {
        commit();
      } else if (event.key == "Escape") {
        hide();
      } else if (event.key != "Alt" && event.key != "Shift") {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true
  );
  window.addEventListener(
    "keyup",
    event => {
      if (open && event.key == "Alt") {
        event.preventDefault();
        commit();
      }
    },
    true
  );
  // A click outside the previews, or leaving the window, cancels.
  window.addEventListener(
    "mousedown",
    event => {
      if (open && !overlay.querySelector(".ba-switcher-grid")?.contains(event.composedTarget ?? event.target)) {
        hide();
      }
    },
    true
  );
  window.addEventListener("blur", () => hide());
}
