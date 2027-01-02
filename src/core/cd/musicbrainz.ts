/**
 * Titles for an audio CD from MusicBrainz, found by its table of contents:
 * the disc ID (a hash of where its tracks begin) names the exact pressing;
 * without a hit MusicBrainz compares the lengths, and only lists that fit
 * are taken. No DOM; the requests go through the polite queue (covers/net).
 */
import { HttpError, politeFetch, serviceJson } from '../covers/net';
import type { FetchLike } from '../stickers/image';

/** An album the disc belongs to. */
export interface CdAlbum {
  /** MusicBrainz' id of the edition. */
  id: string;
  title: string;
  artist?: string;
  /** Which disc of how many. */
  disc: number;
  discs: number;
  year?: string;
  country?: string;
  /** In the order of the disc's sound tracks. `artist` only when it is not the album's. */
  tracks: { title: string; artist?: string }[];
  hasCover: boolean;
  /** This very pressing. Otherwise only the lengths fit: another edition, or another CD altogether. */
  sure: boolean;
}

/** `toc`: "1+6+95462+150+15363+…", first and last track, end, starts (see src-tauri/src/cd.rs). */
function tocNumbers(toc: string): number[] | null {
  const n = toc.split('+').map(Number);
  return n.length >= 4 && n.every((x) => Number.isInteger(x) && x >= 0) && n.length === n[1] - n[0] + 4 && n[1] <= 99 ? n : null;
}

/** MusicBrainz' disc ID: SHA-1 over first, last, end and 99 starts in hexadecimal, in a base64 of its own. */
export async function discIdOf(toc: string): Promise<string | null> {
  const n = tocNumbers(toc);
  if (!n) return null;
  const hex = (v: number, digits: number) => v.toString(16).toUpperCase().padStart(digits, '0');
  const at = Array.from({ length: 100 }, () => 0);
  at[0] = n[2];
  n.slice(3).forEach((v, i) => (at[n[0] + i] = v));
  const text = hex(n[0], 2) + hex(n[1], 2) + at.map((v) => hex(v, 8)).join('');
  return sha1Base64(text).replace(/\+/g, '.').replace(/\//g, '_').replace(/=/g, '-');
}

/** SHA-1 of ASCII text. By hand: crypto.subtle is missing in GJS and on pages without HTTPS. */
function sha1Base64(text: string): string {
  const len = text.length;
  const words = new Uint32Array((((len + 8) >> 6) + 1) * 16);
  for (let i = 0; i < len; i++) words[i >> 2] |= text.charCodeAt(i) << (24 - (i & 3) * 8);
  words[len >> 2] |= 0x80 << (24 - (len & 3) * 8);
  words[words.length - 1] = len * 8;
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Uint32Array(80);
  const rol = (v: number, n: number) => (v << n) | (v >>> (32 - n));
  for (let p = 0; p < words.length; p += 16) {
    for (let i = 0; i < 80; i++) w[i] = i < 16 ? words[p + i] : rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i++) {
      const [f, k] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6];
      const t = (rol(a, 5) + f + e + k + w[i]) | 0;
      e = d; d = c; c = rol(b, 30); b = a; a = t;
    }
    [a, b, c, d, e].forEach((v, i) => (h[i] = (h[i] + v) | 0));
  }
  return btoa(String.fromCharCode(...h.flatMap((v) => [24, 16, 8, 0].map((s) => (v >>> s) & 255))));
}

interface MbCredit { name?: string; joinphrase?: string }
interface MbTrack { position?: number; title?: string; length?: number | null; 'artist-credit'?: MbCredit[] }
interface MbMedium { position?: number; title?: string; 'track-count'?: number; format?: string; discs?: { id?: string }[]; tracks?: MbTrack[] }
interface MbRelease {
  id?: string;
  title?: string;
  date?: string;
  country?: string;
  'artist-credit'?: MbCredit[];
  'cover-art-archive'?: { front?: boolean };
  media?: MbMedium[];
}

const creditOf = (c: MbCredit[] | undefined): string | undefined => {
  const name = (c ?? []).map((x) => `${x.name ?? ''}${x.joinphrase ?? ''}`).join('').trim();
  return name && !/^(various artists|\[(unknown|no artist|anonymous)\])$/i.test(name) ? name : undefined;
};

/** German, Austrian and Swiss editions first, then those of several countries. */
const COUNTRIES = ['DE', 'AT', 'CH', 'XE', 'XW'];
const countryRank = (c: string | undefined) => (c && COUNTRIES.includes(c) ? COUNTRIES.indexOf(c) : COUNTRIES.length);

export interface CdTrackLength {
  no: number;
  sec: number;
}

/** Two pressings of one album: a title is as long on both, give or take the pause behind it. An unknown length proves nothing. */
const sameLength = (sec: number, ms: number | null | undefined) => !!ms && Math.abs(sec - ms / 1000) <= Math.min(2.5, sec * 0.05);

/** The albums of an answer that fit the disc, the likeliest first. */
export function albumsFrom(json: unknown, discId: string, tracks: readonly CdTrackLength[]): CdAlbum[] {
  const releases = (json as { releases?: MbRelease[] } | null)?.releases;
  if (!Array.isArray(releases)) return [];
  const found: { album: CdAlbum; exact: boolean; rank: number; at: number }[] = [];
  releases.forEach((r, at) => {
    if (!r.id || !r.title) return;
    const media = (r.media ?? []).filter((m) => m.tracks?.length);
    /** The medium's entries of the disc's sound tracks: by number, a CD may begin with a data track. */
    const rows = (m: MbMedium) => {
      const byNo = new Map(m.tracks!.map((t, i) => [t.position ?? i + 1, t]));
      const own = tracks.map((t) => byNo.get(t.no));
      const all = own.every(Boolean) ? own : m.tracks!.length === tracks.length ? m.tracks! : null;
      return all as MbTrack[] | null;
    };
    const exact = media.find((m) => m.discs?.some((d) => d.id === discId) && rows(m));
    const medium =
      exact ??
      media.find((m) => {
        const t = m.tracks!.length === tracks.length ? rows(m) : null;
        return !!t && t.every((x, i) => sameLength(tracks[i].sec, x.length));
      });
    if (!medium) return;
    const artist = creditOf(r['artist-credit']);
    found.push({
      exact: !!exact,
      rank: countryRank(r.country),
      at,
      album: {
        id: r.id,
        title: r.title,
        ...(artist ? { artist } : {}),
        disc: medium.position ?? 1,
        discs: Math.max(r.media?.length ?? 1, medium.position ?? 1),
        ...(r.date?.slice(0, 4) ? { year: r.date.slice(0, 4) } : {}),
        ...(r.country ? { country: r.country } : {}),
        tracks: rows(medium)!.map((t) => {
          const own = creditOf(t['artist-credit']);
          return { title: t.title?.trim() ?? '', ...(own && own !== artist ? { artist: own } : {}) };
        }),
        hasCover: !!r['cover-art-archive']?.front,
        sure: !!exact,
      },
    });
  });
  found.sort((a, b) => Number(b.exact) - Number(a.exact) || a.rank - b.rank || Number(b.album.hasCover) - Number(a.album.hasCover) || a.at - b.at);
  const sure = found.some((f) => f.exact) ? found.filter((f) => f.exact) : found;
  // Editions that only differ in country or year are one choice; the first with a cover lends it.
  const out = new Map<string, CdAlbum>();
  for (const { album } of sure) {
    const key = [album.title, album.artist, album.disc, ...album.tracks.map((t) => t.title)].join('\n').toLowerCase();
    const had = out.get(key);
    if (!had) out.set(key, album);
    else if (!had.hasCover && album.hasCover) out.set(key, { ...had, id: album.id, hasCover: true });
  }
  return [...out.values()].slice(0, 8);
}

/** The albums a disc may be. Empty when MusicBrainz does not know it; rejects when it cannot be asked. */
export async function lookupCd(toc: string, tracks: readonly CdTrackLength[], opts: { fetchFn: FetchLike; signal?: AbortSignal }): Promise<CdAlbum[]> {
  const id = await discIdOf(toc);
  if (!id) return [];
  const url = `https://musicbrainz.org/ws/2/discid/${id}?toc=${toc}&cdstubs=no&inc=recordings+artist-credits&fmt=json`;
  try {
    return albumsFrom(await serviceJson('musicbrainz', url, opts), id, tracks);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return [];
    throw e;
  }
}

/** The front cover of the edition, as JPEG of about 500 pixels; undefined when there is none or it cannot be loaded. */
export async function cdCover(album: CdAlbum, opts: { fetchFn: FetchLike; signal?: AbortSignal }): Promise<Uint8Array | undefined> {
  if (!album.hasCover) return undefined;
  try {
    const res = await politeFetch('coverartarchive', `https://coverartarchive.org/release/${album.id}/front-500`, { retries: 1, ...opts });
    const data = new Uint8Array(await res.arrayBuffer());
    const picture = (data[0] === 0xff && data[1] === 0xd8) || (data[0] === 0x89 && data[1] === 0x50);
    return picture ? data : undefined;
  } catch {
    return undefined;
  }
}
