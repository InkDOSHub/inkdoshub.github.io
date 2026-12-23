// Photo editor, the crop frame: ratios, and the corners that can be dragged.
const PhotoCrop = (function () {
  "use strict";
  const { $, PROPORCOES, state, orientado } = PhotoEdit;
  const { controles, pedirDesenho } = PhotoPreview;

  /* ---------- recorte ---------- */

  function razaoAlvo() {
    var p = PROPORCOES.filter(function (x) {
      return x.id === state.estado.proporcao;
    })[0];
    if (!p || p.id === "livre") return 0;
    var o = orientado(state.img.naturalWidth, state.img.naturalHeight);
    if (p.id === "original") return o.w / o.h;
    // follows the photo orientation (landscape or portrait)
    return o.w >= o.h ? p.r : 1 / p.r;
  }

  function escolherProporcao(id) {
    state.estado.proporcao = id;
    ajustarRecorte();
    controles();
    pedirDesenho();
  }

  // fits the crop to the chosen ratio, centered on the current crop
  function ajustarRecorte() {
    var alvo = razaoAlvo();
    if (!alvo) return;
    var o = orientado(state.img.naturalWidth, state.img.naturalHeight),
      r = state.estado.recorte;
    var cx = r.x + r.w / 2,
      cy = r.y + r.h / 2;
    var w = r.w * o.w,
      h = r.h * o.h;
    if (w / h > alvo) w = h * alvo;
    else h = w / alvo;
    var nw = w / o.w,
      nh = h / o.h;
    if (nw > 1) {
      nh /= nw;
      nw = 1;
    }
    if (nh > 1) {
      nw /= nh;
      nh = 1;
    }
    state.estado.recorte = {
      x: Math.min(Math.max(0, cx - nw / 2), 1 - nw),
      y: Math.min(Math.max(0, cy - nh / 2), 1 - nh),
      w: nw,
      h: nh,
    };
  }

  function mostrarRecorte() {
    var el = $("fe-recorte"),
      r = state.estado.recorte;
    el.classList.toggle("md-hide", state.aba !== "recortar");
    el.style.left = r.x * 100 + "%";
    el.style.top = r.y * 100 + "%";
    el.style.width = r.w * 100 + "%";
    el.style.height = r.h * 100 + "%";
  }

  function arrastarRecorte() {
    var el = $("fe-recorte"),
      inicio = null;
    el.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      var m = $("fe-moldura").getBoundingClientRect();
      inicio = {
        x: e.clientX,
        y: e.clientY,
        r: Object.assign({}, state.estado.recorte),
        canto: e.target.dataset.c || "",
        mw: m.width,
        mh: m.height,
      };
    });
    el.addEventListener("pointermove", function (e) {
      if (!inicio) return;
      var dx = (e.clientX - inicio.x) / inicio.mw,
        dy = (e.clientY - inicio.y) / inicio.mh,
        r = Object.assign({}, inicio.r),
        c = inicio.canto;
      var MIN = 0.05;
      if (!c) {
        r.x = Math.min(Math.max(0, r.x + dx), 1 - r.w);
        r.y = Math.min(Math.max(0, r.y + dy), 1 - r.h);
      } else {
        var x1 = r.x,
          y1 = r.y,
          x2 = r.x + r.w,
          y2 = r.y + r.h;
        if (c.indexOf("w") >= 0) x1 = Math.min(Math.max(0, x1 + dx), x2 - MIN);
        if (c.indexOf("e") >= 0) x2 = Math.max(Math.min(1, x2 + dx), x1 + MIN);
        if (c.indexOf("n") >= 0) y1 = Math.min(Math.max(0, y1 + dy), y2 - MIN);
        if (c.indexOf("s") >= 0) y2 = Math.max(Math.min(1, y2 + dy), y1 + MIN);
        var alvo = razaoAlvo();
        if (alvo) {
          // keeps the ratio: height follows width, anchored at the opposite corner
          var o = orientado(state.img.naturalWidth, state.img.naturalHeight);
          var w = (x2 - x1) * o.w,
            h = w / alvo,
            hn = h / o.h;
          if (c.indexOf("n") >= 0) {
            y1 = y2 - hn;
            if (y1 < 0) {
              y1 = 0;
              hn = y2;
              x1 = c.indexOf("w") >= 0 ? x2 - (hn * o.h * alvo) / o.w : x1;
              x2 = c.indexOf("e") >= 0 ? x1 + (hn * o.h * alvo) / o.w : x2;
            }
          } else {
            y2 = y1 + hn;
            if (y2 > 1) {
              y2 = 1;
              hn = 1 - y1;
              x1 = c.indexOf("w") >= 0 ? x2 - (hn * o.h * alvo) / o.w : x1;
              x2 = c.indexOf("e") >= 0 ? x1 + (hn * o.h * alvo) / o.w : x2;
            }
          }
        }
        r = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
      }
      state.estado.recorte = r;
      mostrarRecorte();
    });
    var soltar = function () {
      if (inicio) {
        inicio = null;
        pedirDesenho();
      }
    };
    el.addEventListener("pointerup", soltar);
    el.addEventListener("pointercancel", soltar);
  }

  return { escolherProporcao, ajustarRecorte, mostrarRecorte, arrastarRecorte };
})();
