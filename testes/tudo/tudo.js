// Hub "Test everything" (HUB-SELFTEST, 2026-12-18): one button runs every page, link and app function on this device.
// Apps load in a same-origin frame and are driven through their own page (file inputs filled with files made here, buttons
// clicked); results are checked by content (PDF page count, encryption, sha-256 of a transfer). Saving is caught in the
// frame (save window and share sheet replaced by a recorder), so no file lands in Downloads. What a test adds to an app's
// library (photos, music) is removed at the end. The last result stays in this tab's storage so a closed tab shows where
// it stopped. This file: the language, the run, the report and the buttons; the steps are in the files next to it.
(function () {
  "use strict";
  const { $, KEY, res, state, passo } = ResultList;
  const { palco, limpeza } = AppFrame;
  const { fazerArquivos } = TestFiles;
  const { copiaOffline, links, APPS, abreApp } = SiteSteps;
  const { inkToolsSteps } = InkToolsSteps;
  const { limparRecentes, appSteps } = AppSteps;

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
    state.t00 = performance.now();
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
        Math.round((performance.now() - state.t00) / 1000) +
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
