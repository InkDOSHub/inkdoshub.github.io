// Zip, shared parts: texts, sizes, messages, the progress bar, and the state the other files use.
const ZipPage = (function () {
  "use strict";

  // What the files of this app share and change.
  const state = {
    atual: null,
    itens: [],
    links: [],
    seq: 0,
    verUrl: null,
    limpando: Promise.resolve(),
    noDisco: [], // entries of zip/ now shown
    jobPronto: null, // a finished extraction kept on the disk until its results are closed (a closed tab loses nothing)
    aoProgresso: null, // JOBS-JOURNAL: the running extraction writes its progress to the journal
    jobZip: null, // the journal entry of the running extraction
    retomarDepois: null, // an encrypted archive: Continue after the password is typed
    escolhaRetomar: null,
    escolhaCriar: null,
  };

  var t = window.InkIdioma
    ? InkIdioma.t
    : function (s, p) {
        return s.replace(/\{(\w+)\}/g, function (m, k) {
          return p && k in p ? p[k] : m;
        });
      };
  var $ = function (id) {
    return document.getElementById(id);
  };
  var ARQUIVO =
    /\.(zip|rar|7z|tar|gz|tgz|bz2|tbz2?|xz|txz|lz|lzma|zst|z|cab|iso|dmg|arj|lzh|lha|wim|cpio|rpm|deb|jar|apk|xpi|epub|ipa|udf|vhdx?|r\d\d|\d\d\d)$/i;
  // Apple files that open in the viewer instead of as an archive
  var SO_VER = /\.(plist|mobileprovision|provisionprofile|entitlements|xcent|strings|stringsdict|car)$/i;

  function tam(n) {
    return n < 1024
      ? n + " B"
      : n < 1048576
        ? (n / 1024).toFixed(0) + " KB"
        : n < 1073741824
          ? (n / 1048576).toFixed(1) + " MB"
          : (n / 1073741824).toFixed(2) + " GB";
  }

  function mostrar(sec) {
    ["inicio", "arquivo", "criar", "ver"].forEach(function (s) {
      $(s).hidden = s !== sec;
    });
  }

  function msg(s) {
    $("msg").className = "nota erro";
    $("msg").textContent = s || "";
  }

  function trabalhando(s, p) {
    $("trab").hidden = !s;
    $("trab-texto").textContent = s || "";
    $("trab-barra").style.width = Math.round((p || 0) * 100) + "%";
  }

  return { t, $, ARQUIVO, SO_VER, tam, mostrar, msg, trabalhando, state };
})();
