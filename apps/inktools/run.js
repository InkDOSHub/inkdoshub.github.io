// InkTools, one run: opens the pictures, calls the programs, shows progress and results.
const ToolRun = (function () {
  "use strict";
  const { $ } = ToolList;
  const { state, urls, isImg, base } = ToolFiles;
  const { jobs } = ToolCommands;
  const { result } = ToolResults;
  const { ocr } = ToolOcr;
  const { T, jobStart } = ToolJournal;

  async function toPng(f) {
    // IMG-DECODE: the browser's own image decoder, then a PNG
    const u = URL.createObjectURL(f),
      im = new Image();
    try {
      im.src = u;
      await im.decode();
    } catch (e) {
      throw new Error(f.name + ": this browser cannot open this picture format.");
    } finally {
      URL.revokeObjectURL(u);
    }
    const c = document.createElement("canvas");
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    c.getContext("2d").drawImage(im, 0, 0);
    const b = await new Promise((ok) => c.toBlob(ok, "image/png"));
    c.width = c.height = 0;
    if (!b) throw new Error(f.name + ": could not be opened.");
    return b;
  }

  function clearResults() {
    for (const u of urls.splice(0)) URL.revokeObjectURL(u);
    $("res").hidden = false;
    $("out").textContent = "";
    $("log").textContent = "";
    $("log").hidden = true;
    $("st").className = "xt-st";
    $("st").textContent = "Working…";
    $("go").disabled = true;
    $("res").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  // INKTOOLS-PROGRESS: % of the input read, MB written and seconds, refreshed every second, so a long run never looks stuck
  const mb = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + " GB" : Math.round(n / 1048576) + " MB");
  class Progress {
    constructor() {
      this.t0 = performance.now();
      this.step = ""; // what is being done now
      this.pg = null; // [read, total, written], in bytes
      this.dl = false; // a program is being downloaded: its own text stays
      this.tick = setInterval(() => this.show(), 1000);
    }
    say(step) {
      this.step = step;
      this.show();
    }
    show() {
      if (this.dl) return;
      const sec = Math.round((performance.now() - this.t0) / 1000);
      $("st").textContent =
        "Working" +
        this.step +
        "…" +
        (this.pg && this.pg[1] ? " " + Math.round((100 * this.pg[0]) / this.pg[1]) + "%" : "") +
        (this.pg && this.pg[2] >= 1048576 ? " · " + mb(this.pg[2]) + " written" : "") +
        " · " +
        sec +
        " s";
    }
  }

  // IMG-DECODE: magick here reads only JPG, PNG, GIF, BMP (and PDF); a HEIC (iPhone photo from Files), WebP, AVIF or TIFF
  // picture is opened by the browser and handed over as PNG (Safari opens all four; Chrome all but HEIC).
  // Changes input and returns the new names.
  async function openPictures(input, progress) {
    const ren = {};
    if (state.op === "convert" || state.op === "resize" || state.op === "img2pdf")
      for (const f of state.files)
        if (isImg(f.name) && !/\.(jpe?g|png|gif|bmp)$/i.test(f.name)) {
          progress.say(" (opening " + f.name + ")");
          const n = base(f.name) + ".png" in input ? base(f.name) + "-decoded.png" : base(f.name) + ".png";
          input[n] = await toPng(f);
          delete input[f.name];
          ren[f.name] = n;
          progress.step = "";
        }
    return ren;
  }

  function writeLog(prog, args, label, r) {
    const text = (r.stdout + r.stderr).trim();
    if (label || state.op === "cmd" || r.code) {
      $("log").hidden = false;
      $("log").textContent +=
        (label
          ? label + ": "
          : "$ " +
            prog +
            " " +
            args.map((a) => a.replace(/^(-p|--(?:user-|owner-)?password=).+/, "$1***")).join(" ") +
            "\n") +
        (text || (r.code ? "" : "ok")) +
        (r.code ? " [error " + r.code + "]" : "") +
        "\n";
    }
  }

  // Runs command i of count; returns how many files it made and whether it failed.
  async function runCommand(command, i, count, input, progress) {
    let [prog, args, label] = command;
    $("bar").hidden = false;
    $("bar").firstChild.style.width = Math.round((100 * i) / count) + "%";
    progress.pg = null;
    progress.say(count > 1 ? " " + (i + 1) + "/" + count : "");
    if (typeof args === "function") args = await args(input);
    const r = await InkTools.run(prog, args, {
      files: input,
      onProgress: (g, t) => {
        progress.dl = g < t;
        $("st").textContent = "Downloading " + prog + " (once) " + Math.round((100 * g) / t) + "%";
      },
      onRun: (d, t, o) => {
        progress.pg = [d, t, o || 0];
        progress.show();
        if (t) $("bar").firstChild.style.width = Math.round((100 * (i + d / t)) / count) + "%";
      },
    });
    writeLog(prog, args, label, r);
    const bad = r.code && !(prog === "qpdf" && r.code === 3) ? 1 : 0; // qpdf: 3 = done, with warnings only
    let made = 0;
    for (const [n, b] of Object.entries(r.files))
      if (!(n in input)) {
        result(n, b);
        made++;
      }
    return { made, bad };
  }

  async function run() {
    clearResults();
    const progress = new Progress();
    let bad = 0,
      made = 0;
    if (window.InkTrabalhos) InkTrabalhos.emAndamento(true); // screen on; on computers, a question before the tab closes
    let jid = state.again;
    state.again = null;
    try {
      if (!jid) {
        jid = await jobStart((pc) => {
          progress.say(" (keeping a safe copy, so the work can continue if the tab closes: " + pc + "%)");
        }).catch(() => null);
        progress.step = "";
      }
      const input = {};
      for (const f of state.files) input[f.name] = f;
      const ren = await openPictures(input, progress);
      if (state.op === "ocr") for (const f of state.files) made += await ocr(f, (s) => progress.say(s));
      const list = state.op === "ocr" ? [] : jobs(ren);
      for (let i = 0; i < list.length; i++) {
        const did = await runCommand(list[i], i, list.length, input, progress);
        made += did.made;
        bad += did.bad;
      }
      $("bar").firstChild.style.width = "100%";
      $("st").textContent =
        (bad ? "Finished with errors" : "Done") +
        (made ? " · " + made + " file" + (made > 1 ? "s" : "") : "") +
        " · " +
        ((performance.now() - progress.t0) / 1000).toFixed(1) +
        " s";
      $("st").classList.add(bad ? "bad" : "ok");
    } catch (e) {
      $("st").textContent = String((e && e.message) || e);
      $("st").classList.add("bad");
    } finally {
      clearInterval(progress.tick);
      if (window.InkTrabalhos) InkTrabalhos.emAndamento(false);
      if (jid) T().apagar(jid);
      $("go").disabled = !state.files.length && state.op !== "cmd";
      setTimeout(() => {
        $("bar").hidden = true;
      }, 600);
    }
  }

  return { run };
})();
