// Home screen, which app opens a file: by the end of its name, or by its type.
const FileRoutes = (function () {
  "use strict";

  var INKDOS = {
    documentos: "documents",
    planilhas: "spreadsheets",
    apresentacoes: "presentations",
    pdf: "pdf",
    texto: "txt",
    epub: "epub",
  };
  function words(list) {
    return list.split(" ");
  }
  // ext: ends of the name; tipo: start of the type; varios: the app opens several files at once
  var ROTAS = [
    { app: "documentos", ext: words("docx rtf doc odt pages") },
    { app: "planilhas", ext: words("xlsx xls csv tsv ods numbers") },
    { app: "apresentacoes", ext: words("pptx ppt odp key") },
    { app: "pdf", ext: words("pdf") },
    { app: "epub", ext: words("epub") },
    {
      app: "texto",
      ext: words(
        "txt md markdown log ini cfg conf toml properties xml json jsonl ndjson yaml yml srt " +
          "vtt sha256 sha1 md5 sum",
      ),
    },
    {
      app: "foto",
      ext: words("jpg jpeg png gif webp heic heif avif bmp svg tif tiff ico"),
      tipo: "image/",
      varios: true,
    },
    { app: "video", ext: words("mp4 mov m4v webm mkv"), tipo: "video/", varios: true },
    {
      app: "musica",
      ext: words("mp3 m4a aac wav ogg oga flac opus aiff aif"),
      tipo: "audio/",
      varios: true,
    },
    {
      app: "zip",
      ext: words(
        "zip rar 7z tar gz tgz bz2 tbz2 xz txz lz lzma zst cab iso arj " +
          "lzh wim cpio ipa apk jar deb dmg plist mobileprovision provisionprofile entitlements stringsdict car",
      ),
    },
    {
      app: "codigo",
      ext: words(
        "js mjs cjs ts tsx jsx py html htm xhtml css scss less c h cpp " +
          "hpp cc cs java kt rs go rb php sh bash zsh fish lua sql swift " +
          "r pl vue svelte dart bat ps1 gradle dockerfile make mk cmake ipynb tex diff patch " +
          "env gitignore cmd m mm xcconfig pbxproj storyboard xib",
      ),
      varios: true,
    },
  ];

  function rotaDe(file) {
    var nome = String((file && file.name) || "").toLowerCase(),
      ponto = nome.lastIndexOf(".");
    var ext = ponto >= 0 ? nome.slice(ponto + 1) : nome; // "Dockerfile", "Makefile"
    if (nome === "makefile") ext = "make";
    var tipo = String((file && file.type) || "").toLowerCase();
    return (
      ROTAS.filter(function (r) {
        return r.ext.indexOf(ext) >= 0;
      })[0] ||
      ROTAS.filter(function (r) {
        return r.tipo && tipo.indexOf(r.tipo) === 0;
      })[0] ||
      (tipo === "text/plain"
        ? ROTAS.filter(function (r) {
            return r.app === "texto";
          })[0]
        : null)
    );
  }

  return { INKDOS, rotaDe };
})();
