// Kind, place, outline and placeholder keys of the shapes of a .pptx slide.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { child, attr, first, kids, num, xfrmValues, directXfrm } = NS.PptxXml;

  function placeholder(node) {
    const nv = child(node, "nvSpPr") || child(node, "nvPicPr") || child(node, "nvGrpSpPr");
    const nvPr = nv ? child(nv, "nvPr") : null,
      ph = nvPr ? child(nvPr, "ph") : null;
    if (!ph) return null;
    return { type: attr(ph, "type", "body"), idx: attr(ph, "idx", null) };
  }
  function phKeys(ph) {
    if (!ph) return [];
    return [`${ph.type}|${ph.idx ?? "*"}`, `${ph.type}|*`, `body|${ph.idx ?? "*"}`];
  }
  function shapeName(node) {
    const pr = child(node, "spPr"),
      g = pr ? child(pr, "prstGeom") : null;
    return attr(g, "prst", "rect");
  }
  // custGeom: every a:path normalised to a 21600 box, as SVG path data (arcTo follows DrawingML: radii, start and swing angles).
  function customGeometryOf(spPr) {
    const cg = spPr ? child(spPr, "custGeom") : null,
      list = cg ? first(cg, "pathLst") : null;
    if (!list) return null;
    let d = "",
      filled = false;
    const S = 21600;
    for (const path of kids(list, "path")) {
      const pw = num(attr(path, "w"), 0),
        ph = num(attr(path, "h"), 0);
      if (attr(path, "fill") !== "none") filled = true;
      const X = (v) => (pw ? (num(v, 0) / pw) * S : 0),
        Y = (v) => (ph ? (num(v, 0) / ph) * S : 0);
      let cx = 0,
        cy = 0;
      const pt = (n) => {
        const q = child(n, "pt") || n;
        return [X(attr(q, "x")), Y(attr(q, "y"))];
      };
      for (const c of [...path.children]) {
        const n = c.localName;
        if (n === "moveTo" || n === "lnTo") {
          const [x, y] = pt(c);
          d += (n === "moveTo" ? "M" : "L") + `${x.toFixed(1)} ${y.toFixed(1)}`;
          cx = x;
          cy = y;
        } else if (n === "cubicBezTo" || n === "quadBezTo") {
          const ps = kids(c, "pt").map(pt);
          if (ps.length) {
            d += (ps.length === 3 ? "C" : "Q") + ps.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
            [cx, cy] = ps[ps.length - 1];
          }
        } else if (n === "arcTo") {
          const wr = X(attr(c, "wR")),
            hr = Y(attr(c, "hR")),
            st = ((num(attr(c, "stAng"), 0) / 60000) * Math.PI) / 180,
            sw = ((num(attr(c, "swAng"), 0) / 60000) * Math.PI) / 180;
          const ox = cx - wr * Math.cos(st),
            oy = cy - hr * Math.sin(st),
            ex = ox + wr * Math.cos(st + sw),
            ey = oy + hr * Math.sin(st + sw);
          d += `A${wr.toFixed(1)} ${hr.toFixed(1)} 0 ${Math.abs(sw) > Math.PI ? 1 : 0} ${sw > 0 ? 1 : 0} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
          cx = ex;
          cy = ey;
        } else if (n === "close") d += "Z";
      }
    }
    return d ? { d, w: S, h: S, noFill: !filled } : null;
  }
  function defaultBox(type, w, h, i) {
    if (type === "title" || type === "ctrTitle") return { x: w * 0.07, y: h * 0.07, w: w * 0.86, h: h * 0.2 };
    if (type === "subTitle") return { x: w * 0.1, y: h * 0.55, w: w * 0.8, h: h * 0.18 };
    return { x: w * 0.08, y: h * (0.2 + Math.min(i, 3) * 0.025), w: w * 0.84, h: h * 0.62 };
  }
  function groupTransform(grp, parent) {
    const x = xfrmValues(directXfrm(grp));
    const gx = child(child(grp, "grpSpPr"), "xfrm"),
      chOff = gx ? child(gx, "chOff") : null,
      chExt = gx ? child(gx, "chExt") : null;
    if (!x || !chOff || !chExt) return parent || null;
    const cx = num(attr(chOff, "x")),
      cy = num(attr(chOff, "y")),
      cw = Math.max(1, num(attr(chExt, "cx"), x.w)),
      ch = Math.max(1, num(attr(chExt, "cy"), x.h));
    const own = (v) => ({
      x: x.x + ((v.x - cx) * x.w) / cw,
      y: x.y + ((v.y - cy) * x.h) / ch,
      w: (v.w * x.w) / cw,
      h: (v.h * x.h) / ch,
      rot: (v.rot || 0) + (x.rot || 0),
    });
    if (!parent) return own;
    return (v) => parent(own(v));
  }
  function applyTransform(v, tr) {
    return tr ? tr(v) : v;
  }
  function cropOf(pic) {
    const r = first(pic, "srcRect");
    if (!r) return null;
    return {
      left: num(attr(r, "l")) / 100000,
      top: num(attr(r, "t")) / 100000,
      right: num(attr(r, "r")) / 100000,
      bottom: num(attr(r, "b")) / 100000,
    };
  }
  function shapeOpacity(spPr) {
    return 1;
  }
  function sourceShapeId(node) {
    const nv =
      child(node, "nvSpPr") || child(node, "nvPicPr") || child(node, "nvGrpSpPr") || child(node, "nvGraphicFramePr");
    const c = nv ? child(nv, "cNvPr") : null;
    return attr(c, "id", null);
  }

  NS.PptxShapes = Object.freeze({
    placeholder,
    phKeys,
    applyTransform,
    sourceShapeId,
    defaultBox,
    shapeOpacity,
    shapeName,
    customGeometryOf,
    cropOf,
    groupTransform,
  });
})(globalThis);
