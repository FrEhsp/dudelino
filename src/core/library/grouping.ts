import type { ByteSource } from '../../platform/types';
import { cutsFromChapters } from '../audio/silence';
import type { TrimEdit } from '../audio/trimedit';
import type { TrackOrigin } from '../sources/origin';
import type { ContentKind } from '../tonuino/catalog';
import { MAX_TRACKS } from '../tonuino/sd';
import { extensionOf, type TrackInfo } from './tags';
import { normalizeForMatch } from '../stickers/coversearch';
import { pickArtist, tidyName, titlesFromArtistField } from './tidy';
import { cleanDownloadName, cleanTrackTitle, copyMark, stripVideoIds, withoutRemaster } from './releasename';

/**
 * Turns a pile of dropped files into albums: one album per TonUINO folder.
 *
 * A folder is one album. Its subfolders with files are albums
 * of their own, disc folders ("CD 1", "CD 2") belong together. The tags give
 * the names and the order. Whole albums lying side by side in one folder can
 * be taken apart afterwards (splitByAlbum); downloads whose album is given
 * go by that.
 */

export interface InputFile {
  source: ByteSource;
  info?: TrackInfo;
  /** Why the file cannot be used (not audio, damaged, a format this computer cannot convert), in words for the user. */
  error?: string;
  /** Source and licence of a file from "Entdecken". */
  origin?: TrackOrigin;
  /** The album comes from the app (a list, a web page), not from the file's own tag: files go by it, wherever they lie. */
  albumGiven?: boolean;
}

export interface DraftTrack {
  source: ByteSource;
  info?: TrackInfo;
  title: string;
  /** The title is a guess (from the artist field or a shop's track list), shown as "automatisch erkannt" until someone edits it. */
  titleAuto?: boolean;
  origin?: TrackOrigin;
  /** A whole album in one file: where its tracks start and what they are called (see albumcut.ts). */
  albumCuts?: AlbumCuts;
  /**
   * Cut before it went to the card („Zuschneiden …“ in the list, src/core/library/trimmed.ts):
   * `source` and `info` are the cut file in memory, this is the file as it came and the edit, to cut it again.
   */
  trimmed?: TrimmedFrom;
}

/** A title as it was before „Zuschneiden …“: the picked file and what was cut. */
export interface TrimmedFrom {
  source: ByteSource;
  info?: TrackInfo;
  albumCuts?: AlbumCuts;
  edit: TrimEdit;
}

/** The tracks of an album that came as one file, with the cuts already moved into the pauses. */
export interface AlbumCuts {
  /** Where the track list came from: "iTunes", "MusicBrainz" or "Cue-Datei". */
  from: string;
  /** In order; the first starts at 0. */
  tracks: { title: string; startSec: number }[];
}

/** "tracks": a file with albumCuts is cut at them, other long files at pauses. */
export type SplitMode = 'none' | 'chapters' | 'pauses' | 'tracks';

export interface AlbumDraft {
  id: string;
  title: string;
  artist?: string;
  kind: ContentKind;
  tracks: DraftTrack[];
  /** Cover found in the tags. */
  cover?: { data: Uint8Array; mimeType: string };
  durationSec?: number;
  /** How to cut long files (see isLongTrack) into shorter tracks. */
  split: SplitMode;
  /** Approximate track length in minutes when cutting at pauses. */
  splitMinutes: number;
  /** Part n of an album that had more than 255 tracks. */
  part?: { index: number; of: number };
  /** The publisher allows no changes: the files go to the card byte for byte (no loudness, tags, cutting or converting). */
  unchanged?: boolean;
}

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

/** "CD2 - 03 Name", "Track 03 Name", "03. Name": disc, number and what stands between number and name. */
const NUMBER_FRONT = /^\s*(?:(?:cd|disc|disk)[\s_-]*(\d{1,2})\s*[-_.\s]\s*)?(track\s*)?(\d{1,3})(?=[\s\-_.)]|$)(\s*[-_.)]*\s*)/i;
/** "1-03 Name": disc and number. "24-12-2020 …" is a date. */
const PAIR_FRONT = /^\s*(\d{1,2})[-.](\d{2,3})(?![\d]|[-.]\d)(?=[\s\-_.)]|$)(\s*[-_.)]*\s*)/;

/** The name without ending and video id ("_" of the id would become a space later). */
function bareName(name: string): string {
  const file = name.replace(/\.[^.]+$/, '');
  return stripVideoIds(file) || file;
}

const spaced = (s: string) => s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

/** "01 - Intro_Teil 1.mp3" → "Intro Teil 1". Any number in front goes; titlesFromFileNames looks at the whole folder. */
export function titleFromFileName(name: string): string {
  const base = bareName(name);
  return spaced(base.replace(NUMBER_FRONT, '') || base) || base;
}

/** The place a file name gives itself: "CD2 - 03 Name", "1-03 Name", "03 Name". */
interface NameMark {
  disc?: number;
  no: number;
  /** "CD", "Track" or a zero in front: a place, never part of a title like "99 Luftballons". */
  sure: boolean;
  /** How the number is set off, for comparing ("1. Advent" is not numbered like "2 Enten"). */
  sep: string;
  rest: string;
}

/** The marks of the files of one folder. "1-03" is disc and number only when every file is named so (or has "03" behind). */
function nameMarks(names: readonly string[]): (NameMark | undefined)[] {
  const bases = names.map(bareName);
  const pairs = bases.map((b) => PAIR_FRONT.exec(b));
  const allPairs = pairs.every(Boolean);
  return bases.map((b, i) => {
    const p = pairs[i];
    if (p && Number(p[1]) > 0 && (allPairs || p[2].startsWith('0'))) return { disc: Number(p[1]), no: Number(p[2]), sure: true, sep: '-', rest: b.slice(p[0].length) };
    const m = NUMBER_FRONT.exec(b);
    if (!m) return undefined;
    return { ...(m[1] ? { disc: Number(m[1]) } : {}), no: Number(m[3]), sure: !!m[1] || !!m[2] || /^0\d/.test(m[3]), sep: m[4].trim() || (m[4] ? ' ' : ''), rest: b.slice(m[0].length) };
  });
}

/** A number this far above the one before it does not go on counting ("80 …", "99 Luftballons"). */
const NUMBER_GAP = 15;

/**
 * Titles from the file names of one folder. The number in front goes when it
 * is the file's place: "01 Lied", or "1 Lied" where all files count from 1.
 * "99 Luftballons" and "3 Chinesen mit dem Kontrabass" keep theirs. Names
 * that differ only by the number ("01 Kapitel", "02 Kapitel") keep it, too.
 * `trackNos`: the numbers of the tags; `discs`: the discs of the folders, each counts for itself.
 */
export function titlesFromFileNames(names: readonly string[], trackNos: readonly (number | undefined)[] = [], discs: readonly string[] = []): string[] {
  const marks = nameMarks(names);
  const numbers = [...new Set(marks.flatMap((m) => (m ? [m.no] : [])))].sort((a, b) => a - b);
  const every = marks.every(Boolean) && new Set(marks.map((m, i) => `${discs[i]}/${m!.disc}/${m!.no}`)).size === marks.length;
  const zeros = marks.some((m) => m?.sure);
  // Without any "01": all files count from 1, written the same way, or a long row without gaps.
  const row = numbers.length > 1 && numbers[numbers.length - 1] - numbers[0] === numbers.length - 1;
  // Some files picked from it ("1 Eins", "3 Drei"): from 1 on without a leap. "1 kleiner Frosch" and "3. Advent" belong together.
  const picked = numbers.length > 1 && numbers[0] === 1 && numbers.every((n, i) => !i || n - numbers[i - 1] <= NUMBER_GAP) && marks.every((m) => m && m.sep !== '.' && !/^\s*\p{Ll}/u.test(m.rest));
  const counted = every && new Set(marks.map((m) => m!.sep)).size === 1 && ((numbers[0] === 1 && numbers[1] === 2) || picked || (row && numbers.length > 3));
  const isPlace = (m: NameMark, i: number): boolean => {
    if (m.sure) return true;
    // "1. Advent" may be track 1 by its tag as well.
    if (trackNos[i] === m.no && m.sep !== '.') return true;
    const before = numbers[numbers.indexOf(m.no) - 1];
    if (zeros) return before !== undefined && m.no - before <= (every ? NUMBER_GAP : 1);
    return counted && (before === undefined || m.no - before <= NUMBER_GAP);
  };
  const full = names.map((n) => spaced(bareName(n)) || bareName(n));
  const short = marks.map((m, i) => (m && spaced(m.rest) && isPlace(m, i) ? spaced(m.rest) : full[i]));
  const same = new Map<string, Set<string>>();
  short.forEach((t, i) => same.set(t.toLowerCase(), (same.get(t.toLowerCase()) ?? new Set()).add(full[i].toLowerCase())));
  return short.map((t, i) => (same.get(t.toLowerCase())!.size > 1 ? full[i] : t));
}

const BARE_DISC = /^(?:cd|disc|disk|teil|part)[\s._-]*(\d+)(?:\s*(?:von|of)\s*\d+)?$/i;
/** "HP1", "Harry Potter 1 - CD 02": the disc behind the name. */
const DISC_BEHIND = /^(.*?\S)[\s._-]*[([]?\s*\b(?:cd|disc|disk)[\s._-]*(\d{1,2})(?:\s*(?:von|of)\s*\d{1,2})?\s*[)\]]?$/i;

/** Folders that collect all sorts of things: their name says nothing about loose files picked from them. */
const COLLECTING = /^(?:downloads?|musik|music|desktop|schreibtisch|dokumente|documents|tmp|temp|home|neuer ordner)$/i;

interface Place {
  /** The folder the file lies in, disc folders left out; undefined when nobody knows. */
  folder?: string;
  /** The folder itself, with its disc. */
  dir?: string;
  /** From the folders, outermost first: "Teil 2/CD 1" is [2, 1]. */
  disc?: number[];
  /** Picked alone, not with its folder. */
  loose?: boolean;
}

/** The user's own folder ("/home/anna", "C:/Users/anna"): its name is the user's. */
const HOME = /^(?:(?:\/var)?\/home\/[^/]+|\/root|(?:[a-z]:)?\/users\/[^/]+)$/i;

/** "Bibi Blocksberg/CD 2/01.mp3" → "Bibi Blocksberg", disc 2. */
function placeOf(source: ByteSource): Place {
  const loose = !source.relativePath?.includes('/');
  const parts = (loose ? (source.path ?? '').replace(/\\/g, '/') : source.relativePath!).split('/').slice(0, -1);
  if (!parts.some(Boolean)) return { loose };
  const dir = parts.join('/');
  let disc: number[] | undefined;
  while (parts.length && BARE_DISC.test(parts[parts.length - 1].trim())) disc = [Number(BARE_DISC.exec(parts.pop()!.trim())![1]), ...(disc ?? [])];
  // Nothing but "CD 1" is known: then that is the folder.
  if (!parts.some(Boolean)) return { folder: dir, dir, loose };
  const behind = disc === undefined ? DISC_BEHIND.exec(parts[parts.length - 1].trim()) : null;
  if (behind) {
    disc = [Number(behind[2])];
    parts[parts.length - 1] = behind[1].trim();
  }
  return { folder: parts.join('/'), dir, disc, loose };
}

/** The disc behind an album's name: "Buch (CD 1)", "Buch - Disc 2 von 3". */
const DISC_IN_ALBUM = /[\s,;:([-]+(?:cd|disc|disk)[\s._-]*(\d{1,2})(?:\s*(?:\/|von|of)\s*\d{1,2})?\s*[)\]]?$/i;
/** "Buch (CD 1)", "Buch - Disc 2 von 3" → "Buch". */
const withoutDisc = (album: string) => album.replace(DISC_IN_ALBUM, '').trim() || album;

/** An album tag for comparing: without the disc behind it, case and punctuation. */
function albumTagKey(f: { info?: TrackInfo }): string | undefined {
  const album = tidyName(f.info?.album);
  if (!album) return undefined;
  return normalizeForMatch(withoutDisc(album)) || album.toLowerCase();
}

/** The name in the album tags. With several discs at hand "Buch CD1" is "Buch"; one disc alone keeps its name. */
function albumTagName(files: readonly { source: ByteSource; info?: TrackInfo }[]): string | undefined {
  const names = files.map((f) => tidyName(f.info?.album)).filter((n): n is string => !!n);
  const discs = new Set(names).size > 1 || new Set(files.map((f) => discOf(f).join('/'))).size > 1;
  return mostCommon(discs ? names.map(withoutDisc) : names);
}

/** The album tag all files that have one share, when most files have one. */
function commonAlbum(files: readonly { info?: TrackInfo }[]): string | undefined {
  const keys = files.map(albumTagKey).filter((k): k is string => !!k);
  return keys.length * 2 > files.length && new Set(keys).size === 1 ? keys[0] : undefined;
}

/**
 * The disc of a file. Its folder ("CD 2") knows better than a tag, which
 * says 1/1 on every disc read in by itself; then "CD2 - 01.mp3", then the
 * album "Buch CD 2", then the disc of the tag.
 */
function discOf(f: { source: ByteSource; info?: TrackInfo }, mark = nameMarks([f.source.name])[0]): number[] {
  const said = placeOf(f.source).disc ?? (mark?.disc === undefined ? undefined : [mark.disc]);
  if (said) return said;
  const album = DISC_IN_ALBUM.exec(tidyName(f.info?.album) ?? '');
  return [album ? Number(album[1]) : (f.info?.discNo ?? 1)];
}

const byDisc = (a: readonly number[], b: readonly number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
};

/** The tracks of `more` with those of `album`, each in the order they have there: in front when they are all from an earlier disc, else behind. */
export function joinTracks(album: readonly DraftTrack[], more: readonly DraftTrack[]): DraftTrack[] {
  const before = more.every((m) => album.every((t) => byDisc(discOf(m), discOf(t)) < 0));
  return before ? [...more, ...album] : [...album, ...more];
}

const byPath = (a: { source: ByteSource }, b: { source: ByteSource }) => collator.compare(a.source.relativePath ?? a.source.name, b.source.relativePath ?? b.source.name);

/** True when no two files have the same place (disc and number) and every one has a number. */
function numbered(files: readonly { source: ByteSource; info?: TrackInfo }[]): boolean {
  const seen = new Set(files.map((f) => (f.info?.trackNo === undefined ? '' : `${discOf(f).join('/')}#${f.info.trackNo}`)));
  return !seen.has('') && seen.size === files.length;
}

/**
 * True when the numbers in this order start over again and again (1 2 3 1 2 3):
 * several discs in one folder without a word about it, the files in the right order.
 */
function startsOver(numbers: readonly number[]): boolean {
  const first = Math.min(...numbers);
  const again = numbers.filter((n) => n === first).length;
  return again > 1 && numbers[0] === first && numbers.every((n, i) => i === 0 || n === first || n > numbers[i - 1]);
}

/**
 * The files of one album in playing order: by disc and track number while
 * the numbers are those of one album; songs from many albums (a folder of
 * favourites, each with the number it had elsewhere) by file name. Numbers
 * that come twice on a disc give way to those of the file names, or to the
 * names' order where they start over.
 */
function inOrder<T extends { source: ByteSource; info?: TrackInfo }>(files: readonly T[]): T[] {
  const albums = new Map<string, T[]>();
  for (const f of files) albums.set(albumTagKey(f) ?? '', [...(albums.get(albumTagKey(f) ?? '') ?? []), f]);
  if (albums.size > 1 && !commonAlbum(files)) {
    // Whole albums side by side: one after the other.
    if (wholeAlbums(files)) return [...albums.entries()].sort((a, b) => collator.compare(a[0], b[0])).flatMap(([, g]) => inOrder(g));
    if (!numbered(files) || nameMarks(files.map((f) => f.source.name)).some(Boolean)) return [...files].sort(byPath);
  }
  const marks = nameMarks(files.map((f) => f.source.name));
  const allDiscTags = files.every((f) => f.info?.discNo !== undefined);
  // Within one disc folder the tags may still tell discs apart ("Box CD 1" with two of them in it).
  const rows = files.map((f, i) => {
    const disc = [...discOf(f, marks[i]), ...(allDiscTags ? [f.info!.discNo!] : [])];
    return { f, disc, tag: f.info?.trackNo ?? marks[i]?.no, name: marks[i]?.no };
  });
  type Row = (typeof rows)[number];
  const sorted = (no?: (r: Row) => number) => [...rows].sort((a, b) => byDisc(a.disc, b.disc) || (no ? no(a) - no(b) : 0) || byPath(a.f, b.f));
  const every = (no: (r: Row) => number | undefined) => rows.every((r) => no(r) !== undefined);
  const once = (no: (r: Row) => number | undefined) => every(no) && new Set(rows.map((r) => `${r.disc.join('/')}#${no(r)}`)).size === rows.length;
  const common = !!commonAlbum(files);
  // The number of the tag, or of the file name: only when every file has one, else some would jump the queue.
  const tags = common || files.every((f) => f.info?.trackNo === undefined) || files.every((f) => f.info?.trackNo !== undefined);
  let out = sorted();
  if (tags && once((r) => r.tag)) out = sorted((r) => r.tag!);
  else if (once((r) => r.name)) out = sorted((r) => r.name!);
  else if (common && every((r) => r.tag)) {
    const discs = new Map<string, number[]>();
    for (const r of out) discs.set(r.disc.join('/'), [...(discs.get(r.disc.join('/')) ?? []), r.tag!]);
    // One file twice in an album (a second download) does not make its numbers worthless.
    if (![...discs.values()].some(startsOver)) out = sorted((r) => r.tag!);
  }
  return out.map((r) => r.f);
}

/**
 * True when the files are several whole albums: every one has an album tag,
 * and each album is one long file or at least three titles numbered without
 * gaps. A folder of favourites holds one or two songs of an album.
 */
function wholeAlbums(files: readonly { source: ByteSource; info?: TrackInfo }[]): boolean {
  const albums = new Map<string, (typeof files)[number][]>();
  for (const f of files) {
    const key = albumTagKey(f);
    if (!key) return false;
    albums.set(key, [...(albums.get(key) ?? []), f]);
  }
  if (albums.size < 2) return false;
  return [...albums.values()].every((g) => {
    if (g.length === 1) return (g[0].info?.durationSec ?? 0) > LONG_TRACK_SEC;
    if (g.length < 3 || !numbered(g)) return false;
    const discs = new Map<string, number[]>();
    for (const f of g) discs.set(discOf(f).join('/'), [...(discs.get(discOf(f).join('/')) ?? []), f.info!.trackNo!]);
    return [...discs.values()].every((nos) => Math.max(...nos) - Math.min(...nos) + 1 === nos.length);
  });
}

/**
 * Which tracks keep their loudness to each other („Gleiche Lautstärke“): the
 * same key for the same album. An album was mixed as a whole, a quiet song
 * in it is meant to be quiet. Songs picked from many albums were not: each
 * is brought to the level by itself, two of one album together. Different
 * artists without an album say the same of songs, but not of a story, where
 * the artist may be who reads the chapter.
 */
export function loudnessGroups(album: Pick<AlbumDraft, 'tracks' | 'kind'>): string[] {
  const { tracks, kind } = album;
  const together = tracks.map(() => '');
  if (commonAlbum(tracks)) return together;
  const albums = tracks.map(albumTagKey);
  const artists = new Set(tracks.map((t) => normalizeForMatch(tidyName(t.info?.artist) ?? '')).filter(Boolean));
  const story = kind === 'hoerspiel' || kind === 'hoerbuch';
  if (new Set(albums.filter(Boolean)).size < 2 && (story || artists.size < 2)) return together;
  // "Greatest Hits" is the name of many albums.
  return tracks.map((t, i) => (albums[i] ? `album:${albums[i]}|${normalizeForMatch(tidyName(t.info?.albumArtist) ?? (story ? '' : tidyName(t.info?.artist)) ?? '')}` : `title:${i}`));
}

function mostCommon(values: (string | undefined)[]): string | undefined {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | undefined;
  let n = 0;
  for (const [v, c] of counts) if (c > n) [best, n] = [v, c];
  return best;
}

/** Songs for children by their names: "Weihnachtsbäckerei", "Laternenlied". Only asked about short tracks. */
const KIDS_SONGS = /weihnacht|advent|nikolaus|schneeflöckchen|laterne|kinderlied|(?<!f)lied(?:er|chen)?\b/i;

/** Genres of music, as tags and stores name them. */
const MUSIC_GENRES = /pop|rock|jazz|klassik|classical|soundtrack|schlager|folk|country|metal|indie|dance|electro|techno|house|hip ?hop|rap|r&b|soul|blues|reggae|punk|musical|latin|world|instrumental|alternative/;

/** What a name says about the album: "Hörbücher", "Hörspiele", "Schlaflieder", "Musik". Spoken words first, a name may hold both. */
function kindFromName(name: string): ContentKind | undefined {
  const n = name.toLowerCase();
  if (/hörspiel|hoerspiel/.test(n)) return 'hoerspiel';
  if (/hörb[uü]ch|hoerbu(e)?ch|audio ?book/.test(n)) return 'hoerbuch';
  if (/kinderlied|(?<!\bf)lieder/.test(n)) return 'lieder'; // not "Flieder"
  if (/\b(musik|music|songs?|hits|playlist|mixtape)\b/.test(n)) return 'musik';
  return undefined;
}

/**
 * Guesses what an album is: from the genre tag, then from its own name
 * (`name`: its folder and title, e.g. "Kinderlieder zum Mitsingen"), then
 * from long tracks and chapters, then from the folders around it
 * (`around`, innermost first: a book in "Musik/Hörbücher/…" is no music;
 * a collecting folder like "Musik" alone tells nothing), then from short tracks.
 */
export function guessKind(tracks: DraftTrack[], name = '', around: readonly string[] = []): ContentKind {
  const genre = mostCommon(tracks.map((t) => t.info?.genre?.toLowerCase())) ?? '';
  if (/hörspiel|hoerspiel|radio ?play/.test(genre)) return 'hoerspiel';
  if (/hörbuch|hoerbuch|audiobook|audio book|spoken|lesung|speech/.test(genre)) return 'hoerbuch';
  if (/kinderlied|children|kids|kinder/.test(genre)) return 'lieder';
  if (MUSIC_GENRES.test(genre)) return 'musik';
  const named = kindFromName(name);
  if (named) return named;
  // "Kapitel 1", "Kapitel 2": a book, however short the chapters are.
  const half = (re: RegExp) => tracks.filter((t) => re.test(t.title)).length * 2 > tracks.length;
  if (half(/\b(?:kapitel|chapter)\b/i)) return 'hoerbuch';
  const durations = tracks.map((t) => t.info?.durationSec).filter((d): d is number => d !== undefined);
  const total = durations.reduce((a, b) => a + b, 0);
  const avg = durations.length ? total / durations.length : 0;
  if (avg > 12 * 60 || (tracks.length <= 3 && total > 40 * 60)) return 'hoerbuch';
  if (tracks.some((t) => t.info?.chapters?.length)) return 'hoerbuch';
  for (const folder of around) {
    const kind = kindFromName(folder);
    // "Musik" or "Music" around an album is where everything lands, Hörspiele too: it says nothing about this one.
    if (kind && kind !== 'musik') return kind;
  }
  // "Folge 12", "Teil 3": an episode or a story in parts.
  if (/\b(?:folge|episode)\s*\d+/i.test(name) || half(/\b(?:folge|teil|szene|akt)\s*\d+/i)) return 'hoerspiel';
  if (durations.length && avg < 6 * 60) {
    const who = tracks.map((t) => `${t.info?.artist ?? ''} ${t.info?.albumArtist ?? ''}`).join(' ');
    if (tracks.length >= 2 && (KIDS_SONGS.test(name) || half(KIDS_SONGS) || /kinderchor|kinderlied/i.test(who))) return 'lieder';
    // Songs are short: two or three of them are music, too. One short file may be anything.
    if (tracks.length >= 2) return 'musik';
  }
  return 'hoerspiel';
}

/**
 * Whether the files themselves say that this is a story: genre, name,
 * "Kapitel 3", or tracks as long as no song. guessKind also says
 * "Hörspiel" when nothing tells.
 */
export function tellsStory(tracks: readonly DraftTrack[], name = ''): boolean {
  const story = (k: ContentKind | undefined) => k === 'hoerspiel' || k === 'hoerbuch';
  if (/hörspiel|hoerspiel|radio ?play|hörbuch|hoerbuch|audiobook|audio book|spoken|lesung|speech/.test(mostCommon(tracks.map((t) => t.info?.genre?.toLowerCase())) ?? '')) return true;
  if (story(kindFromName(name)) || /\b(?:folge|episode)\s*\d+/i.test(name)) return true;
  if (tracks.filter((t) => /\b(?:kapitel|chapter)\b|\b(?:folge|teil|szene|akt)\s*\d+/i.test(t.title)).length * 2 > tracks.length) return true;
  const durations = tracks.map((t) => t.info?.durationSec).filter((d): d is number => d !== undefined);
  return durations.length > 0 && durations.reduce((a, b) => a + b, 0) / durations.length >= 6 * 60;
}

let draftCounter = 0;

/** The files that become one album each. */
function piles(files: readonly InputFile[]): InputFile[][] {
  const groups = new Map<string, InputFile[]>();
  const put = (key: string, f: InputFile) => {
    const g = groups.get(key);
    if (g) g.push(f);
    else groups.set(key, [f]);
  };
  for (const f of files) {
    const album = tidyName(f.info?.album);
    const place = placeOf(f.source);
    if (album && (f.albumGiven || f.origin)) put(`tag:${(f.info?.albumArtist ?? '').toLowerCase()}|${album.toLowerCase()}`, f);
    else put(place.folder ? `dir:${place.folder.toLowerCase()}` : 'loose', f);
  }

  // "CD 1" … "CD 9" of a box holding another album each: no discs of one album.
  const out: InputFile[][] = [];
  for (const [key, g] of groups) {
    const dirs = new Map<string, InputFile[]>();
    for (const f of g) dirs.set(placeOf(f.source).dir ?? '', [...(dirs.get(placeOf(f.source).dir ?? '') ?? []), f]);
    const albums = [...dirs.values()].map((d) => (d.every((f) => albumTagKey(f)) ? commonAlbum(d) : undefined));
    const apart = !key.startsWith('tag:') && dirs.size > 1 && albums.every(Boolean) && new Set(albums).size === albums.length;
    out.push(...(apart ? dirs.values() : [g]));
  }

  // One album in several folders ("01 Anfang", "02 Mitte"): the same tag, and numbers that go on.
  const merged: InputFile[][] = [];
  const whole = new Map<string, InputFile[]>();
  for (const g of out) {
    const album = commonAlbum(g);
    const artist = album ? (mostCommon(g.map((f) => tidyName(f.info?.albumArtist))) ?? pickArtist(g.map(namesOf))) : undefined;
    const key = `${album}|${normalizeForMatch(artist ?? '')}`;
    const before = album ? whole.get(key) : undefined;
    if (before && numbered([...before, ...g]) && ![...before, ...g].some((f) => (f.info?.durationSec ?? 0) > LONG_TRACK_SEC)) before.push(...g);
    else {
      merged.push(g);
      if (album && !before) whole.set(key, g);
    }
  }
  return merged;
}

const namesOf = (f: { info?: TrackInfo; title?: string }) => ({ title: f.info?.title, artist: f.info?.artist, albumArtist: f.info?.albumArtist });

const DASH = /\s+[-–—]\s+/;
/** "Kapitel 1 - …", "CD 2 - …", "03 - …": a place in the album, no name of anyone. */
const PLACE = /^(?:(?:cd|disc|disk|teil|part|folge|kapitel|chapter|track|titel|nr\.?|seite)\s*)?\d*$/i;

/**
 * The titles of an album's files: from the tag, else from the artist field
 * (some websites put them there), else from the file name; without what
 * downloads add (video ids, "(1)", "(Official Video)", "(Remastered 2011)") and without the
 * artist in front when the tags or all files name the same one. `artist` is
 * the one all file names have in front, when the tags name none.
 */
function titlesOf(files: readonly InputFile[]): { titles: { title: string; auto: boolean }[]; artist?: string } {
  const fromArtist = titlesFromArtistField(files.map(namesOf));
  const fromFiles = titlesFromFileNames(
    files.map((f) => f.source.name),
    files.map((f) => f.info?.trackNo),
    files.map((f) => placeOf(f.source).disc?.join('/') ?? ''),
  );
  const raw = files.map((f, i) => {
    const tagged = tidyName(f.info?.title);
    // What the publisher calls it stays as it is.
    if (tagged && (f.origin || f.albumGiven)) return { title: tagged, auto: false, kept: true };
    const guessed = tagged ? undefined : fromArtist?.[i];
    return { title: cleanTrackTitle(tagged ?? guessed ?? fromFiles[i]), auto: !!guessed, kept: !!guessed };
  });
  // "Lied (1)" is the second download of "Lied"; "Der Schatz (1)" and "Der Schatz (2)" are two parts.
  const marks = raw.map((r) => copyMark(r.title));
  const plain = new Set(raw.filter((_, i) => !marks[i]).map((r) => normalizeForMatch(r.title)));
  const numbers = new Map<string, Set<number>>();
  for (const m of marks) if (m) numbers.set(normalizeForMatch(m.base), (numbers.get(normalizeForMatch(m.base)) ?? new Set()).add(m.no));
  raw.forEach((r, i) => {
    const m = marks[i];
    if (!m) return;
    const key = normalizeForMatch(m.base);
    if (plain.has(key) || (m.no === 1 && numbers.get(key)!.size === 1)) r.title = m.base;
  });
  // "Lied (Remastered 2011)" is "Lied", unless both are there.
  const all = new Set(raw.map((r) => normalizeForMatch(r.title)));
  for (const r of raw) {
    const t = r.kept ? r.title : withoutRemaster(r.title);
    if (t !== r.title && !all.has(normalizeForMatch(t))) r.title = t;
  }
  const front = raw.map((r) => {
    const m = DASH.exec(r.title);
    return !r.kept && m && m.index > 0 && r.title.length > m.index + m[0].length ? { name: r.title.slice(0, m.index).trim(), rest: r.title.slice(m.index + m[0].length).trim() } : undefined;
  });
  const first = front[0] ? normalizeForMatch(front[0].name) : '';
  const shared = files.length > 1 && !!first && !PLACE.test(front[0]!.name) && front.every((x) => x && normalizeForMatch(x.name) === first);
  // Named by the tags of any of the files: the one without tags is by the same people.
  const artists = new Set(files.flatMap((f) => [f.info?.artist, f.info?.albumArtist]).map((a) => normalizeForMatch(tidyName(a) ?? '')).filter(Boolean));
  raw.forEach((r, i) => {
    const x = front[i];
    if (x && (shared || artists.has(normalizeForMatch(x.name)))) r.title = x.rest;
  });
  const untagged = files.every((f) => !tidyName(f.info?.artist) && !tidyName(f.info?.albumArtist));
  const own = [placeOf(files[0].source).folder?.split('/').pop(), tidyName(files[0].info?.album)].some((n) => n && normalizeForMatch(n) === first);
  return { titles: raw.map(({ title, auto }) => ({ title, auto })), artist: shared && untagged && !own ? front[0]!.name : undefined };
}

export function groupIntoAlbums(files: InputFile[], opts: { splitMinutes?: number } = {}): AlbumDraft[] {
  const drafts: AlbumDraft[] = [];
  for (const pile of piles(files.filter((f) => !f.error))) {
    const members = inOrder(pile);
    const { titles, artist } = titlesOf(members);
    const tracks = members.map((f, i): DraftTrack => {
      const t: DraftTrack = { source: f.source, info: f.info, title: titles[i].title };
      if (titles[i].auto) t.titleAuto = true;
      if (f.origin) t.origin = f.origin;
      return t;
    });
    drafts.push(...draftsOf(tracks, { artist, splitMinutes: opts.splitMinutes ?? 5 }));
  }
  return drafts.sort((a, b) => collator.compare(a.title, b.title));
}

/** An album of the tracks in their order: its name, artist and kind; several when there are more than fit into a folder. */
function draftsOf(tracks: DraftTrack[], opts: { artist?: string; splitMinutes: number }): AlbumDraft[] {
  const { folder, loose } = placeOf(tracks[0].source);
  const last = folder?.split('/').pop();
  const folderTitle = last && !(loose && (COLLECTING.test(last) || HOME.test(folder!) || folder?.split('/').length === 1)) ? stripVideoIds(last).replace(/_/g, ' ').replace(/\s+/g, ' ').trim() || last : undefined;
  const given = tracks.every((t) => t.origin && t.info?.album);
  // The tag when the files agree on one, else the folder: with songs of 13 albums no single one names it.
  const tag = given ? mostCommon(tracks.map((t) => tidyName(t.info?.album))) : commonAlbum(tracks) ? albumTagName(tracks) : undefined;
  const single = tracks.length === 1 ? tracks[0].title : undefined;
  const named = tag ?? (loose && single ? single : folderTitle) ?? single ?? 'Neues Album';
  // One file with leftovers in its name: the name without "| HÖRSPIEL DES MONATS MAI [Ab7Cd2Ef9Gh]".
  const title = single && named === single ? cleanDownloadName(named) : named;
  const names = tracks.map(namesOf);
  const fromArtist = tracks.some((t) => t.titleAuto);
  // The album artist or what most tracks name; never the artist of track 1 alone, nor a title put into the artist field.
  const artist = (fromArtist ? pickArtist(names.map((n) => ({ ...n, artist: undefined }))) : pickArtist(names)) ?? opts.artist;
  const cover = tracks.map((t) => t.info?.picture).find(Boolean);
  const durations = tracks.map((t) => t.info?.durationSec);
  const durationSec = durations.every((d) => d !== undefined) ? (durations as number[]).reduce((a, b) => a + b, 0) : undefined;
  // The kind looks at the names as they came: "[Hörspiel]" says what it is.
  const seen = tracks.length === 1 ? ` ${tidyName(tracks[0].info?.title) ?? tracks[0].source.name}` : '';
  const around = folder?.split('/').slice(0, -1).reverse();
  const kind = guessKind(tracks, `${folderTitle ?? ''} ${named}${seen}`, loose ? [] : around);
  const long = tracks.filter(isLongTrack);
  const split: SplitMode = long.length ? (long.every((t) => (t.info?.chapters?.length ?? 0) > 1) ? 'chapters' : 'pauses') : 'none';
  const base = { title, artist, kind, cover, split, splitMinutes: opts.splitMinutes };

  // The player plays at most 255 tracks per folder: spread bigger albums over several folders.
  const parts = Math.ceil(tracks.length / MAX_TRACKS);
  return Array.from({ length: parts }, (_, p) => ({
    ...base,
    id: `draft-${++draftCounter}`,
    title: parts > 1 ? `${title} (Teil ${p + 1})` : title,
    tracks: tracks.slice(p * MAX_TRACKS, (p + 1) * MAX_TRACKS),
    durationSec: parts > 1 ? undefined : durationSec,
    part: parts > 1 ? { index: p + 1, of: parts } : undefined,
  }));
}

/** How many whole albums lie side by side in this one ("Nach Album aufteilen"); 0 when there is nothing sensible to take apart. */
export function albumsInside(album: Pick<AlbumDraft, 'tracks'>): number {
  if (album.tracks.some((t) => t.origin) || !wholeAlbums(album.tracks)) return 0;
  return new Set(album.tracks.map(albumTagKey)).size;
}

/** One album per album tag, each in its own order. Titles keep what was typed. */
export function splitByAlbum(album: Pick<AlbumDraft, 'tracks' | 'splitMinutes'>): AlbumDraft[] {
  const groups = new Map<string, DraftTrack[]>();
  for (const t of album.tracks) groups.set(albumTagKey(t) ?? '', [...(groups.get(albumTagKey(t) ?? '') ?? []), t]);
  return [...groups.values()].flatMap((g) => draftsOf(inOrder(g), { splitMinutes: album.splitMinutes })).sort((a, b) => collator.compare(a.title, b.title));
}

/** Files this long are worth cutting: the box only remembers the track, not the minute. */
export const LONG_TRACK_SEC = 20 * 60;

export function isLongTrack(t: DraftTrack): boolean {
  return (t.info?.durationSec ?? 0) > LONG_TRACK_SEC;
}

/** The file is a whole album whose track list is known. */
export function hasAlbumCuts(t: DraftTrack): boolean {
  return (t.albumCuts?.tracks.length ?? 0) > 1;
}

/** Files the cutting choice is about: long ones, and whole albums of any length. */
export function isCuttable(t: DraftTrack): boolean {
  return isLongTrack(t) || hasAlbumCuts(t);
}

/** A file up to this much longer than the wanted length stays whole when cutting at pauses. */
export const SPLIT_TOLERANCE = 0.35;

/** True when the file becomes several tracks: cut at its album's tracks or its chapters, or at pauses when it is clearly longer than the wanted length. */
export function isSplit(album: Pick<AlbumDraft, 'split' | 'splitMinutes'>, t: DraftTrack): boolean {
  if (cutAtTracks(album, t)) return true;
  if (album.split === 'none' || !isLongTrack(t)) return false;
  if (album.split === 'chapters' && (t.info?.chapters?.length ?? 0) > 1) return true;
  return (t.info?.durationSec ?? 0) > album.splitMinutes * 60 * (1 + SPLIT_TOLERANCE);
}

/** True when the file is cut at its album's tracks: their number is known, not estimated. */
export function cutAtTracks(album: Pick<AlbumDraft, 'split'>, t: DraftTrack): boolean {
  return album.split === 'tracks' && hasAlbumCuts(t);
}

/** Rough number of tracks after cutting, for the review screen. */
export function estimateTrackCount(album: Pick<AlbumDraft, 'tracks' | 'split' | 'splitMinutes'>): number {
  let n = 0;
  for (const t of album.tracks) {
    if (!isSplit(album, t)) n += 1;
    else if (cutAtTracks(album, t)) n += t.albumCuts!.tracks.length;
    else if (album.split === 'chapters' && (t.info?.chapters?.length ?? 0) > 1) n += cutsFromChapters(t.info!.chapters!, t.info!.durationSec!).parts.length;
    else n += Math.max(2, Math.round((t.info?.durationSec ?? 0) / (album.splitMinutes * 60)));
  }
  return n;
}

/** True when the track can go to the card as it is, false when it has to be converted. */
export function isPlayableAsIs(t: DraftTrack): boolean {
  const codec = t.info?.codec;
  if (codec) return codec === 'mp3';
  return extensionOf(t.source.name) === 'mp3';
}
