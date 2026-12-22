// Starts the PDF app: creates its parts in order, joins them, and loads the reader tools once the first page is shown.
// The parts are kept in one object, `app`, which each function reads when it runs.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2PdfP4 = global.InkDOS2PdfP4 || {}),
    $ = (id) => document.getElementById(id);
  // The cover over the page while a file opens; it goes away when the first page is painted.
  function createOpeningCover() {
    const loading = $("pdfLoading");
    let awaitingPaint = false;
    function hide() {
      awaitingPaint = false;
      if (loading) loading.hidden = true;
    }
    return {
      show() {
        awaitingPaint = false;
        if (loading) loading.hidden = false;
      },
      armPaint() {
        awaitingPaint = true;
      },
      hide,
      painted() {
        if (awaitingPaint) hide();
      },
    };
  }
  function createCore() {
    const session = new NS.PdfSession(),
      app = {
        session,
        chrome: NS.ChromeController.create({ session }),
        scheduler: new NS.PageScheduler(9),
        registry: NS.CommandRegistry.create(),
        commands: null,
        readerTools: null,
        layout: null,
        readingResume: null,
      };
    app.editMode = NS.EditMode.create(app);
    app.cover = createOpeningCover();
    app.readerProxy = Object.freeze({
      resetDocument: () => app.readerTools?.resetDocument(),
      syncEnabled: () => app.readerTools?.syncEnabled(),
    });
    app.pageProxy = Object.freeze({
      resetDocument: () => app.editMode.pageTools?.resetDocument(),
      syncEnabled: () => app.editMode.pageTools?.syncEnabled(),
    });
    return app;
  }
  function createPageParts(app) {
    const { session, chrome, registry } = app;
    app.editor = new NS.PdfjsEditorAdapter({
      container: $("contentViewport"),
      viewer: $("pdfStack"),
      session,
      chrome,
      onState: () => app.commands?.syncEditor(),
    });
    app.pageLayers = new NS.PdfjsPageLayers({ editor: app.editor });
    app.viewText = new NS.PdfjsViewText();
    app.extensions = new NS.ReviewAnnotations({ editor: app.editor, session, chrome, registry });
  }
  function createLayout(app) {
    const { editor, pageLayers, viewText, extensions, editMode, cover } = app;
    let resolveFirstRender = null;
    app.firstRender = new Promise((resolve) => {
      resolveFirstRender = resolve;
    });
    app.layout = new NS.PageLayout({
      viewport: $("contentViewport"),
      stack: $("pdfStack"),
      onPageChange: (n) => app.commands?.syncPage(),
      onScaleChange: (s) => {
        editor.setScale(s);
        app.zoomControls?.setEffective(s);
      },
      onPageRendered: async (info) => {
        cover.painted();
        if (resolveFirstRender) {
          resolveFirstRender(info);
          resolveFirstRender = null;
        }
        if (!editMode.active) {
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
  }
  function createControls(app) {
    const { layout, chrome, registry, editor, extensions, pageLayers } = app;
    app.adapter = new NS.ContentViewportAdapter($("contentViewport"), (m) => layout.setMetrics(m));
    app.zoom = new NS.ZoomController(layout, () => {});
    app.zoomControls = NS.ZoomControls.create({ zoom: app.zoom });
    app.navigation = NS.NavigationController.create({ layout, chrome, anchor: $("navPanelBtn"), registry });
    app.modeController = NS.ModeController.create({ editor, extensions, pageLayers, chrome });
    app.modeBindings = NS.ModeBindings.create({ registry, modeController: app.modeController });
    app.annotationModes = NS.AnnotationModes.create({
      extensions,
      modeController: app.modeController,
      chrome,
      rerender: () => {
        for (const v of layout.views.values()) v.policy = null;
        return layout.rerenderVisible(true);
      },
    });
  }
  function createFileOpen(app) {
    const { session, chrome, layout, editor, pageLayers, viewText, extensions, navigation, modeController } = app,
      { editMode, cover, readerProxy, pageProxy } = app;
    let resumeEditingAfterReplace = false;
    app.fileOpen = NS.FileOpenController.create({
      session,
      chooseTarget: (file) => (app.readingResume ? app.readingResume.chooseTab(file) : "replace"),
      fileInput: $("fileInput"),
      scheduler: app.scheduler,
      layout,
      chrome,
      onOpenStarted: cover.show,
      onOpenReady: cover.armPaint,
      onOpenFailed: cover.hide,
      prepareToReplace: () => {
        editor.commit();
        return editor.doc?.annotationStorage.serializable.hash;
      },
      canReplace: () => !app.save.saving,
      onBeforeReplace: async (info) => {
        resumeEditingAfterReplace = !!info?.internal && editMode.active;
        editMode.setActive(false);
        modeController.setMode("view");
        readerProxy.resetDocument();
        pageProxy.resetDocument();
        viewText.clear();
        layout.clearDocument();
        extensions.setDocument(null);
        pageLayers.setDocument(null);
        navigation.close();
        editMode.syncButton();
      },
      onDocumentOpened: async (info) => {
        const resume = !!info?.internal && resumeEditingAfterReplace && editMode.ready;
        resumeEditingAfterReplace = false;
        navigation.setDocument(info.pdfDocument, info.pageCount).catch(() => {});
        readerProxy.resetDocument();
        readerProxy.syncEnabled();
        pageProxy.resetDocument();
        pageProxy.syncEnabled();
        if (resume) {
          pageLayers.setDocument(info.pdfDocument);
          extensions.setDocument(info.pdfDocument);
          editMode.setActive(true);
          modeController.setMode("annotate");
          queueMicrotask(() => editMode.hydrateLayers().catch((e) => console.warn("PDF edit layer restore failed", e)));
        } else {
          editMode.setActive(false);
          extensions.setDocument(null);
          pageLayers.setDocument(null);
          modeController.setMode("view");
        }
        editMode.syncButton();
        app.readingResume?.opened(info);
      },
    });
  }
  function createCommands(app) {
    const { session, chrome, editor, fileOpen, layout } = app;
    app.readingResume = NS.ReadingResume?.create({ session, layout, chrome }) || null;
    app.readingResume?.install();
    app.save = NS.SaveController.create({ session, getDocument: () => fileOpen.pdfDocument, editor, chrome });
    app.commands = NS.CommandController.create({
      session,
      chrome,
      fileOpen,
      save: app.save,
      layout,
      editor,
      navigation: app.navigation,
      modeController: app.modeController,
      readerTools: app.readerProxy,
      pageTools: app.pageProxy,
      registry: app.registry,
      extensions: app.extensions,
      annotationModes: app.annotationModes,
    });
  }
  function installParts(app) {
    const { fileOpen, zoomControls, editMode } = app;
    NS.Appearance.install();
    fileOpen.install();
    zoomControls.install();
    NS.PageTurn?.create({
      layout: app.layout,
      zoom: app.zoom,
      zoomControls,
      viewport: $("contentViewport"),
      stack: $("pdfStack"),
      button: $("singlePage"),
      isEditing: () => editMode.active,
    }).install();
    app.navigation.install();
    app.extensions.install();
    app.modeController.install();
    app.modeBindings.install();
    app.commands.install();
    editMode.install();
  }
  function installFileLaunch({ chrome, commands, fileOpen, session, editor }) {
    document.addEventListener("inkdos:file-launch-error", (e) => {
      chrome.error(new Error(e.detail?.message || "The selected file could not be opened."));
      chrome.status("Open failed");
    });
    NS.MarksRecovery.install({ session, chrome, editor, fileOpen });
    global.InkDOSFileLaunch?.setOpenHandler?.(async (file) => {
      if (!(await commands.authorizeReplacement("open"))) return false;
      return !!(await fileOpen.openFile(file, { authorized: true }));
    });
  }
  function guardUnsavedWork(commands) {
    global.addEventListener("beforeunload", (e) => {
      if (commands.consumeAuthorizedUnload()) return;
      if (commands.hasUnsavedWork()) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
  }
  // A file already opening gets 2.5 s to show its first page before the editing tools are loaded.
  async function waitForFirstPage({ session, firstRender, editMode }) {
    if (!session.active) return;
    const rendered = await Promise.race([
      firstRender.then(() => true),
      new Promise((resolve) => setTimeout(() => resolve(false), 2500)),
    ]);
    if (rendered) return;
    await NS.DeferredScripts.afterIdle(650);
    await editMode.ensureTools();
  }
  async function startReaderTools(app) {
    const { session, chrome, layout, registry, fileOpen } = app;
    try {
      await NS.DeferredScripts.loadReaderTools();
      app.readerTools = NS.ReaderTools.create({
        session,
        getDocument: () => fileOpen.pdfDocument,
        layout,
        chrome,
        registry,
        canRotate: () => true,
      });
      app.readerTools.install();
      if (session.active) {
        app.readerTools.resetDocument();
        app.readerTools.syncEnabled();
      }
    } catch (e) {
      console.error("Deferred PDF reader tools failed to load", e);
    }
  }
  function publishDebugObjects(app) {
    const { editMode, layout } = app;
    NS.ReaderCompletionDebug = Object.freeze({
      get readerTools() {
        return app.readerTools;
      },
      get pageTools() {
        return editMode.pageTools;
      },
      layout,
    });
    NS.PdfStabilityDebug = Object.freeze({
      session: app.session,
      editor: app.editor,
      pageLayers: app.pageLayers,
      viewText: app.viewText,
      extensions: app.extensions,
      layout,
      navigation: app.navigation,
      modeController: app.modeController,
      modeBindings: app.modeBindings,
      annotationModes: app.annotationModes,
      fileOpen: app.fileOpen,
      save: app.save,
      get readerTools() {
        return app.readerTools;
      },
      get pageTools() {
        return editMode.pageTools;
      },
      commands: app.commands,
      registry: app.registry,
      get editingActive() {
        return editMode.active;
      },
      get editingReady() {
        return editMode.ready;
      },
      get editingLoading() {
        return editMode.loading;
      },
    });
  }
  async function boot() {
    await NS.DeferredScripts.loadStabilityInfrastructure();
    NS.ToolbarRail.install($("editbar"));
    NS.PdfWorker.configure();
    const app = createCore();
    createPageParts(app);
    createLayout(app);
    createControls(app);
    createFileOpen(app);
    createCommands(app);
    installParts(app);
    installFileLaunch(app);
    app.annotationModes.install();
    guardUnsavedWork(app.commands);
    app.adapter.measure();
    app.chrome.title();
    app.chrome.dirty();
    app.chrome.page(1, 0);
    app.editMode.syncButton();
    await waitForFirstPage(app);
    await NS.DeferredScripts.afterIdle(900);
    await startReaderTools(app);
    publishDebugObjects(app);
  }
  boot().catch((e) => {
    console.error(e);
    const status = $("statusText");
    if (status) status.textContent = "PDF workspace failed to initialize";
  });
})(globalThis);
