import type { CanvasLike } from '../../core/stickers/image';

/** Packs canvases as JPEG beside the page. Same encoder and same picture as canvasToBlob, only not in its way. */
export interface JpegWorker {
  /** Takes the pixels out of the canvas (it is empty afterwards); null when it did not work. */
  encode(canvas: CanvasLike, quality: number): Promise<Blob | null>;
  close(): void;
}

/** How long the worker may take: to answer its first small picture, and for one sticker. */
const START_MS = 4_000;
const STICKER_MS = 30_000;

/** Starts the worker and tries it on a small picture. null: this browser cannot do it, the page packs itself. */
export async function startJpegWorker(): Promise<JpegWorker | null> {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./jpeg.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  let last = 0;
  let broken = false;
  const waiting = new Map<number, (blob: Blob | null) => void>();
  const fail = () => { broken = true; for (const done of [...waiting.values()]) done(null); };
  worker.onerror = (e) => { e.preventDefault(); fail(); };
  worker.onmessageerror = fail;
  worker.onmessage = (e: MessageEvent<{ nr: number; blob: Blob | null }>) => waiting.get(e.data.nr)?.(e.data.blob);
  const ask = (canvas: OffscreenCanvas, quality: number, ms: number) =>
    new Promise<Blob | null>((resolve) => {
      if (broken) return resolve(null);
      const nr = ++last;
      const done = (blob: Blob | null) => { clearTimeout(timer); waiting.delete(nr); resolve(blob?.type === 'image/jpeg' && blob.size ? blob : null); };
      const timer = setTimeout(fail, ms);
      waiting.set(nr, done);
      try {
        const bitmap = canvas.transferToImageBitmap();
        worker.postMessage({ nr, bitmap, quality }, [bitmap]);
      } catch { done(null); }
    });
  const probe = new OffscreenCanvas(8, 8);
  const ready = !!probe.getContext('2d') && !!(await ask(probe, 0.9, START_MS));
  if (!ready) { worker.terminate(); return null; }
  return {
    encode: (canvas, quality) => (canvas instanceof OffscreenCanvas ? ask(canvas, quality, STICKER_MS) : Promise.resolve(null)),
    close: () => { fail(); worker.terminate(); },
  };
}
