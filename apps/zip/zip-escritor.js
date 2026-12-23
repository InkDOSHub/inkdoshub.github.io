/* zip-escritor.js (ZIP-RESUME, owner 17/12: "a heavy zip must survive a closed tab"): writes a .zip on the private
   disk (OPFS zip/<nome>) with the browser's own deflate (CompressionStream), measured ~8x faster than 7-Zip's zip in
   WebAssembly at about the same size (13.9 MB of text: 0.39 s, 26.7% vs 3.3 s, 25.4%, Chromium). ZIP64 when needed,
   UTF-8 names, data descriptors. Media that is already compressed (video, photos, archives) is stored, not deflated.
   Resumable: every finished entry is appended to trabalhos/<id>.idx (one JSON line); a stored file also saves a point
   every 64 MB (offset + CRC so far) in trabalhos/<id>.json, so Continue redoes at most 64 MB of it (a deflated file is
   redone from its start). The sources are copied once to trabalhos/<id>.in/<k> when there is room, so Continue needs
   no new pick; the copies are deleted at the end.
   Request {id, itens: [{caminho, arq}], nome, nivel, copiar, retomar}; answers {estado, p}, {copia, p}, {fim, nome, tam, erro}.
   MIT, part of InkDOS Hub. */
"use strict";
const GUARDA =
  /\.(mp4|m4v|mov|mkv|webm|avi|jpe?g|png|heic|heif|webp|gif|avif|mp3|m4a|aac|ogg|opus|flac|zip|7z|rar|gz|tgz|bz2|xz|zst|ipa|apk|dmg|pdf|docx|xlsx|pptx|pages|numbers|key)$/i;
const P64 = 64 << 20;
const T = new Int32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  T[i] = c;
}
function crc32(c, b) {
  for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8);
  return c;
} // c starts at -1; final = ~c >>> 0
function dosData(ms) {
  const d = new Date(ms || Date.now());
  const y = Math.max(1980, d.getFullYear());
  return {
    t: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    d: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}
const enc = new TextEncoder();
const M32 = 0xffffffff;

async function dir(nome) {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(nome, { create: true });
}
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
async function abre(d, nome) {
  return syncHandle(await d.getFileHandle(nome, { create: true }));
}
function estado(t, p) {
  postMessage({ estado: t, p });
}
function megas(n) {
  return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(n < 104857600 ? 1 : 0) + " MB";
}

function localHeader(e) {
  const nome = enc.encode(e.caminho),
    z = e.z64,
    x = z ? 20 : 0,
    b = new Uint8Array(30 + nome.length + x),
    v = new DataView(b.buffer);
  v.setUint32(0, 0x04034b50, true);
  v.setUint16(4, z ? 45 : 20, true);
  v.setUint16(6, 0x0808, true);
  v.setUint16(8, e.metodo, true);
  v.setUint16(10, e.dt.t, true);
  v.setUint16(12, e.dt.d, true);
  if (z) {
    v.setUint32(18, M32, true);
    v.setUint32(22, M32, true);
  }
  v.setUint16(26, nome.length, true);
  v.setUint16(28, x, true);
  b.set(nome, 30);
  if (z) {
    v.setUint16(30 + nome.length, 1, true);
    v.setUint16(32 + nome.length, 16, true);
  } // sizes in the data descriptor
  return b;
}
function descritor(e) {
  const b = new Uint8Array(e.z64 ? 24 : 16),
    v = new DataView(b.buffer);
  v.setUint32(0, 0x08074b50, true);
  v.setUint32(4, e.crc, true);
  if (e.z64) {
    v.setBigUint64(8, BigInt(e.csize), true);
    v.setBigUint64(16, BigInt(e.usize), true);
  } else {
    v.setUint32(8, e.csize, true);
    v.setUint32(12, e.usize, true);
  }
  return b;
}
function central(l) {
  const partes = [];
  for (const e of l) {
    const nome = enc.encode(e.caminho),
      big = [];
    if (e.usize >= M32 || e.z64) big.push(e.usize);
    if (e.csize >= M32 || e.z64) big.push(e.csize);
    if (e.off >= M32) big.push(e.off);
    const x = big.length ? 4 + 8 * big.length : 0,
      b = new Uint8Array(46 + nome.length + x),
      v = new DataView(b.buffer);
    v.setUint32(0, 0x02014b50, true);
    v.setUint16(4, 45, true);
    v.setUint16(6, big.length || e.z64 ? 45 : 20, true);
    v.setUint16(8, 0x0808, true);
    v.setUint16(10, e.metodo, true);
    v.setUint16(12, e.dt.t, true);
    v.setUint16(14, e.dt.d, true);
    v.setUint32(16, e.crc, true);
    v.setUint32(20, e.csize >= M32 || e.z64 ? M32 : e.csize, true);
    v.setUint32(24, e.usize >= M32 || e.z64 ? M32 : e.usize, true);
    v.setUint16(28, nome.length, true);
    v.setUint16(30, x, true);
    v.setUint32(42, e.off >= M32 ? M32 : e.off, true);
    b.set(nome, 46);
    if (x) {
      let o = 46 + nome.length;
      v.setUint16(o, 1, true);
      v.setUint16(o + 2, 8 * big.length, true);
      o += 4;
      for (const n of big) {
        v.setBigUint64(o, BigInt(n), true);
        o += 8;
      }
    }
    partes.push(b);
  }
  return partes;
}
function fimDoZip(n, cdOff, cdTam) {
  const z = n >= 0xffff || cdOff >= M32 || cdTam >= M32,
    partes = [];
  if (z) {
    const r = new Uint8Array(56),
      v = new DataView(r.buffer);
    v.setUint32(0, 0x06064b50, true);
    v.setBigUint64(4, 44n, true);
    v.setUint16(12, 45, true);
    v.setUint16(14, 45, true);
    v.setBigUint64(24, BigInt(n), true);
    v.setBigUint64(32, BigInt(n), true);
    v.setBigUint64(40, BigInt(cdTam), true);
    v.setBigUint64(48, BigInt(cdOff), true);
    const l = new Uint8Array(20),
      lv = new DataView(l.buffer);
    lv.setUint32(0, 0x07064b50, true);
    lv.setBigUint64(8, BigInt(cdOff + cdTam), true);
    lv.setUint32(16, 1, true);
    partes.push(r, l);
  }
  const e = new Uint8Array(22),
    v = new DataView(e.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, z ? 0xffff : n, true);
  v.setUint16(10, z ? 0xffff : n, true);
  v.setUint32(12, z ? M32 : cdTam, true);
  v.setUint32(16, z ? M32 : cdOff, true);
  partes.push(e);
  return partes;
}

const readAll = (h) => {
  const n = h.getSize(),
    b = new Uint8Array(n);
  if (n) h.read(b, { at: 0 });
  return new TextDecoder().decode(b);
};

// The two journal files of a job: .idx (finished entries, one JSON line each) and .json (the state).
class Journal {
  constructor(out, idx, js, base) {
    Object.assign(this, { out, idx, js, base, lines: [], idxPos: 0, savedAt: 0 });
  }
  // a safe point: the archive bytes first, then the finished entries, then the state (never an entry before its bytes)
  save(extra) {
    this.out.flush();
    if (this.lines.length) {
      const l = enc.encode(this.lines.join(""));
      this.idx.write(l, { at: this.idxPos });
      this.idxPos += l.length;
      this.lines = [];
      this.idx.flush();
    }
    const b = enc.encode(JSON.stringify(Object.assign({}, this.base, extra, { quando: Date.now() })));
    this.js.truncate(0);
    this.js.write(b, { at: 0 });
    this.js.flush();
    this.savedAt = performance.now();
  }
  // done entries (a torn last line is ignored)
  finishedEntries() {
    const done = [];
    for (const l of readAll(this.idx).split("\n")) {
      try {
        const e = JSON.parse(l);
        if (e && e.caminho) done.push(e);
      } catch (_) {}
    }
    return done;
  }
  state() {
    try {
      return JSON.parse(readAll(this.js));
    } catch (_) {
      return {};
    }
  }
  cutTornLine() {
    const txt = readAll(this.idx),
      cut = enc.encode(txt.slice(0, txt.lastIndexOf("\n") + 1)).length;
    this.idx.truncate(cut);
    this.idxPos = cut;
  }
}

// the sources: a copy each, once, when there is room (Continue then needs no new pick)
async function copySources(dT, id, itens) {
  const dIn = await dT.getDirectoryHandle(id + ".in", { create: true }),
    rd = new FileReaderSync();
  let total = 0,
    feito = 0,
    last = 0;
  for (const i of itens) total += i.arq.size;
  const copias = [];
  for (let k = 0; k < itens.length; k++) {
    const h = await abre(dIn, String(k)),
      a = itens[k].arq;
    try {
      h.truncate(0);
      for (let o = 0; o < a.size; o += 8 << 20) {
        const b = new Uint8Array(rd.readAsArrayBuffer(a.slice(o, o + (8 << 20))));
        if (h.write(b, { at: o }) !== b.length) throw new Error("write failed (disk full?)");
        feito += b.length;
        const now = performance.now();
        if (now - last > 300) {
          last = now;
          postMessage({ copia: true, p: feito / total });
        }
      }
      h.flush();
    } finally {
      h.close();
    }
    const f = await (await dIn.getFileHandle(String(k))).getFile();
    copias.push({
      caminho: itens[k].caminho,
      arq: new File([f], a.name, { type: a.type, lastModified: a.lastModified }),
    });
  }
  return copias;
}

// the list of entries, once (Continue rebuilds the sources from it)
function writeSourceList(lh, itens) {
  const b = enc.encode(
    JSON.stringify(
      itens.map((i) => ({
        caminho: i.caminho,
        tamanho: i.arq.size,
        tipo: i.arq.type,
        nome: i.arq.name,
        data: i.arq.lastModified,
      })),
    ),
  );
  lh.truncate(0);
  lh.write(b, { at: 0 });
  lh.flush();
}

const writeAt = (out, b, at) => {
  if (out.write(b, { at }) !== b.length) throw new Error("write failed (disk full?)");
};

// Bytes read so far, shown at most every 0.3 s.
class Progress {
  constructor(total) {
    Object.assign(this, { total, done: 0, last: 0 });
  }
  add(n) {
    this.done += n;
    const now = performance.now();
    if (now - this.last > 300) {
      this.last = now;
      estado("Compressing: " + megas(this.done) + " of " + megas(this.total), this.total ? this.done / this.total : 0);
    }
  }
  share(whenEmpty) {
    return this.total ? this.done / this.total : whenEmpty;
  }
}

// Writes the bytes of one stored entry, from byte de on, with a safe point every 64 MB.
// Returns { crc, csize, at }: at is the end of what was written.
function storeBytes(job, a, k, { off, crc, de, at }) {
  const { out, journal, progress, rd } = job;
  let csize = de,
    ultimoPonto = de;
  for (let o = de; o < a.size; o += 8 << 20) {
    const b = new Uint8Array(rd.readAsArrayBuffer(a.slice(o, o + (8 << 20))));
    crc = crc32(crc, b);
    writeAt(out, b, at);
    at += b.length;
    csize += b.length;
    progress.add(b.length);
    if (o + b.length - ultimoPonto >= P64 && o + b.length < a.size) {
      ultimoPonto = o + b.length;
      out.truncate(at);
      journal.save({ k, parte: progress.done / progress.total, meio: { k, off, crc, de: o + b.length } });
    }
  }
  return { crc, csize, at };
}

async function deflateBytes(job, a, at) {
  const { out, progress, rd } = job;
  let crc = -1,
    csize = 0;
  const cs = new CompressionStream("deflate-raw"),
    wr = cs.writable.getWriter(),
    rr = cs.readable.getReader();
  const lendo = (async () => {
    for (;;) {
      const x = await rr.read();
      if (x.done) break;
      writeAt(out, x.value, at);
      at += x.value.length;
      csize += x.value.length;
    }
  })();
  for (let o = 0; o < a.size; o += 4 << 20) {
    const b = new Uint8Array(rd.readAsArrayBuffer(a.slice(o, o + (4 << 20))));
    crc = crc32(crc, b);
    await wr.write(b);
    progress.add(b.length);
  }
  await wr.close();
  await lendo;
  return { crc, csize, at };
}

// Writes entry k at pos (meio: the 64 MB point where a stored file stopped) and returns its journal line.
async function writeEntry(job, it, k, pos, meio) {
  const a = it.arq;
  const e = {
    caminho: it.caminho,
    usize: a.size,
    dt: dosData(a.lastModified),
    metodo: job.nivel === "0" || GUARDA.test(it.caminho) ? 0 : 8,
    z64: a.size >= M32 - (64 << 20),
  };
  const hdr = localHeader(e);
  let off = pos,
    crc = -1,
    de = 0;
  if (meio && e.metodo === 0) {
    off = meio.off;
    crc = meio.crc;
    de = meio.de;
  } else writeAt(job.out, hdr, off);
  const at = off + hdr.length + de;
  const body = e.metodo === 0 ? storeBytes(job, a, k, { off, crc, de, at }) : await deflateBytes(job, a, at);
  e.crc = ~body.crc >>> 0;
  e.csize = body.csize;
  e.off = off;
  const dd = descritor(e);
  writeAt(job.out, dd, body.at);
  e.fim = body.at + dd.length;
  job.out.truncate(e.fim);
  return e;
}

// the central directory and the end records: the archive is whole only now
function finishArchive(out, feitas, pos) {
  let at = pos;
  for (const b of central(feitas)) {
    writeAt(out, b, at);
    at += b.length;
  }
  for (const b of fimDoZip(feitas.length, pos, at - pos)) {
    writeAt(out, b, at);
    at += b.length;
  }
  out.truncate(at);
  out.flush();
  return at;
}

async function writeZip(q, hs) {
  const dT = await dir("trabalhos"),
    dZ = await dir("zip");
  const open = async (d, name) => {
    const h = await abre(d, name);
    hs.push(h);
    return h;
  };
  const out = await open(dZ, q.nome),
    idx = await open(dT, q.id + ".idx"),
    js = await open(dT, q.id + ".json");
  const journal = new Journal(out, idx, js, q.base || {});
  let itens = q.itens;
  if (q.copiar && !q.retomar) {
    itens = await copySources(dT, q.id, itens);
    journal.base.copia = true;
  }
  const feitas = q.retomar ? journal.finishedEntries() : [];
  if (!q.retomar) {
    out.truncate(0);
    idx.truncate(0);
  }
  let pos = feitas.length ? feitas[feitas.length - 1].fim : 0;
  const st = q.retomar ? journal.state() : {};
  let meio = st.meio && st.meio.k === feitas.length ? st.meio : null; // a stored file stopped at a 64 MB point
  if (q.retomar) journal.cutTornLine();
  else writeSourceList(await open(dT, q.id + ".lista"), itens);
  const progress = new Progress(itens.reduce((sum, i) => sum + i.arq.size, 0));
  for (const e of feitas) progress.done += e.usize;
  const job = { out, journal, progress, nivel: q.nivel, rd: new FileReaderSync() };
  journal.save({ k: feitas.length, parte: progress.share(0) });
  for (let k = feitas.length; k < itens.length; k++) {
    const e = await writeEntry(job, itens[k], k, pos, meio);
    meio = null;
    pos = e.fim;
    journal.lines.push(JSON.stringify(e) + "\n");
    feitas.push(e);
    if (performance.now() - journal.savedAt > 1000) journal.save({ k: k + 1, parte: progress.share(1) });
  }
  const tam = finishArchive(out, feitas, pos);
  for (const h of hs)
    try {
      h.close();
    } catch (_) {}
  hs.length = 0;
  try {
    await dT.removeEntry(q.id + ".in", { recursive: true });
  } catch (_) {}
  for (const x of [".idx", ".lista"]) await dT.removeEntry(q.id + x).catch(() => {});
  return tam;
}

onmessage = async ({ data: q }) => {
  const hs = [];
  try {
    postMessage({ fim: true, nome: q.nome, tam: await writeZip(q, hs) });
  } catch (err) {
    postMessage({ fim: true, erro: (err && err.message) || String(err) });
  } finally {
    for (const h of hs)
      try {
        h.flush();
        h.close();
      } catch (_) {}
  }
};
