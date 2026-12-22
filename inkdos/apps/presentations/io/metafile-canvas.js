// The drawing surface of the EMF and WMF readers: keeps pens, brushes, fonts and positions, and collects SVG.
(function (global) {
  "use strict";
  // EMF / WMF -> SVG for pictures embedded in legacy presentations (charts, equations and OLE previews are stored as
  // metafiles). Covers the GDI drawing subset Office previews use: pens, brushes, fonts, world/window mapping, lines,
  // polygons, Béziers, rectangles, ellipses, paths, text and DIB bitmaps. Unknown records are skipped; EMF+ comments are
  // ignored because dual EMF files carry the GDI fallback. Returns an SVG string or null.
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});

  const MAX_RECORDS = 200000,
    MAX_ITEMS = 60000;
  const esc = (s) =>
    String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const rgb = (c) =>
    "#" + [c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map((v) => v.toString(16).padStart(2, "0")).join("");
  const n2 = (v) => Math.round(v * 100) / 100;
  function Canvas() {
    const items = [];
    let st = {
      pen: { color: "#000000", width: 1, none: false },
      brush: { color: "#ffffff", none: false },
      font: { size: 12, family: "Arial", weight: 400, italic: false, underline: false, angle: 0 },
      textColor: "#000000",
      textAlign: 0,
      fillRule: "evenodd",
      xf: [1, 0, 0, 1, 0, 0],
      cur: [0, 0],
      win: null,
      vp: null,
    };
    const stack = [],
      P = (x, y) => {
        const m = st.xf;
        return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
      };
    const stroke = () =>
      st.pen.none
        ? 'stroke="none"'
        : `stroke="${st.pen.color}" stroke-width="${n2(Math.max(st.pen.width, 0.5))}" stroke-linejoin="round" vector-effect="non-scaling-stroke"`;
    const fill = () => (st.brush.none ? 'fill="none"' : `fill="${st.brush.color}"`);
    const push = (s) => {
      if (items.length < MAX_ITEMS) items.push(s);
    };
    let path = null;
    return {
      get st() {
        return st;
      },
      set st(v) {
        st = v;
      },
      save() {
        stack.push(JSON.parse(JSON.stringify(st)));
      },
      restore() {
        if (stack.length) st = stack.pop();
      },
      P,
      poly(pts, closed, mode) {
        if (pts.length < 2) return;
        const d =
          pts
            .map(([x, y], i) => {
              const [a, b] = P(x, y);
              return (i ? "L" : "M") + n2(a) + " " + n2(b);
            })
            .join("") + (closed ? "Z" : "");
        if (path !== null) {
          path += d;
          return;
        }
        push(`<path d="${d}" ${mode === "stroke" ? 'fill="none"' : fill()} ${stroke()} fill-rule="${st.fillRule}"/>`);
      },
      bezier(pts, start) {
        if (pts.length < 3) return;
        let d = "";
        if (start) {
          const [a, b] = P(...start);
          d = "M" + n2(a) + " " + n2(b);
        }
        for (let i = 0; i + 2 < pts.length; i += 3) {
          const q = [pts[i], pts[i + 1], pts[i + 2]].map((p) => P(p[0], p[1]).map(n2).join(" "));
          d += "C" + q.join(" ");
        }
        if (path !== null) {
          path += d;
          return;
        }
        push(`<path d="${d}" fill="none" ${stroke()}/>`);
      },
      rect(l, t, r, b, rx = 0, ry = 0) {
        const [x1, y1] = P(l, t),
          [x2, y2] = P(r, b);
        if (path !== null) {
          path += `M${n2(x1)} ${n2(y1)}H${n2(x2)}V${n2(y2)}H${n2(x1)}Z`;
          return;
        }
        push(
          `<rect x="${n2(Math.min(x1, x2))}" y="${n2(Math.min(y1, y2))}" width="${n2(Math.abs(x2 - x1))}" ` +
            `height="${n2(Math.abs(y2 - y1))}" rx="${n2(rx)}" ry="${n2(ry)}" ${fill()} ${stroke()}/>`,
        );
      },
      ellipse(l, t, r, b) {
        const [x1, y1] = P(l, t),
          [x2, y2] = P(r, b);
        push(
          `<ellipse cx="${n2((x1 + x2) / 2)}" cy="${n2((y1 + y2) / 2)}" rx="${n2(Math.abs(x2 - x1) / 2)}" ` +
            `ry="${n2(Math.abs(y2 - y1) / 2)}" ${fill()} ${stroke()}/>`,
        );
      },
      moveTo(x, y) {
        st.cur = [x, y];
        if (path !== null) {
          const [a, b] = P(x, y);
          path += `M${n2(a)} ${n2(b)}`;
        }
      },
      lineTo(x, y) {
        const [a, b] = P(x, y);
        if (path !== null) path += `L${n2(a)} ${n2(b)}`;
        else {
          const [c, d] = P(...st.cur);
          push(`<path d="M${n2(c)} ${n2(d)}L${n2(a)} ${n2(b)}" fill="none" ${stroke()}/>`);
        }
        st.cur = [x, y];
      },
      beginPath() {
        path = "";
      },
      closeFigure() {
        if (path !== null) path += "Z";
      },
      endPath() {},
      drawPath(mode) {
        if (path) {
          push(
            `<path d="${path}" ${mode === "stroke" ? 'fill="none"' : fill()} ${mode === "fill" ? 'stroke="none"' : stroke()} fill-rule="${st.fillRule}"/>`,
          );
        }
        path = null;
      },
      text(x, y, str) {
        if (!str) return;
        const f = st.font,
          [a, b] = P(x, y),
          sy = Math.hypot(st.xf[2], st.xf[3]) || 1,
          size = Math.abs(f.size) * sy,
          al = st.textAlign,
          anchor = (al & 6) === 6 ? "middle" : al & 2 ? "end" : "start",
          base =
            (al & 24) === 24
              ? ""
              : al & 8
                ? ' dominant-baseline="text-after-edge"'
                : ' dominant-baseline="text-before-edge"';
        push(
          `<text x="${n2(a)}" y="${n2(b)}" font-family="${esc(f.family)}, Arial, sans-serif" ` +
            `font-size="${n2(size)}" font-weight="${f.weight}"${f.italic ? ' font-style="italic"' : ""}` +
            `${f.underline ? ' text-decoration="underline"' : ""} fill="${st.textColor}" ` +
            `text-anchor="${anchor}"${base}${f.angle ? ` transform="rotate(${n2(-f.angle)} ${n2(a)} ${n2(b)})"` : ""}` +
            ` xml:space="preserve">${esc(str)}</text>`,
        );
      },
      image(x, y, w, h, url) {
        if (!url) return;
        const [a, b] = P(x, y),
          [c, d] = P(x + w, y + h);
        push(
          `<image x="${n2(Math.min(a, c))}" y="${n2(Math.min(b, d))}" width="${n2(Math.abs(c - a))}" ` +
            `height="${n2(Math.abs(d - b))}" preserveAspectRatio="none" href="${url}"/>`,
        );
      },
      items,
    };
  }
  function svg(items, [x, y, w, h]) {
    const fx = w < 0 ? -1 : 1,
      fy = h < 0 ? -1 : 1,
      W = Math.abs(w),
      H = Math.abs(h),
      vx = fx < 0 ? x - W : x,
      vy = fy < 0 ? y - H : y;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n2(vx)} ${n2(vy)} ${n2(W)} ${n2(H)}" preserveAspectRatio="none">${items.join("")}</svg>`;
  }

  NS.MetafileCanvas = Object.freeze({ Canvas, MAX_RECORDS, rgb, svg });
})(globalThis);
