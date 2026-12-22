// Reads a PowerPoint file (.pptx) into the presentation model and runs the "open" button of the page: this file puts together
// what the other pptx-*.js files read.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { parseXml, first, num, attr, relMap, kids, child, rid } = NS.PptxXml;
  const { releaseUnusedMedia } = NS.PptxPictures;
  const { parseTree } = NS.PptxTree;
  const { contextForSlide, backgroundOf, templateDecor } = NS.PptxSlideContext;
  const M = () => NS.PresentationModel;
  const MAX_SLIDES = Infinity;
  async function decodePptx(bytes, fileName, { onFirstSlide = null } = {}) {
    if (!global.JSZip) throw new Error("Private PPTX ZIP engine is unavailable.");
    const zip = await global.JSZip.loadAsync(bytes, { checkCRC32: true, createFolders: false }),
      pf = zip.file("ppt/presentation.xml");
    if (!pf) throw new Error("ppt/presentation.xml is missing.");
    const pd = parseXml(await pf.async("text"), "presentation"),
      sz = first(pd, "sldSz"),
      w = num(attr(sz, "cx"), M().DEFAULT_W),
      h = num(attr(sz, "cy"), M().DEFAULT_H);
    if (w <= 0 || h <= 0) throw new Error("Invalid slide dimensions.");
    const prels = await relMap(zip, "ppt/presentation.xml"),
      ids = kids(
        child(pd.documentElement, "sldIdLst"),
        "sldId",
      ); /* only the presentation's own list: p14 sections repeat the ids */
    if (!ids.length) throw new Error("Presentation contains no slides.");
    if (ids.length > MAX_SLIDES) throw new Error("Presentation exceeds the slide budget.");
    const slides = [],
      compat = [],
      sharedContext = { layouts: new Map(), masters: new Map(), themes: new Map() };
    for (let i = 0; i < ids.length; i++) {
      const rel = prels.get(rid(ids[i])),
        part = rel?.target;
      if (!part || !/^ppt\/slides\/slide\d+\.xml$/i.test(part))
        throw new Error(`Slide relationship ${i + 1} is invalid.`);
      const z = zip.file(part);
      if (!z) throw new Error(`Missing ${part}.`);
      const sd = parseXml(await z.async("text"), `slide ${i + 1}`),
        ctx = await contextForSlide(zip, part, w, h, sharedContext),
        tree = first(sd, "spTree");
      const objects = tree
        ? await parseTree(zip, tree, ctx.srels, w, h, ctx.theme, ctx.map, ctx.layoutMap, ctx.masterMap, compat, part)
        : [];
      const sb =
        (await backgroundOf(sd, ctx.theme, ctx.map, ctx.srels, zip)) ||
        (ctx.layoutDoc ? await backgroundOf(ctx.layoutDoc, ctx.theme, ctx.map, ctx.lrels, zip) : null) ||
        (ctx.masterDoc ? await backgroundOf(ctx.masterDoc, ctx.theme, ctx.map, ctx.mrels, zip) : null);
      const bg = sb?.color || "#ffffff",
        templateObjects = await templateDecor(zip, ctx, sd, w, h, sharedContext),
        slide = {
          id: `slide-${i + 1}`,
          slideNumber: i + 1,
          widthEmu: w,
          heightEmu: h,
          background: bg,
          backgroundImage: sb?.image || null,
          backgroundGradient: sb?.gradient || null,
          sourcePart: part,
          objects,
          templateObjects,
        };
      slides.push(slide);
      if (i === 0 && ids.length > 10 && typeof onFirstSlide === "function")
        await onFirstSlide(JSON.parse(JSON.stringify(slide)));
    }
    return {
      fileName: /\.pptx$/i.test(fileName) ? fileName : fileName + ".pptx",
      sourceKind: "pptx",
      sourceBytes: bytes,
      sourceSlideParts: slides.map((s) => s.sourcePart),
      slides,
      compatibility: [...new Set(compat)].slice(0, 30),
    };
  }
  async function decode(bytes, fileName, options = null) {
    if (/\.ppt$/i.test(fileName)) {
      const r = NS.PptLegacyReader.decode(bytes, fileName);
      return NS.PptLegacyReader.resolveEmbedded ? await NS.PptLegacyReader.resolveEmbedded(r) : r;
    }
    return decodePptx(bytes, fileName, options || {});
  }
  function create({
    session,
    fileInput,
    history,
    chrome,
    onCommit,
    onPreview,
    onPreviewClear,
    onOpenStart,
    onView,
  } = {}) {
    let activeOp = 0;
    async function openFile(file, preRead = null) {
      if (!file) return false;
      const op = session.beginOperation();
      activeOp = op;
      onOpenStart?.({ op, fileName: file.name });
      let previewed = false;
      chrome?.status("Opening presentation…");
      try {
        if (NS.ExternalViewer?.viewerFor(file.name)) {
          // .odp / .key: view only, shown by the embedded viewer (io/external-viewer.js); nothing is converted
          session.resetNew();
          session.sourceKind = "view";
          session.fileName = file.name;
          history?.reset();
          onCommit?.();
          chrome?.status(file.name + " · View only");
          await onView?.(file);
          if (session.fileName === file.name) chrome?.status(file.name + " · View only · shown without converting");
          return true;
        }
        const bytes = preRead instanceof Uint8Array ? preRead : new Uint8Array(await file.arrayBuffer()),
          candidate = await decode(bytes, file.name, {
            onFirstSlide: async (slide) => {
              if (op !== session.operationId) return false;
              previewed = !!(await onPreview?.({ slide, op, fileName: file.name }));
              return previewed;
            },
          });
        if (!session.replaceCandidate(candidate, op)) {
          if (previewed) onPreviewClear?.({ op, committed: false, stale: true });
          return false;
        }
        if (previewed) onPreviewClear?.({ op, committed: true });
        history?.reset();
        releaseUnusedMedia(session);
        onCommit?.();
        const mode = candidate.sourceKind === "ppt" ? "PPT · read-only" : "PPTX";
        chrome?.status(`Opened ${session.slides.length} slide${session.slides.length === 1 ? "" : "s"} · ${mode}`);
        return true;
      } catch (e) {
        if (previewed) onPreviewClear?.({ op, committed: false, error: e });
        if (e?.message === "closed") return false;
        if (op === session.operationId || NS.ExternalViewer?.viewerFor(file.name)) chrome?.showError(e, file);
        return false;
      } finally {
        if (activeOp === op) {
          activeOp = 0;
          if (fileInput) fileInput.value = "";
        }
      }
    }
    function requestOpen() {
      if (fileInput && global.InkDOSFileLaunch?.requestPicker?.(fileInput)) return true;
      fileInput?.click();
      return true;
    }
    function install() {
      fileInput?.addEventListener("change", () => {
        const f = fileInput.files?.[0];
        if (f) openFile(f);
      });
    }
    return Object.freeze({
      install,
      openFile,
      requestOpen,
      decode,
      decodePptx,
      get opening() {
        return activeOp !== 0;
      },
    });
  }
  NS.PptxOpenController = Object.freeze({ create, decode, decodePptx });
})(globalThis);
