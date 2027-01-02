// Vor „Als PDF speichern“ und „Drucken“ (Sticker, Karten-Vorschau): sind die Schrift der Sticker und das TonUINO-Logo
// wirklich geladen? Ohne Netz und ohne Kopie im Service Worker zeichnete der Browser sonst still in einer Ersatzschrift
// und ohne Logo, und das PDF hieße trotzdem „gespeichert“. Die Sticker-Seite ruft druckBereit() vor
// dem Bauen der Datei: bei false nichts erzeugen, die Meldung steht schon da.
import { design } from '../../../src/features/stickers/design';
import { loadStickerFont, stickerFont, type FontId } from '../../../src/features/stickers/fonts';
import { NUMBER_FONT, fontFor, officialLogo } from '../../../src/features/stickers/pipeline';
import type { StickerItem } from '../../../src/features/stickers/content';
import { meldeFehler } from './fenster';

/** Liegt diese Schrift (Familie und Stärke) geladen im Dokument? */
function geladen(family: string, weight: number): boolean {
  if (typeof document === 'undefined' || !document.fonts) return true;
  for (const f of document.fonts as unknown as Iterable<FontFace>) {
    if (f.family.replace(/^["']|["']$/g, '') === family && String(f.weight) === String(weight) && f.status === 'loaded') return true;
  }
  return false;
}

/** Die Schriften, die diese Sticker brauchen (je Sticker kann ein Werk eine eigene haben; Kassette dazu die Nummer). */
export function schriftenFuer(items: readonly Pick<StickerItem, 'work'>[] = []): FontId[] {
  const d = design.peek();
  const ids = new Set<FontId>([d.font, ...items.map((i) => fontFor(i, d))]);
  if (d.style === 'tape') ids.add(NUMBER_FONT);
  return [...ids];
}

/**
 * Was für den Druck fehlt, als Satz (Zustand, keine Anleitung), sonst null. Lädt die Schriften und das Logo erst
 * (aus dem Speicher des Service Workers, wenn es kein Netz gibt).
 */
export async function druckFehlt(fonts: FontId[] = schriftenFuer(), logo = design.peek().logo === 'tonuino'): Promise<string | null> {
  await Promise.all(fonts.map((id) => loadStickerFont(id)));
  const schrift = fonts.every((id) => { const f = stickerFont(id); return geladen(f.title.family, f.title.weight) && geladen(f.text.family, f.text.weight); });
  const bild = !logo || !!(await officialLogo());
  if (schrift && bild) return null;
  const was = !schrift && !bild ? 'Schrift und TonUINO-Logo nicht geladen.' : !schrift ? 'Schrift der Sticker nicht geladen.' : 'TonUINO-Logo nicht geladen.';
  const netz = typeof navigator !== 'undefined' && navigator.onLine === false ? ' Keine Verbindung zum Internet.' : '';
  return `${was}${netz}`;
}

/** Vor PDF und Druck: true, wenn alles da ist; sonst eine Meldung, die stehen bleibt, und false. */
export async function druckBereit(items?: readonly Pick<StickerItem, 'work'>[]): Promise<boolean> {
  const fehlt = await druckFehlt(schriftenFuer(items));
  if (fehlt) meldeFehler(fehlt);
  return !fehlt;
}
