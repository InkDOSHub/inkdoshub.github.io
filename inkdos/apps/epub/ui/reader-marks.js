// Highlights and notes on the selected text of the book, and the edited copy that is prepared after each change.
(function (g) {
  "use strict";
  const NS = (g.InkDOS2Epub = g.InkDOS2Epub || {}),
    A = NS.ReaderAnnotations;
  function create({ elements: E, session, capture, relayout, notice, updateUi, schedulePersist }) {
    const state = session.state;
    async function prepareExport() {
      const p = session.prepareExport();
      updateUi();
      try {
        await p;
        updateUi();
      } catch (err) {
        notice((err.code || "export") + ": " + (err.message || err), 5000);
      }
    }
    function annotationChanged(loc) {
      A.render(E.surface, state.annotations);
      try {
        getSelection().removeAllRanges();
      } catch (_) {}
      E.highlight.hidden = true;
      relayout(loc || state.locator);
      notice("Highlight updated · preparing edited copy", 1800);
      prepareExport();
    }
    function applyHighlight(color) {
      if (!state.book) return;
      if (!state.selection) {
        notice("Select text in the book first.");
        return;
      }
      const loc = capture();
      if (session.addHighlight(color)) annotationChanged(loc);
    }
    function removeHighlight() {
      if (!state.book) return;
      if (!state.selection) {
        notice("Select highlighted text first.");
        return;
      }
      const loc = capture();
      if (!session.removeHighlight()) {
        notice("No saved highlight overlaps this selection.");
        return;
      }
      annotationChanged(loc);
    }
    function openHighlightForSelection() {
      if (!state.selection) {
        notice("Select text in the book first.");
        return false;
      }
      E.appearance.hidden = true;
      E.toc.hidden = true;
      E.highlight.hidden = false;
      updateUi();
      return true;
    }
    function selectionLocator() {
      const first = state.selection && state.selection[0];
      if (!first || !state.book) return null;
      for (let i = 0; i < state.book.chapters.length; i++) {
        const chapter = state.book.chapters[i],
          block = chapter.blocks.find((b) => b.id === first.anchor);
        if (block)
          return {
            anchor: first.anchor,
            start: first.start,
            end: first.end,
            chapter: i + 1,
            path: chapter.path,
            fragment: block.sourceId || "",
          };
      }
      return null;
    }
    function addNoteFromSelection() {
      const loc = selectionLocator();
      if (!loc) {
        notice("Select text in the book first.");
        return false;
      }
      const text = g.prompt("Add a note to the selected passage:", "");
      if (text === null) return false;
      const clean = String(text).trim();
      if (!clean) {
        notice("Note was not added.");
        return false;
      }
      const note = session.addNote({
        ...loc,
        source: "passage",
        quote: String(state.selectionQuote || "").slice(0, 600),
        text: clean,
      });
      if (!note) {
        notice("Could not add this note.");
        return false;
      }
      try {
        getSelection().removeAllRanges();
      } catch (_) {}
      state.selectionQuote = "";
      schedulePersist(0);
      updateUi();
      notice("Note added · preparing edited copy", 1800);
      prepareExport();
      return true;
    }
    function captureSelection() {
      if (!state.book) return false;
      const seg = A.capture(E.surface);
      if (seg) {
        session.setSelection(seg);
        state.selectionQuote = String(g.getSelection?.()?.toString() || "").slice(0, 600);
        updateUi();
        return true;
      }
      session.setSelection(null);
      state.selectionQuote = "";
      updateUi();
      return false;
    }
    return Object.freeze({
      prepareExport,
      applyHighlight,
      removeHighlight,
      openHighlightForSelection,
      captureSelection,
      addNoteFromSelection,
    });
  }
  NS.ReaderMarks = Object.freeze({ create });
})(globalThis);
