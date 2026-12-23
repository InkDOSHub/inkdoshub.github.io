// Video chip, one attempt: source samples -> VideoDecoder -> GPU scale -> VideoEncoder -> the MP4, from job.ponto to the end.
// When the browser takes the codecs back the attempt fails and chip-worker.js makes a new one. Loaded by chip-worker.js.

// What the page told this worker (see onmessage in chip-worker.js)
const fromPage = {
  visible: true,
  testFailure: null, // tests: what Safari does on a screen lock
};

const support = async (Codec, config) => (await Codec.isConfigSupported(config).catch(() => ({}))).supported;

class Attempt {
  constructor(job) {
    this.job = job;
    this.fail = null;
    this.encoder = null;
    this.ecfg = null;
    this.di = 0; // 1-based index of this encoder's sample entry
    this.cv = null;
    this.cx = null;
    this.lastTs = job.ponto.de;
    this.gopN = 0;
    this.ready = []; // decoded frames
    this.encoded = [];
    this.wake = null;
    this.dec = new VideoDecoder({
      output: (f) => {
        this.ready.push(f);
        this.kick();
      },
      error: (x) => this.failed(x),
    });
  }

  failed(x) {
    this.fail = this.fail || x;
    this.kick();
  }
  kick() {
    if (this.wake) {
      const r = this.wake;
      this.wake = null;
      r();
    }
  }
  idle() {
    return new Promise((r) => {
      this.wake = r;
      setTimeout(() => this.kick(), 4);
    });
  }
  close() {
    for (const f of this.ready.splice(0)) f.close();
    for (const c of [this.dec, this.encoder])
      try {
        if (c && c.state !== "closed") c.close();
      } catch (_) {}
  }

  /** The source from its last keyframe at or before the point (a table pass, no media read) */
  sourceFromPoint() {
    const { src, ponto } = this.job;
    let k0 = 0;
    const m = src.walk();
    for (let i = 0, s; (s = m.next(true)); ) {
      if (s.ts > ponto.de) break;
      if (s.key) k0 = i;
      i++;
    }
    const vw = src.walk();
    for (let i = 0; i < k0; i++) vw.next(true);
    return vw;
  }

  async chooseEncoder() {
    const job = this.job,
      { w, h, fps } = job;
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
        if (await support(VideoEncoder, t)) {
          job.ecfgC = t;
          job.hw = acc === "prefer-hardware" ? "chip" : "any";
          break;
        }
      }
      if (job.ecfgC) break;
    }
    if (!job.ecfgC) throw semchip("H.264 " + w + "x" + h + ": this browser cannot encode it");
    job.ecodec = job.ecfgC.codec;
  }

  async startEncoder() {
    const job = this.job;
    if (!job.ecfgC) await this.chooseEncoder();
    this.encoder = new VideoEncoder({
      output: (ch, m) => {
        this.encoded.push(ch);
        if (m && m.decoderConfig && !this.ecfg) this.ecfg = m.decoderConfig;
      },
      error: (x) => this.failed(x),
    });
    this.encoder.configure(job.ecfgC);
    if (!job.vt) {
      job.vt = job.mux.track("vide", 90000, job.w, job.h);
      job.vt.matrix = job.src.matrix;
    }
  }

  /** One decoded frame: scaled and given to the encoder */
  async encodeFrame(f) {
    const job = this.job;
    if (f.timestamp < job.ponto.de || f.timestamp < job.I || f.timestamp >= job.F) {
      f.close();
      return;
    }
    if (!job.w) job.setSize(f);
    if (!this.encoder) await this.startEncoder();
    // always through an OffscreenCanvas (GPU): scales, and turns a 10-bit HDR frame (iPhone HEVC) into the 8-bit H.264 input
    if (!this.cv) {
      this.cv = new OffscreenCanvas(job.w, job.h);
      this.cx = this.cv.getContext("2d", { alpha: false });
    }
    this.cx.drawImage(f, 0, 0, job.w, job.h);
    const g = new VideoFrame(this.cv, {
      timestamp: f.timestamp - job.I,
      ...(f.duration != null ? { duration: f.duration } : {}),
    });
    this.lastTs = f.timestamp;
    this.encoder.encode(g, { keyFrame: this.gopN++ % job.gop === 0 }); // the first frame of each attempt is a keyframe
    g.close();
    f.close();
  }

  /** This encoder's sample entry: the same as an earlier one when the parameter sets match */
  findEntry() {
    const { ecodec, w, h, vt } = this.job;
    const e = sampleEntry({ codec: ecodec, ...(this.ecfg || {}) }, w, h);
    this.di = vt.entries.findIndex((x) => x.length === e.length && x.every((v, k) => v === e[k])) + 1;
    if (!this.di) {
      vt.entries.push(e);
      this.di = vt.entries.length;
    }
  }

  async drain() {
    while (this.ready.length) await this.encodeFrame(this.ready.shift());
    while (this.encoded.length) {
      const ch = this.encoded.shift(),
        b = new Uint8Array(ch.byteLength);
      ch.copyTo(b);
      if (!this.di) this.findEntry();
      this.job.writeSample(ch, b, this.di);
    }
  }

  /** Waits while the chip has enough to do */
  async waitForChip() {
    let espera = performance.now();
    while (!this.fail && (this.dec.decodeQueueSize > 6 || (this.encoder && this.encoder.encodeQueueSize > 6))) {
      await this.idle();
      await this.drain();
      if (!fromPage.visible) espera = performance.now();
      else if (performance.now() - espera > 20000) throw new Error("the video chip stopped answering");
    }
  }

  async run() {
    const job = this.job;
    try {
      this.dec.configure(job.dcfg);
      const vw = this.sourceFromPoint();
      let last = 0;
      for (let s; (s = vw.next()); ) {
        if (fromPage.testFailure) {
          const x = fromPage.testFailure;
          fromPage.testFailure = null;
          throw new Error(x);
        }
        if (this.fail) throw this.fail;
        if (s.ts > job.F + 2e6 && s.key) break; // well past the end (B-frames: a margin, up to the next keyframe)
        this.dec.decode(new EncodedVideoChunk({ type: s.key ? "key" : "delta", timestamp: s.ts, data: s.data }));
        await this.drain();
        await this.waitForChip();
        const now = performance.now();
        if (now - last > 500) {
          last = now;
          postMessage({ tipo: "progresso", parte: job.partAt(this.lastTs) });
        }
      }
      await this.dec.flush();
      await this.drain();
      if (this.encoder) {
        await this.encoder.flush();
        await this.drain();
      }
      if (this.fail) throw this.fail;
    } finally {
      this.close();
    }
  }
}
