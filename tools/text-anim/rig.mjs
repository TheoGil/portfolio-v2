// Re-implementation of the motion designer's AE rig, whose effect expressions
// are not exported by Bodymovin (settings recovered from the .aep, see aep.mjs
// and rig-expressions.json):
//
//   CC Bend It            Start/End = toComp(null anchor), Bend += bounce expression
//   S&S [1. Orient]       Transform effect, rotation = -Stretch Angle (0 here)
//   Bulge                 height = clamp(curve - squash * autoBulge, -4, 4)
//                         center = sourceRect center, radius = max(w, h) * 0.75 (min 50)
//   S&S [3. Deform...]    Transform effect: scale about the pin point
//                         scaleY = s >= 0 ? 1 + s : 1 / (1 + |s|), scaleX = 1/scaleY (volume 100%)
//   Squash & Stretch      slider += bounce expression
//
// Effect point values are comp-space expressions; AE uses them as the matching
// layer-space points, so everything below happens in layer space.
import { readFileSync } from "node:fs";
import { valueAt, scalar, layerMatrix, apply } from "./lottie.mjs";
import { bbox, flatten } from "./geometry.mjs";

const RIG = JSON.parse(readFileSync(new URL("./rig-expressions.json", import.meta.url), "utf8"));

// Slider/angle controls of the rig, in the order they appear in the effect stack.
const CONTROLS = ["squash", "stretchAngle", "volume", "pin", "curve", "autoBulge", "lean", "leanAngle"];

const FPS = 30;

// AE velocityAtTime (units per second) of a keyframed 1D property.
function velocity(prop, f) {
  const h = 0.01;
  return ((scalar(valueAt(prop, f + h)) - scalar(valueAt(prop, f - h))) / (2 * h)) * FPS;
}

// Index of the most recent keyframe at or before f (-1 if none), like the
// expressions' `nearestKey(time).index` + `if (key(n).time > time) n--`.
function lastKey(prop, f) {
  if (prop.a !== 1) return -1;
  let n = -1;
  prop.k.forEach((k, i) => { if (k.t <= f) n = i; });
  return n;
}

// The designer's bounce expressions ("Universal Inertial Bounce", "... with
// Hard Stop", "Zero-Jitter Hard-Stop Jelly Bounce") all boil down to:
//   value + v * amp * sin(2π freq t) / e^(decay t)
// with v the velocity just before the last keyframe, and an optional cutoff
// once the envelope |v| * amp / e^(decay t) drops below `threshold`.
export function bounce(prop, f, { amp, freq, decay, delay = 0, threshold }) {
  const value = scalar(valueAt(prop, f));
  const n = lastKey(prop, f);
  if (n < 0) return value;
  const t = (f - prop.k[n].t) / FPS - delay;
  if (t <= 0) return value;
  const v = velocity(prop, prop.k[n].t - 0.1);
  const expD = Math.exp(decay * t);
  if (threshold !== undefined && (Math.abs(v) * amp) / expD < threshold) return value;
  return value + (v * amp * Math.sin(freq * 2 * Math.PI * t)) / expD;
}

export function rigParams(layer, f) {
  const ef = layer.ef ?? [];
  const start = ef.findIndex((e) => e.nm === "Slider Control");
  if (start < 0) return null;
  const settings = RIG[layer.nm] ?? {};
  const read = (prop, expression) => (expression ? bounce(prop, f, expression) : scalar(valueAt(prop, f)));
  const out = {};
  CONTROLS.forEach((name, i) => (out[name] = read(ef[start + i].ef[0].v, name === "squash" && settings.squashExpression)));
  const bend = ef.find((e) => e.nm === "CC Bend It");
  if (bend) out.bend = read(bend.ef.find((p) => p.nm === "Bend").v, settings.bend?.expression);
  return out;
}

// Inverse of an affine matrix.
function inv([a, b, c, d, e, f]) {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

// Position of a null in the given layer's space, at frame f.
export function nullInLayerSpace(lot, nullLayer, layer, f) {
  const comp = apply(layerMatrix(lot, nullLayer, f), [0, 0]);
  return apply(inv(layerMatrix(lot, layer, f)), comp);
}

// CC Bend It: Start stays fixed, the Start->End segment becomes an arc whose
// tangent turns by bend * 1.8 degrees (100 = half turn), arc length preserved.
// Points past End continue straight along the last tangent; points before
// Start are left untouched.
export function ccBendIt(start, end, bend) {
  const ax = [end[0] - start[0], end[1] - start[1]];
  const L = Math.hypot(ax[0], ax[1]);
  const u = [ax[0] / L, ax[1] / L];
  const n = [-u[1], u[0]];
  const theta = (bend * 1.8 * Math.PI) / 180;
  if (Math.abs(theta) < 1e-6) return (p) => p;
  const R = L / theta;
  return (P) => {
    const d = [P[0] - start[0], P[1] - start[1]];
    const s = d[0] * u[0] + d[1] * u[1];
    if (s < 0) return P;
    const w = d[0] * n[0] + d[1] * n[1];
    const phi = s > L ? theta : (theta * s) / L;
    const extra = s > L ? s - L : 0;
    const cos = Math.cos(phi), sin = Math.sin(phi);
    const t = [cos * u[0] + sin * n[0], cos * u[1] + sin * n[1]];
    const nn = [-sin * u[0] + cos * n[0], -sin * u[1] + cos * n[1]];
    return [
      start[0] + R * sin * u[0] + R * (1 - cos) * n[0] + extra * t[0] + w * nn[0],
      start[1] + R * sin * u[1] + R * (1 - cos) * n[1] + extra * t[1] + w * nn[1],
    ];
  };
}

// AE Bulge, approximated as a forward radial displacement of the vertices.
// Falloff profile and strength fitted against the video (T layer).
export const BULGE = { k: 0.35, profile: (r) => (1 - r) ** 2 };
export function bulge(center, radius, height) {
  if (Math.abs(height) < 1e-6) return (p) => p;
  return (P) => {
    const dx = P[0] - center[0], dy = P[1] - center[1];
    const r = Math.hypot(dx, dy) / radius;
    if (r >= 1) return P;
    const f = 1 + BULGE.k * height * BULGE.profile(r);
    return [center[0] + dx * f, center[1] + dy * f];
  };
}

// Horizontal position of the squash pin. The expression uses the sourceRect
// center, but the video matches better with the layer anchor x (only differs
// for the E, whose baked path is asymmetric while it lands: +0.3 pt avg IoU,
// worst frame 82% -> 89%). Empirical.
export const PIN = { mode: "anchorX" };

export function squashScale(squash, volume) {
  const s = squash / 100;
  const sy = s >= 0 ? 1 + s : 1 / (1 + Math.abs(s));
  const sx = 1 + (1 / sy - 1) * (volume / 100);
  return [sx, sy];
}

/**
 * Layer-space deformation of the whole rig at frame f, or null if the layer
 * has no rig. `restCubics` is the undeformed layer-space path (sourceRectAtTime).
 */
export function rigDeform(lot, layer, f, restCubics) {
  const p = rigParams(layer, f);
  if (!p) return null;
  const steps = [];
  const bendNulls = RIG[layer.nm]?.bend;
  if (p.bend !== undefined && bendNulls) {
    // the nulls are children of the layer
    const find = (nm) => lot.data.layers.find((l) => l.nm === nm && l.parent === layer.ind);
    const start = nullInLayerSpace(lot, find(bendNulls.start), layer, f);
    const end = nullInLayerSpace(lot, find(bendNulls.end), layer, f);
    steps.push(ccBendIt(start, end, p.bend));
  }
  if (p.stretchAngle || p.lean) throw new Error(`${layer.nm}: stretch/lean angles not implemented`);
  const b = bbox(flatten(restCubics, 6));
  const w = b.x1 - b.x0, h = b.y1 - b.y0;
  const center = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  const pins = [center, [center[0], b.y1], [center[0], b.y0], [b.x0, center[1]], [b.x1, center[1]]];
  let pin = pins[Math.round(p.pin)] ?? center;
  const a = valueAt(layer.ks.a, f);
  if (PIN.mode === "anchorX") pin = [a[0], pin[1]];
  if (PIN.mode === "anchor") pin = [a[0], a[1]];
  const height = Math.max(-4, Math.min(4, p.curve / 100 - (p.squash / 100) * (p.autoBulge / 100)));
  steps.push(bulge(center, Math.max(Math.max(w, h) * 0.75, 50), height));
  const [sx, sy] = squashScale(p.squash, p.volume);
  steps.push((P) => [pin[0] + (P[0] - pin[0]) * sx, pin[1] + (P[1] - pin[1]) * sy]);
  return (P) => steps.reduce((q, fn) => fn(q), P);
}
