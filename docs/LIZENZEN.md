# Lizenzen

Dudelino steht unter der GNU General Public License, Version 3 oder später (GPL-3.0-or-later), siehe
[LICENSE](../LICENSE).

Nicht unter der GPL stehen:

- **TonUINO:** Die Wortmarke „TonUINO“ und das TonUINO-Logo
  (`src/features/stickers/tonuino-logo.png`) gehören Thorsten Voß.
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
  (`src/assets/fonts`, `gtk/paket/usr/lib/dudelino/schriften`).
- **Firmware** (`public/firmware/baukasten`): Bauten von
  [TonUINO TNG](https://github.com/tonuino/TonUINO-TNG) (GPL-3.0) mit ArduinoCore-avr und lgt8fx
  (LGPL-2.1), JC_Button (GPL-3.0), boerge1/rfid (Unlicense), DFMiniMp3 und Adafruit_NeoPixel
  (LGPL-3.0). Welche Commits und Einstellungen in jedem Bau stecken, steht in
  `public/firmware/baukasten/manifest.json`, gebaut wird mit `scripts/firmware/build_baukasten.py`. Den Quellcode genau dieser
  Stände gibt es als Archiv beim jeweiligen Release.
- **Forum:** Einige Hinweise in der Hilfe und in den Quellen der Lötpläne stammen aus dem
  [TonUINO-Forum](https://discourse.voss.earth) (CC BY-SA 4.0), jeweils mit Link auf den Beitrag.
- **Piktogramme:** Dudelino lädt Piktogramme erst bei Bedarf von [ARASAAC](https://arasaac.org)
  (Sergio Palao, Regierung von Aragón, CC BY-NC-SA 4.0). Sie liegen nicht in diesem Repository.
  Sticker mit Piktogramm tragen den Hinweis und dürfen nicht verkauft werden.
- **Klangliste** (Zweig `klangliste`): beruht auf den Daten von [AcoustID](https://acoustid.org), Lizenz
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/deed.de), und steht unter derselben Lizenz.
- **Testdaten:** `tests/fixtures/sources/gitlab/gsb_de-0001_tall.mp3` ist „Ein sehr großer Mann“
  (Text Cornelius Gulere, Übersetzung Lisa Birkner, gelesen von Jula Eberth, Global Storybooks,
  CC BY 3.0). `tests/fixtures/tng/` ist Code aus TonUINO TNG (GPL-3.0). Die übrigen Testdaten
  sind erzeugt, Näheres steht jeweils in einer README daneben.

Die Pakete anderer Projekte, die in Dudelino stecken, listet das Programm selbst mit ihren
Lizenztexten (Hilfe, „Bausteine anderer Projekte“).
