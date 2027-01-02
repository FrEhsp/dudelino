/** The other end of drawpool.ts, in the worker: puts a job together again from what was sent. */
import type { DrawJob } from './drawing';
import type { DrawRequest, SharedPicture } from './drawpool';
import { stickerFont } from './fonts';

const shared = new Map<number, ImageBitmap>();

function pictureOf(p: SharedPicture | undefined): ImageBitmap | null {
  if (!p) return null;
  if (p.image) shared.set(p.id, p.image);
  const image = shared.get(p.id);
  if (!image) throw new Error('Picture missing');
  return image;
}

export function restoreJob(r: DrawRequest): DrawJob {
  const { job } = r;
  const options = { ...job.options, font: stickerFont(r.font), logo: pictureOf(r.logo), pictogram: pictureOf(r.pictogram), numberFont: r.numberFont && stickerFont(r.numberFont) };
  return { ...job, options } as DrawJob;
}
