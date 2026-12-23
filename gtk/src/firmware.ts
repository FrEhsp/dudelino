// Firmware aufspielen (wie FirmwareTool.tsx und FirmwareBaukasten.tsx in 0.7.4): Platine, Tasten,
// Extras oder Firmware, Verhalten, Aufspielen. Die Regeln sind wizard.ts, das Aufspielen flashsession.ts.
// Ohne die gezeichneten Bilder der Extras (Baukasten-Regel): Auswahl als Listen.
import type { Fenster } from './main';
import { linkOeffnen } from './links';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { effect } from '@preact/signals';
import { FirmwareDownloadError, describeFlashError, describePortError, downloadFirmwareFile } from '../../src/core/firmware/flash';
import { toIntelHex } from '../../src/core/firmware/intelhex';
import { BOARDS, VARIANTS, askShutdown, firmwareFileName, getBoard } from '../../src/core/firmware/variants';
import { WRITE_CARD_TEXT, choiceStatus, tngOfChoice, normalizeChoice, choiceSummary, isBaukastenBoard } from '../../src/core/firmware/baukasten';
import { CHIP_SYMPTOM_TEXT, CHIP_TEXTS, MH2024K16SS_TEXT } from '../../src/core/firmware/mp3chip';
import { CHECKED_TNG, standTitle, invertKind } from '../../src/core/firmware/tngstands';
import { normalizeBoxAddress } from '../../src/core/tonuino/esp32';
import { keyCount } from '../../src/core/tonuino/adminkeys';
import { noteBoxFirmware, plat, profile, setProfile, settings } from '../../src/app/state';
import { formatBytes } from '../../src/app/format';
import { probeBox } from '../../src/features/workshop/detect';
import { dateTime } from '../../src/features/workshop/logbook';
import { flashSession as session } from '../../src/features/workshop/flashsession';
import { logSession } from '../../src/features/workshop/logsession';
import { knownBuild, knownChoice } from '../../src/features/workshop/boxbuild';
import { baukastenManifest, localFetch, APP_BASE } from '../../src/features/workshop/ExtrasPanel';
import { baukasten, firmwareName, firmwareTeile, knopfName, knopfPins, lichtName, lichtPins, loetplanFuer, wahlAusLoetplan } from '../../src/features/workshop/baukastenWahl';
import { loetplanWahl, waehle } from '../../src/features/workshop/loetplan';
import { wahlAusKern } from './loetplan';
import { boxPunkte, draftFrom, knowledge, verhalten, visibleParts, wishOf } from '../../src/features/workshop/verhalten';
import { readStartSettings, judgeSettings } from '../../src/features/workshop/aftercheck';
import { portDetail, preselectPort, rankPorts, suggestBoards } from '../../src/features/workshop/ports';
import {
  ASK_SHUTDOWN_FIRST, SHUTDOWN_CHOICES, acceptUnchecked, baukastenChoice, baukastenProblem, boxMayBeChanged, chooseBoard, chooseExtras, chooseFirmware, chooseShutdown, chooseVariant,
  esp32Guide, firmwareLabel, firmwareVersion, flashHints, flashPhases, goTo, guessFromInfo, guessText, holdAgainFits, keepsText, loadBaukasten, loadReadyMade, nextStep, nextSteps,
  percent, phaseIndex, pickReadyMade, previousStep, readOwnFirmware, readyMadeAllowed, shutdownAdvice, sourceBlocker, stepsFor, successFacts, successTechnical, uncheckedText,
  variantAdvice, variantsFor, versionFacts, versionText, wantedBuildId,
} from '../../src/features/workshop/wizard';
import { saetze, woMarke } from './saetze';
import { kopf, knoepfe, knopf, ICON } from './leser';
import { beimWeg, menueMitTipp } from './weg';
import { anschlussFreigeben, seiteAbbauen } from './bastler';
import { anleitungZeile } from './ziffer';
import { desktopSerial } from '../../src/features/workshop/ports';

const fehlerText = (e: any) => (e?.message ?? String(e));
const SHUTDOWN_SHORT = { switch: 'Schalter oder Powerbank', pololu: 'Pololu-Schalter', traeger: 'CubieKid- oder Trägerplatine', unknown: 'Unbekannt' };
const TITLES = { board: 'Welche Platine steckt in der Box?', variant: 'Wie viele Tasten hat die Box?', source: 'Welche Firmware soll auf die Box?', verhalten: 'So soll sich die Box verhalten', flash: 'Box anschließen und aufspielen' };
const set = (w) => (session.wizard.value = w);
const zeile = (titel, unter?, klassen = []) => new Adw.ActionRow({ title: titel, subtitle: unter ?? '', title_lines: 0, subtitle_lines: 0, use_markup: false, css_classes: klassen });
const text = (t, klassen = []) => new Gtk.Label({ label: t, xalign: 0, wrap: true, css_classes: klassen });

/** Eine Auswahl als Zeilen mit Kreis (wie die Kacheln in 0.7.4). */
function auswahlGruppe(g, eintraege, wert, onPick) {
  let erste = null;
  for (const e of eintraege) {
    const r = new Adw.ActionRow({ title: e.titel, subtitle: e.text ?? '', subtitle_lines: 0, use_markup: false, activatable: !e.sperre });
    const c = new Gtk.CheckButton({ active: e.id === wert, valign: Gtk.Align.CENTER, sensitive: !e.sperre });
    if (erste) c.set_group(erste); else erste = c;
    r.add_prefix(c); r.activatable_widget = c;
    if (e.suffix) r.add_suffix(new Gtk.Label({ label: e.suffix, css_classes: ['dim-label', 'caption'] }));
    if (e.sperre) r.subtitle = [e.text, e.sperre].filter(Boolean).join('\n');
    c.connect('toggled', () => { if (c.active && e.id !== wert) onPick(e.id); });
    g.add(r);
  }
}

/** Ein Problem wie ProblemView in 0.7.4: was passiert ist, was du tun kannst, Knöpfe, Details. */
/** Das Fenster, für Meldungen aus problemGruppen. */
let F: Fenster = null;

function problemGruppen(add, problem, knoepfeListe = [], onFlashAnyway?) {
  add(kopf(problem.title, problem.explanation, problem.code === 'aborted' ? 'neutral' : 'error'));
  if (problem.steps?.length) {
    const g = new Adw.PreferencesGroup({ title: 'Was jetzt?' });
    problem.steps.forEach((s, i) => g.add(anleitungZeile(i + 1, s)));
    if (problem.link) { const r = zeile(problem.link.label); r.activatable = true; r.add_suffix(new Gtk.Image({ icon_name: 'adw-external-link-symbolic' })); r.connect('activated', () => linkOeffnen(F, problem.link.url)); g.add(r); }
    if (problem.code?.startsWith('port-')) { const r = zeile('Mehr Hilfe bei USB-Problemen'); r.activatable = true; r.action_name = 'win.usbhilfe'; r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' })); g.add(r); }
    add(g);
  }
  const a = problem.action, extra = [];
  if (a?.kind === 'link') extra.push(knopf(a.label, () => linkOeffnen(F, a.url), true));
  else if (a?.kind === 'usb-access-setup' && desktopSerial(plat().serial)) extra.push(knopf(a.label, async () => { try { await desktopSerial(plat().serial).setupAccess(); F?.meldung('USB-Zugriff eingerichtet. Box neu einstecken.'); } catch (e) { F?.meldung(`Das Einrichten hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); } }, true));
  else if (a?.kind === 'flash-anyway' && onFlashAnyway) extra.push(knopf(a.label, onFlashAnyway));
  const alle = [...extra, ...knoepfeListe];
  if (alle.length) add(knoepfe(...alle));
  if (problem.technical) { const g = new Adw.PreferencesGroup(); const ex = new Adw.ExpanderRow({ title: 'Technische Details' }); ex.add_row(zeile(problem.technical)); g.add(ex); add(g); }
}

export function firmwareAufspielen(f: Fenster) {
  F = f;
  const seite = new Adw.PreferencesPage();
  // Feste Breite: Die Klammer der Seite richtet ihre Breite sonst nach der Mindestbreite des Inhalts, und die
  // ändert sich mit jeder Antwort unter „Verhalten“; dann rückte die Spalte seitlich (Audit 0.5.5 R5).
  for (let w = seite.get_first_child(); w; w = w.get_first_child()) if (w instanceof Adw.Clamp) { w.tightening_threshold = w.maximum_size; break; }
  let gruppen = [], schluessel = '';
  const add = (g) => { seite.add(g); gruppen.push(g); return g; };
  // Was nur diese Seite weiß (0.7.4: useState).
  const lokal: any = { probe: { kind: 'idle' }, ports: [], quelle: null, quelleFuer: '', laed: false, laedFuer: '', problem: null, fileProblem: null, liest: false, gehalten: false, build: { busy: false, problem: null, wofuer: '' }, pruefung: null, mehrOffen: undefined, anpassen: false };
  let geplant = 0;
  const neu = () => { if (geplant) return; geplant = GLib.idle_add(0, () => { geplant = 0; zeichne(); return false; }); };
  let manifest = null;
  baukastenManifest().then((m) => { manifest = m; neu(); }, () => { manifest = 'failed'; neu(); });

  // Anschluss-Auswahl für Erkennen und Aufspielen (wie PortPicker).
  const anschlussZeile = (board?) => {
    const ranked = rankPorts(lokal.ports, board);
    if (!ranked.length) { const r = zeile('Noch keine Box gefunden', ''); r.add_prefix(new Gtk.Spinner({ spinning: true })); return r; }
    const ids = ranked.map((x) => x.port.id);
    let p = session.port.value;
    if (!p || !ids.includes(p.id)) { p = preselectPort(ranked, p?.id); if (p) GLib.idle_add(0, () => { session.port.value = p; return false; }); }
    const c = new Adw.ComboRow({ title: 'Anschluss', model: Gtk.StringList.new(ranked.map((x) => `${x.port.label}${portDetail(x.port) ? ` · ${portDetail(x.port)}` : ''}`)) });
    c.selected = Math.max(0, ids.indexOf(p?.id));
    c.connect('notify::selected', () => { const x = ranked[c.selected]; if (x && x.port.id !== session.port.value?.id) GLib.idle_add(0, () => { session.port.value = x.port; return false; }); });
    return c;
  };
  const liesPorts = async () => { try { const p = await plat().serial.list(); if (JSON.stringify(p.map((x) => x.id)) !== JSON.stringify(lokal.ports.map((x) => x.id))) { lokal.ports = p; neu(); } } catch { /* nächstes Mal */ } };

  // Schritte wie überall in der Werkstatt: „Schritt N von M: Titel“, fertige Schritte über ein Menü (Audit 0.4.5, L9).
  const kopfzeile = (s, board, run, frage?) => {
    const steps = stepsFor(board).filter((x) => !(x.id === 'verhalten' && s.firmware?.kind === 'file'));
    const i = run === 'done' ? steps.length - 1 : run === 'running' ? steps.length - 1 : Math.max(0, steps.findIndex((x) => x.id === s.step));
    const g = new Adw.PreferencesGroup({ title: `Schritt ${i + 1} von ${steps.length}: ${run === 'done' ? 'Fertig' : steps[i]?.label ?? ''}`, description: frage && frage !== steps[i]?.label ? frage : '' }); // nicht zweimal derselbe Titel (Audit 0.4.8, L8)
    if (i > 0 && run === 'idle') {
      const pop = new Gtk.Popover();
      const lb = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['navigation-sidebar'] });
      steps.forEach((x, n) => {
        const wahl = { board: board?.shortName, variant: s.variant ? VARIANTS[s.variant].label : undefined }[x.id];
        lb.append(new Gtk.ListBoxRow({ child: new Gtk.Label({ label: `${n + 1}. ${x.label}${wahl && n < i ? `: ${wahl}` : ''}`, xalign: 0, margin_start: 6, margin_end: 12 }), sensitive: n < i }));
      });
      lb.connect('row-activated', (_l, r) => { pop.popdown(); set(goTo(session.wizard.value, steps[r.get_index()].id)); });
      pop.set_child(lb);
      g.header_suffix = menueMitTipp({ icon_name: 'view-list-symbolic', css_classes: ['flat'], popover: pop, tooltip_text: 'Zu einem Schritt springen', valign: Gtk.Align.CENTER });
    }
    return g;
  };

  // Zurück und Weiter stehen fest unten, auch bei 1366x768 ohne Scrollen (Audit 0.4.5, C2.2).
  /** Warum „Weiter“ gesperrt ist: eine Zeile über den Knöpfen, damit sie auch schmal nebeneinander passen. */
  const mitGrund = (reihe, grund) => {
    if (!grund) return reihe;
    const v = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
    const l = text(grund, ['dim-label', 'caption']); l.xalign = 1;
    v.append(l); v.append(reihe);
    return v;
  };
  const fussLeiste = new Gtk.Box({ spacing: 8, margin_top: 8, margin_bottom: 10, margin_start: 12, margin_end: 12, visible: false });
  const fuss = (b) => { for (let c = fussLeiste.get_first_child(); c; c = fussLeiste.get_first_child()) fussLeiste.remove(c); if (b) { b.margin_top = 0; b.hexpand = true; fussLeiste.append(b); } fussLeiste.visible = !!b; };

  const navLeiste = (s, weiterText = 'Weiter', blocker?) => {
    const prev = previousStep(s), next = nextStep(s);
    const b = new Gtk.Box({ spacing: 8 });
    if (prev) b.append(knopf('Zurück', () => set(goTo(session.wizard.value, prev))));
    b.append(new Gtk.Box({ hexpand: true }));
    const w = knopf(weiterText, () => next && set(goTo(session.wizard.value, next)), true); w.sensitive = !!next;
    b.append(w);
    return mitGrund(b, blocker && !next ? blocker : '');
  };

  // Schritt 1: Platine
  const boardSchritt = (s) => {
    const g0 = add(new Adw.PreferencesGroup({ title: 'Box anstecken und auslesen', description: '' }));
    g0.add(anschlussZeile());
    const busy = lokal.probe.kind === 'busy';
    const kb = knopf(busy ? 'Box wird erkannt …' : 'Box erkennen', erkennen); kb.sensitive = !!session.port.value && !busy;
    const known = session.guess.value;
    const found = known?.from === 'probe' && known.guess.board && known.guess.board === s.board ? known.guess : undefined;
    const kg = new Gtk.Box({ spacing: 8, margin_top: 10 }); kg.append(kb); if (busy) kg.append(new Gtk.Spinner({ spinning: true })); g0.add(kg);
    if (lokal.probe.kind === 'idle' && found) g0.add(zeile(`Erkannt: ${guessText(found)}.`, undefined, ['success']));
    else if (lokal.probe.kind === 'unnamed') g0.add(zeile('Die Box nennt ihre Platine nicht. Platine selbst wählen.', undefined, ['warning']));
    else if (lokal.probe.kind === 'silent') g0.add(zeile('Die Box hat nichts gemeldet. Ist sie eingeschaltet? AiO und AiO+ brauchen dafür ihren Schalter oder die Play/Pause-Taste. Ohne Firmware: Platine selbst wählen.', undefined, ['warning']));
    else if (lokal.probe.kind === 'failed') problemGruppen(add, lokal.probe.problem);
    if (known?.from === 'logbook' && known.guess.board && known.guess.board === s.board) g0.add(zeile(`Erkannt im Box-Logbuch: ${guessText(known.guess)}. Stimmt das nicht: richtige Platine wählen.`, undefined, ['success']));

    const seen = suggestBoards(lokal.ports).boards;
    const eintrag = (b) => ({ id: b.id, titel: b.name, suffix: b.mcu, text: [b.description, seen.includes(b.id) ? 'Passt zum eingesteckten Gerät' : '', b.method === 'esp32' ? 'Update über WLAN' : '', b.method === 'unsupported' ? 'Geht noch nicht mit TonUINO Studio' : ''].filter(Boolean).join('\n') });
    const g1 = add(new Adw.PreferencesGroup({ description: 'Steht nichts drauf, ist es meist ein Arduino Nano. Version 1.x auf der Platine ist die AiO, 2.x die AiO+.' }));
    const pick = (id) => set(chooseBoard(session.wizard.value, id));
    auswahlGruppe(g1, BOARDS.filter((b) => b.method !== 'unsupported').map(eintrag), s.board, pick);
    const later = BOARDS.filter((b) => b.method === 'unsupported');
    if (later.length) {
      const ex = new Adw.ExpanderRow({ title: `Geht nicht (${later.length})`, expanded: later.some((b) => b.id === s.board) });
      const tmp = new Adw.PreferencesGroup(); auswahlGruppe(tmp, later.map(eintrag), s.board, pick);
      ex.add_row(tmp); g1.add(ex);
    }
    const board = s.board ? getBoard(s.board) : undefined;
    if (board?.method === 'unsupported') add(kopf(board.reason, board.alternative, 'warn'));
    fuss(navLeiste(s));
  };
  async function erkennen() {
    const port = session.port.value; if (!port) return;
    lokal.probe = { kind: 'busy' }; neu();
    await logSession.disconnect();
    try {
      const { info, heard } = await probeBox(plat().serial, port, {});
      const guess = guessFromInfo(info);
      if (info.firmware) void noteBoxFirmware(info).catch(() => undefined);
      if (guess.board) { session.useGuess(guess, 'probe'); lokal.probe = { kind: 'idle' }; }
      else lokal.probe = { kind: heard ? 'unnamed' : 'silent' };
    } catch (e) { lokal.probe = { kind: 'failed', problem: describePortError(e, { os: plat().os, port }) }; }
    neu();
  }

  // Schritt 2: Tasten
  const variantSchritt = (s, board) => {
    const known = session.guess.value?.guess;
    const advice = variantAdvice(board, known?.board === board.id ? known.buttons : undefined);
    const g = add(new Adw.PreferencesGroup());
    if (advice) g.add(zeile(advice, undefined, ['accent']));
    auswahlGruppe(g, variantsFor(board).map((v) => ({ id: v.id, titel: v.label, text: v.description })), s.variant, (id) => set(chooseVariant(session.wizard.value, id)));
    fuss(navLeiste(s));
  };

  const datei = async (board, danach) => {
    let file;
    try { [file] = await plat().pickFiles({ extensions: ['hex'], multiple: false }); } catch (e) { f.meldung(`Die Dateiauswahl ging nicht auf: ${fehlerText(e)}`); return; }
    // Nichts gewählt: die Seite neu zeichnen, sonst bleibt der Kreis bei „Eigene Datei“ und lässt sich nicht noch einmal wählen.
    if (!file) { schluessel = ''; neu(); return; }
    lokal.fileProblem = null; lokal.liest = true; neu();
    const read = await readOwnFirmware(file, board);
    lokal.liest = false;
    if ('problem' in read) { lokal.fileProblem = read.problem; set(chooseFirmware(session.wizard.value, undefined)); }
    else danach(read.firmware);
    neu();
  };

  // Der Baukasten-Build passend zur Auswahl (useBaukastenBuild).
  const baueBuild = (board) => {
    const s = session.wizard.value;
    const want = wantedBuildId(s);
    const has = s.firmware?.kind === 'download' && s.firmware.baukasten?.id === want;
    const b = baukastenChoice(s);
    const ok = !!b && manifest && manifest !== 'failed' && choiceStatus(manifest, b.board, b.buttons, b.choice).kind === 'ok';
    if (s.firmware?.kind === 'file' || !readyMadeAllowed(board, s.shutdown) || !ok || has || lokal.build.wofuer === want) return;
    lokal.build = { busy: true, problem: null, wofuer: want };
    loadBaukasten(localFetch, APP_BASE, manifest, s).then((fw) => {
      const now = session.wizard.value;
      if (wantedBuildId(now) === want && now.firmware?.kind !== 'file') set(chooseFirmware(now, fw));
      lokal.build = { busy: false, problem: null, wofuer: want }; neu();
    }, (e) => { if (lokal.build.wofuer === want) { lokal.build = { busy: false, problem: baukastenProblem(e), wofuer: '' }; neu(); } });
  };

  const auswahlKasten = (s, b, choice, asked) => {
    const g = new Adw.PreferencesGroup({ title: 'Auswahl' });
    const p = (t, w, dim = false) => { const r = new Adw.ActionRow({ title: t, use_markup: false }); r.add_suffix(new Gtk.Label({ label: w, css_classes: dim ? ['dim-label'] : [] })); g.add(r); };
    p('Platine', b.board === 'classic' ? 'Classic mit Nano' : 'AiO');
    p('Tasten', VARIANTS[s.variant].label);
    p('Knopf', choice.knob ? `${knopfName(choice.knob)} · ${knopfPins(b.board, choice.knob)}` : 'keiner', !choice.knob);
    p('Licht', choice.light ? `${lichtName(choice.light)} · ${lichtPins(b.board, choice.light)}` : 'keins', !choice.light);
    const zusatz = [];
    if (choice.speakerOff) zusatz.push(`Lautsprecher stumm${b.board === 'classic' ? ' · D6' : ''}`);
    if (choice.headphones) zusatz.push('Kopfhörer-Erkennung · D8');
    if (choice.chip && choice.chip !== 'standard') zusatz.push('anderer MP3-Chip');
    if (choice.alarm) zusatz.push('Wecker-Start · A6');
    if (choice.writeCard) zusatz.push('Karten über die Box einrichten');
    if (zusatz.length) p('Zusatz', zusatz.join(', '));
    if (asked || b.board === 'classic') p('Ausschalten', s.shutdown ? SHUTDOWN_SHORT[s.shutdown] : 'noch offen', !s.shutdown);
    if (manifest && manifest !== 'failed') g.description = firmwareName(tngOfChoice(manifest, choice).version, b.board, b.buttons, choice);
    return g;
  };

  // Schritt 3 bei Classic und AiO: Extras
  const extrasSchritt = (s, board) => {
    const b = baukastenChoice(s);
    if (!b) return;
    const value = s.extras ?? {}, choice = b.choice;
    const own = s.firmware?.kind === 'file' ? s.firmware : undefined;
    const asked = askShutdown(board);
    if (manifest === 'failed') { problemGruppen(add, baukastenProblem(new Error('manifest'))); return; }
    if (!manifest) { add(kopf('Extras werden geladen …', '')); return; }
    // Erst ein fertiger Standard, Anpassen nur bei Bedarf (Frank 14.11.: „wär doch gut, wenn ein Standard ausgewählt ist“):
    // was im Lötplan gewählt ist, sonst keine Extras und „Schalter oder Powerbank“ (wie die Web-Version).
    if (s.extras === undefined && !own) {
      const w = wahlAusLoetplan(loetplanWahl.peek(), b.board, b.buttons);
      let n = chooseExtras(pickReadyMade(s), normalizeChoice(b.board, b.buttons, w.extras));
      if (asked && !n.shutdown) n = chooseShutdown(n, w.shutdown);
      set(n);
      return;
    }
    baueBuild(board);
    const change = (patch) => { const now = session.wizard.value; set(chooseExtras(pickReadyMade(now), normalizeChoice(b.board, b.buttons, { ...(now.extras ?? {}), ...patch }))); };
    const bk = baukasten(manifest, b.board, b.buttons, value, !!choice.traeger);
    const status = choiceStatus(manifest, b.board, b.buttons, choice);
    const k = knownBuild.value;
    if (k && k.board === board.id && k.buttons === s.variant) { const sum = choiceSummary(knownChoice(k)); if (sum) add(new Adw.PreferencesGroup({ description: `${k.from === 'read' ? 'Auf der Box erkannt' : 'Zuletzt aufgespielt'}: ${sum}.` })); }
    // Zu sehen sind die Auswahl und „Anpassen“; offen bleibt alles, wenn die Zusammenstellung nicht geht oder Chip, Wecker
    // oder Karte schreiben gewählt sind.
    const mehrNamen = [bk.chips ? 'anderer MP3-Player-Chip' : '', ...bk.mehr.map((m) => m.name)].filter(Boolean);
    const offen = lokal.anpassen || (!!status && status.kind !== 'ok') || (asked && !s.shutdown) || !!choice.chip || !!choice.alarm || !!choice.writeCard;
    add(auswahlKasten(s, b, choice, asked));
    if (!offen) {
      const ag = add(new Adw.PreferencesGroup());
      const an = new Adw.ActionRow({ title: 'Anpassen', subtitle: [bk.knopf ? 'Knopf' : '', bk.licht ? 'Licht' : '', bk.teile.length ? 'Zusatzteile' : '', asked ? 'Ausschalten' : '', mehrNamen.length ? 'Mehr' : ''].filter(Boolean).join(', '), activatable: true });
      an.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
      an.connect('activated', () => { lokal.anpassen = true; neu(); });
      ag.add(an);
    }
    const kachelGruppe = (titel, kacheln, wert, key) => {
      const g = add(new Adw.PreferencesGroup({ title: titel }));
      auswahlGruppe(g, kacheln.map((x) => ({ id: x.id ?? '', titel: x.name, text: x.id === wert ? x.text : '', sperre: x.sperre })), wert ?? '', (id) => change({ [key]: id || undefined }));
    };
    if (offen && bk.knopf) kachelGruppe('Knopf für die Lautstärke', bk.knopf, choice.knob, 'knob');
    if (offen && bk.licht) kachelGruppe('Licht', bk.licht, choice.light, 'light');
    const teilZeile = (g, t) => {
      const an = !!choice[t.id], off = !!t.sperre && !an;
      const r = new Adw.SwitchRow({ title: t.name, subtitle: [t.klein, off ? t.sperre : ''].filter(Boolean).join('\n'), active: an, sensitive: !off, use_markup: false });
      if (t.pin) r.add_prefix(new Gtk.Label({ label: t.pin, css_classes: ['dim-label', 'caption', 'numeric'], width_chars: 3 }));
      r.connect('notify::active', () => { if (r.active !== an) GLib.idle_add(0, () => { change({ [t.id]: r.active }); return false; }); });
      g.add(r);
    };
    if (offen && bk.teile.length) {
      const g = add(new Adw.PreferencesGroup({ title: 'Zusatzteile', description: 'Nur was eingebaut ist.' }));
      for (const t of bk.teile) teilZeile(g, t);
      if (b.board === 'classic' && (choice.speakerOff || choice.light === 'ledButtons')) g.add(zeile('D6 ist jetzt belegt. Dort nichts anderes anschließen, auch kein Bluetooth-Modul.', undefined, ['warning']));
    }
    if (offen && asked) {
      const g = add(new Adw.PreferencesGroup({ title: 'Wie geht die Box aus?' }));
      auswahlGruppe(g, SHUTDOWN_CHOICES.map((c) => ({ id: c.id, titel: SHUTDOWN_SHORT[c.id] })), s.shutdown, (kind) => set(chooseShutdown(pickReadyMade(session.wizard.value), kind)));
      const adv = shutdownAdvice(board, s.shutdown);
      if (adv) g.add(zeile(adv.text, undefined, adv.tone === 'warning' ? ['warning'] : []));
    }
    if (offen && mehrNamen.length) {
      const g = add(new Adw.PreferencesGroup());
      const ex = new Adw.ExpanderRow({ title: 'Mehr', subtitle: mehrNamen.join(', '), expanded: !!choice.chip || !!choice.alarm || !!choice.writeCard });
      if (bk.chips) {
        const cg = new Adw.PreferencesGroup({ title: 'MP3-Player-Chip', description: CHIP_SYMPTOM_TEXT, margin_top: 6, margin_bottom: 6, margin_start: 6, margin_end: 6 });
        auswahlGruppe(cg, [
          { id: 'standard', titel: CHIP_TEXTS.standard.label, text: CHIP_TEXTS.standard.text },
          ...bk.chips.map((c) => ({ id: c.id, titel: c.name, text: [CHIP_TEXTS[c.id].text, CHIP_TEXTS[c.id].look].filter(Boolean).join('\n'), sperre: c.sperre })),
          { id: 'mh', titel: MH2024K16SS_TEXT.label, text: [MH2024K16SS_TEXT.text, MH2024K16SS_TEXT.look].join('\n'), sperre: MH2024K16SS_TEXT.why },
        ], choice.chip ?? 'standard', (id) => change({ chip: id === 'standard' ? undefined : id }));
        ex.add_row(cg);
      }
      if (bk.mehr.length) { const mg = new Adw.PreferencesGroup({ margin_top: 6, margin_bottom: 6, margin_start: 6, margin_end: 6 }); for (const t of bk.mehr) teilZeile(mg, t); if (bk.mehr.some((m) => m.id === 'writeCard')) mg.description = WRITE_CARD_TEXT.text; ex.add_row(mg); }
      g.add(ex);
    }
    if (offen && bk.gehtNicht.length) {
      const g = add(new Adw.PreferencesGroup());
      const ex = new Adw.ExpanderRow({ title: `Geht gerade nicht (${bk.gehtNicht.length})`, subtitle: bk.gehtNicht.map((x) => x.name).join(', ') });
      for (const x of bk.gehtNicht) ex.add_row(zeile(x.name, x.warum));
      g.add(ex);
    }
    const g = add(new Adw.PreferencesGroup());
    if (status?.kind === 'ok' && status.build.needsNewBootloader) g.add(zeile('Braucht einen Nano mit neuem Bootloader. Wird beim Aufspielen geprüft.'));
    const lp = zeile('Lötplan mit diesen Extras ansehen'); lp.activatable = true; lp.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
    lp.connect('activated', () => { waehle(loetplanFuer(loetplanWahl.value, b.board, b.buttons, choice, s.shutdown)); wahlAusKern(loetplanWahl.value as any); f.win.activate_action('loetplan', null); });
    g.add(lp);
    const ed = zeile('Eigene .hex-Datei aufspielen', own ? `„${own.fileName}“` : 'Selbst gebaut oder aus dem Forum.'); ed.activatable = true; ed.add_suffix(new Gtk.Image({ icon_name: 'document-open-symbolic' }));
    ed.connect('activated', () => datei(board, (fw) => set(goTo(chooseFirmware(session.wizard.value, fw), 'flash'))));
    g.add(ed);
    if (own) { const z = zeile('Doch die fertige Firmware'); z.activatable = true; z.connect('activated', () => set(pickReadyMade(session.wizard.value))); g.add(z); }
    if (lokal.liest) g.add(zeile('Datei wird gelesen …'));
    if (lokal.fileProblem) problemGruppen(add, lokal.fileProblem, [knopf('Andere Datei wählen', () => datei(board, (fw) => set(goTo(chooseFirmware(session.wizard.value, fw), 'flash'))))]);
    if (lokal.build.problem && !own) problemGruppen(add, lokal.build.problem, [knopf('Noch einmal versuchen', () => { lokal.build = { busy: false, problem: null, wofuer: '' }; neu(); })]);
    const blocker = own ? undefined : asked && !s.shutdown ? 'Erst wählen, wie die Box ausgeht.' : !readyMadeAllowed(board, s.shutdown) ? 'Für diese Box: „Eigene Datei“.' : status && status.kind !== 'ok' ? 'Diese Zusammenstellung gibt es nicht. Ein Extra weniger wählen.' : undefined;
    fuss(navLeiste(s, own ? 'Weiter: Aufspielen' : 'Weiter: Verhalten', blocker));
  };

  // Schritt 4 bei Classic und AiO: Verhalten
  const verhaltenSchritt = (s, board) => {
    baueBuild(board);
    const b = baukastenChoice(s);
    const box = knowledge(), keys = keyCount(s.variant);
    const invert = manifest && manifest !== 'failed' && (s.variant === '3' || s.variant === '5' || s.variant === '3x3') ? invertKind({ buttons: s.variant, ...tngOfChoice(manifest, baukastenChoice(s)?.choice) }) : undefined;
    const d = verhalten.value ?? draftFrom(box.values, invert);
    const setDraft = (patch, still = false) => { verhalten.value = { ...(verhalten.value ?? d), ...patch }; if (!still) neu(); else zeigePunkte(); };
    const fits = (c) => !!b && manifest && manifest !== 'failed' && choiceStatus(manifest, b.board, b.buttons, c).kind === 'ok';
    const kontext = { board: board.id, prof: 'tng', bau: b ? { choice: b.choice, fits, ownFile: false } : undefined };
    const weiterAn = s.extras?.preset === 'weiter';
    const setWeiter = (v) => { verhalten.value = { ...d, weiter: v }; const now = session.wizard.value; set(chooseExtras(now, { ...(now.extras ?? {}), preset: v ? 'weiter' : 'standard' })); };
    // Aus „Box einstellen“ gewählt („spielt die letzte Karte weiter“): gleich als Extra übernehmen, sonst stand hier
    // „passiert nichts“ und die Firmware kam ohne Weitermachen (Klicktest 17.11.).
    if (d.weiter === true && !weiterAn && !lokal.weiterGeholt) { lokal.weiterGeholt = true; GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { setWeiter(true); return false; }); }
    const visible = visibleParts('tng', keys, invert);
    const g = add(new Adw.PreferencesGroup({ description: '' }));
    g.add(saetze({ d, set: setDraft, kontext, visible, values: box.values, keys, invert, weiter: { value: d.weiter !== undefined || weiterAn ? weiterAn : undefined, onChange: setWeiter }, mehrOffen: lokal.mehrOffen, onMehr: (o) => (lokal.mehrOffen = o), adminKarte: () => f.win.activate_action('spezialkarten', null) }));
    const pg = add(new Adw.PreferencesGroup({ title: 'Was dafür passiert' }));
    let punkteZeilen = [];
    const zeigePunkte = () => {
      for (const z of punkteZeilen.splice(0)) pg.remove(z);
      const dd = verhalten.value ?? d;
      const teile = b ? firmwareTeile(b.choice) : [];
      const alle = weiterAn ? [...teile, 'Weitermachen'] : teile;
      const fz = anleitungZeile(1, 'Firmware aufspielen', `${alle.length ? `Mit ${alle.length === 1 ? alle[0] : `${alle.slice(0, -1).join(', ')} und ${alle[alle.length - 1]}`}.` : 'Ohne Extras, so wie TonUINO TNG ab Werk ist.'}\nPer USB-Kabel, dauert etwa eine Minute.`);
      const punkte = boxPunkte(wishOf(dd, visible));
      // Ohne etwas an der Box einzustellen kein Schritt 2 (vorher stand dort „Nichts.“).
      const bz = punkte.length ? anleitungZeile(2, 'An der Box einstellen', punkte.join('\n')) : null;
      for (const z of [fz, bz]) if (z) { pg.add(z); punkteZeilen.push(z); }
    };
    zeigePunkte();
    if (lokal.build.problem) problemGruppen(add, lokal.build.problem, [knopf('Noch einmal versuchen', () => { lokal.build = { busy: false, problem: null, wofuer: '' }; neu(); })]);
    fuss(navLeiste(s, 'Weiter: Aufspielen', lokal.build.busy ? 'Firmware wird vorbereitet …' : undefined));
  };

  // Schritt 3 bei den anderen Platinen: fertige Firmware oder eigene Datei
  const quelleSchritt = (s, board) => {
    const variant = s.variant, wofuer = `${board.id}/${variant}`;
    // Die Wahl gilt für diese Platine; mit einer anderen (oder nach „Andere Platine oder Firmware“) wird neu gefragt.
    if (lokal.quelleFuer !== board.id) { lokal.quelleFuer = board.id; lokal.quelle = null; lokal.problem = null; lokal.fileProblem = null; }
    const kind = lokal.quelle ?? (s.firmware?.kind === 'download' || s.firmware?.kind === 'file' ? s.firmware.kind : null);
    const fetchReadyMade = async () => {
      lokal.quelle = 'download'; lokal.problem = null;
      set(pickReadyMade(session.wizard.value));
      if (!readyMadeAllowed(board, session.wizard.value.shutdown)) { neu(); return; }
      const have = session.wizard.value.firmware;
      if (have?.kind === 'download' && have.board === board.id && have.variant === variant) { neu(); return; }
      set(chooseFirmware(session.wizard.value, undefined));
      const lauf = {};
      lokal.laed = lauf; lokal.laedFuer = wofuer; neu();
      let fw, problem = null;
      try { fw = await loadReadyMade(plat().fetch, board, variant); }
      catch (e) { problem = e instanceof FirmwareDownloadError ? e.problem : describeFlashError(e, { board }); }
      // Inzwischen andere Tasten oder eine andere Platine: diese Firmware gehört nicht mehr dazu (K4).
      if (lokal.laed !== lauf) return;
      lokal.laed = false;
      const jetzt = session.wizard.value;
      if (jetzt.board === board.id && jetzt.variant === variant && lokal.quelle === 'download') {
        lokal.problem = problem;
        if (fw) set(chooseFirmware(jetzt, fw));
      }
      neu();
    };
    // „Fertige Firmware“ ist gewählt, aber die passende fehlt (nach dem Laden andere Tasten gewählt): gleich laden (K3).
    const passt = s.firmware?.kind === 'download' && s.firmware.variant === variant;
    if (kind === 'download' && !passt && readyMadeAllowed(board, s.shutdown) && !(lokal.laedFuer === wofuer && (lokal.laed || lokal.problem))) GLib.idle_add(0, () => { const w = session.wizard.value; if (w.step === 'source' && `${w.board}/${w.variant}` === wofuer && !(lokal.laed && lokal.laedFuer === wofuer)) void fetchReadyMade(); return false; });
    const g = add(new Adw.PreferencesGroup());
    auswahlGruppe(g, [
      { id: 'download', titel: 'Fertige Firmware (für die meisten Boxen)', text: `Neuester Stand von TonUINO TNG für „${board.shortName}“, ${VARIANTS[variant].label}.` },
      { id: 'file', titel: 'Eigene Datei', text: '.hex-Datei, selbst gebaut oder aus dem Forum.' },
    ], kind, (id) => { if (id === 'download') void fetchReadyMade(); else datei(board, (fw) => { lokal.quelle = 'file'; set(chooseFirmware(session.wizard.value, fw)); }); });
    const asked = kind === 'download' && askShutdown(board);
    if (asked) {
      const sg = add(new Adw.PreferencesGroup({ title: 'Wie geht die Box aus?' }));
      auswahlGruppe(sg, SHUTDOWN_CHOICES.map((c) => ({ id: c.id, titel: c.label, text: c.description })), s.shutdown, (sh) => { set(chooseShutdown(session.wizard.value, sh)); if (readyMadeAllowed(board, sh)) void fetchReadyMade(); else neu(); });
      const adv = shutdownAdvice(board, s.shutdown); if (adv) sg.add(zeile(adv.text, undefined, adv.tone === 'warning' ? ['warning'] : []));
    }
    const blocked = kind === 'download' && !readyMadeAllowed(board, s.shutdown);
    const fw = s.firmware, shown = fw && fw.kind === kind ? fw : undefined;
    if (!blocked) {
      if (lokal.laed || lokal.liest) add(kopf(kind === 'file' ? 'Datei wird gelesen …' : 'Firmware wird geladen …', ''));
      else if (lokal.problem || lokal.fileProblem) problemGruppen(add, lokal.problem ?? lokal.fileProblem, [kind === 'file' ? knopf('Andere Datei wählen', () => datei(board, (x) => set(chooseFirmware(session.wizard.value, x)))) : knopf('Noch einmal versuchen', fetchReadyMade)]);
      else if (shown) {
        const known = session.guess.value?.guess;
        const v = versionFacts(firmwareVersion(shown.image), known?.board === board.id ? known.version : undefined);
        const fg = add(new Adw.PreferencesGroup({ title: shown.fileName, description: `${formatBytes(shown.image.byteCount)} Firmware · ${shown.kind === 'download' ? 'geladen von tonuino.github.io' : 'eigene Datei'}` }));
        for (const x of v.facts) { const r = new Adw.ActionRow({ title: x.label, use_markup: false }); r.add_suffix(new Gtk.Label({ label: x.value, css_classes: ['dim-label'] })); fg.add(r); }
        if (v.note) fg.add(zeile(v.note));
        if (shown.kind === 'download' && shown.unchecked) {
          const t = uncheckedText(shown.unchecked);
          const ug = add(new Adw.PreferencesGroup({ title: t.title, description: t.text }));
          const sw = new Adw.SwitchRow({ title: t.confirm, title_lines: 0, active: !!s.uncheckedOk });
          sw.connect('notify::active', () => GLib.idle_add(0, () => { set(acceptUnchecked(session.wizard.value, sw.active)); return false; }));
          ug.add(sw);
        }
      }
    }
    if (kind === 'download' && !blocked) add(new Adw.PreferencesGroup({ title: 'Gut zu wissen', description: 'Passt zu Boxen nach Anleitung, auch mit Pololu-Schalter. Umgebaute Boxen (anderer MP3-Chip, Drehregler, LED-Ring) brauchen eine eigene Datei.' }));
    fuss(navLeiste(s, 'Weiter', sourceBlocker(board, kind, s.shutdown)));
  };

  // ESP32: Update über WLAN
  const esp32Schritt = (s, board) => {
    const allowed = readyMadeAllowed(board, s.shutdown), unfitting = !allowed && !!s.shutdown;
    const address = normalizeBoxAddress(settings.value.boxAddress);
    const guide = esp32Guide(board, unfitting ? null : firmwareFileName(board, s.variant), address);
    add(new Adw.PreferencesGroup({ description: `Über die Webseite der Box im WLAN, ohne USB-Kabel. Die Datei kommt vom TNG-Team (neuester Stand, nicht geprüft; geprüft: ${standTitle(CHECKED_TNG)}).` }));
    if (askShutdown(board)) {
      const sg = add(new Adw.PreferencesGroup({ title: 'Wie geht die Box aus?' }));
      auswahlGruppe(sg, SHUTDOWN_CHOICES.map((c) => ({ id: c.id, titel: c.label, text: c.description })), s.shutdown, (sh) => set(chooseShutdown(session.wizard.value, sh)));
      const adv = shutdownAdvice(board, s.shutdown); if (adv) sg.add(zeile(adv.text, undefined, adv.tone === 'warning' ? ['warning'] : []));
    }
    const g = add(new Adw.PreferencesGroup({ title: 'So geht’s' }));
    guide.steps.forEach((st, i) => {
      const r = anleitungZeile(i + 1, st.text, st.command);
      if (i === 0 && !unfitting) {
        const b = new Gtk.Button({ label: lokal.laed ? 'Lädt …' : 'Firmware herunterladen', css_classes: ['suggested-action'], valign: Gtk.Align.CENTER, sensitive: allowed && !lokal.laed });
        b.connect('clicked', async () => {
          lokal.laed = true; lokal.problem = null; neu();
          try { const file = await downloadFirmwareFile(plat().fetch, board, s.variant); if (await plat().files.save(file.fileName, new Blob([file.bytes as BlobPart], { type: 'application/octet-stream' }))) f.meldung(`Firmware gespeichert: „${file.fileName}“.`); }
          catch (e) { lokal.problem = e instanceof FirmwareDownloadError ? e.problem : { code: 'unknown', title: 'Das Speichern hat nicht geklappt', explanation: fehlerText(e), steps: ['Noch einmal mit einem anderen Ordner.'] }; }
          lokal.laed = false; neu();
        });
        r.add_suffix(b);
        if (!allowed) r.subtitle = ASK_SHUTDOWN_FIRST;
      }
      if (st.link) { const b = new Gtk.Button({ label: st.link.label, valign: Gtk.Align.CENTER }); b.connect('clicked', () => linkOeffnen(F, st.link.url)); r.add_suffix(b); }
      g.add(r);
    });
    if (lokal.problem) problemGruppen(add, lokal.problem);
    if (guide.notes.length) { const ng = add(new Adw.PreferencesGroup()); for (const n of guide.notes) ng.add(zeile(n.text, n.command)); }
    fuss(navLeiste(s));
  };

  const gesichert = (saved, onRestore, earlier) => {
    const g = new Adw.PreferencesGroup();
    if (!saved.backup.data.length) { g.add(zeile('Vor dem letzten Aufspielen war keine Firmware auf der Box. Es gibt nichts zum Zurückspielen.')); return g; }
    const v = firmwareVersion(saved.backup);
    const r = zeile(earlier ? 'Gesicherte Firmware vom letzten Aufspielen' : 'Die alte Firmware ist gesichert', `${v ? `${versionText(v)}, ` : ''}gelesen am ${dateTime(saved.at)} Uhr. ${earlier ? 'Von der zuletzt bespielten Box. Nur auf diese Box zurückspielen.' : 'Als Datei speichern, sonst ist sie nach dem Schließen weg.'}`);
    r.add_prefix(new Gtk.Image({ icon_name: 'document-revert-symbolic' }));
    g.add(r);
    const kn = [];
    if (onRestore) kn.push(knopf('Alte Firmware wieder aufspielen', onRestore));
    kn.push(knopf('Sicherung speichern', async () => { try { if (await plat().files.save(saved.fileName, new Blob([toIntelHex(saved.backup.data, saved.backup.startAddress)], { type: 'text/plain' }))) f.meldung('Sicherung gespeichert'); } catch (e) { f.meldung(`Das Speichern hat nicht geklappt: ${fehlerText(e)}`); } }));
    const b = new Gtk.Box({ spacing: 8, margin_top: 8 }); for (const x of kn) b.append(x); g.add(b);
    return g;
  };

  // Schritt 5: anschließen und aufspielen
  const flashSchritt = (s, board) => {
    const fw = s.firmware, port = session.port.value;
    const saved = session.saved.value?.board === board.id ? session.saved.value : null;
    const known = session.guess.value?.guess;
    const ready = !!port && (!board.holdPlayPause || lokal.gehalten);
    const req = () => (port ? { serial: plat().serial, port, board, os: plat().os } : undefined);
    const g = add(new Adw.PreferencesGroup({ title: 'Das kommt auf die Box', description: keepsText(known?.board === board.id ? known.version?.family : undefined) }));
    const fakt = (t, w) => g.add(new Adw.ActionRow({ title: t, subtitle: w, use_markup: false, subtitle_lines: 0, css_classes: ['property'] }));
    fakt('Platine', board.name);
    if (s.variant) fakt('Tasten', VARIANTS[s.variant].label);
    fakt('Firmware', firmwareLabel(fw));
    if (fw.kind === 'download' && fw.baukasten?.summary) fakt('Extras', fw.baukasten.summary);
    if (s.shutdown && askShutdown(board)) fakt('Ausschalten', SHUTDOWN_SHORT[s.shutdown]);
    if (fw.kind === 'download' && fw.baukasten?.needsNewBootloader) g.add(zeile('Braucht einen Nano mit neuem Bootloader. Wird vorher geprüft.'));
    const ag = add(new Adw.PreferencesGroup({ title: 'Box per USB anschließen' }));
    if (session.portGone.value) ag.add(zeile('Die Box hat einen neuen Anschluss bekommen.', undefined, ['warning']));
    ag.add(anschlussZeile(board));
    if (board.holdPlayPause) {
      const hg = add(new Adw.PreferencesGroup({ title: 'Play/Pause gedrückt halten', description: 'Bis „Fertig“ gedrückt halten.' }));
      const sw = new Adw.SwitchRow({ title: 'Play/Pause ist gedrückt', active: lokal.gehalten });
      sw.connect('notify::active', () => { lokal.gehalten = sw.active; GLib.idle_add(0, () => { neu(); return false; }); });
      hg.add(sw);
    }
    const bg = add(new Adw.PreferencesGroup());
    const bk = new Adw.SwitchRow({ title: 'Alte Firmware vorher sichern', subtitle: 'Dauert etwas länger.', subtitle_lines: 0, active: session.backupWanted.value });
    bk.connect('notify::active', () => { session.backupWanted.value = bk.active; });
    bg.add(bk);
    const hints = flashHints(board, plat().os, port);
    if (hints.length) { const hg = add(new Adw.PreferencesGroup()); for (const h of hints) hg.add(zeile(h, undefined, ['dim-label'])); }
    if (saved) add(gesichert(saved, ready ? () => { const r = req(); if (r) void session.restore(r); } : undefined, true));
    const b = new Gtk.Box({ spacing: 8 });
    const prev = previousStep(s);
    if (prev) b.append(knopf('Zurück', () => set(goTo(session.wizard.value, prev))));
    b.append(new Gtk.Box({ hexpand: true }));
    const los = knopf('Firmware aufspielen', async () => { const r = req(); if (r && ready) { await logSession.disconnect(); void session.start({ ...r, firmware: fw, backup: session.backupWanted.value }); } }, true);
    los.sensitive = ready; b.append(los);
    fuss(mitGrund(b, ready ? '' : !port ? 'Erst den Anschluss wählen.' : 'Erst Play/Pause drücken und bestätigen.'));
  };

  // Während des Aufspielens: nur Balken und Text ändern sich.
  let balken = null, meldung = null, phasen = null;
  const laeuft = (run) => {
    const { status, request } = run;
    const backup = !!request.backup, restoring = request.firmware.kind === 'backup';
    const g = add(new Adw.PreferencesGroup({ title: restoring ? 'Die alte Firmware wird wieder aufgespielt' : 'Die Firmware wird aufgespielt' }));
    balken = new Gtk.ProgressBar({ fraction: percent(status) / 100, show_text: true, text: `${percent(status)} %`, margin_top: 6 });
    meldung = text(status.message, ['dim-label']);
    g.add(balken); g.add(meldung);
    phasen = new Adw.PreferencesGroup({ title: 'Ablauf' });
    add(phasen); zeigePhasen(run);
    if (request.board.method === 'stk500' && request.board.holdPlayPause) add(kopf('Play/Pause gedrückt halten bis „Fertig“.', '', 'warn'));
    add(kopf('USB-Kabel stecken lassen bis „Fertig“.', '', 'warn'));
    const ab = new Gtk.Box({ halign: Gtk.Align.END }); ab.append(knopf('Abbrechen', () => session.cancel()));
    fuss(ab);
  };
  let phasenZeilen = [];
  const zeigePhasen = (run) => {
    if (!phasen) return;
    for (const z of phasenZeilen.splice(0)) phasen.remove(z);
    const backup = !!run.request.backup, index = phaseIndex(run.status.step, backup);
    flashPhases(backup).forEach((p, i) => {
      const r = new Adw.ActionRow({ title: p.label, use_markup: false });
      r.add_prefix(i === index ? new Gtk.Spinner({ spinning: true }) : new Gtk.Image({ icon_name: i < index ? 'emblem-ok-symbolic' : 'content-loading-symbolic', css_classes: [i < index ? 'success' : 'dim-label'] }));
      if (i > index) r.add_css_class('dim-label');
      phasen.add(r); phasenZeilen.push(r);
    });
  };

  const fertig = (run) => {
    const { result, request } = run;
    const restored = request.firmware.kind === 'backup';
    const hold = request.board.method === 'stk500' && request.board.holdPlayPause;
    add(kopf(restored ? 'Fertig! Die alte Firmware ist wieder auf der Box.' : 'Fertig! Die neue Firmware ist auf der Box.',
      `${hold ? `Play/Pause loslassen. Die Box startet mit der ${restored ? 'alten' : 'neuen'} Firmware.` : `Die Box startet jetzt mit der ${restored ? 'alten' : 'neuen'} Firmware.`}${restored ? '' : `\n${keepsText()}`}`, 'ok'));
    const g = add(new Adw.PreferencesGroup());
    for (const x of successFacts(result, request.board, request.firmware)) g.add(new Adw.ActionRow({ title: x.label, subtitle: x.value, use_markup: false, subtitle_lines: 0, css_classes: ['property'] }));
    const ex = new Adw.ExpanderRow({ title: 'Technische Details' }); ex.add_row(zeile(successTechnical(result))); g.add(ex);
    // Einstellungen der Box lesen (SettingsCheck)
    if (request.board.method === 'stk500' && request.serial.supported !== false) {
      const sg = add(new Adw.PreferencesGroup({ title: 'Einstellungen der Box' }));
      const pr = lokal.pruefung;
      const lies = async () => {
        if (session.run.value !== run) return;
        lokal.pruefung = { step: 'reading' }; neu();
        let was;
        try { const read = await readStartSettings(request.serial, request.port, {}); was = { step: 'done', verdict: judgeSettings(read, request.board.id) }; }
        catch (e) { was = { step: 'error', message: fehlerText(e) }; }
        // Inzwischen läuft schon wieder ein Aufspielen: das hier war die Firmware davor.
        if (session.run.value !== run) return;
        lokal.pruefung = was; neu();
      };
      if (!pr) { if (!hold) { lokal.pruefung = { step: 'wait' }; GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => { void lies(); return false; }); } else lokal.pruefung = { step: 'wait' }; }
      const st = lokal.pruefung?.step;
      if (st === 'wait') { const r = zeile(hold ? 'Play/Pause loslassen.' : 'Box startet …'); const b = new Gtk.Button({ label: 'Einstellungen prüfen', valign: Gtk.Align.CENTER }); b.connect('clicked', lies); r.add_suffix(b); sg.add(r); }
      if (st === 'reading') { const r = zeile('Einstellungen werden gelesen …'); r.add_prefix(new Gtk.Spinner({ spinning: true })); sg.add(r); }
      if (st === 'error') { const r = zeile(`Das ging nicht: ${lokal.pruefung.message}`); const b = new Gtk.Button({ label: 'Noch einmal', valign: Gtk.Align.CENTER }); b.connect('clicked', lies); r.add_suffix(b); sg.add(r); }
      if (st === 'done') {
        const v = lokal.pruefung.verdict;
        for (const x of v.facts) { const r = new Adw.ActionRow({ title: x.label, use_markup: false }); r.add_suffix(new Gtk.Label({ label: x.value, css_classes: ['dim-label'] })); sg.add(r); }
        for (const x of v.findings) { const r = zeile(x.text); const [i, k] = x.tone === 'ok' ? ICON.ok : x.tone === 'warning' ? ICON.warn : ICON.neutral; r.add_prefix(new Gtk.Image({ icon_name: i, css_classes: [k] })); sg.add(r); }
        const b = new Gtk.Box({ spacing: 8, margin_top: 8 });
        if (v.findings.some((x) => x.tone !== 'ok') && !v.silent) b.append(new Gtk.Button({ label: 'Box einstellen', action_name: 'win.box_einstellen' }));
        const nb = new Gtk.Button({ label: 'Noch einmal lesen', css_classes: ['flat'] }); nb.connect('clicked', lies); b.append(nb);
        sg.add(b);
      }
    }
    const saved = session.saved.value?.board === request.board.id ? session.saved.value : null;
    if (saved && !restored) add(gesichert(saved, () => void session.restore(), run.before !== saved));
    const wizard = session.wizard.value;
    const shutdown = wizard.board === request.board.id ? wizard.shutdown : undefined;
    const backup = !!saved && !restored && saved.backup.data.length > 0;
    const einstellen = request.firmware.kind === 'download' && request.firmware.baukasten && verhalten.value ? boxPunkte(wishOf(verhalten.value, visibleParts(profile.value, keyCount(request.firmware.variant), knowledge().invert))) : [];
    const next = nextSteps(request.board, request.firmware, profile.value, { shutdown, backup, einstellen }).filter((n) => n.id !== 'release');
    const ng = add(new Adw.PreferencesGroup({ title: 'Wie geht es weiter?' }));
    for (const n of next) {
      const r = zeile(n.title, [n.text, n.note].filter(Boolean).join('\n'));
      const ziel = n.id === 'sounds' ? ['Zu den Systemansagen', 'win.ansagen'] : n.id === 'logbook' ? ['Box-Logbuch öffnen', 'win.logbuch'] : n.link ? [n.link.label, { '#/werkstatt/einstellen': 'win.box_einstellen', '#/werkstatt/testen': 'win.boxtest', '#/werkstatt/logbuch': 'win.logbuch', '#/werkstatt/ansagen': 'win.ansagen' }[n.link.href]] : null;
      if (n.id === 'profile') { const b = new Gtk.Button({ label: 'Auf TNG umstellen', valign: Gtk.Align.CENTER }); b.connect('clicked', () => setProfile('tng').then(() => f.meldung('Umgestellt auf TonUINO TNG'), (e) => f.meldung(`Das Umstellen hat nicht geklappt: ${fehlerText(e)}`))); r.add_suffix(b); }
      else if (ziel?.[1]) { const b = new Gtk.Button({ label: ziel[0], valign: Gtk.Align.CENTER, action_name: ziel[1] }); r.add_suffix(b); }
      ng.add(r);
    }
    const nb = new Gtk.Box({ spacing: 8 });
    nb.append(knopf('Andere Platine oder Firmware', () => { lokal.quelle = null; session.reset(); }));
    nb.append(new Gtk.Box({ hexpand: true }));
    nb.append(knopf('Nächste Box bespielen', () => session.dismiss(), true));
    fuss(nb);
  };

  const fehlgeschlagen = (run) => {
    const { problem, request } = run;
    const saved = session.saved.value?.board === request.board.id ? session.saved.value : null;
    const again = (patch = {}) => void session.retry(patch);
    const backTo = (step) => { session.dismiss(); set(goTo(session.wizard.value, step)); };
    let kn;
    if (problem.code === 'wrong-board') kn = [knopf('Platine ändern', () => backTo('board'), true)];
    else if (problem.code === 'extras-lost') {
      const k = knownBuild.value;
      kn = [k?.from === 'read' && session.wizard.value.board === k.board && session.wizard.value.variant === k.buttons
        ? knopf('Extras übernehmen', () => { const { traeger, ...extras } = knownChoice(k); let w = chooseExtras(session.wizard.value, extras); if (traeger) w = chooseShutdown(w, 'traeger'); session.dismiss(); set(goTo(w, 'source')); }, true)
        : knopf('Extras wählen', () => backTo('source'), true), knopf('Trotzdem aufspielen', () => again({ skipExtrasCheck: true }))];
    } else if (problem.code === 'too-large' || problem.code === 'bad-image') kn = [knopf('Andere Firmware wählen', () => backTo('source'), true)];
    else {
      kn = [knopf(problem.code === 'aborted' ? 'Noch einmal aufspielen' : 'Noch einmal versuchen', () => again(), true)];
      if (problem.code === 'backup-failed') kn.push(knopf('Ohne Sicherung aufspielen', () => again({ backup: false })));
      kn.push(knopf('Zurück', () => backTo('flash')));
    }
    problemGruppen(add, problem, kn, () => again({ ignoreUsbMismatch: true }));
    if (holdAgainFits(request.board, problem)) add(kopf('Vor dem nächsten Versuch Play/Pause wieder drücken.', '', 'warn'));
    if (saved && request.firmware.kind !== 'backup') add(gesichert(saved, boxMayBeChanged(problem) ? () => void session.restore() : undefined, run.before !== saved));
  };

  let letzterSchritt = '';
  const zeichne = () => {
    const s = session.wizard.value, run = session.run.value;
    const board = s.board ? getBoard(s.board) : undefined;
    const k = JSON.stringify([s, run.phase, run.phase === 'failed' ? run.problem?.code : 0, session.port.value?.id, session.guess.value, !!session.saved.value, session.backupWanted.value, session.portGone.value, lokal.probe.kind, lokal.ports.map((x) => x.id), lokal.quelle, lokal.laed, lokal.liest, !!lokal.problem, !!lokal.fileProblem, lokal.gehalten, lokal.build.busy, !!lokal.build.problem, lokal.pruefung?.step, !!manifest, verhalten.value, knownBuild.value, lokal.anpassen]);
    if (k === schluessel) return;
    schluessel = k;
    // Wie in „Box einstellen“: beim Neubau im selben Schritt an der Stelle bleiben. Vorher sprang die Seite nach
    // jeder Antwort unter „Mehr“ (Verhalten) nach oben, weil der Fokus auf den ersten Knopf ging.
    { const vp = (seite.get_first_child() as Gtk.ScrolledWindow)?.get_child?.(); if (vp && 'scroll_to_focus' in vp) vp.scroll_to_focus = false; }
    const pos = (seite.get_first_child() as Gtk.ScrolledWindow)?.get_vadjustment?.()?.value;
    for (const g of gruppen.splice(0)) seite.remove(g);
    balken = meldung = phasen = null;
    fuss(null);
    // Neuer Schritt: oben anfangen, die Überschrift „Schritt N von M“ soll zu sehen sein.
    const wo = `${s.step}/${run.phase}`;
    if (wo !== letzterSchritt) { letzterSchritt = wo; seite.scroll_to_top(); }
    else if (pos) { let n = 0; seite.add_tick_callback(() => { const a = (seite.get_first_child() as Gtk.ScrolledWindow)?.get_vadjustment?.(); if (!a) return false; a.set_value(pos); return Math.abs(a.value - pos) > 1 && ++n < 30; }); }
    const titel = s.step === 'source' && board?.method === 'esp32' ? 'Update über WLAN' : TITLES[s.step];
    add(kopfzeile(s, board, run.phase === 'done' ? 'done' : run.phase === 'idle' ? 'idle' : 'running', run.phase === 'idle' ? titel : undefined));
    if (run.phase === 'running') return laeuft(run);
    if (run.phase === 'done') return fertig(run);
    if (run.phase === 'failed') return fehlgeschlagen(run);
    const stk = board?.method === 'stk500' ? board : undefined;
    const bauk = stk && isBaukastenBoard(stk.id) && s.variant;
    if (s.step === 'board' || !board) boardSchritt(s);
    else if (s.step === 'variant') variantSchritt(s, board);
    else if (s.step === 'source' && board.method === 'esp32' && s.variant) esp32Schritt(s, board);
    else if (s.step === 'source' && bauk) extrasSchritt(s, stk);
    else if (s.step === 'source' && stk && s.variant) quelleSchritt(s, stk);
    else if (s.step === 'verhalten' && bauk) verhaltenSchritt(s, stk);
    else if (s.step === 'flash' && stk && s.firmware) flashSchritt(s, stk);
    else boardSchritt(s);
  };

  // Was die Box schon gemeldet hat, wählt die Platine vor.
  if (!session.wizard.value.board) {
    const info = logSession.source.kind === 'live' ? logSession.book.info : undefined;
    const logged = info ? guessFromInfo(info) : undefined;
    if (logged?.board) session.useGuess(logged, 'logbook');
  }
  const aus = effect(() => {
    void session.wizard.value; void session.port.value; void session.guess.value; void session.saved.value; void session.portGone.value; void verhalten.value; void knownBuild.value;
    const run = session.run.value;
    // Jeder Lauf fängt neu an: die Einstellungen danach neu lesen, auch wenn die alte Firmware zurückkommt, und Play/Pause
    // für den nächsten neu bestätigen (K8).
    if (run.phase === 'running' && !lokal.lief) lokal.pruefung = null;
    if (run.phase !== 'running' && lokal.lief) lokal.gehalten = false;
    lokal.lief = run.phase === 'running';
    if (run.phase === 'running' && balken) { balken.fraction = percent(run.status) / 100; balken.text = `${percent(run.status)} %`; meldung.label = run.status.message; zeigePhasen(run); }
    neu();
  });
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(seite); tv.add_bottom_bar(fussLeiste);
  const page = new Adw.NavigationPage({ title: 'Firmware aufspielen', child: tv });
  let uhr = 0;
  page.connect('shown', () => { void liesPorts(); if (!uhr) uhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => { void liesPorts(); return true; }); });
  page.connect('hidden', () => { if (uhr) GLib.source_remove(uhr); uhr = 0; });
  beimWeg(page, () => { aus(); if (uhr) GLib.source_remove(uhr); uhr = 0; });
  seiteAbbauen(page); // Audit 0.4.8, T1/F2
  f.nav.push(page);
  zeichne();
  return page;
}

/** Für Fotos: der Assistent auf einem Schritt, z. B. „classic-3-source“ oder „aioplus-5-flash“. */
export function fotoWizard(arg: string) {
  const [b, v, step] = arg.split('-') as [any, any, any];
  let w = chooseVariant(chooseBoard(session.wizard.value, b), v);
  if (step !== 'source' && askShutdown(getBoard(b))) w = chooseShutdown(w, 'switch');
  set(goTo(w, step === 'flash' ? 'verhalten' : step));
  if (step === 'flash') baukastenManifest().then((m) => loadBaukasten(localFetch, APP_BASE, m, session.wizard.value)).then((fw) => set(goTo(chooseFirmware(session.wizard.value, fw), 'flash')), (e) => print('BAUKASTEN', e, e?.stack));
}
