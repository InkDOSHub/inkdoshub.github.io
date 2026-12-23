// Test everything: one step for each kind of InkTools job, checked by the content of the file that comes out.
const InkToolsSteps = (function () {
  "use strict";
  const { $, sleep, passo, state } = ResultList;
  const { abrir, ate, arquivos, clicar, visivel, txt, sig } = AppFrame;
  const { F } = TestFiles;

  // ---------- 2. InkTools ----------
  async function ferramenta(id, files, set = {}, espera = {}) {
    state.erros = [];
    const w = await abrir("/apps/inktools/?t=" + Date.now() + "#" + id),
      d = w.document;
    await ate(() => visivel(d.getElementById("tool")) && d.getElementById("fi"), 20000);
    if (files.length) arquivos(d.getElementById("fi"), files);
    await sleep(300);
    for (const [sel, v] of Object.entries(set)) {
      const el = d.querySelector(sel);
      if (!el) throw new Error("no " + sel);
      if (el.classList.contains("xt-seg")) clicar(el.querySelector('button[data-v="' + v + '"]'));
      else if (el.type === "checkbox") {
        el.checked = !!v;
        el.dispatchEvent(new w.Event("change", { bubbles: true }));
      } else {
        el.value = String(v);
        el.dispatchEvent(new w.Event("input", { bubbles: true }));
        el.dispatchEvent(new w.Event("change", { bubbles: true }));
      }
    }
    clicar(d.getElementById("go"));
    const st = await ate(
      () => {
        const s = d.getElementById("st");
        return s && (s.classList.contains("ok") || s.classList.contains("bad")) && s;
      },
      espera.ms || 180000,
      300,
    );
    const log = (d.getElementById("log") || {}).textContent || "";
    if (!st.classList.contains("ok")) throw new Error(st.textContent.trim() + " " + log.slice(-160));
    const outs = [];
    for (const a of d.querySelectorAll("#out a[download]")) {
      const b = await (await fetch(a.href)).blob();
      const s = await txt(b);
      outs.push({ name: a.download, size: b.size, sig: sig(s), s, blob: b });
    }
    if (id === "img2pdf" && files[0] === F.ocr && outs[0]) pdfOcr = outs[0].blob;
    if (espera.n != null && outs.length !== espera.n) throw new Error(outs.length + " files, wanted " + espera.n);
    if (espera.sig && outs.some((o) => o.sig !== espera.sig))
      throw new Error("got " + outs.map((o) => o.sig).join(",") + ", wanted " + espera.sig);
    if (espera.check) {
      const c = espera.check(outs, log);
      if (c !== true) throw new Error(c);
    }
    if (state.erros.length) throw new Error(state.erros[0]);
    return (
      outs.map((o) => o.name + " " + (o.size < 1024 ? o.size + " B" : Math.round(o.size / 1024) + " KB")).join(", ") ||
      log.trim().split("\n").pop().slice(0, 80)
    );
  }

  const paginas = (s) => (s.match(/\/Type\s*\/Page[^s]/g) || []).length;
  let travado = null;

  // ---------- the InkTools steps ----------
  const T = (id, files, set, esp, lim) => passo("InkTools", id, () => ferramenta(id, files, set, esp), lim || 200000);

  async function pdfPageSteps() {
    await T(
      "merge",
      [F.three, F.two],
      {},
      { n: 1, sig: "pdf", check: (o) => paginas(o[0].s) === 5 || paginas(o[0].s) + " pages, wanted 5" },
    );
    await T("split", [F.three], {}, { n: 3, sig: "pdf" });
    await T(
      "pages",
      [F.three],
      { "#o-pages": "3,1" },
      { n: 1, sig: "pdf", check: (o) => paginas(o[0].s) === 2 || paginas(o[0].s) + " pages, wanted 2" },
    );
    await T("reverse", [F.three], {}, { n: 1, sig: "pdf" });
    await T(
      "rotate",
      [F.three],
      { "#o-rot": "+90" },
      { n: 1, sig: "pdf", check: (o) => /\/Rotate 90/.test(o[0].s) || "no rotation in the file" },
    );
    await T("smaller", [F.three], {}, { n: 1, sig: "pdf" });
    await T("repair", [F.three], {}, { n: 1, sig: "pdf" });
    await T(
      "webview",
      [F.three],
      {},
      { n: 1, sig: "pdf", check: (o) => /Linearized/.test(o[0].s) || "not made for the web" },
    );
    await T("info", [F.three], {}, { check: (o, log) => /3/.test(log) || "no page count" });
  }

  async function pictureSteps() {
    await T("img2pdf", [F.png, F.jpg], {}, { n: 1, sig: "pdf" });
    for (const fm of ["jpg", "png", "pdf"])
      await passo(
        "InkTools",
        "convert to " + fm,
        () => ferramenta("convert", [F.png], { "#o-fmt": fm }, { n: 1, sig: fm }),
        200000,
      );
    await T("resize", [F.jpg], {}, { n: 1, sig: "jpg" });
  }

  async function pdfLockSteps() {
    await passo(
      "InkTools",
      "lock",
      async () => {
        const r = await ferramenta(
          "lock",
          [F.three],
          { "#o-pass": "pw1234" },
          {
            n: 1,
            sig: "pdf",
            check: (o) => {
              travado = new File([o[0].blob], "locked.pdf", { type: "application/pdf" });
              return /\/Encrypt/.test(o[0].s) || "not encrypted";
            },
          },
        );
        return r;
      },
      200000,
    );
    await passo(
      "InkTools",
      "unlock",
      () =>
        travado
          ? ferramenta(
              "unlock",
              [travado],
              { "#o-pass": "pw1234" },
              { n: 1, sig: "pdf", check: (o) => !/\/Encrypt/.test(o[0].s) || "still encrypted" },
            )
          : "skip",
      200000,
    );
    await T("unrestrict", [F.three], {}, { n: 1, sig: "pdf" });
    await T(
      "perms",
      [F.three],
      { "#o-no-print": true },
      { n: 1, sig: "pdf", check: (o) => /\/Encrypt/.test(o[0].s) || "no restrictions in the file" },
    );
    await T(
      "nometa",
      [F.three],
      {},
      { n: 1, sig: "pdf", check: (o) => !/Test Author|Secret Title/.test(o[0].s) || "details still in the file" },
    );
    await T(
      "cmd",
      [F.three],
      { "#o-cmd": "qpdf --check three.pdf" },
      { check: (o, log) => /No syntax or stream encoding errors/.test(log) || "qpdf --check said something else" },
    );
  }

  let pdfOcr = null; // the OCR test needs a picture-only PDF: the img2pdf output of the text picture

  async function ocrStep() {
    await passo(
      "InkTools",
      "ocr",
      async () => {
        if (!$("o-ocr").checked) return "skip";
        await ferramenta("img2pdf", [F.ocr], {}, { n: 1, sig: "pdf" });
        return ferramenta(
          "ocr",
          [new File([pdfOcr], "scan.pdf", { type: "application/pdf" })],
          {},
          {
            ms: 420000,
            check: (outs) => {
              const t = outs.find((o) => /\.txt$/.test(o.name));
              return (
                (t && /INKDOS/i.test(t.s)) || "text not read: " + (t ? JSON.stringify(t.s.slice(0, 40)) : "no .txt")
              );
            },
          },
        );
      },
      480000,
    );
  }

  async function inkToolsSteps() {
    await pdfPageSteps();
    await pictureSteps();
    await pdfLockSteps();
    await ocrStep();
  }

  return { inkToolsSteps };
})();
