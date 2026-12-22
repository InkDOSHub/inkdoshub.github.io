// The code rules of CONTRIBUTING.md, checked on the files a branch changes (item HUB-TIDY; the same tool as
// InkShell's, plus the HTML pages).
//
//   node tools/style.mjs setup           install the three tools it uses, in tools/node_modules/ (once)
//   node tools/style.mjs check  [base]   compare with base (default origin/main); old problems may stay, new ones may not
//   node tools/style.mjs format FILE...  format files
//   node tools/style.mjs same   [base]   prove that a formatting change does not change the code
//
// Every rule compares a file with its older version, so there is no list of exceptions to keep: the count of old
// problems can only go down.
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, matchesGlob, resolve } from "node:path";
import { formatPage, pageMeaning, wrongHashes } from "./style-html.mjs";

const MAX_LINE = 160;
const MAX_FUNCTION = 100;
const CONFIG = JSON.parse(readFileSync("biome.json", "utf8"));
// Files of other projects, which are never edited: the "!" lines of biome.json.
const THIRD_PARTY = CONFIG.files.includes.filter((item) => item[0] === "!").map((item) => item.slice(1));
// One text per line, however long it is: a translation is easier to compare whole.
const TRANSLATIONS = /^(idiomas|inkdos\/shared\/localization\/locales)\//;
const BIOME = /schemas\/([\d.]+)\//.exec(CONFIG.$schema)[1];
const BIOME_FILE = resolve("tools/node_modules/.bin/biome");
const TOOLS = [`@biomejs/biome@${BIOME}`, "acorn@8.15.0", "esbuild@0.25.12"];
const BIG_OUTPUT = { encoding: "utf8", maxBuffer: 1 << 28 };

const isScript = (file) => /\.[mc]?js$/.test(file);
const isPage = (file) => file.endsWith(".html");
const isFormatted = (file) => isScript(file) || isPage(file) || file.endsWith(".css");
const isThirdParty = (file) => THIRD_PARTY.some((item) => matchesGlob(file, item) || matchesGlob(file, `${item}/**`));
const isOurs = (file) => (isFormatted(file) || /\.(py|sh)$/.test(file)) && !isThirdParty(file);
const git = (...args) => execFileSync("git", args, BIG_OUTPUT);

// ---- What each rule counts ----

// Some files need two passes before the result stops changing.
function format(file, code) {
  if (isPage(file)) return formatPage(formatPage(code, format), format);
  let before = code;
  for (let pass = 0; pass < 5; pass++) {
    const { status, stdout, stderr } = spawnSync(BIOME_FILE, ["format", `--stdin-file-path=${file}`], {
      ...BIG_OUTPUT,
      input: before,
    });
    if (status !== 0) throw new Error(`${file} cannot be formatted:\n${stderr}`);
    if (stdout === before) return stdout;
    before = stdout;
  }
  throw new Error(`${file}: the formatter gives another result each time`);
}

// Each rule returns a list of { line, text }.
function longLines(file, code) {
  if (TRANSLATIONS.test(file)) return [];
  const all = code.split("\n").map((text, index) => ({ line: index + 1, text }));
  return all.filter(({ text }) => text.length > MAX_LINE);
}

// Lines of a function without the lines of the functions inside it: a function that only holds others is not long.
async function longFunctions(code) {
  const { parse } = await import("acorn");
  const found = [];
  const lines = (node) => node.loc.end.line - node.loc.start.line + 1;

  const visit = (node, parentFunction, name) => {
    if (!node || typeof node.type !== "string") return;
    let owner = parentFunction;
    if (/Function/.test(node.type)) {
      owner = { name: node.id?.name || name || "no name", line: node.loc.start.line, own: lines(node) };
      if (parentFunction) parentFunction.own -= owner.own - 1;
      found.push(owner);
    }
    const childName = node.id?.name || node.key?.name || node.left?.property?.name || node.left?.name || name;
    for (const key in node) {
      if (key === "loc") continue;
      for (const child of [node[key]].flat()) visit(child, owner, /Function/.test(node.type) ? "" : childName);
    }
  };
  const options = { ecmaVersion: "latest", locations: true, allowHashBang: true, allowReturnOutsideFunction: true };
  let tree;
  try {
    tree = parse(code, { ...options, sourceType: "module" });
  } catch {
    tree = parse(code, { ...options, sourceType: "script" });
  }
  visit(tree, null, "");
  return found.filter((f) => f.own > MAX_FUNCTION).map((f) => ({ line: f.line, text: `${f.name}, ${f.own} lines` }));
}

// The linter prints a file it gets on stdin, not its findings, so it gets a copy of the file.
function lintErrors(file, code) {
  const folder = mkdtempSync(join(tmpdir(), "style-"));
  try {
    const copy = join(folder, file);
    mkdirSync(dirname(copy), { recursive: true });
    writeFileSync(copy, code);
    copyFileSync("biome.json", join(folder, "biome.json"));
    const options = ["--reporter=json", "--max-diagnostics=none", "--diagnostic-level=error"];
    const { stdout, stderr, error } = spawnSync(BIOME_FILE, ["lint", ...options, file], { ...BIG_OUTPUT, cwd: folder });
    if (error || !stdout.startsWith("{")) throw error || new Error(`no answer from the linter for ${file}:\n${stderr}`);
    return JSON.parse(stdout).diagnostics.map((d) => ({ line: d.location.start.line, text: d.message }));
  } finally {
    rmSync(folder, { recursive: true });
  }
}

// ---- The commands ----

function changedFiles(base) {
  // A shallow clone may not hold the commit where the branch started; then the base itself is compared.
  const common = spawnSync("git", ["merge-base", base, "HEAD"], BIG_OUTPUT);
  const start = common.status === 0 ? common.stdout.trim() : base;
  const files = [
    ...git("diff", "--name-only", "--diff-filter=d", start).split("\n"),
    ...git("ls-files", "-o", "--exclude-standard").split("\n"),
  ];
  return files
    .filter((file) => file && isOurs(file))
    .map((file) => {
      const old = spawnSync("git", ["show", `${start}:${file}`], BIG_OUTPUT);
      return { file, now: readFileSync(file, "utf8"), before: old.status === 0 ? old.stdout : null };
    });
}

// An older version with a syntax error cannot be formatted; it counts as not formatted.
function formatOld(file, code) {
  try {
    return format(file, code);
  } catch {
    return `${code}\n`;
  }
}

async function check(base) {
  const problems = [];
  const files = changedFiles(base);
  for (const { file, now, before } of files) {
    const compare = (rule, today, earlier) => {
      if (today.length <= earlier.length) return;
      const old = new Set(earlier.map(({ text }) => text));
      const added = today.filter(({ text }) => !old.has(text));
      const list = added.map(({ line, text }) => `\n    line ${line}: ${text.trim().slice(0, 90)}`);
      problems.push(`${file}: ${rule}: ${today.length}, before ${earlier.length}. New or changed:${list.join("")}`);
    };
    compare(`lines over ${MAX_LINE} characters`, longLines(file, now), before === null ? [] : longLines(file, before));
    if (isPage(file))
      compare("script hashes of the security policy", wrongHashes(now), before === null ? [] : wrongHashes(before));
    if (!isFormatted(file)) continue;
    const tidyNow = format(file, now);
    const tidyBefore = before === null ? null : formatOld(file, before);
    if (tidyNow !== now && (before === null || tidyBefore === before)) {
      problems.push(`${file}: not formatted; run: node tools/style.mjs format ${file}`);
    }
    if (!isScript(file)) continue;
    compare(
      `functions over ${MAX_FUNCTION} lines (line numbers after formatting)`,
      await longFunctions(tidyNow),
      before === null ? [] : await longFunctions(tidyBefore),
    );
    compare("linter errors", lintErrors(file, now), before === null ? [] : lintErrors(file, before));
  }
  report(`${files.length} changed files checked`, problems);
}

// The code without what the formatter may change: spaces, comments, quotes, and three details that mean nothing.
// Names are not shortened, so a changed name is found too.
async function smallCode(code, loader) {
  const { transform } = await import("esbuild");
  const options = { loader, minifyWhitespace: true, minifySyntax: true, legalComments: "none", charset: "utf8" };
  const small = (await transform(code, options)).code;
  // /x/ig is /x/gi
  if (loader === "js") return small.replace(/\/([dgimsuvy]{2,})\b/g, (_, flags) => `/${[...flags].sort().join("")}`);
  // --a: #fff is --a:#fff, and var(--a, 1px) is var(--a,1px); quoted text stays as it is
  return small.replace(
    /("(?:[^"\\]|\\.)*")|\s*([,/*}])\s*|(--[\w-]+:)\s+/g,
    (_, quoted, sign, name) => quoted ?? sign ?? name,
  );
}

async function same(base) {
  // A changed file gets a new ?v= number wherever it is loaded: that is not a change of the code.
  const meaning = async (file, code) => {
    const text = code.replace(/\?v=\d+/g, "?v=0");
    return isPage(file) ? pageMeaning(text, smallCode) : smallCode(text, file.endsWith(".css") ? "css" : "js");
  };
  const problems = [];
  const files = changedFiles(base).filter(({ file, before }) => isFormatted(file) && before !== null);
  for (const { file, now, before } of files) {
    if ((await meaning(file, now)) !== (await meaning(file, before)))
      problems.push(`${file}: the code is not the same`);
    if (isPage(file)) for (const { text } of wrongHashes(now)) problems.push(`${file}: security policy: ${text}`);
  }
  report(`${files.length} changed files compared after removing spaces and comments`, problems);
}

function report(what, problems) {
  for (const problem of problems) console.log(`FAIL ${problem}`);
  console.log("=== SUMMARY ===");
  console.log(`TIDY: ${what}`);
  console.log(problems.length ? `RESULT FAIL ${problems.length} problems` : "RESULT OK 0 problems");
  process.exitCode = problems.length ? 1 : 0;
}

const [command, ...rest] = process.argv.slice(2);
if (command === "setup") {
  execFileSync("npm", ["i", "--silent", "--no-save", "--no-package-lock", "--prefix", "tools", ...TOOLS], {
    stdio: "inherit",
  });
} else if (!existsSync(BIOME_FILE)) {
  console.log("The tools are missing. Run: node tools/style.mjs setup");
  process.exitCode = 1;
} else if (command === "check") await check(rest[0] || "origin/main");
else if (command === "same") await same(rest[0] || "origin/main");
else if (command === "format" && rest.length)
  for (const file of rest) writeFileSync(file, format(file, readFileSync(file, "utf8")));
else console.log("Use: node tools/style.mjs setup | check [base] | same [base] | format FILE...");
