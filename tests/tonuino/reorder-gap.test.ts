import { describe, expect, it } from 'vitest';
import { applyPlanToCatalog, newCatalog, touchFolder, trackRows } from '../../src/core/tonuino/catalog';
import { executePlan, planFix, planReorder } from '../../src/core/tonuino/repair';
import { parseTempDir, scanSd } from '../../src/core/tonuino/sd';
import { memDir } from '../../src/platform/memory';

describe('planReorder in a folder with a gap', () => {
  it('gives the track that moves up its own title, not the one of the missing file', async () => {
    const root = memDir({ '05': { '001.mp3': 1, '002.mp3': 2, '004.mp3': 4, '005.mp3': 5 } });
    const c = newCatalog();
    c.folders['05'] = { title: 'X', tracks: [1, 2, 3, 4, 5].map((n) => ({ file: `00${n}.mp3`, title: `Echt ${n}`, durationSec: n })), addedAt: 0, updatedAt: 0 };
    const scan = await scanSd(root);
    const plan = planReorder(scan.folders[0], ['002.mp3', '001.mp3', '004.mp3', '005.mp3'], { pureNumbers: true });
    // As the app does it: the catalog is written at the commit, the steps after it follow at the end.
    const at = plan.commitAt!;
    applyPlanToCatalog(c, plan, plan.steps.slice(0, at + 1));
    c.folders['05'].renumbered = true;
    applyPlanToCatalog(c, plan, plan.steps.slice(at));
    expect((await executePlan(root, plan)).error).toBeUndefined();
    const after = await scanSd(root);
    touchFolder(c, after.folders[0]);
    expect(trackRows(after.folders[0], c.folders['05']).map((r) => [r.file, r.title, r.size])).toEqual([
      ['001.mp3', 'Echt 2', 2],
      ['002.mp3', 'Echt 1', 1],
      ['003.mp3', 'Echt 4', 4],
      ['004.mp3', 'Echt 5', 5],
    ]);
  });

  it('does the same when the whole plan is noted at once', async () => {
    const root = memDir({ '05': { '001.mp3': 1, '002.mp3': 2, '004.mp3': 4 } });
    const c = newCatalog();
    c.folders['05'] = { title: 'X', tracks: [1, 2, 3, 4].map((n) => ({ file: `00${n}.mp3`, title: `Echt ${n}` })), addedAt: 0, updatedAt: 0 };
    const plan = planReorder((await scanSd(root)).folders[0], ['001.mp3', '002.mp3', '004.mp3'], { pureNumbers: true });
    applyPlanToCatalog(c, plan);
    await executePlan(root, plan);
    const after = await scanSd(root);
    touchFolder(c, after.folders[0]);
    expect(trackRows(after.folders[0], c.folders['05']).map((r) => r.title)).toEqual(['Echt 1', 'Echt 2', 'Echt 4']);
  });
});

describe('a reorder stopped between the list and its marker', () => {
  it('goes on to the new numbers, which the titles and the cards have already', async () => {
    const root = memDir({ '05': { '001.mp3': 1, '002.mp3': 2, '003.mp3': 3 } });
    const c = newCatalog();
    c.folders['05'] = { title: 'X', tracks: [1, 2, 3].map((n) => ({ file: `00${n}.mp3`, title: `Echt ${n}` })), addedAt: 0, updatedAt: 0 };
    const plan = planReorder((await scanSd(root)).folders[0], ['003.mp3', '001.mp3', '002.mp3'], { pureNumbers: true });
    // The list is written just before the marker: the card is pulled in between.
    await executePlan(root, { ...plan, steps: plan.steps.slice(0, plan.commitAt) });
    applyPlanToCatalog(c, plan, plan.steps.slice(0, plan.commitAt! + 1));
    c.folders['05'].renumbered = true;
    const scan = await scanSd(root);
    const folder = scan.tempDirs[0].folder ?? undefined;
    expect(parseTempDir(scan.tempDirs[0].name)).toBe(5);
    const recover = planFix(scan, { kind: 'recover-temp', folder } as Parameters<typeof planFix>[1], { catalog: c });
    expect((await executePlan(root, recover)).error).toBeUndefined();
    applyPlanToCatalog(c, recover);
    const after = await scanSd(root);
    touchFolder(c, after.folders[0]);
    expect(trackRows(after.folders[0], c.folders['05']).map((r) => [r.file, r.title, r.size])).toEqual([
      ['001.mp3', 'Echt 3', 3],
      ['002.mp3', 'Echt 1', 1],
      ['003.mp3', 'Echt 2', 2],
    ]);
  });
});
