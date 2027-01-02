# Änderungsverlauf

## 0.6.28

- **Sicherheit:** Die Liste vertrauenswürdiger Zertifikate für „Entdecken“ und die Coversuche ist auf dem neuesten Stand.
- **CDs einlesen (Linux):** Titel mit „&“ oder „<“ im Namen stehen jetzt richtig in der Liste.

## 0.6.27

- **Aufgeräumt:** Der Quellcode ist aufgeräumt, und die Anleitung auf der Startseite ist kürzer.
- **Hilfe:** Unter „Datenschutz“ steht jetzt auch, dass die Linux-Version bei wenigen Treffern Vorschaubilder von YouTube sucht.

## 0.6.26

- **Systemansagen wählen:** Beim Einrichten einer leeren SD-Karte steht zur Wahl, ob die Ansagen für TonUINO TNG, für TonUINO 2.1 oder keine aufgespielt werden. Die Ansagen für 2.1 lädt Dudelino jetzt selbst. Die Web-Version kann das nicht, dort bleibt es bei der ZIP-Datei.
- **Karte ohne SD-Karte einrichten:** „Karte zum Auflegen einrichten“ steht jetzt auf der Startseite. Die Ordnernummer genügt.

## 0.6.25

- **„Entdecken“ ohne die Kinderlieder:** Die 72 einzelnen Lieder aus 0.6.24 sind wieder draußen. Schon geladene Lieder bleiben auf der SD-Karte.

## 0.6.24

- **„Entdecken“:** 72 einzelne Kinderlieder, mit 0.6.25 wieder entfernt.

## 0.6.23

- **Musik-CDs einlesen:** Unter „Titel hinzufügen“ liest „Von einer CD …“ die CD im Laufwerk ein und bringt die Titel auf die SD-Karte. Ein anderes Programm braucht es dafür nicht mehr. Ein Laufwerk mit USB-Kabel geht auch.
- **Album, Titel und Cover** kommen von [MusicBrainz](https://musicbrainz.org). Kennt MusicBrainz die CD nicht, lassen sich die Namen eintippen. Verschickt wird dafür nur, wie viele Titel die CD hat und wo sie beginnen.
- **Mehrere CDs:** Nach dem Einlesen geht das Laufwerk auf, und die nächste CD kann hinein. Alle CDs einer Box kommen in der richtigen Reihenfolge in ein Album.
- **Kratzer:** Schlecht lesbare Stellen versucht Dudelino mehrmals. Was sich nicht lesen lässt, bleibt still, und am Ende steht da, welche Titel es trifft.
- CDs mit Kopierschutz liest Dudelino nicht ein. Die Web-Version kann keine CDs lesen, das erlaubt der Browser nicht.

## 0.6.22

**Neu**

- **SD-Karte testen:** In „SD-Karte prüfen“ schreibt Dudelino Testdateien, lässt die SD-Karte heraus- und wieder einstecken und vergleicht. „Schnell“ findet SD-Karten, die nichts behalten, „Ganz“ auch gefälschte, auf die weniger passt als draufsteht.
- **Box-Logbuch:** Es erkennt nachgebaute MP3-Chips, die Ärger machen, und sagt, was dagegen hilft.
- **Neu aufbauen nach vielen Änderungen:** Wurde auf der SD-Karte viel gelöscht und hinzugefügt, bietet „SD-Karte prüfen“ an, sie neu aufzubauen.
- **Kapitel:** Sieht ein Ordner nach Kapiteln aus und steht auf „Hörspiel“, weist „Karte einrichten“ darauf hin. Die Box würde sonst nur eins davon spielen. Ein Knopf stellt es um.

**Behoben: Karten**

- **Rückgängig:** Nach dem Löschen und „Rückgängig“ konnten Karten, die dazwischen beschrieben wurden, still andere Titel spielen. Dudelino nennt jetzt jede betroffene Karte.
- **Neues Album auf einer alten Nummer:** Wurde ein Ordner am Computer gelöscht, erbt das nächste Album mit dieser Nummer nicht mehr das alte Cover und die alten Karten.
- **„Lücken schließen“ und „In einen Ordner packen“:** Karten „von … bis …“, deren letzter Titel fehlt, behalten nicht mehr die alten Nummern.
- **Kartenleser:** Dudelino nimmt nie mehr den Schacht für Chipkarten und fragt bei mehreren Lesern nach. Fehlermeldungen sagen, warum eine Karte nicht geht.
- **Spezialkarten:** Es gibt Hinweise, wenn sich zwei Einstellungen nicht vertragen oder eine Ansage auf der SD-Karte fehlt.

**Behoben: SD-Karte und Musik**

- **SD-Karte mittendrin gezogen:** Nach einem Abbruch beim Umsortieren oder Verschieben stimmen Reihenfolge und Karten wieder.
- **Ordner in „mp3“:** Landen Albumordner aus Versehen dort, holt „SD-Karte prüfen“ sie heraus. Neue Systemansagen löschen sie nicht mehr.
- **Gründlich prüfen** findet jetzt auch abgeschnittene, halb leere und falsch zusammengesetzte MP3-Dateien.
- **Sicherung zurückspielen** läuft weiter, wenn eine Datei kaputt ist oder fehlt, und nennt sie.
- **Mehrere CDs in einem Ordner** kommen in die richtige Reihenfolge, und Umlaute aus ZIP-Dateien stimmen.
- **Linux:** Die Kontrolle nach dem Kopieren liest wirklich von der SD-Karte, nicht aus dem Arbeitsspeicher.
- **Windows, Mac und Web:** „1,5“ mm beim Einrichten des Druckers wird nicht mehr zu 15. Lötpläne mit Extras erscheinen sofort.

Die Hilfe findet außerdem mehr: Rund 35 neue Suchwörter führen zur passenden Ursache.

## 0.6.21

- **Karten für einzelne Titel:** Bekommen Titel beim Umsortieren, Löschen, Verschieben oder Lückenschließen andere Nummern, zieht die Kartenliste mit. Dudelino nennt danach jede Karte, die neu beschrieben werden muss. Bisher spielte sie still das falsche Lied. „Rückgängig“ stellt auch die Karten wieder her.
- **Nichts wird überschrieben:** Hat ein anderes Programm inzwischen Dateien in einen Ordner kopiert, kommen neue Titel dahinter.
- **Namen bleiben:** Beim Nummerieren und Reparieren der SD-Karte gehen die Namen der Titel nicht mehr verloren. Liegen mehrere Alben in einem Ordner, steht das Album bei jedem Titel.
- **Alte MP3-Dateien aus iTunes:** Titel, Album und Interpret werden jetzt auch dort gelesen, wo sie bisher fehlten.
- **Eigene Bilder als Sticker:** Aus einem Bild namens „3 Haselnüsse“ wird nicht mehr „Haselnüsse“ mit der Nummer 3.
- **Karten beschreiben:** Liest der Kartenleser nach dem Schreiben etwas anderes zurück, zählt die Karte nicht mehr als fertig.
- **Linux:** „Karte einrichten“ und „Viele Karten“ sagen vorher, wenn der Ordner leer ist oder es den Titel nicht gibt. „Ohne Karte“ wählt alle Ordner, für die noch keine Karte beschrieben ist. Die Arbeitskopie fragt, bevor sie Ordner auf der SD-Karte löscht.
- **Mac:** Eine SD-Karte gilt nach dem Aufräumen nicht mehr fälschlich als schreibgeschützt.
- **Windows, Mac und Web:** „Neu aufbauen“ bietet das Laufwerk mit der Sicherung nicht mehr zum Formatieren an.

## 0.6.20

- **Wortkarte mit Cover:** Wer bei einer Wortkarte unter „Anderes Bild …“ ein Cover wählte, sah weiter das alte Piktogramm. Jetzt steht das Cover auf dem Sticker.
- **Zweimal gewechselt:** Beim nächsten „Anderes Bild …“ zeigte die Vorschau manchmal noch das vorher gewählte Bild. Auch das ist behoben.
- **Eigene Sticker ohne SD-Karte:** „Text an der Seite“ ist jetzt auch beim nächsten Öffnen noch da. In der Web-Version, unter Windows und am Mac gilt das auch für Interpret und Länge.
- **„Entdecken“:** Beim Springen in einer Folge bleibt die Seite ruhig stehen. Das betraf Windows, Mac und die Web-Version.

## 0.6.19

- **Von selbst:** Heißen Titel beim Hinzufügen nur „Track 01“, sucht Dudelino sie gleich am Klang. In der Übersicht steht dann, wie viele erkannt sind. Eingetragen wird weiter nur, was angehakt ist.
- **Viel mehr Titel:** Die Liste kennt jetzt rund 3,9 Millionen Titel: Kinderlieder, Hörspiele, Hörbücher, deutsche Musik und bekannte Lieder aus aller Welt.
- **Schneller:** Ein Ordner mit zwölf Titeln ist in etwa drei Sekunden erkannt, vorher waren es rund fünfzehn. Geladen wird dabei nur noch ein Viertel so viel.
- **„Infos neu suchen“** im Menü eines Ordners hört sich die Titel an, wenn in den Dateien nichts Neues steht.

## 0.6.18

- **Am Klang erkennen:** Heißen die Titel nur „Track 01“ oder gar nicht, findet Dudelino heraus, was es ist, und schlägt Namen, Album und Interpret vor. Eingetragen wird nur, was angehakt ist. Das geht im offenen Ordner und beim Hinzufügen neuer Musik.
- **Ohne Anmeldung:** Verglichen wird auf dem eigenen Rechner. Dudelino lädt dafür nur kleine Teile einer Liste mit rund 273.000 Titeln, vor allem Kinderlieder, Hörspiele und Hörbücher. Die Musik selbst wird nicht verschickt.
- **Was nicht in der Liste steht,** bleibt ohne Vorschlag. Eigene Aufnahmen und Selbstgesprochenes gehören dazu.

## 0.6.17

- **Automatische Updates:** Unter Linux, Windows und Mac lädt Dudelino eine neue Fassung im Hintergrund und installiert sie, wenn das Programm geschlossen wird. Wer nicht warten will, klickt auf „Jetzt neu starten“. Während auf die SD-Karte geschrieben wird, passiert nichts.
- **Ausschalten:** In den Einstellungen gibt es dafür „Neue Versionen automatisch installieren“. Ist das aus, steht wie bisher oben im Fenster „Jetzt aktualisieren“.
- **Linux:** Das geht ohne Passwort und jetzt auch unter Fedora und Arch. Installiert wird nur ein Paket, das mit dem Schlüssel von Dudelino unterschrieben ist.
- **Über ein Handy als Hotspot** lädt das Programm nichts von selbst (Linux und Windows).
- **Web-Version:** Sie lädt sich selbst neu, wenn gerade nichts offen ist.

## 0.6.16

- **Meine Box:** Der Streifen mit der Ordnernummer hat jetzt eine Farbe aus dem Cover, wie der Sticker. Bisher ging die Farbe nach der Nummer. Ordner ohne Cover behalten die Farbe der Nummer, und eine selbst gewählte Stickerfarbe gilt weiter auch im Regal.
- **„Entdecken“:** Am Computer lässt sich alles im Programm anhören und direkt auf die SD-Karte laden, auch Folgen, die es nur bei ARD Sounds gibt. Folgen, die ein Sender nicht zum Herunterladen freigibt, stehen nicht mehr in der Liste, und doppelte nur noch einmal. In der Web-Version zeigen kleine Zeichen, was sich laden lässt: OHRKA und SRF gehen dort nur zum Anhören.
- **Reinhören unter Linux:** Die Abspielleiste hat jetzt auch bei Folgen aus dem Internet einen Regler, mit dem man an jede Stelle springen kann. Unter Windows, Mac und im Browser ging das schon.
- **Neue Versionen:** Das Programm fragt jetzt bei jedem Start nach, bisher höchstens einmal in 24 Stunden. Unter „Einstellungen“ gibt es dazu „Jetzt nachsehen“, das auch sagt, wenn die neueste Version schon läuft oder GitHub nicht erreichbar ist.

## 0.6.15

- **Windows:** „Jetzt aktualisieren“ brach auf Rechnern mit ARM-Chip manchmal mit „Failed to kill Dudelino“ ab. Das ist behoben, auch für das Update von einer älteren Version aus.

Linux, Mac und Web waren sonst wie 0.6.14.

## 0.6.14

- **Podcast-Folgen direkt laden:** Folgen anhaken, „Zur Box hinzufügen“, und das Programm lädt sie beim Sender. Bisher ging das nur bei wenigen Quellen.
- **Folgen, die es nur bei ARD Sounds gibt:** „Bei ARD Sounds laden“ öffnet die Seite in einem Fenster des Programms. Dort auf ⋮ und dann auf „Herunterladen“ klicken, die Datei kommt von selbst dazu. Seit 0.6.16 ist das nicht mehr nötig, das Programm lädt sie direkt.
- **Reihenfolge:** Was das Programm selbst lädt, steht in „Entdecken“ oben.
- **Linux:** Die Folgenliste springt beim Anhaken nicht mehr nach oben.
- **Web-Version:** Sie lädt die Folgen von WDR, NDR, MDR, HR, RBB, SR und Deutschlandfunk Kultur selbst. Beim Bayerischen Rundfunk, bei SRF und OHRKA geht das nur in den Programmen für Linux, Windows und Mac.

## 0.6.13

- **Reinhören in „Entdecken“:** Jede Folge hat jetzt einen Abspielknopf. Gibt der Sender die Folge in seinem Podcast frei, läuft sie unten in der Abspielleiste weiter, auch auf anderen Seiten. Bei den übrigen öffnet sich der Player von ARD Sounds im Programm.
- **Player von ARD Sounds:** Er lädt erst nach dem Klick auf den Abspielknopf und bringt die Zählung der ARD mit. Unter Linux braucht er das Paket `gir1.2-webkit-6.0`, das normalerweise mitinstalliert wird. Fehlt es, öffnet sich der Player im Browser.
- **Folgenliste:** Die farbige Zeile bei einem Hörtipp ist weg, alle Folgen sehen gleich aus.
