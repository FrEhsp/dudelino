/**
 * Fitting text into a box: word wrap, shrink to fit, balanced lines, and as
 * a last resort hyphenated breaks and an ellipsis. Pure functions; the width
 * of a string comes from a `measure` callback (canvas measureText in the app,
 * a fixed advance per character in tests).
 */

/** Width of `text` at font size `size`, in the same unit as the sizes (mm in the sticker renderer). */
export type Measure = (text: string, size: number) => number;

export interface FitOptions {
  maxWidth: number;
  maxHeight: number;
  maxLines: number;
  /** Largest and smallest font size to try. */
  maxSize: number;
  minSize: number;
  /** Line distance as a factor of the font size. Default 1.15. */
  lineHeight?: number;
  /** Size step while shrinking. Default 2 % of maxSize. */
  step?: number;
  /** Even out line lengths (no single word on the last line). Default true. */
  balance?: boolean;
  /** How much larger hyphenated text must come out to be chosen over whole words. Default 1.18 (1.35 for a single word). */
  hyphenGain?: number;
  /** Break long words only once, where the parts of a compound meet (the flap of "Kassette"). */
  compound?: boolean;
  /**
   * Weigh lines against size (the title of "Kassette"; Frank 20.12.2026: „weniger, klügere Umbrüche“): fewer lines
   * when that costs only a little size, words that belong together on one line, a word split only when it would
   * come out very small else. Without it: the largest size that fits, however many lines it takes.
   */
  wise?: boolean;
}

export interface FittedText {
  size: number;
  lines: string[];
  /** Text was cut and ends with "…". */
  truncated: boolean;
  /** Width of the widest line and height of the block (lines × size × lineHeight). */
  width: number;
  height: number;
  lineHeight: number;
}

interface Token {
  text: string;
  /** A space follows this token (false inside "Kinder-|Lieder"). */
  space: boolean;
}

const ELLIPSIS = '…';

/**
 * Splits into words, and after hyphens and slashes inside words, so lines may break there. A lone dash or
 * middle dot sticks to the word before it; a no-break space (U+00A0) never breaks: "16 Titel" stays whole.
 */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  const words = text.trim().split(/[^\S\u00a0]+/).filter(Boolean);
  words.forEach((word, wi) => {
    // A dash between words stays at the end of the line before: "Bibi Blocksberg –|Hexen gibt es doch", never a line starting with "–".
    const prev = out[out.length - 1];
    if (/^[-–—·]$/u.test(word) && prev?.space) {
      prev.text += ` ${word}`;
      prev.space = wi < words.length - 1;
      return;
    }
    const parts = word.split(/(?<=[-–/])(?=\S)/u);
    parts.forEach((p, pi) => out.push({ text: p, space: pi === parts.length - 1 && wi < words.length - 1 }));
  });
  return out;
}

function joinTokens(tokens: Token[]): string {
  let s = '';
  tokens.forEach((t, i) => {
    s += t.text;
    if (t.space && i < tokens.length - 1) s += ' ';
  });
  return s;
}

/**
 * How words that are wider than a line are handled: refused ("none"), split
 * at syllables ("syllables", German-style rules, see hyphenPoints) or split
 * anywhere ("chars", the last resort).
 */
export type BreakMode = 'none' | 'compound' | 'syllables' | 'chars';

/**
 * Greedy word wrap. Returns null when a token is wider than maxWidth and the
 * mode cannot split it.
 */
export function wrap(tokens: Token[], size: number, maxWidth: number, measure: Measure, mode: BreakMode | boolean = 'none'): string[] | null {
  const m: BreakMode = mode === true ? 'chars' : mode === false ? 'none' : mode;
  const lines: string[] = [];
  let current: Token[] = [];
  const width = (ts: Token[]) => measure(joinTokens(ts), size);
  const split = (tok: Token): boolean => {
    const pieces = m === 'compound' ? breakAtCompound(tok.text, size, maxWidth, measure) : m === 'syllables' ? breakAtSyllables(tok.text, size, maxWidth, measure) : m === 'chars' ? breakWord(tok.text, size, maxWidth, measure) : null;
    if (!pieces) return false;
    lines.push(...pieces.slice(0, -1));
    current = [{ text: pieces[pieces.length - 1], space: tok.space }];
    return true;
  };
  for (const tok of tokens) {
    const candidate = [...current, tok];
    if (current.length && width(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current.length) lines.push(joinTokens(current));
    current = [];
    if (measure(tok.text, size) > maxWidth) {
      if (!split(tok)) return null;
    } else {
      current = [tok];
    }
  }
  if (current.length) lines.push(joinTokens(current));
  return lines;
}

const VOWEL = /[aeiouyäöüàáâèéêìíîòóôùúû]/i;
const UNITS = ['sch', 'ch', 'ck', 'ph', 'th', 'qu'];
/** Two consonants that begin a syllable together ("Hot-zen-plotz", "Elek-tro"). */
const ONSETS = ['bl', 'fl', 'gl', 'kl', 'pl', 'br', 'dr', 'fr', 'gr', 'kr', 'pr', 'tr'];
/** Letters that begin a syllable together with "sch" before them ("schw", "schl", "schm", "schn", "schr"). */
const SCH_ONSETS = ['w', 'l', 'm', 'n', 'r'];

/**
 * Positions inside a word where it may be hyphenated, by simple German
 * syllable rules: between vowel groups one consonant (or a sound written
 * with several letters: sch, ch, ck, ph, th) starts the next syllable;
 * "sch", "st"/"sp" and a consonant with l or r ("pl", "tr") after another
 * consonant stay together. No dictionary,
 * so compound words are not always split at the seam, but every split is
 * pronounceable: "Weih-nachts-ge-schich-ten", "Pi-ra-ten-schatz".
 * Never leaves fewer than two letters at either end.
 */
export function hyphenPoints(word: string): number[] {
  const chars = [...word];
  const isLetter = (c: string) => /\p{L}/u.test(c);
  if (chars.length < 4 || !chars.every(isLetter)) return [];
  const isVowel = (i: number) => VOWEL.test(chars[i]);
  const points: number[] = [];
  let i = 0;
  // Skip the leading consonants and the first vowel group.
  while (i < chars.length && !isVowel(i)) i++;
  while (i < chars.length && isVowel(i)) i++;
  while (i < chars.length) {
    const start = i;
    while (i < chars.length && !isVowel(i)) i++;
    if (i >= chars.length) break; // trailing consonants: no syllable follows
    // Consonant cluster chars[start..i) between two vowel groups, in units.
    const units: { at: number; text: string }[] = [];
    let j = start;
    while (j < i) {
      const rest = chars.slice(j, i).join('').toLowerCase();
      const unit = UNITS.find((u) => rest.startsWith(u)) ?? rest[0];
      units.push({ at: j, text: unit });
      j += unit.length;
    }
    let cut = units[units.length - 1].at;
    const schIndex = units.findIndex((u, n) => n > 0 && u.text === 'sch');
    // "sch" before a consonant that cannot follow it at a syllable's start ends its syllable:
    // "Kirsch-baum", "Hirsch-kä-fer", not "Kir-schbaum"; "ver-schwun-de-ne" and "Stern-schnup-pe" stay.
    const after = units[schIndex + 1]?.text;
    if (schIndex > 0) cut = after && !SCH_ONSETS.includes(after) ? units[schIndex + 1].at : units[schIndex].at;
    else if (units.length >= 3) {
      const [a, b] = units.slice(-2).map((u) => u.text);
      const before = units[units.length - 3].text;
      if (a === 's' && (b === 't' || b === 'p')) cut = units[units.length - 2].at;
      // A consonant with l or r starts a syllable together: "Hot-zen-plotz", "Ost-fries-land", not "Hot-zenp-lotz".
      // After n, "gl" and "gr" stay apart: "Eng-län-der", "hung-rig".
      else if (ONSETS.includes(a + b) && !(a === 'g' && before === 'n')) cut = units[units.length - 2].at;
    }
    if (cut >= 2 && chars.length - cut >= 2) points.push(cut);
    while (i < chars.length && isVowel(i)) i++;
  }
  return points;
}

/**
 * Text for a narrow place laid out by the browser (the name on a card in the
 * shelf): long words get soft hyphens at their syllables, so a line breaks
 * as "Lumpen-konzert" instead of the word being cut off. The browser shows a
 * hyphen only where it breaks; without dictionaries of its own (WebKitGTK,
 * Android) it would not hyphenate German at all. Only long words: a shorter
 * one moves to the next line whole, which reads better than a break. At
 * least three letters stay on each side.
 */
export function softHyphens(text: string, minLength = 12): string {
  return text.replace(/\p{L}+/gu, (word) => {
    if ([...word].length < minLength) return word;
    const chars = [...word];
    const points = hyphenPoints(word).filter((p) => p >= 3 && chars.length - p >= 3);
    let out = '';
    let last = 0;
    for (const p of points) {
      out += chars.slice(last, p).join('') + '\u00ad';
      last = p;
    }
    return out + chars.slice(last).join('');
  });
}

/** Letters a hyphenated word should keep on its next line: "Urlaubs-lieder", not "Urlaubslie-der". */
const MIN_REST = 4;

/**
 * Splits a long word at syllables so every piece but the last fits with its
 * "-"; null if a syllable alone is too wide. Leaves at least MIN_REST letters
 * for the next line where it can, and when the rest fits on one line, takes
 * the break that makes both lines most even.
 */
function breakAtSyllables(word: string, size: number, maxWidth: number, measure: Measure): string[] | null {
  const chars = [...word];
  const points = hyphenPoints(word);
  const pieces: string[] = [];
  let start = 0;
  while (measure(chars.slice(start).join(''), size) > maxWidth) {
    const fitting = points.filter((p) => p > start && measure(chars.slice(start, p).join('') + '-', size) <= maxWidth);
    if (!fitting.length) return null;
    const roomy = fitting.filter((p) => chars.length - p >= MIN_REST);
    const choice = roomy.length ? roomy : fitting;
    const width = (from: number, to?: number) => measure(chars.slice(from, to).join(''), size);
    const last = choice.filter((p) => width(p) <= maxWidth);
    const end = last.length
      ? last.reduce((best, p) => (Math.abs(width(start, p) - width(p)) < Math.abs(width(start, best) - width(best)) ? p : best))
      : choice[choice.length - 1];
    pieces.push(chars.slice(start, end).join('') + '-');
    start = end;
  }
  pieces.push(chars.slice(start).join(''));
  return pieces;
}

/**
 * Second parts of German compounds common in children's titles: a long word breaks once, where its parts meet
 * ("Regenbogen-fisch", "Schnee-wittchen"), never inside a part ("Regenbo-genfisch"; Fable 17.11.2026).
 */
const COMPOUND_TAILS = ['fisch', 'peter', 'tochter', 'höhle', 'strasse', 'straße', 'käppchen', 'wittchen', 'fest', 'buch', 'lieder', 'lied',
  'geschichten', 'geschichte', 'schule', 'spiele', 'abenteuer', 'kalender', 'gangster', 'haus', 'hof', 'wald', 'land', 'insel', 'nacht',
  'zeit', 'reise', 'freunde', 'bande', 'detektive', 'schatz', 'burg', 'schloss', 'tiere', 'pferd', 'pony', 'drache', 'hexe', 'zauber',
  'kinder', 'party', 'garten', 'klau', 'jagd', 'gespenst', 'feuer', 'wehr', 'mann', 'frau', 'stern', 'mond', 'sonne', 'welt', 'leben',
  'licht', 'zug', 'bahn', 'schiff', 'piraten', 'ritter', 'prinzessin', 'könig', 'räuber', 'hund', 'katze', 'maus', 'bär', 'baum', 'see',
  'meer', 'berg', 'stadt', 'dorf', 'weihnacht', 'ferien', 'sommer', 'winter', 'traum', 'schlaf', 'musik', 'band', 'chaos', 'hasen', 'eier',
  'fall', 'herz', 'strumpf', 'männchen', 'plotz', 'geflüster', 'rätsel', 'geheimnis', 'wunder', 'monster', 'kiste', 'kapitän', 'tag', 'tage', 'woche'];
/** More second parts, and first parts that end where a seam is ("Weihnachts-männer", "Geburtstags-torte", "Räuber-geschichten"). */
const MORE_TAILS = ['männer', 'bäckerei', 'bäcker', 'torte', 'kuchen', 'feier', 'überraschung', 'geschenk', 'geschenke', 'markt', 'gans', 'engel', 'elfe', 'elfen', 'wichtel',
  'album', 'hits', 'konzert', 'orchester', 'melodie', 'tanz', 'parade', 'hase', 'häschen', 'mäuse', 'kätzchen', 'hündchen', 'vogel', 'vögel', 'elefant', 'löwe', 'löwen',
  'pinguin', 'dino', 'dinosaurier', 'saurier', 'drachen', 'einhorn', 'fohlen', 'pferde', 'ponys', 'horde', 'hörnchen', 'wichte', 'zwerg', 'zwerge', 'riese', 'riesen',
  'höhlen', 'häuser', 'häuschen', 'hütte', 'turm', 'platz', 'straßen', 'gasse', 'park', 'dschungel', 'wüste', 'küste', 'strand', 'fluss', 'teich', 'feld', 'wiese',
  'krimi', 'fälle', 'club', 'klub', 'team', 'agenten', 'spion', 'spione', 'dieb', 'diebe', 'dieben', 'alarm', 'verschwörung', 'verbrechen', 'spuk', 'fluch', 'schwur',
  'zirkus', 'theater', 'museum', 'schwestern', 'brüder', 'bruder', 'schwester', 'mädchen', 'junge', 'jungen', 'jungs', 'tänzerin', 'ritterin', 'meister', 'königin', 'schatten',
  'ungeheuer', 'geister', 'geist', 'vampir', 'vampire', 'horn', 'mantel', 'mütze', 'stiefel', 'kleid', 'schuh', 'schuhe', 'ring', 'krone', 'stein', 'steine', 'kugel',
  'flug', 'flieger', 'rakete', 'auto', 'bagger', 'traktor', 'lokomotive', 'boot', 'wagen', 'rennen', 'turnier', 'ausflug', 'fahrt', 'expedition', 'suche', 'rettung',
  'musikanten', 'mannsberg', 'suppe', 'pfanne', 'apfel', 'birne', 'blume', 'blumen', 'feen', 'regen', 'wetter', 'schnee', 'post', 'brief', 'briefe', 'bücher', 'kochbuch'];
const FIRST_PARTS = ['weihnachts', 'weihnacht', 'geburtstags', 'räuber', 'gespenster', 'geister', 'piraten', 'ritter', 'prinzessinnen', 'märchen', 'abenteuer', 'kindergarten',
  'kinder', 'winter', 'sommer', 'frühlings', 'herbst', 'oster', 'nikolaus', 'advents', 'silvester', 'halloween', 'laternen', 'schlummer', 'einschlaf', 'gutenacht', 'mitternachts',
  'sonntags', 'schul', 'ferien', 'urlaubs', 'zauber', 'hexen', 'drachen', 'feen', 'elfen', 'einhorn', 'regenbogen', 'schmetterlings', 'bauernhof', 'dschungel', 'detektiv',
  'feuerwehr', 'polizei', 'eisenbahn', 'unterwasser', 'meeres', 'freundschafts', 'familien', 'lieblings', 'überraschungs', 'geheimnis', 'lumpen', 'stadt', 'internet', 'vampir'];
/**
 * Words that stay whole though a known part begins inside them: "Weih-nacht", "Geburts-tag", "Einh-orn". Where
 * one has a seam of its own ("|"), that is used only when nothing else fits ("Kinder-/garten-/lieder" on a small label).
 */
const WHOLE = ['weih|nacht', 'geburts|tag', 'mitter|nacht', 'fast|nacht', 'regen|bogen', 'einhorn', 'schmetter|ling', 'aben|teuer', 'gespenst', 'kinder|garten', 'bauern|hof', 'feuer|wehr',
  'eisen|bahn', 'nach|mittag', 'sonntag', 'montag', 'dienstag', 'mittwoch', 'donners|tag', 'freitag', 'samstag', 'feiertag', 'alltag', 'holland', 'island', 'überfall',
  'unterwelt', 'mitglied', 'musi|kanten', 'koch|buch', 'elefant', 'dino|saurier', 'prin|zessin'];
const INNER = WHOLE.filter((w) => w.includes('|')).map((w) => ({ word: w.replace('|', ''), at: w.indexOf('|') }));

/** The old seams: which words "Klassisch" and "Vollbild" split at all is not changed (their look is settled). */
function knownSeams(word: string): number[] {
  const lower = [...word.toLowerCase()];
  const out: number[] = [];
  for (let p = 3; p <= lower.length - 3; p++) {
    const rest = lower.slice(p).join('');
    if (COMPOUND_TAILS.some((t) => endsPart(rest, t))) out.push(p);
  }
  return out;
}
const endsPart = (rest: string, t: string) => rest.startsWith(t) && (rest.length === t.length || rest.length - t.length >= 3 || /^(s|n|e|en|er|chen|lein)$/.test(rest.slice(t.length)));

const ALL_TAILS = [...COMPOUND_TAILS, ...MORE_TAILS];
/** Parts that a seam must not cut into, the longer ones only: a short "eier" sits in "feier", not the other way round. */
const PARTS = [...new Set([...ALL_TAILS, ...WHOLE.map((w) => w.replace('|', ''))])].filter((t) => t.length >= 5);

/**
 * Where the parts of a compound meet: "Weihnachts-männer" (not "Weih-nachtsmänner"),
 * "Geburtstags-torte" (not "Geburts-tagstorte"), "Weihnachts-feier" (not "Weihnachtsf-eier"). `inner`: also the
 * seams inside a word that otherwise stays whole.
 */
export function compoundPoints(word: string, inner = false): number[] {
  const text = word.toLowerCase();
  if ([...text].length !== text.length) return [];
  const points = new Set(knownSeams(word));
  for (let p = 3; p <= text.length - 3; p++) {
    const rest = text.slice(p);
    if (ALL_TAILS.some((t) => endsPart(rest, t)) || (rest.length >= 4 && FIRST_PARTS.some((f) => text.startsWith(f) && f.length === p))) points.add(p);
  }
  // "Weihnacht-smänner": the linking s stays with the first part.
  for (const p of points) if (text[p] === 's' && points.has(p + 1)) points.delete(p);
  // Not inside a part that is itself one word.
  for (const t of PARTS) {
    for (let at = text.indexOf(t); at >= 0; at = text.indexOf(t, at + 1)) for (const p of points) if (p > at && p < at + t.length) points.delete(p);
  }
  if (inner) for (const { word: w, at } of INNER) for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + 1)) points.add(i + at);
  // A mere prefix is no part of its own: "Ver-bandskasten".
  return [...points].filter((p) => !/^(ver|ent|zer|ber|gef)$/.test(text.slice(0, p))).sort((a, b) => a - b);
}

/** Breaks a word at most once, where two parts of a compound meet; null if there is no such place that fits. */
function breakAtCompound(word: string, size: number, maxWidth: number, measure: Measure): string[] | null {
  const chars = [...word];
  if (measure(word, size) <= maxWidth) return [word];
  const fitting = (points: number[]) => points.filter((p) => measure(chars.slice(0, p).join('') + '-', size) <= maxWidth && measure(chars.slice(p).join(''), size) <= maxWidth);
  const known = fitting(knownSeams(word));
  if (!known.length) return null;
  // Same size and same number of lines, but at the better seam where it fits too ("Weihnachts-männer").
  const better = fitting(compoundPoints(word));
  const fits = better.length ? better : known;
  const w = (a: number, b?: number) => measure(chars.slice(a, b).join(''), size);
  const p = fits.reduce((best, q) => (Math.abs(w(0, q) - w(q)) < Math.abs(w(0, best) - w(best)) ? q : best));
  return [chars.slice(0, p).join('') + '-', chars.slice(p).join('')];
}

/** Splits a word that is too long for one line into pieces ending with "-". */
function breakWord(word: string, size: number, maxWidth: number, measure: Measure): string[] {
  const chars = [...word];
  const pieces: string[] = [];
  let start = 0;
  while (start < chars.length) {
    let end = chars.length;
    if (measure(chars.slice(start).join(''), size) > maxWidth) {
      end = start + 1;
      while (end < chars.length && measure(chars.slice(start, end + 1).join('') + '-', size) <= maxWidth) end++;
      // Keep at least two letters on the next line ("Geschich-ten", not "Geschicht-e").
      if (chars.length - end === 1 && end - start > 2) end--;
    }
    const piece = chars.slice(start, end).join('');
    pieces.push(end < chars.length ? piece + '-' : piece);
    start = end;
  }
  return pieces;
}

/**
 * Largest size between maxSize and minSize at which the text fits into
 * maxLines lines of maxWidth and into maxHeight. Long words are hyphenated at
 * syllables when that allows a clearly larger size than shrinking alone; if
 * even minSize does not fit, words are split anywhere and the last line gets
 * an ellipsis.
 */
export function fitText(text: string, measure: Measure, o: FitOptions): FittedText {
  const lh = o.lineHeight ?? 1.15;
  const tokens = tokenize(text);
  const minSize = Math.min(o.minSize, o.maxSize);
  const empty: FittedText = { size: o.maxSize, lines: [], truncated: false, width: 0, height: 0, lineHeight: lh };
  if (!tokens.length || o.maxWidth <= 0 || o.maxLines < 1) return empty;
  const step = o.step ?? Math.max(o.maxSize * 0.02, 1e-3);
  const linesFor = (size: number) => Math.min(o.maxLines, Math.floor(o.maxHeight / (size * lh) + 1e-9));
  if (o.wise) {
    const box = { maxWidth: o.maxWidth, maxSize: o.maxSize, step, linesFor };
    // Below the smallest size only as far as whole words may go anyway (`plain` below).
    const wise = fitWise(tokens, measure, { ...box, minSize }) ?? fitWise(tokens, measure, { ...box, minSize: minSize * 0.82 }) ?? fitWise(tokens, measure, { ...box, minSize, inner: true });
    if (wise) return finish(wise.lines, wise.size, lh, measure, false);
  }

  const search = (mode: BreakMode, least = minSize): { size: number; lines: string[] } | null => {
    for (let size = o.maxSize; size >= least - 1e-9; size -= step) {
      const max = linesFor(size);
      if (max < 1) continue;
      const lines = wrap(tokens, size, o.maxWidth, measure, mode);
      if (lines && lines.length <= max) return { size, lines };
    }
    return null;
  };

  // In a narrow column a long word reads whole a little smaller rather than split ("Regenbo-genfisch"; Fable 17.11.2026).
  const plain = search('none') ?? (o.hyphenGain ? search('none', minSize * 0.82) : null);
  // Hyphenation only when it buys a clearly larger size (or is the only way to fit).
  const hyphenated = !plain || plain.size < o.maxSize * 0.999 ? search(o.compound ? 'compound' : 'syllables') : null;
  // A title of one word is easier to read whole, so it is split only for a much larger size.
  const gain = Math.max(o.hyphenGain ?? 1.18, tokens.length === 1 ? 1.35 : 1.18);
  if (hyphenated && (!plain || hyphenated.size > plain.size * gain)) {
    return finish(hyphenated.lines, hyphenated.size, lh, measure, false);
  }
  if (plain) {
    const balanced = o.balance === false ? plain.lines : (balance(tokens, plain.size, o.maxWidth, plain.lines.length, measure) ?? plain.lines);
    return finish(balanced, plain.size, lh, measure, false);
  }

  // Last resort at the smallest size: split anywhere, then cut.
  const size = minSize;
  const max = Math.max(1, linesFor(size));
  const lines = (o.compound ? wrap(tokens, size, o.maxWidth, measure, 'compound') : null) ?? wrap(tokens, size, o.maxWidth, measure, 'syllables') ?? wrap(tokens, size, o.maxWidth, measure, 'chars') ?? [joinTokens(tokens)];
  if (lines.length <= max) return finish(lines, size, lh, measure, false);
  const kept = lines.slice(0, max);
  kept[max - 1] = ellipsize(kept[max - 1], size, o.maxWidth, measure);
  return finish(kept, size, lh, measure, true);
}

/** Line distance of a wordmark in two lines, in font sizes. */
export const MARK_LEAD = 1.02;

/** A wordmark on one line smaller than this (mm) takes two lines where that makes it larger. */
const MARK_SMALL = 2.4;

/**
 * The family's own word in place of the logo ("Emmas allerliebste Musikbox"): on one line as before; one that would come
 * out tiny there breaks once between two words (S6, 22.12.2026).
 */
export function fitMark(word: string, measure: Measure, o: { width: number; height: number; maxSize: number; minSize: number }): { size: number; lines: string[] } {
  const one = { size: fitLine(word, measure, o.width, o.maxSize, o.minSize), lines: [word] };
  const words = word.split(/\s+/);
  if (one.size >= MARK_SMALL || words.length < 2) return one;
  // What really fits on one line: `minSize` lets a long word stand out over the room.
  let two = { ...one, size: Math.min(one.size, (o.width / measure(word, 10)) * 10) };
  const fits = two.size;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const size = Math.min(o.maxSize, o.height / MARK_TWO, ...lines.map((l) => (o.width / measure(l, 10)) * 10));
    if (size > two.size) two = { size, lines };
  }
  return two.size > fits * 1.15 ? { ...two, size: Math.max(o.minSize, two.size) } : one;
}

/** Height of a wordmark in two lines, in font sizes: the capitals over the line, the second line, a little under it. */
export const MARK_TWO = 0.74 + MARK_LEAD + 0.1;

/** Articles and other short words that point to the next one: never alone on a line, and better not at its end. */
const LEANS_ON_NEXT = /^(der|die|das|den|dem|des|ein|eine|einen|einem|einer|eines|kein|keine|mein|meine|dein|deine|sein|seine|ihr|ihre|unser|unsere|zum|zur|im|am|vom|beim|ins|ans|the|a|an|de)$/i;
const PREPOSITION = /^(mit|von|aus|auf|in|an|für|bei|nach|vor|über|unter|um|durch|ohne|gegen|zu|als|wie|of|to|for)$/i;
const JOINS = /^(und|oder|&|\+|and)$/i;
/** Shortened words that go on: "Dr. Brumm", "Nr. 5", "Co. KG". */
const SHORTENED = /^(dr|prof|st|nr|hr|fr|co|z|b|u|a|d|h|bd|vol|feat|ft|mr|mrs)\.$/i;
const COUNTED = /^(folge|teil|band|staffel|kapitel|episode|cd|nr\.?|nummer|klasse|die wilde|wilde)$/i;
const bare = (w: string) => w.replace(/^[^\p{L}\p{N}&+]+|[^\p{L}\p{N}&+]+$/gu, '');

/** How bad it is to end a line after `a` when `b` comes next; around 1 and more: only when nothing else fits. */
function breakCost(a: Token, b: Token): number {
  const w = bare(a.text), n = bare(b.text);
  if (!a.space) return 0.05; // the word's own hyphen: "Einhorn-|Einschlafbuch"
  if (SHORTENED.test(a.text) || (COUNTED.test(w) && /^\d/.test(n))) return 1.5;
  if (/^&$/.test(w) && /^co\b/i.test(n)) return 1.5;
  if (/^(&|\+)$/.test(w) && /^(co|kg)\b/i.test(n)) return 1.5;
  if (!n) return 1.5; // "drei|???", "Folge|!"
  if (/[-–—:·.!?,;]$/u.test(a.text)) return -0.05; // a natural pause
  if (/^\d+[.!?]*$/.test(n)) return 0.4; // "Dach|1"
  if (/^\d+$/.test(w)) return 0.25; // "7|Zwerge"
  if (LEANS_ON_NEXT.test(w)) return 0.3;
  if (PREPOSITION.test(w)) return 0.25;
  if (JOINS.test(w)) return 0.12;
  // "kleine|Raupe": the adjective belongs to its noun, a little.
  if (/^\p{Ll}.*(e|er|es|en|em)$/u.test(w) && /^\p{Lu}/u.test(n)) return 0.06;
  // "Käpt'n|Sharky", "Pippi|Langstrumpf": two names.
  return /^\p{Lu}/u.test(w) && /^\p{Lu}/u.test(n) ? 0.06 : 0;
}

/** What a line costs in itself: a word like "Die" or "mit der" alone on it, or hardly any letters. */
function lineCost(tokens: Token[]): number {
  const words = tokens.map((t) => bare(t.text)).filter(Boolean);
  if (words.every((w) => LEANS_ON_NEXT.test(w) || PREPOSITION.test(w) || JOINS.test(w))) return 0.35;
  const letters = words.join('').length;
  return letters <= 3 ? 0.25 : letters <= 4 ? 0.1 : 0;
}

/** One line more costs as much as about a fifth of the size, each further one a little more. */
const lineCosts = (lines: number) => 0.2 * (lines - 1) + 0.025 * (lines - 1) * (lines - 2);
/** Size lost against the largest; below this size (mm) it counts far more: small type is hard to read. */
const SMALL_MM = 3.1;
const sizeCost = (size: number, max: number) => Math.log(max / size) + 3 * Math.max(0, Math.log(Math.min(SMALL_MM, max) / size));
/** A word split at a seam: cheap only when the whole word would have to be smaller than this (mm) to fit a line, else never. */
const SPLIT_BELOW_MM = 2.8;
const SPLIT_COST = 0.4;
/** Lines of very different length. */
const RAGGED_COST = 0.15;

/**
 * The line breaks and size with the lowest cost: size lost, number of lines, words torn apart (breakCost,
 * lineCost) and words split at a seam, all weighed together. Null when nothing fits at `minSize` or more.
 */
function fitWise(tokens: Token[], measure: Measure, o: { maxWidth: number; maxSize: number; minSize: number; step: number; linesFor: (size: number) => number; inner?: boolean }): { size: number; lines: string[] } | null {
  // Words cut into the pieces between their seams; a break between two pieces adds a "-".
  const splitBelow = Math.max(o.minSize, Math.min(SPLIT_BELOW_MM, o.maxSize * 0.8));
  const atoms: { tok: Token; after: number; inside: boolean }[] = [];
  tokens.forEach((t, i) => {
    const m = /^([^\p{L}]*)(\p{L}+)(.*)$/u.exec(t.text);
    const cuts = m && !m[3].replace(/[^\p{L}]/gu, '') ? compoundPoints(m[2], o.inner).map((p) => p + m[1].length) : [];
    const tooWide = cuts.length && (measure(t.text, o.maxSize) * splitBelow) / o.maxSize > o.maxWidth;
    const pause = i > 0 && /[-–—:.!?,;]$/u.test(tokens[i - 1].text);
    let from = 0;
    for (const c of [...cuts, t.text.length]) {
      const last = c === t.text.length;
      atoms.push({ tok: { text: t.text.slice(from, c), space: last && t.space }, inside: !last, after: !last ? (tooWide ? SPLIT_COST : 1.5) : !tokens[i + 1] ? 0
        // "Bär, es|weihnachtet": a short word just after a pause goes on with the next.
        : breakCost(t, tokens[i + 1]) + (pause && bare(t.text).length <= 3 ? 0.15 : 0) });
      from = c;
    }
  });
  const n = atoms.length;
  const text = (i: number, j: number) => joinTokens(atoms.slice(i, j).map((a) => a.tok)) + (atoms[j - 1].inside ? '-' : '');
  // Widths once, at the largest size; the chosen lines are measured again at their own size.
  const wide: number[][] = [];
  const cost: number[][] = [];
  for (let i = 0; i < n; i++) {
    wide[i] = [];
    cost[i] = [];
    for (let j = i + 1; j <= n; j++) {
      wide[i][j] = measure(text(i, j), o.maxSize) / o.maxSize;
      // Whole words of the line, for "Die" alone; the rest of a split word counts by its letters.
      cost[i][j] = (i === 0 && j === n ? 0 : lineCost(atoms.slice(i, j).map((a) => a.tok))) + (j < n ? atoms[j - 1].after : 0);
      if (wide[i][j] * o.minSize > o.maxWidth * 1.05) break;
    }
  }
  for (const room of [1, 0.98, 0.95]) {
    let best: { cost: number; size: number; lines: string[] } | null = null;
    for (let size = o.maxSize; size >= o.minSize - 1e-9; size -= o.step) {
      const loss = sizeCost(size, o.maxSize);
      if (best && loss >= best.cost + 0.2) break;
      const max = o.linesFor(size);
      const fit = (o.maxWidth * room) / size;
      // least[l][j]: lowest cost of the first j pieces on l lines.
      let row: ({ cost: number; lines: [number, number][] } | undefined)[] = [{ cost: 0, lines: [] }];
      for (let l = 1; l <= max; l++) {
        const next: typeof row = [];
        for (let i = 0; i < n; i++) {
          const at = row[i];
          if (!at) continue;
          for (let j = i + 1; j <= n && wide[i][j] !== undefined && wide[i][j] <= fit; j++) {
            const slack = 1 - wide[i][j] / fit;
            const c = at.cost + cost[i][j] + RAGGED_COST * slack * slack;
            if (!next[j] || c < next[j]!.cost) next[j] = { cost: c, lines: [...at.lines, [i, j]] };
          }
        }
        const end = next[n];
        const total = end ? end.cost + loss + lineCosts(l) : Infinity;
        if (end && (!best || total < best.cost - 1e-9)) best = { cost: total, size, lines: end.lines.map(([i, j]) => text(i, j)) };
        row = next;
      }
    }
    if (!best) return null;
    if (best.lines.every((l) => measure(l, best!.size) <= o.maxWidth * 1.0005)) return best;
  }
  return null;
}

/** Narrowest width that still gives the same number of lines, so lines come out evenly long. */
function balance(tokens: Token[], size: number, maxWidth: number, count: number, measure: Measure): string[] | null {
  if (count < 2) return null;
  let lo = maxWidth * 0.4;
  let hi = maxWidth;
  let best: string[] | null = null;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const lines = wrap(tokens, size, mid, measure);
    if (lines && lines.length <= count) {
      best = lines;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

/** Cuts a line so that it fits with a trailing "…", preferably at a word boundary. */
export function ellipsize(line: string, size: number, maxWidth: number, measure: Measure): string {
  const base = line.replace(/-$/, '');
  if (measure(base + ELLIPSIS, size) <= maxWidth) return base + ELLIPSIS;
  const chars = [...base];
  let n = chars.length;
  while (n > 0 && measure(chars.slice(0, n).join('').trimEnd() + ELLIPSIS, size) > maxWidth) n--;
  let cut = chars.slice(0, n).join('');
  const space = cut.lastIndexOf(' ');
  if (space > cut.length * 0.6) cut = cut.slice(0, space);
  return cut.trimEnd().replace(/[-–,;:]$/, '') + ELLIPSIS;
}

function finish(lines: string[], size: number, lh: number, measure: Measure, truncated: boolean): FittedText {
  const width = Math.max(0, ...lines.map((l) => measure(l, size)));
  return { size, lines, truncated, width, height: lines.length * size * lh, lineHeight: lh };
}

/** Largest size (≤ maxSize) at which a single line fits into maxWidth; at least minSize. */
export function fitLine(text: string, measure: Measure, maxWidth: number, maxSize: number, minSize = 0): number {
  if (!text) return maxSize;
  const w = measure(text, maxSize);
  if (w <= maxWidth || w <= 0) return maxSize;
  return Math.max(minSize, (maxSize * maxWidth) / w);
}
