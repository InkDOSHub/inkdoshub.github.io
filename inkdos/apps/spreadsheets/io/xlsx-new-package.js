// Writes a whole new .xlsx package, for a workbook that was not opened from one.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const { decodeRef, escapeXml, pxHeight, pxWidth, SHEET_NS, REL, PKG_REL } = NS.XlsxXml;
  const { legacyStylesXml } = NS.XlsxStyles;
  const { usedRange } = NS.XlsxSheetChanges;

  function serializeSheet(sheet, drawingRid = "") {
    const rows = new Map();
    for (const [cellRef, cell] of sheet.cells) {
      const p = decodeRef(cellRef);
      if (!rows.has(p.r)) rows.set(p.r, []);
      rows.get(p.r).push([p.c, cellRef, cell]);
    }
    let rowXml = "";
    for (const r of [...new Set([...rows.keys(), ...Object.keys(sheet.heights || {}).map(Number)])].sort(
      (a, b) => a - b,
    )) {
      let cs = "";
      for (const [, cellRef, c] of (rows.get(r) || []).sort((a, b) => a[0] - b[0])) {
        let attrs = ` r="${cellRef}"`;
        if (c.styleId) attrs += ` s="${c.styleId}"`;
        let body = "";
        if (c.f) body += `<f>${escapeXml(c.f.replace(/^=/, ""))}</f>`;
        if (typeof c.v === "string") {
          attrs += ' t="inlineStr"';
          body += `<is><t xml:space="preserve">${escapeXml(c.v)}</t></is>`;
        } else if (typeof c.v === "boolean") {
          attrs += ' t="b"';
          body += `<v>${c.v ? 1 : 0}</v>`;
        } else if (c.v !== "" && c.v != null) body += `<v>${escapeXml(c.v)}</v>`;
        cs += `<c${attrs}>${body}</c>`;
      }
      const ht = sheet.heights[r] ? ` ht="${pxHeight(sheet.heights[r]).toFixed(2)}" customHeight="1"` : "";
      rowXml += `<row r="${r + 1}"${ht}>${cs}</row>`;
    }
    const cols = Object.keys(sheet.widths || {}).length
      ? `<cols>${Object.entries(sheet.widths)
          .sort((a, b) => +a[0] - +b[0])
          .map(([i, w]) => `<col min="${+i + 1}" max="${+i + 1}" width="${pxWidth(w).toFixed(3)}" customWidth="1"/>`)
          .join("")}</cols>`
      : "";
    const mergeXml = sheet.merges.length
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((x) => `<mergeCell ref="${x}"/>`).join("")}</mergeCells>`
      : "";
    let hyperlinkRid = 0;
    const hyperlinkEntries = [...sheet.cells].filter(([, cell]) => cell?.hyperlink?.target),
      hyperlinkXml = hyperlinkEntries.length
        ? `<hyperlinks>${hyperlinkEntries.map(([ref, cell]) => (cell.hyperlink.external ? `<hyperlink ref="${ref}" r:id="rIdHyperlink${++hyperlinkRid}"${cell.hyperlink.tooltip ? ` tooltip="${escapeXml(cell.hyperlink.tooltip)}"` : ""}/>` : `<hyperlink ref="${ref}" location="${escapeXml(cell.hyperlink.target)}"${cell.hyperlink.tooltip ? ` tooltip="${escapeXml(cell.hyperlink.tooltip)}"` : ""}/>`)).join("")}` +
          "</hyperlinks>"
        : "";
    const pane = sheet.freezePane
      ? `<sheetViews><sheetView workbookViewId="0"><pane xSplit="${sheet.freezePane.xSplit || 0}" ySplit="${sheet.freezePane.ySplit || 0}" ` +
        `topLeftCell="${escapeXml(sheet.freezePane.topLeftCell || "A1")}" state="frozen"/></sheetView></sheetViews>`
      : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;
    const m = sheet.margins || {},
      margins = Object.keys(m).length
        ? `<pageMargins left="${Number(m.left || 0.7)}" right="${Number(m.right || 0.7)}" top="${Number(m.top || 0.75)}" ` +
          `bottom="${Number(m.bottom || 0.75)}" header="${Number(m.header || 0.3)}" footer="${Number(m.footer || 0.3)}"/>`
        : "";
    const ps = sheet.pageSetup || {},
      setup = Object.keys(ps).length
        ? `<pageSetup${ps.paperSize ? ` paperSize="${ps.paperSize}"` : ""}${ps.scale ? ` scale="${ps.scale}"` : ""}` +
          `${ps.fitToWidth ? ` fitToWidth="${ps.fitToWidth}"` : ""}${ps.fitToHeight ? ` fitToHeight="${ps.fitToHeight}"` : ""}` +
          `${ps.orientation ? ` orientation="${escapeXml(ps.orientation)}"` : ""}/>`
        : "";
    const hf =
      sheet.header || sheet.footer
        ? `<headerFooter>${sheet.header ? `<oddHeader>${escapeXml(sheet.header)}</oddHeader>` : ""}` +
          `${sheet.footer ? `<oddFooter>${escapeXml(sheet.footer)}</oddFooter>` : ""}</headerFooter>`
        : "";
    const drawing = drawingRid ? `<drawing r:id="${drawingRid}"/>` : "";
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${SHEET_NS}" xmlns:r="${REL}"><dimension ref="${usedRange(sheet)}"/>` +
      `${pane}${cols}<sheetFormatPr defaultRowHeight="${pxHeight(sheet.defaultRowHeight || 20).toFixed(2)}"/><sheetData>${rowXml}</sheetData>` +
      `${mergeXml}${hyperlinkXml}${margins}${setup}${hf}${drawing}</worksheet>`
    );
  }
  function markerXml(tag, m) {
    const x = Math.round(Number(m?.x || 0) * 9525),
      y = Math.round(Number(m?.y || 0) * 9525);
    return (
      `<xdr:${tag}><xdr:col>${Math.max(0, Number(m?.c || 0))}</xdr:col><xdr:colOff>${x}</xdr:colOff><xdr:row>` +
      `${Math.max(0, Number(m?.r || 0))}</xdr:row><xdr:rowOff>${y}</xdr:rowOff></xdr:${tag}>`
    );
  }
  function drawingXmlForSheet(sheet, index, mediaStart) {
    const objects = [],
      rels = [],
      media = [],
      charts = [];
    let id = 1,
      mediaNo = mediaStart;
    for (const d of sheet.drawings || []) {
      const from = d.from || { c: 0, r: 0, x: 0, y: 0 },
        to = d.to || { c: (from.c || 0) + 1, r: (from.r || 0) + 1, x: 0, y: 0 };
      if (d.kind === "image" && d.bytes) {
        const ext = (d.extension || "png").replace(/^jpeg$/, "jpg"),
          rid = `rId${rels.length + 1}`,
          name = `image${mediaNo}.${ext}`;
        media.push({ path: `xl/media/${name}`, bytes: d.bytes, extension: ext, mime: d.mime || `image/${ext}` });
        rels.push({ id: rid, target: `../media/${name}` });
        objects.push(
          `<xdr:twoCellAnchor editAs="oneCell">${markerXml("from", from)}${markerXml("to", to)}<xdr:pic><xdr:nvPicPr>` +
            `<xdr:cNvPr id="${id}" name="${escapeXml(d.name || `Picture ${id}`)}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${rid}"/>` +
            `<a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm/><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></xdr:spPr>` +
            "</xdr:pic><xdr:clientData/></xdr:twoCellAnchor>",
        );
        mediaNo++;
        id++;
        continue;
      }
      if (d.kind === "chart" && Array.isArray(d.series) && d.series.length) {
        const rid = `rId${rels.length + 1}`,
          chartNo = index * 100 + charts.length + 1,
          chartPath = `xl/charts/chart${chartNo}.xml`;
        rels.push({ id: rid, target: `../charts/chart${chartNo}.xml`, type: "chart" });
        const chartTag = ["lineChart", "pieChart"].includes(d.chartType) ? d.chartType : "barChart",
          seriesXml = d.series
            .map((ser, si) => {
              const cat = escapeXml(ser.categoryFormula || ""),
                val = escapeXml(ser.valueFormula || ""),
                name = escapeXml(ser.nameFormula || "");
              return (
                `<c:ser><c:idx val="${si}"/><c:order val="${si}"/>${name ? `<c:tx><c:strRef><c:f>${name}</c:f></c:strRef></c:tx>` : ""}<c:cat><c:strRef><c:f>` +
                `${cat}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${val}</c:f></c:numRef></c:val></c:ser>`
              );
            })
            .join(""),
          chartBody =
            chartTag === "barChart"
              ? `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${seriesXml}<c:axId val="48650112"/><c:axId val="48672768"/></c:barChart>` +
                `<c:catAx><c:axId val="48650112"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:axPos val="b"/><c:crossAx val="48672768"/></c:catAx>` +
                `<c:valAx><c:axId val="48672768"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:axPos val="l"/><c:crossAx val="48650112"/></c:valAx>`
              : `<c:${chartTag}>${seriesXml}</c:${chartTag}>`;
        charts.push({
          path: chartPath,
          xml:
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" ` +
            `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>` +
            `${chartBody}</c:plotArea><c:plotVisOnly val="1"/></c:chart></c:chartSpace>`,
        });
        objects.push(
          `<xdr:twoCellAnchor editAs="oneCell">${markerXml("from", from)}${markerXml("to", to)}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr>` +
            `<xdr:cNvPr id="${id}" name="${escapeXml(d.name || `Chart ${id}`)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm/><a:graphic>` +
            `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">` +
            `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${REL}" r:id="${rid}"/></a:graphicData></a:graphic>` +
            "<xdr:clientData/></xdr:graphicFrame></xdr:twoCellAnchor>",
        );
        id++;
        continue;
      }
      if (d.kind === "shape" && String(d.text || "").trim()) {
        const paras = String(d.text)
          .split(/\n/)
          .map(
            (line) =>
              `<a:p><a:r><a:rPr lang="en-US" sz="${Math.round(Number(d.fontSize || 10) * 100)}"${d.bold ? ' b="1"' : ""}/><a:t>${escapeXml(line)}</a:t></a:r>` +
              `<a:endParaRPr lang="en-US"/></a:p>`,
          )
          .join("");
        objects.push(
          `<xdr:twoCellAnchor editAs="oneCell">${markerXml("from", from)}${markerXml("to", to)}<xdr:sp><xdr:nvSpPr>` +
            `<xdr:cNvPr id="${id}" name="${escapeXml(d.name || `Text Box ${id}`)}"/><xdr:cNvSpPr txBox="1"/><xdr:nvPr/></xdr:nvSpPr><xdr:spPr>` +
            `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></xdr:spPr><xdr:txBody><a:bodyPr wrap="square"/>` +
            `<a:lstStyle/>${paras}</xdr:txBody></xdr:sp><xdr:clientData/></xdr:twoCellAnchor>`,
        );
        id++;
      }
    }
    if (!objects.length) return null;
    const xml =
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" ` +
        `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">${objects.join("")}</xdr:wsDr>`,
      relsXml = rels.length
        ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL}">` +
          `${rels.map((x) => `<Relationship Id="${x.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${x.type || "image"}" Target="${x.target}"/>`).join("")}` +
          "</Relationships>"
        : "";
    return {
      xml,
      relsXml,
      media,
      charts,
      nextMedia: mediaNo,
      path: `xl/drawings/drawing${index + 1}.xml`,
      relsPath: `xl/drawings/_rels/drawing${index + 1}.xml.rels`,
    };
  }
  async function buildNewPackage(book) {
    const zip = new JSZip(),
      esc = escapeXml,
      sheetEntries = book.sheets.map((s, i) => ({ s, i, path: `xl/worksheets/sheet${i + 1}.xml`, rid: `rId${i + 1}` }));
    let mediaNo = 1;
    const drawings = [];
    for (const x of sheetEntries) {
      const d = drawingXmlForSheet(x.s, x.i, mediaNo);
      drawings.push(d);
      if (d) mediaNo = d.nextMedia;
    }
    const imageExts = new Set(drawings.flatMap((d) => (d ? d.media.map((m) => m.extension) : [])));
    const imageDefaults = [...imageExts]
      .map(
        (ext) =>
          `<Default Extension="${ext}" ContentType="${ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "gif" ? "image/gif" : ext === "bmp" ? "image/bmp" : "image/png"}"/>`,
      )
      .join("");
    zip.file(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>${imageDefaults}<Override PartName="/xl/workbook.xml" ` +
        `ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheetEntries.map((x) => `<Override PartName="/${x.path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}` +
        `${drawings.map((d) => (d ? `<Override PartName="/${d.path}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>${(d.charts || []).map((c) => `<Override PartName="/${c.path}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`).join("")}` : "")).join("")}` +
        `${sheetEntries.map((x) => ([...x.s.cells].some(([, c]) => c?.comment?.text) ? `<Override PartName="/xl/comments${x.i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>` : "")).join("")}</Types>`,
    );
    zip
      .folder("_rels")
      .file(
        ".rels",
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL}">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      );
    zip
      .folder("xl")
      .file(
        "workbook.xml",
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${SHEET_NS}" xmlns:r="${REL}"><bookViews>` +
          `<workbookView activeTab="${book.active || 0}"/></bookViews><sheets>${sheetEntries.map((x) => `<sheet name="${esc(x.s.name || `Sheet${x.i + 1}`)}" sheetId="${x.i + 1}"${x.s.state && x.s.state !== "visible" ? ` state="${esc(x.s.state)}"` : ""} r:id="${x.rid}"/>`).join("")}</sheets><calcPr calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1"/></workbook>`,
      );
    zip
      .folder("xl")
      .folder("_rels")
      .file(
        "workbook.xml.rels",
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL}">${sheetEntries.map((x) => `<Relationship Id="${x.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${x.i + 1}.xml"/>`).join("")}` +
          `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
      );
    zip.folder("xl").file("styles.xml", legacyStylesXml(book));
    for (const x of sheetEntries) {
      const d = drawings[x.i],
        drawingRid = d ? "rIdDrawing1" : "";
      x.s.path = x.path;
      zip.file(x.path, serializeSheet(x.s, drawingRid));
      const rels = [];
      if (d) {
        zip.file(d.path, d.xml);
        if (d.relsXml) zip.file(d.relsPath, d.relsXml);
        for (const m of d.media) zip.file(m.path, m.bytes);
        for (const c of d.charts || []) zip.file(c.path, c.xml);
        rels.push(
          `<Relationship Id="rIdDrawing1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${x.i + 1}.xml"/>`,
        );
      }
      let hn = 1;
      for (const [, cell] of x.s.cells)
        if (cell?.hyperlink?.target && cell.hyperlink.external) {
          rels.push(
            `<Relationship Id="rIdHyperlink${hn++}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" ` +
              `Target="${escapeXml(cell.hyperlink.target)}" TargetMode="External"/>`,
          );
        }
      const comments = [...x.s.cells].filter(([, cell]) => cell?.comment?.text);
      if (comments.length) {
        const authors = [...new Set(comments.map(([, c]) => c.comment.author || "InkDOS"))],
          commentPath = `xl/comments${x.i + 1}.xml`;
        zip.file(
          commentPath,
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><comments xmlns="${SHEET_NS}"><authors>` +
            `${authors.map((a) => `<author>${escapeXml(a)}</author>`).join("")}</authors><commentList>` +
            `${comments.map(([ref, c]) => `<comment ref="${ref}" authorId="${authors.indexOf(c.comment.author || "InkDOS")}"><text><t xml:space="preserve">${escapeXml(c.comment.text)}</t></text></comment>`).join("")}</commentList></comments>`,
        );
        rels.push(
          `<Relationship Id="rIdComments1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments${x.i + 1}.xml"/>`,
        );
      }
      if (rels.length)
        zip.file(
          `xl/worksheets/_rels/sheet${x.i + 1}.xml.rels`,
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL}">${rels.join("")}</Relationships>`,
        );
    }
    return zip.generateAsync({
      type: "blob",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    });
  }

  NS.XlsxNewPackage = Object.freeze({ buildNewPackage, serializeSheet });
})(window);
