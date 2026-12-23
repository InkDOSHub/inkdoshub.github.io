// InkTools, finding a tool: by its id, its icon, its color.
const ToolList = (function () {
  "use strict";
  const { ICONS, KINDS, TOOLS, SAME, POPULAR, GROUPS, COLORS, COLOR_OF } = ToolData;

  const $ = (id) => document.getElementById(id);

  const svg = (k) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (ICONS[k] || ICONS.doc) + '"/></svg>';

  const BY = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

  const color = (route) => {
    const n = COLOR_OF[route] || "blue";
    return "--c1:" + COLORS[n][0] + ";--k:" + COLORS[n][1];
  };
  const info = (route) => (route === "" ? { k: "top", ic: "home", name: "Start", tip: "" } : BY[route]);

  return { $, svg, KINDS, TOOLS, BY, SAME, POPULAR, GROUPS, color, info };
})();
