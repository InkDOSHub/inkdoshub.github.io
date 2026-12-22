// While a large presentation is still being opened: its first slide, which can be seen but not changed.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const $ = (id) => document.getElementById(id);

  // The welcome screen
  const dismissStartState = () => {
    const hide = () => {
      const state = $("startState");
      if (!state) return;
      state.dataset.active = "false";
      state.style.removeProperty("display");
      state.hidden = true;
    };
    hide();
    requestAnimationFrame(hide);
  };
  // onChange: the preview came or went.
  function create({ session, surface, zoom, adapter, onChange }) {
    let previewState = null;
    const previewEventAllowed = (target) =>
      !!target?.closest?.("#menuBtn,#newMenuBtn,#openMenuBtn,#presentationsUnsavedDialog");
    const guardPreviewPointer = (e) => {
      if (!previewState || previewEventAllowed(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const guardPreviewKey = (e) => {
      if (!previewState || previewEventAllowed(e.target)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && String(e.key).toLowerCase() === "n") return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    document.addEventListener("pointerdown", guardPreviewPointer, true);
    document.addEventListener("click", guardPreviewPointer, true);
    document.addEventListener("dblclick", guardPreviewPointer, true);
    document.addEventListener("keydown", guardPreviewKey, true);
    async function showOpeningPreview({ slide, op }) {
      if (!slide || op !== session.operationId) return false;
      const state = $("startState"),
        workspace = $("workspace"),
        panelNode = $("slidePanel");
      previewState = { op, startHidden: !!state?.hidden, startActive: state?.dataset?.active || "false" };
      surface.renderPreview(slide);
      zoom.applyForSlide(slide, { preserveFocus: false });
      adapter.center();
      if (panelNode) panelNode.style.visibility = "hidden";
      if (workspace) {
        workspace.dataset.openingPreview = "true";
        workspace.setAttribute("aria-busy", "true");
      }
      document.body.dataset.presentationOpeningPreview = "true";
      dismissStartState();
      onChange();
      return await new Promise((resolve) =>
        requestAnimationFrame(() =>
          setTimeout(() => resolve(!!previewState && previewState.op === op && session.operationId === op), 0),
        ),
      );
    }
    function clearOpeningPreview({ op, committed = false } = {}) {
      if (!previewState || previewState.op !== op) return false;
      const previous = previewState;
      previewState = null;
      const state = $("startState"),
        workspace = $("workspace"),
        panelNode = $("slidePanel");
      delete document.body.dataset.presentationOpeningPreview;
      if (workspace) {
        delete workspace.dataset.openingPreview;
        workspace.removeAttribute("aria-busy");
      }
      if (panelNode) panelNode.style.removeProperty("visibility");
      surface.clearPreview({ renderSession: !committed });
      if (!committed && session.active) {
        zoom.apply({ preserveFocus: false });
        adapter.center();
      }
      if (!committed && !session.active && state && !previous.startHidden) {
        state.hidden = false;
        state.dataset.active = previous.startActive;
        state.style.removeProperty("display");
      }
      onChange();
      return true;
    }
    return Object.freeze({
      show: showOpeningPreview,
      clear: clearOpeningPreview,
      // the opening it belongs to: { op }, or null
      get state() {
        return previewState;
      },
    });
  }

  NS.OpeningPreview = Object.freeze({ create, dismissStartState });
})(globalThis);
