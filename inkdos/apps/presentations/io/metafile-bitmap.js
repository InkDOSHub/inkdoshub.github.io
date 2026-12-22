// Bitmaps inside old Windows drawings, given as BMP files.
(function (global) {
  "use strict";
  // EMF / WMF -> SVG for pictures embedded in legacy presentations (charts, equations and OLE previews are stored as
  // metafiles). Covers the GDI drawing subset Office previews use: pens, brushes, fonts, world/window mapping, lines,
  // polygons, Béziers, rectangles, ellipses, paths, text and DIB bitmaps. Unknown records are skipped; EMF+ comments are
  // ignored because dual EMF files carry the GDI fallback. Returns an SVG string or null.
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});

  function b64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  // DIB (BITMAPINFO + bits) -> BMP file bytes, which browsers display natively.
  function dibToBmp(bmi, bits) {
    const hdr = bmi.length >= 4 ? new DataView(bmi.buffer, bmi.byteOffset, bmi.byteLength).getUint32(0, true) : 40;
    const total = 14 + bmi.length + bits.length,
      out = new Uint8Array(total),
      dv = new DataView(out.buffer);
    out[0] = 0x42;
    out[1] = 0x4d;
    dv.setUint32(2, total, true);
    dv.setUint32(10, 14 + bmi.length, true);
    out.set(bmi, 14);
    out.set(bits, 14 + bmi.length);
    return hdr ? out : null;
  }
  function dibFromPacked(bytes) {
    if (bytes.length < 40) return null;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      size = dv.getUint32(0, true);
    if (size < 12 || size > 124) return null;
    const bpp = size === 12 ? dv.getUint16(10, true) : dv.getUint16(14, true),
      clr = size >= 40 ? dv.getUint32(32, true) : 0,
      comp = size >= 40 ? dv.getUint32(16, true) : 0,
      masks = comp === 3 && size === 40 ? 12 : 0,
      pal = bpp <= 8 ? (clr || 1 << bpp) * (size === 12 ? 3 : 4) : 0,
      head = size + masks + pal;
    if (head > bytes.length) return null;
    return dibToBmp(bytes.subarray(0, head), bytes.subarray(head));
  }
  function bmpDataUrl(bmp) {
    return bmp ? "data:image/bmp;base64," + b64(bmp) : null;
  }

  NS.MetafileBitmap = Object.freeze({ bmpDataUrl, dibToBmp, dibFromPacked, b64 });
})(globalThis);
