/* chip-worker.js (VIDEO-CHIP, owner 16/12: "the graphics chip for everything graphic"): exports a segment of a video with the
   device's video chip through WebCodecs (VideoDecoder -> GPU scale on an OffscreenCanvas -> VideoEncoder H.264), instead of
   ffmpeg.wasm on the CPU. iPad 16/12: a 5 min 4K HEVC video to 720p with ffmpeg ran at ~3% per 70 s (~40 min).
   The demuxer (MP4/MOV boxes, read in pieces with FileReaderSync: never the whole file in memory), the small MP4 muxer and the
   sample entries come from InkShell's inkvideo.js (same authors, MIT); the output is built in memory (720p is ~10-20 MB/min).
   The rotation of the source (tkhd matrix: iPhone portrait videos) is kept; the sound track (AAC) is copied as it is.
   Request: {arquivo: File, ini, fim (s), som (bool), altura (shorter side; never upscales)}.
   Answers: {tipo: "progresso", parte} ... {tipo: "pronto", blob, ext, info} or {tipo: "erro", texto, codigo}: codigo
   "semchip" = WebCodecs cannot do this here (the page then uses ffmpeg). MIT, part of InkDOS Hub. */
// a file still held by a closed tab's worker (Chromium frees it some time later): wait for it, up to 60 s (CI: Continue of a 4.5 GB extraction)
async function syncHandle(fh) {
  for (let i = 0; ; i++) {
    try {
      return await fh.createSyncAccessHandle();
    } catch (e) {
      if (i >= 59 || !/NoModificationAllowed|InvalidState/.test((e && e.name) || "")) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

("use strict");
const hex2 = (n) => n.toString(16).padStart(2, "0");
const dec2 = (n) => String(n).padStart(2, "0");
function codecString(kind, c) {
  // from avcC / hvcC bytes
  if (kind === "avc") return "avc1." + hex2(c[1]) + hex2(c[2]) + hex2(c[3]);
  const space = c[1] >> 6,
    tier = (c[1] >> 5) & 1,
    prof = c[1] & 31;
  let flags = 0;
  for (let i = 0; i < 4; i++) flags |= c[2 + i] << (8 * (3 - i));
  let rev = 0;
  for (let i = 0; i < 32; i++) if (flags & (1 << i)) rev |= 1 << (31 - i);
  const cons = Array.from(c.subarray(6, 12));
  while (cons.length && !cons[cons.length - 1]) cons.pop();
  return (
    "hvc1." +
    ["", "A", "B", "C"][space] +
    prof +
    "." +
    (rev >>> 0).toString(16) +
    "." +
    (tier ? "H" : "L") +
    c[12] +
    cons.map((b) => "." + b.toString(16)).join("")
  );
}

const u32 = (b, o) => new DataView(b.buffer, b.byteOffset).getUint32(o);

/** Sample walker of one track (stbl boxes): next() -> { data, key, ts (µs, presentation), dur (track units) } */
function walker(io, fd, st, scale) {
  const one = (ty) => st[ty] && st[ty][0];
  const stsz = one("stsz"),
    uni = u32(stsz, 4),
    count = u32(stsz, 8);
  const sz = (i) => uni || u32(stsz, 12 + 4 * i);
  const stco = one("stco"),
    co64 = one("co64");
  const nch = u32(stco || co64, 4),
    chunk = (i) =>
      stco ? u32(stco, 8 + 4 * i) : Number(new DataView(co64.buffer, co64.byteOffset).getBigUint64(8 + 8 * i));
  const stsc = one("stsc"),
    nsc = u32(stsc, 4);
  const stts = one("stts"),
    nts = u32(stts, 4),
    ctts = one("ctts"),
    stss = one("stss");
  const keys = stss ? new Set(Array.from({ length: u32(stss, 4) }, (_, i) => u32(stss, 8 + 4 * i) - 1)) : null;
  // walk: chunk c, its sample k of `per`, sample index i; time runs (stts) and offsets (ctts)
  let i = 0,
    c = 0,
    sc = 0,
    per = 0,
    k = 0,
    off = 0,
    dts = 0,
    ti = 0,
    tleft = 0,
    tdelta = 0,
    ci = 0,
    cleft = 0,
    coff = 0;
  const first = nts ? u32(stts, 12) : 0;
  const next = (skip) => {
    if (i >= count) return null;
    if (k === 0) {
      if (c >= nch) return null;
      while (sc + 1 < nsc && u32(stsc, 8 + 12 * (sc + 1)) - 1 <= c) sc++;
      per = u32(stsc, 8 + 12 * sc + 4);
      off = chunk(c);
    }
    while (!tleft && ti < nts) {
      tleft = u32(stts, 8 + 8 * ti);
      tdelta = u32(stts, 12 + 8 * ti);
      ti++;
    }
    if (ctts) {
      while (!cleft && ci < u32(ctts, 4)) {
        cleft = u32(ctts, 8 + 8 * ci);
        coff = new DataView(ctts.buffer, ctts.byteOffset).getInt32(12 + 8 * ci);
        ci++;
      }
      cleft--;
    }
    const n = sz(i),
      ts = Math.round(((dts + coff) * 1e6) / scale); // skip: true, or a test of ts (no read when it says so)
    const s = {
      data: (typeof skip === "function" ? skip(ts) : skip) ? null : io.pread(fd, off, n),
      key: keys ? keys.has(i) : true,
      ts,
      dur: tdelta,
    };
    off += n;
    dts += tdelta;
    tleft--;
    i++;
    if (++k >= per) {
      k = 0;
      c++;
    }
    return s;
  };
  return { count, first, next };
}

function mp4(io, fd, size) {
  const box = (off) => {
    const b = io.pread(fd, off, 16);
    if (b.length < 8) return null;
    const d = new DataView(b.buffer);
    let n = d.getUint32(0);
    const ty = String.fromCharCode(...b.subarray(4, 8));
    let hd = 8;
    if (n === 1) {
      n = Number(d.getBigUint64(8));
      hd = 16;
    } else if (n === 0) n = size - off;
    return { n, ty, hd };
  };
  let moov = null;
  for (let off = 0, b; off < size && (b = box(off)); off += b.n) {
    if (b.n < 8) return null;
    if (b.ty === "moov") {
      if (b.n > 256 << 20) return null;
      moov = io.pread(fd, off + b.hd, b.n - b.hd);
      break;
    }
  }
  if (!moov) return null;
  const kids = (u8) => {
    const out = {},
      d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    for (let o = 0; o + 8 <= u8.length; ) {
      let n = d.getUint32(o),
        hd = 8;
      const ty = String.fromCharCode(...u8.subarray(o + 4, o + 8));
      if (n === 1) {
        n = Number(d.getBigUint64(o + 8));
        hd = 16;
      } else if (n === 0) n = u8.length - o;
      if (n < hd) break;
      (out[ty] = out[ty] || []).push(u8.subarray(o + hd, o + n));
      o += n;
    }
    return out;
  };
  const one = (m, ty) => m[ty] && m[ty][0];
  let video = null,
    audio = null;
  for (const trak of kids(moov).trak || []) {
    const tk = kids(trak),
      mdia = one(tk, "mdia");
    if (!mdia) continue;
    const tkhd = one(tk, "tkhd"),
      mo = tkhd && tkhd[0] === 1 ? 52 : 40,
      matrix = tkhd && tkhd.length >= mo + 36 ? Array.from({ length: 9 }, (_, k) => u32(tkhd, mo + 4 * k)) : null;
    const md = kids(mdia),
      hdlr = one(md, "hdlr"),
      ht = hdlr && String.fromCharCode(...hdlr.subarray(8, 12));
    if (ht !== "vide" && ht !== "soun") continue;
    const mdhd = one(md, "mdhd"),
      mv = new DataView(mdhd.buffer, mdhd.byteOffset);
    const scale = mdhd[0] === 1 ? mv.getUint32(20) : mv.getUint32(12);
    const st = kids(one(kids(one(md, "minf")), "stbl"));
    const stsd = one(st, "stsd"),
      entry = stsd.subarray(8),
      etype = String.fromCharCode(...entry.subarray(4, 8));
    if (ht === "soun") {
      if (!audio) {
        const wk = walker(io, fd, st, scale);
        audio = {
          etype,
          scale,
          stsd: stsd.slice(),
          count: wk.count,
          next: wk.next,
          walk: () => walker(io, fd, st, scale),
        };
      }
      continue;
    }
    if (video) continue;
    const kind = { avc1: "avc", avc3: "avc", hvc1: "hevc", hev1: "hevc", vp09: "vp9", vp08: "vp8", av01: "av1" }[etype];
    if (!kind) continue;
    const ex = kids(entry.subarray(8 + 78, u32(entry, 0)));
    const cfg = one(ex, { avc: "avcC", hevc: "hvcC", vp9: "vpcC", vp8: "vpcC", av1: "av1C" }[kind]);
    let codec;
    if (kind === "avc" || kind === "hevc") {
      if (!cfg) continue;
      codec = codecString(kind, cfg);
    } else if (kind === "vp8") codec = "vp8";
    else if (kind === "vp9")
      codec = cfg ? "vp09." + dec2(cfg[4]) + "." + dec2(cfg[5]) + "." + dec2(cfg[6] >> 4) : "vp09.00.10.08";
    else
      codec = cfg
        ? "av01." +
          (cfg[1] >> 5) +
          "." +
          dec2(cfg[1] & 31) +
          (cfg[2] & 0x80 ? "H" : "M") +
          "." +
          (cfg[2] & 0x40 ? (cfg[2] & 0x20 ? "12" : "10") : "08")
        : "av01.0.04M.08";
    const wk = walker(io, fd, st, scale),
      ed = new DataView(entry.buffer, entry.byteOffset);
    video = {
      walk: () => walker(io, fd, st, scale),
      matrix,
      codec,
      description: kind === "avc" || kind === "hevc" ? cfg.slice() : null,
      fps: wk.first ? scale / wk.first : 30,
      next: wk.next,
      count: wk.count,
      width: ed.getUint16(32),
      height: ed.getUint16(34),
    };
  }
  return video ? { ...video, mp4: true, audio } : null;
}
// ---- output: MP4 (ISO BMFF), own small muxer. ftyp, then an mdat with a 64-bit size patched at the end
// (pwrite), samples written as they come (one chunk per sample), moov at the end built from small tables
// (size, offset, time, key per sample: ~21 bytes per sample in memory, never the media). ----
const str = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function box(type, ...parts) {
  const n = parts.reduce((a, p) => a + p.length, 8),
    b = new Uint8Array(n);
  new DataView(b.buffer).setUint32(0, n);
  b.set(str(type), 4);
  let o = 8;
  for (const p of parts) {
    b.set(p, o);
    o += p.length;
  }
  return b;
}
const u8of = (x) =>
  (x instanceof ArrayBuffer ? new Uint8Array(x) : new Uint8Array(x.buffer, x.byteOffset, x.byteLength)).slice();
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
class Grow {
  constructor(T) {
    this.T = T;
    this.a = new T(1024);
    this.n = 0;
  }
  push(v) {
    if (this.n === this.a.length) {
      const b = new this.T(this.n * 2);
      b.set(this.a);
      this.a = b;
    }
    this.a[this.n++] = v;
  }
  get v() {
    return this.a.subarray(0, this.n);
  }
}

/** Visual sample entry (avc1/hvc1/vp09/vp08/av01) from a VideoEncoder decoderConfig ({ codec, description }). */
function sampleEntry(cfg, w, h) {
  const c = cfg.codec,
    d = cfg.description ? u8of(cfg.description) : null;
  let type, conf;
  if (/^avc[13]\./.test(c)) {
    if (!d) throw new Error("the H.264 encoder gave no avcC");
    type = "avc1";
    conf = box("avcC", d);
  } else if (/^(hvc1|hev1)\./.test(c)) {
    if (!d) throw new Error("the HEVC encoder gave no hvcC");
    type = "hvc1";
    conf = box("hvcC", d);
  } else if (c === "vp8" || c.startsWith("vp09")) {
    // vpcC v1: profile, level, bit depth | 4:2:0 (1) | range, colour unspecified (2)
    const p = c.split("."),
      vp9 = c !== "vp8";
    type = vp9 ? "vp09" : "vp08";
    conf = box(
      "vpcC",
      new Uint8Array([
        1,
        0,
        0,
        0,
        vp9 ? +p[1] : 0,
        vp9 ? +p[2] : 10,
        ((vp9 ? +p[3] : 8) << 4) | (1 << 1),
        2,
        2,
        2,
        0,
        0,
      ]),
    );
  } else if (c.startsWith("av01")) {
    type = "av01";
    if (d && d[0] === 0x81) conf = box("av1C", d);
    else {
      const p = c.split("."),
        bd = +p[3] || 8;
      conf = box(
        "av1C",
        new Uint8Array([
          0x81,
          (+p[1] << 5) | parseInt(p[2], 10),
          (/H$/.test(p[2]) ? 0x80 : 0) | (bd > 8 ? 0x40 : 0) | (bd === 12 ? 0x20 : 0) | 0x0c,
          0,
        ]),
      );
    }
  } else throw new Error(`${c}: no MP4 sample entry for it here`);
  const b = new Uint8Array(78),
    v = new DataView(b.buffer);
  v.setUint16(6, 1);
  v.setUint16(24, w);
  v.setUint16(26, h);
  v.setUint32(28, 0x480000);
  v.setUint32(32, 0x480000);
  v.setUint16(40, 1);
  v.setUint16(74, 0x18);
  v.setInt16(76, -1);
  return box(type, b, conf);
}

function mp4Mux(io, fd) {
  const ftyp = box("ftyp", str("isom"), new Uint8Array([0, 0, 2, 0]), str("isomiso2iso6mp41"));
  const put = (b) => {
    if (!io.write(fd, b)) throw new Error("write failed (disk full?)");
  };
  put(ftyp);
  const mdatAt = ftyp.length;
  put(new Uint8Array([0, 0, 0, 1, 109, 100, 97, 116, 0, 0, 0, 0, 0, 0, 0, 16]));
  let pos = mdatAt + 16;
  const tracks = [];
  return {
    /** kind 'vide' (time = presentation time) or 'soun' (time = duration; stsd = the source's stsd payload) */
    track(kind, scale, w = 0, h = 0, stsd = null) {
      const t = {
        kind,
        scale,
        w,
        h,
        stsd,
        entries: [],
        n: 0,
        size: new Grow(Uint32Array),
        off: new Grow(Float64Array),
        time: new Grow(Float64Array),
        key: new Grow(Uint8Array),
        di: new Grow(Uint8Array),
      };
      tracks.push(t);
      return t;
    },
    /** di = 1-based index of the sample entry (a new encoder after a resume may give other parameter sets) */
    sample(t, data, time, key, di = 1) {
      put(data);
      t.size.push(data.length);
      t.off.push(pos);
      t.time.push(time);
      t.key.push(key ? 1 : 0);
      t.di.push(di);
      t.n++;
      pos += data.length;
    },
    /** VIDEO-RESUME: a point to come back to (output written so far) and the cut back to it */
    mark() {
      return { pos, parts: io.count(), n: tracks.map((t) => t.n) };
    },
    cut(m) {
      pos = m.pos;
      io.cut(m.parts);
      tracks.forEach((t, k) => {
        t.n = m.n[k] || 0;
        for (const g of [t.size, t.off, t.time, t.key, t.di]) g.n = t.n;
      });
    },
    finish() {
      const sz = new Uint8Array(8);
      new DataView(sz.buffer).setBigUint64(0, BigInt(pos - mdatAt));
      if (!io.pwrite(fd, sz, mdatAt + 8)) throw new Error("pwrite of the mdat size failed");
      put(
        moov(
          tracks.filter((t) => t.n),
          pos > 0xffffffff,
        ),
      );
    },
  };
}

function moov(tracks, big) {
  const MS = 1000;
  let mdur = 0;
  const traks = tracks.map((t, idx) => {
    const n = t.n,
      size = t.size.v,
      off = t.off.v,
      key = t.key.v,
      dur = new Float64Array(n),
      cto = new Float64Array(n);
    let shift = 0;
    if (t.kind === "vide") {
      // decode times = the presentation times sorted; offsets (ctts) for reordered frames
      const pts = t.time.v,
        dts = Float64Array.from(pts).sort();
      for (let k = 0; k < n; k++) {
        cto[k] = pts[k] - dts[k];
        if (-cto[k] > shift) shift = -cto[k];
      }
      for (let k = 0; k < n; k++) {
        cto[k] += shift;
        dur[k] = k + 1 < n ? dts[k + 1] - dts[k] : n > 1 ? dur[k - 1] : Math.round(t.scale / 30);
      }
    } else dur.set(t.time.v);
    let tdur = 0;
    for (let k = 0; k < n; k++) tdur += dur[k];
    const mvdur = Math.round((tdur * MS) / t.scale);
    if (mvdur > mdur) mdur = mvdur;
    const runs = (a) => {
      const r = [];
      for (let k = 0; k < n; k++) {
        const l = r[r.length - 1];
        if (l && l[1] === a[k]) l[0]++;
        else r.push([1, a[k]]);
      }
      return r;
    };
    const pairs = (type, rs) => {
      const b = new Uint8Array(8 + 8 * rs.length),
        d = new DataView(b.buffer);
      d.setUint32(4, rs.length);
      rs.forEach(([c, v], k) => {
        d.setUint32(8 + 8 * k, c);
        d.setUint32(12 + 8 * k, v);
      });
      return box(type, b);
    };
    const list = (type, vals, w8, head = []) => {
      // version/flags 0, [head...], count, values
      const b = new Uint8Array(4 + 4 * head.length + 4 + w8 * vals.length),
        d = new DataView(b.buffer);
      let o = 4;
      for (const x of head) {
        d.setUint32(o, x);
        o += 4;
      }
      d.setUint32(o, vals.length);
      o += 4;
      for (const x of vals) {
        if (w8 === 8) d.setBigUint64(o, BigInt(x));
        else d.setUint32(o, x);
        o += w8;
      }
      return box(type, b);
    };
    const keys = [];
    for (let k = 0; k < n; k++) if (key[k]) keys.push(k + 1);
    const stsd =
      t.kind === "vide"
        ? box("stsd", new Uint8Array([0, 0, 0, 0, 0, 0, 0, t.entries.length]), ...t.entries)
        : box("stsd", t.stsd);
    const di = t.di.v,
      sc = [];
    for (let k = 0; k < n; k++) if (!k || di[k] !== di[k - 1]) sc.push([k + 1, 1, di[k]]); // one chunk per sample
    const stsc = new Uint8Array(8 + 12 * sc.length),
      scv = new DataView(stsc.buffer);
    scv.setUint32(4, sc.length);
    sc.forEach((e, k) => e.forEach((x, j) => scv.setUint32(8 + 12 * k + 4 * j, x)));
    const stbl = box(
      "stbl",
      stsd,
      pairs("stts", runs(dur)),
      ...(cto.some((x) => x) ? [pairs("ctts", runs(cto))] : []),
      ...(keys.length < n ? [list("stss", keys, 4)] : []),
      box("stsc", stsc),
      list("stsz", size, 4, [0]),
      big ? list("co64", off, 8) : list("stco", off, 4),
    );
    const vid = t.kind === "vide";
    const tk = new Uint8Array(84),
      tv = new DataView(tk.buffer);
    tv.setUint32(0, 3);
    tv.setUint32(12, idx + 1);
    tv.setUint32(20, mvdur);
    tv.setUint16(36, vid ? 0 : 0x100);
    (t.matrix || MATRIX).forEach((x, k) => tv.setUint32(40 + 4 * k, x >>> 0));
    tv.setUint32(76, t.w * 65536);
    tv.setUint32(80, t.h * 65536);
    const md = new Uint8Array(36),
      mv = new DataView(md.buffer);
    mv.setUint32(0, 0x01000000);
    mv.setUint32(20, t.scale);
    mv.setBigUint64(24, BigInt(tdur));
    mv.setUint16(32, 0x55c4);
    const hd = new Uint8Array(24);
    hd.set(str(vid ? "vide" : "soun"), 8);
    const name = str(vid ? "VideoHandler\0" : "SoundHandler\0");
    const dinf = box(
      "dinf",
      box("dref", new Uint8Array([0, 0, 0, 0, 0, 0, 0, 1]), box("url ", new Uint8Array([0, 0, 0, 1]))),
    );
    const xmhd = vid
      ? box("vmhd", new Uint8Array([0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]))
      : box("smhd", new Uint8Array(8));
    let edts = [];
    if (shift) {
      const e = new Uint8Array(20),
        ev = new DataView(e.buffer);
      ev.setUint32(4, 1);
      ev.setUint32(8, mvdur);
      ev.setInt32(12, shift);
      ev.setUint32(16, 0x10000);
      edts = [box("edts", box("elst", e))];
    }
    return box(
      "trak",
      box("tkhd", tk),
      ...edts,
      box("mdia", box("mdhd", md), box("hdlr", hd, name), box("minf", xmhd, dinf, stbl)),
    );
  });
  const mh = new Uint8Array(100),
    mv = new DataView(mh.buffer);
  mv.setUint32(12, MS);
  mv.setUint32(16, mdur);
  mv.setUint32(20, 0x10000);
  mv.setUint16(24, 0x100);
  MATRIX.forEach((x, k) => mv.setUint32(36 + 4 * k, x));
  mv.setUint32(96, tracks.length + 1);
  return box("moov", box("mvhd", mh), ...traks);
}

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

// VIDEO-JOURNAL (owner 17/12: "it must survive every kind of user error"): the output goes to this site's private disk
// (OPFS) as it is made, once: hub-arquivos/<id>.mp4 is the result itself (the Video list points to it, no second copy).
// Next to it, trabalhos/<id>.idx (22 bytes per video sample: size, offset, time, key, entry) and trabalhos/<id>.json (the
// state at the last keyframe, ~1 kB). A tab that is closed, killed or reloaded leaves these; the editor then offers
// Continue (same file chosen again, checked by name and size) or Discard. Without OPFS sync handles: in memory, as before.
const REC = 22;
async function diario(id) {
  try {
    if (!self.navigator.storage || !navigator.storage.getDirectory) return null;
    const raiz = await navigator.storage.getDirectory();
    const dT = await raiz.getDirectoryHandle("trabalhos", { create: true }),
      dA = await raiz.getDirectoryHandle("hub-arquivos", { create: true });
    const abre = async (d, nome) => {
      const fh = await d.getFileHandle(nome, { create: true });
      if (!fh.createSyncAccessHandle) throw new Error("no sync handle");
      return syncHandle(fh);
    };
    const mp = await abre(dA, id + ".mp4"),
      ix = await abre(dT, id + ".idx"),
      js = await abre(dT, id + ".json");
    if (typeof mp.getSize() !== "number") {
      for (const h of [mp, ix, js])
        try {
          h.close();
        } catch (_) {}
      return null;
    } // an old async-handle Safari
    const enc = new TextEncoder();
    return {
      mp,
      ix,
      js,
      dT,
      dA,
      lerEstado() {
        const n = js.getSize();
        if (!n) return null;
        const b = new Uint8Array(n);
        js.read(b, { at: 0 });
        try {
          return JSON.parse(new TextDecoder().decode(b));
        } catch (_) {
          return null;
        }
      },
      gravar(est) {
        mp.flush();
        ix.flush();
        const b = enc.encode(JSON.stringify(est));
        js.truncate(0);
        js.write(b, { at: 0 });
        js.flush();
      }, // data first, then the state
      fechar() {
        for (const h of [mp, ix, js])
          try {
            h.close();
          } catch (_) {}
      },
      async apagarDiario() {
        this.fechar();
        for (const x of [".idx", ".json", ".src"]) await dT.removeEntry(id + x).catch(() => {});
      },
      /** VIDEO-COPY (owner 17/12: choosing the video again after a closed tab costs more than one copy): the source is copied
          once to trabalhos/<id>.src, the export reads the copy, and Continue opens it alone; deleted at the end or on Discard. */
      async copiar(arquivo) {
        const h = await abre(dT, id + ".src");
        const rd = new FileReaderSync(),
          P = 8 << 20;
        let last = 0;
        try {
          h.truncate(0);
          for (let o = 0; o < arquivo.size; o += P) {
            const b = new Uint8Array(rd.readAsArrayBuffer(arquivo.slice(o, o + P)));
            if (h.write(b, { at: o }) !== b.length) throw new Error("write failed (disk full?)");
            const now = performance.now();
            if (now - last > 300) {
              last = now;
              postMessage({ tipo: "copia", parte: (o + b.length) / arquivo.size });
            }
          }
          h.flush();
        } finally {
          h.close();
        }
        const f = await (await dT.getFileHandle(id + ".src")).getFile();
        return new File([f], arquivo.name, { type: arquivo.type, lastModified: arquivo.lastModified });
      },
    };
  } catch (_) {
    return null;
  }
}
const b64 = (u) => {
  let s = "";
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
  return btoa(s);
};
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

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
