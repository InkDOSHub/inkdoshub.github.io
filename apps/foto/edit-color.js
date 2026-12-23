// Photo editor, drawing on the CPU: geometry on a canvas, then the color of each pixel.
const PhotoColor = (function () {
  "use strict";
  const { AJUSTES, state, orientado, ampliacao } = PhotoEdit;

  /* Draws the photo (source of size fw×fh) on the canvas, with optional crop, at scale k. */
  function desenhar(fonte, fw, fh, k, comRecorte) {
    var o = orientado(fw, fh),
      r = comRecorte ? state.estado.recorte : { x: 0, y: 0, w: 1, h: 1 };
    var cw = Math.max(1, Math.round(r.w * o.w * k)),
      ch = Math.max(1, Math.round(r.h * o.h * k));
    var c = document.createElement("canvas");
    c.width = cw;
    c.height = ch;
    var g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.scale(k, k);
    g.translate(-r.x * o.w, -r.y * o.h);
    g.translate(o.w / 2, o.h / 2);
    g.rotate((state.estado.endireitar * Math.PI) / 180);
    var s = ampliacao(o.w, o.h);
    g.scale(s, s);
    g.rotate((state.estado.giro * Math.PI) / 180);
    if (state.estado.espelho) g.scale(-1, 1);
    g.drawImage(fonte, -fw / 2, -fh / 2, fw, fh);
    return c;
  }

  /* ---------- cor ---------- */

  function temCor() {
    return AJUSTES.some(function (a) {
      return state.estado[a.id] !== 0;
    });
  }

  function tabelas() {
    var ex = Math.pow(2, state.estado.exposicao / 50); // ±2 pontos de luz
    var br = (state.estado.brilho / 100) * 0.35; // adds up to ±35%
    var ct = 1 + (state.estado.contraste / 100) * (state.estado.contraste > 0 ? 1 : 0.7);
    // warmth: more red and less blue; tint: positive pulls toward magenta, negative toward green
    var q = (state.estado.calor / 100) * 0.12,
      tm = (state.estado.tom / 100) * 0.1;
    var mult = [(1 + q) * (1 + tm / 2), 1 - tm, (1 - q) * (1 + tm / 2)];
    var L = [new Uint8ClampedArray(256), new Uint8ClampedArray(256), new Uint8ClampedArray(256)];
    for (var ch = 0; ch < 3; ch++) {
      for (var i = 0; i < 256; i++) {
        var v = (i / 255) * ex + br;
        v = (v - 0.5) * ct + 0.5;
        L[ch][i] = Math.round(v * mult[ch] * 255);
      }
    }
    return L;
  }

  function aplicarCor(c) {
    if (!temCor()) return c;
    var g = c.getContext("2d"),
      d = g.getImageData(0, 0, c.width, c.height),
      p = d.data;
    var L = tabelas(),
      R = L[0],
      G = L[1],
      B = L[2],
      sat = 1 + state.estado.saturacao / 100,
      n = p.length;
    for (var i = 0; i < n; i += 4) {
      var r = R[p[i]],
        gg = G[p[i + 1]],
        b = B[p[i + 2]];
      if (sat !== 1) {
        var l = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
        r = l + (r - l) * sat;
        gg = l + (gg - l) * sat;
        b = l + (b - l) * sat;
      }
      p[i] = r;
      p[i + 1] = gg;
      p[i + 2] = b;
    }
    g.putImageData(d, 0, 0);
    return c;
  }

  return { desenhar, temCor, tabelas, aplicarCor };
})();
