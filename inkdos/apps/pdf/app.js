(function (global) {
  "use strict";
  const NS = (global.InkDOS2PdfP4 = global.InkDOS2PdfP4 || {}),
    $ = (id) => document.getElementById(id);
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
  async function boot() {
    await loadStabilityInfrastructure();
    NS.ToolbarRail.install($("editbar"));
    NS.PdfWorker.configure();
    const session = new NS.PdfSession(),
      chrome = NS.ChromeController.create({ session }),
      scheduler = new NS.PageScheduler(9),
      registry = NS.CommandRegistry.create();
    let commands = null,
      readerTools = null,
      pageTools = null,
      editingActive = false,
      editingReady = false,
      editingLoading = false,
      editingLoadPromise = null,
      resumeEditingAfterReplace = false,
      authorizedUnload = false;
    // Form fields live in the HTML annotation layer only while editing is active; otherwise the canvas paints them.
    NS.PdfRenderState = NS.PdfRenderState || { formsLayer: false };
    function setEditing(v) {
      editingActive = !!v;
      NS.PdfRenderState.formsLayer = !!v;
    }
    const editBtn = $("editModeBtn"),
      editLabel = $("editModeLabel"),
      loading = $("pdfLoading");
    let openingAwaitingPaint = false;
    function showOpening() {
      openingAwaitingPaint = false;
      if (loading) loading.hidden = false;
    }
    function armOpeningPaint() {
      openingAwaitingPaint = true;
    }
    function hideOpening() {
      openingAwaitingPaint = false;
      if (loading) loading.hidden = true;
    }
    const readerProxy = Object.freeze({
      resetDocument: () => readerTools?.resetDocument(),
      syncEnabled: () => readerTools?.syncEnabled(),
    });
    const pageProxy = Object.freeze({
      resetDocument: () => pageTools?.resetDocument(),
      syncEnabled: () => pageTools?.syncEnabled(),
    });
    const editor = new NS.PdfjsEditorAdapter({
        container: $("contentViewport"),
        viewer: $("pdfStack"),
        session,
        chrome,
        onState: () => commands?.syncEditor(),
      }),
      pageLayers = new NS.PdfjsPageLayers({ editor }),
      viewText = new NS.PdfjsViewText(),
      extensions = new NS.ReviewAnnotations({ editor, session, chrome, registry });
    let resolveFirstRender = null;
    const firstRender = new Promise((resolve) => {
      resolveFirstRender = resolve;
    });
    let layout = null,
      readingResume = null;
    function syncEditButton() {
      if (!editBtn) return;
      const active = !!session.active,
        loading = active && editingLoading;
      editBtn.disabled = !active || loading;
      editBtn.dataset.editState = !active ? "empty" : loading ? "loading" : editingReady ? "ready" : "available";
      editBtn.classList.toggle("active", editingActive);
      editBtn.setAttribute("aria-pressed", String(editingActive));
      editBtn.setAttribute("aria-busy", String(loading));
      editBtn.title = !active
        ? "Open a PDF to edit"
        : loading
          ? "Loading editing tools…"
          : editingActive
            ? "Finish editing"
            : "Edit PDF";
      if (editLabel) editLabel.textContent = editingActive ? "Done" : loading ? "Loading…" : "Edit";
    }
    async function ensureEditingTools() {
      if (editingReady) return true;
      if (editingLoadPromise) return editingLoadPromise;
      editingLoading = true;
      syncEditButton();
      editingLoadPromise = (async () => {
        try {
          await loadPageTools();
          pageTools = NS.PageTools.create({
            session,
            getDocument: () => fileOpen.pdfDocument,
            fileOpen,
            editor,
            chrome,
            layout,
            navigation,
            registry,
          });
          pageTools.install();
          if (session.active) {
            pageTools.resetDocument();
            pageTools.syncEnabled();
          }
          editingReady = true;
          return true;
        } catch (e) {
          console.error("Deferred PDF page tools failed to load", e);
          chrome.status("Editing tools failed to load");
          return false;
        } finally {
          editingLoading = false;
          editingLoadPromise = null;
          syncEditButton();
        }
      })();
      return editingLoadPromise;
    }
    async function hydrateView(v) {
      if (!editingActive || !v?.record || !v?.policy || !v?.shell?.isConnected) return;
      const info = {
        pageNumber: v.n,
        shell: v.shell,
        record: v.record,
        policy: v.policy,
        viewport: v.record.page.getViewport({ scale: v.policy.scale, rotation: v.policy.rotation }),
      };
      viewText.onPageUnmount(v.n);
      await pageLayers.onPageRendered(info);
      extensions.onPageRendered(info);
    }
    async function hydrateEditingLayers() {
      if (!editingActive || !layout) return;
      const current = layout.views.get(layout.currentPage);
      if (current) await hydrateView(current);
      await Promise.all([...layout.views.values()].filter((v) => v !== current).map((v) => hydrateView(v)));
    }
    layout = new NS.PageLayout({
      viewport: $("contentViewport"),
      stack: $("pdfStack"),
      onPageChange: (n) => commands?.syncPage(),
      onScaleChange: (s) => {
        editor.setScale(s);
        zoomControls?.setEffective(s);
      },
      onPageRendered: async (info) => {
        if (openingAwaitingPaint) hideOpening();
        if (resolveFirstRender) {
          resolveFirstRender(info);
          resolveFirstRender = null;
        }
        if (!editingActive) {
          if (!(await pageLayers.refreshText(info))) await viewText.onPageRendered(info);
          return;
        }
        viewText.onPageUnmount(info.pageNumber);
        await pageLayers.onPageRendered(info);
        extensions.onPageRendered(info);
      },
      onPageUnmount: (n) => {
        viewText.onPageUnmount(n);
        extensions.onPageUnmount(n);
        pageLayers.onPageUnmount(n);
      },
    });
    const adapter = new NS.ContentViewportAdapter($("contentViewport"), (m) => layout.setMetrics(m)),
      zoom = new NS.ZoomController(layout, () => {}),
      zoomControls = NS.ZoomControls.create({ zoom }),
      navigation = NS.NavigationController.create({ layout, chrome, anchor: $("navPanelBtn"), registry }),
      modeController = NS.ModeController.create({ editor, extensions, pageLayers, chrome }),
      modeBindings = NS.ModeBindings.create({ registry, modeController }),
      annotationModes = NS.AnnotationModes.create({
        extensions,
        modeController,
        chrome,
        rerender: () => {
          for (const v of layout.views.values()) v.policy = null;
          return layout.rerenderVisible(true);
        },
      });
    const fileOpen = NS.FileOpenController.create({
      session,
      chooseTarget: (file) => (readingResume ? readingResume.chooseTab(file) : "replace"),
      fileInput: $("fileInput"),
      scheduler,
      layout,
      chrome,
      onOpenStarted: showOpening,
      onOpenReady: armOpeningPaint,
      onOpenFailed: hideOpening,
      prepareToReplace: () => {
        editor.commit();
        return editor.doc?.annotationStorage.serializable.hash;
      },
      canReplace: () => !save.saving,
      onBeforeReplace: async (info) => {
        resumeEditingAfterReplace = !!info?.internal && editingActive;
        setEditing(false);
        modeController.setMode("view");
        readerProxy.resetDocument();
        pageProxy.resetDocument();
        viewText.clear();
        layout.clearDocument();
        extensions.setDocument(null);
        pageLayers.setDocument(null);
        navigation.close();
        syncEditButton();
      },
      onDocumentOpened: async (info) => {
        const resume = !!info?.internal && resumeEditingAfterReplace && editingReady;
        resumeEditingAfterReplace = false;
        navigation.setDocument(info.pdfDocument, info.pageCount).catch(() => {});
        readerProxy.resetDocument();
        readerProxy.syncEnabled();
        pageProxy.resetDocument();
        pageProxy.syncEnabled();
        if (resume) {
          pageLayers.setDocument(info.pdfDocument);
          extensions.setDocument(info.pdfDocument);
          setEditing(true);
          modeController.setMode("annotate");
          queueMicrotask(() => hydrateEditingLayers().catch((e) => console.warn("PDF edit layer restore failed", e)));
        } else {
          setEditing(false);
          extensions.setDocument(null);
          pageLayers.setDocument(null);
          modeController.setMode("view");
        }
        syncEditButton();
        readingResume?.opened(info);
      },
    });
    readingResume = NS.ReadingResume?.create({ session, layout, chrome }) || null;
    readingResume?.install();
    const save = NS.SaveController.create({ session, getDocument: () => fileOpen.pdfDocument, editor, chrome });
    commands = NS.CommandController.create({
      session,
      chrome,
      fileOpen,
      save,
      layout,
      editor,
      navigation,
      modeController,
      readerTools: readerProxy,
      pageTools: pageProxy,
      registry,
      extensions,
      annotationModes,
    });
    NS.Appearance.install();
    fileOpen.install();
    zoomControls.install();
    NS.PageTurn?.create({
      layout,
      zoom,
      zoomControls,
      viewport: $("contentViewport"),
      stack: $("pdfStack"),
      button: $("singlePage"),
      isEditing: () => editingActive,
    }).install();
    navigation.install();
    extensions.install();
    modeController.install();
    modeBindings.install();
    commands.install();
    editBtn?.addEventListener("click", async () => {
      if (!session.active || editingLoading) return;
      if (editingActive) {
        setEditing(false);
        modeController.setMode("view");
        syncEditButton();
        return;
      }
      if (!(await ensureEditingTools())) return;
      pageLayers.setDocument(fileOpen.pdfDocument);
      extensions.setDocument(fileOpen.pdfDocument);
      setEditing(true);
      modeController.setMode("annotate");
      syncEditButton();
      annotationModes.openHighlight?.();
      chrome.status("Preparing edit layers…");
      try {
        for (const v of layout.views.values()) v.policy = null;
        await layout.rerenderVisible(true);
        await hydrateEditingLayers();
        chrome.status("Edit ready");
      } catch (e) {
        console.error(e);
        chrome.status("Edit layers failed");
      }
    });
    document.addEventListener("inkdos:file-launch-error", (e) => {
      chrome.error(new Error(e.detail?.message || "The selected file could not be opened."));
      chrome.status("Open failed");
    });
    // NO-RECENTS: crash/close recovery keeps only the marks. PDF.js saves by appending an update to the original bytes,
    // so the draft is that appended part (usually a few kB), not the whole PDF. Recovering asks for the original PDF again.
    (() => {
      const W = global.InkDOSWorkSafety,
        MAGIC = "INKPDFTAIL ";
      let back = null; // back: a recovered PDF {merged size, original size}, so its draft still counts from the originalif(!W)return;
      const src = () =>
        typeof session.ensureSourceBytes === "function"
          ? session.ensureSourceBytes()
          : Promise.resolve(session.sourceBytes);
      function ask(name, size, tail) {
        return new Promise((done) => {
          const el = document.createElement("div");
          el.className = "inkdos-safety-bar";
          el.setAttribute("role", "status");
          el.style.cssText =
            "position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:2147483000;" +
            "max-width:min(680px,calc(100vw - 24px));display:flex;gap:10px;align-items:center;flex-wrap:wrap;" +
            "padding:10px 12px;border-radius:10px;font:13px/1.4 system-ui,sans-serif;background:#fff;color:#1f2329;" +
            "border:1px solid #d0d4da;box-shadow:0 6px 24px rgba(0,0,0,.18)";
          if (document.documentElement.dataset.theme === "dark") {
            el.style.background = "#23262c";
            el.style.color = "#e8eaed";
            el.style.borderColor = "#3a3e46";
          }
          const msg = document.createElement("span");
          msg.style.flex = "1 1 260px";
          msg.textContent =
            "To bring back the marks on “" + name + "”, choose the original PDF again (it is not copied here).";
          const btn = (t, main) => {
            const b = document.createElement("button");
            b.type = "button";
            b.textContent = t;
            b.style.cssText =
              "font:inherit;padding:5px 12px;border-radius:7px;cursor:pointer;border:1px solid currentColor;background:transparent;color:inherit" +
              (main ? ";background:#c4362c;border-color:#c4362c;color:#fff" : "");
            return b;
          };
          const pick = btn("Choose PDF", true),
            later = btn("Not now");
          pick.addEventListener("click", () => {
            const i = document.createElement("input");
            i.type = "file";
            i.accept = "application/pdf,.pdf";
            i.onchange = async () => {
              const f = i.files[0];
              if (!f) return;
              if (f.size !== size) {
                msg.textContent = "That is not the same PDF (" + name + "). Choose the original file, unchanged.";
                return;
              }
              el.remove();
              back = { merged: size + tail.length, orig: size };
              try {
                await fileOpen.openFile(new File([f, tail], f.name, { type: "application/pdf" }), { authorized: true });
                session.markDirty?.();
                chrome.dirty?.();
              } catch (e) {
                console.error(e);
              }
              done(true);
            };
            i.click();
          });
          later.addEventListener("click", () => {
            el.remove();
            done(false);
          });
          el.append(msg, pick, later);
          (document.body || document.documentElement).append(el);
        });
      }
      W.attachRecovery({
        app: "pdf",
        isDirty: () => !!(session.active && session.dirty && fileOpen.pdfDocument),
        revision: () => {
          try {
            return fileOpen.pdfDocument?.annotationStorage?.serializable?.hash ?? null;
          } catch (_) {
            return null;
          }
        },
        snapshot: async () => {
          const doc = fileOpen.pdfDocument;
          if (!doc) return null;
          editor.commit();
          const base = await src();
          if (!base) return null;
          const full = new Uint8Array(await doc.saveDocument());
          if (!NS.PdfjsSaveAdapter.prefixEqual(base, full)) return null;
          const cut = back && back.merged === base.length ? back.orig : base.length,
            head = new TextEncoder().encode(MAGIC + cut + "\n"),
            tail = full.subarray(cut),
            out = new Uint8Array(head.length + tail.length);
          out.set(head);
          out.set(tail, head.length);
          return { data: out, name: session.fileName || "document.pdf" };
        },
        restore: async (file) => {
          const b = new Uint8Array(await file.arrayBuffer()),
            nl = b.indexOf(10),
            m = nl > 0 && /^INKPDFTAIL (\d+)$/.exec(new TextDecoder().decode(b.subarray(0, nl)));
          if (!m) {
            await fileOpen.openFile(file, { authorized: true });
            session.markDirty?.();
            chrome.dirty?.();
            return;
          }
          // "Not now" keeps the draft for the next visit: only a recovered PDF lets it go
          if (!(await ask(file.name, +m[1], b.slice(nl + 1)))) throw new Error("kept for later");
        },
      });
    })();
    global.InkDOSFileLaunch?.setOpenHandler?.(async (file) => {
      if (!(await commands.authorizeReplacement("open"))) return false;
      return !!(await fileOpen.openFile(file, { authorized: true }));
    });
    annotationModes.install();
    global.addEventListener("beforeunload", (e) => {
      authorizedUnload = commands.consumeAuthorizedUnload();
      if (authorizedUnload) {
        authorizedUnload = false;
        return;
      }
      if (commands.hasUnsavedWork()) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
    adapter.measure();
    chrome.title();
    chrome.dirty();
    chrome.page(1, 0);
    syncEditButton();
    let firstContentRendered = false;
    if (session.active) {
      firstContentRendered = await Promise.race([
        firstRender.then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), 2500)),
      ]);
      if (!firstContentRendered) {
        await afterIdle(650);
        await ensureEditingTools();
      }
    }
    await afterIdle(900);
    try {
      await loadReaderTools();
      readerTools = NS.ReaderTools.create({
        session,
        getDocument: () => fileOpen.pdfDocument,
        layout,
        chrome,
        registry,
        canRotate: () => true,
      });
      readerTools.install();
      if (session.active) {
        readerTools.resetDocument();
        readerTools.syncEnabled();
      }
    } catch (e) {
      console.error("Deferred PDF reader tools failed to load", e);
    }
    NS.ReaderCompletionDebug = Object.freeze({
      get readerTools() {
        return readerTools;
      },
      get pageTools() {
        return pageTools;
      },
      layout,
    });
    NS.PdfStabilityDebug = Object.freeze({
      session,
      editor,
      pageLayers,
      viewText,
      extensions,
      layout,
      navigation,
      modeController,
      modeBindings,
      annotationModes,
      fileOpen,
      save,
      get readerTools() {
        return readerTools;
      },
      get pageTools() {
        return pageTools;
      },
      commands,
      registry,
      get editingActive() {
        return editingActive;
      },
      get editingReady() {
        return editingReady;
      },
      get editingLoading() {
        return editingLoading;
      },
    });
  }
  boot().catch((e) => {
    console.error(e);
    const status = $("statusText");
    if (status) status.textContent = "PDF workspace failed to initialize";
  });
})(globalThis);
