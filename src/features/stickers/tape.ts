/**
 * The style "Kassette": a sticker built like the inlay of a children's
 * cassette. A band in the work's colour carries the series and the number
 * (the head of a portrait sticker, the spine of a landscape one), thin white
 * lines part it from the original cover, and the title sits in a field of the
 * band's colour or on a paper flap. The number sits on a light rounded plate
 * as on Vollbild, in the colours of the work (src/core/stickers/works.ts) or,
 * for a work the app does not know, in colours taken from the cover. Only
 * drawing code; the places come from the layout (TapeParts).
 */
import type { Box, TapeParts } from '../../core/stickers/layout';
import { BLACK, bestTextColor, colorDistance, colourfulness, contrast, coverAccents, coverColor, ensureContrast, fromHex, luminance, mix, oklabToRgb, rgbToOklab, toCss, WHITE, type Palette, type RGB } from '../../core/stickers/color';
import type { WorkColors } from '../../core/stickers/works';
import type { Context2D } from '../../core/stickers/image';

/** "Folge 50", episode of a series written as "Bibi & Tina, Folge 50" (folderSeries). */
export function splitEpisode(series: string): { name: string; episode?: string } {
  const m = series.match(/^(.*?),\s*Folge\s+(\d+)$/);
  return m ? { name: m[1], episode: m[2] } : { name: series };
}

/** A running time as on a cassette: "52 Min.", from an hour on "1 Std. 5 Min." (Frank 13.11.: easier than "65 Min."). */
export function runningTime(sec: number): string {
  const min = Math.max(1, Math.round(sec / 60));
  if (min < 60) return `${min} Min.`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} Std. ${m} Min.` : `${h} Std.`;
}

/**
 * The flap's small line under the title: the episode (when the spine does
 * not say it), else the number of songs (not for a story, whose tracks are
 * parts), and the running time. Empty when nothing is known.
 */
export function flapParts(o: { series?: string; episode?: string; length?: { tracks: number; durationSec?: number; story: boolean } }, withEpisode: boolean): string[] {
  const number = withEpisode && o.series ? splitEpisode(o.series).episode : undefined;
  const episode = number ? `Folge ${number}` : o.episode;
  const l = o.length;
  // Beside an episode the songs are not counted: "Folge 8 · 46 Min." fits the flap in one line.
  const songs = l && !l.story && !episode && l.tracks > 1 ? `${l.tracks} Titel` : undefined;
  return [episode, songs, l?.durationSec ? runningTime(l.durationSec) : undefined].filter((x): x is string => !!x);
}

/** The parts in one line; a part never breaks ("16 Titel"), a line break comes after a dot (tokenize). */
export function flapLine(o: Parameters<typeof flapParts>[0], withEpisode: boolean): string | undefined {
  const parts = flapParts(o, withEpisode).map((p) => p.replace(/ /g, '\u00a0'));
  return parts.length ? parts.join(' · ') : undefined;
}

const SEPARATOR_END = /[-–—:,|/·]$/u;
const SEPARATOR_START = /^\s*[-–—:,|/·]+\s*/u;
/** "Folge 61", "Nr. 3", "Teil 2", or a bare number followed by a separator ("12 - "). */
const EPISODE_START = /^\s*(?:(?:Folge|Nr\.?|Teil)\s*\d+\b|\d+\s*(?=[-–—:,|/·]))\s*/iu;

/** Folds a name for comparing: lower case, "&" as "und", "ß" as "ss", no punctuation, single spaces. */
function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, ' und ')
    .replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N}?!]+/gu, ' ')
    .trim();
}

/**
 * The title for the flap of "Kassette" without the series it starts with, when the spine says that
 * series already (TODO #117, #127: „Bibi und Tina, Folge 61 Bibi und Tina retten die Biber“, „Benjamin
 * Blümchen - Geburtstag im Zoo - …“ from file names). Also takes off "Folge 61" right after the name.
 * The title stays as it is when nothing would be left of it, or when the name is part of the episode's
 * own title with no separator after it ("Bibi und Tina retten die Biber" keeps its "Bibi und Tina").
 */
export function withoutSeries(title: string, names: readonly (string | undefined)[]): string {
  const t = title.trim();
  for (const raw of names) {
    const name = raw?.trim();
    if (!name) continue;
    const want = fold(name);
    if (!want) continue;
    // Find the shortest beginning of the title that reads as the name (any spelling of "&", case, punctuation).
    const words = t.split(/\s+/);
    for (let n = 1; n <= words.length; n++) {
      const head = words.slice(0, n).join(' ');
      const folded = fold(head);
      if (folded.length > want.length) break;
      if (folded !== want) continue;
      let rest = t.slice(head.length);
      // The name must end at a separator ("-", ":", ",", "|", "–") or before "Folge 12"; else it is part of the title.
      const ends = SEPARATOR_END.test(head) || SEPARATOR_START.test(rest) || EPISODE_START.test(rest);
      if (!ends) break;
      rest = rest.replace(SEPARATOR_START, '').replace(EPISODE_START, '').replace(SEPARATOR_START, '').trim();
      if (rest.length >= 3) return rest;
      break;
    }
  }
  return t;
}

/** Warm off-white of inlay paper. */
export const PAPER: RGB = fromHex('#fbf6ea');

/** Title and logo on the field beside the cover: clearly above 4.5:1, for small type on matt paper. */
const TITLE_CONTRAST = 5.5;

/** Digits on the plate stay at least this readable (WCAG, as large text). */
const PLATE_DIGITS_CONTRAST = 3;

export interface TapeColors {
  band: RGB;
  /** Text and logo on the band and the title field. */
  onBand: RGB;
  /** Title and wordmark on the paper flap. */
  onPaper: RGB;
  /** The number plate and its digits. */
  plate: RGB;
  digits: RGB;
  /** The flap beside the cover, and the room above and below a cover shown whole. */
  field: RGB;
}

/** "Kassette" of a special card: its cover's colour runs on beside it, a darker spine, everything written as on the cover. */
export function specialColors(ground: RGB, ink: RGB): TapeColors {
  const band = mix(ground, BLACK, 0.28);
  return { band, onBand: ensureContrast(ink, band, 4.5), onPaper: ink, plate: WHITE, digits: band, field: ground };
}

/**
 * The colours of a cassette sticker. `base` is the band's colour (the one
 * chosen for the sticker, the work's, or the cover's); `work` gives the
 * plate and its digits of a known work, else they follow the band.
 */
export function tapeColors(base: RGB, work?: Pick<WorkColors, 'plate' | 'digits'>): TapeColors {
  // A nearly white colour would vanish next to the white lines: the band keeps some strength. A light
  // colour (a yellow ground) stays as it is: it is the cover's own.
  let band = luminance(base) > 0.85 ? mix(base, BLACK, 0.15) : base;
  // White writing a little short of 4.5:1 (an orange): the band a touch darker, rather than dark writing.
  // Not for orange to yellow: darkened they turn brown; they keep dark writing instead (Fable 17.11.2026).
  const warm = (() => { const o = rgbToOklab(band); const h = ((Math.atan2(o.b, o.a) * 180) / Math.PI + 360) % 360; return h >= 30 && h <= 110 && Math.hypot(o.a, o.b) >= 0.09; })();
  for (let i = 0; i < 6 && !warm && contrast(WHITE, band) >= 2.8 && contrast(WHITE, band) < 4.5; i++) band = mix(band, BLACK, 0.04);
  const own = work ? safeHex(work.plate) : undefined;
  // Cool white with a breath of the band: a warm white turned greenish grey beside a blue (audit 17.10.2026).
  const plate = own ?? mix(WHITE, band, 0.06);
  const digits = ensureContrast((own && safeHex(work!.digits)) || band, plate, own ? PLATE_DIGITS_CONTRAST : 4.5);
  return { band, onBand: bestTextColor(band), onPaper: ensureContrast(mix(band, BLACK, 0.25), PAPER, 6), plate, digits, field: band };
}

/**
 * The colours of a cassette sticker around a real cover (Frank, 17.10.2026: „Könnte man dieses leichte Pink
 * nicht rechts weiterlaufen lassen?“; final audit the same day), like the artwork colours of music apps: a
 * ground and an accent from the cover, at most those two, one writing colour and white.
 * - Field: a calm cover edge runs on in its colour (`calm`, already made paper-like); else a light tint of
 *   the accent (a fifth of it in white), and on a dark cover the dark accent itself.
 * - Spine: the accent; next to a field of nearly the same colour (a yellow ground) the cover's next accent,
 *   e.g. the pink of its title, so the spine still reads as a spine.
 * - Title and logo on the field: the spine's colour, darkened until it reads at 2 mm on matt labels from a
 *   home printer (5.5:1, a margin over 4.5:1); on a dark field the
 *   cover's lightest colour or white.
 * `own`: a colour chosen for the sticker or a known work's band, which keeps the spine.
 */
export function cassetteColors(o: { palette: Palette; calm?: RGB; own?: RGB; work?: Pick<WorkColors, 'plate' | 'digits'>; avoid?: readonly number[] }): TapeColors {
  // A band of its own colour: strong enough and not the middle mud of a desaturated cover (Fable audit 17.11.2026).
  // The cover's main hue family before a small loud accent (Einhorn: blue night, not the red mane; Fable 17.11.2026).
  const cc = coverColor(o.palette), fam = familyLead(o.palette);
  const main = o.own ?? strongBand(fam && fam.share >= 1.5 * familyShare(cc, o.palette) ? fam.color : cc, o.palette);
  // The label is always paper, light as on every real tape and CD, also beside a dark cover: dark fields beside
  // the cover read as generated (Frank 17.11.2026: „nach echten CDs und Kassetten“; Fable 17.11.: 09, 19, 22, 23, 35).
  // A light, calm cover edge runs on as it is.
  const clear = o.calm && fieldL(o.calm) >= FIELD_LIGHT ? o.calm : undefined;
  let field = clear ?? paleField(main);
  const calm = clear;
  let spine = main;
  // Beside a coloured ground the spine takes the cover's strongest other colour, not a soft one (skin).
  const loud = calm && colourfulness(calm) >= 0.06 && colourfulness(spine) < 0.13;
  if (!o.own && calm && luminance(field) >= 0.1 && (loud || colorDistance(spine, field) < 0.2)) {
    const other = coverAccents(o.palette).find((c) => colorDistance(c, field) >= 0.2 && (!loud || colourfulness(c) >= 0.13));
    spine = other ?? (colorDistance(spine, field) < 0.2 ? mix(field, BLACK, 0.4) : spine);
  }
  // A spine darkened from a pale edge turns mud (beige to brown, yellow to mustard): the cover's next real colour instead.
  if (!o.own && isMud(spine)) {
    const better = strongBand(spine, o.palette, field);
    if (!isMud(better) && colorDistance(better, field) >= 0.2) spine = better;
  }
  // Set balance (Fable 17.11.2026): the neighbours' colour families give way to the cover's next real colour.
  if (!o.own && o.avoid?.length) spine = besideNeighbours(spine, o.palette, o.avoid, field);
  if (!o.own) spine = vivid(spine);
  // A grey band beside a tinted field looks dull: the field is then plain paper (Fable 17.11.2026).
  if (!clear && colourfulness(spine) < 0.045 && fieldL(field) > 0.6) field = WHITE;
  // A cover that is one strong colour gets a label in that colour, as modern CDs do (Jim Knopf red, Karlsson blue;
  // Frank 17.11.2026: „wär da nicht teilweise auch ne Farbe sinnvoll“); the spine a shade darker beside it.
  // Label and spine of one colour family, as a CD is printed in one colour: a series band of its own sets it.
  // A coloured, calm cover edge runs on as the label (the pink ground of a Bibi cover): one piece with the cover.
  let solid = clear && colourfulness(clear) >= 0.03 ? undefined : solidColour(o.palette);
  let ownGrey = false;
  if (solid && o.own) {
    const a = bandHue(o.own), f = bandHue(solid);
    if (a !== undefined && (f === undefined || hueGap(a, f) > FAMILY_HUE)) solid = vivid(o.own);
    // A black or grey series band beside a coloured label looked pieced together (Fable 17.11.2026): the label's shade.
    ownGrey = a === undefined && f !== undefined;
  }
  // No main colour, but a clear spine: the label in the spine's colour too, never cream beside it (Fable 17.11.2026).
  if (!solid && !clear && !(o.own && bandHue(o.own) === undefined) && colourfulness(vivid(spine)) >= 0.08 && o.palette.swatches.length >= 3 && !coverIsDark(o.palette)) {
    // A calm, muted cover (sage and silver, no clear colour anywhere) keeps its own tone, only deeper, as a real
    // audiobook prints it; lifting it to a loud colour looked foreign (Frank 18.11.2026: „Die unendliche Geschichte“).
    solid = o.calm && !o.own && mutedCover(o.palette) ? mutedTone(o.calm) : vivid(spine);
  }
  // A dark cover gets a dark label in its own deep tone, as a night-blue or black CD (Fable 17.11.2026: cream
  // beside Hui Buh and Peter und der Wolf looked foreign); the spine its clear colour, or a lighter shade.
  // Not when the cover has a strong colour of its own over a fifth of it (Pinocchio red, Robin Hood green).
  const strong = solid && colourfulness(solid) >= 0.12 && familyShare(solid, o.palette) >= 0.2;
  const deep = !o.own && !strong && coverIsDark(o.palette) ? darkLabel(o.palette) : undefined;
  if (deep) {
    field = deep;
    const toned = colourfulness(deep) >= 0.03;
    // The spine the darker part, as on real tapes (Frank 17.11.2026: „Sollte das dunkle Blau nicht links sein“).
    spine = toned ? withL(rgbToOklab(deep), 0.17) : (solid ?? vivid(main));
    if (!toned && colourfulness(spine) < 0.045) spine = withL(rgbToOklab(spine), 0.55);
    solid = undefined;
  }
  if (solid && !o.own && lightCover(o.palette)) {
    const f = rgbToOklab(solid), C = Math.hypot(f.a, f.b), k = Math.min(1, 0.075 / Math.max(C, 0.001));
    solid = oklabToRgb({ L: 0.89, a: f.a * k, b: f.b * k });
  }
  if (solid) {
    field = solid;
    // A middle blue, petrol or violet takes white writing a shade deeper, as printed labels do, rather than black
    // on a dull ground (Fable 17.11.2026: „Schwarz auf Petrol matt“).
    const o2 = rgbToOklab(field);
    const hue = ((Math.atan2(o2.b, o2.a) * 180) / Math.PI + 360) % 360;
    if (hue > 120 && hue < 330 && contrast(WHITE, field) >= 1.8) for (let i = 0; i < 10 && contrast(WHITE, field) < 3.2; i++) field = mix(field, BLACK, 0.05);
    // The spine a shade darker than the label, also beside a deep one (Frank 17.11.2026: the dark part left).
    if (!o.own || ownGrey || colorDistance(spine, field) < 0.12) {
      const f = rgbToOklab(field);
      spine = withL(f, f.L >= 0.5 ? Math.max(0.3, f.L - 0.14) : Math.max(0.15, f.L - 0.1));
    }
  }
  const t = tapeColors(spine, o.work);
  const light = o.palette.light;
  // On a coloured label white writing as on a printed CD, wherever it reads (Fable: dark green on green hardly did).
  const whiteOn = solid ? contrast(WHITE, field) >= 3 : contrast(WHITE, field) >= contrast(BLACK, field);
  const onPaper = whiteOn
    ? (contrast(light, field) >= TITLE_CONTRAST ? { ...light } : { ...WHITE })
    : solid
      ? ensureContrast(withL(rgbToOklab(field), 0.25), field, TITLE_CONTRAST)
      : ensureContrast(t.band, field, TITLE_CONTRAST);
  return { ...t, onPaper, field };
}

/** A band colour needs this much colour (OKLab chroma) when the cover has it on a twentieth of its area or more… */
const BAND_MIN_CHROMA = 0.09;
const BAND_MIN_SHARE = 0.03;
/** …and stays in this lightness, for white writing; a light yellow is the one band with dark writing. */
const BAND_L: readonly [number, number] = [0.35, 0.6];
/** Lightest band for orange to yellow (OKLab L). */
const BAND_L_WARM = 0.72;
const hueDeg = (c: { a: number; b: number }) => ((Math.atan2(c.b, c.a) * 180) / Math.PI + 360) % 360;
const isYellow = (c: RGB) => {
  const o = rgbToOklab(c);
  const h = hueDeg(o);
  return h >= 80 && h <= 110 && Math.hypot(o.a, o.b) >= 0.09;
};

/** Olive and khaki: a dull yellow-green that reads as mud on a band (Fable 17.11.2026: Ostwind). */
function isMud(c: RGB): boolean {
  const o = rgbToOklab(c);
  const h = hueDeg(o);
  const C = Math.hypot(o.a, o.b);
  // Olive and khaki; mustard, ochre and caramel too (Fable round 1: yellow and gold darkened to mud). A clear orange stays.
  return (h >= 55 && h <= 130 && o.L < 0.62 && C < 0.15) || (h >= 30 && h < 55 && C < 0.12);
}

/** Bands at least this colourful (OKLab chroma): pale sage, apricot and rust looked washed out (Fable round 2). */
const BAND_VIVID = 0.12;

/**
 * The last word on a band's colour (Fable rounds 2–3): clearly colourful; yellow and gold a real light yellow (never
 * mustard), orange a real light orange (never rust or terracotta), and only yellow lighter than 0.78.
 */
export function vivid(c: RGB): RGB {
  const o = rgbToOklab(c);
  const C = Math.hypot(o.a, o.b);
  // Grey and black stay (a black series band); a faint tint is a pale cover's colour and gets real colour (Frank 17.11.: „lahm“).
  if (C < BAND_TINT) return c;
  let h = hueDeg(o);
  let L = o.L, want = BAND_VIVID;
  if (h >= 70 && h <= 110) {
    // Yellow, gold, khaki and olive: always a real light yellow with dark writing, never mustard or olive (blind test 17.11.).
    L = Math.max(L, 0.82); want = 0.14;
  } else if (h > 110 && h < 135) {
    // Olive green: a fresh green instead (Rolfs Liederkalender).
    h = 140; L = Math.min(0.62, Math.max(0.5, L)); want = 0.14;
  } else if (h >= 38 && h < 70) {
    L = Math.min(0.74, Math.max(0.68, L)); want = 0.15;
  } else if (h >= 10 && h < 38 && L < 0.5) {
    // Brick and maroon read as rust, and lifted as orange they turned salmon: a real red (Tabaluga; Peter und der Wolf).
    L = 0.55; want = 0.16;
  } else if (C < 0.09 && L > 0.64) {
    // A pastel (dusty pink, pale blue): darker and fuller, so the band does not look washed out (Fable: L 0.58, C 0.15).
    L = 0.58; want = 0.15;
  } else if (L > 0.72) L = 0.72;
  // Dark bands looked heavy on a sticker by itself (navy, bottle green, brick; Fable 17.11.2026, card by card).
  if (L < 0.45) { L = 0.45; want = Math.max(want, 0.13); }
  const k = C < want ? want / C : 1;
  if (k === 1 && L === o.L && h === hueDeg(o)) return c;
  const r = (h * Math.PI) / 180, nc = C * k;
  return oklabToRgb({ L, a: Math.cos(r) * nc, b: Math.sin(r) * nc });
}
/** Below this OKLab chroma a band counts as grey and keeps its colour. */
const BAND_TINT = 0.03;

const isYellowish = (c: RGB) => {
  const o = rgbToOklab(c);
  const h = hueDeg(o);
  return h >= 70 && h <= 110 && Math.hypot(o.a, o.b) >= 0.06;
};
/** How much of a cover is clearly yellow or gold. */
const yellowShare = (p: Palette) => p.swatches.reduce((n, s) => n + (isYellowish(s.color) ? s.population : 0), 0);

/** The colour a band shows: a weak colour gives way to the cover's strongest real colour, lightness kept in range. */
function strongBand(c: RGB, palette: Palette, field?: RGB, again = true): RGB {
  let band = c;
  if (colourfulness(c) < BAND_MIN_CHROMA || isMud(c)) {
    let best: RGB | undefined, score = 0, bestShare = 0;
    for (const s of palette.swatches) {
      const C = colourfulness(s.color);
      const L = rgbToOklab(s.color).L;
      if (s.population < BAND_MIN_SHARE || C < BAND_MIN_CHROMA || L < 0.2 || L > 0.92 || isMud(s.color) || (field && colorDistance(s.color, field) < 0.2) || (isYellowish(s.color) && yellowShare(palette) < 0.12)) continue;
      const v = s.population * Math.sqrt(Math.min(C, 0.2));
      if (v > score) { score = v; best = s.color; bestShare = s.population; }
    }
    // A strong speck gives way to a hue that holds much of a pale cover (Brüder Löwenherz: green, not a 3 % blue; Fable 17.11.2026).
    const fam = familyLead(palette, field);
    if (fam && (!best || (bestShare < SPECK && 2 * familyShare(best, palette) < fam.share))) best = fam.color;
    if (best) band = best;
    // No better colour: a dull yellow becomes a real light yellow with dark writing, not mustard.
    else if (isMud(band) && hueDeg(rgbToOklab(band)) >= 70) {
      const y = rgbToOklab(band);
      const k = 0.14 / Math.max(0.01, Math.hypot(y.a, y.b));
      return oklabToRgb({ L: 0.84, a: y.a * k, b: y.b * k });
    }
  }
  // A yellow band only when the cover really is yellow somewhere (Fable round 4: Ostwind gold from a few pixels).
  if (again && isYellowish(band) && yellowShare(palette) < 0.12) {
    const other = palette.swatches
      .filter((s) => s.population >= 0.05 && colourfulness(s.color) >= 0.045 && !isYellowish(s.color) && !isMud(s.color) && rgbToOklab(s.color).L >= 0.2 && (!field || colorDistance(s.color, field) >= 0.2))
      .sort((a, b) => b.population * Math.sqrt(colourfulness(b.color)) - a.population * Math.sqrt(colourfulness(a.color)))[0];
    if (other) return strongBand(other.color, palette, field, false);
  }
  const o = rgbToOklab(band);
  if (isYellow(band) && o.L >= 0.8) return band;
  // Orange to yellow may stay lighter, with dark writing: held under 0.60 it turned brown (Fable re-check 17.11.2026).
  const h = hueDeg(o);
  // A light yellow or gold stays a real light yellow with dark writing: pressed darker it turned mustard (Fable round 2).
  if (h >= 70 && h <= 110 && Math.hypot(o.a, o.b) >= BAND_MIN_CHROMA && o.L >= 0.62) return vivid(withL(o, Math.max(o.L, 0.82)));
  const top = h >= 40 && h <= 110 && Math.hypot(o.a, o.b) >= BAND_MIN_CHROMA ? BAND_L_WARM : BAND_L[1];
  const out = o.L < BAND_L[0] || o.L > top ? withL(o, Math.min(top, Math.max(BAND_L[0], o.L))) : band;
  // Kept in range it may turn mud (a pale gold to olive): the cover's next real colour, else its own dark (Ostwind).
  if (again && isMud(out) && !isMud(band)) return strongBand(out, palette, field, false);
  if (isMud(out)) {
    const dark = palette.swatches.filter((s) => rgbToOklab(s.color).L < 0.3).reduce((n, s) => n + s.population, 0);
    if (dark >= 0.25) return withL(rgbToOklab(palette.dark), Math.min(0.25, rgbToOklab(palette.dark).L));
  }
  return vivid(out);
}

/**
 * The label's colour: the cover's main colour family, made a clear print colour (Frank 17.11.2026: „Die farbigen
 * find ich viel, viel besser“, paper „lahm“). Undefined only for a cover without real colour (grey, beige, black
 * and white), which keeps paper. A family counts from SOLID_SHARE of the cover with OKLab chroma SOLID_C.
 */
const SOLID_SHARE = 0.12;
const SOLID_C = 0.05;
function solidColour(palette: Palette): RGB | undefined {
  let best: { color: RGB; v: number } | undefined;
  for (const s of palette.swatches) {
    const C = colourfulness(s.color), L = rgbToOklab(s.color).L;
    if (s.population < 0.04 || C < SOLID_C || L < 0.18 || L > 0.92) continue;
    const share = familyShare(s.color, palette);
    if (share < SOLID_SHARE) continue;
    const v = share * Math.sqrt(Math.min(C, 0.2)) * (0.5 + s.population);
    if (!best || v > best.v) best = { color: s.color, v };
  }
  if (!best) return undefined;
  // A deep colour stays deep, as the cover is (Momo night blue; Frank 17.11.2026: „Warum ist Momo so hell lila?“).
  const o = rgbToOklab(best.color);
  if (o.L < 0.4) {
    const C = Math.hypot(o.a, o.b), k = Math.max(1, 0.08 / C);
    return oklabToRgb({ L: Math.max(0.27, o.L), a: o.a * k, b: o.b * k });
  }
  return tame(vivid(best.color));
}

/**
 * The cover's own muted tone, exactly as it is: label and cover read as one piece, as the back of a real audiobook
 * CD printed in the cover's colour (Frank 18.11.2026 chose this for „Die unendliche Geschichte“ over darker sage).
 */
function mutedTone(c: RGB): RGB {
  return c;
}

/** A cover counts as muted when no colour on a real part of it reaches this chroma, and it is not light and pale. */
const MUTED_C = 0.09;
function mutedCover(palette: Palette): boolean {
  const real = palette.swatches.filter((s) => s.population >= 0.04);
  if (!real.length) return false;
  if (real.some((s) => colourfulness(s.color) >= MUTED_C)) return false;
  // Pastel picture books (light and soft) keep the clear colour vivid() gives them.
  const L = real.reduce((n, s) => n + rgbToOklab(s.color).L * s.population, 0) / real.reduce((n, s) => n + s.population, 0);
  return L < 0.7;
}

/** A light cover (picture-book pastels): weighted lightness of its real parts at least 0.7. Its label takes a light tone of the cover colour with dark writing (Frank 25.11.2026: „je nach Cover geht auch Helles gut“, Eule mit der Beule). */
function lightCover(palette: Palette): boolean {
  const real = palette.swatches.filter((s) => s.population >= 0.04);
  if (!real.length) return false;
  const L = real.reduce((n, s) => n + rgbToOklab(s.color).L * s.population, 0) / real.reduce((n, s) => n + s.population, 0);
  return L >= 0.7;
}

/** Printed greens are never neon: chroma at most TAME_C (Fable 17.11.2026: „Neongrün schreit“). */
const TAME_C = 0.17;
function tame(c: RGB): RGB {
  const o = rgbToOklab(c);
  const C = Math.hypot(o.a, o.b);
  const h = ((Math.atan2(o.b, o.a) * 180) / Math.PI + 360) % 360;
  // Only greens and teals glare in print; reds, oranges and blues keep their strength.
  return C <= TAME_C || h < 110 || h > 220 ? c : oklabToRgb({ L: o.L, a: (o.a * TAME_C) / C, b: (o.b * TAME_C) / C });
}

/** Colours of one hue family on a cover: within this angle (degrees, OKLab), with at least FAMILY_C of colour. */
const FAMILY_HUE = 30;
const FAMILY_C = 0.045;
/** A colour on less of the cover than this is a speck beside a large family. */
const SPECK = 0.07;
function familyShare(c: RGB, palette: Palette): number {
  const h = bandHue(c);
  if (h === undefined) return 0;
  return palette.swatches.reduce((n, s) => {
    const sh = colourfulness(s.color) >= FAMILY_C ? bandHue(s.color) : undefined;
    return sh !== undefined && hueGap(sh, h) <= FAMILY_HUE ? n + s.population : n;
  }, 0);
}
/** The cover's largest hue family (a fifth of it or more) and its most colourful member. */
function familyLead(palette: Palette, field?: RGB): { color: RGB; share: number } | undefined {
  let lead: { color: RGB; share: number } | undefined;
  for (const s of palette.swatches) {
    const L = rgbToOklab(s.color).L;
    if (s.population < BAND_MIN_SHARE || colourfulness(s.color) < FAMILY_C || L < 0.2 || L > 0.92 || (field && colorDistance(s.color, field) < 0.2)) continue;
    const share = familyShare(s.color, palette);
    if (share < 0.2) continue;
    if (!lead || share > lead.share + 0.02 || (Math.abs(share - lead.share) <= 0.02 && colourfulness(s.color) > colourfulness(lead.color))) lead = { color: s.color, share };
  }
  return lead;
}

/** Two band colours of one family: hues closer than this (degrees, OKLab). */
const FAMILY_DEG = 25;

/** The hue of a band colour in degrees, or undefined for one with hardly any colour. */
export function bandHue(c: RGB): number | undefined {
  const o = rgbToOklab(c);
  return Math.hypot(o.a, o.b) < 0.045 ? undefined : hueDeg(o);
}

const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/** One colour family for neighbours: orange, ochre, gold and mustard count as one (Fable round 1), else hues within FAMILY_DEG. */
export function sameFamily(a: number, b: number): boolean {
  // Orange beside yellow reads apart now that neither turns mustard (Fable round 4: Kokosnuss went grey for it).
  return hueGap(a, b) < FAMILY_DEG;
}

/** The band a cover would get by itself, for planning a sheet (no edge, no work). */
export function plainBand(palette: Palette, avoid: readonly number[] = []): RGB {
  const band = strongBand(coverColor(palette), palette);
  return vivid(avoid.length ? besideNeighbours(band, palette, avoid) : band);
}

/** Another real colour of the cover when the band's family is taken; the band itself when the cover has none. */
function besideNeighbours(band: RGB, palette: Palette, avoid: readonly number[], field?: RGB): RGB {
  const h = bandHue(band);
  if (h === undefined || !avoid.some((a) => sameFamily(a, h))) return band;
  const other = palette.swatches
    .filter((s) => {
      const sh = bandHue(s.color);
      return s.population >= 0.05 && colourfulness(s.color) >= 0.045 && sh !== undefined && !isMud(s.color) && !avoid.some((a) => sameFamily(a, sh)) && (!field || colorDistance(s.color, field) >= 0.2);
    })
    .sort((a, b) => b.population * Math.sqrt(colourfulness(b.color)) - a.population * Math.sqrt(colourfulness(a.color)))[0];
  if (!other) return band;
  // The other colour itself, made a band (strongBand would go back to the cover's strongest, the taken one).
  const o = rgbToOklab(other.color);
  return vivid(o.L < BAND_L[0] || o.L > BAND_L_WARM ? withL(o, Math.min(BAND_L_WARM, Math.max(BAND_L[0], o.L))) : other.color);
}

/** The light field of a real tape's label: paper, a breath warm (Frank 17.11.2026: tinted pastel fields looked typical of AI). */
function paleField(_c: RGB): RGB {
  return { ...PAPER };
}



/** Whether a cover is dark: its mean lightness under 0.45, or two fifths of it under 0.35 (OKLab). */
function coverIsDark(p: Palette): boolean {
  const total = p.swatches.reduce((n, s) => n + s.population, 0);
  if (total <= 0) return luminance(p.dominant) < 0.04;
  const mean = p.swatches.reduce((n, s) => n + s.population * rgbToOklab(s.color).L, 0) / total;
  const dark = p.swatches.reduce((n, s) => n + (rgbToOklab(s.color).L < 0.35 ? s.population : 0), 0) / total;
  return mean < 0.45 || dark >= 0.4;
}

/** The label of a dark cover: its largest dark colour at OKLab L 0.27, a little colour kept, else charcoal. */
function darkLabel(p: Palette): RGB {
  const d = [...p.swatches].filter((s) => rgbToOklab(s.color).L < 0.42).sort((a, b) => b.population - a.population)[0];
  const o = rgbToOklab(d?.color ?? p.dark);
  const C = Math.hypot(o.a, o.b);
  if (C < 0.02) return oklabToRgb({ L: 0.25, a: 0, b: 0 });
  const k = Math.min(1, 0.09 / C) * Math.max(1, 0.05 / C);
  return oklabToRgb({ L: 0.27, a: o.a * k, b: o.b * k });
}

function withL(o: { L: number; a: number; b: number }, L: number): RGB {
  return oklabToRgb({ L, a: o.a, b: o.b });
}

/** A field this light (OKLab L) or lighter stays as the cover's edge. */
const FIELD_LIGHT = 0.88;
const fieldL = (c: RGB) => rgbToOklab(c).L;


/** The work's band suits the cover when this much of the cover is in a colour of about the band's hue… */
const BAND_SHARE = 0.2;
/** …within this angle of hue (Oklab), counting only colours with at least BAND_CHROMA of colour in them. */
const BAND_HUE_DEG = 40;
const BAND_CHROMA = 0.05;
/** A grey or black band: colours this close (Oklab distance) count. */
const BAND_NEAR = 0.15;
/** …or when the colour the cover would choose itself is this close to the band (Oklab distance). */
const BAND_LIKE_COVER = 0.12;

/**
 * Whether a known work's fixed band colour suits this episode's cover (Frank, 24.10.2026, TODO #117:
 * „Das Pinke passt bei Bibi und Tina gar nicht immer“): a tenth of the cover or more is in about the
 * band's hue (the reds and pinks of an autumn Bibi & Tina cover beside its pink; not its small pink logo
 * on a green meadow), or the cover rule would pick about that colour anyway. Else the cover decides,
 * as for a work nobody knows.
 */
export function bandFitsCover(band: RGB, palette: Palette, coverSpine: RGB): boolean {
  if (colorDistance(band, coverSpine) < BAND_LIKE_COVER) return true;
  const b = rgbToOklab(band);
  const hue = (o: { a: number; b: number }) => (Math.atan2(o.b, o.a) * 180) / Math.PI;
  // A band of hardly any colour (the black of a detective series) suits a cover with that much of about its colour.
  const grey = Math.hypot(b.a, b.b) < BAND_CHROMA;
  const share = palette.swatches.reduce((sum, s) => {
    if (grey) return colorDistance(s.color, band) < BAND_NEAR ? sum + s.population : sum;
    const o = rgbToOklab(s.color);
    if (Math.hypot(o.a, o.b) < BAND_CHROMA) return sum;
    const d = Math.abs(((hue(o) - hue(b) + 540) % 360) - 180);
    return d <= BAND_HUE_DEG ? sum + s.population : sum;
  }, 0);
  if (share < BAND_SHARE) return false;
  // Not when the cover is mostly another colour (Momo: rust band on a night-blue cover; Fable 17.11.2026).
  const lead = grey ? undefined : familyLead(palette);
  return !lead || lead.share <= 2 * share || hueGap(bandHue(lead.color) ?? 0, hue(b) < 0 ? hue(b) + 360 : hue(b)) <= BAND_HUE_DEG;
}

function safeHex(hex: string): RGB | undefined {
  return /^#[0-9a-f]{6}$/i.test(hex) ? fromHex(hex) : undefined;
}

type Mm = (mm: number) => number;

/** Band, title field and the white lines between them and the cover. */
export function drawTapeParts(ctx: Context2D, t: TapeParts, c: TapeColors, X: Mm, Y: Mm, k: number) {
  const fill = (b: Box, color: RGB) => {
    ctx.fillStyle = toCss(color);
    // Overlap by a hair, so no paper line shows between neighbours.
    ctx.fillRect(X(b.x), Y(b.y), b.width * k + 0.5, b.height * k + 0.5);
  };
  fill(t.band, c.band);
  // Upright, the foot is the field under the cover, as the flap is beside it.
  if (t.foot) fill(t.foot, c.field);
}

/** The white lines, drawn over the cover's edge so they stay crisp. */
export function drawTapeLines(ctx: Context2D, t: TapeParts, X: Mm, Y: Mm, k: number) {
  ctx.fillStyle = toCss(WHITE);
  for (const l of t.lines) ctx.fillRect(X(l.x), Y(l.y), l.width * k, l.height * k);
}

/**
 * The number plate, in pixels: rounded at both ends like the number of
 * Vollbild, with the same soft shadow. A plate close to the band's colour
 * gets a thin darker edge, so it does not melt into the band.
 */
export function drawNumberPlate(ctx: Context2D, x: number, y: number, w: number, h: number, color: RGB, k: number, band?: RGB) {
  const r = Math.min(h / 2, w / 2);
  const shape = () => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  ctx.save();
  ctx.shadowColor = 'rgb(0 0 0 / 0.25)';
  ctx.shadowBlur = 0.8 * k;
  shape();
  ctx.fillStyle = toCss(color);
  ctx.fill();
  ctx.restore();
  if (band && contrast(color, band) < 1.6) {
    shape();
    ctx.lineWidth = Math.max(1, 0.18 * k);
    ctx.strokeStyle = toCss(mix(color, BLACK, 0.35));
    ctx.stroke();
  }
}
