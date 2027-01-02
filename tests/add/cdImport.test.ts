/** "Von einer CD" (src/features/add/cdImport.ts): from the drive into the import, against a made-up drive. */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { card, openCardKey, platform, settings, type CardState } from '../../src/app/state';
import { writeGuard } from '../../src/app/writeguard';
import { clearAnswers, resetNet } from '../../src/core/covers/net';
import type { SdScan } from '../../src/core/tonuino/sd';
import * as cdi from '../../src/features/add/cdImport';
import { resetImport, session } from '../../src/features/add/session';
import type { ByteSource, CdDisc, CdDrive, CdReadOptions, Platform } from '../../src/platform/types';

const { cd } = cdi;
const MP3 = new Uint8Array(readFileSync(new URL('../fixtures/library/short.mp3', import.meta.url)));
const LONGER = new Uint8Array(readFileSync(new URL('../fixtures/library/vbr-no-xing.mp3', import.meta.url)));
const DISC: CdDisc = { toc: '1+3+30150+150+10150+20150', tracks: [{ no: 1, sec: 133 }, { no: 2, sec: 133 }, { no: 3, sec: 133 }] };
const OTHER: CdDisc = { toc: '1+1+10150+150', tracks: [{ no: 1, sec: 133 }] };

let inDrive: CdDisc | null;
let free: number | undefined;
let files: Set<string>;
let reads: number[];
let ejected: number;
let bad: Map<number, number | Error>;
/** „Anhalten“ while this title is read. */
let stopAt: number;
let mb: () => Response;

const drive = (): CdDrive => ({ id: 'd', name: 'Laufwerk', status: inDrive ? 'audio' : 'empty', disc: inDrive });
const access = {
  look: async () => ({ drives: [drive()], freeBytes: free }),
  read: async (_d: string, toc: string, no: number, o: CdReadOptions) => {
    if (toc !== inDrive?.toc) throw Object.assign(new Error('weg'), { code: 'disc-gone' });
    const b = bad.get(no);
    if (b instanceof Error) throw b;
    if (no === stopAt) cdi.stopCd();
    if (o.signal?.aborted) throw new DOMException('x', 'AbortError');
    o.onProgress?.(1);
    reads.push(no);
    const path = `/tmp/${toc}-${no}-${reads.length}`;
    files.add(path);
    // MP3 in place of WAV: the reading of the import is not what is tested here.
    const bytes = (toc === DISC.toc ? MP3 : LONGER).slice();
    bytes[bytes.length - 1] = reads.length;
    const source: ByteSource = { name: o.name.replace(/wav$/, 'mp3'), relativePath: o.relativePath, path, size: bytes.length, read: async (s, n) => bytes.subarray(s, s + n) };
    return { source, badSec: b ?? 0 };
  },
  named: (s: ByteSource, n: Pick<CdReadOptions, 'name' | 'relativePath'>): ByteSource => ({ ...s, ...n, name: n.name.replace(/wav$/, 'mp3') }),
  remove: async (s: ByteSource) => void files.delete(s.path!),
  eject: async () => {
    ejected++;
    inDrive = null;
  },
};
const release = (title: string, over: object = {}) => ({
  id: title, title, 'artist-credit': [{ name: 'Erzähler' }], 'cover-art-archive': { front: true },
  media: [{ position: 1, tracks: [1, 2, 3].map((i) => ({ position: i, title: `${title} ${i}`, length: 133_000 })) }], ...over,
});
/** One question a second at most goes to MusicBrainz, here too. */
const answered = () => vi.waitFor(() => expect(cd.value.disc?.lookup).not.toBe('busy'), { timeout: 4000 });
const flush = () => new Promise((r) => setTimeout(r, 5));

beforeEach(() => {
  clearAnswers();
  resetNet();
  inDrive = DISC;
  free = 50e9;
  files = new Set();
  reads = [];
  ejected = 0;
  bad = new Map();
  stopAt = 0;
  mb = () => new Response('{}', { status: 404 });
  const fetch = async (url: string) => (url.includes('coverartarchive') ? new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])) : mb());
  platform.value = { cd: access, audio: { check: async () => ({ durationSec: 133, channels: 2 }) }, coverNet: { fetch }, fetch } as unknown as Platform;
  card.value = { status: 'ready', volume: { id: 'v', root: {} }, scan: { folders: [] } as unknown as SdScan, catalog: { id: 'karte', folders: {} }, info: {}, covers: new Map(), coverUrls: new Map(), catalogOnCard: false } as unknown as CardState;
  settings.value = { ...settings.value, findCovers: true };
  cdi.discardCd();
  cdi.closeCd();
  resetImport();
});

const open = async (folder?: number) => {
  cdi.openCd(folder);
  await vi.waitFor(() => expect(cd.value.looking).toBe(false));
  await answered();
};

describe('a CD', () => {
  it('goes into the import as one album, with names, order and cover, and its files go with it', async () => {
    mb = () => new Response(JSON.stringify({ releases: [release('Der Schatz')] }));
    await open();
    expect(cd.value.disc).toMatchObject({ album: 'Der Schatz', artist: 'Erzähler', pick: 0 });
    cdi.setRow(2, false);
    expect(cdi.chosenText(cd.value.disc!.rows)).toBe('2 von 3 Titeln, 4:26');
    await cdi.readCd();
    expect([reads, ejected, cd.value.disc]).toEqual([[1, 3], 1, undefined]);
    expect(writeGuard.running.value).toContain('selection');
    await cdi.takeCd();
    expect(session.value.phase).toBe('review');
    expect(session.value.albums).toHaveLength(1);
    expect(session.value.albums[0]).toMatchObject({ title: 'Der Schatz', artist: 'Erzähler', cover: { mimeType: 'image/jpeg' } });
    expect(session.value.albums[0].tracks.map((t) => t.title)).toEqual(['Der Schatz 1', 'Der Schatz 3']);
    expect(cd.value.taken).toEqual([]);
    await flush();
    expect(files.size).toBe(2);
    resetImport();
    await flush();
    expect(files.size).toBe(0);
  });

  it('nobody knows gets numbers and the name typed in; the next one of the same album comes behind it', async () => {
    await open();
    expect(cd.value.disc).toMatchObject({ lookup: 'done', albums: [], rows: [{ title: 'Titel 1' }, { title: 'Titel 2' }, { title: 'Titel 3' }] });
    cdi.setAlbum('Räuberhöhle');
    cdi.setArtist('Oma');
    await cdi.readCd();
    expect(cdi.emptyText(cd.value).title).toBe('3 Titel eingelesen');
    inDrive = OTHER;
    await cdi.look();
    expect(cd.value.disc).toMatchObject({ toc: OTHER.toc, album: 'Räuberhöhle', artist: 'Oma' });
    await answered();
    await cdi.readCd();
    expect(cdi.takenText(cd.value.taken)).toBe('2 CDs mit 4 Titeln eingelesen');
    await cdi.takeCd();
    expect(session.value.albums).toHaveLength(1);
    expect(session.value.albums[0].tracks.map((t) => [t.info?.discNo, t.title])).toEqual([[1, 'Titel 1'], [1, 'Titel 2'], [1, 'Titel 3'], [2, 'Titel 1']]);
  });

  it('that stays in the drive does not come up again', async () => {
    await open();
    access.eject = async () => void ejected++;
    await cdi.readCd();
    await cdi.look();
    expect(cd.value.disc).toBeUndefined();
    access.eject = async () => { ejected++; inDrive = null; };
  });

  it('with scratches says which titles they hit', async () => {
    bad.set(1, 0.2).set(2, 3.4).set(3, Object.assign(new Error('x'), { code: 'unreadable' }));
    await open();
    await cdi.readCd();
    expect(cd.value.taken[0].faults).toEqual(['In „Titel 1“ fehlt ein kurzes Stück.', 'In „Titel 2“ fehlen 3 Sekunden.', '„Titel 3“ ist nicht lesbar.']);
    expect(cd.value.taken[0].files).toHaveLength(2);
  });

  it('of which nothing can be read is no album', async () => {
    for (const n of [1, 2, 3]) bad.set(n, Object.assign(new Error('x'), { code: 'unreadable' }));
    await open();
    await cdi.readCd();
    expect(cd.value).toMatchObject({ taken: [], reading: undefined });
    expect(cd.value.problem).toMatch(/lässt sich nicht lesen/);
    expect(cd.value.disc?.toc).toBe(DISC.toc);
  });

  it('can be stopped, and reading it again goes on where it was', async () => {
    await open();
    stopAt = 2;
    await cdi.readCd();
    expect(cd.value).toMatchObject({ reading: undefined, problem: undefined, taken: [], disc: { toc: DISC.toc } });
    stopAt = 0;
    const before = reads.length;
    await cdi.readCd();
    expect(reads.filter((n) => n === 1)).toHaveLength(1);
    expect([before, reads]).toEqual([1, [1, 2, 3]]);
    expect(files.size).toBe(3);
    cdi.discardCd();
    await flush();
    expect(files.size).toBe(0);
  });

  it('stopped at the last moment, while the cover is loading, is neither taken nor lost', async () => {
    mb = () => new Response(JSON.stringify({ releases: [release('Der Schatz')] }));
    await open();
    const inner = platform.value!.coverNet!.fetch;
    platform.value = { ...platform.value!, coverNet: { fetch: async (url: string, init?: RequestInit) => { if (url.includes('coverartarchive')) { await vi.waitFor(() => expect(reads).toHaveLength(3)); await flush(); cdi.stopCd(); } return inner(url, init); } } } as unknown as Platform;
    await cdi.readCd();
    expect(cd.value).toMatchObject({ taken: [], reading: undefined });
    expect([files.size, ejected]).toEqual([3, 0]);
    cdi.closeCd();
    await flush();
    expect(files.size).toBe(0);
  });

  it('stopped and read again at once is read by one of them only, under the new names', async () => {
    await open();
    let go!: () => void;
    const slow = new Promise<void>((r) => (go = r));
    const read = access.read;
    access.read = async (...a) => { const f = await read(...a); if (a[2] === 2 && reads.length === 2) { await slow; a[3].onProgress?.(0.5); await access.remove(f.source); throw new DOMException('x', 'AbortError'); } return f; };
    try {
      const first = cdi.readCd();
      await vi.waitFor(() => expect(reads).toEqual([1, 2]));
      cdi.stopCd();
      cdi.setAlbum('Neu');
      const second = cdi.readCd();
      go();
      await first;
      await second;
    } finally { access.read = read; }
    expect(cd.value.taken).toHaveLength(1);
    expect(cd.value.taken[0].files.map((f) => f.source.relativePath)).toEqual(['Neu/01 Titel 1.wav', 'Neu/02 Titel 2.wav', 'Neu/03 Titel 3.wav']);
  });

  it('pulled out in the middle is told, and nothing half read is left', async () => {
    await open();
    const reading = cdi.readCd();
    inDrive = null;
    await reading;
    expect(cd.value).toMatchObject({ problem: 'Die CD ist nicht mehr im Laufwerk.', reading: undefined, disc: undefined, taken: [] });
  });

  it('does not begin without the room for it', async () => {
    free = 40e6;
    await open();
    await cdi.readCd();
    expect(cd.value.problem).toMatch(/zu wenig Platz/);
    expect(reads).toEqual([]);
  });

  it('asks MusicBrainz only on request when the search is off, and again after it failed', async () => {
    settings.value = { ...settings.value, findCovers: false };
    let asked = 0;
    mb = () => (asked++, new Response('{}', { status: 400 }));
    await open();
    expect([cd.value.disc?.lookup, asked]).toEqual(['off', 0]);
    await cdi.ask(true);
    expect([cd.value.disc?.lookup, asked]).toEqual(['failed', 1]);
    mb = () => new Response(JSON.stringify({ releases: [release('A'), release('B')] }));
    await cdi.ask(true);
    expect(cd.value.disc).toMatchObject({ lookup: 'done', album: 'A' });
    cdi.chooseAlbum(1);
    expect(cd.value.disc?.rows[0].title).toBe('B 1');
    cdi.chooseAlbum(-1);
    expect(cd.value.disc).toMatchObject({ album: '', rows: [{ title: 'Titel 1' }, {}, {}] });
  });

  it('keeps what was read while a transfer runs or no card is in, and forgets the folder of another card', async () => {
    await open(5);
    expect(openCardKey()).toBeDefined();
    await cdi.readCd();
    const mine = card.value;
    card.value = null;
    await expect(cdi.takeCd()).rejects.toThrow('Keine SD-Karte geöffnet.');
    card.value = { ...mine!, catalog: { ...mine!.catalog!, id: 'andere' } };
    expect(cdi.cdFolder.value).toBeUndefined();
    session.value = { ...session.value, phase: 'writing' };
    await expect(cdi.takeCd()).rejects.toThrow();
    expect(files.size).toBe(3);
    resetImport();
    await cdi.takeCd();
    expect(session.value).toMatchObject({ phase: 'review', forFolder: undefined });
  });
});
