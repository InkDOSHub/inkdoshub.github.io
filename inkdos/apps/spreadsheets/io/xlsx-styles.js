// Cell styles of an .xlsx package: read, added to the opened file, and written for a new one.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const { xml, children, localOne, create, serializeXml, escapeXml, SHEET_NS } = NS.XlsxXml;

  function argb(v) {
    if (!v) return "";
    v = v.replace(/^#/, "");
    if (v.length === 8) v = v.slice(2);
    return /^[0-9a-f]{6}$/i.test(v) ? "#" + v : "";
  }
  function parseStyles(raw) {
    const out = [];
    if (!raw) return out;
    const d = xml(raw),
      root = d.documentElement;
    const fonts = children(root, "fonts")[0],
      fills = children(root, "fills")[0],
      borders = children(root, "borders")[0];
    const fontList = fonts
      ? children(fonts, "font").map((f) => ({
          name: children(f, "name")[0]?.getAttribute("val") || "",
          size: +(children(f, "sz")[0]?.getAttribute("val") || 0),
          bold: !!children(f, "b").length,
          italic: !!children(f, "i").length,
          underline: !!children(f, "u").length,
          strike: !!children(f, "strike").length,
          color: argb(children(f, "color")[0]?.getAttribute("rgb") || ""),
        }))
      : [];
    const fillList = fills
      ? children(fills, "fill").map((f) => {
          const p = children(f, "patternFill")[0];
          return argb(children(p, "fgColor")[0]?.getAttribute("rgb") || "");
        })
      : [];
    const borderList = borders
      ? children(borders, "border").map((b) => {
          const o = {};
          for (const side of ["left", "right", "top", "bottom"]) {
            const n = children(b, side)[0];
            if (n && n.getAttribute("style"))
              o[side] = {
                style: n.getAttribute("style"),
                color: argb(children(n, "color")[0]?.getAttribute("rgb") || "") || "#b7bcc4",
              };
          }
          return o;
        })
      : [];
    // Custom number formats (ids >= 164) by id, so cells show dates, accounting and literal formats as written.
    const numFmtNode = children(root, "numFmts")[0],
      numFmtMap = {};
    if (numFmtNode)
      children(numFmtNode, "numFmt").forEach((n) => {
        numFmtMap[n.getAttribute("numFmtId") || ""] = n.getAttribute("formatCode") || "";
      });
    const cellXfs = children(root, "cellXfs")[0];
    if (cellXfs)
      children(cellXfs, "xf").forEach((x) => {
        const al = children(x, "alignment")[0];
        out.push({
          font: fontList[+(x.getAttribute("fontId") || 0)] || {},
          fill: fillList[+(x.getAttribute("fillId") || 0)] || "",
          border: borderList[+(x.getAttribute("borderId") || 0)] || {},
          align: al?.getAttribute("horizontal") || "",
          vertical: al?.getAttribute("vertical") || "",
          wrap: al?.getAttribute("wrapText") === "1",
          rotation: +(al?.getAttribute("textRotation") || 0),
          numFmtId: +(x.getAttribute("numFmtId") || 0),
          ...(numFmtMap[x.getAttribute("numFmtId") || ""]
            ? { numberFormat: numFmtMap[x.getAttribute("numFmtId") || ""] }
            : {}),
        });
      });
    return out;
  }
  function formatValue(v, cell) {
    if (v == null) return "";
    if (cell?.t === "b") return v ? "TRUE" : "FALSE";
    return v;
  }
  function styleSignature(style) {
    return JSON.stringify(style || {});
  }
  function prepareGeneratedStyles(book) {
    const styles =
        book.legacyStyles && book.legacyStyles.length
          ? book.legacyStyles.map((x) => JSON.parse(JSON.stringify(x || {})))
          : [{}],
      index = new Map(styles.map((st, i) => [styleSignature(st), i]));
    for (const sheet of book.sheets || [])
      for (const cell of sheet.cells.values())
        if (cell && cell._styleDirty) {
          const sig = styleSignature(cell.style);
          let id = index.get(sig);
          if (id === undefined) {
            id = styles.length;
            styles.push(JSON.parse(JSON.stringify(cell.style || {})));
            index.set(sig, id);
          }
          cell.styleId = id;
          delete cell._styleDirty;
        }
    book.legacyStyles = styles;
  }
  function appendStyle(doc, style) {
    const root = doc.documentElement,
      fonts = localOne(root, "fonts"),
      fills = localOne(root, "fills"),
      borders = localOne(root, "borders"),
      cellXfs = localOne(root, "cellXfs");
    if (!fonts || !fills || !borders || !cellXfs) return 0;
    const st = style || {},
      f = st.font || {},
      font = create(doc, "font");
    const sz = create(doc, "sz");
    sz.setAttribute("val", String(Number(f.size) || 11));
    font.appendChild(sz);
    const name = create(doc, "name");
    name.setAttribute("val", String(f.name || "Calibri"));
    font.appendChild(name);
    if (f.bold) font.appendChild(create(doc, "b"));
    if (f.italic) font.appendChild(create(doc, "i"));
    if (f.underline) font.appendChild(create(doc, "u"));
    if (f.strike) font.appendChild(create(doc, "strike"));
    if (f.color) {
      const c = create(doc, "color");
      c.setAttribute("rgb", String(f.color).replace("#", "").padStart(8, "FF"));
      font.appendChild(c);
    }
    fonts.appendChild(font);
    fonts.setAttribute("count", String(children(fonts, "font").length));
    const fontId = children(fonts, "font").length - 1;
    const fill = create(doc, "fill"),
      pattern = create(doc, "patternFill");
    pattern.setAttribute("patternType", st.fill ? "solid" : "none");
    if (st.fill) {
      const fg = create(doc, "fgColor");
      fg.setAttribute("rgb", String(st.fill).replace("#", "").padStart(8, "FF"));
      pattern.appendChild(fg);
      const bg = create(doc, "bgColor");
      bg.setAttribute("indexed", "64");
      pattern.appendChild(bg);
    }
    fill.appendChild(pattern);
    fills.appendChild(fill);
    fills.setAttribute("count", String(children(fills, "fill").length));
    const fillId = children(fills, "fill").length - 1;
    const border = create(doc, "border");
    for (const sideName of ["left", "right", "top", "bottom"]) {
      const side = create(doc, sideName),
        src = st.border?.[sideName];
      if (src?.style) side.setAttribute("style", src.style);
      if (src?.color) {
        const c = create(doc, "color");
        c.setAttribute("rgb", String(src.color).replace("#", "").padStart(8, "FF"));
        side.appendChild(c);
      }
      border.appendChild(side);
    }
    border.appendChild(create(doc, "diagonal"));
    borders.appendChild(border);
    borders.setAttribute("count", String(children(borders, "border").length));
    const borderId = children(borders, "border").length - 1;
    const xf = create(doc, "xf");
    xf.setAttribute("numFmtId", String(Number(st.numFmtId) || 0));
    xf.setAttribute("fontId", String(fontId));
    xf.setAttribute("fillId", String(fillId));
    xf.setAttribute("borderId", String(borderId));
    xf.setAttribute("xfId", "0");
    xf.setAttribute("applyFont", "1");
    xf.setAttribute("applyFill", "1");
    xf.setAttribute("applyBorder", "1");
    const attrs = {
      horizontal: st.align && st.align !== "general" ? st.align : "",
      vertical: st.vertical || "",
      wrapText: st.wrap ? "1" : "",
      textRotation: st.rotation ? String(st.rotation < 0 ? 180 + st.rotation : st.rotation) : "",
    };
    if (Object.values(attrs).some(Boolean)) {
      const al = create(doc, "alignment");
      for (const [k, v] of Object.entries(attrs)) if (v) al.setAttribute(k, v);
      xf.appendChild(al);
      xf.setAttribute("applyAlignment", "1");
    }
    cellXfs.appendChild(xf);
    cellXfs.setAttribute("count", String(children(cellXfs, "xf").length));
    return children(cellXfs, "xf").length - 1;
  }
  async function ensureImportedStyleIds(zip, book) {
    const dirty = [];
    for (const sheet of book.sheets || [])
      for (const cell of sheet.cells.values()) if (cell && cell._styleDirty) dirty.push(cell);
    if (!dirty.length) return false;
    const raw = await zip.file("xl/styles.xml")?.async("text");
    if (!raw) return false;
    const doc = xml(raw, "xl/styles.xml"),
      seen = new Map();
    for (const cell of dirty) {
      const sig = styleSignature(cell.style);
      let id = seen.get(sig);
      if (id === undefined) {
        id = appendStyle(doc, cell.style);
        seen.set(sig, id);
      }
      cell.styleId = id;
      delete cell._styleDirty;
    }
    const stylesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + serializeXml(doc).replace(/^<\?xml[^>]*>\s*/, "");
    zip.file("xl/styles.xml", stylesXml, { createFolders: false });
    // Cells now reference the appended xf ids; keep the session package in step so later saves (after a cancelled,
    // failed or successful delivery) still contain them.
    if (book.zip && book.zip !== zip) book.zip.file("xl/styles.xml", stylesXml, { createFolders: false });
    return true;
  }
  function styleColor(value) {
    const v = String(value || "")
      .replace(/^#/, "")
      .toUpperCase();
    return /^[0-9A-F]{6}$/.test(v) ? "FF" + v : "";
  }
  function legacyStylesXml(book) {
    const styles = book.legacyStyles && book.legacyStyles.length ? book.legacyStyles : [{}];
    const fonts = styles.map((st) => {
      const f = st.font || {},
        color = styleColor(f.color);
      return (
        `<font><sz val="${Number(f.size || 11)}"/><name val="${escapeXml(f.name || "Calibri")}"/>` +
        `${f.bold ? "<b/>" : ""}${f.italic ? "<i/>" : ""}${f.underline ? "<u/>" : ""}${f.strike ? "<strike/>" : ""}` +
        `${color ? `<color rgb="${color}"/>` : ""}<family val="2"/></font>`
      );
    });
    const fills = [
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>',
      ...styles.map((st) => {
        const c = styleColor(st.fill);
        return c
          ? `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/><bgColor indexed="64"/></patternFill></fill>`
          : '<fill><patternFill patternType="none"/></fill>';
      }),
    ];
    const borderXml = (side) => {
      if (!side) return "<" + sideName + "/>";
    };
    const borders = styles.map((st) => {
      const b = st.border || {};
      const one = (name, x) =>
        x
          ? `<${name} style="${escapeXml(x.style || "thin")}">${styleColor(x.color) ? `<color rgb="${styleColor(x.color)}"/>` : ""}</${name}>`
          : `<${name}/>`;
      return `<border>${one("left", b.left)}${one("right", b.right)}${one("top", b.top)}${one("bottom", b.bottom)}<diagonal/></border>`;
    });
    const custom = new Map();
    for (const st of styles) {
      const id = Number(st.numFmtId || 0),
        fmt = String(st.numberFormat || "");
      if (id >= 164 && fmt) custom.set(id, fmt);
    }
    const numFmts = custom.size
      ? `<numFmts count="${custom.size}">${[...custom].map(([id, fmt]) => `<numFmt numFmtId="${id}" formatCode="${escapeXml(fmt)}"/>`).join("")}</numFmts>`
      : "";
    const xfs = styles.map((st, i) => {
      const al = [];
      if (st.align && st.align !== "general") al.push(`horizontal="${escapeXml(st.align)}"`);
      if (st.vertical) al.push(`vertical="${escapeXml(st.vertical)}"`);
      if (st.wrap) al.push('wrapText="1"');
      if (st.rotation)
        al.push(`textRotation="${Math.max(0, Math.min(180, st.rotation < 0 ? 180 + st.rotation : st.rotation))}"`);
      return (
        `<xf numFmtId="${Number(st.numFmtId || 0)}" fontId="${i}" fillId="${i + 2}" borderId="${i}" xfId="0" applyFont="1" applyFill="1" ` +
        `applyBorder="1"${st.numFmtId ? ' applyNumberFormat="1"' : ""}${al.length ? ' applyAlignment="1"' : ""}>` +
        `${al.length ? `<alignment ${al.join(" ")}/>` : ""}</xf>`
      );
    });
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${SHEET_NS}">${numFmts}<fonts count="${fonts.length}">` +
      `${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="${borders.length}">` +
      `${borders.join("")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs><cellStyles count="1">` +
      `<cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
    );
  }

  NS.XlsxStyles = Object.freeze({
    parseStyles,
    formatValue,
    legacyStylesXml,
    prepareGeneratedStyles,
    ensureImportedStyleIds,
  });
})(window);
