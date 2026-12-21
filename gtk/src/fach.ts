// Ein Fach (Ordner) in der Seitenleiste, wie FolderPage.tsx in 0.7.4: Cover klein neben Name und Interpret,
// was drin ist, wie die Karte spielt, „Karte einrichten“ und „Sticker drucken“, die Titel (anhören, verschieben,
// Menü mit Umbenennen, Infos, Zuschneiden, Löschen) und darunter „Ton“ (Lautstärke, Kleiner machen).
// Das Menü „…“ oben: Cover, Sticker anpassen, Titelansagen (nur wenn eingeschaltet), Nummer, Ordner löschen.
// @ts-nocheck
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf?version=2.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import { effect } from '@preact/signals';
import { dauer } from './eingabe';
import { beimWeg, mitMerken, trenne } from './weg';
import { gesundheit } from './gesundheit';
import { writeGuard } from '../../src/app/writeguard';
import { card, changeCovers, profile, recordingOffered, runRepair, selection, settings, updateCatalog } from '../../src/app/state';
import { CONTENT_KINDS, folderChanges, folderFingerprint, forgetFolder } from '../../src/core/tonuino/catalog';
import { modeByCode, modesFor, QUIZ_VARIANTS } from '../../src/core/tonuino/modes';
import { isAutoFixable, planFix, planReorder } from '../../src/core/tonuino/repair';
import { folderName, helperFolders } from '../../src/core/tonuino/sd';
import { readTrackInfo } from '../../src/core/library/tags';
import { discoverFolder } from '../../src/features/box/discover';
import { checkedArtist, tidyName } from '../../src/core/library/tidy';
import { addExtraCards, applyFolderCard, extraSelection, extras, keepsFolderCard, newCards, partialDuplicateNote, sameCard } from '../../src/features/cards/items';
import { detectEpisodes, episodeCards, episodeLabels, episodeModeFor, episodeModesFor, episodeProblems, folderRoom, mergeWithPrevious, moveStart, rangeName, renameEpisode, sameEpisodes, splitEpisode, splitPoint } from '../../src/core/tonuino/episodes';
import { MAX_TRACKS } from '../../src/core/tonuino/sd';
import { readFolderTags } from '../../src/features/box/tagWrite';
import { planJoin } from '../../src/features/box/trackEdit';
import { vieleKarten } from './viele';
import { rowsWithTags } from '../../src/features/cards/trackTitles';
import { modeName } from '../../src/features/cards/single';
import { applyShownRows, emptyEntry } from '../../src/features/box/shownRows';
import { formatBytes, plural } from '../../src/app/format';
import { isMp3 } from '../../src/features/box/tagWrite';
import { levelNote, levelOffsetOf } from '../../src/features/box/levelOffset';
import { coverDialog, nummerDialog, tonDialog, ansageDialog, infoDialog, schnittDialog, aufnahmeDialog, aufnahmeProgramm, textDialog, joinDialog } from './fachdialoge';

const fehlerText = (e: any) => (e?.message ?? (typeof e === 'object' ? JSON.stringify(e) : String(e)));
const zeit = (s?: number) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');
/** Dieselben Farben wie die Kanten im Regal (main.ts FARBEN). */
const FARBEN = ['#c0392b', '#2e86c1', '#d68910', '#239b56', '#7d3c98', '#ca6f1e', '#17a589', '#a93226'];
const COVER = 88;

/** Das Cover einmal und klein dekodieren (Audit 0.4.5: vorher zweimal in voller Größe). */
function kleinesCover(bytes?: Uint8Array) {
  if (!bytes) return null;
  try {
    const pb = GdkPixbuf.Pixbuf.new_from_stream_at_scale(Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(bytes)), COVER * 2, COVER * 2, true, null);
    return Gdk.Texture.new_for_pixbuf(pb);
  } catch { return null; }
}

/** Getöntes Feld ohne Cover: in der Farbe der Kante, aufgehellt. Es ist immer nur ein Fach offen, eine Regel reicht. */
let platzCss: Gtk.CssProvider | null = null;
function platzFarbe(farbe: string) {
  if (!platzCss) { platzCss = new Gtk.CssProvider(); Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), platzCss, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION); }
  const f = /^#[0-9a-f]{6}$/i.test(farbe) ? farbe : '#7b3fa0';
  platzCss.load_from_string(`.fach-platz { background-color: alpha(${f}, 0.18); color: ${f}; border-radius: 12px; }`);
}

/** Liegt der Fokus gerade in diesem Feld? */
function hatFokus(w) {
  const f = w.get_root?.()?.get_focus?.();
  return !!f && (f === w || f.is_ancestor(w));
}

/** Adw.EntryRow, die beim Haken, bei Enter, beim Verlassen und beim Schließen speichert; `setze` füllt sie von außen, ohne zu speichern. */
function feldMitSpeichern(row, tun: (text: string) => void) {
  let zuletzt = row.text;
  // Gespeichert ohne Haken (Feld verlassen, Enter, von außen gefüllt): den Haken wieder ausblenden, sonst sieht es ungespeichert aus.
  const hakenWeg = () => { if (row.show_apply_button) { row.show_apply_button = false; row.show_apply_button = true; } };
  const los = () => { if (row.text === zuletzt) { hakenWeg(); return; } zuletzt = row.text; tun(row.text); hakenWeg(); };
  row.connect('apply', los);
  row.connect('entry-activated', los);
  const fokus = new Gtk.EventControllerFocus();
  fokus.connect('leave', los);
  row.add_controller(fokus);
  row.connect('unmap', los);
  // Esc im Feld bricht ab: alter Text zurück, nichts speichern, Leiste bleibt offen (Audit R2 nach N2).
  const esc = new Gtk.EventControllerKey();
  esc.connect('key-pressed', (_c, key) => {
    if (key !== Gdk.KEY_Escape || !hatFokus(row) || row.text === zuletzt) return false;
    row.text = zuletzt; hakenWeg(); row.set_position(-1);
    return true;
  });
  row.add_controller(esc);
  return { setze(t: string) { if (row.text !== t) { row.text = t; hakenWeg(); } zuletzt = t; } };
}

/** Titel und Längen aus den Dateien selbst (wie useFileTags), für Titel, die der Katalog nicht kennt. Nur im Speicher. */
const gelesen = new Map<string, any>();
// Beim Umsortieren, Löschen oder Tauschen tragen neue Dateien alte Namen: währenddessen nichts lesen, danach alles vergessen (wie trackTitles.ts, Web E1).
let dateienWandern = false;
writeGuard.running.subscribe((ks) => {
  const jetzt = ks.some((k) => k === 'order' || k === 'repair');
  if (dateienWandern && !jetzt) gelesen.clear();
  dateienWandern = jetzt;
});
async function liesTags(c, f, entry, nachher: () => void, lebt: () => boolean) {
  if (dateienWandern) return;
  const known = new Map((entry?.tracks ?? []).map((t) => [t.file.toLowerCase(), t]));
  const todo = f.tracks.filter((t) => !gelesen.has(`${c.volume.id}|${f.name}|${t.name}|${t.size}`) && !(known.get(t.name.toLowerCase())?.title && known.get(t.name.toLowerCase())?.durationSec !== undefined));
  if (!todo.length) { interpretPruefen(c, f, entry); return; }
  // Der Ordner kann inzwischen gelöscht oder umnummeriert sein (Audit 0.4.5, F8): dann still aufhören, das Fach ist weg.
  let dir;
  try { dir = await c.volume.root.dir(f.name); } catch { return; }
  let zuletzt = Date.now();
  for (const t of todo) {
    if (!lebt()) return;
    const info: any = {};
    try {
      const tags = await readTrackInfo(await dir.source(t.name), { cover: false });
      Object.assign(info, { title: tags.title?.trim() || undefined, durationSec: tags.durationSec, artist: tags.artist, albumArtist: tags.albumArtist });
    } catch { /* Dateiname bleibt */ }
    gelesen.set(`${c.volume.id}|${f.name}|${t.name}|${t.size}`, info);
    if (Date.now() - zuletzt > 1500 && lebt()) { zuletzt = Date.now(); nachher(); }
  }
  if (lebt()) { nachher(); interpretPruefen(c, f, entry); }
}
/**
 * Steht als Interpret ein Liedtitel des Ordners da (alte Versionen nahmen den von Titel 1, Frank 14.11.: „Rolltreppenmax“
 * statt Bummelkasten), wird er durch den aus allen Titel-Infos ersetzt, oder leer. Ein von Hand getippter bleibt.
 */
const interpretGeprueft = new Set<string>();
function interpretPruefen(c, f, entry) {
  const alt = tidyName(entry?.artist);
  const k = `${c.volume.id}|${f.name}|${alt}`;
  if (!alt || interpretGeprueft.has(k) || f.tracks.length < 2) return;
  const namen = f.tracks.map((t) => gelesen.get(`${c.volume.id}|${f.name}|${t.name}|${t.size}`) ?? { title: (entry?.tracks ?? []).find((x) => x.file.toLowerCase() === t.name.toLowerCase())?.title });
  if (namen.some((x) => !x)) return;
  interpretGeprueft.add(k);
  const gleich = (a?: string) => !!a && a.trim().toLocaleLowerCase('de') === alt.toLocaleLowerCase('de');
  if (!namen.some((x) => gleich(x.title))) return;
  const neu = checkedArtist(alt, namen);
  if (neu === alt || card.value?.volume.id !== c.volume.id || card.value.volume.access === 'snapshot' || card.value.gemerkt) return;
  void updateCatalog((cat) => { const e = cat.folders[f.name]; if (e && tidyName(e.artist) === alt) { e.artist = neu; e.updatedAt = Date.now(); } }).catch(() => undefined);
}
/**
 * Alle Ordner prüfen, nicht erst beim Öffnen (Frank 16.11.: „Bei einigen Alben steht links nicht der Interpret, sondern
 * das erste Lied … automatisch im Hintergrund“): einmal je Karte die Titel-Infos der Ordner mit Interpret lesen, still.
 */
const alleGeprueft = new Set<string>();
export async function interpretenPruefen(c) {
  if (!c?.catalog || c.status !== 'ready' || c.volume.access === 'snapshot' || c.gemerkt || alleGeprueft.has(c.volume.id)) return;
  alleGeprueft.add(c.volume.id);
  const lebt = () => card.value?.volume.id === c.volume.id && card.value?.status === 'ready';
  for (const f of c.scan?.folders ?? []) {
    if (!lebt()) return;
    const e = card.value?.catalog?.folders[f.name];
    if (!e?.artist || f.tracks.length < 2) continue;
    await liesTags(card.value, f, e, () => undefined, lebt);
  }
}
function tagsVon(c, f) {
  const m = new Map();
  for (const t of f.tracks) { const x = gelesen.get(`${c.volume.id}|${f.name}|${t.name}|${t.size}`); if (x) m.set(t.name.toLowerCase(), x); }
  return m;
}

/** Titel aus den Titel-Infos der Dateien je Ordner (für „Reihe packen“, sonst heißen sie danach „Titel 3“; Klicktest 17.11.). */
export async function tagTitel(c, nummern: readonly number[]) {
  const out = new Map<string, Map<string, string>>();
  for (const n of nummern) {
    const f = c?.scan?.folders.find((x) => x.number === n);
    if (!f) continue;
    const e = c.catalog?.folders[f.name];
    await liesTags(c, f, e, () => undefined, () => card.value?.volume.id === c.volume.id);
    out.set(f.name, new Map(rowsWithTags(f, e, tagsVon(c, f)).filter((r) => !r.untitled && r.title).map((r) => [r.file.toLowerCase(), r.title])));
  }
  return out;
}

export function fachSeite(fe, s, c) {
  const verb: [any, number][] = [];
  const tv = mitMerken(verb, () => fachSeiteBauen(fe, s, c, verb));
  return tv;
}

function fachSeiteBauen(fe, s, c, verb: [any, number][]) {
  const nr = s.number, name = folderName(nr);
  const f = c.scan?.folders.find((x) => x.number === nr);
  /** Immer der Eintrag von jetzt, nie der vom Bauen (Audit 0.4.5, A3). */
  const aktuell = () => card.value?.catalog?.folders[name];
  const entry = aktuell() ?? c.catalog?.folders[name];
  const titelVon = () => aktuell()?.title ?? s.title ?? `Ordner ${name}`;
  // Der Platzhalter „Ordner 03“ ist kein Name: nicht danach suchen (Audit R2 Cover 5).
  const suche = () => [aktuell()?.title === `Ordner ${name}` ? '' : aktuell()?.title, aktuell()?.artist].filter(Boolean).join(' ');
  let reihe: string[] | null = null; // neue Reihenfolge, noch nicht gespeichert
  let wahl: Set<string> | null = null; // Titel, die zusammengefügt werden sollen
  let lebt = true;

  const tv = new Adw.ToolbarView();
  const hb = new Adw.HeaderBar({ show_end_title_buttons: false, show_start_title_buttons: false, css_classes: ['flat'] });
  hb.set_title_widget(new Adw.WindowTitle({ title: `Ordner ${name}` }));
  const zu = new Gtk.Button({ icon_name: 'window-close-symbolic', tooltip_text: 'Schließen', css_classes: ['flat'] });
  zu.connect('clicked', () => fe.fachZu());
  hb.pack_end(zu);
  tv.add_top_bar(hb);
  const seite = new Adw.PreferencesPage();
  tv.set_content(seite);

  // Bildlauf behalten, wenn main.ts das Fach neu baut.
  const rollbalken = () => {
    const such = (w) => { for (let k = w.get_first_child(); k; k = k.get_next_sibling()) { if (k instanceof Gtk.ScrolledWindow) return k; const x = such(k); if (x) return x; } return null; };
    return such(seite);
  };
  tv._rollen = () => rollbalken()?.vadjustment.value ?? 0;
  tv._rollenAuf = (y: number) => {
    let n = 0;
    GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 20, () => {
      const adj = rollbalken()?.vadjustment;
      if (!lebt || !adj) return false;
      if (adj.upper - adj.page_size >= y || ++n > 25) { adj.value = y; return false; }
      return true;
    });
  };

  // Das Menü „…“ des Fachs.
  const ag = new Gio.SimpleActionGroup();
  const akt = (n: string, fn: () => void) => { const a = new Gio.SimpleAction({ name: n }); a.connect('activate', fn); ag.add_action(a); };
  tv.insert_action_group('fach', ag);
  const darf = () => { if (reihe) { fe.meldung('Neue Reihenfolge erst speichern oder verwerfen.'); return false; } return true; };

  // ---- Ordner fehlt auf der SD-Karte (Audit 0.4.5, A8/L6): sagen und aus der Liste nehmen lassen ----
  const entfernen = async () => {
    const t = titelVon();
    if (!(await fe.frage(`„${t}“ aus der Liste entfernen?`, '', 'Entfernen', Adw.ResponseAppearance.DESTRUCTIVE))) return;
    try {
      let bilder: string[] = [];
      await updateCatalog((k) => { bilder = forgetFolder(k, nr, card.value?.covers.keys()); });
      if (bilder.length) await changeCovers((cv) => { for (const e of bilder) cv.delete(e); }).catch(() => undefined);
      fe.fachZu();
      fe.meldung(`„${t}“ entfernt`);
    } catch (e) { fe.meldung(`Entfernen hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); }
  };
  if (!f) {
    akt('loeschen', () => void entfernen());
    akt('entfernen', () => void entfernen());
    fe._fachAkt = (n: string) => ag.activate_action(n, null);
    const g = new Adw.PreferencesGroup();
    const sp = new Adw.StatusPage({ icon_name: 'folder-music-symbolic', title: titelVon(), description: 'Fehlt auf der SD-Karte', css_classes: ['compact'] });
    const weg = new Gtk.Button({ label: 'Aus der Liste entfernen', css_classes: ['pill', 'destructive-action'], halign: Gtk.Align.CENTER });
    weg.connect('clicked', () => void entfernen());
    sp.set_child(weg);
    g.add(sp); seite.add(g);
    tv._haengt = () => false;
    tv._texte = (e) => { if (e?.title) sp.title = e.title; };
    beimWeg(tv, () => { lebt = false; fe._fachAkt = null; });
    return tv;
  }

  const hatMp3 = f.tracks.some((t) => isMp3(t.name));
  // Stand der Dateien, aus dem das Fach gebaut ist. Hat sich der Ordner seitdem geändert (Titel angehängt, andere Karte),
  // darf eine alte Reihenfolge nichts mehr löschen (Audit 0.4.9, N2).
  const namenVon = (ff) => ff.tracks.map((t) => t.name.toLowerCase()).sort().join('|');
  const basisNamen = namenVon(f);
  const veraltet = () => {
    const k = card.value;
    if (!k?.scan || k.volume?.id !== c.volume.id) return true;
    const ff = k.scan.folders.find((x) => x.number === nr);
    return !ff || namenVon(ff) !== basisNamen;
  };
  let amSpeichern = false; // eigenes Speichern ändert die Dateien selbst
  tv._veraltet = () => !amSpeichern && veraltet();
  /** Ordner hat sich draußen geändert: nichts speichern, Fach neu aus dem Stand der Karte bauen. */
  const neuEinlesen = () => {
    reihe = null; wahl = null; tv._verwerfen?.();
    fe.meldung(`Ordner ${name} hat sich geändert. Ungespeicherte Änderungen verworfen.`, { fehler: true });
    if (lebt && card.value?.scan?.folders.some((x) => x.number === nr)) fe.zeigeFach(nr);
  };
  const tex = kleinesCover(entry?.cover ? c.covers?.get(entry.cover) : undefined);
  const menue = new Gio.Menu();
  const m1 = new Gio.Menu();
  m1.append(tex ? 'Cover ändern …' : 'Cover hinzufügen …', 'fach.cover');
  m1.append('Sticker anpassen …', 'fach.sticker');
  m1.append('Infos neu suchen …', 'fach.infosneu');
  menue.append_section(null, m1);
  const mAnsagen = new Gio.Menu(); // nur, wenn „Titelansagen“ in den Einstellungen an ist (Audit 0.4.5, F5)
  menue.append_section(null, mAnsagen);
  const m4 = new Gio.Menu();
  m4.append('Nummer ändern oder tauschen …', 'fach.nummer');
  m4.append('Ordner löschen', 'fach.loeschen');
  menue.append_section(null, m4);
  akt('aufnehmen', () => darf() && aufnahmeDialog(fe, nr));
  akt('cover', () => coverDialog(fe, nr, suche()));
  akt('sticker', () => { fe.stickerAnpassenFuer?.(nr); });
  akt('infosneu', () => void infosNeu());
  akt('stickerdruck', () => fe.stickerFuer?.(nr));
  akt('lautstaerke', () => darf() && tonDialog(fe, nr, 'level', zeilenJetzt()));
  akt('kleiner', () => darf() && tonDialog(fe, nr, 'shrink', zeilenJetzt()));
  akt('ansagen', () => darf() && ansageDialog(fe, nr, 'add', zeilenJetzt()));
  akt('ansagenweg', () => darf() && ansageDialog(fe, nr, 'remove', zeilenJetzt()));
  akt('nummer', () => darf() && nummerDialog(fe, nr));
  akt('loeschen', () => fe.loeschen(s));
  akt('umbenennen', () => { const r = zeilenJetzt()[0]; if (r && darf()) umbenennen(r); });
  akt('zusammen', () => { if (darf()) waehlen(new Set()); });
  // Für Bildschirmfotos: ein Menüpunkt (oder für den ersten Titel: infos, schnitt) direkt öffnen.
  fe._fachAkt = (n: string) => n === 'infos' ? infoDialog(fe, nr, zeilenJetzt()[0]?.file, zeilenJetzt()) : n === 'schnitt' ? schnittDialog(fe, nr, zeilenJetzt()[0]?.file, zeilenJetzt()) : ag.activate_action(n, null);
  hb.pack_end(new Gtk.MenuButton({ icon_name: 'view-more-symbolic', menu_model: menue, tooltip_text: 'Mehr für diesen Ordner', css_classes: ['flat'] }));

  // ---- oben: Cover klein links, Name und Interpret rechts (Audit 0.4.5, C2.13) ----
  const oben = new Adw.PreferencesGroup();
  const kopf = new Gtk.Box({ spacing: 12 });
  const coverKnopf = new Gtk.Button({ css_classes: ['flat'], valign: Gtk.Align.CENTER, tooltip_text: tex ? 'Cover ändern' : 'Cover hinzufügen' });
  if (tex) coverKnopf.set_child(fe.festesBild({ paintable: tex, css_classes: ['card'] }, COVER, COVER));
  else {
    // Ohne Cover ein getöntes Feld mit Ordner-Symbol (Audit 0.4.5, D2).
    platzFarbe(entry?.color ?? FARBEN[nr % FARBEN.length]);
    coverKnopf.set_child(new Gtk.Image({ icon_name: 'folder-music-symbolic', pixel_size: 40, width_request: COVER, height_request: COVER, css_classes: ['fach-platz'] }));
  }
  coverKnopf.update_property([Gtk.AccessibleProperty.LABEL], [tex ? 'Cover ändern' : 'Cover hinzufügen']);
  coverKnopf.connect('clicked', () => coverDialog(fe, nr, suche()));
  kopf.append(coverKnopf);
  const namenListe = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'], hexpand: true, valign: Gtk.Align.CENTER });
  kopf.append(namenListe);
  oben.add(kopf);
  seite.add(oben);

  // Name und Interpret noch einmal aus den Titel-Infos der Dateien vorschlagen (Frank 14.11.: „wie kann ich das nochmal
  // automatisch suchen lassen“), wie beim Einlesen fremder Ordner; der Interpret nie aus einem Liedtitel.
  const infosNeu = async () => {
    const jetzt = card.value;
    if (!jetzt?.scan || !darf()) return;
    let v;
    try { v = await discoverFolder(jetzt.volume.root, jetzt.scan, nr); }
    catch (e) { fe.meldung(`Die Titel-Infos ließen sich nicht lesen: ${fehlerText(e)}`, { fehler: true }); return; }
    const e = aktuell();
    if (!v) { fe.meldung('In diesem Ordner sind keine Titel.'); return; }
    // Ohne Album-Tag heißt der Vorschlag nur „Ordner 03“: dann bleibt der bisherige Name (wie die Web-Version).
    // Ohne Interpret in den Dateien bleibt der bisherige stehen; sonst bot der Dialog an, ihn zu löschen (Audit R2).
    const neuName = /^Ordner \d+$/.test(v.entry.title ?? '') && e?.title ? e.title : v.entry.title, neuWer = v.entry.artist || e?.artist;
    const nameAnders = neuName !== e?.title, werAnders = (neuWer ?? '') !== (e?.artist ?? '');
    if (!nameAnders && !werAnders) { fe.meldung('Die Titel-Infos sagen dasselbe.'); return; }
    const d = new Adw.AlertDialog({ heading: 'Infos aus den Dateien', body: `Name: ${neuName}\nInterpret: ${neuWer ?? 'keiner'}` });
    d.add_response('nein', 'Abbrechen'); if (nameAnders && werAnders) d.add_response('nur', 'Nur Interpret'); d.add_response('ja', 'Übernehmen');
    d.set_response_appearance('ja', Adw.ResponseAppearance.SUGGESTED);
    d.set_default_response('ja'); d.set_close_response('nein');
    d.connect('response', (_d, r) => {
      if (r === 'ja') void speichere((x) => { x.title = neuName; x.artist = neuWer; });
      else if (r === 'nur') void speichere((x) => { x.artist = neuWer; });
    });
    d.present(fe.win);
  };
  const speichere = (mutate) => {
    const neu = !aktuell();
    return updateCatalog((cat) => { const e = cat.folders[name] ?? (cat.folders[name] = emptyEntry(nr)); mutate(e); e.updatedAt = Date.now(); }, { touchFolders: neu ? [nr] : [] })
      .catch((e) => fe.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }));
  };
  const titel = new Adw.EntryRow({ title: 'Name', text: entry?.title ?? `Ordner ${name}`, show_apply_button: true });
  const titelFeld = feldMitSpeichern(titel, (t) => speichere((e) => (e.title = t.trim() || `Ordner ${name}`)));
  const interpret = new Adw.EntryRow({ title: 'Interpret oder Autor', text: entry?.artist ?? '', show_apply_button: true });
  const interpretFeld = feldMitSpeichern(interpret, (t) => speichere((e) => (e.artist = t.trim() || undefined)));
  namenListe.append(titel); namenListe.append(interpret);

  const daten = new Adw.PreferencesGroup();
  const art = new Adw.ComboRow({ title: 'Was ist drin?', model: Gtk.StringList.new(CONTENT_KINDS.map((k) => k.label)) });
  const artIndex = (e) => Math.max(0, CONTENT_KINDS.findIndex((k) => k.id === (e?.kind ?? 'hoerspiel')));
  let still = false;
  art.selected = artIndex(entry);
  art.connect('notify::selected', () => { if (still) return; const k = CONTENT_KINDS[art.selected].id; if (k !== (aktuell()?.kind ?? 'hoerspiel')) speichere((e) => (e.kind = k)); });
  daten.add(art);
  seite.add(daten);

  // ---- So spielt die Karte ----
  const karteVon = (e) => e?.card ?? { mode: CONTENT_KINDS.find((k) => k.id === (e?.kind ?? 'hoerspiel'))?.defaultMode ?? 5 };
  const kv = karteVon(entry);
  const arten = modesFor(profile.value, { advanced: settings.value.advancedModes || !!modeByCode(kv.mode)?.advanced });
  // Zeile mit Klappliste rechts: der Name der Art bleibt ganz lesbar, die Erklärung darunter bricht um (schmales Fenster).
  const artZeile = new Adw.ActionRow({ title: 'So spielt die Karte', subtitle: modeByCode(kv.mode)?.tagline ?? '', subtitle_lines: 0 });
  const artWahl = new Gtk.DropDown({ model: Gtk.StringList.new(arten.map((m) => modeName(m.code))), valign: Gtk.Align.CENTER, css_classes: ['flach'] });
  artWahl.selected = Math.max(0, arten.findIndex((m) => m.code === kv.mode));
  artZeile.add_suffix(artWahl); artZeile.activatable_widget = artWahl;
  const titelZahl = Math.max(1, f.tracks.length);
  const setzeKarte = (v) => { if (!keepsFolderCard(aktuell(), v)) speichere((e) => applyFolderCard(e, v)); };
  artWahl.connect('notify::selected', () => {
    if (still) return;
    const m = arten[artWahl.selected];
    if (!m || m.code === karteVon(aktuell()).mode) return;
    const p = m.params;
    setzeKarte(p === 'track' ? { mode: m.code, special: 1, special2: 0 } : p === 'range' ? { mode: m.code, special: 1, special2: titelZahl } : p === 'quiz' ? { mode: m.code, special: 4, special2: 1 } : { mode: m.code, special: 0, special2: 0 });
  });
  daten.add(artZeile);
  const nummern = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
  const zahlWahl = (t: string, werte: number[], nm: (n: number) => string, wert: number, neu: (n: number) => any) => {
    const z = new Adw.ComboRow({ title: t, model: Gtk.StringList.new(werte.map(nm)) });
    z.selected = Math.max(0, werte.indexOf(wert));
    z.connect('notify::selected', () => setzeKarte({ ...karteVon(aktuell()), ...neu(werte[z.selected]) }));
    daten.add(z);
  };
  const p = modeByCode(kv.mode)?.params;
  if (p === 'track') zahlWahl('Welcher Titel?', nummern(1, titelZahl), (n) => `Titel ${n}`, kv.special ?? 1, (n) => ({ special: n }));
  if (p === 'range') { zahlWahl('Von Titel', nummern(1, titelZahl), (n) => `Titel ${n}`, kv.special ?? 1, (n) => ({ special: n, special2: Math.max(n, kv.special2 ?? n) })); zahlWahl('Bis Titel', nummern(kv.special ?? 1, titelZahl), (n) => `Titel ${n}`, kv.special2 ?? 1, (n) => ({ special2: n })); }
  if (p === 'quiz') zahlWahl('Art des Quiz', QUIZ_VARIANTS.map((_, i) => i), (i) => QUIZ_VARIANTS[i].label, QUIZ_VARIANTS.findIndex((q) => q.special === kv.special && q.special2 === kv.special2), (i) => ({ special: QUIZ_VARIANTS[i].special, special2: QUIZ_VARIANTS[i].special2 }));

  // Name, Interpret, Art: main.ts baut dafür nicht neu, sondern ruft das hier (Audit 0.4.5, A3).
  tv._texte = (e) => {
    if (!hatFokus(titel)) titelFeld.setze(e?.title ?? `Ordner ${name}`);
    if (!hatFokus(interpret)) interpretFeld.setze(e?.artist ?? '');
    still = true;
    if (!hatFokus(art) && art.selected !== artIndex(e)) art.selected = artIndex(e);
    // Ohne eigene Einstellung folgt die Karte der Art: Klappliste mitziehen.
    const m = karteVon(e).mode, i = arten.findIndex((x) => x.code === m);
    if (i >= 0 && artWahl.selected !== i) { artWahl.selected = i; artZeile.subtitle = modeByCode(m)?.tagline ?? ''; }
    still = false;
  };

  // ---- Karte einrichten, Sticker drucken (Audit 0.4.5, B5/L4) ----
  const kn = new Gtk.Box({ spacing: 8, margin_top: 6, homogeneous: true });
  kn.append(new Gtk.Button({ label: 'Karte einrichten', css_classes: ['pill'], action_name: 'win.karte' }));
  const st = new Gtk.Button({ label: 'Sticker drucken', css_classes: ['pill'] });
  st.connect('clicked', () => fe.stickerFuer?.(nr));
  kn.append(st);
  const kg = new Adw.PreferencesGroup(); kg.add(kn); seite.add(kg);

  // ---- Woanders geändert, Lücken, andere Fehler dieses Ordners: Knopf direkt hier (Audit 0.4.5, B5/L5) ----
  const zeilenJetzt = () => rowsWithTags(f, aktuell(), tagsVon(c, f));
  const woanders = !!entry?.fingerprint && entry.fingerprint !== folderFingerprint(f);
  const wartet = !!c.scan?.tempDirs.some((t) => helperFolders(t).includes(nr));
  const luecke = c.report?.issues.find((i) => i.id === `gap:${name}` && i.fix);
  const andere = (c.report?.issues ?? []).filter((i) => i.folder === nr && i.severity === 'error' && i.fix && i !== luecke && isAutoFixable(i)); // wie 0.7.4: nur Fehler
  const lueckenSchliessen = async (issue, ch, b) => {
    const sc = card.value;
    if (!sc?.scan || !darf()) return;
    let plan;
    try { plan = planFix(sc.scan, issue.fix, { pureNumbers: settings.value.pureNumbers, catalog: sc.catalog }); }
    catch (e) { fe.meldung(`Diese Reparatur geht gerade nicht: ${fehlerText(e)}`, { fehler: true }); return; }
    if (!plan.steps.length) { fe.meldung('Nichts zu reparieren'); return; }
    if (!(await fe.frage(plan.title, [...plan.summary.filter((l) => l && !/\.(mp3|wav|m4a|ogg)\b/i.test(l)).slice(0, 2), issue.fixWarning].filter(Boolean).join('\n\n'), 'Jetzt reparieren', Adw.ResponseAppearance.SUGGESTED))) return;
    fe.stoppe?.();
    b.sensitive = false;
    const rows = zeilenJetzt();
    try {
      const run = await runRepair(plan, { kind: 'repair', prepare: (cat) => applyShownRows(cat, nr, rows, { replaced: ch?.replaced, fill: true }), folders: () => [nr] });
      if (run.result.error) { b.sensitive = true; fe.meldung(`Die Lücken sind noch nicht geschlossen: ${run.result.error.message}`, { fehler: true }); }
      else fe.meldung('Lücken geschlossen');
    } catch (e) { b.sensitive = true; fe.meldung(`Reparieren hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); }
  };
  if (!wartet && (woanders || luecke || andere.length)) {
    const g = new Adw.PreferencesGroup();
    const zeile = (titelText: string, unter: string, knopf: string, tun: (b) => void) => {
      const r = new Adw.ActionRow({ title: titelText, subtitle: unter, use_markup: false, title_lines: 0, subtitle_lines: 0 });
      r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] }));
      const b = new Gtk.Button({ label: knopf, valign: Gtk.Align.CENTER, css_classes: ['suggested-action'] });
      b.connect('clicked', () => tun(b));
      r.add_suffix(b);
      g.add(r);
    };
    const ch = woanders ? folderChanges(f, entry) : null;
    // Eine Datei mit 0 Bytes ist nicht ausgetauscht, sondern leer (wie „SD-Karte prüfen“, Fehler-Audit F15).
    const groesse = new Map(f.tracks.map((x) => [x.name, x.size]));
    const leer = (ch?.replaced ?? []).filter((n) => groesse.get(n) === 0);
    const ausgetauscht = (ch?.replaced ?? []).filter((n) => groesse.get(n) !== 0);
    const was = ch ? [ch.added.length ? (ch.added.length === 1 ? '1 neuer Titel ohne Namen' : `${ch.added.length} neue Titel ohne Namen`) : '', ch.missing.length ? `${ch.missing.length} Titel nicht mehr auf der SD-Karte` : '', leer.length ? (leer.length === 1 ? 'eine leere Datei' : `${leer.length} leere Dateien`) : '', ausgetauscht.length ? (ausgetauscht.length === 1 ? '1 Datei ausgetauscht' : `${ausgetauscht.length} Dateien ausgetauscht`) : ''].filter(Boolean).join(' · ') : '';
    if (luecke) {
      // Mit Lücke ein Knopf für beides: erst „Übernehmen“ ließe die Box an der Lücke stehen (wie 0.7.4).
      // Texte (Audit 0.5.4, M3): erst die Tatsache, der Knopf sagt, was er tut.
      zeile(ch ? 'Außerhalb von Dudelino geändert' : 'Lücke in den Titelnummern', ch ? [was, 'Lücke in den Titelnummern'].filter(Boolean).join(' · ') : '', 'Lücken schließen', (b) => void lueckenSchliessen(luecke, ch, b));
    } else if (ch) {
      // „Liste anpassen“: die Titelliste von Dudelino nimmt den Stand der SD-Karte (fehlende Titel raus, neue dazu); an den Dateien ändert sich nichts.
      zeile('Außerhalb von Dudelino geändert', was, 'Liste anpassen', (b) => {
        b.sensitive = false;
        updateCatalog((cat) => { if (cat.folders[name]?.tracks.length) applyShownRows(cat, nr, zeilenJetzt(), { replaced: ch.replaced }); }, { touchFolders: [nr] })
          .then(() => fe.meldung('Titelliste angepasst'), (e) => { b.sensitive = true; fe.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); });
      });
    }
    for (const i of andere) zeile(i.title.replace(/^[^:]*:\s*/, ''), '', 'Reparieren', () => gesundheit(fe, i));
    seite.add(g);
  }

  // ---- die Titel ----
  const liste = new Adw.PreferencesGroup({ title: 'Titel' });
  const kopfKnoepfe = new Gtk.Box({ spacing: 4, valign: Gtk.Align.CENTER }); // sonst wird der Aufnehmen-Knopf so hoch wie der Kopf
  // „Aufnehmen“ als Knopf neben „Titel hinzufügen“, nur wenn eingeschaltet und ein Aufnahmeprogramm da ist (Audit 0.4.5, C2.8/A6).
  const aufKnopf = new Gtk.Button({ icon_name: 'media-record-symbolic', tooltip_text: 'Aufnehmen', css_classes: ['flat'], visible: false });
  aufKnopf.update_property([Gtk.AccessibleProperty.LABEL], ['Aufnehmen']);
  aufKnopf.connect('clicked', () => ag.activate_action('aufnehmen', null));
  const tz = new Gtk.Button({ child: new Adw.ButtonContent({ icon_name: 'list-add-symbolic', label: 'Titel dazu' }), css_classes: ['flat'] });
  // Ungespeicherte Reihenfolge: erst fragen, sonst ist sie nach dem Übertragen weg (Audit R2 Titel 4).
  tz.connect('clicked', () => { if (ungespeichert()) frageAlles(() => fe.titelDazu(nr), true); else fe.titelDazu(nr); });
  kopfKnoepfe.append(aufKnopf); kopfKnoepfe.append(tz);
  liste.set_header_suffix(kopfKnoepfe);
  seite.add(liste);

  // Ungespeicherte Reihenfolge: feste Leiste unten, auch bei Titel 80 zu sehen.
  const leiste = new Gtk.ActionBar({ revealed: false });
  const leisteText = new Gtk.Label({ label: 'Neue Reihenfolge nicht gespeichert', wrap: true, xalign: 0, hexpand: true, css_classes: ['heading'] });
  const verwerfen = new Gtk.Button({ label: 'Verwerfen', valign: Gtk.Align.CENTER });
  const sichern = new Gtk.Button({ label: 'Speichern', valign: Gtk.Align.CENTER, css_classes: ['suggested-action'] });
  leiste.pack_start(leisteText); leiste.pack_end(sichern); leiste.pack_end(verwerfen);
  tv.add_bottom_bar(leiste);
  // Zusammenfügen (Zusatzfunktion „Titel zusammenfügen“, JoinDialog.tsx in 0.7.4): Titel ankreuzen, dann zusammenfügen.
  const joinLeiste = new Gtk.ActionBar({ revealed: false });
  const joinText = new Gtk.Label({ xalign: 0, ellipsize: 3, hexpand: true, css_classes: ['heading'] });
  const joinAb = new Gtk.Button({ icon_name: 'window-close-symbolic', tooltip_text: 'Abbrechen', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
  const joinLos = new Gtk.Button({ label: 'Zusammenfügen …', valign: Gtk.Align.CENTER, css_classes: ['suggested-action'] });
  joinLeiste.pack_start(joinAb); joinLeiste.pack_start(joinText); joinLeiste.pack_end(joinLos);
  tv.add_bottom_bar(joinLeiste);

  // Ein Menü und eine Aktionsgruppe für alle Titelzeilen (Audit 0.4.5, E3/T2): der Knopf der Zeile holt den Popover zu sich.
  let menueFuer: { r: any; i: number } | null = null;
  const tg = new Gio.SimpleActionGroup();
  const ta = (n, fn) => { const a = new Gio.SimpleAction({ name: n }); a.connect('activate', () => { const m = menueFuer; if (m) fn(m.r, m.i); }); tg.add_action(a); };
  tv.insert_action_group('t', tg);
  const mm = new Gio.Menu();
  const s1 = new Gio.Menu(); s1.append('Umbenennen …', 't.name'); s1.append('Titel-Infos bearbeiten …', 't.infos'); s1.append('Zuschneiden …', 't.schnitt'); mm.append_section(null, s1);
  const sZus = new Gio.Menu(); mm.append_section(null, sZus); // „Mit anderen zusammenfügen …“, nur mit der Zusatzfunktion
  const s3 = new Gio.Menu(); s3.append('Löschen', 't.weg'); mm.append_section(null, s3);
  const pop = Gtk.PopoverMenu.new_from_model(mm);
  const popWeg = () => { if (pop.get_parent()) { pop.popdown(); pop.unparent(); } };

  let gezeigt = [], liZeilen = [], liKnoepfe = [];
  const dateien = () => gezeigt.map((x) => x.file);
  const verschiebe = (i: number, um: number) => {
    const j = i + um;
    if (j < 0 || j >= gezeigt.length) return;
    const l = dateien(); l.splice(j, 0, l.splice(i, 1)[0]);
    reihe = l; zeichneTitel();
    // Der Zeiger bleibt am verschobenen Titel.
    const k = liKnoepfe[j];
    (um < 0 ? (k?.hoch.sensitive ? k.hoch : k?.runter) : (k?.runter.sensitive ? k.runter : k?.hoch))?.grab_focus();
  };
  ta('name', (r) => darf() && umbenennen(r));
  ta('infos', (r) => darf() && infoDialog(fe, nr, r.file, zeilenJetzt()));
  ta('schnitt', (r) => darf() && schnittDialog(fe, nr, r.file, zeilenJetzt()));
  ta('weg', (r) => { reihe = dateien().filter((x) => x !== r.file); zeichneTitel(); });
  ta('zusammen', (r) => { if (darf()) waehlen(new Set([r.file])); });

  const beschreibe = (alle) => {
    const gesamt = alle.every((r) => r.durationSec !== undefined) ? alle.reduce((a, r) => a + (r.durationSec ?? 0), 0) : undefined;
    // Zahl und Einheit nicht trennen („1,7 MB“ nicht als „1,7“ / „MB“ auf zwei Zeilen).
    liste.description = [plural(alle.length, 'Titel', 'Titel'), dauer(gesamt), formatBytes(f.totalBytes)].filter(Boolean).map((x) => x.replace(/ /g, '\u00a0')).join(' · ');
  };
  // Knöpfe der Titelzeilen: Tooltips kosten je Knopf rund 0,2 ms, bei 120 Titeln eine spürbare Pause.
  // Darum gleich nur das Etikett für Screenreader, die Tooltips danach in kleinen Portionen im Leerlauf.
  let tipps: [any, string][] = [], tippUhr = 0;
  const knopf = (icon: string, etikett: string, klassen: string[]) => {
    const b = Gtk.Button.new_from_icon_name(icon);
    for (const k of klassen) b.add_css_class(k);
    b.valign = Gtk.Align.CENTER;
    b.update_property([Gtk.AccessibleProperty.LABEL], [etikett]);
    tipps.push([b, etikett]);
    return b;
  };
  const tippsSetzen = () => {
    if (tippUhr) return;
    tippUhr = GLib.idle_add(GLib.PRIORITY_LOW, () => {
      for (const [b, t] of tipps.splice(0, 60)) b.tooltip_text = t;
      if (lebt && tipps.length) return true;
      tippUhr = 0; return false;
    });
  };
  const unterzeile = (r, i) => [String(i + 1).padStart(3, '0'), zeit(r.durationSec)].filter(Boolean).join(' · ');
  // „Ab hier abschneiden“ (CutFromHere.tsx in 0.7.4): solange ein Titel spielt, steht an seiner Zeile die Schere.
  let abHierUhr = 0, abHierKnopf = null, abHierPfad = '';
  const abHierWeg = () => { if (abHierUhr) GLib.source_remove(abHierUhr); abHierUhr = 0; if (abHierKnopf) abHierKnopf.visible = false; abHierKnopf = null; };
  const abHierZeigen = (knopfAb, pfad: string) => {
    abHierWeg();
    if (fe.spielerPfad !== pfad || !fe.spieler) return;
    abHierKnopf = knopfAb; abHierPfad = pfad; knopfAb.visible = true;
    abHierUhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 500, () => {
      if (lebt && fe.spieler && fe.spielerPfad === abHierPfad && !fe.spieler.ended && !reihe && !wahl) return true;
      abHierUhr = 0; abHierWeg(); return false;
    });
  };
  const titelVerb: [any, number][] = [];
  const zeichneTitel = () => { trenne(titelVerb); mitMerken(titelVerb, zeichneTitelBauen); };
  // Nach dem Ende spielt die Vorschau weiter wie die Karte (Frank 14.11.): Hörbuch und Album der Reihe nach, Party gemischt, Hörspiel und Einzel hören auf.
  const spKnoepfe: Gtk.Button[] = [];
  // Ein Klick markiert den Titel (Adwaita-Hover und -Klickfarbe über activatable), die Markierung bleibt bis zum nächsten.
  let gewaehlteDatei = '';
  const spPfade = new Map<string, Gtk.Button>();
  fe.knopfFuer = (p: string) => { const k = spPfade.get(p); return k?.get_root() ? k : undefined; };
  const danach = (i: number) => {
    const k = karteVon(aktuell());
    const m = k.mode, von = (k.special ?? 0) - 1, bis = (k.special2 ?? 0) - 1;
    const bereich = m === 16 || m === 8 || m === 9;
    const n = gezeigt.length;
    const lo = bereich && von >= 0 ? von : 0, hi = bereich && bis >= von && bis >= 0 ? Math.min(bis, n - 1) : n - 1;
    if (![5, 2, 3, 16, 8, 9].includes(m) || i < lo || i > hi) return [];
    let reste = Array.from({ length: hi - lo + 1 }, (_, j) => lo + j).filter((j) => (m === 3 || m === 9 ? j !== i : j > i));
    if (m === 3 || m === 9) for (let j = reste.length - 1; j > 0; j--) { const x = Math.floor(Math.random() * (j + 1)); [reste[j], reste[x]] = [reste[x], reste[j]]; }
    return reste.map((j) => ({ pfad: GLib.build_filenamev([c.volume.root.path, s.name, gezeigt[j].file]), knopf: spKnoepfe[j] }));
  };
  const zeichneTitelBauen = () => {
    popWeg(); spPfade.clear();
    abHierWeg();
    for (const z of liZeilen) liste.remove(z);
    liZeilen = []; liKnoepfe = []; tipps = [];
    const alle = zeilenJetzt();
    const nachDatei = new Map(alle.map((r) => [r.file, r]));
    gezeigt = reihe ? reihe.map((x) => nachDatei.get(x)).filter(Boolean) : alle;
    const weg = reihe ? alle.filter((r) => !reihe.includes(r.file)) : [];
    leiste.revealed = !!reihe;
    leisteText.label = weg.length ? `${plural(weg.length, 'Titel wird', 'Titel werden')} beim Speichern gelöscht` : 'Neue Reihenfolge nicht gespeichert';
    joinLeiste.revealed = !!wahl;
    if (wahl) { joinText.label = wahl.size ? `${wahl.size} gewählt` : 'Nichts gewählt'; joinLos.sensitive = wahl.size >= 2; }
    beschreibe(alle);
    const n = gezeigt.length;
    gezeigt.forEach((r, i) => {
      const z = new Adw.ActionRow({ title: r.title, subtitle: unterzeile(r, i), title_lines: 2, use_markup: false });
      z._datei = r.file;
      if (wahl) {
        // Ankreuzen für „Zusammenfügen“: die ganze Zeile schaltet den Haken.
        const haken = new Gtk.CheckButton({ active: wahl.has(r.file), valign: Gtk.Align.CENTER });
        haken.update_property([Gtk.AccessibleProperty.LABEL], [`„${r.title}“ zusammenfügen`]);
        haken.connect('toggled', () => { if (!wahl) return; if (haken.active) wahl.add(r.file); else wahl.delete(r.file); joinText.label = wahl.size ? `${wahl.size} gewählt` : 'Nichts gewählt'; joinLos.sensitive = wahl.size >= 2; });
        z.add_prefix(haken); z.activatable_widget = haken;
        liste.add(z); liZeilen.push(z); liKnoepfe.push({});
        return;
      }
      const pfad = GLib.build_filenamev([c.volume.root.path, s.name, r.file]);
      const sp = knopf('media-playback-start-symbolic', 'Anhören', ['flat', 'circular']);
      const ab = knopf('edit-cut-symbolic', 'Ab hier abschneiden', ['flat']);
      ab.visible = false;
      spKnoepfe[i] = sp; spPfade.set(pfad, sp);
      if (fe.spieler && fe.spielerPfad === pfad) { fe.spielerKnopf = sp; sp.icon_name = fe.spieler.playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic'; sp.tooltip_text = fe.spieler.playing ? 'Anhalten' : 'Anhören'; }
      if (i === 0 && GLib.getenv('TONUINO_SPIEL_TEST') && !(globalThis as any).__spielTest) { (globalThis as any).__spielTest = true; GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => { sp.emit('clicked'); return false; }); }
      sp.connect('clicked', () => { fe.spiele(pfad, sp); if (fe.spieler && fe.spielerPfad === pfad && !reihe) fe.spielerFolge = danach(i); if (isMp3(r.file) && !reihe) abHierZeigen(ab, pfad); else abHierWeg(); });
      ab.connect('clicked', () => {
        const sek = fe.spieler && fe.spielerPfad === pfad ? fe.spieler.timestamp / 1e6 : undefined;
        abHierWeg();
        fe.stoppe?.();
        if (darf()) schnittDialog(fe, nr, r.file, zeilenJetzt(), sek);
      });
      z.add_prefix(sp);
      z.activatable = true;
      if (r.file === gewaehlteDatei) z.add_css_class('titel-gewaehlt');
      z.connect('activated', () => { for (const x of liZeilen) x.remove_css_class('titel-gewaehlt'); z.add_css_class('titel-gewaehlt'); gewaehlteDatei = r.file; });
      // Doppelklick auf die Zeile spielt den Titel (Frank 14.11.), wie der Knopf; läuft er schon, bleibt er laufen.
      const doppel = new Gtk.GestureClick({ button: Gdk.BUTTON_PRIMARY });
      doppel.connect('pressed', (_g, n) => { if (n === 2 && !(fe.spieler && fe.spielerPfad === pfad && fe.spieler.playing)) sp.emit('clicked'); });
      z.add_controller(doppel);
      // Sortieren direkt an der Zeile (Audit 0.4.5, C2.10/S12).
      const hoch = knopf('go-up-symbolic', 'Nach oben', ['flat', 'pfeil']);
      const runter = knopf('go-down-symbolic', 'Nach unten', ['flat', 'pfeil']);
      z.add_css_class('titel-zeile');
      if (i === 0) hoch.sensitive = false;
      if (i === n - 1) runter.sensitive = false;
      hoch.connect('clicked', () => verschiebe(i, -1));
      runter.connect('clicked', () => verschiebe(i, 1));
      const mehr = knopf('view-more-symbolic', 'Mehr', ['flat']);
      mehr.connect('clicked', () => {
        menueFuer = { r, i };
        if (pop.get_parent() !== mehr) { popWeg(); pop.set_parent(mehr); }
        pop.popup();
      });
      z.add_suffix(ab); z.add_suffix(hoch); z.add_suffix(runter); z.add_suffix(mehr);
      // Ziehen und Ablegen ordnet um, wie die Pfeile (Frank 14.11.).
      const ziehen = new Gtk.DragSource({ actions: Gdk.DragAction.MOVE });
      ziehen.connect('prepare', () => Gdk.ContentProvider.new_for_value(`titel:${i}`));
      ziehen.connect('drag-begin', (src) => src.set_icon(new Gtk.WidgetPaintable({ widget: z }), 20, 20));
      z.add_controller(ziehen);
      const ablegen = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.MOVE);
      ablegen.connect('drop', (_d, wert) => { const m = /^titel:(\d+)$/.exec(String(wert)); z.get_parent()?.drag_unhighlight_row?.(); if (!m) return false; const von = Number(m[1]); if (von !== i) verschiebe(von, i - von); return true; });
      // Wohin es fällt, zeigt die Liste selbst (Gtk.ListBox-Hervorhebung).
      ablegen.connect('enter', () => { z.get_parent()?.drag_highlight_row?.(z); return Gdk.DragAction.MOVE; });
      ablegen.connect('leave', () => z.get_parent()?.drag_unhighlight_row?.());
      z.add_controller(ablegen);
      liste.add(z); liZeilen.push(z); liKnoepfe.push({ hoch, runter });
    });
    tippsSetzen();
  };
  const waehlen = (start: Set<string> | null) => { wahl = start; zeichneTitel(); };
  joinAb.connect('clicked', () => waehlen(null));
  joinLos.connect('clicked', async () => {
    if (!wahl || wahl.size < 2) return;
    const zeilen = zeilenJetzt();
    const plan = planJoin(zeilen, wahl);
    const e = aktuell();
    const r = await joinDialog(fe, nr, zeilen, plan, { ordnerTitel: titelVon(), interpret: e?.artist });
    if (!r) return;
    wahl = null;
    // Die neue Datei liegt an der Stelle des ersten Titels: die anderen gehen weg wie beim Speichern einer Reihenfolge.
    await reiheSpeichern(plan.order, { gefragt: true, zusammen: { anzahl: plan.files.length, lossless: r.lossless } });
  });
  /** Gelesene Titel-Infos: Zeilen nur beschriften, nicht neu bauen (Zeiger, offenes Menü und Bildlauf bleiben). */
  const beschrifte = () => {
    if (reihe) return;
    const alle = zeilenJetzt();
    if (alle.length !== liZeilen.length || alle.some((r, i) => liZeilen[i]._datei !== r.file)) { if (!pop.visible) zeichneTitel(); return; }
    gezeigt = alle;
    alle.forEach((r, i) => { const z = liZeilen[i]; if (z.title !== r.title) z.title = r.title; const u = unterzeile(r, i); if (z.subtitle !== u) z.subtitle = u; });
    beschreibe(alle);
  };

  // ---- Folgen in diesem Ordner (EpisodesSection.tsx in 0.7.4): mit „Mehr als 99 Hörspiele“ oder wenn eine Reihe hineingepackt ist ----
  let folgenOffen: (() => boolean) | null = null;
  let folgenSpeichern: (() => Promise<boolean>) | null = null;
  if (settings.value.episodePlanner || new Set((entry?.tracks ?? []).map((t) => t.episode).filter(Boolean)).size > 1) {
    const fg = new Adw.PreferencesGroup({ title: 'Folgen' });
    const erkennen = new Gtk.Button({ label: 'Aus Titel-Infos erkennen', css_classes: ['flat'], valign: Gtk.Align.CENTER });
    fg.set_header_suffix(erkennen);
    seite.add(fg);
    const folgenSpuren = (alben?: Map<string, string>) => {
      const e = aktuell();
      const byFile = new Map((e?.tracks ?? []).map((t) => [t.file.toLowerCase(), t]));
      const herkunft = new Map((e?.origins ?? []).map((o) => [o.id, o.title]));
      return zeilenJetzt().map((r) => { const t = byFile.get(r.file.toLowerCase()); return { number: r.number, episode: alben ? undefined : t?.episode, origin: t?.origin ? herkunft.get(t.origin) : undefined, album: alben?.get(r.file.toLowerCase()) }; });
    };
    const gespeichert = () => detectEpisodes(folgenSpuren(), titelVon());
    let entwurf = gespeichert();
    let geaendert = false; // nur Änderungen von Hand halten das Fach fest, nicht ein neuer Stand der Karte (Audit 0.4.9, N3)
    const modi = episodeModesFor(profile.value);
    let modus = episodeModeFor(aktuell()?.card?.mode ?? 5);
    let fz: any[] = [];
    folgenOffen = () => geaendert && !sameEpisodes(entwurf, gespeichert());
    folgenSpeichern = () => speichereFolgen();
    tv._verwerfen = () => { geaendert = false; entwurf = gespeichert(); };
    const zeile = (w) => { fg.add(w); fz.push(w); return w; };
    const folgeMenue = (i: number) => {
      const e = entwurf[i], davor = entwurf[i - 1], bei = splitPoint(e);
      const g = new Gio.SimpleActionGroup(), m = new Gio.Menu();
      const punkt = (label: string, id: string, an: boolean, tun: () => void) => { const a = new Gio.SimpleAction({ name: id, enabled: an }); a.connect('activate', tun); g.add_action(a); m.append(label, `folge.${id}`); };
      punkt('Umbenennen …', 'name', true, () => void textDialog(fe, { titel: `Folge ${i + 1} umbenennen`, feld: 'Name der Folge', text: e.title, knopf: 'Übernehmen' }).then((x) => { if (x !== null) { entwurf = renameEpisode(entwurf, i, x); geaendert = true; zeichneFolgen(); } }));
      punkt('Einen Titel früher beginnen', 'frueher', !!davor && e.first - 1 > davor.first, () => { entwurf = moveStart(entwurf, i, e.first - 1); geaendert = true; zeichneFolgen(); });
      punkt('Einen Titel später beginnen', 'spaeter', !!davor && e.first + 1 <= e.last, () => { entwurf = moveStart(entwurf, i, e.first + 1); geaendert = true; zeichneFolgen(); });
      punkt(bei ? `Bei Titel ${bei} teilen` : 'Teilen', 'teilen', !!bei, () => { if (bei) { entwurf = splitEpisode(entwurf, i, bei); geaendert = true; zeichneFolgen(); } });
      punkt(i ? `Mit Folge ${i} zusammenlegen` : 'Mit der Folge davor zusammenlegen', 'zusammen', !!davor, () => { entwurf = mergeWithPrevious(entwurf, i); geaendert = true; zeichneFolgen(); });
      const b = new Gtk.MenuButton({ icon_name: 'view-more-symbolic', menu_model: m, valign: Gtk.Align.CENTER, css_classes: ['flat'], tooltip_text: 'Mehr' });
      b.insert_action_group('folge', g);
      return b;
    };
    const speichereFolgen = async () => {
      if (veraltet()) { neuEinlesen(); return false; }
      const zeilen = zeilenJetzt();
      const labels = episodeLabels(entwurf, zeilen.map((r) => r.number));
      try {
        await updateCatalog((cat) => {
          const e = cat.folders[name] ?? (cat.folders[name] = emptyEntry(nr));
          for (const r of zeilen) {
            let tr = e.tracks.find((x) => x.file.toLowerCase() === r.file.toLowerCase());
            if (!tr) e.tracks.push((tr = { file: r.file, title: r.title, durationSec: r.durationSec }));
            const l = labels.get(r.number);
            if (l) tr.episode = l; else delete tr.episode;
          }
          e.updatedAt = Date.now();
        }, { touchFolders: aktuell() ? [] : [nr] });
        entwurf = entwurf.map((e) => ({ ...e, title: e.title.trim().replace(/\s+/g, ' ') }));
        geaendert = false;
        return true;
      } catch (e) { fe.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); return false; }
    };
    const folgenVerb: [any, number][] = [];
    beimWeg(tv, () => trenne(folgenVerb));
    const zeichneFolgen = () => { for (const w of fz) fg.remove(w); fz = []; trenne(folgenVerb); mitMerken(folgenVerb, zeichneFolgenBauen); };
    const zeichneFolgenBauen = () => {
      for (const w of fz) fg.remove(w);
      fz = [];
      const zeilen = zeilenJetzt();
      const letzte = zeilen.length ? Math.max(...zeilen.map((r) => r.number)) : 0;
      const platz = folderRoom(letzte);
      const probleme = episodeProblems(entwurf);
      const karten = episodeCards(nr, entwurf, modus);
      const frisch = newCards(extras.value, karten);
      const gelistet = extras.value.filter((x) => x.folder === nr && karten.some((k) => sameCard(k.data, x)));
      const offen = folgenOffen();
      fg.description = `${plural(entwurf.length, 'Folge', 'Folgen')} · ${platz.total} von ${MAX_TRACKS} Titeln`;
      erkennen.sensitive = zeilen.length > 0;
      const warnung = (text: string, art = 'warning') => { const r = zeile(new Adw.ActionRow({ title: text, title_lines: 0, use_markup: false })); r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: [art] })); };
      if (platz.state === 'full') warnung(`Der Ordner ist voll: Mehr als ${MAX_TRACKS} Titel spielt die Box nicht.`);
      else if (platz.state === 'near') warnung(`Es passen nur noch ${plural(platz.free, 'Titel', 'Titel')} hinein.`);
      else if (platz.state === 'over') warnung(`Mehr als ${MAX_TRACKS} Titel: Die Box spielt nur die ersten ${MAX_TRACKS}.`, 'error');
      if (!zeilen.length) { zeile(new Adw.ActionRow({ title: 'Noch keine Titel' })); return; }
      entwurf.forEach((e, i) => {
        const erster = zeilen.find((r) => r.number === e.first)?.title;
        const r = zeile(new Adw.ActionRow({ title: e.title.trim() || 'Ohne Namen', subtitle: [rangeName(e.first, e.last), erster && erster !== e.title ? `beginnt mit „${erster}“` : ''].filter(Boolean).join(' · '), use_markup: false, title_lines: 2, subtitle_lines: 2 }));
        r.add_prefix(new Gtk.Label({ label: `${i + 1}.`, css_classes: ['dim-label', 'numeric'], width_chars: 3, xalign: 1 }));
        r.add_suffix(folgeMenue(i));
      });
      for (const pr of probleme) warnung(pr, 'error');
      if (offen) {
        const r = zeile(new Adw.ActionRow({ title: 'Folgen geändert' }));
        const nein = new Gtk.Button({ label: 'Verwerfen', valign: Gtk.Align.CENTER });
        const ja = new Gtk.Button({ label: 'Speichern', valign: Gtk.Align.CENTER, css_classes: ['suggested-action'], sensitive: !probleme.length });
        nein.connect('clicked', () => { entwurf = gespeichert(); geaendert = false; zeichneFolgen(); });
        ja.connect('clicked', () => { ja.sensitive = false; void speichereFolgen().then((ok) => { if (ok) fe.meldung('Folgen gespeichert'); if (lebt) zeichneFolgen(); }); });
        r.add_suffix(nein); r.add_suffix(ja);
      }
      if (modi.length) {
        const m = zeile(new Adw.ComboRow({ title: 'So spielen die Karten', model: Gtk.StringList.new(modi.map((x) => x.name)) }));
        m.selected = Math.max(0, modi.findIndex((x) => x.code === modus));
        m.connect('notify::selected', () => { const x = modi[m.selected]; if (x && x.code !== modus) { modus = x.code; GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (lebt) zeichneFolgen(); return false; }); } });
      }
      const kb = new Gtk.Box({ spacing: 8, margin_top: 10, halign: Gtk.Align.START });
      const neuK = new Gtk.Button({ label: frisch.length ? `Karten für alle Folgen (${frisch.length})` : 'Alle Karten stehen in der Liste', css_classes: ['pill', ...(frisch.length ? ['suggested-action'] : [])], sensitive: !probleme.length && frisch.length > 0 });
      neuK.connect('clicked', async () => {
        neuK.sensitive = false;
        try {
          if (folgenOffen() && !(await speichereFolgen())) return;
          await addExtraCards(frisch);
          fe.meldung(frisch.length === 1 ? 'Eine Karte steht jetzt in der Liste' : `${frisch.length} Karten stehen jetzt in der Liste`);
        } catch (e) { fe.meldung(`Die Karten ließen sich nicht hinzufügen: ${fehlerText(e)}`, { fehler: true }); }
        if (lebt) zeichneFolgen();
      });
      if (frisch.length) { kb.append(neuK); fz.push(kb); fg.add(kb); }
      if (gelistet.length) {
        const kb2 = new Gtk.Box({ spacing: 8, margin_top: 6, halign: Gtk.Align.START });
        const nur = () => { selection.value = new Set(); extraSelection.value = new Set(gelistet.map((x) => x.id)); };
        const einrichten = new Gtk.Button({ label: 'Karten einrichten', css_classes: ['pill'] });
        einrichten.connect('clicked', () => { nur(); vieleKarten(fe); });
        const sticker = new Gtk.Button({ label: 'Sticker drucken', css_classes: ['pill'] });
        sticker.connect('clicked', () => { nur(); fe.stack.set_visible_child_name('sticker'); });
        kb2.append(einrichten); kb2.append(sticker);
        fz.push(kb2); fg.add(kb2);
      }
    };
    erkennen.connect('clicked', async () => {
      const zeilen = zeilenJetzt();
      erkennen.sensitive = false;
      try {
        const dir = await c.volume.root.dir(f.name);
        const tags = await readFolderTags(dir, zeilen.map((r) => r.file), { onProgress: (n) => { erkennen.label = `${n} von ${zeilen.length} …`; } });
        const alben = new Map([...tags].flatMap(([file, x]) => (x.album?.trim() ? [[file.toLowerCase(), x.album.trim()]] : [])));
        if (!alben.size) fe.meldung('In den Titel-Infos steht kein Album.');
        else { entwurf = detectEpisodes(folgenSpuren(alben), titelVon()); geaendert = true; fe.meldung(`${plural(entwurf.length, 'Folge', 'Folgen')} erkannt`); }
      } catch (e) { fe.meldung(`Die Titel-Infos ließen sich nicht lesen: ${fehlerText(e)}`, { fehler: true }); }
      erkennen.label = 'Aus Titel-Infos erkennen';
      if (lebt) zeichneFolgen();
    });
    zeichneFolgen();
    const folgenAus = effect(() => { extras.value; GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { if (lebt) zeichneFolgen(); return false; }); });
    beimWeg(tv, folgenAus);
  }

  // ---- Ton: Lautstärke und Kleiner machen als Zeilen statt im Menü (Audit 0.4.5, C2.9) ----
  if (hatMp3) {
    const ton = new Adw.PreferencesGroup({ title: 'Ton' });
    const tonZeile = (t: string, unter: string, aktion: string) => {
      const r = new Adw.ActionRow({ title: t, subtitle: unter, activatable: true, use_markup: false });
      r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
      r.connect('activated', () => ag.activate_action(aktion, null));
      ton.add(r);
    };
    const note = levelNote(levelOffsetOf(entry));
    tonZeile('Lautstärke anpassen', note ? `Ordner ist ${note}` : '', 'lautstaerke');
    tonZeile('Kleiner machen', formatBytes(f.totalBytes), 'kleiner');
    seite.add(ton);
  }

  const umbenennen = (r) => {
    void textDialog(fe, { titel: 'Titel umbenennen', feld: 'Name des Titels', text: r.title, knopf: 'Speichern' }).then((t) => {
      if (t === null) return;
      updateCatalog((cat) => {
        const en = cat.folders[name] ?? (cat.folders[name] = emptyEntry(nr));
        const tr = en.tracks.find((x) => x.file.toLowerCase() === r.file.toLowerCase());
        if (tr) { tr.title = t || undefined; delete tr.titleAuto; } else en.tracks.push({ file: r.file, title: t || undefined });
      }, { touchFolders: [nr] }).catch((er) => fe.meldung(`Speichern hat nicht geklappt: ${fehlerText(er)}`, { fehler: true }));
    });
  };
  verwerfen.connect('clicked', () => { reihe = null; zeichneTitel(); });
  /**
   * Speichert `liste` als neue Reihenfolge; Titel, die fehlen, werden gelöscht. Auch der Weg nach „Zusammenfügen“
   * (`zusammen`: so viele Titel wurden einer). `gefragt`: das Löschen ist schon bestätigt. Liefert, ob es geklappt hat.
   */
  const reiheSpeichern = async (liste: string[], o: { gefragt?: boolean; zusammen?: { anzahl: number; lossless: boolean } } = {}) => {
    // Nie Dateien löschen, die in der gezeigten Liste gar nicht vorkommen (Audit 0.4.9, N2).
    if (veraltet()) { neuEinlesen(); return false; }
    const alle = zeilenJetzt();
    const weg = alle.filter((r) => !liste.includes(r.file));
    if (weg.length && !o.gefragt && !(await fe.frage(`${plural(weg.length, 'Titel', 'Titel')} löschen?`, weg.map((r) => `„${r.title}“`).slice(0, 5).join(', ') + (weg.length > 5 ? ' …' : '') + '\n\nLässt sich nicht rückgängig machen. Karten für einzelne Titel spielen danach vielleicht etwas anderes.', 'Löschen und speichern', Adw.ResponseAppearance.DESTRUCTIVE))) return false;
    const now = card.value?.scan ?? c.scan;
    const ff = now?.folders.find((x) => x.number === nr);
    if (!ff) { fe.meldung('Speichern geht gerade nicht: Der Ordner ist nicht mehr auf der SD-Karte.', { fehler: true }); return false; }
    if (veraltet()) { neuEinlesen(); return false; } // während der Frage geändert
    const plan = planReorder(ff, liste, { pureNumbers: settings.value.pureNumbers, tempDirs: now.tempDirs });
    if (plan.leftovers.length) { fe.meldung(`Speichern geht gerade nicht: ${plan.leftovers[0]}`, { fehler: true }); return false; }
    fe.stoppeWenn?.(fe.imOrdner(nr));
    sichern.sensitive = verwerfen.sensitive = false;
    leisteText.label = 'Wird gespeichert …';
    const behalten = liste.map((x) => alle.find((r) => r.file === x)).filter(Boolean);
    let ok = false;
    try {
      amSpeichern = true;
      const run = await runRepair(plan, { kind: 'order', prepare: (cat) => applyShownRows(cat, nr, behalten, { fill: true }), folders: () => [nr] });
      if (run.result.error) fe.meldung(`Nicht alles wurde gespeichert: ${run.result.error.message}${o.zusammen ? ' Der zusammengefügte Titel steht schon an der Stelle des ersten.' : ''}`, { fehler: true });
      else {
        ok = true;
        const paket = card.value?.volume.access === 'snapshot' ? ' Kommt mit dem nächsten Paket auf die SD-Karte.' : '';
        fe.meldung(o.zusammen ? `${plural(o.zusammen.anzahl, 'Titel', 'Titel')} zusammengefügt. ${o.zusammen.lossless ? 'Ohne Umwandeln.' : 'Neu umgewandelt.'}${paket}` : weg.length ? `${plural(weg.length, 'Titel', 'Titel')} gelöscht` : 'Neue Reihenfolge gespeichert');
      }
      reihe = null;
    } catch (e) { fe.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); }
    amSpeichern = false;
    sichern.sensitive = verwerfen.sensitive = true;
    if (lebt) zeichneTitel();
    return ok;
  };
  sichern.connect('clicked', () => { if (reihe) void reiheSpeichern(reihe); });

  /**
   * Ungespeicherte Reihenfolge beim Verlassen (Fehler-Audit F7): fragen statt still verwerfen.
   * `weiter` läuft nach „Speichern“ (wenn es geklappt hat) oder „Verwerfen“; mit `zurueck` gibt es auch „Abbrechen“.
   */
  let frageOffen = false;
  const frageReihe = (weiter: () => void, zurueck: boolean) => {
    if (!reihe || frageOffen) return;
    frageOffen = true;
    const liste = reihe;
    const weg = zeilenJetzt().filter((r) => !liste.includes(r.file));
    const a = new Adw.AlertDialog({
      heading: weg.length ? `Ordner ${name}: ${plural(weg.length, 'Titel', 'Titel')} löschen und Reihenfolge speichern?` : `Neue Reihenfolge von Ordner ${name} speichern?`,
      body: weg.length ? `${weg.map((r) => `„${r.title}“`).slice(0, 3).join(', ')}${weg.length > 3 ? ' …' : ''} ${weg.length === 1 ? 'wird' : 'werden'} dabei gelöscht.` : '',
    });
    if (zurueck) a.add_response('zurueck', 'Abbrechen');
    a.add_response('verwerfen', 'Verwerfen');
    a.add_response('speichern', weg.length ? 'Löschen und speichern' : 'Speichern');
    a.set_response_appearance('speichern', weg.length ? Adw.ResponseAppearance.DESTRUCTIVE : Adw.ResponseAppearance.SUGGESTED);
    a.set_default_response('speichern');
    a.set_close_response(zurueck ? 'zurueck' : 'verwerfen');
    a.connect('response', (_a, antwort) => {
      frageOffen = false;
      if (antwort === 'zurueck') return;
      if (antwort === 'verwerfen') { reihe = null; if (lebt) zeichneTitel(); weiter(); return; }
      void reiheSpeichern(liste, { gefragt: true }).then((ok) => { if (ok) weiter(); });
    });
    a.present(fe.win);
  };
  /** Geänderte Folgen beim Verlassen: dieselbe Frage wie bei der Reihenfolge (Audit 0.4.9, N4). */
  const frageFolgen = (weiter: () => void, zurueck: boolean) => {
    if (!folgenOffen?.() || frageOffen) return;
    frageOffen = true;
    const a = new Adw.AlertDialog({ heading: `Geänderte Folgen von Ordner ${name} speichern?` });
    if (zurueck) a.add_response('zurueck', 'Abbrechen');
    a.add_response('verwerfen', 'Verwerfen');
    a.add_response('speichern', 'Speichern');
    a.set_response_appearance('speichern', Adw.ResponseAppearance.SUGGESTED);
    a.set_default_response('speichern');
    a.set_close_response(zurueck ? 'zurueck' : 'verwerfen');
    a.connect('response', (_a, antwort) => {
      frageOffen = false;
      if (antwort === 'zurueck') return;
      if (antwort === 'verwerfen') { tv._verwerfen?.(); weiter(); return; }
      void folgenSpeichern?.().then((ok) => { if (ok) { fe.meldung('Folgen gespeichert'); weiter(); } });
    });
    a.present(fe.win);
  };
  const ungespeichert = () => !!reihe || !!folgenOffen?.();
  /** Erst die Reihenfolge, dann die Folgen; `weiter` läuft, wenn beides erledigt ist. */
  const frageAlles = (weiter: () => void, zurueck: boolean) => {
    if (reihe) frageReihe(() => (folgenOffen?.() ? frageFolgen(weiter, zurueck) : weiter()), zurueck);
    else frageFolgen(weiter, zurueck);
  };
  /** Für main.ts (Fach wechseln, schließen): true, wenn erst gefragt wird; `weiter` läuft danach. */
  tv._verlassen = (weiter: () => void) => { if (!ungespeichert()) return false; frageAlles(weiter, true); return true; };
  /** Ordner wird gelöscht: Ungespeichertes ist hinfällig, ohne Frage verwerfen (Audit R2 Titel 3). */
  tv._wegwerfen = () => { reihe = null; wahl = null; tv._verwerfen?.(); };
  // Fenster schließen: die Frage von main.ts (Schreiben läuft) kommt zuerst, dann diese. Eigene Marke: „Trotzdem
  // schließen“ dort sagt nichts über die Reihenfolge (Audit 0.4.9, N8).
  const schliessen = fe.win?.connect?.('close-request', () => {
    if (!ungespeichert() || fe._fachZuOk) return false;
    frageAlles(() => { fe._fachZuOk = true; fe.win.close(); }, true);
    return true;
  });
  zeichneTitel();
  void liesTags(c, f, entry, () => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { if (lebt) beschrifte(); return false; }), () => lebt)
    .catch((e) => { if (lebt) fe.meldung(`Titel-Infos ließen sich nicht lesen: ${fehlerText(e)}`, { fehler: true }); });

  // Einstellungen „Selbst aufnehmen“ und „Titelansagen“ wirken sofort (Audit 0.4.5, A6/F5).
  const aus = effect(() => {
    aufKnopf.visible = recordingOffered() && !!aufnahmeProgramm();
    const ansagen = settings.value.announceTitles && hatMp3;
    mAnsagen.remove_all();
    if (ansagen) { mAnsagen.append('Titelansagen hinzufügen …', 'fach.ansagen'); mAnsagen.append('Titelansagen entfernen …', 'fach.ansagenweg'); }
    // Zusatzfunktion „Titel zusammenfügen“ auch für Titel, die schon im Fach liegen (Abgleich-Befund 6).
    const zusammen = settings.value.joinTracks && f.tracks.length > 1;
    if (zusammen) mAnsagen.append('Titel zusammenfügen …', 'fach.zusammen');
    sZus.remove_all();
    if (zusammen) sZus.append('Mit anderen zusammenfügen …', 't.zusammen');
    if (!zusammen && wahl) waehlen(null);
  });

  tv._haengt = () => !!reihe || !!wahl || !!folgenOffen?.(); // Ungespeichertes: nicht neu bauen
  tv._neuEinlesen = neuEinlesen;
  beimWeg(tv, () => {
    // Fach weg (anderes Fach, Schließen), Reihenfolge noch offen: wenigstens danach fragen (F7). Speichern geht auch jetzt noch.
    if (ungespeichert() && card.value?.status === 'ready' && !veraltet()) frageAlles(() => undefined, false);
    if (schliessen) fe.win.disconnect(schliessen);
    abHierWeg();
    lebt = false;
    aus();
    if (tippUhr) GLib.source_remove(tippUhr);
    tippUhr = 0; tipps = [];
    popWeg();
    // Zeilen aus der Liste nehmen: sonst hält GJS die ganze Seite fest (Audit 0.4.5, T2).
    for (const z of liZeilen) liste.remove(z);
    liZeilen = []; liKnoepfe = []; gezeigt = []; menueFuer = null;
    fe._fachAkt = null;
    // Die ganze Seite abbauen, sobald sie aus der Seitenleiste ist: Knöpfe mit JS-Rückrufen halten sonst über ihre
    // Eltern den ganzen Baum fest, je 120-Titel-Fach einige MB (Audit 0.4.9, F6).
    trenne(titelVerb);
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      if (tv.get_parent()) return GLib.SOURCE_REMOVE;
      trenne(verb);
      try {
        const bilder = (w) => { for (let k = w.get_first_child(); k; k = k.get_next_sibling()) { if (k instanceof Gtk.Picture) k.set_paintable(null); bilder(k); } };
        bilder(tv);
        tv.set_content(null);
        for (const b of [hb, leiste, joinLeiste]) tv.remove(b);
      } catch (e) { logError(e); }
      return GLib.SOURCE_REMOVE;
    });
  });
  return tv;
}
