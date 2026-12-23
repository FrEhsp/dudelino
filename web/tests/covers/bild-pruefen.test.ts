/** What normalizeCover stores of a picture (Prüfbericht netz N8, N10). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeCover } from '../../src/ui/image';
import { tinyJpeg, tinyPng } from '../stickers/fixtures';

/** A browser's picture functions, as far as normalizeCover needs them. */
function browser(width = 600, height = 600) {
  const decoded: string[] = [];
  vi.stubGlobal('createImageBitmap', async (b: Blob) => (decoded.push(b.type), { width, height, close() {} }));
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor(readonly width: number, readonly height: number) {}
      getContext = () => ({ fillRect() {}, drawImage() {} });
      convertToBlob = async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 9])], { type: 'image/jpeg' });
    },
  );
  return decoded;
}
afterEach(() => vi.unstubAllGlobals());

/** A JPEG whose note says it is to be turned (EXIF orientation). */
function turned(orientation: number): Uint8Array {
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
  const j = tinyJpeg();
  return new Uint8Array([...j.subarray(0, 2), 0xff, 0xe1, 0, exif.length + 2, ...exif, ...j.subarray(2)]);
}
function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(tinyPng());
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}

describe('a picture for a cover', () => {
  it('keeps the bytes of a small upright JPEG', async () => {
    browser();
    expect((await normalizeCover(tinyJpeg())).data).toEqual(tinyJpeg());
    expect((await normalizeCover(turned(1))).data).toEqual(turned(1));
  });

  it('stores a turned photo upright', async () => {
    browser();
    expect([...(await normalizeCover(turned(6))).data]).toEqual([0xff, 0xd8, 0xff, 9]);
  });

  it('goes by the first bytes, not by the name: a PNG called .jpg becomes a JPEG', async () => {
    const decoded = browser();
    const r = await normalizeCover(tinyPng(), 'image/jpeg');
    expect([...r.data]).toEqual([0xff, 0xd8, 0xff, 9]);
    expect(decoded).toEqual(['image/png']);
  });

  it('turns down a picture of too many pixels before unpacking it', async () => {
    const decoded = browser();
    await expect(normalizeCover(png(12000, 12000))).rejects.toThrow('12000 × 12000 Pixeln zu groß');
    expect(decoded).toEqual([]);
    await normalizeCover(png(8000, 8000));
    expect(decoded).toHaveLength(1);
  });
});
