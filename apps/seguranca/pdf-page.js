// Check PDF security, what every part uses: the two languages, sizes as text, download, SHA-256.
const PdfPage = (function () {
  // What the files of this page share and change.
  const state = {
    ultimo: null,
    lote: null,
  };

  var pt = /^pt/i.test(document.documentElement.lang || navigator.language || "");

  function T(p, e) {
    return pt ? p : e;
  }

  function tam(b) {
    return b < 1048576 ? Math.max(1, Math.round(b / 1024)) + " KB" : (b / 1048576).toFixed(1) + " MB";
  }

  function baixar(blob, nome) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove(); // blob URL kept alive: Safari may start a big download minutes later
  }

  function sha256(u8) {
    return crypto.subtle
      ? crypto.subtle.digest("SHA-256", u8).then(function (b) {
          return Array.prototype.map
            .call(new Uint8Array(b), function (x) {
              return ("0" + x.toString(16)).slice(-2);
            })
            .join("");
        })
      : Promise.resolve("?");
  }

  return { pt, T, tam, baixar, sha256, state };
})();
