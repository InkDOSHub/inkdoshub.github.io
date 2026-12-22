/* Home screen file launcher, like the InkDOS home screen.

   With InkDOS Hub installed (manifest.webmanifest, "file_handlers"), opening a file in XeOS
   sends it to this page (launchQueue). It picks the app by extension and opens the app
   with the file.

   How the file reaches each app:
   - InkDOS apps (inkdos/): IndexedDB "inkdos-launch-handoff" and #inkdos-launch=<id>, the same
     path as the original InkDOS home screen (runtime/platform/file-launch.js of each app);
   - Photos, Video and Music: IndexedDB "inkdoshub-entrada" and #ink-arquivos=<id>; the app receives it through
     its open button (assets/gerenciador-app.js);
   - Code: the file is written to the editor folder (IndexedDB "inkdoshub-codigo", in /Received)
     and the editor opens it (apps/codigo/ext/inkfs). */
(function () {
  "use strict";
  var P = window.InkPaginas;
  var RAIZ = P.raiz;
  var INKDOS = {
    documentos: "documents",
    planilhas: "spreadsheets",
    apresentacoes: "presentations",
    pdf: "pdf",
    texto: "txt",
    epub: "epub",
  };
  var ROTAS = [
    { app: "documentos", ext: ["docx", "rtf", "doc", "odt", "pages"] },
    { app: "planilhas", ext: ["xlsx", "xls", "csv", "tsv", "ods", "numbers"] },
    { app: "apresentacoes", ext: ["pptx", "ppt", "odp", "key"] },
    { app: "pdf", ext: ["pdf"] },
    { app: "epub", ext: ["epub"] },
    {
      app: "texto",
      ext: [
        "txt",
        "md",
        "markdown",
        "log",
        "ini",
        "cfg",
        "conf",
        "toml",
        "properties",
        "xml",
        "json",
        "jsonl",
        "ndjson",
        "yaml",
        "yml",
        "srt",
        "vtt",
        "sha256",
        "sha1",
        "md5",
        "sum",
      ],
    },
    {
      app: "foto",
      ext: ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "bmp", "svg", "tif", "tiff", "ico"],
      tipo: "image/",
      varios: true,
    },
    { app: "video", ext: ["mp4", "mov", "m4v", "webm", "mkv"], tipo: "video/", varios: true },
    {
      app: "musica",
      ext: ["mp3", "m4a", "aac", "wav", "ogg", "oga", "flac", "opus", "aiff", "aif"],
      tipo: "audio/",
      varios: true,
    },
    {
      app: "zip",
      ext: [
        "zip",
        "rar",
        "7z",
        "tar",
        "gz",
        "tgz",
        "bz2",
        "tbz2",
        "xz",
        "txz",
        "lz",
        "lzma",
        "zst",
        "cab",
        "iso",
        "arj",
        "lzh",
        "wim",
        "cpio",
        "ipa",
        "apk",
        "jar",
        "deb",
        "dmg",
        "plist",
        "mobileprovision",
        "provisionprofile",
        "entitlements",
        "stringsdict",
        "car",
      ],
    },
    {
      app: "codigo",
      ext: [
        "js",
        "mjs",
        "cjs",
        "ts",
        "tsx",
        "jsx",
        "py",
        "html",
        "htm",
        "xhtml",
        "css",
        "scss",
        "less",
        "c",
        "h",
        "cpp",
        "hpp",
        "cc",
        "cs",
        "java",
        "kt",
        "rs",
        "go",
        "rb",
        "php",
        "sh",
        "bash",
        "zsh",
        "fish",
        "lua",
        "sql",
        "swift",
        "r",
        "pl",
        "vue",
        "svelte",
        "dart",
        "bat",
        "ps1",
        "gradle",
        "dockerfile",
        "make",
        "mk",
        "cmake",
        "ipynb",
        "tex",
        "diff",
        "patch",
        "env",
        "gitignore",
        "cmd",
        "m",
        "mm",
        "xcconfig",
        "pbxproj",
        "storyboard",
        "xib",
      ],
      varios: true,
    },
  ];
  // ARTCRAFT-OUT (owner 2026-12-15): ArtCraft left the Hub; Word, Excel and PowerPoint always open in InkDOS.
  // Its 7-day document copies ("inkdos-tool-handoff") and engine cache are removed once, to free the disk.
  try {
    if (!localStorage.getItem("inkdoshub-sem-artcraft")) {
      if (window.indexedDB) indexedDB.deleteDatabase("inkdos-tool-handoff");
      if (window.caches) caches.delete("inkdoshub-artcraft");
      localStorage.removeItem("inkdoshub-abrir-office");
      localStorage.setItem("inkdoshub-sem-artcraft", "1");
    }
  } catch (_) {}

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

  function idNovo() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }
  /* limpar: days after which forgotten hand-offs are removed (0 = no cleanup) */
  function gravar(banco, loja, valor, chave, limpar) {
    return new Promise(function (ok, erro) {
      var req = indexedDB.open(banco, 1);
      req.onupgradeneeded = function () {
        req.result.createObjectStore(loja);
      };
      req.onerror = function () {
        erro(req.error);
      };
      req.onsuccess = function () {
        var db = req.result,
          tx = db.transaction(loja, "readwrite"),
          st = tx.objectStore(loja);
        if (limpar) {
          // hand-offs forgotten for more than "limpar" days
          var c = st.openCursor();
          c.onsuccess = function () {
            var k = c.result;
            if (!k) return;
            if (Date.now() - ((k.value && (k.value.at || k.value.lastModified)) || 0) > limpar * 864e5) k.delete();
            k.continue();
          };
        }
        st.put(valor, chave);
        tx.oncomplete = function () {
          db.close();
          ok();
        };
        tx.onerror = tx.onabort = function () {
          db.close();
          erro(tx.error);
        };
      };
    });
  }
  function bytes(files) {
    return Promise.all(
      files.map(function (f) {
        return f.arrayBuffer().then(function (d) {
          return { name: f.name, type: f.type || "", lastModified: f.lastModified || Date.now(), data: d };
        });
      }),
    );
  }

  /* NO-COPIES (owner 2026-12-15): handing a file to an app means writing a copy of it to this site's storage.
     Big files are not copied: the app is opened and the file is chosen there, so it is read where it is. */
  var GRANDE = 50e6;
  function grande(files) {
    return (
      files.reduce(function (n, f) {
        return n + (f.size || 0);
      }, 0) > GRANDE
    );
  }
  function urlApp(rota, files) {
    if (INKDOS[rota.app]) return RAIZ + "inkdos/apps/" + INKDOS[rota.app] + "/index.html?suite=1";
    if (rota.app === "codigo") return RAIZ + "apps/codigo/";
    return (
      RAIZ +
      P.apps.filter(function (a) {
        return a.id === rota.app;
      })[0].url
    );
  }
  function avisoGrande(rota, files) {
    nota.textContent = t(
      "{file} is big ({size}). To read it where it is, without a copy, open {app} and choose it there.",
      {
        file: files[0].name,
        size: window.inkTamanho ? inkTamanho(files[0].size) : Math.round(files[0].size / 1e6) + " MB",
        app: nomeApp(rota.app),
      },
    );
    lista.innerHTML = "";
    var b = document.createElement("button");
    b.type = "button";
    b.className = "botao";
    b.textContent = t("Open {app}", { app: nomeApp(rota.app) });
    b.addEventListener("click", function () {
      location.href = urlApp(rota, files);
    });
    lista.appendChild(b);
    sec.hidden = false;
    sec.scrollIntoView({ block: "nearest" });
  }

  /* Prepares the hand-off and returns the address of the app that opens the files. */
  function preparar(rota, files) {
    var id = idNovo();
    if (grande(files)) return Promise.reject({ grande: true });
    if (INKDOS[rota.app]) {
      return bytes(files.slice(0, 1))
        .then(function (l) {
          var v = l[0];
          v.at = Date.now();
          return gravar("inkdos-launch-handoff", "files", v, id, 1);
        })
        .then(function () {
          return RAIZ + "inkdos/apps/" + INKDOS[rota.app] + "/index.html?suite=1#inkdos-launch=" + id;
        });
    }
    if (rota.app === "codigo") {
      var agora = Date.now(),
        caminhos = [];
      return bytes(files)
        .then(function (l) {
          var p = Promise.resolve();
          // FileType do VS Code: 1 = arquivo, 2 = pasta
          p = p.then(function () {
            return gravar("inkdoshub-codigo", "files", { type: 2, ctime: agora, mtime: agora }, "/Received");
          });
          l.forEach(function (v) {
            var nome = v.name.replace(/[\/\\]/g, "_") || "arquivo",
              caminho = "/Received/" + nome;
            caminhos.push(caminho);
            p = p.then(function () {
              return gravar(
                "inkdoshub-codigo",
                "files",
                { type: 1, ctime: agora, mtime: agora, data: new Uint8Array(v.data) },
                caminho,
              );
            });
          });
          return p.then(function () {
            return gravar("inkdoshub-codigo-abrir", "abrir", { caminhos: caminhos, at: agora }, "pedido");
          });
        })
        .then(function () {
          return RAIZ + "apps/codigo/";
        });
    }
    return bytes(files)
      .then(function (l) {
        return gravar("inkdoshub-entrada", "arquivos", { arquivos: l, at: Date.now() }, id, 1);
      })
      .then(function () {
        return (
          RAIZ +
          P.apps.filter(function (a) {
            return a.id === rota.app;
          })[0].url +
          "#ink-arquivos=" +
          id
        );
      });
  }

  /* Groups files by app. InkDOS apps open one file per page. */
  function grupos(files) {
    var g = [],
      semApp = [],
      bloq = [],
      M = window.InkMeusApps;
    files.forEach(function (f) {
      var r = rotaDe(f);
      if (!r) {
        semApp.push(f);
        return;
      }
      // app hidden by the person (meus-apps.js): its type does not open here
      if (M && M.escondido(r.app)) {
        var b = bloq.filter(function (y) {
          return y.rota === r;
        })[0];
        if (b) b.files.push(f);
        else bloq.push({ rota: r, files: [f] });
        return;
      }
      var x = r.varios
        ? g.filter(function (y) {
            return y.rota === r;
          })[0]
        : null;
      if (x) x.files.push(f);
      else g.push({ rota: r, files: [f] });
    });
    return { grupos: g, semApp: semApp, bloq: bloq };
  }
  var t = window.InkIdioma
    ? InkIdioma.t
    : function (s, p) {
        return s.replace(/\{(\w+)\}/g, function (m, k) {
          return p && k in p ? p[k] : m;
        });
      };
  function nomeApp(id) {
    var n = {
      documentos: t("Documents"),
      planilhas: t("Spreadsheets"),
      apresentacoes: t("Presentations"),
      pdf: t("PDF"),
      texto: t("Plain text"),
      epub: t("EPUB reader"),
      foto: t("Photos"),
      video: t("Video"),
      musica: t("Music"),
      codigo: t("Code"),
      zip: "Zip",
    }[id];
    return n || id;
  }

  var sec = document.getElementById("recebidos"),
    lista = document.getElementById("recebidos-lista"),
    nota = document.getElementById("recebidos-nota");

  function mostrar(r) {
    lista.innerHTML = "";
    r.grupos.forEach(function (x) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "botao";
      b.textContent =
        x.files.length === 1
          ? t("{file} in {app}", { file: x.files[0].name, app: nomeApp(x.rota.app) })
          : t("{n} files in {app}", { n: x.files.length, app: nomeApp(x.rota.app) });
      b.addEventListener("click", function () {
        // the new page opens on tap; the address arrives after the file is stored
        var w = null;
        if (!window.InkPaginas || InkPaginas.novaAba)
          try {
            w = window.open("", "_blank");
          } catch (_) {}
        b.disabled = true;
        preparar(x.rota, x.files).then(
          function (url) {
            if (w) {
              w.location.replace(url);
              b.textContent = t("Opened: {name}", { name: b.textContent });
            } else location.href = url;
          },
          function (e) {
            if (w) w.close();
            b.disabled = false;
            if (e && e.grande) avisoGrande(x.rota, x.files);
            else nota.textContent = t("Could not keep the file for the app. Try again.");
          },
        );
      });
      lista.appendChild(b);
    });
    Array.prototype.forEach.call(sec.querySelectorAll(".bloqueado"), function (d) {
      d.remove();
    });
    r.bloq.forEach(function (x) {
      var d = document.createElement("div"),
        p = document.createElement("p");
      d.className = "bloqueado";
      p.className = "nota erro";
      p.textContent = t("{app} is hidden, so {files} cannot open here. Show the app again to open them.", {
        app: nomeApp(x.rota.app),
        files: x.files
          .map(function (f) {
            return f.name;
          })
          .join(", "),
      });
      d.appendChild(p);
      var m = document.createElement("button");
      m.type = "button";
      m.className = "botao";
      m.textContent = t("Show {app} again", { app: nomeApp(x.rota.app) });
      m.addEventListener("click", function () {
        window.InkMeusApps.mostrar(x.rota.app);
        d.remove();
        abrirArquivos(x.files);
      });
      d.appendChild(m);
      sec.insertBefore(d, nota);
    });
    nota.textContent = r.semApp.length
      ? t("No app here opens: {files}.", {
          files: r.semApp
            .map(function (f) {
              return f.name;
            })
            .join(", "),
        })
      : "";
    sec.hidden = false;
    sec.scrollIntoView({ block: "nearest" });
  }

  /* Opens the files: a single app opens in this page (as in InkDOS); more than one shows the list. */
  function abrirArquivos(files) {
    files = [].filter.call(files || [], Boolean);
    if (!files.length) return;
    var r = grupos(files);
    if (r.grupos.length === 1 && !r.semApp.length && !r.bloq.length) {
      document.documentElement.classList.add("abrindo-arquivo");
      return preparar(r.grupos[0].rota, r.grupos[0].files).then(
        function (url) {
          location.replace(url);
        },
        function (e) {
          document.documentElement.classList.remove("abrindo-arquivo");
          if (e && e.grande) avisoGrande(r.grupos[0].rota, r.grupos[0].files);
          else mostrar(r);
        },
      );
    }
    mostrar(r);
  }

  if (window.launchQueue && typeof window.launchQueue.setConsumer === "function") {
    window.launchQueue.setConsumer(function (params) {
      var handles = params && params.files ? [].slice.call(params.files) : [];
      Promise.all(
        handles.map(function (h) {
          return h && typeof h.getFile === "function"
            ? h.getFile().catch(function () {
                return null;
              })
            : h;
        }),
      ).then(abrirArquivos);
    });
  }

  /* "Open file" button: the system picker (on iPhone, the Files app) accepts any type and the
     file goes to the right app, as with launchQueue. */
  var botao = document.getElementById("btn-abrir"),
    entrada = document.getElementById("abrir-arquivo");
  if (botao && entrada) {
    botao.addEventListener("click", function () {
      entrada.value = "";
      entrada.click();
    });
    entrada.addEventListener("change", function () {
      abrirArquivos([].slice.call(entrada.files || []));
    });
    // drag and drop anywhere on the page (computers)
    var corpo = document.body,
      temArquivo = function (e) {
        return e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], "Files") >= 0;
      };
    ["dragenter", "dragover"].forEach(function (t) {
      document.addEventListener(t, function (e) {
        if (!temArquivo(e)) return;
        e.preventDefault();
        corpo.classList.add("soltar");
      });
    });
    document.addEventListener("dragleave", function (e) {
      if (!e.relatedTarget) corpo.classList.remove("soltar");
    });
    document.addEventListener("drop", function (e) {
      if (!temArquivo(e)) return;
      e.preventDefault();
      corpo.classList.remove("soltar");
      var f = [].slice.call(e.dataTransfer.files || []);
      if (f.length) abrirArquivos(f);
    });
  }

  window.InkLancador = { rotaDe: rotaDe, abrirArquivos: abrirArquivos };
})();
