import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { deliveryOf, directFirst, directPicksFirst, goesOf, isPageFile, needsSigns, ownPageOf, setOwnLoading, withPageFile, withoutTwins, withPodcastFiles } from '../../src/features/sources/labels';
import { recommendations, search, type Hit } from '../../src/core/sources/filter';
import { ardEpisodePage } from '../../src/core/sources/pages';
import type { SourceIndex } from '../../src/core/sources/types';

const shipped = JSON.parse(readFileSync(new URL('../../sources/snapshot/index-v1.json', import.meta.url), 'utf8')) as SourceIndex;
const direct = (ix: SourceIndex, id?: string) => ix.entries.filter((e) => !id || e.id === id).flatMap((e) => e.items.filter((it) => deliveryOf(e, it) === 'direct'));

afterEach(() => setOwnLoading(() => false));

describe('podcast files as files to add', () => {
  it('web app: only broadcasters whose server lets a page load the file', () => {
    const ix = withPodcastFiles(shipped);
    expect(direct(ix, 'ndr-pfefferkoerner').length).toBeGreaterThan(5);
    expect(direct(ix, 'kakadu-kinderhoerspiel').length).toBeGreaterThan(20);
    // Files the episode pages of ARD Sounds release, on servers that let a page load them.
    for (const id of ['ard-hoerspielklassiker', 'hr-mucks-wuestenfuchs', 'br-das-geheimnis']) expect(direct(ix, id).length, id).toBeGreaterThan(3);
    for (const id of ['ohrka', 'srf-kids-hoerspiele']) expect(direct(ix, id), id).toEqual([]);
    // Then the signs say which titles go.
    expect(needsSigns(ix)).toBe(true);
  });

  it('desktop app: every podcast file, OHRKA and SRF: everything in the list plays and loads', () => {
    setOwnLoading(() => true);
    const ix = withPodcastFiles(shipped);
    for (const e of ix.entries) for (const it of e.items) expect(deliveryOf(e, it), it.key).toBe('direct');
    expect(needsSigns(ix)).toBe(false);
    for (const e of ix.entries) expect(goesOf(e, e.items), e.id).toMatchObject({ play: true, load: true });
    expect(direct(ix).length).toBeGreaterThan(210);
    for (const it of direct(ix)) expect(it.files[0].name, it.key).toMatch(/^[^?/]+\.mp3$/);
  });

  it('titles the publisher keeps back are not shown, but stay in the list for the day it releases them', () => {
    const kept = shipped.entries.flatMap((e) => e.items.filter((it) => it.noSave && !it.listen));
    expect(kept.length).toBeGreaterThan(0);
    const shown = withPodcastFiles(shipped).entries;
    for (const it of kept) expect(shown.some((e) => e.items.some((x) => x.key === it.key)), it.key).toBe(false);
    expect(shown.every((e) => e.items.length > 0)).toBe(true);
    const e = shipped.entries.find((x) => x.items.some((it) => it.noSave))!;
    const open = { ...shipped, entries: [{ ...e, items: e.items.map(({ noSave: _n, ...it }) => ({ ...it, listen: 'https://wdrmedien-a.akamaihd.net/x/a.mp3' })) }] };
    expect(withPodcastFiles(open).entries[0].items).toHaveLength(e.items.length);
  });

  it('gives back the same list when nothing changes', () => {
    const ix = withPodcastFiles(shipped);
    expect(withPodcastFiles(ix)).toBe(ix);
  });
});

describe('what loads directly stands first', () => {
  // The web app: on the computer everything loads, there is nothing to sort.
  const ix = () => {
    return withPodcastFiles(shipped);
  };
  const share = (h: Hit) => h.items.filter((it) => deliveryOf(h.entry, it) === 'direct').length / h.items.length;

  it('sources, and the titles within a source', () => {
    const hits = directFirst(search(ix(), {}));
    const rank = hits.map((h) => (share(h) === 1 ? 0 : share(h) > 0 ? 1 : 2));
    expect(rank).toEqual([...rank].sort());
    expect(new Set(rank).size).toBeGreaterThan(1);
    for (const h of hits) {
      const d = h.items.map((it) => deliveryOf(h.entry, it) === 'direct');
      expect(d, h.entry.id).toEqual([...d].sort((a, b) => Number(b) - Number(a)));
    }
    expect(hits.flatMap((h) => h.items).length).toBe(search(ix(), {}).flatMap((h) => h.items).length);
  });

  it('a better match for the search words stays first', () => {
    const scores = directFirst(search(ix(), { text: 'Mumins' })).map((h) => h.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it('the big pick on top is one the app loads', () => {
    const r = directPicksFirst(recommendations(ix(), {}))[0];
    expect(r.items.every((it) => deliveryOf(r.entry, it) === 'direct')).toBe(true);
  });
});

describe('titles only ARD Sounds has', () => {
  const entry = shipped.entries.find((e) => e.id === 'ard-hoerspielklassiker')!;
  const item = entry.items[0];
  const page = 'https://www.ardsounds.de/episode/urn:ard:episode:02e2c3207e8a1ab4/';

  it('open their page in the app, unless the page keeps the file', () => {
    expect(ownPageOf(entry, { ...item, pageUrl: page })).toBe(page);
    expect(ownPageOf(entry, { ...item, pageUrl: page, noSave: true })).toBeUndefined();
    expect(ownPageOf(entry, { ...item, pageUrl: 'https://www.ardsounds.de.example.org/episode/x/' })).toBeUndefined();
    const read = (s: string) => ardEpisodePage(`<title>Podcast: A | ARD Sounds</title><script>{"audios":[${s}]}</script>`, page);
    const html = (s: string) => read(s).noSave;
    expect(html('{"downloadUrl":null,"allowDownload":false}')).toBe(true);
    expect(html('{"downloadUrl":null,"allowDownload":false},{"allowDownload":true}')).toBeUndefined();
    expect(html('')).toBeUndefined();
    // Only the file ARD releases, never the one its player streams.
    const file = 'https://rbprogressivedl-a.akamaihd.net/x/a.mp3';
    expect(read(`{"url":"https://x.example/s.mp3","downloadUrl":null,"allowDownload":false},{"url":"${file}","downloadUrl":"${file}","allowDownload":true}`).fileUrl).toBe(file);
    expect(read(`{"url":"${file}","downloadUrl":"${file}","allowDownload":false}`)).toMatchObject({ noSave: true });
    expect(read(`{"url":"${file}","downloadUrl":"${file}","allowDownload":false}`).fileUrl).toBeUndefined();
  });

  it('take the file the page hands out', () => {
    const url = 'https://rbprogressivedl-a.akamaihd.net/x/Die%20Insel.mp3?download=true';
    expect(isPageFile(url)).toBe(true);
    expect(isPageFile('https://www.ardsounds.de/hilfe')).toBe(false);
    expect(withPageFile(item, url).files[0]).toMatchObject({ url, name: 'Die Insel.mp3' });
  });
});

describe('episodes a feed names twice', () => {
  const base = { category: 'hoerspiel' as const, files: [], published: '2026-10-11T06:31:55.000Z', durationSec: 1333, size: 21377546 };
  const a = { ...base, key: 'k/1', title: 'Das große Tomatendrama' };
  const b = { ...base, key: 'k/2', title: 'Das große Tomatendrama', about: 'Fine ist umgezogen.' };

  it('stand once, the one with a text, at the place of the first', () => {
    const c = { ...base, key: 'k/3', title: 'Die Abenteurer', size: 5 };
    expect(withoutTwins([a, c, b]).map((it) => it.key)).toEqual(['k/2', 'k/3']);
  });

  it('others stay: another day, length or size, or nothing known to compare', () => {
    expect(withoutTwins([a, { ...b, published: '2026-10-12' }, { ...b, durationSec: 900 }, { ...b, size: 1 }])).toHaveLength(4);
    expect(withoutTwins([{ ...a, size: undefined }, { ...b, size: undefined }])).toHaveLength(2);
  });
});

describe('the signs in the overview', () => {
  it('play and load for podcast files, only play where the web app cannot load', () => {
    const ix = withPodcastFiles(shipped);
    const of = (id: string) => ix.entries.find((e) => e.id === id)!;
    const mumins = of('wdr-mumins'), ohrka = of('ohrka');
    expect(goesOf(mumins, mumins.items)).toMatchObject({ play: true, load: true });
    expect(goesOf(ohrka, ohrka.items, true)).toEqual({ play: true, load: false, text: 'Nur anhören' });
  });

  it('an older list does not send to the page for titles the app loads', () => {
    const e = shipped.entries.find((x) => x.id === 'kakadu-kinderhoerspiel')!;
    const old = { ...shipped, entries: [{ ...e, note: 'Speichern geht auf der Seite von Deutschlandfunk Kultur. Die Dateien kommen unverändert auf die SD-Karte.' }] };
    expect(withPodcastFiles(old).entries[0].note).toBe('Die Dateien kommen unverändert auf die SD-Karte.');
  });
});
