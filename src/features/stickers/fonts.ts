/**
 * Fonts for sticker text. They ship with the app (SIL Open Font License), so
 * stickers look the same on every computer and work offline. Each font is
 * loaded on first use and registered for canvas and CSS alike.
 */
import fredokaText from '@expo-google-fonts/fredoka/500Medium/Fredoka_500Medium.ttf?url';
import figtreeTitle from '@expo-google-fonts/figtree/800ExtraBold/Figtree_800ExtraBold.ttf?url';
import figtreeText from '@expo-google-fonts/figtree/600SemiBold/Figtree_600SemiBold.ttf?url';
import bitterTitle from '@expo-google-fonts/bitter/800ExtraBold/Bitter_800ExtraBold.ttf?url';
import bitterText from '@expo-google-fonts/bitter/500Medium/Bitter_500Medium.ttf?url';
import patrickHand from '@expo-google-fonts/patrick-hand/400Regular/PatrickHand_400Regular.ttf?url';
import nunitoTitle from '@expo-google-fonts/nunito/900Black/Nunito_900Black.ttf?url';
import nunitoText from '@expo-google-fonts/nunito/700Bold/Nunito_700Bold.ttf?url';
import anton from '../../assets/fonts/anton-latin.woff2?url';
import lilitaOne from '../../assets/fonts/lilita-one-latin.woff2?url';
import caprasimo from '../../assets/fonts/caprasimo-latin.woff2?url';
import type { Measure } from '../../core/stickers/text';
import type { Context2D } from '../../core/stickers/image';
import { MM_PER_INCH } from '../../core/stickers/templates';

export type FontId = 'round' | 'detective' | 'comic' | 'storybook' | 'clear' | 'book' | 'hand';

interface Face {
  family: string;
  weight: number;
  url: string;
}

export interface StickerFont {
  id: FontId;
  name: string;
  title: Face;
  text: Face;
  /** Letter spacing for the wordmark logo, in em. */
  tracking: number;
}

/**
 * Chosen after the type on children's audio plays: always bold and with
 * presence, never thin. "Rund" for the round, friendly series, "Detektiv"
 * narrow and black as on detective series, "Comic" for the loud poster
 * look, "Bilderbuch" round and fat with serifs like old picture books, retro
 * cassettes and many audiobook covers (Cooper Black); then plainer ones and
 * a hand-written one.
 */
export const STICKER_FONTS: readonly StickerFont[] = [
  { id: 'round', name: 'Rund', title: { family: 'TS Nunito', weight: 900, url: nunitoTitle }, text: { family: 'TS Nunito', weight: 700, url: nunitoText }, tracking: 0.01 },
  { id: 'detective', name: 'Detektiv', title: { family: 'TS Anton', weight: 400, url: anton }, text: { family: 'TS Figtree', weight: 600, url: figtreeText }, tracking: 0.03 },
  { id: 'comic', name: 'Comic', title: { family: 'TS Lilita One', weight: 400, url: lilitaOne }, text: { family: 'TS Fredoka', weight: 500, url: fredokaText }, tracking: 0.01 },
  { id: 'storybook', name: 'Bilderbuch', title: { family: 'TS Caprasimo', weight: 400, url: caprasimo }, text: { family: 'TS Bitter', weight: 500, url: bitterText }, tracking: 0 },
  { id: 'clear', name: 'Klar', title: { family: 'TS Figtree', weight: 800, url: figtreeTitle }, text: { family: 'TS Figtree', weight: 600, url: figtreeText }, tracking: 0 },
  { id: 'book', name: 'Buch', title: { family: 'TS Bitter', weight: 800, url: bitterTitle }, text: { family: 'TS Bitter', weight: 500, url: bitterText }, tracking: 0 },
  { id: 'hand', name: 'Handschrift', title: { family: 'TS Patrick Hand', weight: 400, url: patrickHand }, text: { family: 'TS Patrick Hand', weight: 400, url: patrickHand }, tracking: 0.02 },
];

/**
 * The fonts offered to choose: "Rund" as the default, "Detektiv" narrow
 * for long titles, "Buch" with serifs. Comic and Klar looked almost like Rund, Handschrift was too thin in the turned
 * band, Bilderbuch doubled Buch; nobody had a reason to choose them. Known series keep their own type.
 */
export const FONT_CHOICES: readonly StickerFont[] = STICKER_FONTS.filter((f) => f.id === 'round' || f.id === 'detective' || f.id === 'book');

export function stickerFont(id: FontId): StickerFont {
  return STICKER_FONTS.find((f) => f.id === id) ?? STICKER_FONTS[0];
}

/** CSS font shorthand for canvas, e.g. "600 42.5px 'TS Fredoka'". */
export function fontCss(face: Face, sizePx: number): string {
  return `${face.weight} ${sizePx.toFixed(2)}px '${face.family}', sans-serif`;
}

/**
 * The wordmark on stickers: written straight in the sticker's own title font; the
 * bold title fonts come close to the real TonUINO lettering.
 */
export function wordmarkFont(sizePx: number, font: StickerFont): string {
  return fontCss(font.title, sizePx);
}

/** The density sheets are printed in (600 dpi): text is measured there (textMeasure). */
export const SHEET_DPI = 600;
export const TEXT_PX_PER_MM = SHEET_DPI / MM_PER_INCH;

/**
 * Widths of text in mm, always measured as large as it is printed (`pxPerMm`), whatever canvas it is drawn on: canvases
 * round letters to whole pixels, so at the few pixels of a preview a line came out wider or narrower, and titles broke
 * into other lines than in the PDF. `css`: the font at a size in pixels. Afterwards the context holds
 * the font as it is drawn (`k`): much of the drawing code measures last and then writes.
 */
export function textMeasure(ctx: Pick<Context2D, 'font' | 'measureText'>, css: (sizePx: number) => string, k: number, pxPerMm = TEXT_PX_PER_MM): Measure {
  return (str, size) => {
    ctx.font = css(size * pxPerMm);
    const { width } = ctx.measureText(str);
    if (k !== pxPerMm) ctx.font = css(size * k);
    return width / pxPerMm;
  };
}

const loading = new Map<string, Promise<void>>();

/** The page's fonts, or a worker's own. */
const fontSet = (): FontFaceSet | undefined => (typeof document !== 'undefined' ? document.fonts : (globalThis as { fonts?: FontFaceSet }).fonts);

/** Rejects when the file does not load. */
function needFace(face: Face): Promise<void> {
  const key = `${face.family}:${face.weight}`;
  let p = loading.get(key);
  if (!p) {
    p = (async () => {
      const ff = new FontFace(face.family, `url(${face.url})`, { weight: String(face.weight), style: 'normal' });
      fontSet()!.add(await ff.load());
    })();
    loading.set(key, p);
    p.catch(() => loading.delete(key));
  }
  return p;
}

function loadFace(face: Face): Promise<void> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return Promise.resolve();
  // Without the file the text falls back to the system font; the sticker still works.
  return needFace(face).catch(() => undefined);
}

/** Both faces of a font, for a worker drawing print files: rejects when one is not usable there. */
export async function requireStickerFont(id: FontId): Promise<void> {
  const f = stickerFont(id);
  await Promise.all([needFace(f.title), needFace(f.text)]);
}

/** Loads both faces of a font; resolves (never rejects) once they are usable or failed. */
export async function loadStickerFont(id: FontId): Promise<StickerFont> {
  const f = stickerFont(id);
  await Promise.all([loadFace(f.title), loadFace(f.text)]);
  return f;
}

/** Loads the title faces of all fonts, for the font picker. */
export function loadAllTitleFaces(): Promise<void> {
  return Promise.all(STICKER_FONTS.map((f) => loadFace(f.title))).then(() => undefined);
}
