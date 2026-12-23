// Zip: Apple property lists, XML and binary (bplist00), as in Info.plist, .strings and .entitlements, and the plist inside
// a .mobileprovision (signed CMS envelope). Also the plain text and hex views of a file.
// Values are kept as typed nodes { t, v } so the tree shows each type and the XML keeps it:
// dict (v = [[key, node]...], in order), array, string, integer, real, bool, date, data, uid, null.
const IosPlist = (function () {
  "use strict";

  /* ---------- property lists ---------- */
  function ehBinario(u8) {
    return u8.length > 40 && String.fromCharCode.apply(null, u8.subarray(0, 6)) === "bplist";
  }

  function lerBinario(u8) {
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength),
      n = u8.length;
    if (String.fromCharCode.apply(null, u8.subarray(6, 8)) !== "00")
      throw new Error("Unsupported binary plist version");
    var t = n - 32,
      tamOff = u8[t + 6],
      tamRef = u8[t + 7];
    var numObj = num(t + 8, 8),
      topo = num(t + 16, 8),
      tabela = num(t + 24, 8);
    if (!tamOff || !tamRef || tabela + numObj * tamOff > t) throw new Error("Damaged binary plist");
    var cache = {},
      prof = 0;
    function num(p, k) {
      var r = 0;
      for (var i = 0; i < k; i++) r = r * 256 + u8[p + i];
      return r;
    }
    function offset(i) {
      return num(tabela + i * tamOff, tamOff);
    }
    function obj(i) {
      if (i >= numObj) throw new Error("Damaged binary plist");
      if (cache[i]) return cache[i];
      if (++prof > 512) throw new Error("Binary plist nested too deep");
      var r = ler(offset(i));
      prof--;
      return (cache[i] = r);
    }
    function contagem(p, info) {
      // count in the low nibble, or 0xF and an integer object after the marker
      if (info !== 15) return { c: info, p: p + 1 };
      var m = u8[p + 1],
        k = 1 << (m & 15);
      return { c: num(p + 2, k), p: p + 2 + k };
    }
    function ler(p) {
      var m = u8[p],
        tipo = m >> 4,
        info = m & 15,
        c,
        k,
        i,
        r;
      switch (tipo) {
        case 0:
          if (m === 8) return { t: "bool", v: false };
          if (m === 9) return { t: "bool", v: true };
          return { t: "null", v: null };
        case 1:
          k = 1 << info;
          if (k === 8) {
            var b = dv.getBigInt64(p + 1);
            return { t: "integer", v: b >= -9007199254740991n && b <= 9007199254740991n ? Number(b) : b };
          }
          if (k === 16) return { t: "integer", v: dv.getBigInt64(p + 9) };
          return { t: "integer", v: num(p + 1, k) };
        case 2:
          return { t: "real", v: info === 2 ? dv.getFloat32(p + 1) : dv.getFloat64(p + 1) };
        case 3:
          return { t: "date", v: new Date(Date.UTC(2001, 0, 1) + dv.getFloat64(p + 1) * 1000) };
        case 4:
          c = contagem(p, info);
          return { t: "data", v: u8.slice(c.p, c.p + c.c) };
        case 5:
          c = contagem(p, info);
          return { t: "string", v: new TextDecoder("latin1").decode(u8.subarray(c.p, c.p + c.c)) };
        case 6:
          c = contagem(p, info);
          r = "";
          for (i = 0; i < c.c; i++) r += String.fromCharCode(dv.getUint16(c.p + i * 2));
          return { t: "string", v: r };
        case 8:
          return { t: "uid", v: num(p + 1, info + 1) };
        case 10:
        case 12:
          c = contagem(p, info);
          r = [];
          for (i = 0; i < c.c; i++) r.push(obj(num(c.p + i * tamRef, tamRef)));
          return { t: "array", v: r };
        case 13:
          c = contagem(p, info);
          r = [];
          for (i = 0; i < c.c; i++) {
            var ch = obj(num(c.p + i * tamRef, tamRef)),
              va = obj(num(c.p + (c.c + i) * tamRef, tamRef));
            r.push([ch.t === "string" ? ch.v : String(ch.v), va]);
          }
          return { t: "dict", v: r };
      }
      throw new Error("Unknown binary plist object 0x" + m.toString(16));
    }
    return obj(topo);
  }

  function lerXml(texto) {
    var doc = new DOMParser().parseFromString(texto, "text/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("This XML plist is damaged");
    var raiz = doc.documentElement;
    if (!raiz || raiz.nodeName !== "plist") throw new Error("Not a property list");
    var el = raiz.firstElementChild;
    if (!el) return { t: "dict", v: [] };
    return no(el);
    function no(e) {
      var n = e.nodeName,
        s = e.textContent,
        r,
        k;
      switch (n) {
        case "dict":
          r = [];
          k = null;
          for (var c = e.firstElementChild; c; c = c.nextElementSibling) {
            if (c.nodeName === "key") k = c.textContent;
            else {
              r.push([k == null ? "" : k, no(c)]);
              k = null;
            }
          }
          return { t: "dict", v: r };
        case "array":
          r = [];
          for (var a = e.firstElementChild; a; a = a.nextElementSibling) r.push(no(a));
          return { t: "array", v: r };
        case "string":
          return { t: "string", v: s };
        case "integer":
          s = s.trim();
          return { t: "integer", v: Math.abs(+s) <= 9007199254740991 ? +s : BigInt(s) };
        case "real":
          return { t: "real", v: +s };
        case "true":
          return { t: "bool", v: true };
        case "false":
          return { t: "bool", v: false };
        case "date":
          return { t: "date", v: new Date(s.trim()) };
        case "data":
          var b = atob(s.replace(/\s+/g, "")),
            u = new Uint8Array(b.length);
          for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
          return { t: "data", v: u };
      }
      return { t: "string", v: s };
    }
  }

  /* Reads a plist (XML or binary) from bytes. */
  function plist(u8) {
    if (ehBinario(u8)) return lerBinario(u8);
    return lerXml(texto(u8));
  }

  /* The XML plist inside a .mobileprovision (a CMS envelope around the XML). */
  function provisionamento(u8) {
    var s = new TextDecoder("latin1").decode(u8),
      a = s.indexOf("<?xml"),
      b = s.indexOf("</plist>");
    if (a < 0 || b < a) throw new Error("No property list inside this provisioning profile");
    return lerXml(new TextDecoder("utf-8").decode(u8.subarray(a, b + 8)));
  }

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function b64(u8) {
    var s = "";
    for (var i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
    return btoa(s);
  }

  function dataIso(d) {
    return isNaN(d) ? "" : d.toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  /* Back to XML (a binary plist saved as text). */
  function xml(node) {
    var out = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
    ];
    (function vai(n, ind) {
      switch (n.t) {
        case "dict":
          if (!n.v.length) {
            out.push(ind + "<dict/>");
            return;
          }
          out.push(ind + "<dict>");
          n.v.forEach(function (kv) {
            out.push(ind + "\t<key>" + esc(kv[0]) + "</key>");
            vai(kv[1], ind + "\t");
          });
          out.push(ind + "</dict>");
          return;
        case "array":
          if (!n.v.length) {
            out.push(ind + "<array/>");
            return;
          }
          out.push(ind + "<array>");
          n.v.forEach(function (x) {
            vai(x, ind + "\t");
          });
          out.push(ind + "</array>");
          return;
        case "bool":
          out.push(ind + (n.v ? "<true/>" : "<false/>"));
          return;
        case "integer":
          out.push(ind + "<integer>" + n.v + "</integer>");
          return;
        case "real":
          out.push(ind + "<real>" + n.v + "</real>");
          return;
        case "date":
          out.push(ind + "<date>" + dataIso(n.v) + "</date>");
          return;
        case "data":
          out.push(ind + "<data>" + b64(n.v) + "</data>");
          return;
        case "uid":
          out.push(
            ind + "<dict>",
            ind + "\t<key>CF$UID</key>",
            ind + "\t<integer>" + n.v + "</integer>",
            ind + "</dict>",
          );
          return;
        case "null":
          out.push(ind + "<string></string>");
          return;
      }
      out.push(ind + "<string>" + esc(n.v) + "</string>");
    })(node, "");
    out.push("</plist>");
    return out.join("\n") + "\n";
  }

  /* Plain JavaScript value (for summaries). */
  function js(n) {
    if (!n) return n;
    if (n.t === "dict") {
      var o = {};
      n.v.forEach(function (kv) {
        o[kv[0]] = js(kv[1]);
      });
      return o;
    }
    if (n.t === "array") return n.v.map(js);
    return n.v;
  }

  /* Short text of a value, for the tree. */
  function resumo(n) {
    switch (n.t) {
      case "dict":
        return n.v.length + (n.v.length === 1 ? " item" : " items");
      case "array":
        return n.v.length + (n.v.length === 1 ? " item" : " items");
      case "data":
        var h = "";
        for (var i = 0; i < Math.min(n.v.length, 24); i++) h += (n.v[i] < 16 ? "0" : "") + n.v[i].toString(16);
        return n.v.length + " bytes" + (n.v.length ? " · " + h + (n.v.length > 24 ? "…" : "") : "");
      case "date":
        return isNaN(n.v) ? "?" : n.v.toLocaleString();
      case "bool":
        return n.v ? "YES" : "NO";
      case "null":
        return "null";
    }
    return String(n.v);
  }

  /* ---------- text ---------- */
  /* Text in UTF-8 or UTF-16 (with or without BOM, as Apple's .strings files) */
  function texto(u8) {
    if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder("utf-16be").decode(u8.subarray(2));
    if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder("utf-16le").decode(u8.subarray(2));
    if (u8.length > 3 && u8[0] && !u8[1] && u8[2] && !u8[3]) return new TextDecoder("utf-16le").decode(u8);
    if (u8.length > 3 && !u8[0] && u8[1] && !u8[2] && u8[3]) return new TextDecoder("utf-16be").decode(u8);
    return new TextDecoder("utf-8").decode(u8);
  }

  /* true when the bytes look like text */
  function pareceTexto(u8) {
    if (!u8.length) return true;
    if ((u8[0] === 0xfe && u8[1] === 0xff) || (u8[0] === 0xff && u8[1] === 0xfe)) return true;
    var n = Math.min(u8.length, 4096),
      ruins = 0;
    for (var i = 0; i < n; i++) {
      var c = u8[i];
      if (c === 0) return false;
      if (c < 9 || (c > 13 && c < 32)) ruins++;
    }
    if (ruins > n / 50) return false;
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(u8.subarray(0, n - 4 > 0 ? n - 4 : n));
      return true;
    } catch (e) {
      return false;
    }
  }

  function hex(u8, max) {
    var linhas = [],
      n = Math.min(u8.length, max || 4096);
    for (var p = 0; p < n; p += 16) {
      var h = "",
        a = "";
      for (var i = p; i < p + 16; i++) {
        if (i < n) {
          h += (u8[i] < 16 ? "0" : "") + u8[i].toString(16) + " ";
          a += u8[i] > 31 && u8[i] < 127 ? String.fromCharCode(u8[i]) : ".";
        } else h += "   ";
        if (i === p + 7) h += " ";
      }
      linhas.push(("0000000" + p.toString(16)).slice(-8) + "  " + h + " " + a);
    }
    return linhas.join("\n");
  }

  return { ehBinario, plist, provisionamento, xml, js, resumo, texto, pareceTexto, hex };
})();
