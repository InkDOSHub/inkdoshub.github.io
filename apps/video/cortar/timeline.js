// Video editor, the timeline: the small pictures, the two handles that pick the segment, play and pause.
const CutTimeline = (function () {
  "use strict";

  // What the files of this page share and change.
  const state = {
    item: null,
    dur: 0,
    ini: 0,
    fim: 0,
    som: "com",
    altura: 0,
    url: null,
    jobAtual: null,
    chipW: null,
    ultimoInfo: "",
  };

  var $ = function (id) {
    return document.getElementById(id);
  };
  var t = InkIdioma.t;
  var video = $("video"),
    faixa = $("faixa"),
    bib = InkBiblioteca("inkdoshub-video");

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
      return (state.dur ? (t / state.dur) * 100 : 0) + "%";
    };
    $("fora-ini").style.width = p(state.ini);
    $("fora-fim").style.width = (state.dur ? ((state.dur - state.fim) / state.dur) * 100 : 0) + "%";
    $("janela").style.left = p(state.ini);
    $("janela").style.width = (state.dur ? ((state.fim - state.ini) / state.dur) * 100 : 0) + "%";
    $("alca-ini").style.left = "calc(" + p(state.ini) + " + 7px)";
    $("alca-fim").style.left = "calc(" + p(state.fim) + " - 7px)";
    $("cursor").style.left = p(video.currentTime || 0);
    $("tempos").innerHTML = t("{start} to {end} · {length}", {
      start: "<b>" + hms(state.ini) + "</b>",
      end: "<b>" + hms(state.fim) + "</b>",
      length: hms(state.fim - state.ini),
    });
  }

  /* ---------- Open a video in a player ---------- */
  // WebKit for Linux now and then reads the wrong bytes of a good file and calls it invalid (MediaError 4); the next try
  // reads it well. So a file is refused only after OPEN_TRIES tries. onRefused: what to do then, if anything.
  const OPEN_TRIES = 5;
  function openIn(player, address, onRefused) {
    let tries = 1;
    function failed() {
      if (tries === OPEN_TRIES) {
        if (onRefused) onRefused();
        return;
      }
      setTimeout(function () {
        if (player.onerror === failed) player.src = address; // unless the player got another video meanwhile
      }, 200 * tries++);
    }
    player.onerror = failed;
    player.src = address;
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
    openIn(v, state.url);
    function proximo() {
      if (i >= n) {
        v.onerror = null;
        v.removeAttribute("src");
        v.load();
        return;
      }
      v.currentTime = Math.min(state.dur - 0.05, ((i + 0.5) * state.dur) / n);
    }
    v.addEventListener("seeked", function () {
      try {
        g.drawImage(v, i * w, 0, w, c.height);
      } catch (_) {}
      i++;
      proximo();
    });
    v.addEventListener("loadeddata", proximo); // again after a new try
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
    video.currentTime = Math.max(state.ini, Math.min(state.fim - 0.05, t));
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
          t = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * state.dur;
        if (qual === "ini") {
          state.ini = Math.min(t, state.fim - MIN);
          pular(state.ini);
        } else {
          state.fim = Math.max(t, state.ini + MIN);
          pular(state.fim);
        }
        desenhar();
      };
      var soltar = function () {
        alca.removeEventListener("pointermove", mover);
        alca.removeEventListener("pointerup", soltar);
        alca.removeEventListener("pointercancel", soltar);
        tocarDe(qual === "ini" ? state.ini : state.fim - 3);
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
      t = ((e.clientX - r.left) / r.width) * state.dur;
    tocarDe(t);
    desenhar();
  });

  /* ---------- Play only the segment ---------- */
  $("tocar").onclick = function () {
    if (video.paused) {
      if (video.currentTime < state.ini || video.currentTime >= state.fim - 0.05) video.currentTime = state.ini;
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
    if (!video.paused && video.currentTime >= state.fim) {
      video.pause();
      video.currentTime = state.fim;
    }
    desenhar();
  });

  return { $, t, video, bib, desenhar, miniaturas, openIn, state };
})();
