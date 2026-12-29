# Third-party material in MYRA

MYRA's own code is under the Mozilla Public License 2.0 (see `LICENSE` and
`NOTICE`). The files below come from other people and keep their own terms.

## Content blocking (`src/zen/shield/data/`)

| Files | Source | Licence | Attribution |
|---|---|---|---|
| `lists/easylist.txt`, `lists/easyprivacy.txt`, `lists/easylist-cookies.txt` | https://easylist.to/ | GPLv3 or later, or CC BY-SA 3.0 or later | "The EasyList authors (https://easylist.to/)" |
| `lists/ubo-*.txt`, uBlock Origin parts of `resources.json` | https://github.com/uBlockOrigin/uAssets | GPLv3 (`lists/LICENSE-GPL-3.0.txt`) | uBlock Origin |
| `lists/brave-unbreak.txt`, Brave parts of `resources.json` | https://github.com/brave/adblock-lists, https://github.com/brave/adblock-resources | MPL 2.0 (`lists/LICENSE-MPL-2.0-brave.txt`) | Brave Software |
| `lists/peter-lowe.txt` | https://pgl.yoyo.org/adservers/ | No formal licence; the home page says the list may be combined with others and put on the web | "Peter Lowe's list (https://pgl.yoyo.org/adservers/)" |

Each list file also keeps its own header.

## Programs in the packaged app

Not in this repository. `scripts/download-tools.sh` and `scripts/vpn-tools.sh`
fetch them from their makers, and `scripts/package-app.sh` puts them in the
disk image. Whoever hands out that disk image hands these out too, so their
terms apply: for the GPL ones, say where the source is.

| Program | Source | Licence |
|---|---|---|
| yt-dlp (its macOS build) | https://github.com/yt-dlp/yt-dlp | The Unlicense; the ready-made build as a whole is GPLv3 or later (its `THIRD_PARTY_LICENSES.txt` comes with it) |
| FFmpeg | https://ffmpeg.org, built by https://ffmpeg.martin-riedl.de | GPLv3 (built with `--enable-gpl --enable-version3`) |
| Deno | https://github.com/denoland/deno | MIT |
| gallery-dl | https://github.com/mikf/gallery-dl | GPLv2 |
| requests, urllib3, idna, certifi, charset-normalizer | https://pypi.org | Apache 2.0, MIT, BSD-3-Clause, MPL 2.0, MIT |
| Tor | https://www.torproject.org | BSD-3-Clause |
| wireproxy | https://github.com/windtf/wireproxy | ISC |
