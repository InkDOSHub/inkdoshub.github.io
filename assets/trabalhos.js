/* InkTrabalhos (JOBS-JOURNAL, owner 17/12): a long job keeps its state and the part already done on this site's private
   disk, so a closed tab, a left app or a tab Safari killed loses nothing: the app opens with Continue or Discard.
   Files in OPFS trabalhos/: <id>.json (state, small, rewritten at each safe point), <id>.src (VIDEO-COPY: a copy of a
   source the Hub does not keep, so Continue needs no new pick; only with room for it), plus the job's own files.
   Writes go through assets/disco-worker.js (sync access handles); reads and deletes from the page.
   InkTrabalhos.disponivel() -> Promise<bool>     listar(app) -> [{id, ...state}]   gravar(id, estado)
   copiar(id, file, aoProgresso) -> File (the copy, same name/type) or null (no room / no OPFS)
   copia(id, nome, tipo) -> File or null          apagar(id)                          orfaos() removes files with no state
   MIT, part of InkDOS Hub. */
(function () {
  "use strict";
  var DIR = "trabalhos", W = null, prox = 1, espera = {};
  var BASE = new URL(".", document.currentScript.src).href;
  function worker() {
    if (W) return W;
    W = new Worker(BASE + "disco-worker.js?v=1");
    W.onmessage = function (e) { var d = e.data, p = espera[d.n]; if (!p) return; if ("parte" in d && !("ok" in d)) { if (p.prog) p.prog(d.parte); return; } delete espera[d.n]; d.erro ? p.erro(new Error(d.erro)) : p.ok(d); };
    W.onerror = function (e) { var l = espera; espera = {}; W = null; Object.keys(l).forEach(function (k) { l[k].erro(new Error((e && e.message) || "disk worker stopped")); }); };
    return W;
  }
  function pedir(q, prog) { return new Promise(function (ok, erro) { q.n = prox++; espera[q.n] = { ok: ok, erro: erro, prog: prog }; worker().postMessage(q); }); }
  function pasta() { return navigator.storage.getDirectory().then(function (r) { return r.getDirectoryHandle(DIR, { create: true }); }); }
  var disp = null;
  function disponivel() {
    if (disp) return disp;
    // sync handles exist only inside workers (not on the page's prototype in every browser): one tiny probe through the worker
    disp = (!navigator.storage || !navigator.storage.getDirectory || typeof Worker === "undefined") ? Promise.resolve(false)
      : pasta().then(function (d) {
        return pedir({ op: "gravar", dir: DIR, nome: "probe.tmp", texto: "" }).then(function () { return d.removeEntry("probe.tmp").catch(function () {}).then(function () { return true; }); });
      }).catch(function () { return false; });
    return disp;
  }
  function entradas(d) {
    var l = [], it = d.values();
    function seg() { return it.next().then(function (x) { if (x.done) return l; l.push(x.value); return seg(); }); }
    return seg();
  }
  window.InkTrabalhos = {
    disponivel: disponivel,
    novoId: function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); },
    listar: function (app) {
      return disponivel().then(function (ok) {
        if (!ok) return [];
        return pasta().then(entradas).then(function (hs) {
          return Promise.all(hs.filter(function (h) { return /\.json$/.test(h.name); }).map(function (h) {
            return h.getFile().then(function (f) { return f.text(); }).then(function (tx) {
              try { var j = JSON.parse(tx); if (!app || j.app === app) { j.id = h.name.replace(/\.json$/, ""); return j; } } catch (_) {}
              return null;
            }, function () { return null; });
          }));
        }).then(function (l) { return l.filter(Boolean).sort(function (a, b) { return b.quando - a.quando; }); });
      }).catch(function () { return []; });
    },
    gravar: function (id, estado) {
      estado.quando = Date.now();
      return disponivel().then(function (ok) { if (ok) return pedir({ op: "gravar", dir: DIR, nome: id + ".json", texto: JSON.stringify(estado) }); });
    },
    copiar: function (id, arquivo, prog) {
      return disponivel().then(function (ok) {
        if (!ok) return null;
        return (navigator.storage.estimate ? navigator.storage.estimate() : Promise.resolve(null)).then(function (e) {
          if (!e || e.quota - e.usage < arquivo.size * 1.2 + 200e6) return null; // no room: Continue will ask for the file
          return pedir({ op: "copiar", dir: DIR, nome: id + ".src", arquivo: arquivo }, prog).then(function () {
            return InkTrabalhos.copia(id, arquivo.name, arquivo.type);
          }, function () { return pasta().then(function (d) { return d.removeEntry(id + ".src"); }).catch(function () {}).then(function () { return null; }); });
        });
      });
    },
    copia: function (id, nome, tipo) {
      return pasta().then(function (d) { return d.getFileHandle(id + ".src"); }).then(function (h) { return h.getFile(); })
        .then(function (f) { return new File([f], nome, { type: tipo || f.type }); }).catch(function () { return null; });
    },
    apagar: function (id) {
      return pasta().then(function (d) {
        return entradas(d).then(function (hs) { return Promise.all(hs.filter(function (h) { return h.name.indexOf(id + ".") === 0; }).map(function (h) { return d.removeEntry(h.name).catch(function () {}); })); });
      }).catch(function () {});
    },
    // files of a job whose state was never written (tab closed while copying): removed; ativos = ids running in this tab
    orfaos: function (ativos) {
      return disponivel().then(function (ok) {
        if (!ok) return;
        return pasta().then(function (d) {
          return entradas(d).then(function (hs) {
            var vivos = {}; hs.forEach(function (h) { if (/\.json$/.test(h.name)) vivos[h.name.replace(/\.json$/, "")] = 1; });
            (ativos || []).forEach(function (a) { if (a) vivos[a] = 1; });
            return Promise.all(hs.filter(function (h) { return !vivos[h.name.replace(/\..*$/, "")]; }).map(function (h) { return d.removeEntry(h.name).catch(function () {}); }));
          });
        });
      }).catch(function () {});
    },
  };
})();
