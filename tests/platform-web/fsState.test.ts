import { describe, expect, it } from 'vitest';
import { explainFsError, fsStateText } from '../../src/platform/web/fsa';

const msg = (name: string, what: string) => explainFsError(new DOMException('x', name), what).message;

describe('fsStateText (audit 1, P10 and PG4)', () => {
  it('names only the state of the SD card, without file names and questions', () => {
    expect(fsStateText(msg('NotFoundError', 'tonuino-studio.json schreiben'))).toBe('SD-Karte nicht mehr da.');
    expect(fsStateText(msg('NotAllowedError', 'tonuino-studio.json schreiben'))).toBe('Zugriff auf die SD-Karte fehlt.');
    expect(fsStateText(msg('QuotaExceededError', '05/001.mp3 schreiben'))).toBe('SD-Karte voll.');
    expect(fsStateText(msg('NoModificationAllowedError', '004=003.mp3 verschieben'))).toBe('Datei gesperrt oder SD-Karte schreibgeschützt.');
    expect(fsStateText(msg('NotFoundError', 'Ordner 05 lesen'))).toBe('SD-Karte nicht mehr da.');
  });
  it('keeps the text around it', () => {
    const t = `Nicht alles wurde gespeichert. ${msg('NoModificationAllowedError', '004=003.mp3 verschieben')} Die übrigen Dateien liegen im Hilfsordner.`;
    expect(fsStateText(t)).toBe('Nicht alles wurde gespeichert. Datei gesperrt oder SD-Karte schreibgeschützt. Die übrigen Dateien liegen im Hilfsordner.');
    expect(fsStateText('Speichern hat nicht geklappt: Etwas anderes.')).toBe('Speichern hat nicht geklappt: Etwas anderes.');
  });
});
