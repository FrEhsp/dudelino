import { describe, expect, it } from 'vitest';
import { emptyState } from '../../src/core/sources/collect';
import { listenUrl, withListen } from '../../src/core/sources/listen';
import { listenAllowed, listenOf } from '../../src/core/sources/providers';
import type { Net } from '../../src/core/sources/net';
import type { SourceCatalog, SourceIndex } from '../../src/core/sources/types';
import { parseIndex } from '../../src/core/sources/validate';

const HOST = 'https://ndr-podcast.ard-mcdn.de/';
const item = (title: string, file: string, duration?: string) => ({ title, duration, enclosure: { url: file } });
const ARD = { kind: 'private-use' as const, holder: 'NDR', termsUrl: 'https://www.ardsounds.de/nutzungsbedingungen/' };

describe('listenUrl', () => {
  it('finds a title behind counters, age lines and spaces of the feed', () => {
    expect(listenUrl('Verzockt', 1500, [item(' Verzockt (5/26)', 'a', '00:24:38')])).toBe('a');
    expect(listenUrl('Anton taucht ab', 3000, [item('Anton taucht ab | Freundschaftsgeschichte für Kinder ab 8 Jahren', 'a', '00:50:24')])).toBe('a');
  });
  it('keeps the parts of a story apart', () => {
    const feed = [item('Oma verbuddeln (2/2) | ab 8', 'zwei', '00:53:06'), item('Oma verbuddeln (1/2) | ab 8', 'eins', '00:53:22')];
    expect(listenUrl('Oma verbuddeln (1/2)', 3180, feed)).toBe('eins');
    expect(listenUrl('Oma verbuddeln', 3180, feed)).toBeUndefined();
  });
  it('takes the whole story, not its first part, by length', () => {
    const feed = [item('Wolle will weiter | Die komplette Hörgeschichte!', 'ganz', '01:00:07'), item('Wolle will weiter (1/7)', 'teil', '00:09:43')];
    expect(listenUrl('Wolle will weiter', 3600, feed)).toBe('ganz');
    expect(listenUrl('Wolle will weiter', 583, feed)).toBe('teil');
  });
  it('gives nothing for another title', () => {
    expect(listenUrl('Blackout', undefined, [item('Blackout im Hafen', 'a')])).toBeUndefined();
  });
});

const entry = { id: 'pk', type: 'link', title: 'PK', publisher: 'NDR', categories: ['hoerspiel'], ages: { min: 8, source: 'editor' }, language: 'de', rights: ARD, delivery: 'browser', editPolicy: 'unchanged', pageUrl: 'https://www.ardsounds.de/sendung/x/', checkedAt: '2026-12-30T00:00:00.000Z',
  items: [{ key: 'pk/1', title: 'Verzockt', category: 'hoerspiel', files: [], pageUrl: 'https://www.ardsounds.de/episode/urn:ard:episode:1/' }] };
const index = { format: 1, generatedAt: '2026-12-30T00:00:00.000Z', staleAfter: '2027-01-30T00:00:00.000Z', entries: [entry], blocked: [] } as unknown as SourceIndex;
const catalog = { entries: [{ id: 'pk', type: 'link', listenFeed: 'https://www.ndr.de/f.xml' }] } as unknown as SourceCatalog;
const xml = (url: string) => `<rss><channel><title>x</title><item><title>Verzockt (5/26)</title><enclosure url="${url}" type="audio/mpeg"/></item></channel></rss>`;

describe('withListen', () => {
  it('reads the feed once a week, keeps the address when it fails, and survives the app reader', async () => {
    let asked = 0;
    let answer: string | Error = xml(HOST + 'a.mp3');
    const net = { text: async () => { asked++; if (answer instanceof Error) throw answer; return answer; } } as unknown as Net;
    const state = emptyState();
    const day = (n: number) => new Date(Date.UTC(2026, 11, 30) + n * 86_400_000);
    const first = await withListen(index, catalog, { net, state, now: day(0) });
    expect(first.entries[0].items[0].listen).toBe(HOST + 'a.mp3');
    const read = parseIndex(first);
    expect(read && read !== 'needs-update' && read.index.entries[0].items[0].listen).toBe(HOST + 'a.mp3');
    await withListen(index, catalog, { net, state, now: day(1) });
    expect(asked).toBe(1);
    answer = new Error('weg');
    expect((await withListen(index, catalog, { net, state, now: day(9) })).entries[0].items[0].listen).toBe(HOST + 'a.mp3');
    expect((await withListen(index, catalog, { net, state: emptyState(), previous: first, now: day(9) })).entries[0].items[0].listen).toBe(HOST + 'a.mp3');
    expect(asked).toBe(3);
  });
  it('leaves out files on other hosts', async () => {
    const net = { text: async () => xml('https://example.org/a.mp3') } as unknown as Net;
    expect((await withListen(index, catalog, { net, state: emptyState(), now: new Date() })).entries[0].items[0].listen).toBeUndefined();
    expect(listenAllowed(ARD, 'http://ndr-podcast.ard-mcdn.de/a.mp3')).toBe(false);
    expect(listenOf({ rights: ARD }, { files: [], listen: 'https://example.org/a.mp3' })).toBeUndefined();
  });
});
