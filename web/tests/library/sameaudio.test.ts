import { describe, expect, it } from 'vitest';
import { sameSound, sameSoundGroups, soundFingerprint } from '../../src/core/library/sameaudio';
import { applyGain, bufferSource, scanMp3 } from '../../src/core/audio';
import { memSource } from '../../src/platform/memory';
import { monoMp3, stereoMp3 } from '../audio/fixtures';

/** An ID3v2 tag of `n` bytes after its header: a different tag, the same sound. */
function tag(n: number): Uint8Array {
  const t = new Uint8Array(10 + n);
  t.set([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
  return t;
}

function sound(seed: number, length = 400_000): Uint8Array {
  let x = seed;
  return Uint8Array.from({ length }, () => ((x = (x * 1103515245 + 12345) >>> 0) >>> 24) & 0xff);
}

const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) (out.set(p, o), (o += p.length));
  return out;
};

describe('the same sound under two names', () => {
  it('finds two files with different tags and the same sound, and not a different one', async () => {
    const a = memSource('2. Kapitel 01.mp3', join(tag(1000), sound(1)));
    const b = memSource('4. Kapitel 03.mp3', join(tag(1800), sound(1)));
    const c = memSource('8. Kapitel 02.mp3', join(tag(1000), sound(2)));
    const prints = new Map(await Promise.all([a, b, c].map(async (s) => [s, await soundFingerprint(s)] as const)));
    expect(prints.get(a)).toBeDefined();
    expect(prints.get(a)).toEqual(prints.get(b));
    expect(sameSoundGroups([a, b, c], (s) => prints.get(s))).toEqual([[a, b]]);
  });

  it('looks at short files as well, and not at crumbs', async () => {
    const print = (seed: number, n: number) => soundFingerprint(memSource('x.mp3', sound(seed, n)));
    expect(sameSound(await print(1, 50_000), await print(1, 50_000))).toBe(true);
    expect(sameSound(await print(1, 50_000), await print(2, 50_000))).toBe(false);
    expect(await print(1, 2000)).toBeUndefined();
  });

  it('asks for the file only a few times: every read is a message to another process', async () => {
    const inner = memSource('x.mp3', join(tag(1000), sound(1, 4_000_000)));
    const reads: number[] = [];
    const slow = { name: inner.name, size: inner.size, read: (at: number, n: number) => (reads.push(at), inner.read(at, n)) };
    expect(await soundFingerprint(slow)).toEqual(await soundFingerprint(inner));
    // The start and the end once, the other pieces one read each.
    expect(reads.filter((at) => at < 16 * 1024)).toEqual([0]);
    expect(reads.filter((at) => at >= inner.size - 1024)).toHaveLength(1);
    expect(reads.length).toBeLessThan(18);
  });

  it('tells a file cut off early from the whole one', async () => {
    const print = (n: number) => soundFingerprint(memSource('x.mp3', sound(1).slice(0, n)));
    expect(sameSound(await print(400_000), await print(390_000))).toBe(false);
  });

  it('knows a title the app made louder and gave other tags', async () => {
    for (const mp3 of [monoMp3(), stereoMp3()]) {
      const src = bufferSource(mp3);
      const louder = await applyGain(src, await scanMp3(src), 4, { tag: tag(500) });
      const print = await soundFingerprint(memSource('002.mp3', new Uint8Array(await louder.arrayBuffer())));
      expect(sameSound(await soundFingerprint(src), print)).toBe(true);
    }
    expect(sameSound(await soundFingerprint(bufferSource(monoMp3())), await soundFingerprint(bufferSource(stereoMp3())))).toBe(false);
  });
});
