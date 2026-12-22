// InkDOS Hub Photos: viewer with a native <img> (zoom, rotate, list) and
// editing as a second option, in the simple editor here (editor.js), which returns a new copy.
const $ = (id) => document.getElementById(id);
const t = InkIdioma.t;
const bib = InkBiblioteca("inkdoshub-fotos");
let fotos = [],
  atual = -1,
  urls = new Map(),
  zoom = 0,
  giro = 0; // zoom 0 = fit to screen

const urlDe = (f) => {
  if (!urls.has(f.id)) urls.set(f.id, URL.createObjectURL(f.blob));
  return urls.get(f.id);
};
function soltar(f) {
  const u = urls.get(f.id);
  if (u) {
    URL.revokeObjectURL(u);
    urls.delete(f.id);
  }
  const m = miniaturas.get(f.id);
  if (m) {
    URL.revokeObjectURL(m);
    miniaturas.delete(f.id);
  }
}

/* HUB-MEM (owner 19/12: the tab holds ~1.9 GB, it must not close): the grid shows small copies made in memory, one photo
   decoded at a time and only when its square comes into view. A full-size <img> per square kept every photo decoded
   (12 MP = 48 MB each, 48 MP = 192 MB). Nothing is written to disk. */
const miniaturas = new Map(),
  LADO_MINI = 320;
let filaMini = Promise.resolve();
function miniatura(f) {
  if (miniaturas.has(f.id)) return Promise.resolve(miniaturas.get(f.id));
  const p = filaMini.then(
    () =>
      new Promise((ok) => {
        if (miniaturas.has(f.id)) return ok(miniaturas.get(f.id));
        const im = new Image(),
          u = URL.createObjectURL(f.blob);
        const fim = (url) => {
          im.onload = im.onerror = null;
          im.removeAttribute("src");
          URL.revokeObjectURL(u);
          if (url) miniaturas.set(f.id, url);
          ok(url || null);
        };
        im.onerror = () => fim(null);
        im.onload = () => {
          const w = im.naturalWidth,
            h = im.naturalHeight,
            k = Math.min(1, LADO_MINI / Math.min(w, h));
          const c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(w * k));
          c.height = Math.max(1, Math.round(h * k));
          try {
            c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
          } catch (_) {
            c.width = c.height = 0;
            return fim(null);
          }
          c.toBlob(
            (b) => {
              c.width = c.height = 0;
              fim(b ? URL.createObjectURL(b) : null);
            },
            "image/jpeg",
            0.85,
          );
        };
        im.src = u;
      }),
  );
  filaMini = p.catch(() => {});
  return p;
}
const olho =
  "IntersectionObserver" in window
    ? new IntersectionObserver(
        (es) => {
          for (const e of es) {
            if (!e.isIntersecting) continue;
            olho.unobserve(e.target);
            const img = e.target,
              f = img._foto;
            miniatura(f).then((u) => {
              if (img.isConnected) img.src = u || urlDe(f);
            });
          }
        },
        { rootMargin: "300px" },
      )
    : null;

function grade() {
  const g = $("grade");
  if (olho) olho.disconnect();
  g.innerHTML = "";
  document.documentElement.classList.toggle("md-sem-itens", !fotos.length);
  $("status").textContent = fotos.length
    ? fotos.length === 1
      ? t("1 photo")
      : t("{n} photos", { n: fotos.length.toLocaleString(InkIdioma.atual) })
    : "";
  fotos.forEach((f, i) => {
    const b = document.createElement("button");
    const img = document.createElement("img");
    img.decoding = "async";
    img.alt = f.nome;
    if (miniaturas.has(f.id)) img.src = miniaturas.get(f.id);
    else if (olho) {
      img._foto = f;
      olho.observe(img);
    } else {
      img.loading = "lazy";
      img.src = urlDe(f);
    }
    b.title = f.nome;
    b.append(img);
    b.onclick = () => ver(i);
    g.appendChild(b);
  });
}
function modo(v) {
  $("tgrade").classList.toggle("md-hide", v);
  $("tver").classList.toggle("md-hide", !v);
  $("limpar").classList.toggle("md-hide", v || !fotos.length);
  ["partilhar", "editar", "apagar"].forEach((id) => $(id).classList.toggle("md-hide", !v));
}
function ver(i) {
  if (!fotos.length) {
    atual = -1;
    modo(false);
    return;
  }
  atual = (i + fotos.length) % fotos.length;
  const f = fotos[atual],
    img = $("foto");
  zoom = 0;
  giro = 0;
  img.onload = () => {
    $("sub").textContent = img.naturalWidth + " × " + img.naturalHeight + " · " + inkTamanho(f.tamanho);
    aplicar();
  };
  img.src = urlDe(f);
  $("titulo").textContent = f.nome;
  $("sub").textContent = inkTamanho(f.tamanho);
  modo(true);
  aplicar();
}
function aplicar() {
  const img = $("foto"),
    v = $("ver");
  v.classList.toggle("ajustar", zoom === 0);
  img.style.transform = giro ? "rotate(" + giro + "deg)" : "";
  if (zoom === 0) {
    img.style.width = img.style.height = "";
    return;
  }
  img.style.width = Math.round(img.naturalWidth * zoom) + "px";
  img.style.height = Math.round(img.naturalHeight * zoom) + "px";
}
function escalaAjustada() {
  const img = $("foto"),
    v = $("ver");
  return Math.min(v.clientWidth / img.naturalWidth, v.clientHeight / img.naturalHeight, 1) || 1;
}
function mudarZoom(fator, cx, cy) {
  const v = $("ver"),
    antes = zoom || escalaAjustada();
  const novo = Math.min(8, Math.max(0.05, antes * fator));
  const rx = (v.scrollLeft + (cx ?? v.clientWidth / 2)) / (v.scrollWidth || 1);
  const ry = (v.scrollTop + (cy ?? v.clientHeight / 2)) / (v.scrollHeight || 1);
  zoom = novo <= escalaAjustada() + 0.001 ? 0 : novo;
  aplicar();
  v.scrollLeft = rx * v.scrollWidth - (cx ?? v.clientWidth / 2);
  v.scrollTop = ry * v.scrollHeight - (cy ?? v.clientHeight / 2);
}
$("ver").addEventListener("dblclick", (e) => {
  if (zoom === 0) {
    const r = $("ver").getBoundingClientRect();
    zoom = 0;
    mudarZoom(1 / escalaAjustada(), e.clientX - r.left, e.clientY - r.top);
  } else {
    zoom = 0;
    aplicar();
  }
});
// pinch on iPad (Safari gesture events) and Ctrl+wheel on the computer
let base = 1;
$("ver").addEventListener("gesturestart", (e) => {
  e.preventDefault();
  base = zoom || escalaAjustada();
});
$("ver").addEventListener("gesturechange", (e) => {
  e.preventDefault();
  const alvo = base * e.scale,
    agora = zoom || escalaAjustada();
  mudarZoom(alvo / agora);
});
$("ver").addEventListener(
  "wheel",
  (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    mudarZoom(e.deltaY < 0 ? 1.1 : 1 / 1.1);
  },
  { passive: false },
);
// swiping sideways changes photo (only when the photo is fitted to the screen)
let toque = null;
$("ver").addEventListener(
  "touchstart",
  (e) => {
    toque = e.touches.length === 1 && zoom === 0 ? [e.touches[0].clientX, e.touches[0].clientY] : null;
  },
  { passive: true },
);
$("ver").addEventListener("touchend", (e) => {
  if (!toque) return;
  const t = e.changedTouches[0],
    dx = t.clientX - toque[0],
    dy = t.clientY - toque[1];
  if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) ver(atual + (dx < 0 ? 1 : -1));
  toque = null;
});
addEventListener("keydown", (e) => {
  if (atual < 0 || !$("edicao").classList.contains("md-hide")) return;
  if (e.key === "ArrowRight") ver(atual + 1);
  else if (e.key === "ArrowLeft") ver(atual - 1);
  else if (e.key === "Escape") modo(false);
});
$("bgrade").onclick = () => modo(false);
$("limpar").onclick = async () => {
  if (!fotos.length) return;
  await bib.limpar();
  fotos.forEach(soltar);
  fotos = [];
  atual = -1;
  grade();
  modo(false);
};

$("abrir").onclick = () => $("arquivos").click();
$("arquivos").onchange = async (e) => {
  const novos = await bib.adicionar(e.target.files);
  e.target.value = "";
  fotos.push(...novos);
  grade();
  if (novos.length === 1) ver(fotos.length - 1);
  else modo(false);
};
$("apagar").onclick = async () => {
  const f = fotos[atual];
  if (!f) return;
  await bib.remover(f.id);
  soltar(f);
  fotos.splice(atual, 1);
  grade();
  if (fotos.length) ver(Math.min(atual, fotos.length - 1));
  else modo(false);
};
$("partilhar").onclick = async () => {
  const f = fotos[atual];
  if (!f) return;
  inkPartilhar(new File([f.blob], f.nome, { type: f.tipo || f.blob.type }));
};

// ---- Editing (editor.js) ----
$("editar").onclick = () => {
  const orig = fotos[atual];
  if (!orig) return;
  InkEditorFoto.abrir(urlDe(orig), (canvas) => {
    if (!canvas) return;
    const jpeg = /jpe?g|heic|heif/i.test(orig.tipo || orig.nome || "");
    canvas.toBlob(
      async (blob) => {
        InkEditorFoto.liberar(canvas);
        if (!blob) {
          $("sub").textContent = t("The photo could not be saved.");
          return;
        }
        const nome = t("{name} (edited)", { name: orig.nome.replace(/\.[^.]+$/, "") }) + "." + (jpeg ? "jpg" : "png");
        const [novo] = await bib.adicionar([new File([blob], nome, { type: blob.type })], true);
        const i = fotos.indexOf(orig) + 1;
        fotos.splice(i, 0, novo);
        grade();
        ver(i);
      },
      jpeg ? "image/jpeg" : "image/png",
      0.92,
    );
  });
};

bib.listar().then((lst) => {
  fotos = lst;
  grade();
  modo(false);
});
