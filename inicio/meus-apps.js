/* Home screen: hidden apps and the order of the cards. Everything stays on this device (localStorage).

   - "Customize": hides or shows Hub apps and drags them into another order. A hidden app also stops
     opening its file types (inicio/lancador.js checks InkMeusApps.escondido).
   - Shortcuts to other sites ("Add webapp") were removed on 2026-12-06 (owner): the home screen has only Hub apps.
     Shortcuts saved before stay in localStorage, unused. */
(function () {
  "use strict";
  var K_ESC = "inkdoshub-escondidos";
  var t = window.InkIdioma
    ? InkIdioma.t
    : function (s, p) {
        return s.replace(/\{(\w+)\}/g, function (m, k) {
          return p && k in p ? p[k] : m;
        });
      };
  var $ = function (id) {
    return document.getElementById(id);
  };
  function ler(k) {
    try {
      var v = JSON.parse(localStorage.getItem(k) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (_) {
      return [];
    }
  }
  function salvar(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (_) {}
  }

  var grade = document.querySelector(".workspace-grid");
  var escondidos = ler(K_ESC);
  /* Device default (once, v2 of 2026-11-09). Later the person changes it in Customize.
     iPhone: Whiteboard, Webcam, Code, AI Chat and Games hidden. iPad, computer browser and XeOS: the same, Whiteboard shown.
     Windows/Linux app: everything shown (native apps, fast). The main order comes back too. */
  function deviceDefaults() {
    if (!localStorage.getItem("inkdoshub-padrao-v2")) {
      var celular = /iPhone|iPod|Android.+Mobile/.test(navigator.userAgent);
      var base = ["webcam", "codigo", "ia", "jogos", "wasm"];
      escondidos = window.inkHubNativo ? [] : celular ? base.concat(["quadro"]) : base;
      salvar(K_ESC, escondidos);
      localStorage.removeItem("inkdoshub-ordem");
      localStorage.setItem("inkdoshub-padrao-office", "1");
      localStorage.setItem("inkdoshub-padrao-v2", "1");
    }
    // v3: Wasm Build hidden too (not in the Windows/Linux app); keeps the person's other choices.
    if (!localStorage.getItem("inkdoshub-padrao-v3")) {
      if (!window.inkHubNativo && escondidos.indexOf("wasm") < 0) {
        escondidos.push("wasm");
        salvar(K_ESC, escondidos);
      }
      localStorage.setItem("inkdoshub-padrao-v3", "1");
    }
    // v4 (2026-11-14): Wine (InkSoC) and the Linux terminal are shown in every browser; the person can still hide it in Customize.
    if (!localStorage.getItem("inkdoshub-padrao-v4")) {
      escondidos = escondidos.filter(function (id) {
        return id !== "wine" && id !== "terminal";
      });
      salvar(K_ESC, escondidos);
      localStorage.setItem("inkdoshub-padrao-v4", "1");
    }
    // v5 (2026-11-20): InkSoC (Windows programs) hidden by default except on Windows; Customize shows it again.
    if (!localStorage.getItem("inkdoshub-padrao-v5")) {
      var uad = navigator.userAgentData,
        windows = /Windows/i.test((uad && uad.platform) || "") || /Windows NT/.test(navigator.userAgent);
      if (!windows && escondidos.indexOf("wine") < 0) {
        escondidos.push("wine");
        salvar(K_ESC, escondidos);
      }
      localStorage.setItem("inkdoshub-padrao-v5", "1");
    }
    // v6: the Windows/Linux app has no InkOS card (the PC already has its own desktop); Windows programs open
    // the official emulators and virtual machines (windows/hub/main.js), not InkSoC.
    if (!localStorage.getItem("inkdoshub-padrao-v6")) {
      if (window.inkHubNativo && escondidos.indexOf("inkos") < 0) {
        escondidos.push("inkos");
        salvar(K_ESC, escondidos);
      }
      localStorage.setItem("inkdoshub-padrao-v6", "1");
    }
    // v8 (2026-12-02): the Linux terminal (InkShell) is shown and InkOS is hidden on every device
    // (iPhone, iPad, computer, XeOS, Windows/Linux app); Customize can still change it.
    if (!localStorage.getItem("inkdoshub-padrao-v8")) {
      escondidos = escondidos.filter(function (id) {
        return id !== "terminal";
      });
      if (escondidos.indexOf("inkos") < 0) escondidos.push("inkos");
      salvar(K_ESC, escondidos);
      localStorage.setItem("inkdoshub-padrao-v8", "1");
    }
    // v9 (2026-12-15, ARTCRAFT-OUT): ArtCraft left the Hub; the InkDOS editors are shown on every device.
    if (!localStorage.getItem("inkdoshub-padrao-v9")) {
      escondidos = escondidos.filter(function (id) {
        return ["documentos", "planilhas", "apresentacoes", "wordcraft", "gridcraft", "deckcraft"].indexOf(id) < 0;
      });
      salvar(K_ESC, escondidos);
      localStorage.removeItem("inkdoshub-abrir-office");
      localStorage.setItem("inkdoshub-padrao-v9", "1");
    }
  }
  try {
    deviceDefaults();
  } catch (_) {}
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  function desenhar() {
    Array.prototype.forEach.call(grade.querySelectorAll("[data-app]"), function (c) {
      c.classList.toggle("escondido", escondidos.indexOf(c.dataset.app) >= 0);
    });
    ordenar();
    if (editando) marcas();
  }

  /* ---------- App order: in Customize, drag (mouse, touchpad or finger) ---------- */
  var K_ORDEM = "inkdoshub-ordem";
  function chave(c) {
    return c.dataset.app;
  }
  function ordenar() {
    var ordem = ler(K_ORDEM);
    if (!ordem.length) return;
    var cards = [].slice.call(grade.querySelectorAll("[data-app]"));
    cards.sort(function (a, b) {
      var ia = ordem.indexOf(chave(a)),
        ib = ordem.indexOf(chave(b));
      return (ia < 0 ? 1e4 + cards.indexOf(a) : ia) - (ib < 0 ? 1e4 + cards.indexOf(b) : ib);
    });
    cards.forEach(function (c) {
      grade.appendChild(c);
    });
  }
  var arrasto = null,
    arrastou = false;
  grade.addEventListener("pointerdown", function (e) {
    if (!editando || e.button > 0) return;
    var c = e.target.closest("[data-app]");
    if (c) arrasto = { c: c, x: e.clientX, y: e.clientY, ativo: false, id: e.pointerId };
  });
  grade.addEventListener("pointermove", function (e) {
    if (!arrasto || e.pointerId !== arrasto.id) return;
    if (!arrasto.ativo) {
      if (Math.abs(e.clientX - arrasto.x) + Math.abs(e.clientY - arrasto.y) < 8) return;
      arrasto.ativo = true;
      arrasto.c.classList.add("arrastando");
      try {
        grade.setPointerCapture(e.pointerId);
      } catch (_) {}
    }
    e.preventDefault();
    arrasto.c.style.pointerEvents = "none";
    var alvo = document.elementFromPoint(e.clientX, e.clientY);
    arrasto.c.style.pointerEvents = "";
    alvo = alvo && alvo.closest("[data-app]");
    if (!alvo || alvo === arrasto.c || !grade.contains(alvo)) return;
    var r = alvo.getBoundingClientRect(),
      depois = e.clientX > r.left + r.width / 2;
    grade.insertBefore(arrasto.c, depois ? alvo.nextSibling : alvo);
  });
  function soltar() {
    if (!arrasto) return;
    if (arrasto.ativo) {
      arrastou = true;
      arrasto.c.classList.remove("arrastando");
      salvar(K_ORDEM, [].map.call(grade.querySelectorAll("[data-app]"), chave));
      setTimeout(function () {
        arrastou = false;
      }, 0);
    }
    arrasto = null;
  }
  grade.addEventListener("pointerup", soltar);
  grade.addEventListener("pointercancel", soltar);

  /* ---------- Customizar: esconder e mostrar apps ---------- */
  var editando = false,
    botaoEditar = $("btn-editar");
  function marcas() {
    Array.prototype.forEach.call(grade.querySelectorAll(".marca"), function (m) {
      m.remove();
    });
    Array.prototype.forEach.call(grade.querySelectorAll("[data-app]"), function (c) {
      var txt = c.classList.contains("escondido") ? t("Show") : t("Hide");
      c.appendChild(el("span", "marca", txt));
    });
  }
  botaoEditar.addEventListener("click", function () {
    editando = !editando;
    grade.classList.toggle("editando", editando);
    botaoEditar.setAttribute("aria-pressed", String(editando));
    botaoEditar.querySelector("span").textContent = editando ? t("Done") : t("Customize");
    if (editando) marcas();
    else
      Array.prototype.forEach.call(grade.querySelectorAll(".marca"), function (m) {
        m.remove();
      });
  });
  // capture phase: in edit mode a tap hides/removes instead of opening (inicio.js opens the cards)
  grade.addEventListener(
    "click",
    function (e) {
      if (!editando) return;
      var c = e.target.closest("[data-app]");
      if (!c) return;
      e.preventDefault();
      e.stopPropagation();
      if (arrastou) return; // end of a drag, not a tap
      var i = escondidos.indexOf(c.dataset.app);
      if (i >= 0) escondidos.splice(i, 1);
      else escondidos.push(c.dataset.app);
      salvar(K_ESC, escondidos);
      desenhar();
    },
    true,
  );

  window.addEventListener("storage", function (e) {
    if (e.key !== K_ESC && e.key !== K_ORDEM) return;
    escondidos = ler(K_ESC);
    desenhar();
  });

  desenhar();

  window.InkMeusApps = {
    escondido: function (app) {
      return escondidos.indexOf(app) >= 0;
    },
    mostrar: function (app) {
      escondidos = escondidos.filter(function (a) {
        return a !== app;
      });
      salvar(K_ESC, escondidos);
      desenhar();
    },
  };
})();
