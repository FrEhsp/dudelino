/**
 * Songs that are there twice (Frank, 20.12.2026: a song was twice in the
 * Christmas folder, and nothing said so): by their sound (sameaudio.ts), or
 * by title, artist and playing time. The same sound is certain, the same
 * name is a guess: then the app asks. "Live", "Remix", "Instrumental" and
 * "Playback" are other recordings and stay in the name.
 */
import type { ByteSource } from '../../platform/types';
import { normalizeForMatch } from '../stickers/coversearch';
import type { DraftTrack } from './grouping';
import { cleanTrackTitle, copyMark } from './releasename';
import { mapLimit } from '../async';
import { sameSound, sameSoundGroups, tooSmallFor, type SoundPrint } from './sameaudio';
import { isNamelessTitle } from './tidy';

/** Two recordings under one name: about as long. Another upload has a little more silence. */
export const SAME_LENGTH_SEC = 5;
/** Shorter ones are jingles: the same between all chapters, on purpose. */
export const JINGLE_SEC = 30;

export interface Named {
  title?: string;
  artist?: string;
  durationSec?: number;
}

export const namedOf = (t: DraftTrack): Named => ({ title: t.title, artist: t.info?.artist ?? t.info?.albumArtist, durationSec: t.info?.durationSec });

interface NameKey {
  title: string;
  artist: string;
}

/** "(feat. Anna)", "- Remastered 2011": the same recording. */
const EXTRA = /\s*[([](?:feat|ft)\.?\s[^)\]]*[)\]]|\s+(?:feat|ft)\.\s.*$|\s*(?:[([]|\s-\s)\s*(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?\s*[)\]]?\s*$/gi;

const keys = new Map<string, NameKey[]>();

/** What a title may be called: as it is, and "Interpret - Titel" taken apart. */
function nameKeys(n: Named): NameKey[] {
  const id = `${n.title ?? ''}\n${n.artist ?? ''}`;
  const known = keys.get(id);
  if (known) return known;
  const clean = cleanTrackTitle(n.title ?? '');
  const title = (copyMark(clean)?.base ?? clean).replace(EXTRA, '').trim();
  const out: NameKey[] = [];
  const add = (t: string, a: string | undefined) => {
    if (!isNamelessTitle(t) && normalizeForMatch(t)) out.push({ title: normalizeForMatch(t), artist: normalizeForMatch(a ?? '') });
  };
  add(title, n.artist);
  const m = /^(.*?\S)\s+[-–—]\s+(\S.*)$/.exec(title);
  if (m) add(m[2], m[1]);
  if (keys.size > 5000) keys.clear();
  keys.set(id, out);
  return out;
}

/** The same song by its name: title and artist agree (one of them may name no artist, then the title has to say enough). */
function sameName(a: Named, b: Named): boolean {
  return nameKeys(a).some((x) =>
    nameKeys(b).some((y) => {
      if (x.title !== y.title) return false;
      if (x.artist && y.artist) return ` ${x.artist} `.includes(` ${y.artist} `) || ` ${y.artist} `.includes(` ${x.artist} `);
      return x.title.includes(' ') || x.title.length >= 10;
    }),
  );
}

/** Probably the same song: the same name, and about as long. */
export function similarSong(a: Named, b: Named): boolean {
  if (a.durationSec === undefined || b.durationSec === undefined || Math.abs(a.durationSec - b.durationSec) > SAME_LENGTH_SEC) return false;
  return sameName(a, b);
}

/* ------------------------------------------------------------ inside an album */

const isJingle = (t: DraftTrack) => (t.info?.durationSec ?? JINGLE_SEC) < JINGLE_SEC;

export interface Double {
  /** The one more. */
  track: DraftTrack;
  /** The one that is there. */
  of: DraftTrack;
}

/** Of two copies the one with its tags and without "(1)" in the file's name is the original. */
function original(group: readonly DraftTrack[]): DraftTrack {
  const score = (t: DraftTrack) => (t.info?.title ? 2 : 0) - (copyMark(t.source.name.replace(/\.[^.]+$/, '')) ? 1 : 0);
  return group.reduce((best, t) => (score(t) > score(best) ? t : best));
}

/**
 * Titles of an album that are there twice. `sure`: the very same sound.
 * `ask`: the same name and about as long, or a jingle under several names.
 */
export function doublesInside(tracks: readonly DraftTrack[], print: (t: DraftTrack) => SoundPrint | undefined): { sure: Double[]; ask: Double[] } {
  const sure: Double[] = [];
  const ask: Double[] = [];
  const done = new Set<DraftTrack>();
  for (const group of sameSoundGroups(tracks, print)) {
    const of = original(group);
    for (const track of group) {
      if (track === of) continue;
      done.add(track);
      (isJingle(track) && normalizeForMatch(track.title) !== normalizeForMatch(of.title) ? ask : sure).push({ track, of });
    }
  }
  const byTitle = new Map<string, DraftTrack[]>();
  for (const track of tracks) {
    if (done.has(track)) continue;
    const names = nameKeys(namedOf(track));
    const of = names.flatMap((k) => byTitle.get(k.title) ?? []).find((o) => similarSong(namedOf(o), namedOf(track)));
    if (of && original([of, track]) === track) {
      // The one with its tags stays, whichever came first.
      ask.push({ track: of, of: track });
      for (const list of byTitle.values()) if (list.includes(of)) list[list.indexOf(of)] = track;
    } else if (of) ask.push({ track, of });
    else for (const k of names) byTitle.set(k.title, [...(byTitle.get(k.title) ?? []), track]);
  }
  return { sure, ask };
}

/* ------------------------------------------------------------ against the SD card */

/** A title on the SD card. */
export interface CardTitle extends Named {
  folder: number;
  file: string;
  size: number;
  /** The playing time was counted, not taken from a tag. */
  exact?: boolean;
}

/** Where a picked title is on the SD card already. */
export interface OnCard {
  folder: number;
  file: string;
  /** The very same sound; else only the same name and about as long. */
  sure: boolean;
}

/** Without a playing time in the catalog only the size tells what is worth a look: at most this many files are read. */
const MAX_LOOKS = 200;
/** Files of the card looked at side by side. */
const LOOKS_AT_ONCE = 4;

/**
 * Looks for each title among those on the card. Files are opened only when
 * their playing time or size fits, so a full card costs little. The size
 * counts as well: a playing time noted wrongly would hide the very same file.
 */
export async function findOnCard(
  tracks: readonly DraftTrack[],
  card: readonly CardTitle[],
  print: (t: DraftTrack) => SoundPrint | undefined,
  printOnCard: (t: CardTitle) => Promise<SoundPrint | undefined>,
): Promise<Map<ByteSource, OnCard[]>> {
  const read = new Map<CardTitle, Promise<SoundPrint | undefined>>();
  let looks = 0;
  const cardPrint = (c: CardTitle) => {
    let p = read.get(c);
    if (!p) read.set(c, (p = c.durationSec === undefined && ++looks > MAX_LOOKS ? Promise.resolve(undefined) : printOnCard(c)));
    return p;
  };
  /** Whether the title on the card could hold the very same sound, by what is known without opening it. */
  const worthALook = (t: DraftTrack, c: CardTitle): boolean => {
    const own = print(t);
    const sec = t.info?.durationSec;
    if (!own || tooSmallFor(own, c.size)) return false;
    if (c.size === t.source.size) return true;
    if (sec !== undefined && c.durationSec !== undefined) return Math.abs(sec - c.durationSec) <= (c.exact ? 0.5 : 2);
    return Math.abs(c.size - own.length) <= 0.05 * own.length;
  };
  await mapLimit(card.filter((c) => tracks.some((t) => worthALook(t, c))), LOOKS_AT_ONCE, cardPrint);
  const out = new Map<ByteSource, OnCard[]>();
  for (const t of tracks) {
    const own = print(t);
    const found: OnCard[] = [];
    for (const c of card) {
      if (own && worthALook(t, c) && sameSound(own, await cardPrint(c))) found.push({ folder: c.folder, file: c.file, sure: true });
      else if (similarSong(namedOf(t), c)) found.push({ folder: c.folder, file: c.file, sure: false });
    }
    if (found.length) out.set(t.source, found);
  }
  return out;
}
