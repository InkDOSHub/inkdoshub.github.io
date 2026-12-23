// Charts, pictures and shapes on the sheets of an .xlsx package.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const {
    decodeRange,
    encodeRef,
    localAll,
    childText,
    xml,
    localOne,
    children,
    relsPathFor,
    REL,
    normalizePath,
    emuPx,
  } = NS.XlsxXml;

  function rangeValuesFromFormula(formula, sheets, currentSheet) {
    const m = /^(?:(?:'((?:[^']|'')+)'|([^'!]+))!)?\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)$/i.exec(
      String(formula || "").trim(),
    );
    if (!m) return [];
    const sheetName = (m[1] ? m[1].replace(/''/g, "'") : m[2]) || currentSheet.name;
    const target = sheets.find((s) => s.name === sheetName) || currentSheet;
    const q = decodeRange(`${m[3]}${m[4]}:${m[5]}${m[6]}`),
      out = [];
    for (let r = q.r1; r <= q.r2; r++)
      for (let c = q.c1; c <= q.c2; c++) {
        const cell = target.cells.get(encodeRef(r, c));
        out.push(cell?.calculated ?? cell?.v ?? "");
      }
    return out;
  }
  function resolveChartData(sheets) {
    for (const sheet of sheets)
      for (const drawing of sheet.drawings || []) {
        if (drawing.kind !== "chart") continue;
        for (const series of drawing.series || []) {
          if (!series.categories?.length && series.categoryFormula)
            series.categories = rangeValuesFromFormula(series.categoryFormula, sheets, sheet).map(String);
          if (!series.values?.length && series.valueFormula)
            series.values = rangeValuesFromFormula(series.valueFormula, sheets, sheet).map((v) => Number(v) || 0);
          if (!series.name && series.nameFormula) {
            const vals = rangeValuesFromFormula(series.nameFormula + ":" + series.nameFormula, sheets, sheet);
            series.name = String(vals[0] ?? "Series");
          }
        }
      }
  }
  function chartCachedValues(node) {
    const pts = localAll(node, "pt")
      .map((pt) => ({ idx: +(pt.getAttribute("idx") || 0), value: childText(pt, "v") }))
      .sort((a, b) => a.idx - b.idx);
    return pts.map((p) => p.value);
  }
  async function parseChart(read, chartPath) {
    const raw = await read(chartPath);
    if (!raw) return null;
    const d = xml(raw),
      plot = localOne(d, "plotArea");
    if (!plot) return null;
    const chartNode = [...plot.children].find((n) => /Chart$/.test(n.localName));
    if (!chartNode) return null;
    const titleNode = localOne(d, "title");
    const title = titleNode
      ? localAll(titleNode, "t")
          .map((n) => n.textContent)
          .join("")
      : "Chart";
    const series = [];
    for (const ser of [...chartNode.children].filter((n) => n.localName === "ser")) {
      const tx = children(ser, "tx")[0],
        cat = children(ser, "cat")[0],
        val = children(ser, "val")[0] || children(ser, "yVal")[0];
      const name = tx
        ? localAll(tx, "t")
            .map((n) => n.textContent)
            .join("")
        : "";
      const nameFormula = tx ? childText(localOne(tx, "strRef") || localOne(tx, "numRef"), "f") : "";
      const categoryFormula = cat ? childText(localOne(cat, "strRef") || localOne(cat, "numRef"), "f") : "";
      const valueFormula = val ? childText(localOne(val, "numRef") || localOne(val, "strRef"), "f") : "";
      const categories = cat ? chartCachedValues(localOne(cat, "strCache") || localOne(cat, "numCache")) : [];
      const values = val
        ? chartCachedValues(localOne(val, "numCache") || localOne(val, "strCache")).map((v) => Number(v) || 0)
        : [];
      series.push({ name: name || "", nameFormula, categoryFormula, valueFormula, categories, values });
    }
    return { title, chartType: chartNode.localName, series };
  }
  // The files a part points to: id -> { target, type }
  function relationMap(raw) {
    const map = {};
    if (raw)
      xml(raw)
        .querySelectorAll("Relationship")
        .forEach(
          (r) => (map[r.getAttribute("Id")] = { target: r.getAttribute("Target"), type: r.getAttribute("Type") || "" }),
        );
    return map;
  }
  const childNamed = (node, name) => [...node.children].find((x) => x.localName === name);
  // A corner of a drawing: the cell and the distance inside it
  function marker(anchor, name) {
    const n = childNamed(anchor, name);
    return {
      c: +(localOne(n, "col")?.textContent || 0),
      r: +(localOne(n, "row")?.textContent || 0),
      x: emuPx(localOne(n, "colOff")?.textContent || 0),
      y: emuPx(localOne(n, "rowOff")?.textContent || 0),
    };
  }
  async function readPicture(zip, pic, drawing, place) {
    const blip = localOne(pic, "blip"),
      embed = blip?.getAttributeNS(REL, "embed") || blip?.getAttribute("r:embed"),
      rel = drawing.relations[embed];
    if (!rel) return null;
    const mediaPath = normalizePath(drawing.path, rel.target),
      file = zip.file(mediaPath);
    if (!file) return null;
    const extName = (mediaPath.split(".").pop() || "png").toLowerCase(),
      mime =
        extName === "jpg" || extName === "jpeg"
          ? "image/jpeg"
          : extName === "gif"
            ? "image/gif"
            : extName === "svg"
              ? "image/svg+xml"
              : "image/png";
    const blob = await file.async("blob");
    return {
      kind: "image",
      url: URL.createObjectURL(new Blob([blob], { type: mime })),
      ...place,
      name: localOne(pic, "cNvPr")?.getAttribute("name") || "Embedded image",
    };
  }
  async function readChart(read, graphicFrame, drawing, place) {
    const chartNode = localOne(graphicFrame, "chart"),
      chartRid = chartNode?.getAttributeNS(REL, "id") || chartNode?.getAttribute("r:id"),
      rel = drawing.relations[chartRid];
    if (!rel) return null;
    const chartPath = normalizePath(drawing.path, rel.target),
      chart = await parseChart(read, chartPath);
    if (!chart) return null;
    return {
      kind: "chart",
      ...place,
      name: localOne(graphicFrame, "cNvPr")?.getAttribute("name") || chart.title,
      ...chart,
      sourcePath: chartPath,
    };
  }
  function readShape(sp, place) {
    const texts = localAll(sp, "t")
        .map((n) => n.textContent)
        .join("\n"),
      spPr = [...sp.children].find((n) => n.localName === "spPr"),
      ln = spPr ? [...spPr.children].find((n) => n.localName === "ln") : null,
      solid = spPr ? [...spPr.children].find((n) => n.localName === "solidFill") : null;
    const lineColor = ln
      ? [...([...ln.children].find((n) => n.localName === "solidFill")?.children || [])]
          .find((n) => /Clr$/.test(n.localName))
          ?.getAttribute("val") || "000000"
      : "000000";
    const fillColor = solid
        ? [...solid.children].find((n) => /Clr$/.test(n.localName))?.getAttribute("val") || "FFFFFF"
        : "transparent",
      run = localOne(sp, "rPr");
    return {
      kind: "shape",
      ...place,
      text: texts,
      fill: fillColor === "transparent" ? "transparent" : "#" + fillColor,
      line: "#" + lineColor,
      lineWidth: Math.max(1, emuPx(ln?.getAttribute("w") || 9525)),
      fontSize: Math.max(8, +(run?.getAttribute("sz") || 1000) / 100),
      bold: run?.getAttribute("b") === "1",
    };
  }
  async function parseDrawings(zip, read, sheetPath, sheetDoc) {
    // <drawing> is a child of <worksheet> (ECMA-376); listing every element of a large sheet to find it was slow
    const result = [];
    let drawingNode = null;
    for (let n = sheetDoc.documentElement?.firstElementChild; n; n = n.nextElementSibling)
      if (n.localName === "drawing") {
        drawingNode = n;
        break;
      }
    if (!drawingNode) return result;
    const sheetRelsRaw = await read(relsPathFor(sheetPath));
    if (!sheetRelsRaw) return result;
    const sheetRelMap = relationMap(sheetRelsRaw);
    const rid = drawingNode.getAttributeNS(REL, "id") || drawingNode.getAttribute("r:id"),
      drawRel = sheetRelMap[rid];
    if (!drawRel) return result;
    const drawingPath = normalizePath(sheetPath, drawRel.target),
      drawingRaw = await read(drawingPath);
    if (!drawingRaw) return result;
    const drawingDoc = xml(drawingRaw),
      drawing = { path: drawingPath, relations: relationMap(await read(relsPathFor(drawingPath))) };
    for (const anchor of [...drawingDoc.documentElement.children].filter((n) => /CellAnchor$/.test(n.localName))) {
      const from = marker(anchor, "from"),
        toNode = childNamed(anchor, "to"),
        to = toNode ? marker(anchor, "to") : null;
      const ext = childNamed(anchor, "ext"),
        size = ext ? { w: emuPx(ext.getAttribute("cx")), h: emuPx(ext.getAttribute("cy")) } : null;
      const place = { from, to, size },
        pic = childNamed(anchor, "pic"),
        graphicFrame = childNamed(anchor, "graphicFrame"),
        sp = childNamed(anchor, "sp"),
        object = pic
          ? await readPicture(zip, pic, drawing, place)
          : graphicFrame
            ? await readChart(read, graphicFrame, drawing, place)
            : sp
              ? readShape(sp, place)
              : null;
      if (object) result.push(object);
    }
    return result;
  }

  NS.XlsxDrawings = Object.freeze({ parseDrawings, resolveChartData });
})(window);
