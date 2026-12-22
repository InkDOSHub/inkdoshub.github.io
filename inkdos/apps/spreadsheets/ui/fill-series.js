// The fill handle: repeats the selected cells, or continues a series of numbers, over the range it is dragged to.
(function (root) {
  "use strict";
  const NS = (root.InkDOS2Spreadsheets = root.InkDOS2Spreadsheets || {});
  const { clone, shiftFormula, cellNeedsXlsx } = NS.CellCopies;
  function fillPlan(source, target) {
    const down = Math.max(0, target.r - source.r2),
      up = Math.max(0, source.r1 - target.r),
      right = Math.max(0, target.c - source.c2),
      left = Math.max(0, source.c1 - target.c),
      vertical = Math.max(down, up),
      horizontal = Math.max(right, left);
    if (!vertical && !horizontal) return null;
    if (vertical >= horizontal)
      return {
        axis: "row",
        direction: down ? 1 : -1,
        range: { r1: Math.min(source.r1, target.r), c1: source.c1, r2: Math.max(source.r2, target.r), c2: source.c2 },
      };
    return {
      axis: "column",
      direction: right ? 1 : -1,
      range: { r1: source.r1, c1: Math.min(source.c1, target.c), r2: source.r2, c2: Math.max(source.c2, target.c) },
    };
  }
  function numericSeed(cell) {
    if (!cell || cell.f || typeof cell.v !== "number" || !Number.isFinite(cell.v)) return null;
    return cell.v;
  }
  function arithmeticSeed(values) {
    if (values.length < 2) return null;
    const step = values[1] - values[0];
    for (let i = 2; i < values.length; i++) if (Math.abs(values[i] - values[i - 1] - step) > 1e-9) return null;
    return step;
  }
  function create({ session, selection, editor, sheet, ref, isDelimited, ensureXlsxFor, numericDisplay }) {
    function fillRange(source, target, { ctrlKey = false } = {}) {
      if (!session.book?.loaded || !sheet()) return false;
      const plan = fillPlan(source, target);
      if (!plan) return false;
      const s = sheet(),
        sourceCells = [];
      for (let r = source.r1; r <= source.r2; r++)
        for (let c = source.c1; c <= source.c2; c++) sourceCells.push(s.cells.get(ref(r, c)) || null);
      const apply = () =>
        editor.mutate(
          "Fill cells",
          (ws) => {
            const rows = source.r2 - source.r1 + 1,
              cols = source.c2 - source.c1 + 1,
              oneDimensional = plan.axis === "row" ? cols === 1 : rows === 1,
              axisLength = plan.axis === "row" ? rows : cols,
              ordered = [];
            if (oneDimensional) {
              if (plan.axis === "row")
                for (let r = source.r1; r <= source.r2; r++) ordered.push(ws.cells.get(ref(r, source.c1)) || null);
              else for (let c = source.c1; c <= source.c2; c++) ordered.push(ws.cells.get(ref(source.r1, c)) || null);
            }
            const numeric = ordered.map(numericSeed),
              allNumeric = oneDimensional && numeric.length === axisLength && numeric.every((v) => v != null),
              step = allNumeric && axisLength >= 2 ? arithmeticSeed(numeric) : null,
              useSeries = allNumeric && ((axisLength >= 2 && step != null) || (axisLength === 1 && ctrlKey)),
              seriesStep = axisLength === 1 ? 1 : step;
            function writeNumeric(r, c, value, template) {
              const cell = clone(template) || { v: "", f: "", styleId: 0, style: {}, t: "n", display: "" };
              if (isDelimited()) {
                const text = String(value);
                cell.v = text;
                cell.f = "";
                cell.t = "s";
                cell.display = text;
              } else {
                cell.v = value;
                cell.f = "";
                cell.t = "n";
                cell.display = numericDisplay(value, cell);
              }
              delete cell.calculated;
              delete cell.calculatedRaw;
              ws.cells.set(ref(r, c), cell);
            }
            function copyFrom(r, c, sr, sc) {
              const sourceCell = ws.cells.get(ref(sr, sc));
              const key = ref(r, c);
              if (!sourceCell) {
                ws.cells.delete(key);
                return;
              }
              const cell = clone(sourceCell);
              if (cell.f) cell.f = shiftFormula(cell.f, r - sr, c - sc);
              delete cell.calculated;
              delete cell.calculatedRaw;
              cell.display = cell.f ? "=" + cell.f : String(cell.v ?? "");
              ws.cells.set(key, cell);
            }
            for (let r = plan.range.r1; r <= plan.range.r2; r++)
              for (let c = plan.range.c1; c <= plan.range.c2; c++) {
                if (r >= source.r1 && r <= source.r2 && c >= source.c1 && c <= source.c2) continue;
                if (useSeries) {
                  if (plan.axis === "row") {
                    const distance = plan.direction > 0 ? r - source.r2 : source.r1 - r,
                      base = plan.direction > 0 ? numeric[numeric.length - 1] : numeric[0],
                      template =
                        plan.direction > 0
                          ? ordered[(distance - 1) % axisLength]
                          : ordered[axisLength - 1 - ((distance - 1) % axisLength)];
                    writeNumeric(r, c, base + seriesStep * distance * plan.direction, template);
                  } else {
                    const distance = plan.direction > 0 ? c - source.c2 : source.c1 - c,
                      base = plan.direction > 0 ? numeric[numeric.length - 1] : numeric[0],
                      template =
                        plan.direction > 0
                          ? ordered[(distance - 1) % axisLength]
                          : ordered[axisLength - 1 - ((distance - 1) % axisLength)];
                    writeNumeric(r, c, base + seriesStep * distance * plan.direction, template);
                  }
                  continue;
                }
                if (plan.axis === "row") {
                  const offset = plan.direction > 0 ? r - source.r2 - 1 : source.r1 - r - 1,
                    sr = plan.direction > 0 ? source.r1 + (offset % rows) : source.r2 - (offset % rows);
                  copyFrom(r, c, sr, c);
                } else {
                  const offset = plan.direction > 0 ? c - source.c2 - 1 : source.c1 - c - 1,
                    sc = plan.direction > 0 ? source.c1 + (offset % cols) : source.c2 - (offset % cols);
                  copyFrom(r, c, r, sc);
                }
              }
            ws.maxR = Math.max(ws.maxR, plan.range.r2);
            ws.maxC = Math.max(ws.maxC, plan.range.c2);
            selection.select(plan.range.r1, plan.range.c1, ws, false);
            selection.select(plan.range.r2, plan.range.c2, ws, true);
          },
          { rebuild: true },
        );
      if (sourceCells.some(cellNeedsXlsx) && isDelimited())
        return ensureXlsxFor("Fill formulas or formatting").then((ok) => (ok ? apply() : false));
      return apply();
    }
    return Object.freeze({ fillRange });
  }
  NS.FillSeries = Object.freeze({ create });
})(globalThis);
