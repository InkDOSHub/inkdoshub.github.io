// InkTools, moving in the app: the list of tools with its search, the top bar and the routes of the address.
const ToolNavigation = (function () {
  "use strict";
  const { $, svg, KINDS, TOOLS, BY, SAME, POPULAR, GROUPS, color, info } = ToolList;
  const { state, show } = ToolFiles;

  // ---------- center ----------
  function buildCenter() {
    $("popular").appendChild(group("Most used", POPULAR));
  }

  // ---------- left: the tool list (search filters it) ----------
  function item(route) {
    const t = info(route),
      a = document.createElement("a");
    a.className = "xt-item";
    a.style.cssText = color(route);
    a.href = "#" + route;
    a.dataset.r = route;
    a.innerHTML =
      '<span class="xt-ico">' +
      svg(t.ic) +
      '</span><span class="xt-nm"></span><svg class="xt-gt" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
    a.querySelector(".xt-nm").textContent = t.name;
    return a;
  }

  function group(title, routes) {
    const g = document.createElement("div");
    g.className = "xt-group";
    if (title) {
      const h = document.createElement("div");
      h.className = "xt-gh";
      h.textContent = title;
      g.appendChild(h);
    }
    const box = document.createElement("div");
    box.className = "xt-list";
    routes.forEach((r) => box.appendChild(item(r)));
    g.appendChild(box);
    return g;
  }

  const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  function side() {
    const L = $("side-list");
    L.textContent = "";
    const q = norm($("q").value.trim());
    if (!q) {
      L.appendChild(group("", [""]));
      GROUPS.forEach(([k, routes]) => L.appendChild(group(KINDS[k], routes)));
    } else {
      const words = q.split(/\s+/),
        hit = (s) => words.every((w) => norm(s).includes(w));
      const r = TOOLS.filter((t) =>
        hit(t.name + " " + t.tip + " " + t.sub + " " + (t.kw || "") + " " + KINDS[t.k]),
      ).map((t) => t.id);
      if (r.length) L.appendChild(group(r.length + " found", r.slice(0, 80)));
      else {
        const p = document.createElement("p");
        p.className = "xt-empty";
        p.textContent = "No tool matches.";
        L.appendChild(p);
      }
    }
    mark();
  }

  function mark() {
    const items = $("side-list").querySelectorAll(".xt-item");
    const on = Array.prototype.find.call(items, (a) => a.dataset.r === state.cur);
    for (const a of items) a.classList.toggle("on", a === on);
    if (on && on.scrollIntoView && !narrow()) {
      const r = on.getBoundingClientRect(),
        s = $("side").getBoundingClientRect();
      if (r.top < s.top || r.bottom > s.bottom) on.scrollIntoView({ block: "nearest" });
    }
  }

  // ---------- bar: on a phone the list is the first screen and a tool opens over it ("‹ InkTools" goes back) ----------
  const homeA = document.querySelector(".ink-home"),
    titleEl = document.querySelector(".ink-title");
  const mq = window.matchMedia("(max-width: 700px)"),
    narrow = () => mq.matches;

  function bar(title) {
    const inTool = narrow() && !!state.cur;
    homeA.setAttribute("href", inTool ? "#" : "../../");
    let tn = Array.prototype.find.call(homeA.childNodes, (n) => n.nodeType === 3 && n.nodeValue.trim());
    if (!tn) {
      tn = document.createTextNode("");
      homeA.appendChild(tn);
    }
    tn.nodeValue = inTool ? "InkTools" : "InkDOS Hub";
    titleEl.textContent = (state.cur && title) || "InkTools";
    document.title = (state.cur && title ? title + " · " : "") + "InkTools · InkDOS Hub";
  }

  // ---------- routes: "" start, "#merge" a tool ----------
  function view(which) {
    for (const v of ["home", "tool", "framewrap"]) $(v).hidden = v !== which;
    $("main").classList.toggle("framed", which === "framewrap");
    $("main").classList.toggle("open", !!state.cur);
    if (which !== "framewrap" && $("frame").getAttribute("src")) {
      $("frame").removeAttribute("src");
      $("frame").src = "about:blank";
    } // frees the page's memory
    $("pane").scrollTop = 0;
  }

  // a Hub page inside the app: the same header as the app's own tools
  // and hide their own title (bento-carry.js); their subtitle is copied into the header
  function frame(src, route, t) {
    view("framewrap");
    bar(t.name);
    $("f-head").style.cssText = color(route);
    $("f-ic").innerHTML = svg(t.ic);
    $("f-title").textContent = t.name;
    $("f-sub").textContent = t.sub || t.tip || "";
    const f = $("frame");
    if (f.dataset.src !== src) {
      // location.replace: a tool change adds no history entry inside the frame, so Safari's Back leaves the tool in one tap;
      // hidden until loaded, so the tool's page does not flash before it takes the app's look
      f.dataset.src = src;
      f.style.visibility = "hidden";
      try {
        f.contentWindow.location.replace(new URL(src, location.href).href);
      } catch (_) {
        f.src = src;
      }
    } else sub();
  }

  function sub() {
    try {
      const p = $("frame").contentDocument.querySelector("#back-to-tools ~ h1 + p");
      if (p && p.textContent.trim()) $("f-sub").textContent = p.textContent.trim();
    } catch (_) {}
  }

  $("frame").addEventListener("load", () => {
    sub();
    setTimeout(() => {
      sub();
      $("frame").style.visibility = "";
    }, 250);
    setTimeout(sub, 600);
  });

  function route() {
    let h = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
    if (h.startsWith("pdf/")) h = h.slice(4);
    if (SAME[h]) h = SAME[h];
    state.op = null;
    const t = BY[h];
    if (!t) {
      state.cur = "";
      view("home");
      bar();
      return mark();
    }
    state.cur = h;
    mark();
    if (t.frame) return frame(t.frame, h, t);
    state.op = t.id;
    view("tool");
    bar(t.name);
    $("tool").className = "xt-tool";
    $("tool").style.cssText = color(t.id);
    $("t-ic").innerHTML = svg(t.ic);
    $("t-title").textContent = t.name;
    $("t-sub").textContent = t.sub;
    $("drop-what").textContent = state.op === "cmd" ? "Drop the files the command uses" : "Drop " + t.what + " here";
    $("fi").accept = t.accept || "";
    for (const f of document.querySelectorAll(".xt-field")) f.hidden = !f.dataset.for.split(" ").includes(state.op);
    $("o-pass").placeholder = state.op === "perms" ? "optional" : "required";
    $("o-pass-l").textContent =
      state.op === "unlock" ? "PDF password" : state.op === "perms" ? "Owner password" : "Password";
    $("res").hidden = true;
    show();
  }

  return { buildCenter, side, mq, route };
})();
