// A table on the slide, whose cells can be written in.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { EMU, baseBox, borderStyle } = NS.ShapeDrawing,
    { renderParagraphs } = NS.TextDrawing,
    TABLE_TEXT_LIMIT = 20000;
  function applyCellBorder(cell, side, line) {
    if (!line?.color) return;
    cell.style[`border${side}`] = borderStyle(line);
  }
  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function replaceCellPlainText(cell, value) {
    const next = String(value ?? "")
      .replace(/\r/g, "")
      .slice(0, TABLE_TEXT_LIMIT);
    if (String(cell.text ?? "") === next) return false;
    const source = Array.isArray(cell.paragraphs) && cell.paragraphs.length ? cell.paragraphs : [];
    const lines = next.split("\n");
    cell.paragraphs = lines.map((line, index) => {
      const template = clone(
        source[Math.min(index, Math.max(0, source.length - 1))] || {
          align: "left",
          level: 0,
          bullet: null,
          lineSpacing: 1,
          lineSpacingPt: null,
          spaceBeforePt: 0,
          spaceAfterPt: 0,
          runs: [
            { text: "", fontSizePt: 18, bold: false, italic: false, underline: false, color: null, fontFamily: null },
          ],
        },
      );
      if (!Array.isArray(template.runs) || !template.runs.length)
        template.runs = [
          { text: "", fontSizePt: 18, bold: false, italic: false, underline: false, color: null, fontFamily: null },
        ];
      template.runs[0].text = line;
      for (let i = 1; i < template.runs.length; i++) template.runs[i].text = "";
      return template;
    });
    cell.text = NS.PresentationModel.plainText(cell.paragraphs);
    return true;
  }
  function cellNode(cell, rowIndex, columnIndex) {
    const td = document.createElement("td");
    td.className = "slide-table-cell";
    td.dataset.tableRow = String(rowIndex);
    td.dataset.tableCol = String(columnIndex);
    if (Number(cell.colSpan) > 1) td.colSpan = Math.max(1, Math.round(Number(cell.colSpan)));
    if (Number(cell.rowSpan) > 1) td.rowSpan = Math.max(1, Math.round(Number(cell.rowSpan)));
    if (cell.fill && cell.fill !== "none") td.style.background = cell.fill;
    td.style.verticalAlign =
      cell.verticalAlign === "top" ? "top" : cell.verticalAlign === "bottom" ? "bottom" : "middle";
    td.style.padding =
      `${(cell.marginTopEmu || 0) / EMU}px ${(cell.marginRightEmu || 0) / EMU}px ` +
      `${(cell.marginBottomEmu || 0) / EMU}px ${(cell.marginLeftEmu || 0) / EMU}px`;
    applyCellBorder(td, "Left", cell.borders?.left);
    applyCellBorder(td, "Right", cell.borders?.right);
    applyCellBorder(td, "Top", cell.borders?.top);
    applyCellBorder(td, "Bottom", cell.borders?.bottom);
    return td;
  }
  function cellContent(o, cell, surface) {
    const content = document.createElement("div");
    content.className = "table-cell-content";
    const canEdit =
      !surface.previewSlide &&
      surface.session.sourceKind === "pptx" &&
      !!o.pptP2Imported &&
      !!o.sourceRef &&
      !cell.hMerge &&
      !cell.vMerge;
    content.contentEditable = canEdit ? "true" : "false";
    content.spellcheck = canEdit;
    renderParagraphs(content, { ...cell, fontSizePt: 18, autoFitScale: 1, wrap: "square" });
    content.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      surface.selection.select(o.id);
      surface.syncSelection();
    });
    if (canEdit) {
      content.addEventListener("focus", () => {
        surface.selection.select(o.id);
        surface.editBefore = surface.session.snapshot();
        surface.syncSelection();
      });
      content.addEventListener("blur", () => {
        const before = surface.editBefore;
        surface.editBefore = null;
        if (!before) return;
        const changed = replaceCellPlainText(cell, content.innerText.replace(/\r/g, ""));
        if (changed && surface.history.commitFromBefore("Edit table cell", before))
          surface.onModelChange?.({ renderThumbs: true });
      });
    }
    return content;
  }
  // The widths of the columns, as shares of the table.
  function columnGroup(o) {
    const columns = Array.isArray(o.columns) ? o.columns : [],
      totalWidth = Math.max(
        1,
        columns.reduce((sum, v) => sum + (Number(v) || 0), 0),
      );
    if (!columns.length) return null;
    const cg = document.createElement("colgroup");
    for (const width of columns) {
      const col = document.createElement("col");
      col.style.width = (Math.max(0, Number(width) || 0) / totalWidth) * 100 + "%";
      cg.appendChild(col);
    }
    return cg;
  }
  // surface: the page's slide (slide-surface.js), which knows what is selected and what is being edited.
  function render(o, surface) {
    const wrap = document.createElement("div");
    wrap.className = "slide-table";
    baseBox(wrap, o);
    wrap.addEventListener("pointerdown", surface.press(o));
    const table = document.createElement("table");
    table.className = "slide-table-grid";
    const group = columnGroup(o);
    if (group) table.appendChild(group);
    const rows = Array.isArray(o.rows) ? o.rows : [],
      totalHeight = Math.max(
        1,
        rows.reduce((sum, row) => sum + (Number(row.heightEmu) || 0), 0),
      );
    const body = document.createElement("tbody");
    rows.forEach((row, rowIndex) => {
      const tr = document.createElement("tr");
      tr.style.height = (Math.max(0, Number(row.heightEmu) || 0) / totalHeight) * 100 + "%";
      (row.cells || []).forEach((cell, columnIndex) => {
        if (cell.hMerge || cell.vMerge) return;
        const td = cellNode(cell, rowIndex, columnIndex);
        td.appendChild(cellContent(o, cell, surface));
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    return wrap;
  }

  NS.TableObject = Object.freeze({ render });
})(globalThis);
