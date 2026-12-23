// JOBS-JOURNAL test (tools/testes/trabalhos, workflow trabalhos.yml): a job is cut by closing its tab, then continued.
// BROWSER=webkit|chromium. Each case prints what it saw; the workflow checks the output files.
const pw = require("playwright"),
  chromium = pw[process.env.BROWSER || "chromium"],
  WK = process.env.BROWSER === "webkit";
const fs = require("fs"),
  http = require("http"),
  path = require("path"),
  crypto = require("crypto");
const [root, arq, killAt] = process.argv.slice(2);
// serves the site folder
function serveSite() {
  const T = {
    ".js": "text/javascript",
    ".html": "text/html",
    ".json": "application/json",
    ".css": "text/css",
    ".wasm": "application/wasm",
    ".svg": "image/svg+xml",
  };
  return http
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
    .listen(8768);
}
// what the page says now
const st = (p) =>
  p.evaluate(
    () =>
      (document.getElementById("trab-texto") || {}).textContent + " | " + document.getElementById("msg").textContent,
  );

// after "Continue": prints the progress until the job ends
async function followJob(p) {
  for (
    let i = 0;
    i < 40 &&
    !(await p.evaluate(
      () =>
        /extracted:|Ready:/.test(document.getElementById("pronto").textContent) ||
        /incomplete|error|failed/i.test(document.getElementById("msg").textContent),
    ));
    i++
  ) {
    await p.waitForTimeout(i < 3 ? 10000 : 60000);
    console.log(
      "t",
      i,
      await st(p),
      "| pronto:",
      await p.evaluate(
        () =>
          document.getElementById("pronto").hidden + " " + document.getElementById("pronto").textContent.slice(0, 80),
      ),
    );
  }
}
async function printAfter(p) {
  console.log(
    "after:",
    await st(p),
    "|",
    await p.evaluate(() => document.getElementById("arq-info").textContent),
    "| trab",
    JSON.stringify(
      await p.evaluate(async () => {
        const o = [];
        try {
          for await (const [m, h] of (
            await (await navigator.storage.getDirectory()).getDirectoryHandle("trabalhos")
          ).entries())
            o.push(m + " " + (await h.getFile()).size);
        } catch (_) {}
        return o;
      }),
    ),
  );
}
// SHA-256 of every file that the page extracted
async function extractedSums(p) {
  return p.evaluate(async () => {
    const r = await navigator.storage.getDirectory(),
      z = await r.getDirectoryHandle("zip"),
      out = [];
    async function anda(d, pre) {
      for await (const [n, h] of d.entries()) {
        if (h.kind === "directory") await anda(h, pre + n + "/");
        else {
          const f = await h.getFile();
          const x = new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()));
          out.push([...x].map((v) => v.toString(16).padStart(2, "0")).join("") + "  ./" + pre + n);
        }
      }
    }
    for await (const [n, h] of z.entries()) await anda(h, "");
    return out.sort((a, b) => a.slice(66).localeCompare(b.slice(66)));
  });
}
function compareSums(sums) {
  const want = fs
    .readFileSync(path.join(path.dirname(arq), "sums.txt"), "utf8")
    .trim()
    .split("\n")
    .sort((a, b) => a.slice(66).localeCompare(b.slice(66)));
  const nz = (l) => l.replace(/  \.\//, "  "),
    got = new Set(sums.map(nz)),
    bad = want.map(nz).filter((l) => !got.has(l)); // the same 'hash  name' form on both sides
  console.log(
    "files",
    sums.length,
    "of",
    want.length,
    "all equal:",
    sums.length === want.length && !bad.length,
    bad.length
      ? "differ: " +
          bad
            .slice(0, 5)
            .map((l) => l.slice(66))
            .join(", ")
      : "",
  );
}
(async () => {
  const srv = serveSite();
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(require("os").tmpdir(), "tj-")), {});
  const b = ctx;
  await ctx.newPage();
  await ctx.addInitScript(() => {
    delete window.showDirectoryPicker;
    window.showDirectoryPicker = undefined;
    window.showSaveFilePicker = undefined;
  });
  const U = "http://localhost:8768/apps/zip/";
  let p = await ctx.newPage();
  p.on("console", (m) => {
    if (m.type() === "error") console.log("console:", m.text().slice(0, 200));
  });
  await p.goto(U);
  await p.setInputFiles("#arquivos", arq);
  await p.waitForFunction(() => /files/.test(document.getElementById("arq-info").textContent), null, {
    timeout: 60000,
  });
  console.log("opened:", await p.$eval("#arq-info", (e) => e.textContent));
  const t0 = Date.now();
  await p.click("#extrair");
  if (+killAt) {
    await p.waitForFunction(
      (at) =>
        /Extracting/.test(document.getElementById("trab-texto").textContent) &&
        parseFloat(document.getElementById("trab-barra").style.width) >= at,
      +killAt,
      { timeout: 2400000, polling: 50 },
    );
    console.log("killing at:", await st(p));
    await p.close();
    p = await ctx.newPage();
    p.on("console", (m) => {
      if (m.type() === "error") console.log("console:", m.text().slice(0, 200));
    });
    await p.goto(U);
    await p.waitForSelector("#pendente:not([hidden])", { timeout: 20000 });
    console.log("reopen:", await p.$eval("#pendente-texto", (e) => e.textContent));
    p.on("crash", () => console.log("PAGE CRASH"));
    p.on("close", () => console.log("page closed at", Date.now() - t0));
    const [fc] = await Promise.all([
      p.waitForEvent("filechooser", { timeout: 8000 }).catch(() => null),
      p.click("#pendente-ir"),
    ]);
    console.log("clicked continue");
    if (fc) {
      console.log("asked to choose again");
      await fc.setFiles(arq);
    } else console.log("continued alone");
    await followJob(p);
    await printAfter(p);
  }
  await p.waitForFunction(
    () =>
      /extracted:|Ready:/.test(document.getElementById("pronto").textContent) ||
      /incomplete|error|failed/i.test(document.getElementById("msg").textContent),
    null,
    { timeout: 2400000 },
  );
  console.log(
    "end:",
    await p.$eval("#pronto p", (e) => e.textContent),
    "| msg",
    await p.$eval("#msg", (e) => e.textContent),
    "| s",
    Math.round((Date.now() - t0) / 1000),
  );
  compareSums(await extractedSums(p));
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
  // close results: kept files and the job go away
  await p.click("#fechar").catch(() => {});
  await p.evaluate(() => {
    const b = document.querySelector("#pronto");
  });
  await b.close();
  srv.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
