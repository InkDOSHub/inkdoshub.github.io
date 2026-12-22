// Photo editor, the preview: draws the small copy again after every change and shows the values.
const PhotoPreview = (function () {
  "use strict";
  const { $, AJUSTES, state } = PhotoEdit;
  const { desenhar, aplicarCor } = PhotoColor;
  const { contexto, desenharGpu } = PhotoChip;

  function valores() {
    var f = function (v) {
      return (v > 0 ? "+" : "") + Math.round(v).toLocaleString(window.InkIdioma ? InkIdioma.atual : "en");
    };
    AJUSTES.forEach(function (a) {
      $("fe-" + a.id + "-v").textContent = f(state.estado[a.id]);
    });
    $("fe-endireitar-v").textContent =
      (state.estado.endireitar > 0 ? "+" : "") +
      state.estado.endireitar.toLocaleString(window.InkIdioma ? InkIdioma.atual : "en") +
      "°";
  }

  function controles() {
    AJUSTES.forEach(function (a) {
      $("fe-" + a.id).value = state.estado[a.id];
    });
    $("fe-endireitar").value = state.estado.endireitar;
    $("fe-ajustar").classList.toggle("md-hide", state.aba !== "ajustar");
    $("fe-recortar").classList.toggle("md-hide", state.aba !== "recortar");
    $("fe-aba-ajustar").classList.toggle("on", state.aba === "ajustar");
    $("fe-aba-recortar").classList.toggle("on", state.aba === "recortar");
    Array.prototype.forEach.call(document.querySelectorAll("[data-prop]"), function (b) {
      b.classList.toggle("on", b.dataset.prop === state.estado.proporcao);
    });
    valores();
  }

  /* ---------- desenho ---------- */

  function pedirDesenho() {
    if (state.desenhoPendente) return;
    state.desenhoPendente = true;
    requestAnimationFrame(function () {
      state.desenhoPendente = false;
      desenharPrevia();
    });
  }

  function desenharPrevia() {
    if (!state.img) return;
    controles();
    var recortar = state.aba !== "recortar"; // in crop mode the whole photo shows, with the frame on top
    if (state.glPrevia === null) state.glPrevia = contexto() || false;
    var c =
      desenharGpu(state.glPrevia || null, state.previa, state.previa.width, state.previa.height, 1, recortar) ||
      aplicarCor(desenhar(state.previa, state.previa.width, state.previa.height, 1, recortar));
    var tela = $("fe-tela"),
      palco = $("fe-palco");
    tela.width = c.width;
    tela.height = c.height;
    tela.getContext("2d").drawImage(c, 0, 0);
    // fits the stage, without exceeding the preview size
    var k = Math.min((palco.clientWidth - 24) / c.width, (palco.clientHeight - 24) / c.height);
    var m = $("fe-moldura");
    m.style.width = Math.max(1, Math.floor(c.width * k)) + "px";
    m.style.height = Math.max(1, Math.floor(c.height * k)) + "px";
    PhotoCrop.mostrarRecorte();
  }

  return { valores, controles, pedirDesenho };
})();
