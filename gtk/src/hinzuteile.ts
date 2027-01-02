// Teile für „Titel hinzufügen“ (hinzufuegen.ts): Anhören, Cover, Zuschneiden, Zusammenfügen, Schnitte eines ganzen
// Albums in einer Datei, Namen suchen, Folgen-Planung und die Stelle im Ordner. Die Logik kommt
// (session.ts placeNewTitles).
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { card, plat, runRepair, settings, updateCatalog } from '../../src/app/state';
import { formatBytes, formatDuration, plural } from '../../src/app/format';
import { cardChangeLines } from '../../src/core/tonuino/movetracks';
import { freeFolderNumbers, folderName, MAX_TRACKS } from '../../src/core/tonuino/sd';
import { planReorder } from '../../src/core/tonuino/repair';
import { folderRoom, rangeName } from '../../src/core/tonuino/episodes';
import { hasAlbumCuts, isPlayableAsIs } from '../../src/core/library/grouping';
import { extensionOf } from '../../src/core/library/tags';
import { albumCutsOf, cutsForStarts, guessShopCuts, kindOfAlbum, missingPiecesNote, planShopCuts, SEARCH_SEC, wholeAlbumCandidate, wholeAlbumQueries } from '../../src/core/library/albumcut';
import { cleanDownloadName } from '../../src/core/library/releasename';
import { isNamelessTitle, looksBrokenTitleCase, recase, tidyName } from '../../src/core/library/tidy';
import { lookupAlbumTracks, lookupCoverAlbum, lookupWholeAlbum, titlesFromMatch, wholeAlbumParts } from '../../src/core/library/tracklookup';
import { buildFolderQuery, lookupFailureMessage } from '../../src/core/stickers/bulkcover';
import { searchCovers, downloadCoverImage, keepShownOrder } from '../../src/core/stickers/coversearch';
import { isAbortError } from '../../src/core/stickers/image';
import { normalizeCover } from '../../src/ui/image';
import { insertAt } from '../../src/features/add/musik';
import { cueFor, measurementOf, rememberMeasured, setShopAnswer, shopAnswers } from '../../src/features/add/wholeAlbum';
import { gatherInto, plannedRanges, session, setCoverFor, shownTitle, spreadOut, trackCountOf, trimPendingProblem, trimTracks, untrimTrack, updateAlbum, updateTracks, waitingFolders, type ImportAlbum } from '../../src/features/add/session';
import { resetServiceHealth } from '../../src/core/covers/net';
import { bildEndungen, textur } from './bilder';
import { coverFetch } from './fachdialoge';
import type { CardKey } from '../../src/app/cardkey';
import { grundFuer, zurKarte } from './kartenwechsel';
import { klangDa, klangDialog } from './klang';
import { soundAheadOf, soundFile, soundSource, soundTracks } from '../../src/features/add/soundAhead';
import type { SoundRun } from '../../src/core/library/soundlookup';
import { isPlaceholderTitle } from '../../src/core/tonuino/series';
import { effect } from '@preact/signals';
import { beimWeg, enterDrueckt, schliessFrage, VERWERFEN } from './weg';
import { schnittFlaeche, wellenDaten } from './wellenschnitt';
import type { CoverKind } from '../../src/core/stickers/coversearch';

export const nr2 = (n: number) => String(n).padStart(2, '0');
export const fehlerText = (e: any) => (e instanceof Error ? e.message : typeof e === 'string' ? e : e?.message ?? String(e));
const kurz = (t: string, max = 34) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);
const QUELLE = { itunes: 'iTunes', deezer: 'Deezer', musicbrainz: 'MusicBrainz' };

// ---------- Anhören ----------

/** Dateien ohne Pfad (zugeschnitten, zusammengefügt: nur im Speicher) liegen zum Anhören kurz in /tmp. */
const temp = new WeakMap<object, string>();
const tempListe = new Set<string>();
let tempNr = 0;
async function hoerPfad(src): Promise<string> {
  // Ein Name, der kein UTF-8 ist, kommt als Adresse (siehe pfadVon in dienst.ts): der Spieler bekommt eine Kopie.
  if (src.path && !src.path.startsWith('file://')) return src.path;
  const da = temp.get(src);
  // Beim Schließen des Dialogs gelöscht, die Auswahl aber noch da: neu anlegen.
  if (da && GLib.file_test(da, GLib.FileTest.EXISTS)) return da;
  const bytes = await src.read(0, src.size);
  const p = GLib.build_filenamev([GLib.get_tmp_dir(), `tonuino-hinzu-${GLib.get_monotonic_time()}-${tempNr++}.${extensionOf(src.name) || 'mp3'}`]);
  GLib.file_set_contents(p, bytes);
  temp.set(src, p); tempListe.add(p);
  return p;
}
/** Beim Schließen des Dialogs: Probedateien löschen. */
export function hoerAufraeumen() { for (const p of tempListe) GLib.unlink(p); tempListe.clear(); }

/** Spielt `src` ab `ab()` Sekunden; derselbe Knopf hält wieder an. Ein anderer Knopf auf dieselbe Datei springt dorthin. */
export function hoerKnopf(f: Fenster, src, tip = 'Anhören', ab?: () => number) {
  const b = new Gtk.Button({ icon_name: 'media-playback-start-symbolic', tooltip_text: tip, css_classes: ['flat', 'circular'], valign: Gtk.Align.CENTER });
  b.connect('clicked', async () => {
    try {
      const pfad = await hoerPfad(typeof src === 'function' ? src() : src);
      if (f.spielerPfad === pfad && f.spielerKnopf !== b) f.stoppe();
      f.spiele(pfad, b, ab?.() ?? 0);
    } catch (e) { f.meldung(`Anhören geht nicht: ${fehlerText(e)}`, { fehler: true }); }
  });
  return b;
}

// ---------- Cover ----------

/** „Cover suchen“ für ein Album vor dem Übertragen: das Bild wartet beim Album und kommt mit ihm auf die Karte. */
export function coverSuchen(f: Fenster, a: ImportAlbum) {
  // Kurz halten: „, gelesen von …“ und Untertitel des Interpreten („OHRKA – Hörabenteuer für Kinder“) verderben die Suche.
  const titel = a.title.replace(/,?\s*(vor)?(gelesen|erzählt|gesprochen) von\b.*$/i, '').trim() || a.title;
  const wer = a.artist?.split(/\s+[–—-]\s+/)[0];
  const query = (buildFolderQuery({ title: titel, artist: wer }) || titel).replace(/\b(Diverse|Verschiedene) Interpreten\b|\bVarious Artists\b/gi, '').replace(/\s+/g, ' ').trim();
  const d = new Adw.Dialog({ title: 'Cover suchen', content_width: 640, content_height: 640 });
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const fehler = new Adw.Banner({ revealed: false });
  tv.add_top_bar(fehler);
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 10, margin_top: 12, margin_bottom: 12, margin_start: 12, margin_end: 12 });
  const zeile = new Gtk.Box({ spacing: 8 });
  const feld = new Gtk.SearchEntry({ text: query, placeholder_text: 'Titel oder Interpret', hexpand: true });
  feld.connect('stop-search', () => { if (feld.text) feld.text = ''; else d.close(); });
  const los = new Gtk.Button({ label: 'Suchen' });
  zeile.append(feld); zeile.append(los); // Kassetten-Cover raus
  box.append(zeile);
  const status = new Gtk.Label({ wrap: true, xalign: 0, css_classes: ['dim-label'], visible: false });
  box.append(status);
  const treffer = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, min_children_per_line: 2, max_children_per_line: 5, column_spacing: 8, row_spacing: 8, homogeneous: true, valign: Gtk.Align.START });
  box.append(treffer);
  const recht = new Gtk.Label({ label: 'Nur für eigene Karten.', wrap: true, xalign: 0, css_classes: ['dim-label', 'caption'] });
  box.append(recht);
  const scroll = new Gtk.ScrolledWindow({ child: box, vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER });
  tv.set_content(scroll);
  const fuss = new Gtk.Box({ spacing: 8, halign: Gtk.Align.END, margin_start: 12, margin_end: 12, margin_top: 8, margin_bottom: 12 });
  const datei = new Gtk.Button({ label: 'Bild aus Datei wählen …' });
  const abbr = new Gtk.Button({ label: 'Abbrechen' });
  fuss.append(datei); fuss.append(abbr);
  tv.add_bottom_bar(fuss);
  d.set_child(tv);
  let suche: AbortController | null = null, laden: AbortController | null = null, gezeigt = [];
  const problem = (t: string | null) => { fehler.title = t ?? ''; fehler.revealed = !!t; };
  const nimm = async (input, mime: string, source: string, kind?: CoverKind, hit?) => {
    const img = await normalizeCover(input, mime);
    setCoverFor(a.id, { data: img.data, mimeType: img.mimeType }, { source, kind, hit });
    d.close();
  };
  const kachel = (h) => {
    const b = new Gtk.Button({ css_classes: ['flat'], tooltip_text: [h.title, h.artist].filter(Boolean).join(' – ') });
    const v = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
    const p = f.festesBild({ css_classes: ['card'] }, 104, h.edition ? 140 : 104);
    v.append(p);
    v.append(new Gtk.Label({ label: h.title, ellipsize: 3, max_width_chars: 14, css_classes: ['caption-heading'] }));
    v.append(new Gtk.Label({ label: [h.artist, h.year].filter(Boolean).join(' · '), ellipsize: 3, max_width_chars: 14, css_classes: ['caption', 'dim-label'] }));
    b.set_child(v);
    b.connect('clicked', async () => {
      laden?.abort(); const ctl = (laden = new AbortController());
      treffer.sensitive = false; problem(null);
      try {
        const blob = await downloadCoverImage(h, { fetchFn: coverFetch, signal: ctl.signal });
        if (!ctl.signal.aborted) await nimm(blob, blob.type || 'image/jpeg', QUELLE[h.source] ?? h.source, h.edition ? 'cassette' : 'cd', { id: h.id, edition: h.edition });
      } catch (e) { if (!ctl.signal.aborted && !isAbortError(e)) problem(`Das Bild lässt sich nicht laden: ${fehlerText(e)}`); }
      treffer.sensitive = true;
    });
    return { b, p };
  };
  const zeige = (liste, fertig: boolean, warnungen: string[]) => {
    gezeigt = keepShownOrder(gezeigt, liste);
    for (let k = treffer.get_first_child(); k;) { const n = k.get_next_sibling(); treffer.remove(k); k = n; }
    for (const h of gezeigt) {
      const { b, p } = kachel(h);
      const kind = new Gtk.FlowBoxChild({ child: b, visible: false });
      treffer.append(kind);
      coverFetch(h.thumbUrl).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((ab) => { const t = textur(new Uint8Array(ab)); if (t) { p.paintable = t; kind.visible = true; } }).catch(() => undefined);
    }
    status.label = warnungen.length ? warnungen.join('\n') : !fertig ? 'Suche läuft …' : gezeigt.length ? '' : 'Nichts gefunden.';
    status.visible = !!status.label;
  };
  const suchen = async () => {
    suche?.abort(); const ctl = (suche = new AbortController());
    const kind = 'cd';
    gezeigt = []; zeige([], false, []);
    resetServiceHealth(); // bewusst gesucht: auch Dienste fragen, die eben nicht antworteten
    try {
      const r = await searchCovers({ query: feld.text }, { fetchFn: coverFetch, signal: ctl.signal, kind });
      if (!ctl.signal.aborted) zeige(r.candidates, true, [...r.warnings, ...(r.notes ?? [])]);
    } catch (e) { if (!isAbortError(e) && !ctl.signal.aborted) zeige([], true, [`Suche ging nicht: ${lookupFailureMessage(e)}`]); }
  };
  feld.connect('activate', () => void suchen());
  los.connect('clicked', () => void suchen());
  datei.connect('clicked', async () => {
    try {
      const [q] = await plat().pickFiles({ multiple: false, extensions: bildEndungen(['jpg', 'jpeg', 'png', 'webp']) });
      if (!q) return;
      const ext = extensionOf(q.name);
      await nimm(q.blob ?? (await q.read(0, q.size)), ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg', 'Datei');
    } catch (e) { problem(`Das Bild passt nicht: ${fehlerText(e)}`); }
  });
  abbr.connect('clicked', () => d.close());
  d.connect('closed', () => { suche?.abort(); laden?.abort(); });
  d.present(f.win);
  if (query) void suchen();
}

// ---------- Zuschneiden vor dem Übertragen ----------

/** Zuschneiden, bevor der Titel auf die Karte kommt (wie TrimPendingDialog): dieselbe Fläche mit Wellenbild wie im Fach. */
export async function zuschneiden(f: Fenster, a: ImportAlbum, t) {
  const p = trimPendingProblem(a, t);
  if (p) { f.meldung(`${p.title}. ${p.text}`); return; }
  const [{ scanMp3 }, { sameEndsFor, planTrimEdit }] = await Promise.all([import('../../src/core/audio/mp3frames'), import('../../src/core/audio/trimedit')]);
  const original = t.trimmed?.source ?? t.source;
  let idx, welle = null;
  try {
    const { FrameLevels } = await import('../../src/core/audio/mp3levels');
    const pegel = new FrameLevels();
    idx = await scanMp3(original, { onFrame: pegel.onFrame });
    try { welle = wellenDaten(pegel.power(), pegel.frameSec); } catch { welle = null; }
  } catch (e) { f.meldung(`Zuschneiden geht nicht: ${fehlerText(e)}`, { fehler: true }); return; }
  const lang = idx.durationSec;
  const d = new Adw.Dialog({ title: 'Zuschneiden', content_width: 760, content_height: 620, width_request: 360, height_request: 300 });
  const seite = new Adw.PreferencesPage();
  const g = new Adw.PreferencesGroup({ title: kurz(t.title || t.source.name, 48), description: `${formatDuration(lang)} lang` });
  seite.add(g);
  const andere = a.tracks.filter((x) => x !== t && !trimPendingProblem(a, x));
  const alle = new Adw.SwitchRow({ title: 'Bei allen Titeln gleich', visible: andere.length > 0, subtitle_lines: 0 });
  const fehler = new Adw.Banner({ revealed: false });
  const fuss = new Gtk.Box({ spacing: 8, halign: Gtk.Align.END, margin_start: 12, margin_end: 12, margin_top: 8, margin_bottom: 12 });
  const abbr = new Gtk.Button({ label: 'Abbrechen' });
  const los = new Gtk.Button({ label: 'Übernehmen', css_classes: ['suggested-action'] });
  fuss.append(abbr); fuss.append(los);
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.add_top_bar(fehler); tv.set_content(seite); tv.add_bottom_bar(fuss);
  d.set_child(tv);
  const neu = (e) => {
    const plan = planTrimEdit(idx, e);
    const gleich = !!plan && plan.parts.length === 1 && plan.parts[0].startFrame === 0 && plan.parts[0].endFrame >= idx.frameCount;
    fehler.title = plan ? '' : 'Dann bliebe nichts übrig.'; fehler.revealed = !plan;
    // Ganz ohne Schnitt geht es nur, um einen früheren Schnitt zurückzunehmen.
    los.sensitive = !!plan && (!gleich || !!t.trimmed);
    los.label = plan && !gleich ? `Übernehmen (${formatDuration(plan.durationSec)})` : 'Übernehmen';
    alle.sensitive = !e.cuts.length;
    alle.subtitle = e.cuts.length ? 'Geht nur ohne herausgeschnittene Stücke' : '';
    if (e.cuts.length) alle.active = false;
  };
  const flaeche = schnittFlaeche(f, { seite, g, d, lang, start: t.trimmed?.edit, welle, pfad: () => hoerPfad(original), neu });
  const g2 = new Adw.PreferencesGroup(); g2.add(alle); seite.add(g2);
  let ctl: AbortController | null = null;
  abbr.connect('clicked', () => { ctl?.abort(); d.close(); });
  los.connect('clicked', async () => {
    f.stoppeWenn?.((p) => f.nichtAufKarte(p));
    const e = flaeche.edit();
    const edits = new Map([[t.source, e]]);
    if (alle.active && !e.cuts.length) for (const x of andere) edits.set(x.source, sameEndsFor(e, lang, x.trimmed?.info?.durationSec ?? x.info?.durationSec ?? lang));
    ctl = new AbortController();
    los.sensitive = false; flaeche.sensitiv(false); los.label = 'Schneiden …';
    try {
      const r = await trimTracks(a.id, edits, { signal: ctl.signal, onProgress: (n, von) => { los.label = `Schneiden … ${n} von ${von}`; } });
      d.close();
      if (r.skipped.length) f.meldung(`Nicht zugeschnitten: ${r.skipped.slice(0, 3).map((x) => `„${x}“`).join(', ')}${r.skipped.length > 3 ? ' und weitere' : ''}`, { fehler: true });
    } catch (er) {
      if (ctl.signal.aborted || isAbortError(er)) return;
      fehler.title = `Zuschneiden ging nicht: ${fehlerText(er)}`; fehler.revealed = true;
      flaeche.sensitiv(true); neu(flaeche.edit());
    }
  });
  d.present(f.win);
}

export { untrimTrack };

// ---------- Titel zusammenfügen (Zusatzfunktion „Titel zusammenfügen“) ----------

/** Mehrere Titel des Albums werden vor dem Übertragen ein Titel (mp3join im Kern). */
export function zusammenfuegen(f: Fenster, a: ImportAlbum) {
  const d = new Adw.Dialog({ title: 'Titel zusammenfügen', content_width: 560, content_height: 620 });
  const seite = new Adw.PreferencesPage();
  const ng = new Adw.PreferencesGroup();
  const name = new Adw.EntryRow({ title: 'Name des neuen Titels' });
  ng.add(name);
  seite.add(ng);
  const g = new Adw.PreferencesGroup({ title: 'Titel wählen', description: 'In der Reihenfolge der Liste.' });
  seite.add(g);
  const gewaehlt = new Set();
  const haken = [];
  a.tracks.forEach((t, i) => {
    const r = new Adw.ActionRow({ title: t.title || t.source.name, subtitle: `${i + 1} · ${formatDuration(t.info?.durationSec)}`, use_markup: false, activatable: true });
    const c = new Gtk.CheckButton({ valign: Gtk.Align.CENTER });
    r.add_prefix(c); r.set_activatable_widget(c);
    c.connect('toggled', () => { c.active ? gewaehlt.add(t.source) : gewaehlt.delete(t.source); neu(); });
    haken.push(c);
    g.add(r);
  });
  const fehler = new Adw.Banner({ revealed: false });
  const fuss = new Gtk.Box({ spacing: 8, halign: Gtk.Align.END, margin_start: 12, margin_end: 12, margin_top: 8, margin_bottom: 12 });
  const balken = new Gtk.ProgressBar({ hexpand: true, valign: Gtk.Align.CENTER, visible: false });
  const abbr = new Gtk.Button({ label: 'Abbrechen' });
  const los = new Gtk.Button({ label: 'Zusammenfügen', css_classes: ['suggested-action'], sensitive: false });
  enterDrueckt(name, () => los);
  fuss.append(balken); fuss.append(abbr); fuss.append(los);
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.add_top_bar(fehler); tv.set_content(seite); tv.add_bottom_bar(fuss);
  d.set_child(tv);
  const gewaehlteTitel = () => a.tracks.filter((t) => gewaehlt.has(t.source));
  function neu() {
    const w = gewaehlteTitel();
    los.sensitive = w.length >= 2;
    los.label = w.length >= 2 ? `${w.length} Titel zusammenfügen` : 'Zusammenfügen';
    if (w.length && !name.text.trim()) name.text = w[0].title;
  }
  let ctl: AbortController | null = null;
  abbr.connect('clicked', () => { ctl?.abort(); d.close(); });
  los.connect('clicked', async () => {
    const w = gewaehlteTitel();
    if (w.length < 2) return;
    f.stoppeWenn?.((p) => f.nichtAufKarte(p));
    ctl = new AbortController();
    los.sensitive = false; seite.sensitive = false; balken.visible = true; balken.fraction = 0;
    fehler.revealed = false;
    try {
      const [{ mergeMp3Files }, { scanMp3 }, { fileSource }] = await Promise.all([import('../../src/core/audio/mp3join'), import('../../src/core/audio/mp3frames'), import('../../src/core/audio/source')]);
      const titel = name.text.trim() || w[0].title;
      const merged = await mergeMp3Files(plat().audio, w.map((t) => t.source), {
        tags: { title: titel, artist: a.artist, album: a.title },
        bitrateKbps: settings.value.bitrateKbps,
        signal: ctl.signal,
        onProgress: (x) => { balken.fraction = x; },
      });
      // Ohne Nummer im Namen und in den Tags: sonst sähe die Liste danach Lücken (numberGaps).
      const src = fileSource(merged.blob, `${titel.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Titel'}.mp3`);
      const durationSec = (await scanMp3(src, { signal: ctl.signal })).durationSec;
      const neuerTitel = { source: src, title: titel, info: { ...(w[0].info ?? {}), durationSec, codec: 'mp3', mp3Check: undefined, cutOffOfSec: undefined, chapters: undefined, trackNo: undefined, trackOf: undefined, discNo: undefined }, origin: w[0].origin };
      const weg = new Set(w.slice(1).map((t) => t.source));
      updateTracks(a.id, (list) => list.filter((t) => !weg.has(t.source)).map((t) => (t.source === w[0].source ? neuerTitel : t)));
      d.close();
      f.meldung(`${w.length} Titel zusammengefügt`);
    } catch (e) {
      if (ctl.signal.aborted || isAbortError(e)) return;
      fehler.title = `Zusammenfügen ging nicht: ${fehlerText(e)}`; fehler.revealed = true;
      seite.sensitive = true; balken.visible = false; neu();
    }
  });
  d.present(f.win);
}

// ---------- Ganzes Album in einer Datei: an den Titeln teilen ----------

/** "3:14,5": Minuten, Sekunden und Zehntel. */
const schnittZeit = (sec: number) => { const z = Math.round(sec * 10); return `${Math.floor(z / 600)}:${String(Math.floor((z % 600) / 10)).padStart(2, '0')},${z % 10}`; };

/** Schneidet die Datei bei `times` und nimmt, wenn die Liste neu ist, ihren Namen fürs Album. */
function nimmSchnitte(a: ImportAlbum, t, source, titles: string[], times: number[]) {
  const cuts = albumCutsOf(source.from, titles, times);
  updateTracks(a.id, (list) => list.map((x) => (x.source === t.source ? { ...x, albumCuts: cuts } : x)));
  const now = session.value.albums.find((x) => x.id === a.id);
  if (now && !source.final) {
    const named = tidyName(source.album);
    const leftovers = cleanDownloadName(now.title) !== now.title.trim();
    const title = named && (!tidyName(t.info?.album) || leftovers) ? named : recase(now.title, named);
    updateAlbum(a.id, { split: 'tracks', title, artist: now.artist ?? tidyName(source.artist), kind: source.kind ?? now.kind });
  } else updateAlbum(a.id, { split: 'tracks' });
}

const cueGenommen = new WeakSet<object>();
const cueQuelle = (cue) => ({ from: 'Cue-Datei', album: cue.sheet.title, artist: cue.sheet.performer, titles: cue.tracks.map((x, i) => x.title ?? `Titel ${i + 1}`), starts: [0, ...cue.tracks.slice(1).map((x) => x.startSec)], searchSec: SEARCH_SEC.cue });

/** Die eine Datei eines Albums, die ein ganzes Album sein kann und noch nicht an den Titeln geteilt ist. */
function angebotsTitel(a: ImportAlbum) {
  if (a.unchanged || a.tracks.length !== 1) return undefined;
  const t = a.tracks[0];
  if (a.resume?.parts.has(t.source)) return undefined;
  if (a.split === 'tracks' && hasAlbumCuts(t)) return undefined;
  if ((t.info?.chapters?.length ?? 0) > 1) return undefined;
  return cueFor(t.source) || wholeAlbumCandidate(a.tracks) ? t : undefined;
}

const suchen = new Map<object, AbortController>();
/** Sucht die Titelliste im Netz (erst das Album des gewählten Covers, dann nach Namen). */
async function titellisteSuchen(f: Fenster, a: ImportAlbum, t, byClick: boolean, text?: string) {
  if (!t?.info?.durationSec) return;
  suchen.get(t.source)?.abort();
  const c = new AbortController(); suchen.set(t.source, c);
  const total = t.info.durationSec;
  if (byClick) resetServiceHealth();
  const opts = { fetchFn: coverFetch, signal: c.signal };
  const hit = a.coverFrom?.hit;
  setShopAnswer(t.source, { state: 'searching', query: text });
  try {
    const queries = text !== undefined ? [{ album: text }] : wholeAlbumQueries(a.title, t.title, a.artist);
    let found = null;
    if (hit && text === undefined) found = await lookupCoverAlbum(hit, total, opts).catch((e) => (c.signal.aborted ? Promise.reject(e) : null));
    for (const q of found ? [] : queries) { found = await lookupWholeAlbum({ ...q, totalSec: total }, opts); if (found) break; }
    const shown = queries[0] ? [queries[0].artist, queries[0].album].filter(Boolean).join(' – ') : '';
    setShopAnswer(t.source, found ? { state: 'found', album: found } : { state: 'none', query: text ?? shown, tried: hit?.id });
  } catch (e) {
    if (c.signal.aborted || isAbortError(e)) { setShopAnswer(t.source, undefined); return; }
    setShopAnswer(t.source, { state: 'failed', tried: hit?.id });
    if (byClick) f.meldung(`Suche hat nicht geklappt: ${lookupFailureMessage(e)}`, { fehler: true });
  }
}
export function suchenStoppen() { for (const c of suchen.values()) c.abort(); suchen.clear(); }

/**
 * Zeilen für ein Album, dessen eine Datei ein ganzes Album sein kann: Cue-Datei daneben (gleich geteilt), Titelliste im
 * Netz (mit „Fehlende Cover selbst suchen“ von selbst, sonst auf Klick), „Schnitte ansehen“, wenn schon geteilt.
 */
export function schnittZeilen(f: Fenster, a: ImportAlbum): Gtk.Widget[] {
  const out = [];
  // Schon an den Titeln geteilt: die Schnitte ansehen und verschieben.
  const ganz = a.split === 'tracks' ? a.tracks.find(hasAlbumCuts) : undefined;
  if (ganz?.albumCuts && !a.resume?.parts.has(ganz.source)) {
    const cuts = ganz.albumCuts;
    const r = new Adw.ActionRow({ title: `${cuts.tracks.length} Titel laut ${cuts.from === 'Cue-Datei' ? 'Cue-Datei' : cuts.from}`, use_markup: false });
    r.add_prefix(new Gtk.Image({ icon_name: 'edit-cut-symbolic' }));
    const b = new Gtk.Button({ label: 'Schnitte ansehen …', valign: Gtk.Align.CENTER });
    b.connect('clicked', () => schnitteDialog(f, a, ganz, { from: cuts.from, titles: cuts.tracks.map((x) => x.title), starts: cuts.tracks.map((x) => x.startSec), final: true, searchSec: 0 }));
    r.add_suffix(b);
    out.push(r);
  }
  const t = angebotsTitel(a);
  if (!t) return out;
  const cue = cueFor(t.source);
  const total = t.info?.durationSec ?? 0;
  // Eine passende Cue-Datei: gleich dort teilen, einmal (wer danach „An Sprechpausen“ wählt, behält das).
  if (cue && a.split !== 'none' && !cueGenommen.has(t.source)) {
    cueGenommen.add(t.source);
    const src = cueQuelle(cue);
    const times = src.starts.slice(1);
    if (times.length > 0 && times.every((x, i) => x > (i ? times[i - 1] : 0) && (!total || x < total))) { GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { nimmSchnitte(a, t, src, src.titles, times); return false; }); return out; }
  }
  const answer = shopAnswers.value.get(t.source);
  const hit = a.coverFrom?.hit;
  const auto = settings.value.findCovers;
  // Mit „Fehlende Cover selbst suchen“ (die Zustimmung, im Netz zu fragen) einmal von selbst; nach einem gewählten Cover dessen Liste.
  if (!cue && answer?.state !== 'searching' && answer?.state !== 'found') {
    const newHit = !!hit && (answer?.state === 'none' || answer?.state === 'failed') && answer.tried !== hit.id;
    if ((auto && !answer) || (hit && !answer) || newHit) { GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { void titellisteSuchen(f, a, t, false); return false; }); return out; }
  }
  const zeile = (titel: string, knopf: string, tun: () => void, an = true) => {
    const r = new Adw.ActionRow({ title: titel, use_markup: false, title_lines: 0 });
    r.add_prefix(new Gtk.Image({ icon_name: 'edit-cut-symbolic' }));
    const b = new Gtk.Button({ label: knopf, valign: Gtk.Align.CENTER, sensitive: an });
    b.connect('clicked', tun);
    r.add_suffix(b);
    out.push(r);
  };
  if (cue) zeile(`Cue-Datei mit ${cue.tracks.length} Titeln`, 'An den Titeln teilen …', () => schnitteDialog(f, a, t, cueQuelle(cue)));
  else if (answer?.state === 'found') {
    const found = answer.album;
    const part = wholeAlbumParts(total, found.tracks, true)[0] ?? { from: 0, to: found.tracks.length, misfit: 0 };
    const off = Math.round(part.misfit);
    zeile(`„${found.album}“${found.artist ? ` von ${found.artist}` : ''} bei ${found.source}: ${found.tracks.length} Titel${off > 2 ? `, ${formatDuration(off, { long: true })} Unterschied` : ''}`, 'An den Titeln teilen …', () =>
      schnitteDialog(f, a, t, { from: found.source, album: found.album, artist: found.artist, kind: kindOfAlbum(found), titles: found.tracks.map((x) => x.title), starts: [], shop: found.tracks, searchSec: SEARCH_SEC.shop }));
  } else if (answer?.state === 'none' || (answer?.state === 'searching' && answer.query !== undefined)) {
    if (answer.state === 'none') out.push(new Adw.ActionRow({ title: `Keine passende Titelliste (${formatDuration(total, { long: true })})`, title_lines: 0, use_markup: false }));
    const r = new Adw.EntryRow({ title: 'Name des Albums', text: answer.query ?? '', show_apply_button: true, sensitive: answer.state !== 'searching' });
    r.add_prefix(new Gtk.Image({ icon_name: 'system-search-symbolic' }));
    r.connect('apply', () => { if (r.text.trim()) void titellisteSuchen(f, a, t, true, r.text.trim()); });
    out.push(r);
  } else if (answer?.state === 'searching') {
    const r = new Adw.ActionRow({ title: 'Titelliste wird gesucht …' });
    r.add_suffix(new Gtk.Spinner({ spinning: true, valign: Gtk.Align.CENTER }));
    out.push(r);
  } else zeile('Ganzes Album in einer Datei?', 'Titelliste suchen', () => void titellisteSuchen(f, a, t, true));
  return out;
}

const VORLAUF = 3;

/** Die Schnitte vor dem Teilen: je Titel Anfang, Länge, Anhören und ein Feld zum Verschieben. */
function schnitteDialog(f: Fenster, a: ImportAlbum, t, source) {
  const total = t.info?.durationSec ?? 0;
  let titles = [...source.titles];
  let times: number[] | null = source.final ? source.starts.slice(1) : null;
  let missed: boolean[] = [], geaendert = false;
  const d = new Adw.Dialog({ title: 'An den Titeln teilen', content_width: 620, content_height: 640 });
  const seite = new Adw.PreferencesPage();
  const kopf = new Adw.PreferencesGroup({ description: `Liste von ${source.from === 'Cue-Datei' ? 'der Cue-Datei' : source.from}.` });
  seite.add(kopf);
  const liste = new Adw.PreferencesGroup();
  seite.add(liste);
  const fehler = new Adw.Banner({ revealed: false });
  const fuss = new Gtk.Box({ spacing: 8, halign: Gtk.Align.END, margin_start: 12, margin_end: 12, margin_top: 8, margin_bottom: 12 });
  const abbr = new Gtk.Button({ label: 'Abbrechen' });
  const los = new Gtk.Button({ label: 'So teilen', css_classes: ['suggested-action'], sensitive: false });
  fuss.append(abbr); fuss.append(los);
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.add_top_bar(fehler); tv.set_content(seite); tv.add_bottom_bar(fuss);
  d.set_child(tv);
  const ctl = new AbortController();
  const zeilen = [];
  // Keine Sackgasse: ohne passende Liste bleibt „An Sprechpausen teilen“.
  let nurPausen = false;
  const misslungen = (text: string, pausen = true) => { fehler.title = text; fehler.revealed = true; nurPausen = pausen; los.visible = pausen; los.label = 'An Sprechpausen teilen'; los.sensitive = pausen; abbr.label = 'Schließen'; kopf.description = ''; for (const z of zeilen.splice(0)) liste.remove(z); };
  const zeilenTitel = (i: number) => {
    const starts = [0, ...times];
    const at = starts[i];
    const end = i + 1 < starts.length ? starts[i + 1] : total;
    return `${String(i + 1).padStart(2, '0')} · ab ${schnittZeit(at)} · ${formatDuration(end - at)}${missed[i - 1] ? ' · keine Pause gefunden' : ''}`;
  };
  const zeichne = () => {
    for (const z of zeilen.splice(0)) liste.remove(z);
    const starts = [0, ...times];
    titles.forEach((title, i) => {
      const at = starts[i];
      const r = new Adw.EntryRow({ title: zeilenTitel(i), text: title });
      r.connect('changed', () => { titles[i] = r.text; geaendert = true; });
      r.add_prefix(hoerKnopf(f, t.source, i ? `In den Schnitt vor Titel ${i + 1} hören` : 'Den Anfang anhören', () => Math.max(0, (i ? times[i - 1] : 0) - (i ? VORLAUF : 0))));
      if (i > 0) {
        const lo = (i > 1 ? times[i - 2] : 0) + 1, hi = (i < times.length ? times[i] : total) - 1;
        const s = new Gtk.SpinButton({ adjustment: new Gtk.Adjustment({ lower: Math.min(lo, at), upper: Math.max(hi, at), step_increment: 0.5, page_increment: 5, value: at }), digits: 1, valign: Gtk.Align.CENTER, tooltip_text: `Schnitt vor Titel ${i + 1} in Sekunden`, width_chars: 6 });
        // Beide Nachbarn ändern ihre Länge: Anfang und Länge gleich mitziehen.
        s.connect('value-changed', () => { geaendert = true; times[i - 1] = Math.round(s.value * 1000) / 1000; r.title = zeilenTitel(i); if (zeilen[i - 1]) zeilen[i - 1].title = zeilenTitel(i - 1); });
        // Nachbarn begrenzen erst beim Loslassen neu: so springt nichts beim Tippen.
        s.connect('notify::has-focus', () => { if (!s.has_focus) zeichne(); });
        r.add_suffix(s);
      }
      liste.add(r); zeilen.push(r);
    });
    los.sensitive = true;
  };
  if (times) zeichne();
  else {
    const lauf = new Adw.ActionRow({ title: 'Pausen zwischen den Titeln werden gesucht …' });
    const balken = new Gtk.ProgressBar({ valign: Gtk.Align.CENTER, width_request: 160 });
    lauf.add_suffix(balken);
    liste.add(lauf); zeilen.push(lauf);
    (async () => {
      try {
        let analysis = await measurementOf(t.source, (x) => { balken.fraction = x; });
        if (!analysis) { analysis = await plat().audio.analyze(t.source, (x) => { balken.fraction = x; }, ctl.signal); rememberMeasured(t.source, analysis); }
        if (ctl.signal.aborted) return;
        let starts = source.starts, searchSec = source.searchSec, mitVersatz = true;
        if (source.shop) {
          // Nicht sicher (Titel gehen ohne Pause ineinander über): nach den Längen der Liste, jeder Schnitt an der Sprechpause nahe seiner Zeit.
          const sicher = planShopCuts(source.shop, analysis);
          const plan = sicher ?? guessShopCuts(source.shop, analysis.durationSec);
          // Kürzer als die Liste: fehlt ein Titel mitten drin, steht das da.
          const summe = (von: number, bis: number) => source.shop.slice(von, bis).reduce((x, y) => x + (y.durationSec ?? 0), 0);
          const kuerzer = (sek: number) => `Unvollständig: Die Datei ist ${formatDuration(Math.round(sek), { long: true })} kürzer als die Titelliste.`;
          if (!plan) { const fehlt = summe(0, source.shop.length) - total; misslungen(fehlt > 20 ? kuerzer(fehlt) : 'Die Titel der Liste passen nicht zur Länge der Datei.'); return; }
          const fehltNoch = summe(plan.from, plan.to) - total;
          if (fehltNoch > 20) kopf.description = `${kopf.description} ${kuerzer(fehltNoch)}`;
          starts = plan.starts; searchSec = plan.searchSec; mitVersatz = !!sicher;
          titles = titles.slice(plan.from, plan.to);
          const lacks = missingPiecesNote(source.shop, plan);
          if (lacks) kopf.description = `${kopf.description} ${lacks}`;
          if (!sicher) kopf.description = `${kopf.description} Keine deutlichen Pausen zwischen den Titeln: Schnitte nach den Längen der Liste, jeweils an der nächsten Sprechpause.`;
        }
        const cuts = cutsForStarts(starts, analysis, searchSec, mitVersatz);
        if (cuts.length !== titles.length - 1) { misslungen('Die Titel der Liste passen nicht zur Länge der Datei.'); return; }
        times = cuts.map((x) => x.timeSec);
        missed = cuts.map((x) => x.kind !== 'pause');
        zeichne();
      } catch (e) {
        if (ctl.signal.aborted || isAbortError(e)) return;
        misslungen(`Die Datei lässt sich nicht anhören: ${fehlerText(e)}`, false);
      }
    })();
  }
  d.can_close = false;
  d.connect('close-attempt', schliessFrage(d, f.win, () => geaendert && !nurPausen, VERWERFEN()));
  abbr.connect('clicked', () => d.close());
  los.connect('clicked', () => {
    if (nurPausen) { updateAlbum(a.id, { split: 'pauses' }); d.force_close(); return; }
    if (!times) return;
    // Schnitte in Reihenfolge und mit Abstand, wie nudgeCut sie hält.
    const sortiert = [...times].sort((x, y) => x - y);
    if (sortiert.some((x, i) => x <= (i ? sortiert[i - 1] : 0) + 0.5 || x >= total - 0.5)) { fehler.title = 'Zwei Schnitte liegen zu dicht beieinander.'; fehler.revealed = true; return; }
    f.stoppeWenn?.((p) => f.nichtAufKarte(p));
    nimmSchnitte(a, t, source, titles, sortiert);
    d.force_close();
  });
  d.connect('closed', () => ctl.abort());
  d.present(f.win);
}

// ---------- Namen im Netz suchen ----------

export function willNamen(a: ImportAlbum): boolean {
  if (a.append || a.unchanged || !a.tracks.length) return false;
  return a.tracks.some((t) => isNamelessTitle(t.title)) || looksBrokenTitleCase(a.title);
}

/** Titel am Klang erkennen, wenn die Suche nach dem Album nichts findet (wie bei „Titel-Infos bearbeiten“); false, wenn das hier nicht geht. */
function namenAmKlang(f: Fenster, id: string, hinweis: string | undefined, lauf?: SoundRun): boolean {
  const a = session.peek().albums.find((x) => x.id === id);
  if (!a || !klangDa()) return false;
  const datei = soundFile, dran = soundTracks(a);
  if (!dran.length) return false;
  klangDialog(f, {
    ohneKarte: true, lauf: lauf ?? undefined, hinweis,
    titel: dran.map((t) => ({ file: datei(t), durationSec: soundSource(t).durationSec, quelle: () => soundSource(t).source })),
    entwurf: () => ({ artist: { value: a.artist ?? '' }, tracks: a.tracks.map((t, i) => ({ file: datei(t), number: i + 1, writable: true, guessed: !!t.titleAuto, title: { value: isNamelessTitle(t.title) ? '' : t.title } })) }),
    uebernehmen: (l) => {
      const neu = new Map(l.map((v) => [v.file, v.title]));
      updateTracks(id, (list) => list.map((t) => (neu.has(datei(t)) ? { ...t, title: neu.get(datei(t)), titleAuto: false } : t)));
      // Derselbe Interpret bei allen: er fehlt dem Album noch.
      const wer = l[0].artist;
      if (!a.artist && wer && l.length === a.tracks.length && l.every((v) => v.artist === wer)) updateAlbum(id, { artist: wer });
      // Und das Album selbst, wenn es noch „Neues Album“ heißt.
      const album = l.find((v) => v.album)?.album;
      if (album && (isPlaceholderTitle(a.title) || a.title === 'Neues Album')) updateAlbum(id, { title: album });
      f.meldung(`${plural(l.length, 'Titelname', 'Titelnamen')} am Klang erkannt`);
    },
  });
  return true;
}

export function namenZeile(f: Fenster, a: ImportAlbum) {
  const ohne = a.tracks.filter((t) => isNamelessTitle(t.title)).length;
  const r = new Adw.ActionRow({ title: ohne ? (ohne === a.tracks.length ? 'Titel ohne Namen' : `${ohne} Titel ohne Namen`) : 'Titelnamen prüfen', use_markup: false });
  r.add_prefix(new Gtk.Image({ icon_name: 'system-search-symbolic' }));
  const b = new Gtk.Button({ label: 'Im Internet suchen', valign: Gtk.Align.CENTER });
  b.connect('clicked', async () => {
    b.sensitive = false; b.label = 'Sucht …';
    resetServiceHealth();
    try {
      // Ein Album ohne Namen: gleich am Klang, die Albumsuche hätte nichts zum Suchen.
      if (isPlaceholderTitle(a.title) && namenAmKlang(f, a.id, undefined)) return;
      const found = await lookupAlbumTracks({ album: a.title, artist: a.artist, durations: a.tracks.map((t) => t.info?.durationSec) }, { fetchFn: coverFetch });
      if (!found && namenAmKlang(f, a.id, `iTunes und MusicBrainz kennen kein passendes Album „${tidyName(a.title) ?? a.title}“.`)) return;
      if (!found) { f.meldung(`Nichts Passendes gefunden: kein Album „${tidyName(a.title) ?? a.title}“ mit ${a.tracks.length} Titeln in passender Länge`); return; }
      const rows = a.tracks.map((t) => ({ file: t.source.relativePath ?? t.source.name, title: t.title, untitled: isNamelessTitle(t.title), titleAuto: t.titleAuto }));
      const names = new Map(titlesFromMatch(rows, found).map((n) => [n.file, n.title]));
      if (names.size) updateTracks(a.id, (list) => list.map((t) => (names.has(t.source.relativePath ?? t.source.name) ? { ...t, title: names.get(t.source.relativePath ?? t.source.name), titleAuto: true } : t)));
      const title = recase(a.title, found.album);
      if (title !== a.title || (!a.artist && found.artist)) updateAlbum(a.id, { title, artist: a.artist ?? tidyName(found.artist) });
      f.meldung(names.size ? `${plural(names.size, 'Titelname', 'Titelnamen')} von ${found.source}` : `Name von ${found.source}`);
    } catch (e) { if (!isAbortError(e) && !namenAmKlang(f, a.id, 'iTunes und MusicBrainz antworten nicht.')) f.meldung(`Suche hat nicht geklappt: ${lookupFailureMessage(e)}`, { fehler: true }); }
    finally { b.sensitive = true; b.label = 'Im Internet suchen'; }
  });
  r.add_suffix(b);
  // Titel ohne Namen sucht Dudelino von selbst am Klang; gefunden heißt: ansehen und übernehmen.
  const ansehen = new Gtk.Button({ label: 'Vorschläge ansehen', valign: Gtk.Align.CENTER, visible: false });
  ansehen.connect('clicked', () => { const v = soundAheadOf(a); if (v) namenAmKlang(f, a.id, undefined, v.run); });
  r.add_suffix(ansehen);
  beimWeg(r, effect(() => {
    const v = ohne ? soundAheadOf(a) : undefined;
    r.subtitle = !v ? '' : v.found === undefined ? (v.count === 1 ? 'Der Klang wird verglichen …' : `Der Klang wird verglichen … ${Math.min(v.done + 1, v.count)} von ${v.count}`)
      : !v.found ? '' : v.count === 1 ? 'Am Klang erkannt' : `${v.found} von ${v.count} am Klang erkannt`;
    ansehen.visible = !!v?.found; b.visible = !v?.found;
  }));
  return r;
}

// ---------- Folgen-Planung ----------

/**
 * Zusatzfunktion „Mehr als 99 Hörspiele“, und immer, wenn kein Ordner mehr frei ist: Alben als Folgen hintereinander in
 * einen Ordner. Was schon im Ordner ist, behält seine Nummern.
 */
export function folgenGruppe(f: Fenster): Adw.PreferencesGroup | null {
  const s = card.value, sess = session.value, scan = s?.scan;
  if (!scan) return null;
  const albums = sess.albums.filter((a) => a.tracks.length);
  const byFolder = new Map<number, ImportAlbum[]>();
  for (const a of albums) if (a.target) byFolder.set(a.target, [...(byFolder.get(a.target) ?? []), a]);
  const gathered = [...byFolder].filter(([, list]) => list.length > 1 || list.some((a) => a.append));
  const waiting = waitingFolders(scan);
  const existing = scan.folders.filter((x) => !waiting.has(x.number));
  const loose = albums.filter((a) => !a.append && !a.resume && (!a.target || (byFolder.get(a.target)?.length ?? 0) === 1));
  const used = new Set(albums.filter((a) => !a.append).map((a) => a.target));
  const free = freeFolderNumbers(scan).find((n) => !waiting.has(n) && !used.has(n));
  const fresh = [...new Set([...gathered.map(([n]) => n).filter((n) => !scan.folders.some((x) => x.number === n)), ...(loose.find((a) => a.target)?.target ? [loose.find((a) => a.target).target] : free ? [free] : [])])];
  const titleOf = (n: number) => s.catalog?.folders[folderName(n)]?.title ?? `Ordner ${nr2(n)}`;
  const g = new Adw.PreferencesGroup({ title: 'Als Folgen in einen Ordner', description: 'Jede Folge bekommt danach eine eigene Karte.' });
  const ziele = [...existing.map((x) => ({ n: x.number, label: `${x.name} · ${kurz(titleOf(x.number), 30)} (${plural(x.tracks.length, 'Titel', 'Titel')})` })), ...fresh.map((n) => ({ n, label: `Ordner ${nr2(n)} (neu)` }))];
  if (loose.length && ziele.length) {
    const wahl = new Adw.ComboRow({ title: 'Hinten anhängen an', model: Gtk.StringList.new(ziele.map((z) => z.label)) });
    const vorher = gathered[0]?.[0] ?? existing[existing.length - 1]?.number ?? fresh[0];
    wahl.selected = Math.max(0, ziele.findIndex((z) => z.n === vorher));
    g.add(wahl);
    const r = new Adw.ActionRow({ title: loose.length > 1 ? `${loose.length} Alben` : `„${loose[0].title}“`, use_markup: false });
    const b = new Gtk.Button({ label: loose.length > 1 ? `${loose.length} Alben anhängen` : 'Album anhängen', valign: Gtk.Align.CENTER });
    b.connect('clicked', () => { const z = ziele[wahl.selected]; if (z) gatherInto(z.n); });
    r.add_suffix(b);
    g.add(r);
  }
  const ranges = plannedRanges(sess, scan);
  for (const [folder, list] of gathered) {
    const there = scan.folders.find((x) => x.number === folder);
    const last = there ? Math.max(0, ...there.tracks.map((t) => t.number)) : 0;
    const adding = list.reduce((n, a) => n + trackCountOf(a).count, 0);
    const exact = list.every((a) => trackCountOf(a).exact);
    const room = folderRoom(last, adding);
    const ex = new Adw.ExpanderRow({ title: `Ordner ${nr2(folder)}${there ? ` „${kurz(titleOf(folder), 40)}“` : ' (neu)'}: ${exact ? '' : 'etwa '}${room.total} von ${MAX_TRACKS} Titeln`, subtitle: room.state === 'over' ? `Mehr als ${MAX_TRACKS} Titel passen nicht in einen Ordner.` : room.state === 'near' || room.state === 'full' ? (room.free ? `Danach passen nur noch ${plural(room.free, 'Titel', 'Titel')} hinein.` : 'Danach ist der Ordner voll.') : '', use_markup: false, title_lines: 0, subtitle_lines: 0 });
    if (room.state === 'over') ex.add_css_class('error');
    if (list.every((a) => !a.resume)) {
      const b = new Gtk.Button({ label: 'Doch eigene Ordner', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
      b.connect('clicked', () => spreadOut(folder));
      ex.add_suffix(b);
    }
    if (last) ex.add_row(new Adw.ActionRow({ title: `Titel 1 bis ${last}`, subtitle: 'Schon im Ordner, bleibt so' }));
    for (const a of list) {
      const r = ranges.get(a.id);
      if (r) ex.add_row(new Adw.ActionRow({ title: `${r.exact ? '' : 'etwa '}${rangeName(r.first, r.last)}`, subtitle: a.title.trim() || shownTitle(a), use_markup: false }));
    }
    g.add(ex);
  }
  return g;
}

// ---------- Die Stelle im Ordner ----------

/**
 * Nach dem Übertragen: Die neuen Titel stehen hinten im Ordner und rücken an ihre Stelle, so wie das Fach eine neue
 * Reihenfolge speichert. Karten für einzelne Titel folgen ihren Titeln. Gibt eine Meldung zurück (oder nichts).
 */
export async function anDieStelle(folder: number, oldMax: number, at: number, key?: CardKey): Promise<{ text: string; fehler?: boolean } | undefined> {
  const r = session.value.result;
  const spaeter = 'Die neuen Titel stehen jetzt hinten. Die Stelle lässt sich im Ordner ändern.';
  if (!r || !r.folders.includes(folder) || r.cancelled || r.partial?.folder === folder) return r?.folders.includes(folder) ? { text: spaeter, fehler: true } : undefined;
  const grund = key && grundFuer(key);
  if (grund) return { text: `${spaeter} ${grund}`, fehler: true };
  const scan = card.value?.scan;
  const fo = scan?.folders.find((x) => x.number === folder);
  if (!scan || !fo) return undefined;
  const sorted = [...fo.tracks].sort((x, y) => x.number - y.number);
  const list = insertAt(sorted.filter((t) => t.number <= oldMax).map((t) => t.name), sorted.filter((t) => t.number > oldMax).map((t) => t.name), at);
  if (!list) return undefined;
  const plan = planReorder(fo, list, { pureNumbers: settings.value.pureNumbers, tempDirs: scan.tempDirs });
  if (plan.leftovers.length) return { text: `${spaeter} ${plan.leftovers[0]}`, fehler: true };
  try {
    const run = await runRepair(plan, { kind: 'order', key, folders: () => [folder], order: { folder, list, added: sorted.filter((t) => t.number > oldMax).map((t) => t.name) } });
    const karten = cardChangeLines(run.cards, (n) => card.value?.catalog?.folders[folderName(n)]?.title || `Ordner ${folderName(n)}`).join(' ');
    if (run.result.error) return { text: `${spaeter} ${fehlerText(run.result.error)} ${karten}`.trim(), fehler: true };
    return karten ? { text: karten } : undefined;
  } catch (e) { return { text: `${spaeter} ${fehlerText(e)}`, fehler: true }; }
}

export { isPlayableAsIs };

// ---------- Reihe in einen Ordner packen ----------

/** Platz neben dem größten kopierten Ordner: Katalog und Cover-Datei werden nebenbei geschrieben. */
const PACK_RESERVE = 4 * 1024 * 1024;
const nummernListe = (l: readonly number[]) => { const n = l.map(folderName); return n.length > 1 ? `${n.slice(0, -1).join(', ')} und ${n[n.length - 1]}` : (n[0] ?? ''); };

/**
 * Mehrere Ordner einer Reihe werden ein Ordner mit Folgen, so werden Nummern frei. Geöffnet von „Titel hinzufügen“,
 * wenn kein Ordner mehr frei ist (und für main.ts unter „Platz auf der Karte“). Gefundene Reihe vorgewählt, sonst selbst
 * ankreuzen; Reihenfolge mit Pfeilen. Danach: welche Karten neu zu beschreiben sind, mit „Karten einrichten“.
 * `gepackt` läuft, wenn etwas gepackt wurde (Hinzufügen gibt den Alben die frei gewordenen Nummern).
 */
export async function packDialog(f: Fenster, gepackt?: () => void) {
  const s = card.value;
  if (!s?.scan) return;
  const [{ buildShelf, rangeCardsTouching }, { planPack }, { episodeOrder, findSeries, seriesOfTitle }, { packOnCard }, { modeByCode }, { canChangeCard }, { extraSelection }, { selection, profile }] = await Promise.all([
    import('../../src/core/tonuino/catalog'), import('../../src/core/tonuino/pack'), import('../../src/core/tonuino/series'), import('../../src/features/box/packRun'),
    import('../../src/core/tonuino/modes'), import('../../src/app/pending'), import('../../src/features/cards/items'), import('../../src/app/state'),
  ]);
  if (!canChangeCard()) { f.meldung('Erst das Paket auf die SD-Karte bringen.'); return; }
  const items = buildShelf(s.scan, s.catalog ?? null).filter((i) => i.folder && i.state !== 'missing');
  const gefunden = findSeries(items.map((i) => ({ number: i.number, title: i.title, series: i.entry?.series })));
  let welche = gefunden.length ? 0 : -1;
  let gewaehlt = new Set<number>(gefunden[0]?.folders ?? []);
  let getippt: string | null = null;
  let verschoben: number[] | null = null;

  const d = new Adw.Dialog({ title: 'Reihe in einen Ordner packen', content_width: 600, content_height: 680 });
  let laeuft = false, gelaufen = false; // danach steht das Ergebnis da
  const key = zurKarte(f, d, () => laeuft || gelaufen);
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar());
  const fehler = new Adw.Banner({ revealed: false }); tv.add_top_bar(fehler);
  const seite = new Adw.PreferencesPage(); tv.set_content(seite);
  const fuss = new Gtk.Box({ spacing: 8, halign: Gtk.Align.END, margin_start: 18, margin_end: 18, margin_top: 8, margin_bottom: 14 });
  const abbr = new Gtk.Button({ label: 'Abbrechen' });
  const los = new Gtk.Button({ label: 'In einen Ordner packen', css_classes: ['suggested-action'] });
  fuss.append(abbr); fuss.append(los);
  tv.add_bottom_bar(fuss);
  d.set_child(tv);

  const gWahl = new Adw.PreferencesGroup(); seite.add(gWahl);
  const reihe = new Adw.ComboRow({ title: 'Welche Reihe?', model: Gtk.StringList.new([...gefunden.map((x) => `${x.name} (${plural(x.folders.length, 'Ordner', 'Ordner')})`), 'Ordner selbst ankreuzen']), visible: gefunden.length > 0 });
  reihe.selected = gefunden.length ? 0 : gefunden.length;
  gWahl.add(reihe);
  const name = new Adw.EntryRow({ title: 'Name des Ordners', show_apply_button: false });
  gWahl.add(name);
  const gListe = new Adw.PreferencesGroup({ title: 'Folgen in dieser Reihenfolge' }); seite.add(gListe);
  const gSumme = new Adw.PreferencesGroup(); seite.add(gSumme);
  let zeilen: any[] = [], summe: any[] = [];
  let plan = null, planArgs = null;

  const liste = () => {
    const serie = welche >= 0 ? gefunden[welche] : undefined;
    const gezeigt = serie ? items.filter((i) => serie.folders.includes(i.number)) : items;
    const folge = verschoben ?? episodeOrder(gezeigt.map((i) => ({ number: i.number, title: i.title })));
    return folge.map((n) => gezeigt.find((i) => i.number === n)).filter(Boolean);
  };
  const nameJetzt = () => {
    const serie = welche >= 0 ? gefunden[welche] : undefined;
    const nummern = liste().filter((i) => gewaehlt.has(i.number)).map((i) => i.number);
    const erster = items.find((i) => i.number === Math.min(...nummern))?.title ?? '';
    return getippt ?? serie?.name ?? (seriesOfTitle(erster) || erster);
  };
  let still = false;
  const zeige = () => {
    for (const z of zeilen) gListe.remove(z);
    for (const z of summe) gSumme.remove(z);
    zeilen = []; summe = [];
    const l = liste();
    l.forEach((i, at) => {
      const r = new Adw.ActionRow({ title: `${i.name} ${i.title}`, subtitle: plural(i.trackCount, 'Titel', 'Titel'), use_markup: false, activatable: true });
      const h = new Gtk.CheckButton({ active: gewaehlt.has(i.number), valign: Gtk.Align.CENTER });
      h.connect('toggled', () => { if (h.active) gewaehlt.add(i.number); else gewaehlt.delete(i.number); zeige(); });
      r.add_prefix(h); r.activatable_widget = h;
      const hoch = new Gtk.Button({ icon_name: 'go-up-symbolic', css_classes: ['flat'], valign: Gtk.Align.CENTER, tooltip_text: 'Nach oben', sensitive: at > 0 });
      const runter = new Gtk.Button({ icon_name: 'go-down-symbolic', css_classes: ['flat'], valign: Gtk.Align.CENTER, tooltip_text: 'Nach unten', sensitive: at < l.length - 1 });
      const schiebe = (um: number) => { const n = l.map((x) => x.number); const [x] = n.splice(at, 1); n.splice(at + um, 0, x); verschoben = n; zeige(); };
      hoch.connect('clicked', () => schiebe(-1)); runter.connect('clicked', () => schiebe(1));
      r.add_suffix(hoch); r.add_suffix(runter);
      gListe.add(r); zeilen.push(r);
    });
    const nummern = l.filter((i) => gewaehlt.has(i.number)).map((i) => i.number);
    const nm = nameJetzt();
    still = true; if (name.text !== nm && getippt === null) name.text = nm; still = false;
    const sc = card.value;
    planArgs = sc?.scan ? { scan: sc.scan, catalog: sc.catalog ?? null, numbers: nummern, order: nummern, name: nm, profile: profile.value, pureNumbers: settings.value.pureNumbers, covers: new Set(sc.covers.keys()) } : null;
    plan = planArgs ? planPack(planArgs) : null;
    const text = (t: string, art?: string) => { const r = new Adw.ActionRow({ title: t, title_lines: 0, use_markup: false }); if (art) r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: [art] })); gSumme.add(r); summe.push(r); };
    if (!plan) { los.sensitive = false; return; }
    const frei = sc.info.freeBytes;
    const eng = sc.volume.access !== 'snapshot' && frei !== undefined && plan.groups.length > 0 && frei < plan.largest + PACK_RESERVE;
    if (plan.groups.length) {
      const danach = plan.groups.length + plan.alone.length;
      text(`Danach ${plural(danach, 'Ordner', 'Ordner')} statt ${nummern.length}, ${plural(plan.freed.length, 'Nummer', 'Nummern')} frei.${plan.groups.length === 1 ? ` Alles kommt als Folgen in Ordner ${plan.groups[0].name}.` : ` Zu viele Titel für einen Ordner (höchstens ${MAX_TRACKS}): verteilt auf ${nummernListe(plan.groups.map((g) => g.target))}.`}${plan.alone.length ? ` ${nummernListe(plan.alone)} ${plan.alone.length === 1 ? 'bleibt' : 'bleiben'}, wie ${plan.alone.length === 1 ? 'er ist' : 'sie sind'}.` : ''}`);
      const freiSet = new Set(plan.freed);
      const mit = (sc.catalog?.extraCards ?? []).filter((x) => freiSet.has(x.folder) && ['track', 'range'].includes(modeByCode(x.mode)?.params ?? '')).length;
      const neuKarten = plan.episodes + mit;
      text(`Danach ${neuKarten === 1 ? 'die Karte' : `die ${neuKarten} Karten`} dieser Reihe neu beschreiben: Jede Folge bekommt eine eigene Karte „von … bis …“.`, 'warning');
      if (sc.catalog) for (const r of new Map<number, any>(plan.freed.flatMap((n) => rangeCardsTouching(sc.catalog, n, n)).map((r) => [r.folder, r])).values()) text(`Die Karte von „${r.title}“ spielt zufällig einen der Ordner ${folderName(r.folder)} bis ${folderName(r.last)}.`, 'warning');
    }
    if (nummern.length) for (const p of plan.problems) text(p, 'error');
    if (eng) text(`Zu wenig Platz frei: nötig bis zu ${formatBytes(plan.largest + PACK_RESERVE)}, frei ${formatBytes(frei)}.`, 'error');
    los.sensitive = !plan.problems.length && !eng && plan.groups.length > 0;
    los.label = plan.groups.length > 1 ? `In ${plan.groups.length} Ordner packen` : 'In einen Ordner packen';
  };
  reihe.connect('notify::selected', () => { welche = reihe.selected < gefunden.length ? reihe.selected : -1; getippt = null; verschoben = null; gewaehlt = new Set(welche >= 0 ? gefunden[welche].folders : []); zeige(); });
  name.connect('changed', () => { if (still) return; getippt = name.text; zeige(); });
  enterDrueckt(name, () => los);

  let ctl: AbortController | null = null;
  abbr.connect('clicked', () => { if (laeuft) { ctl?.abort(); abbr.sensitive = false; abbr.label = 'Hält an …'; } else d.close(); });
  d.connect('close-attempt', () => { if (laeuft) { ctl?.abort(); abbr.sensitive = false; abbr.label = 'Hält an …'; } });
  d.connect('closed', () => ctl?.abort());
  const losId = los.connect('clicked', async () => {
    let p = plan;
    if (!p) return;
    // Titel, die nur in den Titel-Infos stehen, behalten ihren Namen.
    los.sensitive = false;
    // „Abbrechen“ gilt schon, während die Titel-Infos gelesen werden.
    laeuft = true; d.can_close = false; ctl = new AbortController();
    try { const mit = planPack({ ...planArgs, trackTitles: await (await import('./fach')).tagTitel(card.value, planArgs.numbers) }); if (!mit.problems.length) p = mit; } catch { /* ohne Titel-Infos packen */ }
    if (ctl.signal.aborted) { laeuft = false; d.can_close = true; d.close(); return; }
    gelaufen = true;
    f.stoppeWenn?.((p) => f.nichtAufKarte(p));
    los.visible = false; gWahl.sensitive = false; gListe.sensitive = false; fehler.revealed = false;
    for (const z of summe) gSumme.remove(z);
    summe = [];
    const balken = new Gtk.ProgressBar({ show_text: true, margin_top: 6 });
    const zeile = new Adw.ActionRow({ title: 'Wird gepackt …', subtitle: 'SD-Karte stecken lassen.', title_lines: 0 });
    gSumme.add(zeile); gSumme.add(balken); summe.push(zeile, balken);
    let o;
    try {
      o = await packOnCard(p, {
        key,
        signal: ctl.signal,
        onProgress: (x) => { zeile.title = `„${x.title}“ kommt dazu …`; balken.fraction = x.total ? x.done / x.total : 0; balken.text = `${Math.round((x.total ? x.done / x.total : 0) * 100)} %`; },
        onOrder: () => { zeile.title = 'Folgen werden sortiert …'; balken.show_text = false; balken.pulse(); },
      });
    } catch (e) { o = { packed: [], stuck: [], cards: [], folders: [], error: fehlerText(e) }; }
    laeuft = false; d.can_close = true;
    for (const z of summe) gSumme.remove(z);
    summe = [];
    const alle = p.freed.length, ziel = p.groups[0];
    const ganz = o.packed.length === alle && !o.error && !o.cancelled;
    const weg = o.packed.filter((x) => !o.stuck.includes(x.member.number)).map((x) => x.member.number).sort((x, y) => x - y);
    d.title = ganz ? 'Fertig gepackt' : o.cancelled ? 'Packen abgebrochen' : 'Packen hat nicht ganz geklappt';
    gWahl.visible = false; gListe.visible = false;
    const r = new Adw.ActionRow({ title_lines: 0, use_markup: false, title: ganz
      ? `${p.groups.length === 1 ? `„${ziel.title}“ ist jetzt Ordner ${ziel.name} mit ${plural(ziel.members.reduce((n, m) => n + m.episodes.length, 0), 'Folge', 'Folgen')}.` : `„${p.name}“ liegt jetzt in den Ordnern ${nummernListe(p.groups.map((g) => g.target))}.`}${weg.length ? ` Frei: ${nummernListe(weg)}.` : ''}`
      : `${o.packed.length ? `${o.packed.length} von ${plural(alle, 'Ordner', 'Ordnern')} ${o.packed.length === 1 ? 'ist' : 'sind'} schon in Ordner ${ziel?.name}, die anderen sind wie vorher.` : 'Nichts geändert, alle Ordner sind wie vorher.'}${o.error ? ` ${o.error}` : ''}` });
    r.add_prefix(new Gtk.Image({ icon_name: ganz ? 'emblem-ok-symbolic' : 'dialog-warning-symbolic', css_classes: [ganz ? 'success' : 'warning'] }));
    gSumme.add(r);
    if (o.stuck.length) { const z = new Adw.ActionRow({ title: `${nummernListe(o.stuck)} ließ sich nicht ganz löschen. Die Titel sind schon im neuen Ordner.`, title_lines: 0 }); gSumme.add(z); }
    const neu = o.cards.length + o.folders.length;
    if (o.cards.length) gSumme.add(new Adw.ActionRow({ title: `Jetzt ${neu === 1 ? 'die Karte' : `die ${neu} Karten`} dieser Reihe neu beschreiben. Die alten spielen nichts mehr oder das Falsche.`, title_lines: 0 }));
    abbr.label = 'Schließen'; abbr.sensitive = true;
    if (o.cards.length) {
      los.visible = true; los.sensitive = true; los.label = 'Karten einrichten';
      los.disconnect(losId);
      los.connect('clicked', () => { selection.value = new Set<number>(o.folders); extraSelection.value = new Set(o.cards); d.close(); import('./viele').then((m) => m.vieleKarten(f)); });
    }
    if (o.packed.length) gepackt?.();
  });
  zeige();
  d.present(f.win);
}

// ---------- Fertig-Ton ----------

let tonZuletzt = 0, tonSpieler = null, tonDatei: string | null = null;
/** Zwei weiche Töne, eine Quinte aufwärts, einmal als WAV in /tmp gerechnet. */
function glockenDatei(): string {
  if (tonDatei && GLib.file_test(tonDatei, GLib.FileTest.EXISTS)) return tonDatei;
  const rate = 44100, n = Math.round(rate * 1.0);
  const pcm = new Float32Array(n);
  const ton = (freq: number, ab: number, lang: number, pegel: number) => {
    for (const [mal, anteil] of [[1, 1], [2, 0.18]]) {
      const s0 = Math.round(ab * rate), s1 = Math.min(n, Math.round((ab + lang) * rate));
      for (let i = s0; i < s1; i++) {
        const t = (i - s0) / rate;
        // Schnell an (12 ms), dann exponentiell aus, wie die Hüllkurve.
        const huelle = t < 0.012 ? t / 0.012 : Math.exp(-6.9 * (t - 0.012) / (lang - 0.012));
        pcm[i] += Math.sin(2 * Math.PI * freq * mal * t) * pegel * anteil * huelle;
      }
    }
  };
  ton(783.99, 0.02, 0.5, 0.13 * 0.9 * 2.5);
  ton(1046.5, 0.15, 0.75, 0.11 * 0.9 * 2.5);
  const daten = new Uint8Array(44 + n * 2), v = new DataView(daten.buffer);
  const s = (o: number, x: string) => { for (let i = 0; i < x.length; i++) daten[o + i] = x.charCodeAt(i); };
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true);
  tonDatei = GLib.build_filenamev([GLib.get_tmp_dir(), `tonuino-fertig-${GLib.get_user_name()}.wav`]);
  GLib.file_set_contents(tonDatei, daten);
  return tonDatei;
}
/**
 * Der Ton, wenn eine SD-Karte eingesteckt und gelesen ist: mit einer Box-Karte ihr eigener kurzer Ton (advert/0262.mp3, nur von der Karte
 * gelesen), sonst zwei weiche Töne. Abgespielt über Gtk.MediaFile (GStreamer). Nie ein Fehler: ohne Ton bleibt es still.
 */
export function karteTon() {
  try {
    if (!settings.value.doneSound) return;
    const jetzt = Date.now();
    if (jetzt - tonZuletzt < 4000) return;
    tonZuletzt = jetzt;
    const s = card.value;
    let pfad: string | null = null, laut = 0.45;
    const adv = s?.status === 'ready' && s.volume.access !== 'snapshot' ? s.scan?.system?.advert : null;
    const t = adv?.files?.find((x) => x.number === 262 && x.ext === 'mp3' && x.size > 0 && x.size <= 512 * 1024);
    if (t && s.volume.root.path) pfad = GLib.build_filenamev([s.volume.root.path, adv.dirName, t.name]);
    if (!pfad || !GLib.file_test(pfad, GLib.FileTest.EXISTS)) { pfad = glockenDatei(); laut = 1; }
    const m = Gtk.MediaFile.new_for_filename(pfad);
    m.volume = laut;
    tonSpieler = m;
    m.connect('notify::ended', () => { if (m.ended) GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { try { m.clear(); } catch { /* schon zu */ } if (tonSpieler === m) tonSpieler = null; return false; }); });
    m.play();
  } catch { /* kein Ton ist kein Problem */ }
}
