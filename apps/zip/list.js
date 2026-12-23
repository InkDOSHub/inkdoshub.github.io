// Zip, the list of an open archive: folders (tap to enter) or, while searching, every match.
const ZipList = (function () {
  "use strict";
  const { t, $, state, tam } = ZipPage;
  const { extrairEMostrar } = ZipExtract;
  const { verDoArquivo } = ZipViewer;

  /* ---------- list: folders (tap to enter) or, while searching, every match ---------- */
  function abrirPasta(d) {
    state.atual.dir = d;
    $("busca").value = "";
    desenhar();
    $("arquivo").scrollIntoView({ block: "start" });
  }

  function trilha() {
    var t2 = $("trilha");
    t2.innerHTML = "";
    var partes = state.atual.dir ? state.atual.dir.split("/") : [],
      b = document.createElement("button");
    b.type = "button";
    b.className = "ink-btn";
    b.textContent = "⌂";
    b.title = t("Top");
    b.addEventListener("click", function () {
      abrirPasta("");
    });
    t2.appendChild(b);
    partes.forEach(function (p, i) {
      var s = document.createElement("span");
      s.textContent = "›";
      t2.appendChild(s);
      var x = document.createElement("button");
      x.type = "button";
      x.className = "ink-btn";
      x.textContent = p;
      x.setAttribute("data-idioma-nao", "");
      x.addEventListener("click", function () {
        abrirPasta(partes.slice(0, i + 1).join("/"));
      });
      t2.appendChild(x);
    });
    t2.hidden = !partes.length;
  }

  function linhaPasta(nome, caminho, arqs) {
    var d = document.createElement("div"),
      c = document.createElement("input"),
      s = document.createElement("button"),
      m = document.createElement("span");
    d.className = "it pasta";
    c.type = "checkbox";
    c.checked = arqs.every(function (f) {
      return f.sel;
    });
    c.addEventListener("change", function () {
      arqs.forEach(function (f) {
        f.sel = c.checked;
      });
      contarSel();
    });
    s.type = "button";
    s.className = "n abre";
    s.setAttribute("data-idioma-nao", "");
    s.textContent = "📁 " + nome;
    s.addEventListener("click", function () {
      abrirPasta(caminho);
    });
    var total = 0;
    arqs.forEach(function (f) {
      total += f.tam;
    });
    m.className = "t";
    m.textContent = t("{n} files", { n: arqs.length }) + " · " + tam(total);
    d.appendChild(c);
    d.appendChild(s);
    d.appendChild(m);
    return d;
  }

  function desenhar() {
    var q = $("busca").value.trim().toLowerCase(),
      l = $("lista"),
      n = 0,
      pre = state.atual.dir ? state.atual.dir + "/" : "",
      pastas = {},
      ordem = [];
    l.innerHTML = "";
    trilha();
    $("trilha").hidden = !!q || !state.atual.dir;
    if (!q) {
      // the folders of this level first
      state.atual.lista.forEach(function (f) {
        if (f.caminho.indexOf(pre) !== 0) return;
        var resto = f.caminho.slice(pre.length),
          i2 = resto.indexOf("/");
        if (i2 < 0) return;
        var nome = resto.slice(0, i2);
        if (!pastas[nome]) {
          pastas[nome] = [];
          ordem.push(nome);
        }
        pastas[nome].push(f);
      });
      ordem
        .sort(function (a, b) {
          return a.localeCompare(b);
        })
        .forEach(function (nome) {
          l.appendChild(linhaPasta(nome, pre + nome, pastas[nome]));
        });
    }
    state.atual.lista.forEach(function (f) {
      if (q && f.caminho.toLowerCase().indexOf(q) < 0) return;
      if (!q && (f.caminho.indexOf(pre) !== 0 || f.caminho.indexOf("/", pre.length) >= 0)) return;
      if (++n > 2000) return;
      var d = document.createElement("label"),
        c = document.createElement("input"),
        s = document.createElement("span"),
        m = document.createElement("span"),
        i = f.caminho.lastIndexOf("/");
      d.className = "it";
      c.type = "checkbox";
      c.value = f.caminho;
      c.checked = !!f.sel;
      c.addEventListener("change", function () {
        f.sel = c.checked;
        contarSel();
      });
      s.className = "n";
      s.setAttribute("data-idioma-nao", "");
      s.textContent = f.caminho.slice(i + 1);
      if (i > 0 && q) {
        var p = document.createElement("small");
        p.textContent = f.caminho.slice(0, i);
        s.appendChild(p);
      }
      m.className = "t";
      m.textContent = tam(f.tam);
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ink-btn";
      b.textContent = t("Extract");
      b.addEventListener("click", function (e) {
        e.preventDefault();
        extrairEMostrar([f.caminho]);
      });
      var v = document.createElement("button");
      v.type = "button";
      v.className = "ink-btn";
      v.textContent = t("View");
      v.addEventListener("click", function (e) {
        e.preventDefault();
        verDoArquivo(f);
      });
      d.appendChild(c);
      d.appendChild(s);
      d.appendChild(m);
      d.appendChild(v);
      d.appendChild(b);
      l.appendChild(d);
    });
    if (n > 2000) {
      var p2 = document.createElement("p");
      p2.className = "nota it";
      p2.textContent = t("{n} more files: use Search to find them.", { n: n - 2000 });
      l.appendChild(p2);
    }
    contarSel();
  }

  function selecionados() {
    return state.atual.lista
      .filter(function (f) {
        return f.sel;
      })
      .map(function (f) {
        return f.caminho;
      });
  }

  function contarSel() {
    var n = selecionados().length;
    $("extrair-sel").hidden = !n;
    $("extrair-sel").textContent = t("Extract selected ({n})", { n: n });
  }

  return { abrirPasta, desenhar, selecionados };
})();
