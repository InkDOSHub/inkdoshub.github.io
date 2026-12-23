// InkTools, one finished file: Save, Open, Share.
const ToolResults = (function () {
  "use strict";
  const { $ } = ToolList;
  const { urls, ext, row } = ToolFiles;

  function result(name, blob) {
    const u = URL.createObjectURL(blob);
    urls.push(u);
    const li = row(name, blob.size, ext(name));
    const a = document.createElement("a");
    a.className = "xt-mini acc";
    a.href = u;
    a.download = name.split("/").pop();
    a.textContent = "Save";
    li.append(a);
    if (/\.(pdf|jpe?g|png|webp|gif)$/i.test(name)) {
      const o = document.createElement("a");
      o.className = "xt-mini";
      o.href = u;
      o.target = "_blank";
      o.rel = "noopener";
      o.textContent = "Open";
      li.append(o);
    }
    const f = new File([blob], name.split("/").pop(), { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "xt-mini";
      b.textContent = "Share";
      b.onclick = () => navigator.share({ files: [f] }).catch(() => {});
      li.append(b);
    }
    $("out").appendChild(li);
  }

  return { result };
})();
