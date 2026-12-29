/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The browser's name, read from the one place it is set: the branding
 * strings, which the build writes from surfer.json ("brandShortName").
 * Rename the browser there; every screen that shows the name follows.
 * Text in .ftl files uses { -brand-short-name } for the same name.
 */
export const BRAND_NAME = Services.strings
  .createBundle("chrome://branding/locale/brand.properties")
  .GetStringFromName("brandShortName");
