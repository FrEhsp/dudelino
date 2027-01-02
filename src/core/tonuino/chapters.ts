import { commercialSeriesIn } from '../sources/commercial';
import { normalizeSearch } from '../sources/text';
import type { CatalogFolder, FolderCard } from './catalog';

/**
 * A story in chapters on a card that plays „Hörspiel“: the box takes one title of the folder by chance, plays it and
 * stops. That is right for a folder of whole episodes and wrong for the chapters of one story, and the name of the
 * mode does not say so (forum 1674, 3581, 5752). The card pages say it in one line, with the mode that fits.
 *
 * Only what is sure: a hint on a folder of whole episodes would lead to the wrong mode. So the names have to say it,
 * or the same name has to go through many short titles, and nothing is said about songs, about titles as long as an
 * episode, and about folders whose titles or lengths nobody knows.
 */

export interface ChapterTrack {
  title?: string;
  durationSec?: number;
  album?: string;
}

const NUMBER = '(?:\\d{1,3}|[ivx]{1,5})';
/** Never the name of a whole episode: "Kapitel 3", "3. Kapitel", "Drittes Kapitel", "Chapter IV", "Szene 2", "2. Akt". */
const CHAPTER = new RegExp(`(?<!\\p{L})(?:(?:kapitel|kap\\.|chapter)(?!\\p{L})|(?:szene|scene|akt)\\s*${NUMBER}(?!\\p{L})|${NUMBER}\\.\\s*(?:szene|akt)(?!\\p{L}))`, 'iu');
/** "(3/12)", "[03 von 12]": one of a whole. */
const ONE_OF = /[([]\s*(\d{1,3})\s*(?:\/|von|of)\s*(\d{1,3})\s*[)\]]/i;
/** "Teil 3", "Part 2": parts of one story when they are short; whole parts of a series are as long as an episode. */
const PART = /(?<!\p{L})(?:teil|part|pt\.)\s*\d{1,3}(?!\d)/iu;
/** "Track 04": any CD, songs as well as a story. */
const TRACK = /(?<!\p{L})(?:track|spur)\s*\d{1,3}(?!\d)/iu;
/** A collection numbered through, each title whole. */
const COLLECTION = /geschichten|märchen|gute[- ]?nacht|sandm[aä]nn|witze?\b|lieder|songs?\b|podcast|folgen|wissen|nachrichten/i;
const EPISODE = /(?<!\p{L})(?:folge|episode|ep\.?|nr\.?|ausgabe)\s*$/iu;

/** As long as a whole episode: from here on "Teil 3" may be one. */
const EPISODE_SEC = 20 * 60;
/** One name through many titles is one story only when they are as many and as short as the tracks of a CD; the episodes of "Peppa" last five minutes, too (see onlySeries). */
const SHORT_SEC = 6 * 60;
const SHORT_TRACKS = 8;

const most = (n: number, of: number) => n * 2 > of;

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** What the title says without the number in front or behind: "Die Olchis 03" and "04 - Die Olchis" are "die olchis". Undefined when the number is an episode's. */
function stem(title: string): string | undefined {
  const s = title.trim().replace(/^\d{1,3}(?:[-.]\d{1,3})?(?!\d)[\s.)\-–_:]*/u, '');
  const m = /^(.*?)[\s(\-–_:#,]*(?<!\d)\d{1,3}(?:[-.]\d{1,3})?\)?$/u.exec(s);
  const name = (m ? m[1] : s).trim();
  if (m && EPISODE.test(name)) return undefined;
  return /\p{L}{2}/u.test(name) ? name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : undefined;
}

/** The name is a well-known series and nothing more: "Paw Patrol 03" may well be the third episode. */
function onlySeries(name: string): boolean {
  const s = commercialSeriesIn(name), n = normalizeSearch(name);
  return !!s && [...s.match, ...(s.alone ?? []), normalizeSearch(s.name)].some((m) => m === n || normalizeSearch(m) === n);
}

/** Whether these titles are the chapters of one story. `kind`: what the folder is noted as („Was ist drin?“). */
export function looksLikeChapters(tracks: readonly ChapterTrack[], kind?: CatalogFolder['kind']): boolean {
  if (tracks.length < 2 || kind === 'musik' || kind === 'lieder') return false;
  const titles = tracks.map((t) => t.title?.trim() ?? '');
  if (most(titles.filter((t) => CHAPTER.test(t)).length, tracks.length)) return true;
  const known = tracks.flatMap((t) => (t.durationSec ? [t.durationSec] : []));
  const length = most(known.length, tracks.length) ? median(known) : undefined;
  if (length !== undefined && length >= EPISODE_SEC) return false;
  const wholes = titles.map((t) => ONE_OF.exec(t)).flatMap((m) => (m && Number(m[1]) <= Number(m[2]) ? [Number(m[2])] : []));
  if (wholes.length > 2 && most(wholes.filter((n) => n === wholes[0] && n > 2).length, tracks.length)) return true;
  // From here on only with the lengths: a name alone may be a series.
  if (length === undefined) return false;
  if (tracks.length > 2 && most(titles.filter((t) => PART.test(t)).length, tracks.length)) return true;
  // And from here on only when the folder is noted as a story: "Track 1 to 12" is a CD of songs just as well, "Unit 1 to 10" a course.
  if (kind !== 'hoerspiel' && kind !== 'hoerbuch') return false;
  if (tracks.length > 2 && most(titles.filter((t) => TRACK.test(t)).length, tracks.length)) return true;
  if (tracks.length < SHORT_TRACKS || length > SHORT_SEC || new Set(tracks.map((t) => t.album ?? '')).size > 1) return false;
  const stems = titles.map(stem), first = stems.find(Boolean);
  return !!first && !COLLECTION.test(first) && !onlySeries(first) && stems.filter((s) => s === first).length >= tracks.length * 0.8;
}

/** What the card plays one of by chance, as the list knows it: the whole folder („Hörspiel“) or a part of it („Hörspiel von-bis“). */
function onCard(card: FolderCard, entry: CatalogFolder): ChapterTrack[] {
  if (card.mode === 1) return entry.tracks;
  const from = card.special ?? 0, to = card.special2 ?? 0;
  return entry.tracks.filter((t) => { const n = parseInt(t.file, 10); return n >= from && n <= to; });
}

/**
 * The card for a story in chapters, when `card` plays one chapter by chance; else undefined. „Hörbuch“ and not
 * „Album“: both play the folder in order, and a story is rarely heard to the end at once, so the box should go on
 * where it was. A part of a folder stays this part and gets „Album von-bis“: every box knows it, while „Hörbuch von-bis“
 * plays nothing before TNG 3.3.3, and remembers one place per folder only, which several parts would share.
 */
export function chapterCard(card: FolderCard, entry: CatalogFolder | undefined): Required<FolderCard> | undefined {
  if ((card.mode !== 1 && card.mode !== 7) || !entry || !looksLikeChapters(onCard(card, entry), entry.kind)) return undefined;
  if (card.mode === 1) return { mode: 5, special: 0, special2: 0 };
  return { mode: 8, special: card.special ?? 0, special2: card.special2 ?? 0 };
}

/** The line on the card pages. */
export const CHAPTERS_TEXT = 'Das sieht nach Kapiteln aus. „Hörspiel“ spielt nur eins davon, zufällig gewählt.';
