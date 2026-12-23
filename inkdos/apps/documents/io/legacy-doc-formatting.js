// Formatting of characters and paragraphs of an old Word file, and the CSS for it.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Documents = global.InkDOS2Documents || {});
  const { asBytes, u16, i16, u32, cssSafeFont } = NS.LegacyDocContainer;
  const { parseBtePlc, fcToCp } = NS.LegacyDocTables;

  function parsePrls(bytes) {
    bytes = asBytes(bytes);
    const out = [];
    let o = 0,
      guard = 0;
    while (o + 2 <= bytes.length && guard++ < 4096) {
      const sprm = u16(bytes, o);
      o += 2;
      const spra = (sprm >>> 13) & 7;
      let operandLen = [1, 1, 2, 4, 2, 2, -1, 3][spra],
        prefix = 0;
      if (operandLen === -1) {
        if (o >= bytes.length) break;
        if (sprm === 0xd608 || sprm === 0xd606) {
          if (o + 2 > bytes.length) break;
          operandLen = u16(bytes, o);
          prefix = 2;
        } else {
          operandLen = bytes[o];
          prefix = 1;
        }
      }
      if (operandLen < 0 || o + prefix + operandLen > bytes.length) break;
      const operand = bytes.subarray(o + prefix, o + prefix + operandLen);
      out.push({ sprm, operand });
      o += prefix + operandLen;
    }
    return out;
  }
  function toggle(v) {
    return v === 0 ? false : v === 1 ? true : null;
  }
  const ICO = [
    "#000000",
    "#000000",
    "#0000ff",
    "#00ffff",
    "#00aa00",
    "#ff00ff",
    "#ff0000",
    "#ffff00",
    "#ffffff",
    "#000080",
    "#008080",
    "#008000",
    "#800080",
    "#800000",
    "#808000",
    "#808080",
    "#c0c0c0",
  ];
  function characterProps(prls, fonts) {
    const p = {};
    for (const x of prls) {
      const b = x.operand,
        s = x.sprm;
      let t;
      if (s === 0x0835 && (t = toggle(b[0])) !== null) p.bold = t;
      else if (s === 0x0836 && (t = toggle(b[0])) !== null) p.italic = t;
      else if (s === 0x0837 && (t = toggle(b[0])) !== null) p.strike = t;
      else if (s === 0x2a3e && b.length) p.underline = b[0] !== 0;
      else if (s === 0x4a43 && b.length >= 2) {
        const h = u16(b, 0);
        if (h >= 2 && h <= 3276) p.fontSizePt = h / 2;
      } else if (s === 0x4a4f && b.length >= 2) {
        const idx = i16(b, 0);
        if (idx >= 0 && fonts[idx]) p.fontFamily = fonts[idx];
      } else if (s === 0x2a42 && b.length) {
        if (ICO[b[0]]) p.color = ICO[b[0]];
      } else if (s === 0x6870 && b.length >= 4) {
        p.color = "#" + [b[0], b[1], b[2]].map((v) => v.toString(16).padStart(2, "0")).join("");
      } else if (s === 0x2a48 && b.length) {
        if (b[0] === 1) p.vertical = "super";
        else if (b[0] === 2) p.vertical = "sub";
        else if (b[0] === 0) p.vertical = "normal";
      } else if (s === 0x6a03 && b.length >= 4) p.picLocation = u32(b, 0);
      else if (s === 0x0806 && b.length) p.fData = b[0] !== 0;
    }
    return p;
  }
  function paragraphProps(prls) {
    const p = {};
    for (const x of prls) {
      const b = x.operand,
        s = x.sprm;
      if ((s === 0x2403 || s === 0x2461) && b.length) {
        const a = b[0];
        p.align = a === 1 ? "center" : a === 2 ? "right" : a >= 3 && a <= 5 ? "justify" : "left";
      } else if (s === 0x2407 && b.length) p.pageBreakBefore = !!b[0];
      else if ((s === 0x840f || s === 0x845e) && b.length >= 2) p.leftTwips = i16(b, 0);
      else if ((s === 0x840e || s === 0x845d) && b.length >= 2) p.rightTwips = i16(b, 0);
      else if ((s === 0x8411 || s === 0x8460) && b.length >= 2) p.firstTwips = i16(b, 0);
      else if (s === 0xa413 && b.length >= 2) p.beforeTwips = u16(b, 0);
      else if (s === 0xa414 && b.length >= 2) p.afterTwips = u16(b, 0);
      else if (s === 0x260a && b.length) p.listLevel = b[0];
      else if (s === 0x460b && b.length >= 2) p.listId = i16(b, 0);
      else if (s === 0x2416 && b.length) p.inTable = !!b[0];
      else if (s === 0x2417 && b.length) p.tableTerminator = !!b[0];
    }
    return p;
  }
  function readChpxRuns(word, table, fib, pieces, fonts) {
    const out = [];
    for (const bte of parseBtePlc(table, fib.fcPlcfBteChpx, fib.lcbPlcfBteChpx)) {
      const off = bte.pn * 512;
      if (off + 512 > word.length) continue;
      const f = word.subarray(off, off + 512),
        n = f[511];
      if (n < 1 || n > 0x65) continue;
      const rgb = (n + 1) * 4;
      if (rgb + n > 511) continue;
      for (let i = 0; i < n; i++) {
        const fc0 = u32(f, i * 4),
          fc1 = u32(f, (i + 1) * 4),
          cp0 = fcToCp(pieces, fc0),
          cp1 = fcToCp(pieces, fc1);
        if (cp0 == null || cp1 == null || cp1 <= cp0) continue;
        const po = f[rgb + i] * 2;
        let props = {};
        if (po && po < 511) {
          const cb = f[po];
          if (po + 1 + cb <= 511) props = characterProps(parsePrls(f.subarray(po + 1, po + 1 + cb)), fonts);
        }
        out.push({ cp0, cp1, props });
      }
    }
    return out.sort((a, b) => a.cp0 - b.cp0);
  }
  function readPapxRuns(word, table, fib, pieces) {
    const out = [];
    for (const bte of parseBtePlc(table, fib.fcPlcfBtePapx, fib.lcbPlcfBtePapx)) {
      const off = bte.pn * 512;
      if (off + 512 > word.length) continue;
      const f = word.subarray(off, off + 512),
        n = f[511];
      if (n < 1 || n > 0x1d) continue;
      const bx = (n + 1) * 4;
      if (bx + n * 13 > 511) continue;
      for (let i = 0; i < n; i++) {
        const fc0 = u32(f, i * 4),
          fc1 = u32(f, (i + 1) * 4),
          cp0 = fcToCp(pieces, fc0),
          cp1 = fcToCp(pieces, fc1);
        if (cp0 == null || cp1 == null || cp1 <= cp0) continue;
        const po = f[bx + i * 13] * 2;
        let props = {};
        if (po && po < 511) {
          let data;
          if (f[po] === 0) {
            if (po + 2 <= 511) {
              const cb = f[po + 1],
                len = cb * 2;
              if (po + 2 + len <= 511) data = f.subarray(po + 2, po + 2 + len);
            }
          } else {
            const len = f[po] * 2 - 1;
            if (po + 1 + len <= 511) data = f.subarray(po + 1, po + 1 + len);
          }
          if (data && data.length >= 2) props = paragraphProps(parsePrls(data.subarray(2)));
        }
        out.push({ cp0, cp1, props });
      }
    }
    return out.sort((a, b) => a.cp0 - b.cp0);
  }
  function charStyle(props) {
    const s = [];
    if (props.fontFamily) s.push("font-family:" + cssSafeFont(props.fontFamily));
    if (props.fontSizePt) s.push("font-size:" + Number(props.fontSizePt.toFixed(2)) + "pt");
    if (props.bold) s.push("font-weight:700");
    if (props.italic) s.push("font-style:italic");
    const deco = [];
    if (props.underline) deco.push("underline");
    if (props.strike) deco.push("line-through");
    if (deco.length) s.push("text-decoration:" + deco.join(" "));
    if (props.color) s.push("color:" + props.color);
    if (props.vertical === "super") s.push("vertical-align:super;font-size:smaller");
    if (props.vertical === "sub") s.push("vertical-align:sub;font-size:smaller");
    return s.join(";");
  }
  function paragraphStyle(props) {
    const s = [];
    if (props.align && props.align !== "left") s.push("text-align:" + props.align);
    if (Number.isFinite(props.leftTwips) && props.leftTwips)
      s.push("margin-left:" + (props.leftTwips / 20).toFixed(2).replace(/\.00$/, "") + "pt");
    if (Number.isFinite(props.rightTwips) && props.rightTwips)
      s.push("margin-right:" + (props.rightTwips / 20).toFixed(2).replace(/\.00$/, "") + "pt");
    if (Number.isFinite(props.firstTwips) && props.firstTwips)
      s.push("text-indent:" + (props.firstTwips / 20).toFixed(2).replace(/\.00$/, "") + "pt");
    if (Number.isFinite(props.beforeTwips) && props.beforeTwips)
      s.push("margin-top:" + (props.beforeTwips / 20).toFixed(2).replace(/\.00$/, "") + "pt");
    if (Number.isFinite(props.afterTwips) && props.afterTwips)
      s.push("margin-bottom:" + (props.afterTwips / 20).toFixed(2).replace(/\.00$/, "") + "pt");
    return s.join(";");
  }
  function propsAt(runs, cp) {
    for (const r of runs) if (cp >= r.cp0 && cp < r.cp1) return r.props || {};
    return {};
  }

  NS.LegacyDocFormatting = Object.freeze({
    charStyle,
    propsAt,
    paragraphStyle,
    readChpxRuns,
    readPapxRuns,
    characterProps,
    parsePrls,
  });
})(globalThis);
