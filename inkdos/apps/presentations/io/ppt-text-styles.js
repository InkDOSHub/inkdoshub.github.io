// Text styles of an old PowerPoint file: the records that describe characters and paragraphs, and the defaults that come from
// the master slide.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { utf16, ansi, u32, u16, i16, clean } = NS.PptBytes;
  const { descendants, RT, firstChild, firstDesc, reading, children, toEmu } = NS.PptRecords;

  function legacyTextDefaults(type, text, heightMaster) {
    const lines = Math.max(1, String(text || "").split("\n").length),
      estimate = Math.max(9, Math.min(54, Math.round(Math.max(24, heightMaster) / lines / 11)));
    switch (type) {
      case 6:
        return { fontSizePt: 48, align: "center", verticalAlign: "bottom", color: "#000000" };
      case 5:
        return { fontSizePt: 22, align: "center", verticalAlign: "top", color: "#7f7f7f" };
      case 0:
        return { fontSizePt: Math.min(44, estimate), align: "center", verticalAlign: "middle", color: "#000000" };
      case 1:
        return { fontSizePt: Math.min(28, estimate), align: "left", verticalAlign: "top", color: "#000000" };
      case 7:
        return { fontSizePt: Math.min(22, estimate), align: "left", verticalAlign: "top", color: "#000000" };
      case 8:
        return { fontSizePt: Math.min(18, estimate), align: "left", verticalAlign: "top", color: "#000000" };
      default:
        return { fontSizePt: estimate, align: "left", verticalAlign: "top", color: "#000000" };
    }
  }
  function legacyRawCharacterCount(textbox) {
    let count = 0;
    for (const r of descendants(textbox, (x) => x.type === RT.TextChars || x.type === RT.TextBytes, [])) {
      const raw = r.type === RT.TextChars ? utf16(r.data) : ansi(r.data);
      count += String(raw || "").replace(/\u0000/g, "").length;
    }
    return count;
  }
  function legacyCfException(data, offset) {
    if (!data || offset + 4 > data.length) return null;
    const masks = u32(data, offset),
      unsupported = (1 << 20) | (1 << 24) | (1 << 25) | (1 << 26);
    if (masks & unsupported) return null;
    let p = offset + 4,
      styleBits = null;
    if (masks & 0x3eb7) {
      if (p + 2 > data.length) return null;
      styleBits = u16(data, p);
      p += 2;
    }
    let fontRef = null;
    if (masks & (1 << 16)) {
      if (p + 2 > data.length) return null;
      fontRef = u16(data, p);
      p += 2;
      if (fontRef > 128) return null;
    }
    if (masks & (1 << 21)) p += 2;
    if (masks & (1 << 22)) p += 2;
    if (masks & (1 << 23)) p += 2;
    let fontSizePt = null;
    if (masks & (1 << 17)) {
      if (p + 2 > data.length) return null;
      fontSizePt = i16(data, p);
      p += 2;
      if (!(fontSizePt >= 1 && fontSizePt <= 4000)) return null;
    }
    let colorRef = null;
    if (masks & (1 << 18)) {
      if (p + 4 > data.length) return null;
      colorRef = { r: data[p], g: data[p + 1], b: data[p + 2], index: data[p + 3] };
      p += 4;
    }
    if (masks & (1 << 19)) p += 2;
    if (p > data.length) return null;
    return {
      end: p,
      fontSizePt,
      fontRef,
      bold: masks & 1 ? !!(styleBits & 1) : null,
      italic: masks & 2 ? !!(styleBits & 2) : null,
      underline: masks & 4 ? !!(styleBits & 4) : null,
      shadow: masks & 16 ? !!(styleBits & 16) : null,
      colorRef,
    };
  }
  // First paragraph run of StyleTextPropAtom (TextPFException): alignment and bullet flag.
  function legacyParagraphStyle(textbox) {
    const style = firstChild(textbox, RT.StyleTextProp) || firstDesc(textbox, RT.StyleTextProp);
    if (!style || style.data.length < 10) return null;
    const d = style.data,
      dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    let p = 4;
    p += 2;
    if (p + 4 > d.length) return null;
    const m = dv.getUint32(p, true);
    p += 4;
    const out = {};
    const need = (n) => p + n <= d.length;
    let bulletFlags = null;
    if (m & 0x0f) {
      if (!need(2)) return out;
      bulletFlags = dv.getUint16(p, true);
      p += 2;
    }
    if (m & (1 << 7)) {
      if (!need(2)) return out;
      out.bulletChar = String.fromCharCode(dv.getUint16(p, true));
      p += 2;
    }
    if (m & (1 << 4)) p += 2;
    if (m & (1 << 6)) p += 2;
    if (m & (1 << 5)) p += 4;
    if (m & (1 << 11)) {
      if (!need(2)) return out;
      out.align = ["left", "center", "right", "justify", "left", "justify", "left"][dv.getUint16(p, true)] || null;
    }
    if (bulletFlags != null && m & 1) out.hasBullet = !!(bulletFlags & 1);
    return out;
  }
  // Symbol-font bullet glyphs (Wingdings family, Symbol) mapped to Unicode; unknown symbol glyphs fall back to a round bullet.
  const SYMBOL_BULLETS = {
    wingdings: {
      0x6c: "\u25cf",
      0x6d: "\u274d",
      0x6e: "\u25a0",
      0x6f: "\u25a1",
      0x70: "\u25fb",
      0x71: "\u2751",
      0x72: "\u2752",
      0x73: "\u2b27",
      0x74: "\u29eb",
      0x75: "\u25c6",
      0x76: "\u2756",
      0x77: "\u2b25",
      0x9f: "\u2022",
      0xa1: "\u25cb",
      0xa7: "\u25aa",
      0xa8: "\u25fb",
      0xd8: "\u27a2",
      0xe0: "\u2192",
      0xe8: "\u2794",
      0xf0: "\u21e8",
      0xfb: "\u2717",
      0xfc: "\u2713",
      0xfe: "\u2611",
    },
    "wingdings 2": { 0x96: "\u2022", 0x97: "\u25cf", 0x98: "\u25cf", 0xa0: "\u25aa", 0xa1: "\u25a0", 0xa2: "\u25a0" },
    "wingdings 3": { 0x7d: "\u25b8", 0x7c: "\u25c2" },
    symbol: {
      0xb7: "\u2022",
      0xa7: "\u2663",
      0xa8: "\u2666",
      0xa9: "\u2665",
      0xaa: "\u2660",
      0xae: "\u2192",
      0xde: "\u21d2",
    },
  };
  function symbolBullet(font, ch) {
    if (!ch) return ch;
    const code = ch.charCodeAt(0),
      low = code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code,
      table =
        SYMBOL_BULLETS[
          String(font || "")
            .trim()
            .toLowerCase()
        ];
    if (table) return table[low] || "\u2022";
    return code >= 0xf000 && code <= 0xf0ff ? "\u2022" : ch;
  }
  // TextPFException with its byte length (MS-PPT 2.9.18), for master style levels.
  function legacyPfException(d, offset) {
    if (!d || offset + 4 > d.length) return null;
    const m = u32(d, offset);
    let p = offset + 4;
    const out = {};
    const take = (n) => {
      const v = n === 4 ? u32(d, p) : u16(d, p);
      p += n;
      return v;
    };
    if (m & 0x0f) {
      const f = take(2);
      if (m & 1) out.hasBullet = !!(f & 1);
      if (m & 2) out.bulletHasFont = !!(f & 2);
      if (m & 4) out.bulletHasColor = !!(f & 4);
      if (m & 8) out.bulletHasSize = !!(f & 8);
    }
    if (m & (1 << 7)) out.bulletChar = String.fromCharCode(take(2));
    if (m & (1 << 4)) out.bulletFontRef = take(2);
    if (m & (1 << 6)) {
      const v = take(2);
      out.bulletSize = v > 32767 ? v - 65536 : v;
    }
    if (m & (1 << 5)) {
      out.bulletColorRef = { r: d[p], g: d[p + 1], b: d[p + 2], index: d[p + 3] };
      p += 4;
    }
    if (m & (1 << 11)) out.align = ["left", "center", "right", "justify", "left", "justify", "left"][take(2)] || null;
    for (const bit of [12, 13, 14, 8, 10, 15])
      if (m & (1 << bit)) {
        const v = take(2),
          sv = v > 32767 ? v - 65536 : v;
        if (bit === 12) out.lineSpacing = sv;
        else if (bit === 13) out.spaceBefore = sv;
        else if (bit === 14) out.spaceAfter = sv;
        else if (bit === 8) out.leftMargin = v;
        else if (bit === 10) out.indent = v;
        else if (bit === 15) out.defaultTabSize = v;
      }
    if (m & (1 << 20)) {
      const n = take(2);
      p += n * 4;
    }
    if (m & (1 << 16)) take(2);
    if (m & ((1 << 17) | (1 << 18) | (1 << 19))) take(2);
    if (m & (1 << 21)) take(2);
    if (p > d.length) return null;
    out.end = p;
    return out;
  }
  // First-level paragraph/character defaults per text type from the master's TextMasterStyleAtom records.
  const LEGACY_TEXT_MASTER_STYLE = 4003;
  const masterStyleCache = new WeakMap();
  function legacyMasterStyles(master) {
    if (!master) return null;
    if (masterStyleCache.has(master)) return masterStyleCache.get(master);
    const out = new Map(),
      schemeRec = descendants(master, (x) => x.type === 0x07f0)[0],
      scheme = [];
    if (schemeRec)
      for (let i = 0; i + 4 <= schemeRec.data.length && i < 32; i += 4)
        scheme.push({ r: schemeRec.data[i], g: schemeRec.data[i + 1], b: schemeRec.data[i + 2] });
    for (const r of descendants(master, (x) => x.type === LEGACY_TEXT_MASTER_STYLE)) {
      try {
        const inst = r.opt >>> 4,
          d = r.data;
        if (d.length < 6) continue;
        let p = 2;
        if (inst >= 5) p += 2;
        const pf = legacyPfException(d, p);
        if (!pf) continue;
        let cf = null;
        try {
          cf = legacyCfException(d, pf.end);
        } catch (_) {}
        const levels = [{ pf, cf }];
        try {
          const n = Math.min(5, u16(d, 0));
          let q = cf ? cf.end : pf.end;
          for (let lv = 1; lv < n; lv++) {
            if (inst >= 5) q += 2;
            const lpf = legacyPfException(d, q);
            if (!lpf) break;
            const lcf = legacyCfException(d, lpf.end);
            if (!lcf) break;
            levels.push({ pf: lpf, cf: lcf });
            q = lcf.end;
          }
        } catch (_) {}
        const cr = cf?.colorRef,
          hex = (c) => "#" + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, "0")).join(""),
          color = !cr ? null : cr.index === 0xfe ? hex(cr) : scheme[cr.index] ? hex(scheme[cr.index]) : null;
        out.set(inst, {
          align: pf.align || null,
          hasBullet: pf.hasBullet,
          bulletChar: pf.bulletChar || null,
          fontSizePt: cf?.fontSizePt || null,
          bold: cf?.bold ?? null,
          color,
          levels,
        });
      } catch (_) {}
    }
    out.scheme = scheme;
    masterStyleCache.set(master, out);
    return out;
  }
  // Center title/body, half and quarter bodies inherit the title/body master style (MS-PPT TextMasterStyleAtom); own non-null fields win.
  function masterStyleFor(type) {
    const m = reading.masterStyles;
    if (!m) return null;
    const own = m.get(type),
      parent = m.get({ 5: 1, 6: 0, 7: 1, 8: 1 }[type]);
    if (!own || !parent) return own || parent || null;
    const pick = (a, b) => {
        if (!a || !b) return b || a || null;
        const o = { ...a };
        for (const k in b) if (b[k] != null && k !== "end") o[k] = b[k];
        return o;
      },
      out = { ...parent };
    for (const k in own) if (own[k] != null && k !== "levels") out[k] = own[k];
    const n = Math.max(parent.levels?.length || 0, own.levels?.length || 0);
    out.levels = Array.from({ length: n }, (_, i) => ({
      pf: pick(parent.levels?.[i]?.pf, own.levels?.[i]?.pf),
      cf: pick(parent.levels?.[i]?.cf, own.levels?.[i]?.cf),
    }));
    return out;
  }
  // Uniform run look (bold, colour) from the text's own character runs; colour index resolves through the master colour scheme.
  function legacyCharacterLook(textbox, text) {
    const none = { bold: null, color: null };
    if (!textbox || !text) return none;
    const style = firstChild(textbox, RT.StyleTextProp) || firstDesc(textbox, RT.StyleTextProp);
    if (!style || style.data.length < 8) return none;
    const target = legacyRawCharacterCount(textbox) + 1;
    if (target < 2) return none;
    const data = style.data,
      scheme = reading.masterStyles?.scheme || [],
      hex = (c) => "#" + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, "0")).join("");
    for (let start = 0; start + 8 <= data.length; start += 2) {
      let p = start,
        total = 0,
        valid = true;
      const bolds = new Set(),
        colors = new Set();
      while (total < target) {
        if (p + 4 > data.length) {
          valid = false;
          break;
        }
        const count = u32(data, p);
        p += 4;
        if (count < 1 || count > target - total) {
          valid = false;
          break;
        }
        const ex = legacyCfException(data, p);
        if (!ex) {
          valid = false;
          break;
        }
        p = ex.end;
        total += count;
        bolds.add(ex.bold);
        const cr = ex.colorRef;
        colors.add(!cr ? null : cr.index === 0xfe ? hex(cr) : scheme[cr.index] ? hex(scheme[cr.index]) : null);
      }
      if (valid && total === target && p === data.length)
        return { bold: bolds.size === 1 ? [...bolds][0] : null, color: colors.size === 1 ? [...colors][0] : null };
    }
    return none;
  }
  function legacyCharacterFontSize(textbox, text) {
    if (!textbox || !text) return null;
    const style = firstChild(textbox, RT.StyleTextProp) || firstDesc(textbox, RT.StyleTextProp);
    if (!style || style.data.length < 8) return null;
    const target = legacyRawCharacterCount(textbox) + 1;
    if (target < 2) return null;
    const data = style.data;
    for (let start = 0; start + 8 <= data.length; start += 2) {
      let p = start,
        total = 0,
        valid = true;
      const sizes = new Set();
      while (total < target) {
        if (p + 4 > data.length) {
          valid = false;
          break;
        }
        const count = u32(data, p);
        p += 4;
        if (count < 1 || count > target - total) {
          valid = false;
          break;
        }
        const ex = legacyCfException(data, p);
        if (!ex) {
          valid = false;
          break;
        }
        p = ex.end;
        total += count;
        if (ex.fontSizePt != null) sizes.add(ex.fontSizePt);
      }
      if (valid && total === target && p === data.length) {
        if (sizes.size !== 1) return null;
        return [...sizes][0];
      }
    }
    return null;
  }
  function legacyCharacterFontRef(textbox, text) {
    if (!textbox || !text) return null;
    const style = firstChild(textbox, RT.StyleTextProp) || firstDesc(textbox, RT.StyleTextProp);
    if (!style || style.data.length < 8) return null;
    const target = legacyRawCharacterCount(textbox) + 1;
    if (target < 2) return null;
    const data = style.data;
    for (let start = 0; start + 8 <= data.length; start += 2) {
      let p = start,
        total = 0,
        valid = true,
        allExplicit = true;
      const refs = new Set();
      while (total < target) {
        if (p + 4 > data.length) {
          valid = false;
          break;
        }
        const count = u32(data, p);
        p += 4;
        if (count < 1 || count > target - total) {
          valid = false;
          break;
        }
        const ex = legacyCfException(data, p);
        if (!ex) {
          valid = false;
          break;
        }
        p = ex.end;
        total += count;
        if (ex.fontRef == null) allExplicit = false;
        else refs.add(ex.fontRef);
      }
      if (valid && total === target && p === data.length) {
        if (!allExplicit || refs.size !== 1) return null;
        return [...refs][0];
      }
    }
    return null;
  }
  function legacyFontTable(documentContainer) {
    const collection =
      firstChild(documentContainer, RT.FontCollection) || firstDesc(documentContainer, RT.FontCollection);
    if (!collection) return [];
    const entities = children(collection)
      .filter((r) => r.type === RT.FontEntity)
      .slice(0, 129);
    return entities.map((record) => {
      if (record.data.length < 64) return null;
      const name = clean(utf16(record.data.subarray(0, 64)).split("\u0000")[0]);
      return name && name.length <= 64 ? name : null;
    });
  }
  function legacyTextMargins(props) {
    const fallback = { left: toEmu(36), right: toEmu(36), top: toEmu(18), bottom: toEmu(18) };
    const margin = (id, value) => {
      const prop = props && props[id];
      if (!prop || prop.complex) return value;
      const n = Number(prop.value);
      return Number.isFinite(n) && n >= 0 && n <= 914400 * 4 ? Math.round(n) : value;
    };
    return {
      left: margin(0x0081, fallback.left),
      top: margin(0x0082, fallback.top),
      right: margin(0x0083, fallback.right),
      bottom: margin(0x0084, fallback.bottom),
    };
  }

  NS.PptTextStyles = Object.freeze({
    legacyPfException,
    legacyCfException,
    symbolBullet,
    legacyCharacterLook,
    legacyCharacterFontSize,
    legacyCharacterFontRef,
    legacyTextDefaults,
    legacyTextMargins,
    legacyParagraphStyle,
    masterStyleFor,
    legacyFontTable,
    legacyMasterStyles,
  });
})(globalThis);
