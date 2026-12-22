// Reads the sound of any file one piece at a time for the transcription (item MEM-AUDIO): ffmpeg.wasm (the
// single-thread build of Edit video) decodes only the asked piece to 16 kHz mono float PCM, reading the file in place
// (WORKERFS, no full copy). Before, the page decoded the whole file at once: 1 h of audio raised the page by ~4.4 GB
// (MEM-WEBKIT, Chromium), enough to close the tab on an iPad or iPhone.
// Request {arquivo: File, ini, dur} (seconds) -> {pcm: Float32Array} (transferred), or {erro: text}.
const PASTA = "../video/cortar/ffmpeg-core/";
let core = null,
  montado = null;
async function carregar() {
  if (core) return core;
  const { default: criar } = await import(PASTA + "ffmpeg-core.js");
  const u = (f) => new URL(PASTA + f, import.meta.url).href;
  // like @ffmpeg/ffmpeg 0.12: the .wasm address goes after the "#", in base64
  core = await criar({
    mainScriptUrlOrBlob: u("ffmpeg-core.js") + "#" + btoa(JSON.stringify({ wasmURL: u("ffmpeg-core.wasm") })),
  });
  return core;
}
onmessage = async ({ data }) => {
  try {
    const c = await carregar(),
      arq = data.arquivo;
    if (montado !== arq) {
      try {
        c.FS.unmount("/in");
      } catch (_) {}
      try {
        c.FS.mkdir("/in");
      } catch (_) {}
      c.FS.mount(c.FS.filesystems.WORKERFS, { files: [arq] }, "/in");
      montado = arq;
    }
    try {
      c.FS.unlink("/p.raw");
    } catch (_) {}
    const ret = c.exec(
      "-hide_banner",
      "-nostdin",
      "-ss",
      String(data.ini),
      "-i",
      "/in/" + arq.name,
      "-t",
      String(data.dur),
      "-vn",
      "-sn",
      "-dn",
      "-map",
      "0:a:0",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-f",
      "f32le",
      "-y",
      "/p.raw",
    );
    c.reset && c.reset();
    let d = new Uint8Array(0);
    try {
      d = c.FS.readFile("/p.raw");
      c.FS.unlink("/p.raw");
    } catch (_) {}
    const pcm = new Float32Array(d.buffer.slice(d.byteOffset, d.byteOffset + (d.length - (d.length % 4))));
    postMessage({ pcm, ret }, [pcm.buffer]);
  } catch (e) {
    postMessage({ erro: String((e && e.message) || e) });
  }
};
