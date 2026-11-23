// Compares each glyph rendered from the Lottie data (raw, and with the
// re-implemented AE rig) against the AE video render, frame by frame (IoU).
// usage: node tools/text-anim/fit.mjs [T|H|E|O ...]
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { GLYPHS, renderGlyph, firstFrame, W, H, LAST_FRAME } from "./scene.mjs";
import { flatten, rasterize, bbox } from "./geometry.mjs";

export function videoFrames(file = fileURLToPath(new URL("./Hero_Text_5.webm", import.meta.url))) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "gray", "-"], { maxBuffer: 1 << 30 });
  if (r.status) throw new Error(r.stderr.toString());
  return (f) => r.stdout.subarray(f * W * H, (f + 1) * W * H);
}

// Dark video pixels of the window, keeping only the connected blobs that touch
// the rendered glyph (so that neighbour letters flying around don't count).
function videoMask(frame, win, rendered, others) {
  const dark = new Uint8Array(win.w * win.h);
  for (let y = 0; y < win.h; y++)
    for (let x = 0; x < win.w; x++) dark[y * win.w + x] = frame[(win.y0 + y) * W + win.x0 + x] < 128 && !others[y * win.w + x] ? 1 : 0;
  const keep = new Uint8Array(dark.length);
  const stack = [];
  for (let i = 0; i < dark.length; i++) if (dark[i] && rendered[i]) { keep[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), x = i % win.w;
    for (const j of [i - 1, i + 1, i - win.w, i + win.w]) {
      if (j < 0 || j >= dark.length || (j === i - 1 && x === 0) || (j === i + 1 && x === win.w - 1)) continue;
      if (dark[j] && !keep[j]) { keep[j] = 1; stack.push(j); }
    }
  }
  return keep;
}

function union(paths, win) {
  const mask = new Uint8Array(win.w * win.h);
  for (const cu of paths) rasterize([flatten(cu)], win).forEach((v, i) => (mask[i] |= v));
  return mask;
}

function glyphMask({ fills, holes }, win) {
  const mask = union(fills, win);
  const hole = union(holes, win);
  for (let i = 0; i < mask.length; i++) mask[i] &= 1 - hole[i];
  return mask;
}

function dilate(mask, win, r) {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < win.h; y++)
    for (let x = 0; x < win.w; x++) {
      if (!mask[y * win.w + x]) continue;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const X = x + dx, Y = y + dy;
          if (X >= 0 && Y >= 0 && X < win.w && Y < win.h) out[Y * win.w + X] = 1;
        }
    }
  return out;
}

// `others`: the other glyphs at the same frame, removed from the video so that
// letters touching each other don't pollute the score.
export function iou(glyph, frame, others = []) {
  const { fills } = glyph;
  if (!fills.length) return 1;
  const b = bbox(fills.flatMap((cu) => flatten(cu, 4)));
  const m = 50;
  const win = { x0: Math.max(0, Math.floor(b.x0 - m)), y0: Math.max(0, Math.floor(b.y0 - m)) };
  win.w = Math.max(1, Math.min(W, Math.ceil(b.x1 + m)) - win.x0);
  win.h = Math.max(1, Math.min(H, Math.ceil(b.y1 + m)) - win.y0);
  const mask = glyphMask(glyph, win);
  const otherMask = new Uint8Array(mask.length);
  for (const o of others) glyphMask(o, win).forEach((v, i) => (otherMask[i] |= v));
  const video = videoMask(frame, win, mask, dilate(otherMask, win, 2));
  let inter = 0, uni = 0;
  for (let i = 0; i < mask.length; i++) {
    if (video[i] && mask[i]) inter++;
    if (video[i] || mask[i]) uni++;
  }
  return uni ? inter / uni : 1;
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("tools/text-anim/fit.mjs")) {
  const ids = process.argv.slice(2);
  const frameAt = videoFrames();
  for (const glyph of GLYPHS.filter((g) => !ids.length || ids.includes(g.id))) {
    const frames = [];
    for (let f = firstFrame(glyph); f <= LAST_FRAME; f++) frames.push(f);
    console.log(`\n=== ${glyph.id}`);
    for (const [name, opts] of [["raw lottie", { rig: false }], ["with rig", {}]]) {
      const others = (f) => GLYPHS.filter((g) => g !== glyph).map((g) => renderGlyph(g, f));
      const scores = frames.map((f) => iou(renderGlyph(glyph, f, opts), frameAt(f), others(f)));
      const avg = scores.reduce((a, b) => a + b) / scores.length;
      console.log(name.padEnd(11), "avg", (avg * 100).toFixed(1), "min", (Math.min(...scores) * 100).toFixed(1));
      for (let i = 0; i < frames.length; i += 16)
        console.log("  ", frames.slice(i, i + 16).map((f, j) => `${f}:${(scores[i + j] * 100).toFixed(0)}`).join(" "));
    }
  }
}
