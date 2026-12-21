import { formatBytes } from '../../app/format';
import type { Catalog } from '../../core/tonuino/catalog';
import { namesList, shQuote } from '../../core/tonuino/guide';
import { folderName, parseFolderNumber, parseTempDir } from '../../core/tonuino/sd';
import type { CheckFinding } from '../../core/tonuino/verify';
import type { TopChange, WritePlan } from '../../core/tonuino/writeplan';
import type { SnapshotProblem } from '../../platform/snapshot';

/**
 * The words of the Paket mode (Firefox, Safari): what waits for the card,
 * what the check found, what a reading of the card brought. Plain
 * functions, so they can be tested without a page.
 */

/** "14:32" */
export function timeOfDay(ms: number): string {
  return new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** When a Paket was downloaded: "um 14:32" today, else "am 5.10. um 14:32". */
export function atText(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  if (sameDay(d, new Date(now))) return `um ${timeOfDay(ms)}`;
  return `am ${d.getDate()}.${d.getMonth() + 1}. um ${timeOfDay(ms)}`;
}

/** "Das Paket von 14:32", or "vom 5.10." when it is older than today. */
export function fromText(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  if (sameDay(d, new Date(now))) return `von ${timeOfDay(ms)}`;
  return `vom ${d.getDate()}.${d.getMonth() + 1}.`;
}

/** "3 Änderungen warten auf die Karte", or shorter for the sidebar. */
export function waitingText(n: number, short = false): string {
  const what = n === 1 ? '1 Änderung wartet' : `${n.toLocaleString('de-DE')} Änderungen warten`;
  return short ? what : `${what} auf die SD-Karte`;
}

function changeVerb(c: TopChange): string {
  return c.kind === 'add' ? 'Neu' : c.kind === 'replace' ? 'Ersetzt' : 'Weg';
}

function changeLine(c: TopChange, catalog: Catalog | null, detailed: boolean): string {
  const verb = changeVerb(c);
  if (c.folder) {
    const name = folderName(c.folder);
    const title = detailed && c.kind !== 'remove' ? catalog?.folders[name]?.title : undefined;
    // A folder without a name of its own is called "Ordner 05" in the catalog: say it once.
    const own = title && title !== `Ordner ${name}` ? title : undefined;
    return `${verb}: Ordner ${name}${own ? ` · ${own}` : ''}`;
  }
  if (parseTempDir(c.name) !== undefined) return `${verb}: Hilfsordner der App`;
  if (c.system) return `${verb}: Ordner ${c.name}`;
  return `${verb}: „${c.name}“`;
}

/** Asked before the card is read again while changes wait. */
export function rereadText(n: number): string {
  if (n === 1) return '1 Änderung ist noch nicht auf der SD-Karte. Beim neuen Einlesen geht sie verloren.';
  if (n > 1) return `${n.toLocaleString('de-DE')} Änderungen sind noch nicht auf der SD-Karte. Beim neuen Einlesen gehen sie verloren.`;
  return 'Beim neuen Einlesen gehen Änderungen verloren, die noch nicht auf der SD-Karte sind.';
}

/** The app's own files in a Paket: names, pictures and stickers. */
export const APP_FILES_TEXT = 'Namen, Bilder und Sticker';

/**
 * What a Paket brings, one line each: "Neu: Ordner 07 · Die Olchis",
 * "Systemansagen (mp3 und advert)", "Namen, Bilder und Sticker der App". `detailed`
 * adds titles and names; without it the lines stay short (banner).
 */
export function changeLines(plan: WritePlan, catalog: Catalog | null, detailed: boolean): string[] {
  const lines: string[] = [];
  const sounds = plan.changes.filter((c) => c.system && c.kind !== 'remove');
  for (const c of plan.changes) {
    if (c.system && c.kind !== 'remove') {
      if (c !== sounds[0]) continue;
      lines.push(detailed ? `Systemansagen (${namesList(sounds.map((x) => x.name))})` : 'Systemansagen');
      continue;
    }
    lines.push(changeLine(c, catalog, detailed));
  }
  if (plan.appFiles.length) lines.push(detailed ? `${APP_FILES_TEXT} der App` : APP_FILES_TEXT);
  if (plan.deleteJunk.length) lines.push(detailed ? `${hiddenFilesText(plan.deleteJunk.length)} von Hand löschen` : 'Versteckte Dateien löschen');
  return [...new Set(lines)];
}

/** "1 versteckte Datei", "3 versteckte Dateien". */
export function hiddenFilesText(n: number): string {
  return n === 1 ? '1 versteckte Datei' : `${n.toLocaleString('de-DE')} versteckte Dateien`;
}

/** At most `max` lines; the rest as "und 3 mehr" (detailed) or "und mehr". */
export function firstLines(lines: string[], max: number, detailed: boolean): string[] {
  if (lines.length <= max) return lines;
  const rest = lines.length - max;
  return [...lines.slice(0, max), detailed ? `und ${rest} mehr` : 'und mehr'];
}

/** "Ordner 05 und mp3" for what is deleted on the card first. */
export function foldersText(names: readonly string[]): string {
  return `Ordner ${namesList(names)}`;
}

export const REASON_TEXT: Record<WritePlan['reasons'][number], string> = {
  'junk-in-folders': 'Auf der SD-Karte liegen versteckte Dateien, die die Box durcheinanderbringen.',
  'temp-folders': 'Auf der SD-Karte liegt noch ein Hilfsordner von einer abgebrochenen Übertragung.',
  'many-replacements': 'Es ändern sich viele Ordner auf einmal.',
};

/** Above this size the dialog says how much room the download needs. */
export const SAY_SPACE_FROM = 1024 ** 3;

export function spaceText(bytes: number): string {
  return `Nötig auf dem Computer: ${formatBytes(bytes)} freier Platz.`;
}

/** Files a card for the box cannot hold (FAT32: at most 4 GB each). */
export function tooBigText(paths: readonly string[]): string {
  const what =
    paths.length === 1 ? `${example(paths)} ist größer als 4 GB.` : `${paths.length.toLocaleString('de-DE')} Dateien sind größer als 4 GB, zum Beispiel ${example(paths)}.`;
  return `${what} So große Dateien passen nicht auf eine SD-Karte für die Box.`;
}

export const OVER_CARD_TEXT =
  'Das Paket ist größer als 32 GB. Größere SD-Karten liest die Box nicht.';

/** Folders the app knows but did not find when it read the card, before the card is formatted. */
export function unreadText(names: readonly string[]): string {
  const one = names.length === 1;
  return `${one ? `Ordner ${names[0]}` : `Die Ordner ${namesList(names)}`} beim Einlesen nicht gefunden. Nach dem Formatieren ${one ? 'fehlt er' : 'fehlen sie'}.`;
}

/** What a reading of the card brought instead of a card. */
export function problemText(p: SnapshotProblem, source: 'chooser' | 'drop'): string {
  switch (p.kind) {
    case 'not-a-folder':
      return source === 'drop'
        ? 'Einzelne Dateien statt der ganzen SD-Karte.'
        : 'Keine Ordnerauswahl. Nötig ist die SD-Karte selbst.';
    case 'several-items':
      return 'Mehrere Dinge statt nur der SD-Karte.';
    case 'read-failed':
      return `Die SD-Karte ließ sich nicht ganz lesen${p.path ? ` (bei „${p.path}“)` : ''}. Vielleicht ist die SD-Karte beschädigt.`;
    case 'empty':
      return 'Die SD-Karte sieht leer aus.';
  }
}

export function pickedSubfolderText(name: string): string {
  return `Gewählt ist der Ordner „${name}“, nicht die ganze SD-Karte.`;
}

export const LOOKS_EMPTY_TEXT = 'Die SD-Karte sieht leer aus.';

export interface FindingText {
  text: string;
  /** A command to copy (Mac). */
  command?: string;
  /** Only worth knowing: the box works anyway. */
  warning?: boolean;
}

const example = (paths: readonly string[]) => `„${paths[0]}“`;

/** What a "Karte prüfen" finding means, and what to do about it. */
export function findingText(f: CheckFinding, cardLabel: string): FindingText {
  switch (f.kind) {
    case 'picked-subfolder':
      return { text: pickedSubfolderText(f.name) };
    case 'nested':
      return {
        text: `Die Dateien sind in einem eigenen Ordner „${f.folder}“ gelandet statt direkt auf der SD-Karte. Diesen Ordner löschen und das Paket direkt auf die SD-Karte entpacken.`,
      };
    case 'not-a-card':
      return { text: 'Das sieht nicht nach der SD-Karte aus (Laufwerk zum Beispiel „TONUINO“).' };
    case 'nothing-arrived':
      return { text: 'Auf der SD-Karte ist noch nichts aus dem Paket.' };
    case 'missing':
      return {
        text:
          f.paths.length === 1
            ? `Es fehlt noch eine Datei: ${example(f.paths)}. SD-Karte voll? Sonst das Paket noch einmal entpacken.`
            : `Es fehlen noch ${f.paths.length.toLocaleString('de-DE')} Dateien, zum Beispiel ${example(f.paths)}. SD-Karte voll? Sonst das Paket noch einmal entpacken.`,
      };
    case 'incomplete':
      return {
        text:
          f.paths.length === 1
            ? `Die Datei ${example(f.paths)} ist nicht vollständig.`
            : `${f.paths.length.toLocaleString('de-DE')} Dateien sind nicht vollständig, zum Beispiel ${example(f.paths)}.`,
      };
    case 'outdated':
      return {
        text:
          f.paths.length === 1
            ? `Die Datei ${example(f.paths)} auf der SD-Karte ist nicht die aus dem Paket.`
            : `${f.paths.length.toLocaleString('de-DE')} Dateien auf der SD-Karte sind nicht die aus dem Paket, zum Beispiel ${example(f.paths)}.`,
      };
    case 'leftovers':
      if (f.added) {
        return {
          text: `In Ordner ${f.folder} lagen schon vor dem Entpacken Dateien (zum Beispiel ${example(f.paths)}), vielleicht aus einem anderen Paket.`,
        };
      }
      return {
        text: `In Ordner ${f.folder} liegen noch alte Dateien (zum Beispiel ${example(f.paths)}).`,
      };
    case 'not-deleted': {
      const folders = f.names.every((n) => parseFolderNumber(n) !== null || /^(mp3|advert)$/i.test(n));
      if (folders) {
        return {
          text:
            f.names.length === 1
              ? `Der Ordner ${f.names[0]} sollte weg sein, ist aber noch auf der SD-Karte.`
              : `Die Ordner ${namesList(f.names)} sollten weg sein, sind aber noch auf der SD-Karte.`,
        };
      }
      const names = namesList(f.names.map((n) => `„${n}“`));
      return { text: `${names} ${f.names.length === 1 ? 'sollte weg sein, ist aber' : 'sollten weg sein, sind aber'} noch auf der SD-Karte.` };
    }
    case 'appledouble':
      return {
        text: 'Auf der SD-Karte liegen versteckte Mac-Dateien („._“). Sie bringen die Box durcheinander. Entfernen im Terminal:',
        command: `dot_clean -m ${shQuote(`/Volumes/${cardLabel}`)}`,
      };
    case 'package-on-card':
      return { text: `Das Paket selbst („${f.name}“) liegt auch auf der SD-Karte.` };
    case 'not-formatted':
      return {
        text: `Auf der SD-Karte liegen noch Dinge, die nicht im Paket sind: ${namesList(f.names.slice(0, 5).map((n) => `„${n}“`))}${f.names.length > 5 ? ' und mehr' : ''}. Wurde die SD-Karte vorher formatiert?`,
        warning: true,
      };
  }
}

/** Files whose content differs from the Paket (gründlich prüfen). */
export function crcMismatchText(paths: readonly string[]): string {
  return paths.length === 1
    ? `Die Datei ${example(paths)} ist auf der SD-Karte anders als im Paket. Die SD-Karte könnte kaputt sein.`
    : `${paths.length.toLocaleString('de-DE')} Dateien sind auf der SD-Karte anders als im Paket, zum Beispiel ${example(paths)}. Die SD-Karte könnte kaputt sein.`;
}

export function decodeFailedText(paths: readonly string[]): string {
  return paths.length === 1
    ? `${example(paths)} lässt sich nicht abspielen.`
    : `${paths.length.toLocaleString('de-DE')} Titel lassen sich nicht abspielen, zum Beispiel ${example(paths)}.`;
}

export const CHECK_OK_TEXT = 'Alles ist richtig auf der SD-Karte.';

/** The answer to "Paket prüfen" (is the downloaded file the whole Paket?). */
export function packageCheckText(r: { ok: true } | { ok: false; reason: 'not-finished' | 'not-zip' | 'other-package' }, expected: string): string {
  if (r.ok) return 'Das Paket ist vollständig.';
  switch (r.reason) {
    case 'not-finished':
      return 'Das Paket ist noch nicht fertig heruntergeladen.';
    case 'not-zip':
      return `Keine ZIP-Datei. Gesucht: „${expected}“.`;
    case 'other-package':
      return `Anderes Paket. Gesucht: „${expected}“.`;
  }
}

/**
 * After a Paket from elsewhere went onto the card while own changes wait
 * (ChangedElsewhere in app/pending.ts): what happened, why the own changes
 * no longer fit, and what to do. One paragraph each. `ownPackageAt`: an own
 * Paket was downloaded already.
 */
export function changedElsewhereText(o: { packageName: string; pending: number; ownPackageAt?: number }): string[] {
  const one = o.ownPackageAt === undefined && o.pending === 1;
  const lines = [`Auf der SD-Karte ist jetzt das Paket „${o.packageName}“.`];
  if (o.ownPackageAt !== undefined) {
    lines.push(`Das eigene Paket ${fromText(o.ownPackageAt)} ist für die SD-Karte von vorher und passt nicht mehr sicher dazu.`);
  } else if (one) {
    lines.push('Die eigene Änderung war für die SD-Karte von vorher und passt nicht mehr sicher dazu.');
  } else {
    // No number: names and pictures count as a change of their own, an album brings both.
    lines.push('Die eigenen Änderungen waren für die SD-Karte von vorher und passen nicht mehr sicher dazu.');
  }
  lines.push(`Beim Übernehmen der SD-Karte ${one ? 'geht die Änderung' : 'gehen die Änderungen'} verloren.`);
  return lines;
}
