/**
 * Stickers from own pictures (no SD card): "Anderes Bild" swaps the picture,
 * keeps title and number, and forgets what was chosen for the old picture.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { addLooseStickers, addWordSticker, imageBlobOf, isWordSticker, looseIdOf, looseStickers, removeAllLooseStickers, removeLooseSticker, replaceLoosePicture, setLooseSelected, stickerItems, titleFromFileName, updateLooseSticker } from '../../src/features/stickers/content';
import type { ByteSource } from '../../src/platform/types';
import { tinyJpeg, tinyPng } from './fixtures';

afterEach(() => {
  for (const l of looseStickers.value) removeLooseSticker(l.id);
});

describe('"Anderes Bild" for an own picture', () => {
  it('keeps artist and length of a sticker from a cover search with another picture', () => {
    const length = { tracks: 12, seconds: 1440 } as never;
    addLooseStickers([{ name: 'Vogelhochzeit.jpg', title: 'Vogelhochzeit', artist: 'Igel-Bande', length, blob: new Blob([tinyJpeg() as BlobPart], { type: 'image/jpeg' }) }]);
    const id = looseStickers.value.find((l) => l.title === 'Vogelhochzeit')!.id;
    replaceLoosePicture(id, new Blob([tinyPng() as BlobPart], { type: 'image/png' }));
    const after = looseStickers.value.find((l) => l.id === id)!;
    expect(after).toMatchObject({ artist: 'Igel-Bande', length });
    removeLooseSticker(id);
  });

  it('takes the new picture and keeps title and number', () => {
    expect(['3 Haselnüsse für Aschenbrödel.jpg', '7 Zwerge.png', '05 Bibi.jpg', '12 - Bibi.jpg', '3. Bibi.jpg', '7_Bibi.jpg'].map(titleFromFileName)).toEqual([
      { title: '3 Haselnüsse für Aschenbrödel' }, { title: '7 Zwerge' }, { title: 'Bibi', number: 5 }, { title: 'Bibi', number: 12 }, { title: 'Bibi', number: 3 }, { title: 'Bibi', number: 7 },
    ]);
    addLooseStickers([{ name: '05_Bibi Blocksberg.jpg', blob: new Blob([tinyJpeg() as BlobPart], { type: 'image/jpeg' }) }]);
    const [before] = stickerItems.value;
    const id = looseIdOf(before)!;
    expect(id).toBe(looseStickers.value[0].id);
    updateLooseSticker(id, { color: '#336699', zoom: 2, focusX: 0.2, focusY: 0.7, orientation: 'portrait', title: 'Bibi' });

    const png = new Blob([tinyPng() as BlobPart], { type: 'image/png' });
    replaceLoosePicture(id, png);
    const [after] = stickerItems.value;
    expect(after.key).toBe(before.key);
    expect(after.title).toBe('Bibi');
    expect(after.number).toBe('05');
    expect(after.picture?.kind === 'blob' && after.picture.blob).toBe(png);
    // A picture id of its own: the sheet draws and measures the new picture, not the cached old one.
    expect(after.picture?.kind === 'blob' && before.picture?.kind === 'blob' && after.picture.id !== before.picture.id).toBe(true);
    // Colour, section and orientation were chosen for the old picture.
    expect(after).toMatchObject({ color: undefined, zoom: undefined, focusX: undefined, focusY: undefined, orientation: undefined });

    // Saving the dialog afterwards still finds the sticker by its id.
    updateLooseSticker(looseIdOf(after)!, { color: '#112233' });
    expect(stickerItems.value[0].color).toBe('#112233');
    replaceLoosePicture(id, png);
    expect(stickerItems.value[0].picture?.kind === 'blob' && stickerItems.value[0].picture.id).toBe(`${id}~2`);
  });

  it('only for stickers from own pictures', () => {
    expect(looseIdOf({ key: 'f3', loose: undefined })).toBeUndefined();
    expect(looseIdOf({ key: 'l:abc', loose: true })).toBe('abc');
    // An id that is gone changes nothing.
    replaceLoosePicture('gone', new Blob([]));
    expect(looseStickers.value).toEqual([]);
  });

  it('gives a picture without a type the type of its content', async () => {
    const source = (data: Uint8Array): ByteSource => ({ name: 'bild', size: data.length, read: async (o: number, n: number) => data.subarray(o, o + n) }) as ByteSource;
    expect((await imageBlobOf(source(tinyPng()))).type).toBe('image/png');
    expect((await imageBlobOf(source(tinyJpeg()))).type).toBe('image/jpeg');
  });
});

describe('choosing own pictures for the sheet', () => {
  const jpeg = () => new Blob([tinyJpeg() as BlobPart], { type: 'image/jpeg' });

  it('leaves out pictures that are not chosen, one or all, and keeps their colour by place', () => {
    addLooseStickers([{ name: 'Eins.jpg', blob: jpeg() }, { name: 'Zwei.jpg', blob: jpeg() }, { name: 'Drei.jpg', blob: jpeg() }]);
    const colourOfDrei = stickerItems.value[2].flatColor;
    const [one] = looseStickers.value;
    setLooseSelected(false, one.id);
    expect(stickerItems.value.map((s) => s.title)).toEqual(['Zwei', 'Drei']);
    expect(stickerItems.value[1].flatColor).toBe(colourOfDrei);
    // "Keine": none of them on the sheet, all still in the list.
    setLooseSelected(false);
    expect(stickerItems.value).toEqual([]);
    expect(looseStickers.value).toHaveLength(3);
    // "Alle" chooses them again.
    setLooseSelected(true);
    expect(stickerItems.value.map((s) => s.title)).toEqual(['Eins', 'Zwei', 'Drei']);
  });

  it('keeps a picture left out when it gets another picture, and removes all at once', () => {
    addLooseStickers([{ name: 'Eins.jpg', blob: jpeg() }, { name: 'Zwei.jpg', blob: jpeg() }]);
    const [one] = looseStickers.value;
    setLooseSelected(false, one.id);
    replaceLoosePicture(one.id, new Blob([tinyPng() as BlobPart], { type: 'image/png' }));
    expect(looseStickers.value[0].off).toBe(true);
    expect(stickerItems.value.map((s) => s.title)).toEqual(['Zwei']);
    removeAllLooseStickers();
    expect(looseStickers.value).toEqual([]);
  });
});

describe('„Wort + Piktogramm“ without an SD card', () => {
  const plate = () => new Blob([tinyPng() as BlobPart], { type: 'image/png' });

  it('shows a cover chosen instead of the pictogram, or another pictogram', () => {
    addWordSticker('Hund', 7202, plate());
    const id = looseIdOf(stickerItems.value[0])!;
    const cover = new Blob([tinyJpeg() as BlobPart], { type: 'image/jpeg' });
    // A Bildkarte draws the pictogram before the picture: it has to go with the picture it came with.
    replaceLoosePicture(id, cover);
    expect(stickerItems.value[0]).toMatchObject({ title: 'Hund', pictogram: undefined, pictogramCover: undefined });
    expect(stickerItems.value[0].picture?.kind === 'blob' && stickerItems.value[0].picture.blob).toBe(cover);
    replaceLoosePicture(id, plate(), true, 2517);
    expect(stickerItems.value[0]).toMatchObject({ pictogram: 2517, pictogramCover: true });
  });

  it('puts the word with its pictogram on the sheet, the pictogram plate as its picture', () => {
    expect(addWordSticker('  Zähne   putzen ', 2369, plate())).toBe(true);
    const [w] = looseStickers.value;
    expect(isWordSticker(w)).toBe(true);
    expect(w).toMatchObject({ title: 'Zähne putzen', pictogram: 2369 });
    const [item] = stickerItems.value;
    expect(item).toMatchObject({ title: 'Zähne putzen', pictogram: 2369 });
    expect(item.picture?.kind).toBe('blob');
  });

  it('adds the same word with the same pictogram once, and puts it back on the sheet if it was left out', () => {
    addWordSticker('Auto', 7, plate());
    setLooseSelected(false);
    expect(addWordSticker('auto', 7, plate())).toBe(false);
    expect(looseStickers.value).toHaveLength(1);
    expect(looseStickers.value[0].off).toBeUndefined();
    // Another pictogram for the same word is another card.
    expect(addWordSticker('Auto', 8, plate())).toBe(true);
    expect(addWordSticker('   ', 9, plate())).toBe(false);
    expect(looseStickers.value).toHaveLength(2);
  });

  it('is told apart from a sticker of an own picture', () => {
    addLooseStickers([{ name: 'Wald.jpg', blob: new Blob([tinyJpeg() as BlobPart], { type: 'image/jpeg' }) }]);
    expect(isWordSticker(looseStickers.value[0])).toBe(false);
  });
});
