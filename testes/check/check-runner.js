// Hub check: runs one step at a time and shows its result (passo), and keeps the workers of the apps open between steps
// (chamar: one job in a worker, opened once and used again).
const CheckRunner = (function () {
  "use strict";

  // What the two files of this page share and change
  const state = {
    corrida: null,
  };

  const $ = (id) => document.getElementById(id);
  const CHAVE = "inkdoshub-check";
  const R = [];

  const salvar = (o) => {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(o));
    } catch (_) {}
  };
  const ler = () => {
    try {
      return JSON.parse(localStorage.getItem(CHAVE) || "null");
    } catch (_) {
      return null;
    }
  };
  const mb = (n) => (n / 1048576).toFixed(1) + " MB";
  const seg = (ms) => (ms / 1000).toFixed(1) + " s";

  function linha(nome) {
    const li = document.createElement("li");
    li.className = "run";
    li.innerHTML = '<span class="s">…</span><span class="n"></span><span class="v"></span>';
    li.querySelector(".n").textContent = nome;
    $("passos").appendChild(li);
    return li;
  }

  async function passo(nome, fn) {
    state.corrida.passo = nome;
    salvar(state.corrida);
    const li = linha(nome),
      t0 = performance.now();
    try {
      const info = await fn();
      const ms = performance.now() - t0;
      li.className = "ok";
      li.querySelector(".s").textContent = "✓";
      li.querySelector(".v").textContent = seg(ms) + (info ? " · " + info : "");
      R.push("OK   " + nome + ": " + seg(ms) + (info ? " · " + info : ""));
    } catch (e) {
      const pula = e && e.pular;
      li.className = pula ? "run" : "fail";
      li.querySelector(".s").textContent = pula ? "–" : "✗";
      const msg = String((e && e.message) || e).slice(0, 200);
      li.querySelector(".v").textContent = msg;
      R.push((pula ? "SKIP " : "FAIL ") + nome + ": " + msg);
    }
  }

  // HUB-CHECK v8: the iPhone (v5) could not open a new ffmpeg worker right after closing one ("loading the worker",
  // 0.0 s), but ran 6 jobs in one worker fine. So each worker is opened once and reused (slot = one per core); a worker
  // that dies is opened again, up to 3 times, 2 s apart. All are ended at the end of the run.
  const fixos = {};
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const aberturas = [];

  function chamar(url, msg, fim, slot = 0, limite = 0) {
    const k = url + "#" + slot;
    const vez = (fixos[k] = (fixos[k] || Promise.resolve())
      .catch(() => {})
      .then(async () => {
        let ultimo;
        for (let tent = 1; tent <= 3; tent++) {
          try {
            return await umaVez(k, url, msg, fim, limite);
          } catch (e) {
            ultimo = e;
            if (!e.morreu) throw e;
            aberturas.push(String(e.message).slice(0, 90));
            await espera(2000);
          }
        }
        throw ultimo;
      }));
    return vez;
  }

  const vivos = {};

  function umaVez(k, url, msg, fim, limite) {
    return new Promise((ok0, erro0) => {
      // the time limit ends with this call (v10: it stayed armed, so a reused worker was killed 90 s after the call before
      // it, in the middle of the next one: "round 3 ... no answer in 90 s (stuck)")
      let tl = 0;
      const ok = (v) => {
          clearTimeout(tl);
          ok0(v);
        },
        erro = (e) => {
          clearTimeout(tl);
          erro0(e);
        };
      if (limite)
        tl = setTimeout(() => {
          if (vivos[k]) {
            vivos[k].terminate();
            delete vivos[k];
          }
          erro(new Error("no answer in " + limite / 1000 + " s (stuck)"));
        }, limite);
      const novo = !vivos[k];
      const w = vivos[k] || (vivos[k] = new Worker(url, { type: "module" })),
        t0 = performance.now();
      let fase = novo ? "loading the worker" : "reused worker";
      const onde = () => " (phase: " + fase + ", after " + seg(performance.now() - t0) + ")";
      w.onmessage = (e) => {
        if (e.data && e.data.tipo === "fase") {
          fase = e.data.fase;
          return;
        }
        if (e.data && e.data.tipo === "progresso") fase = "working";
        if (fim(e.data)) {
          e.data.erro
            ? erro(new Error(e.data.erro + onde()))
            : e.data.tipo === "erro"
              ? erro(new Error(e.data.texto + onde()))
              : ok(e.data);
        }
      };
      w.onerror = (e) => {
        w.terminate();
        delete vivos[k];
        erro(Object.assign(new Error((e.message || "worker stopped with no message") + onde()), { morreu: true }));
      };
      w.postMessage(msg);
    });
  }

  function fechar(url, slot = 0) {
    const k = url + "#" + slot;
    if (vivos[k]) {
      vivos[k].terminate();
      delete vivos[k];
    }
    delete fixos[k];
  }

  function fecharTodos() {
    for (const k in vivos) {
      vivos[k].terminate();
      delete vivos[k];
    }
    for (const k in fixos) delete fixos[k];
  }

  const pular = (o, nome) => {
    if (!o) throw Object.assign(new Error("skipped: no " + nome + " (an earlier step failed)"), { pular: true });
  };
  const nota = (antes) =>
    aberturas.length > antes ? aberturas.length - antes + " worker reopened (" + aberturas[antes] + ")" : "";
  const gerar = (args, out) =>
    chamar("gerar-worker.js?v=3", { args, out }, () => true).then((r) => {
      if (r.ret !== 0 || !r.blob.size) throw new Error("ffmpeg " + r.ret);
      return r.blob;
    });

  return { $, R, salvar, ler, mb, seg, passo, aberturas, chamar, fechar, fecharTodos, pular, nota, gerar, state };
})();
