# Dudelino selbst bauen

Den Quellcode holen. Ohne die beiden Zusätze lädt git auch die rund 900 MB große Liste für die Lied-Erkennung mit:

```sh
git clone --single-branch --depth 1 https://github.com/FrEhsp/dudelino.git
```

## Linux-Paket

Unter Ubuntu 24.04 oder Linux Mint 22 braucht es Node.js 22 mit npm, Rust (stable, über
[rustup](https://rustup.rs)) und diese Pakete:

```sh
sudo apt install build-essential libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev \
  libudev-dev libssl-dev libasound2-dev libpcsclite-dev libdbus-1-dev libusb-1.0-0-dev
```

Dann im Hauptordner:

```sh
gtk/deb-bauen.sh
```

Das Paket liegt danach in `gtk/`. Daraus macht `gtk/pakete-fedora-arch.sh` die Pakete für Fedora und Arch
(braucht `rpm`, `libarchive-tools` und `zstd`). Welche Pakete Dudelino zum Laufen braucht, steht unter
`Depends` in `gtk/paket/DEBIAN/control`.

## Windows und Mac

Beide Programme entstehen mit Node.js 22 und Rust (stable). Die Oberfläche (`build:desk`) lässt sich nur unter
Linux oder auf dem Mac bauen, das Programm selbst nur auf dem System, für das es gedacht ist. Rust braucht unter Windows
die „Build Tools für Visual Studio“ und auf dem Mac die Befehlszeilen-Werkzeuge von Xcode.

```sh
npm ci
DESK=win npm run build:desk     # auf dem Mac: DESK=mac
npx tauri build --config '{"build":{"beforeBuildCommand":null}}'
```

## Web-Version

```sh
npm ci
SOURCES_RELEASE_CHECK=off npm run build
```

Der Ordner `web/dist-bs` muss über einen Webserver laufen, ein Doppelklick auf die HTML-Datei reicht nicht.

## Release

Alle Pakete baut GitHub Actions: „Release mit allen Paketen“ (`.github/workflows/release.yml`), erst als Entwurf, dann
öffentlich. Der Text dazu steht in `docs/RELEASE.md`, der Verlauf in `CHANGELOG.md`.

## Tests

```sh
npm ci
npm test
npm run typecheck
```

Die Linux-Oberfläche prüft `gtk/check.sh schnell` (Typen, Signalnamen, Bau).

## Was wo liegt

| Ordner | Inhalt |
|---|---|
| `src/` | gemeinsamer Kern aller Fassungen in TypeScript: SD-Karte, Audio, Sticker, Firmware, Lötpläne, Hilfe |
| `gtk/` | die Linux-Oberfläche (GJS, GTK 4, Adwaita) und das Gerüst für das Debian-Paket |
| `src-tauri/` | der Rust-Teil: die Programme für Windows und Mac und der Hintergrunddienst unter Linux (Laufwerke, NFC-Leser, serielle Schnittstelle) |
| `web/` | die Oberfläche der Web-Version (`web/src/bs`) und von Windows und Mac (`web/src/desk`) |
| `public/firmware/` | fertig gebaute Firmware-Varianten von TonUINO TNG |
| `sources/` | Liste der Hörtipps für „Entdecken“ |
| `tests/` | Tests (vitest) |
| `scripts/` | Werkzeuge für die Hörtipps und die Firmware-Varianten |
| `docs/` | Anleitung zum Bauen, Lizenzen, Text zur neuesten Fassung, Bilder |

Dudelino hieß früher „TonUINO Studio“. Der alte Name steckt noch in einigen Datei- und Ordnernamen, damit ältere
SD-Karten und Einstellungen weiter funktionieren.
Kommentare im Kern und im Rust-Teil sind englisch, in den Oberflächen deutsch.
