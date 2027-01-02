# Dudelino

Dudelino ist ein Programm für die [TonUINO](https://www.voss.earth/tonuino/)-Box.
Es läuft unter Linux, unter Windows und auf dem Mac. Dazu gibt es eine Web-Version für den Browser.

*Dudelino is a free companion app for the [TonUINO](https://www.voss.earth/tonuino/) music box: it fills the SD card,
writes NFC cards, prints stickers and flashes the firmware. Linux, Windows, macOS and web. The interface is in German.*

![Dudelino unter Linux: links die Ordner der SD-Karte mit ihren Covern, rechts der offene Ordner mit seinen Titeln](docs/bilder/linux-meine-box.webp)

## Herunterladen

| Rechner | Datei | Größe |
|---|---|---|
| **Linux** (Mint 22, Ubuntu 24.04, Debian 13 oder neuer, 64 Bit) | [**Dudelino-Linux.deb**](../../releases/latest/download/Dudelino-Linux.deb) | 21 MB |
| **Fedora** (43 oder neuer, 64 Bit), noch wenig getestet | [**Dudelino-Fedora.rpm**](../../releases/latest/download/Dudelino-Fedora.rpm) | 22 MB |
| **Arch** (64 Bit), noch wenig getestet | [**Dudelino-Arch.pkg.tar.zst**](../../releases/latest/download/Dudelino-Arch.pkg.tar.zst) | 24 MB |
| **Windows** 10 und 11 (64 Bit) | [**Dudelino-Windows.exe**](../../releases/latest/download/Dudelino-Windows.exe) | 26 MB |
| **Mac** (Apple-Chip und Intel) | [**Dudelino-Mac.dmg**](../../releases/latest/download/Dudelino-Mac.dmg) | 77 MB |
| **Browser** (Chrome oder Edge am Computer) | [**frehsp.github.io/dudelino**](https://frehsp.github.io/dudelino/) | ohne Installation |

Die Links führen immer zur neuesten Fassung. Was darin neu ist, steht im [Änderungsverlauf](CHANGELOG.md).
Fehler gern als [Issue](../../issues) melden.

**Linux:** Die Datei doppelt anklicken und „Paket installieren“ wählen, oder im Terminal:

```sh
sudo apt install ./Dudelino-Linux.deb
```

Danach steht Dudelino im Startmenü. Getestet ist es vor allem unter Linux Mint 22.

Unter Fedora und Arch geht es im Terminal. Mit einem echten NFC-Leser ist es dort noch nicht getestet.

```sh
sudo dnf install ./Dudelino-Fedora.rpm         # Fedora
sudo pacman -U ./Dudelino-Arch.pkg.tar.zst     # Arch
sudo systemctl enable --now pcscd.socket       # Arch, nur für einen NFC-Leser am Computer
```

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

### Neue Fassungen

Ab 0.6.17 lädt Dudelino neue Fassungen selbst und installiert sie, wenn das Programm geschlossen wird. Während auf die
SD-Karte geschrieben wird, passiert nichts. In den Einstellungen lässt sich das mit „Neue Versionen automatisch
installieren“ ausschalten, dann steht nur oben im Fenster, dass es etwas Neues gibt.

Installiert wird nur, was mit dem Schlüssel von Dudelino unterschrieben ist. Unter Linux fragt es deshalb nicht nach dem
Passwort. Die Web-Version lädt sich selbst neu, solange keine SD-Karte offen ist.

## Bilder

**Windows 11**

![Dudelino unter Windows 11 mit einem offenen Ordner](docs/bilder/windows-meine-box.webp)

**Mac**

![Dudelino auf dem Mac mit allen Ordnern der SD-Karte](docs/bilder/mac-meine-box.webp)

**Sticker drucken** (Linux)

![Ein Blatt mit Stickern im Aussehen von Kassetten, links die Einstellungen dazu](docs/bilder/linux-sticker.webp)

**Lötplan** (Linux)

![Lötplan für die Classic-Platine mit drei Tasten, NFC-Leser und Lautsprecher](docs/bilder/linux-loetplan.webp)

Die SD-Karte auf den Bildern ist ein Beispiel. Die Rechte an den Covern liegen bei den Verlagen.

## Was Dudelino kann

- **SD-Karte:** Hörspiele, Hörbücher und Musik auf die Karte bringen. Dudelino wandelt in MP3 um,
  gleicht die Lautstärke an, teilt lange Dateien und nummeriert alles so, wie die Box es braucht.
  Musik-CDs lesen die Programme für Linux, Windows und Mac direkt ein.
  Die Karte sichern, prüfen und reparieren.
- **Karten beschreiben:** an der Box oder mit einem NFC-Leser am Computer.
- **Sticker:** Aufkleber für die Karten drucken, mit Cover oder Bild, in vier Arten
  (Kassette, Klassisch, Bildkarte, Vollbild).
- **Werkstatt:** Lötpläne für Classic-Platine, AiO und AiO+ mit vielen Extras,
  Firmware (TonUINO TNG) auf die Box spielen, die Box testen.
- **Entdecken:** Hörtipps aus kostenlosen Angeboten der Sender und Anbieter, zum Reinhören direkt im Programm und zum Laden auf die SD-Karte.

Dudelino arbeitet auf dem eigenen Rechner. Es gibt kein Konto, und es lädt keine Hörspiele,
Bilder oder Karteninhalte irgendwo hoch.

Dudelino ist ein Programm aus der Community und kein offizielles Projekt von TonUINO.

## Selbst bauen

Wie die Pakete entstehen und was in welchem Ordner liegt, steht in [docs/SELBST-BAUEN.md](docs/SELBST-BAUEN.md).

## Mitmachen

Fehler und Ideen gern als [Issue](../../issues). Wer am Code mitarbeiten will, findet alles in [CONTRIBUTING.md](CONTRIBUTING.md).

## Lizenz

Dudelino ist freie Software unter der GNU General Public License, Version 3 oder später (GPL-3.0-or-later),
siehe [LICENSE](LICENSE). Logos, Lötpläne, Schriften und Firmware haben eigene Lizenzen, sie stehen in
[docs/LIZENZEN.md](docs/LIZENZEN.md). Das TonUINO-Logo und die Wortmarke „TonUINO“ gehören Thorsten Voß.
