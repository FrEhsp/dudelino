/**
 * What the settings page shows: the choices of every setting and a short
 * explanation in plain German. The texts describe what the code that reads
 * a setting really does (add/process.ts, tonuino/sd.ts, cards/*), so change
 * them together. Plain data and functions, so tests can check that every
 * setting has a control, an explanation and a working help link.
 */
import type { CardMethod, Settings } from '../../app/state';
import { ADMIN_KEYS, ADMIN_KEYS_FIVE } from '../../core/tonuino/adminkeys';
import type { AdminAccess, TngRelease } from '../../core/tonuino/boxguide';
import type { FirmwareProfile } from '../../core/tonuino/card';
import { normalizeBoxAddress } from '../../core/tonuino/esp32';

export type SettingKey = keyof Settings;

export interface Choice<T> {
  value: T;
  label: string;
  /** Short name for the summary before a reset, when `label` does not read well alone. */
  short?: string;
  /** One line under a big choice. */
  text?: string;
  /** Only in the desktop program for Windows and Linux. */
  desktopOnly?: boolean;
}

export interface SettingText {
  /** Label of the control. */
  label: string;
  /** Short name for lists, when the label is a question or half a sentence. */
  name?: string;
  /** One line under the control. */
  hint: string;
  /** "Mehr erfahren": short paragraphs. */
  more: string[];
  /** Help section with more background, as in #/hilfe/<id>. */
  help?: string;
}

export const THEMES: Choice<Settings['theme']>[] = [
  { value: 'auto', label: 'Automatisch' },
  { value: 'light', label: 'Hell' },
  { value: 'dark', label: 'Dunkel' },
];

export const PROFILES: Choice<FirmwareProfile>[] = [
  { value: 'tng', label: 'TonUINO TNG' },
  { value: 'classic21', label: 'TonUINO 2.1' },
];

/**
 * Phrased to follow "Das Admin-Menü öffnet sich mit", as in the guide at the
 * box. The page offers only those of adminAccessFor(profile): the sum to
 * solve exists in TonUINO 2.1 only.
 */
export const ADMIN_ACCESS: Choice<AdminAccess>[] = [
  { value: 'buttons', label: 'den Tasten', short: 'Tasten' },
  { value: 'card', label: 'der Admin-Karte', short: 'Admin-Karte' },
  { value: 'pin', label: 'einer PIN', short: 'PIN' },
  { value: 'calc', label: 'einer Rechenaufgabe', short: 'Rechenaufgabe' },
];

/** TNG 3.3.3 came out twice; only the release of 17.09.2026 asks Hörbuch cards for a last folder and knows the Endlos card. */
export const TNG_RELEASES: Choice<TngRelease>[] = [
  { value: 'older', label: 'vor 17.09.2026' },
  { value: 'newer', label: 'ab 17.09.2026 oder 3.4.0' },
  { value: 'unknown', label: 'Weiß nicht' },
];

/** The releases as words in the sentence "Das TNG der Box ist …" (Einstellungen and the guide at the box). */
export const TNG_RELEASE_WORDS: Record<TngRelease, string> = { older: 'älter als das vom 17.09.2026', newer: 'vom 17.09.2026 oder neuer', unknown: 'unbekannt' };

/** The quality in words first, the number small behind it (audit 0.4 #22): parents read „normal“, not „128 kbit/s“. */
export const BITRATES: (Choice<Settings['bitrateKbps']> & { word: string })[] = [
  { value: 96, word: 'kleiner', label: '96\u00a0kbit/s' },
  { value: 128, word: 'normal', label: '128\u00a0kbit/s' },
  { value: 160, word: 'besser', label: '160\u00a0kbit/s' },
  { value: 192, word: 'am besten', label: '192\u00a0kbit/s' },
];

/** Same choices as the split box on the add page, so its list always contains the default. */
export const SPLIT_MINUTES = [3, 5, 8, 10, 15, 20, 30] as const;

/** Same names and texts as the choice on the cards page. */
export const CARD_METHODS: Choice<CardMethod>[] = [
  { value: 'box', label: 'An der Box', text: 'Schritt für Schritt mit den Tasten der Box. Ohne Zubehör.' },
  { value: 'qr', label: 'QR-Code fürs Handy', text: 'Android-Handy mit NFC und der App „TonUINO NFC Tools“.' },
  { value: 'reader', label: 'Mit dem NFC-Leser', text: 'NFC-Leser am USB, z. B. ACR122U. Am schnellsten bei vielen Karten.', desktopOnly: true },
  { value: 'wifi', label: 'WLAN an die Box', text: 'Für Boxen mit ESP32.', desktopOnly: true },
];

/** The Android app writes cards with the device's own NFC ('reader' there is the phone or tablet, device.ts handheldWord). */
export function phoneCardMethod(device: 'Handy' | 'Tablet' = 'Handy'): Choice<CardMethod> & { text: string } {
  return { value: 'reader', label: `Mit diesem ${device}`, text: `Das ${device} schreibt die Karte selbst.` };
}

/**
 * The ways to write cards in this app. The Android app (Platform.mobile)
 * writes with the phone itself, first, and has no QR code for another phone.
 */
export function cardMethodsFor(mobile: boolean, device: 'Handy' | 'Tablet' = 'Handy'): Choice<CardMethod>[] {
  return mobile ? [phoneCardMethod(device), ...CARD_METHODS.filter((m) => m.value === 'box' || m.value === 'wifi')] : CARD_METHODS;
}

export const DESKTOP_ONLY = 'Nur in der Desktop-App für Windows und Linux';

export const SETTING_TEXTS: Record<SettingKey, SettingText> = {
  theme: {
    label: 'Darstellung',
    hint: '', // Sagt nur, was der Name schon sagt (Audit 0.4.95: zu viele graue Sätze).
    more: [
      '„Automatisch“ folgt dem Computer zwischen hell und dunkel, zum Beispiel am Abend.',
      'Die Vorschau der Sticker bleibt immer weiß wie das Papier.',
    ],
  },
  doneSound: {
    label: 'Töne',
    hint: 'Ein kurzes Pling, wenn die SD-Karte fertig ist.',
    more: [
      'Das Pling kommt, wenn Titel auf der Karte sind, wenn eine Karte neu aufgebaut oder kopiert ist und wenn die Ansagen drauf sind. Bei Stickern, Firmware, Reparaturen, Umbenennen, Speichern und Fehlern bleibt es still.',
      'Dazu zwei leise Klopfer: ein „Klack“, wenn der NFC-Leser eine Karte fertig beschrieben hat, und zwei Klopfer, wenn in „Box testen“ alles angekommen ist.',
      'Mit SD-Karte kommt der Ton der Box selbst (bei TonUINO TNG die Datei 0262.mp3 im Ordner advert). Er wird nur gelesen und nirgends gespeichert. Fehlt er, kommt ein kurzer Zweiklang.',
    ],
  },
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
  advancedModes: {
    label: 'Spiele und Spezialmodi zeigen',
    hint: 'Quiz, Memory, Teekesselchen und mehr. Nur TonUINO TNG.',
    more: [
      'Die Spiele gehen nur mit einer Firmware, die sie enthält. Quiz und Memory stecken in der fertigen Firmware „5 Tasten mit allen Extras“, die es nicht für Arduino Nano oder AiO gibt. Teekesselchen und Bluetooth brauchen eine selbst gebaute Firmware, Bluetooth auch ein Bluetooth-Modul.',
      'Quiz und Teekesselchen brauchen außerdem einen besonders vorbereiteten Ordner. Darum sind diese Arten normal ausgeblendet.',
      'Eingeschaltet stehen sie bei jedem Ordner unter „So spielt die Karte“. Nutzt ein Ordner schon so eine Art, steht sie auch ohne den Schalter da.',
    ],
    help: 'wiedergabearten',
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
    hint: '', // Sagt nur, was der Name schon sagt (Audit 0.4.95: zu viele graue Sätze).
    more: [
      'Manche Hörspiele sind viel leiser aufgenommen als Lieder. Dann wird die Box laut gedreht, und beim nächsten Lied erschrecken alle.',
      'Beim Hinzufügen wird jedes Album gemessen und an einen gemeinsamen Wert angeglichen. Innerhalb des Albums bleibt alles, wie es war: Leise Stellen bleiben leise.',
      'MP3-Dateien ändern sich dabei in kleinen Stufen ohne Qualitätsverlust und nie bis zum Übersteuern. Neu umgewandelt werden sie nur mit „Leise MP3-Dateien lauter machen“. Titel, die schon auf der Karte sind: auf der Seite des Ordners im Menü „Lautstärke anpassen …“. Dort geht auch ein Ordner mit Absicht leiser, etwa für die Nacht.',
    ],
    help: 'lautstaerke',
  },
  boostQuietMp3: {
    label: 'Leise MP3-Dateien lauter machen',
    hint: '', // Sagt nur, was der Name schon sagt (Audit 0.4.95: zu viele graue Sätze).
    more: [
      'Manche MP3-Alben sind leise aufgenommen, haben aber einzelne sehr laute Stellen. Ohne Umwandeln geht es nur so weit hoch, dass diese Stellen nicht übersteuern. Dann bleibt das Album leiser als die anderen.',
      'Eingeschaltet werden die MP3-Dateien so eines Albums neu umgewandelt und um bis zu 12 dB angehoben. Laute Stellen werden etwas gedämpft. Das dauert länger, und ein wenig Klangqualität geht verloren.',
      'Nur mit „Gleiche Lautstärke“ und nur, wenn ein Album sonst um 3 dB oder mehr zu leise bliebe. Ausgeschaltet steht nach dem Übertragen, welches Album leiser geblieben ist.',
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
  splitMinutes: {
    label: 'Länge der Teile',
    hint: 'Für lange Hörbücher, geteilt an Sprechpausen.',
    more: [
      'Die Box merkt sich nur den Titel, nicht die Minute. Kürzere Titel helfen beim Weiterhören.',
      'Dateien über 20 Minuten werden beim Hinzufügen geteilt: an Kapiteln, wenn es welche gibt, sonst an einer Sprechpause nahe der gewählten Länge. Kein Wort wird zerschnitten.',
      'Beim Hinzufügen lässt sich die Länge für jedes Album ändern oder das Teilen abschalten.',
    ],
    help: 'lange-dateien',
  },
  pureNumbers: {
    label: 'Nur Nummern als Dateinamen',
    hint: '„001.mp3“ statt „001_Der_Hund.mp3“.',
    more: [
      'Die Box findet einen Titel nur über die Nummer am Anfang seines Namens. Text danach ist nur für den Computer.',
      'Manche nachgebauten MP3-Player spielen aber nur Dateien mit reinen Nummern. Die Namen der Titel bleiben trotzdem erhalten, in einer eigenen Datei auf der Karte.',
      'Gilt für neue Titel und beim Neu-Nummerieren. Systemansagen heißen immer nur nach ihrer Nummer, zum Beispiel 0300.mp3, weil manche MP3-Player sie sonst nicht finden, etwa auf der AiO-Platine oder im LKP-Player.',
    ],
    help: 'dateinamen',
  },
  stripTags: {
    label: 'Bilder und Zusatzinfos aus MP3s entfernen',
    hint: 'Große Bilder in den Dateien bringen manche MP3-Player ins Stolpern.',
    more: [
      'MP3-Dateien tragen oft Zusatzinfos mit, die Tags: Titel, Interpret und manchmal ein großes Cover-Bild. Die Box braucht davon nichts.',
      'Eingeschaltet bleibt beim Kopieren nur ein kleiner Eintrag mit Titel, Interpret und Album. Am Ton ändert sich nichts. Das Cover für die Sticker bleibt erhalten.',
      'Umgewandelte Dateien bekommen immer nur den kleinen Eintrag.',
    ],
    help: 'dateinamen',
  },
  cardMethod: {
    label: 'Karten meistens einrichten',
    name: 'Karte einrichten',
    hint: '', // Sagt nur, was der Name schon sagt (Audit 0.4.95: zu viele graue Sätze).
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
  monoSpeech: {
    label: 'Hörspiele in Mono speichern (halb so groß)',
    name: 'Hörspiele in Mono',
    hint: 'Umgewandelte Hörspiele und Hörbücher in Mono, mit halb so vielen Daten.',
    more: [
      'Bei Sprache ist an der Box kein Unterschied zu hören, sie hat meist nur einen Lautsprecher. Bei 128 kbit/s braucht eine Stunde dann etwa 29 MB statt 58 MB.',
      'Gilt für Alben, die unter „Titel hinzufügen“ Hörspiel oder Hörbuch sind, und nur für Dateien, die umgewandelt werden, zum Beispiel M4A oder FLAC. MP3-Dateien werden kopiert wie bisher. Lieder bleiben in Stereo.',
    ],
    help: 'mono-speichern',
  },
  episodePlanner: {
    label: 'Mehr als 99 Alben: Folgen in einem Ordner',
    name: 'Mehr als 99 Alben',
    hint: 'Mehrere Alben in einem Ordner, jedes mit eigener Karte „von Titel … bis …“.',
    more: [
      'Eine Box spielt höchstens 99 Ordner. Für eine große Sammlung kommen darum mehrere Folgen hintereinander in einen Ordner. Die Karte einer Folge spielt nur deren Titel, zum Beispiel Titel 15 bis 28.',
      'Beim Hinzufügen kommen neue Alben hinten an einen Ordner. Die Titel darin behalten ihre Nummern, so bleiben fertige Karten richtig. Jede Folge bekommt eine eigene Karte und einen eigenen Sticker.',
      'Ein Ordner fasst höchstens 255 Titel. Mehr spielt die Box nicht ab. Ein fast voller Ordner wird rechtzeitig gemeldet.',
    ],
    help: 'mehr-als-99',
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
      'Der Titel selbst wird nicht umgewandelt. „Titelansagen entfernen“ schneidet die Ansage wieder ab. Bilder in den Dateien fallen dabei weg, das Cover für die Sticker bleibt.',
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
};

export interface SettingsSection {
  id: string;
  title: string;
  intro: string;
  keys: SettingKey[];
}

/** The order on the page. Every setting appears exactly once. */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'aussehen', title: 'Aussehen', intro: '', keys: ['theme', 'doneSound', 'findCovers'] },
  { id: 'box', title: 'Box', intro: '', keys: ['profile', 'advancedModes', 'rememberBoxes'] },
  { id: 'hinzufuegen', title: 'Titel hinzufügen', intro: '', keys: ['normalizeLoudness', 'boostQuietMp3', 'splitMinutes'] },
  { id: 'dateien', title: 'Dateien auf der SD-Karte', intro: '', keys: ['pureNumbers', 'stripTags'] },
  { id: 'karten', title: 'Karte einrichten', intro: '', keys: ['cardMethod', 'boxAddress'] },
  // Words for tinkerers, folded away from what parents set (audit 0.4 #22). SettingsPage shows it closed.
  { id: 'bastler', title: 'Werkstatt', intro: '', keys: ['tngRelease', 'adminAccess', 'bitrateKbps'] },
  { id: 'zusatzfunktionen', title: 'Zusatzfunktionen', intro: '', keys: ['joinTracks', 'monoSpeech', 'episodePlanner', 'stickerBacks', 'announceTitles', 'recordAudio'] },
];

/* ------------------------------------------------------------------ box address */

export type AddressCheck = { ok: true; value: string } | { ok: false; message: string };

/**
 * Checks what someone typed as the address of a Wi-Fi box. Empty is fine
 * (no Wi-Fi box). The stored value stays as typed, like on the cards page;
 * normalizeBoxAddress turns it into a URL when it is used.
 *
 * Digits and dots only are an IP address, and URL parsers fill in what is
 * missing: "192.168.178" becomes 192.168.0.178, "040" is read as an octal
 * number (32). normalizeBoxAddress lets both through, so the most common
 * typo, a missing last number, would only show up later as a box that does
 * not answer, or as another device that does.
 */
export function checkBoxAddress(input: string): AddressCheck {
  const value = input.trim();
  if (!value) return { ok: true, value: '' };
  const base = normalizeBoxAddress(value);
  if (!base) return { ok: false, message: 'Keine gültige Adresse. Beispiel: 192.168.178.40 oder tonuino.fritz.box.' };
  const [, host, port] = /^http:\/\/([^:]+)(?::(\d+))?$/.exec(base) ?? [];
  if (port && Number(port) > 65535) return { ok: false, message: 'Die Zahl nach dem Doppelpunkt ist zu groß. Meist ist sie gar nicht nötig.' };
  if (host && /^[\d.]+$/.test(host)) {
    const numbers = host.split('.');
    if (numbers.length !== 4 || numbers.includes('')) return { ok: false, message: 'Eine IP-Adresse hat vier Zahlen mit Punkten dazwischen, zum Beispiel 192.168.178.40.' };
    if (numbers.some((n) => Number(n) > 255)) return { ok: false, message: 'Jede Zahl einer IP-Adresse geht nur bis 255, zum Beispiel 192.168.178.40.' };
    if (numbers.some((n) => n.length > 1 && n.startsWith('0'))) return { ok: false, message: 'Ohne Nullen am Anfang einer Zahl, also 192.168.1.40 statt 192.168.001.040.' };
  }
  return { ok: true, value };
}

/* ------------------------------------------------------------------ values in words */

function choiceName<T>(choices: Choice<T>[], value: T): string {
  const c = choices.find((x) => x.value === value);
  return c ? (c.short ?? c.label) : String(value);
}

/** A setting's value in words, e.g. for the list before a reset. */
export function formatSettingValue<K extends SettingKey>(key: K, value: Settings[K]): string {
  switch (key) {
    case 'theme':
      return choiceName(THEMES, value as Settings['theme']);
    case 'profile':
      return choiceName(PROFILES, value as FirmwareProfile);
    case 'adminAccess':
      return choiceName(ADMIN_ACCESS, value as AdminAccess);
    case 'tngRelease':
      return choiceName(TNG_RELEASES, value as TngRelease);
    case 'bitrateKbps':
      return `${value}\u00a0kbit/s`;
    case 'splitMinutes':
      return `${value}\u00a0Minuten`;
    case 'cardMethod':
      return value === 'usb' ? 'Über USB an die Box' : choiceName(CARD_METHODS, value as CardMethod);
    case 'boxAddress':
      return String(value).trim() || 'keine';
    default:
      return value ? 'An' : 'Aus';
  }
}

export interface SettingChange {
  key: SettingKey;
  label: string;
  from: string;
  to: string;
}

/** Settings that differ from `defaults`, in page order, with both values in words. */
export function changedSettings(current: Settings, defaults: Readonly<Settings>): SettingChange[] {
  const out: SettingChange[] = [];
  for (const section of SETTINGS_SECTIONS) {
    for (const key of section.keys) {
      const now = current[key];
      const then = defaults[key];
      const same = key === 'boxAddress' ? String(now).trim() === String(then).trim() : now === then;
      if (same) continue;
      const text = SETTING_TEXTS[key];
      out.push({ key, label: text.name ?? text.label, from: formatSettingValue(key, now), to: formatSettingValue(key, then) });
    }
  }
  return out;
}
