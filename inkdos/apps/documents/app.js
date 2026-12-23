(function (global) {
  "use strict";
  const NS = global.InkDOS2Documents;
  if (!NS) throw new Error("Documents runtime namespace missing.");
  const $ = (id) => document.getElementById(id);
  function loadScript(src, test) {
    if (test?.()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error("DOCUMENTS_LOCAL_ASSET_LOAD_FAILED: " + src));
      document.head.appendChild(s);
    });
  }
  function loadCss(href, key) {
    if (document.querySelector("link[data-doc-" + key + "]")) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    l.dataset["doc" + key.toUpperCase()] = "1";
    document.head.appendChild(l);
  }
  async function loadD1() {
    loadCss("ui/d1-tools.css", "d1");
    await loadScript("engine/d1-docx-extension.js", () => !!NS.D1DocxExtension);
    await loadScript("ui/d1-tools.js", () => !!NS.D1Tools);
  }
  async function loadD2() {
    loadCss("ui/d2-tools.css", "d2");
    await loadScript("engine/d2-docx-extension.js", () => !!NS.D2DocxExtension);
    await loadScript("engine/d2-sections-extension.js", () => !!NS.D2SectionsExtension);
    await loadScript("io/rtf-importer.js?v=1", () => !!NS.RtfImporter);
    await loadScript("ui/d2-tools.js", () => !!NS.D2Tools);
    await loadScript("ui/d2-sections.js", () => !!NS.D2Sections);
  }
  // Asks before leaving the page with changes that were not saved.
  function guardLeaving(session, fileOpen) {
    let authorizedUnload = false;
    const homeLink = document.querySelector("a.inkdos-hub-link");
    homeLink?.addEventListener("click", async (e) => {
      if (!session.dirty) return;
      e.preventDefault();
      const href = homeLink.href;
      if (!(await fileOpen.requestLeave())) return;
      authorizedUnload = true;
      global.location.assign(href);
    });
    global.addEventListener("beforeunload", (e) => {
      if (authorizedUnload) {
        authorizedUnload = false;
        return;
      }
      if (!session.dirty) return;
      e.preventDefault();
      e.returnValue = "";
    });
  }
  // Recovery draft while there are unsaved changes (shared/work-safety.js): the document as Save would write it.
  function keepRecoveryDraft({ session, chrome, fileOpen, pagesHost }) {
    global.InkDOSWorkSafety?.attachRecovery({
      app: "documents",
      isDirty: () => session.active !== false && session.dirty,
      revision: () => session.revision,
      snapshot: async () => {
        const docx = session.kind === "docx",
          base = String(chrome.displayName?.() || session.fileName || "Document").replace(/\.(docx|doc|rtf)$/i, "");
        const r = await NS.DocxWriter.save(
          pagesHost,
          base + ".docx",
          docx ? session.sourceBuffer : null,
          docx ? session.sourceContext : null,
        );
        return { data: r.blob, name: base + ".docx" };
      },
      restore: async (file) => {
        await fileOpen.openFile(file);
        session.markDirty();
        chrome.syncDirty?.();
      },
    });
  }
  async function boot() {
    NS.installDocxOnOffFix();
    await loadScript("runtime/commands/document-commands.js", () => !!NS.DocumentCommands);
    await loadD1();
    await loadD2();
    const session = new NS.DocumentSession();
    const state = new NS.DocumentState(session);
    const viewport = $("viewport"),
      pagesHost = $("pagesHost"),
      welcome = $("welcome"),
      fileInput = $("fileInput");
    fileInput.accept =
      ".docx,.rtf,.doc,.odt,.pages,application/vnd.openxmlformats-officedocument.wordprocessingml.document," +
      "application/rtf,application/msword,application/vnd.oasis.opendocument.text,application/vnd.apple.pages";
    const adapter = new NS.ContentViewportAdapter(viewport, pagesHost);
    let zoomControls = null;
    const zoom = new NS.ZoomController(adapter, pagesHost, (info) => zoomControls?.update(info));
    const navigation = NS.NavigationPanel.create({ pagesHost });
    const chrome = NS.ChromeController.create({ session });
    const sessionDialog = NS.SessionDialog.create();
    const surface = NS.PageSurface.create({ state, session, viewport, pagesHost, welcome, zoom, navigation });
    const editor = NS.EditorController.create({
      state,
      session,
      pagesHost,
      surface,
      chrome,
      zoom,
      dialog: sessionDialog,
    });
    const ruler = NS.RulerController.create({ state, editor });
    const saveController = NS.SaveController.create({ session, pagesHost, chrome });
    const fileOpen = NS.FileOpenController.create({
      state,
      session,
      fileInput,
      pagesHost,
      chrome,
      surface,
      editor,
      sessionDialog,
      saveController,
    });
    saveController.setPromoter?.(fileOpen.openFile);
    zoomControls = NS.ZoomControls.create({ zoom });
    const commandRegistry = NS.DocumentCommands.create({ fileOpen, saveController, editor, navigation });
    const commands = NS.CommandController.create({
      session,
      pagesHost,
      chrome,
      fileOpen,
      editor,
      ruler,
      navigation,
      zoom,
      zoomControls,
      commands: commandRegistry,
    });
    const d1 = NS.D1Tools.create({ state, session, pagesHost, surface, editor, navigation, chrome });
    const d2 = NS.D2Tools.create({ state, session, pagesHost, surface, editor, navigation, chrome, d1 });
    const d2Sections = NS.D2Sections.create({ state, session, pagesHost, surface, editor, d1, chrome });
    chrome.setChooseFile(fileOpen.requestOpen);
    NS.Appearance.install();
    zoom.install();
    fileOpen.install();
    document.addEventListener("inkdos:file-launch-error", (e) =>
      chrome.errorPanel(new Error(e.detail?.message || "The selected file could not be opened.")),
    );
    global.InkDOSFileLaunch?.setOpenHandler?.((file) => fileOpen.openFile(file));
    commandRegistry.install();
    commandRegistry.register("insert.comment", () => d2.openComments());
    commandRegistry.register("file.print", () => d1.print());
    commands.install();
    d1.install();
    d2.install();
    d2Sections.install();
    const preview = NS.DocxPreview?.create({ session, pagesHost, chrome });
    preview?.install();
    guardLeaving(session, fileOpen);
    chrome.syncDirty();
    surface.updateStats();
    NS.DocumentsApp = Object.freeze({
      session,
      state,
      zoom,
      d1,
      d2,
      d2Sections,
      open: fileOpen.openFile,
      requestOpen: fileOpen.requestOpen,
      newDocument: fileOpen.requestNew,
      save: saveController.save,
    });
    keepRecoveryDraft({ session, chrome, fileOpen, pagesHost });
  }
  boot().catch((e) => {
    console.error(e);
    const status = $("statusText");
    if (status) status.textContent = "Documents tools failed to load";
  });
})(globalThis);
