// Zip, the viewer of one file: plist, provisioning profile, image (also Apple PNG), Mach-O program, PDF, media, text, hex.
const ZipViewer = (function () {
  "use strict";
  const { t, $, state, tam, mostrar, msg } = ZipPage;
  const { link } = ZipResults;
  const { extrair } = ZipExtract;

  /* ---------- viewer: plist, provisioning profile, images (also Apple PNG), Mach-O, text, hex ---------- */
  var IOS = window.InkIOS,
    IMAGEM = /\.(png|jpe?g|gif|webp|heic|heif|avif|bmp|ico|svg)$/i,
    MAX_LER = 64 << 20;
  var verVolta = "inicio";

  function fecharVer() {
    if (state.verUrl) {
      URL.revokeObjectURL(state.verUrl);
      state.verUrl = null;
    }
    $("ver-corpo").innerHTML = "";
    $("ver-acoes").innerHTML = "";
    mostrar(verVolta === "arquivo" && state.atual ? "arquivo" : "inicio");
  }

  async function verDoArquivo(f) {
    var x = await extrair([f.caminho], true);
    if (!x || !x.length) {
      msg(t("Could not extract {file}.", { file: f.caminho }));
      return;
    }
    ver(x[0].file, f.caminho, "arquivo");
  }

  function botao(texto, fn) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "ink-btn";
    b.textContent = texto;
    b.addEventListener("click", fn);
    $("ver-acoes").appendChild(b);
    return b;
  }

  function salvarComo(blob, nome, texto) {
    var a = link(blob, nome);
    a.className = "ink-btn";
    a.textContent = texto;
    $("ver-acoes").appendChild(a);
  }

  function pre(texto) {
    var p = document.createElement("pre");
    p.className = "cod";
    p.setAttribute("data-idioma-nao", "");
    p.textContent = texto;
    return p;
  }

  function nota(texto) {
    var p = document.createElement("p");
    p.className = "nota";
    p.textContent = texto;
    return p;
  }

  function tabela(linhas) {
    var tb = document.createElement("table");
    tb.className = "info";
    tb.setAttribute("data-idioma-nao", "");
    linhas.forEach(function (l) {
      if (l[1] === undefined || l[1] === null || l[1] === "") return;
      var tr = document.createElement("tr"),
        th = document.createElement("th"),
        td = document.createElement("td");
      th.textContent = t(l[0]);
      td.textContent = l[1];
      tr.appendChild(th);
      tr.appendChild(td);
      tb.appendChild(tr);
    });
    return tb;
  }

  /* plist as a tree: dict and array open and close, each value shows its type */
  function arvore(no) {
    var conta = 0,
      raiz = document.createElement("div");
    raiz.className = "arvore";
    raiz.setAttribute("data-idioma-nao", "");
    (function vai(n, chave, pai, prof) {
      if (++conta > 20000) {
        if (conta === 20001) pai.appendChild(nota(t("Too many items: use XML to see the rest.")));
        return;
      }
      var rotulo = document.createElement("span"),
        k = document.createElement("b"),
        tp = document.createElement("i"),
        v = document.createElement("span");
      k.textContent = chave;
      tp.textContent = n.t;
      v.textContent = IOS.resumo(n);
      v.className = "v";
      rotulo.appendChild(k);
      rotulo.appendChild(tp);
      rotulo.appendChild(v);
      if (n.t === "dict" || n.t === "array") {
        var d = document.createElement("details"),
          s = document.createElement("summary");
        d.open = prof < 2;
        s.appendChild(rotulo);
        d.appendChild(s);
        if (n.t === "dict")
          n.v.forEach(function (kv) {
            vai(kv[1], kv[0], d, prof + 1);
          });
        else
          n.v.forEach(function (x, i) {
            vai(x, "[" + i + "]", d, prof + 1);
          });
        pai.appendChild(d);
      } else {
        var f = document.createElement("div");
        f.className = "folha";
        f.appendChild(rotulo);
        pai.appendChild(f);
      }
    })(no, "Root", raiz, 0);
    return raiz;
  }

  function mostrarPlist(no, nome, binario, antes) {
    var corpo = $("ver-corpo"),
      modo = "arvore",
      xmlTexto = null;
    function xmlDe() {
      return xmlTexto || (xmlTexto = IOS.xml(no));
    }
    function desenha() {
      corpo.innerHTML = "";
      if (antes) corpo.appendChild(antes);
      corpo.appendChild(modo === "arvore" ? arvore(no) : pre(xmlDe()));
      alterna.textContent = modo === "arvore" ? "XML" : t("Tree");
    }
    var alterna = botao("XML", function () {
      modo = modo === "arvore" ? "xml" : "arvore";
      desenha();
    });
    botao(t("Copy"), function () {
      navigator.clipboard && navigator.clipboard.writeText(xmlDe()).catch(function () {});
    });
    if (binario)
      salvarComo(
        new Blob([xmlDe()], { type: "application/xml" }),
        nome.replace(/(\.[^.\/]+)?$/, ".xml$1"),
        t("Save as XML"),
      );
    desenha();
  }

  // ---- One function for each kind of file; they write in the page's "ver-corpo" ----

  function hashButton(file) {
    var hash = botao("SHA-256", async function () {
      if (file.size > 1 << 30) {
        hash.textContent = t("Too large for SHA-256 here (over 1 GB)");
        return;
      }
      hash.disabled = true;
      hash.textContent = "SHA-256…";
      try {
        var d = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())),
          h = "";
        for (var i = 0; i < d.length; i++) h += (d[i] < 16 ? "0" : "") + d[i].toString(16);
        hash.remove();
        var p = pre("SHA-256  " + h);
        $("ver-corpo").insertBefore(p, $("ver-corpo").firstChild);
      } catch (x) {
        hash.disabled = false;
        hash.textContent = "SHA-256: " + ((x && x.message) || x);
      }
    });
  }

  // What the browser shows by itself, read in place (ZIP-VIEW-PDF, owner 17/12, iPad: a PDF showed as hex).
  function mediaKind(nome, cab) {
    return /\.pdf$/i.test(nome) || (cab[0] === 0x25 && cab[1] === 0x50 && cab[2] === 0x44 && cab[3] === 0x46)
      ? "application/pdf"
      : /\.(mp4|m4v|mov|webm)$/i.test(nome)
        ? "video"
        : /\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(nome)
          ? "audio"
          : "";
  }

  function showMedia(file, nome, midia) {
    var corpo = $("ver-corpo");
    var mb = midia === "application/pdf" ? new Blob([file], { type: midia }) : file;
    state.verUrl = URL.createObjectURL(mb);
    var el = document.createElement(midia === "application/pdf" ? "iframe" : midia);
    el.src = state.verUrl;
    el.title = nome;
    el.style.cssText =
      "width:100%;border:0;border-radius:12px;background:#fff;" +
      (midia === "application/pdf" ? "height:75vh" : "max-height:70vh");
    if (midia !== "application/pdf") {
      el.controls = true;
      el.playsInline = true;
      el.style.background = "#000";
    }
    corpo.appendChild(el);
    var ab = document.createElement("a");
    ab.className = "ink-btn";
    ab.href = state.verUrl;
    ab.target = "_blank";
    ab.rel = "noopener";
    ab.textContent = t("Open");
    $("ver-acoes").insertBefore(ab, $("ver-acoes").firstChild);
  }

  function showPrograms(arqs) {
    var corpo = $("ver-corpo");
    arqs.forEach(function (a) {
      corpo.appendChild(
        tabela([
          ["Architecture", a.arq + " (" + a.bits + "-bit)"],
          ["Kind", a.tipo],
          ["Platform", a.plataforma],
          ["Minimum version", a.minOS],
          ["SDK", a.sdk],
          [
            "Encrypted (App Store)",
            a.cripto === null ? "" : a.cripto ? t("yes: it only runs on the device that bought it") : t("no"),
          ],
          ["Code signature", a.assinado ? t("present") : t("missing")],
        ]),
      );
      if (a.libs.length) {
        var d = document.createElement("details"),
          s = document.createElement("summary");
        s.textContent = t("Libraries ({n})", { n: a.libs.length });
        d.appendChild(s);
        d.appendChild(pre(a.libs.join("\n")));
        corpo.appendChild(d);
      }
    });
    corpo.appendChild(nota(t("An iPhone or iPad program. It cannot run in the browser.")));
  }

  function showProfile(u8, nome) {
    var pv = IOS.provisionamento(u8),
      o = IOS.js(pv),
      ent = o.Entitlements || {};
    var exp = o.ExpirationDate instanceof Date ? o.ExpirationDate : null;
    var resumo = tabela([
      ["Name", o.Name],
      ["App ID", o.AppIDName + (ent["application-identifier"] ? " · " + ent["application-identifier"] : "")],
      ["Team", (o.TeamName || "") + (o.TeamIdentifier ? " (" + o.TeamIdentifier.join(", ") + ")" : "")],
      ["Expires", exp ? exp.toLocaleString() + (exp < new Date() ? " · " + t("expired") : "") : ""],
      [
        "Devices",
        o.ProvisionsAllDevices
          ? t("all (Enterprise)")
          : o.ProvisionedDevices
            ? String(o.ProvisionedDevices.length)
            : t("none (App Store)"),
      ],
      [
        "Debugging (get-task-allow)",
        ent["get-task-allow"] === undefined ? "" : ent["get-task-allow"] ? t("yes (development)") : t("no"),
      ],
      ["Certificates", o.DeveloperCertificates ? String(o.DeveloperCertificates.length) : ""],
    ]);
    mostrarPlist(pv, nome, true, resumo);
  }

  function isXmlPlist(u8, nome) {
    return (
      !IOS.ehBinario(u8) &&
      /\.(plist|strings|stringsdict|entitlements|xcent)$/i.test(nome) &&
      IOS.pareceTexto(u8) &&
      /<plist[\s>]/.test(IOS.texto(u8.subarray(0, 2048)))
    );
  }

  async function showImage(file, u8, nome) {
    var corpo = $("ver-corpo");
    var blob = file,
      apple = /\.png$/i.test(nome) && IOS.ehCgbi(u8);
    if (apple) blob = await IOS.cgbiParaPng(u8);
    else if (/\.svg$/i.test(nome)) blob = new Blob([u8], { type: "image/svg+xml" });
    var img = document.createElement("img");
    img.className = "img";
    img.alt = nome;
    state.verUrl = URL.createObjectURL(blob);
    img.src = state.verUrl;
    img.addEventListener("load", function () {
      $("ver-info").textContent += " · " + img.naturalWidth + "×" + img.naturalHeight;
    });
    img.addEventListener("error", function () {
      corpo.appendChild(nota(t("This browser cannot show this image.")));
    });
    corpo.appendChild(img);
    if (apple) {
      corpo.appendChild(nota(t("Apple PNG (CgBI), converted to a normal PNG.")));
      salvarComo(blob, nome, t("Save as normal PNG"));
    }
  }

  function showText(u8) {
    var corpo = $("ver-corpo");
    var tx = IOS.texto(u8);
    botao(t("Copy"), function () {
      navigator.clipboard && navigator.clipboard.writeText(tx).catch(function () {});
    });
    corpo.appendChild(pre(tx.length > 2e6 ? tx.slice(0, 2e6) + "\n…" : tx));
  }

  function showAppleCatalog(u8) {
    var corpo = $("ver-corpo");
    // Assets.car: Apple's compiled image catalog. Most images in it are in Apple's own
    // compression; the ones kept as plain PNG or JPEG are shown here.
    var imgs = IOS.imagensSoltas(u8);
    corpo.appendChild(
      nota(
        t(
          "Assets.car (Apple's compiled image catalog): {n} plain images found. The others use Apple's own compression.",
          { n: imgs.length },
        ),
      ),
    );
    var gr = document.createElement("div");
    gr.className = "galeria";
    imgs.slice(0, 300).forEach(function (b) {
      var im = document.createElement("img"),
        u = URL.createObjectURL(b);
      state.links.push(u);
      im.src = u;
      im.alt = "";
      gr.appendChild(im);
    });
    corpo.appendChild(gr);
  }

  async function showContents(file, nome) {
    var corpo = $("ver-corpo");
    var cab = new Uint8Array(await file.slice(0, 8).arrayBuffer()),
      m = cab.length >= 4 ? new DataView(cab.buffer).getUint32(0) : 0,
      midia = mediaKind(nome, cab);
    if (midia) return showMedia(file, nome, midia);
    // programs and libraries (Mach-O)
    if (m === 0xcafebabe || m === 0xcafebabf || m === 0xcffaedfe || m === 0xcefaedfe) {
      var arqs = await IOS.macho(file);
      if (arqs) return showPrograms(arqs);
    }
    if (file.size > MAX_LER) {
      corpo.appendChild(nota(t("Large file: showing the first 4 KB.")));
      corpo.appendChild(pre(IOS.hex(new Uint8Array(await file.slice(0, 4096).arrayBuffer()))));
      return;
    }
    var u8 = new Uint8Array(await file.arrayBuffer());
    if (/\.(mobileprovision|provisionprofile)$/i.test(nome)) return showProfile(u8, nome);
    if (IOS.ehBinario(u8) || isXmlPlist(u8, nome)) return mostrarPlist(IOS.plist(u8), nome, IOS.ehBinario(u8));
    if (IMAGEM.test(nome)) return await showImage(file, u8, nome);
    if (IOS.pareceTexto(u8)) return showText(u8);
    if (/\.car$/i.test(nome)) showAppleCatalog(u8);
    corpo.appendChild(pre(IOS.hex(u8)));
    if (u8.length > 4096) corpo.appendChild(nota(t("Showing the first 4 KB.")));
  }

  async function ver(file, caminho, volta) {
    verVolta = volta;
    msg("");
    if (state.verUrl) {
      URL.revokeObjectURL(state.verUrl);
      state.verUrl = null;
    }
    var nome = caminho.split("/").pop(),
      corpo = $("ver-corpo");
    corpo.innerHTML = "";
    $("ver-acoes").innerHTML = "";
    $("ver-nome").textContent = nome;
    $("ver-info").textContent =
      (caminho !== nome ? caminho.slice(0, caminho.lastIndexOf("/")) + " · " : "") + tam(file.size);
    mostrar("ver");
    salvarComo(file, nome, t("Save"));
    hashButton(file);
    try {
      await showContents(file, nome);
    } catch (x) {
      corpo.appendChild(nota(t("Could not read this file: {error}", { error: (x && x.message) || String(x) })));
      corpo.appendChild(pre(IOS.hex(new Uint8Array(await file.slice(0, 4096).arrayBuffer()))));
    }
  }

  return { IOS, fecharVer, verDoArquivo, tabela, ver };
})();
