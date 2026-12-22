// Reads an old PowerPoint file (.ppt, the binary format of PowerPoint 97 to 2003) into the presentation model: this file puts
// together what the other ppt-*.js files read.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { CompoundReader, MAX_SLIDES } = NS.PptBytes;
  const { reading, RT, geometryFromDocument, toEmu } = NS.PptRecords;
  const { legacyFontTable, legacyMasterStyles } = NS.PptTextStyles;
  const { pictureTable, picturePayloads, resolveEmbedded } = NS.PptPictures;
  const {
    pickDocumentStream,
    PICTURES_STREAM,
    masterLookup,
    headersFooters,
    slideMasterId,
    followMasterObjects,
    followMasterBackground,
  } = NS.PptDocument;
  const { dedupeDecor, parseArtObjects, footerObjects, fallbackSlideText } = NS.PptObjects;
  const { backgroundColorFromContainer, backgroundGradientFromContainer, backgroundImageFromContainer } =
    NS.PptBackgrounds;
  const M = () => NS.PresentationModel;
  function decode(buffer, fileName = "Presentation.ppt") {
    reading.diagnostics = {};
    reading.pendingPictures = [];
    const sourceBytes = new Uint8Array(buffer),
      cfb = new CompoundReader(sourceBytes),
      { stream, top, live } = pickDocumentStream(cfb);
    if (!stream) throw new Error("PowerPoint Document stream is missing from this .ppt file.");
    const doc = live?.doc || top.find((r) => r.type === RT.Document);
    if (!doc && (cfb.stream("EncryptedSummary") || top.some((r) => r.type === 0x2f14)))
      throw new Error("This .ppt is password-protected. Open it in PowerPoint, remove the password and save it again.");
    if (!doc) throw new Error("Legacy PowerPoint document container is missing.");
    const { wMaster, hMaster } = geometryFromDocument(doc),
      widthEmu = toEmu(wMaster),
      heightEmu = toEmu(hMaster),
      slidesRaw = live?.slides?.length ? live.slides : top.filter((r) => r.type === RT.Slide),
      masters = top.filter((r) => r.type === RT.MainMaster);
    if (!slidesRaw.length) throw new Error("This legacy .ppt contains no readable slides.");
    if (slidesRaw.length > MAX_SLIDES) throw new Error("Legacy .ppt exceeds the slide safety budget.");
    const pictureStream = cfb.stream(PICTURES_STREAM),
      pictures = pictureTable(doc, pictureStream) || picturePayloads(pictureStream),
      fontTable = legacyFontTable(doc),
      masterById = live?.masterById?.size ? live.masterById : masterLookup(doc, masters),
      masterCache = new Map(),
      docHeadersFooters = headersFooters(doc);
    const slides = slidesRaw.map((slideRecord, i) => {
      const master = masterById.get(slideMasterId(slideRecord)),
        mainMaster = master && master.type === RT.Slide ? masterById.get(slideMasterId(master)) || master : master;
      reading.masterStyles = legacyMasterStyles(mainMaster);
      let masterObjects = [];
      if (master && followMasterObjects(slideRecord)) {
        if (!masterCache.has(master))
          masterCache.set(
            master,
            dedupeDecor(
              parseArtObjects(master, pictures, wMaster, hMaster, {
                includeText: true,
                includeDecor: true,
                fontTable,
                skipPlaceholders: true,
              }).filter(
                (o) => o.type === "image" || o.type === "shape" || (o.type === "text" && String(o.text || "").trim()),
              ),
            ),
          );
        masterObjects = masterCache.get(master).map((o) => M().clone(o));
      }
      let own = parseArtObjects(slideRecord, pictures, wMaster, hMaster, {
        includeText: true,
        includeDecor: true,
        fontTable,
      });
      if (master)
        masterObjects.push(
          ...footerObjects(
            master,
            headersFooters(slideRecord) || docHeadersFooters,
            i + 1,
            pictures,
            wMaster,
            hMaster,
            fontTable,
          ),
        );
      if (!own.some((o) => o.type === "text")) own.push(...fallbackSlideText(slideRecord, widthEmu, heightEmu));
      const followsMasterBg = followMasterBackground(slideRecord) && !!master,
        ownBg = followsMasterBg ? null : backgroundColorFromContainer(slideRecord),
        background = ownBg || backgroundColorFromContainer(master) || "#ffffff",
        backgroundGradient = ownBg
          ? backgroundGradientFromContainer(slideRecord)
          : (followsMasterBg ? null : backgroundGradientFromContainer(slideRecord)) ||
            backgroundGradientFromContainer(master),
        backgroundImage = ownBg
          ? backgroundImageFromContainer(slideRecord, pictures)
          : (followsMasterBg ? null : backgroundImageFromContainer(slideRecord, pictures)) ||
            backgroundImageFromContainer(master, pictures);
      return {
        id: `slide-${i + 1}`,
        slideNumber: i + 1,
        widthEmu,
        heightEmu,
        background,
        backgroundGradient,
        ...(backgroundImage ? { backgroundImage } : {}),
        objects: [...masterObjects, ...own],
      };
    });
    const masterDecorCount = [...masterCache.values()].reduce((n, a) => n + a.length, 0),
      pictureCount = pictures.length;
    const diagnostics = reading.diagnostics,
      pendingMetafiles = reading.pendingPictures;
    reading.diagnostics = null;
    reading.pendingPictures = null;
    return {
      pendingMetafiles,
      fileName: String(fileName || "Presentation.ppt"),
      sourceKind: "ppt",
      sourceBytes,
      slides,
      diagnostics,
      compatibility: [
        `Legacy PPT local fidelity reader: ${slides.length} slides, ${pictureCount} picture payloads, ${masterDecorCount} decoded master-decor objects.`,
        "Master artwork and raster picture shapes are applied when the slide follows its master. Legacy " +
          "fill/line colors, connector geometry, explicit typeface references and text metrics are decoded when " +
          "present; advanced effects, groups and inherited text-style atoms remain partial.",
      ],
    };
  }
  NS.PptLegacyReader = Object.freeze({ decode, resolveEmbedded });
})(globalThis);
