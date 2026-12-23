/** Web Worker that packs drawn stickers as JPEG (jpegworker.ts): the page keeps drawing the next one meanwhile. */
const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (e: MessageEvent<{ nr: number; bitmap: ImageBitmap; quality: number }>) => {
  const { nr, bitmap, quality } = e.data;
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    scope.postMessage({ nr, blob });
  } catch {
    scope.postMessage({ nr, blob: null });
  } finally {
    bitmap.close();
  }
};
