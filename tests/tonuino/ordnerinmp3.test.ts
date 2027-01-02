// Titel-Ordner in mp3/ oder advert/ (Forum 2223, 2266, 9030, 11097): die Box findet sie dort nicht, und neue Ansagen ersetzen beide Ordner ganz.
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { memDir, memTreeNames } from '../../src/platform/memory';
import { checkHealth, type HealthContext } from '../../src/core/tonuino/health';
import { executePlan, planFix, repairAll, touchedFolders } from '../../src/core/tonuino/repair';
import { scanSd } from '../../src/core/tonuino/sd';
import { installSystemSounds, readSoundPackage } from '../../src/core/tonuino/soundsinstall';

const ctx: HealthContext = { profile: 'tng', trustsDirectoryOrder: true };
const inner = (r: ReturnType<typeof checkHealth>) => r.issues.filter((i) => i.id.startsWith('inner-folder:'));

describe('Ordner mit Titeln in mp3 oder advert', () => {
  it('werden gemeldet und mit einem Klick neben mp3 gelegt', async () => {
    const root = memDir({ mp3: { '0001.mp3': 1, '01': { '001.mp3': 5, '002.mp3': 6 }, leer: {} }, advert: { '0001.mp3': 1 } });
    const scan = await scanSd(root);
    const [issue, ...more] = inner(checkHealth(scan, ctx));
    expect(more).toEqual([]);
    expect(issue).toMatchObject({ severity: 'error', title: 'Ordner „01“ liegt im Ordner mp3', items: ['mp3/01/'], fix: { kind: 'move-folder-out', dir: 'mp3', name: '01', to: 1 } });
    const plan = planFix(scan, issue.fix!);
    expect((await executePlan(root, plan)).error).toBeUndefined();
    expect(touchedFolders(plan.steps)).toEqual([1]);
    expect(await memTreeNames(root)).toEqual({ mp3: { '0001.mp3': 1, leer: {} }, advert: { '0001.mp3': 1 }, '01': { '001.mp3': 5, '002.mp3': 6 } });
    expect(inner(checkHealth(await scanSd(root), ctx))).toEqual([]);
  });

  it('auch mit „Alles reparieren“, falsch benannte gleich unter dem richtigen Namen', async () => {
    const root = memDir({ mp3: { '0001.mp3': 1, '2': { '001.mp3': 5 }, '003': { '001.mp3': 7 } }, advert: {} });
    await repairAll(root, (s) => checkHealth(s, ctx));
    expect(await memTreeNames(root)).toMatchObject({ mp3: { '0001.mp3': 1 }, '02': { '001.mp3': 5 }, '03': { '001.mp3': 7 } });
  });

  it('bleiben liegen, wenn es die Nummer oben schon gibt', async () => {
    const root = memDir({ mp3: { '0001.mp3': 1, '01': { '001.mp3': 5 } }, advert: {}, '01': { '001.mp3': 9 } });
    const [issue] = inner(checkHealth(await scanSd(root), ctx));
    expect(issue.fix).toBeUndefined();
    expect(issue.detail).toContain('zum Beispiel „02“');
  });

  it('gehen beim Aufspielen neuer Ansagen nicht verloren', async () => {
    const z = new JSZip();
    z.file('mp3/0001.mp3', new Uint8Array(3));
    z.file('advert/0001.mp3', new Uint8Array(4));
    const pkg = await readSoundPackage(await z.generateAsync({ type: 'uint8array' }));
    const tree = { mp3: { '0001.mp3': 1, '01': { '001.mp3': 5 } }, advert: { '0001.mp3': 1 } };
    const root = memDir(tree);
    await expect(installSystemSounds(root, pkg)).rejects.toThrow(/mp3\/01/);
    expect(await memTreeNames(root)).toEqual(tree);
    // Ansagen, die eine Ebene zu tief entpackt wurden, werden ersetzt.
    const deep = memDir({ mp3: { mp3: { '0001.mp3': 1 } }, advert: { '0001.mp3': 1 } });
    await installSystemSounds(deep, pkg);
    expect(await memTreeNames(deep)).toEqual({ mp3: { '0001.mp3': 3 }, advert: { '0001.mp3': 4 } });
  });
});
