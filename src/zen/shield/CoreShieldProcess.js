/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Shield: each page process compiles the scriptlet library as soon
// as it starts, so it is ready before the first page needs it.
if (Services.appinfo.processType != Services.appinfo.PROCESS_TYPE_DEFAULT) {
  ChromeUtils.importESModule(
    "resource:///modules/zen/shield/CoreShieldChild.sys.mjs"
  ).CoreShieldProcess.warmUp();
}
