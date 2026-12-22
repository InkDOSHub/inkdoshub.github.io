// JOBS-JOURNAL test (tools/testes/trabalhos, workflow trabalhos.yml): a job is cut by closing its tab, then continued.
// BROWSER=webkit|chromium. Each case prints what it saw; the workflow checks the output files.
const pw = require("playwright"),
  chromium = pw[process.env.BROWSER || "chromium"],
  WK = process.env.BROWSER === "webkit";
const fs = require("fs"),
  http = require("http"),
  path = require("path");
const [root, dirIn, killAt, outp] = process.argv.slice(2);
(async () => {
  const T = {
    ".js": "text/javascript",
    ".html": "text/html",
    ".json": "application/json",
    ".css": "text/css",
    ".wasm": "application/wasm",
    ".svg": "image/svg+xml",
  };
  const srv = http
    .createServer((q, r) => {
      let f = path.join(root, decodeURIComponent(q.url.split("?")[0]));
      if (f.endsWith("/")) f += "index.html";
      fs.readFile(f, (e, d) => {
        if (e) {
          r.writeHead(404);
          return r.end();
        }
        r.writeHead(200, { "content-type": T[path.extname(f)] || "application/octet-stream" });
        r.end(d);
      });
    })
    .listen(8770);
  fs.rmSync(path.join(path.dirname(dirIn), "prof3"), { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(require("os").tmpdir(), "tj-")), {});
  await ctx.newPage();
  await ctx.addInitScript(() => {
    window.showDirectoryPicker = undefined;
    window.showSaveFilePicker = undefined;
  });
  const U = "http://localhost:8770/apps/zip/",
    files = fs
      .readdirSync(dirIn)
      .sort()
      .map((f) => path.join(dirIn, f));
  const st = (p) =>
    p.evaluate(
      () => document.getElementById("trab-texto").textContent + " | " + document.getElementById("msg").textContent,
    );
  let p = await ctx.newPage();
  p.on("console", (m) => {
    if (m.type() === "error") console.log("console:", m.text().slice(0, 200));
  });
  await p.goto(U);
  await p.setInputFiles("#mais", files);
  await p.waitForSelector("#criar:not([hidden])");
  await p.selectOption("#c-formato", "zip");
  await p.fill("#c-nome", "saida");
  const t0 = Date.now();
  await p.click("#c-ir");
  if (+killAt) {
    await p.waitForFunction(
      (at) =>
        /Compressing/.test(document.getElementById("trab-texto").textContent) &&
        parseFloat(document.getElementById("trab-barra").style.width) >= at,
      +killAt,
      { timeout: 2400000, polling: 50 },
    );
    console.log("killing at:", await st(p), Math.round((Date.now() - t0) / 1000), "s");
    await p.close();
    p = await ctx.newPage();
    p.on("console", (m) => {
      if (m.type() === "error") console.log("console:", m.text().slice(0, 200));
    });
    await p.goto(U);
    await p.waitForSelector("#pendente:not([hidden])", { timeout: 20000 });
    console.log("reopen:", await p.$eval("#pendente-texto", (e) => e.textContent));
    const [fc] = await Promise.all([
      p.waitForEvent("filechooser", { timeout: 8000 }).catch(() => null),
      p.click("#pendente-ir"),
    ]);
    if (fc) {
      console.log("asked to choose again");
      await fc.setFiles(files);
    } else console.log("continued alone");
  }
  await p.waitForFunction(
    () =>
      /Archive ready/.test(document.getElementById("pronto").textContent) ||
      /error|failed|missing/i.test(document.getElementById("msg").textContent),
    null,
    { timeout: 2400000 },
  );
  console.log(
    "end:",
    await p.$eval("#pronto p", (e) => e.textContent).catch(() => ""),
    "|",
    await st(p),
    "| s",
    Math.round((Date.now() - t0) / 1000),
  );
  await p.waitForTimeout(1000);
  const size = await p.evaluate(
    async () =>
      (
        await (
          await (await (await navigator.storage.getDirectory()).getDirectoryHandle("zip")).getFileHandle("saida.zip")
        ).getFile()
      ).size,
  );
  const buf = [];
  for (let o = 0; o < size; o += 16 << 20)
    buf.push(
      await p.evaluate(async (o) => {
        const f = await (
          await (await (await navigator.storage.getDirectory()).getDirectoryHandle("zip")).getFileHandle("saida.zip")
        ).getFile();
        const u = new Uint8Array(await f.slice(o, o + (16 << 20)).arrayBuffer());
        let s = "";
        for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
        return btoa(s);
      }, o),
    );
  fs.writeFileSync(outp, Buffer.concat(buf.map((x) => Buffer.from(x, "base64"))));
  console.log("url", p.url());
  console.log(
    "trabalhos:",
    JSON.stringify(
      await p.evaluate(async () => {
        const o = [];
        try {
          for await (const [m] of (
            await (await navigator.storage.getDirectory()).getDirectoryHandle("trabalhos")
          ).entries())
            o.push(m);
        } catch (_) {}
        return o;
      }),
    ),
  );
  await ctx.close();
  srv.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
