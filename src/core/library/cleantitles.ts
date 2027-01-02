/**
 * "Namen aufräumen …": the titles of a folder that is on the card already,
 * without what downloads leave in them (cleanTrackTitle), without
 * "(Remastered 2011)", without the artist in front and without the track's
 * own number. The artist is the one of the folder, or the name that most
 * titles begin with ("Interpret - "). Only a proposal: the list shows both
 * names, and the user ticks.
 */
import { normalizeForMatch } from '../stickers/coversearch';
import { cleanTrackTitle, withoutRemaster } from './releasename';
import { isNamelessTitle } from './tidy';

export interface TitleRow {
  number: number;
  file: string;
  title: string;
  /** The title is only "Titel 3": there is nothing to clean. */
  untitled?: boolean;
}

export interface CleanTitle {
  number: number;
  file: string;
  was: string;
  title: string;
}

/** "01 - Lied", "01_Lied", "01. Lied", "12 - Lied"; not "1. Advent", "99 Luftballons". */
const NUMBER_IN_FRONT = /^(?:(0\d{1,2})[\s._)–—-]+|(\d{1,3})\s*[–—-]\s+)(?=\S)/u;
const ARTIST_IN_FRONT = /^(.+?)\s+[–—-]\s+(\S.*)$/u;
/** "Teil 1 - ", "CD 2 - ": parts of a work, not an artist. */
const PART_IN_FRONT = /^(?:teil|kapitel|folge|titel|track|spur|cd|disc|akt|szene|nr\.?|nummer)?\s*\d*$/iu;
const hasLetter = (s: string) => /\p{L}/u.test(s);

/** Without leftovers and without the track's own number in front. */
function tidied(row: TitleRow): string {
  const t = cleanTrackTitle(row.title).trim();
  const n = NUMBER_IN_FRONT.exec(t);
  return n && Number(n[1] ?? n[2]) === row.number && hasLetter(t.slice(n[0].length)) ? t.slice(n[0].length).trim() : t;
}

/**
 * The name most titles have in front of " - ", when no artist is noted:
 * "Rolf Zuckowski - In der Weihnachtsbäckerei". At least three titles; the
 * rest of them has to be a name of its own, "Momo - Kapitel 3" is not.
 */
export function artistInFront(rows: readonly TitleRow[]): string | undefined {
  const count = new Map<string, { name: string; titles: Set<string> }>();
  const named = rows.filter((r) => !r.untitled);
  for (const r of named) {
    const a = ARTIST_IN_FRONT.exec(tidied(r));
    const key = a && !PART_IN_FRONT.test(a[1]) && hasLetter(a[1]) && hasLetter(a[2]) && !isNamelessTitle(a[2]) && !PART_IN_FRONT.test(a[2]) ? normalizeForMatch(a[1]) : '';
    if (!key) continue;
    const c = count.get(key) ?? { name: a![1].trim(), titles: new Set<string>() };
    c.titles.add(normalizeForMatch(a![2]));
    count.set(key, c);
  }
  const best = [...count.values()].sort((x, y) => y.titles.size - x.titles.size)[0];
  return best && best.titles.size >= 3 && best.titles.size * 2 > named.length ? best.name : undefined;
}

function cleanTitle(row: TitleRow, artists: readonly string[]): string {
  let t = withoutRemaster(cleanTrackTitle(row.title));
  // Twice: "01 - Bummelkasten - Rolltreppenmax", "Bummelkasten - 01 - Rolltreppenmax".
  for (let i = 0; i < 2; i++) {
    const n = NUMBER_IN_FRONT.exec(t);
    if (n && Number(n[1] ?? n[2]) === row.number && hasLetter(t.slice(n[0].length))) t = t.slice(n[0].length).trim();
    const a = ARTIST_IN_FRONT.exec(t);
    if (a && artists.includes(normalizeForMatch(a[1])) && hasLetter(a[2])) t = a[2].trim();
  }
  return t;
}

/** The titles that would change, in the order of the rows. */
export function cleanTitles(rows: readonly TitleRow[], artist?: string): CleanTitle[] {
  const who = [artist, artistInFront(rows)].map((a) => normalizeForMatch(a ?? '')).filter(Boolean);
  return rows.flatMap((r) => {
    if (r.untitled) return [];
    const title = cleanTitle(r, who);
    return title && title !== r.title.trim() ? [{ number: r.number, file: r.file, was: r.title, title }] : [];
  });
}
