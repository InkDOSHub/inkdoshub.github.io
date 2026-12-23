// InkTools, the journal of a run: a closed tab can start it again from the kept copies.
const ToolJournal = (function () {
  "use strict";
  const { $, BY } = ToolList;
  const { state, show } = ToolFiles;
  const { seg } = ToolCommands;

  /* INKTOOLS-JOURNAL (owner 17/12: a closed tab, a locked screen or a left app must not lose the work): before a run the
     chosen files are copied to the private disk with the tool and its options (InkTrabalhos, never the password); the
     copy is removed when the run ends. A run cut short is offered again on the next visit: Run again needs no new pick. */
  const T = () => window.InkTrabalhos;

  function formState() {
    const o = {};
    for (const el of document.querySelectorAll('#opts [id^="o-"]')) {
      if (el.classList.contains("xt-seg")) o[el.id] = seg(el.id);
      else if (el.type === "checkbox") o[el.id] = el.checked;
      else if (el.tagName === "INPUT" && el.type !== "password") o[el.id] = el.value;
    }
    return o;
  }

  function setForm(o) {
    for (const [k, v] of Object.entries(o || {})) {
      const el = $(k);
      if (!el) continue;
      if (el.classList.contains("xt-seg")) {
        for (const b of el.children) b.classList.toggle("on", b.dataset.v === v);
      } else if (el.type === "checkbox") el.checked = !!v;
      else el.value = v;
    }
  }

  async function jobStart(say) {
    const J = T();
    if (!J || !state.files.length || !(await J.disponivel().catch(() => false))) return null;
    const id = J.novoId(),
      total = state.files.reduce((n, f) => n + f.size, 0);
    const st = {
      app: "inktools",
      route: state.cur,
      op: state.op,
      form: formState(),
      nomes: state.files.map((f) => ({ name: f.name, size: f.size, type: f.type })),
      copias: 0,
      parte: 0,
    };
    if (await J.cabe(total)) {
      let feito = 0;
      try {
        for (let k = 0; k < state.files.length; k++) {
          await J.guardar(id, ".in" + k, state.files[k], (p) =>
            say(Math.round((100 * (feito + p * state.files[k].size)) / total)),
          );
          feito += state.files[k].size;
          st.copias = k + 1;
        }
      } catch (_) {
        /* no room after all: the next visit asks for the files */
      }
    }
    await J.gravar(id, st).catch(() => {});
    return id;
  }

  async function pending() {
    const J = T();
    if (!J) return;
    const l = await J.listar("inktools");
    if (!l.length) return;
    await J.orfaos(l.map((j) => j.id)).catch(() => {});
    const j = l[0],
      t = BY[j.route],
      box = document.createElement("section");
    box.className = "xt-card";
    box.id = "pending";
    box.style.cssText = "margin:0 0 14px;padding:14px;display:flex;flex-direction:column;gap:10px";
    const p = document.createElement("div"),
      n = j.nomes.length;
    p.textContent =
      "Unfinished: " +
      (t ? t.name : j.op) +
      " on " +
      n +
      " file" +
      (n > 1 ? "s" : "") +
      " (" +
      new Date(j.quando).toLocaleString() +
      "). " +
      (j.copias >= n ? "The files are kept: Run again needs no new pick." : "Choose the files again to run it.");
    const r = document.createElement("div");
    r.className = "xt-row";
    const go = document.createElement("button");
    go.type = "button";
    go.className = "xt-btn xt-go";
    go.textContent = "Run again";
    const no = document.createElement("button");
    no.type = "button";
    no.className = "xt-btn";
    no.textContent = "Discard";
    no.onclick = async () => {
      await J.apagar(j.id);
      box.remove();
      for (const x of l.slice(1)) J.apagar(x.id);
    };
    go.onclick = async () => {
      box.remove();
      location.hash = "#" + j.route;
      ToolNavigation.route();
      setForm(j.form);
      state.files = [];
      if (j.copias >= n) {
        for (let k = 0; k < n; k++) {
          const f = await J.arquivo(j.id, ".in" + k, j.nomes[k].name);
          if (f) state.files.push(new File([f], j.nomes[k].name, { type: j.nomes[k].type || f.type }));
        }
      }
      show();
      if (state.files.length === n) {
        state.again = j.id;
        if (["lock", "unlock"].includes(j.op)) {
          $("o-pass").focus();
          $("res").hidden = false;
          $("st").className = "xt-st";
          $("st").textContent = "Type the password again (it is never saved), then Run.";
          return;
        }
        ToolRun.run();
      } else {
        J.apagar(j.id);
        $("res").hidden = false;
        $("st").className = "xt-st";
        $("st").textContent = "Choose the files again, then Run.";
      }
    };
    r.append(no, go);
    box.append(p, r);
    $("home").prepend(box);
  }

  return { T, jobStart, pending };
})();
