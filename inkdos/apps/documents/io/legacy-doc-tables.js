// Where things are in an old Word file: the header, the pieces of the text, the fonts, the pages of formatting.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Documents = global.InkDOS2Documents || {});
  const { asBytes, u16, u32, MAX_PIECES, cp1252, utf16le, cssSafeFont, MAX_FKP_RUNS } = NS.LegacyDocContainer;

  function parseFib(word) {
    word = asBytes(word);
    if (word.length < 68) throw new Error("WordDocument stream is too small for a FIB.");
    if (u16(word, 0) !== 0xa5ec) throw new Error("WordDocument FIB signature is invalid.");
    const nFib = u16(word, 2),
      flags = u16(word, 0x0a);
    if (flags & 0x0100) throw new Error("Encrypted Word .doc files are not supported.");
    const csw = u16(word, 0x20),
      wStart = 0x22,
      afterW = wStart + csw * 2;
    if (afterW + 2 > word.length) throw new Error("Word FIB word array is truncated.");
    const cslw = u16(word, afterW),
      lwStart = afterW + 2,
      afterLw = lwStart + cslw * 4;
    if (afterLw + 2 > word.length) throw new Error("Word FIB long-word array is truncated.");
    const ccpText = cslw > 3 ? u32(word, lwStart + 12) : 0,
      ccp = (i) => (cslw > i ? u32(word, lwStart + i * 4) : 0),
      stories = { ftn: ccp(4), hdd: ccp(5), mcr: ccp(6), atn: ccp(7), edn: ccp(8), txbx: ccp(9) };
    const cbRgFcLcb = u16(word, afterLw),
      fcStart = afterLw + 2;
    if (cbRgFcLcb < 34 || fcStart + cbRgFcLcb * 8 > word.length)
      throw new Error("Word FIB file-offset table is incomplete.");
    const pair = (i) => ({ fc: u32(word, fcStart + i * 8), lcb: u32(word, fcStart + i * 8 + 4) }),
      clx = pair(33),
      chpx = cbRgFcLcb > 12 ? pair(12) : { fc: 0, lcb: 0 },
      papx = cbRgFcLcb > 13 ? pair(13) : { fc: 0, lcb: 0 },
      fonts = cbRgFcLcb > 15 ? pair(15) : { fc: 0, lcb: 0 },
      hdd = cbRgFcLcb > 11 ? pair(11) : { fc: 0, lcb: 0 },
      spa = cbRgFcLcb > 40 ? pair(40) : { fc: 0, lcb: 0 },
      dgg = cbRgFcLcb > 50 ? pair(50) : { fc: 0, lcb: 0 };
    if (!clx.lcb) throw new Error("Word .doc has no usable CLX piece table.");
    return {
      nFib,
      flags,
      tableStream: flags & 0x0200 ? "1Table" : "0Table",
      complex: !!(flags & 4),
      ccpText,
      stories,
      fcClx: clx.fc,
      lcbClx: clx.lcb,
      fcPlcfBteChpx: chpx.fc,
      lcbPlcfBteChpx: chpx.lcb,
      fcPlcfBtePapx: papx.fc,
      lcbPlcfBtePapx: papx.lcb,
      fcSttbfFfn: fonts.fc,
      lcbSttbfFfn: fonts.lcb,
      fcPlcfHdd: hdd.fc,
      lcbPlcfHdd: hdd.lcb,
      fcPlcSpaMom: spa.fc,
      lcbPlcSpaMom: spa.lcb,
      fcDggInfo: dgg.fc,
      lcbDggInfo: dgg.lcb,
    };
  }
  function parseClx(table, fib) {
    if (fib.fcClx + fib.lcbClx > table.length) throw new Error("CLX range is outside the Word table stream.");
    const clx = table.subarray(fib.fcClx, fib.fcClx + fib.lcbClx);
    let o = 0;
    while (o < clx.length) {
      const kind = clx[o];
      if (kind === 1) {
        if (o + 3 > clx.length) throw new Error("CLX property record is truncated.");
        const n = u16(clx, o + 1);
        o += 3 + n;
        continue;
      }
      if (kind === 2) {
        if (o + 5 > clx.length) throw new Error("CLX piece table header is truncated.");
        const n = u32(clx, o + 1);
        if (!n || o + 5 + n > clx.length) throw new Error("CLX piece table size is invalid.");
        return clx.subarray(o + 5, o + 5 + n);
      }
      throw new Error("Unsupported CLX record type " + kind + ".");
    }
    throw new Error("CLX does not contain a piece table.");
  }
  function decodePlcPcd(word, plc, limitCp) {
    word = asBytes(word);
    plc = asBytes(plc);
    if (plc.length < 16 || (plc.length - 4) % 12 !== 0) throw new Error("Word piece table has an invalid size.");
    const count = (plc.length - 4) / 12;
    if (count < 1 || count > MAX_PIECES) throw new Error("Word piece table has an unsupported piece count.");
    const cpBytes = (count + 1) * 4,
      pcs = plc.subarray(cpBytes);
    let text = "",
      pieces = [];
    for (let i = 0; i < count; i++) {
      const cp0 = u32(plc, i * 4),
        cp1 = u32(plc, (i + 1) * 4);
      if (cp1 <= cp0) throw new Error("Word piece table CPs are not strictly increasing.");
      if (i && cp0 !== pieces[i - 1].cp1) throw new Error("Word piece table contains a CP gap.");
      const pcd = i * 8,
        raw = u32(pcs, pcd + 2),
        compressed = !!(raw & 0x40000000);
      if (raw & 0x80000000) throw new Error("Word piece table contains an invalid FcCompressed value.");
      const encodedFc = raw & 0x3fffffff,
        fc = compressed ? Math.floor(encodedFc / 2) : encodedFc,
        chars = cp1 - cp0,
        bytesNeeded = compressed ? chars : chars * 2;
      if (fc + bytesNeeded > word.length) throw new Error("Word piece text points outside WordDocument.");
      let s = compressed ? cp1252(word.subarray(fc, fc + chars)) : utf16le(word.subarray(fc, fc + chars * 2));
      const take = Math.max(0, Math.min(chars, (limitCp == null ? cp1 : limitCp) - cp0));
      if (take > 0) {
        s = s.slice(0, take);
        text += s;
      }
      pieces.push({ cp0, cp1, fc, compressed, text: s });
      if (limitCp != null && cp1 >= limitCp) break;
    }
    return { text, pieces };
  }
  function parseFontTable(table, fib) {
    const out = [];
    if (!fib.fcSttbfFfn || !fib.lcbSttbfFfn || fib.fcSttbfFfn + fib.lcbSttbfFfn > table.length) return out;
    const s = table.subarray(fib.fcSttbfFfn, fib.fcSttbfFfn + fib.lcbSttbfFfn);
    if (s.length < 4) return out;
    const count = u16(s, 0),
      extra = u16(s, 2);
    if (extra !== 0 || count > 0x7ff0) return out;
    let o = 4;
    for (let i = 0; i < count && o < s.length; i++) {
      const len = s[o++];
      if (!len || o + len > s.length) break;
      const f = s.subarray(o, o + len);
      o += len;
      let name = "";
      if (f.length >= 41) {
        for (let p = 39; p + 1 < f.length; p += 2) {
          const c = f[p] | (f[p + 1] << 8);
          if (!c) break;
          name += String.fromCharCode(c);
        }
      }
      out.push(cssSafeFont(name));
    }
    return out;
  }
  function parseBtePlc(table, fc, lcb) {
    if (!fc || !lcb) return [];
    if (fc + lcb > table.length || lcb < 12 || (lcb - 4) % 8 !== 0) return [];
    const count = (lcb - 4) / 8;
    if (count > MAX_FKP_RUNS) return [];
    const pnStart = fc + (count + 1) * 4,
      out = [];
    for (let i = 0; i < count; i++) {
      const fc0 = u32(table, fc + i * 4),
        fc1 = u32(table, fc + (i + 1) * 4),
        pn = u32(table, pnStart + i * 4) & 0x003fffff;
      if (fc1 > fc0) out.push({ fc0, fc1, pn });
    }
    return out;
  }
  function fcToCp(pieces, fc) {
    for (const p of pieces) {
      const unit = p.compressed ? 1 : 2,
        end = p.fc + (p.cp1 - p.cp0) * unit;
      if (fc >= p.fc && fc <= end) {
        const d = Math.max(0, Math.min(p.cp1 - p.cp0, Math.floor((fc - p.fc) / unit)));
        return p.cp0 + d;
      }
    }
    return null;
  }
  // Main text, then the footnote, endnote and text-box stories (they follow it in CP order); a file whose
  // later stories cannot be decoded keeps its main text.
  function storiesText(word, plc, ccpText, noteCps) {
    if (ccpText && noteCps) {
      try {
        return decodePlcPcd(word, plc, ccpText + noteCps);
      } catch (_) {}
    }
    return decodePlcPcd(word, plc, ccpText || undefined);
  }

  NS.LegacyDocTables = Object.freeze({
    parseBtePlc,
    fcToCp,
    parseFib,
    parseClx,
    storiesText,
    parseFontTable,
    decodePlcPcd,
  });
})(globalThis);
