# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

## The browser's name. Written by scripts/apply-brand.py from surfer.json.

-brand-short-name = MYRA
-brand-shorter-name = { -brand-short-name }
-brand-full-name = { -brand-short-name }
# This brand name can be used in messages where the product name needs to
# remain unchanged across different versions (Nightly, Beta, etc.).
-brand-product-name = { -brand-short-name }
-vendor-short-name = { -brand-short-name }
trademarkInfo = { " " }
