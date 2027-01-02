import { describe, expect, it } from 'vitest';
import { fewReads } from '../../src/core/library/fewreads';
import type { ByteSource } from '../../src/platform/types';

const BLOCK = 64 * 1024;

function counted(bytes: Uint8Array, fail = 0): ByteSource & { reads: [number, number][] } {
  const reads: [number, number][] = [];
  let left = fail;
  return {
    name: 'a.mp3', size: bytes.length, path: '/a.mp3', reads,
    read: async (start, length) => {
      reads.push([start, length]);
      if (left-- > 0) throw new Error('weg');
      return bytes.slice(start, start + length);
    },
  };
}
const noise = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + (i >> 8) * 17) & 255);

describe('fewReads', () => {
  it('gives the bytes of the file, wherever a read lies', async () => {
    for (const size of [10, BLOCK - 1, BLOCK, BLOCK + 1, 3 * BLOCK + 777]) {
      const bytes = noise(size);
      const s = fewReads(counted(bytes));
      for (const [at, n] of [[0, 1], [0, 12], [0, size], [size - 3, 3], [size - 3, 10], [size, 5], [BLOCK - 5, 10], [BLOCK - 5, BLOCK], [BLOCK, 20], [2 * BLOCK - 1, 2], [5, 2 * BLOCK]]) {
        if (at < 0) continue;
        expect(await s.read(at, n), `${size}: ${at}+${n}`).toEqual(bytes.slice(at, at + n));
      }
    }
  });

  it('reads the start and the end of a file once each', async () => {
    const f = counted(noise(5 * BLOCK));
    const s = fewReads(f);
    await Promise.all([s.read(0, 12), s.read(0, 10), s.read(100, 16_000)]);
    for (const n of [128, 32, 15, 10]) await s.read(f.size - n, n);
    expect(f.reads).toEqual([[0, BLOCK], [4 * BLOCK, BLOCK]]);
  });

  it('hands out bytes of its own each time', async () => {
    const s = fewReads(counted(noise(100)));
    (await s.read(0, 4)).fill(9);
    expect(await s.read(0, 4)).toEqual(noise(4));
  });

  it('asks again after a failed read, and passes long reads on', async () => {
    const f = counted(noise(3 * BLOCK), 1);
    const s = fewReads(f);
    await expect(s.read(0, 4)).rejects.toThrow('weg');
    expect(await s.read(0, 4)).toEqual(noise(4));
    await s.read(0, BLOCK + 1);
    expect(f.reads.at(-1)).toEqual([0, BLOCK + 1]);
  });

  it('keeps the rest of the source, and wraps it once', () => {
    const s = fewReads(counted(noise(4)));
    expect([s.name, s.size, s.path]).toEqual(['a.mp3', 4, '/a.mp3']);
    expect(fewReads(s)).toBe(s);
  });
});
