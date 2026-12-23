// Video editor, one export: the video chip first, ffmpeg when the chip cannot; and Cancel.
const CutExport = (function () {
  "use strict";
  const { $, t, video, state } = CutTimeline;
  const { trabalhos, limparChip, apagarTrabalho } = CutJournal;
  const { guardar, guardarSom } = CutSave;
  const { painel, fecharPainel, parar, motor, viaChip, telaAcesa } = CutChip;

  $("exportar").onclick = function () {
    exportar(null);
  };

  // retomar: id of an unfinished chip export kept on the disk (VIDEO-JOURNAL), or null for a new export
  function exportar(retomar, motorR) {
    if (!state.item) return;
    video.pause();
    var t0 = Date.now(),
      arquivo =
        state.item.blob instanceof File
          ? state.item.blob
          : new File([state.item.blob], state.item.nome, { type: state.item.tipo || state.item.blob.type });
    var qual = state.altura + "p",
      audio = state.som === "so";
    painel(
      t("Exporting"),
      audio
        ? t("Preparing (sound only)…")
        : state.altura
          ? t("Preparing ({quality})…", { quality: qual })
          : t("Preparing (original quality)…"),
      0,
      [{ texto: t("Cancel"), acao: cancelar }],
    );
    var porChip = retomar ? motorR !== "ff" : !audio && state.altura > 0 && motor !== "ffmpeg",
      chipNota = "",
      trocar = false;
    function prog(parte, rotulo) {
      var s = Math.round((Date.now() - t0) / 1000);
      var pct = Math.round(parte * 100).toLocaleString(InkIdioma.atual),
        seg = s.toLocaleString(InkIdioma.atual);
      if (rotulo) qual = state.altura + "p (" + rotulo + ")";
      painel(
        t("Exporting"),
        audio
          ? t("Extracting the sound · {percent}% · {seconds} s", { percent: pct, seconds: seg })
          : state.altura
            ? t("Converting to {quality} · {percent}% · {seconds} s", { quality: qual, percent: pct, seconds: seg })
            : t("Trimming · {percent}% · {seconds} s", { percent: pct, seconds: seg }),
        parte,
        [{ texto: t("Cancel"), acao: cancelar }],
      );
    }
    // VIDEO-CHIP: the video chip (WebCodecs) first for a conversion; ffmpeg (CPU) when the chip cannot, or with ?motor=ffmpeg
    telaAcesa(true);
    var jid = (state.jobAtual = retomar || Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
    // VIDEO-COPY: an export of a file that is not kept in the Hub gets a copy on the private disk (when there is room),
    // so Continue needs no new pick, also for a short clip (owner 17/12: choosing again costs more than one copy)
    var copiar = !retomar && (state.item.sessao || !state.item.id);
    var job = porChip
      ? viaChip(
          {
            arquivo: arquivo,
            ini: state.ini,
            fim: state.fim,
            som: state.som !== "sem",
            altura: state.altura,
            id: jid,
            retomar: !!retomar,
            copiar: copiar,
          },
          function (p, copia) {
            if (copia)
              painel(
                t("Exporting"),
                t("Keeping a safe copy, so the work can continue if the tab closes · {percent}%", {
                  percent: Math.round(p * 100).toLocaleString(InkIdioma.atual),
                }),
                p,
                [{ texto: t("Cancel"), acao: cancelar }],
              );
            else prog(p, "video chip");
          },
        ).catch(function (e) {
          if (e.cancelado || (retomar && e.codigo !== "chipparou")) throw e;
          chipNota = " · chip: " + e.message;
          if (e.codigo !== "chipparou") {
            apagarTrabalho(jid);
            return null;
          }
          // CHIP-GIVEUP: the same job goes on with ffmpeg; its source copy (.src) stays, the chip's partial output goes
          trocar = true;
          prog(0, "ffmpeg");
          return limparChip(jid).then(function () {
            return null;
          });
        })
      : Promise.resolve(null);
    job
      .then(function (d) {
        if (d) return d;
        if (!audio && state.altura > 0 && window.InkTrabalhos)
          return InkTrabalhos.disponivel().then(function (ok) {
            if (!ok) return semPecas();
            return pecas(
              retomar && motorR === "ff"
                ? retomar
                : trocar
                  ? jid
                  : Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            );
          });
        return semPecas();
      })
      .then(
        function (d) {
          state.ultimoInfo = d.info
            ? " · " +
              (d.info.motor === "chip" ? "video chip" : "ffmpeg") +
              ", " +
              d.info.s +
              " s" +
              (d.info.fps ? ", " + d.info.fps + " fps" : "") +
              (d.info.pausas ? ", " + d.info.pausas + "× resumed" : "") +
              (d.info.pecas
                ? ", " + d.info.pecas + " pieces" + (d.info.retomadas ? " (" + d.info.retomadas + " kept)" : "")
                : "") +
              chipNota
            : "";
          telaAcesa(false);
          (audio ? guardarSom : guardar)(d.blob, d.ext, d.opfs);
        },
        function (e) {
          ffAtivo = null;
          telaAcesa(false);
          if (e.cancelado) return;
          if (retomar) {
            painel(t("Could not continue"), e.message, null, [
              {
                texto: t("OK"),
                acao: function () {
                  fecharPainel();
                  CutOpen.pendentes();
                },
              },
            ]);
            return;
          }
          painel(
            t("Could not export"),
            e.codigo === "vazio"
              ? t("ffmpeg did not produce the video.")
              : e.codigo === "semaudio"
                ? t("This video has no sound, or its sound could not be read.")
                : e.message || t("ffmpeg error"),
            null,
            [{ texto: t("OK"), acao: fecharPainel }],
          );
        },
      );
    function semPecas() {
      return inkFfmpeg
        .rodar(
          {
            arquivo: arquivo,
            ini: state.ini,
            fim: state.fim,
            som: state.som !== "sem",
            soSom: audio,
            altura: audio ? 0 : state.altura,
          },
          function (p) {
            prog(p, porChip ? "ffmpeg" : "");
          },
        )
        .then(function (r) {
          r.info = { motor: "ffmpeg", s: Math.round((Date.now() - t0) / 100) / 10 };
          return r;
        });
    }
    /* VIDEO-PIECES: the ffmpeg conversion in pieces of ~30 s of video, each kept on the private disk with the journal
       (trabalhos/<id>.json + .p<k>). A closed tab, a locked screen or a stuck ffmpeg (the watchdog reruns that piece on
       1 core) costs at most one piece; Continue goes on from the first missing piece. The sound is added once at the end. */
    function pecas(fid) {
      ffAtivo = state.jobAtual = fid;
      var est = null,
        kept = 0;
      var inicio =
        retomar && motorR === "ff"
          ? trabalhos().then(function (l) {
              est =
                l.filter(function (x) {
                  return x.id === fid;
                })[0] || null;
            })
          : trocar
            ? InkTrabalhos.copia(fid, state.item.nome, arquivo.type).then(function (f) {
                est = { copia: !!f };
              })
            : copiar
              ? InkTrabalhos.copiar(fid, arquivo, function (p) {
                  painel(
                    t("Exporting"),
                    t("Keeping a safe copy, so the work can continue if the tab closes · {percent}%", {
                      percent: Math.round(p * 100).toLocaleString(InkIdioma.atual),
                    }),
                    p,
                    [{ texto: t("Cancel"), acao: cancelar }],
                  );
                }).then(function (f) {
                  est = { copia: !!f };
                })
              : Promise.resolve();
      return inicio
        .then(function () {
          if (est && est.fps) return est;
          return inkFfmpeg.rodar({ arquivo: arquivo, info: true }).then(function (r) {
            var fps = r.fps > 0 && r.fps < 1000 ? r.fps : 30;
            est = {
              app: "video-ff",
              nome: state.item.nome,
              tamanho: arquivo.size,
              tipo: arquivo.type,
              copia: !!(est && est.copia),
              pedido: { ini: state.ini, fim: state.fim, som: state.som !== "sem", altura: state.altura },
              fps: fps,
              quadros: Math.round(30 * fps),
              total: Math.max(1, Math.round((state.fim - state.ini) * fps)),
              feitas: 0,
              parte: 0,
            };
            est.n = Math.ceil(est.total / est.quadros);
            return InkTrabalhos.gravar(fid, est).then(function () {
              return est;
            });
          });
        })
        .then(function () {
          kept = est.feitas;
          function proxima(k) {
            if (ffAtivo !== fid) throw Object.assign(new Error("cancelled"), { cancelado: true });
            if (k >= est.n) return null;
            var a = est.pedido.ini + (k * est.quadros) / est.fps,
              q = Math.min(est.quadros, est.total - k * est.quadros);
            return inkFfmpeg
              .rodar(
                { arquivo: arquivo, peca: { a: a, quadros: q }, fps: est.fps, altura: est.pedido.altura },
                function (p) {
                  prog(((k + p) / est.n) * 0.95, "ffmpeg");
                },
              )
              .then(function (r) {
                return InkTrabalhos.guardar(fid, ".p" + k, r.blob);
              })
              .then(function () {
                est.feitas = k + 1;
                est.parte = ((k + 1) / est.n) * 0.95;
                return InkTrabalhos.gravar(fid, est);
              })
              .then(function () {
                return proxima(k + 1);
              });
          }
          return proxima(est.feitas);
        })
        .then(function () {
          var l = [];
          for (var k = 0; k < est.n; k++) l.push(InkTrabalhos.arquivo(fid, ".p" + k, k + ".mp4"));
          return Promise.all(l);
        })
        .then(function (fs) {
          if (
            fs.some(function (f) {
              return !f;
            })
          )
            throw new Error(t("A converted piece is missing on the disk."));
          prog(0.95, "ffmpeg");
          return inkFfmpeg.rodar(
            { arquivo: arquivo, juntar: fs, ini: est.pedido.ini, fim: est.pedido.fim, som: est.pedido.som },
            function (p) {
              prog(0.95 + p * 0.05, "ffmpeg");
            },
          );
        })
        .then(function (r) {
          ffAtivo = null;
          r.info = { motor: "ffmpeg", s: Math.round((Date.now() - t0) / 100) / 10, pecas: est.n, retomadas: kept };
          return InkTrabalhos.apagar(fid).then(function () {
            return r;
          });
        });
    }
  }

  // Cancel of a chip export: stops it, the part done stays on the disk unless the person discards it (a tap by mistake loses nothing)
  var ffAtivo = null;

  function cancelar() {
    var jid = state.jobAtual,
      tinha = !!state.chipW || !!ffAtivo;
    state.jobAtual = ffAtivo = null;
    parar();
    if (!tinha || !jid) return;
    trabalhos().then(function (l) {
      var j = l.filter(function (x) {
        return x.id === jid;
      })[0];
      if (!j) return;
      painel(
        t("Export stopped"),
        t("The part already done ({percent}%) is kept.", {
          percent: Math.round(j.parte * 100).toLocaleString(InkIdioma.atual),
        }),
        j.parte,
        [
          {
            texto: t("Discard"),
            acao: function () {
              apagarTrabalho(jid).then(fecharPainel);
            },
          },
          { texto: t("Keep for later"), acao: fecharPainel },
          {
            texto: t("Continue"),
            principal: true,
            acao: function () {
              exportar(jid, j.app === "video-ff" ? "ff" : null);
            },
          },
        ],
      );
    });
  }

  return { exportar, cancelar };
})();
