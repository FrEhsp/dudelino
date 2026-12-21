// Klassisch is always washed out, Unschärfe and Helligkeit fine-tune it; Bildkarte puts the cover on white
// paper or its own colour (Frank 01.12.2026).
import { describe, expect, it } from 'vitest';
import { DEFAULT_DESIGN, designFor } from '../../src/features/stickers/design';
import { parseStickerLook } from '../../src/core/tonuino/catalog';
import { blurLFor, blurMmFor } from '../../src/features/stickers/render';

describe('Klassisch fine-tuning', () => {
  it('starts as made: 10 mm blur, lightness .08–.9', () => {
    expect(DEFAULT_DESIGN.blurAmount).toBeUndefined();
    expect(blurMmFor()).toBe(10);
    expect(blurMmFor(0.5)).toBe(10);
    expect(blurLFor()).toEqual([0.08, 0.9]);
  });
  it('runs from a light veil to a wide blur, darker to lighter', () => {
    expect(blurMmFor(0)).toBe(3);
    expect(blurMmFor(1)).toBe(20);
    expect(blurLFor(0)[1]).toBeLessThan(0.9);
    expect(blurLFor(1)[0]).toBeGreaterThan(0.08);
  });
  it('one sticker may have its own values', () => {
    const d = { ...DEFAULT_DESIGN, style: 'blur' as const };
    expect(designFor({ design: { blurAmount: 0.8 } }, d).blurAmount).toBe(0.8);
    expect(designFor({ design: { blurLight: 0.5 } }, d)).toBe(d);
  });
  it('keeps only values 0..1 and known grounds when read back', () => {
    expect(parseStickerLook({ blurAmount: 0.3, blurLight: 2 })).toEqual({ blurAmount: 0.3 });
    expect(parseStickerLook({ cardGround: 'cover' })).toEqual({ cardGround: 'cover' });
    expect(parseStickerLook({ cardGround: 'rainbow', ground: 'paper' })).toBeUndefined();
  });
});

describe('Bildkarte ground', () => {
  it('white paper unless the own colour is chosen', () => {
    const d = { ...DEFAULT_DESIGN, style: 'bild' as const };
    expect(d.cardGround).toBeUndefined();
    expect(designFor({ design: { cardGround: 'cover' } }, d).cardGround).toBe('cover');
    expect(designFor({ design: { cardGround: 'paper' } }, d)).toBe(d);
  });
});
