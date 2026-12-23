// Photo editor, drawing on the graphics chip (WebGL): geometry and color in one pass.
const PhotoChip = (function () {
  "use strict";
  const { state, orientado, ampliacao } = PhotoEdit;
  const { temCor, tabelas } = PhotoColor;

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
  var semGpu = /[?&]gpu=0/.test(location.search);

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
      .rotate(state.estado.endireitar)
      .scale(ampliacao(o.w, o.h))
      .rotate(state.estado.giro)
      .scale(state.estado.espelho ? -1 : 1, 1)
      .translate(-fw / 2, -fh / 2)
      .inverse();
    return new Float32Array([M.a, M.b, 0, M.c, M.d, 0, M.e, M.f, 1]);
  }

  function desenharGpu(X, fonte, fw, fh, k, comRecorte) {
    if (!X) return null;
    var g = X.g,
      o = orientado(fw, fh),
      r = comRecorte ? state.estado.recorte : { x: 0, y: 0, w: 1, h: 1 };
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
    g.uniform1f(g.getUniformLocation(X.pr, "sat"), 1 + state.estado.saturacao / 100);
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

  return { contexto, liberar, desenharGpu };
})();
