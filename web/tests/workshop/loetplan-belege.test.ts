/**
 * Every wire the Lötplan draws is proven, and the proof holds:
 * - it names at least one proof, every proof exists, and none is "ungeprüft";
 * - a wire that ends at a pin of the microcontroller names the TNG function
 *   of that pin, the pin is the one of the pin table (tngPins.ts, itself
 *   checked line by line against TNG's constants.hpp in tngpins.test.ts),
 *   and the wire list names it;
 * - no proof is stronger than the checked notes of the build assistant it
 *   stands for (fixture: tests/fixtures/bauassistent/geprueft-stufen.json);
 * - an extra without a picture of its own says why and what would prove it,
 *   or is drawn in the big picture of its board (loetplan-bild.test.ts).
 * For every board, both Arduinos, 3 and 5 buttons, every headphone choice.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aufbau, DEFAULT_WAHL, EXTRAS, loetplanWahl, PLATINEN, schalteExtra, toWahl, waehle, type ListenKabel, type LoetplanWahl } from '../../src/features/workshop/loetplan';
import { BELEGE, stufeVon, type BelegId, type Stufe } from '../../src/features/workshop/loetplanBelege';
import { a5Konflikt, d6Konflikt, extras, gewaehlteExtras, schema, type SchemaPlan, type SKabel } from '../../src/features/workshop/loetplanVerdrahtung';
import { D6_WARNING } from '../../src/core/firmware/baukasten';
import { NANO_SPI, TNG_PINS } from '../../src/features/workshop/tngPins';
import { bild } from '../../src/features/workshop/loetplanBild';

const NOTIZEN = JSON.parse(readFileSync(new URL('../fixtures/bauassistent/geprueft-stufen.json', import.meta.url), 'utf8')) as Record<string, { confidence: 'belegt' | 'wahrscheinlich' | 'unsicher' }>;

function alleWahlen(): LoetplanWahl[] {
  const out: LoetplanWahl[] = [];
  for (const platine of PLATINEN)
    for (const nano of ['nano', 'every'] as const)
      for (const tasten of [3, 5] as const)
        for (const kh of ['platine', 'buchse', 'keine'] as const) {
          if ((platine === 'aio' || platine === 'aioplus') && (kh !== 'platine' || nano !== 'nano')) continue;
          out.push({ ...DEFAULT_WAHL, platine, nano, tasten, kh, extras: [...EXTRAS] });
          // Every answer to „Wie viele Beinchen hat der Schalter?“.
          for (const schalter of [2, 3, 4] as const) out.push({ ...DEFAULT_WAHL, platine, nano, tasten, kh, extras: ['schalter'], schalter });
        }
  return out;
}

const name = (w: LoetplanWahl) => `${w.platine} ${w.nano} ${w.tasten} Tasten ${w.kh}`;

/** Every wire of a choice, with the picture it is in. */
function alleKabel(w: LoetplanWahl): [string, ListenKabel][] {
  const out: [string, ListenKabel][] = [];
  if (w.platine === 'classic') for (const k of aufbau(w).kabel) out.push(['Classic v1.7', k]);
  const plans: SchemaPlan[] = [schema(w), ...extras(w).map((x) => x.plan)].filter((p): p is SchemaPlan => p !== null);
  for (const p of plans) for (const k of [...p.kabel, ...(p.frei ?? [])]) out.push([p.id, k]);
  return out;
}

describe('Lötplan: every wire is proven', () => {
  it('names proofs that exist, none of them unproven', () => {
    const fehler: string[] = [];
    for (const w of alleWahlen())
      for (const [bild, k] of alleKabel(w)) {
        if (!k.belege.length) fehler.push(`${name(w)} / ${bild}: „${k.text}“ ohne Beleg`);
        for (const b of k.belege) if (!(b in BELEGE)) fehler.push(`${name(w)} / ${bild}: unbekannter Beleg ${b}`);
        if (k.belege.length && stufeVon(k.belege) === 'ungeprueft') fehler.push(`${name(w)} / ${bild}: „${k.text}“ ist ungeprüft`);
      }
    expect(fehler).toEqual([]);
  });

  it('puts every wire at a pin of the microcontroller on the pin of TNG, and names it', () => {
    const fehler: string[] = [];
    const spi: string[] = Object.values(NANO_SPI);
    let geprueft = 0;
    for (const w of alleWahlen())
      for (const [bild, k] of alleKabel(w)) {
        if (k.tng) {
          geprueft++;
          const e = TNG_PINS[k.tng.platine][k.tng.funktion];
          if (!e) fehler.push(`${name(w)} / ${bild}: TNG kennt ${k.tng.funktion} auf ${k.tng.platine} nicht`);
          else if (e.pin !== k.tng.pin) fehler.push(`${name(w)} / ${bild}: „${k.text}“ an ${k.tng.pin}, TNG sagt ${e.pin} (${e.name})`);
          if (!new RegExp(`\\b${k.tng.pin}\\b`).test(k.text)) fehler.push(`${name(w)} / ${bild}: „${k.text}“ nennt den Pin ${k.tng.pin} nicht`);
          // The Classic, the Every and the Classic without board share one block of TNG.
          const soll = w.platine === 'aio' ? 'aio' : w.platine === 'aioplus' ? 'aioplus' : 'classic';
          if (k.tng.platine !== soll) fehler.push(`${name(w)} / ${bild}: „${k.text}“ nach der Tabelle von ${k.tng.platine}`);
        }
        // A wire that leaves a pin of the Nano or of a board row with A…/D… print must name its TNG function.
        const s = k as Partial<SKabel>;
        for (const end of [s.von, s.nach]) {
          if (!end || !['nano', 'leiste', 'diverse'].includes(end[0])) continue;
          const pin = end[1];
          if (/^(A\d|D\d+|PB2)$/.test(pin) && !spi.includes(pin) && k.tng?.pin !== pin) fehler.push(`${name(w)} / ${bild}: „${k.text}“ endet an ${pin} ohne TNG-Pin`);
        }
      }
    expect(fehler).toEqual([]);
    expect(geprueft).toBeGreaterThan(100);
  });

  it('never claims more than the checked notes', () => {
    const rang: Record<Stufe, number> = { geprueft: 0, nachsehen: 1, ungeprueft: 2 };
    const ausNotiz = { belegt: 'geprueft', wahrscheinlich: 'nachsehen', unsicher: 'ungeprueft' } as const;
    const fehler: string[] = [];
    for (const [id, b] of Object.entries(BELEGE) as [BelegId, (typeof BELEGE)[BelegId]][]) {
      const ids: readonly string[] = 'json' in b && b.json ? b.json : [id];
      for (const j of ids) {
        const n = NOTIZEN[j];
        if (!n) {
          fehler.push(`${id}: Notiz ${j} gibt es nicht`);
          continue;
        }
        if (rang[b.stufe] < rang[ausNotiz[n.confidence]]) fehler.push(`${id}: ${b.stufe}, die Notiz ${j} sagt ${n.confidence}`);
      }
      // Our own proofs (photo, physics) say so in their check.
      if (!ids.length) expect(b.gegenprobe.length, id).toBeGreaterThan(20);
    }
    expect(fehler).toEqual([]);
  });

  it('draws nothing that rests on an unsure note alone', () => {
    // The ones the notes call "unsicher": the knob on the AiO, + and GND of the knob on the AiO+, the speaker switch-off and
    // headphone detection circuits on the Classic, the battery on the Classic, the poti supply on the Every.
    for (const unsicher of ['aio-encoder-clk', 'ap-drehgeber-plus', 'oas-v29', 'oas-v24', 'oas-v40', 'ev-poti-vcc']) expect(NOTIZEN[unsicher].confidence).toBe('unsicher');
    // Since 13.11.2026 the newer proofs stand in for those notes: the poti supply on the Every by ev-poti-3v3 (nachsehen),
    // the knob and poti of the AiO by aio-v-a3-a4, of the AiO+ by the OPT header print (ap-foto-leisten), the battery on
    // the Classic by akku-module (nachsehen). The notes themselves are no wire's proof.
    const kab = (w: Partial<LoetplanWahl>, id: string) => extras({ ...DEFAULT_WAHL, ...w }).find((x) => x.id === id)?.plan?.kabel ?? [];
    expect(kab({ nano: 'every', platine: 'frei' }, 'poti').find((k) => k.von[1] === '3V3')?.belege).toEqual(['ev-poti-3v3']);
    // Classic board with Nano Every and poti: not offered since 17.11.2026 (the end at 5V is right only for the Nano).
    expect(extras({ ...DEFAULT_WAHL, nano: 'every' }).find((x) => x.id === 'poti')?.gesperrt).toBeTruthy();
    expect(kab({ nano: 'every' }, 'poti')).toEqual([]);
    const x = (w: Partial<LoetplanWahl>, id: string) => extras({ ...DEFAULT_WAHL, ...w }).find((y) => y.id === id)!;
    // A box with firmware before 3.3.3 went off again at once (forum 14738); TonUINO_Every_5f without a socket at D8 mutes the speaker.
    expect(x({}, 'pololu').firmware).toContain('Ab Firmware 3.3.3');
    expect(x({ kh: 'keine' }, 'lsaus').hinweis).toContain('ohne HPJACKDETECT');
    expect(x({ nano: 'every', kh: 'keine' }, 'lsaus').firmware).toContain('ohne HPJACKDETECT');
    expect(x({ nano: 'every', platine: 'frei' }, 'usbc').hinweis).toContain('5V-Pin des Nano Every');
    expect(x({ platine: 'aioplus' }, 'drehgeber').hinweis).toContain('ROTARY_ENCODER');
    for (const id of ['drehgeber', 'poti'] as const)
      for (const platine of ['aio', 'aioplus'] as const) {
        const x = extras({ ...DEFAULT_WAHL, platine }).find((e) => e.id === id)!;
        expect(x.plan, `${platine} ${id}`).not.toBeNull();
        expect(x.fehlt, `${platine} ${id}`).toBeUndefined();
      }
    expect(kab({ platine: 'aio' }, 'drehgeber').map((k) => `${k.von.join('.')}→${k.nach.join('.')}`)).toEqual(['adapter.V-→ky.CLK', 'adapter.V+→ky.DT', 'diverse.3V3→ky.+', 'diverse.GND→ky.GND']);
    expect(kab({ platine: 'aioplus' }, 'drehgeber').map((k) => `${k.von.join('.')}→${k.nach.join('.')}`)).toEqual(['opt.PF2→ky.CLK', 'opt.PF3→ky.DT', 'opt.3V3→ky.+', 'opt.GND→ky.GND']);
    for (const k of kab({}, 'akku')) expect(k.belege).toContain('akku-module');
    // The alarm start left the list: how the clock switches the box on is in no source for TNG.
    expect(extras(DEFAULT_WAHL).find((x) => x.id === 'wecker')).toBeUndefined();
    // Speaker off (Lehnert's circuit), headphone detection (datasheet SJ-3571N: D8 to pin 4) and battery measurement are drawn since 13.11.2026.
    expect(kab({ kh: 'keine' }, 'lsaus').every((k) => k.belege.includes('spkonoff-schaltung'))).toBe(true);
    expect(extras({ ...DEFAULT_WAHL, kh: 'platine' }).find((x) => x.id === 'lsaus')?.gesperrt).toMatch(/^Nur mit Ton „Lautsprecher“/);
    // Headphone detection only with kh 'keine': the extra brings the whole SJ-3571N (cross-check 13.11.2026: at the
    // FC68129, pin 4/5 are the right channel and the speaker; the LKP board's JD is the wrong way round for TNG).
    for (const kh of ['platine', 'buchse'] as const) expect(extras({ ...DEFAULT_WAHL, kh }).find((x) => x.id === 'hperkennung')?.gesperrt).toBeTruthy();
    expect(kab({ kh: 'keine' }, 'hperkennung').map((k) => `${k.nach.join('.')}`)).toEqual(['buchse.4', 'buchse.5', 'buchse.1', 'buchse.3', 'buchse.2', 'buchse.8', 'ls.1', 'ls.2']);
    expect(kab({}, 'akkumessung').flatMap((k) => k.belege)).toContain('akkumessung-zelle');
    expect(kab({}, 'usbc').map((k) => k.nach.join('.'))).toEqual(['usbc.VBUS', 'usbc.GND']);
  });
});

describe('Lötplan extras', () => {
  it('say for every extra without a picture why, and what would prove it', () => {
    for (const w of alleWahlen())
      for (const x of extras(w)) {
        if (x.plan) {
          expect(x.fehlt, `${name(w)} ${x.id}`).toBeUndefined();
          expect(x.teile.length, `${name(w)} ${x.id}`).toBeGreaterThan(0);
        } else {
          // Without an old picture: it says why, or the big picture of its board draws it (loetplanBild.ts).
          const gross = bild({ ...w, platine: w.platine === 'frei' ? 'classic' : w.platine, ansicht: 'oben', extras: [x.id] });
          const gezeichnet = gross?.schritte.some((s) => s.extra === x.id) ? 'im großen Bild' : undefined;
          expect(x.fehlt ?? x.gesperrt ?? (x.frage && !x.frage.gewaehlt ? 'erst die Frage' : undefined) ?? gezeichnet, `${name(w)} ${x.id}`).toBeTruthy();
        }
        expect(x.firmware.length, `${name(w)} ${x.id}`).toBeGreaterThan(10);
      }
  });

  it('say in short why an extra is greyed out, without file or forum references (audit 1b K12)', () => {
    for (const w of alleWahlen())
      for (const x of extras(w)) if (x.gesperrt) expect(x.gesperrt, `${name(w)} ${x.id}`).not.toMatch(/constants\.hpp|Forum|\(.*\d.*\)/);
  });

  it('keep the knob to 3 buttons and to A3/A4, the ring with its resistor at D5', () => {
    const fuenf = extras({ ...DEFAULT_WAHL, tasten: 5 });
    expect(fuenf.find((x) => x.id === 'drehgeber')?.gesperrt).toMatch(/3 Tasten/);
    expect(fuenf.find((x) => x.id === 'poti')?.gesperrt).toMatch(/3 Tasten/);
    const dreh = extras(DEFAULT_WAHL).find((x) => x.id === 'drehgeber')!.plan!;
    expect(dreh.kabel.filter((k) => k.tng).map((k) => `${k.tng!.pin}→${k.nach[1]}`)).toEqual(['A3→CLK', 'A4→DT']);
    const ring = extras(DEFAULT_WAHL).find((x) => x.id === 'ring')!.plan!;
    expect(ring.kabel.map((k) => `${k.von.join('.')}→${k.nach.join('.')}`)).toEqual(expect.arrayContaining(['leiste.D5→r470.a', 'r470.b→ring.DIN', 'audio.5V→ring.5V', 'elko.+→ring.5V', 'elko.−→ring.GND']));
    const aioPlus = extras({ ...DEFAULT_WAHL, platine: 'aioplus' }).find((x) => x.id === 'ring')!;
    expect(aioPlus.plan!.kabel.find((k) => k.tng)?.tng?.pin).toBe('PB2');
    expect(aioPlus.firmware).toMatch(/ALLinONE_Plus_5f/);
  });

  it('switch off what shares a pin, and remember the choice', () => {
    waehle({ ...DEFAULT_WAHL, extras: [] });
    schalteExtra('drehgeber');
    schalteExtra('ring');
    expect(loetplanWahl.value.extras).toEqual(['drehgeber', 'ring']);
    schalteExtra('poti');
    expect(loetplanWahl.value.extras).toEqual(['poti', 'ring']);
    schalteExtra('ledtasten');
    expect(loetplanWahl.value.extras).toEqual(['poti', 'ledtasten']);
    schalteExtra('poti');
    expect(loetplanWahl.value.extras).toEqual(['ledtasten']);
    expect(toWahl({ extras: ['ring', 'esp32', 'drehgeber'] }).extras).toEqual(['drehgeber', 'ring']);
    expect(toWahl({ nano: 'every' }).nano).toBe('every');
    waehle({ ...DEFAULT_WAHL });
  });

  it('send the Nano to the Firmware-Baukasten of the app, the Nano Every and the AiO+ elsewhere', () => {
    const fw = (w: Partial<LoetplanWahl>, id: string) => extras({ ...DEFAULT_WAHL, ...w }).find((x) => x.id === id)!.firmware;
    for (const id of ['drehgeber', 'poti', 'ring', 'ledtasten']) {
      expect(fw({}, id), id).toMatch(/„Firmware aufspielen“/);
      expect(fw({ nano: 'every' }, id), id).not.toMatch(/„Firmware aufspielen“/);
    }
    expect(fw({ platine: 'aio' }, 'drehgeber')).toMatch(/„Firmware aufspielen“/);
    // The AiO+ has no Baukasten (ATmega4809): its own build goes on as „Eigene Datei“.
    expect(fw({ platine: 'aioplus' }, 'drehgeber')).not.toMatch(/Schritt „Extras“/);
    expect(fw({ platine: 'aioplus' }, 'drehgeber')).toMatch(/„Eigene Datei“/);
    expect(fw({ platine: 'aio' }, 'ring')).toMatch(/passt nicht/);
  });

  it('warns about D6 and A5 wherever two extras want them, and the alarm start is gone', () => {
    const w = { ...DEFAULT_WAHL, kh: 'keine' as const };
    for (const nano of ['nano', 'every'] as const)
      for (const id of ['lsaus', 'ledtasten']) expect(extras({ ...w, nano }).find((x) => x.id === id)!.text, `${nano} ${id}`).toContain(D6_WARNING);
    expect(D6_WARNING).toMatch(/SPKONOFF/);
    expect(D6_WARNING).toMatch(/Bluetooth/);
    expect(d6Konflikt({ ...w, extras: ['ledtasten', 'lsaus'] })).toMatch(/brauchen beide D6/);
    expect(d6Konflikt({ ...w, extras: ['lsaus'] })).toBeUndefined();
    expect(a5Konflikt({ ...w, extras: ['ledtasten', 'akkumessung'] })).toMatch(/brauchen beide A5/);
    expect(a5Konflikt({ ...w, extras: ['akkumessung'] })).toBeUndefined();
    // An old saved choice with the alarm start: not chosen any more.
    expect(gewaehlteExtras({ ...w, extras: ['wecker', 'ledtasten'] }).map((x) => x.id)).toEqual(['ledtasten']);
    for (const platine of ['classic', 'frei', 'aio', 'aioplus'] as const) expect(extras({ ...DEFAULT_WAHL, platine }).some((e) => e.id === 'wecker'), platine).toBe(false);
  });

  it('shows only the chosen extras that fit', () => {
    const w = { ...DEFAULT_WAHL, tasten: 5 as const, extras: ['drehgeber', 'pololu'] as LoetplanWahl['extras'] };
    expect(gewaehlteExtras(w).map((x) => x.id)).toEqual(['pololu']);
  });
});

describe('no firmware code in the texts of the page (audit R3 Lötplan 3)', () => {
  const CODE = /[A-Za-z_0-9]+\.(?:hpp|cpp|ino)\b|Commit [0-9a-f]{6}/;
  it('keeps file names and lines of the firmware out of parts, firmware and step texts', async () => {
    const { extras: alle, schemaText: st } = await import('../../src/features/workshop/loetplanVerdrahtung');
    for (const platine of ['classic', 'aio', 'aioplus', 'frei'] as const)
      for (const nano of ['nano', 'every'] as const)
        for (const kh of ['platine', 'buchse', 'keine'] as const) {
          const w = { ...DEFAULT_WAHL, platine, nano, kh };
          for (const x of alle(w)) {
            const visible = { titel: x.titel, kurz: x.kurz, text: x.text, warnung: x.warnung, teile: x.teile, firmware: x.firmware, gesperrt: x.gesperrt, warum: x.fehlt?.warum, frage: x.frage, tabelle: x.tabelle, kabel: x.plan?.kabel.map((k) => k.text) };
            expect(JSON.stringify(visible), `${platine}/${x.id}`).not.toMatch(CODE);
          }
          expect(JSON.stringify(st(w))).not.toMatch(CODE);
        }
  });

  it('gives the reason to check a wire in plain words', async () => {
    const { BELEGE: alle, begruendungVon } = await import('../../src/features/workshop/loetplanBelege');
    for (const [id, b] of Object.entries(alle)) if (b.stufe !== 'geprueft') expect(begruendungVon([id as keyof typeof alle]), id).not.toMatch(CODE);
  });
});
