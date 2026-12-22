// The outlines of the preset shapes (arrows, stars, callouts, flowchart boxes…).
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  // Preset geometry shared by PPTX (prst names) and legacy PPT (shape ids mapped to the same names), default adjust values,
  // as SVG path data in the box's pixel space. Shapes without an entry keep the plain rectangle.
  const P = (pts) => "M" + pts.map(([x, y]) => `${x} ${y}`).join("L") + "Z";
  const PRESET_PATHS = {
    ellipse: (W, H) => `M0 ${H / 2}A${W / 2} ${H / 2} 0 1 1 ${W} ${H / 2}A${W / 2} ${H / 2} 0 1 1 0 ${H / 2}Z`,
    roundRect: (W, H) => {
      const r = Math.min(W, H) * 0.1667;
      return `M${r} 0H${W - r}A${r} ${r} 0 0 1 ${W} ${r}V${H - r}A${r} ${r} 0 0 1 ${W - r} ${H}H${r}A${r} ${r} 0 0 1 0 ${H - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
    },
    cloudCallout: (W, H) => {
      const c = (x, y, r) => `M${x - r} ${y}A${r} ${r} 0 1 0 ${x + r} ${y}A${r} ${r} 0 1 0 ${x - r} ${y}Z`,
        m = Math.min(W, H);
      return (
        PRESET_PATHS.cloud(W, H) +
        c(W * 0.33, H * 0.98, m * 0.045) +
        c(W * 0.3, H * 1.07, m * 0.03) +
        c(W * 0.29, H * 1.12, m * 0.018)
      );
    },
    leftArrowCallout: (W, H) => {
      const x0 = W * 0.35,
        s = Math.min(W, H),
        t = H * 0.125,
        h = H * 0.25,
        l = s * 0.25;
      return P([
        [x0, 0],
        [W, 0],
        [W, H],
        [x0, H],
        [x0, H / 2 + t],
        [l, H / 2 + t],
        [l, H / 2 + h],
        [0, H / 2],
        [l, H / 2 - h],
        [l, H / 2 - t],
        [x0, H / 2 - t],
      ]);
    },
    rightArrowCallout: (W, H) => {
      const x0 = W * 0.65,
        s = Math.min(W, H),
        t = H * 0.125,
        h = H * 0.25,
        l = W - s * 0.25;
      return P([
        [0, 0],
        [x0, 0],
        [x0, H / 2 - t],
        [l, H / 2 - t],
        [l, H / 2 - h],
        [W, H / 2],
        [l, H / 2 + h],
        [l, H / 2 + t],
        [x0, H / 2 + t],
        [x0, H],
        [0, H],
      ]);
    },
    downArrowCallout: (W, H) => {
      const y0 = H * 0.65,
        s = Math.min(W, H),
        t = W * 0.125,
        h = W * 0.25,
        l = H - s * 0.25;
      return P([
        [0, 0],
        [W, 0],
        [W, y0],
        [W / 2 + t, y0],
        [W / 2 + t, l],
        [W / 2 + h, l],
        [W / 2, H],
        [W / 2 - h, l],
        [W / 2 - t, l],
        [W / 2 - t, y0],
        [0, y0],
      ]);
    },
    upArrowCallout: (W, H) => {
      const y0 = H * 0.35,
        s = Math.min(W, H),
        t = W * 0.125,
        h = W * 0.25,
        l = s * 0.25;
      return P([
        [0, y0],
        [W / 2 - t, y0],
        [W / 2 - t, l],
        [W / 2 - h, l],
        [W / 2, 0],
        [W / 2 + h, l],
        [W / 2 + t, l],
        [W / 2 + t, y0],
        [W, y0],
        [W, H],
        [0, H],
      ]);
    },
    snipRoundRect: (W, H) => {
      const r = Math.min(W, H) * 0.1667;
      return `M${r} 0H${W - r}L${W} ${r}V${H}H0V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
    },
    flowChartMagneticDisk: (W, H) => PRESET_PATHS.can(W, H),
    curvedLeftArrow: (W, H) => {
      const a = H * 0.12,
        h = W * 0.5;
      return (
        `M${W} 0C${W * 0.25} ${H * 0.05} ${h * 0.5} ${H * 0.4} ${h * 0.55} ${H * 0.62}L${h} ${H * 0.62}L0 ` +
        `${H * 0.85}L${h * 0.45} ${H}L${h * 0.4} ${H * 0.72}C${h * 0.35} ${H * 0.5} ${W * 0.4} ${H * 0.2} ${W} ${a}Z`
      );
    },
    triangle: (W, H) =>
      P([
        [W / 2, 0],
        [W, H],
        [0, H],
      ]),
    rtTriangle: (W, H) =>
      P([
        [0, 0],
        [W, H],
        [0, H],
      ]),
    diamond: (W, H) =>
      P([
        [W / 2, 0],
        [W, H / 2],
        [W / 2, H],
        [0, H / 2],
      ]),
    flowChartDecision: (W, H) =>
      P([
        [W / 2, 0],
        [W, H / 2],
        [W / 2, H],
        [0, H / 2],
      ]),
    parallelogram: (W, H) => {
      const k = Math.min(W, H) * 0.25;
      return P([
        [k, 0],
        [W, 0],
        [W - k, H],
        [0, H],
      ]);
    },
    flowChartInputOutput: (W, H) =>
      P([
        [W * 0.2, 0],
        [W, 0],
        [W * 0.8, H],
        [0, H],
      ]),
    trapezoid: (W, H) => {
      const k = Math.min(W, H) * 0.25;
      return P([
        [k, 0],
        [W - k, 0],
        [W, H],
        [0, H],
      ]);
    },
    pentagon: (W, H) =>
      P([
        [W / 2, 0],
        [W, H * 0.38],
        [W * 0.81, H],
        [W * 0.19, H],
        [0, H * 0.38],
      ]),
    hexagon: (W, H) => {
      const k = Math.min(W, H) * 0.25;
      return P([
        [k, 0],
        [W - k, 0],
        [W, H / 2],
        [W - k, H],
        [k, H],
        [0, H / 2],
      ]);
    },
    octagon: (W, H) => {
      const k = Math.min(W, H) * 0.29;
      return P([
        [k, 0],
        [W - k, 0],
        [W, k],
        [W, H - k],
        [W - k, H],
        [k, H],
        [0, H - k],
        [0, k],
      ]);
    },
    plus: (W, H) => {
      const k = Math.min(W, H) * 0.25;
      return P([
        [k, 0],
        [W - k, 0],
        [W - k, k],
        [W, k],
        [W, H - k],
        [W - k, H - k],
        [W - k, H],
        [k, H],
        [k, H - k],
        [0, H - k],
        [0, k],
        [k, k],
      ]);
    },
    star4: (W, H) =>
      P([
        [W / 2, 0],
        [W * 0.6, H * 0.4],
        [W, H / 2],
        [W * 0.6, H * 0.6],
        [W / 2, H],
        [W * 0.4, H * 0.6],
        [0, H / 2],
        [W * 0.4, H * 0.4],
      ]),
    star5: (W, H) => {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5,
          r = i % 2 ? 0.19 : 0.5;
        pts.push([W / 2 + Math.cos(a) * W * r, H * 0.53 + Math.sin(a) * H * r * 1.05]);
      }
      return P(pts);
    },
    star6: (W, H) => {
      const pts = [];
      for (let i = 0; i < 12; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 6,
          r = i % 2 ? 0.29 : 0.5;
        pts.push([W / 2 + Math.cos(a) * W * r, H / 2 + Math.sin(a) * H * r]);
      }
      return P(pts);
    },
    rightArrow: (W, H) => {
      const h = Math.min(W, H) * 0.5,
        t = H * 0.25;
      return P([
        [0, t],
        [W - h, t],
        [W - h, 0],
        [W, H / 2],
        [W - h, H],
        [W - h, H - t],
        [0, H - t],
      ]);
    },
    leftArrow: (W, H) => {
      const h = Math.min(W, H) * 0.5,
        t = H * 0.25;
      return P([
        [W, t],
        [h, t],
        [h, 0],
        [0, H / 2],
        [h, H],
        [h, H - t],
        [W, H - t],
      ]);
    },
    upArrow: (W, H) => {
      const h = Math.min(W, H) * 0.5,
        t = W * 0.25;
      return P([
        [t, H],
        [t, h],
        [0, h],
        [W / 2, 0],
        [W, h],
        [W - t, h],
        [W - t, H],
      ]);
    },
    downArrow: (W, H) => {
      const h = Math.min(W, H) * 0.5,
        t = W * 0.25;
      return P([
        [t, 0],
        [W - t, 0],
        [W - t, H - h],
        [W, H - h],
        [W / 2, H],
        [0, H - h],
        [t, H - h],
      ]);
    },
    leftRightArrow: (W, H) => {
      const h = Math.min(W / 2, H) * 0.5,
        t = H * 0.25;
      return P([
        [0, H / 2],
        [h, 0],
        [h, t],
        [W - h, t],
        [W - h, 0],
        [W, H / 2],
        [W - h, H],
        [W - h, H - t],
        [h, H - t],
        [h, H],
      ]);
    },
    upDownArrow: (W, H) => {
      const h = Math.min(H / 2, W) * 0.5,
        t = W * 0.25;
      return P([
        [W / 2, 0],
        [W, h],
        [W - t, h],
        [W - t, H - h],
        [W, H - h],
        [W / 2, H],
        [0, H - h],
        [t, H - h],
        [t, h],
        [0, h],
      ]);
    },
    chevron: (W, H) => {
      const k = Math.min(W, H) * 0.5;
      return P([
        [0, 0],
        [W - k, 0],
        [W, H / 2],
        [W - k, H],
        [0, H],
        [k, H / 2],
      ]);
    },
    homePlate: (W, H) => {
      const k = Math.min(W, H) * 0.5;
      return P([
        [0, 0],
        [W - k, 0],
        [W, H / 2],
        [W - k, H],
        [0, H],
      ]);
    },
    flowChartProcess: (W, H) =>
      P([
        [0, 0],
        [W, 0],
        [W, H],
        [0, H],
      ]),
    flowChartTerminator: (W, H) => {
      const r = Math.min(H / 2, W / 2);
      return `M${r} 0H${W - r}A${r} ${H / 2} 0 0 1 ${W - r} ${H}H${r}A${r} ${H / 2} 0 0 1 ${r} 0Z`;
    },
    flowChartAlternateProcess: (W, H) => {
      const r = Math.min(W, H) * 0.17;
      return `M${r} 0H${W - r}Q${W} 0 ${W} ${r}V${H - r}Q${W} ${H} ${W - r} ${H}H${r}Q0 ${H} 0 ${H - r}V${r}Q0 0 ${r} 0Z`;
    },
    can: (W, H) => {
      const e = Math.min(H * 0.25, W * 0.25);
      return `M0 ${e}A${W / 2} ${e} 0 0 1 ${W} ${e}V${H - e}A${W / 2} ${e} 0 0 1 0 ${H - e}Z M0 ${e}A${W / 2} ${e} 0 0 0 ${W} ${e}`;
    },
    donut: (W, H) => {
      const k = Math.min(W, H) * 0.25;
      return (
        `M0 ${H / 2}A${W / 2} ${H / 2} 0 1 1 ${W} ${H / 2}A${W / 2} ${H / 2} 0 1 1 0 ${H / 2}Z M${k} ` +
        `${H / 2}A${W / 2 - k} ${H / 2 - k} 0 1 0 ${W - k} ${H / 2}A${W / 2 - k} ${H / 2 - k} 0 1 0 ${k} ${H / 2}Z`
      );
    },
    heart: (W, H) =>
      `M${W / 2} ${H * 0.25}C${W * 0.5} ${-H * 0.05} ${-W * 0.05} ${H * 0.05} ${W * 0.05} ` +
      `${H * 0.4}C${W * 0.12} ${H * 0.62} ${W * 0.4} ${H * 0.8} ${W / 2} ${H}C${W * 0.6} ${H * 0.8} ` +
      `${W * 0.88} ${H * 0.62} ${W * 0.95} ${H * 0.4}C${W * 1.05} ${H * 0.05} ${W * 0.5} ${-H * 0.05} ${W / 2} ${H * 0.25}Z`,
    smileyFace: (W, H) =>
      `M0 ${H / 2}A${W / 2} ${H / 2} 0 1 1 ${W} ${H / 2}A${W / 2} ${H / 2} 0 1 1 0 ${H / 2}Z M${W * 0.3} ` +
      `${H * 0.35}a${W * 0.05} ${H * 0.05} 0 1 0 ${W * 0.1} 0a${W * 0.05} ${H * 0.05} 0 1 0 ${-W * 0.1} 0Z ` +
      `M${W * 0.6} ${H * 0.35}a${W * 0.05} ${H * 0.05} 0 1 0 ${W * 0.1} 0a${W * 0.05} ${H * 0.05} 0 1 0 ` +
      `${-W * 0.1} 0Z M${W * 0.27} ${H * 0.65}Q${W / 2} ${H * 0.85} ${W * 0.73} ${H * 0.65}`,
    wedgeRectCallout: (W, H) =>
      P([
        [0, 0],
        [W, 0],
        [W, H],
        [W * 0.58, H],
        [W * 0.3, H * 1.25],
        [W * 0.4, H],
        [0, H],
      ]),
    wedgeRoundRectCallout: (W, H) => {
      const r = Math.min(W, H) * 0.17;
      return (
        `M${r} 0H${W - r}Q${W} 0 ${W} ${r}V${H - r}Q${W} ${H} ${W - r} ${H}H${W * 0.58}L${W * 0.3} ` +
        `${H * 1.25}L${W * 0.4} ${H}H${r}Q0 ${H} 0 ${H - r}V${r}Q0 0 ${r} 0Z`
      );
    },
    wedgeEllipseCallout: (W, H) =>
      `M${W * 0.38} ${H * 0.98}L${W * 0.3} ${H * 1.25}L${W * 0.55} ${H * 0.99}A${W / 2} ${H / 2} 0 1 0 ${W * 0.38} ${H * 0.98}Z`,
    cloud: (W, H) =>
      `M${W * 0.2} ${H * 0.85}C${W * 0.02} ${H * 0.85} ${-W * 0.02} ${H * 0.55} ${W * 0.15} ` +
      `${H * 0.48}C${W * 0.05} ${H * 0.25} ${W * 0.3} ${H * 0.1} ${W * 0.42} ${H * 0.22}C${W * 0.5} ` +
      `${H * 0.02} ${W * 0.78} ${H * 0.05} ${W * 0.78} ${H * 0.25}C${W * 1.0} ${H * 0.22} ${W * 1.04} ` +
      `${H * 0.55} ${W * 0.88} ${H * 0.62}C${W * 0.98} ${H * 0.85} ${W * 0.7} ${H * 0.98} ${W * 0.6} ` +
      `${H * 0.86}C${W * 0.5} ${H * 1.0} ${W * 0.28} ${H * 0.98} ${W * 0.2} ${H * 0.85}Z`,
    sun: (W, H) => {
      let d = `M${W * 0.25} ${H / 2}A${W * 0.25} ${H * 0.25} 0 1 1 ${W * 0.75} ${H / 2}A${W * 0.25} ${H * 0.25} 0 1 1 ${W * 0.25} ${H / 2}Z`;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4,
          c = Math.cos(a),
          sn = Math.sin(a),
          q = 0.06;
        d +=
          ` M${W / 2 + c * W * 0.32 - sn * W * q} ${H / 2 + sn * H * 0.32 + c * H * q}L${W / 2 + c * W * 0.5} ` +
          `${H / 2 + sn * H * 0.5}L${W / 2 + c * W * 0.32 + sn * W * q} ${H / 2 + sn * H * 0.32 - c * H * q}Z`;
      }
      return d;
    },
    moon: (W, H) => `M${W} 0A${W} ${H / 2} 0 0 0 ${W} ${H}A${W * 0.5} ${H / 2} 0 0 1 ${W} 0Z`,
    leftBracket: (W, H) => `M${W} 0Q0 0 0 ${H * 0.08}V${H * 0.92}Q0 ${H} ${W} ${H}`,
    rightBracket: (W, H) => `M0 0Q${W} 0 ${W} ${H * 0.08}V${H * 0.92}Q${W} ${H} 0 ${H}`,
    frame: (W, H) => {
      const k = Math.min(W, H) * 0.12;
      return `M0 0H${W}V${H}H0Z M${k} ${k}V${H - k}H${W - k}V${k}Z`;
    },
    bevel: (W, H) => {
      const k = Math.min(W, H) * 0.12;
      return `M0 0H${W}V${H}H0Z M${k} ${k}H${W - k}V${H - k}H${k}Z`;
    },
    plaque: (W, H) => {
      const k = Math.min(W, H) * 0.16;
      return `M${k} 0H${W - k}A${k} ${k} 0 0 0 ${W} ${k}V${H - k}A${k} ${k} 0 0 0 ${W - k} ${H}H${k}A${k} ${k} 0 0 0 0 ${H - k}V${k}A${k} ${k} 0 0 0 ${k} 0Z`;
    },
    snip1Rect: (W, H) => {
      const k = Math.min(W, H) * 0.17;
      return P([
        [0, 0],
        [W - k, 0],
        [W, k],
        [W, H],
        [0, H],
      ]);
    },
  };
  const STROKE_ONLY = new Set(["leftBracket", "rightBracket"]);

  NS.PresetShapes = Object.freeze({ PRESET_PATHS, STROKE_ONLY, polygon: P });
})(globalThis);
