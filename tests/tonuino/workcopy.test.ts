import { describe, expect, it } from 'vitest';
import { memDir } from '../../src/platform/memory';
import { copyUnit, isUnitName, mergeCatalog, mergeCovers, planSync, unitSigs, wholeCard, type Sigs } from '../../src/core/tonuino/workcopy';
import type { Catalog } from '../../src/core/tonuino/catalog';

const sig = (shape: string, t = 0): Sigs[string] => ({ shape, full: `${shape}@${t}` });

describe('workcopy', () => {
  it('knows the folders of the box', () => {
    expect(['01', '99', 'mp3', 'ADVERT'].every(isUnitName)).toBe(true);
    expect(['00', '100', 'Musik', 'tonuino-studio.json'].some(isUnitName)).toBe(false);
  });

  it('plans without a base by shape', () => {
    const card: Sigs = { '01': sig('a'), '02': sig('b'), '03': sig('c') };
    const copy: Sigs = { '01': sig('a', 5), '02': sig('x'), '04': sig('d') };
    expect(planSync(null, card, copy)).toEqual({ toCard: ['04'], toCopy: ['03'], conflicts: ['02'] });
  });

  it('plans with a base by what changed since', () => {
    const base = { card: { '01': sig('a', 1), '02': sig('b', 1), '03': sig('c', 1) }, copy: { '01': sig('a', 2), '02': sig('b', 2), '03': sig('c', 2) } };
    const card: Sigs = { '01': sig('a2', 3), '02': sig('b', 1), '03': sig('c3', 3) };
    const copy: Sigs = { '01': sig('a', 2), '02': sig('b2', 4), '03': sig('c4', 4), '05': sig('e', 4) };
    expect(planSync(base, card, copy)).toEqual({ toCard: ['02', '05'], toCopy: ['01'], conflicts: ['03'] });
  });

  it('a folder removed on the computer is removed on the card', () => {
    const base = { card: { '01': sig('a', 1) }, copy: { '01': sig('a', 2) } };
    expect(planSync(base, { '01': sig('a', 1) }, {})).toEqual({ toCard: ['01'], toCopy: [], conflicts: [] });
  });

  it('copies a folder whole and in order, and the whole card', async () => {
    const card = memDir({ '01': { '002.mp3': 'zwei', '001.mp3': 'eins', '._001.mp3': 'x' }, 'tonuino-studio.json': '{}', Musik: { 'a.mp3': 'a' } });
    const copy = memDir({ '01': { '009.mp3': 'alt' } });
    await copyUnit(card, copy, '01');
    const names = (await (await copy.dir('01')).list()).map((e) => e.name);
    expect(names).toEqual(['001.mp3', '002.mp3']);
    expect((await wholeCard(card, ['tonuino-studio.json'])).map((e) => `${e.dir}/${e.name}`)).toEqual(['01/001.mp3', '01/002.mp3', '/tonuino-studio.json']);
    const sigs = await unitSigs(copy);
    expect(Object.keys(sigs)).toEqual(['01']);
    await copyUnit(memDir({}), copy, '01');
    expect(await copy.exists('01')).toBe(false);
  });

  it('merges catalogs and covers folder by folder', () => {
    const cat = (folders: Record<string, { title: string; updatedAt: number; cover?: string }>, updatedAt: number, name: string) =>
      ({ id: 'box', name, updatedAt, folders, extraCards: [] }) as unknown as Catalog;
    const card = cat({ '01': { title: 'Karte 1', updatedAt: 5, cover: '01.jpg' }, '02': { title: 'Karte 2', updatedAt: 1 } }, 5, 'Karte');
    const copy = cat({ '01': { title: 'PC 1', updatedAt: 3, cover: '01.png' }, '02': { title: 'PC 2', updatedAt: 9 }, '03': { title: 'PC 3', updatedAt: 9 } }, 9, 'PC');
    const m = mergeCatalog(card, copy, (k) => (k === '01' ? 'copy' : null))!;
    expect(m.name).toBe('PC');
    expect(Object.fromEntries(Object.entries(m.folders).map(([k, f]) => [k, f.title]))).toEqual({ '01': 'PC 1', '02': 'PC 2', '03': 'PC 3' });
    const covers = mergeCovers(m, card, new Map([['01.jpg', new Uint8Array([1])]]), new Map([['01.png', new Uint8Array([2])]]));
    expect(covers.get('01.png')).toEqual(new Uint8Array([2]));
  });
});
