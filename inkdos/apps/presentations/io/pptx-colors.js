// Theme, colours, fills, gradients and lines of a .pptx package.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { first, hex, attr, child, num, all } = NS.PptxXml;

  function parseTheme(doc) {
    const colors = {},
      clr = first(doc, "clrScheme");
    if (clr)
      for (const slot of [...clr.children]) {
        const c = [...slot.children][0];
        if (!c) continue;
        let v = null;
        if (c.localName === "srgbClr") v = hex(attr(c, "val"));
        else if (c.localName === "sysClr") v = hex(attr(c, "lastClr"));
        if (v) colors[slot.localName] = v;
      }
    const fs = first(doc, "fontScheme"),
      major = fs ? child(fs, "majorFont") : null,
      minor = fs ? child(fs, "minorFont") : null;
    return {
      colors,
      major: attr(major ? child(major, "latin") : null, "typeface", "Aptos Display"),
      minor: attr(minor ? child(minor, "latin") : null, "typeface", "Aptos"),
    };
  }
  function colorFrom(fill, theme, map = {}) {
    if (!fill) return null;
    const sr = first(fill, "srgbClr");
    if (sr) return colorTransforms(hex(attr(sr, "val")), sr);
    const sc = first(fill, "schemeClr");
    if (sc) {
      let k = attr(sc, "val");
      k = map[k] || k;
      return colorTransforms(
        theme?.colors?.[k] || { tx1: "#000000", bg1: "#ffffff", tx2: "#444444", bg2: "#eeeeee" }[k] || null,
        sc,
      );
    }
    const sys = first(fill, "sysClr");
    return sys ? colorTransforms(hex(attr(sys, "lastClr")), sys) : null;
  }
  // Colour modifiers on the colour element itself: lumMod/lumOff (HSL lightness), then shade (toward black) and tint (toward white).
  function colorTransforms(color, el) {
    color = lumAdjust(color, el);
    if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return color;
    const sh = child(el, "shade"),
      ti = child(el, "tint");
    if (!sh && !ti) return color;
    const s = sh ? num(attr(sh, "val"), 100000) / 100000 : 1,
      t = ti ? num(attr(ti, "val"), 100000) / 100000 : 1;
    return (
      "#" +
      [1, 3, 5]
        .map((i) => {
          let v = parseInt(color.slice(i, i + 2), 16) * s;
          v = 255 - (255 - v) * t;
          return Math.round(Math.max(0, Math.min(255, v)))
            .toString(16)
            .padStart(2, "0");
        })
        .join("")
    );
  }
  function parseClrMap(doc) {
    const n = first(doc, "clrMap");
    if (!n) return {};
    const m = {};
    for (const a of [...(n.attributes || [])]) m[a.localName] = a.value;
    return m;
  }
  // lumMod/lumOff on a gradient stop colour (HSL lightness), as Office applies them.
  function lumAdjust(color, gs) {
    const m = first(gs, "lumMod"),
      o = first(gs, "lumOff");
    if (!color || (!m && !o) || !/^#[0-9a-f]{6}$/i.test(color)) return color;
    let r = parseInt(color.slice(1, 3), 16) / 255,
      g = parseInt(color.slice(3, 5), 16) / 255,
      b = parseInt(color.slice(5, 7), 16) / 255;
    const mx = Math.max(r, g, b),
      mn = Math.min(r, g, b);
    let h = 0,
      sat = 0,
      l = (mx + mn) / 2;
    if (mx !== mn) {
      const d = mx - mn;
      sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h /= 6;
    }
    l = Math.max(
      0,
      Math.min(1, l * (m ? num(attr(m, "val"), 100000) / 100000 : 1) + (o ? num(attr(o, "val"), 0) / 100000 : 0)),
    );
    const f = (p, q, t) => {
        t = (t + 1) % 1;
        return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
      },
      q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat,
      p2 = 2 * l - q,
      out = sat ? [f(p2, q, h + 1 / 3), f(p2, q, h), f(p2, q, h - 1 / 3)] : [l, l, l];
    return (
      "#" +
      out
        .map((v) =>
          Math.round(v * 255)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")
    );
  }
  // Gradient fill as CSS (template decoration and slide backgrounds only).
  function gradientCss(spPr, theme, map) {
    const gf = spPr ? child(spPr, "gradFill") : null;
    if (!gf) return null;
    const stops = all(gf, "gs")
      .map((gs) => ({ pos: num(attr(gs, "pos"), 0) / 1000, color: colorFrom(gs, theme, map), ...stopAlpha(gs) }))
      .filter((x) => x.color)
      .sort((a, b) => a.pos - b.pos);
    if (stops.length < 2) return null;
    const lin = child(gf, "lin"),
      ang = lin ? num(attr(lin, "ang"), 0) / 60000 : 90;
    return `linear-gradient(${ang + 90}deg,${stops.map((x) => `${rgbaHex(x.color, x.opacity)} ${x.pos}%`).join(",")})`;
  }
  // Per-stop transparency (a:alpha on the stop colour).
  function stopAlpha(gs) {
    const a = first(gs, "alpha"),
      v = a ? num(attr(a, "val"), 100000) / 100000 : 1;
    return v < 1 ? { opacity: Math.max(0, v) } : {};
  }
  function rgbaHex(c, a) {
    if (a == null || a >= 1 || !/^#[0-9a-f]{6}$/i.test(String(c || ""))) return c;
    const v = parseInt(c.slice(1), 16);
    return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a})`;
  }
  // Structured fill effects (kept beside the solid "fill" the writer uses): gradient stops, fill alpha, outer shadow.
  function fillEffects(spPr, theme, map) {
    const out = {};
    if (!spPr) return out;
    // A texture fill under a gradient fillOverlay reads as the overlay gradient (template decoration).
    const ov =
        !child(spPr, "gradFill") && child(spPr, "blipFill") ? first(child(spPr, "effectLst"), "fillOverlay") : null,
      gf = child(spPr, "gradFill") || (ov && child(ov, "gradFill"));
    if (gf) {
      const stops = all(gf, "gs")
        .map((gs) => ({ pos: num(attr(gs, "pos"), 0) / 1000, color: colorFrom(gs, theme, map), ...stopAlpha(gs) }))
        .filter((x) => x.color)
        .sort((a, b) => a.pos - b.pos);
      const lin = child(gf, "lin");
      if (stops.length > 1) out.fillGradient = { angle: (lin ? num(attr(lin, "ang"), 0) / 60000 : 90) + 90, stops };
    }
    const sf = child(spPr, "solidFill"),
      al = sf ? first(sf, "alpha") : null;
    if (al) {
      const a = num(attr(al, "val"), 100000) / 100000;
      if (a < 1) out.fillOpacity = Math.max(0, a);
    }
    const eff = child(spPr, "effectLst"),
      sh = eff ? child(eff, "outerShdw") : null;
    if (sh) {
      const dist = num(attr(sh, "dist"), 0) / 12700,
        dir = ((num(attr(sh, "dir"), 0) / 60000) * Math.PI) / 180,
        c = colorFrom(sh, theme, map) || "#000000",
        sa = first(sh, "alpha");
      out.shadow = {
        dx: +(dist * Math.cos(dir)).toFixed(2),
        dy: +(dist * Math.sin(dir)).toFixed(2),
        blur: num(attr(sh, "blurRad"), 0) / 12700,
        color: c,
        opacity: sa ? num(attr(sa, "val"), 100000) / 100000 : 1,
      };
    }
    return out;
  }
  function solidFill(node, theme, map) {
    if (!node) return null;
    if (node.localName !== "ln" && child(node, "noFill")) return null;
    const inLine = (x) => {
      for (let n = x.parentNode; n && n !== node; n = n.parentNode) if (n.localName === "ln") return true;
      return false;
    };
    const s = child(node, "solidFill") || all(node, "solidFill").find((x) => !inLine(x)) || null;
    return colorFrom(s, theme, map);
  }
  function directSolidFill(node, theme, map) {
    return colorFrom(node ? child(node, "solidFill") : null, theme, map);
  }
  function lineInfo(spPr, theme, map) {
    const ln = spPr ? child(spPr, "ln") : null;
    if (!ln || child(ln, "noFill")) return null;
    const c = solidFill(ln, theme, map),
      dash = child(ln, "prstDash"),
      style =
        {
          solid: "solid",
          dash: "dash",
          dashDot: "dashDot",
          dot: "dot",
          sysDash: "dash",
          lgDash: "dash",
          sysDot: "dot",
          sysDashDot: "dashDot",
          lgDashDot: "dashDot",
          lgDashDotDot: "dashDot",
          sysDashDotDot: "dashDot",
        }[attr(dash, "val", "solid")] || "solid";
    const end = (n) => {
        const t = attr(n, "type", "none");
        return !n || t === "none" ? null : t === "arrow" ? "open" : "triangle";
      },
      headEnd = end(child(ln, "headEnd")),
      tailEnd = end(child(ln, "tailEnd"));
    return c
      ? {
          color: c,
          widthEmu: num(attr(ln, "w"), 12700),
          style,
          ...(headEnd ? { headEnd } : {}),
          ...(tailEnd ? { tailEnd } : {}),
        }
      : null;
  }
  // A translucent background colour is seen over the white slide.
  function overWhite(color, fill) {
    const a = fill ? first(fill, "alpha") : null,
      v = a ? num(attr(a, "val"), 100000) / 100000 : 1;
    if (!color || v >= 1 || !/^#[0-9a-f]{6}$/i.test(color)) return color;
    const mix = (i) =>
      Math.round(parseInt(color.slice(i, i + 2), 16) * v + 255 * (1 - v))
        .toString(16)
        .padStart(2, "0");
    return "#" + mix(1) + mix(3) + mix(5);
  }

  NS.PptxColors = Object.freeze({
    directSolidFill,
    colorFrom,
    solidFill,
    lineInfo,
    fillEffects,
    overWhite,
    gradientCss,
    parseTheme,
    parseClrMap,
  });
})(globalThis);
