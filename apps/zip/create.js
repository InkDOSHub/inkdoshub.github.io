// Zip, a new archive: the chosen files, the options, and the work itself.
const ZipCreate = (function () {
  "use strict";
  const { t, $, state, tam, mostrar, msg } = ZipPage;
  const { MEMORIA, limparLinks, pastaZip } = ZipDisk;
  const { rodar, escritor } = ZipEngines;
  const { pronto } = ZipResults;

  /* ---------- create ---------- */
  function juntar(files, pasta) {
    var vistos = {};
    state.itens.forEach(function (i) {
      vistos[i.caminho] = 1;
    });
    [].forEach.call(files, function (f) {
      var c = (pasta && f.webkitRelativePath) || f.name,
        n = 1,
        b = c;
      if (/(^|\/)\.DS_Store$/.test(c)) return;
      while (vistos[c]) c = b.replace(/(\.[^./]+)?$/, " (" + ++n + ")$1");
      vistos[c] = 1;
      state.itens.push({ caminho: c, arq: f });
    });
    if (!$("c-nome").value) {
      var top = {};
      state.itens.forEach(function (i) {
        top[i.caminho.split("/")[0]] = 1;
      });
      var k = Object.keys(top);
      $("c-nome").value = k.length === 1 ? k[0].replace(/\.[^.]+$/, "") : t("Archive");
    }
    limparLinks();
    msg("");
    mostrar("criar");
    var total = 0;
    state.itens.forEach(function (i) {
      total += i.arq.size;
    });
    $("criar-info").textContent = t("{n} files · {size}", { n: state.itens.length, size: tam(total) });
    var l = $("c-lista");
    l.innerHTML = "";
    state.itens.slice(0, 500).forEach(function (i, k) {
      var d = document.createElement("div"),
        s = document.createElement("span"),
        m = document.createElement("span"),
        x = document.createElement("button");
      d.className = "it";
      s.className = "n";
      s.textContent = i.caminho;
      s.setAttribute("data-idioma-nao", "");
      m.className = "t";
      m.textContent = tam(i.arq.size);
      x.type = "button";
      x.className = "ink-btn";
      x.textContent = "✕";
      x.title = t("Remove");
      x.addEventListener("click", function () {
        state.itens.splice(k, 1);
        if (state.itens.length) juntar([]);
        else {
          $("c-nome").value = "";
          mostrar("inicio");
        }
      });
      d.appendChild(s);
      d.appendChild(m);
      d.appendChild(x);
      l.appendChild(d);
    });
    senhaVisivel();
  }

  function senhaVisivel() {
    $("c-senha-campo").hidden = !/^(zip|7z)$/.test($("c-formato").value);
  }

  async function criarRetomavel(lista, nome, nivel, retomar) {
    var jid = (state.jobZip = retomar ? retomar.id : InkTrabalhos.novoId()),
      soma = 0;
    lista.forEach(function (i) {
      soma += i.arq.size || 0;
    });
    var copiar = false;
    if (!retomar) {
      var e = navigator.storage.estimate
        ? await navigator.storage.estimate().catch(function () {
            return null;
          })
        : null;
      copiar = !!(e && e.quota - e.usage > soma * 2.3 + 200e6); // the copies + the archive itself
    }
    var base = {
      app: "zip",
      op: "create",
      nome: nome,
      nivel: nivel,
      n: lista.length,
      total: soma,
      dest: nome,
      copia: retomar ? !!retomar.copia : false,
    };
    InkTrabalhos.emAndamento(true);
    var r = await escritor({
      id: jid,
      itens: lista,
      nome: nome,
      nivel: nivel,
      copiar: copiar,
      retomar: !!retomar,
      base: Object.assign({}, base, { copia: copiar || base.copia }),
    });
    InkTrabalhos.emAndamento(false);
    state.jobZip = null;
    if (r.erro) {
      msg(
        r.erro +
          " " +
          t("The part already done is kept: Continue from the start page (free some space first if it is full)."),
      );
      ZipResume.pendenteZip();
      return;
    }
    InkTrabalhos.apagar(jid)
      .then(function () {
        return InkTrabalhos.gravar(jid, Object.assign({}, base, { copia: false, pronto: true, parte: 1 }));
      })
      .catch(function () {});
    state.jobPronto = jid;
    var file = await (await (await pastaZip()).getFileHandle(r.nome)).getFile();
    pronto(t("Archive ready ({size}):", { size: tam(file.size) }), [{ caminho: r.nome, file: file }]);
  }

  async function criar(lista, nome, formato, nivel, senha) {
    msg("");
    var soma = 0;
    lista.forEach(function (i) {
      soma += i.arq.size || 0;
    });
    var mem = soma <= MEMORIA;
    await state.limpando;
    if (!mem && formato === "zip" && !senha && window.InkTrabalhos && (await InkTrabalhos.disponivel()))
      return criarRetomavel(lista, nome, nivel, null);
    var r = await rodar({
      op: "create",
      itens: lista,
      nome: nome,
      formato: formato,
      nivel: nivel,
      senha: senha,
      mem: mem,
    });
    if (r.erro) {
      msg(r.erro);
      return;
    }
    if (!mem) state.noDisco.push(r.nome);
    var file = mem ? r.arquivo : await (await (await pastaZip()).getFileHandle(r.nome)).getFile();
    if (!file) {
      msg(t("7-Zip could not create the archive."));
      return;
    }
    pronto(t("Archive ready ({size}):", { size: tam(file.size) }), [{ caminho: r.nome, file: file }]);
  }

  return { juntar, senhaVisivel, criarRetomavel, criar };
})();
