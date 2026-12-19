import { gsap } from "gsap";
import { SplitText } from "gsap/SplitText";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";

import { CONFIG, tween } from "./contact-link.config.ts";

gsap.registerPlugin(SplitText, DrawSVGPlugin);

/*
 * Contact link: "hello@theogil.cool" → hover "copy" → click "copied!" + check.
 *
 * Every transition tweens each target towards the values of the next state
 * (see applyState) from wherever it currently is, so transitions can be
 * interrupted at any time without jumps.
 */

type State = "default" | "hover" | "copied";
type Transition = "toHover" | "toDefault" | "toCopied" | "copiedToDefault";

/** Never make an interrupted return faster than this fraction of its nominal duration. */
const MIN_PROGRESS = 0.15;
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
let tlKind: Transition | null = null;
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

/**
 * Velocity rule: when reversing a hover/unhover transition mid-way, the
 * return only has to cover the distance travelled so far, so it is sped up
 * proportionally (interrupted at 50% → returns in 50% of its duration).
 */
function timeScaleFor(kind: Transition) {
  if (!tl || !tl.isActive() || !tlKind) return 1;

  const previous = tlKind;
  const reversing =
    (kind === "toHover" && previous === "toDefault") ||
    (kind === "toDefault" && previous === "toHover");

  if (!reversing) return 1;

  const settle =
    previous === "toHover"
      ? CONFIG.general.settleHover
      : CONFIG.general.settleDefault;
  const progress = Math.min(1, tl.time() / settle);

  return 1 / Math.max(progress, MIN_PROGRESS);
}

function start(kind: Transition, build: (t: gsap.core.Timeline) => void) {
  const timeScale = timeScaleFor(kind);

  tl?.kill();
  tl = gsap.timeline({
    onComplete: () => {
      tl = null;
      tlKind = null;
    },
  });
  tlKind = kind;
  build(tl);
  tl.timeScale(timeScale * CONFIG.general.speed);

  return tl;
}

function toHover() {
  state = "hover";

  if (reducedMotion.matches) return jump("hover");

  const h = m.h;
  const c = CONFIG.toHover;

  start("toHover", (t) => {
    t.to(defaultChars, { y: -h, ...tween(c.emailOut) }, c.emailOut.delay)
      .to(
        [crossL, ...cop, slot, crossR],
        { y: 0, ...tween(c.copyIn) },
        c.copyIn.delay,
      )
      .to(link, { width: m.width.hover, ...tween(c.width) }, c.width.delay)
      .to(word, { x: m.hoverX, ...tween(c.width) }, c.width.delay);
  });
}

function toDefault() {
  state = "default";

  if (reducedMotion.matches) return jump("default");

  const h = m.h;
  const c = CONFIG.toDefault;

  start("toDefault", (t) => {
    t.to(
      [crossL, ...cop, slot, crossR],
      { y: h, ...tween(c.copyOut) },
      c.copyOut.delay,
    )
      .to(defaultChars, { y: 0, ...tween(c.emailIn) }, c.emailIn.delay)
      .to(link, { width: m.width.default, ...tween(c.width) }, c.width.delay);
  });
}

function toCopied() {
  const from = state;

  state = "copied";

  if (reducedMotion.matches) return jump("copied");

  if (from === "hover") hoverToCopied();
  else defaultToCopied();
}

function hoverToCopied() {
  const h = m.h;
  const c = CONFIG.hoverToCopied;

  start("toCopied", (t) => {
    // Finish whatever the hover entrance had left (no-ops when complete)
    t.to(defaultChars, { y: -h, ...tween(CONFIG.toHover.emailOut) }, 0)
      .to([...cop, slot], { y: 0, ...tween({ ...c.copiedIn, stagger: 0 }) }, 0)
      // Crosses roll out on their respective sides
      .to(
        crossL,
        { x: -m.crossExit, y: 0, rotation: -180, ...tween(c.crossesOut) },
        c.crossesOut.delay,
      )
      .to(
        crossR,
        { x: m.crossExit, y: 0, rotation: 180, ...tween(c.crossesOut) },
        c.crossesOut.delay,
      )
      // "y" → "i", then "ed!"
      .to(charY, { scale: 0, ...tween(c.yOut) }, c.yOut.delay)
      .set(extra, { y: 0 }, 0)
      .to([charI, ...extra], { scale: 1, ...tween(c.copiedIn) }, c.copiedIn.delay)
      .to(link, { width: m.width.copied, ...tween(c.width) }, c.width.delay)
      .to(word, { x: m.copiedX, ...tween(c.width) }, c.width.delay)
      .to(badge, { scale: 1, ...tween(c.badgeIn) }, c.badgeIn.delay)
      .to(
        check,
        { drawSVG: "0% 100%", ...tween(c.checkDraw) },
        c.checkDraw.delay,
      );
  });
}

/** Touch devices: straight from the email to "copied!" */
function defaultToCopied() {
  const h = m.h;
  const c = CONFIG.defaultToCopied;

  start("toCopied", (t) => {
    t.to(defaultChars, { y: -h, ...tween(c.emailOut) }, c.emailOut.delay)
      .set([charI, ...extra], { scale: 1 }, 0)
      .set(charY, { scale: 0 }, 0)
      .set(word, { x: m.copiedX }, 0)
      .to(
        [...cop, slot, ...extra],
        { y: 0, ...tween(c.copiedIn) },
        c.copiedIn.delay,
      )
      .to(link, { width: m.width.copied, ...tween(c.width) }, c.width.delay)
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
    tl = tlKind = null;
    done();
    return;
  }

  const h = m.h;
  const c = CONFIG.copiedToDefault;

  start("copiedToDefault", (t) => {
    t.to(badge, { scale: 0, ...tween(c.badgeOut) }, c.badgeOut.delay)
      .to(
        [...cop, slot, ...extra],
        { y: h, ...tween(c.copiedOut) },
        c.copiedOut.delay,
      )
      .to(defaultChars, { y: 0, ...tween(c.emailIn) }, c.emailIn.delay)
      .to(link, { width: m.width.default, ...tween(c.width) }, c.width.delay);
  }).eventCallback("onComplete", () => {
    tl = tlKind = null;
    done();
  });
}

function jump(s: State) {
  tl?.kill();
  tl = tlKind = null;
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
  tl = tlKind = null;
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
    tl = tlKind = null;

    split?.revert();
    split = null;
    gsap.set(
      [crossL, crossR, word, ...cop, slot, charI, charY, ...extra, badge],
      { clearProps: "transform" },
    );
    gsap.set(link, { clearProps: "width" });
    gsap.set(check, { clearProps: "strokeDasharray,strokeDashoffset" });

    section.classList.remove("is-enhanced");
    state = "default";
    locked = lockElapsed = pointerOver = focusVisible = false;
    section = null;
  },
};
