// Check PDF security, many PDFs, a folder or a ZIP: cleans each one and gives back the whole set.
// The cleaned set is one ZIP; files that are not PDF are copied as they are.
const PdfBatch = (function () {
  const { T } = PdfPage;
  const { latin1, inflarU8 } = PdfBytes;
  const { lerZip, crc32, dosData } = PdfZip;
  const { limparBytes, compactadoU8 } = PdfNames;
  const { desempacotar } = PdfRemove;
  const { PARTE, gb, showBatchResult } = PdfBatchResult;

  // What one batch keeps while it runs: the entries of the new ZIP, the report, the counts, its places on the page.
  function newBatch(fs) {
    // the ZIP gets the source's name (ZIP or top folder), so unzipping recreates the same folder
    var raiz =
      fs.length === 1 && /\.zip$/i.test(fs[0].name)
        ? fs[0].name.replace(/\.zip$/i, "")
        : (fs[0].webkitRelativePath || "").split("/")[0] || "";
    var ul = document.getElementById("lote-lista"),
      st = document.getElementById("lote-st");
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
    return { raiz: raiz, ul: ul, st: st, linha: linha, itens: [], log: [], nLimpos: 0, nComp: 0 };
  }

  // One chosen file: the entries of a ZIP, or the file itself as the only entry.
  function readEntries(f) {
    if (/\.zip$/i.test(f.name)) return lerZip(f);
    return [{ nome: f.webkitRelativePath || f.name, blob: f, m: -1, dt: dosData(f.lastModified) }];
  }

  function explainPlan(batch, ents, fromZip) {
    // no folder paths came with the files: the ZIP would be flat, so stop and point to the ZIP route
    if (
      !fromZip &&
      ents.length > 1 &&
      !ents.some(function (e) {
        return e.nome.indexOf("/") >= 0;
      })
    )
      batch.linha(
        T("Sem estrutura de pastas", "No folder structure"),
        T(
          "Este aparelho não informou as pastas. Para manter as subpastas: no Arquivos, toque e segure a pasta › Comprimir, e escolha o .zip aqui.",
          "This device didn't pass the folders. To keep subfolders: in Files, long-press the folder › Compress, then pick that .zip here.",
        ),
      );
    // read the total size first and say how many 2 GB parts it will make before starting
    var tot = 0,
      grandes = [];
    ents.forEach(function (e) {
      var t = e.m >= 0 ? (/\.pdf$/i.test(e.nome) ? e.us : e.cs) : e.blob.size;
      tot += t;
      if (t > PARTE) grandes.push(e.nome);
    });
    var np = Math.max(1, Math.ceil(tot / PARTE));
    batch.st.textContent =
      ents.length +
      T(" arquivos · ", " files · ") +
      gb(tot) +
      " → " +
      np +
      T(" parte(s) ZIP de até 2 GB", " ZIP part(s) of up to 2 GB");
    if (grandes.length)
      batch.linha(
        T("Arquivos maiores que 2 GB", "Files over 2 GB"),
        T(
          "Cada um vai sozinho numa parte maior, que pode falhar no download do Safari: ",
          "Each goes alone in a larger part, which Safari may fail to download: ",
        ) + grandes.slice(0, 5).join(", "),
      );
    if (np > 1)
      batch.linha(
        T("Como fica", "How it works"),
        T(
          "Cada parte leva pastas inteiras de um só destino (mostrado no botão). No iPad: descompacte a parte, " +
            "selecione tudo dentro, mova para esse destino e toque em Substituir.",
          "Each part holds whole folders for one destination (shown on its button). On iPad: unzip a part, select " +
            "everything inside, move it into that destination and tap Replace.",
        ),
      );
  }

  function addStartButton(st, start) {
    var ini = document.createElement("button");
    ini.type = "button";
    ini.className = "parte";
    ini.style.cssText = document.getElementById("lote-zip").style.cssText;
    ini.textContent = T("Começar", "Start");
    ini.onclick = function () {
      ini.remove();
      start();
    };
    st.parentNode.insertBefore(ini, st.nextSibling);
  }

  function add(batch, e, o) {
    o.dt = e.dt;
    batch.itens.push(o);
  }

  // The entry goes to the new ZIP with the bytes it had in the old one.
  function copyFromZip(batch, e) {
    add(batch, e, { nome: e.nome, dados: e.blob, crc: e.crc, tam: e.cs, us: e.us, m: e.m });
  }

  function readBytes(e) {
    return e.m === 8
      ? e.blob.arrayBuffer().then(function (b) {
          return inflarU8(new Uint8Array(b), "deflate-raw");
        })
      : e.blob.arrayBuffer().then(function (b) {
          return new Uint8Array(b);
        });
  }

  // Takes the dangerous names out; gives [what limparBytes found, whether danger was left in a compressed part].
  function cleanPdf(u8) {
    var r = limparBytes(u8);
    // danger inside object streams: qpdf opens them, then the names are removed like the others (comp = could not)
    return compactadoU8(r.u8).then(function (comp) {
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
    });
  }

  function addCleaned(batch, e, r, comp) {
    var nome = e.nome,
      f = e.blob;
    if (r.feitos.length)
      add(batch, e, {
        nome: nome,
        dados: new Blob([r.u8], { type: "application/pdf" }),
        crc: crc32(r.u8),
        tam: r.u8.length,
        limpo: 1,
      }); // Blob: out of the page's memory
    else if (e.m >= 0)
      copyFromZip(batch, e); // unchanged: copied from the ZIP
    else add(batch, e, { nome: nome, dados: f, crc: crc32(r.u8), tam: r.u8.length });
    var txt =
      (r.feitos.length ? T("Limpo: ", "Cleaned: ") + r.feitos.join(", ") : T("Nada perigoso", "Nothing dangerous")) +
      (comp
        ? T(
            " · ATENÇÃO: perigo em parte compactada que não abriu; verifique este PDF sozinho",
            " · WARNING: danger in a compressed part that did not open; check this PDF alone",
          )
        : "");
    if (r.feitos.length) batch.nLimpos++;
    if (comp) batch.nComp++;
    if (r.feitos.length || comp) batch.linha(nome, txt);
    batch.log.push(nome + " — " + txt);
  }

  // Cleans or copies one entry; the promise ends when it is in the new ZIP.
  function processEntry(batch, e) {
    var f = e.blob,
      nome = e.nome,
      pdf = /\.pdf$/i.test(nome);
    return readBytes(e)
      .then(function (u8) {
        if (!pdf || latin1(u8.subarray(0, 1024)).indexOf("%PDF-") < 0) {
          if (e.m >= 0) copyFromZip(batch, e);
          else add(batch, e, { nome: nome, dados: f, crc: crc32(u8), tam: u8.length });
          return;
        }
        return cleanPdf(u8).then(function (x) {
          addCleaned(batch, e, x[0], x[1]);
        });
      })
      .catch(function (e) {
        batch.log.push(nome + " — " + T("erro: ", "error: ") + e);
        batch.linha(nome, String(e));
      });
  }

  function runBatch(batch, ents) {
    var i = 0;
    function prox() {
      if (i >= ents.length) return showBatchResult(batch, ents.length);
      var e = ents[i++];
      batch.st.textContent = i + " / " + ents.length + " · " + e.nome;
      if (e.m >= 0 && !/\.pdf$/i.test(e.nome)) {
        copyFromZip(batch, e);
        return setTimeout(prox, 0);
      }
      processEntry(batch, e).then(function () {
        setTimeout(prox, 0);
      });
    }
    prox();
  }

  function limparLote(fs) {
    var batch = newBatch(fs);
    batch.ul.textContent = "";
    document.getElementById("lote").hidden = false;
    document.getElementById("res").hidden = true;
    document.getElementById("lote-t").textContent = T("Limpeza em lote", "Batch clean");
    document.getElementById("lote-zip").hidden = document.getElementById("lote-log").hidden = true;
    batch.st.textContent = T("Lendo…", "Reading…");
    Promise.all(fs.map(readEntries))
      .then(function (ls) {
        var ents = [].concat.apply([], ls);
        var fromZip = fs.some(function (f) {
          return /\.zip$/i.test(f.name);
        });
        explainPlan(batch, ents, fromZip);
        addStartButton(batch.st, function () {
          runBatch(batch, ents);
        });
      })
      .catch(function (e) {
        batch.st.textContent = String(e);
      });
  }

  return { limparLote };
})();
