// Test everything: the list of results on the page. passo() runs one step, shows it and keeps it in this tab's storage.
const ResultList = (function () {
  "use strict";

  // What the files of this page share and change
  const state = {
    t00: 0,
    erros: [],
  };

  const $ = (id) => document.getElementById(id);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const KEY = "ink-tudo-v1";
  const res = [];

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

  return { $, sleep, KEY, res, passo, state };
})();
