// Home screen, handing files to an app: keeps a copy in IndexedDB where the app looks for it, and gives the address
// to open. lancador.js says how each app receives its files.
const FileHandoff = (function () {
  "use strict";
  const { INKDOS } = FileRoutes;

  var P = window.InkPaginas;
  var RAIZ = P.raiz;

  function idNovo() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  /* limpar: days after which forgotten hand-offs are removed (0 = no cleanup) */
  function gravar(banco, loja, valor, chave, limpar) {
    return new Promise(function (ok, erro) {
      var req = indexedDB.open(banco, 1);
      req.onupgradeneeded = function () {
        req.result.createObjectStore(loja);
      };
      req.onerror = function () {
        erro(req.error);
      };
      req.onsuccess = function () {
        var db = req.result,
          tx = db.transaction(loja, "readwrite"),
          st = tx.objectStore(loja);
        if (limpar) {
          // hand-offs forgotten for more than "limpar" days
          var c = st.openCursor();
          c.onsuccess = function () {
            var k = c.result;
            if (!k) return;
            if (Date.now() - ((k.value && (k.value.at || k.value.lastModified)) || 0) > limpar * 864e5) k.delete();
            k.continue();
          };
        }
        st.put(valor, chave);
        tx.oncomplete = function () {
          db.close();
          ok();
        };
        tx.onerror = tx.onabort = function () {
          db.close();
          erro(tx.error);
        };
      };
    });
  }

  function bytes(files) {
    return Promise.all(
      files.map(function (f) {
        return f.arrayBuffer().then(function (d) {
          return { name: f.name, type: f.type || "", lastModified: f.lastModified || Date.now(), data: d };
        });
      }),
    );
  }

  /* NO-COPIES (owner 2026-12-15): handing a file to an app means writing a copy of it to this site's storage.
     Big files are not copied: the app is opened and the file is chosen there, so it is read where it is. */
  var GRANDE = 50e6;

  function grande(files) {
    return (
      files.reduce(function (n, f) {
        return n + (f.size || 0);
      }, 0) > GRANDE
    );
  }

  function urlApp(rota, files) {
    if (INKDOS[rota.app]) return RAIZ + "inkdos/apps/" + INKDOS[rota.app] + "/index.html?suite=1";
    if (rota.app === "codigo") return RAIZ + "apps/codigo/";
    return (
      RAIZ +
      P.apps.filter(function (a) {
        return a.id === rota.app;
      })[0].url
    );
  }

  /* Prepares the hand-off and returns the address of the app that opens the files. */
  function preparar(rota, files) {
    var id = idNovo();
    if (grande(files)) return Promise.reject({ grande: true });
    if (INKDOS[rota.app]) {
      return bytes(files.slice(0, 1))
        .then(function (l) {
          var v = l[0];
          v.at = Date.now();
          return gravar("inkdos-launch-handoff", "files", v, id, 1);
        })
        .then(function () {
          return RAIZ + "inkdos/apps/" + INKDOS[rota.app] + "/index.html?suite=1#inkdos-launch=" + id;
        });
    }
    if (rota.app === "codigo") {
      var agora = Date.now(),
        caminhos = [];
      return bytes(files)
        .then(function (l) {
          var p = Promise.resolve();
          // FileType do VS Code: 1 = arquivo, 2 = pasta
          p = p.then(function () {
            return gravar("inkdoshub-codigo", "files", { type: 2, ctime: agora, mtime: agora }, "/Received");
          });
          l.forEach(function (v) {
            var nome = v.name.replace(/[\/\\]/g, "_") || "arquivo",
              caminho = "/Received/" + nome;
            caminhos.push(caminho);
            p = p.then(function () {
              return gravar(
                "inkdoshub-codigo",
                "files",
                { type: 1, ctime: agora, mtime: agora, data: new Uint8Array(v.data) },
                caminho,
              );
            });
          });
          return p.then(function () {
            return gravar("inkdoshub-codigo-abrir", "abrir", { caminhos: caminhos, at: agora }, "pedido");
          });
        })
        .then(function () {
          return RAIZ + "apps/codigo/";
        });
    }
    return bytes(files)
      .then(function (l) {
        return gravar("inkdoshub-entrada", "arquivos", { arquivos: l, at: Date.now() }, id, 1);
      })
      .then(function () {
        return (
          RAIZ +
          P.apps.filter(function (a) {
            return a.id === rota.app;
          })[0].url +
          "#ink-arquivos=" +
          id
        );
      });
  }

  return { urlApp, preparar };
})();
