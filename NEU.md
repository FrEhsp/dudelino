0.6.3 schützt SD-Karten besser, die gewechselt werden, während Dudelino offen ist. Wer 0.6.1 oder 0.6.2 benutzt, sollte wechseln.

> [!WARNING]
> **Windows und Mac sind noch nicht richtig getestet.** Dort liefen bisher nur automatische Prüfungen, noch nie mit einer echten
> SD-Karte, einem NFC-Leser, einem Drucker oder einer Box am USB-Kabel. Vor dem ersten Schreiben bitte die SD-Karte sichern.
> Fehler gern als [Issue](https://github.com/FrEhsp/dudelino/issues) melden.

## Welche Datei?

| Rechner | Datei |
|---|---|
| Linux (Mint 22, Ubuntu 24.04, Debian 13 oder neuer, 64 Bit) | [Dudelino-Linux.deb](https://github.com/FrEhsp/dudelino/releases/download/v0.6.3/Dudelino-Linux.deb) |
| Windows 10 und 11 (64 Bit) | [Dudelino-Windows.exe](https://github.com/FrEhsp/dudelino/releases/download/v0.6.3/Dudelino-Windows.exe) |
| Mac (Apple-Chip und Intel) | [Dudelino-Mac.dmg](https://github.com/FrEhsp/dudelino/releases/download/v0.6.3/Dudelino-Mac.dmg) |
| Web-Version für den Browser oder den eigenen Webserver | [Dudelino-Web.zip](https://github.com/FrEhsp/dudelino/releases/download/v0.6.3/Dudelino-Web.zip) |

Wie man die Dateien installiert und was Windows und macOS beim ersten Start fragen, steht in der
[Anleitung](https://github.com/FrEhsp/dudelino#herunterladen).

## Behoben

Alle Fassungen:

- Wird eine SD-Karte, die noch keine Namensliste hat, unbemerkt gegen eine andere getauscht, landen Namen und Cover nicht mehr auf der falschen.
- Zwei CDs eines Albums bekommen einen sauberen Namen für den gemeinsamen Ordner.

Linux (in Windows, Mac und Web schon seit 0.6.2):

- Löschen, Umsortieren, Übertragen und Kopieren lassen eine getauschte SD-Karte unberührt.
- Werden Titel gelöscht, spielt die Karte des Ordners („Titel 3 bis 5“) weiter dieselben Titel. „Rückgängig“ stellt beides wieder her.
- Dateien ohne Nummer bekommen erst Nummern, dann schließen sich Lücken.
- Die Suche im Regal findet auch „Preussler“ und „Raeuber“.

## Neu unter Linux

- „Noch zu tun“: „Alle benennen“ gibt Ordnern ohne Namen Name, Interpret und Titel aus den Titel-Infos.
- Zwei CDs eines Albums lassen sich beim Hinzufügen zu einem Ordner zusammenlegen.
- Schnittmarken und Kreise zum Ausschneiden stehen schon in der Vorschau auf dem Blatt.
- Aufnahmen in Mono werden halb so groß, Sticker-Blätter sind schneller berechnet.

`firmware-quellen-tng-….tar.gz` ist nur für Entwickler: der Quellcode der Firmware, die in Dudelino steckt (TonUINO TNG und die
verwendeten Bibliotheken, genau die Stände aus `manifest.json`).
