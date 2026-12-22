// VIDEO-CONTINUE: an export left unfinished must open its kept copy when the person taps Continue.
// In WebKit the copy sometimes gives "Could not open the video" about 1 s after Continue, although the file is good.
// The encoding before that takes minutes and is not needed: this test writes the journal and the copy itself.
//   real   - Continue ROUNDS times, each time closing the tab while ffmpeg runs, and count what the browser answers
//   forced - the first load fails (every browser, every run); the editor must try again and go on
//   broken - a file that is no video must still end with the message, and not try for ever
// Usage: BROWSER=webkit|chromium ROUNDS=20 node tools/testes/trabalhos/video-continue.cjs <site folder> <video.mp4>
const fs = require("fs"),
  http = require("http"),
  os = require("os"),
  path = require("path"),
  pw = require("playwright");
const BROWSER = process.env.BROWSER || "chromium",
  ROUNDS = +(process.env.ROUNDS || 20);
const [root, video] = process.argv.slice(2);
const TYPES = {
  ".js": "text/javascript",
  ".html": "text/html",
  ".json": "application/json",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".mp4": "video/mp4",
};
const JOB = "continuetest",
  NAME = "v.mp4";

function serve(request, response) {
  const url = decodeURIComponent(request.url.split("?")[0]);
  let file = url === "/source.mp4" ? video : path.join(root, url);
  if (file.endsWith("/")) file += "index.html";
  if (!fs.existsSync(file)) {
    response.writeHead(404);
    return response.end();
  }
  response.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(response);
}

// Runs in the page: keeps every error of the player, and can spoil its first load
function watchPlayer(spoil) {
  window.__errors = [];
  addEventListener(
    "error",
    (event) => {
      const player = event.target;
      if (player.id !== "video") return;
      const { code, message } = player.error || {};
      window.__errors.push({ code, message, network: player.networkState, ms: Math.round(performance.now()) });
    },
    true,
  );
  if (!spoil) return;
  const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
  let spoiled = false;
  Object.defineProperty(HTMLMediaElement.prototype, "src", {
    ...src,
    set(value) {
      const first = this.id === "video" && !spoiled;
      if (first) spoiled = true;
      src.set.call(this, first ? URL.createObjectURL(new Blob(["no video"], { type: "video/mp4" })) : value);
    },
  });
}

// Runs in the page: the state an export leaves behind when its tab closes
async function leaveUnfinished({ job, name, broken }) {
  const jobs = window.InkTrabalhos;
  const source = broken ? new Blob([new Uint8Array(1 << 20)]) : await (await fetch("/source.mp4")).blob();
  await jobs.disponivel();
  await jobs.guardar(job, ".src", source);
  await jobs.gravar(job, {
    app: "video-ff",
    nome: name,
    tamanho: source.size,
    tipo: "video/mp4",
    copia: true,
    pedido: { ini: 0, fim: 75, som: true, altura: 720 },
    fps: 30,
    quadros: 900,
    total: 2250,
    n: 3,
    feitas: 0,
    parte: 0,
  });
}

// Runs in the page after a failure: is the same address good a moment later, and is a new address of the same file?
async function tryAgain({ job, name }) {
  const load = (url) =>
    new Promise((done) => {
      const player = document.createElement("video");
      const start = performance.now();
      const end = (what) => done(`${what} after ${Math.round(performance.now() - start)} ms`);
      player.onloadedmetadata = () => end("opens");
      player.onerror = () => end(`error ${player.error.code} ${player.error.message}`);
      setTimeout(() => end("no answer"), 10000);
      player.preload = "auto";
      player.src = url;
    });
  const out = [];
  const t0 = performance.now();
  const note = (k, v) => out.push(k + " @" + Math.round(performance.now() - t0) + ": " + v);
  const main = document.getElementById("video");
  const fresh = () => window.InkTrabalhos.copia(job, name, "video/mp4");
  const f = await fresh();
  let s1 = performance.now();
  const head = new Uint8Array(await f.slice(0, 64).arrayBuffer());
  const tail = new Uint8Array(await f.slice(f.size - 200000).arrayBuffer());
  note("bytes", String.fromCharCode(...head.slice(4, 12)) + " tail " + tail.length + " in " + Math.round(performance.now() - s1) + " ms");
  note("same", await load(main.src));
  note("http", await load("/source.mp4"));
  note("fresh", await load(URL.createObjectURL(await fresh())));
  s1 = performance.now();
  const mem = new Blob([await (await fresh()).arrayBuffer()], { type: "video/mp4" });
  note("memory read", Math.round(performance.now() - s1) + " ms");
  note("memory", await load(URL.createObjectURL(mem)));
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    note("fresh", await load(URL.createObjectURL(await fresh())));
  }
  return out;
}

const title = (page) => page.evaluate(() => document.getElementById("p-titulo").textContent);

async function tapContinue(context, address, spoil) {
  const page = await context.newPage();
  await page.addInitScript(watchPlayer, spoil);
  await page.goto(address);
  await page.waitForFunction(() => /Unfinished/.test(document.getElementById("p-titulo").textContent));
  const start = Date.now();
  await page.click("#p-botoes .principal");
  await page
    .waitForFunction(() => /Exporting|Could not/.test(document.getElementById("p-titulo").textContent))
    .catch(() => {});
  return { page, ms: Date.now() - start, title: await title(page) };
}

async function realRounds(context, address) {
  let opened = 0;
  for (let round = 1; round <= ROUNDS; round++) {
    const result = await tapContinue(context, address, false);
    const { page } = result;
    await page.waitForTimeout(2000); // the export is running: a late error of the player shows here
    result.title = await title(page);
    const errors = await page.evaluate(() => window.__errors);
    const good = /Exporting/.test(result.title);
    if (good) opened++;
    console.log(new Date().toISOString(), `round ${round}: ${result.title}, ${result.ms} ms, player errors ${JSON.stringify(errors)}`);
    if (!good) console.log("  tried again:", JSON.stringify(await page.evaluate(tryAgain, { job: JOB, name: NAME })));
    if (!good) {
      await page.reload();
      await page.waitForFunction(() => /Unfinished/.test(document.getElementById("p-titulo").textContent));
      await page.click("#p-botoes .principal");
      await page.waitForTimeout(4000);
      console.log("  after reload:", await title(page));
    }
    await page.close();
  }
  return opened;
}

(async () => {
  const server = http.createServer(serve).listen(0, "127.0.0.1");
  await new Promise((ready) => server.once("listening", ready));
  const address = `http://127.0.0.1:${server.address().port}/apps/video/cortar/?motor=ffmpeg`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "video-continue-"));
  const context = await pw[BROWSER].launchPersistentContext(profile, {});
  context.setDefaultTimeout(60000);
  const first = await context.newPage(); // stays open: WebKit ends the context when its last page closes
  await first.goto(address);
  await first.evaluate(leaveUnfinished, { job: JOB, name: NAME });

  const lines = [];
  const check = (good, text) => lines.push([good, `${good ? "OK  " : "FAIL"} ${text}`]);

  const opened = await realRounds(context, address);
  check(opened === ROUNDS, `real: the kept copy opened ${opened} of ${ROUNDS} times (bigger is better)`);

  const forced = await tapContinue(context, address, true);
  check(/Exporting/.test(forced.title), `forced: first load fails, then "${forced.title}" after ${forced.ms} ms`);
  await forced.page.close();

  await first.evaluate(leaveUnfinished, { job: JOB, name: NAME, broken: true });
  const broken = await tapContinue(context, address, false);
  const told = /Could not open/.test(broken.title);
  check(told, `broken: a file that is no video ends with "${broken.title}" after ${broken.ms} ms`);

  console.log(`=== SUMMARY ===\n${BROWSER}, copy of ${fs.statSync(video).size >> 20} MB`);
  for (const [, line] of lines) console.log(line);
  await context.close();
  fs.rmSync(profile, { recursive: true, force: true });
  server.close();
  process.exitCode = lines.every(([good]) => good) ? 0 : 1;
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
