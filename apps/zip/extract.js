// Zip, extraction: to memory or to the private disk, with a journal so a closed tab can continue.
const ZipExtract = (function () {
  "use strict";
  const { t, $, state, msg, trabalhando } = ZipPage;
  const { limparLinks, cabe, pastaZip, faltando } = ZipDisk;
  const { rodar } = ZipEngines;
  const { lixoMac, pronto, gravarPasta } = ZipResults;

  // Starts the journal of an extraction that goes to the disk (retomar: the entry being continued).
  // Returns its id, its entry and the files still to extract.
  async function startJournal(sel, dest, escolhidos, retomar) {
    var jid = (state.jobZip = retomar ? retomar.id : InkTrabalhos.novoId());
    var total = 0,
      ultimo = 0,
      selRodar = sel;
    escolhidos.forEach(function (f) {
      total += f.tam;
    });
    var base = {
      app: "zip",
      op: "extract",
      nome: state.atual.arq.name,
      tamanho: state.atual.arq.size,
      tipo: state.atual.arq.type,
      copia: !!state.atual.copia,
      sel: sel,
      dest: dest,
      total: total,
      n: escolhidos.length,
      cripto: !!state.atual.senha,
    };
    if (!retomar && !state.atual.copia) {
      var c = await InkTrabalhos.copiar(
        jid,
        state.atual.arq,
        function (p) {
          trabalhando(
            t("Keeping a safe copy, so the work can continue if the tab closes · {percent}%", {
              percent: Math.round(p * 100),
            }),
            p,
          );
        },
        total,
      );
      trabalhando("");
      if (c) {
        state.atual.arq = c;
        state.atual.copia = true;
        base.copia = true;
      }
    }
    await InkTrabalhos.gravar(jid, Object.assign({}, base, { parte: retomar ? retomar.parte : 0 }));
    if (retomar) selRodar = await faltando(dest, escolhidos, (retomar.quando || Date.now()) - 5000);
    state.aoProgresso = function (p) {
      var now = Date.now();
      if (now - ultimo > 2000) {
        ultimo = now;
        InkTrabalhos.gravar(jid, Object.assign({}, base, { parte: p })).catch(function () {});
      }
    };
    InkTrabalhos.emAndamento(true);
    return { id: jid, base: base, sel: selRodar };
  }

  async function keepUnfinished(job, r, dest, escolhidos) {
    // the part done stays: Continue on the next open (or now, from the start page)
    var resta = await faltando(dest, escolhidos);
    msg(
      (r.erro || t("Wrong password.")) +
        " " +
        t("The files already extracted are kept: Continue from the start page (free some space first if it is full)."),
    );
    InkTrabalhos.gravar(
      job.id,
      Object.assign({}, job.base, { parte: 1 - resta.length / Math.max(1, escolhidos.length) }),
    ).catch(function () {});
    ZipResume.pendenteZip();
  }

  // The extracted files stay on the disk until their results are closed.
  function keepFinished(job) {
    InkTrabalhos.apagar(job.id)
      .then(function () {
        return InkTrabalhos.gravar(job.id, Object.assign({}, job.base, { copia: false, pronto: true, parte: 1 }));
      })
      .catch(function () {});
    state.jobPronto = job.id;
  }

  // lista: [{caminho}] written in zip/<dest>/
  async function readExtracted(dest, lista) {
    var base = await (await pastaZip()).getDirectoryHandle(dest),
      out = [];
    for (var k = 0; k < lista.length; k++) {
      var c = lista[k].caminho,
        partes = c.split("/"),
        d = base;
      try {
        for (var j = 0; j < partes.length - 1; j++) d = await d.getDirectoryHandle(partes[j]);
        out.push({ caminho: c, file: await (await d.getFileHandle(partes[partes.length - 1])).getFile() });
      } catch (x) {}
    }
    return out;
  }

  /* Extracts to zip/<dest>/ and returns [{caminho, file}] */
  /* JOBS-JOURNAL (owner 17/12: a 10 GB archive is a heavy job and must survive a closed tab): an extraction that goes to
   the disk keeps a journal (InkTrabalhos, app "zip"); the archive is copied once when it is not in the Hub and there is
   room (so Continue needs no new pick); files already extracted whole are kept, Continue extracts only the others
   (at most the file in progress is redone). The password is never written: an encrypted archive asks for it again. */
  async function extrair(sel, quieto, manter, retomar) {
    // manter: the result stays on the disk (the .tar opened next)
    if (state.atual && state.atual.local)
      return (sel || Object.keys(state.atual.local))
        .filter(function (c) {
          return state.atual.local[c];
        })
        .map(function (c) {
          return { caminho: c, file: state.atual.local[c] };
        });
    var dest = retomar ? retomar.dest : "x" + ++state.seq + "-" + Date.now().toString(36);
    msg("");
    var escolhidos = (state.atual.lista || []).filter(function (f) {
      return !f.pasta && (!sel || sel.indexOf(f.caminho) >= 0);
    });
    var mem = !retomar && cabe(escolhidos);
    // ZIP-TAP (owner 17/12, iPad: View and Extract of one file did nothing): a job in memory does not wait for the private
    // disk to be emptied (a previous 3 GB result can take a long time to delete there); a disk job says it is working meanwhile
    trabalhando(t("Reading…"), 0);
    if (!mem) await state.limpando;
    var job = null;
    if (!mem && !manter && window.InkTrabalhos && (await InkTrabalhos.disponivel()))
      job = await startJournal(sel, dest, escolhidos, retomar);
    var selRodar = job ? job.sel : sel;
    var r =
      !retomar || selRodar.length
        ? await rodar({
            op: "extract",
            arq: state.atual.arq,
            senha: state.atual.senha,
            sel: selRodar,
            dest: dest,
            mem: mem,
          })
        : { lista: [] };
    if (job) {
      state.aoProgresso = null;
      InkTrabalhos.emAndamento(false);
      state.jobZip = null;
      if (r.erro || r.senhaErrada) await keepUnfinished(job, r, dest, escolhidos);
      else {
        keepFinished(job);
        r.lista = escolhidos.map(function (f) {
          return { caminho: f.caminho, tam: f.tam };
        });
      }
    }
    if (r.senhaErrada) {
      $("senha-linha").hidden = false;
      msg(t("Type the archive's password and try again."));
      return null;
    }
    if (r.erro) msg(r.erro);
    if (mem) {
      var lm = r.arquivos || [];
      if (!lm.length && !quieto && !r.erro) msg(t("Nothing was extracted."));
      return lm;
    }
    if (!manter && !job) state.noDisco.push(dest);
    var out = await readExtracted(dest, r.lista || []);
    if (!out.length && !quieto && !r.erro) msg(t("Nothing was extracted."));
    return out;
  }

  async function extrairEMostrar(sel) {
    limparLinks();
    // ZIP-SAVE: "Extract all" leaves out the macOS copies (__MACOSX/, ._name): less to write and nothing to sort out after
    if (
      !sel &&
      state.atual &&
      state.atual.lista &&
      state.atual.lista.some(function (f) {
        return lixoMac(f.caminho);
      })
    ) {
      var sem = state.atual.lista
        .filter(function (f) {
          return !f.pasta && !lixoMac(f.caminho);
        })
        .map(function (f) {
          return f.caminho;
        });
      if (sem.length) sel = sem;
    }
    // computers: straight into a folder the person chooses
    var destino = null;
    if (window.showDirectoryPicker && (!sel || sel.length > 1)) {
      try {
        destino = await showDirectoryPicker({ mode: "readwrite" });
      } catch (x) {
        if (x && x.name === "AbortError") return;
      }
    }
    var out = await extrair(sel);
    if (!out || !out.length) return;
    if (destino) {
      await gravarPasta(destino, out);
      var p = $("pronto");
      p.innerHTML = "";
      var h = document.createElement("p");
      h.className = "ok";
      h.textContent = t('{n} files saved in the folder "{folder}".', { n: out.length, folder: destino.name });
      p.appendChild(h);
      p.hidden = false;
      return;
    }
    pronto(out.length === 1 ? t("Ready:") : t("{n} files extracted:", { n: out.length }), out);
  }

  return { extrair, extrairEMostrar };
})();
