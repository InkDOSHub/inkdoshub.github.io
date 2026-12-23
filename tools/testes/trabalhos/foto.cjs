// JOBS-JOURNAL test (tools/testes/trabalhos, workflow trabalhos.yml): a job is cut by closing its tab, then continued.
// BROWSER=webkit|chromium. Each case prints what it saw; the workflow checks the output files.
const pw = require("playwright"),
  chromium = pw[process.env.BROWSER || "chromium"],
  WK = process.env.BROWSER === "webkit";
const fs = require("fs"),
  http = require("http"),
  path = require("path");
const [root, foto, modo, saida] = process.argv.slice(2);
// the editor alone, without the Photos page: the same files in the same order as apps/foto/index.html loads them
const photos = fs.readFileSync(path.join(root, "apps/foto/index.html"), "utf8");
const scripts = [...photos.matchAll(/src="(edit[\w-]*\.js)/g)].map(
  ([, file]) => `<script src="/apps/foto/${file}"></script>`,
);
const html = `<!doctype html><body><div id="edicao"></div>${scripts.join("")}</body>`;
(async () => {
  const srv = http
    .createServer((q, r) => {
      const u = decodeURIComponent(q.url.split("?")[0]);
      if (u === "/t.html") {
        r.writeHead(200, { "content-type": "text/html" });
        return r.end(html);
      }
      if (u === "/foto.jpg") {
        r.writeHead(200, { "content-type": "image/jpeg" });
        return r.end(fs.readFileSync(foto));
      }
      fs.readFile(path.join(root, u), (e, d) => {
        if (e) {
          r.writeHead(404);
          return r.end();
        }
        r.writeHead(200, { "content-type": u.endsWith(".js") ? "text/javascript" : "application/octet-stream" });
        r.end(d);
      });
    })
    .listen(8770);
  const b = await chromium.launch(WK ? {} : { args: ["--enable-gpu", "--use-angle=swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1000, height: 800 } });
  p.on("console", (m) => console.log("console:", m.text()));
  p.on("pageerror", (e) => console.log("err", e.message));
  await p.goto("http://localhost:8770/t.html" + (modo === "cpu" ? "?gpu=0" : ""));
  const r = await p.evaluate(async () => {
    const o = {};
    let t = performance.now();
    const blob = await (await fetch("/foto.jpg")).blob();
    const url = URL.createObjectURL(blob);
    let done;
    const fim = new Promise((ok) => {
      done = ok;
    });
    InkEditorFoto.abrir(url, (c) => done(c));
    await new Promise((ok) => {
      const k = () =>
        document.getElementById("fe-tela") && document.getElementById("fe-tela").width > 1 ? ok() : setTimeout(k, 20);
      k();
    });
    o.abrir = Math.round(performance.now() - t);
    for (const [id, v] of [
      ["exposicao", 30],
      ["saturacao", 40],
      ["calor", 20],
    ]) {
      const e = document.getElementById("fe-" + id);
      e.value = v;
      e.dispatchEvent(new Event("input"));
    }
    t = performance.now();
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    await new Promise((ok) => setTimeout(ok, 50));
    o.previa = Math.round(performance.now() - t);
    t = performance.now();
    document.getElementById("fe-salvar").click();
    const c = await fim;
    o.salvar = Math.round(performance.now() - t);
    o.saida = c ? c.width + "x" + c.height : String(c);
    t = performance.now();
    const jb = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.92));
    o.jpeg = Math.round(performance.now() - t);
    o.mb = +(jb.size / 1e6).toFixed(1);
    const d = document.createElement("canvas");
    d.width = 1000;
    d.height = Math.round((1000 * c.height) / c.width);
    const dg = d.getContext("2d");
    dg.drawImage(c, 0, 0, d.width, d.height);
    o.amostra = d.toDataURL("image/png");
    return o;
  });
  fs.writeFileSync(saida, Buffer.from(r.amostra.split(",")[1], "base64"));
  delete r.amostra;
  console.log(modo, JSON.stringify(r));
  await b.close();
  srv.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
