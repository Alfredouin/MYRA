# Shield

Native protection plugin (Settings > Native Plugins > Shield),
built the way Brave builds Shields.

* **Engine**: Brave's [adblock-rust](https://github.com/brave/adblock-rust)
  (MPL-2.0), compiled into a native library (`engine/`, C interface like
  Brave's `adblock-rust-ffi`). It checks every request a page makes before it
  leaves the browser (`CoreShield.mjs`).
* **Pages**: per-site hiding rules and scriptlets are applied before the
  page's own scripts run (`CoreShieldChild.mjs`). This is what removes
  YouTube's ads from the player data.
* **Trackers**: filter lists plus Firefox Enhanced Tracking Protection (Total
  Cookie Protection, query parameter stripping, referrer trimming, GPC).
* **Fingerprinting**: Firefox fingerprint randomization (canvas, WebGL, and in
  Strict also audio and more), different per site and per session.

Levels: Balanced (safe for every site) and Strict (adds cookie-banner and
annoyance lists, stricter tracking protection and more fingerprint signals).

## Data

* `data/lists/`: filter list snapshots so Shield works from the first start.
  They are refreshed every 24 hours into the profile
  (`core-shield/lists`). EasyList / EasyPrivacy (GPL-3.0 / CC BY-SA),
  uBlock Origin lists (GPL-3.0), Peter Lowe's list, Brave lists (MPL-2.0).
* `data/resources.json`: scriptlets and redirect resources. Made with
  `tools/build_resources.py` from uBlock Origin (GPL-3.0,
  https://github.com/gorhill/uBlock) and Brave's adblock-resources (MPL-2.0):

      git clone --depth 1 https://github.com/gorhill/uBlock /tmp/ubo
      curl -L -o /tmp/brave.json https://raw.githubusercontent.com/brave/adblock-resources/master/dist/resources.json
      python3 tools/build_resources.py /tmp/ubo /tmp/brave.json data/resources.json
