// Writes the comments of a sheet, with the drawing part that Excel wants for them.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const { SHEET_NS, escapeXml, decodeRef, xml, localAll, serializeXml, relsPathFor, PKG_REL, normalizePath } =
    NS.XlsxXml;

  function commentXml([ref, cell], authors) {
    const author = authors.indexOf(cell.comment.author || "InkDOS");
    return (
      `<comment ref="${ref}" authorId="${author}"><text>` +
      `<t xml:space="preserve">${escapeXml(cell.comment.text)}</t></text></comment>`
    );
  }
  function commentPartXml(comments) {
    const authors = [...new Set(comments.map(([, c]) => c.comment.author || "InkDOS"))];
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><comments xmlns="${SHEET_NS}"><authors>` +
      `${authors.map((a) => `<author>${escapeXml(a)}</author>`).join("")}</authors><commentList>` +
      comments.map((entry) => commentXml(entry, authors)).join("") +
      "</commentList></comments>"
    );
  }
  function commentVmlXml(comments) {
    const shapes = comments
      .map(([ref], i) => {
        const p = decodeRef(ref);
        return (
          `<v:shape id="_x0000_s${1025 + i}" type="#_x0000_t202" style="position:absolute;margin-left:80pt;margin-top:5pt;width:108pt;height:59.25pt;` +
          `z-index:${i + 1};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto"><v:fill color2="#ffffe1"/>` +
          `<v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto">` +
          `<div style="text-align:left"/></v:textbox><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>` +
          `${p.c}, 15, ${p.r}, 2, ${p.c + 2}, 31, ${p.r + 3}, 1</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${p.r}</x:Row><x:Column>${p.c}</x:Column>` +
          "</x:ClientData></v:shape>"
        );
      })
      .join("");
    return (
      '<?xml version="1.0" encoding="UTF-8"?><xml xmlns:v="urn:schemas-microsoft-com:vml" ' +
      'xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">' +
      '<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout>' +
      '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe">' +
      '<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>' +
      `${shapes}</xml>`
    );
  }
  async function ensureCommentContentType(zip, commentPath, present) {
    const path = "[Content_Types].xml",
      raw = await zip.file(path)?.async("text");
    if (!raw) return;
    const doc = xml(raw, path),
      root = doc.documentElement,
      part = "/" + commentPath;
    for (const n of [...localAll(root, "Override")]) if (n.getAttribute("PartName") === part && !present) n.remove();
    if (present && !localAll(root, "Override").some((n) => n.getAttribute("PartName") === part)) {
      const n = doc.createElementNS(root.namespaceURI, "Override");
      n.setAttribute("PartName", part);
      n.setAttribute("ContentType", "application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml");
      root.appendChild(n);
    }
    zip.file(path, serializeXml(doc), { createFolders: false });
  }
  async function syncCommentParts(zip, sheet) {
    const comments = [...sheet.cells].filter(([, c]) => c?.comment?.text),
      relsPath = relsPathFor(sheet.path);
    let raw = await zip.file(relsPath)?.async("text"),
      doc = raw
        ? xml(raw, relsPath)
        : xml(
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${PKG_REL}"></Relationships>`,
            relsPath,
          ),
      root = doc.documentElement;
    let commentsRel = localAll(root, "Relationship").find((r) => (r.getAttribute("Type") || "").endsWith("/comments")),
      vmlRel = localAll(root, "Relationship").find((r) => (r.getAttribute("Type") || "").endsWith("/vmlDrawing"));
    const sheetNo = (sheet.path.match(/sheet(\d+)\.xml$/) || [])[1] || "1",
      commentPath = commentsRel
        ? normalizePath(sheet.path, commentsRel.getAttribute("Target") || "")
        : `xl/comments${sheetNo}.xml`,
      vmlPath = vmlRel
        ? normalizePath(sheet.path, vmlRel.getAttribute("Target") || "")
        : `xl/drawings/vmlDrawing${sheetNo}.vml`;
    if (!comments.length) {
      if (commentsRel) {
        commentsRel.remove();
        zip.remove(commentPath);
      }
      await ensureCommentContentType(zip, commentPath, false);
      if (vmlRel) {
        vmlRel.remove();
        zip.remove(vmlPath);
      }
      if (root.children.length) zip.file(relsPath, serializeXml(doc), { createFolders: true });
      else zip.remove(relsPath);
      return "";
    }
    const used = new Set(localAll(root, "Relationship").map((r) => r.getAttribute("Id") || ""));
    const nextRid = (prefix) => {
      let n = 1;
      while (used.has(prefix + n)) n++;
      const id = prefix + n;
      used.add(id);
      return id;
    };
    if (!commentsRel) {
      commentsRel = doc.createElementNS(PKG_REL, "Relationship");
      commentsRel.setAttribute("Id", nextRid("rIdComments"));
      commentsRel.setAttribute("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments");
      commentsRel.setAttribute("Target", `../comments${sheetNo}.xml`);
      root.appendChild(commentsRel);
    }
    if (!vmlRel) {
      vmlRel = doc.createElementNS(PKG_REL, "Relationship");
      vmlRel.setAttribute("Id", nextRid("rIdVml"));
      vmlRel.setAttribute("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing");
      vmlRel.setAttribute("Target", `../drawings/vmlDrawing${sheetNo}.vml`);
      root.appendChild(vmlRel);
    }
    zip.file(commentPath, commentPartXml(comments), { createFolders: true });
    zip.file(vmlPath, commentVmlXml(comments), { createFolders: true });
    await ensureCommentContentType(zip, commentPath, true);
    zip.file(relsPath, serializeXml(doc), { createFolders: true });
    return vmlRel.getAttribute("Id") || "";
  }

  NS.XlsxComments = Object.freeze({ commentPartXml, syncCommentParts });
})(window);
