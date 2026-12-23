// „So soll sich meine Box verhalten“ in Sätzen (wie VerhaltenSaetze.tsx in 0.7.4), für „Box einstellen“
// und den Schritt „Verhalten“ beim Firmware-Aufspielen. Jeder Satz sagt, wo die Antwort hingeht.
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { factoryInvert } from '../../src/core/firmware/tngstands';
import { ADMIN_KEYS, ADMIN_KEYS_FIVE } from '../../src/core/tonuino/adminkeys';
import { adminAccessFor } from '../../src/core/tonuino/boxguide';
import { FACTORY_SETTINGS, MAX_VOLUME, SHORTCUT_MODES, STANDBY_OPTIONS, shortcutSlots, volumeProblem } from '../../src/core/tonuino/settingsguide';

// Texte wie in VerhaltenSaetze.tsx (0.7.4).
export const BUTTONS_PART_HINT = 'Bei Boxen mit 3 Tasten. Mit 5 Tasten nur bei TonUINO TNG ab 26.10.2026: Dort tauscht es Vor/Zurück mit Lauter/Leiser.';
function buttonsOptions(invert) {
  if (invert === 'five') return {
    now: (on) => (on ? 'Vor/Zurück und Lauter/Leiser getauscht' : 'jede Taste tut, was draufsteht'),
    options: [
      { value: false, text: 'Vor und Zurück wechseln den Titel, Lauter und Leiser ändern die Lautstärke. So ist es ab Werk.' },
      { value: true, text: 'Vor und Zurück ändern die Lautstärke, Lauter und Leiser wechseln den Titel.' },
    ],
  };
  return {
    now: (on) => (on ? 'kurz drücken ändert die Lautstärke' : 'kurz drücken wechselt den Titel'),
    options: [
      { value: true, text: 'Vor macht lauter, Zurück leiser. Lang drücken springt zum nächsten oder vorigen Titel. So ist es ab Werk.' },
      { value: false, text: 'Lang drücken ändert die Lautstärke: Vor macht lauter, Zurück leiser.' },
    ],
  };
}
const noLockText = (prof, keys) => `${ADMIN_KEYS} zusammen lang gedrückt öffnen das Menü${prof === 'tng' && keys === 5 ? `, mit 5 Tasten auch ${ADMIN_KEYS_FIVE}` : ''}. So ist es ab Werk.`;
const standbyOffText = (prof) => prof === 'tng'
  ? 'Die Box geht dann nicht von selbst aus, nur mit Play/Pause lang.'
  : 'Dann geht die Box nur mit ihrem Schalter aus. Hat sie keinen, ist der Akku irgendwann leer.';
import { PRESETS, WEITER_FOLGE, draftFrom, ortVon, volumeOf } from '../../src/features/workshop/verhalten';

const LOCK_TEXT = { buttons: 'mit den Tasten', card: 'nur mit Admin-Karte', pin: 'mit PIN', calc: 'mit Rechenaufgabe' };
const LOCK_WAHL = { buttons: 'mit den Tasten', card: 'mit Admin-Karte', pin: 'mit PIN', calc: 'mit Rechenaufgabe' };
const EQ_LABELS = ['Normal', 'Pop', 'Rock', 'Jazz', 'Klassik', 'Bass'];
const PRESET_TEXT = { kinderzimmer: 'Fürs Kinderzimmer: höchstens 20, mindestens 1, beim Einschalten 8.', werk: 'Wie ab Werk: höchstens 25, mindestens 5, beim Einschalten 15.' };
const PIN_OPTIONS = [['pause', 'Play/Pause'], ['up', 'Vor'], ['down', 'Zurück']];
const levelsText = (v) => `${v.min} bis ${v.max}, beim Einschalten ${v.init}`;
const standbyText = (m) => (m === 0 ? 'geht nicht von selbst aus' : `nach ${m} Minuten`);
const esc = (s) => GLib.markup_escape_text(s, -1);

/** Die Marke eines Satzes: in die Firmware oder an der Box. */
export function woMarke(wo: 'firmware' | 'box') {
  return new Gtk.Label({ label: wo === 'firmware' ? 'kommt in die Firmware' : 'an der Box einstellen', css_classes: ['caption', 'dim-label'] }); // grau, nicht wie ein Link (Audit 0.4.8, L9)
}

const text = (t, klassen = []) => new Gtk.Label({ label: t, xalign: 0, wrap: true, max_width_chars: 70, css_classes: klassen });

/**
 * Knopf für eine Antwort: gewählt mit Haken und gedrückt, farbig nur, was sich ändert. Vorher waren alle geltenden
 * Antworten farbig, auf „Box einstellen“ neun auf einmal (Bewertung 21.12. Nr. 7).
 */
export function antwortKnopf(label: string, an: boolean, farbig: boolean) {
  const b = new Gtk.ToggleButton({ active: an });
  const inhalt = new Gtk.Box({ spacing: 6, halign: Gtk.Align.CENTER });
  const haken = new Gtk.Image({ icon_name: 'object-select-symbolic', visible: an });
  inhalt.append(haken); inhalt.append(new Gtk.Label({ label }));
  b.set_child(inhalt);
  if (an && farbig) b.add_css_class('suggested-action');
  b.connect('toggled', () => { haken.visible = b.active; });
  return b;
}

/**
 * Eine Reihe Antworten. Gedrückt mit Haken ist die gewählte Antwort (farbig), solange keine gewählt ist die jetzige
 * Einstellung (jetzt): so ist immer zu sehen, was gilt (Audit 0.4.95: „nicht zu sehen, was gewählt ist“).
 * jetzt kommt aus den Werten der Box, nicht aus dem Entwurf: nach „nicht ändern“ zeigt der Satz wieder,
 * was gilt (Audit 0.5.4, W1).
 */
function wahl(werte, wert, onChange, jetzt = undefined) {
  const fb = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, column_spacing: 6, row_spacing: 6, max_children_per_line: 8, homogeneous: false });
  const gilt = wert !== undefined ? wert : jetzt;
  let erste = null;
  for (const [v, label] of werte) {
    const b = antwortKnopf(label, gilt !== undefined && v === gilt, wert !== undefined);
    if (erste) b.set_group(erste); else erste = b;
    b.connect('toggled', () => { if (b.active && v !== gilt) onChange(v); });
    fb.append(b);
  }
  return fb;
}

/**
 * Baut die Sätze. p wie SaetzeProps in 0.7.4 plus: f (Fenster), adminKarte() (Knopf-Aktion).
 * Gibt die Gruppen zurück, die der Aufrufer auf seine Seite legt.
 */
export function saetze(p) {
  const { d, set, kontext, visible, values } = p;
  const prof = kontext.prof;
  const answer = (part, patch) => set({ ...patch, on: { ...d.on, [part]: true } });
  const lassen = (part) => () => set({ on: { ...d.on, [part]: false } });
  const fresh = draftFrom(values, p.invert);
  const jetzt = (known, t) => (known ? `Jetzt: ${t}` : `Ab Werk: ${t}`);
  const buttonChoices = buttonsOptions(p.keys === 5 ? p.invert : undefined);

  const satz = ({ wenn, ort, an, jetzt: j, hinweis, onLassen, folge, link, inhalt }: { wenn: string; ort: any; an: any; jetzt?: string; hinweis?: string; onLassen: () => any; folge?: any; link?: any; inhalt?: Gtk.Widget }) => {
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, margin_top: 12, margin_bottom: 12, margin_start: 12, margin_end: 12 });
    box.append(new Gtk.Label({ label: wenn, use_markup: true, xalign: 0, wrap: true }));
    if (inhalt) box.append(inhalt);
    if (folge) for (const w of [].concat(folge)) box.append(typeof w === 'string' ? text(w) : w);
    const fuss = new Gtk.Box({ spacing: 10 });
    if (ort.wo === 'nicht') fuss.append(text(ort.text, ['dim-label', 'caption']));
    // Der Ort-Text darf sich breit machen, sonst bricht er nach jedem Wort um (Klicktest 0.5.4). Mindestens 20 Zeichen,
    // nicht 40: sonst war die Zeile breiter als die Seite und schob die Spalte seitlich (Audit 0.5.5 R5).
    else { fuss.append(woMarke(ort.wo)); if (ort.text) { const t = text(ort.text, ['dim-label', 'caption']); t.hexpand = true; t.width_chars = Math.min(ort.text.length, 20); fuss.append(t); } }
    if (link) fuss.append(link);
    if (an) {
      fuss.append(new Gtk.Box({ hexpand: true }));
      const b = new Gtk.Button({ label: 'nicht ändern', css_classes: ['flat', 'caption'] });
      b.connect('clicked', onLassen);
      fuss.append(b);
    }
    const unter = [!an && j, hinweis && !an ? hinweis : ''].filter(Boolean).join('\n');
    if (unter) box.append(text(unter, ['dim-label', 'caption']));
    if (an || link) box.append(fuss);
    return new Gtk.ListBoxRow({ child: box, activatable: false });
  };

  const haupt = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE });
  if (visible.cardRemoved) haupt.append(satz({
    wenn: 'Wird die <b>Karte weggenommen</b>, dann …', ort: ortVon('cardRemoved', kontext), an: d.on.cardRemoved,
    jetzt: jetzt(values.pauseWhenCardRemoved !== undefined, (values.pauseWhenCardRemoved ?? false) ? 'hält sie an' : 'spielt sie weiter'), onLassen: lassen('cardRemoved'),
    folge: d.on.cardRemoved && d.pauseWhenCardRemoved ? 'Geht nicht zusammen mit der Karte „KiTa-Modus“. Das sagt die Box auch selbst.' : undefined,
    inhalt: wahl([[false, 'spielt sie weiter'], [true, 'hält sie an']], d.on.cardRemoved ? d.pauseWhenCardRemoved : undefined, (v) => answer('cardRemoved', { pauseWhenCardRemoved: v }), fresh.pauseWhenCardRemoved),
  }));
  const weiterOrt = ortVon('weiter', kontext);
  haupt.append(satz({
    wenn: '<b>Play ohne Karte</b>, dann …', ort: weiterOrt, an: p.weiter.value !== undefined && weiterOrt.wo !== 'nicht',
    // Ohne bekannten Bau gilt der Standard der Firmware: nichts passiert. Wie die anderen Sätze zeigt der Satz
    // dann „Ab Werk“ und hat eine Antwort gewählt (Audit 0.5.4, W1).
    jetzt: jetzt(p.weiter.jetzt !== undefined, p.weiter.jetzt ? 'spielt sie die letzte Karte' : 'passiert nichts'),
    onLassen: () => p.weiter.onChange(undefined), folge: p.weiter.value && weiterOrt.wo !== 'nicht' ? WEITER_FOLGE : undefined, link: p.weiter.link,
    inhalt: weiterOrt.wo === 'nicht' ? null : wahl([[false, 'passiert nichts'], [true, 'spielt die letzte Karte']], p.weiter.value, (v) => p.weiter.onChange(v), p.weiter.jetzt ?? false),
  }));
  // Lautstärke: bei „eigene“ drei Zahlen; Tippen baut die Sätze nicht neu, damit der Cursor bleibt.
  let volFolge;
  if (d.on.volume) {
    volFolge = [];
    if (d.preset === 'eigene') {
      const reihe = new Gtk.Box({ spacing: 12 });
      const problem = text('', ['error', 'caption']);
      const pruefe = () => { const pr = volumeProblem(volumeOf(d)); problem.label = pr ?? ''; problem.visible = !!pr; };
      for (const [k, label] of [['max', 'Am lautesten'], ['min', 'Am leisesten'], ['init', 'Beim Einschalten']]) {
        const v = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
        v.append(text(label, ['caption', 'dim-label']));
        const sp = new Gtk.SpinButton({ adjustment: new Gtk.Adjustment({ lower: 1, upper: MAX_VOLUME, step_increment: 1, value: Number(d.volume[k]) || 1 }), numeric: true });
        sp.connect('value-changed', () => { d.volume = { ...d.volume, [k]: String(sp.value) }; set({ volume: d.volume }, true); pruefe(); });
        v.append(sp); reihe.append(v);
      }
      volFolge.push(reihe, text(`Von 1 bis ${MAX_VOLUME}. Mehr als ${MAX_VOLUME} kann der MP3-Player nicht.`, ['dim-label', 'caption']), problem);
      pruefe();
    } else volFolge.push(PRESET_TEXT[d.preset]);
    if (prof === 'tng' && p.headphonesIn) volFolge.push(text('Laut Box-Logbuch steckt ein Kopfhörer. Die Werte gelten dann nur für den Kopfhörer.', ['warning']));
  }
  haupt.append(satz({
    wenn: 'Die <b>Lautstärke</b> ist …', ort: ortVon('volume', kontext), an: d.on.volume, jetzt: jetzt(!!values.volume, levelsText(values.volume ?? FACTORY_SETTINGS.volume)), onLassen: lassen('volume'), folge: volFolge,
    inhalt: wahl([['werk', 'wie ab Werk'], ['kinderzimmer', 'fürs Kinderzimmer'], ['eigene', 'eigene']], d.on.volume ? d.preset : undefined, (preset) => {
      const v = PRESETS.find((x) => x.id === preset)?.volume;
      answer('volume', { preset, volume: v ? { max: String(v.max), min: String(v.min), init: String(v.init) } : d.preset === 'eigene' ? d.volume : fresh.volume });
    }, fresh.preset),
  }));

  // „Mehr“: die selteneren Sätze, zugeklappt.
  const mehrNamen = ['Ausschalten nach …', visible.buttons ? (p.invert === 'five' && p.keys === 5 ? 'Tasten tauschen' : 'Tasten kurz drücken') : '', 'Admin-Menü schützen', 'Kurzwahl', 'Klang', p.reset ? 'Zurücksetzen' : ''].filter(Boolean);
  const mehr = new Adw.ExpanderRow({ title: `Mehr (${mehrNamen.length})`, subtitle: mehrNamen.join(' · '), expanded: p.mehrOffen ?? ['standby', 'buttons', 'lock', 'shortcut', 'eq', 'reset'].some((x) => visible[x] && d.on[x]) });
  mehr.connect('notify::expanded', () => p.onMehr?.(mehr.expanded));
  haupt.append(mehr);

  const switchesOff = kontext.board === 'aio' || kontext.board === 'aioplus';
  const standbyFolge = [];
  if (d.on.standby) {
    if (d.standby === 0) standbyFolge.push(text(standbyOffText(prof), ['warning']));
    if (!switchesOff && (d.standby !== 0 || prof === 'tng')) standbyFolge.push('Ohne Abschaltung (AiO, AiO+, Pololu-Schalter) schläft die Box nur ein und wacht erst nach kurzem Stromtrennen auf.');
  }
  mehr.add_row(satz({
    wenn: 'Läuft nichts, <b>geht sie aus</b> …', ort: ortVon('standby', kontext), an: d.on.standby, jetzt: jetzt(values.standby !== undefined, standbyText(values.standby ?? FACTORY_SETTINGS.standby)), onLassen: lassen('standby'), folge: standbyFolge,
    inhalt: wahl(STANDBY_OPTIONS.map((m) => [m, m === 0 ? 'nie' : `nach ${m} Min.`]), d.on.standby ? d.standby : undefined, (standby) => answer('standby', { standby }), fresh.standby),
  }));
  if (visible.buttons) {
    const fuenf = p.keys === 5 && p.invert === 'five';
    mehr.add_row(satz({
      wenn: fuenf ? 'Bei 5 Tasten sind <b>Vor/Zurück und Lauter/Leiser</b> …' : '<b>Vor oder Zurück kurz</b>, dann …', ort: ortVon('buttons', kontext), an: d.on.buttons,
      jetzt: jetzt(values.shortPressVolume !== undefined, buttonChoices.now(values.shortPressVolume ?? factoryInvert(p.keys === 5 ? p.invert : 'three'))),
      hinweis: p.keys === undefined ? BUTTONS_PART_HINT : undefined, onLassen: lassen('buttons'),
      folge: d.on.buttons ? buttonChoices.options.find((o) => o.value === d.shortPressVolume)?.text : undefined,
      inhalt: wahl(fuenf ? [[false, 'wie beschriftet'], [true, 'getauscht']] : [[true, 'lauter oder leiser'], [false, 'nächster Titel']], d.on.buttons ? d.shortPressVolume : undefined, (v) => answer('buttons', { shortPressVolume: v }), fresh.shortPressVolume),
    }));
  }
  const lockFolge = [];
  if (d.on.lock) {
    if (d.lock === 'buttons') lockFolge.push(noLockText(prof, p.keys));
    if (d.lock === 'calc') lockFolge.push('Die Box stellt eine Aufgabe. Nur bei TonUINO 2.1.');
    if (d.lock === 'pin') {
      lockFolge.push(text('PIN: vier Tasten nacheinander', ['caption-heading']));
      const reihe = new Gtk.Box({ spacing: 6 });
      d.pin.forEach((k, i) => {
        const namen = [`${i + 1}. Taste`, ...PIN_OPTIONS.map(([, l]) => l)];
        const dd = Gtk.DropDown.new_from_strings(namen);
        dd.selected = Math.max(0, PIN_OPTIONS.findIndex(([v]) => v === k) + 1);
        dd.connect('notify::selected', () => { const pin = [...d.pin]; pin[i] = dd.selected ? PIN_OPTIONS[dd.selected - 1][0] : ''; d.pin = pin; set({ pin }, true); });
        reihe.append(dd);
      });
      lockFolge.push(reihe);
    }
    if (d.lock === 'card' || d.lock === 'pin') {
      lockFolge.push(text(d.lock === 'card' ? 'Danach öffnet nur noch die Admin-Karte das Menü.' : 'Ohne PIN öffnet eine Admin-Karte das Menü.'));
      if (p.adminKarte) { const b = new Gtk.Button({ label: 'Admin-Karte schreiben', halign: Gtk.Align.START }); b.connect('clicked', p.adminKarte); lockFolge.push(b); }
    }
  }
  mehr.add_row(satz({
    wenn: 'Das <b>Admin-Menü</b> öffnet sich …', ort: ortVon('lock', kontext), an: d.on.lock, jetzt: jetzt(values.lock !== undefined, LOCK_TEXT[values.lock ?? 'buttons']), onLassen: lassen('lock'), folge: lockFolge,
    inhalt: wahl(adminAccessFor(prof).map((a) => [a, LOCK_WAHL[a]]), d.on.lock ? d.lock : undefined, (lock) => answer('lock', { lock, pin: lock === 'pin' && d.lock !== 'pin' ? fresh.pin : d.pin }), fresh.lock),
  }));
  const scFolge = [];
  if (d.on.shortcut) {
    const sc = d.shortcut, slots = shortcutSlots(prof, p.keys);
    const reihe = new Gtk.Box({ spacing: 12 });
    const feld = (label, w) => { const v = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 }); v.append(text(label, ['caption', 'dim-label'])); v.append(w); reihe.append(v); };
    const wann = Gtk.DropDown.new_from_strings(slots.map((s) => s.label));
    wann.selected = Math.max(0, slots.findIndex((s) => s.slot === sc.slot));
    wann.connect('notify::selected', () => { d.shortcut = { ...d.shortcut, slot: slots[wann.selected].slot }; set({ shortcut: d.shortcut }, true); });
    feld('Wann', wann);
    const ordner = new Gtk.SpinButton({ adjustment: new Gtk.Adjustment({ lower: 1, upper: 99, step_increment: 1, value: Number(sc.folder) || 1 }), numeric: true });
    ordner.connect('value-changed', () => { d.shortcut = { ...d.shortcut, folder: String(ordner.value) }; set({ shortcut: d.shortcut }, true); });
    feld('Ordner', ordner);
    const art = Gtk.DropDown.new_from_strings(SHORTCUT_MODES.map((m) => m.name));
    art.selected = Math.max(0, SHORTCUT_MODES.findIndex((m) => m.mode === sc.mode));
    const erkl = text('', ['dim-label']);
    const sage = () => { const m = SHORTCUT_MODES[art.selected]; erkl.label = `${m ? `${m.name}: ${m.text}. ` : ''}Die Kurzwahl startet nur, wenn gerade nichts läuft. Kleine Kinder drücken oft aus Versehen lang.`; };
    art.connect('notify::selected', () => { d.shortcut = { ...d.shortcut, mode: SHORTCUT_MODES[art.selected].mode }; set({ shortcut: d.shortcut }, true); sage(); });
    feld('So spielt der Ordner', art);
    sage();
    scFolge.push(reihe, erkl);
  }
  mehr.add_row(satz({
    // Wie die anderen Sätze mit einer Antwort für „ab Werk“, die gewählt ist, solange nichts geändert wird
    // (vorher nur „startet ein Ordner“, nichts gewählt). Die Box verrät ihre Kurzwahlen nicht: darum immer „Ab Werk“.
    wenn: 'Eine <b>Taste lang</b>, dann …', ort: ortVon('shortcut', kontext), an: d.on.shortcut, jetzt: jetzt(false, 'keine Kurzwahl'), onLassen: lassen('shortcut'), folge: scFolge,
    inhalt: wahl([[false, 'startet kein Ordner'], [true, 'startet ein Ordner']], d.on.shortcut ? true : undefined, (v) => (v ? answer('shortcut', {}) : lassen('shortcut')()), false),
  }));
  mehr.add_row(satz({
    wenn: 'Der <b>Klang</b> ist …', ort: ortVon('eq', kontext), an: d.on.eq, jetzt: jetzt(values.eq !== undefined, EQ_LABELS[(values.eq ?? 1) - 1] ?? 'Normal'), onLassen: lassen('eq'),
    inhalt: wahl(EQ_LABELS.map((l, i) => [i + 1, l]), d.on.eq ? d.eq : undefined, (eq) => answer('eq', { eq }), fresh.eq),
  }));
  if (p.reset) mehr.add_row(satz({
    wenn: 'Vorher <b>alles zurücksetzen</b>?', ort: ortVon('reset', kontext), an: d.on.reset, onLassen: lassen('reset'),
    folge: d.on.reset ? text('Die Box vergisst alle Einstellungen: Lautstärke, Timer, Sperre und Kurzwahlen sind danach wie ab Werk. Hörbücher fangen wieder vorn an. Karten und SD-Karte bleiben, wie sie sind.', ['warning']) : undefined,
    inhalt: wahl([[true, 'ja, zuerst alles löschen']], d.on.reset ? true : undefined, () => answer('reset', {})),
  }));
  return haupt;
}
