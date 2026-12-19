import { gsap } from "gsap";
import { Pane, type FolderApi } from "tweakpane";

import {
  CONFIG,
  DEFAULT_CONFIG,
  easeString,
  type AnimConfig,
  type EaseConfig,
} from "./contact-link.config.ts";

/*
 * Tweakpane panel for the contact link timings. Edits CONFIG in place (read by
 * every new transition), persists to localStorage, and can copy the result as
 * JSON to paste back into contact-link.config.ts.
 */

const STORAGE_KEY = "contact-link-tweaks";

const EASES = [
  "none",
  "power1.in",
  "power1.out",
  "power1.inOut",
  "power2.in",
  "power2.out",
  "power2.inOut",
  "power3.in",
  "power3.out",
  "power3.inOut",
  "power4.in",
  "power4.out",
  "power4.inOut",
  "sine.in",
  "sine.out",
  "sine.inOut",
  "expo.in",
  "expo.out",
  "expo.inOut",
  "circ.in",
  "circ.out",
  "circ.inOut",
  "back.in",
  "back.out",
  "back.inOut",
  "elastic.in",
  "elastic.out",
  "elastic.inOut",
  "bounce.out",
];

const TRANSITION_TITLES: Record<string, string> = {
  toHover: "Default → hover",
  toDefault: "Hover → default",
  hoverToCopied: "Hover → copied",
  defaultToCopied: "Default → copied (touch, early click)",
  copiedToDefault: "Copied → default",
};

const ANIM_TITLES: Record<string, string> = {
  // Section-specific titles first ("<transition>.<anim>")
  "hoverToCopied.emailOut": "Catch-up: email out",
  "hoverToCopied.copyIn": "Catch-up: copy + crosses in",
  emailOut: "Email out",
  emailIn: "Email in",
  copyIn: "Copy + crosses in",
  copyOut: "Copy + crosses out",
  copiedIn: "Copied letters in",
  copiedOut: "Copied letters out",
  crossesOut: "Crosses roll out",
  yOut: "Y scale out",
  width: "Width (+ label shift)",
  badgeIn: "Badge in",
  badgeOut: "Badge out",
  checkDraw: "Check draw",
};

type Section = Record<string, AnimConfig>;

/** Copies values of `source` into `target` for keys `target` knows about. */
function assignKnown(target: Record<string, unknown>, source: unknown) {
  if (!source || typeof source !== "object") return;

  const src = source as Record<string, unknown>;

  for (const key of Object.keys(target)) {
    if (!(key in src)) continue;

    const value = target[key];

    if (value && typeof value === "object") {
      assignKnown(value as Record<string, unknown>, src[key]);
    } else if (typeof src[key] === typeof value) {
      target[key] = src[key];
    }
  }
}

function load() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);

    if (saved) assignKnown(CONFIG, JSON.parse(saved));
  } catch {
    // Corrupt storage: keep defaults
  }
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(CONFIG));
}

/** Small plot of the ease curve, appended inside a folder. */
function createCurve(folder: FolderApi, ease: EaseConfig) {
  const canvas = document.createElement("canvas");
  const dpr = window.devicePixelRatio || 1;
  const width = 240;
  const height = 70;

  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.cssText = `display:block;width:calc(100% - 8px);height:${height}px;margin:4px;border-radius:2px;background:var(--in-bg, #2d2e33)`;

  folder.element.querySelector(".tp-fldv_c")?.append(canvas);

  const ctx = canvas.getContext("2d")!;

  const draw = () => {
    const fn = gsap.parseEase(easeString(ease));
    const samples = Array.from({ length: 121 }, (_, i) => fn(i / 120));
    const lo = Math.min(0, ...samples);
    const hi = Math.max(1, ...samples);
    const pad = 6;
    const toY = (v: number) =>
      pad + (1 - (v - lo) / (hi - lo)) * (height - pad * 2);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // 0 and 1 guides
    ctx.strokeStyle = "rgba(255,255,255,0.15)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, toY(0));
    ctx.lineTo(width, toY(0));
    ctx.moveTo(0, toY(1));
    ctx.lineTo(width, toY(1));
    ctx.stroke();

    ctx.strokeStyle = "#fcf7f3";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    samples.forEach((v, i) => {
      const x = (i / 120) * width;

      if (i === 0) ctx.moveTo(x, toY(v));
      else ctx.lineTo(x, toY(v));
    });
    ctx.stroke();
  };

  draw();

  return draw;
}

function addAnim(
  parent: FolderApi,
  section: string,
  key: string,
  anim: AnimConfig,
) {
  const folder = parent.addFolder({
    title: ANIM_TITLES[`${section}.${key}`] ?? ANIM_TITLES[key] ?? key,
    expanded: false,
  });

  folder.addBinding(anim, "duration", { min: 0, max: 2, step: 0.01 });
  folder.addBinding(anim, "delay", { min: 0, max: 1, step: 0.01 });

  if (anim.stagger !== undefined) {
    folder.addBinding(anim, "stagger", {
      label: "stagger (total)",
      min: 0,
      max: 1,
      step: 0.005,
    });
  }

  const type = folder.addBinding(anim.ease, "type", {
    label: "ease",
    options: EASES.map((e) => ({ text: e, value: e })),
  });
  const a = folder.addBinding(anim.ease, "a", { min: 0, max: 4, step: 0.05 });
  const b = folder.addBinding(anim.ease, "b", {
    label: "period",
    min: 0.05,
    max: 1.5,
    step: 0.01,
  });

  const draw = createCurve(folder, anim.ease);

  const sync = () => {
    const t = anim.ease.type;
    const elastic = t.startsWith("elastic");
    const back = t.startsWith("back");

    a.hidden = !elastic && !back;
    a.label = elastic ? "amplitude" : "overshoot";
    b.hidden = !elastic;
    draw();
  };

  sync();
  type.on("change", sync);
  a.on("change", draw);
  b.on("change", draw);

  return sync;
}

export function mountTweaks() {
  load();

  const container = document.createElement("div");
  container.style.cssText =
    "position:fixed;top:8px;right:8px;z-index:10000;width:300px;max-height:calc(100vh - 16px);overflow:auto;";
  document.body.append(container);

  const pane = new Pane({ title: "Contact link timings", container });
  const syncs: (() => void)[] = [];

  const general = pane.addFolder({ title: "General" });
  general.addBinding(CONFIG.general, "speed", {
    label: "speed ×",
    min: 0.1,
    max: 2,
    step: 0.05,
  });
  general.addBinding(CONFIG.general, "lock", {
    label: "copied lock (s)",
    min: 0.5,
    max: 6,
    step: 0.1,
  });
  general.addBinding(CONFIG.general, "minReturn", {
    label: "min. return ×",
    min: 0,
    max: 1,
    step: 0.01,
  });
  general.addBinding(CONFIG.general, "hoverPathFrom", {
    label: "click: hover path from",
    min: 0,
    max: 1,
    step: 0.01,
  });

  for (const [key, title] of Object.entries(TRANSITION_TITLES)) {
    const section = CONFIG[key as keyof typeof CONFIG] as unknown as Section;
    const folder = pane.addFolder({ title, expanded: false });

    for (const [animKey, anim] of Object.entries(section)) {
      syncs.push(addAnim(folder, key, animKey, anim));
    }
  }

  pane.addBlade({ view: "separator" });

  pane.addButton({ title: "Copy config (JSON)" }).on("click", () => {
    const json = JSON.stringify(CONFIG, null, 2);

    console.log(json);
    navigator.clipboard.writeText(json).catch(() => {});
  });

  pane.addButton({ title: "Reset to defaults" }).on("click", () => {
    assignKnown(CONFIG, structuredClone(DEFAULT_CONFIG));
    localStorage.removeItem(STORAGE_KEY);
    pane.refresh();
    syncs.forEach((sync) => sync());
  });

  pane.on("change", save);

  return {
    dispose() {
      pane.dispose();
      container.remove();
    },
  };
}
