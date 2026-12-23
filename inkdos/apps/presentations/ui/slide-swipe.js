// Moves to another slide with a finger on the empty part of the slide.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});

  // Touch navigation follows the thumbnail rail: horizontal when thumbnails are below,
  // vertical when thumbnails are arranged in the side rail. Gestures on slide objects remain editing gestures.
  function install({ session, viewport, shell, stage, canvas, goTo }) {
    let touch = null;
    const isBlankCanvas = (target) => target === canvas || target === shell || target === stage;
    function thumbnailAxis() {
      return globalThis.matchMedia?.("(orientation: portrait) and (max-width: 699.98px)").matches ? "x" : "y";
    }
    viewport.addEventListener(
      "touchstart",
      (e) => {
        if (
          e.touches.length !== 1 ||
          !isBlankCanvas(e.target) ||
          e.target.closest?.("[data-object-id],[data-p1-handle]")
        ) {
          touch = null;
          return;
        }
        const t = e.touches[0];
        touch = { x: t.clientX, y: t.clientY, axis: thumbnailAxis(), moved: false };
      },
      { passive: true },
    );
    viewport.addEventListener(
      "touchmove",
      (e) => {
        if (!touch || e.touches.length !== 1) return;
        const t = e.touches[0],
          dx = t.clientX - touch.x,
          dy = t.clientY - touch.y,
          delta = touch.axis === "x" ? dx : dy;
        const cross = touch.axis === "x" ? dy : dx;
        if (Math.abs(delta) < 8 || Math.abs(delta) < Math.abs(cross) * 1.15) return;
        touch.moved = true;
        if (e.cancelable) e.preventDefault();
      },
      { passive: false },
    );
    viewport.addEventListener(
      "touchend",
      (e) => {
        if (!touch) return;
        const state = touch;
        touch = null;
        if (!state.moved) return;
        const t = e.changedTouches?.[0];
        if (!t) return;
        const delta = state.axis === "x" ? t.clientX - state.x : t.clientY - state.y;
        if (Math.abs(delta) < 45) return;
        const direction = delta < 0 ? 1 : -1;
        const target = Math.max(0, Math.min(session.slides.length - 1, session.currentIndex + direction));
        if (target !== session.currentIndex) goTo(target);
      },
      { passive: true },
    );
    viewport.addEventListener(
      "touchcancel",
      () => {
        touch = null;
      },
      { passive: true },
    );
  }

  NS.SlideSwipe = Object.freeze({ install });
})(globalThis);
