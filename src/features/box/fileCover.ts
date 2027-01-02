/**
 * The cover of a folder as it goes into its MP3s ("Titel-Infos bearbeiten"):
 * a small JPEG, because the MP3 player of the box has to skip it before
 * every track and big pictures make some of them stumble. Other programs
 * and players show it sharp enough.
 */
import { canvasToBlob, blobPart, createCanvas, drawImageHQ, fitWithin, get2d, imageSize, loadImageBitmap } from '../../core/stickers/image';
import type { PictureToWrite } from '../../core/audio/id3';

export const FILE_COVER_EDGE = 500;
/** Above this the quality goes down. */
export const FILE_COVER_BYTES = 80_000;

export async function fileCover(cover: Uint8Array): Promise<PictureToWrite> {
  const img = await loadImageBitmap(new Blob([blobPart(cover)]));
  const size = imageSize(img);
  const { width, height } = fitWithin(size.width, size.height, FILE_COVER_EDGE);
  const canvas = createCanvas(width, height);
  const ctx = get2d(canvas);
  // A pictogram may be see-through; JPEG would show black there.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  drawImageHQ(ctx, img, 0, 0, size.width, size.height, 0, 0, width, height);
  if ('close' in img) img.close();
  let data: Uint8Array = new Uint8Array(0);
  for (const quality of [0.85, 0.7, 0.5, 0.3]) {
    data = new Uint8Array(await (await canvasToBlob(canvas, 'image/jpeg', quality)).arrayBuffer());
    if (data.length <= FILE_COVER_BYTES) break;
  }
  return { mime: 'image/jpeg', pictureType: 3, description: '', data };
}
