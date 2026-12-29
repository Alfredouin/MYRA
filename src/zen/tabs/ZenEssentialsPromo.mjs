/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const TAG_NAME = "zen-essentials-promo";

// Even though its costly, we need to update the pinned height
// whenever the promo is added or removed, to avoid any flickering.
function updatePinnedHeight() {
  gZenWorkspaces.updateTabsContainers();
}

class nsZenEssentialsPromo extends MozXULElement {
  #hasConnected = false;

  static markup = `
    <image src="${gZenEmojiPicker.getSVGURL("heart.svg")}" />
    <label data-l10n-id="zen-essentials-promo-label" class="zen-essentials-promo-title"></label>
    <label data-l10n-id="zen-essentials-promo-sublabel" class="zen-essentials-promo-sublabel"></label>
  `;

  connectedCallback() {
    if (this.delayConnectedCallback() || this.#hasConnected) {
      return;
    }

    this.appendChild(this.constructor.fragment);
    this.classList.add("zen-drop-target");
    this.#hasConnected = true;
  }

  /**
   * @param {boolean} force - the browser keeps the box visible while the
   *   Essentials are empty (Arc style), so a plain remove() after a drag
   *   only clears the drag highlight. Pass true to really remove it.
   */
  remove(force = false) {
    const section = this.parentElement;
    if (
      !force &&
      section &&
      Services.prefs.getBoolPref(ALWAYS_SHOW_PREF, true) &&
      ![...section.children].some(child => child !== this)
    ) {
      this.removeAttribute("dragover");
      return;
    }
    if (section) {
      delete section.essentialsPromo;
    }
    super.remove();
    updatePinnedHeight();
  }
}

const ALWAYS_SHOW_PREF = "core.essentials.always-show-promo";

/**
 * the "Add to Essentials" box is always shown above the space
 * name while the space has no Essentials, not only while dragging a tab.
 * It disappears as soon as a tab is added and comes back when the last one
 * is removed.
 */
export function keepZenEssentialsPromoVisible() {
  const update = () => {
    const alwaysShow = Services.prefs.getBoolPref(ALWAYS_SHOW_PREF, true);
    for (const section of document.querySelectorAll(".zen-essentials-container")) {
      const promo = section.essentialsPromo;
      const others = [...section.children].filter(
        child => child.localName != TAG_NAME
      );
      if (promo && (others.length || !alwaysShow)) {
        promo.remove(true);
      }
    }
    if (alwaysShow) {
      createZenEssentialsPromo();
    }
  };
  let pending = false;
  const scheduleUpdate = () => {
    if (pending) {
      return;
    }
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      update();
    });
  };
  new MutationObserver(mutations => {
    if (
      mutations.some(m =>
        m.target.classList?.contains("zen-essentials-container")
      )
    ) {
      scheduleUpdate();
    }
  }).observe(gNavToolbox, { childList: true, subtree: true });
  window.addEventListener("ZenWorkspacesUIUpdate", scheduleUpdate);
  window.addEventListener("ZenWorkspaceDataChanged", scheduleUpdate);
  gBrowser.tabContainer.addEventListener("TabSelect", scheduleUpdate);
  Services.prefs.addObserver(ALWAYS_SHOW_PREF, scheduleUpdate);
  scheduleUpdate();
}

/**
 * Create and append the Zen Essentials promo element to the given container.
 *
 * @param {number|undefined} container - The container to append the promo to.
 *  If undefined, appends to the current workspace's tab strip.
 * @returns {"created"|"shown"|false} - "created" if the promo was created and appended,
 *  "exists" if the promo already exists, or false if the section is not empty.
 */
export function createZenEssentialsPromo(container = undefined) {
  if (container === undefined) {
    container = gZenWorkspaces.getCurrentSpaceContainerId();
  }
  const section = gZenWorkspaces.getEssentialsSection(container);
  if (!section || section.essentialsPromo) {
    return "shown";
  }
  if (section.children.length) {
    return false;
  }
  const element = document.createXULElement(TAG_NAME);
  section.appendChild(element);
  section.essentialsPromo = element;
  // Trigger re-calculation of pinned height to avoid any flickering
  void section.offsetHeight;
  updatePinnedHeight();
  return "created";
}

customElements.define(TAG_NAME, nsZenEssentialsPromo);
