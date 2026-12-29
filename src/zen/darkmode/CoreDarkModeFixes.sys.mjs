/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Dark Reader's community fixes for single sites (dynamic-theme-fixes.config)
 * and its list of sites that are dark already (dark-sites.config).
 *
 * The fixes are blocks between "=====" lines: the addresses, then sections
 * (SECTIONS). The first block ("*") is for every site.
 */

const DATA = "chrome://browser/content/zen-components/darkreader/";

const SECTIONS = {
  INVERT: "invert",
  CSS: "css",
  "IGNORE INLINE STYLE": "ignoreInlineStyle",
  "IGNORE IMAGE ANALYSIS": "ignoreImageAnalysis",
  "IGNORE CSS URL": "ignoreCSSUrl",
};
const LISTS = ["invert", "ignoreInlineStyle", "ignoreImageAnalysis", "ignoreCSSUrl"];

const withoutScheme = pattern => pattern.replace(/^\^/, "").replace(/^.*?\/{2,3}/, "");

/** "example.com", "google.*", "site.com/path": subdomains count too, unless it starts with "^". */
function patternRegex(pattern) {
  const [, host, path] = withoutScheme(pattern)
    .replace(/\$$/, "")
    .replace(/\?.*$/, "")
    .replace(/\/$/, "")
    .match(/^([^/]*)(.*)$/);
  const escape = s => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  const hostRe = host
    .split(".")
    .map(part => (part == "*" ? "[^./]+?" : escape(part).replace(/\*/g, "[^./]*?")))
    .join("\\.");
  const start = pattern.startsWith("^") ? "^" : "^([^/]*?\\.)?";
  const end = pattern.endsWith("$") ? "$" : "(/.*)?$";
  return new RegExp(start + hostRe + escape(path).replace(/\*/g, ".*?") + end, "i");
}

/** Address patterns, found by their domain. */
class PatternIndex {
  #byHost = new Map();
  #wild = [];

  add(pattern, value) {
    const entry = { pattern, value };
    const host = withoutScheme(pattern).split("/")[0].replace(/^\*\./, "").replace(/\$$/, "").toLowerCase();
    if (host.includes("*")) {
      this.#wild.push(entry);
    } else {
      this.#byHost.getOrInsertComputed(host, () => []).push(entry);
    }
  }

  /** The value of the most exact pattern for an address. */
  find(uri) {
    const target = `${uri.host}${uri.filePath}`.replace(/\/$/, "");
    const labels = uri.host.toLowerCase().split(".");
    const near = labels.flatMap((_, i) => this.#byHost.get(labels.slice(i).join(".")) ?? []);
    let best = null;
    for (const entry of [...near, ...this.#wild]) {
      entry.regex ??= patternRegex(entry.pattern);
      if (entry.pattern.length > (best?.pattern.length ?? 0) && entry.regex.test(target)) {
        best = entry;
      }
    }
    return best?.value;
  }
}

function parseFix(block) {
  const fix = { urls: [], css: "", invert: [], ignoreInlineStyle: [], ignoreImageAnalysis: [], ignoreCSSUrl: [] };
  let section = "urls";
  for (const line of block.split("\n")) {
    const text = line.trim();
    if (SECTIONS[text]) {
      section = SECTIONS[text];
    } else if (section == "css") {
      fix.css += line + "\n";
    } else if (text) {
      fix[section].push(text);
    }
  }
  return fix;
}

let loading = null;

/** Read once, when the first page needs them. */
function load() {
  const read = async name => (await fetch(DATA + name)).text();
  return (loading ??= Promise.all([read("dynamic-theme-fixes.config"), read("dark-sites.config")]).then(([fixesText, darkText]) => {
    const [common, ...fixes] = fixesText.split(/^\s*={2,}\s*$/m).map(parseFix);
    const sites = new PatternIndex();
    for (const fix of fixes) {
      fix.urls.forEach(url => sites.add(url, fix));
    }
    const dark = new PatternIndex();
    for (const line of darkText.split("\n")) {
      if (line.trim() && !line.startsWith("#")) {
        dark.add(line.trim(), true);
      }
    }
    return { common, sites, dark };
  }));
}

export const CoreDarkModeFixes = {
  /** What the engine must know about a page: the fixes for every site, then the site's own. */
  async fixFor(uri) {
    const { common, sites } = await load();
    const own = sites.find(uri);
    const fix = { css: common.css + (own?.css ?? "") };
    for (const name of LISTS) {
      fix[name] = [...common[name], ...(own?.[name] ?? [])];
    }
    return fix;
  },

  async isDarkSite(uri) {
    return !!(await load()).dark.find(uri);
  },
};
