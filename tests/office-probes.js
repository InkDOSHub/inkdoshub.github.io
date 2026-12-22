// Runs inside the pages of the office apps, for tests/office-same.mjs. Gives `probes`: functions that hand a sample to
// a reader or a writer and turn the complete result into one text, so that two versions of the code can be compared.
globalThis.officeProbes = (() => {
  let seed = 1;
  const random = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) / 0x1000000;
  };
  const upTo = (count) => Math.floor(random() * count);
  const oneOf = (list) => list[upTo(list.length)];
  const restart = (value) => {
    seed = value;
    Math.random = random;
    crypto.randomUUID = () => `id-${upTo(1e9)}`;
    crypto.getRandomValues = (array) => array.map(() => upTo(256));
  };

  function hash(text) {
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      a = Math.imul(a ^ code, 2654435761);
      b = Math.imul(b ^ code, 1597334677);
    }
    return `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}/${text.length}`;
  }

  // ---- Any value as text ----

  const latin = new TextDecoder("latin1");
  async function bytesText(bytes, seen) {
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || !globalThis.JSZip) return `bytes ${hash(latin.decode(bytes))}`;
    let zip;
    try {
      zip = await JSZip.loadAsync(bytes);
    } catch {
      return `damaged zip ${hash(latin.decode(bytes))}`;
    }
    const parts = {};
    for (const name of Object.keys(zip.files)) {
      const isText = /\.(xml|rels|vml|xhtml|html|css|txt)$|mimetype/.test(name);
      parts[name] = await zip.files[name].async(isText ? "string" : "uint8array");
    }
    return valueText(parts, seen);
  }
  async function valueText(value, seen = new Set()) {
    if (typeof value === "function") return "function";
    if (value === null || typeof value !== "object") {
      return typeof value === "string" ? JSON.stringify(value) : `${Object.is(value, -0) ? "-0" : value}`;
    }
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (value instanceof Blob) return `blob ${value.type} ${await valueText(await value.arrayBuffer(), seen)}`;
    if (value instanceof ArrayBuffer) return bytesText(new Uint8Array(value), seen);
    if (value instanceof Uint8Array) return bytesText(value, seen);
    if (value instanceof Node) return new XMLSerializer().serializeToString(value);
    if (seen.has(value)) return "seen before";
    seen.add(value);
    if (ArrayBuffer.isView(value)) return `[${Array.from(value)}]`;
    if (value instanceof Date) return `date ${+value}`;
    const isMap = value instanceof Map;
    if (Array.isArray(value) || value instanceof Set) {
      const items = [];
      for (const item of value) items.push(await valueText(item, seen));
      return `[${items.join(",\n")}]`;
    }
    const items = [];
    for (const [key, item] of isMap ? value : Object.entries(value))
      items.push(`${key}: ${await valueText(item, seen)}`);
    return `${isMap ? "Map" : ""}{${items.join(",\n")}}`;
  }
  // blob: addresses are made up by the browser; number them by the order in which they appear
  const plainBlobs = (text) => {
    const known = new Map();
    return text.replace(/blob:http[\w:/.-]+/g, (address) => {
      if (!known.has(address)) known.set(address, `blob-${known.size}`);
      return known.get(address);
    });
  };

  // The names of the cases whose full text is kept, for SHOW=.
  let show = "";
  const results = [];
  async function record(name, run, startSeed = 7) {
    restart(startSeed);
    let text;
    try {
      text = plainBlobs(await valueText(await run()));
    } catch (error) {
      text = `threw ${error?.name}: ${error?.message}`;
    }
    results.push([name, hash(text), show && name.includes(show) ? text : text.slice(0, 60)]);
  }

  // ---- Damaged samples ----

  function damageBytes(bytes) {
    const copy = bytes.slice();
    // most of the time one field, sometimes several
    for (let i = upTo(6); i >= 0; i--) {
      const at = upTo(copy.length);
      if (upTo(2)) copy[at] = oneOf([0, 1, 2, 255, 128, copy[at] ^ (1 << upTo(8)), upTo(256)]);
      else copy.copyWithin(at, upTo(copy.length), upTo(copy.length));
    }
    return copy;
  }
  function damageXml(text) {
    const page = new DOMParser().parseFromString(text, "application/xml");
    const all = [...page.getElementsByTagName("*")];
    const values = all.flatMap((node) => [...node.attributes].map((attribute) => attribute.value));
    for (let i = upTo(5) + 1; i > 0; i--) {
      const node = oneOf(all);
      const attribute = node.attributes.length ? oneOf([...node.attributes]) : null;
      const action = upTo(6);
      if (action === 0 && node.parentNode !== page) node.remove();
      else if (action === 1 && node.parentNode && node.parentNode !== page) node.after(node.cloneNode(true));
      else if (action === 2 && attribute) node.removeAttribute(attribute.name);
      else if (action === 3 && attribute) attribute.value = oneOf(["0", "1", "-5", "99999", "", "none", "100000"]);
      else if (action === 4 && attribute) attribute.value = oneOf(values);
      else if (node !== page.documentElement) oneOf(all.filter((other) => !node.contains(other)))?.append(node);
    }
    return new XMLSerializer().serializeToString(page);
  }
  async function damageZip(bytes) {
    const zip = await JSZip.loadAsync(bytes);
    const parts = Object.keys(zip.files).filter((name) => /\.(xml|rels|opf|ncx|xhtml)$/.test(name));
    for (let i = upTo(3); i >= 0; i--) {
      const name = oneOf(parts);
      if (upTo(12) === 0) zip.remove(name);
      else if (zip.files[name]) zip.file(name, damageXml(await zip.files[name].async("string")));
    }
    return zip.generateAsync({ type: "uint8array" });
  }
  const isZip = (bytes) => bytes[0] === 0x50 && bytes[1] === 0x4b;
  async function readerProbe(label, bytes, count, read) {
    await record(label, () => read(bytes.slice()));
    for (let i = 1; i <= count; i++) {
      restart(i * 7919);
      const damaged = isZip(bytes) && i % 4 ? await damageZip(bytes) : damageBytes(bytes);
      await record(`${label} damaged ${i}`, () => read(damaged), i);
    }
  }

  // ---- Made-up input ----

  const bytesOf = (...numbers) => new Uint8Array(numbers.flat());
  const word = (value) => [value & 255, (value >> 8) & 255];
  const long = (value) => [...word(value), ...word(value >> 16)];
  function randomFormula() {
    const parts = [];
    for (let i = upTo(9) + 1; i > 0; i--) {
      const kind = upTo(10);
      if (kind < 3) parts.push(0x1e, ...word(upTo(300)));
      else if (kind < 5) parts.push(0x44, ...word(upTo(50)), ...word(upTo(20) | (upTo(4) << 14)));
      else if (kind === 5) parts.push(0x17, 3, upTo(2), 65, 34, 66, 0, 0, 0);
      else if (kind === 6) parts.push(0x19, oneOf([1, 2, 4, 8, 16, 64]), ...word(upTo(4)));
      else if (kind === 7) parts.push(oneOf([0x41, 0x42, 0x22, 0x21]), upTo(4), ...word(upTo(380)));
      else parts.push(upTo(0x80), ...Array.from({ length: upTo(10) }, () => (upTo(2) ? upTo(6) : upTo(256))));
    }
    return bytesOf(parts);
  }
  function randomWmf(codes) {
    const records = [];
    for (let i = upTo(25) + 1; i > 0; i--) {
      const values = Array.from({ length: upTo(14) }, () => (upTo(3) ? upTo(200) : upTo(6)));
      records.push(...long(3 + values.length), ...word(oneOf(codes)), ...values.flatMap(word));
    }
    records.push(...long(3), 0, 0);
    const placeable = [...long(0x9ac6cdd7), 0, 0, ...[0, 0, 200, 100, 96].flatMap(word), 0, 0, 0, 0, 0, 0];
    const header = [1, 9, 0x300].flatMap(word).concat(long(9 + records.length / 2), word(9), long(20), word(0));
    return bytesOf(upTo(2) ? placeable : [], header, records);
  }
  function randomEmf(codes) {
    const records = [];
    const add = (code, values) => records.push(...long(code), ...long(8 + values.length * 4), ...values.flatMap(long));
    const box = [0, 0, 400, 300, 0, 0, 10000, 8000];
    add(1, [...box, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 1024, 768, 320, 240, 0, 0, 0, 0, 0, 0, 0]);
    for (let i = upTo(30) + 1; i > 0; i--) {
      const points = Array.from({ length: upTo(24) }, () => (upTo(3) ? upTo(300) : upTo(8)));
      add(oneOf(codes), points);
    }
    add(14, [0, 16, 20]);
    return bytesOf(records);
  }
  function randomRtf(sample, controls) {
    const pieces = sample.split(/(?=[\\{}])/);
    for (let i = upTo(12) + 1; i > 0; i--) {
      const at = upTo(pieces.length);
      const action = upTo(5);
      if (action === 0) pieces.splice(at, 1);
      else if (action === 1) pieces.splice(at, 0, oneOf(pieces));
      else pieces.splice(at, 0, `\\${oneOf(controls)}${oneOf(["", "0", "1", "2", "24", "-360", "1440"])} `);
    }
    return pieces.join("");
  }
  async function madeUp(label, count, make, read) {
    for (let i = 1; i <= count; i++) {
      restart(i * 104729);
      const input = make();
      await record(`${label} ${i}`, () => read(input), i);
    }
  }

  return {
    record,
    readerProbe,
    madeUp,
    restart,
    upTo,
    oneOf,
    hash,
    valueText,
    plainBlobs,
    randomFormula,
    randomWmf,
    randomEmf,
    randomRtf,
    results,
    showOnly: (text) => {
      show = text;
    },
  };
})();
