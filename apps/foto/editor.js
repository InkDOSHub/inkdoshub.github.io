// InkDOS Hub photo editor: the basics of a phone editor, made here.
// Crop (with ratios), rotate 90°, flip, straighten and light and color adjustments.
// No layers: the original photo stays as is and "Save copy" writes a new copy.
//
// Preview: a reduced copy of the photo (up to 1600 px) is drawn on every change.
// Final copy: the full photo is drawn again, at full size on the graphics chip (WebGL); without it, on the CPU
// up to 16 megapixels.
// Color: exposure, brightness, contrast, warmth and tint become a per-channel table (LUT); saturation
// mixes each pixel with its gray.
// Files: edit-settings.js, edit-color.js, edit-chip.js, edit-preview.js, edit-crop.js; this one has the screen, open,
// save and close.
(function () {
  "use strict";
  const { t, $, LADO_PREVIA, MAX_PIXELS, AJUSTES, PROPORCOES, state, novoEstado, orientado } = PhotoEdit;
  const { desenhar, aplicarCor } = PhotoColor;
  const { contexto, liberar, desenharGpu } = PhotoChip;
  const { valores, controles, pedirDesenho } = PhotoPreview;
  const { escolherProporcao, ajustarRecorte, arrastarRecorte } = PhotoCrop;

  /* ---------- tela ---------- */

  function montar() {
    var caixa = $("edicao");
    caixa.innerHTML =
      '<header class="ink-bar">' +
      '<button class="ink-btn" id="fe-cancelar" type="button"></button>' +
      '<span class="ink-title" id="fe-titulo"></span>' +
      '<span class="ink-spacer"></span>' +
      '<button class="ink-btn" id="fe-desfazer" type="button"></button>' +
      '<button class="ink-btn on" id="fe-salvar" type="button"></button>' +
      "</header>" +
      '<div class="fe-palco" id="fe-palco" data-idioma-nao><div class="fe-moldura" id="fe-moldura"><canvas id="fe-tela"></canvas>' +
      '<div class="fe-recorte md-hide" id="fe-recorte"><i data-c="nw"></i><i data-c="ne"></i><i data-c="sw"></i><i data-c="se"></i></div></div></div>' +
      '<div class="fe-painel">' +
      '<div class="fe-abas"><button class="ink-btn" id="fe-aba-ajustar" type="button"></button>' +
      '<button class="ink-btn" id="fe-aba-recortar" type="button"></button></div>' +
      '<div id="fe-ajustar"></div>' +
      '<div id="fe-recortar" class="md-hide"><div class="fe-linha" id="fe-props"></div>' +
      '<div class="fe-linha"><button class="ink-btn" id="fe-girar" type="button" data-icone="girar-esq"></button>' +
      '<button class="ink-btn" id="fe-espelhar" type="button" data-icone="espelhar"></button></div>' +
      '<div class="md-row"><label for="fe-endireitar" id="fe-endireitar-nome"></label>' +
      '<input type="range" id="fe-endireitar" min="-45" max="45" step="0.5"><output id="fe-endireitar-v"></output></div>' +
      "</div></div>";
    $("fe-cancelar").textContent = t("Cancel");
    $("fe-titulo").textContent = t("Edit photo");
    $("fe-desfazer").textContent = t("Reset");
    $("fe-salvar").textContent = t("Save copy");
    $("fe-aba-ajustar").textContent = t("Adjust");
    $("fe-aba-recortar").textContent = t("Crop and rotate");
    $("fe-girar").title = t("Rotate left");
    $("fe-girar").setAttribute("aria-label", t("Rotate left"));
    $("fe-espelhar").title = t("Flip");
    $("fe-espelhar").setAttribute("aria-label", t("Flip"));
    $("fe-endireitar-nome").textContent = t("Straighten");

    var aj = $("fe-ajustar");
    AJUSTES.forEach(function (a) {
      var linha = document.createElement("div");
      linha.className = "md-row";
      linha.innerHTML = '<label></label><input type="range" step="1"><output></output>';
      var rot = linha.children[0],
        ent = linha.children[1],
        out = linha.children[2];
      rot.textContent = a.nome();
      rot.htmlFor = ent.id = "fe-" + a.id;
      ent.min = a.min;
      ent.max = a.max;
      ent.value = state.estado[a.id];
      out.id = "fe-" + a.id + "-v";
      ent.addEventListener("input", function () {
        state.estado[a.id] = +ent.value;
        valores();
        pedirDesenho();
      });
      // toque duplo no nome volta a zero
      rot.addEventListener("dblclick", function () {
        state.estado[a.id] = 0;
        ent.value = 0;
        valores();
        pedirDesenho();
      });
      aj.appendChild(linha);
    });
    var pr = $("fe-props");
    PROPORCOES.forEach(function (p) {
      var b = document.createElement("button");
      b.className = "ink-btn";
      b.type = "button";
      b.dataset.prop = p.id;
      b.textContent = p.nome();
      b.addEventListener("click", function () {
        escolherProporcao(p.id);
      });
      pr.appendChild(b);
    });
    if (window.inkIcones) inkIcones(caixa);

    $("fe-cancelar").onclick = function () {
      fechar(false);
    };
    $("fe-salvar").onclick = salvar;
    $("fe-desfazer").onclick = function () {
      state.estado = novoEstado();
      controles();
      pedirDesenho();
    };
    $("fe-aba-ajustar").onclick = function () {
      state.aba = "ajustar";
      controles();
      pedirDesenho();
    };
    $("fe-aba-recortar").onclick = function () {
      state.aba = "recortar";
      controles();
      pedirDesenho();
    };
    $("fe-girar").onclick = function () {
      // rotates the photo and the crop together, 90° to the left
      var r = state.estado.recorte;
      state.estado.recorte = { x: r.y, y: 1 - r.x - r.w, w: r.h, h: r.w };
      state.estado.giro = (state.estado.giro + 270) % 360;
      if (state.estado.proporcao !== "livre") ajustarRecorte();
      pedirDesenho();
    };
    $("fe-espelhar").onclick = function () {
      var r = state.estado.recorte;
      state.estado.espelho = !state.estado.espelho;
      state.estado.recorte = { x: 1 - r.x - r.w, y: r.y, w: r.w, h: r.h };
      pedirDesenho();
    };
    $("fe-endireitar").addEventListener("input", function () {
      state.estado.endireitar = +this.value;
      valores();
      pedirDesenho();
    });
    $("fe-endireitar-nome").addEventListener("dblclick", function () {
      state.estado.endireitar = 0;
      controles();
      pedirDesenho();
    });
    arrastarRecorte();
    addEventListener("resize", pedirDesenho);
  }

  /* ---------- abrir, salvar, fechar ---------- */

  function abrir(url, aoTerminar) {
    state.fim = aoTerminar;
    state.estado = novoEstado();
    state.aba = "ajustar";
    var caixa = $("edicao");
    if (!caixa.firstChild || !$("fe-tela")) montar();
    caixa.classList.remove("md-hide");
    var i = new Image();
    i.decoding = "async";
    i.onload = function () {
      state.img = i;
      var k = Math.min(1, LADO_PREVIA / Math.max(i.naturalWidth, i.naturalHeight));
      state.previa = document.createElement("canvas");
      state.previa.width = Math.max(1, Math.round(i.naturalWidth * k));
      state.previa.height = Math.max(1, Math.round(i.naturalHeight * k));
      state.previa.getContext("2d").drawImage(i, 0, 0, state.previa.width, state.previa.height);
      controles();
      pedirDesenho();
    };
    i.onerror = function () {
      fechar(false);
      var s = $("sub");
      if (s) s.textContent = t("This photo could not be opened in the editor.");
    };
    i.src = url;
  }

  function salvar() {
    if (!state.img) return;
    var b = $("fe-salvar");
    b.disabled = true;
    setTimeout(function () {
      var o = orientado(state.img.naturalWidth, state.img.naturalHeight),
        r = state.estado.recorte;
      var area = r.w * o.w * r.h * o.h,
        k = Math.min(1, Math.sqrt(MAX_PIXELS / area));
      // the chip draws the photo at full size; the CPU path keeps the 16 MP limit
      var c = desenharGpu(contexto(), state.img, state.img.naturalWidth, state.img.naturalHeight, 1, true);
      try {
        if (!c) c = aplicarCor(desenhar(state.img, state.img.naturalWidth, state.img.naturalHeight, k, true));
      } catch (e) {
        b.disabled = false;
        b.textContent = t("The photo is too large to save on this device.");
        return;
      }
      b.disabled = false;
      fechar(c);
    }, 30);
  }

  function fechar(canvas) {
    $("edicao").classList.add("md-hide");
    var f = state.fim;
    if (state.img) {
      state.img.removeAttribute("src");
    }
    liberar(state.previa);
    state.img = null;
    state.previa = null;
    state.fim = null;
    if (state.glPrevia) liberar(state.glPrevia.c);
    state.glPrevia = null;
    var tela = $("fe-tela");
    if (tela) {
      tela.width = tela.height = 1;
    }
    if (f) f(canvas || null);
  }

  // leaving the page: give the chip memory back at once
  addEventListener("pagehide", function () {
    if (state.glPrevia) liberar(state.glPrevia.c);
    state.glPrevia = null;
  });

  window.InkEditorFoto = { abrir: abrir, liberar: liberar };
})();
