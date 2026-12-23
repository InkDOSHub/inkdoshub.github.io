// Copy and paste of cells: inside the app with formulas and formatting, to and from other programs as text.
(function (root) {
  "use strict";
  const NS = (root.InkDOS2Spreadsheets = root.InkDOS2Spreadsheets || {});
  const CLIPBOARD_MIME = "application/x-inkdos-spreadsheet-cells+json";
  const { clone, assignPlainTextPaste, shiftFormula, cellNeedsXlsx, payloadNeedsXlsx } = NS.CellCopies;
  function create(tools) {
    const { session, chrome, selection, editor, sheet, ref, viewOnly, isDelimited, ensureXlsxFor, runCommand } = tools;
    function copyPayload() {
      if (!session.book?.loaded || !sheet()) return null;
      const q = selection.range,
        cells = [];
      for (let r = q.r1; r <= q.r2; r++)
        for (let c = q.c1; c <= q.c2; c++) cells.push({ r, c, cell: clone(sheet().cells.get(ref(r, c)) || null) });
      return {
        kind: "inkdos-spreadsheet-cells",
        version: 1,
        origin: { r: q.r1, c: q.c1 },
        rows: q.r2 - q.r1 + 1,
        cols: q.c2 - q.c1 + 1,
        cells,
      };
    }
    function pastePayload(payload) {
      if (
        !session.book?.loaded ||
        !payload ||
        payload.kind !== "inkdos-spreadsheet-cells" ||
        payload.version !== 1 ||
        !payload.origin ||
        !Array.isArray(payload.cells)
      )
        return false;
      const apply = () => {
        const target = { r: selection.active.r, c: selection.active.c },
          dr = target.r - Number(payload.origin.r),
          dc = target.c - Number(payload.origin.c);
        return editor.mutate(
          "Paste cells",
          (s) => {
            for (const entry of payload.cells) {
              if (!Number.isInteger(entry?.r) || !Number.isInteger(entry?.c)) continue;
              const r = entry.r + dr,
                c = entry.c + dc;
              if (r < 0 || c < 0) continue;
              const k = ref(r, c);
              if (!entry.cell) {
                s.cells.delete(k);
                continue;
              }
              const cell = clone(entry.cell);
              if (cell.f) cell.f = shiftFormula(cell.f, dr, dc);
              delete cell.calculated;
              delete cell.calculatedRaw;
              if (isDelimited() && !cellNeedsXlsx(cell)) {
                const text = String(cell.v ?? "");
                cell.v = text;
                cell.t = "s";
                cell.f = "";
                cell.display = text;
              } else cell.display = cell.f ? "=" + cell.f : String(cell.v ?? "");
              s.cells.set(k, cell);
              s.maxR = Math.max(s.maxR, r);
              s.maxC = Math.max(s.maxC, c);
            }
          },
          { rebuild: true },
        );
      };
      if (payloadNeedsXlsx(payload) && isDelimited())
        return ensureXlsxFor("Paste formulas or formatting").then((ok) => (ok ? apply() : false));
      return apply();
    }
    function copy(e) {
      if (!session.book?.loaded) return;
      const payload = runCommand("edit.copyPayload"),
        q = selection.range,
        rows = [];
      for (let r = q.r1; r <= q.r2; r++) {
        const row = [];
        for (let c = q.c1; c <= q.c2; c++) row.push(NS.GridDisplay.display(sheet().cells.get(ref(r, c))));
        rows.push(row.join("\t"));
      }
      e.clipboardData?.setData("text/plain", rows.join("\n"));
      if (payload)
        try {
          e.clipboardData?.setData(CLIPBOARD_MIME, JSON.stringify(payload));
        } catch {}
      e.preventDefault();
      chrome.toast("Copied");
    }
    async function pastePlainText(text) {
      if (viewOnly()) return false;
      const rows = text
        .replace(/\r/g, "")
        .split("\n")
        .map((x) => x.split("\t"));
      if (
        rows.some((row) => row.some((value) => String(value).startsWith("="))) &&
        !(await ensureXlsxFor("Paste formulas"))
      )
        return false;
      return editor.mutate(
        "Paste cells",
        () => {
          rows.forEach((row, ri) =>
            row.forEach((value, ci) => {
              const r = selection.active.r + ri,
                c = selection.active.c + ci;
              if (r > sheet().maxR) sheet().maxR = r;
              if (c > sheet().maxC) sheet().maxC = c;
              const cell = editor.ensureCell(r, c);
              assignPlainTextPaste(cell, value, isDelimited());
              delete cell.calculated;
              delete cell.calculatedRaw;
            }),
          );
        },
        { rebuild: true },
      );
    }
    async function paste(e) {
      if (!session.book?.loaded) return;
      let semantic = null;
      try {
        const raw = e.clipboardData?.getData(CLIPBOARD_MIME);
        if (raw) semantic = JSON.parse(raw);
      } catch {}
      if (semantic) {
        e.preventDefault();
        const needsXlsx = payloadNeedsXlsx(semantic),
          pasted = await runCommand("edit.pastePayload", semantic);
        if (pasted || needsXlsx) return;
      }
      const text = e.clipboardData?.getData("text/plain");
      if (text == null) return;
      e.preventDefault();
      await pastePlainText(text);
    }
    return Object.freeze({ copyPayload, pastePayload, copy, paste });
  }
  NS.CellClipboard = Object.freeze({ create });
})(globalThis);
