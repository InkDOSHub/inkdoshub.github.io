// Pictures of a .pptx package: read once each, given as blob: addresses, released when no slide uses them any more.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Presentations = global.InkDOS2Presentations || {});
  const { child, rid, first, num, attr } = NS.PptxXml;

  const MAX_MEDIA_BYTES = Infinity;
  function mimeFor(path) {
    const e = path.split(".").pop().toLowerCase();
    return (
      {
        png: "image/png",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        gif: "image/gif",
        bmp: "image/bmp",
        webp: "image/webp",
        svg: "image/svg+xml",
      }[e] || "application/octet-stream"
    );
  }
  // Picture fill of a shape (a:blipFill in spPr): tiled at the tile scale using the image's pixel size at 96 dpi, or stretched to the box.
  async function textureFill(zip, spPr, rels, box) {
    const bf = spPr ? child(spPr, "blipFill") : null,
      blip = bf ? child(bf, "blip") : null,
      rel = blip ? rels.get(rid(blip)) : null;
    if (!rel || rel.external) return null;
    const data = await imageData(zip, rel.target);
    if (!data) return null;
    const amt = first(blip, "alphaModFix"),
      opacity = amt ? Math.max(0, Math.min(1, num(attr(amt, "amt"), 100000) / 100000)) : 1,
      tile = child(bf, "tile");
    let tileW = box.w,
      tileH = box.h;
    if (tile) {
      const z = zip.file(rel.target),
        px = z ? imagePixels(await z.async("uint8array")) : null;
      if (px) {
        tileW = (px.w * 9525 * num(attr(tile, "sx"), 100000)) / 100000;
        tileH = (px.h * 9525 * num(attr(tile, "sy"), 100000)) / 100000;
      }
    }
    return {
      src: data.src,
      tileW: Math.max(9525, tileW),
      tileH: Math.max(9525, tileH),
      ...(opacity < 1 ? { opacity } : {}),
    };
  }
  function imagePixels(b) {
    if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50)
      return {
        w: ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0,
        h: ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0,
      };
    if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) {
          i++;
          continue;
        }
        const m = b[i + 1],
          len = (b[i + 2] << 8) | b[i + 3];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
          return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
        i += 2 + len;
      }
    }
    return null;
  }
  // Images become blob: URLs (raw bytes kept once, outside the JS string heap) and each media part is
  // read once per file. Base64 data: URLs made a 100 MB deck cost several hundred MB and iPhone Safari
  // killed the tab. NS.MediaBlobs lets the writers get the bytes back when an image must be re-embedded.
  const MEDIA_BLOBS = (NS.MediaBlobs =
    NS.MediaBlobs ||
    (() => {
      const map = new Map();
      return Object.freeze({
        add(blob) {
          const url = URL.createObjectURL(blob);
          map.set(url, blob);
          return url;
        },
        get(url) {
          return map.get(url) || null;
        },
        async payload(url) {
          const b = map.get(url);
          if (!b) return null;
          return { mime: b.type, bytes: new Uint8Array(await b.arrayBuffer()) };
        },
        release(keep) {
          for (const [url] of map)
            if (!keep || !keep.has(url)) {
              map.delete(url);
              try {
                URL.revokeObjectURL(url);
              } catch (_) {}
            }
        },
      });
    })());
  const imageCache = new WeakMap();
  function imageData(zip, path) {
    let cache = imageCache.get(zip);
    if (!cache) {
      cache = new Map();
      imageCache.set(zip, cache);
    }
    if (!cache.has(path)) cache.set(path, readImage(zip, path));
    return cache.get(path);
  }
  async function readImage(zip, path) {
    const z = zip.file(path);
    if (!z) return null;
    const ext = path.split(".").pop().toLowerCase();
    if ((ext === "emf" || ext === "wmf") && NS.MetafileRender) {
      const bytes = await z.async("uint8array");
      if (bytes.length > MAX_MEDIA_BYTES) return null;
      const svg = NS.MetafileRender.toSvg(bytes, ext);
      return svg ? { src: NS.MetafileRender.svgDataUrl(svg), mime: "image/svg+xml" } : null;
    }
    const mime = mimeFor(path);
    if (!mime.startsWith("image/")) return null;
    const blob = await z.async("blob");
    if (blob.size > MAX_MEDIA_BYTES) return null;
    return { src: MEDIA_BLOBS.add(blob.type === mime ? blob : new Blob([blob], { type: mime })), mime };
  }
  function releaseUnusedMedia(session) {
    try {
      const keep = new Set(JSON.stringify([session.slides, session.sourceBaselineSlides]).match(/blob:[^"\\]+/g) || []);
      MEDIA_BLOBS.release(keep);
    } catch (_) {}
  }

  NS.PptxPictures = Object.freeze({ textureFill, imageData, releaseUnusedMedia });
})(globalThis);
