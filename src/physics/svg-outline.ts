import type { Loop } from "./index.ts";
import { loopContains, Shapes, signedArea } from "./shapes.ts";

/** Fills of the faces drawn on the shapes, ignored. */
const FACE_FILLS = new Set(["#1e1e1e", "#fcf7f3", "white", "#fff", "#ffffff"]);

/** Points per cubic curve, rounded rect corner and ellipse when flattening. */
const CURVE_STEPS = 24;

/**
 * Outline of the body of a shape drawn in an SVG (paths, rects with rounded
 * corners, ellipses, circles), in SVG units. The face (dark/light fills,
 * clipped groups, defs) is ignored. Overlapping parts (the clover petals) are
 * merged: their outline is the union, read around its center.
 * Returns one closed loop, evenly sampled every `step` units, oriented like
 * the engine expects.
 */
export function svgOutline(svg: string, step = 1): Loop {
  const source = svg
    .replace(/<defs[\s\S]*?<\/defs>/g, "")
    .replace(/<g[^>]*clip-path[\s\S]*?<\/g>/g, "");
  const loops: Loop[] = [];
  for (const match of source.matchAll(
    /<(path|rect|ellipse|circle)\b([^>]*)>/g,
  )) {
    const attrs = parseAttributes(match[2]);
    if (FACE_FILLS.has((attrs.fill ?? "").toLowerCase())) continue;
    const parts =
      match[1] === "path"
        ? pathLoops(attrs.d ?? "")
        : match[1] === "rect"
          ? [rectLoop(attrs)]
          : [ellipseLoop(attrs)];
    for (const loop of parts) loops.push(applyTransform(loop, attrs.transform));
  }
  if (loops.length === 0) throw new Error("svgOutline: no shape found");

  let outline = loops.length === 1 ? loops[0] : union(loops, step);
  [outline] = Shapes.resample([outline], step);
  if (signedArea(outline) < 0) outline.reverse();
  return outline;
}

function parseAttributes(text: string) {
  const attrs: Record<string, string> = {};
  for (const [, name, value] of text.matchAll(/([\w:-]+)="([^"]*)"/g))
    attrs[name] = value;
  return attrs;
}

const num = (value: string | undefined, fallback = 0) =>
  value === undefined ? fallback : Number(value);

/** Flattens an SVG path (M L H V C S Z, absolute or relative) into closed loops. */
function pathLoops(d: string): Loop[] {
  const tokens =
    d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const loops: Loop[] = [];
  let loop: Loop = [];
  let i = 0;
  let command = "";
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  // Second control point of the last cubic, for S
  let ctrlX = 0;
  let ctrlY = 0;
  let lastWasCubic = false;
  const next = () => Number(tokens[i++]);
  const close = () => {
    if (loop.length > 2) loops.push(loop);
    loop = [];
  };
  const cubic = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    ex: number,
    ey: number,
  ) => {
    for (let k = 1; k <= CURVE_STEPS; k++) {
      const t = k / CURVE_STEPS;
      const u = 1 - t;
      loop.push({
        x:
          u * u * u * x +
          3 * u * u * t * x1 +
          3 * u * t * t * x2 +
          t * t * t * ex,
        y:
          u * u * u * y +
          3 * u * u * t * y1 +
          3 * u * t * t * y2 +
          t * t * t * ey,
      });
    }
    ctrlX = x2;
    ctrlY = y2;
    x = ex;
    y = ey;
  };

  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) command = tokens[i++];
    const rel = command === command.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    let cubicNow = false;
    switch (command.toUpperCase()) {
      case "M":
        close();
        x = ox + next();
        y = oy + next();
        startX = x;
        startY = y;
        loop.push({ x, y });
        command = rel ? "l" : "L"; // following pairs are lines
        break;
      case "L":
        x = ox + next();
        y = oy + next();
        loop.push({ x, y });
        break;
      case "H":
        x = ox + next();
        loop.push({ x, y });
        break;
      case "V":
        y = oy + next();
        loop.push({ x, y });
        break;
      case "C": {
        const x1 = ox + next();
        const y1 = oy + next();
        const x2 = ox + next();
        const y2 = oy + next();
        cubic(x1, y1, x2, y2, ox + next(), oy + next());
        cubicNow = true;
        break;
      }
      case "S": {
        // First control point: reflection of the previous second one
        const x1 = lastWasCubic ? 2 * x - ctrlX : x;
        const y1 = lastWasCubic ? 2 * y - ctrlY : y;
        const x2 = ox + next();
        const y2 = oy + next();
        cubic(x1, y1, x2, y2, ox + next(), oy + next());
        cubicNow = true;
        break;
      }
      case "Z":
        close();
        x = startX;
        y = startY;
        break;
      default:
        throw new Error(`svgOutline: unsupported path command ${command}`);
    }
    lastWasCubic = cubicNow;
  }
  close();
  return loops;
}

/** Rectangle with rounded corners (rx/ry), clockwise from the top left. */
function rectLoop(attrs: Record<string, string>): Loop {
  const x = num(attrs.x);
  const y = num(attrs.y);
  const w = num(attrs.width);
  const h = num(attrs.height);
  const rx = Math.min(num(attrs.rx, num(attrs.ry)), w / 2);
  const ry = Math.min(num(attrs.ry, rx), h / 2);
  const loop: Loop = [];
  const corner = (cx: number, cy: number, from: number) => {
    for (let k = 0; k <= CURVE_STEPS; k++) {
      const a = from + ((Math.PI / 2) * k) / CURVE_STEPS;
      loop.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
  };
  corner(x + rx, y + ry, Math.PI);
  corner(x + w - rx, y + ry, -Math.PI / 2);
  corner(x + w - rx, y + h - ry, 0);
  corner(x + rx, y + h - ry, Math.PI / 2);
  return loop;
}

function ellipseLoop(attrs: Record<string, string>): Loop {
  const cx = num(attrs.cx);
  const cy = num(attrs.cy);
  const rx = num(attrs.rx, num(attrs.r));
  const ry = num(attrs.ry, num(attrs.r));
  const count = CURVE_STEPS * 4;
  return Array.from({ length: count }, (_, k) => {
    const a = (k / count) * Math.PI * 2;
    return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry };
  });
}

/** Applies an SVG transform: rotate(a [cx cy]), translate(x [y]), matrix(a b c d e f). */
function applyTransform(loop: Loop, transform: string | undefined): Loop {
  if (!transform) return loop;
  const [, name, args] = transform.match(/(\w+)\(([^)]*)\)/) ?? [];
  const v = (args ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  let m = [1, 0, 0, 1, 0, 0];
  if (name === "matrix") m = v;
  else if (name === "translate") m = [1, 0, 0, 1, v[0], v[1] ?? 0];
  else if (name === "rotate") {
    const a = (v[0] * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
    m = [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
  } else throw new Error(`svgOutline: unsupported transform ${transform}`);
  return loop.map((p) => ({
    x: m[0] * p.x + m[2] * p.y + m[4],
    y: m[1] * p.x + m[3] * p.y + m[5],
  }));
}

/**
 * Outline of overlapping loops: the points of each loop that are outside all
 * the others, ordered by angle around their center. Exact for shapes that are
 * star-shaped around their center (every outline point visible from it).
 */
function union(loops: Loop[], step: number): Loop {
  const kept: Loop = [];
  for (const [k, loop] of loops.entries()) {
    const [dense] = Shapes.resample([loop], step / 4);
    for (const p of dense) {
      if (!loops.some((other, j) => j !== k && loopContains(other, p.x, p.y)))
        kept.push(p);
    }
  }
  let cx = 0;
  let cy = 0;
  for (const p of kept) {
    cx += p.x;
    cy += p.y;
  }
  cx /= kept.length;
  cy /= kept.length;
  return kept.sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );
}
