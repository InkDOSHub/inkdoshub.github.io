// Turns the formulas of an old Excel file, stored as a list of tokens, back into text.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const { bytesView, f64, unicodeString, colName, u16, utf16, cp1252 } = NS.XlsBytes;
  const { FORMULA_FUNCTIONS } = NS.XlsFunctions;

  const ERROR_VALUES = { 0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?", 36: "#NUM!", 42: "#N/A" };
  function formulaCached(data) {
    if (data.length < 14) return { value: "", type: "s", special: true };
    const r = data.subarray(6, 14),
      v = bytesView(r);
    if (r[6] === 0xff && r[7] === 0xff) {
      const type = r[0];
      if (type === 1) return { value: !!r[2], type: "b", special: true };
      if (type === 2)
        return {
          value: ERROR_VALUES[r[2]] || "#ERROR!",
          type: "e",
          special: true,
        };
      if (type === 3) return { value: "", type: "s", special: true };
      return { value: "", type: "s", special: true, string: true };
    }
    return { value: f64(v, 0), type: "n", special: false };
  }
  function parseStringRecord(data) {
    return unicodeString(data, 0, 2).text;
  }
  function formulaRef(rowRaw, colRaw, baseRow, baseCol, relative) {
    const rowRel = !!(colRaw & 0x8000),
      colRel = !!(colRaw & 0x4000);
    let row, col;
    if (relative) {
      row = rowRel ? baseRow + (rowRaw & 0x8000 ? rowRaw - 0x10000 : rowRaw) : rowRaw;
      const low = colRaw & 0xff;
      col = colRel ? baseCol + (low & 0x80 ? low - 0x100 : low) : low;
    } else {
      row = rowRaw;
      col = colRaw & 0xff;
    }
    row = Math.max(0, Math.min(65535, row));
    col = Math.max(0, Math.min(255, col));
    const colText = colName(col),
      rowText = String(row + 1);
    return `${colRel ? "" : "$"}${colText}${rowRel ? "" : "$"}${rowText}`;
  }
  function formulaArea(bytes, offset, baseRow, baseCol, relative) {
    const v = bytesView(bytes),
      r1 = u16(v, offset),
      r2 = u16(v, offset + 2),
      c1 = u16(v, offset + 4),
      c2 = u16(v, offset + 6);
    return `${formulaRef(r1, c1, baseRow, baseCol, relative)}:${formulaRef(r2, c2, baseRow, baseCol, relative)}`;
  }
  // A formula is a list of tokens for a stack: a value or a reference is put on it, an operator takes its values from it. Each
  // function below reads one kind of token; "formula" holds the tokens, the place reached and the stack.
  function push(formula, text) {
    if (text == null) formula.ok = false;
    else formula.stack.push(String(text));
  }
  // The last text of the stack; without one the formula cannot be read.
  function pop(formula) {
    if (!formula.stack.length) formula.ok = false;
    return formula.stack.pop();
  }
  function enough(formula, count) {
    if (formula.p + count > formula.tokens.length) formula.ok = false;
    return formula.ok;
  }
  const binary = (sign) => (formula) => {
    const b = pop(formula),
      a = pop(formula);
    if (formula.ok) push(formula, `(${a}${sign}${b})`);
  };
  const around = (before, after) => (formula) => {
    const a = pop(formula);
    if (formula.ok) push(formula, before + a + after);
  };
  const skip = (count) => (formula) => {
    if (enough(formula, count)) formula.p += count;
  };
  const cellToken = (relative) => (formula) => {
    if (!enough(formula, 4)) return;
    const { tokens, p, baseRow, baseCol } = formula,
      v = bytesView(tokens),
      row = u16(v, p),
      col = u16(v, p + 2);
    push(formula, formulaRef(row, col, baseRow, baseCol, relative));
    formula.p += 4;
  };
  const areaToken = (relative) => (formula) => {
    if (!enough(formula, 8)) return;
    push(formula, formulaArea(formula.tokens, formula.p, formula.baseRow, formula.baseCol, relative));
    formula.p += 8;
  };
  // A cell or an area of another sheet
  const sheetToken = (area) => (formula) => {
    if (!enough(formula, area ? 10 : 6)) return;
    const { tokens, p, baseRow, baseCol, sheetNames, shared } = formula,
      v = bytesView(tokens),
      name = sheetNames[u16(v, p)];
    if (name == null) {
      formula.ok = false;
      return;
    }
    const prefix = `'${String(name).replace(/'/g, "''")}'!`;
    push(
      formula,
      prefix +
        (area
          ? formulaArea(tokens, p + 2, baseRow, baseCol, shared)
          : formulaRef(u16(v, p + 2), u16(v, p + 4), baseRow, baseCol, shared)),
    );
    formula.p += area ? 10 : 6;
  };
  const lostReference = (count) => (formula) => {
    if (!enough(formula, count)) return;
    formula.p += count;
    push(formula, "#REF!");
  };
  function integerToken(formula) {
    if (!enough(formula, 2)) return;
    push(formula, u16(bytesView(formula.tokens), formula.p));
    formula.p += 2;
  }
  function numberToken(formula) {
    if (!enough(formula, 8)) return;
    push(formula, String(f64(bytesView(formula.tokens), formula.p)));
    formula.p += 8;
  }
  function booleanToken(formula) {
    if (enough(formula, 1)) push(formula, formula.tokens[formula.p++] ? "TRUE" : "FALSE");
  }
  function errorToken(formula) {
    if (enough(formula, 1)) push(formula, ERROR_VALUES[formula.tokens[formula.p++]] || "#ERROR!");
  }
  function textToken(formula) {
    if (!enough(formula, 2)) return;
    const { tokens } = formula,
      cch = tokens[formula.p++],
      flags = tokens[formula.p++],
      wide = !!(flags & 1),
      count = cch * (wide ? 2 : 1);
    if (!enough(formula, count)) return;
    const raw = tokens.subarray(formula.p, formula.p + count),
      value = wide ? utf16(raw) : cp1252(raw);
    formula.p += count;
    push(formula, `"${String(value).replace(/"/g, '""')}"`);
  }
  // Notes for Excel: spaces, jumps, and the short form of SUM
  function attributeToken(formula) {
    if (!enough(formula, 3)) return;
    const { tokens, p } = formula,
      flags = tokens[p],
      data = u16(bytesView(tokens), p + 1);
    formula.p += 3;
    if (flags & 0x04) formula.p += (data + 1) * 2;
    if (flags & 0x10) around("SUM(", ")")(formula);
  }
  function functionCall(formula, id, argc) {
    const meta = FORMULA_FUNCTIONS[id];
    if (!meta) {
      formula.ok = false;
      return;
    }
    const args = [];
    for (let i = 0; i < (argc ?? meta[1]); i++) args.unshift(pop(formula));
    if (formula.ok) push(formula, `${meta[0]}(${args.join(",")})`);
  }
  // A function that always takes the same number of values
  function functionToken(formula) {
    if (!enough(formula, 2)) return;
    const id = u16(bytesView(formula.tokens), formula.p) & 0x7fff;
    formula.p += 2;
    functionCall(formula, id);
  }
  function functionTokenWithCount(formula) {
    if (!enough(formula, 3)) return;
    const argc = formula.tokens[formula.p++],
      id = u16(bytesView(formula.tokens), formula.p) & 0x7fff;
    formula.p += 2;
    functionCall(formula, id, argc);
  }
  // Tokens for a value exist three times (reference, value, array); the code is 0x20 higher each time.
  const three = (code, read) => ({ [code]: read, [code + 0x20]: read, [code + 0x40]: read });
  const TOKENS = {
    0x03: binary("+"),
    0x04: binary("-"),
    0x05: binary("*"),
    0x06: binary("/"),
    0x07: binary("^"),
    0x08: binary("&"),
    0x09: binary("<"),
    0x0a: binary("<="),
    0x0b: binary("="),
    0x0c: binary(">="),
    0x0d: binary(">"),
    0x0e: binary("<>"),
    0x0f: binary(" "),
    0x10: binary(","),
    0x11: binary(":"),
    0x12: around("+(", ")"),
    0x13: around("-(", ")"),
    0x14: around("(", ")%"),
    0x15: around("(", ")"),
    // a value that was left out
    0x16: (formula) => push(formula, ""),
    0x17: textToken,
    0x19: attributeToken,
    0x1c: errorToken,
    0x1d: booleanToken,
    0x1e: integerToken,
    0x1f: numberToken,
    ...three(0x21, functionToken),
    ...three(0x22, functionTokenWithCount),
    ...three(0x24, cellToken(false)),
    ...three(0x25, areaToken(false)),
    ...three(0x26, skip(6)),
    ...three(0x27, skip(6)),
    ...three(0x28, skip(6)),
    ...three(0x29, skip(2)),
    ...three(0x2a, lostReference(4)),
    ...three(0x2b, lostReference(8)),
    ...three(0x2c, cellToken(true)),
    ...three(0x2d, areaToken(true)),
    ...three(0x3a, sheetToken(false)),
    ...three(0x3b, sheetToken(true)),
    ...three(0x3c, lostReference(6)),
    ...three(0x3d, lostReference(10)),
  };
  // The text of a formula, or "" when it has something this reader does not know.
  function decodeFormulaTokens(tokens, baseRow, baseCol, sheetNames = [], shared = false) {
    const formula = { tokens, baseRow, baseCol, sheetNames, shared, p: 0, stack: [], ok: true };
    while (formula.ok && formula.p < tokens.length) {
      const read = TOKENS[tokens[formula.p++]];
      if (read) read(formula);
      else formula.ok = false;
    }
    return formula.ok && formula.stack.length === 1 ? formula.stack[0] : "";
  }
  function sharedFormulaDefinitions(records) {
    const out = [];
    for (const r of records) {
      const array = r.type === 0x0221,
        head = array ? 14 : 10;
      if ((r.type !== 0x04bc && !array) || r.data.length < head) continue;
      const v = bytesView(r.data),
        r1 = u16(v, 0),
        r2 = u16(v, 2),
        c1 = r.data[4],
        c2 = r.data[5],
        cce = u16(v, head - 2);
      if (head + cce > r.data.length) continue;
      out.push({ r1, r2, c1, c2, tokens: r.data.subarray(head, head + cce), array });
    }
    return out;
  }
  function decodedFormula(data, row, col, shared, sheetNames = []) {
    if (data.length < 22) return "";
    const cce = u16(bytesView(data), 20),
      tokens = data.subarray(22, Math.min(data.length, 22 + cce));
    if (tokens.length === 5 && tokens[0] === 0x01) {
      const def = shared.find((x) => row >= x.r1 && row <= x.r2 && col >= x.c1 && col <= x.c2);
      return def ? decodeFormulaTokens(def.tokens, row, col, sheetNames, !def.array) : "";
    }
    return decodeFormulaTokens(tokens, row, col, sheetNames);
  }

  NS.XlsFormula = Object.freeze({
    sharedFormulaDefinitions,
    formulaCached,
    decodedFormula,
    parseStringRecord,
    decodeFormulaTokens,
  });
})(window);
