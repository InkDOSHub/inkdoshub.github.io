// Zip, unfinished work found on the start page: Continue, Show or Discard.
const ZipResume = (function () {
  "use strict";
  const { t, $, state, tam, mostrar, msg } = ZipPage;
  const { limparDisco, limparLinks, pastaZip, lerDest } = ZipDisk;
  const { pronto } = ZipResults;
  const { extrair } = ZipExtract;
  const { abrir } = ZipOpen;
  const { criarRetomavel } = ZipCreate;

  function pendenteZip() {
    if (!window.InkTrabalhos) return;
    InkTrabalhos.orfaos([state.jobZip])
      .then(function () {
        return InkTrabalhos.listar("zip");
      })
      .then(function (l) {
        var j = l[0],
          box = $("pendente");
        if (!j || state.jobZip) {
          box.hidden = true;
          return;
        }
        box.hidden = false;
        if (j.pronto && j.op === "create") {
          $("pendente-texto").textContent = t("The archive {name} is ready and kept.", { name: j.nome });
          $("pendente-ir").textContent = t("Show");
          $("pendente-ir").onclick = async function () {
            box.hidden = true;
            state.jobPronto = j.id;
            var f = await (await (await pastaZip()).getFileHandle(j.dest)).getFile();
            pronto(t("Archive ready ({size}):", { size: tam(f.size) }), [{ caminho: j.dest, file: f }]);
            mostrar("inicio");
          };
        } else if (j.op === "create") {
          $("pendente-texto").textContent = t(
            "Unfinished archive: {name}, stopped at {percent}% ({when}). The part already done is kept.",
            {
              name: j.nome,
              percent: Math.round((j.parte || 0) * 100),
              when: new Date(j.quando).toLocaleString(InkIdioma.atual),
            },
          );
          $("pendente-ir").textContent = t("Continue");
          $("pendente-ir").onclick = function () {
            box.hidden = true;
            continuarCriar(j);
          };
        } else if (j.pronto) {
          $("pendente-texto").textContent = t("Files extracted from {name} are kept ({n} files).", {
            name: j.nome,
            n: j.n,
          });
          $("pendente-ir").textContent = t("Show");
          $("pendente-ir").onclick = async function () {
            box.hidden = true;
            state.jobPronto = j.id;
            var out = await lerDest(j.dest);
            pronto(t("{n} files extracted:", { n: out.length }), out);
            mostrar("inicio");
          };
        } else {
          $("pendente-texto").textContent = t(
            "Unfinished extraction: {name}, stopped at {percent}% ({when}). The files already extracted are kept.",
            {
              name: j.nome,
              percent: Math.round((j.parte || 0) * 100),
              when: new Date(j.quando).toLocaleString(InkIdioma.atual),
            },
          );
          $("pendente-ir").textContent = t("Continue");
          $("pendente-ir").onclick = function () {
            box.hidden = true;
            continuarZip(j);
          };
        }
        $("pendente-descartar").onclick = function () {
          box.hidden = true;
          limparDisco([j.dest]);
          InkTrabalhos.apagar(j.id).then(pendenteZip);
        };
      });
  }

  async function continuarZip(j) {
    var f = j.copia ? await InkTrabalhos.copia(j.id, j.nome, j.tipo) : null;
    var seguir = async function (arq) {
      await abrir(arq);
      if (!state.atual || state.atual.arq !== arq) return;
      state.atual.copia = !!j.copia;
      if (!state.atual.lista.length) {
        state.retomarDepois = j;
        return;
      } // password asked: Continue after it
      extrairRetomar(j);
    };
    if (f) return seguir(f);
    msg(t("Choose {name} again to continue.", { name: j.nome }));
    $("arquivos").value = "";
    state.escolhaRetomar = function (g) {
      if (g.name !== j.nome || g.size !== j.tamanho) {
        msg(t("Not the same file. Choose {name} ({size}).", { name: j.nome, size: tam(j.tamanho) }));
        pendenteZip();
        return;
      }
      msg("");
      seguir(g);
    };
    $("arquivos").click();
  }

  async function continuarCriar(j) {
    var dT = await (await navigator.storage.getDirectory()).getDirectoryHandle("trabalhos");
    var lista = JSON.parse(await (await (await dT.getFileHandle(j.id + ".lista")).getFile()).text());
    var itensR = null;
    if (j.copia) {
      try {
        var dIn = await dT.getDirectoryHandle(j.id + ".in");
        itensR = [];
        for (var k = 0; k < lista.length; k++) {
          var f = await (await dIn.getFileHandle(String(k))).getFile();
          if (f.size !== lista[k].tamanho) throw new Error("copy");
          itensR.push({
            caminho: lista[k].caminho,
            arq: new File([f], lista[k].nome, { type: lista[k].tipo, lastModified: lista[k].data }),
          });
        }
      } catch (x) {
        itensR = null;
      }
    }
    if (itensR) return criarRetomavel(itensR, j.nome, j.nivel, j);
    // no copies: the same files (or folder) chosen again, matched by path and size
    msg(t("Choose the same files or folder again to continue."));
    state.escolhaCriar = function (files, pasta) {
      var mapa = {};
      [].forEach.call(files, function (f) {
        mapa[((pasta && f.webkitRelativePath) || f.name) + "|" + f.size] = f;
      });
      var r = [],
        falta = 0;
      lista.forEach(function (i) {
        var f = mapa[i.caminho + "|" + i.tamanho];
        if (f) r.push({ caminho: i.caminho, arq: f });
        else falta++;
      });
      if (falta) {
        msg(t("{n} files are missing or changed: choose the same files again.", { n: falta }));
        pendenteZip();
        return;
      }
      msg("");
      criarRetomavel(r, j.nome, j.nivel, j);
    };
    var pastaQ = lista.some(function (i) {
      return i.caminho.indexOf("/") > 0;
    });
    var inp = $(pastaQ ? "pasta" : "mais");
    inp.value = "";
    inp.click();
  }

  async function extrairRetomar(j) {
    limparLinks();
    var out = await extrair(j.sel, false, false, j);
    if (!out || !out.length) return;
    pronto(out.length === 1 ? t("Ready:") : t("{n} files extracted:", { n: out.length }), out);
  }

  return { pendenteZip, extrairRetomar };
})();
