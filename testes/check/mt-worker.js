// Hub check (HUB-CHECK v4): owner's hypothesis of 2026-12-14 - keep reading the video in place, in slices (WORKERFS,
// no copy in memory), but encode with all cores (multithread ffmpeg.wasm, "-threads N"). The old Edit video MT mode
// copied the whole file into memory instead. Test only; Edit video stays single-thread until the numbers say otherwise.
// Request {arquivo: File, t (seconds), altura, threads} -> {ret, blob, ms} or {erro}.
// HUB-CHECK v7: {mt: false} uses the single-thread build with the same arguments, so both report only the ffmpeg time
const PASTAS = { true: "../../apps/video/cortar/ffmpeg-core-mt/", false: "../../apps/video/cortar/ffmpeg-core/" };
const contar = (e) =>
  postMessage({ erro: "worker: " + String((e && (e.message || (e.reason && e.reason.message) || e.reason)) || e) });
self.addEventListener("error", contar);
self.addEventListener("unhandledrejection", contar);
let core = null; // opened once, reused (HUB-CHECK v6)
onmessage = async ({ data: d }) => {
  try {
    const mt = d.mt !== false,
      PASTA = PASTAS[mt];
    const { default: criar } = await import(PASTA + "ffmpeg-core.js");
    const u = (f) => new URL(PASTA + f, import.meta.url).href;
    const tc = performance.now(),
      novo = !core;
    const c =
      core ||
      (core = await criar({
        mainScriptUrlOrBlob:
          u("ffmpeg-core.js") +
          "#" +
          btoa(JSON.stringify({ wasmURL: u("ffmpeg-core.wasm"), workerURL: u("ffmpeg-core.worker.js") })),
      }));
    const carga = novo ? Math.round(performance.now() - tc) : 0;
    try {
      c.FS.unmount("/in");
    } catch (_) {}
    try {
      c.FS.mkdir("/in");
    } catch (_) {}
    c.FS.mount(c.FS.filesystems.WORKERFS, { files: [d.arquivo] }, "/in");
    postMessage({ tipo: "fase", fase: "ffmpeg loaded, running" });
    const t0 = performance.now();
    const ret = c.exec(
      "-hide_banner",
      "-ss",
      "0",
      "-i",
      "/in/" + d.arquivo.name,
      "-t",
      String(d.t),
      "-vf",
      "scale=-2:" + d.altura,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-threads",
      String(mt ? d.threads : 1),
      "-movflags",
      "+faststart",
      "-y",
      "/o.mp4",
    );
    let dados = new Uint8Array(0);
    c.reset && c.reset();
    try {
      dados = c.FS.readFile("/o.mp4");
      c.FS.unlink("/o.mp4");
    } catch (_) {}
    try {
      c.FS.unmount("/in");
    } catch (_) {}
    postMessage({ ret, blob: new Blob([dados], { type: "video/mp4" }), ms: Math.round(performance.now() - t0), carga });
  } catch (e) {
    contar(e);
  }
};
