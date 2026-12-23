/** „Anzahl“: a sticker several times on the sheet (Frank 22.12.2026). */
import { beforeEach, describe, expect, it } from 'vitest';
import { usedSlots, template } from '../../src/features/stickers/design';
import { addLooseStickers, looseIdOf, looseStickers, stickerItems } from '../../src/features/stickers/content';
import { slotsPerSheet } from '../../src/core/stickers/slots';
import { copiesOf, MAX_COPIES, placeSticker, placement, removeCopy, resetPlacement, setCopies, setUsedSlots, sheetItems, stickerCopies, stickerPins } from '../../src/features/stickers/placement';
import { renderKey } from '../../src/features/stickers/pipeline';
import { design } from '../../src/features/stickers/design';
import { matchesSearch, usedUpTo } from '../../src/features/stickers/summary';

const key = (i: number) => stickerItems.value[i].key;
const page = (n = 0) => placement.value.pages[n].map((x) => x?.key ?? null);

describe('copies on the sheet', () => {
  beforeEach(() => {
    looseStickers.value = [];
    stickerCopies.value = {};
    usedSlots.value = [];
    resetPlacement();
    addLooseStickers(['A.png', 'B.png', 'C.png'].map((name, i) => ({ name, blob: new Blob([new Uint8Array(10 + i)]) })));
  });

  it('stand side by side and fill a whole sheet', () => {
    const [a, b, c] = [key(0), key(1), key(2)];
    setCopies(b, 3);
    expect(page().slice(0, 5)).toEqual([a, b, `${b}#2`, `${b}#3`, c]);
    expect(stickerItems.value).toHaveLength(3);
    looseStickers.value = looseStickers.value.slice(1, 2);
    const n = slotsPerSheet(template.value);
    setCopies(b, n);
    expect(placement.value.pages).toHaveLength(1);
    expect(placement.value.pages[0].every((x) => (x?.copyOf ?? x?.key) === b)).toBe(true);
    expect(looseIdOf(sheetItems.value[4])).toBe(b.slice(2));
  });

  it('are drawn once', () => {
    setCopies(key(0), 2);
    const setup = { design: design.value, template: template.value, bleedMm: 0 } as never;
    expect(renderKey(sheetItems.value[1], setup, 4)).toBe(renderKey(sheetItems.value[0], setup, 4));
  });

  it('move on their own, and taking one off leaves the others where they are', () => {
    const [a, b, c] = [key(0), key(1), key(2)];
    setCopies(b, 3);
    expect(placeSticker({ sheet: 0, slot: 2 }, { sheet: 0, slot: 8 })).toBe(true);
    expect(page().slice(0, 9)).toEqual([a, b, null, `${b}#3`, c, null, null, null, `${b}#2`]);
    // The very copy on label 2 goes; its number passes on.
    expect(removeCopy(placement.value.pages[0][1]!)).toBe(true);
    expect(placement.value.pages[0].map((x) => (x ? x.copyOf ?? x.key : null)).slice(0, 9)).toEqual([a, null, null, b, c, null, null, null, b]);
    expect(copiesOf(b)).toBe(2);
    expect(removeCopy(placement.value.pages[0][8]!)).toBe(true);
    expect(placement.value.pages[0].map((x) => (x ? x.copyOf ?? x.key : null)).slice(0, 9)).toEqual([a, null, null, b, c, null, null, null, null]);
    expect(removeCopy(placement.value.pages[0][3]!)).toBe(false);
    // One more goes into the first free label.
    setCopies(b, 2);
    expect(page()[1]).toBe(`${b}#2`);
  });

  it('close up when none was moved', () => {
    const [a, b, c] = [key(0), key(1), key(2)];
    setCopies(a, 2);
    removeCopy(placement.value.pages[0][0]!);
    expect(page().slice(0, 4)).toEqual([a, b, c, null]);
    expect(stickerPins.value).toBeNull();
  });

  it('move up or on together when labels are marked as gone', () => {
    const [a, b, c] = [key(0), key(1), key(2)];
    setCopies(a, 2);
    setUsedSlots(usedUpTo([], 1));
    expect(usedSlots.value).toEqual([0, 1]);
    expect(page().slice(0, 7)).toEqual([null, null, a, `${a}#2`, b, c, null]);
  });

  it('go from 1 to MAX_COPIES', () => {
    setCopies(key(0), 0);
    expect(stickerCopies.value).toEqual({});
    setCopies(key(0), 1000);
    expect(sheetItems.value).toHaveLength(MAX_COPIES + 2);
  });
});

describe('search and labels gone', () => {
  it('marks every label up to one, the ones further on stay', () => {
    expect(usedUpTo([6], 3)).toEqual([0, 1, 2, 3, 6]);
  });

  it('finds every word in any order, umlauts also written out', () => {
    expect(matchesSearch('')).toBe(true);
    expect(matchesSearch('weihnacht bibi', '55', 'Bibi Blocksberg, Folge 38: Die Weihnachtsmänner')).toBe(true);
    expect(matchesSearch('55', '55', 'Bibi')).toBe(true);
    for (const w of ['männer', 'manner', 'maenner', 'MÄNNER']) expect(matchesSearch(w, undefined, 'Weihnachtsmänner')).toBe(true);
    expect(matchesSearch('strasse', 'Sesamstraße')).toBe(true);
    expect(matchesSearch('bibi tina', 'Bibi Blocksberg')).toBe(false);
  });
});
