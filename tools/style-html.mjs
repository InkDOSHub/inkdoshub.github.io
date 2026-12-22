// The part of tools/style.mjs that knows HTML: the scripts and styles inside a page, and its markup.
import { createHash } from "node:crypto";

const WRAP = 120; // a long tag is broken here, between two attributes
const ATTRIBUTE = String.raw`\s+[^\s=>"'\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?`;
const TOKEN = new RegExp(
  String.raw`(?<comment><!--[\s\S]*?-->)` +
    String.raw`|(?<open><(?<raw>script|style|textarea)\b(?:${ATTRIBUTE})*\s*>)(?<inside>[\s\S]*?)(?<close><\/\k<raw>\s*>)` +
    String.raw`|(?<tag><[a-zA-Z][^\s>\/]*(?:${ATTRIBUTE})*\s*\/?>)|(?<end><\/[a-zA-Z][^>]*>)` +
    String.raw`|(?<text>[^<]+|<)`,
  "g",
);

export const tokens = (page) => [...page.matchAll(TOKEN)].map((match) => ({ ...match.groups, all: match[0] }));

// "js", "css" or "" (JSON, a textarea, a script from a file: nothing to format)
export function language({ raw, open }) {
  if (raw === "style") return "css";
  if (raw !== "script" || /\ssrc\s*=/.test(open)) return "";
  const type = /\stype\s*=\s*["']?([^"'\s>]*)/.exec(open)?.[1] ?? "";
  return /^$|^module$|javascript/.test(type) ? "js" : "";
}

const hash = (script) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`;
const inlineScripts = (page) =>
  tokens(page)
    .filter((token) => language(token) === "js")
    .map((token) => token.inside);

// The security policy of a page lists the hash of each inline script; a missing one means the browser refuses it.
export function wrongHashes(page) {
  const listed = page.match(/'sha256-[^']+'/g) ?? [];
  if (!listed.length) return [];
  const wanted = inlineScripts(page).map(hash);
  const missing = wanted.filter((item) => !listed.includes(item)).map((item) => `missing ${item}`);
  const left = listed.filter((item) => !wanted.includes(item)).map((item) => `not used ${item}`);
  return [...missing, ...left].map((text) => ({ line: 1, text }));
}

// Formats the scripts and styles inside a page, then breaks its long tags. No text of the page is touched.
export function formatPage(page, formatCode) {
  const pieces = tokens(page).map((token) => {
    const kind = language(token);
    if (!kind || !token.inside.trim()) return token.all;
    const code = formatCode(`inline.${kind}`, token.inside);
    const oneLine = !token.inside.trim().includes("\n") && code.trim().split("\n").length === 1;
    return token.open + (oneLine ? code.trim() : `\n${code}`) + token.close;
  });
  let result = breakTags(pieces.join(""));
  const [before, after] = [inlineScripts(page), inlineScripts(result)];
  before.forEach((script, index) => {
    result = result.replaceAll(hash(script), hash(after[index]));
  });
  return result;
}

// Where a line break between two tags changes nothing: in <head>, and between the shapes of an <svg>.
function spaceTracker() {
  let place = "";
  let inText = false;
  return (token) => {
    const tag = token.tag ?? token.end ?? "";
    if (/^<head\b/i.test(tag)) place = "head";
    if (/^<svg\b/i.test(tag)) place = "svg";
    if (/^<\/(head|svg)\b|^<body\b/i.test(tag)) place = "";
    if (/^<text\b/i.test(tag)) inText = true;
    const free = Boolean(place) && !inText;
    if (/^<\/text\b/i.test(tag)) inText = false;
    return free;
  };
}

// Only lines over 160 characters change. The other place for a line break is between two attributes of a tag.
function breakTags(page) {
  const isLong = (start, end) => {
    const from = page.lastIndexOf("\n", start - 1) + 1;
    const to = page.indexOf("\n", end);
    const lines = page.slice(from, to < 0 ? undefined : to).split("\n");
    return lines.some((line) => line.length > 160);
  };
  const isFree = spaceTracker();
  let result = "";
  let position = 0;
  let wasFree = false;
  for (const token of tokens(page)) {
    const start = position;
    position += token.all.length;
    const long = !token.text && isLong(start, start + (token.open ?? token.all).length);
    const lineStart = result.slice(result.lastIndexOf("\n") + 1);
    const indent = /^[ \t]*/.exec(page.slice(page.lastIndexOf("\n", start - 1) + 1))[0];
    const free = isFree(token);
    if (long && wasFree && lineStart.trim() && result.endsWith(">")) result += `\n${indent}`;
    wasFree = free;
    if (long && (token.tag || token.open)) {
      result = fillTag(result, token.tag ?? token.open, indent) + (token.open ? token.inside + token.close : "");
    } else result += token.all;
  }
  return result;
}

function fillTag(before, tag, indent) {
  let result = before;
  const parts = tag.match(new RegExp(`^<[^\\s>/]+|${ATTRIBUTE}|\\s*/?>$`, "g"));
  for (const part of parts) {
    const column = result.length - result.lastIndexOf("\n") - 1;
    const isAttribute = /^\s+[^\s/>]/.test(part);
    result += isAttribute && column + part.trim().length + 1 > WRAP ? `\n${indent}  ${part.trim()}` : part;
  }
  return result;
}

// What a page is, without what a formatter may change: two pages with the same list are the same page.
export async function pageMeaning(page, small) {
  const result = [];
  const isFree = spaceTracker();
  let free = false;
  for (const token of tokens(page)) {
    const kind = language(token);
    if (token.text || token.end) {
      if (!free || token.all.trim()) result.push(token.all);
      if (token.end) free = isFree(token);
      continue;
    }
    free = isFree(token);
    const tag = token.tag ?? token.open ?? token.comment;
    const attributes = token.comment ? [tag] : tag.match(new RegExp(ATTRIBUTE, "g")) || [];
    result.push(/^<[^\s>]*/.exec(tag)[0], ...attributes.map((part) => part.trim().replace(/'sha256-[^']+'/g, "hash")));
    if (kind) result.push(await small(token.inside, kind));
    else if (token.raw) result.push(token.inside);
  }
  return result.join("\n");
}
