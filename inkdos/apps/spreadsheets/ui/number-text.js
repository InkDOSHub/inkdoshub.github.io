// The text shown for a number or a date, from the number format of its cell.
(function (root) {
  "use strict";
  const NS = (root.InkDOS2Spreadsheets = root.InkDOS2Spreadsheets || {});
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
  function numericDisplay(value, cell, date1904) {
    const style = cell?.style || {},
      id = Number(style.numFmtId || 0),
      builtin =
        id === 9
          ? "0%"
          : id === 10
            ? "0.00%"
            : id >= 14 && id <= 17
              ? "m/d/yyyy"
              : id >= 18 && id <= 21
                ? "h:mm"
                : id === 22
                  ? "m/d/yyyy h:mm"
                  : id === 32 || id === 33
                    ? "h:mm"
                    : (id >= 27 && id <= 36) || (id >= 50 && id <= 58)
                      ? "m/d/yyyy"
                      : id >= 5 && id <= 8
                        ? "$#,##0.00"
                        : "",
      fmt = String(style.numberFormat || builtin);
    if (!fmt) return String(Number(Number(value).toPrecision(15)));
    if (fmt.includes("%")) {
      const decimals = (fmt.match(/0\.(0+)/) || [])[1]?.length || 0;
      return (Number(value) * 100).toFixed(decimals) + "%";
    }
    if (/(^|[^a-z])[dmyhs]+/i.test(fmt) && !/[#0]\s*[Ee]/.test(fmt)) {
      const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30),
        d = new Date(base + Number(value) * 86400000);
      if (!Number.isNaN(d.getTime())) {
        if (id >= 164) return formatDatePattern(fmt, d);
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
    const decimals = (fmt.match(/0\.(0+)/) || [])[1]?.length || 0,
      grouped = /#,##0/.test(fmt),
      rendered = Number(value).toLocaleString(undefined, {
        useGrouping: grouped,
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }),
      symbol = (fmt.match(/[$€£¥₹]/) || [])[0] || "";
    return symbol + rendered;
  }
  NS.NumberText = Object.freeze({ numericDisplay });
})(globalThis);
