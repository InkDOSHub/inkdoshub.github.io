// Reads the records of an EMF drawing (32-bit Windows).
(function (global) {
  "use strict";
  // EMF / WMF -> SVG for pictures embedded in legacy presentations (charts, equations and OLE previews are stored as
  // metafiles). Covers the GDI drawing subset Office previews use: pens, brushes, fonts, world/window mapping, lines,
  // polygons, Béziers, rectangles, ellipses, paths, text and DIB bitmaps. Unknown records are skipped; EMF+ comments are
  // ignored because dual EMF files carry the GDI fallback. Returns an SVG string or null.
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { bmpDataUrl, dibToBmp } = NS.MetafileBitmap;
  const { Canvas, MAX_RECORDS, rgb, svg } = NS.MetafileCanvas;

  function emf(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      len = bytes.length;
    if (len < 88 || dv.getUint32(0, true) !== 1 || dv.getUint32(40, true) !== 0x464d4520) return null;
    const i32 = (o) => dv.getInt32(o, true),
      u32 = (o) => dv.getUint32(o, true),
      i16 = (o) => dv.getInt16(o, true),
      f32 = (o) => dv.getFloat32(o, true);
    const bounds = [i32(8), i32(12), i32(16), i32(20)],
      cv = Canvas(),
      objs = [];
    let p = 0,
      n = 0,
      viewBox = null;
    const stock = (ih) => {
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
    };
    const pts16 = (o, c) => {
        const a = [];
        for (let i = 0; i < c && o + i * 4 + 4 <= len; i++) a.push([i16(o + i * 4), i16(o + i * 4 + 2)]);
        return a;
      },
      pts32 = (o, c) => {
        const a = [];
        for (let i = 0; i < c && o + i * 8 + 8 <= len; i++) a.push([i32(o + i * 8), i32(o + i * 8 + 4)]);
        return a;
      };
    const dib = (rec, offBmi, cbBmi, offBits, cbBits) => {
      if (!cbBmi || rec + offBmi + cbBmi > len || rec + offBits + cbBits > len) return null;
      return bmpDataUrl(
        dibToBmp(
          bytes.subarray(rec + offBmi, rec + offBmi + cbBmi),
          bytes.subarray(rec + offBits, rec + offBits + cbBits),
        ),
      );
    };
    while (p + 8 <= len && n++ < MAX_RECORDS) {
      const type = u32(p),
        size = u32(p + 4);
      if (size < 8 || p + size > len) break;
      const o = p + 8,
        s = cv.st;
      switch (type) {
        case 9:
          s.win = s.win || {};
          s.win.ex = [i32(o), i32(o + 4)];
          break;
        case 10:
          s.win = s.win || {};
          s.win.org = [i32(o), i32(o + 4)];
          break;
        case 11:
          s.vp = s.vp || {};
          s.vp.ex = [i32(o), i32(o + 4)];
          break;
        case 12:
          s.vp = s.vp || {};
          s.vp.org = [i32(o), i32(o + 4)];
          break;
        case 35:
          s.xf = [f32(o), f32(o + 4), f32(o + 8), f32(o + 12), f32(o + 16), f32(o + 20)];
          break;
        case 36: {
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
          break;
        }
        case 33:
          cv.save();
          break;
        case 34:
          cv.restore();
          break;
        case 19:
          s.fillRule = u32(o) === 2 ? "nonzero" : "evenodd";
          break;
        case 24:
          s.textColor = rgb(u32(o));
          break;
        case 22:
          s.textAlign = u32(o);
          break;
        case 38:
          objs[u32(o)] = {
            k: "pen",
            v: { color: rgb(u32(o + 16)), width: Math.max(1, i32(o + 8)), none: (u32(o + 4) & 15) === 5 },
          };
          break;
        case 95:
          objs[u32(o)] = {
            k: "pen",
            v: { color: rgb(u32(o + 32)), width: Math.max(1, u32(o + 24)), none: (u32(o + 20) & 15) === 5 },
          };
          break;
        case 39:
          objs[u32(o)] = { k: "brush", v: { color: rgb(u32(o + 8)), none: u32(o + 4) === 1 } };
          break;
        case 82: {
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
          break;
        }
        case 37: {
          const ih = u32(o);
          if (ih & 0x80000000) stock(ih);
          else {
            const ob = objs[ih];
            if (ob) s[ob.k] = JSON.parse(JSON.stringify(ob.v));
          }
          break;
        }
        case 40:
          delete objs[u32(o)];
          break;
        case 27:
          cv.moveTo(i32(o), i32(o + 4));
          break;
        case 54:
          cv.lineTo(i32(o), i32(o + 4));
          break;
        case 43:
          cv.rect(i32(o), i32(o + 4), i32(o + 8), i32(o + 12));
          break;
        case 44:
          cv.rect(i32(o), i32(o + 4), i32(o + 8), i32(o + 12), i32(o + 16) / 2, i32(o + 20) / 2);
          break;
        case 42:
          cv.ellipse(i32(o), i32(o + 4), i32(o + 8), i32(o + 12));
          break;
        case 3:
          cv.poly(pts32(o + 20, u32(o + 16)), true);
          break;
        case 4:
          cv.poly(pts32(o + 20, u32(o + 16)), false, "stroke");
          break;
        case 86:
          cv.poly(pts16(o + 20, u32(o + 16)), true);
          break;
        case 87:
          cv.poly(pts16(o + 20, u32(o + 16)), false, "stroke");
          break;
        case 89: {
          const a = pts16(o + 20, u32(o + 16));
          cv.poly([s.cur, ...a], false, "stroke");
          if (a.length) s.cur = a[a.length - 1];
          break;
        }
        case 85: {
          const a = pts16(o + 20, u32(o + 16));
          cv.bezier(a.slice(1), a[0]);
          break;
        }
        case 88: {
          const a = pts16(o + 20, u32(o + 16));
          cv.bezier(a, s.cur);
          if (a.length) s.cur = a[a.length - 1];
          break;
        }
        case 90:
        case 91: {
          const np = u32(o + 16),
            counts = [];
          for (let i = 0; i < np; i++) counts.push(u32(o + 24 + i * 4));
          let q = o + 24 + np * 4;
          const closed = type === 91;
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
          break;
        }
        case 59:
          cv.beginPath();
          break;
        case 60:
          cv.endPath();
          break;
        case 61:
          cv.closeFigure();
          break;
        case 62:
          cv.drawPath("fill");
          break;
        case 63:
          cv.drawPath("both");
          break;
        case 64:
          cv.drawPath("stroke");
          break;
        case 84: {
          const x = i32(o + 28),
            y = i32(o + 32),
            nc = u32(o + 36),
            off = u32(o + 40);
          let str = "";
          for (let i = 0; i < nc && p + off + i * 2 + 2 <= len; i++)
            str += String.fromCharCode(dv.getUint16(p + off + i * 2, true));
          cv.text(x, y, str.replace(/\u0000/g, ""));
          break;
        }
        case 81: {
          const x = i32(o + 16),
            y = i32(o + 20),
            url = dib(p, u32(o + 40), u32(o + 44), u32(o + 48), u32(o + 52));
          cv.image(x, y, i32(o + 64), i32(o + 68), url);
          break;
        }
        case 77: {
          const x = i32(o + 16),
            y = i32(o + 20),
            w = i32(o + 24),
            h = i32(o + 28),
            url = dib(p, u32(o + 76), u32(o + 80), u32(o + 84), u32(o + 88));
          cv.image(x, y, w, h, url);
          break;
        }
        case 76: {
          const x = i32(o + 16),
            y = i32(o + 20),
            w = i32(o + 24),
            h = i32(o + 28),
            url = dib(p, u32(o + 76), u32(o + 80), u32(o + 84), u32(o + 88));
          if (url) cv.image(x, y, w, h, url);
          break;
        }
        case 14:
          p = len;
          continue;
      }
      p += size;
    }
    // The picture shows the device bounds; with window and viewport mapping (anisotropic/isotropic modes) bring them back to
    // logical units, otherwise use the window, otherwise the bounds as they are.
    const s = cv.st,
      wo = (s.win && s.win.org) || [0, 0],
      vo = (s.vp && s.vp.org) || [0, 0],
      we = s.win && s.win.ex,
      ve = s.vp && s.vp.ex;
    if (we && ve && ve[0] && ve[1]) {
      const L = (d, i) => ((d - vo[i]) * we[i]) / ve[i] + wo[i],
        x0 = L(bounds[0], 0),
        y0 = L(bounds[1], 1),
        x1 = L(bounds[2], 0),
        y1 = L(bounds[3], 1);
      viewBox = [Math.min(x0, x1), Math.min(y0, y1), Math.max(1, Math.abs(x1 - x0)), Math.max(1, Math.abs(y1 - y0))];
    } else if (we && we[0] && we[1]) viewBox = [wo[0], wo[1], we[0], we[1]];
    else viewBox = [bounds[0], bounds[1], Math.max(1, bounds[2] - bounds[0]), Math.max(1, bounds[3] - bounds[1])];
    return cv.items.length ? svg(cv.items, viewBox) : null;
  }

  NS.MetafileEmf = Object.freeze({ emf });
})(globalThis);
