// Simple video editor, like the iPhone Photos one: pick the segment, remove or keep the sound and
// export at original (trim only, fast) or 1080p, 720p or 480p. The result becomes a new video
// in the Video list. "Sound only" stores just the audio (.m4a) in the Music list (for example, the sound of
// a screen recording). The video arrives via ?id= (the player's "Edit").
// Files: timeline.js, journal.js, save-result.js, export-chip.js, export.js, open-video.js; this one starts the page.
(function () {
  "use strict";
  const { $, video, state, desenhar, miniaturas } = CutTimeline;
  const { pendentes, inicio } = CutOpen;

  $("som").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    state.som = b.dataset.som;
    video.muted = state.som === "sem";
    [].forEach.call($("som").children, function (x) {
      x.setAttribute("aria-pressed", String(x === b));
    });
    $("linha-qualidade").style.display = state.som === "so" ? "none" : "";
  });

  $("qualidade").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    state.altura = +b.dataset.h;
    [].forEach.call($("qualidade").children, function (x) {
      x.setAttribute("aria-pressed", String(x === b));
    });
  });

  pendentes().then(function (tem) {
    if (!tem) inicio();
  });

  addEventListener("resize", function () {
    if (state.dur) {
      desenhar();
      miniaturas();
    }
  });
})();
