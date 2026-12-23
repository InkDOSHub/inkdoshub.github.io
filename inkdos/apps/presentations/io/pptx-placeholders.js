// What a placeholder of a .pptx slide takes over from its layout and master.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { xfrmValues, directXfrm, child, first, kids } = NS.PptxXml;
  const { placeholder, phKeys } = NS.PptxShapes;
  const { bodyInfo, UNSET, paragraphsOf } = NS.PptxText;

  // Placeholder text inherits per level: shape lstStyle → layout placeholder → master placeholder → master txStyles.
  function lstChainFor(ph, layoutMap, masterMap) {
    const out = [];
    if (ph)
      for (const m of [layoutMap, masterMap]) {
        const t = inheritedFor(ph, m);
        if (t?.lst) out.push(t.lst);
      }
    const ts = masterMap?.txStyles,
      st =
        !ph || ["dt", "ftr", "sldNum", "hdr"].includes(ph.type)
          ? ts?.other
          : ["title", "ctrTitle"].includes(ph.type)
            ? ts?.title
            : ts?.body;
    if (st) out.push(st);
    return out;
  }
  function ownBodyInfo(tx) {
    const b = bodyInfo(tx, {
        verticalAlign: UNSET,
        marginLeftEmu: UNSET,
        marginRightEmu: UNSET,
        marginTopEmu: UNSET,
        marginBottomEmu: UNSET,
        wrap: UNSET,
        autoFit: UNSET,
        textDirection: UNSET,
      }),
      out = {};
    for (const [k, v] of Object.entries(b)) if (v !== UNSET) out[k] = v;
    if (b.autoFit === UNSET) delete out.autoFitScale;
    return out;
  }
  const INHERITED_BOX = [
    "x",
    "verticalAlign",
    "marginLeftEmu",
    "marginRightEmu",
    "marginTopEmu",
    "marginBottomEmu",
    "wrap",
    "autoFit",
    "autoFitScale",
    "textDirection",
  ];
  function templateFromShape(sp, w, h, i, theme, map) {
    const ph = placeholder(sp),
      x = xfrmValues(directXfrm(sp)),
      tx = child(sp, "txBody"),
      pars = paragraphsOf(tx, {}, theme, map),
      flat = pars.flatMap((p) => p.runs),
      r0 = flat[0] || {};
    return {
      ph,
      lst: tx ? child(tx, "lstStyle") : null,
      x: x || null,
      fontSizePt: r0.fontSizePt || 24,
      bold: !!r0.bold,
      italic: !!r0.italic,
      underline: !!r0.underline,
      align: pars[0]?.align || "left",
      color: r0.color || null,
      fontFamily: r0.fontFamily || null,
      charSpacingPt: Number(r0.charSpacingPt) || 0,
      ...ownBodyInfo(tx),
    };
  }
  function buildPlaceholderMap(doc, w, h, theme, map) {
    const result = new Map(),
      tree = first(doc, "spTree");
    if (!tree) return result;
    let i = 0;
    for (const sp of kids(tree, "sp")) {
      const t = templateFromShape(sp, w, h, i++, theme, map);
      if (!t.ph) continue;
      for (const k of phKeys(t.ph)) if (!result.has(k)) result.set(k, t);
    }
    return result;
  }
  function inheritedFor(ph, ...maps) {
    const found = [];
    for (const map of maps) {
      for (const k of phKeys(ph)) {
        const v = map?.get(k);
        if (v) {
          found.push(v);
          break;
        }
      }
    }
    if (!found.length) return null;
    const out = { ...found[0] };
    for (const k of INHERITED_BOX)
      if (out[k] == null)
        for (const t of found.slice(1))
          if (t[k] != null) {
            out[k] = t[k];
            break;
          }
    return out;
  }

  NS.PptxPlaceholders = Object.freeze({ inheritedFor, lstChainFor, buildPlaceholderMap });
})(globalThis);
