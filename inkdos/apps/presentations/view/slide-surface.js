// The slide being edited: draws its objects, selects them and lets text be written.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {}),
    { EMU, baseBox, borderStyle, boxFill, boxShadow, vectorShape } = NS.ShapeDrawing,
    { PRESET_PATHS } = NS.PresetShapes,
    { renderParagraphs } = NS.TextDrawing;
  function imageNode(o, { press }) {
    const wrap = document.createElement("div");
    wrap.className = "slide-image";
    baseBox(wrap, o);
    wrap.style.border = borderStyle(o.line);
    wrap.addEventListener("pointerdown", press(o));
    const img = document.createElement("img");
    img.alt = "";
    img.draggable = false;
    img.src = o.src || "";
    const c = o.crop || {},
      l = Math.max(0, Math.min(0.95, c.left || 0)),
      r = Math.max(0, Math.min(0.95, c.right || 0)),
      t = Math.max(0, Math.min(0.95, c.top || 0)),
      b = Math.max(0, Math.min(0.95, c.bottom || 0)),
      vw = Math.max(0.01, 1 - l - r),
      vh = Math.max(0.01, 1 - t - b);
    img.style.width = 100 / vw + "%";
    img.style.height = 100 / vh + "%";
    img.style.left = (-l / vw) * 100 + "%";
    img.style.top = (-t / vh) * 100 + "%";
    wrap.appendChild(img);
    return wrap;
  }
  function shapeNode(o, { press }) {
    const el = document.createElement("div");
    el.className = "slide-shape";
    baseBox(el, o);
    boxFill(el, o);
    boxShadow(el, o);
    el.style.border = borderStyle(o.line);
    if (o.shapeType === "ellipse") el.style.borderRadius = "50%";
    else if (o.shapeType === "roundRect") el.style.borderRadius = "12%";
    else if (
      (o.shapeType === "line" && (o.h / EMU >= 2 || o.flipH || o.flipV || o.line?.headEnd || o.line?.tailEnd)) ||
      /Brace$|^lightningBolt$|^cube$/.test(o.shapeType || "") ||
      o.customPath ||
      PRESET_PATHS[o.shapeType]
    )
      vectorShape(el, o);
    else if (o.shapeType === "line") {
      el.style.height = "0";
      el.style.border = "0";
      el.style.borderTop = borderStyle(o.line || { color: "#000", widthEmu: 12700 });
    }
    el.addEventListener("pointerdown", press(o));
    return el;
  }
  const MAKE = { text: NS.TextObject.render, image: imageNode, shape: shapeNode, table: NS.TableObject.render };

  function create({ session, canvas, selection, history, onModelChange } = {}) {
    let lastTouchTextTap = null;
    // What the objects on the slide need to know (text-object.js, table-object.js, object-handles.js).
    const surface = {
      session,
      canvas,
      selection,
      history,
      onModelChange,
      previewSlide: null, // shown in place of the current slide while the file is being opened
      editingTextId: null, // the text box being written in
      editBefore: null, // the presentation as it was when the writing began
      findObject,
      syncSelection,
      editableGeometry,
      enterTextEdit,
      maybeEnterTouchTextEdit,
      press,
    };
    const handles = NS.ObjectHandles.create(surface);
    function findObject(id) {
      return (surface.previewSlide || session.currentSlide)?.objects.find((o) => o.id === id) || null;
    }
    // Pressing an object selects it; pressing the selected one moves it.
    function press(o) {
      return (e) => {
        const wasSelected = selection.objectId === o.id;
        selectObject(o, e);
        if (wasSelected) handles.startObjectMove(e, o);
      };
    }
    function selectObject(o, e) {
      e?.stopPropagation?.();
      selection.select(o.id);
      syncSelection();
    }
    function editableGeometry(o) {
      return !!o && session.sourceKind !== "ppt" && !o.importedUnmapped;
    }
    function enterTextEdit(objectId) {
      const o = findObject(objectId);
      if (!o || o.type !== "text" || session.sourceKind === "ppt") return false;
      if (surface.editingTextId && surface.editingTextId !== objectId) exitTextEdit({ commit: true });
      surface.editingTextId = objectId;
      const box = canvas.querySelector(`.slide-textbox[data-object-id="${CSS.escape(objectId)}"]`),
        content = box?.querySelector(".rich-text-content");
      if (!content) return false;
      box.dataset.textEditing = "true";
      box.classList.add("text-editing");
      content.contentEditable = "true";
      content.spellcheck = true;
      content.focus({ preventScroll: true });
      syncSelection();
      return true;
    }
    function exitTextEdit({ commit = true } = {}) {
      if (!surface.editingTextId) return false;
      const id = surface.editingTextId,
        box = canvas.querySelector(`.slide-textbox[data-object-id="${CSS.escape(id)}"]`),
        content = box?.querySelector(".rich-text-content");
      if (commit && content === document.activeElement) content.blur();
      surface.editingTextId = null;
      if (box) {
        box.dataset.textEditing = "false";
        box.classList.remove("text-editing");
      }
      if (content) content.contentEditable = "false";
      syncSelection();
      return true;
    }
    function maybeEnterTouchTextEdit(e, o) {
      if (e.pointerType !== "touch" || o.type !== "text" || session.sourceKind === "ppt") return;
      const now = Date.now();
      if (lastTouchTextTap?.id === o.id && now - lastTouchTextTap.time < 450) {
        lastTouchTextTap = null;
        enterTextEdit(o.id);
      } else lastTouchTextTap = { id: o.id, time: now };
    }
    function render() {
      const slide = surface.previewSlide || session.currentSlide;
      if (!slide) {
        canvas.replaceChildren();
        delete canvas.dataset.transientPreview;
        return;
      }
      if (surface.editingTextId && !findObject(surface.editingTextId)) surface.editingTextId = null;
      const w = slide.widthEmu / EMU,
        h = slide.heightEmu / EMU;
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      canvas.style.background = slide.background || "#fff";
      canvas.style.backgroundImage = slide.backgroundImage
        ? `url(${JSON.stringify(slide.backgroundImage)})`
        : slide.backgroundGradient || "none";
      canvas.style.backgroundSize = "cover";
      canvas.style.backgroundPosition = "center";
      canvas.dataset.slideId = slide.id;
      const frag = document.createDocumentFragment();
      for (const o of [...(slide.templateObjects || []), ...slide.objects]) {
        const make = MAKE[o.type];
        if (make) frag.appendChild(make(o, surface));
      }
      for (const t of frag.querySelectorAll('[data-object-id^="tpl-"]')) {
        t.style.pointerEvents = "none";
        t.inert = true;
      }
      canvas.replaceChildren(frag);
      if (surface.previewSlide) {
        canvas.dataset.transientPreview = "true";
      } else {
        delete canvas.dataset.transientPreview;
        syncSelection();
      }
    }
    function renderPreview(slide) {
      surface.previewSlide = slide || null;
      surface.editingTextId = null;
      canvas.inert = !!surface.previewSlide;
      render();
      return !!surface.previewSlide;
    }
    function clearPreview({ renderSession = false } = {}) {
      const had = !!surface.previewSlide;
      surface.previewSlide = null;
      canvas.inert = false;
      delete canvas.dataset.transientPreview;
      if (renderSession) render();
      return had;
    }
    function syncSelection() {
      canvas
        .querySelectorAll("[data-object-id]")
        .forEach((el) => el.classList.toggle("selected", el.dataset.objectId === selection.objectId));
      canvas.querySelectorAll(".slide-textbox").forEach((box) => {
        const editing = box.dataset.objectId === surface.editingTextId;
        box.dataset.textEditing = String(editing);
        box.classList.toggle("text-editing", editing);
        const content = box.querySelector(".rich-text-content");
        if (content) content.contentEditable = editing && session.sourceKind !== "ppt" ? "true" : "false";
      });
      canvas.querySelector(".ppt-p1-object-overlay")?.remove();
      canvas.querySelectorAll(".ppt-p1-handle").forEach((h) => h.remove());
      const o = findObject(selection.objectId);
      if (!o) return;
      handles.show(o);
    }
    global.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && surface.editingTextId) {
        e.preventDefault();
        exitTextEdit({ commit: true });
      }
    });
    canvas.addEventListener("pointerdown", (e) => {
      if (
        surface.editingTextId &&
        !e.target.closest?.(`.slide-textbox[data-object-id="${CSS.escape(surface.editingTextId)}"] .rich-text-content`)
      )
        exitTextEdit({ commit: true });
      if (e.target === canvas) {
        selection.clear();
        syncSelection();
      }
    });
    return Object.freeze({
      render,
      renderPreview,
      clearPreview,
      syncSelection,
      findObject,
      renderParagraphs,
      enterTextEdit,
      exitTextEdit,
      startObjectMove: handles.startObjectMove,
      get previewActive() {
        return !!surface.previewSlide;
      },
    });
  }
  NS.SlideSurface = Object.freeze({ create });
})(globalThis);
