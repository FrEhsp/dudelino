// Foto-Modi für scripts/bs/foto.mjs: jede Seite meldet hier an, wie man sie für ein Bildschirmfoto öffnet.
// Teile, die erst bei Bedarf laden (Sticker drucken, Werkstatt), melden ihre Modi erst beim Laden an:
// app.tsx gibt dafür mit fotoLader() an, wie man sie lädt; ein unbekannter Modus lädt sie zuerst.
// Nur im Test-Build (Audit 2, Nr. 63): vite.bs.config.ts setzt __BS_PROBEN__ (an mit SOURCES_RELEASE_CHECK=off oder
// BS_PROBEN=on, aus im Build für die Auslieferung). Ohne den Schalter gibt es window.__bsFoto nicht.
import { card, closeCard } from '../app/state';

declare const __BS_PROBEN__: boolean | undefined;
/** Test-Build: Foto-Modi, Proben und window.__bsFoto sind da. Im Entwicklungsserver und in vitest immer. */
export const PROBEN: boolean = typeof __BS_PROBEN__ === 'undefined' ? true : __BS_PROBEN__;

const modi = new Map<string, (arg: string) => unknown>();
const lader: (() => Promise<unknown>)[] = [];
export function fotoModus(name: string, f: (arg: string) => unknown) { if (PROBEN) modi.set(name, f); }
export function fotoLader(f: () => Promise<unknown>) { if (PROBEN) lader.push(f); }
/** Der angemeldete Modus (für einen, der an einen später geladenen weitergibt). */
export const fotoModusVon = (name: string) => modi.get(name);

if (PROBEN && typeof window !== 'undefined') {
  (window as any).__bsFoto = {
    bereit: () => card.value?.status === 'ready',
    zeige: async (name: string, arg: string) => {
      if (!modi.has(name)) await Promise.all(lader.map((f) => f().catch(() => undefined)));
      const f = modi.get(name);
      if (!f) return `unbekannt (${[...modi.keys()].join(', ')})`;
      await f(arg);
      return true;
    },
    // Für Klick-Tests: die SD-Karte „ziehen“ (wie wenn sie aus der Liste der Laufwerke verschwindet).
    karteWeg: () => closeCard(),
  };
}
