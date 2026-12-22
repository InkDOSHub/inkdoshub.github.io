/* disco-worker.js (JOBS-JOURNAL, owner 17/12: "no job may lose its work, whatever the person does"): writes on this
   site's private disk (OPFS) with sync access handles, which only a worker has. Used by assets/trabalhos.js.
   Requests (each with an id n, answered {n, ok} or {n, erro}):
   {op: 'gravar', dir, nome, texto}  - replaces a small file (job state), flushed
   {op: 'copiar', dir, nome, arquivo} - copies a File in 8 MB slices, progress {n, parte}; answers {n, ok, tamanho}
   MIT, part of InkDOS Hub. */
"use strict";
const pasta = async (dir) => (await navigator.storage.getDirectory()).getDirectoryHandle(dir, { create: true });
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
const abre = async (dir, nome) => syncHandle(await (await pasta(dir)).getFileHandle(nome, { create: true }));
onmessage = async ({ data: q }) => {
  let h = null;
  try {
    h = await abre(q.dir, q.nome);
    if (q.op === "gravar") {
      const b = new TextEncoder().encode(q.texto);
      h.truncate(0);
      if (h.write(b, { at: 0 }) !== b.length) throw new Error("write failed (disk full?)");
      h.flush();
      postMessage({ n: q.n, ok: true });
    } else if (q.op === "copiar") {
      const rd = new FileReaderSync(),
        P = 8 << 20,
        a = q.arquivo;
      let last = 0;
      h.truncate(0);
      for (let o = 0; o < a.size; o += P) {
        const b = new Uint8Array(rd.readAsArrayBuffer(a.slice(o, o + P)));
        if (h.write(b, { at: o }) !== b.length) throw new Error("write failed (disk full?)");
        const now = performance.now();
        if (now - last > 300) {
          last = now;
          postMessage({ n: q.n, parte: (o + b.length) / a.size });
        }
      }
      h.flush();
      postMessage({ n: q.n, ok: true, tamanho: a.size });
    } else throw new Error("unknown op " + q.op);
  } catch (e) {
    postMessage({ n: q.n, erro: String((e && e.message) || e) });
  } finally {
    if (h)
      try {
        h.close();
      } catch (_) {}
  }
};
