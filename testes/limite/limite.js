/* Tab memory limit (item TAB-LIMIT): takes memory 64 MB at a time (each byte written, so the system really gives it)
   and saves the number in localStorage before the next step. If the system closes the tab, the next visit shows the
   last saved number. A refused allocation (RangeError) ends the test with the tab still open. Bigger is better. */
"use strict";
(function () {
  const $ = (id) => document.getElementById(id),
    KEY = "inkdoshub-limite",
    STEP = 64,
    MAX = 16384;
  const ler = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || { runs: [] };
    } catch (e) {
      return { runs: [] };
    }
  };
  const gravar = (d) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(d));
    } catch (e) {}
  };
  const nomes = { js: "JavaScript", wasm: "WebAssembly" };
  const aparelho = () =>
    navigator.userAgent.replace(/^Mozilla\/5\.0 /, "") +
    (navigator.deviceMemory ? " · deviceMemory " + navigator.deviceMemory + " GB" : "") +
    " · " +
    (navigator.hardwareConcurrency || "?") +
    " cores";
  function linha(r) {
    const fim =
      r.fim === "caiu"
        ? "tab closed by the system after"
        : r.fim === "recusou"
          ? "allocation refused at"
          : r.fim === "teto"
            ? "reached the test cap"
            : "stopped at";
    return (
      nomes[r.modo] +
      ": " +
      fim +
      " " +
      r.mb +
      " MB" +
      (r.erro ? " (" + r.erro + ")" : "") +
      " · " +
      r.s +
      " s · " +
      r.quando
    );
  }
  function mostrar() {
    const d = ler(),
      ol = $("passos");
    ol.textContent = "";
    d.runs.slice(-8).forEach((r) => {
      const li = document.createElement("li");
      li.className = r.fim === "caiu" || r.fim === "recusou" || r.fim === "teto" ? "ok" : "run";
      li.innerHTML =
        '<span class="s">' + (li.className === "ok" ? "✓" : "…") + '</span><span></span><span class="v"></span>';
      li.children[1].textContent = nomes[r.modo];
      li.children[2].textContent = r.mb + " MB";
      ol.appendChild(li);
    });
    const ok = d.runs.filter((r) => r.fim);
    $("saida").value = ["InkDOS Hub · tab memory limit (bigger is better)", new Date().toISOString(), aparelho(), ""]
      .concat(ok.map(linha))
      .concat([
        "",
        "=== SUMMARY ===",
        (ok.length ? "OK " : "NONE ") +
          ok.length +
          " runs · " +
          ["js", "wasm"]
            .map((m) => {
              const v = ok.filter((r) => r.modo === m).map((r) => r.mb);
              return nomes[m] + " max " + (v.length ? Math.max(...v) + " MB" : "-");
            })
            .join(" · "),
      ])
      .join("\n");
  }
  // a run left without an end: the system closed the tab
  (function () {
    const d = ler(),
      r = d.runs[d.runs.length - 1];
    if (r && !r.fim) {
      r.fim = "caiu";
      gravar(d);
      $("caiu").hidden = false;
      $("caiu").textContent = "The tab was closed by the system: " + nomes[r.modo] + " reached " + r.mb + " MB.";
    }
    mostrar();
  })();
  let rodando = false;
  async function testar(modo) {
    if (rodando) return;
    rodando = true;
    $("caiu").hidden = true;
    const d = ler(),
      r = { modo, mb: 0, s: 0, quando: new Date().toISOString().slice(0, 16).replace("T", " ") };
    d.runs.push(r);
    gravar(d);
    const t0 = performance.now(),
      guarda = [];
    let mem = null;
    try {
      if (modo === "wasm") mem = new WebAssembly.Memory({ initial: 1, maximum: 65536 });
      while (r.mb < MAX) {
        if (modo === "js") {
          const b = new Uint8Array(STEP * 1048576);
          for (let i = 0; i < b.length; i += 4096) b[i] = 1;
          guarda.push(b);
        } else {
          const antes = mem.buffer.byteLength;
          mem.grow(STEP * 16);
          const v = new Uint8Array(mem.buffer, antes);
          for (let i = 0; i < v.length; i += 4096) v[i] = 1;
        }
        r.mb += STEP;
        r.s = Math.round((performance.now() - t0) / 100) / 10;
        gravar(d);
        $("saida").value = nomes[modo] + ": " + r.mb + " MB, still open…";
        await new Promise((ok) => setTimeout(ok, 60));
      }
      r.fim = "teto";
    } catch (e) {
      r.fim = "recusou";
      r.erro = String((e && e.name) || e);
    }
    guarda.length = 0;
    mem = null;
    gravar(d);
    rodando = false;
    mostrar();
  }
  $("js").onclick = () => testar("js");
  $("wasm").onclick = () => testar("wasm");
  $("limpar").onclick = () => {
    gravar({ runs: [] });
    $("caiu").hidden = true;
    mostrar();
  };
  $("copiar").onclick = () => {
    const t = $("saida").value;
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).catch(() => {
      $("saida").select();
      document.execCommand("copy");
    });
  };
})();
