# inkdoshub.github.io roadmap

The InkDOS Hub: home screen of browser apps for iPad, iPhone and PC, served by a Cloudflare Worker.
Rewritten on 2026-12-14 (the InkOS protocol items ended with InkOS and InkSoC, closed that day).

## Rule for every app (owner 2026-12-14)

- **Two cores per heavy job, file read in place** (owner 2026-12-14, VIDEO-2CORES; was one core). HUB-CHECK v7 on the
  iPhone, export 10 s 1080p to 720p, ffmpeg time: 1 core 13.6 s, 2 threads 6.2 s (2.19x), 4 threads 5.9 s (2.32x);
  separate jobs on separate cores gained less (4 at once 1.63x, mixed jobs 0.85x). Never copy a whole file into memory
  (the old multithread mode: +1338 MB). The Hub apps have no swap (that is only the terminal).
- **Open a big worker (ffmpeg) once and reuse it**; if it dies before answering, open it again after 2 s (up to 3
  times). On the iPhone (Safari 27.2) a new ffmpeg worker opened right after another closed often died while loading.
- Check on the device: https://hub.inkdos.workers.dev/testes/check/ (time, OK/FAIL, tab closed).
- Where it applies (review 2026-12-15): Edit video and Video (ffmpeg, 2 threads, reused worker), Recorder (sound pieces
  reused worker, whisper 2 threads), Zip (7-Zip already reads in place; up to 200 MB in memory, bigger to OPFS; its build is single-thread,
  so only the reopen-on-death rule). Not needed: Photos (canvas, ~0.2 s for 12 MP), Music, Webcam, Transfer (already
  sends in slices); InkTools lives in InkShell and ran without worker deaths on the iPhone
  (HUB-CHECK v2-v7). PDF tools are qpdf/ImageMagick (terminal engine, file read in pieces); OCR is the only BentoPDF page left.
- Measure with `tools/testes/mem-webkit.mjs` (`.github/workflows/mem-webkit.yml`, [CI-WebKit] + [CI-Chromium]).

## Done

| Item | Before | After |
|---|---|---|
| HUB-CEILING (owner 19/12: a tab holds ~1.9 GB on the iPhone; it must not close): Photos grid shows small copies made in memory (one photo decoded at a time, only in view, nothing on disk); the device check page ends each section's workers and runs at most 2 exports at once (4 at once is no app's case) | Check page peak 2792 MB; Photos arrival grew ~+230 MB per saved 12 MP photo [CI-WebKit] | Check page 1467 MB (all steps OK); Photos arrival 548 / 550 MB on laps 2-3 [CI-WebKit]. Worst app peaks (MEM-WEBKIT): Photos 970, Recorder 1 h 938, Edit video 475 MB 1423 |
| HUB-MEM: the home page is not isolated (`_headers`), so app -> home -> app opens a new web process and the old one ends; Photos frees its WebGL contexts and canvases on close/save. `tools/testes/mem-laps.mjs` (3 laps Photos -> Recorder -> Edit video, one tab) | WebKit kept an app's memory after leaving it, even on a new page: app arrival 748-1250 MB, peak 1579-1846 MB, home at the end 700-873 MB [CI-WebKit] (the back-forward cache was not the cause: blocking it changed nothing) | Through the home: app arrival 400-620 MB, peak 1100-1215 MB, home 310-340 MB [CI-WebKit] |
| JOBS-JOURNAL (owner 17/12: never lose work): every long job keeps a journal on the private disk (`assets/trabalhos.js`); on reopen: Continue (opens the source copy alone) or Discard. Video (chip and ffmpeg), transcription, Zip extract and create, InkTools. CI `trabalhos.yml` closes the tab mid-job and checks the result | A closed tab or a locked screen started the job again (owner: 2.99 GB, 5:45 video) | Video ffmpeg 75 s, closed at 50%: 2250/2250 frames, PSNR 42.8 (no shift at joins) [CI-Chromium]; zip 4.5 GB extract closed at 40%: Continue went on alone, 45/45 files equal [CI-Chromium] (a closed tab's Worker can hold the files a few seconds: the new one waits up to 60 s); 1.2 GB create, transcription: same result as with no close |
| VIDEO-PIECES: ffmpeg export in 30 s video pieces kept on disk, joined at the end, sound encoded once | One long ffmpeg run: a close lost all of it | At most 30 s of work lost |
| CHECK-30S: transcription in 30 s pieces (was 10 min) | A close lost up to 10 min | At most 30 s lost |
| JOB-AWAKE: screen kept on (Wake Lock) and a close question (computers) while any job runs; Transfer keeps the screen on while connected | Screen locked mid-job | Kept on |
| PHOTO-GPU: Photos edits on the graphics chip (WebGL, one pass); CPU when there is no WebGL; `?gpu=0` forces CPU | 48 MP 26 MB photo saved at 16 MP (CPU canvas cap) | 33 MP saved, PSNR vs CPU 37.5 dB [CI-Chromium, software GL]; speed on a real chip not measured |
| VIDEO-COPY: a video not kept in the Hub is copied once to the private disk (when there is room), so Continue needs no new pick | Continue asked to choose the file again | Opens alone (owner 17/12: a copy costs less than choosing again) |
| MEM-AUDIO: transcription reads the sound one 10-minute piece at a time (`apps/gravador/som-worker.js`) | 1 h of audio: +4481 MB [CI-Chromium] | +558 MB |
| PDF-TERMINAL: InkTools PDF tools on qpdf (InkShell's engine); BentoPDF kept only for OCR; one 7-Zip (the Zip app) | BentoPDF: a 200 MB PDF grew to ~1 GB and closed the tab [owner, iPhone]; two 7-Zip builds | qpdf reads the file in pieces; metadata, permissions, clean copy, reverse, repair, fast web view [Chromium, local, 14/14] |
| NO-COPIES: picked files over 50 MB are not copied into the Hub (played in place); transcription never reads a big file whole, downloads the model while the file is chosen, default model Better | Opening a 1.3 GB video was slow and transcription failed with "I/O read operation failed" [owner, iPhone]; each pick wrote a full copy to disk | Opens in 0.1 s, 0 bytes copied; small files and Hub exports still kept [Chromium, local, 8/8] |
| BENTO-OCR-ONLY: BentoPDF reduced to its OCR page (the only one InkTools still opens) | 305 MB, 132 pages, 1 in use | 69 MB; OCR of a scanned page found the text and gave a searchable PDF [Chromium, local, through InkTools] |
| OCR-TESSERACT: InkTools OCR on Tesseract (tesseract.js), one page at a time; BentoPDF removed | BentoPDF kept only for OCR (69 MB) and loaded the whole PDF | Scanned page: text found, searchable PDF + .txt in 1.5 s; BentoPDF folder gone [Chromium, local, 6/6] |
| NO-RECENTS: no Recent list in the InkDOS apps (it copied every opened file); recovery drafts only when the work changed; PDF drafts keep only the marks; big files from the home screen are chosen inside the app | Opening a 69 MB PDF wrote a 69 MB copy, and unsaved edits were rewritten whole every 45 s [Chromium, local, before] | Opening writes 0 bytes; a pen mark on the 69 MB PDF = 2.1 kB draft, recovered after a dropped tab by choosing the original again [Chromium, local, 9/9 + 6/6] |
| APP-NOTICES: one-line notice in Zip, InkTools, Edit video and Recorder: runs on this device, keep the page in front for big jobs, Safari may close the tab if memory runs out | No notice | Notice in English and Portuguese (owner 2026-12-15, as asked on Reddit for the terminal) |
| TWO-CORES-BACK: Edit video export and transcription back on 2 threads (ONE-CORE reverted); the rest stays single-thread; a stuck export is redone on 1 core | 1 core: 13.6 s | 2 threads: 6.2 s (2.2x faster) for 10 s 1080p to 720p [iPhone, HUB-CHECK v7] (owner 2026-12-15) |
| ZIP-COPIES: Zip jobs up to 200 MB run in memory (no disk write); bigger ones use the private disk once and it is emptied as soon as the results are closed | Every extract/create wrote its whole output to the private disk, kept until the next visit | 5 MB: 0 bytes on disk; 260 MB: 260 MB once, 0 after closing [Chromium, local, 15/15] |
| ARTCRAFT-OUT: ArtCraft editors removed (WordCraft, GridCraft, DeckCraft); Word, Excel and PowerPoint open in InkDOS; the 7-day document copies and the engine cache are deleted once on the device | 143 MB of editors, cache ~150 MB, 7-day copy per document | 0 (owner 2026-12-15) |
| MEM-VIDEO: Edit video always single-thread (reads the file in place; the multithread build is removed) | 475 MB export: +1338 MB, 77 s [CI-Chromium] | +249 MB, 238 s [Chromium, local] |

## Ideas (not started)

- **A second core for a second job:** each job locked to its own core (e.g. a transcription and a video export at the
  same time, each in its own Worker reading its file in place), instead of several cores for one job.
- Photos: saving a 12 MP photo costs +111 MB [CI-Chromium]; fine today, watch bigger photos.

## Next

- Test on iPhone 17 Pro Max and iPad 11" (A16), iOS 27 Safari, and record results.
- Keep third-party components listed in `LICENCAS.md` up to date.
