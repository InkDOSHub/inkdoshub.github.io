// Zip, the two workers: 7-Zip (worker.js) and the resumable .zip writer (zip-escritor.js).
const ZipEngines = (function () {
  "use strict";
  const { t, trabalhando, state } = ZipPage;

  // HUB-CHECK (iPhone, Safari 27.2): a worker opened right after another closed can die while loading, with no message.
  // If the 7-Zip worker dies before saying anything, it is opened again, up to 3 times, 2 s apart.
  function rodar(dados, vez) {
    vez = vez || 1;
    return new Promise(function (ok) {
      var w = new Worker("worker.js?v=4"),
        falou = false;
      w.onmessage = function (e) {
        falou = true;
        if (e.data.estado) {
          if (state.aoProgresso) state.aoProgresso(e.data.p);
          return trabalhando(e.data.estado, e.data.p);
        }
        if (e.data.fim) {
          w.terminate();
          trabalhando("");
          ok(e.data);
        }
      };
      w.onerror = function (e) {
        w.terminate();
        if (!falou && vez < 3) {
          setTimeout(function () {
            ok(rodar(dados, vez + 1));
          }, 2000);
          return;
        }
        trabalhando("");
        ok({ erro: (e && e.message) || t("The 7-Zip engine stopped.") });
      };
      w.postMessage(dados);
    });
  }

  /* ZIP-RESUME: a big .zip with no password is written by zip-escritor.js (the browser's deflate, ~8x faster than 7-Zip's
     zip here; resumable entry by entry, a stored file every 64 MB). 7z, tar.* and password zips stay on 7-Zip. */
  function escritor(dados) {
    return new Promise(function (ok) {
      var w = new Worker("zip-escritor.js?v=4");
      w.onmessage = function (e) {
        if (e.data.copia)
          return trabalhando(
            t("Keeping a safe copy, so the work can continue if the tab closes · {percent}%", {
              percent: Math.round(e.data.p * 100),
            }),
            e.data.p,
          );
        if (e.data.estado) return trabalhando(e.data.estado, e.data.p);
        if (e.data.fim) {
          w.terminate();
          trabalhando("");
          ok(e.data);
        }
      };
      w.onerror = function (e) {
        w.terminate();
        trabalhando("");
        ok({ erro: (e && e.message) || "zip writer stopped" });
      };
      w.postMessage(dados);
    });
  }

  return { rodar, escritor };
})();
