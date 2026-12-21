/** Which colours of a cover go where on a "Kassette" sticker (final audit 17.10.2026). */
import { describe, expect, it } from 'vitest';
import { colorDistance, colourfulness, contrast, fromHex, luminance, paperOf, WHITE, type Palette, type RGB } from '../../src/core/stickers/color';
import { cassetteColors } from '../../src/features/stickers/tape';

const palette = (dominant: RGB, swatches: [string, number][]): Palette => ({
  dominant,
  vibrant: dominant,
  muted: dominant,
  dark: fromHex('#202020'),
  light: fromHex('#f4f0e8'),
  swatches: swatches.map(([hex, population]) => ({ color: fromHex(hex), population })),
});

describe('the colours of a cassette sticker', () => {
  it("prints the label in the cover's main colour, the spine a shade of it (Frank 17.11.2026)", () => {
    const magenta = fromHex('#e2007a');
    const c = cassetteColors({ palette: palette(fromHex('#f0c060'), [['#e2007a', 0.3], ['#f0c060', 0.2], ['#3a7bd5', 0.1]]) });
    expect(colorDistance(c.field, magenta)).toBeLessThan(0.1);
    expect(colorDistance(c.band, c.field)).toBeGreaterThanOrEqual(0.1);
    expect(contrast(c.onPaper, c.field)).toBeGreaterThanOrEqual(3);
  });

  it('gives the spine the strongest other colour beside a coloured ground, not a soft one', () => {
    const yellow = fromHex('#feed02');
    const c = cassetteColors({ palette: palette(yellow, [['#feed02', 0.64], ['#ca746c', 0.2], ['#c92675', 0.03]]), calm: yellow });
    expect(c.field).toEqual(yellow);
    expect(colorDistance(c.band, fromHex('#c92675'))).toBeLessThan(0.05);
    expect(contrast(c.onPaper, yellow)).toBeGreaterThanOrEqual(4.5);
  });

  it('gives a dark cover without strong colour a dark label, as a black CD (Fable 17.11.2026)', () => {
    const c = cassetteColors({ palette: palette(fromHex('#2a2620'), [['#2a2620', 0.6], ['#5a5040', 0.3]]) });
    expect(luminance(c.field)).toBeLessThan(0.06);
    expect(contrast(c.onPaper, c.field)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the colour chosen for the sticker on the spine', () => {
    const own = fromHex('#2a9d8f');
    const c = cassetteColors({ palette: palette(fromHex('#feed02'), [['#feed02', 0.9]]), calm: fromHex('#feed02'), own });
    // A touch darker at most, for white writing on it.
    expect(colorDistance(c.band, own)).toBeLessThan(0.12);
  });
});

describe('a pale cover edge as paper', () => {
  it('turns greyish and creamy whites into white, softens a faint tint, and keeps real colours', () => {
    expect(paperOf(fromHex('#e4dadc'))).toEqual(WHITE);
    expect(paperOf(fromHex('#faf6ea'))).toEqual(WHITE);
    expect(paperOf(fromHex('#feed02'))).toEqual(fromHex('#feed02'));
    expect(paperOf(fromHex('#3a7bd5'))).toEqual(fromHex('#3a7bd5'));
  });
});

describe('Fable 17.11.2026: clear fields and the cover\'s own ground', () => {
  const ok = (h: string) => fromHex(h);
  it("does not run a middle-tone edge on, but prints the cover's colour clearly", () => {
    const purple = ok('#8a4f9e');
    const c = cassetteColors({ palette: palette(purple, [['#8a4f9e', 0.25], ['#3a7bd5', 0.2], ['#888888', 0.5]]), calm: purple });
    expect(colourfulness(c.field)).toBeGreaterThanOrEqual(0.1);
    expect(contrast(c.onPaper, c.field)).toBeGreaterThanOrEqual(3);
  });

  it('gives a cover of one strong colour a label in that colour, as modern CDs (Frank 17.11.2026)', () => {
    const red = ok('#d8262c');
    const c = cassetteColors({ palette: palette(red, [['#d8262c', 0.5], ['#3a7bd5', 0.2]]), calm: red });
    expect(colorDistance(c.field, red)).toBeLessThan(0.08);
    expect(colorDistance(c.band, c.field)).toBeGreaterThanOrEqual(0.1);
    expect(contrast(c.onPaper, c.field)).toBeGreaterThanOrEqual(3);
  });

  it('keeps a light or a dark edge running on', () => {
    const pink = ok('#f6d4e4');
    expect(cassetteColors({ palette: palette(pink, [['#e2007a', 0.3], ['#f6d4e4', 0.5]]), calm: pink }).field).toEqual(pink);
  });

  it('takes a ground of a quarter of the cover over a small loud accent (Pumuckl: red stocking on green)', () => {
    const c = cassetteColors({ palette: palette(ok('#1f8a50'), [['#1f8a50', 0.55], ['#e0201c', 0.09]]) });
    // A green label with a darker green spine, not the red accent.
    expect(colorDistance(c.field, ok('#1f8a50'))).toBeLessThan(0.08);
    expect(colorDistance(c.band, ok('#e0201c'))).toBeGreaterThan(0.2);
  });
});
