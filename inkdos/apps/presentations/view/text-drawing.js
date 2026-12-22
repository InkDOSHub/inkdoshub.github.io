// How the text of a slide is drawn: paragraphs, bullets and numbers, fonts and line heights.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { EMU } = NS.ShapeDrawing;
  // Office font name, then its bundled metric-compatible face (same line breaks where the Office font is missing), then Arial.
  const FONT_ALIASES = [
    [/^calibri(\s|$)/i, '"InkDOS Sans"'],
    [/^cambria(\s|$)/i, '"InkDOS Serif"'],
  ];
  // PowerPoint "single" line height = font ascent + descent + line gap (font units), so it depends on the face.
  const LINE_FACTORS = [
    [/^calibri/i, 1.22],
    [/^cambria/i, 1.172],
    [/^arial/i, 1.15],
    [/^times/i, 1.15],
    [/^tahoma/i, 1.207],
    [/^verdana/i, 1.215],
    [/^century gothic/i, 1.226],
    [/^georgia/i, 1.136],
    [/^courier/i, 1.133],
    [/^segoe/i, 1.33],
    [/^trebuchet/i, 1.16],
  ];
  function lineFactor(name) {
    const n = String(name || "").trim();
    return (LINE_FACTORS.find(([re]) => re.test(n)) || [0, 1.2])[1];
  }
  const ROMAN = [
    [1000, "m"],
    [900, "cm"],
    [500, "d"],
    [400, "cd"],
    [100, "c"],
    [90, "xc"],
    [50, "l"],
    [40, "xl"],
    [10, "x"],
    [9, "ix"],
    [5, "v"],
    [4, "iv"],
    [1, "i"],
  ];
  function autoNumberLabel(type, n) {
    const t = String(type || "arabicPeriod");
    let core = String(n);
    if (/^alpha/.test(t)) {
      let k = n,
        str = "";
      while (k > 0) {
        k--;
        str = String.fromCharCode(97 + (k % 26)) + str;
        k = Math.floor(k / 26);
      }
      core = str;
    } else if (/^roman/.test(t)) {
      let k = n,
        str = "";
      for (const [v, r] of ROMAN)
        while (k >= v) {
          str += r;
          k -= v;
        }
      core = str;
    }
    if (/Uc/.test(t)) core = core.toUpperCase();
    return /ParenBoth$/.test(t)
      ? `(${core})`
      : /ParenR$/.test(t)
        ? `${core})`
        : /Plain$/.test(t)
          ? core
          : /Minus$/.test(t)
            ? `- ${core} -`
            : `${core}.`;
  }
  // Missing faces fall back by design class: serif and monospace families keep their class instead of turning into Arial.
  // The names a font of this class may start with.
  const SERIF_FACES = new RegExp(
    "^(" +
      "constantia|georgia|times|garamond|book antiqua|palatino|century schoolbook|bookman|baskerville|" +
      "bodoni|rockwell|perpetua|goudy|caladea|liberation serif|dejavu serif|noto serif|sylfaen|" +
      "high tower|centaur|californian|bell mt|calisto|lucida bright|cambria|bell|minion|charter|didot|" +
      "hoefler" +
      ")",
    "i",
  );
  const WIDE_SERIF_FACES = /^(georgia|bookman|century schoolbook|rockwell|lucida bright|charter)/i;
  const MONO_FACES = new RegExp(
    "^(" +
      "courier|ms mincho|ms gothic|consolas|lucida console|lucida sans typewriter|monaco|menlo|" +
      "andale mono|source code|liberation mono|dejavu sans mono" +
      ")",
    "i",
  );
  function classStack(name) {
    if (MONO_FACES.test(name)) return '"Courier New", monospace';
    if (WIDE_SERIF_FACES.test(name)) return 'Georgia, "InkDOS Serif", serif';
    if (SERIF_FACES.test(name)) return '"Times New Roman", "Liberation Serif", "InkDOS Serif", serif';
    return "Arial, sans-serif";
  }
  function fontStack(name) {
    const n = String(name || "").trim(),
      alias = FONT_ALIASES.find(([re]) => re.test(n));
    return `${JSON.stringify(n)}, ${alias ? alias[1] + ", " : ""}` + classStack(n);
  }
  const isLegacyPpt = (o) => String(o.richSource || "").startsWith("ppt-legacy");
  // The number of a numbered paragraph, or null. counters: one per level, for the text so far.
  function nextNumber(p, counters) {
    const lvl = Math.max(0, p.level || 0);
    counters.length = Math.min(counters.length, lvl + 1);
    if (p.autoNumber) {
      const c = counters[lvl];
      counters[lvl] =
        c && c.type === p.autoNumber.type
          ? { type: c.type, n: c.n + 1 }
          : { type: p.autoNumber.type, n: p.autoNumber.startAt || 1 };
      return autoNumberLabel(p.autoNumber.type, counters[lvl].n);
    }
    if (p.runs?.some((r) => String(r.text || "").trim())) counters[lvl] = null;
    return null;
  }
  function setIndent(line, p, o) {
    if (p.marginLeftPt != null) {
      const inner = Math.max(1, (o.w - (o.marginLeftEmu || 0) - (o.marginRightEmu || 0)) / EMU),
        k = inner < p.marginLeftPt * 2 ? 0 : p.marginLeftPt > inner * 0.4 ? (inner * 0.4) / p.marginLeftPt : 1;
      line.style.paddingLeft = Math.max(0, p.marginLeftPt * k) + "px";
      line.style.textIndent = (p.indentPt || 0) * k + "px";
    } else line.style.paddingLeft = Math.max(0, p.level || 0) * 18 + "px";
  }
  // lineFont: the size of the largest letters of the paragraph
  function setLineHeight(line, p, o, lineFont) {
    line.style.fontSize = lineFont + "px";
    line.style.lineHeight =
      (p.lineSpacingPt != null
        ? p.lineSpacingPt * (o.autoFitScale || 1)
        : lineFont *
          (p.lineSpacing || 1.0) *
          (isLegacyPpt(o) || (o.autoFit === "normal" && o.autoFitLineReduction)
            ? lineFactor((p.runs || []).find((r) => r.fontFamily)?.fontFamily || o.fontFamily)
            : 1) *
          (o.autoFit === "normal" && o.autoFitLineReduction ? 1 - o.autoFitLineReduction : 1)) + "px";
    if (parseFloat(line.style.lineHeight) < lineFont) line.style.minHeight = line.style.lineHeight;
    if (p.spaceBeforePt) line.style.marginTop = p.spaceBeforePt + "px";
    if (p.spaceAfterPt) line.style.marginBottom = p.spaceAfterPt + "px";
  }
  function bulletNode(p, numberLabel, lineFont) {
    const bullet = document.createElement("span");
    bullet.className = "slide-bullet";
    bullet.textContent = (numberLabel || p.bullet) + " ";
    const bc = p.bulletColor || (p.runs || []).find((r) => r.text && r.text.trim() && r.color)?.color;
    if (bc) bullet.style.color = bc;
    if (p.bulletSizePct && !numberLabel) bullet.style.fontSize = (lineFont * p.bulletSizePct) / 100 + "px";
    if (p.marginLeftPt != null && (p.indentPt || 0) < 0) {
      bullet.style.display = "inline-block";
      bullet.style.minWidth = -p.indentPt + "px";
      bullet.style.textIndent = "0";
    }
    return bullet;
  }
  // A run: letters with the same look
  function runNode(r, o) {
    const span = document.createElement("span");
    span.textContent = r.text || "";
    span.style.fontSize = (r.fontSizePt || o.fontSizePt || 24) * (o.autoFitScale || 1) + "px";
    span.style.fontWeight = r.bold ? "700" : "400";
    span.style.fontStyle = r.italic ? "italic" : "normal";
    span.style.textDecoration = r.underline ? "underline" : "none";
    span.style.textTransform = r.caps ? "uppercase" : "none";
    if (r.shadow) span.style.textShadow = "0.06em 0.06em 0.04em rgba(0,0,0,.55)";
    if (r.color) span.style.color = r.color;
    if (r.fontFamily) span.style.fontFamily = fontStack(r.fontFamily);
    if (Number.isFinite(Number(r.charSpacingPt)) && Number(r.charSpacingPt) !== 0)
      span.style.letterSpacing = Number(r.charSpacingPt) * (o.autoFitScale || 1) + "px";
    return span;
  }
  function renderParagraphs(host, o) {
    host.replaceChildren();
    const pars =
      Array.isArray(o.paragraphs) && o.paragraphs.length
        ? o.paragraphs
        : NS.PresentationModel.normalizeParagraphs(null, o.text, o);
    const counters = [];
    for (const p of pars) {
      const line = document.createElement("div");
      line.className = "slide-paragraph";
      const numberLabel = nextNumber(p, counters);
      line.style.textAlign = p.align || o.align || "left";
      if (o.wrap === "none") line.style.whiteSpace = "pre";
      if (p.tabSizePt) line.style.tabSize = p.tabSizePt + "px";
      if (isLegacyPpt(o) && (p.runs || []).some((r) => /\t/.test(r.text || "") && /\S/.test(r.text || "")))
        line.style.whiteSpace = "pre";
      setIndent(line, p, o);
      const lineFont = Math.max(
        1,
        ...(p.runs || []).map((r) => (r.fontSizePt || o.fontSizePt || 24) * (o.autoFitScale || 1)),
      );
      setLineHeight(line, p, o, lineFont);
      if (numberLabel || p.bullet) line.appendChild(bulletNode(p, numberLabel, lineFont));
      for (const r of p.runs || []) line.appendChild(runNode(r, o));
      host.appendChild(line);
    }
  }

  NS.TextDrawing = Object.freeze({ isLegacyPpt, renderParagraphs });
})(globalThis);
