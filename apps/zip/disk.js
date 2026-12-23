// Zip, the private disk of the page (folder "zip/"): what is written there, what is read back, what is deleted and when.
const ZipDisk = (function () {
  "use strict";
  const { $, state } = ZipPage;

  /* ZIP-COPIES (owner 2026-12-15): fewer writes to the device disk.
     - Jobs up to MEMORIA (files out, or files in for a new archive) run in memory: nothing goes to the disk.
     - Bigger jobs still go through the page's private disk (OPFS "zip/"), so they never sit whole in memory,
       and that folder is emptied as soon as its results are no longer shown (and on the next visit). */
  var MEMORIA = 200e6;

  function limparDisco(nomes) {
    // nomes: entries of zip/ to remove; none = the whole folder
    state.limpando = state.limpando.then(function () {
      if (!navigator.storage || !navigator.storage.getDirectory) return;
      return navigator.storage
        .getDirectory()
        .then(function (r) {
          if (!nomes) return r.removeEntry("zip", { recursive: true });
          return r.getDirectoryHandle("zip").then(function (z) {
            return Promise.all(
              nomes.map(function (n) {
                return z.removeEntry(n, { recursive: true }).catch(function () {});
              }),
            );
          });
        })
        .catch(function () {});
    });
    return state.limpando;
  }

  function limparLinks() {
    state.links.forEach(URL.revokeObjectURL);
    state.links = [];
    $("pronto").hidden = true;
    $("pronto").innerHTML = "";
    if (state.noDisco.length) {
      limparDisco(state.noDisco);
      state.noDisco = [];
    }
    if (state.jobPronto) {
      var j = state.jobPronto;
      state.jobPronto = null;
      InkTrabalhos.listar("zip").then(function (l) {
        l.forEach(function (x) {
          if (x.id === j) {
            limparDisco([x.dest]);
            InkTrabalhos.apagar(j);
          }
        });
      });
    }
  }

  // a job is small enough for memory when every size is known and the sum is under MEMORIA
  function cabe(lista) {
    var soma = 0;
    for (var i = 0; i < lista.length; i++) {
      if (!(lista[i].tam > 0) && lista[i].comp > 0) return false;
      soma += lista[i].tam || 0;
    }
    return soma <= MEMORIA;
  }

  async function pastaZip() {
    return (await navigator.storage.getDirectory()).getDirectoryHandle("zip", { create: true });
  }

  // results of a previous visit (but not the folders of a job kept for Continue or of extracted files still kept)
  var jobsZip = window.InkTrabalhos ? InkTrabalhos.listar("zip") : Promise.resolve([]);

  state.limpando = jobsZip
    .then(function (l) {
      var manter = {};
      l.forEach(function (j) {
        if (j.dest) manter[j.dest] = 1;
      });
      return navigator.storage
        .getDirectory()
        .then(function (r) {
          return r.getDirectoryHandle("zip");
        })
        .then(function (z) {
          var it = z.keys(),
            apagar = [];
          function prox() {
            return it.next().then(function (x) {
              if (x.done) return Promise.all(apagar);
              if (!manter[x.value]) apagar.push(z.removeEntry(x.value, { recursive: true }).catch(function () {}));
              return prox();
            });
          }
          return prox();
        });
    })
    .catch(function () {});

  // desde (a Continue): a file written at or after the journal's last save (5 s margin) may be the one cut mid-write, which
  // can already have its full size (the writer sizes it first), so it is redone; the others are whole (CI: one differed)
  async function faltando(dest, arqs, desde) {
    // files of arqs not yet whole in zip/<dest>/
    var base;
    try {
      base = await (await pastaZip()).getDirectoryHandle(dest);
    } catch (x) {
      return arqs.map(function (f) {
        return f.caminho;
      });
    }
    var falta = [];
    for (var k = 0; k < arqs.length; k++) {
      var partes = arqs[k].caminho.split("/"),
        d = base,
        ok = false;
      try {
        for (var j = 0; j < partes.length - 1; j++) d = await d.getDirectoryHandle(partes[j]);
        var fz = await (await d.getFileHandle(partes[partes.length - 1])).getFile();
        ok = fz.size === arqs[k].tam && !(desde && fz.lastModified >= desde);
      } catch (x) {}
      if (!ok) falta.push(arqs[k].caminho);
    }
    return falta;
  }

  async function lerDest(dest) {
    var out = [];
    async function anda(d, pre) {
      for await (var par of d.entries()) {
        if (par[1].kind === "directory") await anda(par[1], pre + par[0] + "/");
        else out.push({ caminho: pre + par[0], file: await par[1].getFile() });
      }
    }
    try {
      await anda(await (await pastaZip()).getDirectoryHandle(dest), "");
    } catch (x) {}
    return out.sort(function (a, b) {
      return a.caminho.localeCompare(b.caminho);
    });
  }

  return { MEMORIA, limparDisco, limparLinks, cabe, pastaZip, faltando, lerDest };
})();
