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
  async function parseTree(
    zip,
    tree,
    rels,
    w,
    h,
    theme,
    map,
    layoutMap,
    masterMap,
    compat,
    sourcePart,
    tr = null,
    counter = { n: 0 },
  ) {
    const objects = [];
    let fallback = 0;
    for (const node of [...tree.children]) {
      if (counter.n++ > MAX_OBJECTS) {
        compat.push("Object budget reached; remaining slide objects were skipped.");
        break;
      }
      if (node.localName === "sp" || node.localName === "cxnSp") {
        const connector = node.localName === "cxnSp",
          xf = directXfrm(node),
          template = /slideLayouts|slideMasters/.test(String(sourcePart || ""));
        const ph = placeholder(node),
          inherit = inheritedFor(ph, layoutMap, masterMap),
          own = xfrmValues(directXfrm(node)),
          d = inherit?.x || defaultBox(ph?.type || "body", w, h, fallback++),
          g = applyTransform(own || d, tr),
          tx = child(node, "txBody"),
          pars = paragraphsOf(tx, { ...(inherit || {}), lstChain: lstChainFor(ph, layoutMap, masterMap) }, theme, map),
          text = M().plainText(pars),
          spPr = child(node, "spPr"),
          fill = solidFill(spPr, theme, map),
          line = lineInfo(spPr, theme, map);
        if (text || ph) {
          // A text box filled with a picture (equations saved as pictures, picture-filled callouts): the picture
          // is drawn behind the text.
          const pictureFill = await textureFill(zip, spPr, rels, g);
          if (pictureFill)
            objects.push(
              M().shapeObject({
                x: g.x,
                y: g.y,
                w: g.w,
                h: g.h,
                rotation: g.rot || 0,
                shapeType: "rect",
                fill: null,
                line: null,
                fillImage: pictureFill,
              }),
            );
          const firstRun = pars.flatMap((p) => p.runs)[0] || {};
          const obj = M().textObject({
            x: g.x,
            y: g.y,
            w: g.w,
            h: g.h,
            rotation: g.rot || 0,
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
          {
            const prst = shapeName(node),
              cust = customGeometryOf(spPr);
            if ((cust || (prst !== "rect" && prst !== "line")) && (fill || line) && !ph)
              obj.geometry = { shapeType: cust ? "custom" : prst, customPath: cust };
          }
          obj.sourceSignature = M().textSignature(obj);
          objects.push(obj);
        } else {
          const eff = connector ? {} : fillEffects(spPr, theme, map),
            shapeFill = connector ? null : fill || (eff.fillGradient ? eff.fillGradient.stops[0].color : null);
          const cust = connector ? null : customGeometryOf(spPr),
            fillImage = connector ? null : await textureFill(zip, spPr, rels, g);
          if (shapeFill || line || fillImage)
            objects.push(
              M().shapeObject({
                x: g.x,
                y: g.y,
                w: g.w,
                h: g.h,
                rotation: g.rot || 0,
                shapeType: cust
                  ? "custom"
                  : connector && shapeName(node) === "straightConnector1"
                    ? "line"
                    : shapeName(node),
                customPath: cust,
                ...eff,
                ...(fillImage ? { fillImage } : {}),
                fill: shapeFill,
                line,
                opacity: shapeOpacity(spPr),
                flipH: attr(xf, "flipH") === "1",
                flipV: attr(xf, "flipV") === "1",
              }),
            );
        }
      } else if (node.localName === "pic") {
        const x = applyTransform(xfrmValues(directXfrm(node)) || defaultBox("body", w, h, fallback++), tr),
          blip = first(node, "blip"),
          id = rid(blip),
          rel = rels.get(id);
        if (rel && !rel.external) {
          const data = await imageData(zip, rel.target);
          if (data)
            objects.push(
              M().imageObject({
                x: x.x,
                y: x.y,
                w: x.w,
                h: x.h,
                rotation: x.rot || 0,
                src: data.src,
                mime: data.mime,
                crop: cropOf(node),
              }),
            );
          else compat.push(`Image ${rel.target} could not be previewed.`);
        }
      } else if (node.localName === "grpSp") {
        const nested = await parseTree(
          zip,
          node,
          rels,
          w,
          h,
          theme,
          map,
          layoutMap,
          masterMap,
          compat,
          sourcePart,
          groupTransform(node, tr),
          counter,
        );
        objects.push(...nested);
      } else if (node.localName === "AlternateContent") {
        // Markup-compatibility block: the fallback (usually a picture of an equation, 3-D model or newer
        // object) is what this renderer can show; without one, the first choice is used.
        const branch = child(node, "Fallback") || child(node, "Choice");
        if (branch) {
          const nested = await parseTree(
            zip,
            branch,
            rels,
            w,
            h,
            theme,
            map,
            layoutMap,
            masterMap,
            compat,
            sourcePart,
            tr,
            counter,
          );
          objects.push(...nested);
        }
      } else if (node.localName === "graphicFrame") {
        const table = tableFromGraphicFrame(node, w, h, theme, map, sourcePart, tr);
        if (table) objects.push(table);
        else
          compat.push(
            "A table/chart/SmartArt object is preserved in the source package but not fully rendered in this preview.",
          );
      }
    }
    return objects;
  }

  NS.PptxTree = Object.freeze({ parseTree });
})(globalThis);
