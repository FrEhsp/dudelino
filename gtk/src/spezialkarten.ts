// Spezialkarten (Modifikationskarten, Admin-Karte, „Nochmal“) wie SpecialCardDialog.tsx in 0.7.4:
// eine Seite mit den Karten, die schon in der Liste stehen (einrichten, entfernen), und „Spezialkarte hinzufügen“.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import { effect } from '@preact/signals';
import { zurKarte } from './kartenwechsel';
import { openCardKey, profile, releaseDecision } from '../../src/app/state';
import { adminCard, DANCE_PAUSES, MODIFIER_HOWTO, modeByCode, modifierCard, modifierNeeds, modifiersFor, modifierUnsupportedFor, SLEEP_MINUTES, sleepMaxMinutes } from '../../src/core/tonuino/modes';
import { sleepMinutesProblem } from '../../src/core/tonuino/cardedit';
import { addExtraCard, alreadyListedNote, cardItems, extraLabel, extras, isFolderExtra, removeExtraCard, sameCard } from '../../src/features/cards/items';
import { karteEinrichten } from './karte';
import { beimWeg } from './weg';

const fehlerText = (e: any) => (e?.message ?? String(e));
// Die Symbole der Karten aus dem Adwaita-Symbolsatz.
const SYMBOL = {
  // KiTa: emoji-people statt accessories-dictionary (nur in „legacy“), Spiel: emoji-activities (Audit 0.4.8, S1, S3).
  moon: 'weather-clear-night-symbolic', 'music-pause': 'audio-x-generic-symbolic', 'flame-water-wind': 'emoji-activities-symbolic', baby: 'face-smile-symbolic',
  school: 'emoji-people-symbolic', 'repeat-1': 'media-playlist-repeat-song-symbolic', bluetooth: 'bluetooth-symbolic', 'list-music': 'view-list-bullet-symbolic',
  pause: 'media-playback-pause-symbolic', power: 'system-shutdown-symbolic', infinity: 'media-playlist-repeat-symbolic', lock: 'system-lock-screen-symbolic', shield: 'security-high-symbolic',
};

/** Die gängigsten Spezialkarten: auf der leeren Seite gleich zum Anlegen. */
const HAEUFIG = ['m1', 'm4', 'admin'];

function optionen(prof, release) {
  const mods = modifiersFor(prof).map((m) => ({
    id: `m${m.code}`, name: m.name, tagline: m.tagline, icon: SYMBOL[m.symbol] ?? 'starred-symbolic', params: m.params,
    needs: modifierNeeds(m, release), unsupported: prof === 'tng' ? modifierUnsupportedFor(m, release) : undefined, build: (sp) => modifierCard(m.code, sp),
  }));
  const extra = [{ id: 'admin', name: 'Admin-Karte', tagline: 'Öffnet das Admin-Menü der Box, auch wenn es gesperrt ist.', icon: 'dialog-password-symbolic', params: 'none', build: () => adminCard() }];
  if (prof === 'tng') {
    const again = modeByCode(11);
    extra.push({ id: 'again', name: again.name, tagline: again.tagline, icon: 'edit-undo-symbolic', params: 'none', build: () => ({ folder: 0xff, mode: 11, special: 0, special2: 0 }) });
  }
  return { mods, extra };
}

/** Die Seite „Spezialkarten“: was in der Liste steht, und neue dazu. */
export function spezialkarten(f: Fenster) {
  const seite = new Adw.PreferencesPage();
  // Ohne Gruppentitel: „Spezialkarten“ steht schon oben (Audit 0.4.5, L17).
  const liste = new Adw.PreferencesGroup();
  const neu = new Gtk.Button({ label: 'Spezialkarte hinzufügen …', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.START, margin_top: 12 });
  neu.connect('clicked', () => spezialkarteDialog(f));
  seite.add(liste);
  // Noch keine: kompakt, mit Karten-Symbol, die gängigsten Spezialkarten gleich als Zeilen und der Knopf für alle
  // anderen (Audit 0.5.5 R6; vorher ein großer grauer Stern auf leerer Seite).
  const leerInhalt = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 18 });
  const haeufig = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE });
  leerInhalt.append(haeufig);
  const leerKnopf = new Gtk.Button({ label: 'Andere Spezialkarte …', css_classes: ['pill'], halign: Gtk.Align.CENTER });
  leerKnopf.connect('clicked', () => spezialkarteDialog(f));
  leerInhalt.append(leerKnopf);
  const leer = new Adw.StatusPage({ icon_name: 'auth-smartcard-symbolic', title: 'Noch keine Spezialkarten', css_classes: ['compact'], child: new Adw.Clamp({ maximum_size: 520, child: leerInhalt }) });
  let haeufigZeilen = [];
  const haeufigBauen = (prof) => {
    for (const z of haeufigZeilen.splice(0)) haeufig.remove(z);
    const { mods, extra } = optionen(prof, releaseDecision.peek().release);
    for (const id of HAEUFIG) {
      const o = [...mods, ...extra].find((x) => x.id === id);
      if (!o) continue;
      const z = new Adw.ActionRow({ title: o.name, subtitle: o.tagline, activatable: true, use_markup: false, subtitle_lines: 0 });
      z.add_prefix(new Gtk.Image({ icon_name: o.icon }));
      z.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
      z.connect('activated', () => spezialkarteDialog(f, undefined, id));
      haeufig.append(z); haeufigZeilen.push(z);
    }
  };
  const stapel = new Gtk.Stack();
  stapel.add_named(seite, 'liste'); stapel.add_named(leer, 'leer');
  let zeilen = [];
  const bau = () => {
    const prof = profile.value;
    const items = cardItems.value.filter((it) => it.extra && !isFolderExtra(it.data));
    for (const z of zeilen) liste.remove(z);
    zeilen = [];
    stapel.visible_child_name = items.length ? 'liste' : 'leer';
    if (!items.length) haeufigBauen(prof);
    const dazu = (w) => { liste.add(w); zeilen.push(w); };
    for (const it of items) {
      const z = new Adw.ActionRow({ title: it.title, subtitle: [((t) => t.charAt(0).toUpperCase() + t.slice(1))(it.description.replace(/^[^:]+:\s*/, '')), it.unsupported ?? it.needs ?? ''].filter(Boolean).join('\n'), title_lines: 0, subtitle_lines: 0, use_markup: false });
      const ein = new Gtk.Button({ label: 'Einrichten', valign: Gtk.Align.CENTER });
      ein.connect('clicked', () => karteEinrichten(f, undefined, { data: it.data, label: it.title }));
      const weg = new Gtk.Button({ icon_name: 'user-trash-symbolic', tooltip_text: 'Aus der Liste nehmen', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
      // Ohne Rückfrage weg, darum mit „Rückgängig“ (vorher verschwand die Zeile kommentarlos).
      weg.connect('clicked', () => { const key = openCardKey(); return removeExtraCard(it.extra.id)
        .then(() => f.meldung(`„${it.title}“ aus der Liste genommen`, { aktion: { label: 'Rückgängig', run: () => void addExtraCard(it.data, it.extra.label, key).catch((e) => f.meldung(`Das ging nicht: ${fehlerText(e)}`, { fehler: true })) } }))
        .catch((e) => f.meldung(`Das ging nicht: ${fehlerText(e)}`, { fehler: true })); });
      z.add_suffix(ein); z.add_suffix(weg);
      dazu(z);
    }
    if (items.length) dazu(neu);
    void prof;
  };
  const aus = effect(bau);
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(stapel);
  const page = new Adw.NavigationPage({ title: 'Spezialkarten', child: tv, tag: 'spezialkarten' });
  beimWeg(page, aus);
  f.nav.push(page);
  return page;
}

/** „Spezialkarte hinzufügen“: eine wählen, ihre Einstellung, in die Liste. */
export function spezialkarteDialog(f: Fenster, danach?: () => void, startId?: string) {
  const prof = profile.peek();
  const { mods, extra } = optionen(prof, releaseDecision.peek().release);
  const s = { pick: [...mods, ...extra].find((o) => o.id === startId) ?? mods[0] ?? extra[0], minutes: 15, own: null, atEnd: false, pause: 0 };
  const dlg = new Adw.Dialog({ title: 'Spezialkarte hinzufügen', content_width: 760, content_height: 640, width_request: 360, height_request: 320 });
  const key = zurKarte(f, dlg); // die Liste gehört zur Box
  const split = new Adw.NavigationSplitView({ min_sidebar_width: 260, max_sidebar_width: 300 });
  // Links: die Karten
  const links = new Adw.PreferencesPage();
  const gm = new Adw.PreferencesGroup({ title: 'Modifikationskarten' });
  const gx = new Adw.PreferencesGroup({ title: 'Weitere Karten' });
  links.add(gm); links.add(gx);
  let erster = null;
  const radio = (o, g) => {
    const r = new Adw.ActionRow({ title: o.name, activatable: true, use_markup: false });
    const c = new Gtk.CheckButton({ active: o === s.pick, css_classes: ['selection-mode'] });
    if (erster) c.set_group(erster); else erster = c;
    r.add_prefix(c); r.add_prefix(new Gtk.Image({ icon_name: o.icon }));
    r.activatable_widget = c;
    c.connect('toggled', () => { if (c.active) { s.pick = o; zeige(); split.show_content = true; } });
    // Schmal: auch die schon gewählte Karte öffnet ihre Seite.
    r.connect('activated', () => { if (c.active) split.show_content = true; });
    g.add(r);
  };
  for (const o of mods) radio(o, gm);
  for (const o of extra) radio(o, gx);
  const lv = new Adw.ToolbarView(); lv.add_top_bar(new Adw.HeaderBar()); lv.set_content(links);
  split.set_sidebar(new Adw.NavigationPage({ title: 'Spezialkarte hinzufügen', child: lv }));
  // Rechts: die gewählte Karte
  const rechts = new Adw.PreferencesPage();
  const kopf = new Adw.PreferencesGroup();
  rechts.add(kopf);
  const einst = new Adw.PreferencesGroup();
  rechts.add(einst);
  const wie = new Adw.PreferencesGroup();
  rechts.add(wie);
  const fuss = new Gtk.Box({ spacing: 12, halign: Gtk.Align.END, margin_top: 6, margin_bottom: 12, margin_end: 12 });
  const ab = new Gtk.Button({ label: 'Abbrechen' });
  const ok = new Gtk.Button({ label: 'Hinzufügen', css_classes: ['suggested-action'] });
  fuss.append(ab); fuss.append(ok);
  const rv = new Adw.ToolbarView(); rv.add_top_bar(new Adw.HeaderBar()); rv.set_content(rechts); rv.add_bottom_bar(fuss);
  const rechtsSeite = new Adw.NavigationPage({ title: 'Karte', child: rv });
  split.set_content(rechtsSeite);
  dlg.set_child(split);
  // Schmal (Handy): erst die Liste, dann die Karte als eigene Seite (Audit 0.4.8, L2).
  const schmal = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 600sp') });
  schmal.add_setter(split, 'collapsed', true);
  dlg.add_breakpoint(schmal);
  let kz = [], ez = [];
  const weg = (g, arr) => { for (const z of arr) g.remove(z); arr.length = 0; };
  const daten = () => {
    const typed = s.own === null ? s.minutes : /^\d{1,3}$/.test(String(s.own).trim()) ? Number(s.own) : 0;
    const problem = s.pick.params === 'sleep' && s.own !== null ? sleepMinutesProblem(typed, prof) : undefined;
    const sp = s.pick.params === 'sleep' ? (problem ? 15 : typed) + (s.atEnd && prof === 'tng' ? 0x80 : 0) : s.pick.params === 'dancePause' && prof === 'tng' ? s.pause : 0;
    return { data: s.pick.build(sp), problem };
  };
  const pruefe = () => {
    const { data, problem } = daten();
    const listed = extras.peek().find((x) => sameCard(x, data));
    weg(kopf, kz.filter((z) => z._doppelt)); kz = kz.filter((z) => !z._doppelt);
    if (listed) { const z = new Adw.ActionRow({ title: alreadyListedNote(listed, prof), title_lines: 0, use_markup: false, css_classes: ['warning'] }); z._doppelt = true; z.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic' })); kopf.add(z); kz.push(z); }
    ok.sensitive = !listed && !problem;
    if (minutenZeile) minutenZeile.subtitle = problem ?? `Jede Zahl von 1 bis ${sleepMaxMinutes(prof)}.`;
  };
  let minutenZeile = null;
  const zeige = () => {
    weg(kopf, kz); weg(einst, ez); minutenZeile = null;
    const o: any = s.pick;
    rechtsSeite.title = o.name;
    kopf.description = o.tagline;
    const warn = (t, kl) => { const z = new Adw.ActionRow({ title: t, title_lines: 0, use_markup: false, css_classes: [kl] }); z.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic' })); kopf.add(z); kz.push(z); };
    if (o.unsupported) warn(o.unsupported, 'error'); else if (o.needs) warn(o.needs, 'warning');
    const dazu = (z) => { einst.add(z); ez.push(z); };
    if (o.params === 'sleep') {
      einst.title = prof === 'tng' ? 'Ausschalten nach' : 'Anhalten nach';
      const werte = [...SLEEP_MINUTES, -1];
      const wahl = new Adw.ComboRow({ title: 'Minuten', model: Gtk.StringList.new([...SLEEP_MINUTES.map((m) => `${m} Min.`), 'Andere']) });
      wahl.selected = s.own === null ? Math.max(0, (SLEEP_MINUTES as readonly number[]).indexOf(s.minutes)) : werte.length - 1;
      dazu(wahl);
      const eigen = new Adw.SpinRow({ title: 'Eigene Zahl', adjustment: new Gtk.Adjustment({ lower: 1, upper: sleepMaxMinutes(prof), step_increment: 1, page_increment: 10, value: Number(s.own ?? s.minutes) || 15 }), visible: s.own !== null, subtitle_lines: 0 });
      minutenZeile = eigen;
      dazu(eigen);
      wahl.connect('notify::selected', () => {
        const m = werte[wahl.selected];
        if (m === -1) { s.own = String(eigen.value); eigen.visible = true; } else { s.own = null; s.minutes = m; eigen.visible = false; }
        pruefe();
      });
      eigen.connect('notify::value', () => { if (s.own !== null) { s.own = String(eigen.value); pruefe(); } });
      if (prof === 'tng') {
        const sw = new Adw.SwitchRow({ title: 'Erst am Ende des Titels ausschalten', subtitle: 'Kein Abbruch mitten im Satz.', active: s.atEnd });
        sw.connect('notify::active', () => { s.atEnd = sw.active; pruefe(); });
        dazu(sw);
      } else dazu(new Adw.ActionRow({ title: 'Mit TonUINO 2.1 hält die Box nach der Zeit nur an. Ganz aus geht sie dann mit dem Standby-Timer.', title_lines: 0, css_classes: ['dim-label'] }));
    } else if (o.params === 'dancePause' && prof === 'tng') {
      einst.title = 'Spielzeit zwischen den Pausen';
      const wahl = new Adw.ComboRow({ title: 'Dauer', model: Gtk.StringList.new([...DANCE_PAUSES]) });
      wahl.selected = s.pause;
      wahl.connect('notify::selected', () => { s.pause = wahl.selected; pruefe(); });
      dazu(wahl);
    } else einst.title = '';
    // Ohne „So geht’s:“ davor (Audit 0.5.5 R3); der Satz im Kern bleibt für Sticker-Rückseite und Hilfe.
    const howto = o.id.startsWith('m') ? MODIFIER_HOWTO.replace(/^So geht’s:\s*/, '').replace(/^./, (c) => c.toUpperCase()).replace(' wieder.', '.') : o.id === 'admin' ? 'Gut aufheben, wo die Kinder nicht drankommen.' : 'Spielt, was zuletzt lief.';
    wie.description = howto;
    pruefe();
  };
  ab.connect('clicked', () => dlg.close());
  ok.connect('clicked', async () => {
    ok.sensitive = false;
    const { data } = daten();
    try {
      await addExtraCard(data, extraLabel(data, prof), key);
      dlg.close();
      // Aus „Karte einrichten“: die Seite zeigt die neue Karte gleich, ohne Meldung über eine Liste (Audit R3 Sticker 2).
      if (!danach) f.meldung(`${s.pick.name} steht in der Liste`);
      danach?.();
    } catch (e) { f.meldung(`Die Karte ließ sich nicht hinzufügen: ${fehlerText(e)}`, { fehler: true }); ok.sensitive = true; }
  });
  zeige();
  if (startId) split.show_content = true; // von der leeren Seite: gleich die gewählte Karte
  dlg.present(f.win);
  return dlg;
}
