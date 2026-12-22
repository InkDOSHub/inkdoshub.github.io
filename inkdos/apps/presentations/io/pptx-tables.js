// Tables of a .pptx slide.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const M = () => NS.PresentationModel;
  const { child, num, attr, bool, kids, xfrmValues } = NS.PptxXml;
  const { directSolidFill, solidFill } = NS.PptxColors;
  const { applyTransform, sourceShapeId } = NS.PptxShapes;
  const { paragraphsOf } = NS.PptxText;

  function tableLineInfo(tcPr, name, theme, map) {
    const ln = tcPr ? child(tcPr, name) : null;
    if (!ln || child(ln, "noFill")) return null;
    const color = directSolidFill(ln, theme, map) || solidFill(ln, theme, map);
    return color ? { color, widthEmu: num(attr(ln, "w"), 12700) } : null;
  }
  function tableCellOf(tc, theme, map) {
    const tx = child(tc, "txBody"),
      tcPr = child(tc, "tcPr"),
      body = tx ? child(tx, "bodyPr") : null,
      paragraphs = paragraphsOf(tx, {}, theme, map),
      anchor = attr(tcPr, "anchor", attr(body, "anchor", null));
    return {
      text: M().plainText(paragraphs),
      paragraphs,
      fill: directSolidFill(tcPr, theme, map),
      borders: {
        left: tableLineInfo(tcPr, "lnL", theme, map),
        right: tableLineInfo(tcPr, "lnR", theme, map),
        top: tableLineInfo(tcPr, "lnT", theme, map),
        bottom: tableLineInfo(tcPr, "lnB", theme, map),
      },
      verticalAlign: { ctr: "middle", b: "bottom", t: "top" }[anchor] || "middle",
      marginLeftEmu: num(attr(tcPr, "marL"), 91440),
      marginRightEmu: num(attr(tcPr, "marR"), 91440),
      marginTopEmu: num(attr(tcPr, "marT"), 45720),
      marginBottomEmu: num(attr(tcPr, "marB"), 45720),
      colSpan: Math.max(1, num(attr(tc, "gridSpan"), 1)),
      rowSpan: Math.max(1, num(attr(tc, "rowSpan"), 1)),
      hMerge: bool(attr(tc, "hMerge")),
      vMerge: bool(attr(tc, "vMerge")),
    };
  }
  function tableFromGraphicFrame(frame, w, h, theme, map, sourcePart, tr) {
    const graphic = child(frame, "graphic"),
      data = graphic ? child(graphic, "graphicData") : null,
      tbl = data ? child(data, "tbl") : null;
    if (!tbl) return null;
    const grid = child(tbl, "tblGrid"),
      columns = grid ? kids(grid, "gridCol").map((c) => Math.max(1, num(attr(c, "w"), 1))) : [],
      rows = kids(tbl, "tr").map((r) => ({
        heightEmu: Math.max(1, num(attr(r, "h"), 1)),
        cells: kids(r, "tc").map((c) => tableCellOf(c, theme, map)),
      })),
      naturalW = columns.reduce((a, b) => a + b, 0),
      naturalH = rows.reduce((a, r) => a + r.heightEmu, 0),
      raw = xfrmValues(child(frame, "xfrm")) || { x: 0, y: 0, w: naturalW || w * 0.5, h: naturalH || h * 0.4, rot: 0 },
      g = applyTransform(raw, tr),
      tblPr = child(tbl, "tblPr"),
      styleNode = tblPr ? child(tblPr, "tableStyleId") : null;
    return M().tableObject({
      x: g.x,
      y: g.y,
      w: g.w,
      h: g.h,
      rotation: g.rot || 0,
      columns,
      rows,
      styleId: String(styleNode?.textContent || "").trim(),
      sourceRef: { slidePart: sourcePart, shapeId: String(sourceShapeId(frame) || ""), kind: "table" },
      importedUnmapped: true,
      pptP2Imported: true,
    });
  }

  NS.PptxTables = Object.freeze({ tableFromGraphicFrame });
})(globalThis);
