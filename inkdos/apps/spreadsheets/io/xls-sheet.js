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
  function parseSheet(records, meta, globalInfo) {
    const cells = new Map(),
      originalCells = new Map(),
      merges = [],
      widths = {},
      heights = {},
      styles = globalInfo.styles,
      sharedFormulas = sharedFormulaDefinitions(records);
    let maxR = 39,
      maxC = 15,
      defaultColWidth = 68,
      defaultRowHeight = 20,
      freezePane = null,
      pageSetup = {},
      printGridlines = false,
      margins = {},
      autoFilter = "",
      pendingStringFormula = null,
      header = "",
      footer = "",
      decodedFormulaCount = 0;
    for (let i = 0; i < records.length; i++) {
      const r = records[i],
        d = r.data,
        v = bytesView(d);
      let row, col, xf, value, cell;
      if (r.type === 0x0200 && d.length >= 12) {
        maxR = Math.max(maxR, u32(v, 4) - 1);
        maxC = Math.max(maxC, u16(v, 10) - 1);
      } else if (r.type === 0x0208 && d.length >= 8) {
        row = u16(v, 0);
        const h = u16(v, 6) & 0x7fff;
        if (h) heights[row] = pxHeight(h);
        maxR = Math.max(maxR, row);
      } else if (r.type === 0x007d && d.length >= 10) {
        const first = u16(v, 0),
          last = u16(v, 2),
          w = u16(v, 4);
        for (let c = first; c <= last; c++) widths[c] = pxWidth(w);
      } else if (r.type === 0x0055 && d.length >= 2) defaultColWidth = pxWidth(u16(v, 0) * 256);
      else if (r.type === 0x0225 && d.length >= 4) defaultRowHeight = pxHeight(u16(v, 2) & 0x7fff);
      else if (r.type === 0x00e5 && d.length >= 2) {
        const n = u16(v, 0);
        for (let j = 0; j < n && 2 + j * 8 + 8 <= d.length; j++) {
          const o = 2 + j * 8,
            r1 = u16(v, o),
            r2 = u16(v, o + 2),
            c1 = u16(v, o + 4),
            c2 = u16(v, o + 6);
          merges.push(`${encodeRef(r1, c1)}:${encodeRef(r2, c2)}`);
          maxR = Math.max(maxR, r2);
          maxC = Math.max(maxC, c2);
        }
      } else if (r.type === 0x0041 && d.length >= 10) {
        freezePane = {
          xSplit: u16(v, 0),
          ySplit: u16(v, 2),
          topLeftCell: encodeRef(u16(v, 4), u16(v, 6)),
          state: "frozen",
        };
      } else if ([0x0026, 0x0027, 0x0028, 0x0029].includes(r.type) && d.length >= 8) {
        const k = { 0x26: "left", 0x27: "right", 0x28: "top", 0x29: "bottom" }[r.type];
        margins[k] = f64(v, 0);
      } else if (r.type === 0x002b && d.length >= 2) printGridlines = !!u16(v, 0);
      else if (r.type === 0x00a1 && d.length >= 12) {
        const flags = u16(v, 10);
        pageSetup = {
          paperSize: u16(v, 0),
          scale: u16(v, 2),
          fitToWidth: u16(v, 6),
          fitToHeight: u16(v, 8),
          orientation: flags & 2 ? "portrait" : "landscape",
        };
      } else if (r.type === 0x0014) header = parseHeaderFooter(d);
      else if (r.type === 0x0015) footer = parseHeaderFooter(d);
      else if (r.type === 0x00fd && d.length >= 10) {
        row = u16(v, 0);
        col = u16(v, 2);
        xf = u16(v, 4);
        value = globalInfo.sst[u32(v, 6)] ?? "";
        cell = { v: value, f: "", styleId: xf, style: styles[xf] || {}, t: "s", display: value };
      } else if (r.type === 0x0203 && d.length >= 14) {
        row = u16(v, 0);
        col = u16(v, 2);
        xf = u16(v, 4);
        value = f64(v, 6);
        cell = {
          v: value,
          f: "",
          styleId: xf,
          style: styles[xf] || {},
          t: "n",
          display: formatNumber(value, styles[xf], globalInfo.date1904),
        };
      } else if (r.type === 0x027e && d.length >= 10) {
        row = u16(v, 0);
        col = u16(v, 2);
        xf = u16(v, 4);
        value = decodeRk(u32(v, 6));
        cell = {
          v: value,
          f: "",
          styleId: xf,
          style: styles[xf] || {},
          t: "n",
          display: formatNumber(value, styles[xf], globalInfo.date1904),
        };
      } else if (r.type === 0x00bd && d.length >= 12) {
        row = u16(v, 0);
        const first = u16(v, 2),
          last = u16(v, d.length - 2);
        for (let c = first, o = 4; c <= last && o + 6 <= d.length - 2; c++, o += 6) {
          xf = u16(v, o);
          value = decodeRk(u32(v, o + 2));
          const k = encodeRef(row, c),
            cc = {
              v: value,
              f: "",
              styleId: xf,
              style: styles[xf] || {},
              t: "n",
              display: formatNumber(value, styles[xf], globalInfo.date1904),
            };
          cells.set(k, cc);
          originalCells.set(k, { v: cc.v, f: "", styleId: xf, t: "n", display: cc.display });
          maxR = Math.max(maxR, row);
          maxC = Math.max(maxC, c);
        }
      } else if (r.type === 0x0006 && d.length >= 14) {
        row = u16(v, 0);
        col = u16(v, 2);
        xf = u16(v, 4);
        const cached = formulaCached(d),
          cellStyle = styles[xf] || {},
          formula = decodedFormula(d, row, col, sharedFormulas, globalInfo.externSheets);
        if (formula) decodedFormulaCount++;
        cell = {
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
        if (cached.string) pendingStringFormula = { row, col, xf, cell };
      } else if (r.type === 0x0207 && pendingStringFormula) {
        value = parseStringRecord(d);
        pendingStringFormula.cell.v = value;
        pendingStringFormula.cell.t = "s";
        pendingStringFormula.cell.display = value;
        const k = encodeRef(pendingStringFormula.row, pendingStringFormula.col);
        cells.set(k, pendingStringFormula.cell);
        originalCells.set(k, { v: value, f: "", styleId: pendingStringFormula.xf, t: "s", display: value });
        pendingStringFormula = null;
        continue;
      } else if (r.type === 0x0205 && d.length >= 8) {
        row = u16(v, 0);
        col = u16(v, 2);
        xf = u16(v, 4);
        value = d[6];
        cell = {
          v: d[7] ? `#ERROR ${value}` : !!value,
          f: "",
          styleId: xf,
          style: styles[xf] || {},
          t: d[7] ? "e" : "b",
          display: d[7] ? `#ERROR ${value}` : value ? "TRUE" : "FALSE",
        };
      } else if (r.type === 0x0201 && d.length >= 6) {
        row = u16(v, 0);
        col = u16(v, 2);
        xf = u16(v, 4);
        cell = { v: "", f: "", styleId: xf, style: styles[xf] || {}, t: "s", display: "" };
      } else if (r.type === 0x00be && d.length >= 8) {
        row = u16(v, 0);
        const first = u16(v, 2),
          last = u16(v, d.length - 2);
        for (let c = first, o = 4; c <= last && o + 2 <= d.length - 2; c++, o += 2) {
          xf = u16(v, o);
          const k = encodeRef(row, c),
            cc = { v: "", f: "", styleId: xf, style: styles[xf] || {}, t: "s", display: "" };
          cells.set(k, cc);
          originalCells.set(k, { v: "", f: "", styleId: xf, t: "s", display: "" });
          maxR = Math.max(maxR, row);
          maxC = Math.max(maxC, c);
        }
      }
      if (cell && row != null && col != null) {
        const k = encodeRef(row, col);
        cells.set(k, cell);
        originalCells.set(k, { v: cell.v, f: cell.f || "", styleId: xf, t: cell.t, display: cell.display });
        maxR = Math.max(maxR, row);
        maxC = Math.max(maxC, col);
      }
    }
    const drawings = parseSheetDrawings(records, globalInfo.images, widths, heights, defaultColWidth, defaultRowHeight);
    for (const d of drawings) {
      maxR = Math.max(maxR, Number(d.to?.r || 0));
      maxC = Math.max(maxC, Number(d.to?.c || 0));
    }
    const legacyFormulaCount = [...cells.values()].filter((c) => c.legacyFormula).length;
    return {
      name: meta.name,
      state: meta.state,
      path: "",
      xml: "",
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
      tables: [],
      maxR: Math.min(maxR + 8, 65535),
      maxC: Math.min(maxC + 4, 255),
      printArea: "",
      margins,
      pageSetup,
      printGridlines,
      freezePane,
      autoFilter,
      hasConditionalFormatting: false,
      hasDataValidation: false,
      header,
      footer,
      legacyFormulaCount,
      decodedFormulaCount,
    };
  }

  NS.XlsSheet = Object.freeze({ parseSheet });
})(window);
