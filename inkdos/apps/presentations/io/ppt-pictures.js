// Pictures of an old PowerPoint file, as data: addresses; EMF and WMF drawings are converted at the end.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { MAX_PICTURE_BYTES, u32 } = NS.PptBytes;
  const { records, descendants, children, diag, reading } = NS.PptRecords;

  function picturePayloads(stream) {
    if (!stream) return [];
    const payloads = [];
    for (const rec of records(stream)) {
      if (rec.data.length > MAX_PICTURE_BYTES) continue;
      const signatures = [
        { sig: [0x89, 0x50, 0x4e, 0x47], mime: "image/png" },
        { sig: [0xff, 0xd8, 0xff], mime: "image/jpeg" },
        { sig: [0x42, 0x4d], mime: "image/bmp" },
      ];
      let found = null;
      for (const s of signatures) {
        for (let o = 0; o <= rec.data.length - s.sig.length; o++) {
          let ok = true;
          for (let i = 0; i < s.sig.length; i++)
            if (rec.data[o + i] !== s.sig[i]) {
              ok = false;
              break;
            }
          if (ok) {
            found = { bytes: rec.data.subarray(o), mime: s.mime };
            break;
          }
        }
        if (found) break;
      }
      if (found) payloads.push(found);
    }
    return payloads;
  }
  // Picture table: pib indices address the document BStore (FBSE entries), whose foDelay points into the Pictures stream.
  // Every entry keeps its slot (unsupported or missing blips stay null) so later pictures are not shifted.
  function blipPayload(rec) {
    if (!rec) return null;
    const inst = rec.opt >>> 4,
      uids = inst & 1 ? 2 : 1,
      d = rec.data;
    if (rec.type === 0xf01a || rec.type === 0xf01b || rec.type === 0xf01c) {
      const h = 16 * uids;
      if (d.length < h + 34) return null;
      const comp = d[h + 32],
        kind = rec.type === 0xf01a ? "emf" : rec.type === 0xf01b ? "wmf" : "pict";
      if (kind === "pict") return null;
      return { metafile: kind, bytes: d.subarray(h + 34), compressed: comp === 0 };
    }
    const h = 16 * uids + 1;
    if (d.length <= h) return null;
    const body = d.subarray(h);
    if (rec.type === 0xf01d || rec.type === 0xf02a) return { bytes: body, mime: "image/jpeg" };
    if (rec.type === 0xf01e) return { bytes: body, mime: "image/png" };
    if (rec.type === 0xf029) return { bytes: body, mime: "image/tiff" };
    if (rec.type === 0xf01f) {
      const bmp = NS.MetafileRender?.dibFromPacked?.(body);
      return bmp ? { bytes: bmp, mime: "image/bmp" } : null;
    }
    return null;
  }
  function pictureTable(doc, stream) {
    const bstore = descendants(doc, (r) => r.type === 0xf001, [])[0];
    if (!bstore) return null;
    const out = [];
    for (const fbse of children(bstore)) {
      if (fbse.type !== 0xf007) {
        out.push(null);
        continue;
      }
      const d = fbse.data;
      let payload = null;
      try {
        if (d.length >= 36) {
          const fo = u32(d, 28),
            cbName = d[33];
          if (stream && fo < stream.length) payload = blipPayload(records(stream.subarray(fo), 1)[0]);
          if (!payload && d.length > 36 + cbName) payload = blipPayload(records(d.subarray(36 + cbName), 1)[0]);
        }
      } catch (_) {
        payload = null;
      }
      diag("pictures", payload ? payload.metafile || payload.mime : "unsupported");
      out.push(payload);
    }
    return out;
  }
  function dataUrl(payload) {
    if (payload && payload.metafile) {
      if (!payload.placeholder) {
        const n = reading.pendingPictures ? reading.pendingPictures.length : 0;
        payload.placeholder =
          "data:image/svg+xml;base64," +
          global.btoa(
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60" preserveAspectRatio="none">` +
              `<!--inkdos-metafile-${n}--><rect x="1" y="1" width="98" height="58" fill="#f3f4f6" stroke="#c4c8d0" ` +
              `stroke-dasharray="4 3"/></svg>`,
          );
        if (reading.pendingPictures) reading.pendingPictures.push(payload);
      }
      return payload.placeholder;
    }
    if (!payload || typeof global.btoa !== "function") return "";
    let binary = "";
    for (let o = 0; o < payload.bytes.length; o += 0x8000)
      binary += String.fromCharCode(...payload.bytes.subarray(o, o + 0x8000));
    return `data:${payload.mime};base64,${global.btoa(binary)}`;
  }
  // Second, asynchronous step: inflate and convert the pending EMF/WMF pictures, then swap their placeholders.
  async function resolveEmbedded(result) {
    const pend = result && result.pendingMetafiles;
    if (!pend || !pend.length || !NS.MetafileRender) return result;
    const map = new Map();
    for (const m of pend) {
      try {
        let bytes = m.bytes;
        if (m.compressed) {
          if (typeof global.DecompressionStream !== "function") continue;
          const ds = new global.DecompressionStream("deflate");
          bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
        }
        const svg = NS.MetafileRender.toSvg(bytes, m.metafile);
        if (svg) map.set(m.placeholder, NS.MetafileRender.svgDataUrl(svg));
      } catch (_) {}
    }
    for (const slide of result.slides || []) {
      if (slide.backgroundImage && map.has(slide.backgroundImage))
        slide.backgroundImage = map.get(slide.backgroundImage);
    }
    for (const slide of result.slides || [])
      for (const o of [...(slide.objects || []), ...(slide.templateObjects || [])])
        if (o && o.type === "image" && map.has(o.src)) o.src = map.get(o.src);
    if (result.diagnostics) result.diagnostics.metafiles = { pending: pend.length, converted: map.size };
    delete result.pendingMetafiles;
    return result;
  }

  NS.PptPictures = Object.freeze({ dataUrl, pictureTable, picturePayloads, resolveEmbedded });
})(globalThis);
