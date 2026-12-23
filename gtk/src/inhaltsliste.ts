// „Inhaltsliste drucken“ (ContentListDialog aus 0.7.4): alle Ordner auf einem Blatt, für den Deckel der Box.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import { buildShelf } from '../../src/core/tonuino/catalog';
import { card, plat } from '../../src/app/state';
import { contentAbout, contentLayout, contentRows } from '../../src/features/box/contentList';
import { drawContentSheet, sheetPdf } from '../../src/features/box/contentListPage';
import { druckDialog } from './druck';
import { textur } from './leinwand';
import { beimWeg } from './weg';

const fehlerText = (e: any) => (e?.message ?? String(e));
const dateiName = (name: string) => `Inhaltsliste ${name.replace(/[\\/:*?"<>|]+/g, ' ').trim()}.pdf`;

export function inhaltsliste(f: Fenster) {
  const s = card.peek();
  const name = s?.catalog?.name ?? s?.volume.label ?? 'TonUINO';
  const rows = s?.scan ? contentRows(buildShelf(s.scan, s.catalog ?? null)) : [];
  const layout = contentLayout(rows.length);
  let blatt = null;

  const dlg = new Adw.Dialog({ title: 'Inhaltsliste drucken', content_width: 760, content_height: 760 });
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const inhalt = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, margin_top: 6, margin_bottom: 18, margin_start: 24, margin_end: 24 });
  inhalt.append(new Gtk.Label({
    // Nur, was das Bild nicht selbst zeigt (Regel 2).
    label: 'Zwei gleiche Listen auf einem A4-Blatt, zum Durchschneiden.', visible: layout.sheet === 'a5x2',
    wrap: true, xalign: 0, css_classes: ['dim-label'],
  }));
  const bild = new Gtk.Picture({ content_fit: Gtk.ContentFit.FILL, css_classes: ['card'] });
  // Der Kasten so groß wie das Blatt, ohne graue Streifen daneben (Audit R1 Layout 8).
  const rahmen = new Gtk.AspectFrame({ ratio: 210 / 297, obey_child: false, vexpand: true, child: bild });
  const warte = new Gtk.Spinner({ spinning: true, width_request: 32, height_request: 32, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER });
  const stapel = new Gtk.Stack(); stapel.add_named(warte, 'warte'); stapel.add_named(rahmen, 'bild'); stapel.vexpand = true;
  inhalt.append(stapel);

  const leiste = new Gtk.Box({ spacing: 12, halign: Gtk.Align.END, margin_top: 8, margin_bottom: 12, margin_start: 16, margin_end: 16 });
  const speichern = new Gtk.Button({ label: 'Als PDF speichern', sensitive: false });
  const drucken = new Gtk.Button({ label: 'Drucken …', css_classes: ['suggested-action'], sensitive: false });
  leiste.append(speichern);
  if (plat().printer) leiste.append(drucken);
  else speichern.add_css_class('suggested-action');
  tv.set_content(inhalt);
  tv.add_bottom_bar(leiste);
  dlg.set_child(tv);

  speichern.connect('clicked', async () => {
    if (!blatt) return;
    speichern.sensitive = false;
    try { if (await plat().files.save(dateiName(name), await sheetPdf(blatt))) f.meldung('Inhaltsliste gespeichert'); }
    catch (e) { f.meldung(`Das PDF ließ sich nicht erstellen: ${fehlerText(e)}`); }
    finally { speichern.sensitive = true; }
  });
  drucken.connect('clicked', () => {
    if (!blatt) return;
    druckDialog(f, { name: dateiName(name), page: { widthMm: blatt.widthMm, heightMm: blatt.heightMm }, pdf: () => (blatt ? sheetPdf(blatt) : Promise.reject(new Error('Die Liste ist schon geschlossen.'))) });
  });

  // Beim Schließen alles freigeben: Blatt (A4 in Druckgröße) und Bild hielten sonst je Öffnen rund 48 MB fest (Audit 0.4.8, F1).
  let zu = false;
  const freigeben = (b) => { b?.canvas?.freigeben?.(); };
  beimWeg(dlg, () => { zu = true; bild.set_paintable(null); freigeben(blatt); blatt = null; });

  (async () => {
    const b = await drawContentSheet(rows, layout, name, contentAbout(rows, new Date()));
    if (zu) { freigeben(b); return; }
    // Die Pixel direkt als Textur, ohne Umweg über PNG.
    rahmen.ratio = b.canvas.width / b.canvas.height;
    bild.set_paintable(textur(b.canvas));
    blatt = b;
    stapel.visible_child_name = 'bild';
    speichern.sensitive = drucken.sensitive = true;
  })().catch((e) => { f.meldung(`Die Liste ließ sich nicht zeichnen: ${fehlerText(e)}`); dlg.close(); });

  dlg.present(f.win);
  return dlg;
}
