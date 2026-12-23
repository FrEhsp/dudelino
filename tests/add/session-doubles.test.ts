/** Titles that are there already: in the album, in the folder they go to, in another folder of the SD card (Frank, 20.12.2026). */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { card, platform, settings } from '../../src/app/state';
import { createBrowserAudioBackend } from '../../src/core/audio';
import { newCatalog } from '../../src/core/tonuino/catalog';
import { scanSd } from '../../src/core/tonuino/sd';
import { addSources, albumsToSplit, canJoinAgain, canJoinAlbums, doubles, dropTracks, joinAgain, joinAlbums, keepDoubles, problems, resetImport, runImport, session, splitIntoAlbums, updateAlbum } from '../../src/features/add/session';
import { memDir, memSource } from '../../src/platform/memory';
import type { ByteSource, Platform } from '../../src/platform/types';
import type { TrackInfo } from '../../src/core/library/tags';
import { workers } from '../audio/fakeWorkers';
import { encodeMp3, synth } from '../audio/helpers';

const audio = createBrowserAudioBackend({ createWorker: workers({}).create });
const SR = 44100;
/** Six different songs of half a minute. */
let songs: Uint8Array[] = [];
beforeAll(() => {
  songs = [300, 400, 500, 600, 700, 800].map((freq, i) => encodeMp3([synth(SR, [{ sec: 31 + i, freq, amp: 0.2 }])], SR, 32));
}, 60_000);

const NAMES = ['Morgen, Kinder', 'O Tannenbaum', 'Schneeflöckchen', 'Stille Nacht', 'Ihr Kinderlein', 'Kling, Glöckchen'];
const pick = (dir: string, ...which: number[]) => which.map((i) => memSource(`${NAMES[i]}.mp3`, songs[i], `${dir}/${NAMES[i]}.mp3`));
const titles = () => session.value.albums.map((a) => a.tracks.map((t) => t.title));
const notes = () => doubles(session.value, card.value?.catalog).map((p) => [p.text, p.detail]);

/** An SD card in memory that has the songs `which`, put there by the app. */
async function useCard(...which: number[]) {
  const root = memDir({});
  settings.value = { ...settings.value, normalizeLoudness: true, stripTags: true };
  platform.value = { kind: 'web', os: 'linux', audio, volumes: { info: async () => ({}) } } as unknown as Platform;
  const state = async () => ({ volume: { id: 'sd', label: 'SD', root, info: {}, canEject: false }, status: 'ready' as const, scan: await scanSd(root), catalog: card.value?.catalog ?? newCatalog(), catalogOnCard: true, covers: new Map(), coverUrls: new Map(), info: {} });
  card.value = null;
  card.value = await state();
  resetImport();
  if (!which.length) return;
  await addSources(pick('Weihnachten', ...which));
  await runImport();
  expect(session.value.phase).toBe('done');
  resetImport();
}

describe('titles that are there already', { timeout: 60_000 }, () => {
  beforeEach(() => useCard(0, 1, 2));

  it('are left out when more titles go into the folder, and come back with „Trotzdem dazu“', async () => {
    resetImport(1);
    await addSources(pick('Weihnachten', 0, 1, 2, 3));
    expect(titles()).toEqual([['Stille Nacht']]);
    expect(notes()).toEqual([['3 Titel sind schon im Ordner', 'Weggelassen: „Morgen, Kinder“, „O Tannenbaum“ und „Schneeflöckchen“']]);
    keepDoubles(session.value.albums[0].id, 'target');
    expect(titles()).toEqual([['Morgen, Kinder', 'O Tannenbaum', 'Schneeflöckchen', 'Stille Nacht']]);
    expect(notes()).toEqual([]);
  });

  it('say so when all of them are, and nothing is written', async () => {
    resetImport(1);
    // The copy within the folder says nothing more: that title is there as well.
    await addSources([...pick('Weihnachten', 0, 1, 2), memSource('O Tannenbaum (1).mp3', songs[1], 'Weihnachten/O Tannenbaum (1).mp3')]);
    expect(session.value.phase).toBe('review');
    expect(notes()).toEqual([['Alle 3 Titel sind schon im Ordner', 'Weggelassen']]);
    expect(problems(session.value, card.value!.scan!)).toEqual([]);
    await runImport();
    expect(session.value.phase).toBe('review');
    // Picked once more: they are in the selection already.
    expect(await addSources(pick('Weihnachten', 0, 1, 2))).toMatchObject({ doubled: 3 });
  });

  it('are left out of a new album when most of it is in one folder; the rest can go there', async () => {
    await addSources([...pick('Weihnachten', 0, 1, 2, 3), ...pick('Neu', 4)]);
    // The number is free for the first album that brings something.
    expect(session.value.albums.map((a) => [a.title, a.target, a.tracks.length])).toEqual([
      ['Neu', 2, 1],
      ['Weihnachten', 3, 1],
    ]);
    expect(doubles(session.value, card.value?.catalog)).toEqual([expect.objectContaining({ text: '3 Titel sind schon in Ordner 01 auf der SD-Karte', back: 'card', folder: 1 })]);
    updateAlbum(session.value.albums[1].id, { target: 1, append: true });
    expect(notes()[0][0]).toBe('3 Titel sind schon im Ordner');
    expect(titles()).toEqual([['Ihr Kinderlein'], ['Stille Nacht']]);
  });

  it('take no folder number when an album has nothing new', async () => {
    await addSources([...pick('Alt', 0, 1, 2), ...pick('Neu', 3, 4)]);
    expect(session.value.albums.map((a) => [a.title, a.target, a.tracks.length])).toEqual([
      ['Alt', 0, 0],
      ['Neu', 2, 2],
    ]);
    keepDoubles(session.value.albums[0].id, 'card');
    expect(session.value.albums.map((a) => [a.target, a.tracks.length])).toEqual([
      [3, 3],
      [2, 2],
    ]);
  });

  it('stay when only a few of a new album are on the card, with a word and „Weglassen“', async () => {
    await addSources(pick('Lieder', 0, 3, 4, 5));
    expect(titles()[0]).toHaveLength(4);
    const [p] = doubles(session.value, card.value?.catalog);
    expect(p).toMatchObject({ text: '„Morgen, Kinder“ ist schon auf der SD-Karte, Ordner 01', inside: true, note: true });
    dropTracks(p.album!, p.leave!);
    expect(titles()[0]).toHaveLength(3);
    expect(notes()).toEqual([]);
  });

  it('are told as well when nothing says what kind the album is', async () => {
    // Short files without tags and without a telling name: guessed as a story.
    await addSources(pick('Ohne Angabe', 0, 3));
    updateAlbum(session.value.albums[0].id, { kind: 'hoerspiel' });
    const [p] = doubles(session.value, card.value?.catalog);
    expect(p).toMatchObject({ text: '„Morgen, Kinder“ ist schon auf der SD-Karte, Ordner 01', note: true });
    dropTracks(p.album!, p.leave!);
    expect(titles()[0]).toHaveLength(1);
    expect(notes()).toEqual([]);
  });

  it('are no news when a story shares its opening, but any other title is', async () => {
    const story = (first: number, mid: number) => [first, 3, mid, 4].map((i, n) => memSource(`0${n + 1} Kapitel ${n + 1}.mp3`, songs[i], `Hörspiel Folge 2/0${n + 1} Kapitel ${n + 1}.mp3`));
    await addSources(story(0, 5));
    expect(session.value.albums[0].kind).toBe('hoerspiel');
    expect(notes()).toEqual([]);
    resetImport();
    await addSources(story(5, 1));
    expect(notes()).toEqual([[expect.stringMatching(/ ist schon auf der SD-Karte, Ordner 01$/), undefined]]);
  });

  it('are found twice in one new album', async () => {
    const copy = memSource('Stille Nacht (1).mp3', songs[3], 'Lieder/Stille Nacht (1).mp3');
    await addSources([...pick('Lieder', 3, 4), copy]);
    expect(titles()).toEqual([['Ihr Kinderlein', 'Stille Nacht']]);
    expect(notes()).toEqual([['„Stille Nacht“ ist doppelt', 'Weggelassen']]);
  });
});

describe('whole albums in one folder', { timeout: 60_000 }, () => {
  it('are taken apart and put together again', async () => {
    await useCard();
    const files = pick('Musik', 0, 1, 2, 3, 4, 5);
    // Tags as the reader gives them, without making files that carry them.
    const { groupIntoAlbums } = await import('../../src/core/library/grouping');
    const info = (i: number): TrackInfo => ({ album: i < 3 ? 'Eins' : 'Zwei', trackNo: (i % 3) + 1, title: NAMES[i], durationSec: 31 + i, codec: 'mp3' });
    const [whole] = groupIntoAlbums(files.map((source: ByteSource, i) => ({ source, info: info(i) })));
    session.value = { ...session.value, phase: 'review', albums: [{ ...whole, target: 1, append: false }] };
    expect(albumsToSplit(session.value.albums[0])).toBe(2);
    await splitIntoAlbums(whole.id);
    expect(session.value.albums.map((a) => [a.title, a.target, a.tracks.length])).toEqual([
      ['Eins', 1, 3],
      ['Zwei', 2, 3],
    ]);
    expect(canJoinAgain(session.value)).toBe(true);
    joinAgain();
    expect(session.value.albums.map((a) => [a.title, a.target, a.tracks.length])).toEqual([['Musik', 1, 6]]);
  });
});

describe('CD 1 and CD 2 picked one after the other (Prüfung 23.12., musik 1)', { timeout: 60_000 }, () => {
  beforeEach(() => useCard());
  const cd = (disc: number, ...which: number[]) => {
    const files = which.map((i, n) => memSource(`0${n + 1} Lied.mp3`, songs[i], `CD${disc}/0${n + 1} Lied.mp3`));
    return addSources(files, { hints: new Map(files.map((f, n) => [f, { title: NAMES[which[n]], artist: 'Band', trackNo: n + 1, discNo: disc } as Partial<TrackInfo>])) }).then(() => {
      const a = session.value.albums.find((x) => x.tracks.some((t) => t.source === files[0]))!;
      updateAlbum(a.id, { title: 'Doppel', artist: 'Band' });
      return a.id;
    });
  };

  it('are offered as one folder, in the order of the discs, and come apart again', async () => {
    const second = await cd(2, 3, 4, 5);
    const first = await cd(1, 0, 1, 2);
    expect(session.value.albums.map((a) => a.target)).toEqual([1, 2]);
    expect(doubles(session.value, undefined)).toEqual([{ album: first, note: true, inside: true, join: second, text: 'Nr. 01 heißt genauso und hat andere Titel' }]);
    const undo = joinAlbums(first, second)!;
    expect(session.value.albums).toMatchObject([{ id: second, title: 'Doppel', target: 1 }]);
    expect(titles()).toEqual([NAMES]);
    expect(notes()).toEqual([]);
    undo();
    expect(session.value.albums.map((a) => [a.id, a.target, a.tracks.length])).toEqual([[second, 1, 3], [first, 2, 3]]);
    joinAlbums(first, second);
    await runImport();
    expect(session.value.result?.folders).toEqual([1]);
    expect(card.value!.scan!.folders.map((f) => f.tracks.length)).toEqual([6]);
    expect(card.value!.catalog!.folders['01'].tracks.map((t) => t.title)).toEqual(NAMES);
  });

  it('the same titles under one name are still „zweimal ausgewählt“', async () => {
    await cd(1, 0, 1, 2);
    // The same songs from another source: another sound, the same names and playing times.
    const files = [0, 1, 2].map((i) => memSource(`${i}.mp3`, encodeMp3([synth(SR, [{ sec: 31 + i, freq: 350 + i, amp: 0.1 }])], SR, 32), `Kopie/${i}.mp3`));
    await addSources(files);
    updateAlbum(session.value.albums[1].id, { title: 'Doppel', artist: 'Band' });
    expect(notes()).toEqual([['„Doppel“ ist zweimal ausgewählt.', undefined]]);
  });

  it('never more than 255 titles, never into a folder that is on the card already', async () => {
    const one = await cd(1, 0), two = await cd(2, 1);
    const [x, y] = session.value.albums;
    expect(canJoinAlbums(y, x)).toBe(true);
    expect(canJoinAlbums(y, { ...x, tracks: Array.from({ length: 255 }, () => x.tracks[0]) })).toBe(false);
    expect(canJoinAlbums(y, { ...x, append: true })).toBe(false);
    expect(joinAlbums(one, one)).toBeUndefined();
    expect(two).toBe(y.id);
  });
});
