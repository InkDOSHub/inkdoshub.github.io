// Simple video editor, like the iPhone Photos one: pick the segment, remove or keep the sound and
// export at original (trim only, fast) or 1080p, 720p or 480p. The result becomes a new video
// in the Video list. "Sound only" stores just the audio (.m4a) in the Music list (for example, the sound of
// a screen recording). The video arrives via ?id= (the player's "Edit").
(function () {
  "use strict";
  var $ = function (id) {
    return document.getElementById(id);
  };
  var t = InkIdioma.t;
  var video = $("video"),
    faixa = $("faixa"),
    bib = InkBiblioteca("inkdoshub-video");
  var item = null,
    dur = 0,
    ini = 0,
    fim = 0,
    som = "com",
    altura = 0,
    url = null;
  var MIN = 0.5; // minimum segment, in seconds

  function hms(s) {
    s = Math.max(0, s);
    var m = Math.floor(s / 60),
      r = s - m * 60;
    return (
      m +
      ":" +
      r.toLocaleString(InkIdioma.atual, { minimumIntegerDigits: 2, minimumFractionDigits: 1, maximumFractionDigits: 1 })
    );
  }
  function desenhar() {
    var p = function (t) {
      return (dur ? (t / dur) * 100 : 0) + "%";
    };
    $("fora-ini").style.width = p(ini);
    $("fora-fim").style.width = (dur ? ((dur - fim) / dur) * 100 : 0) + "%";
    $("janela").style.left = p(ini);
    $("janela").style.width = (dur ? ((fim - ini) / dur) * 100 : 0) + "%";
    $("alca-ini").style.left = "calc(" + p(ini) + " + 7px)";
    $("alca-fim").style.left = "calc(" + p(fim) + " - 7px)";
    $("cursor").style.left = p(video.currentTime || 0);
    $("tempos").innerHTML = t("{start} to {end} · {length}", {
      start: "<b>" + hms(ini) + "</b>",
      end: "<b>" + hms(fim) + "</b>",
      length: hms(fim - ini),
    });
  }

  /* ---------- Miniaturas na faixa ---------- */
  function miniaturas() {
    var c = $("miniaturas"),
      r = faixa.getBoundingClientRect(),
      k = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * k);
    c.height = Math.round(r.height * k);
    var g = c.getContext("2d"),
      v = document.createElement("video");
    var w = video.videoWidth && video.videoHeight ? (c.height * video.videoWidth) / video.videoHeight : c.height;
    var n = Math.max(1, Math.ceil(c.width / w)),
      i = 0;
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.src = url;
    function proximo() {
      if (i >= n) {
        v.removeAttribute("src");
        v.load();
        return;
      }
      v.currentTime = Math.min(dur - 0.05, ((i + 0.5) * dur) / n);
    }
    v.addEventListener("seeked", function () {
      try {
        g.drawImage(v, i * w, 0, w, c.height);
      } catch (_) {}
      i++;
      proximo();
    });
    v.addEventListener("loadeddata", proximo, { once: true });
  }

  /* ---------- Dragging the handles ---------- */
  /* Preview while dragging: shows the frame at that point (fastSeek in Safari, one jump at a time so
     requests do not pile up) and, on release, plays from there: from the start, or the last seconds up to the end. */
  var alvo = null,
    buscando = false;
  function pular(t) {
    alvo = t;
    if (buscando) return;
    buscando = true;
    if (video.fastSeek) video.fastSeek(t);
    else video.currentTime = t;
  }
  video.addEventListener("seeked", function () {
    buscando = false;
    if (alvo != null && Math.abs(video.currentTime - alvo) > 0.15) pular(alvo);
    else alvo = null;
  });
  function tocarDe(t) {
    alvo = null;
    buscando = false;
    video.currentTime = Math.max(ini, Math.min(fim - 0.05, t));
    var p = video.play();
    if (p && p.catch) p.catch(function () {});
  }
  function arrastar(alca, qual) {
    alca.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      e.stopPropagation();
      alca.setPointerCapture(e.pointerId);
      video.pause();
      var mover = function (ev) {
        var r = faixa.getBoundingClientRect(),
          t = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * dur;
        if (qual === "ini") {
          ini = Math.min(t, fim - MIN);
          pular(ini);
        } else {
          fim = Math.max(t, ini + MIN);
          pular(fim);
        }
        desenhar();
      };
      var soltar = function () {
        alca.removeEventListener("pointermove", mover);
        alca.removeEventListener("pointerup", soltar);
        alca.removeEventListener("pointercancel", soltar);
        tocarDe(qual === "ini" ? ini : fim - 3);
      };
      alca.addEventListener("pointermove", mover);
      alca.addEventListener("pointerup", soltar);
      alca.addEventListener("pointercancel", soltar);
    });
  }
  arrastar($("alca-ini"), "ini");
  arrastar($("alca-fim"), "fim");
  // tap in the middle of the strip: goes to that point of the segment
  faixa.addEventListener("pointerdown", function (e) {
    if (e.target.classList.contains("alca")) return;
    var r = faixa.getBoundingClientRect(),
      t = ((e.clientX - r.left) / r.width) * dur;
    tocarDe(t);
    desenhar();
  });

  /* ---------- Play only the segment ---------- */
  $("tocar").onclick = function () {
    if (video.paused) {
      if (video.currentTime < ini || video.currentTime >= fim - 0.05) video.currentTime = ini;
      video.play();
    } else video.pause();
  };
  video.addEventListener("play", function () {
    $("tocar").textContent = "❚❚";
    $("tocar").setAttribute("aria-label", t("Pause"));
  });
  video.addEventListener("pause", function () {
    $("tocar").textContent = "▶";
    $("tocar").setAttribute("aria-label", t("Play"));
  });
  video.addEventListener("timeupdate", function () {
    if (!video.paused && video.currentTime >= fim) {
      video.pause();
      video.currentTime = fim;
    }
    desenhar();
  });

  $("som").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    som = b.dataset.som;
    video.muted = som === "sem";
    [].forEach.call($("som").children, function (x) {
      x.setAttribute("aria-pressed", String(x === b));
    });
    $("linha-qualidade").style.display = som === "so" ? "none" : "";
  });
  $("qualidade").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    altura = +b.dataset.h;
    [].forEach.call($("qualidade").children, function (x) {
      x.setAttribute("aria-pressed", String(x === b));
    });
  });

  /* ---------- Exportar ---------- */
  var painel = inkPainel,
    fecharPainel = inkFecharPainel;

  $("exportar").onclick = function () {
    exportar(null);
  };
  // retomar: id of an unfinished chip export kept on the disk (VIDEO-JOURNAL), or null for a new export
  function exportar(retomar, motorR) {
    if (!item) return;
    video.pause();
    var t0 = Date.now(),
      arquivo =
        item.blob instanceof File ? item.blob : new File([item.blob], item.nome, { type: item.tipo || item.blob.type });
    var qual = altura + "p",
      audio = som === "so";
    painel(
      t("Exporting"),
      audio
        ? t("Preparing (sound only)…")
        : altura
          ? t("Preparing ({quality})…", { quality: qual })
          : t("Preparing (original quality)…"),
      0,
      [{ texto: t("Cancel"), acao: cancelar }],
    );
    var porChip = retomar ? motorR !== "ff" : !audio && altura > 0 && motor !== "ffmpeg",
      chipNota = "",
      trocar = false;
    function prog(parte, rotulo) {
      var s = Math.round((Date.now() - t0) / 1000);
      var pct = Math.round(parte * 100).toLocaleString(InkIdioma.atual),
        seg = s.toLocaleString(InkIdioma.atual);
      if (rotulo) qual = altura + "p (" + rotulo + ")";
      painel(
        t("Exporting"),
        audio
          ? t("Extracting the sound · {percent}% · {seconds} s", { percent: pct, seconds: seg })
          : altura
            ? t("Converting to {quality} · {percent}% · {seconds} s", { quality: qual, percent: pct, seconds: seg })
            : t("Trimming · {percent}% · {seconds} s", { percent: pct, seconds: seg }),
        parte,
        [{ texto: t("Cancel"), acao: cancelar }],
      );
    }
    // VIDEO-CHIP: the video chip (WebCodecs) first for a conversion; ffmpeg (CPU) when the chip cannot, or with ?motor=ffmpeg
    telaAcesa(true);
    var jid = (jobAtual = retomar || Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
    // VIDEO-COPY: an export of a file that is not kept in the Hub gets a copy on the private disk (when there is room),
    // so Continue needs no new pick, also for a short clip (owner 17/12: choosing again costs more than one copy)
    var copiar = !retomar && (item.sessao || !item.id);
    var job = porChip
      ? viaChip(
          {
            arquivo: arquivo,
            ini: ini,
            fim: fim,
            som: som !== "sem",
            altura: altura,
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
        if (!audio && altura > 0 && window.InkTrabalhos)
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
          ultimoInfo = d.info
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
                  pendentes();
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
          { arquivo: arquivo, ini: ini, fim: fim, som: som !== "sem", soSom: audio, altura: audio ? 0 : altura },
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
      ffAtivo = jobAtual = fid;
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
            ? InkTrabalhos.copia(fid, item.nome, arquivo.type).then(function (f) {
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
              nome: item.nome,
              tamanho: arquivo.size,
              tipo: arquivo.type,
              copia: !!(est && est.copia),
              pedido: { ini: ini, fim: fim, som: som !== "sem", altura: altura },
              fps: fps,
              quadros: Math.round(30 * fps),
              total: Math.max(1, Math.round((fim - ini) * fps)),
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
  var jobAtual = null,
    ffAtivo = null;
  function cancelar() {
    var jid = jobAtual,
      tinha = !!chipW || !!ffAtivo;
    jobAtual = ffAtivo = null;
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
  function parar() {
    telaAcesa(false);
    if (chipW) {
      chipW.terminate();
      chipW = null;
      if (chipErro) chipErro(Object.assign(new Error("cancelled"), { cancelado: true }));
    }
    inkFfmpeg.cancelar();
    fecharPainel();
  }
  // VIDEO-CHIP: one export in chip-worker.js (WebCodecs); rejects with codigo "semchip" when this browser cannot
  var chipW = null,
    chipErro = null,
    ultimoInfo = "",
    motor = new URLSearchParams(location.search).get("motor");
  function viaChip(pedido, prog) {
    return new Promise(function (ok, erro) {
      var w = (chipW = new Worker("chip-worker.js?v=6"));
      chipErro = erro;
      var fim = function () {
        document.removeEventListener("visibilitychange", vis);
        w.terminate();
        if (chipW === w) chipW = null;
        chipErro = null;
      };
      var pausas = 0,
        ultimaParte = -1;
      var seguir = function () {
        if (chipW !== w) return;
        telaAcesa(true);
        prog(ultimaParte < 0 ? 0 : ultimaParte);
        w.postMessage({ tipo: "seguir" });
      };
      var vis = function () {
        w.postMessage({ tipo: "visivel", v: document.visibilityState === "visible" });
        if (document.visibilityState === "visible" && w.pausado && w.auto) {
          w.pausado = false;
          setTimeout(seguir, 800);
        }
      };
      document.addEventListener("visibilitychange", vis);
      w.onmessage = function (e) {
        var d = e.data;
        if (d.tipo === "progresso") {
          prog(d.parte);
          return;
        }
        if (d.tipo === "copia") {
          prog(d.parte, true);
          return;
        }
        if (d.tipo === "pausa") {
          // VIDEO-RESUME: the chip stopped (screen locked...); the part already done is kept
          pausas = d.parte > ultimaParte ? 1 : pausas + 1;
          ultimaParte = d.parte;
          // CHIP-GIVEUP (owner 17/12, iPad: "Decoder failure" at 2% again and again, Continue did nothing): the 4th stop at the
          // same point with the page in front is not a screen lock but this video on this chip: go on with ffmpeg (CPU) instead
          if (pausas > 3 && document.visibilityState === "visible") {
            fim();
            erro(Object.assign(new Error(d.motivo), { codigo: "chipparou" }));
            return;
          }
          var pct = Math.round(d.parte * 100).toLocaleString(InkIdioma.atual);
          w.pausado = true;
          w.auto = pausas <= 3; // up to 3 automatic tries at the same point, then the button
          painel(
            t("Exporting"),
            t("Paused at {percent}%: the work done so far is kept. It goes on from there when this page is in front.", {
              percent: pct,
            }) +
              " (" +
              d.motivo +
              ")",
            d.parte,
            [
              {
                texto: t("Continue"),
                principal: true,
                acao: function () {
                  w.pausado = false;
                  seguir();
                },
              },
              { texto: t("Cancel"), acao: cancelar },
            ],
          );
          if (w.auto && document.visibilityState === "visible") {
            w.pausado = false;
            setTimeout(seguir, 800);
          }
          return;
        }
        fim();
        if (d.tipo === "pronto") ok(d);
        else erro(Object.assign(new Error(d.texto), { codigo: d.codigo }));
      };
      w.onerror = function (e) {
        fim();
        erro(Object.assign(new Error((e && e.message) || "chip worker stopped"), { codigo: "semchip" }));
      };
      w.postMessage(pedido);
      vis();
    });
  }
  // tests: make the chip fail as Safari does when the screen locks (the export must pause and go on, not start over)
  window.inkChipTeste = function () {
    if (chipW) chipW.postMessage({ tipo: "teste-falha" });
  };
  // screen kept on and (on computers) a question before the tab closes, while a job runs: assets/trabalhos.js
  var querTrava = false;
  function telaAcesa(sim) {
    sim = !!sim;
    if (sim === querTrava || !window.InkTrabalhos) return;
    querTrava = sim;
    InkTrabalhos.emAndamento(sim);
  }

  function guardar(blob, ext, opfs) {
    var base = item.nome.replace(/\.[^.]+$/, "");
    var arq = new File([blob], t("{name} (edited)", { name: base }) + ext, { type: blob.type });
    if (opfs) arq.inkOpfs = opfs; // already on the private disk: the Video list points to it (no second copy)
    bib.adicionar([arq], true).then(function (novos) {
      var novo = novos[0];
      try {
        localStorage.setItem("inkdoshub-video-atual", String(novo.id));
      } catch (_) {}
      painel(
        t("Done"),
        t("{name} ({size}) is in the Video list.", { name: arq.name, size: inkTamanho(arq.size) }) + ultimoInfo,
        null,
        [
          {
            texto: t("Save to device"),
            acao: function () {
              inkPartilhar(arq);
            },
          },
          {
            texto: t("View in Video"),
            principal: true,
            acao: function () {
              location.href = "../";
            },
          },
        ],
      );
    });
  }
  // sound only: goes to the Music list
  function guardarSom(blob, ext) {
    var arq = new File([blob], item.nome.replace(/\.[^.]+$/, "") + ext, { type: blob.type });
    InkBiblioteca("inkdoshub-musica")
      .adicionar([arq], true)
      .then(function (novos) {
        try {
          localStorage.setItem("inkdoshub-musica-atual", String(novos[0].id));
        } catch (_) {}
        painel(
          t("Done"),
          t("{name} ({size}) is in the Music list.", { name: arq.name, size: inkTamanho(arq.size) }),
          null,
          [
            {
              texto: t("Save to device"),
              acao: function () {
                inkPartilhar(arq);
              },
            },
            {
              texto: t("Open in Music"),
              principal: true,
              acao: function () {
                location.href = "../../musica/";
              },
            },
          ],
        );
      });
  }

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
            if (!vivos[jid] && !/\.json$/.test(x.value) && jid !== jobAtual)
              apagar.push(d.removeEntry(x.value).catch(function () {}));
            return prox();
          });
        }
        return prox();
      })
      .catch(function () {});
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
        ini = j.pedido.ini;
        fim = j.pedido.fim;
        altura = j.pedido.altura;
        som = j.pedido.som ? "com" : "sem";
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
  pendentes().then(function (tem) {
    if (!tem) inicio();
  });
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
    item = achado;
    $("nome").textContent = item.nome;
    document.title = t("{name} · Edit video", { name: item.nome });
    url = URL.createObjectURL(item.blob);
    video.src = url;
    video.addEventListener(
      "loadedmetadata",
      function () {
        dur = isFinite(video.duration) ? video.duration : item.duracao || 0;
        ini = 0;
        fim = dur;
        $("exportar").disabled = !dur;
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
  addEventListener("resize", function () {
    if (dur) {
      desenhar();
      miniaturas();
    }
  });
})();
