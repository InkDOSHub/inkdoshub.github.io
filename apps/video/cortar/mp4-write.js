// Video chip, writing: the MP4 of the result, sample by sample.
// Loaded by chip-worker.js. The muxer comes from InkShell's inkvideo.js (same authors, MIT).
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
