// Test everything: the files that the steps use, made on the device (PDF, picture, sound, text) or read from f/.
const TestFiles = (function () {
  "use strict";

  // ---------- test files made here ----------
  function pdf(textos, o = {}) {
    const objs = [];
    const add = (s) => (objs.push(s), objs.length);
    const cat = add(""),
      pages = add(""),
      font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
    const kids = textos.map((t) => {
      const st = "BT /F1 36 Tf 72 700 Td (" + t + ") Tj ET";
      const c = add("<< /Length " + st.length + " >>\nstream\n" + st + "\nendstream");
      return add(
        "<< /Type /Page /Parent " +
          pages +
          " 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 " +
          font +
          " 0 R >> >> /Contents " +
          c +
          " 0 R >>",
      );
    });
    objs[pages - 1] =
      "<< /Type /Pages /Kids [" + kids.map((k) => k + " 0 R").join(" ") + "] /Count " + kids.length + " >>";
    let extra = "";
    if (o.js) {
      const a = add("<< /S /JavaScript /JS (app.alert\\(1\\)) >>");
      extra = " /OpenAction " + a + " 0 R";
    }
    objs[cat - 1] = "<< /Type /Catalog /Pages " + pages + " 0 R" + extra + " >>";
    const info = add("<< /Title (Secret Title) /Author (Test Author) >>");
    let s = "%PDF-1.7\n";
    const off = [];
    objs.forEach((b, i) => {
      off.push(s.length);
      s += i + 1 + " 0 obj\n" + b + "\nendobj\n";
    });
    const x = s.length;
    s +=
      "xref\n0 " +
      (objs.length + 1) +
      "\n0000000000 65535 f \n" +
      off.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("");
    s +=
      "trailer\n<< /Size " +
      (objs.length + 1) +
      " /Root " +
      cat +
      " 0 R /Info " +
      info +
      " 0 R >>\nstartxref\n" +
      x +
      "\n%%EOF\n";
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255;
    return u;
  }

  function imagem(tipo, w, h, texto) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
    if (texto) {
      g.fillStyle = "#000";
      g.font = "bold " + Math.round(h / 5) + "px Helvetica, Arial, sans-serif";
      g.textBaseline = "middle";
      g.fillText(texto, w * 0.06, h / 2);
    } else {
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, "#2f6fed");
      gr.addColorStop(1, "#f08c00");
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      g.fillStyle = "#fff";
      g.fillRect(w / 4, h / 4, w / 2, h / 2);
    }
    return new Promise((ok) => c.toBlob(ok, tipo, 0.9));
  }

  function wav(seg = 3, hz = 440, rate = 22050) {
    const n = seg * rate,
      b = new ArrayBuffer(44 + n * 2),
      v = new DataView(b);
    const s = (o, t) => {
      for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i));
    };
    s(0, "RIFF");
    v.setUint32(4, 36 + n * 2, true);
    s(8, "WAVEfmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 1, true);
    v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    s(36, "data");
    v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin((2 * Math.PI * hz * i) / rate) * 12000, true);
    return b;
  }

  const F = {};

  async function fazerArquivos() {
    const f = (parts, name, type) => new File(parts, name, { type });
    F.three = f([pdf(["Page one", "Page two", "Page three"])], "three.pdf", "application/pdf");
    F.two = f([pdf(["Second A", "Second B"])], "two.pdf", "application/pdf");
    F.js = f([pdf(["Has a script"], { js: true })], "js.pdf", "application/pdf");
    F.png = f([await imagem("image/png", 640, 480)], "a.png", "image/png");
    F.jpg = f([await imagem("image/jpeg", 1600, 1200)], "b.jpg", "image/jpeg");
    F.ocr = f([await imagem("image/png", 1600, 400, "INKDOS 2026")], "scan.png", "image/png");
    F.wav = f([wav()], "tone-3s.wav", "audio/wav");
    F.t1 = f(["hello from the Hub test\n".repeat(40)], "hello.txt", "text/plain");
    F.t2 = f([JSON.stringify({ test: true, n: [1, 2, 3] })], "data.json", "application/json");
    const big = new Uint8Array(1 << 20);
    for (let i = 0; i < big.length; i += 65536) crypto.getRandomValues(big.subarray(i, i + 65536));
    F.big = f([big], "random-1MB.bin", "application/octet-stream");
    for (const [k, n] of [
      ["docx", "documento-1pag.docx"],
      ["xlsx", "planilha-50linhas.xlsx"],
      ["pptx", "apresentacao-3slides.pptx"],
      ["epub", "livro-3cap.epub"],
    ]) {
      const r = await fetch("f/" + n);
      if (!r.ok) throw new Error(n + ": HTTP " + r.status);
      F[k] = f([await r.blob()], n, "");
    }
    F.txt = f(["InkDOS Hub test text.\n".repeat(100)], "texto-teste.txt", "text/plain");
    return Object.keys(F).length + " files";
  }

  return { F, fazerArquivos };
})();
