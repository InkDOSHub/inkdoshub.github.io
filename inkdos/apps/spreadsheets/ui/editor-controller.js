(function (root) {
  "use strict";
  const NS = (root.InkDOS2Spreadsheets = root.InkDOS2Spreadsheets || {});
  function create({ session, chrome, dialog, actions } = {}) {
    const $ = (id) => document.getElementById(id),
      selection = new NS.SelectionModel(),
      history = new NS.History(60);
    let zoom = null,
      zoomControls = null,
      surface = null,
      formula = null,
      editor = null;
    const viewport = $("contentViewport"),
      stage = $("gridStage"),
      tabs = $("sheetTabs");
    function sheet() {
      return session.activeSheet();
    }
    function ref(r = selection.active.r, c = selection.active.c) {
      return root.LocalXLSX.encodeRef(r, c);
    }
    function isDelimited() {
      return session.sourceKind === "csv" || session.sourceKind === "tsv";
    }
    // Legacy .xls is shown view-only (no conversion to an editable XLSX); reading commands stay available.
    const VIEW_COMMANDS = new Set(["query.hyperlink", "query.comment", "edit.copyPayload", "file.open"]);
    function viewOnly() {
      return session.sourceKind === "xls" || session.sourceKind === "view";
    }
    async function ensureXlsxFor(feature) {
      if (viewOnly()) {
        chrome.toast("Legacy XLS is view-only");
        return false;
      }
      if (!isDelimited()) return true;
      const source = session.sourceKind.toUpperCase();
      const ok = await dialog.confirm({
        title: "Convert to XLSX?",
        message: `${feature} cannot be preserved in ${source}. Convert this workbook to XLSX before applying it?`,
        confirmLabel: "Convert to XLSX",
      });
      if (!ok) return false;
      session.convertToXlsx();
      chrome.sync();
      chrome.toast(`Converted to XLSX for ${feature}`);
      return true;
    }
    function selectedValues() {
      const q = selection.range,
        out = [];
      for (let r = q.r1; r <= q.r2; r++)
        for (let c = q.c1; c <= q.c2; c++) {
          const cell = sheet()?.cells.get(ref(r, c)),
            v = cell?.calculated ?? cell?.v;
          if (v !== "" && v != null) out.push(v);
        }
      return out;
    }
    function updateStats() {
      if (!sheet()) {
        chrome.setSelectionStats("Ready");
        return;
      }
      const vals = selectedValues(),
        nums = vals.filter((v) => typeof v === "number" && Number.isFinite(v)),
        q = selection.range,
        count = (q.r2 - q.r1 + 1) * (q.c2 - q.c1 + 1);
      let text = `${ref()} · ${count} cell${count === 1 ? "" : "s"}`;
      if (nums.length)
        text += ` · Sum ${nums.reduce((a, b) => a + b, 0).toLocaleString()} · Avg ${(nums.reduce((a, b) => a + b, 0) / nums.length).toLocaleString()}`;
      chrome.setSelectionStats(text);
    }
    function updateToolbar() {
      const cell = sheet()?.cells.get(ref()),
        st = cell?.style || {},
        f = st.font || {},
        editing = [...document.querySelectorAll("#formatbar button,#formatbar select,#formatbar input")].filter(
          (el) => !/^(zoom|print)/.test(el.id),
        );
      for (const el of editing)
        if (el.dataset.viewOnly) {
          delete el.dataset.viewOnly;
          el.disabled = false;
        }
      chrome.syncEditorToolbar({
        font: f,
        align: st.align || "",
        vertical: st.vertical || "",
        wrap: !!st.wrap,
        rotation: Number(st.rotation) || 0,
        formatPainterArmed: editor.isFormatPainterArmed(),
        canUndo: history.canUndo,
        canRedo: history.canRedo,
      });
      if (viewOnly())
        for (const el of editing)
          if (!el.disabled) {
            el.dataset.viewOnly = "1";
            el.disabled = true;
          }
    }
    function selectionChanged() {
      surface.refreshSelection();
      formula.sync();
      updateStats();
      updateToolbar();
      chrome.setStatus(`${sheet().name} · ${sheet().maxR + 1}×${sheet().maxC + 1}`);
    }
    function geometry() {
      return NS.GridGeometry.build(sheet(), zoom?.scale || 1);
    }
    function render({ rebuild = false } = {}) {
      if (!session.book?.loaded || !sheet()) return;
      if (rebuild) surface.signature = "";
      const g = geometry();
      surface.setSheet(sheet(), g);
      if (zoom) zoom.geometry = g;
      renderTabs();
      selectionChanged();
      chrome.sync();
      $("startState").hidden = true;
      viewport.hidden = false;
    }
    function changed({ rebuild = false, label = "" } = {}) {
      render({ rebuild });
      chrome.toast(label || "Workbook updated");
    }
    editor = new NS.WorkbookEditor({ session, selection, history, onChange: changed });
    const numericDisplay = (value, cell) => NS.NumberText.numericDisplay(value, cell, session.book?.date1904);
    const cellTools = { session, chrome, selection, editor, sheet, ref, viewOnly, isDelimited, ensureXlsxFor };
    const { fillRange } = NS.FillSeries.create({ ...cellTools, numericDisplay });
    const { copyPayload, pastePayload, copy, paste } = NS.CellClipboard.create({
      ...cellTools,
      runCommand: (id, ...args) => commands.execute(id, ...args),
    });
    async function commitValueGuarded(value) {
      if (viewOnly()) return false;
      if (String(value ?? "").startsWith("=") && !(await ensureXlsxFor("Formulas"))) return false;
      return true;
    }
    function createCommands() {
      const registry = new Map();
      function register(id, handler) {
        if (!id || typeof handler !== "function") throw new TypeError("Invalid spreadsheet command");
        registry.set(id, handler);
        return id;
      }
      function registerGuarded(id, label, handler) {
        return register(id, (...args) => {
          if (!isDelimited()) return handler(...args);
          return ensureXlsxFor(label).then((ok) => (ok ? handler(...args) : false));
        });
      }
      function execute(id, ...args) {
        const handler = registry.get(id);
        if (!handler) throw new Error("SPREADSHEET_COMMAND_NOT_REGISTERED: " + id);
        if (viewOnly() && !VIEW_COMMANDS.has(id)) {
          chrome.toast("Legacy XLS is view-only");
          return false;
        }
        return handler(...args);
      }
      registerGuarded("format.painter", "Format painter", () => {
        const result = editor.toggleFormatPainter();
        updateToolbar();
        return result;
      });
      registerGuarded("format.bold", "Bold formatting", () => editor.toggleFont("bold"));
      registerGuarded("format.italic", "Italic formatting", () => editor.toggleFont("italic"));
      registerGuarded("format.underline", "Underline formatting", () => editor.toggleFont("underline"));
      registerGuarded("format.strike", "Strikethrough formatting", () => editor.toggleFont("strike"));
      registerGuarded("format.alignment", "Cell alignment", (value) => editor.setAlignment(value));
      registerGuarded("format.verticalAlignment", "Vertical alignment", (value) => editor.setVerticalAlignment(value));
      registerGuarded("format.wrap", "Text wrapping", (value) => editor.setWrap(value));
      registerGuarded("format.rotation", "Text rotation", (value) => editor.setRotation(value));
      registerGuarded("insert.hyperlink", "Hyperlink", (target) => editor.setHyperlink(target));
      registerGuarded("remove.hyperlink", "Hyperlink", () => editor.removeHyperlink());
      register("query.hyperlink", () => editor.activeHyperlink());
      registerGuarded("insert.comment", "Cell comment", (text) => editor.setComment(text));
      registerGuarded("remove.comment", "Cell comment", () => editor.removeComment());
      register("query.comment", () => editor.activeComment());
      registerGuarded("insert.chart", "Chart", (type) => editor.addChart(type));
      registerGuarded("data.filter", "Filter", () => editor.toggleFilter());
      registerGuarded("data.sort", "Sort", (direction) => editor.sortSelection(direction));
      registerGuarded("format.font", "Font changes", (value) => editor.setFont(value));
      registerGuarded("format.fontSize", "Font-size changes", (value) => editor.setFontSize(value));
      registerGuarded("format.textColor", "Text color", (value) => editor.setTextColor(value));
      registerGuarded("format.fillColor", "Cell fill color", (value) => editor.setFillColor(value));
      registerGuarded("format.borders", "Cell borders", (sides, style, width, color) =>
        editor.setBorders(sides, style, width, color),
      );
      registerGuarded("format.number", "Number formatting", (value) => editor.setNumberFormat(value));
      registerGuarded("format.decimals", "Decimal-place formatting", (delta) => editor.adjustDecimals(delta));
      registerGuarded("format.merge", "Merged cells", () => editor.toggleMerge());
      register("structure.insertRow", () => editor.insertRow());
      register("structure.insertColumn", () => editor.insertColumn());
      register("structure.deleteRows", () => editor.deleteRows());
      register("structure.deleteColumns", () => editor.deleteColumns());
      register("edit.clear", () => editor.clear());
      register("edit.undo", () => editor.undo());
      register("edit.redo", () => editor.redo());
      register("edit.copyPayload", copyPayload);
      register("edit.pastePayload", pastePayload);
      register("edit.fill", (source, target, opts) => fillRange(source, target, opts));
      register("operation.apply", (kind, factor) => {
        const feature = ["sum", "average", "min", "max", "count"].includes(kind)
          ? "Formulas"
          : kind === "percent"
            ? "Percentage formatting"
            : "";
        if (feature && isDelimited())
          return ensureXlsxFor(feature).then((ok) => (ok ? editor.operation(kind, factor) : false));
        return editor.operation(kind, factor);
      });
      register("file.save", () => actions.save?.());
      register("file.open", () => actions.open?.());
      return Object.freeze({ execute, has: (id) => registry.has(id), list: () => [...registry.keys()] });
    }
    const commands = createCommands();
    surface = new NS.GridSurface({
      viewport,
      stage,
      selection,
      canEdit: () => !viewOnly(),
      onSelectionChange: selectionChanged,
      onCommit: async (value, r, c) => {
        if (!(await commitValueGuarded(value))) return;
        editor.commitValue(value, r, c);
        selectionChanged();
      },
      onResizeColumn: (c, e) => resizeAxis("column", c, e),
      onResizeRow: (r, e) => resizeAxis("row", r, e),
      onFill: (source, target, opts) => commands.execute("edit.fill", source, target, opts),
    });
    zoom = new NS.ZoomController({
      viewport,
      getSheet: sheet,
      onGeometry: (g) => {
        surface.geometry = g;
        surface.applyGeometry();
        surface.refreshCells();
      },
      onChange: () => zoomControls?.update(),
    });
    zoomControls = NS.ZoomControls.create({ zoom, viewport });
    zoomControls.install();
    formula = NS.FormulaBar.create({
      nameBox: $("nameBox"),
      input: $("formulaInput"),
      functions: $("functionSelect"),
      session,
      selection,
      editor,
      onNavigate: () => {
        surface.refreshSelection();
        surface.scrollActive();
        selectionChanged();
      },
      onCommitted: selectionChanged,
      beforeCommit: commitValueGuarded,
    });
    NS.SheetPrinting.install({ session, sheet });
    const viewportAdapter = new NS.ContentViewportAdapter(viewport);
    viewportAdapter.install(() => zoom.restoreStable());
    function resizeAxis(kind, index, startEvent) {
      const s = sheet(),
        start = kind === "column" ? startEvent.clientX : startEvent.clientY,
        initial =
          kind === "column" ? s.widths[index] || s.defaultColWidth || 68 : s.heights[index] || s.defaultRowHeight || 20;
      const move = (e) => {
        const delta = (kind === "column" ? e.clientX : e.clientY) - start;
        $("resizeGuide").hidden = false;
        $("resizeGuide").className = kind;
        $("resizeGuide").style[kind === "column" ? "left" : "top"] = (kind === "column" ? e.clientX : e.clientY) + "px";
        $("resizeBadge").hidden = false;
        $("resizeBadge").textContent =
          `${kind === "column" ? root.LocalXLSX.colName(index) : "Row " + (index + 1)}: ${Math.round(initial + delta)} px`;
      };
      const up = async (e) => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        $("resizeGuide").hidden = true;
        $("resizeBadge").hidden = true;
        const delta = (kind === "column" ? e.clientX : e.clientY) - start;
        if (!(await ensureXlsxFor(kind === "column" ? "Column width" : "Row height"))) return;
        if (kind === "column") editor.resizeColumn(index, initial + delta);
        else editor.resizeRow(index, initial + delta);
        render({ rebuild: false });
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up, { once: true });
    }
    function renderTabs() {
      NS.WorksheetTabs.render(tabs, session.book, {
        onActivate: (i) => {
          session.book.active = i;
          selection.select(0, 0, sheet(), false);
          history.reset();
          zoom.canonicalAnchor = null;
          viewport.scrollTo({ left: 0, top: 0 });
          surface.signature = "";
          render({ rebuild: true });
        },
        onAdd: async (name) => {
          if (!(await ensureXlsxFor("Add worksheet"))) return;
          const blank = root.LocalXLSX.createBlank().sheets[0];
          blank.name = name;
          blank.path = "";
          blank.xml = "";
          session.book.sheets.push(blank);
          session.book.active = session.book.sheets.length - 1;
          session.markDirty();
          history.reset();
          selection.select(0, 0, blank, false);
          surface.signature = "";
          render({ rebuild: true });
          chrome.toast(name + " added");
        },
        canDelete: () =>
          !viewOnly() &&
          session.book.sheets.length > 1 &&
          session.book.sheets.filter((s) => !["hidden", "veryHidden"].includes(s.state)).length > 1,
        onDelete: async (i) => {
          const current = session.book.sheets[i];
          if (!current) return;
          if (!(await ensureXlsxFor("Delete worksheet"))) return;
          const ok = await dialog.confirm({
            title: "Delete worksheet?",
            message: `Delete “${current.name}”? This structural action is not part of Undo.`,
            confirmLabel: "Delete",
          });
          if (!ok) return;
          session.book.sheets.splice(i, 1);
          session.book.active = Math.min(i, session.book.sheets.length - 1);
          session.markDirty();
          history.reset();
          selection.select(0, 0, sheet(), false);
          surface.signature = "";
          render({ rebuild: true });
          chrome.toast(current.name + " deleted");
        },
      });
    }
    function activate() {
      history.reset();
      NS.FormulaDisplay = numericDisplay;
      NS.FormulaEvaluator.recalculate(session.book, { keepCached: true });
      selection.select(0, 0, sheet(), false);
      zoom.scale = 1;
      zoom.canonicalAnchor = null;
      viewport.scrollTo({ left: 0, top: 0 });
      surface.signature = "";
      render({ rebuild: true });
      zoom.rebuild(null);
      const diag = session.book?.legacyDiagnostics,
        formulaInfo =
          session.sourceKind === "xls" && diag?.formulaCount
            ? ` · formulas ${diag.decodedFormulaCount || 0}/${diag.formulaCount}`
            : "";
      const formulaInput = $("formulaInput");
      if (formulaInput) formulaInput.readOnly = viewOnly();
      chrome.setStatus(
        `${session.sourceKind === "xls" ? "Legacy XLS · view only" : "Workbook ready"} · ` +
          `${session.book.sheets.length} sheet${session.book.sheets.length === 1 ? "" : "s"}${formulaInfo}`,
      );
    }
    function move(dr, dc, extend = false) {
      selection.select(selection.active.r + dr, selection.active.c + dc, sheet(), extend);
      surface.refreshSelection();
      surface.scrollActive();
      selectionChanged();
    }
    function keydown(e) {
      if (!session.book?.loaded || e.target.closest("input,select") || surface.editing) return;
      const meta = e.metaKey || e.ctrlKey,
        key = e.key.toLowerCase();
      if (meta && key === "z") {
        e.preventDefault();
        e.shiftKey ? commands.execute("edit.redo") : commands.execute("edit.undo");
        return;
      }
      if (meta && key === "y") {
        e.preventDefault();
        commands.execute("edit.redo");
        return;
      }
      if (meta && key === "s") {
        e.preventDefault();
        commands.execute("file.save");
        return;
      }
      if (meta && key === "o") {
        e.preventDefault();
        commands.execute("file.open");
        return;
      }
      if (!meta && !e.altKey && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault();
        commands.execute("edit.clear");
        return;
      }
      if (!meta && !e.altKey && e.key.length === 1) {
        e.preventDefault();
        if (!viewOnly()) surface.startTyping(e.key);
        return;
      }
      const map = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
        Tab: [0, e.shiftKey ? -1 : 1],
        Enter: [e.shiftKey ? -1 : 1, 0],
      };
      if (map[e.key]) {
        e.preventDefault();
        move(...map[e.key], e.shiftKey && !["Tab", "Enter"].includes(e.key));
      }
    }
    window.addEventListener("keydown", keydown);
    window.addEventListener("copy", copy);
    window.addEventListener("paste", paste);
    return Object.freeze({
      activate,
      render,
      selectionChanged,
      commands,
      get selection() {
        return selection;
      },
      get editor() {
        return editor;
      },
      get zoom() {
        return zoom;
      },
    });
  }
  NS.EditorController = Object.freeze({ create });
})(globalThis);
