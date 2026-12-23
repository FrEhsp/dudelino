// @ts-nocheck
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

/**
 * Aufräumen, wenn eine Seite wirklich weg ist (Audit 0.4.5, T6): 'destroy' kommt in GJS nie,
 * weil die Seite nach dem Schließen nur nicht mehr gezeigt wird. Die NavigationView meldet 'popped',
 * Dialoge 'closed'; dafür sammelt jede Seite ihre Aufräumer hier.
 */
export function beimWeg(seite: any, f: () => void) {
  (seite._weg ??= []).push(f);
  if (seite instanceof Adw.Dialog && !seite._wegVerbunden) { seite._wegVerbunden = true; seite.connect('closed', () => wegRaeumen(seite)); }
}
export function wegRaeumen(seite: any) {
  const l = seite?._weg; if (!l) return;
  seite._weg = [];
  for (const f of l) { try { f(); } catch (e) { logError(e); } }
}

/**
 * Alle connect()-Aufrufe während `fn` in `liste` merken (Audit 0.4.9, F6). Knöpfe mit JS-Rückrufen hängen an ihren
 * Eltern und halten über die Rückrufe die ganze Seite fest; GJS kann diesen Kreis nicht auflösen. Beim Abbau trennt
 * `trenne` die gemerkten Rückrufe, dann gibt GJS die Seite frei (je Fach sonst etwa 1,4 MB).
 */
let merkListe: [any, number][] | null = null;
const origConnect = GObject.Object.prototype.connect;
export function mitMerken<T>(liste: [any, number][], fn: () => T): T {
  const vorher = merkListe;
  if (!vorher) GObject.Object.prototype.connect = function (...a) { const id = origConnect.apply(this, a); merkListe?.push([this, id]); return id; };
  merkListe = liste;
  try { return fn(); } finally { merkListe = vorher; if (!vorher) GObject.Object.prototype.connect = origConnect; }
}
export function trenne(liste: [any, number][]) {
  for (const [o, id] of liste.splice(0)) { try { if (GObject.signal_handler_is_connected(o, id)) o.disconnect(id); } catch { /* schon weg */ } }
}

/** Eine Seite bauen (`bau` schiebt sie auf f.nav) und ihre Rückrufe beim Schließen trennen (Audit 0.4.9, F6). */
export function seiteMitMerken(f: any, bau: () => any) {
  const l: [any, number][] = [];
  const p = mitMerken(l, bau) ?? f.nav.get_visible_page();
  if (p instanceof Adw.NavigationPage) beimWeg(p, () => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { trenne(l); return GLib.SOURCE_REMOVE; }));
  return p;
}
