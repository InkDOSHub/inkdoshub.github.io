// The container of an old Office file (compound file, OLE2): a small file system with the streams of the document.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const { bytesView, u16, u32, utf16, concat } = NS.XlsBytes;

  const FREE = 0xffffffff,
    END = 0xfffffffe;
  class CFBReader {
    constructor(buffer) {
      this.bytes = new Uint8Array(buffer);
      this.view = bytesView(this.bytes);
      if (
        this.bytes.length < 512 ||
        Array.from(this.bytes.slice(0, 8))
          .map((x) => x.toString(16).padStart(2, "0"))
          .join("") !== "d0cf11e0a1b11ae1"
      )
        throw new Error("This is not an Excel 97–2003 compound document");
      const sectorShift = u16(this.view, 30),
        miniSectorShift = u16(this.view, 32);
      if (![9, 12].includes(sectorShift) || miniSectorShift !== 6)
        throw new Error("Unsupported or malformed compound-document sector geometry");
      this.sectorSize = 2 ** sectorShift;
      this.miniSectorSize = 2 ** miniSectorShift;
      this.numFat = u32(this.view, 44);
      this.firstDir = u32(this.view, 48);
      this.miniCutoff = u32(this.view, 56);
      this.firstMiniFat = u32(this.view, 60);
      this.numMiniFat = u32(this.view, 64);
      this.firstDifat = u32(this.view, 68);
      this.numDifat = u32(this.view, 72);
      this.maxSectors = Math.ceil(Math.max(0, this.bytes.length - 512) / this.sectorSize);
      if (this.numDifat > this.maxSectors || this.numFat > this.maxSectors)
        throw new Error("Malformed compound-document allocation tables");
      const difat = [];
      for (let i = 0; i < 109; i++) {
        const x = u32(this.view, 76 + i * 4);
        if (x !== FREE && x !== END) difat.push(x);
      }
      let sid = this.firstDifat;
      const seenDifat = new Set();
      for (let n = 0; n < this.numDifat && sid !== END && sid !== FREE && !seenDifat.has(sid); n++) {
        if (sid >= this.maxSectors) throw new Error("Malformed compound-document DIFAT chain");
        seenDifat.add(sid);
        const sec = this.sector(sid),
          v = bytesView(sec),
          count = this.sectorSize / 4;
        for (let i = 0; i < count - 1; i++) {
          const x = u32(v, i * 4);
          if (x !== FREE && x !== END) difat.push(x);
        }
        sid = u32(v, (count - 1) * 4);
      }
      this.fat = [];
      for (const fsid of difat.slice(0, this.numFat)) {
        const sec = this.sector(fsid),
          v = bytesView(sec);
        for (let i = 0; i < sec.length; i += 4) this.fat.push(u32(v, i));
      }
      const dir = this.readChain(this.firstDir);
      this.entries = [];
      for (let o = 0; o + 128 <= dir.length; o += 128) {
        const e = dir.subarray(o, o + 128),
          v = bytesView(e),
          nlen = u16(v, 64);
        const name = nlen >= 2 ? utf16(e.subarray(0, Math.min(64, nlen - 2))) : "";
        this.entries.push({ name, type: e[66], start: u32(v, 116), size: u32(v, 120) });
      }
      this.miniFat = [];
      if (this.numMiniFat && this.firstMiniFat !== END && this.firstMiniFat !== FREE) {
        const m = this.readChain(this.firstMiniFat),
          v = bytesView(m);
        for (let i = 0; i + 4 <= m.length; i += 4) this.miniFat.push(u32(v, i));
      }
      const root = this.entries.find((e) => e.type === 5);
      this.miniStream = root ? this.readChain(root.start).slice(0, root.size) : new Uint8Array();
    }
    sector(id) {
      const o = (id + 1) * this.sectorSize;
      if (o < 0 || o >= this.bytes.length) return new Uint8Array();
      return this.bytes.subarray(o, o + this.sectorSize);
    }
    readChain(start) {
      const parts = [],
        seen = new Set();
      let sid = start;
      while (sid !== FREE && sid !== END && sid < this.fat.length && !seen.has(sid)) {
        seen.add(sid);
        parts.push(this.sector(sid));
        sid = this.fat[sid];
      }
      return concat(parts);
    }
    readMiniChain(start, size) {
      const parts = [],
        seen = new Set();
      let sid = start,
        total = 0;
      while (sid !== FREE && sid !== END && sid < this.miniFat.length && !seen.has(sid) && total < size) {
        seen.add(sid);
        const p = this.miniStream.subarray(sid * this.miniSectorSize, (sid + 1) * this.miniSectorSize);
        parts.push(p);
        total += p.length;
        sid = this.miniFat[sid];
      }
      return concat(parts).slice(0, size);
    }
    stream(name) {
      const e = this.entries.find((x) => x.type === 2 && x.name.toLowerCase() === String(name).toLowerCase());
      if (!e) return null;
      return e.size < this.miniCutoff ? this.readMiniChain(e.start, e.size) : this.readChain(e.start).slice(0, e.size);
    }
  }

  NS.XlsContainer = Object.freeze({ CFBReader });
})(window);
