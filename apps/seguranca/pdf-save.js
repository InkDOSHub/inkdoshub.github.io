// Check PDF security, saving: with the save window, the share sheet, or a download through private storage.
const PdfSave = (function () {
  const { T, baixar } = PdfPage;

  // big parts: write to private storage first, then download that file (Safari fails on big in-memory downloads)
  var ocupado = false;

  function salvarParte(blob, nome, b, rot) {
    if (ocupado) return;
    if (window.showSaveFilePicker || !(navigator.storage && navigator.storage.getDirectory && window.Worker)) {
      salvar(blob, nome);
      b.textContent = "✓ " + rot;
      return;
    }
    ocupado = true;
    var w = new Worker("seguranca-opfs.js?v=2");
    w.onmessage = function (ev) {
      var d = ev.data;
      if (d.p != null) b.textContent = T("Preparando… ", "Preparing… ") + Math.round(d.p * 100) + "%";
      else if (d.ok) {
        w.terminate();
        navigator.storage
          .getDirectory()
          .then(function (dir) {
            return dir.getFileHandle(nome);
          })
          .then(function (h) {
            return h.getFile();
          })
          .then(function (f) {
            baixar(f, nome);
            b.textContent = "✓ " + rot + T(" (toque de novo se falhar)", " (tap again if it fails)");
            ocupado = false;
          })
          .catch(function (e) {
            b.textContent = rot + " · " + T("erro: ", "error: ") + e;
            ocupado = false;
          });
      } else {
        w.terminate();
        b.textContent = rot + " · " + T("erro: ", "error: ") + d.erro;
        ocupado = false;
      }
    };
    w.postMessage({ nome: nome, blob: blob });
  }

  function limparOpfs() {
    try {
      navigator.storage
        .getDirectory()
        .then(function (dir) {
          return dir.removeEntry
            ? Promise.all([]).then(async function () {
                for await (var k of dir.keys()) if (/\.zip$/i.test(k)) await dir.removeEntry(k);
              })
            : 0;
        })
        .catch(function () {});
    } catch (_) {}
  }

  function salvarUm(file, ok) {
    // XeOS: save window picks the folder; Safari: share sheet › Save to Files
    if (window.showSaveFilePicker)
      return window
        .showSaveFilePicker({ suggestedName: file.name })
        .then(function (h) {
          return h.createWritable();
        })
        .then(function (w) {
          return w.write(file).then(function () {
            return w.close();
          });
        })
        .then(ok)
        .catch(function () {});
    if (navigator.canShare && navigator.canShare({ files: [file] }))
      return navigator
        .share({ files: [file] })
        .then(ok)
        .catch(function () {});
    baixar(file, file.name);
    ok();
  }

  function salvar(blob, nome) {
    if (window.showSaveFilePicker)
      window
        .showSaveFilePicker({ suggestedName: nome })
        .then(function (h) {
          return h.createWritable();
        })
        .then(function (w) {
          return w.write(blob).then(function () {
            return w.close();
          });
        })
        .catch(function () {
          baixar(blob, nome);
        });
    else baixar(blob, nome);
  }

  return { salvarParte, limparOpfs, salvarUm, salvar };
})();
