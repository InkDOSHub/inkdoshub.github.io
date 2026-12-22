// Turns the shapes of a slide of an old PowerPoint file into the objects of the presentation model.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const M = () => NS.PresentationModel;
  const { clean, utf16, u32, ansi } = NS.PptBytes;
  const { children, ES, diag, descendants, officeProps, textOf, textHeaderType, RT } = NS.PptRecords;
  const {
    legacyCharacterLook,
    legacyCharacterFontSize,
    legacyCharacterFontRef,
    legacyTextDefaults,
    legacyTextMargins,
    legacyParagraphStyle,
    masterStyleFor,
  } = NS.PptTextStyles;
  const { legacyRichParagraphs } = NS.PptRichText;
  const { shapeList, parseAnchor, customGeometry, officeComplex, officeColor, shapeName, legacyGradient } =
    NS.PptGeometry;
  const { dataUrl } = NS.PptPictures;
  const { outlineTextbox } = NS.PptDocument;

  // txflTextFlow (MS-ODRAW 2.3.21.6): 1 top-to-bottom rotated, 2 bottom-to-top, 3/5 stacked upright letters.
  const TEXT_FLOW = { 1: "vert", 2: "vert270", 3: "wordArtVert", 5: "wordArtVert" };
  // A true/false property of Office, with its "use" bit: null when the file says nothing about it.
  function boolProp(props, id, bit) {
    const v = props[id]?.value;
    if (v == null) return null;
    return (v >>> (bit + 16)) & 1 ? !!((v >>> bit) & 1) : null;
  }
  // A shape turned by about a quarter has its box stored the other way round.
  function turnBox(anchor, rotation) {
    const r = ((rotation % 360) + 360) % 360;
    if ((r >= 45 && r < 135) || (r >= 225 && r < 315)) {
      const cx = anchor.x + anchor.w / 2,
        cy = anchor.y + anchor.h / 2,
        w = anchor.h,
        h = anchor.w;
      anchor.x = cx - w / 2;
      anchor.y = cy - h / 2;
      anchor.w = w;
      anchor.h = h;
    }
  }
  // Group members carry a child anchor instead of a client anchor; they are never the background shape (Sp fChild flag).
  function readAnchor(sp, own, { wMaster, hMaster }) {
    const client = own.find((r) => r.type === ES.ClientAnchor);
    return parseAnchor(client, wMaster, hMaster) || sp.__anchor || null;
  }
  // The kind of placeholder of the slide master, or null
  function placeholderType(phAtom) {
    return phAtom && phAtom.data.length >= 5 ? phAtom.data[4] : null;
  }
  // WordArt (MS-ODRAW Geometry Text): the text is the gtextUNICODE property, stretched over the shape box.
  function wordArt(shape) {
    const { anchor, rotation, props, optRec } = shape,
      gx = props[0x00c0]?.complex ? officeComplex(optRec) : null;
    if (!gx || !gx[0x00c0]) return null;
    const t = clean(utf16(gx[0x00c0])).replace(/\n+$/, "");
    if (!t) return null;
    const lines = t.split("\n"),
      wPt = anchor.w / 12700,
      hPt = anchor.h / 12700,
      longest = Math.max(1, ...lines.map((l) => l.length)),
      size = Math.max(6, Math.min((hPt * 0.8) / lines.length, wPt / (longest * 0.55))),
      face = gx[0x00c5] ? clean(utf16(gx[0x00c5])) : null,
      color = props[0x0181] ? officeColor(props[0x0181].value, "#000000") : "#000000";
    return M().textObject({
      ...anchor,
      rotation,
      text: t,
      paragraphs: lines.map((l) => ({
        align: "center",
        runs: [
          {
            text: l,
            fontSizePt: size,
            bold: !!(((props[0x00ff]?.value ?? 0) >>> 5) & 1),
            color,
            fontFamily: face || "Arial",
          },
        ],
      })),
      fontSizePt: size,
      align: "center",
      verticalAlign: "middle",
      color,
      fontFamily: face || "Arial",
      marginLeftEmu: 0,
      marginRightEmu: 0,
      marginTopEmu: 0,
      marginBottomEmu: 0,
      wrap: "none",
      richSource: "ppt-legacy",
    });
  }
  // Escher booleans: fFilled / fLine with their "use" bits. Filled or stroked without an explicit colour means the
  // Office defaults (white fill, black line).
  function readFill(props) {
    const filled = boolProp(props, 0x01bf, 4);
    return filled === false
      ? null
      : props[0x0181]
        ? officeColor(props[0x0181].value, null)
        : filled === true
          ? "#FFFFFF"
          : null;
  }
  const arrow = (v) => (v ? (v === 5 ? "open" : "triangle") : null);
  function readLine(props, resolvedShape) {
    const stroked = boolProp(props, 0x01ff, 3),
      lineColor =
        stroked === false
          ? null
          : props[0x01c0]
            ? officeColor(props[0x01c0].value, null)
            : stroked === true
              ? "#000000"
              : null,
      lineWidth = Math.max(12700, Number(props[0x01cb]?.value) || 12700);
    if (!lineColor && (stroked === false || !/line|Brace/.test(resolvedShape))) return null;
    const line = {
        color: lineColor || "#000000",
        widthEmu: lineWidth,
        headEnd: arrow(props[0x01d0]?.value),
        tailEnd: arrow(props[0x01d1]?.value),
      },
      dsh = props[0x01ce]?.value;
    if (dsh) line.style = [1, 6, 7].includes(dsh) ? "dash" : [2, 5].includes(dsh) ? "dot" : "dashDot";
    return line;
  }
  // Fill effects: shaded fills (0x180 = 4..8) as a two-colour gradient with fillAngle/fillFocus, fill opacity, drop shadow.
  function readEffects(props, fill, fillType) {
    const fx = {};
    if (fill && fillType >= 4 && fillType <= 8) {
      fx.fillGradient = legacyGradient(props, fill);
      diag("fills", "gradient");
    }
    if (props[0x0182] && fill) {
      const op = props[0x0182].value / 65536;
      if (op < 1) fx.fillOpacity = Math.max(0, op);
    }
    if (boolProp(props, 0x023f, 1) === true) {
      fx.shadow = {
        dx: (props[0x0205] ? props[0x0205].value | 0 : 25400) / 12700,
        dy: (props[0x0206] ? props[0x0206].value | 0 : 25400) / 12700,
        blur: 2,
        color: props[0x0201] ? officeColor(props[0x0201].value, "#808080") : "#808080",
        opacity: props[0x0204] ? Math.min(1, props[0x0204].value / 65536) : 0.5,
      };
      diag("effects", "shadow");
    }
    return fx;
  }
  // How the text of a shape looks: what the text itself says, then the slide master, then the usual values
  function readTextLook(shape, fontTable) {
    const { sp, textbox, text, anchor, props } = shape,
      type = textHeaderType(textbox),
      look = legacyCharacterLook(textbox, text),
      explicitFontSize = legacyCharacterFontSize(textbox, text),
      explicitFontRef = legacyCharacterFontRef(textbox, text),
      explicitFontFamily = explicitFontRef != null ? fontTable[explicitFontRef] || null : null,
      d = legacyTextDefaults(type, text, anchor.master.h),
      margins = legacyTextMargins(props),
      pf = legacyParagraphStyle(textbox) || {},
      ms = masterStyleFor(type) || {},
      align = pf.align || ms.align || d.align,
      size = explicitFontSize || ms.fontSizePt || d.fontSizePt,
      bulleted = (pf.hasBullet ?? ms.hasBullet) === true && type !== 0 && type !== 6,
      bulletChar =
        pf.bulletChar && pf.bulletChar.charCodeAt(0) > 31 && pf.bulletChar.charCodeAt(0) < 0xf000 ? pf.bulletChar : "•",
      color = look.color || ms.color || d.color,
      fontFamily = explicitFontFamily || "Arial",
      rich = legacyRichParagraphs(textbox, {
        type,
        ms,
        base: size,
        fontTable,
        fallbackFamily: fontFamily,
        defaultColor: color,
        sp,
      });
    diag("text", rich ? "rich" : "single-style");
    const paragraphs = rich
      ? rich.map((p) => ({ ...p, align: p.align || align }))
      : bulleted
        ? String(text)
            .split("\n")
            .map((line) => ({
              align,
              bullet: line.trim() ? bulletChar : null,
              runs: [{ text: line, fontSizePt: size }],
            }))
        : undefined;
    return { paragraphs, align, size, margins, color, fontFamily, bold: look.bold ?? ms.bold === true };
  }
  const VERTICAL_ALIGN = ["top", "middle", "bottom", "top", "middle", "bottom"];
  function drawnShape(shape) {
    const { anchor, fx, rotation, custom, resolvedShape, fillPicture, fill, line, flipH, flipV } = shape;
    return M().shapeObject({
      ...anchor,
      ...fx,
      rotation,
      shapeType: custom ? "custom" : resolvedShape,
      customPath: custom,
      fill: fillPicture ? null : fill,
      line,
      flipH,
      flipV,
    });
  }
  // The text of a shape. shaped: its form is drawn as an object of its own, so the text has no fill and no line.
  function shapeText(shape, shaped, fontTable) {
    const { anchor, fx, props, rotation, text, fillPicture, fill, line } = shape,
      look = readTextLook(shape, fontTable),
      { margins } = look,
      anchorText = props[0x0087]?.value,
      flow = TEXT_FLOW[props[0x0088]?.value],
      fits = (props[0x00bf]?.value >>> 17) & 1 && (props[0x00bf]?.value >>> 1) & 1;
    return M().textObject({
      ...anchor,
      ...(shaped ? {} : fx),
      ...(flow ? { textDirection: flow } : {}),
      rotation,
      text,
      paragraphs: look.paragraphs,
      fontSizePt: look.size,
      align: look.align,
      verticalAlign: anchorText == null ? "top" : VERTICAL_ALIGN[anchorText] || "top",
      color: look.color,
      bold: look.bold,
      autoFit: fits ? "shape" : "none",
      fontFamily: look.fontFamily,
      fill: shaped || fillPicture ? null : fill,
      line: shaped ? null : line,
      marginLeftEmu: margins.left,
      marginRightEmu: margins.right,
      marginTopEmu: margins.top,
      marginBottomEmu: margins.bottom,
      richSource: "ppt-legacy",
    });
  }
  const pictureObject = (anchor, rotation, picture) =>
    M().imageObject({ ...anchor, rotation, src: dataUrl(picture), mime: picture.mime || "image/svg+xml" });
  function readFillAndLine(shape, record, pictures) {
    const { props, shapeType } = shape,
      resolvedShape = shapeName(shapeType),
      spFlags = record.data && record.data.length >= 8 ? u32(record.data, 4) : 0,
      fillType = props[0x0180]?.value ?? 0;
    shape.resolvedShape = resolvedShape;
    shape.fill = readFill(props);
    shape.line = readLine(props, resolvedShape);
    shape.flipH = !!(spFlags & 0x40);
    shape.flipV = !!(spFlags & 0x80);
    shape.fx = readEffects(props, shape.fill, fillType);
    shape.fillPicture =
      (fillType === 2 || fillType === 3) && props[0x0186]?.value ? pictures[props[0x0186].value - 1] || null : null;
  }
  // The shape as it is stored, or null when it has no place on the slide or is a placeholder that is not wanted.
  function readShape(sp, options) {
    const own = children(sp),
      record = own.find((r) => r.type === ES.Sp),
      anchor = readAnchor(sp, own, options);
    if (!record || !anchor) {
      diag("skipped", record ? "no-anchor" : "no-shape");
      return null;
    }
    const { skipPlaceholders, onlyPlaceholders } = options,
      phAtom = own.filter((r) => r.type === 0xf011).flatMap((r) => descendants(r, (x) => x.type === 0x0bc3, []))[0],
      phType = placeholderType(phAtom);
    if (skipPlaceholders && phAtom) return null;
    if (onlyPlaceholders && !onlyPlaceholders.includes(phType)) return null;
    const shapeType = record.opt >>> 4;
    diag("shapeTypes", shapeType);
    const optRec = own.find((r) => r.type === ES.Opt),
      props = officeProps(optRec),
      custom =
        shapeType === 0 || shapeType === 4095 || props[0x0145]?.complex
          ? customGeometry(props, officeComplex(optRec))
          : null,
      client = own.find((r) => r.type === ES.ClientTextbox),
      textbox = outlineTextbox(options.container, client),
      text = textOf(textbox),
      rotation = props[4]?.value ? props[4].value / 65536 : 0;
    turnBox(anchor, rotation);
    return { sp, record, anchor, phType, shapeType, optRec, props, custom, textbox, text, rotation };
  }
  // The objects of one shape: a picture, a WordArt text, or its form and its text.
  function shapeObjects(shape, { pictures, includeText, includeDecor, fontTable, onlyPlaceholders }) {
    const { anchor, rotation, props, shapeType, custom, text } = shape,
      picture = shapeType === 75 && includeDecor ? pictures[props[0x0104]?.value - 1] : null;
    if (picture) return [pictureObject(anchor, rotation, picture)];
    const art = includeText ? wordArt(shape) : null;
    if (art) {
      diag("text", "wordart");
      return [art];
    }
    const out = [];
    readFillAndLine(shape, shape.record, pictures);
    const { resolvedShape, fill, line, fillPicture } = shape;
    if (fillPicture && includeDecor) {
      out.push(pictureObject(anchor, rotation, fillPicture));
      diag("fills", "picture");
    }
    if (text && includeText) {
      const shaped = !!custom || (resolvedShape !== "rect" && resolvedShape !== "line");
      if (includeDecor && shaped && (fill || line)) out.push(drawnShape(shape));
      const textObject = shapeText(shape, shaped, fontTable);
      if (onlyPlaceholders) textObject.legacyPlaceholder = shape.phType;
      out.push(textObject);
      return out;
    }
    if (includeDecor && (fill || line)) {
      if (!custom && resolvedShape === "rect" && ![0, 1, 202].includes(shapeType)) diag("unmappedShapes", shapeType);
      if (custom) diag("customGeometry", "shape");
      out.push(drawnShape(shape));
    }
    return out;
  }
  function parseArtObjects(
    container,
    pictures,
    wMaster,
    hMaster,
    { includeText = true, includeDecor = true, fontTable = [], skipPlaceholders = false, onlyPlaceholders = null } = {},
  ) {
    const placeholders = { skipPlaceholders, onlyPlaceholders },
      options = { container, pictures, wMaster, hMaster, includeText, includeDecor, fontTable, ...placeholders },
      out = [];
    for (const sp of shapeList(container, wMaster, hMaster)) {
      const shape = readShape(sp, options);
      if (shape) out.push(...shapeObjects(shape, options));
    }
    return out;
  }
  function fallbackSlideText(slideRecord, widthEmu, heightEmu) {
    const texts = descendants(slideRecord, (r) => r.type === RT.TextChars || r.type === RT.TextBytes, [])
        .map((r) => clean(r.type === RT.TextChars ? utf16(r.data) : ansi(r.data)))
        .filter(Boolean),
      objects = [],
      count = Math.max(1, texts.length);
    texts.forEach((t, i) =>
      objects.push(
        M().textObject({
          x: widthEmu * 0.08,
          y: heightEmu * (0.08 + (i * 0.82) / count),
          w: widthEmu * 0.84,
          h: heightEmu * (0.72 / count),
          text: t,
          fontSizePt: i === 0 && texts.length > 1 ? 30 : 22,
          bold: i === 0 && texts.length > 1,
          richSource: "ppt-legacy-fallback",
        }),
      ),
    );
    return objects;
  }
  // Automatic date styles (HeadersFootersAtom formatId 0-12) in the reader's locale.
  const DATE_STYLES = [
    { dateStyle: "short" },
    { weekday: "long", year: "numeric", month: "long", day: "2-digit" },
    { day: "2-digit", month: "long", year: "numeric" },
    { month: "long", day: "numeric", year: "numeric" },
    { day: "2-digit", month: "short", year: "2-digit" },
    { month: "long", year: "2-digit" },
    { month: "short", year: "2-digit" },
    { dateStyle: "short", timeStyle: "short" },
    { dateStyle: "short", timeStyle: "medium" },
    { hour: "numeric", minute: "2-digit", hour12: false },
    { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: false },
    { hour: "numeric", minute: "2-digit", hour12: true },
    { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true },
  ];
  function autoDate(formatId) {
    try {
      return new Intl.DateTimeFormat(undefined, DATE_STYLES[formatId] || DATE_STYLES[0]).format(new Date());
    } catch (_) {
      return new Date().toLocaleDateString();
    }
  }
  function footerObjects(master, hf, slideNumber, pictures, wMaster, hMaster, fontTable) {
    if (!master || !hf || !(hf.flags & (0x01 | 0x08 | 0x20))) return [];
    const text = (ph) =>
      ph === 9
        ? (hf.flags & 0x20 && hf.footer) || ""
        : ph === 8
          ? hf.flags & 0x08
            ? String(slideNumber)
            : ""
          : ph === 7 && hf.flags & 0x01
            ? hf.flags & 0x04 && hf.userDate
              ? hf.userDate
              : hf.flags & 0x02
                ? autoDate(hf.formatId)
                : ""
            : "";
    const out = [];
    for (const o of parseArtObjects(master, pictures, wMaster, hMaster, {
      includeText: true,
      includeDecor: false,
      fontTable,
      onlyPlaceholders: [7, 8, 9],
    })) {
      const t = text(o.legacyPlaceholder);
      delete o.legacyPlaceholder;
      if (!t || o.type !== "text") continue;
      const p0 = o.paragraphs?.[0],
        r0 = p0?.runs?.[0] || {};
      out.push(
        M().textObject({
          ...o,
          text: t,
          paragraphs: p0 ? [{ ...p0, bullet: null, runs: [{ ...r0, text: t }] }] : undefined,
        }),
      );
    }
    return out;
  }
  function dedupeDecor(objects) {
    const seen = new Set(),
      out = [];
    for (const o of objects) {
      const key = [
        o.type,
        Math.round(o.x),
        Math.round(o.y),
        Math.round(o.w),
        Math.round(o.h),
        o.type === "image" ? o.src.slice(0, 48) : o.fill || "",
        o.type === "text" ? o.text : "",
      ].join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(o);
    }
    return out;
  }

  NS.PptObjects = Object.freeze({ dedupeDecor, parseArtObjects, footerObjects, fallbackSlideText });
})(globalThis);
