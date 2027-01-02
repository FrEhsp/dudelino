import { describe, expect, it } from 'vitest';
import { isVideoStill } from '../../src/features/add/session';

/** Just the PNG signature and IHDR chunk, enough to read the size. */
function pngHead(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  b[24] = 8;
  b[25] = 6;
  return b;
}

describe('pictures in the tags', () => {
  it('takes a wide video still for no cover', () => {
    expect(isVideoStill(pngHead(1280, 720))).toBe(true);
    expect(isVideoStill(pngHead(600, 400))).toBe(true);
  });
  it('keeps square and slightly wide covers', () => {
    expect(isVideoStill(pngHead(500, 500))).toBe(false);
    expect(isVideoStill(pngHead(700, 500))).toBe(false);
    expect(isVideoStill(new Uint8Array([1, 2, 3]))).toBe(false);
  });
});
