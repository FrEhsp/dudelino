/**
 * Where every wire of the Lötplan comes from, and how sure it is.
 *
 * Each wire names one or more Belege (proofs) by id. Most ids are the ids
 * of the checked notes of the build assistant (bauassistent/geprueft/*.json:
 * cl-…, oas-…, aio-…, ap-…), which cite the TNG source, data sheets, the
 * official guides and forum posts word for word. A few are our own: the
 * print on Frank's Classic v1.7 board (photos of 09.10.2026) and plain
 * physics (Ohm's law).
 *
 * Levels, as the app shows them:
 * - geprueft: from the firmware source, a data sheet, the maker's guide or
 *   the print on the board (notes: "belegt").
 * - nachsehen: very likely, but only from forum reports or derived; the
 *   wire list says "vor dem Löten nachsehen" (notes: "wahrscheinlich").
 * - ungeprueft: not proven (notes: "unsicher"). Drawn in pencil, dashed,
 *   with a "?" (0.6): visible, never shown as certain; the box under the
 *   steps says what is missing and what would prove it.
 *
 * `gegenprobe` is the second, independent pass of 0.3 (13.10.2026): every
 * proof checked again, trying to refute it. For pins: the line in TNG's
 * constants.hpp read again (tests/workshop/tngpins.test.ts does that on
 * every test run). For the notes: confidence and check result read again
 * from the JSON (script in the hand-over of 0.3), plus a look at what the
 * proof really covers. Where the pass found a gap, the level went down.
 *
 * The sixth check (13.11.2026, notes in belegung/herleitung.md) turned the
 * warnings into answers: where the data sheet, the schematic or the TNG
 * source decide it, `quelle` says the answer and why in a few sentences,
 * the level is "geprueft", and `gegenprobe` is one short measurement. What
 * no source decides stays "nachsehen" and `quelle` says why in one sentence.
 */

export type Stufe = 'geprueft' | 'nachsehen' | 'ungeprueft';

export interface Beleg {
  /** Short citation for the wire list. */
  quelle: string;
  /**
   * Why a wire is not sure, in plain words for the page, without file names
   * and lines of the firmware code (audit R3 Lötplan 3). Missing: `quelle`
   * says it plainly already. Only for proofs that are not „geprueft“.
   */
  warum?: string;
  stufe: Stufe;
  /** What the second pass found. */
  gegenprobe: string;
  /**
   * The ids in bauassistent/geprueft/*.json this proof stands for (when they
   * differ from its own id); empty: not from the notes (our own photo, physics).
   * The level may be weaker than the notes, never stronger
   * (tests/workshop/loetplan-belege.test.ts).
   */
  json?: readonly string[];
}

const TNG = 'Zeile in TNG constants.hpp nachgelesen, im richtigen #if-Zweig (Test tngpins)';
const JSON_OK = (c: string) => `geprueft-Notiz: ${c}, Prüfung bestätigt`;

export const BELEGE = {
  /* ------------------------------------------------ our own: the Classic v1.7 board */
  'v17-foto-rfid': {
    quelle: 'Aufdruck der Classic-Platine v1.7 neben der Kartenleser-Leiste: 3V3 RST GND IRQ SO SI SCK SDA (Fotos von Franks Platine)',
    stufe: 'geprueft',
    gegenprobe: 'Foto classic-v17-oben-1 selbst angesehen: Aufdruck und Reihenfolge stimmen, 3V3 liegt außen wie bei voss.earth.',
    json: [],
  },
  'v17-so-si': {
    quelle: 'SO und SI sind die SPI-Namen aus Sicht des Lesers: SO = Ausgang des Lesers = MISO, SI = MOSI. Die Leiste ist die gespiegelte Reihenfolge des RC522-Moduls (SDA SCK MOSI MISO IRQ GND RST 3.3V), voss.earth: „1:1“ verbinden; dazu: SPI-Namensregel (SO = Ausgang des Lesers = MISO, SI = Eingang = MOSI) und Platz für Platz die gespiegelte Modulreihenfolge der AiO-FAQ; MFRC522-README Nano v3: MOSI D11, MISO D12',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'v17-foto-links': {
    quelle: 'Aufdruck der Classic-Platine v1.7, linke Leiste: A0 … A7, GND, GND, D8, D7, D6, D5, GND und eine GND-Spalte neben A0–A5 (Fotos); Forum 2463 #147',
    stufe: 'geprueft',
    gegenprobe: 'Foto selbst angesehen; 2463 #147 („A0 - A7 | GND | GND | D8 - D5“) laut geprueft-Notiz wörtlich.',
    json: [],
  },
  'v17-foto-audio': {
    quelle: 'Aufdruck der Classic-Platine v1.7, Audio-Leiste: 5V GND GND R L + − (Fotos)',
    stufe: 'geprueft',
    gegenprobe: 'Foto selbst angesehen, 7 Lötaugen wie in den 3D-Daten (TU_CLASSIC_V1.7).',
    json: [],
  },
  'v17-5v': {
    quelle: '5V der Audio-Leiste als Einspeisepunkt für 5 V: nur im Schaltplanbild der Platine (Forum 14305 #54), nicht als Text belegt; dazu: Forum 8763 #12 („Über die Pins 5V und GND an der Lautsprecherleiste oben, habe ich die 5V geschaltet“) und #13 (Moderator: „Das sollte immer bevorzugt werden“); Forum 2463 #147 (Leiste 5V | GND | GND | DAC R | DAC L | Speaker + | Speaker −) und #86; Aufdruck „5V“ auf Franks Platine',
    stufe: 'geprueft',
    gegenprobe: 'Vierte Prüfung 28.10.2026 mit freiem Netz: Datenblatt, Hersteller und Forum selbst gelesen, Widerlegung gescheitert (belege-pruefung/runde2.json)',
    json: [],
  },
  'v17-r7': {
    quelle: 'R7 (1 kΩ in der Leitung D3 → RX) sitzt als SMD-Widerstand auf der Platine (Foto; cp-v03; Forum 8624, 13973)',
    stufe: 'geprueft',
    gegenprobe: 'Aufdruck R7 auf dem Foto gesehen.',
    json: [],
  },
  'schalter-rot': {
    quelle:
      'USB 2.0, Tabelle 6-1, „Typical Wiring Assignment“: Rot +5 V (VBUS), Weiß D−, Grün D+, Schwarz GND. Die Farben sind üblich, aber nicht vorgeschrieben: Bei manchen Kabeln ist Schwarz das Plus (Forum 952 #19, #27). Darum vor dem Löten die Ader mit 5 V messen; nur sie geht durch den Schalter (14673 #15, Erfolg #16).',
    stufe: 'nachsehen',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Powerbank an, rote Messspitze an die Ader, schwarze an die andere: +5 V ohne Minus in der Anzeige.',
    json: [],
  },
  'schalter-mitte': {
    quelle:
      'Bei einpoligen Umschaltern (SPDT, ON-ON) ist das mittlere Beinchen der gemeinsame Anschluss (Adafruit 3221: „SPDT 3 Terminal ON-ON“). Als Hauptschalter einen Kippschalter mit mindestens 2 A nehmen: Die Box zieht in der Spitze um 1 A. Ein beleuchteter Wippschalter mit 3 Beinchen ist kein Umschalter (Forum 1390 #14).',
    stufe: 'geprueft',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: In Stellung „an“ piept es zwischen der Mitte und dem benutzten äußeren Beinchen.',
    json: [],
  },
  usb: {
    quelle: 'voss.earth/tonuino: „Stromversorgung per USB Kabel mit Netzteil oder Powerbank“ (cl-v23, cp-v07)',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
    json: ['cl-v23', 'cp-v07'],
  },

  /* ------------------------------------------------ Classic, wired by hand (classic.json) */
  'cl-v01': {
    quelle: 'TNG constants.hpp:585 (dfPlayer_receivePin = 2), TNG-Schaltplan',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v02': {
    quelle: 'TNG constants.hpp:586 (dfPlayer_transmitPin = 3), Schaltplan: 1 kΩ zu RX; Datenblatt FN-M16P S. 20',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v03': {
    quelle: 'TNG constants.hpp:590 (dfPlayer_busyPin = 4); Datenblatt FN-M16P S. 4',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v04': {
    quelle: 'TNG-Schaltplan: Nano +5V → DFPlayer VCC; Datenblatt FN-M16P S. 3',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'cl-v05': {
    quelle: 'TNG-Schaltplan: Nano GND → DFPlayer GND (Pin 10)',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'cl-v06': {
    quelle: 'TNG-Schaltplan: DFPlayer SPK_1 → Lautsprecher; Datenblatt Fig. 5-4',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'cl-v07': {
    quelle: 'TNG-Schaltplan: DFPlayer SPK_2 → Lautsprecher; Datenblatt Fig. 5-4',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'cl-v08': {
    quelle: 'TNG-Schaltplan: Nano 3V3 → RC522 3.3V; NXP-Datenblatt MFRC522: 2,5–3,6 V',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'cl-v09': {
    quelle: 'TNG-Schaltplan: Nano GND → RC522 GND',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'cl-v10': {
    quelle: 'TNG constants.hpp:576 (mfrc522_RSTPin = 9)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v11': {
    quelle: 'TNG constants.hpp:577 (mfrc522_SSPin = 10)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v12': {
    quelle: 'Hardware-SPI des Nano: D11 = MOSI (Arduino-Datenblatt A000005), TNG-Schaltplan',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'cl-v13': {
    quelle: 'Hardware-SPI des Nano: D12 = MISO (Arduino-Datenblatt A000005), TNG-Schaltplan',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'cl-v14': {
    quelle: 'Hardware-SPI des Nano: D13 = SCK (Arduino-Datenblatt A000005), TNG-Schaltplan',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'cl-v15': {
    quelle: 'TNG-Schaltplan: IRQ des Lesers unbeschaltet; TNG nutzt nur RST und SS (constants.hpp:576–577)',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'cl-v16': {
    quelle: 'TNG constants.hpp:552 (buttonPausePin = A0), :569 activeLow',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v17': {
    quelle: 'TNG constants.hpp:565 (buttonUpPin = A1, 3 Tasten)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v18': {
    quelle: 'TNG constants.hpp:566 (buttonDownPin = A2, 3 Tasten)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v19': {
    quelle: 'TNG-Schaltplan: zweiter Kontakt aller Tasten an GND; Tasten schalten gegen Masse (activeLow)',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'cl-v20a': {
    quelle: 'TNG constants.hpp:562 (buttonFourPin = A1 = Lauter, 5 Tasten)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v20b': {
    quelle: 'TNG constants.hpp:563 (buttonFivePin = A2 = Leiser, 5 Tasten)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v20c': {
    quelle: 'TNG constants.hpp:560 (buttonUpPin = A3 = Vor, 5 Tasten)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v20d': {
    quelle: 'TNG constants.hpp:561 (buttonDownPin = A4 = Zurück, 5 Tasten)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-v21': {
    quelle: 'Forum 14260 #2, 6179 #23: Elko am DFPlayer zwischen VCC und GND; dazu: Datenblatt FN-M16P S. 3: Pin 1 VCC, Pin 7 und 10 GND; Forum 14905 #2 unabhängig: „zwischen Vcc und GND des DF-Players“',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },

  /* ------------------------------------------------ sound and power (optionen-audio-strom.json) */
  'oas-v03': {
    quelle: 'voss.earth: Lautsprecher an + und − der Audio-Leiste; Forum 2463 #147; dazu: Aufdruck + und − an den zwei rechten Lötaugen der Audio-Leiste auf Franks Platine (Foto)',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'oas-v10': {
    quelle: 'Forum 2463 #149: „Du schließt die 5 Kabel 1:1 von rechts an die TonUINO Platine an“ (G DR DL SK SK, #138); dazu: Aufdruck der Audio-Leiste auf Franks Platine (5V GND GND R L + −) passt Name für Name zu G DR DL SK SK; DFPlayer-Datenblätter: DAC_R, DAC_L, SPK1/SPK2',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'oas-v14': {
    quelle: 'Forum 2463 #15, #149: Lautsprecher an „Speaker“ der Kopfhörerplatine; dazu: Forum 2463 #15, #107 („2er Header“), #149, #151 übereinstimmend',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'oas-v15': {
    quelle: 'Forum 2463 #105, #107: GND des DFPlayer (Pin 7, zwischen SPK_1 und SPK_2) an G; dazu: DFPlayer-Mini-Handbuch Tabelle 2.2 und FN-M16P S. 3: Pin 7 GND; Voss-Schaltplan',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'oas-v16': {
    quelle: 'Forum 2463 #107, #172: DAC_R (Pin 4) an DR; dazu: DFPlayer-Mini-Handbuch und FN-M16P: Pin 4 DAC_R',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'oas-v17': {
    quelle: 'Forum 2463 #107, #172: DAC_L (Pin 5) an DL; dazu: DFPlayer-Mini-Handbuch und FN-M16P: Pin 5 DAC_L',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'oas-v18': {
    quelle: 'Forum 2463 #107: SPK_1 und SPK_2 an die beiden SK; dazu: DFPlayer-Mini-Handbuch und FN-M16P: Pin 6 SPK2, Pin 8 SPK1 (Vorzeichen in den Datenblättern uneinheitlich, für einen Lautsprecher egal)',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'oas-v30': {
    quelle: 'Pololu Nr. 2808: VIN = Eingang; Forum 6179 #106 (rot = Plus, 1-A-Sicherung)',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt (korrigiert)'),
  },
  'oas-v31': {
    quelle: 'Pololu-Produktbild: GND neben VIN; dazu: Pololu-Forum 17094 (Pololu-Mitarbeiterin zur Mini-LV 2808): Masse vom USB an die GND-Pads unter VIN',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'oas-v32': {
    quelle: 'Forum 2099 #8: „VOUT → 5V“ (VIN durchgestrichen); dazu: Arduino-Nano-Datenblatt: VIN 7–12 V, 5V-Pin für geregelte 5 V; Pololu 2808: VOUT = geschalteter Ausgang',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'oas-v33': {
    quelle: 'Pololu-Produktseite: gemeinsame Masse; dazu: Pololu-Produktseite und Pololu-Forum 17094: GND-Pads durchverbunden, geschaltet wird nur das Plus',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'oas-v34': {
    quelle: 'TNG constants.hpp:602 (shutdownPin = 7, beim Abschalten HIGH); Forum 14305 #54',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'oas-v35': {
    quelle: 'Forum 14305 #54: „Den GND von der Pause-Taste legst Du an Anschluss A vom Pololu“; dazu: Pololu 2808 Produktseite: „Connect through momentary switch to ground for on-only operation“, OFF schaltet aus; Forum 2099 #1 (Schaltplan: Play/Pause zwischen A0 und Pololu A, OFF an D7) und #115 (Praxistest: „Beim ersten Druck wird der Tonuino angeschalten, bei jedem weiteren Druck funktioniert die Taste als Start/Stop“)',
    stufe: 'nachsehen',
    warum: 'Nur aus dem Forum. Pololu beschreibt A gegen Masse, nicht gegen einen Arduino-Pin.',
    gegenprobe: 'Vierte Prüfung 28.10.2026 mit freiem Netz: Datenblatt, Hersteller und Forum selbst gelesen, Widerlegung gescheitert (belege-pruefung/runde2.json)',
    json: [],
  },
  'oas-v60': {
    quelle: 'Forum 96 #146: SPK_1 an Pin 5 der Buchse FC68129; dazu: Cliff-Datenblatt „3.5mm 4 Pole Jack Sockets“ FC68125–FC68129: Pin 1 Hülse (Masse), 3 Spitze (links), 4 Ring (rechts), 6 öffnet gegen 4, 5–7 eigener Öffner ohne Verbindung zu den anderen; Forum 96 #145',
    stufe: 'geprueft',
    gegenprobe: 'Vierte Prüfung 28.10.2026 mit freiem Netz: Datenblatt, Hersteller und Forum selbst gelesen, Widerlegung gescheitert (belege-pruefung/runde2.json)',
    json: [],
  },
  'oas-v61': {
    quelle: 'Forum 96 #146: Pin 7 der Buchse weiter zum Lautsprecher; dazu: Cliff-Datenblatt „3.5mm 4 Pole Jack Sockets“ FC68125–FC68129: Pin 1 Hülse (Masse), 3 Spitze (links), 4 Ring (rechts), 6 öffnet gegen 4, 5–7 eigener Öffner ohne Verbindung zu den anderen; Forum 96 #145',
    stufe: 'geprueft',
    gegenprobe: 'Vierte Prüfung 28.10.2026 mit freiem Netz: Datenblatt, Hersteller und Forum selbst gelesen, Widerlegung gescheitert (belege-pruefung/runde2.json)',
    json: [],
  },
  'oas-v62': {
    quelle: 'Forum 96 #146: DAC_L an Pin 3; dazu: Cliff-Datenblatt „3.5mm 4 Pole Jack Sockets“ FC68125–FC68129: Pin 1 Hülse (Masse), 3 Spitze (links), 4 Ring (rechts), 6 öffnet gegen 4, 5–7 eigener Öffner ohne Verbindung zu den anderen; Forum 96 #145',
    stufe: 'geprueft',
    gegenprobe: 'Vierte Prüfung 28.10.2026 mit freiem Netz: Datenblatt, Hersteller und Forum selbst gelesen, Widerlegung gescheitert (belege-pruefung/runde2.json)',
    json: [],
  },
  'oas-v63': {
    quelle: 'Forum 96 #146: DAC_R an Pin 4; dazu: Cliff-Datenblatt „3.5mm 4 Pole Jack Sockets“ FC68125–FC68129: Pin 1 Hülse (Masse), 3 Spitze (links), 4 Ring (rechts), 6 öffnet gegen 4, 5–7 eigener Öffner ohne Verbindung zu den anderen; Forum 96 #145',
    stufe: 'geprueft',
    gegenprobe: 'Vierte Prüfung 28.10.2026 mit freiem Netz: Datenblatt, Hersteller und Forum selbst gelesen, Widerlegung gescheitert (belege-pruefung/runde2.json)',
    json: [],
  },
  'oas-v64': {
    quelle: 'Forum 96 #146: GND (Pin 7 des DFPlayer) an Pin 1; dazu: Cliff-Datenblatt „3.5mm 4 Pole Jack Sockets“ FC68125–FC68129: Pin 1 Hülse (Masse), 3 Spitze (links), 4 Ring (rechts), 6 öffnet gegen 4, 5–7 eigener Öffner ohne Verbindung zu den anderen; Forum 96 #145',
    stufe: 'geprueft',
    gegenprobe: 'Vierte Prüfung 28.10.2026 mit freiem Netz: Datenblatt, Hersteller und Forum selbst gelesen, Widerlegung gescheitert (belege-pruefung/runde2.json)',
    json: [],
  },

  /* ------------------------------------------------ extras on the Classic and Every (optionen-bedienung.json) */
  'cl-enc-clk': {
    quelle: 'TNG constants.hpp:209 (rotaryEncoderClkPin = A3); Pull-ups sitzen auf dem Modul',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
    json: ['cl-enc-clk', 'ev-enc-clk'],
  },
  'cl-enc-dt': {
    quelle: 'TNG constants.hpp:210 (rotaryEncoderDtPin = A4)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
    json: ['cl-enc-dt', 'ev-enc-dt'],
  },
  'cl-enc-gnd': {
    quelle: 'KY-040: GND an Masse',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
    json: ['cl-enc-gnd', 'ev-enc-gnd'],
  },
  'cl-enc-plus': {
    quelle: 'KY-040: + versorgt die Pull-up-Widerstände des Moduls; TNG schaltet keine eigenen ein (constants.hpp:214, rotaryEncoderPullUp = false); dazu: TNG rotary_encoder.cpp init(): pinMode(…, rotaryEncoderPullUp ? INPUT_PULLUP : INPUT) mit constants.hpp:214 = false; KY-040-Schaltung mit Pull-ups an +',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'cl-enc-sw': {
    quelle: 'Forum: der Druckknopf (SW) des Drehknopfs parallel zur Play/Pause-Taste an A0; TNG wertet SW nicht eigens aus; dazu: TNG constants.hpp:552 buttonPausePin = A0, :569 activeLow, buttons.cpp: interner Pull-up; SW schaltet gegen GND wie die Taste',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'cl-poti-s': {
    quelle: 'TNG constants.hpp:232 (potiPin = A3)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'cl-poti-gnd': {
    quelle: 'Forum 1732 #59: eine Seite an GND, die andere an 5V; welche, bestimmt die Drehrichtung; dazu: Arduino-Beispiel AnalogReadSerial: „outside pins to +5V and ground“',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'cl-poti-vcc': {
    quelle: 'Forum 1732 #59; der Nano misst 0–5 V (poti.cpp: maxLevel 1023); dazu: TNG poti.cpp maxLevel 1023, tonuino.cpp:188–195 (Classic ohne eigene Referenz, also 5 V)',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'cl-neo-din': {
    quelle: 'TNG constants.hpp:255 (neoPixelRingPin = D5); Adafruit: 300–500 Ω in die Datenleitung, nah am Ring',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
    json: ['cl-neo-din', 'ev-neo-din'],
  },
  'cl-neo-5v': {
    quelle: 'Ring an 5 V (Forum, Adafruit-Leitfaden); dazu: Adafruit-NeoPixel-Leitfaden und strandtest.ino: WS2812B-Ringe mit 5 V',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'cl-neo-gnd': {
    quelle: 'Ring an GND, gemeinsame Masse (Adafruit-Leitfaden)',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt (korrigiert)'),
    json: ['cl-neo-gnd', 'ev-neo-gnd'],
  },
  'cl-neo-elko': {
    quelle: 'Adafruit: 500–1000 µF ab 6,3 V über + und − des Rings',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
    json: ['cl-neo-elko', 'ev-neo-elko'],
  },
  'cl-led-play': {
    quelle: 'TNG constants.hpp:508 (led_play_pin = A5); :488 „Use a series resistor (e.g. 1KΩ) per LED“',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
    json: ['cl-led-play', 'ev-led-play'],
  },
  'cl-led-vor': {
    quelle: 'TNG constants.hpp:509 (led_up_pin = D6); 1 kΩ je LED',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
    json: ['cl-led-vor', 'ev-led-vor'],
  },
  'cl-led-zurueck': {
    quelle: 'TNG constants.hpp:510 (led_down_pin = D5); 1 kΩ je LED',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
    json: ['cl-led-zurueck', 'ev-led-zurueck'],
  },
  'cl-led-gnd': {
    quelle: 'TNG led_manager.cpp: LED an = Pin HIGH, darum Minus der LEDs an GND; dazu: TNG led_manager.hpp/.cpp: setAllOn() = HIGH beim Spielen, also LED-Minus an GND',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },

  /* ------------------------------------------------ AiO (aio.json) */
  'aio-nfc-kabel': {
    quelle: 'LKP Quick-Start AiO: 8-poliges Kabel in den NFC-Anschluss (Nr. 13)',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'aio-rc522': {
    quelle: 'LKP-FAQ AiO: gleich beschriftete Pins 1:1 (SDA SCK MOSI MISO IRQ GND RST 3.3V); TNG constants.hpp:716–717',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
    json: ['aio-rc522-sda', 'aio-rc522-sck', 'aio-rc522-mosi', 'aio-rc522-miso', 'aio-rc522-irq', 'aio-rc522-gnd', 'aio-rc522-rst', 'aio-rc522-33v'],
  },
  'aio-button-kabel': {
    quelle: 'LKP Quick-Start AiO: Button-Adapter mit 10-adrigem Kabel (Nr. 10)',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'aio-taster-play': {
    quelle: 'Forum 7946 #7, #8; 8263 #3: Play/Pause an PBP und PBN, nicht an GND; TNG constants.hpp:692',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
    json: ['aio-taster-play-p', 'aio-taster-play-n', 'aio-t5-play'],
  },
  'aio-taster-signal': {
    quelle: 'LKP Quick-Start: V- < PBP/PBN > V+; TNG constants.hpp:700–706 (A2 Vor, A1 Zurück, A4 Lauter, A3 Leiser)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
    json: ['aio-taster-weiter-signal', 'aio-taster-zurueck-signal', 'aio-taster-lauter-signal', 'aio-taster-leiser-signal', 'aio-t5'],
  },
  'aio-taster-gnd': {
    quelle: 'LKP Quick-Start: GND-Pins am Button-Adapter; Forum 14166 #9, 7946 #11; dazu: TNG constants.hpp:709 (AiO: activeLow) und gpioHelper.hpp:21 (INPUT_PULLUP): Taste schaltet gegen GND',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'aio-lautsprecher': {
    quelle: 'LKP Quick-Start AiO: beiliegendes Kabel in SPEAKER, Lautsprecher 4–8 Ω',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
    json: ['aio-lautsprecher-plus', 'aio-lautsprecher-minus'],
  },
  'aio-usb': {
    quelle: 'LKP-Anleitung AiO S. 8: Strom über USB-C (Nr. 1)',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'aio-akku': {
    quelle: 'LKP Quick-Start AiO: Akku-Stecker in BATTERY (Nr. 11), Buchse mit + markiert',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt (korrigiert)'),
  },
  'aio-kopfhoerer': {
    quelle: 'LKP-Anleitung AiO S. 9: Kopfhörerbuchse eingebaut (Nr. 4)',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'aio-neo-d5': {
    quelle: 'TNG constants.hpp:255 (D5 on AiO/Classic); LKP-FAQ: Leiste „Diverse“ GND A7 A6 D5 RX TX 3V3 5V (Forum 7829 #1); Forum 11634 #8; dazu: TNG constants.hpp:287 „D5 on AiO/Classic“; AlwaysQueue config-AiO.h:157 „D5, A6 und A7 sind auf den extension port geschaltet“',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },

  /* ------------------------------------------------ AiO+ (aioplus.json) */
  'ap-nfc-adapter': {
    quelle: 'LKP Quick-Start AiO+: Leser 1:1 nach Aufdruck an den NFC-Adapter; TNG constants.hpp:650–651',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'ap-nfc-kabel': {
    quelle: 'LKP Quick-Start AiO+: 8-adriges Kabel in Anschluss 13',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'ap-button-kabel': {
    quelle: 'LKP Quick-Start AiO+: 10-adriges Kabel in Anschluss 10',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt (korrigiert)'),
  },
  'ap-taster-play': {
    quelle: 'LKP Quick-Start AiO+: PBP/PBN für Play/Pause und Einschalten; TNG constants.hpp:626',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt (korrigiert)')}`,
  },
  'ap-taster': {
    quelle: 'LKP-Pintabelle AiO+ (PD1 <, PD2 >, PD3 V-, PD4 V+) und Quick-Start: Taste an Zeichen und GND daneben; TNG constants.hpp:634–640',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
    json: ['ap-taster-zurueck', 'ap-taster-vor', 'ap-taster-leiser', 'ap-taster-lauter'],
  },
  'ap-lautsprecher': {
    quelle: 'LKP Quick-Start AiO+: Stecker in SPEAKER (Nr. 8), offenes Ende an einen Lautsprecher 4–8 Ω',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
    json: ['ap-lautsprecher-loeten', 'ap-lautsprecher-stecken'],
  },
  'ap-usb': {
    quelle: 'LKP Quick-Start AiO+: USB-C (Nr. 1); Netzteil 5 V, 2–3 A, höchstens 5,1 V, keine Schnelllader',
    stufe: 'geprueft',
    gegenprobe: 'Keine eigene Verbindungs-Notiz: in aioplus.json als Bauteil „1 USB-C“ und „netzteil“ (belegt, Anleitung S. 3–4 wörtlich bestätigt) nachgelesen.',
    json: [],
  },
  'ap-akku': {
    quelle: 'LKP Quick-Start AiO+: Akku-Stecker in BATTERY (Nr. 11), + markiert',
    stufe: 'geprueft',
    gegenprobe: JSON_OK('belegt'),
  },
  'ap-kopfhoerer': {
    quelle: 'LKP-Anleitung AiO+ S. 8: Kopfhörerbuchse mit Erkennung (Nr. 4); TNG constants.hpp:663',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; ${JSON_OK('belegt')}`,
  },
  'ap-ring-din': {
    quelle: 'TNG constants.hpp:249 (neoPixelRingPin = 10, PB2, Erweiterungsleiste Female); LKP-Pintabelle: PB2 = Pin 10; dazu: Aufdruck der AiO+ v2.0 unter der Erweiterungsleiste: GND PA3/SCL PA2/SDA PB2 RX1 TX1 3V3 5V, also PB2 der 4. Stift von links (Produktfoto der Leiterkartenpiraten 2022 und Foto der Anleitung 2023); LKP-Pintabelle: PB2 = Pin 10, Erweiterungsleiste (Female)',
    stufe: 'geprueft',
    gegenprobe: 'Vierte Prüfung 28.10.2026 mit freiem Netz: Datenblatt, Hersteller und Forum selbst gelesen, Widerlegung gescheitert (belege-pruefung/runde2.json)',
    json: [],
  },
  'ap-ring-pwr': {
    warum: "Aufdruck am Button-Adapter der AiO+: 3V3 GND 5V WS. Im Forum läuft der Ring so, aber mit anderer Firmware. TNG lässt den Ring höchstens auf Helligkeit 32 von 255, 24 LEDs brauchen dann rund 0,2 A. Was der 5V-Pin liefert, sagt der Hersteller nicht.",
    quelle:
      'Aufdruck AiO+-Button-Adapter 3V3 GND 5V WS (Forum 13203 #7, 14861 #6); Ring an WS, 5V, GND läuft (12453 #2, #5, #8, andere Firmware). Last: TNG lässt höchstens Helligkeit 32 von 255 zu (ring.hpp:15), 24 LEDs brauchen rund 0,2 A. Was der 5V-Pin liefert, nennt LKP nicht.',
    stufe: 'nachsehen',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Ring an, 5V gegen GND am Adapter misst weiter über 4,8 V.',
    json: ['ap-ring-5v', 'ap-ring-gnd', 'ap-neo-pwr'],
  },

  'ap-foto-leisten': {
    quelle: 'Aufdruck der AiO+ v2.0 (Produktfoto der Leiterkartenpiraten 2022, Foto der Anleitung 2023): Erweiterungsleiste GND PA3/SCL PA2/SDA PB2 RX1 TX1 3V3 5V; OPT-Leiste links GND GND PF5 PF3 PF1 PE3, rechts 3V3 3V3 GND PF4 PF2 PF0; Positionen nach der Maßzeichnung ALLinONE_Plus_20220704',
    stufe: 'geprueft',
    gegenprobe: 'Vierte Prüfung 28.10.2026: zwei Fotos verschiedener Jahre zeigen denselben Aufdruck, die Pintabelle des Herstellers nennt dieselben Pins an diesen Leisten (belege-pruefung/platinen-aio.json)',
    json: [],
  },

  /* ------------------------------------------------ research of 27.10.2026 (design/06-umbau/loetplan/recherche-*.md) */
  'aio-aufstecken': {
    quelle: 'LKP-FAQ AiO (Forum 7829 #1): Reihenfolge SDA SCK MOSI MISO IRQ GND RST 3.3V wie auf dem Leser; LKP Quick-Start AiO+: Beschriftung des Adapters gleich der des Lesers; Forum 13327 #2: „den RFID-Reader mit der Pinleiste anstecken“',
    stufe: 'geprueft',
    gegenprobe: 'Recherche 27.10.2026 (recherche-aio.md, Frage 1): drei Quellen, darunter Anleitung des Herstellers und eine akzeptierte Lösung im Forum. Leser mit anderer Reihenfolge (Forum 12913) passen nicht: darum nach Beschriftung prüfen.',
    json: [],
  },
  'aio-v-a3-a4': {
    quelle: 'Original-Firmware „TonUINO Version 2.2 All-in-One“ (Thorsten Voß) Zeile 645–646, 1058–1075: A4 = Lauter = V+, A3 = Leiser = V−; LKP-Pintabelle AiO+: PD3 = „Button-Buchse V-“, PD4 = „V+“; TNG constants.hpp:209–210, 232',
    stufe: 'geprueft',
    gegenprobe: 'Recherche 27.10.2026 (recherche-aio.md, Frage 3): Die Notiz aio-encoder-clk sagte noch „unsicher“. Neu ist die Original-Firmware, die für genau diese Platine geschrieben ist; sie legt Lauter auf A4 und Leiser auf A3, gleich wie die Pintabelle. Zeilen in TNG nachgelesen (Test tngpins).',
    json: [],
  },
  'aio-diverse-3v3': {
    quelle: 'LKP-FAQ AiO (Forum 7829 #1): Leiste „Diverse“ GND A7 A6 D5 RX TX 3V3 5V; LKP-Anleitung AiO S. 10: 3,3-V-Pegel; TNG constants.hpp:214 (rotaryEncoderPullUp = false): Das Modul braucht +',
    stufe: 'geprueft',
    gegenprobe: 'Recherche 27.10.2026 (recherche-aio.md, Frage 3): Pin und Pegel aus der Anleitung, die Notwendigkeit von + aus dem Quelltext.',
    json: [],
  },
  'aio-poti-enden': {
    warum: "Aus der Firmware abgeleitet, nicht nachgebaut: Die AiO misst mit 2,048 V. An 3V3 und GND reicht das für den ganzen Drehweg, „ganz laut“ kommt schon bei gut 60 %.",
    quelle: 'Aus dem Quelltext abgeleitet: Die AiO misst mit 2,048 V und 12 Bit (TNG tonuino.cpp:192–193, poti.cpp maxLevel 4064). An 3V3 und GND reicht das für den ganzen Bereich, „ganz laut“ kommt schon bei gut 60 % des Drehwegs. 3V3 und GND an der Leiste „Diverse“: Forum 7829 #1',
    stufe: 'nachsehen',
    gegenprobe: 'Lötplan-Thread 13.11.2026: Quelltext gelesen, im Forum kein Poti an der AiO gefunden. Ungefährlich, der Eingang bleibt unter 3,3 V. Probe: im Box-Logbuch beim Drehen auf „Volume: …“ achten.',
    json: [],
  },
  'ap-enc-pf': {
    quelle: 'TNG constants.hpp:201–202 (rotaryEncoderClkPin = 36 = PF2, rotaryEncoderDtPin = 37 = PF3, „if using Opt Leiste (Male)“); LKP-Pintabelle AiO+: PF2 (36), PF3 (37) an der OPT-Leiste',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; Platz auf der OPT-Leiste: Aufdruck der Platine (ap-foto-leisten).`,
    json: [],
  },
  'ap-poti-enden': {
    warum: "Aus der Firmware abgeleitet, nicht nachgebaut: Die AiO+ misst mit 2,5 V. An 3V3 ist ab etwa drei Vierteln des Drehwegs „ganz laut“.",
    quelle: 'Aus dem Quelltext abgeleitet: Die AiO+ misst mit 2,5 V (TNG tonuino.cpp:189–190, analogReference(INTERNAL2V5) für ALLinONE_Plus); an 3V3 ist ab etwa drei Vierteln des Drehwegs „ganz laut“. 3V3 und GND auf der OPT-Leiste: Aufdruck (ap-foto-leisten)',
    stufe: 'nachsehen',
    gegenprobe: 'Lötplan-Thread 13.11.2026: tonuino.cpp (Commit d527ca5) Zeile 189–190 selbst gelesen. Ausprobiert hat es niemand. Probe: im Box-Logbuch beim Drehen auf „Volume: …“ achten, der Höchstwert soll erst kurz vor dem Anschlag kommen.',
    json: [],
  },
  'ap-poti-pf4': {
    quelle: 'TNG constants.hpp:226 (potiPin = A14 = PF4); LKP-Pintabelle AiO+: PF4 (38/A14) an der OPT-Leiste',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; Platz auf der OPT-Leiste: Aufdruck der Platine (ap-foto-leisten).`,
    json: [],
  },
  'ap-knopf-strom': {
    quelle:
      'Aufdruck am LED-Anschluss des AiO+-Button-Adapters, 4 Lötaugen: 3V3, GND, 5V, WS (Foto Forum 14861 #6, „3V3“ am Bildrand lesbar; 13203 #7).',
    stufe: 'nachsehen',
    warum: 'Der Aufdruck 3V3 ist auf dem Foto nur angeschnitten.',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Durchgang vom Lötauge 3V3 zu 3.3V am NFC-Adapter.',
    json: [],
  },
  'wecker-pulldown': {
    quelle: 'TNG-Autor Thomas Lehnert, Forum 13947 #2: „muss PIN A6 über einen 100kOhm Widerstand permanent an Ground geschaltet werden“; TNG constants.hpp:365 (A6, activeHigh)',
    stufe: 'geprueft',
    gegenprobe: 'Recherche 27.10.2026 (recherche-extras.md, 4): vom Autor der Firmware selbst; ohne den Widerstand liest die Box A6 zufällig als „high“ (Eingang ohne Pull-up, tonuino.cpp:82).',
    json: [],
  },
  'wecker-kontakt': {
    warum: "Vorschlag, nicht gebaut: Kein Bericht mit TNG, und welcher Wecker so einen Kontakt hat, steht in keiner Quelle.",
    quelle:
      'Vorschlag, nicht gebaut: Wecker mit Relaiskontakt (Schließer), nur mit Pololu-Schalter und Powerbank ohne Auto-Abschaltung. Eine Seite an Pololu VIN, die andere an Pololu ON und über 10 kΩ an A6: ON über 1 V schaltet den Pololu ein (Pololu 2808), A6 liegt bei 5 V · 100 / 110 ≈ 4,5 V, TNG liest das beim Start als „high“ (tonuino.cpp:139–143). Kein Bericht mit TNG, und welcher Wecker so einen Kontakt hat, steht in keiner Quelle.',
    stufe: 'ungeprueft',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Box aus, Kontakt 10 Sekunden schließen: Sie muss mit Titel 1 aus Ordner 01 starten.',
    json: [],
  },
  'spkonoff-schaltung': {
    quelle:
      'TNG schaltet D6 erst nach dem Start auf HIGH, vor dem Ausschalten und bei Kopfhörer auf LOW (tonuino.cpp:73–74, 133, 537; mp3.cpp:415). Gesamtschaltplan von Thomas Lehnert (Forum 5549 #28, PDF): D6 über 330 Ω an die Gates zweier IRLML2502, Source an Source in der Leitung „−“ zum Lautsprecher; dieselbe Schaltung mit D8 und 300 Ω in 1357 #34 (marco-117), nachgebaut in #92 und #143. Grenze: Bei sehr hoher Lautstärke sinkt die Gate-Spannung in den Spitzen unter etwa 1,5 V, dann verzerrt der Ton (eigene Rechnung, kein Schaden); in 1357 #142 kam mit IRLML2502 keine oder knisternde Musik, vermutlich ein Verdrahtungsfehler (#143).',
    stufe: 'nachsehen',
    warum: 'Schaltung aus dem Forum, gebaut mit anderer Firmware, kein Bericht mit TNG.',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Nach dem Start misst D6 5 V gegen GND, beim Einschalten knackt nichts. Das einzelne Beinchen des MOSFET ist Drain (3).',
    json: [],
  },
  'hp-pj307': {
    quelle:
      'TNG liest D8 mit Pull-up und wertet LOW als „kein Kopfhörer“ (constants.hpp:303–304 activeLow, gpioHelper.hpp:21–24, mp3.cpp:407). An D8 gehört also der Kontakt, der ohne Stecker an GND liegt. Datenblatt CUI SJ-357xN (sameskydevices.com/product/resource/sj-357xn.pdf): ohne Stecker 4–5 zu, mit Stecker 5–6 zu; mit Pin 5 an GND ist das Pin 4. Pin 4 und Pin 6 liegen spiegelbildlich um Pin 5 und tragen keine Nummer: Von der Lötseite aus erwischt man leicht Pin 6.',
    stufe: 'nachsehen',
    warum: 'Nur aus dem Datenblatt, Pin 4 hat niemand gebaut. Nachbau-Buchsen sind anders belegt.',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Pin 4 gegen Pin 5 piept ohne Stecker, mit Stecker nicht. Im Box-Logbuch beim Einstecken „hpJackDetect: 1“.',
    json: [],
  },
  'hp-sj3571n': {
    warum: "Laut Datenblatt der Buchse SJ-3571N sind ohne Stecker Pin 4 und 5 verbunden. TNG liest D8 an GND als „kein Kopfhörer“, also D8 an Pin 4. Der Schaltplan der Kopfhörerplatine im Forum nutzt Pin 6, für TNG verkehrt herum.",
    quelle: 'Datenblatt Same Sky (früher CUI) SJ-3571N, 09/12/2024, S. 2: ohne Stecker Pin 4–5 verbunden, mit Stecker Pin 5–6. TNG constants.hpp:303–304 (D8, activeLow, innerer Pull-up) und mp3.cpp:407: D8 an GND heißt „kein Kopfhörer“. Also D8 an Pin 4. Forum 13613 #3 (Schaltplan der LKP-Kopfhörerplatine): dort JD an Pin 6, mit Stecker an GND, also für TNG verkehrt herum',
    stufe: 'nachsehen',
    gegenprobe: 'Lötplan-Thread 13.11.2026 (Recherche mit Fable 5.2, Datenblatt und Schaltplan selbst angesehen): Pin 4 hat niemand berichtet, Nachbauten „PJ-307“ sind anders bestückt (13613 #34). Probe: Pin 4 gegen Pin 5 piept ohne Stecker, mit Stecker nicht; im Box-Logbuch beim Einstecken „hpJackDetect: 1“.',
    json: [],
  },
  'hp-buchse-pins': {
    quelle: 'Datenblatt Same Sky (früher CUI) SJ-3571N, 09/12/2024, S. 2: „1 sleeve, 2 tip, 3 ring“; ohne Stecker Pin 7–8 verbunden, mit Stecker 8–9. Forum 13613 #3 (Schaltplan der LKP-Kopfhörerplatine mit derselben Buchse): Pin 1 an GND, Pin 7 und 8 im Lautsprecher-Kabel. Spitze = links, Ring = rechts: übliche Belegung von Klinkensteckern',
    stufe: 'nachsehen',
    gegenprobe: 'Lötplan-Thread 13.11.2026: Datenblatt und Schaltplan-Bild selbst gelesen; im Forum keine Box mit genau dieser Verdrahtung und TNG. Nachbauten sind anders bestückt (13613 #34). Probe: Pin 7 gegen Pin 8 piept ohne Stecker, mit Stecker nicht; links und rechts vertauscht schadet nicht.',
    json: [],
  },
  'irlml2502-pins': {
    quelle: 'Datenblatt Infineon (International Rectifier) IRLML2502PbF, S. 1: SOT-23, Beinchen 1 = Gate (G), 2 = Source (S), 3 = Drain (D); VGS(th) 0,6–1,2 V',
    stufe: 'geprueft',
    gegenprobe: 'Lötplan-Thread 13.11.2026: Datenblatt selbst geladen und gelesen.',
    json: [],
  },
  'hp-gnd-seite': {
    quelle:
      'Datenblatt CUI SJ-357xN (sameskydevices.com/product/resource/sj-357xn.pdf): Pin 5 ist der gemeinsame Kontakt (ohne Stecker 4–5 zu, mit Stecker 5–6 zu). Pin 5 an GND, wie in Forum 13613 #22 und auf der Platine „Easy Headphone“.',
    stufe: 'nachsehen',
    warum: 'Nur aus dem Datenblatt, kein Baubericht.',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Pin 5 piept gegen Pin 4 ohne Stecker, gegen Pin 6 nur mit Stecker.',
    json: [],
  },
  'akku-module': {
    quelle:
      'Lademodul TP4056 mit Schutz (6 Lötpunkte, Aufdruck B+ B− OUT+ OUT−) und Wandler MT3608 (Aufdruck VIN+ VIN− VOUT+ VOUT−): Der Aufdruck nennt jede Funktion, die Reihenfolge der Punkte ist darum egal (Forum 744 #1; mit TNG 13613 #31). Strom: Der MT3608 ist ein 2-A-Wandler (Datenblatt, die 4 A sind nur Spitzenstrom im Schalter); aus einer fast leeren Zelle (3 V) liefert er höchstens etwa 1 A bei 5 V. Bei sehr laut und fast leerem Akku kann die Spannung einbrechen und die Box neu starten: Höchstlautstärke begrenzen oder einen stärkeren Wandler nehmen.',
    stufe: 'nachsehen',
    warum: 'Nur aus dem Forum, der Anschlussplan dort ist ein Bild.',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Den Wandler vor dem Anschließen mit dem Messgerät auf 5,0–5,2 V stellen.',
    json: [],
  },
  'akkumessung-teiler': {
    quelle: 'TNG constants.hpp:405 (voltageMeasurementPin = A5), :415 („Spannungsteiler 100k/100k“)',
    stufe: 'geprueft',
    gegenprobe: `${TNG}; Faktor 1,96 der Zeile 415 passt zu zwei gleichen Widerständen.`,
    json: [],
  },
  'akkumessung-zelle': {
    quelle: 'TNG-Wiki, Forum 13947 #1: gemessen wird „die Zellenspannung (nicht die Ausgangsspannung eines Spannungswandlers)“; dazu: TNG constants.hpp:415 (Spannungsteiler 100k/100k) und :427–432 (Grenzen der Li-Ion-Zelle 2,95/2,90 V, nicht 5 V)',
    stufe: 'geprueft',
    gegenprobe: 'Dritte Prüfung 28.10.2026: zweiter, unabhängiger Beleg gefunden, Widerlegungsversuch gescheitert (belege-pruefung/ergebnis.json)',
    json: [],
  },
  'usbc-rd': {
    quelle: 'USB Type-C Cable and Connector Specification, „Sink“: je 5,1 kΩ (Rd) von CC1 und CC2 nach GND, sonst schaltet ein USB-C-Netzteil die 5 V nicht ein',
    stufe: 'geprueft',
    gegenprobe: 'Recherche 27.10.2026 (recherche-extras.md, 5): Norm. Viele Breakout-Platinen haben die Widerstände schon (Aufdruck „5.1k“).',
    json: [],
  },
  'usbc-einbau': {
    quelle: 'Adafruit 4090 (Herstellerseite USB-C-Platine): „connect VBUS to your 5V input, GND to ground“, die zwei 5,1-kΩ-Widerstände an CC lassen das Netzteil 5 V liefern. Forum 12878 #1, #2: Einbaubuchsen ohne diese Widerstände gingen an der Classic nur mit USB-A-auf-C-Kabel',
    stufe: 'geprueft',
    gegenprobe: 'Fünfte Prüfung 06.11.2026: Herstellerseite und Forum selbst gelesen. Gilt nur mit je 5,1 kΩ an CC1 und CC2 (oft schon auf der Platine, Aufdruck „5.1k“ oder „512“). Der Einspeisepunkt 5V der Audio-Leiste hängt weiter an Beleg v17-5v.',
    json: [],
  },
  'ev-poti-3v3': {
    quelle:
      'Der Nano Every misst mit 2,5 V Referenz (TNG tonuino.cpp:190–191 INTERNAL2V5, poti.cpp maxLevel 1023): Ab 2,5 V am Schleifer ist „ganz laut“. An 3V3 ist das bei 2,5 / 3,3 ≈ drei Vierteln des Drehwegs, an 5V schon bei der Hälfte. 3,3 V an A3 ist ungefährlich.',
    stufe: 'nachsehen',
    warum: 'Nur aus dem Quelltext gerechnet, von niemandem gebaut.',
    gegenprobe: 'Sechste Prüfung 13.11.2026, aus dem Quelltext gerechnet. Gegenprobe: Im Box-Logbuch steigt „Volume“ beim Drehen bis etwa drei Viertel, dann nicht mehr.',
    json: [],
  },
  'schalter-4': {
    quelle:
      'Für den beleuchteten Schalter (rastend) Adafruit 1442, „Latching On/Off Switch“, 16 mm, 4 Beinchen: zwei Beinchen sind der Schalter, zwei die LED, „one marked + and one -“, Vorwiderstand 220–1000 Ω (Herstellerseite). Darum: Schalter in die rote Ader, LED + über 220 Ω an das Schalter-Beinchen zur Box, LED − an Schwarz (Forum 1390 #36); (5 V − 2,2 V) / 220 Ω ≈ 13 mA. Ein Taster mit 4 Beinchen (Momentary) geht nicht: Die Box wäre nur an, solange man drückt.',
    stufe: 'nachsehen',
    warum: 'Gilt nur für rastende Schalter mit getrennter LED (+ und −).',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Zwischen den zwei Schalter-Beinchen piept es nur in Stellung „an“, auch nach dem Loslassen. Steht 12 V oder 230 V auf dem Schalter, ist es ein anderer Typ.',
    json: [],
  },

  /* ------------------------------------------------ fifth check, 06.11.2026 (Nano Every and AiO+ power) */
  'ev-5v-rein': {
    quelle:
      'Schaltplan ABX00028: USB speist +5V über die Schottky-Diode D2 (PMEG6020), am selben Netz hängt der Ausgang des Wandlers MPM3610. Beim Betrieb über USB liegen also 5 V von außen auf +5V, während VIN leer ist: genau das passiert auch mit 5 V von Pololu, Akku oder USB-C. D2 sperrt Strom zurück in den USB. Das Datenblatt nennt 5V nur als Ausgang.',
    stufe: 'nachsehen',
    warum: 'Aus dem Schaltplan abgeleitet. Das Datenblatt nennt 5V nur als Ausgang.',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Erst ohne Nano Every 5 V an der Leiste messen, dann einstecken: Er startet und bleibt kalt.',
    json: [],
  },
  'ev-pololu-a': {
    quelle:
      'Pololu 2808: A „through momentary switch to ground for on-only“. Bei ausgeschalteter Box liegt A0 über die Schutzdiode des Pins am leeren 5V-Netz, also fast an GND; das reicht beim alten Nano (Forum 2099 #1, #115). Ungewiss: Pololu nennt keine Schwelle für A, und mit dem Nano Every hat es niemand berichtet.',
    stufe: 'nachsehen',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Box aus, Play/Pause drücken: Sie geht an. Danach ist die Taste wieder Play/Pause.',
    json: [],
  },
  'ap-5v-strom': {
    warum: "TNG lässt den Ring höchstens auf Helligkeit 32 von 255: 24 LEDs brauchen dann rund 0,2 A. Was der 5V-Pin der Leiste liefert, sagt der Hersteller nicht. Im Forum liefen Ringe mit 12 bis 24 LEDs, mit anderer Firmware.",
    quelle:
      'Last: TNG lässt höchstens Helligkeit 32 von 255 zu (ring.hpp:15). Eine LED braucht voll weiß 60 mA (Adafruit NeoPixel-Überguide), hier also höchstens 7,5 mA; ein Ring mit 24 LEDs braucht mit Ruhestrom rund 0,2 A. Was der 5V-Pin der Leiste liefert, nennt LKP nicht; im Forum liefen Ringe aus 12 bis 24 LEDs (12453 #8, andere Firmware).',
    stufe: 'nachsehen',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Ring an, 5V gegen GND an der Leiste misst weiter über 4,8 V.',
    json: [],
  },

  /* ------------------------------------------------ physics and the forum audit of 0.3 */
  'ohm-led': {
    quelle: 'Ohmsches Gesetz: weiße oder blaue LED (etwa 3 V) mit 120 Ω an 5 V: (5 V − 3 V) / 120 Ω ≈ 17 mA, unter den üblichen 20 mA einer 5-mm-LED',
    stufe: 'geprueft',
    gegenprobe: 'Nachgerechnet; 120 Ω × (17 mA)² ≈ 0,03 W, ein normaler ¼-W-Widerstand reicht. Eine rote oder gelbe LED (etwa 2 V) bekäme 25 mA: zu viel, darum nur weiß oder blau.',
    json: [],
  },
  'powerbank-last': {
    quelle:
      'Forum 6179 #1: Eine Powerbank blieb erst ab über 30 mA Zusatzlast an; bei einer anderen brauchte die ganze Box im Standby etwa 78 mA; 14362 #12: drei LEDs nötig. Eine weiße oder blaue LED mit 120 Ω zieht etwa 17 mA. Nicht entscheidbar: Ab welchem Strom eine Powerbank abschaltet, steht bei kaum einer im Datenblatt.',
    stufe: 'nachsehen',
    gegenprobe: 'Sechste Prüfung 13.11.2026, Gegenprüfung. Gegenprobe: Box zwei Minuten ohne Musik laufen lassen; geht die Powerbank aus, eine zweite LED dazu.',
    json: [],
  },
  'neo-widerstand': {
    quelle: 'Adafruit NeoPixel-Überguide (Best Practices): 300–500 Ω zwischen Daten-Pin und erstem Pixel, nah am Ring',
    stufe: 'geprueft',
    gegenprobe: 'In der geprueft-Notiz cl-neo-din wörtlich zitiert; schadet auch an 3,3-V-Ausgängen (AiO, AiO+) nicht.',
    json: ['cl-neo-din'],
  },
} as const satisfies Record<string, Beleg>;

export type BelegId = keyof typeof BELEGE;

const RANG: Record<Stufe, number> = {
  geprueft: 0,
  nachsehen: 1,
  ungeprueft: 2,
};

/** The level of a wire: its weakest proof. */
export function stufeVon(ids: readonly BelegId[]): Stufe {
  let s: Stufe = 'geprueft';
  for (const id of ids) if (RANG[BELEGE[id].stufe] > RANG[s]) s = BELEGE[id].stufe;
  return ids.length ? s : 'ungeprueft';
}

/** The sources of a wire, for the list. */
export function quelleVon(ids: readonly BelegId[]): string {
  return ids.map((id) => BELEGE[id].quelle).join(' · ');
}

/**
 * Why the wires with these proofs are to be checked before soldering, for
 * the page („Vor dem Löten nachsehen“): `warum` where the citation names
 * the firmware code. The full citations stay in quelleVon and the sources.
 */
export function begruendungVon(ids: readonly BelegId[]): string {
  return ids.map((id) => (BELEGE[id] as Beleg).warum ?? BELEGE[id].quelle).join(' · ');
}

export const STUFE_TEXT: Record<Stufe, string> = {
  geprueft: 'geprüft',
  nachsehen: 'vor dem Löten nachsehen',
  ungeprueft: 'ungeprüft',
};

/**
 * The source of a wire for the page, in plain words (Audit T5, L12): the main source only (the part before „dazu:“),
 * without file names, line numbers and note ids, without the name of whose board was photographed; `warum` where a
 * proof has it. The full citation stays in quelleVon().
 */
export function quelleKurz(ids: readonly BelegId[]): string {
  const teile: string[] = [];
  for (const id of ids) {
    // Where the citation needs the firmware code, `warum` says it in plain words (audit R3 Lötplan 3).
    const b = BELEGE[id] as Beleg;
    const t = b.warum ?? lesbar(b.quelle.split(/;\s*dazu:/)[0]);
    if (t && !teile.includes(t)) teile.push(t);
  }
  return teile.join(' · ');
}

function lesbar(s: string): string {
  return s
    .replace(/\(Fotos von Franks Platine\)/g, '(Foto der Platine)')
    .replace(/auf Franks Platine/g, 'auf der Platine')
    .replace(/Franks Platine/g, 'die Platine')
    // "TNG constants.hpp:552 (buttonPausePin = A0), :569 activeLow" -> "TNG-Quelltext"
    .replace(/(?:TNG\s+)?(?:[\w/-]+\.(?:hpp|cpp|h|ino)(?:\/\.cpp)?)(?::\d+(?:[–-]\d+)?)?(?:,?\s*:\d+(?:[–-]\d+)?(?:\s+[A-Za-z]+(?=[,;)]|$))?)*(?:\s*\([^()]*\))?/g, 'TNG-Quelltext')
    .replace(/TNG-Quelltext(?:\s+[A-Za-z]+\b(?=[,;)]))?(?:,\s*:?\d+(?:[–-]\d+)?)+/g, 'TNG-Quelltext')
    .replace(/TNG-Quelltext\s+(?:activeLow|activeHigh|INTERNAL2V5|maxLevel \d+)/g, 'TNG-Quelltext')
    .replace(/(?:,\s*|\s+):\d+(?:[–-]\d+)?/g, '')
    .replace(/\s*Zeile \d+[–-]?\d*(?:,\s*\d+[–-]?\d*)*/g, '')
    .replace(/\b(?:cl|cp|ap|oas|ev|v17|aio)-[a-z0-9-]+\b,?\s*/g, '')
    .replace(/\(\s*[;,]?\s*\)/g, '')
    .replace(/\(\s*;\s*/g, '(')
    .replace(/TNG-Quelltext(?:[,;]?\s*(?:und\s+)?TNG-Quelltext)+/g, 'TNG-Quelltext')
    .replace(/TNG TNG-Quelltext/g, 'TNG-Quelltext')
    .replace(/\s+([,;)])/g, '$1')
    .replace(/[;,]\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
