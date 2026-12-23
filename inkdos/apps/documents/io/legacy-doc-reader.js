// Reads an old Word file (.doc, the binary format of Word 97 to 2003) into blocks of HTML: this file puts together what the
// other legacy-doc-*.js files read.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Documents = global.InkDOS2Documents || {});
  const { asBytes, parseCompound } = NS.LegacyDocContainer;
  const { parseFib, parseClx, storiesText, parseFontTable, decodePlcPcd, parseBtePlc } = NS.LegacyDocTables;
  const { readChpxRuns, readPapxRuns, characterProps, parsePrls } = NS.LegacyDocFormatting;
  const { fieldResultsOnly, storyBlocks, headerFooterText, richRangeHtml, textToBlocks, blocksFromFormattedText } =
    NS.LegacyDocHtml;
  const { attachPictures, floatingPictures, findBlip } = NS.LegacyDocPictures;
  // Pictures are optional: a damaged picture structure leaves the text import intact.
  function safeCount(fn) {
    try {
      return fn() || 0;
    } catch (_) {
      return 0;
    }
  }
  function parse(input) {
    const source = asBytes(input),
      sourceHashBytes = source.slice();
    const cfb = parseCompound(source),
      word = cfb.stream("WordDocument");
    if (!word) throw new Error("WordDocument stream is missing from this .doc file.");
    const fib = parseFib(word),
      table = cfb.stream(fib.tableStream);
    if (!table) throw new Error(fib.tableStream + " stream is missing from this .doc file.");
    const plc = parseClx(table, fib),
      st = fib.stories || {},
      noteCps = st.ftn + st.hdd + st.mcr + st.atn + st.edn + st.txbx,
      decoded = fieldResultsOnly(storiesText(word, plc, fib.ccpText, noteCps)),
      fonts = parseFontTable(table, fib),
      charRuns = readChpxRuns(word, table, fib, decoded.pieces, fonts),
      papRuns = readPapxRuns(word, table, fib, decoded.pieces),
      pictures =
        safeCount(() => attachPictures(charRuns, cfb.stream("Data"))) +
        safeCount(() => floatingPictures(word, table, fib, decoded.text, charRuns)),
      blocks = storyBlocks(decoded, fib, charRuns, papRuns),
      warnings = [];
    if (decoded.text.includes("\x01") && !pictures)
      warnings.push("Inline pictures were detected but are not rendered by this prototype.");
    warnings.push(
      "Legacy Word direct character/paragraph formatting is imported where recoverable;" +
        " styles, floating objects, review markup and advanced fields may still be simplified.",
    );
    if (source.length !== sourceHashBytes.length || source.some((v, i) => v !== sourceHashBytes[i]))
      throw new Error("Internal safety check failed: source bytes changed during import.");
    return {
      blocks,
      pageSpec: {
        widthPx: 816,
        heightPx: 1056,
        marginTopPx: 82,
        marginRightPx: 86,
        marginBottomPx: 88,
        marginLeftPx: 86,
        contentWidthPx: 644,
        contentHeightPx: 886,
        fontFamily: "Calibri",
        fontSizePt: 11,
        lineHeight: 1.15,
        orientation: "portrait",
        ...headerFooterText(decoded.text, table, fib),
      },
      mediaUrls: {},
      outline: [],
      warnings,
      sourceMeta: {
        format: "doc",
        nFib: fib.nFib,
        pieces: decoded.pieces.length,
        tableStream: fib.tableStream,
        characterCount: decoded.text.length,
        characterPropertyRuns: charRuns.length,
        paragraphPropertyRuns: papRuns.length,
        fontCount: fonts.filter(Boolean).length,
      },
    };
  }
  function parseGrpprl(bytes) {
    return characterProps(parsePrls(bytes), []);
  }
  function inlineHtml(text, cpStart, runs) {
    const mapped = (runs || []).map((r) => ({ cp0: r.cp0, cp1: r.cp1, props: r.props || r.style || {} }));
    return richRangeHtml(String(text || ""), Number(cpStart) || 0, mapped);
  }
  NS.LegacyDocReader = Object.freeze({
    parse,
    _test: Object.freeze({
      parseCompound,
      parseFib,
      parseClx,
      decodePlcPcd,
      textToBlocks,
      parsePrls,
      parseGrpprl,
      inlineHtml,
      parseFontTable,
      parseBtePlc,
      readChpxRuns,
      readPapxRuns,
      blocksFromFormattedText,
      fieldResultsOnly,
      storyBlocks,
      findBlip,
    }),
  });
})(globalThis);
