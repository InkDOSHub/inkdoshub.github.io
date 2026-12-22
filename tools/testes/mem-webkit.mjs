// MEM-WEBKIT: peak memory of the Hub apps on WebKit (Playwright), for the three heaviest jobs found by reading the code:
//   foto  - Photos: open a 12 MP JPEG in the editor and "Save copy"
//   audio - Recorder: transcribe 1 h of audio, measured up to the start of transcription (reading + decoding the sound)
//   check - the device check page testes/check/ (needs InkShell/inktools/ next to the site for its InkTools steps)
//   video - Edit video: export a ~500 MB 1080p video to 720p (single-thread ffmpeg.wasm, reads the file in place)
// The site is served locally with the same isolation headers as the real one (COOP/COEP), so the page is crossOriginIsolated.
// Memory = PSS of the WebKit web content processes (/proc/<pid>/smaps_rollup), sampled every 300 ms. Smaller is better.
// Usage: MEDIA=<folder with foto12mp.jpg, audio1h.m4a, video500.mp4> CASES=foto,audio,video node tools/testes/mem-webkit.mjs
// Ends with an === SUMMARY === block.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import pw from "playwright";
const BROWSER = process.env.BROWSER || "webkit"; // chromium only to debug the steps locally

const ROOT = process.env.ROOT || path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const MEDIA = process.env.MEDIA || "/tmp/media";
const CASES = (process.env.CASES || "foto,audio,video").split(",");
const R = [];
const say = (s) => console.log(s);

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let f = path.join(ROOT, p);
  if (!f.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end();
  }
  try {
    if (fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  } catch (e) {}
  if (!fs.existsSync(f) && fs.existsSync(f + ".html")) f += ".html";
  fs.readFile(f, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end("not found");
    }
    // NOCOI=1: no isolation headers (like XeOS or a plain host): the video export then uses the single-thread ffmpeg
    const iso = process.env.NOCOI
      ? {}
      : { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };
    res.writeHead(200, {
      "Content-Type": TYPES[path.extname(f)] || "application/octet-stream",
      ...iso,
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Cache-Control": "no-store",
    });
    res.end(data);
  });
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = "http://127.0.0.1:" + server.address().port + "/";

function webPss() {
  // MB, WebKit web content process(es)
  let kb = 0;
  for (const l of execSync("ps -eo pid=,args=", { encoding: "utf8" }).split("\n")) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(l);
    if (!m || !/WebKitWebProcess|WebProcess|--type=renderer/.test(m[2]) || /\bnode\b/.test(m[2])) continue;
    try {
      kb += +(/^Pss:\s+(\d+)/m.exec(fs.readFileSync("/proc/" + m[1] + "/smaps_rollup", "utf8")) || [0, 0])[1];
    } catch (e) {}
  }
  return Math.round(kb / 1024);
}
async function measure(fn) {
  const base = webPss();
  let peak = base,
    stop = false;
  const loop = (async () => {
    while (!stop) {
      peak = Math.max(peak, webPss());
      await new Promise((x) => setTimeout(x, 300));
    }
  })();
  const t0 = Date.now();
  let v,
    err = null;
  try {
    v = await fn();
  } catch (e) {
    err = e;
  }
  stop = true;
  await loop;
  return { v, err, base, peak, rise: peak - base, s: ((Date.now() - t0) / 1000).toFixed(1) };
}

const ctx = await pw[BROWSER].launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "mem-wk-")), {
  viewport: { width: 1024, height: 768 },
});
async function fresh(url) {
  // open the new page first: WebKit closes a persistent context when its last page closes
  const old = ctx.pages(),
    page = await ctx.newPage();
  for (const p of old) await p.close();
  await new Promise((x) => setTimeout(x, 1500));
  page.on("pageerror", (e) => say("  pageerror: " + e.message));
  await page.goto(BASE + url);
  return page;
}
const media = (n) => path.join(MEDIA, n);
const mb = (n) => Math.round(fs.statSync(media(n)).size / 1048576);

async function caseFoto() {
  const page = await fresh("apps/foto/");
  await page.setInputFiles("#arquivos", media("foto12mp.jpg"));
  await page.waitForFunction(
    () => document.querySelectorAll("#grade img, #grade [data-id], #grade > *").length > 0,
    null,
    { timeout: 30000 },
  );
  await page.evaluate(() => document.querySelector("#grade > button").click());
  await page.waitForTimeout(1500);
  const m = await measure(async () => {
    await page.evaluate(() => document.getElementById("editar").click());
    await page.waitForSelector("#fe-salvar:not([disabled])", { timeout: 30000 });
    await page.waitForTimeout(1500);
    const before = await page.evaluate(() => document.querySelectorAll("#grade > *").length);
    await page.evaluate(() => document.getElementById("fe-salvar").click());
    await page.waitForFunction((b) => document.querySelectorAll("#grade > *").length > b, before, { timeout: 60000 });
    await page.waitForTimeout(1500);
    return "saved";
  });
  R.push(["foto", `Photos: edit + save a 12 MP JPEG (${mb("foto12mp.jpg")} MB)`, m]);
}

async function caseAudio() {
  const page = await fresh("apps/gravador/");
  const coi = await page.evaluate(() => self.crossOriginIsolated);
  if (!coi) {
    R.push(["audio", "Recorder: page not crossOriginIsolated", { err: new Error("no COI") }]);
    return;
  }
  await page.selectOption("#tr-modelo", { index: 0 }).catch(() => {});
  const m = await measure(async () => {
    await page.setInputFiles("#tr-arquivo", media("audio1h.m4a"));
    // reading + decoding the sound ends when the state says "Transcribing"; the model download comes first
    await page.waitForFunction(
      () =>
        /Transcrib/.test(document.getElementById("tr-estado").textContent) ||
        document.getElementById("tr-estado").classList.contains("aviso"),
      null,
      { timeout: 600000 },
    );
    await page.waitForTimeout(3000);
    return await page.evaluate(() => document.getElementById("tr-estado").textContent);
  });
  if (m.v && !/Transcrib/.test(m.v)) m.err = new Error(m.v);
  R.push([
    "audio",
    `Recorder: read + decode 1 h of audio (${mb("audio1h.m4a")} MB m4a), up to the start of transcription`,
    m,
  ]);
}

async function caseVideo(arq = "video500.mp4") {
  const page = await fresh("apps/video/");
  await page.setInputFiles("#arquivos", media(arq));
  await page.waitForFunction(() => document.querySelectorAll("#lista > *").length > 0, null, { timeout: 120000 });
  // NO-COPIES: a big video is not copied into the library, so Edit opens the editor and the video is chosen there (read in place)
  await page.evaluate(() => document.getElementById("editar").click()); // the button can be in the collapsed bar
  await page.waitForSelector("#p-botoes .principal", { timeout: 60000 });
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.click("#p-botoes .principal")]);
  await fc.setFiles(media(arq));
  await page.waitForSelector("#exportar:not([disabled])", { timeout: 120000 });
  await page.click('#qualidade [data-h="720"]');
  await page.waitForTimeout(2000);
  const m = await measure(async () => {
    await page.click("#exportar");
    // VIDEO-RESUME: at 30% make the chip fail as on a screen lock; the export must go on from there (Done says "resumed")
    const chip = await page
      .waitForFunction(
        () => {
          const x = document.getElementById("p-texto").textContent,
            m = x.match(/video chip\) · (\d+)%/);
          return /ffmpeg|Done|Could not/.test(x + document.getElementById("p-titulo").textContent)
            ? "no"
            : m && +m[1] >= 30
              ? "yes"
              : false;
        },
        null,
        { timeout: 600000 },
      )
      .then((h) => h.jsonValue());
    if (chip === "yes") await page.evaluate(() => window.inkChipTeste());
    await page.waitForFunction(
      () => /Done|Could not|Concluído|Não/.test(document.getElementById("p-titulo").textContent),
      null,
      { timeout: 1500000 },
    );
    return await page.evaluate(
      () => document.getElementById("p-titulo").textContent + " · " + document.getElementById("p-texto").textContent,
    );
  });
  if (m.v && !/Done/.test(m.v)) m.err = new Error(m.v);
  else if (m.v && /video chip/.test(m.v) && !/resumed/.test(m.v))
    m.err = new Error("chip export did not resume: " + m.v);
  R.push([
    "video",
    `Edit video: export ${mb(arq)} MB 1080p to 720p (Edit video as shipped: 2 threads where isolated)`,
    m,
  ]);
}

// videomt - the same 1080p video to 720p with all cores (multithread build, file still read in place; check page worker)
async function caseVideoMT(arq = "video500.mp4") {
  const page = await fresh("testes/check/");
  await page.setInputFiles("#arq", media(arq));
  const th = +(process.env.THREADS || 4);
  const m = await measure(() =>
    page.evaluate(
      (th) =>
        new Promise((ok, erro) => {
          const w = new Worker("mt-worker.js?v=5", { type: "module" });
          w.onmessage = (e) => {
            if (e.data.tipo === "fase") return;
            w.terminate();
            e.data.erro
              ? erro(new Error(e.data.erro))
              : e.data.ret
                ? erro(new Error("ffmpeg " + e.data.ret))
                : ok("ok " + e.data.blob.size);
          };
          w.onerror = (e) => {
            w.terminate();
            erro(new Error(e.message || "worker error"));
          };
          w.postMessage({ arquivo: document.getElementById("arq").files[0], t: 9999, altura: 720, threads: th });
        }),
      th,
    ),
  );
  R.push(["videomt", `Edit video: export ${mb(arq)} MB 1080p to 720p, ${th} threads, file read in place`, m]);
}

// check - the device check page (testes/check/, all steps incl. the cores test); its own result lines are printed
async function caseCheck() {
  const page = await fresh("testes/check/");
  // peak per step: the step running is the last line of the list
  const porPasso = new Map();
  let fim = false;
  const amostra = (async () => {
    while (!fim) {
      const n = await page
        .evaluate(() => {
          const l = document.querySelectorAll("#passos li");
          return l.length ? l[l.length - 1].querySelector(".n").textContent.slice(0, 80) : "";
        })
        .catch(() => "");
      const k = n;
      if (k) porPasso.set(k, Math.max(porPasso.get(k) || 0, webPss()));
      await new Promise((x) => setTimeout(x, 300));
    }
  })();
  const m = await measure(async () => {
    await page.click("#ir");
    await page.waitForFunction(() => /RESULT/.test(document.getElementById("saida").value), null, { timeout: 1500000 });
    return await page.$eval("#saida", (e) => e.value);
  });
  fim = true;
  await amostra;
  for (const [k, v] of porPasso) say(`  step peak ${String(v).padStart(5)} MB | ${k}`);
  for (const l of String(m.v || "").split("\n")) say("  check| " + l);
  if (m.v && !/RESULT OK/.test(m.v)) m.err = new Error((m.v.match(/^FAIL.*$/m) || ["check page FAIL"])[0]);
  R.push(["check", "Hub check page (all steps, cores test)", m]);
}

// VIDEOS=a.mp4,b.mp4: one export per file (break-even of single vs multithread by size)
const RUN = { foto: caseFoto, audio: caseAudio, video: caseVideo, check: caseCheck, videomt: caseVideoMT };
const JOBS = CASES.flatMap((c) =>
  (c === "video" || c === "videomt") && process.env.VIDEOS ? process.env.VIDEOS.split(",").map((v) => [c, v]) : [[c]],
);
for (const [c, arg] of JOBS) {
  say("== " + c + (arg ? " " + arg : ""));
  try {
    await RUN[c](arg);
  } catch (e) {
    R.push([c, c + ": test error", { err: e }]);
  }
  const r = R[R.length - 1];
  say("  " + JSON.stringify({ ...r[2], err: r[2].err ? String(r[2].err.message || r[2].err).slice(0, 200) : null }));
}
await ctx.close();
server.close();

say("=== SUMMARY ===");
let bad = 0;
for (const [, what, m] of R) {
  if (m.err) {
    bad++;
    say(`FAIL ${what}: ${String(m.err.message || m.err).slice(0, 160)}`);
    continue;
  }
  say(
    `OK   ${what}: page memory ${m.base} -> peak ${m.peak} MB (rise ${m.rise} MB), ${m.s} s [CI-${BROWSER === "webkit" ? "WebKit" : "Chromium"}]`,
  );
}
say("RESULT " + (bad ? "FAIL" : "OK") + " (memory: smaller is better)");
process.exit(bad ? 1 : 0);
