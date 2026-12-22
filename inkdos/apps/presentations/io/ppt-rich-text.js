// Paragraphs of an old PowerPoint file with the look of each run of characters, bullets and automatic numbers.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { u32, u16, i16, utf16, ansi } = NS.PptBytes;
  const { descendants, firstChild, RT, firstDesc, reading } = NS.PptRecords;
  const { legacyPfException, legacyCfException, symbolBullet } = NS.PptTextStyles;

  // PowerPoint 2000+ extension: StyleTextProp9Atom (0x0FAC) inside the shape's ___PPT9 binary tag, one entry per paragraph run,
  // carrying the bullet auto-number scheme (MS-PPT 2.9.20 TextPFException9). Returns null unless the entries cover the atom exactly.
  const AUTONUM_SCHEMES = [
    "alphaLcPeriod",
    "alphaUcPeriod",
    "arabicParenR",
    "arabicPeriod",
    "romanLcParenBoth",
    "romanLcParenR",
    "romanLcPeriod",
    "romanUcPeriod",
    "alphaLcParenBoth",
    "alphaLcParenR",
    "alphaUcParenBoth",
    "alphaUcParenR",
    "arabicParenBoth",
    "arabicPlain",
    "romanUcParenBoth",
    "romanUcParenR",
  ];
  function legacyPf9Runs(sp) {
    try {
      if (!sp) return null;
      for (const blob of descendants(sp, (x) => x.type === 0x138b, [])) {
        for (const atom of descendants(blob, (x) => x.type === 0x0fac, [])) {
          const d = atom.data,
            out = [];
          let p = 0;
          while (p < d.length) {
            if (p + 4 > d.length) return null;
            const m = u32(d, p);
            p += 4;
            const e = { hasAutoNumber: false, scheme: null, start: 1 };
            if (m & (1 << 23)) p += 2;
            if (m & (1 << 25)) {
              e.hasAutoNumber = !!(u16(d, p) & 1);
              p += 2;
            }
            if (m & (1 << 24)) {
              e.scheme = u16(d, p);
              e.start = i16(d, p + 2) || 1;
              p += 4;
            }
            if (p + 4 > d.length) return null;
            const cm = u32(d, p);
            p += 4;
            if (cm & (1 << 20)) p += 4;
            if (cm & (1 << 21)) p += 2;
            if (cm & (1 << 22)) p += 2;
            if (cm & (1 << 23)) p += 4;
            if (p + 4 > d.length) return null;
            const sm = u32(d, p);
            p += 4;
            if (sm & ~7) return null;
            for (const bit of [0, 1, 2]) if (sm & (1 << bit)) p += 2;
            if (p > d.length) return null;
            out.push(e);
          }
          if (p === d.length && out.length) return out;
        }
      }
    } catch (_) {}
    return null;
  }
  // The runs of paragraph looks and of character looks, each with the place in the text it is for (from, to). Null when they
  // do not cover the text exactly.
  function readRuns(d, total) {
    const pfs = [],
      cfs = [];
    let p = 0,
      t = 0;
    while (t < total) {
      if (p + 6 > d.length) return null;
      const count = u32(d, p),
        level = u16(d, p + 4);
      if (count < 1 || count > total - t || level > 8) return null;
      const pf = legacyPfException(d, p + 6);
      if (!pf) return null;
      pfs.push({ from: t, to: t + count, level, pf });
      t += count;
      p = pf.end;
    }
    t = 0;
    while (t < total) {
      if (p + 4 > d.length) return null;
      const count = u32(d, p);
      if (count < 1 || count > total - t) return null;
      const cf = legacyCfException(d, p + 4);
      if (!cf) return null;
      cfs.push({ from: t, to: t + count, cf });
      t += count;
      p = cf.end;
    }
    return { pfs, cfs };
  }
  const hexColor = (c) => "#" + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, "0")).join("");
  const runAt = (list, i) => list.find((x) => i >= x.from && i < x.to) || list[list.length - 1];
  // What the levels of the slide master up to this one say ("pf": paragraph, "cf": characters)
  function inherit(levels, key, upto) {
    const o = {};
    for (let k = 0; k <= upto; k++) {
      const src = levels[k]?.[key];
      if (src) for (const f in src) if (src[f] != null) o[f] = src[f];
    }
    return o;
  }
  // The characters from "start" to "end", cut where the look changes. mcf: the look given by the slide master.
  function characterRuns(rich, start, end, mcf) {
    const { raw, cfs, base, fontTable, fallbackFamily, defaultColor, colorOf } = rich,
      runs = [];
    let i = start;
    while (i < end) {
      const cr = runAt(cfs, i),
        stop = Math.min(end, cr.to),
        cf = cr.cf,
        size = cf.fontSizePt || mcf.fontSizePt || base;
      runs.push({
        text: raw.slice(i, stop).replace(/\u000b/g, "\n"),
        fontSizePt: size,
        bold: (cf.bold ?? mcf.bold) === true,
        italic: (cf.italic ?? mcf.italic) === true,
        underline: (cf.underline ?? mcf.underline) === true,
        ...((cf.shadow ?? mcf.shadow) === true ? { shadow: true } : {}),
        color: colorOf(cf.colorRef) || colorOf(mcf.colorRef) || defaultColor,
        fontFamily:
          (cf.fontRef != null && fontTable[cf.fontRef]) ||
          (mcf.fontRef != null && fontTable[mcf.fontRef]) ||
          fallbackFamily,
      });
      if (/\b(bold|black|heavy)\b/i.test(runs[runs.length - 1].fontFamily || "")) runs[runs.length - 1].bold = true;
      i = stop;
    }
    return runs;
  }
  // pf: the look of the paragraph; mpf: the look given by the slide master.
  function readBullet(rich, part, pf, mpf) {
    const { title, fontTable, colorOf } = rich,
      hasBullet = !title && (pf.hasBullet ?? mpf.hasBullet) === true,
      bfRef = (pf.bulletHasFont ?? mpf.bulletHasFont) === false ? null : (pf.bulletFontRef ?? mpf.bulletFontRef),
      ch = symbolBullet(bfRef != null ? fontTable[bfRef] : null, pf.bulletChar ?? mpf.bulletChar),
      bullet = hasBullet && part.trim() ? (ch && ch.charCodeAt(0) > 31 && ch.charCodeAt(0) < 0xf000 ? ch : "•") : null;
    const bcol =
        bullet && (pf.bulletHasColor ?? mpf.bulletHasColor) === true
          ? colorOf(pf.bulletColorRef ?? mpf.bulletColorRef)
          : null,
      bsz = bullet && (pf.bulletHasSize ?? mpf.bulletHasSize) === true ? (pf.bulletSize ?? mpf.bulletSize) : null;
    return { bullet, bcol, bsz };
  }
  function readParagraph(rich, part, start) {
    const { pfs, cfs, pf9, levels, base } = rich,
      end = start + part.length,
      pr = runAt(pfs, start),
      n9 = pf9 ? pf9[pfs.indexOf(pr)] : null,
      lvl = Math.max(0, Math.min(pr.level, levels.length - 1)),
      mpf = inherit(levels, "pf", lvl),
      mcf = inherit(levels, "cf", lvl),
      pf = pr.pf,
      runs = characterRuns(rich, start, end, mcf),
      sizeHere = runAt(cfs, start).cf.fontSizePt || mcf.fontSizePt || base,
      size = Math.max(1, ...runs.map((r) => r.fontSizePt || base), runs.length ? 0 : sizeHere),
      ls = pf.lineSpacing ?? mpf.lineSpacing ?? 100,
      space = (v) => (v == null ? 0 : v < 0 ? -v / 8 : (v / 100) * size * 1.2),
      left = pf.leftMargin ?? mpf.leftMargin,
      indent = pf.indent ?? mpf.indent,
      { bullet, bcol, bsz } = readBullet(rich, part, pf, mpf);
    return {
      align: pf.align || mpf.align || null,
      level: 0,
      bullet,
      ...(bcol ? { bulletColor: bcol } : {}),
      ...(bsz >= 25 && bsz <= 400 && bsz !== 100 ? { bulletSizePct: bsz } : {}),
      ...(ls < 0 ? { lineSpacingPt: -ls / 8 } : { lineSpacing: ls / 100 }),
      ...(n9 && n9.hasAutoNumber && bullet !== null
        ? { autoNumber: { type: AUTONUM_SCHEMES[n9.scheme ?? 3] || "arabicPeriod", startAt: n9.start || 1 } }
        : {}),
      spaceBeforePt: space(pf.spaceBefore ?? mpf.spaceBefore),
      spaceAfterPt: space(pf.spaceAfter ?? mpf.spaceAfter),
      ...((pf.defaultTabSize ?? mpf.defaultTabSize)
        ? { tabSizePt: (pf.defaultTabSize ?? mpf.defaultTabSize) / 8 }
        : {}),
      ...(left != null || indent != null
        ? { marginLeftPt: (left ?? 0) / 8, indentPt: ((indent ?? 0) - (left ?? 0)) / 8 }
        : {}),
      runs: runs.length ? runs : [{ text: "", fontSizePt: sizeHere }],
    };
  }
  // Full paragraph/character runs from StyleTextPropAtom (MS-PPT 2.9.44): per-paragraph level, bullet, alignment, spacing, margins
  // and per-run size/bold/italic/underline/colour/font, falling back to the master level styles. Returns null when the runs do not
  // cover the text exactly, so the caller keeps its previous single-style reading.
  function legacyRichParagraphs(textbox, { type, ms, base, fontTable, fallbackFamily, defaultColor, sp = null }) {
    try {
      if (!textbox) return null;
      const style = firstChild(textbox, RT.StyleTextProp) || firstDesc(textbox, RT.StyleTextProp);
      if (!style || style.data.length < 10) return null;
      let raw = "";
      for (const r of descendants(textbox, (x) => x.type === RT.TextChars || x.type === RT.TextBytes, []))
        raw += String(r.type === RT.TextChars ? utf16(r.data) : ansi(r.data)).replace(/\u0000/g, "");
      if (!raw) return null;
      const read = readRuns(style.data, raw.length + 1);
      if (!read) return null;
      const scheme = reading.masterStyles?.scheme || [],
        colorOf = (cr) =>
          !cr ? null : cr.index === 0xfe ? hexColor(cr) : scheme[cr.index] ? hexColor(scheme[cr.index]) : null,
        rich = {
          ...read,
          raw,
          base,
          fontTable,
          fallbackFamily,
          defaultColor,
          colorOf,
          pf9: legacyPf9Runs(sp),
          levels: ms?.levels || [],
          title: type === 0 || type === 6,
        },
        out = [];
      let start = 0;
      for (const part of raw.split("\r")) {
        out.push(readParagraph(rich, part, start));
        start += part.length + 1;
      }
      return out.length ? out : null;
    } catch (_) {
      return null;
    }
  }

  NS.PptRichText = Object.freeze({ legacyRichParagraphs });
})(globalThis);
