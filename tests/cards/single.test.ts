import { describe, expect, it } from 'vitest';
import { cardLine, firstFreeFolder, folderWords, FRONT_MODES, isFrontCard, modeName, nextFolder, singleItem, tracksPerCardText } from '../../src/features/cards/single';

describe('one card at a time („Karte beschreiben“)', () => {
  it('has the four ways in front in everyday words, each with one short sentence (0.7)', () => {
    expect(FRONT_MODES.map((m) => `${m.name} (${m.box}): ${m.text}`)).toEqual([
      'Hörspiel (Hörspiel): Ein zufälliger Titel aus dem Ordner. Vor und Zurück wechseln ihn nicht.',
      'Album (Album): Der ganze Ordner der Reihe nach.',
      'Party (Party): Der ganze Ordner gemischt.',
      'Hörbuch (Hörbuch): Der ganze Ordner, die Box merkt sich den Titel.',
    ]);
    expect(modeName(1)).toBe('Hörspiel');
    expect(modeName(4)).toBe('Einzel');
  });

  it('says in one line what is on the card', () => {
    expect(cardLine({ folder: 14, mode: 5, special: 0, special2: 0 })).toBe('Nr. 14 · Hörbuch');
    expect(cardLine({ folder: 3, mode: 4, special: 4, special2: 0 })).toBe('Nr. 03 · Einzel · Titel 4');
    expect(isFrontCard({ mode: 5, special: 0, special2: 2 })).toBe(false);
  });

  it('says how long „Titel pro Auflegen“ plays, when the lengths are known', () => {
    const tracks = (...sec: (number | undefined)[]) => sec.map((durationSec) => ({ durationSec }));
    const four = tracks(240, 300, 260, 304); // 276 s on average
    expect(tracksPerCardText(1, four, 4)).toBe('1 Titel, etwa 5 Minuten');
    expect(tracksPerCardText(3, four, 4)).toBe('3 Titel, etwa 14 Minuten');
    // The box ends with the folder.
    expect(tracksPerCardText(30, four, 4)).toBe('30 Titel, etwa 18 Minuten');
    expect(tracksPerCardText(3, tracks(1500, 1500, 1500), 3)).toBe('3 Titel, etwa 1 Stunde 15 Minuten');
    expect(tracksPerCardText(2, tracks(1800, 1800), 2)).toBe('2 Titel, etwa 1 Stunde');
    expect(tracksPerCardText(1, tracks(60, 70), 2)).toBe('1 Titel, etwa 1 Minute');
    expect(tracksPerCardText(1, tracks(12, 15), 2)).toBe('1 Titel, unter einer Minute');
    // Unknown, or too few known to go by.
    expect(tracksPerCardText(3, [], 4)).toBe('3');
    expect(tracksPerCardText(3, tracks(300, undefined, undefined, undefined), 4)).toBe('3');
  });

  it('goes on with the next folder, up to 99', () => {
    expect(nextFolder(14)).toBe(15);
    expect(nextFolder(99)).toBeNull();
    expect(firstFreeFolder(new Set([1, 2, 3, 5]))).toBe(4);
    expect(firstFreeFolder(new Set([1, 2, 3, 5]), 5)).toBe(6);
    expect(firstFreeFolder(new Set(Array.from({ length: 99 }, (_, i) => i + 1)))).toBeNull();
  });

  it('builds the one item the ways of writing take, with what the SD card says about it', () => {
    const counts = new Map([[14, 12]]);
    const item = singleItem({ folder: 14, mode: 5, special: 0, special2: 0 }, { title: 'Der Hobbit', trackCount: (n) => counts.get(n), profile: 'tng' });
    expect(item).toMatchObject({ folder: 14, title: 'Der Hobbit', problems: [], summary: 'Hörbuch · 12 Titel' });
    expect(item.unsupported).toBeUndefined();
    const missing = singleItem({ folder: 53, mode: 2, special: 0, special2: 0 }, { trackCount: (n) => counts.get(n), profile: 'tng' });
    expect(missing.title).toBe('Nr. 53');
    expect(missing.problems).toEqual(['Nr. 53 gibt es auf der SD-Karte nicht.']);
    // Without an SD card nothing is checked: the phone writes cards for any folder.
    expect(singleItem({ folder: 53, mode: 2, special: 0, special2: 0 }, { profile: 'tng' }).problems).toEqual([]);
    // Each copy is its own item, so the same card can be written twice in a row.
    expect(singleItem(item.data, { profile: 'tng', copy: 1 }).key).not.toBe(singleItem(item.data, { profile: 'tng', copy: 2 }).key);
  });
});

describe('what „Bei dir“ says about the folder', () => {
  it('follows the scan the card beside it shows', () => {
    expect(folderWords('Der Hobbit', 12)).toBe('Auf der SD-Karte: Der Hobbit');
    expect(folderWords(undefined, 2)).toBe('Auf der SD-Karte: 2 Titel, noch ohne Namen.');
    expect(folderWords(undefined, 1)).toBe('Auf der SD-Karte: 1 Titel, noch ohne Namen.');
    expect(folderWords(undefined, 0)).toBe('Der Ordner ist noch leer.');
    expect(folderWords(undefined, undefined)).toBe('');
  });
});
