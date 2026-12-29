#!/bin/bash
# Shared by the scripts: the browser's names, read from surfer.json (the one
# place the name is typed). Source it: . "$(dirname "$0")/brand.sh"
_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRAND_NAME="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["brands"]["release"]["brandShortName"])' "$_ROOT/surfer.json")"
BRAND_ID="$(printf '%s' "$BRAND_NAME" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')"
APP="$BRAND_NAME.app"                      # the app bundle
BIN="$BRAND_ID"                            # the program inside it
ENGINE="$HOME/core-engine"                 # the Firefox source tree
BUILT="$ENGINE/obj-fast/dist/$APP"         # the newly built app (optimised engine)
INSTALLED="/Applications/$APP"
PROFILES_DIR="$HOME/Library/Application Support/zen"
