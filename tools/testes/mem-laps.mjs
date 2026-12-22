// MEM-LAPS (owner 19/12: "fix the memory problem of the Hub as a whole"; measure first): does the page memory pile up when one
// tab goes from app to app and repeats the heavy jobs, as a person does? One WebKit tab, served with the live isolation
// headers, navigates (same tab, no new page) through Photos save -> Recorder read+decode -> Edit video export, LAPS times.
// Per step: memory on arrival (after 5 s), peak during the job, 15 s after the job. Memory = PSS of the web content
// process(es), MB, smaller is better. Bounded = the arrival/after values do not climb lap after lap.
// Usage: MEDIA=<folder with foto12mp.jpg, audio10m.m4a, video100.mp4> LAPS=3 node tools/testes/mem-laps.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import pw from "playwright";

const BROWSER = process.env.BROWSER || "webkit",
  TAG = BROWSER === "webkit" ? "[CI-WebKit]" : "[CI-Chromium]";
const ROOT = process.env.ROOT || path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const MEDIA = process.env.MEDIA || "/tmp/media",
  LAPS = +(process.env.LAPS || 3);
const STEPS = (process.env.STEPS || "foto,audio,video").split(",");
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
// HOP: none = app to app; same = through the home page; coop = through a home page that is not isolated
const HOP = process.env.HOP || "none";
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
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
    // HOP=coop: the home page is not isolated, so going app -> home -> app changes browsing context group (a new process in WebKit)
    const home = HOP === "coop" && (p === "/" || p === "/index.html");
    res.writeHead(
      200,
      Object.assign(
        {
          "Content-Type": TYPES[path.extname(f)] || "application/octet-stream",
          "Cross-Origin-Resource-Policy": "cross-origin",
          "Cache-Control": "no-store",
        },
        home ? {} : { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" },
      ),
    );
    res.end(data);
  });
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const BASE = "http://127.0.0.1:" + server.address().port + "/";
function webPss() {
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
let peak = 0;
const sampler = setInterval(() => {
  peak = Math.max(peak, webPss());
}, 300);
const media = (n) => path.join(MEDIA, n);
const ctx = await pw[BROWSER].launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "mem-laps-")), {
  viewport: { width: 1024, height: 768 },
});
const page = ctx.pages()[0] || (await ctx.newPage());
page.on("dialog", (d) => d.accept().catch(() => {}));
const wait = (ms) => page.waitForTimeout(ms);

const JOB = {
  async foto() {
    await page.setInputFiles("#arquivos", media("foto12mp.jpg"));
    await page.waitForFunction(() => document.querySelectorAll("#grade > *").length > 0, null, { timeout: 30000 });
    await page.evaluate(() => document.querySelector("#grade > button").click());
    await wait(1500);
    await page.evaluate(() => document.getElementById("editar").click());
    await page.waitForSelector("#fe-salvar:not([disabled])", { timeout: 30000 });
    await wait(1000);
    const before = await page.evaluate(() => document.querySelectorAll("#grade > *").length);
    await page.evaluate(() => document.getElementById("fe-salvar").click());
    await page.waitForFunction((b) => document.querySelectorAll("#grade > *").length > b, before, { timeout: 60000 });
    return "saved";
  },
  async audio() {
    await page.selectOption("#tr-modelo", { index: 0 }).catch(() => {});
    await page.setInputFiles("#tr-arquivo", media("audio10m.m4a"));
    await page.waitForFunction(
      () =>
        /Transcrib/.test(document.getElementById("tr-estado").textContent) ||
        document.getElementById("tr-estado").classList.contains("aviso"),
      null,
      { timeout: 600000 },
    );
    await wait(3000);
    return (await page.evaluate(() => document.getElementById("tr-estado").textContent)).slice(0, 60);
  },
  async video() {
    await page.setInputFiles("#arquivos", media("video100.mp4"));
    await page.waitForFunction(() => document.querySelectorAll("#lista > *").length > 0, null, { timeout: 120000 });
    await page.evaluate(() => document.getElementById("editar").click());
    await page.waitForSelector("#p-botoes .principal", { timeout: 60000 });
    const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.click("#p-botoes .principal")]);
    await fc.setFiles(media("video100.mp4"));
    await page.waitForSelector("#exportar:not([disabled])", { timeout: 120000 });
    await page.click('#qualidade [data-h="720"]');
    await wait(1000);
    await page.click("#exportar");
    await page.waitForFunction(
      () => /Done|Could not|Concluído|Não/.test(document.getElementById("p-titulo").textContent),
      null,
      { timeout: 1500000 },
    );
    return (
      await page.evaluate(
        () => document.getElementById("p-titulo").textContent + " · " + document.getElementById("p-texto").textContent,
      )
    ).slice(0, 80);
  },
};
const URL_OF = { foto: "apps/foto/", audio: "apps/gravador/", video: "apps/video/" };
const rows = [],
  lines = [];
let err = "";
const say = (s) => {
  console.log(s);
  lines.push(s);
};
// NOBF=1: an unload listener keeps every page out of the back-forward cache, to see what that cache holds
const NOBF = process.env.NOBF === "1";
if (NOBF) await page.addInitScript(() => addEventListener("unload", () => {}));
let restored = 0;
const logs = [];
page.on("console", (m) => {
  logs.push(m.type() + ": " + m.text().slice(0, 200));
  if (logs.length > 200) logs.shift();
});
page.on("response", (r) => {
  if (r.status() >= 400) logs.push("http " + r.status() + " " + r.url().slice(0, 160));
});
page.on("pageerror", (e) => logs.push("pageerror: " + String(e).slice(0, 200)));
page.on("console", (m) => {
  if (m.text() === "MEMLAPS-bf") restored++;
});
await page.addInitScript(() =>
  addEventListener("pageshow", (e) => {
    if (e.persisted) console.log("MEMLAPS-bf");
  }),
);
try {
  say(`back-forward cache: ${NOBF ? "blocked" : "allowed"}; hop: ${HOP}`);
  await page.goto(BASE + "index.html");
  await wait(5000);
  say(`home page: ${webPss()} MB`);
  for (let L = 1; L <= LAPS; L++) {
    for (const s of STEPS) {
      if (HOP !== "none") {
        await page.goto(BASE + "index.html");
        await wait(5000);
        say(`  home: ${webPss()} MB`);
      }
      await page.goto(BASE + URL_OF[s]);
      await wait(5000);
      const arrive = webPss();
      peak = arrive;
      const t0 = Date.now();
      const v = await JOB[s]();
      const pk = peak;
      await wait(15000);
      const after = webPss();
      rows.push({ L, s, arrive, pk, after });
      say(
        `lap ${L} ${s.padEnd(5)}: arrive ${arrive} MB, peak ${pk} MB, 15 s after ${after} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s | ${v}`,
      );
    }
  }
  await page.goto(BASE + "index.html");
  await wait(15000);
  say(`home page at the end: ${webPss()} MB`);
} catch (e) {
  err = String((e && e.stack) || e).slice(0, 400);
  try {
    say(
      "page at the error: " +
        page.url() +
        " | " +
        (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 600),
    );
  } catch (_) {}
  say("last console: " + logs.slice(-15).join(" || "));
}
clearInterval(sampler);
const arr = (s) => rows.filter((r) => r.s === s).map((r) => r.arrive);
const sum = [
  "=== SUMMARY ===",
  `${TAG} MEM-LAPS: one tab, app to app (${STEPS.join(" -> ")}) x ${LAPS}; page memory MB, smaller is better`,
  ...lines,
  ...STEPS.map(
    (s) =>
      `${s}: arrival ${arr(s).join(" / ")} MB (lap 1 -> ${LAPS}: ${arr(s).length > 1 ? arr(s).at(-1) - arr(s)[0] : "?"} MB), peaks ${rows
        .filter((r) => r.s === s)
        .map((r) => r.pk)
        .join(" / ")}`,
  ),
  `max peak ${Math.max(0, ...rows.map((r) => r.pk))} MB; pages restored from back-forward cache: ${restored}`,
  `RESULT ${!err && rows.length === LAPS * STEPS.length ? "OK (measure)" : "FAIL"}${err ? "; ERROR " + err : ""}`,
].join("\n");
console.log(sum);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, "```\n" + sum + "\n```\n");
await ctx.close();
server.close();
process.exit(/RESULT OK/.test(sum) ? 0 : 1);
