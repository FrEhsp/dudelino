import type { PackageMode } from './package';

/**
 * Step-by-step instructions for bringing a Paket onto the card, for each
 * system, without a terminal where the system's own tools do it right:
 * Windows and Linux unpack with the file manager straight onto the card
 * ("Alle extrahieren", "Entpacken nach …"), in archive order. The Mac keeps
 * one command: the Finder leaves "._" files on a FAT card that the box
 * counts as tracks.
 */

export type GuideOs = 'windows' | 'macos' | 'linux' | 'chromebook';

export interface GuideStep {
  kind: 'wait' | 'verify-package' | 'format' | 'delete' | 'open' | 'extract' | 'note' | 'check' | 'eject';
  text: string;
  /** A command to copy. */
  command?: string;
  /** Other commands that do the same, shown right below. */
  altCommands?: { label: string; command: string }[];
  /** Help folded away under "Klappt das nicht?". */
  troubleshoot?: { text: string; command?: string }[];
  warnings?: string[];
}

export interface GuideInput {
  os: GuideOs;
  mode: PackageMode;
  /** The card had nothing on it before. */
  fresh: boolean;
  zipName: string;
  /** Name of the card as the system shows it (Mac: in the Finder). */
  cardLabel: string;
  deleteFirst: string[];
  /** Hidden files to delete by hand ("01/._001.mp3"), see WritePlan. */
  deleteJunk?: string[];
  /** An earlier Paket was thrown away: only the newest one may go onto the card. */
  replacesOlder?: boolean;
  /** A Paket the app did not make for this card: its folders may not be on the card at all. */
  foreign?: boolean;
  /** The Paket's files (PackageManifest.files): a folder made only of new files loses nothing when deleted first. */
  files?: readonly { path: string; isNew: boolean }[];
}

/** For POSIX shells: single quotes, a quote inside becomes '\''. */
export function shQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * Unpacks with ditto in archive order and without the "._" files macOS
 * would put on a FAT card, then cleans up what is left of them. The tilde
 * stays outside the quotes so the shell expands it.
 */
export function macExtractCommand(zipName: string, cardLabel: string): string {
  const card = shQuote(`/Volumes/${cardLabel}`);
  return `ditto -x -k --norsrc --noextattr --noqtn --noacl ~/Downloads/${shQuote(zipName)} ${card} && dot_clean -m ${card}`;
}

export function defaultGuideOs(os: 'linux' | 'windows' | 'macos' | 'other'): GuideOs {
  return os === 'other' ? 'windows' : os;
}

/** "05", "05 und mp3", "05, 07 und mp3". */
export function namesList(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}`;
}

/** "Paket prüfen": says which file to pick, and that the next steps follow. */
function verifyStep(zipName: string): GuideStep {
  return {
    kind: 'verify-package',
    text: `„Paket prüfen“ und im Download-Ordner „${zipName}“ wählen.`,
  };
}
const KEEP_OTHERS = 'Nichts löschen, was nicht in der Liste steht.';
const ZIP_ON_COMPUTER = 'Das Paket muss auf dem Computer liegen (meist in „Downloads“), nicht auf der SD-Karte.';
const FORMAT_LATE = 'Beim Formatieren wird alles auf der SD-Karte gelöscht. Erst nach dem Prüfen des Pakets formatieren.';
const ELSEWHERE = 'Der Befehl sucht das Paket im Ordner „Downloads“. Liegt es woanders: „Klappt das nicht?“.';

/** The Mac command looks in Downloads: for a Paket picked from elsewhere, say where the other way is. */
function elsewhereWarning(foreign: boolean | undefined): { warnings?: string[] } {
  return foreign ? { warnings: [ELSEWHERE] } : {};
}

function deleteText(names: readonly string[], foreign?: boolean): string {
  if (names.length === 1) return `den Ordner ${names[0]}${foreign ? ', falls es ihn gibt' : ''}`;
  return `diese Ordner${foreign ? ', falls es sie gibt' : ''}: ${namesList(names)}`;
}

const SHOW_HIDDEN: Record<'windows' | 'macos' | 'linux', string> = {
  windows: 'Sichtbar im Explorer über „Anzeigen“ › „Ausgeblendete Elemente“ (Windows 10: „Ansicht“, Haken bei „Ausgeblendete Elemente“).',
  macos: 'Sichtbar im Finder mit ⌘, Umschalt und Punkt zugleich.',
  linux: 'Sichtbar im Dateimanager mit Strg+H. Löschen mit Umschalt+Entf.',
};

/** Hidden files the app cleaned up in its copy: deleted on the card by hand, no folder comes new for them. */
function junkStep(os: 'windows' | 'macos' | 'linux', paths: readonly string[]): GuideStep {
  const what = paths.length === 1 ? `die versteckte Datei ${paths[0]}` : `diese versteckten Dateien: ${namesList(paths)}`;
  return { kind: 'delete', text: `Auf der SD-Karte ${what} löschen. ${SHOW_HIDDEN[os]}`, warnings: [KEEP_OTHERS] };
}

/** Systems with their own tool for formatting a card. */
export type FormatOs = Exclude<GuideOs, 'chromebook'>;

const FORMAT: Record<FormatOs, { text: string; notes: string[] }> = {
  windows: {
    text: 'Rechtsklick auf die SD-Karte im Explorer, dann „Formatieren …“. Dateisystem „FAT32“, Größe der Zuordnungseinheit „32 Kilobytes“, Volumebezeichnung „TONUINO“. Haken bei „Schnellformatierung“ weg (dauert länger, prüft gründlich). „Starten“.',
    notes: ['Ohne „FAT32“ zur Wahl ist die SD-Karte größer als 32 GB.'],
  },
  macos: {
    text: '„Festplattendienstprogramm“ öffnen (⌘ + Leertaste). „Darstellung“ > „Alle Geräte einblenden“, links die SD-Karte wählen (das Gerät, nicht nur das Volume), „Löschen“. Name „TONUINO“, Format „MS-DOS-Dateisystem (FAT)“, Schema „Master Boot Record“.',
    notes: [],
  },
  linux: {
    text: '„Laufwerke“ öffnen, SD-Karte wählen, dann „Partition formatieren …“, Name „TONUINO“, Typ FAT („Zur Verwendung mit allen Systemen und Geräten“).',
    notes: [],
  },
};

/**
 * Formatting the card with the system's own tool: FAT32, 32 KB clusters
 * where the tool lets you choose, no quick format. Used by the Paket guide
 * and by "Karte neu aufbauen" (src/features/box/RebuildDialog.tsx);
 * `warnings` come before the system's own notes.
 */
export function formatStep(os: FormatOs, warnings: string[] = []): GuideStep {
  return { kind: 'format', text: FORMAT[os].text, warnings: [...warnings, ...FORMAT[os].notes] };
}

/**
 * Folders deleted before unpacking whose tracks are only on the card until
 * then: the Paket brings them again, so it must be whole before they go.
 * Without the Paket's files every deleted folder counts.
 */
export function riskyDeletes(i: Pick<GuideInput, 'deleteFirst' | 'files'>): string[] {
  if (!i.files) return [...i.deleteFirst];
  return i.deleteFirst.filter((f) => i.files!.some((x) => !x.isNew && x.path.toLowerCase().startsWith(`${f.toLowerCase()}/`)));
}

/** Whether the guide asks to check the downloaded Paket first: before formatting, or before deleting tracks only the card has. */
export function needsPackageCheck(i: Pick<GuideInput, 'mode' | 'deleteFirst' | 'files'>): boolean {
  return i.mode === 'full' || riskyDeletes(i).length > 0;
}

/**
 * Opening the Paket, one click a step: the download arrow of the browser
 * leads to it wherever the download folder is; a Paket from elsewhere is
 * opened where it lies. `opens` names the window that comes up.
 */
function openZip(i: GuideInput, opens: string): GuideStep[] {
  if (i.foreign) return [{ kind: 'open', text: `Doppelklick auf „${i.zipName}“. ${opens}` }];
  return [
    { kind: 'open', text: 'Im Browser oben rechts auf den Download-Pfeil klicken.' },
    { kind: 'open', text: `Auf „${i.zipName}“ klicken. ${opens}` },
  ];
}

export function guideSteps(i: GuideInput): GuideStep[] {
  if (i.os === 'chromebook') {
    return [{ kind: 'note', text: 'In Chrome geht es direkt auf die SD-Karte, ohne Paket.' }];
  }
  const full = i.mode === 'full';
  const deletes = !full && i.deleteFirst.length > 0;
  const junk = !full && i.deleteJunk?.length ? i.deleteJunk : null;
  const steps: GuideStep[] = [];
  if (i.replacesOlder) {
    steps.push({ kind: 'note', text: `Nur das neueste Paket nehmen, „${i.zipName}“.` });
  }
  const gate = () => {
    if (needsPackageCheck(i)) steps.push(verifyStep(i.zipName));
  };

  if (i.os === 'windows') {
    gate();
    const card = i.cardLabel && i.cardLabel !== 'SD-Karte' ? i.cardLabel : 'TONUINO';
    if (full) steps.push(formatStep('windows', [ZIP_ON_COMPUTER, FORMAT_LATE]));
    if (deletes) {
      steps.push({
        kind: 'delete',
        text: `Im Explorer die SD-Karte öffnen (zum Beispiel „${card} (E:)“) und dort ${deleteText(i.deleteFirst, i.foreign)} löschen.`,
        warnings: [KEEP_OTHERS],
      });
    }
    if (junk) steps.push(junkStep('windows', junk));
    steps.push(
      ...openZip(i, 'Ein Explorer-Fenster geht auf.'),
      { kind: 'extract', text: 'Oben auf „Alle extrahieren“ klicken.' },
      {
        kind: 'extract',
        text: '„Durchsuchen …“, links die SD-Karte wählen, „Ordner auswählen“.',
        troubleshoot: [{ text: 'Steht im Feld hinter dem Buchstaben der SD-Karte noch ein Ordnername, zum Beispiel „E:\\TonUINO-Paket-…“? Den Ordnernamen löschen, nur „E:\\“ stehen lassen.' }],
      },
      { kind: 'extract', text: '„Extrahieren“ klicken. Bei vorhandenen Dateien: „Dateien im Ziel ersetzen“.' },
      { kind: 'eject', text: 'Rechtsklick auf die SD-Karte im Explorer, dann „Auswerfen“.' },
    );
    return steps;
  }

  if (i.os === 'macos') {
    steps.push({ kind: 'note', text: 'Am Mac geht es in Chrome ohne Paket direkt auf die SD-Karte.' });
    steps.push({
      kind: 'note',
      text: 'Nur bei Safari: Liegt in „Downloads“ statt der ZIP-Datei ein Ordner „TonUINO-Paket-…“? Dann hat Safari das Paket schon ausgepackt. Dann den Ordner löschen und die ZIP-Datei aus dem Papierkorb zurückholen (Rechtsklick, „Zurücklegen“).',
    });
    gate();
    if (full) steps.push(formatStep('macos', [ZIP_ON_COMPUTER, FORMAT_LATE]));
    if (deletes) {
      steps.push({
        kind: 'delete',
        text: `Im Finder die SD-Karte öffnen, ${
          i.deleteFirst.length === 1
            ? `den Ordner ${i.deleteFirst[0]} in den Papierkorb legen${i.foreign ? ', falls es ihn gibt' : ''}`
            : `diese Ordner in den Papierkorb legen${i.foreign ? ', falls es sie gibt' : ''}: ${namesList(i.deleteFirst)}`
        }. Danach den Papierkorb leeren, solange die SD-Karte steckt.`,
        warnings: [KEEP_OTHERS],
      });
    }
    if (junk) steps.push(junkStep('macos', junk));
    steps.push(
      { kind: 'open', text: '„Terminal“ öffnen: ⌘ und Leertaste, „Terminal“ eingeben, Enter.' },
      {
        kind: 'extract',
        text: 'Diesen Befehl kopieren, im Terminal einfügen (⌘V), Enter:',
        command: macExtractCommand(i.zipName, i.cardLabel),
        troubleshoot: [
          {
            text: 'Diesen Anfang ins Terminal tippen (mit Leerzeichen am Ende), dann das Paket und die SD-Karte vom Schreibtisch ins Fenster ziehen, Enter:',
            command: 'ditto -x -k --norsrc --noextattr --noqtn --noacl ',
          },
          { text: 'Danach genauso diesen Anfang, dann die SD-Karte ins Fenster ziehen und Enter drücken:', command: 'dot_clean -m ' },
          {
            text: 'Steht da „Operation not permitted“? Dann in den Systemeinstellungen unter Datenschutz & Sicherheit „Terminal“ den Zugriff auf Downloads und Wechseldatenträger erlauben.',
          },
        ],
        ...elsewhereWarning(i.foreign),
      },
      { kind: 'note', text: 'Fragt der Mac nach dem Zugriff für „Terminal“: „OK“ oder „Erlauben“.' },
      { kind: 'extract', text: 'Warten, bis im Terminal eine neue Zeile erscheint.' },
      { kind: 'eject', text: 'Im Finder auf den Pfeil neben dem Namen der SD-Karte.' },
    );
    return steps;
  }

  // Linux
  gate();
  if (full) steps.push(formatStep('linux', [ZIP_ON_COMPUTER, FORMAT_LATE]));
  if (deletes) {
    steps.push({
      kind: 'delete',
      text: `SD-Karte im Dateimanager öffnen und ${
        i.deleteFirst.length === 1
          ? `den Ordner ${i.deleteFirst[0]}${i.foreign ? ', falls es ihn gibt,' : ''} mit Umschalt+Entf (sonst landet er im Papierkorb auf der SD-Karte)`
          : `diese Ordner${i.foreign ? ', falls es sie gibt,' : ''} mit Umschalt+Entf (sonst landen sie im Papierkorb auf der SD-Karte): ${namesList(i.deleteFirst)}`
      } löschen.`,
      warnings: [KEEP_OTHERS],
    });
  }
  if (junk) steps.push(junkStep('linux', junk));
  const folder = i.zipName.replace(/\.zip$/i, '');
  steps.push(
    ...openZip(i, 'Die Archivverwaltung geht auf.'),
    {
      kind: 'extract',
      text: 'Oben auf „Entpacken“ klicken.',
      troubleshoot: [{ text: `Keine Archivverwaltung? Im Dateimanager Rechtsklick auf „${i.zipName}“, „Entpacken nach …“.` }],
    },
    {
      kind: 'extract',
      text: 'Links die SD-Karte wählen, unten „Entpacken“.',
      troubleshoot: [{ text: `Liegt danach ein Ordner „${folder}“ auf der SD-Karte? Seinen Inhalt auf die SD-Karte ziehen, den leeren Ordner löschen.` }],
    },
    { kind: 'extract', text: 'Bei vorhandenen Dateien: „Alle ersetzen“.' },
    { kind: 'eject', text: 'SD-Karte im Dateimanager auswerfen (Symbol neben der SD-Karte).' },
  );
  return steps;
}
