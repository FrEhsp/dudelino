Sonderkarten haben jetzt auf allen Stickern ihr Symbol. Windows, Mac und Web bekommen dazu viele Behebungen.

## Welche Datei?

| Rechner | Datei |
|---|---|
| Linux (Mint 22, Ubuntu 24.04, Debian 13 oder neuer, 64 Bit) | [Dudelino-Linux.deb](https://github.com/FrEhsp/dudelino/releases/download/v0.6.2/Dudelino-Linux.deb) |
| Windows 10 und 11 (64 Bit) | [Dudelino-Windows.exe](https://github.com/FrEhsp/dudelino/releases/download/v0.6.2/Dudelino-Windows.exe) |
| Mac (Apple-Chip und Intel) | [Dudelino-Mac.dmg](https://github.com/FrEhsp/dudelino/releases/download/v0.6.2/Dudelino-Mac.dmg) |
| Web-Version für den Browser oder den eigenen Webserver | [Dudelino-Web.zip](https://github.com/FrEhsp/dudelino/releases/download/v0.6.2/Dudelino-Web.zip) |

Wie man die Dateien installiert und was Windows und macOS beim ersten Start fragen, steht in der
[Anleitung](https://github.com/FrEhsp/dudelino#herunterladen).

Die Fassungen für Windows und Mac wurden auf Rechnern mit Windows 11, Windows Server, macOS 15 und macOS 26
installiert und durchgeklickt, aber noch nicht mit echtem Kartenleser, NFC-Leser, Drucker und einer Box am USB-Kabel.
Vor dem ersten Schreiben bitte die SD-Karte sichern. Fehler gern als
[Issue](https://github.com/FrEhsp/dudelino/issues) melden.

## Neu seit 0.6.1

Alle Fassungen:

- Sonderkarten (Feuer/Wasser/Luft, Schlummerkarte und andere) zeigen ihr Symbol in allen vier Sticker-Arten.

Windows, Mac und Web:

- „Rückgängig“ gibt es auch für „Namen aufräumen“, „Infos neu suchen“ und „Alle entfernen“.
- Rechtsklick auf mehrere gewählte Ordner öffnet ein Menü für alle zusammen. Ordner ohne Namen lassen sich auf einmal benennen.
- Schnittmarken und Kreise zum Ausschneiden stehen schon in der Vorschau auf dem Blatt.
- Zwei CDs eines Albums lassen sich beim Hinzufügen zu einem Ordner zusammenlegen.
- Aufnahmen in Mono werden halb so groß.
- Sticker-Blätter erscheinen schneller, und Dudelino braucht weniger Speicher.

## Behoben

Windows, Mac und Web:

- Karten über USB an der Box schreiben geht wieder. Vorher brach es sofort ab.
- Wird die SD-Karte beim Kopieren, Löschen oder Umsortieren gewechselt, bleibt die andere unberührt, auch wenn sie noch keine Namensliste hat.
- „Rückgängig“ löscht nichts mehr, was danach dazukam.
- Zuschneiden: Lässt sich das Original nicht sichern, wird nicht geschnitten, und der Grund steht da.
- „Text an der Seite“ eines Stickers steht sofort in der Vorschau, nicht erst im PDF.

`firmware-quellen-tng-….tar.gz` ist nur für Entwickler: der Quellcode der Firmware, die in Dudelino steckt (TonUINO TNG und die
verwendeten Bibliotheken, genau die Stände aus `manifest.json`).
