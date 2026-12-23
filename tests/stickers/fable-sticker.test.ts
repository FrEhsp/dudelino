/** The findings of the sticker audit of 22.12.2026 (S1 to S6), drawn on a stand-in canvas that rounds letters to whole pixels as Pango does. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Music } from 'lucide-preact';
import { contrast, fromHex, type Palette, type RGB } from '../../src/core/stickers/color';
import { orientGeometry, stickerLayout, type LayoutStyle, type StickerGeometry } from '../../src/core/stickers/layout';
import { fitMark } from '../../src/core/stickers/text';
import { motifFrame } from '../../src/core/stickers/margin';
import { CARD_HEIGHT_MM, CARD_WIDTH_MM, customTemplate, type LabelTemplate } from '../../src/core/stickers/templates';
import { onPaper, type StickerItem } from '../../src/features/stickers/content';
import { DEFAULT_DESIGN, type StickerDesign } from '../../src/features/stickers/design';
import { stickerFont } from '../../src/features/stickers/fonts';
import { labelGeometry, setupFor, titleStripOn, wordShown } from '../../src/features/stickers/pipeline';
import { renderBack } from '../../src/features/stickers/backside';
import { logoTraits, renderSticker, stickerZoom } from '../../src/features/stickers/render';

interface Text { text: string; font: string; style: string; x: number; y: number }

class Recorder {
  fillStyle = '#000';
  font = '10px sans-serif';
  texts: Text[] = [];
  fills: string[] = [];
  rects: string[] = [];
  private stack: { fillStyle: string; font: string }[] = [];
  constructor(readonly canvas: FakeCanvas) {}
  getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; }
  save() { this.stack.push({ fillStyle: this.fillStyle, font: this.font }); }
  restore() { Object.assign(this, this.stack.pop()); }
  fill() { this.fills.push(this.fillStyle); }
  fillRect() { this.rects.push(this.fillStyle); }
  measureText(text: string) {
    const px = Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 10);
    // Every letter of its own width, rounded to a whole pixel: wrong by some per cent at the size of a preview.
    return { width: [...text].reduce((w, c) => w + Math.round(px * (0.42 + (c.charCodeAt(0) % 7) * 0.05)), 0) };
  }
  fillText(text: string, x: number, y: number) { this.texts.push({ text, style: this.fillStyle, font: this.font, x, y }); }
  /** 255: everything opaque; 0: a logo with a see-through ground. */
  static alpha = 255;
  getImageData(_x: number, _y: number, w: number, h: number) {
    const data = new Uint8ClampedArray(Math.max(1, w * h) * 4).fill(255).map((v, i) => (i % 4 === 3 ? Recorder.alpha : v));
    return { data, width: w, height: h };
  }
  createImageData(w: number, h: number) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; }
  createPattern() { return null; }
  createLinearGradient() { return { addColorStop() {} }; }
}
for (const name of ['beginPath', 'moveTo', 'arcTo', 'rect', 'clip', 'closePath', 'stroke', 'translate', 'rotate', 'drawImage', 'strokeText', 'arc', 'lineTo', 'setTransform', 'scale', 'putImageData']) {
  (Recorder.prototype as unknown as Record<string, () => void>)[name] = () => undefined;
}
class FakeCanvas {
  ctx: Recorder;
  static made: FakeCanvas[] = [];
  constructor(public width: number, public height: number) { this.ctx = new Recorder(this); FakeCanvas.made = [...FakeCanvas.made, this]; }
  getContext() { return this.ctx; }
}
vi.setConfig({ testTimeout: 120_000 }); // pictures of whole stickers at print size
beforeAll(() => vi.stubGlobal('OffscreenCanvas', FakeCanvas));
afterAll(() => vi.unstubAllGlobals());

const CARD: StickerGeometry = { widthMm: 85.6, heightMm: 54, bleedMm: 2, safeMm: 3, shape: 'rect' };
const upright = (g: StickerGeometry) => orientGeometry(g, 'portrait');
const YELLOW: RGB = fromHex('#fdd459');
const palette = (c: RGB): Palette => ({ dominant: c, vibrant: c, muted: c, dark: { r: 20, g: 30, b: 40 }, light: { r: 230, g: 235, b: 240 }, swatches: [{ color: c, population: 1 }] });

function draw(item: Partial<StickerItem>, design: Partial<StickerDesign>, geometry = CARD, pxPerMm = 600 / 25.4, generated = false) {
  const full: StickerItem = { key: 'f5', title: 'Folge 1', number: '05', icon: Music, flatColor: '#fdd459', ...(generated ? {} : { picture: { kind: 'url' as const, url: 'x' } }), ...item };
  const canvas = renderSticker({ item: full, picture: { image: new FakeCanvas(600, 600) as unknown as OffscreenCanvas, palette: palette(YELLOW), base: YELLOW, generated }, design: { ...DEFAULT_DESIGN, logo: 'none', ...design }, geometry, pxPerMm, font: stickerFont('round') });
  return (canvas as unknown as FakeCanvas).ctx;
}
const rgbOf = (css: string): RGB => { const [r, g, b] = css.startsWith('#') ? Object.values(fromHex(css)) : css.match(/\d+/g)!.map(Number); return { r, g, b }; };

describe('S1: a label larger than the card', () => {
  const sizes: [string, LabelTemplate][] = [
    ['99,1 × 67,7', customTemplate({ labelWidthMm: 99.1, labelHeightMm: 67.7, kind: 'die-cut' })],
    ['101,6 × 50,8', customTemplate({ labelWidthMm: 101.6, labelHeightMm: 50.8, kind: 'die-cut' })],
    ['40 × 100', customTemplate({ labelWidthMm: 40, labelHeightMm: 100, kind: 'die-cut' })],
  ];
  for (const [name, t] of sizes) for (const o of ['landscape', 'portrait'] as const) for (const m of [0, 1, 3]) {
    it(`${name} mm ${o}, white margin ${m} mm: number and series keep the room they have on a card`, () => {
      const label = orientGeometry(labelGeometry(t, 1), o);
      const g = m ? motifFrame(label, 0, m).geometry : label;
      const l = stickerLayout(g, { style: 'tape', title: true, badge: true, logo: true, pictureAspect: 1 });
      const narrow = (b: { width: number; height: number }) => Math.min(b.width, b.height);
      expect(narrow(l.badge!)).toBeGreaterThan(3);
      expect(narrow(l.tape!.head!)).toBeGreaterThan(3);
      expect(l.text!.height).toBeGreaterThan(8);
      // On the card, which lies in the middle of the label; what sticks out over it is cut off.
      const [cw, ch] = o === 'landscape' ? [CARD_WIDTH_MM, CARD_HEIGHT_MM] : [CARD_HEIGHT_MM, CARD_WIDTH_MM];
      const [left, top] = [Math.max(0, (g.widthMm - cw) / 2), Math.max(0, (g.heightMm - ch) / 2)];
      for (const b of [l.badge!, l.text!, l.logo!, l.tape!.head!, l.tape!.plate!]) {
        expect(b.x).toBeGreaterThanOrEqual(left + 1);
        expect(b.y).toBeGreaterThanOrEqual(top + 1);
        expect(b.x + b.width).toBeLessThanOrEqual(g.widthMm - left - 1);
        expect(b.y + b.height).toBeLessThanOrEqual(g.heightMm - top - 1);
      }
      // Band and cover still run into the label's bleed.
      expect(l.tape!.band.x).toBe(-g.bleedMm);
      expect(l.tape!.band.y).toBe(-g.bleedMm);
      expect(o === 'landscape' ? l.tape!.band.height : l.tape!.band.width).toBeCloseTo((o === 'landscape' ? g.heightMm : g.widthMm) + 2 * g.bleedMm, 6);
    });
  }

  it('leaves labels of the card\'s size and smaller as they were', () => {
    for (const [w, h] of [[85.6, 54], [83.8, 50.8], [70, 36]]) {
      const t = customTemplate({ labelWidthMm: w, labelHeightMm: h });
      expect(t.overCard).toBeUndefined();
      const g: StickerGeometry = { widthMm: w, heightMm: h, bleedMm: 1, safeMm: 3, shape: 'rect' };
      for (const style of ['tape', 'blur', 'full'] as LayoutStyle[]) expect(stickerLayout(labelGeometry(t, 1), { style, title: true, badge: true, logo: true })).toEqual(stickerLayout(g, { style, title: true, badge: true, logo: true }));
    }
  });
});

describe('S2: the logo on a square label', () => {
  it('stands on a white plate in every style, not on the lettering of the cover', () => {
    const g: StickerGeometry = { widthMm: 50, heightMm: 50, bleedMm: 1, safeMm: 3, shape: 'rect' };
    const logo = new FakeCanvas(300, 60);
    Recorder.alpha = 0;
    for (const style of ['tape', 'blur', 'full'] as const) {
      const canvas = renderSticker({ item: { key: 'f5', title: 'x', number: '05', icon: Music, flatColor: '#fdd459', picture: { kind: 'url', url: 'x' } }, picture: { image: new FakeCanvas(600, 600) as unknown as OffscreenCanvas, palette: palette(YELLOW), base: YELLOW, generated: false }, design: { ...DEFAULT_DESIGN, style, showTitle: false }, geometry: g, pxPerMm: 8, font: stickerFont('round'), logo: logo as unknown as OffscreenCanvas });
      expect((canvas as unknown as FakeCanvas).ctx.fills.filter((f) => f === 'rgb(255 255 255 / 0.94)'), style).toHaveLength(2);
    }
    Recorder.alpha = 255;
  });
});

describe('S3: Vollbild with a title on a folder without a cover', () => {
  for (const g of [CARD, upright(CARD)]) it(`writes readable on the folder's yellow (${g.widthMm > g.heightMm ? 'across' : 'upright'})`, () => {
    const ctx = draw({ title: 'Ohne Cover mit einem sehr langen Titel', subtitle: 'Monika Häuschen' }, { style: 'full', showTitle: true }, g, 8, true);
    const words = ctx.texts.filter((t) => /Ohne|Titel|Monika/.test(t.text));
    expect(words.length).toBeGreaterThan(1);
    for (const t of words) expect(contrast(rgbOf(t.style), YELLOW), t.text).toBeGreaterThan(4.5);
  });
});

describe('S4: the preview breaks lines as the PDF does', () => {
  const titles = ['Die unendliche Geschichte', 'Der Regenbogenfisch', 'Kommissar Kugelblitz und die Drei-Minuten-Gangster', 'Mia and me: Das Geheimnis von Centopia', 'Das Einhorn-Einschlafbuch', 'Hexe Lilli stellt die Schule auf den Kopf'];
  for (const style of ['tape', 'blur', 'full'] as const) it(style, () => {
    for (const title of titles) for (const g of [CARD, upright(CARD)]) {
      const lines = (k: number) => draw({ title, subtitle: 'Folge 12' }, { style, showTitle: true }, g, k).texts.map((t) => t.text);
      const print = lines(600 / 25.4);
      for (const k of [4, 5, 6, 8]) expect(lines(k), `${title} ${k} px/mm`).toEqual(print);
    }
  });
});

describe('a preview writes every line in the size of the print', () => {
  const px = (t: Text) => Number(/([\d.]+)px/.exec(t.font)![1]);
  const sizes = (texts: Text[], k: number) => texts.map((t) => Math.round((px(t) / k) * 20) / 20);
  it('on the front', () => {
    for (const style of ['tape', 'blur', 'full'] as const) {
      const at = (k: number) => sizes(draw({ title: 'Die unendliche Geschichte', subtitle: 'Folge 12', series: 'Michael Ende' }, { style, showTitle: true }, CARD, k).texts, k);
      expect(at(8), style).toEqual(at(600 / 25.4));
    }
  });
  it('on the back, also where a title is shortened', () => {
    const tracks = Array.from({ length: 22 }, (_, i) => ({ number: i + 1, title: `Lied Nummer ${i + 1} aus Lotta und den Hunden im Konzert in der Küche` }));
    const at = (k: number) => {
      const c = renderBack({ number: '25', heading: 'Schneewittchen', tracks }, 'list', CARD, k, stickerFont('round')) as unknown as FakeCanvas;
      return { sizes: sizes(c.ctx.texts, k), texts: c.ctx.texts.map((t) => t.text) };
    };
    const print = at(300 / 25.4);
    expect(print.texts.length).toBeGreaterThan(20);
    expect(at(8)).toEqual(print);
  });
});

describe('S5: round labels look alike in every style', () => {
  const template = customTemplate({ labelWidthMm: 30, labelHeightMm: 30, shape: 'round' });
  const zoom = (d: Partial<StickerDesign>, own?: StickerItem['design']) => {
    const item = { key: 'f1', title: 'x', icon: Music, flatColor: '#fdd459', picture: { kind: 'url' as const, url: 'x' }, design: own };
    return stickerZoom(item, setupFor(item, { design: { ...DEFAULT_DESIGN, ...d }, template }).design);
  };
  it('shows pictures as chosen there, whatever style the cards have', () => {
    for (const style of ['tape', 'blur', 'bild', 'full'] as const) {
      expect(zoom({ style, wholeCompact: true })).toBe(0);
      expect(zoom({ style, wholeCompact: false })).toBe(1);
      expect(zoom({ style, wholeCompact: true }, { wholePicture: false })).toBe(1);
      expect(zoom({ style, wholeCompact: false }, { wholePicture: true })).toBe(0);
    }
  });
  it('writes no title strip on a round one, where the circle cuts it off, and one on a square one', () => {
    const item = { key: 'f1', title: 'Da lachen ja die Hunde', number: '01', folder: 1, icon: Music, flatColor: '#fdd459' };
    const square = customTemplate({ labelWidthMm: 60, labelHeightMm: 60, shape: 'rect' });
    for (const style of ['tape', 'blur', 'bild', 'full'] as const) {
      expect(titleStripOn(item, { design: { ...DEFAULT_DESIGN, style }, template })).toBe(false);
      expect(titleStripOn(item, { design: { ...DEFAULT_DESIGN, style }, template: square })).toBe(true);
    }
  });
  it('always writes the name of a special card on its cover', () => {
    const item = { key: 'm3', title: 'Feuer, Wasser, Luft', icon: Music, flatColor: '#e5483b' };
    for (const style of ['tape', 'blur', 'bild', 'full'] as const) expect(titleStripOn(item, { design: { ...DEFAULT_DESIGN, style }, template })).toBe(true);
  });
  it('keeps the word of a word card, also when the cards show no title', () => {
    const word = { key: 'l:w1', title: 'Hund', icon: Music, flatColor: '#fdd459', loose: true, pictogram: 7202, pictogramCover: true };
    const design = { ...DEFAULT_DESIGN, style: 'blur' as const, showTitle: false };
    expect(wordShown(word, { design, template })).toBe(true);
    expect(wordShown({ ...word, loose: undefined, pictogram: undefined }, { design, template })).toBe(false);
    expect(wordShown(word, { design, template: customTemplate({ labelWidthMm: 83, labelHeightMm: 50, shape: 'rect' }) })).toBe(false);
  });
  it('stays as it was until somebody chooses', () => {
    expect(zoom({ style: 'tape' })).toBe(0);
    expect(zoom({ style: 'full' })).toBe(1);
  });
});

describe('S6: a long word in place of the logo', () => {
  it('takes two lines instead of shrinking to a millimetre', () => {
    const size = (t: Text) => Number(/([\d.]+)px/.exec(t.font)![1]) / 10;
    const ctx = draw({ title: 'Momo' }, { style: 'tape', logo: 'text', logoText: 'Emmas liebste Musikbox' }, CARD, 10);
    const words = ctx.texts.filter((t) => /Emmas|Musikbox/.test(t.text));
    expect(words.map((t) => t.text).join(' ')).toBe('Emmas liebste Musikbox');
    for (const t of words) expect(size(t)).toBeGreaterThan(2.1);
    const short = draw({ title: 'Momo' }, { style: 'tape', logo: 'text', logoText: 'Emmas Box' }, CARD, 10);
    expect(short.texts.some((t) => t.text === 'Emmas Box')).toBe(true);
  });
  it('takes them also where one line would stand out over a narrow room', () => {
    const measure = (t: string, size: number) => t.length * size * 0.55;
    const { size, lines } = fitMark('Emmas allerliebste Musik', measure, { width: 17, height: 8, maxSize: 5, minSize: 1.6 });
    expect(lines).toEqual(['Emmas', 'allerliebste Musik']);
    for (const l of lines) expect(measure(l, size)).toBeLessThanOrEqual(17.01);
  });
});

describe('an own logo with a see-through ground', () => {
  /** 40 x 20 pixels, by a function of the place. */
  const pixels = (at: (x: number, y: number) => [number, number, number, number]) => {
    const data = new Uint8ClampedArray(40 * 20 * 4);
    for (let i = 0; i < 800; i++) data.set(at(i % 40, Math.floor(i / 40)), i * 4);
    return logoTraits(data, 40, 20);
  };
  const none: [number, number, number, number] = [0, 0, 0, 0];
  const writing = (x: number, y: number) => x > 10 && x < 30 && y > 7 && y < 12 && x % 3 === 0;
  it('takes the colour of the writing around it when it is a drawing', () => {
    expect(pixels((x) => (x % 4 === 0 ? [200, 30, 30, 255] : none))).toEqual({ oneColour: true, onWhite: true });
    expect(pixels((x) => (x % 4 === 0 ? [255, 255, 255, 255] : none))).toEqual({ oneColour: true, onWhite: false });
  });
  it('keeps its colours when it is a badge with writing on it: in one colour the writing would be gone', () => {
    const badge = (x: number, y: number) => x > 1 && x < 38 && y > 1 && y < 18;
    expect(pixels((x, y) => (!badge(x, y) ? none : writing(x, y) ? [255, 255, 255, 255] : [192, 57, 43, 255])).oneColour).toBe(false);
    // The same badge without writing, or cut out of it, loses nothing.
    expect(pixels((x, y) => (badge(x, y) ? [192, 57, 43, 255] : none)).oneColour).toBe(true);
    expect(pixels((x, y) => (badge(x, y) && !writing(x, y) ? [192, 57, 43, 255] : none)).oneColour).toBe(true);
  });
  it('keeps its colours on Vollbild too when „Logo einfärben“ is off', () => {
    const logo = new FakeCanvas(300, 60) as unknown as OffscreenCanvas;
    Recorder.alpha = 0;
    const tints = (logoTint: boolean) => {
      const before = FakeCanvas.made;
      renderSticker({ item: { key: 'f5', title: 'x', number: '05', icon: Music, flatColor: '#fdd459', picture: { kind: 'url', url: 'x' } }, picture: { image: new FakeCanvas(600, 600) as unknown as OffscreenCanvas, palette: palette(YELLOW), base: YELLOW, generated: false }, design: { ...DEFAULT_DESIGN, style: 'full', showTitle: false, logo: 'image', logoTint }, geometry: CARD, pxPerMm: 8, font: stickerFont('round'), logo });
      return FakeCanvas.made.slice(before.length).filter((c) => c.width === 300 && c.height === 60).length;
    };
    expect(tints(false)).toBe(0);
    expect(tints(true)).toBe(1);
    Recorder.alpha = 255;
  });
});

describe('an own picture with a see-through ground', () => {
  const picture = new FakeCanvas(500, 400) as unknown as OffscreenCanvas;
  it('stands on white paper, so a cut-out drawing does not vanish on its own colour', () => {
    Recorder.alpha = 0;
    const out = onPaper(picture) as unknown as FakeCanvas;
    Recorder.alpha = 255;
    expect([out.width, out.height, out.ctx.rects]).toEqual([500, 400, ['#ffffff']]);
  });
  it('stays the same picture when it is opaque', () => expect(onPaper(picture)).toBe(picture));
});
