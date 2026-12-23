import { describe, expect, it } from 'vitest';
import { sdWords } from '../../src/core/tonuino/sdwords';

describe('„SD-Karte“ for the memory card, „Karte“ for the NFC card (Prüfung 22.12. T1)', () => {
  it.each([
    ['Dateien auf der Karte sind schreibgeschützt', 'Dateien auf der SD-Karte sind schreibgeschützt'],
    ['01/003.mp3 gibt es nicht mehr. Karte neu einlesen.', '01/003.mp3 gibt es nicht mehr. SD-Karte neu einlesen.'],
    ['Beim Kopieren wurde die Karte zu früh herausgezogen.', 'Beim Kopieren wurde die SD-Karte zu früh herausgezogen.'],
    ['den kleinen Schalter an der Seite der Karte nach oben schieben, Karte neu einstecken.', 'den kleinen Schalter an der Seite der SD-Karte nach oben schieben, SD-Karte neu einstecken.'],
    ['Kommt mit dem nächsten Paket auf die Karte.', 'Kommt mit dem nächsten Paket auf die SD-Karte.'],
  ])('%s', (from, to) => expect(sdWords(from)).toBe(to));

  it.each([
    'Eine Karte für diesen Ordner spielt nichts ab.',
    'Karten, die einen bestimmten Titel abspielen, zeigen danach auf andere Titel.',
    'Danach die Karte neu beschreiben.',
    'Auf der SD-Karte sind nur noch 3 MB frei.',
  ])('leaves „%s“ alone', (t) => expect(sdWords(t)).toBe(t));
});
