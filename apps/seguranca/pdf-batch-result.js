// Check PDF security, the end of a batch: the changed PDFs one by one, and the whole set in ZIP parts of up to 2 GB.
const PdfBatchResult = (function () {
  const { pt, T, state } = PdfPage;
  const { zip } = PdfZip;
  const { salvarParte, salvarUm, salvar } = PdfSave;

  var PARTE = 2e9; // max ZIP part size, like Google Drive downloads

  function gb(b) {
    return b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : Math.ceil(b / 1e6) + " MB";
  }

  function writeSummary(batch, total) {
    var st = batch.st,
      log = batch.log,
      raiz = batch.raiz;
    var pdfs = log.length;
    st.textContent =
      total +
      T(" arquivos · ", " files · ") +
      pdfs +
      " PDF · " +
      batch.nLimpos +
      T(" limpos", " cleaned") +
      (batch.nComp ? " · " + batch.nComp + T(" com perigo compactado", " with compressed danger") : "");
    if (!batch.nLimpos && !batch.nComp)
      batch.linha(T("Tudo limpo", "All clean"), T("Nenhum PDF tinha partes perigosas.", "No PDF had dangerous parts."));
    state.lote = {
      nome: (raiz || T("pdfs-limpos", "clean-pdfs")) + ".zip",
      blob: zip(batch.itens),
      log: [
        "InkDOS Hub · " + T("Limpeza de PDFs em lote", "Batch PDF clean"),
        new Date().toISOString(),
        st.textContent,
        "",
      ]
        .concat(log)
        .join("\n"),
    };
  }

  // iPad Files can't merge folders: never split a folder across parts. Big folders are opened up level by level;
  // every part holds whole folders (or loose files) of ONE destination folder, with paths relative to it
  function tamDe(l) {
    return l.reduce(function (a, it) {
      return a + it.tam;
    }, 0);
  }
  function unidades(lista, pre, out) {
    var soltos = [],
      subs = {},
      ord = [];
    lista.forEach(function (it) {
      var rel = it.nome.slice(pre.length),
        i0 = rel.indexOf("/");
      if (i0 < 0) soltos.push(it);
      else {
        var s = rel.slice(0, i0);
        if (!subs[s]) {
          subs[s] = [];
          ord.push(s);
        }
        subs[s].push(it);
      }
    });
    if (soltos.length) out.push({ dest: pre, itens: soltos });
    ord.forEach(function (s) {
      if (tamDe(subs[s]) <= PARTE) out.push({ dest: pre, itens: subs[s] });
      else unidades(subs[s], pre + s + "/", out);
    });
    return out;
  }

  function planParts(itens) {
    var us = tamDe(itens) <= PARTE ? [{ dest: "", itens: itens }] : unidades(itens, "", []),
      partes = [],
      acc = 0;
    us.forEach(function (u) {
      var t = tamDe(u.itens),
        ult = partes[partes.length - 1];
      if (!ult || ult.dest !== u.dest || (acc > 0 && acc + t > PARTE)) {
        ult = { dest: u.dest, itens: [] };
        partes.push(ult);
        acc = 0;
      }
      ult.itens.push.apply(ult.itens, u.itens);
      acc += t;
    });
    return partes.map(function (p) {
      return {
        dest: p.dest,
        itens: p.itens.map(function (it) {
          return Object.assign({}, it, { nome: it.nome.slice(p.dest.length) });
        }),
      };
    });
  }

  // One button for each part, before the button of the report.
  function addPartButtons(partes, raiz, z, bar) {
    var base = raiz || T("pdfs-limpos", "clean-pdfs");
    partes.forEach(function (p, k) {
      var g = p.itens,
        nome = partes.length > 1 ? base + "-" + ("00" + (k + 1)).slice(-3) + ".zip" : base + ".zip",
        tam = g.reduce(function (a, it) {
          return a + it.tam;
        }, 0);
      var b = document.createElement("button");
      b.type = "button";
      b.className = "parte";
      b.style.cssText = z.style.cssText;
      b.textContent =
        (partes.length > 1
          ? T("Salvar parte ", "Save part ") + (k + 1) + "/" + partes.length
          : T("Salvar ZIP", "Save ZIP")) +
        " · " +
        gb(tam);
      if (partes.length > 1) b.textContent += " → " + (p.dest ? p.dest.replace(/\/$/, "") : T("(raiz)", "(top level)"));
      var rot = b.textContent;
      b.onclick = function () {
        salvarParte(zip(g), nome, b, rot);
      };
      bar.insertBefore(b, document.getElementById("lote-log"));
    });
    if (partes.length > 1)
      state.lote.log +=
        "\n\n" +
        T("Partes:", "Parts:") +
        "\n" +
        partes
          .map(function (p, k) {
            return "  " + (k + 1) + " → " + (p.dest || T("(raiz)", "(top level)"));
          })
          .join("\n");
  }

  function changedOnlyButton(lim, raiz) {
    // all changed PDFs in one small ZIP with their full original paths: for a file manager that merges (XeOS, a PC)
    var bz = document.createElement("button");
    bz.type = "button";
    bz.style.cssText = document.getElementById("lote-zip").style.cssText + ";margin:0 0 10px";
    var nz = (raiz || T("pdfs-limpos", "clean-pdfs")) + T("-so-alterados.zip", "-changed-only.zip"),
      gz = tamDe(lim);
    bz.textContent =
      T("Salvar só os alterados (ZIP, caminhos originais) · ", "Save changed only (ZIP, original paths) · ") + gb(gz);
    bz.onclick = function () {
      salvar(zip(lim), nz);
      bz.textContent = "✓ " + bz.textContent.replace(/^✓ /, "");
    };
    return bz;
  }

  // guide: putting the changed PDFs back over the originals
  function putBackGuide() {
    var gd = document.createElement("details");
    gd.style.cssText = "margin:0 0 12px;font-size:14px";
    var gs = document.createElement("summary");
    gs.style.cssText = "cursor:pointer;font-weight:600";
    gs.textContent = T("Como devolver os arquivos para o lugar", "How to put the files back");
    gd.appendChild(gs);
    var ol = document.createElement("ol");
    ol.style.cssText = "margin:8px 0 0;padding-left:20px;color:var(--muted)";
    (pt
      ? [
          "Toque em “Salvar só os alterados”. O ZIP tem só os PDFs limpos, cada um no caminho original.",
          "XeOS: no gerenciador de arquivos, extraia o ZIP por cima da pasta de origem no iCloud e escolha " +
            "substituir. Se ele criar uma cópia em vez de juntar as pastas, apague a cópia e use o Windows.",
          "Windows: mande o ZIP pelo app Transferir. No PC, botão direito › Extrair tudo › escolha a pasta de " +
            "origem dentro do iCloud Drive › Substituir os arquivos no destino.",
          "O iCloud sobe só esses arquivos; não precisa baixar o resto. Espere terminar (✓ na nuvem) antes de mexer neles em outro aparelho.",
          "Sem computador: use “Salvar” em cada arquivo da lista abaixo › Salvar em Arquivos › pasta indicada › Substituir.",
        ]
      : [
          "Tap “Save changed only”. The ZIP holds only the cleaned PDFs, each at its original path.",
          "XeOS: in the file manager, extract the ZIP over the source folder in iCloud and choose replace. If it " +
            "makes a copy instead of merging folders, delete the copy and use Windows.",
          "Windows: send the ZIP with the Transfer app. On the PC, right-click › Extract All › pick the source " +
            "folder inside iCloud Drive › Replace the files in the destination.",
          "iCloud uploads only these files; nothing else needs downloading. Wait until it finishes (✓ on the cloud " +
            "icon) before touching them on another device.",
          "No computer: use “Save” on each file in the list below › Save to Files › the folder shown › Replace.",
        ]
    ).forEach(function (t) {
      var li = document.createElement("li");
      li.style.margin = "4px 0";
      li.textContent = t;
      ol.appendChild(li);
    });
    gd.appendChild(ol);
    return gd;
  }

  function changedFile(it) {
    var i0 = it.nome.lastIndexOf("/"),
      pasta = i0 >= 0 ? it.nome.slice(0, i0) : T("(raiz)", "(top level)"),
      arq = it.nome.slice(i0 + 1);
    var file = new File([it.dados], arq, { type: "application/pdf" });
    var li = document.createElement("li");
    li.style.cssText = "display:flex;align-items:center;gap:10px";
    var tx = document.createElement("div");
    tx.style.cssText = "flex:1;min-width:0";
    var b1 = document.createElement("b"),
      s1 = document.createElement("small");
    b1.textContent = arq;
    s1.textContent = "→ " + pasta;
    tx.appendChild(b1);
    tx.appendChild(s1);
    var bt = document.createElement("button");
    bt.type = "button";
    bt.style.cssText = document.getElementById("lote-zip").style.cssText + ";flex:0 0 auto";
    bt.textContent = T("Salvar", "Save");
    bt.onclick = function () {
      salvarUm(file, function () {
        bt.textContent = "✓";
        li.style.opacity = ".55";
      });
    };
    li.appendChild(tx);
    li.appendChild(bt);
    return li;
  }

  // changed PDFs one by one: each saved straight over its original (folder path shown)
  function changedFiles(lim, raiz) {
    var velho = document.getElementById("alterados");
    if (velho) velho.remove();
    var box = document.createElement("div");
    box.id = "alterados";
    var h = document.createElement("h2");
    h.textContent =
      T("Arquivos alterados: ", "Changed files: ") +
      lim.length +
      T(" — salve cada um por cima do original", " — save each one over its original");
    box.appendChild(h);
    var dica = document.createElement("p");
    dica.style.cssText = "color:var(--muted);font-size:13px;margin:0 0 8px";
    dica.textContent = window.showSaveFilePicker
      ? T(
          "Toque em Salvar, abra a pasta indicada e confirme Substituir.",
          "Tap Save, open the folder shown and confirm Replace.",
        )
      : T(
          "Toque em Salvar › Salvar em Arquivos › abra a pasta indicada › Salvar › Substituir.",
          "Tap Save › Save to Files › open the folder shown › Save › Replace.",
        );
    box.appendChild(dica);
    box.appendChild(changedOnlyButton(lim, raiz));
    box.appendChild(putBackGuide());
    var lu = document.createElement("ul");
    lu.className = "lista";
    box.appendChild(lu);
    lim.forEach(function (it) {
      lu.appendChild(changedFile(it));
    });
    return box;
  }

  // full copy in ZIP parts stays available, folded away
  function foldedCopy(ul) {
    var dz = document.getElementById("copia-zip");
    if (!dz) {
      dz = document.createElement("details");
      dz.id = "copia-zip";
      var sm = document.createElement("summary");
      sm.textContent = T("Cópia completa em partes ZIP", "Full copy in ZIP parts");
      sm.style.cssText = "cursor:pointer;font-weight:600;margin:14px 0 8px";
      dz.appendChild(sm);
    }
    ul.parentNode.insertBefore(dz, ul);
    return dz;
  }

  function showBatchResult(batch, total) {
    var ul = batch.ul,
      itens = batch.itens,
      raiz = batch.raiz;
    writeSummary(batch, total);
    // split into parts of up to 2 GB, in order, every entry keeping its full original path
    var z = document.getElementById("lote-zip"),
      bar = z.parentNode;
    z.hidden = true;
    ul.parentNode.insertBefore(bar, ul);
    Array.prototype.slice.call(bar.querySelectorAll(".parte")).forEach(function (b) {
      b.remove();
    });
    var partes = planParts(itens);
    addPartButtons(partes, raiz, z, bar);
    var lim = itens.filter(function (it) {
      return it.limpo;
    });
    var box = changedFiles(lim, raiz);
    var dz = foldedCopy(ul);
    dz.appendChild(bar);
    if (lim.length) ul.parentNode.insertBefore(box, dz);
    var lg = document.getElementById("lote-log");
    box.insertBefore(lg, box.lastChild);
    var l = document.getElementById("lote-log");
    l.hidden = false;
    l.textContent = T("Salvar relatório", "Save report");
  }

  return { PARTE, gb, showBatchResult };
})();
