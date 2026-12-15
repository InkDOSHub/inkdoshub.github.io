# Tests on the device

- `testes/check/`: runs the heavy jobs of the Hub apps on this device (photo, sound, video, InkTools, cores) with files made
  on the page; if the tab closes, opening it again shows the step where it stopped. https://hub.inkdos.workers.dev/testes/check/
- `testes/limite/`: how much memory one tab may use on this device (JavaScript and WebAssembly), 64 MB steps saved on the
  device; after the system closes the tab it shows the last number. https://hub.inkdos.workers.dev/testes/limite/
- Memory in CI: `tools/testes/mem-webkit.mjs` (`.github/workflows/mem-webkit.yml`, WebKit and Chromium).
