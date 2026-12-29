<!--
   - This Source Code Form is subject to the terms of the Mozilla Public
   - License, v. 2.0. If a copy of the MPL was not distributed with this
   - file, You can obtain one at http://mozilla.org/MPL/2.0/.
   -->

![MYRA: shape the browser around you](docs/images/cover.png)

<h1 align="center">MYRA</h1>

<p align="center">
A free, open source browser for Mac that you can make your own.<br>
Built on Firefox, so your favourite add-ons work.
</p>

<p align="center">
<a href="https://github.com/Alfredouin/MYRA/releases/latest/download/MYRA.dmg"><b>Download MYRA for Mac</b></a><br>
<sub>Apple silicon (M1 or newer)</sub>
</p>

## Install

1. [Download MYRA.dmg](https://github.com/Alfredouin/MYRA/releases/latest/download/MYRA.dmg), open it and drag **MYRA** into **Applications**.
2. Open MYRA. The first time, macOS says it can't check the app. Click **Done**.
3. Go to **System Settings › Privacy & Security**, scroll down and click **Open Anyway** next to MYRA.

You only do this once. The message appears because MYRA is not registered with
Apple, which costs 99 US dollars a year. Only download MYRA from this page.

## Tabs where you want them

Keep your tabs in the sidebar or along the top, and switch whenever you like.
Sort them into spaces for work, study and home, each with its own colour. Put
two pages side by side with <kbd>⌥</kbd><kbd>⌘</kbd><kbd>V</kbd>.

![Two pages side by side in MYRA](docs/images/split.png)

## Eight skins, or your own look

Pick a finished look, or choose your own colours, fonts, tab shapes and menus in
Settings.

![Four of MYRA's skins: Fern, Blueprint, Meadow and Daylight](docs/images/skins.png)

![The Skins page in MYRA's Settings](docs/images/settings.png)

## The everyday tools are inside

Press <kbd>⌥</kbd><kbd>⌘</kbd><kbd>P</kbd> to see them all, and turn off the ones
you don't use.

![MYRA's plugins menu](docs/images/plugins.png)

| | |
|---|---|
| **Firewall** | Blocks ads, trackers and fingerprinting |
| **Dark Mode** | Makes every website dark |
| **Download Manager** | Saves videos, audio and pictures from a page |
| **Media Dock** | Keeps videos and links for later |
| **Movie Mode** | A quiet, dark room for your movies |
| **Mini Browser** | A small browser floating beside your page |
| **YouTube Enhanced** | A calmer YouTube |

Please only download what you have the right to keep.

## Privacy

MYRA has no accounts of its own, no ads and no usage statistics. Your tabs,
history and passwords stay on your Mac. [PRIVACY.md](PRIVACY.md) lists what the
browser connects to and why.

## Good to know

MYRA is young and made by one person.

- **Updates are manual.** MYRA doesn't update itself yet. Choose **Watch › Custom
  › Releases** on this page to hear about new versions, and install them soon:
  they carry Firefox's security fixes.
- **No warning list for dangerous sites yet.** MYRA doesn't include Google Safe
  Browsing, the list other browsers use to warn about scam sites.
- **Mac only.** The Windows and Linux files come from Zen and are not tested here.

Found a problem? [Open an issue](https://github.com/Alfredouin/MYRA/issues).
For a security problem, see [SECURITY.md](SECURITY.md).

## Build it yourself

You need a Mac with Apple silicon and Xcode's command-line tools, Node.js (see
`.nvmrc`), Python 3.12, Rust and about 40 GB of free space.

```bash
npm install
npm run init      # downloads Firefox's source, applies MYRA's changes, gets the tools
npm run build
npm start
```

Keep the folder in a path without spaces. These steps come from Zen and have not
been tried from start to finish on a clean Mac for this version. If one fails,
please open an issue.

## Thanks and licence

MYRA is a fork of [Zen Browser](https://github.com/zen-browser/desktop), which is
a fork of [Mozilla Firefox](https://www.mozilla.org/firefox/). It would not exist
without either of them. It is not made or endorsed by Mozilla or the Zen team, and
"Firefox" is a trademark of the Mozilla Foundation.

The code is under the [Mozilla Public License 2.0](LICENSE). Other people's work in
MYRA is listed in [NOTICE](NOTICE) and [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
