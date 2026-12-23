// Test everything: the steps about the site itself: offline copy, links, and every app opens without an error.
const SiteSteps = (function () {
  "use strict";
  const { sleep, state } = ResultList;
  const { abrir } = AppFrame;

  // ---------- 0. offline copy ----------
  async function copiaOffline() {
    let m = null;
    try {
      const c = await caches.open("inkdoshub-offline");
      const r = await c.match(location.origin + "/__offline__/manifesto.json");
      m = r && (await r.json());
    } catch (_) {}
    if (!m) return "no offline copy on this device: the apps come from the site";
    const site = await (await fetch("/inicio/manifesto.json?inkoff", { cache: "no-store" })).json();
    const hoje = {};
    for (const g of site.grupos) for (const a of g.arquivos) hoje[a[0]] = a[2];
    const velhos = {};
    let n = 0;
    for (const g of m.grupos)
      for (const a of g.arquivos)
        if (a[2] && hoje[a[0]] && hoje[a[0]] !== a[2]) {
          n++;
          velhos[g.nome || g.id] = 1;
        }
    if (n)
      throw new Error(
        "the offline copy on this device is older than the site: " +
          n +
          " file(s) in " +
          Object.keys(velhos).join(", ") +
          '. The apps below run that older copy. Tap "Update" at the bottom of the Home screen, then test again.',
      );
    return "offline copy up to date";
  }

  // ---------- 1. pages and links ----------
  async function links() {
    const base = location.origin + "/";
    const casa = await (await fetch(base + "?inkoff", { cache: "no-store" })).text();
    const hrefs = (html, de) =>
      [...html.matchAll(/(?:href|src)="([^"#]+)"/g)]
        .map((m) => {
          try {
            return new URL(m[1], de).href;
          } catch (_) {
            return null;
          }
        })
        .filter((u) => u && u.startsWith(location.origin));
    const paginas = [
      ...new Set(hrefs(casa, base).filter((u) => !/\.(png|ico|css|js|webmanifest|svg|json)(\?|$)/.test(u))),
    ];
    const todos = new Set(hrefs(casa, base)),
      ruins = [];
    for (const p of paginas) {
      const r = await fetch(p + (p.includes("?") ? "&" : "?") + "inkoff", { cache: "no-store" }).catch(() => null);
      if (!r || !r.ok) {
        ruins.push((r ? r.status : "net") + " " + p.replace(location.origin, ""));
        continue;
      }
      if (/html/.test(r.headers.get("content-type") || "")) {
        const fim = r.url;
        for (const u of hrefs(await r.text(), fim)) todos.add(u);
      }
    }
    const lista = [...todos].filter((u) => !paginas.includes(u));
    let i = 0;
    const n = lista.length;
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        while (i < n) {
          const u = lista[i++];
          const r = await fetch(u + (u.includes("?") ? "&" : "?") + "inkoff", { cache: "no-store" }).catch(() => null);
          if (!r || !r.ok) ruins.push((r ? r.status : "net") + " " + u.replace(location.origin, ""));
          else if (r.body) r.body.cancel().catch(() => {});
        }
      }),
    );
    if (ruins.length)
      throw new Error(ruins.length + " broken of " + (paginas.length + n) + ": " + ruins.slice(0, 6).join(", "));
    return paginas.length + n + " pages and files, all OK";
  }

  const APPS = [
    ["InkTools", "/apps/inktools/"],
    ["Transfer", "/apps/transferir/"],
    ["Photos", "/apps/foto/"],
    ["Video", "/apps/video/"],
    ["Recorder", "/apps/gravador/"],
    ["Music", "/apps/musica/"],
    ["Code", "/apps/codigo/"],
    ["Commands", "/apps/comandos/"],
    ["Archives", "/apps/zip/"],
    ["Security", "/apps/seguranca/"],
    ["PDF check", "/apps/seguranca/pdf"],
    ["Documents", "/inkdos/apps/documents/?suite=1"],
    ["Spreadsheets", "/inkdos/apps/spreadsheets/?suite=1"],
    ["Presentations", "/inkdos/apps/presentations/?suite=1"],
    ["EPUB", "/inkdos/apps/epub/?suite=1"],
    ["PDF", "/inkdos/apps/pdf/?suite=1"],
    ["Text", "/inkdos/apps/txt/?suite=1"],
    ["InkCam", "/InkCam/"],
    ["InkBench", "/InkBench/"],
  ];

  async function abreApp(url) {
    state.erros = [];
    const w = await abrir(url);
    await sleep(1500);
    const d = w.document;
    if (!d.body || d.body.innerText.trim().length < 3) throw new Error("empty page");
    if (state.erros.length) throw new Error(state.erros.slice(0, 2).join(" | "));
    return (d.title || "").slice(0, 60);
  }

  return { copiaOffline, links, APPS, abreApp };
})();
