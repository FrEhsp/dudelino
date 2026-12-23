/** The addresses (blob:) of the covers of the open card: made when asked for, kept while the picture stays (fable-web-2312b, T6). */
import { expect, it, vi } from 'vitest';
import { newCatalog, saveCatalog } from '../../src/core/tonuino/catalog';
import { saveCovers } from '../../src/core/tonuino/covers';
import { memDir } from '../../src/platform/memory';
import type { Platform, Volume } from '../../src/platform/types';

vi.mock('../../src/platform/web/idb', () => ({ kv: { get: async () => undefined, set: async () => undefined, delete: async () => undefined, keys: async () => [] } }));

it('makes the address of a cover when it is first shown and keeps it when another cover changes', async () => {
  const root = memDir({ '01': { '001.mp3': 11 }, '02': { '001.mp3': 21 }, '03': { '001.mp3': 31 } });
  const c = newCatalog('Box');
  for (const n of ['01', '02', '03']) c.folders[n] = { title: n, addedAt: 1, updatedAt: 1, tracks: [{ file: '001.mp3', title: n }], ...(n === '03' ? {} : { cover: `${n}.jpg` }) } as (typeof c.folders)[string];
  await saveCatalog(root, c);
  await saveCovers(root, new Map([['01.jpg', new Uint8Array([1])], ['02.jpg', new Uint8Array([2])]]));
  let n = 0;
  const made = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++n}`), freed = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  const st = await import('../../src/app/state');
  st.settings.value = { ...st.settings.value, findCovers: false, pureNumbers: true };
  st.platform.value = { kind: 'web', os: 'linux', audio: {}, volumes: { info: async () => ({}) } } as unknown as Platform;
  await st.openVolume({ id: 'sd', label: 'SD', root, info: {}, canEject: false } as Volume);
  expect([st.hasCover(1), st.hasCover(2), st.hasCover(3), st.coverUrlFor(3)]).toEqual([true, true, false, undefined]);
  expect(made).not.toHaveBeenCalled();
  const [one, two] = [st.coverUrlFor(1), st.coverUrlFor(2)];
  expect([one, two, st.coverUrlFor(1)]).toEqual(['blob:1', 'blob:2', 'blob:1']);
  expect(await st.setCovers([{ folder: 2, data: new Uint8Array([9]) }], { key: st.openCardKey()! })).toEqual([2]);
  expect(st.coverUrlFor(1)).toBe(one);
  expect(st.coverUrlFor(2)).toBe('blob:3');
  expect(freed.mock.calls).toEqual([[two]]);
  st.closeCard();
  expect(freed.mock.calls.map(([u]) => u).sort()).toEqual(['blob:1', 'blob:2', 'blob:3']);
});
