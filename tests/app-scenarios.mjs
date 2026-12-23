// What apps-same.mjs does in each app: the page to open and the steps to take there.
// run({ tab, step, tour }): tab is the Playwright page, step(name) notes what the page looks like now, and
// tour(skip, most) uses every control of the page once (skip: controls to leave out).
import { infoPlist, plist, png, profile, program, riskyPdf, safePdf, shortVideo, wav, zip } from "./fixtures.mjs";

const file = (name, buffer, mimeType = "application/octet-stream") => ({ name, mimeType, buffer });

const MIXED_NAMES = [
  ...["hello.txt", "folder/list.plist", "folder/words.strings", "folder/deep/demo.mobileprovision"],
  ...["folder/deep/demo", "folder/deep/assets.car", "data.bin", "picture.png", "drawing.svg", "paper.pdf"],
  ...["sound.wav", "broken.plist"],
];

function mixedArchive() {
  const binary = Buffer.alloc(6000);
  for (let index = 0; index < binary.length; index++) binary[index] = (index * 37) & 255;
  return zip({
    "hello.txt": Buffer.from("Hello, archive.\n"),
    "folder/list.plist": infoPlist(),
    "folder/words.strings": plist("<key>a</key><string>b</string>"),
    "folder/deep/demo.mobileprovision": profile(),
    "folder/deep/Demo": program(),
    "folder/deep/Assets.car": Buffer.concat([binary.subarray(0, 100), png(16, 16), binary.subarray(0, 50)]),
    "data.bin": binary,
    "picture.png": png(),
    "drawing.svg": Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'),
    "paper.pdf": safePdf(),
    "sound.wav": wav(),
    "broken.plist": Buffer.from("<plist><dict><key>"),
    "__MACOSX/._hello.txt": Buffer.from("x"),
  });
}

async function openArchive(tab, name, data) {
  await tab.setInputFiles("#arquivos", file(name, data));
  await tab.waitForSelector("#lista .it", { timeout: 60000 });
  await tab.waitForSelector("#trab", { state: "hidden" });
}

async function archives({ tab, step }) {
  await openArchive(tab, "mixed.zip", mixedArchive());
  await step("archive open");
  await tab.fill("#busca", "e");
  await step("search");
  for (const name of MIXED_NAMES) {
    await tab.fill("#busca", name);
    await tab.click("#lista label .ink-btn >> nth=0"); // View
    await tab.waitForSelector("#ver:not([hidden])");
    await tab.waitForFunction(() => document.querySelector("#ver-corpo").childElementCount > 0);
    await tab.waitForTimeout(150);
    await step(`view ${name}`);
    const hash = tab.locator("#ver-acoes button", { hasText: "SHA-256" });
    await hash.click();
    await hash.waitFor({ state: "detached" });
    await step("SHA-256");
    const tree = tab.locator("#ver-acoes button", { hasText: "XML" }).first();
    if (await tree.count()) {
      await tree.click();
      await step("as XML");
    }
    await tab.evaluate(() => document.querySelector("#ver-fechar")?.click());
    await tab.waitForTimeout(100);
    await step("viewer closed");
    if (await tab.locator("#arquivo").isHidden()) break;
  }
  await tab.fill("#busca", "");
  await tab.click("#lista .pasta .abre >> text=folder");
  await step("inside a folder");
  await tab.click("#lista .pasta .abre >> text=deep");
  await step("one more folder");
  await tab.click("#trilha button >> nth=0");
  await tab.click("#lista .pasta input");
  await step("folder ticked");
  await tab.click("#extrair-sel");
  await tab.waitForSelector("#pronto:not([hidden])", { timeout: 60000 });
  await step("ticked files extracted");
}

async function appPackage({ tab, step }) {
  const ipa = zip({
    "Payload/Demo.app/Info.plist": infoPlist(),
    "Payload/Demo.app/Demo": program(),
    "Payload/Demo.app/AppIcon60x60@2x.png": png(60, 60),
    "Payload/Demo.app/embedded.mobileprovision": profile(),
    "Payload/Demo.app/Frameworks/Lib.framework/Lib": program(),
  });
  await openArchive(tab, "demo.ipa", ipa);
  await tab.waitForTimeout(2500);
  await step("app package open");
}

async function newArchive({ tab, step }) {
  const add = [file("one.txt", Buffer.from("one\n".repeat(50))), file("two.png", png())];
  await tab.setInputFiles("#mais", add);
  await tab.waitForSelector("#criar:not([hidden])");
  await step("files added");
  for (const format of ["zip", "7z", "tar", "tar.xz"]) {
    await tab.setInputFiles("#mais", add);
    await tab.selectOption("#c-formato", format);
    await step(`format ${format}`);
    await tab.click("#c-ir");
    await tab.waitForSelector("#pronto:not([hidden])", { timeout: 60000 });
    await step(`${format} made`);
  }
}

const TOOL_FILES = {
  pdf: () => [file("three.pdf", safePdf(), "application/pdf"), file("two.pdf", safePdf(), "application/pdf")],
  img: () => [file("a.png", png(), "image/png"), file("b.png", png(80, 80), "image/png")],
};

async function pdfAndImageTools({ tab, step }) {
  const tools = "merge split pages reverse rotate smaller repair webview info nometa perms lock unlock unrestrict cmd";
  const plan = [
    ...tools.split(" ").map((id) => [id, "pdf"]),
    ["img2pdf", "img"],
    ["convert", "img"],
    ["resize", "img"],
  ];
  for (const [id, kind] of plan) {
    await tab.evaluate((route) => {
      location.hash = `#${route}`;
    }, id);
    await tab.waitForTimeout(100);
    await step(`tool ${id}`);
    if (await tab.locator("#clear").isVisible()) await tab.click("#clear");
    await tab.setInputFiles("#fi", TOOL_FILES[kind]());
    if (await tab.locator("#o-pass").isVisible()) await tab.fill("#o-pass", "secret");
    if (id === "cmd") await tab.fill("#o-cmd", "qpdf --check three.pdf").catch(() => {});
    await step(`${id}: files chosen`);
    await tab.click("#go");
    await tab.waitForSelector("#st.ok, #st.bad", { timeout: 60000 });
    await tab.waitForTimeout(700); // the bar goes away
    await step(`${id}: done`);
  }
}

async function toolSearch({ tab, step, tour }) {
  for (const words of ["pdf join", "zzz", "Página", ""]) {
    await tab.fill("#q", words);
    await step(`search "${words}"`);
  }
  await tour("frame", 45);
}

async function pdfCheck({ tab, step }) {
  await tab.setInputFiles("#arq", file("risky.pdf", riskyPdf(), "application/pdf"));
  await tab.waitForSelector("#res:not([hidden])");
  await step("risky PDF checked");
  await tab.click("#limpar");
  await tab.click("#log-sal");
  await tab.waitForTimeout(200);
  await step("report saved");
  await tab.click("#rem-ok");
  await tab.waitForSelector("#limpo:not([hidden])");
  await tab.waitForTimeout(400);
  await step("dangerous parts removed");
  const open = tab.locator("#rem-aviso button");
  if (await open.isVisible()) {
    await open.click();
    await tab.waitForSelector("#rem-aviso", { state: "hidden", timeout: 30000 }).catch(() => {});
    await tab.waitForTimeout(500);
    await step("compressed parts open");
  }
  await tab.setInputFiles("#arq", file("safe.pdf", safePdf(), "application/pdf"));
  await tab.waitForTimeout(400);
  await step("safe PDF checked");
  await tab.setInputFiles("#arq", file("fake.pdf", Buffer.from("not a PDF"), "application/pdf"));
  await tab.waitForTimeout(400);
  await step("not a PDF");
}

const cleanBatch = (files) =>
  async function clean({ tab, step }) {
    await tab.setInputFiles("#lote-in", files());
    await step("files chosen");
    await tab.click("button.parte");
    await tab.waitForSelector("#lote-log:not([hidden])", { timeout: 60000 });
    await step("cleaned");
    await tab.click("#alterados summary");
    await tab.click("#alterados > button >> nth=0");
    await tab.waitForTimeout(400);
    await tab.click("#alterados li button >> nth=0");
    await tab.waitForTimeout(400);
    await tab.dispatchEvent("#copia-zip summary", "click"); // a message of the Hub may cover it
    await tab.dispatchEvent("button.parte", "click");
    await tab.waitForTimeout(400);
    await tab.dispatchEvent("#lote-log", "click");
    await tab.waitForTimeout(500);
    await step("all saved");
  };
const looseFiles = () => [
  file("risky.pdf", riskyPdf()),
  file("safe.pdf", safePdf()),
  file("notes.txt", Buffer.from("n")),
];
const zippedFiles = () => [
  file(
    "papers.zip",
    zip({ "top/a/risky.pdf": riskyPdf(), "top/b/safe.pdf": safePdf(), "top/readme.txt": Buffer.from("x") }),
  ),
];

async function cutVideo({ tab, step }) {
  const choosing = tab.waitForEvent("filechooser");
  await tab.locator("#p-botoes button", { hasText: "Choose video" }).click();
  await (await choosing).setFiles(file("clip.mp4", shortVideo(), "video/mp4"));
  await tab.waitForSelector("#exportar:not([disabled])");
  await tab.waitForTimeout(2500); // the small pictures
  await step("video open");
  const track = await tab.locator("#faixa").boundingBox();
  const drag = async (from, to) => {
    const y = track.y + track.height / 2;
    await tab.mouse.move(track.x + track.width * from, y);
    await tab.mouse.down();
    await tab.mouse.move(track.x + track.width * to, y, { steps: 4 });
    await tab.waitForTimeout(400);
    await step("dragging");
    await tab.mouse.up();
    await tab.waitForTimeout(300);
    await tab.evaluate(() => document.querySelector("#video").pause());
    await step(`handle moved from ${from} to ${to}`);
  };
  await drag(0.002, 0.25);
  await drag(0.998, 0.75);
  await tab.click("#tocar");
  await tab.waitForTimeout(300);
  await tab.click("#tocar");
  await step("played");
  const exportNow = async (sound, height) => {
    // dispatched: a message of the Hub may cover the page
    await tab.dispatchEvent(`#som [data-som=${sound}]`, "click");
    if (height !== null) await tab.dispatchEvent(`#qualidade [data-h="${height}"]`, "click");
    await step(`choice ${sound} ${height}`);
    await tab.dispatchEvent("#exportar", "click");
    await tab.waitForFunction(
      () => /^(Done|Could|Pronto)/.test(document.querySelector("#p-titulo").textContent),
      null,
      { timeout: 60000 },
    );
    await step(`exported ${sound} ${height}`);
    await tab.locator("#p-botoes button").first().click(); // Save to device
    await tab.waitForTimeout(300);
    await step("saved");
    await tab.evaluate(() => window.inkFecharPainel());
  };
  await exportNow("com", 0);
  await exportNow("sem", 480);
  await exportNow("so", null);
}

// An export stopped in the middle: kept, continued after the page opens again, and thrown away.
async function stopExport({ tab, step }) {
  const choose = async () => {
    const choosing = tab.waitForEvent("filechooser");
    await tab.locator("#p-botoes button", { hasText: "Choose video" }).click();
    await (await choosing).setFiles(file("clip.mp4", shortVideo(20), "video/mp4"));
    await tab.waitForSelector("#exportar:not([disabled])");
  };
  const start = async () => {
    await tab.click("#exportar");
    await tab.waitForFunction(() => /· [3-9]\d% ·/.test(document.querySelector("#p-texto").textContent), null, {
      polling: 20,
      timeout: 60000,
    });
  };
  const button = (words) => tab.locator("#p-botoes button", { hasText: words }).click();
  await choose();
  await tab.click('#qualidade [data-h="480"]');
  await start();
  await button("Cancel");
  await tab.waitForSelector("#p-botoes button >> nth=2");
  await step("export cancelled");
  await button("Keep for later");
  await tab.reload();
  await tab.waitForSelector("#p-botoes button >> nth=1");
  await step("offered again");
  await button("Continue");
  await tab.waitForFunction(() => /^Done/.test(document.querySelector("#p-titulo").textContent), null, {
    timeout: 60000,
  });
  await step("continued and done");
  await tab.reload();
  await tab.waitForTimeout(500);
  await step("nothing left");
  await choose();
  await tab.click('#qualidade [data-h="480"]');
  await start();
  await button("Cancel");
  await tab.waitForSelector("#p-botoes button >> nth=2");
  await button("Discard");
  await tab.waitForTimeout(500);
  await tab.reload();
  await tab.waitForTimeout(500);
  await step("thrown away");
}

const withoutSeconds = (page) => page.replace(/· [\d.]+ s\b/g, "· s");
async function editPhoto({ tab, step }) {
  const press = (button) => tab.dispatchEvent(button, "click"); // some of them are in the menu of the bar
  await tab.setInputFiles("#arquivos", file("photo.png", png(300, 200), "image/png"));
  await tab.waitForTimeout(500);
  await step("photo added");
  await tab.waitForTimeout(300);
  await press("#editar");
  await tab.waitForTimeout(500);
  const drawn = async (name) => {
    await tab.waitForTimeout(150);
    const pixels = await tab.evaluate(() => {
      const canvas = document.querySelector("#fe-tela");
      const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let sum = 7;
      for (const value of data) sum = (sum * 31 + value) % 4294967291;
      return `${canvas.width}x${canvas.height} ${sum}`;
    });
    await step(`${name}: ${pixels}`); // the pixels are part of the name of the step, so they are compared too
  };
  const slide = (id, value) =>
    tab.evaluate(
      ([field, now]) => {
        const input = document.getElementById(`fe-${field}`);
        input.value = now;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      },
      [id, value],
    );
  await drawn("editor open");
  for (const id of ["exposicao", "brilho", "contraste", "saturacao", "calor", "tom"]) {
    await slide(id, 40);
    await drawn(id);
  }
  await tab.dblclick("#fe-ajustar label >> nth=0");
  await drawn("exposure back to 0");
  await press("#fe-aba-recortar");
  await drawn("crop");
  for (const button of await tab.locator("#fe-props button").all()) {
    await button.click();
    await drawn(`ratio ${await button.textContent()}`);
  }
  for (const [corner, x, y] of [
    ["nw", 40, 30],
    ["se", -50, -20],
    ["ne", -15, 25],
    ["sw", 20, -10],
  ]) {
    const box = await tab.locator(`#fe-recorte [data-c=${corner}]`).boundingBox();
    await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await tab.mouse.down();
    await tab.mouse.move(box.x + box.width / 2 + x, box.y + box.height / 2 + y, { steps: 3 });
    await tab.mouse.up();
    await drawn(`corner ${corner}`);
  }
  await press("#fe-girar");
  await drawn("turned");
  await press("#fe-espelhar");
  await drawn("mirrored");
  await slide("endireitar", 12);
  await drawn("straightened");
  await press("#fe-aba-ajustar");
  await drawn("result");
  await press("#fe-salvar");
  await tab.waitForSelector("#edicao", { state: "hidden" });
  await tab.waitForTimeout(600);
  await step("copy saved");
  await press("#editar");
  await tab.waitForTimeout(400);
  await slide("brilho", 10);
  await press("#fe-desfazer");
  await drawn("reset");
  await press("#fe-cancelar");
  await step("cancelled");
}

// What the home screen kept for the app that opens the file, as text.
async function readKeptFiles() {
  const lines = [];
  for (const { name } of await indexedDB.databases()) {
    const base = await new Promise((done, failed) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => done(request.result);
      request.onerror = () => failed(request.error);
    });
    for (const store of base.objectStoreNames) {
      const read = (method) =>
        new Promise((done) => {
          const request = base.transaction(store).objectStore(store)[method]();
          request.onsuccess = () => done(request.result);
        });
      const plain = (key, value) =>
        value instanceof ArrayBuffer || ArrayBuffer.isView(value) ? `${value.byteLength} bytes` : value;
      const values = await read("getAll");
      lines.push(`${name}/${store} ${JSON.stringify(await read("getAllKeys"))} ${JSON.stringify(values, plain)}`);
    }
    base.close();
  }
  return lines.join("; ").replace(/"(lastModified|at|ctime|mtime)":\d+/g, '"$1":0');
}

async function openFromHome({ tab, step }) {
  const home = tab.url();
  // the app itself does not open: only its address and the file kept for it matter here
  await tab.route(
    (url) => /^\/(apps|inkdos)\//.test(url.pathname),
    (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({ contentType: "text/html", body: "<body>the app" })
        : route.continue(),
  );
  const open = async (...names) => {
    const files = names.map((name) => file(name, Buffer.from(`content of ${name}`)));
    await tab.setInputFiles("#abrir-arquivo", files);
    await tab.waitForTimeout(600);
  };
  const alone = "a.docx b.csv c.key d.pdf e.epub f.md g.png h.mov i.flac j.7z k.py Makefile l.unknown".split(" ");
  for (const name of alone) {
    await open(name);
    await step(`${name}: ${await tab.evaluate(readKeptFiles)}`);
    if (!/^\/(index\.html)?$/.test(new URL(tab.url()).pathname)) await tab.goto(home);
    await tab.waitForTimeout(400);
  }
  await open("k.py", "m.swift");
  await tab.click(".bloqueado button"); // Code is hidden at first: show it again
  await tab.waitForTimeout(600);
  await step(`code shown: ${await tab.evaluate(readKeptFiles)}`);
  await tab.goto(home);
  await tab.waitForTimeout(400);
  const mixed = ["a.png", "b.jpg", "c.docx", "d.docx", "e.swift", "f.unknown", "g.wav"];
  await open(...mixed);
  await step("several files");
  await tab.dispatchEvent("#btn-editar", "click"); // in the menu
  await step("customize");
  await tab.click(".workspace-grid [data-app=foto]");
  await step("photos hidden");
  const [from, to] = await Promise.all(
    ["musica", "video"].map((app) => tab.locator(`.workspace-grid [data-app=${app}]`).boundingBox()),
  );
  await tab.mouse.move(from.x + 20, from.y + 20);
  await tab.mouse.down();
  await tab.mouse.move(to.x + 10, to.y + 20, { steps: 6 });
  await tab.mouse.up();
  await tab.waitForTimeout(200);
  await step("an app dragged to another place");
  await tab.dispatchEvent("#btn-editar", "click"); // in the menu
  await tab.reload();
  await tab.waitForTimeout(500);
  await step("opened again");
  await open(...mixed);
  await step("several files, photos hidden");
  await tab.click(".bloqueado button");
  await tab.waitForTimeout(600);
  await step(`photos shown again: ${await tab.evaluate(readKeptFiles)}`);
}

// Percent and speed change from run to run.
const withoutSpeed = (page) =>
  withoutSeconds(page)
    .replace(/[\d.,]+ (?:s|fps)\b/g, "N")
    .replace(/\d+(?:\.\d+)?%/g, "N%")
    .replace(/, \d+ pieces[^<·]*/g, "")
    .replace(/\([\d.,]+ [KM]B\)/g, "(size)")
    .replace(/^(video\/\S+ .*) \d+ $/gm, "$1");

export const SCENARIOS = [
  { name: "inktools search and tour", page: "apps/inktools/index.html", run: toolSearch },
  // the PDF programs write a random mark: only the size of what they made is compared
  {
    name: "inktools run",
    page: "apps/inktools/index.html",
    anyHash: true,
    clean: withoutSeconds,
    run: pdfAndImageTools,
  },
  { name: "security pdf", page: "apps/seguranca/pdf.html", anyHash: true, run: pdfCheck },
  {
    name: "security pdf in Portuguese",
    page: "apps/seguranca/pdf.html",
    locale: "pt-BR",
    anyHash: true,
    run: pdfCheck,
  },
  { name: "security batch of files", page: "apps/seguranca/pdf.html", anyHash: true, run: cleanBatch(looseFiles) },
  { name: "security batch from a zip", page: "apps/seguranca/pdf.html", anyHash: true, run: cleanBatch(zippedFiles) },
  { name: "security tour", page: "apps/seguranca/index.html", run: ({ tour }) => tour("") },
  {
    name: "video cutter",
    page: "apps/video/cortar/index.html?escolher=1",
    anyHash: true,
    clean: withoutSpeed,
    run: cutVideo,
  },
  {
    name: "video cutter stopped",
    page: "apps/video/cortar/index.html?escolher=novo",
    anyHash: true,
    clean: withoutSpeed,
    run: stopExport,
  },
  { name: "photo editor", page: "apps/foto/index.html", run: editPhoto },
  { name: "photo editor without the graphics chip", page: "apps/foto/index.html?gpu=0", run: editPhoto },
  { name: "photo tour", page: "apps/foto/index.html", run: ({ tour }) => tour("") },
  { name: "commands tour", page: "apps/comandos/index.html", run: ({ tour }) => tour("", 200) },
  { name: "home opens files", page: "index.html", run: openFromHome },
  // without the button that downloads a language and opens the page again
  { name: "home tour", page: "index.html", run: ({ tour }) => tour("principal") },
  { name: "zip archive", page: "apps/zip/index.html", run: archives },
  { name: "zip app package", page: "apps/zip/index.html", run: appPackage },
  // 7-Zip writes the time of day in the archive: only the size is compared
  { name: "zip new", page: "apps/zip/index.html", anyHash: true, run: newArchive },
  { name: "zip tour", page: "apps/zip/index.html", run: ({ tour }) => tour("") },
];
