/**
 * The same sound in two files: a download made twice ("Lied (1).mp3"),
 * broken downloads that put one chapter into several files, each with its
 * own title (Frank, 13.10.2026: in „Mein verhextes Halloween“ four pairs of
 * files held the very same sound), and titles that are on the SD card
 * already. The tags differ, so the files differ; the sound between them does
 * not.
 *
 * A fingerprint is a hash of small pieces of the sound and the length of all
 * of it. In MP3s only the sound data of the frames counts, not the loudness
 * fields in front of it: a title the app made louder or quieter on its way
 * to the card („Gleiche Lautstärke“, mp3gain.ts) is still the same.
 */
import type { ByteSource } from '../../platform/types';
import { measureTags } from '../audio/id3';
import { decodeHeader, frameLengthOf, readU32, type FrameHeader } from '../audio/mp3frames';

const PIECE = 4096;
/** Pieces lie this far apart at first, then further and further. */
const STEP = 16 * 1024;
/** Fewer bytes of sound than this say nothing. */
const MIN_BYTES = 4096;
/** The app drops junk behind the last frame when it writes a file anew. */
const LENGTH_SLACK = 4096;

export interface SoundPrint {
  hash: string;
  /** Bytes of sound, without the tags around it. */
  length: number;
}

function fnv(hash: number, bytes: Uint8Array): number {
  let h = hash;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
  return h;
}

/** The MP3 frame at `i`, when another one of the same kind follows it. */
function frameAt(b: Uint8Array, i: number): FrameHeader | null {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const h = decodeHeader(readU32(b, i));
  const next = h ? i + frameLengthOf(readU32(b, i)) : 0;
  if (!h || h.layer !== 3 || next <= i || next + 4 > b.length) return null;
  const n = decodeHeader(readU32(b, next));
  return n && n.layer === 3 && n.version === h.version && n.sampleRate === h.sampleRate ? h : null;
}

/** Hashes the sound data of the whole MP3 frames in `b`; other bytes as they are. */
function hashPiece(hash: number, b: Uint8Array): number {
  let i = 0;
  while (i < b.length - 4 && !frameAt(b, i)) i++;
  if (i >= b.length - 4) return fnv(hash, b);
  let h = hash;
  for (let f = frameAt(b, i); f; f = frameAt(b, i)) {
    const end = i + frameLengthOf(readU32(b, i));
    h = fnv(h, b.subarray(i + 4 + (f.crc ? 2 : 0) + f.sideInfoSize, end));
    i = end;
  }
  return h;
}

/** Behind the sound lie at most a few small tags: one read finds them all. */
const TAIL = 1024;
/** The start of the file: the tag of files the app wrote, and the first pieces. */
const HEAD = 24 * 1024;

/**
 * The source with its start and end read once. measureTags looks at a few
 * bytes at a time, and in the desktop app every read is a message to another
 * process: with 500 titles of the card to compare that took most of the time.
 */
function buffered(source: ByteSource): ByteSource {
  const parts = [
    { at: 0, end: Math.min(HEAD, source.size), bytes: undefined as Promise<Uint8Array> | undefined },
    { at: Math.max(0, source.size - TAIL), end: source.size, bytes: undefined as Promise<Uint8Array> | undefined },
  ];
  return {
    name: source.name,
    size: source.size,
    read: async (offset, length) => {
      const p = parts.find((x) => offset >= x.at && offset + length <= x.end);
      if (!p) return source.read(offset, length);
      p.bytes ??= source.read(p.at, p.end - p.at);
      return (await p.bytes).subarray(offset - p.at, offset - p.at + length);
    },
  };
}

/** Undefined for files with next to no sound in them, and files that cannot be read. */
export async function soundFingerprint(file: ByteSource): Promise<SoundPrint | undefined> {
  const source = buffered(file);
  try {
    const { audioStart: start, audioEnd: end } = await measureTags(source);
    const length = end - start;
    if (length < MIN_BYTES) return undefined;
    const pieces: Promise<Uint8Array>[] = [];
    for (let at = 0, step = STEP; at + PIECE <= length; at += step) {
      pieces.push(source.read(start + at, PIECE));
      if (at >= 8 * STEP) step = Math.floor(at / 2);
    }
    let h = 0x811c9dc5;
    for (const b of await Promise.all(pieces)) h = hashPiece(h, b);
    return { hash: h.toString(36), length };
  } catch {
    return undefined;
  }
}

/** A file this small cannot hold the sound: the tags around it only add to its size. */
export function tooSmallFor(sound: SoundPrint, fileSize: number): boolean {
  return fileSize < sound.length - LENGTH_SLACK;
}

export function sameSound(a: SoundPrint | undefined, b: SoundPrint | undefined): boolean {
  return !!a && !!b && a.hash === b.hash && Math.abs(a.length - b.length) <= LENGTH_SLACK;
}

/** Groups of two or more items with the same sound, in their order. */
export function sameSoundGroups<T>(items: readonly T[], print: (item: T) => SoundPrint | undefined): T[][] {
  const by = new Map<string, T[][]>();
  for (const item of items) {
    const p = print(item);
    if (!p) continue;
    const groups = by.get(p.hash) ?? [];
    by.set(p.hash, groups);
    const group = groups.find((g) => sameSound(print(g[0]), p));
    if (group) group.push(item);
    else groups.push([item]);
  }
  return [...by.values()].flat().filter((g) => g.length > 1);
}
