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
     and the editor opens it (apps/codigo/ext/inkfs).

   Files: file-routes.js (which app opens a file), file-handoff.js (gives it the file), this one (what the person sees). */
(function () {
  "use strict";
  const { rotaDe } = FileRoutes;
  const { urlApp, preparar } = FileHandoff;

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
