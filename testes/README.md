# Tests on the device

- `testes/check/`: runs the heavy jobs of the Hub apps on this device (photo, sound, video, InkTools, cores) with files made
  on the page; if the tab closes, opening it again shows the step where it stopped. https://hub.inkdos.workers.dev/testes/check/
- `testes/limite/`: how much memory one tab may use on this device (JavaScript and WebAssembly), 64 MB steps saved on the
  device; after the system closes the tab it shows the last number. https://hub.inkdos.workers.dev/testes/limite/
- Memory in CI: `tools/testes/mem-webkit.mjs` (`.github/workflows/mem-webkit.yml`, WebKit and Chromium).
- Sample files to try the apps (simple, medium and complex: PDF, DOCX, XLSX, PPTX, TXT, EPUB, JPG, MP4, MP3, JS, Excalidraw):
  the `arquivos-teste` release, https://github.com/InkDOSHub/inkdoshub.github.io/releases/tag/arquivos-teste. Made by
  `tools/gerar_arquivos_teste.py`; the `arquivos-teste` action rebuilds the release when the generator changes (or by hand).
