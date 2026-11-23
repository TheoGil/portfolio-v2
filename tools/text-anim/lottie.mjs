// Minimal Lottie evaluator: just what "Text Animation.json" needs
// (bezier easing, spatial position paths, animated shapes, parenting).
import { readFileSync } from "node:fs";

export function loadLottie(path) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  const byInd = new Map(data.layers.map((l) => [l.ind, l]));
  return { data, byInd, layer: (nm) => data.layers.find((l) => l.nm === nm) };
}

// --- easing -----------------------------------------------------------------

const first = (v) => (Array.isArray(v) ? v[0] : v);

function cubicBezierEase(x1, y1, x2, y2, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bx = (t) => 3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t ** 2 * x2 + t ** 3;
  const by = (t) => 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t ** 2 * y2 + t ** 3;
  let lo = 0, hi = 1, t = x;
  for (let i = 0; i < 40; i++) {
    const v = bx(t);
    if (Math.abs(v - x) < 1e-7) break;
    if (v < x) lo = t; else hi = t;
    t = (lo + hi) / 2;
  }
  return by(t);
}

// Debug hook: EASE.override(keyframe, progress) can return a replacement value.
export const EASE = { override: null };

function ease(k, p) {
  const o = EASE.override?.(k, p);
  if (o !== undefined && o !== null) return o;
  if (!k.o || !k.i) return p;
  return cubicBezierEase(first(k.o.x), first(k.o.y), first(k.i.x), first(k.i.y), p);
}

// --- spatial (motion path) interpolation -----------------------------------

const bez = (p0, c1, c2, p1, t) =>
  p0.map((_, d) =>
    (1 - t) ** 3 * p0[d] + 3 * (1 - t) ** 2 * t * c1[d] + 3 * (1 - t) * t ** 2 * c2[d] + t ** 3 * p1[d]);

function spatial(s0, s1, to, ti, e) {
  const c1 = s0.map((v, d) => v + to[d]);
  const c2 = s1.map((v, d) => v + ti[d]);
  // arc-length parametrisation, like lottie-web
  const N = 150, pts = [s0], len = [0];
  for (let i = 1; i <= N; i++) {
    const p = bez(s0, c1, c2, s1, i / N);
    len.push(len[i - 1] + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]));
    pts.push(p);
  }
  const target = e * len[N];
  let i = 1;
  while (i < N && len[i] < target) i++;
  const f = (target - len[i - 1]) / (len[i] - len[i - 1] || 1);
  return pts[i - 1].map((v, d) => v + (pts[i][d] - v) * f);
}

// --- generic property -------------------------------------------------------

const lerp = (a, b, t) => a + (b - a) * t;

function lerpValue(a, b, t) {
  if (typeof a === "number") return lerp(a, b, t);
  if (Array.isArray(a)) return a.map((v, i) => lerpValue(v, b[i], t));
  // shape {v,i,o,c}
  return { c: a.c, v: lerpValue(a.v, b.v, t), i: lerpValue(a.i, b.i, t), o: lerpValue(a.o, b.o, t) };
}

export function valueAt(prop, f) {
  if (prop.a !== 1) return prop.k;
  const ks = prop.k;
  const unwrap = (s) => (Array.isArray(s) && s.length === 1 && typeof s[0] === "object" ? s[0] : s);
  if (f <= ks[0].t) return unwrap(ks[0].s);
  for (let n = 0; n < ks.length - 1; n++) {
    const k = ks[n], k1 = ks[n + 1];
    if (f >= k1.t) continue;
    const s0 = unwrap(k.s), s1 = unwrap(k1.s ?? k.e);
    if (k.h) return s0;
    const e = ease(k, (f - k.t) / (k1.t - k.t));
    const isSpatial = k.to && k.ti && (k.to.some((v) => v) || k.ti.some((v) => v));
    return isSpatial ? spatial(s0, s1, k.to, k.ti, e) : lerpValue(s0, s1, e);
  }
  const last = ks[ks.length - 1];
  return unwrap(last.s ?? ks[ks.length - 2].e);
}

export const scalar = (v) => (Array.isArray(v) ? v[0] : v);

// --- 2D affine matrices [a b c d e f] : x' = a x + c y + e ; y' = b x + d y + f

export const I = [1, 0, 0, 1, 0, 0];
export const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

// AE order: translate(p) . rotate(r) . scale(s) . translate(-a)
export function transformMatrix(ks, f) {
  const p = valueAt(ks.p, f), a = valueAt(ks.a, f), s = valueAt(ks.s, f);
  const r = (scalar(valueAt(ks.r, f)) * Math.PI) / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  let m = [1, 0, 0, 1, p[0], p[1]];
  m = mul(m, [cos, sin, -sin, cos, 0, 0]);
  m = mul(m, [s[0] / 100, 0, 0, s[1] / 100, 0, 0]);
  return mul(m, [1, 0, 0, 1, -a[0], -a[1]]);
}

export function layerMatrix(lot, layer, f) {
  let m = transformMatrix(layer.ks, f);
  for (let l = layer; l.parent != null; ) {
    l = lot.byInd.get(l.parent);
    m = mul(transformMatrix(l.ks, f), m);
  }
  return m;
}

// First shape path of a layer (enough for the letters) with its group matrix.
export function layerPath(layer, f) {
  const group = layer.shapes.find((s) => s.ty === "gr");
  const sh = group.it.find((s) => s.ty === "sh");
  const tr = group.it.find((s) => s.ty === "tr");
  return { path: valueAt(sh.ks, f), groupMatrix: tr ? transformMatrix(tr, f) : I };
}

export function effectParam(layer, effectName, paramName, f) {
  const ef = layer.ef?.find((e) => e.nm === effectName);
  const p = ef?.ef.find((x) => x.nm === paramName);
  return p ? valueAt(p.v, f) : undefined;
}
