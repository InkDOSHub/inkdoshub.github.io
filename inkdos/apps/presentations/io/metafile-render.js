// Turns the old Windows drawings (EMF and WMF) of a presentation into SVG.
(function (global) {
  "use strict";
  // EMF / WMF -> SVG for pictures embedded in legacy presentations (charts, equations and OLE previews are stored as
  // metafiles). Covers the GDI drawing subset Office previews use: pens, brushes, fonts, world/window mapping, lines,
  // polygons, Béziers, rectangles, ellipses, paths, text and DIB bitmaps. Unknown records are skipped; EMF+ comments are
  // ignored because dual EMF files carry the GDI fallback. Returns an SVG string or null.
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { b64, dibFromPacked, bmpDataUrl } = NS.MetafileBitmap;
  const { emf } = NS.MetafileEmf;
  const { wmf } = NS.MetafileWmf;
  function toSvg(bytes, kind) {
    try {
      return kind === "emf" ? emf(bytes) : kind === "wmf" ? wmf(bytes) : null;
    } catch (_) {
      return null;
    }
  }
  function svgDataUrl(svgText) {
    return "data:image/svg+xml;base64," + b64(new TextEncoder().encode(svgText));
  }
  NS.MetafileRender = Object.freeze({ toSvg, svgDataUrl, dibFromPacked, bmpDataUrl });
})(globalThis);
