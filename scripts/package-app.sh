#!/bin/bash
# Makes the app for other Macs (Apple silicon) out of the last build: one
# signed app in a disk image, with the download and VPN programs in it.
#   scripts/package-app.sh          -> ~/core-engine/obj-fast/dist/<name>-<version>.dmg
# Signed ad hoc, not by Apple: whoever downloads it has to allow it once in
# System Settings > Privacy & Security.
set -euo pipefail
. "$(dirname "$0")/brand.sh"
HERE="$(cd "$(dirname "$0")" && pwd)"
DIST="$ENGINE/obj-fast/dist"
PACKED="$DIST/$BRAND_ID/$APP"

cd "$ENGINE"
export PATH="$HOME/.mozbuild/clang/bin:$HOME/.mozbuild/node/bin:$HOME/.mozbuild/dump_syms:/opt/homebrew/bin:$PATH"
MOZCONFIG="$ENGINE/mozconfig.fast" python3.12 ./mach package > /dev/null
rm -f "$DIST/$BRAND_ID"-*.mac.dmg

"$HERE/vpn-tools.sh" copy "$PACKED"
"$HERE/download-tools.sh" copy "$PACKED"
xattr -cr "$PACKED"
codesign --force --deep --sign - "$PACKED" 2> /dev/null
codesign --verify --deep --strict "$PACKED"

VERSION="$(awk -F= '$1 == "Version" { print $2; exit }' "$PACKED/Contents/Resources/application.ini")"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
ditto "$PACKED" "$STAGE/$APP"
ln -s /Applications "$STAGE/Applications"
hdiutil create -quiet -ov -fs APFS -format ULFO -volname "$BRAND_NAME" -srcfolder "$STAGE" "$DIST/$BRAND_NAME-$VERSION.dmg"
echo "Ready: $DIST/$BRAND_NAME-$VERSION.dmg"
