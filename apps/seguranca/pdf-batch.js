// Check PDF security, many PDFs, a folder or a ZIP: cleans each one and gives back the whole set.
// The cleaned set is one ZIP; files that are not PDF are copied as they are.
const PdfBatch = (function () {
  const { pt, T, state } = PdfPage;
  const { latin1, inflarU8 } = PdfBytes;
  const { lerZip, crc32, dosData, zip } = PdfZip;
  const { limparBytes, compactadoU8 } = PdfNames;
  const { desempacotar } = PdfRemove;
  const { salvarParte, salvarUm, salvar } = PdfSave;

  var PARTE = 2e9; // max ZIP part size, like Google Drive downloads

  function gb(b) {
    return b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : Math.ceil(b / 1e6) + " MB";
  }

  function limparLote(fs) {
    // the ZIP gets the source's name (ZIP or top folder), so unzipping recreates the same folder
    var raiz =
      fs.length === 1 && /\.zip$/i.test(fs[0].name)
        ? fs[0].name.replace(/\.zip$/i, "")
        : (fs[0].webkitRelativePath || "").split("/")[0] || "";
    function add(e, o) {
      o.dt = e.dt;
      itens.push(o);
    }
    var ul = document.getElementById("lote-lista"),
      st = document.getElementById("lote-st"),
      itens = [],
      log = [],
      nLimpos = 0,
      nComp = 0,
      i = 0;
    ul.textContent = "";
    document.getElementById("lote").hidden = false;
    document.getElementById("res").hidden = true;
    document.getElementById("lote-t").textContent = T("Limpeza em lote", "Batch clean");
    document.getElementById("lote-zip").hidden = document.getElementById("lote-log").hidden = true;
    function linha(t, d) {
      var li = document.createElement("li"),
        b = document.createElement("b"),
        sm = document.createElement("small");
      b.textContent = t;
      sm.textContent = d;
      li.appendChild(b);
      li.appendChild(sm);
      ul.appendChild(li);
    }
    var ents = [],
      nZip = 0;
    st.textContent = T("Lendo…", "Reading…");
    Promise.all(
      fs.map(function (f) {
        if (/\.zip$/i.test(f.name))
          return lerZip(f).then(function (es) {
            nZip++;
            return es;
          });
        return [{ nome: f.webkitRelativePath || f.name, blob: f, m: -1, dt: dosData(f.lastModified) }];
      }),
    )
      .then(function (ls) {
        ls.forEach(function (l) {
          ents = ents.concat(l);
        });
        // no folder paths came with the files: the ZIP would be flat, so stop and point to the ZIP route
        if (
          !nZip &&
          ents.length > 1 &&
          !ents.some(function (e) {
            return e.nome.indexOf("/") >= 0;
          })
        )
          linha(
            T("Sem estrutura de pastas", "No folder structure"),
            T(
              "Este aparelho não informou as pastas. Para manter as subpastas: no Arquivos, toque e segure a pasta › Comprimir, e escolha o .zip aqui.",
              "This device didn't pass the folders. To keep subfolders: in Files, long-press the folder › Compress, then pick that .zip here.",
            ),
          );
        fs = ents;
        // read the total size first and say how many 2 GB parts it will make before starting
        var tot = 0,
          grandes = [];
        ents.forEach(function (e) {
          var t = e.m >= 0 ? (/\.pdf$/i.test(e.nome) ? e.us : e.cs) : e.blob.size;
          tot += t;
          if (t > PARTE) grandes.push(e.nome);
        });
        var np = Math.max(1, Math.ceil(tot / PARTE));
        st.textContent =
          ents.length +
          T(" arquivos · ", " files · ") +
          gb(tot) +
          " → " +
          np +
          T(" parte(s) ZIP de até 2 GB", " ZIP part(s) of up to 2 GB");
        if (grandes.length)
          linha(
            T("Arquivos maiores que 2 GB", "Files over 2 GB"),
            T(
              "Cada um vai sozinho numa parte maior, que pode falhar no download do Safari: ",
              "Each goes alone in a larger part, which Safari may fail to download: ",
            ) + grandes.slice(0, 5).join(", "),
          );
        if (np > 1)
          linha(
            T("Como fica", "How it works"),
            T(
              "Cada parte leva pastas inteiras de um só destino (mostrado no botão). No iPad: descompacte a parte, " +
                "selecione tudo dentro, mova para esse destino e toque em Substituir.",
              "Each part holds whole folders for one destination (shown on its button). On iPad: unzip a part, select " +
                "everything inside, move it into that destination and tap Replace.",
            ),
          );
        var ini = document.createElement("button");
        ini.type = "button";
        ini.className = "parte";
        ini.style.cssText = document.getElementById("lote-zip").style.cssText;
        ini.textContent = T("Começar", "Start");
        ini.onclick = function () {
          ini.remove();
          prox();
        };
        st.parentNode.insertBefore(ini, st.nextSibling);
      })
      .catch(function (e) {
        st.textContent = String(e);
      });
    function prox() {
      if (i >= fs.length) return fim();
      var e = fs[i++],
        f = e.blob,
        nome = e.nome,
        pdf = /\.pdf$/i.test(nome);
      st.textContent = i + " / " + fs.length + " · " + nome;
      if (e.m >= 0 && !pdf) {
        add(e, { nome: nome, dados: f, crc: e.crc, tam: e.cs, us: e.us, m: e.m });
        return setTimeout(prox, 0);
      } // copied from the ZIP as it is
      (e.m === 8
        ? f.arrayBuffer().then(function (b) {
            return inflarU8(new Uint8Array(b), "deflate-raw");
          })
        : f.arrayBuffer().then(function (b) {
            return new Uint8Array(b);
          })
      )
        .then(function (u8) {
          if (!pdf || latin1(u8.subarray(0, 1024)).indexOf("%PDF-") < 0) {
            add(
              e,
              e.m >= 0
                ? { nome: nome, dados: f, crc: e.crc, tam: e.cs, us: e.us, m: e.m }
                : { nome: nome, dados: f, crc: crc32(u8), tam: u8.length },
            );
            return;
          }
          var r = limparBytes(u8);
          // danger inside object streams: qpdf opens them, then the names are removed like the others (comp = could not)
          return compactadoU8(r.u8)
            .then(function (comp) {
              if (!comp) return [r, false];
              return desempacotar(new Blob([r.u8])).then(
                function (u2) {
                  var r2 = limparBytes(u2);
                  r2.feitos = r.feitos.concat(r2.feitos);
                  return [r2, false];
                },
                function () {
                  return [r, true];
                },
              );
            })
            .then(function (x) {
              var r = x[0],
                comp = x[1];
              if (r.feitos.length)
                add(e, {
                  nome: nome,
                  dados: new Blob([r.u8], { type: "application/pdf" }),
                  crc: crc32(r.u8),
                  tam: r.u8.length,
                  limpo: 1,
                }); // Blob: out of the page's memory
              else if (e.m >= 0)
                add(e, { nome: nome, dados: f, crc: e.crc, tam: e.cs, us: e.us, m: e.m }); // unchanged: copied from the ZIP
              else add(e, { nome: nome, dados: f, crc: crc32(r.u8), tam: r.u8.length });
              var txt =
                (r.feitos.length
                  ? T("Limpo: ", "Cleaned: ") + r.feitos.join(", ")
                  : T("Nada perigoso", "Nothing dangerous")) +
                (comp
                  ? T(
                      " · ATENÇÃO: perigo em parte compactada que não abriu; verifique este PDF sozinho",
                      " · WARNING: danger in a compressed part that did not open; check this PDF alone",
                    )
                  : "");
              if (r.feitos.length) nLimpos++;
              if (comp) nComp++;
              if (r.feitos.length || comp) linha(nome, txt);
              log.push(nome + " — " + txt);
            });
        })
        .catch(function (e) {
          log.push(nome + " — " + T("erro: ", "error: ") + e);
          linha(nome, String(e));
        })
        .then(function () {
          setTimeout(prox, 0);
        });
    }
    function fim() {
      var pdfs = log.length;
      st.textContent =
        fs.length +
        T(" arquivos · ", " files · ") +
        pdfs +
        " PDF · " +
        nLimpos +
        T(" limpos", " cleaned") +
        (nComp ? " · " + nComp + T(" com perigo compactado", " with compressed danger") : "");
      if (!nLimpos && !nComp)
        linha(T("Tudo limpo", "All clean"), T("Nenhum PDF tinha partes perigosas.", "No PDF had dangerous parts."));
      state.lote = {
        nome: (raiz || T("pdfs-limpos", "clean-pdfs")) + ".zip",
        blob: zip(itens),
        log: [
          "InkDOS Hub · " + T("Limpeza de PDFs em lote", "Batch PDF clean"),
          new Date().toISOString(),
          st.textContent,
          "",
        ]
          .concat(log)
          .join("\n"),
      };
      // split into parts of up to 2 GB, in order, every entry keeping its full original path
      var z = document.getElementById("lote-zip"),
        bar = z.parentNode;
      z.hidden = true;
      ul.parentNode.insertBefore(bar, ul);
      Array.prototype.slice.call(bar.querySelectorAll(".parte")).forEach(function (b) {
        b.remove();
      });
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
      partes = partes.map(function (p) {
        return {
          dest: p.dest,
          itens: p.itens.map(function (it) {
            return Object.assign({}, it, { nome: it.nome.slice(p.dest.length) });
          }),
        };
      });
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
        if (partes.length > 1)
          b.textContent += " → " + (p.dest ? p.dest.replace(/\/$/, "") : T("(raiz)", "(top level)"));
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
      // changed PDFs one by one: each saved straight over its original (folder path shown)
      var lim = itens.filter(function (it) {
        return it.limpo;
      });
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
      box.appendChild(bz);
      // guide: putting the changed PDFs back over the originals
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
      box.appendChild(gd);
      var lu = document.createElement("ul");
      lu.className = "lista";
      box.appendChild(lu);
      lim.forEach(function (it) {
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
        lu.appendChild(li);
      });
      // full copy in ZIP parts stays available, folded away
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
      dz.appendChild(bar);
      if (lim.length) ul.parentNode.insertBefore(box, dz);
      var lg = document.getElementById("lote-log");
      box.insertBefore(lg, lu);
      var l = document.getElementById("lote-log");
      l.hidden = false;
      l.textContent = T("Salvar relatório", "Save report");
    }
  }

  return { limparLote };
})();
