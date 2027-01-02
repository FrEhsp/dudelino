// 000.mp3 (Forum 9732#27: stille Datei mit Absicht) und Nummern über 255 (Forum 10439#2, 61#15).
import { describe, expect, it } from 'vitest';
import { memDir, memTreeNames, type MemTree } from '../../src/platform/memory';
import { checkHealth, type HealthContext } from '../../src/core/tonuino/health';
import { isAutoFixable, executePlan, planFix, planReorder, repairAll } from '../../src/core/tonuino/repair';
import { scanSd } from '../../src/core/tonuino/sd';

const ctx: HealthContext = { profile: 'tng', trustsDirectoryOrder: true };
const nr = (n: number) => `${String(n).padStart(3, '0')}.mp3`;
const tracks = (from: number, to: number): MemTree => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [nr(from + i), 1]));
const of = (r: ReturnType<typeof checkHealth>) => r.issues.filter((i) => i.folder !== undefined);
const order = async (root: ReturnType<typeof memDir>, f: string) => (await (await root.dir(f)).list()).map((e) => e.name);

describe('000.mp3', () => {
  it('bleibt bei „Alles reparieren“ liegen und wird nur erklärt', async () => {
    const root = memDir({ '01': { '000.mp3': 9, '001.mp3': 1, '003.mp3': 3, 'Lied.mp3': 4 } });
    const report = checkHealth(await scanSd(root), ctx);
    expect(of(report).map((i) => i.id).sort()).toEqual(['gap:01', 'unnumbered:01', 'zero:01']);
    expect(report.issues.find((i) => i.id === 'unnumbered:01')!.items).toEqual(['01/Lied.mp3']);
    const zero = report.issues.find((i) => i.id === 'zero:01')!;
    expect(zero.severity).toBe('info');
    expect(isAutoFixable({ ...zero, severity: 'warning' })).toBe(false);
    await repairAll(root, (s) => checkHealth(s, ctx));
    expect(((await memTreeNames(root)) as Record<string, MemTree>)['01']).toMatchObject({ '000.mp3': 9, '001.mp3': 1, '002.mp3': 3, '003.mp3': expect.anything() });
  });

  it('ein ganzer Titel unter 000 ist eine Warnung und geht auf Wunsch ans Ende', async () => {
    const root = memDir({ '01': { '000.mp3': 400 * 1024, '001.mp3': 1 } });
    const scan = await scanSd(root);
    const [issue] = of(checkHealth(scan, ctx));
    expect(issue).toMatchObject({ id: 'zero:01', severity: 'warning' });
    await executePlan(root, planFix(scan, issue.fix!));
    expect(await order(root, '01')).toEqual(['002.mp3', '001.mp3']);
  });

  it('liegt nach dem Ordnen vorn', async () => {
    const root = memDir({ '01': { '002.mp3': 2, '001.mp3': 1, '000.mp3': 9 } });
    await executePlan(root, planFix(await scanSd(root), { kind: 'rebuild-order', folder: 1 }));
    expect(await order(root, '01')).toEqual(['000.mp3', '001.mp3', '002.mp3']);
    await executePlan(root, planReorder((await scanSd(root)).folders[0], ['002.mp3', '001.mp3'], { pureNumbers: true }));
    expect(((await memTreeNames(root)) as Record<string, MemTree>)['01']).toEqual({ '000.mp3': 9, '001.mp3': 2, '002.mp3': 1 });
    expect((await order(root, '01'))[0]).toBe('000.mp3');
  });
});

describe('mehr als 255 Titel', () => {
  it('heißt so, statt „ohne Nummer“ mit einer Reparatur, die nichts tut', async () => {
    const report = checkHealth(await scanSd(memDir({ '01': tracks(1, 300) })), ctx);
    expect(of(report).map((i) => i.id)).toEqual(['too-many:01']);
    expect(of(report)[0]).toMatchObject({ severity: 'error', itemsTotal: 45 });
    expect(of(report)[0].items![0]).toBe('01/256.mp3');
  });

  it('mit Platz im Ordner bekommen hohe Nummern weiter eine neue', async () => {
    const root = memDir({ '01': { ...tracks(1, 3), ...tracks(300, 301) } });
    expect(of(checkHealth(await scanSd(root), ctx)).map((i) => i.id)).toEqual(['unnumbered:01']);
    await repairAll(root, (s) => checkHealth(s, ctx));
    expect(Object.keys(((await memTreeNames(root)) as Record<string, MemTree>)['01']).sort()).toEqual([1, 2, 3, 4, 5].map(nr));
  });
});
