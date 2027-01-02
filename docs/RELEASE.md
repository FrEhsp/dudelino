0.6.28 schließt eine Sicherheitslücke und behebt einen Fehler beim Einlesen von CDs.

## Welche Datei?

| Rechner | Datei |
|---|---|
| Linux (Mint 22, Ubuntu 24.04, Debian 13 oder neuer, 64 Bit) | [Dudelino-Linux.deb](https://github.com/FrEhsp/dudelino/releases/download/v0.6.28/Dudelino-Linux.deb) |
| Fedora (43 oder neuer, 64 Bit) | [Dudelino-Fedora.rpm](https://github.com/FrEhsp/dudelino/releases/download/v0.6.28/Dudelino-Fedora.rpm) |
| Arch (64 Bit) | [Dudelino-Arch.pkg.tar.zst](https://github.com/FrEhsp/dudelino/releases/download/v0.6.28/Dudelino-Arch.pkg.tar.zst) |
| Windows 10 und 11 (64 Bit) | [Dudelino-Windows.exe](https://github.com/FrEhsp/dudelino/releases/download/v0.6.28/Dudelino-Windows.exe) |
| Mac (Apple-Chip und Intel) | [Dudelino-Mac.dmg](https://github.com/FrEhsp/dudelino/releases/download/v0.6.28/Dudelino-Mac.dmg) |
| Browser (Chrome oder Edge am Computer) | [frehsp.github.io/dudelino](https://frehsp.github.io/dudelino/) |
| Web-Version für den eigenen Webserver | [Dudelino-Web.zip](https://github.com/FrEhsp/dudelino/releases/download/v0.6.28/Dudelino-Web.zip) |

Wie man die Dateien installiert und was Windows und macOS beim ersten Start fragen, steht in der
[Anleitung](https://github.com/FrEhsp/dudelino#herunterladen). Fehler gern als [Issue](https://github.com/FrEhsp/dudelino/issues) melden.

## Neu in 0.6.28

- **Sicherheit:** Die Liste vertrauenswürdiger Zertifikate für „Entdecken“ und die Coversuche ist auf dem neuesten Stand.
- **CDs einlesen (Linux):** Titel mit „&“ oder „<“ im Namen stehen jetzt richtig in der Liste.

## Von einer älteren Version auf 0.6.28

- Unter Linux (deb), Windows und Mac steht ab 0.6.4 ein Hinweis oben im Fenster. Einmal noch auf „Jetzt aktualisieren“ klicken, danach geht es von selbst. Die Web-Version ist schon auf dem neuen Stand.
- Unter Fedora und Arch und von einer noch älteren Version aus: Datei laden und wie beim ersten Mal installieren.

`firmware-quellen-tng-….tar.gz` ist nur für Entwickler: der Quellcode der Firmware, die in Dudelino steckt (TonUINO TNG und die
verwendeten Bibliotheken, genau die Stände aus `manifest.json`).

Alle früheren Änderungen stehen im [Änderungsverlauf](https://github.com/FrEhsp/dudelino/blob/main/CHANGELOG.md).
