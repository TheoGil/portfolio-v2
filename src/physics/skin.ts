import type { Body, Loop } from "./index.ts";

/**
 * Picks the physics points among the points of a detailed, evenly sampled
 * outline: one on every corner (rounded or sharp, convex or concave), then
 * more in between so that they are never farther than `spacing` apart.
 * A corner is a place where the outline turns with a radius below
 * `cornerRadius`. Returns indices into `outline`, in order.
 */
export function controlPoints(
  outline: Loop,
  spacing: number,
  cornerRadius: number,
): number[] {
  const n = outline.length;
  let perimeter = 0;
  for (let i = 0; i < n; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    perimeter += Math.hypot(b.x - a.x, b.y - a.y);
  }
  const step = perimeter / n;

  // Curvature: turn angle between the chords before and after each point. On
  // an arc, it is half the angle covered by both chords: divide by one chord.
  const w = Math.max(1, Math.round((cornerRadius * 0.4) / step));
  const curvature = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = outline[(i - w + n) % n];
    const p = outline[i];
    const b = outline[(i + w) % n];
    const turn = Math.atan2(
      (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x),
      (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y),
    );
    curvature[i] = Math.abs(turn) / (w * step);
  }

  // Corners: one point per run above the threshold, at its center weighted by
  // curvature (the tip of a sharp corner, the middle of a rounded one)
  const threshold = 1 / cornerRadius;
  const corners: number[] = [];
  const startAt = curvature.findIndex((k) => k <= threshold);
  if (startAt >= 0) {
    let weight = 0;
    let weighted = 0;
    for (let k = 1; k <= n; k++) {
      const i = (startAt + k) % n;
      if (curvature[i] > threshold) {
        weight += curvature[i];
        weighted += curvature[i] * k;
      } else if (weight > 0) {
        corners.push((startAt + Math.round(weighted / weight)) % n);
        weight = 0;
        weighted = 0;
      }
    }
  }

  // Fill the gaps between corners (or the whole outline without corners)
  if (corners.length === 0) {
    const count = Math.max(8, Math.round(perimeter / spacing));
    return Array.from(
      { length: count },
      (_, k) => Math.round((k * n) / count) % n,
    );
  }
  corners.sort((a, b) => a - b);
  const points: number[] = [];
  for (let c = 0; c < corners.length; c++) {
    const from = corners[c];
    const gap = (corners[(c + 1) % corners.length] - from + n) % n || n;
    const parts = Math.max(1, Math.ceil((gap * step) / spacing));
    for (let k = 0; k < parts; k++)
      points.push((from + Math.round((k * gap) / parts)) % n);
  }
  return points;
}

/**
 * Centripetal Catmull-Rom curve through p1 and p2 (p0 and p3 are their
 * neighbours), at t in 0..1. Unlike the uniform one, it makes no cusp or
 * overshoot when the points are unevenly spaced (points pushed apart by the
 * mouse). Writes into `out`.
 */
function catmullRom(
  out: { x: number; y: number },
  t: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
) {
  // Knot intervals: square root of the distances
  const d01 = Math.max(1e-4, Math.sqrt(Math.hypot(x1 - x0, y1 - y0)));
  const d12 = Math.max(1e-4, Math.sqrt(Math.hypot(x2 - x1, y2 - y1)));
  const d23 = Math.max(1e-4, Math.sqrt(Math.hypot(x3 - x2, y3 - y2)));
  // Tangents at p1 and p2, scaled to the p1-p2 interval, then Hermite curve
  const m1x =
    ((x1 - x0) / d01 - (x2 - x0) / (d01 + d12) + (x2 - x1) / d12) * d12;
  const m1y =
    ((y1 - y0) / d01 - (y2 - y0) / (d01 + d12) + (y2 - y1) / d12) * d12;
  const m2x =
    ((x2 - x1) / d12 - (x3 - x1) / (d12 + d23) + (x3 - x2) / d23) * d12;
  const m2y =
    ((y2 - y1) / d12 - (y3 - y1) / (d12 + d23) + (y3 - y2) / d23) * d12;
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = 3 * t2 - 2 * t3;
  const h11 = t3 - t2;
  out.x = h00 * x1 + h10 * m1x + h01 * x2 + h11 * m2x;
  out.y = h00 * y1 + h10 * m1y + h01 * y2 + h11 * m2y;
}

const point = { x: 0, y: 0 };

/**
 * Draws a detailed outline on top of a body with few physics points. Each
 * outline point is attached to the physics edge it lies on: its position
 * along the edge and its offset from a smooth curve through the physics
 * points (Catmull-Rom), recorded at rest. When drawing, the curve goes
 * through the current physics points and the offset follows the rotation and
 * stretch of the edge, blended from one edge to the next. At rest, the drawn
 * outline is exactly the original one; deformed, it bends smoothly.
 */
export class Skin {
  readonly body: Body;
  /** Physics point (body index) at each control point. */
  private readonly bodyIndex: Int32Array;
  /** For each outline point: control point before it, position along the edge, offset at rest. */
  private readonly edge: Int32Array;
  private readonly along: Float64Array;
  private readonly offsetX: Float64Array;
  private readonly offsetY: Float64Array;
  /** Rest vector of each physics edge. */
  private readonly restX: Float64Array;
  private readonly restY: Float64Array;
  /** Rotation + scale of each edge, then of each control point (complex numbers). */
  private readonly edgeX: Float64Array;
  private readonly edgeY: Float64Array;
  private readonly nodeX: Float64Array;
  private readonly nodeY: Float64Array;
  /** Drawn outline, updated by `update`. */
  readonly x: Float64Array;
  readonly y: Float64Array;

  /**
   * @param body body created from the control points, in the same coordinates
   * @param outline detailed outline at rest
   * @param control indices of the physics points in `outline` (see controlPoints)
   */
  constructor(body: Body, outline: Loop, control: number[]) {
    this.body = body;
    const n = outline.length;
    const m = control.length;
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    this.edge = new Int32Array(n);
    this.along = new Float64Array(n);
    this.offsetX = new Float64Array(n);
    this.offsetY = new Float64Array(n);
    this.restX = new Float64Array(m);
    this.restY = new Float64Array(m);
    this.edgeX = new Float64Array(m);
    this.edgeY = new Float64Array(m);
    this.nodeX = new Float64Array(m);
    this.nodeY = new Float64Array(m);

    // Body points match the control points, shifted by their mean
    let mx = 0;
    let my = 0;
    for (const i of control) {
      mx += outline[i].x;
      my += outline[i].y;
    }
    mx /= m;
    my /= m;
    this.bodyIndex = new Int32Array(m);
    for (let k = 0; k < m; k++) {
      const p = outline[control[k]];
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < body.pointCount; i++) {
        const d = (body.lx[i] + mx - p.x) ** 2 + (body.ly[i] + my - p.y) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      this.bodyIndex[k] = best;
    }

    for (let k = 0; k < m; k++) {
      const from = control[k];
      const to = control[(k + 1) % m];
      const p0 = outline[control[(k - 1 + m) % m]];
      const a = outline[from];
      const b = outline[to];
      const p3 = outline[control[(k + 2) % m]];
      this.restX[k] = b.x - a.x;
      this.restY[k] = b.y - a.y;
      const span = (to - from + n) % n || n;
      for (let s = 0; s < span; s++) {
        const i = (from + s) % n;
        const t = s / span;
        this.edge[i] = k;
        this.along[i] = t;
        catmullRom(point, t, p0.x, p0.y, a.x, a.y, b.x, b.y, p3.x, p3.y);
        this.offsetX[i] = outline[i].x - point.x;
        this.offsetY[i] = outline[i].y - point.y;
      }
    }
  }

  /** Recomputes the drawn outline from the rendered (interpolated) body points. */
  update() {
    const { body, bodyIndex, restX, restY, edgeX, edgeY, nodeX, nodeY } = this;
    const { rx, ry } = body;
    const m = bodyIndex.length;
    // Edge transform: current edge vector / rest edge vector
    for (let k = 0; k < m; k++) {
      const a = bodyIndex[k];
      const b = bodyIndex[(k + 1) % m];
      const cx = rx[b] - rx[a];
      const cy = ry[b] - ry[a];
      const len2 = restX[k] * restX[k] + restY[k] * restY[k] || 1;
      edgeX[k] = (cx * restX[k] + cy * restY[k]) / len2;
      edgeY[k] = (cy * restX[k] - cx * restY[k]) / len2;
    }
    // Control point transform: mean of the two edges around it
    for (let k = 0; k < m; k++) {
      const p = (k - 1 + m) % m;
      nodeX[k] = (edgeX[p] + edgeX[k]) / 2;
      nodeY[k] = (edgeY[p] + edgeY[k]) / 2;
    }
    const { edge, along, offsetX, offsetY, x, y } = this;
    for (let i = 0; i < x.length; i++) {
      const k = edge[i];
      const k2 = (k + 1) % m;
      const t = along[i];
      const p0 = bodyIndex[(k - 1 + m) % m];
      const a = bodyIndex[k];
      const b = bodyIndex[k2];
      const p3 = bodyIndex[(k + 2) % m];
      catmullRom(
        point,
        t,
        rx[p0],
        ry[p0],
        rx[a],
        ry[a],
        rx[b],
        ry[b],
        rx[p3],
        ry[p3],
      );
      const zx = nodeX[k] + (nodeX[k2] - nodeX[k]) * t;
      const zy = nodeY[k] + (nodeY[k2] - nodeY[k]) * t;
      x[i] = point.x + zx * offsetX[i] - zy * offsetY[i];
      y[i] = point.y + zx * offsetY[i] + zy * offsetX[i];
    }
  }

  /** Adds the drawn outline to the current canvas path. */
  trace(ctx: CanvasRenderingContext2D) {
    const { x, y } = this;
    ctx.moveTo(x[0], y[0]);
    for (let i = 1; i < x.length; i++) ctx.lineTo(x[i], y[i]);
    ctx.closePath();
  }
}
