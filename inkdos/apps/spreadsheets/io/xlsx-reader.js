// Reads an .xlsx package into the workbook model: sheets, cells, formulas, tables.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const {
    relsPathFor,
    xml,
    localAll,
    REL,
    normalizePath,
    localOne,
    decodeRef,
    colName,
    cloneCell,
    sheetPart,
    widthPx,
    heightPx,
    decodeRange,
  } = NS.XlsxXml;
  const { parseDrawings, resolveChartData } = NS.XlsxDrawings;
  const { parseStyles, formatValue } = NS.XlsxStyles;

  async function parseTableParts(read, sheetPath, sheetDoc) {
    const result = [],
      relsRaw = await read(relsPathFor(sheetPath));
    if (!relsRaw) return result;
    const rels = xml(relsRaw),
      map = {};
    rels.querySelectorAll("Relationship").forEach((r) => (map[r.getAttribute("Id")] = r.getAttribute("Target")));
    for (const tp of localAll(sheetDoc, "tablePart")) {
      const rid = tp.getAttributeNS(REL, "id") || tp.getAttribute("r:id"),
        target = map[rid];
      if (!target) continue;
      const path = normalizePath(sheetPath, target),
        raw = await read(path);
      if (!raw) continue;
      const d = xml(raw),
        root = d.documentElement;
      result.push({
        path,
        ref: root.getAttribute("ref") || "",
        name: root.getAttribute("displayName") || root.getAttribute("name") || "Table",
        style: localOne(root, "tableStyleInfo")?.getAttribute("name") || "",
      });
    }
    return result;
  }
  const SHARED_REF =
    /((?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_. ]*)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?:\s*:\s*(\$?)([A-Za-z]{1,3})(\$?)(\d+))?/g;
  function shiftSharedRef(colAbs, col, rowAbs, row, dr, dc) {
    let c = decodeRef(col.toUpperCase() + "1").c,
      r = Number(row) - 1;
    if (!colAbs) c += dc;
    if (!rowAbs) r += dr;
    if (c < 0 || r < 0) return "#REF!";
    return `${colAbs || ""}${colName(c)}${rowAbs || ""}${r + 1}`;
  }
  function shiftSharedChunk(chunk, dr, dc) {
    return chunk.replace(
      SHARED_REF,
      (full, prefix, cAbs1, col1, rAbs1, row1, cAbs2, col2, rAbs2, row2, offset, text) => {
        const prev = offset > 0 ? text[offset - 1] : "",
          next = text[offset + full.length] || "";
        if (/[A-Za-z0-9_.\[\]]/.test(prev) || /[A-Za-z0-9_]/.test(next)) return full;
        if (!prefix && !col2 && next === "(") return full;
        const first = shiftSharedRef(cAbs1, col1, rAbs1, row1, dr, dc);
        if (!col2) return `${prefix || ""}${first}`;
        const second = shiftSharedRef(cAbs2, col2, rAbs2, row2, dr, dc);
        if (first === "#REF!" || second === "#REF!") return "#REF!";
        return `${prefix || ""}${first}:${second}`;
      },
    );
  }
  function shiftSharedFormula(formula, dr, dc) {
    const text = String(formula || "");
    let out = "",
      start = 0,
      quoted = false;
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== '"') continue;
      if (!quoted) {
        out += shiftSharedChunk(text.slice(start, i), dr, dc);
        start = i;
        quoted = true;
      } else {
        out += text.slice(start, i + 1);
        start = i + 1;
        quoted = false;
      }
    }
    out += quoted ? text.slice(start) : shiftSharedChunk(text.slice(start), dr, dc);
    return out;
  }
  // Large sheets: hand the page back to the browser every ~40 ms while reading cells, so the window stays
  // responsive and can show progress. MessageChannel (or scheduler.yield) is not throttled like setTimeout in
  // background tabs.
  function yieldToPage() {
    return typeof globalThis.scheduler?.yield === "function"
      ? globalThis.scheduler.yield()
      : new Promise((resolve) => {
          const ch = new MessageChannel();
          ch.port1.onmessage = () => resolve();
          ch.port2.postMessage(0);
        });
  }
  // The texts that cells point to by number
  function readSharedTexts(raw) {
    const shared = [];
    if (raw) {
      const d = xml(raw);
      localAll(d, "si").forEach((si) => {
        let v = "";
        localAll(si, "t").forEach((t) => (v += t.textContent));
        shared.push(v);
      });
    }
    return shared;
  }
  function readPrintAreas(workbookXml) {
    const definedPrintAreas = {};
    localAll(workbookXml, "definedName").forEach((n) => {
      if (n.getAttribute("name") === "_xlnm.Print_Area") {
        const local = +(n.getAttribute("localSheetId") || -1);
        if (local >= 0) definedPrintAreas[local] = (n.textContent || "").split("!").pop().replace(/\$/g, "");
      }
    });
    return definedPrintAreas;
  }
  function readCell(c, sheet, workbook) {
    const cellRef = c.getAttribute("r");
    if (!cellRef) return;
    const pos = decodeRef(cellRef);
    if (pos.r > sheet.maxR) sheet.maxR = pos.r;
    if (pos.c > sheet.maxC) sheet.maxC = pos.c;
    let fNode = null,
      vNode = null;
    for (let n = c.firstElementChild; n; n = n.nextElementSibling) {
      const name = n.localName;
      if (name === "f") {
        if (!fNode) fNode = n;
      } else if (name === "v") {
        if (!vNode) vNode = n;
      }
    }
    const t = c.getAttribute("t") || "",
      f = fNode ? fNode.textContent : "";
    let v = vNode ? vNode.textContent : "";
    if (t === "s") v = workbook.shared[+v] ?? "";
    else if (t === "inlineStr") {
      v = "";
      localAll(c, "t").forEach((n) => (v += n.textContent));
    } else if (t === "b") v = v === "1";
    else if (v !== "" && !isNaN(Number(v))) v = Number(v);
    const styleId = +(c.getAttribute("s") || 0),
      cell = { v, f, styleId, style: workbook.styles[styleId] || {}, t: t || typeof v, display: formatValue(v, { t }) };
    sheet.cells.set(cellRef, cell);
    sheet.originalCells.set(cellRef, cloneCell(cell));
    if (fNode && fNode.getAttribute("t") === "shared") {
      const si = fNode.getAttribute("si") || "";
      if (f) sheet.sharedMasters[si] = { ref: cellRef, f };
      else sheet.sharedDependents.push({ ref: cellRef, si });
    }
  }
  // One pass per row and per cell (the formula and value are child elements of <c>): generic descendant searches for every
  // one of hundreds of thousands of cells dominated opening large workbooks
  async function readCells(rows, sheet, workbook, onProgress) {
    let sliceStart = performance.now();
    for (let ri = 0; ri < rows.length; ri++) {
      if ((ri & 255) === 0 && performance.now() - sliceStart > 40) {
        onProgress?.({ sheet: sheet.name, done: ri, total: rows.length });
        await yieldToPage();
        sliceStart = performance.now();
      }
      for (let c = rows[ri].firstElementChild; c; c = c.nextElementSibling)
        if (c.localName === "c") readCell(c, sheet, workbook);
    }
  }
  // Shared formulas: dependent cells carry only the group id; their formula is the group's first formula
  // moved by the cell's offset, so they keep a formula (cell and original alike, the package is unchanged).
  function fillSharedFormulas({ cells, originalCells, sharedMasters, sharedDependents }) {
    for (const d of sharedDependents) {
      const m = sharedMasters[d.si];
      if (!m) continue;
      const a = decodeRef(m.ref),
        b = decodeRef(d.ref),
        f = shiftSharedFormula(m.f, b.r - a.r, b.c - a.c);
      cells.get(d.ref).f = f;
      originalCells.get(d.ref).f = f;
    }
  }
  async function readSheetRelations(read, target) {
    const sheetRelsRaw = await read(relsPathFor(target)),
      sheetRelMap = {};
    if (sheetRelsRaw) {
      const rd = xml(sheetRelsRaw, relsPathFor(target));
      localAll(rd, "Relationship").forEach(
        (r) =>
          (sheetRelMap[r.getAttribute("Id") || ""] = {
            target: r.getAttribute("Target") || "",
            mode: r.getAttribute("TargetMode") || "",
            type: r.getAttribute("Type") || "",
          }),
      );
    }
    return sheetRelMap;
  }
  function readHyperlinks(doc, cells, sheetRelMap) {
    localAll(doc, "hyperlink").forEach((h) => {
      const ref = h.getAttribute("ref") || "",
        cell = cells.get(ref);
      if (!cell) return;
      const rid = h.getAttributeNS(REL, "id") || h.getAttribute("r:id") || "",
        rel = sheetRelMap[rid];
      const location = h.getAttribute("location") || "";
      if (rel?.target)
        cell.hyperlink = {
          target: rel.target,
          external: rel.mode === "External" || /^[a-z][a-z0-9+.-]*:/i.test(rel.target),
          tooltip: h.getAttribute("tooltip") || "",
        };
      else if (location)
        cell.hyperlink = { target: location, external: false, tooltip: h.getAttribute("tooltip") || "" };
    });
  }
  async function readComments(read, target, cells, sheetRelMap) {
    const commentsRel = Object.values(sheetRelMap).find((rel) => /\/comments$/.test(rel.type || ""));
    if (!commentsRel?.target) return;
    const commentsRaw = await read(normalizePath(target, commentsRel.target));
    if (!commentsRaw) return;
    const cd = xml(commentsRaw, "worksheet comments"),
      authors = localAll(cd, "author").map((a) => a.textContent || "");
    localAll(cd, "comment").forEach((n) => {
      const ref = n.getAttribute("ref") || "",
        cell = cells.get(ref);
      if (!cell) return;
      cell.comment = {
        text: localAll(n, "t")
          .map((t) => t.textContent)
          .join(""),
        author: authors[+(n.getAttribute("authorId") || 0)] || "",
      };
    });
  }
  // Joined cells, the size of columns and rows, and the used area
  function readGrid(doc, sheet) {
    const merges = [];
    localAll(doc, "mergeCell").forEach((m) => {
      const x = m.getAttribute("ref");
      if (x) merges.push(x);
    });
    const sfp = sheetPart(doc, "sheetFormatPr"),
      defaultColWidth = widthPx(sfp?.getAttribute("defaultColWidth") || 8.43),
      defaultRowHeight = heightPx(sfp?.getAttribute("defaultRowHeight") || 15),
      widths = {};
    localAll(doc, "col").forEach((c) => {
      const min = +(c.getAttribute("min") || 1),
        max = +(c.getAttribute("max") || min),
        w = +(c.getAttribute("width") || 8.43);
      for (let i = min - 1; i < max; i++) widths[i] = widthPx(w);
    });
    const heights = {};
    localAll(doc, "row").forEach((r) => {
      if (r.hasAttribute("ht")) heights[+(r.getAttribute("r") || 1) - 1] = heightPx(r.getAttribute("ht"));
    });
    const dim = sheetPart(doc, "dimension")?.getAttribute("ref");
    if (dim) {
      const dr = decodeRange(dim);
      sheet.maxR = Math.max(sheet.maxR, dr.r2);
      sheet.maxC = Math.max(sheet.maxC, dr.c2);
    }
    return { merges, widths, heights, defaultColWidth, defaultRowHeight };
  }
  function readPageLayout(doc) {
    const pm = sheetPart(doc, "pageMargins"),
      ps = sheetPart(doc, "pageSetup");
    const margins = pm
      ? Object.fromEntries(
          ["left", "right", "top", "bottom", "header", "footer"].map((k) => [k, +(pm.getAttribute(k) || 0)]),
        )
      : {};
    const pageSetup = ps
      ? {
          orientation: ps.getAttribute("orientation") || "",
          paperSize: +(ps.getAttribute("paperSize") || 0),
          scale: +(ps.getAttribute("scale") || 0),
          fitToWidth: +(ps.getAttribute("fitToWidth") || 0),
          fitToHeight: +(ps.getAttribute("fitToHeight") || 0),
        }
      : {};
    return { margins, pageSetup };
  }
  // One sheet. target: its path in the package; raw: its XML.
  async function readSheet({ zip, read, target, raw, name, state, printArea, workbook, onProgress }) {
    const doc = xml(raw),
      sheet = {
        name,
        cells: new Map(),
        originalCells: new Map(),
        maxR: 39,
        maxC: 15,
        sharedMasters: {},
        sharedDependents: [],
      },
      { cells, originalCells } = sheet;
    await readCells(localAll(doc, "row"), sheet, workbook, onProgress);
    fillSharedFormulas(sheet);
    const sheetRelMap = await readSheetRelations(read, target);
    readHyperlinks(doc, cells, sheetRelMap);
    await readComments(read, target, cells, sheetRelMap);
    const { merges, widths, heights, defaultColWidth, defaultRowHeight } = readGrid(doc, sheet),
      pane = sheetPart(doc, "pane"),
      filter = sheetPart(doc, "autoFilter"),
      { margins, pageSetup } = readPageLayout(doc),
      drawings = await parseDrawings(zip, read, target, doc),
      tables = await parseTableParts(read, target, doc);
    return {
      name,
      state,
      path: target,
      xml: raw,
      cells,
      originalCells,
      merges,
      originalMerges: [...merges],
      widths,
      originalWidths: { ...widths },
      heights,
      originalHeights: { ...heights },
      defaultColWidth,
      defaultRowHeight,
      drawings,
      tables,
      maxR: Math.min(sheet.maxR + 12, 1048575),
      maxC: Math.min(sheet.maxC + 6, 16383),
      printArea,
      margins,
      pageSetup,
      printGridlines: /^(1|true)$/.test(sheetPart(doc, "printOptions")?.getAttribute("gridLines") || ""),
      freezePane: pane
        ? {
            xSplit: +(pane.getAttribute("xSplit") || 0),
            ySplit: +(pane.getAttribute("ySplit") || 0),
            topLeftCell: pane.getAttribute("topLeftCell") || "",
            state: pane.getAttribute("state") || "",
          }
        : null,
      autoFilter: filter?.getAttribute("ref") || "",
      originalAutoFilter: filter?.getAttribute("ref") || "",
      hasConditionalFormatting: !!sheetPart(doc, "conditionalFormatting"),
      hasDataValidation: !!sheetPart(doc, "dataValidation"),
    };
  }
  async function parseWorkbook(buffer, fileName = "Workbook.xlsx", { onProgress } = {}) {
    if (!global.JSZip) throw new Error("JSZip did not load");
    if (global.InkDOS2SpreadsheetPackageValidator)
      await global.InkDOS2SpreadsheetPackageValidator.validateXlsx(buffer, fileName);
    const zip = await JSZip.loadAsync(buffer, { checkCRC32: true }),
      read = async (p) => (zip.file(p) ? zip.file(p).async("text") : "");
    const wbRaw = await read("xl/workbook.xml");
    if (!wbRaw) throw new Error("This is not a supported XLSX workbook");
    const workbookXml = xml(wbRaw),
      workbookPr = localOne(workbookXml, "workbookPr"),
      date1904 = workbookPr?.getAttribute("date1904") === "1" || workbookPr?.getAttribute("date1904") === "true",
      relsRaw = await read("xl/_rels/workbook.xml.rels");
    if (!relsRaw) throw new Error("Workbook relationships are missing");
    const relsXml = xml(relsRaw),
      relMap = {};
    relsXml.querySelectorAll("Relationship").forEach((r) => (relMap[r.getAttribute("Id")] = r.getAttribute("Target")));
    const shared = readSharedTexts(await read("xl/sharedStrings.xml")),
      styles = parseStyles(await read("xl/styles.xml")),
      definedPrintAreas = readPrintAreas(workbookXml),
      workbook = { shared, styles };
    const sheets = [];
    for (const [sheetIndex, s] of localAll(workbookXml, "sheet").entries()) {
      const name = s.getAttribute("name") || "Sheet",
        state = s.getAttribute("state") || "visible",
        rid = s.getAttributeNS(REL, "id") || s.getAttribute("r:id");
      let target = relMap[rid] || "";
      if (target.startsWith("/")) target = target.slice(1);
      else if (!target.startsWith("xl/")) target = "xl/" + target.replace(/^\.\//, "");
      const raw = await read(target);
      if (!raw) continue;
      const printArea = definedPrintAreas[sheetIndex] || "";
      sheets.push(await readSheet({ zip, read, target, raw, name, state, printArea, workbook, onProgress }));
    }
    if (!sheets.length) throw new Error("No worksheets were found");
    resolveChartData(sheets);
    let active = +(localOne(workbookXml, "workbookView")?.getAttribute("activeTab") || 0);
    active = Math.min(Math.max(0, active), sheets.length - 1);
    if (sheets[active]?.state !== "visible") {
      const visible = sheets.findIndex((s) => s.state === "visible");
      if (visible >= 0) active = visible;
    }
    return { zip, sheets, active, fileName, loaded: true, legacy: false, date1904, images: [], workbookXml: wbRaw };
  }

  NS.XlsxReader = Object.freeze({ parseWorkbook });
})(window);
