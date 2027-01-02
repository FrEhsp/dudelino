/**
 * The sticker recipes: folders with typical traps in their tags (a song title
 * in the artist field, a web address before the album, the reader or no one as
 * artist) and every recommendation in "Entdecken" find their work in
 * src/core/stickers/works.ts.
 */
import { describe, expect, it } from 'vitest';
import { recognizeWork, WORKS } from '../../src/core/stickers/works';
import type { FolderFacts } from '../../src/core/covers/recognize';
import { recommendations } from '../../src/core/sources/filter';
import type { SourceIndex } from '../../src/core/sources/types';
import snapshot from '../../sources/snapshot/index-v1.json';
import catalog from '../../sources/catalog.json';

/** Track artists of a folder: mostly the album's artist, one guest in between. */
const by = (artist: string, n = 4) => Array.from({ length: n }, (_, i) => ({ title: `Titel ${i + 1}`, artist: i === 2 ? 'feat. Gäste' : artist }));

/** Folder facts with the traps they come with, and the work they belong to. */
const CASES: readonly [trap: string, facts: FolderFacts, work: string][] = [
  ['the series only in the title', { title: 'Bibi Blocksberg – Der Hexenbesen (Soundtrack)' }, 'bibi-blocksberg'],
  ['the reader as artist', { title: 'Das kleine Gespenst – Hörspiel', artist: 'Eine Sprecherin' }, 'das-kleine-gespenst'],
  ['a web address before the title', { title: 'Beispielseite.Com - Eule Findet Den Beat (Musik-Hörspiel)' }, 'eule-findet-den-beat'],
  ['a song title as artist', { title: 'Die 30 besten Bewegungslieder', artist: 'Hopp, hopp, das Pferdchen' }, 'simone-sommerland'],
  ['a song title as artist, a known album', { title: 'Winterkinder', artist: 'Schnee auf dem Dach' }, 'rolf-zuckowski'],
  ['the artist only in the tracks', { title: 'Lieder vom Dachboden', artist: 'Guten Morgen, Sonne', tracks: by('Sven van Thom') }, 'sven-van-thom'],
  ['only the artist names the work', { title: 'Lieder für den Sommer', artist: 'Rolf Zuckowski' }, 'rolf-zuckowski'],
  ['a date before the title', { title: '(1999-01-01) The Very Best Of The Doors' }, 'the-doors'],
  ['various artists', { title: 'Unter meinem Bett 3', artist: 'Diverse Interpreten' }, 'unter-meinem-bett'],
  ['no artist at all', { title: 'Barbie The Album' }, 'barbie'],
  ['an author written with initials', { title: 'Der Hobbit', tracks: by('J.R.R. Tolkien', 6) }, 'der-hobbit'],
  ['a subtitle', { title: 'Der Räuber Hotzenplotz – Das Hörspiel', artist: 'Preußler' }, 'raeuber-hotzenplotz'],
];

describe('the recipes of well-known works', () => {
  it.each(CASES)('are found with %s', (_trap, facts, work) => {
    expect(WORKS.some((w) => w.id === work)).toBe(true);
    expect(recognizeWork(facts)?.id).toBe(work);
  });

  it('finds them also from the cleaned names the app shows (album artist, no web addresses)', () => {
    const clean: [FolderFacts, string][] = [
      [{ title: 'Lieder vom Dachboden', artist: 'Sven van Thom' }, 'sven-van-thom'],
      [{ title: 'Tanz den Spatz', artist: 'Sven van Thom' }, 'sven-van-thom'],
      [{ title: 'Chansons du soir', artist: 'Zaz' }, 'zaz'],
      [{ title: 'Eule findet den Beat (Musik-Hörspiel)', artist: 'Eule findet den Beat' }, 'eule-findet-den-beat'],
      [{ title: 'Unter meinem Bett 2', artist: 'Diverse Interpreten' }, 'unter-meinem-bett'],
      [{ title: 'Party am Herd', artist: 'Zaches & Zinnober' }, 'zaches-und-zinnober'],
      [{ title: 'Winterkinder', artist: 'Rolf Zuckowski' }, 'rolf-zuckowski'],
      [{ title: 'The Concert', artist: 'Simon and Garfunkel' }, 'simon-und-garfunkel'],
      [{ title: 'Der Hobbit', artist: 'J. R. R. Tolkien' }, 'der-hobbit'],
    ];
    for (const [f, work] of clean) expect(recognizeWork(f)?.id, f.title).toBe(work);
  });

  it('leaves a band to the cover where the albums of a work look different, and fixes it where one cover is the work', () => {
    const band = (title: string, artist?: string) => recognizeWork({ title, artist })!.band;
    expect(band('Greatest Songs', 'The Beatles')).toBe('cover');
    expect(band('Lieder für den Sommer', 'Rolf Zuckowski')).toBe('cover');
    expect(band('Zehn kleine Zappelmänner')).toBe('#d61b76');
    expect(band('Barbie The Album')).toBe('#e0218a');
    // The sky blue of the Silberfisch frame.
    expect(band('Der Räuber Hotzenplotz – Das Hörspiel', 'Preußler')).toBe('#30a7df');
  });
});

const index = snapshot as unknown as SourceIndex;
const featured = index.entries.filter((e) => e.featured);

describe('the recipes for the recommendations in "Entdecken"', () => {
  it('cover every recommended source and every story in it', () => {
    expect(featured.length).toBeGreaterThanOrEqual(11);
    const missing: string[] = [];
    for (const e of featured) {
      for (const it of e.items) {
        // A folder added from "Entdecken" carries the story's title and where it came from.
        const f: FolderFacts = { title: it.title, origins: [{ entry: e.id, series: e.title, title: it.title }] };
        if (!recognizeWork(f)) missing.push(`${e.id}: ${it.title}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('cover every pick the page shows, for every kind', () => {
    const picks = recommendations(index);
    expect(picks.length).toBeGreaterThan(20);
    for (const category of ['hoerspiel', 'hoerbuch', 'lied'] as const) picks.push(...recommendations(index, { category }));
    for (const r of picks) {
      const it = r.item ?? r.items[0];
      expect(recognizeWork({ title: r.story ?? it.title, origins: [{ entry: r.entry.id, series: r.entry.title, title: it.title }] }), `${r.entry.id}: ${it.title}`).not.toBeNull();
    }
  });

  it('knows the recommended shows by name too, as when the files come without their origin', () => {
    const named: [string, string][] = [
      ['MausHörspiel kurz: Flattervogelfest', 'maushoerspiel'],
      ['Ohrenbär: Geistchen und Eule im Nachtwald', 'ohrenbaer'],
      ['Mucks Wüstenfuchs: Auf dem Bauernhof', 'mucks-wuestenfuchs'],
      ['Die Mumins: Komet im Mumintal (1/4)', 'die-mumins'],
      ['Die Pfefferkörner – Die Kakao-Krake', 'die-pfefferkoerner'],
      ['Dr. Brumm geht tanzen', 'dr-brumm'],
      ['Meister Eder und sein Pumuckl: Pumuckl im Zoo', 'pumuckl'],
      ['Unser Sandmännchen: Der einsame Hausschuh', 'sandmaennchen'],
      ['Der kleine Prinz und seine Freunde: Pfeifstern', 'der-kleine-prinz'],
    ];
    for (const [title, work] of named) expect(recognizeWork({ title })?.id, title).toBe(work);
  });

  it('names every recommended source of the editors’ list by its id, so a story finds its show whatever its title', () => {
    const ids = new Set(WORKS.flatMap((w) => w.erkennen.entdecken ?? []));
    const picked = catalog.entries.filter((e) => 'featured' in e && e.featured).map((e) => e.id);
    expect(picked.length).toBe(featured.length);
    expect(picked.filter((id) => !ids.has(id))).toEqual([]);
  });
});
