// Saves changes into the .pptx file that was opened, touching only what the person changed.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const {
    parseXml,
    findShape,
    child,
    rewriteTextBody,
    findGraphicFrame,
    kids,
    rewriteCellPlainText,
    all,
    maxShapeId,
    makeInsertedShape,
  } = NS.PptxTextRewrite;
  const { tablePlansForSlide, cloneJson, cellText } = NS.PptxTableChanges;
  const { applyDomStructureOps, syncDomTableDimensions } = NS.PptxTableXml;
  function assertStructure(session) {
    const expected = session.sourceSlideParts || [];
    if (session.sourceKind !== "pptx" || !session.sourceBytes?.length)
      throw new Error("An imported PPTX source package is required.");
    if (session.slides.length !== expected.length)
      throw new Error(
        "Save Copy is blocked because the imported slide set changed. Undo slide insertion, deletion or duplication first.",
      );
    const actual = session.slides.map((s) => s.sourcePart || "");
    if (actual.some((p, i) => !p || p !== expected[i]) || new Set(actual).size !== actual.length)
      throw new Error("Save Copy is blocked because imported slide order/identity changed.");
    return actual;
  }
  async function inventory(zip) {
    return Object.keys(zip.files)
      .filter((name) => !zip.files[name].dir)
      .sort();
  }
  async function validateOutput(sourceZip, bytes, modifiedParts) {
    const out = await global.JSZip.loadAsync(bytes, { checkCRC32: true, createFolders: false });
    const a = await inventory(sourceZip),
      b = await inventory(out);
    if (JSON.stringify(a) !== JSON.stringify(b))
      throw new Error("Preservation validation failed: package part inventory changed.");
    for (const part of modifiedParts) {
      const z = out.file(part);
      if (!z) throw new Error(`Preservation validation failed: ${part} is missing.`);
      parseXml(await z.async("text"), part);
    }
    return { parts: a.length };
  }
  // One function per kind of change of a slide. "receipt" receives what was changed: modifiedObjects and insertedMappings.
  function writeChangedTexts(doc, changed, part, { modifiedObjects }) {
    for (const o of changed) {
      const shape = findShape(doc, o.sourceRef.shapeId);
      if (!shape) throw new Error(`Edited text box ${o.sourceRef.shapeId} could not be matched to ${part}.`);
      const tx = child(shape, "txBody");
      if (!tx) throw new Error(`Edited object ${o.sourceRef.shapeId} is not a writable text box.`);
      rewriteTextBody(doc, tx, o);
      modifiedObjects.push({
        slidePart: part,
        objectId: o.id,
        shapeId: String(o.sourceRef.shapeId),
        kind: "existing-text",
      });
    }
  }
  function writeTable(doc, plan, part, { modifiedObjects }) {
    const shapeId = String(plan.table.sourceRef.shapeId),
      frame = findGraphicFrame(doc, shapeId);
    if (!frame) throw new Error(`Edited table ${shapeId} could not be matched to ${part}.`);
    const graphic = child(frame, "graphic"),
      data = graphic ? child(graphic, "graphicData") : null,
      tbl = data ? child(data, "tbl") : null;
    if (!tbl) throw new Error(`Edited object ${shapeId} is not a writable table.`);
    if (plan.ops.length) {
      applyDomStructureOps(doc, tbl, plan.ops);
      syncDomTableDimensions(tbl, plan.table);
      modifiedObjects.push({
        slidePart: part,
        objectId: plan.table.id,
        shapeId,
        kind: "table-structure",
        operations: cloneJson(plan.ops),
      });
    }
    for (const edit of plan.textEdits) {
      const row = kids(tbl, "tr")[edit.row],
        tc = row ? kids(row, "tc")[edit.column] : null,
        tx = tc ? child(tc, "txBody") : null;
      if (!tx) throw new Error(`Edited table cell ${edit.row}:${edit.column} could not be matched to ${part}.`);
      rewriteCellPlainText(doc, tx, cellText(edit.cell));
      modifiedObjects.push({
        slidePart: part,
        objectId: plan.table.id,
        shapeId,
        row: edit.row,
        column: edit.column,
        kind: "existing-table-cell",
      });
    }
  }
  function writeNewTexts(doc, inserted, slide, part, { modifiedObjects, insertedMappings }) {
    const tree = all(doc, "spTree")[0];
    if (inserted.length && !tree) throw new Error(`Slide tree is missing in ${part}.`);
    let next = maxShapeId(doc) + 1;
    for (const o of inserted) {
      const shapeId = next++;
      const sp = makeInsertedShape(doc, o, shapeId, `InkDOS Text Box ${shapeId}`);
      const ext = kids(tree, "extLst")[0] || null;
      tree.insertBefore(sp, ext);
      insertedMappings.push({ slideId: slide.id, objectId: o.id, slidePart: part, shapeId });
      modifiedObjects.push({ slidePart: part, objectId: o.id, shapeId: String(shapeId), kind: "inserted-text" });
    }
  }
  async function build(session) {
    if (!global.JSZip) throw new Error("Private PPTX ZIP engine is unavailable.");
    const parts = assertStructure(session),
      sourceZip = await global.JSZip.loadAsync(session.sourceBytes, { checkCRC32: true, createFolders: false });
    const modifiedParts = new Set(),
      receipt = { modifiedObjects: [], insertedMappings: [] };
    for (let i = 0; i < session.slides.length; i++) {
      const slide = session.slides[i],
        part = parts[i],
        z = sourceZip.file(part);
      if (!z) throw new Error(`Source slide part is missing: ${part}`);
      const changed = (slide.objects || []).filter(
        (o) =>
          o.type === "text" &&
          o.sourceRef &&
          o.sourceRef.slidePart === part &&
          o.sourceSignature !== NS.PresentationModel.textSignature(o),
      );
      const inserted = (slide.objects || []).filter((o) => o.type === "text" && !o.sourceRef);
      const tablePlans = tablePlansForSlide(session, slide, part),
        tableChanged = tablePlans.some((plan) => plan.ops.length || plan.textEdits.length);
      if (!changed.length && !inserted.length && !tableChanged) continue;
      const doc = parseXml(await z.async("text"), part);
      writeChangedTexts(doc, changed, part, receipt);
      for (const plan of tablePlans) if (plan.ops.length || plan.textEdits.length) writeTable(doc, plan, part, receipt);
      writeNewTexts(doc, inserted, slide, part, receipt);
      sourceZip.file(part, new XMLSerializer().serializeToString(doc), { createFolders: false });
      modifiedParts.add(part);
    }
    const bytes = await sourceZip.generateAsync({
      type: "uint8array",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
      platform: "DOS",
    });
    const validated = await validateOutput(
      await global.JSZip.loadAsync(session.sourceBytes, { checkCRC32: true, createFolders: false }),
      bytes,
      [...modifiedParts],
    );
    return {
      bytes,
      receipt: {
        mode: "package-preserving-pptx-text",
        modifiedSlideParts: [...modifiedParts],
        ...receipt,
        originalParts: validated.parts,
        outputParts: validated.parts,
        slideCount: session.slides.length,
      },
    };
  }
  NS.PptxPreservationWriter = Object.freeze({ build });
})(globalThis);
