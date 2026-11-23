import { gsap } from "gsap";

/**
 * "Théo" hero title: the motion designer's After Effects letters animation,
 * baked into per-frame SVG paths by tools/text-anim/bake.mjs (see the format
 * there). One <path> per glyph, so each letter can be styled on its own.
 *
 * Plays once, the first time the title is in view. Frames are sampled at
 * 30 fps and interpolated, so the animation stays smooth on any refresh rate.
 * The data (~50 kB gzip) is a separate chunk, loaded on enable.
 */

interface Data {
  fps: number;
  start: number;
  end: number;
  scale: { point: number; rotation: number; scale: number };
  viewBox: number[];
  glyphs: {
    id: string;
    clip: number[] | null;
    parts: {
      from: number;
      count: number;
      cubics: number[];
      points: number[];
      transforms: number[];
      cuts?: number[];
    }[];
  }[];
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** Clip path covering everything but the floor rectangle the letters emerge from. */
const OUTSIDE = "M-1e5 -1e5H1e5V1e5H-1e5Z";

interface Part {
  from: number;
  count: number;
  /** Cubics per subpath. */
  cubics: number[];
  /** Numbers per frame in `points`. */
  stride: number;
  /** Layer space points, all frames. */
  points: Float32Array;
  /** x, y, rotation (rad), scale x, scale y per frame. */
  transforms: Float32Array;
  /** Frames after which the animation jumps: held, not interpolated. */
  cuts: Set<number>;
}

interface Glyph {
  id: string;
  parts: Part[];
  path: SVGPathElement;
}

/** Undoes the frame-to-frame deltas and the integer scaling of the baked data. */
function decode(deltas: number[], stride: number, scales: number[]) {
  const out = new Float32Array(deltas.length);
  const acc = new Float64Array(stride);

  for (let i = 0; i < deltas.length; i++) {
    const j = i % stride;
    acc[j] += deltas[i];
    out[i] = acc[j] / scales[j % scales.length];
  }

  return out;
}

const f = (n: number) => n.toFixed(1);

/** SVG path data of a part at a (fractional) frame, or "" before it appears. */
function partPath(part: Part, frame: number) {
  const t = frame - part.from;

  if (t < 0) return "";

  const k0 = Math.min(Math.floor(t), part.count - 1);
  const k1 = Math.min(k0 + 1, part.count - 1);
  const a = k1 > k0 && !part.cuts.has(part.from + k0) ? t - k0 : 0;

  const T = part.transforms;
  const lerpT = (i: number) => T[k0 * 5 + i] + (T[k1 * 5 + i] - T[k0 * 5 + i]) * a;
  const x = lerpT(0);
  const y = lerpT(1);
  const r = lerpT(2);
  const sx = lerpT(3);
  const sy = lerpT(4);
  const cos = Math.cos(r);
  const sin = Math.sin(r);

  const P = part.points;
  let o0 = k0 * part.stride;
  let o1 = k1 * part.stride;
  const point = () => {
    const lx = P[o0] + (P[o1] - P[o0]) * a;
    const ly = P[o0 + 1] + (P[o1 + 1] - P[o0 + 1]) * a;
    o0 += 2;
    o1 += 2;

    return `${f(x + cos * sx * lx - sin * sy * ly)} ${f(y + sin * sx * lx + cos * sy * ly)}`;
  };

  let d = "";

  for (const n of part.cubics) {
    const start = point();
    d += `M${start}`;

    for (let c = 0; c < n; c++) {
      d += `C${point()} ${point()} ${c < n - 1 ? point() : start}`;
    }

    d += "Z";
  }

  return d;
}

let svg: SVGSVGElement | null = null;
let glyphs: Glyph[] = [];
let observer: IntersectionObserver | null = null;
let tween: gsap.core.Tween | null = null;
/** Bumped by disable(), so that a pending data load doesn't enable anything. */
let generation = 0;

function render(frame: number) {
  for (const glyph of glyphs) {
    glyph.path.setAttribute(
      "d",
      glyph.parts.map((part) => partPath(part, frame)).join(""),
    );
  }
}

function createSvg(container: Element, data: Data) {
  const S = data.scale;
  const transformScales = [
    S.point,
    S.point,
    (S.rotation * 180) / Math.PI,
    S.scale,
    S.scale,
  ];

  svg = document.createElementNS(SVG_NS, "svg");
  svg.classList.add("its-a-me__svg");
  svg.setAttribute("viewBox", data.viewBox.join(" "));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");

  const defs = document.createElementNS(SVG_NS, "defs");
  svg.append(defs);

  glyphs = data.glyphs.map((g) => {
    const path = document.createElementNS(SVG_NS, "path");
    path.classList.add("its-a-me__glyph");
    path.dataset.glyph = g.id;

    if (g.clip) {
      const id = `its-a-me-clip-${g.id}`;
      const clipPath = document.createElementNS(SVG_NS, "clipPath");
      const clip = document.createElementNS(SVG_NS, "path");
      clipPath.id = id;
      clip.setAttribute("clip-rule", "evenodd");
      clip.setAttribute("d", `${OUTSIDE}M${g.clip.join(" ")}Z`);
      clipPath.append(clip);
      defs.append(clipPath);
      path.setAttribute("clip-path", `url(#${id})`);
    }

    svg!.append(path);

    return {
      id: g.id,
      path,
      parts: g.parts.map((p) => {
        const stride = p.points.length / p.count;

        return {
          from: p.from,
          count: p.count,
          cubics: p.cubics,
          stride,
          points: decode(p.points, stride, [S.point]),
          transforms: decode(p.transforms, 5, transformScales),
          cuts: new Set(p.cuts),
        };
      }),
    };
  });

  container.append(svg);
}

function finish(container: Element, data: Data) {
  render(data.end);
  container.classList.add("is-done");
}

function play(container: Element, data: Data) {
  const state = { frame: data.start };

  tween = gsap.to(state, {
    frame: data.end,
    duration: (data.end - data.start) / data.fps,
    ease: "none",
    onUpdate: () => render(state.frame),
    onComplete: () => finish(container, data),
  });
}

export const ITS_A_ME = {
  async enable() {
    const container = document.querySelector(".its-a-me");

    if (!container) return;

    const current = ++generation;
    const data = (await import("./its-a-me.data.json")).default as Data;

    if (current !== generation) return;

    createSvg(container, data);

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish(container, data);
      return;
    }

    observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;

        observer?.disconnect();
        observer = null;
        play(container, data);
      },
      { threshold: 0.5 },
    );
    observer.observe(container);
  },
  disable() {
    generation++;
    observer?.disconnect();
    observer = null;
    tween?.kill();
    tween = null;
    svg?.parentElement?.classList.remove("is-done");
    svg?.remove();
    svg = null;
    glyphs = [];
  },
};
