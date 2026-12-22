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

  function parseArtObjects(
    container,
    pictures,
    wMaster,
    hMaster,
    { includeText = true, includeDecor = true, fontTable = [], skipPlaceholders = false, onlyPlaceholders = null } = {},
  ) {
    const out = [];
    const shapes = shapeList(container, wMaster, hMaster);
    for (let index = 0; index < shapes.length; index++) {
      const sp = shapes[index],
        own = children(sp),
        shape = own.find((r) => r.type === ES.Sp),
        anchor =
          parseAnchor(
            own.find((r) => r.type === ES.ClientAnchor),
            wMaster,
            hMaster,
          ) ||
          sp.__anchor ||
          null;
      if (!shape || !anchor) {
        diag("skipped", shape ? "no-anchor" : "no-shape");
        continue;
      }
      const phAtom = own
          .filter((r) => r.type === 0xf011)
          .flatMap((r) => descendants(r, (x) => x.type === 0x0bc3, []))[0],
        phType = phAtom && phAtom.data.length >= 5 ? phAtom.data[4] : null;
      if (skipPlaceholders && phAtom) continue;
      if (onlyPlaceholders && !onlyPlaceholders.includes(phType)) continue;
      const shapeType = shape.opt >>> 4,
        _d = diag("shapeTypes", shape.opt >>> 4),
        optRec = own.find((r) => r.type === ES.Opt),
        props = officeProps(optRec),
        custom =
          shapeType === 0 || shapeType === 4095 || props[0x0145]?.complex
            ? customGeometry(props, officeComplex(optRec))
            : null,
        textbox = outlineTextbox(
          container,
          own.find((r) => r.type === ES.ClientTextbox),
        ),
        text = textOf(textbox),
        imageIndex = props[0x0104]?.value;
      const rotation = props[4]?.value ? props[4].value / 65536 : 0;
      {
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
      if (shapeType === 75 && imageIndex && pictures[imageIndex - 1] && includeDecor) {
        out.push(
          M().imageObject({
            ...anchor,
            rotation,
            src: dataUrl(pictures[imageIndex - 1]),
            mime: pictures[imageIndex - 1].mime || "image/svg+xml",
          }),
        );
        continue;
      }
      // WordArt (MS-ODRAW Geometry Text): the text is the gtextUNICODE property, stretched over the shape box.
      const gx = props[0x00c0]?.complex && includeText ? officeComplex(optRec) : null;
      if (gx && gx[0x00c0]) {
        const t = clean(utf16(gx[0x00c0])).replace(/\n+$/, "");
        if (t) {
          const lines = t.split("\n"),
            wPt = anchor.w / 12700,
            hPt = anchor.h / 12700,
            longest = Math.max(1, ...lines.map((l) => l.length)),
            size = Math.max(6, Math.min((hPt * 0.8) / lines.length, wPt / (longest * 0.55))),
            face = gx[0x00c5] ? clean(utf16(gx[0x00c5])) : null,
            color = props[0x0181] ? officeColor(props[0x0181].value, "#000000") : "#000000";
          out.push(
            M().textObject({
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
            }),
          );
          diag("text", "wordart");
          continue;
        }
      }
      const boolProp = (id, bit) => {
        const v = props[id]?.value;
        if (v == null) return null;
        return (v >>> (bit + 16)) & 1 ? !!((v >>> bit) & 1) : null;
      };
      const filled = boolProp(0x01bf, 4),
        stroked = boolProp(0x01ff, 3);
      // Escher booleans: fFilled / fLine with their "use" bits. Filled or stroked without an explicit colour means the
      // Office defaults (white fill, black line).
      const resolvedShape = shapeName(shapeType),
        fill =
          filled === false
            ? null
            : props[0x0181]
              ? officeColor(props[0x0181].value, null)
              : filled === true
                ? "#FFFFFF"
                : null,
        lineColor =
          stroked === false
            ? null
            : props[0x01c0]
              ? officeColor(props[0x01c0].value, null)
              : stroked === true
                ? "#000000"
                : null,
        lineWidth = Math.max(12700, Number(props[0x01cb]?.value) || 12700),
        arrow = (v) => (v ? (v === 5 ? "open" : "triangle") : null),
        line =
          lineColor || (stroked !== false && /line|Brace/.test(resolvedShape))
            ? {
                color: lineColor || "#000000",
                widthEmu: lineWidth,
                headEnd: arrow(props[0x01d0]?.value),
                tailEnd: arrow(props[0x01d1]?.value),
              }
            : null,
        spFlags = shape.data && shape.data.length >= 8 ? u32(shape.data, 4) : 0,
        flipH = !!(spFlags & 0x40),
        flipV = !!(spFlags & 0x80);
      // Fill effects: shaded fills (0x180 = 4..8) as a two-colour gradient with fillAngle/fillFocus, fill opacity, drop shadow.
      const fillType = props[0x0180]?.value ?? 0,
        fx = {};
      if (fill && fillType >= 4 && fillType <= 8) {
        fx.fillGradient = legacyGradient(props, fill);
        diag("fills", "gradient");
      }
      if (props[0x0182] && fill) {
        const op = props[0x0182].value / 65536;
        if (op < 1) fx.fillOpacity = Math.max(0, op);
      }
      if (boolProp(0x023f, 1) === true) {
        fx.shadow = {
          dx: (props[0x0205] ? props[0x0205].value | 0 : 25400) / 12700,
          dy: (props[0x0206] ? props[0x0206].value | 0 : 25400) / 12700,
          blur: 2,
          color: props[0x0201] ? officeColor(props[0x0201].value, "#808080") : "#808080",
          opacity: props[0x0204] ? Math.min(1, props[0x0204].value / 65536) : 0.5,
        };
        diag("effects", "shadow");
      }
      if (line) {
        const dsh = props[0x01ce]?.value;
        if (dsh) line.style = [1, 6, 7].includes(dsh) ? "dash" : [2, 5].includes(dsh) ? "dot" : "dashDot";
      }
      const fillPicture =
        (fillType === 2 || fillType === 3) && props[0x0186]?.value && pictures[props[0x0186].value - 1]
          ? pictures[props[0x0186].value - 1]
          : null;
      if (fillPicture && includeDecor) {
        out.push(
          M().imageObject({
            ...anchor,
            rotation,
            src: dataUrl(fillPicture),
            mime: fillPicture.mime || "image/svg+xml",
          }),
        );
        diag("fills", "picture");
      }
      if (text && includeText) {
        const type = textHeaderType(textbox),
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
            pf.bulletChar && pf.bulletChar.charCodeAt(0) > 31 && pf.bulletChar.charCodeAt(0) < 0xf000
              ? pf.bulletChar
              : "•",
          rich = legacyRichParagraphs(textbox, {
            type,
            ms,
            base: size,
            fontTable,
            fallbackFamily: explicitFontFamily || "Arial",
            defaultColor: look.color || ms.color || d.color,
            sp,
          }),
          _r = diag("text", rich ? "rich" : "single-style"),
          paragraphs = rich
            ? rich.map((p) => ({ ...p, align: p.align || align }))
            : bulleted
              ? String(text)
                  .split("\n")
                  .map((line) => ({
                    align,
                    bullet: line.trim() ? bulletChar : null,
                    runs: [{ text: line, fontSizePt: size }],
                  }))
              : undefined,
          anchorText = props[0x0087]?.value,
          verticalAlign =
            anchorText == null ? "top" : ["top", "middle", "bottom", "top", "middle", "bottom"][anchorText] || "top";
        const shaped = !!custom || (resolvedShape !== "rect" && resolvedShape !== "line");
        if (includeDecor && shaped && (fill || line))
          out.push(
            M().shapeObject({
              ...anchor,
              ...fx,
              rotation,
              shapeType: custom ? "custom" : resolvedShape,
              customPath: custom,
              fill: fillPicture ? null : fill,
              line,
              flipH,
              flipV,
            }),
          );
        out.push(
          M().textObject({
            ...anchor,
            ...(shaped ? {} : fx),
            ...(TEXT_FLOW[props[0x0088]?.value] ? { textDirection: TEXT_FLOW[props[0x0088].value] } : {}),
            rotation,
            text,
            paragraphs,
            fontSizePt: size,
            align,
            verticalAlign,
            color: look.color || ms.color || d.color,
            bold: look.bold ?? ms.bold === true,
            autoFit: (props[0x00bf]?.value >>> 17) & 1 && (props[0x00bf]?.value >>> 1) & 1 ? "shape" : "none",
            fontFamily: explicitFontFamily || "Arial",
            fill: shaped || fillPicture ? null : fill,
            line: shaped ? null : line,
            marginLeftEmu: margins.left,
            marginRightEmu: margins.right,
            marginTopEmu: margins.top,
            marginBottomEmu: margins.bottom,
            richSource: "ppt-legacy",
          }),
        );
        if (onlyPlaceholders) out[out.length - 1].legacyPlaceholder = phType;
        continue;
      }
      if (includeDecor && (fill || line)) {
        if (!custom && resolvedShape === "rect" && shapeType !== 1 && shapeType !== 202 && shapeType !== 0)
          diag("unmappedShapes", shapeType);
        if (custom) diag("customGeometry", "shape");
        out.push(
          M().shapeObject({
            ...anchor,
            ...fx,
            rotation,
            shapeType: custom ? "custom" : resolvedShape,
            customPath: custom,
            fill: fillPicture ? null : fill,
            line,
            flipH,
            flipV,
          }),
        );
      }
    }
    return out;
  }
  // Group members carry a child anchor instead of a client anchor; they are never the background shape (Sp fChild flag).
  // txflTextFlow (MS-ODRAW 2.3.21.6): 1 top-to-bottom rotated, 2 bottom-to-top, 3/5 stacked upright letters.
  const TEXT_FLOW = { 1: "vert", 2: "vert270", 3: "wordArtVert", 5: "wordArtVert" };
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
