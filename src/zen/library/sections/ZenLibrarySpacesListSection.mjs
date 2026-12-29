/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { html, nothing, repeat } from "chrome://global/content/vendor/lit.all.mjs";
import { MozLitElement } from "chrome://global/content/lit-utils.mjs";

/**
 * The Library's Spaces page with tabs on top (9.04 recording, design B):
 * one row per space with its picture, its name, a short description you
 * write, how many tabs it has, and Switch. A click on the picture picks a
 * new one (kept sharp, see gZenUIManager.coreSpacePhotos); a click on the
 * description edits it. With tabs on the side the Library keeps its
 * columns of tabs (ZenLibrarySpacesSection).
 */
export class ZenLibrarySpacesListSection extends MozLitElement {
  static id = "spaces";
  static label = "library-spaces-section-title";

  static render(library) {
    return html`
      <zen-library-spaces-list-section
        class="zen-library-section"
        data-section="spaces"
        .library=${library}
      ></zen-library-spaces-list-section>
    `;
  }

  static properties = {
    editing: { state: true },
  };

  #onChange = () => this.requestUpdate();
  #prefs = ["core.top.space-photos", "core.top.space-notes", "zen.workspaces.active"];

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("ZenWorkspaceDataChanged", this.#onChange);
    window.addEventListener("ZenWorkspacesUIUpdate", this.#onChange);
    window.addEventListener("TabOpen", this.#onChange);
    window.addEventListener("TabClose", this.#onChange);
    for (const pref of this.#prefs) {
      Services.prefs.addObserver(pref, this.#onChange);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("ZenWorkspaceDataChanged", this.#onChange);
    window.removeEventListener("ZenWorkspacesUIUpdate", this.#onChange);
    window.removeEventListener("TabOpen", this.#onChange);
    window.removeEventListener("TabClose", this.#onChange);
    for (const pref of this.#prefs) {
      Services.prefs.removeObserver(pref, this.#onChange);
    }
  }

  onShown() {
    this.requestUpdate();
  }

  onEscape() {
    if (this.editing) {
      this.editing = null;
      return true;
    }
    return false;
  }

  updated(changedProperties) {
    super.updated?.(changedProperties);
    if (changedProperties.has("editing") && this.editing) {
      const input = this.querySelector(".my-space-note-input");
      input?.focus();
      input?.select();
    }
  }

  get #photos() {
    return window.gZenUIManager.coreSpacePhotos;
  }

  get #spaces() {
    return window.gZenWorkspaces
      .getWorkspaces()
      .filter(ws => !window.gZenUIManager.coreSpaceLock?.isHidden(ws.uuid));
  }

  #tabCount(uuid) {
    // gBrowser.tabs holds only the space you are in.
    return window.gZenWorkspaces.allStoredTabs.filter(
      tab =>
        tab.getAttribute("zen-workspace-id") == uuid &&
        !tab.hasAttribute("zen-essential") &&
        !tab.hasAttribute("zen-empty-tab")
    ).length;
  }

  #saveNote(uuid, input) {
    this.#photos.setNote(uuid, input.value);
    this.editing = null;
  }

  #switchTo(ws) {
    window.gZenWorkspaces.changeWorkspace(ws);
    customElements.get("zen-library")?.animateProgress(0);
  }

  #renderPhoto(ws) {
    const photo = this.#photos.photoOf(ws.uuid);
    const letter =
      ws.icon && !/^(chrome|moz|data|resource|file):/.test(ws.icon)
        ? ws.icon
        : (ws.name || "?").trim().charAt(0).toUpperCase();
    return html`
      <button
        class="my-space-photo"
        ?has-photo=${!!photo}
        title=${photo ? "Change picture" : "Add a picture"}
        style=${photo ? `background-image: url("${photo.replace(/"/g, "%22")}")` : ""}
        @click=${() => this.#photos.choose(ws.uuid)}
        @contextmenu=${event => {
          if (photo) {
            event.preventDefault();
            this.#photos.remove(ws.uuid);
          }
        }}
      >
        ${photo ? nothing : html`<span class="my-space-letter">${letter}</span>`}
        <span class="my-space-photo-edit"></span>
      </button>
    `;
  }

  #renderNote(ws) {
    const note = this.#photos.noteOf(ws.uuid);
    if (this.editing == ws.uuid) {
      return html`<input
        class="my-space-note-input"
        maxlength="160"
        placeholder="A few words about this space"
        .value=${note}
        @keydown=${event => {
          if (event.key == "Enter") {
            this.#saveNote(ws.uuid, event.target);
          }
        }}
        @blur=${event => this.#saveNote(ws.uuid, event.target)}
      />`;
    }
    return html`<button
      class="my-space-note"
      ?empty=${!note}
      title="Edit the description"
      @click=${() => (this.editing = ws.uuid)}
    >${note || "Add a description…"}</button>`;
  }

  render() {
    const current = window.gZenWorkspaces.activeWorkspace;
    return html`
      <div class="my-spaces-list">
        ${repeat(
          this.#spaces,
          ws => ws.uuid,
          ws => {
            const tabs = this.#tabCount(ws.uuid);
            const isCurrent = ws.uuid == current;
            return html`
              <div class="my-space-row" ?current=${isCurrent}>
                ${this.#renderPhoto(ws)}
                <div class="my-space-text">
                  <span class="my-space-name">${ws.name}</span>
                  ${this.#renderNote(ws)}
                </div>
                <span class="my-space-count">${tabs == 1 ? "1 tab" : `${tabs} tabs`}</span>
                <button
                  class="my-space-switch"
                  ?disabled=${isCurrent}
                  @click=${() => this.#switchTo(ws)}
                >${isCurrent ? "Current" : "Switch"}</button>
              </div>
            `;
          }
        )}
        <button
          class="my-space-add"
          @click=${() => {
            customElements.get("zen-library")?.animateProgress(0);
            window.gZenWorkspaces.openWorkspaceCreation();
          }}
        >+ New space</button>
      </div>
    `;
  }
}

customElements.define("zen-library-spaces-list-section", ZenLibrarySpacesListSection);
