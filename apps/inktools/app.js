/* InkTools app (items TOOLS-APP1, TOOLS-APP4, PDF-TERMINAL): every PDF, image, archive and security tool of the Hub in one app.
   Tools marked "run" work here with InkShell's InkTools (../../InkShell/inktools/inktools.js: qpdf and ImageMagick
   in WebAssembly, one Worker per run, files read in pieces). Tools marked "frame" are Hub pages shown inside the app
   (?embed=1 hides their bar): the Zip app (the Hub's only 7-Zip, with RAR), the PDF check, the folder scans and OCR
   (OCR runs Tesseract here too: BentoPDF was removed on 2026-12-15). Routes live in the hash: "" = home, "#merge" = a tool;
   old "#pdf/<bentopdf id>" links open the matching tool here.
   Files: tools-data.js (what the tools are), tools-list.js, files.js, commands.js (options to commands), results.js, ocr.js, journal.js,
   run.js, navigation.js; this one starts the page and listens to it. */
(function () {
  "use strict";
  const { $, BY, SAME } = ToolList;
  const { state, add, show } = ToolFiles;
  const { pending } = ToolJournal;
  const { run } = ToolRun;
  const { buildCenter, side, mq, route } = ToolNavigation;

  // ---------- events ----------
  buildCenter();
  side();
  $("q").addEventListener("input", side);

  $("q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const a = $("side-list").querySelector(".xt-item");
      if (a) location.hash = a.getAttribute("href");
    }
  });

  mq.addEventListener ? mq.addEventListener("change", route) : mq.addListener(route);
  for (const s of document.querySelectorAll(".xt-seg"))
    s.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      for (const x of s.children) x.classList.toggle("on", x === b);
    });

  $("pick").onclick = (e) => {
    e.stopPropagation();
    $("fi").click();
  };

  $("drop").addEventListener("click", (e) => {
    if (!state.files.length && !e.target.closest("button")) $("fi").click();
  });

  $("fi").onchange = () => {
    add($("fi").files);
    $("fi").value = "";
  };

  const dz = $("drop");

  dz.addEventListener("dragover", (e) => {
    e.preventDefault();
    dz.classList.add("on");
  });

  dz.addEventListener("dragleave", () => dz.classList.remove("on"));

  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("on");
    add(e.dataTransfer.files);
  });

  $("clear").onclick = () => {
    state.files = [];
    show();
    $("res").hidden = true;
  };

  $("go").onclick = run;
  window.addEventListener("hashchange", route);
  // ?op=merge|check|... (Hub tiles and launcher) opens a tool; files handed over by the Hub arrive as "inkos:file"
  const q = new URLSearchParams(location.search).get("op");
  if (q && (BY[q] || SAME[q]) && !location.hash)
    history.replaceState(null, "", location.pathname + "#" + (BY[q] ? q : SAME[q]));
  route();
  pending();

  window.addEventListener("inkos:file", (e) => {
    const f = e.detail && (e.detail.file || e.detail);
    if (f instanceof Blob) add([f]);
  });

  if (!window.InkTools) {
    $("st").textContent = "InkTools did not load (InkShell/inktools). Check the connection and reload.";
    $("res").hidden = false;
    $("st").classList.add("bad");
  }
})();
