// Makes the changes to the structure of a table in the XML of a .pptx slide.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const {
    child,
    rewriteCellPlainText,
    kids,
    all,
    attr,
    q,
    A,
    removeChildrenByLocalName,
    hexColor,
    normalizeTableStyleId,
  } = NS.PptxTextRewrite;

  function clearDomCell(doc, tc) {
    for (const name of ["gridSpan", "rowSpan", "hMerge", "vMerge"]) tc.removeAttribute(name);
    const tx = child(tc, "txBody");
    if (tx) rewriteCellPlainText(doc, tx, "");
  }
  function insertBeforeEnd(parent, node, items, index) {
    const ext = kids(parent, "extLst")[0] || null;
    parent.insertBefore(node, items[index] || ext);
  }
  function domCellText(tc) {
    return all(tc, "t")
      .map((t) => t.textContent || "")
      .join("");
  }
  function domHasMerge(tbl) {
    return kids(tbl, "tr").some((row) =>
      kids(row, "tc").some(
        (tc) =>
          Number(attr(tc, "gridSpan", 1)) > 1 ||
          Number(attr(tc, "rowSpan", 1)) > 1 ||
          ["1", "true"].includes(String(attr(tc, "hMerge", "0")).toLowerCase()) ||
          ["1", "true"].includes(String(attr(tc, "vMerge", "0")).toLowerCase()),
      ),
    );
  }
  function ensureTcPr(doc, tc) {
    let tcPr = child(tc, "tcPr");
    if (!tcPr) {
      tcPr = q(doc, A, "a:tcPr");
      tc.appendChild(tcPr);
    }
    return tcPr;
  }
  function setSolidFill(doc, parent, color) {
    removeChildrenByLocalName(parent, ["solidFill", "noFill", "gradFill", "blipFill", "pattFill", "grpFill"]);
    if (color == null) {
      parent.appendChild(q(doc, A, "a:noFill"));
      return;
    }
    const hex = hexColor(color);
    if (!hex) throw new Error("Invalid table cell fill color.");
    const fill = q(doc, A, "a:solidFill"),
      rgb = q(doc, A, "a:srgbClr");
    rgb.setAttribute("val", hex);
    fill.appendChild(rgb);
    parent.appendChild(fill);
  }
  function setCellBorder(doc, tcPr, side, color, widthEmu) {
    const names = { left: "lnL", right: "lnR", top: "lnT", bottom: "lnB" },
      name = names[side];
    if (!name) throw new Error("Invalid table cell border side.");
    removeChildrenByLocalName(tcPr, [name]);
    const ln = q(doc, A, `a:${name}`),
      hex = hexColor(color);
    if (!hex || Number(widthEmu) <= 0) throw new Error("Invalid table cell border format.");
    ln.setAttribute("w", String(Math.round(Number(widthEmu))));
    const fill = q(doc, A, "a:solidFill"),
      rgb = q(doc, A, "a:srgbClr");
    rgb.setAttribute("val", hex);
    fill.appendChild(rgb);
    ln.appendChild(fill);
    tcPr.appendChild(ln);
  }
  function setTableStyleId(doc, tbl, styleId) {
    const normalized = normalizeTableStyleId(styleId);
    if (!normalized) throw new Error("Invalid table style id.");
    let tblPr = child(tbl, "tblPr");
    if (!tblPr) {
      tblPr = q(doc, A, "a:tblPr");
      tbl.insertBefore(tblPr, tbl.firstChild);
    }
    let style = child(tblPr, "tableStyleId");
    if (!style) {
      style = q(doc, A, "a:tableStyleId");
      const ext = child(tblPr, "extLst");
      tblPr.insertBefore(style, ext || null);
    }
    style.textContent = normalized;
  }
  function applyDomStructureOps(doc, tbl, ops) {
    for (const op of ops) {
      const kind = op.kind;
      if (kind === "row.insert" || kind === "row.delete" || kind === "column.insert" || kind === "column.delete") {
        if (domHasMerge(tbl))
          throw new Error("Table row/column operation cannot be replayed while merged cells are present.");
        const index = op.index;
        if (kind === "row.insert") {
          const rows = kids(tbl, "tr"),
            anchorIndex = index > 0 ? index - 1 : 0,
            source = rows[anchorIndex];
          if (!source || index < 0 || index > rows.length)
            throw new Error("Table row insertion could not be replayed in source OOXML.");
          const copy = source.cloneNode(true);
          for (const tc of kids(copy, "tc")) clearDomCell(doc, tc);
          insertBeforeEnd(tbl, copy, rows, index);
        } else if (kind === "row.delete") {
          const rows = kids(tbl, "tr");
          if (rows.length <= 1 || index < 0 || index >= rows.length)
            throw new Error("Table row deletion could not be replayed in source OOXML.");
          rows[index].remove();
        } else if (kind === "column.insert") {
          const grid = child(tbl, "tblGrid"),
            cols = grid ? kids(grid, "gridCol") : [],
            anchorIndex = index > 0 ? index - 1 : 0,
            source = cols[anchorIndex];
          if (!grid || !source || index < 0 || index > cols.length)
            throw new Error("Table column insertion could not be replayed in source OOXML.");
          insertBeforeEnd(grid, source.cloneNode(true), cols, index);
          for (const row of kids(tbl, "tr")) {
            const cells = kids(row, "tc"),
              cellSource = cells[anchorIndex];
            if (!cellSource) throw new Error("Table column insertion cell template is missing.");
            const copy = cellSource.cloneNode(true);
            clearDomCell(doc, copy);
            insertBeforeEnd(row, copy, cells, index);
          }
        } else {
          const grid = child(tbl, "tblGrid"),
            cols = grid ? kids(grid, "gridCol") : [];
          if (!grid || cols.length <= 1 || index < 0 || index >= cols.length)
            throw new Error("Table column deletion could not be replayed in source OOXML.");
          cols[index].remove();
          for (const row of kids(tbl, "tr")) {
            const cells = kids(row, "tc");
            if (!cells[index]) throw new Error("Table column deletion cell is missing.");
            cells[index].remove();
          }
        }
        continue;
      }
      if (kind === "cells.merge") {
        if (domHasMerge(tbl))
          throw new Error("Table merge could not be replayed because merged cells are already present.");
        const rows = kids(tbl, "tr"),
          top = Math.min(op.startRow, op.endRow),
          bottom = Math.max(op.startRow, op.endRow),
          left = Math.min(op.startColumn, op.endColumn),
          right = Math.max(op.startColumn, op.endColumn);
        if (top < 0 || left < 0 || bottom >= rows.length || (top === bottom && left === right))
          throw new Error("Table merge range is invalid in source OOXML.");
        for (let r = top; r <= bottom; r++) {
          const cells = kids(rows[r], "tc");
          if (right >= cells.length) throw new Error("Table merge range exceeds the source OOXML grid.");
          for (let c = left; c <= right; c++)
            if ((r !== top || c !== left) && domCellText(cells[c]) !== "")
              throw new Error("Table merge would discard non-empty source cell content.");
        }
        const leader = kids(rows[top], "tc")[left],
          rowSpan = bottom - top + 1,
          colSpan = right - left + 1;
        if (colSpan > 1) leader.setAttribute("gridSpan", String(colSpan));
        else leader.removeAttribute("gridSpan");
        if (rowSpan > 1) leader.setAttribute("rowSpan", String(rowSpan));
        else leader.removeAttribute("rowSpan");
        leader.removeAttribute("hMerge");
        leader.removeAttribute("vMerge");
        for (let r = top; r <= bottom; r++) {
          const cells = kids(rows[r], "tc");
          for (let c = left; c <= right; c++) {
            if (r === top && c === left) continue;
            const tc = cells[c];
            tc.removeAttribute("gridSpan");
            tc.removeAttribute("rowSpan");
            if (c > left) tc.setAttribute("hMerge", "1");
            else tc.removeAttribute("hMerge");
            if (r > top) tc.setAttribute("vMerge", "1");
            else tc.removeAttribute("vMerge");
          }
        }
        continue;
      }
      if (kind === "cells.split") {
        const rows = kids(tbl, "tr"),
          r = op.row,
          c = op.column,
          leader = rows[r] ? kids(rows[r], "tc")[c] : null;
        if (!leader) throw new Error("Table split leader could not be matched in source OOXML.");
        const rowSpan = Math.max(1, Number(attr(leader, "rowSpan", 1)) || 1),
          colSpan = Math.max(1, Number(attr(leader, "gridSpan", 1)) || 1);
        if ((rowSpan === 1 && colSpan === 1) || r + rowSpan > rows.length)
          throw new Error("Table split target is not a merged source cell.");
        const firstRowCells = kids(rows[r], "tc");
        if (c + colSpan > firstRowCells.length) throw new Error("Table split range exceeds the source OOXML grid.");
        leader.removeAttribute("rowSpan");
        leader.removeAttribute("gridSpan");
        leader.removeAttribute("hMerge");
        leader.removeAttribute("vMerge");
        for (let rr = r; rr < r + rowSpan; rr++) {
          const cells = kids(rows[rr], "tc");
          if (c + colSpan > cells.length) throw new Error("Table split range exceeds a source OOXML row.");
          for (let cc = c; cc < c + colSpan; cc++) {
            const tc = cells[cc];
            tc.removeAttribute("gridSpan");
            tc.removeAttribute("rowSpan");
            tc.removeAttribute("hMerge");
            tc.removeAttribute("vMerge");
          }
        }
        continue;
      }
      if (kind === "cell.fill") {
        const row = kids(tbl, "tr")[op.row],
          tc = row ? kids(row, "tc")[op.column] : null;
        if (!tc) throw new Error("Table cell fill target could not be matched in source OOXML.");
        setSolidFill(doc, ensureTcPr(doc, tc), op.color);
        continue;
      }
      if (kind === "cell.border") {
        const row = kids(tbl, "tr")[op.row],
          tc = row ? kids(row, "tc")[op.column] : null;
        if (!tc) throw new Error("Table cell border target could not be matched in source OOXML.");
        setCellBorder(doc, ensureTcPr(doc, tc), op.side, op.color, op.widthEmu);
        continue;
      }
      if (kind === "table.style") {
        setTableStyleId(doc, tbl, op.styleId);
        continue;
      }
      throw new Error("Unsupported table structure operation.");
    }
  }
  function syncDomTableDimensions(tbl, table) {
    const grid = child(tbl, "tblGrid"),
      cols = grid ? kids(grid, "gridCol") : [],
      rows = kids(tbl, "tr");
    if (cols.length !== (table.columns || []).length || rows.length !== (table.rows || []).length)
      throw new Error("Table preservation validation failed: row/column count mismatch.");
    cols.forEach((node, index) =>
      node.setAttribute("w", String(Math.max(1, Math.round(Number(table.columns[index]) || 1)))),
    );
    rows.forEach((node, index) => {
      node.setAttribute("h", String(Math.max(1, Math.round(Number(table.rows[index]?.heightEmu) || 1))));
      if (kids(node, "tc").length !== (table.rows[index]?.cells || []).length)
        throw new Error("Table preservation validation failed: cell count mismatch.");
    });
  }

  NS.PptxTableXml = Object.freeze({ applyDomStructureOps, syncDomTableDimensions });
})(globalThis);
