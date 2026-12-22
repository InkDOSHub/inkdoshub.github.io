// Printing (Print button or browser shortcut) prints the active sheet's used range, not the editor UI.
(function (root) {
  "use strict";
  const NS = (root.InkDOS2Spreadsheets = root.InkDOS2Spreadsheets || {});
  function install({ session, sheet }) {
    let printHost = null;
    function clearPrint() {
      if (!printHost) return;
      printHost.remove();
      printHost = null;
      document.documentElement.classList.remove("ss-printing");
    }
    function preparePrint() {
      clearPrint();
      const s = session.book?.loaded ? sheet() : null,
        built = s && NS.GridPrint?.printTable(s);
      if (!built) return false;
      const host = document.createElement("div"),
        page = document.createElement("style"),
        landscape = built.width > 680,
        usable = landscape ? 980 : 700;
      host.id = "ssPrintSheet";
      host.setAttribute("aria-hidden", "true");
      page.textContent = `@page{size:${landscape ? "landscape" : "portrait"};margin:10mm}`;
      if (built.width > usable) built.table.style.zoom = String(Math.max(0.35, usable / built.width));
      host.append(page, built.table);
      document.body.appendChild(host);
      document.documentElement.classList.add("ss-printing");
      printHost = host;
      return true;
    }
    root.addEventListener("beforeprint", preparePrint);
    root.addEventListener("afterprint", clearPrint);
  }
  NS.SheetPrinting = Object.freeze({ install });
})(globalThis);
