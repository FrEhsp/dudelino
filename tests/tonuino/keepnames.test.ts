import { expect, it } from 'vitest';
import { buildSmallId3, readTags } from '../../src/core/audio/id3';
import { memDir } from '../../src/platform/memory';
import { executePlan, planFix } from '../../src/core/tonuino/repair';
import { scanSd } from '../../src/core/tonuino/sd';
import type { FixAction } from '../../src/core/tonuino/health';

const sound = new Uint8Array(2000).fill(7);
const mp3 = (title?: string) => { const tag = title ? buildSmallId3({ title }) : new Uint8Array(0); const out = new Uint8Array(tag.length + sound.length); out.set(tag); out.set(sound, tag.length); return out; };

/** Runs one repair with pure numbers; the titles in the files afterwards. */
async function titles(files: Record<string, Uint8Array>, kind: 'number-unnumbered' | 'resolve-duplicates' | 'close-gaps', pureNumbers = true) {
  const root = memDir({ '01': files });
  const plan = planFix(await scanSd(root), { kind, folder: 1 } as FixAction, { pureNumbers });
  expect((await executePlan(root, plan)).error).toBeUndefined();
  const dir = await root.dir('01');
  const out: Record<string, string | undefined> = {};
  for (const t of (await scanSd(root)).folders[0].tracks) out[t.name] = (await readTags(await dir.source(t.name))).tags.title;
  return { out, plan };
}

it('numbering keeps the name of a file as its title, unless it has one', async () => {
  const { out, plan } = await titles({ '001.mp3': mp3('Eins'), 'Das_Lied.mp3': mp3(), 'datei.mp3': mp3('Richtig') }, 'number-unnumbered');
  expect(out).toEqual({ '001.mp3': 'Eins', '002.mp3': 'Das Lied', '003.mp3': 'Richtig' });
  expect(plan.summary).toHaveLength(3);
});

it('moving doubles to the end keeps the words of their names', async () => {
  const { out } = await titles({ '001.mp3': mp3('Eins'), '001_Startsound.mp3': mp3() }, 'resolve-duplicates');
  expect(out).toEqual({ '001.mp3': 'Eins', '002.mp3': 'Startsound' });
});

it('closing gaps keeps the words too and counts only the titles', async () => {
  const { out, plan } = await titles({ '001.mp3': mp3('Eins'), '003_Mond.mp3': mp3(), '005.mp3': mp3('Drei') }, 'close-gaps');
  expect(out).toEqual({ '001.mp3': 'Eins', '002.mp3': 'Mond', '003.mp3': 'Drei' });
  expect(plan.summary[0]).toMatch(/^2 Titel rücken/);
});

it('writes no titles when the names keep their words', async () => {
  const { plan } = await titles({ '001.mp3': mp3('Eins'), '003_Mond.mp3': mp3() }, 'close-gaps', false);
  expect(plan.steps.map((s) => s.op)).toEqual(['rename']);
});
