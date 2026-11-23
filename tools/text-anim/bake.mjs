// Bakes the "Théo" animation (Lottie data + re-implemented AE rig) into the
// compact data file used by the site: src/its-a-me.data.json
//
//   node tools/text-anim/bake.mjs            write the data file
//   node tools/text-anim/bake.mjs --check    also decode it back and score it against the video
//
// Format (decoded by src/its-a-me.ts):
// - one SVG path per glyph, made of parts (E + accent, O outer + inner counter);
//   fills and counters have opposite orientations (default nonzero fill rule);
// - a part = one Lottie layer, sampled at every frame (30 fps) from `from`,
//   `count` frames (then holds its last frame);
// - `points`: path points in layer space, after the rig deformation, with a
//   fixed topology (`cubics` per subpath) so frames can be interpolated:
//   p0, then c1 c2 p1 for each cubic (the closing p1 = p0 is skipped);
// - `transforms`: layer to comp transform per frame: x, y, rotation, scale x, scale y;
// - `cuts` (optional): frames k where the animation jumps before k + 1, the
//   runtime holds frame k instead of interpolating;
// - all values are integers (see SCALE) stored as frame-to-frame deltas.
import { writeFileSync } from "node:fs";
import { gzipSync, brotliCompressSync } from "node:zlib";
import { GLYPHS, lot, layerPaths, renderLayer, FPS, LAST_FRAME } from "./scene.mjs";
import { cubicLength, signedArea, reverseCubics, transformCubics, flatten, bbox, toCubics } from "./geometry.mjs";
import { transformMatrix, layerMatrix, mul, apply, valueAt } from "./lottie.mjs";

/** Max length (comp units) of a subdivided cubic, so that bends stay smooth. */
const MAX_SEG = 40;
/** Integer scales: points & translations in 1/2 comp unit (~0.5px at the largest size), rotation in 1/100 deg, scale in 1/10000. */
const SCALE = { point: 2, rotation: 100, scale: 10000 };

/** Marsipan metrics, measured in the browser (line-height: 1). */
const FONT = { capHeight: 0.703125, baselineFromTop: 0.863, advanceTHEO: 2.445 };

const OUT = new URL("../../src/its-a-me.data.json", import.meta.url);

// --- glyph parts -------------------------------------------------------------

// Track mattes are all "alpha inverted". A rectangle matte (the floor the T and
// H emerge from) becomes a static clip polygon; a shape matte (the O counter)
// becomes a hole part.
function glyphSetup(glyph) {
  const parts = [];
  let clip = null;
  for (const layer of glyph.layers) {
    parts.push({ layer, hole: false });
    if (!layer.tt) continue;
    if (layer.tt !== 2) throw new Error(`${layer.nm}: only inverted alpha mattes are supported`);
    const matte = lot.byInd.get(layer.tp);
    const rect = matte.shapes?.[0]?.it?.find((s) => s.ty === "rc");
    if (rect) clip = rectCorners(matte, rect);
    else parts.push({ layer: matte, hole: true });
  }
  return { parts, clip };
}

function rectCorners(matte, rect) {
  const group = matte.shapes[0].it;
  const m = mul(layerMatrix(lot, matte, 0), transformMatrix(group.find((s) => s.ty === "tr"), 0));
  const [cx, cy] = valueAt(rect.p, 0), [w, h] = valueAt(rect.s, 0);
  return [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]].map((p) => apply(m, p));
}

// --- per part frames -----------------------------------------------------------

// [x, y, rotation (deg), scale x, scale y] from an affine matrix without skew.
function decompose([a, b, c, d, e, f]) {
  const sx = Math.hypot(a, b);
  const r = Math.atan2(b, a);
  const sy = (a * d - b * c) / sx;
  if (Math.abs(c + sy * Math.sin(r)) > 1e-4 || Math.abs(d - sy * Math.cos(r)) > 1e-4) throw new Error("skewed layer transform");
  return [e, f, (r * 180) / Math.PI, sx, sy];
}

function bakePart({ layer, hole }, start) {
  const from = Math.max(start, layer.ip);
  const to = Math.min(LAST_FRAME, layer.op - 1);

  // fixed subdivision: longest occurrence of each cubic over the frames
  const counts = layerPaths(layer, from).map((cu) => cu.map(() => 1));
  for (let f = from; f <= to; f++) {
    const s = Math.hypot(...layerMatrix(lot, layer, f).slice(0, 2));
    layerPaths(layer, f).forEach((cu, i) =>
      cu.forEach((c, j) => (counts[i][j] = Math.max(counts[i][j], Math.ceil((cubicLength(c) * s) / MAX_SEG)))));
  }

  let reverse = null, sizes = null, prevRotation = null;
  const local = [], decomposed = [];
  const orient = (paths) => paths.map((cu, i) => (reverse[i] ? reverseCubics(cu) : cu));
  for (let f = from; f <= to; f++) {
    const m = layerMatrix(lot, layer, f);
    let paths = renderLayer(layer, f, { counts, layerSpace: true });
    // fills: positive area in comp space, counters: negative
    reverse ??= paths.map((cu) => signedArea(transformCubics(cu, m)) > 0 === hole);
    paths = orient(paths);
    sizes ??= paths.map((cu) => cu.length);
    local.push(paths.flatMap(pathPoints));

    const [x, y, r, sx, sy] = decompose(m);
    // unwrap the rotation so that interpolating between frames never spins the long way
    const rotation = prevRotation === null ? r : prevRotation + ((((r - prevRotation) % 360) + 540) % 360) - 180;
    prevRotation = rotation;
    decomposed.push([x, y, rotation, sx, sy]);
  }

  // Frames the runtime must not interpolate from: where the animation cuts
  // (e.g. the O rotation jumps 169° -> 30° between two keyframes 0.001 frame
  // apart), interpolating would show shapes that never exist. Detected by
  // comparing the interpolated midpoint with the actual render.
  const cuts = [];
  for (let k = 0; k + 1 < local.length; k++) {
    const actual = orient(renderLayer(layer, from + k + 0.5, { counts })).flatMap(pathPoints);
    const lerped = lerpFrame(local, decomposed, k, 0.5);
    let err = 0;
    for (let i = 0; i < actual.length; i += 2) err = Math.max(err, Math.hypot(actual[i] - lerped[i], actual[i + 1] - lerped[i + 1]));
    if (process.env.CUT_DEBUG && err > 1) console.log(`    ${layer.nm} ${from + k}->${from + k + 1}: midpoint error ${err.toFixed(1)}`);
    if (err > CUT_THRESHOLD) cuts.push(from + k);
  }

  const points = local.map((fr) => fr.map((v) => Math.round(v * SCALE.point)));
  const transforms = decomposed.map(([x, y, r, sx, sy]) => [
    Math.round(x * SCALE.point), Math.round(y * SCALE.point), Math.round(r * SCALE.rotation),
    Math.round(sx * SCALE.scale), Math.round(sy * SCALE.scale),
  ]);
  // drop trailing frames identical to the last one (the part is at rest)
  const same = (a, b) => a.every((v, i) => v === b[i]);
  while (points.length > 1 && same(points.at(-1), points.at(-2)) && same(transforms.at(-1), transforms.at(-2))) {
    points.pop();
    transforms.pop();
  }
  const part = { from, count: points.length, cubics: sizes, points: deltas(points), transforms: deltas(transforms) };
  if (cuts.length) part.cuts = cuts;
  return part;
}

/**
 * Max distance (comp units) between interpolated and actual midpoints before a
 * transition counts as a cut. Real cuts are in the hundreds (O: 220-270), fast
 * curved motion stays under ~50 (and is fine to interpolate).
 */
const CUT_THRESHOLD = 100;

// Comp space points between frames k and k + 1, like the runtime does.
function lerpFrame(local, decomposed, k, a) {
  const lerp = (u, v) => u + (v - u) * a;
  const [x, y, r, sx, sy] = decomposed[k].map((v, i) => lerp(v, decomposed[k + 1][i]));
  const rad = (r * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
  const out = [];
  for (let i = 0; i < local[k].length; i += 2) {
    const lx = lerp(local[k][i], local[k + 1][i]), ly = lerp(local[k][i + 1], local[k + 1][i + 1]);
    out.push(x + cos * sx * lx - sin * sy * ly, y + sin * sx * lx + cos * sy * ly);
  }
  return out;
}

// p0, then c1 c2 p1 for each cubic (the closing p1 = p0 is skipped), flat [x, y, ...]
function pathPoints(cubics) {
  const pts = [cubics[0][0]];
  cubics.forEach(([, c1, c2, p1], i) => pts.push(c1, c2, ...(i < cubics.length - 1 ? [p1] : [])));
  return pts.flat();
}

const deltas = (frames) => frames.flatMap((fr, k) => (k ? fr.map((v, i) => v - frames[k - 1][i]) : fr));

// --- layout: fit the final word in the box of the text it replaces --------------

function layout(glyphs) {
  const T = GLYPHS.find((g) => g.id === "T").layers[0];
  const tBox = bbox(flatten(renderLayer(T, LAST_FRAME)[0], 8));
  const em = (tBox.y1 - tBox.y0) / FONT.capHeight;
  const baseline = tBox.y1;
  const ink = bbox(glyphs.flatMap((g) => g.parts.filter((p) => !p.hole).flatMap((p) => renderLayer(p.layer, LAST_FRAME).flatMap((cu) => flatten(cu, 8)))));
  const width = FONT.advanceTHEO * em;
  const cx = (ink.x0 + ink.x1) / 2;
  return {
    viewBox: [cx - width / 2, baseline - FONT.baselineFromTop * em, width, em].map((v) => +v.toFixed(2)),
    inkWidthEm: (ink.x1 - ink.x0) / em,
  };
}

// --- main ---------------------------------------------------------------------

const start = Math.min(...GLYPHS.flatMap((g) => g.layers.map((l) => l.ip)));
const glyphs = GLYPHS.map((g) => ({ id: g.id, ...glyphSetup(g) }));
const lay = layout(glyphs);

const data = {
  fps: FPS,
  start,
  end: LAST_FRAME,
  scale: SCALE,
  viewBox: lay.viewBox,
  glyphs: glyphs.map(({ id, parts, clip }) => ({
    id,
    clip: clip && clip.flat().map((v) => +v.toFixed(1)),
    parts: parts.map((p) => bakePart(p, start)),
  })),
};

// sanity check: the O counter must stay inside the outer ellipse (nonzero fill)
for (const g of glyphs) {
  const outer = g.parts.find((p) => !p.hole), inner = g.parts.find((p) => p.hole);
  if (!inner) continue;
  for (let f = Math.max(start, inner.layer.ip); f <= LAST_FRAME; f++) {
    const o = flatten(renderLayer(outer.layer, f)[0], 6), i = flatten(renderLayer(inner.layer, f)[0], 6);
    if (i.some((p) => !inside(p, o))) console.warn(`warning: ${g.id} counter leaves the outer shape at frame ${f}`);
  }
}
function inside([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    if ((poly[i][1] > y) !== (poly[j][1] > y) && x < ((poly[j][0] - poly[i][0]) * (y - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c;
  return c;
}

const json = JSON.stringify(data);
writeFileSync(OUT, json + "\n");
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(`wrote ${OUT.pathname}`);
console.log(`  raw ${kb(json.length)}, gzip ${kb(gzipSync(json, { level: 9 }).length)}, brotli ${kb(brotliCompressSync(json).length)}`);
console.log(`  viewBox ${data.viewBox.join(" ")} (box ${FONT.advanceTHEO}em × 1em, ink ${lay.inkWidthEm.toFixed(3)}em)`);
for (const g of data.glyphs)
  console.log(`  ${g.id}: ${g.parts.map((p) => `from ${p.from}, ${p.count} frames, ${p.cubics.reduce((a, b) => a + b)} cubics${p.cuts ? `, cuts at ${p.cuts}` : ""}`).join(" | ")}`);

// --- optional: decode (same logic as the runtime) and score against the video ---

if (process.argv.includes("--check")) {
  const { iou, videoFrames } = await import("./fit.mjs");
  const frameAt = videoFrames();
  const decoded = data.glyphs.map((g, gi) => ({
    clip: g.clip,
    parts: g.parts.map((p, pi) => ({ ...decodePart(p), hole: glyphs[gi].parts[pi].hole })),
  }));
  const at = (g, f) => {
    const fills = [], holes = [];
    for (const p of g.parts) if (f >= p.from) (p.hole ? holes : fills).push(...p.frame(f - p.from));
    if (g.clip) {
      const v = [0, 2, 4, 6].map((i) => [g.clip[i], g.clip[i + 1]]);
      holes.push(toCubics({ v, i: v.map(() => [0, 0]), o: v.map(() => [0, 0]), c: true }));
    }
    return { fills, holes };
  };
  decoded.forEach((g, gi) => {
    const s = [];
    for (let f = start; f <= LAST_FRAME; f++) s.push(iou(at(g, f), frameAt(f), decoded.filter((x) => x !== g).map((x) => at(x, f))));
    console.log(`  check ${data.glyphs[gi].id}: avg ${(s.reduce((a, b) => a + b) / s.length * 100).toFixed(2)}%, min ${(Math.min(...s) * 100).toFixed(1)}%`);
  });
}

function decodePart(p) {
  const undelta = (arr, n) => { const out = arr.slice(); for (let i = n; i < out.length; i++) out[i] += out[i - n]; return out; };
  const n = p.points.length / p.count;
  const pts = undelta(p.points, n), tr = undelta(p.transforms, 5);
  return {
    from: p.from,
    frame(k) {
      k = Math.min(k, p.count - 1);
      const [x, y, r, sx, sy] = tr.slice(k * 5, k * 5 + 5);
      const rad = (r / SCALE.rotation) * (Math.PI / 180), cos = Math.cos(rad), sin = Math.sin(rad);
      const m = [cos * sx / SCALE.scale, sin * sx / SCALE.scale, -sin * sy / SCALE.scale, cos * sy / SCALE.scale, x / SCALE.point, y / SCALE.point];
      let o = k * n;
      const pt = () => apply(m, [pts[o++] / SCALE.point, pts[o++] / SCALE.point]);
      return p.cubics.map((nc) => {
        const p0 = pt(), cubics = [];
        let prev = p0;
        for (let c = 0; c < nc; c++) {
          const c1 = pt(), c2 = pt(), p1 = c < nc - 1 ? pt() : p0;
          cubics.push([prev, c1, c2, p1]);
          prev = p1;
        }
        return cubics;
      });
    },
  };
}
