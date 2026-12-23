// Does the office suite (inkdos/) still do exactly what it did? Gives the same files to the readers and writers of two
// versions of the code, the one of an older commit and this checkout, and compares the complete results; then uses the
// pages of the apps the same way in both and compares what they show and what they save. For a change that must not
// change behaviour.
//
//   node tests/office-same.mjs [APP...]   documents, spreadsheets, presentations, epub, pdf, txt (default: all)
//   BASE=origin/main                      the commit to compare with
//   NOW=HEAD                              a commit to use in place of the files of this checkout
//   ONLY=readers | screens                only one of the two halves
//   DAMAGED=60  ACTIONS=120               how many damaged copies of each sample, how many random actions on a page
//   RUNS=4                                a page that differs is used again, up to this many times in all
//   SHOW="name of a case"                 writes both texts of that case in the folder OUT
//   COVERAGE=file.json                    writes which parts of this checkout's code did not run
//
// The samples are in tests/office-samples/ (made with openpyxl, python-pptx, python-docx and LibreOffice) and
// testes/tudo/f/. Damaged copies, formulas, drawings and RTF text are made up here, always the same ones.
// Needs git and Playwright with Chromium. Only this checkout is served; other sites are not reached.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { basename, extname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { readerCases, waitForApp } from "./office-cases.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const { env } = process;
const BASE = env.BASE || "origin/main";
const DAMAGED = Number(env.DAMAGED ?? 60);
const ACTIONS = Number(env.ACTIONS ?? 120);
const RUNS = Number(env.RUNS ?? 4);
const SHOW = env.SHOW || "";
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".json": "application/json" };
const SCRIPT = "text/javascript";
Object.assign(TYPES, { ".js": SCRIPT, ".mjs": SCRIPT, ".svg": "image/svg+xml", ".png": "image/png" });
Object.assign(TYPES, { ".wasm": "application/wasm" });

// ---- The two copies of the site, one at a time at the same address ----

function filesOf(commit) {
  const files = new Map();
  return (file) => {
    if (!files.has(file)) {
      const { status, stdout } = spawnSync("git", ["show", `${commit}:${file}`], { maxBuffer: 1 << 28 });
      files.set(file, status === 0 ? stdout : null);
    }
    return files.get(file);
  };
}
const readOld = filesOf(BASE);
const readHere = (file) => (!file.includes("..") && existsSync(file) ? readFileSync(file) : null);
const readNow = env.NOW ? filesOf(env.NOW) : readHere;
let readFile = readOld;
const server = createServer((request, response) => {
  const file = decodeURIComponent(new URL(request.url, "http://localhost").pathname).slice(1);
  const body = readFile(file);
  response.writeHead(body ? 200 : 404, {
    "Content-Type": TYPES[extname(file)] || "application/octet-stream",
    "Cache-Control": "no-store",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
  });
  response.end(body || "not found");
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;

const samples = {};
for (const folder of ["tests/office-samples", "testes/tudo/f"]) {
  for (const name of readdirSync(folder)) {
    const bytes = readFileSync(join(folder, name));
    if (name.endsWith(".gz")) samples[basename(name, ".gz")] = gunzipSync(bytes);
    else samples[name] = bytes;
  }
}

// ---- A page of an app, the same every time ----

const probes = readFileSync(new URL("./office-probes.js", import.meta.url), "utf8");

// Runs before the scripts of the page.
function prepare() {
  globalThis.savedBlobs = [];
  const createObjectURL = URL.createObjectURL;
  URL.createObjectURL = (blob) => {
    globalThis.savedBlobs.push(blob);
    return createObjectURL.call(URL, blob);
  };
  // saving goes to a download, which is a blob: address
  delete globalThis.showSaveFilePicker;
  delete Navigator.prototype.share;
  delete Navigator.prototype.canShare;
  // no slow scrolling, which ends at another moment each time
  for (const name of ["scrollTo", "scrollBy", "scrollIntoView"]) {
    const scroll = Element.prototype[name];
    Element.prototype[name] = function (...args) {
      if (args[0]?.behavior) args[0] = { ...args[0], behavior: "instant" };
      return scroll.apply(this, args);
    };
  }
  globalThis.confirm = () => true;
  globalThis.alert = () => {};
  globalThis.prompt = () => "7";
  globalThis.open = () => null;
  globalThis.print = () => {};
}

async function openApp(browser, app, isNow, coverage) {
  readFile = isNow ? readNow : readOld;
  const viewport = { width: 1280, height: 800 };
  const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
  context.setDefaultTimeout(20000);
  await context.route(
    (url) => /^http/.test(url.protocol) && url.origin !== origin,
    (route) => route.abort(),
  );
  const tab = await context.newPage();
  await tab.clock.setFixedTime(new Date("2026-01-02T10:00:00Z")); // timers go on
  await tab.addInitScript(prepare);
  await tab.addInitScript(probes);
  await tab.addInitScript(() => officeProbes.restart(5));
  tab.errors = [];
  const add = (text) => tab.errors.push(text.replaceAll(origin, "").replace(/\?v=\d+|:\d+:\d+|\n[^]*/g, ""));
  tab.on("pageerror", (error) => add(`${error.name}: ${error.message}`));
  tab.on("console", (message) => message.type() === "error" && add(message.text()));
  tab.on("filechooser", () => {});
  tab.on("dialog", (dialog) => dialog.accept().catch(() => {}));
  if (coverage) await tab.coverage.startJSCoverage({ resetOnNavigation: false });
  await tab.goto(`${origin}/inkdos/apps/${app}/index.html`, { waitUntil: "load" });
  await tab.waitForFunction(waitForApp, app);
  if (app === "epub") await tab.evaluate(readFileSync("inkdos/apps/documents/vendor/jszip.min.js", "utf8")); // to damage
  await tab.waitForTimeout(700); // the last parts are loaded by the page itself
  // nothing may take the tab to another page; the answer "no content" leaves it where it is
  await tab.route("**/*", (route) => {
    const request = route.request();
    if (request.isNavigationRequest() && request.frame() === tab.mainFrame()) return route.fulfill({ status: 204 });
    return route.fallback();
  });
  return tab;
}

// ---- What a page shows ----

async function lookAt(tab, name) {
  await tab.evaluate(async (label) => {
    const { hash, plainBlobs, results } = officeProbes;
    // A sheet adds the cells of its grid as they scroll into view, so their order in the page depends on the moment. Each
    // one says its own place (grid-area), which is what is seen: they are compared in the order of their places.
    const sortGrids = (page) => {
      const grids = new Set([...page.querySelectorAll('[style*="grid-area"]')].map((cell) => cell.parentElement));
      for (const grid of grids) {
        const placed = [...grid.children].filter((cell) => cell.style.gridArea);
        const others = [...grid.children].filter((cell) => !cell.style.gridArea);
        const keys = new Map(placed.map((cell) => [cell, `${cell.style.gridArea} ${cell.outerHTML}`]));
        placed.sort((a, b) => (keys.get(a) < keys.get(b) ? -1 : 1));
        grid.replaceChildren(...others, ...placed);
      }
    };
    const look = () => {
      const fields = [...document.querySelectorAll("input,select,textarea")].map((e) => `${e.value} ${e.checked}`);
      const drawings = [...document.querySelectorAll("canvas")].map((e) => {
        try {
          return `${e.width}x${e.height} ${hash(e.toDataURL())}`;
        } catch {
          return "closed canvas";
        }
      });
      // which files the code and the styles are in may change; the rules, in their order, may not
      const copy = document.documentElement.cloneNode(true);
      sortGrids(copy);
      const page = copy.outerHTML
        .replace(/\s*(<(style|script)\b[^>]*>[^]*?<\/\2>|<link\b[^>]*>)\s*/g, "")
        .replace(/ 'sha256-[^']*'/g, "");
      const rules = [...document.styleSheets].flatMap((sheet) =>
        [...sheet.cssRules].map((rule) => rule.cssText.replace(/,\s+/g, ",")),
      );
      return [plainBlobs(page).replace(/\?v=\d+/g, ""), ...rules, ...fields, ...drawings].join("\n");
    };
    // until it stops changing
    let text = look();
    for (let same = 0, turn = 0; same < 3 && turn < 40; turn++) {
      await new Promise((done) => setTimeout(done, 30));
      const next = look();
      same = next === text ? same + 1 : 0;
      text = next;
    }
    await officeProbes.record(`${label}: page`, () => text);
    for (const blob of globalThis.savedBlobs.splice(0)) await officeProbes.record(`${label}: blob`, () => blob);
    return results.length;
  }, name);
}

// Presses every button of the page in turn, then does random things with the mouse and the keyboard.
async function useScreens(tab, sample) {
  if (sample) {
    const file = { name: sample, mimeType: "application/octet-stream", buffer: samples[sample] };
    await tab.locator("#fileInput,#txtInput").first().setInputFiles(file);
    await tab.waitForTimeout(1500);
  }
  await lookAt(tab, `${sample} open`);
  const count = await tab.evaluate(() => {
    globalThis.buttons = [...document.querySelectorAll("button,select,input[type=checkbox],[role=menuitem]")];
    return globalThis.buttons.length;
  });
  for (let index = 0; index < count; index++) {
    const label = await tab.evaluate((at) => {
      const e = globalThis.buttons[at];
      const name = (e.id || e.textContent.trim() || e.title || e.getAttribute("aria-label") || "").slice(0, 40);
      if (e.disabled || !e.isConnected || /open|new|home|restore|recover|full|print/i.test(name)) return "";
      officeProbes.restart(at + 1);
      if (e.tagName === "SELECT") {
        e.selectedIndex = (e.selectedIndex + 1) % Math.max(1, e.options.length);
        e.dispatchEvent(new Event("change", { bubbles: true }));
      } else e.click();
      return name || "no name";
    }, index);
    if (label) await lookAt(tab, `${sample} button ${index} ${label}`);
  }
  await tab.evaluate(() => officeProbes.restart(3));
  let number = 11;
  const upTo = (limit) => {
    number = (number * 48271) % 2147483647;
    return number % limit;
  };
  const keys = ["Enter", "Tab", "Escape", "Delete", "Backspace", "Control+z", "Control+y", "Control+b", "Control+a"];
  keys.push("ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Shift+ArrowDown", "Shift+ArrowRight", "PageDown");
  keys.push("Control+c", "Control+v", "Control+x", "F2", "Home", "End", "Control+d", "Control+f", "Control+i");
  for (let step = 0; step < ACTIONS; step++) {
    const [x, y, kind] = [40 + upTo(1200), 90 + upTo(660), upTo(8)];
    if (kind < 2) await tab.mouse.click(x, y, { clickCount: kind + 1 });
    else if (kind === 2) {
      await tab.mouse.move(x, y);
      await tab.mouse.down();
      await tab.mouse.move(40 + upTo(1200), 90 + upTo(660), { steps: 3 });
      await tab.mouse.up();
    } else if (kind === 3) await tab.keyboard.type(["abc", "=1+2", "12.5", "Te xt", "=SUM(A1:B3)"][upTo(5)]);
    else await tab.keyboard.press(keys[upTo(keys.length)]);
    await lookAt(tab, `${sample} action ${step}`);
  }
}

const SCREENS = {
  documents: ["", "text.docx", "text.doc", "text.rtf", "documento-1pag.docx"],
  spreadsheets: ["", "book.xlsx", "book.xls", "planilha-50linhas.xlsx"],
  presentations: ["", "deck.pptx", "deck.ppt", "apresentacao-3slides.pptx"],
  epub: ["", "livro-3cap.epub"],
  pdf: ["", "pages.pdf"],
  txt: ["", "text.rtf"],
};

// ---- Both versions, compared ----

// All pages share one clipboard: without this, a page would paste what the page before it copied.
async function resetClipboard(browser) {
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const tab = await context.newPage();
  await tab.goto(`${origin}/biome.json`);
  await tab.evaluate(() => navigator.clipboard.writeText("from the clipboard"));
  await context.close();
}

// The results of the readers of an app ("readers"), or of its page with one sample open.
async function collect(browser, app, part, isNow, coverage) {
  await resetClipboard(browser);
  const tab = await openApp(browser, app, isNow, coverage);
  await tab.evaluate((text) => officeProbes.showOnly(text), SHOW);
  if (part === "readers") {
    const files = Object.fromEntries(Object.entries(samples).map(([name, bytes]) => [name, bytes.toString("base64")]));
    await tab.evaluate(readerCases, { app, files, damaged: DAMAGED });
  } else await useScreens(tab, part);
  const all = await tab.evaluate(() => officeProbes.results);
  all.push([`${part || "empty"}: errors`, tab.errors.sort().join("\n"), tab.errors.join("\n")]);
  if (coverage) coverage.push(...(await tab.coverage.stopJSCoverage()));
  await tab.context().close();
  return all;
}

// A page draws in steps, and what is seen in between depends on the moment: the old code differs from itself now and
// then. So a case is different only when none of the runs of the new code gave what one of the old code gave. On a slow
// machine a button is now and then pressed at another moment, which gives cases that other runs of the same code do not
// have: a case that one version never gave is different only when the other version gave it in every run.
async function compare(browser, app, part) {
  // name → what each version gave: { before: Map(result → text), now: Map(result → text), runs: how many runs gave it }
  const cases = new Map();
  const add = (version, results) => {
    for (const [name, result, text] of results) {
      if (!cases.has(name)) cases.set(name, { before: new Map(), now: new Map(), runs: { before: 0, now: 0 } });
      cases.get(name)[version].set(result, text);
    }
    for (const name of new Set(results.map(([name]) => name))) cases.get(name).runs[version]++;
  };
  let run = 0;
  const differs = ([, { before, now, runs }]) => {
    if (!before.size || !now.size) return Math.max(runs.before, runs.now) === run;
    return ![...now.keys()].some((result) => before.has(result));
  };
  let different = [];
  let failed = 0;
  while (run < RUNS) {
    run++;
    const before = await collect(browser, app, part, false);
    failed = before.filter(([, , text]) => text.startsWith("threw")).length;
    add("before", before);
    add("now", await collect(browser, app, part, true, coverage));
    different = [...cases].filter(differs);
    if (!different.length) break;
  }
  for (const [name, { before, now }] of different.slice(0, 10))
    console.log(`DIFFERENT ${app}: ${name}`, [...before.keys()], [...now.keys()]);
  const shown = different.find(([name]) => SHOW && name.includes(SHOW));
  if (shown) {
    writeFileSync(join(env.OUT || ".", "before.txt"), [...shown[1].before.values()][0] || "");
    writeFileSync(join(env.OUT || ".", "now.txt"), [...shown[1].now.values()][0] || "");
  }
  return { count: cases.size, failed, different: different.length };
}

const wanted = process.argv.slice(2);
const apps = wanted.length ? wanted : Object.keys(SCREENS);
const coverage = env.COVERAGE ? [] : null;
let good = 0;
let bad = 0;
const browser = await chromium.launch();
for (const app of apps) {
  const parts = [...(env.ONLY === "screens" ? [] : ["readers"]), ...(env.ONLY === "readers" ? [] : SCREENS[app])];
  for (const part of parts) {
    const { count, failed, different } = await compare(browser, app, part);
    good += count - different;
    bad += different;
    const what = `${app} ${part || "empty"}: ${count} results, ${failed} of them errors, ${different} different`;
    console.log(`${different ? "FAIL" : "OK  "} ${what}`);
  }
}
await browser.close();
server.close();
if (coverage) writeFileSync(env.COVERAGE, JSON.stringify(coverage));
console.log("=== SUMMARY ===");
console.log(`${bad ? "FAIL" : "OK"} ${good} results the same as ${BASE}, ${bad} different`);
process.exitCode = bad ? 1 : 0;
