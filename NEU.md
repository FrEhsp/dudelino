0.6.5 kommt wieder ganz ohne Anmeldung aus.

> [!WARNING]
> **Windows und Mac sind noch nicht richtig getestet.** Dort liefen bisher nur automatische Prüfungen, noch nie mit einer echten
> SD-Karte, einem NFC-Leser, einem Drucker oder einer Box am USB-Kabel. Vor dem ersten Schreiben bitte die SD-Karte sichern.
> Fehler gern als [Issue](https://github.com/FrEhsp/dudelino/issues) melden.

## Welche Datei?

| Rechner | Datei |
|---|---|
| Linux (Mint 22, Ubuntu 24.04, Debian 13 oder neuer, 64 Bit) | [Dudelino-Linux.deb](https://github.com/FrEhsp/dudelino/releases/download/v0.6.5/Dudelino-Linux.deb) |
| Windows 10 und 11 (64 Bit) | [Dudelino-Windows.exe](https://github.com/FrEhsp/dudelino/releases/download/v0.6.5/Dudelino-Windows.exe) |
| Mac (Apple-Chip und Intel) | [Dudelino-Mac.dmg](https://github.com/FrEhsp/dudelino/releases/download/v0.6.5/Dudelino-Mac.dmg) |
| Browser (Chrome oder Edge am Computer) | [frehsp.github.io/dudelino](https://frehsp.github.io/dudelino/) |
| Web-Version für den eigenen Webserver | [Dudelino-Web.zip](https://github.com/FrEhsp/dudelino/releases/download/v0.6.5/Dudelino-Web.zip) |

Wie man die Dateien installiert und was Windows und macOS beim ersten Start fragen, steht in der
[Anleitung](https://github.com/FrEhsp/dudelino#herunterladen).

## Entfernt

- „Am Klang erkennen“ ist wieder weg. Der Dienst dahinter (AcoustID) verlangt ab 1. Januar 2027 von jedem ein eigenes Konto. Titelnamen kommen weiter aus der Suche nach dem Album bei iTunes und MusicBrainz, ohne Konto.

## Behoben

- Windows: „Jetzt aktualisieren“ konnte mit „Failed to kill Dudelino“ stehen bleiben, vor allem auf Rechnern mit ARM-Prozessor.
- Mac: Nach „Jetzt aktualisieren“ ging Dudelino manchmal nicht von selbst wieder auf.

## Von 0.6.4 auf 0.6.5

- Unter Linux, Windows und Mac steht der Hinweis oben im Fenster, „Jetzt aktualisieren“ erledigt den Rest. Die Web-Version ist von selbst auf dem neuen Stand.
- Von einer älteren Version aus: Datei laden und wie beim ersten Mal installieren.

`firmware-quellen-tng-….tar.gz` ist nur für Entwickler: der Quellcode der Firmware, die in Dudelino steckt (TonUINO TNG und die
verwendeten Bibliotheken, genau die Stände aus `manifest.json`).
