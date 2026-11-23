// The "Théo" scene: which Lottie layers make each glyph, and how to render
// them (raw Lottie data, or with the re-implemented AE rig) in comp space.
import { loadLottie, layerMatrix, transformMatrix, valueAt, mul, I } from "./lottie.mjs";
import { toCubics, subdivide, subdivideFixed, mapCubics, transformCubics } from "./geometry.mjs";
import { rigDeform } from "./rig.mjs";

export const lot = loadLottie(new URL("./Text Animation.json", import.meta.url));
export const [W, H] = [lot.data.w, lot.data.h];
export const FPS = lot.data.fr;
export const LAST_FRAME = lot.data.op - 1;

const byName = (nm, pred = () => true) => lot.data.layers.find((l) => l.nm === nm && pred(l));

// Bodymovin export fix: the landing keyframes have a linear incoming side in AE
// (the letter hits the floor at full speed, the squash takes over), but were
// exported with a zero arrival speed (i.y = 1). Measured against the video,
// AE's progress matches cubic-bezier(1, 0, 0.833, 0.833) almost exactly.
export const LINEAR_IN_FIXES = [
  ["T", "p", 23],
  ["H", "p", 32],
  ["E", "p", 41],
  ["E", "r", 42],
];
for (const [nm, prop, t] of LINEAR_IN_FIXES) {
  const k = byName(nm).ks[prop].k.find((k) => k.t === t);
  k.i = { x: 0.833, y: 0.833 };
}
const E = byName("E");
const O = byName("Path 1", (l) => l.tp != null); // outer ellipse, matted by the inner one

// Each glyph = visible layers. Track mattes (all "alpha inverted" here) are
// rendered as holes: the floor rectangle for T/H, the counter for the O.
export const GLYPHS = [
  { id: "T", layers: [byName("T")] },
  { id: "H", layers: [byName("H")] },
  { id: "E", layers: [E, byName("Path 2", (l) => l.parent === E.ind)] }, // E + accent
  { id: "O", layers: [O] },
];

function rectCubics(rc, f) {
  const [cx, cy] = valueAt(rc.p, f), [w, h] = valueAt(rc.s, f);
  const pts = [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]];
  return pts.map((p, i) => {
    const q = pts[(i + 1) % 4];
    return [p, p, q, q];
  });
}

// All paths of a shape layer, in layer space (group transforms applied).
export function layerPaths(layer, f) {
  const out = [];
  const walk = (items, m) => {
    const tr = items.find((s) => s.ty === "tr");
    const gm = tr ? mul(m, transformMatrix(tr, f)) : m;
    for (const s of items) {
      if (s.ty === "gr") walk(s.it, gm);
      else if (s.ty === "sh") out.push(transformCubics(toCubics(valueAt(s.ks, f)), gm));
      else if (s.ty === "rc") out.push(transformCubics(rectCubics(s, f), gm));
    }
  };
  walk(layer.shapes ?? [], I);
  return out;
}

export const visible = (layer, f) => f >= layer.ip && f < layer.op;

// Paths of one layer in comp space. `rig: false` = raw Lottie data.
// `counts` (per path, per cubic) = fixed subdivision instead of adaptive.
// `layerSpace: true` = skip the layer transform.
export function renderLayer(layer, f, { rig = true, counts, layerSpace = false } = {}) {
  if (!visible(layer, f)) return [];
  let paths = layerPaths(layer, f);
  const deform = rig && rigDeform(lot, layer, f, paths.flat());
  if (counts) paths = paths.map((cu, i) => subdivideFixed(cu, counts[i]));
  else if (deform) paths = paths.map((cu) => subdivide(cu, 8));
  if (deform) paths = paths.map((cu) => mapCubics(cu, deform));
  if (layerSpace) return paths;
  const m = layerMatrix(lot, layer, f);
  return paths.map((cu) => transformCubics(cu, m));
}

// Glyph at frame f: { fills: [cubics], holes: [cubics] } in comp space.
export function renderGlyph(glyph, f, opts) {
  const fills = [], holes = [];
  for (const layer of glyph.layers) {
    const paths = renderLayer(layer, f, opts);
    if (!paths.length) continue;
    fills.push(...paths);
    if (layer.tt) holes.push(...renderLayer(lot.byInd.get(layer.tp), f, opts));
  }
  return { fills, holes };
}

export const firstFrame = (glyph) => Math.min(...glyph.layers.map((l) => l.ip));
