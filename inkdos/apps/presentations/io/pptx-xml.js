// Small helpers to read the XML parts of a .pptx package: children by name, attributes, relations between parts, positions.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});

  const XML = "application/xml";
  function parseXml(text, label) {
    const d = new DOMParser().parseFromString(text, XML);
    if (d.querySelector("parsererror")) throw new Error(`Malformed ${label} XML.`);
    return d;
  }
  function kids(n, name) {
    return [...(n?.children || [])].filter((x) => x.localName === name);
  }
  function child(n, name) {
    return kids(n, name)[0] || null;
  }
  function all(n, name) {
    return [...(n?.getElementsByTagName("*") || [])].filter((x) => x.localName === name);
  }
  function first(n, name) {
    return all(n, name)[0] || null;
  }
  function attr(n, name, f = null) {
    if (!n) return f;
    for (const a of [...(n.attributes || [])]) if (a.localName === name) return a.value;
    return f;
  }
  function num(v, f = 0) {
    v = Number(v);
    return Number.isFinite(v) ? v : f;
  }
  function bool(v) {
    return v === "1" || v === "true";
  }
  function rid(n) {
    if (!n) return null;
    for (const a of [...(n.attributes || [])])
      if (
        ["id", "embed", "link"].includes(a.localName) &&
        (a.prefix === "r" || String(a.namespaceURI || "").includes("relationships"))
      )
        return a.value;
    return null;
  }
  function normalizePart(base, target) {
    if (!target) return "";
    if (target.startsWith("/")) return target.slice(1);
    const p = base.split("/");
    p.pop();
    for (const x of target.split("/")) {
      if (!x || x === ".") continue;
      x === ".." ? p.pop() : p.push(x);
    }
    return p.join("/");
  }
  function relsPath(part) {
    const p = part.split("/"),
      f = p.pop();
    return p.join("/") + "/_rels/" + f + ".rels";
  }
  async function relMap(zip, part) {
    const z = zip.file(relsPath(part));
    if (!z) return new Map();
    const d = parseXml(await z.async("text"), "relationships"),
      m = new Map();
    for (const r of all(d, "Relationship"))
      m.set(attr(r, "Id"), {
        target: normalizePart(part, attr(r, "Target", "")),
        type: attr(r, "Type", ""),
        external: attr(r, "TargetMode") === "External",
      });
    return m;
  }
  function directXfrm(node) {
    const spPr = child(node, "spPr") || child(node, "grpSpPr");
    return spPr ? child(spPr, "xfrm") : null;
  }
  function xfrmValues(x) {
    if (!x) return null;
    const off = child(x, "off"),
      ext = child(x, "ext");
    if (!off || !ext) return null;
    return {
      x: num(attr(off, "x")),
      y: num(attr(off, "y")),
      w: Math.max(1, num(attr(ext, "cx"), 1)),
      h: Math.max(1, num(attr(ext, "cy"), 1)),
      rot: num(attr(x, "rot")) / 60000,
      flipH: bool(attr(x, "flipH")),
      flipV: bool(attr(x, "flipV")),
    };
  }
  function hex(v) {
    v = String(v || "").replace(/^#/, "");
    return /^[0-9a-f]{6}$/i.test(v) ? "#" + v.toUpperCase() : null;
  }
  function ownAttr(n, name) {
    return attr(n, name, null);
  }

  NS.PptxXml = Object.freeze({
    child,
    attr,
    first,
    hex,
    num,
    all,
    kids,
    ownAttr,
    bool,
    xfrmValues,
    directXfrm,
    rid,
    parseXml,
    relMap,
  });
})(globalThis);
