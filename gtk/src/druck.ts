// Drucken in echter Größe (wie SystemPrintDialog.tsx in 0.7.4): Drucker wählen, Farbe, Qualität,
// dann geht das PDF über den Dienst an CUPS ohne Skalieren. Ohne CUPS öffnet es im PDF-Programm.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { plat } from '../../src/app/state';
import { printerLabel, storedPrinter, storePrinter } from '../../src/features/stickers/printers';

const LOOK_KEY = 'tonuino-studio:druck-art';
const PAPIERART = { plain: 'Normal', photo: 'Foto', labels: 'Etiketten' };
const fehlerText = (e: any) => (e?.message ?? String(e));

function gemerkteArt() {
  try { const r = JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}'); return { color: r.color !== false, quality: r.quality === 'normal' ? 'normal' : 'high', paper: r.paper === 'photo' || r.paper === 'labels' ? r.paper : 'plain' }; }
  catch { return { color: true, quality: 'high', paper: 'plain' }; }
}
function papierName(size?: string | null) { if (!size) return null; if (/(^|_)a4(\b|_|$)/i.test(size)) return 'A4'; if (/letter/i.test(size)) return 'Letter'; return null; }
function bogenPapier(p: { widthMm: number; heightMm: number }) {
  const [a, b] = [Math.min(p.widthMm, p.heightMm), Math.max(p.widthMm, p.heightMm)];
  if (Math.abs(a - 210) < 1 && Math.abs(b - 297) < 1) return 'A4';
  if (Math.abs(a - 215.9) < 1 && Math.abs(b - 279.4) < 1) return 'Letter';
  return null;
}
function papierWarnung(bogen, drucker) {
  if (!bogen || !drucker || bogen === drucker) return null;
  return bogen === 'A4'
    ? 'Drucker auf Letter, Blatt ist A4.'
    : 'Drucker auf A4, Blatt ist Letter.';
}

export interface DruckAuftrag {
  name: string;
  page: { widthMm: number; heightMm: number };
  twoSided?: boolean;
  /** Das PDF, erst gemacht, wenn der Drucker gewählt ist. Mit probe: nur die Umrisse der Etiketten dazu. */
  pdf: (fortschritt?: (p: any) => void, art?: { probe?: boolean }) => Promise<Blob>;
  /** Etikettenbogen: „Erst auf Normalpapier“ anbieten, danach „Passt alles?“ (wie PrintNotes.tsx in 0.7.4). */
  probe?: boolean;
  /** Nach dem Druck auf den Bogen (nicht nach dem Probedruck), z. B. „Sitzt es?“. `gedruckt`: beim Drucker angekommen; sonst ist nur
   *  das PDF offen, und ob und wann daraus gedruckt wird, weiß das Programm nicht. */
  danach?: (gedruckt: boolean) => void;
  /** „Passt alles?“ mit „Nein“: Drucker einrichten. */
  einrichten?: () => void;
  /** Läuft die Arbeit (mit Fortschritt); ohne: einfach so. */
  arbeit?: (f: (fortschritt: (p: any) => void) => Promise<void>) => Promise<void>;
  gedruckt?: () => void;
  /** Muss in echter Größe gedruckt werden (Sticker, Testseite)? Nur dann sagt die Meldung beim Öffnen des PDFs „100 %“.
   *  Ohne Angabe: bei Stickerbögen (mit „Drucker einrichten“), sonst nicht (Audit R3 Lötplan 6). */
  echteGroesse?: boolean;
  /** Kein Drucken auf dieser Plattform: stattdessen (z. B. speichern). */
  ohneDrucker?: () => void;
}

// Die Druckerliste (CUPS über den Dienst) dauert einen Moment: schon vorher holen und kurz merken (Frank 14.11.:
// „dauert es kurz, bis das Menü kommt“). Der Dialog nimmt die gemerkte und holt im Hintergrund eine frische.
let vorab: { wann: number; liste: Promise<any> } | null = null;
export function druckerVorladen(neu = false) {
  const drucker = plat()?.printer;
  if (!drucker || GLib.getenv('TONUINO_DRUCKER')) return;
  if (!neu && vorab && Date.now() - vorab.wann < 60_000) return;
  const liste = drucker.list();
  liste.catch(() => { if (vorab?.liste === liste) vorab = null; });
  vorab = { wann: Date.now(), liste };
}

export async function druckDialog(f: Fenster, a: DruckAuftrag) {
  const drucker = plat().printer;
  if (!drucker) return a.ohneDrucker?.();
  let liste;
  // Für Bildschirmfotos ohne CUPS: TONUINO_DRUCKER="A,B" tut so, als wären diese Drucker da.
  const testDrucker = GLib.getenv('TONUINO_DRUCKER');
  const gemerkt0 = vorab && Date.now() - vorab.wann < 10 * 60_000 ? vorab.liste : null;
  try { liste = testDrucker ? { way: 'system', printers: testDrucker.split(','), default: testDrucker.split(',')[0] } : await (gemerkt0 ?? drucker.list()); }
  catch (e) { f.meldung(`Drucker nicht gefunden: ${fehlerText(e)}`, { fehler: true }); return; }
  const arbeit = a.arbeit ?? (async (w) => { try { await w(() => {}); } catch (e) { f.meldung(`Drucken hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); } });
  // Für Tests ohne CUPS: TONUINO_DRUCKER_OK tut so, als wäre der Auftrag beim Drucker angekommen.
  const schicke = (auftrag) => (GLib.getenv('TONUINO_DRUCKER_OK') ? Promise.resolve(auftrag.open ? 'opened' : 'sent') : drucker.print(auftrag));
  const job = (extra, probe = false, nachProbe = false) => arbeit(async (p) => {
    if (extra.printer) storePrinter(extra.printer);
    const pdf = await a.pdf(p, { probe });
    const weg = await schicke({ name: a.name, page: a.page, twoSided: !!a.twoSided, pdf, ...extra });
    if (!probe) a.gedruckt?.();
    f.meldung(weg === 'sent' ? `An „${printerLabel(extra.printer)}“ geschickt` : (a.echteGroesse ?? !!a.einrichten) ? 'PDF geöffnet. In echter Größe drucken (100 %).' : 'PDF geöffnet');
    // Nach dem Probedruck: passt es, gleich auf den Bogen. Sonst die Frage danach (z. B. „Sitzt es?“).
    // Nach „Passt alles?“ nicht gleich noch „Sitzt es?“: dieselbe Frage zweimal hintereinander (Audit R2 Sticker 11).
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { probe ? passtAlles(f, () => void job(extra, false, true), a.einrichten) : nachProbe ? undefined : a.danach?.(weg === 'sent'); return GLib.SOURCE_REMOVE; });
  });
  if (gemerkt0) druckerVorladen(true); // fürs nächste Mal frisch
  if (liste.way === 'open') return job({ open: true });

  const d = new Adw.Dialog({ title: 'Drucken', content_width: 420 });
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const seite = new Adw.PreferencesPage();
  const g = new Adw.PreferencesGroup();
  const keiner = !liste.printers.length;
  if (keiner) g.description = 'Kein Drucker eingerichtet.';
  const gemerkt = storedPrinter();
  const erste = gemerkt && liste.printers.includes(gemerkt) ? gemerkt : liste.default && liste.printers.includes(liste.default) ? liste.default : liste.printers[0];
  const art = gemerkteArt();
  let wahl, farbe, guete, papierart, arten = [];
  if (!keiner) {
    wahl = new Adw.ComboRow({ title: 'Drucker', model: Gtk.StringList.new(liste.printers.map((p) => printerLabel(p) + (p === liste.default ? ' (Standard)' : ''))) });
    wahl.selected = Math.max(0, liste.printers.indexOf(erste));
    const warnung = new Adw.ActionRow({ visible: false, css_classes: ['warning'], use_markup: false, title_lines: 0 });
    warnung.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic' }));
    const papierPruefen = async () => {
      warnung.visible = false;
      arten = []; papierart.visible = false;
      try {
        const pa = await drucker.paper?.(liste.printers[wahl.selected]);
        const w = papierWarnung(bogenPapier(a.page), papierName(pa?.size)); if (w) { warnung.title = w; warnung.visible = true; }
        arten = (pa?.kinds ?? []).filter((k) => PAPIERART[k]);
        if (arten.length > 1) {
          papierart.model = Gtk.StringList.new(arten.map((k) => PAPIERART[k]));
          papierart.selected = Math.max(0, arten.indexOf(art.paper));
          papierart.visible = true;
        }
      } catch (e) { printerr('druck: Papier des Druckers: ' + fehlerText(e)); /* ohne Hinweis, gedruckt wird trotzdem */ }
    };
    farbe = new Adw.ComboRow({ title: 'Farbe', model: Gtk.StringList.new(['Farbig', 'Schwarzweiß']), selected: art.color ? 0 : 1 });
    guete = new Adw.ComboRow({ title: 'Qualität', model: Gtk.StringList.new(['Normal', 'Hoch']), selected: art.quality === 'high' ? 1 : 0 });
    papierart = new Adw.ComboRow({ title: 'Papierart', visible: false });
    wahl.connect('notify::selected', papierPruefen); void papierPruefen();
    g.add(wahl); g.add(farbe); g.add(guete); g.add(papierart); g.add(warnung);
  }
  const probe = a.probe ? new Adw.SwitchRow({ title: 'Erst auf Normalpapier', subtitle: 'Nur mit den Umrissen der Sticker' }) : null;
  if (probe) g.add(probe);
  seite.add(g);
  const knoepfe = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, margin_top: 12 });
  if (!keiner) {
    const los = new Gtk.Button({ label: 'Drucken', css_classes: ['suggested-action'] });
    los.connect('clicked', () => {
      const look = { color: farbe.selected === 0, quality: guete.selected === 1 ? 'high' : 'normal' };
      const paper = arten.length > 1 ? arten[papierart.selected] : undefined;
      try { localStorage.setItem(LOOK_KEY, JSON.stringify({ ...look, paper: paper ?? art.paper })); } catch { /* nächstes Mal neu */ }
      d.close();
      void job({ printer: liste.printers[wahl.selected], ...look, ...(paper ? { paper } : {}) }, !!probe?.active);
    });
    knoepfe.append(los);
  }
  const pdfProg = new Gtk.Button({ label: 'Im PDF-Programm öffnen', css_classes: [] });
  pdfProg.connect('clicked', () => { d.close(); void job({ open: true }, !!probe?.active); });
  knoepfe.append(pdfProg);
  const kg = new Adw.PreferencesGroup(); kg.add(knoepfe); seite.add(kg);
  tv.set_content(seite);
  d.set_child(tv);
  d.present(f.win);
}

/** Nach dem Probedruck auf Normalpapier (wie TrialDialog in PrintNotes.tsx, 0.7.4). */
function passtAlles(f: Fenster, aufDenBogen: () => void, einrichten?: () => void) {
  const d = new Adw.AlertDialog({
    heading: 'Passt alles?',
    body: 'Blatt auf das Stickerpapier legen und gegen das Licht halten. Liegen alle Bilder in ihren Umrissen?',
  });
  d.add_response('nein', 'Noch nicht');
  if (einrichten) d.add_response('einrichten', 'Drucker einrichten');
  d.add_response('los', 'Auf Stickerpapier drucken');
  d.set_response_appearance('los', Adw.ResponseAppearance.SUGGESTED);
  d.default_response = 'los'; d.close_response = 'nein';
  d.connect('response', (_d, r) => { if (r === 'los') aufDenBogen(); else if (r === 'einrichten') einrichten?.(); });
  d.present(f.win);
}
