// Audit 1b, M6: titles put at the end of a folder are named as new titles, not as the whole folder.
import { describe, expect, it } from 'vitest';
import { levelNote, strayAfterStop } from '../../src/features/add/session';

describe('levelNote for titles added to a folder', () => {
  it('names the new titles, not the folder', () => {
    expect(levelNote([{ title: 'Tanz mit dem Igel', db: 3, added: true }, { title: 'Waldlieder', db: -1.5 }])).toBe(
      'Gleiche Lautstärke: neue Titel in „Tanz mit dem Igel“ etwas lauter gemacht, „Waldlieder“ etwas leiser gemacht.',
    );
  });
  it('says „der neue Titel“ for one title (audit 1, EG5)', () => {
    expect(levelNote([{ title: 'Geburtstag im Zoo', db: 3, added: true, count: 1 }])).toBe('Gleiche Lautstärke: der neue Titel in „Geburtstag im Zoo“ etwas lauter gemacht.');
  });
  it('stays as it was for new albums', () => {
    expect(levelNote([{ title: 'Waldlieder', db: 0 }])).toBe('Gleiche Lautstärke: „Waldlieder“ passte schon.');
  });
});

describe('strayAfterStop (audit 1, PG1)', () => {
  const folder = (tracks: { number: number; size: number }[]) => ({ tracks: tracks.map((t) => ({ ...t, name: `${String(t.number).padStart(3, '0')}.mp3` })) }) as never;
  it('takes the empty file right after the last title that arrived', () => {
    expect(strayAfterStop({ resume: { last: 2 } } as never, folder([{ number: 1, size: 9 }, { number: 2, size: 9 }, { number: 3, size: 0 }])).map((t) => t.name)).toEqual(['003.mp3']);
  });
  it('leaves a file with bytes, a file further on, and a run that did not stop', () => {
    expect(strayAfterStop({ resume: { last: 2 } } as never, folder([{ number: 1, size: 9 }, { number: 2, size: 9 }, { number: 3, size: 5 }]))).toEqual([]);
    expect(strayAfterStop({ resume: { last: 2 } } as never, folder([{ number: 3, size: 0 }, { number: 4, size: 9 }]))).toEqual([]);
    expect(strayAfterStop({} as never, folder([{ number: 3, size: 0 }]))).toEqual([]);
  });

  it('says when every song got its own change', () => {
    expect(levelNote([{ title: 'Partylieder', db: 0, each: true }, { title: 'Waldlieder', db: -2 }])).toBe('Gleiche Lautstärke: „Partylieder“ Titel für Titel angeglichen, „Waldlieder“ etwas leiser gemacht.');
    expect(levelNote(Array(7).fill({ title: 'y', db: 0, each: true }))).toBe('Gleiche Lautstärke: 7 Alben Titel für Titel angeglichen.');
  });
});
