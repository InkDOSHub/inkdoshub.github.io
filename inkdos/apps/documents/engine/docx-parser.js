// Reads a Word file (.docx) into blocks of HTML and the size of the page: this file puts together what the other docx-*.js files
// read.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Documents = global.InkDOS2Documents || {});
  const { first, num, val, all, attr, normalPath, textOf, xml, unzip, parseRels } = NS.DocxXml;
  const { parseStyles, parseNumbering } = NS.DocxStyles;
  const { paragraphBlock, tableBlock } = NS.DocxBlocks;
  function pageSpecFromSect(sect, styles, files, root, rels, mediaUrls) {
    const pgSz = first(sect, "pgSz"),
      pgMar = first(sect, "pgMar");
    const w = num(val(pgSz, "w"), 12240),
      h = num(val(pgSz, "h"), 15840),
      top = num(val(pgMar, "top"), 1440),
      right = num(val(pgMar, "right"), 1440),
      bottom = num(val(pgMar, "bottom"), 1440),
      left = num(val(pgMar, "left"), 1440);
    const px = (t) => t / 15;
    function relatedText(kind) {
      const ref =
        all(sect, kind + "Reference").find((x) => (val(x, "type") || "default") === "default") ||
        first(sect, kind + "Reference");
      const rid = attr(ref, "id"),
        target = rid && rels[rid];
      if (!target) return "";
      const path = normalPath(root, target),
        bytes = files.get(path);
      return bytes ? textOf(xml(bytes)).trim() : "";
    }
    const layout = NS.DrawingLayout,
      header = layout
        ? layout.partSpec(sect, "header", rels, root, files, mediaUrls)
        : { text: relatedText("header"), artwork: [] },
      footer = layout
        ? layout.partSpec(sect, "footer", rels, root, files, mediaUrls)
        : { text: relatedText("footer"), artwork: [] };
    return {
      widthPx: px(w),
      heightPx: px(h),
      marginTopPx: px(top),
      marginRightPx: px(right),
      marginBottomPx: px(bottom),
      marginLeftPx: px(left),
      contentWidthPx: px(Math.max(1440, w - left - right)),
      contentHeightPx: px(Math.max(1440, h - top - bottom)),
      fontFamily: styles.defaults.run.fontFamily || "Calibri",
      fontSizePt: styles.defaults.run.fontSizePt || 11,
      lineHeight: (styles.defaults.paragraph.line || 259) / 240,
      orientation: val(pgSz, "orient") || (w > h ? "landscape" : "portrait"),
      headerText: header.text,
      footerText: footer.text,
      headerArtwork: header.artwork,
      footerArtwork: footer.artwork,
      ...firstPageParts(),
    };
    // A different first page (w:titlePg) has its own header and footer, empty when the section names none.
    function firstPageParts() {
      const tp = first(sect, "titlePg");
      if (!tp || ["0", "false"].includes(val(tp)) || !layout) return {};
      const h = layout.partSpec(sect, "header", rels, root, files, mediaUrls, "first"),
        f = layout.partSpec(sect, "footer", rels, root, files, mediaUrls, "first");
      return {
        titlePage: true,
        firstHeaderText: h.text,
        firstFooterText: f.text,
        firstHeaderArtwork: h.artwork,
        firstFooterArtwork: f.artwork,
      };
    }
  }
  // Pictures become addresses (blob:) the page can show. mediaUrls: relation -> address
  function openPictures(files, root, rels, mediaUrls) {
    for (const [id, target] of Object.entries(rels)) {
      if (/media\//i.test(target)) {
        const path = normalPath(root, target),
          bytes = files.get(path);
        if (bytes) {
          const ext = path.split(".").pop().toLowerCase(),
            mime =
              ext === "png"
                ? "image/png"
                : ext === "gif"
                  ? "image/gif"
                  : ext === "svg"
                    ? "image/svg+xml"
                    : "image/jpeg";
          mediaUrls[id] = URL.createObjectURL(new Blob([bytes], { type: mime }));
        }
      }
    }
  }
  // The blocks of one child of the body; source: { numbering, styles, mediaUrls, listCounters, rels }.
  function blocksOf(child, sourceIndex, source) {
    const { numbering, styles, mediaUrls, listCounters, rels } = source,
      paragraph = (node, made) =>
        paragraphBlock(node, numbering, styles, mediaUrls, listCounters, sourceIndex, made, rels);
    if (child.localName === "p") return [paragraph(child, 0)];
    if (child.localName === "tbl") return [tableBlock(child, sourceIndex, 0, mediaUrls)];
    if (child.localName !== "sdt") return [];
    const made = [],
      content = first(child, "sdtContent") || child;
    for (const nested of Array.from(content.children)) {
      let block = null;
      if (nested.localName === "p") block = paragraph(nested, made.length);
      else if (nested.localName === "tbl") block = tableBlock(nested, sourceIndex, made.length, mediaUrls);
      if (block) {
        block.html =
          '<div class="content-control content-control-block" data-docx-content-control="true">' +
          block.html +
          "</div>";
        made.push(block);
      }
    }
    return made;
  }
  // The blocks from "from" on are a section with this page layout.
  function closeSection(blocks, from, spec) {
    for (let j = from; j < blocks.length; j++) blocks[j].pageSpec = spec;
    if (from < blocks.length) blocks[from].sectionStart = true;
  }
  // A section without a header or a footer shows the one of the section before it.
  function inheritHeaders(blocks, finalSpec) {
    let inheritedHeader = "",
      inheritedFooter = "";
    for (const block of blocks) {
      const spec = block.pageSpec || finalSpec;
      if (spec.headerText) inheritedHeader = spec.headerText;
      else spec.headerText = inheritedHeader;
      if (spec.footerText) inheritedFooter = spec.footerText;
      else spec.footerText = inheritedFooter;
    }
  }
  function parseBody(body, source, specOf) {
    const blocks = [],
      outline = [],
      renderedSourceIndexes = [],
      bodyChildren = Array.from(body.children);
    let sectionStart = 0;
    for (let sourceIndex = 0; sourceIndex < bodyChildren.length; sourceIndex++) {
      const child = bodyChildren[sourceIndex];
      if (child.localName === "sectPr") continue;
      const made = blocksOf(child, sourceIndex, source);
      for (const block of made) {
        blocks.push(block);
        if (block.outlineLevel && block.text.trim())
          outline.push({ level: block.outlineLevel, text: block.text.trim(), blockIndex: blocks.length - 1 });
      }
      if (made.length) renderedSourceIndexes.push(sourceIndex);
      const localSect = child.localName === "p" ? first(first(child, "pPr"), "sectPr") : null;
      if (localSect) {
        closeSection(blocks, sectionStart, specOf(localSect));
        sectionStart = blocks.length;
      }
    }
    const finalSpec = specOf(bodyChildren.reverse().find((x) => x.localName === "sectPr") || null);
    closeSection(blocks, sectionStart, finalSpec);
    if (blocks.length) blocks[0].sectionStart = false;
    inheritHeaders(blocks, finalSpec);
    return { blocks, outline, renderedSourceIndexes, finalSpec, originalBlockCount: bodyChildren.length };
  }
  async function parse(buffer) {
    const mediaUrls = {};
    try {
      const files = await unzip(buffer),
        mainPath = files.has("word/document.xml")
          ? "word/document.xml"
          : files.has("documents/document.xml")
            ? "documents/document.xml"
            : "";
      if (!mainPath) throw new Error("DOCX does not contain word/document.xml.");
      const root = mainPath.split("/")[0],
        relsPath = root + "/_rels/document.xml.rels",
        doc = xml(files.get(mainPath), mainPath),
        styles = parseStyles(files, root),
        relsDoc = files.get(relsPath),
        rels = relsDoc ? parseRels(xml(relsDoc, relsPath)) : {},
        numbering = parseNumbering(files, root),
        listCounters = {};
      openPictures(files, root, rels, mediaUrls);
      const body = first(doc, "body");
      if (!body) throw new Error("DOCX body is missing.");
      const source = { numbering, styles, mediaUrls, listCounters, rels },
        specOf = (sect) => pageSpecFromSect(sect, styles, files, root, rels, mediaUrls),
        { blocks, outline, renderedSourceIndexes, finalSpec, originalBlockCount } = parseBody(body, source, specOf);
      return {
        blocks,
        outline,
        mediaUrls,
        pageSpec: blocks[0] && blocks[0].pageSpec ? blocks[0].pageSpec : finalSpec,
        sourceContext: {
          mainPath,
          root,
          renderedSourceIndexes: Array.from(new Set(renderedSourceIndexes)),
          originalBlockCount,
        },
      };
    } catch (error) {
      Object.values(mediaUrls).forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch (_) {}
      });
      throw error;
    }
  }
  NS.DocxParser = { parse };
})(globalThis);
