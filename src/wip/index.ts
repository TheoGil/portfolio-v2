import "../style.css";

import {
  Bodies,
  Runner,
  Shapes,
  World,
  type Body,
  type Loop,
} from "../physics/index.ts";
import { drawBody, drawDebug } from "./render.ts";
import { controlPoints, Skin } from "../physics/skin.ts";
import { svgOutline } from "../physics/svg-outline.ts";

const canvasEl = document.querySelector<HTMLCanvasElement>(".js-canvas")!;
const ctx = canvasEl.getContext("2d")!;
let width = 0;
let height = 0;

function updateCanvasSize() {
  const dpr = Math.min(devicePixelRatio, 2);
  width = innerWidth;
  height = innerHeight;
  canvasEl.width = Math.round(width * dpr);
  canvasEl.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
updateCanvasSize();

const world = new World({ gravity: { x: 0, y: 0 } });

// MOUSE pushes BLOB and BLOB_C
const CATEGORY = {
  blob: 1 << 1,
  mouse: 1 << 2,
  blobC: 1 << 5,
};
/** Width left free on the right for the DialKit panel. */
const PANEL_WIDTH = 320;
const AREA = innerWidth - PANEL_WIDTH;
const RADIUS = Math.min(200, AREA * 0.14);
/** Horizontal centers of the two blobs. */
const COLUMNS = [AREA / 4, (AREA * 3) / 4];

/**
 * Left blob, tuned live with the DialKit panel (see loadDials). Stiffness and
 * damping are normalized like the body options (they are accelerations).
 */
const BLOB_SETTINGS = {
  pressure: 300,
  shapeStiffness: 445,
  /** Damps deformation: the main lever against the "shock wave" of taps. */
  shapeDamping: 15,
  edgeDamping: 10,
  /** Velocity damping of the points, in 1/s. */
  airFriction: 0.05,
  /** Points can't be pushed farther than this from their rest place (px). */
  maxDeformation: 200,
  /** Time constant (s) of MOUSE catching up with the cursor. 0: exact cursor. */
  mouseSmoothing: 0,
  /** Distance between points along the outline (px). Rebuilds the blob. */
  pointSpacing: 50,
  /** One of SHAPE_NAMES. Rebuilds the blob. */
  shape: "circle",
};

/** Shapes of the blobs, drawn in Figma: src/physics/shapes/*.svg (faces ignored). */
const SVG_SHAPES = import.meta.glob("../physics/shapes/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const SHAPE_NAMES = Object.keys(SVG_SHAPES).map((path) =>
  path.replace(/^.*\/|\.svg$/g, ""),
);

/** Outlines in SVG units, parsed once. */
const svgOutlines = new Map<string, Loop>();

/**
 * Shape `name`, centered, half of its largest side = RADIUS:
 * - outline: detailed outline, a point every 2 px, for drawing (see Skin)
 * - control: its physics points (indices in outline), one on each corner and
 *   about `spacing` px apart in between
 */
function blobShape(name: string, spacing: number) {
  let raw = svgOutlines.get(name);
  if (!raw) {
    raw = svgOutline(SVG_SHAPES[`../physics/shapes/${name}.svg`]);
    svgOutlines.set(name, raw);
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of raw) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const scale = RADIUS / (Math.max(maxX - minX, maxY - minY) / 2);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const scaled = raw.map((p) => ({
    x: (p.x - cx) * scale,
    y: (p.y - cy) * scale,
  }));
  const [outline] = Shapes.resample([scaled], 2);
  // Corners: turns tighter than a quarter of the blob radius
  const control = controlPoints(outline, spacing, RADIUS * 0.25);
  return { outline, control, physics: [control.map((i) => outline[i])] };
}

/** Detailed outline drawn on each blob (see Skin). */
const skins = new Map<Body, Skin>();

/** Body of a blob with the shape and spacing of `s`, and its skin. */
function createShapedBody(
  s: { shape: string; pointSpacing: number },
  x: number,
  options: Parameters<typeof Bodies.fromShape>[3],
) {
  const { outline, control, physics } = blobShape(s.shape, s.pointSpacing);
  const body = Bodies.fromShape(x, innerHeight / 2, physics, {
    ...options,
    segmentLength: 0, // keep the physics points as they are
  });
  skins.set(body, new Skin(body, outline, control));
  return body;
}

// Left: static mouse (infinite force), deformation limited by maxDeformation
function createBlob() {
  const s = BLOB_SETTINGS;
  return createShapedBody(s, COLUMNS[0], {
    kind: "pressure",
    kinematic: true,
    pressure: s.pressure,
    shapeStiffness: s.shapeStiffness,
    shapeDamping: s.shapeDamping,
    edgeDamping: s.edgeDamping,
    airFriction: s.airFriction,
    maxDeformation: s.maxDeformation,
    collisionFilter: { category: CATEGORY.blob, mask: CATEGORY.mouse },
  });
}

let BLOB = createBlob();
/** What BLOB was built with: changing it needs a new body. */
let blobBuild = `${BLOB_SETTINGS.shape}:${BLOB_SETTINGS.pointSpacing}`;

/** Applies BLOB_SETTINGS to the live body, rebuilt if its shape or spacing changed. */
function applyBlobSettings() {
  const s = BLOB_SETTINGS;
  const build = `${s.shape}:${s.pointSpacing}`;
  if (build !== blobBuild) {
    blobBuild = build;
    world.remove(BLOB);
    skins.delete(BLOB);
    BLOB = createBlob();
    world.add(BLOB);
    return;
  }
  // Body fields hold absolute values: the normalized value × point mass
  const m = BLOB.pointMass;
  BLOB.setPressure(s.pressure);
  BLOB.shapeStiffness = s.shapeStiffness * m;
  BLOB.shapeDamping = s.shapeDamping * m;
  // Edge springs come first: spring i is the edge from point i to the next one
  for (let i = 0; i < BLOB.pointCount; i++) BLOB.springD[i] = s.edgeDamping * m;
  BLOB.airFriction = s.airFriction;
  BLOB.maxDeformation = s.maxDeformation;
}

/** Tuned with the DialKit "MOUSE" panel. */
const MOUSE_SETTINGS = {
  /** Rebuilds the mouse body. */
  radius: 50,
};

function createMouse() {
  return Bodies.circle(mouse.x, mouse.y, MOUSE_SETTINGS.radius, {
    isStatic: true,
    // Pusher: can go inside BLOB and only touches the points it overlaps
    pointCollisions: false,
    collisionFilter: {
      category: CATEGORY.mouse,
      mask: CATEGORY.blob | CATEGORY.blobC,
    },
  });
}

/** Position of MOUSE, following the cursor with `mouseSmoothing`. */
const mouse = { x: 0, y: 0 };
let MOUSE = createMouse();

let mouseRadius = MOUSE_SETTINGS.radius;

/** Applies MOUSE_SETTINGS: a body's shape is fixed, a new radius needs a new body. */
function applyMouseSettings() {
  if (MOUSE_SETTINGS.radius === mouseRadius) return;
  mouseRadius = MOUSE_SETTINGS.radius;
  world.remove(MOUSE);
  MOUSE = createMouse();
  world.add(MOUSE);
}

/**
 * Right: hollow blob, like the matter.js experiments. Each point is pulled to
 * its origin by a spring (shape matching on a fixed frame) and linked to its
 * neighbours by springs (edges). MOUSE only pushes the points it overlaps
 * (pointCollisions: false), so it can go inside.
 * Stiffness in 1/s², damping in 1/s, both independent of the mass.
 *
 * Neighbour springs only resist stretching: without tension, the outline is a
 * slack string that folds around MOUSE (narrow, deep dent). Two settings
 * spread the dent:
 * - pressure: gas inside. The outline is pre-tensioned to balance it (a drum
 *   skin): pushing a point pulls its neighbours. The gas keeps the area, so
 *   the far side bulges out. Main lever.
 * - bendStiffness: springs from each point to the one after its neighbour,
 *   they resist sharp folds and round the dent.
 */
const BLOB_C_SETTINGS = {
  originStiffness: 200,
  originDamping: 20,
  /** With pressure, the engine may raise it to hold the gas (auto-stiffening). */
  neighbourStiffness: 800,
  neighbourDamping: 10,
  pressure: 900,
  /** 0 removes the bend springs (rebuilds the blob). */
  bendStiffness: 800,
  bendDamping: 5,
  /** Distance between points along the outline (px). Rebuilds the blob. */
  pointSpacing: 50,
  /** Velocity damping of the points, in 1/s. */
  airFriction: 0.05,
  /**
   * Points farther than this from their origin (px) are released by MOUSE.
   * Without it, a point right in front of MOUSE is pushed straight ahead and
   * pulled straight back by its origin spring: nothing makes it slide off, so
   * MOUSE drags it along as far as it goes.
   */
  maxDeformation: 400,
  /** One of SHAPE_NAMES. Rebuilds the blob. */
  shape: "circle",
};

function createBlobC() {
  const s = BLOB_C_SETTINGS;
  return createShapedBody(s, COLUMNS[1], {
    kind: "shape",
    kinematic: true, // fixed origins
    shapeStiffness: s.originStiffness,
    shapeDamping: s.originDamping,
    edgeStiffness: s.neighbourStiffness,
    edgeDamping: s.neighbourDamping,
    pressure: s.pressure,
    bendStiffness: s.bendStiffness,
    bendDamping: s.bendDamping,
    airFriction: s.airFriction,
    maxDeformation: s.maxDeformation,
    collisionFilter: { category: CATEGORY.blobC, mask: CATEGORY.mouse },
  });
}

let BLOB_C = createBlobC();
/** What BLOB_C was built with: changing it needs a new body. */
let blobCBuild = `${BLOB_C_SETTINGS.shape}:${BLOB_C_SETTINGS.pointSpacing}:${BLOB_C_SETTINGS.bendStiffness > 0}`;

/** Applies BLOB_C_SETTINGS to the live body, rebuilt if its points or springs change. */
function applyBlobCSettings() {
  const s = BLOB_C_SETTINGS;
  const build = `${s.shape}:${s.pointSpacing}:${s.bendStiffness > 0}`;
  if (build !== blobCBuild) {
    blobCBuild = build;
    world.remove(BLOB_C);
    skins.delete(BLOB_C);
    BLOB_C = createBlobC();
    world.add(BLOB_C);
    return;
  }
  // Body fields hold absolute values: the normalized value × point mass
  const m = BLOB_C.pointMass;
  BLOB_C.shapeStiffness = s.originStiffness * m;
  BLOB_C.shapeDamping = s.originDamping * m;
  BLOB_C.setEdgeStiffness(s.neighbourStiffness, s.neighbourDamping);
  BLOB_C.setPressure(s.pressure);
  // Bend springs follow the edge springs: spring n + i links i to i + 2
  for (let i = BLOB_C.pointCount; i < BLOB_C.springK.length; i++) {
    BLOB_C.springK[i] = s.bendStiffness * m;
    BLOB_C.springD[i] = s.bendDamping * m;
  }
  BLOB_C.airFriction = s.airFriction;
  BLOB_C.maxDeformation = s.maxDeformation;
}

world.add(BLOB, MOUSE, BLOB_C);

const cursor = { x: 0, y: 0 };

function moveMouse(dt: number) {
  const smoothing = BLOB_SETTINGS.mouseSmoothing;
  const k = smoothing > 0 ? 1 - Math.exp(-dt / smoothing) : 1;
  mouse.x += (cursor.x - mouse.x) * k;
  mouse.y += (cursor.y - mouse.y) * k;
  MOUSE.setPosition(mouse.x, mouse.y, true);
}

/**
 * Toggled with the DialKit "Render" panel.
 * - skin: draws the detailed outline of the shape (see Skin) instead of the
 *   polygon of the physics points
 */
const RENDER = { wireframe: false, skin: true };

/** One blob: solid or wireframe, skin or physics polygon. */
function drawBlob(body: Body) {
  const skin = RENDER.skin ? skins.get(body) : undefined;
  skin?.update();
  if (RENDER.wireframe) {
    drawDebug(body, ctx);
    if (!skin) return;
    ctx.beginPath();
    skin.trace(ctx);
    ctx.strokeStyle = "#1e1e1e";
    ctx.lineWidth = 1;
    ctx.stroke();
    return;
  }
  // drawDebug changes the fill color: reset it for the solid render
  ctx.fillStyle = "#000";
  if (!skin) {
    drawBody(body, ctx);
    return;
  }
  ctx.beginPath();
  skin.trace(ctx);
  ctx.fill();
}

new Runner(world, {
  onStep(dt) {
    moveMouse(dt);
  },
  onRender: () => {
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    drawBlob(BLOB);
    drawBlob(BLOB_C);
  },
}).start();

document.addEventListener("mousemove", (e) => {
  cursor.x = e.clientX;
  cursor.y = e.clientY;
});

async function loadDials() {
  const [{ createDialKit, createDialRoot }] = await Promise.all([
    import("dialkit/vanilla"),
    import("dialkit/vanilla/styles.css"),
  ]);
  // "menu": the default "thumbnails" captures the page and freezes it ~1s
  createDialRoot({
    position: "top-right",
    defaultOpen: true,
    versions: "menu",
  });
  createDialKit("Render", {
    wireframe: RENDER.wireframe,
    skin: RENDER.skin,
  }).subscribe((values) => {
    Object.assign(RENDER, values);
  });
  createDialKit("MOUSE", {
    radius: [MOUSE_SETTINGS.radius, 10, 200, 1],
  }).subscribe((values) => {
    Object.assign(MOUSE_SETTINGS, values);
    applyMouseSettings();
  });
  const s = BLOB_SETTINGS;
  createDialKit("BLOB", {
    shape: { type: "select", options: SHAPE_NAMES, default: s.shape },
    pressure: [s.pressure, 0, 1500, 10],
    shapeStiffness: [s.shapeStiffness, 0, 1000, 5],
    shapeDamping: [s.shapeDamping, 0, 100, 1],
    edgeDamping: [s.edgeDamping, 0, 100, 1],
    airFriction: [s.airFriction, 0, 10, 0.05],
    maxDeformation: [s.maxDeformation, 5, 200, 1],
    mouseSmoothing: [s.mouseSmoothing, 0, 0.3, 0.01],
    pointSpacing: [s.pointSpacing, 5, 60, 1],
  }).subscribe((values) => {
    Object.assign(BLOB_SETTINGS, values);
    applyBlobSettings();
  });

  const c = BLOB_C_SETTINGS;
  createDialKit("BLOB_C (hollow)", {
    shape: { type: "select", options: SHAPE_NAMES, default: c.shape },
    originStiffness: [c.originStiffness, 0, 2000, 10],
    originDamping: [c.originDamping, 0, 100, 1],
    neighbourStiffness: [c.neighbourStiffness, 0, 5000, 10],
    neighbourDamping: [c.neighbourDamping, 0, 100, 1],
    pressure: [c.pressure, 0, 2000, 10],
    bendStiffness: [c.bendStiffness, 0, 3000, 10],
    bendDamping: [c.bendDamping, 0, 100, 1],
    pointSpacing: [c.pointSpacing, 5, 60, 1],
    airFriction: [c.airFriction, 0, 10, 0.05],
    maxDeformation: [c.maxDeformation, 20, 400, 5],
  }).subscribe((values) => {
    Object.assign(BLOB_C_SETTINGS, values);
    applyBlobCSettings();
  });
}

loadDials();
