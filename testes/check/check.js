/* Hub check (item HUB-CHECK): runs the heavy jobs of the Hub apps on the device and prints a result to copy.
   Each step is saved in localStorage before it starts, so a tab that the system closes (out of memory) shows, when
   opened again, the step where it stopped. Steps use the apps' own workers: apps/gravador/som-worker.js (sound in
   pieces for the transcription), apps/video/cortar/cortar-worker.js (video export) and InkShell's inktools.js. */
"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const CHAVE = "inkdoshub-check";
  const R = [];
  let corrida = null;

  const salvar = (o) => {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(o));
    } catch (_) {}
  };
  const ler = () => {
    try {
      return JSON.parse(localStorage.getItem(CHAVE) || "null");
    } catch (_) {
      return null;
    }
  };
  const mb = (n) => (n / 1048576).toFixed(1) + " MB";
  const seg = (ms) => (ms / 1000).toFixed(1) + " s";

  function linha(nome) {
    const li = document.createElement("li");
    li.className = "run";
    li.innerHTML = '<span class="s">…</span><span class="n"></span><span class="v"></span>';
    li.querySelector(".n").textContent = nome;
    $("passos").appendChild(li);
    return li;
  }
  async function passo(nome, fn) {
    corrida.passo = nome;
    salvar(corrida);
    const li = linha(nome),
      t0 = performance.now();
    try {
      const info = await fn();
      const ms = performance.now() - t0;
      li.className = "ok";
      li.querySelector(".s").textContent = "✓";
      li.querySelector(".v").textContent = seg(ms) + (info ? " · " + info : "");
      R.push("OK   " + nome + ": " + seg(ms) + (info ? " · " + info : ""));
    } catch (e) {
      const pula = e && e.pular;
      li.className = pula ? "run" : "fail";
      li.querySelector(".s").textContent = pula ? "–" : "✗";
      const msg = String((e && e.message) || e).slice(0, 200);
      li.querySelector(".v").textContent = msg;
      R.push((pula ? "SKIP " : "FAIL ") + nome + ": " + msg);
    }
  }
  // HUB-CHECK v8: the iPhone (v5) could not open a new ffmpeg worker right after closing one ("loading the worker",
  // 0.0 s), but ran 6 jobs in one worker fine. So each worker is opened once and reused (slot = one per core); a worker
  // that dies is opened again, up to 3 times, 2 s apart. All are ended at the end of the run.
  const fixos = {};
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const aberturas = [];
  function chamar(url, msg, fim, slot = 0, limite = 0) {
    const k = url + "#" + slot;
    const vez = (fixos[k] = (fixos[k] || Promise.resolve())
      .catch(() => {})
      .then(async () => {
        let ultimo;
        for (let tent = 1; tent <= 3; tent++) {
          try {
            return await umaVez(k, url, msg, fim, limite);
          } catch (e) {
            ultimo = e;
            if (!e.morreu) throw e;
            aberturas.push(String(e.message).slice(0, 90));
            await espera(2000);
          }
        }
        throw ultimo;
      }));
    return vez;
  }
  const vivos = {};
  function umaVez(k, url, msg, fim, limite) {
    return new Promise((ok0, erro0) => {
      // the time limit ends with this call (v10: it stayed armed, so a reused worker was killed 90 s after the call before
      // it, in the middle of the next one: "round 3 ... no answer in 90 s (stuck)")
      let tl = 0;
      const ok = (v) => {
          clearTimeout(tl);
          ok0(v);
        },
        erro = (e) => {
          clearTimeout(tl);
          erro0(e);
        };
      if (limite)
        tl = setTimeout(() => {
          if (vivos[k]) {
            vivos[k].terminate();
            delete vivos[k];
          }
          erro(new Error("no answer in " + limite / 1000 + " s (stuck)"));
        }, limite);
      const novo = !vivos[k];
      const w = vivos[k] || (vivos[k] = new Worker(url, { type: "module" })),
        t0 = performance.now();
      let fase = novo ? "loading the worker" : "reused worker";
      const onde = () => " (phase: " + fase + ", after " + seg(performance.now() - t0) + ")";
      w.onmessage = (e) => {
        if (e.data && e.data.tipo === "fase") {
          fase = e.data.fase;
          return;
        }
        if (e.data && e.data.tipo === "progresso") fase = "working";
        if (fim(e.data)) {
          e.data.erro
            ? erro(new Error(e.data.erro + onde()))
            : e.data.tipo === "erro"
              ? erro(new Error(e.data.texto + onde()))
              : ok(e.data);
        }
      };
      w.onerror = (e) => {
        w.terminate();
        delete vivos[k];
        erro(Object.assign(new Error((e.message || "worker stopped with no message") + onde()), { morreu: true }));
      };
      w.postMessage(msg);
    });
  }
  function fechar(url, slot = 0) {
    const k = url + "#" + slot;
    if (vivos[k]) {
      vivos[k].terminate();
      delete vivos[k];
    }
    delete fixos[k];
  }
  function fecharTodos() {
    for (const k in vivos) {
      vivos[k].terminate();
      delete vivos[k];
    }
    for (const k in fixos) delete fixos[k];
  }
  const pular = (o, nome) => {
    if (!o) throw Object.assign(new Error("skipped: no " + nome + " (an earlier step failed)"), { pular: true });
  };
  const nota = (antes) =>
    aberturas.length > antes ? aberturas.length - antes + " worker reopened (" + aberturas[antes] + ")" : "";
  const gerar = (args, out) =>
    chamar("gerar-worker.js?v=3", { args, out }, () => true).then((r) => {
      if (r.ret !== 0 || !r.blob.size) throw new Error("ffmpeg " + r.ret);
      return r.blob;
    });

  // the media that the first steps make and the other steps use
  let foto, som, video;
  const IT = window.InkTools;

  async function photoSteps() {
    await passo("Photo: make a 12 MP JPEG", async () => {
      const c = document.createElement("canvas");
      c.width = 4000;
      c.height = 3000;
      const g = c.getContext("2d"),
        gr = g.createLinearGradient(0, 0, 4000, 3000);
      gr.addColorStop(0, "#1971c2");
      gr.addColorStop(0.5, "#f08c00");
      gr.addColorStop(1, "#2f9e44");
      g.fillStyle = gr;
      g.fillRect(0, 0, 4000, 3000);
      for (let i = 0; i < 4000; i++) {
        g.fillStyle = "hsl(" + ((i * 37) % 360) + ",70%,50%)";
        g.fillRect((i * 997) % 4000, (i * 613) % 3000, 40, 40);
      }
      const fotoJpg = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.92));
      c.width = c.height = 1;
      foto = new File([fotoJpg], "foto.jpg", { type: "image/jpeg" });
      return mb(foto.size);
    });
    await passo("Photos: save an edited copy (full 12 MP, colors changed)", async () => {
      const img = await createImageBitmap(foto);
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      img.close && img.close();
      const d = g.getImageData(0, 0, c.width, c.height),
        p = d.data;
      for (let i = 0; i < p.length; i += 4) {
        p[i] = Math.min(255, p[i] * 1.1);
        p[i + 2] = p[i + 2] * 0.9;
      }
      g.putImageData(d, 0, 0);
      const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.92));
      c.width = c.height = 1;
      return mb(b.size);
    });
  }

  async function soundSteps() {
    await passo("Make 20 min of sound (AAC, ffmpeg on this device)", async () => {
      som = new File(
        [
          await gerar(
            ["-hide_banner", "-f", "lavfi", "-i", "sine=f=440:d=1200", "-c:a", "aac", "-b:a", "48k", "-y", "/a.m4a"],
            "/a.m4a",
          ),
        ],
        "som.m4a",
        { type: "audio/mp4" },
      );
      return mb(som.size);
    });
    await passo("Transcription: read the sound in 30-s pieces (16 kHz), as the Recorder does", async () => {
      pular(som, "sound");
      let total = 0,
        n = 0;
      for (;;) {
        const r = await chamar(
          "../../apps/gravador/som-worker.js?v=2",
          { arquivo: som, ini: n * 30, dur: 30 },
          () => true,
        );
        if (!r.pcm.length) break;
        total += r.pcm.length;
        n++;
      }
      const s = total / 16000;
      if (Math.abs(s - 1200) > 2) throw new Error("read " + s.toFixed(1) + " s of 1200");
      return n + " pieces, " + s.toFixed(1) + " s of sound";
    });
  }

  async function makeVideo() {
    await passo("Make a 10 s 1080p video (H.264, ffmpeg on this device)", async () => {
      video = new File(
        [
          await gerar(
            [
              "-hide_banner",
              "-f",
              "lavfi",
              "-i",
              "testsrc2=size=1920x1080:rate=30",
              "-f",
              "lavfi",
              "-i",
              "sine=f=300",
              "-t",
              "10",
              "-c:v",
              "libx264",
              "-preset",
              "ultrafast",
              "-pix_fmt",
              "yuv420p",
              "-c:a",
              "aac",
              "-shortest",
              "-y",
              "/v.mp4",
            ],
            "/v.mp4",
          ),
        ],
        "video.mp4",
        { type: "video/mp4" },
      );
      return mb(video.size);
    });
    fechar("gerar-worker.js?v=3"); // the media are made: its memory back before the exports
  }

  async function exportVideo() {
    await passo("Edit video: export 10 s to 720p (single-thread, reads the file in place)", async () => {
      pular(video, "video");
      const a = aberturas.length,
        r = await chamar(
          "../../apps/video/cortar/cortar-worker.js?v=13",
          { arquivo: video, ini: 0, fim: 10, som: true, soSom: false, altura: 720 },
          (d) => d.tipo !== "progresso",
        );
      return [mb(r.blob.size), nota(a)].filter(Boolean).join(" · ");
    });
    fechar("../../apps/video/cortar/cortar-worker.js?v=13"); // reopened for "extract the sound"
  }

  // HUB-CHECK v8: v6 timed the multithread runs with the worker opening, the 2 s pauses and the ffmpeg load inside, so
  // it was unfair to 1 core. Now both builds run the same export in their own worker (opened once, reused) and only the
  // ffmpeg time counts; 3 rounds in turn (1 core, 2 threads, 4 threads), median shown. 6 and 8 threads failed (v6).
  async function compareThreads() {
    const MTW = "mt-worker.js?v=5",
      ms = { 1: [], 2: [], 4: [] },
      carga = {};
    const med = (l) => {
      const o = l.slice().sort((x, y) => x - y);
      return o[Math.floor(o.length / 2)];
    };
    for (let volta = 1; volta <= 3; volta++) {
      for (const th of [1, 2, 4]) {
        await passo(
          "Edit video " +
            (th === 1 ? "1 core" : th + " threads") +
            ", round " +
            volta +
            ": export 10 s to 720p (ffmpeg time only)",
          async () => {
            pular(video, "video");
            const a = aberturas.length;
            const r = await chamar(
              MTW,
              { arquivo: video, t: 10, altura: 720, threads: th, mt: th > 1 },
              () => true,
              th === 1 ? "st" : "mt",
              90000,
            );
            if (r.ret !== 0 || !r.blob.size) throw new Error("ffmpeg " + r.ret);
            ms[th].push(r.ms);
            if (r.carga) carga[th > 1 ? "mt" : "st"] = r.carga;
            return ["ffmpeg " + seg(r.ms), nota(a)].filter(Boolean).join(" · ");
          },
        );
      }
    }
    await passo("Edit video, summary (median of 3, ffmpeg time only)", async () => {
      if (!ms[1].length) throw new Error("no 1-core time");
      const b = med(ms[1]);
      return (
        "1 core " +
        seg(b) +
        [2, 4]
          .map((th) =>
            ms[th].length
              ? " · " + th + " threads " + seg(med(ms[th])) + " = " + (b / med(ms[th])).toFixed(2) + "x"
              : "",
          )
          .join("") +
        " · load " +
        (carga.st ? seg(carga.st) : "?") +
        " (1 core) / " +
        (carga.mt ? seg(carga.mt) : "?") +
        " (multithread)"
      );
    });
    fechar(MTW, "st");
    fechar(MTW, "mt");
  }

  async function extractSound() {
    await passo("Video: extract the sound", async () => {
      pular(video, "video");
      const a = aberturas.length,
        r = await chamar(
          "../../apps/video/cortar/cortar-worker.js?v=13",
          { arquivo: video, ini: 0, fim: 10, som: true, soSom: true, altura: 0 },
          (d) => d.tipo !== "progresso",
        );
      return [mb(r.blob.size), nota(a)].filter(Boolean).join(" · ");
    });
  }

  async function inkToolsSteps() {
    await passo("InkTools: ImageMagick, photo to 50% + to PDF", async () => {
      if (!IT) throw new Error("inktools.js did not load");
      const r = await IT.run("magick", ["foto.jpg", "-resize", "50%", "meia.jpg"], { files: { "foto.jpg": foto } });
      if (r.code) throw new Error(r.stderr.slice(0, 120));
      const p = await IT.run("magick", ["meia.jpg", "foto.pdf"], { files: { "meia.jpg": r.files["meia.jpg"] } });
      if (p.code) throw new Error(p.stderr.slice(0, 120));
      window.__pdf = p.files["foto.pdf"];
      return mb(r.files["meia.jpg"].size) + " jpg, " + mb(window.__pdf.size) + " pdf";
    });
    await passo("InkTools: qpdf, merge the PDF 3 times", async () => {
      if (!IT || !window.__pdf) throw new Error("no PDF from the step before");
      const r = await IT.run("qpdf", ["--empty", "--pages", "a.pdf", "b.pdf", "c.pdf", "--", "m.pdf"], {
        files: { "a.pdf": window.__pdf, "b.pdf": window.__pdf, "c.pdf": window.__pdf },
      });
      if (r.code) throw new Error(r.stderr.slice(0, 120));
      return mb(r.files["m.pdf"].size);
    });
    await passo("InkTools: 7-Zip, zip the photo, sound and video", async () => {
      pular(video, "video");
      pular(som, "sound");
      if (!IT) throw new Error("inktools.js did not load");
      const r = await IT.run("7zz", ["a", "-tzip", "t.zip", "foto.jpg", "som.m4a", "video.mp4"], {
        files: { "foto.jpg": foto, "som.m4a": som, "video.mp4": video },
      });
      if (r.code) throw new Error(r.stderr.slice(0, 120));
      return mb(r.files["t.zip"].size);
    });
    if (IT && IT.clear) IT.clear();
  }

  // CORES: the same jobs one at a time, then several at the same time. Each job has its own single-thread worker
  // that reads the file in place and is ended right after (memory back), like the terminal does with its programs.
  const cortar = (slot) =>
    chamar(
      "../../apps/video/cortar/cortar-worker.js?v=13",
      { arquivo: video, ini: 0, fim: 5, som: true, soSom: false, altura: 720 },
      (d) => d.tipo !== "progresso",
      slot,
    );
  async function lote(juntos, jobs) {
    // runs the jobs, at most `juntos` at the same time
    let i = 0;
    const fila = async (slot) => {
      while (i < jobs.length) {
        const j = jobs[i++];
        await j(slot);
      }
    };
    await Promise.all(Array.from({ length: juntos }, (_, slot) => fila(slot)));
  }

  async function compareCores() {
    const nucleos = Math.max(1, Math.min(4, navigator.hardwareConcurrency || 1)),
      tempos = {};
    // open the 4 export workers first, outside the timing (v6: reopen pauses were inside the times)
    if (video)
      await passo("Cores: open " + Math.min(2, nucleos) + " export workers (not timed in the next steps)", async () => {
        const a = aberturas.length;
        for (let slot = 0; slot < Math.min(2, nucleos); slot++)
          await chamar(
            "../../apps/video/cortar/cortar-worker.js?v=13",
            { arquivo: video, ini: 0, fim: 0.5, som: false, soSom: false, altura: 0 },
            (d) => d.tipo !== "progresso",
            slot,
          );
        return nota(a);
      });
    // HUB-MEM (owner 19/12): at most 2 at a time. 4 exports at once peaked 2292 MB [CI-WebKit], over the ~1.9 GB a tab
    // holds, and no app runs 4 jobs at once (v7 measured it: 4 at once 1.63x).
    for (const n of [1, 2]) {
      if (n > 1 && n > nucleos) continue;
      await passo("Cores: 4 video exports (5 s to 720p), " + n + " at a time", async () => {
        pular(video, "video");
        const t0 = performance.now(),
          a = aberturas.length;
        await lote(n, [cortar, cortar, cortar, cortar]);
        tempos[n] = performance.now() - t0;
        return [n > 1 && tempos[1] ? (tempos[1] / tempos[n]).toFixed(2) + "x vs 1 at a time" : "", nota(a)]
          .filter(Boolean)
          .join(" · ");
      });
    }
    await mixedJobs(nucleos);
  }

  async function mixedJobs(nucleos) {
    const mix = [
      cortar,
      (slot) => chamar("../../apps/gravador/som-worker.js?v=2", { arquivo: som, ini: 0, dur: 600 }, () => true, slot),
      () =>
        IT
          ? IT.run("7zz", ["a", "-tzip", "t.zip", "video.mp4", "som.m4a"], {
              files: { "video.mp4": video, "som.m4a": som },
            })
          : Promise.reject(new Error("no InkTools")),
    ];
    fechar("../../apps/video/cortar/cortar-worker.js?v=13", 1); // the mixed jobs: one export, one sound piece, one zip
    let soma = 0;
    await passo("Mixed jobs one at a time (export + sound piece + zip)", async () => {
      pular(video, "video");
      pular(som, "sound");
      const t0 = performance.now(),
        a = aberturas.length;
      await lote(1, mix);
      soma = performance.now() - t0;
      return nota(a);
    });
    if (nucleos > 1)
      await passo("Mixed jobs at the same time, one core each", async () => {
        pular(video, "video");
        pular(som, "sound");
        const t0 = performance.now(),
          a = aberturas.length;
        await lote(3, mix);
        return [soma ? (soma / (performance.now() - t0)).toFixed(2) + "x vs one at a time" : "", nota(a)]
          .filter(Boolean)
          .join(" · ");
      });
    if (IT && IT.clear) IT.clear();
  }

  async function rodar() {
    $("ir").disabled = true;
    $("copiar").disabled = true;
    $("passos").innerHTML = "";
    $("saida").value = "";
    $("caiu").hidden = true;
    R.length = 0;
    corrida = { inicio: Date.now(), passo: "", fim: false };
    foto = som = video = undefined;
    salvar(corrida);
    const nav = navigator,
      est = nav.storage && nav.storage.estimate ? await nav.storage.estimate().catch(() => ({})) : {};
    R.push("HUB-CHECK v8 · " + new Date().toISOString().slice(0, 16));
    R.push("device: " + nav.userAgent);
    R.push(
      "cores " +
        (nav.hardwareConcurrency || "?") +
        " · isolated " +
        self.crossOriginIsolated +
        " · storage free " +
        (est.quota ? mb(est.quota - (est.usage || 0)) : "?"),
    );

    await photoSteps();
    await soundSteps();
    await makeVideo();
    await exportVideo();
    await compareThreads();
    await extractSound();
    // HUB-MEM (owner 19/12: the tab holds ~1.9 GB): each section ends its workers before the next one opens more
    fecharTodos();
    await inkToolsSteps();
    fecharTodos();
    await compareCores();
    fecharTodos();

    const total = (Date.now() - corrida.inicio) / 1000;
    if (aberturas.length)
      R.push("workers reopened: " + aberturas.length + " · errors: " + [...new Set(aberturas)].join(" | "));
    R.push(
      "RESULT " +
        (R.some((l) => l.startsWith("FAIL")) ? "FAIL" : "OK") +
        " · " +
        total.toFixed(0) +
        " s in all (time: smaller is better)",
    );
    corrida.fim = true;
    salvar(corrida);
    $("saida").value = R.join("\n");
    $("ir").disabled = false;
    $("copiar").disabled = false;
    if (AUTO) $("copiar").scrollIntoView({ block: "center" });
  }

  // ?auto=1 (owner 19/12: test on the iPhone with one tap): the run starts by itself; only "Copy result" is left to tap
  const AUTO = /[?&]auto=1(&|$)/.test(location.search);
  $("ir").onclick = () => {
    rodar();
  };
  $("copiar").onclick = () => {
    const txt = $("saida").value;
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).catch(() => {
      $("saida").select();
      document.execCommand && document.execCommand("copy");
    });
    $("copiar").textContent = "Copied";
    setTimeout(() => {
      $("copiar").textContent = "Copy result";
    }, 1500);
  };
  // the tab was closed in the middle of a run (out of memory or killed): say where
  const ant = ler();
  if (ant && !ant.fim && ant.passo) {
    $("caiu").hidden = false;
    $("caiu").textContent =
      'The last run stopped at: "' + ant.passo + '" (the tab was closed, probably out of memory).';
    $("saida").value = "HUB-CHECK v8 · TAB CLOSED during: " + ant.passo + " · " + navigator.userAgent;
    $("copiar").disabled = false;
  }
  // after a closed tab the run does not start again by itself (it could close the tab over and over): Start does it
  if (AUTO && !(ant && !ant.fim && ant.passo)) rodar();
  else if (AUTO) $("caiu").textContent += " Tap Start to run it again.";
})();
