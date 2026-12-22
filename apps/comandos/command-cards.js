// Commands page, the cards: title (t), text (d), program (s), its arguments (a) and the fields to fill in (f).
// A list with one name is the title of a group. Used by app.js.
// field: [id, label, type, default, options]
const COMMAND_CARDS = [
  ["Easiest"],
  {
    t: "All tools in one menu",
    d:
      "Recommended. Paste this one command and pick from menus: PDF, Images, Video, Music and audio, Office " +
      "documents, Files and folders. It asks for the folder and every option from a list. Everything runs on this device.",
    s: "inkmenu.py",
    a: [],
  },
  ["Safety"],
  {
    t: "Clean PDFs",
    d: "Neutralises JavaScript, auto actions, launch actions and embedded files in every PDF, in place. Same-size change, undo log included.",
    s: "inkclean.py",
    a: [],
  },
  {
    t: "Clean Office, check ZIPs and risky files",
    d:
      "Removes macros, external links and embedded objects from Word, Excel and PowerPoint (backup of each " +
      "changed file), lists risky items inside ZIPs and loose executables.",
    s: "inksec.py",
    a: ["all", "--here"],
  },
  ["Find"],
  { t: "Folder sizes", d: "Every folder's size, biggest first.", s: "inkfinder.py", a: ["sizes"] },
  {
    t: "Search",
    d: "Files by minimum size, recent changes and type. Use 0 for any.",
    s: "inkfinder.py",
    a: ["search", "{mb}", "{days}", "{ext}"],
    f: [
      ["mb", "Over (MB)", "number", "0"],
      ["days", "Changed in last days", "number", "0"],
      ["ext", "Extension", "text", "0"],
    ],
  },
  {
    t: "Duplicates",
    d: "Files with the same content (same size, then same hash). Nothing is deleted.",
    s: "inkfinder.py",
    a: ["dupes"],
  },
  ["Organise"],
  {
    t: "Merge another folder into this one",
    d: "Asks for this folder, then for the other one, and copies everything from the other folder, choosing what to do when a file already exists.",
    s: "inkfinder.py",
    a: ["merge", "-", "{rule}", "{prev}"],
    f: [
      ["rule", "When it exists", "select", "keep", ["keep", "replace", "skip"]],
      ["prev", "Preview only", "check", true],
    ],
  },
  {
    t: "Batch rename",
    d: "Renames the files in this folder (not subfolders): replace text, add numbers and/or the file date.",
    s: "inkfinder.py",
    a: ["rename", "{find}", "{to}", "{num}", "{date}", "{prev}"],
    f: [
      ["find", "Find", "text", ""],
      ["to", "Replace with / new name", "text", ""],
      ["num", "Add 001, 002…", "check", false],
      ["date", "Add date", "check", false],
      ["prev", "Preview only", "check", true],
    ],
  },
  {
    t: "Sync to another folder",
    d: "Asks for this folder, then for the destination, and copies new and changed files. Nothing is deleted.",
    s: "inkfinder.py",
    a: ["sync", "{prev}"],
    f: [["prev", "Preview only", "check", true]],
  },
  ["Archives"],
  {
    t: "Zip this folder",
    d: "Creates NAME.zip next to the folder, a file at a time.",
    s: "inkfinder.py",
    a: ["zip", "{name}"],
    f: [["name", "Zip name", "text", "archive"]],
  },
  {
    t: "Unzip",
    d: "Asks for the folder, lists its .zip files to pick from and extracts into a folder with the same name.",
    s: "inkfinder.py",
    a: ["unzip"],
  },
  ["Convert"],
  {
    t: "Video or audio",
    d:
      "Asks for the folder, lists its videos and audio files to pick from and converts it. Uses ffmpeg (built " +
      "into a-Shell; on a computer install it first).",
    s: "inkfinder.py",
    a: ["video", "{to}"],
    f: [["to", "Convert to", "select", "mp4", ["mp4", "mov", "mkv", "webm", "gif", "mp3", "m4a", "wav", "flac"]]],
  },
  {
    t: "Images in batch",
    d: "Asks for the folder and converts every image of one type in it. Originals are kept.",
    s: "inkfinder.py",
    a: ["images", "{from}", "{to}"],
    f: [
      ["from", "From", "select", "heic", ["heic", "png", "jpg", "webp", "tiff", "gif", "bmp"]],
      ["to", "To", "select", "jpg", ["jpg", "png", "webp", "tiff", "gif", "bmp", "pdf"]],
    ],
  },
  ["Test"],
  {
    t: "Self-test",
    d: "Creates its own sample files, runs every job above and writes a log with time and memory. Needs about 1.5 GB free for a moment.",
    s: "inkfinder.py",
    a: ["test"],
  },
];
