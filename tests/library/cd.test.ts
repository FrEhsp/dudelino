/** Titles of an audio CD from MusicBrainz (src/core/cd/musicbrainz.ts). */
import { beforeEach, describe, expect, it } from 'vitest';
import { albumsFrom, cdCover, discIdOf, lookupCd } from '../../src/core/cd/musicbrainz';
import { clearAnswers, resetNet } from '../../src/core/covers/net';

const TOC = '1+6+95462+150+15363+32314+46592+63414+80489';
const ID = '49HHV7Eb8UKF3aQiNmu1GR8vKTY-';
const tracks = [
  { no: 1, sec: 60 },
  { no: 2, sec: 200 },
];
const medium = (over: object = {}) => ({ position: 1, discs: [{ id: ID }], tracks: [{ position: 1, title: 'Eins', length: 60_000 }, { position: 2, title: 'Zwei', length: 200_400 }], ...over });
const release = (over: object = {}) => ({ id: 'r1', title: 'Das Album', country: 'US', date: '2001-02-03', 'artist-credit': [{ name: 'Wer', joinphrase: ' & ' }, { name: 'Noch wer' }], media: [medium()], ...over });

beforeEach(() => {
  clearAnswers();
  resetNet();
});

describe('the disc ID', () => {
  it('is the one MusicBrainz gives as its example', async () => {
    expect(await discIdOf(TOC)).toBe(ID);
  });
  it('is not made up from a list that makes no sense', async () => {
    for (const bad of ['', '1+6+95462+150', '1+x+5+150', '1+1+-5+150']) expect(await discIdOf(bad)).toBeNull();
  });
});

describe('the albums of a disc', () => {
  it('names titles, artist, disc and year, and the artist of a title only where it is another one', () => {
    const json = { releases: [release({ media: [{ position: 1, tracks: [{ title: 'x', length: 1 }] }, medium({ position: 2, tracks: [{ position: 1, title: 'Eins', length: 60_000, 'artist-credit': [{ name: 'Gast' }] }, { position: 2, title: 'Zwei', length: 1, 'artist-credit': [{ name: 'Wer', joinphrase: ' & ' }, { name: 'Noch wer' }] }] })] })] };
    expect(albumsFrom(json, ID, tracks)).toEqual([
      { id: 'r1', title: 'Das Album', artist: 'Wer & Noch wer', disc: 2, discs: 2, year: '2001', country: 'US', tracks: [{ title: 'Eins', artist: 'Gast' }, { title: 'Zwei' }], hasCover: false, sure: true },
    ]);
  });

  it('puts German editions first and shows editions with the same titles once, with a cover when one has it', () => {
    const out = albumsFrom({ releases: [release({ id: 'us' }), release({ id: 'de', country: 'DE' }), release({ id: 'pic', country: 'XE', 'cover-art-archive': { front: true } }), release({ id: 'other', title: 'Anderes' })] }, ID, tracks);
    expect(out.map((a) => [a.id, a.title, a.hasCover])).toEqual([['pic', 'Das Album', true], ['other', 'Anderes', false]]);
  });

  it('takes the disc itself before one of the same length, and one of the same length only when every title fits', () => {
    const near = release({ id: 'near', title: 'Andere Auflage', media: [medium({ discs: [] })] });
    expect(albumsFrom({ releases: [near, release()] }, ID, tracks).map((a) => a.id)).toEqual(['r1']);
    expect(albumsFrom({ releases: [near] }, ID, tracks)).toMatchObject([{ id: 'near', sure: false }]);
    const off = (length: number | null) => release({ media: [medium({ discs: [], tracks: [{ title: 'a', length: 60_000 }, { title: 'b', length }] })] });
    expect(albumsFrom({ releases: [off(206_000), off(null)] }, ID, tracks)).toEqual([]);
  });

  it('counts past a data track at the front, and knows no "Various Artists"', () => {
    const m = medium({ tracks: [{ position: 2, title: 'Zwei', length: 1 }, { position: 3, title: 'Drei', length: 1 }] });
    expect(albumsFrom({ releases: [release({ media: [m], 'artist-credit': [{ name: 'Various Artists' }] })] }, ID, [{ no: 2, sec: 5 }, { no: 3, sec: 6 }])[0]).toMatchObject({ tracks: [{ title: 'Zwei' }, { title: 'Drei' }] });
    expect(albumsFrom({ releases: [release({ 'artist-credit': [{ name: 'Various Artists' }] })] }, ID, tracks)[0].artist).toBeUndefined();
  });

  it('survives an answer that is something else', () => {
    for (const j of [null, {}, { releases: 'x' }, { releases: [{}] }, { releases: [{ id: 'a', title: 'b', media: [{}] }] }]) expect(albumsFrom(j, ID, tracks)).toEqual([]);
  });
});

describe('asking', () => {
  const answer = (body: unknown, status = 200) => async (url: string) => (urls.push(url), new Response(JSON.stringify(body), { status }));
  let urls: string[] = [];
  beforeEach(() => (urls = []));

  it('sends the disc ID and the lengths, nothing else', async () => {
    expect(await lookupCd(TOC, tracks, { fetchFn: answer({ releases: [release()] }) })).toHaveLength(1);
    expect(urls).toEqual([`https://musicbrainz.org/ws/2/discid/${ID}?toc=${TOC}&cdstubs=no&inc=recordings+artist-credits&fmt=json`]);
  });

  it('takes "not found" for an answer, and other refusals for none', async () => {
    expect(await lookupCd(TOC, tracks, { fetchFn: answer({ error: 'Not Found' }, 404) })).toEqual([]);
    await expect(lookupCd(TOC, tracks, { fetchFn: answer({}, 400) })).rejects.toThrow();
  });

  it('takes a cover only when it is a picture', async () => {
    const album = { ...albumsFrom({ releases: [release({ 'cover-art-archive': { front: true } })] }, ID, tracks)[0] };
    const jpeg = new Uint8Array([0xff, 0xd8, 1, 2]);
    expect(await cdCover(album, { fetchFn: async () => new Response(jpeg) })).toEqual(jpeg);
    expect(await cdCover(album, { fetchFn: async () => new Response('<html>') })).toBeUndefined();
    expect(await cdCover(album, { fetchFn: async () => new Response('', { status: 404 }) })).toBeUndefined();
  });
});
