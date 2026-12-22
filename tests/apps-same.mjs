// Uses the apps of the Hub twice, as they were before a change and as they are now, and compares what the page looks
// like after every step (its whole HTML, the values of the fields, the files it made and the errors). For a change
// that must not change behaviour; pages-same.mjs only opens the pages.
//
//   node tests/apps-same.mjs [PART...]    only the scenarios whose name has one of these parts
//   BASE=origin/main                      the commit to compare with
//   STEPS=1                               shows every step
//   INKSHELL=folder                       a checkout of InkShell, for the apps that use its tools
//
// Every app also has a tour: each button, box and list of the page is used once, in the same order in both copies.
// Needs git and Playwright with Chromium.
import { createRequire } from "node:module";
import { SCENARIOS } from "./app-scenarios.mjs";
import { BASE, readNow, readOld, serve, showCopy } from "./two-copies.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");

// Runs in the page before its own code: notes the files the page makes.
function watchFiles() {
  window.madeFiles = [];
  const create = URL.createObjectURL;
  URL.createObjectURL = (blob) => {
    if (blob instanceof Blob) {
      const note = { type: blob.type, name: blob.name || "", size: blob.size };
      window.madeFiles.push(note);
      note.ready = blob
        .arrayBuffer()
        .then((bytes) => crypto.subtle.digest("SHA-256", bytes))
        .then((hash) => {
          note.hash = [...new Uint8Array(hash).slice(0, 6)].map((byte) => byte.toString(16)).join("");
        })
        .catch(() => {});
    }
    return create.call(URL, blob);
  };
  // the same choice in every run
  let seed = 1;
  Math.random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

// Runs in the page: everything that can be seen or read, as text.
async function readPage(withHashes) {
  await Promise.all((window.madeFiles || []).map((file) => file.ready));
  for (const field of document.querySelectorAll("input,select,textarea")) {
    if (field.type !== "file") field.setAttribute("now", field.type === "checkbox" ? field.checked : field.value);
  }
  const page = document.body.cloneNode(true);
  for (const field of document.querySelectorAll("[now]")) field.removeAttribute("now");
  for (const code of page.querySelectorAll("script")) code.replaceWith("\n");
  const files = (window.madeFiles || []).map((file) =>
    [file.type, file.name, file.size, withHashes ? file.hash : ""].join(" "),
  );
  const html = page.outerHTML.replace(/></g, ">\n<").replace(/\s*\n\s*/g, "\n");
  return `${document.title}\n${html}\nfiles made:\n${files.join("\n")}`;
}

// Runs in the page: uses the next control that was not used yet; returns its name, or null at the end.
function useNext(skip) {
  window.usedControls ||= new Set();
  const controls = document.querySelectorAll("button,summary,select,input:not([type=file]),[role=button],[role=tab],a");
  for (const control of controls) {
    if (!control.checkVisibility({ visibilityProperty: true }) || control.disabled) continue;
    const text = (control.textContent || control.placeholder || "").trim().slice(0, 40);
    const name = [control.tagName, control.id, control.className, control.title, control.value, text].join("|");
    if (window.usedControls.has(name) || (skip && new RegExp(skip).test(name))) continue;
    window.usedControls.add(name);
    if (control.tagName === "A" && control.hasAttribute("href") && !/^(#|blob:)/.test(control.getAttribute("href"))) {
      continue;
    }
    if (control.tagName === "SELECT") {
      control.selectedIndex = (control.selectedIndex + 1) % control.options.length;
      control.dispatchEvent(new Event("input", { bubbles: true }));
      control.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (control.tagName === "INPUT" && !/^(checkbox|radio|button|submit)$/.test(control.type)) {
      const usable = { range: control.min || "0", number: "2", color: "#336699" };
      control.value = usable[control.type] || "a";
      control.dispatchEvent(new Event("input", { bubbles: true }));
      control.dispatchEvent(new Event("change", { bubbles: true }));
    } else control.click();
    return name.replace(/\s+/g, " ");
  }
  return null;
}

async function play(browser, server, copy, scenario) {
  showCopy(copy);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const context = await browser.newContext({
    viewport: { width: 1000, height: 900 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
    locale: scenario.locale || "en-US",
    acceptDownloads: false,
  });
  const steps = [];
  try {
    await context.route(
      (url) => /^http/.test(url.protocol) && url.origin !== origin,
      (route) => route.abort(),
    );
    let errors = [];
    const tab = await context.newPage();
    tab.setDefaultTimeout(15000);
    context.on("page", (opened) => opened.close().catch(() => {}));
    if (!scenario.realTime) await tab.clock.setFixedTime(new Date("2026-01-02T10:00:00Z")); // timers go on
    await tab.addInitScript(watchFiles);
    if (scenario.before) await tab.addInitScript(scenario.before);
    tab.on("dialog", (dialog) => {
      errors.push(`dialog: ${dialog.message()}`);
      dialog.dismiss().catch(() => {});
    });
    const plain = (value) =>
      value
        .replaceAll(origin, "")
        .replace(/\?v=\d+/g, "")
        .replace(/blob:[^"')\s]+/g, "blob:")
        .replace(/:\d+:\d+/g, "");
    tab.on("pageerror", (error) => errors.push(plain(`${error.name}: ${error.message}`)));
    await tab.goto(`${origin}/${scenario.page}`, { waitUntil: "load", timeout: 30000 });
    await tab.waitForTimeout(700);
    const step = async (name) => {
      const read = () => tab.evaluate(readPage, !scenario.anyHash);
      const page = await read().catch(async () => {
        await tab.waitForLoadState("load"); // the page went to another page by itself
        return read();
      });
      const clean = scenario.clean ? scenario.clean(plain(page)) : plain(page);
      if (process.env.STEPS) console.log(`       ${name}`);
      steps.push({ name, seen: `${plain(tab.url())}\n${clean}\n${errors.sort().join("\n")}` });
      errors = [];
    };
    await step("open");
    const tour = async (skip, most = 60) => {
      for (let count = 0; count < most; count++) {
        const name = await tab.evaluate(useNext, skip).catch(() => "(left the page)");
        if (!name) break;
        await tab.waitForTimeout(120);
        await step(`use ${name}`);
      }
    };
    await scenario.run({ tab, step, tour }).catch((error) => {
      steps.push({ name: `stopped: ${error.message.split("\n").slice(0, 12).join(" ")}`, seen: "" });
    });
  } finally {
    await context.close();
  }
  return steps;
}

function firstDifference(before, now) {
  const length = Math.max(before.length, now.length);
  for (let index = 0; index < length; index++) {
    const [old, today] = [before[index], now[index]];
    if (!old || !today) return `step ${index + 1} only ${old ? "before" : "now"}: ${(old || today).name}`;
    if (old.name !== today.name) return `step ${index + 1} is "${today.name}", before "${old.name}"`;
    if (old.seen === today.seen) continue;
    const [first, second] = [old.seen.split("\n"), today.seen.split("\n")];
    const line = first.findIndex((value, place) => value !== second[place]);
    const place = line < 0 ? first.length : line;
    return `step "${today.name}": "${(second[place] || "").slice(0, 160)}", before "${(first[place] || "").slice(0, 160)}"`;
  }
  return "";
}

const parts = process.argv.slice(2);
const scenarios = SCENARIOS.filter(({ name }) => !parts.length || parts.some((part) => name.includes(part)));
const server = await serve();
const browser = await chromium.launch();
let failed = 0;
for (const scenario of scenarios) {
  let difference;
  let steps = [];
  // a step read while the page was still working is read again, once
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = await play(browser, server, readOld, scenario);
    steps = await play(browser, server, readNow, scenario);
    difference = firstDifference(before, steps);
    if (!difference) break;
  }
  const stopped = steps.find(({ name }) => name.startsWith("stopped"));
  const bad = difference || (stopped && stopped.name);
  if (bad) failed++;
  console.log(`${bad ? "FAIL" : "OK  "} ${scenario.name} ${bad || `${steps.length} steps the same`}`);
}
await browser.close();
server.close();
console.log("=== SUMMARY ===");
console.log(
  `${failed || !scenarios.length ? "FAIL" : "OK"} ${scenarios.length - failed} of ${scenarios.length} scenarios the same as ${BASE}`,
);
process.exitCode = failed || !scenarios.length ? 1 : 0;
