// Check PDF security, the dangerous names (JavaScript, Launch...): finds them in the bytes and takes them out.
const PdfNames = (function () {
  const { T } = PdfPage;
  const { latin1, normNomes, inflar } = PdfBytes;

  // what can be stripped: each name is renamed in place to /xxx… (same length, so the file structure stays valid)
  var REM = [
    { id: "js", nomes: ["JavaScript", "JS"], p: "JavaScript", e: "JavaScript", on: 1 },
    { id: "auto", nomes: ["OpenAction", "AA"], p: "Ações automáticas", e: "Automatic actions", on: 1 },
    { id: "launch", nomes: ["Launch"], p: "Abrir programas (Launch)", e: "Program launch (Launch)", on: 1 },
    { id: "files", nomes: ["EmbeddedFiles", "EmbeddedFile"], p: "Arquivos embutidos", e: "Embedded files", on: 1 },
    { id: "media", nomes: ["RichMedia", "Flash", "Movie", "Sound"], p: "Mídia ativa", e: "Active media", on: 1 },
    { id: "xfa", nomes: ["XFA"], p: "Formulário XFA", e: "XFA form", on: 1 },
    { id: "import", nomes: ["ImportData", "GoToE"], p: "Importar dados", e: "Data import", on: 1 },
    { id: "submit", nomes: ["SubmitForm"], p: "Envio de formulário", e: "Form submission", on: 1 },
    { id: "gotor", nomes: ["GoToR"], p: "Abrir outro arquivo", e: "Open other file", on: 1 },
    {
      id: "links",
      nomes: ["URI"],
      p: "Links externos (deixam de funcionar)",
      e: "External links (they stop working)",
      on: 0,
    },
  ];

  function reNome(nm) {
    var p = nm
      .split("")
      .map(function (c) {
        return "(?:" + c + "|#" + c.charCodeAt(0).toString(16) + ")";
      })
      .join("");
    return new RegExp("\\/" + p + "(?![^\\s\\/<>\\[\\]()%{}])", "gi");
  }

  // byte-level clean (no big strings, so large PDFs fit in memory): same renames as the single-file tool, all except links
  var DELIM = {};

  [0, 9, 10, 12, 13, 32, 40, 41, 60, 62, 91, 93, 123, 125, 47, 37].forEach(function (c) {
    DELIM[c] = 1;
  });

  function nomeEm(u8, j, nm) {
    // end index if name nm starts at j (allowing #xx), else -1
    for (var k = 0; k < nm.length; k++) {
      var c = nm.charCodeAt(k);
      if (u8[j] === c) j++;
      else if (u8[j] === 35 && parseInt(String.fromCharCode(u8[j + 1], u8[j + 2]), 16) === c) j += 3;
      else return -1;
    }
    return j < u8.length && !DELIM[u8[j]] ? -1 : j;
  }

  function limparBytes(u8) {
    var cont = {},
      lista = [];
    REM.forEach(function (c) {
      if (c.id !== "links")
        c.nomes.forEach(function (nm) {
          lista.push([nm, c.id, nm.charCodeAt(0)]);
        });
    });
    for (var i = 0, n = u8.length - 1; i < n; i++) {
      if (u8[i] !== 47) continue;
      var b = u8[i + 1];
      for (var q = 0; q < lista.length; q++) {
        if (b !== lista[q][2] && b !== 35) continue;
        var fim = nomeEm(u8, i + 1, lista[q][0]);
        if (fim < 0) continue;
        u8.fill(120, i + 1, fim);
        cont[lista[q][1]] = (cont[lista[q][1]] || 0) + 1;
        i = fim - 1;
        break;
      }
    }
    var feitos = REM.filter(function (c) {
      return cont[c.id];
    }).map(function (c) {
      return T(c.p, c.e) + ": " + cont[c.id];
    });
    return { u8: u8, feitos: feitos };
  }

  function achar(u8, pat, de) {
    var p0 = pat[0];
    for (var i = de || 0, n = u8.length - pat.length; i <= n; i++) {
      if (u8[i] !== p0) continue;
      for (var k = 1; k < pat.length && u8[i + k] === pat[k]; k++);
      if (k === pat.length) return i;
    }
    return -1;
  }

  function bytesDe(s) {
    return Array.prototype.map.call(s, function (c) {
      return c.charCodeAt(0);
    });
  }

  var P_OBJSTM = bytesDe("/ObjStm"),
    P_STREAM = bytesDe("stream"),
    P_END = bytesDe("endstream");

  function compactadoU8(u8) {
    // decompress only object streams, one at a time
    var p = 0,
      achados = false,
      n = 0;
    function prox() {
      if (achados || n++ > 400) return Promise.resolve(achados);
      p = achar(u8, P_OBJSTM, p);
      if (p < 0) return Promise.resolve(achados);
      var st = achar(u8, P_STREAM, p);
      if (st < 0) return Promise.resolve(achados);
      var dic = latin1(u8.subarray(Math.max(0, p - 300), st)),
        ini = st + 6;
      if (u8[ini] === 13) ini++;
      if (u8[ini] === 10) ini++;
      var fim = achar(u8, P_END, ini);
      if (fim < 0) return Promise.resolve(achados);
      p = fim;
      if (!/FlateDecode/.test(dic)) return prox();
      return inflar(u8.subarray(ini, fim)).then(function (t) {
        if (t) {
          var nd = normNomes(t);
          achados = REM.some(function (c) {
            return (
              c.id !== "links" &&
              c.nomes.some(function (nm) {
                return new RegExp("\\/" + nm + "(?![^\\s\\/<>\\[\\]()%{}])").test(nd);
              })
            );
          });
        }
        return prox();
      });
    }
    return prox();
  }

  return { REM, reNome, limparBytes, compactadoU8 };
})();
