// Pictures of an old Word file, in the text and floating.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Documents = global.InkDOS2Documents || {});
  const { u32, u16, concat, i32 } = NS.LegacyDocContainer;

  // Inline pictures: a 0x01 character whose run carries sprmCPicLocation points into the Data stream at a
  // PICF header followed by an OfficeArt shape and its BLIP (JPEG, PNG or DIB are shown; metafiles are not).
  function inlinePicture(data, loc) {
    if (!data || loc + 0x44 > data.length) return null;
    const lcb = u32(data, loc),
      cb = u16(data, loc + 4);
    if (cb !== 0x44 || lcb < 0x44 || loc + lcb > data.length) return null;
    const mm = u16(data, loc + 6),
      dxa = u16(data, loc + 0x1c),
      dya = u16(data, loc + 0x1e),
      mx = u16(data, loc + 0x20) || 1000,
      my = u16(data, loc + 0x22) || 1000,
      end = loc + lcb;
    let o = loc + 0x44;
    if (mm === 0x66) o += 1 + data[o];
    const blip = findBlip(data, o, end);
    if (!blip) return null;
    const width = Math.max(1, Math.round((dxa * mx) / 1000 / 15)),
      height = Math.max(1, Math.round((dya * my) / 1000 / 15));
    return { ...blip, width, height };
  }
  function findBlip(data, o, end) {
    while (o + 8 <= end) {
      const vi = u16(data, o),
        type = u16(data, o + 2),
        len = u32(data, o + 4),
        body = o + 8;
      if (body + len > end) return null;
      if (type === 0xf004 || type === 0xf00f) {
        const inner = findBlip(data, body, body + len);
        if (inner) return inner;
      } else if (type === 0xf007 && len >= 36) {
        const r = findBlip(data, body + 36 + data[body + 33], body + len);
        if (r) return r;
      } else if (type >= 0xf018 && type <= 0xf117) {
        const inst = vi >>> 4,
          kinds = {
            0xf01d: [0x46a, "image/jpeg"],
            0xf02a: [0x6e2, "image/jpeg"],
            0xf01e: [0x6e0, "image/png"],
            0xf01f: [0x7a8, "image/bmp"],
          },
          k = kinds[type];
        if (!k) return null;
        const skip = 16 + ((inst ^ k[0]) === 1 ? 16 : 0) + 1;
        let bytes = data.subarray(body + skip, body + len);
        if (type === 0xf01f) {
          const head = new Uint8Array(14),
            dv = new DataView(head.buffer),
            bits = bytes.length >= 4 ? u32(bytes, 0) : 40,
            clr = bytes.length >= 36 ? u32(bytes, 32) : 0,
            bpp = bytes.length >= 16 ? u16(bytes, 14) : 24;
          head[0] = 0x42;
          head[1] = 0x4d;
          dv.setUint32(2, 14 + bytes.length, true);
          dv.setUint32(10, 14 + bits + (clr || (bpp <= 8 ? 1 << bpp : 0)) * 4, true);
          bytes = concat([head, bytes]);
        }
        return { url: dataUrl(bytes, k[1]) };
      }
      o = body + len;
    }
    return null;
  }
  // Pictures are data: URLs: the page's connect-src policy lets the DOCX writer read them back on save.
  function dataUrl(bytes, mime) {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return "data:" + mime + ";base64," + btoa(bin);
  }
  function attachPictures(runs, data) {
    if (!data) return 0;
    const seen = new Map();
    let n = 0;
    for (const r of runs) {
      const loc = r.props && r.props.picLocation;
      if (loc == null || r.props.fData) continue;
      if (!seen.has(loc)) seen.set(loc, inlinePicture(data, loc));
      const pic = seen.get(loc);
      if (pic) {
        r.props.picture = pic;
        n++;
      }
    }
    return n;
  }
  // Floating pictures: a 0x08 character in the main text is anchored to an FSPA (PlcSpaMom) naming a shape;
  // the shape's OfficeArt properties give its BLIP store entry (pib), whose picture is in the store or, by
  // offset, in the WordDocument stream. The character is turned into an inline picture run of the shape's size.
  function officeArtRecords(data, o, end, visit) {
    while (o + 8 <= end) {
      const vi = u16(data, o),
        type = u16(data, o + 2),
        len = u32(data, o + 4),
        body = o + 8;
      if (body + len > end) return;
      if (visit(type, body, len, vi) !== false && (vi & 15) === 15) officeArtRecords(data, body, body + len, visit);
      o = body + len;
    }
  }
  function floatingPictures(word, table, fib, text, runs) {
    if (
      !fib.lcbPlcSpaMom ||
      !fib.lcbDggInfo ||
      fib.fcDggInfo + fib.lcbDggInfo > table.length ||
      fib.fcPlcSpaMom + fib.lcbPlcSpaMom > table.length
    )
      return 0;
    const store = [],
      shapes = new Map(),
      dggEnd = fib.fcDggInfo + fib.lcbDggInfo;
    // OfficeArtContent: the drawing-group container, then per drawing a one-byte label and its container.
    const visit = (type, body, len) => {
      if (type === 0xf007) {
        store.push({ body, len });
      } else if (type === 0xf004) {
        let spid = null,
          pib = null;
        officeArtRecords(table, body, body + len, (t, b, l, vi) => {
          if (t === 0xf00a && l >= 4) spid = u32(table, b);
          else if (t === 0xf00b) {
            const n = vi >>> 4;
            for (let i = 0; i < n && i * 6 + 6 <= l; i++) {
              const id = u16(table, b + i * 6) & 0x3fff;
              if (id === 0x0104) pib = u32(table, b + i * 6 + 2);
            }
          }
          return t !== 0xf004;
        });
        if (spid != null && pib) shapes.set(spid, pib);
        return false;
      }
    };
    let o = fib.fcDggInfo;
    if (o + 8 <= dggEnd) {
      const first = o + 8 + u32(table, o + 4);
      officeArtRecords(table, o, Math.min(first, dggEnd), visit);
      o = first;
      while (o + 9 <= dggEnd) {
        const next = o + 1 + 8 + u32(table, o + 5);
        if (next > dggEnd) break;
        officeArtRecords(table, o + 1, next, visit);
        o = next;
      }
    }
    const blipFor = (pib) => {
      const e = store[pib - 1];
      if (!e) return null;
      const cbName = table[e.body + 33] || 0;
      if (e.len > 36 + cbName) return findBlip(table, e.body + 36 + cbName, e.body + e.len);
      const fo = u32(table, e.body + 28);
      if (fo + 8 > word.length) return null;
      return findBlip(word, fo, Math.min(word.length, fo + 8 + u32(word, fo + 4)));
    };
    const n = (fib.lcbPlcSpaMom - 4) / 30;
    if (!(n >= 1) || n !== Math.floor(n)) return 0;
    let made = 0;
    for (let i = 0; i < n; i++) {
      const cp = u32(table, fib.fcPlcSpaMom + i * 4),
        f = fib.fcPlcSpaMom + (n + 1) * 4 + i * 26,
        spid = u32(table, f),
        w = i32(table, f + 12) - i32(table, f + 4),
        h = i32(table, f + 16) - i32(table, f + 8);
      if (text[cp] !== "\x08" || !shapes.has(spid)) continue;
      const blip = blipFor(shapes.get(spid));
      if (!blip) continue;
      const pic = { ...blip, width: Math.max(1, Math.round(w / 15)), height: Math.max(1, Math.round(h / 15)) },
        k = runs.findIndex((r) => cp >= r.cp0 && cp < r.cp1),
        base = k >= 0 ? runs[k] : { cp0: cp, cp1: cp + 1, props: {} },
        parts = [];
      if (base.cp0 < cp) parts.push({ ...base, cp1: cp });
      parts.push({ ...base, cp0: cp, cp1: cp + 1, props: { ...base.props, picture: pic } });
      if (cp + 1 < base.cp1) parts.push({ ...base, cp0: cp + 1 });
      if (k >= 0) runs.splice(k, 1, ...parts);
      else runs.push(...parts);
      made++;
    }
    return made;
  }

  NS.LegacyDocPictures = Object.freeze({ attachPictures, floatingPictures, findBlip });
})(globalThis);
