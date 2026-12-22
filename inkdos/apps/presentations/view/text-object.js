// A text box on the slide: pressed once it is selected, pressed twice it can be written in.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { EMU, baseBox, borderStyle, boxFill, boxShadow, vectorShape } = NS.ShapeDrawing,
    { isLegacyPpt, renderParagraphs } = NS.TextDrawing;
  function boxNode(o, surface) {
    const box = document.createElement("div");
    box.className = "slide-textbox";
    baseBox(box, o);
    if (o.autoFit === "shape" && isLegacyPpt(o)) box.style.height = "auto";
    box.dataset.textEditing = String(surface.editingTextId === o.id);
    box.classList.toggle("text-editing", surface.editingTextId === o.id);
    if (o.geometry) {
      const bg = document.createElement("div");
      bg.className = "slide-text-geometry";
      bg.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:-1";
      vectorShape(bg, { ...o, shapeType: o.geometry.shapeType, customPath: o.geometry.customPath });
      box.style.isolation = "isolate";
      box.appendChild(bg);
    } else {
      boxFill(box, o);
      box.style.border = borderStyle(o.line);
    }
    boxShadow(box, o);
    box.style.padding =
      `${(o.marginTopEmu || 0) / EMU}px ${(o.marginRightEmu || 0) / EMU}px ${(o.marginBottomEmu || 0) / EMU}px ` +
      `${(o.marginLeftEmu || 0) / EMU}px`;
    box.style.justifyContent =
      o.verticalAlign === "middle" ? "center" : o.verticalAlign === "bottom" ? "flex-end" : "flex-start";
    return box;
  }
  function contentNode(o, surface) {
    const content = document.createElement("div");
    content.className = "rich-text-content";
    if (o.richSource) content.style.minHeight = "0";
    if (isLegacyPpt(o)) content.style.overflowWrap = "anywhere";
    else if (o.richSource) content.style.overflowWrap = "break-word";
    if (o.textDirection) {
      content.style.writingMode = o.textDirection === "wordArtVert" ? "vertical-lr" : "vertical-rl";
      content.style.textOrientation = o.textDirection === "wordArtVert" ? "upright" : "mixed";
      content.style.height = "100%";
      if (o.textDirection === "vert270") content.style.transform = "rotate(180deg)";
    }
    content.contentEditable = surface.editingTextId === o.id && surface.session.sourceKind !== "ppt" ? "true" : "false";
    content.spellcheck = surface.editingTextId === o.id;
    renderParagraphs(content, o);
    return content;
  }
  function listenToBox(box, o, surface) {
    const press = surface.press(o);
    box.addEventListener("pointerdown", (e) => {
      if (surface.editingTextId === o.id) return;
      press(e);
    });
    box.addEventListener("dblclick", (e) => {
      e.preventDefault();
      e.stopPropagation();
      surface.selection.select(o.id);
      surface.enterTextEdit(o.id);
    });
    box.addEventListener("pointerup", (e) => surface.maybeEnterTouchTextEdit(e, o));
  }
  function listenToText(content, o, surface) {
    const press = surface.press(o);
    content.addEventListener("pointerdown", (e) => {
      if (surface.editingTextId === o.id) {
        e.stopPropagation();
        return;
      }
      press(e);
    });
    content.addEventListener("focus", () => {
      if (surface.editingTextId !== o.id || surface.session.sourceKind === "ppt") return;
      surface.selection.select(o.id);
      surface.editBefore = surface.session.snapshot();
      surface.syncSelection();
    });
    content.addEventListener("input", () => {
      if (surface.session.sourceKind === "ppt" || surface.editingTextId !== o.id) return;
      const obj = surface.findObject(o.id);
      if (obj) obj.text = content.innerText.replace(/\r/g, "");
    });
    content.addEventListener("blur", () => {
      if (surface.session.sourceKind === "ppt") {
        surface.editBefore = null;
        return;
      }
      const obj = surface.findObject(o.id);
      if (obj && obj.text !== NS.PresentationModel.plainText(obj.paragraphs)) {
        obj.paragraphs = NS.PresentationModel.normalizeParagraphs(null, obj.text, obj);
        obj.richSource = null;
      }
      if (surface.history.commitFromBefore("Edit text", surface.editBefore))
        surface.onModelChange?.({ renderThumbs: true });
      surface.editBefore = null;
    });
  }
  // surface: the page's slide (slide-surface.js), which knows what is selected and what is being edited.
  function render(o, surface) {
    const box = boxNode(o, surface);
    listenToBox(box, o, surface);
    const content = contentNode(o, surface);
    listenToText(content, o, surface);
    box.appendChild(content);
    return box;
  }

  NS.TextObject = Object.freeze({ render });
})(globalThis);
