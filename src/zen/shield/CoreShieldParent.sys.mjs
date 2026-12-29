/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { CoreShield } from "resource:///modules/zen/shield/CoreShield.sys.mjs";

/** Answers pages' questions to Shield's native engine. */
export class CoreShieldParent extends JSWindowActorParent {
  receiveMessage({ name, data }) {
    switch (name) {
      case "cosmetic":
        return CoreShield.cosmeticFor(data.url);
      case "youtubeWall":
        CoreShield.youtubeWall(this.browsingContext?.top?.embedderElement);
        return null;
      case "classid":
        return CoreShield.hiddenClassIdSelectors(
          data.classes ?? [],
          data.ids ?? [],
          data.exceptions ?? []
        );
    }
    return null;
  }
}
