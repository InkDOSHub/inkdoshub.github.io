// Reads the records of a WMF drawing (16-bit Windows).
(function (global) {
  "use strict";
  // EMF / WMF -> SVG for pictures embedded in legacy presentations (charts, equations and OLE previews are stored as
  // metafiles). Covers the GDI drawing subset Office previews use: pens, brushes, fonts, world/window mapping, lines,
  // polygons, Béziers, rectangles, ellipses, paths, text and DIB bitmaps. Unknown records are skipped; EMF+ comments are
  // ignored because dual EMF files carry the GDI fallback. Returns an SVG string or null.
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { bmpDataUrl, dibFromPacked } = NS.MetafileBitmap;
  const { Canvas, MAX_RECORDS, rgb, svg } = NS.MetafileCanvas;

  function wmf(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      len = bytes.length;
    let p = 0,
      bbox = null;
    const i16 = (o) => dv.getInt16(o, true),
      u16 = (o) => dv.getUint16(o, true),
      u32 = (o) => dv.getUint32(o, true);
    if (len >= 22 && u32(0) === 0x9ac6cdd7) {
      bbox = [i16(6), i16(8), i16(10), i16(12)];
      p = 22;
    }
    if (p + 18 > len) return null;
    const hdrWords = u16(p + 2);
    if (hdrWords !== 9) return null;
    p += 18;
    const cv = Canvas(),
      objs = [];
    let n = 0,
      win = null;
    const add = (ob) => {
      let i = 0;
      while (objs[i]) i++;
      objs[i] = ob;
    };
    const pts = (o, c) => {
      const a = [];
      for (let i = 0; i < c && o + i * 4 + 4 <= len; i++) a.push([i16(o + i * 4), i16(o + i * 4 + 2)]);
      return a;
    };
    while (p + 6 <= len && n++ < MAX_RECORDS) {
      const words = u32(p),
        fn = u16(p + 4),
        size = words * 2;
      if (size < 6 || p + size > len) break;
      const o = p + 6,
        s = cv.st;
      switch (fn) {
        case 0x0000:
          p = len;
          continue;
        case 0x020b:
          win = win || {};
          win.org = [i16(o + 2), i16(o)];
          break;
        case 0x020c:
          win = win || {};
          win.ex = [i16(o + 2), i16(o)];
          break;
        case 0x001e:
          cv.save();
          break;
        case 0x0127:
          cv.restore();
          break;
        case 0x0106:
          s.fillRule = u16(o) === 2 ? "nonzero" : "evenodd";
          break;
        case 0x0209:
          s.textColor = rgb(u32(o));
          break;
        case 0x012e:
          s.textAlign = u16(o);
          break;
        case 0x02fa:
          add({ k: "pen", v: { color: rgb(u32(o + 6)), width: Math.max(1, i16(o + 2)), none: (u16(o) & 15) === 5 } });
          break;
        case 0x02fc:
          add({ k: "brush", v: { color: rgb(u32(o + 2)), none: u16(o) === 1 } });
          break;
        case 0x02fb: {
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
          break;
        }
        case 0x00f7:
        case 0x0142:
        case 0x06ff:
          add({ k: "other", v: null });
          break;
        case 0x012d: {
          const ob = objs[u16(o)];
          if (ob && ob.k !== "other") s[ob.k] = JSON.parse(JSON.stringify(ob.v));
          break;
        }
        case 0x01f0:
          objs[u16(o)] = undefined;
          break;
        case 0x0214:
          cv.moveTo(i16(o + 2), i16(o));
          break;
        case 0x0213:
          cv.lineTo(i16(o + 2), i16(o));
          break;
        case 0x041b:
          cv.rect(i16(o + 6), i16(o + 4), i16(o + 2), i16(o));
          break;
        case 0x061c:
          cv.rect(i16(o + 10), i16(o + 8), i16(o + 6), i16(o + 4), i16(o + 2) / 2, i16(o) / 2);
          break;
        case 0x0418:
          cv.ellipse(i16(o + 6), i16(o + 4), i16(o + 2), i16(o));
          break;
        case 0x0324:
          cv.poly(pts(o + 2, u16(o)), true);
          break;
        case 0x0325:
          cv.poly(pts(o + 2, u16(o)), false, "stroke");
          break;
        case 0x0538: {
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
          break;
        }
        case 0x0521: {
          const c = u16(o);
          let str = "";
          for (let i = 0; i < c; i++) str += String.fromCharCode(bytes[o + 2 + i]);
          const q = o + 2 + c + (c & 1);
          cv.text(i16(q + 2), i16(q), str);
          break;
        }
        case 0x0a32: {
          const y = i16(o),
            x = i16(o + 2),
            c = u16(o + 4),
            opt = u16(o + 6);
          let q = o + 8 + (opt & 6 ? 8 : 0),
            str = "";
          for (let i = 0; i < c && q + i < p + size; i++) str += String.fromCharCode(bytes[q + i]);
          cv.text(x, y, str);
          break;
        }
        case 0x0f43: {
          const yd = i16(o + 18),
            xd = i16(o + 20),
            hd = i16(o + 14),
            wd = i16(o + 16);
          cv.image(xd, yd, wd, hd, bmpDataUrl(dibFromPacked(bytes.subarray(o + 22, p + size))));
          break;
        }
        case 0x0b41: {
          const yd = i16(o + 16),
            xd = i16(o + 18),
            hd = i16(o + 12),
            wd = i16(o + 14);
          if (size > 26) cv.image(xd, yd, wd, hd, bmpDataUrl(dibFromPacked(bytes.subarray(o + 20, p + size))));
          break;
        }
        case 0x0940: {
          const yd = i16(o + 12),
            xd = i16(o + 14),
            hd = i16(o + 8),
            wd = i16(o + 10);
          if (size > 22) cv.image(xd, yd, wd, hd, bmpDataUrl(dibFromPacked(bytes.subarray(o + 16, p + size))));
          break;
        }
      }
      p += size;
    }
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
