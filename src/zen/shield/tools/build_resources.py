# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

"""
Builds data/resources.json for Shield, the way Brave does:
uBlock Origin's scriptlets and redirect resources (GPL-3.0) in adblock-rust's
resource format, plus Brave's own resources (MPL-2.0).

The uBlock Origin sources are only read as text, never run.

    python3 build_resources.py <uBlock checkout> <brave resources.json> <out>
"""

import base64
import json
import os
import re
import sys

TRUSTED = 0b1  # trusted scriptlets: only uBlock Origin's own lists may use them

FUNC_RE = re.compile(r"^(?:export\s+)?(?:(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(|class\s+([A-Za-z_$][\w$]*)[\s{])", re.M)
IMPORT_RE = re.compile(r"^import\s*\{([^}]*)\}\s*from\s*'([^']+)'", re.M)
CONST_ALIAS_RE = re.compile(r"^export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*;", re.M)
REGISTER_RE = re.compile(r"^registerScriptlet\(\s*([A-Za-z_$][\w$]*)\s*,\s*\{", re.M)
PUSH_RE = re.compile(r"^builtinScriptlets\.push\(\s*\{", re.M)


def b64(data):
    if isinstance(data, str):
        data = data.encode()
    return base64.b64encode(data).decode()


def top_level_functions(text):
    """name -> source of every top-level `function name(...) { ... }`.
    uBlock Origin closes each one with a `}` alone at the start of a line."""
    funcs = {}
    for m in FUNC_RE.finditer(text):
        end = re.compile(r"^\}[ \t]*$", re.M).search(text, m.end())
        if not end:
            continue
        source = text[m.start():end.end()]
        source = re.sub(r"^export\s+", "", source)
        funcs[m.group(1) or m.group(2)] = source
    return funcs


def block_after(text, pos):
    """The `{ ... }` object literal ending with `});` at the start of a line."""
    end = text.index("\n});", pos)
    return text[pos:end]


def strings_in(fragment):
    return re.findall(r"""['"]([^'"]+)['"]""", fragment)


def parse_details(body):
    details = {}
    m = re.search(r"\bname:\s*['\"]([^'\"]+)['\"]", body)
    details["name"] = m.group(1) if m else None
    m = re.search(r"\baliases:\s*\[([^\]]*)\]", body, re.S)
    details["aliases"] = strings_in(m.group(1)) if m else []
    m = re.search(r"\bdependencies:\s*\[([^\]]*)\]", body, re.S)
    deps = []
    if m:
        for item in m.group(1).split(","):
            item = item.strip()
            if not item:
                continue
            q = re.match(r"""^['"]([^'"]+)['"]$""", item)
            deps.append(("name", q.group(1)) if q else ("fn", item))
    details["dependencies"] = deps
    details["requiresTrust"] = bool(re.search(r"\brequiresTrust:\s*true\b", body))
    m = re.search(r"\bfn:\s*([A-Za-z_$][\w$]*)", body)
    details["fn"] = m.group(1) if m else None
    return details


def main(ubo_dir, brave_file, out_file):
    res_dir = os.path.join(ubo_dir, "src", "js", "resources")
    functions = {}
    registrations = []
    # Helpers imported from outside the resources folder, e.g.
    # `import { JSONPath as __JSONPath__ } from '../jsonpath.js'` followed by
    # `export const JSONPath = __JSONPath__;`.
    external = {}
    for name in sorted(os.listdir(res_dir)):
        if not name.endswith(".js"):
            continue
        text = open(os.path.join(res_dir, name), encoding="utf-8").read()
        functions.update(top_level_functions(text))
        imports = {}
        for m in IMPORT_RE.finditer(text):
            for part in m.group(1).split(","):
                bits = part.split(" as ")
                original = bits[0].strip()
                local = (bits[1] if len(bits) > 1 else bits[0]).strip()
                if original and m.group(2).startswith("../"):
                    imports[local] = (original, os.path.normpath(os.path.join(res_dir, m.group(2))))
        for local, value in imports.items():
            external[local] = value
        for m in CONST_ALIAS_RE.finditer(text):
            if m.group(2) in imports:
                external[m.group(1)] = imports[m.group(2)]
        for m in REGISTER_RE.finditer(text):
            details = parse_details(block_after(text, m.end() - 1))
            details["fn"] = m.group(1)
            registrations.append(details)
        for m in PUSH_RE.finditer(text):
            registrations.append(parse_details(block_after(text, m.end() - 1)))

    for local, (original, path) in external.items():
        if local not in functions and os.path.isfile(path):
            found = top_level_functions(open(path, encoding="utf-8").read())
            if original in found:
                functions[local] = found[original]

    fn_to_name = {r["fn"]: r["name"] for r in registrations if r["fn"] and r["name"]}
    resources, seen, missing = [], set(), []

    def add(resource):
        if resource["name"] not in seen:
            seen.add(resource["name"])
            resources.append(resource)

    for r in registrations:
        if not r["name"] or r["fn"] not in functions:
            missing.append(r["name"] or r["fn"])
            continue
        deps = []
        for kind, value in r["dependencies"]:
            dep = value if kind == "name" else fn_to_name.get(value)
            if not dep:
                missing.append(f"{r['name']} -> {value}")
                continue
            deps.append(dep)
        resource = {
            "name": r["name"],
            "aliases": [a for a in r["aliases"] if a != r["name"]],
            "kind": {"mime": "fn/javascript" if r["name"].endswith(".fn") else "application/javascript"},
            "content": b64(functions[r["fn"]]),
        }
        if deps:
            resource["dependencies"] = deps
        if r["requiresTrust"]:
            resource["permission"] = TRUSTED
        add(resource)

    # Redirect resources.
    mime = {".gif": "image/gif", ".png": "image/png", ".js": "application/javascript",
            ".css": "text/css", ".html": "text/html", ".json": "application/json",
            ".mp3": "audio/mp3", ".mp4": "video/mp4", ".txt": "text/plain", ".xml": "text/xml"}
    rr = open(os.path.join(ubo_dir, "src", "js", "redirect-resources.js"), encoding="utf-8").read()
    war = os.path.join(ubo_dir, "src", "web_accessible_resources")
    redirect_count = 0
    for m in re.finditer(r"\[\s*'([^']+)'\s*,\s*\{(.*?)\}\s*\]", rr, re.S):
        name, props = m.group(1), m.group(2)
        path = os.path.join(war, name)
        ext = os.path.splitext(name)[1]
        if ext not in mime or not os.path.isfile(path):
            continue
        alias = re.search(r"alias:\s*(\[[^\]]*\]|'[^']*')", props)
        aliases = strings_in(alias.group(1)) if alias else []
        add({"name": name, "aliases": aliases, "kind": {"mime": mime[ext]},
             "content": b64(open(path, "rb").read())})
        redirect_count += 1

    # Brave's resources are plain scripts; as named functions they can be
    # part of the scriptlet library each page process compiles ahead of time.
    for r in json.load(open(brave_file, encoding="utf-8")):
        source = base64.b64decode(r["content"]).decode("utf-8")
        if r.get("kind", {}).get("mime") == "application/javascript" and not re.match(
            r"^function\s+[^\(\)\{\}\s]+\s*\(", source
        ):
            fn = "brave_" + re.sub(r"\W", "_", r["name"].removesuffix(".js"))
            r = dict(r, content=b64("function %s() {\n%s\n}" % (fn, source)))
        add(r)

    json.dump(resources, open(out_file, "w", encoding="utf-8"))
    print(f"{len(resources)} resources: {len(registrations)} uBO scriptlets, "
          f"{redirect_count} redirects; problems: {missing}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
