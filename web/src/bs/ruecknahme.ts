// Änderungen an der Namensliste, die auf einen Schlag viel ändern („Namen aufräumen“, „Infos neu suchen“, „Liste
// anpassen“, „Alle benennen“), lassen sich zurücknehmen: „Rückgängig“ in der Meldung und Strg+Z im offenen Ordner.
// Zurück geht nur, was die Änderung selbst angefasst hat, und nur, solange es noch so dasteht.
import { card, updateCatalog } from '../../../src/app/state';
import type { CardKey } from '../../../src/app/cardkey';
import type { Catalog, CatalogFolder } from '../../../src/core/tonuino/catalog';
import { folderName } from '../../../src/core/tonuino/sd';
import { fehlerText, meldeFehler, meldung } from './fenster';

type Eintrag = Partial<CatalogFolder>;
/** Längen zählen nicht: die trägt die App nach, sobald sie die Dateien liest. */
const text = (x: unknown) => JSON.stringify(x, (k, v) => (k === 'durationSec' || k === 'durationExact' ? undefined : v));
/** Welche Angaben sich von `alt` nach `neu` geändert haben. */
const felder = (alt: Eintrag, neu: Eintrag) => ([...new Set([...Object.keys(alt), ...Object.keys(neu)])] as (keyof CatalogFolder)[]).filter((k) => k !== 'updatedAt' && text(alt[k]) !== text(neu[k]));

/** Setzt im Ordner `name` zurück, was sich von `von` nach `nach` unterscheidet. Steht es schon so da, ist nichts zu tun. false: dort steht inzwischen etwas anderes, nichts geändert. */
export function setzeZurueck(c: Pick<Catalog, 'folders'>, name: string, von: CatalogFolder | undefined, nach: CatalogFolder | undefined): boolean {
  const jetzt = c.folders[name];
  const l = felder(nach ?? {}, von ?? {});
  if (l.some((k) => text(jetzt?.[k]) !== text(von?.[k]))) return l.every((k) => text(jetzt?.[k]) === text(nach?.[k]));
  // Den Eintrag gab es noch nicht: er geht wieder, außer inzwischen steht mehr darin (Cover, Karte, Farbe).
  if (!nach && !felder(von ?? {}, jetzt ?? {}).some((k) => von?.[k] === undefined || k === 'cover')) { delete c.folders[name]; return true; }
  const e = structuredClone({ ...(jetzt ?? {}), ...Object.fromEntries(l.map((k) => [k, nach?.[k]])) }) as CatalogFolder;
  for (const k of l) if (e[k] === undefined) delete e[k];
  e.title ??= `Ordner ${name}`;
  e.tracks ??= [];
  e.updatedAt = Date.now();
  c.folders[name] = e;
  return true;
}

/** Der offene Ordner merkt sich den Schritt für Strg+Z (fach.tsx). */
let merker: { nr: number; merke: (schritt: (zurueck: boolean) => Promise<boolean>) => void } | null = null;
export function setzeSchrittMerker(m: typeof merker) { merker = m; }

/**
 * Ändert die Einträge der Ordner `nummern` wie updateCatalog und liefert den Knopf „Rückgängig“ für die Meldung; null,
 * wenn sich nichts geändert hat. Wirft wie updateCatalog.
 */
export async function aendereMitRueckgaengig(nummern: readonly number[], mutate: (c: Catalog) => void, opts: { touchFolders?: number[]; key?: CardKey }): Promise<{ label: string; tun: () => void } | null> {
  const namen = nummern.map(folderName), alt = new Map<string, CatalogFolder | undefined>();
  await updateCatalog((c) => { for (const n of namen) alt.set(n, structuredClone(c.folders[n])); mutate(c); }, opts);
  const danach = card.peek()?.catalog?.folders;
  const neu = new Map(namen.map((n) => [n, structuredClone(danach?.[n])]));
  if (!namen.some((n) => felder(alt.get(n) ?? {}, neu.get(n) ?? {}).length)) return null;
  const setze = async (zurueck: boolean) => {
    const [von, nach] = zurueck ? [neu, alt] : [alt, neu];
    let ging = 0;
    await updateCatalog((c) => { ging = namen.filter((n) => setzeZurueck(c, n, von.get(n), nach.get(n))).length; }, { key: opts.key });
    return ging;
  };
  const sicher = (zurueck: boolean) => setze(zurueck).catch((e) => { meldeFehler(`Speichern hat nicht geklappt: ${fehlerText(e)}`); return -1; });
  if (nummern.length === 1 && merker?.nr === nummern[0]) merker.merke(async (zurueck) => (await sicher(zurueck)) > 0);
  return {
    label: 'Rückgängig',
    tun: () => void sicher(true).then((n) => {
      if (n >= 0 && n < namen.length) meldung(namen.length === 1 ? 'Inzwischen geändert, nichts zurückgenommen' : `${namen.length - n} von ${namen.length} Ordnern inzwischen geändert, sie bleiben`);
    }),
  };
}
