// InkTools, text recognition: a scan becomes a PDF with text that can be searched.
const ToolOcr = (function () {
  "use strict";
  const { seg } = ToolCommands;
  const { result } = ToolResults;

  // ---------- OCR: Tesseract (tesseract.js, Apache-2.0, files in ocr/) on each page drawn by PDF.js, one page at a time;
  // each page becomes a one-page searchable PDF (the picture plus invisible text) and qpdf joins them (OCR-TESSERACT, 2026-12-15)
  let tess = null;

  function script(src) {
    return new Promise((ok, err) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = ok;
      s.onerror = () => err(new Error("could not load " + src));
      document.head.appendChild(s);
    });
  }

  async function ocr(file, say) {
    const base = new URL(".", location.href).href;
    const pdfjs = await import("../../inkdos/apps/pdf/vendor/pdfjs/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "../../inkdos/apps/pdf/vendor/pdfjs/pdf.worker.min.mjs",
      location.href,
    ).href;
    if (!window.Tesseract) await script("ocr/tesseract.min.js");
    const lang = seg("o-lang");
    if (!tess || tess.lang !== lang) {
      if (tess) await tess.w.terminate();
      say(" (loading the OCR engine and " + lang + ")");
      tess = {
        lang,
        w: await Tesseract.createWorker(lang.split("+"), 1, {
          workerPath: base + "ocr/worker.min.js",
          corePath: base + "ocr/core",
          langPath: base + "ocr/lang-data",
          gzip: true,
          workerBlobURL: false,
        }),
      };
    }
    const url = URL.createObjectURL(file);
    const task = pdfjs.getDocument({ url, disableAutoFetch: true, isEvalSupported: false }),
      doc = await task.promise;
    const parts = {},
      names = [],
      text = [];
    try {
      for (let p = 1; p <= doc.numPages; p++) {
        say(" " + file.name + " · page " + p + "/" + doc.numPages);
        const page = await doc.getPage(p),
          v = page.getViewport({ scale: 1 });
        const k = Math.min(3, 2480 / Math.max(v.width, v.height)),
          vp = page.getViewport({ scale: k }); // about 300 dpi on A4, at most 2480 px
        const c = document.createElement("canvas");
        c.width = Math.ceil(vp.width);
        c.height = Math.ceil(vp.height);
        await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
        const r = await tess.w.recognize(c, {}, { text: true, pdf: true });
        c.width = c.height = 0;
        page.cleanup();
        const n = "ocr-page-" + p + ".pdf";
        parts[n] = new Blob([new Uint8Array(r.data.pdf)], { type: "application/pdf" });
        names.push(n);
        text.push(r.data.text || "");
      }
    } finally {
      await task.destroy();
      URL.revokeObjectURL(url);
    }
    say(" " + file.name + " · joining " + names.length + " pages");
    const stem = file.name.replace(/\.pdf$/i, ""),
      out = stem + " (searchable).pdf";
    const r = await InkTools.run("qpdf", ["--empty", "--pages", ...names, "--", out], { files: parts });
    if (r.code && r.code !== 3) throw new Error("qpdf: " + (r.stderr || r.code));
    result(out, r.files[out]);
    result(stem + ".txt", new Blob([text.join("\n\f")], { type: "text/plain" }));
    return 2;
  }

  return { ocr };
})();
