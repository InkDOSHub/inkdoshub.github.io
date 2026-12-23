// Test everything: the steps of the other apps (security, archives, transfer, photos, music, documents, code, terminal)
// and the removal of what they add.
const AppSteps = (function () {
  "use strict";
  const { $, sleep, passo, state } = ResultList;
  const { palco2, limpeza, abrir, ate, arquivos, clicar, visivel, txt, sig, sha } = AppFrame;
  const { F } = TestFiles;

  // ---------- 3. other apps ----------
  async function pdfCheck() {
    state.erros = [];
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
    state.erros = [];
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
    state.erros = [];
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
          (state.erros.length ? "; " + state.erros.slice(0, 2).join(" | ") : ""),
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
    state.erros = [];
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
          (state.erros.length ? "; " + state.erros.slice(0, 2).join(" | ") : ""),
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
    state.erros = [];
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
    state.erros = [];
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
        'file not open after 30 s (title "' +
          d.title.slice(0, 50) +
          '")' +
          (state.erros.length ? "; " + state.erros[0] : ""),
      );
    });
    let nota = "opened (" + d.body.innerText.length + " characters on screen)";
    if (salvar) {
      const r = await salvar(w, d);
      nota += "; " + r;
    }
    if (state.erros.length) throw new Error(state.erros[0]);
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
    state.erros = [];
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
      throw new Error("editor did not appear (frame at " + u + ")" + (state.erros.length ? "; " + state.erros[0] : ""));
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
    state.erros = [];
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

  return { limparRecentes, appSteps };
})();
