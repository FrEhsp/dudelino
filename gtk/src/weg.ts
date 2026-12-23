import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';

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

/** Menüknopf mit Tooltip: offen deckte der Tooltip den ersten Menüpunkt zu, darum so lange weg (Audit R2, Lötplan 7; Klicktest 21.12.2026). */
export function menueMitTipp(eigenschaften: any) {
  const b = new Gtk.MenuButton(eigenschaften), tipp = eigenschaften.tooltip_text;
  b.connect('notify::active', () => { b.tooltip_text = b.active ? null : tipp; });
  return b;
}

/**
 * X, Escape und „Abbrechen“ fragen erst, wenn im Dialog etwas steht, das sonst verloren ginge; unverändert schließt er
 * gleich (Bewertung 22.12. Nr. 5). `antworten`: Knöpfe neben der ersten, die im Dialog bleibt. Der Dialog hält dafür
 * `can_close` auf false: Escape löst dann in libadwaita 1.5 kein „close-attempt“ aus und wird selbst abgefangen, erst
 * nach allem darin (offene Menüs schließen zuerst). Ohne Promises, weil die Taste in der Tastenbehandlung ankommt.
 */
export function schliessFrage(d: any, win: any, geaendert: () => boolean, o: { titel: string; text: string; bleiben: string; antworten: [string, any, () => void][] }) {
  let offen = false;
  const zu = () => { d.can_close = true; d.close(); };
  const versuch = () => {
    if (offen) return;
    if (!geaendert()) { zu(); return; }
    offen = true;
    const a = new Adw.AlertDialog({ heading: o.titel, body: o.text });
    a.add_response('bleiben', o.bleiben);
    o.antworten.forEach(([label, art], i) => { a.add_response(`${i}`, label); a.set_response_appearance(`${i}`, art); });
    const gut = o.antworten.findIndex(([, art]) => art === Adw.ResponseAppearance.SUGGESTED);
    a.set_default_response(gut >= 0 ? `${gut}` : 'bleiben'); a.set_close_response('bleiben');
    a.connect('response', (_a, r) => { offen = false; if (r === 'bleiben') return; o.antworten[Number(r)][2](); zu(); });
    a.present(win);
  };
  const tasten = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.BUBBLE });
  tasten.connect('key-pressed', (_c, taste) => {
    if (taste !== Gdk.KEY_Escape || d.can_close) return false;
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { d.emit('close-attempt'); return GLib.SOURCE_REMOVE; });
    return true;
  });
  d.add_controller(tasten);
  return versuch;
}
/** Die übliche Frage, wenn Getipptes verloren ginge. */
export const VERWERFEN = (tun: () => void = () => {}) => ({ titel: 'Änderungen verwerfen?', text: 'Noch nichts davon ist gespeichert.', bleiben: 'Weiter bearbeiten', antworten: [['Verwerfen', Adw.ResponseAppearance.DESTRUCTIVE, tun]] as [string, any, () => void][] });

/**
 * Enter im Feld drückt den Hauptknopf des Dialogs, wenn er gerade geht. Erst im Leerlauf: Enter kommt aus der
 * Tastenbehandlung, und dort hängt GJS 1.80 mit neuen Promises (die meisten Hauptknöpfe sind async).
 */
export function enterDrueckt(feld: any, knopf: () => any) {
  // Adw.SpinRow meldet Enter nicht selbst, nur das Textfeld darin.
  const text = (w: any): any => { for (let c = w.get_first_child(); c; c = c.get_next_sibling()) { if (c instanceof Gtk.Text) return c; const t = text(c); if (t) return t; } return null; };
  const spin = feld instanceof Adw.SpinRow;
  (spin ? text(feld) : feld)?.connect(spin ? 'activate' : 'entry-activated', () => { GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { const b = knopf(); if (b?.is_sensitive() && b.get_mapped()) /* auch gesperrt, wenn nur der Kasten darum grau ist (fehlende SD-Karte) */ b.emit('clicked'); return GLib.SOURCE_REMOVE; }); });
}
