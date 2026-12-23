// InkTools, from the options on the page to the commands: [program, arguments, label] for each run.
const ToolCommands = (function () {
  "use strict";
  const { $ } = ToolList;
  const { state, isPdf, isImg, base } = ToolFiles;

  const seg = (id) => ($(id).querySelector(".on") || $(id).firstElementChild).dataset.v;

  function words(s) {
    const r = [];
    let m;
    const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
    while ((m = re.exec(s))) r.push(m[1] ?? m[2] ?? m[3]);
    return r;
  }

  function jobs(ren = {}) {
    // ren: picture names opened by the browser first (IMG-DECODE)
    const names = state.files.map((f) => ren[f.name] || f.name),
      pdf = names.filter(isPdf),
      img = names.filter(isImg);
    const need = (l, what) => {
      if (!l.length) throw new Error("Add " + what + " first.");
      return l;
    };
    switch (state.op) {
      case "merge":
        return [["qpdf", ["--empty", "--pages", ...need(pdf, "PDF files"), "--", "merged.pdf"]]];
      case "split":
        return need(pdf, "a PDF").map((p) => ["qpdf", [p, "--split-pages", base(p) + "-page.pdf"]]);
      case "pages": {
        const r = $("o-pages").value.replace(/\s+/g, "");
        if (!/^[0-9zr,-]+$/i.test(r)) throw new Error("Type the pages, e.g. 1-3,5,8-z.");
        return need(pdf, "a PDF").map((p) => ["qpdf", ["--empty", "--pages", p, r, "--", base(p) + "-pages.pdf"]]);
      }
      case "rotate":
        return need(pdf, "a PDF").map((p) => ["qpdf", [p, base(p) + "-rotated.pdf", "--rotate=" + seg("o-rot")]]);
      case "reverse":
        return need(pdf, "a PDF").map((p) => [
          "qpdf",
          ["--empty", "--pages", p, "z-1", "--", base(p) + "-reversed.pdf"],
        ]);
      case "repair":
        return need(pdf, "a PDF").map((p) => ["qpdf", [p, base(p) + "-repaired.pdf"]]);
      case "webview":
        return need(pdf, "a PDF").map((p) => ["qpdf", ["--linearize", p, base(p) + "-web.pdf"]]);
      case "smaller":
        return need(pdf, "a PDF").map((p) => [
          "qpdf",
          ["--object-streams=generate", "--compression-level=9", "--recompress-flate", p, base(p) + "-smaller.pdf"],
        ]);
      case "info":
        return need(pdf, "a PDF").flatMap((p) => [
          ["qpdf", ["--show-npages", p], p + ": pages"],
          ["qpdf", ["--check", p], p + ": check"],
        ]);
      case "img2pdf":
        return [["magick", [...need(img, "images"), "images.pdf"]]];
      case "convert": {
        const x = seg("o-fmt");
        return need(img, "images").map((p) => [
          "magick",
          [
            p,
            ...(x === "jpg" ? ["-quality", "85"] : []),
            base(p) + (base(p) + "." + x === p ? "-converted." : ".") + x,
          ],
        ]);
      } // same name as the input = left out of the results
      case "resize":
        return need(img, "images").map((p) => [
          "magick",
          [p, "-resize", seg("o-size"), base(p) + "-small" + (p.match(/\.[^.]*$/) || [".jpg"])[0]],
        ]);
      case "lock": {
        const pw = $("o-pass").value;
        if (!pw) throw new Error("Type the password first.");
        return need(pdf, "a PDF").map((p) => [
          "qpdf",
          [
            "--encrypt",
            "--user-password=" + pw,
            "--owner-password=" + pw,
            "--bits=256",
            "--",
            p,
            base(p) + "-locked.pdf",
          ],
        ]);
      }
      case "unlock": {
        const pw = $("o-pass").value;
        if (!pw) throw new Error("Type the PDF password first.");
        return need(pdf, "a PDF").map((p) => ["qpdf", ["--password=" + pw, "--decrypt", p, base(p) + "-unlocked.pdf"]]);
      }
      case "perms": {
        const no = ["print", "extract", "modify"].filter((k) => $("o-no-" + k).checked);
        if (!no.length) throw new Error("Tick at least one action to block.");
        const pw =
          $("o-pass").value ||
          Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
        return need(pdf, "a PDF").map((p) => [
          "qpdf",
          [
            "--encrypt",
            "--user-password=",
            "--owner-password=" + pw,
            "--bits=256",
            ...no.map((k) => "--" + k + "=" + (k === "extract" ? "n" : "none")),
            "--",
            p,
            base(p) + "-limited.pdf",
          ],
        ]);
      }
      // two small reads (the trailer, then the catalog, as JSON), then one rewrite without /Info and the catalog's /Metadata;
      // qpdf writes only the objects still in use, so the old metadata objects are left out
      case "nometa":
        return need(pdf, "a PDF").map((p) => [
          "qpdf",
          async (input) => {
            const probe = async (o) => {
              const r = await InkTools.run(
                "qpdf",
                ["--json=2", "--json-key=qpdf", "--json-object=" + o, "--json-stream-data=none", p],
                { files: { [p]: input[p] } },
              );
              if (r.code && r.code !== 3) throw new Error(p + ": " + (r.stderr.trim() || "qpdf error " + r.code));
              return JSON.parse(r.stdout).qpdf[1];
            };
            const tr = (await probe("trailer")).trailer.value,
              root = parseInt(tr["/Root"], 10);
            const cat = await probe(root),
              key = Object.keys(cat)[0],
              cv = cat[key].value;
            delete tr["/Info"];
            delete cv["/Metadata"];
            input["inktools-meta.json"] = new Blob([
              JSON.stringify({ qpdf: [{ jsonversion: 2 }, { trailer: { value: tr }, [key]: { value: cv } }] }),
            ]);
            return [p, "--update-from-json=inktools-meta.json", base(p) + "-nometa.pdf"];
          },
        ]);
      case "unrestrict":
        return need(pdf, "a PDF").map((p) => ["qpdf", ["--decrypt", p, base(p) + "-unrestricted.pdf"]]);
      default: {
        const w = words($("o-cmd").value);
        if (!w.length) throw new Error("Type a command.");
        return [[w[0], w.slice(1)]];
      }
    }
  }

  return { seg, jobs };
})();
