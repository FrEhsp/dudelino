/**
 * A look at the album as a whole before it goes to the card. Empty, unreadable and damaged files are caught file by
 * file already, and the same sound under two names by sameaudio.ts; here are
 * the gaps in the numbering an incomplete download leaves, and titles too
 * short to be more than a broken file.
 */
import type { DraftTrack } from './grouping';

/** A title of a few seconds in an album of long ones is a broken file, not a jingle. */
export const SHORT_SEC = 2;
const LONG_SEC = 20;

/** "03 Name.mp3", "3. Kapitel.mp3", "003-Name.mp3": the number in front of the file name. */
function leadingNumber(name: string): number | undefined {
  const m = /^(\d{1,3})(?=[\s._-])/.exec(name);
  return m ? Number(m[1]) : undefined;
}

const folderAndName = (path: string): [string, string] => [path.slice(0, path.lastIndexOf('/') + 1), path.slice(path.lastIndexOf('/') + 1)];

export interface Gap {
  /** The CD, when the album has more than one. */
  disc?: number;
  missing: number[];
}

/**
 * Numbers missing between 1 and the highest one (or the count the tags give,
 * "3/12"). Only when every title has a number and none twice: else the
 * numbering says nothing. And only when few are missing: someone who picked
 * three songs of an album meant to. `unusable`: files picked with them that
 * cannot go to the card (path as picked). They are not missing, the review
 * lists them with the reason.
 */
export function numberGaps(tracks: readonly DraftTrack[], unusable: readonly string[] = []): Gap[] {
  if (tracks.length < 2) return [];
  // Songs from several albums keep the numbers they had there.
  const albums = new Set(tracks.map((t) => t.info?.album?.trim().toLowerCase()).filter(Boolean));
  const fromTags = albums.size <= 1 && tracks.every((t) => t.info?.trackNo);
  const fromNames = !fromTags && tracks.every((t) => leadingNumber(t.source.name) !== undefined);
  if (!fromTags && !fromNames) return [];
  const discs = new Map<number, { nos: number[]; of: Set<number | undefined>; dirs: Set<string> }>();
  for (const t of tracks) {
    const disc = fromTags ? (t.info?.discNo ?? 1) : 1;
    const d = discs.get(disc) ?? { nos: [], of: new Set(), dirs: new Set() };
    d.dirs.add(folderAndName(t.source.relativePath ?? t.source.name)[0]);
    d.nos.push(fromTags ? t.info!.trackNo! : leadingNumber(t.source.name)!);
    d.of.add(fromTags ? t.info?.trackOf : undefined);
    discs.set(disc, d);
  }
  const out: Gap[] = [];
  for (const [disc, d] of discs) {
    const have = new Set(d.nos);
    if (have.size !== d.nos.length) return [];
    for (const [dir, name] of unusable.map(folderAndName)) if (d.dirs.has(dir)) have.add(leadingNumber(name) ?? 0);
    const of = d.of.size === 1 ? [...d.of][0] : undefined;
    const top = Math.max(...d.nos, of && of <= 255 ? of : 0);
    const missing: number[] = [];
    for (let n = 1; n <= top; n++) if (!have.has(n)) missing.push(n);
    if (missing.length && missing.length * 3 <= top) out.push({ disc: discs.size > 1 ? disc : undefined, missing });
  }
  return out;
}

/**
 * True when the titles stand as 1, 1, 2, 2, 3, 3: several CDs in one folder and neither folder, name nor tags tell
 * them apart, so they play mixed up. Two copies of one title are no second CD.
 */
export function discsMixed(tracks: readonly DraftTrack[]): boolean {
  // Songs from several albums keep the numbers they had there.
  if (new Set(tracks.map((t) => t.info?.album?.trim().toLowerCase()).filter(Boolean)).size > 1) return false;
  const nos = tracks.map((t) => t.info?.trackNo ?? leadingNumber(t.source.name));
  if (!nos.every((n, i) => n !== undefined && (i === 0 || n >= nos[i - 1]!))) return false;
  const titles = new Map<number, Set<string>>();
  tracks.forEach((t, i) => titles.set(nos[i]!, (titles.get(nos[i]!) ?? new Set()).add(t.title.trim().toLowerCase())));
  const twice = [...titles.values()].filter((x) => x.size > 1).length;
  return twice > 1 && twice * 2 > titles.size;
}

/** Titles shorter than SHORT_SEC, when the album has long ones besides. */
export function tooShort(tracks: readonly DraftTrack[]): DraftTrack[] {
  if (!tracks.some((t) => (t.info?.durationSec ?? 0) >= LONG_SEC)) return [];
  return tracks.filter((t) => t.info?.durationSec !== undefined && t.info.durationSec < SHORT_SEC);
}

/** "4", "4 und 7", "4, 7 und 9"; long lists end with how many more. */
export function listing(items: readonly string[], max = 5): string {
  if (items.length > max) return `${items.slice(0, max).join(', ')} und ${items.length - max} weitere`;
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} und ${items[items.length - 1]}` : (items[0] ?? '');
}
