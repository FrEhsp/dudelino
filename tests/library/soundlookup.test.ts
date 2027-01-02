import { zlibSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { albumKey, recogniseSounds, SoundList, SoundUnreachableError, suggestionFor, titleLikeness, withSound, type Fingerprint, type SoundRun } from '../../src/core/library/soundlookup';
import { suggestTags } from '../../src/core/library/tagedit';

/** Numbers like chance, the same for the same seed. */
function noise(seed: number, n = 440): Uint32Array {
  let x = (seed * 2654435761 + 1) >>> 0;
  return Uint32Array.from({ length: n }, () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) ^ (x << 7);
  });
}
/** The same sound from another file: every `every`-th number has some bits wrong. */
const worn = (a: Uint32Array, every = 3) => a.map((v, i) => (i % every ? v : v ^ 0x00310c01));

interface Entry { print: Uint32Array; sec: number; title: string; artist?: string; series?: boolean; albums: [string, number][] }

/** The files of a list, as the builder writes them, with 4 titles per piece and every tenth number of a print. `first`: how many titles are in the first part, the others make a second one. */
function listOf(entries: Entry[], first = entries.length) {
  const je = 4;
  const files = new Map<string, ArrayBuffer>();
  const size = (name: string) => entries.filter((e) => e.albums.some(([n]) => n === name)).length;
  const short = (x: number) => (x >>> 26) | (((x >>> 19) & 1) << 6) | (((x >>> 3) & 1) << 7);
  let t0 = 0;
  const teile = [entries.slice(0, first), entries.slice(first)].filter((q) => q.length).map((q, l) => {
    const t = t0;
    for (let c = 0; c * je < q.length; c++) {
      const part = q.slice(c * je, c * je + je);
      const a = [...new Set(part.flatMap((e) => e.albums.map(([n]) => n)))];
      const k = [...new Set(part.flatMap((e) => (e.artist ? [e.artist] : [])))];
      const names = part.map((e) => [e.title, e.artist ? k.indexOf(e.artist) : -1, e.series ? 1 : 0, ...e.albums.flatMap(([n, count]) => [a.indexOf(n), count])]);
      const json = zlibSync(new TextEncoder().encode(JSON.stringify({ a, g: a.map(size), k, t: names })));
      const b = new Uint8Array(8 + part.length * 50 + json.length);
      new Uint32Array(b.buffer, 0, 2).set([part.length, json.length]);
      part.forEach((e, i) => new Uint32Array(b.buffer, 8 + i * 48, 12).set(e.print.subarray(80, 200).filter((_, x) => x % 10 === 0)));
      new Uint16Array(b.buffer, 8 + part.length * 48, part.length).set(part.map((e) => e.sec));
      b.set(json, 8 + part.length * 50);
      files.set(`2/t/${t0++}.bin`, b.buffer);
    }
    const secs = [...new Set(q.map((e) => e.sec))].sort((x, y) => x - y);
    const sorted = secs.map((s) => q.flatMap((e, i) => (e.sec === s ? [i] : [])));
    const steps = sorted.flatMap((ids) => ids.flatMap((id, i) => { const d = id - (i ? ids[i - 1] : 0); return d > 127 ? [(d & 127) | 128, d >> 7] : [d]; }));
    const b = new Uint8Array(8 + secs.length * 4 + q.length * 12 + steps.length);
    new Uint32Array(b.buffer, 0, 2).set([q.length, secs.length]);
    new Uint16Array(b.buffer, 8, secs.length * 2).set(secs.flatMap((s, i) => [s, sorted[i].length]));
    b.set(sorted.flat().flatMap((i) => [4, 14, 24, 35, 45, 55, 65, 75, 85, 96, 106, 116].map((p) => short(q[i].print[80 + p]))), 8 + secs.length * 4);
    b.set(steps, 8 + secs.length * 4 + q.length * 12);
    files.set(`2/l/${l}.bin`, b.buffer);
    return { von: l ? first : 0, zahl: q.length, je, t, l, laengen: [[0, 9999]] };
  });
  files.set('2/index.json', new TextEncoder().encode(JSON.stringify({ v: 2, titel: entries.length, teile })).buffer as ArrayBuffer);
  const fetchFn = vi.fn(async (url: string) => {
    const b = files.get(url.replace('https://liste.test/', ''));
    return b ? new Response(b.slice(0)) : new Response('weg', { status: 404 });
  });
  return { list: new SoundList({ fetchFn, base: 'https://liste.test/2/' }), fetchFn, files };
}
const album = (name: string, from: number, titles: string[], o: Partial<Entry> = {}): Entry[] =>
  titles.map((title, i) => ({ print: noise(from + i), sec: 100 + 10 * i, title, artist: 'Rolf Beispiel', albums: [[name, 5]], ...o }));
const file = (e: Entry, change = (a: Uint32Array) => worn(a), sec = e.sec): Fingerprint => ({ ints: change(e.print), durationSec: sec + 0.4 });
const hear = (list: SoundList, files: (Fingerprint | undefined)[], o = {}, run: SoundRun = { prints: [], found: [] }) => recogniseSounds(list, run, files.length, async (i) => files[i], o);

describe('recognising titles by their sound', () => {
  const lieder = album('Lieder im Kreis', 10, ['Wecklied', 'Kreislied', 'Regenlied', 'Schlaflied']);

  it('does not search for ever in a part that is only for the same length', async () => {
    const folge = album('Folge 7', 300, ['Kapitel A', 'Kapitel B', 'Kapitel C'], { series: true });
    const { list, files } = listOf([...lieder, ...folge], lieder.length);
    const index = JSON.parse(new TextDecoder().decode(files.get('2/index.json')));
    index.teile[1].weit = 1;
    files.set('2/index.json', new TextEncoder().encode(JSON.stringify(index)).buffer as ArrayBuffer);
    expect((await hear(list, folge.map((e) => file(e)))).hits.map((h) => h?.title)).toEqual(['Kapitel A', 'Kapitel B', 'Kapitel C']);
  });

  it('keeps albums apart whose names have no Latin letter', () => {
    expect(albumKey('Ёлка')).not.toBe(albumKey('Песни'));
    expect(albumKey('Folge 3 (CD 2)')).toBe(albumKey('folge 3'));
  });

  it('names every file of an album, also when it is quieter, longer or starts later', async () => {
    const { list } = listOf([...album('Anderes', 50, ['A', 'B', 'C']), ...lieder]);
    const cut = (a: Uint32Array) => worn(a).slice(24);
    const silence = (a: Uint32Array) => Uint32Array.from([...new Array<number>(32).fill(0), ...worn(a)]);
    const r = await hear(list, [file(lieder[0]), file(lieder[1], cut, 107), file(lieder[2], silence, 124), file(lieder[3])]);
    expect(r.album).toEqual({ name: 'Lieder im Kreis', artist: 'Rolf Beispiel' });
    expect(r.hits.map((h) => h?.title)).toEqual(['Wecklied', 'Kreislied', 'Regenlied', 'Schlaflied']);
  });

  it('says nothing about sounds that are not on the list, and about files it cannot read', async () => {
    const { list } = listOf(lieder);
    const r = await hear(list, [{ ints: noise(900), durationSec: 100 }, undefined, { ints: new Uint32Array(20), durationSec: 100 }]);
    expect(r).toEqual({ album: undefined, hits: [undefined, undefined, undefined], choices: [[], [], []] });
  });

  it('does not take the karaoke version for the song', async () => {
    const { list } = listOf(lieder);
    // A quarter of the bits differs: related, not the same.
    const other = (a: Uint32Array) => a.map((v) => v ^ 0x11111111);
    const r = await hear(list, lieder.map((e) => file(e, other)));
    expect(r.hits.every((h) => !h)).toBe(true);
  });

  it('never names a piece of an audio play after it alone, but offers it', async () => {
    const { list } = listOf(album('Folge 3: Der Schatz', 20, ['Im Wald', 'Am See', 'Zu Hause'], { series: true }));
    const r = await hear(list, [{ ints: worn(noise(21)), durationSec: 110 }]);
    expect(r.hits).toEqual([undefined]);
    expect(r.choices[0].map((h) => h.title)).toEqual(['Am See']);
  });

  it('names the song of a series when it stands on really different albums, not on one written three ways', async () => {
    const song = (from: number, names: string[]): Entry => ({ print: noise(from), sec: 90, title: 'Schlaflied für Anne', artist: 'Die Bande', series: true, albums: names.map((n) => [n, 2]) });
    const other = song(70, ['Zirkus Sternenstaub', 'Reise ans Meer', 'Winterabend']);
    const same = song(80, ['Folge 7 Winterabend', '07 Winterabend', 'Die Bande Winterabend']);
    const { list } = listOf([other, same]);
    expect((await hear(list, [file(other)])).hits[0]?.title).toBe('Schlaflied für Anne');
    expect((await hear(list, [file(same)])).hits[0]).toBeUndefined();
  });

  it('tells several episodes in one folder apart, and names the song at the start as most do', async () => {
    const song = noise(77);
    const f = (no: number, from: number, first: string): Entry[] => [
      { print: song, sec: 60, title: first, artist: 'Die Bande', series: true, albums: [[`Folge ${no} alt`, 1]] },
      ...album(`Folge ${no}`, from, [`Anfang ${no}`, `Mitte ${no}`, `Ende ${no}`], { series: true, artist: 'Die Bande' }),
    ];
    const all = [...f(1, 100, 'Titellied'), ...f(2, 200, 'Titellied'), ...f(3, 300, 'Das Rätsel 1')];
    const { list } = listOf(all);
    const r = await hear(list, [file(all[0]), ...all.slice(1, 4).map((e) => file(e)), ...all.slice(5, 8).map((e) => file(e))]);
    expect(r.hits.map((h) => h?.title)).toEqual(['Titellied', 'Anfang 1', 'Mitte 1', 'Ende 1', 'Anfang 2', 'Mitte 2', 'Ende 2']);
    expect(r.hits[5]?.album).toBe('Folge 2');
  });

  it('asks the album search for titles the list has none for', async () => {
    const teile = album('Der blinde Hellseher', 30, ['', '', ''], { series: true });
    const { list } = listOf(teile);
    const files = teile.map((e) => file(e));
    const tracksOf = vi.fn(async () => [{ title: 'In Marios Restaurant' }, { title: 'Titel 2' }, { title: 'Die Falle' }]);
    const r = await hear(list, files, { tracksOf });
    expect(tracksOf).toHaveBeenCalledWith({ name: 'Der blinde Hellseher', artist: 'Rolf Beispiel' });
    expect(r.hits.map((h) => h?.title)).toEqual(['In Marios Restaurant', '', 'Die Falle']);
    // Another number of tracks is another edition.
    expect((await hear(list, files, { tracksOf: async () => [{ title: 'X' }] })).hits.map((h) => h?.title)).toEqual(['', '', '']);
  });

  it('loads each piece once, and goes on where it stopped after an error', async () => {
    const { list, fetchFn, files } = listOf(lieder);
    const run: SoundRun = { prints: [], found: [] };
    const print = vi.fn(async (i: number) => file(lieder[i]));
    const piece = files.get('2/t/0.bin')!;
    files.delete('2/t/0.bin');
    await expect(recogniseSounds(list, run, 4, print)).rejects.toThrow(SoundUnreachableError);
    files.set('2/t/0.bin', piece);
    fetchFn.mockClear();
    expect((await recogniseSounds(list, run, 4, print)).hits.every((h) => h?.title)).toBe(true);
    expect(fetchFn.mock.calls.map(([u]) => u)).toEqual(expect.arrayContaining(['https://liste.test/2/t/0.bin']));
    expect(new Set(fetchFn.mock.calls.map(([u]) => u)).size).toBe(fetchFn.mock.calls.length);
    expect(print).toHaveBeenCalledTimes(4);
  });

  it('looks on the album first once two files have named it, and takes no title of another length for it', async () => {
    const lang = album('Lange Folge', 200, Array.from({ length: 10 }, (_, i) => `Kapitel ${'ABCDEFGHIJ'[i]}`), { series: true });
    // The whole episode in one file begins like its first chapter.
    const ganz: Entry = { ...lang[2], print: lang[2].print.map((v) => v ^ 1), sec: 3600, title: 'Die ganze Folge' };
    const { list, fetchFn } = listOf([...lang.slice(0, 2), ganz, ...lang.slice(2), ...album('Anderes', 700, ['A', 'B', 'C', 'D', 'E'])], 12);
    const r = await hear(list, lang.map((e) => file(e)));
    expect(r.hits.map((h) => h?.title)).toEqual(lang.map((e) => e.title));
    // The second part of the list is not needed.
    const urls = fetchFn.mock.calls.map(([u]) => u);
    expect(urls).toContain('https://liste.test/2/t/0.bin');
    expect(urls.filter((u) => /\/l\/1|\/t\/[3-9]/.test(u))).toEqual([]);
  });

  it('looks through the later parts for what the first one does not know, and there first for the rest of the folder', async () => {
    const { list, fetchFn } = listOf([...album('Anderes', 700, ['A', 'B', 'C', 'D', 'E']), ...lieder], 5);
    const r = await hear(list, lieder.map((e) => file(e)));
    expect(r.hits.map((h) => h?.title)).toEqual(['Wecklied', 'Kreislied', 'Regenlied', 'Schlaflied']);
    expect(await list.part(6)).toBe(1);
    expect(fetchFn.mock.calls.some(([u]) => u.endsWith('/l/1.bin'))).toBe(true);
  });

  it('finds a part that lies somewhere else on the same host, and never asks another one', async () => {
    const { list, files, fetchFn } = listOf([...album('Anderes', 700, ['A', 'B', 'C', 'D', 'E']), ...lieder], 5);
    const index = JSON.parse(new TextDecoder().decode(files.get('2/index.json')));
    index.teile[1].ort = '/mehr/2/';
    files.set('2/index.json', new TextEncoder().encode(JSON.stringify(index)).buffer as ArrayBuffer);
    for (const k of ['2/l/1.bin', '2/t/2.bin']) { files.set(`mehr/${k}`, files.get(k)!); files.delete(k); }
    expect((await hear(list, [file(lieder[1])])).hits[0]?.title).toBe('Kreislied');
    const other = listOf(lieder);
    index.teile = [{ ...index.teile[1], ort: '//boese.test/' }];
    other.files.set('2/index.json', new TextEncoder().encode(JSON.stringify(index)).buffer as ArrayBuffer);
    await hear(other.list, [file(lieder[1])]).catch(() => undefined);
    expect([...fetchFn.mock.calls, ...other.fetchFn.mock.calls].every(([u]) => u.startsWith('https://liste.test/'))).toBe(true);
  }, 15_000);

  it('takes a filter page for no answer, and stops when told to', async () => {
    const page = new SoundList({ fetchFn: async () => new Response('<html>Gesperrt</html>'), base: 'https://liste.test/' });
    await expect(page.candidates(file(lieder[0]))).rejects.toThrow('frehsp.github.io');
    const { list } = listOf(lieder);
    const stop = new AbortController();
    await expect(recogniseSounds(list, { prints: [], found: [] }, 2, async () => (stop.abort(), file(lieder[0])), { signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('suggestions', () => {
  const draft = suggestTags([{ file: '001.mp3', number: 1, mp3: true, tags: {}, title: 'Track 01', untitled: true }, { file: '002.mp3', number: 2, mp3: true, tags: { title: 'Kreislied' }, title: 'Kreislied' }], {});
  const hit = { id: 1, title: 'Wecklied', artist: 'Rolf Beispiel', album: 'Lieder im Kreis', off: 0.02, together: true };

  it('are ticked when there was no name or the names agree', () => {
    expect(suggestionFor(draft, '001.mp3', hit)).toMatchObject({ title: 'Wecklied', artist: 'Rolf Beispiel', sure: true });
    expect(suggestionFor(draft, '002.mp3', { ...hit, title: 'Ganz was anderes' })?.sure).toBe(false);
    expect(suggestionFor(draft, '001.mp3', hit, false)?.sure).toBe(false);
  });
  it('count the parts when the list only knows the album, but leave a name alone', () => {
    expect(suggestionFor(draft, '001.mp3', { ...hit, title: '' })?.title).toBe('Lieder im Kreis, Teil 1');
    expect(suggestionFor(draft, '002.mp3', { ...hit, title: '', artist: undefined })).toBeUndefined();
  });
  it('fill the album when the folder has none', () => {
    const d = withSound(draft, [suggestionFor(draft, '001.mp3', hit)!]);
    expect(d.album.value).toBe('Lieder im Kreis');
    expect(d.tracks[0].title.value).toBe('Wecklied');
  });
  it('compare spellings', () => {
    expect(titleLikeness('Susser Die Glocken', 'Süßer die Glocken')).toBeGreaterThan(0.7);
    expect(titleLikeness('Folge 1', 'Schlaflied')).toBeLessThan(0.3);
  });
});
