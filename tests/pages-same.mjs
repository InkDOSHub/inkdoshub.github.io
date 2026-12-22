// Opens every page of the Hub twice, as it was before a change and as it is now, and compares the two: errors in the
// console, visible text, the style rules in use and a screenshot. For a change that must not change behaviour.
//
//   node tests/pages-same.mjs [PART...]   only the pages whose path has one of these parts ("home" is index.html)
//   BASE=origin/main                      the commit to compare with
//   SHOTS=folder                          keeps the screenshots that differ
//
// Needs git and Playwright with Chromium. Only this checkout is served; other sites are not reached.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, matchesGlob } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE || "origin/main";
const SCREENS = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];
const SETTLE_MS = 1200;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wasm": "application/wasm",
};

const git = (...args) => spawnSync("git", args, { maxBuffer: 1 << 28 });

function pagesToOpen(parts) {
  const { files } = JSON.parse(readFileSync("biome.json", "utf8"));
  const thirdParty = files.includes.filter((item) => item[0] === "!").map((item) => item.slice(1));
  const isOurs = (page) => !thirdParty.some((item) => matchesGlob(page, item) || matchesGlob(page, `${item}/**`));
  const pages = git("ls-files", "*.html").stdout.toString().trim().split("\n").filter(isOurs);
  if (!parts.length) return pages;
  return pages.filter((page) => parts.some((part) => (part === "home" ? page === "index.html" : page.includes(part))));
}

// ---- The two copies of the site, one at a time at the same address ----

let readFile;
function serve() {
  const server = createServer((request, response) => {
    let file = decodeURIComponent(new URL(request.url, "http://localhost").pathname).slice(1);
    if (!file || file.endsWith("/")) file += "index.html";
    const body = readFile(file);
    const headers = { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" };
    // as in _headers: every page is isolated, except the home page
    if (file !== "index.html") {
      headers["Cross-Origin-Opener-Policy"] = "same-origin";
      headers["Cross-Origin-Embedder-Policy"] = "require-corp";
    }
    response.writeHead(body ? 200 : 404, headers);
    response.end(body || "not found");
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done(server)));
}

const oldFiles = new Map();
function readOld(file) {
  if (!oldFiles.has(file)) {
    const { status, stdout } = git("show", `${BASE}:${file}`);
    oldFiles.set(file, status === 0 ? stdout : null);
  }
  return oldFiles.get(file);
}
const readNow = (file) => (!file.includes("..") && existsSync(file) ? readFileSync(file) : null);

// ---- What is compared ----

// Runs in the page.
function readPage() {
  // The browser keeps a --name value as it was written; there, spaces, the kind of quote and .5 or 0.50 mean nothing.
  const changes = [
    [/\s+/g, " "],
    [/(--[\w-]+:) /g, "$1"],
    [/ ?([,/()*]) ?/g, "$1"],
    [/(?<before>^|[^\w.])\.(?=\d)/g, "$<before>0."],
    [/(\.\d*[1-9])0+(?!\d)/g, "$1"],
    [/'/g, '"'],
  ];
  const plain = (css) => changes.reduce((text, [what, by]) => text.replace(what, by), css);
  const rules = [];
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules) rules.push(plain(rule.cssText));
    } catch {
      rules.push("sheet of another site");
    }
  }
  return { text: document.body.innerText, title: document.title, rules };
}

async function open(browser, server, copy, page, viewport) {
  readFile = copy;
  const origin = `http://127.0.0.1:${server.address().port}`;
  const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
  try {
    await context.route(
      (url) => /^http/.test(url.protocol) && url.origin !== origin,
      (route) => route.abort(),
    );
    const tab = await context.newPage();
    await tab.clock.setFixedTime(new Date("2026-01-02T10:00:00Z")); // timers go on
    const errors = [];
    // The address, the version numbers and the position in the file are not the error.
    const add = (text) => {
      const plain = text.replaceAll(origin, "").replace(/\?v=\d+/g, "");
      errors.push(plain.replace(/:\d+:\d+/g, "").replace(/'sha256-[^']+'/g, "hash"));
    };
    tab.on("console", (message) => message.type() === "error" && add(`${message.text()} ${message.location().url}`));
    tab.on("pageerror", (error) => add(`${error.name}: ${error.message}`));
    await tab.goto(`${origin}/${page}`, { waitUntil: "load", timeout: 30000 });
    await tab.waitForTimeout(SETTLE_MS);
    const seen = await tab.evaluate(readPage).catch(async () => {
      await tab.waitForLoadState("load"); // the page went to another page by itself
      return tab.evaluate(readPage);
    });
    const shot = await tab.screenshot({ animations: "disabled", caret: "hide" });
    return { ...seen, address: tab.url().replace(origin, ""), errors: errors.sort(), shot };
  } finally {
    await context.close();
  }
}

// Share of pixels that differ, 0 to 1. The browser does not draw the edges of an icon the same way every time: a
// difference of up to 16 of 255 does not count.
async function shotDifference(browser, before, now) {
  if (before.equals(now)) return 0;
  const tab = await browser.newPage();
  try {
    return await tab.evaluate(
      async (images) => {
        const pixels = [];
        for (const image of images) {
          const blob = await (await fetch(`data:image/png;base64,${image}`)).blob();
          const bitmap = await createImageBitmap(blob);
          const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
          context.drawImage(bitmap, 0, 0);
          pixels.push(context.getImageData(0, 0, bitmap.width, bitmap.height).data);
        }
        const [first, second] = pixels;
        if (first.length !== second.length) return 1;
        let count = 0;
        for (let pixel = 0; pixel < first.length; pixel += 4) {
          if ([0, 1, 2].some((color) => Math.abs(first[pixel + color] - second[pixel + color]) > 16)) count++;
        }
        return count / (first.length / 4);
      },
      [before.toString("base64"), now.toString("base64")],
    );
  } finally {
    await tab.close();
  }
}

function differences(before, now) {
  const found = [];
  const earlier = [...before.errors];
  for (const error of now.errors) {
    const index = earlier.indexOf(error);
    if (index < 0) found.push(`new console error: ${error.slice(0, 200)}`);
    else earlier.splice(index, 1);
  }
  for (const part of ["address", "title", "text"]) if (before[part] !== now[part]) found.push(`another ${part}`);
  const rule = now.rules.findIndex((text, index) => text !== before.rules[index]);
  if (rule >= 0 || before.rules.length !== now.rules.length) {
    const [old, today] = [before.rules[rule] || "", now.rules[rule] || ""];
    const place = Math.max(0, [...today].findIndex((letter, index) => letter !== old[index]) - 30);
    found.push(`another style rule: "${today.slice(place, place + 90)}", before "${old.slice(place, place + 90)}"`);
  }
  return found;
}

async function comparePage(browser, server, page, viewport) {
  let found;
  // A page still loading when it was read, or closed by the browser, is read again, once.
  for (let attempt = 0; attempt < 2; attempt++) {
    let before, now;
    try {
      before = await open(browser, server, readOld, page, viewport);
      now = await open(browser, server, readNow, page, viewport);
    } catch (error) {
      found = [error.message.split("\n")[0]];
      continue;
    }
    found = differences(before, now);
    const changed = await shotDifference(browser, before.shot, now.shot);
    if (changed) {
      found.push(`screenshot: ${(changed * 100).toFixed(3)}% of the pixels differ`);
      if (process.env.SHOTS) {
        mkdirSync(process.env.SHOTS, { recursive: true });
        const name = join(process.env.SHOTS, `${page.replaceAll("/", "_")}-${viewport.width}`);
        writeFileSync(`${name}-before.png`, before.shot);
        writeFileSync(`${name}-now.png`, now.shot);
      }
    }
    if (!found.length) {
      return {
        found,
        note: `${now.text.length} characters, ${now.rules.length} rules, ${now.errors.length} old errors`,
      };
    }
  }
  return { found };
}

const pages = pagesToOpen(process.argv.slice(2));
const server = await serve();
const browser = await chromium.launch();
let failed = 0;
for (const page of pages) {
  for (const viewport of SCREENS) {
    const { found, note } = await comparePage(browser, server, page, viewport);
    if (found.length) failed++;
    console.log(
      `${found.length ? "FAIL" : "OK  "} ${page} ${viewport.width}x${viewport.height} ${note || found.join("; ")}`,
    );
  }
}
await browser.close();
server.close();
console.log("=== SUMMARY ===");
const total = pages.length * SCREENS.length;
console.log(`${failed || !total ? "FAIL" : "OK"} ${total - failed} of ${total} pages the same as ${BASE}`);
process.exitCode = failed || !total ? 1 : 0;
