/** The numbers of new folders while a selection waits and the card changes (Schlussprüfung 23.12.2026, Nr. 2 und 4). */
import { afterEach, describe, expect, it } from 'vitest';
import { card, type CardState } from '../../src/app/state';
import { boundToCard, leaveTakenNumbers, moveToOpenCard } from '../../src/features/add/retarget';
import { resetImport, session, type ImportAlbum } from '../../src/features/add/session';

const open = (...numbers: number[]) => { card.value = { status: 'ready', scan: { folders: numbers.map((number) => ({ number, name: String(number).padStart(2, '0'), tracks: [] })), tempDirs: [] } } as unknown as CardState; };
const album = (id: string, target: number, patch: Partial<ImportAlbum> = {}) => ({ id, title: id, target, append: false, kind: 'hoerspiel', split: 'none', tracks: [{ source: { name: `${id}.mp3` }, title: id }], ...patch }) as unknown as ImportAlbum;
const wait = (...albums: ImportAlbum[]) => { session.value = { phase: 'review', albums, rejected: [] }; };
const targets = () => session.value.albums.map((a) => a.target);

describe('a selection on another card', () => {
  afterEach(() => { resetImport(); card.value = null; });

  it('gives new folders the next free numbers there', () => {
    open(1, 2, 4);
    wait(album('a', 7), album('b', 8));
    moveToOpenCard();
    expect(targets()).toEqual([3, 5]);
    expect(session.value.edited).toBeUndefined();
  });

  it('brings back titles the other card had already', () => {
    open(1);
    const [had, fresh] = album('x', 0).tracks.concat(album('y', 0).tracks);
    wait(album('a', 7, { tracks: [fresh], leftOut: [{ track: had, at: 0, kind: 'card', folder: 3 }] }));
    moveToOpenCard();
    expect(session.value.albums[0].tracks).toEqual([had, fresh]);
  });

  it('knows what belongs to the first card, and leaves it alone', () => {
    open(1, 2);
    const onto = album('a', 5, { append: true });
    expect(boundToCard({ albums: [onto] })).toBe(true);
    expect(boundToCard({ albums: [album('a', 5)], forFolder: 5 })).toBe(true);
    expect(boundToCard({ albums: [album('a', 5)] })).toBe(false);
    wait(onto, album('b', 1));
    moveToOpenCard();
    expect(targets()).toEqual([5, 3]);
  });
});

describe('a number another tab took meanwhile', () => {
  afterEach(() => { resetImport(); card.value = null; });

  it('is left for the next free one, the others stay', () => {
    open(1, 7);
    wait(album('a', 7), album('b', 8), album('c', 1, { append: true }));
    expect(leaveTakenNumbers()).toEqual([{ title: 'a', from: 7, to: 2 }]);
    expect(targets()).toEqual([2, 8, 1]);
    expect(leaveTakenNumbers()).toEqual([]);
  });
});
