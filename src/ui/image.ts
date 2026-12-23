/** Browser-only image helpers for covers. */
import { pictureSizeFromHead, readJpegOrientation, sniffImageType } from '../core/stickers/image';

export const COVER_MAX_PX = 1200;

/** Most pixels of a picture that is decoded: a phone's 200 megapixels as JPEG (read smaller), less for formats that unpack whole. */
const MAX_JPEG_PIXELS = 250_000_000;
const MAX_PIXELS = 80_000_000;

/** Decodes any image the browser understands and stores it as a reasonably sized JPEG. */
export async function normalizeCover(input: Blob | Uint8Array, mimeType = 'image/jpeg', maxPx = COVER_MAX_PX): Promise<{ data: Uint8Array; mimeType: string; width: number; height: number }> {
  const bytes = input instanceof Blob ? new Uint8Array(await input.arrayBuffer()) : input;
  // What it is, not what the name or the server says: a PNG called .jpg is no JPEG.
  const type = sniffImageType(bytes) ?? (input instanceof Blob ? input.type || mimeType : mimeType);
  const size = pictureSizeFromHead(bytes);
  // Before it is unpacked: a small file can hold a picture that fills the memory.
  if (size && size.width * size.height > (type === 'image/jpeg' ? MAX_JPEG_PIXELS : MAX_PIXELS)) {
    throw new Error(`Das Bild ist mit ${size.width} × ${size.height} Pixeln zu groß. Ein kleineres nehmen, 1200 Pixel reichen.`);
  }
  const blob = new Blob([bytes as BlobPart], { type });
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new Error('Das Bild lässt sich nicht öffnen. Ein JPG- oder PNG-Bild nehmen.');
  }
  const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  // Small JPEGs that fit already: keep the original bytes, no quality loss. Not one that is turned only by a note in it
  // (photos from a phone): not everything that shows the cover reads that note, so the turned picture is stored.
  if (scale === 1 && sniffImageType(bytes) === 'image/jpeg' && readJpegOrientation(bytes) === 1 && bytes.length < 600 * 1024) {
    bitmap.close();
    return { data: new Uint8Array(bytes), mimeType: 'image/jpeg', width: w, height: h };
  }
  const out = await drawJpeg(bitmap, w, h);
  return { data: new Uint8Array(await out.arrayBuffer()), mimeType: 'image/jpeg', width: w, height: h };
}

/** Draws on white and encodes as JPEG. Older Safari (before 16.4) has no OffscreenCanvas with 2D: then a page canvas does it. */
async function drawJpeg(bitmap: ImageBitmap, w: number, h: number): Promise<Blob> {
  const draw = (ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);
  };
  try {
    let offscreen: OffscreenCanvas | null = null;
    let ctx: OffscreenCanvasRenderingContext2D | null = null;
    try {
      offscreen = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : null;
      ctx = offscreen?.getContext('2d') ?? null;
    } catch {
      // Some engines have OffscreenCanvas without 2D and throw here: the page canvas below does it.
      offscreen = null;
    }
    if (offscreen && ctx && typeof offscreen.convertToBlob === 'function') {
      draw(ctx);
      return await offscreen.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const pageCtx = canvas.getContext('2d');
    if (!pageCtx) throw new Error('Das Bild lässt sich nicht umrechnen. Seite neu laden und noch einmal versuchen.');
    draw(pageCtx);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Das Bild lässt sich nicht umrechnen. Ein kleineres JPG- oder PNG-Bild nehmen.'))), 'image/jpeg', 0.9),
    );
  } finally {
    bitmap.close();
  }
}

export function bytesToObjectUrl(data: Uint8Array, mimeType: string): string {
  return URL.createObjectURL(new Blob([data as BlobPart], { type: mimeType }));
}
