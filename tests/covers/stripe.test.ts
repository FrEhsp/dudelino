import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractPalette, rgbToOklab, fromHex } from '../../src/core/stickers/color';

/** A 64 × 64 picture of coloured bands: [colour, share]. */
function picture(...parts: [string, number][]): Uint8ClampedArray {
  const px = new Uint8ClampedArray(64 * 64 * 4);
  let row = 0;
  for (const [hex, share] of parts) {
    const { r, g, b } = fromHex(hex);
    const to = Math.min(64, row + Math.round(share * 64));
    for (let i = row * 64; i < to * 64; i++) px.set([r, g, b, 255], i * 4);
    row = to;
  }
  return px;
}
const hue = (hex: string) => { const o = rgbToOklab(fromHex(hex)); return ((Math.atan2(o.b, o.a) * 180) / Math.PI + 360) % 360; };

describe('stripes of „Meine Box“ in the cover’s colour', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('takes the main colour: blue sky over brown planks, an orange ground', async () => {
    const { measureStripe } = await import('../../src/features/covers/stripe');
    const blue = measureStripe(new Uint8Array([1]), picture(['#1fb4e6', 0.7], ['#6b3f1d', 0.3]), 64, 64);
    expect(hue(blue)).toBeGreaterThan(180);
    expect(hue(blue)).toBeLessThan(260);
    const orange = measureStripe(new Uint8Array([2]), picture(['#e8762b', 0.8], ['#5a3a22', 0.2]), 64, 64);
    expect(hue(orange)).toBeGreaterThan(30);
    expect(hue(orange)).toBeLessThan(70);
  });

  it('keeps a calm sage cover sage', async () => {
    const { stripeColor } = await import('../../src/features/stickers/tape');
    const o = rgbToOklab(stripeColor(extractPalette(picture(['#87927a', 0.8], ['#c9cec2', 0.2]), 64, 64)));
    expect(Math.hypot(o.a, o.b)).toBeLessThan(0.06);
    expect(o.L).toBeLessThanOrEqual(0.57);
  });

  it('remembers colours by the picture’s bytes, over a restart', async () => {
    const cover = new Uint8Array(5000).map((_, i) => (i * 7) % 251), other = cover.slice();
    other[0] ^= 1;
    const a = await import('../../src/features/covers/stripe');
    expect(a.knownStripe(cover)).toBeUndefined();
    const color = a.measureStripe(cover, picture(['#c01818', 1]), 64, 64);
    a.saveStripes();
    vi.resetModules();
    const b = await import('../../src/features/covers/stripe');
    expect(b.knownStripe(cover.slice())).toBe(color);
    expect(b.knownStripe(other)).toBeUndefined();
  });

  it('survives a broken memory', async () => {
    store.set('dudelino:streifen', '{"x":');
    const { knownStripe } = await import('../../src/features/covers/stripe');
    expect(knownStripe(new Uint8Array([1]))).toBeUndefined();
  });

  it('writes dark digits on yellow only', async () => {
    const { darkOnStripe } = await import('../../src/features/covers/stripe');
    expect(darkOnStripe('#e7c348')).toBe(true);
    for (const c of ['#c0392b', '#2e86c1', '#e5803a', '#549a44']) expect(darkOnStripe(c)).toBe(false);
  });
});
