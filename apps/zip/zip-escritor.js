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

onmessage = async ({ data: q }) => {
  const hs = [];
  try {
    const dT = await dir("trabalhos"),
      dZ = await dir("zip");
    const out = await abre(dZ, q.nome);
    hs.push(out);
    const idx = await abre(dT, q.id + ".idx");
    hs.push(idx);
    const js = await abre(dT, q.id + ".json");
    hs.push(js);
    let itens = q.itens;
    const ler = (h) => {
      const n = h.getSize(),
        b = new Uint8Array(n);
      if (n) h.read(b, { at: 0 });
      return new TextDecoder().decode(b);
    };
    const base = q.base || {};
    // a safe point: the archive bytes first, then the finished entries, then the state (never an entry before its bytes)
    let linhas = [],
      idxPos = 0,
      salvoEm = 0;
    const gravar = (extra) => {
      out.flush();
      if (linhas.length) {
        const l = enc.encode(linhas.join(""));
        idx.write(l, { at: idxPos });
        idxPos += l.length;
        linhas = [];
        idx.flush();
      }
      const b = enc.encode(JSON.stringify(Object.assign({}, base, extra, { quando: Date.now() })));
      js.truncate(0);
      js.write(b, { at: 0 });
      js.flush();
      salvoEm = performance.now();
    };
    // the sources: a copy each, once, when there is room (Continue then needs no new pick)
    if (q.copiar && !q.retomar) {
      const dIn = await dT.getDirectoryHandle(q.id + ".in", { create: true }),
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
      itens = copias;
      base.copia = true;
    }
    // done entries (the .idx: one JSON line per finished entry; a torn last line is ignored)
    let feitas = [];
    if (q.retomar)
      for (const l of ler(idx).split("\n")) {
        try {
          const e = JSON.parse(l);
          if (e && e.caminho) feitas.push(e);
        } catch (_) {}
      }
    else {
      out.truncate(0);
      idx.truncate(0);
    }
    let pos = feitas.length ? feitas[feitas.length - 1].fim : 0;
    const st = q.retomar
      ? (() => {
          try {
            return JSON.parse(ler(js));
          } catch (_) {
            return {};
          }
        })()
      : {};
    const meio = st.meio && st.meio.k === feitas.length ? st.meio : null; // a stored file stopped at a 64 MB point
    if (q.retomar) {
      const txt = ler(idx),
        corte = enc.encode(txt.slice(0, txt.lastIndexOf("\n") + 1)).length;
      idx.truncate(corte);
      idxPos = corte;
    } else {
      // the list of entries, once (Continue rebuilds the sources from it)
      const lh = await abre(dT, q.id + ".lista");
      hs.push(lh);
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
    let total = 0,
      feito = 0,
      last = 0;
    for (const i of itens) total += i.arq.size;
    for (const e of feitas) feito += e.usize;
    const rd = new FileReaderSync(),
      w = (b, at) => {
        if (out.write(b, { at }) !== b.length) throw new Error("write failed (disk full?)");
      };
    const prog = () => {
      const now = performance.now();
      if (now - last > 300) {
        last = now;
        estado("Compressing: " + megas(feito) + " of " + megas(total), total ? feito / total : 0);
      }
    };
    gravar({ k: feitas.length, parte: total ? feito / total : 0 });
    for (let k = feitas.length; k < itens.length; k++) {
      const it = itens[k],
        a = it.arq;
      const e = {
        caminho: it.caminho,
        usize: a.size,
        dt: dosData(a.lastModified),
        metodo: q.nivel === "0" || GUARDA.test(it.caminho) ? 0 : 8,
        z64: a.size >= M32 - (64 << 20),
      };
      let off = pos,
        crc = -1,
        csize = 0,
        de = 0;
      const hdr = localHeader(e);
      if (meio && k === feitas.length && e.metodo === 0) {
        off = meio.off;
        crc = meio.crc;
        de = meio.de;
        csize = de;
      } else w(hdr, off);
      let at = off + hdr.length + csize,
        ultimoPonto = de;
      if (e.metodo === 0) {
        for (let o = de; o < a.size; o += 8 << 20) {
          const b = new Uint8Array(rd.readAsArrayBuffer(a.slice(o, o + (8 << 20))));
          crc = crc32(crc, b);
          w(b, at);
          at += b.length;
          csize += b.length;
          feito += b.length;
          prog();
          if (o + b.length - ultimoPonto >= P64 && o + b.length < a.size) {
            ultimoPonto = o + b.length;
            out.truncate(at);
            gravar({ k, parte: feito / total, meio: { k, off, crc, de: o + b.length } });
          }
        }
      } else {
        const cs = new CompressionStream("deflate-raw"),
          wr = cs.writable.getWriter(),
          rr = cs.readable.getReader();
        const lendo = (async () => {
          for (;;) {
            const x = await rr.read();
            if (x.done) break;
            w(x.value, at);
            at += x.value.length;
            csize += x.value.length;
          }
        })();
        for (let o = 0; o < a.size; o += 4 << 20) {
          const b = new Uint8Array(rd.readAsArrayBuffer(a.slice(o, o + (4 << 20))));
          crc = crc32(crc, b);
          await wr.write(b);
          feito += b.length;
          prog();
        }
        await wr.close();
        await lendo;
      }
      e.crc = ~crc >>> 0;
      e.csize = csize;
      e.off = off;
      const dd = descritor(e);
      w(dd, at);
      at += dd.length;
      pos = e.fim = at;
      out.truncate(pos);
      linhas.push(JSON.stringify(e) + "\n");
      feitas.push(e);
      if (performance.now() - salvoEm > 1000) gravar({ k: k + 1, parte: total ? feito / total : 1 });
    }
    // the central directory and the end records: the archive is whole only now
    const cd = central(feitas);
    let at = pos;
    for (const b of cd) {
      w(b, at);
      at += b.length;
    }
    for (const b of fimDoZip(feitas.length, pos, at - pos)) {
      w(b, at);
      at += b.length;
    }
    out.truncate(at);
    out.flush();
    for (const h of hs)
      try {
        h.close();
      } catch (_) {}
    hs.length = 0;
    try {
      await dT.removeEntry(q.id + ".in", { recursive: true });
    } catch (_) {}
    for (const x of [".idx", ".lista"]) await dT.removeEntry(q.id + x).catch(() => {});
    postMessage({ fim: true, nome: q.nome, tam: at });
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
