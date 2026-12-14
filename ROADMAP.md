# inkdoshub.github.io roadmap

The InkDOS Hub: home screen of browser apps for iPad, iPhone and PC, served by a Cloudflare Worker.
Rewritten on 2026-12-14 (the InkOS protocol items ended with InkOS and InkSoC, closed that day).

## Rule for every app (owner 2026-12-14)

- **One core per job, by default.** Read files in place (in pieces) and keep memory low; no multithread builds that
  copy a whole file into memory. The Hub apps have no swap (that is only the terminal): past the tab's limit the
  system closes the tab. Fewer variants also means fewer things to break.
- Measure with `tools/testes/mem-webkit.mjs` (`.github/workflows/mem-webkit.yml`, [CI-WebKit] + [CI-Chromium]).

## Done

| Item | Before | After |
|---|---|---|
| MEM-AUDIO: transcription reads the sound one 10-minute piece at a time (`apps/gravador/som-worker.js`) | 1 h of audio: +4481 MB [CI-Chromium] | +558 MB |
| MEM-VIDEO: Edit video always single-thread (reads the file in place; the multithread build is removed) | 475 MB export: +1338 MB, 77 s [CI-Chromium] | +249 MB, 238 s [Chromium, local] |

## Ideas (not started)

- **A second core for a second job:** each job locked to its own core (e.g. a transcription and a video export at the
  same time, each in its own Worker reading its file in place), instead of several cores for one job.
- Photos: saving a 12 MP photo costs +111 MB [CI-Chromium]; fine today, watch bigger photos.

## Next

- Test on iPhone 17 Pro Max and iPad 11" (A16), iOS 27 Safari, and record results.
- Keep third-party components listed in `LICENCAS.md` up to date.
