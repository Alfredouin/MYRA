/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The first-run tour's script (core-intro.html). Kept in its own file because
// browser pages may not run scripts written inline.

"use strict";

const { BRAND_NAME } = ChromeUtils.importESModule("chrome://browser/content/zen-components/CoreBrand.sys.mjs");

const $ = id => document.getElementById(id);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const picture = name => `url("chrome://browser/content/zen-components/intro/${name}.jpg")`;

document.title = `Welcome to ${BRAND_NAME}`;
$("name").setAttribute("aria-label", BRAND_NAME);

// "shot" is a picture of the browser; the first and the last step have none.
const STEPS = [
  { title: "Shape the browser around you.", text: "Take a quick look around, or start right away.", next: "Show me around" },
  { title: "Tabs on the side", text: "Favourites stay at the top, open tabs sit below. Each space keeps its own set.", shot: "side" },
  { title: "Or tabs on top", text: "Prefer a row? Switch in Settings, under Layout. Skins change the whole window in one click.", shot: "top", dark: true },
  { title: "Two pages at once", text: "Split View puts them side by side.", keys: "\u2325\u2318V", shot: "split" },
  { title: "Tools, already inside", text: "Ad blocking, dark mode for every site, downloads and more. No extensions needed.", keys: "\u2325\u2318P", shot: "plugins", dark: true },
  { title: "Make it yours", text: "Colours, tabs, menus, the New Tab page: it is all in Settings.", keys: "\u2318,", shot: "settings" },
  { title: "You\u2019re ready.", text: "The web is yours.", next: `Open ${BRAND_NAME}`, dark: true },
];
const LAST = STEPS.length - 1;

const shots = STEPS.map(({ shot }) => {
  const box = document.createElement("div");
  if (shot) {
    box.className = "shot";
    box.style.backgroundImage = picture(shot);
    $("shots").append(box);
  }
  return box;
});
$("dots").append(...STEPS.slice(1, LAST).map(() => document.createElement("i")));

// The mark is 1.2 times the window's height; in the icon it is 78px wide.
$("mark").style.setProperty("--icon", 78 / (1.2 * $("win").clientHeight));

let step = 0;
function show(n) {
  const { title, text, keys, shot, dark, next } = STEPS[n];
  step = n;
  const win = $("win");
  win.classList.toggle("dark", !!dark);
  win.classList.toggle("tour", !!shot);
  win.classList.toggle("wide", !shot);
  win.classList.toggle("last", n == LAST);
  win.style.setProperty("--turn", n);
  shots.forEach((box, i) => {
    box.classList.toggle("on", i == n);
    box.classList.toggle("past", i < n);
  });
  [...$("dots").children].forEach((dot, i) => dot.classList.toggle("on", i == n - 1));

  $("title").textContent = title;
  $("text").textContent = text;
  if (keys) {
    const key = document.createElement("kbd");
    key.textContent = keys;
    $("text").append(" ", key);
  }
  // The new words rise into place.
  const words = $("words");
  words.classList.remove("in");
  void words.offsetWidth;
  words.classList.add("in");

  $("next").textContent = next ?? "Next";
  $("back").hidden = n == 0;
  $("skip").hidden = n == LAST;
}

const forward = () => (step == LAST ? finish() : show(step + 1));
const back = () => step && show(step - 1);

let finished = false;
/** The real browser window appears exactly where this one is, then grows. */
function finish() {
  if (finished) {
    return;
  }
  finished = true;
  Services.prefs.setBoolPref("core.intro.seen", true);
  const r = $("win").getBoundingClientRect();
  window.arguments[0].coreRevealFromIntro({
    x: window.mozInnerScreenX + r.left,
    y: window.mozInnerScreenY + r.top,
    w: r.width,
    h: r.height,
  });
  document.body.classList.add("leaving");
  setTimeout(() => window.close(), 400);
}

$("next").addEventListener("click", forward);
$("back").addEventListener("click", back);
$("skip").addEventListener("click", finish);
addEventListener("keydown", event => {
  const open = $("win").classList.contains("open");
  if (event.key == "Escape") {
    finish();
  } else if (open && event.key == "ArrowRight") {
    forward();
  } else if (open && event.key == "ArrowLeft") {
    back();
  }
});

// The page is a fixed scene: no zooming it.
addEventListener("wheel", event => event.preventDefault(), { passive: false });

addEventListener("load", async () => {
  window.focus();
  // The icon arrives, its mark turns, then it opens into the window.
  await wait(450);
  $("win").classList.add("ready");
  await wait(1000);
  show(0);
  $("win").classList.add("open");
  $("next").focus({ focusVisible: false });
});
