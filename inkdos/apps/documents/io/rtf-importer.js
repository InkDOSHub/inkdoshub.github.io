// Reads an RTF file into blocks of HTML.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Documents = global.InkDOS2Documents || {});
  const MAX_BYTES = Infinity,
    MAX_BLOCKS = Infinity,
    MAX_DEPTH = 96,
    MAX_TEXT = Infinity;
  const esc = (s) =>
    String(s ?? "").replace(/[&<>\"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '\"': "&quot;" })[c] || c);
  function error(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }
  function decode(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer || 0);
    if (!bytes.length) throw error("rtf-empty", "The selected RTF file is empty.");
    if (bytes.length > MAX_BYTES) throw error("rtf-too-large", "RTF import is limited to 16 MB per file.");
    let text;
    try {
      text = new TextDecoder("windows-1252").decode(bytes);
    } catch (_) {
      text = new TextDecoder("latin1").decode(bytes);
    }
    if (!/^\s*\{\\rtf\d+/i.test(text))
      throw error("rtf-signature", "The selected file does not contain a valid RTF header.");
    return text;
  }
  function group(source, control) {
    const needle = "\\" + control;
    let start = -1;
    for (let i = 0; i < source.length; i++) {
      if (source[i] !== "{") continue;
      let j = i + 1;
      while (/\s/.test(source[j] || "")) j++;
      if (source.slice(j, j + needle.length).toLowerCase() === needle.toLowerCase()) {
        start = i;
        break;
      }
    }
    if (start < 0) return "";
    let depth = 0,
      escaped = false;
    for (let i = start; i < source.length; i++) {
      const ch = source[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) return source.slice(start, i + 1);
    }
    return "";
  }
  function parseFonts(source) {
    const g = group(source, "fonttbl"),
      out = {};
    if (!g) return out;
    const re = /\{\\f(-?\d+)(?:[^{};]|\\['{}\\])*(?:\\fcharset\d+)?(?:[^{};]|\\['{}\\])*?\s([^;{}]+);/g;
    let m;
    while ((m = re.exec(g))) {
      const id = Number(m[1]),
        name = m[2]
          .replace(/\\[a-z]+-?\d* ?/gi, "")
          .replace(/\\['{}\\]/g, "")
          .trim();
      if (Number.isFinite(id) && name) out[id] = name.slice(0, 120);
    }
    return out;
  }
  function parseColors(source) {
    const g = group(source, "colortbl"),
      out = [null];
    if (!g) return out;
    const body = g.replace(/^\{\\colortbl\s*/i, "").replace(/\}$/, "");
    for (const part of body.split(";").slice(1)) {
      const r = Number((part.match(/\\red(\d+)/i) || [])[1] || 0),
        gg = Number((part.match(/\\green(\d+)/i) || [])[1] || 0),
        b = Number((part.match(/\\blue(\d+)/i) || [])[1] || 0);
      out.push("#" + [r, gg, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join(""));
    }
    return out;
  }
  function defaultState() {
    return {
      bold: false,
      italic: false,
      underline: false,
      strike: false,
      vert: "",
      font: 0,
      sizePt: 11,
      color: 0,
      highlight: 0,
      align: "left",
      leftTwips: 0,
      rightTwips: 0,
      firstTwips: 0,
      beforeTwips: 0,
      afterTwips: 0,
      lineTwips: 0,
      uc: 1,
      skip: false,
      star: false,
    };
  }
  function clone(s) {
    return { ...s };
  }
  function css(s, fonts, colors) {
    const a = [];
    if (s.bold) a.push("font-weight:700");
    if (s.italic) a.push("font-style:italic");
    const d = [];
    if (s.underline) d.push("underline");
    if (s.strike) d.push("line-through");
    if (d.length) a.push("text-decoration:" + d.join(" "));
    if (s.vert === "sub") a.push("vertical-align:sub", "font-size:.83em");
    if (s.vert === "super") a.push("vertical-align:super", "font-size:.83em");
    if (s.sizePt) a.push("font-size:" + s.sizePt + "pt");
    const f = fonts[s.font];
    if (f) a.push("font-family:'" + String(f).replace(/[\\\"'<>;{}]/g, "") + "',Arial,sans-serif");
    if (colors[s.color]) a.push("color:" + colors[s.color]);
    if (colors[s.highlight]) a.push("background-color:" + colors[s.highlight]);
    return a.join(";");
  }
  function pcss(s) {
    const a = [];
    if (s.align === "center") a.push("text-align:center");
    else if (s.align === "right") a.push("text-align:right");
    else if (s.align === "justify") a.push("text-align:justify");
    if (s.leftTwips) a.push("margin-left:" + s.leftTwips / 20 + "pt");
    if (s.rightTwips) a.push("margin-right:" + s.rightTwips / 20 + "pt");
    if (s.firstTwips) a.push("text-indent:" + s.firstTwips / 20 + "pt");
    if (s.beforeTwips) a.push("margin-top:" + s.beforeTwips / 20 + "pt");
    if (s.afterTwips) a.push("margin-bottom:" + s.afterTwips / 20 + "pt");
    if (s.lineTwips > 0) a.push("line-height:" + s.lineTwips / 20 + "pt");
    return a.join(";");
  }
  function sameRun(a, b) {
    return (
      a.bold === b.bold &&
      a.italic === b.italic &&
      a.underline === b.underline &&
      a.strike === b.strike &&
      a.vert === b.vert &&
      a.font === b.font &&
      a.sizePt === b.sizePt &&
      a.color === b.color &&
      a.highlight === b.highlight
    );
  }
  function cp1252(hex) {
    const b = parseInt(hex, 16);
    if (!Number.isFinite(b)) return "";
    try {
      return new TextDecoder("windows-1252").decode(Uint8Array.of(b));
    } catch (_) {
      return String.fromCharCode(b);
    }
  }
  // Groups that are not text of the document.
  const destinationWords = new Set([
    "fonttbl",
    "colortbl",
    "stylesheet",
    "info",
    "pict",
    "object",
    "objdata",
    "datastore",
    "themedata",
    "generator",
    "xmlnstbl",
    "listtable",
    "listoverridetable",
    "rsidtbl",
    "filetbl",
    "revtbl",
    "header",
    "headerl",
    "headerr",
    "headerf",
    "footer",
    "footerl",
    "footerr",
    "footerf",
    "annotation",
    "comment",
    "footnote",
  ]);
  // The text read so far, and the formatting that is valid at the point where the reader is.
  function newText(source) {
    const state = defaultState();
    return {
      fonts: parseFonts(source),
      colors: parseColors(source),
      stack: [],
      blocks: [],
      state,
      depth: 0,
      runState: clone(state),
      runText: "",
      runs: [],
      paragraphState: clone(state),
      hardBreak: false,
      totalText: 0,
      skipFallback: 0,
    };
  }
  function flushRun(rtf) {
    if (!rtf.runText) return;
    const text = rtf.runText;
    rtf.runText = "";
    if (!text) return;
    const style = css(rtf.runState, rtf.fonts, rtf.colors);
    rtf.runs.push(style ? '<span style="' + style + '">' + esc(text) + "</span>" : esc(text));
    rtf.totalText += text.length;
    if (rtf.totalText > MAX_TEXT) throw error("rtf-text-limit", "RTF text exceeds the supported import limit.");
  }
  function append(rtf, text) {
    if (!text || rtf.state.skip) return;
    if (rtf.skipFallback > 0) {
      const take = Math.min(rtf.skipFallback, text.length);
      rtf.skipFallback -= take;
      text = text.slice(take);
      if (!text) return;
    }
    if (!sameRun(rtf.runState, rtf.state)) {
      flushRun(rtf);
      rtf.runState = clone(rtf.state);
    }
    rtf.runText += text;
  }
  function finishParagraph(rtf, force = false) {
    flushRun(rtf);
    if (!rtf.runs.length && !force) {
      rtf.paragraphState = clone(rtf.state);
      return;
    }
    if (rtf.blocks.length >= MAX_BLOCKS)
      throw error("rtf-block-limit", "RTF contains too many paragraphs for safe local import.");
    const style = pcss(rtf.paragraphState),
      html = "<p" + (style ? ' style="' + style + '"' : "") + ">" + (rtf.runs.join("") || "<br>") + "</p>";
    const plain = html
      .replace(/<br\s*\/?>(?=)/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ");
    rtf.blocks.push({
      type: "p",
      html,
      text: plain,
      outlineLevel: 0,
      softPageBreakBefore: false,
      hardPageBreakBefore: rtf.hardBreak,
      keepNext: false,
      styleId: "",
      sourceIndex: null,
      sourceSubIndex: 0,
      pageSpec: NS.PageSpec.defaultSpec(),
    });
    rtf.runs = [];
    rtf.hardBreak = false;
    rtf.paragraphState = clone(rtf.state);
  }
  // What each control word does; n is the number after the word, or null.
  const CONTROL_WORDS = {
    __proto__: null, // the words come from the file
    b(rtf, n) {
      flushRun(rtf);
      rtf.state.bold = n !== 0;
    },
    i(rtf, n) {
      flushRun(rtf);
      rtf.state.italic = n !== 0;
    },
    ul(rtf, n) {
      flushRun(rtf);
      rtf.state.underline = n !== 0;
    },
    ulnone(rtf) {
      flushRun(rtf);
      rtf.state.underline = false;
    },
    strike(rtf, n) {
      flushRun(rtf);
      rtf.state.strike = n !== 0;
    },
    super(rtf) {
      flushRun(rtf);
      rtf.state.vert = "super";
    },
    sub(rtf) {
      flushRun(rtf);
      rtf.state.vert = "sub";
    },
    nosupersub(rtf) {
      flushRun(rtf);
      rtf.state.vert = "";
    },
    plain(rtf) {
      flushRun(rtf);
      rtf.state = {
        ...defaultState(),
        align: rtf.state.align,
        leftTwips: rtf.state.leftTwips,
        rightTwips: rtf.state.rightTwips,
        firstTwips: rtf.state.firstTwips,
        beforeTwips: rtf.state.beforeTwips,
        afterTwips: rtf.state.afterTwips,
        lineTwips: rtf.state.lineTwips,
        uc: rtf.state.uc,
        skip: rtf.state.skip,
        star: rtf.state.star,
      };
      rtf.runState = clone(rtf.state);
    },
    fs(rtf, n) {
      if (n && n > 0 && n < 400) {
        flushRun(rtf);
        rtf.state.sizePt = n / 2;
      }
    },
    f(rtf, n) {
      if (n != null) {
        flushRun(rtf);
        rtf.state.font = n;
      }
    },
    cf(rtf, n) {
      if (n != null) {
        flushRun(rtf);
        rtf.state.color = n;
      }
    },
    highlight(rtf, n) {
      if (n != null) {
        flushRun(rtf);
        rtf.state.highlight = n;
      }
    },
    qc(rtf) {
      rtf.state.align = "center";
      rtf.paragraphState.align = "center";
    },
    qr(rtf) {
      rtf.state.align = "right";
      rtf.paragraphState.align = "right";
    },
    qj(rtf) {
      rtf.state.align = "justify";
      rtf.paragraphState.align = "justify";
    },
    ql(rtf) {
      rtf.state.align = "left";
      rtf.paragraphState.align = "left";
    },
    li(rtf, n) {
      if (n != null) {
        rtf.state.leftTwips = n;
        rtf.paragraphState.leftTwips = n;
      }
    },
    ri(rtf, n) {
      if (n != null) {
        rtf.state.rightTwips = n;
        rtf.paragraphState.rightTwips = n;
      }
    },
    fi(rtf, n) {
      if (n != null) {
        rtf.state.firstTwips = n;
        rtf.paragraphState.firstTwips = n;
      }
    },
    sb(rtf, n) {
      if (n != null) {
        rtf.state.beforeTwips = n;
        rtf.paragraphState.beforeTwips = n;
      }
    },
    sa(rtf, n) {
      if (n != null) {
        rtf.state.afterTwips = n;
        rtf.paragraphState.afterTwips = n;
      }
    },
    sl(rtf, n) {
      if (n != null && n > 0) {
        rtf.state.lineTwips = n;
        rtf.paragraphState.lineTwips = n;
      }
    },
    pard(rtf) {
      rtf.state = {
        ...rtf.state,
        align: "left",
        leftTwips: 0,
        rightTwips: 0,
        firstTwips: 0,
        beforeTwips: 0,
        afterTwips: 0,
        lineTwips: 0,
      };
      rtf.paragraphState = clone(rtf.state);
    },
    par(rtf) {
      finishParagraph(rtf, true);
      rtf.paragraphState = clone(rtf.state);
    },
    line(rtf) {
      append(rtf, "\n");
    },
    tab(rtf) {
      append(rtf, "\t");
    },
    page(rtf) {
      finishParagraph(rtf, false);
      rtf.hardBreak = true;
    },
    sect(rtf) {
      finishParagraph(rtf, false);
      rtf.hardBreak = true;
    },
    uc(rtf, n) {
      if (n != null) rtf.state.uc = Math.max(0, Math.min(16, n));
    },
    u(rtf, n) {
      if (n != null) {
        let cp = n;
        if (cp < 0) cp += 65536;
        append(rtf, String.fromCharCode(cp));
        rtf.skipFallback = rtf.state.uc;
      }
    },
    emdash(rtf) {
      append(rtf, "—");
    },
    endash(rtf) {
      append(rtf, "–");
    },
    bullet(rtf) {
      append(rtf, "•");
    },
    lquote(rtf) {
      append(rtf, "‘");
    },
    rquote(rtf) {
      append(rtf, "’");
    },
    ldblquote(rtf) {
      append(rtf, "“");
    },
    rdblquote(rtf) {
      append(rtf, "”");
    },
    "~"(rtf) {
      append(rtf, "\u00a0");
    },
    _(rtf) {
      append(rtf, "‑");
    },
    "-"() {}, // a place where the word may be cut
  };
  function setControl(rtf, word, param) {
    const n = param == null ? null : Number(param);
    if (CONTROL_WORDS[word]) CONTROL_WORDS[word](rtf, n);
    else if (destinationWords.has(word)) rtf.state.skip = true;
  }
  // Reads what follows a backslash; gives where the text goes on.
  function readControl(rtf, source, start) {
    const i = start + 1;
    const next = source[i] || "";
    if (next === "\\" || next === "{" || next === "}") {
      append(rtf, next);
      return i + 1;
    }
    if (next === "'") {
      append(rtf, cp1252(source.slice(i + 1, i + 3)));
      return i + 3;
    }
    if (next === "*") {
      rtf.state.star = true;
      return i + 1;
    }
    if (!/[A-Za-z]/.test(next)) {
      setControl(rtf, next, null);
      return i + 1;
    }
    let j = i;
    while (/[A-Za-z]/.test(source[j] || "")) j++;
    const word = source.slice(i, j).toLowerCase();
    let sign = 1;
    if (source[j] === "-") {
      sign = -1;
      j++;
    }
    let k = j;
    while (/\d/.test(source[k] || "")) k++;
    const param = k > j ? sign * Number(source.slice(j, k)) : null;
    if (source[k] === " ") k++;
    if (rtf.state.star && !["shppict"].includes(word)) rtf.state.skip = true;
    setControl(rtf, word, param);
    return k;
  }
  function parse(buffer) {
    const source = decode(buffer),
      rtf = newText(source);
    for (let i = 0; i < source.length; ) {
      const ch = source[i];
      if (ch === "{") {
        if (++rtf.depth > MAX_DEPTH) throw error("rtf-depth", "RTF nesting exceeds the supported safety limit.");
        rtf.stack.push(clone(rtf.state));
        i++;
        continue;
      }
      if (ch === "}") {
        flushRun(rtf);
        rtf.state = rtf.stack.pop() || defaultState();
        rtf.runState = clone(rtf.state);
        rtf.depth = Math.max(0, rtf.depth - 1);
        i++;
        continue;
      }
      if (ch !== "\\") {
        let j = i + 1;
        while (j < source.length && !["{", "}", "\\"].includes(source[j])) j++;
        append(rtf, source.slice(i, j));
        i = j;
        continue;
      }
      i = readControl(rtf, source, i);
    }
    finishParagraph(rtf, false);
    if (!rtf.blocks.length)
      rtf.blocks.push({
        type: "p",
        html: "<p><br></p>",
        text: "",
        outlineLevel: 0,
        softPageBreakBefore: false,
        hardPageBreakBefore: false,
        keepNext: false,
        styleId: "",
        sourceIndex: null,
        sourceSubIndex: 0,
        pageSpec: NS.PageSpec.defaultSpec(),
      });
    return {
      blocks: rtf.blocks,
      outline: [],
      mediaUrls: {},
      pageSpec: NS.PageSpec.defaultSpec(),
      sourceContext: null,
      legacyFormat: "rtf",
    };
  }
  NS.RtfImporter = Object.freeze({ parse, MAX_BYTES });
})(globalThis);
