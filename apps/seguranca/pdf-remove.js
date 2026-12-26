// Check PDF security, one PDF: takes the chosen parts out and offers the clean copy.
const PdfRemove = (function () {
  const { T, state, tam } = PdfPage;
  const { latin1 } = PdfBytes;
  const { REM, reNome } = PdfNames;
  const { analisar } = PdfCheck;

  function montarRemover() {
    var box = document.getElementById("remover"),
      ul = document.getElementById("rem-lista"),
      ids = Object.keys(state.ultimo.achou);
    box.hidden = !ids.length && !state.ultimo.soComp;
    ul.textContent = "";
    document.getElementById("t-rem").textContent = T("Remover partes perigosas", "Remove dangerous parts");
    REM.forEach(function (c) {
      if (!state.ultimo.achou[c.id]) return;
      var li = document.createElement("li"),
        l = document.createElement("label"),
        cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !!c.on;
      cb.value = c.id;
      l.style.cssText = "display:flex;gap:10px;align-items:center;font-weight:600";
      l.appendChild(cb);
      l.appendChild(document.createTextNode(T(c.p, c.e) + " (" + state.ultimo.achou[c.id] + ")"));
      li.appendChild(l);
      ul.appendChild(li);
    });
    var ok = document.getElementById("rem-ok");
    ok.hidden = !ids.length;
    ok.textContent = T("Remover e criar cópia limpa", "Remove and make a clean copy");
    ok.onclick = remover;
    var av = document.getElementById("rem-aviso");
    av.hidden = !state.ultimo.soComp;
    av.innerHTML = "";
    av.appendChild(
      document.createTextNode(
        T(
          "Parte do conteúdo perigoso está compactada. Abra as partes compactadas (qpdf, neste aparelho) e o PDF é " +
            "verificado de novo: aí ela pode ser removida. ",
          "Some dangerous content is compressed. Open the compressed parts (qpdf, on this device) and the PDF is checked again; then it can be removed. ",
        ),
      ),
    );
    var a = document.createElement("button");
    a.type = "button";
    a.textContent = T("Abrir partes compactadas", "Open compressed parts");
    a.onclick = function () {
      var f = state.ultimo.f;
      a.disabled = true;
      a.textContent = T("Abrindo…", "Opening…");
      desempacotar(f).then(
        function (u8) {
          analisar(new File([u8], f.name, { type: "application/pdf" }));
        },
        function (e) {
          a.disabled = false;
          a.textContent = T("Abrir partes compactadas", "Open compressed parts");
          av.appendChild(document.createTextNode(" " + T("Erro: ", "Error: ") + ((e && e.message) || e)));
        },
      );
    };
    av.appendChild(a);
  }

  // qpdf from InkShell's InkTools (WebAssembly, the file read in pieces): object streams are written out as plain objects,
  // so every name in them (/JavaScript, /OpenAction...) can be found and removed here; content streams stay as they are
  function carregarInkTools() {
    if (window.InkTools) return Promise.resolve();
    return new Promise(function (ok, nao) {
      var sc = document.createElement("script");
      sc.src = "https://inkterminal.github.io/InkShell/inktools/inktools.js?v=6";
      sc.onload = ok;
      sc.onerror = function () {
        nao(new Error(T("InkTools não carregou", "InkTools did not load")));
      };
      document.head.appendChild(sc);
    });
  }

  function desempacotar(blob) {
    return carregarInkTools()
      .then(function () {
        return InkTools.run("qpdf", ["--object-streams=disable", "in.pdf", "out.pdf"], { files: { "in.pdf": blob } });
      })
      .then(function (r) {
        var o = r.files["out.pdf"];
        if (!o || (r.code && r.code !== 3)) throw new Error((r.stderr || "").trim().slice(0, 200) || "qpdf " + r.code);
        return o.arrayBuffer();
      })
      .then(function (b) {
        return new Uint8Array(b);
      });
  }

  function remover() {
    var sel = Array.prototype.map.call(document.querySelectorAll("#rem-lista input:checked"), function (x) {
      return x.value;
    });
    if (!sel.length) return;
    var s = latin1(state.ultimo.u8),
      feitos = [];
    REM.forEach(function (c) {
      if (sel.indexOf(c.id) < 0) return;
      var k = 0;
      c.nomes.forEach(function (nm) {
        s = s.replace(reNome(nm), function (m) {
          k++;
          return "/" + new Array(m.length).join("x");
        });
      });
      feitos.push(T(c.p, c.e) + ": " + k);
    });
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    var nome = state.ultimo.f.name.replace(/\.pdf$/i, "") + T("-limpo.pdf", "-clean.pdf");
    var nf = new File([out], nome, { type: "application/pdf" });
    nf.removidos = feitos;
    pronto(nf);
    analisar(nf); // scan the clean copy so the result is visible
  }

  // clean copy row: Save / Open / Share, the same three as every InkTools result; it stays until another PDF is checked
  // (an automatic download alone left nothing to tap again when Safari's panel was dismissed)
  var urlLimpo = null;

  function pronto(f) {
    var p = document.getElementById("limpo"),
      bs =
        "height:40px;padding:0 16px;border:1px solid var(--border);border-radius:10px;background:var(--card);" +
        "color:var(--text);font:inherit;font-weight:600;display:inline-flex;align-items:center;" +
        "text-decoration:none;cursor:pointer";
    if (urlLimpo) URL.revokeObjectURL(urlLimpo);
    urlLimpo = URL.createObjectURL(f);
    p.textContent = "";
    var t = document.createElement("b");
    t.style.cssText = "flex:1 1 100%";
    t.textContent = T("Cópia limpa pronta: ", "Clean copy ready: ") + f.name + " · " + tam(f.size);
    p.appendChild(t);
    var a = document.createElement("a");
    a.href = urlLimpo;
    a.download = f.name;
    a.textContent = T("Salvar", "Save");
    a.style.cssText = bs + ";background:var(--accent,#2f6fed);border-color:var(--accent,#2f6fed);color:#fff";
    p.appendChild(a);
    var o = document.createElement("a");
    o.href = urlLimpo;
    o.target = "_blank";
    o.rel = "noopener";
    o.textContent = T("Abrir", "Open");
    o.style.cssText = bs;
    p.appendChild(o);
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      var c = document.createElement("button");
      c.type = "button";
      c.textContent = T("Compartilhar", "Share");
      c.style.cssText = bs;
      c.onclick = function () {
        navigator.share({ files: [f] }).catch(function () {});
      };
      p.appendChild(c);
    }
    p.hidden = false;
    setTimeout(function () {
      p.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  }

  return { montarRemover, desempacotar };
})();
