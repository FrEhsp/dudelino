/**
 * Text from tags as it was meant: "Ãœber" was "Über", written as UTF-8 by one
 * program and read as Latin-1 by the next; several values in one field come
 * with a zero character between them.
 */

/** What Windows-1252 has in place of the control characters 0x80–0x9F. */
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

/** The text whose UTF-8 bytes were read as Latin-1 or Windows-1252; undefined when it is no such text. */
function misread(s: string): string | undefined {
  // The start of a two- to four-byte character and what follows it.
  if (!/[Â-ô][\u0080-¿€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/.test(s)) return undefined;
  let url = '';
  for (const c of s) {
    const at = CP1252.indexOf(c);
    const byte = at >= 0 ? 0x80 + at : c.charCodeAt(0);
    if (c.length > 1 || byte > 0xff) return undefined;
    url += `%${byte.toString(16).padStart(2, '0')}`;
  }
  try {
    return decodeURIComponent(url);
  } catch {
    return undefined; // no UTF-8: it was meant like that
  }
}

/** "Ãœber" → "Über" (also when it went wrong twice), "Eins\0Zwei" → "Eins / Zwei". */
export function fixTagText(s: string, between = ' / '): string {
  return fixMisread(s.split('\0').map((v) => v.trim()).filter(Boolean).join(between));
}

/** Only the wrong letters: "Ãœber" → "Über". */
export function fixMisread(s: string): string {
  let t = s;
  for (let i = 0; i < 2; i++) {
    const meant = misread(t);
    if (meant === undefined) break;
    t = meant;
  }
  return t;
}
