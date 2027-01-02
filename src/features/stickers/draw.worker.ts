/** Web Worker that draws stickers for print files and packs them as JPEG (drawpool.ts). */
import { canvasToBlob } from '../../core/stickers/image';
import { restoreJob } from './drawjobs';
import { drawJob } from './drawing';
import type { DrawAnswer, DrawRequest } from './drawpool';
import { requireStickerFont } from './fonts';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const answer = (msg: DrawAnswer) => scope.postMessage(msg);

scope.onmessage = async (e: MessageEvent<DrawRequest>) => {
  const { nr, quality, font, numberFont } = e.data;
  try {
    // Without its font the sticker would look different here: then the page draws it.
    const job = restoreJob(e.data);
    await Promise.all([requireStickerFont(font), numberFont && requireStickerFont(numberFont)]);
    const canvas = drawJob(job);
    const { width, height } = canvas;
    const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    answer({ nr, packed: blob.size && blob.type === 'image/jpeg' ? { blob, width, height } : null });
    canvas.width = canvas.height = 0;
  } catch {
    answer({ nr, packed: null });
  }
};
