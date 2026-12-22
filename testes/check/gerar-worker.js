// Hub check: makes the test files on the device with the Hub's single-thread ffmpeg.wasm (nothing is downloaded but
// the engine). Request {args: [...ffmpeg args], out: "/name"} -> {ret, blob, ms} or {erro}.
const PASTA = "../../apps/video/cortar/ffmpeg-core/";
let core = null;
onmessage = async ({ data }) => {
  try {
    if (!core) {
      const { default: criar } = await import(PASTA + "ffmpeg-core.js");
      const u = (f) => new URL(PASTA + f, import.meta.url).href;
      core = await criar({
        mainScriptUrlOrBlob: u("ffmpeg-core.js") + "#" + btoa(JSON.stringify({ wasmURL: u("ffmpeg-core.wasm") })),
      });
    }
    postMessage({ tipo: "fase", fase: "ffmpeg loaded, running" });
    const t0 = performance.now();
    const ret = core.exec(...data.args);
    core.reset && core.reset();
    let d = new Uint8Array(0);
    try {
      d = core.FS.readFile(data.out);
      core.FS.unlink(data.out);
    } catch (_) {}
    postMessage({ ret, blob: new Blob([d]), ms: Math.round(performance.now() - t0) });
  } catch (e) {
    postMessage({ erro: String((e && e.message) || e) });
  }
};
