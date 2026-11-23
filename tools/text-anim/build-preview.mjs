// Writes tools/text-anim/preview/frames.json: per frame, per glyph SVG paths
// (fills + matte holes), raw Lottie vs re-implemented rig, for preview.html.
// usage: node tools/text-anim/build-preview.mjs
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import { GLYPHS, renderGlyph, W, H, FPS, LAST_FRAME } from "./scene.mjs";
import { cubicsToD, flatten, bbox } from "./geometry.mjs";

const FIRST = Math.min(...GLYPHS.flatMap((g) => g.layers.map((l) => l.ip)));
const FLOOR_Y = 573; // only used to crop the view (letters emerge from below)

const d = (paths) => paths.map((cu) => cubicsToD(cu)).join("");
const frames = [];
const pts = [];
for (let f = FIRST; f <= LAST_FRAME; f++) {
  const frame = { f, rig: {}, raw: {} };
  for (const g of GLYPHS) {
    for (const [key, opts] of [["rig", {}], ["raw", { rig: false }]]) {
      const { fills, holes } = renderGlyph(g, f, opts);
      frame[key][g.id] = { fill: d(fills), hole: d(holes) };
      for (const cu of fills) pts.push(...flatten(cu, 2).filter(([, y]) => y < FLOOR_Y));
    }
  }
  frames.push(frame);
}
const b = bbox(pts);
const m = 30;
const view = [b.x0 - m, b.y0 - m, b.x1 - b.x0 + 2 * m, Math.min(H, FLOOR_Y + m) - b.y0 + m].map(Math.round);

mkdirSync(new URL("./preview/", import.meta.url), { recursive: true });
rmSync(new URL("./preview/t-frames.json", import.meta.url), { force: true });
const out = new URL("./preview/frames.json", import.meta.url);
writeFileSync(out, JSON.stringify({ fps: FPS, comp: [W, H], view, first: FIRST, last: LAST_FRAME, glyphs: GLYPHS.map((g) => g.id), frames }));
console.log("wrote", out.pathname, "view", view.join(" "));
