// Test everything: opens an app in a frame of the page and drives it (gives it files, clicks, waits). What the app saves
// is recorded in w.__salvos instead of going to Downloads.
const AppFrame = (function () {
  "use strict";
  const { $, sleep, state } = ResultList;

  const palco = $("palco"),
    palco2 = $("palco2");

  // ---------- frame driving ----------
  const limpeza = []; // what to undo at the end: [name, function]

  function vigiar(w, tag) {
    try {
      w.addEventListener(
        "error",
        (e) =>
          state.erros.push(
            tag +
              ": " +
              (e.message ||
                (e.error && e.error.message) ||
                (e.target && e.target.src ? "could not load " + e.target.src : "error")) +
              (e.filename ? " @" + e.filename.split("/").pop() + ":" + e.lineno : ""),
          ),
        true,
      );
      w.addEventListener("unhandledrejection", (e) =>
        state.erros.push(tag + ": " + String((e.reason && e.reason.message) || e.reason).slice(0, 120)),
      );
      // saving is recorded, not delivered: no Downloads, no share sheet
      w.__salvos = [];
      // only the save paths this browser really has are replaced, so each app keeps the path it takes on this device;
      // a folder picker (computers) would wait for a person: the apps then take the same list-of-files path as on iPhone
      try {
        if (w.showDirectoryPicker) w.showDirectoryPicker = undefined;
      } catch (_) {}
      if (w.showSaveFilePicker)
        w.showSaveFilePicker = async (o) => ({
          name: (o && o.suggestedName) || "file",
          createWritable: async () => {
            const parts = [];
            return {
              write: async (d) => {
                parts.push(d && d.data !== undefined ? d.data : d);
              },
              close: async () => {
                const b = new Blob(parts);
                w.__salvos.push({ via: "save window", name: (o && o.suggestedName) || "file", size: b.size, blob: b });
              },
            };
          },
        });
      // a browser with neither (WebKit on Linux, older Safari) saves through a download link: caught here before the
      // page's download panel, so nothing lands in Downloads either
      w.addEventListener(
        "click",
        (e) => {
          const a = e.target && e.target.closest && e.target.closest("a[download]");
          if (!a || !/^(blob|data):/.test(a.href)) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          fetch(a.href)
            .then((r) => r.blob())
            .then((b) => w.__salvos.push({ via: "download", name: a.download || "file", size: b.size, blob: b }));
        },
        true,
      );
      if (w.navigator.share)
        try {
          Object.defineProperty(w.navigator, "share", {
            configurable: true,
            value: async (d) => {
              for (const f of (d && d.files) || [])
                w.__salvos.push({ via: "share", name: f.name, size: f.size, blob: f });
            },
          });
        } catch (_) {}
    } catch (_) {}
  }

  function abrir(url, fr = palco) {
    return new Promise((ok, bad) => {
      const to = setTimeout(() => bad(new Error("page did not load in 40 s")), 40000);
      fr.onload = () => {
        clearTimeout(to);
        const w = fr.contentWindow;
        vigiar(w, url.split("?")[0]);
        ok(w);
      };
      fr.src = url + (url.includes("#") ? "" : "");
    });
  }

  async function ate(fn, ms = 60000, passo = 150) {
    const fim = Date.now() + ms;
    for (;;) {
      let v;
      try {
        v = fn();
      } catch (_) {
        v = null;
      }
      if (v) return v;
      if (Date.now() > fim) throw new Error("waited " + Math.round(ms / 1000) + " s");
      await sleep(passo);
    }
  }

  function arquivos(input, files) {
    const w = input.ownerDocument.defaultView,
      dt = new w.DataTransfer();
    input.setAttribute("data-inkdos-no-resume", ""); // the document apps keep no copy of a test file in their Recent list
    for (const f of files) dt.items.add(new w.File([f], f.name, { type: f.type }));
    input.files = dt.files;
    input.dispatchEvent(new w.Event("change", { bubbles: true }));
    input.dispatchEvent(new w.Event("input", { bubbles: true }));
  }

  const clicar = (el) => {
    if (!el) throw new Error("button not found");
    el.click();
  };
  const visivel = (el) => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  const txt = async (b) => {
    const u = new Uint8Array(await b.arrayBuffer());
    let s = "";
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
    return s;
  };
  const sig = (s) =>
    s.startsWith("%PDF")
      ? "pdf"
      : s.startsWith("\x89PNG")
        ? "png"
        : s.charCodeAt(0) === 0xff && s.charCodeAt(1) === 0xd8
          ? "jpg"
          : s.startsWith("PK")
            ? "zip"
            : s.startsWith("7z")
              ? "7z"
              : "other";

  async function sha(b) {
    const h = await crypto.subtle.digest("SHA-256", await b.arrayBuffer());
    return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }

  return { palco, palco2, limpeza, abrir, ate, arquivos, clicar, visivel, txt, sig, sha };
})();
