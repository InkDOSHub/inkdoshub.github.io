// Reads an old Excel workbook (.xls, the BIFF8 format of Excel 97 to 2003) into the same model as xlsx-engine.js: this file
// puts together what the other xls-*.js files read.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const { parseRecords, bytesView, u16 } = NS.XlsBytes;
  const { CFBReader } = NS.XlsContainer;
  const { BUILTIN_FORMATS, DEFAULT_PALETTE, parseBoundsheet, parsePalette, parseFormat, parseSst, parseFont, parseXf } =
    NS.XlsRecords;
  const { formatNumber } = NS.XlsNumberFormat;
  const { decodeFormulaTokens, formulaCached } = NS.XlsFormula;
  const { parseGlobalImages } = NS.XlsDrawings;
  const { parseSheet } = NS.XlsSheet;
  async function parseWorkbook(buffer, fileName = "Workbook.xls") {
    if (global.InkDOS2SpreadsheetPackageValidator)
      global.InkDOS2SpreadsheetPackageValidator.validateInputSize(buffer.byteLength, fileName);
    const cfb = new CFBReader(buffer),
      workbook = cfb.stream("Workbook") || cfb.stream("Book");
    if (!workbook) throw new Error("The Excel workbook stream is missing");
    const records = parseRecords(workbook),
      bounds = [],
      allSheetNames = [],
      supbooks = [],
      externRefs = [],
      formats = { ...BUILTIN_FORMATS };
    let palette = DEFAULT_PALETTE.slice(),
      date1904 = false,
      active = 0,
      sst = [];
    for (let i = 0; i < records.length; i++) {
      const r = records[i],
        d = r.data,
        v = bytesView(d);
      if (r.type === 0x0085) {
        const b = parseBoundsheet(d);
        if (b) allSheetNames.push(b.name);
        if (b && (b.type === 0 || b.type === 2)) bounds.push(b);
      } else if (r.type === 0x01ae) supbooks.push(d.length === 4 && u16(v, 2) === 0x0401);
      else if (r.type === 0x0017 && d.length >= 2 && !externRefs.length) {
        for (let j = 0, n = u16(v, 0); j < n && 2 + j * 6 + 6 <= d.length; j++)
          externRefs.push([u16(v, 2 + j * 6), u16(v, 4 + j * 6), u16(v, 6 + j * 6)]);
      } else if (r.type === 0x0092) palette = parsePalette(d);
      else if (r.type === 0x041e) {
        const f = parseFormat(d);
        if (f) formats[f.id] = f.format;
      } else if (r.type === 0x0022 && d.length >= 2) date1904 = !!u16(v, 0);
      else if (r.type === 0x003d && d.length >= 12) active = u16(v, 10);
      else if (r.type === 0x00fc) sst = parseSst(records, i);
    }
    if (!bounds.some((b) => b.type === 0)) throw new Error("No BIFF8 worksheets were found");
    const firstSheet = Math.min(...bounds.map((x) => x.offset));
    const globals = records.filter((r) => r.offset < firstSheet),
      fonts = [];
    for (const r of globals) if (r.type === 0x0031) fonts.push(parseFont(r.data, palette));
    const styles = [];
    for (const r of globals) if (r.type === 0x00e0) styles.push(parseXf(r.data, fonts, formats, palette));
    const images = parseGlobalImages(globals),
      offsetIndex = new Map(records.map((r, i) => [r.offset, i])),
      globalInfo = {
        sst,
        fonts,
        styles,
        formats,
        palette,
        date1904,
        images,
        externSheets: externRefs.map(([book, first, last]) =>
          supbooks[book] && first === last ? allSheetNames[first] : undefined,
        ),
      },
      sheets = [];
    for (const meta of bounds) {
      const start = offsetIndex.get(meta.offset);
      if (start == null) continue;
      let end = start,
        depth = 0;
      for (; end < records.length; end++) {
        if (records[end].type === 0x0809) depth++;
        else if (records[end].type === 0x000a && --depth <= 0) break;
      }
      if (meta.type === 2) {
        sheets.push(Object.assign(parseSheet([], meta, globalInfo), { chartSheet: true }));
        continue;
      }
      sheets.push(parseSheet(records.slice(start, end + 1), meta, globalInfo));
    }
    if (!sheets.length) throw new Error("The BIFF8 worksheets could not be decoded");
    active = Math.min(Math.max(0, active), sheets.length - 1);
    if (sheets[active]?.state !== "visible") {
      const v = sheets.findIndex((s) => s.state === "visible");
      if (v >= 0) active = v;
    }
    const formulaCount = sheets.reduce((n, s) => n + s.legacyFormulaCount, 0),
      decodedFormulaCount = sheets.reduce((n, s) => n + (s.decodedFormulaCount || 0), 0),
      drawingCount = sheets.reduce((n, s) => n + (s.drawings || []).length, 0);
    return {
      zip: null,
      sheets,
      active,
      fileName,
      loaded: true,
      legacy: true,
      date1904,
      legacyFormat: "BIFF8",
      legacyStyles: styles,
      images,
      workbookXml: "",
      legacyDiagnostics: { formulaCount, decodedFormulaCount, drawingCount, imageCount: images.length },
      saveWarning:
        "This Excel 97–2003 workbook is imported locally. Saving creates an XLSX copy. " +
        `${decodedFormulaCount}/${formulaCount} legacy formulas were recovered;` +
        " unsupported formula tokens keep their cached displayed result. Macros or unsupported embedded objects are not carried over.",
    };
  }
  global.LocalXLS = { parseWorkbook, formatNumber, _test: { decodeFormulaTokens, formatNumber, formulaCached } };
})(window);
