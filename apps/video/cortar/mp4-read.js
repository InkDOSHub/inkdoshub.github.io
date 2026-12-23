// Video chip, reading: the boxes of an MP4/MOV file and its samples one by one, never the whole file in memory.
// Loaded by chip-worker.js. The demuxer comes from InkShell's inkvideo.js (same authors, MIT).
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
