// Offline transcription (AI): whisper.cpp compiled to WebAssembly (apps/gravador/whisper/, built by
// .github/workflows/whisper.yml). The model (quantized tiny or base) is downloaded once from Hugging
// Face and kept in the browser cache. Audio is read with ffmpeg (som-worker.js) one 10-minute piece at a time, as 16 kHz mono,
// so memory stays low on the iPad (MEM-AUDIO). Needs cross-origin isolation (threads).
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var t = InkIdioma.t;
  var BASE = new URL("whisper/", document.currentScript.src).href, V = "?v=2";
  var MODELOS = {
    tiny: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny-q5_1.bin",
    base: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin",
    small: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin"
  };
  var PARTE = 16000 * 600; // 10 minutes
  var INTEIRO = 200e6; // bytes: above this, never read the whole file into memory (it fails on the iPhone)
  var motor = null, instancia = 0, modeloAtual = "", ocupado = false;
  var segmentos = [], deslocamento = 0, fimParte = null, durParte = 1, nomeBase = "transcription";

  function estado(txt, aviso) { $("tr-estado").textContent = txt || ""; $("tr-estado").classList.toggle("aviso", !!aviso); }
  function barra(p) { $("tr-nivel").style.width = Math.round(Math.max(0, Math.min(1, p)) * 100) + "%"; }
  // model, language and output are remembered on this device (the language is the default for the next ones)
  try { var g = JSON.parse(localStorage.getItem("inkdoshub-transcricao") || "{}"); if (g.m) $("tr-modelo").value = g.m; if (g.l) $("tr-idioma").value = g.l; if (g.s) $("tr-saida").value = g.s; } catch (_) {}
  function guardar() { try { localStorage.setItem("inkdoshub-transcricao", JSON.stringify({ m: $("tr-modelo").value, l: $("tr-idioma").value, s: $("tr-saida").value })); } catch (_) {} }
  $("tr-modelo").onchange = guardar; $("tr-idioma").onchange = guardar; $("tr-saida").onchange = guardar;

  // whisper prints each segment as "[00:00:01.000 --> 00:00:04.000]  text"; the end of a run as "total time"
  var RX = /^\[(\d+):(\d\d):(\d\d)\.(\d{3}) --> (\d+):(\d\d):(\d\d)\.(\d{3})\]\s*(.*)$/;
  function seg(h, m, s, ms) { return (+h) * 3600 + (+m) * 60 + (+s) + (+ms) / 1000; }
  function saida(linha) {
    linha = String(linha);
    var r = RX.exec(linha);
    if (r) {
      var a = seg(r[1], r[2], r[3], r[4]), b = seg(r[5], r[6], r[7], r[8]), txt = r[9].trim();
      if (txt) {
        segmentos.push({ a: a + deslocamento, b: b + deslocamento, txt: txt });
        mostrar();
      }
      if (progresso) progresso(b / durParte);
    } else if (/total time/.test(linha) && fimParte) {
      var f = fimParte; fimParte = null; f();
    }
  }
  var progresso = null;

  function carregarMotor() {
    if (motor) return motor;
    motor = new Promise(function (ok, erro) {
      window.Module = {
        print: saida, printErr: saida,
        locateFile: function (p) { return BASE + p + V; },
        mainScriptUrlOrBlob: BASE + "libmain.js" + V,
        onRuntimeInitialized: function () { ok(window.Module); }
      };
      var s = document.createElement("script");
      s.src = BASE + "libmain.js" + V;
      s.onerror = function () { motor = null; erro(new Error(t("The transcription engine is not installed yet."))); };
      document.head.appendChild(s);
    });
    return motor;
  }

  // model: from the browser cache, or downloaded once with progress
  function baixarModelo(nome) {
    var url = MODELOS[nome], cache = null;
    var abrir = window.caches ? caches.open("inkdoshub-whisper").catch(function () { return null; }) : Promise.resolve(null);
    return abrir.then(function (c) {
      cache = c;
      return c ? c.match(url) : null;
    }).then(function (r) {
      if (r) return r.arrayBuffer();
      estado(t("Downloading the model (only the first time)…"));
      // same address first (Cloudflare copy relays it); straight from Hugging Face otherwise
      var local = new URL("modelos/" + url.split("/").pop(), BASE.replace(/whisper\/$/, "")).href;
      return fetch(local).then(function (r) { return r.ok ? r : fetch(url, { mode: "cors" }); }, function () { return fetch(url, { mode: "cors" }); }).then(function (resp) {
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        var total = +resp.headers.get("content-length") || 0, lidos = 0, partes = [], leitor = resp.body.getReader();
        return (function ler() {
          return leitor.read().then(function (p) {
            if (p.done) {
              var blob = new Blob(partes);
              if (cache) cache.put(url, new Response(blob)).catch(function () {});
              return blob.arrayBuffer();
            }
            partes.push(p.value); lidos += p.value.length;
            if (total) { barra(lidos / total); estado(t("Downloading the model (only the first time)… {percent}%", { percent: Math.round(lidos / total * 100) })); }
            return ler();
          });
        })();
      });
    });
  }

  function prepararModelo(M, nome) {
    if (instancia && modeloAtual === nome) return Promise.resolve();
    return baixarModelo(nome).then(function (buf) {
      if (instancia) { M.free(instancia); instancia = 0; }
      try { M.FS_unlink("/whisper.bin"); } catch (_) {}
      M.FS_createDataFile("/", "whisper.bin", new Uint8Array(buf), true, true);
      instancia = M.init("/whisper.bin");
      try { M.FS_unlink("/whisper.bin"); } catch (_) {}
      if (!instancia) throw new Error(t("Could not load the model."));
      modeloAtual = nome;
    });
  }

  // any audio or video the browser can play, as 16 kHz mono
  // Safari cannot decode the sound of a video (.mov/.mp4) directly: copy only its sound to .m4a first
  function decodificar(arquivo) {
    var video = /^video\//.test(arquivo.type) || /\.(mov|mp4|m4v)$/i.test(arquivo.name);
    if (video && window.inkExtrairM4a) {
      return inkExtrairM4a(arquivo, function (p) { barra(p); }).then(decodificarSom, function () { return decodificarSom(arquivo); });
    }
    return decodificarSom(arquivo);
  }
  function decodificarSom(arquivo) {
    return arquivo.arrayBuffer().then(function (buf) {
      var C = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      var ctx = new C(1, 16000, 16000);
      return new Promise(function (ok, erro) {
        var falhou = function () { erro(new Error(t("This file has no sound, or its sound could not be read."))); };
        var p = ctx.decodeAudioData(buf, ok, falhou);
        if (p && p.then) p.then(ok, falhou);
      });
    }).then(function (ab) {
      if (ab.numberOfChannels === 1) return ab.getChannelData(0);
      var mono = new Float32Array(ab.length), n = ab.numberOfChannels;
      for (var c = 0; c < n; c++) { var d = ab.getChannelData(c); for (var i = 0; i < d.length; i++) mono[i] += d[i] / n; }
      return mono;
    });
  }

  function rodarParte(M, audio, ini) {
    return new Promise(function (ok, erro) {
      deslocamento = ini / 16000;
      durParte = audio.length / 16000;
      fimParte = ok;
      var threads = Math.min(2, navigator.hardwareConcurrency || 1); // VIDEO-2CORES (owner 2026-12-14): 2 cores per heavy job
      // last argument: whisper translates the speech to English (it only translates to English)
      var r = M.full_default(instancia, audio, $("tr-idioma").value, threads, $("tr-saida").value === "en");
      if (r !== 0) { fimParte = null; erro(new Error(t("Transcription failed ({code}).", { code: r }))); }
    });
  }

  function mostrar() {
    var caixa = $("tr-texto");
    caixa.hidden = false;
    caixa.value = segmentos.map(function (s) { return s.txt; }).join("\n");
    caixa.scrollTop = caixa.scrollHeight;
    $("tr-acoes").hidden = !segmentos.length;
  }

  // length of the file in seconds for the progress bar (0 = unknown: recordings from MediaRecorder often have none)
  function duracaoDe(arquivo) {
    return new Promise(function (ok) {
      var a = document.createElement("audio"), u = URL.createObjectURL(arquivo), feito = false;
      var fim = function (d) { if (feito) return; feito = true; a.removeAttribute("src"); a.load(); URL.revokeObjectURL(u); ok(isFinite(d) && d > 0 ? d : 0); };
      a.preload = "metadata"; a.onloadedmetadata = function () { fim(a.duration); }; a.onerror = function () { fim(0); };
      setTimeout(function () { fim(0); }, 5000);
      a.src = u;
    });
  }
  // MEM-AUDIO: reads and transcribes one 10-minute piece at a time, so memory stays at about one piece (~38 MB of
  // 16 kHz sound) instead of the whole file. Rejects before the first piece is transcribed if ffmpeg cannot read the
  // file (the caller then decodes it whole, as before).
  function porPartes(M, arquivo, t0) {
    // the worker is opened once; if it dies before answering (seen on the iPhone right after another ffmpeg closed,
    // HUB-CHECK), it is opened again, up to 3 times, 2 s apart
    var w = null, seg = PARTE / 16000;
    function ler(ini, vez) {
      vez = vez || 1;
      if (!w) w = new Worker("som-worker.js?v=1", { type: "module" });
      return new Promise(function (ok, erro) {
        w.onmessage = function (e) { if (e.data.erro) erro(new Error(e.data.erro)); else ok(e.data.pcm); };
        w.onerror = function (e) { w.terminate(); w = null; erro(Object.assign(new Error(e.message || "som-worker"), { reabrir: true })); };
        w.postMessage({ arquivo: arquivo, ini: ini, dur: seg });
      }).catch(function (e) {
        if (!e.reabrir || vez >= 3) throw e;
        return new Promise(function (ok) { setTimeout(ok, 2000); }).then(function () { return ler(ini, vez + 1); });
      });
    }
    var comecou = false;
    return duracaoDe(arquivo).then(function (total) {
      var n = 0;
      function proxima(pcm) {
        if (!pcm.length) return Promise.resolve();
        var ini = n * PARTE;
        progresso = function (p) {
          var feito = ini / 16000 + p * pcm.length / 16000, s = Math.round((Date.now() - t0) / 1000);
          if (total) { barra(feito / total); estado(t("Transcribing · {percent}% · {seconds} s", { percent: Math.min(100, Math.round(feito / total * 100)), seconds: s })); }
          else estado(t("Transcribing · {percent}% · {seconds} s", { percent: "…", seconds: s }));
        };
        progresso(0);
        comecou = true;
        return rodarParte(M, pcm, ini).then(function () {
          n++;
          // no length test: a piece can come a few samples short (Opus in WebM), so read until a piece is empty
          pcm = null;
          return ler(n * seg).then(proxima);
        });
      }
      return ler(0).then(function (pcm) {
        if (!pcm.length) throw new Error("ffmpeg read no sound");
        return proxima(pcm);
      });
    }).then(function (r) { if (w) w.terminate(); return r; }, function (e) { if (w) w.terminate(); if (comecou) e.comecou = true; throw e; });
  }

  function transcrever(arquivo) {
    if (ocupado || !arquivo) return;
    if (!window.crossOriginIsolated) { estado(t("Transcription needs multithreading, which this page does not have here. Reload the page and try again."), true); return; }
    ocupado = true; $("tr-escolher").disabled = true;
    nomeBase = arquivo.name.replace(/\.[^.]+$/, "") || "transcription";
    segmentos = []; mostrar(); $("tr-texto").hidden = true; barra(0);
    var t0 = Date.now(), M, audio;
    estado(t("Loading the engine…"));
    var pronto = antes || Promise.resolve(); antes = null;
    pronto.then(carregarMotor).then(function (m) {
      M = m;
      return prepararModelo(M, $("tr-modelo").value);
    }).then(function () {
      barra(0); estado(t("Reading the sound…"));
      // MEM-AUDIO: one 10-minute piece at a time (ffmpeg in som-worker.js); the whole-file decode stays as the fallback
      // a big file is never read whole: show what ffmpeg said instead
      return porPartes(M, arquivo, t0).then(function () { return null; }, function (e) {
        if (e.comecou || arquivo.size > INTEIRO) throw new Error(t("Could not read the sound of this file: {error}", { error: e && e.message || String(e) }));
        return decodificar(arquivo);
      });
    }).then(function (a) {
      if (!a) return;
      audio = a;
      var total = audio.length, ini = 0;
      function proxima() {
        if (ini >= total) return Promise.resolve();
        var fim = Math.min(total, ini + PARTE), inicioParte = ini;
        progresso = function (p) {
          barra((inicioParte + p * (fim - inicioParte)) / total);
          estado(t("Transcribing · {percent}% · {seconds} s", { percent: Math.round((inicioParte + p * (fim - inicioParte)) / total * 100), seconds: Math.round((Date.now() - t0) / 1000) }));
        };
        progresso(0);
        return rodarParte(M, audio.slice(ini, fim), ini).then(function () { ini = fim; return proxima(); });
      }
      return proxima();
    }).then(function () {
      barra(1);
      estado(segmentos.length ? t("Done in {seconds} s.", { seconds: Math.round((Date.now() - t0) / 1000) }) : t("No speech was found."));
    }, function (e) {
      estado(e && e.message ? e.message : String(e), true);
    }).then(function () { ocupado = false; progresso = null; audio = null; $("tr-escolher").disabled = false; });
  }
  window.inkTranscrever = transcrever;
  // frees the space of the downloaded models (they come back when used again)
  $("tr-apagar").onclick = function () {
    if (ocupado) return;
    (window.caches ? caches.delete("inkdoshub-whisper") : Promise.resolve()).then(function () {
      if (motor && instancia) motor.then(function (M) { M.free(instancia); instancia = 0; modeloAtual = ""; });
      estado(t("Downloaded models deleted."));
    });
  };

  var antes = null;
  $("tr-escolher").onclick = function () {
    $("tr-arquivo").click();
    if (ocupado || !window.crossOriginIsolated) return;
    var nome = $("tr-modelo").value;
    antes = carregarMotor().then(function (M) { return prepararModelo(M, nome); }).then(function () {
      if (!ocupado) { barra(0); estado(t("Model ready.")); }
    }, function () { antes = null; });
  };
  $("tr-arquivo").onchange = function (e) { var f = e.target.files[0]; e.target.value = ""; transcrever(f); };
  // "Transcribe" in Music opens this page with ?transcrever=<id of the track in the Music list>
  (function () {
    var q = new URLSearchParams(location.search), id = q.get("transcrever");
    if (!id || !window.InkBiblioteca) return;
    try { history.replaceState(null, "", location.pathname); } catch (_) {}
    var b = document.querySelector('#modos [data-modo="transcrever"]'); if (b) b.click();
    InkBiblioteca("inkdoshub-musica").listar().then(function (l) {
      var it = l.filter(function (x) { return String(x.id) === id; })[0];
      if (!it) { estado(t("That track is no longer in Music."), true); return; }
      transcrever(it.blob instanceof File ? it.blob : new File([it.blob], it.nome, { type: it.tipo || it.blob.type }));
    });
  })();

  function hora(s, sep) {
    var ms = Math.round(s * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, ss = Math.floor(ms / 1000) % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" + String(ss).padStart(2, "0") + sep + String(ms % 1000).padStart(3, "0");
  }
  $("tr-copiar").onclick = function () {
    var txt = $("tr-texto").value;
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { estado(t("Copied.")); }, function () { $("tr-texto").select(); });
  };
  $("tr-txt").onclick = function () {
    inkBaixar(new File([$("tr-texto").value + "\n"], nomeBase + ".txt", { type: "text/plain" }));
  };
  $("tr-srt").onclick = function () {
    var srt = segmentos.map(function (s, i) { return (i + 1) + "\n" + hora(s.a, ",") + " --> " + hora(s.b, ",") + "\n" + s.txt + "\n"; }).join("\n");
    inkBaixar(new File([srt], nomeBase + ".srt", { type: "application/x-subrip" }));
  };
})();
