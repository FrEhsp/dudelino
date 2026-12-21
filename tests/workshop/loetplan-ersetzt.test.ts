/**
 * Audit echt-1 (Lötplan of the web version): base wires an extra replaces (L1, LG1, TG1), one set of extras that goes
 * together (L6), the lines of an extra's step from its own wire list (L2, LG2, LG3), no doubled lines in a step (L14),
 * texts without file names, line numbers and the inner value „keine“ (T5, L9, C), sources in plain words (T5, L12).
 */
import { describe, expect, it } from 'vitest';
import { aufbau, bereinige, DEFAULT_WAHL, EXTRAS, type ExtraId, type LoetplanWahl } from '../../src/features/workshop/loetplan';
import { extras, schema } from '../../src/features/workshop/loetplanVerdrahtung';
import { BELEGE, quelleKurz, stufeVon, type BelegId } from '../../src/features/workshop/loetplanBelege';
import { bild, listeVon } from '../../src/features/workshop/loetplanBild';
import { ersetztDurch, grundZeileErsetzt, zeilenVonExtra } from '../../src/features/workshop/loetplanErsetzt';
import { loetplanFuer } from '../../src/features/workshop/baukastenWahl';

const wahl = (o: Partial<LoetplanWahl>): LoetplanWahl => ({ ...DEFAULT_WAHL, ...o });
const grund = (w: LoetplanWahl) => schema(w)?.kabel ?? (w.platine === 'classic' ? aufbau(w).kabel : []);
const bleibt = (w: LoetplanWahl) => grund(w).filter((k) => !ersetztDurch(w, w.extras, k)).map((k) => k.text);

describe('base wires an extra replaces', () => {
  it('„Kein Knacken“ and „Kopfhörer erkennen“ take both speaker wires (L1, LG1)', () => {
    for (const platine of ['classic', 'frei'] as const) {
      for (const x of ['lsaus', 'hperkennung'] as const) {
        const w = wahl({ platine, kh: 'keine', extras: [x] });
        const ohne = grund(wahl({ platine, kh: 'keine' })).filter((k) => /→ Lautsprecher/.test(k.text));
        expect(ohne.length).toBe(2);
        for (const k of ohne) expect(bleibt(w)).not.toContain(k.text);
        // The extra's own list has the way to the speaker.
        const plan = extras(w).find((e) => e.id === x)!.plan!;
        expect(plan.kabel.filter((k) => /Lautsprecher/.test(k.text)).length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('keeps the speaker wires without such an extra', () => {
    const w = wahl({ platine: 'classic', kh: 'keine', extras: ['ring'] });
    expect(bleibt(w)).toEqual(expect.arrayContaining(['Platine + → Lautsprecher', 'Platine − → Lautsprecher']));
  });

  it('Pololu, battery and USB-C socket take the USB cable into the Nano (TG1)', () => {
    for (const platine of ['classic', 'frei'] as const) {
      for (const nano of ['nano', 'every'] as const) {
        const usb = (w: LoetplanWahl) => bleibt(w).filter((t) => /^USB-Kabel: Netzteil oder Powerbank/.test(t)).length;
        expect(usb(wahl({ platine, nano, extras: [] }))).toBe(1);
        expect(usb(wahl({ platine, nano, extras: ['schalter'], schalter: 2 }))).toBe(1);
        for (const x of ['pololu', 'akku', 'usbc'] as const) expect(usb(wahl({ platine, nano, extras: [x] }))).toBe(0);
      }
    }
  });

  it('drops the direct speaker lines of the speaker step in words (L1, GTK round 3, 8)', () => {
    const w = wahl({ platine: 'classic', kh: 'keine', extras: ['lsaus'] });
    const b = bild(w)!;
    const zeilen = listeVon(b, 'ton');
    expect(zeilen.some((z) => /^Lautsprecher/.test(z.nach))).toBe(true);
    expect(zeilen.filter((z) => !grundZeileErsetzt(w, w.extras, 'ton', z)).some((z) => /^Lautsprecher/.test(z.nach))).toBe(false);
    expect(zeilen.filter((z) => !grundZeileErsetzt(wahl({ platine: 'classic', kh: 'keine' }), [], 'ton', z)).length).toBe(zeilen.length);
  });
});

describe('a set of extras that goes together (L6)', () => {
  it('keeps the first of two that rule each other out', () => {
    expect(bereinige(['ledtasten', 'lsaus', 'hperkennung'])).toEqual(['ledtasten', 'hperkennung']);
    expect(bereinige(['lsaus', 'hperkennung'])).toEqual(['lsaus']);
    expect(bereinige(['drehgeber', 'poti', 'ring'])).toEqual(['drehgeber', 'ring']);
  });

  it('hands only such a set from „Firmware aufspielen“ to the Lötplan', () => {
    const w = loetplanFuer(DEFAULT_WAHL, 'classic', '3', { speakerOff: true, headphones: true });
    expect(w.extras).toEqual(['lsaus']);
  });
});

describe('the step of an extra (L2, LG2, LG3)', () => {
  it('has every wire of the extra with the level and colour of the wire list', () => {
    const w = wahl({ platine: 'classic', kh: 'keine', extras: ['hperkennung'] });
    const x = extras(w).find((e) => e.id === 'hperkennung')!;
    const zeilen = zeilenVonExtra(x).filter((z) => !z.frei);
    expect(zeilen.map((z) => z.text)).toEqual(x.plan!.kabel.map((k) => k.text));
    for (const [i, k] of x.plan!.kabel.entries()) {
      expect(zeilen[i].stufe).toBe(stufeVon(k.belege));
      expect(zeilen[i].farbe).toBe(k.farbe);
    }
    expect(zeilen.filter((z) => z.stufe !== 'geprueft').length).toBe(7); // hp-gnd-seite seit 17.11. „nachsehen“
  });

  it('says 470 Ω for the switch with 4 legs everywhere', () => {
    const w = wahl({ platine: 'classic', extras: ['schalter'], schalter: 4 });
    const b = bild(w)!;
    const text = listeVon(b, 'schalter').map((z) => `${z.von} ${z.nach}`).join('\n');
    expect(text).not.toMatch(/220 Ω/);
    expect(text).toMatch(/470 Ω/);
  });
});

describe('the steps in words (L14)', () => {
  it('have no line twice', () => {
    for (const platine of ['classic', 'aio', 'aioplus'] as const) {
      for (const kh of ['keine', 'platine', 'buchse'] as const) {
        for (const tasten of [3, 5] as const) {
          const b = bild(wahl({ platine, kh, tasten }))!;
          for (const s of b.schritte) {
            const t = listeVon(b, s.key).map((z) => `${z.von} → ${z.nach}`);
            expect(new Set(t).size, `${platine} ${kh} ${tasten} ${s.key}: ${t.join(' | ')}`).toBe(t.length);
          }
        }
      }
    }
  });
});

describe('texts on the page (T5, L9, C)', () => {
  const VERBOTEN = /\.(hpp|cpp|ino)\b|Franks|Latching|Momentary|Kopfhörer „keine“|\((SPKONOFF|HPJACKDETECT)\)/;
  const alle: LoetplanWahl[] = [];
  for (const platine of ['classic', 'frei', 'aio', 'aioplus'] as const)
    for (const kh of ['keine', 'platine', 'buchse'] as const)
      for (const tasten of [3, 5] as const)
        for (const nano of ['nano', 'every'] as const) alle.push(wahl({ platine, kh, tasten, nano, schalter: 4, extras: [...EXTRAS] as ExtraId[] }));

  it('name no source files, line numbers or whose board it was', () => {
    for (const w of alle) {
      for (const x of extras(w)) {
        const texte = [x.titel, x.kurz, x.warnung, x.firmware, x.gesperrt ?? '', ...x.text, ...x.teile, ...(x.plan?.kabel ?? []).map((k) => k.text), ...(x.plan?.frei ?? []).map((k) => k.text)];
        for (const t of texte) expect(t, `${w.platine} ${w.kh} ${x.id}`).not.toMatch(VERBOTEN);
      }
      const b = w.platine === 'frei' ? null : bild(w);
      for (const s of b?.schritte ?? []) for (const t of [s.kurz, s.titel, s.hinweis ?? '', s.achtung ?? '']) expect(t).not.toMatch(VERBOTEN);
    }
  });

  it('say a locked extra in the words of the page (L9)', () => {
    for (const kh of ['platine', 'buchse'] as const) {
      const xs = extras(wahl({ platine: 'classic', kh }));
      for (const id of ['lsaus', 'hperkennung']) expect(xs.find((x) => x.id === id)!.gesperrt).toMatch(/^Nur mit Ton „Lautsprecher“/);
    }
  });

  it('give each source in plain words (T5, L12)', () => {
    for (const id of Object.keys(BELEGE) as BelegId[]) {
      const q = quelleKurz([id]);
      expect(q.length, id).toBeGreaterThan(5);
      expect(q, id).not.toMatch(/\.(hpp|cpp|ino)\b|Franks|(^|[\s,(]):\d+/);
    }
    expect(quelleKurz(['v17-foto-rfid'])).toContain('(Foto der Platine)');
  });
});
