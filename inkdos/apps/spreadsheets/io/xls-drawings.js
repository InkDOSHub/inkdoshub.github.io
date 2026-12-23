// The pictures and shapes of an old Excel file (Office drawing records).
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});
  const { bytesView, u16, u32, concat, utf16, cp1252, cleanText } = NS.XlsBytes;

  function trimPng(bytes) {
    for (let i = 8; i + 12 <= bytes.length; ) {
      const v = bytesView(bytes),
        len = u32be(v, i),
        type = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
      const end = i + 12 + len;
      if (end > bytes.length) break;
      if (type === "IEND") return bytes.slice(0, end);
      i = end;
    }
    return bytes;
  }
  function u32be(v, o) {
    return v.getUint32(o, false);
  }
  function trimJpeg(bytes) {
    for (let i = 2; i + 1 < bytes.length; i++)
      if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) return bytes.slice(0, i + 2);
    return bytes;
  }
  function imagePayload(bytes) {
    const signatures = [
      { sig: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], mime: "image/png", ext: "png" },
      { sig: [0xff, 0xd8, 0xff], mime: "image/jpeg", ext: "jpg" },
      { sig: [0x42, 0x4d], mime: "image/bmp", ext: "bmp" },
    ];
    for (const x of signatures) {
      outer: for (let i = 0; i <= bytes.length - x.sig.length; i++) {
        for (let j = 0; j < x.sig.length; j++) if (bytes[i + j] !== x.sig[j]) continue outer;
        let data = bytes.slice(i);
        if (x.ext === "png") data = trimPng(data);
        if (x.ext === "jpg") data = trimJpeg(data);
        return { bytes: data, mime: x.mime, extension: x.ext };
      }
    }
    return null;
  }
  function isEscher(data) {
    if (data.length < 8) return false;
    const v = bytesView(data),
      t = u16(v, 2);
    return t >= 0xf000 && t <= 0xf1ff;
  }
  function artRecords(data, start = 0, end = data.length) {
    const out = [];
    let p = start;
    while (p + 8 <= end) {
      const v = bytesView(data.subarray(p, p + 8)),
        vi = u16(v, 0),
        type = u16(v, 2),
        len = u32(v, 4),
        q = p + 8 + len;
      if (q > end) break;
      out.push({ offset: p, vi, type, data: data.subarray(p + 8, q) });
      p = q;
    }
    return out;
  }
  function walkArt(data, out = []) {
    for (const r of artRecords(data)) {
      out.push(r);
      if ((r.vi & 15) === 15) walkArt(r.data, out);
    }
    return out;
  }
  function parseGlobalImages(globalRecords) {
    const chunks = [];
    let started = false;
    for (const r of globalRecords) {
      if (!started) {
        if (r.type === 0x00eb) {
          started = true;
          chunks.push(r.data);
        }
      } else if (r.type === 0x00eb || r.type === 0x003c) chunks.push(r.data);
      else break;
    }
    if (!chunks.length) return [];
    const all = walkArt(concat(chunks)),
      images = [];
    for (const r of all) {
      if (r.type !== 0xf007 || r.data.length < 44) continue;
      const nameLen = r.data[33] || 0,
        childAt = 36 + nameLen;
      if (childAt + 8 > r.data.length) continue;
      const child = artRecords(r.data, childAt, r.data.length)[0],
        payload = child ? imagePayload(child.data) : imagePayload(r.data.subarray(childAt));
      if (!payload) continue;
      const blob = new Blob([payload.bytes], { type: payload.mime });
      images.push({ ...payload, url: URL.createObjectURL(blob), valid: true });
    }
    return images;
  }
  function parseTxoTexts(records) {
    const texts = [];
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (r.type !== 0x01b6 || r.data.length < 14) continue;
      const v = bytesView(r.data),
        cch = u16(v, 10);
      let remain = cch,
        text = "",
        j = i + 1;
      while (remain > 0 && j < records.length && records[j].type === 0x003c) {
        const d = records[j].data;
        if (!d.length) {
          j++;
          continue;
        }
        const wide = !!(d[0] & 1),
          count = Math.min(remain, Math.floor((d.length - 1) / (wide ? 2 : 1)));
        text += wide ? utf16(d.subarray(1, 1 + count * 2)) : cp1252(d.subarray(1, 1 + count));
        remain -= count;
        j++;
      }
      texts.push(cleanText(text));
    }
    return texts;
  }
  function officeArtColor(v, fallback) {
    if (v == null) return fallback;
    const flags = (v >>> 24) & 0xff;
    if (flags & 0x10 || flags & 0x08) return fallback;
    const r = v & 0xff,
      g = (v >>> 8) & 0xff,
      b = (v >>> 16) & 0xff;
    return "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("");
  }
  function officeArtFlag(v, bit, fallback) {
    if (v == null) return fallback;
    return v & (1 << (bit + 16)) ? !!(v & (1 << bit)) : fallback;
  }
  function legacyShapeStyle(props) {
    const line = officeArtFlag(props[0x01ff], 3, true),
      fill = officeArtFlag(props[0x01bf], 4, true),
      width = props[0x01cb] != null ? props[0x01cb] / 12700 : 0.75;
    return {
      fill: fill ? officeArtColor(props[0x0181], "#ffffff") : "transparent",
      line: line ? officeArtColor(props[0x01c0], "#000000") : "#00000000",
      lineWidth: line ? Math.max(0.25, width) : 0,
    };
  }
  function parseOpt(r) {
    const props = {};
    if (!r) return props;
    const count = r.vi >>> 4,
      v = bytesView(r.data);
    for (let i = 0; i < count && i * 6 + 6 <= r.data.length; i++) {
      const op = u16(v, i * 6),
        id = op & 0x3fff;
      props[id] = u32(v, i * 6 + 2);
    }
    return props;
  }
  function shapeContainers(data, out = []) {
    for (const r of artRecords(data)) {
      if (r.type === 0xf004) out.push(r.data);
      if ((r.vi & 15) === 15) shapeContainers(r.data, out);
    }
    return out;
  }
  function anchorMarker(anchor, widths, heights, defaultColWidth, defaultRowHeight) {
    if (!anchor || anchor.length < 18) return null;
    const v = bytesView(anchor),
      vals = [];
    for (let i = 0; i < 9; i++) vals.push(u16(v, i * 2));
    const [, c1, dx1, r1, dy1, c2, dx2, r2, dy2] = vals,
      cw = (c) => widths[c] || defaultColWidth,
      rh = (r) => heights[r] || defaultRowHeight;
    return {
      from: { c: c1, r: r1, x: (cw(c1) * dx1) / 1024, y: (rh(r1) * dy1) / 256 },
      to: { c: c2, r: r2, x: (cw(c2) * dx2) / 1024, y: (rh(r2) * dy2) / 256 },
    };
  }
  function parseSheetDrawings(records, images, widths, heights, defaultColWidth, defaultRowHeight) {
    const chunks = [];
    for (const r of records) if (r.type === 0x00ec || (r.type === 0x003c && isEscher(r.data))) chunks.push(r.data);
    if (!chunks.length) return [];
    const texts = parseTxoTexts(records),
      drawings = [];
    let textIndex = 0;
    for (const container of shapeContainers(concat(chunks))) {
      let sp = null,
        opt = null,
        anchor = null,
        hasTextbox = false;
      for (const r of artRecords(container)) {
        if (r.type === 0xf00a) sp = r;
        else if (r.type === 0xf00b) opt = r;
        else if (r.type === 0xf010) anchor = r.data;
        else if (r.type === 0xf00d) hasTextbox = true;
      }
      if (!sp || !anchor) continue;
      const shapeType = sp.vi >>> 4,
        markers = anchorMarker(anchor, widths, heights, defaultColWidth, defaultRowHeight);
      if (!markers) continue;
      if (shapeType === 75) {
        const pib = parseOpt(opt)[0x0104] || 0,
          img = images[pib - 1];
        if (img)
          drawings.push({
            kind: "image",
            url: img.url,
            bytes: img.bytes,
            mime: img.mime,
            extension: img.extension,
            from: markers.from,
            to: markers.to,
            name: `Legacy image ${pib}`,
          });
      } else if (hasTextbox) {
        const text = texts[textIndex++] || "";
        if (text)
          drawings.push({
            kind: "shape",
            text,
            from: markers.from,
            to: markers.to,
            ...legacyShapeStyle(parseOpt(opt)),
            fontSize: 10,
            bold: false,
            name: "Legacy text box",
          });
      }
    }
    return drawings;
  }

  NS.XlsDrawings = Object.freeze({ parseSheetDrawings, parseGlobalImages });
})(window);
