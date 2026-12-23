// Writes the changed cells, rows, columns, merged cells and links into the XML of a sheet of the opened file.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const {
    create,
    decodeRef,
    encodeRef,
    localOne,
    sameCell,
    pxHeight,
    localAll,
    sameObject,
    pxWidth,
    REL,
    relsPathFor,
    xml,
    PKG_REL,
    serializeXml,
  } = NS.XlsxXml;

  function writeCell(doc, node, cell) {
    const keep = [...node.children].filter((ch) => !["f", "v", "is"].includes(ch.localName));
    for (const ch of [...node.children]) if (!keep.includes(ch)) node.removeChild(ch);
    node.removeAttribute("t");
    if (cell.styleId) node.setAttribute("s", String(cell.styleId));
    else node.removeAttribute("s");
    if (cell.f) {
      const f = create(doc, "f");
      f.textContent = String(cell.f).replace(/^=/, "");
      node.appendChild(f);
      const cached = cell.calculated ?? cell.v;
      if (cached !== "" && cached != null) {
        const v = create(doc, "v");
        if (typeof cached === "boolean") {
          node.setAttribute("t", "b");
          v.textContent = cached ? "1" : "0";
        } else if (
          typeof cached === "string" &&
          /^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|SPILL!|CALC!)$/.test(cached)
        ) {
          node.setAttribute("t", "e");
          v.textContent = cached;
        } else if (typeof cached === "string") {
          node.setAttribute("t", "str");
          v.textContent = cached;
        } else if (typeof cached === "number" && Number.isFinite(cached)) v.textContent = String(cached);
        else return;
        node.appendChild(v);
      }
      return;
    }
    if (typeof cell.v === "string") {
      node.setAttribute("t", "inlineStr");
      const is = create(doc, "is"),
        t = create(doc, "t");
      t.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
      t.textContent = cell.v;
      is.appendChild(t);
      node.appendChild(is);
    } else if (typeof cell.v === "boolean") {
      node.setAttribute("t", "b");
      const v = create(doc, "v");
      v.textContent = cell.v ? "1" : "0";
      node.appendChild(v);
    } else if (cell.v !== "" && cell.v != null) {
      const v = create(doc, "v");
      v.textContent = String(cell.v);
      node.appendChild(v);
    }
  }
  function rowIndex(sheetData) {
    const m = new Map();
    for (const r of sheetData.children)
      if (r.localName === "row") {
        const n = +(r.getAttribute("r") || 0);
        if (!m.has(n)) m.set(n, r);
      }
    return m;
  }
  function findRow(sheetData, rowNumber) {
    return [...sheetData.children].find((r) => r.localName === "row" && +(r.getAttribute("r") || 0) === rowNumber);
  }
  function insertRowSorted(sheetData, row) {
    const n = +(row.getAttribute("r") || 0),
      before = [...sheetData.children].find((r) => +(r.getAttribute("r") || 0) > n);
    sheetData.insertBefore(row, before || null);
  }
  function findCell(row, cellRef) {
    return [...row.children].find((c) => c.localName === "c" && c.getAttribute("r") === cellRef);
  }
  function insertCellSorted(row, cell) {
    const p = decodeRef(cell.getAttribute("r")),
      before = [...row.children].find((c) => c.localName === "c" && decodeRef(c.getAttribute("r")).c > p.c);
    row.insertBefore(cell, before || null);
  }
  function usedRange(sheet) {
    let r1 = Infinity,
      c1 = Infinity,
      r2 = 0,
      c2 = 0;
    for (const [ref, cell] of sheet.cells) {
      if ((cell.v === "" || cell.v == null) && !cell.f && !cell.styleId) continue;
      const p = decodeRef(ref);
      r1 = Math.min(r1, p.r);
      c1 = Math.min(c1, p.c);
      r2 = Math.max(r2, p.r);
      c2 = Math.max(c2, p.c);
    }
    if (!Number.isFinite(r1)) return "A1";
    return r1 === r2 && c1 === c2 ? encodeRef(r1, c1) : `${encodeRef(r1, c1)}:${encodeRef(r2, c2)}`;
  }
  function patchRowsAndCells(doc, sheet) {
    const root = doc.documentElement,
      sheetData = localOne(root, "sheetData");
    if (!sheetData) throw new Error("Worksheet sheetData is missing");
    const refs = new Set([...sheet.originalCells.keys(), ...sheet.cells.keys()]),
      rowsByNumber = rowIndex(sheetData);
    for (const cellRef of refs) {
      const original = sheet.originalCells.get(cellRef) || null,
        current = sheet.cells.get(cellRef) || null;
      if (sameCell(original, current)) continue;
      const p = decodeRef(cellRef),
        rowNumber = p.r + 1;
      let row = rowsByNumber.get(rowNumber),
        node = row ? findCell(row, cellRef) : null;
      const empty = !current || ((current.v === "" || current.v == null) && !current.f && !current.styleId);
      if (empty) {
        if (node) row.removeChild(node);
        continue;
      }
      if (!row) {
        row = create(doc, "row");
        row.setAttribute("r", String(rowNumber));
        insertRowSorted(sheetData, row);
        rowsByNumber.set(rowNumber, row);
      }
      if (!node) {
        node = create(doc, "c");
        node.setAttribute("r", cellRef);
        insertCellSorted(row, node);
      }
      writeCell(doc, node, current);
    }
    const allRows = [...sheetData.children].filter((n) => n.localName === "row");
    for (const row of allRows) {
      if (![...row.children].some((n) => n.localName === "c") && !row.hasAttribute("ht")) sheetData.removeChild(row);
    }
    for (const key of new Set([...Object.keys(sheet.originalHeights || {}), ...Object.keys(sheet.heights || {})])) {
      const r = +key,
        old = sheet.originalHeights?.[r],
        now = sheet.heights?.[r];
      if (Number(old || 0) === Number(now || 0)) continue;
      let row = findRow(sheetData, r + 1);
      if (!row && now) {
        row = create(doc, "row");
        row.setAttribute("r", String(r + 1));
        insertRowSorted(sheetData, row);
      }
      if (!row) continue;
      if (now) {
        row.setAttribute("ht", pxHeight(now).toFixed(2));
        row.setAttribute("customHeight", "1");
      } else {
        row.removeAttribute("ht");
        row.removeAttribute("customHeight");
      }
    }
    const dimension = localOne(root, "dimension");
    if (dimension) dimension.setAttribute("ref", usedRange(sheet));
  }
  function expandOriginalColAttributes(doc) {
    const map = {};
    for (const col of localAll(doc, "col")) {
      const min = +(col.getAttribute("min") || 1),
        max = +(col.getAttribute("max") || min);
      for (let i = min; i <= max; i++) {
        const attrs = {};
        for (const a of [...col.attributes]) if (!["min", "max"].includes(a.name)) attrs[a.name] = a.value;
        map[i] = attrs;
      }
    }
    return map;
  }
  function patchColumns(doc, sheet) {
    if (sameObject(sheet.originalWidths, sheet.widths)) return;
    const root = doc.documentElement,
      attrs = expandOriginalColAttributes(doc);
    let cols = localOne(root, "cols");
    if (cols) root.removeChild(cols);
    cols = create(doc, "cols");
    const indices = new Set([...Object.keys(attrs).map(Number), ...Object.keys(sheet.widths || {}).map((x) => +x + 1)]);
    for (const i of [...indices].sort((a, b) => a - b)) {
      const col = create(doc, "col"),
        base = attrs[i] || {};
      for (const [k, v] of Object.entries(base)) col.setAttribute(k, v);
      col.setAttribute("min", String(i));
      col.setAttribute("max", String(i));
      const px = sheet.widths?.[i - 1];
      if (px) {
        col.setAttribute("width", pxWidth(px).toFixed(3));
        col.setAttribute("customWidth", "1");
      }
      cols.appendChild(col);
    }
    const sheetData = localOne(root, "sheetData");
    root.insertBefore(cols, sheetData || null);
  }
  function patchMerges(doc, sheet) {
    if (sameObject(sheet.originalMerges, sheet.merges)) return;
    const root = doc.documentElement;
    let old = localOne(root, "mergeCells");
    if (old) root.removeChild(old);
    if (!sheet.merges.length) return;
    const node = create(doc, "mergeCells");
    node.setAttribute("count", String(sheet.merges.length));
    for (const ref of sheet.merges) {
      const m = create(doc, "mergeCell");
      m.setAttribute("ref", ref);
      node.appendChild(m);
    }
    const sheetData = localOne(root, "sheetData"),
      after = [...root.children].find(
        (n) =>
          n.localName !== "sheetData" &&
          sheetData &&
          [...root.children].indexOf(n) > [...root.children].indexOf(sheetData),
      );
    root.insertBefore(node, after || null);
  }
  function patchHyperlinks(doc, sheet, rids) {
    const root = doc.documentElement;
    for (const old of localAll(root, "hyperlinks")) old.remove();
    const links = [...sheet.cells].filter(([, cell]) => cell?.hyperlink?.target);
    if (!links.length) return;
    const node = create(doc, "hyperlinks");
    for (const [ref, cell] of links) {
      const h = create(doc, "hyperlink");
      h.setAttribute("ref", ref);
      const link = cell.hyperlink;
      if (link.external) {
        const rid = rids.get(ref);
        if (rid) h.setAttributeNS(REL, "r:id", rid);
      } else h.setAttribute("location", String(link.target));
      if (link.tooltip) h.setAttribute("tooltip", String(link.tooltip));
      node.appendChild(h);
    }
    const merge = localOne(root, "mergeCells"),
      pageMargins = localOne(root, "pageMargins"),
      drawing = localOne(root, "drawing");
    root.insertBefore(node, pageMargins || drawing || merge?.nextSibling || null);
  }
  async function syncHyperlinkRelationships(zip, sheet) {
    const links = [...sheet.cells].filter(([, cell]) => cell?.hyperlink?.target && cell.hyperlink.external),
      path = relsPathFor(sheet.path);
    let raw = await zip.file(path)?.async("text"),
      doc = raw
        ? xml(raw, path)
        : xml(
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL}"></Relationships>`,
            path,
          ),
      root = doc.documentElement;
    for (const rel of [...localAll(root, "Relationship")])
      if ((rel.getAttribute("Type") || "").endsWith("/hyperlink")) rel.remove();
    const used = new Set(localAll(root, "Relationship").map((r) => r.getAttribute("Id") || "")),
      rids = new Map();
    let n = 1;
    for (const [ref, cell] of links) {
      while (used.has("rIdHyperlink" + n)) n++;
      const rid = "rIdHyperlink" + n++;
      used.add(rid);
      const rel = doc.createElementNS(PKG_REL, "Relationship");
      rel.setAttribute("Id", rid);
      rel.setAttribute("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink");
      rel.setAttribute("Target", String(cell.hyperlink.target));
      rel.setAttribute("TargetMode", "External");
      root.appendChild(rel);
      rids.set(ref, rid);
    }
    if (root.children.length) zip.file(path, serializeXml(doc), { createFolders: true });
    else zip.remove(path);
    return rids;
  }
  function patchAutoFilter(doc, sheet) {
    if (String(sheet.originalAutoFilter || "") === String(sheet.autoFilter || "")) return;
    const root = doc.documentElement;
    for (const old of localAll(root, "autoFilter")) old.remove();
    if (!sheet.autoFilter) return;
    const node = create(doc, "autoFilter");
    node.setAttribute("ref", String(sheet.autoFilter));
    const sheetData = localOne(root, "sheetData"),
      merge = localOne(root, "mergeCells"),
      hyperlinks = localOne(root, "hyperlinks"),
      pageMargins = localOne(root, "pageMargins");
    root.insertBefore(node, hyperlinks || pageMargins || merge?.nextSibling || sheetData?.nextSibling || null);
  }
  function patchLegacyDrawing(doc, rid) {
    const root = doc.documentElement;
    let node = localOne(root, "legacyDrawing");
    if (!rid) {
      if (node) node.remove();
      return;
    }
    if (!node) {
      node = create(doc, "legacyDrawing");
      const extLst = localOne(root, "extLst");
      root.insertBefore(node, extLst || null);
    }
    node.setAttributeNS(REL, "r:id", rid);
  }
  function patchSheetXml(raw, sheet, rids = new Map(), legacyDrawingRid = "") {
    const doc = xml(raw);
    patchRowsAndCells(doc, sheet);
    patchColumns(doc, sheet);
    patchMerges(doc, sheet);
    patchAutoFilter(doc, sheet);
    patchHyperlinks(doc, sheet, rids);
    patchLegacyDrawing(doc, legacyDrawingRid);
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + serializeXml(doc).replace(/^<\?xml[^>]*>\s*/, "")
    );
  }

  NS.XlsxSheetChanges = Object.freeze({ usedRange, syncHyperlinkRelationships, patchSheetXml });
})(window);
