import type { VolumeInfo } from '../../platform/types';
import type { TngRelease } from './boxguide';
import type { FirmwareProfile } from './card';
import { guessNotFat } from './fsguess';
import { manyPieces, type Pieces } from './pieces';
import {
  duplicateTracks,
  folderName,
  isOutOfOrder,
  junkOrigin,
  MAX_FOLDER,
  MAX_TRACKS,
  missingTrackNumbers,
  nextFolderNumber,
  parseTransferMarker,
  systemTrackName,
  type SdFolder,
  isUnplayableAudio,
  isZeroTrack,
  parseNumberedAudio,
  type SdNearFolder,
  type SdNearSystem,
  type SdScan,
  type SystemDirName,
} from './sd';
import { checkSystemSounds, TNG_START_TONE } from './systemsounds';

/**
 * The SD health check: everything the forum knows that makes a box play the
 * wrong file, stay silent or hiss, in plain language and with a fix.
 */

export type Severity = 'error' | 'warning' | 'info';

export type FixAction =
  /** `keepRoot`: leave the top level alone (a built-in drive, not a card). */
  | { kind: 'clean-junk'; keepRoot?: boolean }
  | { kind: 'remove-empty-tracks'; folder: number }
  /** `pure`: always pure numbers ("001.mp3"), whatever the setting says (for text after the number). */
  | { kind: 'normalize-names'; folder: number; pure?: boolean }
  | { kind: 'close-gaps'; folder: number }
  | { kind: 'resolve-duplicates'; folder: number }
  /** `zero`: only 000.mp3 and its like, which are left alone otherwise (see isZeroTrack). */
  | { kind: 'number-unnumbered'; folder: number; zero?: boolean }
  | { kind: 'remove-empty-folder'; folder: number }
  /** Files that are neither tracks nor junk (pictures, lists, texts) in a folder with tracks. */
  | { kind: 'remove-others'; folder: number }
  /** `title`: the text of a name like "02 Bibi", for the catalog when the folder has no entry yet. */
  | { kind: 'rename-invalid-folder'; name: string; to: number; title?: string }
  /** A top-level folder named almost like a system folder, e.g. "advent" for "advert". */
  | { kind: 'rename-root-folder'; name: string; to: SystemDirName }
  /** A folder of titles that lies inside mp3 or advert (`dir`, as it is called on the card). */
  | { kind: 'move-folder-out'; dir: string; name: string; to: number }
  | { kind: 'rebuild-order'; folder: number }
  | { kind: 'recover-temp' }
  /** What „SD-Karte testen“ left behind (SdScan.testDirs). */
  | { kind: 'remove-test-files' }
  | { kind: 'install-system-sounds' }
  | { kind: 'normalize-system-names' }
  /** The parent looked on a computer and saw FAT32: the web app stops guessing for this card. */
  | { kind: 'confirm-fat32' }
  /** Much deleted and added (pieces.ts): opens „SD-Karte neu aufbauen“, which asks first. */
  | { kind: 'rebuild-card' }
  /** Files or folders with the FAT read-only attribute: the desktop app clears it. */
  | { kind: 'make-writable' };

export interface Issue {
  /** Stable id for this issue on this card, e.g. "gap:05". */
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  folder?: number;
  /** Affected file or folder names, for the details view. */
  items?: string[];
  /** How many there are when `items` shows only the first of them. */
  itemsTotal?: number;
  fix?: FixAction;
  /** Label of the fix button. */
  fixLabel?: string;
  /** Warning shown before the fix runs. */
  fixWarning?: string;
  /** Where the help says more, as a link inside the app ("#/hilfe/…"). */
  help?: string;
}

export interface HealthReport {
  status: 'ok' | 'warning' | 'error';
  issues: Issue[];
  /** Counts for the summary line. */
  counts: Record<Severity, number>;
}

export interface HealthContext {
  profile: FirmwareProfile;
  /** Whether the TNG box runs the release of 17.09.2026 or newer (systemsounds.ts TNG_SEPTEMBER_SOUNDS). */
  tngRelease?: TngRelease;
  volume?: VolumeInfo;
  /** Someone saw FAT32 on a computer for this card (Catalog.formatChecked): no guessing from file times. */
  formatChecked?: boolean;
  /** What was deleted from the card and then added (Catalog.pieces). */
  pieces?: Pieces;
  /** Whether the directory order reported by the platform is the real FAT order (desktop). */
  trustsDirectoryOrder?: boolean;
  /** Folders referenced by cards the app knows about (to warn before renumbering). */
  foldersWithRangeCards?: Set<number>;
  /**
   * Leave junk in the card's root alone: the card was read as a snapshot
   * (Firefox, Safari), and a Paket cannot delete anything there. The box
   * ignores it anyway.
   */
  keepRootJunk?: boolean;
  /** The platform can remove the write protection of single files (desktop). */
  canUnlock?: boolean;
  /** The system the app runs on: the format hints name only its way to look. */
  system?: FormatSystem;
  /**
   * False: the user chose names with words ("001 Der Hund.mp3", setting
   * „Nur Nummern als Dateinamen“ off). Such names are then only a hint,
   * not a risk.
   */
  pureNumbers?: boolean;
}

/** Where someone reads the card's format: each has one way, the help has all of them. */
export type FormatSystem = 'windows' | 'macos' | 'linux' | 'chromeos' | 'phone' | 'other';

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const decimal = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });

/** A silent file some put at 000.mp3 is a few seconds long (see isZeroTrack). */
const MAX_SILENT_BYTES = 300 * 1024;

/** The help on formatting the card, linked from the file system issues. */
const FORMAT_HELP = '#/hilfe/sd-karte-geht-nicht';
/** Said before names lose their words. */
const SAFE_RENAME_WARNING =
  'Die Dateien heißen danach nur noch nach ihrer Nummer, die Reihenfolge bleibt. Die Wörter aus dem alten Namen kommen in den Titel der Datei, wenn dort noch nichts steht. Rückgängig machen lässt sich das nicht. Bekommt eine Datei so ihren Titel, fallen Bilder in ihr weg, die Box braucht sie nicht.';

/** The help on folder and file names, linked from the name issues. */
const NAMES_HELP = '#/hilfe/dateinamen';
/** Missing or empty announcements, with the start tone of TNG (mp3/0262). */
const SOUNDS_HELP = '#/hilfe/keine-ansagen';
/** TonUINO TNG plays mp3/0262 whenever a card is put on (StartPlay); without it the box stops after the first card (forum 12980#1). */
export const START_TONE_TEXT = 'mp3/0262.mp3, der kurze Ton beim Auflegen einer Karte. Ohne ihn spielt die erste Karte noch, danach reagiert die Box oft nicht mehr („Fehler 6“).';
/**
 * How to look at the format, only for the computer in use: four systems at
 * once were a wall of text. All four ways stay in the help.
 */
function checkFormat(system: FormatSystem | undefined): string {
  switch (system) {
    case 'windows':
      return 'Zu sehen im Explorer: Rechtsklick auf die SD-Karte › „Eigenschaften“ › „Dateisystem“.';
    case 'macos':
      return 'Zu sehen im Finder: Rechtsklick auf die SD-Karte › „Informationen“ › „Format“.';
    case 'linux':
      return 'Zu sehen im Programm „Laufwerke“ bei der SD-Karte.';
    case 'chromeos':
      return 'Am Chromebook nicht zu sehen, nur an einem Windows-PC oder Mac.';
    case 'phone':
      return 'Am Handy nicht zu sehen, nur an einem Computer.';
    default:
      return '';
  }
}

/** FAT12/16/32 as reported by Linux (vfat, msdos), Windows (FAT, FAT32) and macOS (msdos). exFAT is not FAT. */
export function isFatFilesystem(fsType: string): boolean {
  return /^(v?fat(12|16|32)?|msdos)$/i.test(fsType.trim());
}

/**
 * A folder on the computer's own drive, not an SD card: the desktop says the
 * drive is built in, and its file system is none a card for the box would
 * have (ext4, NTFS, APFS, …). Its size, free space and format are the
 * computer's, not the card's. A built-in drive with FAT or exFAT may be a card
 * in a reader the system does not report as removable: that still counts as
 * a card. Unknown (browser): a card.
 */
export function isComputerDrive(v: Pick<VolumeInfo, 'removable' | 'fsType'> | undefined): boolean {
  if (!v || v.removable !== false) return false;
  const fs = (v.fsType ?? '').trim();
  return !isFatFilesystem(fs) && !/^exfat$/i.test(fs);
}

/**
 * What the red mark at the card's name says:
 * `short` in a few words next to the name, `long` as a sentence on the
 * mark. Missing announcements are named, since a new card's box then stays
 * silent; everything else is counted. Null when nothing is wrong.
 */
export function problemWords(report: Pick<HealthReport, 'status' | 'issues'> | undefined): { short: string; long: string; sounds: boolean } | null {
  if (!report || report.status === 'ok') return null;
  const shown = report.issues.filter((i) => i.severity === report.status);
  if (!shown.length) return null;
  const sounds = shown.find((i) => i.fix?.kind === 'install-system-sounds');
  const rest = shown.length - (sounds ? 1 : 0);
  const more = rest ? ` Dazu ${rest === 1 ? 'ein weiteres Problem' : `${rest} weitere Probleme`}, siehe „Meine Box“.` : '';
  if (sounds) {
    const gone = sounds.id === 'system-missing';
    return {
      short: 'Ansagen fehlen',
      long: `${gone ? 'Auf der SD-Karte fehlen die Ansagen der Box. Ohne sie sagt die Box nichts.' : 'Auf der SD-Karte fehlen manche Ansagen der Box.'}${more}`,
      sounds: true,
    };
  }
  const word = report.status === 'error' ? (shown.length === 1 ? 'Problem' : 'Probleme') : shown.length === 1 ? 'Hinweis' : 'Hinweise';
  return { short: `${shown.length} ${word}`, long: shown.length === 1 ? `${shown[0].title}. Mehr unter „Meine Box“.` : `${shown[0].title}, und ${shown.length - 1} mehr. Alles unter „Meine Box“.`, sounds: false };
}

export function checkHealth(scan: SdScan, ctx: HealthContext): HealthReport {
  const issues: Issue[] = [];
  const add = (i: Issue) => issues.push(i);

  checkVolume(scan, ctx, add);
  checkReadOnly(scan, ctx, add);
  checkTemp(scan, add);
  checkTestFiles(scan, ctx, add);
  checkTransfer(scan, add);
  checkJunk(scan, ctx, add);
  checkSystem(scan, ctx, add);
  for (const folder of scan.folders) checkFolder(folder, ctx, add);
  checkRoot(scan, add);
  checkFolderOne(scan, ctx, issues, add);
  checkFileCount(scan, ctx, add);
  checkPieces(scan, ctx, add);

  const counts = { error: 0, warning: 0, info: 0 } as Record<Severity, number>;
  for (const i of issues) counts[i.severity]++;
  const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity] || (a.folder ?? 0) - (b.folder ?? 0));
  return {
    status: counts.error ? 'error' : counts.warning ? 'warning' : 'ok',
    issues,
    counts,
  };
}

/** Much deleted and added since the card was last filled in one go (pieces.ts). Only a hint: most boxes play such a card fine. */
function checkPieces(scan: SdScan, ctx: HealthContext, add: (i: Issue) => void) {
  if (isComputerDrive(ctx.volume) || !manyPieces(ctx.pieces, scan.folders.reduce((n, f) => n + f.totalBytes, 0))) return;
  add({
    id: 'pieces',
    severity: 'info',
    title: 'Viele Änderungen auf der SD-Karte',
    detail: 'Die Dateien liegen dann in Stücken auf der SD-Karte, manche Boxen stocken oder überspringen Titel. Neu aufbauen ordnet sie. Spielt die Box alles, ist nichts zu tun.',
    fix: { kind: 'rebuild-card' },
    fixLabel: 'SD-Karte neu aufbauen …',
    help: '#/hilfe/karte-neu-aufbauen',
  });
}

/**
 * Single files or folders marked write-protected (the FAT read-only
 * attribute, often set by a copy from a CD or by another program). The card
 * itself is writable, so the app only fails at exactly these: renaming,
 * deleting or saving them breaks off. A card whose lock slider is down is a
 * different case, told by "Meine Box" (writeAccess.ts).
 */
function checkReadOnly(scan: SdScan, ctx: HealthContext, add: (i: Issue) => void) {
  const list = scan.readOnly ?? [];
  if (!list.length || ctx.volume?.readOnly || ctx.volume?.writable === false) return;
  const total = scan.readOnlyTotal ?? list.length;
  add({
    id: 'read-only-files',
    severity: 'warning',
    title: total === 1 ? 'Eine Datei auf der SD-Karte ist schreibgeschützt' : `${total} Dateien auf der SD-Karte sind schreibgeschützt`,
    detail:
      'Die Box spielt sie normal. Umbenennen, Löschen und Ersetzen gehen nicht, das Speichern bricht dort ab.',
    items: list.slice(0, 20),
    ...(total > 20 ? { itemsTotal: total } : {}),
    ...(ctx.canUnlock ? { fix: { kind: 'make-writable' } as FixAction, fixLabel: 'Schutz entfernen' } : {}),
    help: '#/hilfe/sd-karte-schreibrechte',
  });
}

function checkVolume(scan: SdScan, ctx: HealthContext, add: (i: Issue) => void) {
  const v = ctx.volume;
  if (!v) return;
  if (isComputerDrive(v)) {
    // The format and size of the computer's drive say nothing about a card: no alarm about them.
    add({
      id: 'not-a-card',
      severity: 'info',
      title: 'Das ist ein Ordner auf dem Computer',
      detail:
        'Kein Prüfen von Format, Größe und freiem Platz. Für die SD-Karte: FAT32, höchstens 32 GB.',
      help: FORMAT_HELP,
    });
    return;
  }
  const fs = (v.fsType ?? '').trim();
  const fat = !fs || isFatFilesystem(fs);
  // The SD Card Formatter always writes exFAT on cards over 32 GB (SDXC), so it is no help there.
  const big = !!v.totalBytes && v.totalBytes > 32.5 * GB;
  if (!fs && ctx.formatChecked) {
    // Someone saw FAT32 on a computer: nothing left to guess or to ask.
  } else if (!fs && v.fileTimesFromCard && guessNotFat(scan.fileTimes, scan.catalogTime) === 'not-fat') {
    // The browser does not tell, but the times of the files do (see fsguess.ts). Only a guess, so a
    // warning the parent can answer, not an error: an operating system may report times FAT never stored.
    add({
      id: 'fs-type',
      severity: 'warning',
      title: 'Die SD-Karte ist wahrscheinlich nicht mit FAT32 formatiert',
      detail: `Die Uhrzeiten der Dateien passen zu exFAT oder NTFS, die Box liest aber nur FAT32. ${checkFormat(ctx.system)}`.trim(),
      help: FORMAT_HELP,
      fix: { kind: 'confirm-fat32' },
      fixLabel: 'Ist FAT32',
    });
  } else if (!fs) {
    // The browser does not tell: say so instead of calling the card fine.
    add({
      id: 'fs-unknown',
      severity: 'info',
      title: 'Das Format der SD-Karte ist nicht bekannt',
      detail: `Die Box liest nur FAT32. ${checkFormat(ctx.system)}`.trim(),
      help: FORMAT_HELP,
    });
  }
  if (!fat) {
    add({
      id: 'fs-type',
      severity: 'error',
      title: `Die SD-Karte ist als ${v.fsType} formatiert`,
      detail: big
        ? 'Der MP3-Player der Box liest nur FAT32. SD-Karten über 32 GB richtet der „SD Card Formatter“ immer mit exFAT ein. Passend ist eine SD-Karte mit höchstens 32 GB.'
        : 'Der MP3-Player der Box liest nur FAT32.',
      help: FORMAT_HELP,
    });
  }
  if (big) {
    add({
      id: 'size',
      severity: 'warning',
      title: 'Die SD-Karte ist größer als 32 GB',
      detail:
        'Offiziell unterstützt der MP3-Player SD-Karten bis 32 GB. Größere gehen nicht mit jedem.',
    });
  }
  // Not on big cards: reformatting them as advised would end in exFAT.
  if (v.clusterSize && fs && fat && !big && v.clusterSize < 32 * 1024) {
    add({
      id: 'cluster',
      severity: 'info',
      title: `Kleine Zuordnungseinheiten (${Math.round(v.clusterSize / 1024)} KB)`,
      detail:
        'Im Forum hat sich FAT32 mit 32 KB großen Zuordnungseinheiten bewährt, wie es der „SD Card Formatter“ einrichtet.',
    });
  }
  if (scan.kind === 'tonuino' && scan.rootOrder.length > 1 && ctx.trustsDirectoryOrder) {
    const sysFirst = scan.rootOrder.findIndex((n) => /^\d{2}$/.test(n));
    const lastSys = Math.max(scan.rootOrder.findIndex((n) => n.toLowerCase() === 'mp3'), scan.rootOrder.findIndex((n) => n.toLowerCase() === 'advert'));
    if (sysFirst !== -1 && lastSys > sysFirst) {
      add({
        id: 'root-order',
        severity: 'info',
        title: 'Die Ansagen liegen auf der SD-Karte hinter den Titeln',
        detail:
          'Die Ordner „mp3“ und „advert“ wurden erst nach den Ordnern mit Titeln auf die SD-Karte kopiert. Manche MP3-Player finden die Ansagen schneller, wenn sie zuerst auf der SD-Karte liegen.',
      });
    }
  }
}

/** A transfer cut off (sd.ts TRANSFER_PREFIX): the titles that arrived have no names yet. Cleared by „Aufräumen“ or the next transfer into that folder. */
function checkTransfer(scan: SdScan, add: (i: Issue) => void) {
  const folders = scan.interruptedTransfers ?? [];
  if (!folders.length) return;
  const names = folders.map(folderName);
  const where = names.length === 1 ? `Ordner ${names[0]}` : `die Ordner ${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}`;
  add({
    id: 'transfer-interrupted',
    severity: 'warning',
    title: 'Übertragung abgebrochen',
    ...(folders.length === 1 ? { folder: folders[0] } : {}),
    detail: `Beim Kopieren in ${where} wurde die App beendet oder die Karte herausgezogen. Die angekommenen Titel sind auf der Karte, aber noch ohne Namen. Fehlende Titel noch einmal hinzufügen. „Aufräumen“ nimmt diesen Hinweis weg.`,
    items: names.map((n) => `${n}/`),
  });
}

function checkTemp(scan: SdScan, add: (i: Issue) => void) {
  if (!scan.tempDirs.length) return;
  const files = scan.tempDirs.reduce((n, t) => n + t.entries.length, 0);
  add({
    id: 'temp',
    severity: 'error',
    // Sorting, renaming and repairs all use the helper folder: „Änderung“ fits each.
    title: 'Eine Änderung wurde unterbrochen',
    detail: files
      ? `Im Hilfsordner der App ${files === 1 ? 'liegt noch 1 Datei' : `liegen noch ${files} Dateien`}.`
      : 'Der Hilfsordner der App ist übrig geblieben, aber leer.',
    items: scan.tempDirs.flatMap((t) => t.entries.map((e) => `${t.name}/${e.name}`)).slice(0, 40),
    itemsTotal: files,
    fix: { kind: 'recover-temp' },
    fixLabel: 'Dateien zurücklegen',
  });
}

/** „SD-Karte testen“ was cut off: its files may fill the whole card. */
function checkTestFiles(scan: SdScan, ctx: HealthContext, add: (i: Issue) => void) {
  const dirs = scan.testDirs ?? [];
  if (!dirs.length) return;
  const bytes = dirs.reduce((n, d) => n + d.bytes, 0);
  const files = dirs.flatMap((d) => d.files.map((f) => `${d.name}/${f}`));
  add({
    id: 'test-files',
    severity: 'warning',
    title: 'Testdateien liegen noch auf der SD-Karte',
    detail: `Sie sind von „SD-Karte testen“ übrig und belegen ${bytes < GB ? `${decimal.format(bytes / MB)} MB` : `${decimal.format(bytes / GB)} GB`}. Die Box braucht sie nicht.${ctx.keepRootJunk ? ` Am Computer den Ordner „${dirs[0].name}“ löschen.` : ''}`,
    items: files.slice(0, 40),
    itemsTotal: files.length,
    ...(ctx.keepRootJunk ? {} : { fix: { kind: 'remove-test-files' as const }, fixLabel: 'Testdateien löschen' }),
  });
}

function checkJunk(scan: SdScan, ctx: HealthContext, add: (i: Issue) => void) {
  const items: string[] = [];
  // On a built-in drive "$RECYCLE.BIN" and friends belong to the computer: hands off.
  const keepRoot = ctx.volume?.removable === false || !!ctx.keepRootJunk;
  for (const e of scan.rootJunk) if (!keepRoot || (e.kind === 'file' && parseTransferMarker(e.name) !== null)) items.push(e.name);
  // Only the "._" companions of macOS count as tracks for the player, wherever they lie; .DS_Store and the rest do not.
  let inAudio = 0;
  for (const f of scan.folders) for (const e of f.junk) {
    items.push(`${f.name}/${e.name}`);
    if (e.name.startsWith('._')) inAudio++;
  }
  for (const s of Object.values(scan.system)) for (const e of s?.junk ?? []) {
    items.push(`${s!.dirName}/${e.name}`);
    if (e.name.startsWith('._')) inAudio++;
  }
  if (!items.length) return;
  const origins = new Set(items.map((p) => junkOrigin(p.split('/').pop()!)));
  const systems = [origins.has('macos') && 'macOS', origins.has('windows') && 'Windows', origins.has('linux') && 'Linux'].filter((x): x is string => !!x);
  const who = !systems.length ? 'Der Computer hat' : systems.length === 1 ? `${systems[0]} hat` : `${systems.slice(0, -1).join(', ')} und ${systems[systems.length - 1]} haben`;
  const onlyPartial = origins.size === 1 && origins.has('app');
  // Linux keeps deleted files in ".Trash-1000" on the card itself.
  const trash = items.some((p) => /^\.trash/i.test(p)) ? ' Dazu kommt der Papierkorb von Linux, darin liegen noch gelöschte Dateien.' : '';
  const more = items.length - inAudio;
  add({
    id: 'junk',
    severity: inAudio ? 'error' : 'warning',
    title: inAudio
      ? `${inAudio} ${inAudio === 1 ? 'Begleitdatei' : 'Begleitdateien'} von macOS bei den Titeln${more ? `, dazu ${more} weitere versteckte ${more === 1 ? 'Datei' : 'Dateien'}` : ''}`
      : onlyPartial
        ? `${items.length} ${items.length === 1 ? 'Rest' : 'Reste'} von abgebrochenem Speichern`
        : `${items.length} ${items.length === 1 ? 'versteckte Systemdatei' : 'versteckte Systemdateien'}`,
    detail: inAudio
      ? `${who} unsichtbare Begleitdateien angelegt. Der MP3-Player zählt sie als Titel mit und spielt dann Rauschen oder die falsche Datei.${trash}`
      : onlyPartial
        ? 'Beim Speichern wurde etwas abgebrochen. Übrig sind halbfertige Hilfsdateien, die niemand mehr braucht.'
        : `${who} unsichtbare Dateien angelegt. Sie stören die Box meist nicht, gehören aber nicht auf die SD-Karte.${trash}`,
    items,
    fix: keepRoot ? { kind: 'clean-junk', keepRoot } : { kind: 'clean-junk' },
    fixLabel: 'Aufräumen',
  });
}

/**
 * Folders that hold announcements under a misspelt name ("advent") while the
 * system folder of that name is missing. One per system folder: the one with
 * the most announcements.
 */
function systemTypos(scan: SdScan): SdNearSystem[] {
  if (scan.kind !== 'tonuino') return [];
  const best = new Map<SystemDirName, SdNearSystem>();
  for (const t of scan.nearSystem) {
    if (scan.system[t.target] || !t.sounds) continue;
    const seen = best.get(t.target);
    if (!seen || t.sounds > seen.sounds) best.set(t.target, t);
  }
  return [...best.values()];
}

function checkSystem(scan: SdScan, ctx: HealthContext, add: (i: Issue) => void) {
  if (scan.kind !== 'tonuino') return;
  const st = checkSystemSounds(scan, ctx.profile, ctx.tngRelease);
  const typos = systemTypos(scan);
  for (const { entry, target } of typos) {
    add({
      id: `system-typo:${entry.name}`,
      severity: 'error',
      title: `Heißt der Ordner „${entry.name}“ richtig?`,
      detail: `Die Box sucht ihre Ansagen im Ordner „${target}“. Im Ordner „${entry.name}“ liegen Ansagen, doch unter diesem Namen findet die Box sie nicht und bleibt an diesen Stellen stumm („Fehler 6“).`,
      items: [`${entry.name}/`],
      fix: { kind: 'rename-root-folder', name: entry.name, to: target },
      fixLabel: `In ${target} umbenennen`,
      help: NAMES_HELP,
    });
  }
  if (st.state === 'missing') {
    // A folder with a misspelt name is not missing: renaming it is the fix (above).
    const absent = (['mp3', 'advert'] as const).filter((n) => !st.present[n] && !typos.some((t) => t.target === n));
    if (absent.length) {
      add({
        id: 'system-missing',
        severity: 'error',
        title: `Die Systemansagen fehlen (Ordner ${absent.join(' und ')})`,
        detail: `Ohne ${absent.length === 1 ? 'diesen Ordner' : 'diese Ordner'} kann die Box keine Ansagen abspielen: kein „Oh, eine neue Karte“, kein Admin-Menü, keine Titelnummern.`,
        fix: { kind: 'install-system-sounds' },
        fixLabel: 'Systemansagen aufspielen',
      });
    }
  } else if (st.state === 'incomplete' || st.state === 'outdated') {
    // Empty announcements are not missing ones: system-empty below says so.
    const n = st.missing.mp3.length + st.missing.advert.length;
    const core = st.coreMissing.mp3.length + st.coreMissing.advert.length;
    const startTone = ctx.profile === 'tng' && st.coreMissing.mp3.includes(TNG_START_TONE);
    const newer = (k: number) => (k === 1 ? 'eine Ansage, die neuere Firmware-Versionen nutzen' : `${k} Ansagen, die neuere Firmware-Versionen nutzen`);
    let detail: string;
    if (st.state === 'outdated') {
      detail = `Es ${n === 1 ? 'fehlt' : 'fehlen'} ${newer(n)}. Nach einem Firmware-Update gehören auch die passenden Systemansagen auf die SD-Karte.`;
    } else if (startTone && core === 1) {
      // Forum 12980: the one file the box needs whenever a card is put on.
      detail = `Es fehlt ${START_TONE_TEXT}`;
      if (n > 1) detail += ` Außerdem ${n - 1 === 1 ? 'fehlt' : 'fehlen'} ${newer(n - 1)}.`;
    } else {
      const which = core === n ? (n === 1 ? 'eine Ansage, die jede Box braucht' : `${n} Ansagen, die jede Box braucht`) : `${n} Ansagen, darunter ${core === 1 ? 'eine' : 'solche'}, die jede Box braucht`;
      detail = `Es ${n === 1 ? 'fehlt' : 'fehlen'} ${which}. Die Box bricht dann mit „Fehler 6“ ab oder bleibt stumm.`;
      // „Fehler 6“ is said just before: once is enough.
      if (startTone) detail += ` Darunter ist auch ${START_TONE_TEXT.replace(/ \(„Fehler 6“\)\.$/, '.')}`;
    }
    add({
      id: 'system-outdated',
      severity: st.state === 'incomplete' ? 'error' : 'warning',
      title:
        st.state === 'outdated' ? 'Die Systemansagen sind älter als die Firmware' : core === 1 ? 'Eine wichtige Systemansage fehlt' : 'Wichtige Systemansagen fehlen',
      detail,
      items: [
        ...st.missing.mp3.slice(0, 40).map((x) => `mp3/${String(x).padStart(4, '0')}.mp3`),
        ...st.missing.advert.slice(0, 40).map((x) => `advert/${String(x).padStart(4, '0')}.mp3`),
      ],
      itemsTotal: n,
      fix: { kind: 'install-system-sounds' },
      fixLabel: 'Systemansagen aktualisieren',
      help: SOUNDS_HELP,
    });
  }
  for (const name of ['mp3', 'advert'] as const) {
    const dir = scan.system[name];
    if (!dir) continue;
    if (dir.empty.length) {
      add({
        id: `system-empty:${name}`,
        severity: 'error',
        title: `Leere Ansagen im Ordner ${name}`,
        detail: `${dir.empty.length === 1 ? 'Eine Ansage ist' : `${dir.empty.length} Ansagen sind`} leer oder nur halb kopiert, meist weil das Kopieren abgebrochen ist. An diesen Stellen bleibt die Box stumm.`,
        items: dir.empty.map((n) => `${dir.dirName}/${n}`),
        fix: { kind: 'install-system-sounds' },
        fixLabel: 'Systemansagen neu aufspielen',
        help: SOUNDS_HELP,
      });
    }
    if (dir.wrongDigits.length) {
      add({
        id: `system-digits:${name}`,
        severity: 'error',
        title: `Falsch benannte Ansagen im Ordner ${name}`,
        detail: `Im Ordner ${name} müssen Dateien vierstellig heißen, zum Beispiel 0001.mp3. Sonst findet der MP3-Player der Box sie nicht („File mismatch“).`,
        items: dir.wrongDigits.map((t) => `${dir.dirName}/${t.name}`),
        fix: { kind: 'normalize-system-names' },
        fixLabel: 'Namen korrigieren',
      });
    }
    // Text after the number ("0300_new_tag.mp3", as in packages from the internet). Doubled numbers
    // are left to system-dup: renaming cannot help there.
    const doubled = new Set(st.duplicates[name]);
    const suffixed = dir.files.filter((t) => t.suffix !== '' && !doubled.has(t.number));
    if (suffixed.length) {
      const example = suffixed[0];
      add({
        id: `system-suffix:${name}`,
        severity: 'warning',
        title: `Ansagen mit Text im Namen (Ordner ${name})`,
        detail: `Dateien wie „${example.name}“ findet nicht jeder MP3-Player. Mit der AiO-Platine oder dem LKP-Player kann die Box an diesen Stellen stumm bleiben („Fehler 6“). Reine Nummern wie „${systemTrackName(example.number, example.ext)}“ gehen mit jedem MP3-Player.`,
        items: suffixed.slice(0, 40).map((t) => `${dir.dirName}/${t.name}`),
        fix: { kind: 'normalize-system-names' },
        fixLabel: 'Sicher umbenennen',
        fixWarning: SAFE_RENAME_WARNING,
      });
    }
    if (st.duplicates[name].length) {
      add({
        id: `system-dup:${name}`,
        severity: 'warning',
        title: `Doppelte Nummern im Ordner ${name}`,
        detail: 'Mehrere Ansagen haben dieselbe Nummer. Der MP3-Player der Box spielt dann zufällig eine davon.',
        items: st.duplicates[name].map((x) => `${dir.dirName}/${String(x).padStart(4, '0')}`),
        fix: { kind: 'install-system-sounds' },
        fixLabel: 'Systemansagen neu aufspielen',
      });
    }
    const big = st.oversized[name];
    if (big.length) {
      const one = big.length === 1;
      add({
        id: `system-oversized:${name}`,
        severity: 'warning',
        title: one ? `Sehr große Datei im Ordner ${name}` : `${big.length} sehr große Dateien im Ordner ${name}`,
        detail: `Ansagen dauern nur ein paar Sekunden. ${one ? 'Diese Datei ist' : 'Diese Dateien sind'} viel größer, vermutlich ein Titel am falschen Platz. Die Box spielt dann ${one ? 'an dieser Stelle' : 'an diesen Stellen'} die lange Datei statt einer kurzen Ansage, ${name === 'mp3' ? 'zum Beispiel beim Anlernen einer Karte' : 'zum Beispiel wenn sie beim Abspielen die Nummer des Titels ansagt'}, und wirkt dabei wie eingefroren.`,
        items: big.slice(0, 40).map((t) => `${dir.dirName}/${t.name} (${decimal.format(t.size / MB)}\u00a0MB)`),
        fix: { kind: 'install-system-sounds' },
        fixLabel: 'Systemansagen neu aufspielen',
      });
    }
  }
}

function checkFolder(folder: SdFolder, ctx: HealthContext, add: (i: Issue) => void) {
  const name = folder.name;
  const label = `Ordner ${name}`;
  const hasRangeCards = ctx.foldersWithRangeCards?.has(folder.number);
  const renumberWarning = hasRangeCards
    ? 'Für diesen Ordner gibt es Karten, die bestimmte Titelnummern abspielen (Einzel oder von-bis). Diese Karten danach neu einrichten.'
    : 'Karten, die einen bestimmten Titel oder einen Bereich von … bis … abspielen, zeigen danach eventuell auf andere Titel.';

  if (!folder.tracks.length && !folder.unnumbered.length && !folder.wrongDigits.length) {
    const reallyEmpty = !folder.others.length && !folder.subfolders.length;
    // Music in the folder that no box plays (m4a, wma, flac …): the parent sees songs there, so say what is wrong with them (Forum 1335, 48).
    const music = folder.others.some((e) => isUnplayableAudio(e.name));
    add({
      id: `empty:${name}`,
      severity: 'warning',
      title: reallyEmpty ? `${label} ist leer` : music ? `${label} enthält nur Musik, die die Box nicht abspielt` : `${label} enthält keine Audiodateien`,
      detail: music ? 'Dieses Format spielt die Box nicht ab. Abhilfe: die Titel über „Titel hinzufügen“ noch einmal in diesen Ordner legen, dabei werden sie zu MP3. Die alten Dateien danach löschen.' : 'Eine Karte für diesen Ordner spielt nichts ab, und beim Einrichten von Karten an der Box bricht die Vorschau mit „Fehler 6“ ab.',
      folder: folder.number,
      items: reallyEmpty ? undefined : [...folder.others, ...folder.subfolders].map((e) => `${name}/${e.name}${e.kind === 'directory' ? '/' : ''}`),
      ...(reallyEmpty ? { fix: { kind: 'remove-empty-folder', folder: folder.number } as FixAction, fixLabel: 'Leeren Ordner entfernen' } : {}),
    });
    return;
  }

  if (folder.empty.length) {
    const n = folder.empty.length;
    add({
      id: `empty-tracks:${name}`,
      severity: 'error',
      title: `${label}: ${n === 1 ? 'eine leere Datei' : `${n} leere Dateien`}`,
      detail: `${n === 1 ? 'Diese Datei hat' : 'Diese Dateien haben'} 0 Byte, meist weil das Kopieren abgebrochen ist. Die Box spielt an dieser Stelle nichts ab oder bleibt hängen.`,
      folder: folder.number,
      items: folder.empty.map((x) => `${name}/${x}`),
      fix: { kind: 'remove-empty-tracks', folder: folder.number },
      fixLabel: n === 1 ? 'Leere Datei löschen' : 'Leere Dateien löschen',
    });
  } else if (folder.unfinished?.length) {
    // The same fix deletes both kinds (planRemoveEmptyTracks), so one issue per folder is enough.
    const n = folder.unfinished.length;
    add({
      id: `unfinished-tracks:${name}`,
      severity: 'error',
      title: `${label}: ${n === 1 ? 'ein Titel ist nur halb kopiert' : `${n} Titel sind nur halb kopiert`}`,
      detail: `Beim Kopieren wurde die SD-Karte zu früh herausgezogen oder die Verbindung brach ab. Die Box spielt ${n === 1 ? 'diesen Titel' : 'diese Titel'} nur zum Teil oder bleibt hängen.`,
      folder: folder.number,
      items: folder.unfinished.map((x) => `${name}/${x}`),
      fix: { kind: 'remove-empty-tracks', folder: folder.number },
      fixLabel: n === 1 ? 'Halben Titel löschen' : 'Halbe Titel löschen',
    });
  }

  const zero = folder.unnumbered.filter((e) => isZeroTrack(e.name));
  const counted = folder.unnumbered.filter((e) => !zero.includes(e));
  // Numbers above 255: with room in the folder they get another one below, else the folder is simply too full.
  const full = folder.tracks.length + counted.length > MAX_TRACKS;
  const beyond = full ? counted.filter((e) => (parseNumberedAudio(e.name)?.number ?? 0) > MAX_TRACKS) : [];
  const unnumbered = counted.filter((e) => !beyond.includes(e));
  if (folder.tracks.length > MAX_TRACKS || beyond.length) {
    add({
      id: `too-many:${name}`,
      severity: 'error',
      title: `${label} hat mehr als ${MAX_TRACKS} Titel`,
      detail: `Der MP3-Player der Box kann pro Ordner höchstens ${MAX_TRACKS} Titel abspielen. Alles darüber bleibt stumm und gehört in einen anderen Ordner, dort wieder ab 001.`,
      folder: folder.number,
      ...(beyond.length ? { items: beyond.slice(0, 40).map((e) => `${name}/${e.name}`), itemsTotal: beyond.length } : {}),
    });
  }

  const dups = duplicateTracks(folder);
  if (dups.length) {
    add({
      id: `dup:${name}`,
      severity: 'error',
      title: `${label}: mehrere Dateien mit derselben Nummer`,
      detail: 'Zum Beispiel 001.mp3 und 001_Startsound.mp3. Der MP3-Player der Box kann nur eine davon abspielen und verzählt sich bei den übrigen Titeln.',
      folder: folder.number,
      items: dups.flat().map((t) => `${name}/${t.name}`),
      fix: { kind: 'resolve-duplicates', folder: folder.number },
      fixLabel: 'Doppelte ans Ende stellen',
      fixWarning: 'Die zusätzlichen Dateien bekommen neue Nummern am Ende des Ordners.',
    });
  }

  if (unnumbered.length) {
    add({
      id: `unnumbered:${name}`,
      severity: 'error',
      title: `${label}: Audiodateien ohne Nummer`,
      detail: 'Der MP3-Player der Box zählt diese Dateien mit, kann sie aber nicht gezielt abspielen. Die Box verzählt sich dann und meldet „Fehler 6“.',
      folder: folder.number,
      items: unnumbered.map((e) => `${name}/${e.name}`),
      fix: { kind: 'number-unnumbered', folder: folder.number },
      fixLabel: 'Nummern vergeben',
    });
  }

  if (zero.length) {
    add({
      id: `zero:${name}`,
      // A silent file is small. A real title there is never played: that is worth more than a hint.
      severity: zero.some((e) => (e.size ?? 0) > MAX_SILENT_BYTES) ? 'warning' : 'info',
      title: `${label}: Datei mit der Nummer 000`,
      detail: `Die Titel der Box beginnen bei 001. Die Box spielt ${zero[0].name} nicht, zählt sie aber mit, und nach dem letzten Titel kommt dann oft „Fehler 6“. Mancher legt hier absichtlich eine stille Datei ab, für einen MP3-Player, der falsch zählt. Dann kann sie bleiben.`,
      folder: folder.number,
      items: zero.map((e) => `${name}/${e.name}`),
      fix: { kind: 'number-unnumbered', folder: folder.number, zero: true },
      fixLabel: 'Ans Ende stellen',
      fixWarning: 'Die Datei bekommt die nächste freie Nummer am Ende des Ordners. Eine absichtlich abgelegte stille Datei besser liegen lassen.',
    });
  }

  if (folder.wrongDigits.length) {
    add({
      id: `digits:${name}`,
      severity: 'error',
      title: `${label}: Dateinamen mit falscher Stellenzahl`,
      detail: 'Titel in den Ordnern müssen dreistellig beginnen, zum Beispiel 001.mp3. Der MP3-Player der Box findet 1.mp3 oder 0001.mp3 nicht.',
      folder: folder.number,
      items: folder.wrongDigits.map((t) => `${name}/${t.name}`),
      fix: { kind: 'normalize-names', folder: folder.number },
      fixLabel: 'Namen korrigieren',
    });
  }

  // Files with the wrong digit count are fixed by renaming, so they do not count as gaps.
  const missing = missingTrackNumbers({ ...folder, tracks: [...folder.tracks, ...folder.wrongDigits.filter((t) => t.number >= 1 && t.number <= MAX_TRACKS)] });
  if (missing.length) {
    add({
      id: `gap:${name}`,
      severity: 'error',
      title: `${label}: Titelnummern fehlen`,
      detail: `${missing.length === 1 ? 'Es fehlt Titel' : 'Es fehlen die Titel'} ${missing.slice(0, 8).map((n) => String(n).padStart(3, '0')).join(', ')}${missing.length > 8 ? ' …' : ''}. Bei einer Lücke bricht die Wiedergabe mit „Fehler 6“ ab.`,
      folder: folder.number,
      fix: { kind: 'close-gaps', folder: folder.number },
      fixLabel: 'Lücken schließen',
      fixWarning: renumberWarning,
    });
  }

  const suffixed = folder.tracks.filter((t) => t.suffix !== '');
  if (suffixed.length) {
    // Forum 14978#71/72: names with letters made errors on a box until they were pure numbers, which work with every player.
    const chosen = ctx.pureNumbers === false;
    add({
      id: `suffix:${name}`,
      severity: chosen ? 'info' : 'warning',
      title: `${label}: Text hinter der Nummer`,
      detail: chosen
        ? 'Dateinamen wie „001 Kapitel 1.mp3“ spielen die meisten MP3-Player in der Box ab. Manche nachgebauten spielen aber nur reine Nummern.'
        : `Dateinamen wie „${suffixed[0].name}“ spielen die meisten MP3-Player in der Box ab, manche nachgebauten aber nicht: Dann bleibt die Box an dieser Stelle stumm oder spielt den falschen Titel. Reine Nummern wie „${String(suffixed[0].number).padStart(3, '0')}.${suffixed[0].ext}“ gehen mit jedem MP3-Player.`,
      folder: folder.number,
      items: suffixed.slice(0, 20).map((t) => `${name}/${t.name}`),
      fix: { kind: 'normalize-names', folder: folder.number, pure: true },
      fixLabel: 'Sicher umbenennen',
      fixWarning: SAFE_RENAME_WARNING,
    });
  }

  // Only next to numbered tracks: the plan may take a picture as the cover, and that needs tracks.
  // While all audio still lacks a number, those issues come first.
  if (folder.tracks.length && folder.others.length) {
    const music = folder.others.some((e) => isUnplayableAudio(e.name));
    add({
      id: `others:${name}`,
      severity: 'warning',
      title: `${label}: Andere Dateien zwischen den Titeln`,
      detail: `In die Ordner der Box gehören nur die nummerierten Titel. ${
        music ? 'Bilder, Listen, Texte und Audio in einem Format, das die Box nicht abspielt,' : 'Bilder, Listen oder Texte'
      } braucht sie nicht. Bei „Fehler 6“ rät das Forum, sie zu entfernen.`,
      folder: folder.number,
      help: NAMES_HELP,
      items: folder.others.map((e) => `${name}/${e.name}`),
      fix: { kind: 'remove-others', folder: folder.number },
      fixLabel: 'Entfernen',
    });
  }

  if (folder.subfolders.length) {
    add({
      id: `subdirs:${name}`,
      severity: 'warning',
      title: `${label} enthält Unterordner`,
      detail: 'Der MP3-Player der Box spielt keine Unterordner ab. Ihr Inhalt bleibt unerreichbar.',
      folder: folder.number,
      items: folder.subfolders.map((e) => `${name}/${e.name}/`),
    });
  }

  if (ctx.trustsDirectoryOrder && !dups.length && isOutOfOrder(folder.tracks)) {
    add({
      id: `order:${name}`,
      severity: 'warning',
      title: `${label}: Reihenfolge auf der SD-Karte stimmt nicht`,
      detail: 'Die Dateien liegen nicht in der Reihenfolge ihrer Nummern auf der SD-Karte. Manche MP3-Player in der Box spielen dann falsche Titel oder zählen falsch.',
      folder: folder.number,
      fix: { kind: 'rebuild-order', folder: folder.number },
      fixLabel: 'Ordner neu ordnen',
    });
  }

  const wav = folder.tracks.filter((t) => t.ext === 'wav');
  if (wav.length) {
    add({
      id: `wav:${name}`,
      severity: 'info',
      title: `${label}: WAV-Dateien`,
      detail: 'WAV-Dateien brauchen etwa zehnmal so viel Platz wie MP3.',
      folder: folder.number,
    });
  }
}

/**
 * TNG speaks announcements over a track. While nothing plays (a special card
 * laid on the idle box), it starts folder 01, track 001 for that
 * (Mp3::playAdvertisement in mp3.cpp); without that folder there is nothing
 * to speak over. Forum 15020#7 (folder 01 deleted unnoticed), 14907#7.
 */
function checkFolderOne(scan: SdScan, ctx: HealthContext, issues: readonly Issue[], add: (i: Issue) => void) {
  if (ctx.profile !== 'tng' || !scan.folders.length || scan.folders.some((f) => f.number === 1)) return;
  // Already offered above: a folder that gets the number 01.
  if (issues.some((i) => i.fix && 'to' in i.fix && i.fix.to === 1)) return;
  add({
    id: 'no-folder-01',
    severity: 'info',
    title: 'Ordner 01 fehlt',
    detail:
      'Liegt eine Sonderkarte auf, während nichts läuft, startet TonUINO TNG für die Ansage kurz den ersten Titel aus Ordner 01. Ohne diesen Ordner kann die Ansage fehlen, oder es spielt kurz ein falscher Titel. Abhilfe: neue Titel in Ordner 01 legen.',
  });
}

/** From about this many files on, MP3 players need seconds to count them after switching on. */
const MANY_FILES = 1500;

/** Forum 320, 284, 693, 1151, 406, 13045: the player is not ready yet when the box sets its volume and asks for its folders. */
function checkFileCount(scan: SdScan, ctx: HealthContext, add: (i: Issue) => void) {
  const total = scan.folders.reduce((n, f) => n + f.tracks.length, 0) + (scan.system.mp3?.files.length ?? 0) + (scan.system.advert?.files.length ?? 0);
  if (total < MANY_FILES) return;
  add({
    id: 'many-files',
    severity: 'info',
    title: `Sehr viele Dateien auf der Karte (${total})`,
    detail: `Manche MP3-Player brauchen dann nach dem Einschalten einige Sekunden. Solange kann die Box zu laut sein, ${ctx.profile === 'tng' ? '' : '„Fehler 255“ melden, '}null Titel finden oder ihren Startton auslassen. Wenn das vorkommt: kurze Titel zu einem zusammenfassen oder Ordner von der Karte nehmen, am besten unter ${MANY_FILES} Dateien.`,
  });
}

function checkRoot(scan: SdScan, add: (i: Issue) => void) {
  // Folder numbers in use or offered to a rename below, so two folders are never offered the same one.
  const claimed = new Set(scan.folders.map((f) => f.number));
  /** Numbers offered to a rename, with the folder that gets them. */
  const offered = new Map<number, string>();
  for (const e of scan.invalidFolders) {
    const n = Number(e.name);
    if (n >= 1 && n <= MAX_FOLDER && !claimed.has(n)) {
      claimed.add(n);
      offered.set(n, e.name);
      add({
        id: `invalid-folder:${e.name}`,
        severity: 'error',
        title: `Ordner „${e.name}“ wird nicht gefunden`,
        detail: `Ordner müssen zweistellig heißen. Die Box sucht „${folderName(n)}“.`,
        items: [`${e.name}/`],
        fix: { kind: 'rename-invalid-folder', name: e.name, to: n },
        fixLabel: `In ${folderName(n)} umbenennen`,
      });
    } else {
      add({
        id: `invalid-folder:${e.name}`,
        severity: 'warning',
        title: `Ordner „${e.name}“ wird nicht abgespielt`,
        detail: 'Die Box kennt nur die Ordner 01 bis 99 und die Ordner „mp3“ und „advert“ mit ihren Ansagen.',
        items: [`${e.name}/`],
      });
    }
  }

  // Audio folders with text after the number ("02 Bibi"). Without audio files it is some other folder.
  const named = scan.nearFolders.filter((x) => x.audio > 0);
  const blocked: SdNearFolder[] = [];
  for (const near of named) {
    const { entry, number: n, rest } = near;
    if (n < 1 || n > MAX_FOLDER || claimed.has(n)) {
      blocked.push(near);
      continue;
    }
    claimed.add(n);
    offered.set(n, entry.name);
    const target = folderName(n);
    add({
      id: `named-folder:${entry.name}`,
      severity: 'error',
      title: `Ordner „${entry.name}“ wird nicht abgespielt`,
      detail: `Die Box findet nur Ordner, die genau „${target}“ heißen, ohne Text dahinter. „${rest}“ wird beim Umbenennen der Titel.`,
      items: [`${entry.name}/`],
      fix: { kind: 'rename-invalid-folder', name: entry.name, to: n, title: rest },
      fixLabel: `In ${target} umbenennen`,
      help: NAMES_HELP,
    });
  }
  // The number is taken: which other one is right, only the user knows (the cards of the box point to numbers).
  for (const { entry, number: n } of blocked) {
    const other = offered.get(n);
    const why =
      n < 1 || n > MAX_FOLDER
        ? 'Die Box kennt nur die Ordner 01 bis 99 und die Ordner „mp3“ und „advert“ mit ihren Ansagen.'
        : other !== undefined
          ? `Die Box findet nur Ordner, die genau „${folderName(n)}“ heißen, und die Nummer ${folderName(n)} ist schon für den Ordner „${other}“ vorgesehen.`
          : `Die Box findet nur Ordner, die genau „${folderName(n)}“ heißen, und die Nummer ${folderName(n)} hat schon ein anderer Ordner.`;
    const free = nextFolderNumber(scan, claimed);
    if (free !== null) claimed.add(free);
    add({
      id: `named-folder:${entry.name}`,
      severity: 'warning',
      title: `Ordner „${entry.name}“ wird nicht abgespielt`,
      detail:
        free === null
          ? `${why} Auf der SD-Karte ist auch keine andere Nummer mehr frei.`
          : `${why} Frei ist zum Beispiel „${folderName(free)}“.`,
      items: [`${entry.name}/`],
      help: NAMES_HELP,
    });
  }

  // Folders of titles inside mp3 or advert: the box looks for 01 to 99 next to them only (forum 2223, 2266, 11097).
  for (const s of Object.values(scan.system)) {
    for (const { name, number: n } of s?.trackFolders ?? []) {
      const where = `${s!.dirName}/${name}/`;
      const issue = { id: `inner-folder:${s!.dirName}/${name}`, severity: 'error' as const, title: `Ordner „${name}“ liegt im Ordner ${s!.dirName}`, items: [where], help: NAMES_HELP };
      const rule = `Die Box sucht Titel nur in Ordnern, die direkt auf der SD-Karte liegen, neben „${s!.dirName}“. Hier findet sie diese Titel nicht.`;
      if (n !== null && !claimed.has(n)) {
        claimed.add(n);
        add({
          ...issue,
          detail: `${rule} Beim Verschieben bleiben die Titel, wie sie sind.`,
          fix: { kind: 'move-folder-out', dir: s!.dirName, name, to: n },
          fixLabel: `Neben ${s!.dirName} legen`,
        });
        continue;
      }
      const free = nextFolderNumber(scan, claimed);
      if (free !== null) claimed.add(free);
      add({
        ...issue,
        detail: `${rule}${n !== null ? ` Die Nummer ${folderName(n)} hat dort schon ein anderer Ordner.` : ''}${free === null ? '' : ` Abhilfe: ihn am Computer neben „${s!.dirName}“ legen und in eine freie Nummer umbenennen, zum Beispiel „${folderName(free)}“.`}`,
      });
    }
  }

  // Reported above or in checkSystem, so not again as "other files".
  const reported = new Set([...named.map((x) => x.entry.name), ...systemTypos(scan).map((t) => t.entry.name)]);
  const others = scan.rootOthers.filter((e) => !reported.has(e.name));
  if (others.length) {
    add({
      id: 'root-others',
      severity: 'info',
      title: 'Andere Dateien auf der SD-Karte',
      detail: 'Die Box ignoriert sie. Sie belegen nur Platz.',
      items: others.map((e) => (e.kind === 'directory' ? `${e.name}/` : e.name)),
    });
  }
}
