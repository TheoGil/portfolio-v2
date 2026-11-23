// Path helpers: Lottie path -> absolute cubics, subdivision, bend, flatten, SVG.
import { apply } from "./lottie.mjs";

// Lottie {v, i, o, c} (tangents relative) -> [[p0, c1, c2, p1], ...]
export function toCubics({ v, i, o, c }) {
  const out = [];
  const n = v.length;
  for (let k = 0; k < (c ? n : n - 1); k++) {
    const a = v[k], b = v[(k + 1) % n];
    out.push([a, [a[0] + o[k][0], a[1] + o[k][1]], [b[0] + i[(k + 1) % n][0], b[1] + i[(k + 1) % n][1]], b]);
  }
  return out;
}

const mid = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function split([p0, c1, c2, p1], t) {
  const a = mid(p0, c1, t), b = mid(c1, c2, t), c = mid(c2, p1, t);
  const d = mid(a, b, t), e = mid(b, c, t), f = mid(d, e, t);
  return [[p0, a, d, f], [f, e, c, p1]];
}

// Split every cubic so that no piece is longer than maxLen (chord-ish length).
export function subdivide(cubics, maxLen) {
  const out = [];
  for (const cu of cubics) {
    const [p0, c1, c2, p1] = cu;
    const len = Math.hypot(c1[0] - p0[0], c1[1] - p0[1]) + Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) + Math.hypot(p1[0] - c2[0], p1[1] - c2[1]);
    const n = Math.max(1, Math.ceil(len / maxLen));
    let rest = cu;
    for (let k = n; k > 1; k--) {
      const [a, b] = split(rest, 1 / k);
      out.push(a);
      rest = b;
    }
    out.push(rest);
  }
  return out;
}

// Split cubic i into counts[i] pieces of equal parameter length (stable
// topology across frames, unlike `subdivide`).
export function subdivideFixed(cubics, counts) {
  const out = [];
  cubics.forEach((cu, i) => {
    let rest = cu;
    for (let k = counts[i]; k > 1; k--) {
      const [a, b] = split(rest, 1 / k);
      out.push(a);
      rest = b;
    }
    out.push(rest);
  });
  return out;
}

export const cubicLength = ([p0, c1, c2, p1]) =>
  Math.hypot(c1[0] - p0[0], c1[1] - p0[1]) + Math.hypot(c2[0] - c1[0], c2[1] - c1[1]) + Math.hypot(p1[0] - c2[0], p1[1] - c2[1]);

// Signed area of a closed cubic path (shoelace on the control polygon is
// enough to get the orientation).
export function signedArea(cubics) {
  let a = 0;
  for (const [p0, c1, c2, p1] of cubics)
    for (const [p, q] of [[p0, c1], [c1, c2], [c2, p1]]) a += p[0] * q[1] - q[0] * p[1];
  return a / 2;
}

export const reverseCubics = (cubics) => cubics.map(([p0, c1, c2, p1]) => [p1, c2, c1, p0]).reverse();

export const mapCubics = (cubics, fn) => cubics.map((cu) => cu.map(fn));
export const transformCubics = (cubics, m) => mapCubics(cubics, (p) => apply(m, p));

/**
 * Bend approximation of CC Bend It, in layer space.
 * The segment start->end becomes an arc whose tangent turns by `angle` degrees,
 * the start stays fixed. Beyond the end the shape continues straight along the
 * final tangent. Before the start: "static" (untouched) or "extend" (keeps
 * following the circle).
 */
export function makeBend({ start, end, angle, prestart = "static", beyond = "straight" }) {
  const ax = [end[0] - start[0], end[1] - start[1]];
  const L = Math.hypot(ax[0], ax[1]);
  const u = [ax[0] / L, ax[1] / L];
  const n = [-u[1], u[0]];
  const theta = (angle * Math.PI) / 180;
  if (Math.abs(theta) < 1e-6) return (p) => p;
  const R = L / theta;
  return (P) => {
    const d = [P[0] - start[0], P[1] - start[1]];
    const s = d[0] * u[0] + d[1] * u[1];
    const w = d[0] * n[0] + d[1] * n[1];
    let phi, extra = 0;
    if (s < 0 && prestart === "static") return P;
    if (s > L && beyond === "straight") { phi = theta; extra = s - L; }
    else phi = (theta * s) / L;
    const cos = Math.cos(phi), sin = Math.sin(phi);
    // point on the arc, then tangent continuation, then lateral offset
    const t = [cos * u[0] + sin * n[0], cos * u[1] + sin * n[1]];
    const nn = [-sin * u[0] + cos * n[0], -sin * u[1] + cos * n[1]];
    const ox = start[0] + R * sin * u[0] + R * (1 - cos) * n[0];
    const oy = start[1] + R * sin * u[1] + R * (1 - cos) * n[1];
    return [ox + extra * t[0] + w * nn[0], oy + extra * t[1] + w * nn[1]];
  };
}

export function flatten(cubics, steps = 12) {
  const pts = [];
  for (const [p0, c1, c2, p1] of cubics) {
    for (let k = 0; k < steps; k++) {
      const t = k / steps, mt = 1 - t;
      pts.push([
        mt ** 3 * p0[0] + 3 * mt ** 2 * t * c1[0] + 3 * mt * t ** 2 * c2[0] + t ** 3 * p1[0],
        mt ** 3 * p0[1] + 3 * mt ** 2 * t * c1[1] + 3 * mt * t ** 2 * c2[1] + t ** 3 * p1[1],
      ]);
    }
  }
  return pts;
}

export function cubicsToD(cubics, dec = 1) {
  const r = (x) => +x.toFixed(dec);
  let d = "";
  let prev = null;
  for (const [p0, c1, c2, p1] of cubics) {
    if (!prev || prev[0] !== p0[0] || prev[1] !== p0[1]) d += `M${r(p0[0])},${r(p0[1])}`;
    d += `C${r(c1[0])},${r(c1[1])} ${r(c2[0])},${r(c2[1])} ${r(p1[0])},${r(p1[1])}`;
    prev = p1;
  }
  return d + "Z";
}

// Even-odd scanline fill of a polygon into a mask window {x0, y0, w, h}.
export function rasterize(polys, win) {
  const mask = new Uint8Array(win.w * win.h);
  for (let y = 0; y < win.h; y++) {
    const sy = win.y0 + y + 0.5;
    const xs = [];
    for (const poly of polys) {
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k], b = poly[(k + 1) % poly.length];
        if ((a[1] <= sy) !== (b[1] <= sy)) xs.push(a[0] + ((sy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - win.x0 - 0.5));
      const to = Math.min(win.w - 1, Math.floor(xs[k + 1] - win.x0 - 0.5));
      for (let x = from; x <= to; x++) mask[y * win.w + x] = 1;
    }
  }
  return mask;
}

export function bbox(points) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}
