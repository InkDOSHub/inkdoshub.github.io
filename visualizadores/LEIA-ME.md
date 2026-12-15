# Visualizadores (somente leitura)

Copiados do site publicado do InkDOS-tools (branch gh-pages, 2026-10-29; repositório apagado depois, receita em `tools/inkdos-tools/`) para o Hub não depender de outro repositório. O caminho /InkDOS-tools/ foi trocado por /visualizadores/.
- `odf/`: arquivos OpenDocument (.odt, .ods, .odp) via WebODF.
- `pnk/`: arquivos Apple (.pages, .numbers, .key) via pnk.
- (removido) `bentopdf/`: só a página de OCR (`ocr-pdf.html`), aberta pelo InkTools (~69 MB, quase tudo motor e idiomas do OCR). As outras 131 páginas e motores (LibreOffice, PyMuPDF, Ghostscript, cpdf) foram apagados em 15/12/2026: as ferramentas de PDF agora usam o qpdf do InkShell.
- `skins/`: temas usados pelo BentoPDF.
- `viewers/`: ponte entre o app e o visualizador (postMessage).

Licenças de cada um nos arquivos UPSTREAM-* da pasta.
Os apps em `inkdos/apps/*/io/external-viewer.js` abrem `/visualizadores/`.
