// Turns the paragraphs and tables of a .docx package into blocks of HTML.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Documents = global.InkDOS2Documents || {});
  const { first, val, merge, attr, esc, textOf, all, num } = NS.DocxXml;
  const { parseParagraphProps, parseRunProps, parseNumberingRef, cssParagraph, cssRun, listLabel } = NS.DocxStyles;

  function mapSymbol(font, hex) {
    const code = parseInt(String(hex || ""), 16);
    const f = String(font || "").toLowerCase();
    if (f.includes("wingdings")) {
      if (code === 0xf0e0) return "→";
      if (code === 0xf0df) return "←";
      if (code === 0xf0e1) return "←";
      if (code === 0xf0e2) return "↔";
      if (code === 0xf0a7) return "▪";
      if (code === 0xf0fc) return "✓";
    }
    if (f.includes("symbol") && code === 0xf0b7) return "•";
    return code ? String.fromCodePoint(code >= 0xf000 ? 0x25a1 : code) : "";
  }
  function paragraphInfo(p, numbering, styles) {
    const pPr = first(p, "pPr"),
      styleId = val(first(pPr, "pStyle")),
      resolved = styles.resolve(styleId),
      directP = parseParagraphProps(pPr),
      directR = parseRunProps(first(pPr, "rPr"));
    let props = merge(styles.defaults.paragraph, resolved.paragraph, directP),
      baseRun = merge(styles.defaults.run, resolved.run, directR),
      tag = "p",
      level = 0;
    const styleName = resolved.name || styleId || "";
    const hm = styleName.match(/Heading\s*([1-6])/i) || styleId.match(/Heading\s*([1-6])/i),
      title = /Title/i.test(styleName) || /Title/i.test(styleId);
    if (hm || title) {
      level = hm ? Math.min(6, Math.max(1, Number(hm[1]) || 1)) : 1;
      tag = "h" + level;
    }
    let listInfo = null;
    const numRef = parseNumberingRef(pPr) || resolved.numbering;
    if (numRef) {
      const numId = numRef.numId || "0",
        ilvl = numRef.ilvl || 0;
      listInfo = merge(
        { numId, ilvl, fmt: "decimal", text: "%1.", start: 1 },
        numbering[numId] && numbering[numId][ilvl],
      );
      if (Number.isFinite(listInfo.left)) props.left = listInfo.left;
      if (Number.isFinite(listInfo.hanging)) props.hanging = listInfo.hanging;
    }
    return {
      tag,
      level,
      styleId,
      props,
      baseRun,
      listInfo,
      style: cssParagraph(props, baseRun),
      pageBreakBefore: !!props.pageBreakBefore,
    };
  }
  function renderRun(run, info, mediaUrls, state) {
    const drawing = first(run, "drawing") || first(run, "pict");
    if (drawing) {
      const blip = first(drawing, "blip"),
        rid = attr(blip, "embed");
      if (rid && mediaUrls[rid]) {
        const layout = NS.DrawingLayout
          ? NS.DrawingLayout.imageLayout(drawing, {
              paragraphLeftPx: (Number(info.props && info.props.left) || 0) / 15,
            })
          : { style: "", anchored: false };
        if (layout.anchored) state.anchored = true;
        state.visible = true;
        return (
          "<img" +
          (layout.anchored ? ' class="docx-anchored-image"' : "") +
          ' src="' +
          mediaUrls[rid] +
          '" data-docx-rel-id="' +
          esc(rid) +
          '"' +
          (layout.style ? ' style="' + layout.style + '"' : "") +
          ' alt="Embedded image">'
        );
      }
      return "";
    }
    const parts = [];
    for (const rc of Array.from(run.children)) {
      if (rc.localName === "lastRenderedPageBreak" && !state.visible && !parts.length) state.softPageBreakBefore = true;
      else if (rc.localName === "t") {
        parts.push(esc(rc.textContent));
        if (rc.textContent) state.visible = true;
      } else if (rc.localName === "sym") {
        const mapped = mapSymbol(val(rc, "font"), val(rc, "char"));
        parts.push(esc(mapped));
        if (mapped) state.visible = true;
      } else if (rc.localName === "tab") {
        parts.push("&emsp;");
        state.visible = true;
      } else if (rc.localName === "br") {
        if (val(rc, "type") === "page" && !state.visible && !parts.length) state.hardPageBreakBefore = true;
        else parts.push("<br>");
      }
    }
    if (!parts.length) return "";
    const runProps = merge(info.baseRun, parseRunProps(first(run, "rPr")));
    return '<span style="' + cssRun(runProps) + '">' + parts.join("") + "</span>";
  }
  function safeHref(value) {
    const s = String(value || "").trim();
    return /^(https?:|mailto:)/i.test(s) ? s : "";
  }
  function renderInline(node, info, mediaUrls, state, rels) {
    let out = "";
    for (const child of Array.from(node.children || [])) {
      const name = child.localName;
      if (name === "r") out += renderRun(child, info, mediaUrls, state);
      else if (name === "hyperlink") {
        const href = safeHref(rels && rels[attr(child, "id")]);
        out +=
          (href
            ? '<a class="hyperlink" href="' +
              esc(href) +
              '" data-docx-href="' +
              esc(href) +
              '" rel="noopener noreferrer">'
            : '<span class="hyperlink">') +
          renderInline(child, info, mediaUrls, state, rels) +
          (href ? "</a>" : "</span>");
      } else if (name === "ins")
        out +=
          '<span class="tracked-insert" data-docx-tracked="insert">' +
          renderInline(child, info, mediaUrls, state, rels) +
          "</span>";
      else if (name === "del")
        out +=
          '<span class="tracked-delete" data-docx-tracked="delete">' +
          renderInline(child, info, mediaUrls, state, rels) +
          "</span>";
      else if (name === "sdt" || name === "sdtContent")
        out += '<span class="content-control">' + renderInline(child, info, mediaUrls, state, rels) + "</span>";
      else if (name !== "pPr") out += renderInline(child, info, mediaUrls, state);
    }
    return out;
  }
  function paragraphBlock(p, numbering, styles, mediaUrls, listCounters, sourceIndex, sourceSubIndex, rels) {
    const info = paragraphInfo(p, numbering, styles),
      state = {
        visible: false,
        anchored: false,
        softPageBreakBefore: false,
        hardPageBreakBefore: info.pageBreakBefore,
      },
      parts = renderInline(p, info, mediaUrls, state, rels),
      html = parts || "&nbsp;";
    let final;
    if (info.listInfo) {
      const label = listLabel(info.listInfo, listCounters),
        hanging = Number.isFinite(info.listInfo.hanging) ? info.listInfo.hanging : 360;
      final =
        '<p class="doc-list" data-list-num-id="' +
        esc(info.listInfo.numId) +
        '" data-list-level="' +
        info.listInfo.ilvl +
        '" data-list-format="' +
        esc(info.listInfo.fmt) +
        '" style="' +
        info.style +
        '"><span class="list-label" contenteditable="false" style="width:' +
        hanging / 20 +
        'pt">' +
        esc(label) +
        "</span>" +
        html +
        "</p>";
    } else
      final =
        "<" +
        info.tag +
        (state.anchored ? ' class="has-docx-anchor"' : "") +
        ' style="' +
        info.style +
        '">' +
        html +
        "</" +
        info.tag +
        ">";
    return {
      type: info.tag,
      html: final,
      text: textOf(p),
      outlineLevel: info.level,
      softPageBreakBefore: state.softPageBreakBefore,
      hardPageBreakBefore: state.hardPageBreakBefore,
      keepNext: !!info.props.keepNext,
      styleId: info.styleId,
      sourceIndex,
      sourceSubIndex,
    };
  }
  // A cell paragraph's text with its line breaks, tabs (w:br/w:cr/w:tab) and inline DrawingML pictures, in
  // document order.
  function cellLineHtml(p, mediaUrls) {
    let h = "";
    for (const n of Array.from(p.getElementsByTagName("*"))) {
      if (n.localName === "drawing") {
        const rid = attr(first(n, "blip"), "embed"),
          ext = first(n, "extent"),
          w = Math.round(Number(attr(ext, "cx")) / 9525) || 0,
          ht = Math.round(Number(attr(ext, "cy")) / 9525) || 0;
        if (rid && mediaUrls && mediaUrls[rid])
          h +=
            '<img src="' +
            mediaUrls[rid] +
            '" data-docx-rel-id="' +
            esc(rid) +
            '" alt="Embedded image"' +
            (w && ht ? ' style="width:' + w + "px;height:" + ht + 'px;max-width:100%"' : "") +
            ">";
        continue;
      }
      if (n.localName === "t") h += esc(n.textContent || "");
      else if (n.localName === "tab" && n.parentNode?.localName === "r") h += "\t";
      else if ((n.localName === "br" && val(n, "type") !== "page") || n.localName === "cr") h += "<br>";
    }
    return h;
  }
  // A row's cells, including cells wrapped in a content control (w:sdt around w:tc).
  function rowCells(tr) {
    const out = [];
    const walk = (el) => {
      for (const c of Array.from(el.children)) {
        if (c.localName === "tc") out.push(c);
        else if (c.localName === "sdt" || c.localName === "sdtContent") walk(c);
      }
    };
    walk(tr);
    return out;
  }
  function tableBlock(tbl, sourceIndex, sourceSubIndex, mediaUrls) {
    let h = "<table>";
    for (const tr of all(tbl, "tr")) {
      h += "<tr>";
      for (const tc of rowCells(tr)) {
        const span = num(val(first(first(tc, "tcPr"), "gridSpan")), 1);
        h +=
          "<td" +
          (span > 1 ? ' colspan="' + span + '"' : "") +
          ">" +
          all(tc, "p")
            .map((p) => cellLineHtml(p, mediaUrls))
            .join("<br>") +
          "</td>";
      }
      h += "</tr>";
    }
    h += "</table>";
    return {
      type: "table",
      html: h,
      text: textOf(tbl),
      outlineLevel: 0,
      softPageBreakBefore: false,
      hardPageBreakBefore: false,
      sourceIndex,
      sourceSubIndex,
    };
  }

  NS.DocxBlocks = Object.freeze({ paragraphBlock, tableBlock });
})(globalThis);
