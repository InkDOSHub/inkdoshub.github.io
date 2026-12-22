// What a copied cell becomes in its new place: formula references moved, pasted text read as number, text or formula,
// and whether the cell holds something a CSV file cannot keep.
(function (root) {
  "use strict";
  const NS = (root.InkDOS2Spreadsheets = root.InkDOS2Spreadsheets || {});
  const COPY_CELL_OR_RANGE =
    /((?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_. ]*)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?:\s*:\s*(\$?)([A-Za-z]{1,3})(\$?)(\d+))?/g;
  function clone(v) {
    return v == null ? v : JSON.parse(JSON.stringify(v));
  }
  function assignPlainTextPaste(cell, value, preserveText = false) {
    const text = String(value ?? "");
    if (preserveText) {
      cell.v = text;
      cell.f = "";
      cell.t = "s";
      cell.display = text;
      return cell;
    }
    if (text.startsWith("=")) {
      cell.f = text.slice(1);
      cell.v = "";
      cell.display = text;
      return cell;
    }
    const n = Number(text.replace(",", "."));
    if (text.trim() !== "" && Number.isFinite(n)) {
      cell.v = n;
      cell.f = "";
      cell.t = "n";
      cell.display = String(n);
    } else {
      cell.v = text;
      cell.f = "";
      cell.t = "s";
      cell.display = text;
    }
    return cell;
  }
  function colIndex(name) {
    let c = 0;
    for (const ch of String(name).toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64;
    return c - 1;
  }
  function colName(index) {
    let n = index + 1,
      out = "";
    while (n > 0) {
      const r = (n - 1) % 26;
      out = String.fromCharCode(65 + r) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }
  function shiftCell(colAbs, col, rowAbs, row, dr, dc) {
    let c = colIndex(col),
      r = Number(row) - 1;
    if (!colAbs) c += dc;
    if (!rowAbs) r += dr;
    if (c < 0 || r < 0) return "#REF!";
    return `${colAbs || ""}${colName(c)}${rowAbs || ""}${r + 1}`;
  }
  function shiftFormulaChunk(chunk, dr, dc) {
    return chunk.replace(
      COPY_CELL_OR_RANGE,
      (full, prefix, cAbs1, col1, rAbs1, row1, cAbs2, col2, rAbs2, row2, offset, text) => {
        const prev = offset > 0 ? text[offset - 1] : "",
          next = text[offset + full.length] || "";
        if (/[A-Za-z0-9_.\[\]]/.test(prev) || /[A-Za-z0-9_]/.test(next)) return full;
        if (!prefix && !col2 && next === "(") return full;
        const first = shiftCell(cAbs1, col1, rAbs1, row1, dr, dc);
        if (!col2) return `${prefix || ""}${first}`;
        const second = shiftCell(cAbs2, col2, rAbs2, row2, dr, dc);
        if (first === "#REF!" || second === "#REF!") return "#REF!";
        return `${prefix || ""}${first}:${second}`;
      },
    );
  }
  function shiftFormula(formula, dr, dc) {
    const text = String(formula || "");
    let out = "",
      start = 0,
      quoted = false;
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== '"') continue;
      if (!quoted) {
        out += shiftFormulaChunk(text.slice(start, i), dr, dc);
        start = i;
        quoted = true;
      } else {
        out += text.slice(start, i + 1);
        start = i + 1;
        quoted = false;
      }
    }
    out += quoted ? text.slice(start) : shiftFormulaChunk(text.slice(start), dr, dc);
    return out;
  }
  function styleHasValue(value) {
    if (value == null || value === "" || value === false) return false;
    if (Array.isArray(value)) return value.some(styleHasValue);
    if (typeof value === "object") return Object.values(value).some(styleHasValue);
    return true;
  }
  function cellNeedsXlsx(cell) {
    return !!(cell && (cell.f || cell._styleDirty || Number(cell.styleId) > 0 || styleHasValue(cell.style)));
  }
  function payloadNeedsXlsx(payload) {
    return !!(Array.isArray(payload?.cells) && payload.cells.some((entry) => cellNeedsXlsx(entry?.cell)));
  }
  NS.assignPlainTextPaste = assignPlainTextPaste;
  NS.CellCopies = Object.freeze({ clone, assignPlainTextPaste, shiftFormula, cellNeedsXlsx, payloadNeedsXlsx });
})(globalThis);
