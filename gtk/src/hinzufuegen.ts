// Titel hinzufügen: dieselbe Übertragung wie in 0.7.4 (src/features/add/session.ts), nur mit GTK-Oberfläche.
// Wählen → Ansehen und Namen prüfen → Auf die SD-Karte (umwandeln, lauter/leiser, schneiden) → Fertig.
// @ts-nocheck
import { uebernehmen, dauer } from './eingabe';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { effect, signal } from '@preact/signals';
import { card, plat, recordingOffered, settings } from '../../src/app/state';
import { canChangeCard, systemSoundsPending } from '../../src/app/pending';
import { formatBytes, formatDuration, plural } from '../../src/app/format';
import { AUDIO_EXTENSIONS } from '../../src/core/library/tags';
import { CONTENT_KINDS } from '../../src/core/tonuino/catalog';
import { CATALOG_FILE, folderName, freeFolderNumbers } from '../../src/core/tonuino/sd';
import { isCuttable, isLongTrack, isPlayableAsIs } from '../../src/core/library/grouping';
import {
  session, addSources, resetImport, runImport, cancelImport, cancelReading, resumeImport, problems, doubles, updateAlbum, removeAlbum, updateTracks, totalBytes, albumBytesOf, shownTitle, trackCountOf,
  resultNotes, doneNotes, unorderedNote, foldersWords, packAlbums, packOffer, refillTargets, unpackAlbums, waitingFolders, setCoverFor, untrimTrack, type ImportAlbum,
} from '../../src/features/add/session';
import { shopAnswers } from '../../src/features/add/wholeAlbum';
import { lookForVoice, voice, voiceLabel } from '../../src/features/box/voice';
import { cardItems, selectAll, setSelected } from '../../src/features/cards/items';
import type { Fenster } from './main';
import { aufnahmeDialog } from './fachdialoge';
import { ansagenDialog } from './ansagen';
import { karteEinrichten } from './karte';
import { vieleKarten } from './viele';
import { beimWeg } from './weg';
import { anDieStelle, coverSuchen, fehlerText, folgenGruppe, hoerAufraeumen, hoerKnopf, namenZeile, nr2, packDialog, schnittZeilen, suchenStoppen, textur, willNamen, zuschneiden, zusammenfuegen } from './hinzuteile';

const kurz = (t: string, max = 30) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);
const SCHRITT = { prepare: 'Wird vorbereitet', adjust: 'Lautstärke wird angepasst', convert: 'Wird umgewandelt', cut: 'Wird geschnitten', copy: 'Wird kopiert', check: 'Reihenfolge wird geprüft' };

/** „An welcher Stelle?“ beim Anhängen an einen Ordner mit Titeln: 0 = vorne, n = nach Titel n; ohne Eintrag hinten (wie placeAt in 0.7.4). */
const stelle = signal<{ folder: number; at: number } | null>(null);

/** `pfade`: Dateien, die auf „Meine Box“ abgelegt wurden (für main.ts, Abgleich-Befund 15): kommen gleich in die Auswahl. */
export function hinzufuegen(f: Fenster, zuOrdner?: number, pfade?: string[]) {
  const c = card.value;
  if (!c || c.status !== 'ready') { f.meldung('Keine SD-Karte geöffnet.'); return; }
  const s = session.peek();
  if (s.forFolder !== zuOrdner && s.phase !== 'pick' && s.phase !== 'done') {
    // Läuft schon etwas oder liegt eine Auswahl bereit: nicht still wegwerfen (Audit 2, 1.6).
    if (s.phase === 'writing' || s.phase === 'reading') { f.meldung('Eine Übertragung läuft noch.'); zuOrdner = s.forFolder; }
    else {
      void f.frage('Andere Auswahl verwerfen?', 'Ausgewählte Titel sind noch nicht auf der SD-Karte.', 'Verwerfen', Adw.ResponseAppearance.DESTRUCTIVE)
        .then((ja) => { if (ja) { resetImport(zuOrdner); hinzufuegen(f, zuOrdner); } else hinzufuegen(f, s.forFolder); });
      return;
    }
  } else if (s.phase === 'pick' || (s.phase === 'done' && !s.result?.rest.length)) { resetImport(zuOrdner); stelle.value = null; }

  const dlg = new Adw.Dialog({ title: zuOrdner ? `Titel hinzufügen in Ordner ${nr2(zuOrdner)}` : 'Was kommt auf die Box?', content_width: 720, content_height: 680, width_request: 360, height_request: 360 });
  const stack = new Gtk.Stack({ transition_type: Gtk.StackTransitionType.CROSSFADE, vexpand: true });

  // --- Wählen
  // Kompakt: im Dialog stand vorher ein großes graues Notensymbol über allem (Audit 0.5.5 R6).
  const wahl = new Adw.StatusPage({ icon_name: 'folder-music-symbolic', title: 'Ordner oder Dateien hier ablegen', css_classes: ['compact'] });
  const kn = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, halign: Gtk.Align.CENTER });
  const dateien = new Gtk.Button({ label: 'Dateien auswählen …', css_classes: ['suggested-action', 'pill'] });
  const ordner = new Gtk.Button({ label: 'Ganzen Ordner auswählen …', css_classes: ['pill'] });
  kn.append(dateien); kn.append(ordner);
  // Auch ohne Dateien: selbst aufnehmen oder in „Entdecken“ suchen (wie 0.7.4).
  const sonst = new Gtk.Box({ spacing: 6, halign: Gtk.Align.CENTER, margin_top: 6 });
  // Nur mit der Zusatzfunktion „Selbst aufnehmen“ (recordingOffered wie in 0.7.4).
  const aufnehmen = new Gtk.Button({ label: 'Selbst aufnehmen …', css_classes: ['flat'], visible: recordingOffered() });
  const entdecken = new Gtk.Button({ label: 'In Entdecken suchen', css_classes: ['flat'] });
  aufnehmen.connect('clicked', () => { dlg.close(); aufnahmeDialog(f, zuOrdner); });
  entdecken.connect('clicked', () => { dlg.close(); f.stack.set_visible_child_name('entdecken'); });
  sonst.append(aufnehmen); sonst.append(entdecken);
  kn.append(sonst);
  wahl.set_child(kn);
  stack.add_named(wahl, 'pick');

  // --- Liest
  const liest = new Adw.StatusPage({ title: 'Dateien werden gelesen …' });
  const lb = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER });
  const liesBalken = new Gtk.ProgressBar({ width_request: 260 });
  const liesAbbruch = new Gtk.Button({ label: 'Abbrechen', css_classes: ['pill'] });
  lb.append(liesBalken); lb.append(liesAbbruch);
  liest.set_child(lb);
  stack.add_named(liest, 'reading');

  // --- Ansehen: Liste und feste Fußleiste mit dem Hauptknopf
  const ansicht = new Adw.ToolbarView();
  const ansSeite = new Adw.PreferencesPage({ vexpand: true });
  ansicht.set_content(ansSeite);
  const fuss = new Gtk.Box({ spacing: 12, margin_start: 18, margin_end: 18, margin_top: 8, margin_bottom: 12 });
  const platz = new Gtk.Label({ css_classes: ['dim-label', 'caption'], wrap: true, xalign: 0, hexpand: true, valign: Gtk.Align.CENTER });
  const los = new Gtk.Button({ label: 'Auf die SD-Karte übertragen', css_classes: ['suggested-action'], valign: Gtk.Align.CENTER });
  fuss.append(platz); fuss.append(los);
  ansicht.add_bottom_bar(fuss);
  stack.add_named(ansicht, 'review');

  // --- Überträgt
  const schreibt = new Adw.StatusPage({ title: 'Wird übertragen …' });
  const sb = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, halign: Gtk.Align.CENTER, width_request: 300 });
  const schrOrdner = new Gtk.Label({ wrap: true, justify: Gtk.Justification.CENTER, css_classes: ['heading'] });
  const schrText = new Gtk.Label({ wrap: true, justify: Gtk.Justification.CENTER, css_classes: ['dim-label'] });
  const schrBalken = new Gtk.ProgressBar();
  const schrAbbruch = new Gtk.Button({ label: 'Abbrechen', halign: Gtk.Align.CENTER, css_classes: ['pill'] });
  sb.append(schrOrdner); sb.append(schrText); sb.append(schrBalken);
  sb.append(new Gtk.Label({ label: 'SD-Karte stecken lassen.', css_classes: ['caption'] }));
  sb.append(schrAbbruch);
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
  for (const w of [fertigText, rest, zumOrdner, karteKn, stickerKn, mehr, zu]) fb.append(w);
  fertig.set_child(fb);
  stack.add_named(fertig, 'done');
  let neueOrdner: number[] = [];
  const waehle = () => {
    selectAll(cardItems.value, false);
    for (const it of cardItems.value) if (it.folder !== undefined && neueOrdner.includes(it.folder) && it.key === `f${it.folder}`) setSelected(it, true);
  };
  karteKn.connect('clicked', () => { dlg.close(); if (neueOrdner.length > 1) { waehle(); vieleKarten(f); } else karteEinrichten(f, neueOrdner[0]); });
  stickerKn.connect('clicked', () => { dlg.close(); waehle(); f.stack.set_visible_child_name('sticker'); });
  zumOrdner.connect('clicked', () => { const n = session.peek().forFolder ?? neueOrdner[0]; dlg.close(); if (n) f.zeigeFach(n); });

  // Kopfleiste: weitere Dateien und Ordner dazunehmen (wie „Weitere Dateien“ in 0.7.4).
  const kopf = new Adw.HeaderBar();
  const dazu = new Gtk.MenuButton({ icon_name: 'list-add-symbolic', tooltip_text: 'Weitere Dateien hinzufügen', visible: false });
  const dazuMenue = new Gio.Menu();
  dazuMenue.append('Weitere Dateien …', 'hinzu.dateien');
  dazuMenue.append('Weiterer Ordner …', 'hinzu.ordner');
  dazu.menu_model = dazuMenue;
  kopf.pack_start(dazu);
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(kopf);
  // Neue Karte ohne Systemansagen: die Box bliebe stumm (SoundsMissing in 0.7.4). Steht schon beim Wählen da.
  const ansagenBanner = new Adw.Banner({ title: 'Systemansagen fehlen', button_label: 'Aufspielen …', revealed: false });
  ansagenBanner.connect('button-clicked', () => ansagenDialog(f));
  tv.add_top_bar(ansagenBanner);
  tv.set_content(stack);
  dlg.set_child(tv);
  // Schmal: Platzangabe über dem Knopf statt daneben.
  const bp = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 520sp') });
  bp.add_setter(fuss, 'orientation', Gtk.Orientation.VERTICAL);
  dlg.add_breakpoint(bp);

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
  dlg.insert_action_group('hinzu', gruppe);
  (f as any)._test = { ordner: () => nimm(true), dateien: () => nimm(false), los: () => los.emit('clicked'), abbrechen: () => schrAbbruch.emit('clicked'), stufe: () => session.value.phase, dialog: dlg };
  dateien.connect('clicked', () => nimm(false));
  ordner.connect('clicked', () => nimm(true));
  liesAbbruch.connect('clicked', () => cancelReading());
  let stelleMeldung: { text: string; fehler?: boolean } | undefined;
  los.connect('clicked', async () => {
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
    if (platzWahl) { stelleMeldung = await anDieStelle(platzWahl.folder, platzWahl.oldMax, platzWahl.at); stelle.value = null; zeige(); }
    // Fertig-Ton wie 0.7.4 (playDoneSound('songs')): nur, wenn alles auf der Karte ist.
    const fr = session.peek().result;
    // „Fehlende Cover selbst suchen“: für die neuen Ordner ohne Bild gleich suchen (wie installAutoCovers in 0.7.4).
    const r = session.peek().result;
    if (settings.value.findCovers && r?.folders.length && !r.cancelled) void import('../../src/features/covers/autoCovers').then((m) => m.runAutoCovers({ folders: r.folders })).catch(() => undefined);
  });
  let haelt = false;
  schrAbbruch.connect('clicked', () => { haelt = true; cancelImport(); zeige(); });
  zu.connect('clicked', () => dlg.close());
  rest.connect('clicked', () => { stelleMeldung = undefined; restLauf = true; resumeImport(); });
  mehr.connect('clicked', () => {
    const r = session.peek().result;
    if (r?.rest.length) void f.frage('Rest verwerfen?', 'Was noch nicht auf der SD-Karte ist, wird nicht übertragen.', 'Verwerfen', Adw.ResponseAppearance.DESTRUCTIVE).then((ja) => { if (ja) resetImport(zuOrdner); });
    else resetImport(zuOrdner);
  });

  // Während geschrieben wird: nicht still verschwinden. Schließen, Escape und das X fragen erst (A2/L1).
  let frageOffen = false;
  const frageAbbruch = () => {
    if (session.peek().phase !== 'writing') { dlg.can_close = true; dlg.close(); return; }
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

  // Dateien aus dem Dateimanager hineinziehen: wie in 0.7.4 über den Drop der Plattform.
  const stopDrop = plat().onFileDrop?.((q) => addSources(q).catch((e) => f.meldung(`Die Dateien ließen sich nicht lesen: ${fehlerText(e)}`, { fehler: true })));
  const ziel = Gtk.DropTarget.new(Gdk.FileList.$gtype, Gdk.DragAction.COPY);
  ziel.connect('drop', (_z, wert) => {
    const pfade = wert.get_files().map((x) => x.get_path()).filter(Boolean);
    if (!pfade.length) return false;
    (globalThis as any).__ipc.lassFallen(pfade).catch((e) => f.meldung(fehlerText(e), { fehler: true }));
    return true;
  });
  dlg.add_controller(ziel);

  let zuletztAlben = '';
  let gruppen = new Map();
  function zeige() {
    const s = session.value;
    const k = card.value;
    if (stack.get_visible_child_name() !== s.phase) {
      stack.set_visible_child_name(s.phase);
      // Der gedrückte Knopf ist jetzt unsichtbar: den Fokus im Dialog halten, sonst kommt Escape nicht an.
      if (s.phase === 'writing') schrAbbruch.grab_focus();
    }
    dlg.can_close = s.phase !== 'writing';
    ansagenBanner.revealed = s.phase !== 'writing' && s.phase !== 'done' && !!k?.report?.issues.some((i) => i.id === 'system-missing') && !systemSoundsPending.value;
    dazu.visible = s.phase === 'review';
    if (s.phase !== 'writing') haelt = false;
    if (s.phase === 'reading') {
      const r = s.reading;
      liesBalken.fraction = r?.total ? r.done / r.total : 0;
      liest.description = r?.total ? `${r.done} von ${r.total} ${r.total === 1 ? 'Datei' : 'Dateien'}` : '';
    }
    if (s.phase === 'review' && k?.scan) {
      const fehler = problems(s, k.scan);
      const hinweise = doubles(s, k.catalog);
      const ansagen = false; // steht als Banner oben (ansagenBanner)
      // Nur neu bauen, wenn sich die Alben geändert haben (sonst springt der Fokus aus dem Eingabefeld).
      const schluessel = JSON.stringify([
        s.albums.map((a) => [a.id, a.target, a.append, a.kind, a.split, a.splitMinutes, a.unchanged, !!a.resume, !!a.cover, a.coverFrom?.source, a.noCover, !!a.announce,
          a.tracks.map((t) => [t.source.relativePath ?? t.source.name, !!t.trimmed, t.albumCuts?.tracks.length ?? 0, !!t.titleAuto]), shopAnswers.value.get(a.tracks[0]?.source)?.state]),
        stelle.value, s.rejected.length, s.packed ?? [], fehler.map((p) => p.text), hinweise.map((p) => p.text), ansagen,
        settings.value.announceTitles, settings.value.joinTracks, settings.value.episodePlanner, settings.value.findCovers, voice.value?.kind,
      ]);
      if (schluessel !== zuletztAlben) { zuletztAlben = schluessel; gruppen = baueAnsicht(ansSeite, s, fehler, hinweise, ansagen, f, packOffer(s, k.scan, k.catalog)); }
      // Namen ändern sich ohne Neubau: die Überschriften gleich mitziehen.
      for (const a of s.albums) { const g = gruppen.get(a.id); if (g) g.title = GLib.markup_escape_text(shownTitle(a), -1); }
      const frei = k.info.freeBytes;
      const gross = totalBytes(s);
      const titel = s.albums.reduce((n, a) => n + trackCountOf(a).count, 0);
      platz.label = frei !== undefined && gross > frei ? `Auf der SD-Karte sind nur noch ${formatBytes(frei)} frei.` : `${plural(titel, 'Titel', 'Titel')} · etwa ${formatBytes(gross)}${frei !== undefined ? ` · ${formatBytes(frei)} frei` : ''}`;
      platz.css_classes = frei !== undefined && gross > frei ? ['error', 'caption'] : ['dim-label', 'caption'];
      los.sensitive = !fehler.length && s.albums.length > 0 && (frei === undefined || gross <= frei);
      los.label = s.albums.some((a) => a.resume) ? 'Rest übertragen' : 'Auf die SD-Karte übertragen';
    }
    if (s.phase === 'writing' && s.write) {
      const w = s.write;
      const pruefen = w.step === 'check';
      schreibt.title = pruefen ? 'Fast fertig …' : `${w.bytesTotal ? Math.min(100, Math.round((w.bytesDone / w.bytesTotal) * 100)) : 0} %`;
      schrOrdner.label = w.title === `Ordner ${folderName(w.folder)}` ? w.title : `Ordner ${nr2(w.folder)} · ${w.title}`;
      // Ab 1 zählen, das Album nur bei mehreren (wie 0.7.4, Audit A9).
      schrText.label = pruefen ? SCHRITT.check : `${w.albums > 1 ? `Album ${w.album + 1} von ${w.albums} · ` : ''}${w.step === 'prepare' ? (w.detail ?? SCHRITT.prepare) : `Titel ${Math.min(w.track + 1, w.tracks)} von ${w.tracks}: ${SCHRITT[w.step] ?? ''}`}`;
      if (pruefen) schrBalken.pulse(); else schrBalken.fraction = w.bytesTotal ? Math.min(1, w.bytesDone / w.bytesTotal) : 0;
      schrAbbruch.sensitive = !haelt && !pruefen;
      schrAbbruch.label = haelt ? 'Wird abgebrochen …' : 'Abbrechen';
    }
    if (s.phase === 'done' && s.result) zeigeFertig(s);
  }

  // Ordner, die in diesem Dialog neu angelegt wurden: „Rest übertragen“ hängt an sie an, sie bleiben aber neue Alben
  // (Karte einrichten, Sticker drucken; Audit R3 Titel 4).
  const frisch = new Set<number>();
  let restLauf = false, frischVon = null;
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
      if (!s.forFolder) for (const a of s.albums ?? []) if (!a.append && a.target) frisch.add(a.target);
    }
    const added = !!s.forFolder || (!!s.albums.length && s.albums.every((a) => a.append && !frisch.has(a.target)));
    const folders = r.folders ?? [];
    // Ein Album angehängt, ein anderes neu: nicht „2 Alben sind auf der SD-Karte“ (Audit R3 Titel 6).
    const gemischt = !added && s.albums.some((a) => a.append);
    fertig.title = ok
      ? added || gemischt ? 'Die neuen Titel sind auf der SD-Karte' : folders.length === 1 ? `„${titleOf(folders[0])}“ ist auf der SD-Karte` : `${folders.length} Alben sind auf der SD-Karte`
      : r.cancelled ? 'Übertragung abgebrochen' : 'Die Übertragung hat nicht ganz geklappt';
    fertig.icon_name = ok ? 'emblem-ok-symbolic' : r.cancelled ? 'dialog-information-symbolic' : 'dialog-warning-symbolic';
    const episoden = !s.forFolder ? (r.episodes ?? []).filter((n) => added || s.packed?.some((p) => p.folder === n)) : [];
    const zeilen: string[] = [];
    if (ok && episoden.length) zeilen.push(`Jede neue Folge braucht eine eigene Karte: ${episoden.length === 1 ? `Ordner ${nr2(episoden[0])}` : episoden.map(nr2).join(', ')}.`);
    else if (ok && added) zeilen.push(`Karten für ${folders.length > 1 ? 'diese Ordner' : 'diesen Ordner'} spielen die neuen Titel mit.`);
    if (!ok) zeilen.push(...resultNotes(r));
    // Namensliste nicht lesbar: die Titel sind drauf, Name und Interpret nicht (Audit R2 Titel 2).
    // Steht es schon je Ordner in den Hinweisen des Kerns (kind 'names'), nicht noch einmal (Audit R3 Titel 3).
    if (k?.unreadable?.includes(CATALOG_FILE) && folders.length && !(r.notes ?? []).some((n) => n.kind === 'names')) zeilen.push('Name und Interpret nicht gespeichert: Namen auf der SD-Karte nicht lesbar.');
    if (r.skipped.length) zeilen.push(`Nicht lesbar: ${r.skipped.slice(0, 5).map((x) => `${x.name} (${x.reason})`).join(', ')}${r.skipped.length > 5 ? ` und ${r.skipped.length - 5} weitere` : ''}`);
    // Nur Ordner, die schon vorher da waren: dass ein frisch geschriebener Ordner nachsortiert wurde, ist kein Zustand,
    // den man wissen muss (Audit R1 Eltern 8; 0.7.4 zeigt es bei Paketen auch nicht).
    const umsortiert = r.reordered.filter((n) => !folders.includes(n) && !frisch.has(n) && n !== r.partial?.folder);
    if (umsortiert.length) zeilen.push(`Reihenfolge in ${foldersWords(umsortiert)} korrigiert.`);
    const un = unorderedNote(r);
    if (un) zeilen.push(un.text);
    for (const n of doneNotes(r)) zeilen.push(n.text);
    if (stelleMeldung) zeilen.push(stelleMeldung.text);
    fertigText.label = [...new Set(zeilen.filter(Boolean))].join('\n\n');
    fertigText.visible = !!fertigText.label;
    neueOrdner = r.cancelled && !folders.length ? [] : [...folders, ...(r.partial && !folders.includes(r.partial.folder) ? [r.partial.folder] : [])];
    const hatRest = !!r.rest.length;
    rest.visible = hatRest;
    // Die nächsten Schritte: beim Anhängen der Ordner, sonst Karte und Sticker (wie DoneStep in 0.7.4).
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
    session.value; card.value; shopAnswers.value; stelle.value; voice.value; settings.value; systemSoundsPending.value;
    if (!geplant) geplant = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { geplant = 0; zeige(); return false; });
  });
  if (settings.peek().announceTitles) void lookForVoice();
  beimWeg(dlg, () => { f.stoppe?.(); aus(); stopDrop?.(); if (geplant) GLib.source_remove(geplant); geplant = 0; suchenStoppen(); hoerAufraeumen(); if (f.dialog === dlg) f.dialog = null; });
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
  const b = new Gtk.MenuButton({ icon_name: 'view-more-symbolic', menu_model: menue, valign: Gtk.Align.CENTER, css_classes: ['flat'], tooltip_text: 'Mehr' });
  b.insert_action_group('z', gruppe);
  return b;
}

function baueAnsicht(seite: Adw.PreferencesPage, sess, fehler, hinweise, ansagen: boolean, f: Fenster, angebot?) {
  for (const g of seite._gruppen ?? []) seite.remove(g);
  seite._gruppen = [];
  const neu = (gr) => { if (gr) { seite.add(gr); seite._gruppen.push(gr); } return gr; };
  const k = card.value;
  const alben: ImportAlbum[] = sess.albums;
  const ids = new Map();

  // Neue Karte ohne Systemansagen: die Box bliebe stumm (SoundsMissing in 0.7.4, L18).
  if (ansagen) {
    const r = new Adw.ActionRow({ title: 'Systemansagen fehlen auf der SD-Karte', title_lines: 0 });
    r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] }));
    const b = new Gtk.Button({ label: 'Ansagen aufspielen …', valign: Gtk.Align.CENTER });
    b.connect('clicked', () => ansagenDialog(f));
    r.add_suffix(b);
    neu(new Adw.PreferencesGroup()).add(r);
  }
  // Eine Reihe in einem Ordner (wie PackOffer.tsx in 0.7.4).
  const planer = !sess.forFolder && alben.length > 0 && (settings.value.episodePlanner || alben.some((a) => !a.append && !a.target));
  // Kein Ordner mehr frei: eine Reihe auf der Karte packen, dann bekommen die Alben die frei gewordenen Nummern (PackOffer.tsx).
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
  // „Mehr als 99 Hörspiele“: eingeschaltet, oder sobald kein Ordner mehr frei ist (B11/L16).
  if (planer) neu(folgenGruppe(f));
  if (fehler.length) {
    const g = neu(new Adw.PreferencesGroup({ title: 'Erst klären' }));
    for (const p of fehler) {
      const r = new Adw.ActionRow({ title: p.text, subtitle: alben.find((a) => a.id === p.album)?.title ?? '', title_lines: 0, use_markup: false });
      r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['error'] }));
      g.add(r);
    }
  }
  const arten = CONTENT_KINDS;
  const einzeln = alben.length === 1;
  for (const a of alben) {
    const n = trackCountOf(a);
    const g = neu(new Adw.PreferencesGroup({ title: GLib.markup_escape_text(shownTitle(a), -1), description: [`${n.exact ? '' : 'etwa '}${plural(n.count, 'Titel', 'Titel')}`, dauer(a.durationSec), formatBytes(albumBytesOf(a, settings.value.bitrateKbps))].filter(Boolean).join(' · ') }));
    ids.set(a.id, g);
    const weg = new Gtk.Button({ icon_name: 'user-trash-symbolic', css_classes: ['flat'], tooltip_text: 'Weglassen', valign: Gtk.Align.CENTER, visible: !a.append || !sess.forFolder || alben.length > 1 });
    weg.connect('clicked', () => removeAlbum(a.id));
    g.set_header_suffix(weg);

    // Cover: was in den Dateien steckt, suchen, eigenes, oder ohne (L8).
    const vorhanden = a.append ? f.coverTextur?.({ number: a.target, entry: k?.catalog?.folders[folderName(a.target)] }) : null;
    const tex = vorhanden ?? textur(a.cover?.data);
    const bild = new Adw.ActionRow({ title: 'Cover', subtitle: vorhanden ? 'Vom Ordner' : a.cover ? (a.coverFrom ? `Von ${a.coverFrom.source}` : 'Aus den Dateien') : 'Noch kein Cover', use_markup: false });
    bild.add_prefix(tex ? f.festesBild({ paintable: tex, css_classes: ['card'] }, 56, 56) : new Gtk.Image({ icon_name: 'image-x-generic-symbolic', pixel_size: 32, width_request: 56, height_request: 56, css_classes: ['dim-label'] }));
    if (!vorhanden) {
      const suche = new Gtk.Button({ label: 'Cover suchen …', valign: Gtk.Align.CENTER });
      suche.connect('clicked', () => coverSuchen(f, a));
      bild.add_suffix(suche);
      if (a.cover) bild.add_suffix(zeilenMenue([['Ohne Cover', () => setCoverFor(a.id, undefined)]]));
    }
    g.add(bild);

    const folge = a.append && !sess.forFolder && (settings.value.episodePlanner || !!sess.packed?.some((p) => p.folder === a.target));
    if (!a.append || folge) {
      const titel = new Adw.EntryRow({ title: folge ? 'Name der Folge' : 'Name', text: a.title, show_apply_button: true });
      uebernehmen(titel, (t) => updateAlbum(a.id, { title: t.trim() || a.title }));
      g.add(titel);
    }
    if (!a.append) {
      const wer = new Adw.EntryRow({ title: 'Von (Interpret, Autor)', text: a.artist ?? '', show_apply_button: true });
      uebernehmen(wer, (t) => updateAlbum(a.id, { artist: t.trim() || undefined }));
      g.add(wer);
      const art = new Adw.ComboRow({ title: 'Art', model: Gtk.StringList.new(arten.map((x) => x.label)) });
      art.selected = Math.max(0, arten.findIndex((x) => x.id === a.kind));
      art.connect('notify::selected', () => updateAlbum(a.id, { kind: arten[art.selected].id }));
      g.add(art);
    }
    // Zielordner: neuer Ordner, an einen vorhandenen anhängen, andere freie Nummer (TargetSelect in 0.7.4, B4/L3).
    if (!sess.forFolder && !a.resume) g.add(zielZeile(a, sess));
    // Stelle beim Anhängen an einen Ordner mit Titeln (PlaceQuestion in 0.7.4).
    const da = a.append ? k?.scan?.folders.find((x) => x.number === a.target) : undefined;
    if (da?.tracks.length && einzeln && !a.resume && !folge) g.add(stelleZeile(a, da));
    // Zusatzfunktion „Titelansagen“: der Haken „Titel ansagen“ (AnnounceChoice in 0.7.4).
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
    // Lange Dateien teilen (wie SplitBox in AddPage.tsx, 0.7.4).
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
      teil.connect('notify::selected', () => updateAlbum(a.id, { split: wege[teil.selected][0] }));
      g.add(teil);
      if (a.split === 'pauses') {
        const MIN = [3, 5, 8, 10, 15, 20, 30];
        const m = new Adw.ComboRow({ title: 'Teile etwa', model: Gtk.StringList.new(MIN.map((x) => `${x} Minuten`)) });
        m.selected = Math.max(0, MIN.indexOf(a.splitMinutes));
        m.connect('notify::selected', () => updateAlbum(a.id, { splitMinutes: MIN[m.selected] }));
        g.add(m);
      }
    }
    // Ganzes Album in einer Datei: Cue-Datei, Titelliste im Netz, Schnitte ansehen und verschieben (AlbumCut.tsx, B17/L17).
    for (const z of schnittZeilen(f, a)) g.add(z);
    if (willNamen(a)) g.add(namenZeile(f, a));
    // Hinweise je Album (doppelt, Lücken, sehr kurze Titel), wie die gelben Kästen in 0.7.4.
    for (const p of hinweise.filter((x) => x.album === a.id)) {
      const r = new Adw.ActionRow({ title: p.text, title_lines: 0, use_markup: false });
      r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] }));
      // Gleiches Album schon auf der Karte: auch gleich dort anhängen, ohne den Ordner in „Kommt in“ zu suchen (Audit R2 Titel 8).
      const dort = /ist schon in Ordner (\d+) auf der Karte/.exec(p.text);
      const dortNr = dort ? Number(dort[1]) : 0;
      if (!p.inside && dortNr && card.value?.scan?.folders.some((x) => x.number === dortNr)) {
        const b = new Gtk.Button({ label: `An Ordner ${nr2(dortNr)} anhängen`, valign: Gtk.Align.CENTER });
        b.connect('clicked', () => { stelle.value = null; updateAlbum(a.id, { target: dortNr, append: true }); });
        r.add_suffix(b);
      }
      if (!p.inside) { const b = new Gtk.Button({ label: 'Weglassen', valign: Gtk.Align.CENTER }); b.connect('clicked', () => removeAlbum(a.id)); r.add_suffix(b); }
      g.add(r);
    }
    // Die Titel: anhören, umbenennen, verschieben, zuschneiden, weglassen, bevor sie auf die Karte kommen (wie 0.7.4).
    const liste = new Adw.ExpanderRow({ title: 'Titel', subtitle: GLib.markup_escape_text(a.tracks.slice(0, 3).map((t) => t.title).join(', ') + (a.tracks.length > 3 ? ' …' : ''), -1), expanded: seite._offen ? seite._offen.has(a.id) : einzeln });
    liste.connect('notify::expanded', () => { seite._offen ??= new Set(); liste.expanded ? seite._offen.add(a.id) : seite._offen.delete(a.id); });
    if (settings.value.joinTracks && a.tracks.length > 1 && !a.unchanged && !a.resume) {
      const zf = new Gtk.Button({ label: 'Zusammenfügen …', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
      zf.connect('clicked', () => zusammenfuegen(f, a));
      liste.add_suffix(zf);
    }
    const anzahl = a.tracks.length;
    const st = stelle.value?.folder === a.target && einzeln ? stelle.value.at : null;
    const start = st !== null ? st + 1 : da ? Math.max(0, ...da.tracks.map((t) => t.number)) + 1 : 1;
    const geteilt = a.split !== 'none' && a.tracks.some(isCuttable);
    a.tracks.slice(0, 250).forEach((t, i) => {
      const z = new Adw.EntryRow({ title: `${geteilt ? '' : `${String(start + i).padStart(3, '0')} · `}${formatDuration(t.info?.durationSec) || '–'}${t.trimmed ? ' · zugeschnitten' : ''}${isPlayableAsIs(t) ? '' : ' · wird MP3'}${t.titleAuto ? ' · automatisch erkannt' : ''}`, text: t.title, show_apply_button: true, tooltip_text: t.source.relativePath ?? t.source.name });
      uebernehmen(z, (txt) => { const neu2 = txt.trim(); if (neu2 && neu2 !== t.title) updateTracks(a.id, (ts) => ts.map((x) => (x.source === t.source ? { ...x, title: neu2, titleAuto: undefined } : x))); });
      z.add_prefix(hoerKnopf(f, t.source));
      const schiebe = (d) => updateTracks(a.id, (ts) => { const n2 = [...ts], j = n2.findIndex((x) => x.source === t.source); if (j < 0 || j + d < 0 || j + d >= n2.length) return ts; [n2[j], n2[j + d]] = [n2[j + d], n2[j]]; return n2; });
      z.add_suffix(zeilenMenue([
        ...(anzahl > 1 ? [['Nach oben', () => schiebe(-1), i > 0], ['Nach unten', () => schiebe(1), i < anzahl - 1], null] : []),
        ['Zuschneiden …', () => void zuschneiden(f, a, t)],
        ...(t.trimmed ? [['Schnitt zurücknehmen', () => untrimTrack(a.id, t.source)]] : []),
        null,
        ['Weglassen', () => updateTracks(a.id, (ts) => ts.filter((x) => x.source !== t.source))],
      ]));
      liste.add_row(z);
    });
    if (a.tracks.length > 250) liste.add_row(new Adw.ActionRow({ title: `… und ${a.tracks.length - 250} weitere` }));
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

/** „Kommt in“: der nächste neue Ordner zuerst, dann vorhandene Ordner mit Namen, andere freie Nummern zuletzt. */
function zielZeile(a: ImportAlbum, sess) {
  const k = card.value, scan = k.scan;
  const used = new Set(sess.albums.filter((x) => x.id !== a.id && !x.append).map((x) => x.target));
  const waiting = waitingFolders(scan);
  const free = freeFolderNumbers(scan).filter((n) => (!used.has(n) && !waiting.has(n)) || n === a.target);
  const fresh = !a.append && a.target ? a.target : (free[0] ?? 0);
  const titleOf = (n: number) => k.catalog?.folders[folderName(n)]?.title ?? `Ordner ${nr2(n)}`;
  const wahl: { label: string; target: number; append: boolean }[] = [];
  if (!a.target) wahl.push({ label: 'Kein Ordner frei', target: 0, append: false });
  if (fresh) wahl.push({ label: `Neuer Ordner ${nr2(fresh)}`, target: fresh, append: false });
  // Hinten an einen Ordner, den ein Album davor in derselben Übertragung anlegt (Folgen).
  if (a.append && !scan.folders.some((x) => x.number === a.target)) wahl.push({ label: `Ordner ${nr2(a.target)} (neu)`, target: a.target, append: true });
  for (const x of scan.folders) if (!waiting.has(x.number) || (a.append && a.target === x.number)) wahl.push({ label: `Anhängen an ${x.name} · ${kurz(titleOf(x.number), 44)}`, target: x.number, append: true });
  for (const n of free) if (n !== fresh) wahl.push({ label: `Neuer Ordner ${nr2(n)}`, target: n, append: false });
  const r = new Adw.ComboRow({ title: 'Kommt in', use_subtitle: true, model: Gtk.StringList.new(wahl.map((w) => w.label)), expression: Gtk.PropertyExpression.new(Gtk.StringObject.$gtype, null, 'string'), enable_search: wahl.length > 12 });
  breiteListe(r);
  r.selected = Math.max(0, wahl.findIndex((w) => w.target === a.target && w.append === a.append));
  r.connect('notify::selected', () => {
    const w = wahl[r.selected];
    if (w && (w.target !== a.target || w.append !== a.append)) { stelle.value = null; updateAlbum(a.id, { target: w.target, append: w.append }); }
  });
  return r;
}

/** Aufgeklappte Liste breit genug für Ordnernamen und Titel (die Vorgabe kürzt nach etwa 20 Zeichen). */
function breiteListe(r: Adw.ComboRow) {
  const fab = new Gtk.SignalListItemFactory();
  const gebunden = new Set<any>();
  const haken = (item) => { item.get_child()._haken.opacity = item.position === r.selected ? 1 : 0; };
  fab.connect('setup', (_f, item) => {
    const box = new Gtk.Box({ spacing: 6 });
    const l = new Gtk.Label({ xalign: 0, max_width_chars: 52, ellipsize: 3, hexpand: true });
    const h = new Gtk.Image({ icon_name: 'object-select-symbolic', opacity: 0 });
    box.append(l); box.append(h); box._label = l; box._haken = h;
    item.set_child(box);
  });
  fab.connect('bind', (_f, item) => { const l = item.get_child()._label; l.label = item.get_item().string; l.tooltip_text = l.label; gebunden.add(item); haken(item); });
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
