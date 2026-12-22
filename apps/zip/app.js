// Zip: opens and creates archives with 7-Zip. Results are kept in the page's disk (OPFS folder "zip/") and handed over
// as download links, which work on iPad, iPhone and computers. This file connects the buttons to the other files.
(function () {
  "use strict";
  const { t, $, ARQUIVO, SO_VER, state, mostrar, msg } = ZipPage;
  const { limparLinks } = ZipDisk;
  const { extrairEMostrar } = ZipExtract;
  const { fecharVer } = ZipViewer;
  const { desenhar, selecionados } = ZipList;
  const { abrir, abrirPastaLocal } = ZipOpen;
  const { juntar, senhaVisivel, criar } = ZipCreate;
  const { pendenteZip } = ZipResume;

  /* ---------- buttons ---------- */
  $("btn-abrir").addEventListener("click", function () {
    $("arquivos").value = "";
    $("arquivos").click();
  });

  $("btn-criar").addEventListener("click", function () {
    state.itens = [];
    $("c-nome").value = "";
    $("mais").value = "";
    $("mais").click();
  });

  $("btn-pasta").addEventListener("click", function () {
    state.itens = [];
    $("c-nome").value = "";
    $("pasta").value = "";
    $("pasta").click();
  });

  $("c-mais").addEventListener("click", function () {
    $("mais").value = "";
    $("mais").click();
  });

  $("arquivos").addEventListener("change", function () {
    var f = this.files && this.files[0];
    if (!f) return;
    if (state.escolhaRetomar) {
      var fn = state.escolhaRetomar;
      state.escolhaRetomar = null;
      fn(f);
      return;
    }
    abrir(f);
  });

  $("mais").addEventListener("change", function () {
    if (!this.files.length) return;
    if (state.escolhaCriar) {
      var fn = state.escolhaCriar;
      state.escolhaCriar = null;
      return fn(this.files, false);
    }
    juntar(this.files, false);
  });

  $("pasta").addEventListener("change", function () {
    if (!this.files.length) return;
    if (state.escolhaCriar) {
      var fn = state.escolhaCriar;
      state.escolhaCriar = null;
      return fn(this.files, true);
    }
    juntar(this.files, true);
  });

  $("btn-ver-pasta").addEventListener("click", function () {
    $("ver-pasta").value = "";
    $("ver-pasta").click();
  });

  $("ver-pasta").addEventListener("change", function () {
    if (this.files.length) abrirPastaLocal(this.files);
  });

  $("fechar").addEventListener("click", function () {
    state.atual = null;
    limparLinks();
    msg("");
    $("ipa").hidden = true;
    mostrar("inicio");
  });

  $("ver-fechar").addEventListener("click", fecharVer);

  $("cancelar").addEventListener("click", function () {
    state.itens = [];
    $("c-nome").value = "";
    limparLinks();
    msg("");
    mostrar("inicio");
  });

  $("extrair").addEventListener("click", function () {
    extrairEMostrar(null);
  });

  $("extrair-sel").addEventListener("click", function () {
    extrairEMostrar(selecionados());
  });

  $("busca").addEventListener("input", desenhar);

  $("usar-senha").addEventListener("click", function () {
    if (state.atual) abrir(state.atual.arq, $("senha").value);
  });

  $("senha").addEventListener("keydown", function (e) {
    if (e.key === "Enter") $("usar-senha").click();
  });

  $("c-formato").addEventListener("change", senhaVisivel);

  $("c-ir").addEventListener("click", function () {
    if (!state.itens.length) return;
    var f = $("c-formato").value,
      nome = ($("c-nome").value.trim() || "archive").replace(/[\/\\:*?"<>|]/g, "_") + "." + f;
    criar(state.itens, nome, f, $("c-nivel").value, $("c-senha-campo").hidden ? "" : $("c-senha").value);
  });

  // drag and drop (computers): one archive opens, anything else goes to Compress
  document.addEventListener("dragover", function (e) {
    e.preventDefault();
  });

  document.addEventListener("drop", function (e) {
    e.preventDefault();
    var f = [].slice.call((e.dataTransfer && e.dataTransfer.files) || []);
    if (!f.length) return;
    if (f.length === 1 && (ARQUIVO.test(f[0].name) || SO_VER.test(f[0].name))) abrir(f[0]);
    else juntar(f, false);
  });

  pendenteZip();
  if (!navigator.storage || !navigator.storage.getDirectory)
    msg(t("This browser has no private disk (OPFS), which Zip needs. Update it to open archives here."));
})();
