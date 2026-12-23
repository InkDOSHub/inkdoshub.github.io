// Turns the formatted text of an old Word file into blocks of HTML: paragraphs, tables, notes, headers and footers.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Documents = global.InkDOS2Documents || {});
  const { esc, u32 } = NS.LegacyDocContainer;
  const { charStyle, propsAt, paragraphStyle } = NS.LegacyDocFormatting;

  function richRangeHtml(text, cpStart, charRuns) {
    if (!text) return "<br>";
    let out = "",
      local = 0;
    while (local < text.length) {
      const cp = cpStart + local;
      const run = charRuns.find((r) => cp >= r.cp0 && cp < r.cp1),
        end = run ? Math.min(text.length, run.cp1 - cpStart) : local + 1;
      let chunk = text.slice(local, end).replace(/[\x13\x14\x15]/g, "");
      const pic = run && run.props && run.props.picture;
      chunk = chunk
        .split(pic ? /[\x01\x08]/ : "\x01")
        .map((x) => esc(x).replace(/\t/g, "&emsp;").replace(/\v/g, "<br>"))
        .join(
          pic
            ? '<img src="' +
                pic.url +
                '" alt="" style="width:' +
                pic.width +
                "px;height:" +
                pic.height +
                'px;max-width:100%">'
            : "",
        );
      const st = run ? charStyle(run.props) : "";
      if (chunk) out += st ? '<span style="' + st + '">' + chunk + "</span>" : chunk;
      local = Math.max(local + 1, end);
    }
    return out || "<br>";
  }
  function tableFromSegment(seg) {
    let rows = seg.split("\x07\x07").filter((x) => x.length);
    if (!rows.length) rows = [seg];
    const parsed = rows
      .map((r) => {
        const cells = r.split("\x07");
        while (cells.length && cells[cells.length - 1] === "") cells.pop();
        return cells.map((c) => c.replace(/[\x13\x14\x15]/g, ""));
      })
      .filter((r) => r.length);
    return parsed;
  }
  function blocksFromFormattedText(text, charRuns, papRuns, cpBase = 0) {
    const blocks = [];
    let start = 0,
      i = 0,
      pendingPage = false;
    while (i <= text.length) {
      if (i === text.length || text[i] === "\r") {
        const seg = text.slice(start, i);
        const pp = propsAt(papRuns, cpBase + Math.min(i, Math.max(start, i)));
        const breakBefore = pendingPage || !!pp.pageBreakBefore;
        pendingPage = false;
        if (seg.includes("\x07")) {
          const rows = tableFromSegment(seg),
            html =
              "<table><tbody>" +
              rows
                .map((r) => "<tr>" + r.map((c) => "<td>" + esc(c).replace(/\v/g, "<br>") + "</td>").join("") + "</tr>")
                .join("") +
              "</tbody></table>";
          blocks.push({
            type: "table",
            rows,
            text: rows.map((r) => r.join("\t")).join("\n"),
            html,
            breakBefore: breakBefore ? "page" : undefined,
          });
        } else {
          const st = paragraphStyle(pp),
            inner = richRangeHtml(seg, cpBase + start, charRuns),
            block = {
              type: "paragraph",
              text: seg.replace(/\v/g, "\n").replace(/[\x13\x14\x15]/g, ""),
              html: "<p" + (st ? ' style="' + st + '"' : "") + ">" + inner + "</p>",
            };
          if (breakBefore) block.breakBefore = "page";
          if (pp.listId) block.list = { id: pp.listId, level: pp.listLevel || 0 };
          blocks.push(block);
        }
        start = i + 1;
      }
      if (i < text.length && text[i] === "\f") {
        pendingPage = true;
        start = i + 1;
      }
      i++;
    }
    if (!blocks.length) blocks.push({ type: "paragraph", text: "", html: "<p><br></p>" });
    return blocks;
  }
  function textToBlocks(input) {
    return blocksFromFormattedText(String(input || ""), [], []);
  }
  // Field instructions (between 0x13 and 0x14, or 0x15 when there is no result) are replaced by the
  // 0x13 marker, which rendering drops; lengths are kept so CP-indexed formatting still lines up.
  function fieldResultsOnly(decoded) {
    const t = decoded.text;
    let out = "",
      depth = [];
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (c === "\x13") {
        depth.push(true);
        out += c;
        continue;
      }
      if (c === "\x14" && depth.length) {
        depth[depth.length - 1] = false;
        out += c;
        continue;
      }
      if (c === "\x15" && depth.length) {
        depth.pop();
        out += c;
        continue;
      }
      out += depth.some(Boolean) ? "\x13" : c;
    }
    return { ...decoded, text: out };
  }
  // Note reference marks (0x02, which rendering drops) are carried as a private-use character of the same
  // length and become sequential superscript numbers, in the text and in the notes.
  const NOTE_MARK = "\uE000";
  function numberNotes(blocks) {
    let n = 0,
      m = 0;
    for (const b of blocks) {
      if (!b.html || !b.html.includes(NOTE_MARK)) continue;
      b.html = b.html.replace(/\uE000/g, () => "<sup>" + ++n + "</sup>");
      b.text = String(b.text || "").replace(/\uE000/g, () => String(++m));
    }
    return blocks;
  }
  // First section's page header and footer (odd, else first-page, else even) from the header story.
  function headerFooterText(text, table, fib) {
    const st = fib.stories || {};
    if (!st.hdd || !fib.lcbPlcfHdd || fib.fcPlcfHdd + fib.lcbPlcfHdd > table.length) return {};
    const n = fib.lcbPlcfHdd / 4,
      cps = [];
    for (let i = 0; i < n; i++) cps.push(u32(table, fib.fcPlcfHdd + i * 4));
    const base = fib.ccpText + st.ftn,
      storyAt = (i) =>
        i + 1 < n && cps[i + 1] > cps[i]
          ? text
              .slice(base + cps[i], base + cps[i + 1])
              .replace(/[\x13\x14\x15\x01\x08]/g, "")
              .replace(/[\r\v\x07]+/g, " ")
              .replace(/\s+/g, " ")
              .trim()
          : "",
      pick = (ids) => ids.map(storyAt).find(Boolean) || "";
    return { headerText: pick([7, 10, 6]), footerText: pick([9, 11, 8]) };
  }
  function storyBlocks(decoded, fib, charRuns, papRuns) {
    const t = decoded.text.replace(/\x02/g, NOTE_MARK),
      st = fib.stories || {},
      main = fib.ccpText || t.length,
      body = numberNotes(blocksFromFormattedText(t.slice(0, main), charRuns, papRuns));
    if (t.length <= main) return body;
    const story = (cp, len) => {
        const s = t.slice(cp, cp + len).replace(/\r+$/, "");
        return /[^\r\uE000\x02\x03\x04\x13\x14\x15\s]/.test(s)
          ? numberNotes(blocksFromFormattedText(s, charRuns, papRuns, cp))
          : [];
      },
      edn0 = main + st.ftn + st.hdd + st.mcr + st.atn,
      gap = { type: "paragraph", text: "", html: "<p><br></p>" };
    let out = body;
    for (const extra of [
      story(edn0 + st.edn, st.txbx),
      story(main, st.ftn),
      story(edn0, st.edn),
      story(edn0 - st.atn, st.atn),
    ])
      if (extra.length) out = out.concat([gap], extra);
    return out;
  }

  NS.LegacyDocHtml = Object.freeze({
    fieldResultsOnly,
    storyBlocks,
    headerFooterText,
    richRangeHtml,
    textToBlocks,
    blocksFromFormattedText,
  });
})(globalThis);
