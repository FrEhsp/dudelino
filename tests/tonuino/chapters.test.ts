import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { guessKind } from '../../src/core/library/grouping';
import { COMMERCIAL_SERIES } from '../../src/core/sources/commercial';
import { CONTENT_KINDS, newCatalog, type Catalog, type CatalogFolder } from '../../src/core/tonuino/catalog';
import { chapterCard, looksLikeChapters } from '../../src/core/tonuino/chapters';
import { chapterHint, setChapterCards } from '../../src/features/cards/chapters';
import type { CardItem } from '../../src/features/cards/items';

const MIN = 60;
const run = (n: number, title: (i: number) => string, durationSec: number | null = 4 * MIN) => Array.from({ length: n }, (_, i) => ({ title: title(i + 1), durationSec: durationSec ?? undefined }));
const p2 = (n: number) => String(n).padStart(2, '0');
const WORDS = ['der seltsame Wecker', 'das Paket mit dem Totenkopf', 'Hexen gibt es doch', 'die verschwundene Münze', 'als Wetterelefant', 'Feuermond', 'im Zoo', 'am See', 'die Mumie', 'der Schatz', 'Geisterbucht', 'das Kürbisfest'];

describe('chapters of one story', () => {
  it.each([
    ['Kapitel', run(8, (i) => `Kapitel ${i}`)],
    ['Kapitel with a name, long ones too', run(5, (i) => `Kapitel ${i}: ${WORDS[i]}`, 32 * MIN)],
    ['numbers in front, no lengths', run(6, (i) => `${p2(i)} - ${i}. Kapitel`, null)],
    ['in words', run(3, (i) => ['Erstes', 'Zweites', 'Drittes'][i - 1] + ' Kapitel')],
    ['English', run(12, (i) => `Chapter ${i}`)],
    ['of an episode', run(9, (i) => `Bibi Blocksberg - Folge 12 - Teil ${i}`)],
    ['Teil', run(10, (i) => `Die kleine Raupe – Teil ${i}`, 9 * MIN)],
    ['Szene', run(6, (i) => `Szene ${i}`)],
    ['Akt', run(3, (i) => `${i}. Akt`)],
    ['one of twelve', run(12, (i) => `Der Räuber (${i}/12)`, null)],
    ['von', run(12, (i) => `${WORDS[i - 1]} [${i} von 12]`)],
    ['an intro and an end with other names', [{ title: 'Intro', durationSec: 40 }, ...run(12, (i) => `Kapitel ${i}`), { title: 'Abspann', durationSec: 30 }]],
  ])('%s', (_, tracks) => expect(looksLikeChapters(tracks)).toBe(true));

  it.each([
    ['Track', run(18, (i) => `Track ${p2(i)}`)],
    ['one name numbered behind', run(20, (i) => `Ronja Räubertochter ${p2(i)}`)],
    ['one name numbered in front', run(20, (i) => `${p2(i)} Ronja Räubertochter`)],
    ['one name, disc and track', run(20, (i) => `1-${p2(i)} Ronja Räubertochter`)],
    ['one episode on every track', run(14, (i) => `Conni kommt in den Kindergarten (${i})`)],
  ])('%s: only in a folder noted as a story, else it may be songs or a course', (_, tracks) => {
    expect(looksLikeChapters(tracks, 'hoerspiel')).toBe(true);
    expect(looksLikeChapters(tracks, 'hoerbuch')).toBe(true);
    for (const kind of [undefined, 'wissen', 'sonstiges', 'musik', 'lieder'] as const) expect(looksLikeChapters(tracks, kind)).toBe(false);
  });
});

describe('everything else', () => {
  it.each([
    ['one title', run(1, () => 'Kapitel 1')],
    ['nothing at all', []],
    ['a folder the app knows nothing of', Array.from({ length: 20 }, () => ({}))],
    ['numbers only', run(20, (i) => p2(i))],
    ['numbered without lengths', run(20, (i) => `Ronja Räubertochter ${p2(i)}`, null)],
    ['whole episodes', run(12, (i) => `Folge ${i}: ${WORDS[i - 1]}`, 45 * MIN)],
    ['short whole episodes', run(12, (i) => `Folge ${i}`)],
    ['a series by name', run(12, (i) => `${p2(i)} Benjamin ${WORDS[i - 1]}`, 40 * MIN)],
    ['short ones by name', run(12, (i) => `${p2(i)} Dr. Brumm ${WORDS[i - 1]}`)],
    ['films as parts', run(5, (i) => `Die Schneekönigin Teil ${i}`, 55 * MIN)],
    ['two halves of an episode', run(3, (i) => `Die Schatzinsel (${i}/3)`, 53 * MIN)],
    ['an episode that is called so', [{ title: 'Das geheime Kapitel', durationSec: 2400 }, { title: 'Der Aktenkoffer', durationSec: 2400 }, { title: 'Teilen macht Spaß', durationSec: 2400 }]],
    ['contact, act, part as parts of words', run(10, (i) => `Kontakt ${i} ${WORDS[i - 1]}`)],
    ['bedtime stories numbered through', run(20, (i) => `Gute-Nacht-Geschichte ${i}`)],
    ['a short series numbered through', run(20, (i) => `Peppa Pig ${i}`, 5 * MIN)],
    ['several albums', run(20, (i) => `Ronja ${i}`).map((t, i) => ({ ...t, album: i < 10 ? 'A' : undefined }))],
  ])('%s', (_, tracks) => {
    expect(looksLikeChapters(tracks)).toBe(false);
    expect(looksLikeChapters(tracks, 'hoerspiel')).toBe(false);
  });

  it('songs, as the folder says', () => {
    expect(looksLikeChapters(run(18, (i) => `Track ${i}`), 'musik')).toBe(false);
    expect(looksLikeChapters(run(18, (i) => `Kinderdisco ${i}`), 'lieder')).toBe(false);
  });
});

describe('how often it is wrong', () => {
  const index = JSON.parse(readFileSync('sources/snapshot/index-v1.json', 'utf8')) as { entries: { title: string; items: { title: string; durationSec?: number }[] }[] };

  it('no source of „Entdecken“, as one folder, looks like chapters', () => {
    const many = index.entries.filter((e) => e.items.length > 1);
    expect(many.length).toBeGreaterThan(20);
    expect(many.filter((e) => looksLikeChapters(e.items)).map((e) => e.title)).toEqual([]);
  });

  it('no well-known series, however its episodes are named', () => {
    const styles: ((s: string, i: number) => string)[] = [
      (s, i) => `${s} ${i}`,
      (s, i) => `${p2(i)} ${s}`,
      (s, i) => `${s} - Folge ${p2(i)}`,
      (_, i) => `Folge ${i}: ${WORDS[i - 1]}`,
      (s, i) => `${p2(i)} ${s} ${WORDS[i - 1]}`,
      (_, i) => `${WORDS[i - 1]} (Folge ${i})`,
      (s, i) => `${s} (${i})`,
      (s, i) => `${s}, Teil ${i}`,
    ];
    const wrong: string[] = [];
    let seen = 0;
    for (const s of COMMERCIAL_SERIES) for (const [k, name] of styles.entries()) for (const min of [5, 11, 25, 45, 60]) {
      // "Teil 3" of eleven minutes is a part of a story.
      if (k === 7 && min < 20) continue;
      seen++;
      if (looksLikeChapters(run(12, (i) => name(s.name, i), min * MIN), 'hoerspiel')) wrong.push(`${name(s.name, 3)}, ${min} min`);
    }
    expect(seen).toBeGreaterThan(600);
    expect(wrong).toEqual([]);
  });
});

describe('the card that fits', () => {
  const entry = (tracks: { title?: string; durationSec?: number }[], more: Partial<CatalogFolder> = {}): CatalogFolder => ({ title: 'Ronja', addedAt: 1, updatedAt: 1, tracks: tracks.map((t, i) => ({ file: `${String(i + 1).padStart(3, '0')}.mp3`, ...t })), ...more });
  const book = entry(run(8, (i) => `Kapitel ${i}`));

  it('only for the modes that take one title by chance', () => {
    expect(chapterCard({ mode: 1 }, book)).toEqual({ mode: 5, special: 0, special2: 0 });
    for (const mode of [2, 3, 4, 5, 8, 9, 10, 16]) expect(chapterCard({ mode, special: 1, special2: 8 }, book)).toBeUndefined();
    expect(chapterCard({ mode: 1 }, undefined)).toBeUndefined();
    expect(chapterCard({ mode: 1 }, entry(run(8, (i) => `Folge ${i}`, 2400)))).toBeUndefined();
  });

  it('a part of a folder is looked at and kept as that part', () => {
    const mixed = entry([...run(4, (i) => `Folge ${i}: x`, 2400), ...run(5, (i) => `Kapitel ${i}`)]);
    expect(chapterCard({ mode: 7, special: 5, special2: 9 }, mixed)).toEqual({ mode: 8, special: 5, special2: 9 });
    expect(chapterCard({ mode: 7, special: 1, special2: 4 }, mixed)).toBeUndefined();
  });

  it('many cards: one hint, each folder once; the button changes only these', () => {
    const c: Catalog = newCatalog('Box');
    for (const n of ['03', '07']) c.folders[n] = { ...structuredClone(book), title: `Buch ${n}`, card: { mode: 1 } };
    c.folders['09'] = entry(run(8, () => 'Lied'), { kind: 'musik', card: { mode: 1 } });
    c.folders['11'] = entry(run(8, (i) => `Folge ${i}: x`, 2400), { card: { mode: 1 } });
    c.extraCards = [
      { id: 'a', label: 'Titel 1 bis 4', folder: 3, mode: 7, special: 1, special2: 4 },
      { id: 'b', label: 'Meine Karte', folder: 3, mode: 7, special: 5, special2: 8 },
      { id: 'c', label: 'Hörspiel', folder: 11, mode: 1, special: 0, special2: 0 },
    ];
    const items = [
      ...[7, 3, 9, 11, 12].map((folder) => ({ key: `f${folder}`, folder, data: { folder, mode: 1, special: 0, special2: 0 } })),
      ...c.extraCards.map((x) => ({ key: x.id, extra: x, data: { folder: x.folder, mode: x.mode, special: x.special, special2: x.special2 } })),
      { key: 's', data: { folder: 0, mode: 1, special: 0, special2: 0 } },
    ].map((i) => ({ title: '', description: '', summary: '', problems: [], ...i })) as CardItem[];
    const hint = chapterHint(items, c)!;
    expect(hint.text).toBe('03 Buch 03, 07 Buch 07');
    // Whole folders and parts of one get different modes: the button names neither.
    expect(hint.button).toBe('In Reihenfolge spielen');
    expect(chapterHint(items.filter((i) => !i.extra), c)!.button).toBe('Hörbuch nehmen');
    expect(hint.items.map((i) => i.key)).toEqual(['f7', 'f3', 'a', 'b']);
    setChapterCards(c, hint.items, 'tng');
    expect([c.folders['03'], c.folders['07'], c.folders['09'], c.folders['11']].map((f) => f.card?.mode)).toEqual([undefined, undefined, 1, 1]);
    expect(c.extraCards.map((x) => [x.mode, x.special, x.special2, x.label])).toEqual([[8, 1, 4, 'Titel 1 bis 4'], [8, 5, 8, 'Meine Karte'], [1, 0, 0, 'Hörspiel']]);
    expect(chapterHint(items, null)).toBeUndefined();
    expect(chapterHint(items.filter((i) => i.key === 'a'), { folders: { '03': book } })!.button).toBe('Album von-bis nehmen');
  });

  it('many folders are named in one line', () => {
    const folders = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [p2(i + 1), { ...book, title: `B${i + 1}` }]));
    const items = Array.from({ length: 9 }, (_, i) => ({ data: { folder: i + 1, mode: 1, special: 0, special2: 0 } })) as CardItem[];
    expect(chapterHint(items, { folders })!.text).toBe('01 B1, 02 B2, 03 B3, 04 B4, 05 B5, 06 B6 und 3 weitere');
  });

  it('adding a story in parts as „Hörspiel“ leads to „Hörbuch“, not to one title by chance', () => {
    const draft = (title: string) => ({ source: { name: 'x.mp3', size: 1, read: async () => new Uint8Array() }, title, info: { durationSec: 300 } });
    expect(guessKind([1, 2, 3].map((n) => draft(`Teil ${n}`)) as never)).toBe('hoerspiel');
    expect(guessKind([1, 2, 3].map((n) => draft(`Folge ${n}`)) as never)).toBe('hoerspiel');
    expect(CONTENT_KINDS.filter((k) => k.defaultMode === 1 || k.defaultMode === 7)).toEqual([]);
  });
});
