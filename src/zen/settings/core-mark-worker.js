/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Draws the turning mark of Settings (runCoreMark in core-settings-window.js) on its
 * own thread. The first message brings the canvas and the mark; every message
 * brings the view: size, pixel ratio, colour, light mode.
 */
"use strict";

const CELL_W = 7.4;
const CELL_H = 11;
// Letters on a grid: 30 pictures a second look the same as 120.
const PAUSE = 25;

const seed = Array.from({ length: 4000 }, () => Math.random());
const shape = new OffscreenCanvas(1, 1);
const shapeCtx = shape.getContext("2d", { willReadFrequently: true });
let ctx, mark, path, glyphs, quiet, view;
let cols = 1;
let rows = 1;
let turn = 0.6;
let last = 0;
let waiting = false;

function resize({ width, height, dpr }) {
  ctx.canvas.width = Math.max(1, width * dpr);
  ctx.canvas.height = Math.max(1, height * dpr);
  cols = shape.width = Math.max(1, Math.floor(width / CELL_W));
  rows = shape.height = Math.max(1, Math.floor(height / CELL_H));
}

function draw() {
  const { width, height, dpr, ink, lightMode } = view;
  const c = Math.cos(turn * 1.1);
  shapeCtx.clearRect(0, 0, cols, rows);
  shapeCtx.save();
  const s = Math.min(cols * CELL_W, rows * CELL_H) * 0.33;
  shapeCtx.translate(cols / 2, rows / 2);
  shapeCtx.scale((s / CELL_W) * c, s / CELL_H);
  shapeCtx.scale(2 / mark.h, 2 / mark.h);
  shapeCtx.translate(-mark.w / 2, -mark.h / 2);
  shapeCtx.fillStyle = "#fff";
  shapeCtx.fill(path);
  shapeCtx.restore();
  const px = shapeCtx.getImageData(0, 0, cols, rows).data;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.font = `500 ${CELL_H - 1}px "SF Mono", ui-monospace, Menlo, monospace`;
  ctx.textBaseline = "top";
  const ox = (width - cols * CELL_W) / 2;
  const oy = (height - rows * CELL_H) / 2;
  const light = 0.55 + 0.45 * Math.abs(c);
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const i = r * cols + k;
      const v = px[i * 4 + 3] / 255;
      const n = seed[i % seed.length];
      if (v > 0.15) {
        ctx.fillStyle = ink;
        ctx.globalAlpha = (0.35 + 0.65 * v) * light;
        ctx.fillText(glyphs[Math.floor((n * 97 + turn * 6 + k * 0.3) % glyphs.length)], ox + k * CELL_W, oy + r * CELL_H);
        ctx.globalAlpha = 1;
      } else if (n < 0.035) {
        ctx.fillStyle = lightMode ? "rgba(0, 0, 0, .14)" : "rgba(255, 255, 255, .12)";
        ctx.fillText(n < 0.017 ? "0" : "1", ox + k * CELL_W, oy + r * CELL_H);
      }
    }
  }
}

/** The next picture; none while the mark is hidden (another card look). */
function next() {
  if (quiet || waiting || !view.width || !view.height) {
    return;
  }
  waiting = true;
  setTimeout(
    () =>
      requestAnimationFrame(now => {
        waiting = false;
        // By the clock, so it turns as fast on every screen.
        turn += Math.min(100, now - last) * 0.00144;
        last = now;
        draw();
        next();
      }),
    PAUSE
  );
}

onmessage = ({ data }) => {
  if (data.canvas) {
    ({ mark, glyphs, quiet } = data);
    path = new Path2D(mark.d);
    ctx = data.canvas.getContext("2d");
  }
  const old = view;
  view = data.view;
  if (old?.width != view.width || old?.height != view.height || old?.dpr != view.dpr) {
    resize(view);
  }
  draw();
  next();
};
