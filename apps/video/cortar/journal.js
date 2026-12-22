// Video editor, the exports left unfinished on the private disk (VIDEO-JOURNAL): lists them and removes what is not needed.
const CutJournal = (function () {
  "use strict";
  const { state } = CutTimeline;

  // VIDEO-JOURNAL: an export left unfinished (tab closed, app left, Safari killed the tab) is offered first
  function trabalhos() {
    if (!navigator.storage || !navigator.storage.getDirectory) return Promise.resolve([]);
    return navigator.storage
      .getDirectory()
      .then(function (r) {
        return r.getDirectoryHandle("trabalhos");
      })
      .then(function (d) {
        var l = [],
          it = d.values();
        function prox() {
          return it.next().then(function (x) {
            if (x.done) return l;
            if (!/\.json$/.test(x.value.name)) return prox();
            return x.value
              .getFile()
              .then(function (f) {
                return f.text();
              })
              .then(function (tx) {
                try {
                  var j = JSON.parse(tx);
                  if (j.app === "video" || j.app === "video-ff") {
                    j.id = x.value.name.replace(/\.json$/, "");
                    l.push(j);
                  }
                } catch (_) {}
                return prox();
              });
          });
        }
        return prox();
      })
      .catch(function () {
        return [];
      });
  }

  // CHIP-GIVEUP: only what the chip wrote (its index and partial output); the source copy and the journal stay for ffmpeg
  function limparChip(jid) {
    if (!navigator.storage || !navigator.storage.getDirectory) return Promise.resolve();
    return navigator.storage
      .getDirectory()
      .then(function (r) {
        return Promise.all([
          r
            .getDirectoryHandle("trabalhos")
            .then(function (d) {
              return d.removeEntry(jid + ".idx").catch(function () {});
            })
            .catch(function () {}),
          r
            .getDirectoryHandle("hub-arquivos")
            .then(function (d) {
              return d.removeEntry(jid + ".mp4").catch(function () {});
            })
            .catch(function () {}),
        ]);
      })
      .catch(function () {});
  }

  function apagarTrabalho(jid) {
    if (!navigator.storage || !navigator.storage.getDirectory) return Promise.resolve();
    return navigator.storage.getDirectory().then(function (r) {
      return Promise.all([
        window.InkTrabalhos ? InkTrabalhos.apagar(jid) : null,
        r
          .getDirectoryHandle("trabalhos")
          .then(function (d) {
            return Promise.all(
              [".json", ".idx", ".src"].map(function (x) {
                return d.removeEntry(jid + x).catch(function () {});
              }),
            );
          })
          .catch(function () {}),
        r
          .getDirectoryHandle("hub-arquivos")
          .then(function (d) {
            return d.removeEntry(jid + ".mp4").catch(function () {});
          })
          .catch(function () {}),
      ]);
    });
  }

  function orfaos(l) {
    // a copy or journal whose state never got written (tab closed while copying): removed
    if (!navigator.storage || !navigator.storage.getDirectory) return Promise.resolve();
    var vivos = {};
    l.forEach(function (j) {
      vivos[j.id] = 1;
    });
    return navigator.storage
      .getDirectory()
      .then(function (r) {
        return r.getDirectoryHandle("trabalhos");
      })
      .then(function (d) {
        var it = d.keys(),
          apagar = [];
        function prox() {
          return it.next().then(function (x) {
            if (x.done) return Promise.all(apagar);
            var jid = x.value.replace(/\.[^.]+$/, "");
            if (!vivos[jid] && !/\.json$/.test(x.value) && jid !== state.jobAtual)
              apagar.push(d.removeEntry(x.value).catch(function () {}));
            return prox();
          });
        }
        return prox();
      })
      .catch(function () {});
  }

  return { trabalhos, limparChip, apagarTrabalho, orfaos };
})();
