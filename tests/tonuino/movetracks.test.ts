/**
 * "In anderen Ordner …" (movetracks.ts, moveRun.ts): what the plan refuses,
 * where tracks, titles and cards end up, and that a run cut off at any point
 * never loses a track.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { card, platform, rescan } from '../../src/app/state';
import { loadCatalog, newCatalog, type Catalog, type ExtraCard } from '../../src/core/tonuino/catalog';
import { cardAfterDelete, cardsAfterMove, moveTargets, newMoveTarget, planMove } from '../../src/core/tonuino/movetracks';
import { packBlocker } from '../../src/core/tonuino/pack';
import { executePlan, planFix } from '../../src/core/tonuino/repair';
import { isOutOfOrder, scanSd } from '../../src/core/tonuino/sd';
import { moveOnCard } from '../../src/features/box/moveRun';
import { memDir, type MemTree } from '../../src/platform/memory';
import type { Dir, Platform, WriteOptions } from '../../src/platform/types';

/** The content says which track it is: folder * 10 + number. */
const bytes = (folder: number, n: number) => new Uint8Array(30 + n).fill(folder * 10 + n);
function tracks(folder: number, numbers: number[]): MemTree {
  const out: MemTree = {};
  for (const n of numbers) out[`${String(n).padStart(3, '0')}.mp3`] = bytes(folder, n);
  return out;
}
const tree = (): MemTree => ({ '02': tracks(2, [1, 2, 3, 4]), '05': tracks(5, [1, 2]), '07': tracks(7, [1]) });
const TITLES: Record<number, string> = { 21: 'Zwei A', 22: 'Zwei B', 23: 'Zwei C', 24: 'Zwei D', 51: 'Fünf A', 52: 'Fünf B', 71: 'Sieben A' };
function catalogOf(t: MemTree): Catalog {
  const c = newCatalog('Box', 'tng');
  for (const [name, files] of Object.entries(t)) {
    c.folders[name] = {
      title: `Album ${name}`, artist: `Wer ${name}`, kind: 'musik', addedAt: 0, updatedAt: 0,
      tracks: Object.entries(files as MemTree).map(([file, b]) => ({ file, title: TITLES[(b as Uint8Array)[0]], durationSec: 60, size: (b as Uint8Array).length })),
    };
  }
  return c;
}
async function open(root: Dir, c: Catalog | null) {
  platform.value = { kind: 'web', os: 'linux', volumes: { info: async () => ({}) } } as unknown as Platform;
  card.value = { volume: { id: 'sd', label: 'SD', root, info: {}, canEject: false }, status: 'ready', scan: await scanSd(root), catalog: c, catalogOnCard: true, covers: new Map(), coverUrls: new Map(), info: {} } as never;
  await rescan();
}
const plan = (from: number, files: string[], to: number, more = {}) => planMove({ scan: card.value!.scan!, catalog: card.value!.catalog!, from, files, to, pureNumbers: true, ...more });
/** Folder → [content, title] of its tracks in order. */
async function look(root: Dir, c: Catalog | null) {
  const scan = await scanSd(root);
  const out: Record<string, [number, string | undefined][]> = {};
  for (const f of scan.folders) {
    const d = await root.dir(f.name);
    out[f.name] = [];
    for (const t of f.tracks) out[f.name].push([(await d.read(t.name))[0], c?.folders[f.name]?.tracks.find((x) => x.file === t.name)?.title]);
  }
  return { scan, out };
}
const named = (...l: number[]) => l.map((n) => [n, TITLES[n]]);

beforeEach(() => {
  card.value = null;
});

describe('moving tracks into another folder', () => {
  it('behind the tracks there; both folders without a gap; titles and lengths go along', async () => {
    const root = memDir(tree());
    await open(root, catalogOf(tree()));
    const out = await moveOnCard(plan(2, ['002.mp3', '004.mp3'], 5));
    expect(out).toEqual({ cards: 0 });
    const { scan, out: now } = await look(root, card.value!.catalog!);
    expect(now).toEqual({ '02': named(21, 23), '05': named(51, 52, 22, 24), '07': named(71) });
    expect(scan.folders.map((f) => f.tracks.map((t) => t.number))).toEqual([[1, 2], [1, 2, 3, 4], [1]]);
    expect(scan.folders.some((f) => isOutOfOrder(f.tracks))).toBe(false);
    expect(scan.tempDirs).toEqual([]);
    expect(scan.rootJunk).toEqual([]);
    const onCard = (await loadCatalog(root))!;
    expect(onCard.folders['05'].tracks.map((t) => [t.file, t.title, t.durationSec])).toEqual([['001.mp3', 'Fünf A', 60], ['002.mp3', 'Fünf B', 60], ['003.mp3', 'Zwei B', 60], ['004.mp3', 'Zwei D', 60]]);
    expect(onCard.folders['02'].tracks.map((t) => t.title)).toEqual(['Zwei A', 'Zwei C']);
  });

  it('into a new folder: it gets the name, and kind and artist of the old one', async () => {
    const root = memDir(tree());
    await open(root, catalogOf(tree()));
    expect(newMoveTarget(card.value!.scan!, card.value!.catalog!)).toBe(1);
    const p = plan(2, ['001.mp3'], 1);
    expect(p.created).toBe(true);
    expect((await moveOnCard(p, { title: ' Neues ' })).error).toBeUndefined();
    const { out } = await look(root, card.value!.catalog!);
    expect(out).toEqual({ '01': named(21), '02': named(22, 23, 24), '05': named(51, 52), '07': named(71) });
    expect(card.value!.catalog!.folders['01']).toMatchObject({ title: 'Neues', kind: 'musik', artist: 'Wer 02' });
  });

  it('all tracks: the old folder stays, empty, as after deleting them', async () => {
    const root = memDir(tree());
    await open(root, catalogOf(tree()));
    expect((await moveOnCard(plan(7, ['001.mp3'], 5))).error).toBeUndefined();
    const { out } = await look(root, card.value!.catalog!);
    expect(out['07']).toEqual([]);
    expect(out['05']).toEqual(named(51, 52, 71));
  });

  it('closes a gap the target had, and titles only the folder page knows go along', async () => {
    const t: MemTree = { '02': tracks(2, [1, 2]), '05': tracks(5, [1, 3]) };
    const root = memDir(t);
    const c = catalogOf(t);
    c.folders['02'].tracks = [];
    c.folders['05'].tracks[1].title = 'Fünf C';
    await open(root, c);
    const rows = [{ file: '001.mp3', title: 'Gezeigt 1' }, { file: '002.mp3', title: 'Gezeigt 2', durationSec: 9 }];
    expect((await moveOnCard(plan(2, ['002.mp3'], 5), { rows })).error).toBeUndefined();
    const { scan, out } = await look(root, card.value!.catalog!);
    expect(out).toEqual({ '02': [[21, 'Gezeigt 1']], '05': [[51, 'Fünf A'], [53, 'Fünf C'], [22, 'Gezeigt 2']] });
    expect(scan.folders[1].tracks.map((x) => x.number)).toEqual([1, 2, 3]);
  });

  it('refuses what cannot work, before anything is copied', async () => {
    const many: MemTree = { '02': tracks(2, [1, 2]), '05': tracks(5, Array.from({ length: 254 }, (_, i) => i + 1)), '07': tracks(7, [255]) };
    await open(memDir(many), null);
    expect(plan(2, ['001.mp3', '002.mp3'], 5, { catalog: null }).problem).toBe('In Ordner 05 passt nur noch 1 Titel.');
    expect(plan(2, ['001.mp3'], 5, { catalog: null }).problem).toBeUndefined();
    expect(plan(2, ['001.mp3'], 7, { catalog: null }).problem).toBe('Ordner 07 ist voll.');
    expect(plan(2, ['001.mp3'], 2, { catalog: null }).problem).toBe('Die Titel liegen schon in diesem Ordner.');
    expect(plan(2, ['009.mp3'], 5, { catalog: null }).problem).toMatch(/hat sich etwas geändert/);
    expect(plan(2, ['001.mp3'], 5, { catalog: null, freeBytes: 1000 }).problem).toMatch(/nicht genug Platz/);
    expect(plan(2, ['001.mp3'], 5, { catalog: null, freeBytes: 1e6 }).problem).toBeUndefined();
    expect(moveTargets(card.value!.scan!, null, 2).map((t) => [t.number, t.room])).toEqual([[5, 1], [7, 0]]);
  });

  it('cards for a single track or a part follow their tracks', () => {
    const c = catalogOf(tree());
    const x = (id: string, mode: number, special: number, special2: number): ExtraCard => ({ id, label: id, folder: 2, mode, special, special2 });
    // 4: a single track, 8: from … to …, 5: the whole folder.
    c.extraCards = [x('weg', 4, 2, 0), x('bleibt', 4, 1, 0), x('rückt', 4, 4, 0), x('teil', 8, 1, 3), x('nur weg', 8, 2, 3), x('ganz', 5, 0, 0)];
    c.folders['02'].card = { mode: 4, special: 4, special2: 0 };
    const p = { from: 2, to: 5, created: false, bytes: 0, rest: ['001.mp3', '004.mp3'], tracks: [2, 3].map((n) => ({ from: `00${n}.mp3`, to: `00${n + 1}.mp3`, number: n + 1, size: 1, title: '' })) };
    expect(cardsAfterMove(c, p)).toBe(5);
    expect(c.extraCards.map((e) => [e.id, e.folder, e.special, e.special2])).toEqual([['weg', 5, 3, 0], ['bleibt', 2, 1, 0], ['rückt', 2, 2, 0], ['teil', 2, 1, 1], ['nur weg', 5, 3, 4], ['ganz', 2, 0, 0]]);
    expect(c.folders['02'].card).toMatchObject({ special: 2 });
  });
});

/** A card that is gone after `left` changes: from then on nothing can be written, renamed or removed. */
class CutDir implements Dir {
  constructor(readonly inner: Dir, private readonly power: { left: number }) {}
  get name() { return this.inner.name; }
  private use() { if (this.power.left-- <= 0) throw new Error('Das Gerät ist nicht bereit.'); }
  list() { return this.inner.list(); }
  exists(n: string) { return this.inner.exists(n); }
  read(n: string) { return this.inner.read(n); }
  readRange(n: string, a: number, b: number) { return this.inner.readRange(n, a, b); }
  source(n: string) { return this.inner.source(n); }
  async dir(n: string, o?: { create?: boolean }): Promise<Dir> { if (o?.create && !(await this.inner.exists(n))) this.use(); return new CutDir(await this.inner.dir(n, o), this.power); }
  async write(n: string, d: Uint8Array | Blob, o?: WriteOptions) { this.use(); return this.inner.write(n, d, o); }
  async remove(n: string, o?: { recursive?: boolean }) { this.use(); return this.inner.remove(n, o); }
  async rename(a: string, b: string) { this.use(); return this.inner.rename(a, b); }
  async move(n: string, t: Dir, m?: string) { this.use(); return this.inner.move(n, t instanceof CutDir ? t.inner : t, m); }
}

describe('a title cut off while written', () => {
  it('goes neither into another folder nor into a series: its copy would look whole', async () => {
    const t = tree();
    (t['02'] as MemTree)['002.mp3.tonuino-open'] = new Uint8Array(0);
    await open(memDir(t), catalogOf(tree()));
    expect(plan(2, ['002.mp3'], 5).problem).toBe('„Zwei B“ ist nur halb kopiert. Erst unter „SD-Karte prüfen“ löschen.');
    expect(plan(2, ['001.mp3'], 5).problem).toBeUndefined();
    const scan = card.value!.scan!;
    expect(packBlocker(scan, scan.folders[0])).toContain('nur halb kopiert');
    expect(packBlocker(scan, scan.folders[1])).toBeUndefined();
  });
});

describe('a move cut off', () => {
  it('at any point: every track is still on the card, after putting back as well', async () => {
    let steps = 0;
    for (; steps < 200; steps++) {
      const t: MemTree = { ...tree(), '05': tracks(5, [1, 3]) };
      const inner = memDir(t);
      const c = catalogOf(t);
      c.folders['05'].tracks[1].title = 'Fünf C';
      await open(inner, c);
      card.value = { ...card.value!, volume: { ...card.value!.volume, root: new CutDir(inner, { left: steps }) } };
      // The names are on the card before, as in the app.
      await inner.write('tonuino-studio.json', new TextEncoder().encode(JSON.stringify(c)));
      const out = await moveOnCard(plan(2, ['002.mp3', '003.mp3'], 5)).catch((e: Error) => ({ cards: 0, error: e.message }));
      // Plugged in again: read, put back what waits in a helper folder.
      const cat = await loadCatalog(inner);
      const scan = await scanSd(inner);
      if (scan.tempDirs.length) {
        await open(inner, cat);
        const back = planFix(scan, { kind: 'recover-temp' }, { pureNumbers: true, catalog: cat });
        expect((await executePlan(inner, back)).error, `Schritt ${steps}`).toBeUndefined();
      }
      const after = await look(inner, null);
      const all = Object.values(after.out).flat().map(([n]) => n);
      for (const n of [21, 22, 23, 24, 51, 53, 71]) expect(all, `Schritt ${steps}: Titel ${n}`).toContain(n);
      if (!out.error) break;
    }
    expect(steps).toBeGreaterThan(25);
    expect(steps).toBeLessThan(200);
  });
});

describe('cardAfterDelete', () => {
  const files = (...n: number[]) => n.map((x) => `${String(x).padStart(3, '0')}.mp3`);
  const range = { mode: 8, special: 5, special2: 12 };
  it('keeps to the tracks that are left', () => {
    expect(cardAfterDelete(range, files(1, 2, 3, 4, 5, 6))).toEqual({ mode: 8, special: 5, special2: 6 });
    expect(cardAfterDelete({ mode: 4, special: 8, special2: 0 }, files(2, 3, 4, 5, 6, 7, 8))).toEqual({ mode: 4, special: 7, special2: 0 });
  });
  it('all of its tracks gone: a place that exists', () => {
    expect(cardAfterDelete({ mode: 4, special: 6 }, files(1, 2, 3, 4))).toEqual({ mode: 4, special: 4 });
    expect(cardAfterDelete(range, files(1, 2, 3))).toEqual({ mode: 8, special: 3, special2: 3 });
  });
  it('leaves everything else alone', () => {
    const album = { mode: 2 };
    expect(cardAfterDelete(album, files(1))).toBe(album);
    expect(cardAfterDelete(range, [])).toBe(range);
    expect(cardAfterDelete(range, files(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12))).toBe(range);
  });
});
