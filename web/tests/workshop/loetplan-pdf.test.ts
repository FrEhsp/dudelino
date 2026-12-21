/**
 * The Lötplan as a PDF for the Android app (loetplanPdf.ts): the picture
 * stands on its own as an SVG document, on white paper, whatever theme the
 * app shows. The PDF itself is checked in the browser
 * (tests/e2e/android-app.mjs, "Drucken" goes to the phone's print service).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_WAHL, EXTRAS, type LoetplanWahl } from '../../src/features/workshop/loetplan';
import { bild } from '../../src/features/workshop/loetplanBild';
import { loetplanPdfName, loetplanSvg } from '../../src/features/workshop/loetplanPdf';

const WAHLEN: LoetplanWahl[] = [
  { ...DEFAULT_WAHL, platine: 'classic', tasten: 5, extras: ['ledtasten', 'dauerled'] },
  { ...DEFAULT_WAHL, platine: 'aio', extras: [] },
  { ...DEFAULT_WAHL, platine: 'aioplus', extras: EXTRAS.filter((id) => id !== 'poti' && id !== 'pololu') },
];

describe('Lötplan PDF', () => {
  it('draws the picture as a standalone SVG on white paper', () => {
    for (const w of WAHLEN) {
      const b = bild(w)!;
      const svg = loetplanSvg(b);
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
      expect(svg.endsWith('</svg>')).toBe(true);
      // No colour from the page: a picture drawn from an SVG never sees the app's CSS variables.
      expect(svg).not.toContain('var(--');
      expect(svg).toContain('<style>');
      expect((svg.match(/<g[\s>]/g) ?? []).length).toBe((svg.match(/<\/g>/g) ?? []).length);
      // Every wire in full colour, none faded as in a step.
      expect(svg).not.toContain('lp-blass');
    }
  });

  it('names the file after the board', () => {
    expect(WAHLEN.map((w) => loetplanPdfName(bild(w)!))).toEqual(['Loetplan-Classic.pdf', 'Loetplan-AiO.pdf', 'Loetplan-AiO-plus.pdf']);
  });
});
