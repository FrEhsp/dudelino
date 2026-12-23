// „Einstellungen“ (SettingsPage aus 0.7.4): Abschnitte, Texte und Auswahlen kommen aus features/settings/options.ts.
// Eine Spalte bis 720 px. Ein Info-Knopf nur dort, wo die Zeile allein nicht reicht; er führt auch in die Hilfe.
import type { Fenster } from './main';
import { RELEASES_URL, releasesHost, setUpdateCheck, updateCheck } from '../../src/app/updatecheck';
import { arbeitskopieAn, arbeitskopieSetzen, hauptordnerKurz } from './arbeitskopie';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import { effect } from '@preact/signals';
import { plat, profile, resetSettings, setProfile, settings, updateSettings } from '../../src/app/state';
import { adminAccessFor } from '../../src/core/tonuino/boxguide';
import { ADMIN_ACCESS, BITRATES, CARD_METHODS, checkBoxAddress, PROFILES, SETTING_TEXTS, SETTINGS_SECTIONS, SPLIT_MINUTES, THEMES, TNG_RELEASES } from '../../src/features/settings/options';
import { beimWeg, menueMitTipp } from './weg';
import { boxWritesCards } from '../../src/features/workshop/writeability';
import { fehlerMeldung } from '../../src/core/fehlertext';
import { hilfeSeite } from './hilfe';
import { seiteAbbauen } from './bastler';

const AUSWAHL = {
  theme: () => THEMES,
  profile: () => PROFILES,
  // Nur die Arten, die die Firmware der Box kennt (Rechenaufgabe nur bei 2.1).
  adminAccess: () => ADMIN_ACCESS.filter((c) => adminAccessFor(profile.value).includes(c.value)).map((c) => ({ ...c, label: c.short ?? c.label })),
  tngRelease: () => TNG_RELEASES,
  bitrateKbps: () => BITRATES.map((b) => ({ value: b.value, label: `${b.word[0].toUpperCase()}${b.word.slice(1)} (${b.label})` })),
  splitMinutes: () => SPLIT_MINUTES.map((m) => ({ value: m, label: `etwa ${m} Minuten` })),
  // Dieselben Wege in derselben Reihenfolge wie „Womit“ auf der Karten-Seite (karte.ts wege()); „An der Box“ ist
  // die Voreinstellung und fehlte hier: die Zeile zeigte „Mit dem NFC-Leser“, obwohl das nicht galt (W4).
  cardMethod: () => {
    const { nfcReader, wifiBox } = plat().capabilities;
    // „USB an die Box“ nur für eine Box, die Karten selbst schreibt (wie auf der Karten-Seite, Audit 0.4.8, 8a).
    const usb = boxWritesCards.value || settings.value.cardMethod === 'usb';
    return [nfcReader && 'reader', 'box', 'qr', usb && 'usb', wifiBox && 'wifi'].filter(Boolean)
      .map((v) => (v === 'usb' ? { value: 'usb', label: 'USB an die Box' } : CARD_METHODS.find((m) => m.value === v)));
  },
};

/**
 * Was die Seite nicht zeigt: „Töne“ (doneSound) braucht einen AudioContext, den es in GJS nicht gibt.
 * Ein Schalter ohne Wirkung täuscht etwas vor (Audit 0.4.5, A6).
 */
const VERSTECKT = new Set<string>([]);

/** Nur hier ein Info-Knopf (Audit 0.4.5, L12): Der Untertitel reicht nicht, um richtig zu wählen. */
const MIT_INFO = new Set(['profile', 'tngRelease', 'adminAccess', 'boostQuietMp3', 'bitrateKbps', 'pureNumbers']);

/**
 * Untertitel nur, wo die Zeile allein die Folge nicht sagt (Audit 0.5.4, W3). Leer: der Titel sagt es schon,
 * oder die Erklärung steht im Info-Knopf. Was hier fehlt, gilt wie in options.ts.
 */
const UNTERTITEL = {
  findCovers: '',
  profile: '', // steht im Info-Knopf
  tngRelease: '', // steht im Info-Knopf
  adminAccess: '', // steht im Info-Knopf
  bitrateKbps: '', // steht im Info-Knopf
  stripTags: '',
  joinTracks: '',
  monoSpeech: '',
  episodePlanner: 'Jedes Album bekommt eine eigene Karte „von Titel … bis …“.',
  stickerBacks: 'Titelliste oder QR-Code, für beidseitiges Drucken.',
  announceTitles: 'Vor jedem Titel sagt eine Stimme seinen Namen.',
  recordAudio: '',
};
/** Sätze, die vom Untertitel in den Info-Knopf wandern, weil die Erklärung dort hingehört. */
const IN_INFO = new Set(['profile', 'bitrateKbps']);
const untertitel = (key, tx) => (key in UNTERTITEL ? UNTERTITEL[key] : tx.hint);
const infoTexte = (key, tx) => (IN_INFO.has(key) && tx.hint ? [tx.hint, ...tx.more] : tx.more);

/** Die Firmware der Box: bei offener Karte gilt, was die Karte gemerkt hat. setProfile ändert beides (Audit 0.4.5, B15). */
const wert = (key) => (key === 'profile' ? profile.value : settings.value[key]);

/** Hell, dunkel oder wie der Computer. */
export function themaAnwenden() {
  const t = settings.peek().theme;
  Adw.StyleManager.get_default().set_color_scheme(t === 'light' ? Adw.ColorScheme.FORCE_LIGHT : t === 'dark' ? Adw.ColorScheme.FORCE_DARK : Adw.ColorScheme.DEFAULT);
}

/** Ein kleiner Info-Knopf mit den Absätzen von „Mehr erfahren“ und dem Weg in die Hilfe. */
function mehrKnopf(f: Fenster, absaetze: string[], hilfe?: string) {
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, margin_top: 10, margin_bottom: 10, margin_start: 10, margin_end: 10 });
  const texte = absaetze.map((a) => new Gtk.Label({ label: a, wrap: true, xalign: 0, max_width_chars: 52 }));
  for (const t of texte) box.append(t);
  const pop = new Gtk.Popover({ child: box });
  // Nie breiter als das Fenster: bei 390 px ging das Popover sonst gar nicht auf (Audit R1 Layout 4).
  pop.connect('show', () => { const n = Math.max(20, Math.min(52, Math.floor(((f.win?.get_width?.() ?? 800) - 90) / 8))); for (const t of texte) t.max_width_chars = n; });
  if (hilfe) {
    const k = new Gtk.Button({ label: 'In der Hilfe weiterlesen', css_classes: ['flat'], halign: Gtk.Align.START });
    k.connect('clicked', () => { pop.popdown(); hilfeSeite(f, hilfe); });
    box.append(k);
  }
  return menueMitTipp({ icon_name: 'help-about-symbolic', css_classes: ['flat'], valign: Gtk.Align.CENTER, tooltip_text: 'Mehr erfahren', popover: pop });
}

export function einstellungenSeite(f: Fenster) {
  const spalte = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 24, margin_top: 24, margin_bottom: 32, margin_start: 12, margin_end: 12 });
  const neu: (() => void)[] = [];
  const fehler = (e) => f.meldung(`Speichern hat nicht geklappt: ${fehlerMeldung(e)}`, { fehler: true });
  const setze = (key, v) => {
    if (key === 'profile') { void setProfile(v).catch(fehler); return; }
    updateSettings({ [key]: v });
    if (key === 'theme') themaAnwenden();
  };
  // „Fehlende Cover selbst suchen“ gehört zu „Titel hinzufügen“, nicht zu „Aussehen“ (Audit 0.4.8, L18).
  const abschnitte = SETTINGS_SECTIONS.map((x) => ({ ...x, keys: x.id === 'aussehen' ? x.keys.filter((k) => k !== 'findCovers') : x.id === 'hinzufuegen' ? [...x.keys, ...(x.keys.includes('findCovers') ? [] : ['findCovers'])] : x.keys }));
  for (const sec of abschnitte) {
    const keys = sec.keys.filter((k) => SETTING_TEXTS[k] && !VERSTECKT.has(k));
    if (!keys.length) continue;
    const g = new Adw.PreferencesGroup({ title: sec.title, description: sec.intro });
    for (const key of keys) {
      const tx = SETTING_TEXTS[key];
      let r;
      if (typeof settings.peek()[key] === 'boolean' && MIT_INFO.has(key) && tx.more?.length) {
        // Mit ⓘ: der Knopf vor dem Schalter, damit alle Schalter in einer Flucht stehen (Audit 0.4.8, L18).
        r = new Adw.ActionRow({ title: tx.label, subtitle: untertitel(key, tx), subtitle_lines: 0 });
        const sw = new Gtk.Switch({ active: wert(key), valign: Gtk.Align.CENTER });
        // „Leise MP3s lauter machen“ wirkt nur zusammen mit „Gleiche Lautstärke“: nur den Schalter sperren und den Grund nennen, ⓘ bleibt klickbar.
        if (key === 'boostQuietMp3') { const zeile = r; neu.push(() => { const an = !!settings.value.normalizeLoudness; sw.sensitive = an; zeile.subtitle = an ? untertitel(key, tx) : `Nur mit „${SETTING_TEXTS.normalizeLoudness.label}“`; }); }
        sw.connect('notify::active', () => { if (wert(key) !== sw.active) setze(key, sw.active); });
        neu.push(() => { if (sw.active !== wert(key)) sw.active = wert(key); });
        r.add_suffix(mehrKnopf(f, infoTexte(key, tx), tx.help)); r.add_suffix(sw); r.activatable_widget = sw;
      } else if (typeof settings.peek()[key] === 'boolean') {
        r = new Adw.SwitchRow({ title: tx.label, subtitle: untertitel(key, tx), subtitle_lines: 0, active: wert(key) });
        r.connect('notify::active', () => { if (wert(key) !== r.active) setze(key, r.active); });
        neu.push(() => { if (r.active !== wert(key)) r.active = wert(key); });
      } else if (AUSWAHL[key]) {
        r = new Adw.ActionRow({ title: tx.label, subtitle: untertitel(key, tx), subtitle_lines: 0 });
        let liste = AUSWAHL[key]();
        const dd = new Gtk.DropDown({ model: Gtk.StringList.new(liste.map((c) => c.label)), valign: Gtk.Align.CENTER });
        let baut = false;
        const zeigen = () => {
          const l = AUSWAHL[key]();
          baut = true;
          if (l.map((c) => c.label).join('\n') !== liste.map((c) => c.label).join('\n')) { liste = l; dd.model = Gtk.StringList.new(l.map((c) => c.label)); }
          const i = liste.findIndex((c) => c.value === wert(key));
          // Eine Wahl, die die Firmware nicht kennt (Rechenaufgabe bei TNG), wirkt wie „Tasten“.
          const j = i >= 0 ? i : Math.max(0, liste.findIndex((c) => c.value === 'buttons'));
          if (dd.selected !== j) dd.selected = j;
          baut = false;
        };
        zeigen();
        dd.connect('notify::selected', () => { if (baut) return; const v = liste[dd.selected]?.value; if (v !== undefined && v !== wert(key)) setze(key, v); });
        neu.push(zeigen);
        r.add_suffix(dd); r.activatable_widget = dd;
      } else if (key === 'boxAddress') {
        r = new Adw.EntryRow({ title: tx.label, text: settings.peek().boxAddress ?? '', show_apply_button: true });
        r.connect('apply', () => {
          const c = checkBoxAddress(r.text);
          if (c.ok === true) { updateSettings({ boxAddress: c.value }); r.remove_css_class('error'); } else { r.add_css_class('error'); f.meldung(c.message, { fehler: true }); }
        });
        // Nach „Zurücksetzen“ zeigt das Feld den neuen Wert, nicht den alten (Klicktest 17.11.).
        { const feld = r; neu.push(() => { const v = settings.peek().boxAddress ?? ''; if (feld.text !== v) { feld.text = v; feld.remove_css_class('error'); } }); }
      } else continue;
      if (MIT_INFO.has(key) && tx.more?.length && typeof settings.peek()[key] !== 'boolean') r.add_suffix(mehrKnopf(f, infoTexte(key, tx), tx.help));
      g.add(r);
    }
    spalte.append(g);
  }
  // Arbeitskopie (Frank 15.11.): die ganze Karte auf dem PC; ohne Karte wird damit gearbeitet.
  const ag = new Adw.PreferencesGroup({ title: 'Arbeitskopie' });
  const ar = new Adw.SwitchRow({ title: 'Arbeitskopie auf dem PC', subtitle: hauptordnerKurz(), active: arbeitskopieAn() });
  ar.connect('notify::active', () => { if (ar.active !== arbeitskopieAn()) arbeitskopieSetzen(ar.active); });
  ag.add(ar);
  spalte.append(ag);
  // Neue Versionen (Frank 01.12.2026): ab Werk an, fragt einmal am Tag nach.
  if (/^https:\/\//.test(RELEASES_URL)) {
    const vg = new Adw.PreferencesGroup({ title: 'Neue Versionen' });
    const vr = new Adw.SwitchRow({ title: 'Auf neue Versionen hinweisen', subtitle: `Einmal am Tag bei ${releasesHost()} nachsehen`, active: updateCheck.peek().on });
    vr.connect('notify::active', () => { if (vr.active !== updateCheck.peek().on) setUpdateCheck(vr.active); });
    vg.add(vr);
    spalte.append(vg);
  }
  // „Einstellungen zurücksetzen …“ (wie 0.7.4): alles wie beim ersten Start.
  const zg = new Adw.PreferencesGroup();
  const zr = new Adw.ActionRow({ title: 'Einstellungen zurücksetzen …', activatable: true });
  zr.add_suffix(new Gtk.Image({ icon_name: 'edit-undo-symbolic' }));
  zr.connect('activated', () => {
    void f.frage('Einstellungen zurücksetzen?', `Wie beim ersten Start. ${arbeitskopieAn() ? 'SD-Karte, Sticker und der Ordner der Arbeitskopie' : 'SD-Karte und Sticker'} bleiben.`, 'Zurücksetzen', Adw.ResponseAppearance.DESTRUCTIVE, undefined, [], true)
      .then((ja) => { if (ja) { resetSettings(); ar.active = false; themaAnwenden(); f.meldung('Einstellungen zurückgesetzt'); } });
  });
  zg.add(zr);
  spalte.append(zg);
  // Breiter als Adw.PreferencesPage (600 px), damit bei 1440 mehr Gruppen ohne Scrollen zu sehen sind.
  const clamp = new Adw.Clamp({ maximum_size: 720, tightening_threshold: 560, child: spalte });
  const sw = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, vexpand: true, child: clamp });
  const aus = effect(() => { void settings.value; void profile.value; for (const n of neu) n(); });
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(sw);
  const page = new Adw.NavigationPage({ title: 'Einstellungen', child: tv, tag: 'einstellungen' });
  beimWeg(page, () => aus());
  seiteAbbauen(page); // Audit 0.4.8, T1/F2
  f.nav.push(page);
  return page;
}
