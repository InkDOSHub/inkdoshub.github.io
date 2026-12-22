// Video chip, the journal: the result and its state on the private disk, so a closed tab can continue. Loaded by chip-worker.js.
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
