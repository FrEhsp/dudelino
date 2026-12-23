// Systemansagen (wie SoundsTool.tsx und SoundsDialog.tsx in 0.7.4): prüft mp3/ und advert/ auf der SD-Karte,
// installiert die Ansagen von TonUINO TNG oder eine eigene ZIP-Datei, Piepton aus, Ansagen anhören.
import type { Fenster } from './main';
import { linkOeffnen } from './links';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { effect } from '@preact/signals';
import { downloadWithProgress, installSystemSounds, readSoundPackage, TNG_SOUNDS_URL } from '../../src/core/tonuino/soundsinstall';
import { checkSystemSounds, CLASSIC21_SOUNDS_URL, TNG_SYSTEM_SOUNDS } from '../../src/core/tonuino/systemsounds';
import { card, openCardKey, openVolume, plat, profile, releaseDecision, rescan, updateCatalog, workOnCard } from '../../src/app/state';
import { kartePruefen, zurKarte } from './kartenwechsel';
import { formatBytes } from '../../src/app/format';
import { writeGuard } from '../../src/app/writeguard';
import { canChangeCard } from '../../src/app/pending';
import { istStill, stillesMp3 } from '../../src/core/tonuino/stillerTon';
import { soundsSummary } from '../../src/features/workshop/sounds';
import { kopf, knoepfe, knopf } from './leser';
import { beimWeg } from './weg';
import { seiteAbbauen } from './bastler';

const fehlerText = (e: any) => (e?.message ?? String(e));
const zeile = (titel, unter?, klassen = []) => new Adw.ActionRow({ title: titel, subtitle: unter ?? '', title_lines: 0, subtitle_lines: 0, use_markup: false, css_classes: klassen });

/** Lädt die Ansagen (oder liest eine ZIP-Datei) und schreibt mp3/ und advert/. False, wenn keine Datei gewählt wurde. */
export async function ansagenInstallieren(f: Fenster, ausDatei: boolean, fortschritt: (p) => void, key = openCardKey()): Promise<boolean> {
  let zip;
  if (ausDatei) {
    const [file] = await plat().pickFiles({ multiple: false, extensions: ['zip'] });
    if (!file) return false;
    fortschritt({ kind: 'download', received: 0, total: file.size });
    zip = await file.read(0, file.size);
  } else {
    fortschritt({ kind: 'download', received: 0 });
    zip = await downloadWithProgress(plat().fetch, TNG_SOUNDS_URL, (received, total) => fortschritt({ kind: 'download', received, total }));
  }
  const pkg = await readSoundPackage(zip);
  fortschritt({ kind: 'install', done: 0, total: pkg.files.length });
  await writeGuard.during('sounds', () => workOnCard(key, (root) => installSystemSounds(root, pkg, { onProgress: (p) => fortschritt({ kind: 'install', done: p.done, total: p.total }) })));
  await rescan(key);
  await updateCatalog((c) => { c.systemSounds = { version: ausDatei ? 'eigene' : TNG_SYSTEM_SOUNDS.version, installedAt: Date.now() }; }, { key });
  const scan = card.value?.scan;
  const st = ausDatei && scan ? checkSystemSounds(scan, profile.value, releaseDecision.value.release) : null;
  if (st?.state === 'missing' || st?.state === 'incomplete') f.meldung('Ansagen aufgespielt. Es fehlen noch wichtige Ansagen.');
  else f.meldung('Systemansagen aufgespielt');
  return true;
}

/** Der Dialog zum Installieren (wie SoundsDialog). */
export function ansagenDialog(f: Fenster, fertig?: () => void) {
  const s = card.value;
  if (!s) return;
  if (!canChangeCard()) { f.meldung('Das Paket ist schon heruntergeladen. SD-Karte neu einlesen.'); return; }
  const classic = profile.value === 'classic21';
  const hasOld = !!(s.scan?.system.mp3 || s.scan?.system.advert);
  const d = new Adw.Dialog({ title: 'Systemansagen aufspielen', content_width: 480 });
  let laeuft = false;
  const key = zurKarte(f, d, () => laeuft);
  const seite = new Adw.PreferencesPage();
  const g = new Adw.PreferencesGroup({ description: `Ordner mp3 und advert.${classic ? '' : ' Aktuelle Ansagen von TonUINO-TNG, etwa 20 MB.'}` });
  seite.add(g);
  if (hasOld) g.add(zeile('Die vorhandenen Ordner mp3 und advert werden ersetzt. Eigene Ansagen darin gehen verloren.', undefined, ['warning']));
  if (classic) {
    const r = zeile('TonUINO 2.1 braucht die Ansagen aus dem ursprünglichen TonUINO-Projekt (ZIP-Datei).');
    const b = new Gtk.Button({ label: 'Ansagen für 2.1', valign: Gtk.Align.CENTER }); b.connect('clicked', () => linkOeffnen(f, CLASSIC21_SOUNDS_URL)); r.add_suffix(b);
    g.add(r);
  }
  const lauf = new Adw.PreferencesGroup({ visible: false });
  const balken = new Gtk.ProgressBar({ margin_top: 6 });
  const was = new Gtk.Label({ xalign: 0, wrap: true, css_classes: ['dim-label'] });
  lauf.add(was); lauf.add(balken);
  lauf.add(new Gtk.Label({ label: 'SD-Karte stecken lassen.', xalign: 0, wrap: true, css_classes: ['warning'], margin_top: 8 }));
  seite.add(lauf);
  const fehler = new Adw.Banner({ revealed: false });
  const fuss = new Gtk.Box({ spacing: 12, halign: Gtk.Align.END, margin_top: 8, margin_bottom: 12, margin_start: 16, margin_end: 16 });
  const abbr = new Gtk.Button({ label: 'Abbrechen' }); abbr.connect('clicked', () => d.close());
  const zipK = new Gtk.Button({ label: 'ZIP-Datei auswählen …', css_classes: classic ? ['suggested-action'] : [] });
  const los = new Gtk.Button({ label: 'Herunterladen und aufspielen', css_classes: ['suggested-action'], visible: !classic });
  fuss.append(abbr); fuss.append(zipK); fuss.append(los);
  if (!classic) g.add(zeile('Eigene Ansagen als ZIP-Datei gehen auch.', undefined, ['dim-label']));
  const run = async (ausDatei) => {
    fehler.revealed = false;
    for (const b of [abbr, zipK, los]) b.sensitive = false;
    d.can_close = false; laeuft = true;
    try {
      const ok = await ansagenInstallieren(f, ausDatei, (p) => {
        lauf.visible = true; g.visible = false;
        // Ablauf wie überall: „Schritt N von M: Titel“ (Audit 0.4.5, L9). Aus einer ZIP-Datei gibt es nur das Aufspielen.
        lauf.title = ausDatei ? 'Aufspielen' : p.kind === 'download' ? 'Schritt 1 von 2: Laden' : 'Schritt 2 von 2: Aufspielen';
        if (p.kind === 'download') { was.label = `Ansagen werden geladen … ${formatBytes(p.received)}${p.total ? ` von ${formatBytes(p.total)}` : ''}`; if (p.total) balken.fraction = p.received / p.total; else balken.pulse(); }
        else { was.label = `Ansage ${p.done} von ${p.total} …`; balken.fraction = p.total ? p.done / p.total : 0; }
      }, key);
      d.can_close = true;
      if (ok) { d.close(); fertig?.(); return; }
    } catch (e) {
      d.can_close = true;
      fehler.title = fehlerText(e); fehler.revealed = true; lauf.visible = false; g.visible = true;
      los.label = 'Noch einmal versuchen';
    }
    laeuft = false; kartePruefen();
    for (const b of [abbr, zipK, los]) b.sensitive = true;
  };
  zipK.connect('clicked', () => void run(true));
  los.connect('clicked', () => void run(false));
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.add_top_bar(fehler); tv.set_content(seite); tv.add_bottom_bar(fuss);
  d.set_child(tv);
  d.present(f.win);
}

export function systemAnsagen(f: Fenster) {
  const seite = new Adw.PreferencesPage();
  let gruppen = [], schluessel = '';
  const add = (g) => { seite.add(g); gruppen.push(g); return g; };
  let geplant = 0;
  const neu = () => { if (geplant) return; geplant = GLib.idle_add(0, () => { geplant = 0; zeichne(); return false; }); };
  let piepBusy = false;
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar());
  // Wie auf den anderen Seiten ohne SD-Karte.
  const leer = new Adw.StatusPage({ icon_name: 'media-flash-symbolic', title: 'Keine SD-Karte', vexpand: true });
  leer.set_child(new Gtk.Button({ label: 'SD-Karte selbst wählen …', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.CENTER, action_name: 'win.oeffnen' }));

  const zeichne = () => {
    const s = card.value;
    const k = JSON.stringify([s?.status, s?.volume?.id, s?.scan?.system, profile.value, s?.catalog?.systemSounds, piepBusy]);
    if (k === schluessel) return;
    schluessel = k;
    for (const g of gruppen.splice(0)) seite.remove(g);
    tv.content = s ? seite : leer;
    if (!s) return;
    if (s.status === 'scanning') { add(kopf('SD-Karte wird gelesen …', '')); return; }
    if (s.status === 'error' || !s.scan) { add(kopf('Die SD-Karte ließ sich nicht lesen.', s.error || '', 'error')); add(knoepfe(knopf('Noch einmal versuchen', () => void openVolume(s.volume), true))); return; }
    const sum0 = soundsSummary(s.scan, profile.value, s.catalog?.systemSounds, releaseDecision.value);
    const sum = { ...sum0, action: sum0.action.replace('installieren', 'aufspielen') };
    const ok = sum.state === 'ok';
    // Stand, Knopf und „Mehr“ in einer Gruppe: eine Spalte, bündig mit der Karte (Audit 0.5.4, W4).
    const g = add(new Adw.PreferencesGroup());
    const stand = zeile(sum.title, sum.text.replace(' Der Knopf unten spielt sie auf.', ''));
    stand.add_prefix(new Gtk.Image({ icon_name: ok ? 'emblem-ok-symbolic' : 'dialog-error-symbolic', pixel_size: 24, css_classes: [ok ? 'success' : 'error'], valign: Gtk.Align.CENTER }));
    const los = new Gtk.Button({ label: sum.action, valign: Gtk.Align.CENTER, css_classes: ok ? [] : ['suggested-action'] });
    los.connect('clicked', () => ansagenDialog(f));
    stand.add_suffix(los);
    g.add(stand);
    for (const w of [sum.duplicates, sum.oversized].filter(Boolean)) {
      const r = zeile(w); r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'], valign: Gtk.Align.CENTER })); g.add(r);
    }

    // Mehr: Zahlen, Piepton, Anhören
    const ex = new Adw.ExpanderRow({ title: 'Mehr', subtitle: 'Ordner und Versionen, Piepton beim Auflegen, Ansagen anhören' });
    g.add(ex);
    for (const x of sum.facts) ex.add_row(new Adw.ActionRow({ title: x.label, subtitle: x.value, use_markup: false, subtitle_lines: 0, css_classes: ['property'] }));
    const mp3 = s.scan.system.mp3;
    const piep = mp3?.files.find((x) => x.number === 262 && x.ext === 'mp3');
    if (profile.value === 'tng' && mp3 && piep) {
      if (istStill(piep.size)) ex.add_row(zeile('Piepton beim Auflegen: aus', `Wieder an mit „${sum.action}“.`));
      else {
        const r = zeile('Piepton beim Auflegen: an', 'Die Datei bleibt da, nur still: Ohne sie spielt die Box nur die erste Karte.');
        const aus = new Gtk.Button({ label: 'Ausschalten', valign: Gtk.Align.CENTER, sensitive: !piepBusy });
        aus.connect('clicked', async () => {
          if (!canChangeCard()) { f.meldung('Das Paket ist schon heruntergeladen. SD-Karte neu einlesen.'); return; }
          piepBusy = true; neu();
          try { const key = openCardKey(); await writeGuard.during('sounds', () => workOnCard(key, async (root) => { const dir = await root.dir(mp3.dirName); await dir.write(piep.name, stillesMp3()); })); await rescan(key); f.meldung('Piepton aus'); }
          catch (e) { f.meldung(`Piepton ließ sich nicht ausschalten: ${fehlerText(e)}`); }
          piepBusy = false; schluessel = ''; neu();
        });
        r.add_suffix(aus); ex.add_row(r);
      }
    }
    const files = ['mp3', 'advert'].flatMap((dn) => { const sys = s.scan.system[dn]; return sys ? sys.files.map((x) => ({ key: `${sys.dirName}/${x.name}`, dir: sys.dirName, name: x.name })) : []; });
    if (files.length) {
      const r = new Adw.ComboRow({ title: 'Ansage anhören', model: Gtk.StringList.new(files.map((x) => x.key)), enable_search: true });
      const sp = new Gtk.Button({ icon_name: 'media-playback-start-symbolic', valign: Gtk.Align.CENTER, css_classes: ['flat'], tooltip_text: 'Abspielen' });
      sp.connect('clicked', () => { const x = files[r.selected]; if (x) f.spiele(GLib.build_filenamev([s.volume.root.path, x.dir, x.name]), sp); });
      r.connect('notify::selected', () => f.stoppe());
      r.add_suffix(sp); ex.add_row(r);
    }
  };

  const aus = effect(() => { void card.value; void profile.value; neu(); });
  const page = new Adw.NavigationPage({ title: 'Systemansagen', child: tv });
  page.connect('hidden', () => f.stoppe());
  beimWeg(page, () => aus());
  seiteAbbauen(page); // Audit 0.4.8, T1/F2
  f.nav.push(page);
  zeichne();
  return page;
}
