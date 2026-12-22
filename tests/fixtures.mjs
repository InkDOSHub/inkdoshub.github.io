// Small made-up files the tests open: PDF, PNG, WAV, ZIP, Apple files. Nothing here comes from a real person.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

const text = (value) => Buffer.from(value, "latin1");

export function pdf(objects) {
  const parts = ["%PDF-1.4\n"];
  objects.forEach((object, index) => {
    parts.push(`${index + 1} 0 obj\n${object}\nendobj\n`);
  });
  return text(`${parts.join("")}trailer\n<</Root 1 0 R/Size ${objects.length + 1}>>\nstartxref\n0\n%%EOF\n`);
}

const PAGE = "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>";
export const safePdf = () => pdf(["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", PAGE]);

// Has one of everything the security check looks for.
export function riskyPdf() {
  const hidden = deflateSync(text("9 0 <</S/JavaScript/JS(app.alert(2))>>")).toString("latin1");
  const body = pdf([
    "<</Type/Catalog/Pages 2 0 R/OpenAction 4 0 R/AcroForm<</XFA 5 0 R>>/AA<</O 4 0 R>>>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    PAGE,
    "<</S/JavaScript/JS(app.alert(1))>>",
    "<</S/Launch/F(tool.exe)>>",
    "<</Type/EmbeddedFile/EmbeddedFiles 5 0 R/UF(notes.docx)>>",
    "<</S/URI/URI(https://example.com/a)>> <</S/URI/URI(http://10.0.0.1/b.exe)>>",
    "<</S/SubmitForm>> <</S/GoToR>> <</S/ImportData>> <</Subtype/RichMedia>> /J#61vaScript /JBIG2Decode",
    `<</Type/ObjStm/N 1/First 4/Filter/FlateDecode/Length ${hidden.length}>>\nstream\n${hidden}\nendstream`,
    "<</Producer(Test maker)/Creator(Test)>>",
    "<</Filter/Standard/V 4/R 4/P -44/Encrypt 1>>",
  ]);
  return Buffer.concat([text("junk "), body, text("x".repeat(40))]);
}

export function png(width = 64, height = 48) {
  const chunk = (name, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(name, 4, "latin1");
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) rows.set([x * 4, y * 5, (x * y) & 255], y * (1 + width * 3) + 1 + x * 3);
  }
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", text(""))]);
}

export function wav(seconds = 1, rate = 8000) {
  const samples = seconds * rate;
  const out = Buffer.alloc(44 + samples * 2);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + samples * 2, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) out.writeInt16LE(Math.round(8000 * Math.sin((i / rate) * 440 * 6.283)), 44 + i * 2);
  return out;
}

// files: { "folder/name": Buffer }; stored, not compressed
export function zip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const path = Buffer.from(name);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(0x0800, 2);
    shared.writeUInt32LE(0x5c225200, 6);
    shared.writeUInt32LE(crc32(data), 10);
    shared.writeUInt32LE(data.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(path.length, 22);
    local.push(Buffer.from("PK\x03\x04"), shared, path, data);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    central.push(Buffer.from("PK\x01\x02\x14\x00"), shared, place, path);
    offset += 30 + path.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

// ---- Apple files the archive viewer explains ----

export function plist(body) {
  return Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>${body}</dict></plist>`);
}

export const infoPlist = () =>
  plist(
    "<key>CFBundleName</key><string>Demo</string><key>CFBundleIdentifier</key><string>org.example.demo</string>" +
      "<key>CFBundleExecutable</key><string>Demo</string><key>CFBundleShortVersionString</key><string>1.2</string>" +
      "<key>CFBundleVersion</key><string>7</string><key>MinimumOSVersion</key><string>15.0</string>" +
      "<key>UIDeviceFamily</key><array><integer>1</integer><integer>2</integer></array>" +
      "<key>NSCameraUsageDescription</key><string>To take photos</string>" +
      "<key>CFBundleIconFiles</key><array><string>AppIcon</string></array><key>Flag</key><true/>",
  );

export function profile() {
  const body = plist(
    "<key>Name</key><string>Demo profile</string><key>AppIDName</key><string>Demo</string>" +
      "<key>TeamName</key><string>Example</string><key>TeamIdentifier</key><array><string>ABCDE</string></array>" +
      "<key>ExpirationDate</key><date>2025-01-01T00:00:00Z</date>" +
      "<key>ProvisionedDevices</key><array><string>1</string><string>2</string></array>" +
      "<key>Entitlements</key><dict><key>get-task-allow</key><true/>" +
      "<key>application-identifier</key><string>ABCDE.org.example.demo</string></dict>",
  );
  return Buffer.concat([Buffer.from([0x30, 0x80, 0x06, 0x09]), body, Buffer.from([0, 0, 0])]);
}

// A 64-bit program with one library and a minimum version, no code.
export function program() {
  const name = Buffer.alloc(32);
  name.write("/usr/lib/libdemo.dylib");
  const words = (...values) => {
    const out = Buffer.alloc(values.length * 4);
    values.forEach((value, index) => {
      out.writeUInt32LE(value >>> 0, index * 4);
    });
    return out;
  };
  return Buffer.concat([
    words(0xfeedfacf, 0x0100000c, 0, 2, 2, 80, 0, 0),
    words(0xc, 56, 24, 0, 0x10000, 0x10000),
    name,
    words(0x32, 24, 2, 0xf0000, 0x110000, 0),
    Buffer.alloc(200, 7),
  ]);
}

// A test picture with a tone, made by the ffmpeg of this computer.
export function shortVideo(seconds = 4) {
  const folder = mkdtempSync(join(tmpdir(), "short-video-"));
  const target = join(folder, "clip.mp4");
  const sources = ["testsrc2=size=640x360:rate=30", "sine=f=300"].flatMap((source) => ["-f", "lavfi", "-i", source]);
  const codecs = "-c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac".split(" ");
  const run = spawnSync("ffmpeg", ["-v", "error", ...sources, "-t", String(seconds), ...codecs, target]);
  try {
    if (run.status !== 0) throw new Error("this scenario needs ffmpeg with libx264 on this computer");
    return readFileSync(target);
  } finally {
    rmSync(folder, { recursive: true });
  }
}
