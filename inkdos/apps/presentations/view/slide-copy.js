// The slide of the show is a copy of the slide as the editor draws it, with the text adjusted for .ppt files.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const $ = (id) => document.getElementById(id);

  // The slide is drawn in the editor and copied; then the editor goes back to the slide it was on.
  function slideForShow(slide, { session, selection, surface, fitText }) {
    const canvas = $("slideCanvas"),
      back = session.currentSlide?.id;
    if (!canvas || !slide || !session.setCurrentById(slide.id)) return null;
    try {
      selection.clear();
      surface.render();
      fitText();
      const copy = canvas.cloneNode(true);
      copy.removeAttribute("id");
      copy.style.transform = "none";
      copy.style.boxShadow = "none";
      copy.style.left = "0";
      copy.style.top = "0";
      copy.querySelectorAll("[contenteditable]").forEach((e) => e.setAttribute("contenteditable", "false"));
      copy.querySelectorAll(".ppt-p1-object-overlay,.ppt-p1-handle").forEach((e) => e.remove());
      copy.querySelectorAll("[id]").forEach((e) => {
        if (!e.closest("svg")) e.removeAttribute("id");
      });
      return copy;
    } finally {
      if (back) session.setCurrentById(back);
      surface.render();
      fitText();
    }
  }

  NS.slideForShow = slideForShow;
})(globalThis);
