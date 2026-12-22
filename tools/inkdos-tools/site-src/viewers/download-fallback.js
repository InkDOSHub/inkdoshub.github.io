// InkDOS-tools / Hub tools: a tool hands its result over as a download (a link to a file the page made, blob: or data:).
// Browsers may block such automatic downloads (no tap right before, pop-up rules), and on iPhone/iPad Safari puts
// them in Downloads without asking where. So the result is offered in a small panel instead, one row per file:
//   "Save..."  the iPhone/iPad share sheet ("Save to Files" lets the person pick the folder), or the "Save as" dialog
//              of Chrome/Edge on a computer (showSaveFilePicker), or a normal download where neither exists;
//   "Open"     the file in this tab; "Close" hides the panel.
// On by default; localStorage 'inkdos-tools:download-panel' = '0' turns it off (plain automatic downloads again).
(function () {
  "use strict";
  if (window.__inkdosSavePanel) return; // loaded twice on one page
  window.__inkdosSavePanel = true;
  var off = false;
  try {
    off = localStorage.getItem("inkdos-tools:download-panel") === "0";
  } catch (_) {}
  if (off) return;

  var pt = /^pt/i.test(navigator.language || "");
  var T = pt
    ? {
        ready: "Arquivo pronto",
        save: "Salvar…",
        open: "Abrir",
        close: "Fechar",
        failed: "Não foi possível salvar; use Abrir.",
        saved: "Salvo",
      }
    : {
        ready: "File ready",
        save: "Save…",
        open: "Open",
        close: "Close",
        failed: "Could not save; use Open.",
        saved: "Saved",
      };

  // the file behind a download link: fetched at once, before the page revokes its blob: URL (a fetch started
  // before the revoke still gets the file); no copy of every file the page makes is kept (memory on iPhone/iPad)
  function blobFor(href) {
    return fetch(href).then(function (r) {
      return r.blob();
    });
  }
  var create = URL.createObjectURL;

  var click = HTMLAnchorElement.prototype.click;
  function plainDownload(url, name) {
    // the browser's own download (no panel)
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    click.call(a);
    a.remove();
  }

  // Save: the iPhone/iPad share sheet, else the computer's "Save as" dialog, else a normal download
  function save(file, url, label) {
    if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file], title: file.name }).catch(function (error) {
        if (error && error.name !== "AbortError") label.textContent = T.failed;
      });
    }
    if (window.showSaveFilePicker) {
      var ext = (/\.[A-Za-z0-9]{1,8}$/.exec(file.name) || [""])[0],
        types;
      if (ext) {
        types = [{ description: ext.slice(1).toUpperCase(), accept: {} }];
        types[0].accept[file.type || "application/octet-stream"] = [ext];
      }
      return window
        .showSaveFilePicker({ suggestedName: file.name, types: types })
        .then(function (h) {
          return h.createWritable().then(function (w) {
            return w.write(file).then(function () {
              return w.close();
            });
          });
        })
        .then(
          function () {
            label.textContent = T.saved + ": " + file.name;
          },
          function (error) {
            if (error && error.name === "AbortError") return;
            plainDownload(url, file.name); // the dialog is not allowed here (a frame, a policy): a normal download
          },
        );
    }
    plainDownload(url, file.name);
    return Promise.resolve();
  }

  var panel = null,
    list = null,
    seen = new Map();
  function makePanel() {
    panel = document.createElement("div");
    panel.setAttribute("role", "dialog");
    panel.style.cssText =
      "position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;padding:12px 14px;border-radius:14px;" +
      'background:#192235;color:#fff;font:15px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);' +
      "max-height:60vh;overflow:auto;display:flex;flex-direction:column;gap:10px";
    list = document.createElement("div");
    list.style.cssText = "display:flex;flex-direction:column;gap:10px";
    panel.appendChild(list);
    var close = button(T.close, false, function () {
      panel.remove();
      panel = null;
      list = null;
    });
    close.style.alignSelf = "flex-end";
    panel.appendChild(close);
    document.body.appendChild(panel);
  }
  function button(text, primary, action) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.style.cssText =
      "height:40px;padding:0 16px;border-radius:10px;border:0;font:600 15px/1 inherit;cursor:pointer;" +
      (primary ? "background:#2f6fed;color:#fff" : "background:#2c3647;color:#fff");
    b.addEventListener("click", action);
    return b;
  }

  function offer(href, name) {
    var now = Date.now();
    if (seen.has(href) && now - seen.get(href) < 1500) return; // one download handled once (click() and its click event)
    seen.set(href, now);
    blobFor(href)
      .then(function (blob) {
        var file = new File([blob], name || "download", { type: blob.type || "application/octet-stream" });
        var url = create.call(URL, file);
        if (!panel) makePanel();
        var row = document.createElement("div");
        row.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:10px";
        var label = document.createElement("div");
        label.style.cssText = "flex:1 1 220px;min-width:0;overflow-wrap:anywhere";
        label.textContent = T.ready + ": " + file.name + " (" + Math.max(1, Math.round(file.size / 1024)) + " KB)";
        row.appendChild(label);
        row.appendChild(
          button(T.save, true, function () {
            save(file, url, label);
          }),
        );
        // OPEN-TAB (owner 17/12, iPad: Open did nothing inside the InkTools frame): a new tab, where Safari shows the PDF itself;
        // this tab only when the browser refuses the new one
        row.appendChild(
          button(T.open, false, function () {
            var w = null;
            try {
              w = window.open(url, "_blank");
            } catch (_) {}
            if (!w) location.href = url;
          }),
        );
        list.insertBefore(row, list.firstChild);
        while (list.children.length > 10) list.removeChild(list.lastChild);
      })
      .catch(function () {});
  }

  function isDownload(a) {
    if (!a || !a.hasAttribute || !a.hasAttribute("download")) return false;
    var href = String(a.href || "");
    return href.indexOf("blob:") === 0 || href.indexOf("data:") === 0;
  }
  HTMLAnchorElement.prototype.click = function () {
    if (isDownload(this)) {
      offer(this.href, this.getAttribute("download"));
      return;
    }
    return click.apply(this, arguments);
  };
  document.addEventListener(
    "click",
    function (event) {
      var a = event.target && event.target.closest && event.target.closest("a[download]");
      if (isDownload(a)) {
        event.preventDefault();
        offer(a.href, a.getAttribute("download"));
      }
    },
    true,
  );
})();
