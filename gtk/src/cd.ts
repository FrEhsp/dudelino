// „Von einer CD“: zeigt, was im Laufwerk liegt, und liest die gewählten Titel ein. Was dabei passiert, steht in
// ../../src/features/add/cdImport.ts und läuft weiter, wenn der Dialog zu ist (oben in der Kopfleiste steht es dann).
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { effect } from '@preact/signals';
import { formatDuration } from '../../src/app/format';
import { albumLabel, ask, cd, cdBlocked, cdFolder, chooseAlbum, chooseDrive, chosenText, closeCd, discardCd, emptyText, openCd, readCd, readingText, setAlbum, setAllRows, setArtist, setRow, stopCd, takeCd, takenText, type CdShown } from '../../src/features/add/cdImport';
import type { Fenster } from './main';
import { aufgabe, type Aufgabe } from './hintergrund';
import { hilfeSeite } from './hilfe';
import { fehlerText } from './hinzuteile';
import { schliessFrage } from './weg';

let fenster: Fenster | null = null;
let oeffnen: ((nr?: number) => void) | null = null;

// Solange gelesen wird, steht es in der Kopfleiste; fertig, während der Dialog zu war: sagen, statt still zu warten.
{
  let lauf: Aufgabe | null = null;
  effect(() => {
    const s = cd.value, f = fenster;
    if (!f) return;
    const ansehen = () => cdDialog(f);
    if (s.reading) {
      lauf ??= aufgabe('CD wird eingelesen', { oeffnen: ansehen, anhalten: stopCd });
      lauf.stand(s.reading.fraction, readingText(s.reading));
      return;
    }
    if (!lauf) return;
    lauf.fertig(); lauf = null;
    if (s.open) return;
    const aktion = { label: 'Ansehen', run: ansehen };
    if (s.problem) f.meldung(s.problem, { fehler: true, aktion });
    else if (s.taken.length) f.meldung(takenText(s.taken), { aktion });
  });
}

/** Öffnet den Dialog; `nr`: die Titel kommen in diesen Ordner. `zurueck`: wohin es ohne CD wieder geht. */
export function cdDialog(f: Fenster, nr?: number, weiterMit?: (nr?: number) => void, zurueck?: () => void) {
  if (cd.peek().open) return;
  fenster = f;
  if (weiterMit) oeffnen = weiterMit;
  openCd(nr);

  const dlg = new Adw.Dialog({ title: 'Von einer CD', content_width: 620, content_height: 640, width_request: 360, height_request: 300 });
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const banner = new Adw.Banner({ revealed: false });
  tv.add_top_bar(banner);
  const stack = new Gtk.Stack({ vexpand: true });
  const toasts = new Adw.ToastOverlay({ child: stack });
  tv.set_content(toasts);
  (dlg as any)._toast = toasts;
  const fuss = new Gtk.Box({ spacing: 8, halign: Gtk.Align.END, margin_start: 18, margin_end: 18, margin_top: 8, margin_bottom: 14 });
  tv.add_bottom_bar(fuss);
  dlg.set_child(tv);

  // --- Keine CD da (oder die letzte ist fertig)
  const leer = new Adw.StatusPage({ icon_name: 'media-optical-symbolic', css_classes: ['compact'] });
  const leerBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER });
  const dreht = new Gtk.Spinner({ spinning: true, width_request: 32, height_request: 32 });
  const hilfe = new Gtk.Button({ label: 'Hilfe zu CDs', css_classes: ['flat'] });
  const fehlt1 = new Gtk.Label({ wrap: true, justify: Gtk.Justification.CENTER, css_classes: ['warning'] });
  leerBox.append(dreht); leerBox.append(fehlt1); leerBox.append(hilfe);
  leer.set_child(leerBox);
  stack.add_named(leer, 'leer');

  // --- Liest
  const liest = new Adw.StatusPage({ icon_name: 'media-optical-symbolic', css_classes: ['compact'] });
  const balken = new Gtk.ProgressBar({ width_request: 300, halign: Gtk.Align.CENTER });
  liest.set_child(balken);
  stack.add_named(liest, 'liest');

  // --- Die Titel der CD
  const seite = new Adw.PreferencesPage();
  stack.add_named(seite, 'liste');

  const abbr = new Gtk.Button({ label: 'Anhalten' });
  const ohne = new Gtk.Button({ label: 'Ohne diese CD weiter' });
  const einlesen = new Gtk.Button({ label: 'CD einlesen', css_classes: ['suggested-action'] });
  const weiter = new Gtk.Button({ label: 'Weiter', css_classes: ['suggested-action'] });
  for (const b of [abbr, ohne, einlesen, weiter]) fuss.append(b);

  let uebernommen = false;
  const uebernimm = async () => {
    if (cdBlocked.peek()) return;
    const ziel = cdFolder.peek();
    try {
      const r = takeCd();
      uebernommen = true;
      dlg.can_close = true; dlg.close();
      oeffnen?.(ziel);
      if ((await r)?.cancelled) f.meldung('Die Titel von der CD wurden nicht übernommen.', { fehler: true });
    } catch (e) { f.meldung(`Die Titel von der CD wurden nicht übernommen: ${fehlerText(e)}`, { fehler: true }); }
  };
  abbr.connect('clicked', () => stopCd());
  // Was im Feld steht, zählt schon: EntryRow meldet jede Änderung.
  einlesen.connect('clicked', () => void readCd());
  ohne.connect('clicked', () => void uebernimm());
  weiter.connect('clicked', () => void uebernimm());
  hilfe.connect('clicked', () => { uebernommen = true; dlg.close(); hilfeSeite(f, 'cd-und-streaming'); });

  // Beim Lesen schließt das X gleich (es geht weiter). Eingelesenes, das noch nirgends ist, verschwindet nicht still.
  const wache = schliessFrage(dlg, f.win, () => !cd.peek().reading && cd.peek().taken.length > 0, {
    titel: 'Eingelesene Titel verwerfen?', text: 'Sie sind noch nicht auf der SD-Karte.', bleiben: 'Behalten',
    antworten: [['Verwerfen', Adw.ResponseAppearance.DESTRUCTIVE, () => discardCd()]],
  });
  dlg.connect('close-attempt', wache);

  let gruppen: any[] = [];
  let gebaut = '';
  let album: any = null, interpret: any = null, such: any = null, titel: any = null, alle: any = null;
  let haken = new Map<number, any>();
  let setzt = false;
  /** Baut die Liste nur neu, wenn andere Titel darin stehen: sonst verlöre das Feld beim Tippen den Zeiger. */
  const baueListe = (d: CdShown) => {
    const s = cd.peek();
    const laufwerke = s.drives.filter((x) => x.disc && !s.taken.some((t) => t.toc === x.disc!.toc));
    const art = JSON.stringify([d.drive, d.toc, d.albums.length, d.rows.map((r) => [r.title, r.artist]), laufwerke.length]);
    if (art === gebaut) return;
    gebaut = art;
    for (const g of gruppen) seite.remove(g);
    haken = new Map();
    const oben = new Adw.PreferencesGroup();
    if (laufwerke.length > 1) {
      const w = new Adw.ComboRow({ title: 'Laufwerk', model: Gtk.StringList.new(laufwerke.map((x) => x.name)), selected: Math.max(0, laufwerke.findIndex((x) => x.id === d.drive)) });
      w.connect('notify::selected', () => { const x = laufwerke[w.selected]; if (x && x.id !== cd.peek().disc?.drive) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { chooseDrive(x.id); return false; }); });
      oben.add(w);
    }
    if (d.albums.length > 1 || d.albums.some((a) => !a.sure)) {
      const w = new Adw.ComboRow({ title: 'Welche CD ist es?', model: Gtk.StringList.new([...d.albums.map(albumLabel), 'Nichts davon']), selected: d.pick < 0 ? d.albums.length : d.pick });
      w.connect('notify::selected', () => { const i = w.selected < d.albums.length ? w.selected : -1; if (i !== cd.peek().disc?.pick) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { chooseAlbum(i); return false; }); });
      oben.add(w);
    }
    album = new Adw.EntryRow({ title: 'Album' });
    interpret = new Adw.EntryRow({ title: 'Interpret' });
    album.connect('changed', () => { if (!setzt) setAlbum(album.text); });
    interpret.connect('changed', () => { if (!setzt) setArtist(interpret.text); });
    oben.add(album); oben.add(interpret);
    such = new Gtk.Box({ spacing: 8, margin_top: 12 });
    (such as any)._dreht = new Gtk.Spinner({ spinning: true });
    (such as any)._text = new Gtk.Label({ wrap: true, xalign: 0, css_classes: ['dim-label'] });
    (such as any)._knopf = new Gtk.Button();
    (such as any)._knopf.connect('clicked', () => void ask(true));
    such.append(such._dreht); such.append(such._text); such.append(such._knopf);
    oben.add(such);
    titel = new Adw.PreferencesGroup({ title: 'Titel' });
    alle = new Gtk.Button({ css_classes: ['flat'], valign: Gtk.Align.CENTER });
    alle.connect('clicked', () => setAllRows(!cd.peek().disc?.rows.every((r) => r.on)));
    titel.set_header_suffix(alle);
    for (const r of d.rows) {
      const z = new Adw.ActionRow({ title: r.title, subtitle: r.artist ?? '', use_markup: false });
      const h = new Gtk.CheckButton({ active: r.on, valign: Gtk.Align.CENTER });
      h.connect('toggled', () => { if (!setzt) setRow(r.no, h.active); });
      z.add_prefix(h); z.activatable_widget = h;
      z.add_suffix(new Gtk.Label({ label: formatDuration(r.sec), css_classes: ['numeric', 'dim-label'] }));
      titel.add(z);
      haken.set(r.no, h);
    }
    gruppen = [oben, titel];
    for (const g of gruppen) seite.add(g);
  };
  const zeigeListe = (d: CdShown) => {
    baueListe(d);
    setzt = true;
    if (album.text !== d.album) album.text = d.album;
    if (interpret.text !== d.artist) interpret.text = d.artist;
    for (const r of d.rows) { const h = haken.get(r.no); if (h && h.active !== r.on) h.active = r.on; }
    setzt = false;
    titel.description = chosenText(d.rows);
    alle.label = d.rows.every((r) => r.on) ? 'Alle abwählen' : 'Alle auswählen';
    // Gefunden: dann sagen es die Namen selbst.
    such.visible = !(d.lookup === 'done' && d.albums.length);
    such._dreht.visible = d.lookup === 'busy';
    such._text.visible = d.lookup !== 'off';
    such._text.label = d.lookup === 'busy' ? 'Titel werden bei MusicBrainz gesucht …' : d.lookup === 'done' ? 'MusicBrainz kennt diese CD nicht.' : 'MusicBrainz antwortet nicht.';
    such._knopf.visible = d.lookup === 'failed' || d.lookup === 'off';
    such._knopf.label = d.lookup === 'failed' ? 'Noch einmal suchen' : 'Titel bei MusicBrainz suchen';
  };

  const weg = effect(() => {
    const s = cd.value, d = s.disc, gesperrt = cdBlocked.value;
    const sperre = s.taken.length && !s.reading ? gesperrt : null;
    const faults = s.taken.flatMap((t) => t.faults);
    banner.title = s.problem ?? sperre ?? '';
    banner.revealed = !!banner.title;
    if (s.reading) {
      liest.title = s.reading.title; liest.description = readingText(s.reading);
      balken.fraction = Math.min(1, s.reading.fraction);
    } else if (d) zeigeListe(d);
    else {
      const t = emptyText(s);
      leer.title = t.title; leer.description = t.text ?? '';
      dreht.visible = !!t.busy;
      hilfe.visible = !t.busy && !s.taken.length;
      fehlt1.visible = faults.length > 0;
      fehlt1.label = [...faults.slice(0, 8), ...(faults.length > 8 ? [`Und ${faults.length - 8} weitere.`] : [])].join('\n');
    }
    stack.visible_child_name = s.reading ? 'liest' : d ? 'liste' : 'leer';
    dlg.can_close = !!s.reading || !s.taken.length;
    abbr.visible = !!s.reading;
    einlesen.visible = !s.reading && !!d;
    einlesen.sensitive = !!d?.rows.some((r) => r.on);
    ohne.visible = !s.reading && !!d && s.taken.length > 0;
    weiter.visible = !s.reading && !d && s.taken.length > 0;
    ohne.sensitive = weiter.sensitive = !sperre && !s.adding;
    fuss.visible = !!s.reading || !!d || s.taken.length > 0;
  });
  dlg.connect('closed', () => {
    weg(); closeCd();
    if (cd.peek().reading) f.meldung('Die CD wird weiter eingelesen');
    else if (!uebernommen) zurueck?.();
  });
  (f as any)._cdTest = { einlesen: () => einlesen.emit('clicked'), weiter: () => weiter.emit('clicked'), dialog: dlg };
  dlg.present(f.win);
}
