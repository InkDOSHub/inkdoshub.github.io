(function (global) {
  "use strict";
  const NS = global.InkDOS2Presentations;
  if (!NS) throw new Error("Presentations private runtime namespace missing.");
  const $ = (id) => document.getElementById(id);
  const session = new NS.PresentationSession();
  let editor = null,
    commands = null,
    p1Tools = null,
    p2Tools = null;
  const chrome = NS.ChromeController.create({ session });
  const selection = new NS.SelectionController(() => editor?.sync());
  const history = new NS.HistoryController(session, () => {
    editor?.sync();
    p2Tools?.sync?.();
  });
  const adapter = new NS.ContentViewportAdapter($("viewport"), $("stage"));
  let zoomControls = null;
  const zoom = new NS.ZoomController(
    adapter,
    $("stage"),
    $("slideShell"),
    $("slideCanvas"),
    () => session.currentSlide,
    (info) => zoomControls?.update(info),
  );
  const surface = NS.SlideSurface.create({
    session,
    stage: $("stage"),
    shell: $("slideShell"),
    canvas: $("slideCanvas"),
    selection,
    history,
    onModelChange: () => {
      panel.render({ ensureActive: false });
      editor?.sync();
      p1Tools?.sync?.();
      p2Tools?.sync?.();
    },
  });
  let panel = null;
  panel = NS.SlidePanelController.create({
    session,
    workspace: $("workspace"),
    panel: $("slidePanel"),
    inner: $("slidePanelInner"),
    onNavigate: (index) => {
      commands?.execute("navigation.to", index);
      p1Tools?.sync?.();
      p2Tools?.sync?.();
    },
    onLayout: () => zoom.apply({ preserveFocus: true }),
  });
  zoomControls = NS.ZoomControls.create({ zoom });
  NS.SlideSwipe.install({
    session,
    viewport: $("viewport"),
    shell: $("slideShell"),
    stage: $("stage"),
    canvas: $("slideCanvas"),
    goTo: (index) => commands?.execute("navigation.to", index),
  });
  const preview = NS.OpeningPreview.create({ session, surface, zoom, adapter, onChange: () => commands?.sync() });
  // .odp / .key: shown read-only by an embedded open-source viewer (io/external-viewer.js) over the workspace
  let externalViewer = null;
  function viewer() {
    const host = document.getElementById("workspace");
    if (!externalViewer && NS.ExternalViewer && host)
      externalViewer = NS.ExternalViewer.create({ host, cover: [...host.children] });
    return externalViewer;
  }
  function showOpenedDeck() {
    if (session.sourceKind !== "view") externalViewer?.close();
    NS.OpeningPreview.dismissStartState();
    selection.clear();
    surface.render();
    panel.render();
    zoom.recenter();
    chrome.title();
    chrome.stats();
    commands?.sync();
    p1Tools?.sync?.();
    p2Tools?.hydrate?.().catch?.((e) => {
      console.error(e);
      chrome.status("PPT-P2 transition metadata unavailable");
    });
  }
  function createFileOpen() {
    return NS.PptxOpenController.create({
      session,
      fileInput: $("fileInput"),
      history,
      chrome,
      onOpenStart: ({ op }) => {
        if (preview.state && preview.state.op !== op) preview.clear({ op: preview.state.op, committed: false });
      },
      onPreview: preview.show,
      onPreviewClear: preview.clear,
      onView: (file) => viewer()?.show(file),
      onCommit: showOpenedDeck,
    });
  }
  const fileOpen = createFileOpen();
  const save = NS.SaveController.create({
    session,
    chrome,
    promoteLegacyPpt: ({ bytes, fileName }) =>
      fileOpen.openFile(new File([bytes], fileName, { type: NS.FileDelivery.MIME })),
  });
  const slideshow = NS.SlideshowController.create({
    session,
    overlay: $("presentOverlay"),
    host: $("presentHost"),
    counter: $("presentCounter"),
    renderSlide: (slide) =>
      NS.slideForShow(slide, { session, selection, surface, fitText: () => p1Tools?.fitLegacyText?.() }),
  });
  function createEditor() {
    return NS.EditingController.create({
      session,
      history,
      selection,
      surface,
      panel,
      zoom,
      chrome,
      onStructureChange: () => {
        p1Tools?.sync?.();
        p2Tools?.sync?.();
      },
    });
  }
  editor = createEditor();
  function createCommands() {
    return NS.CommandController.create({
      session,
      history,
      selection,
      chrome,
      fileOpen,
      save,
      editor,
      panel,
      slideshow,
      isBusy: () => !!preview.state,
      onCancelBusy: () => preview.state && preview.clear({ op: preview.state.op, committed: false }),
      onStructureChange: () => {
        if (session.sourceKind !== "view") externalViewer?.close();
        p1Tools?.sync?.();
        p2Tools?.sync?.();
      },
    });
  }
  commands = createCommands();
  NS.Appearance.install();
  fileOpen.install();
  zoomControls.install();
  editor.install(commands);
  commands.install();
  global.InkDOSFileLaunch?.setOpenHandler?.(async (file) => {
    if (!(await commands.authorizeReplacement("open"))) return false;
    return !!(await fileOpen.openFile(file));
  });
  surface.render();
  panel.render();
  zoom.install();
  chrome.title();
  chrome.stats();
  chrome.setRetry(fileOpen.requestOpen);
  NS.PptxPreview?.create({ session, save, chrome, host: $("workspace") })?.install();
  // Recovery draft while there are unsaved changes (shared/work-safety.js): the deck as Save would write it.
  function keepRecoveryDraft() {
    global.InkDOSWorkSafety?.attachRecovery({
      app: "presentations",
      isDirty: () => !!session.dirty,
      revision: () => session.revision,
      snapshot: async () => {
        const base = String(session.fileName || "Presentation").replace(/\.(pptx|ppt)$/i, "");
        return { data: await NS.PptxWriter.build(session), name: base + ".pptx" };
      },
      restore: async (file) => {
        await fileOpen.openFile(file);
        session.markDirty();
        try {
          chrome.title?.();
        } catch (_) {}
      },
    });
  }
  keepRecoveryDraft();
  // Tools loaded after the page is ready. ready(): what the script gives; the messages are for when it fails.
  function loadTool(src, ready, noFile, noStart) {
    if (ready()) return Promise.resolve(ready());
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => (ready() || !noStart ? resolve(ready() || null) : reject(new Error(noStart)));
      s.onerror = () => reject(new Error(noFile));
      document.head.appendChild(s);
    });
  }
  const loadP1Tools = () =>
    loadTool(
      "ui/ppt-p1-tools.js",
      () => NS.PptP1Tools,
      "PPT-P1 tools could not be loaded locally.",
      "PPT-P1 tools did not initialize.",
    );
  const loadP2Tools = () =>
    loadTool(
      "ui/ppt-p2-tools.js",
      () => NS.PptP2Tools,
      "PPT-P2 tools could not be loaded locally.",
      "PPT-P2 tools did not initialize.",
    );
  const loadP2TableToolsUi = () =>
    loadTool(
      "ui/ppt-p2-table-tools-ui.js",
      () => NS.PptP2TableToolsUi,
      "PPT-P2 Table Tools UI could not be loaded locally.",
    );
  const loadTextColumns = () =>
    loadTool(
      "io/pptx-text-columns.js",
      () => NS.PptxTextColumns,
      "PPTX text-column fidelity runtime could not be loaded locally.",
      "PPTX text-column fidelity runtime did not initialize.",
    );
  function startOptionalTools() {
    loadTextColumns()
      .then((T) =>
        T.install({
          session,
          canvas: $("slideCanvas"),
          thumbs: $("slidePanelInner"),
          presentHost: $("presentHost"),
          presentCounter: $("presentCounter"),
        }),
      )
      .catch((e) => {
        console.error(e);
        chrome.status("PPTX text-column fidelity unavailable");
      });
    loadP1Tools()
      .then((T) => {
        p1Tools = T.create({ session, history, selection, surface, panel, editor, chrome });
        p1Tools.install();
        editor.sync();
      })
      .catch((e) => {
        console.error(e);
        chrome.status("PPT-P1 object tools unavailable");
      });
    loadP2Tools()
      .then(async (T) => {
        p2Tools = T.create({ session, history, commands, editor, chrome });
        p2Tools.install();
        await p2Tools.hydrate();
        editor.sync();
        await loadP2TableToolsUi();
      })
      .catch((e) => {
        console.error(e);
        chrome.status("PPT-P2 tools unavailable");
      });
  }
  startOptionalTools();
  function inspect() {
    const rect = (e) => {
      const r = e.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const active = $("slidePanelInner").querySelector(".slide-thumb.active");
    const canvas = $("slideCanvas"),
      viewport = $("viewport"),
      workspace = $("workspace"),
      bar = $("editbar");
    return Object.freeze({
      session: {
        fileName: session.fileName,
        sourceKind: session.sourceKind,
        dirty: session.dirty,
        slideCount: session.slides.length,
        currentIndex: session.currentIndex,
        currentSlideId: session.currentSlideId,
        selectedObjectId: selection.objectId,
      },
      view: {
        mode: zoom.mode,
        manual: zoom.manual,
        scale: zoom.scale,
        panelOpen: panel.isOpen,
        orientation: adapter.metrics().orientation,
      },
      geometry: {
        documentOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        documentOverflowY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
        bodyOverflowX: document.body.scrollWidth - document.body.clientWidth,
        toolbarClientWidth: bar.clientWidth,
        toolbarScrollWidth: bar.scrollWidth,
        viewport: rect(viewport),
        workspace: rect(workspace),
        panel: rect($("slidePanel")),
        canvas: rect(canvas),
        activeThumb: active ? rect(active) : null,
        viewportScrollWidth: viewport.scrollWidth,
        viewportClientWidth: viewport.clientWidth,
        viewportScrollHeight: viewport.scrollHeight,
        viewportClientHeight: viewport.clientHeight,
      },
    });
  }
  function publicApi() {
    return {
      session,
      history,
      selection,
      zoom,
      panel,
      open: fileOpen.openFile,
      newPresentation: commands.requestNew,
      save: save.save,
      present: slideshow.open,
      executeCommand: commands.execute,
      hasCommand: commands.has,
      listCommands: commands.list,
      inspect,
      get openingPreview() {
        return preview.state ? { op: preview.state.op } : null;
      },
      get p1Tools() {
        return p1Tools;
      },
      get p2Tools() {
        return p2Tools;
      },
    };
  }
  NS.PresentationsApp = Object.freeze(publicApi());
  global.__inkdosPresentations = NS.PresentationsApp;
})(globalThis);
