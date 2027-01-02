import type { IAudioMetadata, IPicture } from 'music-metadata';
import type { ByteSource } from '../../platform/types';
import type { Mp3Check } from '../audio/mp3frames';
import { fixTagText } from '../audio/tagtext';
import { fewReads } from './fewreads';
import { readMp4Chapters } from './mp4chapters';

/** What the app needs to know about an audio file before it goes on the card. */
export interface TrackInfo {
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  trackNo?: number;
  trackOf?: number;
  discNo?: number;
  discOf?: number;
  year?: number;
  genre?: string;
  durationSec?: number;
  /** International Standard Recording Code (ID3 TSRC, Vorbis ISRC): the same recording in every shop. */
  isrc?: string;
  /** "mp3", "aac", "flac", "vorbis", "opus", "pcm", … */
  codec?: string;
  container?: string;
  bitrateKbps?: number;
  sampleRate?: number;
  channels?: number;
  /** Variable bitrate: duration from tags is an estimate. */
  vbr?: boolean;
  picture?: { data: Uint8Array; mimeType: string };
  chapters?: { startSec: number; title?: string }[];
  /** What a look at every frame of an MP3 found while reading it: damaged or joined files are converted anew. */
  mp3Check?: Mp3Check;
  /** The file stops before its end (a download cut short): `durationSec` is what is there, this is what it says it has. */
  cutOffOfSec?: number;
  /**
   * The name of the box folder kept in the files themselves: an ID3
   * frame TXXX "TONUINO_FOLDER_NAME" in every track of the folder; the
   * one of the first track counts, before the album.
   */
  folderName?: string;
}

/** Description of the TXXX frame that holds a folder's name. */
export const FOLDER_NAME_TXXX = 'TONUINO_FOLDER_NAME';

export const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'm4b', 'aac', 'mp4', 'flac', 'ogg', 'oga', 'opus', 'wav', 'aif', 'aiff', 'webm', 'weba', 'mka', 'mkv', 'mov'];

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

export function isAudioFile(name: string): boolean {
  return AUDIO_EXTENSIONS.includes(extensionOf(name)) && !name.startsWith('._');
}

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  m4b: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  wma: 'audio/x-ms-wma',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
  webm: 'audio/webm',
  weba: 'audio/webm',
  mka: 'audio/x-matroska',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
};

export function mimeTypeOf(name: string): string | undefined {
  return MIME[extensionOf(name)];
}

/**
 * The tag reader could not be loaded (a new version on the server, no network): no fault of the file. Callers that
 * treat a failed read as "no tags" must not take this one for it, or files go on the card nameless without a word.
 */
export class TagReaderLoadError extends Error {
  constructor(cause: unknown) {
    super('Der Leser für Titel-Infos ließ sich nicht laden.', { cause });
    this.name = 'TagReaderLoadError';
  }
}

export const isTagReaderLoadError = (e: unknown): e is TagReaderLoadError => e instanceof TagReaderLoadError;

type TagReader = [typeof import('music-metadata'), typeof import('./tokenizer')];
let reader: Promise<TagReader> | null = null;

/**
 * Loads the tag reader (music-metadata and its tokenizer come as their own file of the build). Call it before
 * reading many files to learn of a failed load once, up front. After a failure the next call tries again.
 * `load` is for tests.
 */
export function loadTagReader(load: () => Promise<TagReader> = () => Promise.all([import('music-metadata'), import('./tokenizer')])): Promise<TagReader> {
  if (!reader) {
    reader = load().catch((e) => {
      reader = null;
      throw new TagReaderLoadError(e);
    });
  }
  return reader;
}

/** Forgets a loaded reader (tests). */
export function resetTagReader(): void {
  reader = null;
}

/** Another format named ".mp3": the parser goes by the name and would look for MP3 frames in it (and find "AAC" in a FLAC). */
async function mimeOf(source: ByteSource): Promise<string | undefined> {
  if (extensionOf(source.name) === 'mp3' && source.size >= 12) {
    const head = String.fromCharCode(...(await source.read(0, 12)));
    if (/^(?:RIFF|RF64|BW64)[^]{4}WAVE/.test(head)) return MIME.wav;
    if (/^FORM[^]{4}AIF[FC]/.test(head)) return MIME.aiff;
    if (head.startsWith('fLaC')) return MIME.flac;
    if (head.startsWith('OggS')) return MIME.ogg;
    if (head.startsWith('ftyp', 4)) return MIME.m4a;
  }
  return mimeTypeOf(source.name);
}

/** Reads tags, duration and cover. Only the parts of the file that hold them are read. */
export async function readTrackInfo(file: ByteSource, opts: { cover?: boolean; signal?: AbortSignal } = {}): Promise<TrackInfo> {
  const source = fewReads(file);
  const [{ parseFromTokenizer, selectCover }, { ByteSourceTokenizer }] = await loadTagReader();
  const tokenizer = new ByteSourceTokenizer(source, await mimeOf(source));
  const meta = await parseFromTokenizer(tokenizer, {
    duration: false,
    skipCovers: opts.cover === false,
    includeChapters: true,
  });
  opts.signal?.throwIfAborted();
  const read = toTrackInfo(meta, selectCover(meta.common.picture));
  const info = await repairId3(source, read, opts.cover !== false).catch(() => read);
  // music-metadata misses MP4 chapters when the index comes after the audio, and Nero chapters.
  if (!info.chapters?.length && /mp4|m4a|m4b|isom|m4v/i.test(`${meta.format.container ?? ''} ${source.name}`)) {
    info.chapters = (await readMp4Chapters(source).catch(() => null)) ?? undefined;
  }
  return info;
}

function clean(s: string | undefined, between?: string): string | undefined {
  const t = s === undefined ? undefined : fixTagText(s, between).replace(/\s+/g, ' ').trim();
  return t ? t : undefined;
}

/**
 * What music-metadata misses in two kinds of ID3 tags, read with our own reader (core/audio/id3.ts): ID3v2.4 with the
 * frame sizes old iTunes versions wrote (everything after the first frame of 128 bytes is gone) and "unsynchronised"
 * ID3v2.3 with UTF-16 (garbled). Other files cost one read of 10 bytes at most.
 */
async function repairId3(file: ByteSource, info: TrackInfo, cover: boolean): Promise<TrackInfo> {
  if (extensionOf(file.name) !== 'mp3' || file.size < 10) return info;
  const head = await file.read(0, 10);
  if (head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return info;
  const garbled = head[3] === 3 && (head[5] & 0x80) !== 0;
  const cutOff = head[3] === 4 && (!info.title || !info.artist || !info.album || info.trackNo === undefined || (cover && !info.picture));
  if (!garbled && !cutOff) return info;
  const { frontCover, picturesOf, readTags } = await import('../audio/id3');
  const own = await readTags(file, { pictureData: cover });
  const t = own.id3v2?.tags ?? {};
  const [no, of] = (t.track ?? '').split('/').map((x) => Number.parseInt(x, 10) || undefined);
  const [disc, discs] = (t.disc ?? '').split('/').map((x) => Number.parseInt(x, 10) || undefined);
  const found: Partial<TrackInfo> = { title: clean(t.title), artist: clean(t.artist, ', '), album: clean(t.album), albumArtist: clean(t.albumArtist, ', '), trackNo: no, trackOf: of, discNo: disc, discOf: discs };
  const picture = cover && !info.picture ? frontCover(picturesOf(own)) : undefined;
  const out = { ...info, ...(picture ? { picture: { data: picture.data, mimeType: picture.mime } } : {}) };
  for (const k of Object.keys(found) as (keyof TrackInfo)[]) if (found[k] !== undefined && (garbled || out[k] === undefined)) Object.assign(out, { [k]: found[k] });
  return out;
}

/** `cover`: the picture music-metadata's selectCover chose. */
export function toTrackInfo(meta: IAudioMetadata, cover: IPicture | null): TrackInfo {
  const c = meta.common;
  const f = meta.format;
  // MP4 chapter tracks count in units of their timescale; ID3 CHAP frames arrive in seconds.
  const chapters = f.chapters?.length
    ? f.chapters.map((ch) => ({
        startSec: ch.timeScale ? ch.start / ch.timeScale : ch.start,
        title: clean(ch.title),
      }))
    : undefined;
  return {
    title: clean(c.title),
    artist: clean(c.artist, ', '),
    album: clean(c.album),
    albumArtist: clean(c.albumartist, ', '),
    trackNo: trackInId3v2(meta) ?? c.track?.no ?? undefined,
    trackOf: c.track?.of ?? undefined,
    discNo: c.disk?.no ?? undefined,
    discOf: c.disk?.of ?? undefined,
    year: c.year,
    genre: clean(c.genre?.[0]),
    durationSec: f.duration,
    isrc: clean(c.isrc?.[0]),
    codec: codecName(f.codec, f.container),
    container: f.container,
    bitrateKbps: f.bitrate ? Math.round(f.bitrate / 1000) : undefined,
    sampleRate: f.sampleRate,
    channels: f.numberOfChannels,
    vbr: f.codecProfile ? /^V\d|VBR/i.test(f.codecProfile) : undefined,
    picture: cover ? { data: cover.data, mimeType: cover.format.includes('/') ? cover.format : `image/${cover.format}` } : undefined,
    chapters,
    ...(managerFolderName(meta) ? { folderName: managerFolderName(meta) } : {}),
  };
}

/**
 * The number of the ID3v2 tag when there is an old ID3v1 tag as well: music-metadata lets the old one win,
 * which counts to 255 at most and often stays as it was when somebody changes the tags.
 */
function trackInId3v2(meta: IAudioMetadata): number | undefined {
  if (!meta.native?.ID3v1) return undefined;
  for (const [format, tags] of Object.entries(meta.native)) {
    const t = format.startsWith('ID3v2') ? tags.find((x) => x.id === 'TRCK' || x.id === 'TRK') : undefined;
    const no = Number.parseInt(String(t?.value ?? ''), 10);
    if (no > 0) return no;
  }
  return undefined;
}

/** TXXX:TONUINO_FOLDER_NAME from the ID3v2 tag (music-metadata names a TXXX tag "TXXX:<description>"). */
function managerFolderName(meta: IAudioMetadata): string | undefined {
  const wanted = `TXXX:${FOLDER_NAME_TXXX}`.toLowerCase();
  for (const [format, tags] of Object.entries(meta.native ?? {})) {
    if (!format.startsWith('ID3v2')) continue;
    for (const t of tags) {
      if (t.id.toLowerCase() !== wanted) continue;
      const value = clean(typeof t.value === 'string' ? t.value : Array.isArray(t.value) ? t.value.join(' / ') : undefined);
      if (value) return value;
    }
  }
  return undefined;
}

function codecName(codec?: string, container?: string): string | undefined {
  const s = `${codec ?? ''} ${container ?? ''}`.toLowerCase();
  if (/mpeg 1 layer 3|mpeg 2 layer 3|mpeg 2\.5 layer 3|mp3/.test(s)) return 'mp3';
  if (/aac|mp4a/.test(s)) return 'aac';
  if (/alac/.test(s)) return 'alac';
  if (/flac/.test(s)) return 'flac';
  if (/opus/.test(s)) return 'opus';
  if (/vorbis/.test(s)) return 'vorbis';
  if (/pcm|wave|aiff/.test(s)) return 'pcm';
  if (/wma|asf/.test(s)) return 'wma';
  return codec?.toLowerCase();
}
