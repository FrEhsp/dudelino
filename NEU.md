Dudelino gibt es jetzt auch für Windows und für den Mac. Alle Fassungen haben dieselbe Nummer.

## Welche Datei?

| Rechner | Datei |
|---|---|
| Linux (Mint 22, Ubuntu 24.04, Debian 13 oder neuer, 64 Bit) | [Dudelino-Linux.deb](https://github.com/FrEhsp/tonuino-studio/releases/download/v0.6.1/Dudelino-Linux.deb) |
| Windows 10 und 11 (64 Bit) | [Dudelino-Windows.exe](https://github.com/FrEhsp/tonuino-studio/releases/download/v0.6.1/Dudelino-Windows.exe) |
| Mac (Apple-Chip und Intel) | [Dudelino-Mac.dmg](https://github.com/FrEhsp/tonuino-studio/releases/download/v0.6.1/Dudelino-Mac.dmg) |
| Web-Version für den Browser oder den eigenen Webserver | [Dudelino-Web.zip](https://github.com/FrEhsp/tonuino-studio/releases/download/v0.6.1/Dudelino-Web.zip) |

Wie man die Dateien installiert und was Windows und macOS beim ersten Start fragen, steht in der
[Anleitung](https://github.com/FrEhsp/tonuino-studio#herunterladen).

Die Fassungen für Windows und Mac sind neu. Sie wurden auf Rechnern mit Windows 11, Windows Server, macOS 15 und macOS 26
installiert und durchgeklickt, aber noch nicht mit echtem Kartenleser, NFC-Leser, Drucker und einer Box am USB-Kabel.
Vor dem ersten Schreiben bitte die SD-Karte sichern. Fehler gern als
[Issue](https://github.com/FrEhsp/tonuino-studio/issues) melden.

## Neu seit 0.5.10

- Gelöschte Ordner und Titel lassen sich zurückholen, gleich mit „Rückgängig“ oder später im Menü der Box (30 Tage, höchstens 2 GB).
- Mehrere Ordner auf einmal wählen und bearbeiten, zum Beispiel löschen oder ihre Lautstärke angleichen.
- Das Regal lässt sich sortieren und auf Ordner ohne Cover, Sticker oder Karte eingrenzen.
- „Sticker drucken“ ist neu geordnet: Sticker, Aussehen und Papier. Neue Ordner sind schon gewählt, angefangene Bögen lassen sich weiter benutzen.
- „Gründlich prüfen“ findet doppelte Titel. „Noch zu tun“ zeigt Fehler zuerst und repariert sie auf Wunsch alle zusammen.
- Die Sicherung läuft weiter, wenn einzelne Dateien nicht lesbar sind, und nennt sie am Ende.

## Behoben

- Wird die SD-Karte gewechselt, während noch etwas offen ist, schreibt Dudelino nur noch auf die richtige.
- Arbeitskopie: Ein abgebrochener Abgleich überschreibt nichts mehr. Vor dem Löschen und bei Änderungen auf beiden Seiten fragt Dudelino nach.
- Fehler bei beschädigten M4A-Dateien, bei Sprachnachrichten und bei der Reihenfolge von Hörbüchern auf mehreren CDs.
- Linux: Im Leerlauf braucht Dudelino kaum noch Rechenzeit.

`firmware-quellen-tng-….tar.gz` ist nur für Entwickler: der Quellcode der Firmware, die in Dudelino steckt (TonUINO TNG und die
verwendeten Bibliotheken, genau die Stände aus `manifest.json`).
