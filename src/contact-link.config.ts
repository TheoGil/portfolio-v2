/*
 * Timings of the contact link animations (seconds).
 * Live-editable through the Tweakpane panel (dev, or any build with ?tweak).
 */

export type EaseConfig = {
  /** GSAP ease name, e.g. "elastic.out", "back.in", "power2.out" */
  type: string;
  /** elastic: amplitude / back: overshoot */
  a: number;
  /** elastic: period */
  b: number;
};

export type AnimConfig = {
  duration: number;
  /** Start time inside its transition's timeline */
  delay: number;
  /** Total stagger spread across the targets (GSAP stagger.amount) */
  stagger?: number;
  ease: EaseConfig;
};

const anim = (
  duration: number,
  delay: number,
  type: string,
  a = 1,
  b = 0.3,
  stagger?: number,
): AnimConfig => ({
  duration,
  delay,
  ...(stagger !== undefined && { stagger }),
  ease: { type, a, b },
});

export const DEFAULT_CONFIG = {
  general: {
    /** Global speed multiplier applied to every transition */
    speed: 1,
    /** How long the link stays in its copied state (s) */
    lock: 2.5,
    /**
     * Hover ↔ default: each element's duration is scaled by the distance it
     * has left to travel (so nothing moves faster than in a full transition),
     * but never below this fraction of the nominal duration.
     */
    minReturn: 0.3,
    /**
     * Click during default ↔ hover: share of "copy" (letters + crosses)
     * already in place from which "Hover → copied" plays (after a catch-up);
     * below it, "Default → copied" plays instead.
     */
    hoverPathFrom: 0.5,
  },
  toHover: {
    emailOut: anim(0.16, 0, "back.in", 1.7, 0.3, 0.25),
    copyIn: anim(0.93, 0.07, "elastic.out", 0.5, 0.3, 0.33),
    width: anim(1.5, 0.2, "elastic.out", 2.2, 0.7),
  },
  toDefault: {
    copyOut: anim(0.5, 0, "power3.out", 1.7, 0.3, 0.08),
    emailIn: anim(0.78, 0, "elastic.out", 1.05, 0.55, 0.1),
    width: anim(1.5, 0, "elastic.out", 2.2, 1.5),
  },
  hoverToCopied: {
    /** Catch-up when clicked mid-hover: email letters still leaving */
    emailOut: anim(0.16, 0, "power2.in", 1, 0.3, 0.1),
    /** Catch-up when clicked mid-hover: "copy" + crosses still entering */
    copyIn: anim(0.6, 0, "elastic.out", 1, 0.4, 0.15),
    crossesOut: anim(0.5, 0, "back.in", 1.7),
    yOut: anim(0.3, 0, "back.in", 2),
    copiedIn: anim(0.6, 0.3, "elastic.out", 1, 0.4, 0.2),
    width: anim(0.9, 0.13, "elastic.out", 2.2, 0.55),
    badgeIn: anim(1, 0.3, "elastic.out", 1, 0.3),
    checkDraw: anim(0.27, 0.5, "power1.inOut"),
  },
  /** Touch devices (no hover state), and clicks early in default → hover */
  defaultToCopied: {
    emailOut: anim(0.16, 0, "back.in", 1.7, 0.3, 0.2),
    copiedIn: anim(0.7, 0.07, "elastic.out", 1, 0.3, 0.3),
    width: anim(0.9, 0.13, "elastic.out", 2.2, 0.55),
    badgeIn: anim(0.5, 0.3, "elastic.out", 1, 0.4),
    checkDraw: anim(0.27, 0.42, "power1.inOut"),
  },
  copiedToDefault: {
    badgeOut: anim(0.25, 0, "back.in", 1.7),
    copiedOut: anim(0.16, 0.05, "back.in", 1.7, 0.3, 0.1),
    emailIn: anim(1, 0.15, "elastic.out", 1, 0.55, 0.25),
    width: anim(0.8, 0.15, "elastic.out", 2.2, 0.55),
  },
};

export type Config = typeof DEFAULT_CONFIG;

/** Live config, mutated in place by the tweak panel. */
export const CONFIG: Config = structuredClone(DEFAULT_CONFIG);

export function easeString({ type, a, b }: EaseConfig) {
  if (type.startsWith("elastic")) return `${type}(${a}, ${b})`;
  if (type.startsWith("back")) return `${type}(${a})`;

  return type;
}

/** Tween vars (duration, ease, stagger) for an animation config. */
export function tween(c: AnimConfig) {
  return {
    duration: c.duration,
    ease: easeString(c.ease),
    ...(c.stagger !== undefined && { stagger: { amount: c.stagger } }),
  };
}
