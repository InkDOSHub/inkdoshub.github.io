# Licenses and commercial use

Summary for anyone who wants to use InkDOS Hub, or parts of it, in a commercial project (for example, inside XeOS).
This is not legal advice. For a paid product, check with a lawyer, especially the GPL parts.

## Can be used commercially (keep the copyright notice and the license)

| Part | License | Notes |
|---|---|---|
| InkDOS Hub code (pages, Photos, Video and Music players, Photos editor, `inkfs` extension) | MIT | `LICENSE` file at the root |
| VS Code for the web (Code) | MIT (VS Code code, "Code - OSS") | see "Caveats" about the name |
| InkDOS apps (`inkdos/`) | MIT | bundled libraries have their licenses in `inkdos/licenses/`. |
| WebGL Aquarium (benchmark, InkDOSHub/InkBench `aquarium/`) | BSD-3-Clause (Google) | InkDOSHub/InkBench `aquarium/LICENSE.md` |
| MotionMark (benchmark, InkDOSHub/InkBench `motionmark/`) | BSD-2-Clause (Apple / WebKit) | license in each file |
| xterm.js (inside VS Code) | MIT | |

## Can be used, with extra obligations (copyleft)

| Part | License | What is required |
|---|---|---|
| ArtCraft toolbar icons (`inkdos/shared/artcraft-icons.js`, drawn from the WordCraft, GridCraft and DeckCraft code; the editors themselves left the Hub on 2026-12-15) | MIT or Apache-2.0 | keep this notice |
| jschardet (inside VS Code) | LGPL-2.1 | keep the license; the file is unmodified |
| ffmpeg.wasm 0.12.5 (`apps/video/cortar/ffmpeg-core/`, single-thread: reading sound in pieces for the transcription, and export where the page is not isolated) and its multithread build (`apps/video/cortar/ffmpeg-core-mt/`, export with 2 threads) | GPL-2.0 or later | offer the source code: they are the `@ffmpeg/core@0.12.5` and `@ffmpeg/core-mt@0.12.10` packages unmodified, with source at https://github.com/ffmpegwasm/ffmpeg.wasm |
| Tesseract and tesseract.js (`apps/inktools/ocr/`, OCR in InkTools) | Apache-2.0 | keep the license files in that folder |

The GPL does not "contaminate" the rest of XeOS: Linux runs as a separate program inside the emulator, which counts as
aggregation, not a derivative work.

## Caveats

- **App Store:** if XeOS is an App Store app and starts *embedding* Linux (instead of opening
  https://inkdoshub.github.io/), the GPL parts may conflict with Apple's terms (as happened with VLC in 2011).
  Opening the page over the internet avoids this, because the app then does not distribute the code.
- **"VS Code" name:** "Visual Studio Code" and its logo are Microsoft trademarks. In a commercial product, call it
  "Code editor" (as the card already does) and do not use the logo. The configured extension store is Open VSX, which is
  allowed. The Microsoft store is not allowed outside Microsoft products.
- **Music:** the old player (Webamp, with the Winamp look) was replaced by an in-house player, so the "Winamp"
  trademark question no longer applies.

## Where the license texts are

- `apps/*/UPSTREAM-LICENSE.txt` and `apps/*/UPSTREAM-SOURCE.txt`
- Linux terminal (kernel and Alpine): the InkDOSHub/InkShell repository and its own license list
