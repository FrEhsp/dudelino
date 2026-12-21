// Box einstellen (wie BoxSettingsTool.tsx in 0.7.4): in Sätzen wählen, dann zeigt die Seite,
// welche Tasten du an der Box drückst. Die Regeln sind settingsguide.ts und verhalten.ts aus 0.7.4.
// @ts-nocheck
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { keyCount, adminKeys } from '../../src/core/tonuino/adminkeys';
import { adminAccessFor, effectiveAccess } from '../../src/core/tonuino/boxguide';
import { FACTORY_SETTINGS, MAX_VOLUME, settingsGuide, volumeProblem } from '../../src/core/tonuino/settingsguide';
import { profile, setProfile, settings, updateSettings } from '../../src/app/state';
import { ADMIN_ACCESS } from '../../src/features/settings/options';
import { NOTHING_ON, applied, currentValues, doneNote, draftFrom, knowledge, verhalten, visibleParts, wishOf } from '../../src/features/workshop/verhalten';
import { knownBuild } from '../../src/features/workshop/boxbuild';
import { HEADPHONE_PRESETS, hasHeadphoneDetection, headphoneGuide } from '../../src/features/workshop/headphones';
import { logSession } from '../../src/features/workshop/logsession';
import { saetze } from './saetze';
import { seiteAbbauen } from './bastler';

const accessLabel = (a) => ADMIN_ACCESS.find((c) => c.value === a)?.label ?? a;
const text = (t, klassen = []) => new Gtk.Label({ label: t, xalign: 0, wrap: true, css_classes: klassen });
const fehlerText = (e: any) => (e?.message ?? String(e));

function lockDoneNote(lock, prof, keys) {
  const how = lock === 'buttons' ? `mit ${adminKeys(prof, keys)}` : lock === 'card' ? 'mit der Admin-Karte' : lock === 'pin' ? 'mit der PIN' : 'mit der Rechenaufgabe';
  return `Gemerkt. Die Anleitungen für Karten öffnen das Admin-Menü jetzt ${how}.`;
}

/** Die Schritte an der Box als Zeilen: Nummer, was du tust, was die Box sagt. */
export function schrittZeilen(g, steps) {
  let n = 0;
  for (const st of steps) {
    const z = new Adw.ActionRow({ title: st.text, title_lines: 0, subtitle: [st.optional ? 'Nur falls die Box fragt' : '', st.hear && !st.text.includes(st.hear) ? `Box sagt: ${st.hear}` : ''].filter(Boolean).join('\n'), subtitle_lines: 0, use_markup: false });
    z.add_prefix(new Gtk.Label({ label: st.optional ? '?' : String(++n), css_classes: ['title-3', st.optional ? 'dim-label' : 'accent'], width_chars: 2 }));
    g.add(z);
  }
}

export function boxEinstellen(f) {
  const seite = new Adw.PreferencesPage();
  let gruppen = [], mehrOffen = undefined, kh = { an: false, preset: 'leise', own: { max: 15, min: 1, init: 5 } };
  const add = (g) => { seite.add(g); gruppen.push(g); return g; };
  let geplant = 0;
  const neu = () => { if (geplant) return; geplant = GLib.idle_add(0, () => { geplant = 0; zeichne(); return false; }); };
  const anleitung = { g: null };

  const zeichne = () => {
    // Beim Neubau springt der Fokus auf den ersten Knopf oben, und der Bildlauf folgte ihm (Klicktest 17.11.).
    { const sw = seite.get_first_child(); const vp = sw?.get_child?.(); if (vp && 'scroll_to_focus' in vp) vp.scroll_to_focus = false; }
    const pos = seite.get_first_child()?.get_vadjustment?.()?.value;
    for (const g of gruppen.splice(0)) seite.remove(g);
    const prof = profile.value, box = knowledge();
    const d = verhalten.value ?? draftFrom(box.values, box.invert);
    const keys = keyCount(box.buttons), visible = visibleParts(prof, keys, box.invert);
    const access = effectiveAccess(settings.value.adminAccess, prof);
    // Zahlen tippen (still) ändert nur die Anleitung unten, nicht die Sätze: der Cursor bleibt.
    const set = (patch, still = false) => { verhalten.value = { ...(verhalten.value ?? d), ...patch }; doneNote.value = undefined; if (still) zeigeAnleitung(); else neu(); };

    // Deine Box
    const g1 = add(new Adw.PreferencesGroup({ title: 'Die Box' }));
    const fw = new Adw.ActionRow({ title: 'Firmware' });
    const lk = new Gtk.Box({ css_classes: ['linked'], valign: Gtk.Align.CENTER });
    let erste = null;
    for (const [v, l] of [['tng', 'TonUINO TNG'], ['classic21', 'TonUINO 2.1']]) {
      const b = new Gtk.ToggleButton({ label: l, active: prof === v });
      // Die gewählte Firmware blau, wie bei den Sätzen (Audit 0.4.95).
      if (b.active) b.add_css_class('suggested-action');
      b.connect('toggled', () => { if (b.active) b.add_css_class('suggested-action'); else b.remove_css_class('suggested-action'); });
      if (erste) b.set_group(erste); else erste = b;
      b.connect('toggled', () => { if (b.active && profile.value !== v) setProfile(v).then(neu, (e) => f.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`)); });
      lk.append(b);
    }
    fw.add_suffix(lk); g1.add(fw);
    if (box.firmware && box.firmware !== prof) g1.add(new Adw.ActionRow({ title: `Das Box-Logbuch hat eben ${box.firmware === 'tng' ? 'TonUINO TNG' : 'TonUINO 2.1'} gesehen. Eingestellt ist eine andere Firmware.`, title_lines: 0, css_classes: ['warning'] }));
    const quelle = (t, mitLogbuch) => {
      const r = new Adw.ActionRow({ title: t, title_lines: 0, use_markup: false, css_classes: ['dim-label'] });
      if (mitLogbuch) { r.activatable = true; r.action_name = 'win.logbuch'; r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' })); }
      g1.add(r);
    };
    if (box.fromLog) quelle('Werte aus dem Box-Logbuch.', false);
    else if (box.fileName) quelle(`Werte ab Werk (Logbuch-Datei „${box.fileName}“ kann veraltet sein).`, true);
    else quelle('Werte ab Werk. Einstellungen der Box unbekannt.', true);
    if (box.fileLock && box.fileLock !== access) {
      const r = new Adw.ActionRow({ title: `Laut der Datei ist das Admin-Menü mit ${accessLabel(box.fileLock)} geschützt. Die Schritte öffnen es mit ${accessLabel(access)}.`, title_lines: 0, use_markup: false });
      r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] }));
      if (adminAccessFor(prof).includes(box.fileLock)) {
        const b = new Gtk.Button({ label: `Mit ${accessLabel(box.fileLock)}`, valign: Gtk.Align.CENTER });
        b.connect('clicked', () => { updateSettings({ adminAccess: box.fileLock }); neu(); });
        r.add_suffix(b);
      }
      g1.add(r);
    }
    if (box.cardOnly) g1.add(new Adw.ActionRow({ title: 'Admin-Menü nur mit Admin-Karte.', title_lines: 0 }));
    if (box.board === 'esp32nano' || box.board === 'esp32wroom') g1.add(new Adw.ActionRow({ title: 'Geht auch auf der Webseite der Box (ESP32).', title_lines: 0, css_classes: ['dim-label'] }));

    // Die Sätze
    const g2 = add(new Adw.PreferencesGroup({ title: 'So soll sich die Box verhalten' }));
    const weiterJetzt = box.build ? box.build.preset === 'weiter' : undefined;
    let link;
    if (d.weiter !== undefined && d.weiter !== weiterJetzt) { link = new Gtk.Button({ label: 'Dafür die Firmware aufspielen', css_classes: ['flat', 'caption'], action_name: 'win.firmware' }); }
    g2.add(saetze({
      d, set, kontext: { board: box.board, prof }, visible, values: box.values, keys, invert: box.invert, headphonesIn: box.headphones, reset: true,
      weiter: { value: d.weiter, jetzt: weiterJetzt, onChange: (weiter) => set({ weiter }), link },
      mehrOffen, onMehr: (o) => (mehrOffen = o), adminKarte: () => f.win.activate_action('spezialkarten', null),
    }));

    // Kopfhörer-Grenzen: nur bei TNG-Boxen, die einen Kopfhörer bemerken.
    const info = logSession.source.kind === 'live' ? logSession.book.info : undefined;
    if (prof === 'tng' && hasHeadphoneDetection({ info, build: knownBuild.value, board: info?.board })) {
      const now = info?.settings.headphoneVolume;
      const g = add(new Adw.PreferencesGroup());
      const ex = new Adw.ExpanderRow({ title: 'Lautstärke für Kopfhörer', subtitle: now ? `Jetzt: ${now.min} bis ${now.max}, beim Einschalten ${now.init}` : 'Eigene Lautstärke, wenn ein Kopfhörer steckt', show_enable_switch: true, enable_expansion: kh.an, expanded: kh.an });
      ex.connect('notify::enable-expansion', () => { if (kh.an !== ex.enable_expansion) { kh.an = ex.enable_expansion; neu(); } });
      g.add(ex);
      if (kh.an) {
        const wahl = new Adw.ComboRow({ title: 'Grenzen', model: Gtk.StringList.new([...HEADPHONE_PRESETS.map((p) => p.label), 'Eigene Werte']) });
        const ids = [...HEADPHONE_PRESETS.map((p) => p.id), 'eigene'];
        wahl.selected = ids.indexOf(kh.preset);
        wahl.connect('notify::selected', () => { const v = ids[wahl.selected]; if (v !== kh.preset) { kh.preset = v; GLib.idle_add(0, () => { neu(); return false; }); } });
        ex.add_row(wahl);
        const vol = kh.preset === 'eigene' ? kh.own : HEADPHONE_PRESETS.find((p) => p.id === kh.preset).volume;
        if (kh.preset === 'eigene') for (const [k, l] of [['max', 'Am lautesten'], ['min', 'Am leisesten'], ['init', 'Beim Einschalten']]) {
          const sp = Adw.SpinRow.new_with_range(1, MAX_VOLUME, 1); sp.title = l; sp.value = kh.own[k];
          sp.connect('notify::value', () => { kh.own[k] = sp.value; });
          ex.add_row(sp);
        } else ex.add_row(new Adw.ActionRow({ title: HEADPHONE_PRESETS.find((p) => p.id === kh.preset).text, title_lines: 0, css_classes: ['dim-label'] }));
        const problem = kh.preset === 'eigene' ? volumeProblem(vol) : undefined;
        const r = problem ? undefined : headphoneGuide(prof, vol, now, { access, open: box.cardOnly ? 'card' : undefined, buttons: keys });
        if (problem) ex.add_row(new Adw.ActionRow({ title: problem, title_lines: 0, css_classes: ['warning'] }));
        else if (!r.ok) ex.add_row(new Adw.ActionRow({ title: r.reason, title_lines: 0, css_classes: ['error'] }));
        else if (!r.guide.steps.length) ex.add_row(new Adw.ActionRow({ title: 'Der Kopfhörer hat schon diese Grenzen.', title_lines: 0, css_classes: ['success'] }));
        else {
          const gg = new Adw.PreferencesGroup({ margin_top: 6, margin_bottom: 6, margin_start: 6, margin_end: 6 });
          schrittZeilen(gg, r.guide.steps);
          for (const n of r.guide.notes) gg.add(new Adw.ActionRow({ title: n, title_lines: 0, css_classes: ['dim-label'] }));
          ex.add_row(gg);
        }
      }
    }

    anleitungZeilen = [];
    anleitung.g = add(new Adw.PreferencesGroup({ title: 'So geht’s an der Box' }));
    zeigeAnleitung();
    // Erst wenn die neuen Gruppen Platz haben, hält die Stelle; im ersten Leerlauf ist die Seite noch kurz und
    // der Wert springt auf 0 (Klicktest 17.11.: jeder Klick unter „Mehr“ sprang nach oben).
    if (pos) { let n = 0; seite.add_tick_callback(() => { const a = seite.get_first_child()?.get_vadjustment?.(); if (!a) return false; a.set_value(pos); return Math.abs(a.value - pos) > 1 && ++n < 30; }); }
  };

  // Die Schritte unten: nur diese Gruppe wird neu gefüllt.
  let anleitungZeilen = [];
  const zeigeAnleitung = () => {
    const g = anleitung.g; if (!g) return;
    for (const z of anleitungZeilen.splice(0)) g.remove(z);
    const dazu = (w) => { g.add(w); anleitungZeilen.push(w); };
    const prof = profile.value, box = knowledge();
    const d = verhalten.value ?? draftFrom(box.values, box.invert);
    const keys = keyCount(box.buttons), visible = visibleParts(prof, keys, box.invert);
    const wish = wishOf(d, visible);
    const access = effectiveAccess(settings.value.adminAccess, prof);
    const result = settingsGuide(prof, wish, box.values, { access, open: box.cardOnly ? 'card' : undefined, buttons: keys, invert: keys === 5 ? box.invert : 'three' });
    const zeile = (t, icon?, klasse?) => { const r = new Adw.ActionRow({ title: t, title_lines: 0, use_markup: false }); if (icon) r.add_prefix(new Gtk.Image({ icon_name: icon, css_classes: klasse ? [klasse] : [] })); dazu(r); };
    if (doneNote.value) zeile(doneNote.value, 'emblem-ok-symbolic', 'success');
    // Ohne Wahl gibt es keine Schritte: dann keine leere Gruppe (Audit 0.5.4, W2).
    g.visible = !!doneNote.value || Object.keys(wish).length > 0;
    if (!Object.keys(wish).length) { g.description = ''; return; }
    if (!result.ok) { g.description = ''; zeile(result.reason, 'dialog-error-symbolic', 'error'); return; }
    if (!result.guide.steps.length) { g.description = ''; zeile('Schon so eingestellt.', 'emblem-ok-symbolic', 'success'); return; }
    g.description = `${result.guide.steps.length} Schritte. ${prof === 'tng' ? '' : 'Admin-Menü jedes Mal neu öffnen.'}`;
    let n = 0;
    for (const st of result.guide.steps) {
      const z = new Adw.ActionRow({ title: st.text, title_lines: 0, subtitle: [st.optional ? 'Nur falls die Box fragt' : '', st.hear && !st.text.includes(st.hear) ? `Box sagt: ${st.hear}` : ''].filter(Boolean).join('\n'), subtitle_lines: 0, use_markup: false });
      z.add_prefix(new Gtk.Label({ label: st.optional ? '?' : String(++n), css_classes: ['title-3', st.optional ? 'dim-label' : 'accent'], width_chars: 2 }));
      dazu(z);
    }
    if (result.guide.unchanged.length) zeile(`Stimmt schon und braucht keinen Schritt: ${result.guide.unchanged.join(', ')}.`, 'emblem-ok-symbolic', 'dim-label');
    for (const t of result.guide.notes) zeile(t, 'dialog-information-symbolic', 'dim-label');
    zeile('Verdrückt: andere Taste geht eine Zahl zurück. Play/Pause lang bricht ab.', undefined);
    const b = new Gtk.Button({ label: 'Erledigt: Die Box ist eingestellt', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.START, margin_top: 12 });
    b.connect('clicked', () => {
      const after = wish.reset ? { ...FACTORY_SETTINGS, volume: { ...FACTORY_SETTINGS.volume } } : {};
      for (const k of ['volume', 'standby', 'shortPressVolume', 'pauseWhenCardRemoved', 'eq', 'lock', 'pin']) if (wish[k] !== undefined) after[k] = wish[k];
      applied.value = { values: { ...currentValues({}, box.basis, applied.value), ...after }, basis: box.basis };
      const lock = wish.lock ?? (wish.reset ? 'buttons' : undefined);
      if (lock !== undefined && lock !== settings.value.adminAccess) updateSettings({ adminAccess: lock });
      verhalten.value = { ...draftFrom({ ...box.values, ...after }), on: { ...NOTHING_ON }, weiter: d.weiter };
      doneNote.value = lock !== undefined ? lockDoneNote(lock, prof, keys) : 'Erledigt.';
      neu();
    });
    dazu(b);
  };

  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(seite);
  const page = new Adw.NavigationPage({ title: 'Box einstellen', child: tv });
  seiteAbbauen(page); // Audit 0.4.8, T1/F2
  f.nav.push(page);
  zeichne();
  return page;
}
