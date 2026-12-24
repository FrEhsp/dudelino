0.6.4 erkennt Titel am Klang und aktualisiert sich ab jetzt auf Klick.

> [!WARNING]
> **Windows und Mac sind noch nicht richtig getestet.** Dort liefen bisher nur automatische Prüfungen, noch nie mit einer echten
> SD-Karte, einem NFC-Leser, einem Drucker oder einer Box am USB-Kabel. Vor dem ersten Schreiben bitte die SD-Karte sichern.
> Fehler gern als [Issue](https://github.com/FrEhsp/dudelino/issues) melden.

## Welche Datei?

| Rechner | Datei |
|---|---|
| Linux (Mint 22, Ubuntu 24.04, Debian 13 oder neuer, 64 Bit) | [Dudelino-Linux.deb](https://github.com/FrEhsp/dudelino/releases/download/v0.6.4/Dudelino-Linux.deb) |
| Windows 10 und 11 (64 Bit) | [Dudelino-Windows.exe](https://github.com/FrEhsp/dudelino/releases/download/v0.6.4/Dudelino-Windows.exe) |
| Mac (Apple-Chip und Intel) | [Dudelino-Mac.dmg](https://github.com/FrEhsp/dudelino/releases/download/v0.6.4/Dudelino-Mac.dmg) |
| Browser (Chrome oder Edge am Computer) | [frehsp.github.io/dudelino](https://frehsp.github.io/dudelino/) |
| Web-Version für den eigenen Webserver | [Dudelino-Web.zip](https://github.com/FrEhsp/dudelino/releases/download/v0.6.4/Dudelino-Web.zip) |

Wie man die Dateien installiert und was Windows und macOS beim ersten Start fragen, steht in der
[Anleitung](https://github.com/FrEhsp/dudelino#herunterladen).

## Neu in allen Fassungen

- Titel lassen sich am Klang erkennen: Fehlt einem Album der Name oder kennt ihn das Internet nicht, vergleicht „Am Klang erkennen“ die Musik mit der Sammlung von [AcoustID](https://acoustid.org) und schlägt Titel und Interpret vor. Verschickt werden nur ein Fingerabdruck des Klangs und die Länge, nie die Musik. Bei Hörspielen klappt es seltener als bei Liedern. Ab 2027 verlangt AcoustID dafür eine kostenlose Anmeldung.

## Neu im Browser

- Die Web-Version läuft jetzt ohne Herunterladen unter [frehsp.github.io/dudelino](https://frehsp.github.io/dudelino/) und ist dort immer auf dem neuesten Stand.

## Neu unter Linux, Windows und Mac

- Ist eine neue Version da, steht das oben im Fenster. „Jetzt aktualisieren“ lädt sie von GitHub, vergleicht ihre Prüfsumme, installiert sie und startet Dudelino neu. Unter Linux fragt der Computer nach dem Passwort. Solange Dudelino auf die SD-Karte schreibt, wartet das Update. Abschalten: „Auf neue Versionen hinweisen“ in den Einstellungen.
- Auf 0.6.4 selbst geht es noch von Hand: Datei laden und wie beim ersten Mal installieren.

## Behoben

- Mac: Auf kleinen Bildschirmen ragt das Fenster nicht mehr links hinaus, und die Kopfzeile läuft nicht unter die Knöpfe.
- Eine Länge wie 3:60 heißt jetzt 4:00 (Linux).

`firmware-quellen-tng-….tar.gz` ist nur für Entwickler: der Quellcode der Firmware, die in Dudelino steckt (TonUINO TNG und die
verwendeten Bibliotheken, genau die Stände aus `manifest.json`).
