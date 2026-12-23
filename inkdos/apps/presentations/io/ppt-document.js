// Finds the current slides, masters and outline texts of an old PowerPoint file, which may hold older versions of itself.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { concat, u32, clean, utf16, u16, i16 } = NS.PptBytes;
  const { children, RT, ES, firstChild, records, diag } = NS.PptRecords;

  const PPT_STREAM = "PowerPoint Document",
    PICTURES_STREAM = "Pictures";
  // Live records (MS-PPT 2.1.2): Current User -> newest UserEditAtom -> edit chain of PersistDirectoryAtoms
  // (newest entry wins) -> the Document, the slide list (instance 0) and the master list (instance 1, main
  // masters and title masters). A file saved incrementally also holds stale copies of slides; only these count.
  // Placeholder text often lives in the slide list, not in the shape: the shape's ClientTextbox holds an
  // OutlineTextRefAtom (index n) pointing at the n-th text block (TextHeaderAtom + chars + style atoms) that
  // follows the slide's SlidePersistAtom (MS-PPT 2.9.75). Blocks are rebuilt as stand-alone textbox records.
  function outlineTexts(list) {
    const out = [];
    if (!list) return out;
    let cur = null,
      block = null;
    for (const r of children(list)) {
      if (r.type === RT.SlidePersistAtom) {
        cur = [];
        out.push(cur);
        block = null;
        continue;
      }
      if (!cur) continue;
      if (r.type === RT.TextHeader) {
        block = [];
        cur.push(block);
      }
      if (block) block.push(r);
    }
    return out.map((blocks) =>
      blocks.map((rs) => {
        const parts = rs.map((r) => {
          const b = new Uint8Array(8 + r.data.length),
            v = new DataView(b.buffer);
          v.setUint16(0, r.opt, true);
          v.setUint16(2, r.type, true);
          v.setUint32(4, r.data.length, true);
          b.set(r.data, 8);
          return b;
        });
        return { offset: 0, opt: 0xf, type: ES.ClientTextbox, data: concat(parts) };
      }),
    );
  }
  function outlineTextbox(container, textbox) {
    const ref = textbox && firstChild(textbox, RT.OutlineTextRef);
    if (!ref || ref.data.length < 4) return textbox;
    const blocks = container && container.__outline,
      block = blocks && blocks[u32(ref.data, 0)];
    return block || textbox;
  }
  // The PowerPoint 97+ document stream: with several candidates, the first that yields a live Document, else one holding a Document record.
  function pickDocumentStream(cfb) {
    const docs = cfb.streams(PPT_STREAM),
      users = cfb.streams("Current User");
    let fallback = null;
    for (const stream of docs) {
      const top = records(stream);
      for (const cu of users.length ? users : [null]) {
        const live = cu ? liveRecords(cfb, stream, cu) : null;
        if (live) return { stream, top, live };
      }
      if (!fallback && top.some((r) => r.type === RT.Document)) fallback = { stream, top, live: null };
    }
    return fallback || { stream: docs[0] || null, top: docs[0] ? records(docs[0]) : [], live: null };
  }
  // Slide footer, date and number (MS-PPT HeadersFootersContainer, instance 3): flags and strings from the slide's
  // own container or the document's; drawn in the master's MasterDate (7) / MasterSlideNumber (8) / MasterFooter (9) placeholders.
  function headersFooters(container) {
    const hf = container && children(container).find((r) => r.type === RT.HeadersFooters && r.opt >>> 4 === 3);
    if (!hf) return null;
    const atom = firstChild(hf, RT.HeadersFootersAtom),
      str = (inst) => {
        const c = children(hf).find((r) => r.type === RT.CString && r.opt >>> 4 === inst);
        return c ? clean(utf16(c.data)) : "";
      };
    return {
      flags: atom && atom.data.length >= 4 ? u16(atom.data, 2) : 0,
      formatId: atom && atom.data.length >= 2 ? i16(atom.data, 0) : 0,
      userDate: str(0),
      footer: str(2),
    };
  }
  function recordAt(bytes, o) {
    if (!(o >= 0) || o + 8 > bytes.length) return null;
    const len = u32(bytes, o + 4);
    if (len > bytes.length - o - 8) return null;
    return { offset: o, opt: u16(bytes, o), type: u16(bytes, o + 2), data: bytes.subarray(o + 8, o + 8 + len) };
  }
  function liveRecords(cfb, stream, cu = cfb.stream("Current User")) {
    try {
      if (!cu || cu.length < 20) return null;
      let off = u32(cu, 16),
        docRef = null;
      const map = new Map(),
        seen = new Set();
      while (off > 0 && !seen.has(off) && seen.size < 4096) {
        seen.add(off);
        const ue = recordAt(stream, off);
        if (!ue || ue.type !== RT.UserEditAtom || ue.data.length < 20) break;
        if (docRef == null) docRef = u32(ue.data, 16);
        const pd = recordAt(stream, u32(ue.data, 12));
        if (pd && pd.type === RT.PersistDirectory) {
          const d = pd.data;
          let p = 0;
          while (p + 4 <= d.length) {
            const h = u32(d, p),
              id = h & 0xfffff,
              n = h >>> 20;
            p += 4;
            for (let k = 0; k < n && p + 4 <= d.length; k++, p += 4) if (!map.has(id + k)) map.set(id + k, u32(d, p));
          }
        }
        off = u32(ue.data, 8);
      }
      const doc = docRef != null && map.has(docRef) ? recordAt(stream, map.get(docRef)) : null;
      if (!doc || doc.type !== RT.Document) return null;
      const refs = (inst) => {
        const l = children(doc).find((r) => r.type === RT.SlideListWithText && r.opt >>> 4 === inst);
        return l
          ? children(l)
              .filter((r) => r.type === RT.SlidePersistAtom && r.data.length >= 16)
              .map((r) => ({
                rec: map.has(u32(r.data, 0)) ? recordAt(stream, map.get(u32(r.data, 0))) : null,
                id: u32(r.data, 12),
              }))
          : [];
      };
      const outline = outlineTexts(children(doc).find((r) => r.type === RT.SlideListWithText && r.opt >>> 4 === 0)),
        slides = refs(0)
          .map((x, i) => {
            if (x.rec && outline[i]) x.rec.__outline = outline[i];
            return x.rec;
          })
          .filter((r) => r && r.type === RT.Slide),
        masterById = new Map();
      for (const x of refs(1))
        if (x.rec && (x.rec.type === RT.MainMaster || x.rec.type === RT.Slide)) masterById.set(x.id, x.rec);
      diag("structure", slides.length ? "persist-directory" : "record-scan");
      return { doc, slides, masterById };
    } catch (_) {
      return null;
    }
  }
  function masterLookup(documentContainer, masters) {
    const list = children(documentContainer).find((r) => r.type === RT.SlideListWithText && r.opt >>> 4 === 1),
      map = new Map();
    if (!list) return map;
    const refs = children(list).filter((r) => r.type === RT.SlidePersistAtom);
    refs.forEach((ref, i) => {
      if (ref.data.length >= 16 && masters[i]) map.set(u32(ref.data, 12), masters[i]);
    });
    return map;
  }
  function slideMasterId(slide) {
    const atom = firstChild(slide, RT.SlideAtom);
    return atom && atom.data.length >= 16 ? u32(atom.data, 12) : null;
  }
  // SlideAtom slideFlags fMasterBackground (0x4): the slide shows its master's background even when it keeps its own background shape.
  function followMasterBackground(slide) {
    const atom = firstChild(slide, RT.SlideAtom);
    return !!atom && atom.data.length >= 24 && !!(u16(atom.data, 20) & 4);
  }
  function followMasterObjects(slide) {
    const atom = firstChild(slide, RT.SlideAtom);
    return !atom || atom.data.length < 24 || !!(u32(atom.data, 20) & 1);
  }

  NS.PptDocument = Object.freeze({
    outlineTextbox,
    pickDocumentStream,
    PICTURES_STREAM,
    masterLookup,
    headersFooters,
    slideMasterId,
    followMasterObjects,
    followMasterBackground,
  });
})(globalThis);
