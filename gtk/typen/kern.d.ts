// Was die GTK-Oberfläche an Dinge des Kerns hängt. Nur für die Typprüfung.
import '../../src/app/state';

declare module '../../src/app/state' {
  interface CardState {
    /** Eine gemerkte Box im Regal, ohne SD-Karte (main.ts, shownMemory). */
    gemerkt?: { memory: { id: string; name: string; at: number } };
  }
}
