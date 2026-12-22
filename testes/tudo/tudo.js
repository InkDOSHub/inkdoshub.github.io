/* Hub "Test everything" (HUB-SELFTEST, 2026-12-18): one button runs every page, link and app function on this device.
   Apps load in a same-origin frame and are driven through their own page (file inputs filled with files made here, buttons
   clicked); results are checked by content (PDF page count, encryption, sha-256 of a transfer). Saving is caught in the frame
   (save window and share sheet replaced by a recorder), so no file lands in Downloads. What a test adds to an app's library
   (photos, music) is removed at the end. The last result stays in this tab's storage so a closed tab shows where it stopped. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const palco = $("palco"),
    palco2 = $("palco2");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const KEY = "ink-tudo-v1";
  const res = [];
  let t00 = 0;

  // ---------- result list ----------
  function linha(nome) {
    const li = document.createElement("li");
    li.className = "run";
    li.innerHTML = '<span class="s">…</span><span class="n"></span><span class="v"></span>';
    li.querySelector(".n").textContent = nome;
    $("passos").appendChild(li);
    li.scrollIntoView({ block: "nearest" });
    return li;
  }
  function guardar(extra) {
    try {
      localStorage.setItem(KEY, JSON.stringify({ res, extra: extra || null, ua: navigator.userAgent }));
    } catch (_) {}
  }
  const ONLY = (new URLSearchParams(location.search).get("only") || "").toLowerCase().split(",").filter(Boolean); // ?only=archives,terminal
  async function passo(grupo, nome, fn, limite = 120000) {
    if (ONLY.length && grupo !== "Setup" && grupo !== "Clean up" && !ONLY.includes(grupo.toLowerCase())) return null; // clean-up always runs
    const li = linha(grupo + " · " + nome),
      t0 = performance.now();
    guardar(grupo + " · " + nome);
    let ok = false,
      nota = "";
    try {
      const r = await Promise.race([
        fn(),
        sleep(limite).then(() => {
          throw new Error("no answer in " + Math.round(limite / 1000) + " s");
        }),
      ]);
      if (r === "skip") {
        ok = null;
        nota = "skipped";
      } else {
        ok = r !== false;
        nota = typeof r === "string" ? r : "";
      }
    } catch (e) {
      nota = String((e && e.message) || e).slice(0, 240);
    }
    const s = ((performance.now() - t0) / 1000).toFixed(1);
    li.className = ok === null ? "skip" : ok ? "ok" : "fail";
    li.querySelector(".s").textContent = ok === null ? "–" : ok ? "✓" : "✗";
    li.querySelector(".v").textContent = s + " s";
    if (nota) {
      const sm = document.createElement("small");
      sm.textContent = nota;
      li.querySelector(".n").appendChild(sm);
    }
    res.push({ g: grupo, n: nome, ok, s, nota });
    guardar();
    return ok;
  }

  // ---------- frame driving ----------
  const limpeza = []; // what to undo at the end: [name, function]
  let erros = [];
  function vigiar(w, tag) {
    try {
      w.addEventListener(
        "error",
        (e) =>
          erros.push(
            tag +
              ": " +
              (e.message ||
                (e.error && e.error.message) ||
                (e.target && e.target.src ? "could not load " + e.target.src : "error")) +
              (e.filename ? " @" + e.filename.split("/").pop() + ":" + e.lineno : ""),
          ),
        true,
      );
      w.addEventListener("unhandledrejection", (e) =>
        erros.push(tag + ": " + String((e.reason && e.reason.message) || e.reason).slice(0, 120)),
      );
      // saving is recorded, not delivered: no Downloads, no share sheet
      w.__salvos = [];
      // only the save paths this browser really has are replaced, so each app keeps the path it takes on this device;
      // a folder picker (computers) would wait for a person: the apps then take the same list-of-files path as on iPhone
      try {
        if (w.showDirectoryPicker) w.showDirectoryPicker = undefined;
      } catch (_) {}
      if (w.showSaveFilePicker)
        w.showSaveFilePicker = async (o) => ({
          name: (o && o.suggestedName) || "file",
          createWritable: async () => {
            const parts = [];
            return {
              write: async (d) => {
                parts.push(d && d.data !== undefined ? d.data : d);
              },
              close: async () => {
                const b = new Blob(parts);
                w.__salvos.push({ via: "save window", name: (o && o.suggestedName) || "file", size: b.size, blob: b });
              },
            };
          },
        });
      // a browser with neither (WebKit on Linux, older Safari) saves through a download link: caught here before the
      // page's download panel, so nothing lands in Downloads either
      w.addEventListener(
        "click",
        (e) => {
          const a = e.target && e.target.closest && e.target.closest("a[download]");
          if (!a || !/^(blob|data):/.test(a.href)) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          fetch(a.href)
            .then((r) => r.blob())
            .then((b) => w.__salvos.push({ via: "download", name: a.download || "file", size: b.size, blob: b }));
        },
        true,
      );
      if (w.navigator.share)
        try {
          Object.defineProperty(w.navigator, "share", {
            configurable: true,
            value: async (d) => {
              for (const f of (d && d.files) || [])
                w.__salvos.push({ via: "share", name: f.name, size: f.size, blob: f });
            },
          });
        } catch (_) {}
    } catch (_) {}
  }
  function abrir(url, fr = palco) {
    return new Promise((ok, bad) => {
      const to = setTimeout(() => bad(new Error("page did not load in 40 s")), 40000);
      fr.onload = () => {
        clearTimeout(to);
        const w = fr.contentWindow;
        vigiar(w, url.split("?")[0]);
        ok(w);
      };
      fr.src = url + (url.includes("#") ? "" : "");
    });
  }
  async function ate(fn, ms = 60000, passo = 150) {
    const fim = Date.now() + ms;
    for (;;) {
      let v;
      try {
        v = fn();
      } catch (_) {
        v = null;
      }
      if (v) return v;
      if (Date.now() > fim) throw new Error("waited " + Math.round(ms / 1000) + " s");
      await sleep(passo);
    }
  }
  function arquivos(input, files) {
    const w = input.ownerDocument.defaultView,
      dt = new w.DataTransfer();
    input.setAttribute("data-inkdos-no-resume", ""); // the document apps keep no copy of a test file in their Recent list
    for (const f of files) dt.items.add(new w.File([f], f.name, { type: f.type }));
    input.files = dt.files;
    input.dispatchEvent(new w.Event("change", { bubbles: true }));
    input.dispatchEvent(new w.Event("input", { bubbles: true }));
  }
  const clicar = (el) => {
    if (!el) throw new Error("button not found");
    el.click();
  };
  const visivel = (el) => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  const txt = async (b) => {
    const u = new Uint8Array(await b.arrayBuffer());
    let s = "";
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
    return s;
  };
  const sig = (s) =>
    s.startsWith("%PDF")
      ? "pdf"
      : s.startsWith("\x89PNG")
        ? "png"
        : s.charCodeAt(0) === 0xff && s.charCodeAt(1) === 0xd8
          ? "jpg"
          : s.startsWith("PK")
            ? "zip"
            : s.startsWith("7z")
              ? "7z"
              : "other";
  async function sha(b) {
    const h = await crypto.subtle.digest("SHA-256", await b.arrayBuffer());
    return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  // ---------- test files made here ----------
  function pdf(textos, o = {}) {
    const objs = [];
    const add = (s) => (objs.push(s), objs.length);
    const cat = add(""),
      pages = add(""),
      font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    const kids = textos.map((t) => {
      const st = "BT /F1 36 Tf 72 700 Td (" + t + ") Tj ET";
      const c = add("<< /Length " + st.length + " >>\nstream\n" + st + "\nendstream");
      return add(
        "<< /Type /Page /Parent " +
          pages +
          " 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 " +
          font +
          " 0 R >> >> /Contents " +
          c +
          " 0 R >>",
      );
    });
    objs[pages - 1] =
      "<< /Type /Pages /Kids [" + kids.map((k) => k + " 0 R").join(" ") + "] /Count " + kids.length + " >>";
    let extra = "";
    if (o.js) {
      const a = add("<< /S /JavaScript /JS (app.alert\\(1\\)) >>");
      extra = " /OpenAction " + a + " 0 R";
    }
    objs[cat - 1] = "<< /Type /Catalog /Pages " + pages + " 0 R" + extra + " >>";
    const info = add("<< /Title (Secret Title) /Author (Test Author) >>");
    let s = "%PDF-1.7\n";
    const off = [];
    objs.forEach((b, i) => {
      off.push(s.length);
      s += i + 1 + " 0 obj\n" + b + "\nendobj\n";
    });
    const x = s.length;
    s +=
      "xref\n0 " +
      (objs.length + 1) +
      "\n0000000000 65535 f \n" +
      off.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("");
    s +=
      "trailer\n<< /Size " +
      (objs.length + 1) +
      " /Root " +
      cat +
      " 0 R /Info " +
      info +
      " 0 R >>\nstartxref\n" +
      x +
      "\n%%EOF\n";
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255;
    return u;
  }
  function imagem(tipo, w, h, texto) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
    if (texto) {
      g.fillStyle = "#000";
      g.font = "bold " + Math.round(h / 5) + "px Helvetica, Arial, sans-serif";
      g.textBaseline = "middle";
      g.fillText(texto, w * 0.06, h / 2);
    } else {
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, "#2f6fed");
      gr.addColorStop(1, "#f08c00");
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#fff";
      g.fillRect(w / 4, h / 4, w / 2, h / 2);
    }
    return new Promise((ok) => c.toBlob(ok, tipo, 0.9));
  }
  function wav(seg = 3, hz = 440, rate = 22050) {
    const n = seg * rate,
      b = new ArrayBuffer(44 + n * 2),
      v = new DataView(b);
    const s = (o, t) => {
      for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i));
    };
    s(0, "RIFF");
    v.setUint32(4, 36 + n * 2, true);
    s(8, "WAVEfmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 1, true);
    v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    s(36, "data");
    v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin((2 * Math.PI * hz * i) / rate) * 12000, true);
    return b;
  }
  const F = {};
  async function fazerArquivos() {
    const f = (parts, name, type) => new File(parts, name, { type });
    F.three = f([pdf(["Page one", "Page two", "Page three"])], "three.pdf", "application/pdf");
    F.two = f([pdf(["Second A", "Second B"])], "two.pdf", "application/pdf");
    F.js = f([pdf(["Has a script"], { js: true })], "js.pdf", "application/pdf");
    F.png = f([await imagem("image/png", 640, 480)], "a.png", "image/png");
    F.jpg = f([await imagem("image/jpeg", 1600, 1200)], "b.jpg", "image/jpeg");
    F.ocr = f([await imagem("image/png", 1600, 400, "INKDOS 2026")], "scan.png", "image/png");
    F.wav = f([wav()], "tone-3s.wav", "audio/wav");
    F.t1 = f(["hello from the Hub test\n".repeat(40)], "hello.txt", "text/plain");
    F.t2 = f([JSON.stringify({ test: true, n: [1, 2, 3] })], "data.json", "application/json");
    const big = new Uint8Array(1 << 20);
    for (let i = 0; i < big.length; i += 65536) crypto.getRandomValues(big.subarray(i, i + 65536));
    F.big = f([big], "random-1MB.bin", "application/octet-stream");
    for (const [k, n] of [
      ["docx", "documento-1pag.docx"],
      ["xlsx", "planilha-50linhas.xlsx"],
      ["pptx", "apresentacao-3slides.pptx"],
      ["epub", "livro-3cap.epub"],
    ]) {
      const r = await fetch("f/" + n);
      if (!r.ok) throw new Error(n + ": HTTP " + r.status);
      F[k] = f([await r.blob()], n, "");
    }
    F.txt = f(["InkDOS Hub test text.\n".repeat(100)], "texto-teste.txt", "text/plain");
    return Object.keys(F).length + " files";
  }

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
    erros = [];
    const w = await abrir(url);
    await sleep(1500);
    const d = w.document;
    if (!d.body || d.body.innerText.trim().length < 3) throw new Error("empty page");
    if (erros.length) throw new Error(erros.slice(0, 2).join(" | "));
    return (d.title || "").slice(0, 60);
  }

  // ---------- 2. InkTools ----------
  async function ferramenta(id, files, set = {}, espera = {}) {
    erros = [];
    const w = await abrir("/apps/inktools/?t=" + Date.now() + "#" + id),
      d = w.document;
    await ate(() => visivel(d.getElementById("tool")) && d.getElementById("fi"), 20000);
    if (files.length) arquivos(d.getElementById("fi"), files);
    await sleep(300);
    for (const [sel, v] of Object.entries(set)) {
      const el = d.querySelector(sel);
      if (!el) throw new Error("no " + sel);
      if (el.classList.contains("xt-seg")) clicar(el.querySelector('button[data-v="' + v + '"]'));
      else if (el.type === "checkbox") {
        el.checked = !!v;
        el.dispatchEvent(new w.Event("change", { bubbles: true }));
      } else {
        el.value = String(v);
        el.dispatchEvent(new w.Event("input", { bubbles: true }));
        el.dispatchEvent(new w.Event("change", { bubbles: true }));
      }
    }
    clicar(d.getElementById("go"));
    const st = await ate(
      () => {
        const s = d.getElementById("st");
        return s && (s.classList.contains("ok") || s.classList.contains("bad")) && s;
      },
      espera.ms || 180000,
      300,
    );
    const log = (d.getElementById("log") || {}).textContent || "";
    if (!st.classList.contains("ok")) throw new Error(st.textContent.trim() + " " + log.slice(-160));
    const outs = [];
    for (const a of d.querySelectorAll("#out a[download]")) {
      const b = await (await fetch(a.href)).blob();
      const s = await txt(b);
      outs.push({ name: a.download, size: b.size, sig: sig(s), s, blob: b });
    }
    if (id === "img2pdf" && files[0] === F.ocr && outs[0]) pdfOcr = outs[0].blob;
    if (espera.n != null && outs.length !== espera.n) throw new Error(outs.length + " files, wanted " + espera.n);
    if (espera.sig && outs.some((o) => o.sig !== espera.sig))
      throw new Error("got " + outs.map((o) => o.sig).join(",") + ", wanted " + espera.sig);
    if (espera.check) {
      const c = espera.check(outs, log);
      if (c !== true) throw new Error(c);
    }
    if (erros.length) throw new Error(erros[0]);
    return (
      outs.map((o) => o.name + " " + (o.size < 1024 ? o.size + " B" : Math.round(o.size / 1024) + " KB")).join(", ") ||
      log.trim().split("\n").pop().slice(0, 80)
    );
  }
  const paginas = (s) => (s.match(/\/Type\s*\/Page[^s]/g) || []).length;
  let travado = null;

  // ---------- 3. other apps ----------
  async function pdfCheck() {
    erros = [];
    const w = await abrir("/apps/seguranca/pdf?t=" + Date.now()),
      d = w.document;
    arquivos(await ate(() => d.getElementById("arq")), [F.js]);
    const ok = await ate(() => visivel(d.getElementById("rem-ok")) && d.getElementById("rem-ok"), 20000);
    const antes = d.getElementById("veredito").textContent;
    clicar(ok);
    const a = await ate(() => visivel(d.getElementById("limpo")) && d.querySelector("#limpo a[download]"), 20000);
    await ate(() => /No risks|Nenhum risco/.test(d.getElementById("veredito").textContent), 20000);
    const b = await (await fetch(a.href)).blob(),
      s = await txt(b);
    if (/\/JavaScript|\/OpenAction/.test(s.replace(/\/x+/g, ""))) throw new Error("clean copy still has JavaScript");
    return "before: " + antes.trim().slice(0, 30) + " → clean copy " + a.download + ", re-scan: no risks";
  }
  async function zip() {
    erros = [];
    let w = await abrir("/apps/zip/?t=" + Date.now()),
      d = w.document;
    arquivos(await ate(() => d.getElementById("mais")), [F.t1, F.t2]);
    await ate(() => visivel(d.getElementById("criar")), 15000);
    clicar(d.getElementById("c-ir"));
    const a = await ate(() => visivel(d.getElementById("pronto")) && d.querySelector("#pronto a[href]"), 60000);
    const z = await (await fetch(a.href)).blob(),
      zs = await txt(z);
    if (!/hello\.txt/.test(zs) || !/data\.json/.test(zs)) throw new Error("archive does not list both files");
    const nome = (a.download || a.textContent || "test.zip").trim();
    w = await abrir("/apps/zip/?t=" + Date.now());
    d = w.document;
    arquivos(await ate(() => d.getElementById("arquivos")), [
      new File([z], /\.(zip|7z)$/i.test(nome) ? nome : "test.zip"),
    ]);
    await ate(
      () => visivel(d.getElementById("arquivo")) && /hello\.txt/.test(d.getElementById("lista").textContent),
      30000,
    );
    clicar(d.getElementById("extrair"));
    await ate(() => visivel(d.getElementById("pronto")) && d.querySelectorAll("#pronto a").length >= 2, 60000);
    const links = [...d.querySelectorAll("#pronto a")];
    const h = links.find((x) => /hello\.txt/.test(x.textContent));
    const back = h && (await (await fetch(h.href)).blob());
    if (!back || (await sha(back)) !== (await sha(F.t1))) throw new Error("extracted hello.txt differs");
    return "made " + nome + " (" + z.size + " B), took both files back out, same bytes";
  }
  async function fotos() {
    erros = [];
    const w = await abrir("/apps/foto/?t=" + Date.now()),
      d = w.document;
    await sleep(1200);
    const g = () => d.getElementById("grade").children.length;
    const antes = g();
    limpeza.push(["Photos", limparFoto]);
    arquivos(d.getElementById("arquivos"), [new File([F.jpg], "inktest-photo.jpg", { type: "image/jpeg" })]);
    await ate(() => g() > antes, 20000).catch(() => {
      throw new Error(
        'photo not in the library after 20 s; status "' +
          d.getElementById("status").textContent +
          '"' +
          (erros.length ? "; " + erros.slice(0, 2).join(" | ") : ""),
      );
    });
    return "photo added to the library (" + antes + " → " + g() + ")";
  }
  async function limparFoto() {
    let n = 0;
    for (let k = 0; k < 10; k++) {
      const w = await abrir("/apps/foto/?t=" + Date.now()),
        d = w.document;
      await sleep(1500);
      w.confirm = () => true;
      const it = [...d.getElementById("grade").children].find((x) => /inktest-photo/.test(x.title || ""));
      if (!it) break;
      clicar(it);
      await sleep(800);
      clicar(d.getElementById("apagar"));
      n++;
      await sleep(800);
    }
    return n ? n + " test photo(s) removed" : "nothing to remove";
  }
  async function musica() {
    erros = [];
    const w = await abrir("/apps/musica/?t=" + Date.now()),
      d = w.document;
    await sleep(800);
    limpeza.push(["Music", limparMusica]);
    arquivos(d.getElementById("arquivos"), [F.wav]);
    await ate(() => /tone-3s/.test(d.getElementById("lista").textContent), 15000).catch(() => {
      throw new Error(
        'track not in the list after 15 s: "' +
          d.getElementById("lista").textContent.slice(0, 60) +
          '"' +
          (erros.length ? "; " + erros.slice(0, 2).join(" | ") : ""),
      );
    });
    const li = [...d.getElementById("lista").children].find((x) => /tone-3s/.test(x.textContent));
    clicar(li.querySelector(".t") || li);
    const a = d.querySelector("audio");
    await ate(() => a.src, 5000).catch(() => {
      throw new Error("the player did not take the track");
    });
    // iPhone Safari reads a sound only after a tap on the page, so the length is checked where the browser allows it
    const leu = await ate(() => a.readyState >= 1 && a.duration > 0, 6000).then(
      () => true,
      () => false,
    );
    a.pause();
    if (!leu) return "track in the list and in the player (this browser reads the sound only after a tap)";
    if (Math.abs(a.duration - 3) > 0.3) throw new Error("duration " + a.duration.toFixed(2) + " s, wanted 3");
    return "track loaded, " + a.duration.toFixed(1) + " s";
  }
  async function limparMusica() {
    const w = await abrir("/apps/musica/?t=" + Date.now()),
      d = w.document;
    await sleep(1500);
    w.confirm = () => true;
    let n = 0;
    for (let k = 0; k < 20; k++) {
      const li = [...d.getElementById("lista").children].find((x) => /tone-3s/.test(x.textContent));
      if (!li) break;
      clicar(li.querySelector(".x"));
      n++;
      await ate(() => !d.body.contains(li) || li.textContent.indexOf("tone-3s") < 0, 8000).catch(() => {});
      await sleep(300);
    }
    if (/tone-3s/.test(d.getElementById("lista").textContent)) throw new Error("a test track is still in the list");
    return n ? n + " test track(s) removed" : "nothing to remove";
  }
  async function transferir() {
    erros = [];
    palco2.hidden = false;
    const [A, B] = await Promise.all([
      abrir("/apps/transferir/?t=" + Date.now()),
      abrir("/apps/transferir/?t=" + Date.now() + 1, palco2),
    ]);
    const a = A.document,
      b = B.document;
    // each wait names its phase and what both windows show, so a device failure says where it stopped
    const tela = (d) =>
      ["estado", "atual"]
        .map((id) => (d.getElementById(id) || {}).textContent || "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 90);
    const fase = (nome, p) =>
      p.catch((e) => {
        throw new Error(
          e.message + ' at "' + nome + '" · sender: ' + (tela(b) || "-") + " · receiver: " + (tela(a) || "-"),
        );
      });
    clicar(a.getElementById("bcriar"));
    const code = await fase(
      "code from the PeerJS server",
      ate(() => (a.getElementById("codigo").textContent || "").trim(), 20000),
    );
    b.getElementById("ecodigo").value = code;
    b.getElementById("ecodigo").dispatchEvent(new B.Event("input", { bubbles: true }));
    clicar(b.getElementById("bentrar"));
    clicar(
      await fase(
        "join request reaches the receiver",
        ate(
          () => visivel(a.querySelector("#aceite button.principal")) && a.querySelector("#aceite button.principal"),
          30000,
        ),
      ),
    );
    await fase(
      "direct connection (WebRTC)",
      ate(() => visivel(b.getElementById("sala")) && visivel(a.getElementById("sala")), 30000),
    );
    const t0 = performance.now();
    arquivos(b.getElementById("arq"), [F.big]);
    const l = await fase(
      "1 MB file arrives",
      ate(() => [...a.querySelectorAll("#lista a")].find((x) => /random-1MB/.test(x.textContent + x.download)), 60000),
    );
    const s = (performance.now() - t0) / 1000;
    const got = await (await fetch(l.href)).blob();
    palco2.hidden = true;
    palco2.src = "about:blank";
    if (got.size !== F.big.size || (await sha(got)) !== (await sha(F.big)))
      throw new Error("file arrived different (" + got.size + " B)");
    return "1 MB arrived identical in " + s.toFixed(1) + " s (" + (1 / s).toFixed(1) + " MB/s)";
  }
  async function editor(app, file, salvar) {
    erros = [];
    const w = await abrir("/inkdos/apps/" + app + "/?suite=1&t=" + Date.now()),
      d = w.document;
    await sleep(1500);
    const t0 = d.title;
    arquivos(await ate(() => d.getElementById("fileInput"), 15000), [file]);
    const base = file.name.replace(/\.[^.]+$/, "");
    // a file the app reopened by itself (Recent list, tab reloaded) makes it ask "open in a new tab?": the answer is Replace
    await ate(() => {
      const r = [...d.querySelectorAll("button")].find((b) => visivel(b) && /^Replace$/.test(b.textContent.trim()));
      if (r) r.click();
      return d.title !== t0 && d.title.includes(base);
    }, 30000).catch(() => {
      throw new Error(
        'file not open after 30 s (title "' + d.title.slice(0, 50) + '")' + (erros.length ? "; " + erros[0] : ""),
      );
    });
    let nota = "opened (" + d.body.innerText.length + " characters on screen)";
    if (salvar) {
      const r = await salvar(w, d);
      nota += "; " + r;
    }
    if (erros.length) throw new Error(erros[0]);
    return nota;
  }
  async function salvarDocumento(w, d) {
    // Menu › Save copy › Save edited copy › Save copy
    const btn = (re) =>
      [...d.querySelectorAll("button")].find(
        (b) => visivel(b) && re.test(b.textContent.trim() + " " + (b.getAttribute("aria-label") || "")),
      );
    clicar(btn(/^Menu|\bMenu$/));
    await sleep(500);
    clicar(await ate(() => btn(/^Save copy/), 5000));
    await sleep(800);
    clicar(await ate(() => btn(/^Save edited copy/), 5000));
    clicar(
      await ate(
        () =>
          d.getElementById("deliverCopy") &&
          visivel(d.getElementById("deliverCopy")) &&
          d.getElementById("deliverCopy"),
        20000,
      ),
    );
    const s = await ate(() => w.__salvos[0], 15000);
    const t = await txt(s.blob);
    if (sig(t) !== "zip") throw new Error("saved file is not a .docx");
    return "saved " + s.name + " (" + Math.round(s.size / 1024) + " KB, 3 taps)";
  }
  async function salvarCtrlS(w, d) {
    d.body.dispatchEvent(
      new w.KeyboardEvent("keydown", {
        key: "s",
        code: "KeyS",
        ctrlKey: true,
        metaKey: /Mac|iP/.test(navigator.platform),
        bubbles: true,
        cancelable: true,
      }),
    );
    const s = await ate(() => w.__salvos[0], 15000);
    return "saved " + s.name + " (" + Math.round(s.size / 1024) + " KB)";
  }
  async function codigo() {
    // the editor is a frame inside the Code page; a blocked frame stays blank
    erros = [];
    const w = await abrir("/apps/codigo/?t=" + Date.now()),
      d = w.document;
    const f = await ate(() => d.querySelector("iframe"), 10000);
    await ate(
      () => {
        const x = f.contentDocument;
        return x && x.querySelector(".monaco-workbench");
      },
      90000,
      500,
    ).catch(() => {
      let u = "";
      try {
        u = f.contentWindow.location.href;
      } catch (_) {
        u = "not readable";
      }
      throw new Error("editor did not appear (frame at " + u + ")" + (erros.length ? "; " + erros[0] : ""));
    });
    return "VS Code editor loaded";
  }
  // earlier runs (before data-inkdos-no-resume) left the test files in the document apps' Recent lists: removed by name
  const NOMES = [
    "documento-1pag.docx",
    "planilha-50linhas.xlsx",
    "apresentacao-3slides.pptx",
    "livro-3cap.epub",
    "three.pdf",
    "texto-teste.txt",
  ];
  async function limparRecentes() {
    let n = 0;
    for (const app of ["documents", "spreadsheets", "presentations", "epub", "pdf", "txt"]) {
      const w = await abrir("/inkdos/apps/" + app + "/?suite=1&t=" + Date.now()),
        d = w.document;
      await sleep(2000);
      for (let k = 0; k < 12; k++) {
        const x = [...d.querySelectorAll('[aria-label="Remove from recent"]')].find((e) => {
          const row = e.parentElement;
          return row && NOMES.some((nm) => row.textContent.includes(nm));
        });
        if (!x) break;
        x.click();
        const ok = await ate(
          () => [...d.querySelectorAll("button")].find((b) => visivel(b) && b.textContent.trim() === "Continue"),
          5000,
        ).catch(() => null);
        if (!ok) throw new Error(app + ": the remove question did not appear");
        ok.click();
        n++;
        await ate(() => !d.body.contains(x), 5000).catch(() => {});
        await sleep(300);
      }
    }
    return n ? n + " test file(s) removed from Recent lists" : "nothing to remove";
  }
  // the test terminal keeps nothing: no saved session is offered or overwritten (ukrestore=0), and no disk is used (data=0)
  async function terminal() {
    if (!$("o-term").checked) return "skip";
    erros = [];
    const w = await abrir("/InkShell/?ukrestore=0&data=0&t=" + Date.now()),
      d = w.document;
    const linhas = () => (d.querySelector(".xterm-rows") || { textContent: "" }).textContent;
    await ate(() => /(⇒|[$#]) *$/.test(linhas().trim() + " "), 240000, 500);
    const ta = await ate(() => d.querySelector(".xterm-helper-textarea"));
    let visto = false;
    for (let k = 0; k < 4 && !visto; k++) {
      ta.focus(); // xterm takes typed text from input events (the way the iPhone keyboard sends it)
      ta.dispatchEvent(
        new w.InputEvent("input", { data: "echo ink$((6*7))ok\r", inputType: "insertText", bubbles: true }),
      );
      visto = await ate(() => /ink42ok/.test(linhas()), 15000).catch(() => false);
    }
    if (!visto) throw new Error("the command gave no answer; screen ends with: " + JSON.stringify(linhas().slice(-90)));
    return "started and ran a command";
  }

  // ---------- language: the apps are driven by their English labels; the chosen language comes back at the end ----------
  const LANG = ["inkdoshub-idioma", "inkdos2:language"],
    LANGBAK = "ink-tudo-lang";
  function ingles() {
    try {
      if (localStorage.getItem(LANGBAK) == null)
        localStorage.setItem(LANGBAK, JSON.stringify(LANG.map((k) => localStorage.getItem(k))));
      LANG.forEach((k) => localStorage.setItem(k, "en"));
    } catch (_) {}
  }
  function idiomaDeVolta() {
    try {
      const v = JSON.parse(localStorage.getItem(LANGBAK) || "null");
      if (!v) return;
      LANG.forEach((k, i) => {
        if (v[i] == null) localStorage.removeItem(k);
        else localStorage.setItem(k, v[i]);
      });
      localStorage.removeItem(LANGBAK);
    } catch (_) {}
  }
  idiomaDeVolta(); // a run that was cut short

  // ---------- the InkTools steps ----------
  const T = (id, files, set, esp, lim) => passo("InkTools", id, () => ferramenta(id, files, set, esp), lim || 200000);

  async function pdfPageSteps() {
    await T(
      "merge",
      [F.three, F.two],
      {},
      { n: 1, sig: "pdf", check: (o) => paginas(o[0].s) === 5 || paginas(o[0].s) + " pages, wanted 5" },
    );
    await T("split", [F.three], {}, { n: 3, sig: "pdf" });
    await T(
      "pages",
      [F.three],
      { "#o-pages": "3,1" },
      { n: 1, sig: "pdf", check: (o) => paginas(o[0].s) === 2 || paginas(o[0].s) + " pages, wanted 2" },
    );
    await T("reverse", [F.three], {}, { n: 1, sig: "pdf" });
    await T(
      "rotate",
      [F.three],
      { "#o-rot": "+90" },
      { n: 1, sig: "pdf", check: (o) => /\/Rotate 90/.test(o[0].s) || "no rotation in the file" },
    );
    await T("smaller", [F.three], {}, { n: 1, sig: "pdf" });
    await T("repair", [F.three], {}, { n: 1, sig: "pdf" });
    await T(
      "webview",
      [F.three],
      {},
      { n: 1, sig: "pdf", check: (o) => /Linearized/.test(o[0].s) || "not made for the web" },
    );
    await T("info", [F.three], {}, { check: (o, log) => /3/.test(log) || "no page count" });
  }

  async function pictureSteps() {
    await T("img2pdf", [F.png, F.jpg], {}, { n: 1, sig: "pdf" });
    for (const fm of ["jpg", "png", "pdf"])
      await passo(
        "InkTools",
        "convert to " + fm,
        () => ferramenta("convert", [F.png], { "#o-fmt": fm }, { n: 1, sig: fm }),
        200000,
      );
    await T("resize", [F.jpg], {}, { n: 1, sig: "jpg" });
  }

  async function pdfLockSteps() {
    await passo(
      "InkTools",
      "lock",
      async () => {
        const r = await ferramenta(
          "lock",
          [F.three],
          { "#o-pass": "pw1234" },
          {
            n: 1,
            sig: "pdf",
            check: (o) => {
              travado = new File([o[0].blob], "locked.pdf", { type: "application/pdf" });
              return /\/Encrypt/.test(o[0].s) || "not encrypted";
            },
          },
        );
        return r;
      },
      200000,
    );
    await passo(
      "InkTools",
      "unlock",
      () =>
        travado
          ? ferramenta(
              "unlock",
              [travado],
              { "#o-pass": "pw1234" },
              { n: 1, sig: "pdf", check: (o) => !/\/Encrypt/.test(o[0].s) || "still encrypted" },
            )
          : "skip",
      200000,
    );
    await T("unrestrict", [F.three], {}, { n: 1, sig: "pdf" });
    await T(
      "perms",
      [F.three],
      { "#o-no-print": true },
      { n: 1, sig: "pdf", check: (o) => /\/Encrypt/.test(o[0].s) || "no restrictions in the file" },
    );
    await T(
      "nometa",
      [F.three],
      {},
      { n: 1, sig: "pdf", check: (o) => !/Test Author|Secret Title/.test(o[0].s) || "details still in the file" },
    );
    await T(
      "cmd",
      [F.three],
      { "#o-cmd": "qpdf --check three.pdf" },
      { check: (o, log) => /No syntax or stream encoding errors/.test(log) || "qpdf --check said something else" },
    );
  }

  let pdfOcr = null; // the OCR test needs a picture-only PDF: the img2pdf output of the text picture
  async function ocrStep() {
    await passo(
      "InkTools",
      "ocr",
      async () => {
        if (!$("o-ocr").checked) return "skip";
        await ferramenta("img2pdf", [F.ocr], {}, { n: 1, sig: "pdf" });
        return ferramenta(
          "ocr",
          [new File([pdfOcr], "scan.pdf", { type: "application/pdf" })],
          {},
          {
            ms: 420000,
            check: (outs) => {
              const t = outs.find((o) => /\.txt$/.test(o.name));
              return (
                (t && /INKDOS/i.test(t.s)) || "text not read: " + (t ? JSON.stringify(t.s.slice(0, 40)) : "no .txt")
              );
            },
          },
        );
      },
      480000,
    );
  }

  async function inkToolsSteps() {
    await pdfPageSteps();
    await pictureSteps();
    await pdfLockSteps();
    await ocrStep();
  }

  // ---------- the steps of the other apps ----------
  async function appSteps() {
    await passo("Security", "Check and clean a PDF", pdfCheck, 60000);
    await passo("Archives", "Make a .zip, then extract it", zip, 150000);
    await passo("Transfer", "Send 1 MB between two windows", transferir, 120000);
    await passo("Photos", "Add a photo", fotos, 40000);
    await passo("Music", "Load and read a track", musica, 40000);
    await passo("Documents", "Open .docx and save a copy", () => editor("documents", F.docx, salvarDocumento), 90000);
    await passo(
      "Spreadsheets",
      "Open .xlsx and save (Ctrl+S)",
      () => editor("spreadsheets", F.xlsx, salvarCtrlS),
      90000,
    );
    await passo(
      "Presentations",
      "Open .pptx and save (Ctrl+S)",
      () => editor("presentations", F.pptx, salvarCtrlS),
      90000,
    );
    await passo("EPUB", "Open .epub", () => editor("epub", F.epub), 60000);
    await passo("PDF", "Open .pdf", () => editor("pdf", F.three), 60000);
    await passo("Text", "Open .txt and save (Ctrl+S)", () => editor("txt", F.txt, salvarCtrlS), 60000);
    await passo("Code", "Editor loads", codigo, 120000);
    await passo("Terminal", "InkShell: start and run a command", terminal, 300000);
  }

  // ---------- run ----------
  async function rodar() {
    $("ir").disabled = true;
    $("copiar").disabled = true;
    $("salvar").disabled = true;
    $("caiu").hidden = true;
    $("total").hidden = true;
    $("passos").textContent = "";
    res.length = 0;
    limpeza.length = 0;
    $("palco-box").hidden = false;
    t00 = performance.now();
    let lock = null;
    try {
      lock = await navigator.wakeLock.request("screen");
    } catch (_) {}
    ingles();
    await passo("Setup", "Make the test files", fazerArquivos, 30000);
    await passo("Setup", "Offline copy up to date", copiaOffline, 30000);
    await passo("Site", "Every page and file linked from the home page", links, 180000);
    for (const [n, u] of APPS) await passo("Open", n, () => abreApp(u), 45000);
    await inkToolsSteps();
    await appSteps();
    for (const [g, fn] of limpeza) await passo("Clean up", g, fn, 30000);
    await passo("Clean up", "Recent files in the document apps", limparRecentes, 90000);
    palco.src = "about:blank";
    $("palco-box").hidden = true;
    if (lock) lock.release().catch(() => {});
    fim();
  }

  function relatorio() {
    const ok = res.filter((r) => r.ok === true).length,
      fail = res.filter((r) => r.ok === false).length,
      skip = res.filter((r) => r.ok === null).length;
    const L = ["InkDOS Hub · Test everything", new Date().toISOString(), navigator.userAgent, ""];
    for (const r of res)
      L.push(
        (r.ok === null ? "SKIP" : r.ok ? "OK  " : "FAIL") +
          " " +
          r.g +
          " · " +
          r.n +
          " (" +
          r.s +
          " s)" +
          (r.nota ? " — " + r.nota : ""),
      );
    L.push(
      "",
      "=== SUMMARY ===",
      (fail ? "FAIL" : "OK") +
        " " +
        ok +
        "/" +
        (ok + fail) +
        (skip ? " (" + skip + " skipped)" : "") +
        " in " +
        Math.round((performance.now() - t00) / 1000) +
        " s",
    );
    return { texto: L.join("\n"), ok, fail, skip };
  }
  function fim() {
    idiomaDeVolta();
    const r = relatorio();
    $("saida").value = r.texto;
    $("total").hidden = false;
    $("total").textContent =
      (r.fail ? "✗ " : "✓ ") + r.ok + " of " + (r.ok + r.fail) + " passed" + (r.fail ? " · " + r.fail + " failed" : "");
    $("ir").disabled = false;
    $("copiar").disabled = false;
    $("salvar").disabled = false;
    $("ir").textContent = "Test again";
    try {
      localStorage.removeItem(KEY);
    } catch (_) {}
    document.title = (r.fail ? "FAIL " : "OK ") + r.ok + "/" + (r.ok + r.fail) + " · Test everything";
  }
  $("ir").onclick = () => {
    rodar().catch((e) => {
      $("caiu").hidden = false;
      $("caiu").textContent = "Stopped: " + e.message;
      $("ir").disabled = false;
      fim();
    });
  };
  $("copiar").onclick = () => {
    navigator.clipboard.writeText($("saida").value).then(
      () => {
        $("copiar").textContent = "Copied";
        setTimeout(() => {
          $("copiar").textContent = "Copy result";
        }, 1500);
      },
      () => {
        $("saida").select();
      },
    );
  };
  $("salvar").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([$("saida").value], { type: "text/plain" }));
    a.download = "hub-test-" + new Date().toISOString().slice(0, 10) + ".txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  // a tab closed by the system mid-run: show where it stopped
  try {
    const old = JSON.parse(localStorage.getItem(KEY) || "null");
    if (old && old.extra) {
      $("caiu").hidden = false;
      $("caiu").textContent =
        "The last run stopped during: " +
        old.extra +
        " (the tab was closed, often for lack of memory). " +
        old.res.filter((r) => r.ok).length +
        " steps had passed.";
      localStorage.removeItem(KEY);
    }
  } catch (_) {}
  if (/[?&]auto\b/.test(location.search)) setTimeout(() => $("ir").click(), 500);
})();
