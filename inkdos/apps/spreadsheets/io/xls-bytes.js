// Numbers, text and cell addresses as an old Excel file (.xls) stores them.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});

  function u16(v, o) {
    return v.getUint16(o, true);
  }
  function i16(v, o) {
    return v.getInt16(o, true);
  }
  function u32(v, o) {
    return v.getUint32(o, true);
  }
  function f64(v, o) {
    return v.getFloat64(o, true);
  }
  function bytesView(bytes) {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  function concat(parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
  function colName(n) {
    let s = "";
    while (n >= 0) {
      s = String.fromCharCode((n % 26) + 65) + s;
      n = Math.floor(n / 26) - 1;
    }
    return s;
  }
  function encodeRef(r, c) {
    return colName(c) + (r + 1);
  }
  function cp1252(bytes) {
    try {
      return new TextDecoder("windows-1252").decode(bytes);
    } catch (_) {
      let s = "";
      for (const b of bytes) s += String.fromCharCode(b);
      return s;
    }
  }
  function utf16(bytes) {
    let s = "";
    const v = bytesView(bytes);
    for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(u16(v, i));
    return s;
  }
  function cleanText(s) {
    return String(s || "")
      .replace(/\u0000/g, "")
      .replace(/\r\n?/g, "\n");
  }
  function pxWidth(raw) {
    return Math.max(18, Math.min(720, Math.round((raw / 256) * 7 + 5)));
  }
  function pxHeight(twips) {
    return Math.max(12, Math.min(420, Math.round((twips / 20) * 1.333)));
  }
  function parseRecords(bytes) {
    const out = [];
    let p = 0;
    while (p + 4 <= bytes.length) {
      const v = bytesView(bytes.subarray(p, p + 4)),
        type = u16(v, 0),
        len = u16(v, 2);
      if (p + 4 + len > bytes.length) break;
      out.push({ offset: p, type, data: bytes.subarray(p + 4, p + 4 + len) });
      p += 4 + len;
    }
    return out;
  }
  function unicodeString(data, offset = 0, cchBytes = 2) {
    const v = bytesView(data);
    let p = offset,
      cch = cchBytes === 1 ? data[p++] : u16(v, p);
    if (cchBytes === 2) p += 2;
    if (p >= data.length) return { text: "", next: p };
    const flags = data[p++],
      wide = !!(flags & 1),
      rich = !!(flags & 8),
      ext = !!(flags & 4);
    let runs = 0,
      extLen = 0;
    if (rich && p + 2 <= data.length) {
      runs = u16(v, p);
      p += 2;
    }
    if (ext && p + 4 <= data.length) {
      extLen = u32(v, p);
      p += 4;
    }
    const count = cch * (wide ? 2 : 1),
      chars = data.subarray(p, Math.min(data.length, p + count)),
      text = wide ? utf16(chars) : cp1252(chars);
    p += count + 4 * runs + extLen;
    return { text: cleanText(text), next: p };
  }

  NS.XlsBytes = Object.freeze({
    bytesView,
    u16,
    u32,
    utf16,
    concat,
    cp1252,
    cleanText,
    unicodeString,
    f64,
    colName,
    pxHeight,
    pxWidth,
    encodeRef,
    parseRecords,
  });
})(window);
