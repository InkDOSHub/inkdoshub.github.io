// Zip, the finished files: the list of links, "Save to a folder" and the share sheet.
const ZipResults = (function () {
  "use strict";
  const { t, $, state, tam, msg, trabalhando } = ZipPage;

  function link(file, nome) {
    var a = document.createElement("a"),
      u = URL.createObjectURL(file);
    state.links.push(u);
    a.href = u;
    a.download = nome || file.name;
    a.textContent = nome || file.name;
    a.setAttribute("data-idioma-nao", "");
    return a;
  }

  // ZIP-SAVE (owner 17/12, iPad): macOS leaves "__MACOSX/" and "._name" copies in zips made on a Mac; they are not the person's files
  function lixoMac(c) {
    return /(^|\/)__MACOSX\//.test(c) || /(^|\/)\._[^\/]*$/.test(c) || /(^|\/)\.DS_Store$/.test(c);
  }

  var podeDividir = !!(
    navigator.share &&
    navigator.canShare &&
    !window.showDirectoryPicker &&
    !window.showSaveFilePicker
  );

  function pronto(titulo, arquivos) {
    var limpos = arquivos.filter(function (f) {
      return !lixoMac(f.caminho);
    });
    if (limpos.length) arquivos = limpos;
    var p = $("pronto");
    p.innerHTML = "";
    var h = document.createElement("p");
    h.className = "ok";
    h.textContent = titulo;
    p.appendChild(h);
    var l = document.createElement("div");
    l.className = "lista";
    arquivos.slice(0, 500).forEach(function (f) {
      var d = document.createElement("div"),
        m = document.createElement("span"),
        s = document.createElement("span");
      d.className = "it";
      s.className = "n";
      var a = link(f.file, f.caminho.split("/").pop());
      s.appendChild(a);
      // ZIP-SAVE: iPad/iPhone: a tap opens the share sheet for that one file ("Save to Files"); a download link in the tool's frame did nothing
      if (podeDividir && navigator.canShare({ files: [f.file] })) {
        a.removeAttribute("download");
        a.addEventListener("click", function (e) {
          e.preventDefault();
          compartilhar([f.file]);
        });
      } // no download attribute: the page's download panel stays out
      if (f.caminho.indexOf("/") > 0) {
        var sm = document.createElement("small");
        sm.textContent = f.caminho.slice(0, f.caminho.lastIndexOf("/"));
        s.appendChild(sm);
      }
      m.className = "t";
      m.textContent = tam(f.file.size);
      d.appendChild(s);
      d.appendChild(m);
      l.appendChild(d);
    });
    var pastas = document.createElement("div");
    pastas.id = "pastas";
    pastas.className = "linha";
    pastas.hidden = true;
    p.appendChild(pastas);
    p.appendChild(l);
    // "Save all to a folder": computers write the folder tree; iPad/iPhone use the share sheet
    // ("Save to Files" asks for the folder), which saves the files without their subfolders
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ink-btn acao";
    b.textContent = arquivos.length > 1 ? t("Save all to a folder") : t("Save to a folder");
    b.addEventListener("click", function () {
      salvarEmPasta(arquivos);
    });
    var lb = document.createElement("div");
    lb.className = "linha";
    lb.style.margin = "10px 0";
    lb.appendChild(b);
    p.insertBefore(lb, l);
    if (arquivos.length > 1) {
      var n = document.createElement("p");
      n.className = "nota";
      n.textContent = t("Tap a name to save only that file.");
      p.appendChild(n);
    }
    p.hidden = false;
    p.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  async function gravarPasta(destino, out) {
    for (var k = 0; k < out.length; k++) {
      trabalhando(t("Saving {n} of {total}", { n: k + 1, total: out.length }), k / out.length);
      var partes = out[k].caminho.split("/"),
        d = destino;
      for (var j = 0; j < partes.length - 1; j++) d = await d.getDirectoryHandle(partes[j], { create: true });
      var w = await (await d.getFileHandle(partes[partes.length - 1], { create: true })).createWritable();
      await w.write(out[k].file);
      await w.close();
    }
    trabalhando("");
  }

  async function salvarEmPasta(out) {
    msg("");
    try {
      if (window.showDirectoryPicker) {
        var destino = await showDirectoryPicker({ mode: "readwrite" });
        await gravarPasta(destino, out);
        msg("");
        $("msg").className = "nota ok";
        $("msg").textContent = t('{n} files saved in the folder "{folder}".', { n: out.length, folder: destino.name });
        return;
      }
      // XeOS has its own folders and offers them through showSaveFilePicker: one save per file,
      // with the archive path as the suggested name
      if (window.showSaveFilePicker) {
        for (var k = 0; k < out.length; k++) {
          trabalhando(t("Saving {n} of {total}", { n: k + 1, total: out.length }), k / out.length);
          // a plain name: a "/" in the name made XeOS fail ("file xeos-save-… does not exist")
          var nome = out[k].caminho.split("/").pop(),
            ext = (nome.match(/\.[A-Za-z0-9]{1,8}$/) || [""])[0];
          var op = { suggestedName: nome };
          if (ext)
            op.types = [
              {
                description: ext.slice(1).toUpperCase(),
                accept: { [out[k].file.type || "application/octet-stream"]: [ext] },
              },
            ];
          var fh = await showSaveFilePicker(op);
          var w = await fh.createWritable();
          await w.write(out[k].file);
          await w.close();
        }
        trabalhando("");
        $("msg").className = "nota ok";
        $("msg").textContent = t("{n} files saved.", { n: out.length });
        return;
      }
      // iPad/iPhone: the share sheet ("Save to Files") saves into the folder the person picks, but
      // cannot make subfolders, so each folder of the archive gets its own button
      if (!(navigator.share && navigator.canShare && navigator.canShare({ files: [out[0].file] }))) {
        msg(t("This browser cannot save to a folder. Tap each name to save it."));
        return;
      }
      var grupos = {};
      out.forEach(function (f) {
        var i = f.caminho.lastIndexOf("/"),
          g = i > 0 ? f.caminho.slice(0, i) : "";
        (grupos[g] = grupos[g] || []).push(f.file);
      });
      var nomes = Object.keys(grupos).sort();
      if (nomes.length === 1) return compartilhar(grupos[nomes[0]]);
      var c = $("pastas");
      c.innerHTML = "";
      var h = document.createElement("p");
      h.className = "nota";
      h.textContent = t(
        "The archive has {n} folders. iPad and iPhone save one folder at a time: tap each one and choose (or create) its folder in Files.",
        { n: nomes.length },
      );
      c.appendChild(h);
      nomes.forEach(function (g) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "ink-btn";
        b.textContent = (g || t("Main folder")) + " · " + t("{n} files", { n: grupos[g].length });
        b.setAttribute("data-idioma-nao", "");
        b.addEventListener("click", function () {
          compartilhar(grupos[g]).then(function (ok) {
            if (ok) {
              b.textContent = "✓ " + b.textContent;
            }
          });
        });
        c.appendChild(b);
      });
      c.hidden = false;
      c.scrollIntoView({ block: "nearest", behavior: "smooth" }); // ZIP-SAVE: the folder buttons appear above the list: show them
    } catch (x) {
      trabalhando("");
      if (!x || x.name !== "AbortError") msg((x && x.message) || String(x));
    }
  }

  function compartilhar(files) {
    return navigator.share({ files: files }).then(
      function () {
        return true;
      },
      function (x) {
        if (x && x.name !== "AbortError") msg((x && x.message) || String(x));
        return false;
      },
    );
  }

  return { link, lixoMac, pronto, gravarPasta };
})();
