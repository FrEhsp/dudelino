# Dudelino

Dudelino ist ein Programm für die [TonUINO](https://www.voss.earth/tonuino/)-Box.
Es läuft unter Linux mit GTK 4 und Adwaita, dazu gibt es eine Web-Version für den Browser.

Was es kann:

- **SD-Karte:** Hörspiele, Hörbücher und Musik auf die Karte bringen. Dudelino wandelt in MP3 um,
  gleicht die Lautstärke an, teilt lange Dateien und nummeriert alles so, wie die Box es braucht.
  Die Karte sichern, prüfen und reparieren.
- **Karten beschreiben:** an der Box oder mit einem NFC-Leser am Computer.
- **Sticker:** Aufkleber für die Karten drucken, mit Cover oder Bild, in vier Arten
  (Kassette, Klassisch, Bildkarte, Vollbild).
- **Werkstatt:** Lötpläne für Classic-Platine, AiO und AiO+ mit vielen Extras,
  Firmware (TonUINO TNG) auf die Box spielen, die Box testen.
- **Entdecken:** Hörtipps aus freien und legalen Quellen.

Dudelino arbeitet auf dem eigenen Rechner. Es gibt kein Konto, und es lädt keine Hörspiele,
Bilder oder Karteninhalte irgendwo hoch.

Dudelino ist ein Programm aus der Community und kein offizielles Projekt von TonUINO.

## Herunterladen und installieren

Das fertige Paket für Linux (Debian, Ubuntu, Linux Mint, 64 Bit) liegt bei den
[Releases](../../releases). Installieren im Terminal:

```sh
sudo apt install ./dudelino_0.5.10_amd64.deb
```

Danach steht Dudelino im Startmenü. Getestet ist es vor allem unter Linux Mint 22.

## Was wo liegt

| Ordner | Inhalt |
|---|---|
| `src/` | Kern in TypeScript: SD-Karte, Audio, Sticker, Firmware, Lötpläne, Hilfe |
| `gtk/` | die Linux-Oberfläche (GJS, GTK 4, Adwaita) und das Gerüst für das Debian-Paket |
| `src-tauri/` | der Hintergrunddienst in Rust (Laufwerke, NFC-Leser, serielle Schnittstelle) |
| `web/` | die Web-Version (Bootstrap-Oberfläche in `web/src/bs`) mit eigener Kopie des Kerns |
| `public/firmware/` | fertig gebaute Firmware-Varianten von TonUINO TNG |
| `sources/` | Liste der Hörtipps für „Entdecken“ |
| `tests/` | Tests (vitest) |
| `docs/` | Notizen zum Bauen, zum Aufbau des Codes und zum Firmware-Baukasten |

Dudelino hieß früher „TonUINO Studio“. Aus dieser Zeit stecken im Code noch Teile für Windows,
macOS und Android. Die werden zurzeit nicht gebaut und nicht gepflegt.

Die Web-Version hat ihren eigenen Ordner, weil ihr Kern an einigen Stellen vom Linux-Kern
abweicht. Beide werden Stück für Stück wieder angeglichen.

## Selbst bauen

### Linux-Paket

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

Das Paket liegt danach in `gtk/`. Welche Pakete Dudelino zum Laufen braucht, steht unter
`Depends` in `gtk/paket/DEBIAN/control`.

Ein Release mit fertigem Paket baut GitHub Actions: „Linux-Paket und Release“
(`.github/workflows/linux-paket.yml`). Der Text zum Release steht in `gtk/NEU.md`.

### Web-Version

```sh
cd web
npm ci
SOURCES_RELEASE_CHECK=off npx vite build --config vite.bs.config.ts --outDir dist-bs
```

Der Ordner `dist-bs` muss über einen Webserver laufen, ein Doppelklick auf die HTML-Datei reicht nicht.

### Tests

```sh
npm ci
npm test
npm run typecheck
```

## Lizenz

Dudelino ist freie Software unter der GNU General Public License, Version 3 oder später
(GPL-3.0-or-later). Der Text steht in [LICENSE](LICENSE).

Nicht unter der GPL stehen:

- **TonUINO:** Die Wortmarke „TonUINO“ und das TonUINO-Logo
  (`src/features/stickers/tonuino-logo.png`, dazu die Kopie in `web/`) gehören Thorsten Voß.
  Wer den Code abwandelt und weitergibt, nimmt das Logo heraus oder fragt ihn selbst.
- **Dudelino-Logo und App-Symbole** (`gtk/paket/usr/lib/dudelino/bilder/logo*.png`,
  `gtk/paket/usr/share/icons/`, `web/src/bs/bilder/`, `web/src/bs/pwa-icons/`):
  Wer Dudelino abwandelt und weitergibt, nimmt bitte einen eigenen Namen und ein eigenes Logo.
  Der Schriftzug ist aus League Spartan (SIL Open Font License 1.1) gezeichnet.
- **Lötpläne** (`gtk/paket/usr/lib/dudelino/bilder/loetplan/`, `web/public-bs/bs-loetplan/`):
  mit [Fritzing](https://fritzing.org) gezeichnet, Lizenz
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.de).
  Sie enthalten Bauteil-Grafiken aus der Fritzing-Bibliothek (Fritzing-Mitwirkende, CC BY-SA 3.0),
  „Arduino Nano Every“ von Kristoffer Engdahl und „RFID-RC522-v2“ von Peremptor, bearbeitet von MDXS.
- **Schriften:** Anton, Bitter, Caprasimo, Figtree, Fira Sans, Fredoka, Gochi Hand, Lilita One,
  Nunito, Patrick Hand, Roboto und Shantell Sans stehen unter der SIL Open Font License 1.1,
  Permanent Marker unter der Apache License 2.0. Die Lizenztexte liegen neben den Dateien
  (`src/assets/fonts`, `web/src/assets/fonts`, `gtk/paket/usr/lib/dudelino/schriften`).
- **Firmware** (`public/firmware/baukasten`, `web/public/firmware/baukasten`): Bauten von
  [TonUINO TNG](https://github.com/tonuino/TonUINO-TNG) (GPL-3.0) mit ArduinoCore-avr und lgt8fx
  (LGPL-2.1), JC_Button (GPL-3.0), boerge1/rfid (Unlicense), DFMiniMp3 und Adafruit_NeoPixel
  (LGPL-3.0). Welche Commits und Einstellungen in jedem Bau stecken, steht in
  `public/firmware/baukasten/manifest.json`, gebaut wird mit `scripts/firmware/build_baukasten.py`
  (mehr in [docs/FIRMWARE-BAUKASTEN.md](docs/FIRMWARE-BAUKASTEN.md)). Den Quellcode genau dieser
  Stände gibt es als Archiv beim jeweiligen Release.
- **Forum:** Einige Hinweise in der Hilfe und in den Quellen der Lötpläne stammen aus dem
  [TonUINO-Forum](https://discourse.voss.earth) (CC BY-SA 4.0), jeweils mit Link auf den Beitrag.
- **Piktogramme:** Dudelino lädt Piktogramme erst bei Bedarf von [ARASAAC](https://arasaac.org)
  (Sergio Palao, Regierung von Aragón, CC BY-NC-SA 4.0). Sie liegen nicht in diesem Repository.
  Sticker mit Piktogramm tragen den Hinweis und dürfen nicht verkauft werden.
- **Testdaten:** `tests/fixtures/sources/gitlab/gsb_de-0001_tall.mp3` ist „Ein sehr großer Mann“
  (Text Cornelius Gulere, Übersetzung Lisa Birkner, gelesen von Jula Eberth, Global Storybooks,
  CC BY 3.0). `tests/fixtures/tng/` ist Code aus TonUINO TNG (GPL-3.0). Die übrigen Testdaten
  sind erzeugt, Näheres steht jeweils in einer README daneben.

Die Pakete anderer Projekte, die in Dudelino stecken, listet das Programm selbst mit ihren
Lizenztexten (Hilfe, „Bausteine anderer Projekte“).
