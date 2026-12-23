// Checks the changes made to the structure of a table (rows, columns, merged cells, look) by repeating them on a copy of the
// table as it was opened.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { hexColor, normalizeTableStyleId } = NS.PptxTextRewrite;

  function cellText(cell) {
    return String(cell?.text ?? NS.PresentationModel.plainText(cell?.paragraphs || [])).replace(/\r/g, "");
  }
  function runStructure(r) {
    return {
      fontSizePt: Number(r?.fontSizePt || 0),
      bold: !!r?.bold,
      italic: !!r?.italic,
      underline: !!r?.underline,
      color: r?.color || null,
      fontFamily: r?.fontFamily || null,
      charSpacingPt: Number(r?.charSpacingPt || 0),
    };
  }
  function paragraphStructure(p) {
    return {
      align: p?.align || "left",
      level: Number(p?.level || 0),
      bullet: p?.bullet || null,
      lineSpacing: Number(p?.lineSpacing || 1),
      lineSpacingPt: p?.lineSpacingPt ?? null,
      spaceBeforePt: Number(p?.spaceBeforePt || 0),
      spaceAfterPt: Number(p?.spaceAfterPt || 0),
      runs: (p?.runs || []).map(runStructure),
    };
  }
  function tableStructureSignature(o) {
    return JSON.stringify({
      x: Number(o?.x || 0),
      y: Number(o?.y || 0),
      w: Number(o?.w || 0),
      h: Number(o?.h || 0),
      rotation: Number(o?.rotation || 0),
      opacity: Number(o?.opacity ?? 1),
      columns: (o?.columns || []).map(Number),
      styleId: String(o?.styleId || ""),
      rows: (o?.rows || []).map((row) => ({
        heightEmu: Number(row?.heightEmu || 0),
        cells: (row.cells || []).map((cell) => ({
          fill: cell?.fill || null,
          borders: cell?.borders || {},
          verticalAlign: cell?.verticalAlign || "middle",
          marginLeftEmu: Number(cell?.marginLeftEmu || 0),
          marginRightEmu: Number(cell?.marginRightEmu || 0),
          marginTopEmu: Number(cell?.marginTopEmu || 0),
          marginBottomEmu: Number(cell?.marginBottomEmu || 0),
          colSpan: Number(cell?.colSpan || 1),
          rowSpan: Number(cell?.rowSpan || 1),
          hMerge: !!cell?.hMerge,
          vMerge: !!cell?.vMerge,
          paragraphs: (cell?.paragraphs || []).map(paragraphStructure),
        })),
      })),
    });
  }
  function baselineSlideFor(session, part) {
    return (session.sourceBaselineSlides || []).find((slide) => slide.sourcePart === part) || null;
  }
  function tableKey(table) {
    return `${table?.sourceRef?.slidePart || ""}|${table?.sourceRef?.shapeId || ""}`;
  }
  function cloneJson(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function hasMerge(table) {
    return (table?.rows || []).some((row) =>
      (row.cells || []).some(
        (cell) => cell.hMerge || cell.vMerge || Number(cell.colSpan || 1) > 1 || Number(cell.rowSpan || 1) > 1,
      ),
    );
  }
  function clearModelCell(cell) {
    cell.colSpan = 1;
    cell.rowSpan = 1;
    cell.hMerge = false;
    cell.vMerge = false;
    cell.text = "";
    for (const p of cell.paragraphs || []) for (const r of p.runs || []) r.text = "";
    return cell;
  }
  function splitSize(value) {
    const total = Math.max(2, Math.round(Number(value) || 2)),
      first = Math.max(1, Math.floor(total / 2));
    return [first, Math.max(1, total - first)];
  }
  function normalizedStructureOp(op) {
    const kind = String(op?.kind || "");
    if (kind === "row.insert" || kind === "row.delete" || kind === "column.insert" || kind === "column.delete")
      return { kind, index: Math.trunc(Number(op?.index)) };
    if (kind === "cells.merge")
      return {
        kind,
        startRow: Math.trunc(Number(op?.startRow)),
        startColumn: Math.trunc(Number(op?.startColumn)),
        endRow: Math.trunc(Number(op?.endRow)),
        endColumn: Math.trunc(Number(op?.endColumn)),
      };
    if (kind === "cells.split")
      return { kind, row: Math.trunc(Number(op?.row)), column: Math.trunc(Number(op?.column)) };
    if (kind === "cell.fill")
      return {
        kind,
        row: Math.trunc(Number(op?.row)),
        column: Math.trunc(Number(op?.column)),
        color: op?.color == null ? null : `#${hexColor(op.color) || ""}`,
      };
    if (kind === "cell.border")
      return {
        kind,
        row: Math.trunc(Number(op?.row)),
        column: Math.trunc(Number(op?.column)),
        side: String(op?.side || "").toLowerCase(),
        color: `#${hexColor(op?.color) || ""}`,
        widthEmu: Math.max(1, Math.round(Number(op?.widthEmu) || 0)),
      };
    if (kind === "table.style") return { kind, styleId: normalizeTableStyleId(op?.styleId) || "" };
    return { kind };
  }
  function modelRect(table, op) {
    const values = [op?.startRow, op?.startColumn, op?.endRow, op?.endColumn].map((v) => Math.trunc(Number(v)));
    if (values.some((v) => !Number.isInteger(v))) return null;
    const [a, b, c, d] = values,
      top = Math.min(a, c),
      bottom = Math.max(a, c),
      left = Math.min(b, d),
      right = Math.max(b, d),
      rows = table?.rows || [];
    if (
      top < 0 ||
      left < 0 ||
      bottom >= rows.length ||
      right >= (table?.columns || []).length ||
      (top === bottom && left === right)
    )
      return null;
    for (let r = top; r <= bottom; r++) if ((rows[r]?.cells || []).length <= right) return null;
    return { top, bottom, left, right };
  }
  // One function per change of a table in the model. Each says whether the change could be made.
  function insertRow(table, index) {
    const rows = table.rows || [];
    if (!rows.length || index < 0 || index > rows.length) return false;
    const anchorIndex = index > 0 ? index - 1 : 0,
      anchor = rows[anchorIndex],
      template = cloneJson(anchor),
      parts = splitSize(anchor.heightEmu);
    anchor.heightEmu = parts[0];
    template.heightEmu = parts[1];
    template.cells = (template.cells || []).map((cell) => clearModelCell(cell));
    rows.splice(index, 0, template);
    return true;
  }
  function deleteRow(table, index) {
    const rows = table.rows || [];
    if (rows.length <= 1 || index < 0 || index >= rows.length) return false;
    const removed = rows.splice(index, 1)[0],
      target = index > 0 ? index - 1 : 0;
    rows[target].heightEmu = Math.max(1, Number(rows[target].heightEmu || 0) + Number(removed.heightEmu || 0));
    return true;
  }
  function insertColumn(table, index) {
    const columns = table.columns || [];
    if (!columns.length || index < 0 || index > columns.length) return false;
    const anchorIndex = index > 0 ? index - 1 : 0,
      parts = splitSize(columns[anchorIndex]);
    columns[anchorIndex] = parts[0];
    columns.splice(index, 0, parts[1]);
    for (const row of table.rows || []) {
      const source = row.cells?.[anchorIndex];
      if (!source) return false;
      row.cells.splice(index, 0, clearModelCell(cloneJson(source)));
    }
    return true;
  }
  function deleteColumn(table, index) {
    const columns = table.columns || [];
    if (columns.length <= 1 || index < 0 || index >= columns.length) return false;
    const removed = columns.splice(index, 1)[0],
      target = index > 0 ? index - 1 : 0;
    columns[target] = Math.max(1, Number(columns[target] || 0) + Number(removed || 0));
    for (const row of table.rows || []) {
      if (!row.cells?.[index]) return false;
      row.cells.splice(index, 1);
    }
    return true;
  }
  // Row and column changes only work in a table without joined cells.
  const atIndex = (change) => (table, op) => {
    if (hasMerge(table)) return false;
    const index = Math.trunc(Number(op?.index));
    return Number.isInteger(index) ? change(table, index) : false;
  };
  function mergeCells(table, op) {
    if (hasMerge(table)) return false;
    const rect = modelRect(table, op);
    if (!rect) return false;
    for (let r = rect.top; r <= rect.bottom; r++)
      for (let c = rect.left; c <= rect.right; c++)
        if ((r !== rect.top || c !== rect.left) && cellText(table.rows[r].cells[c]) !== "") return false;
    const leader = table.rows[rect.top].cells[rect.left];
    leader.colSpan = rect.right - rect.left + 1;
    leader.rowSpan = rect.bottom - rect.top + 1;
    leader.hMerge = false;
    leader.vMerge = false;
    for (let r = rect.top; r <= rect.bottom; r++)
      for (let c = rect.left; c <= rect.right; c++) {
        if (r === rect.top && c === rect.left) continue;
        const cell = table.rows[r].cells[c];
        cell.colSpan = 1;
        cell.rowSpan = 1;
        cell.hMerge = c > rect.left;
        cell.vMerge = r > rect.top;
      }
    return true;
  }
  function splitCells(table, op) {
    const r = Math.trunc(Number(op?.row)),
      c = Math.trunc(Number(op?.column));
    if (!Number.isInteger(r) || !Number.isInteger(c)) return false;
    const leader = table.rows?.[r]?.cells?.[c];
    if (!leader || leader.hMerge || leader.vMerge) return false;
    const rowSpan = Math.max(1, Math.trunc(Number(leader.rowSpan) || 1)),
      colSpan = Math.max(1, Math.trunc(Number(leader.colSpan) || 1));
    if (
      (rowSpan === 1 && colSpan === 1) ||
      r + rowSpan > (table.rows || []).length ||
      c + colSpan > (table.columns || []).length
    )
      return false;
    leader.rowSpan = 1;
    leader.colSpan = 1;
    for (let rr = r; rr < r + rowSpan; rr++)
      for (let cc = c; cc < c + colSpan; cc++) {
        const cell = table.rows[rr].cells[cc];
        cell.hMerge = false;
        cell.vMerge = false;
        if (rr !== r || cc !== c) {
          cell.rowSpan = 1;
          cell.colSpan = 1;
        }
      }
    return true;
  }
  function fillCell(table, op) {
    const r = Math.trunc(Number(op?.row)),
      c = Math.trunc(Number(op?.column)),
      cell = table.rows?.[r]?.cells?.[c];
    if (!cell || cell.hMerge || cell.vMerge || (op.color !== null && !hexColor(op.color))) return false;
    cell.fill = op.color;
    return true;
  }
  function borderCell(table, op) {
    const r = Math.trunc(Number(op?.row)),
      c = Math.trunc(Number(op?.column)),
      side = String(op?.side || ""),
      cell = table.rows?.[r]?.cells?.[c];
    if (
      !cell ||
      cell.hMerge ||
      cell.vMerge ||
      !["left", "right", "top", "bottom"].includes(side) ||
      !hexColor(op.color) ||
      Number(op.widthEmu) <= 0
    )
      return false;
    if (!cell.borders || typeof cell.borders !== "object") cell.borders = {};
    cell.borders[side] = { color: op.color, widthEmu: Number(op.widthEmu) };
    return true;
  }
  function styleTable(table, op) {
    const styleId = normalizeTableStyleId(op?.styleId);
    if (!styleId) return false;
    table.styleId = styleId;
    return true;
  }
  const CHANGES = new Map([
    ["row.insert", atIndex(insertRow)],
    ["row.delete", atIndex(deleteRow)],
    ["column.insert", atIndex(insertColumn)],
    ["column.delete", atIndex(deleteColumn)],
    ["cells.merge", mergeCells],
    ["cells.split", splitCells],
    ["cell.fill", fillCell],
    ["cell.border", borderCell],
    ["table.style", styleTable],
  ]);
  function applyModelStructureOp(table, op) {
    const change = CHANGES.get(String(op?.kind || ""));
    return change ? change(table, op) : false;
  }
  function tablePlansForSlide(session, slide, part) {
    const baselineSlide = baselineSlideFor(session, part),
      current = (slide.objects || []).filter((o) => o.type === "table"),
      baseline = (baselineSlide?.objects || []).filter((o) => o.type === "table");
    if (current.length !== baseline.length)
      throw new Error(
        "Save Copy is blocked because imported table structure changed. Undo table insertion or removal first.",
      );
    const baseMap = new Map(baseline.map((t) => [tableKey(t), t])),
      plans = [];
    for (const table of current) {
      if (!table.pptP2Imported || !table.sourceRef || table.sourceRef.slidePart !== part)
        throw new Error("Save Copy is blocked because a table is not mapped to the imported PPTX source.");
      const base = baseMap.get(tableKey(table));
      if (!base) throw new Error("Save Copy is blocked because imported table identity changed.");
      const ops = Array.isArray(table.pptP2StructureOps) ? table.pptP2StructureOps.map(normalizedStructureOp) : [];
      let expected = base;
      if (ops.length) {
        if (ops.length > 200)
          throw new Error("Save Copy is blocked because too many table structure operations are pending.");
        expected = cloneJson(base);
        for (const op of ops)
          if (!applyModelStructureOp(expected, op))
            throw new Error("Save Copy is blocked because a table structure operation is invalid.");
      }
      if (tableStructureSignature(table) !== tableStructureSignature(expected))
        throw new Error(
          "Save Copy is blocked because table structure or formatting changed outside supported " +
            "row/column/merge/fill/border/style operations. Undo unsupported table geometry or style changes first.",
        );
      const textEdits = [];
      for (let r = 0; r < (table.rows || []).length; r++) {
        const row = table.rows[r],
          baseRow = expected.rows?.[r];
        for (let c = 0; c < (row.cells || []).length; c++) {
          const cell = row.cells[c],
            baseCell = baseRow?.cells?.[c];
          if (!baseCell) throw new Error("Save Copy is blocked because imported table cell structure changed.");
          if (cellText(cell) !== cellText(baseCell)) {
            if (cell.hMerge || cell.vMerge)
              throw new Error("Save Copy is blocked because a merged continuation cell was edited.");
            textEdits.push({ row: r, column: c, cell });
          }
        }
      }
      plans.push({ table, ops, textEdits });
    }
    return plans;
  }

  NS.PptxTableChanges = Object.freeze({ tablePlansForSlide, cloneJson, cellText });
})(globalThis);
