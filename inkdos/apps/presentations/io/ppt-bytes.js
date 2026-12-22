// Numbers and text as an old PowerPoint file (.ppt) stores them, and the container of the file: a small disk with sectors and
// named streams ("compound file").
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});

  const FREE = 0xffffffff,
    END = 0xfffffffe,
    MAX_BYTES = Infinity,
    MAX_SLIDES = Infinity,
    MAX_RECORDS = Infinity,
    MAX_PICTURE_BYTES = Infinity;
  function view(bytes) {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  function u16(bytes, o) {
    return view(bytes).getUint16(o, true);
  }
  function i16(bytes, o) {
    return view(bytes).getInt16(o, true);
  }
  function u32(bytes, o) {
    return view(bytes).getUint32(o, true);
  }
  function concat(parts) {
    const n = parts.reduce((a, p) => a + p.length, 0),
      out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
  function utf16(bytes) {
    try {
      return new TextDecoder("utf-16le").decode(bytes);
    } catch (_) {
      let s = "";
      for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(u16(bytes, i));
      return s;
    }
  }
  function ansi(bytes) {
    try {
      return new TextDecoder("windows-1252").decode(bytes);
    } catch (_) {
      return Array.from(bytes, (b) => String.fromCharCode(b)).join("");
    }
  }
  function clean(s) {
    return String(s || "")
      .replace(/\u0000/g, "")
      .replace(/\r\n?/g, "\n")
      .replace(/\u000b/g, "\n")
      .trim();
  }
  class CompoundReader {
    constructor(buffer) {
      this.bytes = new Uint8Array(buffer);
      if (this.bytes.length < 512 || this.bytes.length > MAX_BYTES) throw new Error("Legacy PPT size is unsupported.");
      const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
      if (!sig.every((v, i) => this.bytes[i] === v))
        throw new Error("The selected .ppt is not a valid OLE PowerPoint file.");
      this.sectorSize = 2 ** u16(this.bytes, 30);
      this.miniSectorSize = 2 ** u16(this.bytes, 32);
      if (![512, 4096].includes(this.sectorSize) || this.miniSectorSize !== 64)
        throw new Error("Unsupported legacy PPT compound-file geometry.");
      this.maxSectors = Math.max(0, Math.floor(this.bytes.length / this.sectorSize) - 1);
      this.miniCutoff = u32(this.bytes, 56);
      const fatCount = u32(this.bytes, 44);
      if (fatCount > this.maxSectors) throw new Error("Malformed legacy PPT FAT.");
      const difat = [];
      for (let i = 0; i < 109; i++) {
        const s = u32(this.bytes, 76 + i * 4);
        if (s !== FREE && s !== END) difat.push(s);
      }
      let sid = u32(this.bytes, 68),
        remaining = u32(this.bytes, 72),
        seen = new Set();
      while (remaining-- && sid !== FREE && sid !== END && !seen.has(sid)) {
        if (sid >= this.maxSectors) throw new Error("Malformed legacy PPT DIFAT.");
        seen.add(sid);
        const sec = this.sector(sid);
        for (let i = 0; i < this.sectorSize / 4 - 1; i++) {
          const s = u32(sec, i * 4);
          if (s !== FREE && s !== END) difat.push(s);
        }
        sid = u32(sec, sec.length - 4);
      }
      this.fat = [];
      for (const fatSid of difat.slice(0, fatCount)) {
        const sec = this.sector(fatSid);
        for (let i = 0; i + 4 <= sec.length; i += 4) this.fat.push(u32(sec, i));
      }
      const dir = this.readFatChain(u32(this.bytes, 48));
      this.entries = [];
      for (let o = 0; o + 128 <= dir.length; o += 128) {
        const e = dir.subarray(o, o + 128),
          nameLength = u16(e, 64),
          name = nameLength >= 2 ? utf16(e.subarray(0, Math.min(64, nameLength - 2))) : "";
        this.entries.push({ name, type: e[66], start: u32(e, 116), size: u32(e, 120) });
      }
      this.miniFat = [];
      const miniCount = u32(this.bytes, 64),
        miniStart = u32(this.bytes, 60);
      if (miniCount && miniStart !== FREE && miniStart !== END) {
        const m = this.readFatChain(miniStart);
        for (let i = 0; i + 4 <= m.length; i += 4) this.miniFat.push(u32(m, i));
      }
      const root = this.entries.find((e) => e.type === 5);
      this.miniStream = root ? this.readFatChain(root.start).subarray(0, root.size) : new Uint8Array();
    }
    sector(id) {
      if (id >= this.maxSectors) return new Uint8Array();
      const o = (id + 1) * this.sectorSize;
      return this.bytes.subarray(o, Math.min(o + this.sectorSize, this.bytes.length));
    }
    readFatChain(start) {
      const out = [],
        seen = new Set();
      let sid = start;
      while (sid !== FREE && sid !== END && sid < this.fat.length && !seen.has(sid) && out.length <= this.maxSectors) {
        seen.add(sid);
        out.push(this.sector(sid));
        sid = this.fat[sid];
      }
      return concat(out);
    }
    readMiniChain(start, size) {
      const out = [],
        seen = new Set();
      let sid = start;
      while (
        sid !== FREE &&
        sid !== END &&
        sid < this.miniFat.length &&
        !seen.has(sid) &&
        out.length * this.miniSectorSize < size
      ) {
        seen.add(sid);
        out.push(this.miniStream.subarray(sid * this.miniSectorSize, (sid + 1) * this.miniSectorSize));
        sid = this.miniFat[sid];
      }
      return concat(out).subarray(0, size);
    }
    stream(name) {
      const e = this.entries.find((x) => x.type === 2 && x.name.toLowerCase() === name.toLowerCase());
      if (!e || e.size > MAX_BYTES) return null;
      return e.size < this.miniCutoff
        ? this.readMiniChain(e.start, e.size)
        : this.readFatChain(e.start).subarray(0, e.size);
    }
    // Every stream with this name (a PowerPoint 95/97 dual-format file has one at the root and one in PP97_DUALSTORAGE).
    streams(name) {
      return this.entries
        .filter((x) => x.type === 2 && x.name.toLowerCase() === name.toLowerCase() && x.size <= MAX_BYTES)
        .map((e) =>
          e.size < this.miniCutoff
            ? this.readMiniChain(e.start, e.size)
            : this.readFatChain(e.start).subarray(0, e.size),
        );
    }
  }

  NS.PptBytes = Object.freeze({
    MAX_RECORDS,
    u16,
    u32,
    clean,
    utf16,
    ansi,
    i16,
    MAX_PICTURE_BYTES,
    concat,
    CompoundReader,
    MAX_SLIDES,
  });
})(globalThis);
