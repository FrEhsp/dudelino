# Dudelino

Dudelino ist ein Programm für die [TonUINO](https://www.voss.earth/tonuino/)-Box.
Es läuft unter Linux, unter Windows und auf dem Mac. Dazu gibt es eine Web-Version für den Browser.

![Dudelino unter Linux: links die Ordner der SD-Karte mit ihren Covern, rechts der offene Ordner mit seinen Titeln](docs/bilder/linux-meine-box.webp)

## Herunterladen

> [!WARNING]
> **Windows und Mac sind noch nicht richtig getestet.** Dort liefen bisher nur automatische Prüfungen, noch nie mit einer echten
> SD-Karte, einem NFC-Leser, einem Drucker oder einer Box am USB-Kabel. Vor dem ersten Schreiben bitte die SD-Karte sichern.
> Fehler gern als [Issue](../../issues) melden.

| Rechner | Datei | Größe |
|---|---|---|
| **Linux** (Mint 22, Ubuntu 24.04, Debian 13 oder neuer, 64 Bit) | [**Dudelino-Linux.deb**](../../releases/latest/download/Dudelino-Linux.deb) | 21 MB |
| **Windows** 10 und 11 (64 Bit), noch nicht getestet | [**Dudelino-Windows.exe**](../../releases/latest/download/Dudelino-Windows.exe) | 26 MB |
| **Mac** (Apple-Chip und Intel), noch nicht getestet | [**Dudelino-Mac.dmg**](../../releases/latest/download/Dudelino-Mac.dmg) | 77 MB |
| **Browser** (Chrome oder Edge am Computer) | [**frehsp.github.io/dudelino**](https://frehsp.github.io/dudelino/) | ohne Installation |

Die Links führen immer zur neuesten Fassung. Was darin neu ist, steht beim [Release](../../releases/latest).

**Linux:** Die Datei doppelt anklicken und „Paket installieren“ wählen, oder im Terminal:

```sh
sudo apt install ./Dudelino-Linux.deb
```

Danach steht Dudelino im Startmenü. Getestet ist es vor allem unter Linux Mint 22.

**Windows:** Die Datei öffnen. Windows zeigt „Der Computer wurde durch Windows geschützt“, weil das Programm keine
gekaufte Signatur hat. Dort „Weitere Informationen“ und dann „Trotzdem ausführen“ wählen.

**Mac:** Die Datei öffnen und Dudelino in den Ordner „Programme“ ziehen. Beim ersten Start meldet macOS, dass es das Programm
nicht prüfen konnte. Dann in den Systemeinstellungen unter „Datenschutz & Sicherheit“ ganz unten
„Dennoch öffnen“ wählen. Das ist nur einmal nötig.

**Browser:** Die [Web-Version](https://frehsp.github.io/dudelino/) ist immer die neueste Fassung. Direkt auf die SD-Karte
schreiben nur Chrome und Edge am Computer. In Firefox und Safari kommen Änderungen als Paket, das man selbst auf die SD-Karte entpackt.

Zum Mitnehmen gibt es sie auch als [Dudelino-Web.zip](../../releases/latest/download/Dudelino-Web.zip) (68 MB). Unter Linux den Ordner
entpacken und `starten.sh` ausführen (braucht Python 3), dann schreibt auch Firefox direkt auf die SD-Karte. Der Ordner läuft auch auf einem eigenen
Webserver mit https.

## Bilder

**Windows 11**

![Dudelino unter Windows 11 mit allen Ordnern der SD-Karte](docs/bilder/windows-meine-box.webp)

**Mac**

![Dudelino auf dem Mac mit einem offenen Ordner](docs/bilder/mac-meine-box.webp)

**Sticker drucken** (Linux)

![Ein Blatt mit Stickern im Aussehen von Kassetten, links die Einstellungen dazu](docs/bilder/linux-sticker.webp)

**Lötplan** (Linux)

![Lötplan für die Classic-Platine mit drei Tasten, NFC-Leser und Lautsprecher](docs/bilder/linux-loetplan.webp)

Die SD-Karte auf den Bildern ist ein Beispiel. Die Cover stammen aus alten Bilderbüchern und sind
[gemeinfrei](web/scripts/bench/beispiel/QUELLEN.md).

## Was Dudelino kann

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

## Was wo liegt

| Ordner | Inhalt |
|---|---|
| `src/` | Kern in TypeScript: SD-Karte, Audio, Sticker, Firmware, Lötpläne, Hilfe |
| `gtk/` | die Linux-Oberfläche (GJS, GTK 4, Adwaita) und das Gerüst für das Debian-Paket |
| `src-tauri/` | der Hintergrunddienst in Rust (Laufwerke, NFC-Leser, serielle Schnittstelle) |
| `web/` | die Web-Version (`web/src/bs`) und die Programme für Windows und Mac (`web/src/desk`, `web/src-tauri`) mit eigener Kopie des Kerns |
| `public/firmware/` | fertig gebaute Firmware-Varianten von TonUINO TNG |
| `sources/` | Liste der Hörtipps für „Entdecken“ |
| `tests/` | Tests (vitest) |
| `docs/` | Notizen zum Bauen, zum Aufbau des Codes und zum Firmware-Baukasten |

Dudelino hieß früher „TonUINO Studio“. Aus dieser Zeit stecken im Code noch Teile für Android. Die werden zurzeit
nicht gebaut und nicht gepflegt.

`web/` hat eine eigene Kopie des Kerns, weil er dort an einigen Stellen vom Linux-Kern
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

### Windows und Mac

Beide Programme entstehen aus `web/`, mit Node.js 22 und Rust (stable). Die Oberfläche (`build:desk`) lässt sich nur unter
Linux oder auf dem Mac bauen, das Programm selbst nur auf dem System, für das es gedacht ist. Rust braucht unter Windows
die „Build Tools für Visual Studio“ und auf dem Mac die Befehlszeilen-Werkzeuge von Xcode.

```sh
cd web
npm ci
DESK=win npm run build:desk     # auf dem Mac: DESK=mac
npx tauri build --config '{"build":{"beforeBuildCommand":null}}'
```

Wie die beiden Oberflächen aufgebaut sind und wie sie geprüft werden, steht in [web/docs/DESK.md](web/docs/DESK.md).

### Web-Version

```sh
cd web
npm ci
SOURCES_RELEASE_CHECK=off npx vite build --config vite.bs.config.ts --outDir dist-bs
```

Der Ordner `dist-bs` muss über einen Webserver laufen, ein Doppelklick auf die HTML-Datei reicht nicht.

### Release

Alle Pakete baut GitHub Actions: „Release mit allen Paketen“ (`.github/workflows/release.yml`), erst als Entwurf, dann
öffentlich. Der Text dazu steht in `NEU.md`.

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
