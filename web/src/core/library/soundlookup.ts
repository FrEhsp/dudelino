/**
 * Titles recognised by their sound (Frank 20.12.2026: „Er erkennt Lieder
 * irgendwie nicht nach deren Klang“): a Chromaprint fingerprint of the file
 * goes to AcoustID (acoustid.org), which answers with the recordings of
 * MusicBrainz that sound the same, or with the names other people's files
 * had. Only the fingerprint and the length are sent, no name, no sound.
 *
 * Rules of the service (https://acoustid.org/webservice, read 22.12.2026):
 * free for non-commercial use, about three requests a second, wait after a
 * 429, and two keys: the application's (one for all, shipped with it) and,
 * from 1 January 2027, one of the person asking. That one is made by
 * requestSoundLink: the person opens a link, signs in, and the key works.
 *
 * No DOM and no process here: the fingerprint comes from the platform.
 */
import { abortError, retryDelay, ServiceGate, sleepMs, withTimeout, type Limiter } from '../covers/net';
import { isAbortError, type FetchLike } from '../stickers/image';
import { normalizeForMatch } from '../stickers/coversearch';
import { setFolderField, setTrackField, type TagDraft } from './tagedit';
import { isNamelessTitle, stripDownloaderNoise } from './tidy';
import { withoutVideoId } from './releasename';

/**
 * Dudelino's key at AcoustID (registered by Frank, 24.12.2026). No secret: the
 * service asks to ship it with the application. The one that must never stand
 * in the code is a person's own key. Empty: nothing of this shows.
 */
export const ACOUSTID_APP_KEY: string = 'M1or8owQKT';

export const ACOUSTID_API = 'https://api.acoustid.org/v2';
/** What a web filter must let through: the questions, and the page to sign in on. */
export const ACOUSTID_HOSTS = ['api.acoustid.org', 'acoustid.org'] as const;

export interface Fingerprint {
  fingerprint: string;
  /** Length of the whole file in seconds. */
  durationSec: number;
}

export interface SoundKeys {
  app: string;
  /** The person's own key, once linked. */
  user?: string;
}

export interface SoundOptions {
  keys: SoundKeys;
  fetchFn: FetchLike;
  signal?: AbortSignal;
  /** Another address (tests). */
  api?: string;
  /** Turns; the app's one queue unless given. */
  limiter?: Limiter;
  timeoutMs?: number;
  /** How often a busy answer is asked again, default 3. */
  retries?: number;
}

/** AcoustID did not answer, or something else answered in its place (a web filter's page). */
export class SoundUnreachableError extends Error {
  constructor() {
    super(`AcoustID antwortet nicht. Ein Webfilter muss ${ACOUSTID_HOSTS.join(' und ')} durchlassen.`);
    this.name = 'SoundUnreachableError';
  }
}

/** AcoustID is busy, also after waiting. */
export class SoundBusyError extends Error {
  constructor() {
    super('AcoustID ist gerade überlastet. In ein paar Minuten noch einmal versuchen.');
    this.name = 'SoundBusyError';
  }
}

/** AcoustID wants to know who asks: no key of the person yet (from 2027), or one that does not work any more. */
export class SoundLinkNeededError extends Error {
  constructor() {
    super('AcoustID braucht eine Anmeldung.');
    this.name = 'SoundLinkNeededError';
  }
}

/** Any other refusal, in the service's words. */
export class SoundRefusedError extends Error {
  constructor(
    readonly code: number | undefined,
    detail: string,
  ) {
    super(code === 4 ? 'AcoustID nimmt den Schlüssel dieser App nicht mehr an.' : `AcoustID hat die Anfrage abgelehnt (${detail}).`);
    this.name = 'SoundRefusedError';
  }
}

/** Three a second at most: one each 350 ms. */
const gate = new ServiceGate(350);

/** A POST to AcoustID, in turn and again after a busy answer. The keys go into the body, where no log keeps them. */
async function ask(path: string, params: Record<string, string>, opts: SoundOptions): Promise<Record<string, unknown>> {
  const body = new URLSearchParams({ format: 'json', client: opts.keys.app, ...params }).toString();
  for (let attempt = 0; ; attempt++) {
    await (opts.limiter ?? gate).wait(opts.signal);
    let res: Response;
    let json: unknown;
    try {
      [res, json] = await withTimeout(opts.signal, opts.timeoutMs ?? 15_000, async (signal) => {
        const r = await opts.fetchFn(`${opts.api ?? ACOUSTID_API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal });
        return [r, await r.json().catch((e: unknown) => (isAbortError(e) ? Promise.reject(e) : undefined))] as [Response, unknown];
      });
    } catch (e) {
      if (opts.signal?.aborted) throw abortError();
      throw new SoundUnreachableError();
    }
    if (res.status === 429 || res.status === 503) {
      if (attempt >= (opts.retries ?? 3)) throw new SoundBusyError();
      const ms = retryDelay(res, attempt);
      if (opts.limiter) await sleepMs(ms, opts.signal);
      else gate.holdOff(ms);
      continue;
    }
    const answer = json as { status?: string; error?: { code?: number; message?: string } } | undefined;
    if (!answer || typeof answer !== 'object' || (answer.status !== 'ok' && answer.status !== 'error')) throw new SoundUnreachableError();
    if (answer.status === 'ok') return answer as Record<string, unknown>;
    const code = answer.error?.code;
    // 21 user_key_required (from 2027), 6 a user key that does not exist (any more).
    if (code === 21 || code === 6) throw new SoundLinkNeededError();
    throw new SoundRefusedError(code, answer.error?.message ?? `HTTP ${res.status}`);
  }
}

/* ------------------------------------------------------------ asking */

/** A recording that sounds like the file. */
export interface SoundHit {
  title: string;
  artist?: string;
  /** How sure the service is that it is the same sound, 0 to 1. */
  score: number;
  durationSec?: number;
  /** Released in a German-speaking country. */
  german: boolean;
  /** From MusicBrainz; else from the tags of other people's files. */
  curated: boolean;
  /** How many files stand behind it: AcoustID's count, or how many names agree. */
  sources: number;
}

/** What the service knows that sounds like the fingerprint; empty when it knows nothing. */
export async function lookupSound(f: Fingerprint, opts: SoundOptions): Promise<SoundHit[]> {
  const json = await ask(
    '/lookup',
    {
      ...(opts.keys.user ? { user: opts.keys.user } : {}),
      // usermeta: names from other people's files, where MusicBrainz has no recording for the sound.
      meta: 'recordings releases usermeta sources compress',
      duration: String(Math.max(1, Math.round(f.durationSec))),
      fingerprint: f.fingerprint,
    },
    opts,
  );
  return parseSoundAnswer(json);
}

interface RawRecording {
  id?: string;
  title?: string;
  duration?: number;
  sources?: number;
  artists?: (string | { name?: string; joinphrase?: string })[];
  releases?: { country?: string; releaseevents?: { country?: string }[] }[];
}

const GERMAN = new Set(['DE', 'AT', 'CH']);
const NOBODY = /^(?:unknown(?: artist)?|unbekannt(?:er interpret)?|various(?: artists)?|verschiedene(?: interpreten)?|artist|interpret)$/i;

function artistOf(raw: RawRecording['artists']): string | undefined {
  let out = '';
  (raw ?? []).forEach((a, i, all) => {
    const name = typeof a === 'string' ? a : (a?.name ?? '');
    const join = typeof a === 'string' ? undefined : a?.joinphrase;
    out += name + (i < all.length - 1 ? (join ?? ', ') : '');
  });
  const t = stripDownloaderNoise(out);
  return t && !NOBODY.test(t) ? t : undefined;
}

/** The answer of /v2/lookup as hits, without "Track03" by "Unknown Artist". */
export function parseSoundAnswer(json: unknown): SoundHit[] {
  const results = (json as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const out: SoundHit[] = [];
  for (const r of results as { score?: number; recordings?: RawRecording[] }[]) {
    if (!Array.isArray(r?.recordings)) continue;
    const hits: SoundHit[] = [];
    for (const rec of r.recordings) {
      // "Stille Nacht: Stille Nacht" is one name twice (work and part).
      const curated = typeof rec?.id === 'string';
      let title = withoutVideoId(stripDownloaderNoise(typeof rec?.title === 'string' ? rec.title : '')).replace(/^(.{3,}?)\s*:\s*\1$/i, '$1');
      // Names from files often begin with the track number: "01. Wiegenlied".
      if (!curated) title = title.replace(/^\d{1,2}\s*[.)_-]\s+(?=\S)/, '');
      if (isNamelessTitle(title) || /^(?:unknown title|unbekannt(?:er titel)?)$/i.test(title)) continue;
      hits.push({
        title,
        artist: artistOf(rec.artists),
        score: typeof r.score === 'number' ? r.score : 0,
        durationSec: typeof rec.duration === 'number' ? rec.duration : undefined,
        german: (rec.releases ?? []).some((x) => [x.country, ...(x.releaseevents ?? []).map((e) => e?.country)].some((c) => !!c && GERMAN.has(c))),
        curated,
        sources: typeof rec.sources === 'number' ? rec.sources : 1,
      });
    }
    // Names from files count once each: how many say the same.
    for (const h of hits) if (!h.curated) h.sources = hits.filter((x) => normalizeForMatch(x.title) === normalizeForMatch(h.title)).length;
    out.push(...hits);
  }
  return out;
}

/* ------------------------------------------------------------ choosing */

/** Below this the sound is only similar: another version, or something else. */
const MIN_SCORE = 0.6;
/** From here on it is the same sound for sure. */
const SURE_SCORE = 0.8;
/** Another recording of the same sound is listed with a length this far off by mistake. */
const FAR_OFF_SEC = 20;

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

/**
 * The hits worth offering, best first: the highest score (within five
 * hundredths is the same), then the title most like the one the file has
 * now, then a German release, then what most files say. A name only few files
 * of a sound carry is a wrong tag and left out. Each title and artist once.
 */
export function rankSound(hits: readonly SoundHit[], now: { title?: string; durationSec?: number }): SoundHit[] {
  let list = hits.filter((h) => h.score >= MIN_SCORE);
  const near = list.filter((h) => h.durationSec === undefined || now.durationSec === undefined || Math.abs(h.durationSec - now.durationSec) <= FAR_OFF_SEC);
  if (near.length) list = near;
  const top = Math.max(0, ...list.filter((h) => h.curated).map((h) => h.sources));
  list = list.filter((h) => !h.curated || h.sources * 20 >= top);
  const title = now.title && !isNamelessTitle(now.title) ? withoutVideoId(now.title) : '';
  const rank = list.map((h) => ({ h, score: Math.round(h.score * 20), like: title ? Math.round(titleLikeness(title, h.title) * 5) : 0 }));
  rank.sort(
    (a, b) =>
      b.score - a.score || b.like - a.like || Number(b.h.curated) - Number(a.h.curated) || Number(b.h.german) - Number(a.h.german) || b.h.sources - a.h.sources || a.h.title.length - b.h.title.length,
  );
  const seen = new Set<string>();
  return rank
    .map((r) => r.h)
    .filter((h) => {
      const key = `${normalizeForMatch(h.title)}|${normalizeForMatch(h.artist ?? '')}`;
      return !seen.has(key) && !!seen.add(key);
    });
}

/* ------------------------------------------------------------ suggestions */

/** One line of the list: what a track is called now and what it would be called. */
export interface SoundSuggestion {
  file: string;
  title: string;
  /** Only when it says something new. */
  artist?: string;
  /** Ticked from the start: the names agree, or there was none. Else somebody has to look. */
  sure: boolean;
}

/** The artist worth taking: none when the track has that one already ("Rolf Zuckowski" and "Rolf Zuckowski und seine Freunde"). */
function newArtist(now: string, theirs: string | undefined): string | undefined {
  if (!theirs) return undefined;
  const a = normalizeForMatch(now);
  const b = normalizeForMatch(theirs);
  if (a && !NOBODY.test(now.trim()) && (a === b || ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `))) return undefined;
  return theirs;
}

/** What a hit would change at a track; undefined when title and artist are right already. */
export function suggestionFor(d: TagDraft, file: string, hit: SoundHit): SoundSuggestion | undefined {
  const t = d.tracks.find((x) => x.file === file);
  if (!t?.writable) return undefined;
  const title = t.title.value.trim();
  const artist = newArtist((t.artist ?? d.artist).value, hit.artist);
  if (hit.title === title && !artist) return undefined;
  const nameless = !title || !!t.guessed || isNamelessTitle(title);
  return { file, title: hit.title, ...(artist ? { artist } : {}), sure: hit.score >= SURE_SCORE && (nameless || titleLikeness(title, hit.title) >= 0.5) };
}

/**
 * Takes the ticked suggestions into the dialog's fields, as if typed: only
 * these files get written. One artist for every track of the folder becomes
 * the folder's.
 */
export function withSound(d: TagDraft, taken: readonly SoundSuggestion[]): TagDraft {
  const one = taken[0]?.artist;
  const all = !!one && d.tracks.length > 1 && taken.length === d.tracks.length && taken.every((s) => s.artist === one);
  let out = all ? setFolderField(d, 'artist', one) : d;
  for (const s of taken) {
    const i = out.tracks.findIndex((t) => t.file === s.file);
    if (i < 0) continue;
    if (s.title !== out.tracks[i].title.value) out = setTrackField(out, i, 'title', s.title);
    if (s.artist) out = setTrackField(out, i, 'artist', s.artist);
  }
  return out;
}

/* ------------------------------------------------------------ signing in */

/** A link to sign in with, and the key that works once somebody did. */
export interface SoundLink {
  userKey: string;
  code: string;
  url: string;
  /** Milliseconds since 1970. */
  expires: number;
}

/** Asks AcoustID for a key of the person's own and the page to allow it on. */
export async function requestSoundLink(opts: SoundOptions): Promise<SoundLink> {
  const json = (await ask('/user/request_link', {}, opts)) as { user?: { apikey?: string; link?: { code?: string; url?: string; expires?: string } } };
  const { apikey, link } = json.user ?? {};
  // Only AcoustID's own page is opened, whatever the answer says.
  if (!apikey || !link?.code || !/^https:\/\/acoustid\.org\//.test(link.url ?? '')) throw new SoundUnreachableError();
  const expires = Date.parse(link.expires ?? '');
  return { userKey: apikey, code: link.code, url: link.url!, expires: Number.isFinite(expires) ? expires : Date.now() + 10 * 60_000 };
}

export type SoundLinkState = 'pending' | 'approved' | 'gone';

/** Whether the person allowed the key by now; 'gone' when it was declined, ran out or was taken back. */
export async function soundLinkState(userKey: string, opts: SoundOptions): Promise<SoundLinkState> {
  const json = (await ask('/user/link_status', { user: userKey }, opts)) as { key?: { state?: string } };
  const state = json.key?.state;
  return state === 'approved' || state === 'pending' ? state : 'gone';
}
