// Loads the parts of the PDF app that are not needed to show the first page: commands and toolbar at the start, reader
// tools when the browser is idle, page tools (pdf-lib, JSZip) when editing starts.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2PdfP4 = global.InkDOS2PdfP4 || {});
  function loadScript(src, test) {
    if (test?.()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error("PDF_LOCAL_ASSET_LOAD_FAILED: " + src));
      document.head.appendChild(s);
    });
  }
  function afterIdle(timeout = 700) {
    return new Promise((resolve) => {
      if (typeof global.requestIdleCallback === "function") global.requestIdleCallback(() => resolve(), { timeout });
      else setTimeout(resolve, 90);
    });
  }
  async function loadReaderTools() {
    await loadScript("features/reader/reader-runtime.js", () => !!NS.ReaderRuntime);
    await loadScript("ui/reader-tools.js", () => !!NS.ReaderTools);
  }
  async function loadStabilityInfrastructure() {
    await Promise.all([
      loadScript("runtime/commands/command-registry.js", () => !!NS.CommandRegistry),
      loadScript("ui/command-bindings.js", () => !!NS.CommandBindings),
      loadScript("ui/toolbar-rail.js", () => !!NS.ToolbarRail),
      loadScript("ui/mode-bindings.js?v=3", () => !!NS.ModeBindings && !!NS.AnnotationModes),
    ]);
  }
  async function loadPageTools() {
    if (!document.querySelector("link[data-pdf-page-tools]")) {
      const l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = "ui/page-tools.css";
      l.dataset.pdfPageTools = "1";
      document.head.appendChild(l);
    }
    await Promise.all([
      loadScript("vendor/jszip.min.js", () => !!global.JSZip),
      loadScript("vendor/pdf-lib/pdf-lib.min.js", () => !!global.PDFLib?.PDFDocument),
    ]);
    await Promise.all([
      loadScript("engine/page-tools-engine.js", () => !!NS.PageToolsEngine),
      loadScript("features/page-tools/page-tools-runtime.js", () => !!NS.PageToolsRuntime),
    ]);
    await Promise.all([
      loadScript("features/page-tools/actions/move-page.js", () => !!NS.PageMoveAction),
      loadScript("features/page-tools/actions/rotate-page.js", () => !!NS.PageRotateAction),
      loadScript("features/page-tools/actions/delete-page.js", () => !!NS.PageDeleteAction),
      loadScript("features/page-tools/actions/extract-page.js", () => !!NS.PageExtractAction),
      loadScript("features/page-tools/actions/split-pdf.js", () => !!NS.PageSplitAction),
      loadScript("features/page-tools/actions/merge-pdfs.js", () => !!NS.PageMergeAction),
    ]);
    await loadScript("ui/page-tools.js", () => !!NS.PageTools);
  }
  NS.DeferredScripts = Object.freeze({
    afterIdle,
    loadReaderTools,
    loadStabilityInfrastructure,
    loadPageTools,
  });
})(globalThis);
