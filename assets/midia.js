/* InkDOS Hub local file library (photos, videos, music).
   Files live in this site's IndexedDB, on this device. Nothing is uploaded.
   Big files the person picks (over GRANDE) are not copied: they stay where they are
   (Files, Photos) and are listed only for this page visit. This saves disk writes and time.
   Files the Hub makes (exports, recordings) are always kept: adicionar(files, true). */
(function () {
  function abrir(nome) {
    return new Promise(function (ok, erro) {
      var r = indexedDB.open(nome, 1);
      r.onupgradeneeded = function () {
        r.result.createObjectStore("itens", { keyPath: "id", autoIncrement: true });
      };
      r.onsuccess = function () {
        ok(r.result);
      };
      r.onerror = function () {
        erro(r.error);
      };
    });
  }
  function pedido(db, modo, fn) {
    return new Promise(function (ok, erro) {
      var t = db.transaction("itens", modo),
        s = t.objectStore("itens"),
        res = fn(s);
      t.oncomplete = function () {
        ok(res && "result" in res ? res.result : undefined);
      };
      t.onerror = t.onabort = function () {
        erro(t.error);
      };
    });
  }
  // VIDEO-JOURNAL: a file the Hub already wrote on its private disk (OPFS, e.g. hub-arquivos/<id>.mp4) is kept by its path,
  // not copied into IndexedDB again; the list opens it from the disk.
  function opfsArquivo(caminho) {
    var p = caminho.split("/");
    return navigator.storage
      .getDirectory()
      .then(function (r) {
        return r.getDirectoryHandle(p[0]);
      })
      .then(function (d) {
        return d.getFileHandle(p[1]);
      })
      .then(function (h) {
        return h.getFile();
      });
  }
  function opfsApagar(caminho) {
    var p = caminho.split("/");
    return navigator.storage
      .getDirectory()
      .then(function (r) {
        return r.getDirectoryHandle(p[0]);
      })
      .then(function (d) {
        return d.removeEntry(p[1]);
      })
      .catch(function () {});
  }
  function resolver(l) {
    return Promise.all(
      l.map(function (i) {
        if (!i.opfs || i.blob) return i;
        return opfsArquivo(i.opfs).then(
          function (f) {
            i.blob = new File([f], i.nome, { type: i.tipo });
            return i;
          },
          function () {
            return null;
          },
        );
      }),
    ).then(function (r) {
      return r.filter(Boolean);
    });
  }
  window.InkBiblioteca = function (nome) {
    var dbp = abrir(nome).catch(function () {
      return null;
    });
    var memoria = [],
      prox = 1; // without IndexedDB (private browsing): only for this session
    var sessao = [],
      proxSessao = -1; // big files, not copied: negative ids, only for this visit
    return {
      listar: function () {
        return dbp
          .then(function (db) {
            return db
              ? pedido(db, "readonly", function (s) {
                  return s.getAll();
                })
              : memoria.slice();
          })
          .then(resolver)
          .then(function (l) {
            return l.concat(sessao);
          });
      },
      adicionar: function (arquivos, guardar) {
        var todos = [].map.call(arquivos, function (f) {
          return f.inkOpfs
            ? { nome: f.name, tipo: f.type, tamanho: f.size, data: Date.now(), opfs: f.inkOpfs }
            : { nome: f.name, tipo: f.type, tamanho: f.size, data: Date.now(), blob: f };
        });
        var itens = todos.filter(function (i) {
          return guardar || i.tamanho <= InkBiblioteca.GRANDE;
        });
        todos.forEach(function (i) {
          if (itens.indexOf(i) < 0) {
            i.id = proxSessao--;
            i.sessao = true;
            sessao.push(i);
          }
        });
        return dbp.then(function (db) {
          if (!db) {
            itens.forEach(function (i) {
              i.id = prox++;
              memoria.push(i);
            });
            return todos;
          }
          return Promise.all(
            itens.map(function (i) {
              return pedido(db, "readwrite", function (s) {
                return s.add(i);
              }).then(function (id) {
                i.id = id;
                return i;
              });
            }),
          ).then(function () {
            return resolver(todos);
          });
        });
      },
      trocar: function (item) {
        if (item.sessao) return Promise.resolve();
        var guarda = item.opfs ? Object.assign({}, item, { blob: undefined }) : item;
        if (item.opfs) delete guarda.blob;
        return dbp.then(function (db) {
          if (db)
            return pedido(db, "readwrite", function (s) {
              return s.put(guarda);
            });
        });
      },
      remover: function (id) {
        if (id < 0) {
          sessao = sessao.filter(function (i) {
            return i.id !== id;
          });
          return Promise.resolve();
        }
        return dbp.then(function (db) {
          if (!db) {
            memoria = memoria.filter(function (i) {
              return i.id !== id;
            });
            return;
          }
          return pedido(db, "readonly", function (s) {
            return s.get(id);
          }).then(function (i) {
            return pedido(db, "readwrite", function (s) {
              return s.delete(id);
            }).then(function () {
              if (i && i.opfs) return opfsApagar(i.opfs);
            });
          });
        });
      },
      limpar: function () {
        sessao = [];
        return dbp.then(function (db) {
          memoria = [];
          if (!db) return;
          return pedido(db, "readonly", function (s) {
            return s.getAll();
          }).then(function (l) {
            return pedido(db, "readwrite", function (s) {
              return s.clear();
            }).then(function () {
              return Promise.all(
                l
                  .filter(function (i) {
                    return i.opfs;
                  })
                  .map(function (i) {
                    return opfsApagar(i.opfs);
                  }),
              );
            });
          });
        });
      },
    };
  };
  InkBiblioteca.GRANDE = 50e6; // bytes: picked files above this are not copied
  window.inkTamanho = function (n) {
    var loc = window.InkIdioma ? InkIdioma.atual : undefined;
    function um(v) {
      return v.toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    }
    return n > 1e9
      ? um(n / 1e9) + " GB"
      : n > 1e6
        ? um(n / 1e6) + " MB"
        : Math.max(1, Math.round(n / 1e3)).toLocaleString(loc) + " kB";
  };
  /* Downloads the file (Downloads). */
  window.inkBaixar = function (arq) {
    var a = document.createElement("a"),
      u = URL.createObjectURL(arq);
    a.href = u;
    a.download = arq.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () {
      URL.revokeObjectURL(u);
    }, 60000);
  };
  /* System share sheet ("Save to Files" on iPhone); where it does not exist, downloads. */
  window.inkPartilhar = function (arq) {
    var pode = false;
    try {
      pode = !!(navigator.canShare && navigator.canShare({ files: [arq] }));
    } catch (_) {}
    if (!pode) {
      inkBaixar(arq);
      return Promise.resolve();
    }
    return navigator.share({ files: [arq] }).catch(function (e) {
      if (!e || e.name !== "AbortError") inkBaixar(arq);
    });
  };
  /* Progress panel of Video and the video editor (#progresso, #p-titulo, #p-texto, #p-barra, #p-botoes).
     parte: 0 to 1, or null without a bar. botoes: [{texto, acao, principal}] */
  window.inkPainel = function (titulo, texto, parte, botoes) {
    var $ = function (id) {
      return document.getElementById(id);
    };
    $("progresso").classList.add("on");
    $("p-titulo").textContent = titulo;
    $("p-texto").textContent = texto || "";
    $("p-barra").style.display = parte == null ? "none" : "";
    $("p-barra").firstChild.style.width = Math.round((parte || 0) * 100) + "%";
    var b = $("p-botoes");
    b.innerHTML = "";
    (botoes || []).forEach(function (x) {
      var e = document.createElement("button");
      e.className = "ink-btn" + (x.principal ? " principal" : "");
      e.textContent = x.texto;
      e.onclick = x.acao;
      b.appendChild(e);
    });
  };
  window.inkFecharPainel = function () {
    document.getElementById("progresso").classList.remove("on");
  };
  window.inkTempo = function (s) {
    if (!isFinite(s)) return "--:--";
    s = Math.max(0, Math.floor(s));
    var h = Math.floor(s / 3600),
      m = Math.floor(s / 60) % 60,
      x = s % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0");
  };
  /* "Open" button of the empty screen (data-abrir): clicks the page's file input, without inline handlers (CSP). */
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-abrir]"),
      a = document.getElementById("abrir");
    if (b && a) a.click();
  });
})();
