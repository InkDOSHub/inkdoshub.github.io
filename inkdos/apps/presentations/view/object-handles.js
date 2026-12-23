// The frame and the handles of the selected object: dragging them moves, turns or resizes it.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { EMU, baseBox } = NS.ShapeDrawing;
  // surface: the page's slide (slide-surface.js), which knows what is selected and what is being edited.
  function create(surface) {
    let gesture = null;
    function overlayBox(overlay, o) {
      overlay.style.left = o.x / EMU + "px";
      overlay.style.top = o.y / EMU + "px";
      overlay.style.width = Math.max(2, o.w / EMU) + "px";
      overlay.style.height = Math.max(2, o.h / EMU) + "px";
      overlay.style.transform = o.rotation ? `rotate(${o.rotation}deg)` : "none";
    }
    function rotatedPoint(x, y, cx, cy, deg) {
      if (!deg) return { x, y };
      const r = (deg * Math.PI) / 180,
        dx = x - cx,
        dy = y - cy,
        c = Math.cos(r),
        s = Math.sin(r);
      return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
    }
    function positionHandle(h, o) {
      const x = o.x / EMU,
        y = o.y / EMU,
        w = o.w / EMU,
        hh = o.h / EMU,
        cx = x + w / 2,
        cy = y + hh / 2,
        kind = h.dataset.p1Handle;
      let px = cx,
        py = y - 18;
      if (kind === "rotate") {
        px = x + w;
        py = y - 18;
      } else if (kind === "resize") {
        px = x + w;
        py = y + hh;
      }
      const p = rotatedPoint(px, py, cx, cy, o.rotation || 0);
      h.style.left = p.x + "px";
      h.style.top = p.y + "px";
    }
    function positionHandles(o) {
      for (const h of surface.canvas.querySelectorAll(".ppt-p1-handle"))
        if (h.dataset.objectId === o.id) positionHandle(h, o);
    }
    function makeHandle(kind, label, o) {
      const h = document.createElement("span");
      h.className = "ppt-p1-handle " + kind;
      h.dataset.p1Handle = kind;
      h.dataset.objectId = o.id;
      h.setAttribute("role", "button");
      h.setAttribute("aria-label", label);
      positionHandle(h, o);
      h.addEventListener("pointerdown", startGesture);
      return h;
    }
    function coords(e) {
      const slide = surface.session.currentSlide,
        rect = surface.canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) * slide.widthEmu) / Math.max(1, rect.width),
        y: ((e.clientY - rect.top) * slide.heightEmu) / Math.max(1, rect.height),
      };
    }
    function beginGesture(kind, e, o = surface.findObject(surface.selection.objectId)) {
      if (
        surface.session.sourceKind === "ppt" ||
        gesture ||
        !surface.editableGeometry(o) ||
        surface.editingTextId === o.id
      )
        return false;
      e.preventDefault();
      e.stopPropagation();
      const p = coords(e),
        before = surface.session.snapshot();
      gesture = { kind, id: o.id, p0: p, x: o.x, y: o.y, w: o.w, h: o.h, rotation: o.rotation || 0, before };
      if (kind === "rotate") {
        const cx = o.x + o.w / 2,
          cy = o.y + o.h / 2;
        gesture.cx = cx;
        gesture.cy = cy;
        gesture.angle0 = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI;
      }
      global.addEventListener("pointermove", moveGesture, { passive: false });
      global.addEventListener("pointerup", endGesture, { once: true });
      global.addEventListener("pointercancel", endGesture, { once: true });
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch (_) {
        /* Pointer capture is optional; window listeners keep the gesture active. */
      }
      return true;
    }
    function startGesture(e) {
      const o = surface.findObject(surface.selection.objectId);
      const kind = e.currentTarget.dataset.p1Handle;
      beginGesture(kind, e, o);
    }
    function startObjectMove(e, o) {
      if (surface.selection.objectId !== o.id || surface.editingTextId === o.id) return false;
      return beginGesture("move", e, o);
    }
    function moveGesture(e) {
      if (!gesture) return;
      e.preventDefault();
      const o = surface.findObject(gesture.id);
      if (!o) return;
      const p = coords(e),
        slide = surface.session.currentSlide;
      if (gesture.kind === "move") {
        o.x = Math.max(0, Math.min(slide.widthEmu - o.w, gesture.x + (p.x - gesture.p0.x)));
        o.y = Math.max(0, Math.min(slide.heightEmu - o.h, gesture.y + (p.y - gesture.p0.y)));
      } else if (gesture.kind === "resize") {
        const min = 254000;
        o.w = Math.max(min, Math.min(slide.widthEmu - o.x, gesture.w + (p.x - gesture.p0.x)));
        o.h = Math.max(
          o.type === "line" ? 12700 : min,
          Math.min(slide.heightEmu - o.y, gesture.h + (p.y - gesture.p0.y)),
        );
      } else if (gesture.kind === "rotate") {
        const a = (Math.atan2(p.y - gesture.cy, p.x - gesture.cx) * 180) / Math.PI;
        o.rotation = Math.round((gesture.rotation + a - gesture.angle0) * 10) / 10;
      }
      const target = surface.canvas.querySelector(`[data-object-id="${CSS.escape(o.id)}"]`),
        overlay = surface.canvas.querySelector(".ppt-p1-object-overlay");
      if (target) baseBox(target, o);
      if (overlay) overlayBox(overlay, o);
      positionHandles(o);
    }
    function endGesture() {
      if (!gesture) return;
      global.removeEventListener("pointermove", moveGesture);
      const before = gesture.before,
        label = gesture.kind === "move" ? "Move object" : gesture.kind === "resize" ? "Resize object" : "Rotate object";
      gesture = null;
      if (surface.history.commitFromBefore(label, before)) surface.onModelChange?.({ renderThumbs: true });
      surface.syncSelection();
    }
    function show(o) {
      const overlay = document.createElement("div");
      overlay.className = "ppt-p1-object-overlay" + (surface.editableGeometry(o) ? "" : " locked");
      overlay.dataset.objectId = o.id;
      overlayBox(overlay, o);
      surface.canvas.appendChild(overlay);
      if (surface.editableGeometry(o) && surface.editingTextId !== o.id)
        surface.canvas.append(
          makeHandle("move", "Move object", o),
          makeHandle("rotate", "Rotate object", o),
          makeHandle("resize", "Resize object", o),
        );
    }
    return Object.freeze({ show, startObjectMove });
  }

  NS.ObjectHandles = Object.freeze({ create });
})(globalThis);
