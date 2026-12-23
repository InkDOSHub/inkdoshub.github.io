// Check PDF security: scans raw bytes and decompressed object streams for risky PDF features. Runs only on this device.
// Files: pdf-page.js, pdf-bytes.js, pdf-zip.js, pdf-names.js (what is dangerous), pdf-check.js, pdf-remove.js,
// pdf-result.js, pdf-save.js, pdf-batch.js, pdf-batch-result.js; this one starts the page and listens to it.
(function () {
  const { pt, T, state, baixar } = PdfPage;
  const { analisar } = PdfCheck;
  const { textoLog } = PdfResult;
  const { limparOpfs } = PdfSave;
  const { limparLote } = PdfBatch;

  if (pt) {
    document.getElementById("titulo").textContent = "Verificar segurança do PDF";
    document.title = "Verificar segurança do PDF · InkDOS Hub";
    document.getElementById("sobre").textContent =
      "Analisa o PDF em busca de recursos de risco: JavaScript, ações automáticas, abertura de programas, " +
      "arquivos embutidos, formulários que enviam dados, links externos, conteúdo oculto ou disfarçado e " +
      "criptografia. O arquivo não sai deste aparelho. Um relatório limpo reduz o risco, mas não é garantia.";
    document.getElementById("dica").textContent = "Solte um PDF aqui";
    document.getElementById("escolher").textContent = "Escolher PDF";
    document.getElementById("lote-arq").textContent = "Limpar vários arquivos";
    document.getElementById("lote-pasta").textContent = "Limpar uma pasta";
  }
  var arq = document.getElementById("arq"),
    solta = document.getElementById("solta");

  document.getElementById("escolher").onclick = function (e) {
    e.preventDefault();
    arq.click();
  };

  arq.onchange = function () {
    if (arq.files[0]) analisar(arq.files[0]);
    arq.value = "";
  };

  solta.addEventListener("dragover", function (e) {
    e.preventDefault();
    solta.classList.add("sobre");
  });

  solta.addEventListener("dragleave", function () {
    solta.classList.remove("sobre");
  });

  solta.addEventListener("drop", function (e) {
    e.preventDefault();
    solta.classList.remove("sobre");
    var f = e.dataTransfer.files[0];
    if (f) analisar(f);
  });

  document.getElementById("log-cop").onclick = function () {
    var b = this;
    textoLog()
      .then(function (t) {
        return navigator.clipboard.writeText(t);
      })
      .then(function () {
        b.textContent = T("Copiado ✓", "Copied ✓");
      })
      .catch(function () {});
  };

  document.getElementById("log-sal").onclick = function () {
    textoLog().then(function (t) {
      baixar(new Blob([t], { type: "text/plain" }), state.ultimo.f.name.replace(/\.pdf$/i, "") + "-security-log.txt");
    });
  };

  document.getElementById("log-env").onclick = function () {
    textoLog()
      .then(function (t) {
        return navigator.share({ title: "PDF security log", text: t });
      })
      .catch(function () {});
  };

  document.getElementById("lote-arq").onclick = function () {
    document.getElementById("lote-in").click();
  };

  document.getElementById("lote-pasta").onclick = function () {
    document.getElementById("lote-dir").click();
  };

  document.getElementById("lote-in").onchange = document.getElementById("lote-dir").onchange = function () {
    var fs = Array.prototype.slice.call(this.files);
    this.value = "";
    if (fs.length) limparLote(fs);
  };

  limparOpfs(); // parts from earlier runs

  document.getElementById("lote-zip").onclick = function () {
    var nome = state.lote.nome;
    if (window.showSaveFilePicker)
      window
        .showSaveFilePicker({ suggestedName: nome })
        .then(function (h) {
          return h.createWritable();
        })
        .then(function (w) {
          return w.write(state.lote.blob).then(function () {
            return w.close();
          });
        })
        .catch(function () {
          baixar(state.lote.blob, nome);
        });
    else baixar(state.lote.blob, nome);
  };

  document.getElementById("lote-log").onclick = function () {
    baixar(new Blob([state.lote.log], { type: "text/plain" }), T("pdfs-limpos-relatorio.txt", "clean-pdfs-report.txt"));
  };
})();
