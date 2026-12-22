// JOBS-JOURNAL test (tools/testes/trabalhos, workflow trabalhos.yml): a job is cut by closing its tab, then continued.
// BROWSER=webkit|chromium. Each case prints what it saw; the workflow checks the output files.
const pw = require("playwright"),
  chromium = pw[process.env.BROWSER || "chromium"],
  WK = process.env.BROWSER === "webkit";
const fs = require("fs"),
  http = require("http"),
  path = require("path");
const [root, mod, aud, killAt, outp] = process.argv.slice(2);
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
      let u = decodeURIComponent(q.url.split("?")[0]);
      let f = u.startsWith("/apps/gravador/modelos/") ? path.join(mod, path.basename(u)) : path.join(root, u);
      if (f.endsWith("/")) f += "index.html";
      fs.readFile(f, (e, d) => {
        if (e) {
          r.writeHead(404);
          return r.end();
        }
        r.writeHead(200, {
          "content-type": T[path.extname(f)] || "application/octet-stream",
          "cross-origin-opener-policy": "same-origin",
          "cross-origin-embedder-policy": "require-corp",
          "cross-origin-resource-policy": "same-origin",
        });
        r.end(d);
      });
    })
    .listen(8767);
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(require("os").tmpdir(), "tj-")), {});
  const b = ctx;
  await ctx.newPage(); // a spare tab: WebKit ends a persistent context when its last page closes
  const U = "http://localhost:8767/apps/gravador/";
  const st = (p) => p.evaluate(() => document.getElementById("tr-estado").textContent);
  let p = await ctx.newPage();
  p.on("console", (m) => {
    if (m.type() === "error") console.log("console:", m.text().slice(0, 200));
  });
  await p.goto(U);
  await p.evaluate(() => document.querySelector('#modos [data-modo="transcrever"]').click());
  await p.selectOption("#tr-modelo", "tiny");
  await p.selectOption("#tr-idioma", "en").catch(() => {});
  const t0 = Date.now();
  await p.setInputFiles("#tr-arquivo", aud);
  if (+killAt) {
    await p.waitForFunction(
      (at) => {
        const m = document.getElementById("tr-estado").textContent.match(/(\d+)%/);
        return /Transcrib/.test(document.getElementById("tr-estado").textContent) && m && +m[1] >= at;
      },
      +killAt,
      { timeout: 2400000 },
    );
    console.log("killing at:", await st(p));
    await p.close();
    p = await ctx.newPage();
    p.on("console", (m) => {
      if (m.type() === "error") console.log("console:", m.text().slice(0, 200));
    });
    await p.goto(U);
    await p.waitForSelector("#tr-pendente:not([hidden])", { timeout: 20000 });
    console.log("reopen:", await p.$eval("#tr-pendente-texto", (e) => e.textContent));
    await p.click("#tr-continuar");
  }
  await p.waitForFunction(
    () => /Done in|No speech|Could not|failed/.test(document.getElementById("tr-estado").textContent),
    null,
    { timeout: 2400000 },
  );
  console.log("end:", await st(p), "wall", Math.round((Date.now() - t0) / 1000), "s");
  const txt = await p.$eval("#tr-texto", (e) => e.value);
  fs.writeFileSync(outp, txt);
  console.log(
    "opfs:",
    JSON.stringify(
      await p.evaluate(async () => {
        const r = await navigator.storage.getDirectory(),
          o = [];
        try {
          for await (const [m] of (await r.getDirectoryHandle("trabalhos")).entries()) o.push(m);
        } catch (_) {}
        return o;
      }),
    ),
  );
  // reopen once more: the finished text comes back
  const p2 = await ctx.newPage();
  await p2.goto(U);
  await p2.waitForTimeout(2500);
  console.log(
    "after reopen:",
    await st(p2),
    "| text lines",
    (await p2.$eval("#tr-texto", (e) => e.value)).split("\n").length,
  );
  await b.close();
  srv.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
