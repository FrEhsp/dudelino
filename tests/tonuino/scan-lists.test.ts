/** Reading the card with the lists of several folders in one question (Dir.lists): the same as folder by folder. */
import { describe, expect, it } from 'vitest';
import { memDir, type MemDir, type MemTree } from '../../src/platform/memory';
import type { DirEntry } from '../../src/platform/types';
import { scanSd } from '../../src/core/tonuino/sd';

const FOLDERS = 45;
const card = (): MemDir => {
  const tree: MemTree = {};
  for (let n = 1; n <= FOLDERS; n++) tree[String(n).padStart(2, '0')] = Object.fromEntries(Array.from({ length: (n % 5) + 1 }, (_, i) => [`00${i + 1}.mp3`, 100 * n + i]));
  tree.mp3 = { '0001_a.mp3': 10 };
  return memDir(tree);
};

function withLists(dir: MemDir, answer: (names: string[], lists: (DirEntry[] | null)[]) => (DirEntry[] | null)[] = (_, l) => l) {
  const asked: string[][] = [];
  const lists = async (names: string[]) => {
    asked.push(names);
    return answer(names, await Promise.all(names.map(async (n) => (await dir.dir(n)).list())));
  };
  return { root: Object.assign(dir, { lists }), asked };
}
const tracksOf = (scan: Awaited<ReturnType<typeof scanSd>>) => scan.folders.map((f) => [f.number, f.tracks.map((t) => [t.name, t.size])]);

describe('scanSd with Dir.lists', () => {
  it('finds in every folder what is in it, and asks for each once', async () => {
    const { root, asked } = withLists(card());
    const scan = await scanSd(root);
    expect(tracksOf(scan)).toEqual(tracksOf(await scanSd(card())));
    expect(scan.folders).toHaveLength(FOLDERS);
    const names = asked.flat();
    expect(new Set(names).size).toBe(names.length);
    expect(asked.length).toBeLessThan(6);
  });

  it('asks alone for a folder that did not come along', async () => {
    const { root } = withLists(card(), (names, l) => l.map((x, i) => (['07', '16', '17', '45'].includes(names[i]) ? null : x)));
    expect(tracksOf(await scanSd(root))).toEqual(tracksOf(await scanSd(card())));
  });

  it('reads folder by folder when the question fails', async () => {
    const { root } = withLists(card(), () => { throw new Error('weg'); });
    expect(tracksOf(await scanSd(root))).toEqual(tracksOf(await scanSd(card())));
  });
});
