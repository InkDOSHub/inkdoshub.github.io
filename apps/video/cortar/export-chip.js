// Video editor, an export with the video chip (VIDEO-CHIP): runs chip-worker.js, waits while it is paused, goes on.
const CutChip = (function () {
  "use strict";
  const { t, state } = CutTimeline;

  /* ---------- Exportar ---------- */
  var painel = inkPainel,
    fecharPainel = inkFecharPainel;

  function parar() {
    telaAcesa(false);
    if (state.chipW) {
      state.chipW.terminate();
      state.chipW = null;
      if (chipErro) chipErro(Object.assign(new Error("cancelled"), { cancelado: true }));
    }
    inkFfmpeg.cancelar();
    fecharPainel();
  }

  // VIDEO-CHIP: one export in chip-worker.js (WebCodecs); rejects with codigo "semchip" when this browser cannot
  var chipErro = null,
    motor = new URLSearchParams(location.search).get("motor");

  function viaChip(pedido, prog) {
    return new Promise(function (ok, erro) {
      var w = (state.chipW = new Worker("chip-worker.js?v=7"));
      chipErro = erro;
      var fim = function () {
        document.removeEventListener("visibilitychange", vis);
        w.terminate();
        if (state.chipW === w) state.chipW = null;
        chipErro = null;
      };
      var pausas = 0,
        ultimaParte = -1;
      var seguir = function () {
        if (state.chipW !== w) return;
        telaAcesa(true);
        prog(ultimaParte < 0 ? 0 : ultimaParte);
        w.postMessage({ tipo: "seguir" });
      };
      var vis = function () {
        w.postMessage({ tipo: "visivel", v: document.visibilityState === "visible" });
        if (document.visibilityState === "visible" && w.pausado && w.auto) {
          w.pausado = false;
          setTimeout(seguir, 800);
        }
      };
      document.addEventListener("visibilitychange", vis);
      w.onmessage = function (e) {
        var d = e.data;
        if (d.tipo === "progresso") {
          prog(d.parte);
          return;
        }
        if (d.tipo === "copia") {
          prog(d.parte, true);
          return;
        }
        if (d.tipo === "pausa") {
          // VIDEO-RESUME: the chip stopped (screen locked...); the part already done is kept
          pausas = d.parte > ultimaParte ? 1 : pausas + 1;
          ultimaParte = d.parte;
          // CHIP-GIVEUP (owner 17/12, iPad: "Decoder failure" at 2% again and again, Continue did nothing): the 4th stop at the
          // same point with the page in front is not a screen lock but this video on this chip: go on with ffmpeg (CPU) instead
          if (pausas > 3 && document.visibilityState === "visible") {
            fim();
            erro(Object.assign(new Error(d.motivo), { codigo: "chipparou" }));
            return;
          }
          var pct = Math.round(d.parte * 100).toLocaleString(InkIdioma.atual);
          w.pausado = true;
          w.auto = pausas <= 3; // up to 3 automatic tries at the same point, then the button
          painel(
            t("Exporting"),
            t("Paused at {percent}%: the work done so far is kept. It goes on from there when this page is in front.", {
              percent: pct,
            }) +
              " (" +
              d.motivo +
              ")",
            d.parte,
            [
              {
                texto: t("Continue"),
                principal: true,
                acao: function () {
                  w.pausado = false;
                  seguir();
                },
              },
              { texto: t("Cancel"), acao: CutExport.cancelar },
            ],
          );
          if (w.auto && document.visibilityState === "visible") {
            w.pausado = false;
            setTimeout(seguir, 800);
          }
          return;
        }
        fim();
        if (d.tipo === "pronto") ok(d);
        else erro(Object.assign(new Error(d.texto), { codigo: d.codigo }));
      };
      w.onerror = function (e) {
        fim();
        erro(Object.assign(new Error((e && e.message) || "chip worker stopped"), { codigo: "semchip" }));
      };
      w.postMessage(pedido);
      vis();
    });
  }

  // tests: make the chip fail as Safari does when the screen locks (the export must pause and go on, not start over)
  window.inkChipTeste = function () {
    if (state.chipW) state.chipW.postMessage({ tipo: "teste-falha" });
  };

  // screen kept on and (on computers) a question before the tab closes, while a job runs: assets/trabalhos.js
  var querTrava = false;

  function telaAcesa(sim) {
    sim = !!sim;
    if (sim === querTrava || !window.InkTrabalhos) return;
    querTrava = sim;
    InkTrabalhos.emAndamento(sim);
  }

  return { painel, fecharPainel, parar, motor, viaChip, telaAcesa };
})();
