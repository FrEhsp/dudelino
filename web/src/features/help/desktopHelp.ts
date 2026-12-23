/**
 * The help as the desktop app for Windows and macOS (`__DESK__`) shows it.
 * topics.ts is written for the web app and names the desktop app as the
 * other one ("Das geht in Chrome, Edge und der Desktop-App"). Inside the
 * desktop app such a sentence is confusing at best, so this layer leaves out
 * the pages and parts that are only about browsers or Linux and rewrites the
 * sentences that compare the two. The web app never runs through it.
 *
 * Every rule must still find its text: tests/help/desktopHelp.test.ts fails
 * when a sentence in topics.ts changed and its rule went stale.
 */

import type { HelpBlock, HelpSection, HelpTopic } from './topics';

/** Pages that only make sense in a browser. */
export const DROPPED_SECTIONS: readonly string[] = ['paket', 'browser'];

/** Where links and guessed ids of the dropped pages lead instead. */
export const DESK_ALIASES: Readonly<Record<string, string>> = {
  paket: 'album-hinzufuegen',
  browser: 'app',
  'browser-kann-das-nicht': 'app',
  'linux-installieren': 'installieren',
  'nfc-linux': 'vier-wege',
};

/** Parts folded away under "Mehr", by their title: from there up to the next part. */
export const DROPPED_PARTS: readonly string[] = [
  'In Firefox und Safari',
  'Unter Linux',
  'Unter Linux kommt es immer wieder',
  'NFC-Leser unter Linux einrichten',
];

/** Whole blocks and list items, by how they begin. */
export const DROPPED_TEXTS: readonly string[] = [
  '**Browser:** USB geht nur',
  '„SD-Karte einlesen …“ und die SD-Karte wählen. Fragt der Browser',
  '**Unter Linux:** Gehört die SD-Karte',
  'Unter Linux: Programm „Laufwerke“ öffnen',
  '**Linux:** Im Programm „Laufwerke“',
  '**Linux: Die App startet nicht',
  'In der Web-App am Mac diesen Befehl',
  'in der Web-App der Zugriff auf die letzten fünf',
  'in Firefox und Safari die Dateien, die auf ein Paket warten',
];

/** Sentences that read differently inside the desktop app: [as in topics.ts, instead]. */
export const REWRITES: readonly (readonly [string, string])[] = [
  ['In Chrome, Edge und der Desktop-App zeigt das [SD-Karte prüfen]', 'Das zeigt [SD-Karte prüfen]'],
  [' In Firefox und Safari ist die Reihenfolge auf der SD-Karte nicht zu sehen. Dann hilft:', ' Hilft das nicht:'],
  [' In Firefox und Safari ist die Reihenfolge auf der SD-Karte nicht zu sehen.', ''],
  ['In Chrome, Edge und der Desktop-App wird das nach dem Übertragen', 'Das wird nach dem Übertragen'],
  ['Die Desktop-App meldet auch exFAT', 'Es meldet auch exFAT'],
  [' In Firefox und Safari heißt der Knopf „Herunterladen und ins Paket legen“, die Ansagen kommen [ins Paket](#/hilfe/paket).', ''],
  ['Unter [Meine Box](#/) „SD-Karte öffnen …“ und das Laufwerk der SD-Karte selbst wählen. Ändern von Dateien erlauben. Die Desktop-App findet die SD-Karte von selbst.', '[Meine Box](#/) findet die SD-Karte von selbst. Stecken mehrere im Computer: „SD-Karte öffnen …“ und die richtige wählen.'],
  [' In Firefox und Safari heißt der Knopf „Ins Paket für die SD-Karte“: [Ein Paket auf die SD-Karte bringen](#/hilfe/paket).', ''],
  ['In Firefox und Safari, Titel anhängen', 'Titel anhängen'],
  ['Die Desktop-App zeigt Format und Größe.', 'Die App zeigt Format und Größe.'],
  [', unter Linux in „Laufwerke“ den Typ „FAT“', ''],
  [' Die Web-App sieht das Format nicht und rät nur. Zeigt der Computer FAT32: Warnung mit „Ist FAT32“ ausblenden.', ''],
  [' Das geht in Chrome, Edge und der Desktop-App.', ''],
  ['Die App prüft, ob sie leer ist, in der Desktop-App auch, ob sie mit FAT32 formatiert ist.', 'Die App prüft, ob sie leer und mit FAT32 formatiert ist.'],
  ['In der Desktop-App „Auswerfen“. In der Web-App das Auswerfen-Symbol des Computers, unter Windows „Hardware sicher entfernen“.', 'Erst in [Meine Box](#/) „Auswerfen“.'],
  ['Die Desktop-App räumt das alles', 'Die App räumt das alles'],
  [' ist am schnellsten. Nur in der Desktop-App.', ' ist am schnellsten.'],
  [' Mit Chrome, Edge, Firefox ab Version 151 oder der Desktop-App.', ''],
  ['für Boxen mit ESP32 und TNG. Nur in der Desktop-App.', 'für Boxen mit ESP32 und TNG.'],
  [' (Chrome, Edge, Desktop-App).', '.'],
  ['USB-Kabel, das Daten überträgt, und Chrome, Edge, Firefox ab Version 151 oder die Desktop-App.', 'USB-Kabel nehmen, das Daten überträgt.'],
  ['oder ein zweiter Tab belegen den Anschluss', 'oder ein anderes Programm belegen den Anschluss'],
  ['Was die App kann, Browser oder Desktop-App, was auf dem Gerät bleibt', 'Was die App kann, was auf dem Gerät bleibt'],
  [' In Firefox und Safari erst nach „SD-Karte prüfen“ für das Paket.', ''],
  ['unter Windows die Sprachausgabe von Windows, unter Linux espeak-ng, espeak oder pico2wave. Fehlt sie: unter Linux zum Beispiel das Paket „espeak-ng“ installieren, unter Windows unter', 'unter Windows die Sprachausgabe von Windows, am Mac die Stimme aus den Systemeinstellungen. Fehlt sie unter Windows: unter'],
  [' Das geht nur in der Desktop-App: Der Browser kann eine Stimme nicht in eine Datei sprechen lassen.', ''],
  [' Aufnehmen geht in der Desktop-App, in der Android-App und in Chrome und Edge. In der Android-App ist es immer eingeschaltet. Fragt der Browser oder das Handy nach dem Mikrofon: erlauben.', ' Fragt der Computer nach dem Mikrofon: erlauben.'],
  ['was unter Windows, Linux und Android hilft', 'was unter Windows, am Mac und unter Android hilft'],
  ['Die Desktop-App nennt ihnen ihren Namen', 'Die App nennt ihnen ihren Namen'],
  ['schickt der Browser beim Reinhören auch die Cookies dieses Anbieters mit: Wer dort angemeldet ist, kann erkannt werden.', 'kommen beim Reinhören auch Cookies dieses Anbieters mit.'],
  ['Die Web-App selbst lädt der Browser beim Öffnen von ihrer Webseite, die Lizenztexte erst beim Ansehen. Damit sie auch ohne Internet aufgeht, behält der Browser sie gespeichert. Solange sie offen ist, fragt er etwa einmal in der Stunde bei ihrer Webseite nach, ob es eine neue Version gibt. Schriften', 'Schriften'],
  ['Mit Boxen über WLAN spricht die Desktop-App nur im Heimnetz.', 'Mit Boxen über WLAN spricht sie nur im Heimnetz.'],
  ['Die Desktop-App sucht ', 'Die App sucht '],
  ['höchstens 30 Tage im Speicher des Browsers, zusammen höchstens 2\u00a0GB. Löscht der Browser seine Daten, sind sie früher weg.', 'höchstens 30 Tage auf dem Computer, zusammen höchstens 2\u00a0GB.'],
];

/** Depends on the kind of build, so the test does not insist on them. */
export const OPTIONAL_REWRITES: readonly (readonly [string, string])[] = [
  ['In der Desktop-App schaut die App nach', 'Die App schaut nach'],
  ['15\u00a0Minuten lang in den Download-Ordner.', '15\u00a0Minuten lang in den Ordner „Downloads“.'],
];

/** What a part of the app is for ("Über Dudelino"), without the words for the other kind of app. */
export function deskUse(use: string): string {
  return use
    .replace('mit der Desktop-App', 'mit dem Computer')
    .replace('der Web-Version', 'der Oberfläche')
    .replace(' in der Web-App', '')
    .replace('der Desktop-App', 'der App');
}

/** One text of the help as the desktop app says it. */
export function deskText(text: string): string {
  for (const [from, to] of REWRITES) text = text.replaceAll(from, to);
  for (const [from, to] of OPTIONAL_REWRITES) text = text.replaceAll(from, to);
  return text;
}

const dropped = (text: string) => DROPPED_TEXTS.some((t) => text.startsWith(t)) || /^Unter Linux bauen zwei Programme/.test(text);

function deskBlocks(blocks: readonly HelpBlock[]): HelpBlock[] {
  const out: HelpBlock[] = [];
  let skip = false;
  for (const b of blocks) {
    if (b.kind === 'mehr') skip = DROPPED_PARTS.includes(b.title);
    if (skip) continue;
    if ('items' in b) out.push({ ...b, items: b.items.filter((i) => !dropped(i)).map(deskText) });
    else if ('text' in b) {
      if (!dropped(b.text)) out.push({ ...b, text: deskText(b.text) });
    } else if (b.kind === 'mehr') out.push({ ...b, title: deskText(b.title) });
    else out.push(b);
  }
  return out;
}

const deskSection = (s: HelpSection): HelpSection => ({ ...s, summary: s.summary && deskText(s.summary), blocks: deskBlocks(s.blocks) });

/** The topics for the desktop app; ids, order and forum threads stay as they are. */
export function deskTopics(topics: readonly HelpTopic[]): HelpTopic[] {
  return topics.map((t) => ({ ...t, summary: deskText(t.summary), sections: t.sections.filter((s) => !DROPPED_SECTIONS.includes(s.id)).map(deskSection) }));
}
