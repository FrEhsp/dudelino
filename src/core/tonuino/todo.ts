// „Noch zu tun“: what the user should look at, the broken things first, the same finding in many folders as one group.
// One wording per finding, so the list, the folder and „SD-Karte prüfen“ call the same thing by the same name.
import { folderChanges, type CatalogFolder, type ShelfItem } from './catalog';
import type { HealthReport, Issue } from './health';
import type { SdFolder } from './sd';
import { sdWords } from './sdwords';

export interface TodoItem {
  /** Folder number; missing for what concerns the whole card. */
  folder?: number;
  /** What is special here, beyond the title of the group: „Es fehlt Titel 004“, „2 neue Titel ohne Namen“. May be empty. */
  detail: string;
  /** The finding of the health check, when it comes from there. */
  issue?: Issue;
}

export interface TodoGroup {
  /** 'changed', 'missing', 'unknown', 'interrupted', 'empty', 'no-audio', else the kind of issue ('gap', 'temp' …). */
  kind: string;
  severity: 'error' | 'warning';
  title: string;
  items: TodoItem[];
}

export const TODO_TITLES = {
  interrupted: 'Übertragung abgebrochen',
  missing: 'Fehlt auf der SD-Karte',
  changed: 'Außerhalb von Dudelino geändert',
  unknown: 'Mit einem anderen Programm kopiert',
} as const;

/** Titles for groups whose issues count something in their own title („3 leere Dateien“). */
const MIXED_TITLES: Record<string, string> = { 'empty-tracks': 'Leere Dateien', 'unfinished-tracks': 'Nur halb kopierte Titel' };

/** The title of an issue without the folder in front: „Ordner 05: Titelnummern fehlen“ → „Titelnummern fehlen“. */
export function issueTitle(issue: Pick<Issue, 'title' | 'folder'>): string {
  const t = issue.folder === undefined ? issue.title : issue.title.replace(/^Ordner \d+:?\s+/, '');
  return sdWords(t.charAt(0).toUpperCase() + t.slice(1));
}

const counted = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

/** What changed in the folder since Dudelino last noted it, in a few words. Empty when only the size as a whole differs. */
export function folderChangeText(folder: SdFolder, entry: CatalogFolder): string {
  const c = folderChanges(folder, entry);
  // A file of 0 bytes is empty, not swapped (like „SD-Karte prüfen“).
  const size = new Map(folder.tracks.map((t) => [t.name, t.size]));
  const empty = c.replaced.filter((n) => size.get(n) === 0).length;
  const swapped = c.replaced.length - empty;
  return [
    c.added.length ? counted(c.added.length, '1 neuer Titel ohne Namen', 'neue Titel ohne Namen') : '',
    c.missing.length === 1 ? `Titel ${parseInt(c.missing[0].file, 10)} nicht mehr da` : c.missing.length ? `${c.missing.length} Titel nicht mehr da` : '',
    empty ? counted(empty, 'eine leere Datei', 'leere Dateien') : '',
    swapped ? counted(swapped, '1 Titel ausgetauscht', 'Titel ausgetauscht') : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The groups of „Noch zu tun“, the worst first: broken things, files left by a card test, a transfer cut off, folders
 * that are gone, changed elsewhere, copied by another program. A folder stands in one place only, except when several things in it are broken.
 * Left out: missing announcements (a banner of their own), `busy` folders (their files get new numbers right now, or wait
 * in a helper folder after an interrupted change, which is one finding for all of them), and
 * unnamed folders while the list of names is unreadable (`namesUnreadable`; that has a banner too).
 */
export function todoGroups(
  shelf: readonly ShelfItem[],
  report: HealthReport | undefined,
  opts: { interrupted?: readonly number[]; busy?: ReadonlySet<number>; namesUnreadable?: boolean } = {},
): TodoGroup[] {
  const groups = new Map<string, TodoGroup>();
  const add = (kind: string, severity: TodoGroup['severity'], title: string, item: TodoItem) => {
    const g = groups.get(kind);
    if (g) g.items.push(item);
    else groups.set(kind, { kind, severity, title, items: [item] });
  };
  const errors = (report?.issues ?? []).filter((i) => i.severity === 'error' && i.id !== 'system-missing' && !(i.folder !== undefined && opts.busy?.has(i.folder)));
  // What concerns the whole card before single folders.
  for (const i of [...errors.filter((x) => x.folder === undefined), ...errors.filter((x) => x.folder !== undefined)]) {
    const missing = i.id.startsWith('gap:') ? (/^.*?\d(?: …)?(?=\.)/.exec(i.detail)?.[0] ?? '') : '';
    add(i.folder === undefined ? i.id : i.id.split(':')[0], 'error', issueTitle(i), { folder: i.folder, detail: missing, issue: i });
  }
  for (const g of groups.values()) {
    if (!g.items.some((x) => issueTitle(x.issue!) !== g.title)) continue;
    for (const x of g.items) x.detail ||= issueTitle(x.issue!);
    g.title = MIXED_TITLES[g.kind] ?? g.title;
  }
  // Left by a card test that was cut off: they may fill the whole card.
  const leftover = (report?.issues ?? []).find((i) => i.id === 'test-files' && i.fix);
  if (leftover) add(leftover.id, 'warning', issueTitle(leftover), { detail: '', issue: leftover });
  const seen = new Set(errors.map((i) => i.folder));
  // An empty folder is not „copied“: it says so, like „SD-Karte prüfen“, and has a repair there.
  const empty = new Map((report?.issues ?? []).filter((i) => i.id.startsWith('empty:')).map((i) => [i.folder, i]));
  const kindOf = (s: ShelfItem): keyof typeof TODO_TITLES | null => {
    if (opts.interrupted?.includes(s.number)) return 'interrupted';
    if (opts.busy?.has(s.number)) return null;
    if (s.state === 'missing') return 'missing';
    if (s.state === 'changed' && s.folder && s.entry) return 'changed';
    return s.state === 'unknown' && !opts.namesUnreadable ? 'unknown' : null;
  };
  const rest = shelf.filter((s) => !seen.has(s.number)).map((s) => [s, kindOf(s)] as const);
  for (const kind of ['interrupted', 'missing', 'changed', 'unknown'] as const) {
    for (const [s, k] of rest) {
      const issue = k === 'unknown' ? empty.get(s.number) : undefined;
      if (k !== kind) continue;
      if (issue) add(issue.fix ? 'empty' : 'no-audio', 'warning', issueTitle(issue), { folder: s.number, detail: '', issue });
      else add(kind, 'warning', TODO_TITLES[kind], { folder: s.number, detail: kind === 'changed' ? folderChangeText(s.folder!, s.entry!) : '' });
    }
  }
  return [...groups.values()];
}
