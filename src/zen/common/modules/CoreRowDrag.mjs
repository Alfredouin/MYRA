// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/**
 * Dragging tabs and groups along the top row.
 * Each part is started by gZenUIManager, which is `this` in it.
 */

/**
 * The browser, tabs on top: dragging a tab along the row, like Brave. The
 * tab follows the mouse and the tabs it passes slide aside; over a group's
 * label it joins that group; over the tabs of an open group it goes in
 * among them; dragged out of a group it leaves it. On release everything
 * glides to its new place. (The sidebar's own drag is not used here.)
 */
export function initCoreRowDrag() {
  const root = document.documentElement;
  const tabsEl = gBrowser.tabContainer;
  const onTop = () => root.hasAttribute("core-top-tabs");
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const folderOf = el => {
    if (el?.localName == "tab") {
      return el.group?.isZenFolder ? el.group : null;
    }
    return el?.parentElement?.isZenFolder ? el.parentElement : null;
  };
  // A split view that is not inside a group: it moves as one piece.
  const splitOf = el =>
    el?.localName == "tab" && el.group?.hasAttribute?.("split-view-group") && !el.group.closest("zen-folder") ? el.group : null;
  // 10.32 recording: a split drawn as one tab ([ba-one]) has no box of its
  // own (display: contents), so its first tab is what is measured and moved.
  const face = el => (el?.localName == "tab-group" && el.hasAttribute("ba-one") ? el.querySelector(".tabbrowser-tab") ?? el : el);
  // Everything you can see on the row, in order: group labels and tabs.
  const stripItems = () => {
    const ws = gZenWorkspaces.activeWorkspaceElement;
    if (!ws) {
      return [];
    }
    // Sorted as drawn: a plain tab can sit between groups (see rowOrder).
    // A split view outside the groups is one piece on the row: its two
    // tabs move together (7.29 recording: dragging its second tab did
    // nothing, the split kept its first tab's place).
    const seen = new Set();
    return [
      ...ws.querySelectorAll(
        "zen-folder > .tab-group-label-container, .tabbrowser-tab:not([zen-essential], [zen-empty-tab])"
      ),
    ]
      .map(el => splitOf(el) || el)
      .filter(el => !seen.has(el) && seen.add(el))
      .map(el => [el, face(el).getBoundingClientRect()])
      .filter(([, r]) => r.width > 6)
      .sort((a, b) => a[1].left - b[1].left)
      .map(([el]) => el);
  };
  // Where plain tabs sit among the groups, as in Chrome and Brave: each
  // plain tab remembers the group it comes after ("^" before them all,
  // nothing: after the last), kept with the tab across restarts. Groups
  // and their tabs keep their own order; the row is laid out with CSS
  // order on the top bar only, so the sidebar never sees any of this.
  const ANCHOR = "coreRowAfter";
  const anchorOf = tab => {
    // A split view's place is its first tab's.
    if (tab?.localName == "tab-group") {
      tab = tab.querySelector(".tabbrowser-tab");
    }
    try {
      return SessionStore.getCustomTabValue(tab, ANCHOR) || "";
    } catch (e) {
      return "";
    }
  };
  const setAnchor = (tab, value) => {
    // A split view: both its tabs take the place.
    if (tab?.localName == "tab-group") {
      for (const t of tab.querySelectorAll(".tabbrowser-tab")) {
        setAnchor(t, value);
      }
      return;
    }
    try {
      if (value) {
        SessionStore.setCustomTabValue(tab, ANCHOR, value);
      } else {
        SessionStore.deleteCustomTabValue(tab, ANCHOR);
      }
    } catch (e) {}
  };
  const topFolder = el => {
    let f = folderOf(el);
    while (f?.parentElement?.closest?.("zen-folder")) {
      f = f.parentElement.closest("zen-folder");
    }
    return f;
  };
  const setOrder = (el, value) => {
    if (el.style.getPropertyValue("--ba-order") != String(value)) {
      el.style.setProperty("--ba-order", String(value));
    }
  };
  const rowOrder = () => {
    for (const ws of document.querySelectorAll("zen-workspace")) {
      const pinned = ws.querySelector(".zen-workspace-pinned-tabs-section");
      const normal = ws.querySelector(".zen-workspace-normal-tabs-section");
      const folders = pinned ? [...pinned.querySelectorAll(":scope > zen-folder")] : [];
      const place = new Map(folders.map((f, i) => [f.id, i + 1]));
      folders.forEach((f, i) => {
        for (const el of f.querySelectorAll(".tab-group-label-container, .tabbrowser-tab, tab-group[split-view-group]")) {
          setOrder(el, 2 * (i + 1));
        }
      });
      for (const tab of pinned?.querySelectorAll(":scope > .tabbrowser-tab") ?? []) {
        setOrder(tab, 0);
      }
      const plainOrder = tab => {
        const a = anchorOf(tab);
        return a == "^" ? 1 : place.has(a) ? 2 * place.get(a) + 1 : 2 * folders.length + 1;
      };
      for (const tab of normal?.querySelectorAll(":scope > .tabbrowser-tab") ?? []) {
        setOrder(tab, plainOrder(tab));
      }
      // A split view sits where its first tab was (7.19 recording: it had
      // no place, so it jumped to the start of the row, before the groups).
      for (const split of normal?.querySelectorAll(":scope > tab-group[split-view-group]") ?? []) {
        const first = split.querySelector(".tabbrowser-tab");
        const value = first ? plainOrder(first) : 2 * folders.length + 1;
        setOrder(split, value);
        for (const tab of split.querySelectorAll(".tabbrowser-tab")) {
          setOrder(tab, value);
        }
      }
      // A little room where groups and plain tabs meet (27 Nov: the tab
      // after the last group sat against it, and the curved foot of the
      // tab you are on touched the group). It goes on the first plain tab
      // after a group and on a group that comes after plain tabs.
      const plain = [...(normal?.querySelectorAll(":scope > .tabbrowser-tab, :scope > tab-group[split-view-group]") ?? [])].filter(
        el => !el.hidden && !el.hasAttribute("zen-empty-tab") && !el.closing
      );
      const firstOf = new Map();
      for (const el of plain) {
        const o = Number(el.style.getPropertyValue("--ba-order"));
        if (!firstOf.has(o)) {
          firstOf.set(o, el);
        }
      }
      for (const el of ws.querySelectorAll("[ba-after-group], [ba-after-plain]")) {
        const o = Number(el.style.getPropertyValue("--ba-order"));
        if (el.hasAttribute("ba-after-group") && !(o >= 3 && o % 2 && firstOf.get(o) == el)) {
          el.removeAttribute("ba-after-group");
        }
        if (el.hasAttribute("ba-after-plain") && !firstOf.has(o - 1)) {
          el.removeAttribute("ba-after-plain");
        }
      }
      for (const [o, el] of firstOf) {
        if (o >= 3 && o % 2) {
          el.setAttribute("ba-after-group", "");
        }
      }
      folders.forEach((f, i) => {
        const label = f.querySelector(":scope > .tab-group-label-container");
        label?.toggleAttribute("ba-after-plain", firstOf.has(2 * (i + 1) - 1));
      });
    }
  };
  let orderQueued = false;
  const queueOrder = () => {
    if (!orderQueued) {
      orderQueued = true;
      queueMicrotask(() => {
        orderQueued = false;
        rowOrder();
      });
    }
  };
  this._coreRowOrder = rowOrder;
  // Puts a tab on the row as a plain tab where x is (a pinned tab
  // dragged out of the arrow's list, for one).
  this._corePlaceAt = (tab, x) => {
    const before = new Map(stripItems().map(el => [el, el.getBoundingClientRect()]));
    const items = [...before].filter(([el]) => el != tab).sort((a, b) => a[1].left - b[1].left);
    const left = items.filter(([, r]) => (r.left + r.right) / 2 < x).map(([el]) => el);
    const right = items.filter(([, r]) => (r.left + r.right) / 2 >= x).map(([el]) => el);
    const plain = el => el?.localName == "tab" && !el.pinned && !folderOf(el) && el != tab;
    if (folderOf(tab)) {
      gBrowser.ungroupTab(tab);
    }
    if (tab.pinned) {
      gBrowser.unpinTab(tab);
    }
    const after = [...left].reverse().find(plain);
    const next = right.find(plain);
    if (after) {
      gBrowser.moveTabAfter(tab, after);
    } else if (next) {
      gBrowser.moveTabBefore(tab, next);
    }
    const back = [...left].reverse().find(el => folderOf(el) || plain(el));
    setAnchor(tab, !back ? "^" : folderOf(back) ? topFolder(back).id : anchorOf(back));
    rowOrder();
    before.set(tab, Object.assign(tab.getBoundingClientRect().toJSON(), { width: 0 }));
    this._coreMorph?.(before);
  };
  // The last tab out of a group: the empty group goes, as in every browser.
  // Its label folds away first (the earlier design), then it is removed.
  const dropIfEmpty = group => {
    const remaining = group.isConnected ? group.allItemsRecursive.filter(t => t.localName == "tab" && !t.hasAttribute("zen-empty-tab")) : [];
    if (group.isConnected && !remaining.length) {
      setTimeout(() => group.isConnected && this._coreGroupOut(group, () => group.isConnected && group.delete(), { tabs: false }), 0);
    }
  };
  // Brings a tab to where another one is: into its group, or out on the row
  // beside it (a merge's tabs are always in one place).
  this._coreBringTo = (tab, other) => {
    const from = folderOf(tab);
    const to = folderOf(other);
    if (from == to || tab.group?.hasAttribute("split-view-group") || tab.closest("zen-workspace") != other.closest("zen-workspace")) {
      return;
    }
    if (to) {
      to.addTabs([tab]);
    } else {
      gBrowser.ungroupTab(tab);
      gBrowser.unpinTab(tab);
      gBrowser.moveTabAfter(tab, other);
      setAnchor(tab, anchorOf(other));
    }
    if (from && onTop()) {
      dropIfEmpty(from);
    }
  };
  // A row that only overflows by its own few pixels never scrolls (it
  // scrolled by 6px and cut the first group under the left edge). Scroll
  // events stay inside the row's shadow tree: each space's box is watched.
  const guard = event => {
    const strip = event.currentTarget;
    if (onTop() && strip.scrollLeft > 0 && strip.scrollWidth - strip.clientWidth <= 12) {
      strip.scrollLeft = 0;
    }
  };
  const watchStrips = () => {
    for (const ws of document.querySelectorAll("zen-workspace")) {
      const strip = ws.querySelector(".workspace-arrowscrollbox")?.scrollbox;
      if (strip && !strip._coreGuard) {
        strip._coreGuard = true;
        strip.addEventListener("scroll", guard);
      }
    }
  };
  watchStrips();
  window.addEventListener("ZenWorkspacesUIUpdate", watchStrips);
  window.addEventListener("ZenWorkspaceAttached", watchStrips);
  setTimeout(watchStrips, 2000);
  this._coreRowAnchor = { get: anchorOf, set: setAnchor };
  // A tab opened next to another takes its place on the row (a link opened
  // from a tab between groups opens there too); one opened at the end goes
  // to the end.
  tabsEl.addEventListener("TabOpen", event => {
    const tab = event.target;
    const prev = tab.previousElementSibling;
    if (!tab.pinned && !folderOf(tab) && prev?.localName == "tab" && !prev.pinned && !folderOf(prev)) {
      const a = anchorOf(prev);
      if (a) {
        setAnchor(tab, a);
      }
    }
    queueOrder();
  });
  for (const type of ["TabMove", "TabClose", "TabGrouped", "TabUngrouped", "TabPinned", "TabUnpinned", "TabGroupCreate", "TabGroupRemoved", "TabGroupMoved"]) {
    window.addEventListener(type, queueOrder);
  }
  window.addEventListener("ZenWorkspacesUIUpdate", queueOrder);
  queueOrder();
  window.addEventListener("load", queueOrder, { once: true });
  setTimeout(rowOrder, 3000);
  // Tabs that move with this drag: ones in a group, and plain tabs (pinned
  // tiles keep their own place, as in every browser).
  const draggable = tab =>
    tab?.localName == "tab" &&
    !tab.hasAttribute("zen-essential") &&
    !tab.hasAttribute("zen-empty-tab") &&
    !tab.hasAttribute("ba-stack-head") &&
    (!tab.pinned || !!folderOf(tab));
  let drag = null;
  // The browser's own drag of tabs is not used on the row: while a press on
  // a tab is ours, no other drag may start (two drags at once left the tab
  // stuck to the mouse).
  const stopNativeDrag = event => {
    if (!onTop()) {
      return;
    }
    const target = event.composedTarget ?? event.originalTarget ?? event.target;
    const tab = target?.closest?.("tab.tabbrowser-tab") ?? target?.parentElement?.closest?.("tab.tabbrowser-tab");
    const label = target?.closest?.("zen-folder > .tab-group-label-container");
    if (drag || groupDrag || draggable(tab) || label) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  let groupDrag = null;
  window.addEventListener("dragstart", stopNativeDrag, true);
  const span = (rects, f) => {
    const r = rects[f];
    const next = rects[f + 1];
    const gap = next ? next.left - r.right : 0;
    return r.right - r.left + Math.max(0, gap);
  };
  const begin = () => {
    const items = stripItems();
    const unit = items.indexOf(drag.tab);
    if (unit < 0) {
      return false;
    }
    drag.items = items;
    drag.rects = items.map(el => face(el).getBoundingClientRect());
    drag.unit = unit;
    drag.to = unit;
    // Not before the pinned tiles that come first on the row.
    let min = 0;
    while (min < items.length && items[min].localName == "tab" && items[min].pinned && !folderOf(items[min])) {
      min++;
    }
    drag.min = min;
    // The free room past each end, up to where the row cuts tabs off.
    const strip = document.getElementById("tabbrowser-arrowscrollbox")?.getBoundingClientRect();
    drag.room = {
      left: strip ? Math.max(0, drag.rects[min].left - strip.left - 6) : 40,
      right: strip ? Math.max(0, strip.right - drag.rects.at(-1).right - 6) : 40,
    };
    drag.started = true;
    tabsEl.setAttribute("ba-row-drag", "true");
    drag.tab.setAttribute("ba-row-dragging", "true");
    face(drag.tab).setAttribute("ba-row-dragging", "true");
    this._coreCardHide?.();
    return true;
  };
  const move = x => {
    const { items, rects, unit: f } = drag;
    const delta = x - drag.x;
    const lo = rects[drag.min].left - rects[f].left;
    const hi = rects.at(-1).right - rects[f].right;
    const offset = Math.max(lo, Math.min(hi, delta));
    // 10.42 and 12.50 messages: past either end the tab keeps following
    // the mouse, one to one, over the free room of the row; only near the
    // row's edge it slows and stops (it never goes out of sight). On
    // release it springs back to its place.
    const room = drag.room;
    const pull = (over, max) => {
      if (max <= 0) {
        return 0;
      }
      const knee = max * 0.75;
      return over <= knee ? over : knee + (max - knee) * (1 - Math.exp(-(over - knee) / (max - knee)));
    };
    const drawn =
      delta > hi ? hi + pull(delta - hi, room.right) : delta < lo ? lo - pull(lo - delta, room.left) : offset;
    drag.over = drawn != offset;
    face(drag.tab).style.transform = `translateX(${drawn}px)`;
    // Past the middle of another item, they swap (the leading edge decides).
    const lead = offset > 0 ? rects[f].right + offset : rects[f].left + offset;
    let to = f;
    rects.forEach((r, i) => {
      const c = (r.left + r.right) / 2;
      if (i < f && offset < 0 && lead < c) {
        to = Math.min(to, i);
      }
      if (i > f && offset > 0 && lead > c) {
        to = Math.max(to, i);
      }
    });
    drag.to = Math.max(drag.min, to);
    const w = span(rects, f);
    items.forEach((el, i) => {
      if (i == f) {
        return;
      }
      let shift = 0;
      if (f < drag.to && i > f && i <= drag.to) {
        shift = -w;
      } else if (f > drag.to && i >= drag.to && i < f) {
        shift = w;
      }
      face(el).style.transform = shift ? `translateX(${shift}px)` : "";
    });
  };
  // Glide everything from where it was drawn to where it now is.
  const settle = before => {
    for (const [el, left] of before) {
      el.style.transform = "";
      if (reduced() || !el.isConnected) {
        continue;
      }
      const dx = left - el.getBoundingClientRect().left;
      if (Math.abs(dx) > 1) {
        el.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], {
          duration: 220,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        });
      }
    }
  };
  const end = cancelled => {
    const d = drag;
    drag = null;
    try {
      d.grip.releasePointerCapture?.(d.pointerId);
    } catch (e) {}
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    d.grip.removeEventListener("lostpointercapture", onLost);
    window.removeEventListener("keydown", onKey, true);
    if (!d.started) {
      return;
    }
    const before = new Map(d.items.map(el => [face(el), face(el).getBoundingClientRect()]));
    // Let go past an end of the row: the tab springs back with a soft
    // bounce (10.42 recording) instead of the usual glide.
    const sprung = !cancelled && d.over ? face(d.tab) : null;
    const sprungRect = sprung && before.get(sprung);
    if (sprung) {
      before.delete(sprung);
    }
    d.tab.removeAttribute("ba-row-dragging");
    face(d.tab).removeAttribute("ba-row-dragging");
    tabsEl.removeAttribute("ba-row-drag");
    for (const el of d.items) {
      face(el).style.transform = "";
    }
    const arrow = document.getElementById("core-pinned-arrow");
    arrow.removeAttribute("ba-drop-into");
    const overArrow = r => r.width && d.lastX >= r.left && d.lastX <= r.right && d.lastY >= r.top - 6 && d.lastY <= r.bottom + 6;
    if (!cancelled && d.tab.localName == "tab" && overArrow(arrow.getBoundingClientRect())) {
      // Dropped on the arrow: the tab is pinned there.
      try {
        if (folderOf(d.tab)) {
          gBrowser.ungroupTab(d.tab);
        }
        gBrowser.pinTab(d.tab);
      } catch (e) {
        console.error("pinning a tab", e);
      }
      if (sprung) {
        before.set(sprung, sprungRect);
      }
      this._coreMorph?.(before);
      return;
    }
    if (!cancelled && d.to != d.unit) {
      // The row as it will be; the neighbours decide the group (as in
      // The earlier design and Chrome): right after a group's label, or between two
      // of its tabs, the tab joins that group.
      const final = d.items.filter((_, i) => i != d.unit);
      final.splice(d.to, 0, d.tab);
      const at = d.to;
      const prev = final[at - 1];
      const next = final[at + 1];
      let folder = null;
      // What the tab goes right after inside the group (null: first).
      let placeAfter = null;
      const movingSplit = d.tab.localName == "tab-group";
      // A group and the groups it is in, innermost first.
      const chain = el => {
        const out = [];
        let f = folderOf(el);
        while (f) {
          out.push(f);
          f = f.parentElement?.closest?.("zen-folder") ?? null;
        }
        return out;
      };
      if (movingSplit) {
        // A split view stays among the plain tabs (it does not join a group).
      } else if (prev?.localName != "tab" && folderOf(prev) && !folderOf(prev).collapsed) {
        // Right after a group's name: first in that group (not in the
        // sub-group that comes first in it, 8.25 recording).
        folder = folderOf(prev);
      } else if (prev?.localName == "tab" && folderOf(prev) && (folderOf(next) == folderOf(prev) || folderOf(d.tab) == folderOf(prev))) {
        folder = folderOf(prev);
        placeAfter = prev;
      } else if (prev && next) {
        // Between two sub-groups (or a sub-group and a tab) of the same
        // group: into that group, after the sub-group it follows.
        const outer = chain(next);
        const common = chain(prev).find(f => outer.includes(f) && !f.collapsed);
        if (common) {
          folder = common;
          placeAfter = prev;
          while (placeAfter && placeAfter.parentElement != common.groupContainer) {
            placeAfter = placeAfter.parentElement?.closest?.("zen-folder, tab") ?? null;
          }
        }
      }
      try {
        const tab = d.tab;
        if (folder) {
          if (folderOf(tab) != folder) {
            folder.addTabs([tab]);
          }
          if (placeAfter && placeAfter != tab) {
            gBrowser.moveTabAfter(tab, placeAfter);
          } else {
            // First in the group itself: before its first tab or sub-group
            // (its first tab can be inside a sub-group).
            const first = [...(folder.groupContainer?.children ?? [])].find(
              c => c != tab && (c.localName == "zen-folder" || (c.localName == "tab" && !c.hasAttribute("zen-empty-tab")))
            );
            if (first) {
              gBrowser.moveTabBefore(tab, first);
            }
          }
        } else {
          const left = movingSplit ? null : folderOf(tab);
          if (left) {
            gBrowser.ungroupTab(tab);
            dropIfEmpty(left);
          }
          if (tab.pinned && !movingSplit) {
            gBrowser.unpinTab(tab);
          }
          // Among the plain tabs (a split view counts as one): after the
          // plain one before it, else before the plain one after it.
          const plain = el =>
            el != tab && ((el?.localName == "tab" && !el.pinned && !folderOf(el)) || el?.localName == "tab-group");
          const after = [...final.slice(0, at)].reverse().find(plain);
          const beforeTab = final.slice(at + 1).find(plain);
          // Its place among the groups: after the group just before it
          // (or with the plain tab just before it), or before them all.
          const back = [...final.slice(0, at)].reverse().find(el => el != tab && (folderOf(el) || plain(el)));
          const anchor = !back ? "^" : folderOf(back) ? topFolder(back).id : anchorOf(back);
          setAnchor(tab, anchor);
          // A split view is moved by one of its tabs (the browser moves
          // the whole split); a split as the neighbour is fine as it is.
          const mover = movingSplit ? tab.querySelector(".tabbrowser-tab") : tab;
          if (after) {
            gBrowser.moveTabAfter(mover, after);
          } else if (beforeTab) {
            gBrowser.moveTabBefore(mover, beforeTab);
          }
        }
      } catch (e) {
        console.error("moving a tab on the row", e);
      }
      rowOrder();
    }
    if (sprung?.isConnected && !reduced()) {
      const dx = sprungRect.left - sprung.getBoundingClientRect().left;
      if (Math.abs(dx) > 1) {
        // It travels all the way back, passes its place a little and
        // swings in (stronger than before: 11.29 recording, 12.50 message).
        const back = -Math.sign(dx) * Math.min(20, 10 + Math.abs(dx) * 0.05);
        sprung.animate(
          [
            { transform: `translateX(${dx}px)`, easing: "cubic-bezier(0.3, 0.75, 0.4, 1)" },
            { transform: `translateX(${back}px)`, offset: 0.42, easing: "cubic-bezier(0.45, 0, 0.55, 1)" },
            { transform: `translateX(${-back * 0.35}px)`, offset: 0.66, easing: "cubic-bezier(0.45, 0, 0.55, 1)" },
            { transform: `translateX(${back * 0.1}px)`, offset: 0.84, easing: "cubic-bezier(0.45, 0, 0.55, 1)" },
            { transform: "none" },
          ],
          { duration: 560 + Math.min(260, Math.abs(dx) * 0.7) }
        );
      }
    }
    // Everything glides to where it lands and grows or shrinks to its new
    // width in the same motion (widths jumped when a tab joined a group).
    if (this._coreMorph) {
      // A frame later: joining a group lays the row out once more; the
      // move starts from where things were drawn, before that frame paints.
      this._coreMorph(before);
    } else {
      requestAnimationFrame(() => settle(new Map([...before].map(([el, r]) => [el, r.left]))));
    }
  };
  const onMove = event => {
    if (!drag || event.pointerId != drag.pointerId) {
      return;
    }
    // The button is up (released over the page): the drag ends here.
    if (!(event.buttons & 1)) {
      end(false);
      return;
    }
    if (!drag.started) {
      if (Math.abs(event.clientX - drag.x) < 5 || !begin()) {
        return;
      }
    }
    event.preventDefault();
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    move(event.clientX);
    // Over the arrow: it lights up (letting go there pins the tab). From the
    // last drawn frame: measuring it fresh made the browser lay the row out
    // again on every mouse move of a drag (lag).
    const arrow = document.getElementById("core-pinned-arrow");
    const r = window.windowUtils.getBoundsWithoutFlushing(arrow);
    arrow.toggleAttribute(
      "ba-drop-into",
      r.width > 0 && event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top - 6 && event.clientY <= r.bottom + 6
    );
  };
  const onUp = event => {
    if (!drag || event.pointerId != drag.pointerId) {
      return;
    }
    const started = drag.started;
    end(false);
    if (started) {
      // The release ends the drag; it is not a click.
      const swallow = e => {
        e.stopPropagation();
        e.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    }
  };
  const onCancel = () => drag && end(true);
  // Capture lost without a release we saw (the window lost the mouse): the
  // drag ends where it is, never left hanging on the cursor.
  const onLost = () => drag && setTimeout(() => drag && end(false), 0);
  const onKey = event => {
    if (event.key == "Escape" && drag) {
      event.preventDefault();
      end(true);
    }
  };
  tabsEl.addEventListener(
    "pointerdown",
    event => {
      if (!onTop() || event.button != 0 || event.metaKey || event.shiftKey || event.ctrlKey || drag) {
        return;
      }
      const tab = event.target.closest?.("tab.tabbrowser-tab");
      // Buttons on the tab keep their click (8.50 recording: the speaker
      // never muted, its click went to the tab once the drag held the
      // pointer).
      if (!draggable(tab) || event.target.closest(".tab-close-button, .tab-reset-button, .tab-audio-button, .tab-icon-overlay, .tab-reset-pin-button")) {
        return;
      }
      // A tab of a split view picks up the whole split.
      drag = { tab: splitOf(tab) || tab, grip: tab, x: event.clientX, pointerId: event.pointerId, started: false };
      // The tab holds the pointer until it is released, wherever that is
      // (it was lost over the page, and the tab stayed stuck to the mouse).
      try {
        tab.setPointerCapture(event.pointerId);
      } catch (e) {}
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onCancel, true);
      tab.addEventListener("lostpointercapture", onLost);
      window.addEventListener("keydown", onKey, true);
    },
    true
  );

  // Dragging a group by its name: the group (name and tabs) moves as one
  // block under the pointer and everything else slides out of its way, as
  // a tab does (it used the browser's own drag: a blue box followed the
  // pointer and the row jumped).
  const units = () => {
    const list = [];
    for (const el of stripItems()) {
      const f = topFolder(el);
      const last = list.at(-1);
      if (f && last?.folder == f) {
        last.els.push(el);
      } else {
        list.push({ folder: f, els: [el], pinnedTile: !f && el.localName == "tab" && el.pinned });
      }
    }
    for (const u of list) {
      const rects = u.els.map(e => e.getBoundingClientRect());
      u.left = Math.min(...rects.map(r => r.left));
      u.right = Math.max(...rects.map(r => r.right));
    }
    return list;
  };
  // Dropping a group on an open group puts it inside, as a group in that
  // group (7.15 recording): over an open group's tabs the group lights up
  // and nothing slides aside; anywhere else the groups are reordered.
  const nestTarget = x => {
    const g = groupDrag;
    // A sub-group dragged inside the group it comes from stays where it is.
    const target = g.list.find(
      (o, i) => i != g.u && !(g.sub && i == g.parentIdx) && o.folder && !o.folder.collapsed && x > o.left + 14 && x < o.right - 14
    )?.folder;
    if (!target) {
      return null;
    }
    const last = target.groupContainer?.lastElementChild;
    return gZenFolders.canDropElement(g.folder, last) ? target : null;
  };
  const setNestTarget = target => {
    const g = groupDrag;
    if (g.nestInto == target) {
      return;
    }
    g.nestInto?.removeAttribute("ba-nest-target");
    g.nestInto = target;
    target?.setAttribute("ba-nest-target", "");
  };
  const gMove = x => {
    const g = groupDrag;
    const { list, u } = g;
    const me = list[u];
    const delta = x - g.x;
    const offset = Math.max(list[g.min].left - me.left, Math.min(list.at(-1).right - me.right, delta));
    for (const el of me.els) {
      el.style.transform = `translateX(${offset}px)`;
    }
    const into = nestTarget(x);
    setNestTarget(into);
    // A sub-group comes out of its group once the pointer leaves that group
    // (9.06 recording); inside it, nothing moves aside.
    g.out = g.sub && !into && (x < g.home.left || x > g.home.right);
    if (into || (g.sub && !g.out)) {
      g.to = u;
      list.forEach((o, i) => {
        if (i != u) {
          for (const el of o.els) {
            el.style.transform = "";
          }
        }
      });
      return;
    }
    const lead = offset > 0 ? me.right + offset : me.left + offset;
    let to = u;
    list.forEach((o, i) => {
      const c = (o.left + o.right) / 2;
      if (i < u && offset < 0 && lead < c) {
        to = Math.min(to, i);
      }
      if (i > u && offset > 0 && lead > c) {
        to = Math.max(to, i);
      }
    });
    g.to = Math.max(g.min, to);
    const next = list[u + 1];
    const span = me.right - me.left + (next ? Math.max(0, next.left - me.right) : 0);
    list.forEach((o, i) => {
      if (i == u) {
        return;
      }
      let shift = 0;
      if (u < g.to && i > u && i <= g.to) {
        shift = -span;
      } else if (u > g.to && i >= g.to && i < u) {
        shift = span;
      }
      for (const el of o.els) {
        el.style.transform = shift ? `translateX(${shift}px)` : "";
      }
    });
  };
  const gEnd = cancelled => {
    const g = groupDrag;
    groupDrag = null;
    window.removeEventListener("pointermove", gOnMove, true);
    window.removeEventListener("pointerup", gOnUp, true);
    window.removeEventListener("keydown", gOnKey, true);
    try {
      g.label.releasePointerCapture?.(g.pointerId);
    } catch (e) {}
    if (!g.started) {
      return;
    }
    const all = g.list.flatMap(o => o.els);
    const before = new Map(all.map(el => [el, el.getBoundingClientRect()]));
    tabsEl.removeAttribute("ba-row-drag");
    for (const el of all) {
      el.style.transform = "";
      el.removeAttribute("ba-group-dragging");
    }
    const into = g.nestInto;
    into?.removeAttribute("ba-nest-target");
    if (!cancelled && into?.isConnected) {
      try {
        // At the end of the open group, after what it already holds.
        const items = [...into.groupContainer.children].filter(el => el.localName == "tab" || el.isZenFolder);
        const last = items.at(-1);
        if (!last) {
          throw new Error("no place in the group");
        }
        if (last.hasAttribute?.("zen-empty-tab")) {
          gBrowser.moveTabBefore(g.folder, last);
        } else {
          gBrowser.moveTabAfter(g.folder, last);
        }
        rowOrder();
        this._coreDrawLines?.(600);
      } catch (e) {
        console.error("putting a group in a group", e);
      }
      this._coreMorph?.(before);
      return;
    }
    if (!cancelled && (g.sub ? g.out : g.to != g.u)) {
      try {
        const final = g.list.filter((_, i) => i != g.u);
        final.splice(g.to, 0, g.list[g.u]);
        const me = g.list[g.u].folder;
        // Its place among the other groups.
        const prevGroup = final.slice(0, g.to).reverse().find(o => o.folder)?.folder;
        const nextGroup = final.slice(g.to + 1).find(o => o.folder)?.folder;
        if (nextGroup) {
          gBrowser.moveTabBefore(me, nextGroup);
        } else if (prevGroup) {
          gBrowser.moveTabAfter(me, prevGroup);
        }
        // Plain tabs keep the places they are shown in: each follows the
        // group just before it in the new order.
        let lastGroup = null;
        for (const o of final) {
          if (o.folder) {
            lastGroup = o.folder;
          } else if (!o.pinnedTile) {
            for (const el of o.els) {
              if (el.localName == "tab" && !el.pinned) {
                setAnchor(el, lastGroup ? lastGroup.id : "^");
              }
            }
          }
        }
        rowOrder();
        if (g.sub) {
          this._coreDrawLines?.(600);
        }
      } catch (e) {
        console.error("moving a group on the row", e);
      }
    }
    this._coreMorph?.(before);
  };
  const gOnMove = event => {
    const g = groupDrag;
    if (!g || event.pointerId != g.pointerId) {
      return;
    }
    if (!(event.buttons & 1)) {
      gEnd(false);
      return;
    }
    if (!g.started) {
      if (Math.abs(event.clientX - g.x) < 5) {
        return;
      }
      g.list = units();
      if (g.sub) {
        // A sub-group moves alone: its name and what it holds leave the
        // block of the group it sits in (9.06 recording: drag it out).
        const pi = g.list.findIndex(o => o.folder == g.top);
        const parent = g.list[pi];
        const mine = parent?.els.filter(el => g.folder.contains(el)) ?? [];
        if (!mine.length || mine.length == parent.els.length) {
          return;
        }
        g.home = { left: parent.left, right: parent.right };
        parent.els = parent.els.filter(el => !mine.includes(el));
        const unit = { folder: g.folder, els: mine, pinnedTile: false };
        for (const o of [parent, unit]) {
          const rects = o.els.map(e => e.getBoundingClientRect());
          o.left = Math.min(...rects.map(r => r.left));
          o.right = Math.max(...rects.map(r => r.right));
        }
        g.list.splice(pi + 1, 0, unit);
        g.parentIdx = pi;
        g.u = pi + 1;
      } else {
        g.u = g.list.findIndex(o => o.folder == g.folder);
      }
      if (g.u < 0) {
        return;
      }
      let min = 0;
      while (min < g.list.length && g.list[min].pinnedTile) {
        min++;
      }
      g.min = min;
      g.to = g.u;
      g.started = true;
      tabsEl.setAttribute("ba-row-drag", "true");
      for (const el of g.list[g.u].els) {
        el.setAttribute("ba-group-dragging", "true");
      }
      this._coreCardHide?.();
    }
    event.preventDefault();
    gMove(event.clientX);
  };
  const gOnUp = event => {
    const g = groupDrag;
    if (!g || event.pointerId != g.pointerId) {
      return;
    }
    const started = g.started;
    gEnd(false);
    if (started) {
      const swallow = e => {
        e.stopPropagation();
        e.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    }
  };
  const gOnKey = event => {
    if (event.key == "Escape" && groupDrag) {
      event.preventDefault();
      gEnd(true);
    }
  };
  tabsEl.addEventListener(
    "pointerdown",
    event => {
      if (!onTop() || event.button != 0 || drag || groupDrag || event.metaKey || event.shiftKey || event.ctrlKey) {
        return;
      }
      const label = event.target.closest?.("zen-folder > .tab-group-label-container");
      const top = label && topFolder(label);
      if (!top) {
        return;
      }
      // A sub-group's name drags that sub-group (it dragged its whole top
      // group): out of its group, into another one, or back.
      const folder = label.parentElement?.isZenFolder ? label.parentElement : top;
      groupDrag = { label, folder, top, sub: folder != top, x: event.clientX, pointerId: event.pointerId, started: false };
      try {
        label.setPointerCapture(event.pointerId);
      } catch (e) {}
      window.addEventListener("pointermove", gOnMove, true);
      window.addEventListener("pointerup", gOnUp, true);
      window.addEventListener("keydown", gOnKey, true);
    },
    true
  );

  // Going to a tab inside a closed group opens the group (as in Brave),
  // and every group it sits in (1.47 recording: groups inside groups).
  tabsEl.addEventListener("TabSelect", event => {
    if (!onTop()) {
      return;
    }
    for (let folder = event.target.group; folder?.isZenFolder; folder = folder.parentElement?.closest("zen-folder")) {
      if (folder.collapsed) {
        folder.collapsed = false;
      }
    }
  });
  // The x of a tab in a group closes it, loaded or asleep, as in Brave
  // (owner, 27 Dec); the last one asks first (coreCloseInGroup).
  for (const type of ["mousedown", "mouseup", "click"]) {
    tabsEl.addEventListener(
      type,
      event => {
        if (!onTop() || event.button != 0) {
          return;
        }
        const button = event.target.closest?.(".tab-close-button");
        const tab = button?.closest("tab.tabbrowser-tab");
        // A merged tab closes all its tabs (initCoreSiteStacks).
        if (!tab?.closest("zen-folder") || tab.hasAttribute("ba-merge-head")) {
          return;
        }
        event.stopImmediatePropagation();
        if (type == "click") {
          event.preventDefault();
          this.coreCloseInGroup([tab]);
        }
      },
      true
    );
  }
  // Middle-click on a tab in a group: the same.
  tabsEl.addEventListener(
    "auxclick",
    event => {
      const tab = event.target.closest?.("tab.tabbrowser-tab");
      if (event.button == 1 && tab && this.coreCloseInGroup([tab])) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true
  );
  // Closing a group you are in: like Brave, you move to the nearest tab
  // outside it first, so the group closes completely (no gap).
  tabsEl.addEventListener(
    "click",
    event => {
      if (!onTop() || event.button != 0) {
        return;
      }
      const label = event.target.closest?.("zen-folder > .tab-group-label-container");
      const folder = label?.parentElement;
      if (!folder?.isZenFolder || folder.collapsed) {
        return;
      }
      const selected = gBrowser.selectedTab;
      if (selected?.group != folder && !folder.tabs.includes(selected)) {
        return;
      }
      const items = stripItems().filter(el => el.localName == "tab");
      const at = items.indexOf(selected);
      const outside = el => folderOf(el) != folder;
      const target = items.slice(at + 1).find(outside) ?? [...items.slice(0, at)].reverse().find(outside);
      if (target) {
        gBrowser.selectedTab = target;
      } else {
        gBrowser.selectedTab = gBrowser.addTrustedTab(BROWSER_NEW_TAB_URL, { inBackground: false });
      }
    },
    true
  );
}
