import { effect, signal } from '@preact/signals';
import { mapLimit } from '../../core/async';
import { checkMp3, GAIN_STEP_DB, MAX_BOOST_DB, mp3DurationOf, mp3DurationSec, QUIET_SHORTFALL_DB, type Mp3Rebuild } from '../../core/audio';
import { albumsInside, cutAtTracks, estimateTrackCount, groupIntoAlbums, hasAlbumCuts, isCuttable, isLongTrack, isPlayableAsIs, isSplit, joinTracks, splitByAlbum, tellsStory, type AlbumDraft, type DraftTrack, type InputFile, type SplitMode } from '../../core/library/grouping';
import { AUDIO_EXTENSIONS, extensionOf, isTagReaderLoadError, readTrackInfo, type TrackInfo } from '../../core/library/tags';
import { otherAlbum } from '../../core/library/albumrows';
import { tidyName } from '../../core/library/tidy';
import { fewReads } from '../../core/library/fewreads';
import { unzipSource } from './unzip';
import { discsMixed, listing, numberGaps, SHORT_SEC, tooShort } from '../../core/library/albumcheck';
import { doublesInside, findOnCard, JINGLE_SEC, namedOf, similarSong, type CardTitle, type OnCard } from '../../core/library/doubles';
import { sameSound, soundFingerprint, type SoundPrint } from '../../core/library/sameaudio';
import { applyHints } from '../../core/library/hints';
import { albumFromSources, coverCredit, creditTagsFor, recordOrigins, seriesFor, UNCHANGED_NOT_MP3, type TrackOrigin, type WrittenTrack } from '../../core/sources/origin';
import { CONTENT_KINDS, newId, type Catalog, type CatalogFolder, type CatalogTrack } from '../../core/tonuino/catalog';
import { executePlan, planFix } from '../../core/tonuino/repair';
import { folderName, helperFolders, importTrackName, isOutOfOrder, MAX_TRACKS, nextFolderNumber, parseNumberedAudio, transferMarker, type SdFolder, type SdScan, type SdTrack } from '../../core/tonuino/sd';
import { seriesKey, seriesOfTitle } from '../../core/tonuino/series';
import type { ByteSource, Dir } from '../../platform/types';
import { normalizeCover } from '../../ui/image';
import { pictureSizeFromHead } from '../../core/stickers/image';
import { isCard, isCardGone } from '../../app/cardkey';
import { card, cardError, openCardKey, plat, rescan, recordingInImport, setCover, settings, transferredToCard, updateCatalog, upToDate, watchCard } from '../../app/state';
import { formatBytes, formatDuration, plural } from '../../app/format';
import { holdWhile, writeGuard } from '../../app/writeguard';
import type { CoverKind } from '../../core/stickers/coversearch';
import { uprightFor } from '../box/CoverDialog';
import { announcementText, announceTrack } from '../../core/audio/announce';
import { cutOffOf } from '../../core/audio/cutoff';
import { fileSource } from '../../core/audio/source';
import type { TrimEdit } from '../../core/audio/trimedit';
import { matchCues, measurementOf, readCue } from './wholeAlbum';
import { estimateAlbumBytes, FileError, prepareAlbum, UNREADABLE, type ImportGain, type PreparedAlbum, type TrackJob, type TrackWork } from './process';

/** The album a cover of the online search belongs to (CoverCandidate's id, and its edition for a cassette). */
export interface CoverHit {
  id: string;
  edition?: string;
}

/** An album on its way to the card: one TonUINO folder. */
export interface ImportAlbum extends AlbumDraft {
  /** Folder number on the card. */
  target: number;
  /** Adds to an existing folder instead of creating one. */
  append: boolean;
  /** Preview of the cover found in the files. */
  coverUrl?: string;
  /**
   * A picture chosen in the review: where it came from ("Datei", "iTunes" …) and whether it is a cassette cover. Without it,
   * the picture came with the files. `hit`: the album of an online search's cover, whose track list may cut the file.
   */
  coverFrom?: { source: string; kind?: CoverKind; hit?: CoverHit };
  /** „Ohne Bild“ chosen: files added later bring none either. */
  noCover?: boolean;
  /** Going on with a transfer that stopped in this album. */
  resume?: ResumeInfo;
  /** Titles the album gave when it was prepared with these settings, because they did not fit into the folder. */
  planned?: { split: SplitMode; splitMinutes: number; tracks: number };
  /** The extra "Titelansagen": each title is spoken in front of its file (desktop app). */
  announce?: boolean;
  /** Titles left out because they are there already; „Trotzdem dazu“ brings them back. */
  leftOut?: LeftOut[];
  /** „Trotzdem dazu“ was chosen for these: they stay in. */
  keep?: DoubleKind[];
}

/** Where a title is already: in this album, in the folder it would go to, or (most of the album) in another folder of the SD card. */
export type DoubleKind = 'album' | 'target' | 'card';

export interface LeftOut {
  track: DraftTrack;
  /** Its place in the album. */
  at: number;
  kind: DoubleKind;
  /** The title it is the same as ('album'). */
  of?: string;
  /** The folder it is in ('target', 'card'). */
  folder?: number;
}

/** Where a transfer that stopped in an album goes on. */
export interface ResumeInfo {
  /**
   * Cut files of which the first parts are on the card already: how many, of
   * how many, and their file names in the folder (the last files there).
   */
  parts: Map<ByteSource, { done: number; of: number; files: string[] }>;
  /** The album's loudness change, so the rest sounds the same. */
  gain: ImportGain;
  /** Number of the last file in the folder after the stop: when it differs, the folder or the card changed. */
  last: number;
  /** The box the first part is on (ImportResult.box): the rest goes nowhere else. */
  box?: string;
  /** Titles that are on the card without their names, because the card went before the list could be written; `fresh`: so is the name of the new folder. */
  unnoted?: { tracks: CatalogTrack[]; fresh: boolean };
}

export type Phase = 'pick' | 'reading' | 'review' | 'writing' | 'done';

export type WriteStep = 'prepare' | 'adjust' | 'convert' | 'cut' | 'copy' | 'check';

const STEP_FOR: Record<TrackWork, WriteStep> = { copy: 'copy', adjust: 'adjust', convert: 'convert', cut: 'cut' };

/** Rough part of a file's time that goes into the work before copying, for the overall progress. */
const WORK_SHARE: Record<TrackWork, number> = { copy: 0, adjust: 0.4, cut: 0.3, convert: 0.85 };

/** Part of an album's time that goes into measuring it (loudness, pauses) before its files: about one read of every file. */
export const PREPARE_SHARE = 0.3;

/** The part of the album's bar for its preparation: small when nothing is measured, only the files checked. */
export function prepareShare(a: Pick<ImportAlbum, 'tracks' | 'split' | 'unchanged' | 'resume'>, normalizeLoudness: boolean): number {
  const measures = (normalizeLoudness && !a.unchanged && !a.resume?.gain) || (a.split !== 'none' && a.tracks.some(isCuttable));
  return measures ? PREPARE_SHARE : 0.05;
}

/**
 * One album on the overall bar of a transfer, which weighs every album by
 * its estimated size from `start` on. The preparation fills the first
 * `share` of it, the work on the files and the writing the rest: the bar
 * moves through both, instead of waiting at 0 % and then jumping.
 */
export function albumProgress(start: number, bytes: number, share: number) {
  let prepared = 0;
  return {
    /** While preparing: steps one after the other each go from 0 to 1, the bar never moves back. */
    prepare(fraction: number): number {
      prepared = Math.max(prepared, Math.min(1, Math.max(0, fraction)));
      return start + bytes * share * prepared;
    },
    /** While working on the files: `done` of `total`, in the files' own estimates. */
    files(done: number, total: number): number {
      return start + bytes * (share + (1 - share) * (total > 0 ? Math.min(1, done / total) : 1));
    },
    end: start + bytes,
  };
}

export interface WriteState {
  album: number;
  albums: number;
  track: number;
  tracks: number;
  folder: number;
  title: string;
  step: WriteStep;
  /** Shown while preparing, e.g. "Sucht Sprechpausen". */
  detail?: string;
  /** 0..1 within the current step, when known. */
  fraction?: number;
  bytesDone: number;
  bytesTotal: number;
}

export interface ImportResult {
  /** Folders whose files are on the card (but for files in `skipped`). */
  folders: number[];
  /** Albums that arrived, when several went onto one folder (episodes); else one per folder. */
  albums?: number;
  /** Folders that got albums as episodes of their own (extra „Mehr als 99 Hörspiele“): each wants a card per episode. */
  episodes?: number[];
  /** The folder that was being written when the import stopped. */
  partial?: { folder: number; written: number };
  cancelled?: boolean;
  /** Why the import stopped: the card, or something unexpected. */
  error?: string;
  /** Albums that could not go to the card as they are, with the reason. The others went on. */
  refused: { title: string; reason: string }[];
  /** Files left out because they could not be read or converted, with the reason. The others went on. */
  skipped: { name: string; reason: string }[];
  /**
   * What is not on the card yet and can go there on another try: albums not
   * started or refused, and what is missing in `partial`, ready to go on with
   * where it stopped (also inside a cut file, with the same loudness).
   */
  rest: ImportAlbum[];
  /** The box the transfer was for (its catalog id): another card's folder names say nothing about it. */
  box?: string;
  /** The app fixed the order of the files on the card afterwards. */
  reordered: number[];
  /**
   * Folders whose order the app could not fix: hidden files in them would
   * stay behind (removing them is up to the user), or the fix failed.
   */
  unordered?: number[];
  /**
   * What the app did on its own that is worth knowing: files it made anew,
   * albums that stayed quieter. After „Rest übertragen“ the notes of the
   * runs before are kept.
   */
  notes?: ImportNote[];
  /** Hidden files (such as "._001.mp3" from a Mac) left in the folders the transfer wrote to, as "03/._001.mp3". */
  junk?: string[];
}

/** Something the done screen tells about the transfer, besides what went wrong. */
export type ImportNote =
  /** An MP3 that was damaged or joined from several files, converted anew. `file` is its path as picked. */
  | { kind: 'rebuilt'; reason: Mp3Rebuild; file: string; folder: number }
  /** `songs` (here and for 'boosted'): only these of an album whose songs come from many albums. */
  /** An MP3 album that stayed about `db` decibels under the others, because its MP3s would clip otherwise. */
  /** `boostLeft`: dB the album would still lack with „Leise MP3s lauter machen“, which boosts by MAX_BOOST_DB at most. */
  | { kind: 'quiet'; title: string; folder: number; db: number; boostLeft?: number; songs?: string[] }
  /** A quiet MP3 album whose MP3s were converted to make it louder (boostQuietMp3). */
  /** `db`: how much quieter than the others the album stayed, beyond the largest boost. */
  | { kind: 'boosted'; title: string; folder: number; db?: number; songs?: string[] }
  /** Titles that went to the card without their spoken title (the extra "Titelansagen"), with the first reason. */
  | { kind: 'unannounced'; folder: number; titles: string[]; reason: string }
  /** The loudness change „Gleiche Lautstärke“ gave the album, in dB (negative: quieter). `added`: titles put at the end of a folder. `each`: every song its own. */
  | { kind: 'level'; title: string; folder: number; db: number; added?: boolean; count?: number; each?: boolean }
  /** Files that were clipped before they came here (isClipped); `file` is the path as picked. */
  | { kind: 'clipped'; file: string; folder: number }
  /** Files that are silent from start to end. */
  | { kind: 'silent'; file: string; folder: number }
  /** The album's cover (found in its files or chosen in the review) could not be stored for its folder. */
  | { kind: 'cover'; folder: number; title: string; reason: string }
  /**
   * Name and artist of the album could not be noted on the card (tonuino-studio.json not writable or not readable, or the card is gone).
   * The files are on the card, their names are not: `files` as „003.mp3: Titel“; `added`: to a folder that was there.
   * `reason` is empty when `error` of the result says it already.
   */
  | { kind: 'names'; folder: number; title: string; reason: string; files?: string[]; added?: boolean };

/** Something that will not be transferred, with the reason in words for the user. */
export interface RejectedEntry {
  name: string;
  reason: string;
  /** A download that could not be loaded: an entry of a web page or of "Entdecken" (not a file of the user). */
  web?: boolean;
}

export interface ImportSession {
  phase: Phase;
  /** Adds everything to this folder (from "Titel hinzufügen" on a folder page). */
  forFolder?: number;
  reading?: { done: number; total: number };
  albums: ImportAlbum[];
  /** Files that are not audio or could not be read, and downloads that could not be loaded. */
  rejected: RejectedEntry[];
  write?: WriteState;
  result?: ImportResult;
  /** Notes of the runs before, when the transfer goes on with „Rest übertragen“. */
  notes?: ImportNote[];
  /** Something in the review was changed by hand (title, order, folder, kind …): discarding asks first. */
  edited?: boolean;
  /** Started by a recording ("Selbst aufnehmen"): the review asks only where it goes. */
  recording?: boolean;
  /**
   * Folders that get several albums of one series as episodes, from the
   * offer of the add page (packOffer), also with the extra "Mehr als 99
   * Hörspiele" off: each album's tracks get its name as their episode, a
   * new folder the series' name.
   */
  packed?: { folder: number; title: string }[];
  /** „Nach Album aufteilen“ was chosen: the album before, and those it became, to put them together again. */
  taken?: { whole: ImportAlbum; parts: string[] };
}

export const session = signal<ImportSession>({ phase: 'pick', albums: [], rejected: [] });

// Told to the tabs without them reading the import: after „Auf die SD-Karte …“ the recording is still where you are.
effect(() => {
  const s = session.value;
  recordingInImport.value = !!s.recording && s.phase !== 'pick';
});

/** Picked files live only in the app: closing or reloading asks first, as long as they wait. */
holdWhile(writeGuard, 'selection', () => {
  const { phase, albums, result } = session.value;
  return ((phase === 'review' || phase === 'reading') && albums.length > 0) || (phase === 'done' && !!result?.rest.length);
});

let controller: AbortController | null = null;

/** Files that exist only for this import (downloads from the web), and how to remove them. */
interface Owned {
  sources: Set<ByteSource>;
  release: () => unknown;
}

const owned = new Set<Owned>();

function runRelease(release: () => unknown) {
  void Promise.resolve()
    .then(release)
    .catch(() => undefined);
}

/**
 * Removes downloaded files that no album uses any more: when they were taken
 * out of the selection, and all of them once the import is over (on the card,
 * discarded, or nothing left to add). After a transfer that stopped, what is
 * left to transfer stays until the import is discarded. Never while files
 * are read or written.
 */
function releaseUnused() {
  if (!owned.size) return;
  const { phase, albums, result } = session.value;
  if (phase === 'reading' || phase === 'writing') return;
  const kept = phase === 'review' ? albums : phase === 'done' ? (result?.rest ?? []) : [];
  const used = new Set<ByteSource>([...kept, ...(phase === 'review' && session.value.taken ? [session.value.taken.whole] : [])].flatMap((a) => tracksAndLeftOut(a).map((t) => t.source)));
  for (const o of [...owned]) {
    if ([...o.sources].some((s) => used.has(s))) continue;
    owned.delete(o);
    runRelease(o.release);
  }
}

function update(patch: Partial<ImportSession>) {
  session.value = { ...session.value, ...patch };
  releaseUnused();
}

function revokeCovers(albums: ImportAlbum[]) {
  for (const a of albums) if (a.coverUrl) URL.revokeObjectURL(a.coverUrl);
}

const resetListeners = new Set<() => void>();

/** Calls `listener` whenever the import is discarded or started anew (e.g. to stop a download for it). */
export function onImportReset(listener: () => void): () => void {
  resetListeners.add(listener);
  return () => resetListeners.delete(listener);
}

export function resetImport(forFolder?: number) {
  generation++;
  controller?.abort();
  controller = null;
  revokeCovers(session.value.albums);
  session.value = { phase: 'pick', albums: [], rejected: [], forFolder };
  releaseUnused();
  for (const listener of [...resetListeners]) listener();
}

/* ------------------------------------------------------------------ reading */

const COVER_FILE = /^(cover|folder|front|album|albumart(small|large)?|bild)\.(jpe?g|png|webp)$/i;
const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp'];
/** Files that come with downloads and CDs and are not worth mentioning. */
const QUIET_EXT = ['txt', 'nfo', 'm3u', 'm3u8', 'pls', 'cue', 'log', 'ini', 'db', 'url', 'sfv', 'md5', 'pdf', 'accurip', 'xml', 'json', 'lrc'];

/** Packed albums the app does not unpack (ZIP it does, see unzip.ts). */
const PACKED_EXT = ['rar', '7z'];
/** Sound neither the desktop app nor a browser decodes: told by its name, instead of offered and then refused. */
const NO_DECODER = ['wma', 'amr', 'caf', 'ape', 'wv', 'mpc', 'ac3', 'dts'];

function dirOf(s: ByteSource): string {
  const p = s.relativePath ?? '';
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i).toLowerCase();
}

/**
 * The playing time decides whether an MP3 counts as long and gets cut. MP3s
 * joined from several files tell the time of their first part, VBR files
 * without a Xing frame tell none: then the frames are counted.
 */
async function withMp3Duration(source: ByteSource, info: TrackInfo, signal: AbortSignal): Promise<TrackInfo> {
  try {
    const durationSec = await mp3DurationSec(source, info.durationSec, signal);
    return durationSec === info.durationSec ? info : { ...info, durationSec };
  } catch (e) {
    if (signal.aborted) throw e;
    return info; // not readable as MP3 here: it is copied as it is
  }
}

/**
 * Looks at every frame of an MP3, in one read of the file: damaged files and
 * files joined from several files are converted anew (the review says so),
 * and the frames tell the playing time. Files of a publisher that allows no
 * changes go to the card as they are, so they only get their playing time.
 */
async function withMp3Check(source: ByteSource, info: TrackInfo, signal: AbortSignal, unchanged: boolean): Promise<TrackInfo> {
  if (unchanged) return withMp3Duration(source, info, signal);
  try {
    const { check, index } = await checkMp3(source, { signal });
    // A file in two formats has no frame index: its time comes from its header, as before.
    const durationSec = index ? mp3DurationOf(index, info.durationSec) : await withMp3Duration(source, info, signal).then((i) => i.durationSec);
    return { ...info, durationSec, mp3Check: check, ...(check.announcedSec ? { cutOffOfSec: check.announcedSec } : {}) };
  } catch (e) {
    if (signal.aborted) throw e;
    return info; // not readable as MP3 here: it is copied as it is
  }
}

/** Not one MP3 frame in the file: the check finds no playing time at all. */
function noMp3Audio(info: TrackInfo): boolean {
  return info.mp3Check?.rebuild === 'damaged' && info.mp3Check.durationSec === undefined;
}

/** The sound of each file read, to find the same sound under two names (doubles). */
const prints = new WeakMap<ByteSource, SoundPrint>();
const printOf = (t: DraftTrack) => prints.get(t.source);
/** Where each file read is on the SD card already. */
const onCard = new WeakMap<ByteSource, OnCard[]>();

interface ReadResult {
  inputs: InputFile[];
  images: Map<string, ByteSource>;
  rejected: RejectedEntry[];
}

async function readSources(
  sources: ByteSource[],
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void,
  hints?: Map<ByteSource, Partial<TrackInfo>>,
  origins?: Map<ByteSource, TrackOrigin>,
  /** False when files of the call were in the selection already: a picture left over from a folder picked again is no news. */
  reportQuiet = true,
): Promise<ReadResult> {
  const audio: ByteSource[] = [];
  const images = new Map<string, ByteSource>();
  /** Cue sheets: a whole CD in one file says where its tracks begin (wholeAlbum.ts). */
  const cueFiles: ByteSource[] = [];
  const rejected: RejectedEntry[] = [];
  /** Pictures and files that come with albums: not worth a word, unless they are all there is. */
  const quiet: RejectedEntry[] = [];
  // ZIP archives: their files instead, as if the unpacked folder had been picked.
  if (sources.some((s) => extensionOf(s.name) === 'zip')) {
    const unpacked: ByteSource[] = [];
    for (const s of sources) {
      if (extensionOf(s.name) !== 'zip') {
        unpacked.push(s);
        continue;
      }
      const { sources: inside, error } = await unzipSource(s, signal);
      if (error) rejected.push({ name: s.relativePath ?? s.name, reason: error });
      unpacked.push(...inside);
    }
    sources = unpacked;
  }
  for (const s of sources) {
    const ext = extensionOf(s.name);
    const hidden = s.name.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(s.name);
    if (AUDIO_EXTENSIONS.includes(ext)) {
      if (s.size > 0) audio.push(s);
      else rejected.push({ name: s.relativePath ?? s.name, reason: 'Die Datei ist leer.' });
    } else if (IMAGE_EXT.includes(ext)) {
      const dir = dirOf(s);
      if (COVER_FILE.test(s.name) || !images.has(dir)) images.set(dir, s);
      quiet.push({ name: s.relativePath ?? s.name, reason: 'Ein Bild, keine Audiodatei.' });
    } else if (NO_DECODER.includes(ext)) {
      rejected.push({ name: s.relativePath ?? s.name, reason: `${ext.toUpperCase()}-Datei. Dieses Format lässt sich nicht umwandeln.` });
    } else if (PACKED_EXT.includes(ext)) {
      rejected.push({ name: s.relativePath ?? s.name, reason: `${ext.toUpperCase()}-Datei. Nur ZIP-Archive gehen.` });
    } else if (!hidden) {
      if (ext === 'cue') cueFiles.push(s);
      (QUIET_EXT.includes(ext) ? quiet : rejected).push({ name: s.relativePath ?? s.name, reason: 'Keine Audiodatei.' });
    }
  }
  // A PDF or a photo alone: say why nothing happens, instead of nothing.
  if (!audio.length && !rejected.length && reportQuiet) rejected.push(...quiet);
  let done = 0;
  onProgress(0, audio.length);
  const inputs = await mapLimit(audio, 4, async (source): Promise<InputFile> => {
    if (signal.aborted) throw new DOMException('Abgebrochen', 'AbortError');
    const hint = hints?.get(source);
    const origin = origins?.get(source);
    const file = (f: InputFile): InputFile => ({ ...f, ...(origin ? { origin } : {}), ...(hint?.album ? { albumGiven: true } : {}) });
    // Fingerprint, tags and playing time look at the same few places of the file.
    const near = fewReads(source);
    const print = await soundFingerprint(near);
    if (print) prints.set(source, print);
    try {
      let info: TrackInfo;
      try {
        info = applyHints(await readTrackInfo(near, { cover: false, signal }), hint) ?? {};
      } catch (e) {
        // The tag reader itself did not load (a part of the app missing): not the file's fault. Stop here instead of
        // taking every file as one without tags.
        if (isTagReaderLoadError(e)) throw e;
        // MP3 files with broken tags usually still play: keep them. Without any MP3 audio in them there is nothing to keep.
        if (extensionOf(source.name) === 'mp3') {
          const checked = await withMp3Check(near, applyHints(undefined, hint) ?? {}, signal, origin?.entry.editPolicy === 'unchanged');
          if (!noMp3Audio(checked)) return file({ source, info: checked });
        }
        return file({ source, error: UNREADABLE });
      }
      if (isPlayableAsIs({ source, info, title: source.name })) {
        info = await withMp3Check(near, info, signal, origin?.entry.editPolicy === 'unchanged');
        // Tags that read fine on a file without a single MP3 frame: nothing in it would play.
        if (noMp3Audio(info)) return file({ source, error: UNREADABLE });
      } else {
        if (origin?.entry.editPolicy === 'unchanged') return file({ source, info, error: UNCHANGED_NOT_MP3 });
        // Files to convert: find out now whether this computer can, not halfway through the transfer.
        try {
          const probe = await plat().audio.check?.(source, signal);
          // Tags read quickly often lack the playing time of Ogg and FLAC files, and tell only the
          // first stream of a chained Ogg file (`cat a.ogg b.ogg`); the decoder knows all of it.
          if (probe?.durationSec) info = { ...info, durationSec: probe.durationSec };
          if (!info.channels && probe?.channels) info = { ...info, channels: probe.channels };
          const cut = await cutOffOf(source, info.durationSec);
          if (cut) info = { ...info, durationSec: cut.sec, cutOffOfSec: cut.ofSec };
        } catch (e) {
          if (signal.aborted) throw e;
          return file({ source, info, error: e instanceof Error ? e.message : String(e) });
        }
      }
      return file({ source, info });
    } finally {
      onProgress(++done, audio.length);
    }
  });
  for (const f of inputs) if (f.error) rejected.push({ name: f.source.relativePath ?? f.source.name, reason: f.error });
  if (cueFiles.length) {
    const sheets = (await Promise.all(cueFiles.map(async (source) => ({ source, sheet: await readCue(source) })))).flatMap((c) => (c.sheet ? [{ source: c.source, sheet: c.sheet }] : []));
    matchCues(sheets, inputs.filter((f) => !f.error).map((f) => ({ source: f.source, durationSec: f.info?.durationSec })), dirOf);
  }
  return { inputs, images, rejected };
}

/**
 * The album's picture: a cover file in its folder (cover.jpg, folder.jpg …),
 * else the picture in its files, else another picture in its folder. That
 * last one only when no other album came from the same folder: one photo
 * among loose files is no cover for all of them.
 */
async function findCover(album: AlbumDraft, images: Map<string, ByteSource>, albumsIn: Map<string, number>): Promise<{ data: Uint8Array; mimeType: string } | undefined> {
  if (album.cover) return album.cover;
  const dir = dirOf(album.tracks[0].source);
  const img = images.get(dir);
  const alone = (albumsIn.get(dir) ?? 0) <= 1;
  // Loose files have no folder of their own: there a cover file counts only for one album, too.
  if (img && COVER_FILE.test(img.name) && (dir || alone)) return readImage(img);
  for (const t of album.tracks.slice(0, 3)) {
    try {
      const info = await readTrackInfo(t.source, { cover: true });
      if (info.picture && !isVideoStill(info.picture.data)) return info.picture;
    } catch {
      // Next track.
    }
  }
  return img && alone ? readImage(img) : undefined;
}

/** A wide picture in the tags (at least 1.5 times as wide as high) is a video still, not a cover: the cover search looks for the real one. */
export function isVideoStill(data: Uint8Array): boolean {
  const size = pictureSizeFromHead(data.subarray(0, 64 * 1024));
  return !!size && size.width >= 1.5 * size.height;
}

async function readImage(img: ByteSource): Promise<{ data: Uint8Array; mimeType: string }> {
  const ext = extensionOf(img.name);
  return { data: await img.read(0, img.size), mimeType: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg' };
}

/** How many albums came from each folder, for findCover. */
function albumsPerFolder(drafts: AlbumDraft[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const d of drafts) {
    const dir = dirOf(d.tracks[0].source);
    out.set(dir, (out.get(dir) ?? 0) + 1);
  }
  return out;
}

function withCoverUrl(a: ImportAlbum): ImportAlbum {
  if (!a.cover) return a;
  return { ...a, coverUrl: URL.createObjectURL(new Blob([a.cover.data as BlobPart], { type: a.cover.mimeType })) };
}

/**
 * Folders whose files partly wait in the helper folder of the app, after a
 * change that was interrupted (see planRecoverTemp). Nothing may go into
 * them before the files are back: the new titles would take their numbers.
 */
export function waitingFolders(scan: SdScan): Set<number> {
  // A scan made before helper folders were known has no list of them.
  return new Set((scan.tempDirs ?? []).flatMap(helperFolders));
}

/**
 * Why nothing goes into such a folder. On the album card the button "SD-Karte prüfen …"
 * sits next to the text, so it names only the state; after a transfer it also names the way.
 */
function helperWaiting(folder: number, button: 'below' | 'box'): string {
  const state = `Eine frühere Änderung an Ordner ${folderName(folder)} wurde unterbrochen. Ein Teil der Titel liegt im Hilfsordner der App.`;
  return button === 'below' ? state : `${state} Zuerst „Dateien zurücklegen“ unter „SD-Karte prüfen“.`;
}

/** Folder numbers for new albums: the first free ones, in the order of the list. */
function assignTargets(list: ImportAlbum[], scan: SdScan): ImportAlbum[] {
  // An album of which nothing is left to add takes no number from the others.
  const albums = list.map((a) => (a.tracks.length || a.append || !a.target ? a : { ...a, target: 0 }));
  // A number whose files wait in the helper folder is not free.
  const reserved = waitingFolders(scan);
  for (const a of albums) if (a.target) reserved.add(a.target);
  return albums.map((a) => {
    if (a.target || !a.tracks.length) return a;
    const n = nextFolderNumber(scan, reserved) ?? 0;
    if (n) reserved.add(n);
    return { ...a, target: n };
  });
}

/**
 * Albums of files from "Entdecken": the kind follows the list (a story,
 * a song), and a publisher that allows no changes gets its files unchanged.
 */
export function withOrigins(a: ImportAlbum): ImportAlbum {
  const facts = albumFromSources(a.tracks);
  if (!facts) return a;
  const out: ImportAlbum = { ...a };
  if (!a.append && facts.kind) out.kind = facts.kind;
  if (facts.unchanged) {
    out.unchanged = true;
    out.split = 'none';
  }
  return out;
}

/** Files that do not come from the user's disk (downloads from a web page or from "Entdecken"). */
export interface AddOptions {
  /** Facts per file that win over its tags: titles, album, order. */
  hints?: Map<ByteSource, Partial<TrackInfo>>;
  /** Source and licence per file (files from "Entdecken"). */
  origins?: Map<ByteSource, TrackOrigin>;
  /** Entries that could not be loaded, listed with the files that are not transferred. */
  rejected?: RejectedEntry[];
  /** Removes the files once no album uses them any more. */
  release?: () => unknown;
}

export interface AddResult {
  /** Audio files that can be used. */
  accepted: number;
  /** The files of this call that cannot be used, and why. */
  rejected: RejectedEntry[];
  /** Stopped before the files were added (cancelled, or files added again meanwhile). */
  cancelled?: boolean;
  /** Files of this call left out because they were in the selection already. */
  doubled?: number;
}

/** Calls of addSources run one after the other, so one reading never cuts off another. */
let queue: Promise<unknown> = Promise.resolve();
/** Calls that have not finished yet. */
let pending = 0;
/** Counts discarded imports: files waiting for one do not end up in the next. */
let generation = 0;

/**
 * Reads the dropped, picked or downloaded files and groups them into albums,
 * after the files of earlier calls (right away when none runs). Changes made
 * to the albums while the files are read are kept.
 */
export function addSources(sources: ByteSource[], opts: AddOptions = {}): Promise<AddResult> {
  const gen = generation;
  const go = async () => {
    try {
      return await readAndGroup(sources, opts, gen);
    } finally {
      pending--;
    }
  };
  const run = pending++ ? queue.then(go) : go();
  queue = run.catch(() => undefined);
  return run;
}

async function readAndGroup(sources: ByteSource[], opts: AddOptions, gen: number): Promise<AddResult> {
  const s = card.value;
  // Discarded meanwhile, no card, or the transfer has started: nothing is added.
  const phase = session.value.phase;
  if (gen !== generation || !s?.scan || !sources.length || phase === 'writing' || phase === 'done') {
    if (opts.release) runRelease(opts.release);
    return { accepted: 0, rejected: [], cancelled: true };
  }
  if (opts.release) owned.add({ sources: new Set(sources), release: opts.release });
  // The same file picked or dropped again: it is in the selection already.
  const chosen = new Set(session.value.albums.flatMap((a) => tracksAndLeftOut(a).map((t) => sameFileKey(t.source))));
  const fresh = sources.filter((src) => !chosen.has(sameFileKey(src)));
  const doubled = sources.length - fresh.length;
  if (!fresh.length) {
    releaseUnused();
    return { accepted: 0, rejected: [], doubled };
  }
  sources = fresh;
  const forFolder = session.value.forFolder;
  const ctrl = new AbortController();
  controller = ctrl;
  update({ phase: 'reading', reading: { done: 0, total: sources.length } });
  try {
    const read = await readSources(sources, ctrl.signal, (done, total) => update({ reading: { done, total } }), opts.hints, opts.origins, doubled === 0);
    if (ctrl.signal.aborted) return { accepted: 0, rejected: [], cancelled: true };
    read.rejected.push(...(opts.rejected ?? []));
    let drafts = groupIntoAlbums(read.inputs, { splitMinutes: settings.value.splitMinutes });
    await lookOnCard(drafts.flatMap((d) => d.tracks), s).catch(() => undefined);
    if (ctrl.signal.aborted) return { accepted: 0, rejected: [], cancelled: true };
    const entry = forFolder ? s.catalog?.folders[folderName(forFolder)] : undefined;
    const albumsIn = albumsPerFolder(drafts);
    const covers = forFolder
      ? [drafts[0] && !entry?.cover && !session.value.albums[0]?.cover && !session.value.albums[0]?.noCover ? await findCover(drafts[0], read.images, albumsIn).catch(() => undefined) : undefined]
      : await mapLimit(drafts, 2, (d) => findCover(d, read.images, albumsIn).catch(() => undefined));
    if (ctrl.signal.aborted) return { accepted: 0, rejected: [], cancelled: true };
    // The session as it is now: changes made while reading stay.
    const now = session.value;
    let albums: ImportAlbum[];
    if (forFolder) {
      // Everything goes into one folder: keep the order of the albums, one after the other.
      const existing = now.albums[0];
      const before = existing ? withLeftOut(existing) : undefined;
      const tracks: DraftTrack[] = [...(before?.tracks ?? []), ...drafts.flatMap((d) => d.tracks)];
      const cover = existing?.cover ?? (existing?.noCover ? undefined : covers[0]);
      const album: ImportAlbum = {
        id: existing?.id ?? drafts[0]?.id ?? 'append',
        title: entry?.title ?? `Ordner ${folderName(forFolder)}`,
        artist: entry?.artist,
        kind: entry?.kind ?? drafts[0]?.kind ?? 'hoerspiel',
        tracks,
        durationSec: tracks.every((t) => t.info?.durationSec !== undefined) ? tracks.reduce((sum, t) => sum + (t.info?.durationSec ?? 0), 0) : undefined,
        split: appendSplit(tracks, existing, drafts),
        splitMinutes: existing?.splitMinutes ?? settings.value.splitMinutes,
        target: forFolder,
        append: true,
        // Going on with a transfer that stopped: that stays so.
        resume: existing?.resume,
        coverFrom: existing?.coverFrom,
        noCover: existing?.noCover,
        keep: existing?.keep,
      };
      if (existing?.coverUrl) URL.revokeObjectURL(existing.coverUrl);
      // No album without files: when none of them can go there, the reasons are what there is to see.
      albums = tracks.length ? [withoutDoubles(withCoverUrl(withOrigins({ ...album, cover, unchanged: existing?.unchanged })))] : [];
      drafts = [];
    } else {
      albums = drafts.map((d, i) => withoutDoubles(withCoverUrl(withOrigins({ ...d, cover: covers[i], target: 0, append: false }))));
      albums = assignTargets([...now.albums, ...albums], s.scan);
    }
    const seen = new Set(now.rejected.map((r) => r.name));
    const rejected = [...now.rejected, ...read.rejected.filter((r) => !seen.has(r.name))];
    // Files that cannot go to the card are shown with the reason, also when none is left.
    update({ phase: afterReading({ albums, rejected }), reading: undefined, albums, rejected });
    return { accepted: read.inputs.filter((f) => !f.error).length, rejected: read.rejected, ...(doubled ? { doubled } : {}) };
  } catch (e) {
    if (ctrl.signal.aborted) return { accepted: 0, rejected: [], cancelled: true };
    update({ phase: afterReading(session.value), reading: undefined });
    throw e;
  }
}

/**
 * A file counts as picked already when it is the same file on disk (desktop),
 * or has the same name, size and time of change. Not by the path inside a
 * picked folder: the same file picked alone has none.
 */
function sameFileKey(s: ByteSource): string {
  if (s.path) return `p|${s.path}`;
  const mod = typeof File !== 'undefined' && s.blob instanceof File ? s.blob.lastModified : '';
  return `${s.name.toLowerCase()}|${s.size}|${mod}`;
}

/** The review shows the albums, or why none of the files can go to the card; with neither, back to the start. */
function afterReading(s: Pick<ImportSession, 'albums' | 'rejected'>): Phase {
  return s.albums.length || s.rejected.length ? 'review' : 'pick';
}

/**
 * How to cut when files are added to a folder: what was chosen for the long
 * files picked before, else what a new album would get. "Nicht teilen" after
 * a pick without long files was no choice, and chapters only work when every
 * long file has them.
 */
function appendSplit(tracks: DraftTrack[], existing: ImportAlbum | undefined, drafts: AlbumDraft[]): SplitMode {
  const long = tracks.filter(isLongTrack);
  if (!tracks.some(isCuttable)) return 'none';
  const split = (existing?.tracks.some(isCuttable) ? existing.split : undefined) ?? drafts.find((d) => d.split !== 'none')?.split ?? 'pauses';
  return split === 'chapters' && !long.every((t) => (t.info?.chapters?.length ?? 0) > 1) ? 'pauses' : split;
}

/**
 * How an album with other files cuts: as before while it has something to
 * cut. Without the whole album that "An den Albumtiteln" was about, long
 * files go back to the pauses.
 */
function splitAfter(tracks: DraftTrack[], split: SplitMode): SplitMode {
  if (!tracks.some(isCuttable)) return 'none';
  if (split === 'tracks' && !tracks.some(hasAlbumCuts)) return 'pauses';
  return split;
}

export function cancelReading() {
  controller?.abort();
  update({ phase: afterReading(session.value), reading: undefined });
}

/* ------------------------------------------------------------------ editing */

/** The phase after the albums were changed: reading goes on (more files come). */
function phaseAfterEdit(albums: ImportAlbum[]): Phase {
  if (session.value.phase === 'reading') return 'reading';
  return albums.length ? 'review' : 'pick';
}

/** The import holds a recording (recordingImport.ts): the review speaks of it, not of an album. */
export function markRecording() {
  update({ recording: true });
}

/** A recording is called what was typed for it, not what its file may be called. */
export function nameRecording(source: ByteSource, title: string) {
  update({
    albums: session.value.albums.map((a) =>
      a.tracks.some((t) => t.source === source)
        ? { ...a, ...(a.append || a.tracks.length > 1 ? {} : { title }), tracks: a.tracks.map((t) => (t.source === source ? { ...t, title } : t)) }
        : a,
    ),
  });
}

export function updateAlbum(id: string, patch: Partial<ImportAlbum>) {
  // Another folder: other titles are there already.
  const moved = 'target' in patch || 'append' in patch;
  const albums = session.value.albums.map((a) => (a.id === id ? (moved ? withoutDoubles({ ...a, ...patch }) : { ...a, ...patch }) : a));
  const scan = card.value?.scan;
  update({ albums: moved && scan ? assignTargets(albums, scan) : albums, edited: true });
}

/* ------------------------------------------------------------------ titles that are there already */

/** All titles of the album as they were picked, those left out too. */
function tracksAndLeftOut(a: Pick<ImportAlbum, 'tracks' | 'leftOut'>): DraftTrack[] {
  const tracks = [...a.tracks];
  for (const l of a.leftOut ?? []) tracks.splice(Math.min(l.at, tracks.length), 0, l.track);
  return tracks;
}

/** The album with its left out titles back in their places. */
function withLeftOut(a: ImportAlbum): ImportAlbum {
  return a.leftOut?.length ? { ...withTracks(a, tracksAndLeftOut(a)), leftOut: undefined } : a;
}

/** Looks where the picked titles are on the SD card already (doubles.ts). */
async function lookOnCard(tracks: DraftTrack[], s: NonNullable<typeof card.value>): Promise<void> {
  const titles: CardTitle[] = (s.scan?.folders ?? []).flatMap((f) => {
    const entry = s.catalog?.folders[f.name];
    const named = new Map(entry?.tracks.map((t) => [t.file, t]));
    return f.tracks.map((t) => {
      const n = named.get(t.name);
      return { folder: f.number, file: t.name, size: t.size, title: n?.title, artist: entry?.artist, durationSec: n?.durationSec, exact: n?.durationExact };
    });
  });
  if (!titles.length) return;
  const found = await findOnCard(tracks, titles, printOf, async (t) => {
    try {
      return await soundFingerprint(await (await s.volume.root.dir(folderName(t.folder))).source(t.file));
    } catch {
      return undefined;
    }
  });
  for (const [source, where] of found) onCard.set(source, where);
}

/**
 * Leaves out what is there already, sound for sound: a file that is in the
 * album twice, titles that are in the folder the album goes to, and, when
 * most of a new album is in one folder of the card (a download folder that
 * grew, picked again), those as well. Single titles that are also in another
 * folder stay: two cards may share a song, and every episode has the same
 * opening. „Trotzdem dazu“ (keepDoubles) turns it off.
 */
export function withoutDoubles(album: ImportAlbum): ImportAlbum {
  if (album.resume) return album;
  const a = withLeftOut(album);
  const out = new Map<DraftTrack, Omit<LeftOut, 'track' | 'at'>>();
  if (!a.keep?.includes('album')) for (const d of doublesInside(a.tracks, printOf).sure) out.set(d.track, { kind: 'album', of: d.of.title });
  const inFolder = (t: DraftTrack, folder: number) => !!onCard.get(t.source)?.some((x) => x.sure && x.folder === folder);
  const left = a.tracks.filter((t) => !out.has(t));
  if (a.append) {
    if (!a.keep?.includes('target')) for (const t of left) if (inFolder(t, a.target)) out.set(t, { kind: 'target', folder: a.target });
  } else if (!a.keep?.includes('card')) {
    const count = new Map<number, number>();
    for (const t of left) for (const f of new Set(onCard.get(t.source)?.filter((x) => x.sure).map((x) => x.folder))) count.set(f, (count.get(f) ?? 0) + 1);
    const [folder, n] = [...count].sort((x, y) => y[1] - x[1] || x[0] - y[0])[0] ?? [0, 0];
    if (n && (n === left.length || (n > 1 && n * 2 > left.length))) for (const t of left) if (inFolder(t, folder)) out.set(t, { kind: 'card', folder });
  }
  if (!out.size) return a;
  const leftOut: LeftOut[] = [];
  a.tracks.forEach((track, at) => {
    const why = out.get(track);
    if (why) leftOut.push({ track, at, ...why });
  });
  return { ...withTracks(a, a.tracks.filter((t) => !out.has(t))), planned: undefined, leftOut };
}

/** „Trotzdem dazu“: the titles left out for this reason come back to their places and stay. */
export function keepDoubles(id: string, kind: DoubleKind) {
  const scan = card.value?.scan;
  const albums = session.value.albums.map((a) => (a.id === id ? withoutDoubles({ ...a, keep: [...(a.keep ?? []), kind] }) : a));
  update({ albums: scan ? assignTargets(albums, scan) : albums, edited: true });
}

/* ------------------------------------------------------------------ whole albums in one folder */

/** „Nach Album aufteilen“: how many albums the folder would become, 0 when it is one. */
export function albumsToSplit(a: ImportAlbum): number {
  return a.append || a.resume ? 0 : albumsInside(a);
}

/** Every album of the folder gets a folder of its own on the card. */
export async function splitIntoAlbums(id: string): Promise<void> {
  const whole = session.value.albums.find((a) => a.id === id);
  if (!whole || !albumsToSplit(whole)) return;
  const drafts = splitByAlbum(withLeftOut(whole));
  const covers = await mapLimit(drafts, 2, (d) => findCover(d, new Map(), new Map()).catch(() => undefined));
  const scan = card.value?.scan;
  const s = session.value;
  if (!scan || s.phase !== 'review' || !s.albums.includes(whole)) return;
  const parts = drafts.map((d, i) => withoutDoubles(withCoverUrl(withOrigins({ ...d, cover: covers[i], target: 0, append: false, keep: whole.keep }))));
  // The first one takes the number the folder had.
  if (parts[0]?.tracks.length) parts[0].target = whole.target;
  const albums = assignTargets(s.albums.flatMap((a) => (a.id === id ? parts : [a])), scan);
  update({ albums, taken: { whole, parts: parts.map((p) => p.id) }, edited: true });
}

/** „Wieder zusammenlegen“: possible while all of them are there. */
export function joinAgain() {
  const s = session.value;
  const scan = card.value?.scan;
  if (!scan || !s.taken || !canJoinAgain(s)) return;
  const { whole, parts } = s.taken;
  revokeCovers(s.albums.filter((a) => parts.includes(a.id)));
  const first = s.albums.findIndex((a) => parts.includes(a.id));
  const albums = s.albums.flatMap((a, i) => (i === first ? [withCoverUrl({ ...whole, coverUrl: undefined, target: 0 })] : parts.includes(a.id) ? [] : [a]));
  update({ albums: assignTargets(albums, scan), taken: undefined, edited: true });
}

export function canJoinAgain(s: Pick<ImportSession, 'albums' | 'taken'>): boolean {
  return !!s.taken?.parts.every((id) => s.albums.some((a) => a.id === id));
}

/** Whether the titles of `a` can go into the new folder of `into` before the transfer (joinAlbums). */
export function canJoinAlbums(a: ImportAlbum, into: ImportAlbum): boolean {
  const whole = (x: ImportAlbum) => !x.append && !x.resume && x.tracks.length > 0;
  return a !== into && whole(a) && whole(into) && !a.unchanged === !into.unchanged && trackCountOf(a).count + trackCountOf(into).count <= MAX_TRACKS;
}

/** Puts the titles of one album of the selection into another („CD 2“ picked after „CD 1“): one folder on the card. Returns how to undo it. */
export function joinAlbums(id: string, intoId: string): (() => void) | undefined {
  const s = session.value;
  const scan = card.value?.scan;
  const from = s.albums.find((a) => a.id === id);
  const into = s.albums.find((a) => a.id === intoId);
  if (!scan || !from || !into || !canJoinAlbums(from, into)) return undefined;
  const tracks = joinTracks(tracksAndLeftOut(into), tracksAndLeftOut(from));
  const split = into.split === 'none' ? from.split : into.split;
  const cover = into.cover || into.noCover ? {} : { cover: from.cover, coverFrom: from.coverFrom, coverUrl: undefined };
  const base = { ...into, ...cover, split, part: undefined, planned: undefined, leftOut: undefined, keep: [...new Set([...(into.keep ?? []), ...(from.keep ?? [])])] };
  const joined = withoutDoubles(withTracks(into.cover ? base : withCoverUrl(base), tracks));
  update({ albums: assignTargets(s.albums.flatMap((a) => (a === from ? [] : a === into ? [joined] : [a])), scan), edited: true });
  return () => {
    const now = session.value;
    if (now.phase !== 'review' || !now.albums.some((a) => a.id === intoId) || now.albums.some((a) => a.id === id)) return;
    update({ albums: assignTargets(now.albums.flatMap((a) => (a.id === intoId ? [into, { ...from, target: 0 }] : [a])), scan), edited: true });
  };
}

export function removeAlbum(id: string) {
  const s = session.value;
  const gone = s.albums.find((a) => a.id === id);
  if (gone?.coverUrl) URL.revokeObjectURL(gone.coverUrl);
  const albums = s.albums.filter((a) => a.id !== id);
  update({ albums, phase: phaseAfterEdit(albums), edited: true });
}

/** An album that lost its last title comes back where it was („Rückgängig“); a number given away meanwhile is chosen anew. */
export function restoreAlbum(album: ImportAlbum, at: number) {
  const s = session.value;
  const scan = card.value?.scan;
  if ((s.phase !== 'review' && s.phase !== 'pick') || s.albums.some((a) => a.id === album.id)) return;
  const taken = !album.append && s.albums.some((a) => !a.append && a.target === album.target);
  const albums = [...s.albums];
  albums.splice(Math.min(at, albums.length), 0, taken ? { ...album, target: 0 } : album);
  update({ albums: scan ? assignTargets(albums, scan) : albums, phase: 'review', edited: true });
}

/** The album with other files: its playing time and cutting follow them. */
function withTracks(a: ImportAlbum, tracks: DraftTrack[]): ImportAlbum {
  const durations = tracks.map((t) => t.info?.durationSec);
  const durationSec = durations.every((d) => d !== undefined) ? (durations as number[]).reduce((x, y) => x + y, 0) : undefined;
  return { ...a, tracks, durationSec, split: splitAfter(tracks, a.split) };
}

export function updateTracks(id: string, mutate: (tracks: DraftTrack[]) => DraftTrack[]) {
  const s = session.value;
  const albums = s.albums
    .map((a) => {
      if (a.id !== id) return a;
      return { ...withTracks(a, mutate([...a.tracks])), planned: undefined };
    })
    .filter((a) => a.id !== id || a.tracks.length);
  update({ albums, phase: phaseAfterEdit(albums), edited: true });
}

/**
 * „Zuschneiden …“ for titles that are not on the card yet (0.6, #131): each
 * gets its file cut as `edits` says, from the file as it was picked (a title
 * cut before is cut again from the whole), held in memory until it goes to
 * the card. The picked files stay as they are. An edit that leaves the
 * whole title gives it back its own file. Titles are found by their source
 * as the list has it now; `skipped`: those that could not be cut (not an
 * MP3 frame by frame, too little left).
 */
export async function trimTracks(id: string, edits: ReadonlyMap<ByteSource, TrimEdit>, opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {}): Promise<{ cut: number; skipped: string[] }> {
  const signal = opts.signal ?? new AbortController().signal;
  const album = session.value.albums.find((a) => a.id === id);
  if (!album) return { cut: 0, skipped: [] };
  // Fetched when needed: the cutting code stays out of the start of the app.
  const [{ scanMp3 }, { isUntouched, writeTrimEdit }, { infoAfterTrim, trimmedTrack, untrimmedTrack }] = await Promise.all([
    import('../../core/audio/mp3frames'),
    import('../../core/audio/trimedit'),
    import('../../core/library/trimmed'),
  ]);
  const done = new Map<ByteSource, DraftTrack>();
  const skipped: string[] = [];
  const todo = album.tracks.filter((t) => edits.has(t.source));
  let n = 0;
  for (const t of todo) {
    if (signal.aborted) break;
    const edit = edits.get(t.source)!;
    const original = t.trimmed?.source ?? t.source;
    try {
      const index = await scanMp3(original, { signal });
      if (index.layer !== 3) throw new Error('keine MP3');
      if (isUntouched(edit, index.durationSec)) done.set(t.source, untrimmedTrack(t));
      else {
        const blob = await writeTrimEdit(original, index, edit, { signal });
        const source = fileSource(blob, original.name, original.relativePath);
        const cutIndex = await scanMp3(source, { signal });
        const info = await withMp3Check(source, infoAfterTrim(t.trimmed?.info ?? t.info, edit, cutIndex.durationSec), signal, false);
        done.set(t.source, trimmedTrack(t, edit, { source, info }));
      }
    } catch (e) {
      if (signal.aborted) throw e;
      skipped.push(t.title || t.source.name);
    }
    opts.onProgress?.(++n, todo.length);
  }
  if (done.size) updateTracks(id, (list) => list.map((x) => done.get(x.source) ?? x));
  return { cut: [...done.values()].filter((t) => t.trimmed).length, skipped };
}

/**
 * Whether a title still to be copied can be cut here, and if not, why
 * (a toast says it). It is cut from the picked file, which stays as it is.
 */
export function trimPendingProblem(a: ImportAlbum, t: DraftTrack): { title: string; text: string } | null {
  if (a.unchanged) return { title: 'Titel nicht veränderbar', text: 'Der Anbieter erlaubt keine Änderungen.' };
  if (!isPlayableAsIs(t))
    return { title: 'Zuschneiden geht hier nur bei MP3-Dateien', text: 'Die Datei wird beim Kopieren zu MP3. Danach geht Zuschneiden hier oder auf der Seite des Ordners.' };
  if (a.resume?.parts.has(t.source)) return { title: 'Ein Teil davon ist schon auf der SD-Karte', text: 'Zuschneiden erst nach dem Rest, auf der Seite des Ordners.' };
  return null;
}

/** „Schnitt zurücknehmen“: the title gets its own file again (as core/library/trimmed.ts untrimmedTrack). */
export function untrimTrack(id: string, source: ByteSource) {
  updateTracks(id, (list) =>
    list.map((x) => {
      if (x.source !== source || !x.trimmed) return x;
      const { trimmed, ...rest } = x;
      return { ...rest, source: trimmed.source, info: trimmed.info, albumCuts: trimmed.albumCuts };
    }),
  );
}

/** A picture chosen in the review (`from`: where from), or none at all. */
export function setCoverFor(id: string, cover: { data: Uint8Array; mimeType: string } | undefined, from?: ImportAlbum['coverFrom']) {
  const a = session.value.albums.find((x) => x.id === id);
  if (!a) return;
  if (a.coverUrl) URL.revokeObjectURL(a.coverUrl);
  updateAlbum(id, withCoverUrl({ ...a, cover, coverUrl: undefined, coverFrom: cover ? from : undefined, noCover: !cover }));
}

/* ------------------------------------------------------------------ checks */

export interface Problem {
  album?: string;
  text: string;
  /** Files of the folder wait in the helper folder: the health check puts them back. */
  helper?: boolean;
  /** About single titles of the album: leaving the whole album out is not the answer. */
  inside?: boolean;
  /** A second line: which titles it is about. */
  detail?: string;
  /** The one title that breaks off before its end: to hear how it does. */
  cutOff?: ByteSource;
  /** Titles that can be taken out („Weglassen“, dropTracks). */
  leave?: ByteSource[];
  /** Nothing is wrong, it is only good to know. */
  note?: boolean;
  /** Titles left out already: „Trotzdem dazu“ brings them back (keepDoubles). */
  back?: DoubleKind;
  /** The folder on the SD card that has them, or the whole album: the album could go to its end. */
  folder?: number;
  /** Another album of the selection it may belong to („CD 2“ picked after „CD 1“): joinAlbums puts them together. */
  join?: string;
}

/** Everything that would stop the import, in plain words. */
export function problems(sess: ImportSession, scan: SdScan): Problem[] {
  const out: Problem[] = [];
  const used = new Map<number, string>();
  /** Tracks the albums so far put into each folder. */
  const planned = new Map<number, number>();
  const waiting = waitingFolders(scan);
  for (const a of sess.albums) {
    if (!a.tracks.length) continue;
    if (!a.target) {
      out.push({ album: a.id, text: `Für „${a.title}“ ist kein Ordner mehr frei. Eine Box kann höchstens 99 Ordner abspielen.` });
      continue;
    }
    // Several albums may go onto the end of one folder; only two new folders under one number clash.
    if (!a.append) {
      const other = used.get(a.target);
      if (other) out.push({ album: a.id, text: `„${a.title}“ und „${other}“ wollen beide in Ordner ${folderName(a.target)}.` });
      used.set(a.target, a.title);
    }
    if (waiting.has(a.target)) out.push({ album: a.id, text: helperWaiting(a.target, 'below'), helper: true });
    const existing = scan.folders.find((f) => f.number === a.target);
    if (existing && !a.append) out.push({ album: a.id, text: `Ordner ${folderName(a.target)} gibt es schon.` });
    const base = a.append && existing ? lastTrackFor(a, existing) : 0;
    if (a.resume?.box && a.resume.box !== card.value?.catalog?.id) {
      out.push({ album: a.id, text: OTHER_BOX });
      continue;
    }
    if (a.resume && base !== a.resume.last) out.push({ album: a.id, text: changedSinceStop(a.target) });
    // What albums before this one put into the same folder counts too.
    const have = base + (planned.get(a.target) ?? 0);
    const { count, exact } = trackCountOf(a);
    planned.set(a.target, (planned.get(a.target) ?? 0) + count);
    if (have + count > MAX_TRACKS) out.push({ album: a.id, text: tooManyTitles(a, have + count, exact) });
  }
  return out;
}

/**
 * Where the albums' titles land in their folders, in the order they are
 * written: an album onto a folder starts after the tracks there and after
 * the albums before it in the list. `exact` is false while the number of
 * titles is an estimate (files still to be cut). For the extra "Mehr als 99
 * Hörspiele", which names each album's tracks before the transfer.
 */
export function plannedRanges(sess: Pick<ImportSession, 'albums'>, scan: SdScan): Map<string, { first: number; last: number; exact: boolean }> {
  const out = new Map<string, { first: number; last: number; exact: boolean }>();
  const next = new Map<number, number>();
  for (const a of sess.albums) {
    if (!a.target || !a.tracks.length) continue;
    const existing = scan.folders.find((f) => f.number === a.target);
    const base = a.append && existing ? Math.max(0, ...existing.tracks.map((t) => t.number)) : 0;
    const first = next.get(a.target) ?? base + 1;
    const { count, exact } = trackCountOf(a);
    out.set(a.id, { first, last: first + count - 1, exact });
    next.set(a.target, first + count);
  }
  return out;
}

/**
 * Extra "Mehr als 99 Hörspiele": every album that would make a folder of its
 * own goes onto the end of `folder` instead, one after the other in the order
 * of the list. The tracks in the folder keep their numbers. A folder not on
 * the card yet is made by the first of them. Albums going onto other folders
 * stay where they go.
 */
export function gatherInto(folder: number) {
  const scan = card.value?.scan;
  if (!scan || !folder) return;
  const exists = scan.folders.some((f) => f.number === folder);
  let first = !exists;
  const albums = session.value.albums.map((a) => {
    if ((a.append && a.target !== folder) || !a.tracks.length) return a;
    // A transfer that stopped goes on where it was.
    if (a.resume) return a;
    const append = !first;
    first = false;
    return withoutDoubles({ ...a, target: folder, append });
  });
  update({ albums, edited: true });
}

/** Undoes gatherInto: the albums going onto `folder` get folders of their own again (but a transfer that stopped). */
export function spreadOut(folder: number) {
  const scan = card.value?.scan;
  if (!scan) return;
  const albums = session.value.albums.map((a) => (a.target === folder && !a.resume ? withoutDoubles({ ...a, target: 0, append: false }) : a));
  update({ albums: assignTargets(albums, scan), edited: true });
}

/**
 * What the add page offers when a series comes in several albums, or when
 * no folder is free any more: to put the albums as episodes into one folder (a folder of the
 * series on the card, when there is one with room), or, with nothing to put
 * them into, to pack a series on the card first.
 */
export type PackOffer =
  | { kind: 'gather'; series: string; albums: string[]; target: number; existing: boolean }
  | { kind: 'packed'; series: string; albums: string[]; target: number }
  | { kind: 'pack'; albums: number };

export function packOffer(sess: Pick<ImportSession, 'albums' | 'forFolder' | 'packed'>, scan: SdScan, catalog: Pick<Catalog, 'folders'> | null | undefined): PackOffer | null {
  if (sess.forFolder) return null;
  const done = sess.packed?.find((p) => sess.albums.some((a) => a.target === p.folder));
  if (done) return { kind: 'packed', series: done.title, albums: sess.albums.filter((a) => a.target === done.folder).map((a) => a.id), target: done.folder };
  const loose = sess.albums.filter((a) => !a.append && !a.resume && a.tracks.length);
  const groups = new Map<string, { name: string; albums: ImportAlbum[] }>();
  for (const a of loose) {
    const name = seriesOfTitle(a.title);
    if (!name) continue;
    const g = groups.get(seriesKey(name)) ?? { name, albums: [] };
    g.albums.push(a);
    groups.set(seriesKey(name), g);
  }
  /** A folder of the series on the card with room for `count` more tracks: named like it, or noting it. */
  const home = (key: string, count: number) =>
    scan.folders.find((f) => {
      const e = catalog?.folders[f.name];
      if (!e || (seriesKey(e.title) !== key && seriesKey(e.series ?? '') !== key)) return false;
      return Math.max(0, ...f.tracks.map((t) => t.number)) + count <= MAX_TRACKS;
    });
  const fits = (g: { albums: ImportAlbum[] }) => g.albums.reduce((n, a) => n + trackCountOf(a).count, 0);
  const homeless = loose.filter((a) => !a.target);
  const best = [...groups.entries()]
    .map(([key, g]) => ({ key, ...g, home: home(key, fits(g)) }))
    .filter((g) => (g.albums.length >= 2 && (g.home || fits(g) <= MAX_TRACKS)) || (g.home && g.albums.some((a) => !a.target)))
    .sort((a, b) => b.albums.length - a.albums.length)[0];
  if (best) {
    const target = best.home?.number ?? best.albums.find((a) => a.target)?.target ?? 0;
    if (target) return { kind: 'gather', series: best.name, albums: best.albums.map((a) => a.id), target, existing: !!best.home };
  }
  return homeless.length ? { kind: 'pack', albums: homeless.length } : null;
}

/** Takes the offer: the albums go into `target` as episodes, the first makes the folder when it is new. */
export function packAlbums(offer: Extract<PackOffer, { kind: 'gather' }>) {
  const scan = card.value?.scan;
  if (!scan) return;
  let first = !scan.folders.some((f) => f.number === offer.target);
  const ids = new Set(offer.albums);
  const albums = session.value.albums.map((a) => {
    if (!ids.has(a.id)) return a;
    const append = !first;
    first = false;
    return withoutDoubles({ ...a, target: offer.target, append });
  });
  update({ albums: assignTargets(albums, scan), packed: [...(session.value.packed ?? []).filter((p) => p.folder !== offer.target), { folder: offer.target, title: offer.series }], edited: true });
}

/** Undoes packAlbums: every album gets a folder of its own again. */
export function unpackAlbums(folder: number) {
  update({ packed: session.value.packed?.filter((p) => p.folder !== folder) });
  spreadOut(folder);
}

/** After folders on the card were packed: albums without a folder get one of the numbers that became free. */
export function refillTargets() {
  const scan = card.value?.scan;
  if (scan) update({ albums: assignTargets(session.value.albums, scan) });
}

/** Title and artist without case, spaces and punctuation: "Bibi & Tina 1" and "bibi tina 1" are the same. */
function albumKey(title: string, artist: string | undefined): string {
  const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return `${norm(title)}|${norm(artist ?? '')}`;
}

/** Takes titles out of the album („Weglassen“ of a hint). */
export function dropTracks(id: string, sources: readonly ByteSource[]) {
  const gone = new Set(sources);
  updateTracks(id, (tracks) => tracks.filter((t) => !gone.has(t.source)));
}

const quoted = (titles: readonly string[], max = 3) => listing([...new Set(titles)].map((t) => `„${t}“`), max);

/** What was left out of an album, one line for each reason. */
function leftOutNotes(a: ImportAlbum): Problem[] {
  const out: Problem[] = [];
  for (const kind of ['album', 'target', 'card'] as const) {
    const gone = (a.leftOut ?? []).filter((l) => l.kind === kind);
    // Nothing left of the album: that all of it is there already says it all.
    if (!gone.length || (kind === 'album' && !a.tracks.length && a.leftOut!.length > gone.length)) continue;
    const titles = gone.map((l) => l.track.title);
    const one = gone.length === 1;
    const all = kind !== 'album' && !a.tracks.length;
    const which = one ? `„${titles[0]}“ ist` : `${all ? 'Alle ' : ''}${gone.length} Titel sind`;
    const other = gone.filter((l) => l.of && normalizeTitle(l.of) !== normalizeTitle(l.track.title));
    out.push({
      album: a.id,
      inside: true,
      back: kind,
      folder: kind === 'card' ? gone[0].folder : undefined,
      text: kind === 'album' ? `${which} doppelt` : kind === 'target' ? `${which} schon im Ordner` : `${which} schon in Ordner ${folderName(gone[0].folder!)} auf der SD-Karte`,
      // The same sound under two names: which one it is the same as (a broken download).
      detail: other.length ? `Weggelassen: ${listing(other.map((l) => `„${l.track.title}“ (gleich wie „${l.of}“)`), 3)}` : one || all ? 'Weggelassen' : `Weggelassen: ${quoted(titles)}`,
    });
  }
  return out;
}

const normalizeTitle = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * What about the albums is worth a word: titles left out because they are
 * there already, titles that may be there twice, gaps, and albums that look
 * like one picked twice or like one on the card already. Only hints: two
 * albums may have the same name and still differ.
 */
export function doubles(sess: ImportSession, catalog: Catalog | undefined, notOnCard: ReadonlySet<number> = new Set()): Problem[] {
  const out: Problem[] = [];
  const cardAlbums = new Map<string, string>();
  for (const [name, f] of Object.entries(catalog?.folders ?? {})) cardAlbums.set(albumKey(f.title, f.artist), name);
  const seen = new Map<string, ImportAlbum>();
  const unusable = sess.rejected.map((r) => r.name);
  sess.albums.forEach((a, index) => {
    out.push(...leftOutNotes(a));
    if (a.tracks.length) out.push(...maybeDouble(a, sess.albums.slice(0, index)));
    // The rest of an album lacks its start on purpose: that start is on the SD card already.
    // A title left out is not missing, but a second copy with the same number hides the gaps.
    const gaps = a.resume ? [] : numberGaps(tracksAndLeftOut(a), unusable);
    for (const gap of gaps.length || a.resume || a.leftOut?.some((l) => l.kind !== 'album') ? gaps : numberGaps(a.tracks, unusable)) {
      const where = gap.disc ? ` auf CD ${gap.disc}` : '';
      const which = gap.missing.length === 1 ? `fehlt Titel ${gap.missing[0]}` : `fehlen die Titel ${listing(gap.missing.map(String))}`;
      out.push({ album: a.id, inside: true, text: `In „${a.title}“${where} ${which}.` });
    }
    if (!a.resume && discsMixed(a.tracks)) out.push({ album: a.id, inside: true, text: `In „${a.title}“ kommen die Nummern der Titel doppelt vor, vermutlich von mehreren CDs. Mit einem Ordner je CD stimmt die Reihenfolge.` });
    const cut = a.tracks.filter((t) => t.info?.cutOffOfSec);
    if (cut.length) {
      const times = (t: DraftTrack) => [formatDuration(t.info!.durationSec), formatDuration(t.info!.cutOffOfSec)];
      out.push({
        album: a.id,
        inside: true,
        text: cut.length === 1 ? `„${cut[0].title}“ bricht nach ${times(cut[0])[0]} ab, angegeben sind ${times(cut[0])[1]}. Vermutlich ein abgebrochener Download.` : `${cut.length} Titel brechen vor dem Ende ab. Vermutlich abgebrochene Downloads.`,
        detail: cut.length > 1 ? listing(cut.map((t) => `„${t.title}“ nach ${times(t)[0]}, angegeben sind ${times(t)[1]}`)) : undefined,
        leave: cut.map((t) => t.source),
        cutOff: cut.length === 1 ? cut[0].source : undefined,
      });
    }
    const short = tooShort(a.tracks);
    if (short.length) {
      const names = listing(short.map((t) => `„${t.title}“`));
      out.push({
        album: a.id,
        inside: true,
        text: `In „${a.title}“ ${short.length === 1 ? 'ist' : 'sind'} ${names} kürzer als ${SHORT_SEC} Sekunden. Vermutlich ${short.length === 1 ? 'ist die Datei' : 'sind die Dateien'} kaputt.`,
        leave: short.map((t) => t.source),
      });
    }
    if (a.append || !a.title.trim() || !a.tracks.length) return;
    const key = albumKey(a.title, a.artist);
    const name = cardAlbums.get(key);
    const before = seen.get(key);
    if (before && canJoinAlbums(a, before) && !sharesTitles(before, a)) out.push({ album: a.id, note: true, inside: true, join: before.id, text: `${before.target ? `Nr. ${folderName(before.target)}` : 'Ein anderes Album der Auswahl'} heißt genauso und hat andere Titel` });
    else if (before) out.push({ album: a.id, text: `„${a.title}“ ist zweimal ausgewählt.` });
    else if (name && !a.leftOut?.some((l) => l.folder === Number(name))) {
      // A folder that comes with the next Paket is not on the card yet.
      const waiting = notOnCard.has(Number(name));
      out.push({
        album: a.id,
        folder: waiting ? undefined : Number(name),
        text: waiting ? `„${a.title}“ wartet schon als Ordner ${name} im Paket.` : `„${a.title}“ ist schon in Ordner ${name} auf der SD-Karte.`,
      });
    }
    if (!before) seen.set(key, a);
  });
  return out;
}

/** Two albums of one name are the same one picked twice when half of the second is in the first (by sound, or by name and length), or all titles are as long. */
function sharesTitles(first: ImportAlbum, second: ImportAlbum): boolean {
  const { sure, ask } = doublesInside([...first.tracks, ...second.tracks], printOf);
  const both = new Set([...sure, ...ask].flatMap(({ track, of }) => (second.tracks.includes(track) === second.tracks.includes(of) ? [] : [second.tracks.includes(track) ? track : of])));
  const sec = (t: DraftTrack | undefined) => t?.info?.durationSec ?? Number.NaN;
  return both.size * 2 >= second.tracks.length || (first.tracks.length === second.tracks.length && second.tracks.every((t, i) => Math.abs(sec(t) - sec(first.tracks[i])) <= 1));
}

/** Stories: what an episode shares with another (its opening) belongs into both. */
const isStory = (a: Pick<ImportAlbum, 'kind'>) => a.kind === 'hoerspiel' || a.kind === 'hoerbuch';

/** An opening or closing of a series is shorter than this. */
const OPENING_SEC = 180;

/** What the episodes of a series share: a jingle, a title in several folders of the card, a short first or last title. */
function isOpening(t: DraftTrack, a: ImportAlbum, there: readonly OnCard[]): boolean {
  const sec = t.info?.durationSec ?? 0;
  if (sec < JINGLE_SEC || new Set(there.map((x) => x.folder)).size > 1) return true;
  return sec < OPENING_SEC && a.tracks.length > 1 && (t === a.tracks[0] || t === a.tracks[a.tracks.length - 1]);
}

/** Titles that may be there twice: the app asks, and leaves nothing out on its own. */
function maybeDouble(a: ImportAlbum, before: readonly ImportAlbum[]): Problem[] {
  const out: Problem[] = [];
  const told = new Set<DraftTrack>();
  if (!a.resume && !a.keep?.includes('album')) {
    const { ask } = doublesInside(a.tracks, printOf);
    for (const d of ask) told.add(d.track);
    if (ask.length) {
      const same = ask.every((d) => normalizeTitle(d.track.title) === normalizeTitle(d.of.title));
      out.push({
        album: a.id,
        inside: true,
        leave: ask.map((d) => d.track.source),
        text: ask.length === 1 ? (same ? `„${ask[0].track.title}“ ist wohl doppelt` : `„${ask[0].track.title}“ ist wohl das Gleiche wie „${ask[0].of.title}“`) : `${ask.length} Titel sind wohl doppelt`,
        detail: ask.length > 1 ? quoted(ask.map((d) => d.track.title)) : same ? lengths(ask[0].of, ask[0].track) : undefined,
      });
    }
  }
  const rest = a.tracks.filter((t) => !told.has(t));
  const target = a.append && !a.resume ? rest.filter((t) => onCard.get(t.source)?.some((x) => x.folder === a.target && !x.sure)) : [];
  if (target.length && !a.keep?.includes('target')) {
    for (const t of target) told.add(t);
    out.push({
      album: a.id,
      inside: true,
      leave: target.map((t) => t.source),
      text: target.length === 1 ? `„${target[0].title}“ ist wohl schon im Ordner` : `${target.length} Titel sind wohl schon im Ordner`,
      detail: target.length > 1 ? quoted(target.map((t) => t.title)) : undefined,
    });
  }
  if (a.resume || a.keep?.includes('card')) return out;
  // Titles that are also elsewhere: in another folder of the card, or (songs) in an album picked before.
  // Of a story only the very same sound counts, and not what its episodes share on purpose.
  const story = isStory(a);
  const known = story && tellsStory(a.tracks, a.title);
  const where = new Map<DraftTrack, string>();
  const folders = new Set<number>();
  for (const t of rest) {
    if (told.has(t)) continue;
    const there = (onCard.get(t.source) ?? []).filter((x) => !(a.append && x.folder === a.target) && (x.sure || !story));
    if (there.length) {
      if (known && isOpening(t, a, there)) continue;
      where.set(t, `in Ordner ${folderName(there[0].folder)}`);
      folders.add(there[0].folder);
      continue;
    }
    if (story) continue;
    const other = before.find((b) => !isStory(b) && b.tracks.some((x) => sameSound(printOf(x), printOf(t)) || similarSong(namedOf(x), namedOf(t))));
    if (other) where.set(t, `in „${other.title}“`);
  }
  const elsewhere = [...where];
  // All of them in one folder of the card.
  const onlyCard = folders.size === 1 && elsewhere.every(([, w]) => w === `in Ordner ${folderName([...folders][0])}`);
  const which = elsewhere.length === 1 ? `„${elsewhere[0][0].title}“ ist` : `${elsewhere.length} Titel sind`;
  if (elsewhere.length)
    out.push({
      album: a.id,
      inside: true,
      leave: elsewhere.map(([t]) => t.source),
      note: true,
      text: onlyCard ? `${which} schon auf der SD-Karte, Ordner ${folderName([...folders][0])}` : elsewhere.length === 1 ? `${which} auch ${elsewhere[0][1]}` : `${which} auch in anderen Ordnern`,
      detail: elsewhere.length < 2 ? undefined : onlyCard ? quoted(elsewhere.map(([t]) => t.title)) : listing(elsewhere.map(([t, w]) => `„${t.title}“ ${w}`), 3),
    });
  return out;
}

/** "3:02 und 3:05", when they differ. */
function lengths(a: DraftTrack, b: DraftTrack): string | undefined {
  const [x, y] = [formatDuration(a.info?.durationSec), formatDuration(b.info?.durationSec)];
  return x === y ? undefined : `${x} und ${y}`;
}

/**
 * Titles the album still puts on the card: known after an import stopped at
 * the limit with these settings, else estimated. Parts of a cut file that are
 * on the card already do not count.
 */
export function trackCountOf(a: ImportAlbum): { count: number; exact: boolean } {
  if (a.planned && a.planned.split === a.split && a.planned.splitMinutes === a.splitMinutes) return { count: a.planned.tracks, exact: true };
  if (!a.resume) return { count: estimateTrackCount(a), exact: !a.tracks.some((t) => isSplit(a, t) && !cutAtTracks(a, t)) };
  let count = 0;
  let exact = true;
  for (const t of a.tracks) {
    const p = a.resume.parts.get(t.source);
    if (p) {
      count += p.of - p.done;
    } else {
      count += estimateTrackCount({ ...a, tracks: [t] });
      if (isSplit(a, t) && !cutAtTracks(a, t)) exact = false;
    }
  }
  return { count, exact };
}

/** An album that does not fit on the card any more, with what to do. */
function noSpace(need: number, free: number, boosted: boolean): string {
  const why = boosted ? ' Die leisen MP3-Dateien werden lauter und dafür umgewandelt, dadurch größer.' : '';
  return `Auf der SD-Karte ist nicht genug Platz. Das Album braucht etwa ${formatBytes(need)}, frei sind noch ${formatBytes(Math.max(0, free))}.${why}`;
}

/** The limit of 255 titles per folder, with what to do. */
function tooManyTitles(a: Pick<ImportAlbum, 'target' | 'split'>, count: number, exact: boolean): string {
  const todo = a.split === 'pauses' ? 'Längere Titel beim Teilen wählen.' : a.split === 'chapters' ? 'An Sprechpausen teilen und lange Titel wählen.' : 'Ein paar Dateien herausnehmen.';
  return `In Ordner ${folderName(a.target)} passen nur ${MAX_TRACKS} Titel. Es wären ${exact ? '' : 'etwa '}${count}. ${todo}`;
}

export function totalBytes(sess: ImportSession): number {
  return sess.albums.reduce((sum, a) => sum + albumBytesOf(a, settings.value.bitrateKbps), 0);
}

/** Rough size of what the album still puts on the card. */
export function albumBytesOf(a: ImportAlbum, bitrateKbps: number): number {
  if (!a.resume) return estimateAlbumBytes(a, bitrateKbps, settings.value.monoSpeech);
  return a.tracks.reduce((sum, t) => {
    const bytes = estimateAlbumBytes({ ...a, tracks: [t] }, bitrateKbps, settings.value.monoSpeech);
    const p = a.resume?.parts.get(t.source);
    return sum + (p ? Math.round((bytes * (p.of - p.done)) / p.of) : bytes);
  }, 0);
}

/* ------------------------------------------------------------------ writing */

function isAbort(e: unknown): boolean {
  return (e instanceof DOMException && e.name === 'AbortError') || (e instanceof Error && e.name === 'AbortError');
}

/** Stops one album, not the whole import: it cannot go to the card as it is. */
class AlbumError extends Error {
  constructor(
    message: string,
    /** Titles it would give, when they are too many. */
    readonly tracks?: number,
  ) {
    super(message);
  }
}

/**
 * The name an album goes by while it is reviewed, written and reported: onto
 * a folder already there it is that folder's name, not the one from the new
 * files. A folder without a catalog entry is "Ordner NN", in the entry it
 * gets as well (see defaultEntry).
 */
export function shownTitle(a: Pick<ImportAlbum, 'append' | 'target' | 'title'>): string {
  const own = `Ordner ${folderName(a.target)}`;
  if (a.append) return card.value?.catalog?.folders[folderName(a.target)]?.title ?? own;
  return a.title.trim() || own;
}

function defaultEntry(a: ImportAlbum, now: number): CatalogFolder {
  const entry: CatalogFolder = { title: a.append ? `Ordner ${folderName(a.target)}` : a.title.trim() || `Ordner ${folderName(a.target)}`, artist: a.artist?.trim() || undefined, kind: a.kind, tracks: [], addedAt: now, updatedAt: now };
  const series = seriesFor(a);
  if (series) entry.series = series;
  return entry;
}

/**
 * The empty file a stopped transfer leaves when the SD card went in the
 * middle of it: right after the last title that arrived, with no bytes. It
 * is the app's own, not a change made elsewhere; going on writes it anew.
 */
export function strayAfterStop(a: Pick<ImportAlbum, 'resume'>, f: SdFolder | undefined): SdTrack[] {
  if (!a.resume || !f) return [];
  const next = a.resume.last + 1;
  const stray = f.tracks.filter((t) => t.number === next && (t.size === 0 || !!f.unfinished?.includes(t.name)));
  return stray.length && !f.tracks.some((t) => t.number > next) ? stray : [];
}

/** Reads the card again when the files of a folder are not those the app knows (another program changed them). */
async function sureOfFolder(root: Dir, folder: number, key: ReturnType<typeof openCardKey>): Promise<void> {
  const name = folderName(folder);
  const list = (await root.exists(name)) ? (await (await root.dir(name)).list()).filter((e) => e.kind === 'file' && parseNumberedAudio(e.name)) : [];
  const f = card.value?.scan?.folders.find((x) => x.number === folder);
  const known = new Map([...(f?.tracks ?? []), ...(f?.wrongDigits ?? [])].map((t) => [t.name, t.size]));
  if (list.some((e) => known.get(e.name) !== e.size)) await rescan(key);
}

/** The highest title number in the folder, not counting such an empty file. */
function lastTrackFor(a: Pick<ImportAlbum, 'resume'>, f: SdFolder): number {
  const stray = strayAfterStop(a, f);
  // „0001.mp3“ or „1.mp3“ count too: with their names corrected they are 001, 002 …, and the new titles come after them.
  return Math.max(0, ...[...f.tracks.filter((t) => !stray.includes(t)), ...f.wrongDigits].map((t) => t.number).filter((n) => n <= MAX_TRACKS));
}

/** The rest would not join what is on the card: never write it then. */
function changedSinceStop(folder: number): string {
  return `In Ordner ${folderName(folder)} hat sich seit dem Abbruch etwas geändert, oder es steckt eine andere SD-Karte im Computer.`;
}

/** The first part of the album is on another card. */
const OTHER_BOX = 'Der Rest gehört zu einer anderen SD-Karte.';

/** Whether the card that is open now is the one the last transfer stopped on (true as well when that one had no list yet to tell it by). */
export function restFits(r: Pick<ImportResult, 'box'>): boolean {
  return !r.box || card.value?.catalog?.id === r.box;
}

/** A cut file goes on where it stopped only when it is cut into the same parts as before. Files left out are not checked. */
function checkResume(a: ImportAlbum, jobs: TrackJob[], skipped: Set<DraftTrack>) {
  for (const t of a.tracks) {
    const p = a.resume?.parts.get(t.source);
    if (!p || skipped.has(t)) continue;
    const left = jobs.filter((j) => j.source === t.source);
    if (left.length !== p.of - p.done || left.some((j) => j.parts !== p.of)) {
      throw new Error(`„${t.title}“ lässt sich nicht mehr genauso teilen wie vorhin. Die Teile in Ordner ${folderName(a.target)} löschen und die Datei neu hinzufügen.`);
    }
  }
}

/**
 * What of an album did not reach the card, after `arrived` of its jobs got
 * there as the files `written` (the last one numbered `last`): the files not
 * written yet, and for a cut file the parts it still needs. Files that could
 * not be read stay out. `resume` is where the album went on from, without the
 * parts that went again in this run. When something arrived, the album then
 * adds to its folder and keeps its loudness change.
 */
function restOf(
  a: ImportAlbum,
  prepared: PreparedAlbum | undefined,
  arrived: TrackJob[],
  written: CatalogTrack[],
  skipped: Set<DraftTrack>,
  resume: ResumeInfo | undefined,
  last: number,
): ImportAlbum | undefined {
  const missing = a.tracks.filter((t) => !skipped.has(t));
  if (!prepared || !arrived.length) return missing.length ? { ...withTracks(a, missing), resume } : undefined;
  const { jobs, gain } = prepared;
  // The last part on the card of every file that got there, and the names of its parts from this run.
  const reached = new Map<ByteSource, TrackJob>();
  const files = new Map<ByteSource, string[]>();
  arrived.forEach((j, k) => {
    reached.set(j.source, j);
    files.set(j.source, [...(files.get(j.source) ?? []), written[k].file]);
  });
  const parts = new Map(resume?.parts);
  const tracks = missing.filter((t) => {
    const job = reached.get(t.source);
    if (!job) return true;
    if (job.part + 1 >= job.parts) {
      parts.delete(t.source);
      return false;
    }
    parts.set(t.source, { done: job.part + 1, of: job.parts, files: [...(parts.get(t.source)?.files ?? []), ...(files.get(t.source) ?? [])] });
    return true;
  });
  if (!tracks.length) return undefined;
  const durations = tracks.map((t) => {
    const p = parts.get(t.source);
    if (!p) return t.info?.durationSec;
    return jobs.filter((j) => j.source === t.source && j.part >= p.done).reduce((sum, j) => sum + (j.durationSec ?? 0), 0);
  });
  return {
    ...a,
    tracks,
    leftOut: undefined,
    append: true,
    planned: undefined,
    durationSec: durations.every((d) => d !== undefined) ? (durations as number[]).reduce((x, y) => x + y, 0) : undefined,
    split: splitAfter(tracks, a.split),
    resume: { parts, gain, last, ...(resume?.box ? { box: resume.box } : {}) },
  };
}

/**
 * Writes all albums to the card, one file after the other in ascending
 * order. Closing the app meanwhile asks first, also from another page:
 * it would leave only part of an album on the card.
 */
export async function runImport(): Promise<void> {
  if (!card.value?.scan || session.value.phase !== 'review' || !session.value.albums.some((a) => a.tracks.length)) return;
  await writeGuard.during('tracks', writeAlbums);
}

async function writeAlbums(): Promise<void> {
  const s = card.value;
  const key = openCardKey();
  if (!s?.scan || session.value.phase !== 'review') return;
  // Everything below is for this card. Pulled or changed meanwhile, the transfer stops and nothing goes onto the other one.
  const watch = watchCard(key);
  /** The card as it is now, as long as it is this one. */
  const open = () => (!key || isCard(card.value, key) ? (card.value ?? undefined) : undefined);
  const albums = session.value.albums.filter((a) => a.tracks.length).sort((a, b) => a.target - b.target);
  // Titles added from a folder's page are no episode of their own.
  const forFolder = session.value.forFolder;
  const ctrl = new AbortController();
  controller = ctrl;
  if (watch.signal.aborted) ctrl.abort();
  watch.signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  const opts = settings.value;
  const bytesTotal = albums.reduce((sum, a) => sum + albumBytesOf(a, opts.bitrateKbps), 0);
  let bytesDone = 0;
  const done: number[] = [];
  const result: ImportResult = { folders: done, refused: [], skipped: [], rest: [], reordered: [], notes: [...(session.value.notes ?? [])], junk: [], ...(key ? { box: key.catalogId } : {}) };
  /** The card has a list that says which box it is. */
  let listed = s.catalogOnCard;
  const state = (patch: Partial<WriteState>) => {
    const prev = session.value.write;
    update({ write: { ...(prev as WriteState), ...patch } });
  };
  update({
    phase: 'writing',
    write: { album: 0, albums: albums.length, track: 0, tracks: 0, folder: albums[0]?.target ?? 0, title: albums[0] ? shownTitle(albums[0]) : '', step: 'prepare', bytesDone: 0, bytesTotal },
  });

  for (let ai = 0; ai < albums.length; ai++) {
    const a = albums[ai];
    const name = folderName(a.target);
    const bar = albumProgress(bytesDone, albumBytesOf(a, opts.bitrateKbps), prepareShare(a, opts.normalizeLoudness));
    state({ album: ai, folder: a.target, title: shownTitle(a), track: 0, tracks: a.tracks.length, step: 'prepare', detail: undefined, fraction: undefined, bytesDone });
    let prepared: PreparedAlbum | undefined;
    const written: CatalogTrack[] = [];
    /** The jobs behind `written`, one each. */
    const arrived: TrackJob[] = [];
    /** Files of the album left out because they could not be read or converted. */
    const skipped = new Set<DraftTrack>();
    /** Written files from "Entdecken", for the credits in the catalog. */
    const credits: WrittenTrack[] = [];
    let dir: Dir | undefined;
    /** The folder is new: it goes again when nothing got into it. */
    let created = false;
    let marked = false;
    /** Number of the next file in the folder. */
    let next = 1;
    /** The file being written, and where its titles start in `written`. */
    let active: DraftTrack | undefined;
    let activeStart = 0;
    /** Where the album goes on from: parts of a cut file that a run before put on the card. */
    const resume: ResumeInfo | undefined = a.resume && { ...a.resume, parts: new Map(a.resume.parts), ...(a.resume.unnoted ? { unnoted: { ...a.resume.unnoted, tracks: a.resume.unnoted.tracks.map((t) => ({ ...t })) } } : {}) };
    /** Extra "Mehr als 99 Hörspiele": the album is an episode of its folder, noted on each of its tracks. */
    const pack = session.value.packed?.find((p) => p.folder === a.target);
    const episode = (opts.episodePlanner || pack) && !forFolder ? a.title.trim().replace(/\s+/g, ' ') || undefined : undefined;
    /** Parts from a run before went again: the folder changed even when nothing new got in. */
    let dropped = false;
    const skip = (e: FileError) => {
      skipped.add(e.track);
      result.skipped.push({ name: e.file, reason: e.reason });
    };
    // A file that is left out leaves none of its parts behind: the box would play half of it.
    const dropActive = async () => {
      const parts = written.splice(activeStart);
      arrived.splice(activeStart);
      for (const w of parts) {
        await dir?.remove(w.file).catch(() => undefined);
        const k = credits.findIndex((c) => c.track === w);
        if (k >= 0) credits.splice(k, 1);
      }
      next -= parts.length;
    };
    /** Files of this album that moved up to close a gap: name before this run → name now, for the catalog. */
    const renamed = new Map<string, string>();
    /**
     * The same for the parts a run before wrote of a file that is left out
     * now. They are normally the last files in the folder. When the file was
     * moved down the list, files of this album come after them (from this
     * run or one before): those move up, so the numbers have no gap. The
     * box would stop at a gap.
     */
    const dropEarlier = async (t: DraftTrack) => {
      const p = resume?.parts.get(t.source);
      if (!resume || !p || !dir) return;
      for (const file of p.files) await dir.remove(file).catch(() => undefined);
      resume.parts.delete(t.source);
      // Names still to come for the parts that went: another file may get their number.
      if (resume.unnoted) resume.unnoted.tracks = resume.unnoted.tracks.filter((l) => !p.files.includes(l.file));
      dropped = true;
      const gone = p.files.flatMap((f) => parseNumberedAudio(f)?.number ?? []).sort((x, y) => x - y);
      if (!gone.length) return;
      const entries = await dir.list().catch(() => undefined);
      if (!entries) return;
      const tracks = entries
        .flatMap((e) => {
          const parsed = e.kind === 'file' ? parseNumberedAudio(e.name) : null;
          return parsed && parsed.digits === 3 ? [{ name: e.name, number: parsed.number }] : [];
        })
        .sort((x, y) => x.number - y.number);
      for (const f of tracks) {
        const to = f.number - gone.filter((g) => g < f.number).length;
        if (to === f.number) continue;
        const toName = `${String(to).padStart(3, '0')}${f.name.slice(3)}`;
        try {
          await dir.rename(f.name, toName);
        } catch {
          // Left where it is: the next file still gets a free number (below), the health check shows the gap.
          break;
        }
        for (const w of [...written, ...(resume.unnoted?.tracks ?? [])]) if (w.file === f.name) w.file = toName;
        for (const q of resume.parts.values()) q.files = q.files.map((x) => (x === f.name ? toName : x));
        const before = [...renamed].find(([, now]) => now === f.name)?.[0] ?? f.name;
        renamed.set(before, toName);
      }
      // The next file comes after the last one in the folder, wherever the moves got to.
      const left = await dir.list().catch(() => undefined);
      const last = Math.max(0, ...(left ?? []).flatMap((e) => (e.kind === 'file' ? (parseNumberedAudio(e.name)?.number ?? []) : [])));
      next = last + 1;
      // A run that stops before a new file arrives hands this on: the next run checks the folder against it.
      resume.last = last;
    };
    try {
      if (a.resume?.box && a.resume.box !== key?.catalogId) throw new Error(OTHER_BOX);
      // The card that is on the reader, not the one the app saw last; and no other tab writes on it.
      await upToDate(key);
      // Another program may have put files into the folder since it was read: their numbers are taken.
      if (a.append) await sureOfFolder(s.volume.root, a.target, key);
      // Checked again on the card as it is now: a change may have stopped since the review.
      if (waitingFolders(open()?.scan ?? s.scan).has(a.target)) throw new AlbumError(helperWaiting(a.target, 'box'));
      prepared = await prepareAlbum(a, {
        audio: plat().audio,
        normalizeLoudness: opts.normalizeLoudness,
        boostQuietMp3: opts.boostQuietMp3,
        // Added to a folder made quieter or louder on purpose: the new tracks get its level.
        levelOffsetDb: a.append ? card.value?.catalog?.folders[name]?.levelOffsetDb : undefined,
        monoSpeech: opts.monoSpeech,
        stripTags: opts.stripTags,
        bitrateKbps: opts.bitrateKbps,
        signal: ctrl.signal,
        analysisOf: measurementOf,
        onPrepare: (detail, fraction) => state({ step: 'prepare', detail, fraction, bytesDone: bar.prepare(fraction) }),
        tagsFor: creditTagsFor,
        // Added to a folder: a song of another artist stays theirs (the rest of a stopped transfer stays as it began).
        ownArtist: a.append && !a.resume,
        ...announcing(a, result),
        // Going on with a transfer that stopped: the parts on the card stay, the loudness stays the same.
        skipParts: a.resume ? new Map([...a.resume.parts].map(([source, p]) => [source, p.done])) : undefined,
        gain: a.resume?.gain,
      });
      prepared.skipped.forEach(skip);
      const { jobs } = prepared;
      checkResume(a, jobs, skipped);
      ctrl.signal.throwIfAborted();
      const scan = open()?.scan ?? s.scan;
      const existing = scan.folders.find((f) => f.number === a.target);
      if (existing && !a.append) throw new AlbumError(`Ordner ${name} gibt es inzwischen schon. Nichts wurde überschrieben.`);
      next = a.append && existing ? lastTrackFor(a, existing) + 1 : 1;
      if (a.resume && next - 1 !== a.resume.last) throw new Error(changedSinceStop(a.target));
      const stray = a.append ? strayAfterStop(a, existing) : [];
      if (next - 1 + jobs.length > MAX_TRACKS) throw new AlbumError(tooManyTitles(a, next - 1 + jobs.length, true), jobs.length);
      // Measured again now that the work is known: converted files (a quiet album made louder) can be bigger than the review thought.
      const free = open()?.info.freeBytes;
      const need = jobs.reduce((sum, j) => (skipped.has(j.track) ? sum : sum + j.estimateBytes), 0);
      if (free !== undefined && need > free) throw new AlbumError(noSpace(need, free, !!prepared.gain.boosted));
      created = !existing;
      // A marker in the root until the catalog knows the new titles: after a crash the next start says „Übertragung abgebrochen“ (sd.ts TRANSFER_PREFIX).
      // Not in a Paket (snapshot): it would end up in the ZIP.
      if (s.volume.access !== 'snapshot') marked = await s.volume.root.write(transferMarker(a.target), new Uint8Array(0)).then(() => true, () => false);
      dir = await s.volume.root.dir(name, { create: true });
      // The empty file the stopped run left goes first; if it stays, the folder had two files with one number.
      for (const t of stray) await dir.remove(t.name);
      // A cut file that cannot be read any more takes the parts it has on the card with it.
      for (const t of skipped) await dropEarlier(t);
      state({ tracks: jobs.length });
      // The overall bar counts the work on every file (also on files converted ahead) and the writing.
      const jobBytes = jobs.reduce((sum, j) => sum + j.estimateBytes, 0);
      const progress = (current: number, writing: number) =>
        bar.files(
          jobs.reduce((sum, j, k) => {
            const share = WORK_SHARE[j.work];
            const work = k < current ? 1 : Math.min(1, Math.max(0, j.worked()));
            const write = k < current ? 1 : k === current ? writing : 0;
            return sum + j.estimateBytes * (share * work + (1 - share) * write);
          }, 0),
          jobBytes,
        );
      for (let ti = 0; ti < jobs.length; ti++) {
        const job = jobs[ti];
        // The other parts of a file that could not be converted: the next file counts them as done.
        if (skipped.has(job.track)) continue;
        if (job.track !== active) {
          active = job.track;
          activeStart = written.length;
        }
        const file = importTrackName(next, job.title, opts.pureNumbers);
        state({ track: ti, step: STEP_FOR[job.work], detail: job.title, fraction: 0, bytesDone: progress(ti, 0) });
        let data: Blob;
        try {
          data = await job.produce((f) => state({ fraction: f, bytesDone: progress(ti, 0) }), ctrl.signal);
        } catch (e) {
          if (!(e instanceof FileError) || ctrl.signal.aborted) throw e;
          // A damaged file is left out; the other files and albums go on.
          skip(e);
          await dropActive();
          await dropEarlier(job.track);
          continue;
        }
        ctrl.signal.throwIfAborted();
        // Never over a file that came from elsewhere meanwhile.
        if (await dir.exists(file)) throw new Error(`In Ordner ${name} liegt inzwischen schon ${file}. Nichts überschrieben, SD-Karte neu einlesen.`);
        state({ step: 'copy', fraction: 0, bytesDone: progress(ti, 0) });
        try {
          await dir.write(file, data, {
            signal: ctrl.signal,
            onProgress: (n) => {
              const f = data.size ? n / data.size : 1;
              state({ fraction: f, bytesDone: progress(ti, f) });
            },
          });
        } catch (e) {
          // Never leave half a file behind: the box would play it. (Not once the card is out: another one may lie under the same path.)
          if (!watch.lost()) await Promise.race([dir.remove(file).catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
          throw e;
        }
        const track: CatalogTrack = { file, title: job.title, durationSec: job.durationSec, size: data.size };
        // A guessed title stays marked as long as nobody changed it (cut parts get titles of their own).
        if (job.track.titleAuto && job.parts === 1 && job.title === job.track.title) track.titleAuto = true;
        // Lengths of the import come from the frames or the decoder (withMp3Check, analysis), never from a guess.
        if (job.durationSec !== undefined) track.durationExact = true;
        if (episode) track.episode = episode;
        // The tag in the file gets the folder's name; which album it came from stays noted here.
        const album = otherAlbum(tidyName(job.track.info?.album), a.append ? card.value?.catalog?.folders[name]?.title : a.title);
        if (album) track.album = album;
        written.push(track);
        arrived.push(job);
        if (job.origin) credits.push({ track, origin: job.origin, changes: job.changes });
        next++;
        state({ bytesDone: progress(ti + 1, 0) });
      }
      // Several albums onto one folder (episodes): the folder counts once.
      if (written.length) {
        result.albums = (result.albums ?? done.length) + 1;
        if (!done.includes(a.target)) done.push(a.target);
        if (episode && !result.episodes?.includes(a.target)) (result.episodes ??= []).push(a.target);
      }
    } catch (e) {
      const lost = watch.lost();
      if (lost) result.error = lost.message;
      else if (isAbort(e)) result.cancelled = true;
      else if (e instanceof AlbumError) result.refused.push({ title: shownTitle(a), reason: e.message });
      else {
        const why = await cardError(s.volume.root, watch, e);
        result.error = why instanceof Error ? why.message : String(why);
      }
      if (written.length) result.partial = { folder: a.target, written: written.length };
      // What did not get there stays, ready to go on with: also inside a cut file, whose parts on the card stay.
      const left = restOf(a, prepared, arrived, written, skipped, resume, next - 1);
      const planned = e instanceof AlbumError && e.tracks !== undefined ? { split: a.split, splitMinutes: a.splitMinutes, tracks: e.tracks } : undefined;
      if (left) result.rest.push(planned && !arrived.length ? { ...left, planned } : left);
    } finally {
      prepared?.close();
    }
    // The next album starts where this one ends on the bar, also when it stopped early.
    bytesDone = bar.end;
    if (prepared) addNotes(result, a, prepared, arrived);
    // A Mac may write a hidden twin ("._001.mp3") next to every file: the box would count it as a title.
    if (dir && written.length && !watch.lost()) await removeTwins(dir, written.map((w) => w.file));
    // A new folder that got nothing goes again: an empty folder trips up the box (and blocks the number).
    // So does a folder that only held the parts of a file that is left out now.
    let emptied = false;
    if (!written.length && dropped && dir) emptied = (await dir.list().catch(() => [undefined])).length === 0;
    if ((created || emptied) && !written.length && !watch.lost()) await s.volume.root.remove(name).catch(() => undefined);

    // Record what is on the card now, also after an error, so titles are not lost.
    if (written.length || dropped) {
      await rescan(key).catch(() => undefined);
      const now = Date.now();
      const late = resume?.unnoted;
      await updateCatalog(
        (c) => {
          if (emptied) {
            delete c.folders[name];
            return;
          }
          // Titles of files that moved up to close a gap go with them.
          const known = c.folders[name];
          if (known && renamed.size) {
            const lower = new Map([...renamed].map(([from, to]) => [from.toLowerCase(), to]));
            const moved = new Set<string>();
            const kept = known.tracks.filter((t) => !lower.has(t.file.toLowerCase()));
            const up = known.tracks.filter((t) => lower.has(t.file.toLowerCase()));
            for (const t of up) {
              t.file = lower.get(t.file.toLowerCase())!;
              moved.add(t.file.toLowerCase());
            }
            // An entry under a name a moved file took belonged to a part that went.
            known.tracks = [...kept.filter((t) => !moved.has(t.file.toLowerCase())), ...up];
          }
          // Only parts went: noting the folder below drops them from its entry.
          if (!written.length) return;
          // The list still had a folder of this number that somebody deleted outside the app: its cover and its cards are not those of the new album.
          if (known && created && !a.append && known.title !== defaultEntry(a, now).title) {
            delete c.folders[name];
            c.extraCards = c.extraCards.filter((x) => x.folder !== a.target);
          }
          const entry = c.folders[name] ?? (c.folders[name] = defaultEntry(a, now));
          if (!a.append || (late?.fresh && (!known || known.title === `Ordner ${name}`))) {
            const fresh = defaultEntry({ ...a, append: false }, now);
            Object.assign(entry, { title: fresh.title, artist: a.artist?.trim() || undefined, kind: a.kind });
            // A new album has the level of the others, whatever a folder of that number had before.
            delete entry.levelOffsetDb;
            if (fresh.series) entry.series = fresh.series;
            // A new folder for a series packed on the add page is named like the series; each album is an episode in it.
            if (pack) Object.assign(entry, { title: pack.title, series: pack.title });
          }
          recordOrigins(entry, credits, newId);
          // What a stopped run brought without its names gets them now, unless they were given by hand meanwhile.
          for (const l of late?.tracks ?? []) {
            const k = entry.tracks.findIndex((t) => t.file.toLowerCase() === l.file.toLowerCase());
            if (k < 0) entry.tracks.push(l);
            else if (!entry.tracks[k].title) entry.tracks[k] = { ...entry.tracks[k], ...l };
          }
          entry.tracks = [...entry.tracks.filter((t) => !written.some((w) => w.file.toLowerCase() === t.file.toLowerCase())), ...written];
          entry.updatedAt = now;
        },
        { touchFolders: [a.target], key },
      ).then(() => {
        listed = true;
        // Told before the rest went over; it is right now.
        if (late) result.notes = result.notes?.filter((n) => !(n.kind === 'names' && n.folder === a.target));
      }, (e: unknown) => {
        // With a rest to go on with, that brings the names along.
        const left = result.rest.find((x) => x.id === a.id);
        if (left?.resume && written.length) left.resume = { ...left.resume, unnoted: { tracks: [...(late?.tracks ?? []), ...written], fresh: !a.append || !!late?.fresh } };
        // The files are there, but without their names: the done screen says so.
        if (written.length) (result.notes ??= []).push({ kind: 'names', folder: a.target, title: shownTitle(a), reason: isCardGone(e) && result.error ? '' : e instanceof Error ? e.message : String(e), files: written.map((w) => `${w.file}: ${w.title ?? ''}`), ...(a.append ? { added: true } : {}) });
      });
      if (written.length && a.cover && !watch.lost() && !hasCover(a.target)) {
        // A picture that cannot be stored is no reason to stop, but the done screen says so.
        let failed: string | null = null;
        try {
          const img = await normalizeCover(a.cover.data, a.cover.mimeType);
          // A cassette cover from the search turns its sticker upright, as on the folder page.
          const kind = a.coverFrom?.kind;
          if (!(await setCover(a.target, img.data, img.mimeType, a.coverFrom?.source ?? coverCredit(a.tracks), kind ? uprightFor(kind, img) : undefined, key))) {
            failed = 'Der Ordner fehlt im Inhaltsverzeichnis der SD-Karte.';
          }
        } catch (e) {
          failed = e instanceof Error ? e.message : String(e);
        }
        if (failed) {
          console.error(`Cover of folder ${name} not stored:`, failed);
          (result.notes ??= []).push({ kind: 'cover', folder: a.target, title: shownTitle(a), reason: failed });
        }
      }
    }
    // Handled here (also a stop or an error): the catalog is up to date, the marker goes.
    if (marked && !watch.lost()) {
      await s.volume.root.remove(transferMarker(a.target)).catch(() => undefined);
      // A Mac writes a hidden twin next to it.
      if (await s.volume.root.exists(`._${transferMarker(a.target)}`).catch(() => false)) await s.volume.root.remove(`._${transferMarker(a.target)}`).catch(() => undefined);
    }
    if (result.cancelled || result.error) {
      result.rest.push(...albums.slice(ai + 1));
      break;
    }
  }

  // Players play in the order the files sit in the folder: check it, fix it.
  // Not on a snapshot (Firefox, Safari): the Paket brings every folder in the order of the numbers.
  state({ step: 'check', detail: undefined, fraction: undefined });
  const touched = [...done, ...(result.partial && !done.includes(result.partial.folder) ? [result.partial.folder] : [])];
  const order = await fixOrder(s.volume.root, await rescan(key).catch(() => undefined), s.volume.access === 'snapshot' ? [] : touched, key);
  const scan = order.scan;
  result.reordered = order.reordered;
  if (order.unordered.length) result.unordered = order.unordered;
  if (touched.length) await updateCatalog(() => undefined, { touchFolders: touched, key }).catch(() => undefined);
  watch.stop();
  // Hidden files that are still in these folders (from before, or written by the computer meanwhile): the done screen offers to remove them.
  result.junk = junkIn(scan, touched);

  // Without a list on the card nothing says later which one it was.
  if (!listed) delete result.box;
  for (const a of result.rest) if (a.resume) a.resume = { ...a.resume, box: result.box };
  controller = null;
  // After the first transfer "Meine Box" may ask once whether to remember the box (remembered.ts).
  if (done.length) transferredToCard.value = true;
  update({ phase: 'done', write: undefined, result });
  // Everything got there: the same "all fine" as the done screen.
}

export function cancelImport() {
  controller?.abort();
}

/** After a transfer that stopped: back to the review with what did not get to the card. */
export function resumeImport() {
  const s = session.value;
  const rest = s.phase === 'done' ? s.result?.rest : undefined;
  if (!rest?.length) return;
  const kept = new Set(rest.map((a) => a.coverUrl));
  revokeCovers(s.albums.filter((a) => !kept.has(a.coverUrl)));
  // What the app did on its own so far is told again at the end.
  update({ phase: 'review', albums: rest, rejected: [], result: undefined, write: undefined, notes: s.result?.notes });
}

/* ------------------------------------------------------------------ spoken titles */

/**
 * The extra "Titelansagen" for an album: the title spoken in front of each
 * file, by the computer's voice. Titles it could not announce are noted.
 */
function announcing(a: ImportAlbum, result: ImportResult): { announce?: Parameters<typeof prepareAlbum>[1]['announce']; onAnnounceFailed?: Parameters<typeof prepareAlbum>[1]['onAnnounceFailed'] } {
  const speech = plat().speech;
  if (!a.announce || !settings.value.announceTitles || !speech) return {};
  return {
    announce: async (title, mp3, signal) => {
      const r = await announceTrack(fileSource(mp3, 'titel.mp3'), () => speech.say(announcementText(title)), { signal });
      return { blob: r.blob, addedSec: r.announcementSec };
    },
    onAnnounceFailed: (job, e) => {
      const notes = (result.notes ??= []);
      const note = notes.find((n): n is Extract<ImportNote, { kind: 'unannounced' }> => n.kind === 'unannounced' && n.folder === a.target);
      if (note) note.titles.push(job.title);
      else notes.push({ kind: 'unannounced', folder: a.target, titles: [job.title], reason: e instanceof Error ? e.message : String(e) });
    },
  };
}

/* ------------------------------------------------------------------ notes and hidden files */

/** Files made anew, and an MP3 album that stayed quiet or was made louder: only for what got to the card, each once. */
function addNotes(result: ImportResult, a: ImportAlbum, prepared: PreparedAlbum, arrived: TrackJob[]) {
  const notes = (result.notes ??= []);
  const reached = new Set(arrived.map((j) => j.track));
  const title = shownTitle(a);
  const has = (kind: ImportNote['kind']) => notes.some((n) => n.kind === kind && n.folder === a.target);
  for (const r of prepared.rebuilt) {
    if (!reached.has(r.track)) continue;
    const file = r.track.source.relativePath ?? r.track.source.name;
    if (!notes.some((n) => n.kind === 'rebuilt' && n.folder === a.target && n.file === file)) notes.push({ kind: 'rebuilt', reason: r.reason, file, folder: a.target });
  }
  for (const kind of ['clipped', 'silent'] as const)
    for (const t of prepared[kind] ?? []) {
      if (!reached.has(t)) continue;
      const file = t.source.relativePath ?? t.source.name;
      if (!notes.some((n) => n.kind === kind && n.folder === a.target && n.file === file)) notes.push({ kind, file, folder: a.target });
    }
  const level = prepared.levelEach ? 0 : prepared.levelDb;
  if (level !== undefined && arrived.length && !notes.some((n) => n.kind === 'level' && n.folder === a.target && n.title === title)) {
    notes.push({ kind: 'level', title, folder: a.target, db: level, ...(a.append ? { added: true, count: arrived.length } : {}), ...(prepared.levelEach ? { each: true } : {}) });
  }
  const { gain } = prepared;
  // Only MP3s that went to the card as they are stay quiet; converted files got the whole change.
  const copied = arrived.some((j) => j.work !== 'convert');
  if ((gain.shortfallDb ?? 0) > QUIET_SHORTFALL_DB && copied && !has('quiet')) {
    const db = gain.quietDb ?? gain.shortfallDb ?? 0;
    // The whole distance, measured from the album as it was: the boost covers MAX_BOOST_DB of it.
    const boostLeft = Math.round(db + gain.steps * GAIN_STEP_DB - MAX_BOOST_DB);
    notes.push({ kind: 'quiet', title, folder: a.target, db: Math.round(db), ...(boostLeft >= 1 ? { boostLeft } : {}) });
  }
  // MP3s converted only to make the album louder: said, because they lose a little quality.
  const made = new Set(prepared.rebuilt.map((r) => r.track));
  if (gain.each) {
    // Songs from many albums: only the ones that could not get there.
    const songs = (which: (j: TrackJob, g: ImportGain) => boolean) => [...new Set(arrived.filter((j) => which(j, gain.each!.get(j.source) ?? gain)).map((j) => j.track.title))];
    const quiet = songs((j, g) => j.work !== 'convert' && (g.shortfallDb ?? 0) > QUIET_SHORTFALL_DB);
    if (quiet.length && !has('quiet')) notes.push({ kind: 'quiet', title, folder: a.target, db: 0, songs: quiet });
    const boosted = songs((j, g) => !!g.boosted && isPlayableAsIs(j.track) && !made.has(j.track));
    if (boosted.length && !has('boosted')) notes.push({ kind: 'boosted', title, folder: a.target, songs: boosted });
    return;
  }
  if (gain.boosted && arrived.some((j) => isPlayableAsIs(j.track) && !made.has(j.track)) && !has('boosted')) {
    const left = Math.round(gain.quietDb ?? 0);
    notes.push({ kind: 'boosted', title, folder: a.target, ...(left >= 1 ? { db: left } : {}) });
  }
}

/**
 * Removes the hidden twin a Mac may write next to a file on the card
 * ("._001.mp3", AppleDouble), for the files just written and no others.
 * Best effort: a twin that stays shows on the done screen.
 */
export async function removeTwins(dir: Dir, files: string[]): Promise<void> {
  let names: Set<string>;
  try {
    names = new Set((await dir.list()).map((e) => e.name));
  } catch {
    return;
  }
  for (const f of files) {
    for (const twin of [`._${f}`, `._${f}.crswap`]) if (names.has(twin)) await dir.remove(twin).catch(() => undefined);
  }
}

/**
 * Puts the files of these folders in the order of their numbers where they
 * are not. A folder with hidden files is left as it is: the reorder moves
 * only the titles, and the folder could not go away with the hidden files
 * in it, which would leave the titles in the helper folder.
 */
export async function fixOrder(root: Dir, scan: SdScan | undefined, folders: number[], key = openCardKey()): Promise<{ reordered: number[]; unordered: number[]; scan: SdScan | undefined }> {
  const reordered: number[] = [];
  const unordered: number[] = [];
  const watch = watchCard(key);
  for (const n of folders) {
    const f = scan?.folders.find((x) => x.number === n);
    if (!scan || !f || !isOutOfOrder(f.tracks)) continue;
    const plan = f.junk.length ? undefined : planFix(scan, { kind: 'rebuild-order', folder: n });
    if (!plan || plan.leftovers.length) {
      unordered.push(n);
      continue;
    }
    const r = await executePlan(root, plan, { check: watch.check }).catch((e: unknown) => ({ error: e instanceof Error ? e : new Error(String(e)) }));
    if ('error' in r && r.error) unordered.push(n);
    else reordered.push(n);
    scan = await rescan(key).catch(() => undefined);
  }
  watch.stop();
  return { reordered, unordered, scan };
}

/** "Ordner 05", "den Ordnern 48 und 49", "den Ordnern 03, 04 und 07": for "in …". */
export function foldersWords(folders: readonly number[]): string {
  const names = folders.map(folderName);
  return names.length === 1 ? `Ordner ${names[0]}` : `den Ordnern ${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}`;
}

/** What the done screen says about folders whose order is still wrong, and what to do. */
export function unorderedNote(r: ImportResult): { text: string; health: boolean } | undefined {
  const folders = r.unordered ?? [];
  if (!folders.length) return undefined;
  const junk = new Set((r.junk ?? []).map((p) => Number(p.split('/')[0])));
  const first = `In ${foldersWords(folders)} liegen die Titel auf der SD-Karte nicht in der Reihenfolge ihrer Nummern. Die Box spielt sie dann durcheinander.`;
  if (folders.every((n) => junk.has(n))) return { text: `${first} Zuerst unten die versteckten Dateien aufräumen.`, health: false };
  return { text: `${first}`, health: true };
}

/** Hidden files in these folders, as "03/._001.mp3". */
function junkIn(scan: SdScan | undefined, folders: number[]): string[] {
  if (!scan) return [];
  return folders
    .flatMap((n) => (scan.folders.find((f) => f.number === n)?.junk ?? []).map((e) => `${folderName(n)}/${e.name}`))
    .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
}

/**
 * Removes the hidden files the done screen lists, and no others, with the
 * clean-up of the health check. The list then shows what is left.
 */
export async function cleanImportJunk(): Promise<void> {
  const s = card.value;
  const key = openCardKey();
  const r = session.value.result;
  if (!s?.scan || !r?.junk?.length) return;
  const listed = new Set(r.junk.map((p) => p.toLowerCase()));
  const all = planFix(s.scan, { kind: 'clean-junk', keepRoot: true });
  const plan = { ...all, steps: all.steps.filter((st) => st.op === 'delete' && listed.has(st.path.join('/').toLowerCase())) };
  const folders = [...new Set(r.junk.map((p) => Number(p.split('/')[0])))];
  const watch = watchCard(key);
  const done = await writeGuard.during('repair', async () => {
    const cleaned = await executePlan(s.volume.root, plan, { check: watch.check }).catch((e: unknown) => ({ error: e instanceof Error ? e : new Error(String(e)) }));
    // Folders the import could not put in order because of these files: now it can.
    const waiting = r.unordered ?? [];
    const order = waiting.length ? await fixOrder(s.volume.root, await rescan(key).catch(() => undefined), waiting, key) : undefined;
    return { cleaned, order };
  });
  watch.stop();
  const scan = await rescan(key).catch(() => undefined);
  const now = session.value.result;
  if (now) {
    const next: ImportResult = { ...now, junk: scan ? junkIn(scan, folders).filter((p) => listed.has(p.toLowerCase())) : now.junk };
    if (done.order) {
      next.reordered = [...now.reordered, ...done.order.reordered];
      next.unordered = done.order.unordered;
    }
    update({ result: next });
  }
  const failed = done.cleaned.error;
  if (failed) throw failed instanceof Error ? failed : new Error(failed.message);
}

/** What the album's note says about the files made anew, by reason. */
export function rebuildNote(damaged: number, joined: number): string {
  const parts: string[] = [];
  if (damaged) parts.push(damaged === 1 ? 'Eine MP3-Datei ist beschädigt' : `${damaged} MP3-Dateien sind beschädigt`);
  if (joined) {
    const one = parts.length ? 'eine ist' : 'Eine MP3-Datei ist';
    const many = parts.length ? `${joined} sind` : `${joined} MP3-Dateien sind`;
    parts.push(`${joined === 1 ? one : many} aus mehreren Dateien zusammengesetzt`);
  }
  return `${parts.join(', ')}. Wird neu umgewandelt, damit die Box nicht hängen bleibt.`;
}

/** A paragraph of the done screen about what the app did on its own, with the files it is about. */
export interface DoneNote {
  text: string;
  files?: string[];
  /** Link to the help. */
  help?: string;
  /** Links to the settings and to this folder's page, for what to do next. */
  settings?: boolean;
  folder?: number;
}

/**
 * Whether the folder has a cover that is really there. A catalog entry can
 * name a picture the cover zip no longer has (a folder of that number
 * deleted outside the app): then the new album's cover goes in.
 */
function hasCover(folder: number): boolean {
  const s = card.value;
  const entry = s?.catalog?.folders[folderName(folder)]?.cover;
  return !!entry && !!s?.covers.has(entry);
}

/** The notes in words: files made anew first, then quiet albums. */
export function doneNotes(r: ImportResult): DoneNote[] {
  const notes = r.notes ?? [];
  const out: DoneNote[] = [];
  const damaged = notes.flatMap((n) => (n.kind === 'rebuilt' && n.reason === 'damaged' ? [n.file] : []));
  const joined = notes.flatMap((n) => (n.kind === 'rebuilt' && n.reason === 'joined' ? [n.file] : []));
  if (damaged.length) {
    out.push({
      text: `${damaged.length === 1 ? 'Eine beschädigte Datei wurde' : `${damaged.length} beschädigte Dateien wurden`} neu erstellt.`,
      files: damaged,
    });
  }
  if (joined.length) {
    const names = joined.map((f) => `„${f}“`);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}` : names[0];
    out.push({
      text: `Neu umgewandelt, weil aus mehreren Dateien zusammengesetzt: ${joined.length > 5 ? `${joined.length} Dateien` : list}. Sonst kann die Box an den Nahtstellen aussetzen.`,
      files: joined.length > 5 ? joined : undefined,
    });
  }
  const clipped = notes.flatMap((n) => (n.kind === 'clipped' ? [n.file] : []));
  if (clipped.length) {
    const why = 'Die lautesten Stellen sind darin abgeschnitten. Das kratzt auch am PC, und leiser machen hilft nicht. Eine bessere Quelle hilft, zum Beispiel die CD.';
    out.push({
      text: clipped.length === 1 ? `„${clipped[0]}“ ist schon übersteuert. ${why}` : `${clipped.length} Dateien sind schon übersteuert. ${why}`,
      files: clipped.length > 1 ? clipped : undefined,
      help: 'uebersteuert',
    });
  }
  const silent = notes.flatMap((n) => (n.kind === 'silent' ? [n.file] : []));
  if (silent.length) {
    out.push({
      text: silent.length === 1 ? `„${silent[0]}“ ist von Anfang bis Ende still. Vermutlich ist die Datei kaputt.` : `${silent.length} Dateien sind von Anfang bis Ende still. Vermutlich sind sie kaputt.`,
      files: silent.length > 1 ? silent : undefined,
    });
  }
  for (const n of notes) {
    if (n.kind === 'cover') {
      const reason = /[.!?]$/.test(n.reason.trim()) ? n.reason.trim() : `${n.reason.trim()}.`;
      out.push({
        text: `Cover von „${n.title}“ nicht gespeichert, Ordner ${folderName(n.folder)} hat noch keins. ${reason}`,
        folder: n.folder,
      });
    } else if (n.kind === 'names') {
      const reason = !n.reason || /[.!?]$/.test(n.reason.trim()) ? n.reason.trim() : `${n.reason.trim()}.`;
      const text = n.added ? `Die neuen Titel in Ordner ${folderName(n.folder)} sind ohne ihre Namen auf der SD-Karte.` : `Ordner ${folderName(n.folder)} ist ohne den Namen „${n.title}“ auf der SD-Karte.`;
      out.push({ text: `${text} ${reason}`.trim(), files: n.files, folder: n.folder });
    } else if (n.kind === 'unannounced') {
      const names = n.titles.slice(0, 3).map((t) => `„${t}“`);
      const list = n.titles.length > 3 ? `${names.join(', ')} und ${n.titles.length - 3} weitere` : names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}` : names[0];
      const reason = /[.!?]$/.test(n.reason.trim()) ? n.reason.trim() : `${n.reason.trim()}.`;
      out.push({ text: `Ohne Titelansage in Ordner ${folderName(n.folder)}: ${list}. ${reason}`, help: 'titelansagen', folder: n.folder });
    } else if (n.kind === 'boosted') {
      // No decibels: a word says enough.
      const still = n.db ? ' Es ist trotzdem leiser als die anderen Alben.' : '';
      const who = n.songs ? listing(n.songs.map((t) => `„${t}“`), 3) : `„${n.title}“`;
      out.push({ text: `${who} ${(n.songs?.length ?? 1) > 1 ? 'waren sehr leise und sind' : 'war sehr leise und ist'} lauter umgewandelt.${still}`, help: 'lautstaerke' });
    } else if (n.kind === 'quiet') {
      out.push({
        text:
          `${n.songs ? `${listing(n.songs.map((t) => `„${t}“`), 3)} ${n.songs.length > 1 ? 'sind' : 'ist'} leiser geblieben als die anderen Titel` : `„${n.title}“ ist leiser geblieben als die anderen Alben`}, sonst würden einzelne Stellen übersteuern. ` +
          (n.boostLeft ? 'Mit „Leise MP3s lauter machen“ ginge es lauter, aber nicht ganz so laut.' : 'Mit „Leise MP3s lauter machen“ ginge es lauter.'),
        help: 'lautstaerke',
        settings: true,
        folder: n.folder,
      });
    }
  }
  const level = levelNote(notes.filter((n): n is Extract<ImportNote, { kind: 'level' }> => n.kind === 'level'));
  if (level) out.push({ text: level, help: 'lautstaerke' });
  return out;
}

/** What „Gleiche Lautstärke“ did to each album, in one sentence: „A“ etwas leiser gemacht, „B“ passte schon. */
export function levelNote(levels: readonly { title: string; db: number; added?: boolean; count?: number; each?: boolean }[]): string | undefined {
  if (!levels.length) return undefined;
  // Half decibels at most: finer is not heard, and the MP3 steps are 1.5 dB anyway.
  const rounded = levels.map((l) => ({ title: l.title, added: l.added, count: l.count, each: l.each, db: Math.round(l.db * 2) / 2 }));
  // In words, not in decibels: from 6 dB on it is a clear step.
  const how = (db: number) => `${Math.abs(db) >= 6 ? 'deutlich' : 'etwas'} ${db < 0 ? 'leiser' : 'lauter'} gemacht`;
  if (rounded.length <= 6) {
    // Titles added to a folder: only they were changed, not the folder.
    // One title added: „der neue Titel in …“.
    const parts = rounded.map((l) => `${l.added ? (l.count === 1 ? 'der neue Titel in ' : 'neue Titel in ') : ''}„${l.title}“ ${l.each ? 'Titel für Titel angeglichen' : l.db ? how(l.db) : 'passte schon'}`);
    return `Gleiche Lautstärke: ${parts.join(', ')}.`;
  }
  const quieter = rounded.filter((l) => l.db < 0).length;
  const louder = rounded.filter((l) => l.db > 0).length;
  const each = rounded.filter((l) => l.each).length;
  const fine = rounded.length - quieter - louder - each;
  const parts = [
    quieter ? `${plural(quieter, 'Album', 'Alben')} leiser gemacht` : '',
    louder ? `${quieter ? louder : plural(louder, 'Album', 'Alben')} lauter` : '',
    each ? `${quieter || louder ? each : plural(each, 'Album', 'Alben')} Titel für Titel angeglichen` : '',
    fine ? `${fine} ${fine === 1 ? 'passte' : 'passten'} schon` : '',
  ].filter(Boolean);
  return `Gleiche Lautstärke: ${parts.join(', ')}.`;
}

/**
 * What the done screen says when not everything arrived, one paragraph each. The skipped files come as a list of their own.
 * `packaged` (Firefox, Safari): the files went into the Paket for the card, not onto the card itself.
 */
export function resultNotes(r: ImportResult, opts: { packaged?: boolean } = {}): string[] {
  const p = !!opts.packaged;
  const notes: string[] = [];
  if (r.error) notes.push(r.error);
  for (const x of r.refused) notes.push(`„${x.title}“: ${x.reason}`);
  const there = p ? 'fertig fürs Paket' : 'angekommen';
  const albums = r.albums ?? r.folders.length;
  let arrived = albums ? `${plural(albums, 'Album ist', 'Alben sind')} ${there}.` : `Kein Album ist ganz ${there}.`;
  if (r.partial) arrived += ` In Ordner ${folderName(r.partial.folder)} ${r.partial.written === 1 ? 'ist' : 'sind'} ${plural(r.partial.written, 'Titel', 'Titel')} ${p ? 'fertig' : 'angekommen'}.`;
  notes.push(arrived);
  if (r.rest.length) {
    const names = r.rest.map((a) => (a.target === r.partial?.folder ? `${plural(a.tracks.length, 'Datei', 'Dateien')} für Ordner ${folderName(a.target)}` : a.append && r.box && card.value?.catalog?.id !== r.box ? `die Titel für Ordner ${folderName(a.target)}` : `„${shownTitle(a)}“`));
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}` : names[0];
    notes.push(p ? `Noch nicht im Paket: ${list}.` : `Noch nicht auf der SD-Karte: ${list}.`);
  }
  return notes;
}

/** Recommended card mode for an album, for the summary after the import. */
export function defaultModeFor(kind: ImportAlbum['kind']): number {
  return CONTENT_KINDS.find((k) => k.id === kind)?.defaultMode ?? 5;
}
