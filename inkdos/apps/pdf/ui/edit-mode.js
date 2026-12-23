// The Edit / Done button of the PDF app: loads the editing tools the first time, turns the editing layers of the pages
// on and off, and keeps the button's text in step.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2PdfP4 = global.InkDOS2PdfP4 || {}),
    $ = (id) => document.getElementById(id);
  // `app` holds the parts of the app; it is filled while the app starts, so each function reads it when it runs.
  function create(app) {
    const { session, chrome } = app,
      editBtn = $("editModeBtn"),
      editLabel = $("editModeLabel");
    let pageTools = null,
      active = false,
      ready = false,
      loading = false,
      loadPromise = null;
    // Form fields live in the HTML annotation layer only while editing is active; otherwise the canvas paints them.
    NS.PdfRenderState = NS.PdfRenderState || { formsLayer: false };
    function setActive(v) {
      active = !!v;
      NS.PdfRenderState.formsLayer = !!v;
    }
    function syncButton() {
      if (!editBtn) return;
      const opened = !!session.active,
        busy = opened && loading;
      editBtn.disabled = !opened || busy;
      editBtn.dataset.editState = !opened ? "empty" : busy ? "loading" : ready ? "ready" : "available";
      editBtn.classList.toggle("active", active);
      editBtn.setAttribute("aria-pressed", String(active));
      editBtn.setAttribute("aria-busy", String(busy));
      editBtn.title = !opened
        ? "Open a PDF to edit"
        : busy
          ? "Loading editing tools…"
          : active
            ? "Finish editing"
            : "Edit PDF";
      if (editLabel) editLabel.textContent = active ? "Done" : busy ? "Loading…" : "Edit";
    }
    async function loadTools() {
      try {
        await NS.DeferredScripts.loadPageTools();
        pageTools = NS.PageTools.create({
          session,
          getDocument: () => app.fileOpen.pdfDocument,
          fileOpen: app.fileOpen,
          editor: app.editor,
          chrome,
          layout: app.layout,
          navigation: app.navigation,
          registry: app.registry,
        });
        pageTools.install();
        if (session.active) {
          pageTools.resetDocument();
          pageTools.syncEnabled();
        }
        ready = true;
        return true;
      } catch (e) {
        console.error("Deferred PDF page tools failed to load", e);
        chrome.status("Editing tools failed to load");
        return false;
      } finally {
        loading = false;
        loadPromise = null;
        syncButton();
      }
    }
    async function ensureTools() {
      if (ready) return true;
      if (loadPromise) return loadPromise;
      loading = true;
      syncButton();
      loadPromise = loadTools();
      return loadPromise;
    }
    async function hydrateView(v) {
      if (!active || !v?.record || !v?.policy || !v?.shell?.isConnected) return;
      const info = {
        pageNumber: v.n,
        shell: v.shell,
        record: v.record,
        policy: v.policy,
        viewport: v.record.page.getViewport({ scale: v.policy.scale, rotation: v.policy.rotation }),
      };
      app.viewText.onPageUnmount(v.n);
      await app.pageLayers.onPageRendered(info);
      app.extensions.onPageRendered(info);
    }
    async function hydrateLayers() {
      const { layout } = app;
      if (!active || !layout) return;
      const current = layout.views.get(layout.currentPage);
      if (current) await hydrateView(current);
      await Promise.all([...layout.views.values()].filter((v) => v !== current).map((v) => hydrateView(v)));
    }
    function start() {
      const pdfDocument = app.fileOpen.pdfDocument;
      app.pageLayers.setDocument(pdfDocument);
      app.extensions.setDocument(pdfDocument);
      setActive(true);
      app.modeController.setMode("annotate");
    }
    async function toggle() {
      if (!session.active || loading) return;
      if (active) {
        setActive(false);
        app.modeController.setMode("view");
        syncButton();
        return;
      }
      if (!(await ensureTools())) return;
      start();
      syncButton();
      app.annotationModes.openHighlight?.();
      chrome.status("Preparing edit layers…");
      try {
        for (const v of app.layout.views.values()) v.policy = null;
        await app.layout.rerenderVisible(true);
        await hydrateLayers();
        chrome.status("Edit ready");
      } catch (e) {
        console.error(e);
        chrome.status("Edit layers failed");
      }
    }
    return Object.freeze({
      setActive,
      syncButton,
      ensureTools,
      hydrateLayers,
      install: () => editBtn?.addEventListener("click", toggle),
      get active() {
        return active;
      },
      get ready() {
        return ready;
      },
      get loading() {
        return loading;
      },
      get pageTools() {
        return pageTools;
      },
    });
  }
  NS.EditMode = Object.freeze({ create });
})(globalThis);
