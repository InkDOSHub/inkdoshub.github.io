// Numbers and text as an old Word file (.doc) stores them, and the container of the file: a small disk with sectors and named
// streams ("compound file").
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Documents = global.InkDOS2Documents || {});

  const FREE = 0xffffffff,
    END = 0xfffffffe,
    FAT = 0xfffffffd,
    DIF = 0xfffffffc;
  const MAX_BYTES = Infinity,
    MAX_CHAIN = Infinity,
    MAX_STREAM = Infinity,
    MAX_PIECES = Infinity,
    MAX_FKP_RUNS = Infinity;
  function asBytes(input) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (input && input.buffer instanceof ArrayBuffer)
      return new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    throw new Error("Legacy DOC input is not a byte buffer.");
  }
  function dv(b) {
    return new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  function u16(b, o) {
    if (o < 0 || o + 2 > b.length) throw new Error("Legacy DOC structure is truncated.");
    return dv(b).getUint16(o, true);
  }
  function i16(b, o) {
    if (o < 0 || o + 2 > b.length) throw new Error("Legacy DOC structure is truncated.");
    return dv(b).getInt16(o, true);
  }
  function i32(b, o) {
    if (o < 0 || o + 4 > b.length) throw new Error("Legacy DOC structure is truncated.");
    return dv(b).getInt32(o, true);
  }
  function u32(b, o) {
    if (o < 0 || o + 4 > b.length) throw new Error("Legacy DOC structure is truncated.");
    return dv(b).getUint32(o, true);
  }
  function concat(parts, total) {
    const n = total == null ? parts.reduce((s, p) => s + p.length, 0) : total;
    if (n > MAX_STREAM) throw new Error("Legacy DOC stream exceeds the prototype safety limit.");
    const out = new Uint8Array(n);
    let at = 0;
    for (const p of parts) {
      if (at >= n) break;
      const take = Math.min(p.length, n - at);
      out.set(p.subarray(0, take), at);
      at += take;
    }
    return out;
  }
  function utf16le(bytes) {
    try {
      return new TextDecoder("utf-16le", { fatal: false }).decode(bytes);
    } catch (_) {
      let s = "";
      for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8));
      return s;
    }
  }
  const CP1252 = {
    0x80: 0x20ac,
    0x82: 0x201a,
    0x83: 0x0192,
    0x84: 0x201e,
    0x85: 0x2026,
    0x86: 0x2020,
    0x87: 0x2021,
    0x88: 0x02c6,
    0x89: 0x2030,
    0x8a: 0x0160,
    0x8b: 0x2039,
    0x8c: 0x0152,
    0x8e: 0x017d,
    0x91: 0x2018,
    0x92: 0x2019,
    0x93: 0x201c,
    0x94: 0x201d,
    0x95: 0x2022,
    0x96: 0x2013,
    0x97: 0x2014,
    0x98: 0x02dc,
    0x99: 0x2122,
    0x9a: 0x0161,
    0x9b: 0x203a,
    0x9c: 0x0153,
    0x9e: 0x017e,
    0x9f: 0x0178,
  };
  function cp1252(bytes) {
    try {
      return new TextDecoder("windows-1252", { fatal: false }).decode(bytes);
    } catch (_) {
      let s = "";
      for (const c of bytes) s += String.fromCodePoint(CP1252[c] || c);
      return s;
    }
  }
  function esc(s) {
    return String(s)
      .replace(/[\x00-\x08\x0C\x0E-\x1F]/g, "")
      .replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }
  function cssSafeFont(s) {
    return String(s || "")
      .replace(/[<>;{}]/g, "")
      .trim()
      .slice(0, 120);
  }
  class CompoundReader {
    constructor(input) {
      this.bytes = asBytes(input);
      if (this.bytes.length < 512) throw new Error("Invalid OLE compound file: header is truncated.");
      if (this.bytes.length > MAX_BYTES) throw new Error("Legacy DOC exceeds the 96 MB prototype limit.");
      const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
      if (!sig.every((v, i) => this.bytes[i] === v)) throw new Error("Invalid OLE compound file signature.");
      if (u16(this.bytes, 0x1c) !== 0xfffe) throw new Error("Unsupported OLE byte order.");
      const shift = u16(this.bytes, 0x1e),
        miniShift = u16(this.bytes, 0x20);
      if (shift !== 9 && shift !== 12) throw new Error("Unsupported OLE sector size.");
      if (miniShift !== 6) throw new Error("Unsupported OLE mini-sector size.");
      this.sectorSize = 1 << shift;
      this.miniSectorSize = 1 << miniShift;
      this.maxSectors = Math.floor(this.bytes.length / this.sectorSize) - 1;
      if (this.maxSectors < 1) throw new Error("Invalid OLE compound file geometry.");
      this.miniCutoff = u32(this.bytes, 0x38);
      if (this.miniCutoff < 512 || this.miniCutoff > 65536) throw new Error("Unsupported OLE mini-stream cutoff.");
      const fatCount = u32(this.bytes, 0x2c);
      if (fatCount > this.maxSectors) throw new Error("Malformed OLE FAT count.");
      const difat = [];
      for (let i = 0; i < 109; i++) {
        const sid = u32(this.bytes, 0x4c + i * 4);
        if (sid !== FREE && sid !== END) difat.push(sid);
      }
      let dsid = u32(this.bytes, 0x44),
        dcount = u32(this.bytes, 0x48),
        seen = new Set();
      while (dcount-- && dsid !== END && dsid !== FREE) {
        if (dsid >= this.maxSectors || seen.has(dsid)) throw new Error("Malformed OLE DIFAT chain.");
        seen.add(dsid);
        const sec = this.sector(dsid);
        for (let i = 0; i < this.sectorSize / 4 - 1; i++) {
          const sid = u32(sec, i * 4);
          if (sid !== FREE && sid !== END) difat.push(sid);
        }
        dsid = u32(sec, sec.length - 4);
      }
      if (difat.length < fatCount) throw new Error("Malformed OLE DIFAT table.");
      this.fat = [];
      for (const sid of difat.slice(0, fatCount)) {
        if (sid >= this.maxSectors) throw new Error("Malformed OLE FAT sector reference.");
        const sec = this.sector(sid);
        for (let i = 0; i < sec.length; i += 4) this.fat.push(u32(sec, i));
      }
      const dirStart = u32(this.bytes, 0x30),
        dir = this.readFatChain(dirStart, null, "directory");
      this.entries = [];
      for (let o = 0; o + 128 <= dir.length; o += 128) {
        const e = dir.subarray(o, o + 128),
          nameLen = u16(e, 64),
          type = e[66];
        if (nameLen < 2 || nameLen > 64 || nameLen % 2) continue;
        const name = utf16le(e.subarray(0, nameLen - 2));
        const high = u32(e, 124),
          low = u32(e, 120);
        if (high !== 0) continue;
        this.entries.push({
          name,
          type,
          start: u32(e, 116),
          size: low,
          left: u32(e, 68),
          right: u32(e, 72),
          child: u32(e, 76),
        });
      }
      const miniCount = u32(this.bytes, 0x40),
        miniStart = u32(this.bytes, 0x3c);
      this.miniFat = [];
      if (miniCount && miniStart !== END && miniStart !== FREE) {
        const raw = this.readFatChain(miniStart, Math.min(MAX_STREAM, miniCount * this.sectorSize), "miniFAT");
        for (let i = 0; i + 4 <= raw.length; i += 4) this.miniFat.push(u32(raw, i));
      }
      const root = this.entries.find((e) => e.type === 5);
      this.miniStream =
        root && root.start !== END && root.start !== FREE
          ? this.readFatChain(root.start, root.size, "root mini-stream")
          : new Uint8Array();
    }
    sector(sid) {
      if (!Number.isInteger(sid) || sid < 0 || sid >= this.maxSectors)
        throw new Error("OLE sector reference is outside the file.");
      const o = (sid + 1) * this.sectorSize;
      if (o + this.sectorSize > this.bytes.length) throw new Error("OLE sector is truncated.");
      return this.bytes.subarray(o, o + this.sectorSize);
    }
    readFatChain(start, size, label) {
      if (start === END || start === FREE) return new Uint8Array();
      const parts = [],
        seen = new Set();
      let sid = start,
        steps = 0,
        total = 0;
      while (sid !== END && sid !== FREE) {
        if (
          sid === FAT ||
          sid === DIF ||
          sid >= this.fat.length ||
          sid >= this.maxSectors ||
          seen.has(sid) ||
          steps++ > MAX_CHAIN
        )
          throw new Error("Malformed OLE " + (label || "stream") + " chain.");
        seen.add(sid);
        const sec = this.sector(sid);
        parts.push(sec);
        total += sec.length;
        if (total > MAX_STREAM) throw new Error("OLE stream exceeds prototype safety limit.");
        if (size != null && total >= size) break;
        sid = this.fat[sid];
      }
      return concat(parts, size == null ? total : Math.min(size, total));
    }
    readMiniChain(start, size) {
      if (size > MAX_STREAM) throw new Error("OLE mini-stream exceeds prototype safety limit.");
      const parts = [],
        seen = new Set();
      let sid = start,
        total = 0,
        steps = 0;
      while (total < size && sid !== END && sid !== FREE) {
        if (sid >= this.miniFat.length || seen.has(sid) || steps++ > MAX_CHAIN)
          throw new Error("Malformed OLE mini-stream chain.");
        seen.add(sid);
        const o = sid * this.miniSectorSize;
        if (o >= this.miniStream.length) throw new Error("OLE mini-stream reference is outside the root stream.");
        const p = this.miniStream.subarray(o, Math.min(o + this.miniSectorSize, this.miniStream.length));
        parts.push(p);
        total += p.length;
        sid = this.miniFat[sid];
      }
      if (total < size) throw new Error("OLE mini-stream is truncated.");
      return concat(parts, size);
    }
    stream(name) {
      const want = String(name).toLowerCase(),
        match = (x) =>
          x &&
          x.type === 2 &&
          x.name.toLowerCase() ===
            want; /* Prefer the root storage's own stream: embedded objects (ObjectPool) carry their own WordDocument and 1Table */
      const top = [],
        seen = new Set(),
        walk = (i) => {
          if (i >= this.entries.length || seen.has(i)) return;
          seen.add(i);
          const x = this.entries[i];
          top.push(x);
          walk(x.left);
          walk(x.right);
        };
      if (this.entries[0]) walk(this.entries[0].child);
      const e = top.find(match) || this.entries.find(match);
      if (!e) return null;
      if (e.size > MAX_STREAM) throw new Error("Legacy DOC stream is too large.");
      if (e.size === 0) return new Uint8Array();
      if (e.size < this.miniCutoff && this.miniFat.length) return this.readMiniChain(e.start, e.size);
      return this.readFatChain(e.start, e.size, e.name);
    }
  }
  function parseCompound(input) {
    return new CompoundReader(input);
  }

  NS.LegacyDocContainer = Object.freeze({
    asBytes,
    u16,
    u32,
    MAX_PIECES,
    cp1252,
    utf16le,
    cssSafeFont,
    MAX_FKP_RUNS,
    i16,
    esc,
    concat,
    i32,
    parseCompound,
  });
})(globalThis);
