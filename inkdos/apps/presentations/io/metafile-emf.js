// Reads the records of an EMF drawing (32-bit Windows).
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { bmpDataUrl, dibToBmp } = NS.MetafileBitmap;
  const { Canvas, MAX_RECORDS, rgb, svg } = NS.MetafileCanvas;

  // PolyPolyline16 and PolyPolygon16: several lines or shapes in one record
  function manyPolygons({ u32, cv, pts16 }, o, closed) {
    const np = u32(o + 16),
      counts = [];
    for (let i = 0; i < np; i++) counts.push(u32(o + 24 + i * 4));
    let q = o + 24 + np * 4;
    if (closed && np > 1) {
      cv.beginPath();
      for (const c of counts) {
        const a = pts16(q, c);
        cv.poly(a, true);
        q += c * 4;
      }
      cv.drawPath("both");
    } else
      for (const c of counts) {
        cv.poly(pts16(q, c), closed, closed ? null : "stroke");
        q += c * 4;
      }
  }
  const END_OF_FILE = 14;
  // What each type of record does. reader: see emfReader; o: where the data of the record starts; s: the state of the drawing
  // surface; p: where the record starts.
  const RECORDS = {
    // SetWindowExtEx
    9: ({ i32 }, o, s) => {
      s.win = s.win || {};
      s.win.ex = [i32(o), i32(o + 4)];
    },
    // SetWindowOrgEx
    10: ({ i32 }, o, s) => {
      s.win = s.win || {};
      s.win.org = [i32(o), i32(o + 4)];
    },
    // SetViewportExtEx
    11: ({ i32 }, o, s) => {
      s.vp = s.vp || {};
      s.vp.ex = [i32(o), i32(o + 4)];
    },
    // SetViewportOrgEx
    12: ({ i32 }, o, s) => {
      s.vp = s.vp || {};
      s.vp.org = [i32(o), i32(o + 4)];
    },
    // SetWorldTransform
    35: ({ f32 }, o, s) => {
      s.xf = [f32(o), f32(o + 4), f32(o + 8), f32(o + 12), f32(o + 16), f32(o + 20)];
    },
    // ModifyWorldTransform
    36: ({ u32, f32 }, o, s) => {
      const m = [f32(o), f32(o + 4), f32(o + 8), f32(o + 12), f32(o + 16), f32(o + 20)],
        mode = u32(o + 24),
        a = s.xf;
      if (mode === 1) s.xf = [1, 0, 0, 1, 0, 0];
      else if (mode === 2)
        s.xf = [
          m[0] * a[0] + m[1] * a[2],
          m[0] * a[1] + m[1] * a[3],
          m[2] * a[0] + m[3] * a[2],
          m[2] * a[1] + m[3] * a[3],
          m[4] * a[0] + m[5] * a[2] + a[4],
          m[4] * a[1] + m[5] * a[3] + a[5],
        ];
      else if (mode === 3)
        s.xf = [
          a[0] * m[0] + a[1] * m[2],
          a[0] * m[1] + a[1] * m[3],
          a[2] * m[0] + a[3] * m[2],
          a[2] * m[1] + a[3] * m[3],
          a[4] * m[0] + a[5] * m[2] + m[4],
          a[4] * m[1] + a[5] * m[3] + m[5],
        ];
      else if (mode === 4) s.xf = m;
    },
    // SaveDC
    33: ({ cv }) => {
      cv.save();
    },
    // RestoreDC
    34: ({ cv }) => {
      cv.restore();
    },
    // SetPolyFillMode
    19: ({ u32 }, o, s) => {
      s.fillRule = u32(o) === 2 ? "nonzero" : "evenodd";
    },
    // SetTextColor
    24: ({ u32 }, o, s) => {
      s.textColor = rgb(u32(o));
    },
    // SetTextAlign
    22: ({ u32 }, o, s) => {
      s.textAlign = u32(o);
    },
    // CreatePen
    38: ({ i32, u32, objs }, o) => {
      objs[u32(o)] = {
        k: "pen",
        v: { color: rgb(u32(o + 16)), width: Math.max(1, i32(o + 8)), none: (u32(o + 4) & 15) === 5 },
      };
    },
    // ExtCreatePen
    95: ({ u32, objs }, o) => {
      objs[u32(o)] = {
        k: "pen",
        v: { color: rgb(u32(o + 32)), width: Math.max(1, u32(o + 24)), none: (u32(o + 20) & 15) === 5 },
      };
    },
    // CreateBrushIndirect
    39: ({ u32, objs }, o) => {
      objs[u32(o)] = { k: "brush", v: { color: rgb(u32(o + 8)), none: u32(o + 4) === 1 } };
    },
    // ExtCreateFontIndirectW
    82: ({ i32, u32, dv, bytes, objs }, o) => {
      const face = [];
      for (let i = 0; i < 32; i++) {
        const c = dv.getUint16(o + 32 + i * 2, true);
        if (!c) break;
        face.push(c);
      }
      objs[u32(o)] = {
        k: "font",
        v: {
          size: Math.abs(i32(o + 4)) || 12,
          family: String.fromCharCode(...face) || "Arial",
          weight: i32(o + 20) || 400,
          italic: !!bytes[o + 24],
          underline: !!bytes[o + 25],
          angle: i32(o + 12) / 10,
        },
      };
    },
    // SelectObject
    37: ({ u32, objs, stock }, o, s) => {
      const ih = u32(o);
      if (ih & 0x80000000) stock(ih);
      else {
        const ob = objs[ih];
        if (ob) s[ob.k] = JSON.parse(JSON.stringify(ob.v));
      }
    },
    // DeleteObject
    40: ({ u32, objs }, o) => {
      delete objs[u32(o)];
    },
    // MoveToEx
    27: ({ i32, cv }, o) => {
      cv.moveTo(i32(o), i32(o + 4));
    },
    // LineTo
    54: ({ i32, cv }, o) => {
      cv.lineTo(i32(o), i32(o + 4));
    },
    // Rectangle
    43: ({ i32, cv }, o) => {
      cv.rect(i32(o), i32(o + 4), i32(o + 8), i32(o + 12));
    },
    // RoundRect
    44: ({ i32, cv }, o) => {
      cv.rect(i32(o), i32(o + 4), i32(o + 8), i32(o + 12), i32(o + 16) / 2, i32(o + 20) / 2);
    },
    // Ellipse
    42: ({ i32, cv }, o) => {
      cv.ellipse(i32(o), i32(o + 4), i32(o + 8), i32(o + 12));
    },
    // Polygon
    3: ({ u32, cv, pts32 }, o) => {
      cv.poly(pts32(o + 20, u32(o + 16)), true);
    },
    // Polyline
    4: ({ u32, cv, pts32 }, o) => {
      cv.poly(pts32(o + 20, u32(o + 16)), false, "stroke");
    },
    // Polygon16
    86: ({ u32, cv, pts16 }, o) => {
      cv.poly(pts16(o + 20, u32(o + 16)), true);
    },
    // Polyline16
    87: ({ u32, cv, pts16 }, o) => {
      cv.poly(pts16(o + 20, u32(o + 16)), false, "stroke");
    },
    // PolylineTo16
    89: ({ u32, cv, pts16 }, o, s) => {
      const a = pts16(o + 20, u32(o + 16));
      cv.poly([s.cur, ...a], false, "stroke");
      if (a.length) s.cur = a[a.length - 1];
    },
    // PolyBezier16
    85: ({ u32, cv, pts16 }, o) => {
      const a = pts16(o + 20, u32(o + 16));
      cv.bezier(a.slice(1), a[0]);
    },
    // PolyBezierTo16
    88: ({ u32, cv, pts16 }, o, s) => {
      const a = pts16(o + 20, u32(o + 16));
      cv.bezier(a, s.cur);
      if (a.length) s.cur = a[a.length - 1];
    },
    // BeginPath
    59: ({ cv }) => {
      cv.beginPath();
    },
    // EndPath
    60: ({ cv }) => {
      cv.endPath();
    },
    // CloseFigure
    61: ({ cv }) => {
      cv.closeFigure();
    },
    // FillPath
    62: ({ cv }) => {
      cv.drawPath("fill");
    },
    // StrokeAndFillPath
    63: ({ cv }) => {
      cv.drawPath("both");
    },
    // StrokePath
    64: ({ cv }) => {
      cv.drawPath("stroke");
    },
    // ExtTextOutW
    84: ({ i32, u32, dv, len, cv }, o, s, p) => {
      const x = i32(o + 28),
        y = i32(o + 32),
        nc = u32(o + 36),
        off = u32(o + 40);
      let str = "";
      for (let i = 0; i < nc && p + off + i * 2 + 2 <= len; i++)
        str += String.fromCharCode(dv.getUint16(p + off + i * 2, true));
      cv.text(x, y, str.replace(/\u0000/g, ""));
    },
    // StretchDIBits
    81: ({ i32, u32, cv, dib }, o, s, p) => {
      const x = i32(o + 16),
        y = i32(o + 20),
        url = dib(p, u32(o + 40), u32(o + 44), u32(o + 48), u32(o + 52));
      cv.image(x, y, i32(o + 64), i32(o + 68), url);
    },
    // StretchBlt
    77: ({ i32, u32, cv, dib }, o, s, p) => {
      const x = i32(o + 16),
        y = i32(o + 20),
        w = i32(o + 24),
        h = i32(o + 28),
        url = dib(p, u32(o + 76), u32(o + 80), u32(o + 84), u32(o + 88));
      cv.image(x, y, w, h, url);
    },
    // BitBlt
    76: ({ i32, u32, cv, dib }, o, s, p) => {
      const x = i32(o + 16),
        y = i32(o + 20),
        w = i32(o + 24),
        h = i32(o + 28),
        url = dib(p, u32(o + 76), u32(o + 80), u32(o + 84), u32(o + 88));
      if (url) cv.image(x, y, w, h, url);
    },
    // PolyPolyline16
    90: (reader, o) => {
      manyPolygons(reader, o, false);
    },
    // PolyPolygon16
    91: (reader, o) => {
      manyPolygons(reader, o, true);
    },
  };
  // Reads the numbers and lists of the file, and keeps the surface and the pens, brushes and fonts made so far.
  function emfReader(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      len = bytes.length,
      cv = Canvas();
    const i32 = (o) => dv.getInt32(o, true),
      u32 = (o) => dv.getUint32(o, true),
      i16 = (o) => dv.getInt16(o, true),
      f32 = (o) => dv.getFloat32(o, true);
    return {
      bytes,
      dv,
      len,
      cv,
      objs: [],
      i32,
      u32,
      i16,
      f32,
      // the ready-made pens and brushes of Windows
      stock(ih) {
        const k = ih & 0x7fffffff,
          s = cv.st;
        if (k === 0) s.brush = { color: "#ffffff", none: false };
        else if (k === 1) s.brush = { color: "#c0c0c0", none: false };
        else if (k === 2) s.brush = { color: "#808080", none: false };
        else if (k === 3) s.brush = { color: "#404040", none: false };
        else if (k === 4) s.brush = { color: "#000000", none: false };
        else if (k === 5) s.brush = { color: "#ffffff", none: true };
        else if (k === 6) s.pen = { color: "#ffffff", width: 1, none: false };
        else if (k === 7) s.pen = { color: "#000000", width: 1, none: false };
        else if (k === 8) s.pen = { color: "#000000", width: 1, none: true };
      },
      pts16(o, c) {
        const a = [];
        for (let i = 0; i < c && o + i * 4 + 4 <= len; i++) a.push([i16(o + i * 4), i16(o + i * 4 + 2)]);
        return a;
      },
      pts32(o, c) {
        const a = [];
        for (let i = 0; i < c && o + i * 8 + 8 <= len; i++) a.push([i32(o + i * 8), i32(o + i * 8 + 4)]);
        return a;
      },
      dib(rec, offBmi, cbBmi, offBits, cbBits) {
        if (!cbBmi || rec + offBmi + cbBmi > len || rec + offBits + cbBits > len) return null;
        return bmpDataUrl(
          dibToBmp(
            bytes.subarray(rec + offBmi, rec + offBmi + cbBmi),
            bytes.subarray(rec + offBits, rec + offBits + cbBits),
          ),
        );
      },
    };
  }
  function emfViewBox(s, bounds) {
    // The picture shows the device bounds; with window and viewport mapping (anisotropic/isotropic modes) bring them back to
    // logical units, otherwise use the window, otherwise the bounds as they are.
    const wo = (s.win && s.win.org) || [0, 0],
      vo = (s.vp && s.vp.org) || [0, 0],
      we = s.win && s.win.ex,
      ve = s.vp && s.vp.ex;
    if (we && ve && ve[0] && ve[1]) {
      const L = (d, i) => ((d - vo[i]) * we[i]) / ve[i] + wo[i],
        x0 = L(bounds[0], 0),
        y0 = L(bounds[1], 1),
        x1 = L(bounds[2], 0),
        y1 = L(bounds[3], 1);
      return [Math.min(x0, x1), Math.min(y0, y1), Math.max(1, Math.abs(x1 - x0)), Math.max(1, Math.abs(y1 - y0))];
    }
    if (we && we[0] && we[1]) return [wo[0], wo[1], we[0], we[1]];
    return [bounds[0], bounds[1], Math.max(1, bounds[2] - bounds[0]), Math.max(1, bounds[3] - bounds[1])];
  }
  function emf(bytes) {
    if (bytes.length < 88) return null;
    const reader = emfReader(bytes),
      { len, cv, u32, i32 } = reader;
    if (u32(0) !== 1 || u32(40) !== 0x464d4520) return null;
    const bounds = [i32(8), i32(12), i32(16), i32(20)];
    let p = 0,
      n = 0;
    while (p + 8 <= len && n++ < MAX_RECORDS) {
      const type = u32(p),
        size = u32(p + 4);
      if (size < 8 || p + size > len) break;
      if (type === END_OF_FILE) break;
      if (RECORDS[type]) RECORDS[type](reader, p + 8, cv.st, p);
      p += size;
    }
    return cv.items.length ? svg(cv.items, emfViewBox(cv.st, bounds)) : null;
  }

  NS.MetafileEmf = Object.freeze({ emf });
})(globalThis);
