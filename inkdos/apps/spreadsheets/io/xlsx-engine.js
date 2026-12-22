// Excel workbooks (.xlsx): a new one, and saving a copy that keeps everything of the opened file that was not changed. The
// other xlsx-*.js files read and write the parts.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const { sameCell, sameObject, xml, localOne, create, serializeXml, colName, decodeRef, encodeRef, decodeRange } =
    NS.XlsxXml;
  const { prepareGeneratedStyles, ensureImportedStyleIds } = NS.XlsxStyles;
  const { parseWorkbook } = NS.XlsxReader;
  const { syncHyperlinkRelationships, patchSheetXml } = NS.XlsxSheetChanges;
  const { syncCommentParts } = NS.XlsxComments;
  const { buildNewPackage, serializeSheet } = NS.XlsxNewPackage;
  function createBlank() {
    return {
      zip: null,
      date1904: false,
      sheets: [
        {
          name: "Sheet1",
          state: "visible",
          path: "xl/worksheets/sheet1.xml",
          xml: "",
          cells: new Map(),
          originalCells: new Map(),
          merges: [],
          originalMerges: [],
          widths: {},
          originalWidths: {},
          heights: {},
          originalHeights: {},
          defaultColWidth: 68,
          defaultRowHeight: 20,
          drawings: [],
          tables: [],
          maxR: 99,
          maxC: 25,
        },
      ],
      active: 0,
      fileName: "Untitled.xlsx",
      loaded: false,
    };
  }
  function sheetHasChanges(sheet) {
    const refs = new Set([...sheet.originalCells.keys(), ...sheet.cells.keys()]);
    for (const ref of refs)
      if (!sameCell(sheet.originalCells.get(ref) || null, sheet.cells.get(ref) || null)) return true;
    return (
      !sameObject(sheet.originalWidths, sheet.widths) ||
      !sameObject(sheet.originalHeights, sheet.heights) ||
      !sameObject(sheet.originalMerges, sheet.merges) ||
      String(sheet.originalAutoFilter || "") !== String(sheet.autoFilter || "")
    );
  }
  async function saveCopy(book) {
    if (!book.loaded) throw new Error("Create or open a workbook before saving a copy");
    if (!book.zip) {
      prepareGeneratedStyles(book);
      return buildNewPackage(book);
    }
    const source = await book.zip.generateAsync({ type: "uint8array" }),
      zip = await JSZip.loadAsync(source, { checkCRC32: true });
    let changedAny = await ensureImportedStyleIds(zip, book);
    changedAny =
      (await global.InkDOS2SpreadsheetWorksheetPackage.syncSheets(zip, book, { serializeSheet })) || changedAny;
    for (const s of book.sheets) {
      if (!sheetHasChanges(s)) continue;
      const raw = await zip.file(s.path)?.async("text");
      if (!raw) continue;
      const hyperlinkRids = await syncHyperlinkRelationships(zip, s),
        legacyDrawingRid = await syncCommentParts(zip, s);
      zip.file(s.path, patchSheetXml(raw, s, hyperlinkRids, legacyDrawingRid), { createFolders: false });
      changedAny = true;
    }
    const wbRaw = changedAny ? await zip.file("xl/workbook.xml")?.async("text") : "";
    if (wbRaw) {
      const d = xml(wbRaw),
        root = d.documentElement;
      let calc = localOne(root, "calcPr");
      if (!calc) {
        calc = create(d, "calcPr");
        root.appendChild(calc);
      }
      calc.setAttribute("calcMode", "auto");
      calc.setAttribute("fullCalcOnLoad", "1");
      calc.setAttribute("forceFullCalc", "1");
      zip.file(
        "xl/workbook.xml",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + serializeXml(d).replace(/^<\?xml[^>]*>\s*/, ""),
        { createFolders: false },
      );
    }
    return zip.generateAsync({
      type: "blob",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    });
  }
  global.LocalXLSX = { parseWorkbook, createBlank, saveCopy, colName, decodeRef, encodeRef, decodeRange };
})(window);
