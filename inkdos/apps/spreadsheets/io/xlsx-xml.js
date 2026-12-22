// Small helpers for the XML parts of an .xlsx package: elements by name, cell addresses, sizes, comparing cells.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});

  const SHEET_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
  function xml(text, context = "XLSX package part") {
    if (global.InkDOS2SpreadsheetPackageValidator)
      return global.InkDOS2SpreadsheetPackageValidator.parseXml(text, context);
    if (/<!DOCTYPE\b|<!ENTITY\b/i.test(String(text || ""))) throw new Error("Forbidden XML declaration in " + context);
    const d = new DOMParser().parseFromString(text, "application/xml");
    if (d.querySelector("parsererror")) throw new Error("Invalid XML in " + context);
    return d;
  }
  function serializeXml(doc) {
    return new XMLSerializer().serializeToString(doc);
  }
  function childText(node, name) {
    if (!node) return "";
    for (let n = node.firstElementChild; n; n = n.nextElementSibling) if (n.localName === name) return n.textContent;
    return "";
  }
  function children(node, name) {
    return node ? [...node.children].filter((x) => x.localName === name) : [];
  }
  function localOne(node, name) {
    return node ? node.getElementsByTagNameNS("*", name)[0] : null;
  }
  // First element with this name in a worksheet outside <sheetData> (none of these sheet-level parts can be inside
  // it): searching the whole document walked every cell of large sheets for each part that is absent.
  function sheetPart(doc, name) {
    const root = doc?.documentElement;
    if (!root) return null;
    for (let n = root.firstElementChild; n; n = n.nextElementSibling) {
      if (n.localName === name) return n;
      if (n.localName === "sheetData") continue;
      const hit = n.getElementsByTagNameNS("*", name)[0];
      if (hit) return hit;
    }
    return null;
  }
  function localAll(node, name) {
    return node ? [...node.getElementsByTagNameNS("*", name)] : [];
  }
  function create(doc, name, ns = SHEET_NS) {
    return doc.createElementNS(ns, name);
  }
  function colName(n) {
    let s = "";
    while (n >= 0) {
      s = String.fromCharCode((n % 26) + 65) + s;
      n = Math.floor(n / 26) - 1;
    }
    return s;
  }
  function decodeRef(ref) {
    const m = /^([A-Z]+)(\d+)$/i.exec(ref || "A1");
    if (!m) return { r: 0, c: 0 };
    let c = 0;
    for (const ch of m[1].toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64;
    return { r: +m[2] - 1, c: c - 1 };
  }
  function encodeRef(r, c) {
    return colName(c) + (r + 1);
  }
  function decodeRange(s) {
    const [a, b = a] = (s || "A1").split(":");
    const p1 = decodeRef(a.replace(/\$/g, "")),
      p2 = decodeRef(b.replace(/\$/g, ""));
    return { r1: Math.min(p1.r, p2.r), c1: Math.min(p1.c, p2.c), r2: Math.max(p1.r, p2.r), c2: Math.max(p1.c, p2.c) };
  }
  function escapeXml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function normalizePath(base, target) {
    if (!target) return "";
    if (target.startsWith("/")) return target.slice(1);
    const parts = base.split("/").slice(0, -1).concat(target.split("/")),
      out = [];
    for (const part of parts) {
      if (!part || part === ".") continue;
      if (part === "..") out.pop();
      else out.push(part);
    }
    return out.join("/");
  }
  function relsPathFor(path) {
    const a = path.split("/"),
      name = a.pop();
    return a.concat(["_rels", name + ".rels"]).join("/");
  }
  function emuPx(v) {
    return (+v || 0) / 9525;
  }
  function widthPx(w) {
    const n = +w || 8.43;
    return Math.max(18, Math.min(720, Math.floor(n * 7 + 5)));
  }
  function pxWidth(px) {
    return Math.max(0.1, (Math.max(18, +px || 68) - 5) / 7);
  }
  function heightPx(h) {
    return Math.max(12, Math.min(420, Math.round((+h || 15) * 1.333)));
  }
  function pxHeight(px) {
    return Math.max(1, (+px || 20) / 1.333);
  }
  function sameObject(a, b) {
    return JSON.stringify(a || {}) === JSON.stringify(b || {});
  }
  function cloneCell(cell) {
    if (!cell) return null;
    return {
      v: cell.v,
      f: cell.f || "",
      styleId: +(cell.styleId || 0),
      style: cell.style ? JSON.parse(JSON.stringify(cell.style)) : {},
      t: cell.t || "",
      display: cell.display ?? "",
      hyperlink: cell.hyperlink ? JSON.parse(JSON.stringify(cell.hyperlink)) : null,
      comment: cell.comment ? JSON.parse(JSON.stringify(cell.comment)) : null,
    };
  }
  function sameCell(a, b) {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return (
      String(a.f || "") === String(b.f || "") &&
      String(a.t || "") === String(b.t || "") &&
      Number(a.styleId || 0) === Number(b.styleId || 0) &&
      JSON.stringify(a.style || {}) === JSON.stringify(b.style || {}) &&
      String(a.v ?? "") === String(b.v ?? "") &&
      JSON.stringify(a.hyperlink || null) === JSON.stringify(b.hyperlink || null) &&
      JSON.stringify(a.comment || null) === JSON.stringify(b.comment || null)
    );
  }

  NS.XlsxXml = Object.freeze({
    decodeRange,
    encodeRef,
    localAll,
    childText,
    xml,
    localOne,
    children,
    relsPathFor,
    REL,
    normalizePath,
    emuPx,
    decodeRef,
    colName,
    cloneCell,
    sheetPart,
    widthPx,
    heightPx,
    create,
    sameCell,
    pxHeight,
    sameObject,
    pxWidth,
    PKG_REL,
    serializeXml,
    SHEET_NS,
    escapeXml,
  });
})(window);
