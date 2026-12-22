// JOBS-JOURNAL test (tools/testes/trabalhos, workflow trabalhos.yml): a job is cut by closing its tab, then continued.
// BROWSER=webkit|chromium. Each case prints what it saw; the workflow checks the output files.
const pw = require("playwright"),
  chromium = pw[process.env.BROWSER || "chromium"],
  WK = process.env.BROWSER === "webkit";
const fs = require("fs"),
  http = require("http"),
  path = require("path"),
  os = require("os");
const [root, foto] = process.argv.slice(2);
(async () => {
  const T = {
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".html": "text/html",
    ".json": "application/json",
    ".css": "text/css",
    ".wasm": "application/wasm",
    ".svg": "image/svg+xml",
  };
  const srv = http
    .createServer((q, r) => {
      const u0 = decodeURIComponent(q.url.split("?")[0]);
      const f = u0.startsWith("/InkShell/") ? path.join(process.env.SHELL_ROOT, u0.slice(10)) : path.join(root, u0);
      const ff = f.endsWith("/") ? f + "index.html" : f;
      fs.readFile(ff, (e, d) => {
        if (e) {
          r.writeHead(404);
          return r.end();
        }
        r.writeHead(200, { "content-type": T[path.extname(ff)] || "application/octet-stream" });
        r.end(d);
      });
    })
    .listen(8771);
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "it-")), {});
  await ctx.newPage();
  const U = "http://localhost:8771/apps/inktools/#resize";
  let p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("err", e.message));
  await p.goto(U);
  await p.waitForSelector("#pick");
  const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click("#pick")]);
  await fc.setFiles(foto);
  await p.click('#o-size [data-v="25%"]');
  await p.click("#go");
  const t0 = Date.now();
  await p.waitForFunction(
    () =>
      /Working/.test(document.getElementById("st").textContent) &&
      !/safe copy/.test(document.getElementById("st").textContent),
    null,
    { timeout: 60000 },
  );
  await p.waitForTimeout(1500);
  const st = await p.evaluate(() => document.getElementById("st").textContent);
  console.log("killing at", ((Date.now() - t0) / 1000).toFixed(1), "s:", st);
  const done = /Done/.test(st);
  await p.close();
  p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("err", e.message));
  await p.goto("http://localhost:8771/apps/inktools/");
  await p.waitForSelector("#pending", { timeout: 15000 });
  console.log("reopen:", await p.evaluate(() => document.getElementById("pending").textContent));
  await p.click("#pending .xt-go");
  await p.waitForFunction(() => /Done|error|Finished/i.test(document.getElementById("st").textContent), null, {
    timeout: 2400000,
  });
  const r = await p.evaluate(() => ({
    st: document.getElementById("st").textContent,
    out: [...document.querySelectorAll("#out li")].map((l) => l.textContent),
    size: document.querySelector("#o-size .on").dataset.v,
    hash: location.hash,
  }));
  console.log("end:", JSON.stringify(r));
  const left = await p.evaluate(async () => {
    const d = await (await navigator.storage.getDirectory()).getDirectoryHandle("trabalhos");
    const l = [];
    for await (const k of d.keys()) l.push(k);
    return l;
  });
  console.log("journal after:", JSON.stringify(left));
  const ok = !done && /Done/.test(r.st) && r.size === "25%" && r.out.length === 1 && left.length === 0;
  console.log(
    "=== SUMMARY ===\n" +
      (ok ? "OK" : "FAIL") +
      " INKTOOLS-JOURNAL: closed mid-run, Run again without a new pick, same options, journal removed",
  );
  await ctx.close();
  srv.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
