#!/bin/bash
# copy page-process modules into the engine as real files.
#
# The engine (~/core-engine) links each source file back into this
# project. Code that runs inside web pages (JSWindowActor "Child" modules and
# process scripts) cannot follow those links: the macOS page sandbox blocks
# reading this project's folder, so such a module fails to load ("Failed to
# load resource:///actors/...Child.sys.mjs"). This script swaps those links
# for real copies. Run it after editing any of these files, then build.
#
# Only symlinks/copies inside the engine are touched; the project is read.
set -euo pipefail

PROJECT="$(cd "$(dirname "$0")/.." && pwd)"
ENGINE="${CORE_ENGINE:-$HOME/core-engine}"

cd "$PROJECT/src"
find zen \( -name "*Child.sys.mjs" -o -name "*Child.mjs" -o -name "*Process.js" -o -name "darkreader.js" \) \
  -not -path "zen/tests/*" -print | sort | while IFS= read -r rel; do
  dest="$ENGINE/$rel"
  if [ ! -e "$dest" ] && [ ! -L "$dest" ]; then
    continue # not part of the engine tree
  fi
  if [ -L "$dest" ] || ! cmp -s "$rel" "$dest"; then
    rm -f "$dest"
    cp "$rel" "$dest"
    echo "copied  $rel"
  else
    echo "current $rel"
  fi
done
