// Zip, opening: an archive, or a folder of the device browsed like one.
const ZipOpen = (function () {
  "use strict";
  const { t, $, SO_VER, state, tam, mostrar, msg, trabalhando } = ZipPage;
  const { limparLinks } = ZipDisk;
  const { rodar } = ZipEngines;
  const { extrair } = ZipExtract;
  const { ver } = ZipViewer;
  const { desenhar } = ZipList;
  const { resumoIpa } = ZipAppSummary;

  /* ---------- open ---------- */
  async function abrir(arq, senha) {
    limparLinks();
    msg("");
    if (SO_VER.test(arq.name) && !senha) {
      state.atual = null;
      return ver(arq, arq.name, "inicio");
    }
    state.atual = { arq: arq, senha: senha || "", lista: [], dir: "" };
    $("ipa").hidden = true;
    $("ipa").innerHTML = "";
    mostrar("arquivo");
    $("arq-nome").textContent = arq.name;
    $("arq-info").textContent = t("Reading…");
    $("lista").innerHTML = "";
    trabalhando(t("Reading the archive…"), 0);
    var r = await rodar({ op: "list", arq: arq, senha: senha || "" });
    if (state.atual.arq !== arq) return;
    $("senha-linha").hidden = !(r.senhaErrada || (r.cripto && !senha));
    if (r.erro && !r.lista) r.lista = [];
    if (r.senhaErrada) {
      $("arq-info").textContent = senha ? t("Wrong password.") : t("This archive is protected with a password.");
      return;
    }
    if (!r.lista.length) {
      $("arq-info").textContent = "";
      msg(r.erro || t("No files found."));
      return;
    }
    var arqs = r.lista.filter(function (f) {
      return !f.pasta;
    });
    // .tar.gz, .tgz, .tar.xz...: open the .tar inside
    if (arqs.length === 1 && /\.tar$/i.test(arqs[0].caminho) && !/\.tar$/i.test(arq.name)) {
      state.atual.lista = arqs;
      var x = await extrair([arqs[0].caminho], true, true);
      if (x && x.length) return abrir(x[0].file);
    }
    state.atual.lista = arqs;
    var total = 0;
    arqs.forEach(function (f) {
      total += f.tam;
    });
    $("arq-info").textContent =
      t("{n} files · {size} unpacked · {packed} archive", { n: arqs.length, size: tam(total), packed: tam(arq.size) }) +
      (r.cripto ? " · " + t("password protected") : "");
    desenhar();
    resumoIpa(arq);
    if (state.retomarDepois && senha) {
      var j = state.retomarDepois;
      state.retomarDepois = null;
      ZipResume.extrairRetomar(j);
    }
  }

  /* A folder opened from the device (an .app, an unpacked .ipa...): browsed like an archive */
  function abrirPastaLocal(files) {
    limparLinks();
    msg("");
    var mapa = {},
      lista = [];
    [].forEach.call(files, function (f) {
      var c = f.webkitRelativePath || f.name;
      if (/(^|\/)\.DS_Store$/.test(c)) return;
      mapa[c] = f;
      lista.push({ caminho: c, tam: f.size });
    });
    var raiz = lista.length ? lista[0].caminho.split("/")[0] : "";
    state.atual = { arq: null, local: mapa, senha: "", lista: lista, dir: "" };
    $("ipa").hidden = true;
    $("ipa").innerHTML = "";
    mostrar("arquivo");
    $("arq-nome").textContent = raiz || t("Folder");
    $("senha-linha").hidden = true;
    var total = 0;
    lista.forEach(function (f) {
      total += f.tam;
    });
    $("arq-info").textContent = t("{n} files · {size}", { n: lista.length, size: tam(total) });
    $("busca").value = "";
    if (
      raiz &&
      lista.every(function (f) {
        return f.caminho.indexOf(raiz + "/") === 0;
      })
    )
      state.atual.dir = raiz;
    desenhar();
    if (/\.app$/i.test(raiz)) resumoIpa(null);
  }

  return { abrir, abrirPastaLocal };
})();
