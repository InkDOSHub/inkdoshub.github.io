// Text of a .pptx shape: paragraphs, runs, spacing, bullets and the settings of the text box.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { child, attr, num, ownAttr, bool, first, kids } = NS.PptxXml;
  const { directSolidFill, colorFrom } = NS.PptxColors;

  function bodyInfo(txBody, fallback = {}) {
    const b = txBody ? child(txBody, "bodyPr") : null,
      norm = b ? child(b, "normAutofit") : null;
    let autoFit = fallback.autoFit || "none",
      autoFitScale = Number(fallback.autoFitScale) || 1,
      lineReduction = Number(fallback.autoFitLineReduction) || 0;
    if (b && child(b, "spAutoFit")) {
      autoFit = "shape";
      autoFitScale = 1;
    } else if (norm) {
      const scale = attr(norm, "fontScale", null);
      autoFit = "normal";
      autoFitScale = Math.max(0.35, Math.min(1.5, scale == null ? 1 : num(scale, 100000) / 100000));
      lineReduction = Math.max(0, Math.min(0.8, num(attr(norm, "lnSpcReduction", null), 0) / 100000));
    } else if (b && child(b, "noAutofit")) {
      autoFit = "none";
      autoFitScale = 1;
    }
    const anchor = ownAttr(b, "anchor"),
      wrap = ownAttr(b, "wrap");
    return {
      verticalAlign: anchor
        ? { ctr: "middle", b: "bottom", t: "top" }[anchor] || fallback.verticalAlign || "top"
        : fallback.verticalAlign || "top",
      marginLeftEmu: ownAttr(b, "lIns") != null ? num(attr(b, "lIns"), 91440) : (fallback.marginLeftEmu ?? 91440),
      marginRightEmu: ownAttr(b, "rIns") != null ? num(attr(b, "rIns"), 91440) : (fallback.marginRightEmu ?? 91440),
      marginTopEmu: ownAttr(b, "tIns") != null ? num(attr(b, "tIns"), 45720) : (fallback.marginTopEmu ?? 45720),
      marginBottomEmu: ownAttr(b, "bIns") != null ? num(attr(b, "bIns"), 45720) : (fallback.marginBottomEmu ?? 45720),
      wrap: wrap != null ? (wrap === "none" ? "none" : "square") : fallback.wrap || "square",
      autoFit,
      autoFitScale,
      ...(lineReduction ? { autoFitLineReduction: lineReduction } : {}),
      ...(textDir(ownAttr(b, "vert"), fallback.textDirection)
        ? { textDirection: textDir(ownAttr(b, "vert"), fallback.textDirection) }
        : {}),
    };
  }
  // bodyPr@vert: rotated (vert, vert270, East Asian) or stacked (wordArtVert) text flow; 'horz' resets an inherited one.
  function textDir(v, fallback) {
    if (v == null) return fallback === UNSET ? null : fallback || null;
    return (
      {
        vert: "vert",
        vert270: "vert270",
        wordArtVert: "wordArtVert",
        wordArtVertRtl: "wordArtVert",
        eaVert: "eaVert",
        mongolianVert: "eaVert",
      }[v] || null
    );
  }
  // Space before/after: points as given; a percentage is a fraction of one line (largest run size x 1.2), unclamped.
  function paraSpacePt(sp, runs) {
    if (!sp) return 0;
    if (sp.pt != null) return sp.pt;
    const size = Math.max(0, ...runs.map((r) => Number(r.fontSizePt) || 0)) || 18;
    return Math.max(0, (sp.rawRatio ?? sp.ratio ?? 0) * size * 1.2);
  }
  function spacingOf(node, name) {
    const h = node ? child(node, name) : null;
    if (!h) return null;
    const pct = child(h, "spcPct");
    if (pct)
      return {
        ratio: Math.max(0.2, Math.min(4, num(attr(pct, "val"), 100000) / 100000)),
        rawRatio: Math.max(0, Math.min(4, num(attr(pct, "val"), 0) / 100000)),
        pt: null,
      };
    const pts = child(h, "spcPts");
    if (pts) return { ratio: null, pt: Math.max(0, num(attr(pts, "val"), 0) / 100) };
    return null;
  }
  function styleColor(rPr, def, theme, map, fallback) {
    return directSolidFill(rPr, theme, map) || directSolidFill(def, theme, map) || fallback.color || null;
  }
  function runStyle(rPr, def, theme, map, fallback = {}) {
    const pick = (n) => {
      const a = attr(rPr, n, null);
      if (a != null) return a;
      const d = attr(def, n, null);
      return d != null ? d : null;
    };
    let family = null;
    const latin = rPr ? child(rPr, "latin") : null,
      defLatin = def ? child(def, "latin") : null;
    family = attr(latin, "typeface", attr(defLatin, "typeface", null));
    if (family === "+mj-lt") family = theme?.major;
    if (family === "+mn-lt") family = theme?.minor;
    if (!family) family = fallback.fontFamily || null;
    const sz = pick("sz"),
      b = pick("b"),
      i = pick("i"),
      u = pick("u"),
      spc = pick("spc");
    return {
      caps: pick("cap") === "all" || (pick("cap") == null && !!fallback.caps),
      fontSizePt: Math.max(5, Math.min(144, sz != null ? num(sz, 2400) / 100 : Number(fallback.fontSizePt) || 24)),
      bold: b != null ? bool(b) : !!fallback.bold,
      italic: i != null ? bool(i) : !!fallback.italic,
      underline: u != null ? !["none", "0", null].includes(u) : !!fallback.underline,
      color: styleColor(rPr, def, theme, map, fallback),
      fontFamily: family,
      charSpacingPt: spc != null ? num(spc, 0) / 100 : Number(fallback.charSpacingPt) || 0,
      ...((rPr && first(rPr, "outerShdw")) || (def && first(def, "outerShdw")) || fallback.shadow
        ? { shadow: true }
        : {}),
    };
  }
  function mergeDefRPr(nodes) {
    if (!nodes.length) return null;
    if (nodes.length === 1) return nodes[0];
    const doc = nodes[0].ownerDocument,
      el = doc.createElementNS(nodes[0].namespaceURI, nodes[0].nodeName);
    for (const n of [...nodes].reverse()) {
      for (const a of [...n.attributes]) el.setAttribute(a.name, a.value);
      for (const c of [...n.children]) {
        for (const old of [...el.children]) if (old.localName === c.localName) old.remove();
        el.appendChild(c.cloneNode(true));
      }
    }
    return el;
  }
  function paragraphsOf(txBody, fallback = {}, theme, map) {
    const out = [];
    if (!txBody) return out;
    const listStyle = child(txBody, "lstStyle");
    for (const p of kids(txBody, "p")) {
      const pPr = child(p, "pPr"),
        lvl = Math.max(0, Math.min(8, num(attr(pPr, "lvl"), 0))),
        levels = [listStyle, ...(fallback.lstChain || [])]
          .map((ls) => (ls ? child(ls, `lvl${lvl + 1}pPr`) : null))
          .filter(Boolean),
        lvlPr = levels[0] || null,
        firstAttr = (name) => {
          const own = attr(pPr, name, null);
          if (own != null) return own;
          for (const n of levels) {
            const v = attr(n, name, null);
            if (v != null) return v;
          }
          return null;
        },
        firstSpacing = (name) => spacingOf(pPr, name) || levels.map((n) => spacingOf(n, name)).find(Boolean) || null,
        def = mergeDefRPr([child(pPr, "defRPr"), ...levels.map((n) => child(n, "defRPr"))].filter(Boolean));
      const align =
        { ctr: "center", r: "right", just: "justify", dist: "justify", l: "left" }[firstAttr("algn")] ||
        fallback.align ||
        "left";
      let bullet = null,
        autoNumber = null;
      for (const n of [pPr, ...levels]) {
        if (!n) continue;
        if (child(n, "buNone")) break;
        if (child(n, "buBlip")) {
          bullet = "•";
          break;
        }
        const bu = child(n, "buChar");
        if (bu) {
          const bf = [pPr, ...levels].map((x) => x && child(x, "buFont")).find(Boolean);
          bullet = symbolBullet(bf && attr(bf, "typeface", ""), attr(bu, "char", "•"));
          break;
        }
        if (child(n, "buAutoNum")) {
          const an = child(n, "buAutoNum");
          bullet = "•";
          autoNumber = { type: attr(an, "type", "arabicPeriod"), startAt: num(attr(an, "startAt"), 1) };
          break;
        }
      }
      const line = firstSpacing("lnSpc"),
        before = firstSpacing("spcBef"),
        after = firstSpacing("spcAft"),
        buClr = [pPr, ...levels].map((x) => x && (child(x, "buClrTx") ? "tx" : child(x, "buClr"))).find(Boolean),
        bulletColor = buClr && buClr !== "tx" ? colorFrom(buClr, theme, map) : null,
        buSz = [pPr, ...levels].map((x) => x && child(x, "buSzPct")).find(Boolean),
        bulletSizePct = buSz ? num(attr(buSz, "val"), 100000) / 1000 : null;
      const runs = [];
      for (const n of [...p.children]) {
        if (n.localName === "r" || n.localName === "fld") {
          const rPr = child(n, "rPr"),
            t = child(n, "t");
          if (t) {
            const st = runStyle(rPr, def, theme, map, fallback);
            runs.push({ text: t.textContent || "", ...st });
          }
        } else if (n.localName === "br") {
          const st = runStyle(child(n, "rPr"), def, theme, map, fallback);
          runs.push({ text: "\n", ...st });
        }
      }
      if (!runs.length) {
        const st = runStyle(null, def, theme, map, fallback);
        runs.push({ text: "", ...st });
      }
      if (!runs.some((r) => r.text && r.text !== "\n")) bullet = null;
      const marL = firstAttr("marL"),
        ind = firstAttr("indent");
      out.push({
        align,
        level: lvl,
        bullet,
        ...(autoNumber ? { autoNumber } : {}),
        ...(bullet && bulletColor ? { bulletColor } : {}),
        ...(bullet && bulletSizePct && bulletSizePct !== 100 ? { bulletSizePct } : {}),
        ...(marL != null || ind != null ? { marginLeftPt: num(marL, 0) / 12700, indentPt: num(ind, 0) / 12700 } : {}),
        lineSpacing: line?.ratio || 1,
        lineSpacingPt: line?.pt ?? null,
        spaceBeforePt: paraSpacePt(before, runs),
        spaceAfterPt: paraSpacePt(after, runs),
        runs,
      });
    }
    return out;
  }
  // Body properties a template declares itself (unset ones stay undefined so the next level - master - supplies them).
  const UNSET = "\u0000unset";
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

  NS.PptxText = Object.freeze({ bodyInfo, UNSET, paragraphsOf });
})(globalThis);
