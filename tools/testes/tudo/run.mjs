// Runs testes/tudo ("Test everything") in a real browser against the live Hub: the page itself comes from this checkout,
// every app it drives comes from the live site, the way a person opens it.
// node tools/testes/tudo/run.mjs [chromium|webkit|iphone]  (iphone = WebKit as an iPhone: screen, touch, iOS identity, share sheet)
//   (env ONLY=archives,terminal runs only those groups;
// env BASE=https://<branch>-hub.inkdos.workers.dev tests a Workers preview instead of the live site)
import { chromium, webkit, devices } from "playwright";
import fs from "node:fs";
const MODE = process.argv[2] || "chromium",
  IP = MODE === "iphone",
  WK = MODE === "webkit" || IP,
  LOCAL = new URL("../../../testes/tudo/", import.meta.url).pathname;
// a profile on disk, like a person's browser (a throwaway profile keeps no files in IndexedDB on WebKit)
const prof = fs.mkdtempSync("/tmp/tudo-prof-");
const opts = IP ? { ...devices["iPhone 15 Pro Max"] } : { viewport: { width: 430, height: 932 } };
delete opts.defaultBrowserType;
const ctx = await (WK ? webkit : chromium).launchPersistentContext(prof, {
  ...opts,
  args: WK ? [] : ["--autoplay-policy=no-user-gesture-required"],
});
// iPhone Safari has the share sheet (Linux WebKit does not), and apps pick their save path from it when they load
if (IP)
  await ctx.addInitScript(() => {
    if (!navigator.share) {
      Object.defineProperty(navigator, "share", { configurable: true, value: async () => {} });
      Object.defineProperty(navigator, "canShare", { configurable: true, value: (d) => !!(d && d.files) });
    }
  });
const b = { close: () => ctx.close() };
const BASE = (process.env.BASE || "https://hub.inkdos.workers.dev").replace(/\/$/, ""),
  HOST = new URL(BASE).host.replace(/\./g, "\\.");
const types = { js: "text/javascript", html: "text/html" };
await ctx.route(new RegExp(HOST + "/testes/tudo/"), (r) => {
  const p = new URL(r.request().url()).pathname.replace("/testes/tudo/", "") || "index.html",
    f = LOCAL + p;
  if (!fs.existsSync(f)) return r.continue();
  r.fulfill({
    body: fs.readFileSync(f),
    contentType: types[p.split(".").pop()] || "application/octet-stream",
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "cross-origin",
    },
  });
});
const p = ctx.pages()[0] || (await ctx.newPage());
p.on("pageerror", (e) => console.log("page error:", e.message));
await p.goto(BASE + "/testes/tudo/?auto" + (process.env.ONLY ? "&only=" + encodeURIComponent(process.env.ONLY) : ""));
let shown = 0;
for (let i = 0; i < 1200; i++) {
  await p.waitForTimeout(2000);
  const rows = await p.$$eval("#passos li", (ls) => ls.map((l) => [l.className, l.innerText.replace(/\s+/g, " ")]));
  while (shown < rows.length && rows[shown][0] !== "run") console.log(rows[shown++][1]);
  if (/^(OK|FAIL) /.test(await p.title())) break;
}
const out = await p.$eval("#saida", (t) => t.value);
fs.writeFileSync("tudo-" + MODE + ".txt", out);
console.log(out.slice(out.indexOf("=== SUMMARY ===")));
await b.close();
process.exit(/=== SUMMARY ===\nOK /.test(out) ? 0 : 1);
