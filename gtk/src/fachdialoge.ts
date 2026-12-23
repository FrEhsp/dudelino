// Die Dialoge aus dem Menü eines Fachs, wie in 0.7.4: Cover (CoverDialog/CoverSearch), Nummer ändern oder
// tauschen (RenumberDialog), Lautstärke und Kleiner machen (SoundDialog), Titelansagen (AnnounceDialog),
// Titel-Infos (TagsDialog), Zuschneiden (TrimDialog) und Aufnehmen (RecordDialog).
// Die Arbeit machen dieselben Teile wie in 0.7.4, hier ist nur die Oberfläche neu.
// @ts-nocheck
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import GdkPixbuf from 'gi://GdkPixbuf';
import { effect } from '@preact/signals';
import { stopAutoCovers } from '../../src/features/covers/autoCovers';
import { card, plat, platform, rescan, runRepair, settings, updateCatalog, renumberCover, swapCover, selection } from '../../src/app/state';
import { setCoversAnywhere } from '../../src/app/waiting';
import { writeGuard } from '../../src/app/writeguard';
import { formatBytes, formatDuration, plural } from '../../src/app/format';
import { normalizeCover } from '../../src/ui/image';
import { ARASAAC_LICENSE_URL, PICTOGRAM_CREDIT, PICTOGRAM_NET_ERROR, PictogramError } from '../../src/core/stickers/arasaac';
import { pictogramCover } from '../../src/features/stickers/pictogramCover';
import { findPictograms } from '../../src/features/stickers/pictograms';
import { readTrackInfo } from '../../src/core/library/tags';
import { searchCovers, downloadCoverImage, keepShownOrder, albumLength } from '../../src/core/stickers/coversearch';
import { isAbortError } from '../../src/core/stickers/image';
import { routedFetch } from '../../src/core/covers/route';
import { LinkError, linkIn, pictureFromLink } from '../../src/core/covers/fromLink';
import { searchVideoPictures, VIDEO_SOURCE } from '../../src/core/covers/videoThumbs';
import { cleanLevelOffset, folderFingerprint, moveExtraCards, rangeCardsTouching } from '../../src/core/tonuino/catalog';
import { checkRenumbered, checkSwapped, planFix, planReorder, planRenumberFolder, planSwapFolders, renumberTargets, swapTargets } from '../../src/core/tonuino/repair';
import { folderName, isOutOfOrder } from '../../src/core/tonuino/sd';
import { afterRewrite, messageOf, noRoomFor } from '../../src/features/box/trackEdit';
import { modeByCode } from '../../src/core/tonuino/modes';
import { holen } from './netz';
import { schnittFlaeche, wellenDaten } from './wellenschnitt';
import { isMp3, readFolderTags, writeTagChanges, failedFileLine } from '../../src/features/box/tagWrite';
import { emptyEntry } from '../../src/features/box/shownRows';
import { LEVEL_CHOICES, LEVEL_OFFSET_MAX_DB, LEVEL_OFFSET_MIN_DB, formatOffset, levelChoiceOf, levelNote, levelOffsetOf } from '../../src/features/box/levelOffset';
import { announceTargets, lookForVoice, voice, voiceLabel } from '../../src/features/box/voice';
import { isAccessLost, isWriteDenied } from '../../src/features/box/writeDenied';
import { extraSelection } from '../../src/features/cards/items';
import { noteWrittenTags } from '../../src/features/cards/trackTitles';
import { buildFolderSearch, chosenCandidate, dropCandidate, inPool, needsLook, newRows, pickCandidate, rowsToSave, runBulkSearch, SEARCH_CONCURRENCY, searchProgress, setChecked, UnreachableError, withResult, withStatus } from '../../src/core/stickers/bulkcover';
import { coverlessOnCard } from '../../src/features/stickers/coverless';
import { searchOptionsFor } from '../../src/core/covers/autofind';
import { changedFiles, draftProblem, folderNamesAfter, noteRetagged, setFolderField, setTrackField, settled, suggestTags, withLookup } from '../../src/core/library/tagedit';
import { lookupAlbumTracks } from '../../src/core/library/tracklookup';
import { lookupFailureMessage } from '../../src/core/stickers/bulkcover';
import { tidyName } from '../../src/core/library/tidy';
import { fixOrder, removeTwins } from '../../src/features/add/session';
import { takeRecording } from '../../src/features/add/recordingImport';
import { MAX_RECORDING_SEC, recordingFileName } from '../../src/core/audio/recording';
import { hinzufuegen } from './hinzufuegen';

const AUTO = 'automatisch erkannt';
const SCHREIBT = 'SD-Karte bis zum Ende stecken lassen.';
const db = (x: number) => `${Math.abs(x).toLocaleString('de-DE', { maximumFractionDigits: 1 })} dB`;
const kurz = (t: string) => (t.length > 36 ? `${t.slice(0, 34).trimEnd()} …` : t);
const namen = (rows, files: string[]) => { const t = files.map((f) => `„${rows.find((r) => r.file === f)?.title ?? f}“`); return `${t.slice(0, 3).join(', ')}${t.length > 3 ? ' und weitere' : ''}`; };

// ---------- Bausteine ----------

/** Ein Dialog mit Kopfleiste, Seite, Hinweis oben und Knöpfen unten. Während `beschaeftigt` lässt er sich nicht schließen. */
function dialog(fe, titel: string, breite = 520, hoehe?: number) {
  // Mindestgröße: nötig für Breakpoints, sonst warnt Adwaita bei jedem Größenwechsel.
  const d = new Adw.Dialog({ title: titel, content_width: breite, width_request: 360, height_request: 300, ...(hoehe ? { content_height: hoehe } : {}) });
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const banner = new Adw.Banner({ revealed: false });
  tv.add_top_bar(banner);
  const seite = new Adw.PreferencesPage();
  // Meldungen im Dialog selbst: ein Toast im Hauptfenster läge unter dem Dialog (Audit R1, Eltern 2);
  // nur über dem Inhalt, nicht über den Knöpfen unten (Audit R2, Cover 9).
  const toasts = new Adw.ToastOverlay({ child: seite });
  tv.set_content(toasts);
  (d as any)._toast = toasts; // auch Meldungen des Fensters (fe.meldung) landen hier
  const fuss = new Gtk.Box({ spacing: 8, halign: Gtk.Align.END, margin_start: 18, margin_end: 18, margin_top: 8, margin_bottom: 14 });
  tv.add_bottom_bar(fuss);
  d.set_child(tv);
  let halt: (() => void) | null = null;
  d.connect('close-attempt', () => halt?.());
  const weg: string[] = []; // Probe- und Aufnahmedateien in /tmp: beim Schließen löschen (Audit 2, 6)
  d.connect('closed', () => { for (const p of weg) GLib.unlink(p); });
  const k = {
    temp(p: string) { weg.push(p); return p; },
    d, seite, fuss,
    gruppe(opts = {}) { const g = new Adw.PreferencesGroup(opts); seite.add(g); return g; },
    knopf(label: string, haupt = false, fn?: () => void) { const b = new Gtk.Button({ label, css_classes: haupt ? ['suggested-action'] : [] }); if (fn) b.connect('clicked', fn); fuss.append(b); return b; },
    problem(t: string | null) { banner.title = t ?? ''; banner.revealed = !!t; },
    /** Kurze Meldung im Dialog. */
    meldung(t: string) { toasts.add_toast(new Adw.Toast({ title: GLib.markup_escape_text(t, -1), timeout: 5 })); },
    /** Beschäftigt: Schließen hält an (oder geht nicht). */
    beschaeftigt(an: boolean, anhalten?: () => void) { d.can_close = !an; halt = an ? (anhalten ?? null) : null; },
    zeige() { d.present(fe.win); return k; },
    zu() { d.can_close = true; d.close(); },
  };
  return k;
}
/** Text als Zeile in einer Gruppe (umbrechend, ohne Markup). */
function text(g, t: string, art?: 'warning' | 'success' | 'dim') {
  const l = new Gtk.Label({ label: t, wrap: true, xalign: 0, css_classes: art === 'dim' ? ['dim-label', 'caption'] : art ? [art] : [], margin_top: 4, margin_bottom: 4 });
  g.add(l);
  return l;
}
function fortschritt(g) {
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, visible: false });
  const l = new Gtk.Label({ wrap: true, xalign: 0, css_classes: ['caption'] });
  const p = new Gtk.ProgressBar();
  box.append(l); box.append(p);
  g.add(box);
  return { zeige(t: string, anteil: number) { box.visible = true; l.label = t; p.fraction = Math.max(0, Math.min(1, anteil)); }, weg() { box.visible = false; } };
}
/** Ein Feld zum Umbenennen: Zeiger steht im Feld, Enter speichert, breit genug für lange Namen (Audit 0.4.5, A7). Liefert den Text oder null. */
export function textDialog(fe, o: { titel: string; feld: string; text?: string; knopf: string }): Promise<string | null> {
  return new Promise((fertig) => {
    const k = dialog(fe, o.titel, 520);
    const e = new Adw.EntryRow({ title: o.feld, text: o.text ?? '' });
    k.gruppe().add(e);
    let ergebnis: string | null = null;
    const ok = () => { ergebnis = e.text.trim(); k.zu(); };
    k.knopf('Abbrechen', false, () => k.zu());
    k.knopf(o.knopf, true, ok);
    e.connect('entry-activated', ok);
    k.d.connect('closed', () => fertig(ergebnis));
    k.d.focus_widget = e;
    // Zeiger ans Ende statt alles markiert: sonst löscht der erste Tastendruck den ganzen Namen.
    // GTK markiert beim Fokussieren alles; darum danach im Leerlauf die Markierung aufheben (nur beim Öffnen).
    const fokus = new Gtk.EventControllerFocus();
    const bis = Date.now() + 1500;
    fokus.connect('enter', () => {
      if (Date.now() > bis) return;
      GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { e.select_region(-1, -1); e.set_position(-1); return false; });
    });
    e.add_controller(fokus);
    k.zeige();
    e.grab_focus();
  });
}
const textur = (bytes: Uint8Array) => { try { return Gdk.Texture.new_from_bytes(new GLib.Bytes(bytes)); } catch { return null; } };
const leeren = (g, zeilen: any[]) => { for (const z of zeilen.splice(0)) g.remove(z); };
const verpackt = () => card.value?.volume.access === 'snapshot';

/** fetch für Coversuche und Bilder: über den Dienst mit dem User-Agent der App (wie coverFetch in CoverSearch.tsx). */
let routed;
export function coverFetch(url: string, init?: RequestInit) {
  const p = plat();
  routed ??= routedFetch({ native: p.coverNet ? (u, i) => p.coverNet.fetch(u, i) : undefined, web: (u, i) => p.fetch(u, i) });
  return routed(url, init);
}
const QUELLE = { itunes: 'iTunes', deezer: 'Deezer', musicbrainz: 'MusicBrainz' };
const piktoHolen = (url: string, init?: RequestInit) => plat().fetch(url, init);
/** Die ersten Wörter eines Titels, wie man ein Piktogramm sucht (pictogramQuery in PictogramCoverSearch.tsx). */
const pictogramQuery = (title: string) => title.replace(/\b(?:Folge|Teil|Nr\.?)\s*\d+\b/gi, ' ').replace(/[^\p{L}\p{N}\s-]+/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 3).join(' ');

// ---------- Cover ----------

/** Ein Vorschaubild als Cover: nur die schwarzen Ränder weg, das Bild bleibt ganz (sonst fehlt Schrift am Rand). */
function vorschauOhneRand(bytes: Uint8Array): Uint8Array {
  const ld = GdkPixbuf.PixbufLoader.new();
  ld.write_bytes(new GLib.Bytes(bytes)); ld.close();
  const pb = ld.get_pixbuf();
  const w = pb.get_width(), h = pb.get_height(), n = pb.get_n_channels(), rs = pb.get_rowstride(), px = pb.get_pixels();
  const hell = (x: number, y: number) => { const i = y * rs + x * n; return px[i] + px[i + 1] + px[i + 2] > 60; };
  const zeile = (y: number) => { let c = 0; for (let x = 0; x < w; x += 4) if (hell(x, y)) c++; return c > w / 200; };
  const spalte = (x: number) => { let c = 0; for (let y = 0; y < h; y += 4) if (hell(x, y)) c++; return c > h / 200; };
  let oben = 0, unten = h - 1, links = 0, rechts = w - 1;
  while (oben < unten && !zeile(oben)) oben++;
  while (unten > oben && !zeile(unten)) unten--;
  while (links < rechts && !spalte(links)) links++;
  while (rechts > links && !spalte(rechts)) rechts--;
  const bw = rechts - links + 1, bh = unten - oben + 1;
  if (bw < 32 || bh < 32) return bytes;
  if (bw === w && bh === h) return bytes;
  const teil = pb.new_subpixbuf(links, oben, bw, bh);
  const [, buf] = teil.save_to_bufferv('jpeg', ['quality'], ['92']);
  return buf;
}

/** fuer: ohne Ordner (Sticker ohne SD-Karte) – das gewählte Bild geht an fuer statt auf die SD-Karte. */
export function coverDialog(fe, nr: number, query: string, fuer?: (bild: { data: Uint8Array; mimeType: string; source?: string }, titel: string, info?: { artist?: string; length?: { tracks: number; durationSec?: number; story: boolean } }) => void) {
  // „Diverse Interpreten“ & Co. verderben die Suche (Audit 2, 4.9).
  query = query.replace(/\b(Diverse|Verschiedene) Interpreten\b|\bVarious Artists\b|\bV\.?A\.?\b/gi, '').replace(/\s+/g, ' ').trim();
  const c = card.value;
  // Mit dem Cover auch Name und Interpret übernehmen (Frank 13.11.): an, wenn das Fach noch keine hat.
  const eintrag = fuer ? undefined : c?.catalog?.folders[folderName(nr)];
  // „Ordner 03“ ist nur der Platzhalter für einen Ordner ohne Namen: nicht danach suchen, nie als Name nehmen (Audit R2, Cover 5).
  const platzhalter = (t) => /^Ordner \d+$/i.test(String(t ?? '').trim());
  const namenlos = !fuer && (!eintrag?.title?.trim() || platzhalter(eintrag.title));
  if (namenlos) query = query.replace(/^Ordner \d+\b/i, '').trim();
  if (platzhalter(query)) query = '';
  // Ein Name für beide Cover-Dialoge (Audit R1, Texte T7).
  const k = dialog(fe, 'Cover suchen', 640, 680);
  let kandidat = null, wievielte = 0, gewaehlterTitel = '', gewaehlterTreffer = null, offen = true;
  /** Ein Bild, das kein Treffer der Cover-Suche ist: dessen Titel und Interpret gelten nicht mehr (Audit R1, Stabil 3). */
  const trefferVergessen = () => { gewaehlterTreffer = null; gewaehlterTitel = ''; infoZeile.visible = false; };
  /** Ein neues Bild wird geholt: das vorige gilt nicht mehr, „Übernehmen“ erst, wenn das neue da ist (Audit R3, Cover 1),
   *  und ein noch ladender Treffer überschreibt es danach nicht (Cover 5). */
  const neuesBild = () => { laden?.abort(); laden = null; wievielte++; kandidat = null; ok.sensitive = false; quelle.label = ''; };
  /** Laden ging schief: wieder das Cover von vorher zeigen, nicht das zuletzt gewählte. */
  const zurueck = () => { if (jetzt) bild.paintable = jetzt; vorschau.visible_child_name = jetzt ? 'bild' : 'leer'; quelle.label = ''; };
  const jetzt = fuer ? undefined : fe.coverTextur?.({ number: nr, entry: c?.catalog?.folders[folderName(nr)] });

  // Vorschau oben
  const vg = k.gruppe();
  const vb = new Gtk.Box({ spacing: 14 });
  const vorschau = new Gtk.Stack({ width_request: 120, height_request: 120 });
  const bild = fe.festesBild({ css_classes: ['card'] }, 120, 120);
  if (jetzt) bild.paintable = jetzt;
  const leer = new Gtk.Label({ label: fuer ? 'Noch nichts gewählt' : 'Noch kein Cover', css_classes: ['dim-label', 'card'], width_request: 120, height_request: 120 });
  const dreh = new Gtk.Spinner({ spinning: true, width_request: 32, height_request: 32, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER });
  vorschau.add_named(bild, 'bild'); vorschau.add_named(leer, 'leer'); vorschau.add_named(dreh, 'dreh');
  vorschau.visible_child_name = jetzt ? 'bild' : 'leer';
  vb.append(vorschau);
  const quelle = new Gtk.Label({ label: '', xalign: 0, wrap: true, css_classes: ['dim-label'], valign: Gtk.Align.CENTER, hexpand: true });
  vb.append(quelle);
  vg.add(vb);
  // Gleich unter der Vorschau, nicht unter der Trefferliste (Audit R2, Cover 6); ohne Treffer keine leere Gruppe (Cover 11).
  const sauber = (t) => String(t ?? '').replace(/\s+-\s+(Single|EP)$/i, '').trim();
  const infoZeile = new Adw.SwitchRow({ title: 'Name und Interpret übernehmen', visible: false, use_markup: false });
  if (!fuer) { const ig = k.gruppe(); ig.add(infoZeile); infoZeile.bind_property('visible', ig, 'visible', 2 /* SYNC_CREATE */); }

  const nimm = async (input, mime: string, source: string, kind = 'cd') => {
    const meins = ++wievielte;
    vorschau.visible_child_name = 'dreh';
    try {
      const img = await normalizeCover(input, mime);
      if (meins !== wievielte) return;
      const hoch = kind === 'cassette' && img.width < img.height * 0.85 ? 'portrait' : undefined;
      kandidat = { data: img.data, mimeType: img.mimeType, source, orientation: hoch };
      bild.paintable = textur(img.data);
      vorschau.visible_child_name = 'bild';
      quelle.label = `Quelle: ${source}${hoch ? '\nSticker hochkant' : ''}`;
      ok.sensitive = true;
    } catch (e) {
      if (meins === wievielte) { if (kandidat) vorschau.visible_child_name = 'bild'; else zurueck(); k.problem(`Das Bild passt nicht: ${messageOf(e)}`); }
    }
  };

  // Drei Wege als Umschalter
  // Jede Seite so hoch wie ihr Inhalt: sonst ist „Eigenes“ so hoch wie die Trefferliste und der Knopf rutscht nach unten (Audit R3, Cover 4/7).
  const stack = new Adw.ViewStack({ vhomogeneous: false });
  const sw = new Adw.ViewSwitcher({ stack, policy: Adw.ViewSwitcherPolicy.WIDE, halign: Gtk.Align.CENTER });
  const sg = k.gruppe(); sg.add(sw);

  // a) Im Internet suchen
  const such = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, margin_top: 12 });
  // Suchfeld mit Knopf: Enter sucht auch (Frank 11-10: „nicht direkt nach neuem Cover suchen“).
  // Schmal (Handy): Suchfeld in eigener Zeile, Art und „Suchen“ darunter (Audit R1, Layout 5).
  const sl = new Gtk.Box({ spacing: 8 });
  const feld = new Gtk.SearchEntry({ text: query, placeholder_text: 'Titel oder Interpret', hexpand: true });
  const art = new Gtk.DropDown({ model: Gtk.StringList.new(['CD-Cover', 'Piktogramm']) /* Kassetten-Cover raus (Frank 14.11.: „bringt nie was Ordentliches“, MusicBrainz kennt kaum Kassetten) */, tooltip_text: 'Art', hexpand: false });
  const los = new Gtk.Button({ label: 'Suchen' });
  const losSucht = new Gtk.Box({ spacing: 6, halign: Gtk.Align.CENTER });
  losSucht.append(new Gtk.Spinner({ spinning: true })); losSucht.append(new Gtk.Label({ label: 'Sucht …' }));
  let suchAnzeige = (_an: boolean, _treffer = false) => {};
  const slRest = new Gtk.Box({ spacing: 8, halign: Gtk.Align.END });
  slRest.append(art); slRest.append(los);
  sl.append(feld); sl.append(slRest);
  such.append(sl);
  const schmal = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 500sp') });
  schmal.add_setter(sl, 'orientation', Gtk.Orientation.VERTICAL);
  k.d.add_breakpoint(schmal);
  // Esc im Suchfeld: erst den Text leeren, dann den Dialog schließen (Audit R1, Texte K2).
  feld.connect('stop-search', () => { if (feld.text) feld.text = ''; else k.zu(); });
  const status = new Gtk.Label({ wrap: true, xalign: 0, css_classes: ['dim-label'], visible: false });
  such.append(status);
  // Leere Fläche mit Symbol statt einer Textzeile (Audit 0.4.5, D3).
  const leerSeite = new Adw.StatusPage({ icon_name: 'system-search-symbolic', css_classes: ['compact'] });
  such.append(leerSeite);
  // Dass gesucht wird, sieht man (Frank 14.11.: „ich denk immer, das geht nicht“): Spinner in der Fläche,
  // im Knopf und über den ersten Treffern, solange noch mehr kommen.
  const suchDreh = new Gtk.Spinner({ width_request: 32, height_request: 32, halign: Gtk.Align.CENTER, visible: false });
  leerSeite.child = suchDreh;
  const weiter = new Gtk.Box({ spacing: 8, visible: false });
  const weiterDreh = new Gtk.Spinner();
  weiter.append(weiterDreh); weiter.append(new Gtk.Label({ label: 'Sucht weiter …', css_classes: ['dim-label'] }));
  such.append(weiter);
  const treffer = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, min_children_per_line: 2, max_children_per_line: 5, column_spacing: 8, row_spacing: 8, homogeneous: true });
  such.append(treffer);
  // YouTube-Treffer als eigene Reihe darunter (Frank 15.11.: „Was meint er da“ zum Satz „Die letzten 12 …“).
  const ytKopf = new Gtk.Label({ label: 'Von YouTube', xalign: 0, css_classes: ['heading'], visible: false, margin_top: 6 });
  const ytTreffer = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, min_children_per_line: 2, max_children_per_line: 5, column_spacing: 8, row_spacing: 8, homogeneous: true, visible: false });
  const ytFehler = new Gtk.Label({ label: 'Die Bilder von YouTube lassen sich nicht laden.', xalign: 0, wrap: true, css_classes: ['dim-label'], visible: false });
  such.append(ytKopf); such.append(ytTreffer); such.append(ytFehler);
  const abwaehlen = () => { for (const fb of [treffer, ytTreffer]) for (let x = fb.get_first_child(); x; x = x.get_next_sibling()) x.get_child()?.remove_css_class('gewaehlt'); };
  const ytLeeren = () => { for (let x = ytTreffer.get_first_child(); x; x = ytTreffer.get_first_child()) ytTreffer.remove(x); ytKopf.visible = ytTreffer.visible = ytFehler.visible = false; };
  const hinweis = new Gtk.Label({ wrap: true, xalign: 0, css_classes: ['dim-label', 'caption'], visible: false });
  such.append(hinweis);
  suchAnzeige = (an, mitTreffern = false) => {
    suchDreh.visible = suchDreh.spinning = an && !mitTreffern;
    leerSeite.icon_name = an ? null : 'system-search-symbolic';
    weiter.visible = weiterDreh.spinning = an && mitTreffern;
    if (an) los.child = losSucht; else los.label = 'Suchen';
  };
  stack.add_titled_with_icon(such, 'suche', 'Internet', 'system-search-symbolic');
  let suche: AbortController | null = null, laden: AbortController | null = null;
  const kachel = (h) => {
    const b = new Gtk.Button({ css_classes: ['flat'], tooltip_text: `${h.title} – ${h.artist}` });
    const v = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
    const p = fe.festesBild({ css_classes: ['card'] }, 104, h.edition ? 140 : 104);
    v.append(p);
    // Titel in zwei Zeilen, damit Folgen zu unterscheiden sind (Audit R1, Layout 5); ganz im Tooltip.
    v.append(new Gtk.Label({ label: h.title, wrap: true, wrap_mode: 2 /* WORD_CHAR */, lines: 2, ellipsize: 3, max_width_chars: 14, justify: Gtk.Justification.CENTER, css_classes: ['caption-heading'] }));
    v.append(new Gtk.Label({ label: [h.artist, h.year].filter(Boolean).join(' · '), ellipsize: 3, max_width_chars: 14, css_classes: ['caption', 'dim-label'] }));
    b.set_child(v);
    b.connect('clicked', async () => {
      abwaehlen();
      b.add_css_class('gewaehlt');
      gewaehlterTitel = [h.title, h.artist].filter(Boolean).join(' – ');
      gewaehlterTreffer = h; infoZeigen();
      neuesBild(); const ctl = (laden = new AbortController());
      vorschau.visible_child_name = 'dreh';
      try { const blob = await downloadCoverImage(h, { fetchFn: coverFetch, signal: ctl.signal }); if (!ctl.signal.aborted) await nimm(blob, blob.type || 'image/jpeg', QUELLE[h.source], h.edition ? 'cassette' : 'cd'); }
      catch (e) { if (!ctl.signal.aborted && !isAbortError(e)) { zurueck(); k.problem(`Das Bild lässt sich nicht laden: ${messageOf(e)}`); } }
    });
    return { b, p };
  };
  let gezeigt = [], runde = 0;
  const zeigeTreffer = (liste, fertig: boolean, warnungen: string[], kind: string) => {
    gezeigt = keepShownOrder(gezeigt, liste);
    let kinder = treffer.get_first_child(); while (kinder) { const n = kinder.get_next_sibling(); treffer.remove(kinder); kinder = n; }
    // Lässt sich kein einziges Vorschaubild laden, steht „Nichts gefunden“ da statt einer leeren Fläche (Audit R2, Cover 4).
    const diese = ++runde;
    let offenB = gezeigt.length, sichtbar = 0;
    const geladen = (ok: boolean) => {
      if (ok) sichtbar++;
      if (--offenB > 0 || sichtbar || !fertig || diese !== runde || !offen) return;
      leerSeite.visible = true; leerSeite.title = 'Nichts gefunden'; leerSeite.description = ''; hinweis.visible = false;
    };
    for (const h of gezeigt) {
      const { b, p } = kachel(h);
      const kind2 = new Gtk.FlowBoxChild({ child: b, visible: false });
      treffer.append(kind2);
      coverFetch(h.thumbUrl).then((r) => r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))).then((ab) => { const t = textur(new Uint8Array(ab)); if (t) { p.paintable = t; kind2.visible = true; } geladen(!!t); }).catch(() => geladen(false));
    }
    const nichts = fertig && !gezeigt.length;
    leerSeite.visible = nichts || (!fertig && !gezeigt.length);
    suchAnzeige(!fertig, gezeigt.length > 0);
    // Ohne Netz kam „Nichts gefunden“, obwohl gar nicht gesucht werden konnte (Audit R2 B4).
    const keineAntwort = nichts && warnungen.some((w) => /nicht geklappt/.test(w)); // Warnungen kommen nur, wenn keine Quelle antwortete
    if (keineAntwort) leerSeite.icon_name = 'network-offline-symbolic';
    leerSeite.title = !fertig ? 'Suche läuft …' : keineAntwort ? 'Suche hat nicht geklappt' : kind === 'cassette' ? 'Keine Kassette mit Bild gefunden' : 'Nichts gefunden';
    leerSeite.description = nichts ? warnungen.join('\n') : '';
    status.visible = !nichts && warnungen.length > 0;
    status.label = warnungen.join('\n');
    hinweis.visible = gezeigt.length > 0;
    hinweis.use_markup = false;
    hinweis.label = 'Nur für eigene Karten.';
  };
  // Piktogramm (PictogramCoverSearch.tsx in 0.7.4): ein Bild von ARASAAC als Cover, gesucht mit einem Wort.
  const piktoKachel = (h) => {
    const b = new Gtk.Button({ css_classes: ['flat'], tooltip_text: h.label });
    const v = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
    const p = fe.festesBild({ css_classes: ['card'] }, 104, 104);
    v.append(p);
    v.append(new Gtk.Label({ label: h.label, wrap: true, wrap_mode: 2 /* WORD_CHAR */, lines: 2, ellipsize: 3, max_width_chars: 14, justify: Gtk.Justification.CENTER, css_classes: ['caption'] }));
    b.set_child(v);
    b.connect('clicked', async () => {
      abwaehlen();
      b.add_css_class('gewaehlt');
      trefferVergessen();
      neuesBild(); const ctl = (laden = new AbortController());
      vorschau.visible_child_name = 'dreh';
      try { const blob = await pictogramCover(h.id, piktoHolen, ctl.signal); if (!ctl.signal.aborted) await nimm(blob, blob.type || 'image/png', 'ARASAAC'); }
      catch (e) { if (!ctl.signal.aborted && !isAbortError(e)) { zurueck(); k.problem(e instanceof PictogramError ? e.message : 'Das Piktogramm ließ sich nicht laden.'); } }
    });
    return { b, p };
  };
  const piktoSuchen = async (ctl) => {
    const q = feld.text.trim();
    if (!q) { zeigeTreffer([], true, [], 'pikto'); return; }
    gezeigt = [];
    let kinder = treffer.get_first_child(); while (kinder) { const n = kinder.get_next_sibling(); treffer.remove(kinder); kinder = n; }
    leerSeite.visible = true; leerSeite.title = 'Suche läuft …'; leerSeite.description = ''; status.visible = false; hinweis.visible = false;
    suchAnzeige(true);
    try {
      const liste = await findPictograms(q, piktoHolen, ctl.signal);
      if (ctl.signal.aborted) return;
      suchAnzeige(false);
      for (const h of liste) {
        const { b, p } = piktoKachel(h);
        const kind2 = new Gtk.FlowBoxChild({ child: b, visible: false });
        treffer.append(kind2);
        piktoHolen(h.thumbUrl).then((r) => r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))).then((ab) => { const tx = textur(new Uint8Array(ab)); if (tx) { p.paintable = tx; kind2.visible = true; } }).catch(() => undefined);
      }
      leerSeite.visible = !liste.length;
      leerSeite.title = liste.length ? '' : `Kein Piktogramm zu „${q}“`;
      hinweis.visible = true;
      hinweis.use_markup = true;
      hinweis.label = `Piktogramme von <a href="https://arasaac.org">ARASAAC</a>. Die Suche sieht das Wort und die IP-Adresse. Beim Drucken steht klein „${GLib.markup_escape_text(PICTOGRAM_CREDIT, -1)}“ auf dem Bogen. Frei für eigene Karten, nicht zum Verkaufen (<a href="${ARASAAC_LICENSE_URL}">Lizenz</a>).`;
    } catch (e) {
      if (ctl.signal.aborted || isAbortError(e)) return;
      suchAnzeige(false);
      leerSeite.visible = true; leerSeite.title = 'Nichts gefunden'; leerSeite.description = e instanceof PictogramError ? e.message : PICTOGRAM_NET_ERROR;
    }
  };
  // YouTube-Vorschaubilder: nur wenn die Album-Suche nichts findet (Frank 15.11.: „halt eher unten eingereiht“).
  const videoKachel = (h) => {
    const b = new Gtk.Button({ css_classes: ['flat'], tooltip_text: [h.title, h.channel].filter(Boolean).join(' – ') });
    const v = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
    const p = fe.festesBild({ css_classes: ['card'] }, 104, 104);
    v.append(p);
    v.append(new Gtk.Label({ label: h.title, wrap: true, wrap_mode: 2 /* WORD_CHAR */, lines: 2, ellipsize: 3, max_width_chars: 14, justify: Gtk.Justification.CENTER, css_classes: ['caption-heading'] }));
    v.append(new Gtk.Label({ label: h.channel, ellipsize: 3, max_width_chars: 14, css_classes: ['caption', 'dim-label'] }));
    b.set_child(v);
    b.connect('clicked', async () => {
      abwaehlen();
      b.add_css_class('gewaehlt');
      trefferVergessen();
      neuesBild(); const ctl = (laden = new AbortController());
      vorschau.visible_child_name = 'dreh';
      try {
        let roh: Uint8Array | null = null;
        for (const u of h.pictureUrls) { const r = await holen(u, { signal: ctl.signal }); if (r.ok) { roh = new Uint8Array(await r.arrayBuffer()); break; } }
        if (!roh) throw new Error('nicht da');
        if (!ctl.signal.aborted) await nimm(vorschauOhneRand(roh), 'image/jpeg', VIDEO_SOURCE);
      } catch (e) { if (!ctl.signal.aborted && !isAbortError(e)) { zurueck(); k.problem('Das Bild ließ sich nicht laden.'); } }
    });
    return { b, p };
  };
  /** true, wenn es Vorschaubilder gibt (dann stehen sie da). */
  const videoSuchen = async (ctl, q: string) => {
    let liste = [];
    try { liste = await searchVideoPictures(q, holen as any, ctl.signal); } catch { return false; }
    if (ctl.signal.aborted || !liste.length) return false;
    ytLeeren();
    ytKopf.visible = ytTreffer.visible = true;
    let offenB = liste.length, da = 0;
    const geladen = (ok: boolean) => { if (ok) da++; if (--offenB === 0 && !da && !ctl.signal.aborted) { ytTreffer.visible = false; ytFehler.visible = true; } };
    for (const h of liste) {
      const { b, p } = videoKachel(h);
      const kind2 = new Gtk.FlowBoxChild({ child: b, visible: false });
      ytTreffer.append(kind2);
      void (async () => {
        for (const u of [h.thumbUrl, h.pictureUrls[1]]) {
          try {
            const r = await holen(u, { signal: ctl.signal });
            if (!r.ok) continue;
            const tx = textur(vorschauOhneRand(new Uint8Array(await r.arrayBuffer())));
            if (tx) { p.paintable = tx; kind2.visible = true; geladen(true); return; }
          } catch { if (ctl.signal.aborted) return; }
        }
        geladen(false);
      })();
    }
    return true;
  };
  let piktoText: string | null = null, sonstText: string | null = null;
  const suchen = async () => {
    suche?.abort(); const ctl = (suche = new AbortController());
    ytLeeren();
    if (art.selected === 1) { await piktoSuchen(ctl); return; }
    const kind = 'cd';
    gezeigt = [];
    zeigeTreffer([], false, [], kind);
    let frueh;
    try {
      const opt = { fetchFn: coverFetch, signal: ctl.signal, kind, onProgress: (teil) => { clearTimeout(frueh); frueh = setTimeout(() => { if (!ctl.signal.aborted) zeigeTreffer(teil.candidates, false, [], kind); }, 700); } };
      // Unveränderter Vorschlag aus Name und Interpret: getrennt suchen wie „Fehlende Cover suchen“ (Audit R3, Cover 2).
      const name = namenlos || !eintrag ? '' : String(eintrag.title ?? '').trim();
      const ausEintrag = !!name && feld.text.trim() === query.trim();
      let r = await searchCovers(ausEintrag ? buildFolderSearch(eintrag) : { query: feld.text }, opt);
      // Nichts gefunden: noch einmal nur mit dem Namen, ohne Interpret.
      if (!ctl.signal.aborted && !r.candidates.length && name && feld.text.trim().toLowerCase() !== name.toLowerCase() && feld.text.toLowerCase().includes(name.toLowerCase())) {
        r = await searchCovers({ query: name }, opt);
      }
      clearTimeout(frueh);
      if (ctl.signal.aborted) return;
      // Nur wenige Alben: YouTube-Vorschaubilder hinten anhängen (Frank 15.11.: „halt eher unten eingereiht“).
      if (r.candidates.length < 4) {
        if (r.candidates.length) zeigeTreffer(r.candidates, false, [], kind);
        const mitVideo = await videoSuchen(ctl, feld.text);
        if (ctl.signal.aborted) return;
        if (mitVideo && !r.candidates.length) { suchAnzeige(false); leerSeite.visible = false; status.visible = false; hinweis.visible = true; hinweis.use_markup = false; hinweis.label = 'Nur für eigene Karten.'; return; }
      }
      zeigeTreffer(r.candidates, true, [...r.warnings, ...(r.notes ?? [])], kind);
    } catch (e) {
      clearTimeout(frueh);
      if (!isAbortError(e) && !ctl.signal.aborted) zeigeTreffer([], true, ['Suche ging nicht. Keine Verbindung.'], kind);
    }
  };
  feld.connect('activate', () => void suchen());
  los.connect('clicked', () => void suchen());
  art.connect('notify::selected', () => {
    // Für ein Piktogramm ein einfaches Wort statt Titel und Interpret; ins Netz erst mit „Suchen“.
    if (art.selected === 1) { ytLeeren(); sonstText = feld.text; feld.text = piktoText ?? pictogramQuery(!namenlos && eintrag?.title ? eintrag.title : query); suche?.abort(); suchAnzeige(false); gezeigt = []; let x = treffer.get_first_child(); while (x) { const n = x.get_next_sibling(); treffer.remove(x); x = n; } leerSeite.visible = true; leerSeite.title = ''; leerSeite.description = ''; status.visible = false; hinweis.visible = false; return; }
    if (sonstText !== null) { piktoText = feld.text; feld.text = sonstText; sonstText = null; }
    if (feld.text.trim()) void suchen();
  });

  // b) Eigenes Bild
  // Klein statt Statusseite: auf dem Handy bleibt der Knopf auch mit einer Meldung oben zu sehen (Audit R3, Cover 4/7).
  const wegSeite = (icon: string, satz: string, knopf) => {
    const b = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, valign: Gtk.Align.START, margin_top: 18, margin_bottom: 6 });
    b.append(new Gtk.Image({ icon_name: icon, pixel_size: 48, css_classes: ['dim-label'] }));
    b.append(new Gtk.Label({ label: satz, wrap: true, justify: Gtk.Justification.CENTER }));
    b.append(knopf);
    return b;
  };

  const wahl = new Gtk.Button({ label: 'Bild auswählen …', css_classes: ['pill'], halign: Gtk.Align.CENTER });
  wahl.connect('clicked', async () => {
    const [file] = await plat().pickFiles({ multiple: false, extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] });
    // Die Art nach der Endung: ein PNG bleibt ein PNG und heißt nicht „.jpg“ (Audit R2, Cover 8).
    const endung = file?.name.split('.').pop()?.toLowerCase();
    const mime = { png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }[endung] ?? 'image/jpeg';
    if (file) { trefferVergessen(); neuesBild(); await nimm(file.blob ?? (await file.read(0, file.size)), mime, 'Datei'); }
  });
  const eigen = wegSeite('image-x-generic-symbolic', 'Am besten quadratisch, ab 600 Pixel.', wahl);
  // Bild aus einem Link oder aus der Zwischenablage (Frank 15.11.: Cover, die die Suche nicht kennt).
  const linkFeld = new Gtk.Entry({ placeholder_text: 'Link zum Bild oder zur Seite', hexpand: true, input_purpose: Gtk.InputPurpose.URL });
  const linkHol = new Gtk.Button({ label: 'Holen', sensitive: false });
  const linkZeile = new Gtk.Box({ spacing: 6, margin_top: 6, margin_start: 12, margin_end: 12 });
  linkZeile.append(linkFeld); linkZeile.append(linkHol);
  const einfuegen = new Gtk.Button({ label: 'Bild einfügen', css_classes: ['flat'], halign: Gtk.Align.CENTER, tooltip_text: 'Strg+V' });
  const linkFehler = new Gtk.Label({ label: '', wrap: true, justify: Gtk.Justification.CENTER, css_classes: ['error'], visible: false, margin_start: 12, margin_end: 12 });
  eigen.append(linkZeile); eigen.append(einfuegen); eigen.append(linkFehler);
  const fehlerZeigen = (t: string) => { linkFehler.label = t; linkFehler.visible = !!t; };
  linkFeld.connect('changed', () => { linkHol.sensitive = !!linkIn(linkFeld.text); fehlerZeigen(''); });
  const ausLink = async (text: string) => {
    if (!linkIn(text)) { fehlerZeigen('Das ist kein Link (https://…).'); return; }
    trefferVergessen(); neuesBild(); fehlerZeigen('');
    const ctl = (laden = new AbortController());
    vorschau.visible_child_name = 'dreh';
    try {
      const b = await pictureFromLink(text, holen as any, ctl.signal);
      if (ctl.signal.aborted || !offen) return;
      laden = null;
      await nimm(b.data, b.mimeType, 'Link');
    } catch (e) {
      if (ctl.signal.aborted || isAbortError(e) || !offen) return;
      zurueck();
      fehlerZeigen(e instanceof LinkError ? e.message : 'Das Bild ließ sich nicht laden. Ist das Internet an?');
    }
  };
  linkHol.connect('clicked', () => void ausLink(linkFeld.text));
  linkFeld.connect('activate', () => { if (linkHol.sensitive) void ausLink(linkFeld.text); });
  const ausTextur = async (t) => { trefferVergessen(); neuesBild(); fehlerZeigen(''); await nimm(t.save_to_png_bytes().toArray(), 'image/png', 'Eingefügt'); };
  const ausAblage = () => {
    const ablage = k.fenster?.get_clipboard?.() ?? Gdk.Display.get_default().get_clipboard();
    const formate = ablage.get_formats();
    if (formate.contain_gtype(Gdk.Texture.$gtype)) {
      ablage.read_texture_async(null, (_a, r) => { try { const t = ablage.read_texture_finish(r); if (t) void ausTextur(t); } catch { fehlerZeigen('In der Zwischenablage ist kein Bild.'); } });
      return;
    }
    ablage.read_text_async(null, (_a, r) => {
      let t = '';
      try { t = ablage.read_text_finish(r) ?? ''; } catch { /* leer */ }
      if (linkIn(t)) { linkFeld.text = linkIn(t); void ausLink(t); } else fehlerZeigen('In der Zwischenablage ist kein Bild und kein Link.');
    });
  };
  einfuegen.connect('clicked', ausAblage);
  // Strg+V auf der Seite „Eigenes“, außer im Linkfeld (dort fügt es wie gewohnt Text ein).
  const tasten = new Gtk.ShortcutController({ scope: Gtk.ShortcutScope.MANAGED });
  tasten.add_shortcut(new Gtk.Shortcut({ trigger: Gtk.ShortcutTrigger.parse_string('<Control>v'), action: Gtk.CallbackAction.new(() => { if (linkFeld.has_focus || linkFeld.get_focus_child?.()) return false; ausAblage(); return true; }) }));
  eigen.add_controller(tasten);
  // Ein Bild aus dem Browser oder den Dateien hineinziehen.
  const ziel = Gtk.DropTarget.new(GObject.TYPE_NONE, Gdk.DragAction.COPY);
  ziel.set_gtypes([Gdk.Texture.$gtype, Gdk.FileList.$gtype, GObject.TYPE_STRING]);
  ziel.connect('drop', (_z, wert) => {
    if (wert instanceof Gdk.Texture) { void ausTextur(wert); return true; }
    if (wert instanceof Gdk.FileList) {
      const f = wert.get_files()[0]; if (!f) return false;
      const pfad = f.get_path();
      if (!pfad) { void ausLink(f.get_uri()); return true; }
      try {
        const [, roh] = GLib.file_get_contents(pfad);
        const endung = pfad.split('.').pop()?.toLowerCase();
        const mime = { png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }[endung] ?? 'image/jpeg';
        trefferVergessen(); neuesBild(); fehlerZeigen(''); void nimm(roh, mime, 'Datei');
        return true;
      } catch { return false; }
    }
    if (typeof wert === 'string' && linkIn(wert)) { linkFeld.text = linkIn(wert); void ausLink(wert); return true; }
    return false;
  });
  eigen.add_controller(ziel);
  stack.add_titled_with_icon(eigen, 'datei', 'Eigenes', 'insert-image-symbolic');
  // Nur für Prüfbilder: gleich „Eigenes“ zeigen und einen Link holen.
  const probeLink = GLib.getenv('TONUINO_COVERLINK');
  if (probeLink != null) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => { stack.visible_child_name = 'datei'; if (probeLink) { linkFeld.text = probeLink; void ausLink(probeLink); } return false; });

  // c) Aus den Dateien
  if (c && !fuer) {
    const hol = new Gtk.Button({ label: 'Cover aus den Dateien holen', css_classes: ['pill'], halign: Gtk.Align.CENTER });
    hol.connect('clicked', async () => {
      hol.sensitive = false;
      try {
        const f = c.scan?.folders.find((x) => x.number === nr);
        if (!f?.tracks.length) throw new Error('Der Ordner hat keine Titel.');
        const dir = await c.volume.root.dir(f.name);
        let gefunden = false;
        for (const t of f.tracks.slice(0, 5)) {
          const info = await readTrackInfo(await dir.source(t.name));
          if (info.picture) { trefferVergessen(); neuesBild(); await nimm(info.picture.data, info.picture.mimeType, 'Datei'); gefunden = true; break; }
        }
        if (!gefunden) throw new Error('In den Dateien steckt kein Bild.');
      } catch (e) { k.problem(`Kein Bild gefunden: ${messageOf(e)}`); }
      hol.sensitive = true;
    });
    const tags = wegSeite('audio-x-generic-symbolic', 'Viele MP3-Dateien enthalten das Cover.', hol);
    stack.add_titled_with_icon(tags, 'tags', 'Aus Titeln', 'audio-x-generic-symbolic');
  }
  const stg = k.gruppe(); stg.add(stack);
  const infoZeigen = () => {
    if (fuer || !gewaehlterTreffer) return;
    infoZeile.subtitle = [sauber(gewaehlterTreffer.title), gewaehlterTreffer.artist].filter(Boolean).join(' – ');
    // An, wenn der Ordner noch keinen Namen hat, oder nur der Interpret fehlt und der Name gleich bleibt (Audit R1, Stabil 3).
    const gleicherName = !namenlos && sauber(gewaehlterTreffer.title).toLowerCase() === eintrag.title.trim().toLowerCase();
    if (!infoZeile.visible) infoZeile.active = namenlos || (!eintrag?.artist && !!gewaehlterTreffer.artist && gleicherName);
    infoZeile.visible = true;
  };

  if (jetzt) {
    // Mit Meldung und „Rückgängig“ (Audit R2, Cover 10).
    const weg = k.knopf('Cover entfernen', false, async () => {
      k.zu();
      const altName = eintrag?.cover, alt = altName ? card.value?.covers?.get(altName) : undefined;
      const altMime = /\.png$/i.test(altName ?? '') ? 'image/png' : /\.webp$/i.test(altName ?? '') ? 'image/webp' : 'image/jpeg';
      const altQuelle = eintrag?.coverSource, altLage = eintrag?.sticker?.orientation;
      try {
        await setCoversAnywhere([{ folder: nr, data: null }]);
        fe.meldung('Cover entfernt', alt ? { aktion: { label: 'Rückgängig', run: () => void setCoversAnywhere([{ folder: nr, data: alt, mimeType: altMime, source: altQuelle, orientation: altLage }]).catch((e) => fe.meldung(`Das Cover ließ sich nicht zurückholen: ${messageOf(e)}`, { fehler: true })) } } : {});
      } catch (e) { fe.meldung(`Entfernen hat nicht geklappt: ${messageOf(e)}`, { fehler: true }); }
    });
    weg.add_css_class('destructive-action'); weg.halign = Gtk.Align.START;
    k.fuss.halign = Gtk.Align.FILL; weg.hexpand = true; weg.halign = Gtk.Align.START;
  }
  // Schmal ist kein Platz für drei Knöpfe; Schließen steht oben.
  const abbrechen = k.knopf('Abbrechen', false, () => k.zu());
  if (jetzt) schmal.add_setter(abbrechen, 'visible', false);
  const ok = k.knopf('Übernehmen', true, async () => {
    if (!kandidat) return;
    if (fuer) {
      const h = gewaehlterTreffer;
      ok.sensitive = false;
      // Anzahl und Länge der Titel des Albums gleich mitnehmen (Frank 13.11.); ohne Antwort nach 6 s ohne.
      const ctl = new AbortController(); const uhr = setTimeout(() => ctl.abort(), 6000);
      const laenge = h ? await albumLength(h, { fetchFn: coverFetch, signal: ctl.signal }).catch(() => undefined) : undefined;
      clearTimeout(uhr);
      // In der Wartezeit geschlossen: kein Sticker (Audit R1, Stabil 7).
      if (!offen) return;
      fuer(kandidat, (h ? sauber(h.title) : '') || feld.text.trim() || 'Bild', { artist: h?.artist || undefined, length: laenge ? { ...laenge, story: false } : undefined });
      k.zu(); return;
    }
    ok.sensitive = false;
    try {
      // Ein Ordner, den die tonuino-studio.json noch nicht kennt (bestehende Karte, von Hand kopiert): erst eintragen,
      // sonst landet das Bild nur im Zip und die Meldung lügt (Audit R2, Cover 1).
      const jetztKarte = card.value, name = folderName(nr);
      if (jetztKarte?.catalog && !jetztKarte.catalog.folders[name] && jetztKarte.scan?.folders.some((x) => x.number === nr)) {
        await updateCatalog((cc) => { cc.folders[name] ??= emptyEntry(nr); }, { touchFolders: [nr] });
      }
      const gespeichert = await setCoversAnywhere([{ folder: nr, ...kandidat }]);
      if (!gespeichert.includes(nr)) throw new Error(card.value ? 'Der Ordner fehlt auf der geöffneten SD-Karte.' : 'Keine SD-Karte offen.');
      let mitInfo = false, infoFehler = '';
      if (infoZeile.visible && infoZeile.active && gewaehlterTreffer) {
        const h = gewaehlterTreffer;
        try {
          await updateCatalog((cc) => {
            const e = cc.folders[name]; if (!e) return;
            const t = sauber(h.title);
            if (t && !platzhalter(t)) e.title = t;
            if (h.artist) e.artist = h.artist;
            e.updatedAt = Date.now(); mitInfo = true;
          });
          if (!mitInfo) infoFehler = 'Der Ordner fehlt auf der SD-Karte.';
        } catch (e) { infoFehler = messageOf(e); }
      }
      k.zu();
      if (infoFehler) fe.meldung(`Cover gespeichert, Name und Interpret nicht: ${infoFehler}`, { fehler: true });
      else fe.meldung(mitInfo ? 'Cover, Name und Interpret gespeichert' : 'Cover gespeichert');
    }
    catch (e) { k.problem(`Das Cover ließ sich nicht speichern: ${messageOf(e)}`); ok.sensitive = true; }
  });
  ok.sensitive = false;
  k.d.connect('closed', () => { offen = false; suche?.abort(); laden?.abort(); wievielte++; });
  k.zeige();
  if (query.trim()) void suchen();
  else feld.grab_focus();
}

// ---------- Nummer ändern oder tauschen ----------

export function nummerDialog(fe, nr: number) {
  const s = card.value;
  if (!s?.scan) return;
  const titleOf = (n: number) => s.catalog?.folders[folderName(n)]?.title ?? `Ordner ${folderName(n)}`;
  const title = titleOf(nr);
  const frei = renumberTargets(s.scan, s.catalog);
  const belegt = swapTargets(s.scan, nr);
  const k = dialog(fe, `„${kurz(title)}“ eine andere Nummer geben`, 520);
  const g = k.gruppe();
  if (!frei.length && !belegt.length) {
    text(g, 'Alle Nummern von 01 bis 99 sind belegt.');
    k.knopf('Schließen', true, () => k.zu());
    return k.zeige();
  }
  const zahlen = [...frei, ...belegt].sort((a, b) => a - b);
  const wahl = new Adw.ComboRow({ title: 'Neue Nummer', model: Gtk.StringList.new(zahlen.map((n) => `${folderName(n)} · ${belegt.includes(n) ? `„${kurz(titleOf(n))}“` : 'frei'}`)) });
  const erst = frei.find((n) => n < nr) ?? frei[0] ?? belegt.filter((n) => n < nr).at(-1) ?? belegt[0];
  wahl.selected = Math.max(0, zahlen.indexOf(erst));
  g.add(wahl);
  const was = k.gruppe();
  const satz = text(was, '');
  const warn = text(was, '', 'warning');
  const klein = text(was, '', 'dim');
  const lauf = fortschritt(was);
  const extrasOf = (n: number) => s.catalog?.extraCards.filter((x) => x.folder === n) ?? [];
  let plan;
  const ziel = () => zahlen[wahl.selected];
  const neu = () => {
    const to = ziel(), swap = belegt.includes(to), name = folderName(nr), target = folderName(to), other = swap ? titleOf(to) : '';
    plan = swap ? planSwapFolders(s.scan, nr, to) : planRenumberFolder(s.scan, nr, to, s.catalog);
    const extras = extrasOf(nr).length + (swap ? extrasOf(to).length : 0);
    const ranges = s.catalog ? rangeCardsTouching(s.catalog, nr, to) : [];
    const extraLine = extras === 1 ? (swap ? 'Das gilt auch für die weitere Karte der beiden Ordner. ' : 'Das gilt auch für die weitere Karte dieses Ordners. ') : extras > 1 ? `Das gilt auch für die ${extras} weiteren Karten ${swap ? 'der beiden Ordner' : 'dieses Ordners'}. ` : '';
    const paket = verpackt();
    satz.label = plan.leftovers.length ? plan.leftovers.join(' ') : swap ? `Ordner ${name} wird ${target}, Ordner ${target} wird ${name}. „${title}“ liegt danach in Ordner ${target} und „${other}“ in Ordner ${name}, jeweils mit allen Titeln. Alle anderen Ordner behalten ihre Nummer.${paket ? ' Kommt mit dem nächsten Paket auf die Karte.' : ''}` : `${plan.summary[0] ?? ''}${paket ? ' Kommt mit dem nächsten Paket auf die Karte.' : ''}`;
    warn.label = (swap
      ? `Danach beide Karten neu beschreiben, sonst spielt die Karte von „${title}“ „${other}“ und umgekehrt. ${extraLine}`
      : `Danach die Karte neu beschreiben. Alte Karten suchen weiter Ordner ${name}. ${extraLine}`)
      + ranges.map((r) => ` Die Karte von „${r.title}“ spielt zufällig einen der Ordner ${folderName(r.folder)} bis ${folderName(r.last)}. Passt das noch?`).join('');
    klein.label = swap ? 'Sticker mit Nummer neu drucken.' : 'Sticker mit Nummer neu drucken.';
    los.label = swap ? `Mit ${target} tauschen` : `Nummer ${target} geben`;
    los.sensitive = !!plan.steps.length;
  };
  k.knopf('Abbrechen', false, () => k.zu());
  const los = k.knopf('Nummer ändern', true, async () => {
    const to = ziel(), swap = belegt.includes(to), name = folderName(nr), target = folderName(to);
    if (!plan?.steps.length) return;
    const anderer = swap ? titleOf(to) : ''; // nach dem Tausch stünde hier schon der eigene Name
    fe.stoppe?.();
    los.sensitive = wahl.sensitive = false;
    k.beschaeftigt(true);
    k.problem(null);
    lauf.zeige(`${swap ? 'Die beiden Ordner tauschen ihre Nummern …' : 'Der Ordner bekommt seine neue Nummer …'} ${verpackt() ? 'Dudelino bis zum Ende offen lassen.' : SCHREIBT}`, 0);
    const vorher = s.scan.folders.find((f) => f.number === nr);
    const vorherB = swap ? s.scan.folders.find((f) => f.number === to) : null;
    const ids = [...extrasOf(nr), ...(swap ? extrasOf(to) : [])].map((x) => x.id);
    let moved = [];
    const fertig = (ok: boolean) => { k.beschaeftigt(false); if (!ok) { los.sensitive = wahl.sensitive = true; lauf.weg(); } };
    try {
      if (swap && s.catalog?.swap) await updateCatalog((cc) => { delete cc.swap; });
      const run = await runRepair(plan, {
        kind: 'repair',
        onProgress: (p) => lauf.zeige(lauf && `${swap ? 'Die beiden Ordner tauschen ihre Nummern …' : 'Der Ordner bekommt seine neue Nummer …'}`, p.total ? p.done / p.total : 0),
        ...(swap ? {} : { prepare: (cc, done) => { if (done.length) moved = moveExtraCards(cc, nr, to); } }),
        folders: (done) => (done.length ? (swap ? [nr, to] : [to]) : []),
      });
      let scan = run.scan;
      if (run.result.error) {
        if (swap && scan?.tempDirs.some((t) => t.swap)) {
          const fix = planFix(scan, { kind: 'recover-temp' }, { pureNumbers: settings.value.pureNumbers, catalog: card.value?.catalog });
          if (fix.steps.length) scan = (await runRepair(fix, { kind: 'repair' }).catch(() => undefined))?.scan;
        }
        if (!swap || !scan || scan.tempDirs.length || checkSwapped(vorher, vorherB, scan)) {
          k.problem(swap ? (!scan || scan.tempDirs.length ? `Der Tausch wurde unterbrochen: ${run.result.error.message}` : `Ordner ${name} und ${target} haben noch ihre alten Nummern: ${run.result.error.message}`) : `Ordner ${name} hat noch seine alte Nummer: ${run.result.error.message}`);
          return fertig(false);
        }
      }
      if (swap) await swapCover(nr, to).catch(() => undefined); else await renumberCover(nr, to).catch(() => undefined);
      selection.value = new Set(swap ? [nr, to] : [to]);
      extraSelection.value = new Set(swap ? ids : moved);
      fertig(true);
      k.zu();
      fe.zeigeFach?.(to);
      const problem = scan ? (swap ? checkSwapped(vorher, vorherB, scan) : checkRenumbered(vorher, scan, to)) : 'Die Karte ließ sich danach nicht neu einlesen.';
      fe.meldung(problem ? `Ordner ${target} prüfen: ${problem}` : swap ? `„${title}“ ist jetzt Ordner ${target}, „${anderer}“ Ordner ${name}. Karten neu beschreiben.` : `„${title}“ ist jetzt Ordner ${target}. Karte neu beschreiben.`);
    } catch (e) { k.problem(`Das hat nicht geklappt: ${messageOf(e)}`); fertig(false); }
  });
  wahl.connect('notify::selected', neu);
  neu();
  k.zeige();
}

// ---------- Lautstärke anpassen, Kleiner machen ----------

export async function tonDialog(fe, nr: number, job: 'level' | 'shrink', rows) {
  const h = await import('../../src/features/box/folderSound');
  const name = folderName(nr);
  const entry = card.value?.catalog?.folders[name];
  const mp3s = rows.filter((r) => isMp3(r.file));
  const others = rows.length - mp3s.length;
  const rest = others > 0 ? ` ${plural(others, 'Datei ist', 'Dateien sind')} keine MP3 und ${others === 1 ? 'bleibt' : 'bleiben'}, wie sie ist.` : '';
  const saved = levelOffsetOf(entry);
  let offset = saved, speech = entry?.kind === 'hoerspiel' || entry?.kind === 'hoerbuch', level = settings.value.normalizeLoudness;
  let ctrl: AbortController | null = null, measured = null, plan = null;
  const k = dialog(fe, job === 'level' ? 'Lautstärke anpassen' : 'Ordner kleiner machen', 540);
  const g = k.gruppe();
  const info = k.gruppe();
  const satz = text(info, '');
  const klein = text(info, '', 'dim');
  const lauf = fortschritt(info);
  k.knopf('Abbrechen', false, () => k.zu());
  const los = k.knopf(job === 'level' ? 'Angleichen' : 'Kleiner machen', true);
  los.sensitive = false;

  const messen = async (analyze: boolean) => {
    const s = card.value; if (!s) return null;
    const c = (ctrl = new AbortController());
    k.problem(null);
    k.beschaeftigt(true, () => c.abort());
    lauf.zeige('Titel werden gemessen …', 0);
    try {
      const dir = await s.volume.root.dir(name);
      const files = await Promise.all(mp3s.map(async (r) => ({ file: r.file, source: await dir.source(r.file) })));
      return await h.measureFolder(files, plat().audio, { analyze, signal: c.signal, onProgress: (f) => lauf.zeige('Titel werden gemessen …', f) });
    } catch (e) { if (!c.signal.aborted) k.problem(`Die Titel ließen sich nicht lesen. ${messageOf(e)}`); return null; }
    finally { k.beschaeftigt(false); lauf.weg(); }
  };
  const merke = async (wert: number) => {
    if (levelOffsetOf(card.value?.catalog?.folders[name]) === wert) return true;
    const known = !!card.value?.catalog?.folders[name];
    try { await updateCatalog((c) => { const e = c.folders[name] ?? (c.folders[name] = emptyEntry(nr)); e.levelOffsetDb = cleanLevelOffset(wert); e.updatedAt = Date.now(); }, { touchFolders: known ? [] : [nr] }); return true; }
    catch (e) { k.problem(`Speichern hat nicht geklappt: ${messageOf(e)}`); return false; }
  };
  const ausfuehren = async (m, p) => {
    const s = card.value;
    const before = s?.scan?.folders.find((x) => x.number === nr);
    if (!s || !before) { k.problem('Der Ordner ist nicht mehr auf der Karte.'); return; }
    fe.stoppe?.();
    const c = (ctrl = new AbortController());
    const result = { written: [], left: [] };
    let failure = null;
    los.sensitive = false; g.sensitive = false;
    k.beschaeftigt(true, () => c.abort());
    const tun = job === 'level' ? 'Lautstärke wird angepasst' : 'Titel werden kleiner gemacht';
    try {
      const dir = await s.volume.root.dir(name);
      await writeGuard.during('tracks', async () => {
        try { await h.runFolderPlan(dir, m, p, { audio: plat().audio, signal: c.signal, into: result, onFile: (done, total, fraction) => lauf.zeige(`${tun} … ${Math.min(done + 1, total)} von ${total}. ${verpackt() ? 'Dudelino bis zum Ende offen lassen.' : SCHREIBT}`, (done + fraction) / Math.max(1, total)) }); }
        finally { await afterRewrite(dir, nr, before, result.written); }
      });
    } catch (e) { failure = e; }
    k.beschaeftigt(false); lauf.weg(); g.sensitive = true;
    const titleOf = (f) => `„${rows.find((r) => r.file === f)?.title ?? f}“`;
    const left = result.left.length ? ` Unverändert geblieben: ${result.left.slice(0, 3).map((l) => `${titleOf(l.file)} (${l.reason.replace(/\.$/, '')})`).join(', ')}${result.left.length > 3 ? ' und weitere' : ''}.` : '';
    if (failure && !c.signal.aborted) {
      k.problem(`${messageOf(failure)}${result.written.length ? ` ${plural(result.written.length, 'Titel ist', 'Titel sind')} schon fertig.` : ' Es wurde nichts geändert.'}`);
      los.sensitive = true; return;
    }
    const n = result.written.length, later = verpackt() ? ' Kommt mit dem nächsten Paket auf die Karte.' : '';
    if (job === 'level' && (n || !c.signal.aborted)) await merke(p.offsetDb);
    if (!n) fe.meldung(`Nichts geändert. ${c.signal.aborted ? 'Angehalten, bevor ein Titel fertig war.' : 'Kein Titel ließ sich ändern.'}${left}`);
    else if (job === 'level') { const ch = p.gain?.convertDb ?? 0; fe.meldung(`${p.offsetDb === 0 ? 'Lautstärke angeglichen' : p.offsetDb < 0 ? 'Ordner ist leiser gestellt' : 'Ordner ist lauter gestellt'}: ${plural(n, 'Titel ist', 'Titel sind')} jetzt ${db(ch)} ${ch > 0 ? 'lauter' : 'leiser'}.${later}${left}`); }
    else { const v = result.written.reduce((a, w) => a + w.oldSize, 0), d = result.written.reduce((a, w) => a + w.size, 0); fe.meldung(`Ordner ist kleiner: vorher ${formatBytes(v)}, jetzt ${formatBytes(d)}.${later}${left}`); }
    k.zu();
  };

  if (job === 'level') {
    const wahl = new Adw.ComboRow({ title: 'Wie laut soll der Ordner sein?', model: Gtk.StringList.new([...LEVEL_CHOICES.map((x) => x.label), 'Genauer eingestellt']) });
    const genau = new Adw.SpinRow({ title: 'Genauer', subtitle: formatOffset(offset), adjustment: new Gtk.Adjustment({ lower: LEVEL_OFFSET_MIN_DB, upper: LEVEL_OFFSET_MAX_DB, step_increment: 1, value: offset }) });
    const setzeWahl = () => { const i = LEVEL_CHOICES.findIndex((x) => x.id === levelChoiceOf(offset)); wahl.selected = i < 0 ? LEVEL_CHOICES.length : i; };
    let still = false;
    wahl.connect('notify::selected', () => { if (still || wahl.selected >= LEVEL_CHOICES.length) return; offset = LEVEL_CHOICES[wahl.selected].db; still = true; genau.value = offset; still = false; zeigePlan(); });
    genau.connect('notify::value', () => { if (still) return; offset = Math.round(genau.value); still = true; setzeWahl(); still = false; zeigePlan(); });
    still = true; setzeWahl(); still = false;
    g.add(wahl); g.add(genau);
    const zeigePlan = () => {
      genau.subtitle = formatOffset(offset);
      klein.label = '';
      if (!measured) { satz.label = `${plural(mp3s.length, 'Titel', 'Titel')} werden gemessen.${rest}`; return; }
      plan = h.planLevel(measured, { boostQuietMp3: settings.value.boostQuietMp3, bitrateKbps: settings.value.bitrateKbps, offsetDb: offset });
      const changes = plan.actions.some((a) => a.kind !== 'keep');
      const keepOnly = !!plan.already && offset !== saved;
      const kept = offset ? 'Gilt auch für Titel, die später dazukommen.' : '';
      los.sensitive = changes || keepOnly;
      los.label = keepOnly && !changes ? 'Übernehmen' : plan.offsetDb === 0 ? 'Angleichen' : (plan.gain?.convertDb ?? 0) > 0 ? 'Lauter machen' : 'Leiser machen';
      if (plan.lufs === undefined) { satz.label = `Kein Titel ließ sich messen. MP3-Dateien mit Ton?${rest}`; return; }
      if (plan.already) {
        satz.label = !offset ? `Der Ordner hat schon die richtige Lautstärke.${rest}` : `Der Ordner hat schon diese Lautstärke.${rest}`;
        if (offset && offset !== saved) klein.label = kept;
        return;
      }
      const gn = plan.gain, louder = gn.convertDb > 0, n = plan.actions.filter((a) => a.kind !== 'keep').length;
      if (!n) { satz.label = `${offset ? 'So laut' : 'So laut wie die anderen Titel'} geht nur mit „Leise MP3-Dateien lauter machen“ (Einstellungen).${rest}`; return; }
      satz.label = `${offset ? `Etwa ${db(offset)} ${offset < 0 ? 'leiser' : 'lauter'} als die anderen Titel: ` : `${louder ? 'Leiser' : 'Lauter'} als die anderen Titel: `}${n === 1 ? 'der Titel wird' : `${n} Titel werden`} ${db(gn.convertDb)} ${louder ? 'lauter' : 'leiser'}.${rest}`;
      klein.label = [gn.boosted ? 'Wird neu umgewandelt, etwas Klangqualität geht verloren.' : 'Ohne Qualitätsverlust (wie MP3Gain).', gn.quietDb && gn.quietDb >= 1 ? `Bleibt etwa ${db(gn.quietDb)} leiser, sonst übersteuert es.` : '', kept].filter(Boolean).join('\n');
    };
    los.connect('clicked', async () => {
      if (!plan || !measured) return;
      if (!plan.actions.some((a) => a.kind !== 'keep')) { if (await merke(offset)) { const note = levelNote(offset); fe.meldung(note ? `Ordner ist ${note}. Neue Titel bekommen das auch.` : 'So laut wie die anderen. Neue Titel bekommen das auch.'); k.zu(); } return; }
      await ausfuehren(measured, plan);
    });
    zeigePlan();
    k.zeige();
    measured = await messen(true);
    zeigePlan();
  } else {
    const wofuer = new Adw.ComboRow({ title: 'Wofür', model: Gtk.StringList.new(['Sprache (Mono)', 'Musik (Stereo)']), selected: speech ? 0 : 1 });
    const gleich = new Adw.SwitchRow({ title: 'Dabei auch die Lautstärke angleichen', subtitle: saved ? `${levelNote(saved)}` : '', active: level });
    g.add(wofuer); g.add(gleich);
    satz.label = `Titel werden neu umgewandelt und brauchen weniger Platz.${rest}`;
    const schaetze = () => {
      speech = wofuer.selected === 0; level = gleich.active;
      const target = h.shrinkTarget(speech ? 'speech' : 'music', settings.value.bitrateKbps);
      let now = 0, after = 0;
      for (const r of mp3s) { now += r.size ?? 0; const est = r.durationSec ? h.convertedSize(r.durationSec, target, 2) : r.size; after += est < r.size * 0.85 ? est : r.size; }
      klein.label = `${speech ? 'Mono, 64 kbit/s.' : `Stereo, ${target.bitrateKbps} kbit/s.`}${now && after < now ? ` Jetzt ${formatBytes(now)}, danach etwa ${formatBytes(after)}.` : now ? ' Spart kaum Platz.' : ''}\n\nNicht rückgängig zu machen. Bilder in den Dateien fallen weg.`;
    };
    wofuer.connect('notify::selected', schaetze); gleich.connect('notify::active', schaetze);
    schaetze();
    los.sensitive = mp3s.length > 0;
    los.connect('clicked', async () => {
      los.sensitive = false;
      const m = await messen(level);
      if (!m) { los.sensitive = true; return; }
      const p = h.planShrink(m, h.shrinkTarget(speech ? 'speech' : 'music', settings.value.bitrateKbps), { level, offsetDb: saved });
      if (!p.actions.some((a) => a.kind !== 'keep')) { k.problem('Die Titel sind schon so klein. Es gibt nichts zu tun.'); los.sensitive = true; return; }
      await ausfuehren(m, p);
    });
    k.zeige();
  }
}

// ---------- Titelansagen ----------

export async function ansageDialog(fe, nr: number, mode: 'add' | 'remove', rows) {
  const [announce, { readTags }] = await Promise.all([import('../../src/core/audio/announce'), import('../../src/core/audio/id3')]);
  const name = folderName(nr);
  const speech = platform.value?.speech;
  let withNumber = false, noted: string[] | null = null, ctrl: AbortController | null = null;
  const k = dialog(fe, mode === 'add' ? 'Titelansagen hinzufügen' : 'Titelansagen entfernen', 540);
  const g = k.gruppe();
  const info = k.gruppe();
  const lauf = fortschritt(info);
  k.knopf('Abbrechen', false, () => k.zu());
  const los = k.knopf(mode === 'add' ? 'Ansagen hinzufügen' : 'Ansagen entfernen', true);
  los.sensitive = false;

  if (mode === 'add') {
    const stimme = new Adw.ActionRow({ title: 'Stimme', subtitle: 'Stimme wird gesucht …', use_markup: false, subtitle_lines: 0 });
    const nochmal = new Gtk.Button({ label: 'Noch einmal suchen', valign: Gtk.Align.CENTER, visible: false });
    stimme.add_suffix(nochmal);
    g.add(stimme);
    const nummer = new Adw.SwitchRow({ title: 'Nummer mitsagen', subtitle: '' });
    g.add(nummer);
    const ziele = () => announceTargets(rows, withNumber);
    const probeWahl = new Adw.ComboRow({ title: 'Probe mit diesem Titel', model: Gtk.StringList.new(ziele().map((t) => t.title)) });
    const probe = new Gtk.Button({ icon_name: 'media-playback-start-symbolic', valign: Gtk.Align.CENTER, tooltip_text: 'Probe anhören', css_classes: ['flat', 'circular'] });
    probeWahl.add_suffix(probe);
    g.add(probeWahl);
    const z = ziele();
    nummer.subtitle = `„Titel 3. ${z[2]?.title ?? z[0]?.title ?? 'Der Hund'}“`;
    nummer.connect('notify::active', () => (withNumber = nummer.active));
    text(info, 'Die Musik wird nicht neu umgewandelt. Vorhandene Ansagen werden ersetzt.', 'dim');
    const zeigeStimme = () => {
      const v = voice.value;
      nochmal.visible = v?.kind === 'none';
      stimme.subtitle = !v || v.kind === 'looking' ? 'Stimme wird gesucht …' : v.kind === 'ready' ? `${voiceLabel(v.info)}${v.note ? `\n${v.note}` : ''}` : v.kind === 'none' ? v.text : 'Titelansagen gehen hier nicht.';
      const bereit = v?.kind === 'ready' && ziele().length > 0;
      los.sensitive = bereit; probeWahl.sensitive = bereit;
    };
    nochmal.connect('clicked', () => { void lookForVoice(true).then(zeigeStimme); zeigeStimme(); });
    probe.connect('clicked', async () => {
      const t = ziele()[probeWahl.selected];
      if (!t || !speech) return;
      probe.sensitive = false;
      try {
        const mp3 = await announce.encodeAnnouncement(await speech.say(t.text), { sampleRate: 44100, channels: 1, bitrateKbps: 96 });
        const pfad = k.temp(GLib.build_filenamev([GLib.get_tmp_dir(), `tonuino-ansage-${Date.now()}.mp3`]));
        GLib.file_set_contents(pfad, mp3);
        fe.spiele(pfad, probe);
      } catch (e) { k.problem(`Die Probe ging nicht. ${messageOf(e)}`); }
      probe.sensitive = true;
    });
    k.zeige();
    zeigeStimme();
    await lookForVoice();
    zeigeStimme();
  } else {
    const satz = text(info, 'Ansagen werden gesucht …');
    k.zeige();
    const found = [];
    try {
      const dir = await card.value.volume.root.dir(name);
      for (const r of rows) {
        if (!isMp3(r.file)) continue;
        const { tags } = await readTags(await dir.source(r.file)).catch(() => ({ tags: {} }));
        if (announce.parseMark(tags.announcement)) found.push(r.file);
      }
    } catch { /* keine */ }
    noted = found;
    satz.label = found.length ? `${plural(found.length, 'Titel hat', 'Titel haben')} eine Ansage von der App. Danach sind die Titel wie vorher.` : 'Kein Titel hat eine Ansage von Dudelino.';
    los.sensitive = found.length > 0;
  }

  los.connect('clicked', async () => {
    fe.stoppeWenn?.(fe.imOrdner(nr));
    k.problem(null);
    const s = card.value;
    const before = s?.scan?.folders.find((x) => x.number === nr);
    if (!s || !before) { k.problem('Der Ordner ist nicht mehr auf der Karte.'); return; }
    const targets = announceTargets(rows, withNumber);
    const files = mode === 'add' ? targets.map((t) => t.file) : (noted ?? []);
    const textOf = new Map(targets.map((t) => [t.file, t.text]));
    const written = [], skipped = [];
    let replaced = 0, failure = null, stimmeWeg = false;
    const c = (ctrl = new AbortController());
    los.sensitive = false; g.sensitive = false;
    k.beschaeftigt(true, () => c.abort());
    const sag = (i) => lauf.zeige(`${mode === 'add' ? 'Ansagen werden gesprochen' : 'Ansagen werden entfernt'} … ${i} von ${files.length}. ${verpackt() ? 'Dudelino bis zum Ende offen lassen.' : SCHREIBT}`, i / Math.max(1, files.length));
    sag(0);
    try {
      const dir = await s.volume.root.dir(name);
      await writeGuard.during('tracks', async () => {
        for (let i = 0; i < files.length && !c.signal.aborted; i++) {
          const f = files[i];
          try {
            const src = await dir.source(f);
            if (mode === 'add') {
              const r = await announce.announceTrack(src, async () => { try { return await speech.say(textOf.get(f)); } catch (e) { stimmeWeg = true; throw e; } }, { signal: c.signal });
              await dir.write(f, r.blob);
              if (r.replaced) replaced++;
              written.push({ file: f, oldSize: src.size, size: r.blob.size, durationSec: r.durationSec });
            } else {
              const r = await announce.unannounceTrack(src, { signal: c.signal });
              if (!r) skipped.push(f);
              else { await dir.write(f, r.blob); written.push({ file: f, oldSize: src.size, size: r.blob.size, durationSec: r.durationSec }); }
            }
          } catch (e) {
            if (isAbortError(e)) break;
            if (stimmeWeg || isWriteDenied(e) || isAccessLost(e)) { failure = e; break; }
            skipped.push(f);
          }
          sag(i + 1);
        }
        await afterRewrite(dir, nr, before, written);
      });
    } catch (e) { failure ??= e; }
    k.beschaeftigt(false); lauf.weg(); g.sensitive = true;
    if (failure && !isAbortError(failure)) { k.problem(`${messageOf(failure)}${written.length ? ` ${plural(written.length, 'Titel ist', 'Titel sind')} schon fertig.` : ' Es wurde nichts geändert.'}`); los.sensitive = true; return; }
    if (mode === 'add') {
      const rest = skipped.length ? ` Unverändert, weil die Datei dafür nicht passt: ${namen(rows, skipped)}.` : '';
      const again = replaced ? ` ${plural(replaced, 'Titel hatte', 'Titel hatten')} schon eine Ansage, sie ist jetzt neu.` : '';
      fe.meldung(written.length ? `${plural(written.length, 'Titel hat', 'Titel haben')} jetzt eine Ansage. ${verpackt() ? 'Kommt mit dem nächsten Paket auf die Karte.' : 'Die Box sagt den Titel, bevor er losgeht.'}${again}${rest}` : `Keine Ansage dazugekommen. ${c.signal.aborted ? 'Angehalten, bevor ein Titel fertig war.' : `Die Dateien passen nicht dafür.${rest}`}`);
    } else {
      const rest = skipped.length ? ` Bei ${namen(rows, skipped)} hat sich der Anfang seit der Ansage verändert, darum bleiben sie, wie sie sind.` : '';
      fe.meldung(written.length ? `${plural(written.length, 'Ansage', 'Ansagen')} entfernt. ${written.length === 1 ? 'Der Titel ist' : 'Die Titel sind'} wieder wie vorher.${rest}` : `Nichts entfernt. ${c.signal.aborted ? 'Angehalten, bevor ein Titel fertig war.' : `Keine Ansage ließ sich sicher abschneiden.${rest}`}`);
    }
    k.zu();
  });
}

// ---------- Titel-Infos bearbeiten ----------

export async function infoDialog(fe, nr: number, focus: string | undefined, rows) {
  const s = card.value;
  if (!s) return;
  const name = folderName(nr);
  const entry = s.catalog?.folders[name];
  const title = entry?.title ?? `Ordner ${name}`;
  const artist = entry?.artist;
  const k = dialog(fe, 'Titel-Infos bearbeiten', 600, 680);
  const lesen = k.gruppe();
  const lauf = fortschritt(lesen);
  lauf.zeige('Infos werden gelesen …', 0);
  k.knopf('Abbrechen', false, () => k.zu());
  const ok = k.knopf('Speichern', true);
  ok.sensitive = false;
  const ctl = new AbortController();
  k.d.connect('closed', () => ctl.abort());
  k.zeige();
  let current, start, draft;
  try {
    const dir = await s.volume.root.dir(name);
    current = await readFolderTags(dir, rows.map((r) => r.file), { signal: ctl.signal, onProgress: (n) => lauf.zeige('Infos werden gelesen …', n / Math.max(1, rows.length)) });
    if (ctl.signal.aborted) return;
    start = draft = suggestTags(rows.map((r) => ({ file: r.file, number: r.number, mp3: isMp3(r.file), tags: current.get(r.file), title: r.title, titleAuto: r.titleAuto, untitled: r.untitled })), { title, artist });
  } catch (e) {
    if (ctl.signal.aborted || isAbortError(e)) return;
    lauf.weg(); k.problem(`Die Infos ließen sich nicht lesen. ${messageOf(e)}`); return;
  }
  lauf.weg();
  text(lesen, 'Wird in die MP3-Dateien geschrieben.', 'dim');
  let still = false;
  const felder: { e: any; lies: () => any; key: string }[] = [];
  const titelZu = (t: string, f) => (f?.auto ? `${t} · ${AUTO}` : f?.mixed ? `${t} · verschieden` : t);
  // Felder für denselben Wert laufen mit, „automatisch erkannt“ geht nach dem Tippen weg (Audit 0.4.5, F9).
  const feld = (g, t: string, lies: () => any, schreib: (v: string) => void, key: string) => {
    const e = new Adw.EntryRow({ title: titelZu(t, lies()), text: lies()?.value ?? '' });
    e.connect('changed', () => { if (still) return; schreib(e.text); neuZeigen(e); pruefe(); });
    g.add(e); felder.push({ e, lies, key: t });
    return e;
  };
  const ordner = k.gruppe({ title: 'Für den ganzen Ordner' });
  feld(ordner, 'Interpret', () => draft.artist, (v) => (draft = setFolderField(draft, 'artist', v)), 'artist');
  feld(ordner, 'Album', () => draft.album, (v) => (draft = setFolderField(draft, 'album', v)), 'album');
  const mehr = new Adw.ExpanderRow({ title: 'Mehr' });
  ordner.add(mehr);
  const mehrFeld = (t, key) => { const e = new Adw.EntryRow({ title: titelZu(t, draft[key]), text: draft[key]?.value ?? '' }); e.connect('changed', () => { if (still) return; draft = setFolderField(draft, key, e.text); neuZeigen(e); pruefe(); }); mehr.add_row(e); felder.push({ e, lies: () => draft[key], key: t }); };
  mehrFeld('Album-Interpret', 'albumArtist'); mehrFeld('Jahr', 'year'); mehrFeld('Genre', 'genre');
  const suchen = new Gtk.Button({ label: 'Im Internet suchen', css_classes: ['flat'] });
  ordner.set_header_suffix(suchen);

  const idx = (file) => draft.tracks.findIndex((t) => t.file === file);
  if (focus && idx(focus) >= 0) {
    const fg = k.gruppe({ title: 'Dieser Titel' });
    const i = idx(focus);
    feld(fg, 'Titel', () => draft.tracks[i].title, (v) => (draft = setTrackField(draft, i, 'title', v)), 'ft');
    feld(fg, 'Nummer', () => draft.tracks[i].track, (v) => (draft = setTrackField(draft, i, 'track', v)), 'fn');
    feld(fg, 'Eigener Interpret', () => draft.tracks[i].artist ?? { value: '' }, (v) => (draft = setTrackField(draft, i, 'artist', v)), 'fa');
    feld(fg, 'Eigenes Album', () => draft.tracks[i].album ?? { value: '' }, (v) => (draft = setTrackField(draft, i, 'album', v)), 'fb');
  }
  const tg = k.gruppe({ title: 'Titel' });
  draft.tracks.forEach((t, i) => {
    const e = feld(tg, `${String(t.number).padStart(3, '0')}`, () => draft.tracks[i].title, (v) => (draft = setTrackField(draft, i, 'title', v)), `t${i}`);
    if (!t.writable) { e.sensitive = false; e.title = `${String(t.number).padStart(3, '0')} · keine MP3, bleibt so`; felder.at(-1).fest = true; }
  });
  /** Alle Felder aus dem Entwurf füllen, außer dem, in das gerade getippt wird. */
  const neuZeigen = (ausser?) => {
    still = true;
    for (const f of felder) {
      const v = f.lies();
      if (f.e !== ausser && f.e.text !== (v?.value ?? '')) f.e.text = v?.value ?? '';
      if (!f.fest) { const t = titelZu(f.key, v); if (f.e.title !== t) f.e.title = t; }
    }
    still = false;
  };
  // Nur Dateien schreiben, an denen jemand etwas geändert hat (Audit 0.4.5, F9). Wer nichts tippt und speichert,
  // übernimmt die Vorschläge für alle; nach „Im Internet suchen“ ebenso.
  let gesucht = false;
  const ORDNERFELDER = ['artist', 'album', 'albumArtist', 'year', 'genre'];
  const TITELFELDER = ['title', 'track', 'artist', 'album'];
  const aenderungen = () => {
    const alle = changedFiles(draft, current);
    const ordner = ORDNERFELDER.some((x) => draft[x]?.edited);
    const getippt = new Set(draft.tracks.filter((t) => TITELFELDER.some((x) => t[x]?.edited)).map((t) => t.file));
    if (gesucht || ordner || !getippt.size) return alle;
    return alle.filter((ch) => getippt.has(ch.file));
  };
  const pruefe = () => { const ch = aenderungen(); ok.sensitive = !!ch.length && !draftProblem(draft); const p = draftProblem(draft); k.problem(p ? (p.field === 'year' ? 'Das Jahr ist keine Jahreszahl.' : 'Eine Nummer ist keine Zahl.') : null); };
  pruefe();
  let suche = null;
  suchen.connect('clicked', async () => {
    suche?.abort(); const c = (suche = new AbortController());
    // Der Knopf ist beim Suchen aus: der Fokus muss danach zurück, sonst schließt Escape den Dialog nicht mehr (Audit R2 B4).
    const fokusHier = suchen.has_focus;
    suchen.sensitive = false; k.problem(null);
    const album = draft.album.value.trim() || title;
    try {
      const found = await lookupAlbumTracks({ album, artist: draft.artist.value.trim() || artist, durations: rows.map((r) => r.durationSec) }, { fetchFn: coverFetch, signal: c.signal });
      if (c.signal.aborted) return;
      if (!found) { k.problem(`Nichts Passendes gefunden: Bei iTunes und MusicBrainz gibt es kein Album „${tidyName(album) ?? album}“ mit ${rows.length} Titeln in passender Länge.`); return; }
      const r = withLookup(draft, found);
      draft = r.draft; gesucht = true; neuZeigen(); pruefe();
      const any = r.titles || r.album || r.artist;
      k.meldung(`${r.titles ? `${r.titles === 1 ? 'Ein Titelname' : `${r.titles} Titelnamen`} gefunden` : any ? 'Album gefunden' : 'Album gefunden, die Infos passen schon'}. Von ${found.source}.${any ? ' Vorschläge prüfen.' : ''}`);
    } catch (e) { if (!c.signal.aborted && !isAbortError(e)) k.problem(`Suche hat nicht geklappt: ${lookupFailureMessage(e)}`); }
    finally { suchen.sensitive = true; if (fokusHier && !c.signal.aborted) suchen.grab_focus(); }
  });
  let stop = false;
  ok.connect('clicked', async () => {
    const changes = aenderungen();
    const before = card.value?.scan?.folders.find((x) => x.number === nr);
    if (!changes.length || !before) return;
    fe.stoppeWenn?.(fe.imOrdner(nr));
    stop = false; ok.sensitive = false; k.problem(null);
    k.beschaeftigt(true, () => (stop = true));
    lauf.zeige('Wird gespeichert …', 0);
    let r;
    try {
      const dir = await s.volume.root.dir(name);
      r = await writeGuard.during('tags', async () => {
        const res = await writeTagChanges(dir, changes, { stop: () => stop, onProgress: (done, total) => lauf.zeige(`Wird gespeichert … ${done} von ${total}`, done / Math.max(1, total)) });
        if (res.written.length) {
          try {
            await removeTwins(dir, res.written.map((w) => w.file)).catch(() => undefined);
            let scan = await rescan().catch(() => undefined);
            if (!verpackt() && !isOutOfOrder(before.tracks)) { const now = scan?.folders.find((x) => x.number === nr); if (now && isOutOfOrder(now.tracks)) scan = (await fixOrder(s.volume.root, scan, [nr]).catch(() => undefined))?.scan ?? scan; }
            const after = scan?.folders.find((x) => x.number === nr);
            const sizes = new Map(res.written.map((w) => [w.file.toLowerCase(), w.size]));
            const afterPrint = after ? folderFingerprint(after) : folderFingerprint({ ...before, tracks: before.tracks.map((t) => ({ ...t, size: sizes.get(t.name.toLowerCase()) ?? t.size })) });
            const known = !!card.value?.catalog?.folders[name];
            const names = folderNamesAfter(card.value?.catalog?.folders[name]?.title, start, draft);
            await updateCatalog((c) => { const e = c.folders[name] ?? (c.folders[name] = emptyEntry(nr)); noteRetagged(e, res.written, { fingerprint: { before: folderFingerprint(before), after: afterPrint }, names }); }, { touchFolders: known ? [] : [nr] });
            noteWrittenTags(s.volume.id, name, res.written.map((w) => ({ file: w.file, oldSize: w.oldSize, size: w.size, title: w.tags.title, artist: w.tags.artist, albumArtist: w.tags.albumArtist })));
          } catch (e) { fe.meldung(`Die Dateien haben die neuen Infos, die Liste der App ließ sich aber nicht speichern. ${messageOf(e)}`); }
        }
        return res;
      });
    } catch (e) { k.beschaeftigt(false); lauf.weg(); k.problem(`Gespeichert wurde nichts. ${messageOf(e)}`); ok.sensitive = true; return; }
    k.beschaeftigt(false); lauf.weg();
    const total = r.written.length + r.failed.length + r.skipped.length;
    if (!r.failed.length) { fe.meldung(!r.skipped.length ? `Titel-Infos gespeichert. ${verpackt() ? `${plural(r.written.length, 'Datei kommt', 'Dateien kommen')} mit dem nächsten Paket auf die Karte.` : `${plural(r.written.length, 'Datei hat', 'Dateien haben')} die neuen Infos.`}` : `Angehalten: ${r.written.length} von ${total} Dateien haben die neuen Infos.`); k.zu(); return; }
    draft = settled(draft, new Set(r.written.map((w) => w.file)));
    for (const w of r.written) current.set(w.file, { ...w.tags, track: w.tags.track === undefined ? undefined : String(w.tags.track), disc: w.tags.disc === undefined ? undefined : String(w.tags.disc) });
    const first = r.failed[0];
    k.problem([r.written.length ? `${r.written.length} von ${total} Dateien haben die neuen Infos.` : 'Keine Datei hat die neuen Infos bekommen.', `Nicht geklappt hat es bei ${namen(rows, r.failed.map((f) => f.file))}. ${failedFileLine(messageOf(first.error), r.written.length > 0, first.file)}`, ''].join(' '));
    ok.sensitive = true;
  });
}

// ---------- Zuschneiden ----------

// Die Fläche mit Wellenbild steckt in wellenschnitt.ts (Frank 14.11.2026: „mehr wie GarageBand“).
export { schnittFlaeche };

/**
 * Vor dem Schnitt (Frank 14.11.2026: „aus Versehen abgeschnitten, konnte ich nicht mehr retten“): Das Original jedes
 * geschnittenen Titels bleibt 30 Tage im Benutzerordner. Der Dialog bietet es wieder an, solange die Datei auf der
 * Karte noch genau die geschnittene ist (gleiche Größe), und die Meldung danach hat „Rückgängig“.
 */
const VORHER_TAGE = 30;
const vorherOrdner = () => GLib.build_filenamev([GLib.get_user_data_dir(), 'dudelo', 'vor-dem-schnitt']);
const vorherSchluessel = (ordner: string, datei: string) => `${ordner}__${datei}`.replace(/[^A-Za-z0-9._-]/g, '_');
function vorherListe(): any[] {
  try { const [ok, b] = GLib.file_get_contents(GLib.build_filenamev([vorherOrdner(), 'liste.json'])); return ok ? JSON.parse(new TextDecoder().decode(b)) : []; } catch { return []; }
}
function vorherSpeichernListe(l: any[]) {
  GLib.mkdir_with_parents(vorherOrdner(), 0o700);
  GLib.file_set_contents(GLib.build_filenamev([vorherOrdner(), 'liste.json']), JSON.stringify(l, null, 1));
}
function vorherAufraeumen(l: any[]) {
  const grenze = Date.now() - VORHER_TAGE * 86400e3;
  const bleibt = [];
  for (const e of l) {
    const da = GLib.file_test(GLib.build_filenamev([vorherOrdner(), e.datei]), GLib.FileTest.EXISTS);
    if (e.zeit >= grenze && da) bleibt.push(e); else if (da) GLib.unlink(GLib.build_filenamev([vorherOrdner(), e.datei]));
  }
  return bleibt;
}
/** Legt das Original ab; `nachher` = Größe der geschnittenen Datei, an der man sie später wiedererkennt. */
function vorherAblegen(ordner: string, datei: string, bytes: Uint8Array, nachher: number) {
  let l = vorherAufraeumen(vorherListe());
  const schl = vorherSchluessel(ordner, datei);
  const ziel = `${Date.now()}-${schl}`;
  GLib.mkdir_with_parents(vorherOrdner(), 0o700);
  GLib.file_set_contents(GLib.build_filenamev([vorherOrdner(), ziel]), bytes);
  l = l.filter((e) => !(e.schluessel === schl && e.nachher === nachher));
  l.push({ schluessel: schl, ordner, name: datei, datei: ziel, zeit: Date.now(), vorher: bytes.length, nachher });
  vorherSpeichernListe(l);
}
/** Das Original zu einer Datei, die gerade so groß ist wie nach dem Schnitt (das neueste zuerst). */
function vorherFinden(ordner: string, datei: string, groesse: number) {
  const schl = vorherSchluessel(ordner, datei);
  return vorherListe().filter((e) => e.schluessel === schl && e.nachher === groesse && GLib.file_test(GLib.build_filenamev([vorherOrdner(), e.datei]), GLib.FileTest.EXISTS)).sort((a, b) => b.zeit - a.zeit)[0] ?? null;
}
function vorherLesen(e): Uint8Array { const [, b] = GLib.file_get_contents(GLib.build_filenamev([vorherOrdner(), e.datei])); return b; }
function vorherWeg(e) {
  GLib.unlink(GLib.build_filenamev([vorherOrdner(), e.datei]));
  vorherSpeichernListe(vorherListe().filter((x) => x.datei !== e.datei));
}
/** Schreibt die Originale zurück auf die Karte. Liefert die Zahl der zurückgeholten Titel. */
async function vorherZurueck(nr: number, eintraege: any[]) {
  const { scanMp3 } = await import('../../src/core/audio/mp3frames');
  const { fileSource } = await import('../../src/core/audio/source');
  const s = card.value;
  const before = s?.scan?.folders.find((x) => x.number === nr);
  if (!s || !before) throw new Error('Der Ordner ist nicht mehr auf der Karte.');
  const dir = await s.volume.root.dir(folderName(nr));
  const written = [];
  await writeGuard.during('tracks', async () => {
    for (const e of eintraege) {
      const bytes = vorherLesen(e);
      const alt = await dir.source(e.name).catch(() => null);
      const durationSec = (await scanMp3(fileSource(new Blob([bytes]), e.name))).durationSec;
      await dir.write(e.name, bytes);
      written.push({ file: e.name, oldSize: alt?.size ?? 0, size: bytes.length, durationSec });
      vorherWeg(e);
    }
    await afterRewrite(dir, nr, before, written);
  });
  return written.length;
}

export async function schnittDialog(fe, nr: number, file: string, rows, abHier?: number) {
  const [{ scanMp3 }, { sameEndsFor, writeTrimEdit, planTrimEdit }, { fileSource }] = await Promise.all([import('../../src/core/audio/mp3frames'), import('../../src/core/audio/trimedit'), import('../../src/core/audio/source')]);
  const row = rows.find((r) => r.file === file);
  const title = row?.title || file;
  const name = folderName(nr);
  const k = dialog(fe, 'Zuschneiden', 760, 640);
  const kopf = k.gruppe({ title: GLib.markup_escape_text(`„${title}“`, -1) });
  const lauf = fortschritt(kopf);
  k.knopf('Abbrechen', false, () => k.zu());
  const los = k.knopf('Speichern', true);
  los.sensitive = false;
  let idx, welle = null, groesse = 0;
  try {
    if (!isMp3(file)) throw new Error('Zuschneiden geht nur bei MP3-Dateien.');
    const dir = await card.value.volume.root.dir(name);
    const { FrameLevels } = await import('../../src/core/audio/mp3levels');
    const pegel = new FrameLevels();
    const quelle = await dir.source(file);
    groesse = quelle.size;
    idx = await scanMp3(quelle, { onFrame: pegel.onFrame });
    try { welle = wellenDaten(pegel.power(), pegel.frameSec); } catch { welle = null; }
    if (idx.layer !== 3) throw new Error('Diese Datei ist eine ältere Variante (MP1 oder MP2). Zuschneiden geht nur bei MP3-Dateien.');
  } catch (e) { k.zeige(); k.problem(messageOf(e)); return; }
  const lang = idx.durationSec;
  const g = k.gruppe();
  // Schon einmal geschnitten (und seitdem unverändert): das Original zurückholen.
  const frueher = vorherFinden(name, file, groesse);
  if (frueher) {
    const z = new Adw.ActionRow({ title: 'Vor dem Schnitt', subtitle: `Original vom ${new Date(frueher.zeit).toLocaleDateString('de-DE')}, ${formatBytes(frueher.vorher)}` });
    const b = new Gtk.Button({ label: 'Original zurückholen', valign: Gtk.Align.CENTER });
    b.connect('clicked', async () => {
      b.sensitive = false; los.sensitive = false;
      fe.stoppeWenn?.((p) => p === pfad(), fe.imOrdner(nr));
      try { await vorherZurueck(nr, [frueher]); fe.meldung(`„${title}“ ist wieder wie vor dem Schnitt.`); k.zu(); }
      catch (e) { k.problem(`Zurückholen ging nicht: ${messageOf(e)}`); b.sensitive = true; }
    });
    z.add_suffix(b);
    kopf.add(z);
  }
  const pfad = () => GLib.build_filenamev([card.value.volume.root.path, card.value.scan.folders.find((x) => x.number === nr).name, file]);
  const andere = rows.filter((r) => isMp3(r.file)).length;
  const alle = new Adw.SwitchRow({ title: 'Bei allen Titeln des Ordners gleich', visible: andere > 1, subtitle_lines: 0 });
  const neu = (e) => {
    const p = planTrimEdit(idx, e);
    const unveraendert = !p || (p.parts.length === 1 && p.parts[0].startFrame === 0 && p.parts[0].endFrame >= idx.frameCount);
    los.sensitive = !!p && !unveraendert;
    los.label = p && !unveraendert ? `Speichern (${formatDuration(p.durationSec)})` : 'Speichern';
    kopf.description = p && !unveraendert ? `Bleibt ${formatDuration(p.durationSec)} von ${formatDuration(lang)}` : `${formatDuration(lang)} lang`;
    k.problem(!p ? 'Dann bliebe nichts übrig.' : null);
    // Stücke aus der Mitte gibt es nur für diesen Titel (wie 0.7.4).
    alle.sensitive = !e.cuts.length;
    alle.subtitle = e.cuts.length ? 'Geht nur ohne herausgeschnittene Stücke' : '';
    if (e.cuts.length) alle.active = false;
  };
  const flaeche = schnittFlaeche(fe, { seite: k.seite, g, d: k.d, lang, abHier, welle, pfad, neu });
  k.gruppe().add(alle);
  k.zeige();
  let stop = false;
  los.connect('clicked', async () => {
    fe.stoppeWenn?.((p) => p === pfad(), fe.imOrdner(nr));
    const s = card.value;
    const before = s?.scan?.folders.find((x) => x.number === nr);
    if (!s || !before) { k.problem('Der Ordner ist nicht mehr auf der Karte.'); return; }
    const e = flaeche.edit();
    const targets = alle.active && !e.cuts.length ? rows.map((r) => r.file) : [file];
    const written = [], skipped = [], abgelegt = [];
    let failure = null;
    stop = false; los.sensitive = false; flaeche.sensitiv(false);
    k.beschaeftigt(true, () => (stop = true));
    lauf.zeige(`Schneiden … 0 von ${targets.length}. ${SCHREIBT}`, 0);
    try {
      const dir = await s.volume.root.dir(name);
      await writeGuard.during('tracks', async () => {
        for (let i = 0; i < targets.length && !stop; i++) {
          const f = targets[i];
          try {
            if (!isMp3(f)) throw new Error('keine MP3');
            const src = await dir.source(f);
            const ix = f === file ? idx : await scanMp3(src);
            const ed = f === file ? e : sameEndsFor(e, lang, ix.durationSec);
            const p = ix.layer === 3 ? planTrimEdit(ix, ed) : null;
            if (!p) skipped.push(f);
            else if (p.parts.length > 1 || p.parts[0].startFrame > 0 || p.parts[0].endFrame < ix.frameCount) {
              const blob = await writeTrimEdit(src, ix, ed);
              const durationSec = (await scanMp3(fileSource(blob, f))).durationSec;
              // Erst das Original sichern; geht das nicht (Platte voll), wird nicht geschnitten.
              vorherAblegen(name, f, await src.read(0, src.size), blob.size);
              abgelegt.push(vorherFinden(name, f, blob.size));
              await dir.write(f, blob);
              written.push({ file: f, oldSize: src.size, size: blob.size, durationSec });
            }
          } catch (err) { if (isWriteDenied(err) || isAccessLost(err)) { failure = err; break; } skipped.push(f); }
          lauf.zeige(`Schneiden … ${i + 1} von ${targets.length}. ${SCHREIBT}`, (i + 1) / targets.length);
        }
        await afterRewrite(dir, nr, before, written);
      });
    } catch (er) { failure ??= er; }
    k.beschaeftigt(false); lauf.weg(); flaeche.sensitiv(true);
    if (failure && !isAbortError(failure)) { k.problem(`${messageOf(failure)}${written.length ? ` ${plural(written.length, 'Titel ist', 'Titel sind')} schon geschnitten.` : ' Es wurde nichts geändert.'}`); los.sensitive = true; return; }
    const zurueckNehmen = abgelegt.filter(Boolean).filter((e) => written.some((w) => w.file === e.name));
    if (written.length) fe.meldung(`${targets.length > 1 ? `${plural(written.length, 'Titel', 'Titel')} zugeschnitten` : `„${title}“ zugeschnitten`}. ${verpackt() ? 'Kommt mit dem nächsten Paket auf die Karte.' : ''}${skipped.length ? ` Zu kurz oder keine MP3, darum unverändert: ${namen(rows, skipped)}.` : ''}`, zurueckNehmen.length ? { aktion: { label: 'Rückgängig', run: () => void vorherZurueck(nr, zurueckNehmen).then((n) => fe.meldung(n > 1 ? `${n} Titel sind wieder wie vor dem Schnitt.` : `„${title}“ ist wieder wie vor dem Schnitt.`)).catch((e) => fe.meldung(`Zurückholen ging nicht: ${messageOf(e)}`, { fehler: true })) } } : {});
    else fe.meldung(skipped.length ? 'Nichts geschnitten: Die Titel sind zu kurz dafür oder keine MP3-Dateien.' : 'Nichts geschnitten: Es gab nichts abzuschneiden.');
    k.zu();
  });
}

// ---------- Titel zusammenfügen (Titel, die schon auf der Karte sind) ----------

/**
 * Wie JoinDialog.tsx in 0.7.4: sagt, was passiert, fügt die gewählten Titel zu einer MP3 zusammen und schreibt sie über
 * den ersten. Die anderen löscht danach der Weg der neuen Reihenfolge im Fach (`fertig` mit `plan.order`), erst wenn
 * die neue Datei ganz auf der Karte ist. Liefert { lossless } oder null (abgebrochen, nichts geändert).
 */
export function joinDialog(fe, nr: number, rows, plan, o: { ordnerTitel: string; interpret?: string }): Promise<{ lossless: boolean } | null> {
  return new Promise((fertig) => {
    let ergebnis = null;
    const byFile = new Map(rows.map((r) => [r.file, r]));
    const gewaehlt = plan.files.map((f) => byFile.get(f)).filter(Boolean);
    const erster = gewaehlt[0];
    const k = dialog(fe, `${plural(gewaehlt.length, 'Titel', 'Titel')} zusammenfügen?`, 560); // Höhe nach Inhalt (Audit 0.4.9, Layout N9)
    k.d.connect('closed', () => fertig(ergebnis));
    const summe = gewaehlt.every((r) => r.durationSec !== undefined) ? gewaehlt.reduce((n, r) => n + (r.durationSec ?? 0), 0) : undefined;
    const g = k.gruppe({ title: 'In dieser Reihenfolge', description: summe !== undefined ? `Zusammen ${formatDuration(summe)}` : '' });
    for (const r of gewaehlt.slice(0, 12)) g.add(new Adw.ActionRow({ title: r.title || r.file, subtitle: String(r.number).padStart(3, '0'), use_markup: false }));
    if (gewaehlt.length > 12) g.add(new Adw.ActionRow({ title: `… und ${gewaehlt.length - 12} weitere` }));
    const ng = k.gruppe();
    const feld = new Adw.EntryRow({ title: 'Name des neuen Titels', text: erster?.title ?? '' });
    ng.add(feld);
    const nummer = String(plan.order.indexOf(plan.first) + 1).padStart(3, '0');
    const ruecken = plan.order.filter((f, i) => f !== plan.first && byFile.get(f)?.number !== i + 1).length;
    const ig = k.gruppe();
    text(ig, `Der neue Titel bekommt die Nummer ${nummer} und ersetzt „${erster?.title ?? plan.first}“. ${plan.removed.length === 1 ? 'Der andere Titel wird' : `Die ${plan.removed.length} anderen Titel werden`} danach ${verpackt() ? 'mit dem nächsten Paket von der Karte gelöscht' : 'von der SD-Karte gelöscht'}${ruecken ? `, ${plural(ruecken, 'Titel dahinter rückt', 'Titel dahinter rücken')} nach vorn.` : '.'} Rückgängig machen geht nicht.`);
    const c = card.value;
    const nummernKarten = (c?.catalog?.extraCards ?? []).some((x) => x.folder === nr && ['track', 'range'].includes(modeByCode(x.mode)?.params ?? ''))
      || ['track', 'range'].includes(modeByCode(c?.catalog?.folders[folderName(nr)]?.card?.mode ?? 0)?.params ?? '');
    if (nummernKarten) text(ig, 'Karten für einzelne Titel oder „von … bis …“ dieses Ordners danach neu beschreiben.', 'warning');
    if (plan.problem) k.problem(plan.problem);
    const lauf = fortschritt(ig);
    let ctl: AbortController | null = null, schreibt = false;
    k.knopf('Abbrechen', false, () => { if (!schreibt) { ctl?.abort(); k.zu(); } });
    const los = k.knopf('Zusammenfügen', true);
    los.sensitive = !plan.problem;
    los.connect('clicked', async () => {
      ctl = new AbortController();
      const sig = ctl.signal;
      los.sensitive = false; feld.sensitive = false; k.problem(null);
      k.beschaeftigt(true, () => { if (!schreibt) { ctl.abort(); k.beschaeftigt(false); k.zu(); } });
      lauf.zeige('Wird zusammengefügt …', 0);
      try {
        const s = card.value;
        const before = s?.scan?.folders.find((x) => x.number === nr);
        if (!s || !before) throw new Error('Der Ordner ist nicht mehr auf der Karte.');
        // Vorher prüfen, ob die neue Reihenfolge sich speichern lässt: sonst stünde der neue Titel neben seinen Teilen.
        const reorder = planReorder(before, plan.order, { pureNumbers: settings.value.pureNumbers, tempDirs: s.scan?.tempDirs });
        if (reorder.leftovers.length) throw new Error(reorder.leftovers[0]);
        const dir = await s.volume.root.dir(folderName(nr));
        const quellen = await Promise.all(plan.files.map((f) => dir.source(f)));
        const [{ readTags }, { mergeMp3Files }, { scanMp3 }, { fileSource }] = await Promise.all([import('../../src/core/audio/id3'), import('../../src/core/audio/mp3join'), import('../../src/core/audio/mp3frames'), import('../../src/core/audio/source')]);
        const eigen = await readTags(quellen[0]).then((r) => r.tags).catch(() => undefined);
        const tags = { title: feld.text.trim() || erster?.title, artist: eigen?.artist || o.interpret, albumArtist: eigen?.albumArtist, album: eigen?.album || o.ordnerTitel, genre: eigen?.genre, year: eigen?.year };
        const merged = await mergeMp3Files(plat().audio, quellen, { tags, bitrateKbps: settings.value.bitrateKbps, signal: sig, onProgress: (x) => lauf.zeige('Wird zusammengefügt …', x) });
        const durationSec = (await scanMp3(fileSource(merged.blob, plan.first), { signal: sig })).durationSec;
        const platz = noRoomFor(merged.blob.size);
        if (platz) throw new Error(platz);
        fe.stoppeWenn?.(fe.imOrdner(nr));
        schreibt = true;
        lauf.zeige(`Wird geschrieben … ${SCHREIBT}`, 1);
        await writeGuard.during('tracks', async () => {
          await dir.write(plan.first, merged.blob);
          await afterRewrite(dir, nr, before, [{ file: plan.first, oldSize: quellen[0].size, size: merged.blob.size, durationSec, title: tags.title }]);
        });
        schreibt = false;
        ergebnis = { lossless: !!merged.lossless };
        k.beschaeftigt(false); k.zu();
      } catch (e) {
        const halb = schreibt;
        schreibt = false;
        k.beschaeftigt(false); lauf.weg();
        if (sig.aborted || isAbortError(e)) return;
        k.problem(halb ? `Der neue Titel ist vielleicht nur zum Teil geschrieben. ${messageOf(e)}` : `Es wurde nichts geändert. ${messageOf(e)}`);
        los.sensitive = !plan.problem; feld.sensitive = true;
      }
    });
    k.d.focus_widget = feld;
    k.zeige();
  });
}

// ---------- Aufnehmen ----------

/** Ein Programm, das vom Mikrofon in eine WAV-Datei aufnimmt (PulseAudio/PipeWire oder ALSA). */
export function aufnahmeProgramm(): string[] | null {
  const pa = GLib.find_program_in_path('parecord');
  if (pa) return [pa, '--channels=1', '--rate=44100', '--format=s16le', '--file-format=wav'];
  const al = GLib.find_program_in_path('arecord');
  if (al) return [al, '-q', '-f', 'S16_LE', '-r', '44100', '-c', '1', '-t', 'wav'];
  return null;
}

export function aufnahmeDialog(fe, nr: number) {
  const prog = aufnahmeProgramm();
  const k = dialog(fe, 'Aufnehmen', 480);
  const g = k.gruppe({ description: nr ? 'Kommt in diesen Ordner.' : 'Kommt in einen neuen Ordner.' });
  const name = new Adw.EntryRow({ title: 'Name der Aufnahme', text: '' });
  g.add(name);
  const anzeige = new Gtk.Label({ label: '0:00', css_classes: ['title-1', 'numeric'], margin_top: 18, margin_bottom: 6 });
  const hg = k.gruppe(); hg.add(anzeige);
  // Pegel aus der wachsenden WAV-Datei (Audit 0.4.5, B19/L25). Kommt nichts an, bleibt die Anzeige unsichtbar.
  // Der Platz ist von Anfang an da: sonst rutscht der Stopp-Knopf beim ersten Pegel unter dem Zeiger weg.
  const pegel = new Gtk.LevelBar({ min_value: 0, max_value: 1, visible: !!prog, opacity: 0, margin_start: 48, margin_end: 48, margin_bottom: 12 });
  pegel.update_property([Gtk.AccessibleProperty.LABEL], ['Pegel']);
  hg.add(pegel);
  const knoepfe = new Gtk.Box({ spacing: 12, halign: Gtk.Align.CENTER, margin_bottom: 6 });
  const auf = new Gtk.Button({ icon_name: 'media-record-symbolic', css_classes: ['circular', 'destructive-action'], width_request: 56, height_request: 56, tooltip_text: "Aufnehmen", sensitive: !!prog });
  const hoer = new Gtk.Button({ icon_name: 'media-playback-start-symbolic', css_classes: ['circular'], width_request: 56, height_request: 56, tooltip_text: 'Anhören', sensitive: false });
  const neu = new Gtk.Button({ icon_name: 'edit-undo-symbolic', css_classes: ['circular'], width_request: 56, height_request: 56, tooltip_text: 'Noch einmal', sensitive: false });
  knoepfe.append(auf); knoepfe.append(hoer); knoepfe.append(neu);
  hg.add(knoepfe);
  const zustand = new Gtk.Label({ label: '', wrap: true, css_classes: ['dim-label'], justify: Gtk.Justification.CENTER });
  hg.add(zustand);
  if (!prog) k.problem('Kein Aufnahmeprogramm gefunden. Nötig: „pulseaudio-utils“ oder „alsa-utils“.');
  k.knopf('Abbrechen', false, () => k.zu());
  const nimm = k.knopf('In den Ordner legen', true);
  nimm.sensitive = false;
  const pfad = k.temp(GLib.build_filenamev([GLib.get_tmp_dir(), `tonuino-aufnahme-${Date.now()}.wav`]));
  let proc = null, uhr = 0, startZeit = 0, sek = 0;
  /** Spitze der letzten 100 ms (16 Bit mono, 44,1 kHz), 0 bis 1 in dB-Schritten; null, solange keine Daten da sind. */
  const liesPegel = () => {
    try {
      const datei = Gio.File.new_for_path(pfad);
      const groesse = datei.query_info('standard::size', Gio.FileQueryInfoFlags.NONE, null).get_size();
      if (groesse < 44 + 64) return null;
      const n = Math.min(8820, groesse - 44) & ~1;
      const ab = 44 + Math.floor((groesse - 44 - n) / 2) * 2;
      const st = datei.read(null);
      st.seek(ab, GLib.SeekType.SET, null);
      const b = st.read_bytes(n, null).toArray();
      st.close(null);
      let spitze = 0;
      for (let i = 0; i + 1 < b.length; i += 2) { let v = b[i] | (b[i + 1] << 8); if (v & 0x8000) v -= 0x10000; const a = Math.abs(v); if (a > spitze) spitze = a; }
      const db = 20 * Math.log10(Math.max(spitze, 1) / 32768);
      return Math.max(0, Math.min(1, (db + 60) / 60));
    } catch { return null; }
  };
  const halt = () => { if (proc) { try { proc.send_signal(2); } catch { proc.force_exit(); } } };
  const fertig = () => { if (uhr) GLib.source_remove(uhr); uhr = 0; proc = null; pegel.opacity = 0; auf.icon_name = 'media-record-symbolic'; auf.tooltip_text = 'Aufnehmen'; k.beschaeftigt(false); };
  auf.connect('clicked', () => {
    if (proc) { halt(); return; }
    if (!prog) return;
    fe.stoppe?.();
    try { proc = Gio.Subprocess.new([...prog, pfad], Gio.SubprocessFlags.STDERR_PIPE); }
    catch (e) { k.problem(`Das Mikrofon ließ sich nicht öffnen. ${messageOf(e)}`); return; }
    k.problem(null);
    startZeit = Date.now(); sek = 0;
    auf.icon_name = 'media-playback-stop-symbolic'; auf.tooltip_text = 'Stopp';
    hoer.sensitive = neu.sensitive = nimm.sensitive = false;
    zustand.label = 'Aufnahme läuft …';
    k.beschaeftigt(true, halt);
    uhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
      sek = (Date.now() - startZeit) / 1000; anzeige.label = formatDuration(sek);
      const w = liesPegel();
      if (w !== null) { pegel.value = w; pegel.opacity = 1; }
      if (sek >= MAX_RECORDING_SEC) halt();
      return true;
    });
    const p = proc;
    p.wait_async(null, () => {
      const err = (() => { try { const [, , e] = p.communicate_utf8(null, null); return e; } catch { return ''; } })();
      fertig();
      const da = GLib.file_test(pfad, GLib.FileTest.EXISTS) && sek > 0.5;
      if (!da) { k.problem(`Das Mikrofon ließ sich nicht öffnen. ${err?.trim() ?? ''}`); zustand.label = ''; return; }
      zustand.label = `${formatDuration(sek)}`;
      hoer.sensitive = neu.sensitive = nimm.sensitive = true;
    });
  });
  hoer.connect('clicked', () => fe.spiele(pfad, hoer));
  neu.connect('clicked', () => { fe.stoppe?.(); anzeige.label = '0:00'; hoer.sensitive = neu.sensitive = nimm.sensitive = false; zustand.label = ''; });
  nimm.connect('clicked', () => {
    fe.stoppe?.();
    try {
      const [, bytes] = GLib.file_get_contents(pfad);
      const wav = new Blob([bytes], { type: 'audio/wav' });
      const file = recordingFileName(name.text.trim() || 'Aufnahme');
      k.zu();
      takeRecording(wav, file, nr).catch((e) => fe.meldung(`Die Aufnahme ließ sich nicht übernehmen: ${messageOf(e)}`));
      hinzufuegen(fe, nr);
    } catch (e) { k.problem(`Die Aufnahme ließ sich nicht übernehmen: ${messageOf(e)}`); }
  });
  k.d.connect('closed', () => { halt(); });
  k.zeige();
}

/** Fehlende Cover suchen: alle Ordner ohne Cover auf einmal (wie BulkCoverDialog.tsx in 0.7.4). Gespeichert wird erst bei „Übernehmen“. */
export function alleCoverDialog(fe, nur?: number[]) {
  let zeilen = newRows(coverlessOnCard(nur));
  const k = dialog(fe, 'Fehlende Cover suchen', 640); // ohne feste Höhe (Audit 0.4.5, L11)
  const g = k.gruppe();
  const fs = fortschritt(g);
  const liste = k.gruppe();
  const ui = new Map();
  let suche: AbortController | null = null, laden: AbortController | null = null;
  /** Liefert, ob das Bild kam. */
  const holeBild = (url, ziel) => coverFetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject())).then((ab) => { const t = textur(new Uint8Array(ab)); if (t) ziel.paintable = t; return !!t; }).catch(() => false);
  const zeile = (nr) => zeilen.find((r) => r.target.folder === nr);
  // Hat der Ordner inzwischen ein Cover (z. B. von der Suche im Hintergrund), gilt er als gespeichert (Audit R2, Cover 3).
  const hatCover = (nr) => { const s = card.peek(); const e = s?.catalog?.folders[folderName(nr)]; return !!(e?.cover && s.covers?.has(e.cover)); };
  const schonVersorgt = () => { for (const r of zeilen) if (!r.saved && hatCover(r.target.folder)) aendern(r.target.folder, (x) => ({ ...x, saved: true, checked: false, error: undefined })); };
  const aendern = (nr, fn) => { zeilen = zeilen.map((r) => (r.target.folder === nr ? fn(r) : r)); zeigen(nr); knoepfe(); };
  for (const r of zeilen) {
    const nr = r.target.folder;
    const e = new Adw.ExpanderRow({ title: `${folderName(nr)}  ${r.target.title}`, use_markup: false, enable_expansion: false });
    const bild = fe.festesBild({ css_classes: ['card'] }, 56, 56);
    const haken = new Gtk.CheckButton({ valign: Gtk.Align.CENTER, sensitive: false });
    haken.connect('toggled', () => { const z = zeile(nr); if (z && z.checked !== haken.active) aendern(nr, (x) => setChecked(x, haken.active)); });
    e.add_prefix(haken); e.add_prefix(bild);
    // Mindestens zwei Bilder je Zeile: mit drei wäre der Dialog bei 390 breiter als das Fenster (Audit R1, Layout 2).
    const fb = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, min_children_per_line: 2, max_children_per_line: 6, column_spacing: 8, row_spacing: 8, homogeneous: true, margin_top: 8, margin_bottom: 8, margin_start: 8, margin_end: 8 });
    e.add_row(fb);
    liste.add(e);
    e.connect('notify::expanded', () => { const u = ui.get(nr); if (u) u.offen = e.expanded; });
    ui.set(nr, { e, bild, haken, fb, gezeigt: '', offen: false });
  }
  const STATUS = { waiting: '', searching: 'Suche …', nothing: 'Nichts gefunden', failed: 'Keine Antwort, noch einmal suchen', noName: 'Name zu ungenau', stopped: 'Angehalten' };
  const zeigen = (nr) => {
    const r = zeile(nr), u = ui.get(nr);
    const hit = chosenCandidate(r);
    u.e.subtitle = r.saved ? 'Gespeichert' : r.error ?? (r.status === 'found' ? [hit?.title, hit?.artist].filter(Boolean).join(' · ') + (needsLook(r) ? ' (unsicher)' : '') : STATUS[r.status] ?? '');
    u.haken.sensitive = !r.saved && !!hit; if (u.haken.active !== r.checked) u.haken.active = r.checked;
    // Ein Vorschlag ohne ladbares Bild fliegt raus, der nächste rückt nach (Audit R2, Cover 3).
    if (hit && hit.thumbUrl !== u.bildUrl) {
      u.bildUrl = hit.thumbUrl;
      holeBild(hit.thumbUrl, u.bild).then((ok) => { if (!ok && chosenCandidate(zeile(nr))?.id === hit.id && !zeile(nr).saved) { u.bildUrl = ''; aendern(nr, (x) => dropCandidate(x, hit.id)); } });
    }
    const auf = r.candidates.length > 1 && !r.saved;
    if (auf !== u.e.enable_expansion) { const war = u.e.expanded; u.e.enable_expansion = auf; u.e.expanded = auf && war && u.offen; }
    const key = r.candidates.map((c) => c.id).join();
    if (key !== u.gezeigt) {
      u.gezeigt = key;
      let c; while ((c = u.fb.get_first_child())) u.fb.remove(c);
      for (const h of r.candidates) {
        const b = new Gtk.Button({ css_classes: ['flat'], visible: false, tooltip_text: [h.title, h.artist].filter(Boolean).join(' – ') });
        const p = fe.festesBild({ css_classes: ['card'] }, 88, 88);
        b.set_child(p);
        holeBild(h.thumbUrl, p).then((ok) => { b.visible = ok; });
        b.connect('clicked', () => { aendern(nr, (x) => pickCandidate(x, h.id)); u.e.expanded = false; });
        u.fb.append(b);
      }
    }
  };
  const suchen = async () => {
    suche?.abort(); const ctl = (suche = new AbortController());
    los.sensitive = false; k.problem(null);
    // Die Suche im Hintergrund fragt dieselben Dienste (iTunes nur alle 3 s): solange anhalten (Audit R2, Cover 3).
    stopAutoCovers();
    try {
      // Mehr Suchen gleichzeitig (Audit R2, Cover 3: 47 Ordner brauchten 6 Minuten); schon versorgte Ordner überspringen.
      await runBulkSearch(zeilen.filter((r) => !r.saved).map((r) => r.target), {
        signal: ctl.signal,
        concurrency: Math.max(SEARCH_CONCURRENCY, 8),
        search: (query, signal, target) => (hatCover(target.folder) ? Promise.resolve({ candidates: [], warnings: [] }) : searchCovers(query, { fetchFn: coverFetch, ...searchOptionsFor(target, signal) })),
        onStart: (nr) => aendern(nr, (r) => withStatus(r, 'searching')),
        onResult: (nr, res) => { if (!ctl.signal.aborted) { aendern(nr, (r) => (hatCover(nr) ? { ...withResult(r, res), saved: true, checked: false } : withResult(r, res))); const p = searchProgress(zeilen); fs.zeige(`${p.done} von ${p.total}`, p.done / Math.max(1, p.total)); } },
      });
      fs.weg();
    } catch (e) {
      fs.weg();
      if (suche !== ctl) return;
      zeilen = zeilen.map((r) => (r.status === 'waiting' || r.status === 'searching' ? withStatus(r, 'stopped') : r));
      for (const r of zeilen) zeigen(r.target.folder);
      if (e instanceof UnreachableError) k.problem(e.message);
      else if (!isAbortError(e)) k.problem('Die Suche hat nicht geklappt.');
    }
    los.sensitive = true; // bleibt „Suchen“: „Noch einmal suchen“ ist bei 390 zu breit (Audit R1, Layout 2)
  };
  const knoepfe = () => { const n = rowsToSave(zeilen).length; ok.sensitive = n > 0 && !laden; ok.label = n > 1 ? `${n} übernehmen` : 'Übernehmen'; };
  const los = k.knopf('Suchen', false, () => void suchen());
  k.knopf('Abbrechen', false, () => k.zu());
  const ok = k.knopf('Übernehmen', true, async () => {
    schonVersorgt();
    const wahl = rowsToSave(zeilen);
    if (!wahl.length) { knoepfe(); if (zeilen.every((r) => r.saved || !r.checked)) k.zu(); return; }
    const ctl = (laden = new AbortController());
    let fehlgeschlagen = 0;
    ok.sensitive = false; k.beschaeftigt(true, () => ctl.abort());
    const fertig = [];
    let i = 0;
    await inPool(wahl, SEARCH_CONCURRENCY, async (r) => {
      const nr = r.target.folder;
      try {
        const h = chosenCandidate(r);
        const blob = await downloadCoverImage(h, { fetchFn: coverFetch, signal: ctl.signal });
        const img = await normalizeCover(blob, blob.type || 'image/jpeg');
        fertig.push({ folder: nr, data: img.data, mimeType: img.mimeType, source: QUELLE[h.source] });
      } catch (e) { if (!ctl.signal.aborted) { fehlgeschlagen++; aendern(nr, (x) => ({ ...x, checked: false, error: `Bild lässt sich nicht laden: ${messageOf(e)}` })); } }
      fs.zeige(`Laden … ${++i} von ${wahl.length}`, i / wahl.length);
    }).catch(() => undefined);
    fs.weg();
    if (!ctl.signal.aborted && fertig.length) {
      try {
        // Ordner, die die tonuino-studio.json noch nicht kennt, erst eintragen (Audit R2, Cover 1).
        const s0 = card.peek();
        const neu = s0?.catalog ? fertig.map((x) => x.folder).filter((n) => !s0.catalog.folders[folderName(n)] && s0.scan?.folders.some((f) => f.number === n)) : [];
        if (neu.length) await updateCatalog((cc) => { for (const n of neu) cc.folders[folderName(n)] ??= emptyEntry(n); }, { touchFolders: neu });
        const gespeichert = new Set(await setCoversAnywhere(fertig.sort((a, b) => a.folder - b.folder), { onlyMissing: true }));
        for (const nr of gespeichert) aendern(nr, (x) => ({ ...x, saved: true, checked: false, error: undefined }));
        schonVersorgt();
        const ohne = fertig.filter((x) => !gespeichert.has(x.folder) && !zeile(x.folder)?.saved);
        for (const x of ohne) aendern(x.folder, (r) => ({ ...r, error: 'Nicht gespeichert: Der Ordner fehlt auf der SD-Karte.' }));
        if (gespeichert.size) fe.meldung(gespeichert.size === 1 ? '1 Cover gespeichert' : `${gespeichert.size} Cover gespeichert`);
        if (ohne.length) { fehlgeschlagen += ohne.length; k.problem(ohne.length === 1 ? 'Ein Cover ließ sich nicht speichern.' : `${ohne.length} Cover ließen sich nicht speichern.`); }
      } catch (e) { fehlgeschlagen++; k.problem(`Die Cover ließen sich nicht speichern: ${messageOf(e)}`); }
    }
    laden = null; k.beschaeftigt(false); knoepfe();
    if (!ctl.signal.aborted && !fehlgeschlagen && zeilen.every((r) => r.saved || !r.checked)) k.zu();
  });
  for (const r of zeilen) zeigen(r.target.folder);
  knoepfe();
  if (!zeilen.length) { g.add(new Adw.StatusPage({ icon_name: 'emblem-ok-symbolic', title: 'Alle Ordner haben ein Cover', css_classes: ['compact'] })); los.visible = false; ok.visible = false; }
  // Cover, die nebenher dazukommen, gleich als „Gespeichert“ zeigen.
  let warten = 0;
  const ab = effect(() => { card.value; if (!warten) warten = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { warten = 0; schonVersorgt(); knoepfe(); return GLib.SOURCE_REMOVE; }); });
  k.d.connect('closed', () => { suche?.abort(); laden?.abort(); ab(); if (warten) GLib.source_remove(warten); warten = 0; });
  k.zeige();
  if (zeilen.some((r) => r.target.query)) void suchen();
}
