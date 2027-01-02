import { describe, expect, it } from 'vitest';
import { newCatalog, touchFolder } from '../../src/core/tonuino/catalog';
import { planFix } from '../../src/core/tonuino/repair';
import { scanSd } from '../../src/core/tonuino/sd';
import { memDir } from '../../src/platform/memory';

/** The renames planned for the files of folder 06 that have no number; `before` is how the list knows it. */
async function names(before: Record<string, number>, now: Record<string, number>) {
  const c = newCatalog('Box');
  const old = (await scanSd(memDir({ '06': before }))).folders[0];
  c.folders['06'] = { title: 'Album', tracks: old.tracks.map((t) => ({ file: t.name, title: `Lied ${t.number}` })), addedAt: 1, updatedAt: 1 };
  touchFolder(c, old);
  const plan = planFix(await scanSd(memDir({ '06': now })), { kind: 'number-unnumbered', folder: 6 }, { pureNumbers: true, catalog: c });
  return plan.summary.filter((l) => l.includes('→'));
}

describe('files without a number (regal 5)', () => {
  it('give a title renamed elsewhere its old place back', async () => {
    expect(await names({ '001.mp3': 11, '002.mp3': 12, '003.mp3': 13 }, { 'lied.mp3': 11, '002.mp3': 12, '003.mp3': 13, 'neu.mp3': 50 })).toEqual(['lied.mp3 → 001.mp3', 'neu.mp3 → 004.mp3']);
    // The last one gone: nobody else gets its number.
    expect(await names({ '001.mp3': 11, '002.mp3': 12 }, { '001.mp3': 11, 'a.mp3': 50, 'lied.mp3': 12 })).toEqual(['a.mp3 → 003.mp3', 'lied.mp3 → 002.mp3']);
  });

  it('put a file at the end when it is not clear which title it was', async () => {
    expect(await names({ '001.mp3': 11, '002.mp3': 11, '003.mp3': 13 }, { 'lied.mp3': 11, '003.mp3': 13 })).toEqual(['lied.mp3 → 004.mp3']);
    expect(await names({ '001.mp3': 11, '003.mp3': 13 }, { 'a.mp3': 11, 'b.mp3': 11, '003.mp3': 13 })).toEqual(['a.mp3 → 004.mp3', 'b.mp3 → 005.mp3']);
  });
});
