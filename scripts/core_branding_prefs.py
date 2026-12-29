# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

"""Strips Zen website URLs from the generated branding prefs.

surfer's branding step writes engine/browser/branding/<brand>/pref/firefox-branding.js
with hardcoded zen-browser.app URLs (welcome page, what's-new page, release notes,
manual download). Those would open Zen's website from the browser, so this blanks every
pref whose value points at zen-browser.app. Run after `surfer import`.
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BRANDING = ROOT / "engine" / "browser" / "branding"
PREF_RE = re.compile(r'pref\("([^"]+)",\s*"[^"]*zen-browser\.app[^"]*"\);')


def main() -> int:
  files = sorted(BRANDING.glob("*/pref/firefox-branding.js"))
  if not files:
    print(f"core_branding_prefs: no branding prefs under {BRANDING} (run surfer import first)")
    return 1
  for path in files:
    text = path.read_text(encoding="utf-8")
    new_text, count = PREF_RE.subn(lambda m: f'pref("{m.group(1)}", "");', text)
    if count:
      path.write_text(new_text, encoding="utf-8")
    print(f"core_branding_prefs: {path.relative_to(ROOT)}: blanked {count} Zen URL pref(s)")
  return 0


if __name__ == "__main__":
  sys.exit(main())
