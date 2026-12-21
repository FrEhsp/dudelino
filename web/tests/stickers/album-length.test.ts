import { describe, expect, it } from 'vitest';
import { albumLength } from '../../src/core/stickers/coversearch';

const antwort = (body: unknown, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);

describe('albumLength (cover found without SD card brings its length)', () => {
  it('counts the songs of an iTunes album and adds their times', async () => {
    const urls: string[] = [];
    const r = await albumLength({ id: 'itunes:123', source: 'itunes' }, {
      fetchFn: (url) => { urls.push(url); return antwort({ results: [{ wrapperType: 'collection' }, { wrapperType: 'track', trackTimeMillis: 60000 }, { wrapperType: 'track', trackTimeMillis: 150000 }] }); },
    });
    expect(urls[0]).toContain('lookup?id=123&entity=song');
    expect(r).toEqual({ tracks: 2, durationSec: 210 });
  });
  it('reads tracks and duration of a Deezer album', async () => {
    const r = await albumLength({ id: 'deezer:302127', source: 'deezer' }, { fetchFn: () => antwort({ nb_tracks: 12, duration: 3900 }) });
    expect(r).toEqual({ tracks: 12, durationSec: 3900 });
  });
  it('says nothing for MusicBrainz, a failed request or a broken id', async () => {
    expect(await albumLength({ id: 'musicbrainz:abc', source: 'musicbrainz' }, { fetchFn: () => antwort({}) })).toBeUndefined();
    expect(await albumLength({ id: 'deezer:1', source: 'deezer' }, { fetchFn: () => antwort({}, false) })).toBeUndefined();
    expect(await albumLength({ id: 'itunes:1', source: 'itunes' }, { fetchFn: () => Promise.reject(new Error('net')) })).toBeUndefined();
  });
});
