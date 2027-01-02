// Werkstatt: Box verbinden (wie PortPicker/ConnectCard) und das Box-Logbuch.
// Die Arbeit machen logSession, Logbook und boxFacts; hier ist nur die Oberfläche neu.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import { effect } from '@preact/signals';
import { card, plat } from '../../src/app/state';
import { plural } from '../../src/app/format';
import { logSession, linkProblem } from '../../src/features/workshop/logsession';
import { clockTime, emptyLogText, entryLevel, exportText, forumText, logFileName, readLogFile, visibleEntries } from '../../src/features/workshop/logbook';
import { boxFacts, hasBootFacts } from '../../src/features/workshop/boxfacts';
import { portDetail, preselectPort, rankPorts } from '../../src/features/workshop/ports';
import { boxCandidates, EMPTY_PORTS_HINT_MS } from '../../src/features/workshop/usbhelp';
import { AFTER_CALIBRATION, BatCalibration, batNote, calibrationOffered, gapWarning, readMeter, readingProblem, statusText, voltsText } from '../../src/core/firmware/batcalib';
import { parseLogLine } from '../../src/core/firmware/logline';
import { cloneAdvice, playerFinding } from '../../src/core/tonuino/mp3clone';
import { trackCounts } from '../../src/features/cards/items';
import { beimWeg, menueMitTipp } from './weg';

const fehlerText = (e: any) => (e?.message ?? String(e));
const TON = { ok: 'success', warn: 'warning', error: 'error' };

const anschluesse = () => plat().serial.list();

/**
 * Wenn die Seite weg ist (NavigationView 'popped', Dialog 'closed'): Bilder freigeben und den Inhalt abhängen.
 * Sonst hielt jede neu gebaute Unterseite ihre Bilder und Zeilen fest. Erst nach dem Übergang, damit die Seite beim Zurückgehen nicht leer wegrutscht.
 */
export function seiteAbbauen(seite: any) {
  beimWeg(seite, () => {
    const abbauen = () => {
      const lauf = (w) => {
        for (let k = w.get_first_child(); k; k = k.get_next_sibling()) {
          if (k instanceof Gtk.Picture) k.set_paintable(null);
          else if (k instanceof Gtk.Image && k.storage_type === Gtk.ImageType.PAINTABLE) k.clear();
          lauf(k);
        }
      };
      try { lauf(seite); } catch (e) { logError(e); }
      seite.set_child(null);
    };
    if (!seite.get_mapped()) { abbauen(); return; }
    const id = seite.connect('unmap', () => { seite.disconnect(id); GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { abbauen(); return GLib.SOURCE_REMOVE; }); });
  });
}

/** Eine Zeile mit Text, die umbricht (für Gruppen). */
function zeile(t: string, klassen: string[] = []) {
  return new Gtk.Label({ label: t, wrap: true, xalign: 0, css_classes: klassen, wrap_mode: Pango.WrapMode.WORD_CHAR });
}

/**
 * „Box verbinden“: Anschluss wählen (die Box wird von selbst erkannt), Verbinden, und was bei einem Fehler hilft.
 * Liest die Liste alle 2 Sekunden neu, solange die Gruppe zu sehen ist.
 */
/** Gibt den USB-Anschluss frei, wenn keine Box-Seite (Logbuch, Tests) mehr offen ist. Dann kann die Firmware ihn nutzen. */
export function anschlussFreigeben(f: Fenster) {
  GLib.idle_add(0, () => {
    const st = f.nav.navigation_stack;
    // Eine Seite im Stapel braucht die Box noch (Box-Werkzeuge, „USB an die Box“ beim Karten-Schreiben: _usbAn).
    for (let i = 0; i < st.get_n_items(); i++) { const p = st.get_item(i) as Adw.NavigationPage; if (String(p.tag ?? '').startsWith('box-') || p._usbAn) return false; }
    void logSession.disconnect();
    return false;
  });
}

/** `o.ohneKnopf`: „Verbinden“ steht beim Aufrufer in der Fußleiste (g._los liefert Beschriftung, Zustand, Klick). */
export function verbindenGruppe(f: Fenster, o: { ohneKnopf?: boolean; ohneTitel?: boolean } = {}) {
  const g = new Adw.PreferencesGroup({ title: o.ohneTitel ? '' : 'Box verbinden', description: '' });
  const wahl = new Adw.ComboRow({ title: 'Anschluss', model: Gtk.StringList.new([]) });
  const keiner = new Adw.ActionRow({ title: 'Noch keine Box gefunden', subtitle: '', use_markup: false });
  keiner.add_prefix(new Gtk.Spinner({ spinning: true }));
  // Nach ein paar Sekunden ohne Box: ein Knopf in der Zeile führt zu „Box wird nicht gefunden“. Er steht in der
  // vorhandenen Zeile, damit nichts darunter rutscht; der lange Text dazu steht auf jener Seite.
  const mehrKnopf = () => new Gtk.Button({ label: 'Mehr Hilfe', valign: Gtk.Align.CENTER, action_name: 'win.usbhilfe', visible: false });
  const mehrKeiner = mehrKnopf(), mehrWahl = mehrKnopf();
  keiner.add_suffix(mehrKeiner); wahl.add_suffix(mehrWahl);
  const problem = new Adw.ExpanderRow({ visible: false, use_markup: false, subtitle_lines: 0 });
  problem.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] }));
  const los = new Gtk.Button({ label: 'Verbinden', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.START, margin_top: 10 });
  g.add(wahl); g.add(keiner); g.add(problem);
  if (!o.ohneKnopf) g.add(los);
  g._los = los;
  let ports = [], gewaehlt = logSession.lastPort?.id, leerSeit = Date.now(), problemZeilen = [];
  const zeichne = () => {
    const link = logSession.link.value;
    const ranked = rankPorts(ports);
    const ids = ranked.map((r) => r.port.id);
    const alt = wahl.model.get_n_items() ? Array.from({ length: wahl.model.get_n_items() }, (_, i) => (wahl.model as Gtk.StringList).get_string(i)).join('|') : '';
    const neu = ranked.map((r) => `${r.port.label}${portDetail(r.port) ? ` · ${portDetail(r.port)}` : ''}`);
    if (neu.join('|') !== alt) wahl.model = Gtk.StringList.new(neu);
    if (!gewaehlt || !ids.includes(gewaehlt)) gewaehlt = preselectPort(ranked, gewaehlt)?.id;
    if (gewaehlt && wahl.selected !== ids.indexOf(gewaehlt)) wahl.selected = ids.indexOf(gewaehlt);
    wahl.visible = ranked.length > 0; keiner.visible = !ranked.length;
    const kandidaten = boxCandidates(ranked);
    if (kandidaten) leerSeit = Date.now();
    mehrKeiner.visible = mehrWahl.visible = !kandidaten && Date.now() - leerSeit > EMPTY_PORTS_HINT_MS;
    const verbindet = link.kind === 'connecting';
    los.sensitive = !!gewaehlt && !verbindet;
    los.label = verbindet ? 'Verbindet …' : link.kind === 'lost' ? 'Neu verbinden' : 'Verbinden';
    g.title = link.kind === 'lost' ? 'Die Verbindung zur Box ist weg' : o.ohneTitel ? '' : 'Box verbinden';
    g.description = link.kind === 'lost' ? 'Verbindung weg' : '';
    for (const z of problemZeilen.splice(0)) problem.remove(z);
    problem.visible = link.kind === 'error';
    if (link.kind === 'error') {
      const p = linkProblem(link, plat().os);
      problem.title = p.title; problem.subtitle = p.explanation;
      const r = new Adw.ActionRow({ title: 'Was hilft', subtitle: p.steps.map((s, i) => `${i + 1}. ${s}`).join('\n'), use_markup: false, subtitle_lines: 0 });
      problem.add_row(r); problemZeilen.push(r);
      if (p.technical) { const t = new Adw.ActionRow({ title: 'Technische Details', subtitle: p.technical, use_markup: false, subtitle_lines: 0 }); problem.add_row(t); problemZeilen.push(t); }
    }
    g.visible = link.kind !== 'connected';
  };
  wahl.connect('notify::selected', () => { const r = rankPorts(ports)[wahl.selected]; if (r) gewaehlt = r.port.id; });
  los.connect('clicked', () => { const p = ports.find((x) => x.id === gewaehlt); if (p) void logSession.connect(plat().serial, p); });
  const lies = async () => { try { ports = await anschluesse(); } catch { /* nächstes Mal */ } zeichne(); };
  // Nur solange die Gruppe zu sehen ist: Liste lesen und auf die Verbindung hören.
  let uhr = 0, weg = null;
  g.connect('map', () => {
    weg ??= effect(() => { void logSession.link.value; zeichne(); });
    void lies();
    if (!uhr) uhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => { void lies(); return true; });
  });
  g.connect('unmap', () => { if (uhr) GLib.source_remove(uhr); uhr = 0; weg?.(); weg = null; });
  return g;
}

// ---------- Box-Logbuch ----------

let filter: 'important' | 'all' = 'important';

export function logbuch(f: Fenster) {
  const s = logSession;
  const page0 = new Adw.NavigationPage({ title: 'Box-Logbuch', tag: 'box-logbuch' });
  const split = new Adw.OverlaySplitView({ sidebar_position: Gtk.PackType.END, min_sidebar_width: 320, max_sidebar_width: 400, sidebar_width_fraction: 0.34 });

  // ---- links: die Meldungen ----
  const links = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
  const leiste = new Gtk.Box({ spacing: 8, margin_start: 12, margin_end: 12, margin_top: 8, margin_bottom: 8 });
  const status = new Gtk.Label({ xalign: 0, css_classes: ['dim-label'], ellipsize: Pango.EllipsizeMode.END, hexpand: true });
  const neustart = new Gtk.Button({ icon_name: 'view-refresh-symbolic', tooltip_text: 'Box neu starten' });
  const pause = new Gtk.ToggleButton({ icon_name: 'media-playback-pause-symbolic', tooltip_text: 'Anhalten' });
  const trennen = new Gtk.Button({ label: 'Trennen', css_classes: ['flat'] });
  const art = new Gtk.Box({ css_classes: ['linked'] });
  const wichtig = new Gtk.ToggleButton({ label: 'Nur Wichtiges', active: filter === 'important' });
  const alles = new Gtk.ToggleButton({ label: 'Alles', group: wichtig, active: filter === 'all' });
  art.append(wichtig); art.append(alles);
  for (const w of [status, neustart, pause, trennen]) leiste.append(w);
  links.append(leiste);
  const laden = new Gtk.Box({ spacing: 8, margin_start: 12, margin_end: 12, visible: false });
  const ladenText = new Gtk.Label({ hexpand: true, xalign: 0 });
  const ladenBalken = new Gtk.ProgressBar({ valign: Gtk.Align.CENTER, width_request: 120 });
  const ladenWeg = new Gtk.Button({ label: 'Abbrechen', css_classes: ['flat'] });
  laden.append(ladenText); laden.append(ladenBalken); laden.append(ladenWeg);
  links.append(laden);
  const angehalten = new Gtk.Label({ visible: false, wrap: true, xalign: 0, margin_start: 12, margin_end: 12, css_classes: ['warning'] });
  links.append(angehalten);
  const liste = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'], margin_start: 12, margin_end: 12, margin_top: 4, margin_bottom: 12, valign: Gtk.Align.START });
  const leer = new Adw.StatusPage({ icon_name: 'text-x-generic-symbolic', vexpand: true });
  // Schmal liegt „Verbinden“ in der eingeklappten Seitenleiste: dieser Knopf klappt sie auf.
  const zumVerbinden = new Gtk.Button({ label: 'Box verbinden', css_classes: ['pill', 'suggested-action'], halign: Gtk.Align.CENTER });
  zumVerbinden.connect('clicked', () => { split.show_sidebar = true; });
  const zumVerbindenHalter = new Gtk.Box({ halign: Gtk.Align.CENTER });
  zumVerbindenHalter.append(zumVerbinden);
  leer.child = zumVerbindenHalter;
  const listeStack = new Gtk.Stack({ vexpand: true });
  const roll = new Gtk.ScrolledWindow({ child: liste, vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER });
  listeStack.add_named(roll, 'liste'); listeStack.add_named(leer, 'leer');
  const ueber = new Gtk.Overlay({ child: listeStack });
  const runter = new Gtk.Button({ label: 'Zu den neuesten Zeilen', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.CENTER, valign: Gtk.Align.END, margin_bottom: 16, visible: false });
  ueber.add_overlay(runter);
  links.append(ueber);
  const fuss = new Gtk.Box({ spacing: 6, margin_start: 12, margin_end: 12, margin_top: 4, margin_bottom: 10 });
  const zahl = new Gtk.Label({ xalign: 0, hexpand: true, css_classes: ['dim-label', 'caption'], wrap: true });
  // Seltenes in ein Menü oben rechts: Speichern, Forum, Datei öffnen, Leeren.
  const menueBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2, margin_top: 6, margin_bottom: 6, margin_start: 6, margin_end: 6 });
  const menue = new Gtk.Popover({ child: menueBox });
  const eintrag = (label) => { const b = new Gtk.Button({ child: new Gtk.Label({ label, xalign: 0 }), css_classes: ['flat'] }); b.connect('clicked', () => menue.popdown()); menueBox.append(b); return b; };
  const sichern = eintrag('Logbuch speichern …');
  const forum = eintrag('Fürs Forum kopieren');
  const oeffnen = eintrag('Logbuch-Datei öffnen …');
  const leeren = eintrag('Leeren');
  const menueKnopf = menueMitTipp({ icon_name: 'view-more-symbolic', tooltip_text: 'Mehr', popover: menue });
  fuss.append(zahl);
  links.append(fuss);
  split.set_content(links);

  // ---- rechts: Verbinden, Akku, Steckbrief, Auffälligkeiten ----
  const rechts = new Adw.PreferencesPage();
  rechts.add(verbindenGruppe(f));
  const akku = akkuGruppe(); rechts.add(akku.g);
  beimWeg(page0, akku.aus);
  const brief = new Adw.PreferencesGroup({ title: 'Steckbrief der Box' });
  const einst = new Adw.PreferencesGroup({ title: 'Einstellungen' });
  const auff = new Adw.PreferencesGroup({ title: 'Auffälligkeiten' });
  const klon = new Adw.PreferencesGroup();
  rechts.add(brief); rechts.add(einst); rechts.add(auff); rechts.add(klon);
  // Im schmalen Fenster steht das in der zugeklappten Leiste: dann sagt es eine Zeile über dem Logbuch.
  const hinweis = new Adw.Banner({ title: '', button_label: 'Anzeigen', revealed: false });
  const hinweisZeigen = () => { hinweis.revealed = !!hinweis.title && split.collapsed && !split.show_sidebar; };
  hinweis.connect('button-clicked', () => { split.show_sidebar = true; });
  const leserTest = new Adw.PreferencesGroup();
  const lr = new Adw.ActionRow({ title: 'Karten werden nicht gelesen?', subtitle: 'Kartenleser testen', activatable: true, action_name: 'win.kartenleser' });
  lr.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
  leserTest.add(lr); rechts.add(leserTest);
  split.set_sidebar(rechts);

  // ---- zeichnen ----
  let gezeigtBis = -1, gezeigtBuch = null, folgen = true, angehaltenBei = null, briefZeilen = [];
  const pausiert = () => angehaltenBei && angehaltenBei.book === s.book;
  const zeileFuer = (e) => {
    const x = e.explanation, level = entryLevel(e);
    const stempel = e.time !== undefined ? clockTime(e.time) : e.lineNo !== undefined ? `Z. ${e.lineNo}` : '';
    const box = new Gtk.Box({ spacing: 10, margin_start: 12, margin_end: 12, margin_top: 6, margin_bottom: 6 });
    box.append(new Gtk.Label({ label: stempel, css_classes: ['dim-label', 'caption', 'numeric'], valign: Gtk.Align.START, width_chars: 8, xalign: 0 }));
    const v = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2, hexpand: true });
    if (x) {
      const kopf = zeile(x.title, ['heading', ...(level === 'error' ? ['error'] : level === 'warn' ? ['warning'] : [])]);
      v.append(kopf);
      v.append(zeile(x.explanation, x.level === 'info' ? ['dim-label'] : []));
      if (x.fix) v.append(zeile(x.fix));
      if (x.fixIn === 'settings') { const b = new Gtk.Button({ label: 'Box einstellen', halign: Gtk.Align.START, action_name: 'win.box_einstellen', margin_top: 4 }); v.append(b); }
      v.append(zeile(e.text, ['monospace', 'caption', 'dim-label']));
    } else if (e.kind === 'line') v.append(zeile(e.text, ['monospace']));
    else v.append(zeile(`${e.kind === 'boot' ? '⏻ ' : ''}${e.text}`, e.tone === 'error' ? ['error'] : e.tone === 'warn' ? ['warning'] : ['dim-label']));
    box.append(v);
    return new Gtk.ListBoxRow({ child: box, activatable: false });
  };
  const nachUnten = () => GLib.idle_add(GLib.PRIORITY_LOW, () => { const a = roll.vadjustment; a.value = a.upper - a.page_size; return false; });
  roll.vadjustment.connect('value-changed', (a) => { const nah = a.value + a.page_size >= a.upper - 32; if (nah !== folgen) { folgen = nah; runter.visible = !folgen && gezeigtBis >= 0; } });
  runter.connect('clicked', () => { folgen = true; runter.visible = false; nachUnten(); });

  const zeichne = () => {
    const book = s.book, link = s.link.value, load = s.loading.value;
    if ((__PROBEN__ ? GLib.getenv('TESTBOX_LOG') : null)) print('zeichne', book.entries.length, s.revision.peek());
    const p = pausiert() ? angehaltenBei : null;
    const shown = p ? p.entries : book.entries;
    const rows = visibleEntries(shown, filter);
    const live = link.kind === 'connected' || link.kind === 'connecting';
    // Liste: nur Neues anhängen; sonst (Filter, Leeren, Datei) neu.
    const lastId = rows.length ? rows[rows.length - 1].id : -1;
    const neu = gezeigtBuch !== book || (rows.length && rows[0].id > gezeigtBis && gezeigtBis >= 0 && liste.get_row_at_index(0) === null);
    if (neu || gezeigtBuch !== book || lastId < gezeigtBis) { liste.remove_all(); gezeigtBis = -1; gezeigtBuch = book; }
    for (const e of rows) if (e.id > gezeigtBis) liste.append(zeileFuer(e));
    // Die Liste nicht endlos wachsen lassen: was das Logbuch schon verworfen hat, geht auch hier.
    while (liste.get_row_at_index(0) && liste.observe_children().get_n_items() > rows.length) liste.remove(liste.get_row_at_index(0));
    if (lastId > gezeigtBis && folgen) nachUnten();
    gezeigtBis = Math.max(gezeigtBis, lastId);
    listeStack.visible_child_name = rows.length ? 'liste' : 'leer';
    // Nicht verbunden: nur „Noch keine Meldungen“. Wie man verbindet, steht rechts schon.
    const leerText = emptyLogText({ shown, filter, paused: !!p, live, canConnect: true });
    leer.title = !shown.length && !live && !p ? 'Noch keine Meldungen' : '';
    leer.description = leer.title ? '' : leerText;
    zumVerbinden.visible = !live && !p;
    const lines = shown.filter((e) => e.kind === 'line').length;
    let count = !lines ? '' : filter === 'important' ? `${rows.filter((e) => e.kind === 'line').length} wichtige von ${plural(lines, 'Zeile', 'Zeilen')}` : plural(lines, 'Zeile', 'Zeilen');
    if (book.dropped) count += ` · ${plural(book.dropped, 'ältere Zeile', 'ältere Zeilen')} nicht mehr in der Liste`;
    if (link.kind === 'connected') count += '';
    zahl.label = count; fuss.visible = !!count; art.visible = lines > 0;
    status.label = s.source.kind === 'file' && !live ? `Datei: ${s.source.name}` : link.kind === 'connected' ? `● Verbunden · ${link.port.label}` : link.kind === 'connecting' ? 'Verbindet …' : link.kind === 'lost' ? 'Verbindung weg' : '';
    status.css_classes = link.kind === 'connected' ? ['success'] : link.kind === 'lost' ? ['warning'] : ['dim-label'];
    neustart.visible = trennen.visible = link.kind === 'connected';
    leiste.visible = !!status.label || link.kind === 'connected' || !!p;
    pause.visible = link.kind === 'connected' || !!p;
    if (pause.active !== !!p) { stillPause = true; pause.active = !!p; stillPause = false; }
    pause.icon_name = p ? 'media-playback-start-symbolic' : 'media-playback-pause-symbolic';
    pause.tooltip_text = p ? 'Weiter' : 'Anhalten';
    const warten = p ? book.lastId - p.lastId : 0;
    angehalten.visible = !!p;
    angehalten.label = !p ? '' : warten > 0 ? `Angehalten. ${plural(warten, 'neue Zeile wartet', 'neue Zeilen warten')}.` : 'Angehalten';
    laden.visible = !!load;
    if (load) { ladenText.label = `„${load.name}“ wird gelesen … ${Math.round(load.progress * 100)} %`; ladenBalken.fraction = load.progress; }
    leeren.sensitive = book.entries.length > 0; sichern.sensitive = forum.sensitive = lines > 0; oeffnen.sensitive = !load;
    // Der Grund, warum etwas grau ist, als Tipp.
    for (const b of [leeren, sichern, forum]) b.tooltip_text = b.sensitive ? null : 'Das Logbuch ist noch leer';
    oeffnen.tooltip_text = load ? 'Eine Datei wird gerade gelesen' : null;
    zeichneSeite(book.info, book.issues, link.kind === 'connected');
    akku.zeige(book.info, link.kind === 'connected');
  };
  const zeichneSeite = (info, issues, live) => {
    for (const [g, z] of briefZeilen.splice(0)) g.remove(z);
    const add = (g, z) => { g.add(z); briefZeilen.push([g, z]); };
    const facts = boxFacts(info);
    if (hasBootFacts(info)) {
      brief.description = '';
      for (const fa of facts.box) { const r = new Adw.ActionRow({ title: fa.label, subtitle: fa.value, use_markup: false, subtitle_lines: 0, css_classes: ['property'] }); if (fa.tone) r.add_suffix(new Gtk.Image({ icon_name: fa.tone === 'ok' ? 'emblem-ok-symbolic' : 'dialog-warning-symbolic', css_classes: [TON[fa.tone]] })); add(brief, r); }
      einst.visible = facts.settings.length > 0;
      for (const fa of facts.settings) { const r = new Adw.ActionRow({ title: fa.label, subtitle: fa.value, use_markup: false, subtitle_lines: 0, css_classes: ['property'] }); if (fa.link) { r.activatable = true; r.action_name = 'win.box_einstellen'; r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' })); } add(einst, r); }
      if (info.board && s.source.kind !== 'file') { const r = new Adw.ActionRow({ title: 'Firmware aufspielen', subtitle: 'Mit dem, was die Box gemeldet hat', activatable: true, action_name: 'win.firmware' }); r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' })); add(brief, r); }
    } else {
      einst.visible = false;
      brief.description = 'Noch nichts bekannt. Die Box meldet es beim Start.';
      if (live) { const b = new Gtk.Button({ label: 'Box neu starten', halign: Gtk.Align.START }); b.connect('clicked', neuStarten); add(brief, b); }
    }
    // Steckbrief und Auffälligkeiten erst, wenn es eine Box (oder Logbuch-Datei) gibt.
    brief.visible = live || hasBootFacts(info) || s.source.kind === 'file';
    const errors = issues.filter((i) => i.explanation.level === 'error').length;
    auff.title = issues.length ? `Auffälligkeiten (${issues.length})` : 'Auffälligkeiten';
    auff.description = issues.length ? '' : hasBootFacts(info) ? 'Keine. Die Box hat beim Start keine Fehler gemeldet.' : 'Noch keine.';
    for (const i of issues) {
      const x = i.explanation, err = x.level === 'error';
      const r = new Adw.ActionRow({ title: `${x.title}${i.count > 1 ? ` (${i.count}×)` : ''}`, subtitle: `${x.explanation}${x.fix ? `\n${x.fix}` : ''}`, use_markup: false, subtitle_lines: 0 });
      r.add_prefix(new Gtk.Image({ icon_name: err ? 'dialog-error-symbolic' : 'dialog-warning-symbolic', css_classes: [err ? 'error' : 'warning'], valign: Gtk.Align.START, margin_top: 14 }));
      if (x.fixIn === 'settings') { r.activatable = true; r.action_name = 'win.box_einstellen'; r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' })); }
      add(auff, r);
    }
    void errors;
    // Nachgemachter MP3-Player?
    const scan = card.value?.status === 'ready' ? card.value.scan : undefined;
    const fund = playerFinding(info, scan && trackCounts(scan));
    klon.visible = !!fund;
    // „Keine.“ über einer Warnung wäre ein Widerspruch.
    auff.visible = brief.visible && (issues.length > 0 || !fund);
    hinweis.title = fund ? cloneAdvice(fund).title : ''; hinweisZeigen();
    if (fund) {
      const t = cloneAdvice(fund);
      klon.title = t.title;
      add(klon, zeile([t.text, t.example, t.chip ? `Abhilfe: eine Firmware für diesen Chip. ${t.chip.look ? `${t.chip.look} ` : ''}Unter Firmware aufspielen, Extras, „Mehr“.` : '', t.remedy ?? ''].filter(Boolean).join('\n\n')));
    }
  };

  let stillPause = false;
  const neuStarten = async () => { try { await s.restartBox(); } catch (e) { f.meldung(`Der Neustart hat nicht geklappt: ${fehlerText(e)}`); } };
  neustart.connect('clicked', neuStarten);
  pause.connect('toggled', () => { if (stillPause) return; angehaltenBei = pause.active ? { book: s.book, entries: [...s.book.entries], lastId: s.book.lastId } : null; zeichne(); });
  trennen.connect('clicked', () => void s.disconnect());
  wichtig.connect('toggled', () => { if (wichtig.active) { filter = 'important'; gezeigtBuch = null; zeichne(); } });
  alles.connect('toggled', () => { if (alles.active) { filter = 'all'; gezeigtBuch = null; zeichne(); } });
  ladenWeg.connect('clicked', () => s.cancelLoad());
  leeren.connect('clicked', () => { angehaltenBei = null; s.clear(); });
  const meta = () => ({ at: Date.now(), source: s.sourceText(), dropped: s.book.dropped });
  sichern.connect('clicked', async () => {
    const m = meta();
    try { if (await plat().files.save(logFileName(m.at), new Blob([exportText(s.book.entries, s.book.info, s.book.issues, m)], { type: 'text/plain' }))) f.meldung('Logbuch gespeichert'); }
    catch (e) { f.meldung(`Das Speichern hat nicht geklappt: ${fehlerText(e)}`); }
  });
  forum.connect('clicked', () => { f.win.get_clipboard().set(forumText(s.book.entries, s.book.info, s.book.issues, meta())); f.meldung('Kopiert'); });
  oeffnen.connect('clicked', async () => {
    let file;
    try { [file] = await plat().pickFiles({ extensions: ['txt', 'log'], multiple: false }); } catch (e) { f.meldung(`Die Dateiauswahl ging nicht auf: ${fehlerText(e)}`); return; }
    if (!file) return;
    const read = await readLogFile(file);
    if ('error' in read) { f.meldung(`Die Datei passt nicht: ${read.error}`); return; }
    const warLive = s.connected;
    if (!(await s.openFile(file.name, read.text))) return;
    angehaltenBei = null;
    if (warLive) f.meldung('Verbindung getrennt');
  });

  let geplant = 0;
  const weg = effect(() => { void s.revision.value; void s.link.value; void s.loading.value; if (!geplant) geplant = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { geplant = 0; zeichne(); return false; }); });
  // Schalter für die Seitenleiste, wenn sie eingeklappt ist (Handy).
  const seiteKnopf = new Gtk.ToggleButton({ icon_name: 'sidebar-show-right-symbolic', tooltip_text: 'Box und Steckbrief', visible: false });
  split.bind_property('collapsed', seiteKnopf, 'visible', 0);
  split.bind_property('collapsed', zumVerbindenHalter, 'visible', 2 /* SYNC_CREATE */);
  split.bind_property('show-sidebar', seiteKnopf, 'active', 1 | 2);
  const tv = new Adw.ToolbarView();
  const hb = new Adw.HeaderBar(); hb.pack_end(menueKnopf); hb.pack_end(seiteKnopf); hb.pack_start(art);
  tv.add_top_bar(hb); tv.add_top_bar(hinweis);
  for (const was of ['notify::collapsed', 'notify::show-sidebar']) split.connect(was, hinweisZeigen);
  const bp = new Adw.BreakpointBin({ child: split, width_request: 360, height_request: 400 });
  const b = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 760sp') });
  b.add_setter(split, 'collapsed', true);
  bp.add_breakpoint(b);
  tv.set_content(bp);
  const page = page0;
  page.child = tv;
  // Weg von der Seite: Verbindung frei für die Firmware. Die Zeilen bleiben.
  page.connect('hidden', () => { s.cancelLoad(); anschlussFreigeben(f); });
  beimWeg(page, () => { weg(); if (geplant) GLib.source_remove(geplant); geplant = 0; });
  seiteAbbauen(page);
  f.nav.push(page);
  zeichne();
  return page;
}

/** Akku-Messung abgleichen: nur mit einer Firmware zum Abgleichen. */
function akkuGruppe() {
  const g = new Adw.PreferencesGroup({ title: 'Akku-Messung abgleichen', visible: false, description: 'Spannung am Akku mit dem Messgerät messen.' });
  const misst = new Adw.ActionRow({ title: 'Die Box misst gerade', use_markup: false });
  const feld = new Adw.EntryRow({ title: 'Gemessen (Volt), z. B. 3,71', show_apply_button: true });
  const hinweis = new Adw.ActionRow({ use_markup: false, subtitle_lines: 0, visible: false });
  g.add(misst); g.add(feld); g.add(hinweis);
  const cal = new BatCalibration();
  let info, geprueft, problem;
  const neu = () => {
    misst.subtitle = `${cal.boxMillivolts !== undefined ? voltsText(cal.boxMillivolts) : 'noch nichts'}${info?.settings?.voltMeasCorrection !== undefined ? ` · Korrekturwert ${info.settings.voltMeasCorrection}` : ''}`;
    const st = statusText(cal.status), falsch = info ? readingProblem(cal.boxMillivolts, info) : null;
    const t = [falsch, problem, st?.text, cal.status.kind === 'done' ? AFTER_CALIBRATION : '', 'Nur wenn keine Musik spielt.'].filter(Boolean);
    hinweis.visible = true; hinweis.subtitle = t.join('\n');
    feld.sensitive = cal.status.kind !== 'waiting' && !falsch && cal.boxMillivolts !== undefined;
  };
  const ohrAus = logSession.onLine((line) => { if (cal.feed(parseLogLine(line)) && g.visible) neu(); });
  // Die Uhr läuft nur, solange die Gruppe zu sehen ist; beim Schließen des Logbuchs ist beides weg.
  let uhr = 0;
  g.connect('map', () => { if (!uhr) uhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => { if (cal.tick(Date.now()) && g.visible) neu(); return true; }); });
  g.connect('unmap', () => { if (uhr) GLib.source_remove(uhr); uhr = 0; });
  const aus = () => { ohrAus(); if (uhr) GLib.source_remove(uhr); uhr = 0; };
  feld.connect('apply', async () => {
    const r = readMeter(feld.text);
    if (r.ok === false) { problem = r.problem; return neu(); }
    const gap = gapWarning(r.millivolts, cal.boxMillivolts);
    if (gap && geprueft !== feld.text) { problem = gap; geprueft = feld.text; return neu(); }
    problem = undefined;
    try { await logSession.send(cal.send(r.millivolts, Date.now()), batNote(r.millivolts)); } catch (e) { cal.status = { kind: 'idle' }; problem = fehlerText(e); }
    neu();
  });
  return { g, aus, zeige(i, live) { info = i; g.visible = live && calibrationOffered(i); if (g.visible) neu(); } };
}

