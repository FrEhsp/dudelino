// Titel hinzufügen: dieselbe Übertragung (src/features/add/session.ts), nur mit GTK-Oberfläche.
// Wählen → Ansehen und Namen prüfen → Auf die SD-Karte (umwandeln, lauter/leiser, schneiden) → Fertig.
import { uebernehmen, dauer } from './eingabe';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { effect, signal } from '@preact/signals';
import { card, openCardKey, plat, recordingOffered, settings } from '../../src/app/state';
import { HERAUSGEZOGEN } from './kartenwechsel';
import { boundToCard, moveToOpenCard } from '../../src/features/add/retarget';
import { canChangeCard } from '../../src/app/pending';
import { formatBytes, plural } from '../../src/app/format';
import { AUDIO_EXTENSIONS } from '../../src/core/library/tags';
import { CONTENT_KINDS } from '../../src/core/tonuino/catalog';
import { CATALOG_FILE, folderName, freeFolderNumbers } from '../../src/core/tonuino/sd';
import { isCuttable, isLongTrack } from '../../src/core/library/grouping';
import {
  session, addSources, resetImport, runImport, cancelImport, cancelReading, resumeImport, restFits, problems, doubles, updateAlbum, removeAlbum, totalBytes, albumBytesOf, shownTitle, trackCountOf,
  resultNotes, doneNotes, unorderedNote, foldersWords, packAlbums, packOffer, refillTargets, unpackAlbums, waitingFolders, setCoverFor, dropTracks, keepDoubles, albumsToSplit, splitIntoAlbums, canJoinAgain, joinAgain, canJoinAlbums, joinAlbums, cleanImportJunk, type ImportAlbum,
} from '../../src/features/add/session';
import { measureAhead } from '../../src/features/add/measureAhead';
import { soundAhead } from '../../src/features/add/soundAhead';
import { klangDa, klangliste } from './klang';
import { shopAnswers } from '../../src/features/add/wholeAlbum';
import { lookForVoice, voice, voiceLabel } from '../../src/features/box/voice';
import { cardItems, selectAll, setSelected } from '../../src/features/cards/items';
import type { Fenster } from './main';
import { aufnahmeDialog } from './fachdialoge';
import { cdDialog } from './cd';
import { cdOffered } from '../../src/features/add/cdImport';
import { karteEinrichten } from './karte';
import { vieleKarten } from './viele';
import { beimWeg, menueMitTipp, schliessFrage } from './weg';
import { pfadVon } from './dienst';
import { anDieStelle, coverSuchen, fehlerText, folgenGruppe, hoerAufraeumen, hoerKnopf, namenZeile, nr2, packDialog, schnittZeilen, suchenStoppen, willNamen, zusammenfuegen } from './hinzuteile';
import { textur } from './bilder';
import { titelListen } from './hinzuliste';
import type { SplitMode } from '../../src/core/library/grouping';

// Die Lautstärke wird schon gemessen, während die Auswahl angesehen wird.
measureAhead();
// Titel ohne Namen werden dabei schon am Klang gesucht, als Vorschlag.
let klangVorab: (() => void) | undefined;
const kurz = (t: string, max = 30) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);
const SCHRITT = { prepare: 'Wird vorbereitet', adjust: 'Lautstärke wird angepasst', convert: 'Wird umgewandelt', cut: 'Wird geschnitten', copy: 'Wird kopiert', check: 'Reihenfolge wird geprüft' };

/** „An welcher Stelle?“ beim Anhängen an einen Ordner mit Titeln: 0 = vorne, n = nach Titel n; ohne Eintrag hinten. */
const stelle = signal<{ folder: number; at: number } | null>(null);

/** Die Box, für die ausgewählt wurde: Beim Anhängen gehört die Auswahl zu ihren Ordnern, auch wenn sie bis zum nächsten Öffnen liegen bleibt. */
let auswahlVon: { id: string; name: string } | undefined;
const jetzigeKarte = () => { const k = card.peek()?.catalog; return k ? { id: k.id, name: k.name } : undefined; };
effect(() => { const s = session.value; if (s.phase === 'pick' && !s.forFolder) auswahlVon = undefined; else auswahlVon ??= jetzigeKarte(); });

/** `pfade`: Dateien, die auf „Meine Box“ abgelegt wurden: kommen gleich in die Auswahl. */
export function hinzufuegen(f: Fenster, zuOrdner?: number, pfade?: string[]) {
  if (!klangVorab && klangDa()) klangVorab = soundAhead(klangliste);
  const c = card.value;
  if (!c || c.status !== 'ready') { f.meldung('Keine SD-Karte geöffnet.'); return; }
  const s = session.peek();
  if (s.forFolder !== zuOrdner && s.phase !== 'pick' && s.phase !== 'done') {
    // Läuft schon etwas oder liegt eine Auswahl bereit: nicht still wegwerfen.
    if (s.phase === 'writing' || s.phase === 'reading') { f.meldung('Eine Übertragung läuft noch.'); zuOrdner = s.forFolder; }
    else {
      void f.frage('Andere Auswahl verwerfen?', 'Ausgewählte Titel sind noch nicht auf der SD-Karte.', 'Verwerfen', Adw.ResponseAppearance.DESTRUCTIVE, undefined, [], true)
        .then((ja) => { if (ja) { resetImport(zuOrdner); hinzufuegen(f, zuOrdner); } else hinzufuegen(f, s.forFolder); });
      return;
    }
  } else if (s.phase === 'pick' || (s.phase === 'done' && !s.result?.rest.length)) { resetImport(zuOrdner); stelle.value = null; auswahlVon = jetzigeKarte(); }

  const dlg = new Adw.Dialog({ title: zuOrdner ? `Titel hinzufügen in Ordner ${nr2(zuOrdner)}` : 'Was kommt auf die Box?', content_width: 720, content_height: 680, width_request: 360, height_request: 360 });
  // Zum Ansehen so hoch wie das Fenster, damit die Titelliste ohne Rollen beginnt. Danach bleibt die Größe.
  const hoeher = () => { const h = f.win.get_height(); if (h > 0) dlg.content_height = Math.max(680, Math.min(960, h - 48)); };
  const stack = new Gtk.Stack({ transition_type: Gtk.StackTransitionType.CROSSFADE, vexpand: true });

  // --- Wählen
  // Kompakt: im Dialog stand vorher ein großes graues Notensymbol über allem.
  const wahl = new Adw.StatusPage({ icon_name: 'folder-music-symbolic', title: 'Ordner oder Dateien hier ablegen', css_classes: ['compact'] });
  const kn = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, halign: Gtk.Align.CENTER });
  const dateien = new Gtk.Button({ label: 'Dateien auswählen …', css_classes: ['suggested-action', 'pill'] });
  const ordner = new Gtk.Button({ label: 'Ganzen Ordner auswählen …', css_classes: ['pill'] });
  kn.append(dateien); kn.append(ordner);
  // Auch ohne Dateien: selbst aufnehmen oder in „Entdecken“ suchen.
  const sonst = new Gtk.Box({ spacing: 6, halign: Gtk.Align.CENTER, margin_top: 6 });
  // Nur mit der Zusatzfunktion „Selbst aufnehmen“.
  const aufnehmen = new Gtk.Button({ label: 'Selbst aufnehmen …', css_classes: ['flat'], visible: recordingOffered() });
  const entdecken = new Gtk.Button({ label: 'In Entdecken suchen', css_classes: ['flat'] });
  const vonCd = new Gtk.Button({ label: 'Von einer CD …', css_classes: ['flat'], visible: cdOffered() });
  vonCd.connect('clicked', () => cdAuf());
  aufnehmen.connect('clicked', () => { dlg.close(); aufnahmeDialog(f, zuOrdner); });
  entdecken.connect('clicked', () => { dlg.close(); f.stack.set_visible_child_name('entdecken'); });
  sonst.append(vonCd); sonst.append(aufnehmen); sonst.append(entdecken);
  kn.append(sonst);
  wahl.set_child(kn);
  stack.add_named(wahl, 'pick');

  // --- Liest
  const liest = new Adw.StatusPage({ title: 'Dateien werden gelesen …' });
  const lb = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER });
  const liesDreht = new Gtk.Spinner({ spinning: true, width_request: 32, height_request: 32, visible: false });
  const liesBalken = new Gtk.ProgressBar({ width_request: 260 });
  const liesAbbruch = new Gtk.Button({ label: 'Abbrechen', css_classes: ['pill'] });
  lb.append(liesDreht); lb.append(liesBalken); lb.append(liesAbbruch);
  liest.set_child(lb);
  stack.add_named(liest, 'reading');

  // --- Ansehen: Liste und feste Fußleiste mit dem Hauptknopf
  const ansicht = new Adw.ToolbarView();
  const ansSeite = new Adw.PreferencesPage({ vexpand: true, css_classes: ['fachseite'] }); // so eng wie die Seite eines Ordners
  ansicht.set_content(ansSeite);
  const fuss = new Gtk.Box({ spacing: 12, margin_start: 18, margin_end: 18, margin_top: 6, margin_bottom: 8 });
  const platz = new Gtk.Label({ css_classes: ['dim-label', 'caption'], wrap: true, xalign: 0, hexpand: true, valign: Gtk.Align.CENTER });
  const los = new Gtk.Button({ label: 'Auf die SD-Karte übertragen', css_classes: ['suggested-action'], valign: Gtk.Align.CENTER });
  fuss.append(platz); fuss.append(los);
  // Ab zwei gewählten Titeln steht darüber, was mit ihnen geht.
  const titel = titelListen(f, dlg, fuss);
  ansicht.add_bottom_bar(titel.leiste);
  ansicht.add_bottom_bar(fuss);
  stack.add_named(ansicht, 'review');

  // --- Überträgt
  const schreibt = new Adw.StatusPage({ title: 'Wird übertragen …' });
  const sb = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, halign: Gtk.Align.CENTER, width_request: 300 });
  const schrOrdner = new Gtk.Label({ wrap: true, justify: Gtk.Justification.CENTER, css_classes: ['heading'] });
  const schrText = new Gtk.Label({ wrap: true, justify: Gtk.Justification.CENTER, css_classes: ['dim-label'] });
  const schrBalken = new Gtk.ProgressBar();
  // Oben in der Kopfleiste: Kleines ist fertig, bevor der Klick kommt, und an derselben Stelle stünde dann „Karte einrichten“.
  const schrAbbruch = new Gtk.Button({ label: 'Abbrechen', visible: false });
  sb.append(schrOrdner); sb.append(schrText); sb.append(schrBalken);
  sb.append(new Gtk.Label({ label: 'SD-Karte stecken lassen.', css_classes: ['caption'] }));
  schreibt.set_child(sb);
  stack.add_named(schreibt, 'writing');

  // --- Fertig
  const fertig = new Adw.StatusPage({ icon_name: 'emblem-ok-symbolic', title: 'Fertig' });
  const fb = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, halign: Gtk.Align.CENTER, width_request: 280 });
  const fertigText = new Gtk.Label({ wrap: true, justify: Gtk.Justification.CENTER, max_width_chars: 54 });
  const rest = new Gtk.Button({ label: 'Rest übertragen', css_classes: ['suggested-action', 'pill'] });
  const zumOrdner = new Gtk.Button({ label: 'Ordner öffnen', css_classes: ['pill'] });
  const karteKn = new Gtk.Button({ label: 'Karte einrichten', css_classes: ['suggested-action', 'pill'] });
  const stickerKn = new Gtk.Button({ label: 'Sticker drucken', css_classes: ['pill'] });
  const mehr = new Gtk.Button({ label: 'Noch etwas hinzufügen', css_classes: ['flat'] });
  const zu = new Gtk.Button({ label: 'Schließen', css_classes: ['flat'] });
  // Versteckte Dateien in den neuen Ordnern: Die Box kann sie als Titel mitzählen.
  const aufraeumen = new Gtk.Button({ label: 'Jetzt aufräumen', css_classes: ['pill'], visible: false });
  aufraeumen.connect('clicked', async () => {
    aufraeumen.sensitive = false; aufraeumen.label = 'Wird aufgeräumt …';
    try { await cleanImportJunk(); f.meldung(session.peek().result?.junk?.length ? 'Nicht alles ließ sich löschen.' : 'Versteckte Dateien entfernt'); }
    catch (e) { f.meldung(`Aufräumen hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); }
    finally { aufraeumen.sensitive = true; aufraeumen.label = 'Jetzt aufräumen'; }
  });
  for (const w of [fertigText, aufraeumen, rest, zumOrdner, karteKn, stickerKn, mehr, zu]) fb.append(w);
  fertig.set_child(fb);
  stack.add_named(fertig, 'done');
  let neueOrdner: number[] = [];
  const waehle = () => {
    selectAll(cardItems.value, false);
    for (const it of cardItems.value) if (it.folder !== undefined && neueOrdner.includes(it.folder) && it.key === `f${it.folder}`) setSelected(it, true);
  };
  karteKn.connect('clicked', () => { dlg.close(); if (neueOrdner.length > 1) { waehle(); vieleKarten(f); } else karteEinrichten(f, neueOrdner[0]); });
  stickerKn.connect('clicked', () => { dlg.close(); waehle(); f.sticker.zeigeGewaehlte(); f.stack.set_visible_child_name('sticker'); });
  zumOrdner.connect('clicked', () => { const n = session.peek().forFolder ?? neueOrdner[0]; dlg.close(); if (n) f.zeigeFach(n); });

  // Kopfleiste: weitere Dateien und Ordner dazunehmen (wie „Weitere Dateien“).
  const kopf = new Adw.HeaderBar();
  const dazu = menueMitTipp({ icon_name: 'list-add-symbolic', tooltip_text: 'Weitere Dateien hinzufügen', visible: false });
  const dazuMenue = new Gio.Menu();
  dazuMenue.append('Weitere Dateien …', 'hinzu.dateien');
  dazuMenue.append('Weiterer Ordner …', 'hinzu.ordner');
  if (cdOffered()) dazuMenue.append('Von einer CD …', 'hinzu.cd');
  dazu.menu_model = dazuMenue;
  kopf.pack_start(schrAbbruch);
  kopf.pack_start(dazu);
  // Ein einzelner Ordner hat keine eigene Überschrift: Weglassen steht hier oben (bei mehreren an jedem).
  const allesWeg = new Gtk.Button({ icon_name: 'user-trash-symbolic', tooltip_text: 'Weglassen', visible: false });
  allesWeg.connect('clicked', () => { const a = session.peek().albums[0]; if (a) removeAlbum(a.id); });
  kopf.pack_start(allesWeg);
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(kopf);
  tv.set_content(stack);
  dlg.set_child(tv);
  // Schmal: Platzangabe über dem Knopf statt daneben.
  const bp = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 520sp') });
  bp.add_setter(fuss, 'orientation', Gtk.Orientation.VERTICAL);
  dlg.add_breakpoint(bp);
  fuss.connect('notify::orientation', () => { for (const w of ansSeite._paare ?? []) w.orientation = fuss.orientation; });
  ansSeite._schmal = () => fuss.orientation;

  const nimm = async (ordnerWahl: boolean) => {
    try {
      const q = await plat().pickFiles({ multiple: true, directory: ordnerWahl, extensions: ordnerWahl ? undefined : [...AUDIO_EXTENSIONS, 'jpg', 'jpeg', 'png', 'zip', 'cue'] });
      if (!q.length) return;
      const r = await addSources(q);
      if (r.doubled) f.meldung(r.doubled === 1 ? 'Eine Datei war schon ausgewählt' : `${r.doubled} Dateien waren schon ausgewählt`);
    } catch (e) { f.meldung(`Die Dateien ließen sich nicht lesen: ${fehlerText(e)}`, { fehler: true }); }
  };
  const gruppe = new Gio.SimpleActionGroup();
  const akt = (name, tun) => { const a = new Gio.SimpleAction({ name }); a.connect('activate', tun); gruppe.add_action(a); };
  akt('dateien', () => void nimm(false));
  akt('ordner', () => void nimm(true));
  /** Was schon gewählt ist, bleibt und steht danach mit da. */
  const cdAuf = () => {
    const wartet = session.peek().phase === 'review';
    dlg.can_close = true; dlg.close();
    cdDialog(f, zuOrdner, (nr) => hinzufuegen(f, nr), wartet ? () => hinzufuegen(f, zuOrdner) : undefined);
  };
  akt('cd', () => cdAuf());
  dlg.insert_action_group('hinzu', gruppe);
  (f as any)._test = { ordner: () => nimm(true), dateien: () => nimm(false), los: () => los.emit('clicked'), abbrechen: () => schrAbbruch.emit('clicked'), stufe: () => session.value.phase, dialog: dlg };
  dateien.connect('clicked', () => nimm(false));
  ordner.connect('clicked', () => nimm(true));
  liesAbbruch.connect('clicked', () => cancelReading());
  let stelleMeldung: { text: string; fehler?: boolean } | undefined;
  los.connect('clicked', async () => {
    if (f.wartet()) return;
    if (gesperrt()) { zeige(); return; }
    const karteJetzt = openCardKey();
    const sess = session.peek(), k = card.peek();
    // Wohin die neuen Titel kommen, jetzt festhalten: die Liste kann sich beim Kopieren ändern.
    const einzig = sess.albums.length === 1 ? sess.albums[0] : undefined;
    const da = einzig?.append ? k?.scan?.folders.find((x) => x.number === einzig.target) : undefined;
    const st = stelle.peek();
    const platzWahl = da && st?.folder === einzig.target ? { folder: einzig.target, oldMax: Math.max(0, ...da.tracks.map((t) => t.number)), at: st.at } : null;
    stelleMeldung = undefined;
    f.stoppe?.();
    try { await runImport(); }
    catch (e) { f.meldung(`Die Übertragung ist fehlgeschlagen: ${fehlerText(e)}`, { fehler: true }); return; }
    if (platzWahl) { stelleMeldung = await anDieStelle(platzWahl.folder, platzWahl.oldMax, platzWahl.at, karteJetzt); stelle.value = null; zeige(); }
    // Fertig-Ton: nur, wenn alles auf der Karte ist.
    const fr = session.peek().result;
    if (fr?.folders.length && !fr.error && !fr.cancelled && !fr.refused.length && !fr.skipped.length) void import('../../src/ui/sound').then((m) => m.playDoneSound('songs')).catch(() => undefined);
    // „Fehlende Cover selbst suchen“: für die neuen Ordner ohne Bild gleich suchen.
    const r = session.peek().result;
    if (settings.value.findCovers && r?.folders.length && !r.cancelled) void import('../../src/features/covers/autoCovers').then((m) => m.runAutoCovers({ folders: r.folders })).catch(() => undefined);
  });
  let haelt = false;
  schrAbbruch.connect('clicked', () => { haelt = true; cancelImport(); zeige(); });
  zu.connect('clicked', () => dlg.close());
  rest.connect('clicked', () => { stelleMeldung = undefined; restLauf = true; resumeImport(); });
  mehr.connect('clicked', () => {
    const r = session.peek().result;
    if (r?.rest.length) void f.frage('Rest verwerfen?', 'Was noch nicht auf der SD-Karte ist, wird nicht übertragen.', 'Verwerfen', Adw.ResponseAppearance.DESTRUCTIVE, undefined, [], true).then((ja) => { if (ja) resetImport(zuOrdner); });
    else resetImport(zuOrdner);
  });

  // Während geschrieben wird: nicht still verschwinden. Schließen, Escape und das X fragen erst.
  let frageOffen = false;
  // Von Hand Geändertes (Name, Cover, Reihenfolge …) nicht still wegklicken. Was beim Öffnen schon da war, zählt nicht noch einmal.
  const beimOeffnen = session.peek().edited ? session.peek().albums : null;
  const geaendert = () => {
    // Was gerade noch im Feld steht, zählt mit.
    for (let w = dlg.get_root()?.get_focus(); w && w !== dlg; w = w.get_parent()) (w as any)._uebernehmen?.();
    const x = session.peek();
    return x.phase === 'review' && !!x.edited && x.albums !== beimOeffnen;
  };
  const fragtErst = schliessFrage(dlg, f.win, geaendert, {
    titel: 'Auswahl behalten?', text: 'Noch nicht auf der SD-Karte. Behaltenes steht beim nächsten Öffnen wieder da.', bleiben: 'Abbrechen',
    antworten: [['Verwerfen', Adw.ResponseAppearance.DESTRUCTIVE, () => { resetImport(zuOrdner); stelle.value = null; }], ['Behalten', Adw.ResponseAppearance.SUGGESTED, () => {}]],
  });
  const frageAbbruch = () => {
    if (session.peek().phase !== 'writing') { fragtErst(); return; }
    if (frageOffen) return;
    frageOffen = true;
    const a = new Adw.AlertDialog({ heading: 'Übertragung abbrechen?', body: 'Bisher Übertragenes bleibt auf der SD-Karte. Der Rest lässt sich später übertragen.' });
    a.add_response('weiter', 'Weiter übertragen');
    a.add_response('stopp', 'Übertragung abbrechen');
    a.set_response_appearance('stopp', Adw.ResponseAppearance.DESTRUCTIVE);
    a.set_default_response('weiter'); a.set_close_response('weiter');
    a.connect('response', (_a, r) => { frageOffen = false; if (r === 'stopp' && session.peek().phase === 'writing') { haelt = true; cancelImport(); zeige(); } });
    a.present(f.win);
  };
  dlg.connect('close-attempt', frageAbbruch);
  // Escape bei can_close=false löst in libadwaita 1.5 kein „close-attempt“ aus: selbst abfangen.
  const tasten = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
  tasten.connect('key-pressed', (_c, taste) => {
    if (taste !== Gdk.KEY_Escape || session.peek().phase !== 'writing') return false;
    frageAbbruch();
    return true;
  });
  dlg.add_controller(tasten);

  // Dateien aus dem Dateimanager hineinziehen: über den Drop der Plattform.
  const stopDrop = plat().onFileDrop?.((q) => addSources(q).catch((e) => f.meldung(`Die Dateien ließen sich nicht lesen: ${fehlerText(e)}`, { fehler: true })));
  const ziel = Gtk.DropTarget.new(Gdk.FileList.$gtype, Gdk.DragAction.COPY);
  ziel.connect('drop', (_z, wert: any) => {
    const pfade = wert.get_files().map(pfadVon).filter(Boolean);
    if (!pfade.length) return false;
    (globalThis as any).__ipc.lassFallen(pfade).catch((e) => f.meldung(fehlerText(e), { fehler: true }));
    return true;
  });
  dlg.add_controller(ziel);

  let zuletztAlben = '';
  let gruppen = new Map();
  /** Die Ansicht neu bauen und dabei stehen bleiben: gleiche Stelle, gleiche Auswahl, der Zeiger am selben Titel. */
  const rolle = () => { const such = (w) => { for (let k = w?.get_first_child(); k; k = k.get_next_sibling()) { if (k instanceof Gtk.ScrolledWindow) return k; const x = such(k); if (x) return x; } return null; }; return such(ansSeite); };
  const neuBauen = (bau) => {
    const v = rolle()?.vadjustment, stand = v?.value ?? 0;
    titel.vorher();
    // Der Zeiger wartet außerhalb der Liste: sonst rollt GTK beim Abbau zum nächsten Feld.
    const drin = dlg.get_root()?.get_focus()?.is_ancestor(ansSeite);
    if (drin) dazu.grab_focus();
    const g = bau();
    const z = titel.nachher();
    if (!stand) { z?.grab_focus(); return g; }
    // Erst wenn die neuen Zeilen ihre Höhe haben, stimmt die Stelle; der Zeiger danach, er rollt nur nach, wenn nötig.
    let n = 0;
    ansSeite.add_tick_callback(() => {
      if (++n < 2) return GLib.SOURCE_CONTINUE;
      if (v.value !== stand) v.value = stand;
      if (z?.get_mapped()) z.grab_focus();
      return GLib.SOURCE_REMOVE;
    });
    return g;
  };
  /**
   * Warum gerade nicht übertragen werden kann: keine Karte, oder eine andere, und die Auswahl gehört zu einem Ordner der
   * vorigen. Nur neue Ordner gehen auch auf die andere: Dann gehört die Auswahl ab jetzt zu ihr.
   */
  const gesperrt = (): string | null => {
    const s = session.peek(), c = card.peek();
    if (!c) return HERAUSGEZOGEN;
    if (c.status !== 'ready') return c.status === 'scanning' ? 'Die SD-Karte wird eingelesen …' : 'Die SD-Karte ist nicht lesbar.';
    if (!auswahlVon || c.catalog?.id === auswahlVon.id) return null;
    if (boundToCard(s)) return `Jetzt steckt eine andere SD-Karte. Die Auswahl gehört zu „${auswahlVon.name}“.`;
    auswahlVon = jetzigeKarte();
    if (s.phase === 'review') moveToOpenCard();
    return null;
  };
  function zeige() {
    const s = session.value;
    const k = card.value;
    schrAbbruch.visible = s.phase === 'writing';
    if (stack.get_visible_child_name() !== s.phase) {
      stack.set_visible_child_name(s.phase);
      // Der gedrückte Knopf ist jetzt unsichtbar: den Fokus im Dialog halten, sonst kommt Escape nicht an.
      if (s.phase === 'writing') schrAbbruch.grab_focus();
    }
    dlg.can_close = s.phase !== 'writing' && s.phase !== 'review';
    dazu.visible = s.phase === 'review';
    allesWeg.visible = s.phase === 'review' && s.albums.length === 1 && !mitKopf(s.albums[0], s);
    if (s.phase !== 'writing') haelt = false;
    if (s.phase === 'reading') {
      const r = s.reading;
      // Danach sucht der Kern dieselben Titel auf der SD-Karte; wie lange das dauert, hängt von ihr ab.
      const gelesen = !!r?.total && r.done >= r.total;
      liest.title = gelesen ? 'Wird mit der SD-Karte verglichen …' : 'Dateien werden gelesen …';
      liesDreht.visible = gelesen; liesBalken.visible = !gelesen;
      liesBalken.fraction = r?.total ? r.done / r.total : 0;
      liest.description = gelesen ? '' : r?.total ? `${r.done} von ${r.total} ${r.total === 1 ? 'Datei' : 'Dateien'}` : '';
    }
    if (s.phase === 'review' && k?.scan) {
      hoeher();
      const fehler = problems(s, k.scan);
      const hinweise = doubles(s, k.catalog);
      // Nur neu bauen, wenn sich die Alben geändert haben (sonst springt der Fokus aus dem Eingabefeld).
      const schluessel = JSON.stringify([
        s.albums.map((a) => [a.id, a.target, a.append, a.kind, a.split, a.splitMinutes, a.unchanged, !!a.resume, !!a.cover, a.coverFrom?.source, a.noCover, !!a.announce,
          a.tracks.map((t) => [t.source.relativePath ?? t.source.name, t.title, !!t.trimmed, t.albumCuts?.tracks.length ?? 0, !!t.titleAuto]), shopAnswers.value.get(a.tracks[0]?.source)?.state]),
        stelle.value, s.rejected.length, s.packed ?? [], fehler.map((p) => p.text), hinweise.map((p) => [p.text, p.detail, p.join, !!p.cutOff]), !!s.taken,
        settings.value.announceTitles, settings.value.joinTracks, settings.value.episodePlanner, settings.value.findCovers, voice.value?.kind,
      ]);
      if (schluessel !== zuletztAlben) { zuletztAlben = schluessel; gruppen = neuBauen(() => baueAnsicht(ansSeite, s, fehler, hinweise, f, packOffer(s, k.scan, k.catalog), titel)); }
      // Namen ändern sich ohne Neubau: die Überschriften gleich mitziehen.
      for (const a of s.albums) { const g = gruppen.get(a.id); if (g) g.title = shownTitle(a); }
      const frei = k.info.freeBytes;
      const gross = totalBytes(s);
      const laenge = s.albums.every((a) => a.durationSec) ? dauer(s.albums.reduce((n, a) => n + a.durationSec, 0)) : '';
      const anzahl = s.albums.reduce((n, a) => n + trackCountOf(a).count, 0);
      platz.label = frei !== undefined && gross > frei ? `Auf der SD-Karte sind nur noch ${formatBytes(frei)} frei.` : `${plural(anzahl, 'Titel', 'Titel')}${laenge ? ` · ${laenge}` : ''} · etwa ${formatBytes(gross)}${frei !== undefined ? ` · ${formatBytes(frei)} frei` : ''}`;
      platz.css_classes = frei !== undefined && gross > frei ? ['error', 'caption'] : ['dim-label', 'caption'];
      los.sensitive = !fehler.length && s.albums.some((a) => a.tracks.length) && (frei === undefined || gross <= frei);
      los.label = s.albums.some((a) => a.resume) ? 'Rest übertragen' : 'Auf die SD-Karte übertragen';
    }
    const sperre = s.phase === 'review' || s.phase === 'pick' ? gesperrt() : null;
    wahl.description = sperre ?? '';
    dateien.sensitive = ordner.sensitive = !sperre;
    if (sperre) { los.sensitive = false; platz.label = sperre; platz.css_classes = [k?.status === 'scanning' ? 'dim-label' : 'error', 'caption']; }
    if (s.phase === 'writing' && s.write) {
      const w = s.write;
      const pruefen = w.step === 'check';
      schreibt.title = pruefen ? 'Fast fertig …' : `${w.bytesTotal ? Math.min(100, Math.round((w.bytesDone / w.bytesTotal) * 100)) : 0} %`;
      schrOrdner.label = w.title === `Ordner ${folderName(w.folder)}` ? w.title : `Ordner ${nr2(w.folder)} · ${w.title}`;
      // Ab 1 zählen, das Album nur bei mehreren.
      schrText.label = pruefen ? SCHRITT.check : `${w.albums > 1 ? `Album ${w.album + 1} von ${w.albums} · ` : ''}${w.step === 'prepare' ? (w.detail ?? SCHRITT.prepare) : `Titel ${Math.min(w.track + 1, w.tracks)} von ${w.tracks}: ${SCHRITT[w.step] ?? ''}`}`;
      if (pruefen) schrBalken.pulse(); else schrBalken.fraction = w.bytesTotal ? Math.min(1, w.bytesDone / w.bytesTotal) : 0;
      schrAbbruch.sensitive = !haelt && !pruefen;
      schrAbbruch.label = haelt ? 'Wird abgebrochen …' : 'Abbrechen';
    }
    if (s.phase === 'done' && s.result) zeigeFertig(s);
  }

  // Ordner, die in diesem Dialog neu angelegt wurden: „Rest übertragen“ hängt an sie an, sie bleiben aber neue Alben.
  const frisch = new Set<number>();
  let restLauf = false, frischVon = null;
  /** Alle neuen Ordner seit dem Öffnen, auch über „Noch etwas hinzufügen“: das Regal zeigt sie erst nach dem Schließen. */
  const angelegt = new Set<number>();
  function zeigeFertig(s) {
    const r = s.result;
    const k = card.value;
    const ok = !r.error && !r.cancelled && !r.refused.length && !r.skipped.length;
    const titleOf = (n: number) => k?.catalog?.folders[folderName(n)]?.title ?? `Ordner ${nr2(n)}`;
    // Einmal je Ergebnis (zeigeFertig läuft bei jeder Änderung der Karte wieder).
    if (r !== frischVon) {
      frischVon = r;
      if (!restLauf) frisch.clear();
      restLauf = false;
      if (!s.forFolder) for (const a of s.albums ?? []) if (!a.append && a.target) { frisch.add(a.target); if ([...(r.folders ?? []), r.partial?.folder].includes(a.target)) angelegt.add(a.target); }
    }
    const added = !!s.forFolder || (!!s.albums.length && s.albums.every((a) => a.append && !frisch.has(a.target)));
    const folders = r.folders ?? [];
    // Ein Album angehängt, ein anderes neu: nicht „2 Alben sind auf der SD-Karte“.
    const gemischt = !added && s.albums.some((a) => a.append);
    fertig.title = ok
      ? added || gemischt ? 'Die neuen Titel sind auf der SD-Karte' : folders.length === 1 ? `„${titleOf(folders[0])}“ ist auf der SD-Karte` : `${folders.length} Ordner sind auf der SD-Karte`
      : r.cancelled ? 'Übertragung abgebrochen' : 'Die Übertragung hat nicht ganz geklappt';
    fertig.icon_name = ok ? 'emblem-ok-symbolic' : r.cancelled ? 'dialog-information-symbolic' : 'dialog-warning-symbolic';
    const episoden = !s.forFolder ? (r.episodes ?? []).filter((n) => added || s.packed?.some((p) => p.folder === n)) : [];
    const zeilen: string[] = [];
    if (ok && episoden.length) zeilen.push(`Jede neue Folge braucht eine eigene Karte: ${episoden.length === 1 ? `Ordner ${nr2(episoden[0])}` : episoden.map(nr2).join(', ')}.`);
    else if (ok && added) zeilen.push(`Karten für ${folders.length > 1 ? 'diese Ordner' : 'diesen Ordner'} spielen die neuen Titel mit.`);
    if (!ok) zeilen.push(...resultNotes(r));
    // Namensliste nicht lesbar: die Titel sind drauf, Name und Interpret nicht.
    // Steht es schon je Ordner in den Hinweisen des Kerns (kind 'names'), nicht noch einmal.
    if (k?.unreadable?.includes(CATALOG_FILE) && folders.length && !(r.notes ?? []).some((n) => n.kind === 'names')) zeilen.push('Name und Interpret nicht gespeichert: Namen auf der SD-Karte nicht lesbar.');
    if (r.skipped.length) zeilen.push(`Nicht lesbar: ${r.skipped.slice(0, 5).map((x) => `${x.name} (${x.reason})`).join(', ')}${r.skipped.length > 5 ? ` und ${r.skipped.length - 5} weitere` : ''}`);
    // Nur Ordner, die schon vorher da waren: dass ein frisch geschriebener Ordner nachsortiert wurde, ist kein Zustand,
    // den man wissen muss.
    const umsortiert = r.reordered.filter((n) => !folders.includes(n) && !frisch.has(n) && n !== r.partial?.folder);
    if (umsortiert.length) zeilen.push(`Reihenfolge in ${foldersWords(umsortiert)} korrigiert.`);
    const un = unorderedNote(r);
    if (un) zeilen.push(un.text);
    for (const n of doneNotes(r)) zeilen.push(n.folder && n.files?.length ? `${n.text}\n${n.files.slice(0, 12).join('\n')}${n.files.length > 12 ? `\nund ${n.files.length - 12} weitere` : ''}` : n.text);
    if (stelleMeldung) zeilen.push(stelleMeldung.text);
    const junk = r.junk ?? [];
    if (junk.length) zeilen.push(`${junk.length === 1 ? 'In den neuen Ordnern liegt noch eine versteckte Datei' : `In den neuen Ordnern liegen noch ${junk.length} versteckte Dateien`}, zum Beispiel ${junk[0]}. Die Box kann sie als Titel mitzählen.`);
    aufraeumen.visible = junk.length > 0 && k?.status === 'ready';
    // Der Rest geht nur auf die SD-Karte, auf der es begann.
    const passt = restFits(r);
    if (r.rest.length && k?.status === 'ready' && !passt) zeilen.push('Jetzt steckt eine andere SD-Karte. Der Rest gehört zu der vorigen.');
    fertigText.label = [...new Set(zeilen.filter(Boolean))].join('\n\n');
    fertigText.visible = !!fertigText.label;
    neueOrdner = r.cancelled && !folders.length ? [] : [...folders, ...(r.partial && !folders.includes(r.partial.folder) ? [r.partial.folder] : [])];
    const hatRest = !!r.rest.length;
    rest.visible = hatRest;
    rest.sensitive = k?.status === 'ready' && passt;
    // Die nächsten Schritte: beim Anhängen der Ordner, sonst Karte und Sticker.
    zumOrdner.visible = ok && !s.forFolder && (added || episoden.length === 1) && neueOrdner.length === 1;
    karteKn.visible = ok && !added && !episoden.length && neueOrdner.length > 0;
    karteKn.label = neueOrdner.length > 1 ? 'Karten einrichten' : 'Karte einrichten';
    stickerKn.visible = !added && neueOrdner.length > 0;
    const haupt = hatRest ? rest : karteKn.visible ? karteKn : zumOrdner.visible ? zumOrdner : null;
    for (const b of [rest, karteKn, zumOrdner]) b.css_classes = b === haupt ? ['suggested-action', 'pill'] : ['pill'];
    zu.css_classes = haupt ? ['flat'] : ['suggested-action', 'pill'];
    mehr.visible = canChangeCard() || hatRest;
    mehr.label = hatRest ? 'Rest verwerfen' : neueOrdner.length ? 'Noch etwas hinzufügen' : 'Andere Dateien wählen';
  }

  let geplant = 0;
  const aus = effect(() => {
    session.value; card.value; shopAnswers.value; stelle.value; voice.value; settings.value;
    if (!geplant) geplant = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { geplant = 0; zeige(); return false; });
  });
  if (settings.peek().announceTitles) void lookForVoice();
  // Nur das Reinhören von hier hört auf, nicht die Musik aus einem Ordner.
  beimWeg(dlg, () => { f.stoppeWenn((p) => f.nichtAufKarte(p) && !/^https?:/.test(p)); aus(); titel.ende(); stopDrop?.(); if (geplant) GLib.source_remove(geplant); geplant = 0; suchenStoppen(); hoerAufraeumen(); if (f.dialog === dlg) f.dialog = null; if (angelegt.size) f.neueZeigen([...angelegt].sort((a, b) => a - b)); });
  dlg.present(f.win);
  f.dialog = dlg;
  if (pfade?.length) (globalThis as any).__ipc.lassFallen(pfade).catch((e) => f.meldung(fehlerText(e), { fehler: true }));
}

/** Ein Knopf mit Menü für eine Zeile: [Text, Aktion, an] mit `null` als Trenner. */
function zeilenMenue(eintraege) {
  const gruppe = new Gio.SimpleActionGroup();
  const menue = new Gio.Menu();
  let teil = new Gio.Menu();
  eintraege.forEach((e, i) => {
    if (!e) { menue.append_section(null, teil); teil = new Gio.Menu(); return; }
    const a = new Gio.SimpleAction({ name: `a${i}`, enabled: e[2] !== false });
    a.connect('activate', e[1]);
    gruppe.add_action(a);
    teil.append(e[0], `z.a${i}`);
  });
  menue.append_section(null, teil);
  const b = menueMitTipp({ icon_name: 'view-more-symbolic', menu_model: menue, valign: Gtk.Align.CENTER, css_classes: ['flat'], tooltip_text: 'Mehr' });
  b.insert_action_group('z', gruppe);
  return b;
}

/** Eine Überschrift nur, wo sie etwas sagt: bei mehreren Ordnern und beim Anhängen. Sonst steht der Name gleich darunter im Feld. */
const mitKopf = (a: ImportAlbum, sess) => sess.albums.length > 1 || a.append || !a.tracks.length;

/** Das Cover links neben den Namen: ein Klick sucht eins (oder ein anderes), das Menü darauf nimmt es weg. */
function coverFeld(f: Fenster, a: ImportAlbum, tex, vorhanden: boolean) {
  const PX = 108;
  const woher = vorhanden ? 'Cover vom Ordner' : a.cover ? (a.coverFrom ? `Cover von ${a.coverFrom.source}` : 'Cover aus den Dateien') : '';
  const bild: any = tex ? f.festesBild({ paintable: tex, css_classes: ['card'], tooltip_text: woher }, PX, PX) : new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, valign: Gtk.Align.CENTER });
  if (!tex) { bild.append(new Gtk.Image({ icon_name: 'image-x-generic-symbolic', pixel_size: 32 })); bild.append(new Gtk.Label({ label: 'Cover suchen', css_classes: ['caption-heading'] })); }
  if (vorhanden) { bild.valign = Gtk.Align.START; return bild; }
  const b = new Gtk.Button({ child: bild, valign: Gtk.Align.START, css_classes: tex ? ['flat', 'cover-knopf'] : ['cover-knopf'], width_request: PX, height_request: PX, tooltip_text: tex ? `${woher}. Anderes suchen` : 'Cover suchen' });
  b.connect('clicked', () => coverSuchen(f, a));
  if (!tex) return b;
  const menue = zeilenMenue([['Anderes Cover suchen …', () => coverSuchen(f, a)], ['Ohne Cover', () => setCoverFor(a.id, undefined)]]);
  menue.css_classes = ['circular']; menue.get_first_child()?.add_css_class('osd'); // nur der Knopf, das Menü bleibt hell
   menue.halign = menue.valign = Gtk.Align.END; menue.margin_end = menue.margin_bottom = 4;
  const o = new Gtk.Overlay({ child: b, valign: Gtk.Align.START });
  o.add_overlay(menue);
  return o;
}

function baueAnsicht(seite: Adw.PreferencesPage, sess, fehler, hinweise, f: Fenster, angebot, titelliste) {
  for (const g of seite._gruppen ?? []) seite.remove(g);
  seite._gruppen = []; seite._paare = [];
  const neu = (gr) => { if (gr) { seite.add(gr); seite._gruppen.push(gr); } return gr; };
  const k = card.value;
  const alben: ImportAlbum[] = sess.albums;
  const ids = new Map();

  // Eine Reihe in einem Ordner.
  const neue = alben.filter((a) => a.tracks.length); // ohne die, von denen alles schon da ist
  const planer = !sess.forFolder && neue.length > 0 && (settings.value.episodePlanner || neue.some((a) => !a.append && !a.target));
  // Kein Ordner mehr frei: eine Reihe auf der Karte packen, dann bekommen die Alben die frei gewordenen Nummern.
  if (angebot?.kind === 'pack') {
    const z = new Adw.ActionRow({ title_lines: 0, use_markup: false, title: `Für ${plural(angebot.albums, 'Album', 'Alben')} ist kein Ordner mehr frei.` });
    z.add_prefix(new Gtk.Image({ icon_name: 'folder-symbolic' }));
    const b = new Gtk.Button({ label: 'Reihe packen …', valign: Gtk.Align.CENTER, css_classes: ['suggested-action'] });
    b.connect('clicked', () => void packDialog(f, refillTargets));
    z.add_suffix(b);
    neu(new Adw.PreferencesGroup()).add(z);
  }
  if (angebot && angebot.kind !== 'pack' && !(angebot.kind === 'packed' && planer)) {
    const n = angebot.albums.length;
    const z = new Adw.ActionRow({ title_lines: 0, use_markup: false,
      title: angebot.kind === 'packed' ? `Als Folgen in Ordner ${nr2(angebot.target)} „${angebot.series}“` : angebot.existing ? `„${angebot.series}“ liegt schon in Ordner ${nr2(angebot.target)}. Dort als Folgen anhängen?` : `${n} Alben von „${angebot.series}“. In einen Ordner legen?` });
    z.add_prefix(new Gtk.Image({ icon_name: 'folder-symbolic' }));
    const b = new Gtk.Button({ label: angebot.kind === 'packed' ? 'Doch eigene Ordner' : angebot.existing ? 'Dort anhängen' : 'In einen Ordner legen', valign: Gtk.Align.CENTER });
    b.connect('clicked', () => (angebot.kind === 'packed' ? unpackAlbums(angebot.target) : packAlbums(angebot)));
    z.add_suffix(b);
    neu(new Adw.PreferencesGroup()).add(z);
  }
  // „Mehr als 99 Hörspiele“: eingeschaltet, oder sobald kein Ordner mehr frei ist.
  if (planer) neu(folgenGruppe(f));
  if (fehler.length) {
    const g = neu(new Adw.PreferencesGroup({ title: 'Erst klären' }));
    for (const p of fehler) {
      const r = new Adw.ActionRow({ title: p.text, subtitle: alben.find((a) => a.id === p.album)?.title ?? '', title_lines: 0, use_markup: false });
      r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['error'] }));
      g.add(r);
    }
  }
  // Nach „Nach Album aufteilen“: solange alle Teile noch da sind, geht es zurück.
  if (canJoinAgain(sess)) {
    const z = new Adw.ActionRow({ title_lines: 0, use_markup: false, title: `„${sess.taken.whole.title}“ ist auf ${sess.taken.parts.length} Ordner verteilt` });
    z.add_prefix(new Gtk.Image({ icon_name: 'folder-symbolic' }));
    const b = new Gtk.Button({ label: 'Wieder zusammenlegen', valign: Gtk.Align.CENTER });
    b.connect('clicked', () => joinAgain());
    z.add_suffix(b);
    neu(new Adw.PreferencesGroup()).add(z);
  }
  const arten = CONTENT_KINDS;
  const einzeln = alben.length === 1;
  for (const a of alben) {
    const n = trackCountOf(a);
    const kopfZeile = mitKopf(a, sess);
    const g0 = kopfZeile ? neu(new Adw.PreferencesGroup({ title: shownTitle(a), description: [`${n.exact ? '' : 'etwa '}${plural(n.count, 'Titel', 'Titel')}`, dauer(a.durationSec), formatBytes(albumBytesOf(a, settings.value.bitrateKbps))].filter(Boolean).join(' · ') })) : neu(new Adw.PreferencesGroup());
    if (kopfZeile) ids.set(a.id, g0);
    if (a !== alben[0]) g0.margin_top = 12;
    const weg = new Gtk.Button({ icon_name: 'user-trash-symbolic', css_classes: ['flat'], tooltip_text: 'Weglassen', valign: Gtk.Align.CENTER, visible: !a.append || !sess.forFolder || alben.length > 1 });
    weg.connect('clicked', () => removeAlbum(a.id));
    if (kopfZeile) g0.set_header_suffix(weg);

    // Alles schon da: nichts einzustellen, nur der Grund und „Trotzdem dazu“.
    if (!a.tracks.length) {
      const g = g0;
      g.title = a.append ? shownTitle(a) : a.title;
      g.description = 'Nichts Neues';
      if (a.append && !sess.forFolder) g.add(zielZeile(f, a, sess));
      for (const p of hinweise.filter((x) => x.album === a.id)) g.add(hinweisZeile(f, a, p));
      continue;
    }
    // Ganze Alben nebeneinander in einem Ordner: bleiben ein Ordner auf der SD-Karte, lassen sich aber aufteilen.
    const teile = albumsToSplit(a);
    const g = new Adw.PreferencesGroup(); // was unter Cover und Namen steht
    if (teile) {
      const z = new Adw.ActionRow({ title: `${teile} ganze Alben in einem Ordner`, use_markup: false, title_lines: 0 });
      z.add_prefix(new Gtk.Image({ icon_name: 'folder-symbolic' }));
      const b = new Gtk.Button({ label: 'Nach Album aufteilen', valign: Gtk.Align.CENTER });
      b.connect('clicked', () => { b.sensitive = false; void splitIntoAlbums(a.id); });
      z.add_suffix(b);
      g.add(z);
    }
    // Cover: was in den Dateien steckt, suchen, eigenes, oder ohne.
    const vorhanden = a.append ? f.coverTextur?.({ number: a.target, entry: k?.catalog?.folders[folderName(a.target)] }) : null;
    const tex = vorhanden ?? textur(a.cover?.data);
    const folge = a.append && !sess.forFolder && (settings.value.episodePlanner || !!sess.packed?.some((p) => p.folder === a.target));
    // Cover links, Name und Interpret rechts, darunter Art und Ordner nebeneinander: so bleibt die Höhe für die Titel.
    const felder = [], wahlen = [];
    if (!a.append || folge) {
      const titel = new Adw.EntryRow({ title: folge ? 'Name der Folge' : 'Name', text: a.title, show_apply_button: true });
      uebernehmen(titel, (t) => updateAlbum(a.id, { title: t.trim() || a.title }));
      felder.push(titel);
    }
    if (!a.append) {
      const wer = new Adw.EntryRow({ title: 'Von (Interpret, Autor)', text: a.artist ?? '', show_apply_button: true });
      uebernehmen(wer, (t) => updateAlbum(a.id, { artist: t.trim() || undefined }));
      felder.push(wer);
      const art = new Adw.ComboRow({ title: 'Art', use_subtitle: true, model: Gtk.StringList.new(arten.map((x) => x.label)) });
      art.selected = Math.max(0, arten.findIndex((x) => x.id === a.kind));
      art.connect('notify::selected', () => updateAlbum(a.id, { kind: arten[art.selected].id }));
      wahlen.push(art);
    }
    // Zielordner: neuer Ordner, an einen vorhandenen anhängen, andere freie Nummer.
    if (!sess.forFolder && !a.resume) wahlen.push(zielZeile(f, a, sess));
    // Stelle beim Anhängen an einen Ordner mit Titeln.
    const da = a.append ? k?.scan?.folders.find((x) => x.number === a.target) : undefined;
    if (da?.tracks.length && einzeln && !a.resume && !folge) wahlen.push(stelleZeile(a, da));
    const liste1 = (zeilen) => { const l = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'], hexpand: true, valign: Gtk.Align.START }); for (const z of zeilen) l.append(z); return l; };
    // Ohne Namensfelder (Anhängen) stehen Ordner und Stelle neben dem Cover.
    const block = new Gtk.Box({ spacing: 12 });
    block.append(coverFeld(f, a, tex, !!vorhanden));
    const neben = felder.length ? felder : wahlen.splice(0);
    if (neben.length) block.append(liste1(neben));
    g0.add(block);
    if (wahlen.length) {
      const paar = new Gtk.Box({ spacing: 12, homogeneous: true, margin_top: 12, orientation: seite._schmal?.() ?? Gtk.Orientation.HORIZONTAL });
      for (const w of wahlen) paar.append(liste1([w]));
      seite._paare.push(paar); g0.add(paar);
    }
    neu(g);
    // Zusatzfunktion „Titelansagen“: der Haken „Titel ansagen“.
    if (settings.value.announceTitles && !a.unchanged) {
      const v = voice.value;
      const an = new Adw.ActionRow({ title: 'Titel ansagen', use_markup: false, subtitle_lines: 0,
        subtitle: !v || v.kind === 'looking' ? 'Stimme wird gesucht …' : v.kind === 'ready' ? `Stimme: ${voiceLabel(v.info)}${v.note && a.announce ? `. ${v.note}` : ''}${a.announce && a.tracks.some((t) => t.origin) ? '. Titel aus „Entdecken“ bleiben ohne Ansage.' : ''}` : v.kind === 'none' ? 'Keine Sprachausgabe gefunden' : 'Titelansagen gehen hier nicht.' });
      if (v?.kind === 'none') { const b = new Gtk.Button({ label: 'Noch einmal suchen', valign: Gtk.Align.CENTER, tooltip_text: v.text }); b.connect('clicked', () => void lookForVoice(true)); an.add_suffix(b); }
      const sw = new Gtk.Switch({ active: !!a.announce && v?.kind === 'ready', sensitive: v?.kind === 'ready', valign: Gtk.Align.CENTER });
      sw.connect('notify::active', () => updateAlbum(a.id, { announce: sw.active }));
      an.add_suffix(sw); an.set_activatable_widget(sw);
      g.add(an);
    }
    // Lange Dateien teilen.
    const lang = a.unchanged ? [] : a.tracks.filter(isCuttable);
    const begonnen = lang.map((t) => a.resume?.parts.get(t.source)).find(Boolean);
    if (lang.length && begonnen) g.add(new Adw.ActionRow({ title: `${begonnen.done} von ${begonnen.of} Teilen schon auf der SD-Karte`, subtitle: 'Der Rest wird genauso geteilt.' }));
    else if (lang.length) {
      const ganz = lang.find((t) => t.albumCuts?.tracks.length);
      const kapitel = lang.every((t) => (t.info?.chapters?.length ?? 0) > 1);
      const wege = [...(ganz ? [['tracks', 'An den Albumtiteln']] : []), ...(kapitel ? [['chapters', 'An den Kapiteln']] : []), ...(lang.some(isLongTrack) ? [['pauses', 'An Sprechpausen']] : []), ['none', 'Nicht teilen']];
      const teil = new Adw.ComboRow({ title: lang.length === 1 ? 'Lange Datei teilen' : `${lang.length} lange Dateien teilen`, model: Gtk.StringList.new(wege.map((w) => w[1])) });
      teil.selected = Math.max(0, wege.findIndex((w) => w[0] === a.split));
      teil.subtitle = a.split !== 'none' ? `ergibt ${n.exact ? '' : 'etwa '}${plural(n.count, 'Titel', 'Titel')}` : '';
      teil.connect('notify::selected', () => updateAlbum(a.id, { split: wege[teil.selected][0] as SplitMode }));
      g.add(teil);
      if (a.split === 'pauses') {
        const MIN = [3, 5, 8, 10, 15, 20, 30];
        const m = new Adw.ComboRow({ title: 'Teile etwa', model: Gtk.StringList.new(MIN.map((x) => `${x} Minuten`)) });
        m.selected = Math.max(0, MIN.indexOf(a.splitMinutes));
        m.connect('notify::selected', () => updateAlbum(a.id, { splitMinutes: MIN[m.selected] }));
        g.add(m);
      }
    }
    // Ganzes Album in einer Datei: Cue-Datei, Titelliste im Netz, Schnitte ansehen und verschieben.
    for (const z of schnittZeilen(f, a)) g.add(z);
    if (willNamen(a)) g.add(namenZeile(f, a));
    // Hinweise je Album (doppelt, Lücken, sehr kurze Titel), wie die gelben Kästen.
    for (const p of hinweise.filter((x) => x.album === a.id)) g.add(hinweisZeile(f, a, p));
    // Die Titel: anhören, umbenennen, verschieben, zuschneiden, weglassen, bevor sie auf die Karte kommen.
    const st = stelle.value?.folder === a.target && einzeln ? stelle.value.at : null;
    const start = st !== null ? st + 1 : da ? Math.max(0, ...da.tracks.map((t) => t.number)) + 1 : 1;
    const geteilt = a.split !== 'none' && a.tracks.some(isCuttable);
    const liste = titelliste.baue(a, { offen: seite._offen?.get(a.id) ?? einzeln, nummer: geteilt ? undefined : start });
    liste.connect('notify::expanded', () => { seite._offen ??= new Map(); seite._offen.set(a.id, liste.expanded); });
    if (settings.value.joinTracks && a.tracks.length > 1 && !a.unchanged && !a.resume) {
      const zf = new Gtk.Button({ label: 'Zusammenfügen …', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
      zf.connect('clicked', () => zusammenfuegen(f, a));
      liste.add_suffix(zf);
    }
    g.add(liste);
  }
  if (sess.rejected.length) {
    const g = neu(new Adw.PreferencesGroup({ title: alben.length ? 'Nicht dabei' : 'Keine dieser Dateien geht auf die SD-Karte' }));
    const ex = new Adw.ExpanderRow({ title: plural(sess.rejected.length, 'Datei', 'Dateien'), expanded: !alben.length });
    for (const r of [...sess.rejected].sort((x, y) => x.name.localeCompare(y.name, 'de', { numeric: true })).slice(0, 100)) ex.add_row(new Adw.ActionRow({ title: r.name, subtitle: r.reason, use_markup: false }));
    g.add(ex);
  }
  return ids;
}

/** Die Titel des Albums kommen in den neuen Ordner eines anderen Albums der Auswahl. */
function legeZusammen(f: Fenster, a: ImportAlbum, in_: string) {
  const zurueck = joinAlbums(a.id, in_);
  const ziel = session.peek().albums.find((x) => x.id === in_);
  if (zurueck && ziel) f.meldung(`${plural(a.tracks.length, 'Titel', 'Titel')} zu ${ziel.target ? `Ordner ${nr2(ziel.target)}` : `„${kurz(shownTitle(ziel), 40)}“`} gelegt`, { aktion: { label: 'Rückgängig', run: zurueck } });
}

/** Ein Hinweis zum Album (session.ts doubles): was schon da ist und wegblieb, was doppelt sein kann, Lücken, zu kurze Titel. */
function hinweisZeile(f: Fenster, a: ImportAlbum, p) {
  const r = new Adw.ActionRow({ title: p.text, subtitle: p.detail ?? '', title_lines: 0, subtitle_lines: 0, use_markup: false });
  r.add_prefix(new Gtk.Image({ icon_name: p.back || p.note ? 'dialog-information-symbolic' : 'dialog-warning-symbolic', css_classes: p.back || p.note ? [] : ['warning'] }));
  const knopf = (label: string, tun: () => void) => { const b = new Gtk.Button({ label, valign: Gtk.Align.CENTER }); b.connect('clicked', tun); r.add_suffix(b); };
  // Bricht ein Titel vor dem Ende ab: seine letzten Sekunden anhören.
  const bricht = p.cutOff ? a.tracks.find((t) => t.source === p.cutOff) : undefined;
  if (bricht) r.add_suffix(hoerKnopf(f, bricht.source, 'Ende anhören', () => Math.max(0, (bricht.info?.durationSec ?? 0) - 5)));
  // „CD 2“ nach „CD 1“: beides in einen Ordner.
  const zu = p.join ? session.value.albums.find((x) => x.id === p.join) : undefined;
  if (zu) knopf(zu.target ? `Zu Ordner ${nr2(zu.target)} dazu` : 'Zusammenlegen', () => legeZusammen(f, a, zu.id));
  // Der Ordner auf der SD-Karte, der das schon hat: das Neue auch gleich dort anhängen.
  if (p.folder && a.tracks.length && card.value?.scan?.folders.some((x) => x.number === p.folder)) knopf(`An Ordner ${nr2(p.folder)} anhängen`, () => { stelle.value = null; updateAlbum(a.id, { target: p.folder, append: true }); });
  if (p.back) knopf('Trotzdem dazu', () => keepDoubles(a.id, p.back));
  else if (p.leave) knopf('Weglassen', () => dropTracks(a.id, p.leave));
  else if (!p.inside) knopf('Weglassen', () => removeAlbum(a.id));
  return r;
}

/** „Kommt in“: der nächste neue Ordner zuerst, dann vorhandene Ordner mit Namen, andere freie Nummern zuletzt. */
function zielZeile(f: Fenster, a: ImportAlbum, sess) {
  const k = card.value, scan = k.scan;
  const used = new Set(sess.albums.filter((x) => x.id !== a.id && !x.append).map((x) => x.target));
  const waiting = waitingFolders(scan);
  const free = freeFolderNumbers(scan).filter((n) => (!used.has(n) && !waiting.has(n)) || n === a.target);
  const fresh = !a.append && a.target ? a.target : (free[0] ?? 0);
  const titleOf = (n: number) => k.catalog?.folders[folderName(n)]?.title ?? `Ordner ${nr2(n)}`;
  const wahl: { label: string; target: number; append: boolean; zu?: string }[] = [];
  if (!a.target) wahl.push({ label: 'Kein Ordner frei', target: 0, append: false });
  if (fresh) wahl.push({ label: `Neuer Ordner ${nr2(fresh)}`, target: fresh, append: false });
  // Ein anderer neuer Ordner der Auswahl: CD 2 zu CD 1, lose Dateien dazu.
  for (const x of sess.albums) if (x.target && canJoinAlbums(a, x)) wahl.push({ label: `Zu Ordner ${nr2(x.target)} (neu) · ${kurz(shownTitle(x), 40)}`, target: x.target, append: false, zu: x.id });
  // Hinten an einen Ordner, den ein Album davor in derselben Übertragung anlegt (Folgen).
  if (a.append && !scan.folders.some((x) => x.number === a.target)) wahl.push({ label: `Ordner ${nr2(a.target)} (neu)`, target: a.target, append: true });
  for (const x of scan.folders) if (!waiting.has(x.number) || (a.append && a.target === x.number)) wahl.push({ label: `Anhängen an ${x.name} · ${kurz(titleOf(x.number), 44)}`, target: x.number, append: true });
  for (const n of free) if (n !== fresh) wahl.push({ label: `Neuer Ordner ${nr2(n)}`, target: n, append: false });
  const r = new Adw.ComboRow({ title: 'Kommt in', use_subtitle: true, model: Gtk.StringList.new(wahl.map((w) => w.label)), expression: Gtk.PropertyExpression.new(Gtk.StringObject.$gtype, null, 'string'), enable_search: wahl.length > 12 });
  breiteListe(r);
  r.selected = Math.max(0, wahl.findIndex((w) => !w.zu && w.target === a.target && w.append === a.append));
  r.connect('notify::selected', () => {
    const w = wahl[r.selected];
    if (w?.zu) legeZusammen(f, a, w.zu);
    else if (w && (w.target !== a.target || w.append !== a.append)) { stelle.value = null; updateAlbum(a.id, { target: w.target, append: w.append }); }
  });
  return r;
}

/** Aufgeklappte Liste breit genug für Ordnernamen und Titel (die Vorgabe kürzt nach etwa 20 Zeichen). */
function breiteListe(r: Adw.ComboRow) {
  const fab = new Gtk.SignalListItemFactory();
  const gebunden = new Set<any>();
  const haken = (item) => { item.get_child()._haken.opacity = item.position === r.selected ? 1 : 0; };
  fab.connect('setup', (_f, item: Gtk.ListItem) => {
    const box = new Gtk.Box({ spacing: 6 });
    const l = new Gtk.Label({ xalign: 0, max_width_chars: 52, ellipsize: 3, hexpand: true });
    const h = new Gtk.Image({ icon_name: 'object-select-symbolic', opacity: 0 });
    box.append(l); box.append(h); box._label = l; box._haken = h;
    item.set_child(box);
  });
  fab.connect('bind', (_f, item: Gtk.ListItem) => { const l = item.get_child()._label; l.label = (item.get_item() as Gtk.StringObject).string; l.tooltip_text = l.label; gebunden.add(item); haken(item); });
  fab.connect('unbind', (_f, item) => gebunden.delete(item));
  r.connect('notify::selected', () => { for (const item of gebunden) haken(item); });
  r.list_factory = fab;
}

/** „An welcher Stelle?“: ganz hinten, ganz vorne oder nach einem bestimmten Titel. Nichts wird überschrieben. */
function stelleZeile(a: ImportAlbum, da) {
  const k = card.value;
  const entry = k.catalog?.folders[da.name];
  // Die echte Nummer zeigen (Lücken im Ordner möglich), die Stelle zählt nach der Reihenfolge.
  const titel = [...da.tracks].sort((x, y) => x.number - y.number).map((t) => ({ nr: t.number, name: entry?.tracks?.find((e) => e.file === t.name)?.title ?? t.name.replace(/\.[^.]+$/, '') }));
  const wahl: { label: string; at: number | null }[] = [{ label: 'Ganz hinten', at: null }, { label: 'Ganz vorne', at: 0 }];
  titel.slice(0, -1).forEach((t, i) => wahl.push({ label: `Nach ${String(t.nr).padStart(3, '0')} ${kurz(t.name, 40)}`, at: i + 1 }));
  const r = new Adw.ComboRow({ title: 'Stelle', use_subtitle: true, model: Gtk.StringList.new(wahl.map((w) => w.label)), expression: Gtk.PropertyExpression.new(Gtk.StringObject.$gtype, null, 'string'), enable_search: wahl.length > 12 });
  breiteListe(r);
  const jetzt = stelle.value?.folder === a.target ? stelle.value.at : null;
  r.selected = Math.max(0, wahl.findIndex((w) => w.at === jetzt));
  r.connect('notify::selected', () => { const w = wahl[r.selected]; stelle.value = !w || w.at === null ? null : { folder: a.target, at: w.at }; });
  return r;
}
