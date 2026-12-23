/**
 * What a sticker says, tidied like the inlay of a real cassette (Frank 17.11.2026, Fable per card: 27 of 31 weak
 * stickers lost their points on the text, not the colour). Real tapes (Europa, Karussell, Kiddinx, Jumbo, modern
 * CDs) put the series or the figure on the spine, never a label, a genre or a composer, and keep the title short:
 * no "Das Hörspiel", no catalogue numbers. Only the title and artist that came with the files go through here; a
 * title or spine written for the sticker stays as it is.
 */

/** Artists that are a label, a shop or a genre, not a name to print. */
const NOT_A_NAME = /^(kinder[- ]?hörspiele?|hörspiele?|hörbuch|hörbücher|kinderlieder|kinder ?musik|märchen|various artists?|diverse( interpreten)?|verschiedene( interpreten)?|unknown artist|unbekannt|mattel|lemniscaat|universal music.*|sony music.*|edel.*|europa|karussell|kiddinx|jumbo|lübbe audio|der audio verlag|oetinger audio|argon hörbuch|silberfisch|igel records|tonies|amazon.*)$/i;
/** Endings of streaming artist names that are not part of the name. */
const ARTIST_TAIL = /\s+(deutsch|\(de\)|- topic|official|offiziell)$/i;

/** Parts of a title that only say what kind of thing it is. */
const GENERIC = [
  /^(das |die )?(original[- ])?hörspiele?( zu[mr]? (film|serie|kinofilm|buch))?$/i,
  /^(die )?hörspiele?$/i,
  /^(das )?hörbuch$/i,
  /^hörspielklassiker$/i,
  /^(ungekürzte|gekürzte|autorisierte) (lesung|lesefassung)$/i,
  /^neue hörspielfassung$/i,
  /^(das )?liederalbum$/i,
  /^(original[- ])?soundtrack.*$/i,
  /^the album$/i,
  // What a video title adds ("… - Kinderlieder"); a title that says only this keeps it.
  /^(kinderlieder|kinderlied)( zum mitsingen)?$/i,
  // A radio station's own play ("Die kleine Hexe - Das WDR-Hörspiel").
  /^(das )?(wdr|ndr|swr|mdr|hr|br|rbb|rb|sr|srf|orf|ard|dlf)[- ]hörspiel$/i,
];
const isGeneric = (s: string) => GENERIC.some((r) => r.test(s.trim().replace(/[.!]+$/, '')));

/**
 * A full stop with a space after it ends a piece ("Mio, mein Mio. Hörspielklassiker"), but not after a shortened word
 * ("Weihnachtsmann & Co. KG", "Dr. Brumm", "Nr. 5", "z. B."), an initial ("J. R. R. Tolkien") or in "Das 2. Liederalbum".
 */
const STOP = /(?<!(?:^|[\s(])(?:\p{L}|co|dr|nr|st|prof|dipl|ing|hr|fr|frl|mr|mrs|ms|jr|sr|bd|vol|ep|tl|ca|bzw|usw|etc|inkl|evtl|feat|ft|vgl|abt))(?<!(?:^|\s)(?:der|die|das|den|dem|des|zum|zur|im|am|vom|beim|ein|eine|ihr|sein|mein)\s\d{1,3})\.\s+(?=\S)/iu;

/** Between two pieces of a title; "Conni & Co. Das Hörspiel" ends after "Co." all the same. */
const PIECES = new RegExp(`\\s+[-–|]\\s+|\\s*:\\s+|(?<=\\sco\\.)\\s+(?=(?:das |die )?(?:original[- ])?(?:hörspiel|hörbuch))|${STOP.source}`, 'iu');

/** Leading clutter: "001/", "Teil 5:", "Folge 12:", "Hörspiele:", "Nach einer Figurenwelt von Janosch." */
const LEAD = [/^\d{1,4}\s*\/\s*/, /^(teil|folge|episode|band)\s+(\d{1,4})\s*[:.-]\s*/i, /^hörspiele?\s*:\s*/i, /^nach (einer figurenwelt|einer idee|dem buch|den büchern) von [^.]+\.\s*/i];

/** A piece that is only an episode mark: "Episode 7", "Folge 1 & 2", "Teil 3", "Hörspiele 1". */
const MARK = /^(?:folge|teil|episode|band|cd|hörspiele?)\s*(\d{1,4})(?:\s*(?:&|und|-|–|\/)\s*\d{1,4})?\.?$/i;
/** A series with its number: "Petronella Apfelmus, Teil 7". */
const SERIES_MARK = /^(.+?)[,\s]+(?:folge|teil|episode|band)\s+(\d{1,4})$/i;
/** Whose stories they are: "Hörbücher von Kuh Lieselotte". */
const ABOUT = /^(?:hörbücher|hörspiele|lieder|geschichten|abenteuer) (?:von|mit|über) (.+)$/i;
/** "… und weitere Geschichten" only says there is more. */
const MORE_TAIL = /\s+(?:und|\+) (?:(?!und\b)\p{L}+ ){0,4}(?:weitere|andere) (?:\p{L}+ ){0,3}(?:geschichten|märchen|lieder|abenteuer|hörspiele|songs|folgen)(?: (?:für|zum|zur|von) .*)?$/iu;
/** A kind of book or record, never the name of a work. */
const GENERIC_WORK = /^(?:adventskalender|weihnachtsgeschichten|gute-nacht-geschichten|einschlafgeschichten|kinderlieder|weihnachtslieder|hörspiel-?box|sammelbox|best of)$/i;

export interface Wording {
  title: string;
  /** The artist to print, or undefined when it is a label or genre. */
  artist?: string;
  /** The work or series the title starts with ("Momo", "Thomas und seine Freunde"), when it has one. */
  work?: string;
  /** An episode number found in the title ("Teil 5:", "001/"). */
  episode?: number;
  /** That number as the title wrote it ("Folge 38", "Teil 5"), so a sticker can still say it; not for a file's counter ("001/"). */
  episodeText?: string;
}

/** "folge" → "Folge", "cd" → "CD"; a word that is no counter of its own ("Hörspiele 1") → "Folge". */
const COUNT_WORD: Record<string, string> = { folge: 'Folge', teil: 'Teil', episode: 'Folge', band: 'Band', cd: 'CD' };
const counted = (word: string | undefined, number: string) => `${COUNT_WORD[word?.toLowerCase() ?? ''] ?? 'Folge'} ${number.replace(/^0+(?=\d)/, '')}`;

const fold = (s: string) => s.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '');

/** A title and artist as streaming services and tags give them, tidied for a sticker. */
export function tidyWording(title: string, artist?: string): Wording {
  let a = artist?.trim().replace(ARTIST_TAIL, '').trim();
  if (a && NOT_A_NAME.test(a)) a = undefined;
  // "(feat. Elena Becker)": a guest is not part of the title.
  let t = title.replace(/\s*[([](?:feat|ft)\.?\s[^)\]]*[)\]]/gi, '').trim() || title.trim();
  let episode: number | undefined;
  let episodeText: string | undefined;
  // "Nach einer Figurenwelt von Janosch.": Janosch is the name the tape goes by.
  const by = t.match(/^nach (?:einer figurenwelt|einer idee|dem buch|den büchern) von ([^.]+)\./i)?.[1]?.trim();
  for (let again = true; again; ) {
    again = false;
    for (const r of LEAD) {
      const m = t.match(r);
      if (m && t.length > m[0].length + 2) {
        const n = m[0].match(/\d+/);
        if (n && episode === undefined) {
          episode = Number(n[0]);
          const word = m[0].match(/^(teil|folge|episode|band)\b/i)?.[1];
          if (word) episodeText = counted(word, n[0]);
        }
        t = t.slice(m[0].length).trim();
        again = true;
      }
    }
  }
  // Pieces between separators; generic ones go ("Momo - Das Hörspiel", "Mio, mein Mio. Hörspielklassiker"),
  // episode marks become the number ("Episode 7", "Folge 1 & 2", "Hörspiele 1"), a piece named twice stays once
  // (Hotzenplotz), and a piece that carries the number or says whose stories they are is the series
  // ("Petronella Apfelmus, Teil 7", "Hörbücher von Kuh Lieselotte"; Fable blind test 17.11.2026).
  let series: string | undefined;
  const parts: string[] = [];
  for (let p of t.split(PIECES).map((x) => x.trim()).filter(Boolean)) {
    let m = p.match(MARK);
    if (m) { if (episode === undefined) { episode = Number(m[1]); episodeText = counted(m[0].match(/^\p{L}+/u)?.[0], m[0].match(/\d.*\d|\d/)![0]); } continue; }
    m = p.match(SERIES_MARK);
    if (m) { if (episode === undefined) { episode = Number(m[2]); episodeText = counted(p.match(/(folge|teil|episode|band)\s+\d+$/i)?.[1], m[2]); } p = m[1].trim(); series ??= p; }
    m = p.match(ABOUT);
    if (m) { series ??= m[1].trim(); continue; }
    p = p.replace(MORE_TAIL, '').trim();
    if (p && !parts.some((q) => fold(q) === fold(p))) parts.push(p);
  }
  const kept = parts.filter((p) => !isGeneric(p));
  let work: string | undefined = by;
  if (series) {
    work = series;
    const rest = kept.filter((p) => fold(p) !== fold(series!));
    t = rest.join(' – ') || series;
  } else if (kept.length >= 2) {
    // "Adventskalender - Wintertraum in Gefahr" by Die drei !!!: a kind of book is no work, the artist names it.
    if (!GENERIC_WORK.test(kept[0])) work = kept[0];
    // "Jim Knopf - Jim Knopf und die Wilde 13": the rest already names the work.
    t = kept.slice(1).join(' – ');
  } else t = kept[0] ?? t;
  // "Karlsson vom Dach 1", "Pinocchio 1": the number is the episode, not part of the title.
  const tail = t.match(/^(.{3,}?\D)\s+(\d{1,3})$/);
  // A number that is part of a name stays ("Die Wilde 13", "Apollo 11").
  if (tail && episode === undefined && !/\b(wilde|apollo|nummer|nr\.?|zimmer|gleis|kapitel)$/i.test(tail[1].trim())) { t = tail[1].trim(); episode = Number(tail[2]); episodeText = counted(undefined, tail[2]); }
  // A list of episodes ("Was ist nur mit Dornwald los?, Blick in die Zukunft, Hilda in der Falle"): the first names the tape.
  const listed = t.split(/,\s+(?=\p{Lu})/u);
  if (listed.length >= 3 && listed.every((p) => p.split(/\s+/).length >= 2)) t = listed[0];
  // "Das Rennen nach Schloss Callan & Die besten Loks von Sodor": two stories, the first names the tape.
  const anded = t.split(/\s+&\s+(?=\p{Lu})/u);
  if (anded.length === 2 && anded.every((p) => p.split(/\s+/).length >= 3)) t = anded[0];
  t = t.replace(MORE_TAIL, '').trim();
  // "Rotkäppchen / Der Wolf und die sieben Geisslein / Die Eule": likewise.
  const slashed = t.split(/\s+\/\s+/);
  if (slashed.length >= 2) t = slashed[0];
  // A title that goes on from the name ("Hexe Lilli" + "stellt die Schule auf den Kopf").
  if (/^\p{Ll}/u.test(t) && a) t = `${a} ${t}`;
  // "ALFONS ZITTERBACKE" as written on a shop page: a name in capitals reads better as one.
  if (work && work === work.toUpperCase() && /\p{Lu}{4}/u.test(work)) work = work.toLowerCase().replace(/(^|\s|-)(\p{L})/gu, (_, s, c) => s + c.toUpperCase());
  // The artist that is the work itself ("Die Häschenschule" by "Die Häschenschule") is not printed twice.
  if (a && work && fold(a) === fold(work)) a = undefined;
  return { title: t || title.trim(), ...(a ? { artist: a } : {}), ...(work ? { work } : {}), ...(episode !== undefined ? { episode } : {}), ...(episodeText ? { episodeText } : {}) };
}

/** Longest name that still reads on the spine of a small sticker. */
const SPINE_MAX = 22;

/**
 * A name short enough for the spine, as real tapes shorten it: before a dash ("Robin Hood - Schlitzohr von
 * Sherwood"), else its last two words ("Die kleine Schnecke Monika Häuschen"), else the last ("Sommer-Bodenburg").
 */
export function spineName(name: string): string {
  let n = name.trim();
  if (n.length <= SPINE_MAX) return n;
  n = n.split(/\s+[-–|:]\s+/)[0].trim();
  if (n.length <= SPINE_MAX) return n;
  // "Thomas und seine Freunde": the figure before the „und“, not the tail.
  const head = n.split(/\s+(?:und|&)\s+/)[0].trim();
  if (head !== n && head.length >= 4 && head.length <= SPINE_MAX) return head;
  const words = n.split(/\s+/);
  const two = words.slice(-2).join(' ');
  if (words.length > 2 && two.length <= SPINE_MAX) return two;
  return words[words.length - 1];
}

/**
 * The spine of a tape whose artist is a label or missing, for a long title: its longest
 * capitalised word, the figure as a rule ("De Gruffalo in streektalen" → "Gruffalo"; Fable 17.11.2026: empty spine).
 */
/** Words that say what kind of thing it is, never the figure. */
const KIND_WORD = /^(geschichten|gute-nacht-geschichten|hörspiele?|hörbuch|lieder|märchen|abenteuer|folge|teil|band|musik|album|soundtrack|lesung|kinder)$/i;
export function spineFromTitle(title: string): string | undefined {
  const t = title.trim();
  if (!t) return undefined;
  // A short title stands alone: the same words again on the spine and under it would only repeat it.
  if (t.length <= SPINE_MAX) return undefined;
  const words = t.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}-]/gu, '')).filter((w) => /^\p{Lu}/u.test(w) && w.length > 3 && w.length <= SPINE_MAX && !KIND_WORD.test(w));
  return words.sort((a, b) => b.length - a.length)[0];
}

/**
 * The spine of a real tape names the work or the figure (Urmel, Momo, Die Maus), not an author, composer or
 * speaker (Fable 17.11.2026, measured against real tapes): the work, else a title short enough to be that name,
 * else the artist, else the longest capitalised word of a long title.
 */
export function spineFor(w: Wording, music = false, known?: string): string | undefined {
  // An author who is the brand on real tapes (Astrid Lindgren, Janosch) stays.
  if (w.artist && BRAND_AUTHORS.test(w.artist.trim())) return spineName(w.artist);
  // A known series or figure (Die Sendung mit der Maus, Thomas & seine Freunde), also over a film's composer;
  // without a note like "(Disney)".
  let k = known?.replace(/\s*\([^)]*\)\s*$/, '').trim();
  // A known author, not a figure (Max Kruse for Urmel): the title names the tape when it is short.
  if (k && w.artist && fold(k) === fold(w.artist) && w.title.trim().length <= SPINE_MAX + 4) k = undefined;
  if (k) return k.length <= SPINE_MAX + 4 ? k : spineName(k);
  if (w.work) return spineName(w.work);
  // Music: the singer is the name in the shelf (Rolf Zuckowski, Detlev Jöcker; Frank 17.11.2026).
  if (music && w.artist) return spineName(w.artist);
  // An author who is the brand on real tapes (Astrid Lindgren, Janosch) stays.
  if (w.artist && BRAND_AUTHORS.test(w.artist.trim())) return spineName(w.artist);
  // "Karlsson vom Dach 1": the number is the folge's, the spine names the work.
  const t0 = w.title.trim().replace(/\s+\d{1,3}$/, '');
  if (t0 !== w.title.trim()) w = { ...w, title: t0 };
  // A series as artist (Teufelskicker, Hui Buh, Kommissar Kugelblitz) names the tape; a person (author, composer) does not.
  if (w.artist && (w.episode !== undefined || !isPerson(w.artist))) return spineName(w.artist);
  const t = w.title.trim();
  // A title a little over the spine's length ("Die Sendung mit der Maus") is still the name, set a breath smaller.
  if (t && t.length <= SPINE_MAX + 4) return t;
  return spineFromTitle(t) ?? (w.artist ? spineName(w.artist) : undefined);
}

/** Authors whose name is the brand on real tapes and CDs. */
const BRAND_AUTHORS = /^(astrid lindgren|janosch|michael ende|otfried preu(ß|ss)ler|cornelia funke|paul maar|kirsten boie|enid blyton|erich k(ä|ae)stner|james kr(ü|ue)ss|ellis kaut|roald dahl|gebr(ü|ue)der grimm|hans christian andersen|wilhelm busch)$/i;

/** First names common among authors, composers and speakers of children's audio; a name starting so is a person. */
const FIRST_NAMES = new Set(
  ('max moritz detlev eric erich christoph christian michael astrid hans simon angela lyman frank florian matthias egon tim ' +
    'andreas thomas peter paul otfried cornelia kirsten kirsten paul maja anna julia katharina rolf rolfs fredrik ulrich ' +
    'heinz heinrich ingrid ilse jan janosch jens jörg jürgen karl klaus kurt lars ludwig marc marco marcus mark markus ' +
    'martin nina oliver otto ralf reinhard robert rudolf sabine sandra stefan stephan susanne sven torsten uwe volker ' +
    'walter werner wilhelm wolfgang dirk david daniel benjamin bernd boris claudia dieter edith elke enid erika eva ' +
    'franz friedrich gabriele georg gerhard gisela gudrun günter gunter hannah helga helmut herbert horst ingo joachim ' +
    'johann johannes josef judith julian kai karin katja lena leo lisa lukas manfred maria marie michaela monika ' +
    'nadine nicole norbert patrick petra rainer renate richard roland sarah sebastian stefanie tanja ute vera ' +
    'cornelia kerstin mira lea lotte margit margret rüdiger siegfried til tilman ursula volkmar wieland hermann ' +
    'james john roald julia axel bastian marcel lutz achim').split(' '),
);
/** Whether a name reads as a person's: two to four words, the first a common first name ("Max Kruse", "Lyman Frank Baum"). */
export function isPerson(name: string): boolean {
  // An orchestra, a choir or a cast ("Grobi und seine Freunde") performs; it is not the work either.
  if (/\b(orchestra|orchester|ensemble|chor|choir|band|und seine freunde|und ihre freunde)\b/i.test(name)) return true;
  const words = name.trim().split(/\s+/);
  return words.length >= 2 && words.length <= 4 && FIRST_NAMES.has(words[0].toLowerCase());
}
