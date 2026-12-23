// Werkstatt: Tastenzettel (ManualTool) und Tasten-Sticker (KeyStickerTool) aus 0.7.4, mit GTK.
// Was die Box über USB verraten hat (Box-Logbuch), steht als „automatisch erkannt“ dabei.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import { catalog, plat, profile } from '../../src/app/state';
import { manualSections, shortcutKeys } from '../../src/core/tonuino/manual';
import { manualAbout, manualFacts, manualTitle } from '../../src/features/manual/manualbox';
import { manualPdf } from '../../src/features/manual/manualpdf';
import { extras } from '../../src/features/cards/items';
import { knownBuild } from '../../src/features/workshop/boxbuild';
import { logSession } from '../../src/features/workshop/logsession';
import { fillSheet, keyStickers, sheetSets, type ThreeKeyMarks } from '../../src/core/stickers/keysymbols';
import { isIdentityCalibration } from '../../src/core/stickers/calibration';
import { getTemplate } from '../../src/core/stickers/templates';
import { calibrationFor } from '../../src/features/stickers/design';
import { type KeyColor, keySheetPdf, keySheetPicture, renderKeySticker } from '../../src/features/stickers/keystickers';
import { canvasToBlob } from '../../src/core/stickers/image';
import { druckDialog } from './druck';
import { seiteAbbauen } from './bastler';

const fehlerText = (e: any) => (e?.message ?? String(e));
const ERKANNT = 'automatisch erkannt';
// Nicht erkannt: keine Unterzeile (zweimal „Unbekannt (Box-Logbuch)“ untereinander, Audit 0.4.8, L20).
const NICHT = '';

export async function blobTextur(b: Blob) {
  const u = new Uint8Array(await b.arrayBuffer());
  return Gdk.Texture.new_from_bytes(new GLib.Bytes(u));
}

function wahlZeile(titel: string, namen: string[], wert: number, an: (i: number) => void, unter?: string) {
  const z = new Adw.ComboRow({ title: titel, subtitle: unter ?? '', model: Gtk.StringList.new(namen) });
  z.selected = Math.max(0, wert);
  z.connect('notify::selected', () => an(z.selected));
  return z;
}

function knoepfe(f: Fenster, drucken: () => void, speichern: () => void) {
  // Fußleiste wie „Karte einrichten“ und „Viele Karten“: runde Knöpfe in der Mitte, der Hauptknopf lila (Audit 0.4.8, L11).
  const b = new Gtk.Box({ spacing: 12, halign: Gtk.Align.CENTER, margin_top: 8, margin_bottom: 10, margin_start: 12, margin_end: 12 });
  const d = new Gtk.Button({ label: 'Drucken …', css_classes: ['pill', 'suggested-action'] });
  d.connect('clicked', drucken);
  const s = new Gtk.Button({ label: 'Als PDF speichern', css_classes: plat().printer ? ['pill'] : ['pill', 'suggested-action'] });
  s.connect('clicked', speichern);
  b.append(s);
  if (plat().printer) b.append(d);
  return b;
}

// ---------- Tastenzettel ----------
export function tastenzettel(f: Fenster) {
  const info = logSession.source.kind === 'live' ? logSession.book.info : undefined;
  const st = { choice: {} as Parameters<typeof manualFacts>[0]['choice'], kurz: {} as Record<number, string>, kontakt: '' };
  const fakten = () => manualFacts({ info, profile: profile.value, build: knownBuild.value, specials: extras.value, choice: st.choice });
  const boxVon = () => ({ ...fakten().box, shortcuts: st.kurz });

  const links = new Adw.PreferencesPage();
  const rechts = links;
  const vorschau = new Adw.PreferencesGroup();
  let vorschauGruppen = [];

  const box = new Adw.PreferencesGroup({ title: 'Die Box' });
  const fa = fakten();
  const fw = wahlZeile('Firmware', ['TonUINO TNG', 'TonUINO 2.1'], fa.box.profile === 'tng' ? 0 : 1, (i) => { st.choice = { ...st.choice, profile: i ? 'classic21' : 'tng', shortPressVolume: undefined }; neu(); }, fa.detected.has('profile') ? ERKANNT : NICHT);
  const ta = wahlZeile('Tasten', ['3 Tasten', '5 Tasten'], fa.box.buttons === 5 ? 1 : 0, (i) => { st.choice = { ...st.choice, buttons: i ? 5 : 3, shortPressVolume: undefined }; neu(); }, fa.detected.has('buttons') ? ERKANNT : NICHT);
  let kuStill = false; // neu() stellt die Zeile selbst nach
  const ku = wahlZeile('Kurz drücken', ['Lauter und leiser', 'Nächster Titel'], fa.box.shortPressVolume ? 0 : 1, (i) => { if (kuStill) return; st.choice = { ...st.choice, shortPressVolume: i === 0 }; neu(); }, fa.detected.has('shortPressVolume') ? ERKANNT : 'Wie ab Werk.');
  box.add(fw); box.add(ta); box.add(ku);
  links.add(box);

  const kurzG = new Adw.PreferencesGroup();
  const kurzE = new Adw.ExpanderRow({ title: 'Kurzwahlen eintragen', subtitle: 'Leer bleibt weg.' });
  const kurzZeilen = [1, 2, 3, 4].map((slot) => {
    const e = new Adw.EntryRow({ title: '' });
    e.connect('changed', () => { st.kurz[slot] = e.text; neu(false); });
    kurzE.add_row(e);
    return e;
  });
  kurzG.add(kurzE);
  const kontakt = new Adw.EntryRow({ title: 'Fragen an (z. B. Onkel Tom, 0170 …)' });
  kontakt.connect('changed', () => { st.kontakt = kontakt.text; neu(false); });
  kurzG.add(kontakt);
  links.add(kurzG);

  const pdf = () => { const b = boxVon(); return manualPdf(manualSections(b), { title: manualTitle(catalog.value?.name), about: manualAbout(b), contact: st.kontakt }); };
  const fuss = knoepfe(f,
    () => druckDialog(f, { name: 'Tastenzettel.pdf', page: { widthMm: 297, heightMm: 210 }, pdf }),
    async () => { try { if (await plat().files.save('Tastenzettel.pdf', await pdf())) f.meldung('Tastenzettel gespeichert'); } catch (e) { f.meldung(`Das PDF ließ sich nicht erstellen: ${fehlerText(e)}`, { fehler: true }); } });
  const hinweis = new Adw.PreferencesGroup({ description: 'Zwei Karten auf einem A4-Blatt.' });
  links.add(hinweis);
  links.add(vorschau);

  function neu(alles = true) {
    const b = boxVon();
    // Mit 5 Tasten nur, wo sich die Tasten tauschen lassen (TNG ab 26.10.2026 und 2.1).
    const { invertWorks, detected } = fakten();
    ku.visible = invertWorks;
    ku.title = b.buttons === 5 ? 'Vor und Zurück' : 'Kurz drücken';
    ku.subtitle = detected.has('shortPressVolume') ? ERKANNT : st.choice.shortPressVolume === undefined ? 'Wie ab Werk.' : NICHT;
    kuStill = true; ku.selected = b.shortPressVolume ? 0 : 1; kuStill = false;
    const keys = shortcutKeys(b.profile, b.buttons);
    kurzZeilen.forEach((e, i) => { const slot = i + 1; e.title = slot === 4 ? keys[4] : `${keys[slot]}, wenn nichts läuft`; });
    for (const g of vorschauGruppen) rechts.remove(g);
    vorschauGruppen = [];
    vorschau.title = manualTitle(catalog.value?.name);
    vorschau.description = manualAbout(b);
    for (const s of manualSections(b)) {
      const g = new Adw.PreferencesGroup({ title: s.title });
      for (const r of s.rows) g.add(new Adw.ActionRow({ title: r.what, subtitle: r.does, use_markup: false, subtitle_lines: 0, css_classes: ['property'] }));
      rechts.add(g); vorschauGruppen.push(g);
    }
    const k = new Adw.PreferencesGroup({ description: `Fragen? ${st.kontakt.trim() || '_______________'}` });
    rechts.add(k); vorschauGruppen.push(k);
  }
  neu();
  return unterseite(f, 'Tastenzettel drucken', links, fuss);
}

export function unterseite(f: Fenster, titel: string, kind, fuss?) {
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  tv.set_content(kind);
  if (fuss) tv.add_bottom_bar(fuss);
  const ns = new Adw.NavigationPage({ title: titel, child: tv });
  seiteAbbauen(ns); // Audit 0.4.8, T1/F2
  f.nav.push(ns);
  return ns;
}

// ---------- Tasten-Sticker ----------
const FARBEN: [KeyColor, string][] = [['white', 'Weiß'], ['black', 'Schwarz'], ['red', 'Rot'], ['yellow', 'Gelb'], ['green', 'Grün'], ['blue', 'Blau']];
export function tastenSticker(f: Fenster) {
  const info = logSession.source.kind === 'live' ? logSession.book.info : undefined;
  const st: { choice: any; groesse: string; farbe: KeyColor; zeichen: ThreeKeyMarks } = { choice: {}, groesse: 'round-30', farbe: 'white', zeichen: 'both' };
  const fakten = () => manualFacts({ info, profile: profile.value, build: knownBuild.value, choice: st.choice });
  const bogen = () => {
    const box = fakten().box, template = getTemplate(st.groesse);
    const set = keyStickers(box.buttons, { marks: st.zeichen, shortPressVolume: box.shortPressVolume });
    const stickers = fillSheet(set, template.grid);
    return { box, template, set, stickers, calibration: calibrationFor(template.id), color: st.farbe };
  };
  const links = new Adw.PreferencesPage();
  const g = new Adw.PreferencesGroup({ title: 'Tasten' });
  const fa = fakten();
  g.add(wahlZeile('Tasten', ['3 Tasten', '5 Tasten'], fa.box.buttons === 5 ? 1 : 0, (i) => { st.choice = { ...st.choice, buttons: i ? 5 : 3 }; neu(); }, fa.detected.has('buttons') ? ERKANNT : NICHT));
  g.add(wahlZeile('Größe', ['Ø 25 mm', 'Ø 30 mm'], 1, (i) => { st.groesse = i ? 'round-30' : 'round-25'; neu(); }, 'Etwas kleiner als die Taste.'));
  g.add(wahlZeile('Farbe', FARBEN.map((x) => x[1]), 0, (i) => { st.farbe = FARBEN[i][0]; neu(); }));
  const zeichen = wahlZeile('Zeichen auf Vor und Zurück', ['Beides', 'Vor und zurück', 'Lauter und leiser'], 0, (i) => { st.zeichen = (['both', 'skip', 'volume'] as const)[i]; neu(); });
  g.add(zeichen);
  links.add(g);
  const pdf = () => keySheetPdf(bogen());
  const fuss = knoepfe(f,
    () => druckDialog(f, { name: 'Tasten-Sticker.pdf', page: bogen().template.page, pdf, echteGroesse: true }),
    async () => { try { if (await plat().files.save('Tasten-Sticker.pdf', await pdf())) f.meldung('Tasten-Sticker gespeichert. In echter Größe drucken (100 %).'); } catch (e) { f.meldung(`Das PDF ließ sich nicht erstellen: ${fehlerText(e)}`, { fehler: true }); } });
  const info2 = new Adw.PreferencesGroup();
  links.add(info2);

  const rechts = new Adw.PreferencesGroup({ title: 'Blatt' });
  const satz = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, homogeneous: true, max_children_per_line: 5, min_children_per_line: 3, halign: Gtk.Align.CENTER, column_spacing: 12, row_spacing: 12 });
  const blatt = new Gtk.Picture({ content_fit: Gtk.ContentFit.CONTAIN, can_shrink: true, height_request: 420, margin_top: 12 });
  rechts.add(satz); rechts.add(blatt);
  links.add(rechts);
  let nr = 0;
  async function neu() {
    const n = ++nr, b = bogen();
    zeichen.visible = b.box.buttons === 3;
    const { sets, spare } = sheetSets(b.set.length, b.template.grid);
    info2.description = `Ein Blatt hat ${sets} ${sets === 1 ? 'Satz' : 'Sätze'} für die Box${spare ? ` und ${spare === 1 ? 'einen Sticker' : `${spare} Sticker`} extra` : ''}. Klebepapier oder Folie, echte Größe. Kreisstanzer ${b.template.label.widthMm} mm.${isIdentityCalibration(b.calibration) ? '' : ' Mit Ausgleich aus „Drucker ausrichten“.'}`;
    try {
      const pxPerMm = (96 * 2) / b.template.label.widthMm;
      const einzeln = await Promise.all(b.set.map((s) => canvasToBlob(renderKeySticker(s.mark, b.template, b.color, pxPerMm, 0), 'image/png')));
      const ganz = await keySheetPicture(b);
      if (n !== nr) return;
      let c = satz.get_first_child(); while (c) { const x = c.get_next_sibling(); satz.remove(c); c = x; }
      for (const [i, bl] of einzeln.entries()) {
        const kb = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        kb.append(new Gtk.Picture({ paintable: await blobTextur(bl), width_request: 72, height_request: 72, content_fit: Gtk.ContentFit.CONTAIN }));
        kb.append(new Gtk.Label({ label: b.set[i].key, css_classes: ['caption', 'dim-label'] }));
        satz.append(kb);
      }
      blatt.set_paintable(await blobTextur(ganz));
    } catch (e) { printerr('tastensticker: ' + e); }
  }
  neu();
  return unterseite(f, 'Tasten-Sticker', links, fuss);
}
