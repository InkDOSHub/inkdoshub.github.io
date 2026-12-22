// Photo editor, the choices: light and color adjustments, crop ratios, and the size of the photo after them.
const PhotoEdit = (function () {
  "use strict";

  // What the files of the editor share and change: the photo, its small copy and the choices made (estado).
  const state = {
    img: null,
    previa: null,
    estado: null,
    aba: "ajustar",
    fim: null,
    desenhoPendente: false,
    glPrevia: null,
  };

  var t = window.InkIdioma
    ? InkIdioma.t
    : function (s) {
        return s;
      };
  var $ = function (id) {
    return document.getElementById(id);
  };
  var LADO_PREVIA = 1600,
    MAX_PIXELS = 16e6;

  function adjustment(id, nome) {
    return { id: id, nome: nome, min: -100, max: 100 };
  }
  var AJUSTES = [
    adjustment("exposicao", function () {
      return t("Exposure");
    }),
    adjustment("brilho", function () {
      return t("Brightness");
    }),
    adjustment("contraste", function () {
      return t("Contrast");
    }),
    adjustment("saturacao", function () {
      return t("Saturation");
    }),
    adjustment("calor", function () {
      return t("Warmth");
    }),
    adjustment("tom", function () {
      return t("Tint");
    }),
  ];
  var PROPORCOES = [
    {
      id: "livre",
      nome: function () {
        return t("Free");
      },
    },
    {
      id: "original",
      nome: function () {
        return t("Original");
      },
    },
    {
      id: "1:1",
      nome: function () {
        return t("Square");
      },
      r: 1,
    },
    {
      id: "4:3",
      nome: function () {
        return "4:3";
      },
      r: 4 / 3,
    },
    {
      id: "3:2",
      nome: function () {
        return "3:2";
      },
      r: 3 / 2,
    },
    {
      id: "16:9",
      nome: function () {
        return "16:9";
      },
      r: 16 / 9,
    },
  ];

  function novoEstado() {
    var e = { giro: 0, espelho: false, endireitar: 0, recorte: { x: 0, y: 0, w: 1, h: 1 }, proporcao: "livre" };
    AJUSTES.forEach(function (a) {
      e[a.id] = 0;
    });
    return e;
  }

  /* ---------- geometria ---------- */

  // photo size after the 90° rotations
  function orientado(w, h) {
    return state.estado.giro % 180 ? { w: h, h: w } : { w: w, h: h };
  }

  // how much to zoom when straightening so no empty corner shows
  function ampliacao(w, h) {
    var a = (Math.abs(state.estado.endireitar) * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a);
    return Math.max((w * c + h * s) / w, (w * s + h * c) / h);
  }

  return { t, $, LADO_PREVIA, MAX_PIXELS, AJUSTES, PROPORCOES, novoEstado, orientado, ampliacao, state };
})();
