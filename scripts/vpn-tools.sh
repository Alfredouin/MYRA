#!/bin/bash
# The two programs behind the Super Tab VPN (17 Dec 2026, 2.36 PM recording):
#   Tor (torproject.org, expert bundle): free, any country, slower.
#   wireproxy (github.com/windtf/wireproxy): turns a Proton VPN free
#   WireGuard file into a local proxy, so only the Super Tab uses it.
# They are fetched once from their official releases, checked against the
# published sha256 sums, and kept outside git (../vendor.noindex/vpn).
#   scripts/vpn-tools.sh fetch        download and check them
#   scripts/vpn-tools.sh copy APP     put them in APP/Contents/Resources/vpn
set -e
TOR_VER=16.0.4
TOR_TGZ=tor-expert-bundle-macos-aarch64-$TOR_VER.tar.gz
TOR_URL=https://dist.torproject.org/torbrowser/$TOR_VER
WP_VER=v1.1.3
WP_TGZ=wireproxy_darwin_arm64.tar.gz
WP_URL=https://github.com/windtf/wireproxy/releases/download/$WP_VER
VENDOR="$(cd "$(dirname "$0")/../.." && pwd)/vendor.noindex/vpn"

check() { # file, sums file
  local want got
  want=$(grep " $(basename "$1")\$" "$2" | awk '{print $1}')
  got=$(shasum -a 256 "$1" | awk '{print $1}')
  [ -n "$want" ] && [ "$want" = "$got" ] || { echo "Checksum does not match: $1"; rm -f "$1"; exit 1; }
}

fetch() {
  mkdir -p "$VENDOR/dl"
  cd "$VENDOR/dl"
  curl -fsSLO "$TOR_URL/$TOR_TGZ"
  curl -fsSL "$TOR_URL/sha256sums-signed-build.txt" -o tor-sums.txt
  check "$TOR_TGZ" tor-sums.txt
  curl -fsSLO "$WP_URL/$WP_TGZ"
  curl -fsSL "$WP_URL/checksums.txt" -o wp-sums.txt
  check "$WP_TGZ" wp-sums.txt
  rm -rf "$VENDOR/tor" "$VENDOR/wireproxy"
  mkdir -p "$VENDOR/tor" "$VENDOR/wireproxy"
  tar -xzf "$TOR_TGZ" -C "$VENDOR/tor"
  tar -xzf "$WP_TGZ" -C "$VENDOR/wireproxy"
  # The bundle's tor carries a broken linker signature and macOS kills it on
  # start: sign it again (ad hoc, as install-app.sh does the whole app).
  codesign --force --sign - "$VENDOR/tor/tor/tor"
  echo "Tor $TOR_VER and wireproxy $WP_VER ready in $VENDOR"
}

copy() { # app
  [ -x "$VENDOR/tor/tor/tor" ] && [ -x "$VENDOR/wireproxy/wireproxy" ] || { echo "Run: $0 fetch"; exit 1; }
  local dest="$1/Contents/Resources/vpn"
  rm -rf "$dest"
  mkdir -p "$dest"
  ditto "$VENDOR/tor" "$dest/tor"
  ditto "$VENDOR/wireproxy/wireproxy" "$dest/wireproxy"
}

case "$1" in
  fetch) fetch ;;
  copy) copy "$2" ;;
  *) echo "Usage: $0 fetch | copy APP"; exit 1 ;;
esac
