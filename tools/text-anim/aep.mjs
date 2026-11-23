// Reads expressions out of an After Effects project (.aep, RIFX binary) and
// extracts the rig settings that Bodymovin doesn't export.
//
//   node tools/text-anim/aep.mjs <file.aep>          summary of expressions per layer
//   node tools/text-anim/aep.mjs <file.aep> --rig    writes tools/text-anim/rig-expressions.json
import { readFileSync, writeFileSync } from "node:fs";

// -> [{ name, expressions: { "<matchName path>": "<expression>" } }] in project order.
// Repeated matchNames inside a group get a "#n" suffix (e.g. two Transform effects).
export function readAepExpressions(file) {
  const b = readFileSync(file);
  const layers = [];
  let layer = null;

  function walk(off, end, listType, path) {
    let currentName = null;
    const seen = {};
    while (off + 8 <= end) {
      const id = b.toString("latin1", off, off + 4);
      const size = b.readUInt32BE(off + 4);
      const data = off + 8;
      if (id === "LIST") {
        const type = b.toString("latin1", data, data + 4);
        if (type === "Layr") {
          layer = { name: null, expressions: {} };
          layers.push(layer);
          walk(data + 4, data + size, type, []);
        } else {
          walk(data + 4, data + size, type, listType === "tdgp" && currentName ? [...path, currentName] : path);
        }
      } else if (id === "tdmn") {
        const name = b.toString("latin1", data, data + size).split("\0")[0];
        seen[name] = (seen[name] ?? 0) + 1;
        currentName = seen[name] > 1 ? `${name}#${seen[name]}` : name;
      } else if (id === "Utf8" && layer) {
        const text = b.toString("utf8", data, data + size);
        if (listType === "Layr" && layer.name === null) layer.name = text;
        else if (listType === "tdbs") layer.expressions[path.join("/")] = text;
      }
      off = data + size + (size & 1);
    }
  }
  walk(12, b.length, "RIFX", []);
  return layers;
}

// Parses one of the designer's bounce expressions into { kind, amp, freq, ... }.
export function parseBounce(expr) {
  if (!expr) return undefined;
  const num = (name) => {
    const m = expr.match(new RegExp(`var\\s+${name}\\s*=\\s*(-?[\\d.]+)`));
    return m ? +m[1] : undefined;
  };
  const kind = /Jelly Bounce/.test(expr) ? "jelly" : /Inertial Bounce|Universal Bounce/.test(expr) ? "inertial" : null;
  if (!kind) throw new Error(`Unknown expression:\n${expr.slice(0, 200)}`);
  const out = { kind, amp: num("amp"), freq: num("freq"), decay: num("decay"), delay: num("delay") ?? 0 };
  if (num("threshold") !== undefined) out.threshold = num("threshold");
  return out;
}

const FX = "ADBE Effect Parade";
const nullName = (expr) => expr?.match(/thisComp\.layer\('([^']+)'\)/)?.[1];

// Rig settings of every layer that has the squash & stretch rig.
export function extractRig(file) {
  const rig = {};
  for (const { name, expressions: x } of readAepExpressions(file)) {
    const has = (p) => Object.keys(x).some((k) => k.startsWith(`${FX}/${p}`));
    if (!has("ADBE Bulge")) continue; // not a rigged layer
    rig[name] = {
      bend: has("CC Bend It")
        ? {
            start: nullName(x[`${FX}/CC Bend It/CC Bend It-0002`]),
            end: nullName(x[`${FX}/CC Bend It/CC Bend It-0003`]),
            expression: parseBounce(x[`${FX}/CC Bend It/CC Bend It-0001`]),
          }
        : null,
      squashExpression: parseBounce(x[`${FX}/ADBE Slider Control/ADBE Slider Control-0001`]) ?? null,
    };
  }
  return rig;
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("tools/text-anim/aep.mjs")) {
  const [file, flag] = process.argv.slice(2);
  if (flag === "--rig") {
    const out = new URL("./rig-expressions.json", import.meta.url);
    writeFileSync(out, JSON.stringify(extractRig(file), null, 2) + "\n");
    console.log(readFileSync(out, "utf8"));
  } else {
    for (const l of readAepExpressions(file)) {
      const entries = Object.entries(l.expressions);
      if (!entries.length) continue;
      console.log(`== ${l.name}`);
      for (const [path, expr] of entries)
        console.log(`   ${path.replace(`${FX}/`, "fx/").padEnd(60)} ${expr.split("\n").find((s) => s.trim()).slice(0, 70)}`);
    }
  }
}
