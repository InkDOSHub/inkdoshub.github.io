// How an object of a slide is drawn: its box, borders, fills (colour, gradient, picture), shadow and vector shapes.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { PRESET_PATHS, STROKE_ONLY, polygon } = NS.PresetShapes,
    SVG = "http://www.w3.org/2000/svg",
    EMU = 12700;
  function baseBox(el, o) {
    el.dataset.objectId = o.id;
    el.style.left = o.x / EMU + "px";
    el.style.top = o.y / EMU + "px";
    el.style.width = o.w / EMU + "px";
    el.style.height = o.h / EMU + "px";
    el.style.opacity = String(o.opacity ?? 1);
    el.style.transform = o.rotation ? `rotate(${o.rotation}deg)` : "none";
    el.style.transformOrigin = "center center";
  }
  function borderStyle(line) {
    if (!line?.color) return "none";
    const style =
      line.style === "dash"
        ? "dashed"
        : line.style === "dot"
          ? "dotted"
          : line.style === "dashDot"
            ? "dashed"
            : "solid";
    return `${Math.max(1, (line.widthEmu || 12700) / EMU)}px ${style} ${line.color}`;
  }
  // Fill effects shared by CSS boxes and SVG geometry: structured gradients, fill opacity and drop shadow.
  function alphaColor(c, a) {
    if (a == null || a >= 1 || !/^#[0-9a-f]{6}$/i.test(String(c || ""))) return c;
    const v = parseInt(c.slice(1), 16);
    return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a})`;
  }
  function gradientCss(g, a) {
    return `linear-gradient(${g.angle}deg,${g.stops.map((x) => `${alphaColor(x.color, x.opacity != null ? (a ?? 1) * x.opacity : a)} ${x.pos}%`).join(",")})`;
  }
  function boxFill(el, o) {
    if (o.fillImage) {
      const t = `url(${JSON.stringify(o.fillImage.src)}) 0 0/${o.fillImage.tileW / EMU}px ${o.fillImage.tileH / EMU}px repeat`;
      el.style.background = o.fillGradient ? `${gradientCss(o.fillGradient, o.fillOpacity)}, ${t}` : t;
      if (o.fillGradient) el.style.backgroundBlendMode = "multiply";
      return;
    }
    if (o.fillGradient) el.style.background = gradientCss(o.fillGradient, o.fillOpacity);
    else if (o.fill && o.fill !== "none") el.style.background = alphaColor(o.fill, o.fillOpacity);
  }
  function boxShadow(el, o) {
    if (o.shadow)
      el.style.filter = `drop-shadow(${o.shadow.dx}px ${o.shadow.dy}px ${o.shadow.blur}px ${alphaColor(o.shadow.color, o.shadow.opacity)})`;
  }
  let gradientSeq = 0;
  function svgFill(svg, o) {
    if (o.fillGradient) {
      const ns = "http://www.w3.org/2000/svg",
        id = "inkg" + ++gradientSeq,
        defs = document.createElementNS(ns, "defs"),
        lg = document.createElementNS(ns, "linearGradient"),
        r = ((o.fillGradient.angle - 90) * Math.PI) / 180;
      lg.id = id;
      lg.setAttribute("x1", String(0.5 - Math.cos(r) / 2));
      lg.setAttribute("y1", String(0.5 - Math.sin(r) / 2));
      lg.setAttribute("x2", String(0.5 + Math.cos(r) / 2));
      lg.setAttribute("y2", String(0.5 + Math.sin(r) / 2));
      for (const st of o.fillGradient.stops) {
        const n = document.createElementNS(ns, "stop");
        n.setAttribute("offset", st.pos + "%");
        n.setAttribute("stop-color", st.color);
        if (o.fillOpacity != null || st.opacity != null)
          n.setAttribute("stop-opacity", String((o.fillOpacity ?? 1) * (st.opacity ?? 1)));
        lg.appendChild(n);
      }
      defs.appendChild(lg);
      svg.appendChild(defs);
      return `url(#${id})`;
    }
    return o.fill || "none";
  }
  // Tiled picture fill (shape blipFill) as an SVG pattern in the svg's pixel space; sx/sy undo a scaled group around the path.
  function texturePattern(svg, o, sx, sy) {
    if (!o.fillImage) return null;
    const ns = "http://www.w3.org/2000/svg",
      id = "inkt" + ++gradientSeq,
      defs = document.createElementNS(ns, "defs"),
      pat = document.createElementNS(ns, "pattern"),
      img = document.createElementNS(ns, "image"),
      tw = o.fillImage.tileW / EMU,
      th = o.fillImage.tileH / EMU;
    pat.id = id;
    pat.setAttribute("patternUnits", "userSpaceOnUse");
    pat.setAttribute("width", String(tw));
    pat.setAttribute("height", String(th));
    if (sx !== 1 || sy !== 1) pat.setAttribute("patternTransform", `scale(${sx} ${sy})`);
    img.setAttribute("href", o.fillImage.src);
    img.setAttribute("width", String(tw));
    img.setAttribute("height", String(th));
    img.setAttribute("preserveAspectRatio", "none");
    if (o.fillImage.opacity != null) img.setAttribute("opacity", String(o.fillImage.opacity));
    pat.appendChild(img);
    defs.appendChild(pat);
    svg.appendChild(defs);
    return `url(#${id})`;
  }
  const DASHES = { dash: "4 3", dot: "1 2", dashDot: "4 2 1 2" };
  const svgNode = (tag, attributes) => {
    const node = document.createElementNS(SVG, tag);
    for (const name in attributes) node.setAttribute(name, attributes[name]);
    return node;
  };
  // The drawing being made: { o: the object, svg, W, H: its size, c: line colour, sw: line width, F: fill, outline }.
  function add(d, tag, attrs) {
    const { o, F, sw } = d,
      dash = DASHES[d.line.style],
      n = svgNode(tag, attrs);
    if (attrs.fill === F && F !== "none" && o.fillOpacity != null && !o.fillGradient)
      n.setAttribute("fill-opacity", String(o.fillOpacity));
    if (dash && attrs.stroke && attrs.stroke !== "none")
      n.setAttribute(
        "stroke-dasharray",
        dash
          .split(" ")
          .map((v) => v * sw)
          .join(" "),
      );
    d.svg.appendChild(n);
    return n;
  }
  // The end of a line at (tx, ty), which comes from (fx, fy).
  function arrowHead(d, kind, [tx, ty], [fx, fy]) {
    if (!kind) return;
    const a = Math.atan2(ty - fy, tx - fx),
      L = Math.max(6, d.sw * 3.2),
      s = 0.45,
      p1 = [tx - L * Math.cos(a - s), ty - L * Math.sin(a - s)],
      p2 = [tx - L * Math.cos(a + s), ty - L * Math.sin(a + s)];
    if (kind === "open")
      add(d, "path", {
        d: `M${p1[0]} ${p1[1]}L${tx} ${ty}L${p2[0]} ${p2[1]}`,
        fill: "none",
        stroke: d.c,
        "stroke-width": d.sw,
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
      });
    else add(d, "path", { d: `M${tx} ${ty}L${p1[0]} ${p1[1]}L${p2[0]} ${p2[1]}Z`, fill: d.c, stroke: "none" });
  }
  function drawLine(d) {
    const { o, W, H, c, sw, line } = d,
      from = [o.flipH ? W : 0, o.flipV ? H : 0],
      to = [o.flipH ? 0 : W, o.flipV ? 0 : H];
    add(d, "path", {
      d: `M${from[0]} ${from[1]}L${to[0]} ${to[1]}`,
      fill: "none",
      stroke: c,
      "stroke-width": sw,
      "stroke-linecap": "round",
    });
    arrowHead(d, line.tailEnd, to, from);
    arrowHead(d, line.headEnd, from, to);
  }
  // The outline comes from the file, in its own units.
  function drawCustomPath(d) {
    const { o, svg, W, H, F, sw, outline } = d,
      path = o.customPath,
      w = Math.max(1, path.w || W),
      h = Math.max(1, path.h || H),
      g = add(d, "g", { transform: `scale(${W / w} ${H / h})` }),
      tex = texturePattern(svg, o, w / W, h / H);
    if (tex) g.appendChild(svgNode("path", { d: path.d, fill: tex, "fill-rule": "evenodd" }));
    const n = document.createElementNS(SVG, "path");
    if (tex) n.style.mixBlendMode = "multiply";
    n.setAttribute("d", path.d);
    n.setAttribute("fill", path.noFill ? "none" : F);
    n.setAttribute("fill-rule", "evenodd");
    n.setAttribute("stroke", outline);
    n.setAttribute("stroke-width", String(sw));
    n.setAttribute("vector-effect", "non-scaling-stroke");
    n.setAttribute("stroke-linejoin", "round");
    g.appendChild(n);
  }
  function drawPreset(d) {
    const { o, svg, W, H, F, sw, outline } = d,
      tex = texturePattern(svg, o, 1, 1);
    if (tex) add(d, "path", { d: PRESET_PATHS[o.shapeType](W, H), fill: tex, "fill-rule": "evenodd" });
    const n = add(d, "path", {
      d: PRESET_PATHS[o.shapeType](W, H),
      fill: STROKE_ONLY.has(o.shapeType) ? "none" : F,
      "fill-rule": "evenodd",
      stroke: outline,
      "stroke-width": sw,
      "stroke-linejoin": "round",
    });
    if (tex) n.style.mixBlendMode = "multiply";
  }
  function drawCube(d) {
    const { W, H, F, sw, outline } = d,
      k = Math.min(W, H) * 0.25,
      f = F === "none" ? "#ffffff" : F,
      face = (path, shade) => {
        add(d, "path", { d: path, fill: f, stroke: outline, "stroke-width": sw, "stroke-linejoin": "round" });
        if (shade) add(d, "path", { d: path, fill: shade, stroke: "none" });
      };
    face(`M0 ${k}L${W - k} ${k}L${W - k} ${H}L0 ${H}Z`);
    face(`M0 ${k}L${k} 0L${W} 0L${W - k} ${k}Z`, "rgba(255,255,255,.28)");
    face(`M${W - k} ${k}L${W} 0L${W} ${H - k}L${W - k} ${H}Z`, "rgba(0,0,0,.28)");
  }
  function drawPolygon(d, points) {
    add(d, "path", {
      d: polygon(points),
      fill: d.F,
      stroke: d.outline,
      "stroke-width": d.sw,
      "stroke-linejoin": "round",
    });
  }
  const LIGHTNING_BOLT = [
    [8458, 0],
    [0, 3923],
    [7564, 8416],
    [4993, 9720],
    [12197, 13904],
    [9987, 14934],
    [21600, 21600],
    [14768, 12911],
    [16558, 12016],
    [11030, 6840],
    [12831, 6120],
  ];
  function drawBrace(d) {
    const { o, W, H, c, sw } = d,
      m = W / 2,
      r = Math.min(m, H / 10),
      q = H / 2,
      left = o.shapeType === "leftBrace",
      X = (v) => (left ? v : W - v);
    add(d, "path", {
      d:
        `M${X(W)} 0Q${X(m)} 0 ${X(m)} ${r}L${X(m)} ${q - r}Q${X(m)} ${q} ${X(0)} ${q}Q${X(m)} ${q} ${X(m)} ` +
        `${q + r}L${X(m)} ${H - r}Q${X(m)} ${H} ${X(W)} ${H}`,
      fill: "none",
      stroke: c,
      "stroke-width": sw,
      "stroke-linejoin": "round",
    });
  }
  // Lines in any direction (with flips and arrowheads) and braces are drawn as SVG at the box's real pixel size.
  function vectorShape(el, o) {
    const W = Math.max(1, o.w / EMU),
      H = Math.max(1, o.h / EMU),
      line = o.line || { color: "#000000", widthEmu: 12700 },
      c = line.color || "#000000",
      sw = Math.max(1, (line.widthEmu || 12700) / EMU);
    el.style.border = "0";
    el.style.background = "none";
    el.style.overflow = "visible";
    const svg = svgNode("svg", {
      viewBox: `0 0 ${W} ${H}`,
      width: String(W),
      height: String(H),
      "aria-hidden": "true",
    });
    svg.style.cssText = "position:absolute;left:0;top:0;overflow:visible;pointer-events:none";
    const d = { o, svg, W, H, line, c, sw, F: svgFill(svg, o), outline: o.line ? c : "none" };
    if (o.shapeType === "line") drawLine(d);
    else if (o.customPath && o.customPath.d) drawCustomPath(d);
    else if (PRESET_PATHS[o.shapeType]) drawPreset(d);
    else if (o.shapeType === "cube") drawCube(d);
    else if (o.shapeType === "lightningBolt")
      drawPolygon(
        d,
        LIGHTNING_BOLT.map(([x, y]) => [(x / 21600) * W, (y / 21600) * H]),
      );
    else if (/Brace$/.test(o.shapeType || "")) drawBrace(d);
    // unknown preset: its box, filled
    else
      drawPolygon(d, [
        [0, 0],
        [W, 0],
        [W, H],
        [0, H],
      ]);
    el.appendChild(svg);
  }

  NS.ShapeDrawing = Object.freeze({ EMU, baseBox, borderStyle, boxFill, boxShadow, vectorShape });
})(globalThis);
