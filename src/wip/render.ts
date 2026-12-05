import type { Body } from "../physics/index.ts";

const colors = {
  text: "#6b6375",
  bg: "#fff",
  static: "#e5e4e7",
  rigid: "#08060d",
  pressure: "#aa3bff",
  shape: "#0d9488",
  debug: "#dc2626",
};

export function bodyColor(body: Body) {
  if (body.isStatic) return colors.static;
  if (body.kind === "pressure") return colors.pressure;
  if (body.kind === "shape") return colors.shape;
  return colors.rigid;
}

export function drawDebug(body: Body, ctx: CanvasRenderingContext2D) {
  const { rx, ry } = body;
  const color = bodyColor(body);

  // Internal springs
  if (body.springA.length > body.pointCount) {
    ctx.beginPath();
    for (let s = body.pointCount; s < body.springA.length; s++) {
      ctx.moveTo(rx[body.springA[s]], ry[body.springA[s]]);
      ctx.lineTo(rx[body.springB[s]], ry[body.springB[s]]);
    }
    ctx.globalAlpha = 0.3;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Shape matching targets
  if (body.isSoft && body.shapeStiffness !== 0) {
    ctx.beginPath();
    for (let i = 0; i < body.pointCount; i++) {
      const tx = body.x + body.cos * body.lx[i] - body.sin * body.ly[i];
      const ty = body.y + body.sin * body.lx[i] + body.cos * body.ly[i];
      ctx.moveTo(rx[i], ry[i]);
      ctx.lineTo(tx, ty);
      ctx.moveTo(tx + 1.5, ty);
      ctx.arc(tx, ty, 1.5, 0, Math.PI * 2);
    }
    ctx.strokeStyle = colors.text;
    ctx.globalAlpha = 0.6;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Points
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < body.pointCount; i++) {
    ctx.moveTo(rx[i] + 2, ry[i]);
    ctx.arc(rx[i], ry[i], 2, 0, Math.PI * 2);
  }
  ctx.fill();

  // Frame
  if (!body.isStatic) {
    ctx.beginPath();
    ctx.moveTo(body.x, body.y);
    ctx.lineTo(body.x + body.cos * 15, body.y + body.sin * 15);
    ctx.strokeStyle = colors.debug;
    ctx.stroke();
  }
}

export function drawBody(body: Body, ctx: CanvasRenderingContext2D) {
  ctx.beginPath();
  for (let k = 0; k < body.loopStarts.length - 1; k++) {
    const start = body.loopStarts[k];
    ctx.moveTo(body.rx[start], body.ry[start]);

    for (let i = start + 1; i < body.loopStarts[k + 1]; i++) {
      ctx.lineTo(body.rx[i], body.ry[i]);
    }

    ctx.closePath();
  }
  ctx.fill("evenodd");
}
