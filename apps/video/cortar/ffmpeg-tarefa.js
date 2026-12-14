/* ffmpeg-tarefa.js: one ffmpeg worker per page, opened once and reused for every export (item VIDEO-2CORES).
   HUB-CHECK on the iPhone (Safari 27.2): a new ffmpeg worker opened right after another was closed often died while
   loading (no message), but one worker ran many jobs in a row fine; reopening it after 2 s always worked. Opening also
   costs ~2.2 s. So: open once, reuse, and if it dies before answering, open it again (up to 3 times, 2 s apart).
   window.inkFfmpeg.rodar(pedido, aoProgresso(parte)) -> Promise({blob, ext}) ; error has .codigo (from the worker).
   window.inkFfmpeg.cancelar() ends the worker (the next export opens a new one). */
(function () {
  var URL_W = new URL("cortar-worker.js?v=8", document.currentScript.src).href;
  var w = null, atual = null, fila = Promise.resolve();
  function espera(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function uma(pedido, prog) {
    return new Promise(function (ok, erro) {
      if (!w) w = new Worker(URL_W, { type: "module" });
      var respondeu = false;
      atual = erro;
      w.onmessage = function (e) {
        var d = e.data; respondeu = true;
        if (d.tipo === "progresso") { if (prog) prog(d.parte); return; }
        atual = null;
        if (d.tipo === "erro") erro(Object.assign(new Error(d.texto), { codigo: d.codigo }));
        else if (d.tipo === "pronto") ok(d);
      };
      w.onerror = function (e) {
        if (w) { w.terminate(); w = null; }
        atual = null;
        erro(Object.assign(new Error(e.message || "ffmpeg stopped"), { reabrir: !respondeu }));
      };
      w.postMessage(pedido);
    });
  }
  function rodar(pedido, prog) {
    var vez = fila.catch(function () {}).then(function () {
      var tentativa = 0;
      function tentar() {
        tentativa++;
        return uma(pedido, prog).catch(function (e) {
          if (e.reabrir && tentativa < 3) return espera(2000).then(tentar);
          throw e;
        });
      }
      return tentar();
    });
    fila = vez;
    return vez;
  }
  function cancelar() {
    if (w) { w.terminate(); w = null; }
    if (atual) { var r = atual; atual = null; r(Object.assign(new Error("cancelled"), { cancelado: true })); }
  }
  window.inkFfmpeg = { rodar: rodar, cancelar: cancelar };
})();
