// Crash/close recovery keeps only the marks. PDF.js saves by appending an update to the original bytes,
// so the draft is that appended part (usually a few kB), not the whole PDF. Recovering asks for the original PDF again.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2PdfP4 = global.InkDOS2PdfP4 || {});
  const MAGIC = "INKPDFTAIL ";
  function createBar() {
    const el = document.createElement("div");
    el.className = "inkdos-safety-bar";
    el.setAttribute("role", "status");
    el.style.cssText =
      "position:fixed;left:50%;bottom:44px;transform:translateX(-50%);z-index:2147483000;" +
      "max-width:min(680px,calc(100vw - 24px));display:flex;gap:10px;align-items:center;flex-wrap:wrap;" +
      "padding:10px 12px;border-radius:10px;font:13px/1.4 system-ui,sans-serif;background:#fff;color:#1f2329;" +
      "border:1px solid #d0d4da;box-shadow:0 6px 24px rgba(0,0,0,.18)";
    if (document.documentElement.dataset.theme === "dark") {
      el.style.background = "#23262c";
      el.style.color = "#e8eaed";
      el.style.borderColor = "#3a3e46";
    }
    return el;
  }
  function button(t, main) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = t;
    b.style.cssText =
      "font:inherit;padding:5px 12px;border-radius:7px;cursor:pointer;border:1px solid currentColor;background:transparent;color:inherit" +
      (main ? ";background:#c4362c;border-color:#c4362c;color:#fff" : "");
    return b;
  }
  function install({ session, chrome, editor, fileOpen }) {
    const W = global.InkDOSWorkSafety;
    // A recovered PDF {merged size, original size}, so its draft still counts from the original.
    let back = null;
    const src = () =>
      typeof session.ensureSourceBytes === "function"
        ? session.ensureSourceBytes()
        : Promise.resolve(session.sourceBytes);
    function ask(name, size, tail) {
      return new Promise((done) => {
        const el = createBar();
        const msg = document.createElement("span");
        msg.style.flex = "1 1 260px";
        msg.textContent =
          "To bring back the marks on “" + name + "”, choose the original PDF again (it is not copied here).";
        const pick = button("Choose PDF", true),
          later = button("Not now");
        pick.addEventListener("click", () => {
          const i = document.createElement("input");
          i.type = "file";
          i.accept = "application/pdf,.pdf";
          i.onchange = async () => {
            const f = i.files[0];
            if (!f) return;
            if (f.size !== size) {
              msg.textContent = "That is not the same PDF (" + name + "). Choose the original file, unchanged.";
              return;
            }
            el.remove();
            back = { merged: size + tail.length, orig: size };
            try {
              await fileOpen.openFile(new File([f, tail], f.name, { type: "application/pdf" }), { authorized: true });
              session.markDirty?.();
              chrome.dirty?.();
            } catch (e) {
              console.error(e);
            }
            done(true);
          };
          i.click();
        });
        later.addEventListener("click", () => {
          el.remove();
          done(false);
        });
        el.append(msg, pick, later);
        (document.body || document.documentElement).append(el);
      });
    }
    W.attachRecovery({
      app: "pdf",
      isDirty: () => !!(session.active && session.dirty && fileOpen.pdfDocument),
      revision: () => {
        try {
          return fileOpen.pdfDocument?.annotationStorage?.serializable?.hash ?? null;
        } catch (_) {
          return null;
        }
      },
      snapshot: async () => {
        const doc = fileOpen.pdfDocument;
        if (!doc) return null;
        editor.commit();
        const base = await src();
        if (!base) return null;
        const full = new Uint8Array(await doc.saveDocument());
        if (!NS.PdfjsSaveAdapter.prefixEqual(base, full)) return null;
        const cut = back && back.merged === base.length ? back.orig : base.length,
          head = new TextEncoder().encode(MAGIC + cut + "\n"),
          tail = full.subarray(cut),
          out = new Uint8Array(head.length + tail.length);
        out.set(head);
        out.set(tail, head.length);
        return { data: out, name: session.fileName || "document.pdf" };
      },
      restore: async (file) => {
        const b = new Uint8Array(await file.arrayBuffer()),
          nl = b.indexOf(10),
          m = nl > 0 && /^INKPDFTAIL (\d+)$/.exec(new TextDecoder().decode(b.subarray(0, nl)));
        if (!m) {
          await fileOpen.openFile(file, { authorized: true });
          session.markDirty?.();
          chrome.dirty?.();
          return;
        }
        // "Not now" keeps the draft for the next visit: only a recovered PDF lets it go
        if (!(await ask(file.name, +m[1], b.slice(nl + 1)))) throw new Error("kept for later");
      },
    });
  }
  NS.MarksRecovery = Object.freeze({ install });
})(globalThis);
