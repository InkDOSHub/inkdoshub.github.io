// Check PDF security, bytes: text from bytes, names written with #xx codes, compressed data.
const PdfBytes = (function () {
  function latin1(u8) {
    var s = "",
      i,
      n = 0x8000;
    for (i = 0; i < u8.length; i += n) s += String.fromCharCode.apply(null, u8.subarray(i, i + n));
    return s;
  }

  // PDF names may hide letters as #xx (e.g. /J#61vaScript)
  function normNomes(s) {
    return s.replace(/\/[^\s\/<>\[\]()%{}]*#[0-9A-Fa-f]{2}[^\s\/<>\[\]()%{}]*/g, function (m) {
      return m.replace(/#([0-9A-Fa-f]{2})/g, function (_, h) {
        return String.fromCharCode(parseInt(h, 16));
      });
    });
  }

  function inflarU8(bytes, fmt) {
    // whole stream, no size cap
    var ds = new DecompressionStream(fmt),
      w = ds.writable.getWriter();
    w.write(bytes).catch(function () {});
    w.close().catch(function () {});
    return new Response(ds.readable).arrayBuffer().then(function (b) {
      return new Uint8Array(b);
    });
  }

  function inflar(bytes) {
    if (!window.DecompressionStream) return Promise.resolve(null);
    try {
      var ds = new DecompressionStream("deflate"),
        w = ds.writable.getWriter();
      w.write(bytes).catch(function () {});
      w.close().catch(function () {});
      var r = ds.readable.getReader(),
        partes = [],
        tot = 0;
      function ler() {
        return r.read().then(function (x) {
          if (x.done || tot > 2e7) return;
          partes.push(x.value);
          tot += x.value.length;
          return ler();
        });
      }
      return ler()
        .catch(function () {})
        .then(function () {
          var u = new Uint8Array(tot),
            o = 0;
          partes.forEach(function (p) {
            u.set(p, o);
            o += p.length;
          });
          return tot ? latin1(u) : null;
        });
    } catch (_) {
      return Promise.resolve(null);
    }
  }

  function conta(s, re) {
    var m = s.match(re);
    return m ? m.length : 0;
  }

  return { latin1, normNomes, inflarU8, inflar, conta };
})();
