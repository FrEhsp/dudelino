/**
 * Titles recognised by their sound, without an account.
 * Dudelino brings its own list: small files on GitHub Pages, made from the
 * free AcoustID data (CC BY-SA 3.0). The fingerprint of a file is compared
 * here, on the device. Only the pieces of the list that may fit are loaded;
 * neither the sound nor its fingerprint nor a name is sent anywhere.
 *
 * Two steps. l/N.bin holds a short print (12 bytes) of every title of about one
 * length: it says which few titles are worth a closer look. t/N.bin holds the
 * full print (15 seconds), the lengths and the packed names of 64 to 128 titles,
 * album by album. The list has parts: audio plays and children's music, then German and
 * well-known music, then the rest. A later part is only loaded for what the
 * earlier ones do not know. Once two files of a folder say which album it is,
 * the others are looked for there first. A whole folder is
 * decided together: an album is only recognised when at least half of the files
 * are on it, and a part of an audio play is never named after one piece alone,
 * because its series shares the music.
 *
 * No DOM and no process here: the fingerprints come from src/core/audio/fingerprint.ts.
 */
import { unzlibSync } from 'fflate';
import { abortError, sleepMs, withTimeout } from '../covers/net';
import type { FetchLike } from '../stickers/image';
import { normalizeForMatch } from '../stickers/coversearch';
import { setFolderField, setTrackField, type TagDraft } from './tagedit';
import { isNamelessTitle, namesNobody } from './tidy';

/** Where the list lies. The last part is its format: a new one gets a new folder, so old versions of the app keep working. */
export const SOUND_LIST_URL = 'https://frehsp.github.io/dudelino/klang/2/';
/** What a web filter must let through. */
export const SOUND_LIST_HOST = new URL(SOUND_LIST_URL).hostname;

export interface Fingerprint {
  /** Chromaprint's numbers from the start of the file, about 8 a second. The first 400 count. */
  ints: Uint32Array;
  /** Length of the whole file in seconds. */
  durationSec: number;
}

/** The list did not answer, or something else answered in its place (a web filter's page). */
export class SoundUnreachableError extends Error {
  constructor() {
    super(`Die Klangliste ist nicht erreichbar. Ein Webfilter muss ${SOUND_LIST_HOST} durchlassen.`);
    this.name = 'SoundUnreachableError';
  }
}

/* ------------------------------------------------------------ the list */

interface ListPart {
  /** The number of its first title, and how many it has. */
  von: number;
  zahl: number;
  /** Titles in each t/N.bin. */
  je: number;
  /** Its first t/N.bin and its first l/N.bin. */
  t: number;
  l: number;
  /** From and to which length in seconds each of its l/N.bin goes. */
  laengen: [number, number][];
  /** Where it lies when it has a place of its own, on the same host: one place holds 1 GB. */
  ort?: string;
  /** Rare titles: only looked for at lengths up to so many seconds off. */
  weit?: number;
}

interface ListIndex {
  v: number;
  /** How many titles there are. */
  titel: number;
  /** The likely titles first. */
  teile: ListPart[];
}

/** One l/N.bin: the titles sorted by length. */
interface Shorts {
  ids: Uint32Array;
  /** Three numbers a title. */
  prints: Uint32Array;
  /** Where the titles of a length begin and end. */
  at: Map<number, [number, number]>;
}

interface ListTitle {
  title: string;
  artist?: string;
  /** Part of a series of audio plays. */
  series: boolean;
  /** `count`: how many files say so; `size`: how many titles of the list have an album of this name. */
  albums: { name: string; key: string; count: number; size: number }[];
  print: Uint32Array;
  /** In seconds. */
  sec: number;
}

/** A title of the list that sounds like the file. `off`: share of differing bits, 0 the same, 0.5 anything. */
export interface SoundCandidate {
  id: number;
  off: number;
}

/** The full print is taken from here on (10 seconds in), so many numbers. */
const FROM = 80;
const PRINT = 120;
/** Which of them make the short print, with eight bits each: those that differ least between two files of a recording. */
const SHORT = [4, 14, 24, 35, 45, 55, 65, 75, 85, 96, 106, 116].map((p) => p + FROM);
const shortByte = (x: number) => (x >>> 26) | (((x >>> 19) & 1) << 6) | (((x >>> 3) & 1) << 7);
const QUERY = 400;
/**
 * Other files of the same recording are up to 8 seconds longer or shorter (silence, fade). Most differ by one at most:
 * those lengths come first, the others only when nothing there is clearly the same.
 */
const SPANS = [1, 3, 8];
const CLEAR = 0.12;
/** Differing bits of a short print (96) worth a closer look, and how many titles get one at most. */
const SHORT_LIMIT = 27;
const SHORT_BEST = 20;
/** One short print this much alike is the title: only what comes close to it gets a closer look then. */
const SHORT_CLEAR = 10;
const SHORT_CLOSE = 7;
const LIKE = 0.3;
/** So many pieces of the list are looked through for one album at most. */
const ALBUM_PIECES = 12;
/** On a recognised album. Above it are other versions, as the karaoke one of a song. */
const SAME = 0.18;

function ones(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Album names of one key are the same album: "Folge 3 (CD 2)" and "folge 3". */
export function albumKey(name: string): string {
  // A name without a single Latin letter stays as it is, otherwise all of them would be one album.
  return normalizeForMatch(name.replace(/[[(]?\b(?:cd|disc|disk)\s*\d+(?:\s*(?:of|von|\/)\s*\d+)?\b[\])]?/gi, ' ')) || name.trim().toLowerCase();
}

export interface SoundListOptions {
  fetchFn: FetchLike;
  /** Another address (tests). */
  base?: string;
  timeoutMs?: number;
}

/** The list, as far as it was needed until now. */
export class SoundList {
  private index?: Promise<ListIndex>;
  private readonly shorts = new Map<number, Promise<Shorts>>();
  private readonly pieces = new Map<number, Promise<ListTitle[]>>();
  /** Bytes loaded so far (tests, and to say so). */
  loaded = 0;

  constructor(private readonly o: SoundListOptions) {}

  private async load(path: string, place?: string): Promise<ArrayBuffer> {
    const base = this.o.base ?? SOUND_LIST_URL;
    // Nothing but the host of the list is ever asked.
    const url = (place && /^\/[\w./-]+\/$/.test(place) && !place.startsWith('//') ? new URL(base).origin + place : base) + path;
    for (let attempt = 0; ; attempt++) {
      try {
        return await withTimeout(undefined, this.o.timeoutMs ?? 20_000, async (signal) => {
          const r = await this.o.fetchFn(url, { signal });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const b = await r.arrayBuffer();
          this.loaded += b.byteLength;
          return b;
        });
      } catch (e) {
        if (attempt >= 2) {
          console.warn('Klangliste', path, e);
          throw new SoundUnreachableError();
        }
        await sleepMs(400 * (attempt + 1));
      }
    }
  }

  /** Loads once; what failed is asked for again next time. The oldest pieces go when there are too many. */
  private keep<K, T>(map: Map<K, Promise<T>>, key: K, max: number, make: () => Promise<T>): Promise<T> {
    const have = map.get(key);
    if (have) {
      map.delete(key);
      map.set(key, have);
      return have;
    }
    const p = make();
    map.set(key, p);
    p.catch(() => map.delete(key));
    if (map.size > max) map.delete(map.keys().next().value as K);
    return p;
  }

  private open(): Promise<ListIndex> {
    this.index ??= this.load('index.json').then((b) => {
      let i: ListIndex | undefined;
      try {
        i = JSON.parse(new TextDecoder().decode(b)) as ListIndex;
      } catch {
        /* a filter's page */
      }
      if (i?.v !== 2 || !i.teile?.length || !i.teile.every((p) => Array.isArray(p.laengen) && p.je > 0)) throw new SoundUnreachableError();
      return i;
    });
    this.index.catch(() => (this.index = undefined));
    return this.index;
  }

  private short(n: number, { von, ort }: ListPart): Promise<Shorts> {
    return this.keep(this.shorts, n, 120, async () => {
      const b = await this.load(`l/${n}.bin`, ort);
      try {
        const [count, seconds] = new Uint32Array(b, 0, 2);
        const many = new Uint16Array(b, 8, seconds * 2);
        const prints = new Uint32Array(b, 8 + seconds * 4, count * 3);
        const rest = new Uint8Array(b, 8 + seconds * 4 + count * 12);
        const ids = new Uint32Array(count);
        const at = new Map<number, [number, number]>();
        let i = 0;
        let p = 0;
        for (let s = 0; s < seconds; s++) {
          const to = i + many[2 * s + 1];
          at.set(many[2 * s], [i, to]);
          // Numbers go up within a length; only the steps are written, seven bits at a time.
          for (let id = 0; i < to; i++) {
            let step = 0;
            let shift = 0;
            let x: number;
            do {
              x = rest[p++];
              step |= (x & 127) << shift;
              shift += 7;
            } while (x & 128);
            id += step;
            ids[i] = von + id;
          }
        }
        if (i !== count || p !== rest.length) throw new SoundUnreachableError();
        return { ids, prints, at };
      } catch {
        throw new SoundUnreachableError();
      }
    });
  }

  /** The part a title is in. */
  private partOf({ teile }: ListIndex, id: number): number {
    let n = teile.length - 1;
    while (n > 0 && id < teile[n].von) n--;
    return n;
  }

  /** The file a title is in, and its place there. */
  private place(index: ListIndex, id: number): [number, number] {
    const { von, je, t } = index.teile[this.partOf(index, id)];
    return [t + Math.floor((id - von) / je), (id - von) % je];
  }

  private async piece(n: number): Promise<ListTitle[]> {
    const { teile } = await this.open();
    return this.keep(this.pieces, n, 300, async () => {
      const b = await this.load(`t/${n}.bin`, teile.filter((x) => x.t <= n).slice(-1)[0].ort);
      try {
        const [count, json] = new Uint32Array(b, 0, 2);
        const names = JSON.parse(new TextDecoder().decode(unzlibSync(new Uint8Array(b, b.byteLength - json)))) as { a: string[]; g: number[]; k: string[]; t: [string, number, number, ...number[]][] };
        const keys = names.a.map(albumKey);
        const print = ((b.byteLength - json - 8) / count - 2) / 4;
        const secs = new Uint16Array(b, 8 + count * print * 4, count);
        return names.t.map(([title, artist, series, ...albums], i) => ({
          title,
          artist: names.k[artist],
          series: series === 1,
          albums: Array.from({ length: albums.length / 2 }, (_, k) => ({ name: names.a[albums[2 * k]], key: keys[albums[2 * k]], count: albums[2 * k + 1], size: names.g[albums[2 * k]] })),
          print: new Uint32Array(b, 8 + i * print * 4, print),
          sec: secs[i],
        }));
      } catch {
        throw new SoundUnreachableError();
      }
    });
  }

  async title(id: number): Promise<ListTitle> {
    const [n, i] = this.place(await this.open(), id);
    return (await this.piece(n))[i];
  }

  /** The part of the list a title is in: the other files of its folder are looked for there first. */
  async part(id: number): Promise<number> {
    return this.partOf(await this.open(), id);
  }

  /** What sounds like the file, the most alike first. `part`: where to look first. */
  async candidates(f: Fingerprint, o: { signal?: AbortSignal; without?: ReadonlySet<number>; part?: number } = {}): Promise<SoundCandidate[]> {
    const index = await this.open();
    const q = f.ints.subarray(0, QUERY);
    const sec = Math.round(f.durationSec);
    if (q.length < FROM + 16) return [];
    const near = new Map<number, { id: number; bits: number; at: number }>();
    const offs = new Map<number, number>();
    const slides = slidesOf(q);
    const first = o.part ?? 0;
    const others = index.teile.map((_, n) => n).filter((n) => n !== first);
    const all = [first, ...others];
    const done = all.map(() => -1);
    const steps: [parts: number[], span: number][] = [...[first, ...(o.part === undefined ? others : [])].map((n): [number[], number] => [[n], SPANS[0]]), ...(o.part === undefined ? [] : [[[first], SPANS[1]], ...others.map((n) => [[n], SPANS[0]])] as [number[], number][]), [all, SPANS[1]], [all, SPANS[2]]];
    let out: SoundCandidate[] = [];
    for (let step = steps.shift(); step; step = steps.shift()) {
      const [parts, span] = step;
      await Promise.all(
        parts.map(async (n) => {
          const p = index.teile[n];
          const before = done[n];
          // Also when there is nothing more to load: the wider search counts as done, else it would be asked for again and again.
          done[n] = span;
          if (p.weit !== undefined && before >= p.weit) return;
          const files = p.laengen.flatMap((l, i) => (l[0] <= sec + span && l[1] >= sec - span ? [p.l + i] : []));
          for (const s of await Promise.all(files.map((i) => this.short(i, p)))) {
            for (let l = sec - span; l <= sec + span; l++) {
              const at = s.at.get(l);
              if (!at || Math.abs(l - sec) <= before) continue;
              // The window keeps answering in between.
              for (let from = at[0]; from < at[1]; from += 1000) {
                if (o.signal?.aborted) throw abortError();
                scan(slides, s, from, Math.min(at[1], from + 1000), near, o.without);
                await new Promise((r) => setTimeout(r));
              }
            }
          }
        }),
      );
      let best = [...near.values()].sort((a, b) => a.bits - b.bits).slice(0, SHORT_BEST);
      if (best[0]?.bits <= SHORT_CLEAR) best = best.filter((c) => c.bits <= best[0].bits + SHORT_CLOSE);
      await Promise.all([...new Set(best.map((c) => this.place(index, c.id)[0]))].map((n) => this.piece(n)));
      if (o.signal?.aborted) throw abortError();
      out = [];
      for (const c of best) {
        let off = offs.get(c.id);
        if (off === undefined) {
          const { print } = await this.title(c.id);
          // The short print finds the place only roughly.
          off = 1;
          for (let at = c.at - 8; at <= c.at + 8; at++) off = Math.min(off, compare(q, print, at, off));
          offs.set(c.id, off);
        }
        if (off < LIKE) out.push({ id: c.id, off });
      }
      // Pieces of an audio play begin with the same music: the right one may be a little longer than this one.
      const clear = out.filter((c) => c.off < CLEAR);
      if (!clear.length) continue;
      const n = this.partOf(index, clear[0].id);
      if (done[n] > SPANS[0] || !(await Promise.all(out.map((c) => this.title(c.id)))).some((t) => t.series)) break;
      steps.splice(0, steps.length, [[n], SPANS[1]]);
    }
    return out.sort((a, b) => a.off - b.off);
  }

  /**
   * The same among the titles of one album only. They stand together in the list, so this takes a few small pieces
   * instead of every title of about that length. `ids`: some titles of the album.
   */
  async candidatesOn(f: Fingerprint, album: { key: string; ids: readonly number[] }, o: { signal?: AbortSignal; without?: ReadonlySet<number> } = {}): Promise<SoundCandidate[]> {
    const index = await this.open();
    const q = f.ints.subarray(0, QUERY);
    const sec = Math.round(f.durationSec);
    const out: SoundCandidate[] = [];
    const seen = new Set<number>();
    let next = new Set(album.ids.map((id) => this.place(index, id)[0]));
    while (next.size && seen.size < ALBUM_PIECES) {
      const now = [...next].slice(0, ALBUM_PIECES - seen.size);
      next = new Set();
      for (const { n, titles } of await Promise.all(now.map(async (n) => ({ n, titles: await this.piece(n) })))) {
        if (o.signal?.aborted) throw abortError();
        seen.add(n);
        const on = titles.map((t) => t.albums.some((a) => a.key === album.key));
        const p = index.teile.filter((x) => x.t <= n).slice(-1)[0];
        const first = p.von + (n - p.t) * p.je;
        for (const [i, t] of titles.entries()) {
          const id = first + i;
          if (!on[i] || o.without?.has(id) || Math.abs(t.sec - sec) > SPANS[1]) continue;
          let off = 1;
          for (let at = 90 - FROM - PRINT; at <= q.length - FROM - 90; at++) off = Math.min(off, compare(q, t.print, at, off));
          if (off < LIKE) out.push({ id, off });
        }
        // The album goes on in the piece before or after.
        if (on[0] && n > p.t) next.add(n - 1);
        if (on[on.length - 1] && first + titles.length < p.von + p.zahl) next.add(n + 1);
      }
      for (const n of seen) next.delete(n);
    }
    return out.sort((a, b) => a.off - b.off);
  }
}

/** The album at least two of the files are clearly on: where to look for the others first. */
async function albumSoFar(list: SoundList, found: readonly (readonly SoundCandidate[] | undefined)[]): Promise<{ key: string; ids: number[] } | undefined> {
  const albums = new Map<string, Set<number>>();
  for (const cs of found) {
    const mine = new Map<string, number>();
    for (const c of cs ?? []) if (c.off < CLEAR) for (const a of (await list.title(c.id)).albums) if (!mine.has(a.key)) mine.set(a.key, c.id);
    for (const [key, id] of mine) albums.set(key, (albums.get(key) ?? new Set()).add(id));
  }
  const [best] = [...albums].sort((a, b) => b[1].size - a[1].size);
  return best && best[1].size > 1 ? { key: best[0], ids: [...best[1]] } : undefined;
}

/** The file's short print at every place it may start: three numbers, three masks for what is not there, how many are. */
function slidesOf(q: Uint32Array): { at: number; n: number; p: Uint32Array; m: Uint32Array }[] {
  const bytes = Uint8Array.from(q, shortByte);
  const out = [];
  for (let at = -FROM; at <= q.length - FROM - 16; at++) {
    const p = new Uint8Array(12);
    const m = new Uint8Array(12);
    let n = 0;
    SHORT.forEach((s, k) => {
      if (s + at < 0 || s + at >= q.length) return;
      p[k] = bytes[s + at];
      m[k] = 255;
      n++;
    });
    if (n >= 9) out.push({ at, n, p: new Uint32Array(p.buffer), m: new Uint32Array(m.buffer) });
  }
  return out;
}

/** Slides the file's print along short prints of about its length. `at`: how much later the file starts than the list's. */
function scan(slides: ReturnType<typeof slidesOf>, s: Shorts, from: number, to: number, near: Map<number, { id: number; bits: number; at: number }>, without?: ReadonlySet<number>): void {
  const best = new Uint8Array(to - from).fill(SHORT_LIMIT + 1);
  const where = new Int16Array(to - from);
  for (const { at, n, p, m } of slides) {
    const [p0, p1, p2] = p;
    const [m0, m1, m2] = m;
    for (let i = from, k = from * 3; i < to; i++, k += 3) {
      let bits = ones(((s.prints[k] ^ p0) & m0) | 0) + ones(((s.prints[k + 1] ^ p1) & m1) | 0);
      if (bits >= best[i - from]) continue;
      bits += ones(((s.prints[k + 2] ^ p2) & m2) | 0);
      if (n < 12) bits = Math.ceil((bits * 12) / n);
      if (bits >= best[i - from]) continue;
      best[i - from] = bits;
      where[i - from] = at;
    }
  }
  for (let i = from; i < to; i++) if (best[i - from] <= SHORT_LIMIT && !without?.has(s.ids[i])) near.set(s.ids[i], { id: s.ids[i], bits: best[i - from], at: where[i - from] });
}

/** Share of differing bits between the file, `at` numbers on, and a full print; 1 as soon as it is more than `worse`. */
function compare(q: Uint32Array, print: Uint32Array, at: number, worse = 1): number {
  // Only every so many numbers are in the list.
  const step = PRINT / print.length;
  const from = Math.max(0, Math.ceil(-(at + FROM) / step));
  const to = Math.min(print.length, Math.ceil((q.length - FROM - at) / step));
  if ((to - from) * step < 90) return 1;
  let bits = 0;
  const enough = worse * 32 * (to - from);
  for (let i = from; i < to; i++) {
    bits += ones((print[i] ^ q[FROM + at + i * step]) | 0);
    if (bits > enough) return 1;
  }
  return bits / (32 * (to - from));
}

/* ------------------------------------------------------------ deciding */

/** What a file is called according to its sound. */
export interface SoundHit {
  /** Its number in the list. */
  id: number;
  /** Empty when the list only knows the album. */
  title: string;
  artist?: string;
  album?: string;
  /** Share of differing bits. */
  off: number;
  /** Recognised together with the other files of the folder. */
  together: boolean;
}

export interface SoundAnswer {
  /** The album the files are on, when at least half of them are. */
  album?: { name: string; artist?: string };
  /** One per file: what it is, or undefined when nothing is clear enough. */
  hits: (SoundHit | undefined)[];
  /** One per file: the titles that sound alike, for somebody to choose from. */
  choices: SoundHit[][];
}

const digits = (s: string) => (s.match(/\d+/g) ?? []).join(' ');

/** Without the track number in front: "01 Titelsong". */
const plain = (title: string) => normalizeForMatch(title).replace(/^\d{1,2} (?=\D)/, '');

function sameTitle(a: ListTitle, b: ListTitle): boolean {
  if (!a.title || !b.title) return false;
  const x = plain(a.title);
  const y = plain(b.title);
  return x === y || (digits(x) === digits(y) && titleLikeness(x, y) > 0.85);
}

/** The name most used for an album or an artist. */
function mostUsed(names: readonly (string | undefined)[]): string | undefined {
  const n = new Map<string, number>();
  for (const x of names) if (x) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}

const SONG = /\b(?:titel|schluss|erkennungs)\s?-?(?:song|lied|musik|melodie)\b|\b(?:intro|outro|abspann|vorspann)\b/i;

function shareWord(a: string | undefined, b: string | undefined): boolean {
  const words = new Set(normalizeForMatch(a ?? '').split(' '));
  return normalizeForMatch(b ?? '').split(' ').some((w) => w.length > 3 && words.has(w));
}

/** The song at the start or the end of every episode: what most of them call it, never the name of one episode. */
function seriesSong(near: readonly SoundCandidate[], T: (id: number) => ListTitle, known: (artist: string | undefined) => boolean): SoundCandidate | undefined {
  const groups = new Map<string, SoundCandidate[]>();
  for (const c of near) {
    const t = plain(T(c.id).title);
    if (t && !/\d/.test(t)) groups.set(t, [...(groups.get(t) ?? []), c]);
  }
  const [most] = [...groups.values()].sort((a, b) => b.length - a.length || Number(SONG.test(T(b[0].id).title)) - Number(SONG.test(T(a[0].id).title)));
  if (!most) return undefined;
  return most.length > 1 || SONG.test(T(most[0].id).title) || (near.length === 1 && known(T(most[0].id).artist)) ? most[0] : undefined;
}

/** A song of a series that stands on really different albums under one name: that name is right, whichever album this is. */
const ON_ALBUMS = 3;
const songName = (title: string) => plain(title).replace(/^musik /, '').replace(/ (?:reprise|instrumental|musik)\b.*$/, '');
function knownSong(cs: readonly SoundCandidate[], T: (id: number) => ListTitle): SoundCandidate | undefined {
  const near = cs.filter((c) => c.off - cs[0].off < 0.05 && T(c.id).title);
  if (!near.length) return undefined;
  const name = songName(T(near[0].id).title);
  if (!name || /\d/.test(name) || near.some((c) => songName(T(c.id).title) !== name)) return undefined;
  if (SONG.test(T(near[0].id).title) || /^musik\b/i.test(T(near[0].id).title)) return near[0];
  // Every spelling of one episode is an album of its own in the list: only those count that share no word.
  const words = new Set(normalizeForMatch(T(near[0].id).artist ?? '').split(' '));
  let albums = 0;
  for (const a of near.flatMap((c) => T(c.id).albums)) {
    const own = normalizeForMatch(a.name).split(' ').filter((w) => w.length > 3 && !/\d/.test(w));
    if (own.length && !own.some((w) => words.has(w))) albums++;
    for (const w of own) words.add(w);
  }
  return albums >= ON_ALBUMS ? near[0] : undefined;
}

/** The album most of the files that have none yet sound like, with what it has of each. */
function bestAlbum(found: readonly (readonly SoundCandidate[])[], chosen: readonly unknown[], T: (id: number) => ListTitle): [string?, Map<number, SoundCandidate>?] {
  const albums = new Map<string, { score: number; of: Map<number, SoundCandidate> }>();
  found.forEach((cs, file) => {
    if (chosen[file]) return;
    for (const c of cs) {
      if (c.off >= 0.28) continue;
      for (const a of T(c.id).albums) {
        const e = albums.get(a.key) ?? { score: 0, of: new Map() };
        albums.set(a.key, e);
        const had = e.of.get(file);
        if (!had || had.off > c.off) e.of.set(file, c);
      }
    }
  });
  let top = 0;
  let best: [string?, Map<number, SoundCandidate>?] = [];
  for (const [key, e] of albums) {
    let score = 0;
    let size = 1;
    for (const c of e.of.values()) {
      const a = T(c.id).albums.find((x) => x.key === key)!;
      size = a.size;
      score += 1 - 3 * c.off + 0.001 * Math.min(50, a.count);
    }
    // "Bob der Baumeister" on 300 titles says less than "Das Winterfest" on 12.
    score *= 1 + 0.15 * Math.min(1, e.of.size / size);
    if (score > top) {
      top = score;
      best = [key, e.of];
    }
  }
  return best;
}

/** Decides about all files of a folder at once. */
export async function decideSounds(list: SoundList, found: readonly (readonly SoundCandidate[])[]): Promise<SoundAnswer> {
  const titles = new Map<number, ListTitle>();
  for (const c of found.flat()) if (!titles.has(c.id)) titles.set(c.id, await list.title(c.id));
  const T = (id: number) => titles.get(id)!;

  const chosen = found.map((): { c: SoundCandidate; album?: string } | undefined => undefined);
  const names = new Map<string, { name: string; artist?: string }>();
  let album: SoundAnswer['album'];
  // One album after the other: a folder may hold several episodes.
  for (let round = 0; round < 30; round++) {
    const [key, of] = bestAlbum(found, chosen, T);
    if (!key || !of) break;
    const distinct = new Set([...of.values()].map((c) => c.id)).size;
    const clear = [...of.values()].filter((c) => c.off < 0.2).length;
    if (distinct < 3 || (distinct < found.length / 2 && clear < 3)) break;
    const on = [...of.values()].map((c) => T(c.id));
    names.set(key, { name: mostUsed(on.map((t) => t.albums.find((a) => a.key === key)?.name)) ?? '', artist: mostUsed(on.map((t) => t.artist)) });
    if (distinct >= found.length / 2) album ??= names.get(key);
    let taken = 0;
    for (const [file, c] of of) {
      // Something else sounds clearly more alike: this file is not from here.
      if (c.off > SAME || c.off > found[file][0].off + 0.06) continue;
      // The same recording under two titles of the album (somebody's tags were one off): the title most files have.
      const count = (x: SoundCandidate) => T(x.id).albums.find((a) => a.key === key)?.count ?? 0;
      const most = found[file].filter((x) => x.off <= c.off + 0.03 && x.off < 0.12).reduce((a, x) => (count(x) > count(a) ? x : a), c);
      chosen[file] = { c: most, album: key };
      taken++;
    }
    if (!taken) break;
  }

  /** The same recording may be listed twice, once without its title. */
  const named = (c: SoundCandidate, key: string | undefined, file: number): SoundCandidate => {
    if (T(c.id).title) return c;
    return found[file].find((x) => T(x.id).title && x.off <= c.off + 0.03 && x.off < 0.15 && (key ? T(x.id).albums.some((a) => a.key === key) : !T(x.id).series)) ?? c;
  };
  const hit = (c: SoundCandidate, key?: string): SoundHit => ({ id: c.id, title: T(c.id).title, artist: T(c.id).artist, album: key ? names.get(key)?.name : T(c.id).albums[0]?.name, off: c.off, together: !!key });

  const hits = found.map((cs, file) => {
    if (!cs.length) return undefined;
    const mine = chosen[file];
    if (mine) return hit(named(mine.c, mine.album, file), mine.album);
    const first = named(cs[0], undefined, file);
    const { series } = T(first.id);
    // A piece of an audio play alone could be from any episode. With the rest of the folder known it is the series' song.
    const song = series ? knownSong(cs, T) : undefined;
    if (song && (song.off < 0.16 || (song.off < 0.24 && [...names.values()].some((n) => shareWord(n.artist, T(song.id).artist))))) return hit(song);
    if (series && !names.size) return undefined;
    if (first.off >= (names.size ? 0.12 : 0.16)) return undefined;
    const near = cs.filter((c) => c.off < 0.12 && c.off - first.off < 0.05);
    const others = cs.slice(0, 6).filter((c) => c.id !== first.id && c.off - first.off < 0.05);
    if (series) {
      const song = seriesSong(near, T, (artist) => [...names.values()].some((n) => shareWord(n.artist, artist)));
      return song && hit(song);
    } else if (others.some((c) => !sameTitle(T(c.id), T(first.id)))) return undefined;
    return hit(first);
  });
  const choices = found.map((cs) => {
    const seen = new Set<string>();
    return cs
      .filter((c) => c.off < 0.2 && c.off < cs[0].off + 0.08)
      .map((c) => hit(c))
      .filter((h) => {
        const k = `${normalizeForMatch(h.title)}|${h.title ? '' : normalizeForMatch(h.album ?? '')}`;
        return !!(h.title || h.album) && !seen.has(k) && !!seen.add(k);
      })
      .slice(0, 5);
  });
  return { album, hits, choices };
}

/* ------------------------------------------------------------ suggestions */

function pairs(s: string): string[] {
  const t = ` ${normalizeForMatch(s)} `;
  return t.length < 3 ? [] : Array.from({ length: t.length - 1 }, (_, i) => t.slice(i, i + 2));
}

/** How alike two titles are written, 0 to 1 ("Susser Die Glocken" and "Süßer die Glocken": 0.8). */
export function titleLikeness(a: string, b: string): number {
  const x = pairs(a);
  const y = pairs(b);
  if (!x.length || !y.length) return 0;
  const left = new Map<string, number>();
  for (const p of x) left.set(p, (left.get(p) ?? 0) + 1);
  let same = 0;
  for (const p of y) {
    const n = left.get(p) ?? 0;
    if (n) {
      same++;
      left.set(p, n - 1);
    }
  }
  return (2 * same) / (x.length + y.length);
}

/** One line of the list: what a track is called now and what it would be called. */
export interface SoundSuggestion {
  file: string;
  title: string;
  /** Only when it says something new. */
  artist?: string;
  /** The recognised album, for a folder that has no name for it yet. */
  album?: string;
  /** Ticked from the start: the names agree, or there was none. Else somebody has to look. */
  sure: boolean;
}

/** The artist worth taking: none when the track has that one already ("Rolf Zuckowski" and "Rolf Zuckowski und seine Freunde"). */
function newArtist(now: string, theirs: string | undefined): string | undefined {
  if (!theirs || namesNobody(theirs)) return undefined;
  const a = normalizeForMatch(now);
  const b = normalizeForMatch(theirs);
  if (a && !namesNobody(now) && (a === b || ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `))) return undefined;
  return theirs;
}

/** What a hit would change at a track; undefined when title and artist are right already. */
export function suggestionFor(d: Pick<TagDraft, 'artist' | 'tracks'>, file: string, hit: SoundHit, sure = true): SoundSuggestion | undefined {
  const t = d.tracks.find((x) => x.file === file);
  if (!t?.writable) return undefined;
  const now = t.title.value.trim();
  const nameless = !now || !!t.guessed || isNamelessTitle(now);
  // An audio play cut into pieces without names: "Der blinde Hellseher, Teil 4", counted like the folder.
  const title = hit.title || (nameless && hit.album ? `${hit.album}, Teil ${t.number}` : now);
  if (!title) return undefined;
  const artist = newArtist((t.artist ?? d.artist).value, hit.artist);
  if (title === now && !artist) return undefined;
  return { file, title, ...(artist ? { artist } : {}), ...(hit.together && hit.album ? { album: hit.album } : {}), sure: sure && (nameless || titleLikeness(now, title) >= 0.5) };
}

/**
 * Takes the ticked suggestions into the dialog's fields, as if typed: only
 * these files get written. One artist for every track of the folder becomes
 * the folder's, and so does the album when there was none.
 */
export function withSound(d: TagDraft, taken: readonly SoundSuggestion[]): TagDraft {
  const one = taken[0]?.artist;
  const all = !!one && d.tracks.length > 1 && taken.length === d.tracks.length && taken.every((s) => s.artist === one);
  let out = all ? setFolderField(d, 'artist', one) : d;
  const album = taken.find((s) => s.album)?.album;
  if (album && !d.album.value.trim()) out = setFolderField(out, 'album', album);
  for (const s of taken) {
    const i = out.tracks.findIndex((t) => t.file === s.file);
    if (i < 0) continue;
    if (s.title !== out.tracks[i].title.value) out = setTrackField(out, i, 'title', s.title);
    if (s.artist) out = setTrackField(out, i, 'artist', s.artist);
  }
  return out;
}

/* ------------------------------------------------------------ a folder of files */

/** What has been heard so far; kept between two tries, so "Erneut versuchen" goes on where it stopped. */
export interface SoundRun {
  /** One per file; null when it cannot be read. */
  prints: (Fingerprint | null | undefined)[];
  found: SoundCandidate[][];
}

export interface SoundRunOptions {
  signal?: AbortSignal;
  /** Titles of the list to leave out (measuring). */
  without?: ReadonlySet<number>;
  /** File `i` is being listened to now. */
  onFile?: (i: number) => void;
  /** Track list of a shop for the recognised album (lookupAlbumTracks), for titles the list has no name for. */
  tracksOf?: (album: { name: string; artist?: string }) => Promise<readonly { title: string }[] | undefined>;
}

/** So many files are read at once. */
const LANES = 3;

/** Listens to all files, compares them with the list and decides about them together. */
export async function recogniseSounds(list: SoundList, run: SoundRun, count: number, print: (i: number) => Promise<Fingerprint | undefined>, o: SoundRunOptions = {}): Promise<SoundAnswer> {
  let failed = false;
  const jobs: Promise<void>[] = [];
  const one = async (i: number, heard: () => void): Promise<void> => {
    try {
      if (run.found[i]) return;
      if (o.signal?.aborted) throw abortError();
      o.onFile?.(i);
      if (run.prints[i] === undefined) run.prints[i] = (await print(i)) ?? null;
    } finally {
      heard();
    }
    // The first two say which album it is; the others are probably on it as well.
    if (i > 1) await Promise.all(jobs.slice(0, 2));
    if (failed) return;
    const p = run.prints[i];
    const opts = { signal: o.signal, without: o.without };
    const album = p && (await albumSoFar(list, run.found));
    const there = album ? await list.candidatesOn(p, album, opts) : [];
    const known = album ? album.ids[0] : run.found.find((cs) => cs?.[0]?.off < CLEAR)?.[0].id;
    run.found[i] = !p ? [] : there[0]?.off < CLEAR ? there : await list.candidates(p, { ...opts, part: known === undefined ? undefined : await list.part(known) });
  };
  let next = 0;
  // A few files are read at once, and while they are, the others are looked for.
  const lane = async (): Promise<void> => {
    while (next < count && !failed) {
      const i = next++;
      await new Promise<void>((heard) => {
        jobs[i] = one(i, heard);
        jobs[i].catch(() => (failed = true));
      });
    }
  };
  await Promise.all(Array.from({ length: LANES }, lane));
  await Promise.allSettled(jobs);
  await Promise.all(jobs);
  const answer = await decideSounds(list, run.found);
  const { album } = answer;
  if (album?.name && o.tracksOf && answer.hits.some((h) => h?.together && !h.title)) {
    const tracks = await o.tracksOf(album).catch(() => undefined);
    if (o.signal?.aborted) throw abortError();
    if (tracks?.length === count) {
      answer.hits = answer.hits.map((h, i) => (h?.together && !h.title && !isNamelessTitle(tracks[i].title) ? { ...h, title: tracks[i].title } : h));
    }
  }
  return answer;
}
