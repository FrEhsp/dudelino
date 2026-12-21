/**
 * Vollbild upright (Frank 18.11.2026, „Zugeschnitten lassen“): always edge to edge, cut, also made smaller; a cover
 * above a colour band is Kassette without its strip (Frank 18.11.2026: „nicht das eine mit dem anderen baubar“).
 */
import { describe, expect, it } from 'vitest';
import { Music } from 'lucide-preact';
import type { StickerGeometry } from '../../src/core/stickers/layout';
import type { StickerItem } from '../../src/features/stickers/content';
import { DEFAULT_DESIGN, type StickerDesign } from '../../src/features/stickers/design';
import { layoutFor } from '../../src/features/stickers/render';

const UPRIGHT: StickerGeometry = { widthMm: 54, heightMm: 86, bleedMm: 1.5, safeMm: 2.5, shape: 'rect' };
const ACROSS: StickerGeometry = { ...UPRIGHT, widthMm: 86, heightMm: 54 };
const ITEM: StickerItem = { key: 'a', title: 'Ronja Räubertochter', number: '27', icon: Music, flatColor: '#336699', picture: { kind: 'url', url: 'x' } };
const FULL: StickerDesign = { ...DEFAULT_DESIGN, style: 'full', orientation: 'portrait' };
const TAPE: StickerDesign = { ...DEFAULT_DESIGN, style: 'tape', orientation: 'portrait' };

describe('Vollbild upright', () => {
  it('fills the sticker, cut, however it is sized', () => {
    for (const zoom of [undefined, 0, 1, 1.3]) {
      const l = layoutFor({ ...ITEM, zoom }, FULL, UPRIGHT, false, 1);
      expect(l.band).toBeUndefined();
      expect(l.picture.y).toBeLessThan(0);
      expect(l.picture.y + l.picture.height).toBeGreaterThan(UPRIGHT.heightMm);
    }
  });

  it('keeps stickers across on the picture', () => {
    expect(layoutFor({ ...ITEM, zoom: 0 }, { ...FULL, orientation: 'landscape' }, ACROSS, false, 1).band).toBeUndefined();
  });
});

describe('Kassette without its strip', () => {
  it('upright: the cover from the top edge, the number beside the title, the logo at the foot', () => {
    const l = layoutFor(ITEM, { ...TAPE, showSpine: false }, UPRIGHT, true, 1);
    expect(l.tape!.band.height).toBe(0);
    expect(l.tape!.head).toBeUndefined();
    expect(l.picture.y).toBeLessThan(0);
    const foot = l.tape!.foot!;
    expect(l.tape!.plate!.y).toBeGreaterThanOrEqual(foot.y);
    expect(l.logo!.y).toBeGreaterThanOrEqual(foot.y);
    // The title beside the plate.
    expect(l.text!.x + l.text!.width).toBeLessThanOrEqual(l.tape!.plate!.x);
  });

  it('across: the cover from the left edge, the number on the flap above the title', () => {
    const l = layoutFor(ITEM, { ...TAPE, orientation: 'landscape', showSpine: false }, ACROSS, true, 1);
    expect(l.tape!.band.width).toBe(0);
    expect(l.picture.x).toBeLessThan(0);
    expect(l.tape!.plate!.x).toBeGreaterThan(l.picture.x + l.picture.width);
    expect(l.text!.y).toBeGreaterThan(l.tape!.plate!.y + l.tape!.plate!.height);
  });

  it('keeps the strip as before when on', () => {
    const l = layoutFor(ITEM, TAPE, UPRIGHT, true, 1);
    expect(l.tape!.band.height).toBeGreaterThan(5);
    expect(l.tape!.head).toBeDefined();
  });
});
