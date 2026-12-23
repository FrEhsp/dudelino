import { describe, expect, it } from 'vitest';
import { buildShelf, newCatalog, touchFolder, type Catalog } from '../../src/core/tonuino/catalog';
import { checkHealth } from '../../src/core/tonuino/health';
import { scanSd } from '../../src/core/tonuino/sd';
import { folderChangeText, issueTitle, todoGroups } from '../../src/core/tonuino/todo';
import { memDir } from '../../src/platform/memory';

const album = (tracks: number, size = 1000) => Object.fromEntries(Array.from({ length: tracks }, (_, i) => [`${String(i + 1).padStart(3, '0')}.mp3`, size + i]));
const SOUNDS = { mp3: {}, advert: {} };

/** The card as Dudelino last saw it (`before`), and what lies on it now. */
async function box(before: Record<string, Record<string, number>>, now: Record<string, Record<string, number>>) {
  const c: Catalog = newCatalog('Lenas Box');
  const old = await scanSd(memDir({ ...before, ...SOUNDS }));
  for (const f of old.folders) {
    c.folders[f.name] = { title: `Album ${f.name}`, tracks: f.tracks.map((t) => ({ file: t.name, title: `Lied ${t.number}` })), addedAt: 1, updatedAt: 1 };
    touchFolder(c, f);
  }
  const scan = await scanSd(memDir({ ...now, ...SOUNDS }));
  return { shelf: buildShelf(scan, c), report: checkHealth(scan, { profile: 'tng' }), scan, c };
}

describe('„Noch zu tun“ in groups (Prüfung 22.12. B6)', () => {
  it('puts broken things first and folders with the same finding on one line', async () => {
    const before = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1).padStart(2, '0'), album(3)]));
    const now = Object.fromEntries(Object.keys(before).map((k) => [k, album(3, 2000)]));
    // Folder 12 lost its second title: broken, the box stops there.
    delete now['12']['002.mp3'];
    const { shelf, report } = await box(before, now);
    const g = todoGroups(shelf, report);
    const own = g.filter((x) => !x.kind.startsWith('system'));
    expect(own.map((x) => [x.kind, x.severity, x.title, x.items.length])).toEqual([
      ['gap', 'error', 'Titelnummern fehlen', 1],
      ['changed', 'warning', 'Außerhalb von Dudelino geändert', 11],
    ]);
    expect(own[0].items[0]).toMatchObject({ folder: 12, detail: 'Es fehlt Titel 002' });
    expect(own[1].items[0].detail).toBe('3 Titel ausgetauscht');
    // Everything broken stands before everything else.
    expect(g.findIndex((x) => x.severity === 'warning')).toBe(g.filter((x) => x.severity === 'error').length);
  });

  it('says what changed in the words the folder uses too', async () => {
    const { scan, c } = await box({ '01': album(4) }, { '01': { ...album(3), '003.mp3': 0, '005.mp3': 7, '006.mp3': 8 } });
    expect(folderChangeText(scan.folders[0], c.folders['01'])).toBe('2 neue Titel ohne Namen · Titel 4 nicht mehr da · eine leere Datei');
  });

  it('names one kind with different counts once, and what each folder has beside it', () => {
    const issue = (n: string, title: string) => ({ id: `empty-tracks:${n}`, severity: 'error' as const, title: `Ordner ${n}: ${title}`, detail: '', folder: Number(n) });
    const [g] = todoGroups([], { status: 'error', counts: { error: 2, warning: 0, info: 0 }, issues: [issue('03', 'eine leere Datei'), issue('05', '4 leere Dateien')] });
    expect(g.title).toBe('Leere Dateien');
    expect(g.items.map((i) => i.detail)).toEqual(['Eine leere Datei', '4 leere Dateien']);
  });

  it('leaves out what has a banner of its own and folders that get new numbers right now', async () => {
    const { shelf } = await box({ '01': album(2), '02': album(2) }, { '01': album(2, 5000), '02': album(2, 5000), '03': album(1) });
    const report = { status: 'error' as const, counts: { error: 1, warning: 0, info: 0 }, issues: [{ id: 'system-missing', severity: 'error' as const, title: 'Die Systemansagen fehlen', detail: '' }] };
    expect(todoGroups(shelf, report, { busy: new Set([1]), namesUnreadable: true }).map((g) => [g.kind, g.items.map((i) => i.folder)])).toEqual([['changed', [2]]]);
    expect(todoGroups(shelf, undefined, { interrupted: [2] }).map((g) => g.kind)).toEqual(['interrupted', 'changed', 'unknown']);
  });

  it('says nothing about folders whose files wait in a helper folder, also when they are gone from the card', async () => {
    const { shelf, report } = await box({ '01': album(3), '02': album(2), '03': album(2) }, { '01': { '001.mp3': 1000 }, '03': album(2) });
    expect(todoGroups(shelf, report, { busy: new Set([1, 2]) }).map((g) => g.kind)).toEqual(['system-outdated']);
  });

  it('calls an empty folder empty and brings its repair', async () => {
    const { shelf, report } = await box({}, { '04': album(1), '11': {}, '12': { 'bild.jpg': 5 } });
    expect(todoGroups(shelf, report).slice(1).map((g) => [g.kind, g.title, g.items.map((i) => [i.folder, i.issue?.fix?.kind])])).toEqual([
      ['unknown', 'Mit einem anderen Programm kopiert', [[4, undefined]]],
      ['empty', 'Ist leer', [[11, 'remove-empty-folder']]],
      ['no-audio', 'Enthält keine Audiodateien', [[12, undefined]]],
    ]);
  });

  it('takes the folder off an issue title', () => {
    expect(issueTitle({ title: 'Ordner 05: Titelnummern fehlen', folder: 5 })).toBe('Titelnummern fehlen');
    expect(issueTitle({ title: 'Ordner 05 hat mehr als 255 Titel', folder: 5 })).toBe('Hat mehr als 255 Titel');
    expect(issueTitle({ title: 'Eine Änderung wurde unterbrochen' })).toBe('Eine Änderung wurde unterbrochen');
  });
});
