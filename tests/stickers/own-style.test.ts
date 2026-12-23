/**
 * A sticker with a look of its own: style, font, title, "Dauer" … over the design for all (Frank, 14.11.2026:
 * „Kann man Karten auch einzeln ändern im Stil?“, „Es wär schön, wenn sich alle Optionen auch einzeln ändern
 * lassen pro Karte“): kept like its orientation, drawn so in the preview, on the sheet and in the PDF, and the
 * preview cache tells the looks apart.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_DESIGN, designFor } from '../../src/features/stickers/design';
import { dropPictureTweaks, newCatalog, parseCatalog, serializeCatalog, type CatalogFolder } from '../../src/core/tonuino/catalog';
import type { StickerItem } from '../../src/features/stickers/content';

const drawn = vi.hoisted(() => ({ calls: [] as { kind: string; style: string; showLength?: boolean; length?: unknown; showTitle: boolean }[] }));

vi.mock('../../src/features/stickers/render', async (orig) => {
  const real = await orig<typeof import('../../src/features/stickers/render')>();
  return {
    ...real,
    renderSticker: (a: { item: StickerItem; design: typeof DEFAULT_DESIGN }) => {
      drawn.calls.push({ kind: 'sticker', style: a.design.style, showLength: a.design.showLength, length: a.item.length, showTitle: a.design.showTitle });
      return { width: 10, height: 10 };
    },
  };
});
vi.mock('../../src/features/stickers/bildkarte', () => ({
  renderBildkarte: () => {
    drawn.calls.push({ kind: 'bild', style: 'bild', showTitle: false });
    return { width: 10, height: 10 };
  },
}));
vi.mock('../../src/features/stickers/fonts', async (orig) => ({ ...(await orig<object>()), loadStickerFont: async () => 'font' }));
vi.mock('../../src/features/stickers/content', async (orig) => ({
  ...(await orig<object>()),
  leasePicture: async () => ({ picture: { image: { width: 400, height: 300 }, generated: false }, release: () => undefined }),
}));

const { renderItem, renderKey, setupFor } = await import('../../src/features/stickers/pipeline');
type RenderSetup = import('../../src/features/stickers/pipeline').RenderSetup;

const setup = {
  design: { ...DEFAULT_DESIGN, logo: 'none' },
  template: { id: 'herma-5028', label: { widthMm: 60, heightMm: 40, shape: 'rect' }, safeMarginMm: 2 },
  bleedMm: 1,
  logo: null,
} as unknown as RenderSetup;

const item = (x: Partial<StickerItem> = {}): StickerItem =>
  ({ key: 'f5', title: 'Bibi', number: '05', folder: 5, icon: (() => null) as never, flatColor: '#123456', picture: { kind: 'url', url: 'cover.jpg' }, length: { tracks: 14, durationSec: 3120, story: true }, ...x }) as StickerItem;

afterEach(() => (drawn.calls.length = 0));

describe('designFor', () => {
  it('is the design itself when the sticker has nothing of its own', () => {
    expect(designFor({}, DEFAULT_DESIGN)).toBe(DEFAULT_DESIGN);
    expect(designFor({ design: { style: 'tape', showLength: true, font: 'round', showNumber: true } }, DEFAULT_DESIGN)).toBe(DEFAULT_DESIGN);
    expect(designFor({ design: { font: 'unbekannt' } }, DEFAULT_DESIGN)).toBe(DEFAULT_DESIGN);
  });

  it('takes the sticker\'s style with that style\'s title, and every other option of its own', () => {
    const d = designFor({ design: { style: 'blur' } }, DEFAULT_DESIGN);
    expect(d.style).toBe('blur');
    // Klassisch starts without a title, as when switching all stickers to it; a title of its own wins.
    expect(d.showTitle).toBe(false);
    expect(designFor({ design: { style: 'blur' } }, { ...DEFAULT_DESIGN, titleByStyle: { blur: true } }).showTitle).toBe(true);
    expect(designFor({ design: { style: 'blur', showTitle: true } }, DEFAULT_DESIGN).showTitle).toBe(true);
    expect(designFor({ design: { showLength: false } }, DEFAULT_DESIGN).showLength).toBe(false);
    expect(designFor({ design: { showLength: true } }, { ...DEFAULT_DESIGN, showLength: false }).showLength).toBe(true);
    const all = designFor({ design: { font: 'comic', wholePicture: false, darken: true, showNumber: false, logo: 'none', logoTint: false } }, DEFAULT_DESIGN);
    expect(all).toMatchObject({ style: 'tape', font: 'comic', wholePicture: false, darken: true, showNumber: false, logo: 'none', logoTint: false });
    expect(DEFAULT_DESIGN.style).toBe('tape');
  });
});

describe('the catalog', () => {
  it('keeps a sticker\'s own look, and drops what it does not know', () => {
    const c = newCatalog('Box');
    const f: CatalogFolder = { title: 'Bibi', tracks: [], addedAt: 1, updatedAt: 1, sticker: { design: { style: 'blur', showLength: false, font: 'comic', logo: 'none', showNumber: false }, orientation: 'portrait' } };
    c.folders['05'] = f;
    c.folders['06'] = { title: 'Tina', tracks: [], addedAt: 1, updatedAt: 1, sticker: { design: { style: 'hell', showLength: 'nein', font: '<b>', logo: 'gross' } as never, title: 'T' } };
    const back = parseCatalog(serializeCatalog(c))!;
    expect(back.folders['05'].sticker).toEqual({ design: { style: 'blur', showLength: false, font: 'comic', logo: 'none', showNumber: false }, orientation: 'portrait' });
    expect(back.folders['06'].sticker).toEqual({ title: 'T' });
  });

  it('keeps the own look when the folder gets another picture', () => {
    const f: CatalogFolder = { title: 'Bibi', tracks: [], addedAt: 1, updatedAt: 1, color: '#fff', sticker: { design: { style: 'full', showLength: true }, orientation: 'portrait', zoom: 2 } };
    dropPictureTweaks(f);
    expect(f.sticker).toEqual({ design: { style: 'full', showLength: true } });
  });
});

describe('drawing', () => {
  it('draws a sticker in its own style, the others in the design\'s', async () => {
    await renderItem(item(), setup, 4);
    await renderItem(item({ design: { style: 'blur' } }), setup, 4);
    await renderItem(item({ design: { style: 'bild' } }), setup, 4);
    expect(drawn.calls.map((c) => c.kind === 'bild' ? 'bild' : c.style)).toEqual(['tape', 'blur', 'bild']);
  });

  it('draws a sticker with its own title and number', async () => {
    await renderItem(item({ design: { showTitle: false } }), setup, 4);
    expect(drawn.calls[0].showTitle).toBe(false);
  });

  it('hides tracks and running time on a sticker with "Dauer" off, and shows them where only it has it on', async () => {
    await renderItem(item({ design: { showLength: false } }), setup, 4);
    await renderItem(item({ design: { showLength: true } }), { ...setup, design: { ...setup.design, showLength: false } }, 4);
    expect(drawn.calls[0].length).toBeUndefined();
    expect(drawn.calls[1].length).toEqual({ tracks: 14, durationSec: 3120, story: true });
  });

  it('keeps previews of the same sticker in different looks apart', () => {
    const keys = [item(), item({ design: { style: 'blur' } }), item({ design: { style: 'full' } }), item({ design: { showLength: false } }), item({ design: { font: 'comic' } }), item({ design: { showNumber: false } })].map((i) => renderKey(i, setup, 4));
    expect(new Set(keys).size).toBe(6);
  });

  it('draws the preview anew for every text on the sticker, the spine too (fable-web-2312b, Sticker 1)', () => {
    const keys = [item(), item({ spine: 'NEUE SEITE' }), item({ spineAuto: 'Zaches' }), item({ byline: 'Lingen' }), item({ kindWord: 'Musik' }), item({ pictogramCover: true }), item({ episode: 'Teil 2' })].map((i) => renderKey(i, setup, 4));
    expect(new Set(keys).size).toBe(7);
    expect(renderKey(item({ key: 'f5#2', copyOf: 'f5' }), setup, 4)).toBe(keys[0]);
  });

  it('leaves the setup alone for a sticker without its own look', () => {
    expect(setupFor(item(), setup)).toBe(setup);
    expect(setupFor(item({ design: { style: 'full' } }), setup).design.style).toBe('full');
  });
});
