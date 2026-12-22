// Reads the records of a WMF drawing (16-bit Windows).
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { bmpDataUrl, dibFromPacked } = NS.MetafileBitmap;
  const { Canvas, MAX_RECORDS, rgb, svg } = NS.MetafileCanvas;

  const END_OF_FILE = 0;
  // Palettes, patterns and regions are not drawn, but they take a number.
  const otherObject = ({ add }) => add({ k: "other", v: null });
  // What each type of record does. reader: see wmfReader; o: where the data of the record starts; s: the state of the drawing
  // surface; p and size: where the record starts and its length.
  const RECORDS = {
    // SetWindowOrg
    0x020b: (reader, o) => {
      reader.win = reader.win || {};
      reader.win.org = [reader.i16(o + 2), reader.i16(o)];
    },
    // SetWindowExt
    0x020c: (reader, o) => {
      reader.win = reader.win || {};
      reader.win.ex = [reader.i16(o + 2), reader.i16(o)];
    },
    // SaveDC
    0x001e: ({ cv }) => {
      cv.save();
    },
    // RestoreDC
    0x0127: ({ cv }) => {
      cv.restore();
    },
    // SetPolyFillMode
    0x0106: ({ u16 }, o, s) => {
      s.fillRule = u16(o) === 2 ? "nonzero" : "evenodd";
    },
    // SetTextColor
    0x0209: ({ u32 }, o, s) => {
      s.textColor = rgb(u32(o));
    },
    // SetTextAlign
    0x012e: ({ u16 }, o, s) => {
      s.textAlign = u16(o);
    },
    // CreatePenIndirect
    0x02fa: ({ u32, i16, u16, add }, o) => {
      add({ k: "pen", v: { color: rgb(u32(o + 6)), width: Math.max(1, i16(o + 2)), none: (u16(o) & 15) === 5 } });
    },
    // CreateBrushIndirect
    0x02fc: ({ u32, u16, add }, o) => {
      add({ k: "brush", v: { color: rgb(u32(o + 2)), none: u16(o) === 1 } });
    },
    // CreateFontIndirect
    0x02fb: ({ i16, bytes, add }, o, s, p, size) => {
      let face = "";
      for (let i = 0; i < 32 && o + 18 + i < p + size; i++) {
        const c = bytes[o + 18 + i];
        if (!c) break;
        face += String.fromCharCode(c);
      }
      add({
        k: "font",
        v: {
          size: Math.abs(i16(o)) || 12,
          family: face || "Arial",
          weight: i16(o + 8) || 400,
          italic: !!bytes[o + 10],
          underline: !!bytes[o + 11],
          angle: i16(o + 4) / 10,
        },
      });
    },
    // CreatePalette
    0x00f7: otherObject,
    // DibCreatePatternBrush
    0x0142: otherObject,
    // CreateRegion
    0x06ff: otherObject,
    // SelectObject
    0x012d: ({ u16, objs }, o, s) => {
      const ob = objs[u16(o)];
      if (ob && ob.k !== "other") s[ob.k] = JSON.parse(JSON.stringify(ob.v));
    },
    // DeleteObject
    0x01f0: ({ u16, objs }, o) => {
      objs[u16(o)] = undefined;
    },
    // MoveTo
    0x0214: ({ i16, cv }, o) => {
      cv.moveTo(i16(o + 2), i16(o));
    },
    // LineTo
    0x0213: ({ i16, cv }, o) => {
      cv.lineTo(i16(o + 2), i16(o));
    },
    // Rectangle
    0x041b: ({ i16, cv }, o) => {
      cv.rect(i16(o + 6), i16(o + 4), i16(o + 2), i16(o));
    },
    // RoundRect
    0x061c: ({ i16, cv }, o) => {
      cv.rect(i16(o + 10), i16(o + 8), i16(o + 6), i16(o + 4), i16(o + 2) / 2, i16(o) / 2);
    },
    // Ellipse
    0x0418: ({ i16, cv }, o) => {
      cv.ellipse(i16(o + 6), i16(o + 4), i16(o + 2), i16(o));
    },
    // Polygon
    0x0324: ({ u16, cv, pts }, o) => {
      cv.poly(pts(o + 2, u16(o)), true);
    },
    // Polyline
    0x0325: ({ u16, cv, pts }, o) => {
      cv.poly(pts(o + 2, u16(o)), false, "stroke");
    },
    // PolyPolygon
    0x0538: ({ u16, cv, pts }, o) => {
      const np = u16(o),
        counts = [];
      for (let i = 0; i < np; i++) counts.push(u16(o + 2 + i * 2));
      let q = o + 2 + np * 2;
      cv.beginPath();
      for (const c of counts) {
        cv.poly(pts(q, c), true);
        q += c * 4;
      }
      cv.drawPath("both");
    },
    // TextOut
    0x0521: ({ i16, u16, bytes, cv }, o) => {
      const c = u16(o);
      let str = "";
      for (let i = 0; i < c; i++) str += String.fromCharCode(bytes[o + 2 + i]);
      const q = o + 2 + c + (c & 1);
      cv.text(i16(q + 2), i16(q), str);
    },
    // ExtTextOut
    0x0a32: ({ i16, u16, bytes, cv }, o, s, p, size) => {
      const y = i16(o),
        x = i16(o + 2),
        c = u16(o + 4),
        opt = u16(o + 6);
      let q = o + 8 + (opt & 6 ? 8 : 0),
        str = "";
      for (let i = 0; i < c && q + i < p + size; i++) str += String.fromCharCode(bytes[q + i]);
      cv.text(x, y, str);
    },
    // StretchDIBits
    0x0f43: ({ i16, bytes, cv }, o, s, p, size) => {
      const yd = i16(o + 18),
        xd = i16(o + 20),
        hd = i16(o + 14),
        wd = i16(o + 16);
      cv.image(xd, yd, wd, hd, bmpDataUrl(dibFromPacked(bytes.subarray(o + 22, p + size))));
    },
    // DibStretchBlt
    0x0b41: ({ i16, bytes, cv }, o, s, p, size) => {
      const yd = i16(o + 16),
        xd = i16(o + 18),
        hd = i16(o + 12),
        wd = i16(o + 14);
      if (size > 26) cv.image(xd, yd, wd, hd, bmpDataUrl(dibFromPacked(bytes.subarray(o + 20, p + size))));
    },
    // DibBitBlt
    0x0940: ({ i16, bytes, cv }, o, s, p, size) => {
      const yd = i16(o + 12),
        xd = i16(o + 14),
        hd = i16(o + 8),
        wd = i16(o + 10);
      if (size > 22) cv.image(xd, yd, wd, hd, bmpDataUrl(dibFromPacked(bytes.subarray(o + 16, p + size))));
    },
  };
  function wmfReader(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      len = bytes.length,
      objs = [];
    const i16 = (o) => dv.getInt16(o, true),
      u16 = (o) => dv.getUint16(o, true),
      u32 = (o) => dv.getUint32(o, true);
    return {
      bytes,
      len,
      cv: Canvas(),
      objs,
      win: null,
      i16,
      u16,
      u32,
      // a new pen, brush or font takes the first free number
      add(ob) {
        let i = 0;
        while (objs[i]) i++;
        objs[i] = ob;
      },
      pts(o, c) {
        const a = [];
        for (let i = 0; i < c && o + i * 4 + 4 <= len; i++) a.push([i16(o + i * 4), i16(o + i * 4 + 2)]);
        return a;
      },
    };
  }
  function wmf(bytes) {
    const reader = wmfReader(bytes),
      { len, cv, i16, u16, u32 } = reader;
    let p = 0,
      bbox = null;
    if (len >= 22 && u32(0) === 0x9ac6cdd7) {
      bbox = [i16(6), i16(8), i16(10), i16(12)];
      p = 22;
    }
    if (p + 18 > len) return null;
    const hdrWords = u16(p + 2);
    if (hdrWords !== 9) return null;
    p += 18;
    let n = 0;
    while (p + 6 <= len && n++ < MAX_RECORDS) {
      const words = u32(p),
        fn = u16(p + 4),
        size = words * 2;
      if (size < 6 || p + size > len) break;
      if (fn === END_OF_FILE) break;
      if (RECORDS[fn]) RECORDS[fn](reader, p + 6, cv.st, p, size);
      p += size;
    }
    const win = reader.win;
    const vb =
      win && win.ex && win.ex[0] && win.ex[1]
        ? [(win.org || [0, 0])[0], (win.org || [0, 0])[1], win.ex[0], win.ex[1]]
        : bbox
          ? [bbox[0], bbox[1], Math.max(1, bbox[2] - bbox[0]), Math.max(1, bbox[3] - bbox[1])]
          : null;
    return cv.items.length && vb ? svg(cv.items, vb) : null;
  }

  NS.MetafileWmf = Object.freeze({ wmf });
})(globalThis);
