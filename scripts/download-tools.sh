#!/bin/bash
# The programs behind the Download Manager (20 Dec 2026, 9.10 PM recording:
# "The download tools are not installed" on the new Mac, where Homebrew had
# only ffmpeg). They now come with MYRA, so it works on any Mac:
#   yt-dlp (github.com/yt-dlp, its unpacked macOS build: the one-file build
#     unpacks its Python on every run, which macOS refuses to load for a
#     program MYRA starts): videos and audio from sites
#   deno (github.com/denoland): runs YouTube's player code for yt-dlp
#   ffmpeg (ffmpeg.martin-riedl.de, signed Apple silicon build): joins
#     picture and sound, converts for QuickTime
#   gallery-dl (pypi.org) and the packages it needs: pictures from posts,
#     run by the Mac's own python3 as one file
# Fetched once from their official releases, checked against the published
# sha256 sums, and kept outside git (../vendor.noindex/downloader).
#   scripts/download-tools.sh fetch      download and check them
#   scripts/download-tools.sh copy APP   put them in APP/Contents/Resources/downloader
set -e
YT_URL=https://github.com/yt-dlp/yt-dlp/releases/latest/download
DENO_URL=https://github.com/denoland/deno/releases/latest/download
DENO_ZIP=deno-aarch64-apple-darwin.zip
FF_VER=1795207104_9.1
FF_URL=https://ffmpeg.martin-riedl.de/download/macos/arm64/$FF_VER
# gallery-dl and what it needs (all plain Python), in the newest versions
# that still run on Python 3.9, the Mac's developer tools' Python (newer
# urllib3 needs 3.10 and gallery-dl then fails on every page).
PY_PACKAGES="gallery-dl==1.32.22 requests==2.32.5 urllib3==2.6.3 idna==3.20 certifi==2026.11.20 charset-normalizer==3.5.3"
VENDOR="$(cd "$(dirname "$0")/../.." && pwd)/vendor.noindex/downloader"

check() { # file, sha256
  local got
  got=$(shasum -a 256 "$1" | awk '{print $1}')
  [ -n "$2" ] && [ "$2" = "$got" ] || { echo "Checksum does not match: $1"; rm -f "$1"; exit 1; }
}

wheel() { # name==version: the pure-Python wheel from PyPI, checked
  local name=${1%%==*} version=${1##*==} info url sum
  info=$(curl -fsSL "https://pypi.org/pypi/$name/$version/json")
  read -r url sum < <(python3 -c 'import json,sys
for u in json.load(sys.stdin)["urls"]:
    if u["filename"].endswith("-py3-none-any.whl"):
        print(u["url"], u["digests"]["sha256"]); break' <<<"$info")
  [ -n "$url" ] || { echo "No plain-Python wheel for $1"; exit 1; }
  curl -fsSL "$url" -o "$(basename "$url")"
  check "$(basename "$url")" "$sum"
  unzip -qo "$(basename "$url")" -d gallery-dl-src
}

fetch() {
  rm -rf "$VENDOR"
  mkdir -p "$VENDOR/dl" "$VENDOR/bin"
  cd "$VENDOR/dl"
  curl -fsSLO "$YT_URL/yt-dlp_macos.zip"
  check yt-dlp_macos.zip "$(curl -fsSL "$YT_URL/SHA2-256SUMS" | awk '$2 == "yt-dlp_macos.zip" {print $1}')"
  ditto -x -k yt-dlp_macos.zip "$VENDOR/bin/yt-dlp"
  curl -fsSLO "$DENO_URL/$DENO_ZIP"
  check "$DENO_ZIP" "$(curl -fsSL "$DENO_URL/$DENO_ZIP.sha256sum" | awk '{print $1}')"
  curl -fsSLO "$FF_URL/ffmpeg.zip"
  check ffmpeg.zip "$(curl -fsSL "$FF_URL/ffmpeg.zip.sha256" | awk '{print $1}')"
  unzip -qo ffmpeg.zip -d "$VENDOR/bin"
  unzip -qo "$DENO_ZIP" -d "$VENDOR/bin"
  for p in $PY_PACKAGES; do
    wheel "$p"
  done
  printf 'import sys\nfrom gallery_dl import main\nsys.exit(main())\n' > gallery-dl-src/__main__.py
  rm -rf gallery-dl-src/*.dist-info
  python3 -m zipapp gallery-dl-src -o "$VENDOR/bin/gallery-dl.pyz"
  chmod +x "$VENDOR/bin/deno" "$VENDOR/bin/ffmpeg" "$VENDOR/bin/gallery-dl.pyz"
  xattr -cr "$VENDOR/bin"
  rm -rf "$VENDOR/dl"
  echo "Download tools ready in $VENDOR/bin: $(ls "$VENDOR/bin" | tr '\n' ' ')"
}

copy() { # app
  [ -x "$VENDOR/bin/yt-dlp/yt-dlp_macos" ] && [ -x "$VENDOR/bin/ffmpeg" ] || { echo "Run: $0 fetch"; exit 1; }
  local dest="$1/Contents/Resources/downloader"
  rm -rf "$dest"
  mkdir -p "$dest"
  ditto "$VENDOR/bin" "$dest"
}

case "$1" in
  fetch) fetch ;;
  copy) copy "$2" ;;
  *) echo "Usage: $0 fetch | copy APP"; exit 1 ;;
esac
