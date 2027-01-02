// Zuletzt gesichert: je SD-Karte (Catalog.id) auf diesem Computer gemerkt, wie in aufbauen.ts der Linux-App. Die Zeile
// „SD-Karte sichern“ (werkstatt.tsx) zeigt es, das Sichern (aufbauen.tsx) merkt es.
import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { plural } from '../../../src/app/format';
import { kv } from '../../../src/platform/web/idb';

type Gesichert = { am: number; ort: string; /** So viele Dateien ließen sich nicht lesen. */ fehlt?: number };
const schluessel = (id: string) => `gesichert:${id}`;
/** Der gemerkte Stand je SD-Karte; null: keine Sicherung bekannt. */
const stand = signal<Record<string, Gesichert | null>>({});

/** `ort`: der gewählte Ordner, nicht der mit dem Datum darin (seinen ganzen Pfad verrät der Browser nicht). */
export async function merkeSicherung(id: string | undefined, am: number, ort: string, fehlt = 0): Promise<void> {
  if (!id) return;
  const alt = await kv.get<Gesichert>(schluessel(id)).catch(() => undefined);
  if ((alt?.am ?? 0) > am) return;
  const neu: Gesichert = { am, ort, ...(fehlt ? { fehlt } : {}) };
  await kv.set(schluessel(id), neu).catch(() => undefined);
  stand.value = { ...stand.value, [id]: neu };
}

const tag = (am: number) => { const d = new Date(am); return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }); };

/** Unterzeile für „SD-Karte sichern“, solange die SD-Karte `id` offen ist. */
export function useZuletztGesichert(id: string | undefined): string | undefined {
  useEffect(() => {
    if (!id || stand.peek()[id] !== undefined) return;
    void kv.get<Gesichert>(schluessel(id)).catch(() => undefined).then((g) => { if (stand.peek()[id] === undefined) stand.value = { ...stand.peek(), [id]: g ?? null }; });
  }, [id]);
  const g = id ? stand.value[id] : undefined;
  if (g === undefined) return undefined;
  return g ? `Zuletzt gesichert: ${tag(g.am)}${g.ort ? `, Ordner „${g.ort}“` : ''}${g.fehlt ? `, ${plural(g.fehlt, 'Datei', 'Dateien')} nicht lesbar` : ''}` : 'Noch keine Sicherung bekannt';
}
