// Turns the shape tree of a .pptx slide into the objects of the presentation model.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const M = () => NS.PresentationModel;
  const { directXfrm, xfrmValues, child, attr, first, rid } = NS.PptxXml;
  const { solidFill, lineInfo, fillEffects } = NS.PptxColors;
  const {
    placeholder,
    defaultBox,
    applyTransform,
    shapeOpacity,
    sourceShapeId,
    shapeName,
    customGeometryOf,
    cropOf,
    groupTransform,
  } = NS.PptxShapes;
  const { paragraphsOf, bodyInfo } = NS.PptxText;
  const { inheritedFor, lstChainFor } = NS.PptxPlaceholders;
  const { textureFill, imageData } = NS.PptxPictures;
  const { tableFromGraphicFrame } = NS.PptxTables;

  const MAX_OBJECTS = Infinity;
  const boxOf = (g) => ({ x: g.x, y: g.y, w: g.w, h: g.h, rotation: g.rot || 0 });
  // slide: what is the same for every object of a slide (see parseTree). level: the group it is in, with "transform", how the
  // group moves its objects, and "fallback", how many objects without a place it already has.
  async function textObjects(node, shape, slide) {
    const { zip, rels, theme, map, sourcePart } = slide,
      { ph, inherit, g, tx, pars, text, spPr, fill, line } = shape,
      objects = [];
    // A text box filled with a picture (equations saved as pictures, picture-filled callouts): the picture
    // is drawn behind the text.
    const pictureFill = await textureFill(zip, spPr, rels, g);
    if (pictureFill)
      objects.push(M().shapeObject({ ...boxOf(g), shapeType: "rect", fill: null, line: null, fillImage: pictureFill }));
    const firstRun = pars.flatMap((p) => p.runs)[0] || {};
    const obj = M().textObject({
      ...boxOf(g),
      text,
      paragraphs: pars.length ? pars : undefined,
      fontSizePt: firstRun.fontSizePt || inherit?.fontSizePt || 24,
      bold: firstRun.bold ?? inherit?.bold,
      italic: firstRun.italic ?? inherit?.italic,
      align: pars[0]?.align || inherit?.align || "left",
      color: firstRun.color || inherit?.color || null,
      fontFamily: firstRun.fontFamily || inherit?.fontFamily || null,
      placeholder: ph?.type || null,
      placeholderIdx: ph?.idx ?? null,
      ...fillEffects(spPr, theme, map),
      fill: fill || (fillEffects(spPr, theme, map).fillGradient?.stops[0].color ?? null),
      line,
      opacity: shapeOpacity(spPr),
      richSource: "pptx",
      sourceRef: { slidePart: sourcePart, shapeId: String(sourceShapeId(node) || "") },
      ...bodyInfo(tx, inherit || {}),
    });
    const prst = shapeName(node),
      cust = customGeometryOf(spPr);
    if ((cust || (prst !== "rect" && prst !== "line")) && (fill || line) && !ph)
      obj.geometry = { shapeType: cust ? "custom" : prst, customPath: cust };
    obj.sourceSignature = M().textSignature(obj);
    objects.push(obj);
    return objects;
  }
  // A shape or a connector without text
  async function drawnObjects(node, shape, slide) {
    const { zip, rels, theme, map } = slide,
      { connector, g, spPr, fill, line } = shape,
      xf = directXfrm(node);
    const eff = connector ? {} : fillEffects(spPr, theme, map),
      shapeFill = connector ? null : fill || (eff.fillGradient ? eff.fillGradient.stops[0].color : null);
    const cust = connector ? null : customGeometryOf(spPr),
      fillImage = connector ? null : await textureFill(zip, spPr, rels, g);
    if (!shapeFill && !line && !fillImage) return [];
    const drawn = M().shapeObject({
      ...boxOf(g),
      shapeType: cust ? "custom" : connector && shapeName(node) === "straightConnector1" ? "line" : shapeName(node),
      customPath: cust,
      ...eff,
      ...(fillImage ? { fillImage } : {}),
      fill: shapeFill,
      line,
      opacity: shapeOpacity(spPr),
      flipH: attr(xf, "flipH") === "1",
      flipV: attr(xf, "flipV") === "1",
    });
    return [drawn];
  }
  async function shapeObjects(node, slide, level) {
    const { w, h, theme, map, layoutMap, masterMap } = slide,
      ph = placeholder(node),
      inherit = inheritedFor(ph, layoutMap, masterMap),
      own = xfrmValues(directXfrm(node)),
      d = inherit?.x || defaultBox(ph?.type || "body", w, h, level.fallback++),
      tx = child(node, "txBody"),
      pars = paragraphsOf(tx, { ...(inherit || {}), lstChain: lstChainFor(ph, layoutMap, masterMap) }, theme, map),
      text = M().plainText(pars),
      spPr = child(node, "spPr"),
      fill = solidFill(spPr, theme, map),
      line = lineInfo(spPr, theme, map),
      connector = node.localName === "cxnSp",
      g = applyTransform(own || d, level.transform),
      shape = { connector, ph, inherit, g, tx, pars, text, spPr, fill, line };
    return text || ph ? textObjects(node, shape, slide) : drawnObjects(node, shape, slide);
  }
  async function pictureObjects(node, slide, level) {
    const { zip, rels, w, h, compat } = slide,
      own = xfrmValues(directXfrm(node)) || defaultBox("body", w, h, level.fallback++),
      place = applyTransform(own, level.transform),
      rel = rels.get(rid(first(node, "blip")));
    if (!rel || rel.external) return [];
    const data = await imageData(zip, rel.target);
    if (!data) {
      compat.push(`Image ${rel.target} could not be previewed.`);
      return [];
    }
    return [M().imageObject({ ...boxOf(place), src: data.src, mime: data.mime, crop: cropOf(node) })];
  }
  async function tableObjects(node, slide, level) {
    const { w, h, theme, map, sourcePart, compat } = slide,
      table = tableFromGraphicFrame(node, w, h, theme, map, sourcePart, level.transform);
    if (table) return [table];
    compat.push(
      "A table/chart/SmartArt object is preserved in the source package but not fully rendered in this preview.",
    );
    return [];
  }
  // Markup-compatibility block: the fallback (usually a picture of an equation, 3-D model or newer
  // object) is what this renderer can show; without one, the first choice is used.
  async function alternativeObjects(node, slide, level) {
    const branch = child(node, "Fallback") || child(node, "Choice");
    return branch ? readTree(branch, slide, level.transform) : [];
  }
  const NODES = {
    sp: shapeObjects,
    cxnSp: shapeObjects,
    pic: pictureObjects,
    grpSp: (node, slide, level) => readTree(node, slide, groupTransform(node, level.transform)),
    AlternateContent: alternativeObjects,
    graphicFrame: tableObjects,
  };
  async function readTree(tree, slide, transform) {
    const objects = [],
      level = { transform, fallback: 0 };
    for (const node of [...tree.children]) {
      if (slide.count++ > MAX_OBJECTS) {
        slide.compat.push("Object budget reached; remaining slide objects were skipped.");
        break;
      }
      const read = Object.hasOwn(NODES, node.localName) ? NODES[node.localName] : null;
      if (read) objects.push(...(await read(node, slide, level)));
    }
    return objects;
  }
  // tree: the element with the shapes. w, h: size of the slide. map: names of the colours of the theme. layoutMap, masterMap:
  // placeholders of the layout and of the master. compat: list that receives what could not be shown.
  function parseTree(zip, tree, rels, w, h, theme, map, layoutMap, masterMap, compat, sourcePart) {
    const slide = { zip, rels, w, h, theme, map, layoutMap, masterMap, compat, sourcePart, count: 0 };
    return readTree(tree, slide, null);
  }

  NS.PptxTree = Object.freeze({ parseTree });
})(globalThis);
