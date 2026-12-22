// Zip, the summary of an iPhone or iPad app (.ipa, .app): name, id, version, signature, profile, icon.
const ZipAppSummary = (function () {
  "use strict";
  const { t, $, state } = ZipPage;
  const { extrair } = ZipExtract;
  const { IOS, verDoArquivo, tabela } = ZipViewer;
  const { abrirPasta } = ZipList;

  /* ---------- .ipa: app summary (name, id, version, signature, profile, icon) ---------- */
  async function resumoIpa(arq) {
    var lista = state.atual.lista,
      mapa = {};
    lista.forEach(function (f) {
      mapa[f.caminho] = f;
    });
    var info = lista.filter(function (f) {
      return /^(Payload\/)?[^/]+\.app\/Info\.plist$/.test(f.caminho);
    })[0];
    if (!info) return;
    var app = info.caminho.slice(0, -"Info.plist".length),
      prov = mapa[app + "embedded.mobileprovision"];
    var x = await extrair(prov ? [info.caminho, prov.caminho] : [info.caminho], true);
    if (!x || !x.length || !state.atual || state.atual.arq !== arq) return;
    var o,
      p = null;
    try {
      for (var k = 0; k < x.length; k++) {
        var u = new Uint8Array(await x[k].file.arrayBuffer());
        if (/Info\.plist$/.test(x[k].caminho)) o = IOS.js(IOS.plist(u));
        else p = IOS.js(IOS.provisionamento(u));
      }
    } catch (e) {
      return;
    }
    if (!o) return;
    var fam = (o.UIDeviceFamily || [])
      .map(function (n) {
        return { 1: "iPhone", 2: "iPad", 3: "Apple TV", 4: "Apple Watch", 6: "Mac", 7: "Vision" }[n] || n;
      })
      .join(", ");
    var assinado = !!mapa[app + "_CodeSignature/CodeResources"],
      exp = p && p.ExpirationDate instanceof Date ? p.ExpirationDate : null;
    var caixa = $("ipa");
    caixa.innerHTML = "";
    var topo = document.createElement("div");
    topo.className = "ipa-topo";
    var ic = document.createElement("div");
    ic.className = "icone";
    topo.appendChild(ic);
    var h = document.createElement("div"),
      nm = document.createElement("strong"),
      id = document.createElement("small");
    nm.textContent = o.CFBundleDisplayName || o.CFBundleName || app.replace(/\/$/, "").split("/").pop();
    id.textContent = o.CFBundleIdentifier || "";
    h.setAttribute("data-idioma-nao", "");
    h.appendChild(nm);
    h.appendChild(id);
    topo.appendChild(h);
    caixa.appendChild(topo);
    caixa.appendChild(
      tabela([
        ["Version", (o.CFBundleShortVersionString || "") + (o.CFBundleVersion ? " (" + o.CFBundleVersion + ")" : "")],
        ["Minimum version", o.MinimumOSVersion ? "iOS " + o.MinimumOSVersion : ""],
        ["Devices", fam],
        ["Program", o.CFBundleExecutable],
        ["Signature", assinado ? t("signed") : t("not signed (needs signing to install)")],
        ["Profile", p ? (p.Name || "") + (p.TeamName ? " · " + p.TeamName : "") : ""],
        ["Expires", exp ? exp.toLocaleString() + (exp < new Date() ? " · " + t("expired") : "") : ""],
      ]),
    );
    var acoes = document.createElement("div");
    acoes.className = "linha";
    function acao(texto, fn) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ink-btn";
      b.textContent = texto;
      b.addEventListener("click", fn);
      acoes.appendChild(b);
    }
    acao(t("Open the .app folder"), function () {
      abrirPasta(app.slice(0, -1));
    });
    acao("Info.plist", function () {
      verDoArquivo(info);
    });
    if (prov)
      acao("embedded.mobileprovision", function () {
        verDoArquivo(prov);
      });
    if (o.CFBundleExecutable && mapa[app + o.CFBundleExecutable])
      acao(t("Program (Mach-O)"), function () {
        verDoArquivo(mapa[app + o.CFBundleExecutable]);
      });
    caixa.appendChild(acoes);
    caixa.hidden = false;
    // the icon: the largest PNG named in Info.plist (icons only in Assets.car are not shown)
    var nomes = [];
    [o.CFBundleIcons, o["CFBundleIcons~ipad"]].forEach(function (c) {
      var pi = c && c.CFBundlePrimaryIcon;
      if (pi && pi.CFBundleIconFiles) nomes = nomes.concat(pi.CFBundleIconFiles);
      if (pi && pi.CFBundleIconName) nomes.push(pi.CFBundleIconName);
    });
    if (o.CFBundleIconFiles) nomes = nomes.concat(o.CFBundleIconFiles);
    if (o.CFBundleIconFile) nomes.push(o.CFBundleIconFile);
    var cands = lista
      .filter(function (f) {
        if (f.caminho.indexOf(app) !== 0 || f.caminho.indexOf("/", app.length) >= 0 || !/\.png$/i.test(f.caminho))
          return false;
        var b = f.caminho.slice(app.length);
        return nomes.some(function (n) {
          return n && b.indexOf(String(n).replace(/\.png$/i, "")) === 0;
        });
      })
      .sort(function (a, b) {
        return b.tam - a.tam;
      });
    if (!cands.length) return;
    var xi = await extrair([cands[0].caminho], true);
    if (!xi || !xi.length || !state.atual || state.atual.arq !== arq) return;
    try {
      var bi = new Uint8Array(await xi[0].file.arrayBuffer()),
        blob = IOS.ehCgbi(bi) ? await IOS.cgbiParaPng(bi) : xi[0].file;
      var img = document.createElement("img"),
        url = URL.createObjectURL(blob);
      img.src = url;
      img.alt = "";
      ic.appendChild(img);
    } catch (e) {}
  }

  return { resumoIpa };
})();
