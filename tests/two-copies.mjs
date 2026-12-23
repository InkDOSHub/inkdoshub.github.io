// Serves two copies of the site, one at a time at the same address: as it is in this checkout and as it was in the
// commit BASE. Used by pages-same.mjs and apps-same.mjs. INKSHELL=folder also serves a checkout of InkShell (the tools
// it lends to the apps) at /InkShell/.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname } from "node:path";

export const BASE = process.env.BASE || "origin/main";
const INKSHELL = process.env.INKSHELL;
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

export const git = (...args) => spawnSync("git", args, { maxBuffer: 1 << 28 });

let readFile;
export function showCopy(copy) {
  readFile = copy;
}

export function serve() {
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
export function readOld(file) {
  if (file.startsWith("InkShell/")) return readNow(file);
  if (!oldFiles.has(file)) {
    const { status, stdout } = git("show", `${BASE}:${file}`);
    oldFiles.set(file, status === 0 ? stdout : null);
  }
  return oldFiles.get(file);
}
export function readNow(file) {
  if (file.includes("..")) return null;
  const path = INKSHELL && file.startsWith("InkShell/") ? file.replace("InkShell", INKSHELL) : file;
  return existsSync(path) ? readFileSync(path) : null;
}
