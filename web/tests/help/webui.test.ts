// Audit Web 2, Nr. 15: die Hilfe beschreibt nur Bedienung, die es in der Web-App und in der GTK-App 0.4.9 gibt.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const text = readFileSync(new URL('../../src/features/help/topics.ts', import.meta.url), 'utf8');

describe('Hilfe passt zur Oberfläche', () => {
  it.each([
    ['den gelben Griff', 'Zuschneiden hat Regler, keinen Griff'],
    ['„Genaue Zeiten eingeben“', 'den Knopf gibt es nicht'],
    ['an ihren Platz ziehen', 'Titel werden mit „Nach oben“/„Nach unten“ verschoben'],
    ['an die richtige Stelle ziehen', 'Titel werden mit „Nach oben“/„Nach unten“ verschoben'],
    ['rot umkreist', 'der Lötplan zeigt Fritzing-Bilder ohne Kreise'],
    ['unter „Mehr Karten“, den drei Punkten bei „Welche Karten?“', 'in „Karte einrichten“ heißt das Menü anders'],
    ['„Mehr zum Leser“', 'heißt „Mehr zum NFC-Leser“ (Web) oder ist ein Knopf (GTK)'],
    ['„Herunterladen und installieren“', 'der Knopf heißt „Herunterladen und aufspielen“'],
  ])('nicht „%s“ (%s)', (alt) => {
    expect(text).not.toContain(alt);
  });
  it('„Paket auf die SD-Karte bringen“ steht unter „Sichern und umziehen“', () => {
    expect(text).toContain('[Paket auf die SD-Karte bringen](#/werkstatt/paket) in der Werkstatt unter „Sichern und umziehen“');
  });
});
