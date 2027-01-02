/**
 * Draws the stickers of a print file on several cores: each worker (draw.worker.ts) draws one sticker with the same code
 * as the page (drawing.ts) and packs it as JPEG. The page only gets the pictures ready and puts the file together.
 */
import type { DrawableImage } from '../../core/stickers/image';
import type { DrawJob } from './drawing';
import type { FontId } from './fonts';
import type { Packed } from './pipeline';
import type { StickerItem } from './content';

/** A picture many stickers share (the logo): sent to a worker once, afterwards only its number. */
export interface SharedPicture {
  id: number;
  image?: ImageBitmap;
}

/** What goes to a worker for one sticker: the job with its pictures copied and its fonts by name. */
export interface DrawRequest {
  nr: number;
  quality: number;
  job: DrawJob;
  font: FontId;
  numberFont?: FontId;
  logo?: SharedPicture;
  pictogram?: SharedPicture;
}

export interface DrawAnswer {
  nr: number;
  /** null: it did not work there, the page draws this sticker itself. */
  packed: Packed | null;
}

/** The part of Worker the pool needs, so the GTK app can put a process in its place. */
export interface DrawWorkerLike {
  postMessage(msg: DrawRequest, transfer: Transferable[]): void;
  onmessage: ((e: { data: DrawAnswer }) => void) | null;
  onerror: ((e: { preventDefault?(): void }) => void) | null;
  terminate(): void;
}

let makeWorker = (): DrawWorkerLike | null =>
  typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' ? null : (new Worker(new URL('./draw.worker.ts', import.meta.url), { type: 'module' }) as DrawWorkerLike);

/** For a platform without web workers (the GTK app). */
export function setDrawWorkerFactory(make: () => DrawWorkerLike | null): void {
  makeWorker = make;
}

/** How long a worker may take for one sticker, its start included. */
const STICKER_MS = 30_000;

/** So many workers: one core stays free for the page; each takes up to 100 MB while it draws, so few on a small computer. */
function maxWorkers(): number {
  const { hardwareConcurrency: cores = 2, deviceMemory = 8 } = (globalThis.navigator ?? {}) as Partial<Navigator> & { deviceMemory?: number };
  return Math.max(1, Math.min(deviceMemory < 4 ? 1 : deviceMemory < 8 ? 2 : 4, cores - 1));
}

/** In an object, or awaiting `send` would await the sticker too. null: not drawn there. */
export interface Sent {
  answer: Promise<Packed | null>;
}

class Drawer {
  waiting = new Map<number, (packed: Packed | null) => void>();
  private sent = new WeakMap<object, number>();
  private broken = false;

  constructor(private readonly worker: DrawWorkerLike) {
    worker.onmessage = (e) => this.waiting.get(e.data.nr)?.(e.data.packed);
    worker.onerror = (e) => { e.preventDefault?.(); this.close(); };
  }

  private async shared(image: DrawableImage | null | undefined, transfer: Transferable[]): Promise<SharedPicture | undefined> {
    if (!image) return undefined;
    const known = this.sent.get(image);
    if (known) return { id: known };
    const id = ++last;
    // Before the copy is made: the next sticker for this worker is sent after this one (DrawPool.send).
    this.sent.set(image, id);
    return { id, image: await copyOf(image, transfer) };
  }

  /** Resolves once the pictures are copied and the job is off, with the promise of the finished sticker. */
  async send(job: DrawJob, quality: number): Promise<Sent> {
    if (this.broken) return { answer: Promise.resolve(null) };
    const nr = ++last;
    const answer = new Promise<Packed | null>((resolve) => {
      const timer = setTimeout(() => this.close(), STICKER_MS);
      this.waiting.set(nr, (packed) => { clearTimeout(timer); this.waiting.delete(nr); resolve(packed); });
    });
    try {
      const transfer: Transferable[] = [];
      const { options } = job;
      const picture = options.picture && {
        ...options.picture,
        image: await copyOf(options.picture.image, transfer),
        backdrop: options.picture.backdrop && (await copyOf(options.picture.backdrop, transfer)),
      };
      const logo = await this.shared(options.logo, transfer);
      const pictogram = 'pictogram' in options ? await this.shared(options.pictogram, transfer) : undefined;
      const plain = { ...job, options: { ...options, item: plainItem(options.item), picture, logo: undefined, pictogram: undefined, font: undefined, numberFont: undefined } } as unknown as DrawJob;
      this.worker.postMessage({ nr, quality, job: plain, font: options.font.id, numberFont: 'numberFont' in options ? options.numberFont?.id : undefined, logo, pictogram }, transfer);
    } catch {
      // What was sent of the logo is unknown now: this worker gets no more.
      this.close();
    }
    return { answer };
  }

  close(): void {
    this.broken = true;
    this.worker.terminate();
    for (const done of [...this.waiting.values()]) done(null);
  }
}

let last = 0;

async function copyOf(image: DrawableImage, transfer: Transferable[]): Promise<ImageBitmap> {
  const copy = await createImageBitmap(image as ImageBitmapSource);
  transfer.push(copy);
  return copy;
}

/** The item without what cannot travel: its picture is sent beside it, the symbol's component only gives its name. */
function plainItem(item: StickerItem): StickerItem {
  const icon = { displayName: item.icon.displayName ?? item.icon.name, name: item.icon.name } as unknown as StickerItem['icon'];
  return { ...item, icon, picture: item.picture && { kind: 'url', url: '' } };
}

export interface DrawPool {
  /** Keep so many stickers under way: every worker draws one and has the next one waiting. */
  readonly atOnce: number;
  send(job: DrawJob, quality: number): Promise<Sent>;
  close(): void;
}

/** Workers for so many different stickers; null when one is not worth it or this device has none. */
export async function startDrawPool(stickers: number): Promise<DrawPool | null> {
  if (stickers < 2) return null;
  const drawers: Drawer[] = [];
  try {
    for (let i = Math.min(stickers, maxWorkers()); i > 0; i--) {
      const worker = makeWorker();
      if (worker) drawers.push(new Drawer(worker));
    }
  } catch { /* no module workers here: with those that started, or without */ }
  if (!drawers.length) return null;
  return {
    atOnce: drawers.length * 2,
    send: (job, quality) => drawers.reduce((a, b) => (b.waiting.size < a.waiting.size ? b : a)).send(job, quality),
    close: () => drawers.forEach((d) => d.close()),
  };
}
