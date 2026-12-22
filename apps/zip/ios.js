// Zip: Apple file formats read on this device (window.InkIOS). Property lists are in ios-plist.js; here:
// - Apple PNG (CgBI): the "crushed" icons inside an .ipa, which browsers cannot show
// - Mach-O: the program inside an .app (architectures, minimum iOS, encryption, libraries)
(function () {
  "use strict";
  const { ehBinario, plist, provisionamento, xml, js, resumo, texto, pareceTexto, hex } = IosPlist;

  /* ---------- Apple PNG (CgBI) ---------- */
  function ehCgbi(u8) {
    return u8.length > 16 && u8[12] === 0x43 && u8[13] === 0x67 && u8[14] === 0x42 && u8[15] === 0x49;
  }

  async function inflar(u8, tipo) {
    var s = new Blob([u8]).stream().pipeThrough(new DecompressionStream(tipo));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }

  /* Returns a normal PNG Blob: the pixels are un-filtered, BGRA becomes RGBA and the alpha is
     no longer premultiplied, then the canvas writes a standard PNG. */
  async function cgbiParaPng(u8) {
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength),
      p = 8,
      w = 0,
      h = 0,
      prof = 0,
      cor = 0,
      entrelace = 0,
      idat = [],
      tam = 0;
    while (p + 8 <= u8.length) {
      var len = dv.getUint32(p),
        tipo = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
      if (tipo === "IHDR") {
        w = dv.getUint32(p + 8);
        h = dv.getUint32(p + 12);
        prof = u8[p + 16];
        cor = u8[p + 17];
        entrelace = u8[p + 20];
      } else if (tipo === "IDAT") {
        idat.push(u8.subarray(p + 8, p + 8 + len));
        tam += len;
      } else if (tipo === "IEND") break;
      p += 12 + len;
    }
    if (prof !== 8 || (cor !== 6 && cor !== 2) || entrelace || !w || !h || w * h > 40e6)
      throw new Error("Unsupported Apple PNG");
    var z = new Uint8Array(tam),
      o = 0;
    idat.forEach(function (c) {
      z.set(c, o);
      o += c.length;
    });
    var raw;
    try {
      raw = await inflar(z, "deflate-raw");
    } catch (e) {
      raw = await inflar(z, "deflate");
    }
    var bpp = cor === 6 ? 4 : 3,
      linha = w * bpp,
      px = new Uint8ClampedArray(w * h * 4),
      ant = new Uint8Array(linha),
      cur = new Uint8Array(linha);
    for (var y = 0; y < h; y++) {
      var base = y * (linha + 1),
        f = raw[base];
      for (var x = 0; x < linha; x++) {
        var v = raw[base + 1 + x],
          a = x >= bpp ? cur[x - bpp] : 0,
          b = ant[x],
          c = x >= bpp ? ant[x - bpp] : 0;
        if (f === 1) v += a;
        else if (f === 2) v += b;
        else if (f === 3) v += (a + b) >> 1;
        else if (f === 4) {
          var pp = a + b - c,
            pa = Math.abs(pp - a),
            pb = Math.abs(pp - b),
            pc = Math.abs(pp - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        cur[x] = v & 255;
      }
      for (x = 0; x < w; x++) {
        var s = x * bpp,
          d = (y * w + x) * 4,
          al = bpp === 4 ? cur[s + 3] : 255;
        var r = cur[s + 2],
          g = cur[s + 1],
          bl = cur[s];
        if (al && al < 255) {
          r = (r * 255) / al;
          g = (g * 255) / al;
          bl = (bl * 255) / al;
        }
        px[d] = r;
        px[d + 1] = g;
        px[d + 2] = bl;
        px[d + 3] = al;
      }
      var tmp = ant;
      ant = cur;
      cur = tmp;
    }
    var cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    cv.getContext("2d").putImageData(new ImageData(px, w, h), 0, 0);
    return new Promise(function (ok, erro) {
      cv.toBlob(function (bl) {
        if (bl) ok(bl);
        else erro(new Error("Could not draw the image"));
      }, "image/png");
    });
  }

  /* ---------- Mach-O ---------- */
  var CPU = { 7: "x86", 12: "arm", 16777223: "x86_64", 16777228: "arm64", 33554444: "arm64_32" };
  var TIPO = { 1: "object", 2: "executable", 6: "dynamic library", 8: "bundle", 10: "dSYM" };

  function versao(v) {
    return (v >>> 16) + "." + ((v >> 8) & 255) + (v & 255 ? "." + (v & 255) : "");
  }

  async function bytesDe(file, a, b) {
    return new Uint8Array(await file.slice(a, b).arrayBuffer());
  }

  /* file: a Blob. Returns null when it is not Mach-O. */
  async function macho(file) {
    var cab = await bytesDe(file, 0, 4096),
      dv = new DataView(cab.buffer),
      mag = dv.getUint32(0);
    var fatias = [];
    if (mag === 0xcafebabe || mag === 0xcafebabf) {
      var n = dv.getUint32(4),
        d64 = mag === 0xcafebabf;
      if (n > 32) return null;
      for (var i = 0; i < n; i++) {
        var q = 8 + i * (d64 ? 32 : 20);
        fatias.push({ off: d64 ? Number(dv.getBigUint64(q + 8)) : dv.getUint32(q + 8) });
      }
    } else fatias.push({ off: 0 });
    var r = [];
    for (var k = 0; k < fatias.length; k++) {
      var h = await bytesDe(file, fatias[k].off, fatias[k].off + 32),
        hv = new DataView(h.buffer),
        m = hv.getUint32(0, true);
      if (m !== 0xfeedface && m !== 0xfeedfacf) {
        if (fatias.length === 1) return null;
        continue;
      }
      var e64 = m === 0xfeedfacf,
        cpu = hv.getUint32(4, true),
        tipo = hv.getUint32(12, true),
        ncmds = hv.getUint32(16, true),
        tamCmds = hv.getUint32(20, true);
      var ini = fatias[k].off + (e64 ? 32 : 28),
        cmds = await bytesDe(file, ini, ini + Math.min(tamCmds, 4 << 20)),
        cv = new DataView(cmds.buffer);
      var a = {
        arq: CPU[cpu] || "cpu " + cpu,
        tipo: TIPO[tipo] || "type " + tipo,
        bits: e64 ? 64 : 32,
        libs: [],
        minOS: "",
        sdk: "",
        plataforma: "",
        cripto: null,
        assinado: false,
      };
      for (var p = 0, c = 0; c < ncmds && p + 8 <= cmds.length; c++) {
        var cmd = cv.getUint32(p, true),
          tam = cv.getUint32(p + 4, true);
        if (tam < 8) break;
        if (cmd === 0xc || cmd === 0x80000018 || cmd === 0xd || cmd === 0x8000001f || cmd === 0x80000023) {
          var so = cv.getUint32(p + 8, true),
            fim = p + so;
          while (fim < p + tam && cmds[fim]) fim++;
          a.libs.push(new TextDecoder().decode(cmds.subarray(p + so, fim)) + (cmd === 0x80000018 ? " (weak)" : ""));
        } else if (cmd === 0x21 || cmd === 0x2c)
          a.cripto = cv.getUint32(p + 16, true); // LC_ENCRYPTION_INFO(_64): cryptid
        else if (cmd === 0x25 || cmd === 0x24 || cmd === 0x2f || cmd === 0x30) {
          a.plataforma = { 0x25: "iOS", 0x24: "macOS", 0x2f: "tvOS", 0x30: "watchOS" }[cmd];
          a.minOS = versao(cv.getUint32(p + 8, true));
          a.sdk = versao(cv.getUint32(p + 12, true));
        } else if (cmd === 0x32) {
          a.plataforma =
            { 1: "macOS", 2: "iOS", 3: "tvOS", 4: "watchOS", 6: "Mac Catalyst", 7: "iOS Simulator", 11: "visionOS" }[
              cv.getUint32(p + 8, true)
            ] || "";
          a.minOS = versao(cv.getUint32(p + 12, true));
          a.sdk = versao(cv.getUint32(p + 16, true));
        } else if (cmd === 0x1d) a.assinado = true; // LC_CODE_SIGNATURE
        p += tam;
      }
      r.push(a);
    }
    return r.length ? r : null;
  }

  /* PNG and JPEG files kept whole inside another file (such as Assets.car) */
  function imagensSoltas(u8) {
    var r = [],
      n = u8.length,
      i = 0;
    while (r.length < 1000 && i < n - 12) {
      if (
        u8[i] === 0x89 &&
        u8[i + 1] === 0x50 &&
        u8[i + 2] === 0x4e &&
        u8[i + 3] === 0x47 &&
        u8[i + 4] === 0x0d &&
        u8[i + 5] === 0x0a
      ) {
        var p = i + 8,
          ok = false;
        while (p + 12 <= n) {
          var len = ((u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3]) >>> 0;
          if (len > n) break;
          var tipo = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
          p += 12 + len;
          if (tipo === "IEND") {
            ok = true;
            break;
          }
        }
        if (ok && p <= n) {
          r.push(new Blob([u8.slice(i, p)], { type: "image/png" }));
          i = p;
          continue;
        }
      } else if (u8[i] === 0xff && u8[i + 1] === 0xd8 && u8[i + 2] === 0xff && (u8[i + 3] & 0xf0) === 0xe0) {
        for (var q = i + 4; q < n - 1; q++)
          if (u8[q] === 0xff && u8[q + 1] === 0xd9) {
            r.push(new Blob([u8.slice(i, q + 2)], { type: "image/jpeg" }));
            i = q + 1;
            break;
          }
      }
      i++;
    }
    return r;
  }

  window.InkIOS = {
    imagensSoltas: imagensSoltas,
    plist: plist,
    ehBinario: ehBinario,
    provisionamento: provisionamento,
    xml: xml,
    js: js,
    resumo: resumo,
    texto: texto,
    pareceTexto: pareceTexto,
    hex: hex,
    ehCgbi: ehCgbi,
    cgbiParaPng: cgbiParaPng,
    macho: macho,
  };
})();
