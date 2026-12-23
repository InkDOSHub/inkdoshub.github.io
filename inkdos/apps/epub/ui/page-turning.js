// How the EPUB reader moves from one page to the next: the page fold ("Turn"), the slide and no animation, with the
// saved choice and the toolbar list that shows it.
(function (g) {
  "use strict";
  const NS = (g.InkDOS2Epub = g.InkDOS2Epub || {});
  function create({ elements: E, state, updateUi }) {
    let turnFrame = 0;
    // Page-turn: slide the text continuously from the current page to the next one (slide turn, as in
    // common EPUB readers). Scroll snapping is paused while the frames run so it cannot fight the motion.
    function slideTo(left) {
      const el = E.viewport;
      cancelAnimationFrame(turnFrame);
      const from = el.scrollLeft,
        delta = left - from,
        start = performance.now(),
        dur = 520;
      el.classList.add("turning");
      const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur);
        el.scrollLeft = from + delta * ease(t);
        if (t < 1) {
          turnFrame = requestAnimationFrame(step);
        } else {
          el.scrollLeft = left;
          el.classList.remove("turning");
        }
      };
      turnFrame = requestAnimationFrame(step);
      return dur;
    }
    // Page-turn style (viewer preference): 'book' turns the page over its spine, 'slide' slides, 'none' jumps.
    const TURN_KEY = "inkdos2:epub:pageTurn",
      TURNS = ["book", "slide", "none"];
    function turnStyle() {
      try {
        const v = localStorage.getItem(TURN_KEY);
        return TURNS.includes(v) ? v : "book";
      } catch (_) {
        return "book";
      }
    }
    function setTurnStyle(next) {
      if (!TURNS.includes(next)) return;
      try {
        localStorage.setItem(TURN_KEY, next);
      } catch (_) {}
      updateUi();
    }
    // Scroll mode animation: 'smooth' (continuous) or 'none'.
    const SCROLL_ANIM_KEY = "inkdos2:epub:scrollAnim";
    function scrollAnim() {
      return "smooth";
    } // Scroll mode is always continuous.
    function setAnimation(value) {
      if (state.flow === "scroll") {
        try {
          localStorage.setItem(SCROLL_ANIM_KEY, value === "none" ? "none" : "smooth");
        } catch (_) {}
        updateUi();
      } else setTurnStyle(value);
    }
    // Toolbar animation control: Pages → Turn / Slide / Off; Scroll → Continuous / Off.
    function syncAnimSelect() {
      E.viewport.classList.toggle("scroll-smooth", state.flow === "scroll" && scrollAnim() === "smooth");
      const sel = document.getElementById("animSelect");
      if (!sel) return;
      const pages = state.flow !== "scroll",
        opts = pages
          ? [
              ["book", "Turn"],
              ["slide", "Slide"],
              ["none", "Off"],
            ]
          : [
              ["smooth", "Continuous"],
              ["none", "Off"],
            ],
        sig = opts.map((o) => o[0]).join();
      if (sel.dataset.sig !== sig) {
        sel.replaceChildren(
          ...opts.map(([v, t]) => {
            const o = document.createElement("option");
            o.value = v;
            o.textContent = t;
            return o;
          }),
        );
        sel.dataset.sig = sig;
      }
      sel.value = pages ? turnStyle() : scrollAnim();
      sel.hidden = !pages;
      E.viewport.classList.toggle("scroll-smooth", !pages && scrollAnim() === "smooth");
    }
    // Book turn: a copy of the turning page is laid over the reader and rotated around the spine.
    let sheetCopy = null,
      sheetWatch = null,
      activeSheet = null;
    function pageCopy() {
      if (!sheetWatch && typeof MutationObserver === "function") {
        sheetWatch = new MutationObserver(() => {
          sheetCopy = null;
        });
        sheetWatch.observe(E.surface, { subtree: true, childList: true, attributes: true, characterData: true });
      }
      if (!sheetCopy) {
        sheetCopy = E.surface.cloneNode(true);
        sheetCopy.removeAttribute("id");
        for (const n of sheetCopy.querySelectorAll("[id]")) n.removeAttribute("id");
      }
      return sheetCopy;
    }
    function flipTo(left, dir, fromLeft) {
      const el = E.viewport,
        host = el.parentNode;
      if (!host) return 0;
      activeSheet?.();
      const from = Number.isFinite(fromLeft) ? fromLeft : el.scrollLeft,
        r = el.getBoundingClientRect(),
        h = host.getBoundingClientRect(),
        W = r.width,
        dur = 680,
        next = dir === "next";
      const pos = {
        left: r.left - h.left + host.scrollLeft + "px",
        top: r.top - h.top + host.scrollTop + "px",
        height: r.height + "px",
      };
      const layer = (cls, copy, at) => {
        const box = document.createElement("div");
        box.className = cls;
        box.setAttribute("aria-hidden", "true");
        Object.assign(box.style, pos, { width: W + "px" });
        const page = el.cloneNode(false);
        page.removeAttribute("id");
        page.classList.remove("turning", "turn-book");
        Object.assign(page.style, { width: W + "px", height: r.height + "px", margin: "0" });
        page.style.overflow = "hidden";
        box.style.background = page.style.background = getComputedStyle(el).backgroundColor;
        copy.style.transform = `translateX(${-at}px)`;
        page.appendChild(copy);
        box.appendChild(page);
        host.appendChild(box);
        return box;
      };
      // Flat page fold (works the same on iOS Safari): the turning page is clipped at the fold line while its back (the flap)
      // folds over towards the spine. Next folds the current page away; previous unfolds the previous page back over a still copy.
      el.classList.add("turning");
      const base = next ? null : layer("epub-turn-sheet epub-turn-base", pageCopy().cloneNode(true), from);
      const sheet = layer("epub-turn-sheet", pageCopy(), next ? from : left);
      const flap = document.createElement("div");
      flap.className = "epub-turn-flap";
      flap.setAttribute("aria-hidden", "true");
      Object.assign(flap.style, pos);
      const fold = document.createElement("div");
      fold.className = "epub-turn-fold";
      fold.setAttribute("aria-hidden", "true");
      Object.assign(fold.style, pos);
      flap.style.setProperty("--reader-bg", getComputedStyle(el).getPropertyValue("--reader-bg"));
      host.append(fold, flap);
      el.scrollLeft = left;
      const x0 = parseFloat(pos.left),
        ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
        start = performance.now();
      let frame = 0;
      const paint = (t) => {
        const d = W * ease(next ? t : 1 - t),
          f = W - d,
          fl = Math.max(0, W - 2 * d);
        const clip = `inset(0 ${d}px 0 0)`;
        sheet.style.clipPath = clip;
        sheet.style.webkitClipPath = clip;
        flap.style.left = x0 + fl + "px";
        flap.style.width = Math.max(0, f - fl) + "px";
        flap.style.opacity = d > 1 && f > 1 ? "1" : "0";
        fold.style.left = x0 + f + "px";
        fold.style.width = Math.min(d, 48) + "px";
        fold.style.opacity = d > 1 && f > 1 ? "1" : "0";
      };
      const done = () => {
        cancelAnimationFrame(frame);
        sheet.remove();
        base?.remove();
        flap.remove();
        fold.remove();
        el.classList.remove("turning");
        if (activeSheet === done) activeSheet = null;
      };
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur);
        paint(t);
        if (t < 1) frame = requestAnimationFrame(step);
        else done();
      };
      paint(0);
      frame = requestAnimationFrame(step);
      activeSheet = done;
      return dur;
    }
    function reducedMotion() {
      try {
        return matchMedia("(prefers-reduced-motion: reduce)").matches;
      } catch (_) {
        return false;
      }
    }
    function stopSliding() {
      cancelAnimationFrame(turnFrame);
    }
    return Object.freeze({
      slideTo,
      stopSliding,
      flipTo,
      turnStyle,
      setTurnStyle,
      setAnimation,
      syncAnimSelect,
      reducedMotion,
    });
  }
  NS.PageTurning = Object.freeze({ create });
})(globalThis);
