// Simple video editor, like the iPhone Photos one: pick the segment, remove or keep the sound and
// export at original (trim only, fast) or 1080p, 720p or 480p. The result becomes a new video
// in the Video list. "Sound only" stores just the audio (.m4a) in the Music list (for example, the sound of
// a screen recording). The video arrives via ?id= (the player's "Edit").
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var t = InkIdioma.t;
  var video = $("video"), faixa = $("faixa"), bib = InkBiblioteca("inkdoshub-video");
  var item = null, dur = 0, ini = 0, fim = 0, som = "com", altura = 0, url = null;
  var MIN = 0.5; // minimum segment, in seconds

  function hms(s) {
    s = Math.max(0, s);
    var m = Math.floor(s / 60), r = s - m * 60;
    return m + ":" + r.toLocaleString(InkIdioma.atual, { minimumIntegerDigits: 2, minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
  function desenhar() {
    var p = function (t) { return (dur ? t / dur * 100 : 0) + "%"; };
    $("fora-ini").style.width = p(ini);
    $("fora-fim").style.width = (dur ? (dur - fim) / dur * 100 : 0) + "%";
    $("janela").style.left = p(ini);
    $("janela").style.width = (dur ? (fim - ini) / dur * 100 : 0) + "%";
    $("alca-ini").style.left = "calc(" + p(ini) + " + 7px)";
    $("alca-fim").style.left = "calc(" + p(fim) + " - 7px)";
    $("cursor").style.left = p(video.currentTime || 0);
    $("tempos").innerHTML = t("{start} to {end} · {length}", { start: "<b>" + hms(ini) + "</b>", end: "<b>" + hms(fim) + "</b>", length: hms(fim - ini) });
  }

  /* ---------- Miniaturas na faixa ---------- */
  function miniaturas() {
    var c = $("miniaturas"), r = faixa.getBoundingClientRect(), k = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * k); c.height = Math.round(r.height * k);
    var g = c.getContext("2d"), v = document.createElement("video");
    var w = video.videoWidth && video.videoHeight ? c.height * video.videoWidth / video.videoHeight : c.height;
    var n = Math.max(1, Math.ceil(c.width / w)), i = 0;
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    function proximo() {
      if (i >= n) { v.removeAttribute("src"); v.load(); return; }
      v.currentTime = Math.min(dur - 0.05, (i + 0.5) * dur / n);
    }
    v.addEventListener("seeked", function () {
      try { g.drawImage(v, i * w, 0, w, c.height); } catch (_) {}
      i++; proximo();
    });
    v.addEventListener("loadeddata", proximo, { once: true });
  }

  /* ---------- Dragging the handles ---------- */
  /* Preview while dragging: shows the frame at that point (fastSeek in Safari, one jump at a time so
     requests do not pile up) and, on release, plays from there: from the start, or the last seconds up to the end. */
  var alvo = null, buscando = false;
  function pular(t) {
    alvo = t;
    if (buscando) return;
    buscando = true;
    if (video.fastSeek) video.fastSeek(t); else video.currentTime = t;
  }
  video.addEventListener("seeked", function () {
    buscando = false;
    if (alvo != null && Math.abs(video.currentTime - alvo) > 0.15) pular(alvo); else alvo = null;
  });
  function tocarDe(t) {
    alvo = null; buscando = false;
    video.currentTime = Math.max(ini, Math.min(fim - 0.05, t));
    var p = video.play(); if (p && p.catch) p.catch(function () {});
  }
  function arrastar(alca, qual) {
    alca.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      e.stopPropagation();
      alca.setPointerCapture(e.pointerId);
      video.pause();
      var mover = function (ev) {
        var r = faixa.getBoundingClientRect(), t = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * dur;
        if (qual === "ini") { ini = Math.min(t, fim - MIN); pular(ini); }
        else { fim = Math.max(t, ini + MIN); pular(fim); }
        desenhar();
      };
      var soltar = function () {
        alca.removeEventListener("pointermove", mover); alca.removeEventListener("pointerup", soltar); alca.removeEventListener("pointercancel", soltar);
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
    var r = faixa.getBoundingClientRect(), t = (e.clientX - r.left) / r.width * dur;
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
  video.addEventListener("play", function () { $("tocar").textContent = "❚❚"; $("tocar").setAttribute("aria-label", t("Pause")); });
  video.addEventListener("pause", function () { $("tocar").textContent = "▶"; $("tocar").setAttribute("aria-label", t("Play")); });
  video.addEventListener("timeupdate", function () {
    if (!video.paused && video.currentTime >= fim) { video.pause(); video.currentTime = fim; }
    desenhar();
  });

  $("som").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    som = b.dataset.som;
    video.muted = som === "sem";
    [].forEach.call($("som").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    $("linha-qualidade").style.display = som === "so" ? "none" : "";
  });
  $("qualidade").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    altura = +b.dataset.h;
    [].forEach.call($("qualidade").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
  });

  /* ---------- Exportar ---------- */
  var painel = inkPainel, fecharPainel = inkFecharPainel;

  $("exportar").onclick = function () {
    if (!item) return;
    video.pause();
    var t0 = Date.now(), arquivo = item.blob instanceof File ? item.blob : new File([item.blob], item.nome, { type: item.tipo || item.blob.type });
    var qual = altura + "p", audio = som === "so";
    painel(t("Exporting"), audio ? t("Preparing (sound only)…") : altura ? t("Preparing ({quality})…", { quality: qual }) : t("Preparing (original quality)…"), 0, [{ texto: t("Cancel"), acao: cancelar }]);
    var porChip = !audio && altura > 0 && motor !== "ffmpeg", chipNota = "";
    function prog(parte, rotulo) {
      var s = Math.round((Date.now() - t0) / 1000);
      var pct = Math.round(parte * 100).toLocaleString(InkIdioma.atual), seg = s.toLocaleString(InkIdioma.atual);
      if (rotulo) qual = altura + "p (" + rotulo + ")";
      painel(t("Exporting"), audio ? t("Extracting the sound · {percent}% · {seconds} s", { percent: pct, seconds: seg }) : altura ? t("Converting to {quality} · {percent}% · {seconds} s", { quality: qual, percent: pct, seconds: seg }) : t("Trimming · {percent}% · {seconds} s", { percent: pct, seconds: seg }), parte, [{ texto: t("Cancel"), acao: cancelar }]);
    }
    // VIDEO-CHIP: the video chip (WebCodecs) first for a conversion; ffmpeg (CPU) when the chip cannot, or with ?motor=ffmpeg
    telaAcesa(true);
    var job = porChip ? viaChip({ arquivo: arquivo, ini: ini, fim: fim, som: som !== "sem", altura: altura }, function (p) { prog(p, "video chip"); })
      .catch(function (e) { if (e.cancelado) throw e; chipNota = " · chip: " + e.message; return null; }) : Promise.resolve(null);
    job.then(function (d) {
      if (d) return d;
      return inkFfmpeg.rodar({ arquivo: arquivo, ini: ini, fim: fim, som: som !== "sem", soSom: audio, altura: audio ? 0 : altura }, function (p) { prog(p, porChip ? "ffmpeg" : ""); })
        .then(function (r) { r.info = { motor: "ffmpeg", s: Math.round((Date.now() - t0) / 100) / 10 }; return r; });
    }).then(function (d) { ultimoInfo = d.info ? " · " + (d.info.motor === "chip" ? "video chip" : "ffmpeg") + ", " + d.info.s + " s" + (d.info.fps ? ", " + d.info.fps + " fps" : "") + (d.info.pausas ? ", " + d.info.pausas + "× resumed" : "") + chipNota : ""; telaAcesa(false); (audio ? guardarSom : guardar)(d.blob, d.ext); }, function (e) {
      telaAcesa(false);
      if (e.cancelado) return;
      painel(t("Could not export"), e.codigo === "vazio" ? t("ffmpeg did not produce the video.") : e.codigo === "semaudio" ? t("This video has no sound, or its sound could not be read.") : e.message || t("ffmpeg error"), null, [{ texto: t("OK"), acao: fecharPainel }]);
    });
  };
  function cancelar() { telaAcesa(false); if (chipW) { chipW.terminate(); chipW = null; if (chipErro) chipErro(Object.assign(new Error("cancelled"), { cancelado: true })); } inkFfmpeg.cancelar(); fecharPainel(); }
  // VIDEO-CHIP: one export in chip-worker.js (WebCodecs); rejects with codigo "semchip" when this browser cannot
  var chipW = null, chipErro = null, ultimoInfo = "", motor = new URLSearchParams(location.search).get("motor");
  function viaChip(pedido, prog) {
    return new Promise(function (ok, erro) {
      var w = chipW = new Worker("chip-worker.js?v=2"); chipErro = erro;
      var fim = function () { document.removeEventListener("visibilitychange", vis); w.terminate(); if (chipW === w) chipW = null; chipErro = null; };
      var pausas = 0, ultimaParte = -1;
      var seguir = function () { if (chipW !== w) return; telaAcesa(true); prog(ultimaParte < 0 ? 0 : ultimaParte); w.postMessage({ tipo: "seguir" }); };
      var vis = function () {
        w.postMessage({ tipo: "visivel", v: document.visibilityState === "visible" });
        if (document.visibilityState === "visible" && w.pausado && w.auto) { w.pausado = false; setTimeout(seguir, 800); }
      };
      document.addEventListener("visibilitychange", vis);
      w.onmessage = function (e) {
        var d = e.data;
        if (d.tipo === "progresso") { prog(d.parte); return; }
        if (d.tipo === "pausa") { // VIDEO-RESUME: the chip stopped (screen locked...); the part already done is kept
          pausas = d.parte > ultimaParte ? 1 : pausas + 1; ultimaParte = d.parte;
          var pct = Math.round(d.parte * 100).toLocaleString(InkIdioma.atual);
          w.pausado = true; w.auto = pausas <= 3; // up to 3 automatic tries at the same point, then the button
          painel(t("Exporting"), t("Paused at {percent}%: the work done so far is kept. It goes on from there when this page is in front.", { percent: pct }) + " (" + d.motivo + ")", d.parte,
            [{ texto: t("Continue"), principal: true, acao: function () { w.pausado = false; seguir(); } }, { texto: t("Cancel"), acao: cancelar }]);
          if (w.auto && document.visibilityState === "visible") { w.pausado = false; setTimeout(seguir, 800); }
          return;
        }
        fim();
        if (d.tipo === "pronto") ok(d); else erro(Object.assign(new Error(d.texto), { codigo: d.codigo }));
      };
      w.onerror = function (e) { fim(); erro(Object.assign(new Error((e && e.message) || "chip worker stopped"), { codigo: "semchip" })); };
      w.postMessage(pedido);
      vis();
    });
  }
  // tests: make the chip fail as Safari does when the screen locks (the export must pause and go on, not start over)
  window.inkChipTeste = function () { if (chipW) chipW.postMessage({ tipo: "teste-falha" }); };
  // VIDEO-RESUME: keep the screen on while exporting (the auto-lock after 2 min stopped the chip), as the Recorder does
  var trava = null, querTrava = false;
  function telaAcesa(sim) {
    querTrava = sim;
    if (!sim) { if (trava) trava.release().catch(function () {}); trava = null; return; }
    if (trava || !navigator.wakeLock || document.visibilityState !== "visible") return;
    navigator.wakeLock.request("screen").then(function (l) { if (!querTrava) { l.release().catch(function () {}); return; } trava = l; l.onrelease = function () { if (trava === l) trava = null; }; }).catch(function () {});
  }
  document.addEventListener("visibilitychange", function () { if (querTrava && document.visibilityState === "visible") telaAcesa(true); });

  function guardar(blob, ext) {
    var base = item.nome.replace(/\.[^.]+$/, "");
    var arq = new File([blob], t("{name} (edited)", { name: base }) + ext, { type: blob.type });
    bib.adicionar([arq], true).then(function (novos) {
      var novo = novos[0];
      try { localStorage.setItem("inkdoshub-video-atual", String(novo.id)); } catch (_) {}
      painel(t("Done"), t("{name} ({size}) is in the Video list.", { name: arq.name, size: inkTamanho(arq.size) }) + ultimoInfo, null, [
        { texto: t("Save to device"), acao: function () { inkPartilhar(arq); } },
        { texto: t("View in Video"), principal: true, acao: function () { location.href = "../"; } },
      ]);
    });
  }
  // sound only: goes to the Music list
  function guardarSom(blob, ext) {
    var arq = new File([blob], item.nome.replace(/\.[^.]+$/, "") + ext, { type: blob.type });
    InkBiblioteca("inkdoshub-musica").adicionar([arq], true).then(function (novos) {
      try { localStorage.setItem("inkdoshub-musica-atual", String(novos[0].id)); } catch (_) {}
      painel(t("Done"), t("{name} ({size}) is in the Music list.", { name: arq.name, size: inkTamanho(arq.size) }), null, [
        { texto: t("Save to device"), acao: function () { inkPartilhar(arq); } },
        { texto: t("Open in Music"), principal: true, acao: function () { location.href = "../../musica/"; } },
      ]);
    });
  }

  /* ---------- Open the video ---------- */
  $("nome").textContent = t("Edit");
  var q = new URLSearchParams(location.search), id = +q.get("id");
  // a big video is not copied into the Hub, so it cannot travel by ?id=: the person picks it here (read in place)
  function escolher() {
    var inp = document.createElement("input");
    inp.type = "file"; inp.accept = "video/*,.mp4,.mov,.m4v,.webm,.mkv";
    inp.onchange = function () {
      var f = inp.files[0];
      if (!f) return;
      fecharPainel();
      carregar({ nome: f.name, tipo: f.type, tamanho: f.size, blob: f, sessao: true });
    };
    inp.click();
  }
  bib.listar().then(function (lst) {
    var achado = q.has("id") && lst.filter(function (v) { return v.id === id; })[0];
    if (achado) { carregar(achado); return; }
    painel(t("Choose the video"), q.get("escolher") === "novo" ? t("Choose the video to edit (from Files is faster than Photos).") : q.has("escolher") ? t("Big videos are not copied into the Hub. Choose it again (from Files is faster than Photos).") : t("Open a video in Video and tap Edit."), null, [
      { texto: t("Go to Video"), acao: function () { location.href = "../"; } },
      { texto: t("Choose video"), principal: true, acao: escolher },
    ]);
  });
  function carregar(achado) {
    item = achado;
    $("nome").textContent = item.nome;
    document.title = t("{name} · Edit video", { name: item.nome });
    url = URL.createObjectURL(item.blob);
    video.src = url;
    video.addEventListener("loadedmetadata", function () {
      dur = isFinite(video.duration) ? video.duration : (item.duracao || 0);
      ini = 0; fim = dur;
      $("exportar").disabled = !dur;
      desenhar();
      miniaturas();
    }, { once: true });
    video.addEventListener("error", function () {
      painel(t("Could not open the video"), t("The browser cannot play this format."), null, [{ texto: t("Back"), acao: function () { location.href = "../"; } }]);
    });
  }
  addEventListener("resize", function () { if (dur) { desenhar(); miniaturas(); } });
})();
