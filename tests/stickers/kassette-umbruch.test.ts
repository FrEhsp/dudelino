/**
 * Line breaks on "Kassette" (Frank 20.12.2026: „zu viele Zeilenumbrüche, weniger und klügere“): fewer lines where
 * that costs little size, words that belong together stay together, a word is split only at a real seam and only
 * when it would come out very small else; the number of an episode is never lost.
 */
import { describe, expect, it } from 'vitest';
import { compoundPoints, fitText, type Measure } from '../../src/core/stickers/text';
import { stickerLayout, type StickerGeometry } from '../../src/core/stickers/layout';
import { tidyWording } from '../../src/core/stickers/wording';
import { flapLine } from '../../src/features/stickers/tape';
import { fitTitle, headLines, tapeText } from '../../src/features/stickers/render';
import type { StickerItem } from '../../src/features/stickers/content';

/** About as wide as the sticker's round font. */
const mono: Measure = (text, size) => [...text].length * 0.57 * size;
/** The flap of a sticker 83.8 × 50.8 mm. */
const flap = { maxWidth: 21, maxHeight: 24, maxLines: 4, maxSize: 4.2, minSize: 2.6, lineHeight: 1.08, hyphenGain: 1.15, compound: true };
const wise = (title: string, o = {}) => fitText(title, mono, { ...flap, wise: true, ...o });
const seams = (word: string) => {
  const p = compoundPoints(word);
  return [0, ...p].map((at, i) => word.slice(at, p[i])).join('-');
};

describe('fewer, wiser line breaks', () => {
  it('takes fewer lines where the type gets only a little smaller', () => {
    expect(fitText('Die Sendung mit der Maus', mono, flap).lines).toEqual(['Die', 'Sendung', 'mit der', 'Maus']);
    expect(wise('Die Sendung mit der Maus').lines).toEqual(['Die Sendung', 'mit der Maus']);
    expect(wise('Das Kochbuch des Magiers').lines).toEqual(['Das Kochbuch', 'des Magiers']);
    expect(wise('Wir Kinder aus Bullerbü').lines).toEqual(['Wir Kinder', 'aus Bullerbü']);
    expect(wise('Der Räuber Hotzenplotz').lines).toEqual(['Der Räuber', 'Hotzenplotz']);
  });
  it('keeps the largest size for a title that needs no more lines for it', () => {
    expect(wise('Momo')).toMatchObject({ lines: ['Momo'], size: 4.2 });
    expect(wise('Die Olchis fliegen zum Mond').size).toBeGreaterThan(3);
  });
  it('leaves no article or preposition alone on a line where it can', () => {
    for (const t of ['Die Sendung mit der Maus', 'Emil und die Detektive', 'Eine Freundin zum Anbeißen', 'Das doppelte Lottchen', 'Das Rennen nach Schloss Callan', 'Jim Knopf und die Wilde 13', 'Der Zauberer von Oz']) {
      for (const l of wise(t).lines) expect(l, t).not.toMatch(/^(der|die|das|des|eine|mit der|zum|und|und die|nach|von)$/i);
    }
  });
  it('holds together what belongs together', () => {
    const all = (t: string) => wise(t).lines.join('|');
    expect(all('Jim Knopf und die Wilde 13')).toMatch(/Wilde 13$/);
    expect(all('Weihnachtsmann & Co. KG')).toContain('& Co. KG');
    expect(all('Die Abenteuer von Dr. Brumm')).toContain('Dr. Brumm');
    expect(all('Das große Fest Folge 38')).toContain('Folge 38');
    expect(all('Das Geheimnis der drei ???')).not.toMatch(/\|\?\?\?/);
  });
  it('splits a word only when it would come out very small else', () => {
    expect(wise('Ronja Räubertochter').lines).toEqual(['Ronja', 'Räubertochter']);
    expect(wise('Das Laternenfest').lines.join(' ')).toBe('Das Laternenfest');
    expect(wise('Klassische Weihnachtslieder').lines).toEqual(['Klassische', 'Weihnachts-', 'lieder']);
    expect(wise('Die Weihnachtsmänner').lines.join('|')).toMatch(/Weihnachts-\|männer$/);
  });
  it('stays within the box and above the smallest size', () => {
    for (const t of ['Prinzessin Lillifee und das kleine Einhorn', 'Eine Geburtstagstorte für die Katze', 'Tiger und Bär, es weihnachtet sehr!', 'Hexe Lilli stellt die Schule auf den Kopf']) {
      const r = wise(t);
      expect(r.truncated, t).toBe(false);
      expect(r.size).toBeGreaterThanOrEqual(2.6 - 1e-9);
      expect(r.height).toBeLessThanOrEqual(flap.maxHeight + 1e-9);
      for (const l of r.lines) expect(mono(l, r.size)).toBeLessThanOrEqual(flap.maxWidth * 1.001);
      expect(r.lines.join(' ').replace(/- /g, '')).toBe(t.replace(/- /g, ''));
    }
  });
  it('is on for every title slot of Kassette and for no other style', () => {
    for (const [w, h] of [[83.8, 50.8], [50.8, 83.8], [63.5, 38.1], [99, 67.7]]) {
      const g: StickerGeometry = { widthMm: w, heightMm: h, bleedMm: 1.5, safeMm: 2.5, shape: 'rect' };
      for (const spine of [true, false]) expect(stickerLayout(g, { style: 'tape', title: true, badge: true, logo: true, spine }).text?.wise).toBe(true);
      for (const style of ['blur', 'full'] as const) expect(stickerLayout(g, { style, title: true, badge: true, logo: true }).text?.wise).toBeUndefined();
    }
  });
  it('gives a long title more lines rather than cutting it short', () => {
    const r = fitTitle({ x: 0, y: 0, width: 14.5, height: 20, align: 'left', valign: 'top', maxLines: 4, cap: 4.2, hyphenGain: 1.15, wise: true }, { title: 'Der kleine Drache Kokosnuss und die Wetterhexe' }, mono, mono);
    expect(r.title.truncated).toBe(false);
  });
});

describe('seams of long words', () => {
  it.each([
    ['Weihnachtsmänner', 'Weihnachts-männer'],
    ['Weihnachtsbäckerei', 'Weihnachts-bäckerei'],
    ['Weihnachtsfeier', 'Weihnachts-feier'],
    ['Weihnachtslieder', 'Weihnachts-lieder'],
    ['Weihnachten', 'Weihnachten'],
    ['Geburtstagstorte', 'Geburtstags-torte'],
    ['Räubertochter', 'Räuber-tochter'],
    ['Räuberbande', 'Räuber-bande'],
    ['Regenbogenfisch', 'Regenbogen-fisch'],
    ['Kindergartenlieder', 'Kindergarten-lieder'],
    ['Schneewittchen', 'Schnee-wittchen'],
    ['Stadtmusikanten', 'Stadt-musikanten'],
    ['Holland', 'Holland'],
  ])('%s', (word, cut) => expect(seams(word)).toBe(cut));

  it('Klassisch and Vollbild split the same words as before, only at the better seam', () => {
    const o = { maxWidth: 18.5, maxHeight: 24, maxLines: 3, maxSize: 4.2, minSize: 2.6, lineHeight: 1.08, hyphenGain: 1.6, compound: true };
    expect(fitText('Die Weihnachtsmänner', mono, o).lines).toEqual(['Die', 'Weihnachts-', 'männer']);
    // No seam was known in this word before: it is not split there now either.
    expect(fitText('Geburtstagskuchen', mono, { ...o, maxWidth: 24 }).lines.join('')).not.toContain('Geburtstags-');
  });
});

describe('a full stop that ends nothing', () => {
  it('keeps shortened words and ordinals in one piece', () => {
    expect(tidyWording('Weihnachtsmann & Co. KG - Titelsong - TOGGO')).toMatchObject({ title: 'Titelsong – TOGGO', work: 'Weihnachtsmann & Co. KG' });
    expect(tidyWording('Dr. Brumm fährt Zug', 'Daniel Napp').title).toBe('Dr. Brumm fährt Zug');
    expect(tidyWording('St. Martin und die Laterne').title).toBe('St. Martin und die Laterne');
    expect(tidyWording('Prof. Kugel und Nr. 5').title).toBe('Prof. Kugel und Nr. 5');
    expect(tidyWording('Tiere, z. B. Hunde').title).toBe('Tiere, z. B. Hunde');
    expect(tidyWording('Die kleine Eule singt und tanzt. Das 2. Liederalbum')).toMatchObject({ title: 'Das 2. Liederalbum', work: 'Die kleine Eule singt und tanzt' });
    expect(tidyWording('Entlein in der großen Stadt (feat. Elena Becker)').title).toBe('Entlein in der großen Stadt');
  });
  it('still ends a piece at a real full stop', () => {
    expect(tidyWording('Mio, mein Mio. Hörspielklassiker').title).toBe('Mio, mein Mio');
    expect(tidyWording('Mein Lotta-Leben. Da lachen ja die Hunde')).toMatchObject({ title: 'Da lachen ja die Hunde', work: 'Mein Lotta-Leben' });
    expect(tidyWording('Conni & Co. Das Hörspiel').title).toBe('Conni & Co.');
  });
  it('a station’s own play names the work, not the station', () => {
    expect(tidyWording('Die kleine Hexe - Das WDR-Hörspiel', 'Otfried Preußler').title).toBe('Die kleine Hexe');
  });
});

describe('the number of the episode', () => {
  it('is remembered as the title wrote it', () => {
    expect(tidyWording('Bibi Blocksberg, Folge 38: Die Weihnachtsmänner')).toMatchObject({ title: 'Die Weihnachtsmänner', episodeText: 'Folge 38' });
    expect(tidyWording('Die Schule der magischen Tiere, Teil 5: Top oder Flop!').episodeText).toBe('Teil 5');
    expect(tidyWording('Folge 136: Im verhexten Winterwald').episodeText).toBe('Folge 136');
    expect(tidyWording('Heidi - Folge 1 & 2').episodeText).toBe('Folge 1 & 2');
    // The counter of a file is none.
    expect(tidyWording('001/stellt die Schule auf den Kopf', 'Hexe Lilli').episodeText).toBeUndefined();
  });
  it('stands in the small line without a series, and only once with one', () => {
    const length = { tracks: 27, durationSec: 43 * 60, story: true };
    const plain = (s?: string) => s?.replace(/\u00a0/g, ' ');
    expect(plain(flapLine({ episode: 'Folge 38', length }, false))).toBe('Folge 38 · 43 Min.');
    expect(plain(flapLine({ episode: 'Teil 5' }, false))).toBe('Teil 5');
    expect(plain(tapeText({ series: 'Bibi Blocksberg, Folge 38', length } as StickerItem).meta)).toBe('Folge 38 · 43 Min.');
  });
});

describe('the head band', () => {
  const g: StickerGeometry = { widthMm: 50.8, heightMm: 83.8, bleedMm: 1.5, safeMm: 2.5, shape: 'rect' };
  const head = stickerLayout(g, { style: 'tape', title: true, badge: true, logo: true }).tape!.head!;
  it('takes two lines before it cuts a name short', () => {
    for (const name of ['Die Sendung mit der Maus', 'Thomas & seine Freunde', 'Die Bremer Stadtmusikanten', 'Das magische Baumhaus']) {
      const r = headLines(name, mono, head);
      expect(r.lines.join(' ')).toBe(name);
      expect(r.size).toBeGreaterThanOrEqual(2.1);
      expect(r.lines.length * r.size * 1.15).toBeLessThanOrEqual(head.height + 1e-9);
      for (const l of r.lines) expect(mono(l, r.size)).toBeLessThanOrEqual(head.width);
    }
  });
});
