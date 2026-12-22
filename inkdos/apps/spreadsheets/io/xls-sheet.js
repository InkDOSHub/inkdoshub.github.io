// Reads the records of one sheet of an old Excel file: cells, sizes, merged cells, links, print settings, drawings.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const { unicodeString, bytesView, u32, u16, pxHeight, pxWidth, encodeRef, f64 } = NS.XlsBytes;
  const { formatNumber } = NS.XlsNumberFormat;
  const { sharedFormulaDefinitions, formulaCached, decodedFormula, parseStringRecord } = NS.XlsFormula;
  const { parseSheetDrawings } = NS.XlsDrawings;

  function decodeRk(raw) {
    let n;
    if (raw & 2) n = raw >> 2;
    else {
      const b = new ArrayBuffer(8),
        v = new DataView(b);
      v.setUint32(0, 0, true);
      v.setUint32(4, raw & 0xfffffffc, true);
      n = v.getFloat64(0, true);
    }
    return raw & 1 ? n / 100 : n;
  }
  function parseHeaderFooter(data) {
    return data.length ? unicodeString(data, 0, 2).text : "";
  }
  // The sheet while its records are read. globalInfo: styles, texts and pictures of the whole workbook.
  function emptySheet(records, globalInfo) {
    return {
      globalInfo,
      styles: globalInfo.styles,
      sharedFormulas: sharedFormulaDefinitions(records),
      cells: new Map(),
      originalCells: new Map(),
      merges: [],
      widths: {},
      heights: {},
      maxR: 39,
      maxC: 15,
      defaultColWidth: 68,
      defaultRowHeight: 20,
      freezePane: null,
      pageSetup: {},
      printGridlines: false,
      margins: {},
      autoFilter: "",
      pendingStringFormula: null,
      header: "",
      footer: "",
      decodedFormulaCount: 0,
    };
  }
  function reach(sheet, row, col) {
    sheet.maxR = Math.max(sheet.maxR, row);
    sheet.maxC = Math.max(sheet.maxC, col);
  }
  function putCell(sheet, row, col, cell) {
    const k = encodeRef(row, col);
    sheet.cells.set(k, cell);
    sheet.originalCells.set(k, { v: cell.v, f: cell.f, styleId: cell.styleId, t: cell.t, display: cell.display });
    reach(sheet, row, col);
  }
  const plainCell = (sheet, xf, v, t, display) => ({
    v,
    f: "",
    styleId: xf,
    style: sheet.styles[xf] || {},
    t,
    display,
  });
  const numberCell = (sheet, xf, value) =>
    plainCell(sheet, xf, value, "n", formatNumber(value, sheet.styles[xf], sheet.globalInfo.date1904));

  function readMerges(sheet, d, v) {
    const n = u16(v, 0);
    for (let j = 0; j < n && 2 + j * 8 + 8 <= d.length; j++) {
      const o = 2 + j * 8,
        r1 = u16(v, o),
        r2 = u16(v, o + 2),
        c1 = u16(v, o + 4),
        c2 = u16(v, o + 6);
      sheet.merges.push(`${encodeRef(r1, c1)}:${encodeRef(r2, c2)}`);
      reach(sheet, r2, c2);
    }
  }
  function readPageSetup(sheet, d, v) {
    const flags = u16(v, 10);
    sheet.pageSetup = {
      paperSize: u16(v, 0),
      scale: u16(v, 2),
      fitToWidth: u16(v, 6),
      fitToHeight: u16(v, 8),
      orientation: flags & 2 ? "portrait" : "landscape",
    };
  }
  // Several numbers side by side in a row
  function readNumbers(sheet, d, v) {
    const row = u16(v, 0),
      first = u16(v, 2),
      last = u16(v, d.length - 2);
    for (let c = first, o = 4; c <= last && o + 6 <= d.length - 2; c++, o += 6)
      putCell(sheet, row, c, numberCell(sheet, u16(v, o), decodeRk(u32(v, o + 2))));
  }
  // Several empty cells with a style side by side in a row
  function readBlanks(sheet, d, v) {
    const row = u16(v, 0),
      first = u16(v, 2),
      last = u16(v, d.length - 2);
    for (let c = first, o = 4; c <= last && o + 2 <= d.length - 2; c++, o += 2)
      putCell(sheet, row, c, plainCell(sheet, u16(v, o), "", "s", ""));
  }
  function readBooleanOrError(sheet, d, v) {
    const xf = u16(v, 4),
      value = d[6],
      cell = d[7]
        ? plainCell(sheet, xf, `#ERROR ${value}`, "e", `#ERROR ${value}`)
        : plainCell(sheet, xf, !!value, "b", value ? "TRUE" : "FALSE");
    putCell(sheet, u16(v, 0), u16(v, 2), cell);
  }
  function readFormula(sheet, d, v) {
    const { globalInfo } = sheet,
      row = u16(v, 0),
      col = u16(v, 2),
      xf = u16(v, 4),
      cached = formulaCached(d),
      cellStyle = sheet.styles[xf] || {},
      formula = decodedFormula(d, row, col, sheet.sharedFormulas, globalInfo.externSheets);
    if (formula) sheet.decodedFormulaCount++;
    const cell = {
      v: cached.value,
      f: formula,
      styleId: xf,
      style: cellStyle,
      t: cached.type,
      display:
        cached.type === "n"
          ? formatNumber(cached.value, cellStyle, globalInfo.date1904)
          : cached.type === "b"
            ? cached.value
              ? "TRUE"
              : "FALSE"
            : String(cached.value ?? ""),
      legacyFormula: true,
      legacyFormulaDecoded: !!formula,
    };
    if (cached.string) sheet.pendingStringFormula = { row, col, xf, cell };
    putCell(sheet, row, col, cell);
  }
  // The text result of the formula before it
  function readFormulaText(sheet, d) {
    const pending = sheet.pendingStringFormula;
    if (!pending) return;
    const value = parseStringRecord(d);
    pending.cell.v = value;
    pending.cell.t = "s";
    pending.cell.display = value;
    const k = encodeRef(pending.row, pending.col);
    sheet.cells.set(k, pending.cell);
    sheet.originalCells.set(k, { v: value, f: "", styleId: pending.xf, t: "s", display: value });
    sheet.pendingStringFormula = null;
  }
  const readMargin = (side) => (sheet, d, v) => {
    sheet.margins[side] = f64(v, 0);
  };
  // For each type of record: how many bytes it needs, and what it does. d: the data; v: a DataView of it.
  const RECORDS = {
    0x0006: [14, readFormula],
    0x0014: [
      0,
      (sheet, d) => {
        sheet.header = parseHeaderFooter(d);
      },
    ],
    0x0015: [
      0,
      (sheet, d) => {
        sheet.footer = parseHeaderFooter(d);
      },
    ],
    0x0026: [8, readMargin("left")],
    0x0027: [8, readMargin("right")],
    0x0028: [8, readMargin("top")],
    0x0029: [8, readMargin("bottom")],
    0x002b: [
      2,
      (sheet, d, v) => {
        sheet.printGridlines = !!u16(v, 0);
      },
    ],
    // frozen rows and columns
    0x0041: [
      10,
      (sheet, d, v) => {
        const topLeftCell = encodeRef(u16(v, 4), u16(v, 6));
        sheet.freezePane = { xSplit: u16(v, 0), ySplit: u16(v, 2), topLeftCell, state: "frozen" };
      },
    ],
    0x0055: [
      2,
      (sheet, d, v) => {
        sheet.defaultColWidth = pxWidth(u16(v, 0) * 256);
      },
    ],
    // widths of columns
    0x007d: [
      10,
      (sheet, d, v) => {
        const first = u16(v, 0),
          last = u16(v, 2),
          w = u16(v, 4);
        for (let c = first; c <= last; c++) sheet.widths[c] = pxWidth(w);
      },
    ],
    0x00a1: [12, readPageSetup],
    0x00bd: [12, readNumbers],
    0x00be: [8, readBlanks],
    0x00e5: [2, readMerges],
    // a text from the list of the workbook
    0x00fd: [
      10,
      (sheet, d, v) => {
        const value = sheet.globalInfo.sst[u32(v, 6)] ?? "";
        putCell(sheet, u16(v, 0), u16(v, 2), plainCell(sheet, u16(v, 4), value, "s", value));
      },
    ],
    // size of the used area
    0x0200: [12, (sheet, d, v) => reach(sheet, u32(v, 4) - 1, u16(v, 10) - 1)],
    0x0201: [6, (sheet, d, v) => putCell(sheet, u16(v, 0), u16(v, 2), plainCell(sheet, u16(v, 4), "", "s", ""))],
    0x0203: [14, (sheet, d, v) => putCell(sheet, u16(v, 0), u16(v, 2), numberCell(sheet, u16(v, 4), f64(v, 6)))],
    0x0205: [8, readBooleanOrError],
    0x0207: [0, readFormulaText],
    // height of a row
    0x0208: [
      8,
      (sheet, d, v) => {
        const row = u16(v, 0),
          h = u16(v, 6) & 0x7fff;
        if (h) sheet.heights[row] = pxHeight(h);
        reach(sheet, row, 0);
      },
    ],
    0x0225: [
      4,
      (sheet, d, v) => {
        sheet.defaultRowHeight = pxHeight(u16(v, 2) & 0x7fff);
      },
    ],
    // a number in the short form
    0x027e: [
      10,
      (sheet, d, v) => putCell(sheet, u16(v, 0), u16(v, 2), numberCell(sheet, u16(v, 4), decodeRk(u32(v, 6)))),
    ],
  };
  function parseSheet(records, meta, globalInfo) {
    const sheet = emptySheet(records, globalInfo);
    for (const { type, data } of records) {
      const v = bytesView(data),
        [needed, read] = RECORDS[type] || [];
      if (read && data.length >= needed) read(sheet, data, v);
    }
    const { cells, merges, widths, heights, defaultColWidth, defaultRowHeight } = sheet,
      drawings = parseSheetDrawings(records, globalInfo.images, widths, heights, defaultColWidth, defaultRowHeight);
    for (const d of drawings) reach(sheet, Number(d.to?.r || 0), Number(d.to?.c || 0));
    const legacyFormulaCount = [...cells.values()].filter((c) => c.legacyFormula).length;
    return {
      name: meta.name,
      state: meta.state,
      path: "",
      xml: "",
      cells,
      originalCells: sheet.originalCells,
      merges,
      originalMerges: [...merges],
      widths,
      originalWidths: { ...widths },
      heights,
      originalHeights: { ...heights },
      defaultColWidth,
      defaultRowHeight,
      drawings,
      tables: [],
      maxR: Math.min(sheet.maxR + 8, 65535),
      maxC: Math.min(sheet.maxC + 4, 255),
      printArea: "",
      margins: sheet.margins,
      pageSetup: sheet.pageSetup,
      printGridlines: sheet.printGridlines,
      freezePane: sheet.freezePane,
      autoFilter: sheet.autoFilter,
      hasConditionalFormatting: false,
      hasDataValidation: false,
      header: sheet.header,
      footer: sheet.footer,
      legacyFormulaCount,
      decodedFormulaCount: sheet.decodedFormulaCount,
    };
  }

  NS.XlsSheet = Object.freeze({ parseSheet });
})(window);
