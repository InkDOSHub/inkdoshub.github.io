// InkDOS Hub photo editor: the basics of a phone editor, made here.
// Crop (with ratios), rotate 90°, flip, straighten and light and color adjustments.
// No layers: the original photo stays as is and "Save copy" writes a new copy.
//
// Preview: a reduced copy of the photo (up to 1600 px) is drawn on every change.
// Final copy: the full photo is drawn again, at full size on the graphics chip (WebGL); without it, on the CPU
// up to 16 megapixels.
// Color: exposure, brightness, contrast, warmth and tint become a per-channel table (LUT); saturation
// mixes each pixel with its gray.
(function () {
  "use strict";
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

  var AJUSTES = [
    {
      id: "exposicao",
      nome: function () {
        return t("Exposure");
      },
      min: -100,
      max: 100,
    },
    {
      id: "brilho",
      nome: function () {
        return t("Brightness");
      },
      min: -100,
      max: 100,
    },
    {
      id: "contraste",
      nome: function () {
        return t("Contrast");
      },
      min: -100,
      max: 100,
    },
    {
      id: "saturacao",
      nome: function () {
        return t("Saturation");
      },
      min: -100,
      max: 100,
    },
    {
      id: "calor",
      nome: function () {
        return t("Warmth");
      },
      min: -100,
      max: 100,
    },
    {
      id: "tom",
      nome: function () {
        return t("Tint");
      },
      min: -100,
      max: 100,
    },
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

  var img = null,
    previa = null,
    estado = null,
    aba = "ajustar",
    fim = null,
    desenhoPendente = false;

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
    return estado.giro % 180 ? { w: h, h: w } : { w: w, h: h };
  }
  // how much to zoom when straightening so no empty corner shows
  function ampliacao(w, h) {
    var a = (Math.abs(estado.endireitar) * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a);
    return Math.max((w * c + h * s) / w, (w * s + h * c) / h);
  }
  /* Draws the photo (source of size fw×fh) on the canvas, with optional crop, at scale k. */
  function desenhar(fonte, fw, fh, k, comRecorte) {
    var o = orientado(fw, fh),
      r = comRecorte ? estado.recorte : { x: 0, y: 0, w: 1, h: 1 };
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
    g.rotate((estado.endireitar * Math.PI) / 180);
    var s = ampliacao(o.w, o.h);
    g.scale(s, s);
    g.rotate((estado.giro * Math.PI) / 180);
    if (estado.espelho) g.scale(-1, 1);
    g.drawImage(fonte, -fw / 2, -fh / 2, fw, fh);
    return c;
  }

  /* ---------- cor ---------- */

  function temCor() {
    return AJUSTES.some(function (a) {
      return estado[a.id] !== 0;
    });
  }
  function tabelas() {
    var ex = Math.pow(2, estado.exposicao / 50); // ±2 pontos de luz
    var br = (estado.brilho / 100) * 0.35; // adds up to ±35%
    var ct = 1 + (estado.contraste / 100) * (estado.contraste > 0 ? 1 : 0.7);
    // warmth: more red and less blue; tint: positive pulls toward magenta, negative toward green
    var q = (estado.calor / 100) * 0.12,
      tm = (estado.tom / 100) * 0.1;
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
      sat = 1 + estado.saturacao / 100,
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

  /* ---------- graphics chip (PHOTO-GPU) ----------
     Geometry (crop, rotations, flip, straighten) and color in one WebGL pass: the chip maps each output pixel to the
     photo and applies the same per-channel table and saturation as aplicarCor(). No full-size copy on the CPU, no
     getImageData loop (measured on a 48 MP photo: the CPU path took ~0.6 s per preview change and saved only 16 MP).
     ?gpu=0 forces the CPU path. Any failure (no WebGL, photo larger than the chip's texture limit, lost context)
     falls back to the CPU path. */
  var VS =
    "attribute vec2 p;uniform mat3 m;uniform vec2 tam;varying vec2 uv;void main(){vec2 o=(p*0.5+0.5)*tam;" +
    "o.y=tam.y-o.y;uv=(m*vec3(o,1.0)).xy;gl_Position=vec4(p,0.0,1.0);}";
  var FS =
    "precision highp float;varying vec2 uv;uniform vec2 fs;uniform sampler2D t;uniform sampler2D lut;uniform float sat;uniform float cor;" +
    "void main(){vec2 q=uv/fs;if(q.x<0.0||q.y<0.0||q.x>1.0||q.y>1.0){gl_FragColor=vec4(0.0);return;}vec4 c=texture2D(t,q);" +
    "if(cor>0.5){vec3 i=(floor(c.rgb*255.0+0.5)+0.5)/256.0;c.r=texture2D(lut,vec2(i.r,0.5)).r;" +
    "c.g=texture2D(lut,vec2(i.g,0.5)).g;c.b=texture2D(lut,vec2(i.b,0.5)).b;" +
    "float l=dot(c.rgb,vec3(0.2126,0.7152,0.0722));c.rgb=clamp(l+(c.rgb-l)*sat,0.0,1.0);}gl_FragColor=c;}";
  var semGpu = /[?&]gpu=0/.test(location.search),
    glPrevia = null;
  function contexto() {
    if (semGpu) return null;
    var c = document.createElement("canvas"),
      g = null;
    try {
      g = c.getContext("webgl", {
        preserveDrawingBuffer: true,
        premultipliedAlpha: false,
        antialias: false,
        alpha: true,
      });
    } catch (_) {}
    if (!g) return null;
    var sh = function (tipo, src) {
      var x = g.createShader(tipo);
      g.shaderSource(x, src);
      g.compileShader(x);
      return g.getShaderParameter(x, g.COMPILE_STATUS) ? x : null;
    };
    var v = sh(g.VERTEX_SHADER, VS),
      f = sh(g.FRAGMENT_SHADER, FS);
    if (!v || !f) return null;
    var pr = g.createProgram();
    g.attachShader(pr, v);
    g.attachShader(pr, f);
    g.linkProgram(pr);
    if (!g.getProgramParameter(pr, g.LINK_STATUS)) return null;
    g.useProgram(pr);
    var b = g.createBuffer();
    g.bindBuffer(g.ARRAY_BUFFER, b);
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
    var lp = g.getAttribLocation(pr, "p");
    g.enableVertexAttribArray(lp);
    g.vertexAttribPointer(lp, 2, g.FLOAT, false, 0, 0);
    var tex = function (u) {
      var x = g.createTexture();
      g.activeTexture(g.TEXTURE0 + u);
      g.bindTexture(g.TEXTURE_2D, x);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, u ? g.NEAREST : g.LINEAR);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, u ? g.NEAREST : g.LINEAR);
      return x;
    };
    tex(1);
    tex(0);
    g.uniform1i(g.getUniformLocation(pr, "t"), 0);
    g.uniform1i(g.getUniformLocation(pr, "lut"), 1);
    var lim = Math.min(g.getParameter(g.MAX_TEXTURE_SIZE), g.getParameter(g.MAX_RENDERBUFFER_SIZE)),
      vp = g.getParameter(g.MAX_VIEWPORT_DIMS);
    c.__gl = g;
    return { c: c, g: g, pr: pr, fonte: null, lim: Math.min(lim, vp[0], vp[1]) };
  }
  /* frees a canvas now instead of at the next full garbage collection (WebKit keeps a 12 MP buffer
     and its WebGL context alive until then): drop the context, then shrink the canvas to nothing */
  function liberar(c) {
    if (!c) return;
    try {
      var x = c.__gl && c.__gl.getExtension("WEBGL_lose_context");
      if (x) x.loseContext();
    } catch (_) {}
    c.__gl = null;
    c.width = c.height = 0;
  }
  // same transform as desenhar(), inverted: output pixel -> photo pixel
  function matriz(fw, fh, k, r, o) {
    var M = new DOMMatrix()
      .scale(k, k)
      .translate(-r.x * o.w, -r.y * o.h)
      .translate(o.w / 2, o.h / 2)
      .rotate(estado.endireitar)
      .scale(ampliacao(o.w, o.h))
      .rotate(estado.giro)
      .scale(estado.espelho ? -1 : 1, 1)
      .translate(-fw / 2, -fh / 2)
      .inverse();
    return new Float32Array([M.a, M.b, 0, M.c, M.d, 0, M.e, M.f, 1]);
  }
  function desenharGpu(X, fonte, fw, fh, k, comRecorte) {
    if (!X) return null;
    var g = X.g,
      o = orientado(fw, fh),
      r = comRecorte ? estado.recorte : { x: 0, y: 0, w: 1, h: 1 };
    var cw = Math.max(1, Math.round(r.w * o.w * k)),
      ch = Math.max(1, Math.round(r.h * o.h * k));
    if (Math.max(fw, fh, cw, ch) > X.lim || g.isContextLost()) return null;
    if (X.fonte !== fonte) {
      g.activeTexture(g.TEXTURE0);
      g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, fonte);
      X.fonte = fonte;
    }
    var cor = temCor();
    if (cor) {
      var L = tabelas(),
        d = new Uint8Array(256 * 4);
      for (var i = 0; i < 256; i++) {
        d[i * 4] = L[0][i];
        d[i * 4 + 1] = L[1][i];
        d[i * 4 + 2] = L[2][i];
        d[i * 4 + 3] = 255;
      }
      g.activeTexture(g.TEXTURE1);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 256, 1, 0, g.RGBA, g.UNSIGNED_BYTE, d);
    }
    X.c.width = cw;
    X.c.height = ch;
    // the browser may give a smaller drawing buffer than asked (a memory cap): draw at the largest size it gives
    if (g.drawingBufferWidth < cw || g.drawingBufferHeight < ch) {
      var f = Math.min(g.drawingBufferWidth / cw, g.drawingBufferHeight / ch) * 0.999;
      if (!(f > 0.05)) return null;
      return desenharGpu(X, fonte, fw, fh, k * f, comRecorte);
    }
    g.viewport(0, 0, cw, ch);
    g.uniformMatrix3fv(g.getUniformLocation(X.pr, "m"), false, matriz(fw, fh, k, r, o));
    g.uniform2f(g.getUniformLocation(X.pr, "tam"), cw, ch);
    g.uniform2f(g.getUniformLocation(X.pr, "fs"), fw, fh);
    g.uniform1f(g.getUniformLocation(X.pr, "sat"), 1 + estado.saturacao / 100);
    g.uniform1f(g.getUniformLocation(X.pr, "cor"), cor ? 1 : 0);
    g.clearColor(0, 0, 0, 0);
    g.clear(g.COLOR_BUFFER_BIT);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    if (g.getError() !== g.NO_ERROR || g.isContextLost()) {
      X.fonte = null;
      return null;
    }
    return X.c;
  }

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
      ent.value = estado[a.id];
      out.id = "fe-" + a.id + "-v";
      ent.addEventListener("input", function () {
        estado[a.id] = +ent.value;
        valores();
        pedirDesenho();
      });
      // toque duplo no nome volta a zero
      rot.addEventListener("dblclick", function () {
        estado[a.id] = 0;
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
      estado = novoEstado();
      controles();
      pedirDesenho();
    };
    $("fe-aba-ajustar").onclick = function () {
      aba = "ajustar";
      controles();
      pedirDesenho();
    };
    $("fe-aba-recortar").onclick = function () {
      aba = "recortar";
      controles();
      pedirDesenho();
    };
    $("fe-girar").onclick = function () {
      // rotates the photo and the crop together, 90° to the left
      var r = estado.recorte;
      estado.recorte = { x: r.y, y: 1 - r.x - r.w, w: r.h, h: r.w };
      estado.giro = (estado.giro + 270) % 360;
      if (estado.proporcao !== "livre") ajustarRecorte();
      pedirDesenho();
    };
    $("fe-espelhar").onclick = function () {
      var r = estado.recorte;
      estado.espelho = !estado.espelho;
      estado.recorte = { x: 1 - r.x - r.w, y: r.y, w: r.w, h: r.h };
      pedirDesenho();
    };
    $("fe-endireitar").addEventListener("input", function () {
      estado.endireitar = +this.value;
      valores();
      pedirDesenho();
    });
    $("fe-endireitar-nome").addEventListener("dblclick", function () {
      estado.endireitar = 0;
      controles();
      pedirDesenho();
    });
    arrastarRecorte();
    addEventListener("resize", pedirDesenho);
  }

  function valores() {
    var f = function (v) {
      return (v > 0 ? "+" : "") + Math.round(v).toLocaleString(window.InkIdioma ? InkIdioma.atual : "en");
    };
    AJUSTES.forEach(function (a) {
      $("fe-" + a.id + "-v").textContent = f(estado[a.id]);
    });
    $("fe-endireitar-v").textContent =
      (estado.endireitar > 0 ? "+" : "") +
      estado.endireitar.toLocaleString(window.InkIdioma ? InkIdioma.atual : "en") +
      "°";
  }
  function controles() {
    AJUSTES.forEach(function (a) {
      $("fe-" + a.id).value = estado[a.id];
    });
    $("fe-endireitar").value = estado.endireitar;
    $("fe-ajustar").classList.toggle("md-hide", aba !== "ajustar");
    $("fe-recortar").classList.toggle("md-hide", aba !== "recortar");
    $("fe-aba-ajustar").classList.toggle("on", aba === "ajustar");
    $("fe-aba-recortar").classList.toggle("on", aba === "recortar");
    Array.prototype.forEach.call(document.querySelectorAll("[data-prop]"), function (b) {
      b.classList.toggle("on", b.dataset.prop === estado.proporcao);
    });
    valores();
  }

  /* ---------- recorte ---------- */

  function razaoAlvo() {
    var p = PROPORCOES.filter(function (x) {
      return x.id === estado.proporcao;
    })[0];
    if (!p || p.id === "livre") return 0;
    var o = orientado(img.naturalWidth, img.naturalHeight);
    if (p.id === "original") return o.w / o.h;
    // follows the photo orientation (landscape or portrait)
    return o.w >= o.h ? p.r : 1 / p.r;
  }
  function escolherProporcao(id) {
    estado.proporcao = id;
    ajustarRecorte();
    controles();
    pedirDesenho();
  }
  // fits the crop to the chosen ratio, centered on the current crop
  function ajustarRecorte() {
    var alvo = razaoAlvo();
    if (!alvo) return;
    var o = orientado(img.naturalWidth, img.naturalHeight),
      r = estado.recorte;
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
    estado.recorte = {
      x: Math.min(Math.max(0, cx - nw / 2), 1 - nw),
      y: Math.min(Math.max(0, cy - nh / 2), 1 - nh),
      w: nw,
      h: nh,
    };
  }
  function mostrarRecorte() {
    var el = $("fe-recorte"),
      r = estado.recorte;
    el.classList.toggle("md-hide", aba !== "recortar");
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
        r: Object.assign({}, estado.recorte),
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
          var o = orientado(img.naturalWidth, img.naturalHeight);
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
      estado.recorte = r;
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

  /* ---------- desenho ---------- */

  function pedirDesenho() {
    if (desenhoPendente) return;
    desenhoPendente = true;
    requestAnimationFrame(function () {
      desenhoPendente = false;
      desenharPrevia();
    });
  }
  function desenharPrevia() {
    if (!img) return;
    controles();
    var recortar = aba !== "recortar"; // in crop mode the whole photo shows, with the frame on top
    if (glPrevia === null) glPrevia = contexto() || false;
    var c =
      desenharGpu(glPrevia || null, previa, previa.width, previa.height, 1, recortar) ||
      aplicarCor(desenhar(previa, previa.width, previa.height, 1, recortar));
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
    mostrarRecorte();
  }

  /* ---------- abrir, salvar, fechar ---------- */

  function abrir(url, aoTerminar) {
    fim = aoTerminar;
    estado = novoEstado();
    aba = "ajustar";
    var caixa = $("edicao");
    if (!caixa.firstChild || !$("fe-tela")) montar();
    caixa.classList.remove("md-hide");
    var i = new Image();
    i.decoding = "async";
    i.onload = function () {
      img = i;
      var k = Math.min(1, LADO_PREVIA / Math.max(i.naturalWidth, i.naturalHeight));
      previa = document.createElement("canvas");
      previa.width = Math.max(1, Math.round(i.naturalWidth * k));
      previa.height = Math.max(1, Math.round(i.naturalHeight * k));
      previa.getContext("2d").drawImage(i, 0, 0, previa.width, previa.height);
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
    if (!img) return;
    var b = $("fe-salvar");
    b.disabled = true;
    setTimeout(function () {
      var o = orientado(img.naturalWidth, img.naturalHeight),
        r = estado.recorte;
      var area = r.w * o.w * r.h * o.h,
        k = Math.min(1, Math.sqrt(MAX_PIXELS / area));
      // the chip draws the photo at full size; the CPU path keeps the 16 MP limit
      var c = desenharGpu(contexto(), img, img.naturalWidth, img.naturalHeight, 1, true);
      try {
        if (!c) c = aplicarCor(desenhar(img, img.naturalWidth, img.naturalHeight, k, true));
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
    var f = fim;
    if (img) {
      img.removeAttribute("src");
    }
    liberar(previa);
    img = null;
    previa = null;
    fim = null;
    if (glPrevia) liberar(glPrevia.c);
    glPrevia = null;
    var tela = $("fe-tela");
    if (tela) {
      tela.width = tela.height = 1;
    }
    if (f) f(canvas || null);
  }
  // leaving the page: give the chip memory back at once
  addEventListener("pagehide", function () {
    if (glPrevia) liberar(glPrevia.c);
    glPrevia = null;
  });

  window.InkEditorFoto = { abrir: abrir, liberar: liberar };
})();
