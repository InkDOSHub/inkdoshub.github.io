// Exports the chosen segment with ffmpeg.wasm, reading the file in place (WORKERFS, never a full copy in memory).
// VIDEO-2CORES (owner 2026-12-14): on an isolated page it uses the multithread build with 2 threads. HUB-CHECK v7 on the
// iPhone, 10 s 1080p to 720p, ffmpeg time: 1 core 13.6 s, 2 threads 6.2 s (2.19x), 4 threads 5.9 s (2.32x). The old
// multithread mode copied the whole video into memory (+1338 MB for 475 MB); reading in place it is ~+500 MB [Chromium].
// Any multithread failure falls back to single-thread. The page keeps this worker open and reuses it (ffmpeg-tarefa.js).
// Request: {arquivo: File, ini, fim (seconds), som (bool), soSom (bool: audio only, as .m4a), altura (0 = original)}.
// Resposta: {tipo: "progresso", parte} ... {tipo: "pronto", blob} ou {tipo: "erro", texto, codigo}.
// The error text is technical (English); codigo "vazio" = ffmpeg produced nothing (the page translates it).
const PODE_MT = self.crossOriginIsolated && typeof SharedArrayBuffer === "function";
let MT = PODE_MT,
  PASTA = MT ? "./ffmpeg-core-mt/" : "./ffmpeg-core/";
// errors outside exportar() (e.g. inside ffmpeg.wasm callbacks) reach the page with their text, not as a bare
// "worker error" (HUB-CHECK on iPhone: Safari gave no message)
const contar = (e) =>
  postMessage({
    tipo: "erro",
    texto: "worker: " + String((e && (e.message || (e.reason && e.reason.message) || e.reason)) || e),
    codigo: "",
  });
self.addEventListener("error", (e) => contar(e));
self.addEventListener("unhandledrejection", (e) => contar(e));
let core = null,
  duracao = 1;
const logProg = ({ message }) => {
  const m = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(message || "");
  if (m) postMessage({ tipo: "progresso", parte: Math.min(1, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / duracao) });
};
async function carregar() {
  if (core) return core;
  const { default: createFFmpegCore } = await import(PASTA + "ffmpeg-core.js");
  const u = (f) => new URL(PASTA + f, import.meta.url).href;
  const extra = { wasmURL: u("ffmpeg-core.wasm") };
  if (MT) extra.workerURL = u("ffmpeg-core.worker.js");
  core = await createFFmpegCore({
    // like @ffmpeg/ffmpeg 0.12 does: the .wasm (and thread worker) addresses go after the "#", in base64
    mainScriptUrlOrBlob: u("ffmpeg-core.js") + "#" + btoa(JSON.stringify(extra)),
  });
  core.setLogger(logProg);
  return core;
}

const f3 = (n) => Math.max(0, n).toFixed(3);

// the multithread build needs "-threads" (it fails without it): 2 threads, before the last "-y <output>"
const rodar = (c, args) => c.exec(...(MT ? [...args.slice(0, -2), "-threads", "2", ...args.slice(-2)] : args));

onmessage = async ({ data }) => {
  // the page asks for one core after a multithread run got stuck (ffmpeg-tarefa.js watchdog)
  if (data.umNucleo && MT) {
    MT = false;
    PASTA = "./ffmpeg-core/";
    core = null;
  }
  try {
    await exportar(data);
  } catch (e) {
    if (MT && !(e && e.codigo)) {
      try {
        core && core.FS.unmount("/in");
      } catch (_) {}
      MT = false;
      PASTA = "./ffmpeg-core/";
      core = null;
      try {
        await exportar(data);
        return;
      } catch (e2) {
        e = e2;
      }
    }
    try {
      core && core.FS.unmount("/in");
    } catch (_) {}
    postMessage({ tipo: "erro", texto: String((e && e.message) || e), codigo: (e && e.codigo) || "" });
  }
};
// VIDEO-PIECES (owner 17/12: no lost work; a stuck ffmpeg must cost little): a conversion runs in pieces of ~30 s of
// video only (each piece starts with a keyframe and has a whole number of frames), each saved on the disk by the page;
// the last step joins the pieces (copy) and adds the sound, encoded once from the source (no clicks at the joins).
//   {peca: {a (s), quadros}} -> {tipo: "pronto", blob (video-only mp4)}       {info: true} -> {tipo: "pronto", fps, dur}
//   {juntar: [File...]} + ini, fim, som -> {tipo: "pronto", blob}
async function info(data) {
  const c = await carregar();
  let txt = "";
  c.setLogger(({ message }) => {
    txt += (message || "") + "\n";
  });
  try {
    c.FS.unmount("/in");
  } catch (_) {}
  try {
    c.FS.mkdir("/in");
  } catch (_) {}
  c.FS.mount(c.FS.filesystems.WORKERFS, { files: [data.arquivo] }, "/in");
  c.exec("-hide_banner", "-i", "/in/" + data.arquivo.name);
  c.reset && c.reset();
  c.FS.unmount("/in");
  c.setLogger(logProg);
  const f = /(\d+(?:\.\d+)?) fps/.exec(txt),
    r = /(\d+(?:\.\d+)?) tbr/.exec(txt),
    d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(txt);
  postMessage({ tipo: "pronto", fps: f ? +f[1] : r ? +r[1] : 30, dur: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0 });
}
async function peca(data) {
  const { arquivo, altura } = data,
    { a, quadros } = data.peca;
  const c = await carregar();
  duracao = Math.max(0.1, quadros / (data.fps || 30));
  try {
    c.FS.unmount("/in");
  } catch (_) {}
  try {
    c.FS.mkdir("/in");
  } catch (_) {}
  c.FS.mount(c.FS.filesystems.WORKERFS, { files: [arquivo] }, "/in");
  const s = `scale='if(gte(iw,ih),-2,min(${altura},iw))':'if(gte(iw,ih),min(${altura},ih),-2)'`;
  try {
    c.FS.unlink("/p.mp4");
  } catch (_) {}
  const ret = rodar(c, [
    "-hide_banner",
    "-ss",
    f3(a),
    "-i",
    "/in/" + arquivo.name,
    "-frames:v",
    String(quadros),
    "-an",
    "-sn",
    "-dn",
    "-vf",
    s,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "23",
    "-pix_fmt",
    "yuv420p",
    "-video_track_timescale",
    "90000",
    "-y",
    "/p.mp4",
  ]);
  c.reset && c.reset();
  let dados = new Uint8Array(0);
  try {
    dados = c.FS.readFile("/p.mp4");
    c.FS.unlink("/p.mp4");
  } catch (_) {}
  c.FS.unmount("/in");
  if (ret || !dados.length)
    throw Object.assign(new Error("ffmpeg did not produce the piece (" + ret + ")"), { codigo: "vazio" });
  postMessage({ tipo: "pronto", blob: new Blob([dados], { type: "video/mp4" }) });
}
async function juntar(data) {
  const { arquivo, ini, fim, som } = data,
    c = await carregar();
  duracao = Math.max(0.1, fim - ini);
  for (const d of ["/in", "/p"]) {
    try {
      c.FS.unmount(d);
    } catch (_) {}
    try {
      c.FS.mkdir(d);
    } catch (_) {}
  }
  c.FS.mount(c.FS.filesystems.WORKERFS, { files: [arquivo] }, "/in");
  c.FS.mount(c.FS.filesystems.WORKERFS, { files: data.juntar }, "/p");
  c.FS.writeFile("/lista.txt", data.juntar.map((f) => "file '/p/" + f.name + "'").join("\n") + "\n");
  try {
    c.FS.unlink("/saida.mp4");
  } catch (_) {}
  const args = ["-hide_banner", "-f", "concat", "-safe", "0", "-i", "/lista.txt"];
  if (som)
    args.push(
      "-ss",
      f3(ini),
      "-t",
      f3(duracao),
      "-i",
      "/in/" + arquivo.name,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0?",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
    );
  else args.push("-map", "0:v:0");
  args.push("-c:v", "copy", "-map_metadata", "-1", "-movflags", "+faststart", "-y", "/saida.mp4");
  const ret = c.exec(...args);
  c.reset && c.reset();
  let dados = new Uint8Array(0);
  try {
    dados = c.FS.readFile("/saida.mp4");
    c.FS.unlink("/saida.mp4");
  } catch (_) {}
  c.FS.unmount("/in");
  c.FS.unmount("/p");
  if (ret || !dados.length)
    throw Object.assign(new Error("ffmpeg could not join the pieces (" + ret + ")"), { codigo: "vazio" });
  postMessage({ tipo: "pronto", blob: new Blob([dados], { type: "video/mp4" }), ext: ".mp4" });
}
async function exportar(data) {
  if (data.info) return info(data);
  if (data.peca) return peca(data);
  if (data.juntar) return juntar(data);
  const { arquivo, ini, fim, som, soSom, altura } = data;
  {
    const c = await carregar();
    duracao = Math.max(0.1, fim - ini);
    try {
      c.FS.unmount("/in");
    } catch (_) {}
    try {
      c.FS.mkdir("/in");
    } catch (_) {}
    // the video is read straight from the file (WORKERFS), without a full copy in memory
    c.FS.mount(c.FS.filesystems.WORKERFS, { files: [arquivo] }, "/in");
    const ext = (/\.[a-z0-9]+$/i.exec(arquivo.name) || [".mp4"])[0].toLowerCase();
    if (soSom) {
      // sound only: copies the AAC as is (fast, lossless); if not possible (other format), converts to AAC
      const base = [
        "-hide_banner",
        "-ss",
        f3(ini),
        "-i",
        "/in/" + arquivo.name,
        "-t",
        f3(duracao),
        "-vn",
        "-sn",
        "-dn",
        "-map",
        "0:a:0",
      ];
      const saidaArgs = ["-map_metadata", "0", "-movflags", "+faststart", "-y", "/saida.m4a"];
      let dados = new Uint8Array(0);
      for (const codec of [
        ["-c:a", "copy"],
        ["-c:a", "aac", "-b:a", "128k"],
      ]) {
        try {
          c.FS.unlink("/saida.m4a");
        } catch (_) {}
        const ret = rodar(c, [...base, ...codec, ...saidaArgs]);
        c.reset && c.reset();
        try {
          dados = c.FS.readFile("/saida.m4a");
        } catch (_) {
          dados = new Uint8Array(0);
        }
        if (!ret && dados.length > 1024) break;
      }
      try {
        c.FS.unlink("/saida.m4a");
      } catch (_) {}
      c.FS.unmount("/in");
      if (!dados.length) throw Object.assign(new Error("ffmpeg did not produce the audio"), { codigo: "semaudio" });
      postMessage({ tipo: "pronto", blob: new Blob([dados], { type: "audio/mp4" }), ext: ".m4a" });
      return;
    }
    const saida = "/saida" + (!altura && [".mov", ".m4v", ".webm", ".mkv"].includes(ext) ? ext : ".mp4");
    const args = ["-hide_banner", "-ss", f3(ini), "-i", "/in/" + arquivo.name, "-t", f3(duracao)];
    if (altura) {
      // height is the shorter side (portrait videos too); never upscales
      const s = `scale='if(gte(iw,ih),-2,min(${altura},iw))':'if(gte(iw,ih),min(${altura},ih),-2)'`;
      args.push("-vf", s, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p");
      if (som) args.push("-c:a", "aac", "-b:a", "128k");
      else args.push("-an");
    } else {
      // original quality: only trims, no conversion (fast). The start falls on the previous keyframe.
      args.push("-c", "copy", "-avoid_negative_ts", "make_zero");
      if (!som) args.push("-an");
    }
    args.push("-map_metadata", "0", "-movflags", "+faststart", "-y", saida);
    const ret = rodar(c, args);
    c.reset && c.reset();
    const dados = c.FS.readFile(saida);
    c.FS.unlink(saida);
    c.FS.unmount("/in");
    if (!dados.length) throw Object.assign(new Error("ffmpeg did not produce the video"), { codigo: "vazio" });
    const tipos = {
      ".mov": "video/quicktime",
      ".webm": "video/webm",
      ".mkv": "video/x-matroska",
      ".m4v": "video/mp4",
      ".mp4": "video/mp4",
    };
    postMessage({ tipo: "pronto", blob: new Blob([dados], { type: tipos[saida.slice(6)] }), ext: saida.slice(6) });
  }
}
