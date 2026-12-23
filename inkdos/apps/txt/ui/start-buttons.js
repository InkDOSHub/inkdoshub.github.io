// The two buttons of the start page.
(function (g) {
  const commands = () => g.InkDOS2?.TxtAppDebug?.commands;
  document.getElementById("startNew")?.addEventListener("click", () => commands()?.execute("file.new"));
  document.getElementById("startOpen")?.addEventListener("click", () => commands()?.execute("file.open.request"));
})(globalThis);
