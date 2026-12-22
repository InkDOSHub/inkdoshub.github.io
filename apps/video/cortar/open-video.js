// Video editor, opening: the video picked here or in the Video list, and an unfinished export to continue.
const CutOpen = (function () {
  "use strict";
  const { $, t, video, bib, state, desenhar, miniaturas } = CutTimeline;
  const { trabalhos, apagarTrabalho, orfaos } = CutJournal;
  const { painel, fecharPainel } = CutChip;
  const { exportar } = CutExport;

  /* ---------- Open the video ---------- */
  $("nome").textContent = t("Edit");
  var q = new URLSearchParams(location.search),
    id = +q.get("id");

  // a big video is not copied into the Hub, so it cannot travel by ?id=: the person picks it here (read in place)
  function escolher(depois) {
    var inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "video/*,.mp4,.mov,.m4v,.webm,.mkv";
    inp.onchange = function () {
      var f = inp.files[0];
      if (!f) return;
      fecharPainel();
      if (depois) {
        depois(f);
        return;
      }
      carregar({ nome: f.name, tipo: f.type, tamanho: f.size, blob: f, sessao: true });
    };
    inp.click();
  }

  function pendentes() {
    return trabalhos()
      .then(function (l) {
        return orfaos(l).then(function () {
          return l;
        });
      })
      .then(function (l) {
        if (!l.length) return false;
        var j = l.sort(function (a, b) {
          return b.quando - a.quando;
        })[0];
        var pct = Math.round(j.parte * 100).toLocaleString(InkIdioma.atual),
          qual = j.pedido.altura + "p";
        painel(
          t("Unfinished export"),
          t("{name} to {quality} stopped at {percent}% ({when}). The part already done is kept.", {
            name: j.nome,
            quality: qual,
            percent: pct,
            when: new Date(j.quando).toLocaleString(InkIdioma.atual),
          }),
          j.parte,
          [
            {
              texto: t("Discard"),
              acao: function () {
                apagarTrabalho(j.id).then(function () {
                  fecharPainel();
                  inicio();
                });
              },
            },
            {
              texto: t("Continue"),
              principal: true,
              acao: function () {
                continuar(j);
              },
            },
          ],
        );
        return true;
      });
  }

  function continuar(j) {
    var segue = function (it) {
      if (it.tamanho !== j.tamanho || it.nome !== j.nome) {
        painel(
          t("Not the same video"),
          t("Choose {name} ({size}) to continue.", { name: j.nome, size: inkTamanho(j.tamanho) }),
          null,
          [
            {
              texto: t("Back"),
              acao: function () {
                pendentes();
              },
            },
            {
              texto: t("Choose video"),
              principal: true,
              acao: function () {
                continuar(j);
              },
            },
          ],
        );
        return;
      }
      carregar(it, function () {
        state.ini = j.pedido.ini;
        state.fim = j.pedido.fim;
        state.altura = j.pedido.altura;
        state.som = j.pedido.som ? "com" : "sem";
        desenhar();
        exportar(j.id, j.app === "video-ff" ? "ff" : null);
      });
    };
    var copia = !j.copia
      ? Promise.resolve(null)
      : navigator.storage
          .getDirectory()
          .then(function (r) {
            return r.getDirectoryHandle("trabalhos");
          })
          .then(function (d) {
            return d.getFileHandle(j.id + ".src");
          })
          .then(function (h) {
            return h.getFile();
          })
          .then(function (f) {
            return f.size === j.tamanho ? new File([f], j.nome, { type: j.tipo || "video/mp4" }) : null;
          })
          .catch(function () {
            return null;
          });
    copia
      .then(function (f) {
        return f ? f : bib.listar();
      })
      .then(function (r) {
        if (r instanceof File) {
          segue({ nome: r.name, tipo: r.type, tamanho: r.size, blob: r, sessao: true });
          return;
        }
        var lst = r;
        var noHub = lst.filter(function (v) {
          return !v.sessao && v.nome === j.nome && v.tamanho === j.tamanho;
        })[0];
        if (noHub) {
          segue(noHub);
          return;
        }
        painel(
          t("Unfinished export"),
          t(
            "Choose {name} ({size}) again to continue (Safari does not keep access to a file from Files after the tab closes).",
            { name: j.nome, size: inkTamanho(j.tamanho) },
          ),
          null,
          [
            {
              texto: t("Back"),
              acao: function () {
                pendentes();
              },
            },
            {
              texto: t("Choose video"),
              principal: true,
              acao: function () {
                escolher(function (f) {
                  segue({ nome: f.name, tipo: f.type, tamanho: f.size, blob: f, sessao: true });
                });
              },
            },
          ],
        );
      });
  }

  function inicio() {
    bib.listar().then(function (lst) {
      var achado =
        q.has("id") &&
        lst.filter(function (v) {
          return v.id === id;
        })[0];
      if (achado) {
        carregar(achado);
        return;
      }
      painel(
        t("Choose the video"),
        q.get("escolher") === "novo"
          ? t("Choose the video to edit (from Files is faster than Photos).")
          : q.has("escolher")
            ? t("Big videos are not copied into the Hub. Choose it again (from Files is faster than Photos).")
            : t("Open a video in Video and tap Edit."),
        null,
        [
          {
            texto: t("Go to Video"),
            acao: function () {
              location.href = "../";
            },
          },
          {
            texto: t("Choose video"),
            principal: true,
            acao: function () {
              escolher();
            },
          },
        ],
      );
    });
  }

  function carregar(achado, pronto) {
    state.item = achado;
    $("nome").textContent = state.item.nome;
    document.title = t("{name} · Edit video", { name: state.item.nome });
    state.url = URL.createObjectURL(state.item.blob);
    video.src = state.url;
    video.addEventListener(
      "loadedmetadata",
      function () {
        state.dur = isFinite(video.duration) ? video.duration : state.item.duracao || 0;
        state.ini = 0;
        state.fim = state.dur;
        $("exportar").disabled = !state.dur;
        desenhar();
        miniaturas();
        if (pronto) pronto();
      },
      { once: true },
    );
    video.addEventListener("error", function () {
      painel(t("Could not open the video"), t("The browser cannot play this format."), null, [
        {
          texto: t("Back"),
          acao: function () {
            location.href = "../";
          },
        },
      ]);
    });
  }

  return { pendentes, inicio };
})();
