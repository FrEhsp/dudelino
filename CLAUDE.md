# TonUINO Studio: notes for working on the code

Preact + TypeScript + Vite; desktop and Android through Tauri 2 (`src-tauri/`). UI text is German, code and comments English.

## Commands
- `npm run -s typecheck`, `npx vitest run` (picture tests are slow; give them long timeouts, not skips).
- e2e in Chromium: `npx vite --port 5241 --strictPort &` then `node tests/e2e/run.mjs`. Single checks run on their own, e.g. `node tests/e2e/loetplan-alle.mjs` (every board and option, upright and sideways).
- Android app in Chromium with faked bridges: `TAURI_ENV_PLATFORM=android npx vite --port 5242 --strictPort &` then `node tests/e2e/android-app.mjs` (`ANDROID_PAGES`, `ANDROID_QUICK`).
- Device lab (SD images, virtual printers, box simulator, bad network): `npm run test:labor`, see docs/TESTLABOR.md.
- WebKitGTK screenshots like the Linux app: `xvfb-run -a -s "-screen 0 2200x1400x24" node scripts/bench/shots.mjs <dist> <out> 2000x1150 /sticker,/musik,/karte beide`. Chromium alone misses WebKit bugs.
- Builds: docs/BUILD.md (`scripts/build-linux.sh`, `build-windows.sh`, `build-android.sh`). They run `npm ci`: never symlink node_modules into a build checkout.

## Rules
- Don't run prettier over the code; match the surrounding style.
- Buttons use long imperative verbs ("Karte beschreiben", "Sticker drucken"); plain words, no jargon for parents.
- Never renumber SD folders: cards point at folder numbers.
- Lötplan (src/features/workshop/loetplan*.ts): pins stay at their real board positions; every wire needs a source; unproven wires are never drawn as safe.
- Android WebView ignores window.print/open, alert/confirm/prompt and downloads by link: go through the platform (`plat().printPdf`, `openExternal`, `files.save`) or hide the feature when `plat().mobile`.
- No downloader code or words (yt-dlp, YouTube, spotDL): the build check fails on them.
- Version lives in package.json, package-lock.json (2x), src-tauri/Cargo.toml and src-tauri/Cargo.lock.
