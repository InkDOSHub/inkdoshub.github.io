// Small helpers to read the parts of a .docx package: unzip, elements by name, attributes, relations between parts.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Documents = global.InkDOS2Documents || {});

  const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  async function unzip(buffer) {
    if (!NS.PackageReader) throw new Error("Documents package reader is unavailable.");
    const pkg = await NS.PackageReader.open(buffer),
      map = new Map();
    for (const rec of pkg.ordered) map.set(rec.path, await pkg.read(rec.path));
    Object.defineProperty(map, "package", { value: pkg, enumerable: false });
    return map;
  }
  function decode(bytes) {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }
  function esc(s) {
    return String(s || "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
  }
  function val(el, name = "val") {
    if (!el) return "";
    return el.getAttributeNS(W_NS, name) || el.getAttribute("w:" + name) || el.getAttribute(name) || "";
  }
  function xml(bytes, context = "DOCX package part") {
    let text;
    try {
      text = decode(bytes);
    } catch (_) {
      throw new Error(context + " is not valid UTF-8 XML.");
    }
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error(context + " contains a forbidden DTD/entity declaration.");
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error(context + " contains malformed XML.");
    return doc;
  }
  function all(el, name) {
    return Array.from(el.getElementsByTagNameNS("*", name));
  }
  function first(el, name) {
    return el ? el.getElementsByTagNameNS("*", name)[0] || null : null;
  }
  function attr(el, name) {
    if (!el) return "";
    return el.getAttributeNS(R_NS, name) || el.getAttribute("r:" + name) || el.getAttribute(name) || "";
  }
  function parseRels(doc) {
    const out = {};
    all(doc, "Relationship").forEach((r) => {
      out[r.getAttribute("Id")] = r.getAttribute("Target");
    });
    return out;
  }
  function normalPath(base, target) {
    if (target.startsWith("/")) return target.slice(1);
    const bits = (base + "/" + target).split("/"),
      out = [];
    for (const b of bits) {
      if (!b || b === ".") continue;
      if (b === "..") out.pop();
      else out.push(b);
    }
    return out.join("/");
  }
  function num(v, fallback = 0) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  }
  function merge() {
    return Object.assign({}, ...Array.from(arguments).filter(Boolean));
  }
  function textOf(node) {
    return all(node, "t")
      .map((t) => t.textContent || "")
      .join("");
  }

  NS.DocxXml = Object.freeze({ first, val, num, xml, merge, all, attr, normalPath, textOf, esc, unzip, parseRels });
})(globalThis);
