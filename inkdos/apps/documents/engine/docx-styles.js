// Styles and numbered lists of a .docx package, and the CSS for them.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Documents = global.InkDOS2Documents || {});
  const { first, val, num, xml, merge, all } = NS.DocxXml;

  function parseRunProps(rPr) {
    if (!rPr) return {};
    const out = {};
    if (first(rPr, "b")) out.bold = val(first(rPr, "b")) !== "0" && val(first(rPr, "b")) !== "false";
    if (first(rPr, "i")) out.italic = val(first(rPr, "i")) !== "0" && val(first(rPr, "i")) !== "false";
    if (first(rPr, "u")) out.underline = val(first(rPr, "u")) !== "none";
    const color = first(rPr, "color");
    if (color && /^[0-9A-Fa-f]{6}$/.test(val(color))) out.color = "#" + val(color);
    const sz = first(rPr, "sz");
    if (sz && num(val(sz))) out.fontSizePt = num(val(sz)) / 2;
    const fonts = first(rPr, "rFonts");
    if (fonts) {
      const f = val(fonts, "ascii") || val(fonts, "hAnsi");
      const theme = val(fonts, "asciiTheme") || val(fonts, "hAnsiTheme");
      if (f) out.fontFamily = f;
      else if (theme) out.fontFamily = /major/i.test(theme) ? "Cambria" : "Calibri";
    }
    return out;
  }
  function parseParagraphProps(pPr) {
    if (!pPr) return {};
    const out = {};
    const jc = first(pPr, "jc");
    if (jc) out.alignment = val(jc);
    const ind = first(pPr, "ind");
    if (ind) {
      for (const key of ["left", "right", "firstLine", "hanging"]) {
        const v = val(ind, key);
        if (v !== "") out[key] = num(v);
      }
    }
    const spacing = first(pPr, "spacing");
    if (spacing) {
      for (const key of ["before", "after", "line"]) {
        const v = val(spacing, key);
        if (v !== "") out[key] = num(v);
      }
      const lr = val(spacing, "lineRule");
      if (lr) out.lineRule = lr;
    }
    if (first(pPr, "contextualSpacing")) out.contextualSpacing = true;
    if (first(pPr, "pageBreakBefore")) out.pageBreakBefore = true;
    if (first(pPr, "keepNext")) out.keepNext = true;
    return out;
  }
  function parseNumberingRef(pPr) {
    const numPr = first(pPr, "numPr");
    if (!numPr) return null;
    return { numId: val(first(numPr, "numId")) || "0", ilvl: parseInt(val(first(numPr, "ilvl")) || "0", 10) || 0 };
  }
  function parseStyles(files, root) {
    const bytes = files.get(root + "/styles.xml");
    const defaults = {
        run: { fontFamily: "Calibri", fontSizePt: 11 },
        paragraph: { after: 160, line: 259, lineRule: "auto" },
      },
      styles = {};
    if (!bytes) return { defaults, resolve: () => ({ run: {}, paragraph: {} }) };
    const doc = xml(bytes),
      docDefaults = first(doc, "docDefaults");
    if (docDefaults) {
      defaults.run = merge(defaults.run, parseRunProps(first(first(docDefaults, "rPrDefault"), "rPr")));
      defaults.paragraph = merge(
        defaults.paragraph,
        parseParagraphProps(first(first(docDefaults, "pPrDefault"), "pPr")),
      );
    }
    all(doc, "style").forEach((s) => {
      if (val(s, "type") !== "paragraph") return;
      const id = val(s, "styleId");
      if (!id) return;
      styles[id] = {
        id,
        name: val(first(s, "name")),
        basedOn: val(first(s, "basedOn")),
        run: parseRunProps(first(s, "rPr")),
        paragraph: parseParagraphProps(first(s, "pPr")),
        numbering: parseNumberingRef(first(s, "pPr")),
      };
    });
    const cache = {};
    function resolve(id, seen) {
      if (!id || !styles[id]) return { run: {}, paragraph: {}, name: "", numbering: null };
      if (cache[id]) return cache[id];
      seen = seen || new Set();
      if (seen.has(id))
        return { run: {}, paragraph: {}, name: styles[id].name || "", numbering: styles[id].numbering || null };
      seen.add(id);
      const own = styles[id],
        base = resolve(own.basedOn, seen);
      return (cache[id] = {
        run: merge(base.run, own.run),
        paragraph: merge(base.paragraph, own.paragraph),
        name: own.name || base.name || "",
        numbering: own.numbering || base.numbering || null,
      });
    }
    return { defaults, resolve };
  }
  function safeFont(value) {
    return String(value || "")
      .replace(/[\\"'<>;{}]/g, "")
      .slice(0, 120);
  }
  function cssRun(props) {
    let css = "";
    if (props.fontFamily) css += "font-family:'" + safeFont(props.fontFamily) + "',Arial,sans-serif;";
    if (props.fontSizePt) css += "font-size:" + props.fontSizePt + "pt;";
    if (props.bold) css += "font-weight:700;";
    if (props.italic) css += "font-style:italic;";
    if (props.underline) css += "text-decoration:underline;";
    if (props.color) css += "color:" + props.color + ";";
    return css;
  }
  function cssParagraph(props, baseRun) {
    let css = cssRun(baseRun);
    if (props.alignment === "center") css += "text-align:center;";
    else if (props.alignment === "right") css += "text-align:right;";
    else if (props.alignment === "both" || props.alignment === "justify") css += "text-align:justify;";
    if (Number.isFinite(props.left) && props.left) css += "margin-left:" + props.left / 20 + "pt;";
    if (Number.isFinite(props.right) && props.right) css += "margin-right:" + props.right / 20 + "pt;";
    if (Number.isFinite(props.firstLine) && props.firstLine) css += "text-indent:" + props.firstLine / 20 + "pt;";
    else if (Number.isFinite(props.hanging) && props.hanging) css += "text-indent:-" + props.hanging / 20 + "pt;";
    const before = Number.isFinite(props.before) ? props.before : 0;
    const after = props.contextualSpacing ? 0 : Number.isFinite(props.after) ? props.after : 0;
    css += "margin-top:" + before / 20 + "pt;margin-bottom:" + after / 20 + "pt;";
    if (Number.isFinite(props.line) && props.line > 0) {
      if (props.lineRule === "exact" || props.lineRule === "atLeast") css += "line-height:" + props.line / 20 + "pt;";
      else css += "line-height:" + props.line / 240 + ";";
    }
    return css;
  }
  function packagePart(files, standardPath, legacyPath) {
    return files.get(standardPath) || files.get(legacyPath) || null;
  }
  function normalizeBullet(text, font) {
    const t = String(text || "");
    const cp = t.codePointAt(0) || 0;
    if (cp === 0xf0b7 || t === "") return "•";
    if (cp === 0xf0a7 || t === "") return "▪";
    if (t === "o" && /courier/i.test(font || "")) return "○";
    return t || "•";
  }
  function parseNumbering(files, root) {
    const bytes = packagePart(
      files,
      root + "/numbering.xml",
      root === "word" ? "documents/numbering.xml" : "word/numbering.xml",
    );
    if (!bytes) return {};
    const doc = xml(bytes),
      abstract = {},
      out = {};
    all(doc, "abstractNum").forEach((a) => {
      const id = val(a, "abstractNumId") || "0";
      abstract[id] = {};
      all(a, "lvl").forEach((l) => {
        const ilvl = parseInt(val(l, "ilvl") || "0", 10) || 0,
          fmtEl = first(l, "numFmt"),
          txtEl = first(l, "lvlText"),
          pPr = first(l, "pPr"),
          ind = first(pPr, "ind"),
          rPr = first(l, "rPr"),
          fonts = first(rPr, "rFonts");
        const font = fonts ? val(fonts, "ascii") || val(fonts, "hAnsi") : "";
        const fmt = fmtEl ? val(fmtEl) || "decimal" : "decimal";
        let text = txtEl ? val(txtEl) || "%1." : "%1.";
        if (fmt === "bullet") text = normalizeBullet(text, font);
        abstract[id][ilvl] = {
          fmt,
          text,
          font,
          left: ind ? num(val(ind, "left"), NaN) : NaN,
          hanging: ind ? num(val(ind, "hanging"), NaN) : NaN,
          start: num(val(first(l, "start")), 1),
        };
      });
    });
    all(doc, "num").forEach((n) => {
      const id = val(n, "numId") || "0",
        a = first(n, "abstractNumId"),
        aid = a ? val(a) || "0" : "0";
      out[id] = abstract[aid] || {};
    });
    return out;
  }
  function alpha(n, upper) {
    let x = n,
      s = "";
    while (x > 0) {
      x--;
      s = String.fromCharCode((upper ? 65 : 97) + (x % 26)) + s;
      x = Math.floor(x / 26);
    }
    return s;
  }
  function roman(n) {
    const pairs = [
      [1000, "M"],
      [900, "CM"],
      [500, "D"],
      [400, "CD"],
      [100, "C"],
      [90, "XC"],
      [50, "L"],
      [40, "XL"],
      [10, "X"],
      [9, "IX"],
      [5, "V"],
      [4, "IV"],
      [1, "I"],
    ];
    let out = "";
    for (const [v, s] of pairs)
      while (n >= v) {
        out += s;
        n -= v;
      }
    return out;
  }
  function listLabel(info, counters) {
    const key = info.numId + ":" + info.ilvl,
      c = (counters[key] || (info.start || 1) - 1) + 1;
    counters[key] = c;
    Object.keys(counters).forEach((k) => {
      const parts = k.split(":");
      if (parts[0] === String(info.numId) && Number(parts[1]) > info.ilvl) delete counters[k];
    });
    if (info.fmt === "bullet") return info.text || "•";
    let value = String(c);
    if (info.fmt === "upperLetter") value = alpha(c, true);
    else if (info.fmt === "lowerLetter") value = alpha(c, false);
    else if (info.fmt === "upperRoman") value = roman(c);
    else if (info.fmt === "lowerRoman") value = roman(c).toLowerCase();
    return String(info.text || "%1.").replace(/%\d+/g, value);
  }

  NS.DocxStyles = Object.freeze({
    parseParagraphProps,
    parseRunProps,
    parseNumberingRef,
    cssParagraph,
    cssRun,
    listLabel,
    parseStyles,
    parseNumbering,
  });
})(globalThis);
