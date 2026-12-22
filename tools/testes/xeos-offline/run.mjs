// XEOS-OFFLINE: does the Hub open with no internet in a browser with no service worker (XeOS = WebKit inside an app)?
// WebKit with navigator.serviceWorker removed, a profile on disk; visit the home screen and two apps, then go offline and
// open them again, plus apps never visited; then wait past the 5 min freshness of the disk cache (worker.js guardar) and retry.
// node tools/testes/xeos-offline/run.mjs [webkit|chromium]   (env BASE = a Workers preview; WAIT=0 skips the 5 min wait)
import { chromium, webkit } from "playwright";
import fs from "node:fs";
const MODE = process.argv[2] || "webkit",
  BASE = (process.env.BASE || "https://hub.inkdos.workers.dev").replace(/\/$/, "");
const prof = fs.mkdtempSync("/tmp/xo-prof-");
const ctx = await (MODE === "webkit" ? webkit : chromium).launchPersistentContext(prof, {
  viewport: { width: 1024, height: 768 },
  serviceWorkers: "block",
});
await ctx.addInitScript(() => {
  try {
    delete Navigator.prototype.serviceWorker;
  } catch (e) {}
});
const p = ctx.pages()[0] || (await ctx.newPage());
const rows = [];
const open = async (path) => {
  try {
    const r = await p.goto(BASE + path, { waitUntil: "load", timeout: 30000 });
    await p.waitForTimeout(1500);
    const t = await p.title(),
      n = await p.evaluate(() => (document.body ? document.body.innerText.length : 0));
    const cc = r ? (await r.allHeaders())["cache-control"] : "";
    return {
      ok: !!r && r.ok() && n > 20,
      how:
        (r ? r.status() + " [" + (cc || "-") + "]" + (r.fromServiceWorker() ? " sw" : "") : "no response") +
        ', "' +
        t.slice(0, 40) +
        '", ' +
        n +
        " chars",
    };
  } catch (e) {
    return { ok: false, how: String(e.message).split("\n")[0].slice(0, 90) };
  }
};
const expectFail = (name, r) =>
  check(name, { ok: !r.ok, how: (r.ok ? "opened?! " : "did not open, as expected: ") + r.how });
const check = (name, r) => {
  rows.push([r.ok, name + " — " + r.how]);
  console.log((r.ok ? "OK   " : "FAIL ") + name + " — " + r.how);
};
const VISIT = ["/", "/apps/inktools/", "/inkdos/apps/txt/"],
  NEVER = ["/apps/video/"],
  PANEL = ["/apps/transferir/", "/inkdos/apps/pdf/", "/inkdos/apps/documents/"],
  WARM = ["/apps/musica/", "/inkdos/apps/epub/"];
for (const u of VISIT) check("online, first visit " + u, await open(u));
const ck = (await ctx.cookies(BASE)).find((c) => c.name === "inknosw");
rows.push([!!ck, "cookie inknosw=1 set (asks the server to keep files on disk)"]);
console.log((ck ? "OK   " : "FAIL ") + "cookie inknosw " + (ck ? "set" : "missing"));
// the Offline panel on the home screen: keep the "inkdos" group (document apps); the base (home + light apps) goes along
const NOME = process.env.GROUP_NAME || "Documents (InkDOS)";
await p.goto(BASE + "/");
await p.waitForTimeout(1500);
const kept = await p.evaluate(async (nome) => {
  document.getElementById("menu-inicio").open = true;
  document.getElementById("btn-offline").click();
  await new Promise((r) => setTimeout(r, 1500));
  const it = [...document.querySelectorAll(".off-item")].find(
    (b) => (b.querySelector(".off-nome") || {}).textContent === nome,
  );
  if (!it)
    return "group not found: " + [...document.querySelectorAll(".off-nome")].map((e) => e.textContent).join(" | ");
  it.click();
  for (let i = 0; i < 240; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const st = (document.querySelector(".off-status") || {}).textContent || "";
    if (/✓/.test(st)) return "kept in " + (i + 1) + " s; " + st;
  }
  return "timeout: " + (document.querySelector(".off-status") || {}).textContent;
}, NOME);
rows.push([/^kept/.test(kept), "Offline panel: keep the document apps — " + kept]);
console.log("panel: " + kept);
// warmed: fetched by the page (what the Offline panel would do), never opened
const warm = await p.evaluate(async (us) => {
  const out = [];
  for (const u of us) {
    const r = await fetch(u, { cache: "reload" });
    const t = await r.text();
    out.push(r.status + " " + t.length);
  }
  return out.join(", ");
}, WARM);
console.log("warmed by fetch: " + warm);
await ctx.setOffline(true);
for (const u of WARM) check("offline, fetched by the page but never opened " + u, await open(u));
for (const u of VISIT) check("offline, visited " + u, await open(u));
for (const u of PANEL) check("offline, kept by the Offline panel, never opened " + u, await open(u));
for (const u of NEVER) expectFail("offline, never visited nor kept " + u, await open(u));
if (process.env.WAIT !== "0") {
  await ctx.setOffline(false);
  await p.goto("about:blank");
  await ctx.setOffline(true);
  console.log("waiting 330 s (past max-age)...");
  await new Promise((r) => setTimeout(r, 330000));
  for (const u of VISIT) check("offline after 5.5 min, visited " + u, await open(u));
  for (const u of WARM) check("offline after 5.5 min, fetched by the page " + u, await open(u));
  for (const u of PANEL) check("offline after 5.5 min, kept by the panel " + u, await open(u));
}
await ctx.close();
const ok = rows.filter((r) => r[0]).length;
const out =
  rows.map(([g, t]) => (g ? "OK   " : "FAIL ") + t).join("\n") +
  `\n=== SUMMARY ===\nXEOS-OFFLINE [${MODE}]: ${ok === rows.length ? "OK" : "FAIL"} ${ok}/${rows.length} (bigger is better)`;
fs.writeFileSync(`xeos-offline-${MODE}.txt`, out + "\n");
console.log(out);
await new Promise((r) => setTimeout(r, 10));
process.exit(ok === rows.length ? 0 : 1);
