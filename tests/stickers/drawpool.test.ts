/** Stickers drawn by workers: nothing gets lost when one fails, and the page then draws them itself (null). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrawJob } from '../../src/features/stickers/drawing';
import { setDrawWorkerFactory, startDrawPool, type DrawAnswer, type DrawRequest, type DrawWorkerLike } from '../../src/features/stickers/drawpool';

class FakeWorker implements DrawWorkerLike {
  onmessage: DrawWorkerLike['onmessage'] = null;
  onerror: DrawWorkerLike['onerror'] = null;
  got: DrawRequest[] = [];
  closed = false;
  constructor(private readonly answer: (r: DrawRequest, w: FakeWorker) => void) {}
  postMessage(r: DrawRequest) { this.got.push(r); this.answer(r, this); }
  terminate() { this.closed = true; }
}
const packed = (nr: number): DrawAnswer => ({ nr, packed: { nr } as never });
const logo = { width: 5, height: 5 };
const job = (title: string) => ({
  kind: 'sticker', frame: {}, geometry: {}, pxPerMm: 8,
  options: { item: { title, icon: { displayName: 'Musik' }, picture: { kind: 'blob' } }, picture: { image: { width: 9, height: 9 } }, logo, font: { id: 'round' }, design: {} },
}) as unknown as DrawJob;

let workers: FakeWorker[] = [];
const use = (answer: (r: DrawRequest, w: FakeWorker) => void) => setDrawWorkerFactory(() => { const w = new FakeWorker(answer); workers.push(w); return w; });

beforeEach(() => {
  workers = [];
  vi.stubGlobal('createImageBitmap', async (i: object) => ({ ...i }));
  vi.stubGlobal('navigator', { hardwareConcurrency: 4 });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('startDrawPool', () => {
  it('leaves a core free, and needs no workers for one sticker', async () => {
    use((r, w) => queueMicrotask(() => w.onmessage?.({ data: packed(r.nr) })));
    expect(await startDrawPool(1)).toBeNull();
    const pool = (await startDrawPool(40))!;
    expect(workers).toHaveLength(3);
    expect(pool.atOnce).toBe(6);
    pool.close();
    expect(workers.every((w) => w.closed)).toBe(true);
  });

  it('is none where the device has none', async () => {
    setDrawWorkerFactory(() => null);
    expect(await startDrawPool(9)).toBeNull();
    setDrawWorkerFactory(() => { throw new Error('nein'); });
    expect(await startDrawPool(9)).toBeNull();
  });

  it('gives each sticker its own answer, and sends the logo to a worker once', async () => {
    use((r, w) => setTimeout(() => w.onmessage?.({ data: { nr: r.nr, packed: { title: (r.job.options as { item: { title: string } }).item.title } as never } }), r.nr % 3));
    const pool = (await startDrawPool(9))!;
    const sent = [];
    for (let i = 0; i < 9; i++) sent.push(await pool.send(job(`T${i}`), 0.9));
    expect(await Promise.all(sent.map((s) => s.answer))).toEqual(Array.from({ length: 9 }, (_, i) => ({ title: `T${i}` })));
    for (const w of workers) {
      expect(w.got.length).toBe(3);
      expect(w.got.map((r) => !!r.logo?.image)).toEqual([true, false, false]);
      expect(new Set(w.got.map((r) => r.logo?.id)).size).toBe(1);
    }
    pool.close();
  });

  it('answers null for what a broken worker had, and for what comes after', async () => {
    use((_, w) => queueMicrotask(() => w.onerror?.({})));
    const pool = (await startDrawPool(4))!;
    const sent = [];
    for (let i = 0; i < 4; i++) sent.push(await pool.send(job('x'), 0.9));
    expect(await Promise.all(sent.map((s) => s.answer))).toEqual([null, null, null, null]);
    pool.close();
  });

  it('gives up on a worker that never answers', async () => {
    vi.useFakeTimers();
    use(() => undefined);
    const pool = (await startDrawPool(2))!;
    const { answer } = await pool.send(job('x'), 0.9);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(await answer).toBeNull();
    pool.close();
  });
});
