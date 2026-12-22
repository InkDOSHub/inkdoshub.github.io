/* chip-worker.js (VIDEO-CHIP, owner 16/12: "the graphics chip for everything graphic"): exports a segment of a video with the
   device's video chip through WebCodecs (VideoDecoder -> GPU scale on an OffscreenCanvas -> VideoEncoder H.264), instead of
   ffmpeg.wasm on the CPU. iPad 16/12: a 5 min 4K HEVC video to 720p with ffmpeg ran at ~3% per 70 s (~40 min).
   The demuxer (MP4/MOV boxes, read in pieces with FileReaderSync: never the whole file in memory), the small MP4 muxer and the
   sample entries come from InkShell's inkvideo.js (same authors, MIT); the output is built in memory (720p is ~10-20 MB/min).
   The rotation of the source (tkhd matrix: iPhone portrait videos) is kept; the sound track (AAC) is copied as it is.
   Request: {arquivo: File, ini, fim (s), som (bool), altura (shorter side; never upscales)}.
   Answers: {tipo: "progresso", parte} ... {tipo: "pronto", blob, ext, info} or {tipo: "erro", texto, codigo}: codigo
   "semchip" = WebCodecs cannot do this here (the page then uses ffmpeg). MIT, part of InkDOS Hub. */
("use strict");
importScripts("mp4-read.js?v=1", "mp4-write.js?v=1", "chip-journal.js?v=1");

const has = () =>
  typeof VideoDecoder === "function" &&
  typeof VideoEncoder === "function" &&
  typeof EncodedVideoChunk === "function" &&
  typeof OffscreenCanvas === "function" &&
  typeof FileReaderSync === "function";
const semchip = (t) => Object.assign(new Error(t), { codigo: "semchip" });

// VIDEO-RESUME (owner 17/12: "do not lose the work already done"): when the screen locks or the page leaves the front, Safari
// takes the codecs back (error or a closed codec) while this worker and the output in memory stay. The export then pauses,
// cuts the output back to its last keyframe (at most ~2 s of video) and, when the page says it is in front again, starts a
// new decoder and encoder from that point. Only "this browser cannot" (semchip) before any output goes to ffmpeg.
let seguir = null,
  visivel = true,
  teste = null;
onmessage = async ({ data }) => {
  if (data && data.tipo === "seguir") {
    if (seguir) {
      const r = seguir;
      seguir = null;
      r();
    }
    return;
  }
  if (data && data.tipo === "visivel") {
    visivel = !!data.v;
    return;
  }
  if (data && data.tipo === "teste-falha") {
    teste = "test: codec taken back";
    return;
  } // tests: what Safari does on a screen lock
  try {
    await exportar(data);
  } catch (e) {
    postMessage({ tipo: "erro", texto: String((e && e.message) || e), codigo: (e && e.codigo) || "" });
  }
};

async function exportar({ arquivo, ini, fim, som, altura, id, retomar, copiar }) {
  if (!has()) throw semchip("no WebCodecs in this browser");
  const t0 = performance.now(),
    rd = new FileReaderSync();
  const io = { pread: (fd, off, n) => new Uint8Array(rd.readAsArrayBuffer(arquivo.slice(off, off + n))) };
  const src = mp4(io, 0, arquivo.size);
  if (!src) throw semchip("not an MP4/MOV with H.264/HEVC/VP9/AV1 video");
  const dia = id ? await diario(id) : null;
  const est0 = retomar && dia ? dia.lerEstado() : null;
  if (retomar && !est0) {
    if (dia) await dia.apagarDiario();
    throw new Error("the unfinished export could not be read");
  }
  if (est0 && (est0.tamanho !== arquivo.size || est0.nome !== arquivo.name)) {
    dia.fechar();
    throw Object.assign(new Error("this is not the same video (" + est0.nome + ")"), { codigo: "outro" });
  }
  if (est0) ({ ini, fim, som, altura } = est0.pedido);
  // the output: on the private disk (journal) or in memory; the mdat size is patched at the end (pwrite); cut back on a resume
  const parts = [];
  let flen = 0;
  const out = dia
    ? {
        write: (fd, b) => {
          if (dia.mp.write(b, { at: flen }) !== b.length) return false;
          flen += b.length;
          return true;
        },
        pwrite: (fd, b, off) => dia.mp.write(b, { at: off }) === b.length,
        count: () => flen,
        cut: (k) => {
          dia.mp.truncate(k);
          flen = k;
        },
      }
    : {
        write: (fd, b) => {
          parts.push(b.slice());
          return true;
        },
        pwrite: (fd, b, off) => {
          let o = 0;
          for (const p of parts) {
            if (off >= o && off + b.length <= o + p.length) {
              p.set(b, off - o);
              return true;
            }
            o += p.length;
          }
          return false;
        },
        count: () => parts.length,
        cut: (k) => {
          parts.length = k;
        },
      };
  if (dia && !est0) {
    dia.mp.truncate(0);
    dia.ix.truncate(0);
  }
  let copia = !!(est0 && est0.copia);
  if (dia && !est0 && copiar) {
    // a copy only when there is room for it (and some to spare); else Continue asks for the file
    const e = await navigator.storage.estimate().catch(() => null);
    if (e && e.quota - e.usage > arquivo.size * 1.2 + (200 << 20)) {
      try {
        arquivo = await dia.copiar(arquivo);
        copia = true;
      } catch (x) {
        await dia.dT.removeEntry(id + ".src").catch(() => {});
        postMessage({ tipo: "copia", parte: 1, erro: String(x.message || x) });
      }
    }
  }
  const dcfg = {
    codec: src.codec,
    hardwareAcceleration: "prefer-hardware",
    optimizeForLatency: false,
    ...(src.description ? { description: src.description } : {}),
  };
  if (!(await VideoDecoder.isConfigSupported(dcfg).catch(() => ({}))).supported)
    dcfg.hardwareAcceleration = "no-preference";
  if (!(await VideoDecoder.isConfigSupported(dcfg).catch(() => ({}))).supported)
    throw semchip(src.codec + ": this browser cannot decode it");
  const fps = src.fps || 30,
    gop = Math.max(1, Math.round(fps * 2));
  // presentation times start after the B-frame delay (ctts, no edit list applied): the first time is the video's 0
  let t0v = Infinity;
  {
    const m = src.walk();
    for (let i = 0, s; i < 64 && (s = m.next(true)); i++) t0v = Math.min(t0v, s.ts);
  }
  if (!isFinite(t0v)) t0v = 0;
  const I = t0v + Math.round(ini * 1e6),
    F = t0v + Math.round(fim * 1e6);
  const mux = mp4Mux(out, 0);
  // kept across resumes: output size, encoder setup, the sample entries, the last keyframe written (point to come back to)
  let w = 0,
    h = 0,
    sw = 0,
    sh = 0,
    ecfgC = null,
    ecodec = "",
    vt = null,
    n = 0,
    hw = "",
    pausas = 0;
  let ponto = { de: I, mark: mux.mark(), n: 0 }; // de = source time to start from; frames before it are already in the output
  const rec = new Uint8Array(REC),
    rv = new DataView(rec.buffer);
  const salvar = () => {
    if (!dia) return;
    dia.gravar({
      v: 1,
      app: "video",
      nome: arquivo.name,
      tamanho: arquivo.size,
      tipo: arquivo.type,
      copia,
      pedido: { ini, fim, som, altura },
      quando: Date.now(),
      parte: Math.max(0, Math.min(1, (ponto.de - I) / Math.max(1, F - I))),
      w,
      h,
      sw,
      sh,
      ecfgC,
      ecodec,
      hw,
      matrix: src.matrix,
      entries: vt ? vt.entries.map(b64) : [],
      ponto: { de: ponto.de, n: ponto.n, pos: ponto.mark.pos, bytes: ponto.mark.parts },
    });
  };
  if (est0) {
    // back from a closed tab: the output up to the last keyframe, its sample table from the .idx
    ({ w, h, sw, sh, ecfgC, ecodec, hw } = est0);
    const P = est0.ponto;
    out.cut(P.bytes);
    dia.ix.truncate(P.n * REC);
    vt = mux.track("vide", 90000, w, h);
    vt.matrix = est0.matrix;
    vt.entries = est0.entries.map(unb64);
    const all = new Uint8Array(P.n * REC);
    if (P.n) dia.ix.read(all, { at: 0 });
    const av = new DataView(all.buffer);
    for (let k = 0; k < P.n; k++) {
      const o = k * REC;
      vt.size.push(av.getUint32(o));
      vt.off.push(av.getFloat64(o + 4));
      vt.time.push(av.getFloat64(o + 12));
      vt.key.push(all[o + 20]);
      vt.di.push(all[o + 21]);
    }
    vt.n = n = P.n;
    mux.cut({ pos: P.pos, parts: P.bytes, n: [P.n] });
    ponto = { de: P.de, mark: mux.mark(), n: P.n };
    postMessage({ tipo: "progresso", parte: est0.parte });
  }

  const tentativa = async () => {
    let fail = null,
      encoder = null,
      ecfg = null,
      di = 0,
      cv = null,
      cx = null,
      lastTs = ponto.de,
      gopN = 0;
    const ready = [],
      encoded = [];
    let wake = null;
    const kick = () => {
      if (wake) {
        const r = wake;
        wake = null;
        r();
      }
    };
    const idle = () =>
      new Promise((r) => {
        wake = r;
        setTimeout(kick, 4);
      });
    const dec = new VideoDecoder({
      output: (f) => {
        ready.push(f);
        kick();
      },
      error: (x) => {
        fail = fail || x;
        kick();
      },
    });
    const fecha = () => {
      for (const f of ready.splice(0)) f.close();
      for (const c of [dec, encoder])
        try {
          if (c && c.state !== "closed") c.close();
        } catch (_) {}
    };
    try {
      dec.configure(dcfg);
      // start at the last source keyframe at or before the point (a table pass, no media read)
      let k0 = 0;
      {
        const m = src.walk();
        for (let i = 0, s; (s = m.next(true)); ) {
          if (s.ts > ponto.de) break;
          if (s.key) k0 = i;
          i++;
        }
      }
      const vw = src.walk();
      for (let i = 0; i < k0; i++) vw.next(true);
      const startEncoder = async () => {
        if (!ecfgC) {
          const px = w * h,
            lv = hex2(px > 2228224 ? 0x33 : px > 983040 ? 0x28 : 0x1f);
          for (const acc of ["prefer-hardware", "no-preference"]) {
            for (const codec of ["avc1.6400" + lv, "avc1.4d00" + lv, "avc1.42e0" + lv]) {
              const t = {
                codec,
                width: w,
                height: h,
                bitrate: Math.round(w * h * Math.min(fps, 60) * 0.1),
                framerate: fps,
                hardwareAcceleration: acc,
                avc: { format: "avc" },
              };
              if ((await VideoEncoder.isConfigSupported(t).catch(() => ({}))).supported) {
                ecfgC = t;
                hw = acc === "prefer-hardware" ? "chip" : "any";
                break;
              }
            }
            if (ecfgC) break;
          }
          if (!ecfgC) throw semchip("H.264 " + w + "x" + h + ": this browser cannot encode it");
          ecodec = ecfgC.codec;
        }
        encoder = new VideoEncoder({
          output: (ch, m) => {
            encoded.push(ch);
            if (m && m.decoderConfig && !ecfg) ecfg = m.decoderConfig;
          },
          error: (x) => {
            fail = fail || x;
            kick();
          },
        });
        encoder.configure(ecfgC);
        if (!vt) {
          vt = mux.track("vide", 90000, w, h);
          vt.matrix = src.matrix;
        }
      };
      const drain = async () => {
        while (ready.length) {
          const f = ready.shift();
          if (f.timestamp < ponto.de || f.timestamp < I || f.timestamp >= F) {
            f.close();
            continue;
          }
          if (!w) {
            sw = f.visibleRect ? f.visibleRect.width : f.displayWidth;
            sh = f.visibleRect ? f.visibleRect.height : f.displayHeight;
            const k = altura ? Math.min(1, altura / Math.min(sw, sh)) : 1;
            w = Math.max(2, Math.round((sw * k) / 2) * 2);
            h = Math.max(2, Math.round((sh * k) / 2) * 2);
          }
          if (!encoder) await startEncoder();
          // always through an OffscreenCanvas (GPU): scales, and turns a 10-bit HDR frame (iPhone HEVC) into the 8-bit H.264 input
          if (!cv) {
            cv = new OffscreenCanvas(w, h);
            cx = cv.getContext("2d", { alpha: false });
          }
          cx.drawImage(f, 0, 0, w, h);
          const g = new VideoFrame(cv, {
            timestamp: f.timestamp - I,
            ...(f.duration != null ? { duration: f.duration } : {}),
          });
          lastTs = f.timestamp;
          encoder.encode(g, { keyFrame: gopN++ % gop === 0 }); // the first frame of each attempt is a keyframe
          g.close();
          f.close();
        }
        while (encoded.length) {
          const ch = encoded.shift(),
            b = new Uint8Array(ch.byteLength);
          ch.copyTo(b);
          if (!di) {
            // this encoder's sample entry: the same as an earlier one when the parameter sets match
            const e = sampleEntry({ codec: ecodec, ...(ecfg || {}) }, w, h);
            di = vt.entries.findIndex((x) => x.length === e.length && x.every((v, k) => v === e[k])) + 1;
            if (!di) {
              vt.entries.push(e);
              di = vt.entries.length;
            }
          }
          const key = ch.type === "key";
          if (key) {
            ponto = { de: I + ch.timestamp, mark: mux.mark(), n };
            salvar();
          } // coming back here rewrites this keyframe onward
          const tm = Math.round(ch.timestamp * 0.09);
          if (dia) {
            rv.setUint32(0, b.length);
            rv.setFloat64(4, mux.mark().pos);
            rv.setFloat64(12, tm);
            rec[20] = key ? 1 : 0;
            rec[21] = di;
            dia.ix.write(rec, { at: n * REC });
          }
          mux.sample(vt, b, tm, key, di);
          n++;
        }
      };
      let last = 0;
      for (let s; (s = vw.next()); ) {
        if (teste) {
          const x = teste;
          teste = null;
          throw new Error(x);
        }
        if (fail) throw fail;
        if (s.ts > F + 2e6 && s.key) break; // well past the end (B-frames: a margin, up to the next keyframe)
        dec.decode(new EncodedVideoChunk({ type: s.key ? "key" : "delta", timestamp: s.ts, data: s.data }));
        await drain();
        let espera = performance.now();
        while (!fail && (dec.decodeQueueSize > 6 || (encoder && encoder.encodeQueueSize > 6))) {
          await idle();
          await drain();
          if (!visivel) espera = performance.now();
          else if (performance.now() - espera > 20000) throw new Error("the video chip stopped answering");
        }
        const now = performance.now();
        if (now - last > 500) {
          last = now;
          postMessage({ tipo: "progresso", parte: Math.max(0, Math.min(1, (lastTs - I) / Math.max(1, F - I))) });
        }
      }
      await dec.flush();
      await drain();
      if (encoder) {
        await encoder.flush();
        await drain();
      }
      if (fail) throw fail;
      fecha();
    } catch (e) {
      fecha();
      throw e;
    }
  };

  for (;;) {
    try {
      await tentativa();
      break;
    } catch (e) {
      if (e && e.codigo === "semchip" && !n) throw e; // this browser cannot: ffmpeg from the start (nothing lost)
      mux.cut(ponto.mark);
      n = ponto.n;
      pausas++;
      if (dia) dia.ix.truncate(n * REC);
      postMessage({
        tipo: "pausa",
        parte: Math.max(0, Math.min(1, (ponto.de - I) / Math.max(1, F - I))),
        motivo: String((e && e.message) || e),
      });
      await new Promise((r) => {
        seguir = r;
      });
    }
  }
  if (!vt || !vt.n) throw Object.assign(new Error("no frames in this segment"), { codigo: "vazio" });
  let acount = 0;
  if (som && src.audio) {
    // the sound copied as it is (AAC...), only the samples inside the segment
    const at = mux.track("soun", src.audio.scale, 0, 0, src.audio.stsd),
      aw = src.audio.walk(),
      IA = I - t0v,
      FA = F - t0v,
      out = (ts) => ts < IA || ts >= FA;
    for (let s; (s = aw.next(out)); ) {
      if (s.ts >= FA) break;
      if (s.data) {
        mux.sample(at, s.data, s.dur, true);
        acount++;
      }
    }
  }
  mux.finish();
  let blob,
    opfs = "";
  if (dia) {
    dia.mp.flush();
    await dia.apagarDiario();
    blob = await (await dia.dA.getFileHandle(id + ".mp4")).getFile();
    opfs = "hub-arquivos/" + id + ".mp4";
  } else blob = new Blob(parts, { type: "video/mp4" });
  const secs = (performance.now() - t0) / 1000;
  postMessage({
    tipo: "pronto",
    blob,
    opfs,
    ext: ".mp4",
    info: {
      motor: "chip",
      hw,
      quadros: n,
      de: sw + "x" + sh,
      para: w + "x" + h,
      codec: src.codec + " -> " + ecodec,
      som: acount,
      pausas,
      s: +secs.toFixed(1),
      fps: +(n / Math.max(secs, 1e-3)).toFixed(1),
    },
  });
}
