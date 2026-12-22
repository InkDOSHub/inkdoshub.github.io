// InkDOS Hub video player: Safari's native <video>, with a list stored
// on this device. "Edit" opens the current video in the simple editor (cortar/).
// "Extract sound" takes only the audio (.m4a, for Music) of a chosen video, without storing the video
// here: useful for long recordings (a 1 h class) that would take gigabytes.
const $ = (id) => document.getElementById(id);
const t = InkIdioma.t;
const video = $("video"),
  lista = $("lista");
const bib = InkBiblioteca("inkdoshub-video");
let itens = [],
  atual = -1,
  url = null;
let posicoes = {};
try {
  posicoes = JSON.parse(localStorage.getItem("inkdoshub-video-posicoes") || "{}");
} catch (_) {}

function desenhar() {
  lista.innerHTML = "";
  document.documentElement.classList.toggle("md-sem-itens", !itens.length);
  $("editar").disabled = false; // EDIT-DIRECT (owner 16/12): with no video open, Edit goes straight to the editor's chooser
  if (!itens.length) {
    lista.innerHTML = '<li style="cursor:default;color:var(--muted)"></li>';
    lista.firstChild.textContent = t("No videos.");
    return;
  }
  itens.forEach((v, i) => {
    const li = document.createElement("li");
    if (i === atual) li.className = "atual";
    li.innerHTML =
      '<span class="n"></span><span class="t"></span><span class="d"></span><button class="x">' +
      inkIcone("fechar") +
      "</button>";
    li.querySelector(".x").title = t("Remove from list");
    li.querySelector(".x").setAttribute("aria-label", t("Remove from list"));
    if (i === atual) li.querySelector(".n").innerHTML = inkIcone("play");
    else li.querySelector(".n").textContent = i + 1;
    li.querySelector(".t").textContent = v.nome;
    li.querySelector(".d").textContent =
      (v.duracao ? inkTempo(v.duracao) : inkTamanho(v.tamanho)) + (v.sessao ? " · " + t("not kept") : "");
    if (v.sessao) li.title = t("Big file: played from where it is, not copied into the Hub. Open it again next time.");
    li.onclick = (e) => (e.target.closest(".x") ? tirar(i) : abrir(i, true));
    lista.appendChild(li);
  });
}

function abrir(i, tocar) {
  if (i < 0 || i >= itens.length) return;
  guardarPosicao();
  atual = i;
  const v = itens[i];
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(v.blob);
  video.src = url;
  const pos = posicoes[v.id];
  video.addEventListener("loadedmetadata", function m() {
    video.removeEventListener("loadedmetadata", m);
    if (!v.duracao && isFinite(video.duration)) {
      v.duracao = video.duration;
      bib.trocar(v);
      desenhar();
    }
    if (pos && pos < video.duration - 5) video.currentTime = pos;
  });
  $("titulo").textContent = v.nome;
  $("sub").textContent = inkTamanho(v.tamanho) + (v.sessao ? " · " + t("not kept") : "");
  document.title = t("{name} · Video", { name: v.nome });
  if (!v.sessao)
    try {
      localStorage.setItem("inkdoshub-video-atual", String(v.id));
    } catch (_) {}
  desenhar();
  if (tocar) video.play().catch(() => {});
}
function guardarPosicao() {
  const v = itens[atual];
  if (!v || v.sessao || !isFinite(video.currentTime)) return;
  posicoes[v.id] = video.ended ? 0 : Math.floor(video.currentTime);
  try {
    localStorage.setItem("inkdoshub-video-posicoes", JSON.stringify(posicoes));
  } catch (_) {}
}
let ultimoSalvo = 0;
video.addEventListener("timeupdate", () => {
  if (Date.now() - ultimoSalvo > 4000) {
    ultimoSalvo = Date.now();
    guardarPosicao();
  }
});
video.addEventListener("pause", guardarPosicao);
video.addEventListener("ended", () => {
  guardarPosicao();
  if (atual + 1 < itens.length) abrir(atual + 1, true);
});
addEventListener("pagehide", guardarPosicao);

async function tirar(i) {
  const v = itens[i];
  await bib.remover(v.id);
  delete posicoes[v.id];
  itens.splice(i, 1);
  if (i === atual) {
    video.pause();
    video.removeAttribute("src");
    video.load();
    atual = -1;
    $("titulo").textContent = t("No video");
    $("sub").textContent = "";
  } else if (i < atual) atual--;
  desenhar();
}

$("abrir").onclick = () => $("arquivos").click();
$("arquivos").onchange = async (e) => {
  const novos = await bib.adicionar(e.target.files);
  e.target.value = "";
  const comeco = itens.length;
  itens.push(...novos);
  if (novos.length) abrir(comeco, true);
  else desenhar();
};
$("limpar").onclick = async () => {
  if (!itens.length) return;
  await bib.limpar();
  itens = [];
  atual = -1;
  posicoes = {};
  video.pause();
  video.removeAttribute("src");
  video.load();
  $("titulo").textContent = t("No video");
  $("sub").textContent = "";
  try {
    localStorage.removeItem("inkdoshub-video-posicoes");
  } catch (_) {}
  desenhar();
};
$("blista").onclick = () => {
  const h = $("lado").classList.toggle("md-hide");
  $("blista").classList.toggle("on", !h);
};
$("blista").classList.add("on");
$("editar").onclick = () => {
  const v = itens[atual];
  // EDIT-DIRECT (owner 16/12, "I have to load it twice"): a big video is not kept in the Hub, so the editor must pick the file itself;
  // with no video, or a big one, Edit opens the editor's chooser directly (pick it there once, no need to open it here first)
  if (!v) {
    location.href = "cortar/?escolher=novo";
    return;
  }
  video.pause();
  guardarPosicao();
  location.href = v.sessao ? "cortar/?escolher=1" : "cortar/?id=" + v.id;
};

/* ---------- Extract only the sound, without storing the video ---------- */
const painel = inkPainel,
  fecharPainel = inkFecharPainel;
function duracaoDe(arquivo) {
  // duration is only for the progress bar; if Safari cannot read it, go on without it
  return new Promise((ok) => {
    const v = document.createElement("video"),
      u = URL.createObjectURL(arquivo);
    const fim = (d) => {
      clearTimeout(tempo);
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(u);
      ok(d);
    };
    const tempo = setTimeout(() => fim(0), 8000);
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => fim(isFinite(v.duration) ? v.duration : 0);
    v.onerror = () => fim(0);
    v.src = u;
  });
}
const cancelar = () => {
  inkFfmpeg.cancelar();
  fecharPainel();
};
$("extrair").onclick = () => $("arquivo-som").click();
$("arquivo-som").onchange = async (e) => {
  const arquivo = e.target.files[0];
  e.target.value = "";
  if (!arquivo) return;
  video.pause();
  painel(t("Extract sound"), t("Preparing (sound only)…"), 0, [{ texto: t("Cancel"), acao: cancelar }]);
  const dur = await duracaoDe(arquivo),
    t0 = Date.now();
  // one ffmpeg worker for the page, reused (ffmpeg-tarefa.js); huge end when the duration is unknown (stops at the end)
  const job = (sim) => {
    if (window.InkTrabalhos) InkTrabalhos.emAndamento(sim);
  }; // screen on; question before closing (computers)
  job(true);
  inkFfmpeg
    .rodar({ arquivo, ini: 0, fim: dur || 360000, som: true, soSom: true, altura: 0 }, (parte) => {
      painel(
        t("Extract sound"),
        t("Extracting the sound · {percent}% · {seconds} s", {
          percent: Math.round(parte * 100).toLocaleString(InkIdioma.atual),
          seconds: Math.round((Date.now() - t0) / 1000).toLocaleString(InkIdioma.atual),
        }),
        dur ? parte : null,
        [{ texto: t("Cancel"), acao: cancelar }],
      );
    })
    .then(
      (d) => {
        job(false);
        const arq = new File([d.blob], arquivo.name.replace(/\.[^.]+$/, "") + d.ext, { type: d.blob.type });
        InkBiblioteca("inkdoshub-musica")
          .adicionar([arq], true)
          .then((novos) => {
            try {
              localStorage.setItem("inkdoshub-musica-atual", String(novos[0].id));
            } catch (_) {}
            painel(
              t("Done"),
              t(
                "{name} ({size}) is in the Music list. The video was not stored here: if you no longer need it, delete it from Photos or Files.",
                { name: arq.name, size: inkTamanho(arq.size) },
              ),
              null,
              [
                { texto: t("Save to device"), acao: () => inkPartilhar(arq) },
                {
                  texto: t("Open in Music"),
                  principal: true,
                  acao: () => {
                    location.href = "../musica/";
                  },
                },
              ],
            );
          });
      },
      (e) => {
        job(false);
        if (e.cancelado) return;
        painel(
          t("Could not extract the sound"),
          e.codigo === "semaudio"
            ? t("This video has no sound, or its sound could not be read.")
            : e.message || t("ffmpeg error"),
          null,
          [{ texto: t("OK"), acao: fecharPainel }],
        );
      },
    );
};

$("titulo").textContent = t("No video");
bib.listar().then((lst) => {
  itens = lst;
  let ultimo = null;
  try {
    ultimo = +localStorage.getItem("inkdoshub-video-atual");
  } catch (_) {}
  const i = itens.findIndex((v) => v.id === ultimo);
  if (itens.length) abrir(i >= 0 ? i : 0, false);
  else desenhar();
});

/* ---------- Controls (like the Music bar): play, time, position, sound and full screen ---------- */
const SOM =
  '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>';
const MUDO = '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/></svg>';
const barra = $("c-barra");
let arrastando = false;
function mostrarPlay() {
  $("c-play").innerHTML = inkIcone(video.paused ? "play" : "pause");
}
function mostrarTempo() {
  const d = isFinite(video.duration) ? video.duration : 0;
  $("c-tempo").textContent = inkTempo(video.currentTime || 0) + " / " + inkTempo(d);
  if (!arrastando) barra.value = d ? Math.round((video.currentTime / d) * 1000) : 0;
}
function alternar() {
  if (!video.src) return;
  if (video.paused) video.play().catch(() => {});
  else video.pause();
}
$("c-play").onclick = alternar;
video.addEventListener("click", alternar);
["play", "pause", "ended"].forEach((e) => video.addEventListener(e, mostrarPlay));
["timeupdate", "loadedmetadata", "durationchange"].forEach((e) => video.addEventListener(e, mostrarTempo));
barra.addEventListener("input", () => {
  arrastando = true;
  const d = video.duration;
  if (isFinite(d)) $("c-tempo").textContent = inkTempo((d * barra.value) / 1000) + " / " + inkTempo(d);
});
barra.addEventListener("change", () => {
  const d = video.duration;
  if (isFinite(d)) video.currentTime = (d * barra.value) / 1000;
  arrastando = false;
});
$("c-som").onclick = () => {
  video.muted = !video.muted;
  $("c-som").innerHTML = video.muted ? MUDO : SOM;
};
$("c-tela").onclick = () => {
  const el = $("video").parentElement;
  if (document.fullscreenElement) document.exitFullscreen();
  else if (el.requestFullscreen)
    el.requestFullscreen().catch(() => video.webkitEnterFullscreen && video.webkitEnterFullscreen());
  else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
};
$("c-som").innerHTML = SOM;
mostrarPlay();
mostrarTempo();
