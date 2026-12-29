#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.
"""Writes the browser's name everywhere the build needs it.

The name is typed in ONE place: "brandShortName" in surfer.json. Run this
script after changing it, then build. It writes the brand files in
configs/branding/release/brand-text, the app name lines in
configs/common/mozconfig and in the engine's mozconfig, and links the
engine's brand files to this repo. Code reads the name at run time
(CoreBrand.sys.mjs in scripts, { -brand-short-name } in .ftl files).
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINE = os.path.expanduser("~/core-engine")
TEXT = os.path.join(ROOT, "configs/branding/release/brand-text")

with open(os.path.join(ROOT, "surfer.json")) as f:
    surfer = json.load(f)
NAME = surfer["brands"]["release"]["brandShortName"]
ID = re.sub(r"[^a-z0-9]", "", NAME.lower())  # app name, bundle id, binary
if not NAME or not ID:
    sys.exit("surfer.json: brandShortName is empty")

LICENCE_HASH = ("# This Source Code Form is subject to the terms of the Mozilla Public\n"
                "# License, v. 2.0. If a copy of the MPL was not distributed with this\n"
                "# file, You can obtain one at http://mozilla.org/MPL/2.0/.\n")
FILES = {
    "brand.ftl": LICENCE_HASH + f"""
## The browser's name. Written by scripts/apply-brand.py from surfer.json.

-brand-short-name = {NAME}
-brand-shorter-name = {{ -brand-short-name }}
-brand-full-name = {{ -brand-short-name }}
# This brand name can be used in messages where the product name needs to
# remain unchanged across different versions (Nightly, Beta, etc.).
-brand-product-name = {{ -brand-short-name }}
-vendor-short-name = {{ -brand-short-name }}
trademarkInfo = {{ " " }}
""",
    "brand.properties": LICENCE_HASH + f"""
# Written by scripts/apply-brand.py from surfer.json.
brandShorterName={NAME}
brandShortName={NAME}
brandFullName={NAME}
vendorShortName={NAME}
""",
    "brand.dtd": f"""<!-- This Source Code Form is subject to the terms of the Mozilla Public
   - License, v. 2.0. If a copy of the MPL was not distributed with this
   - file, You can obtain one at http://mozilla.org/MPL/2.0/. -->
<!-- Written by scripts/apply-brand.py from surfer.json. -->

<!ENTITY  brandShorterName      "{NAME}">
<!ENTITY  brandShortName        "{NAME}">
<!ENTITY  brandFullName         "{NAME}">
""",
    "configure.sh": LICENCE_HASH + f"""
# Written by scripts/apply-brand.py from surfer.json.
MOZ_APP_DISPLAYNAME="{NAME}"
MOZ_MACBUNDLE_ID="{ID}"
""",
}
for name, text in FILES.items():
    with open(os.path.join(TEXT, name), "w") as f:
        f.write(text)

def set_mozconfig(path):
    if not os.path.exists(path):
        return
    s = open(path).read()
    s = re.sub(r"--with-app-name=.*$", f"--with-app-name={ID}", s, flags=re.M)
    s = re.sub(r"--with-app-basename=.*$", f"--with-app-basename={NAME}", s, flags=re.M)
    s = re.sub(r"export MOZ_APP_BASENAME=.*$", f"export MOZ_APP_BASENAME={NAME}", s, flags=re.M)
    s = re.sub(r"--with-distribution-id=.*$", f"--with-distribution-id=app.{ID}-browser", s, flags=re.M)
    s = re.sub(r'export MOZ_MACBUNDLE_NAME="[^"]*"', f'export MOZ_MACBUNDLE_NAME="{NAME}.app"', s)
    open(path, "w").write(s)

set_mozconfig(os.path.join(ROOT, "configs/common/mozconfig"))
set_mozconfig(os.path.join(ENGINE, "mozconfig"))

# The engine reads its brand files from here: link them to this repo.
dest = os.path.join(ENGINE, "browser/branding/release")
if os.path.isdir(dest):
    for name in FILES:
        target = os.path.join(dest, "configure.sh" if name == "configure.sh" else "locales/en-US/" + name)
        if os.path.lexists(target):
            os.remove(target)
        os.symlink(os.path.join(TEXT, name), target)
    # The icons and logos (configs/branding/release and its content folder).
    src_dir = os.path.join(ROOT, "configs/branding/release")
    for sub in ("", "content"):
        for name in os.listdir(os.path.join(src_dir, sub)):
            src = os.path.join(src_dir, sub, name)
            target = os.path.join(dest, sub, name)
            if os.path.isfile(src) and os.path.lexists(target):
                os.remove(target)
                os.symlink(src, target)

# Windows installer names, and the unused "twilight" (nightly) brand.
def sub_file(rel, pairs):
    path = os.path.join(ENGINE, rel)
    if not os.path.exists(path):
        return
    s = open(path, encoding="utf-8", errors="surrogateescape").read()
    for pattern, repl in pairs:
        s = re.sub(pattern, repl, s, flags=re.M)
    open(path, "w", encoding="utf-8", errors="surrogateescape").write(s)

for brand in ("release", "twilight"):
    sub_file(f"browser/branding/{brand}/branding.nsi", [
        (r'^(!define BrandFullNameInternal\s+)".*"', rf'\1"{NAME}"'),
        (r'^(!define BrandFullName\s+)".*"', rf'\1"{NAME}"'),
        (r'^(!define CompanyName\s+)".*"', rf'\1"{NAME}"'),
    ])
sub_file("browser/branding/twilight/configure.sh", [
    (r'^MOZ_APP_DISPLAYNAME=.*$', f'MOZ_APP_DISPLAYNAME="{NAME}"'),
    (r'^MOZ_MACBUNDLE_ID=.*$', f'MOZ_MACBUNDLE_ID="{ID}"'),
])
sub_file("browser/branding/twilight/locales/en-US/brand.ftl", [(r'^(-brand-[a-z-]+-name|-vendor-short-name) = .*$', rf'\1 = {NAME}')])
sub_file("browser/branding/twilight/locales/en-US/brand.properties", [(r'^(brand\w*Name|vendorShortName)=.*$', rf'\1={NAME}')])
sub_file("browser/branding/twilight/locales/en-US/brand.dtd", [(r'^(<!ENTITY\s+brand\w*Name\s+)".*">', rf'\1"{NAME}">')])
sub_file("browser/installer/windows/nsis/shared.nsh", [(r'("Publisher" )"[^"]*"', rf'\1"{NAME}"')])

print(f"Brand: {NAME} (app name {ID}). Now build.")
