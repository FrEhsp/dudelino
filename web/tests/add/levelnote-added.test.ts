// Audit 1b, M6: titles put at the end of a folder are named as new titles, not as the whole folder.
import { describe, expect, it } from 'vitest';
import { levelNote } from '../../src/features/add/session';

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
