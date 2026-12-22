// What apps-same.mjs does in each app: the page to open and the steps to take there.
// run({ tab, step, tour }): tab is the Playwright page, step(name) notes what the page looks like now, and
// tour(skip, most) uses every control of the page once (skip: controls to leave out).
import { infoPlist, plist, png, profile, program, riskyPdf, safePdf, wav, zip } from "./fixtures.mjs";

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

const withoutSeconds = (page) => page.replace(/· [\d.]+ s\b/g, "· s");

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
  { name: "zip archive", page: "apps/zip/index.html", run: archives },
  { name: "zip app package", page: "apps/zip/index.html", run: appPackage },
  // 7-Zip writes the time of day in the archive: only the size is compared
  { name: "zip new", page: "apps/zip/index.html", anyHash: true, run: newArchive },
  { name: "zip tour", page: "apps/zip/index.html", run: ({ tour }) => tour("") },
];
