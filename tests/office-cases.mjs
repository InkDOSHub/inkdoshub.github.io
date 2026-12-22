// The cases of tests/office-same.mjs: which reader or writer gets which sample. Both functions run inside a page of the
// office suite, so they use nothing from outside themselves except officeProbes (tests/office-probes.js).

export function waitForApp(app) {
  const { InkDOS2Documents, InkDOS2Presentations, __inkdosSpreadsheetsS1, __InkEpubR4, InkDOS2, InkDOS2PdfP4 } =
    globalThis;
  if (app === "documents") return Boolean(InkDOS2Documents?.DocumentsApp);
  if (app === "spreadsheets") return Boolean(__inkdosSpreadsheetsS1);
  if (app === "presentations") return Boolean(InkDOS2Presentations?.PresentationsApp?.p2Tools);
  if (app === "epub") return Boolean(__InkEpubR4);
  if (app === "txt") return Boolean(InkDOS2?.TxtAppDebug);
  return Boolean(InkDOS2PdfP4?.PdfStabilityDebug);
}

export async function readerCases({ app, files, damaged }) {
  const { record, readerProbe, madeUp, upTo, oneOf, randomFormula, randomWmf, randomEmf, randomRtf } = officeProbes;
  const bytes = Object.fromEntries(
    Object.entries(files).map(([name, text]) => [name, Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))]),
  );
  const range = (first, last) => Array.from({ length: last - first + 1 }, (_, index) => first + index);

  function drawSlide(decks, shapes) {
    const NS = InkDOS2Presentations;
    const deck = oneOf(decks);
    const slide = structuredClone(oneOf(deck.slides));
    const color = () => oneOf(["#112233", "#c0ffee", "none", null]);
    const stops = () => [0, 40, 100].map((pos) => ({ pos, color: "#0a0b0c", opacity: oneOf([null, 0.5]) }));
    const line = () => ({
      color: color(),
      widthEmu: upTo(60000),
      style: oneOf(["solid", "dash", "dot", "dashDot"]),
      headEnd: oneOf([null, "open", "triangle"]),
      tailEnd: oneOf([null, "open", "triangle"]),
    });
    const changes = [
      (o) => (o.line = oneOf([null, line()])),
      (o) => (o.fill = color()),
      (o) => (o.fillOpacity = oneOf([0.3, 1, null])),
      (o) => (o.fillGradient = { angle: upTo(360), stops: stops() }),
      (o) => (o.fillImage = { src: "data:,x", tileW: 90000, tileH: 50000, opacity: oneOf([null, 0.4]) }),
      (o) => (o.shadow = { dx: 1, dy: 2, blur: 3, color: "#000000", opacity: 0.4 }),
      (o) => ([o.flipH, o.flipV, o.rotation] = [upTo(2) === 1, upTo(2) === 1, upTo(90)]),
      (o) => (o.customPath = { d: "M0 0L9 9", w: upTo(300), h: upTo(300), noFill: upTo(2) === 1 }),
      (o) => (o.geometry = { shapeType: oneOf(shapes) }),
      (o) => (o.textDirection = oneOf(["vert", "vert270", "wordArtVert"])),
      (o) => ([o.autoFit, o.autoFitLineReduction, o.autoFitScale] = [oneOf(["shape", "normal"]), 0.1, 0.8]),
      (o) => ([o.verticalAlign, o.wrap, o.crop] = [oneOf(["middle", "bottom"]), "none", { left: 0.1, bottom: 0.3 }]),
      (o) => (o.richSource = oneOf([null, "pptx", "ppt-legacy"])),
    ];
    const kinds = ["alphaLcParenBoth", "alphaUcParenR", "romanUcPeriod", "romanLcMinus", "arabicPlain", "arabicPeriod"];
    const textChanges = [
      (p) => (p.autoNumber = { type: oneOf(kinds), startAt: upTo(60) }),
      (p) => ([p.bullet, p.bulletSizePct, p.bulletColor] = ["•", oneOf([null, 70]), color()]),
      (p) => ([p.marginLeftPt, p.indentPt, p.level] = [upTo(80), -upTo(20), upTo(4)]),
      (p) => ([p.lineSpacingPt, p.lineSpacing] = [oneOf([null, 14]), oneOf([1, 0.7, 1.5])]),
      (p) => ([p.spaceBeforePt, p.spaceAfterPt, p.tabSizePt] = [upTo(9), upTo(9), upTo(40)]),
      (p) => p.runs?.[0] && Object.assign(p.runs[0], { text: oneOf(["a\tb", "Text", ""]), shadow: true, caps: true }),
      (p) => p.runs?.[0] && (p.runs[0].fontFamily = oneOf(["Calibri", "Georgia", "Consolas", "Garamond", "Arial"])),
      (p) => p.runs?.[0] && (p.runs[0].charSpacingPt = upTo(3)),
    ];
    for (const o of slide.objects) {
      if (o.type === "shape" || upTo(3) === 0) o.shapeType = oneOf(shapes);
      if (o.type === "image" && upTo(2)) o.type = "shape";
      for (let i = upTo(6); i > 0; i--) oneOf(changes)(o);
      const cells = (o.rows || []).flatMap((row) => row.cells || []);
      for (const p of [...(o.paragraphs || []), ...cells.flatMap((cell) => cell.paragraphs || [])])
        for (let i = upTo(4); i > 0; i--) oneOf(textChanges)(p);
    }
    const nothing = () => {};
    const canvas = document.createElement("div");
    const selection = { objectId: oneOf([null, ...slide.objects.map((o) => o.id)]), select: nothing, clear: nothing };
    const session = { currentSlide: slide, sourceKind: oneOf(["pptx", "ppt", "new"]), snapshot: nothing };
    const nodes = { stage: canvas, shell: canvas, canvas };
    const history = { commitFromBefore: nothing };
    NS.SlideSurface.create({ session, selection, history, onModelChange: nothing, ...nodes }).render();
    // the numbers of the gradients go on from one drawing to the next
    const known = [...new Set(canvas.outerHTML.match(/ink[gt]\d+/g))];
    return canvas.outerHTML.replace(/ink([gt])\d+/g, (id, kind) => `ink${kind}-${known.indexOf(id)}`);
  }

  const cases = {
    async documents() {
      const NS = InkDOS2Documents;
      const read = async (data) => {
        const doc = await NS.DocxParser.parse(data.buffer);
        const pack = await NS.PackageReader.open(data.buffer).catch((error) => error);
        return { doc, pack };
      };
      await readerProbe("text.docx", bytes["text.docx"], damaged * 2, read);
      await readerProbe("documento-1pag.docx", bytes["documento-1pag.docx"], damaged, read);
      await madeUp("damaged zip", damaged, () => bytes["text.docx"].slice(0, upTo(50000)), read);
      await readerProbe("text.doc", bytes["text.doc"], damaged * 4, (data) => NS.LegacyDocReader.parse(data.buffer));
      const rtf = new TextDecoder("latin1").decode(bytes["text.rtf"]);
      const readRtf = (text) => NS.RtfImporter.parse(Uint8Array.from(text, (letter) => letter.charCodeAt(0) & 255));
      const controls =
        "b i ul ulnone strike super sub nosupersub plain fs f cf highlight qc qr qj ql li ri fi sb sa sl pard par line " +
        "tab page sect uc u emdash endash bullet lquote rquote ldblquote rdblquote ~ _ - * 'e9 footnote pict header";
      await record("text.rtf", () => readRtf(rtf));
      const short =
        "{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}{\\f1 Times;}}{\\colortbl;\\red255\\green0\\blue0;}\\pard One {two} three\\par Four\\par}";
      await madeUp("made-up rtf", damaged * 6, () => randomRtf(short, controls.split(" ")), readRtf);
      await madeUp("damaged rtf", damaged, () => randomRtf(rtf, controls.split(" ")), readRtf);
    },
    async spreadsheets() {
      const readXls = (data) => LocalXLS.parseWorkbook(data.buffer, "book.xls");
      const readXlsx = async (data) => {
        const book = await LocalXLSX.parseWorkbook(data.buffer, "book.xlsx");
        const text = await officeProbes.valueText(book);
        return { text, copy: await LocalXLSX.saveCopy(book).catch((error) => error) };
      };
      await readerProbe("book.xls", bytes["book.xls"], damaged * 6, readXls);
      await readerProbe("book.xlsx", bytes["book.xlsx"], damaged * 2, readXlsx);
      await readerProbe("planilha-50linhas.xlsx", bytes["planilha-50linhas.xlsx"], damaged, readXlsx);
      await record("xls to xlsx", async () => LocalXLSX.saveCopy(await readXls(bytes["book.xls"].slice())));
      await record("blank xlsx", async () => LocalXLSX.saveCopy(LocalXLSX.createBlank()));
      const names = ["One", "Two words"];
      const read = (tokens) => {
        const { decodeFormulaTokens } = LocalXLS._test;
        return [decodeFormulaTokens(tokens, 3, 4), decodeFormulaTokens(tokens, 3, 4, names, upTo(2) === 1)];
      };
      await madeUp("formula", damaged * 60, randomFormula, read);
      const formats = [
        "0.00",
        "#,##0",
        "d/m/yy h:mm",
        "[Red]-0.0;0",
        "0%",
        "0.00E+00",
        "@",
        "[h]:mm",
        "General",
        "# ?/?",
      ];
      const format = () => LocalXLS.formatNumber((upTo(1e6) - 5e5) / oneOf([1, 7, 100]), oneOf(formats), upTo(2) === 1);
      await madeUp("number", damaged * 5, () => null, format);
    },
    async presentations() {
      const NS = InkDOS2Presentations;
      const readPptx = (data) => NS.PptxOpenController.decode(data.buffer, "deck.pptx");
      const readPpt = (data) => NS.PptLegacyReader.decode(data, "deck.ppt");
      await readerProbe("deck.pptx", bytes["deck.pptx"], damaged * 4, readPptx);
      await readerProbe("apresentacao-3slides.pptx", bytes["apresentacao-3slides.pptx"], damaged, readPptx);
      await readerProbe("deck.ppt", bytes["deck.ppt"], damaged * 4, readPpt);
      const emfCodes = [9, 10, 11, 12, 35, 36, 33, 34, 19, 24, 22, 38, 95, 39, 82, 37, 40, 27, 54, 43, 44, 42, 3, 4];
      emfCodes.push(...range(85, 91), 59, 60, 61, 62, 63, 64, 84, 81, 77, 76, 14, 1000);
      const wmfCodes = [0x20b, 0x20c, 0x1e, 0x127, 0x106, 0x209, 0x12e, 0x2fa, 0x2fc, 0x2fb, 0xf7, 0x12d, 0x1f0, 0x214];
      wmfCodes.push(0x213, 0x41b, 0x61c, 0x418, 0x324, 0x325, 0x538, 0x521, 0xa32, 0xf43, 0xb41, 0x940, 0x999);
      const { toSvg } = NS.MetafileRender;
      await madeUp(
        "emf",
        damaged * 20,
        () => randomEmf(emfCodes),
        (data) => toSvg(data, "emf"),
      );
      await madeUp(
        "wmf",
        damaged * 20,
        () => randomWmf(wmfCodes),
        (data) => toSvg(data, "wmf"),
      );

      // slides drawn, with the objects of the samples changed at random
      const decks = [await readPptx(bytes["deck.pptx"].slice()), await readPpt(bytes["deck.ppt"].slice())];
      const shapes =
        "ellipse roundRect cloudCallout leftArrowCallout rightArrowCallout downArrowCallout upArrowCallout snipRoundRect flowChartMagneticDisk curvedLeftArrow triangle rtTriangle diamond flowChartDecision parallelogram flowChartInputOutput trapezoid pentagon hexagon octagon plus star4 star5 star6 rightArrow leftArrow upArrow downArrow leftRightArrow upDownArrow chevron homePlate flowChartProcess flowChartTerminator flowChartAlternateProcess can donut heart smileyFace wedgeRectCallout wedgeRoundRectCallout wedgeEllipseCallout cloud sun moon leftBracket rightBracket frame bevel plaque snip1Rect line line line cube lightningBolt leftBrace rightBrace rect unknown";
      await madeUp(
        "drawing",
        damaged * 20,
        () => null,
        () => drawSlide(decks, shapes.split(" ")),
      );

      // the tables of an imported file, changed and saved in it
      const { p2Tools, session, open } = NS.PresentationsApp;
      const edit = async () => {
        await open(new File([bytes["deck.pptx"]], "deck.pptx"));
        await new Promise((done) => setTimeout(done, 300));
        const index = session.slides.findIndex((slide) => slide.objects.some((item) => item.type === "table"));
        session.currentSlideId = session.slides[index].id;
        session.setCurrent?.(index);
        const { id } = session.slides[index].objects.find((item) => item.type === "table");
        const done = [];
        const at = () => upTo(5);
        for (let i = upTo(9) + 1; i > 0; i--) {
          const step = oneOf([
            () => p2Tools.splitTableCells(id, 0, 0),
            () => p2Tools.splitTableCells(id, 2, 2),
            () => p2Tools.insertTableRow(id, at()),
            () => p2Tools.deleteTableRow(id, at()),
            () => p2Tools.insertTableColumn(id, at()),
            () => p2Tools.deleteTableColumn(id, at()),
            () => p2Tools.mergeTableCells(id, at(), at(), at(), at()),
            () => p2Tools.setTableCellText(id, at(), at(), oneOf(["", "new", "two\nlines"])),
            () => p2Tools.setTableCellFill(id, at(), at(), oneOf([null, "#112233"])),
            () => p2Tools.setTableCellBorder(id, at(), at(), oneOf(["left", "top", "bottom"]), "#ff0000", 9000),
            () => p2Tools.setTableStyle(id, "{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"),
          ]);
          if (i % 3 === 0) done.push(p2Tools.splitTableCells(id, 0, 0), p2Tools.splitTableCells(id, 2, 2));
          done.push(`${step} ${step()}`);
        }
        // sometimes the list of steps itself is damaged
        const table = session.slides[index].objects.find((item) => item.type === "table");
        const steps = table.pptP2StructureOps;
        if (steps?.length && upTo(4) === 0) steps[upTo(steps.length)].index = upTo(9);
        if (steps?.length && upTo(6) === 0) steps[upTo(steps.length)].kind = oneOf(["none", "cells.split"]);
        const copy = await NS.PptxPreservationWriter.build(session).catch((error) => error);
        return { done, copy };
      };
      await madeUp("table steps", damaged * 2, () => null, edit);
    },
    async epub() {
      const NS = InkDOS2Epub;
      const read = async (data) => {
        const pack = await NS.PackageReader.open(data.buffer);
        return { pack, book: await NS.BookModel.build(pack) };
      };
      const book = bytes["livro-3cap.epub"];
      await readerProbe("livro-3cap.epub", book, damaged * 6, read);
    },
    async pdf() {},
    async txt() {},
  };
  await cases[app]();
}
