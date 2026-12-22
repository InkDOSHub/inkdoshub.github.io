// Video chip, one export: the source, the output (private disk or memory), the point to come back to, the sound and the end.
// Loaded by chip-worker.js.

/** The output on the private disk (journal); the mdat size is patched at the end (pwrite); cut back on a resume */
function diskOutput(dia) {
  let flen = 0;
  return {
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
  };
}

/** The same in memory, in the list parts */
function memoryOutput(parts) {
  return {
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
}

class ExportJob {
  constructor({ arquivo, ini, fim, som, altura, id }) {
    Object.assign(this, { arquivo, ini, fim, som, altura, id });
    this.t0 = performance.now();
    this.src = null; // what mp4() found in the source
    this.dia = null; // the journal, or null
    this.parts = []; // the output in memory, without a journal
    this.copia = false;
    // kept across resumes: output size, encoder setup, the sample entries, the last keyframe written (point to come back to)
    this.w = this.h = this.sw = this.sh = 0;
    this.ecfgC = null;
    this.ecodec = "";
    this.vt = null; // the video track of the output
    this.n = 0; // video samples written
    this.hw = "";
    this.pausas = 0;
    this.rec = new Uint8Array(REC);
    this.rv = new DataView(this.rec.buffer);
  }

  openSource() {
    const rd = new FileReaderSync();
    const io = {
      pread: (fd, off, n) => new Uint8Array(rd.readAsArrayBuffer(this.arquivo.slice(off, off + n))),
    };
    this.src = mp4(io, 0, this.arquivo.size);
    if (!this.src) throw semchip("not an MP4/MOV with H.264/HEVC/VP9/AV1 video");
  }

  /** Opens the journal; with retomar, gives the state that a closed tab left. */
  async openJournal(retomar) {
    const dia = (this.dia = this.id ? await diario(this.id) : null);
    const est0 = retomar && dia ? dia.lerEstado() : null;
    if (retomar && !est0) {
      if (dia) await dia.apagarDiario();
      throw new Error("the unfinished export could not be read");
    }
    if (est0 && (est0.tamanho !== this.arquivo.size || est0.nome !== this.arquivo.name)) {
      dia.fechar();
      throw Object.assign(new Error("this is not the same video (" + est0.nome + ")"), { codigo: "outro" });
    }
    if (est0) {
      const { ini, fim, som, altura } = est0.pedido;
      Object.assign(this, { ini, fim, som, altura });
      this.copia = !!est0.copia;
    }
    this.out = dia ? diskOutput(dia) : memoryOutput(this.parts);
    if (dia && !est0) {
      dia.mp.truncate(0);
      dia.ix.truncate(0);
    }
    return est0;
  }

  /** A copy only when there is room for it (and some to spare); else Continue asks for the file */
  async copySource() {
    const { arquivo, dia, id } = this;
    const e = await navigator.storage.estimate().catch(() => null);
    if (e && e.quota - e.usage > arquivo.size * 1.2 + (200 << 20)) {
      try {
        this.arquivo = await dia.copiar(arquivo);
        this.copia = true;
      } catch (x) {
        await dia.dT.removeEntry(id + ".src").catch(() => {});
        postMessage({ tipo: "copia", parte: 1, erro: String(x.message || x) });
      }
    }
  }

  async chooseDecoder() {
    const { src } = this;
    const dcfg = {
      codec: src.codec,
      hardwareAcceleration: "prefer-hardware",
      optimizeForLatency: false,
      ...(src.description ? { description: src.description } : {}),
    };
    if (!(await support(VideoDecoder, dcfg))) dcfg.hardwareAcceleration = "no-preference";
    if (!(await support(VideoDecoder, dcfg))) throw semchip(src.codec + ": this browser cannot decode it");
    this.dcfg = dcfg;
  }

  /** The segment in the times of the source: I = start, F = end (µs) */
  setTimes() {
    const { src } = this;
    this.fps = src.fps || 30;
    this.gop = Math.max(1, Math.round(this.fps * 2));
    // presentation times start after the B-frame delay (ctts, no edit list applied): the first time is the video's 0
    let t0v = Infinity;
    const m = src.walk();
    for (let i = 0, s; i < 64 && (s = m.next(true)); i++) t0v = Math.min(t0v, s.ts);
    if (!isFinite(t0v)) t0v = 0;
    this.t0v = t0v;
    this.I = t0v + Math.round(this.ini * 1e6);
    this.F = t0v + Math.round(this.fim * 1e6);
    this.mux = mp4Mux(this.out, 0);
    this.ponto = { de: this.I, mark: this.mux.mark(), n: 0 }; // de = source time to start from; frames before it are already in the output
  }

  /** The output size, from the first frame */
  setSize(f) {
    this.sw = f.visibleRect ? f.visibleRect.width : f.displayWidth;
    this.sh = f.visibleRect ? f.visibleRect.height : f.displayHeight;
    const k = this.altura ? Math.min(1, this.altura / Math.min(this.sw, this.sh)) : 1;
    this.w = Math.max(2, Math.round((this.sw * k) / 2) * 2);
    this.h = Math.max(2, Math.round((this.sh * k) / 2) * 2);
  }

  /** How much is done (0 to 1) at a time of the source */
  partAt(ts) {
    return Math.max(0, Math.min(1, (ts - this.I) / Math.max(1, this.F - this.I)));
  }

  saveState() {
    if (!this.dia) return;
    const { arquivo, ponto, vt } = this;
    const { copia, ini, fim, som, altura, w, h, sw, sh, ecfgC, ecodec, hw } = this;
    this.dia.gravar({
      v: 1,
      app: "video",
      nome: arquivo.name,
      tamanho: arquivo.size,
      tipo: arquivo.type,
      copia,
      pedido: { ini, fim, som, altura },
      quando: Date.now(),
      parte: this.partAt(ponto.de),
      w,
      h,
      sw,
      sh,
      ecfgC,
      ecodec,
      hw,
      matrix: this.src.matrix,
      entries: vt ? vt.entries.map(b64) : [],
      ponto: { de: ponto.de, n: ponto.n, pos: ponto.mark.pos, bytes: ponto.mark.parts },
    });
  }

  /** Back from a closed tab: the output up to the last keyframe, its sample table from the .idx */
  restore(est0) {
    const { dia, mux } = this;
    const { w, h, sw, sh, ecfgC, ecodec, hw } = est0;
    Object.assign(this, { w, h, sw, sh, ecfgC, ecodec, hw });
    const P = est0.ponto;
    this.out.cut(P.bytes);
    dia.ix.truncate(P.n * REC);
    const vt = (this.vt = mux.track("vide", 90000, w, h));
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
    vt.n = this.n = P.n;
    mux.cut({ pos: P.pos, parts: P.bytes, n: [P.n] });
    this.ponto = { de: P.de, mark: mux.mark(), n: P.n };
    postMessage({ tipo: "progresso", parte: est0.parte });
  }

  /** One encoded frame (its bytes in b) to the output and to the sample table; a keyframe is a new point to come back to */
  writeSample(ch, b, di) {
    const { mux, dia, rec, rv } = this;
    const key = ch.type === "key";
    if (key) {
      this.ponto = { de: this.I + ch.timestamp, mark: mux.mark(), n: this.n };
      this.saveState();
    } // coming back here rewrites this keyframe onward
    const tm = Math.round(ch.timestamp * 0.09);
    if (dia) {
      rv.setUint32(0, b.length);
      rv.setFloat64(4, mux.mark().pos);
      rv.setFloat64(12, tm);
      rec[20] = key ? 1 : 0;
      rec[21] = di;
      dia.ix.write(rec, { at: this.n * REC });
    }
    mux.sample(this.vt, b, tm, key, di);
    this.n++;
  }

  /** After a failed attempt: the output back to the point, and the page told about it */
  pause(e) {
    const { ponto, mux, dia } = this;
    mux.cut(ponto.mark);
    this.n = ponto.n;
    this.pausas++;
    if (dia) dia.ix.truncate(this.n * REC);
    postMessage({ tipo: "pausa", parte: this.partAt(ponto.de), motivo: String((e && e.message) || e) });
  }

  /** The sound copied as it is (AAC...), only the samples inside the segment; gives how many */
  copySound() {
    const { src, mux, t0v } = this;
    if (!this.som || !src.audio) return 0;
    let acount = 0;
    const at = mux.track("soun", src.audio.scale, 0, 0, src.audio.stsd),
      aw = src.audio.walk(),
      IA = this.I - t0v,
      FA = this.F - t0v,
      out = (ts) => ts < IA || ts >= FA;
    for (let s; (s = aw.next(out)); ) {
      if (s.ts >= FA) break;
      if (s.data) {
        mux.sample(at, s.data, s.dur, true);
        acount++;
      }
    }
    return acount;
  }

  async finish(acount) {
    const { dia, id, n, sw, sh, w, h } = this;
    this.mux.finish();
    let blob,
      opfs = "";
    if (dia) {
      dia.mp.flush();
      await dia.apagarDiario();
      blob = await (await dia.dA.getFileHandle(id + ".mp4")).getFile();
      opfs = "hub-arquivos/" + id + ".mp4";
    } else blob = new Blob(this.parts, { type: "video/mp4" });
    const secs = (performance.now() - this.t0) / 1000;
    postMessage({
      tipo: "pronto",
      blob,
      opfs,
      ext: ".mp4",
      info: {
        motor: "chip",
        hw: this.hw,
        quadros: n,
        de: sw + "x" + sh,
        para: w + "x" + h,
        codec: this.src.codec + " -> " + this.ecodec,
        som: acount,
        pausas: this.pausas,
        s: +secs.toFixed(1),
        fps: +(n / Math.max(secs, 1e-3)).toFixed(1),
      },
    });
  }
}
