// „Eigene Größe“ (wie CustomSizeDialog.tsx in 0.7.4): Etiketten, die die App nicht kennt, mit dem Lineal ausmessen.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import { formFromParams, templateFromForm } from '../../src/features/stickers/customSize';
import { printSetup, updatePrint } from '../../src/features/stickers/design';
import { enterDrueckt } from './weg';

const PAPIERE = [
  { value: 'sheet', label: 'Etikettenbogen', hint: 'Ausgestanzte Etiketten auf einem Bogen.' },
  { value: 'cut', label: 'Zum Ausschneiden', hint: 'Klebepapier oder Folie mit Schnittmarken.' },
  { value: 'photo', label: 'Fotoservice', hint: 'Jeder Sticker wird ein eigenes Bild. Die Größe steht im Bestellformular.' },
];
const mmText = (v: number) => (Math.round(v * 10) / 10).toLocaleString('de-DE');

export function eigeneGroesseDialog(f: Fenster) {
  const form = formFromParams(printSetup.value.custom);
  const d = new Adw.Dialog({ title: 'Eigene Größe', content_width: 520, content_height: 680 });
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const seite = new Adw.PreferencesPage({ description: '' });
  tv.set_content(seite);

  const g1 = new Adw.PreferencesGroup();
  const wahl = (title, liste, key) => {
    const r = new Adw.ComboRow({ title, model: Gtk.StringList.new(liste.map((o) => o.label)), selected: Math.max(0, liste.findIndex((o) => o.value === form[key])) });
    r.connect('notify::selected', () => { form[key] = liste[r.selected].value; pruefen(); });
    g1.add(r);
    return r;
  };
  const papier = wahl('Papier', PAPIERE, 'paper');
  papier.subtitle_lines = 0;
  const format = wahl('Papierformat', [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter (USA)' }], 'page');
  wahl('Form', [{ value: 'rect', label: 'Eckig' }, { value: 'round', label: 'Rund' }], 'shape');
  seite.add(g1);

  const zahl = (g, title, key, mm = true) => {
    const r = new Adw.EntryRow({ title, text: form[key] ?? '', input_purpose: Gtk.InputPurpose.NUMBER });
    if (mm) r.add_suffix(new Gtk.Label({ label: 'mm', css_classes: ['dim-label'] }));
    r.connect('changed', () => { form[key] = r.text; pruefen(); });
    enterDrueckt(r, () => ok);
    g.add(r);
    return r;
  };
  const g2 = new Adw.PreferencesGroup({ title: 'Ein Sticker' });
  const breite = zahl(g2, 'Breite', 'width');
  const hoehe = zahl(g2, 'Höhe', 'height');
  seite.add(g2);

  const g3 = new Adw.PreferencesGroup({ title: 'Auf dem Blatt', description: 'Leere Felder werden ausgerechnet.' });
  const spalten = zahl(g3, 'Spalten', 'cols', false), zeilen = zahl(g3, 'Zeilen', 'rows', false);
  const links = zahl(g3, 'Rand links', 'marginLeft'), oben = zahl(g3, 'Rand oben', 'marginTop');
  const ax = zahl(g3, 'Abstand zwischen den Spalten', 'gapX'), ay = zahl(g3, 'Abstand zwischen den Zeilen', 'gapY');
  seite.add(g3);

  const g4 = new Adw.PreferencesGroup();
  const ergebnis = new Adw.ActionRow({ title: '', subtitle_lines: 0, use_markup: false });
  g4.add(ergebnis);
  seite.add(g4);

  const unten = new Gtk.Box({ spacing: 12, halign: Gtk.Align.END, margin_start: 18, margin_end: 18, margin_top: 6, margin_bottom: 12 });
  const ab = new Gtk.Button({ label: 'Abbrechen' });
  ab.connect('clicked', () => d.close());
  const ok = new Gtk.Button({ label: 'Übernehmen', css_classes: ['suggested-action'] });
  unten.append(ab); unten.append(ok);
  tv.add_bottom_bar(unten);

  let res;
  function pruefen() {
    res = templateFromForm(form);
    const t = 'template' in res ? res.template : undefined;
    const bogen = form.paper !== 'photo';
    papier.subtitle = PAPIERE.find((p) => p.value === form.paper)?.hint ?? '';
    format.visible = g3.visible = bogen;
    g3.title = `Auf dem ${form.page === 'letter' ? 'Letter' : 'A4'}-Blatt`;
    breite.title = form.shape === 'round' ? 'Durchmesser' : 'Breite';
    hoehe.visible = form.shape !== 'round';
    // Was ich ausrechne, steht als Hinweis im leeren Feld (wie 0.7.4).
    const gr = t?.grid, l = t?.label;
    const hinweis = (r, wert) => { r.title = r.title.replace(/ \(.*\)$/, '') + (!r.text && wert !== undefined ? ` (${wert})` : ''); };
    hinweis(spalten, gr?.cols); hinweis(zeilen, gr?.rows);
    hinweis(links, gr ? mmText(gr.marginLeftMm) : undefined); hinweis(oben, gr ? mmText(gr.marginTopMm) : undefined);
    hinweis(ax, gr && l ? mmText(gr.pitchXMm - l.widthMm) : undefined); hinweis(ay, gr && l ? mmText(gr.pitchYMm - l.heightMm) : undefined);
    if (t) {
      ergebnis.title = t.name;
      ergebnis.subtitle = t.description + '';
      ergebnis.remove_css_class('warning');
    } else {
      ergebnis.title = res.problem ?? '';
      ergebnis.subtitle = '';
      res.empty ? ergebnis.remove_css_class('warning') : ergebnis.add_css_class('warning');
    }
    ok.sensitive = !!t;
  }
  ok.connect('clicked', () => {
    if (!('template' in res)) return;
    updatePrint({ templateId: res.template.id, custom: res.params });
    d.close();
  });
  pruefen();
  d.set_child(tv);
  d.present(f.win);
}
