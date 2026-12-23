// Check PDF security, the result of one PDF on the page and as a text report.
const PdfResult = (function () {
  const { T, state, sha256 } = PdfPage;
  const { montarRemover } = PdfRemove;

  function textoLog() {
    var u = state.ultimo,
      v = document.getElementById("veredito");
    return sha256(u.u8).then(function (h) {
      var L = [
        "InkDOS Hub · " + T("Verificação de segurança do PDF", "PDF security check"),
        new Date().toISOString(),
        "",
        T("Arquivo: ", "File: ") + u.f.name,
        "SHA-256: " + h,
        T("Veredito: ", "Verdict: ") + v.firstChild.textContent,
        "",
      ];
      if (u.f.removidos) {
        L.push(T("Removido:", "Removed:"));
        u.f.removidos.forEach(function (x) {
          L.push("  - " + x);
        });
        L.push("");
      }
      L.push(T("Achados:", "Findings:"));
      if (!u.A.length) L.push("  -");
      u.A.forEach(function (x) {
        L.push("  [" + { alto: "HIGH", medio: "MEDIUM", baixo: "LOW", info: "INFO" }[x.n] + "] " + x.t + " — " + x.d);
      });
      if (u.soComp)
        L.push(
          "  " +
            T(
              "Obs.: conteúdo perigoso dentro de fluxos compactados.",
              "Note: dangerous content inside compressed streams.",
            ),
        );
      if (u.links.length) {
        L.push("", T("Links:", "Links:"));
        u.links.forEach(function (x) {
          L.push("  " + x);
        });
      }
      L.push("", T("Detalhes:", "Details:"));
      u.det.forEach(function (x) {
        L.push("  " + x.t + ": " + x.d);
      });
      return L.join("\n");
    });
  }

  function mostrar(A, f, links, det) {
    var ordem = { alto: 0, medio: 1, baixo: 2, info: 3 };
    A.sort(function (a, b) {
      return ordem[a.n] - ordem[b.n];
    });
    var pior = A.length ? A[0].n : "ok";
    var V = {
      alto: [
        "alto",
        T("Risco alto", "High risk"),
        T(
          "Não abra este PDF em um leitor comum sem ter certeza da origem.",
          "Don't open this PDF in a regular reader unless you trust the source.",
        ),
      ],
      medio: [
        "medio",
        T("Atenção", "Caution"),
        T(
          "Tem recursos que podem ser usados para enganar. Veja abaixo.",
          "Has features that can be misused. See below.",
        ),
      ],
      baixo: ["baixo", T("Risco baixo", "Low risk"), T("Nada perigoso encontrado.", "Nothing dangerous found.")],
      info: ["baixo", T("Risco baixo", "Low risk"), T("Nada perigoso encontrado.", "Nothing dangerous found.")],
      ok: [
        "baixo",
        T("Nenhum risco encontrado", "No risks found"),
        T("Sem JavaScript, ações automáticas, anexos ou links.", "No JavaScript, auto actions, attachments or links."),
      ],
    }[pior];
    var v = document.getElementById("veredito");
    v.className = "veredito " + V[0];
    v.firstChild.textContent = V[1];
    v.lastChild.textContent = f.name + " · " + V[2];
    function lista(id, itens, cls) {
      var ul = document.getElementById(id);
      ul.textContent = "";
      itens.forEach(function (x) {
        var li = document.createElement("li");
        if (cls) li.className = x.n;
        var b = document.createElement("b");
        b.textContent = x.t;
        var sm = document.createElement("small");
        sm.textContent = x.d;
        li.appendChild(b);
        li.appendChild(sm);
        ul.appendChild(li);
      });
    }
    lista("achados", A, true);
    var lp = document.getElementById("limpar-p"),
      lk = document.getElementById("limpar");
    lp.hidden = !(pior === "alto" || pior === "medio");
    lk.textContent = T("Remover ameaças (cópia limpa)", "Remove threats (clean copy)");
    lk.onclick = function (e) {
      e.preventDefault();
      var r = document.getElementById("remover");
      if (!r.hidden) r.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    lista(
      "links",
      links.map(function (u) {
        return { t: u.length > 80 ? u.slice(0, 80) + "…" : u, d: "" };
      }),
      false,
    );
    var tl = document.getElementById("t-links");
    tl.hidden = !links.length;
    tl.textContent = T("Links encontrados", "Links found");
    document.getElementById("t-det").textContent = T("Detalhes", "Details");
    lista("detalhes", det, false);
    montarRemover();
    document.getElementById("t-log").textContent = T("Relatório", "Report");
    document.getElementById("log-env").textContent = T("Enviar", "Send");
    document.getElementById("log-cop").textContent = T("Copiar", "Copy");
    document.getElementById("log-sal").textContent = T("Salvar .txt", "Save .txt");
    document.getElementById("log-env").hidden = !navigator.share;
    document.getElementById("res").hidden = false;
    document.getElementById("dica").textContent = T("Verificar outro PDF", "Check another PDF");
  }

  return { textoLog, mostrar };
})();
