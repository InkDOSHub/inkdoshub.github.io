// Shows a number as its Excel number format says: decimals, percentages, dates, sections and colors.
(function (global) {
  "use strict";
  const NS = (global.InkDOS2Spreadsheets = global.InkDOS2Spreadsheets || {});

  function excelDate(serial, date1904) {
    let days = Number(serial);
    if (!Number.isFinite(days)) return null;
    const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    return new Date(base + days * 86400000);
  }
  // Custom date/time number formats (ids >= 164) rendered from their pattern: d dd ddd dddd, m mm mmm mmmm
  // (minutes after h or before s), yy yyyy, h hh, ss, AM/PM, quoted and escaped literals; [$-411]/[Red] ignored.
  function formatDatePattern(fmt, d) {
    const sec = String(fmt)
        .split(";")[0]
        .replace(/\[[^\]]*\]/g, ""),
      re = /yyyy|yy|mmmmm|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|AM\/PM|am\/pm|A\/P|a\/p|"[^"]*"|\\.|./g,
      tk = sec.match(re) || [],
      ampm = tk.some((t) => /^(AM\/PM|A\/P)$/i.test(t)),
      H = d.getUTCHours(),
      loc = undefined,
      mon = (o) => new Intl.DateTimeFormat(loc, { month: o, timeZone: "UTC" }).format(d),
      wd = (o) => new Intl.DateTimeFormat(loc, { weekday: o, timeZone: "UTC" }).format(d),
      p2 = (n) => String(n).padStart(2, "0");
    let out = "";
    for (let i = 0; i < tk.length; i++) {
      const t = tk[i],
        l = t.toLowerCase(),
        prevH = tk
          .slice(0, i)
          .reverse()
          .find((x) => /^[hdys]/i.test(x) && x.length < 5),
        nextS = tk.slice(i + 1).find((x) => /^[a-z]/i.test(x)),
        minute = (l === "m" || l === "mm") && ((prevH && /^h/i.test(prevH)) || (nextS && /^s/i.test(nextS)));
      if (minute) out += l === "mm" ? p2(d.getUTCMinutes()) : d.getUTCMinutes();
      else if (l === "yyyy") out += d.getUTCFullYear();
      else if (l === "yy") out += p2(d.getUTCFullYear() % 100);
      else if (l === "mmmmm") out += mon("narrow");
      else if (l === "mmmm") out += mon("long");
      else if (l === "mmm") out += mon("short");
      else if (l === "mm") out += p2(d.getUTCMonth() + 1);
      else if (l === "m") out += d.getUTCMonth() + 1;
      else if (l === "dddd") out += wd("long");
      else if (l === "ddd") out += wd("short");
      else if (l === "dd") out += p2(d.getUTCDate());
      else if (l === "d") out += d.getUTCDate();
      else if (l === "hh") out += p2(ampm ? H % 12 || 12 : H);
      else if (l === "h") out += ampm ? H % 12 || 12 : H;
      else if (l === "ss") out += p2(d.getUTCSeconds());
      else if (l === "s") out += d.getUTCSeconds();
      else if (/^(am\/pm)$/.test(l)) out += H < 12 ? "AM" : "PM";
      else if (/^(a\/p)$/.test(l)) out += H < 12 ? "A" : "P";
      else if (t[0] === '"') out += t.slice(1, -1);
      else if (t[0] === "\\") out += t.slice(1);
      else if (t !== "@" && t !== "*" && t !== "_") out += t;
    }
    return out;
  }
  // Number formats with sections (positive;negative;zero;text), literals, padding (_x) and fill (*x):
  // the section is chosen by sign (a negative section shows the absolute value), its digit placeholders are
  // rendered with their decimals and grouping, and the literal text around them is kept. Scientific and
  // fraction formats are left to the caller (null).
  function formatSections(fmt, v) {
    const secs = [];
    let cur = "",
      q = false;
    for (let i = 0; i < fmt.length; i++) {
      const c = fmt[i];
      if (c === '"') q = !q;
      if (c === "\\" && !q) {
        cur += c + (fmt[i + 1] || "");
        i++;
        continue;
      }
      if (c === ";" && !q) {
        secs.push(cur);
        cur = "";
      } else cur += c;
    }
    secs.push(cur);
    let sec = secs[0],
      neg = false;
    if (v < 0 && secs.length > 1 && secs[1] !== "") {
      sec = secs[1];
      v = -v;
    } else if (v === 0 && secs.length > 2) sec = secs[2];
    else if (v < 0) {
      neg = true;
      v = -v;
    }
    sec = sec.replace(/\[[^\]]*\]/g, "");
    if (/[Ee][+-]|\?\/|#\/|@/.test(sec) && /[0#?]/.test(sec)) return null;
    const parts = [];
    for (let i = 0; i < sec.length; i++) {
      const c = sec[i];
      if (c === '"') {
        const j = sec.indexOf('"', i + 1);
        parts.push({ lit: sec.slice(i + 1, j < 0 ? sec.length : j) });
        i = j < 0 ? sec.length : j;
      } else if (c === "\\") {
        parts.push({ lit: sec[i + 1] || "" });
        i++;
      } else if (c === "_") {
        parts.push({ lit: " " });
        i++;
      } else if (c === "*") {
        i++;
      } else if (/[0#?.,]/.test(c)) parts.push({ ph: c });
      else parts.push({ lit: c });
    }
    const first = parts.findIndex((p) => p.ph && /[0#?]/.test(p.ph));
    if (first < 0) return parts.map((p) => p.lit ?? p.ph).join("");
    let last = parts.length - 1;
    while (!(parts[last].ph && /[0#?]/.test(parts[last].ph))) last--;
    const run = parts
        .slice(first, last + 1)
        .map((p) => p.ph ?? "")
        .join(""),
      dot = run.indexOf("."),
      frac = dot < 0 ? "" : run.slice(dot + 1).replace(/[^0#?]/g, ""),
      num = Number(v)
        .toLocaleString(undefined, {
          useGrouping: /,[0#?]/.test(run),
          minimumFractionDigits: (frac.match(/0/g) || []).length,
          maximumFractionDigits: frac.length,
        })
        .replace(/^0(?=\D|$)/, /0/.test(dot < 0 ? run : run.slice(0, dot)) ? "0" : "");
    return (
      (neg ? "-" : "") +
      parts
        .slice(0, first)
        .map((p) => p.lit ?? p.ph)
        .join("") +
      num +
      parts
        .slice(last + 1)
        .map((p) => p.lit ?? p.ph)
        .join("")
    );
  }
  function formatNumber(value, style, date1904) {
    const fmt = String(style?.numberFormat || ""),
      bare = fmt.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ""),
      id = Number(style?.numFmtId);
    if (!Number.isFinite(Number(value))) return value;
    if (/(^|[^a-z])[dmyhs]+/i.test(bare) && !/[#0]\s*[Ee]/.test(bare)) {
      const d = excelDate(value, date1904);
      if (d && !isNaN(d)) {
        if (id >= 164 || (id >= 15 && id <= 21) || (id >= 45 && id <= 47)) return formatDatePattern(fmt, d);
        const dd = String(d.getUTCDate()).padStart(2, "0"),
          mm = String(d.getUTCMonth() + 1).padStart(2, "0"),
          yyyy = d.getUTCFullYear(),
          hh = String(d.getUTCHours()).padStart(2, "0"),
          mi = String(d.getUTCMinutes()).padStart(2, "0");
        if (/[hHsS]/.test(fmt) && /[dmy]/i.test(fmt)) return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
        if (/[hHsS]/.test(fmt)) return `${hh}:${mi}`;
        return `${dd}/${mm}/${yyyy}`;
      }
    }
    if (fmt.includes("%")) {
      const decimals = (fmt.match(/0\.(0+)/) || [])[1]?.length || 0;
      return (Number(value) * 100).toFixed(decimals) + "%";
    }
    if (/[;"_*\\]/.test(fmt) && !fmt.includes("%")) {
      const sectioned = formatSections(fmt, Number(value));
      if (sectioned != null) return sectioned;
    }
    const places = (fmt.split(";")[0].match(/0\.(0+)/) || [])[1]?.length;
    if (/#,##0/.test(fmt))
      return Number(value).toLocaleString(undefined, {
        maximumFractionDigits: places || 0,
        minimumFractionDigits: places || 0,
      });
    if (places) return Number(value).toFixed(places);
    if (/^[^".]*[0#][^".]*$/.test(fmt.split(";")[0])) return Number(value).toFixed(0);
    return String(Number(Number(value).toPrecision(15)));
  }

  NS.XlsNumberFormat = Object.freeze({ formatNumber });
})(window);
