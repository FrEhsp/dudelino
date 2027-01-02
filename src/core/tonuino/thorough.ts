/**
 * "Gründlich prüfen": reads every MP3 of the SD card once from start to end.
 * The quick check looks at names and folders only; this one finds what the
 * box stumbles over while playing:
 * - files that are broken inside (many bytes that are no audio, or the
 *   frames lose their beat twice or more: isDamagedMp3), or no MP3 at all,
 *   and files cut off: while written (sd.ts OPEN_SUFFIX), clearly shorter
 *   than they say, or with a long end that holds no audio any more;
 * - files joined byte by byte from several ones or with a wrong length, or
 *   whose format changes halfway: some players stop there, so the import
 *   makes them anew (audio/mp3frames.ts looksJoined). The announcements in
 *   mp3 and advert are read as well.
 * - files the card cannot read back. That is often the first sign of a card
 *   that wears out: then the whole card should be built anew, on a new one.
 * - titles that are on the card twice, by their sound (sameaudio.ts), in one
 *   folder or in several. They are only named: some families want a song in
 *   two folders. Short ones (JINGLE_SEC) are left out: announcements and the
 *   same intro before every chapter are there on purpose.
 * Nothing is written. Takes a while on a full card; it can be stopped.
 */
import type { Dir, ByteSource } from '../../platform/types';
import { checkMp3, type Mp3Check, type Mp3Index } from '../audio/mp3frames';
import { isAbortError } from '../audio/errors';
import { JINGLE_SEC } from '../library/doubles';
import { sameSoundGroups, soundFingerprint, type SoundPrint } from '../library/sameaudio';
import type { SdScan } from './sd';

export interface ThoroughFile {
  /** 0 for the announcements in mp3 and advert. */
  folder: number;
  /** The folder's name on the card, e.g. "05". */
  folderName: string;
  file: string;
}

export interface ThoroughResult {
  /** Files read to the end. */
  checked: number;
  /** Bytes read. */
  bytes: number;
  /** Broken inside, or no MP3 at all. */
  damaged: ThoroughFile[];
  /** Joined from several files, or the format changes halfway. */
  joined: ThoroughFile[];
  /** Could not be read: the card may be wearing out. */
  unreadable: (ThoroughFile & { error: string })[];
  /** Titles with the very same sound, each group in card order. */
  doubles: ThoroughFile[][];
  /** Stopped before the end. */
  stopped: boolean;
}

export interface ThoroughProgress {
  done: number;
  total: number;
  bytesDone: number;
  bytesTotal: number;
  /** The file being read. */
  current?: ThoroughFile;
}

export interface ThoroughOptions {
  signal?: AbortSignal;
  onProgress?: (p: ThoroughProgress) => void;
  /** The check per file (tests). */
  check?: (source: ByteSource, signal?: AbortSignal) => Promise<{ check: Mp3Check; index?: Mp3Index }>;
  /** The fingerprint per file (tests). */
  print?: (source: ByteSource) => Promise<SoundPrint | undefined>;
}

/** So much without audio at the end is no leftover of a program any more: the copy stopped there, the rest was never written. */
const DEAD_END_BYTES = 64 * 1024;

/** The MP3s of mp3 and advert and of the folders 01 to 99, in order. WAV files are left out: the box plays them rarely, and they are read as they are. */
export function thoroughTargets(scan: SdScan): (ThoroughFile & { size: number })[] {
  const out: (ThoroughFile & { size: number })[] = [];
  for (const s of [scan.system?.mp3, scan.system?.advert]) {
    for (const t of s?.files ?? []) if (t.ext === 'mp3' && t.size > 0) out.push({ folder: 0, folderName: s!.dirName, file: t.name, size: t.size });
  }
  for (const f of [...scan.folders].sort((a, b) => a.number - b.number)) {
    for (const t of f.tracks) if (t.ext === 'mp3' && t.size > 0) out.push({ folder: f.number, folderName: f.name, file: t.name, size: t.size });
  }
  return out;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function thoroughCheck(root: Dir, scan: SdScan, opts: ThoroughOptions = {}): Promise<ThoroughResult> {
  const targets = thoroughTargets(scan);
  const bytesTotal = targets.reduce((n, t) => n + t.size, 0);
  const check = opts.check ?? ((source, signal) => checkMp3(source, { signal }));
  const result: ThoroughResult = { checked: 0, bytes: 0, damaged: [], joined: [], unreadable: [], doubles: [], stopped: false };
  const print = opts.print ?? soundFingerprint;
  const prints = new Map<ThoroughFile, SoundPrint>();
  // Cut off while written (card pulled): broken whatever the frames say, the end is missing.
  const unfinished = new Set(scan.folders.flatMap((f) => (f.unfinished ?? []).map((n) => `${f.name}/${n}`)));
  const dirs = new Map<string, Dir>();
  for (const [i, t] of targets.entries()) {
    if (opts.signal?.aborted) {
      result.stopped = true;
      break;
    }
    const file: ThoroughFile = { folder: t.folder, folderName: t.folderName, file: t.file };
    opts.onProgress?.({ done: i, total: targets.length, bytesDone: result.bytes, bytesTotal, current: file });
    if (unfinished.has(`${t.folderName}/${t.file}`)) {
      result.damaged.push(file);
      result.bytes += t.size;
      continue;
    }
    try {
      let dir = dirs.get(t.folderName);
      if (!dir) {
        dir = await root.dir(t.folderName);
        dirs.set(t.folderName, dir);
      }
      const source = await dir.source(t.file);
      const { check: c, index } = await check(source, opts.signal);
      const deadEnd = !!index && index.tags.audioEnd - index.audioEnd >= DEAD_END_BYTES;
      if (c.rebuild === 'damaged' || c.announcedSec !== undefined || deadEnd) result.damaged.push(file);
      else if (c.rebuild === 'joined') result.joined.push(file);
      // Just read from end to end: the few pieces for the comparison cost next to nothing.
      else if (t.folder > 0 && (c.durationSec === undefined || c.durationSec >= JINGLE_SEC)) {
        const p = await print(source);
        if (p) prints.set(file, p);
      }
      result.checked++;
    } catch (e) {
      if (isAbortError(e) || opts.signal?.aborted) {
        result.stopped = true;
        break;
      }
      result.unreadable.push({ ...file, error: errorText(e) });
    }
    result.bytes += t.size;
  }
  result.doubles = sameSoundGroups([...prints.keys()], (f) => prints.get(f));
  if (!result.stopped) opts.onProgress?.({ done: targets.length, total: targets.length, bytesDone: result.bytes, bytesTotal });
  return result;
}

export type ThoroughVerdict = 'fine' | 'damaged' | 'wearing';

/** Worst first: a card that cannot read its files back, then broken files. */
export function thoroughVerdict(r: Pick<ThoroughResult, 'unreadable' | 'damaged'> & Partial<Pick<ThoroughResult, 'joined'>>): ThoroughVerdict {
  if (r.unreadable.length) return 'wearing';
  if (r.damaged.length || r.joined?.length) return 'damaged';
  return 'fine';
}

/** The broken files by folder, for the list in the dialog. */
export function byFolder(files: readonly ThoroughFile[]): { folder: number; folderName: string; files: string[] }[] {
  const map = new Map<string, { folder: number; folderName: string; files: string[] }>();
  for (const f of files) {
    const g = map.get(f.folderName) ?? { folder: f.folder, folderName: f.folderName, files: [] };
    g.files.push(f.file);
    map.set(f.folderName, g);
  }
  return [...map.values()].sort((a, b) => a.folder - b.folder);
}
