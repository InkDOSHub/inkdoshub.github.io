// The tree of records of an old PowerPoint file: how to walk it, the numbers of the record types, slide size and plain text.
// "reading" holds what belongs to the file being read at the moment.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { MAX_RECORDS, u16, u32, clean, utf16, ansi } = NS.PptBytes;

  const RT = {
    Document: 1000,
    DocumentAtom: 1001,
    Slide: 1006,
    SlideAtom: 1007,
    MainMaster: 1016,
    SlidePersistAtom: 1011,
    SlideListWithText: 4080,
    TextHeader: 3999,
    TextChars: 4000,
    StyleTextProp: 4001,
    TextBytes: 4008,
    PersistDirectory: 6002,
    UserEditAtom: 4085,
    OutlineTextRef: 3998,
    HeadersFooters: 4057,
    HeadersFootersAtom: 4058,
    CString: 4026,
    FontCollection: 2005,
    FontEntity: 4023,
  };
  const ES = { SpContainer: 0xf004, Sp: 0xf00a, Opt: 0xf00b, ClientTextbox: 0xf00d, ClientAnchor: 0xf010 };
  function records(bytes, cap = MAX_RECORDS) {
    const out = [];
    let o = 0;
    while (o + 8 <= bytes.length && out.length < cap) {
      const opt = u16(bytes, o),
        type = u16(bytes, o + 2),
        len = u32(bytes, o + 4);
      if (len > bytes.length - o - 8) break;
      out.push({ offset: o, opt, type, data: bytes.subarray(o + 8, o + 8 + len) });
      o += 8 + len;
    }
    return out;
  }
  function children(record) {
    return record?.data ? records(record.data) : [];
  }
  function descendants(record, test, out = []) {
    for (const ch of children(record)) {
      if (test(ch)) out.push(ch);
      if ((ch.opt & 0xf) === 0xf) descendants(ch, test, out);
    }
    return out;
  }
  function firstChild(record, type) {
    return children(record).find((r) => r.type === type) || null;
  }
  function firstDesc(record, type) {
    return descendants(record, (r) => r.type === type, [])[0] || null;
  }
  function geometryFromDocument(documentContainer) {
    const atom = firstChild(documentContainer, RT.DocumentAtom) || firstDesc(documentContainer, RT.DocumentAtom);
    if (!atom || atom.data.length < 16) return { wMaster: 5760, hMaster: 4320 };
    const candidates = [
      [0, 4],
      [8, 12],
    ];
    for (const [wo, ho] of candidates) {
      if (atom.data.length >= ho + 4) {
        const w = Math.abs(u32(atom.data, wo)),
          h = Math.abs(u32(atom.data, ho));
        if (w >= 1000 && w <= 20000 && h >= 700 && h <= 15000) return { wMaster: w, hMaster: h };
      }
    }
    return { wMaster: 5760, hMaster: 4320 };
  }
  const toEmu = (v) => Math.round(Number(v || 0) * (914400 / 576));
  function textOf(textbox) {
    if (!textbox) return "";
    const parts = [];
    for (const r of descendants(textbox, (x) => x.type === RT.TextChars || x.type === RT.TextBytes, [])) {
      const s = clean(r.type === RT.TextChars ? utf16(r.data) : ansi(r.data));
      if (s) parts.push(s);
    }
    return parts.join("\n").slice(0, 300000);
  }
  function textHeaderType(textbox) {
    const h = firstChild(textbox, RT.TextHeader) || firstDesc(textbox, RT.TextHeader);
    return h && h.data.length >= 4 ? u32(h.data, 0) : 4;
  }
  function officeProps(optRecord) {
    const props = {};
    if (!optRecord) return props;
    const count = Math.min(optRecord.opt >>> 4, Math.floor(optRecord.data.length / 6));
    for (let i = 0; i < count; i++) {
      const o = i * 6,
        raw = u16(optRecord.data, o);
      props[raw & 0x3fff] = { value: u32(optRecord.data, o + 2), complex: !!(raw & 0x8000) };
    }
    return props;
  }
  // What belongs to the file being read. diagnostics: what the reader skipped or simplified (fidelity tooling).
  const reading = { masterStyles: null, pendingPictures: null, diagnostics: null };
  const diag = (group, key) => {
    if (!reading.diagnostics) return;
    const g = (reading.diagnostics[group] = reading.diagnostics[group] || {});
    g[key] = (g[key] || 0) + 1;
  };

  NS.PptRecords = Object.freeze({
    descendants,
    RT,
    firstChild,
    firstDesc,
    reading,
    children,
    diag,
    ES,
    toEmu,
    records,
    officeProps,
    textOf,
    textHeaderType,
    geometryFromDocument,
  });
})(globalThis);
