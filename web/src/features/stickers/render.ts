/**
 * Draws one sticker: background, picture, title, number and logo, following
 * the layout of the chosen style. Works in millimetres and converts to pixels
 * at the requested resolution, so the preview and the 300-dpi print come out
 * identical.
 */
import { isCompact, pictureFrame, placementBox, safeInset, stickerLayout, type Box, type Slot, type StickerGeometry, type StickerLayout } from '../../core/stickers/layout';
import { ellipsize, fitLine, fitMark, fitText, MARK_LEAD, MARK_TWO, type Measure } from '../../core/stickers/text';
import { BLACK, bestTextColor, contrast, fromHex, oklabToRgb, panelColor, rgbToOklab, paperOf, darkeningFor, ensureContrast, inkOnPhoto, lightestCell, luminance, mix, toCss, WHITE, type Palette, type RGB } from '../../core/stickers/color';
import { DEFAULT_FOCUS_Y, atPrintQuality, blurredBackground, createCanvas, drawImageHQ, fitContain, get2d, imageSize, placePicture, resizeImage, type CanvasLike, type Context2D, type DrawableImage, type RectPx } from '../../core/stickers/image';
import { EDGE_STRIP, flatness } from '../../core/covers/analyse';
import { fontCss, textMeasure, wordmarkFont, type StickerFont } from './fonts';
import type { StickerItem, PreparedPicture } from './content';
import type { StickerDesign } from './design';
import type { BackInk } from './backside';
import { bandFitsCover, cassetteColors, plainBand, vivid, drawNumberPlate, drawTapeLines, drawTapeParts, flapLine, PAPER, specialColors, splitEpisode, tapeColors, withoutSeries } from './tape';
import type { WorkColors } from '../../core/stickers/works';
import { MM_PER_INCH } from '../../core/stickers/templates';

/**
 * Version of the sticker drawing. Raise it whenever a sticker comes out
 * different for the same contents (this file, tape.ts, the layout, the
 * fonts): shelf stickers kept on this computer are then drawn again instead
 * of showing the old look.
 */
export const STICKER_LOOK = 12;

/** The resolution of print (300 dpi): colours that are measured off the sticker are measured there, in preview too. */
const MEASURE_PX_PER_MM = 300 / MM_PER_INCH;

export interface RenderOptions {
  item: StickerItem;
  picture: PreparedPicture;
  design: StickerDesign;
  /** Artwork geometry (already turned for portrait). */
  geometry: StickerGeometry;
  pxPerMm: number;
  font: StickerFont;
  /** Picture logo, when the design asks for one. */
  logo?: DrawableImage | null;
  /**
   * The font of the number on the plate of "Kassette": one clear type on every sticker, whatever the
   * series brings for its title (Frank, 22.10.2026, TODO #114: „optischer Bug bei den Zahlen“). Missing: the title font.
   */
  numberFont?: StickerFont;
  /** The density the sticker is printed in: its text is measured there (fonts.ts textMeasure). Missing: a sheet's 600 dpi. */
  textPxPerMm?: number;
}

const MIN_TITLE_MM = 2.6;
const PILL_TEXT = { r: 20, g: 26, b: 40 };

/**
 * "Bild unten abdunkeln": the darkening behind the text, as black over the
 * picture. At least a little, at most SCRIM_MAX (a light picture: the title keeps its shadow too). Vollbild
 * always darkens now; only a sticker without a picture keeps the colour band.
 */
/** The ink of a title on plain paper (Kassette without a cover). */
const INK_ON_PAPER = fromHex('#23262c');
// Frank 18.11.2026 („Findest du das gut mit dem schwarzen Schatten unten?“, „der Fokus bei Vollbild soll noch
// stärker auf dem Cover liegen“): a low, light shade only right behind the writing; the writing carries its own
// shadow. Somewhat more where cover lettering lies under the title, never a dark slab over half the picture.
const SCRIM_MIN = 0.3;
const SCRIM_MAX = 0.5;
const SCRIM_BUSY_MAX = 0.68;
/** The darkening fades in over this distance above the text, mm. */
const SCRIM_FADE_MM = 4.5;
/** Share of the picture's height the title covers at the foot of Vollbild without band. */
const TITLE_ZONE = 0.36;

/**
 * The darkening's colour: the cover's own colour, very dark (black over a white cover reads as a grey veil,
 * Fable 17.11.2026); near black where the cover has no colour.
 */
/** How much drawing (lettering, outlines) lies in a region: mean brightness step between neighbours, 0–1. */
function busyRegion(ctx: Context2D, x: number, y: number, w: number, h: number): number {
  const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(ctx.canvas.width, Math.ceil(x + w)), y1 = Math.min(ctx.canvas.height, Math.ceil(y + h));
  const W = x1 - x0, H = y1 - y0;
  if (W < 3 || H < 3) return 0;
  const d = ctx.getImageData(x0, y0, W, H).data;
  const step = Math.max(1, Math.round(Math.min(W, H) / 60));
  const lum = (i: number) => 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
  let sum = 0, n = 0;
  for (let yy = 0; yy + step < H; yy += step)
    for (let xx = 0; xx + step < W; xx += step) {
      const i = (yy * W + xx) * 4;
      sum += Math.abs(lum(i) - lum(i + 4 * step)) + Math.abs(lum(i) - lum(i + 4 * W * step));
      n += 2;
    }
  return n ? sum / n / 255 : 0;
}

function scrimInk(palette: Palette): RGB {
  const o = rgbToOklab(plainBand(palette));
  const c = Math.hypot(o.a, o.b);
  const keep = c > 0.001 ? Math.min(c, 0.085) / c : 0;
  return oklabToRgb({ L: Math.min(o.L, 0.16), a: o.a * keep, b: o.b * keep });
}

/** Zoom of the picture: the sticker's own, else whole pictures (0) or filled (1) as the design says. */
export function stickerZoom(item: StickerItem, design: StickerDesign): number {
  // A generated picture is always shown whole: its number and title strip must not be cut off; around it is the same flat colour.
  if (!item.picture) return 0;
  // Vollbild fills its area unless the sticker was made smaller on purpose in „Sticker anpassen“; its colour then
  // fills the room around (Frank 18.11.2026: „rein und rauszoomen ist schon ok … wenn das einer will, soll das gehen“).
  return item.zoom ?? designZoom(design);
}

/**
 * The zoom a sticker without one of its own follows. Vollbild fills the sticker unless made smaller per sticker: shown whole, a square
 * cover stood small between two colour panels, which a blind audit at print size called a layout error
 * (sticker style audit 20.10.2026, TODO #91); "Ganz gezeigt" is for the other styles.
 */
export function designZoom(design: Pick<StickerDesign, 'style' | 'wholePicture'>): number {
  return design.style !== 'full' && design.wholePicture ? 0 : 1;
}

export function badgeText(item: StickerItem, design: StickerDesign, compact = false): string | undefined {
  // A round or square sticker shows no title: one of several cards of a folder says which part it plays.
  if (compact && item.part) return item.part;
  // A card for some tracks of a folder (an episode of a packed series, one title) names folder and tracks:
  // "05 · 12–24". Without a picture of its own the number is written big on the generated one already.
  if (item.part && item.number && /^\d/.test(item.part)) return item.picture || !design.showNumber ? `${item.number} · ${item.part}` : `Titel ${item.part}`;
  return item.detail ?? (design.showNumber && item.picture ? item.number : undefined);
}

/** A badge of numbers only ("05", "05 · 12–24"): written as large as the room allows, a word stays modest. */
function numeric(badge: string): boolean {
  return /^[\d\s·–-]+$/.test(badge);
}

/** The title is on: for the design, or always for one of several cards of a folder (StickerItem.part). */
export function titleShown(item: StickerItem, design: StickerDesign): boolean {
  return design.showTitle || !!item.part;
}

/**
 * `pictureAspect`: width / height of the picture, so tall pictures (cassette covers) lose less. `band`: Vollbild with
 * its colour band (a sticker without a picture).
 */
export function layoutFor(item: StickerItem, design: StickerDesign, geometry: StickerGeometry, hasLogo: boolean, pictureAspect?: number, badgeOn?: boolean, band = false): StickerLayout {
  return stickerLayout(geometry, {
    // Bildkarte draws itself (bildkarte.ts); on round and square labels, and for the print check of its
    // picture, it is placed as on Klassisch.
    style: design.style === 'bild' ? 'blur' : design.style,
    title: titleShown(item, design) && !!item.title.trim(),
    badge: badgeOn ?? !!badgeText(item, design, isCompact(geometry)),
    badgeWide: /·/.test(badgeText(item, design, isCompact(geometry)) ?? ''),
    logo: hasLogo,
    pictureAspect,
    // Vollbild is the whole picture with the title on it, no colour band (Frank 17.11.2026: „Ganzes Bild, kein
    // Band“), always edge to edge (Frank 18.11.2026: a cover above a band is Kassette without its strip). The
    // band stays for a sticker without a picture.
    darken: band ? false : design.style === 'full' ? true : design.darken,
    spine: design.showSpine !== false,
  });
}

/**
 * What a sticker of "Kassette" writes besides its title (audit 20.10.2026, TODO #91): the series or
 * artist on the spine, without the episode, so the sticker carries one number only (the folder's, on the
 * plate); and the flap's small line under the title, "Folge 50 · 44 Min." or "14 Titel · 52 Min.", so
 * the flap says what is on the card as the inlay of a real cassette does.
 */
export function tapeText(item: StickerItem): { spine?: string; meta?: string } {
  const own = item.spine?.trim();
  if (own) return { spine: own, meta: item.part ? undefined : flapLine(item, !!(item.series && splitEpisode(item.series.trim())?.episode)) };
  // The series, else the work or figure as a real tape has it (Fable 17.11.2026: „Max Kruse“ statt „Urmel“), else the artist.
  const named = (item.spineAuto ?? item.series ?? item.subtitle)?.trim();
  // A further card of a folder keeps the folder on the spine and its own title alone.
  if (item.part) return { spine: named };
  const split = item.series ? splitEpisode(item.series.trim()) : undefined;
  return { spine: item.spineAuto ?? (split ? split.name : named), meta: flapLine(item, !!split?.episode) };
}

export function hasLogo(design: StickerDesign, logo?: DrawableImage | null): boolean {
  return design.logo === 'text' ? !!design.logoText.trim() : design.logo === 'image' || design.logo === 'tonuino' ? !!logo : false;
}

/**
 * Klassisch is the community's Covermaker look (Thorsten's online Covermaker, TonCov): the sharp cover on a
 * strongly blurred, enlarged copy of itself, in the cover's own colours, so it stays clearly apart from Kassette
 * and its flat colour field (Frank 17.11.2026: „näher an die Cover vom Covermaker, nur in bestmöglich“, „muss sich
 * total klar von Kassette unterscheiden“). Like the Covermaker the copy is only a little enlarged and blurred wide,
 * so it runs as a soft gradient in the cover's colours; doubled up and blurred less, single spots (a red jacket, a
 * blue corner) became loud blotches and yellow went olive (Frank 21.11.2026: „wirkt nicht mehr ganz wie Cover Maker“).
 * No milky white veil (Fable 17.11.2026): colours a little fuller, the darkest and lightest tones pulled in a little.
 * Blur radius (mm), enlargement, lightness range (OKLab), colour gain and its top, the shade under white writing.
 */
const BLUR_MM = 10;
const BLUR_ZOOM = 1.2;
const BLUR_L: readonly [number, number] = [0.08, 0.9];
const BLUR_GAIN = 1.35;
const BLUR_MAX_C = 0.22;
const BLUR_SHADE = 0.12;

/** A band colour with real colour: vivid() of it; grey or black gives way to the cover's strong colour. */
function vividBand(c: RGB, palette: PreparedPicture['palette']): RGB {
  const o = rgbToOklab(c);
  return Math.hypot(o.a, o.b) < 0.04 ? plainBand(palette) : vivid(c);
}

/** Blur radius (mm) for Unschärfe 0..1: 0.5 is BLUR_MM, 0 a light veil of 3 mm, 1 a wide 20 mm. */
export function blurMmFor(amount = 0.5): number {
  const a = Math.max(0, Math.min(1, amount));
  return a <= 0.5 ? 3 + (BLUR_MM - 3) * (a / 0.5) : BLUR_MM + (20 - BLUR_MM) * ((a - 0.5) / 0.5);
}
/** The lightness range for Helligkeit 0..1: 0.5 is BLUR_L, darker or lighter by up to a quarter. */
export function blurLFor(light = 0.5): readonly [number, number] {
  const s = (Math.max(0, Math.min(1, light)) - 0.5) * 0.5;
  return [Math.max(0, Math.min(0.85, BLUR_L[0] + s)), Math.max(0.3, Math.min(1, BLUR_L[1] + s))];
}
/** The Covermaker blur: each spot keeps its own colour, a little fuller, the lightness pulled into the range. */
const coverBlurGrade = (L: readonly [number, number]) => (d: Uint8ClampedArray): void => {
  for (let i = 0; i < d.length; i += 4) {
    const o = rgbToOklab({ r: d[i]!, g: d[i + 1]!, b: d[i + 2]! });
    const C = Math.hypot(o.a, o.b);
    const g = C > 1e-4 ? Math.max(1, Math.min(BLUR_GAIN, BLUR_MAX_C / C)) : 1;
    const c = oklabToRgb({ L: L[0] + (L[1] - L[0]) * o.L, a: o.a * g, b: o.b * g });
    d[i] = c.r;
    d[i + 1] = c.g;
    d[i + 2] = c.b;
  }
};

/** Rows of interest of a picture (edges: lettering, faces, figures), from top to bottom, summing to 1; cached per picture. */
const interestCache = new WeakMap<object, { rows: number[]; cols: number[]; grid: number[]; edges: number[] }>();
const INTEREST_ROWS = 48;
function interestRows(img: DrawableImage, axis: 'rows' | 'cols' | 'grid' | 'edges' = 'rows'): number[] {
  const hit = interestCache.get(img as object);
  if (hit) return hit[axis];
  const n = INTEREST_ROWS;
  const c = createCanvas(n, n);
  const x = get2d(c, { willReadFrequently: true });
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  const { width, height } = imageSize(img);
  x.drawImage(img, 0, 0, width, height, 0, 0, n, n);
  const d = x.getImageData(0, 0, n, n).data;
  const lum = (i: number) => 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
  // The ground of the picture (sky, a plain colour): the median of each channel. Figures stand out from it.
  const med = [0, 1, 2].map((c) => {
    const v: number[] = [];
    for (let i = c; i < d.length; i += 4) v.push(d[i]!);
    v.sort((a, b) => a - b);
    return v[v.length >> 1]!;
  });
  const rows: number[] = [];
  const cols: number[] = new Array(n).fill(0);
  const grid: number[] = new Array(n * n).fill(0);
  for (let y = 0; y < n; y++) {
    let sum = 0;
    for (let xx = 0; xx < n; xx++) {
      const before = sum;
      const i = (y * n + xx) * 4;
      const v = lum(i);
      if (xx + 1 < n) sum += Math.abs(v - lum(i + 4));
      if (y + 1 < n) sum += Math.abs(v - lum(i + 4 * n));
      // Lettering and figures differ from the ground (Fable round 4: the figure missing, only lettering shown).
      sum += 0.5 * (Math.abs(d[i]! - med[0]!) + Math.abs(d[i + 1]! - med[1]!) + Math.abs(d[i + 2]! - med[2]!)) / 3;
      // Skin: faces are what a cut must not go through (Fable round 5: cut at the mouth, the nose, the chin).
      const r = d[i]!, gg = d[i + 1]!, b = d[i + 2]!;
      if (r > 95 && gg > 40 && b > 20 && r > gg && r > b && r - Math.min(gg, b) > 15 && Math.abs(r - gg) > 15 && r - b < 170) sum += 60;
      cols[xx]! += sum - before;
      grid[y * n + xx] = sum - before;
    }
    rows.push(sum);
  }
  // Where lettering and outlines run: per cell the share of its pixels at a clear step in some colour, on a picture
  // three times as fine (Frank 18.11.2026: a section's edge should not go through the cover's title or a figure).
  const m = 3 * n;
  const c3 = createCanvas(m, m);
  const x3 = get2d(c3, { willReadFrequently: true });
  x3.imageSmoothingEnabled = true;
  x3.imageSmoothingQuality = 'high';
  x3.drawImage(img, 0, 0, width, height, 0, 0, m, m);
  const e = x3.getImageData(0, 0, m, m).data;
  const edges: number[] = new Array(n * n).fill(0);
  const step = (i: number, j: number) => Math.max(Math.abs(e[i]! - e[j]!), Math.abs(e[i + 1]! - e[j + 1]!), Math.abs(e[i + 2]! - e[j + 2]!));
  for (let yy = 0; yy < m; yy++) {
    for (let xx = 0; xx < m; xx++) {
      const i = (yy * m + xx) * 4;
      if ((xx + 1 < m && step(i, i + 4) > 40) || (yy + 1 < m && step(i, i + 4 * m) > 40)) edges[Math.floor(yy / 3) * n + Math.floor(xx / 3)]! += 1 / 9;
    }
  }
  const total = rows.reduce((a, b) => a + b, 0) || 1;
  const out = { rows: rows.map((r) => r / total), cols: cols.map((c) => c / total), grid: grid.map((c) => c / total), edges };
  interestCache.set(img as object, out);
  return out[axis];
}

/**
 * Vollbild with its band (Fable 17.11.2026: the band cut through cover lettering, faces and figures on a third of
 * the cards): the section of a cover shown above the band is chosen where the picture has the most to see, and its
 * lower edge where it cuts through little. Returns focusY for the whole crop; `visible` is the share of the crop's
 * height above the band.
 */
function autoFocusY(img: DrawableImage, cropShare: number, visible: number, under = 0, axis: 'rows' | 'cols' = 'rows'): number | undefined {
  if (!(cropShare > 0 && cropShare < 0.98)) return undefined;
  const rows = interestRows(img, axis);
  const n = rows.length;
  const at = (y: number) => rows[Math.max(0, Math.min(n - 1, Math.floor(y * n)))]!;
  const span = cropShare * visible;
  // The section as before (DEFAULT_FOCUS_Y): moved from it only as far as the picture asks for.
  const usual = Math.max(0, Math.min(1 - cropShare, (axis === 'cols' ? 0.5 : DEFAULT_FOCUS_Y) - cropShare / 2));
  let best = -Infinity, bestY0 = 0;
  for (let step = 0; step <= 40; step++) {
    const y0 = ((1 - cropShare) * step) / 40;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const y = (i + 0.5) / n;
      if (y >= y0 && y < y0 + span) sum += rows[i]!;
      // Under the title (no band): lettering or a face there collides with it, worse than cut off.
      else if (under && y >= y0 + span && y < y0 + cropShare) sum -= under * rows[i]!;
    }
    // Where the band begins should cut through little; a slight lean to the top, where most covers have their title.
    // The upper edge too, once the section leaves the cover's top (Fable round 4: a line of lettering cut there).
    const edge = (y: number) => Math.max(at(y - 1 / n), at(y), at(y + 1 / n));
    const end = y0 + span;
    const cut = (visible < 1 || end < 1 - 0.5 / n ? edge(end) : 0) + (y0 > 0.5 / n ? edge(y0) : 0);
    // Across, the middle is where a cover's motif mostly is; a section leaves it only for clearly more to see.
    // Across (the middle) and down without a title (the usual section, Fable 18.11.2026: a cover-only sticker lost
    // its title when moved for small gains) the section leaves its place only for clearly more to see.
    const steady = axis === 'cols' || visible >= 1;
    const score = steady ? sum - 2 * cut - Math.abs(y0 - usual) : sum - 6 * cut - 0.15 * Math.abs(y0 - usual);
    if (score > best) { best = score; bestY0 = y0; }
  }
  return bestY0 + cropShare / 2;
}

/**
 * Vollbild upright, cut (Fable 17.11.2026: cover lettering sliced mid-word at the card's edges, „TTERBAC“): the
 * section, a little closer if that helps, that holds the motif and either all of a line of lettering or none of
 * it, with nothing to see under the title. Returns zoom and centre, or undefined to keep the usual section.
 */
function autoWindow(img: DrawableImage, cw: number, ch: number): { zoom: number; x: number; y: number } | undefined {
  const grid = interestRows(img, 'grid');
  const n = Math.round(Math.sqrt(grid.length));
  const cell = (x: number, y: number) => grid[y * n + x]!;
  // Sums over cells whose centre lies in [x0, x1) × [y0, y1).
  const at = (v: number) => Math.max(0, Math.min(n, Math.round(v * n)));
  const area = (x0: number, x1: number, y0: number, y1: number) => {
    let sum = 0;
    for (let y = at(y0); y < at(y1); y++) for (let x = at(x0); x < at(x1); x++) sum += cell(x, y);
    return sum;
  };
  const line = 1 / n;
  let best: { score: number; zoom: number; x: number; y: number } | undefined;
  for (const zoom of [1, 1.12, 1.25, 1.4]) {
    const w = cw / zoom, h = ch / zoom;
    if (w > 1.0001 || h > 1.0001) continue;
    for (let i = 0; i <= 20; i++) {
      const x0 = ((1 - w) * i) / 20;
      for (let j = 0; j <= (h < 0.999 ? 20 : 0); j++) {
        const y0 = ((1 - h) * j) / 20;
        const foot = y0 + h * (1 - TITLE_ZONE);
        const seen = area(x0, x0 + w, y0, foot);
        const under = area(x0, x0 + w, foot, y0 + h);
        // Cut through: the cells along each edge that leaves the picture.
        const cut = (x0 > line / 2 ? area(x0 - line / 2, x0 + line / 2, y0, y0 + h) : 0) + (x0 + w < 1 - line / 2 ? area(x0 + w - line / 2, x0 + w + line / 2, y0, y0 + h) : 0)
          + (y0 > line / 2 ? area(x0, x0 + w, y0 - line / 2, y0 + line / 2) : 0);
        const score = seen - 0.6 * under - 3 * cut - 0.6 * Math.abs(x0 + w / 2 - 0.5) - 0.25 * (zoom - 1);
        if (!best || score > best.score) best = { score, zoom, x: x0 + w / 2, y: y0 + h / 2 };
      }
    }
  }
  return best;
}

/** Sums of a grid of the picture (n × n cells) over the cells whose centre lies in [x0, x1) × [y0, y1). */
function gridArea(grid: number[], x0: number, x1: number, y0: number, y1: number): number {
  const n = Math.round(Math.sqrt(grid.length));
  const at = (v: number) => Math.max(0, Math.min(n, Math.round(v * n)));
  let sum = 0;
  for (let y = at(y0); y < at(y1); y++) for (let x = at(x0); x < at(x1); x++) sum += grid[y * n + x]!;
  return sum;
}

/**
 * Vollbild upright, a square cover cut at the sides (Fable audit 0.5.5, V1: „Schlumpfspi…“, „Winte… in G…“): where
 * lettering runs. Per cell of the grid, how much denser in clear steps it is than the rows a little above and below
 * it, so a line of writing (dense in a narrow band, calm over and under it) stands out, a meadow, snow or a busy
 * scene (dense everywhere) much less. Measured on a picture six times as fine as the grid; cached per picture.
 */
const letterCache = new WeakMap<object, number[]>();
function letteringMap(img: DrawableImage): number[] {
  const hit = letterCache.get(img as object);
  if (hit) return hit;
  const n = INTEREST_ROWS;
  const m = 6 * n;
  const c = createCanvas(m, m);
  const x = get2d(c, { willReadFrequently: true });
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  const { width, height } = imageSize(img);
  // Scaled down properly: a plain scale-down in steps of pixels makes every fine texture look like writing.
  drawImageHQ(x, img, 0, 0, width, height, 0, 0, m, m);
  const d = x.getImageData(0, 0, m, m).data;
  const step = (i: number, j: number) => Math.max(Math.abs(d[i]! - d[j]!), Math.abs(d[i + 1]! - d[j + 1]!), Math.abs(d[i + 2]! - d[j + 2]!)) > 48;
  const S: number[] = new Array(n * n).fill(0);
  for (let yy = 0; yy < m; yy++)
    for (let xx = 0; xx < m; xx++) {
      const i = (yy * m + xx) * 4;
      const cell = Math.floor(yy / 6) * n + Math.floor(xx / 6);
      if (xx + 1 < m && step(i, i + 4)) S[cell]! += 1 / 36;
      if (yy + 1 < m && step(i, i + 4 * m)) S[cell]! += 1 / 36;
    }
  // Lettering runs on across: the mean over two cells either side.
  const Sx: number[] = new Array(n * n).fill(0);
  for (let y = 0; y < n; y++)
    for (let xx = 0; xx < n; xx++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) if (xx + k >= 0 && xx + k < n) sum += S[y * n + xx + k]!;
      Sx[y * n + xx] = sum / 5;
    }
  const rowsMean = (y0: number, y1: number, xx: number) => {
    let sum = 0, cnt = 0;
    for (let y = Math.max(0, y0); y < Math.min(n, y1); y++) { sum += Sx[y * n + xx]!; cnt++; }
    return cnt ? sum / cnt : 0;
  };
  const out: number[] = new Array(n * n).fill(0);
  for (let y = 0; y < n; y++)
    for (let xx = 0; xx < n; xx++) {
      const here = rowsMean(y - 1, y + 2, xx);
      // Calm over and under it (at the cover's edge there is nothing over or under).
      const calm = y >= 4 && y + 4 < n ? Math.min(rowsMean(y - 5, y - 3, xx), rowsMean(y + 3, y + 5, xx)) : 0;
      out[y * n + xx] = Math.max(0, here - calm - 0.05);
    }
  // A line of writing runs on across a good part of the cover (gaps between words of up to two cells); a short
  // dense patch is a figure's stripes or a face, not a title (Pippi's stockings, Paddington's hat).
  const lineMin = Math.round(n * 0.2);
  for (let y = 0; y < n; y++) {
    const on = (xx: number) => out[y * n + xx]! > 0.08;
    let xx = 0;
    while (xx < n) {
      if (!on(xx)) { out[y * n + xx] = 0; xx++; continue; }
      const start = xx;
      let end = xx, gap = 0;
      while (xx < n && gap <= 2) {
        if (on(xx)) { end = xx; gap = 0; } else gap++;
        xx++;
      }
      if (end - start + 1 < lineMin) for (let i = start; i <= end; i++) out[y * n + i] = 0;
      // The gaps after the run are zeroed by the outer loop.
      xx = end + 1;
    }
  }
  letterCache.set(img as object, out);
  return out;
}

/**
 * How much lettering a section from grid column `xa` to `xb` cuts through: per row, each run of lettering that
 * lies partly inside, by its strength and how evenly it is split (a word cut in half counts most, its last letter
 * little, a word left out whole or kept whole nothing), its beginning cut off half again as much.
 */
function letterLoss(map: number[], xa: number, xb: number): number {
  const n = Math.round(Math.sqrt(map.length));
  let loss = 0;
  for (let y = 0; y < n; y++) {
    let xx = 0;
    while (xx < n) {
      if (!(map[y * n + xx]! > 0)) { xx++; continue; }
      // Letters and words of one line belong together across gaps of up to two cells (as letteringMap finds lines).
      const start = xx;
      let sum = 0, end = xx, gap = 0;
      while (xx < n && gap <= 2) {
        const v = map[y * n + xx]!;
        if (v > 0) { sum += v; end = xx; gap = 0; } else gap++;
        xx++;
      }
      xx = end + 1;
      const len = xx - start;
      const inside = Math.max(0, Math.min(xx, xb) - Math.max(start, xa));
      // A word that loses its beginning reads worse than one that loses its end („ndmännch“, „ippi“).
      const before = Math.max(0, Math.min(xx, xa) - start);
      loss += (sum / len) * (2 * Math.min(inside, len - inside) + Math.min(inside, before)) / n;
    }
  }
  return loss;
}

/** Weight of cutting through a line of lettering at the sides, against what there is to see (V1). */
const LETTER_CUT = 1;

/**
 * Vollbild upright (V1): a wide line of the cover's lettering that no section of the filled cover holds whole may
 * make that one sticker a little smaller on its own, the cover's calm colour above and below it (the mechanism of a
 * sticker made smaller in „Sticker anpassen“). Frank had said no to making pictures smaller by themselves before,
 * so this one switch decides it; false: Vollbild always fills the sticker, only the section is chosen.
 */
export const VOLLBILD_AUTO_SMALLER = false;
/** Made smaller at most so far that this share of the cover's width shows (a little colour above and below, no band). */
const SMALLER_MAX_SHARE = 0.85;
/** Lettering cut (letterLoss) from which a sticker is made smaller; smaller, at most this much may stay cut … */
const SMALLER_FROM = 0.1;
/** … or this share of what was cut before (a stray line of small print at the edge need not hold it back). */
const SMALLER_GAIN = 0.2;

/**
 * The share of the cover's width (and its centre) that keeps a line of lettering whole which the filled section
 * `w` cuts through, or undefined: nothing wide is cut, or it still would be at SMALLER_MAX_SHARE.
 */
function widerWindow(img: DrawableImage, w: number, x: number): { share: number; x: number } | undefined {
  const map = letteringMap(img);
  const edges = interestRows(img, 'edges');
  const grid = interestRows(img, 'grid');
  const n = Math.round(Math.sqrt(map.length));
  const at = (v: number) => Math.max(0, Math.min(n, Math.round(v * n)));
  const lossAt = (x0: number, ww: number) => letterLoss(map, at(x0), at(x0 + ww));
  const now = lossAt(x - w / 2, w);

  if (now <= SMALLER_FROM) return undefined;
  const sumEdges = edges.reduce((a, b) => a + b, 0) || 1;
  const look = edges.map((e, i) => 0.75 * (e / sumEdges) + 0.25 * grid[i]!);
  const down = (c: number) => {
    if (c <= 0 || c >= n) return 0;
    let sum = 0;
    for (let y = 0; y < n; y++) sum += Math.max(edges[y * n + c - 1]!, edges[y * n + c]!);
    return sum / n;
  };
  for (const share of [0.7, 0.75, 0.8, 0.85, 0.9, 0.95]) {
    if (share < w + 0.03 || share > SMALLER_MAX_SHARE + 1e-6) continue;
    let best: { score: number; loss: number; x: number } | undefined;
    for (let i = 0; i <= 24; i++) {
      const x0 = ((1 - share) * i) / 24;
      const loss = lossAt(x0, share);
      const score = gridArea(look, x0, x0 + share, 0, 1) - 0.5 * (down(at(x0)) + down(at(x0 + share))) - LETTER_CUT * loss - 0.5 * Math.abs(x0 + share / 2 - 0.5);
      if (!best || score > best.score) best = { score, loss, x: x0 + share / 2 };
    }
    // Only for clearly less cut, and then as little smaller as that takes.
    if (best && best.loss <= Math.max(SMALLER_FROM, SMALLER_GAIN * now)) return { share, x: best.x };
  }
  return undefined;
}

/**
 * Vollbild with only the cover (Frank 18.11.2026: „dass häufiger alles so geschoben ist, dass der Titel gut lesbar
 * ist und die Figuren im besten Falle noch erkennbar sind“): the section, a little closer if that helps, whose
 * edges run where the cover is calm, between lines of lettering and beside figures, not through them; near the
 * cover's top, where its title mostly is, and with little under the pills of logo and number. `pills` are their
 * rows at the foot, as shares of the section: height, width at the left and at the right.
 */
function coverWindow(img: DrawableImage, cw: number, ch: number, pills?: { h: number; left: number; right: number }, ownZoom = false): { zoom: number; x: number; y: number } | undefined {
  const grid = interestRows(img, 'grid');
  const edges = interestRows(img, 'edges');
  const n = Math.round(Math.sqrt(edges.length));
  const D = (x: number, y: number) => edges[y * n + x]!;
  const map = letteringMap(img);
  const at = (v: number) => Math.max(0, Math.min(n, Math.round(v * n)));
  // What there is to see: lettering and outlines first; colour and skin only add to them (with skin alone the
  // section went to a face and left the title, Kugelblitz and Jim Knopf).
  const sumEdges = edges.reduce((a, b) => a + b, 0) || 1;
  const look = edges.map((e, i) => 0.75 * (e / sumEdges) + 0.25 * grid[i]!);
  // How much of a line of cells along an edge of the section is lettering or outline; nothing where it is the cover's.
  const across = (r: number, xa: number, xb: number) => {
    if (r <= 0 || r >= n || xb <= xa) return 0;
    let sum = 0;
    for (let x = xa; x < xb; x++) sum += Math.max(D(x, r - 1), D(x, r));
    return sum / (xb - xa);
  };
  const down = (c: number, ya: number, yb: number) => {
    if (c <= 0 || c >= n || yb <= ya) return 0;
    let sum = 0;
    for (let y = ya; y < yb; y++) sum += Math.max(D(c - 1, y), D(c, y));
    return sum / (yb - ya);
  };
  let best: { score: number; zoom: number; x: number; y: number } | undefined;
  for (const zoom of cw < 0.98 && !ownZoom ? [1, 1.12, 1.25] : [1]) {
    const w = cw / zoom, h = ch / zoom;
    if (w > 1.0001 || h > 1.0001) continue;
    for (let i = 0; i <= (w < 0.999 ? 24 : 0); i++) {
      const x0 = ((1 - w) * i) / 24;
      for (let j = 0; j <= (h < 0.999 ? 24 : 0); j++) {
        const y0 = ((1 - h) * j) / 24;
        const xa = at(x0), xb = at(x0 + w), ya = at(y0), yb = at(y0 + h);
        const seen = gridArea(look, x0, x0 + w, y0, y0 + h);
        const cut = across(ya, xa, xb) + across(yb, xa, xb) + down(xa, ya, yb) + down(xb, ya, yb);
        const foot = pills ? y0 + h * (1 - pills.h) : 0;
        const under = pills ? gridArea(look, x0, x0 + w * pills.left, foot, y0 + h) + gridArea(look, x0 + w * (1 - pills.right), x0 + w, foot, y0 + h) : 0;
        // The middle, where a cover's figures mostly are (a lean to the left, for a title's beginning, lost
        // Rotkäppchen, Pinocchio and the vampire).
        // A line of lettering cut through at the sides (V1): a whole word left or right rather than half of two.
        const letters = w < 0.999 ? letterLoss(map, xa, xb) : 0;
        const score = seen - 0.5 * cut - 0.5 * under - LETTER_CUT * letters - 0.5 * Math.abs(x0 + w / 2 - 0.5) - 0.3 * y0 - 0.25 * (zoom - 1);
        if (!best || score > best.score) best = { score, zoom, x: x0 + w / 2, y: y0 + h / 2 };
      }
    }
  }
  return best;
}

/** The sticker's zoom below 1 that shows `share` of the picture's width (as „Sticker anpassen“ makes it smaller). */
function zoomForShare(share: number, layout: StickerLayout, g: StickerGeometry, sw: number, sh: number): number {
  const shown = (z: number) => {
    const f = placementBox(layout, g, z);
    return placePicture(sw, sh, f.width, f.height, { zoom: z }).src.width / sw;
  };
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (shown(mid) > share) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function renderSticker(o: RenderOptions): CanvasLike {
  const { item, picture, design, geometry: g, font } = o;
  const k = o.pxPerMm;
  const B = g.bleedMm;
  const W = g.widthMm;
  const H = g.heightMm;
  const canvas = createCanvas((W + 2 * B) * k, (H + 2 * B) * k);
  const ctx = get2d(canvas, { willReadFrequently: false });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const X = (mm: number) => (mm + B) * k;
  const Y = (mm: number) => (mm + B) * k;
  const logoOn = hasLogo(design, o.logo);
  const inset = safeInset(g);
  const source = imageSize(picture.image);
  let layout = layoutFor(item, design, g, logoOn, source.width / source.height);
  // A generated picture carries its title strip low down, where the wordmark of Vollbild would go: it moves to the top right.
  if (picture.generated && layout.logo && layout.background === 'picture' && !layout.band && !layout.scrim) {
    const l = layout.logo;
    layout = { ...layout, logo: { ...l, x: W - inset.x - l.width, y: inset.y, align: 'right', valign: 'top' } };
  }
  // Kassette without a cover (7-agenten S6, B22): no number tile; the number small on the spine's plate, the
  // title big in ink on paper tinted with the folder's colour, across the cover's window and the flap.
  const plain = design.style === 'tape' && picture.generated && !!layout.tape && !layout.tape.foot && !!layout.text && !layout.text.up && !item.part;
  if (plain) {
    layout = layoutFor(item, design, g, logoOn, source.width / source.height, design.showNumber && !!item.number);
    const p = layout.picture;
    const t = layout.text;
    const l = layout.logo;
    const x = p.x + Math.max(1.6, (g.over?.safeMm ?? g.safeMm) * 0.6);
    if (t) layout = { ...layout, text: { ...t, x, width: Math.max(1, t.x + t.width - x), maxLines: 3, maxSize: 7.2, cap: 7.2 } };
    if (l && layout.logo) layout = { ...layout, logo: { ...l, x, width: Math.max(1, l.x + l.width - x), align: 'right' } };
  }
  const focus = { focusX: item.focusX, focusY: item.focusY, zoom: stickerZoom(item, design) };
  // Made smaller by itself (V1): above and below the colour of the cover's own edge there, flat or not.
  let autoSmaller = false;
  const coverOnly = design.style === 'full' && !layout.text && !layout.band && layout.background === 'picture' && !picture.generated;
  if (coverOnly && item.focusX === undefined && item.focusY === undefined && focus.zoom >= 1) {
    const frame = placementBox(layout, g, focus.zoom);
    const crop = placePicture(source.width, source.height, frame.width, frame.height, { ...focus, focusX: 0.5, focusY: 0.5 }).src;
    const cw = crop.width / source.width, ch = crop.height / source.height;
    // Across, the section stays at the cover's top, where its title mostly is: the edges of a busy cover are
    // busy everywhere, and moved down it lost the title more often than it kept one (Kugelblitz, Jim Knopf, Momo).
    if (cw < 0.98) {
      const row = layout.badge ?? layout.logo;
      const pillH = row ? row.height : 0;
      const logoW = layout.logo && o.logo ? pillH * 0.84 + (imageSize(o.logo).width / imageSize(o.logo).height) * pillH * 0.5 : 0;
      const pills = row ? { h: (pillH + inset.y) / H, left: (inset.x + logoW) / W, right: (inset.x + (layout.badge ? pillH * 2.2 : 0)) / W } : undefined;
      const win = coverWindow(picture.image, cw, ch, pills, item.zoom !== undefined);
      if (win) Object.assign(focus, { zoom: focus.zoom * win.zoom, focusX: win.x, focusY: win.y });
      // Still cut through a wide line of lettering: this sticker a little smaller, if the switch allows it (V1).
      const wider = VOLLBILD_AUTO_SMALLER && win && item.zoom === undefined && ch >= 0.98 ? widerWindow(picture.image, cw / win.zoom, win.x) : undefined;
      if (wider) {
        Object.assign(focus, { zoom: zoomForShare(wider.share, layout, g, source.width, source.height), focusX: wider.x, focusY: 0.5 });
        autoSmaller = true;
      }
    }
  }
  // Vollbild with a band and no section chosen: the section where the cover has the most to see above the band.
  else if ((layout.band || layout.scrim || (design.style === 'full' && g.heightMm > g.widthMm)) && layout.background === 'picture' && item.focusY === undefined && !picture.generated && focus.zoom >= 1) {
    const frame = placementBox(layout, g, focus.zoom);
    const crop = placePicture(source.width, source.height, frame.width, frame.height, { ...focus, focusY: 0.5 }).src;
    // Without a band all of the picture shows; the title lies over its lowest part, where the motif should not be.
    const visible = layout.band ? (layout.band.y - frame.y) / frame.height : layout.scrim ? 1 - TITLE_ZONE : 1;
    const y = autoFocusY(picture.image, crop.height / source.height, Math.max(0.1, Math.min(1, visible)), layout.scrim ? 1 : 0);
    if (y !== undefined) focus.focusY = y;
    // Cut at the sides (a square cover on an upright sticker, Frank 17.11.2026: „hochkant zugeschnitten“): the
    // section across where the cover has the most to see, its edges where they cut through little.
    if (item.focusX === undefined && !layout.band && g.heightMm > g.widthMm && item.zoom === undefined && crop.width / source.width < 0.98) {
      const win = autoWindow(picture.image, crop.width / source.width, crop.height / source.height);
      if (win) Object.assign(focus, { zoom: win.zoom, focusX: win.x, focusY: win.y });
    } else if (item.focusX === undefined) {
      const x = autoFocusY(picture.image, crop.width / source.width, 1, 0, 'cols');
      if (x !== undefined) focus.focusX = x;
    }
  }
  // The pills of logo and number at the foot hide nothing that matters (Frank 18.11.2026): where the cover is busier
  // there, lettering, a face or a figure, than at its top, a pill moves to the top.
  if (coverOnly && (layout.logo || layout.badge)) {
    const frame = placementBox(layout, g, focus.zoom);
    const src = placePicture(source.width, source.height, frame.width, frame.height, focus).src;
    const grid = interestRows(picture.image, 'grid');
    const edges = interestRows(picture.image, 'edges');
    // A box of the sticker (mm) as shares of the picture, and how much there is to see in it.
    const share = (r: Box) => ({
      x0: (src.x + ((r.x - frame.x) / frame.width) * src.width) / source.width,
      x1: (src.x + ((r.x + r.width - frame.x) / frame.width) * src.width) / source.width,
      y0: (src.y + ((r.y - frame.y) / frame.height) * src.height) / source.height,
      y1: (src.y + ((r.y + r.height - frame.y) / frame.height) * src.height) / source.height,
    });
    const lines = (r: Box) => {
      const { x0, x1, y0, y1 } = share(r);
      return gridArea(edges, x0, x1, y0, y1) / Math.max(1, (x1 - x0) * (y1 - y0) * edges.length);
    };
    const busy = (r: Box) => {
      const { x0, x1, y0, y1 } = share(r);
      return gridArea(grid, x0, x1, y0, y1) / Math.max(1e-6, (x1 - x0) * (y1 - y0) * 4) + lines(r);
    };
    const logoW = layout.logo && o.logo ? Math.min(layout.logo.width, layout.logo.height * 0.84 + (imageSize(o.logo).width / imageSize(o.logo).height) * layout.logo.height * 0.5) : 0;
    const badgeW = layout.badge ? Math.min(layout.badge.width, layout.badge.height * 2.2) : 0;
    const pills: Box[] = [];
    if (layout.logo) pills.push({ x: layout.logo.x, y: layout.logo.y, width: logoW, height: layout.logo.height });
    if (layout.badge) pills.push({ x: layout.badge.x + layout.badge.width - badgeW, y: layout.badge.y, width: badgeW, height: layout.badge.height });
    // Each pill on its own: to the top only where it is clearly calmer there and no lettering runs (Momo: the
    // logo off the castle, the number staying on the calm night).
    const top = inset.y;
    // Around it too: lettering that starts beside the pill (Karlsson, Mio: the banner „Astrid Lindgren“).
    const near = (r: Box) => ({ x: Math.max(-B, r.x - r.width * 0.25), y: Math.max(-B, r.y - r.height * 0.3), width: r.width * 1.5, height: r.height * 1.6 });
    const moved = pills.map((r) => {
      const head = { ...r, y: top };
      // Strict: soft or thin lettering (Bluey, Die unendliche Geschichte) shows only few clear steps.
      // The name on a special card's cover reaches down to the pills across, not up to them.
      if (picture.coverInk) return W > H;
      return busy(near(head)) < 0.4 * busy(r) && lines(near(head)) < 0.06;
    });
    if (moved.some(Boolean)) {
      let i = 0;
      const logoUp = layout.logo ? moved[i++] : false;
      const badgeUp = layout.badge ? moved[i++] : false;
      layout = { ...layout, logo: layout.logo && (logoUp ? { ...layout.logo, y: top } : layout.logo), badge: layout.badge && (badgeUp ? { ...layout.badge, y: top } : layout.badge) };
    }
  }
  // "Kassette" in flat colours: the colours of a calm cover edge run on, else the colour the cover is in.
  const flat = !!layout.tape && !picture.generated;
  const frame = flat ? { ...layout.picture, ...pictureFrame(layout.picture, g, focus.zoom) } : undefined;
  const upright = !!layout.tape?.foot;
  // Landscape Kassette with a cover: the logo's row at the flap's foot, the running time boxed above it. A white strip
  // under the logo looked stuck on (Frank 17.11.2026: „Dieses weiße Tonuino Logo ist schon komisch“).
  const stripTop = flat && !upright && layout.logo && logoOn && layout.text && !layout.text.up ? layout.logo.y - STRIP_PAD : undefined;
  const coverSrc = frame ? placePicture(source.width, source.height, frame.width, frame.height, focus).src : undefined;
  // The right edge decides the colours in both orientations, so a sticker looks the same upright and across
  // (Frank 17.10.2026: „warum so anders“); upright, the bottom edge only decides the seam under the cover.
  // Upright the window crops the cover differently: its colours come from the whole cover's edge, as across.
  const coverEdge = coverSrc ? coverSide(picture.image, upright ? { x: 0, y: 0, width: source.width, height: source.height } : coverSrc, false) : undefined;
  const seamEdge = coverSrc && upright ? coverSide(picture.image, coverSrc, true) : coverEdge;
  // A light, colourless edge reads as paper: the strip is then plain white, not a creamy tint of it.
  const calmEdge = coverEdge && coverEdge.share >= EDGE_CALM ? paperOf(coverEdge.color) : undefined;
  // The colours of a known work, unless a colour of its own was chosen (the plate then follows that colour)
  // or its band does not suit this episode's cover (TODO #117): then the cover decides.
  const work = flat ? fittingWork(item, picture, calmEdge) : item.color ? undefined : item.work;
  // A colour chosen for the sticker or a known work's colour keeps the spine; else the cover decides.
  const own = !!item.color || !!work?.band;
  let tape = layout.tape
    ? picture.coverInk
      ? specialColors(picture.base, picture.coverInk)
      : flat
      ? cassetteColors({ palette: picture.palette, calm: calmEdge, own: item.bandColor ? fromHex(item.bandColor) : own ? (item.color ? picture.base : vivid(picture.base)) : undefined, work })
      : tapeColors(picture.base, work)
    : undefined;
  // Klassisch: the cover's own strong colour, as a band of Kassette gets it, unless a colour was chosen or
  // the work has one (Fable 17.11.2026: pale, dusty and muddy colours looked generated next to real cassettes and CDs).
  const coverBand = !tape && !picture.generated && !item.color ? plainBand(picture.palette) : undefined;
  // A known work's colour only where it suits this cover (as on Kassette; Fable 17.11.2026: dark red on sage green).
  const workBand = item.work?.band && /^#[0-9a-f]{6}$/i.test(item.work.band) ? fromHex(item.work.band) : undefined;
  // Only for Klassisch: Vollbild keeps its panel colour, which stands out from the picture (blind test 17.11.2026: the
  // cover's own strong colour laid blue on blue and green on green there).
  const strong = layout.background === 'blur' && coverBand && !(workBand && bandFitsCover(workBand, picture.palette, coverBand)) ? coverBand : undefined;
  // Vollbild: the band in a full colour of the cover, never black, brown, olive or pastel (Fable 17.11.2026, upright
  // with the whole cover above it, as on a CD); a known work's colour only where it suits the cover.
  const fullBand = layout.band && !tape && !picture.generated && !item.color ? vividBand(workBand && coverBand && bandFitsCover(workBand, picture.palette, coverBand) ? workBand : panelColor(picture.palette), picture.palette) : undefined;
  const base = tape && flat ? tape.band : (strong ?? fullBand ?? picture.base);
  // Strong blur on a slightly enlarged picture: colour and light, no recognisable shapes behind the text.
  // Klassisch is always washed out; Unschärfe and Helligkeit fine-tune it (Frank 01.12.2026).
  const klassisch = design.style === 'blur';
  const grade = layout.background === 'blur' && !picture.generated ? coverBlurGrade(klassisch ? blurLFor(design.blurLight) : BLUR_L) : undefined;
  const blurMm = klassisch ? blurMmFor(design.blurAmount) : BLUR_MM;
  const groundAt = (width: number, height: number, kk: number) =>
    blurredBackground(picture.backdrop ?? picture.image, width, height, blurMm * kk, { ...focus, zoom: Math.max(1, focus.zoom) * BLUR_ZOOM }, grade);
  const blurred = () => groundAt(canvas.width, canvas.height, k);
  // The picture as background, in its box (all of the sticker, or above the band of Vollbild).
  const drawPictureBackground = (l: StickerLayout) => {
    const box = l.picture;
    if (picture.coverInk) {
      ctx.fillStyle = toCss(picture.base);
      ctx.fillRect(X(box.x), Y(box.y), box.width * k, box.height * k);
    }
    // Shown whole, the picture stays out of the bleed that is cut off. A cover cut out of
    // all of the sticker (pictureFit) keeps its section and is clipped above the band.
    const frame = placementBox(l, g, focus.zoom);
    const place = placePicture(source.width, source.height, frame.width, frame.height, focus);
    const d = { x: frame.x + place.dest.x, y: frame.y + place.dest.y, width: place.dest.width, height: place.dest.height };
    // The whole picture leaves room around it: a flat edge colour runs on there, else a flat panel colour (never smeared).
    // On Vollbild a colour chosen for the sticker fills all the room around (Frank 18.11.2026).
    if (leavesRoom(d, box) && design.style === 'full' && item.color) {
      ctx.fillStyle = toCss(fromHex(item.color));
      ctx.fillRect(X(box.x), Y(box.y), box.width * k, box.height * k);
    } else if (leavesRoom(d, box) && !picture.coverInk) edgeFill(ctx, picture.image, place.src, d, box, X, Y, k, base, autoSmaller);
    ctx.save();
    ctx.beginPath();
    ctx.rect(X(box.x), Y(box.y), box.width * k, box.height * k);
    ctx.clip();
    drawImageHQ(ctx, picture.image, place.src.x, place.src.y, place.src.width, place.src.height, X(d.x), Y(d.y), d.width * k, d.height * k);
    ctx.restore();
  };

  // Measured as in print, whatever this canvas is: the preview breaks lines as the PDF does (S4).
  const measureWith = (face: StickerFont['title']): Measure => textMeasure(ctx, (px) => fontCss(face, px), k, o.textPxPerMm);
  const measureTitle = measureWith(font.title);
  const measureText = measureWith(font.text);

  // Background.
  switch (layout.background) {
    case 'blur':
      ctx.drawImage(blurred(), 0, 0);
      break;
    case 'paper':
      ctx.fillStyle = toCss(PAPER);
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (layout.tape && tape) drawTapeParts(ctx, layout.tape, tape, X, Y, k);
      break;
    case 'picture':
      drawPictureBackground(layout);
      break;
  }

  // Darkened Vollbild: only behind the text, only as much as the picture there needs. Too light there
  // (or a picture drawn here, one flat colour), and the sticker takes the colour band instead.
  let scrim: { top: number; alpha: number; ink: RGB } | undefined;
  if (layout.scrim && layout.text) {
    const t = layout.text;
    const fitted = fitTitle(t, item, measureTitle, measureText);
    const top = Math.min(t.y + t.height - fitted.height, layout.badge?.y ?? Infinity);
    // Only where something is written: the lines as long as they are, and the number.
    const lines = [...fitted.title.lines.map((l) => measureTitle(l, fitted.title.size)), ...(fitted.subtitle?.lines.map((l) => measureText(l, fitted.subtitle!.size)) ?? [])];
    const right = layout.badge ? layout.badge.x + layout.badge.width : t.x + Math.min(t.width, Math.max(1, ...lines));
    const under = lightestRegion(ctx, X(t.x), Y(top), (right - t.x) * k, (t.y + t.height - top) * k);
    const need = darkeningFor(under);
    // Lettering or drawing of the cover under the title (Fable 17.11.2026: cover titles shone through ours):
    // the busier it is there, the more the darkening covers it.
    const busy = Math.min(1, Math.max(0, (busyRegion(ctx, X(t.x), Y(top), (right - t.x) * k, (t.y + t.height - top) * k) - 0.03) / 0.05));
    if (picture.coverInk) {
      // A flat colour reads without darkening: the symbol whole in the room above the title.
      const head = Math.max(1, top - inset.y - 1.5);
      const side = Math.min(head, (W - 2 * inset.x) * 0.6);
      ctx.fillStyle = toCss(picture.base);
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // The cover's own margins (loadSpecialCover) are cut off: the title keeps its distance here.
      const m = 0.18;
      drawImageHQ(ctx, picture.image, source.width * m, source.height * m, source.width * (1 - 2 * m), source.height * (1 - 2 * m), X((W - side) / 2), Y(inset.y + (head - side) / 2), side * k, side * k);
    } else if (picture.generated) {
      layout = layoutFor(item, design, g, logoOn, source.width / source.height, undefined, true);
      // The band takes the foot, in the flat colour and with writing that reads on it: the picture again, in the room above
      // it, so its number does not lie under the title (S3, 22.12.2026).
      drawPictureBackground(layout);
    } else scrim = { top: Math.max(layout.scrim.y, top - SCRIM_FADE_MM), alpha: Math.min(busy > 0.3 ? SCRIM_BUSY_MAX : SCRIM_MAX, Math.max(SCRIM_MIN, need, 0.36 + 0.32 * busy)), ink: scrimInk(picture.palette) };
  }

  // Colours of text and number.
  let text: RGB;
  let soft: RGB;
  let accent: RGB;
  if (tape) {
    // Portrait: the title in the field of the band's colour; landscape: on the paper flap.
    const onBand = !!(layout.text && layout.tape?.foot && inside(layout.text, layout.tape.foot));
    text = onBand && !flat ? tape.onBand : tape.onPaper;
    soft = text;
    accent = text;
  } else if (layout.surface === 'panel') {
    text = bestTextColor(base);
    soft = text;
    accent = text;
  } else if (layout.surface === 'blur') {
    // Text sits on the blurred picture: pick the colour from what is really there, then calm the background.
    const region = layout.text ?? layout.badge ?? layout.logo;
    // Measured as in print whatever this canvas is: the blur differs a little with px/mm and with the preview's
    // faster filter (GTK), and a colour near the limit tipped between preview and PDF (Stilcheck F1, 14.11.2026).
    // Klassisch is frozen: print decides. The PDF itself measures on its own canvas, as before.
    let avg = picture.palette.dominant;
    if (region && Math.abs(k - MEASURE_PX_PER_MM) < 1e-6) avg = averageRegion(ctx, X(region.x), Y(region.y), region.width * k, region.height * k);
    else if (region) {
      const m = MEASURE_PX_PER_MM;
      avg = atPrintQuality(() => {
        const ref = groundAt((W + 2 * B) * m, (H + 2 * B) * m, m);
        return averageRegion(get2d(ref, { willReadFrequently: true }), (region.x + B) * m, (region.y + B) * m, region.width * m, region.height * m);
      });
    }
    // White writing as on real covers whenever it reads well enough on the blur (with the shade below); dark writing
    // on a middle blue or terracotta looked wrong (Fable round 5).
    text = picture.generated || contrast(WHITE, avg) < 3 ? bestTextColor(avg) : WHITE;
    const lightText = text.r > 128;
    // A generated picture lies on its own flat colour: nothing to calm down there.
    // No white veil any more: it made every ground milky (Fable 17.11.2026). White writing gets a little shade.
    if (!picture.generated && lightText && BLUR_SHADE > 0) {
      ctx.fillStyle = `rgb(0 0 0 / ${BLUR_SHADE})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    soft = text;
    accent = text;
  } else if (layout.band) {
    // White writing on the band whenever it reads (Fable: black on a middle blue read weakly).
    text = picture.generated || contrast(WHITE, base) < 3 ? bestTextColor(base) : WHITE;
    soft = text;
    accent = text;
  } else {
    text = picture.coverInk ?? WHITE;
    soft = text;
    accent = text;
  }

  if (plain && tape) {
    // The paper beside the spine, tinted with the folder's colour; the title is written in ink on it.
    const paper = mix(base, PAPER, 0.85);
    ctx.fillStyle = toCss(paper);
    ctx.fillRect(X(layout.picture.x), 0, canvas.width - X(layout.picture.x), canvas.height);
    drawTapeLines(ctx, layout.tape!, X, Y, k);
    tape = { ...tape, onPaper: ensureContrast(INK_ON_PAPER, paper, 7) };
    text = soft = accent = tape.onPaper;
  }
  // The picture on its own (styles blur, color and tape). Shown whole, it keeps its own shape inside the area.
  else if (layout.background !== 'picture') {
    const p = { ...layout.picture, ...pictureFrame(layout.picture, g, focus.zoom) };
    const place = placePicture(source.width, source.height, p.width, p.height, focus);
    const v = { x: p.x + place.dest.x, y: p.y + place.dest.y, width: place.dest.width, height: place.dest.height };
    const r = p.radius * k;
    // The cassette's cover fills its window; shown whole, flat edges run on around it, else the panel colour.
    // A special card's colour lies under it all, else the picture's soft edge shows as a line.
    if (layout.tape && picture.coverInk) {
      ctx.fillStyle = toCss(picture.base);
      ctx.fillRect(X(layout.picture.x), Y(layout.picture.y), layout.picture.width * k, layout.picture.height * k);
    } else if (layout.tape && leavesRoom(v, layout.picture)) edgeFill(ctx, picture.image, place.src, v, layout.picture, X, Y, k, tape?.field ?? base);
    if (p.shadow && !picture.generated) {
      ctx.save();
      // On the blur a little stronger, so a cover in the same tones as its ground stands out (Fable 17.11.2026).
      ctx.shadowColor = layout.background === 'blur' ? 'rgb(0 0 0 / 0.45)' : 'rgb(0 0 0 / 0.32)';
      ctx.shadowBlur = (layout.background === 'blur' ? 2.4 : 1.8) * k;
      ctx.shadowOffsetY = 0.5 * k;
      roundRect(ctx, X(v.x), Y(v.y), v.width * k, v.height * k, r);
      ctx.fillStyle = toCss(base);
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    roundRect(ctx, X(v.x), Y(v.y), v.width * k, v.height * k, r);
    ctx.clip();
    drawImageHQ(ctx, picture.image, place.src.x, place.src.y, place.src.width, place.src.height, X(v.x), Y(v.y), v.width * k, v.height * k);
    ctx.restore();
    // Plain paper next to the cover looked empty beside Klassisch (Frank, 17.10.2026): see drawFlap.
    if (layout.tape && tape && !picture.generated) {
      // A white cover edge beside the white field: a fine line in a pale tone of the spine keeps the cover's
      // edge (re-audit 17.10.2026: „HERD“ looked cut off); a field set in beside a busy edge: the spine's white line.
      const seam = !seamEdge || seamEdge.share < EDGE_CALM
        ? { width: (upright ? layout.tape.lines[0]?.height : layout.tape.lines[0]?.width) ?? 0.5, color: WHITE }
        : luminance(tape.field) > 0.95 && luminance(seamEdge.color) > 0.8
          ? { width: 0.3, color: mix(tape.band, WHITE, 0.55) }
          : undefined;
      if (upright) drawFoot(tape.field, seam, ctx, Y(v.y + v.height), canvas.width, canvas.height, k);
      else drawFlap(tape.field, seam, ctx, X(v.x + v.width), canvas.width, canvas.height, k);
      const spot = stripTop !== undefined ? layout.text : (layout.logo ?? layout.text);
      if (spot) {
        // The writing colour of the field, kept readable on what is really under it.
        const under = averageRegion(ctx, X(spot.x), Y(spot.y), spot.width * k, spot.height * k);
        if (!picture.coverInk) tape = { ...tape, onPaper: ensureContrast(tape.onPaper, under, 4.5) };
        text = soft = accent = tape.onPaper;
      }
    }
    // Upright on a cover, the line under it is the seam of the field (drawFoot), as beside it.
    if (layout.tape) drawTapeLines(ctx, upright && flat ? { ...layout.tape, lines: layout.tape.lines.slice(0, 1) } : layout.tape, X, Y, k);
  }

  // Vollbild: the colour band across the foot, straight against the picture (the light stripe above it
  // read as a leftover in the blind audit of 20.10.2026).
  const band = layout.band;
  if (band) {
    ctx.fillStyle = toCss(base);
    ctx.fillRect(X(band.x), Y(band.y), band.width * k, band.height * k);
  }

  if (layout.scrim && scrim) {
    const s = layout.scrim;
    const bottom = s.y + s.height;
    const grad = ctx.createLinearGradient(0, Y(scrim.top), 0, Y(bottom));
    const ink = (a: number) => `rgb(${Math.round(scrim.ink.r)} ${Math.round(scrim.ink.g)} ${Math.round(scrim.ink.b)} / ${a.toFixed(3)})`;
    const fade = Math.min(1, SCRIM_FADE_MM / (bottom - scrim.top));
    // Eased in, so no edge shows where it begins.
    for (const t of [0, 0.25, 0.5, 0.75]) grad.addColorStop(fade * t, ink(scrim.alpha * t * t * (3 - 2 * t)));
    grad.addColorStop(fade, ink(scrim.alpha));
    grad.addColorStop(1, ink(Math.min(0.78, scrim.alpha + 0.1)));
    ctx.fillStyle = grad;
    ctx.fillRect(X(s.x), Y(scrim.top), s.width * k, (bottom - scrim.top) * k);
  }

  const onPicture = layout.surface === 'picture';
  // Title and number on the band are not on the photo: no shadow there.
  const textOnPicture = onPicture && !band && !picture.coverInk;

  // Number or detail first: the logo in the same row must leave room for it.
  let badgeLeft = Infinity;
  // The spine of a special card says „15 Minuten“ already.
  const badge = layout.tape && picture.coverInk ? undefined : plain ? (design.showNumber ? item.number : undefined) : badgeText(item, design, isCompact(g));
  if (layout.badge && badge) {
    const b = layout.badge;
    if (b.kind === 'plate' && layout.tape?.plate && tape) {
      // The number as on Vollbild, on a light rounded plate, in the colours of the work.
      const p = layout.tape.plate;
      // With a cover always a white plate with the digits in the spine's colour, as the episode circle of real
      // series (Fable 17.11.2026: cream, yellow and blue plates changed from card to card).
      const plateColour = flat ? WHITE : tape.plate;
      drawNumberPlate(ctx, X(p.x), Y(p.y), p.width * k, p.height * k, plateColour, k, tape.band);
      const digits = numeric(badge);
      const face = (o.numberFont ?? font).title;
      // As large as the pill of Vollbild (0.58 of its height); a word such as "15 Min." smaller.
      const size = fitLine(badge, measureWith(face), b.width, Math.min(p.height * (digits ? 0.62 : 0.42), b.height / 0.72), 1.4);
      ctx.font = fontCss(face, size * k);
      ctx.fillStyle = toCss(flat ? ensureContrast(tape.band, WHITE, 3.5) : tape.digits);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(badge, X(b.x + b.width / 2), Y(p.y + p.height / 2 + capHeight(size) / 2));
      badgeLeft = p.x;
    } else if (b.kind === 'pill') {
      const h = b.height;
      let size = h * 0.58;
      const pad = h * 0.5;
      size = fitLine(badge, measureTitle, b.width - 2 * pad, size, h * 0.35);
      const w = Math.min(b.width, measureTitle(badge, size) + 2 * pad);
      const x = b.align === 'right' ? b.x + b.width - w : b.align === 'center' ? b.x + (b.width - w) / 2 : b.x;
      const y = b.y + b.height - h;
      ctx.save();
      ctx.shadowColor = 'rgb(0 0 0 / 0.25)';
      ctx.shadowBlur = 0.8 * k;
      roundRect(ctx, X(x), Y(y), w * k, h * k, (h / 2) * k);
      ctx.fillStyle = 'rgb(255 255 255 / 0.94)';
      ctx.fill();
      ctx.restore();
      ctx.font = fontCss(font.title, size * k);
      ctx.fillStyle = toCss(PILL_TEXT);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(badge, X(x + w / 2), Y(y + h / 2 + capHeight(size) / 2));
      badgeLeft = x;
    } else if (layout.background === 'blur' && numeric(badge)) {
      // Klassisch: the number on the same light plate as Kassette and Vollbild, in the work's colours
      // (Frank, 17.10.2026: „War hier das mit der Zahl nicht mal einheitlich zu Hörspiel?“).
      // Always a white plate with the digits in the sticker's colour (Fable 17.11.2026: cream, yellow, grey and
      // greenish plates looked random, some hardly read); a known work keeps its own plate.
      const work = item.color ? undefined : item.work;
      const own = { plate: WHITE, digits: ensureContrast(work?.digits && /^#[0-9a-f]{6}$/i.test(work.digits) ? fromHex(work.digits) : base, WHITE, 3.5) };
      const h = Math.min(b.height, 8);
      const size = fitLine(badge, measureTitle, b.width - h * 0.6, h * 0.62, 1.4);
      const w = Math.max(h * 1.5, measureTitle(badge, size) + h * 0.6);
      const x = b.align === 'center' ? b.x + (b.width - w) / 2 : b.align === 'right' ? b.x + b.width - w : b.x;
      const y = b.y + b.height - h;
      drawNumberPlate(ctx, X(x), Y(y), w * k, h * k, own.plate, k);
      ctx.font = fontCss(font.title, size * k);
      ctx.fillStyle = toCss(own.digits);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(badge, X(x + w / 2), Y(y + h / 2 + capHeight(size) / 2));
      badgeLeft = x;
    } else {
      // Digits may be large; a word like "15 Min." stays modest next to the title.
      const digits = numeric(badge);
      const maxSize = digits ? Math.min(b.height * 0.95, 18) : Math.min(b.height * (b.valign === 'middle' ? 0.5 : 0.62), 7);
      const size = fitLine(badge, measureTitle, b.width, maxSize, 2);
      const w = measureTitle(badge, size);
      ctx.font = fontCss(font.title, size * k);
      ctx.fillStyle = toCss(accent, layout.surface === 'panel' ? 0.92 : 1);
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = b.align === 'right' ? 'right' : b.align === 'center' ? 'center' : 'left';
      const ax = b.align === 'right' ? b.x + b.width : b.align === 'center' ? b.x + b.width / 2 : b.x;
      const baseline = b.valign === 'bottom' ? b.y + b.height - size * 0.02 : b.valign === 'top' ? b.y + capHeight(size) : b.y + b.height / 2 + capHeight(size) / 2;
      withShadow(ctx, textOnPicture, k, () => ctx.fillText(badge, X(ax), Y(baseline)));
      badgeLeft = b.align === 'right' ? ax - w : b.align === 'center' ? ax - w / 2 : ax;
    }
  }

  // The series (or author) in the band of a cassette sticker, in full, also without a title;
  // the line under the title then goes when it says nothing more ("Folge 5"). Without a series
  // and without a title shown, the band says what is on the card.
  let titled = item;
  const head = layout.tape?.head;
  // Only with the flap's line shown does the episode leave the spine: it must stay on the sticker.
  let said = layout.tape && layout.text && !layout.text.up ? tapeText(item) : undefined;
  // A known work names the spine when the folder says no series (TODO #127: „Benjamin Blümchen - …“ as title).
  const named = said ? (said.spine ?? item.work?.name) : (item.spine ?? item.spineAuto ?? item.series ?? item.subtitle)?.trim();
  const foldName = (x?: string) => (x ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  // The spine would only repeat the title ("Das Einhorn-Einschlafbuch" twice): it names who wrote or sings it,
  // as a real tape's spine does (Fable 17.11.2026).
  const byAuthor = flat && !item.work && !!said && !!named && !!item.byline && foldName(named) === foldName(item.title) && foldName(item.byline) !== foldName(named);
  // Without the flap nothing else says "Folge 38": it goes to the name, or to the title along the spine.
  const ofSeries = layout.text?.up && item.series ? splitEpisode(item.series.trim()).episode : undefined;
  const alone = !said && layout.tape && !item.part ? (item.episode ?? (ofSeries && `Folge ${ofSeries}`)) : undefined;
  const series = byAuthor ? item.byline! : (named || (!layout.text ? item.title.trim() : '')) + (alone && head && !named?.includes(alone) ? `, ${alone}` : '');
  if (alone && layout.text?.up && !item.title.includes(alone)) titled = { ...item, title: `${item.title.trim()}, ${alone}` };
  if (head && tape && series) {
    ctx.save();
    let slot: Box = head;
    if (head.up) {
      // Along the spine, from bottom to top: the box turned a quarter to the left.
      ctx.translate(X(head.x), Y(head.y + head.height));
      ctx.rotate(-Math.PI / 2);
      ctx.translate(-X(0), -Y(0));
      slot = { x: 0, y: 0, width: head.height, height: head.width };
    }
    // With a cover the spine in capitals, as the series name on a real tape's spine.
    // A name too long for capitals keeps its own spelling rather than being cut short.
    const upper = flat ? headLines(series.toLocaleUpperCase('de-DE'), measureTitle, slot) : undefined;
    const roomy = Math.min(slot.height * 0.5, HEAD_SIZE) * 0.9 - 1e-6;
    const fitted = upper && upper.size >= roomy && upper.lines[0] === series.toLocaleUpperCase('de-DE') ? upper : headLines(series, measureTitle, slot);
    ctx.font = fontCss(font.title, fitted.size * k);
    ctx.fillStyle = toCss(tape.onBand);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const lh = fitted.size * HEAD_LINE_HEIGHT;
    const block = capHeight(fitted.size) + (fitted.lines.length - 1) * lh;
    const first = slot.y + (slot.height - block) / 2 + capHeight(fitted.size);
    // With a cover the name stands in the middle of the spine, as on a tape on the shelf.
    if (flat) {
      ctx.textAlign = 'center';
      fitted.lines.forEach((line, i) => ctx.fillText(line, X(slot.x + slot.width / 2), Y(first + i * lh)));
    } else fitted.lines.forEach((line, i) => ctx.fillText(line, X(slot.x), Y(first + i * lh)));
    ctx.restore();
    const sub = item.subtitle?.trim().toLowerCase();
    const full = (item.series ?? item.subtitle)?.trim().toLowerCase();
    if (named && (!sub || named.toLowerCase().includes(sub) || full?.includes(sub))) titled = { ...item, subtitle: undefined };
    // The spine says the series: the flap's title does not say it again (TODO #117, #127).
    if (said && named && !byAuthor) {
      const series = item.series ? splitEpisode(item.series.trim()).name : undefined;
      const title = withoutSeries(item.title, [named, series, item.work?.name]);
      // "Bibi Blocksberg, Folge 38: Die Weihnachtsmänner": the number went with the name, the small line says it.
      const lost = /\b(Folge|Teil)\s*(\d+)\b/i.exec(item.title);
      if (lost && !item.part && !title.includes(lost[0]) && !/^(Folge|Teil)/.test(said.meta ?? '')) said = { ...said, meta: flapLine({ ...item, episode: `${lost[1].toLowerCase() === 'teil' ? 'Teil' : 'Folge'} ${lost[2]}` }, false) };
      titled = { ...titled, title };
    }
  }
  // „Das Kürbisfest (Folge 50)“: that number beside the running time as on every other card.
  const inBrackets = said && !item.part ? /^(.{3,}?)\s*\((Folge|Teil)\s+(\d+)\)$/i.exec(titled.title.trim()) : null;
  if (said && inBrackets && !/^(Folge|Teil)/.test(said.meta ?? '')) {
    said = { ...said, meta: flapLine({ ...item, episode: `${inBrackets[2].toLowerCase() === 'teil' ? 'Teil' : 'Folge'} ${inBrackets[3]}` }, false) };
    titled = { ...titled, title: inBrackets[1] };
  }
  // The number of the episode in the small line: "Folge 38"; it must not get lost where that line is short of room.
  const episode = /^((?:Folge|Teil|Band|CD)\u00a0\d[^·]*?)(?: ·|$)/.exec(said?.meta ?? '')?.[1];
  // Upright, the line stands on the wordmark's row, left of it, where the field is empty anyway: every
  // sticker then shows it in the same place, also under a title of two lines (final audit 20.10.2026).
  let footLine: { text: string; size: number } | undefined;
  const mark = layout.logo;
  if (said?.meta && layout.tape?.foot && layout.text && mark && logoOn && mark.align === 'right') {
    let left = mark.x;
    if (design.logo !== 'text' && o.logo) {
      const size = imageSize(o.logo);
      left = mark.x + mark.width - Math.min(mark.width, Math.min(mark.height * 0.8, 7.5) * (size.width / size.height));
    }
    const room = left - 1.5 - layout.text.x;
    for (const text of [said.meta, ...(episode ? [episode] : [])]) {
      const size = fitLine(text, measureText, room, ASIDE_MIN_MM, 2.1);
      // Sizes are written in hundredths of a pixel: a line made to fit exactly may come out a hair wider.
      if (!footLine && measureText(text, size) <= room + 0.01) footLine = { text, size };
    }
  }
  // The spine already says the title ("Der kleine Vampir" twice): the flap names who wrote or sings it, as
  // real tapes and CDs do, and the small line goes under it (Fable 17.11.2026).
  const fold = (x?: string) => (x ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const bylined = !byAuthor && !!(said?.spine && item.byline && layout.text && !layout.text.up && !titled.subtitle && fold(said.spine) === fold(titled.title) && fold(item.byline) !== fold(said.spine));
  if (bylined) titled = { ...titled, subtitle: item.byline };
  // On the flap a title reads as printed, without the quotation marks of a file name.
  if (stripTop !== undefined) titled = { ...titled, title: titled.title.replace(/["„“”»«]/g, '').replace(/\s{2,}/g, ' ').trim() };
  // A part in brackets („Voll verhext! (Der Original-Soundtrack zum Kinofilm)“) goes small under the title, as on a
  // real CD: the title keeps the size of every other card (Frank 26.11.2026: „ne Maximalgröße … einheitlich“).
  if (said && layout.text && !titled.subtitle) {
    const m = /^(.{3,}?)\s*\(([^()]{3,})\)\s*$/u.exec(titled.title);
    if (m) titled = { ...titled, title: m[1].trim(), subtitle: m[2].trim() };
  }
  // Over the white strip the running time stands in a small framed box, as „Spieldauer ca. …“ on tape inlays.
  let boxMeta: { text: string; size: number; top: number; height: number } | undefined;
  let kindLine: { text: string; top: number } | undefined;
  if (stripTop !== undefined && said?.meta && layout.text) {
    const t = layout.text;
    const room = t.width - 2 * BOX_PAD;
    // Too long for the box ("17 Titel · 1 Std. 4 Min."): the running time alone.
    const line = [said.meta, said.meta.split(' · ').pop()!, ...(episode ? [episode] : [])].find((m) => measureText(m, fitLine(m, measureText, room, BOX_TEXT, ASIDE_MIN_MM * 0.9)) <= room);
    if (line) {
      const size = fitLine(line, measureText, room, BOX_TEXT, ASIDE_MIN_MM * 0.9);
      const height = size * 1.55;
      const top = stripTop - BOX_GAP - height;
      boxMeta = { text: line, size, top, height };
      // The kind small in capitals over the title, as „HÖRSPIEL“ on a real inlay; whole words, no hyphenated title.
      // The running time alone in the box: the episode's number joins that word, or takes its place.
      const kinds = [item.kindWord && !item.part ? item.kindWord : undefined];
      if (episode && !line.startsWith(episode)) kinds.unshift(...(kinds[0] ? [`${kinds[0]} · ${episode}`] : []), episode);
      const kind = kinds.map((x) => x?.toLocaleUpperCase('de-DE')).find((x) => x && (kinds.length === 1 || measureText(x, KIND_SIZE) + x.length * KIND_SIZE * 0.12 <= t.width));
      const kindTop = kind ? t.y : undefined;
      const y = kindTop !== undefined ? t.y + KIND_SIZE * 1.9 : t.y;
      if (kindTop !== undefined) kindLine = { text: kind!, top: kindTop };
      layout = { ...layout, text: { ...t, y, height: Math.max(1, top - 1.2 - y), valign: 'top', hyphenGain: 1.15, maxLines: 4 } };
      // The title at the top and the running time right under it, as on a tape inlay (Frank 01.12.2026: „Ich versteh
      // diese mittigen Titel nicht, müssten die nicht oben sein und die Länge darunter?“). The room for the title still
      // ends above the lowest place of the box, so a long title is never made smaller for it.
      const block = fitTitle(layout.text!, titled, measureTitle, measureText).height;
      boxMeta = { ...boxMeta, top: Math.min(top, y + block + BOX_GAP) };
    }
  }
  // Else the flap's small line takes the place of the subtitle, never making the title smaller.
  if (said?.meta && !boxMeta && !footLine && layout.text && !layout.text.up && !titled.subtitle) {
    const width = layout.text.width;
    const fits = said.meta.split(' · ').every((part) => measureText(part, 2.1) <= width);
    titled = { ...titled, subtitle: episode && !fits ? episode : said.meta };
    layout = { ...layout, text: { ...layout.text, aside: !episode } };
  } else if (episode && !boxMeta && !footLine && titled.subtitle && !bylined) titled = { ...titled, subtitle: `${episode} · ${titled.subtitle}` };

  // Klassisch: under the title the series or artist, then the line of the cassette's flap ("Folge 50 · 44 Min.",
  // "14 Titel · 52 Min."), filling the panel's empty middle (sticker style audit 20.10.2026: better, blind).
  let meta: string | undefined;
  if (design.style === 'blur' && layout.text && !item.part) {
    const t = tapeText({ ...item, episode: undefined });
    // Nothing the title already says ("Unter meinem Bett 8" over "Unter meinem Bett"), as folderSubtitle.
    const named = t.spine && !item.title.toLowerCase().includes(t.spine.toLowerCase()) ? t.spine : undefined;
    titled = { ...titled, subtitle: named };
    meta = t.meta;
  }
  if (bylined && !footLine && !boxMeta) meta = said?.meta;
  // Title and subtitle.
  if (layout.text?.up && tape) {
    // Along the spine, from bottom to top: the box turned a quarter to the left.
    const t = layout.text;
    ctx.save();
    ctx.translate(X(t.x), Y(t.y + t.height));
    ctx.rotate(-Math.PI / 2);
    const local = (mm: number) => mm * k;
    const turned = { ...t, x: 0, y: 0, width: t.height, height: t.width };
    drawTitle(ctx, turned, titled, { measureTitle, measureText, font, k, X: local, Y: local, text: tape.onBand, soft: tape.onBand, onPicture: false });
    ctx.restore();
  } else if (layout.text) {
    // One type on every card, never a narrow one for long titles (Frank 26.11.2026: „Das mit der Schrift ist doch immer noch nicht gut“).
    const face = font;
    const measureFace = measureTitle;
    drawTitle(ctx, layout.text, titled, { measureTitle: measureFace, measureText, font: face, k, X, Y, text, soft, onPicture: textOnPicture, meta });
  }
  if (kindLine && layout.text) {
    ctx.save();
    ctx.font = fontCss(font.text, KIND_SIZE * k);
    try { (ctx as unknown as { letterSpacing: string }).letterSpacing = `${(KIND_SIZE * 0.12 * k).toFixed(1)}px`; } catch { /* not every canvas spaces letters */ }
    ctx.fillStyle = toCss(text, 0.85);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(kindLine.text, X(layout.text.x), Y(kindLine.top + capHeight(KIND_SIZE)));
    ctx.restore();
  }
  if (boxMeta && layout.text) {
    const b = boxMeta;
    const w = measureText(b.text, b.size) + 2 * BOX_PAD;
    ctx.save();
    roundRect(ctx, X(layout.text.x), Y(b.top), w * k, b.height * k, BOX_RADIUS * k);
    ctx.lineWidth = Math.max(1, BOX_LINE * k);
    ctx.strokeStyle = toCss(text);
    ctx.stroke();
    ctx.font = fontCss(font.text, b.size * k);
    ctx.fillStyle = toCss(text);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(b.text, X(layout.text.x + BOX_PAD), Y(b.top + b.height / 2 + capHeight(b.size) / 2));
    ctx.restore();
  }
  if (footLine && layout.text && mark) {
    ctx.font = fontCss(font.text, footLine.size * k);
    ctx.fillStyle = toCss(text);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    // On the wordmark's foot line, as one row with it.
    ctx.fillText(footLine.text, X(layout.text.x), Y(mark.y + mark.height - footLine.size * 0.04));
  }

  // Logo.
  if (layout.logo && logoOn) {
    const l = layout.logo;
    const sameRow = layout.badge && Math.abs(layout.badge.y + layout.badge.height - (l.y + l.height)) < 0.01;
    const avail = sameRow && Number.isFinite(badgeLeft) && l.align !== 'right' ? Math.min(l.width, badgeLeft - l.x - 2) : l.width;
    if (avail > 3) {
      // On a band or panel the logo takes the colour of the text there; straight on the photo the picture at that spot decides.
      const onFoot = !!(layout.tape?.foot && inside(l, layout.tape.foot));
      const onBand = !!(layout.band && inside(l, { ...layout.band, y: layout.band.y - 0.01 }));
      const photo = onPicture && !onBand && !(picture.coverInk && layout.text);
      const inkAt = (spot: Box): RGB =>
        photo ? inkOnPhoto(averageRegion(ctx, X(spot.x), Y(spot.y), spot.width * k, spot.height * k)) : tape ? (onFoot && !flat ? tape.onBand : tape.onPaper) : text;
      // The official logo is black on transparent: always in the colour of the writing around it.
      const tint = design.logoTint || design.logo === 'tonuino';
      if (design.logo === 'text') {
        const word = design.logoText.trim();
        const measureMark = textMeasure(ctx, (px) => wordmarkFont(px, font), k, o.textPxPerMm);
        // Straight on the photo: white letters with a dark outline, as titles stand on real covers.
        const outline = photo ? mix(base, BLACK, 0.7) : undefined;
        drawWordmark(ctx, word, { ...l, width: avail, x: l.align === 'right' ? l.x + l.width - avail : l.x }, measureMark, photo ? WHITE : inkAt(l), outline, X, Y, k, font);
      } else if (o.logo && photo && (design.style === 'full' || isCompact(g)) && !layout.text && hasClearBackground(o.logo) && (tint || traitsOf(o.logo).onWhite)) {
        // Vollbild with only the cover (Frank 18.11.2026: the focus on the cover; as in the forum, no title): the
        // logo on the same white pill as the number, so it reads on any cover without darkening it. On square labels in
        // every style: straight on the cover it ran into the cover's own lettering (S2, 22.12.2026).
        const h = l.height;
        const pad = h * 0.42;
        const size = imageSize(o.logo);
        const lh = h * 0.5;
        const lw = Math.min(avail - 2 * pad, (size.width / size.height) * lh);
        const lhh = lw / (size.width / size.height);
        const w = lw + 2 * pad;
        const x = l.align === 'right' ? l.x + l.width - w : l.x;
        const y = l.y + l.height - h;
        ctx.save();
        ctx.shadowColor = 'rgb(0 0 0 / 0.25)';
        ctx.shadowBlur = 0.8 * k;
        roundRect(ctx, X(x), Y(y), w * k, h * k, (h / 2) * k);
        ctx.fillStyle = 'rgb(255 255 255 / 0.94)';
        ctx.fill();
        ctx.restore();
        drawLogo(ctx, k, o.logo, tint ? PILL_TEXT : undefined, X(x + pad), Y(y + (h - lhh) / 2), lw * k, lhh * k, { alignX: 0.5, alignY: 0.5 });
      } else if (o.logo) {
        const h = Math.min(l.height * 0.8, 7.5);
        const box = { x: l.align === 'right' ? l.x + l.width - avail : l.x, y: l.valign === 'top' ? l.y : l.valign === 'middle' ? l.y + (l.height - h) / 2 : l.y + l.height - h, width: avail, height: h };
        const align = { alignX: l.align === 'center' ? 0.5 : l.align === 'right' ? 1 : 0, alignY: l.valign === 'top' ? 0 : l.valign === 'middle' ? 0.5 : 1 };
        const logo = o.logo;
        let ink: RGB | undefined;
        if (tint && hasClearBackground(logo)) {
          const size = imageSize(logo);
          const r = fitContain(size.width, size.height, box.width, box.height, align.alignX, align.alignY);
          ink = inkAt({ x: box.x + r.x, y: box.y + r.y, width: r.width, height: r.height });
        }
        withShadow(ctx, photo, k, () => drawLogo(ctx, k, logo, ink, X(box.x), Y(box.y), box.width * k, box.height * k, align), ink);
      }
    }
  }
  return canvas;
}

function drawTitle(
  ctx: Context2D,
  slot: Slot & { maxLines: number; aside?: boolean },
  item: StickerItem,
  c: {
    measureTitle: Measure;
    measureText: Measure;
    font: StickerFont;
    k: number;
    X: (mm: number) => number;
    Y: (mm: number) => number;
    text: RGB;
    soft: RGB;
    onPicture: boolean;
    meta?: string;
  },
) {
  const { title, subtitle, gap, height: blockH } = fitTitle(slot, item, c.measureTitle, c.measureText);
  let y = slot.valign === 'bottom' ? slot.y + slot.height - blockH : slot.valign === 'middle' ? slot.y + (slot.height - blockH) / 2 : slot.y;
  const ax = slot.align === 'center' ? slot.x + slot.width / 2 : slot.align === 'right' ? slot.x + slot.width : slot.x;
  ctx.textAlign = slot.align === 'center' ? 'center' : slot.align === 'right' ? 'right' : 'left';
  ctx.textBaseline = 'alphabetic';
  withShadow(ctx, c.onPicture, c.k, () => {
    ctx.font = fontCss(c.font.title, title.size * c.k);
    ctx.fillStyle = toCss(c.text);
    for (const line of title.lines) {
      ctx.fillText(line, c.X(ax), c.Y(y + lineBaseline(title.size, title.lineHeight)));
      y += title.size * title.lineHeight;
    }
    if (subtitle) {
      y += gap;
      ctx.font = fontCss(c.font.text, subtitle.size * c.k);
      ctx.fillStyle = toCss(c.soft, slot.aside ? 1 : 0.9);
      for (const line of subtitle.lines) {
        ctx.fillText(line, c.X(ax), c.Y(y + lineBaseline(subtitle.size, subtitle.lineHeight)));
        y += subtitle.size * subtitle.lineHeight;
      }
    }
    if (c.meta) {
      // As the subtitle, a breath smaller; a long line shrinks down to the flap's smallest size, never below.
      const size = fitLine(c.meta, c.measureText, slot.width * 0.98, Math.max(ASIDE_MIN_MM, (subtitle?.size ?? title.size * 0.62) * 0.92), ASIDE_MIN_MM);
      const top = y + (subtitle ? size * 0.25 : gap);
      if (top + size * 1.1 <= slot.y + slot.height && c.measureText(c.meta, size) <= slot.width) {
        ctx.font = fontCss(c.font.text, size * c.k);
        ctx.fillStyle = toCss(c.soft, 0.8);
        ctx.fillText(c.meta, c.X(ax), c.Y(top + lineBaseline(size, 1.1)));
      }
    }
  });
}

/**
 * Title and subtitle fitted into their slot; `height` is the whole block.
 * The title always wins: when room kept for the subtitle would cut the title
 * short, or the subtitle does not fit after all, the title gets all of the
 * slot and the subtitle is left out.
 */
export function fitTitle(slot: Slot & { maxLines: number; maxSize?: number; aside?: boolean; cap?: number; hyphenGain?: number; wise?: boolean }, item: Pick<StickerItem, 'title' | 'subtitle'>, measureTitle: Measure, measureText: Measure) {
  const maxSize = Math.min(slot.cap ?? 5.4, slot.height * 0.42, slot.maxSize ?? Infinity);
  const sub = item.subtitle?.trim();
  const fit = (reserve: number, maxLines = slot.maxLines): ReturnType<typeof fitText> => {
    const fitted = fitWith(reserve, maxLines);
    // "Kokosnuss / und die…" on a small label: rather more lines than a title cut short, where the height allows it.
    return fitted.truncated && slot.wise && maxLines < 8 ? fit(reserve, maxLines + 1) : fitted;
  };
  const fitWith = (reserve: number, maxLines: number) =>
    fitText(item.title.trim(), measureTitle, {
      maxWidth: slot.width,
      maxHeight: Math.max(slot.height - reserve, MIN_TITLE_MM * 1.1),
      maxLines,
      maxSize,
      minSize: MIN_TITLE_MM,
      lineHeight: 1.08,
      // In a narrow column (the flap of "Kassette") whole words read better than a larger, chopped title.
      hyphenGain: slot.hyphenGain ?? (slot.width < 26 ? 1.6 : undefined),
      // Long words break only where the parts of a compound meet ("Regenbogen-fisch", never "Regenbo-genfisch").
      compound: true,
      wise: slot.wise,
    });
  // Reserve room for at least one subtitle line while fitting the title; a small aside (the flap's line
  // of "Kassette") never makes the title smaller: it goes where room is left, or not at all.
  let title = fit(sub && !slot.aside ? Math.max(2.2, maxSize * 0.62) * 1.6 : 0);
  let subtitle: ReturnType<typeof fitText> | null = null;
  if (sub) {
    // On the flap of "Kassette" the author stays clearly under the title: at most half its size (Fable 17.11.2026).
    const size = slot.hyphenGain !== undefined ? Math.max(2.1, Math.min(3.1, title.size * 0.58)) : Math.min(3.3, Math.max(slot.aside ? ASIDE_MIN_MM : 2.1, title.size * 0.62));
    const room = slot.height - title.height - title.size * 0.38;
    if (room >= size * 1.15) {
      const fitSub = (maxLines: number, minSize: number) => fitText(sub, measureText, { maxWidth: slot.width, maxHeight: room, maxLines, maxSize: size, minSize, lineHeight: 1.15, ...(slot.wise ? { wise: true, compound: true } : {}) });
      // The flap's small line stays one line where it can, a breath smaller rather than broken ("Folge 50 · 44 Min.").
      const one = slot.aside ? fitSub(1, ASIDE_MIN_MM) : undefined;
      subtitle = one && !one.truncated ? one : fitSub(slot.hyphenGain !== undefined ? 3 : 2, Math.min(size, 2.1));
      if (!subtitle.lines.length) subtitle = null;
    }
    // On "Kassette" the title does not go below its smallest size for a line under it either.
    if (title.truncated || !subtitle || (slot.wise && title.size < MIN_TITLE_MM - 1e-6 && fit(0).size > title.size + 1e-6)) {
      title = fit(0);
      subtitle = null;
    }
  }
  const gap = title.size * 0.38;
  return { title, subtitle, gap, height: title.height + (subtitle ? gap + subtitle.height : 0) };
}

/** Baseline inside a line box of size × lineHeight. */
function lineBaseline(size: number, lineHeight: number): number {
  return size * 0.8 + ((lineHeight - 1) * size) / 2;
}

/** Height of capital letters and digits, roughly the same in all sticker fonts. */
function capHeight(size: number): number {
  return size * 0.7;
}

function inside(a: Box, b: Box): boolean {
  return a.x >= b.x - 1e-6 && a.y >= b.y - 1e-6 && a.x + a.width <= b.x + b.width + 1e-6 && a.y + a.height <= b.y + b.height + 1e-6;
}

/** Lifts text off a photo: a dark shadow under light ink, a light glow around dark ink. */
function withShadow(ctx: Context2D, on: boolean, k: number, draw: () => void, ink: RGB = WHITE) {
  if (!on) {
    draw();
    return;
  }
  const light = luminance(ink) > 0.5;
  ctx.save();
  ctx.shadowColor = light ? 'rgb(0 0 0 / 0.6)' : 'rgb(255 255 255 / 0.6)';
  ctx.shadowBlur = 1.3 * k;
  ctx.shadowOffsetY = light ? 0.15 * k : 0;
  draw();
  ctx.restore();
}

function roundRect(ctx: Context2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Colours of a canvas region, read from an 8 × 8 reduction. */
function sampleRegion(ctx: Context2D, x: number, y: number, w: number, h: number): RGB[] {
  const n = 8;
  const small = createCanvas(n, n);
  const s = get2d(small, { willReadFrequently: true });
  s.drawImage(ctx.canvas as CanvasImageSource, Math.max(0, x), Math.max(0, y), Math.max(1, w), Math.max(1, h), 0, 0, n, n);
  const d = s.getImageData(0, 0, n, n).data;
  const out: RGB[] = [];
  for (let i = 0; i < d.length; i += 4) out.push({ r: d[i], g: d[i + 1], b: d[i + 2] });
  return out;
}

/** Mean colour of a canvas region. */
function averageRegion(ctx: Context2D, x: number, y: number, w: number, h: number): RGB {
  const all = sampleRegion(ctx, x, y, w, h);
  const sum = all.reduce((a, c) => ({ r: a.r + c.r, g: a.g + c.g, b: a.b + c.b }), { r: 0, g: 0, b: 0 });
  return { r: sum.r / all.length, g: sum.g / all.length, b: sum.b / all.length };
}

/** The lightest part of a canvas region (see lightestCell): white text must stay readable there too, not only on average. */
function lightestRegion(ctx: Context2D, x: number, y: number, w: number, h: number): RGB {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(ctx.canvas.width, Math.ceil(x + w));
  const y1 = Math.min(ctx.canvas.height, Math.ceil(y + h));
  if (x1 - x0 < 1 || y1 - y0 < 1) return averageRegion(ctx, x, y, w, h);
  return lightestCell(ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data, x1 - x0, y1 - y0);
}

/** Coloured copies kept per logo; a sheet with several colours asks for a few. */
const TINTS_PER_LOGO = 8;
const tintCache = new WeakMap<object, Map<string, CanvasLike>>();

const traitsCache = new WeakMap<object, LogoTraits>();

/** What a logo looks like, from the pixels of a small copy. */
export interface LogoTraits {
  /** Can take one colour and keep its shape. */
  oneColour: boolean;
  /** Its own colours read on the white plate of "Vollbild". */
  onWhite: boolean;
}

/**
 * A logo can take one colour when a tenth of it or more is see-through: a JPG or a PNG on a white or coloured ground
 * would become a plain block of colour, so it stays in its own colours. The same goes for a filled badge with writing in
 * another colour on it (a round KiTa logo, a name on a red plate): only its corners are see-through.
 */
export function logoTraits(data: ArrayLike<number>, w: number, h: number): LogoTraits {
  const light: number[] = [];
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3] < 200) continue;
    light.push(luminance({ r: data[i * 4], g: data[i * 4 + 1], b: data[i * 4 + 2] }));
    const x = i % w;
    const y = (i - x) / w;
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  const clear = w * h - light.length >= (w * h) / 10;
  if (!light.length) return { oneColour: clear, onWhite: false };
  const middle = [...light].sort((a, b) => a - b)[light.length >> 1];
  const stands = (l: number) => (Math.max(l, middle) + 0.05) / (Math.min(l, middle) + 0.05) >= 1.5;
  const badge = light.length >= (x1 - x0 + 1) * (y1 - y0 + 1) * 0.7 && light.filter(stands).length >= light.length * 0.03;
  return { oneColour: clear && !badge, onWhite: 1.05 / (middle + 0.05) >= 1.6 };
}

function traitsOf(img: DrawableImage): LogoTraits {
  const known = traitsCache.get(img);
  if (known) return known;
  const w = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const h = 'naturalHeight' in img ? img.naturalHeight : img.height;
  const s = Math.min(1, 64 / Math.max(w, h, 1));
  const cw = Math.max(1, Math.round(w * s));
  const ch = Math.max(1, Math.round(h * s));
  let traits: LogoTraits = { oneColour: false, onWhite: false };
  try {
    const c = createCanvas(cw, ch);
    const x = get2d(c);
    x.drawImage(img, 0, 0, cw, ch);
    traits = logoTraits(x.getImageData(0, 0, cw, ch).data, cw, ch);
  } catch {
    // Unreadable pixels: the logo stays in its own colours.
  }
  traitsCache.set(img, traits);
  return traits;
}

/** Whether a logo can take one colour (logoTraits), looked at once. */
export function hasClearBackground(img: DrawableImage): boolean {
  return traitsOf(img).oneColour;
}

/** The logo in one colour, keeping its shape (transparent PNG or SVG). */
export function tinted(img: DrawableImage, color: RGB): DrawableImage {
  const key = toCss(color);
  let byColor = tintCache.get(img);
  if (!byColor) tintCache.set(img, (byColor = new Map()));
  const hit = byColor.get(key);
  if (hit) {
    // Most recently used last, so the copy unused for longest goes first.
    byColor.delete(key);
    byColor.set(key, hit);
    return hit;
  }
  const w = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const h = 'naturalHeight' in img ? img.naturalHeight : img.height;
  const c = createCanvas(w, h);
  const x = get2d(c);
  x.drawImage(img, 0, 0, w, h);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = key;
  x.fillRect(0, 0, w, h);
  if (byColor.size >= TINTS_PER_LOGO) byColor.delete(byColor.keys().next().value!);
  byColor.set(key, c);
  return c;
}

/** Below this resolution a sticker is a preview; print colours the logo in full size, as it always did. */
const LOGO_PREVIEW_PX_PER_MM = 8;
/** The size each logo was last scaled down to: the same on every sticker of a preview. */
const smallLogos = new WeakMap<object, { width: number; height: number; image: CanvasLike }>();

/**
 * The logo in its box, in `ink` when it takes a colour. For a preview it is scaled down once and only then coloured:
 * scaling a wide logo anew for every sticker took a third of the time of a sheet (fable-web-2312b, T9).
 */
function drawLogo(ctx: Context2D, k: number, logo: DrawableImage, ink: RGB | undefined, x: number, y: number, w: number, h: number, align: { alignX: number; alignY: number }): void {
  const size = imageSize(logo);
  const r = fitContain(size.width, size.height, w, h, align.alignX, align.alignY);
  let img = logo;
  if (k < LOGO_PREVIEW_PX_PER_MM && r.width > 0 && r.height > 0 && size.width > r.width * 2) {
    const width = Math.round(r.width), height = Math.round(r.height);
    let small = smallLogos.get(logo);
    if (small?.width !== width || small.height !== height) smallLogos.set(logo, (small = { width, height, image: resizeImage(logo, width, height) }));
    img = small.image;
  }
  drawImageHQ(ctx, ink ? tinted(img, ink) : img, 0, 0, imageSize(img).width, imageSize(img).height, x + r.x, y + r.y, r.width, r.height);
}

/** The wordmark stands straight, like the TonUINO lettering (0.3 tried a tilt; the owner disliked it). */
const WORDMARK_TILT = 0;

/**
 * The wordmark ("TonUINO" or the family's own word) in the sticker's title
 * font, as large as its slot allows.
 */
function drawWordmark(ctx: Context2D, word: string, l: Slot, measure: Measure, ink: RGB, outline: RGB | undefined, X: (mm: number) => number, Y: (mm: number) => number, k: number, font: StickerFont) {
  const sin = Math.sin(WORDMARK_TILT);
  const cos = Math.cos(WORDMARK_TILT);
  // Height of the tilted word: letters (cap height 0.72, a little below the line) and the lean over its width.
  const extent = (size: number) => {
    const w = measure(word, size);
    const x0 = l.align === 'right' ? -w : l.align === 'center' ? -w / 2 : 0;
    const ys = [x0, x0 + w].flatMap((x) => [-0.74 * size, 0.1 * size].map((y) => x * sin + y * cos));
    return { min: Math.min(...ys), max: Math.max(...ys), w };
  };
  const fitted = fitMark(word, measure, { width: l.width * 0.98, height: l.height, maxSize: Math.min(l.height * 0.62, 5.6), minSize: 1.6 });
  if (fitted.lines.length > 1) {
    const { size, lines } = fitted;
    const h = size * MARK_TWO;
    const top = l.valign === 'top' ? l.y : l.valign === 'middle' ? l.y + (l.height - h) / 2 : l.y + l.height - h;
    ctx.save();
    ctx.font = wordmarkFont(size * k, font);
    ctx.textAlign = l.align === 'center' ? 'center' : l.align === 'right' ? 'right' : 'left';
    ctx.textBaseline = 'alphabetic';
    const x = X(l.align === 'right' ? l.x + l.width : l.align === 'center' ? l.x + l.width / 2 : l.x);
    const at = (i: number) => Y(top + size * (0.74 + i * MARK_LEAD));
    if (outline) {
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = size * 0.2 * k;
      ctx.strokeStyle = toCss(outline);
      lines.forEach((line, i) => ctx.strokeText(line, x, at(i)));
    }
    ctx.fillStyle = toCss(ink);
    lines.forEach((line, i) => ctx.fillText(line, x, at(i)));
    ctx.restore();
    return;
  }
  // Never louder than the number beside it: at most about half the row's height.
  let size = fitLine(word, measure, l.width * 0.98, Math.min(l.height * 0.62, 5.6), 1.6);
  for (let i = 0; i < 6; i++) {
    const e = extent(size);
    if (e.max - e.min <= l.height || size <= 1.6) break;
    size = Math.max(1.6, size * (l.height / (e.max - e.min)));
  }
  const e = extent(size);
  const ax = l.align === 'right' ? l.x + l.width : l.align === 'center' ? l.x + l.width / 2 : l.x;
  const ay = l.valign === 'top' ? l.y - e.min : l.valign === 'middle' ? l.y + l.height / 2 - (e.min + e.max) / 2 : l.y + l.height - e.max;
  ctx.save();
  ctx.translate(X(ax), Y(ay));
  ctx.rotate(WORDMARK_TILT);
  ctx.font = wordmarkFont(size * k, font);
  ctx.textAlign = l.align === 'center' ? 'center' : l.align === 'right' ? 'right' : 'left';
  ctx.textBaseline = 'alphabetic';
  if (outline) {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = size * 0.2 * k;
    ctx.strokeStyle = toCss(outline);
    ctx.strokeText(word, 0, 0);
  }
  ctx.fillStyle = toCss(ink);
  ctx.fillText(word, 0, 0);
  ctx.restore();
}

/** True when a picture placed at `d` leaves part of its box `box` uncovered. */
function leavesRoom(d: Box, box: Box): boolean {
  const e = 0.01;
  return d.x > box.x + e || d.y > box.y + e || d.x + d.width < box.x + box.width - e || d.y + d.height < box.y + box.height - e;
}

/**
 * The room beside a picture shown whole. Only a truly flat edge (night sky,
 * black, plain paper) runs on there, in its own colour; anything else
 * (clouds, a fence, grass, a gradient) is never stretched or smeared out:
 * that room gets the sticker's flat colour instead, so the whole cover
 * stands next to a plain colour panel (the safe form of the cover recipes,
 * src/core/covers). `src` is the part of the image drawn at `d` (mm); `box`
 * the area to fill around it; `panel` the colour for edges that are not flat, unless `ownEdge` (a Vollbild made
 * smaller by itself): then every edge runs on in its main colour, plain, so the cover keeps its own colours.
 */
function edgeFill(ctx: Context2D, img: DrawableImage, src: RectPx, d: Box, box: Box, X: (mm: number) => number, Y: (mm: number) => number, k: number, panel: RGB, ownEdge = false) {
  // How deep into the picture the edge is measured, as a share of it (as for the cover recipes).
  const depth = EDGE_STRIP;
  const fill = (sx: number, sy: number, sw: number, sh: number, to: Box, along: boolean) => {
    // Enough pixels to see stars, letters or a fence in the strip; no blur.
    const c = createCanvas(along ? 160 : 8, along ? 8 : 160);
    const g = get2d(c, { willReadFrequently: true });
    g.drawImage(img as CanvasImageSource, sx, sy, Math.max(1, sw), Math.max(1, sh), 0, 0, c.width, c.height);
    const edge = flatness(g.getImageData(0, 0, c.width, c.height), undefined, along);
    ctx.fillStyle = toCss(edge.flat || ownEdge ? edge.color : panel);
    ctx.fillRect(X(to.x), Y(to.y), to.width * k, to.height * k);
  };
  const dh = Math.max(1, src.height * depth);
  const dw = Math.max(1, src.width * depth);
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  // A hair under the picture, so no seam shows.
  const o = 0.05;
  if (d.y - box.y > 0.01) fill(src.x, src.y, src.width, dh, { x: box.x, y: box.y, width: box.width, height: d.y - box.y + o }, true);
  if (bottom - d.y - d.height > 0.01) fill(src.x, src.y + src.height - dh, src.width, dh, { x: box.x, y: d.y + d.height - o, width: box.width, height: bottom - d.y - d.height + o }, true);
  if (d.x - box.x > 0.01) fill(src.x, src.y, dw, src.height, { x: box.x, y: d.y, width: d.x - box.x + o, height: d.height }, false);
  if (right - d.x - d.width > 0.01) fill(src.x + src.width - dw, src.y, dw, src.height, { x: d.x + d.width - o, y: d.y, width: right - d.x - d.width + o, height: d.height }, false);
}

/** A cover edge counts as calm when this share of it is about its main colour (a logo in one corner is fine). */
const EDGE_CALM = 0.6;

/** The main colour of the cover's right edge, and how much of the edge is about that colour. */
function coverSide(img: DrawableImage, src: RectPx, bottom: boolean) {
  const probe = createCanvas(8, 160);
  const pg = get2d(probe, { willReadFrequently: true });
  if (bottom) {
    // The bottom strip turned a quarter, so it is read like the right one.
    const sh = Math.max(1, src.height * EDGE_STRIP);
    pg.translate(8, 0);
    pg.rotate(Math.PI / 2);
    pg.drawImage(img as CanvasImageSource, src.x, src.y + src.height - sh, src.width, sh, 0, 0, 160, 8);
    pg.setTransform(1, 0, 0, 1, 0, 0);
  } else {
    const sw = Math.max(1, src.width * EDGE_STRIP);
    pg.drawImage(img as CanvasImageSource, src.x + src.width - sw, src.y, sw, src.height, 0, 0, 8, 160);
  }
  const px = pg.getImageData(0, 0, 8, 160);
  const edge = flatness(px, undefined, false);
  // Its colour from the middle of the edge, not from the corners (a cool sky, not a warm corner).
  const color = flatness(px, { x: 0, y: 32, w: 8, h: 96 }, false).color;
  let near = 0;
  for (let i = 0; i < px.data.length; i += 4) {
    const d = Math.hypot(px.data[i] - edge.color.r, px.data[i + 1] - edge.color.g, px.data[i + 2] - edge.color.b);
    if (d <= 40) near++;
  }
  return { color, share: near / (px.data.length / 4) };
}

/**
 * The paper flap next to the cover of "Kassette" (Frank, 17.10.2026, TODO #88): one flat colour, like the
 * inlay of a real Hörspiel cassette ("immer einfarbig mit perfekt gewählten Farben"); which one, see
 * cassetteColors. Blurred, mirrored, stretched or repeated cover content beside it failed with Frank and
 * in two audits at print size; research: recherche/kassette-klappe-loesungen.md, kartenseite-forum-2.md.
 * `seam`: the line at the cover (width in mm); a calm coloured edge runs on without one.
 */
function drawFlap(field: RGB, seam: { width: number; color: RGB } | undefined, ctx: Context2D, edgeX: number, width: number, height: number, k: number) {
  const x0 = Math.floor(edgeX - 0.5);
  const w = width - x0;
  if (w <= 1) return;
  ctx.fillStyle = toCss(field);
  ctx.fillRect(x0, 0, w, height);
  if (seam) {
    ctx.fillStyle = toCss(seam.color);
    ctx.fillRect(x0, 0, Math.max(1, seam.width * k), height);
  }
}

/** The same field under the cover of an upright cassette sticker (Frank 17.10.2026: „warum so anders“), seam on top. */
function drawFoot(field: RGB, seam: { width: number; color: RGB } | undefined, ctx: Context2D, edgeY: number, width: number, height: number, k: number) {
  const y0 = Math.floor(edgeY - 0.5);
  const h = height - y0;
  if (h <= 1) return;
  ctx.fillStyle = toCss(field);
  ctx.fillRect(0, y0, width, h);
  if (seam) {
    ctx.fillStyle = toCss(seam.color);
    ctx.fillRect(0, y0, width, Math.max(1, seam.width * k));
  }
}

/**
 * The colours of the sticker's known work for "Kassette" around a real cover: none when a colour of its own
 * was chosen, and none when the work's fixed band does not suit this episode's cover (TODO #117: the pink of
 * "Bibi & Tina" next to a green cover); the cover's own colours then, as for a work nobody knows.
 */
function fittingWork(item: StickerItem, picture: PreparedPicture, calm: RGB | undefined): WorkColors | undefined {
  const w = item.color ? undefined : item.bandColor && item.work ? { ...item.work, band: '' } : item.work;
  if (!w?.band || !/^#[0-9a-f]{6}$/i.test(w.band)) return w;
  const fromCover = cassetteColors({ palette: picture.palette, calm }).band;
  return bandFitsCover(fromHex(w.band), picture.palette, fromCover) ? w : undefined;
}

/** True when white text would be the better choice on this colour (for previews of colour swatches). */
export function prefersLightText(c: RGB): boolean {
  return contrast(WHITE, c) >= contrast(BLACK, c);
}

/** Line height of the series in the head band. */
const HEAD_LINE_HEIGHT = 1.15;
/** The size the series is written in, mm: capitals 2.2 mm high. */
const HEAD_SIZE = 3.15;
/** Smallest name in the band before it is cut short, mm: as the smallest small line. */
const HEAD_MIN = 2.1;

/**
 * The series in the head band of a portrait cassette sticker: one line if it
 * fits, else "Bibi & Tina · 5", then a breath smaller, then smaller still or in two
 * lines, and only then the name cut short. The number of the episode always stays: it is what tells two
 * stickers of a series apart (with a title shown it stands on the flap, see tapeText).
 */
export function headLines(series: string, measure: Measure, head: Pick<Box, 'width' | 'height'>): { size: number; lines: string[] } {
  // One size on every sticker of a sheet: a long series is shortened, not shrunk (final audit 17.10.2026).
  const maxSize = Math.min(head.height * 0.5, HEAD_SIZE);
  // A little room: text does not shrink exactly in step with its size, and must not be cut off for a hair.
  const one = (text: string, size = maxSize) => (measure(text, size) <= head.width * 0.97 ? { size, lines: [text] } : undefined);
  const m = series.match(/^(.*?),\s*(?:Folge|Teil|Band|CD)\s+(\d+)$/);
  const short = m ? `${m[1]} · ${m[2]}` : undefined;
  // A breath smaller for a long name.
  const small = maxSize * 0.9;
  const fitted = one(series) ?? (short ? one(short) : undefined) ?? one(series, small) ?? (short ? one(short, small) : undefined);
  if (fitted) return fitted;
  // Rather than cut short ("Die Bremer Stadtmus…"): smaller still, or two lines where the band is high enough,
  // whichever comes out larger (Frank 20.12.2026).
  const min = Math.min(HEAD_MIN, small);
  const line = one(series, min) ?? (short ? one(short, min) : undefined);
  const text = line?.lines[0] ?? short ?? series;
  const single = line ? { size: fitLine(text, measure, head.width * 0.97, small, min), lines: [text] } : undefined;
  const two = fitText(short ?? series, measure, { maxWidth: head.width * 0.97, maxHeight: head.height, maxLines: 2, maxSize: small, minSize: min, lineHeight: HEAD_LINE_HEIGHT, wise: true });
  const double = !two.truncated && two.lines.length === 2 && two.size >= min - 1e-9 ? { size: two.size, lines: two.lines } : undefined;
  if (single && (!double || single.size >= double.size * 0.85)) return single;
  if (double) return double;
  if (!m) return { size: small, lines: [ellipsize(series, small, head.width, measure)] };
  const tail = ` · ${m[2]}`;
  return { size: small, lines: [ellipsize(m[1], small, head.width - measure(tail, small), measure) + tail] };
}

/** The flap's line of "Kassette" is written at least this large, mm (audit 20.10.2026: 2.1 mm read too faint). */
const ASIDE_MIN_MM = 2.4;
/** The logo's row at the foot of Kassette's flap starts this far above the logo, mm. */
const STRIP_PAD = 1.1;
/** The running-time box: text size, padding, gap to the strip, frame line and corner, mm. */
const BOX_TEXT = 2.3;
/** The kind over the title („HÖRSPIEL“), mm. */
const KIND_SIZE = 1.75;
/** A flap title smaller than this (mm) tries the narrow type. */
const BOX_PAD = 0.9;
const BOX_GAP = 1.4;
const BOX_LINE = 0.28;
const BOX_RADIUS = 0.7;

/**
 * The back side in the colours of the front of "Kassette" (Frank, 17.10.2026: „ähnliche Farben wie vorn“;
 * audit 20.10.2026): the flap's colour as paper, a dark one as a light tint of the spine (a dark back read
 * worse and costs ink), the number on a plate in the spine's colour, the writing in the flap's colour.
 */
export function backInk(item: StickerItem, picture: PreparedPicture): BackInk {
  const { width, height } = imageSize(picture.image);
  const edge = picture.generated ? undefined : coverSide(picture.image, { x: 0, y: 0, width, height }, false);
  const calm = edge && edge.share >= EDGE_CALM ? paperOf(edge.color) : undefined;
  const work = picture.generated ? (item.color ? undefined : item.work) : fittingWork(item, picture, calm);
  const own = !!item.color || !!work?.band;
  const t = picture.coverInk ? specialColors(picture.base, picture.coverInk) : picture.generated ? tapeColors(picture.base, work) : cassetteColors({ palette: picture.palette, calm, own: item.bandColor ? fromHex(item.bandColor) : own ? (item.color ? picture.base : vivid(picture.base)) : undefined, work });
  const light = luminance(t.field) > 0.6;
  // A dark front: a light tint of the spine on the warm paper of inlays, not a cold grey (final audit 20.10.2026).
  const paper = light ? t.field : mix(t.band, PAPER, 0.86);
  const text = ensureContrast(light ? t.onPaper : mix(t.band, BLACK, 0.35), paper, 7);
  // The track numbers stay readable on a yellow back too.
  const soft = ensureContrast(mix(text, paper, 0.35), paper, 4.5);
  return { paper: toCss(paper), plate: toCss(t.band), digits: toCss(t.onBand), text: toCss(text), soft: toCss(soft), rule: toCss(mix(t.band, paper, 0.6)) };
}

