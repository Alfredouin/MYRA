// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * Merging tabs into one on the top row.
 * Each part is started by gZenUIManager, which is `this` in it.
 */

/**
 * Tabs on top: sorting by site (Settings > Sidebar & Tabs > Top bar).
 * Once the row holds more plain tabs than the number set there, the tabs
 * of each site that has three or more fold into one place on the row: its
 * icon, its name and how many. It is not a group or a folder; nothing is
 * moved. A click shows that site's tabs in a list, and the one picked
 * becomes the tab you are on (shown beside the place while you are on it).
 *
 * The place is the site's first tab itself, drawn differently
 * ([ba-stack-head]); the others carry [ba-stacked] and are folded away.
 */
export function initCoreSiteStacks() {
  const root = document.documentElement;
  const ON = "core.top.site-stacks";
  const AFTER = "core.top.site-stacks-after";
  const MIN = 3;
  let mergeRestoreDone = false;
  // Each merge's tabs, in their order.
  const mergeOrder = new Map();
  const { SessionStore } = ChromeUtils.importESModule("moz-src:///browser/components/sessionstore/SessionStore.sys.mjs");
  const onTop = () => root.hasAttribute("core-top-tabs");
  const siteOf = tab => {
    try {
      const uri = tab.linkedBrowser?.currentURI;
      if (!uri || !/^https?$/.test(uri.scheme) || !uri.host) {
        return "";
      }
      try {
        return Services.eTLD.getBaseDomain(uri);
      } catch (e) {
        return uri.host.replace(/^www\./, "");
      }
    } catch (e) {
      return "";
    }
  };
  const nameOf = site => {
    const first = site.split(".")[0] || site;
    const known = { youtube: "YouTube", github: "GitHub", linkedin: "LinkedIn", chatgpt: "ChatGPT", tiktok: "TikTok" };
    return known[first] || first.charAt(0).toUpperCase() + first.slice(1);
  };
  // 6.43 recording: gBrowser.tabs only holds the space you are on, so
  // merges in the other spaces were never read back after a restart.
  // Every tab of every space.
  const allTabs = () => {
    try {
      const all = gZenWorkspaces?.allStoredTabs;
      if (all?.length) {
        return [...new Set([...all, ...gBrowser.tabs])];
      }
    } catch (e) {}
    return [...gBrowser.tabs];
  };
  // 6.43 recording: Zen keeps the same tabs in every window (same id), and
  // the session saver may take a tab's data from any window. A merge
  // changed in one window must change on that tab's copies in the other
  // windows too, or the old merge comes back after a restart.
  const otherWindows = () => {
    const out = [];
    try {
      for (const w of Services.wm.getEnumerator("navigator:browser")) {
        if (w != window && !w.closed && w.gBrowser) {
          out.push(w);
        }
      }
    } catch (e) {}
    return out;
  };
  const twinsOf = tab => {
    const out = [];
    if (!tab?.id) {
      return out;
    }
    for (const w of otherWindows()) {
      const t = w.document.getElementById(tab.id);
      if (t && t != tab && t.localName == "tab" && !t.closing) {
        out.push(t);
      }
    }
    return out;
  };
  let relayoutTimer = 0;
  const relayoutOthers = () => {
    clearTimeout(relayoutTimer);
    relayoutTimer = setTimeout(() => {
      for (const w of otherWindows()) {
        try {
          w.gZenUIManager?._coreSiteStacks?.();
        } catch (e) {}
      }
    }, 40);
  };
  // Save (id) or forget (null) a tab's merge, here and on its copies.
  const saveMerge = (tab, id) => {
    for (const t of [tab, ...twinsOf(tab)]) {
      try {
        if (id) {
          t.setAttribute("ba-merge", id);
          SessionStore.setCustomTabValue(t, "coreMerge", id);
        } else {
          if (t != tab) {
            t.removeAttribute("ba-merge");
            t.removeAttribute("ba-merge-head");
            t.removeAttribute("ba-merged");
            t.querySelector(".tab-content")?.removeAttribute("ba-merge-count");
          }
          SessionStore.deleteCustomTabValue(t, "coreMerge");
          SessionStore.deleteCustomTabValue(t, "coreMergeName");
        }
      } catch (e) {}
    }
    if (otherWindows().length) {
      relayoutOthers();
    }
  };
  // 17 Dec 2026 (7.31 recording): a merge can have a name of its own. It
  // is kept on every tab of the merge (and their copies), so it survives a
  // restart and tabs leaving it.
  const mergeNameOf = members => {
    for (const t of members) {
      try {
        const name = SessionStore.getCustomTabValue(t, "coreMergeName");
        if (name) {
          return name;
        }
      } catch (e) {}
    }
    return "";
  };
  const saveMergeName = (members, name) => {
    for (const tab of members) {
      for (const t of [tab, ...twinsOf(tab)]) {
        try {
          if (name) {
            SessionStore.setCustomTabValue(t, "coreMergeName", name);
          } else {
            SessionStore.deleteCustomTabValue(t, "coreMergeName");
          }
        } catch (e) {}
      }
    }
    queue();
    if (otherWindows().length) {
      relayoutOthers();
    }
  };
  // A tab with no saved merge (a window opened later) takes it from a copy.
  const mergeOfTwin = tab => {
    for (const t of twinsOf(tab)) {
      try {
        const v = SessionStore.getCustomTabValue(t, "coreMerge");
        if (v) {
          return v;
        }
      } catch (e) {}
    }
    return "";
  };
  const clear = tab => {
    tab.removeAttribute("ba-stacked");
    tab.removeAttribute("ba-stack-head");
    tab.removeAttribute("ba-stack-name");
    tab.removeAttribute("ba-stack-count");
    tab.querySelector(".tab-content")?.removeAttribute("ba-stack-name");
    tab.querySelector(".tab-content")?.removeAttribute("ba-stack-count");
    delete tab._coreStack;
  };
  const apply = () => {
    const enabled = onTop() && Services.prefs.getBoolPref(ON, false);
    const limit = Math.max(1, Services.prefs.getIntPref(AFTER, 15));
    // 9.55 recording: after a restart the merges sometimes stayed apart
    // (their saved value was never read back). Every layout re-reads it,
    // so a missed start mends itself on the next tab switch/open/close.
    const mergeCount = new Map();
    for (const tab of allTabs()) {
      if (!tab.hasAttribute("ba-merge") && !tab.closing) {
        try {
          let saved = SessionStore.getCustomTabValue(tab, "coreMerge");
          if (!saved) {
            saved = mergeOfTwin(tab);
            if (saved) {
              SessionStore.setCustomTabValue(tab, "coreMerge", saved);
            }
          }
          if (saved) {
            tab.setAttribute("ba-merge", saved);
          }
        } catch (e) {}
      }
      const id = !tab.closing && tab.getAttribute("ba-merge");
      if (id) {
        mergeCount.set(id, (mergeCount.get(id) ?? 0) + 1);
      }
    }
    for (const ws of document.querySelectorAll("zen-workspace")) {
      try {
        applyToSpace(ws, enabled, limit, mergeCount);
      } catch (e) {
        // One space failing must not leave the others unmerged.
        console.error("tab row layout", e);
      }
    }
  };
  // The tabs of a merge lie side by side on the row and keep their order
  // (27 Dec 2026, 6.48 recording), so going to another one moves nothing:
  // the merged tab stays in its spot (6 Dec, 5.10 recording). A tab opened
  // from one of them goes after them all, and dragging the merged tab takes
  // them along. In vertical tabs they are plain rows you order yourself.
  const keepTogether = (id, members, head) => {
    if (!onTop()) {
      mergeOrder.delete(id);
      return members;
    }
    const order = (mergeOrder.get(id) ?? []).filter(t => members.includes(t));
    members.forEach((t, i) => {
      if (!order.includes(t)) {
        order.splice(order.indexOf(members[i - 1]) + 1, 0, t);
      }
    });
    // While the session comes back its tabs are still being placed.
    if (mergeRestoreDone) {
      mergeOrder.set(id, order);
      // Dragged into a group or out of it: the whole merge goes along.
      for (const t of order) {
        this._coreBringTo(t, head);
      }
      const row = order.filter(t => t.parentNode == head.parentNode);
      const at = row.indexOf(head);
      for (let i = at - 1; i >= 0; i--) {
        if (row[i].nextElementSibling != row[i + 1]) {
          gBrowser.moveTabBefore(row[i], row[i + 1]);
        }
      }
      for (let i = at + 1; i < row.length; i++) {
        if (row[i].previousElementSibling != row[i - 1]) {
          gBrowser.moveTabAfter(row[i], row[i - 1]);
        }
      }
    }
    return order;
  };
  const applyToSpace = (ws, enabled, limit, mergeCount) => {
    {
      const normal = ws.querySelector(".zen-workspace-normal-tabs-section");
      const tabs = normal
        ? [...normal.querySelectorAll(":scope > .tabbrowser-tab:not([zen-empty-tab], [pinned], [zen-essential])")].filter(
            t => !t.closing && !t.hidden && !t.hasAttribute("ba-merge")
          )
        : [];
      const stacks = new Map();
      if (enabled && tabs.length > limit) {
        for (const tab of tabs) {
          const site = siteOf(tab);
          if (site) {
            stacks.set(site, [...(stacks.get(site) ?? []), tab]);
          }
        }
      }
      const done = new Set();
      for (const [site, members] of stacks) {
        if (members.length < MIN) {
          continue;
        }
        // The tab you are on stays on the row, beside the place.
        const head = members.find(t => !t.selected);
        for (const tab of members) {
          done.add(tab);
          tab._coreStack = members;
          tab.toggleAttribute("ba-stack-head", tab == head);
          tab.toggleAttribute("ba-stacked", tab != head && !tab.selected);
          const content = tab.querySelector(".tab-content");
          if (tab == head) {
            tab.setAttribute("ba-stack-name", nameOf(site));
            tab.setAttribute("ba-stack-count", String(members.length));
            content?.setAttribute("ba-stack-name", nameOf(site));
            content?.setAttribute("ba-stack-count", String(members.length));
          } else {
            tab.removeAttribute("ba-stack-name");
            tab.removeAttribute("ba-stack-count");
            content?.removeAttribute("ba-stack-name");
            content?.removeAttribute("ba-stack-count");
          }
        }
      }
      for (const tab of normal?.querySelectorAll(":scope > .tabbrowser-tab") ?? []) {
        if (!done.has(tab) && (tab.hasAttribute("ba-stacked") || tab.hasAttribute("ba-stack-head"))) {
          clear(tab);
        }
      }
      // Merged tabs (chosen by hand, "Merge into one tab"): one place on
      // the row, the tab you are on (or were last on) with a count.
      const merges = new Map();
      for (const tab of ws.querySelectorAll(".tabbrowser-tab[ba-merge]")) {
        if (!tab.closing) {
          const id = tab.getAttribute("ba-merge");
          merges.set(id, [...(merges.get(id) ?? []), tab]);
        }
      }
      for (const tab of ws.querySelectorAll(".tabbrowser-tab:is([ba-merge-head], [ba-merged])")) {
        if (!tab.hasAttribute("ba-merge")) {
          tab.removeAttribute("ba-merge-head");
          tab.removeAttribute("ba-merged");
          tab.querySelector(".tab-content")?.removeAttribute("ba-merge-count");
        }
      }
      for (const [id, members] of merges) {
        if (members.length < 2) {
          for (const t of members) {
            t.removeAttribute("ba-merge-head");
            t.removeAttribute("ba-merged");
            t.querySelector(".tab-content")?.removeAttribute("ba-merge-count");
            // Only forget a lone merge once the session is fully back:
            // while restoring, its partners may simply not be here yet.
            // Only when it is alone in the whole window (partners in
            // another space are not "gone").
            if (members.length < 2 && mergeRestoreDone && (mergeCount.get(id) ?? 0) < 2) {
              t.removeAttribute("ba-merge");
              saveMerge(t, null);
            }
          }
          continue;
        }
        // The tab you are on; else the one shown already (a tab joining
        // the merge doesn't take over its place, 11.30 recording); else
        // the one you were on last.
        const head = members.find(t => t.selected) ?? members.find(t => t.hasAttribute("ba-merge-head")) ?? [...members].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
        const order = keepTogether(id, members, head);
        const name = mergeNameOf(order);
        for (const t of order) {
          const title = t.querySelector(".tab-label");
          if (t == head && name) {
            title?.setAttribute("ba-merge-name", name);
          } else {
            title?.removeAttribute("ba-merge-name");
          }
          t._coreStack = order;
          t.toggleAttribute("ba-merge-head", t == head);
          t.toggleAttribute("ba-merged", t != head);
          const content = t.querySelector(".tab-content");
          if (t == head) {
            content?.setAttribute("ba-merge-count", String(members.length));
          } else {
            content?.removeAttribute("ba-merge-count");
          }
        }
      }
      // A tab that left its merge loses the merge's name.
      for (const title of ws.querySelectorAll(".tab-label[ba-merge-name]")) {
        if (!title.closest(".tabbrowser-tab[ba-merge-head]")) {
          title.removeAttribute("ba-merge-name");
        }
      }
    }
  };
  let timer = 0;
  const queue = () => {
    clearTimeout(timer);
    timer = setTimeout(apply, 30);
  };
  for (const type of ["TabOpen", "TabClose", "TabMove", "TabSelect", "TabPinned", "TabUnpinned", "TabGrouped", "TabUngrouped"]) {
    gBrowser.tabContainer.addEventListener(type, queue);
  }
  window.addEventListener("ZenWorkspaceAttached", queue);
  window.addEventListener("ZenWorkspacesUIUpdate", queue);
  // Merged tabs come back after a restart (session value coreMerge).
  const restoreMerge = tab => {
    try {
      const id = SessionStore.getCustomTabValue(tab, "coreMerge");
      if (id) {
        tab.setAttribute("ba-merge", id);
        queue();
      }
    } catch (e) {}
  };
  gBrowser.tabContainer.addEventListener("SSTabRestoring", e => restoreMerge(e.target));
  // 6 Dec 2026: on a big session the tabs can come back after the one
  // early check, so merged tabs showed up separated after a restart. Check
  // again when the whole session is back, and a few times after.
  const restoreAllMerges = () => {
    for (const tab of allTabs()) {
      if (!tab.hasAttribute("ba-merge")) {
        restoreMerge(tab);
      }
    }
  };
  for (const wait of [1200, 3000, 6000, 12000]) {
    setTimeout(restoreAllMerges, wait);
  }
  // Put the merges back and lay out the row right now (no 30 ms wait):
  // the window is shown straight after this (initCoreStartReveal).
  this._coreMergeFlush = () => {
    restoreAllMerges();
    clearTimeout(timer);
    apply();
  };
  // 10.01 recording: a window opened again (Dock) gets its tabs back
  // here, long after the whole session was back.
  window.addEventListener("SSWindowRestored", () => this._coreMergeFlush());
  SessionStore.promiseAllWindowsRestored?.then(() => {
    restoreAllMerges();
    setTimeout(() => {
      restoreAllMerges();
      mergeRestoreDone = true;
    }, 2000);
  });
  // Essentials and pinned tabs don't merge. A group's tabs are "pinned" to
  // the browser too, but they do.
  const mergeable = t => !t.hasAttribute("zen-essential") && !t.hasAttribute("zen-empty-tab") && (!t.pinned || !!t.closest("zen-folder"));
  this.coreMergeTabs = tabs => {
    tabs = tabs.filter(mergeable);
    if (tabs.length < 2) {
      return;
    }
    // Joining a merged tab joins its whole merge.
    const id = tabs.map(t => t.getAttribute("ba-merge")).find(Boolean) || `m${Date.now().toString(36)}`;
    const all = new Set(tabs);
    for (const t of tabs) {
      const old = t.getAttribute("ba-merge");
      if (old && old != id) {
        allTabs().filter(x => x.getAttribute("ba-merge") == old).forEach(x => all.add(x));
      }
    }
    // A merge you already have stays where it is; a new one is made in the
    // group when any of its tabs is in one.
    const place = tabs.find(t => t.getAttribute("ba-merge") == id) ?? tabs.find(t => t.closest("zen-folder")) ?? tabs[0];
    const first = tabs.find(t => t.parentNode == place.parentNode);
    const commit = () => {
      let last = first;
      for (const t of all) {
        saveMerge(t, id);
        this._coreBringTo(t, first);
        // Keep them side by side, in their order, after the first one.
        if (t != first && t.parentNode == first.parentNode) {
          try {
            gBrowser.moveTabAfter(t, last);
            last = t;
          } catch (e) {}
        }
      }
      gBrowser.clearMultiSelectedTabs();
    };
    // 11.30 recording: joining a merge is animated. The tabs that go
    // inside fold away (the row closes up behind them), then the merged
    // tab takes its place and its count pops.
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!onTop() || reduce || !this._coreFold) {
      commit();
      queue();
      return;
    }
    // Everything in the merge once joined (its tabs already there too).
    const members = [...new Set([...all, ...allTabs().filter(x => x.getAttribute("ba-merge") == id && !x.closing)])];
    // The tab the merge will show (the same choice as apply()).
    const head = members.find(t => t.selected) ?? members.find(t => t.hasAttribute("ba-merge-head")) ?? [...members].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
    const shown = t => t.isConnected && !t.closing && t.getBoundingClientRect().width > 0.5;
    const leaving = members.filter(t => t != head && shown(t));
    const rowItems = () => [...gBrowser.tabContainer.querySelectorAll("zen-workspace[active] :is(.tabbrowser-tab, .tab-group-label-container)")].filter(shown);
    const settle = () => {
      // The folded tabs are now hidden in the merge: their held sizes go.
      for (const t of leaving) {
        t.removeAttribute("ba-w-anim");
        for (const prop of ["width", "min-width", "max-width", "flex", "opacity", "padding-inline-start", "padding-inline-end", "margin-inline-start", "margin-inline-end", "--ba-k", "--ba-label-w"]) {
          t.style.removeProperty(prop);
        }
      }
      const before = new Map(rowItems().filter(el => !leaving.includes(el)).map(el => [el, el.getBoundingClientRect()]));
      commit();
      clearTimeout(timer);
      apply();
      // The merged tab moved into the merge's spot: it slides there.
      this._coreMorph?.(before);
      const content = head.querySelector(".tab-content");
      if (content) {
        content.removeAttribute("ba-merge-pop");
        void content.getBoundingClientRect();
        content.setAttribute("ba-merge-pop", "");
        setTimeout(() => content.removeAttribute("ba-merge-pop"), 700);
      }
    };
    if (!leaving.length) {
      settle();
      return;
    }
    this._coreFold(leaving, true, { keep: true, done: settle });
  };
  this.coreUnmergeTabs = tab => {
    const id = tab.getAttribute("ba-merge");
    for (const t of allTabs().filter(x => x.getAttribute("ba-merge") == id)) {
      t.removeAttribute("ba-merge");
      t.removeAttribute("ba-merge-head");
      t.removeAttribute("ba-merged");
      t.querySelector(".tab-content")?.removeAttribute("ba-merge-count");
      saveMerge(t, null);
    }
    queue();
  };
  // 6 Dec 2026 (5.10 recording): take one tab out of its merge. It comes
  // out right after the merged tab, which stays in its spot.
  this.coreUnmergeOne = tab => {
    const id = tab?.getAttribute("ba-merge");
    if (!id) {
      return;
    }
    const rest = allTabs().filter(x => x != tab && x.getAttribute("ba-merge") == id && !x.closing);
    tab.removeAttribute("ba-merge");
    tab.removeAttribute("ba-merge-head");
    tab.removeAttribute("ba-merged");
    tab.querySelector(".tab-content")?.removeAttribute("ba-merge-count");
    saveMerge(tab, null);
    if (rest.length) {
      const shown = rest.find(t => t.hasAttribute("ba-merge-head"));
      const next = shown ?? [...rest].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
      if (!shown && next.parentNode == tab.parentNode) {
        try {
          gBrowser.moveTabBefore(next, tab);
        } catch (e) {}
      } else if (shown && shown.parentNode == tab.parentNode) {
        try {
          gBrowser.moveTabAfter(tab, shown);
        } catch (e) {}
      }
    }
    // A merge left with one tab is no merge.
    if (rest.length == 1) {
      rest[0].removeAttribute("ba-merge");
      saveMerge(rest[0], null);
    }
    clearTimeout(timer);
    apply();
    // On the row it grows in beside the merged tab.
    if (onTop()) {
      this._coreFold([tab], false, { solid: true });
    }
  };
  {
    const menu = document.getElementById("tabContextMenu");
    const merge = document.createXULElement("menuitem");
    merge.id = "core-merge-tabs";
    merge.setAttribute("label", "Merge into one tab");
    const unmerge = document.createXULElement("menuitem");
    unmerge.id = "core-unmerge-tabs";
    unmerge.setAttribute("label", "Unmerge tabs");
    // 6 Dec 2026: take just this tab out (the others stay merged).
    const takeOut = document.createXULElement("menuitem");
    takeOut.id = "core-unmerge-one";
    takeOut.setAttribute("label", "Take this tab out of the merge");
    const rename = document.createXULElement("menuitem");
    rename.id = "core-rename-merge";
    rename.setAttribute("label", "Rename merged tab…");
    const anchor = document.getElementById("context_moveTabOptions");
    // 5.23 recording: add a tab (or the selected tabs) to a merged tab you already have.
    const addTo = document.createXULElement("menu");
    addTo.id = "core-add-to-merge";
    addTo.setAttribute("label", "Add to merged tab");
    const addPopup = document.createXULElement("menupopup");
    addTo.append(addPopup);
    if (anchor) {
      anchor.before(merge, addTo, rename, takeOut, unmerge);
    } else {
      menu?.prepend(merge, addTo, rename, takeOut, unmerge);
    }
    const mergesNow = () => {
      const map = new Map();
      for (const t of gBrowser.tabs) {
        const id = t.getAttribute("ba-merge");
        if (id && !t.closing) map.set(id, [...(map.get(id) ?? []), t]);
      }
      return [...map].filter(([, m]) => m.length >= 2);
    };
    let ctx = null;
    menu?.addEventListener("popupshowing", e => {
      if (e.target != menu) {
        return;
      }
      ctx = TabContextMenu.contextTab;
      const sel = ctx?.multiselected ? gBrowser.selectedTabs.filter(mergeable) : [];
      merge.hidden = sel.length < 2;
      unmerge.hidden = !ctx?.hasAttribute("ba-merge");
      takeOut.hidden = unmerge.hidden;
      rename.hidden = unmerge.hidden;
      const targets = (ctx?.multiselected ? gBrowser.selectedTabs : ctx ? [ctx] : []).filter(mergeable);
      const own = ctx?.getAttribute("ba-merge");
      const list = mergesNow().filter(([id]) => id != own);
      addTo.hidden = !targets.length || !list.length;
      addPopup.replaceChildren();
      for (const [, members] of list) {
        const head = members.find(t => t.hasAttribute("ba-merge-head")) ?? members[0];
        const mi = document.createXULElement("menuitem");
        mi.setAttribute("label", `${mergeNameOf(members) || head.label} (${members.length} tabs)`);
        mi.className = "menuitem-iconic";
        const img = head.getAttribute("image");
        if (img) mi.setAttribute("image", img);
        mi.addEventListener("command", () => this.coreMergeTabs([head, ...targets]));
        addPopup.append(mi);
      }
    });
    merge.addEventListener("command", () => this.coreMergeTabs(gBrowser.selectedTabs));
    unmerge.addEventListener("command", () => ctx && this.coreUnmergeTabs(ctx));
    takeOut.addEventListener("command", () => ctx && this.coreUnmergeOne(ctx));
    // Opens the merge's list with its name ready to type.
    rename.addEventListener("command", () => {
      const head = ctx && (ctx._coreStack ?? []).find(t => t.hasAttribute("ba-merge-head"));
      if (head) {
        open(head, { rename: true });
      }
    });
  }
  gBrowser.addTabsProgressListener({
    onLocationChange(browser, webProgress) {
      if (webProgress?.isTopLevel) {
        queue();
      }
    },
  });
  for (const pref of [ON, AFTER, "zen.tabs.vertical"]) {
    Services.prefs.addObserver(pref, queue);
    window.addEventListener("unload", () => Services.prefs.removeObserver(pref, queue), { once: true });
  }
  new MutationObserver(queue).observe(root, { attributes: true, attributeFilter: ["core-top-tabs"] });
  setTimeout(apply, 1500);

  // The list a place or the Essentials arrow opens (its tabs; the one you
  // pick is where you go).
  const list = document.createElement("div");
  list.id = "core-stack-list";
  list.setAttribute("popover", "manual");
  root.append(list);
  let closing = 0;
  const hide = () => {
    clearTimeout(closing);
    list.removeAttribute("closing");
    list.matches(":popover-open") && list.hidePopover();
  };
  // It fades out (bsl-out, 140 ms), then goes.
  const close = () => {
    if (list.matches(":popover-open") && !list.hasAttribute("closing")) {
      list.setAttribute("closing", "");
      closing = setTimeout(hide, 140);
    }
  };
  const outside = event => {
    // A press on the place that opened it is left to its own click,
    // which closes it (a second press used to close and reopen it).
    if (!list.contains(event.target) && !list._head?.contains(event.target)) {
      close();
    }
  };
  const onKey = event => {
    if (event.target.classList?.contains("bsl-name")) {
      return;
    }
    if (event.key == "Escape") {
      close();
    } else if (list.matches(":popover-open") && ["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) {
      list.onkeydown?.(event);
    }
  };
  list.addEventListener("toggle", event => {
    if (event.newState == "closed") {
      window.removeEventListener("mousedown", outside, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("deactivate", close);
    }
  });
  // 6 Dec 2026 (5.10 recording): right-click a tab in a merge's list to
  // go to it, take it out of the merge, or close it.
  const rowMenu = document.createXULElement("menupopup");
  rowMenu.id = "core-merge-row-menu";
  let rowTab = null;
  const rowItem = (label, fn) => {
    const mi = document.createXULElement("menuitem");
    mi.setAttribute("label", label);
    mi.addEventListener("command", () => rowTab?.isConnected && fn(rowTab));
    rowMenu.append(mi);
    return mi;
  };
  rowItem("Go to this tab", tab => (gBrowser.selectedTab = tab));
  rowItem("Take out of the merge", tab => this.coreUnmergeOne(tab));
  rowMenu.append(document.createXULElement("menuseparator"));
  // The merged tab stays on the row: only what it shows changes, at once.
  const closeMerged = tab => {
    gBrowser.removeTab(tab);
    clearTimeout(timer);
    apply();
  };
  rowItem("Close tab", closeMerged);
  (document.getElementById("mainPopupSet") ?? document.documentElement).append(rowMenu);
  // 11.41 recording: the list, redesigned. A header with the tabs'
  // icons, how many and from where, and (for a merge) Unmerge all; a
  // search field when there are many; rows with the site under the
  // title, the tab you are on marked, and Take out / Close on hover.
  // Arrow keys move through it, Enter opens.
  const host = tab => {
    try {
      return tab.linkedBrowser?.currentURI?.host?.replace(/^www\./, "") || "";
    } catch (e) {
      return "";
    }
  };
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const open = (head, { rename = false } = {}) => {
    hide();
    const members = (head._coreStack ?? []).filter(t => t.isConnected && !t.closing);
    const isMerge = head.hasAttribute("ba-merge-head");
    const isArrow = head.id == "core-pinned-arrow";
    list._head = head;
    list.replaceChildren();
    list.toggleAttribute("bsl-merge", isMerge);

    // Header.
    const top = el("div", "bsl-head");
    const faces = el("div", "bsl-faces");
    const words = el("div", "bsl-headtext");
    const mergeName = isMerge ? mergeNameOf(members) : "";
    const title = el("div", "bsl-title");
    const sub = el("div", "bsl-sub");
    words.append(title, sub);
    // A merge's name: double-click the title (or Rename merged tab…) and
    // type; Enter keeps it, Escape leaves it, an empty name removes it.
    const renameMerge = () => {
      const field = el("input", "bsl-title bsl-name");
      field.value = mergeName;
      field.placeholder = "Name this merged tab";
      field.spellcheck = false;
      title.replaceWith(field);
      field.focus();
      field.select();
      field.addEventListener("keydown", event => {
        if (event.key == "Enter") {
          event.preventDefault();
          saveMergeName(tabsIn(), field.value.replace(/\s+/g, " ").trim());
          close();
        } else if (event.key == "Escape") {
          event.preventDefault();
          field.replaceWith(title);
        }
      });
    };
    if (isMerge) {
      title.title = "Double-click to name this merged tab";
      title.addEventListener("dblclick", renameMerge);
    }
    top.append(faces, words);
    if (isMerge) {
      const all = el("button", "bsl-headbtn");
      all.type = "button";
      all.title = "Put every tab back on the row";
      all.append(el("span", "bsl-ico bsl-ico-split"), el("span", "", "Unmerge"));
      all.addEventListener("click", () => {
        close();
        this.coreUnmergeTabs(list._head);
      });
      top.append(all);
    }
    list.append(top);

    // Search, when there are many.
    let search = null;
    if (members.length > 6) {
      const box = el("label", "bsl-search");
      box.append(el("span", "bsl-ico bsl-ico-search"));
      search = el("input");
      search.spellcheck = false;
      box.append(search);
      list.append(box);
    }

    const rows = el("div", "bsl-rows");
    list.append(rows);
    const empty = el("div", "bsl-empty", members.length ? "No tab matches" : "Nothing pinned yet");
    empty.hidden = members.length > 0;
    list.append(empty);

    const rowsIn = () => [...rows.querySelectorAll(".bsl-row:not(.bsl-leaving)")];
    const tabsIn = () => rowsIn().map(row => row._tab);
    // The header and the marks, from the tabs in the list now.
    const describe = () => {
      const tabs = tabsIn();
      const n = tabs.length;
      faces.replaceChildren(...tabs.slice(0, 3).map(t => {
        const f = el("img", "bsl-face");
        f.src = t.getAttribute("image") || "chrome://global/skin/icons/defaultFavicon.svg";
        f.alt = "";
        return f;
      }));
      title.textContent = isMerge ? mergeName || `${n} tabs` : head.getAttribute("ba-stack-name") || "Tabs";
      const count = `${n} ${n == 1 ? "tab" : "tabs"}`;
      const sites = [...new Set(tabs.map(host).filter(Boolean))];
      const where = sites.slice(0, 2).join(", ") + (sites.length > 2 ? ` +${sites.length - 2}` : "");
      sub.textContent = isMerge ? `${mergeName ? count : "Merged"} · ${where || "Merged"}` : count;
      if (search) {
        search.placeholder = `Search ${n} tabs`;
      }
      for (const row of rowsIn()) {
        const tab = row._tab;
        row.toggleAttribute("selected", tab.selected);
        row.querySelector(".bsl-now").hidden = !tab.selected;
        row.toggleAttribute("asleep", !tab.selected && !isArrow && (tab.hasAttribute("pending") || tab.hasAttribute("discarded")));
      }
    };
    // A row on its way out closes up (.bsl-leaving, 200 ms) and the ones
    // below follow it; then its tab goes and the list shows what is left.
    const leave = (row, act) => {
      row.classList.add("bsl-leaving");
      setTimeout(() => {
        act(row._tab);
        row.remove();
        const left = tabsIn();
        if (left.length < (isMerge ? 2 : 1)) {
          close();
          return;
        }
        if (isMerge) {
          list._head = left.find(t => t.hasAttribute("ba-merge-head"));
        }
        describe();
      }, 200);
    };

    members.forEach((tab, i) => {
      const row = el("button", "bsl-row");
      row.type = "button";
      row.style.setProperty("--i", Math.min(i, 12));
      row._tab = tab;
      const tile = el("span", "bsl-tile");
      const icon = el("img", "bsl-icon");
      icon.src = tab.getAttribute("image") || "chrome://global/skin/icons/defaultFavicon.svg";
      icon.alt = "";
      tile.append(icon);
      const text = el("span", "bsl-text");
      const label = el("span", "bsl-label", tab.label);
      const where = el("span", "bsl-host", host(tab));
      where.prepend(el("span", "bsl-now", "Current"));
      text.append(label, where);
      const acts = el("span", "bsl-acts");
      if (isMerge) {
        const out = el("span", "bsl-act bsl-ico bsl-ico-out");
        out.title = "Take out of the merge";
        out.addEventListener("click", event => {
          event.stopPropagation();
          leave(row, this.coreUnmergeOne);
        });
        acts.append(out);
      }
      // Essentials are kept: the list only goes to them.
      if (!tab.hasAttribute("zen-essential")) {
        const x = el("span", "bsl-act bsl-close bsl-ico bsl-ico-close");
        x.title = "Close tab";
        x.addEventListener("click", event => {
          event.stopPropagation();
          leave(row, isMerge ? closeMerged : t => gBrowser.removeTab(t, { animate: true }));
        });
        acts.append(x);
      }
      row.append(tile, text, acts);
      row.addEventListener("click", () => {
        if (row._dragged) {
          return;
        }
        close();
        gBrowser.selectedTab = tab;
      });
      if (isMerge) {
        row.addEventListener("contextmenu", event => {
          event.preventDefault();
          event.stopPropagation();
          rowTab = tab;
          close();
          rowMenu.openPopupAtScreen(event.screenX, event.screenY, true);
        });
      }
      // A pinned tab can be dragged out of the arrow's list onto the row,
      // where it becomes a plain tab in the spot it is dropped.
      if (isArrow && !tab.hasAttribute("zen-essential")) {
        row.addEventListener("pointerdown", down => {
          if (down.button != 0 || down.target.closest(".bsl-close")) {
            return;
          }
          let ghost = null;
          const moveGhost = e => {
            if (!ghost) {
              if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 5) {
                return;
              }
              row._dragged = true;
              ghost = document.createElement("div");
              ghost.id = "core-list-ghost";
              ghost.append(icon.cloneNode(), Object.assign(document.createElement("span"), { textContent: tab.label }));
              root.append(ghost);
              close();
            }
            ghost.style.left = `${e.clientX + 6}px`;
            ghost.style.top = `${e.clientY + 6}px`;
          };
          const up = e => {
            window.removeEventListener("pointermove", moveGhost, true);
            window.removeEventListener("pointerup", up, true);
            if (!ghost) {
              return;
            }
            ghost.remove();
            const strip = gBrowser.tabContainer.getBoundingClientRect();
            if (e.clientY >= strip.top - 8 && e.clientY <= strip.bottom + 8) {
              this._corePlaceAt?.(tab, e.clientX);
            }
            setTimeout(() => (row._dragged = false), 0);
          };
          window.addEventListener("pointermove", moveGhost, true);
          window.addEventListener("pointerup", up, true);
        });
      }
      rows.append(row);
    });
    describe();

    // Search and keys.
    const visible = () => [...rows.querySelectorAll(".bsl-row:not([hidden])")];
    const focusRow = r => {
      rows.querySelector(".bsl-row[focused]")?.removeAttribute("focused");
      if (r) {
        r.setAttribute("focused", "");
        r.scrollIntoView({ block: "nearest" });
      }
    };
    search?.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      for (const r of rows.querySelectorAll(".bsl-row")) {
        r.hidden = !!q && !`${r._tab.label} ${host(r._tab)}`.toLowerCase().includes(q);
      }
      empty.hidden = visible().length > 0;
      focusRow(q ? visible()[0] : null);
    });
    list.onkeydown = event => {
      const vis = visible();
      const cur = rows.querySelector(".bsl-row[focused]");
      const i = vis.indexOf(cur);
      if (event.key == "ArrowDown" || event.key == "ArrowUp") {
        event.preventDefault();
        const next = vis[(i + (event.key == "ArrowDown" ? 1 : -1) + vis.length + (i < 0 && event.key == "ArrowUp" ? 1 : 0)) % vis.length];
        focusRow(next);
      } else if (event.key == "Enter" && (cur || vis.length == 1)) {
        event.preventDefault();
        (cur || vis[0]).click();
      }
    };
    const r = head.getBoundingClientRect();
    list.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - 368)))}px`;
    list.style.top = `${Math.round(r.bottom + 6)}px`;
    list.showPopover();
    if (rename && isMerge) {
      renameMerge();
    } else {
      list.querySelector(".bsl-search input")?.focus();
    }
    setTimeout(() => {
      window.addEventListener("mousedown", outside, true);
      window.addEventListener("keydown", onKey, true);
      window.addEventListener("deactivate", close);
    }, 0);
  };
  const toggle = head => {
    if (list.matches(":popover-open:not([closing])") && list._head == head) {
      close();
    } else {
      open(head);
    }
  };
  this._coreTabList = { list, toggle };
  // A press on a place opens its list instead of going to that tab.
  for (const type of ["mousedown", "click"]) {
    gBrowser.tabContainer.addEventListener(
      type,
      event => {
        if (event.button != 0) {
          return;
        }
        const head = event.target.closest?.("tab.tabbrowser-tab:is([ba-stack-head], [ba-merge-head])");
        if (!head || event.shiftKey || event.metaKey || event.ctrlKey) {
          return;
        }
        // The merged tab's × closes every tab inside it.
        if (head.hasAttribute("ba-merge-head") && event.target.closest(".tab-close-button")) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (type == "click") {
            close();
            const inside = (head._coreStack ?? [head]).filter(t => t.isConnected);
            if (!this.coreCloseInGroup(inside)) {
              gBrowser.removeTabs(inside, { animate: true });
            }
          }
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        if (type == "click") {
          toggle(head);
        }
      },
      true
    );
  }
  this._coreSiteStacks = apply;
}
