// The records an old Excel workbook keeps once for all its sheets: shared texts, fonts, colors, number formats, cell
// styles and the list of sheets.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const { u16, bytesView, u32, utf16, cp1252, cleanText, unicodeString } = NS.XlsBytes;

  const DEFAULT_PALETTE = [
    "#000000",
    "#FFFFFF",
    "#FF0000",
    "#00FF00",
    "#0000FF",
    "#FFFF00",
    "#FF00FF",
    "#00FFFF",
    "#800000",
    "#008000",
    "#000080",
    "#808000",
    "#800080",
    "#008080",
    "#C0C0C0",
    "#808080",
    "#9999FF",
    "#993366",
    "#FFFFCC",
    "#CCFFFF",
    "#660066",
    "#FF8080",
    "#0066CC",
    "#CCCCFF",
    "#000080",
    "#FF00FF",
    "#FFFF00",
    "#00FFFF",
    "#800080",
    "#800000",
    "#008080",
    "#0000FF",
    "#00CCFF",
    "#CCFFFF",
    "#CCFFCC",
    "#FFFF99",
    "#99CCFF",
    "#FF99CC",
    "#CC99FF",
    "#FFCC99",
    "#3366FF",
    "#33CCCC",
    "#99CC00",
    "#FFCC00",
    "#FF9900",
    "#FF6600",
    "#666699",
    "#969696",
    "#003366",
    "#339966",
    "#003300",
    "#333300",
    "#993300",
    "#993366",
    "#333399",
    "#333333",
  ];
  const BUILTIN_FORMATS = {
    0: "General",
    1: "0",
    2: "0.00",
    3: "#,##0",
    4: "#,##0.00",
    9: "0%",
    10: "0.00%",
    11: "0.00E+00",
    12: "# ?/?",
    13: "# ??/??",
    14: "m/d/yy",
    15: "d-mmm-yy",
    16: "d-mmm",
    17: "mmm-yy",
    18: "h:mm AM/PM",
    19: "h:mm:ss AM/PM",
    20: "h:mm",
    21: "h:mm:ss",
    22: "m/d/yy h:mm",
    37: "#,##0 ;(#,##0)",
    38: "#,##0 ;[Red](#,##0)",
    39: "#,##0.00;(#,##0.00)",
    40: "#,##0.00;[Red](#,##0.00)",
    45: "mm:ss",
    46: "[h]:mm:ss",
    47: "mmss.0",
    49: "@",
    // East Asian built-ins (locale-dependent in Excel): dates shown as the short date, times as h:mm[:ss].
    27: "m/d/yy",
    28: "m/d/yy",
    29: "m/d/yy",
    30: "m/d/yy",
    31: "m/d/yy",
    32: "h:mm",
    33: "h:mm:ss",
    34: "m/d/yy",
    35: "m/d/yy",
    36: "m/d/yy",
    50: "m/d/yy",
    51: "m/d/yy",
    52: "m/d/yy",
    53: "m/d/yy",
    54: "m/d/yy",
    55: "m/d/yy",
    56: "m/d/yy",
    57: "m/d/yy",
    58: "m/d/yy",
  };
  const H_ALIGN = ["general", "left", "center", "right", "fill", "justify", "center", "distributed"];
  const V_ALIGN = ["top", "center", "bottom", "justify", "distributed"];
  const BORDER_STYLE = [
    "",
    "thin",
    "medium",
    "dashed",
    "dotted",
    "thick",
    "double",
    "hair",
    "mediumDashed",
    "thin",
    "mediumDashDot",
    "mediumDashDot",
    "dashed",
    "mediumDashed",
    "mediumDashDot",
    "mediumDashDot",
  ];
  function colorAt(index, palette) {
    if (index === 0x7fff || index === 0x40 || index === 0x41) return "";
    if (index < 8) return DEFAULT_PALETTE[index] || "";
    return palette[index - 8] || DEFAULT_PALETTE[index - 8] || "";
  }
  function parseSst(records, start) {
    const chunks = [records[start].data];
    let i = start + 1;
    while (i < records.length && records[i].type === 0x003c) {
      chunks.push(records[i].data);
      i++;
    }
    let chunk = 0,
      pos = 0;
    const out = [];
    const advance = () => {
      while (chunk < chunks.length && pos >= chunks[chunk].length) {
        chunk++;
        pos = 0;
      }
    };
    const raw = (n) => {
      const result = new Uint8Array(n);
      let wrote = 0;
      while (wrote < n) {
        advance();
        if (chunk >= chunks.length) break;
        const take = Math.min(n - wrote, chunks[chunk].length - pos);
        result.set(chunks[chunk].subarray(pos, pos + take), wrote);
        pos += take;
        wrote += take;
      }
      return result.subarray(0, wrote);
    };
    const byte = () => {
      const b = raw(1);
      return b.length ? b[0] : null;
    };
    const word = () => {
      const b = raw(2);
      return b.length === 2 ? u16(bytesView(b), 0) : null;
    };
    const dword = () => {
      const b = raw(4);
      return b.length === 4 ? u32(bytesView(b), 0) : null;
    };
    const total = dword(),
      unique = dword();
    if (total == null || unique == null) return out;
    for (let n = 0; n < unique; n++) {
      const cch = word(),
        flags = byte();
      if (cch == null || flags == null) break;
      let wide = !!(flags & 1),
        runs = 0,
        extLen = 0;
      if (flags & 8) {
        const value = word();
        if (value == null) break;
        runs = value;
      }
      if (flags & 4) {
        const value = dword();
        if (value == null) break;
        extLen = value;
      }
      let remain = cch,
        text = "";
      while (remain > 0) {
        advance();
        if (chunk >= chunks.length) break;
        const unit = wide ? 2 : 1,
          available = chunks[chunk].length - pos,
          count = Math.min(remain, Math.floor(available / unit));
        if (count > 0) {
          const chars = chunks[chunk].subarray(pos, pos + count * unit);
          text += wide ? utf16(chars) : cp1252(chars);
          pos += count * unit;
          remain -= count;
        }
        if (remain > 0) {
          chunk++;
          pos = 0;
          if (chunk >= chunks.length) break;
          const continuation = byte();
          if (continuation == null) break;
          wide = !!(continuation & 1);
        }
      }
      if (remain > 0) break;
      raw(4 * runs);
      raw(extLen);
      out.push(cleanText(text));
    }
    return out;
  }
  function parseBoundsheet(data) {
    if (data.length < 8) return null;
    const v = bytesView(data),
      offset = u32(v, 0),
      state = data[4],
      type = data[5],
      cch = data[6],
      flags = data[7],
      wide = !!(flags & 1),
      raw = data.subarray(8, 8 + cch * (wide ? 2 : 1));
    return {
      offset,
      state: state === 1 ? "hidden" : state === 2 ? "veryHidden" : "visible",
      type,
      name: cleanText(wide ? utf16(raw) : cp1252(raw)) || "Sheet",
    };
  }
  function parseFont(data, palette) {
    if (data.length < 16) return {};
    const v = bytesView(data),
      height = u16(v, 0) / 20,
      opts = u16(v, 2),
      color = colorAt(u16(v, 4), palette),
      weight = u16(v, 6),
      underline = data[10],
      cch = data[14],
      flags = data[15],
      wide = !!(flags & 1),
      name = cleanText(wide ? utf16(data.subarray(16, 16 + cch * 2)) : cp1252(data.subarray(16, 16 + cch)));
    return {
      name,
      size: height || 10,
      bold: weight >= 700,
      italic: !!(opts & 2),
      strike: !!(opts & 8),
      underline: underline !== 0,
      color,
    };
  }
  function parseFormat(data) {
    if (data.length < 3) return null;
    const id = u16(bytesView(data), 0),
      x = unicodeString(data, 2, 2);
    return { id, format: x.text };
  }
  function parsePalette(data) {
    if (data.length < 2) return DEFAULT_PALETTE.slice();
    const v = bytesView(data),
      n = u16(v, 0),
      out = [];
    for (let i = 0; i < n && 2 + i * 4 + 3 < data.length; i++) {
      const o = 2 + i * 4;
      out.push(
        "#" +
          [data[o], data[o + 1], data[o + 2]]
            .map((x) => x.toString(16).padStart(2, "0"))
            .join("")
            .toUpperCase(),
      );
    }
    return out.length ? out : DEFAULT_PALETTE.slice();
  }
  function parseXf(data, fonts, formats, palette) {
    if (data.length < 20) return {};
    const v = bytesView(data),
      fontId = u16(v, 0),
      numFmtId = u16(v, 2),
      a = data[6],
      rotation = data[7],
      b1 = u32(v, 10),
      b2 = u32(v, 14),
      fill = u16(v, 18),
      fillPattern = (b2 >>> 26) & 0x3f,
      fg = fill & 0x7f;
    const resolvedFontId = fontId === 4 ? 0 : fontId > 4 ? fontId - 1 : fontId,
      side = (style, color) =>
        style ? { style: BORDER_STYLE[style] || "thin", color: colorAt(color, palette) || "#70757d" } : null,
      border = {};
    const values = {
      left: side(b1 & 15, (b1 >>> 16) & 0x7f),
      right: side((b1 >>> 4) & 15, (b1 >>> 23) & 0x7f),
      top: side((b1 >>> 8) & 15, b2 & 0x7f),
      bottom: side((b1 >>> 12) & 15, (b2 >>> 7) & 0x7f),
    };
    for (const [k, val] of Object.entries(values)) if (val) border[k] = val;
    const fmt = formats[numFmtId] ?? BUILTIN_FORMATS[numFmtId] ?? "";
    return {
      font: fonts[resolvedFontId] || {},
      fill: fillPattern ? colorAt(fg, palette) : "",
      border,
      align: H_ALIGN[a & 7] || "general",
      vertical: V_ALIGN[(a >>> 4) & 7] || "",
      wrap: !!(a & 8),
      rotation: rotation > 90 ? rotation - 180 : rotation,
      numFmtId,
      numberFormat: fmt,
      hideZero: String(fmt).split(";").length >= 3 && /^\s*(?:""|)\s*$/.test(String(fmt).split(";")[2] || ""),
    };
  }

  NS.XlsRecords = Object.freeze({
    BUILTIN_FORMATS,
    DEFAULT_PALETTE,
    parseBoundsheet,
    parsePalette,
    parseFormat,
    parseSst,
    parseFont,
    parseXf,
  });
})(window);
