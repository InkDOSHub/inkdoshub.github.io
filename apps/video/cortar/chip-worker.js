/* chip-worker.js (VIDEO-CHIP, owner 16/12: "the graphics chip for everything graphic"): exports a segment of a video with the
   device's video chip through WebCodecs (VideoDecoder -> GPU scale on an OffscreenCanvas -> VideoEncoder H.264), instead of
   ffmpeg.wasm on the CPU. iPad 16/12: a 5 min 4K HEVC video to 720p with ffmpeg ran at ~3% per 70 s (~40 min).
   The demuxer (MP4/MOV boxes, read in pieces with FileReaderSync: never the whole file in memory), the small MP4 muxer and the
   sample entries come from InkShell's inkvideo.js (same authors, MIT); the output is built in memory (720p is ~10-20 MB/min).
   The rotation of the source (tkhd matrix: iPhone portrait videos) is kept; the sound track (AAC) is copied as it is.
   Request: {arquivo: File, ini, fim (s), som (bool), altura (shorter side; never upscales)}.
   Answers: {tipo: "progresso", parte} ... {tipo: "pronto", blob, ext, info} or {tipo: "erro", texto, codigo}: codigo
   "semchip" = WebCodecs cannot do this here (the page then uses ffmpeg). MIT, part of InkDOS Hub.
   Files: mp4-read.js, mp4-write.js, chip-journal.js (the private disk), chip-job.js (one export), chip-attempt.js (the codecs). */
("use strict");
importScripts("mp4-read.js?v=1", "mp4-write.js?v=1", "chip-journal.js?v=1", "chip-job.js?v=1", "chip-attempt.js?v=1");

const has = () =>
  typeof VideoDecoder === "function" &&
  typeof VideoEncoder === "function" &&
  typeof EncodedVideoChunk === "function" &&
  typeof OffscreenCanvas === "function" &&
  typeof FileReaderSync === "function";
const semchip = (t) => Object.assign(new Error(t), { codigo: "semchip" });

// VIDEO-RESUME (owner 17/12: "do not lose the work already done"): when the screen locks or the page leaves the front, Safari
// takes the codecs back (error or a closed codec) while this worker and the output in memory stay. The export then pauses,
// cuts the output back to its last keyframe (at most ~2 s of video) and, when the page says it is in front again, starts a
// new decoder and encoder from that point. Only "this browser cannot" (semchip) before any output goes to ffmpeg.
let seguir = null;
onmessage = async ({ data }) => {
  if (data && data.tipo === "seguir") {
    if (seguir) {
      const r = seguir;
      seguir = null;
      r();
    }
    return;
  }
  if (data && data.tipo === "visivel") {
    fromPage.visible = !!data.v;
    return;
  }
  if (data && data.tipo === "teste-falha") {
    fromPage.testFailure = "test: codec taken back";
    return;
  } // tests: what Safari does on a screen lock
  try {
    await exportar(data);
  } catch (e) {
    postMessage({ tipo: "erro", texto: String((e && e.message) || e), codigo: (e && e.codigo) || "" });
  }
};

async function exportar(pedido) {
  if (!has()) throw semchip("no WebCodecs in this browser");
  const job = new ExportJob(pedido);
  job.openSource();
  const est0 = await job.openJournal(pedido.retomar);
  if (job.dia && !est0 && pedido.copiar) await job.copySource();
  await job.chooseDecoder();
  job.setTimes();
  if (est0) job.restore(est0);

  for (;;) {
    try {
      await new Attempt(job).run();
      break;
    } catch (e) {
      if (e && e.codigo === "semchip" && !job.n) throw e; // this browser cannot: ffmpeg from the start (nothing lost)
      job.pause(e);
      await new Promise((r) => {
        seguir = r;
      });
    }
  }
  if (!job.vt || !job.vt.n) throw Object.assign(new Error("no frames in this segment"), { codigo: "vazio" });
  await job.finish(job.copySound());
}
