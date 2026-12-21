/**
 * Kleine Helfer aus src/bs/fenster.tsx (Audit 2): Dauer ohne „1:60“ und ohne Umbruch mitten in der Angabe (Nr. 49, 56),
 * Programmtexte des Browsers auf Deutsch (Nr. 23), Fehlermeldungen werden von neuen Meldungen nicht verdrängt und
 * Meldungen derselben Art ersetzen sich (Nr. 21).
 */
import { describe, expect, it } from 'vitest';
import { card } from '../../src/app/state';
import { fehlerText, meldeFehler, meldung, minuten, popZu, push, seiten, toasts, zeit } from '../../src/bs/fenster';

describe('fenster.tsx', () => {
  it('rundet die Dauer erst auf ganze Sekunden', () => {
    expect(zeit(119.6)).toBe('2:00');
    expect(zeit(59.5)).toBe('1:00');
    expect(zeit(187.2)).toBe('3:07');
    expect(zeit(0)).toBe('');
  });

  it('schreibt die Spieldauer mit geschützten Leerzeichen', () => {
    expect(minuten(84 * 60)).toBe('1 Std. 24 Min.');
    expect(minuten(57 * 60)).toBe('57 Min.');
    expect(minuten(120 * 60)).toBe('2 Std.');
    expect(minuten(84 * 60)).not.toMatch(/ /);
  });

  it('übersetzt Netzfehler und gescheitertes Nachladen', () => {
    expect(fehlerText(new TypeError('Failed to fetch'))).toMatch(/^Keine Verbindung/);
    expect(fehlerText(new TypeError('NetworkError when attempting to fetch resource.'))).toMatch(/^Keine Verbindung/);
    expect(fehlerText(new TypeError('Failed to fetch dynamically imported module: https://x.de/assets/a.js'))).toBe('Ein Teil der App ließ sich nicht laden.');
    expect(fehlerText(new Error('Datei fehlt'))).toBe('Datei fehlt');
    // Audit 2, Nr. 23: englischer Programmtext wird ein fester Satz.
    expect(fehlerText(new TypeError("Cannot read properties of null (reading 'volume')"))).toBe('Fehler im Programm.');
    expect(fehlerText(new TypeError('x.map is not a function'))).toBe('Fehler im Programm.');
  });

  it('behält Fehlermeldungen, wenn neue kommen, und ersetzt Meldungen derselben Art', () => {
    toasts.value = [];
    meldeFehler('SD-Karte nicht mehr da.');
    meldung('Ein Cover gefunden', undefined, 9, 'cover');
    meldung('Cover für 2 Ordner gefunden', undefined, 9, 'cover');
    meldung('Cover für 3 Ordner gefunden', undefined, 9, 'cover');
    expect(toasts.value.map((t) => t.text)).toEqual(['SD-Karte nicht mehr da.', 'Cover für 3 Ordner gefunden']);
    meldung('Eins');
    meldung('Zwei');
    meldung('Drei');
    expect(toasts.value.length).toBe(3);
    expect(toasts.value[0].text).toBe('SD-Karte nicht mehr da.');
    toasts.value = [];
  });

  it('erkennt „… nicht …: Grund“ als Fehler, der stehen bleibt (Nr. 20)', () => {
    const istFehler = (text: string) => { toasts.value = []; meldung(text); return !!toasts.value[0]?.fehler; };
    expect(istFehler('PDF nicht erstellt: Keine Verbindung zum Server.')).toBe(true);
    expect(istFehler('Kopieren ging nicht: verboten')).toBe(true);
    expect(istFehler('Kein Bild gefunden: leer')).toBe(true);
    expect(istFehler('Ergebnis kopiert')).toBe(false);
    expect(istFehler('Cover für 3 Ordner gefunden')).toBe(false);
    toasts.value = [];
  });

  it('meldet die verlorene SD-Karte auch über einer Seite, die offen bleibt, und nimmt die Meldung weg, wenn sie wieder da ist (Nr. 17, 18)', async () => {
    toasts.value = [];
    const bereit = { volume: { id: 'karte-1' }, status: 'ready' } as any;
    card.value = bereit;
    push('Einstellungen', () => null as any, 'einstellungen');
    card.value = null;
    await new Promise((r) => setTimeout(r, 5));
    expect(seiten.value.length).toBe(1);
    expect(toasts.value.map((t) => t.text)).toContain('SD-Karte nicht mehr da.');
    card.value = { ...bereit };
    expect(toasts.value.map((t) => t.text)).not.toContain('SD-Karte nicht mehr da.');
    popZu();
    card.value = null;
    toasts.value = [];
  });

  it('legt dieselbe Seite nicht zweimal übereinander (Nr. 28)', () => {
    popZu();
    push('Einstellungen', () => null as any, 'einstellungen');
    push('Einstellungen', () => null as any, 'einstellungen');
    expect(seiten.value.length).toBe(1);
    expect(seiten.value[0].adresse).toBe('#/einstellungen');
    popZu();
  });
});
