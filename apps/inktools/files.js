// InkTools, the files the person chose: kinds, sizes, the list on the page.
const ToolFiles = (function () {
  "use strict";
  const { $ } = ToolList;

  // What the files of this app share and change.
  const state = {
    cur: "", // the open route: "" is the start, "merge" a tool
    op: null, // the open tool, when it works in this page
    files: [],
    again: null, // a run offered again: its journal id (the files are its copies)
  };

  // ---------- files ----------
  let urls = [];
  const isArc = (n) => /\.(zip|7z|rar|tar|gz|tgz|xz|txz|bz2|tbz2|zst|lz|lzma|cab|iso|wim|cpio|arj|lzh)$/i.test(n);
  const fmt = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
  const isPdf = (n) => /\.pdf$/i.test(n),
    isImg = (n) => /\.(jpe?g|png|gif|webp|bmp|tiff?|heic|heif|avif)$/i.test(n);
  const base = (n) => n.replace(/\.[^.]*$/, "");
  const ext = (n) => (isPdf(n) ? "pdf" : isImg(n) ? "img" : isArc(n) ? "zip" : "doc");

  function add(list) {
    for (const f of list) {
      let n = f.name.replace(/[\/\\]/g, "_"),
        i = 1;
      while (state.files.some((g) => g.name === n)) n = f.name.replace(/(\.[^.]*)?$/, "-" + ++i + "$1");
      state.files.push(new File([f], n, { type: f.type }));
    }
    show();
  }

  function row(name, size, kind) {
    const li = document.createElement("li");
    const b = document.createElement("span");
    b.className = "xt-badge b-" + kind;
    b.textContent = (name.match(/\.([^.\/]{1,4})$/) || ["", "file"])[1].toUpperCase();
    const n = document.createElement("span");
    n.className = "n";
    n.textContent = name;
    const s = document.createElement("span");
    s.className = "sz";
    s.textContent = fmt(size);
    li.append(b, n, s);
    return li;
  }

  function show() {
    const ul = $("in");
    ul.textContent = "";
    state.files.forEach((f, i) => {
      const li = row(f.name, f.size, ext(f.name));
      if (i > 0) {
        const up = document.createElement("button");
        up.type = "button";
        up.className = "xt-mini";
        up.textContent = "↑";
        up.title = "Move up";
        up.onclick = () => {
          [state.files[i - 1], state.files[i]] = [state.files[i], state.files[i - 1]];
          show();
        };
        li.append(up);
      }
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "xt-mini";
      rm.textContent = "✕";
      rm.title = "Remove";
      rm.onclick = () => {
        state.files.splice(i, 1);
        show();
      };
      li.append(rm);
      ul.appendChild(li);
    });
    $("drop").classList.toggle("has", state.files.length > 0);
    $("go").disabled = !state.files.length && state.op !== "cmd";
  }

  return { urls, isPdf, isImg, base, ext, add, row, show, state };
})();
