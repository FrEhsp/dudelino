/** Cards for single tracks and parts of a folder keep playing the same tracks after a reorder, a delete, a merge, a repair (movetracks.ts). */
import { describe, expect, it } from 'vitest';
import { newCatalog, type Catalog } from '../../src/core/tonuino/catalog';
import { allBack, cardChangeLines, cardsAfterOrder, cardsAfterRenames, cardsAfterUndo, cardsStillSo, undoCardChanges } from '../../src/core/tonuino/movetracks';

const f = (...n: number[]) => n.map((x) => `${String(x).padStart(3, '0')}.mp3`);
function box(own?: { mode: number; special?: number; special2?: number }): Catalog {
  const c = newCatalog('Box', 'tng');
  c.folders['05'] = { title: 'Lieder', tracks: [], addedAt: 0, updatedAt: 0, ...(own ? { card: own } : {}) } as never;
  c.extraCards = [
    { id: 'c', label: 'Lied C', folder: 5, mode: 4, special: 3, special2: 0 },
    { id: 'r', label: 'Folge 2', folder: 5, mode: 7, special: 3, special2: 5 },
    { id: 'x', label: 'Anderer', folder: 6, mode: 4, special: 3, special2: 0 },
  ];
  return c;
}
const nums = (c: Catalog) => Object.fromEntries(c.extraCards.map((x) => [x.id, [x.special, x.special2]]));

describe('cards follow their tracks', () => {
  it('reorder: the card keeps its song, a part in a row moves, other folders stay', () => {
    const c = box();
    const ch = cardsAfterOrder(c, 5, f(3, 4, 5, 1, 2));
    expect(nums(c)).toEqual({ c: [1, 0], r: [1, 3], x: [3, 0] });
    expect(ch.map((x) => [x.id, x.how])).toEqual([['c', 'moved'], ['r', 'moved']]);
    expect(cardChangeLines(ch, () => 'Lieder')).toEqual(['„Lied C“: neu beschreiben für Titel 1.', '„Folge 2“: neu beschreiben für Titel 1 bis 3.']);
    undoCardChanges(c, ch);
    expect(nums(c)).toEqual(nums(box()));
  });
  it('a new order inside a part, or no change, needs no new card', () => {
    const c = box();
    expect(cardsAfterOrder(c, 5, f(1, 2, 3, 5, 4))).toEqual([]);
    expect(nums(c)).toEqual(nums(box()));
  });
  it('a scattered part is named and keeps its numbers', () => {
    const c = box();
    expect(cardsAfterOrder(c, 5, f(3, 1, 4, 2, 5)).map((x) => [x.id, x.how])).toEqual([['c', 'moved'], ['r', 'split']]);
    expect(nums(c).r).toEqual([3, 5]);
  });
  it('a deleted track takes its card off the list, a part shrinks; undo brings both back', () => {
    const c = box();
    const ch = cardsAfterOrder(c, 5, f(1, 2, 4, 5));
    expect(ch.map((x) => [x.id, x.how])).toEqual([['c', 'gone'], ['r', 'moved']]);
    expect(nums(c)).toEqual({ r: [3, 4], x: [3, 0] });
    undoCardChanges(c, ch);
    expect(nums(c)).toEqual(nums(box()));
  });
  it('undo leaves a card that was set differently since', () => {
    const c = box();
    const ch = cardsAfterOrder(c, 5, f(3, 1, 2, 4, 5));
    c.extraCards[0].special = 4;
    undoCardChanges(c, ch);
    expect(c.extraCards[0].special).toBe(4);
  });
  it('merged tracks: their card plays the merged one', () => {
    const c = box();
    cardsAfterOrder(c, 5, f(1, 2, 5), { merged: '002.mp3' });
    expect(nums(c).c).toEqual([2, 0]);
    expect(nums(c).r).toEqual([2, 3]);
  });
  it('tracks added inside a part belong to it', () => {
    const c = box();
    expect(cardsAfterOrder(c, 5, f(1, 2, 3, 6, 4, 5), { added: ['006.mp3'] }).map((x) => x.id)).toEqual(['r']);
    expect(nums(c).r).toEqual([3, 6]);
  });
  it('the own card of the folder follows too, and never plays a track that is not there', () => {
    const c = box({ mode: 4, special: 3, special2: 0 });
    expect(cardsAfterOrder(c, 5, f(3, 1, 2, 4, 5))[0]).toMatchObject({ how: 'moved', now: { special: 1 } });
    expect(c.folders['05'].card).toMatchObject({ mode: 4, special: 1 });
    const d = box({ mode: 4, special: 5, special2: 0 });
    cardsAfterOrder(d, 5, f(1, 2));
    expect(d.folders['05'].card).toMatchObject({ special: 2 });
  });
  it('the own card of the folder: a deleted song is said, not a new number for it', () => {
    const lines = (own: { mode: number; special: number; special2: number }, list: string[]) => cardChangeLines(cardsAfterOrder(box(own), 5, list).filter((x) => !x.id), () => 'Lieder');
    expect(lines({ mode: 4, special: 3, special2: 0 }, f(1, 2, 4, 5))).toEqual(['„Lieder“: Der Titel der Karte ist nicht mehr da. Die Karte spielt jetzt etwas anderes: Titel 3.']);
    expect(lines({ mode: 4, special: 5, special2: 0 }, f(1, 2, 3, 4))).toEqual(['„Lieder“: Der Titel der Karte ist nicht mehr da. Neu beschreiben, dann spielt sie etwas anderes: Titel 4.']);
    expect(lines({ mode: 7, special: 1, special2: 2 }, f(3, 4, 5))).toEqual(['„Lieder“: Die Titel der Karte sind nicht mehr da. Die Karte spielt jetzt etwas anderes: Titel 1 bis 2.']);
    expect(lines({ mode: 4, special: 3, special2: 0 }, [])).toEqual(['„Lieder“: Der Ordner ist leer.']);
    expect(lines({ mode: 4, special: 3, special2: 0 }, f(3, 1, 2, 4, 5))).toEqual(['„Lieder“: neu beschreiben für Titel 1.']);
    const c = box({ mode: 4, special: 5, special2: 0 });
    const ch = cardsAfterOrder(c, 5, f(1, 2, 3, 4));
    expect(cardsStillSo(c, ch).filter((x) => !x.id)).toHaveLength(1);
    undoCardChanges(c, ch);
    expect(c.folders['05'].card).toEqual({ mode: 4, special: 5, special2: 0 });
  });
  it('closing gaps over the track the own card named: the folder is not empty', () => {
    const c = box({ mode: 4, special: 3, special2: 0 });
    const ch = cardsAfterRenames(c, [{ op: 'rename', dir: ['05'], from: '004.mp3', to: '003.mp3' }]);
    expect(cardChangeLines(ch.filter((x) => !x.id), () => 'Lieder')).toEqual(['„Lieder“: Der Titel der Karte ist nicht mehr da. Die Karte spielt jetzt etwas anderes: Titel 3.']);
  });
  it('closing gaps moves cards down; a second file with the same number that goes to the end does not', () => {
    const c = box();
    cardsAfterRenames(c, [{ op: 'rename', dir: ['05'], from: '003.mp3', to: '002.mp3' }, { op: 'rename', dir: ['05'], from: '004.mp3', to: '003.mp3' }, { op: 'rename', dir: ['05'], from: '005.mp3', to: '004.mp3' }]);
    expect(nums(c)).toEqual({ c: [2, 0], r: [2, 4], x: [3, 0] });
    const d = box();
    expect(cardsAfterRenames(d, [{ op: 'rename', dir: ['05'], from: '003_x.mp3', to: '006.mp3' }])).toEqual([]);
  });
});

describe('„Rückgängig“ after deleted tracks says which cards do not fit', () => {
  it('all is as it was: nothing to say', () => {
    const c = box(), deleted = cardsAfterOrder(c, 5, f(2, 3, 4, 5));
    undoCardChanges(c, deleted, true);
    expect(cardsAfterUndo(c, deleted, [], true)).toEqual([]);
  });
  it('a card written between the deletion and the undo', () => {
    const c = box(), deleted = cardsAfterOrder(c, 5, f(2, 3, 4, 5)), still = cardsStillSo(c, deleted);
    c.extraCards.push({ id: 'neu', label: 'Lied D', folder: 5, mode: 4, special: 3, special2: 0 } as never);
    // Track 1 is back at the front: 1 to 4 are 2 to 5 again.
    const back = cardsAfterOrder(c, 5, ['005.mp3', ...f(1, 2, 3, 4)], { added: ['005.mp3'] });
    undoCardChanges(c, still, true);
    expect(cardsAfterUndo(c, deleted, back, true)).toMatchObject([{ id: 'neu', how: 'moved', now: { special: 4 } }]);
  });
  it('a new order stays: every changed card is named, also with its old number', () => {
    const c = box(), deleted = cardsAfterOrder(c, 5, f(3, 5, 2, 4));
    expect(cardsAfterUndo(c, deleted, [], false).map((x) => x.id)).toEqual(expect.arrayContaining(['c', 'r']));
  });
  it('a folder with another number in between: the card keeps its new folder', () => {
    const c = box(), deleted = cardsAfterOrder(c, 5, f(2, 3, 4, 5));
    for (const x of c.extraCards) if (x.folder === 5) x.folder = 7;
    expect(cardsStillSo(c, deleted)).toEqual([]);
    expect(cardsAfterUndo(c, deleted, [], false).map((x) => x.folder)).toEqual([7, 7]);
  });
  it('all tracks back in their order, by their sizes', () => {
    const now = (...s: number[]) => ({ tracks: s.map((size, i) => ({ number: i + 1, size })) });
    expect(allBack([{ size: 1 }, { size: 2 }], now(1, 2))).toBe(true);
    expect(allBack([{ size: 1 }, { size: 2 }], now(2, 1))).toBe(false);
    expect(allBack([{ size: 1 }], undefined)).toBe(false);
  });
});

describe('cards for numbers without a track', () => {
  it('a card for a number nobody had does not take an added track along', () => {
    const c = box();
    c.extraCards.push({ id: 'leer', label: 'Nichts', folder: 5, mode: 4, special: 6, special2: 0 } as never);
    expect(cardsAfterOrder(c, 5, ['006.mp3', ...f(1, 2, 3, 4, 5)], { added: ['006.mp3'] }).map((x) => x.id)).not.toContain('leer');
    expect(c.extraCards.find((x) => x.id === 'leer')!.special).toBe(6);
  });
  it('closing gaps: a part whose last track is missing shrinks, it is not scattered', () => {
    const c = box(), r = (from: number, to: number) => ({ op: 'rename' as const, dir: ['05'], from: f(from)[0], to: f(to)[0] });
    c.extraCards = [{ id: 'p', label: 'Teil', folder: 5, mode: 9, special: 1, special2: 5 } as never];
    // 2 and 5 are missing.
    expect(cardsAfterRenames(c, [r(3, 2), r(4, 3), r(6, 4)])).toMatchObject([{ id: 'p', how: 'moved', now: { special: 1, special2: 3 } }]);
  });
});
