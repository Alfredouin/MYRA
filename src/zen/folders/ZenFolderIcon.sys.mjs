// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/** The folder's icon: the sidebar draws it (ZenFolder.mjs) and Settings previews it. */
export const FOLDER_ICON = `<svg width="28" height="28" viewBox="0 0 27 27" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient gradientUnits="userSpaceOnUse" x1="14" y1="5.625" x2="14" y2="22.375" id="gradient-0">
      <stop offset="0" style="stop-color: rgb(255, 255, 255)"/>
      <stop offset="1" style="stop-color: rgb(0% 0% 0%)"/>
    </linearGradient>
    <linearGradient gradientUnits="userSpaceOnUse" x1="14" y1="9.625" x2="14" y2="22.375" id="gradient-1">
      <stop offset="0" style="stop-color: rgb(255, 255, 255)"/>
      <stop offset="1" style="stop-color: rgb(0% 0% 0%)"/>
    </linearGradient>
  </defs>
  <!--Back Folder (path)-->
  <path class="back" d="M8 5.625H11.9473C12.4866 5.625 13.0105 5.80861 13.4316 6.14551L14.2881 6.83105C14.9308 7.34508 15.7298 7.625 16.5527 7.625H20C21.3117 7.625 22.375 8.68832 22.375 10V20C22.375 21.3117 21.3117 22.375 20 22.375H8C6.68832 22.375 5.625 21.3117 5.625 20V8C5.625 6.68832 6.68832 5.625 8 5.625Z" style="fill: var(--zen-folder-behind-bgcolor);">
  </path>
  <path class="back" d="M8 5.625H11.9473C12.4866 5.625 13.0105 5.80861 13.4316 6.14551L14.2881 6.83105C14.9308 7.34508 15.7298 7.625 16.5527 7.625H20C21.3117 7.625 22.375 8.68832 22.375 10V20C22.375 21.3117 21.3117 22.375 20 22.375H8C6.68832 22.375 5.625 21.3117 5.625 20V8C5.625 6.68832 6.68832 5.625 8 5.625Z" style="stroke-width: 1.5px; stroke: var(--zen-folder-stroke); fill: url(#gradient-0); fill-opacity: 0.1;">
  </path>
  <!--Front Folder (rect)-->
  <rect class="front" x="5.625" y="9.625" width="16.75" height="12.75" rx="2.375" style="fill: var(--zen-folder-front-bgcolor);">
  </rect>
  <rect class="front" x="5.625" y="9.625" width="16.75" height="12.75" rx="2.375" style="stroke-width: 1.5px; stroke: var(--zen-folder-stroke); fill: url(#gradient-1); fill-opacity: 0.1;">
  </rect>
  <g class="ba-style ba-solid">
    <path d="M8 5.625H11.9473C12.4866 5.625 13.0105 5.80861 13.4316 6.14551L14.2881 6.83105C14.9308 7.34508 15.7298 7.625 16.5527 7.625H20C21.3117 7.625 22.375 8.68832 22.375 10V20C22.375 21.3117 21.3117 22.375 20 22.375H8C6.68832 22.375 5.625 21.3117 5.625 20V8C5.625 6.68832 6.68832 5.625 8 5.625Z" style="fill: var(--zen-folder-stroke);"/>
    <rect class="ba-s-front" x="5.625" y="10" width="16.75" height="12.375" rx="2.375" style="fill: var(--zen-folder-front-bgcolor);"/>
  </g>
  <g class="ba-style ba-paper">
    <path d="M8 5.625H11.9473C12.4866 5.625 13.0105 5.80861 13.4316 6.14551L14.2881 6.83105C14.9308 7.34508 15.7298 7.625 16.5527 7.625H20C21.3117 7.625 22.375 8.68832 22.375 10V20C22.375 21.3117 21.3117 22.375 20 22.375H8C6.68832 22.375 5.625 21.3117 5.625 20V8C5.625 6.68832 6.68832 5.625 8 5.625Z" style="fill: var(--zen-folder-behind-bgcolor); stroke: var(--zen-folder-stroke); stroke-width: 1.2px;"/>
    <g class="ba-p-sheet">
      <rect x="8.5" y="8.5" width="11" height="10" rx="1.2" style="fill: white; stroke: var(--zen-folder-stroke); stroke-width: 0.9px;"/>
      <path d="M10.5 11H17.5M10.5 13H16" style="stroke: var(--zen-folder-stroke); stroke-width: 0.9px; stroke-linecap: round;"/>
    </g>
    <rect x="5.625" y="13.5" width="16.75" height="8.875" rx="2.2" style="fill: var(--zen-folder-front-bgcolor); stroke: var(--zen-folder-stroke); stroke-width: 1.2px;"/>
  </g>
  <g class="ba-style ba-stack">
    <rect class="ba-k-1" x="6" y="8.5" width="14" height="14" rx="2.6" style="fill: var(--zen-folder-behind-bgcolor); stroke: var(--zen-folder-stroke); stroke-width: 1.1px;"/>
    <rect class="ba-k-2" x="6" y="8.5" width="14" height="14" rx="2.6" style="fill: var(--zen-folder-behind-bgcolor); stroke: var(--zen-folder-stroke); stroke-width: 1.1px;"/>
    <rect class="ba-k-3" x="6" y="8.5" width="14" height="14" rx="2.6" style="fill: var(--zen-folder-front-bgcolor); stroke: var(--zen-folder-stroke); stroke-width: 1.2px;"/>
  </g>
  <g class="ba-style ba-box">
    <rect x="6.5" y="11" width="15" height="11" rx="2" style="fill: var(--zen-folder-front-bgcolor); stroke: var(--zen-folder-stroke); stroke-width: 1.3px;"/>
    <rect class="ba-b-lid" x="5.5" y="7.5" width="17" height="3.8" rx="1.4" style="fill: var(--zen-folder-behind-bgcolor); stroke: var(--zen-folder-stroke); stroke-width: 1.3px;"/>
    <path d="M11.5 15H16.5" style="stroke: var(--zen-folder-stroke); stroke-width: 1.3px; stroke-linecap: round;"/>
  </g>
  <g class="ba-style ba-badge">
    <circle cx="14" cy="14" r="8.6" style="fill: var(--zen-folder-front-bgcolor);"/>
    <circle class="ba-g-ring" cx="14" cy="14" r="8.6" style="fill: none; stroke: var(--zen-folder-stroke); stroke-width: 1.6px; stroke-linecap: round;" pathLength="100"/>
    <path d="M10.2 11.6H12.6L13.5 12.5H17.6C18.1 12.5 18.4 12.8 18.4 13.3V16.8C18.4 17.3 18.1 17.6 17.6 17.6H10.4C9.9 17.6 9.6 17.3 9.6 16.8V12.2C9.6 11.9 9.9 11.6 10.2 11.6Z" style="fill: var(--zen-folder-stroke);"/>
  </g>
  <g class="ba-style ba-arrow">
    <path class="ba-a-chevron" d="M11.5 8.5L17 14L11.5 19.5" style="fill: none; stroke: var(--zen-folder-stroke); stroke-width: 2.2px; stroke-linecap: round; stroke-linejoin: round;"/>
  </g>
  <!--Icon (g)-->
  <g class="icon">
    <image href="" height="11" width="11"/>
  </g>
  <!--End Icon (g)-->
  <g class="dots" style="fill: var(--zen-folder-stroke);">
    <ellipse cx="10" cy="16" rx="1.25" ry="1.25"/>
    <ellipse cx="14" cy="16" rx="1.25" ry="1.25"/>
    <ellipse cx="18" cy="16" rx="1.25" ry="1.25"/>
  </g>
</svg>`;
