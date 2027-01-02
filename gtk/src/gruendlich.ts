// „Gründlich prüfen“ (ThoroughDialog, hinter „Mehr“ im Gesundheitscheck): liest jede MP3 einmal ganz.
// Findet kaputte Dateien, eine Karte, die schwächelt, und doppelte Titel. Ändert nichts, lässt sich anhalten.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { formatBytes, plural } from '../../src/app/format';
import { card } from '../../src/app/state';
import { zurKarte } from './kartenwechsel';
import { ansagenDialog } from './ansagen';
import { kartentestZeile } from './kartentest';
import { byFolder, thoroughCheck, thoroughTargets, thoroughVerdict } from '../../src/core/tonuino/thorough';

export function gruendlichPruefen(f: Fenster, zurueck?: () => void) {
  const s = card.peek();
  if (!s?.scan) return;
  const scan = s.scan;
  const targets = thoroughTargets(scan);
  const bytes = targets.reduce((n, t) => n + t.size, 0);
  let abort = null, laeuft = false;

  const dlg = new Adw.Dialog({ title: 'Gründlich prüfen', content_width: 620, can_close: false });
  dlg.connect('close-attempt', () => { abort?.abort(); dlg.force_close(); });
  // Karte herausgezogen: anhalten und zu, sonst hieße es „geht vermutlich kaputt“, nur weil sie fehlt.
  dlg.connect('closed', () => abort?.abort());
  zurKarte(f, dlg);
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar());
  const sw = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, vexpand: true, propagate_natural_height: true, max_content_height: 560 });
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 14, margin_top: 12, margin_bottom: 18, margin_start: 24, margin_end: 24 });
  sw.set_child(box); tv.set_content(sw);
  const fuss = new Gtk.Box({ spacing: 12, margin_top: 8, margin_bottom: 12, margin_start: 16, margin_end: 16 });
  tv.add_bottom_bar(fuss);
  dlg.set_child(tv);

  const leeren = (b) => { for (let k = b.get_first_child(); k; k = b.get_first_child()) b.remove(k); };
  const text = (t, kl = []) => new Gtk.Label({ label: t, wrap: true, xalign: 0, css_classes: kl, use_markup: false });
  const hinweis = (t, art) => {
    const b = new Gtk.Box({ spacing: 10, css_classes: ['card'] });
    b.append(new Gtk.Image({ icon_name: art === 'ok' ? 'emblem-ok-symbolic' : art === 'error' ? 'dialog-error-symbolic' : 'dialog-warning-symbolic', css_classes: [art === 'ok' ? 'success' : art === 'error' ? 'error' : 'warning'], valign: Gtk.Align.START, margin_start: 12, margin_top: 12 }));
    const l = text(t); l.hexpand = true; l.margin_top = l.margin_bottom = 10; l.margin_end = 12;
    b.append(l); return b;
  };
  const knoepfe = (links, rechts) => {
    leeren(fuss);
    const mk = ([label, tun, kl = []]) => { const b = new Gtk.Button({ label, css_classes: kl }); b.connect('clicked', tun); return b; };
    const out = [];
    for (const k of links) { const b = mk(k); fuss.append(b); out.push(b); }
    fuss.append(new Gtk.Box({ hexpand: true }));
    for (const k of rechts) { const b = mk(k); fuss.append(b); out.push(b); }
    return out;
  };
  const zurueckKnopf = (label) => (zurueck ? [[label, () => { dlg.force_close(); zurueck(); }]] : []);

  /** So hoch wie der Inhalt, höchstens 560 und nie höher als das Fenster: der Dialog wächst sonst nicht mit (wie in aufbauen.ts). */
  const hoehe = () => { const [, hoch] = box.measure(Gtk.Orientation.VERTICAL, Math.max(300, Math.min(620, f.win.get_width()) - 48)); sw.min_content_height = Math.max(80, Math.min(hoch + 30, 560, f.win.get_height() - 220)); };

  const frage = () => {
    leeren(box);
    box.append(text('Jede MP3 wird ganz gelesen. Findet kaputte Dateien, eine schwache SD-Karte und doppelte Titel.'));
    box.append(text(`${plural(targets.length, 'Datei', 'Dateien')}, ${formatBytes(bytes)}. Ändert nichts.`, ['caption', 'dim-label']));
    const go = knoepfe([], [...zurueckKnopf('Zurück'), ['Prüfen', start, ['suggested-action']]]).at(-1);
    go.sensitive = targets.length > 0;
  };

  const bar = new Gtk.ProgressBar();
  const stand = text('', ['caption', 'dim-label']);
  async function start() {
    const ctrl = new AbortController();
    abort = ctrl; laeuft = true;
    leeren(box); box.append(bar); box.append(stand);
    bar.fraction = 0; stand.label = `0 von ${targets.length} Dateien`;
    knoepfe([], [['Anhalten', () => ctrl.abort()]]);
    const result = await thoroughCheck(s.volume.root, scan, { signal: ctrl.signal, onProgress: (p) => {
      bar.fraction = p.bytesTotal ? p.bytesDone / p.bytesTotal : 0;
      stand.label = `${p.done} von ${p.total} Dateien${p.current ? ` · Ordner ${p.current.folderName}, ${p.current.file}` : ''}`;
    } });
    laeuft = false;
    if (abort === ctrl) ergebnis(result);
  }

  const umbauen = (move) => { dlg.force_close(); f.win.activate_action(move ? 'umziehen' : 'neu_aufbauen', null); };

  /** Titel, die mit genau demselben Klang mehrmals auf der SD-Karte liegen. Nur genannt: manche sollen in zwei Ordnern sein. */
  function doppelte(gruppen) {
    const kat = card.peek()?.catalog;
    const eintrag = (x) => kat?.folders[x.folderName];
    const titel = (x) => eintrag(x)?.tracks.find((t) => t.file.toLowerCase() === x.file.toLowerCase())?.title?.trim();
    const g = new Adw.PreferencesGroup({ title: 'Doppelte Titel', description: `${plural(gruppen.length, 'Titel liegt', 'Titel liegen')} mehrmals auf der SD-Karte.` });
    for (const gr of gruppen.slice(0, 100)) {
      const ordner = [...new Set(gr.map((x) => x.folderName))];
      const e = new Adw.ExpanderRow({ use_markup: false, title: gr.map(titel).find(Boolean) ?? gr[0].file, subtitle: `${gr.length}-mal, ${ordner.length === 1 ? 'Ordner' : 'in den Ordnern'} ${ordner.join(', ')}`, title_lines: 2 });
      e.connect('notify::expanded', () => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 260, () => { if (e.get_mapped()) hoehe(); return GLib.SOURCE_REMOVE; }));
      for (const x of gr) {
        const r = new Adw.ActionRow({ use_markup: false, title: `Ordner ${x.folderName}${eintrag(x)?.title ? `, ${eintrag(x).title}` : ''}`, subtitle: [titel(x), x.file].filter(Boolean).join(' · '), activatable: true });
        r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
        r.connect('activated', () => { dlg.force_close(); f.zeigeTitel(x.folder, x.file); });
        e.add_row(r);
      }
      g.add(e);
    }
    if (gruppen.length > 100) g.add(new Adw.ActionRow({ use_markup: false, title: `und ${gruppen.length - 100} weitere` }));
    return g;
  }

  function ergebnis(result) {
    leeren(box);
    const verdict = thoroughVerdict(result);
    const gelesen = `${plural(result.checked, 'Datei', 'Dateien')} gelesen${result.stopped ? ', dann angehalten' : ''}.`;
    if (verdict === 'fine') box.append(hinweis(`${result.stopped ? 'Bis hierher ist alles in Ordnung.' : 'Alle MP3-Dateien sind in Ordnung, und die SD-Karte liest sie ohne Fehler.'} ${gelesen}`, 'ok'));
    if (verdict === 'wearing') {
      box.append(hinweis(`Die SD-Karte geht vermutlich kaputt. ${plural(result.unreadable.length, 'Datei ließ', 'Dateien ließen')} sich nicht lesen. Besser bald auf eine neue SD-Karte umziehen.`, 'error'));
      const r = new Gtk.Box({ spacing: 12 });
      const um = new Gtk.Button({ label: 'Auf eine neue SD-Karte umziehen …', css_classes: ['suggested-action'] }); um.connect('clicked', () => umbauen(true));
      const nb = new Gtk.Button({ label: 'SD-Karte neu aufbauen …' }); nb.connect('clicked', () => umbauen(false));
      r.append(um); r.append(nb); box.append(r);
      // Ob die ganze SD-Karte schwächelt oder nur diese Stellen, zeigt erst Schreiben und Zurücklesen.
      const kt = kartentestZeile(f, () => dlg.force_close(), () => gruendlichPruefen(f, zurueck));
      if (kt) { const g = new Adw.PreferencesGroup(); g.add(kt); box.append(g); }
    }
    if (result.damaged.length) box.append(hinweis(`${plural(result.damaged.length, 'MP3-Datei ist', 'MP3-Dateien sind')} innen kaputt oder nicht vollständig. Die Box stockt oder springt dort oder hört zu früh auf. Abhilfe: die Original-Datei noch einmal hinzufügen.`, 'warning'));
    if (result.joined.length) box.append(hinweis(`${plural(result.joined.length, 'MP3-Datei ist', 'MP3-Dateien sind')} aus mehreren Teilen zusammengesetzt. Manche Boxen stocken an der Nahtstelle oder hören dort auf. Abhilfe: die Original-Datei noch einmal hinzufügen, dabei entsteht sie neu.`, 'warning'));
    if (verdict !== 'fine') box.append(text(gelesen, ['caption', 'dim-label']));
    for (const [titel, files] of [['Kaputt', result.damaged], ['Zusammengesetzt', result.joined], ['Nicht lesbar', result.unreadable]]) {
      if (!files.length) continue;
      const g = new Adw.PreferencesGroup({ title: titel });
      for (const grp of byFolder(files)) {
        const r = new Adw.ActionRow({ title: `Ordner ${grp.folderName}`, subtitle: `${grp.files.slice(0, 6).join(', ')}${grp.files.length > 6 ? ` und ${grp.files.length - 6} weitere` : ''}`, use_markup: false, activatable: true });
        r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
        r.connect('activated', () => { dlg.force_close(); if (grp.folder) f.zeigeTitel(grp.folder, grp.files[0]); else ansagenDialog(f); });
        g.add(r);
      }
      box.append(g);
    }
    if (result.doubles.length) box.append(doppelte(result.doubles));
    knoepfe([], [...zurueckKnopf('Zurück zur Prüfung'), ['Fertig', () => dlg.force_close(), ['suggested-action']]]);
    hoehe();
  }

  frage();
  dlg.present(f.win);
  return dlg;
}
