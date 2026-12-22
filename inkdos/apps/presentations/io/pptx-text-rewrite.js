// Writes changed text into the XML of a .pptx slide, and new text boxes.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});

  const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
  const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
  const XML = "application/xml";
  function parseXml(text, label) {
    const d = new DOMParser().parseFromString(text, XML);
    if (d.querySelector("parsererror")) throw new Error(`Malformed ${label} XML.`);
    return d;
  }
  function all(n, name) {
    return [...(n?.getElementsByTagName("*") || [])].filter((x) => x.localName === name);
  }
  function kids(n, name) {
    return [...(n?.children || [])].filter((x) => x.localName === name);
  }
  function child(n, name) {
    return kids(n, name)[0] || null;
  }
  function attr(n, name, f = null) {
    if (!n) return f;
    for (const a of [...(n.attributes || [])]) if (a.localName === name) return a.value;
    return f;
  }
  function cNvPrOf(sp) {
    const nv = child(sp, "nvSpPr");
    return nv ? child(nv, "cNvPr") : null;
  }
  function graphicFrameCnvPr(frame) {
    const nv = child(frame, "nvGraphicFramePr");
    return nv ? child(nv, "cNvPr") : null;
  }
  function findShape(doc, shapeId) {
    const wanted = String(shapeId);
    return all(doc, "sp").find((sp) => String(attr(cNvPrOf(sp), "id", "")) === wanted) || null;
  }
  function findGraphicFrame(doc, shapeId) {
    const wanted = String(shapeId);
    return (
      all(doc, "graphicFrame").find((frame) => String(attr(graphicFrameCnvPr(frame), "id", "")) === wanted) || null
    );
  }
  function hexColor(value) {
    const v = String(value || "").replace(/^#/, "");
    return /^[0-9A-F]{6}$/i.test(v) ? v.toUpperCase() : null;
  }
  function normalizeTableStyleId(value) {
    const v = String(value || "").trim();
    return /^\{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$/i.test(v) ? v.toUpperCase() : null;
  }
  function q(doc, ns, name) {
    return doc.createElementNS(ns, name);
  }
  function removeChildrenByLocalName(node, names) {
    const set = new Set(names);
    for (const c of [...node.children]) if (set.has(c.localName)) c.remove();
  }
  function setBodyPr(doc, txBody, o) {
    let body = child(txBody, "bodyPr");
    if (!body) {
      body = q(doc, A, "a:bodyPr");
      txBody.insertBefore(body, txBody.firstChild);
    }
    const priorNorm = child(body, "normAutofit"),
      lineSpacingReduction = attr(priorNorm, "lnSpcReduction", "0");
    body.setAttribute("lIns", String(Math.max(0, Math.round(o.marginLeftEmu || 0))));
    body.setAttribute("rIns", String(Math.max(0, Math.round(o.marginRightEmu || 0))));
    body.setAttribute("tIns", String(Math.max(0, Math.round(o.marginTopEmu || 0))));
    body.setAttribute("bIns", String(Math.max(0, Math.round(o.marginBottomEmu || 0))));
    body.setAttribute("anchor", o.verticalAlign === "middle" ? "ctr" : o.verticalAlign === "bottom" ? "b" : "t");
    body.setAttribute("wrap", o.wrap === "none" ? "none" : "square");
    removeChildrenByLocalName(body, ["spAutoFit", "normAutofit", "noAutofit"]);
    if (o.autoFit === "shape") {
      body.appendChild(q(doc, A, "a:spAutoFit"));
    } else if (o.autoFit === "normal") {
      const n = q(doc, A, "a:normAutofit");
      n.setAttribute(
        "fontScale",
        String(Math.max(35000, Math.min(150000, Math.round((o.autoFitScale || 1) * 100000)))),
      );
      n.setAttribute("lnSpcReduction", lineSpacingReduction);
      body.appendChild(n);
    } else body.appendChild(q(doc, A, "a:noAutofit"));
    return body;
  }
  function spacingNode(doc, name, pct, pt) {
    if (pt == null && pct == null) return null;
    const outer = q(doc, A, `a:${name}`);
    if (pt != null) {
      const n = q(doc, A, "a:spcPts");
      n.setAttribute("val", String(Math.max(0, Math.round(Number(pt || 0) * 100))));
      outer.appendChild(n);
    } else {
      const n = q(doc, A, "a:spcPct");
      n.setAttribute("val", String(Math.max(20000, Math.min(400000, Math.round(Number(pct || 1) * 100000)))));
      outer.appendChild(n);
    }
    return outer;
  }
  function runPr(doc, r) {
    const rp = q(doc, A, "a:rPr");
    rp.setAttribute("lang", "en-US");
    rp.setAttribute("sz", String(Math.max(500, Math.min(14400, Math.round(Number(r.fontSizePt || 24) * 100)))));
    if (Number.isFinite(Number(r.charSpacingPt)) && Math.abs(Number(r.charSpacingPt)) > 0.0001)
      rp.setAttribute("spc", String(Math.round(Number(r.charSpacingPt) * 100)));
    if (r.bold) rp.setAttribute("b", "1");
    if (r.italic) rp.setAttribute("i", "1");
    if (r.underline) rp.setAttribute("u", "sng");
    const color = hexColor(r.color);
    if (color) {
      const sf = q(doc, A, "a:solidFill"),
        sr = q(doc, A, "a:srgbClr");
      sr.setAttribute("val", color);
      sf.appendChild(sr);
      rp.appendChild(sf);
    }
    if (r.fontFamily) {
      const latin = q(doc, A, "a:latin");
      latin.setAttribute("typeface", String(r.fontFamily));
      rp.appendChild(latin);
    }
    return rp;
  }
  function appendTextRun(doc, p, r, text) {
    const run = q(doc, A, "a:r");
    run.appendChild(runPr(doc, r));
    const t = q(doc, A, "a:t");
    if (/^\s|\s$| {2,}/.test(text)) t.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
    t.textContent = text;
    run.appendChild(t);
    p.appendChild(run);
  }
  function appendBreak(doc, p, r) {
    const br = q(doc, A, "a:br");
    br.appendChild(runPr(doc, r));
    p.appendChild(br);
  }
  function paragraphNode(doc, p, o) {
    const pn = q(doc, A, "a:p"),
      pp = q(doc, A, "a:pPr");
    const algn = { left: "l", center: "ctr", right: "r", justify: "just" }[p.align || o.align || "left"];
    if (algn) pp.setAttribute("algn", algn);
    if (p.level) pp.setAttribute("lvl", String(Math.max(0, Math.min(8, Number(p.level) || 0))));
    if (p.bullet) {
      const bu = q(doc, A, "a:buChar");
      bu.setAttribute("char", String(p.bullet || "•").slice(0, 8));
      pp.appendChild(bu);
    }
    const ln =
      p.lineSpacingPt != null
        ? spacingNode(doc, "lnSpc", null, p.lineSpacingPt)
        : p.lineSpacing != null && Math.abs(Number(p.lineSpacing) - 1) > 0.001
          ? spacingNode(doc, "lnSpc", p.lineSpacing, null)
          : null;
    if (ln) pp.appendChild(ln);
    if (Number(p.spaceBeforePt) > 0) pp.appendChild(spacingNode(doc, "spcBef", null, p.spaceBeforePt));
    if (Number(p.spaceAfterPt) > 0) pp.appendChild(spacingNode(doc, "spcAft", null, p.spaceAfterPt));
    pn.appendChild(pp);
    const runs =
      Array.isArray(p.runs) && p.runs.length
        ? p.runs
        : [
            {
              text: "",
              fontSizePt: o.fontSizePt || 24,
              bold: o.bold,
              italic: o.italic,
              color: o.color,
              fontFamily: o.fontFamily,
            },
          ];
    for (const r of runs) {
      const parts = String(r.text ?? "").split("\n");
      parts.forEach((part, i) => {
        if (i) appendBreak(doc, pn, r);
        appendTextRun(doc, pn, r, part);
      });
    }
    const last = runs[runs.length - 1] || {};
    const end = q(doc, A, "a:endParaRPr");
    end.setAttribute("lang", "en-US");
    end.setAttribute(
      "sz",
      String(Math.max(500, Math.min(14400, Math.round(Number(last.fontSizePt || o.fontSizePt || 24) * 100)))),
    );
    pn.appendChild(end);
    return pn;
  }
  function rewriteTextBody(doc, txBody, o) {
    setBodyPr(doc, txBody, o);
    let list = child(txBody, "lstStyle");
    if (!list) {
      list = q(doc, A, "a:lstStyle");
      const body = child(txBody, "bodyPr");
      body?.after(list);
    }
    for (const p of kids(txBody, "p")) p.remove();
    const pars =
      Array.isArray(o.paragraphs) && o.paragraphs.length
        ? o.paragraphs
        : NS.PresentationModel.normalizeParagraphs(null, o.text, o);
    for (const p of pars) txBody.appendChild(paragraphNode(doc, p, o));
  }
  function setXmlText(node, text) {
    const XMLNS = "http://www.w3.org/XML/1998/namespace";
    node.textContent = text;
    if (/^\s|\s$| {2,}/.test(text)) node.setAttributeNS(XMLNS, "xml:space", "preserve");
    else node.removeAttributeNS(XMLNS, "space");
  }
  function textNodesOfParagraph(p) {
    return all(p, "t");
  }
  function ensureParagraphTextNode(doc, p) {
    let nodes = textNodesOfParagraph(p);
    if (nodes.length) return nodes;
    const run = q(doc, A, "a:r"),
      t = q(doc, A, "a:t"),
      end = child(p, "endParaRPr");
    run.appendChild(t);
    p.insertBefore(run, end || null);
    return [t];
  }
  function rewriteCellPlainText(doc, txBody, value) {
    const lines = String(value ?? "")
      .replace(/\r/g, "")
      .split("\n");
    let paragraphs = kids(txBody, "p");
    if (!paragraphs.length) {
      const p = q(doc, A, "a:p");
      p.appendChild(q(doc, A, "a:endParaRPr"));
      txBody.appendChild(p);
      paragraphs = [p];
    }
    const template = paragraphs[paragraphs.length - 1];
    while (paragraphs.length < lines.length) {
      const clone = template.cloneNode(true);
      txBody.appendChild(clone);
      paragraphs.push(clone);
    }
    while (paragraphs.length > lines.length) {
      paragraphs.pop().remove();
    }
    paragraphs.forEach((p, index) => {
      const nodes = ensureParagraphTextNode(doc, p);
      setXmlText(nodes[0], lines[index] ?? "");
      for (let i = 1; i < nodes.length; i++) setXmlText(nodes[i], "");
    });
  }
  function makeInsertedShape(doc, o, shapeId, name) {
    const sp = q(doc, P, "p:sp"),
      nv = q(doc, P, "p:nvSpPr"),
      cnv = q(doc, P, "p:cNvPr"),
      csp = q(doc, P, "p:cNvSpPr"),
      nvp = q(doc, P, "p:nvPr");
    cnv.setAttribute("id", String(shapeId));
    cnv.setAttribute("name", name);
    csp.setAttribute("txBox", "1");
    nv.append(cnv, csp, nvp);
    sp.appendChild(nv);
    const spPr = q(doc, P, "p:spPr"),
      x = q(doc, A, "a:xfrm"),
      off = q(doc, A, "a:off"),
      ext = q(doc, A, "a:ext");
    off.setAttribute("x", String(Math.round(o.x || 0)));
    off.setAttribute("y", String(Math.round(o.y || 0)));
    ext.setAttribute("cx", String(Math.max(1, Math.round(o.w || 1))));
    ext.setAttribute("cy", String(Math.max(1, Math.round(o.h || 1))));
    if (o.rotation) x.setAttribute("rot", String(Math.round(Number(o.rotation) * 60000)));
    x.append(off, ext);
    spPr.appendChild(x);
    const geom = q(doc, A, "a:prstGeom");
    geom.setAttribute("prst", "rect");
    geom.appendChild(q(doc, A, "a:avLst"));
    spPr.appendChild(geom);
    spPr.appendChild(q(doc, A, "a:noFill"));
    const ln = q(doc, A, "a:ln");
    ln.appendChild(q(doc, A, "a:noFill"));
    spPr.appendChild(ln);
    sp.appendChild(spPr);
    const tx = q(doc, P, "p:txBody");
    tx.appendChild(q(doc, A, "a:bodyPr"));
    tx.appendChild(q(doc, A, "a:lstStyle"));
    rewriteTextBody(doc, tx, o);
    sp.appendChild(tx);
    return sp;
  }
  function maxShapeId(doc) {
    let max = 1;
    for (const c of all(doc, "cNvPr")) {
      const n = Number(attr(c, "id", 0));
      if (Number.isFinite(n)) max = Math.max(max, n);
    }
    return max;
  }

  NS.PptxTextRewrite = Object.freeze({
    hexColor,
    normalizeTableStyleId,
    child,
    rewriteCellPlainText,
    kids,
    all,
    attr,
    q,
    A,
    removeChildrenByLocalName,
    parseXml,
    findShape,
    rewriteTextBody,
    findGraphicFrame,
    maxShapeId,
    makeInsertedShape,
  });
})(globalThis);
