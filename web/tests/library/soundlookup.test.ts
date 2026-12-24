/**
 * Titles by their sound (src/core/library/soundlookup.ts): stored answers of
 * AcoustID from 22.12.2026, the choice between several hits, the errors, and
 * signing in as the service asks for from 2027.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../../src/core/covers/net';
import {
  lookupSound,
  parseSoundAnswer,
  rankSound,
  requestSoundLink,
  SoundBusyError,
  SoundLinkNeededError,
  soundLinkState,
  SoundRefusedError,
  SoundUnreachableError,
  suggestionFor,
  titleLikeness,
  withSound,
  type SoundHit,
  type SoundOptions,
} from '../../src/core/library/soundlookup';
import { changedFiles, suggestTags } from '../../src/core/library/tagedit';
import { withoutVideoId } from '../../src/core/library/releasename';

const stored = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/library/${name}.json`, import.meta.url), 'utf8')) as unknown;
const print = { fingerprint: 'AQAA', durationSec: 145.21 };

function service(...answers: [number, unknown, Record<string, string>?][]) {
  const seen: { url: string; body: URLSearchParams }[] = [];
  const opts: SoundOptions = {
    keys: { app: 'app' },
    limiter: new RateLimiter(0),
    fetchFn: async (url, init) => {
      seen.push({ url, body: new URLSearchParams(String(init?.body)) });
      const [status, body, headers] = answers[Math.min(seen.length, answers.length) - 1];
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
    },
  };
  return { opts, seen };
}
const refused = (code: number, message: string) => ({ status: 'error', error: { code, message } });
const hit = (title: string, more: Partial<SoundHit> = {}): SoundHit => ({ title, score: 0.98, german: false, curated: true, sources: 5, ...more });

describe('asking AcoustID', () => {
  it('sends the fingerprint and the length, no name', async () => {
    const { opts, seen } = service([200, stored('acoustid-abc-lied')]);
    const hits = await lookupSound(print, opts);
    expect(hits).toEqual([{ title: 'ABC-Lied', artist: 'Bommel und die Bömmelchens', score: expect.closeTo(0.994, 2) as number, durationSec: 145.18, german: false, curated: true, sources: 2 }]);
    expect(seen[0].url).toBe('https://api.acoustid.org/v2/lookup');
    expect([...seen[0].body.keys()].sort()).toEqual(['client', 'duration', 'fingerprint', 'format', 'meta']);
    expect(seen[0].body.get('duration')).toBe('145');
  });

  it('takes the names of other files where MusicBrainz has none, without "Track03"', () => {
    const hits = parseSoundAnswer(stored('acoustid-nur-dateinamen'));
    expect(hits.map((h) => h.title)).toEqual(['Nu zit wellekome', 'Nu zit wellekome (trad)', 'Nu Zijt Wellekome', 'Nu Zijt Wellekome']);
    expect(hits.every((h) => !h.curated)).toBe(true);
    expect(parseSoundAnswer({ status: 'ok', results: [] })).toEqual([]);
    expect(parseSoundAnswer({ status: 'ok', results: [{ id: 'x', score: 1 }] })).toEqual([]);
  });

  it('drops the track number in front of a name from a file, not one MusicBrainz has', () => {
    const titles = (...recordings: unknown[]) => parseSoundAnswer({ status: 'ok', results: [{ score: 1, recordings }] }).map((h) => h.title);
    expect(titles({ title: '01. Wiegenlied' }, { title: '02 - Anninnia' }, { title: '99 Luftballons' }, { title: '1. FC Lied', id: 'x' })).toEqual(['Wiegenlied', 'Anninnia', '99 Luftballons', '1. FC Lied']);
  });

  it('waits after 429 and asks again, then gives up', async () => {
    const busy: [number, unknown, Record<string, string>] = [429, refused(14, 'too_many_requests'), { 'retry-after': '0' }];
    const once = service(busy, [200, stored('acoustid-abc-lied')]);
    expect(await lookupSound(print, once.opts)).toHaveLength(1);
    expect(once.seen).toHaveLength(2);
    const always = service(busy);
    await expect(lookupSound(print, { ...always.opts, retries: 1 })).rejects.toBeInstanceOf(SoundBusyError);
  });

  it('names the addresses when a web filter answers or nobody does', async () => {
    const { opts } = service([200, '<html>Gesperrt</html>']);
    await expect(lookupSound(print, opts)).rejects.toThrow(/api\.acoustid\.org und acoustid\.org/);
    const none = { ...opts, fetchFn: () => Promise.reject(new TypeError('Netzwerkfehler')) };
    await expect(lookupSound(print, none)).rejects.toBeInstanceOf(SoundUnreachableError);
  });

  it('tells a missing sign-in from another refusal', async () => {
    await expect(lookupSound(print, service([400, refused(21, 'user_key_required')]).opts)).rejects.toBeInstanceOf(SoundLinkNeededError);
    await expect(lookupSound(print, service([400, refused(6, 'invalid user API key')]).opts)).rejects.toBeInstanceOf(SoundLinkNeededError);
    await expect(lookupSound(print, service([400, refused(4, 'invalid API key')]).opts)).rejects.toBeInstanceOf(SoundRefusedError);
  });

  it('stops when told to', async () => {
    const c = new AbortController();
    c.abort();
    await expect(lookupSound(print, { ...service([200, {}]).opts, signal: c.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('signing in', () => {
  const link = { code: 'WT14-9E3S', url: 'https://acoustid.org/link?code=WT14-9E3S', expires: '2026-12-01T12:15:00+00:00' };
  it('gets a key and a page, and only opens the page of AcoustID', async () => {
    const got = await requestSoundLink(service([200, { status: 'ok', user: { apikey: 'UzBdV3X80J', link } }]).opts);
    expect(got).toEqual({ userKey: 'UzBdV3X80J', code: link.code, url: link.url, expires: Date.parse(link.expires) });
    const other = service([200, { status: 'ok', user: { apikey: 'x', link: { ...link, url: 'https://acoustid.org.example/link' } } }]);
    await expect(requestSoundLink(other.opts)).rejects.toBeInstanceOf(SoundUnreachableError);
  });
  it('knows when the key works', async () => {
    const state = (s: string) => soundLinkState('k', service([200, { status: 'ok', key: { state: s } }]).opts);
    expect(await state('pending')).toBe('pending');
    expect(await state('approved')).toBe('approved');
    for (const s of ['declined', 'expired', 'revoked', 'unknown']) expect(await state(s)).toBe('gone');
  });
});

describe('choosing a hit', () => {
  it('goes by score, then the present title, then a German release, then the number of files', () => {
    expect(rankSound([hit('Oh Christmas Tree', { score: 0.7, sources: 90 }), hit('O Tannenbaum')], {})[0].title).toBe('O Tannenbaum');
    expect(rankSound([hit('Sweeter the Bells'), hit('Süßer die Glocken nie klingen')], { title: 'Susser Die Glocken Nie Klingen [LM Ov0lXGtU]' })[0].title).toBe('Süßer die Glocken nie klingen');
    expect(rankSound([hit('Silent Night', { sources: 9 }), hit('Stille Nacht', { german: true })], { title: 'Titel 3' })[0].title).toBe('Stille Nacht');
    expect(rankSound([hit('A'), hit('B', { sources: 7 })], {})[0].title).toBe('B');
  });
  it('leaves out weak hits, wrong tags and lengths far off', () => {
    expect(rankSound([hit('A', { score: 0.4 })], {})).toEqual([]);
    expect(rankSound([hit('Falsch', { sources: 1, german: true }), hit('Richtig', { sources: 200 })], {}).map((h) => h.title)).toEqual(['Richtig']);
    expect(rankSound([hit('Lang', { durationSec: 400 }), hit('Passt', { durationSec: 99 })], { durationSec: 98 }).map((h) => h.title)).toEqual(['Passt']);
    expect(rankSound([hit('Gleich', { artist: 'X' }), hit('gleich!', { artist: 'x' })], {})).toHaveLength(1);
  });
  it('sees that spellings are alike', () => {
    expect(titleLikeness('Susser Die Glocken Nie Klingen', 'Süßer die Glocken nie klingen')).toBeGreaterThan(0.8);
    expect(titleLikeness('O Tannenbaum', 'Stille Nacht')).toBeLessThan(0.3);
  });
});

describe('the list of suggestions', () => {
  const source = (n: number, title: string, artist?: string) => ({ file: `00${n}.mp3`, number: n, mp3: true, tags: { title, artist, album: 'Lieder', track: String(n) }, title });
  const draft = () => suggestTags([source(1, 'O Tannenbaum'), source(2, 'Susser Die Glocken Nie Klingen [LM Ov0lXGtU]'), source(3, 'Track 3')], { title: 'Lieder', artist: 'Various Artists' });

  it('ticks what fits the present name or has none, not what contradicts it', () => {
    const d = draft();
    expect(suggestionFor(d, '001.mp3', hit('O Tannenbaum', { artist: 'Wiener Sängerknaben' }))).toEqual({ file: '001.mp3', title: 'O Tannenbaum', artist: 'Wiener Sängerknaben', sure: true });
    expect(suggestionFor(d, '001.mp3', hit('O Tannenbaum'))).toBeUndefined();
    expect(suggestionFor(d, '001.mp3', hit('Stille Nacht'))?.sure).toBe(false);
    expect(suggestionFor(d, '002.mp3', hit('Süßer die Glocken nie klingen', { artist: 'Wiener Sängerknaben' }))).toMatchObject({ artist: 'Wiener Sängerknaben', sure: true });
    expect(suggestionFor(d, '003.mp3', hit('Stille Nacht'))?.sure).toBe(true);
    expect(suggestionFor(d, '003.mp3', hit('Stille Nacht', { score: 0.7 }))?.sure).toBe(false);
  });

  it('changes only the ticked tracks', () => {
    const d = draft();
    const next = withSound(d, [{ file: '002.mp3', title: 'Süßer die Glocken nie klingen', artist: 'Wiener Sängerknaben', sure: true }]);
    expect(next.artist).toBe(d.artist);
    expect(next.tracks[1]).toMatchObject({ title: { value: 'Süßer die Glocken nie klingen', edited: true }, artist: { value: 'Wiener Sängerknaben', edited: true } });
    expect(next.tracks[0]).toBe(d.tracks[0]);
    expect(next.tracks[2]).toBe(d.tracks[2]);
  });

  it('gives the folder the artist all its tracks have', () => {
    const d = draft();
    const next = withSound(d, d.tracks.map((t, i) => ({ file: t.file, title: `Lied ${'abc'[i]}`, artist: 'Rolf Zuckowski', sure: true })));
    expect(next.artist).toEqual({ value: 'Rolf Zuckowski', edited: true });
    expect(next.tracks.every((t) => t.artist === null)).toBe(true);
  });
});

describe('the video id behind a title', () => {
  it('goes, words in brackets stay', () => {
    expect(withoutVideoId('Susser Die Glocken Nie Klingen [LM Ov0lXGtU]')).toBe('Susser Die Glocken Nie Klingen');
    expect(withoutVideoId('Lied [LM_Ov0lXGtU]')).toBe('Lied');
    for (const t of ['Lied [Bonus Track]', 'Lied [Weihnachten]', 'Lied [Radio-Remix]', 'Lied [Teil 2]', '[LM_Ov0lXGtU]']) expect(withoutVideoId(t)).toBe(t);
  });
  it('is a suggestion in the dialog, so saving writes the clean title', () => {
    const tags = { title: 'Lied [LM_Ov0lXGtU]', artist: 'A', album: 'B', track: '1' };
    const d = suggestTags([{ file: '001.mp3', number: 1, mp3: true, tags, title: 'Lied [LM_Ov0lXGtU]' }], { title: 'B', artist: 'A' });
    expect(d.tracks[0].title).toEqual({ value: 'Lied', auto: true });
    expect(changedFiles(d, new Map([['001.mp3', tags]]))[0].tags.title).toBe('Lied');
  });
});
