import { gsap } from "gsap";
import { SplitText } from "gsap/SplitText";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";

import {
  CONFIG,
  easeString,
  tween,
  type AnimConfig,
} from "./contact-link.config.ts";

gsap.registerPlugin(SplitText, DrawSVGPlugin);

/*
 * Contact link: "hello@theogil.cool" → hover "copy" → click "copied!" + check.
 *
 * Every transition tweens each target towards the values of the next state
 * (see applyState) from wherever it currently is, so transitions can be
 * interrupted at any time without jumps.
 */

type State = "default" | "hover" | "copied";

/** Horizontal shift of "copied!" off the pill centre, × link height. */
const COPIED_SHIFT = 0.14;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let section: HTMLElement | null = null;
let link: HTMLAnchorElement;
let label: HTMLElement;
let status: HTMLElement;
let split: SplitText | null = null;
let defaultChars: HTMLElement[] = [];
let crossL: HTMLElement;
let crossR: HTMLElement;
let word: HTMLElement;
/** c, o, p */
let cop: HTMLElement[];
/** Wrapper holding the overlapping "i" and "y" */
let slot: HTMLElement;
let charI: HTMLElement;
let charY: HTMLElement;
/** e, d, ! */
let extra: HTMLElement[];
let badge: SVGSVGElement;
let check: SVGPathElement;

let email = "";
let state: State = "default";
let tl: gsap.core.Timeline | null = null;
let locked = false;
let lockElapsed = false;
let lockTimer: gsap.core.Tween | null = null;
let pointerOver = false;
let focusVisible = false;
let resizeObserver: ResizeObserver | null = null;
let lastSectionWidth = -1;
let generation = 0;
let tweaks: { dispose(): void } | null = null;

const m = {
  h: 0,
  width: { default: 0, hover: 0, copied: 0 } as Record<State, number>,
  /** x of the word so that "copy" is centred */
  hoverX: 0,
  /** x of the word in the copied state */
  copiedX: 0,
  /** Distance the crosses travel to leave the pill */
  crossExit: 0,
};

const isHovered = () => pointerOver || focusVisible;

function measure() {
  const cs = getComputedStyle(link);
  const pad = parseFloat(cs.paddingLeft);
  const crossGap = parseFloat(cs.getPropertyValue("--cross-gap")) || 0;
  const parent = link.parentElement!;
  const pcs = getComputedStyle(parent);
  const maxW =
    parent.clientWidth -
    parseFloat(pcs.paddingLeft) -
    parseFloat(pcs.paddingRight);

  const h = link.offsetHeight;
  const defaultW = label.offsetWidth;
  const copyW = cop.reduce((w, el) => w + el.offsetWidth, charY.offsetWidth);
  const copiedW = word.offsetWidth;
  const crossW = crossL.offsetWidth;
  const crossInset = crossL.offsetLeft; // offsetParent = action layer = padding box
  const badgeSize = badge.clientHeight; // CSS box, unaffected by its scale
  const inset = (h - badgeSize) / 2;

  const widthDefault = Math.min(maxW, defaultW + pad * 2);
  const widthHover = Math.min(
    maxW,
    copyW + (crossInset + crossW + crossGap) * 2,
  );
  const copiedFit = pad + copiedW + crossGap + badgeSize + inset;
  const widthCopied = Math.min(maxW, Math.max(widthDefault, copiedFit));

  // Keep "copied!" left of the badge
  const maxCopiedX =
    widthCopied / 2 - inset - badgeSize - crossGap / 2 - copiedW / 2;

  m.h = h;
  m.width.default = widthDefault;
  m.width.hover = widthHover;
  m.width.copied = widthCopied;
  m.hoverX = (copiedW - copyW) / 2;
  m.copiedX = Math.min(-COPIED_SHIFT * h, maxCopiedX);
  m.crossExit = crossInset + crossW + 8;

  // Hover zone (::before): same size in every state
  const zone = Math.max(widthDefault, widthHover, widthCopied);
  link.style.setProperty("--hover-zone", `${zone}px`);
}

/** Instantly puts every target in its resting position for `s`. */
function applyState(s: State) {
  const h = m.h;
  const copied = s === "copied";

  gsap.set(defaultChars, { y: s === "default" ? 0 : -h });
  gsap.set([crossL, crossR], { y: s === "hover" ? 0 : h, x: 0, rotation: 0 });
  gsap.set([...cop, slot], { y: s === "default" ? h : 0 });
  gsap.set(extra, { y: copied ? 0 : h, scale: copied ? 1 : 0 });
  gsap.set(charI, { scale: copied ? 1 : 0 });
  gsap.set(charY, { scale: copied ? 0 : 1 });
  gsap.set(word, { x: copied ? m.copiedX : m.hoverX });
  gsap.set(badge, { scale: copied ? 1 : 0 });
  gsap.set(check, { drawSVG: copied ? "0% 100%" : "0% 0%" });
  gsap.set(link, { width: m.width[s] });
}

function start(build: (t: gsap.core.Timeline) => void) {
  tl?.kill();
  tl = gsap.timeline({
    onComplete: () => {
      tl = null;
    },
  });
  build(tl);
  tl.timeScale(CONFIG.general.speed);

  return tl;
}

/** Current value of a travelled property (px). */
function read(el: Element, prop: "y" | "width") {
  // Width: the inline px value GSAP set, whatever the box-sizing
  if (prop === "width") return parseFloat((el as HTMLElement).style.width);

  return Number(gsap.getProperty(el, prop));
}

/**
 * Hover ↔ default: tweens each target to `to` with a duration proportional to
 * the distance it has left (`distance` = full travel). An interrupted
 * transition is thus reversed at the speed of a complete one, never faster:
 * elements that went all the way take the full duration, those that barely
 * moved come back quickly, those that didn't move at all are just set.
 * Delay and stagger shrink with the furthest element of the group.
 *
 * Returns when the last moving target starts, and when the group is done.
 */
function travel(
  t: gsap.core.Timeline,
  targets: Element[],
  prop: "y" | "width",
  to: number,
  distance: number,
  c: AnimConfig,
) {
  // Can exceed 1 when caught mid-overshoot: further away → longer, same speed
  const ratios = targets.map((el) =>
    distance > 0 ? Math.min(2, Math.abs(read(el, prop) - to) / distance) : 0,
  );
  const reach = Math.max(0, ...ratios);
  const each =
    targets.length > 1 ? (c.stagger ?? 0) / (targets.length - 1) : 0;
  const ease = easeString(c.ease);
  let order = 0;
  let lastStart = 0;
  let end = 0;

  targets.forEach((el, i) => {
    const ratio = ratios[i];

    if (ratio < 0.005) {
      t.set(el, { [prop]: to }, 0);
      return;
    }

    const at = (c.delay + each * order++) * reach;
    const duration = c.duration * Math.max(ratio, CONFIG.general.minReturn);

    t.to(el, { [prop]: to, duration, ease }, at);
    lastStart = at;
    end = Math.max(end, at + duration);
  });

  return { lastStart, end };
}

/** Share of "copy" (letters + crosses) in place: 0 hidden → 1 fully in. */
function copyShown() {
  const targets = [crossL, ...cop, slot, crossR];
  const shown = targets.reduce(
    (sum, el) => sum + gsap.utils.clamp(0, 1, 1 - read(el, "y") / m.h),
    0,
  );

  return shown / targets.length;
}

/** Whether `el` (a "copy" letter) shows at least partly inside the pill. */
const isUp = (el: Element) => read(el, "y") < m.h - 0.5;

function toHover() {
  state = "hover";

  if (reducedMotion.matches) return jump("hover");

  const h = m.h;
  const c = CONFIG.toHover;

  const widthTravel = Math.abs(m.width.default - m.width.hover);

  start((t) => {
    travel(t, defaultChars, "y", -h, h, c.emailOut);
    travel(t, [crossL, ...cop, slot, crossR], "y", 0, h, c.copyIn);
    travel(t, [link], "width", m.width.hover, widthTravel, c.width);
    // Only moves when coming back from "copied!"
    t.to(word, { x: m.hoverX, ...tween(c.width) }, c.width.delay);
  });
}

function toDefault() {
  state = "default";

  if (reducedMotion.matches) return jump("default");

  const h = m.h;
  const c = CONFIG.toDefault;

  const widthTravel = Math.abs(m.width.default - m.width.hover);

  start((t) => {
    travel(t, [crossL, ...cop, slot, crossR], "y", h, h, c.copyOut);
    travel(t, defaultChars, "y", 0, h, c.emailIn);
    travel(t, [link], "width", m.width.default, widthTravel, c.width);
  });
}

/**
 * Picks the choreography from what is actually on screen rather than from the
 * state: a click early in default → hover (email still mostly there, "copy"
 * barely in) is closer to the touch flow than to "copy" → "copied!".
 */
function toCopied() {
  state = "copied";

  if (reducedMotion.matches) return jump("copied");

  if (copyShown() >= CONFIG.general.hoverPathFrom) hoverToCopied();
  else defaultToCopied();
}

function hoverToCopied() {
  const h = m.h;
  const c = CONFIG.hoverToCopied;

  start((t) => {
    // Catch-up: finish what the hover entrance had left, by distance (all
    // no-ops when it was complete). Email first, then "copy" as a wave.
    const email = travel(t, defaultChars, "y", -h, h, c.emailOut);
    const copy = travel(t, [crossL, ...cop, slot, crossR], "y", 0, h, c.copyIn);
    // "copy" → "copied!" starts once the email is gone and every "copy"
    // letter is on its way
    const o = Math.max(email.end, copy.lastStart);

    // Crosses roll out on their respective sides (at their current height)
    t.to(
      crossL,
      { x: -m.crossExit, rotation: -180, ...tween(c.crossesOut) },
      o + c.crossesOut.delay,
    )
      .to(
        crossR,
        { x: m.crossExit, rotation: 180, ...tween(c.crossesOut) },
        o + c.crossesOut.delay,
      )
      // "y" → "i", then "ed!"
      .to(charY, { scale: 0, ...tween(c.yOut) }, o + c.yOut.delay)
      .set(extra, { y: 0 }, 0)
      .to(
        [charI, ...extra],
        { scale: 1, ...tween(c.copiedIn) },
        o + c.copiedIn.delay,
      )
      // The pill is independent from the letters: not held back
      .to(link, { width: m.width.copied, ...tween(c.width) }, c.width.delay)
      .to(word, { x: m.copiedX, ...tween(c.width) }, c.width.delay)
      .to(badge, { scale: 1, ...tween(c.badgeIn) }, o + c.badgeIn.delay)
      .to(
        check,
        { drawSVG: "0% 100%", ...tween(c.checkDraw) },
        o + c.checkDraw.delay,
      );
  });
}

/**
 * Straight from the email to "copied!": touch devices, and clicks early in
 * default → hover (whatever already moved continues from where it is).
 */
function defaultToCopied() {
  const h = m.h;
  const c = CONFIG.defaultToCopied;
  const hc = CONFIG.hoverToCopied;

  start((t) => {
    travel(t, defaultChars, "y", -h, h, c.emailOut);
    // Crosses that started to come in go back down
    travel(t, [crossL, crossR], "y", h, h, CONFIG.toDefault.copyOut);

    // "y" → "i": instant while hidden below the pill, animated otherwise
    if (isUp(slot)) {
      t.to(charY, { scale: 0, ...tween(hc.yOut) }, 0).to(
        charI,
        { scale: 1, ...tween({ ...hc.copiedIn, stagger: undefined }) },
        0,
      );
    } else {
      t.set(charY, { scale: 0 }, 0).set(charI, { scale: 1 }, 0);
    }

    // Same for the shift of the word
    if ([...cop, slot].some(isUp)) {
      t.to(word, { x: m.copiedX, ...tween(c.width) }, c.width.delay);
    } else {
      t.set(word, { x: m.copiedX }, 0);
    }

    t.set(extra, { scale: 1 }, 0);
    travel(t, [...cop, slot, ...extra], "y", 0, h, c.copiedIn);

    t.to(link, { width: m.width.copied, ...tween(c.width) }, c.width.delay)
      .to(badge, { scale: 1, ...tween(c.badgeIn) }, c.badgeIn.delay)
      .to(
        check,
        { drawSVG: "0% 100%", ...tween(c.checkDraw) },
        c.checkDraw.delay,
      );
  });
}

function copiedToDefault() {
  state = "default";

  const done = () => {
    applyState("default");
    unlock();
  };

  if (reducedMotion.matches) {
    tl?.kill();
    tl = null;
    done();
    return;
  }

  const h = m.h;
  const c = CONFIG.copiedToDefault;

  start((t) => {
    t.to(badge, { scale: 0, ...tween(c.badgeOut) }, c.badgeOut.delay)
      .to(
        [...cop, slot, ...extra],
        { y: h, ...tween(c.copiedOut) },
        c.copiedOut.delay,
      )
      .to(defaultChars, { y: 0, ...tween(c.emailIn) }, c.emailIn.delay)
      .to(link, { width: m.width.default, ...tween(c.width) }, c.width.delay);
  }).eventCallback("onComplete", () => {
    tl = null;
    done();
  });
}

function jump(s: State) {
  tl?.kill();
  tl = null;
  applyState(s);
}

function unlock() {
  locked = false;
  lockElapsed = false;
  status.textContent = "";

  if (isHovered()) toHover();
}

function maybeRelease() {
  if (state === "copied" && lockElapsed && !isHovered()) copiedToDefault();
}

function onEnter() {
  if (locked || state === "hover") return;

  toHover();
}

function onLeave() {
  if (isHovered()) return;

  if (locked) {
    maybeRelease();
    return;
  }

  if (state === "hover") toDefault();
}

function onPointerEnter(e: PointerEvent) {
  if (e.pointerType === "touch") return;

  pointerOver = true;
  onEnter();
}

function onPointerLeave(e: PointerEvent) {
  if (e.pointerType === "touch") return;

  pointerOver = false;
  onLeave();
}

function onFocus() {
  if (!link.matches(":focus-visible")) return;

  focusVisible = true;
  onEnter();
}

function onBlur() {
  focusVisible = false;
  onLeave();
}

async function writeClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Insecure context or denied permission: legacy fallback
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.append(textarea);
    textarea.select();

    let ok = false;

    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }

    textarea.remove();
    link.focus({ preventScroll: true });

    return ok;
  }
}

async function onClick(e: MouseEvent) {
  // Outside the pill, in the hover zone (::before): the pill itself is fully
  // covered by .contact__link__clip, so only the zone targets the link.
  // detail = 0 for keyboard activation (Enter), which must still copy.
  if (e.target === link && e.detail > 0) {
    e.preventDefault();
    return;
  }

  // Let new-tab / new-window clicks open the mail client as usual
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
    return;
  }

  e.preventDefault();

  if (locked) return;

  locked = true;

  const copied = await writeClipboard(email);

  if (!copied) {
    locked = false;
    window.location.href = link.href;
    return;
  }

  status.textContent = "Email address copied to clipboard";
  toCopied();

  // On GSAP's clock (not setTimeout) so it stays in sync with the animations
  lockTimer?.kill();
  lockTimer = gsap.delayedCall(CONFIG.general.lock, () => {
    lockTimer = null;
    lockElapsed = true;
    maybeRelease();
  });
}

function onResize(entries: ResizeObserverEntry[]) {
  const width = entries[0]?.contentRect.width ?? -1;

  if (width === lastSectionWidth) return;

  lastSectionWidth = width;

  // Finish whatever is running (fires its callbacks), then re-layout
  tl?.progress(1);
  measure();
  tl?.kill();
  tl = null;
  applyState(state);
}

export const CONTACT_LINK = {
  async enable() {
    section = document.querySelector<HTMLElement>(".contact");
    const el = section?.querySelector<HTMLAnchorElement>(".contact__link");

    if (!section || !el) return;

    const current = ++generation;

    await document.fonts.ready;

    if (current !== generation) return;

    link = el;
    label = link.querySelector('[data-layer="default"]')!;
    status = section.querySelector("[data-contact-status]")!;
    crossL = link.querySelector('[data-cross="left"]')!;
    crossR = link.querySelector('[data-cross="right"]')!;
    word = link.querySelector("[data-word]")!;
    cop = [...link.querySelectorAll<HTMLElement>("[data-char='']")];
    slot = link.querySelector("[data-slot]")!;
    charI = link.querySelector('[data-char="i"]')!;
    charY = link.querySelector('[data-char="y"]')!;
    extra = [...link.querySelectorAll<HTMLElement>('[data-char="extra"]')];
    badge = link.querySelector(".contact__link__badge")!;
    check = link.querySelector("[data-check]")!;

    email = link.href.replace(/^mailto:/, "");

    split = SplitText.create(label, {
      type: "chars",
      charsClass: "contact__link__char",
      tag: "span",
      aria: "none",
    });
    defaultChars = split.chars as HTMLElement[];

    const srLabel = link.querySelector("[data-contact-label]");

    if (srLabel) srLabel.textContent = `Copy email address ${email}`;

    measure();
    applyState(state);
    section.classList.add("is-enhanced");

    link.addEventListener("pointerenter", onPointerEnter);
    link.addEventListener("pointerleave", onPointerLeave);
    link.addEventListener("focus", onFocus);
    link.addEventListener("blur", onBlur);
    link.addEventListener("click", onClick);

    resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(section);

    // Timing panel: always in dev, in builds with ?tweak
    if (
      import.meta.env.DEV ||
      new URLSearchParams(location.search).has("tweak")
    ) {
      const { mountTweaks } = await import("./contact-link.tweaks.ts");

      if (current === generation) tweaks = mountTweaks();
    }
  },
  disable() {
    generation++;

    if (!section || !link) return;

    link.removeEventListener("pointerenter", onPointerEnter);
    link.removeEventListener("pointerleave", onPointerLeave);
    link.removeEventListener("focus", onFocus);
    link.removeEventListener("blur", onBlur);
    link.removeEventListener("click", onClick);

    resizeObserver?.disconnect();
    resizeObserver = null;
    tweaks?.dispose();
    tweaks = null;
    lastSectionWidth = -1;

    lockTimer?.kill();
    lockTimer = null;
    tl?.kill();
    tl = null;

    split?.revert();
    split = null;
    gsap.set(
      [crossL, crossR, word, ...cop, slot, charI, charY, ...extra, badge],
      { clearProps: "transform" },
    );
    gsap.set(link, { clearProps: "width" });
    link.style.removeProperty("--hover-zone");
    gsap.set(check, { clearProps: "strokeDasharray,strokeDashoffset" });

    section.classList.remove("is-enhanced");
    state = "default";
    locked = lockElapsed = pointerOver = focusVisible = false;
    section = null;
  },
};
