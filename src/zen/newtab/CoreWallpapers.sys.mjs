/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The New Tab page's wallpaper pack: the pictures MYRA comes with, then the
 * ones you added (Settings > New Tab). Yours are copied into the profile, so
 * moving the original changes nothing. Removing one of MYRA's only hides it.
 */

/** { added: [file names], hidden: [addresses of MYRA's own] } */
export const PACK_EDITS = "core.newtab.pack-edits";
const FOLDER = "core.newtab.pack-folder";
const PICTURE = /\.(png|jpe?g|webp|avif|gif|heic)$/i;

const BUILT_IN = [
  { name: "MYRA_01", url: "chrome://browser/content/zen-components/core-wallpaper-01.jpg" },
  { name: "MYRA_02", url: "chrome://browser/content/zen-components/core-wallpaper-02.jpg" },
];

const nameOf = file => file.replace(/\.[^.]+$/, "");
const fileAt = path => {
  const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
  file.initWithPath(path);
  return file;
};
const ownFolder = () => PathUtils.join(PathUtils.profileDir, "core-wallpapers");
const ownPath = file => PathUtils.join(ownFolder(), file);

function edits() {
  let saved = {};
  try {
    saved = JSON.parse(Services.prefs.getStringPref(PACK_EDITS, "") || "{}");
  } catch (e) {
    console.error(e);
  }
  return { added: saved.added ?? [], hidden: saved.hidden ?? [] };
}
const save = value => Services.prefs.setStringPref(PACK_EDITS, JSON.stringify(value));

let folderCache = null;
/** MYRA's pack: a folder of pictures (4.30 recording; "~" is your home), or the built-in one. */
function pack() {
  try {
    let path = Services.prefs.getStringPref(FOLDER, "").trim();
    if (path.startsWith("~/")) {
      path = PathUtils.join(Services.dirsvc.get("Home", Ci.nsIFile).path, ...path.slice(2).split("/"));
    }
    const dir = path && fileAt(path);
    if (dir && dir.exists() && dir.isDirectory()) {
      const stamp = path + "|" + dir.lastModifiedTime;
      if (folderCache?.stamp != stamp) {
        const list = [...dir.directoryEntries]
          .filter(file => file.isFile() && PICTURE.test(file.leafName) && !file.leafName.startsWith("."))
          .map(file => ({ name: nameOf(file.leafName), url: Services.io.newFileURI(file).spec }))
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        folderCache = { stamp, list };
      }
      if (folderCache.list.length) {
        return folderCache.list;
      }
    }
  } catch (e) {
    console.error("MYRA wallpaper pack:", e);
  }
  return BUILT_IN;
}

export const CoreWallpapers = {
  /** [{ name, url }], never empty. */
  list() {
    const { added, hidden } = edits();
    const own = added
      .map(file => [file, fileAt(ownPath(file))])
      .filter(([, file]) => file.exists())
      .map(([name, file]) => ({ name: nameOf(name), url: Services.io.newFileURI(file).spec, own: name }));
    const all = [...pack().filter(p => !hidden.includes(p.url)), ...own];
    return all.length ? all : pack();
  },

  /** Copies pictures (paths) into the pack, after the others. */
  async add(paths) {
    const files = [];
    await IOUtils.makeDirectory(ownFolder(), { ignoreExisting: true });
    for (const path of paths) {
      const leaf = PathUtils.filename(path);
      let file = leaf;
      for (let n = 2; await IOUtils.exists(ownPath(file)); n++) {
        file = leaf.replace(/(\.[^.]+)$/, ` ${n}$1`);
      }
      await IOUtils.copy(path, ownPath(file));
      files.push(file);
    }
    const { added, hidden } = edits();
    save({ added: [...added, ...files], hidden });
  },

  async remove(picture) {
    const { added, hidden } = edits();
    if (picture.own) {
      save({ added: added.filter(file => file != picture.own), hidden });
      await IOUtils.remove(ownPath(picture.own), { ignoreAbsent: true });
    } else {
      save({ added, hidden: [...hidden, picture.url] });
    }
  },

  /** Are some of MYRA's pictures hidden? */
  hasHidden: () => pack().some(p => edits().hidden.includes(p.url)),
  /** Brings MYRA's own pictures back; yours stay. */
  restore: () => save({ added: edits().added, hidden: [] }),
};
