/** Settings texts of the GTK app for Linux, where its buttons and menus differ from the web app's (options.ts has the rest). */
import { ADMIN_KEYS, ADMIN_KEYS_FIVE } from '../../core/tonuino/adminkeys';
import type { SettingKey, SettingsSection, SettingText } from './options';

export const LINUX_TEXTS: Partial<Record<SettingKey, SettingText>> = {
  findCovers: {
    label: 'Fehlende Cover selbst suchen',
    hint: 'Ordner ohne Bild bekommen das Original-Cover.',
    more: [
      'Zuerst zählt ein Bild in den Dateien des Ordners. Sonst geht der Name des Ordners an iTunes (Apple) und Deezer, wenn nötig an MusicBrainz, und nur, wenn der Name ein Album genau nennt.',
      'Passt ein Cover sicher, kommt es gleich auf die Karte. Sonst bleibt die Wahl unter „Fehlende Cover suchen“. Ein vorhandenes Cover wird nie ersetzt, ein entferntes nicht wieder geholt.',
      'Ausgeschaltet: Cover-Suche nur über „Fehlende Cover suchen“.',
    ],
  },
  profile: {
    label: 'Firmware der Box',
    hint: 'Fragt die Box bei einer neuen Karte zuerst nach dem Ordner, ist es 2.1.',
    more: [
      'Die Firmware ist das Programm auf der Box. TonUINO TNG wird weiterentwickelt. Ältere Boxen laufen oft noch mit TonUINO 2.1.',
      'Sie bestimmt die Wiedergabearten, die Spezialkarten, die Schritte unter „Box einstellen“ und die Systemansagen auf der SD-Karte.',
      'Jede SD-Karte merkt sich ihre Firmware. Die Wahl hier gilt für die eingesteckte Karte und für neue Karten.',
    ],
    help: 'tng-oder-2-1',
  },
  tngRelease: {
    label: 'Version von TonUINO TNG',
    name: 'TNG-Version',
    hint: 'Ab 17.09.2026: Frage nach dem letzten Ordner bei Hörbuch-Karten, Endlos-Karte.',
    more: [
      'TonUINO TNG 3.3.3 gibt es zweimal: vom 25.02.2026 und vom 17.09.2026. Erst die neuere fragt bei Hörbuch-Karten nach dem letzten Ordner. Damit spielt eine Karte bei jedem Auflegen zufällig einen von mehreren Ordnern. Auch die Endlos-Karte kennt erst sie.',
      'Bei „Weiß nicht“ zeigt die Anleitung diese Frage als Schritt, den nur manche Boxen stellen.',
    ],
    help: 'tng-oder-2-1',
  },
  adminAccess: {
    label: 'Admin-Menü öffnen mit',
    name: 'Admin-Menü',
    hint: 'Die Schritte unter „Box einstellen“ richten sich danach.',
    more: [
      `Im Admin-Menü wird die Box eingestellt und Karten neu angelernt. Normal öffnet es sich, wenn ${ADMIN_KEYS} gleichzeitig gedrückt bleiben, bis die Box spricht. Mit 5 Tasten und TonUINO TNG geht auch ${ADMIN_KEYS_FIVE}. Bei TonUINO 2.1 die Tasten nach etwa einer Sekunde loslassen, dann spricht die Box.`,
      'Das Menü lässt sich an der Box schützen: mit Admin-Karte oder mit einer PIN aus vier Tastendrücken. TonUINO 2.1 kennt außerdem eine Rechenaufgabe. Die Wahl hier passt die Schritte unter „Box einstellen“ an.',
    ],
    help: 'box-einstellen',
  },
  rememberBoxes: {
    label: 'Boxen auf diesem Gerät merken',
    hint: '„Meine Box“ zeigt dann auch ohne SD-Karte Nummern, Namen und Cover.',
    more: [
      'Gemerkt werden Ordnernummern, Namen von Ordnern und Titeln, Interpreten, wie jede Karte spielt, die weiteren Karten und kleine Cover. Die Dateien selbst nicht.',
      'Steckt die Karte wieder, wird das Gemerkte auf den neuen Stand gebracht. Ohne Karte ist alles nur zum Ansehen. Karten einrichten und Sticker drucken geht trotzdem.',
      'Alles bleibt auf diesem Gerät. Nichts davon geht ins Internet. „Vergessen“ löscht eine gemerkte Box wieder.',
    ],
    help: 'datenschutz',
  },
  normalizeLoudness: {
    label: 'Gleiche Lautstärke',
    hint: '', // Sagt nur, was der Name schon sagt.
    more: [
      'Manche Hörspiele sind viel leiser aufgenommen als Lieder. Dann wird die Box laut gedreht, und beim nächsten Lied erschrecken alle.',
      'Beim Hinzufügen wird jedes Album gemessen und an einen gemeinsamen Wert angeglichen. Innerhalb des Albums bleibt alles, wie es war: Leise Stellen bleiben leise.',
      'MP3-Dateien ändern sich dabei in kleinen Stufen ohne Qualitätsverlust und nie bis zum Übersteuern. Neu umgewandelt werden sie nur mit „Leise MP3s lauter machen“. Titel, die schon auf der Karte sind: auf der Seite des Ordners im Menü „Lautstärke anpassen …“. Dort geht auch ein Ordner mit Absicht leiser, etwa für die Nacht.',
    ],
    help: 'lautstaerke',
  },
  bitrateKbps: {
    label: 'Qualität beim Umwandeln',
    hint: 'Für Hörspiele reicht „kleiner“, für Lieder „besser“.',
    more: [
      'Downloads aus dem Netz sind meist schon verkleinert. Mehr als „am besten“ (192 kbit/s) bringt bei ihnen nichts.',
      'Umgewandelt werden vor allem Dateien, die keine MP3s sind, zum Beispiel M4A, FLAC oder WAV. MP3-Dateien nur, wenn sie beschädigt oder zusammengesetzt sind oder ein leises Album sonst nicht laut genug würde.',
      'Die Zahl sagt, wie viele Daten pro Sekunde gespeichert werden. Mehr klingt besser, braucht aber mehr Platz: Eine Stunde braucht mit 96 kbit/s etwa 43 MB, mit 192 kbit/s etwa 86 MB.',
      'Stereo-Aufnahmen bekommen immer mindestens 112 kbit/s, sonst gingen hohe Töne verloren. Nur Mono-Aufnahmen werden mit 96 kbit/s noch kleiner.',
    ],
    help: 'dateiformate',
  },
  cardMethod: {
    label: 'Karten meistens einrichten',
    name: 'Karte einrichten',
    hint: '', // Sagt nur, was der Name schon sagt.
    more: [
      'QR-Code fürs Handy: Ein Android-Handy mit NFC und der App „TonUINO NFC Tools“ schreibt die Karten.',
      'Ein NFC-Leser am USB, z. B. der ACR122U, schreibt viele Karten am schnellsten. Boxen mit ESP32 bekommen die Karte über WLAN.',
    ],
    help: 'vier-wege',
  },
  boxAddress: {
    label: 'Adresse der WLAN-Box',
    hint: 'Für „WLAN an die Box“. Steht im Router, das Gerät heißt meist „tonuino“.',
    more: [
      'Boxen mit ESP32 und TonUINO TNG haben eine eigene kleine Webseite. Darüber kommen neue Karten an die Box. Box und Computer müssen im selben WLAN sein.',
      'Die Adresse ist eine Zahlenfolge wie 192.168.178.40 oder ein Name wie tonuino.fritz.box. Ohne eingerichtetes WLAN öffnet die Box ihr eigenes Netz „TonUINO“. Darin ist die Adresse 192.168.4.1.',
    ],
    help: 'wlan',
  },
  joinTracks: {
    label: 'Titel zusammenfügen',
    hint: 'Mehrere Titel eines Ordners zu einem, zum Beispiel alle Kapitel einer Folge.',
    more: [
      'Hat jede Folge viele Kapitel, passt zusammengefügt jede Folge als ein Titel in einen Ordner. Eine Karte „Einzel“ spielt dann genau eine Folge, „Hörspiel“ eine ganze Folge statt eines Kapitels. Und die 99 Ordner der Box reichen länger.',
      'MP3-Dateien im gleichen Format werden ohne Umwandeln aneinandergehängt. Sonst werden sie zusammen neu umgewandelt, mit der „Qualität beim Umwandeln“.',
      'Der neue Titel steht an der Stelle des ersten. Die anderen werden erst gelöscht, wenn der neue fertig auf der Karte ist. Die Titel danach rücken nach vorn.',
    ],
    help: 'titel-zusammenfuegen',
  },
  stickerBacks: {
    label: 'Sticker-Rückseite mit Titelliste',
    name: 'Sticker-Rückseite',
    hint: 'Für beidseitiges Drucken: Titelliste oder QR-Code auf der Rückseite.',
    more: [
      'Unter „Sticker drucken“ steht dann bei „Papier“ die Rückseite: die Titelliste mit Nummern und Namen, zu lange Namen gekürzt, oder ein QR-Code mit der Liste fürs Handy.',
      'Auf jeden Bogen folgt ein Bogen mit den Rückseiten, spiegelverkehrt. Beidseitig gedruckt und an der langen Kante gewendet, liegt jede Rückseite genau hinter ihrem Sticker. Das passt zu Papier oder Fotopapier zum Ausschneiden. Bei Etikettenbögen landet die Rückseite auf dem Trägerpapier.',
    ],
    help: 'sticker-rueckseite',
  },
  announceTitles: {
    label: 'Titelansagen',
    hint: 'Vor jedem Titel sagt eine Stimme seinen Namen. Für Kinder, die noch nicht lesen.',
    more: [
      'Auf der Seite eines Ordners steht dann im Menü „Titelansagen hinzufügen …“, und beim Hinzufügen lassen sich die Titel gleich ansagen. Die Ansage steckt am Anfang der MP3-Datei. Das geht mit jeder Box, ohne andere Firmware.',
      'Es spricht die Stimme des Computers: unter Linux espeak-ng, espeak oder pico2wave. Keine Stimme wird heruntergeladen, nichts geht ins Internet.',
      'Der Titel selbst wird nicht umgewandelt. „Titelansagen entfernen“ schneidet die Ansage wieder ab.',
    ],
    help: 'titelansagen',
  },
  recordAudio: {
    label: 'Selbst aufnehmen',
    hint: 'Eigene Titel mit dem Mikrofon, zum Beispiel Oma liest eine Geschichte.',
    more: [
      'Auf der Seite eines Ordners steht dann im Menü „Aufnehmen …“.',
      'Die Aufnahme kommt wie eine Datei auf die SD-Karte, als MP3 und mit angeglichener Lautstärke. Bis dahin bleibt sie auf dem Computer.',
    ],
    help: 'selbst-aufnehmen',
  },
  theme: {
    label: 'Darstellung',
    hint: '', // Sagt nur, was der Name schon sagt.
    more: [
      '„Automatisch“ folgt dem Computer zwischen hell und dunkel, zum Beispiel am Abend.',
      'Die Vorschau der Sticker bleibt immer weiß wie das Papier.',
    ],
  },
};

export const LINUX_SECTIONS: SettingsSection[] = [
  { id: 'aussehen', title: 'Aussehen', intro: '', keys: ['theme', 'doneSound', 'findCovers'] },
  { id: 'box', title: 'Box', intro: '', keys: ['profile', 'advancedModes', 'rememberBoxes'] },
  { id: 'hinzufuegen', title: 'Titel hinzufügen', intro: '', keys: ['normalizeLoudness', 'boostQuietMp3', 'splitMinutes'] },
  { id: 'dateien', title: 'Dateien auf der SD-Karte', intro: '', keys: ['pureNumbers', 'stripTags'] },
  { id: 'karten', title: 'Karte einrichten', intro: '', keys: ['cardMethod', 'boxAddress'] },
  // Words for tinkerers, folded away from what parents set. SettingsPage shows it closed.
  { id: 'bastler', title: 'Werkstatt', intro: '', keys: ['tngRelease', 'adminAccess', 'bitrateKbps'] },
  { id: 'zusatzfunktionen', title: 'Zusatzfunktionen', intro: '', keys: ['joinTracks', 'monoSpeech', 'episodePlanner', 'stickerBacks', 'announceTitles', 'recordAudio'] },
];
