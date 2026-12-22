// Turns the formulas of an old Excel file, stored as a list of tokens, back into text.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const { bytesView, f64, unicodeString, colName, u16, utf16, cp1252 } = NS.XlsBytes;
  const { FORMULA_FUNCTIONS } = NS.XlsFunctions;

  function formulaCached(data) {
    if (data.length < 14) return { value: "", type: "s", special: true };
    const r = data.subarray(6, 14),
      v = bytesView(r);
    if (r[6] === 0xff && r[7] === 0xff) {
      const type = r[0];
      if (type === 1) return { value: !!r[2], type: "b", special: true };
      if (type === 2)
        return {
          value:
            { 0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?", 36: "#NUM!", 42: "#N/A" }[r[2]] ||
            "#ERROR!",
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
  function decodeFormulaTokens(tokens, baseRow, baseCol, sheetNames = [], shared = false) {
    const stack = [];
    let p = 0,
      ok = true;
    const pop = () => (stack.length ? stack.pop() : null),
      push = (v) => {
        if (v == null) ok = false;
        else stack.push(String(v));
      },
      binary = (op) => {
        const b = pop(),
          a = pop();
        if (a == null || b == null) {
          ok = false;
          return;
        }
        push(`(${a}${op}${b})`);
      };
    while (ok && p < tokens.length) {
      const op = tokens[p++];
      if ([0x24, 0x44, 0x64, 0x2c, 0x4c, 0x6c].includes(op)) {
        if (p + 4 > tokens.length) {
          ok = false;
          break;
        }
        const v = bytesView(tokens),
          row = u16(v, p),
          col = u16(v, p + 2);
        push(formulaRef(row, col, baseRow, baseCol, [0x2c, 0x4c, 0x6c].includes(op)));
        p += 4;
        continue;
      }
      if ([0x25, 0x45, 0x65, 0x2d, 0x4d, 0x6d].includes(op)) {
        if (p + 8 > tokens.length) {
          ok = false;
          break;
        }
        push(formulaArea(tokens, p, baseRow, baseCol, [0x2d, 0x4d, 0x6d].includes(op)));
        p += 8;
        continue;
      }
      if ([0x3a, 0x5a, 0x7a, 0x3b, 0x5b, 0x7b].includes(op)) {
        const area = (op & 0x1f) === 0x1b;
        if (p + (area ? 10 : 6) > tokens.length) {
          ok = false;
          break;
        }
        const v = bytesView(tokens),
          name = sheetNames[u16(v, p)];
        if (name == null) {
          ok = false;
          break;
        }
        const prefix = `'${String(name).replace(/'/g, "''")}'!`;
        push(
          prefix +
            (area
              ? formulaArea(tokens, p + 2, baseRow, baseCol, shared)
              : formulaRef(u16(v, p + 2), u16(v, p + 4), baseRow, baseCol, shared)),
        );
        p += area ? 10 : 6;
        continue;
      }
      if (op === 0x1e) {
        if (p + 2 > tokens.length) {
          ok = false;
          break;
        }
        push(u16(bytesView(tokens), p));
        p += 2;
        continue;
      }
      if (op === 0x1f) {
        if (p + 8 > tokens.length) {
          ok = false;
          break;
        }
        push(String(f64(bytesView(tokens), p)));
        p += 8;
        continue;
      }
      if (op === 0x1d) {
        if (p >= tokens.length) {
          ok = false;
          break;
        }
        push(tokens[p++] ? "TRUE" : "FALSE");
        continue;
      }
      if (op === 0x1c) {
        if (p >= tokens.length) {
          ok = false;
          break;
        }
        const errors = { 0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?", 36: "#NUM!", 42: "#N/A" };
        push(errors[tokens[p++]] || "#ERROR!");
        continue;
      }
      if (op === 0x17) {
        if (p + 2 > tokens.length) {
          ok = false;
          break;
        }
        const cch = tokens[p++],
          flags = tokens[p++],
          wide = !!(flags & 1),
          count = cch * (wide ? 2 : 1);
        if (p + count > tokens.length) {
          ok = false;
          break;
        }
        const raw = tokens.subarray(p, p + count),
          value = wide ? utf16(raw) : cp1252(raw);
        p += count;
        push(`"${String(value).replace(/"/g, '""')}"`);
        continue;
      }
      if (op >= 0x03 && op <= 0x0e) {
        binary(
          {
            0x03: "+",
            0x04: "-",
            0x05: "*",
            0x06: "/",
            0x07: "^",
            0x08: "&",
            0x09: "<",
            0x0a: "<=",
            0x0b: "=",
            0x0c: ">=",
            0x0d: ">",
            0x0e: "<>",
          }[op],
        );
        continue;
      }
      if (op === 0x12 || op === 0x13) {
        const a = pop();
        if (a == null) {
          ok = false;
          break;
        }
        push(`${op === 0x13 ? "-" : "+"}(${a})`);
        continue;
      }
      if (op === 0x14) {
        const a = pop();
        if (a == null) {
          ok = false;
          break;
        }
        push(`(${a})%`);
        continue;
      }
      if (op === 0x15) {
        const a = pop();
        if (a == null) {
          ok = false;
          break;
        }
        push(`(${a})`);
        continue;
      }
      if (op === 0x19) {
        if (p + 3 > tokens.length) {
          ok = false;
          break;
        }
        const flags = tokens[p],
          data = u16(bytesView(tokens), p + 1);
        p += 3;
        if (flags & 0x04) p += (data + 1) * 2;
        if (flags & 0x10) {
          const a = pop();
          if (a == null) {
            ok = false;
            break;
          }
          push(`SUM(${a})`);
        }
        continue;
      }
      if (op === 0x16) {
        stack.push("");
        continue;
      }
      if ([0x2a, 0x4a, 0x6a, 0x2b, 0x4b, 0x6b, 0x3c, 0x5c, 0x7c, 0x3d, 0x5d, 0x7d].includes(op)) {
        const n = { 0x0a: 4, 0x0b: 8, 0x1c: 6, 0x1d: 10 }[op & 0x1f];
        if (p + n > tokens.length) {
          ok = false;
          break;
        }
        p += n;
        push("#REF!");
        continue;
      }
      if ([0x26, 0x46, 0x66, 0x27, 0x47, 0x67, 0x28, 0x48, 0x68].includes(op)) {
        if (p + 6 > tokens.length) {
          ok = false;
          break;
        }
        p += 6;
        continue;
      }
      if ([0x29, 0x49, 0x69].includes(op)) {
        if (p + 2 > tokens.length) {
          ok = false;
          break;
        }
        p += 2;
        continue;
      }
      if (op === 0x10 || op === 0x11 || op === 0x0f) {
        binary({ 0x10: ",", 0x11: ":", 0x0f: " " }[op]);
        continue;
      }
      if ([0x21, 0x41, 0x61].includes(op)) {
        if (p + 2 > tokens.length) {
          ok = false;
          break;
        }
        const id = u16(bytesView(tokens), p) & 0x7fff;
        p += 2;
        const meta = FORMULA_FUNCTIONS[id];
        if (!meta) {
          ok = false;
          break;
        }
        const args = [];
        for (let i = 0; i < meta[1]; i++) args.unshift(pop());
        if (args.some((x) => x == null)) {
          ok = false;
          break;
        }
        push(`${meta[0]}(${args.join(",")})`);
        continue;
      }
      if ([0x22, 0x42, 0x62].includes(op)) {
        if (p + 3 > tokens.length) {
          ok = false;
          break;
        }
        const argc = tokens[p++],
          id = u16(bytesView(tokens), p) & 0x7fff;
        p += 2;
        const meta = FORMULA_FUNCTIONS[id];
        if (!meta) {
          ok = false;
          break;
        }
        const args = [];
        for (let i = 0; i < argc; i++) args.unshift(pop());
        if (args.some((x) => x == null)) {
          ok = false;
          break;
        }
        push(`${meta[0]}(${args.join(",")})`);
        continue;
      }
      ok = false;
    }
    return ok && stack.length === 1 ? stack[0] : "";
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
