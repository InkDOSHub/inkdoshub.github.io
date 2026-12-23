// Commands page: shows the cards of command-cards.js and writes the command to copy as the fields change.
(function () {
  "use strict";
  var BASE = new URL("../seguranca/native/", location.href).href;
  var V = "10";

  function limpa(v) {
    return String(v)
      .replace(/["'`$]/g, "")
      .replace(/\\+$/, "")
      .trim();
  }
  function q(v) {
    return "r'" + limpa(v) + "'";
  }

  function montar(c, vals) {
    var sub = function (s) {
      return s.replace(/\{(\w+)\}/g, function (_, k) {
        return limpa(vals[k]);
      });
    };
    if (c.raw) return sub(c.raw);
    var args = [];
    c.a.forEach(function (x) {
      var m = /^\{(\w+)\}$/.exec(x);
      if (!m) {
        args.push(x);
        return;
      }
      var k = m[1],
        v = vals[k];
      if (k === "prev") {
        if (v) args.push("preview");
        return;
      }
      if (k === "num") {
        if (v) args.push("number");
        return;
      }
      if (k === "date") {
        if (v) args.push("date");
        return;
      }
      args.push(v === "" ? "" : v);
    });
    var pasta = limpa(document.getElementById("pasta").value);
    var ch = pasta ? "import os;os.chdir(" + q(pasta) + ");" : "";
    if (pasta) args.push("--in");
    return (
      document.getElementById("py").value +
      ' -c "' +
      ch +
      "import sys,urllib.request as u;sys.argv=['x'" +
      args
        .map(function (a) {
          return "," + q(a);
        })
        .join("") +
      "];exec(u.urlopen(u.Request('" +
      BASE +
      c.s +
      "?v=" +
      V +
      "',headers={'User-Agent':'curl/8'})).read())\""
    );
  }

  function copiar(txt, btn) {
    var ok = function () {
      var o = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(function () {
        btn.textContent = o;
      }, 1200);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(ok, function () {});
  }

  var lista = document.getElementById("lista"),
    atualizar = [];
  function addGroupTitle(name) {
    var h = document.createElement("p");
    h.className = "grupo";
    h.textContent = name;
    lista.appendChild(h);
  }

  // One field of a card with its label. field: [id, label, type, default, options]
  function makeField(f) {
    var lab = document.createElement("label"),
      el;
    if (f[2] === "check") {
      lab.className = "chk";
      el = document.createElement("input");
      el.type = "checkbox";
      el.checked = f[3];
      lab.appendChild(el);
      lab.appendChild(document.createTextNode(f[1]));
    } else {
      lab.className = "campo";
      lab.appendChild(document.createTextNode(f[1]));
      if (f[2] === "select") {
        el = document.createElement("select");
        f[4].forEach(function (o) {
          var op = document.createElement("option");
          op.textContent = o;
          el.appendChild(op);
        });
        el.value = f[3];
      } else {
        el = document.createElement("input");
        el.type = f[2];
        el.value = f[3];
        el.autocapitalize = "off";
        el.spellcheck = false;
      }
      lab.appendChild(el);
    }
    return { lab: lab, el: el };
  }

  function addCard(c) {
    var card = document.createElement("div");
    card.className = "card";
    card.style.marginTop = "10px";
    var h2 = document.createElement("h2");
    h2.textContent = c.t;
    card.appendChild(h2);
    var p = document.createElement("p");
    p.className = "nota";
    p.textContent = c.d;
    card.appendChild(p);
    var ins = {};
    if (c.f) {
      var linha = document.createElement("div");
      linha.className = "linha";
      c.f.forEach(function (f) {
        var made = makeField(f);
        ins[f[0]] = made.el;
        linha.appendChild(made.lab);
      });
      card.appendChild(linha);
    }
    var pre = document.createElement("pre");
    card.appendChild(pre);
    var b = document.createElement("button");
    b.type = "button";
    b.className = "copiar";
    b.textContent = "Copy";
    card.appendChild(b);
    var at = function () {
      var vals = {};
      Object.keys(ins).forEach(function (k) {
        vals[k] = ins[k].type === "checkbox" ? ins[k].checked : ins[k].value;
      });
      pre.textContent = montar(c, vals);
    };
    card.addEventListener("input", at);
    card.addEventListener("change", at);
    b.addEventListener("click", function () {
      copiar(pre.textContent, b);
    });
    atualizar.push(at);
    at();
    lista.appendChild(card);
  }

  COMMAND_CARDS.forEach(function (c) {
    if (Array.isArray(c)) addGroupTitle(c[0]);
    else addCard(c);
  });
  ["pasta", "py"].forEach(function (id) {
    document.getElementById(id).addEventListener("input", function () {
      atualizar.forEach(function (f) {
        f();
      });
    });
  });
  document.getElementById("py").addEventListener("change", function () {
    atualizar.forEach(function (f) {
      f();
    });
  });
  document.querySelectorAll("[data-copia]").forEach(function (b) {
    b.addEventListener("click", function () {
      copiar(b.dataset.copia, b);
    });
  });
})();
