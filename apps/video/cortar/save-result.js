// Video editor, the finished export: a new video in the Video list, or only the sound in the Music list.
const CutSave = (function () {
  "use strict";
  const { t, bib, state } = CutTimeline;

  function guardar(blob, ext, opfs) {
    var base = state.item.nome.replace(/\.[^.]+$/, "");
    var arq = new File([blob], t("{name} (edited)", { name: base }) + ext, { type: blob.type });
    if (opfs) arq.inkOpfs = opfs; // already on the private disk: the Video list points to it (no second copy)
    bib.adicionar([arq], true).then(function (novos) {
      var novo = novos[0];
      try {
        localStorage.setItem("inkdoshub-video-atual", String(novo.id));
      } catch (_) {}
      CutChip.painel(
        t("Done"),
        t("{name} ({size}) is in the Video list.", { name: arq.name, size: inkTamanho(arq.size) }) + state.ultimoInfo,
        null,
        [
          {
            texto: t("Save to device"),
            acao: function () {
              inkPartilhar(arq);
            },
          },
          {
            texto: t("View in Video"),
            principal: true,
            acao: function () {
              location.href = "../";
            },
          },
        ],
      );
    });
  }

  // sound only: goes to the Music list
  function guardarSom(blob, ext) {
    var arq = new File([blob], state.item.nome.replace(/\.[^.]+$/, "") + ext, { type: blob.type });
    InkBiblioteca("inkdoshub-musica")
      .adicionar([arq], true)
      .then(function (novos) {
        try {
          localStorage.setItem("inkdoshub-musica-atual", String(novos[0].id));
        } catch (_) {}
        CutChip.painel(
          t("Done"),
          t("{name} ({size}) is in the Music list.", { name: arq.name, size: inkTamanho(arq.size) }),
          null,
          [
            {
              texto: t("Save to device"),
              acao: function () {
                inkPartilhar(arq);
              },
            },
            {
              texto: t("Open in Music"),
              principal: true,
              acao: function () {
                location.href = "../../musica/";
              },
            },
          ],
        );
      });
  }

  return { guardar, guardarSom };
})();
