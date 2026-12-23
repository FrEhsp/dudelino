import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCatalog, newCatalog, saveCatalog, type Catalog, type CatalogFolder } from '../../src/core/tonuino/catalog';
import { loadCovers, saveCovers } from '../../src/core/tonuino/covers';
import { copyEntries } from '../../src/core/tonuino/rebuild';
import { CATALOG_FILE, COVERS_FILE, tempDirName } from '../../src/core/tonuino/sd';
import { carryOver, changed, chooseCopy, compareWorkcopy, copyUnit, deletedUnits, firstBase, NoSpace, openInCopy, planSync, readSide, unitSigs, wholeCard, withUnits, type Side, type SideState, type WorkcopyRecord } from '../../src/core/tonuino/workcopy';
import { memDir } from '../../src/platform/memory';
import type { Dir } from '../../src/platform/types';
import { exactCase, fault, FaultDir, tree } from '../helpers/faultfs';

// Every look at the clock is 3 s later: file times and updatedAt always differ, as in real use.
let clock = 1_700_000_000_000;
beforeEach(() => { vi.spyOn(Date, 'now').mockImplementation(() => (clock += 3000)); });
afterEach(() => { vi.restoreAllMocks(); });

const SEEDS = 60;
const bytes = (n: number) => new Uint8Array(n);
const entry = (title: string, tracks: [string, string, number][], more: Partial<CatalogFolder> = {}): CatalogFolder => ({ title, addedAt: 1, updatedAt: 1, tracks: tracks.map(([file, t, size]) => ({ file, title: t, size })), ...more });
const K5: [string, string, number][] = [['001.mp3', 'K1', 51], ['002.mp3', 'K2', 52], ['003.mp3', 'K3', 53]];

async function newCard(): Promise<Dir> {
  const root = memDir({ '01': { '001.mp3': bytes(101) }, '03': { '001.mp3': bytes(31) }, '05': { '001.mp3': bytes(51), '002.mp3': bytes(52), '003.mp3': bytes(53) } });
  const c = newCatalog('Box');
  c.folders['01'] = entry('Eins', [['001.mp3', 'E1', 101]]);
  c.folders['03'] = entry('Drei', [['001.mp3', 'D1', 31]]);
  c.folders['05'] = entry('Fünf', K5, { cover: '05.jpg' });
  await saveCatalog(root, c);
  await saveCovers(root, new Map([['05.jpg', new Uint8Array([7, 7, 7])]]));
  return root;
}

/** Card and copy in step, as after the first copy. */
class Pair {
  rec!: WorkcopyRecord;
  constructor(public card: Dir, public copy: Dir) {}
  static async make(card?: Dir, copy: Dir = memDir({})): Promise<Pair> {
    const p = new Pair(card ?? (await newCard()), copy);
    await copyEntries(p.card, p.copy, await wholeCard(p.card, [CATALOG_FILE, COVERS_FILE]), { verify: true });
    p.rec = { base: firstBase(await readSide(p.card, 'card'), await readSide(p.copy, 'copy')) };
    return p;
  }
  /** The record goes through the computer's store, as in the app. */
  save = (rec: WorkcopyRecord) => { this.rec = JSON.parse(JSON.stringify(rec)) as WorkcopyRecord; };
  async compare() {
    const cmp = await compareWorkcopy(this.card, this.copy, this.rec);
    if (!cmp.waiting && !cmp.copyGone) this.save(cmp.rec);
    return cmp;
  }
  async carry(to: Side, units?: string[], opts: { freeBytes?: number } = {}) {
    const cmp = await this.compare();
    await carryOver(cmp, this, to, units ?? (to === 'card' ? cmp.plan.toCard : cmp.plan.toCopy), { save: this.save, ...opts });
  }
  /** carryOver to `to` that stops after `n` changes there (card pulled). True when it went through all the same. */
  async cut(to: Side, n: number, units?: string[]): Promise<boolean> {
    const whole = this[to];
    this[to] = new FaultDir(whole, fault('cut', n));
    const done = await this.carry(to, units).then(() => true, () => false);
    this[to] = whole;
    return done;
  }
  /** What „Übernehmen“ in the dialog of the Linux app does (gjs/src/arbeitskopie.ts). */
  async answer(fromCard: string[], fromCopy: string[]) {
    this.save({ ...this.rec, ...chooseCopy(await this.compare(), fromCopy) });
    const now = await this.compare();
    const units = fromCard.filter((u) => now.questions.some((x) => x.unit === u));
    if (units.length) await carryOver(now, this, 'copy', units, { save: this.save });
    return this.compare();
  }
  async inStep() {
    const { plan } = await this.compare();
    expect(plan).toEqual({ toCard: [], toCopy: [], conflicts: [] });
  }
}
const edit = async (root: Dir, change: (c: Catalog) => void) => { const c = (await loadCatalog(root))!; change(c); await saveCatalog(root, c); };
const titles = async (root: Dir, n = '05') => (await loadCatalog(root))?.folders[n]?.tracks.map((t) => t.title);
const picture = async (root: Dir, n = '05') => (await loadCovers(root)).get((await loadCatalog(root))!.folders[n].cover!)?.[0];
const cover = async (root: Dir, name: string, b: number) => { const m = await loadCovers(root); m.set(name, new Uint8Array([b, b, b])); await saveCovers(root, m); };

/** Folder 05 changed on both sides, on the card last. */
async function bothChanged(): Promise<Pair> {
  const p = await Pair.make();
  await (await p.copy.dir('05')).write('003.mp3', bytes(63));
  await edit(p.copy, (c) => { c.folders['05'] = entry('Fünf PC', [['001.mp3', 'PC1', 51], ['002.mp3', 'PC2', 52], ['003.mp3', 'PC3', 63]], { cover: '05.jpg', updatedAt: Date.now() }); });
  await cover(p.copy, '05.jpg', 8);
  await (await p.card.dir('05')).write('003.mp3', bytes(73));
  await edit(p.card, (c) => { c.folders['05'].tracks[2].title = 'K3 neu'; c.folders['05'].updatedAt = Date.now(); });
  return p;
}

describe('working copy: what changed since both agreed', () => {
  it('nothing to do right after the first copy', async () => {
    await (await Pair.make()).inStep();
  });

  it('a folder changed on both is asked about and left alone on both until then', async () => {
    const p = await bothChanged();
    const before = [await tree(p.card), await tree(p.copy)];
    const cmp = await p.compare();
    expect(cmp.plan).toEqual({ toCard: [], toCopy: [], conflicts: ['05'] });
    expect(cmp.questions).toEqual([{ unit: '05', card: 3, copy: 3 }]);
    expect([await tree(p.card), await tree(p.copy)]).toEqual(before);
    expect(await titles(p.copy)).toEqual(['PC1', 'PC2', 'PC3']);
    expect(await picture(p.copy)).toBe(8);
  });

  it('the copy chosen: files, names and cover on the card are all the copy’s', async () => {
    const p = await bothChanged();
    p.save(chooseCopy(await p.compare(), ['05']));
    expect((await p.compare()).plan).toEqual({ toCard: ['05'], toCopy: [], conflicts: [] });
    await p.carry('card');
    expect((await tree(p.card))['05']).toEqual({ '001.mp3': 51, '002.mp3': 52, '003.mp3': 63 });
    expect(await titles(p.card)).toEqual(['PC1', 'PC2', 'PC3']);
    expect(await picture(p.card)).toBe(8);
    await p.inStep();
  });

  it('the card chosen: files, names and cover in the copy are all the card’s, also with another change waiting', async () => {
    const p = await bothChanged();
    await edit(p.copy, (c) => { c.folders['01'].title = 'Eins neu'; });
    await p.carry('copy', ['05']);
    expect((await tree(p.copy))['05']).toEqual({ '001.mp3': 51, '002.mp3': 52, '003.mp3': 73 });
    expect(await titles(p.copy)).toEqual(['K1', 'K2', 'K3 neu']);
    expect(await picture(p.copy)).toBe(7);
    await p.carry('card');
    expect(await picture(p.card)).toBe(7);
    expect((await loadCatalog(p.card))!.folders['01'].title).toBe('Eins neu');
    await p.inStep();
  });

  it('a choice holds only as long as neither side changes', async () => {
    const p = await bothChanged();
    p.save(chooseCopy(await p.compare(), ['05']));
    await (await p.card.dir('05')).write('004.mp3', bytes(74));
    expect((await p.compare()).plan.conflicts).toEqual(['05']);
  });

  it('names changed in the copy stay when the card only notes the folder anew', async () => {
    const p = await Pair.make();
    await edit(p.copy, (c) => { c.folders['05'].tracks[0].title = 'Neu 1'; });
    expect((await p.compare()).plan.toCard).toEqual(['05']);
    // Looking at the folder page: times, lengths, fingerprint.
    await edit(p.card, (c) => { const f = c.folders['05']; f.updatedAt = Date.now(); f.fingerprint = '3:156'; f.tracks[0].durationSec = 61; f.tracks[0].durationExact = true; });
    expect((await p.compare()).plan).toEqual({ toCard: ['05'], toCopy: [], conflicts: [] });
    expect((await titles(p.copy))![0]).toBe('Neu 1');
    await p.carry('card');
    expect((await titles(p.card))![0]).toBe('Neu 1');
    await p.inStep();
  });

  it('only the names of a folder changed: they go over, the music is not copied again', async () => {
    const p = await Pair.make();
    await edit(p.card, (c) => { c.folders['05'].title = 'Fünf neu'; });
    const f = fault('none', 0);
    p.copy = new FaultDir(p.copy, f);
    await p.carry('copy');
    expect(f.log).toEqual([`write ${CATALOG_FILE}`]);
    await p.inStep();
  });

  it('titles of the same size in another order: files and names go together', async () => {
    const card = memDir({ '05': { '001.mp3': new Uint8Array(50).fill(1), '002.mp3': new Uint8Array(50).fill(2) } });
    const c = newCatalog('Box');
    c.folders['05'] = entry('Fünf', [['001.mp3', 'A', 50], ['002.mp3', 'B', 50]]);
    await saveCatalog(card, c);
    const p = await Pair.make(card);
    const d = await p.copy.dir('05');
    await d.write('001.mp3', new Uint8Array(50).fill(2));
    await d.write('002.mp3', new Uint8Array(50).fill(1));
    await edit(p.copy, (k) => { k.folders['05'] = entry('Fünf', [['001.mp3', 'B', 50], ['002.mp3', 'A', 50]]); });
    await p.carry('card');
    expect((await (await card.dir('05')).read('001.mp3'))[0]).toBe(2);
    expect(await titles(card)).toEqual(['B', 'A']);
  });

  it('the box’s own settings: each from the side that changed it, both changed is asked', async () => {
    const p = await Pair.make();
    await edit(p.card, (c) => { c.extraCards.push({ id: 'x', label: 'Leise', folder: 0, mode: 1, special: 0, special2: 0 }); });
    await edit(p.copy, (c) => { c.name = 'Emmas Box'; });
    expect((await p.compare()).plan).toEqual({ toCard: ['box.name'], toCopy: ['box.extraCards'], conflicts: [] });
    await p.carry('copy');
    await p.carry('card');
    for (const root of [p.card, p.copy]) expect(await loadCatalog(root)).toMatchObject({ name: 'Emmas Box', extraCards: [{ id: 'x' }] });
    await p.inStep();
    await edit(p.card, (c) => { c.name = 'A'; });
    await edit(p.copy, (c) => { c.name = 'B'; });
    expect((await p.compare()).plan.conflicts).toEqual(['box.name']);
  });
});

describe('working copy: nothing is deleted by itself', () => {
  it('a card with an older state and the same id: missing folders are asked about, the copy keeps them', async () => {
    const p = await Pair.make();
    const old = memDir({ '01': { '001.mp3': bytes(101) }, '05': { '001.mp3': bytes(51), '002.mp3': bytes(52), '003.mp3': bytes(53) } });
    const c = (await loadCatalog(p.card))!;
    delete c.folders['03'];
    await saveCatalog(old, c);
    await saveCovers(old, await loadCovers(p.card));
    p.card = old;
    const cmp = await p.compare();
    expect(cmp.plan.toCopy).toEqual([]);
    expect(cmp.questions).toEqual([{ unit: '03', card: 0, copy: 1 }]);
    p.save(chooseCopy(cmp, ['03']));
    await p.carry('card');
    expect((await tree(p.card))['03']).toEqual({ '001.mp3': 31 });
    expect(await titles(p.card, '03')).toEqual(['D1']);
    await p.inStep();
  });

  it('an older card asks about everything that differs, not only about missing folders', async () => {
    const p = await Pair.make();
    const text = await p.card.read(CATALOG_FILE);
    await (await p.card.dir('01')).write('001.mp3', bytes(111));
    await edit(p.card, (c) => { c.folders['01'].tracks[0].title = 'Neuer Stand'; });
    await p.carry('copy');
    expect(await titles(p.copy, '01')).toEqual(['Neuer Stand']);
    // The backup of last week comes back: same number of files, old names, old catalog time.
    await (await p.card.dir('01')).write('001.mp3', bytes(101));
    await p.card.write(CATALOG_FILE, text);
    expect((await p.compare()).plan).toEqual({ toCard: [], toCopy: [], conflicts: ['01'] });
    expect((await p.compare()).plan.conflicts).toEqual(['01']);
    expect(await titles(p.copy, '01')).toEqual(['Neuer Stand']);
  });

  it('a folder that lost titles on one side is asked about', async () => {
    for (const side of ['card', 'copy'] as const) {
      const p = await Pair.make();
      await (await p[side].dir('05')).remove('003.mp3');
      const cmp = await p.compare();
      expect(cmp.plan).toEqual({ toCard: [], toCopy: [], conflicts: ['05'] });
      expect(cmp.questions).toEqual([{ unit: '05', card: side === 'card' ? 2 : 3, copy: side === 'copy' ? 2 : 3 }]);
    }
  });

  it('a folder deleted in the copy: asked, then named as a deletion and deleted on the card with its names', async () => {
    const p = await Pair.make();
    await p.copy.remove('03', { recursive: true });
    const cmp = await p.compare();
    expect(cmp.plan).toEqual({ toCard: [], toCopy: [], conflicts: ['03'] });
    p.save(chooseCopy(cmp, ['03']));
    expect(deletedUnits(await p.compare(), 'card')).toEqual(['03']);
    await p.carry('card');
    expect(Object.keys(await tree(p.card))).not.toContain('03');
    // The names the copy still had go too: an entry without its folder would stay on the shelf as missing.
    expect((await loadCatalog(p.card))!.folders).not.toHaveProperty('03');
    expect((await p.compare()).plan).toEqual({ toCard: [], toCopy: ['03'], conflicts: [] });
    await p.carry('copy');
    expect((await loadCatalog(p.copy))!.folders).not.toHaveProperty('03');
    await p.inStep();
  });

  for (const side of ['card', 'copy'] as const) it(`a folder emptied in the app on one side (${side}), its name still there: asked once`, async () => {
    const p = await Pair.make();
    await (await p[side].dir('03')).remove('001.mp3');
    await edit(p[side], (c) => { c.folders['03'].tracks = []; });
    expect((await p.compare()).questions).toEqual([{ unit: '03', card: side === 'card' ? 0 : 1, copy: side === 'copy' ? 0 : 1 }]);
    if (side === 'card') await p.answer(['03'], []);
    else { await p.answer([], ['03']); await p.carry('card'); }
    await p.inStep();
  });

  it('a folder renamed, then deleted in a file manager: asked once, then its names go by themselves', async () => {
    const p = await Pair.make();
    await edit(p.card, (c) => { c.folders['03'].title = 'Drei neu'; });
    await p.card.remove('03', { recursive: true });
    expect((await p.answer(['03'], [])).plan).toEqual({ toCard: ['03'], toCopy: [], conflicts: [] });
    await p.carry('card');
    expect((await loadCatalog(p.card))!.folders).not.toHaveProperty('03');
    await p.inStep();
  });

  it('a folder deleted in the copy by accident comes back from the card', async () => {
    const p = await Pair.make();
    await p.copy.remove('03', { recursive: true });
    await p.carry('copy', ['03']);
    expect((await tree(p.copy))['03']).toEqual({ '001.mp3': 31 });
    await p.inStep();
  });

  it('an emptied copy never reaches the card', async () => {
    const p = await Pair.make();
    for (const e of await p.copy.list()) await p.copy.remove(e.name, { recursive: true });
    const cmp = await p.compare();
    expect(cmp.copyGone).toBe(true);
    expect(cmp.plan).toEqual({ toCard: [], toCopy: [], conflicts: [] });
  });

  it('a copy without its catalog takes the names from the card and sends nothing by itself', async () => {
    const p = await Pair.make();
    await p.copy.remove(CATALOG_FILE);
    await (await p.copy.dir('05')).write('004.mp3', bytes(54));
    const cmp = await p.compare();
    expect(cmp.plan.toCard).toEqual([]);
    expect(cmp.plan.conflicts).toEqual(['05']);
    await p.carry('copy');
    expect(await titles(p.copy, '01')).toEqual(['E1']);
    expect((await loadCatalog(p.copy))!.id).toBe((await loadCatalog(p.card))!.id);
  });
});

describe('working copy: files and names that ended up on different sides', () => {
  it('names on the card, files in the copy: both get both', async () => {
    const p = await Pair.make();
    await (await p.copy.dir('02', { create: true })).write('001.mp3', bytes(21));
    await edit(p.card, (c) => { c.folders['02'] = entry('Neues Album', [['001.mp3', 'A', 21]]); });
    expect((await p.compare()).plan).toEqual({ toCard: ['02'], toCopy: [], conflicts: [] });
    await p.carry('card');
    expect(await titles(p.card, '02')).toEqual(['A']);
    await p.carry('copy');
    expect(await titles(p.copy, '02')).toEqual(['A']);
    await p.inStep();
  });

  it('a picture whose name another folder uses gets a name of its own', () => {
    const cat = (folders: Record<string, CatalogFolder>) => ({ ...newCatalog('Box'), folders });
    // An interrupted swap left the names crossed on the target (12 shows "05.jpg").
    const to = { catalog: cat({ '05': entry('Paw', [], { cover: '12.jpg' }), '12': entry('Bibi', [], { cover: '05.jpg' }) }), covers: new Map([['05.jpg', bytes(1)], ['12.jpg', bytes(2)]]) };
    const from = { catalog: cat({ '05': entry('Paw', [], { cover: '05.jpg' }) }), covers: new Map([['05.jpg', bytes(9)]]), sigs: {} };
    const next = withUnits(to, from, ['05']);
    expect(next.covers.get(next.catalog.folders['12'].cover!)).toEqual(bytes(1));
    expect(next.covers.get(next.catalog.folders['05'].cover!)).toEqual(bytes(9));
    expect(next.covers.size).toBe(2);
  });

  it('a cover zip that vanished on the card does not take the pictures from the copy', async () => {
    const p = await Pair.make();
    await p.card.remove(COVERS_FILE);
    await edit(p.card, (c) => { c.folders['01'].title = 'Eins neu'; });
    expect((await p.compare()).plan).toEqual({ toCard: ['05'], toCopy: ['01'], conflicts: [] });
    await p.carry('copy');
    await p.carry('card');
    expect(await picture(p.card)).toBe(7);
    await p.inStep();
  });
});

describe('working copy: helper folders, spelling, room, reading errors', () => {
  it('waits while files of an interrupted reorder are in a helper folder', async () => {
    for (const side of ['card', 'copy'] as const) {
      const p = await Pair.make();
      const temp = await p[side].dir(tempDirName(5), { create: true });
      await temp.write('001.mp3', bytes(51));
      await (await p[side].dir('05')).remove('001.mp3');
      const cmp = await p.compare();
      expect(cmp.waiting).toBe(side);
      expect(cmp.plan).toEqual({ toCard: [], toCopy: [], conflicts: [] });
    }
  });

  it('a folder "MP3" in capitals reaches the card from a disk that tells it from "mp3"', async () => {
    const card = memDir({ MP3: { '0001.mp3': bytes(10), '0002.mp3': bytes(20) }, '01': { '001.mp3': bytes(11) } });
    const copy = exactCase(memDir({}));
    await copyEntries(card, copy, await wholeCard(card, []), { verify: true });
    const base = { card: await unitSigs(card), copy: await unitSigs(copy) };
    await (await copy.dir('MP3')).write('0002.mp3', bytes(25));
    const plan = planSync(base, await unitSigs(card), await unitSigs(copy));
    expect(plan.toCard).toEqual(['mp3']);
    await copyUnit(copy, card, 'mp3');
    expect((await tree(card)).MP3).toEqual({ '0001.mp3': 10, '0002.mp3': 25 });
  });

  it('too little room: said before anything is touched', async () => {
    const p = await Pair.make();
    await (await p.copy.dir('05')).write('004.mp3', bytes(300_000));
    const before = await tree(p.card);
    const rec = JSON.stringify((await p.compare()).rec);
    await expect(p.carry('card', undefined, { freeBytes: 200_000 })).rejects.toMatchObject({ name: 'NoSpace', to: 'card' });
    await expect(p.carry('card', undefined, { freeBytes: 200_000 })).rejects.toBeInstanceOf(NoSpace);
    expect(await tree(p.card)).toEqual(before);
    expect(JSON.stringify(p.rec)).toBe(rec);
    await p.carry('card', undefined, { freeBytes: 500_000 });
    await p.inStep();
  });

  it('names or covers that cannot be read stop everything, before anything is written', async () => {
    for (const side of ['card', 'copy'] as const) for (const file of [CATALOG_FILE, COVERS_FILE]) {
      const p = await Pair.make();
      await (await p.copy.dir('05')).write('004.mp3', bytes(54));
      const cmp = await p.compare();
      await p[side].write(file, new TextEncoder().encode('kaputt'));
      const before = [await tree(p.card), await tree(p.copy)];
      await expect(p.compare()).rejects.toThrow(side === 'copy' ? /in der Arbeitskopie nicht lesbar/ : /auf der SD-Karte nicht lesbar/);
      expect([await tree(p.card), await tree(p.copy)]).toEqual(before);
      if (side === 'card') await expect(carryOver(cmp, p, 'card', cmp.plan.toCard, { save: p.save })).rejects.toThrow(/nicht lesbar/);
    }
  });
});

describe('working copy: interrupted transfers', () => {
  for (const mode of ['cut', 'freeze', 'once'] as const) it(`„Auf die Karte“ interrupted at every step (${mode}) ends the same the next time`, { timeout: 60_000 }, async () => {
    for (let n = 0; ; n++) {
      const p = await Pair.make();
      const d = await p.copy.dir('05');
      await d.write('004.mp3', bytes(64));
      await d.write('002.mp3', bytes(62));
      await edit(p.copy, (c) => { c.folders['05'] = entry('Fünf PC', [['001.mp3', 'PC1', 51], ['002.mp3', 'PC2', 62], ['003.mp3', 'PC3', 53], ['004.mp3', 'PC4', 64]], { cover: '05.jpg' }); });
      await cover(p.copy, '05.jpg', 8);
      const whole = p.card, f = fault(mode, n);
      p.card = new FaultDir(whole, f);
      let done = false;
      await Promise.race([p.carry('card').then(() => { done = true; }, () => undefined), (async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 0)); })()]);
      p.card = whole;
      const cmp = await p.compare();
      expect(cmp.plan.toCopy, `step ${n}`).toEqual([]);
      expect(cmp.plan.conflicts, `step ${n}`).toEqual([]);
      if (cmp.plan.toCard.length) await p.carry('card');
      expect((await tree(p.card))['05'], `step ${n}`).toEqual({ '001.mp3': 51, '002.mp3': 62, '003.mp3': 53, '004.mp3': 64 });
      expect(await titles(p.card), `step ${n}`).toEqual(['PC1', 'PC2', 'PC3', 'PC4']);
      expect(await picture(p.card), `step ${n}`).toBe(8);
      await p.inStep();
      if (done && f.count <= n) break;
      expect(n).toBeLessThan(40);
    }
  });
});

describe('working copy: worked on after an interrupted transfer', () => {
  /** The card got new music in 01 and 05; fetching it stopped in the middle of 05, 01 was not begun. */
  async function halfFetched(): Promise<Pair> {
    const p = await Pair.make();
    await (await p.card.dir('01')).write('002.mp3', bytes(500));
    await (await p.card.dir('05')).write('002.mp3', bytes(62));
    await edit(p.card, (c) => { c.folders['01'].title = 'Eins Karte'; });
    const cmp = await p.compare();
    p.save({ ...cmp.rec, zurKopie: ['01', '05'] });
    await p.copy.remove('05', { recursive: true });
    await (await p.copy.dir('05', { create: true })).write('001.mp3', bytes(51));
    return p;
  }
  it('goes on by itself when nobody did', async () => {
    const p = await halfFetched();
    expect((await p.compare()).plan).toEqual({ toCard: [], toCopy: ['01', '05'], conflicts: [] });
    await p.carry('copy');
    await p.inStep();
  });
  it('asks about names, titles and files changed there meanwhile', async () => {
    const p = await halfFetched();
    await edit(p.copy, (c) => { c.folders['01'].title = 'Eins PC'; });
    expect((await p.compare()).plan).toEqual({ toCard: [], toCopy: ['05'], conflicts: ['01'] });
    await (await p.copy.dir('05')).write('009.mp3', bytes(9));
    expect((await p.compare()).plan.conflicts).toEqual(['01', '05']);
  });
  it('asks when the card was changed elsewhere after half of a folder had reached it', async () => {
    const p = await Pair.make();
    await (await p.copy.dir('05')).write('004.mp3', bytes(64));
    p.save({ ...(await p.compare()).rec, zurKarte: ['05'] });
    await (await p.card.dir('05')).write('003.mp3', bytes(99));
    expect((await p.compare()).plan).toEqual({ toCard: [], toCopy: [], conflicts: ['05'] });
  });
});

it('a name given on the card while the covers go over stays', async () => {
  const p = await Pair.make();
  await cover(p.copy, '05.jpg', 8);
  const write = p.card.write.bind(p.card);
  p.card.write = async (n, ...more) => {
    if (n === COVERS_FILE) { p.card.write = write; await edit(p.card, (c) => { c.folders['01'].title = 'Meanwhile'; }); }
    return write(n, ...more);
  };
  await p.carry('card', ['05']);
  expect((await loadCatalog(p.card))!.folders['01'].title).toBe('Meanwhile');
  expect(await picture(p.card)).toBe(8);
});

describe('working copy: the answer after an interrupted transfer', () => {
  /** The transfer of 05 to `to` stops after three changes, then a title is added there: it is asked. */
  async function asked(to: Side): Promise<Pair> {
    const p = await Pair.make(), from = to === 'card' ? 'copy' : 'card';
    await (await p[from].dir('05')).write('002.mp3', bytes(62));
    await p.cut(to, 3, ['05']);
    await (await p[to].dir('05', { create: true })).write('009.mp3', bytes(99));
    await edit(p[to], (c) => { c.folders['05'].tracks.push({ file: '009.mp3', title: 'Added' }); });
    expect((await p.compare()).plan.conflicts).toEqual(['05']);
    return p;
  }
  it('„Von der SD-Karte“ after „Auf die SD-Karte“ stopped: nothing waits, a title trimmed on the card later is news from the card', async () => {
    const p = await asked('card');
    await p.answer(['05'], []);
    await p.inStep();
    expect(openInCopy(p.rec, await unitSigs(p.copy), await loadCatalog(p.copy), await loadCovers(p.copy))).toBe(0);
    await (await p.card.dir('05')).write('009.mp3', bytes(80));
    expect((await p.compare()).plan).toEqual({ toCard: [], toCopy: ['05'], conflicts: [] });
  });
  it('„Vom PC“ after fetching stopped: nothing waits, a title trimmed on the PC later is news from the PC', async () => {
    const p = await asked('copy');
    expect((await p.answer([], ['05'])).plan).toEqual({ toCard: ['05'], toCopy: [], conflicts: [] });
    await p.carry('card');
    await p.inStep();
    await (await p.copy.dir('05')).write('009.mp3', bytes(80));
    expect((await p.compare()).plan).toEqual({ toCard: ['05'], toCopy: [], conflicts: [] });
  });
  it('fetching stopped at once, then „Vom PC“ stops at any step: the half done card never comes back', async () => {
    for (let n = 0; n < 12; n++) {
      const p = await Pair.make();
      await (await p.card.dir('05')).remove('003.mp3');
      await edit(p.card, (c) => { c.folders['05'].tracks.pop(); });
      expect(await p.cut('copy', 0, ['05'])).toBe(false);
      await p.answer([], ['05']);
      const done = await p.cut('card', n, ['05']);
      const { plan } = await p.compare();
      expect([plan.toCopy, plan.conflicts], `step ${n}`).toEqual([[], []]);
      if ((await p.compare()).plan.toCard.length) await p.carry('card');
      expect(await titles(p.copy), `step ${n}`).toEqual(['K1', 'K2', 'K3']);
      await p.inStep();
      if (done) break;
    }
  });
  it('a mark an older version left on a folder that is the same on both means nothing', async () => {
    const p = await Pair.make();
    p.rec.zurKarte = ['05'];
    await p.inStep();
    expect(p.rec).not.toHaveProperty('zurKarte');
  });
});

describe('working copy: worked on after a transfer that stopped, told from what the transfer left', () => {
  const other = (s: Side): Side => (s === 'card' ? 'copy' : 'card');
  const way = (to: Side) => (to === 'card' ? 'toCard' : 'toCopy');
  /** 01 and 05 have new music for `to`; the transfer stops after `n` changes there: 01 takes 4 (folder away, folder, two files). */
  async function stopped(to: Side, n: number): Promise<Pair> {
    const p = await Pair.make();
    await (await p[other(to)].dir('01')).write('002.mp3', bytes(500));
    await (await p[other(to)].dir('05')).write('004.mp3', bytes(64));
    expect(await p.cut(to, n, ['01', '05'])).toBe(false);
    return p;
  }
  for (const to of ['copy', 'card'] as const) {
    it(`a title trimmed on the side written to (${to}) is never lost without a question: in a folder not begun, in one done, in the one it stopped in`, async () => {
      for (const [n, dir, file, size] of [[1, '05', '002.mp3', 40], [4, '01', '001.mp3', 90], [9, '05', '002.mp3', 40]] as const) {
        const p = await stopped(to, n);
        await (await p[to].dir(dir)).write(file, bytes(size));
        const { plan } = await p.compare();
        expect(plan, `step ${n}`).toEqual({ toCard: [], toCopy: [], conflicts: [dir], [way(to)]: n === 9 ? [] : [dir === '05' ? '01' : '05'] });
      }
    });
    it(`the side it comes from (${to === 'card' ? 'copy' : 'card'}) worked on meanwhile: no question, that version goes over, at every step`, async () => {
      for (let n = 0; n < 20; n++) {
        const p = await Pair.make(), from = p[other(to)];
        await (await from.dir('05')).write('004.mp3', bytes(64));
        await edit(from, (c) => { c.folders['05'].title = 'Five'; c.folders['05'].tracks.push({ file: '004.mp3', title: 'N4' }); });
        await cover(from, '05.jpg', 8);
        const done = await p.cut(to, n, ['05']);
        if (done) return expect(n).toBeGreaterThan(6);
        // Title 1 deleted there, the others move up.
        const d = await from.dir('05');
        await d.remove('001.mp3');
        for (const i of [2, 3, 4]) await d.rename(`00${i}.mp3`, `00${i - 1}.mp3`);
        await edit(from, (c) => { c.folders['05'].tracks = [['001.mp3', 'K2'], ['002.mp3', 'K3'], ['003.mp3', 'N4']].map(([file, title]) => ({ file, title })); });
        expect((await p.compare()).plan, `step ${n}`).toEqual({ toCard: [], toCopy: [], conflicts: [], [way(to)]: ['05'] });
        await p.carry(to);
        await p.inStep();
        expect(await titles(p[to]), `step ${n}`).toEqual(['K2', 'K3', 'N4']);
      }
      expect.unreachable();
    });
  }
  it('stopped a second time, at every step: goes on by itself, and still tells what somebody did', async () => {
    for (let n = 0; n < 12; n++) {
      const p = await stopped('copy', 9);
      await edit(p.card, (c) => { c.folders['05'].title = 'Fünf Karte'; });
      if (await p.cut('copy', n)) return expect(n).toBeGreaterThan(5);
      expect((await p.compare()).plan, `step ${n}`).toEqual({ toCard: [], toCopy: ['05'], conflicts: [] });
      await edit(p.copy, (c) => { c.folders['05'].title = 'Fünf PC'; });
      expect((await p.compare()).plan.conflicts, `step ${n}`).toEqual(['05']);
    }
  });
  it('titles deleted on the PC that the card had before the transfer: asked', async () => {
    const p = await stopped('card', 9);
    for (const f of ['003.mp3', '004.mp3']) await (await p.copy.dir('05')).remove(f);
    expect((await p.compare()).questions).toEqual([{ unit: '05', card: 3, copy: 2 }]);
  });
  it('what is noted on the way is gone at the end', async () => {
    const p = await stopped('copy', 9);
    expect(Object.keys(p.rec.unterwegs!)).toEqual(['01', '05']);
    expect(p.rec.unterwegs!['01'].halb).toBeUndefined();
    expect(p.rec.unterwegs!['05'].halb).toBe(true);
    await p.carry('copy', ['01']);
    expect([p.rec.zurKopie, Object.keys(p.rec.unterwegs!)]).toEqual([['05'], ['05']]);
    await p.carry('copy');
    expect(p.rec).not.toHaveProperty('unterwegs');
    await p.inStep();
  });
});

it('changes, stops and answers in any order: nothing somebody did goes without a question, every answer settles it, and it comes to rest', { timeout: 30_000 }, async () => {
  const wrong: string[] = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    let x = seed * 7919, k = 0;
    const rnd = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const p = await Pair.make(), log: string[] = [];
    /** Units somebody worked on, on that side, since both were the same or one version was chosen; with how they were before. */
    const mine = { card: new Map<string, string>(), copy: new Map<string, string>() };
    const seen = (s: SideState, u: string) => JSON.stringify([s.sigs[u]?.shape, s.names[u]]);
    const look = async () => {
      const cmp = await p.compare();
      const open = [...cmp.plan.toCard, ...cmp.plan.toCopy, ...cmp.plan.conflicts];
      for (const side of ['card', 'copy'] as const) {
        for (const [u, before] of mine[side]) if (!open.includes(u) || before === seen(cmp[side], u)) mine[side].delete(u);
        for (const u of side === 'card' ? cmp.plan.toCard : cmp.plan.toCopy) if (mine[side].has(u)) wrong.push(`${seed}: ${u} on ${side} would be overwritten | ${log.join(' ')}`);
      }
      return cmp;
    };
    const work = async (side: Side) => {
      const u = rnd() < 0.7 ? '05' : '01', root = p[side], v = rnd();
      if (!mine[side].has(u)) mine[side].set(u, seen(await readSide(root, side), u));
      const dir = await root.dir(u, { create: true }), files = (await dir.list()).map((e) => e.name).sort();
      // Where a copy stopped, its last file gone or cut off looks like stopping a little earlier: nothing of anybody's is in it.
      const some = files.slice(0, p.rec.unterwegs?.[u] ? -1 : undefined);
      if (v < 0.3) {
        const f = `00${4 + (++k % 5)}.mp3`;
        await dir.write(f, bytes(200 + k));
        await edit(root, (c) => { const e = (c.folders[u] ??= entry('New', [])); e.tracks = [...e.tracks.filter((t) => t.file !== f), { file: f, title: `${side}${k}` }]; });
        log.push(`${side}+${u}/${f}`);
      } else if (v < 0.5 && some.length) {
        const f = some[Math.floor(rnd() * some.length)];
        await dir.remove(f);
        await edit(root, (c) => { const e = c.folders[u]; if (e) e.tracks = e.tracks.filter((t) => t.file !== f); });
        log.push(`${side}-${u}/${f}`);
      } else if (v < 0.75 && some.length) {
        const f = some[Math.floor(rnd() * some.length)];
        await dir.write(f, bytes(10 + ++k));
        log.push(`${side}<${u}/${f}`);
      } else {
        await edit(root, (c) => { (c.folders[u] ??= entry('New', [])).title = `${side}${++k}`; });
        log.push(`${side}~${u}`);
      }
    };
    const settle = async () => {
      const cmp = await look();
      if (cmp.copyGone) return false;
      const fromCard: string[] = [], fromCopy: string[] = [];
      for (const q of cmp.questions) (rnd() < 0.5 ? fromCard : fromCopy).push(q.unit);
      if (!cmp.questions.length) return true;
      log.push(`answer(${fromCard}/${fromCopy})`);
      for (const u of fromCard) mine.copy.delete(u);
      for (const u of fromCopy) mine.card.delete(u);
      // A folder without files chosen: that deletes it, and the names left behind go too.
      for (const [units, side] of [[fromCard, 'card'], [fromCopy, 'copy']] as const) for (const u of units) if (!cmp[side].sigs[u]) mine[side].delete(u);
      if ((await p.answer(fromCard, fromCopy)).questions.length) wrong.push(`${seed}: asked again | ${log.join(' ')}`);
      return true;
    };
    const go = async (to: Side) => { const n = Math.floor(rnd() * 14); log.push(`${to}@${n}`); await p.cut(to, n); };
    for (let i = 0; i < 8 && !wrong.length; i++) {
      await work(rnd() < 0.5 ? 'card' : 'copy');
      let cmp = await look();
      if (cmp.copyGone) break;
      if (cmp.plan.toCopy.length && rnd() < 0.8) { await go('copy'); cmp = await look(); if (cmp.copyGone) break; }
      if (rnd() < 0.5 && !(await settle())) break;
      cmp = await look();
      if (cmp.plan.toCard.length && !cmp.questions.length && rnd() < 0.8) { await go('card'); await look(); }
    }
    for (let i = 0; ; i++) {
      if (!(await settle())) break;
      const { plan } = await look();
      if (plan.toCopy.length) await p.carry('copy');
      else if (plan.toCard.length) await p.carry('card');
      else break;
      if (i > 5) { wrong.push(`${seed}: no rest | ${log.join(' ')}`); break; }
    }
    if (wrong.length) break;
  }
  expect(wrong).toEqual([]);
});

describe('working copy: what the box does not see', () => {
  it('folders inside a folder of the box stay, also when it is copied anew or deleted', async () => {
    const p = await Pair.make();
    const inside = await (await p.card.dir('05')).dir('Notizen', { create: true });
    await inside.write('liste.txt', bytes(4));
    await (await p.copy.dir('05')).write('004.mp3', bytes(64));
    await p.carry('card');
    expect((await tree(p.card))['05']).toMatchObject({ '004.mp3': 64 });
    expect(await inside.exists('liste.txt')).toBe(true);
    await p.copy.remove('05', { recursive: true });
    await copyUnit(p.copy, p.card, '05');
    expect((await unitSigs(p.card))['05']).toBeUndefined();
    expect(await inside.exists('liste.txt')).toBe(true);
  });
  it('the clocks going forward is no change', () => {
    const sig = (a: number, b: number) => ({ full: `001.mp3:5:${a}|002 x:1.mp3:6:${b}`, shape: '' });
    expect(changed(sig(2800, 2810), sig(1000, 1010))).toBe(false);
    expect(changed(sig(2800, 2900), sig(1000, 1010))).toBe(true);
    expect(changed(sig(1500, 1510), sig(1000, 1010))).toBe(true);
    expect(changed(undefined, sig(1, 2))).toBe(true);
  });
});

describe('working copy: what older versions stored', () => {
  /** The base as 0.5.11 kept it: signatures and the catalog as text, without its times. */
  async function old(p: Pair): Promise<void> {
    const strip = (v: unknown): unknown => (Array.isArray(v) ? v.map(strip) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => k !== 'updatedAt' && k !== 'addedAt' && (v as Record<string, unknown>)[k] !== undefined).map((k) => [k, strip((v as Record<string, unknown>)[k])])) : v);
    p.rec = { base: { card: p.rec.base!.card, copy: p.rec.base!.copy, kat: JSON.stringify(strip(await loadCatalog(p.copy))) } };
  }

  it('is in step and is stored in the new form', async () => {
    const p = await Pair.make();
    await old(p);
    await p.inStep();
    expect(p.rec.base).not.toHaveProperty('kat');
    expect(Object.keys(p.rec.base!.names!)).toContain('05');
  });

  it('tells who changed the names', async () => {
    const p = await Pair.make();
    await old(p);
    await edit(p.copy, (c) => { c.folders['05'].tracks[0].title = 'PC1'; });
    await edit(p.card, (c) => { c.folders['01'].title = 'Eins neu'; });
    expect((await p.compare()).plan).toEqual({ toCard: ['05'], toCopy: ['01'], conflicts: [] });
    expect((await p.compare()).plan).toEqual({ toCard: ['05'], toCopy: ['01'], conflicts: [] });
  });

  it('asks when it cannot tell: another picture under the same name, or no catalog stored', async () => {
    const p = await Pair.make();
    await old(p);
    await cover(p.copy, '05.jpg', 8);
    expect((await p.compare()).plan.conflicts).toEqual(['05']);
    const q = await Pair.make();
    q.rec = { base: { card: q.rec.base!.card, copy: q.rec.base!.copy, kat: '' } };
    await edit(q.copy, (c) => { c.folders['05'].title = 'PC'; });
    expect((await q.compare()).plan).toEqual({ toCard: [], toCopy: [], conflicts: ['05'] });
    expect((await q.compare()).plan.conflicts).toEqual(['05']);
  });

  it('goes on with a transfer an older version was interrupted in', async () => {
    const p = await Pair.make();
    await old(p);
    await (await p.copy.dir('05')).write('004.mp3', bytes(54));
    await p.card.remove('05', { recursive: true });
    await (await p.card.dir('05', { create: true })).write('001.mp3', bytes(51));
    p.rec.zurKarte = ['05'];
    expect((await p.compare()).plan).toEqual({ toCard: ['05'], toCopy: [], conflicts: [] });
    await p.carry('card');
    await p.inStep();
  });
});

it('counts what waits for the card while it is out', async () => {
  const p = await Pair.make();
  const open = async () => openInCopy(p.rec, await unitSigs(p.copy), await loadCatalog(p.copy), await loadCovers(p.copy));
  expect(await open()).toBe(0);
  await edit(p.copy, (c) => { c.folders['05'].title = 'Neu'; c.folders['05'].tracks[0].title = 'Neu 1'; });
  await (await p.copy.dir('05')).write('004.mp3', bytes(54));
  expect(await open()).toBe(1);
  await p.copy.remove('03', { recursive: true });
  expect(await open()).toBe(2);
});
