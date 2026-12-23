import { describe, expect, it } from 'vitest';
import { planFix } from '../../src/core/tonuino/repair';
import { scanSd } from '../../src/core/tonuino/sd';
import { memDir } from '../../src/platform/memory';

const nr = (n: number) => `${String(n).padStart(3, '0')}.mp3`;
async function plan(files: string[]) {
  const scan = await scanSd(memDir({ '02': Object.fromEntries(files.map((f) => [f, 'x'])) }));
  return planFix(scan, { kind: 'number-unnumbered', folder: 2 }, { pureNumbers: true });
}

describe('no number left in a folder (W9)', () => {
  it('says what helps when it holds 255 titles', async () => {
    const p = await plan([...Array.from({ length: 255 }, (_, i) => nr(i + 1)), 'mehr.mp3']);
    expect(p.steps).toEqual([]);
    expect(p.leftovers).toEqual(['02/mehr.mp3: kein Platz mehr im Ordner.', 'Ein Ordner fasst 255 Titel. Einige in einen anderen Ordner verschieben, dann noch einmal „Nummern vergeben“.']);
  });
  it('points to the gaps when they take the numbers', async () => {
    const p = await plan([nr(1), nr(255), 'mehr.mp3']);
    expect(p.leftovers[1]).toBe('In der Nummerierung sind Lücken. Erst „Lücken schließen“, dann noch einmal „Nummern vergeben“.');
  });
});
