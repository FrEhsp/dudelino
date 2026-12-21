/**
 * Vorschau = Druck (Stilcheck 14.11.2026):
 * F1 – Klassisch auf HERMA 5028 quer: Sticker 02 war in der Vorschau dunkelrot mit weißer Schrift, im PDF hell
 * lachsfarben mit schwarzer Schrift. Der unscharfe Hintergrund wird je px/mm etwas anders gerechnet, und die
 * Textfarbe (und damit Abdunkeln oder Aufhellen) kippte an der Grenze. Die Farbe wird jetzt immer auf der
 * Druckauflösung gemessen; Klassisch ist eingefroren, also richtet sich die Vorschau nach dem Druck.
 * F2 – Vollbild hochkant mit Querbild: das Bild füllt die ganze Fläche (seit 17.11.2026 ohne Titelbalken).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Music } from 'lucide-preact';
import { mix, type Palette, type RGB } from '../../src/core/stickers/color';
import { orientGeometry, placementBox, type StickerGeometry } from '../../src/core/stickers/layout';
import { getTemplate } from '../../src/core/stickers/templates';
import type { StickerItem } from '../../src/features/stickers/content';
import { DEFAULT_DESIGN, type StickerDesign } from '../../src/features/stickers/design';
import { stickerFont } from '../../src/features/stickers/fonts';
import { layoutFor, renderSticker, stickerZoom } from '../../src/features/stickers/render';
import { placePicture, setPrintQuality } from '../../src/core/stickers/image';

const DARK_RED: RGB = { r: 150, g: 15, b: 45 };
/** A platform whose preview draws with a coarser filter than print (GTK): its blur comes out a little darker. */
const platform = { coarse: false, printing: false };
const SALMON: RGB = { r: 245, g: 150, b: 125 };

/**
 * The blurred background, as the real one: a little different at each resolution. Here its colour slides
 * from dark red (small canvas) to salmon (large), so the text colour crosses its limit between 8 and 11.8 px/mm.
 */
vi.mock('../../src/core/stickers/image', async (orig) => {
  const real = await orig<typeof import('../../src/core/stickers/image')>();
  return {
    ...real,
    blurredBackground: (_img: unknown, width: number, height: number) => {
      const c = real.createCanvas(width, height) as unknown as { color: RGB; width: number };
      const t = Math.min(1, Math.max(0, (c.width - 700) / 600)) - (platform.coarse && !platform.printing ? 0.5 : 0);
      c.color = mix(DARK_RED, SALMON, t);
      return c;
    },
  };
});

/** A canvas of one colour: drawing a canvas onto it takes that canvas's colour; reads find it. */
class Ctx {
  fillStyle = '#000';
  strokeStyle = '#000';
  font = '10px sans-serif';
  filter = 'none';
  rects: string[] = [];
  texts: { text: string; style: string }[] = [];
  private stack: { fillStyle: string; font: string }[] = [];
  constructor(readonly canvas: FakeCanvas) {}
  getTransform() {
    return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  }
  save() {
    this.stack.push({ fillStyle: this.fillStyle, font: this.font });
  }
  restore() {
    Object.assign(this, this.stack.pop());
  }
  drawImage(src: FakeCanvas) {
    if (src.color) this.canvas.color = src.color;
  }
  fillRect() {
    this.rects.push(this.fillStyle);
  }
  measureText(text: string) {
    const px = Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 10);
    return { width: text.length * px * 0.6 };
  }
  fillText(text: string) {
    this.texts.push({ text, style: this.fillStyle });
  }
  getImageData(_x: number, _y: number, w: number, h: number) {
    const c = this.canvas.color ?? { r: 0, g: 0, b: 0 };
    const data = new Uint8ClampedArray(Math.max(1, w * h) * 4);
    for (let i = 0; i < data.length / 4; i++) data.set([c.r, c.g, c.b, 255], i * 4);
    return { data, width: w, height: h };
  }
  createImageData(w: number, h: number) {
    return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  }
  createPattern() {
    return null;
  }
  createLinearGradient() {
    return { addColorStop() {} };
  }
}
for (const name of ['beginPath', 'moveTo', 'arcTo', 'rect', 'fill', 'clip', 'closePath', 'stroke', 'translate', 'rotate', 'strokeText', 'arc', 'lineTo', 'setTransform', 'scale', 'putImageData']) {
  (Ctx.prototype as unknown as Record<string, () => void>)[name] = () => undefined;
}

class FakeCanvas {
  ctx: Ctx;
  color?: RGB;
  constructor(
    public width: number,
    public height: number,
  ) {
    this.ctx = new Ctx(this);
  }
  getContext() {
    return this.ctx;
  }
}

beforeAll(() => vi.stubGlobal('OffscreenCanvas', FakeCanvas));
afterAll(() => vi.unstubAllGlobals());

const HERMA = getTemplate('herma-5028')!;
const LABEL: StickerGeometry = { widthMm: HERMA.label.widthMm, heightMm: HERMA.label.heightMm, bleedMm: HERMA.defaultBleedMm, safeMm: HERMA.safeMarginMm, shape: 'rect' };
const PRINT = 300 / 25.4;
const GREY: RGB = { r: 120, g: 120, b: 120 };
const palette: Palette = { dominant: GREY, vibrant: GREY, muted: GREY, dark: GREY, light: GREY, swatches: [{ color: GREY, population: 1 }] };
const ITEM: StickerItem = { key: 's2', title: 'Hinter dem Schrank 7', subtitle: 'Diverse Interpreten', number: '02', icon: Music, flatColor: '#c00030', picture: { kind: 'url', url: 'x' } };

function asPrint<T>(draw: () => T): T {
  const was = platform.printing;
  platform.printing = true;
  try {
    return draw();
  } finally {
    platform.printing = was;
  }
}

function klassisch(pxPerMm: number) {
  const image = new FakeCanvas(600, 600) as unknown as OffscreenCanvas;
  const design: StickerDesign = { ...DEFAULT_DESIGN, style: 'blur', orientation: 'landscape' };
  const canvas = renderSticker({ item: ITEM, picture: { image, palette, base: GREY, generated: false }, design, geometry: LABEL, pxPerMm, font: stickerFont('round') });
  const ctx = (canvas as unknown as FakeCanvas).ctx;
  return { title: ctx.texts.find((t) => t.text.includes('Schrank'))?.style, calm: ctx.rects.find((s) => /\/ 0\.(12|2|28)\)/.test(s)) };
}

describe('F1: Klassisch looks the same in the preview and in print', () => {
  it('takes the text colour and the calming of the background from the print resolution', () => {
    const print = klassisch(PRINT);
    expect(print.title).toBeDefined();
    for (const k of [8, 4, 23.6]) expect(klassisch(k), `${k} px/mm`).toEqual(print);
  });

  it('measures as in print also where the preview draws with a coarser filter', () => {
    platform.coarse = true;
    setPrintQuality(asPrint);
    try {
      const print = asPrint(() => klassisch(PRINT));
      // White writing on the blur whenever it reads well enough (Fable 17.11.2026: dark writing on middle tones).
      expect(print.title).toBe('rgb(255 255 255)');
      expect(klassisch(8)).toEqual(print);
      expect(klassisch(4)).toEqual(print);
    } finally {
      platform.coarse = false;
      setPrintQuality((draw) => draw());
    }
  });
});

describe('F2: Vollbild upright with a wide picture fills the whole sticker', () => {
  const upright: StickerGeometry = { widthMm: 54, heightMm: 86, bleedMm: 1.5, safeMm: 2.5, shape: 'rect' };
  const turned = orientGeometry(LABEL, 'portrait');
  for (const [name, g] of [['upright label 54×86', upright], ['HERMA 5028 turned', turned]] as const) {
    it(name, () => {
      expect(g.heightMm).toBeGreaterThan(g.widthMm);
      for (const whole of [true, false]) {
        const design: StickerDesign = { ...DEFAULT_DESIGN, style: 'full', orientation: 'portrait', wholePicture: whole };
        const layout = layoutFor(ITEM, design, g, false, 2);
        expect(layout.band).toBeUndefined();
        expect(layout.scrim).toBeDefined();
        const zoom = stickerZoom(ITEM, design);
        const frame = placementBox(layout, g, zoom);
        const place = placePicture(1200, 600, frame.width, frame.height, { zoom });
        const d = { x: frame.x + place.dest.x, y: frame.y + place.dest.y, width: place.dest.width, height: place.dest.height };
        const box = layout.picture;
        const e = 0.01;
        expect(d.x).toBeLessThanOrEqual(box.x + e);
        expect(d.y).toBeLessThanOrEqual(box.y + e);
        expect(d.x + d.width).toBeGreaterThanOrEqual(box.x + box.width - e);
        expect(d.y + d.height).toBeGreaterThanOrEqual(box.y + box.height - e);
        // No band (Frank 17.11.2026 „Ganzes Bild, kein Band“): the picture runs down to the foot.
        expect(box.y + box.height).toBeGreaterThanOrEqual(g.heightMm - e);
      }
    });
  }
});
