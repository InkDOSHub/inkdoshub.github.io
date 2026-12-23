// Shapes of an old PowerPoint file: names of the ready-made shapes, free outlines, guide formulas, colours and the list of
// shapes of a slide with their place.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { u16, u32, i16 } = NS.PptBytes;
  const { diag, reading, ES, toEmu, children } = NS.PptRecords;

  // Complex property data (MS-ODRAW 2.2.9): appended after the fixed entries in property order. Arrays (IMsoArray) carry a 6-byte
  // header (nElems, nElemsAlloc, cbElem) that some writers leave out of the declared size, so their length comes from the header.
  const ARRAY_PROPS = new Set([0x0145, 0x0146, 0x0151, 0x0156, 0x0157, 0x0158]);
  function officeComplex(optRecord) {
    const out = {};
    if (!optRecord) return out;
    const d = optRecord.data,
      count = Math.min(optRecord.opt >>> 4, Math.floor(d.length / 6));
    let c = count * 6;
    for (let i = 0; i < count; i++) {
      const raw = u16(d, i * 6),
        id = raw & 0x3fff,
        len = u32(d, i * 6 + 2);
      if (!(raw & 0x8000)) continue;
      let size = len;
      if (ARRAY_PROPS.has(id) && c + 6 <= d.length) {
        const n = u16(d, c),
          cb = u16(d, c + 4),
          el = cb === 0xfff0 ? 4 : cb;
        size = 6 + n * el;
      }
      if (c + size > d.length) break;
      out[id] = d.subarray(c, c + size);
      c += size;
    }
    return out;
  }
  // Custom geometry (pVertices 0x145 + pSegmentInfo 0x146 within geoLeft/Top/Right/Bottom) as SVG path data.
  // Shape guide formulas (pGuides 0x156, MS-ODRAW MSOSG): vertices and geometry values may reference guide results
  // (0x80000000|index in 32-bit points); parameters may reference adjust values, geometry and other guides.
  function shapeGuides(props, complex, geo) {
    const gb = complex[0x0156],
      adj = (k) => Number(props[0x0147 + k]?.value | 0),
      res = [];
    if (!gb || gb.length < 6) return res;
    const n = u16(gb, 0),
      cb = u16(gb, 4);
    if (cb !== 8) return res;
    const val = (v, calc) => {
        if (!calc) return v;
        v &= 0xffff;
        if (v >= 0x400 && v < 0x480) return res[v - 0x400] ?? 0;
        if (v >= 0x147 && v <= 0x150) return adj(v - 0x147);
        if (v === 0x140) return geo.l;
        if (v === 0x141) return geo.t;
        if (v === 0x142) return geo.r;
        if (v === 0x143) return geo.b;
        if (v === 0x4f8) return (geo.l + geo.r) / 2;
        if (v === 0x4f9) return (geo.t + geo.b) / 2;
        if (v === 0x4fa) return geo.r - geo.l;
        if (v === 0x4fb) return geo.b - geo.t;
        return 0;
      },
      deg = (x) => ((x / 65536) * Math.PI) / 180;
    for (let i = 0; i < n && 6 + i * 8 + 8 <= gb.length; i++) {
      const o = 6 + i * 8,
        op = u16(gb, o),
        f = op & 0x1fff,
        a = val(i16(gb, o + 2), op & 0x2000),
        b = val(i16(gb, o + 4), op & 0x4000),
        c = val(i16(gb, o + 6), op & 0x8000);
      let r = 0;
      switch (f) {
        case 0:
          r = a + b - c;
          break;
        case 1:
          r = c ? (a * b) / c : 0;
          break;
        case 2:
          r = (a + b) / 2;
          break;
        case 3:
          r = Math.abs(a);
          break;
        case 4:
          r = Math.min(a, b);
          break;
        case 5:
          r = Math.max(a, b);
          break;
        case 6:
          r = a > 0 ? b : c;
          break;
        case 7:
          r = Math.sqrt(a * a + b * b + c * c);
          break;
        case 8:
          r = ((Math.atan2(b, a) * 180) / Math.PI) * 65536;
          break;
        case 9:
          r = a * Math.sin(deg(b));
          break;
        case 10:
          r = a * Math.cos(deg(b));
          break;
        case 11:
          r = a * Math.cos(Math.atan2(c, b));
          break;
        case 12:
          r = a * Math.sin(Math.atan2(c, b));
          break;
        case 13:
          r = Math.sqrt(Math.max(0, a));
          break;
        case 14:
          r = a + b * 65536 - c * 65536;
          break;
        case 15:
          r = b ? c * Math.sqrt(Math.max(0, 1 - (a / b) ** 2)) : 0;
          break;
        case 16:
          r = a * Math.tan(deg(b));
          break;
        default:
          r = 0;
      }
      res.push(Number.isFinite(r) ? r : 0);
    }
    return res;
  }
  // Custom geometry (pVertices 0x145 + pSegmentInfo 0x146 within geoLeft/Top/Right/Bottom) as SVG path data.
  function customGeometry(props, complex) {
    const vb = complex[0x0145];
    if (!vb || vb.length < 6) return null;
    const n = u16(vb, 0),
      cb = u16(vb, 4),
      el = cb === 0xfff0 ? 4 : cb;
    if (!n || (el !== 4 && el !== 8)) return null;
    const num = (id) => (props[id] && !(props[id].value & 0x80000000) ? props[id].value | 0 : null),
      geo = { l: num(0x0140) ?? 0, t: num(0x0141) ?? 0, r: num(0x0142) ?? 21600, b: num(0x0143) ?? 21600 },
      guides = shapeGuides(props, complex, geo),
      coord = (v) => (el === 8 && v & 0x80000000 ? (guides[v & 0xffff] ?? 0) : v | 0),
      pts = [];
    for (let i = 0; i < n; i++) {
      const o = 6 + i * el;
      if (o + el > vb.length) break;
      pts.push(el === 4 ? [i16(vb, o), i16(vb, o + 2)] : [coord(u32(vb, o)), coord(u32(vb, o + 4))]);
    }
    const gl = geo.l,
      gt = geo.t,
      w = Math.max(1, geo.r - gl),
      h = Math.max(1, geo.b - gt),
      P = ([x, y]) => `${+(x - gl).toFixed(2)} ${+(y - gt).toFixed(2)}`;
    let d = "",
      k = 0;
    const sb = complex[0x0146];
    if (sb && sb.length >= 6) {
      const sn = u16(sb, 0),
        scb = u16(sb, 4),
        sel = scb === 0xfff0 ? 2 : scb;
      for (let i = 0; i < sn; i++) {
        const o = 6 + i * sel;
        if (o + 2 > sb.length) break;
        const seg = u16(sb, o),
          type = seg >>> 13,
          cnt = seg & 0x1fff;
        if (type === 0) {
          for (let j = 0; j < Math.max(1, cnt) && k < pts.length; j++) d += `L${P(pts[k++])}`;
        } else if (type === 1) {
          for (let j = 0; j < Math.max(1, cnt) && k + 2 < pts.length; j++) {
            d += `C${P(pts[k])} ${P(pts[k + 1])} ${P(pts[k + 2])}`;
            k += 3;
          }
        } else if (type === 2) {
          if (k < pts.length) d += `M${P(pts[k++])}`;
        } else if (type === 3) d += "Z";
        else if (type === 4) continue;
        else if (type === 5) {
          k += seg & 0xff;
        }
      }
    } else d = "M" + pts.map(P).join("L");
    if (!/^M/.test(d)) d = "M" + P(pts[0] || [0, 0]) + d;
    // Safety: a path that leaves its geometry box (unresolved guides) would cover the slide; keep the rectangle instead.
    if (pts.some(([x, y]) => x - gl < -w * 0.1 || x - gl > w * 1.1 || y - gt < -h * 0.1 || y - gt > h * 1.1)) {
      diag("customGeometry", "out-of-bounds");
      return null;
    }
    return d.length > 2 ? { d, w, h } : null;
  }
  function officeColor(value, fallback = null) {
    if (value == null) return fallback;
    const v = Number(value) >>> 0;
    if (v >>> 24 === 8) {
      const c = reading.masterStyles?.scheme?.[v & 0xff];
      if (c) return "#" + [c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, "0")).join("");
    }
    const rgb = v & 0xffffff;
    return (
      "#" + [rgb & 255, (rgb >>> 8) & 255, (rgb >>> 16) & 255].map((v) => v.toString(16).padStart(2, "0")).join("")
    );
  }
  // msospt shape ids -> the preset names the renderer shares with PPTX (MS-ODRAW MSOSPT).
  const SPT_PRESETS = {
    4: "diamond",
    5: "triangle",
    6: "rtTriangle",
    7: "parallelogram",
    8: "trapezoid",
    9: "hexagon",
    10: "octagon",
    11: "plus",
    12: "star5",
    13: "rightArrow",
    15: "homePlate",
    21: "plaque",
    22: "can",
    23: "donut",
    55: "chevron",
    56: "pentagon",
    61: "wedgeRectCallout",
    62: "wedgeRoundRectCallout",
    63: "wedgeEllipseCallout",
    65: "snip1Rect",
    66: "leftArrow",
    67: "downArrow",
    68: "upArrow",
    69: "leftRightArrow",
    70: "upDownArrow",
    74: "heart",
    84: "bevel",
    85: "leftBracket",
    86: "rightBracket",
    96: "smileyFace",
    106: "cloud",
    109: "flowChartProcess",
    110: "flowChartDecision",
    111: "flowChartInputOutput",
    116: "flowChartTerminator",
    176: "flowChartAlternateProcess",
    183: "sun",
    184: "moon",
    187: "star4",
  };
  function shapeName(type) {
    if (SPT_PRESETS[type]) return SPT_PRESETS[type];
    if (type === 2) return "roundRect";
    if (type === 3) return "ellipse";
    if (type === 20 || (type >= 32 && type <= 40)) return "line";
    if (type === 73) return "lightningBolt";
    if (type === 16) return "cube";
    if (type === 87) return "leftBrace";
    if (type === 88) return "rightBrace";
    return "rect";
  }
  function parseAnchor(record, wMaster, hMaster) {
    if (!record || record.type !== ES.ClientAnchor || record.data.length < 8) return null;
    const top = i16(record.data, 0),
      left = i16(record.data, 2),
      right = i16(record.data, 4),
      bottom = i16(record.data, 6);
    let x = left,
      y = top,
      w = right - left,
      h = bottom - top;
    if (
      !(
        right >= left &&
        bottom >= top &&
        (right > left || bottom > top) &&
        Math.abs(right) <= wMaster * 2 &&
        Math.abs(bottom) <= hMaster * 2
      )
    ) {
      x = left;
      y = top;
      w = Math.max(1, right);
      h = Math.max(1, bottom);
    }
    x = Math.max(-wMaster, x);
    y = Math.max(-hMaster, y);
    w = Math.max(1, w);
    h = Math.max(1, h);
    return { x: toEmu(x), y: toEmu(y), w: toEmu(w), h: toEmu(h), master: { x, y, w, h } };
  }
  // Shapes in drawing order, with group children mapped from their group's coordinate space (Spgr, 0xF009) through the group's own
  // anchor (ClientAnchor at top level, ChildAnchor 0xF00F when nested) to slide master units; nested groups compose.
  function shapeList(container, wMaster, hMaster) {
    const out = [],
      i32 = (d, o) => u32(d, o) | 0,
      rect = (r) =>
        r && r.data.length >= 16
          ? { l: i32(r.data, 0), t: i32(r.data, 4), r: i32(r.data, 8), b: i32(r.data, 12) }
          : null;
    const walk = (list, xf) => {
      for (const ch of list) {
        if (ch.type === ES.SpContainer) {
          if (xf) {
            const ca = rect(children(ch).find((r) => r.type === 0xf00f));
            if (ca) ch.__anchor = xf(ca);
          }
          out.push(ch);
        } else if (ch.type === 0xf003) {
          const kids = children(ch),
            g = kids[0];
          if (!g || g.type !== ES.SpContainer) {
            walk(kids, xf);
            continue;
          }
          const own = children(g),
            spgr = rect(own.find((r) => r.type === 0xf009)),
            client = parseAnchor(
              own.find((r) => r.type === ES.ClientAnchor),
              wMaster,
              hMaster,
            );
          let ga = client ? client.master : null;
          if (!ga && xf) {
            const ca = rect(own.find((r) => r.type === 0xf00f));
            if (ca) ga = xf(ca).master;
          }
          let inner = xf;
          if (ga && spgr && spgr.r !== spgr.l && spgr.b !== spgr.t) {
            const sx = ga.w / (spgr.r - spgr.l),
              sy = ga.h / (spgr.b - spgr.t);
            inner = (c) => {
              const x = ga.x + (c.l - spgr.l) * sx,
                y = ga.y + (c.t - spgr.t) * sy,
                w = Math.max(1, (c.r - c.l) * sx),
                h = Math.max(1, (c.b - c.t) * sy);
              return { x: toEmu(x), y: toEmu(y), w: toEmu(w), h: toEmu(h), master: { x, y, w, h } };
            };
          }
          diag("groups", inner && inner !== xf ? "mapped" : "unmapped");
          walk(kids.slice(1), inner);
        } else if ((ch.opt & 0xf) === 0xf) walk(children(ch), xf);
      }
    };
    walk(children(container), null);
    return out;
  }
  // Shaded fill (0x180 = 4..8): fillFocus 0 puts the back colour at the start edge and the fill colour at the end; +-100 reverses;
  // +-50 is axial with the fill colour in the middle. fillAngle 0 runs top to bottom.
  function legacyGradient(props, fill) {
    const c2 = props[0x0183] ? officeColor(props[0x0183].value, "#ffffff") : "#ffffff",
      focus = props[0x018c] ? props[0x018c].value | 0 : 0,
      ang = props[0x018b] ? (props[0x018b].value | 0) / 65536 : 0;
    return {
      angle: (((180 - ang) % 360) + 360) % 360,
      stops:
        Math.abs(focus) >= 40 && Math.abs(focus) <= 60
          ? [
              { pos: 0, color: focus > 0 ? c2 : fill },
              { pos: 50, color: focus > 0 ? fill : c2 },
              { pos: 100, color: focus > 0 ? c2 : fill },
            ]
          : focus >= 60 || focus <= -60
            ? [
                { pos: 0, color: fill },
                { pos: 100, color: c2 },
              ]
            : [
                { pos: 0, color: c2 },
                { pos: 100, color: fill },
              ],
    };
  }

  NS.PptGeometry = Object.freeze({
    shapeList,
    parseAnchor,
    customGeometry,
    officeComplex,
    officeColor,
    shapeName,
    legacyGradient,
  });
})(globalThis);
