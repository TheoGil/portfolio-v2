import { gsap } from "gsap";

/*
 * Side panels: one <dialog class="side-panel"> per work item, opened by a
 * [data-side-panel-open="<dialog id>"] button.
 *
 * showModal() handles the a11y heavy lifting (top layer, rest of the page
 * inert so focus is trapped, Esc / back gesture). The dialog's [open] state is
 * decoupled from what's on screen: closing calls dialog.close() right away, so
 * the page is interactive again immediately, while `.is-visible` keeps the
 * dialog rendered (and inert) until the slide out is done. Re-opening mid-close
 * just calls showModal() again and the tween heads back from wherever it is.
 *
 * Every way of closing (close button, Esc, click outside) ends in
 * dialog.close(), so the `close` event is the single exit path.
 */

const OPEN = { duration: 0.7, ease: "expo.out" };
const CLOSE = { duration: 0.45, ease: "power3.inOut" };
/** Fade used instead of the slide when the user prefers reduced motion. */
const FADE = { duration: 0.2, ease: "none" };
/** Shortest tween when interrupted close to the end. */
const MIN_DURATION = 0.12;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

interface Panel {
  dialog: HTMLDialogElement;
  tween: gsap.core.Tween | null;
  /** Element that gets focus back on close. */
  opener: HTMLElement | null;
  /** Whether the current pointer press started outside the panel. */
  pressedOutside: boolean;
}

const panels = new Map<string, Panel>();
let controller: AbortController | null = null;

/** Videos of the main content paused by an open panel, to resume on close. */
const pausedVideos = new Set<HTMLVideoElement>();

function pauseVideos() {
  document
    .querySelectorAll<HTMLVideoElement>("main video")
    .forEach((video) => {
      if (!video.paused) {
        video.pause();
        pausedVideos.add(video);
      }
    });
}

function resumeVideos() {
  pausedVideos.forEach((video) => {
    // Autoplaying muted videos may still be refused (e.g. power saving)
    video.play().catch(() => {});
  });
  pausedVideos.clear();
}

/**
 * Tweens the dialog's --progress (0 closed, 1 open) from its current value.
 * CSS maps it to the panel's slide (or fade with reduced motion) and to the
 * overlay's opacity, so both always move together.
 */
function animate(p: Panel, open: boolean, onComplete?: () => void) {
  p.tween?.kill();

  const target = open ? 1 : 0;
  const current =
    parseFloat(p.dialog.style.getPropertyValue("--progress")) || 0;
  const timing = reducedMotion.matches ? FADE : open ? OPEN : CLOSE;

  p.tween = gsap.to(p.dialog, {
    "--progress": target,
    ease: timing.ease,
    // Scaled by the distance left, so a reversal keeps a steady speed
    duration: Math.max(
      MIN_DURATION,
      timing.duration * Math.abs(target - current),
    ),
    onComplete: () => {
      p.tween = null;
      onComplete?.();
    },
  });
}

function open(p: Panel, opener: HTMLElement, fromPointer: boolean) {
  p.opener = opener;

  if (!p.dialog.open) {
    // Set synchronously and only removed once the close animation is done:
    // close() hides the dialog right away but the close event fires a task
    // later, so adding a class from there could leave a frame without it.
    p.dialog.classList.add("is-visible");
    p.dialog.inert = false;
    p.dialog.showModal(); // Moves focus to the close button

    // When nothing had focus yet (e.g. first click on a video), Chrome shows a
    // focus ring on the close button even after a mouse click.
    // (blur first: focusing the already focused element is a no-op)
    const focused = document.activeElement;
    if (fromPointer && focused instanceof HTMLElement) {
      focused.blur();
      focused.focus({ focusVisible: false, preventScroll: true });
    }
  }

  pauseVideos();
  animate(p, true);
}

function onClose(p: Panel) {
  // Re-opened before the (async) close event fired
  if (p.dialog.open) {
    return;
  }

  p.dialog.inert = true;

  // Explicit: Safari doesn't focus buttons on click, so the native focus
  // restoration would land on <body>.
  p.opener?.focus({ preventScroll: true });

  // Right away: the page is interactive again while the panel slides out
  resumeVideos();

  animate(p, false, () => {
    // Only once fully out of view (re-opening mid-close keeps the position):
    // the next opening starts from the top
    p.dialog.querySelector(".side-panel__panel")?.scrollTo(0, 0);
    p.dialog.classList.remove("is-visible");
    p.dialog.inert = false;
  });
}

function onDocumentClick(e: MouseEvent) {
  if (!(e.target instanceof Element)) {
    return;
  }

  // The whole work item card (title, video, subtitle) is clickable, but only
  // the title is a button (see "redundant click" in Inclusive Components'
  // Cards). The full-width <li> itself isn't, so the empty sides of the row
  // aren't clickable.
  const card = e.target.closest(".work-item");
  const trigger =
    e.target.closest<HTMLElement>("[data-side-panel-open]") ??
    (card && card !== e.target
      ? card.querySelector<HTMLElement>("[data-side-panel-open]")
      : null);

  if (!trigger) {
    return;
  }

  // Let people select text in the card without opening the panel
  const isButton = e.target.closest("[data-side-panel-open]") === trigger;
  if (!isButton && window.getSelection()?.toString()) {
    return;
  }

  const p = panels.get(trigger.dataset.sidePanelOpen ?? "");
  if (p) {
    // detail is 0 when the button is activated with the keyboard
    open(p, trigger, e.detail > 0);
  }
}

export const SIDE_PANEL = {
  enable() {
    controller = new AbortController();
    const { signal } = controller;

    document
      .querySelectorAll<HTMLDialogElement>("dialog.side-panel")
      .forEach((dialog) => {
        const p: Panel = {
          dialog,
          tween: null,
          opener: null,
          pressedOutside: false,
        };
        panels.set(dialog.id, p);

        dialog.addEventListener("close", () => onClose(p), { signal });

        dialog
          .querySelectorAll("[data-side-panel-close]")
          .forEach((button) =>
            button.addEventListener("click", () => dialog.close(), { signal }),
          );

        // Click outside: the dialog is a transparent full-viewport wrapper
        // around the panel. Both the press and the release must happen outside,
        // so selecting text in the panel and releasing outside doesn't close it.
        dialog.addEventListener(
          "pointerdown",
          (e) => {
            p.pressedOutside = e.target === dialog;
          },
          { signal },
        );
        dialog.addEventListener(
          "click",
          (e) => {
            if (e.target === dialog && p.pressedOutside) {
              dialog.close();
            }
            p.pressedOutside = false;
          },
          { signal },
        );
      });

    document.addEventListener("click", onDocumentClick, { signal });
  },
  disable() {
    controller?.abort();
    controller = null;

    panels.forEach((p) => {
      p.tween?.kill();
      if (p.dialog.open) {
        p.dialog.close();
      }
      p.dialog.classList.remove("is-visible");
      p.dialog.inert = false;
      p.dialog.style.removeProperty("--progress");
    });
    panels.clear();
    resumeVideos();
  },
};
