/// <reference path="../../node_modules/vite/client.d.ts" />
/// <reference path="../../node_modules/@types/wicg-file-system-access/index.d.ts" />
// Was esbuild und GJS mitbringen und die GTK-Pakete nicht beschreiben.
import '@girs/gjs/ambient';
import '@girs/adw-1/ambient';
import '@girs/gtk-4.0/ambient';
import '@girs/gdk-4.0/ambient';
import '@girs/gsk-4.0/ambient';
import '@girs/gio-2.0/ambient';
import '@girs/glib-2.0/ambient';
import '@girs/gobject-2.0/ambient';
import '@girs/soup-3.0/ambient';
import '@girs/gdkpixbuf-2.0/ambient';
import '@girs/pango-1.0/ambient';
import '@girs/pangocairo-1.0/ambient';
import '@girs/graphene-1.0/ambient';

declare global {
  /** Nur im Bau mit PROBEN=1 wahr (baue.mjs): Schalter für Tests und Bildschirmfotos. */
  const __PROBEN__: boolean;
  /** Schreibt eine Zeile auf die Fehlerausgabe (GJS). */
  function printerr(...texte: unknown[]): void;
  /** Schreibt eine Zeile auf die Ausgabe (GJS). */
  function print(...texte: unknown[]): void;
  /** Meldet einen Fehler mit Aufrufliste auf die Fehlerausgabe (GJS). */
  function logError(fehler: unknown, davor?: string): void;
  /** Die Angaben hinter dem Programmnamen (GJS). */
  const ARGV: string[];
}
