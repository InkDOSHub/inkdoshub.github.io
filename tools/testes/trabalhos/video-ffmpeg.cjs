// JOBS-JOURNAL test (tools/testes/trabalhos, workflow trabalhos.yml): a job is cut by closing its tab, then continued.
// BROWSER=webkit|chromium. Each case prints what it saw; the workflow checks the output files.
const pw = require("playwright"),
  chromium = pw[process.env.BROWSER || "chromium"],
  WK = process.env.BROWSER === "webkit";
const fs = require("fs"),
  http = require("http"),
  path = require("path");
const [root, vid, outp, killAt] = process.argv.slice(2);
(async () => {
  const srv = http
    .createServer((q, r) => {
      const f = path.join(root, decodeURIComponent(q.url.split("?")[0]));
      const ff = f.endsWith("/") ? f + "index.html" : f;
      fs.readFile(ff, (e, d) => {
        if (e) {
          r.writeHead(404);
          return r.end();
        }
        r.writeHead(200, {
          "content-type":
            {
              ".js": "text/javascript",
              ".html": "text/html",
              ".json": "application/json",
              ".css": "text/css",
              ".wasm": "application/wasm",
            }[path.extname(ff)] || "application/octet-stream",
        });
        r.end(d);
      });
    })
    .listen(8767);
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(require("os").tmpdir(), "tj-")), {});
  const b = ctx;
  await ctx.newPage(); // a spare tab: WebKit ends a persistent context when its last page closes
  const hook = () => {
    const W = window.Worker;
    window.Worker = function (u, o) {
      const w = new W(u, o);
      w.addEventListener("message", (e) => {
        if (e.data && e.data.tipo === "pronto") window.__pronto = e.data;
      });
      return w;
    };
  };
  await ctx.addInitScript(hook);
  const U = "http://localhost:8767/apps/video/cortar/?escolher=novo&motor=ffmpeg";
  const txt = (p) =>
    p.evaluate(
      () => document.getElementById("p-titulo").textContent + " | " + document.getElementById("p-texto").textContent,
    );
  let p = await ctx.newPage();
  p.on("console", (m) => {
    if (m.type() === "error") console.log("console:", m.text());
  });
  await p.goto(U);
  await p.waitForSelector("#p-botoes .principal");
  let [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click("#p-botoes .principal")]);
  await fc.setFiles(vid);
  await p.waitForSelector("#exportar:not([disabled])");
  await p.click('#qualidade [data-h="720"]');
  await p.click("#exportar");
  console.log("first:", await txt(p));
  await p.waitForFunction(
    (at) => {
      const m = document.getElementById("p-texto").textContent.match(/ffmpeg\) · (\d+)%/);
      return m && +m[1] >= at;
    },
    +killAt,
    { timeout: 2400000 },
  );
  console.log("killing at:", await txt(p));
  await p.close(); // the tab goes away with no warning
  p = await ctx.newPage();
  p.on("console", (m) => {
    if (m.type() === "error") console.log("console:", m.text());
  });
  await p.goto(U);
  await p.waitForFunction(() => /Unfinished/.test(document.getElementById("p-titulo").textContent), null, {
    timeout: 20000,
  });
  console.log("reopen:", await txt(p));
  await p.click("#p-botoes .principal");
  await p.waitForTimeout(1500);
  if (/Choose .* again/.test(await txt(p))) {
    console.log("asked to choose again");
    [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click("#p-botoes .principal")]);
    await fc.setFiles(vid);
  } else console.log("continued alone:", await txt(p));
  await p.waitForFunction(() => /Done|Could not/.test(document.getElementById("p-titulo").textContent), null, {
    timeout: 2400000,
  });
  console.log("end:", await txt(p));
  // the result is read in 16 MB slices (a 3 GB source makes a big file)
  const size = await p.evaluate(() => window.__pronto.blob.size),
    fd = fs.openSync(outp, "w");
  for (let o = 0; o < size; o += 16 << 20)
    fs.writeSync(
      fd,
      Buffer.from(
        await p.evaluate(async (o) => {
          const u = new Uint8Array(await window.__pronto.blob.slice(o, o + (16 << 20)).arrayBuffer());
          let s = "";
          for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
          return btoa(s);
        }, o),
        "base64",
      ),
    );
  fs.closeSync(fd);
  console.log(
    "opfs after:",
    JSON.stringify(
      await p.evaluate(async () => {
        const r = await navigator.storage.getDirectory(),
          o = {};
        for await (const [n, h] of r.entries()) {
          if (h.kind === "directory") {
            o[n] = [];
            for await (const [m] of h.entries()) o[n].push(m);
          }
        }
        return o;
      }),
    ),
  );
  // the Video list opens it from the disk
  const lst = await p.evaluate(async () =>
    (await InkBiblioteca("inkdoshub-video").listar()).map(
      (i) => i.nome + " " + i.tamanho + " " + (i.opfs || "idb") + " blob=" + (i.blob && i.blob.size),
    ),
  );
  console.log("list:", JSON.stringify(lst));
  await b.close();
  srv.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
