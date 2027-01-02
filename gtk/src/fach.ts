// Ein Fach (Ordner) in der Seitenleiste: Cover klein neben Name und Interpret,
// was drin ist, wie die Karte spielt, „Karte einrichten“ und „Sticker drucken“, die Titel (anhören, verschieben,
// Menü mit Umbenennen, Infos, Zuschneiden, Löschen) und darunter „Ton“ (Lautstärke, Kleiner machen).
// Das Menü „…“ oben: Cover, Sticker anpassen, Titelansagen (nur wenn eingeschaltet), Nummer, Ordner löschen.
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import { effect } from '@preact/signals';
import { dauer } from './eingabe';
import { kleineTextur } from './bilder';
import { beimWeg, menueMitTipp, mitMerken, trenne } from './weg';
import { gesundheit } from './gesundheit';
import { writeGuard } from '../../src/app/writeguard';
import { card, changeCovers, needCard, openCardKey, profile, recordingOffered, runRepair, selection, settings, updateCatalog } from '../../src/app/state';
import { isCard, keyOf } from '../../src/app/cardkey';
import { zurKarte } from './kartenwechsel';
import { klangDa, klangDialog } from './klang';
import { soundIntoFolder } from '../../src/features/box/soundFolder';
import { kopierStand, prozent, trotzdemLoeschen, warumEndgueltig, zurueckholen } from './papierkorb';
import { keepTracks, onlyTrashFailed } from '../../src/features/box/trashRun';
import { CONTENT_KINDS, folderChanges, folderFingerprint, forgetFolder } from '../../src/core/tonuino/catalog';
import { folderChangeText, issueTitle, TODO_TITLES } from '../../src/core/tonuino/todo';
import { modeByCode, modesFor, QUIZ_VARIANTS } from '../../src/core/tonuino/modes';
import { isAutoFixable, planFix, planReorder } from '../../src/core/tonuino/repair';
import { folderName, helperFolders } from '../../src/core/tonuino/sd';
import { readTrackInfo } from '../../src/core/library/tags';
import { discoverFolder, nameFromTags, type Discovered } from '../../src/features/box/discover';
import { kartenNeu } from './kartenstand';
import { allBack, cardsAfterUndo, cardsStillSo, undoCardChanges } from '../../src/core/tonuino/movetracks';
import { aufgabe } from './hintergrund';
import { artistInFront, cleanTitles } from '../../src/core/library/cleantitles';
import { checkedArtist, tidyName } from '../../src/core/library/tidy';
import { addExtraCards, applyFolderCard, extraSelection, extras, keepsFolderCard, newCards, partialDuplicateNote, sameCard, trackChoices } from '../../src/features/cards/items';
import { detectEpisodes, episodeCards, episodeLabels, episodeModeFor, episodeModesFor, episodeProblems, folderRoom, mergeWithPrevious, moveStart, rangeName, renameEpisode, sameEpisodes, splitEpisode, splitPoint } from '../../src/core/tonuino/episodes';
import { MAX_TRACKS } from '../../src/core/tonuino/sd';
import { readFolderTags } from '../../src/features/box/tagWrite';
import { planJoin } from '../../src/features/box/trackEdit';
import { vieleKarten } from './viele';
import { albumsToShow } from '../../src/core/library/albumrows';
import { rowsWithTags } from '../../src/features/cards/trackTitles';
import { modeName } from '../../src/features/cards/single';
import { applyShownRows, emptyEntry } from '../../src/features/box/shownRows';
import { formatBytes, plural } from '../../src/app/format';
import { isMp3 } from '../../src/features/box/tagWrite';
import { levelNote, levelOffsetOf } from '../../src/features/box/levelOffset';
import { coverDialog, nummerDialog, tonDialog, ansageDialog, infoDialog, schnittDialog, aufnahmeDialog, aufnahmeProgramm, textDialog, joinDialog, verschiebeDialog, namenDialog } from './fachdialoge';
import type { Fenster } from './main';
import type { CatalogTrack } from '../../src/core/tonuino/catalog';

const fehlerText = (e: any) => (e?.message ?? (typeof e === 'object' ? JSON.stringify(e) : String(e)));
const zeit = (s?: number) => { const g = Math.round(s ?? 0); return g ? `${Math.floor(g / 60)}:${String(g % 60).padStart(2, '0')}` : ''; };
/** Ohne Cover dieselben Farben wie die Kanten im Regal (main.ts FARBEN). */
const FARBEN = ['#c0392b', '#2e86c1', '#d68910', '#239b56', '#7d3c98', '#ca6f1e', '#17a589', '#a93226'];
const COVER = 88;

/** Das Cover einmal und klein dekodieren. */
const kleinesCover = (bytes?: Uint8Array) => kleineTextur(bytes, COVER * 2);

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
function feldMitSpeichern(row, tun: (text: string) => void, danach: () => void) {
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
  // Esc im Feld beendet nur die Eingabe: alter Text zurück, nichts speichern, Leiste bleibt offen, auch ohne Änderung. Der Zeiger geht aus dem Feld (`danach`), das nächste Esc schließt die Leiste.
  const esc = new Gtk.EventControllerKey();
  esc.connect('key-pressed', (_c, key) => {
    if (key !== Gdk.KEY_Escape || !hatFokus(row)) return false;
    if (row.text !== zuletzt) row.text = zuletzt;
    hakenWeg(); danach();
    return true;
  });
  row.add_controller(esc);
  return { setze(t: string) { if (row.text !== t) { row.text = t; hakenWeg(); } zuletzt = t; }, los };
}

/** Titel und Längen aus den Dateien selbst (wie useFileTags), für Titel, die der Katalog nicht kennt. Nur im Speicher. */
const gelesen = new Map<string, any>();
// Beim Umsortieren, Löschen oder Tauschen tragen neue Dateien alte Namen: währenddessen nichts lesen, danach alles vergessen (wie trackTitles.ts, Web E1).
let dateienWandern = false;
const nachWandern: (() => void)[] = [];
writeGuard.running.subscribe((ks) => {
  const jetzt = ks.some((k) => k === 'order' || k === 'repair');
  const fertig = dateienWandern && !jetzt;
  if (fertig) gelesen.clear();
  dateienWandern = jetzt;
  if (fertig) for (const weiter of nachWandern.splice(0)) weiter();
});
/** Nach „Nummern vergeben“ baut sich das Fach neu auf, während die Reparatur noch läuft: Die Titel-Infos liest es danach. */
const wennRuhig = () => (dateienWandern ? new Promise<void>((ok) => nachWandern.push(ok)) : Promise.resolve());
async function liesTags(c, f, entry, nachher: () => void, lebt: () => boolean) {
  if (dateienWandern) return;
  const known = new Map<string, CatalogTrack>((entry?.tracks ?? []).map((t) => [t.file.toLowerCase(), t]));
  // Bekannt ist ein Titel nur, wenn es noch dieselbe Datei ist: für eine ausgetauschte gilt der gemerkte Name nicht mehr.
  const bekannt = (t) => { const k = known.get(t.name.toLowerCase()); return !!k?.title && k.durationSec !== undefined && (k.size === undefined || k.size === t.size); };
  const todo = f.tracks.filter((t) => !gelesen.has(`${c.volume.id}|${f.name}|${t.name}|${t.size}`) && !bekannt(t));
  if (!todo.length) { interpretPruefen(c, f, entry); return; }
  // Der Ordner kann inzwischen gelöscht oder umnummeriert sein: dann still aufhören, das Fach ist weg.
  let dir;
  try { dir = await c.volume.root.dir(f.name); } catch { return; }
  let zuletzt = Date.now();
  for (const t of todo) {
    if (!lebt()) return;
    const info: any = {};
    try {
      const tags = await readTrackInfo(await dir.source(t.name), { cover: false });
      Object.assign(info, { title: tags.title?.trim() || undefined, durationSec: tags.durationSec, artist: tags.artist, albumArtist: tags.albumArtist, album: tags.album });
    } catch { /* Dateiname bleibt */ }
    gelesen.set(`${c.volume.id}|${f.name}|${t.name}|${t.size}`, info);
    if (Date.now() - zuletzt > 1500 && lebt()) { zuletzt = Date.now(); nachher(); }
  }
  if (lebt()) { nachher(); interpretPruefen(c, f, entry); }
}
/**
 * Steht als Interpret ein Liedtitel des Ordners da (alte Versionen nahmen den von Titel 1: „Rolltreppenmax“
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
  void updateCatalog((cat) => { const e = cat.folders[f.name]; if (e && tidyName(e.artist) === alt) { e.artist = neu; e.updatedAt = Date.now(); } }, { key: keyOf(c) }).catch(() => undefined);
}
/**
 * Alle Ordner prüfen, nicht erst beim Öffnen: einmal je Karte die Titel-Infos der Ordner mit Interpret lesen, still.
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

/**
 * „Liste anpassen“: die Titelliste von Dudelino nimmt den Stand der SD-Karte (fehlende Titel raus, neue dazu, ausgetauschte mit dem
 * Namen der neuen Datei). An den Dateien ändert sich nichts. Für einen Ordner oder für alle aus „Noch zu tun“ in einem Schritt.
 */
export async function listenAnpassen(fe: Fenster, nummern: readonly number[], key = openCardKey()): Promise<boolean> {
  const c = card.value;
  const lebt = () => !key || isCard(card.value, key);
  try {
    if (key) needCard(key);
    const neu = [];
    for (const n of nummern) {
      const f = c?.scan?.folders.find((x) => x.number === n), e = f && c.catalog?.folders[f.name];
      if (!e) continue;
      await liesTags(c, f, e, () => undefined, lebt);
      neu.push({ n, name: f.name, zeilen: rowsWithTags(f, e, tagsVon(c, f)), replaced: folderChanges(f, e).replaced });
    }
    if (key) needCard(key); // inzwischen gewechselt: sagen, nicht still aufhören
    if (!neu.length) return false;
    await updateCatalog((cat) => { for (const x of neu) if (cat.folders[x.name]?.tracks.length) applyShownRows(cat, x.n, x.zeilen, { replaced: x.replaced }); }, { touchFolders: neu.map((x) => x.n), key });
    fe.meldung(neu.length === 1 ? 'Titelliste angepasst' : `${neu.length} Titellisten angepasst`);
    return true;
  } catch (e) { fe.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); return false; }
}

/**
 * „Alle benennen“ in „Noch zu tun“: Ordner ohne Namen (mit einem anderen Programm kopiert) bekommen Name, Interpret und
 * Titelnamen aus den Titel-Infos ihrer Dateien. Was schon eingetragen ist, bleibt. An den Dateien ändert sich nichts.
 */
export async function ordnerBenennen(fe: Fenster, nummern: readonly number[]): Promise<boolean> {
  const c = card.value, key = openCardKey();
  if (!c?.scan) return false;
  const stop = new AbortController();
  const hinten = aufgabe('Titel-Infos werden gelesen', { anhalten: () => stop.abort() });
  const gefunden: Discovered[] = [];
  try {
    for (const [i, n] of nummern.entries()) {
      hinten.stand(i / nummern.length, `Ordner ${i + 1} von ${nummern.length}`);
      const v = await discoverFolder(c.volume.root, c.scan, n, stop.signal);
      if (key) needCard(key);
      if (v && v.entry.title !== `Ordner ${folderName(n)}`) gefunden.push(v);
    }
    stop.signal.throwIfAborted();
    if (!gefunden.length) { fe.meldung('In den Titel-Infos stehen keine Namen'); return false; }
    let n = 0;
    await updateCatalog((cat) => { n = gefunden.filter((v) => nameFromTags(cat, folderName(v.folder), v.entry)).length; }, { touchFolders: gefunden.map((v) => v.folder), key });
    const rest = nummern.length - n;
    fe.meldung(`${n} Ordner benannt${rest ? `, bei ${rest} ${rest === 1 ? 'steht' : 'stehen'} kein Name in den Titel-Infos` : ''}`);
    return true;
  } catch (e) {
    if (stop.signal.aborted) fe.meldung('Angehalten, nichts geändert');
    else fe.meldung(`Benennen hat nicht geklappt: ${fehlerText(e)}`, { fehler: true });
    return false;
  } finally { hinten.fertig(); }
}

/** Titel aus den Titel-Infos der Dateien je Ordner. */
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

/** Die aufgeklappte Liste „So spielt die Karte“: unter jeder Art, was sie tut. */
function artenListe(wahl, arten) {
  const fab = new Gtk.SignalListItemFactory(), offen = new Set<any>();
  const haken = (item) => { item.get_child()._haken.opacity = item.position === wahl.selected ? 1 : 0; };
  fab.connect('setup', (_f, item: Gtk.ListItem) => {
    const box = new Gtk.Box({ spacing: 12 }), texte = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, hexpand: true });
    const n = new Gtk.Label({ xalign: 0 }), was = new Gtk.Label({ xalign: 0, wrap: true, max_width_chars: 40, css_classes: ['caption', 'dim-label'] });
    const h = new Gtk.Image({ icon_name: 'object-select-symbolic', opacity: 0 });
    texte.append(n); texte.append(was); box.append(texte); box.append(h);
    Object.assign(box, { _name: n, _was: was, _haken: h });
    item.set_child(box);
  });
  fab.connect('bind', (_f, item: Gtk.ListItem) => { const b = item.get_child(), m = arten[item.position]; b._name.label = modeName(m.code); b._was.label = m.tagline ?? ''; offen.add(item); haken(item); });
  fab.connect('unbind', (_f, item) => offen.delete(item));
  wahl.connect('notify::selected', () => { for (const x of offen) haken(x); });
  return fab;
}

export function fachSeite(fe, s, c) {
  const verb: [any, number][] = [];
  const tv = mitMerken(verb, () => fachSeiteBauen(fe, s, c, verb));
  return tv;
}

function fachSeiteBauen(fe, s, c, verb: [any, number][]) {
  const nr = s.number, name = folderName(nr);
  const f = c.scan?.folders.find((x) => x.number === nr);
  /** Die Karte dieser Seite: Was hier geändert wird, geht nie auf eine andere, auch nicht nach einer langen Rückfrage. */
  const key = keyOf(c) ?? openCardKey();
  /** Immer der Eintrag von jetzt, nie der vom Bauen. */
  const aktuell = () => card.value?.catalog?.folders[name];
  const entry = aktuell() ?? c.catalog?.folders[name];
  const titelVon = () => aktuell()?.title ?? s.title ?? `Ordner ${name}`;
  // Der Platzhalter „Ordner 03“ ist kein Name: nicht danach suchen.
  const suche = () => [aktuell()?.title === `Ordner ${name}` ? '' : aktuell()?.title, aktuell()?.artist].filter(Boolean).join(' ');
  let reihe: string[] | null = null; // neue Reihenfolge, noch nicht gespeichert
  let gewaehlt = new Set<string>(); // gewählte Titel (Dateinamen)
  let modus: '' | 'waehlen' | 'zusammen' = ''; // Kästchen an den Zeilen: Titel auswählen oder zum Zusammenfügen ankreuzen
  let lebt = true;

  const tv = new Adw.ToolbarView();
  // Der Name im Kopf, lange auf zwei Zeilen: Adw.WindowTitle kann nur eine, darum zwei Beschriftungen in ihren Klassen.
  const hb = new Adw.HeaderBar({ show_end_title_buttons: false, show_start_title_buttons: false, centering_policy: Adw.CenteringPolicy.LOOSE, css_classes: ['flat'] });
  const kopfName = new Gtk.Label({ css_classes: ['title'], wrap: true, wrap_mode: Pango.WrapMode.WORD_CHAR, lines: 2, ellipsize: Pango.EllipsizeMode.END, justify: Gtk.Justification.CENTER });
  const kopfNummer = new Gtk.Label({ label: `Ordner ${name}`, css_classes: ['subtitle'] });
  const kopfBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, valign: Gtk.Align.CENTER, margin_top: 4, margin_bottom: 4 });
  kopfBox.append(kopfName); kopfBox.append(kopfNummer);
  const kopfText = () => {
    const ruht = fe.nummeriert.has(nr);
    kopfName.label = titelVon(); kopfName.tooltip_text = titelVon();
    kopfNummer.label = ruht ? `Ordner ${name} · wird ${fe.ruheGrund.get(nr) ?? 'neu nummeriert'} …` : `Ordner ${name}`;
    kopfNummer.visible = ruht || titelVon() !== `Ordner ${name}`;
  };
  kopfText();
  hb.set_title_widget(kopfBox);
  const zu = new Gtk.Button({ icon_name: 'window-close-symbolic', tooltip_text: 'Schließen', css_classes: ['flat'] });
  zu.connect('clicked', () => fe.fachZu());
  hb.pack_end(zu);
  if (fe.ausListe === nr) {
    const zurListe = new Gtk.Button({ icon_name: 'go-previous-symbolic', tooltip_text: 'Zurück zu „Noch zu tun“', css_classes: ['flat'] });
    zurListe.connect('clicked', () => fe.fachZu(true));
    hb.pack_start(zurListe);
  }
  tv.add_top_bar(hb);
  const seite = new Adw.PreferencesPage({ css_classes: ['fachseite'] });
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
  const darf = () => { if (fe.wartet(nr)) return false; if (reihe) { fe.meldung('Änderungen an den Titeln erst speichern oder verwerfen.'); return false; } return true; };

  // ---- Ordner fehlt auf der SD-Karte: sagen und aus der Liste nehmen lassen ----
  const entfernen = async () => {
    const t = titelVon();
    if (!(await fe.frage(`„${t}“ aus der Liste entfernen?`, '', 'Entfernen', Adw.ResponseAppearance.DESTRUCTIVE))) return;
    try {
      let bilder: string[] = [];
      await updateCatalog((k) => { bilder = forgetFolder(k, nr, card.value?.covers.keys()); }, { key });
      if (bilder.length) await changeCovers((cv) => { for (const e of bilder) cv.delete(e); }, key).catch(() => undefined);
      if (fe.offenesFach === nr) fe.fachZu(fe.ausListe === nr);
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
    tv._texte = (e) => { kopfText(); if (e?.title) sp.title = e.title; };
    beimWeg(tv, () => { lebt = false; fe._fachAkt = null; });
    return tv;
  }

  const hatMp3 = f.tracks.some((t) => isMp3(t.name));
  // Stand der Dateien, aus dem das Fach gebaut ist. Hat sich der Ordner seitdem geändert (Titel angehängt, andere Karte),
  // darf eine alte Reihenfolge nichts mehr löschen.
  const namenVon = (ff) => ff.tracks.map((t) => t.name.toLowerCase()).sort().join('|');
  const basisNamen = namenVon(f);
  const veraltet = () => {
    const k = card.value;
    if (!k?.scan || k.volume?.id !== c.volume.id) return true;
    const ff = k.scan.folders.find((x) => x.number === nr);
    return !ff || namenVon(ff) !== basisNamen;
  };
  /** Dieselbe Karte, neu eingebunden („Schreibrechte holen“ gibt ihr einen anderen Pfad), der Ordner unverändert? */
  const nurUmgezogen = () => {
    const k = card.value, ff = k?.scan?.folders.find((x) => x.number === nr);
    const stand = (o) => o.tracks.map((t) => `${t.name.toLowerCase()}:${t.size}`).sort().join('|');
    return !!ff && k.volume.id !== c.volume.id && !!c.catalog?.id && k.catalog?.id === c.catalog.id && stand(ff) === stand(f);
  };
  let amSpeichern = false; // eigenes Speichern ändert die Dateien selbst
  tv._veraltet = () => !amSpeichern && veraltet();
  /** Ordner hat sich draußen geändert: nichts speichern, Fach neu aus dem Stand der Karte bauen. */
  const neuEinlesen = () => {
    reihe = null; modus = ''; gewaehlt = new Set(); tv._verwerfen?.();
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
  const mAnsagen = new Gio.Menu(); // nur, wenn „Titelansagen“ in den Einstellungen an ist
  menue.append_section(null, mAnsagen);
  const mNamen = new Gio.Menu(); // nur, wenn es an den Titelnamen etwas aufzuräumen gibt
  menue.append_section(null, mNamen);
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
  akt('namen', () => {
    if (!darf()) return;
    // Der Name vor den Titeln fällt weg: ohne eingetragenen Interpret geht er sonst ganz verloren.
    const e = aktuell(), wer = e?.artist ? undefined : artistInFront(zeilenJetzt());
    namenDialog(fe, nr, cleanTitles(zeilenJetzt(), e?.artist), wer && wer !== e?.title ? wer : undefined);
  });
  akt('nummer', () => darf() && nummerDialog(fe, nr));
  akt('loeschen', () => fe.loeschen(s));
  akt('umbenennen', () => { const r = zeilenJetzt()[0]; if (r && darf()) umbenennen(r); });
  akt('zusammen', () => { if (darf()) setzeModus('zusammen'); });
  // Für Bildschirmfotos: ein Menüpunkt (oder für den ersten Titel: infos, schnitt) direkt öffnen.
  fe._fachAkt = (n: string) => n === 'infos' ? infoDialog(fe, nr, zeilenJetzt()[0]?.file, zeilenJetzt()) : n === 'schnitt' ? schnittDialog(fe, nr, zeilenJetzt()[0]?.file, zeilenJetzt()) : ag.activate_action(n, null);
  hb.pack_end(menueMitTipp({ icon_name: 'view-more-symbolic', menu_model: menue, tooltip_text: 'Mehr für diesen Ordner', css_classes: ['flat'] }));

  // ---- oben: Cover klein links, Name und Interpret rechts ----
  const oben = new Adw.PreferencesGroup();
  const kopf = new Gtk.Box({ spacing: 12 });
  const coverKnopf = new Gtk.Button({ css_classes: ['flat'], valign: Gtk.Align.CENTER, tooltip_text: tex ? 'Cover ändern' : 'Cover hinzufügen' });
  if (tex) coverKnopf.set_child(fe.festesBild({ paintable: tex, css_classes: ['card'] }, COVER, COVER));
  else {
    // Ohne Cover ein getöntes Feld mit Ordner-Symbol.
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

  // Name und Interpret noch einmal aus den Titel-Infos der Dateien vorschlagen, wie beim Einlesen fremder Ordner; der Interpret nie aus einem Liedtitel.
  const infosNeu = async () => {
    const jetzt = card.value;
    if (!jetzt?.scan || !darf()) return;
    let v;
    try { v = await discoverFolder(jetzt.volume.root, jetzt.scan, nr); }
    catch (e) { fe.meldung(`Die Titel-Infos ließen sich nicht lesen: ${fehlerText(e)}`, { fehler: true }); return; }
    const e = aktuell();
    if (!v) { fe.meldung('In diesem Ordner sind keine Titel.'); return; }
    // Ohne Album-Tag heißt der Vorschlag nur „Ordner 03“: dann bleibt der bisherige Name (wie die Web-Version).
    // Ohne Interpret in den Dateien bleibt der bisherige stehen; sonst bot der Dialog an, ihn zu löschen.
    const neuName = /^Ordner \d+$/.test(v.entry.title ?? '') && e?.title ? e.title : v.entry.title, neuWer = v.entry.artist || e?.artist;
    const nameAnders = neuName !== (e?.title || `Ordner ${name}`), werAnders = (neuWer ?? '') !== (e?.artist ?? '');
    // Die Dateien wissen nichts Neues: dann am Klang.
    if (!nameAnders && !werAnders) { if (!amKlang('In den Titel-Infos der Dateien steht nichts Neues.')) fe.meldung('Die Titel-Infos sagen dasselbe.'); return; }
    const d = new Adw.AlertDialog({ heading: 'Infos aus den Dateien', body: `Name: ${neuName}\nInterpret: ${neuWer ?? 'keiner'}` });
    zurKarte(fe, d);
    d.add_response('nein', 'Abbrechen'); if (nameAnders && werAnders) d.add_response('nur', 'Nur Interpret'); d.add_response('ja', 'Übernehmen');
    d.set_response_appearance('ja', Adw.ResponseAppearance.SUGGESTED);
    d.set_default_response('ja'); d.set_close_response('nein');
    d.connect('response', (_d, r) => {
      if (r === 'ja') void speichere((x) => { x.title = neuName; x.artist = neuWer; });
      else if (r === 'nur') void speichere((x) => { x.artist = neuWer; });
    });
    d.present(fe.win);
  };
  /** Die Titel des Ordners am Klang erkennen; was angehakt ist, kommt in die Übersicht, an den Dateien ändert sich nichts. */
  const amKlang = (hinweis: string) => {
    const jetzt = card.value, rows = zeilenJetzt(), e = aktuell();
    if (!klangDa() || !jetzt || !rows.length) return false;
    klangDialog(fe, {
      hinweis,
      titel: rows.map((r) => ({ file: r.file, durationSec: r.durationSec, quelle: async () => (await jetzt.volume.root.dir(name)).source(r.file) })),
      entwurf: () => ({ artist: { value: e?.artist ?? '' }, tracks: rows.map((r) => ({ file: r.file, number: r.number, writable: true, guessed: !!r.titleAuto, title: { value: r.untitled ? '' : r.title } })) }),
      uebernehmen: (l) => void speichere((x) => { soundIntoFolder(x, l, rows); }).then(() => fe.meldung(`${plural(l.length, 'Titelname', 'Titelnamen')} am Klang erkannt`)),
    });
    return true;
  };
  const speichere = (mutate) => {
    const neu = !aktuell();
    return updateCatalog((cat) => { const e = cat.folders[name] ?? (cat.folders[name] = emptyEntry(nr)); mutate(e); e.updatedAt = Date.now(); }, { touchFolders: neu ? [nr] : [], key })
      .catch((e) => fe.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }));
  };
  const titel = new Adw.EntryRow({ title: 'Name', text: entry?.title ?? `Ordner ${name}`, show_apply_button: true });
  const titelFeld = feldMitSpeichern(titel, (t) => speichere((e) => (e.title = t.trim() || `Ordner ${name}`)), () => einrichten.grab_focus());
  const interpret = new Adw.EntryRow({ title: 'Interpret oder Autor', text: entry?.artist ?? '', show_apply_button: true });
  // Schmal endet der Text mitten im Wort, ein Eingabefeld kennt keine Auslassungspunkte: dann steht er ganz im Tooltip.
  for (const z of [titel, interpret]) {
    z.has_tooltip = true;
    z.connect('query-tooltip', (_z, _x, _y, _t, tipp) => {
      const feld = z.get_delegate();
      if (!z.text || feld.create_pango_layout(z.text).get_pixel_size()[0] <= feld.get_width()) return false;
      tipp.set_text(z.text);
      return true;
    });
  }
  const interpretFeld = feldMitSpeichern(interpret, (t) => speichere((e) => (e.artist = t.trim() || undefined)), () => einrichten.grab_focus());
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
  // Zeile mit Klappliste rechts: der Name der Art bleibt ganz lesbar. Was sie tut, steht beim Auswählen unter jeder Art
  // (und im Tooltip), damit die Titel höher beginnen.
  const artZeile = new Adw.ActionRow({ title: 'So spielt die Karte', tooltip_text: modeByCode(kv.mode)?.tagline ?? '' });
  const artWahl = new Gtk.DropDown({ model: Gtk.StringList.new(arten.map((m) => modeName(m.code))), valign: Gtk.Align.CENTER, css_classes: ['flach'] });
  artWahl.selected = Math.max(0, arten.findIndex((m) => m.code === kv.mode));
  artWahl.list_factory = artenListe(artWahl, arten);
  artZeile.add_suffix(artWahl); artZeile.activatable_widget = artWahl;
  // Die echten Nummern: fehlt 002 im Ordner, steht 2 nicht zur Wahl, 3 schon. Dazu, was die Karte meint, auch wenn der Titel weg ist.
  const nummernDa = f.tracks.map((t) => t.number);
  const titelDa = trackChoices(nummernDa);
  const setzeKarte = (v) => { if (!keepsFolderCard(aktuell(), v)) speichere((e) => applyFolderCard(e, v)); };
  artWahl.connect('notify::selected', () => {
    if (still) return;
    const m = arten[artWahl.selected];
    if (!m || m.code === karteVon(aktuell()).mode) return;
    const p = m.params;
    setzeKarte(p === 'track' ? { mode: m.code, special: titelDa[0], special2: 0 } : p === 'range' ? { mode: m.code, special: titelDa[0], special2: titelDa[titelDa.length - 1] } : p === 'quiz' ? { mode: m.code, special: 4, special2: 1 } : { mode: m.code, special: 0, special2: 0 });
  });
  daten.add(artZeile);
  const zahlWahl = (t: string, werte: number[], nm: (n: number) => string, wert: number, neu: (n: number) => any) => {
    const z = new Adw.ComboRow({ title: t, model: Gtk.StringList.new(werte.map(nm)) });
    z.selected = Math.max(0, werte.indexOf(wert));
    z.connect('notify::selected', () => setzeKarte({ ...karteVon(aktuell()), ...neu(werte[z.selected]) }));
    daten.add(z);
  };
  const p = modeByCode(kv.mode)?.params;
  if (p === 'track') zahlWahl('Welcher Titel?', trackChoices(nummernDa, kv.special), (n) => `Titel ${n}`, kv.special ?? 1, (n) => ({ special: n }));
  if (p === 'range') { zahlWahl('Von Titel', trackChoices(nummernDa, kv.special, kv.special2), (n) => `Titel ${n}`, kv.special ?? 1, (n) => ({ special: n, special2: Math.max(n, kv.special2 ?? n) })); zahlWahl('Bis Titel', trackChoices(nummernDa, kv.special, kv.special2).filter((n) => n >= (kv.special ?? 1) || n === kv.special2), (n) => `Titel ${n}`, kv.special2 ?? titelDa[titelDa.length - 1], (n) => ({ special2: n })); }
  if (p === 'quiz') zahlWahl('Art des Quiz', QUIZ_VARIANTS.map((_, i) => i), (i) => QUIZ_VARIANTS[i].label, QUIZ_VARIANTS.findIndex((q) => q.special === kv.special && q.special2 === kv.special2), (i) => ({ special: QUIZ_VARIANTS[i].special, special2: QUIZ_VARIANTS[i].special2 }));

  // Name, Interpret, Art: main.ts baut dafür nicht neu, sondern ruft das hier.
  tv._texte = (e) => {
    kopfText(); namenPunkt();
    if (!hatFokus(titel)) titelFeld.setze(e?.title ?? `Ordner ${name}`);
    if (!hatFokus(interpret)) interpretFeld.setze(e?.artist ?? '');
    still = true;
    if (!hatFokus(art) && art.selected !== artIndex(e)) art.selected = artIndex(e);
    // Ohne eigene Einstellung folgt die Karte der Art: Klappliste mitziehen.
    const m = karteVon(e).mode, i = arten.findIndex((x) => x.code === m);
    if (i >= 0 && artWahl.selected !== i) { artWahl.selected = i; artZeile.tooltip_text = modeByCode(m)?.tagline ?? ''; }
    still = false;
  };

  // ---- Karte einrichten, Sticker drucken ----
  const kn = new Gtk.Box({ spacing: 8, homogeneous: true });
  const einrichten = new Gtk.Button({ label: 'Karte einrichten', action_name: 'win.karte' });
  kn.append(einrichten);
  const st = new Gtk.Button({ label: 'Sticker drucken' });
  st.connect('clicked', () => fe.stickerFuer?.(nr));
  kn.append(st);
  const kg = new Adw.PreferencesGroup(); kg.add(kn); seite.add(kg);

  // ---- Woanders geändert, Lücken, andere Fehler dieses Ordners: Knopf direkt hier ----
  const zeilenJetzt = () => rowsWithTags(f, aktuell(), tagsVon(c, f));
  const namenPunkt = () => {
    const da = !c.gemerkt && cleanTitles(zeilenJetzt(), aktuell()?.artist).length > 0;
    if (da === mNamen.get_n_items() > 0) return;
    if (da) mNamen.append('Namen aufräumen …', 'fach.namen'); else mNamen.remove_all();
  };
  const woanders = !!entry?.fingerprint && entry.fingerprint !== folderFingerprint(f);
  const wartet = !!c.scan?.tempDirs.some((t) => helperFolders(t).includes(nr));
  // Erst Nummern vergeben, dann Lücken schließen: sonst rücken die anderen Titel an die Stelle dieser Datei (regal 5).
  const ohneNummer = c.report?.issues.find((i) => i.id === `unnumbered:${name}` && i.fix);
  const luecke = ohneNummer ? undefined : c.report?.issues.find((i) => i.id === `gap:${name}` && i.fix);
  const andere = (c.report?.issues ?? []).filter((i) => i.folder === nr && i.severity === 'error' && i.fix && i.id !== `gap:${name}` && isAutoFixable(i)); //: nur Fehler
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
      const run = await runRepair(plan, { kind: 'repair', key, prepare: (cat) => applyShownRows(cat, nr, rows, { replaced: ch?.replaced, fill: true }), folders: () => [nr] });
      if (run.result.error) { b.sensitive = true; fe.meldung(`Die Lücken sind noch nicht geschlossen: ${run.result.error.message}`, { fehler: true }); }
      else fe.meldung('Lücken geschlossen');
      void kartenNeu(fe, run.cards);
    } catch (e) { b.sensitive = true; fe.meldung(`Reparieren hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); }
  };
  // Solange die Dateien neue Nummern bekommen, passen Titelliste und Dateien nicht zusammen: nichts davon zeigen, die Seite wird danach neu gebaut (ruhe in main.ts).
  const ruht = fe.nummeriert.has(nr);
  tv._unfertig = ruht;
  if (!ruht && !wartet && (woanders || luecke || andere.length)) {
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
    // Dieselben Wörter wie in „Noch zu tun“ (Kern: todo.ts).
    const was = ch ? folderChangeText(f, entry) : '';
    if (luecke) {
      // Mit Lücke ein Knopf für beides: erst „Übernehmen“ ließe die Box an der Lücke stehen.
      // Texte: erst die Tatsache, der Knopf sagt, was er tut.
      zeile(ch ? TODO_TITLES.changed : issueTitle(luecke), ch ? [was, issueTitle(luecke)].filter(Boolean).join(' · ') : '', 'Lücken schließen', (b) => void lueckenSchliessen(luecke, ch, b));
    } else if (ch && !ohneNummer) {
      // „Liste anpassen“: die Titelliste von Dudelino nimmt den Stand der SD-Karte (fehlende Titel raus, neue dazu); an den Dateien ändert sich nichts.
      zeile(TODO_TITLES.changed, was, 'Liste anpassen', (b) => {
        b.sensitive = false;
        const zurueckZurListe = fe.ausListe === nr;
        void listenAnpassen(fe, [nr], key).then((ok) => { if (!ok) b.sensitive = true; else if (zurueckZurListe && fe.offenesFach === nr && !ungespeichert()) fe.fachZu(true); });
      });
    }
    for (const i of andere) zeile(issueTitle(i), '', i === ohneNummer ? i.fixLabel : 'Reparieren', () => gesundheit(fe, i));
    seite.add(g);
  }

  // ---- die Titel ----
  const liste = new Adw.PreferencesGroup({ title: 'Titel' });
  const kopfKnoepfe = new Gtk.Box({ spacing: 4, valign: Gtk.Align.CENTER }); // sonst wird der Aufnehmen-Knopf so hoch wie der Kopf
  // „Aufnehmen“ als Knopf neben „Titel hinzufügen“, nur wenn eingeschaltet und ein Aufnahmeprogramm da ist.
  const aufKnopf = new Gtk.Button({ icon_name: 'media-record-symbolic', tooltip_text: 'Aufnehmen', css_classes: ['flat'], visible: false });
  aufKnopf.update_property([Gtk.AccessibleProperty.LABEL], ['Aufnehmen']);
  aufKnopf.connect('clicked', () => ag.activate_action('aufnehmen', null));
  const tz = new Gtk.Button({ child: new Adw.ButtonContent({ icon_name: 'list-add-symbolic', label: 'Titel hinzufügen' }), css_classes: ['flat'] });
  // Ungespeicherte Reihenfolge: erst fragen, sonst ist sie nach dem Übertragen weg.
  tz.connect('clicked', () => { if (ungespeichert()) frageAlles(() => fe.titelDazu(nr), true); else fe.titelDazu(nr); });
  // Auswählen nur mit der Maus: Kästchen an jeder Zeile, unten steht, was geht.
  const auswahlKnopf = new Gtk.ToggleButton({ icon_name: 'selection-mode-symbolic', tooltip_text: 'Titel auswählen', css_classes: ['flat'], visible: f.tracks.length > 1 });
  auswahlKnopf.update_property([Gtk.AccessibleProperty.LABEL], ['Titel auswählen']);
  auswahlKnopf.connect('toggled', () => { if (auswahlKnopf.active !== !!modus) setzeModus(auswahlKnopf.active ? 'waehlen' : ''); });
  const alleKnopf = new Gtk.Button({ label: 'Alle', css_classes: ['flat'], visible: false });
  alleKnopf.connect('clicked', () => auswahlSetzen(new Set(gewaehlt.size < gezeigt.length ? dateien() : [])));
  kopfKnoepfe.append(aufKnopf); kopfKnoepfe.append(auswahlKnopf); kopfKnoepfe.append(alleKnopf); kopfKnoepfe.append(tz);
  liste.set_header_suffix(kopfKnoepfe);
  seite.add(liste);

  // Ungespeicherte Reihenfolge: feste Leiste unten, auch bei Titel 80 zu sehen.
  const leiste = new Gtk.ActionBar({ revealed: false });
  const leisteText = new Gtk.Label({ label: 'Neue Reihenfolge nicht gespeichert', wrap: true, xalign: 0, hexpand: true, css_classes: ['heading'] });
  const verwerfen = new Gtk.Button({ label: 'Verwerfen', valign: Gtk.Align.CENTER });
  const sichern = new Gtk.Button({ label: 'Speichern', valign: Gtk.Align.CENTER, css_classes: ['suggested-action'] });
  const ruecke = new Gtk.Button({ icon_name: 'edit-undo-symbolic', tooltip_text: 'Rückgängig (Strg+Z)', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
  ruecke.update_property([Gtk.AccessibleProperty.LABEL], ['Rückgängig']);
  ruecke.connect('clicked', () => { zurueck(); zurListe(); });
  leiste.pack_start(leisteText); leiste.pack_end(sichern); leiste.pack_end(verwerfen); leiste.pack_end(ruecke);
  // Leiste zur Auswahl: ab zwei gewählten Titeln, oder solange Kästchen zu sehen sind. Beim Zusammenfügen
  // steht dort nur „Zusammenfügen …“.
  const wahlLeiste = new Gtk.ActionBar({ revealed: false });
  const wahlText = new Gtk.Label({ xalign: 0, ellipsize: 3, hexpand: true, css_classes: ['heading'] });
  const wahlAb = new Gtk.Button({ icon_name: 'window-close-symbolic', tooltip_text: 'Auswahl aufheben', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
  const wahlHoch = new Gtk.Button({ icon_name: 'go-up-symbolic', tooltip_text: 'Nach oben', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
  const wahlRunter = new Gtk.Button({ icon_name: 'go-down-symbolic', tooltip_text: 'Nach unten', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
  const wahlOrdner = new Gtk.Button({ icon_name: 'folder-symbolic', tooltip_text: 'In anderen Ordner …', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
  const wahlWeg = new Gtk.Button({ label: 'Löschen', valign: Gtk.Align.CENTER });
  const joinLos = new Gtk.Button({ label: 'Zusammenfügen …', valign: Gtk.Align.CENTER, css_classes: ['suggested-action'] });
  wahlLeiste.pack_start(wahlAb); wahlLeiste.pack_start(wahlText);
  wahlLeiste.pack_end(joinLos); wahlLeiste.pack_end(wahlWeg); wahlLeiste.pack_end(wahlOrdner); wahlLeiste.pack_end(wahlRunter); wahlLeiste.pack_end(wahlHoch);
  tv.add_bottom_bar(wahlLeiste); tv.add_bottom_bar(leiste);

  // Zwei Menüs (ein Titel, mehrere gewählte) und eine Aktionsgruppe für alle Titelzeilen.
  // Sie hängen fest am Kopf der Liste und zeigen nur auf die Zeile. Nie an die Zeile hängen und mit ihr abhängen: nach Esc
  // gilt das geschlossene Menü für GTK noch als Ziel des Mauszeigers, bis sich die Maus bewegt. Ist es dann ohne Eltern, stürzt die
  // App beim nächsten Bild ab.
  let menueFuer: { r: any; i: number } | null = null, menueVon: any = null;
  const tg = new Gio.SimpleActionGroup();
  const ta = (n, fn) => { const a = new Gio.SimpleAction({ name: n }); a.connect('activate', () => { const m = menueFuer; if (m) fn(m.r, m.i); }); tg.add_action(a); };
  tv.insert_action_group('t', tg);
  const mm = new Gio.Menu();
  const s1 = new Gio.Menu(); s1.append('Umbenennen …', 't.name'); s1.append('Titel-Infos bearbeiten …', 't.infos'); s1.append('Zuschneiden …', 't.schnitt'); s1.append('In anderen Ordner …', 't.ordner'); mm.append_section(null, s1);
  const sZus = new Gio.Menu(); mm.append_section(null, sZus); // „Mit anderen zusammenfügen …“, nur mit der Zusatzfunktion
  const s3 = new Gio.Menu(); s3.append('Löschen', 't.weg'); mm.append_section(null, s3);
  const mv = new Gio.Menu();
  const v1 = new Gio.Menu(); v1.append('Nach oben', 't.hoch'); v1.append('Nach unten', 't.runter'); v1.append('In anderen Ordner …', 't.ordner'); mv.append_section(null, v1);
  const vZus = new Gio.Menu(); mv.append_section(null, vZus);
  const v3 = new Gio.Menu(); v3.append('Gewählte löschen', 't.weg'); mv.append_section(null, v3);
  const pops = [mm, mv].map((m) => {
    const p = Gtk.PopoverMenu.new_from_model(m);
    p.set_parent(kopfKnoepfe);
    p.connect('closed', () => { if (menueVon?._tipp) menueVon.tooltip_text = menueVon._tipp; if (menueVon?.get_mapped()) menueVon.grab_focus(); menueVon = null; });
    return p;
  });
  const menueOffen = () => pops.some((p) => p.visible);
  /** `von`: worauf der Fokus danach zurückgeht, `an`: worauf das Menü zeigt (Knopf oder Zeile), mit x/y genau dorthin. */
  const menueZeigen = (r, i: number, von, x?: number, y?: number) => {
    menueFuer = { r, i }; menueVon = von;
    const p = pops[gewaehlt.size > 1 && gewaehlt.has(r.file) ? 1 : 0];
    const [ok, b] = von.compute_bounds(kopfKnoepfe);
    if (!ok) return;
    const re = new Gdk.Rectangle();
    re.x = Math.round(b.get_x() + (x ?? 0)); re.y = Math.round(b.get_y() + (y ?? 0));
    re.width = x === undefined ? Math.round(b.get_width()) : 1; re.height = y === undefined ? Math.round(b.get_height()) : 1;
    // Offen deckte der Tooltip den ersten Menüpunkt zu (wie im Lötplan).
    if (von.tooltip_text) { von._tipp = von.tooltip_text; von.tooltip_text = null; }
    p.pointing_to = re;
    p.popup();
  };

  let gezeigt = [], liZeilen = [];
  const dateien = () => gezeigt.map((x) => x.file);
  // ---- Auswahl wie in Dateimanagern: die Liste selbst kann Klick, Strg, Umschalt, Pfeile und Strg+A (Gtk.ListBox, MULTIPLE) ----
  const lb = (() => { const such = (w) => { for (let k = w.get_first_child(); k; k = k.get_next_sibling()) { if (k instanceof Gtk.ListBox) return k; const x = such(k); if (x) return x; } return null; }; return such(liste); })();
  lb.selection_mode = Gtk.SelectionMode.MULTIPLE;
  lb.activate_on_single_click = false;
  let baut = false;
  const nurEiner = () => (gewaehlt.size === 1 && !modus ? [...gewaehlt][0] : '');
  const zeigeAuswahl = () => {
    const allein = nurEiner(), l = dateien();
    for (const z of liZeilen) {
      if (z.has_css_class('titel-gewaehlt') !== (z._datei === allein)) { if (z._datei === allein) z.add_css_class('titel-gewaehlt'); else z.remove_css_class('titel-gewaehlt'); }
      if (modus && !z._haken) { z._haken = new Gtk.CheckButton({ valign: Gtk.Align.CENTER, can_target: false, can_focus: false }); z.add_prefix(z._haken); }
      if (z._haken) { z._haken.visible = !!modus; z._haken.active = gewaehlt.has(z._datei); }
      if (z._ohneModus !== !modus) { z._ohneModus = !modus; for (const k of z._knoepfe) k.visible = !modus; }
    }
    const n = gewaehlt.size;
    wahlLeiste.revealed = !!modus || n > 1;
    wahlText.label = n ? `${plural(n, 'Titel', 'Titel')} gewählt` : 'Nichts gewählt';
    wahlWeg.visible = wahlOrdner.visible = wahlHoch.visible = wahlRunter.visible = modus !== 'zusammen';
    joinLos.visible = modus === 'zusammen';
    wahlWeg.sensitive = wahlOrdner.sensitive = n > 0; joinLos.sensitive = n > 1;
    wahlHoch.sensitive = l.some((x, i) => i > 0 && gewaehlt.has(x) && !gewaehlt.has(l[i - 1]));
    wahlRunter.sensitive = l.some((x, i) => i < l.length - 1 && gewaehlt.has(x) && !gewaehlt.has(l[i + 1]));
    if (auswahlKnopf.active !== !!modus) auswahlKnopf.active = !!modus;
    auswahlKnopf.tooltip_text = modus ? 'Auswahl beenden' : 'Titel auswählen';
    alleKnopf.visible = !!modus; tz.visible = !modus;
    alleKnopf.label = l.length && n >= l.length ? 'Keine' : 'Alle';
  };
  const auswahlSetzen = (neu: Set<string>) => {
    baut = true;
    lb.unselect_all();
    for (const z of liZeilen) if (neu.has(z._datei)) lb.select_row(z);
    baut = false;
    gewaehlt = neu;
    if (neu.size === 1) anker = [...neu][0];
    zeigeAuswahl();
  };
  lb.connect('selected-rows-changed', () => { if (baut) return; gewaehlt = new Set(lb.get_selected_rows().map((z) => z._datei)); if (gewaehlt.size === 1) anker = [...gewaehlt][0]; zeigeAuswahl(); });
  let anker = ''; // von hier aus reicht Umschalt+Klick (die ListBox selbst vergisst ihn bei Strg+Klick)
  const bereich = (z, dazu: boolean) => {
    const l = dateien(), a = Math.max(0, l.indexOf(anker)), b = l.indexOf(z._datei);
    auswahlSetzen(new Set([...(dazu ? gewaehlt : []), ...l.slice(Math.min(a, b), Math.max(a, b) + 1)]));
    z.grab_focus();
  };
  /** Kästchen an oder aus. Aus hebt auch die Auswahl auf. */
  const setzeModus = (m: '' | 'waehlen' | 'zusammen', start?: Set<string>) => { modus = m; auswahlSetzen(m ? start ?? gewaehlt : new Set()); };
  /** Gleich nach der laufenden Behandlung: in der Tastenbehandlung keine neuen Promises (GJS 1.80). */
  const danachTun = (fn: () => void) => { GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (lebt) fn(); return GLib.SOURCE_REMOVE; }); return true; };
  // Mit Kästchen schaltet jeder Klick auf die Zeile um, Umschalt+Klick kreuzt den ganzen Bereich dazu an.
  const umschalten = (z) => { const neu = new Set(gewaehlt); if (!neu.delete(z._datei)) neu.add(z._datei); auswahlSetzen(neu); anker = z._datei; z.grab_focus(); };
  const kreuz = new Gtk.GestureClick({ button: Gdk.BUTTON_PRIMARY, propagation_phase: Gtk.PropagationPhase.CAPTURE });
  kreuz.connect('released', (g, _n, x, y) => {
    const st = g.get_current_event_state(), strg = !!(st & Gdk.ModifierType.CONTROL_MASK), um = !!(st & Gdk.ModifierType.SHIFT_MASK);
    const z = modus || strg || um ? lb.get_row_at_y(Math.round(y)) : null;
    if (!z?._datei || lb.pick(x, y, Gtk.PickFlags.DEFAULT)?.get_ancestor(Gtk.Button.$gtype)) return;
    // Die ListBox wählt gleich noch selbst; darum mit dem Stand von vorher und erst danach. Den Klick an sich zu ziehen ging
    // nicht: dann verschluckte sie den nächsten (GTK 4.14).
    const vorher = gewaehlt;
    danachTun(() => { if (!z.get_parent()) return; gewaehlt = vorher; if (um) bereich(z, strg || !!modus); else umschalten(z); });
  });
  lb.add_controller(kreuz);

  // ---- Reihenfolge ändern und löschen: alles bleibt vorgemerkt, bis „Speichern“; Strg+Z nimmt den letzten Schritt zurück ----
  const schritte: (string[] | null)[] = [];
  const setzeReihe = (l: string[] | null, merken = true) => {
    if (merken) schritte.push(reihe);
    const alt = zeilenJetzt().map((r) => r.file);
    reihe = l && (l.length !== alt.length || l.some((x, i) => x !== alt[i])) ? l : null;
    zeichneTitel();
  };
  /** Stehen die Titel von `l` anders als auf der SD-Karte, oder fehlen nur welche? */
  const umgeordnet = (l: string[]) => { const da = new Set(l), alt = zeilenJetzt().map((r) => r.file).filter((x) => da.has(x)); return l.some((x, i) => x !== alt[i]); };
  const zeileVon = (datei?: string) => liZeilen.find((z) => z._datei === datei);
  /** Die Titelzeile, in der `w` steckt. */
  const zeileMit = (w) => { for (; w && w !== tv; w = w.get_parent()) if (w._datei && liZeilen.includes(w)) return w; return null; };
  const verschiebe = (was: Set<string>, um: -1 | 1) => {
    const l = dateien(), n = l.length;
    let anders = false;
    for (let k = 0; k < n; k++) {
      const i = um < 0 ? k : n - 1 - k, j = i + um;
      if (!was.has(l[i]) || j < 0 || j >= n || was.has(l[j])) continue;
      [l[i], l[j]] = [l[j], l[i]]; anders = true;
    }
    if (anders) setzeReihe(l);
    return anders;
  };
  /** Pfeil an der Zeile: verschiebt sie, oder alle gewählten, wenn sie dazugehört. */
  const pfeil = (datei: string, um: -1 | 1) => {
    if (!verschiebe(gewaehlt.has(datei) ? gewaehlt : new Set([datei]), um)) return;
    // Der Zeiger bleibt am verschobenen Titel.
    const k = zeileVon(datei);
    (um < 0 ? (k?._hoch.sensitive ? k._hoch : k?._runter) : (k?._runter.sensitive ? k._runter : k?._hoch))?.grab_focus();
  };
  /** Gezogen: `datei` (oder alle gewählten) an den Platz von `ziel`. */
  const ablegenAuf = (datei: string, ziel: string) => {
    const was = gewaehlt.has(datei) ? gewaehlt : new Set([datei]), l = dateien();
    if (was.has(ziel) || !l.includes(datei)) return;
    const runter = l.indexOf(datei) < l.indexOf(ziel), rest = l.filter((x) => !was.has(x));
    rest.splice(rest.indexOf(ziel) + (runter ? 1 : 0), 0, ...l.filter((x) => was.has(x)));
    setzeReihe(rest);
    zeileVon(datei)?.grab_focus();
  };
  /** Zum Löschen vormerken; gewählt ist danach der nächste Titel, so geht es mit Entf weiter. */
  const loeschen = (was: Set<string>) => {
    const l = dateien(), rest = l.filter((x) => !was.has(x));
    if (rest.length === l.length) return;
    const letzter = l.findLastIndex((x) => was.has(x));
    const weiter = rest[Math.min(rest.length - 1, l.slice(0, letzter).filter((x) => !was.has(x)).length)];
    modus = ''; gewaehlt = new Set(weiter ? [weiter] : []);
    setzeReihe(rest);
    (zeileVon(weiter) ?? tz).grab_focus();
  };
  const zurueck = () => {
    if (!schritte.length || modus === 'zusammen') return;
    const vorher = dateien();
    const l = schritte.pop();
    reihe = l;
    const wieder = (l ?? zeilenJetzt().map((r) => r.file)).filter((x) => !vorher.includes(x));
    if (wieder.length) { modus = ''; gewaehlt = new Set(wieder); }
    zeichneTitel();
    if (wieder.length) zeileVon(wieder[0])?.grab_focus();
  };
  /** Der gedrückte Knopf ist mit seiner Leiste weg: der Zeiger geht zurück an den gewählten Titel, sonst käme Entf nirgends an. */
  const zurListe = () => { if (!zeileMit(tv.get_root()?.get_focus())) (liZeilen.find((z) => gewaehlt.has(z._datei)) ?? liZeilen[0])?.grab_focus(); };
  wahlAb.connect('clicked', () => setzeModus(''));
  wahlHoch.connect('clicked', () => verschiebe(gewaehlt, -1));
  wahlRunter.connect('clicked', () => verschiebe(gewaehlt, 1));
  wahlWeg.connect('clicked', () => loeschen(gewaehlt));
  const gemeint = (r) => (gewaehlt.size > 1 && gewaehlt.has(r.file) ? gewaehlt : new Set([r.file]));
  ta('name', (r) => darf() && umbenennen(r));
  ta('infos', (r) => darf() && infoDialog(fe, nr, r.file, zeilenJetzt()));
  ta('schnitt', (r) => darf() && schnittDialog(fe, nr, r.file, zeilenJetzt()));
  ta('weg', (r) => loeschen(gemeint(r)));
  ta('hoch', (r) => { verschiebe(gemeint(r), -1); zeileVon(r.file)?.grab_focus(); });
  ta('runter', (r) => { verschiebe(gemeint(r), 1); zeileVon(r.file)?.grab_focus(); });
  const inOrdner = (was: Set<string>) => { if (was.size && darf()) verschiebeDialog(fe, nr, dateien().filter((x) => was.has(x)), zeilenJetzt(), () => { if (lebt) setzeModus(''); }); };
  ta('ordner', (r) => inOrdner(gemeint(r)));
  wahlOrdner.connect('clicked', () => inOrdner(gewaehlt));
  ta('zusammen', (r) => { if (darf()) setzeModus('zusammen', gemeint(r)); });

  // Tasten in der Leiste. Alles, was einen Dialog öffnet, über danachTun.
  const tasten = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
  tasten.connect('key-pressed', (_c, key, _code, mods) => {
    const fokus = tv.get_root()?.get_focus();
    if (!fokus || fokus instanceof Gtk.Text || fokus.get_ancestor(Gtk.Popover.$gtype)) return false;
    const m = mods & Gtk.accelerator_get_default_mod_mask(), STRG = Gdk.ModifierType.CONTROL_MASK, ALT = Gdk.ModifierType.ALT_MASK, UM = Gdk.ModifierType.SHIFT_MASK;
    const z = zeileMit(fokus);
    const hoch = key === Gdk.KEY_Up || key === Gdk.KEY_KP_Up, runter = key === Gdk.KEY_Down || key === Gdk.KEY_KP_Down;
    const alleine = z ? gezeigt.findIndex((r) => r.file === z._datei) : -1;
    if (!m) {
      if (key === Gdk.KEY_Escape) { if (!modus && !gewaehlt.size) return false; setzeModus(''); return true; }
      if (key === Gdk.KEY_Delete || key === Gdk.KEY_KP_Delete) {
        if (modus === 'zusammen') return true;
        // Hier meint Entf immer Titel. Den ganzen Ordner löscht es nur im Regal; hier geht das über das Menü „…“.
        if (gewaehlt.size || z) loeschen(gewaehlt.size ? gewaehlt : new Set([z._datei]));
        return true;
      }
      // Von „Titel hinzufügen“ führt der Pfeil in die Liste darunter, nicht ins Leere; ist ein Titel gewählt, zu ihm: Entf meint ihn.
      if (runter && liZeilen.length && fokus.is_ancestor(kopfKnoepfe)) { (liZeilen.find((x) => gewaehlt.has(x._datei)) ?? liZeilen[0]).grab_focus(); return true; }
      if (key === Gdk.KEY_F2) {
        const r = gezeigt.find((x) => x.file === (gewaehlt.size === 1 ? [...gewaehlt][0] : gewaehlt.size ? '' : z?._datei));
        if (r) return danachTun(() => { if (darf()) umbenennen(r); });
        if (!gewaehlt.size) titel.grab_focus();
        return true;
      }
      if (modus && z) {
        // Mit Kästchen wandert nur der Zeiger, Leertaste und Enter kreuzen an.
        if (hoch || runter) { liZeilen[alleine + (hoch ? -1 : 1)]?.grab_focus(); return true; }
        if ([Gdk.KEY_space, Gdk.KEY_KP_Space, Gdk.KEY_Return, Gdk.KEY_KP_Enter].includes(key)) { umschalten(z); return true; }
      }
    }
    if (m === UM && z && (hoch || runter)) { const n = liZeilen[alleine + (hoch ? -1 : 1)]; if (n) { if (!gewaehlt.has(z._datei)) anker = z._datei; bereich(n, false); } return true; }
    if (z && !modus && ((key === Gdk.KEY_Menu && !m) || (key === Gdk.KEY_F10 && m === UM))) return danachTun(() => { if (z.get_mapped()) menueZeigen(gezeigt[alleine], alleine, z, 48, Math.round(z.get_height() / 2)); });
    if (m === STRG && (key === Gdk.KEY_a || key === Gdk.KEY_A) && gezeigt.length) { auswahlSetzen(new Set(dateien())); if (!z) liZeilen[0].grab_focus(); return true; }
    if (m === STRG && (key === Gdk.KEY_z || key === Gdk.KEY_Z) && schritte.length) { zurueck(); return true; }
    if (m === ALT && (hoch || runter) && modus !== 'zusammen' && (gewaehlt.size || z)) { const bei = z?._datei; verschiebe(gewaehlt.size ? gewaehlt : new Set([bei]), hoch ? -1 : 1); if (bei) zeileVon(bei)?.grab_focus(); return true; }
    return false;
  });
  tv.add_controller(tasten);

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
  // Mehrere Alben im Ordner: bei jedem Titel, aus welchem er ist.
  let alben = new Map<string, string>();
  const unterzeile = (r, i) => [String(i + 1).padStart(3, '0'), zeit(r.durationSec), alben.get(r.file.toLowerCase())].filter(Boolean).join(' · ');
  // „Ab hier abschneiden“: solange ein Titel spielt, steht an seiner Zeile die Schere.
  let abHierUhr = 0, abHierKnopf = null, abHierPfad = '';
  const abHierWeg = () => { if (abHierUhr) GLib.source_remove(abHierUhr); abHierUhr = 0; if (abHierKnopf) abHierKnopf.visible = false; abHierKnopf = null; };
  const abHierZeigen = (knopfAb, pfad: string) => {
    abHierWeg();
    if (fe.spielerPfad !== pfad || !fe.spieler) return;
    abHierKnopf = knopfAb; abHierPfad = pfad; knopfAb.visible = true;
    abHierUhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 500, () => {
      if (lebt && fe.spieler && fe.spielerPfad === abHierPfad && !fe.spieler.ended && !reihe && !modus) return true;
      abHierUhr = 0; abHierWeg(); return false;
    });
  };
  const titelVerb: [any, number][] = [];
  const zeichneTitel = () => { trenne(titelVerb); mitMerken(titelVerb, zeichneTitelBauen); };
  // Nach dem Ende spielt die Vorschau weiter wie die Karte: Hörbuch und Album der Reihe nach, Party gemischt, Hörspiel und Einzel hören auf.
  const spKnoepfe: Gtk.Button[] = [];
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
    for (const p of pops) p.popdown();
    spPfade.clear();
    abHierWeg();
    const fokusDatei = zeileMit(tv.get_root()?.get_focus())?._datei;
    baut = true;
    for (const z of liZeilen) liste.remove(z);
    liZeilen = []; tipps = [];
    const alle = ruht ? [] : zeilenJetzt();
    alben = albumsToShow(alle, aktuell()?.title);
    const nachDatei = new Map(alle.map((r) => [r.file, r]));
    gezeigt = reihe ? reihe.map((x) => nachDatei.get(x)).filter(Boolean) : alle;
    const weg = reihe ? alle.filter((r) => !reihe.includes(r.file)) : [];
    leiste.revealed = !!reihe;
    leisteText.label = weg.length ? (umgeordnet(reihe) ? `${weg.length} gelöscht, neue Reihenfolge` : `${plural(weg.length, 'Titel wird', 'Titel werden')} beim Speichern gelöscht`) : 'Neue Reihenfolge nicht gespeichert';
    ruecke.sensitive = schritte.length > 0;
    if (!ruht) beschreibe(alle);
    const n = gezeigt.length;
    gezeigt.forEach((r, i) => {
      const z = new Adw.ActionRow({ title: r.title, subtitle: unterzeile(r, i), title_lines: 2, subtitle_lines: 2, use_markup: false });
      z._datei = r.file;
      const pfad = GLib.build_filenamev([c.volume.root.path, s.name, r.file]);
      const sp = knopf('media-playback-start-symbolic', 'Anhören', ['flat', 'circular']);
      const ab = knopf('edit-cut-symbolic', 'Ab hier abschneiden', ['flat']);
      ab.visible = false;
      spKnoepfe[i] = sp; spPfade.set(pfad, sp);
      if (fe.spieler && fe.spielerPfad === pfad) { fe.spielerKnopf = sp; sp.icon_name = fe.spieler.playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic'; sp.tooltip_text = fe.spieler.playing ? 'Anhalten' : 'Anhören'; }
      if (i === 0 && (__PROBEN__ ? GLib.getenv('TONUINO_SPIEL_TEST') : null) && !(globalThis as any).__spielTest) { (globalThis as any).__spielTest = true; GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => { sp.emit('clicked'); return false; }); }
      sp.connect('clicked', () => { fe.spiele(pfad, sp); if (fe.spieler && fe.spielerPfad === pfad && !reihe) fe.spielerFolge = danach(i); if (isMp3(r.file) && !reihe) abHierZeigen(ab, pfad); else abHierWeg(); });
      ab.connect('clicked', () => {
        const sek = fe.spieler && fe.spielerPfad === pfad ? fe.spieler.timestamp / 1e6 : undefined;
        abHierWeg();
        fe.stoppe?.();
        if (darf()) schnittDialog(fe, nr, r.file, zeilenJetzt(), sek);
      });
      z.add_prefix(sp);
      z.activatable = true;
      // Doppelklick auf die Zeile spielt den Titel, wie der Knopf; läuft er schon, bleibt er laufen.
      const doppel = new Gtk.GestureClick({ button: Gdk.BUTTON_PRIMARY });
      doppel.connect('pressed', (g, n) => { if (n === 2 && !modus && !(g.get_current_event_state() & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.SHIFT_MASK)) && !(fe.spieler && fe.spielerPfad === pfad && fe.spieler.playing)) sp.emit('clicked'); });
      z.add_controller(doppel);
      // Sortieren direkt an der Zeile.
      const hoch = knopf('go-up-symbolic', 'Nach oben', ['flat', 'pfeil']);
      const runter = knopf('go-down-symbolic', 'Nach unten', ['flat', 'pfeil']);
      z.add_css_class('titel-zeile');
      if (i === 0) hoch.sensitive = false;
      if (i === n - 1) runter.sensitive = false;
      hoch.connect('clicked', () => pfeil(r.file, -1));
      runter.connect('clicked', () => pfeil(r.file, 1));
      const mehr = knopf('view-more-symbolic', 'Mehr', ['flat']);
      // ⋮ an einem gewählten Titel gilt für alle gewählten, sonst nur für diesen.
      mehr.connect('clicked', () => { if (!gewaehlt.has(r.file)) auswahlSetzen(new Set()); menueZeigen(r, i, mehr); });
      // Rechtsklick wählt den Titel und öffnet dasselbe Menü.
      const rechts = new Gtk.GestureClick({ button: Gdk.BUTTON_SECONDARY });
      rechts.connect('pressed', (_g, _n, x, y) => { if (modus) return; if (!gewaehlt.has(r.file)) auswahlSetzen(new Set([r.file])); z.grab_focus(); menueZeigen(r, i, z, x, y); });
      z.add_controller(rechts);
      z.add_suffix(ab); z.add_suffix(hoch); z.add_suffix(runter); z.add_suffix(mehr);
      // Ziehen und Ablegen ordnet um, wie die Pfeile.
      const ziehen = new Gtk.DragSource({ actions: Gdk.DragAction.MOVE });
      ziehen.connect('prepare', () => Gdk.ContentProvider.new_for_value(`titel:${i}`));
      ziehen.connect('drag-begin', (src) => src.set_icon(new Gtk.WidgetPaintable({ widget: z }), 20, 20));
      z.add_controller(ziehen);
      const ablegen = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.MOVE);
      ablegen.connect('drop', (_d, wert) => { const m = /^titel:(\d+)$/.exec(String(wert)); (z.get_parent() as Gtk.ListBox)?.drag_unhighlight_row?.(); if (!m || modus) return false; const von = Number(m[1]); if (von !== i) ablegenAuf(gezeigt[von]?.file, r.file); return true; });
      // Wohin es fällt, zeigt die Liste selbst (Gtk.ListBox-Hervorhebung).
      ablegen.connect('enter', () => { (z.get_parent() as Gtk.ListBox)?.drag_highlight_row?.(z); return Gdk.DragAction.MOVE; });
      ablegen.connect('leave', () => (z.get_parent() as Gtk.ListBox)?.drag_unhighlight_row?.());
      z.add_controller(ablegen);
      z._hoch = hoch; z._runter = runter; z._knoepfe = [sp, hoch, runter, mehr]; z._ohneModus = true;
      liste.add(z); liZeilen.push(z);
    });
    baut = false;
    auswahlSetzen(new Set(dateien().filter((x) => gewaehlt.has(x))));
    if (fokusDatei) zeileVon(fokusDatei)?.grab_focus();
    tippsSetzen();
  };
  joinLos.connect('clicked', async () => {
    if (modus !== 'zusammen' || gewaehlt.size < 2) return;
    const zeilen = zeilenJetzt();
    const plan = planJoin(zeilen, gewaehlt);
    const e = aktuell();
    const r = await joinDialog(fe, nr, zeilen, plan, { ordnerTitel: titelVon(), interpret: e?.artist });
    if (!r) return;
    modus = ''; gewaehlt = new Set();
    // Die neue Datei liegt an der Stelle des ersten Titels: die anderen gehen weg wie beim Speichern einer Reihenfolge.
    await reiheSpeichern(plan.order, { gefragt: true, zusammen: { anzahl: plan.files.length, lossless: r.lossless, erster: plan.first } });
  });
  /** Gelesene Titel-Infos: Zeilen nur beschriften, nicht neu bauen (Zeiger, offenes Menü und Bildlauf bleiben). */
  const beschrifte = () => {
    if (reihe || fe.nummeriert.has(nr)) return;
    const alle = zeilenJetzt();
    if (alle.length !== liZeilen.length || alle.some((r, i) => liZeilen[i]._datei !== r.file)) { if (!menueOffen()) zeichneTitel(); return; }
    gezeigt = alle;
    alben = albumsToShow(alle, aktuell()?.title);
    alle.forEach((r, i) => { const z = liZeilen[i]; if (z.title !== r.title) z.title = r.title; const u = unterzeile(r, i); if (z.subtitle !== u) z.subtitle = u; });
    beschreibe(alle);
    namenPunkt();
  };

  // ---- Folgen in diesem Ordner: mit „Mehr als 99 Hörspiele“ oder wenn eine Reihe hineingepackt ist ----
  let folgenOffen: (() => boolean) | null = null;
  let folgenSpeichern: (() => Promise<boolean>) | null = null;
  let folgenEntwurf: { hole: () => any; setze: (e: any) => void } | null = null;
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
    let geaendert = false; // nur Änderungen von Hand halten das Fach fest, nicht ein neuer Stand der Karte
    const modi = episodeModesFor(profile.value);
    let modus = episodeModeFor(aktuell()?.card?.mode ?? 5);
    let fz: any[] = [];
    folgenOffen = () => geaendert && !sameEpisodes(entwurf, gespeichert());
    folgenSpeichern = () => speichereFolgen();
    folgenEntwurf = { hole: () => (folgenOffen() ? entwurf : null), setze: (e) => { entwurf = e; geaendert = true; zeichneFolgen(); } };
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
      const b = menueMitTipp({ icon_name: 'view-more-symbolic', menu_model: m, valign: Gtk.Align.CENTER, css_classes: ['flat'], tooltip_text: 'Mehr' });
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
        }, { touchFolders: aktuell() ? [] : [nr], key });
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
          await addExtraCards(frisch, key);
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
    tv._folgenZeigen = zeichneFolgen;
    zeichneFolgen();
    const folgenAus = effect(() => { extras.value; GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { if (lebt) zeichneFolgen(); return false; }); });
    beimWeg(tv, folgenAus);
  }

  // ---- Ton: Lautstärke und Kleiner machen als Zeilen statt im Menü ----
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
      }, { touchFolders: [nr], key }).catch((er) => fe.meldung(`Speichern hat nicht geklappt: ${fehlerText(er)}`, { fehler: true }));
    });
  };
  verwerfen.connect('clicked', () => { if (kopieAnhalten) { kopieAnhalten(); return; } reihe = null; schritte.length = 0; zeichneTitel(); zurListe(); });
  const titelListe = (l: { title: string }[], n: number) => `${l.map((r) => `„${r.title}“`).slice(0, n).join(', ')}${l.length > n ? ' …' : ''}`;
  const KARTEN_DANACH = 'Karten für einzelne Titel spielen danach vielleicht etwas anderes.';
  /** Hält das Kopieren vor dem Löschen an, solange es läuft. */
  let kopieAnhalten: (() => void) | null = null;
  /** Titel vor dem Löschen auf den Computer kopieren. null: nicht löschen; ohne `kopie`: endgültig löschen, so gewollt. */
  const titelAufheben = async (weg: { file: string; title: string }[]): Promise<{ kopie: Awaited<ReturnType<typeof keepTracks>> | null } | null> => {
    const wer = weg.length === 1 ? `„${weg[0].title}“` : `${weg.length} Titel`;
    const stop = new AbortController();
    const hinten = aufgabe(`${wer} ${weg.length === 1 ? 'wird' : 'werden'} gelöscht`, { anhalten: () => stop.abort() });
    kopieAnhalten = () => { verwerfen.sensitive = false; stop.abort(); };
    amSpeichern = true; liste.sensitive = ruecke.sensitive = false;
    verwerfen.label = 'Anhalten'; verwerfen.sensitive = true;
    const stand = kopierStand(hinten);
    try {
      return { kopie: await keepTracks(nr, weg.map((r) => r.file), { key, rows: weg, signal: stop.signal, onKept: stand.onKept, onProgress: (n, von) => { stand.onProgress(n, von); leisteText.label = `Kopie zum Zurückholen … ${prozent(n, von)} %`; } }) };
    } catch (e) {
      if (stop.signal.aborted) { fe.meldung('Nichts gelöscht', { fehler: false }); return null; }
      if (onlyTrashFailed(e)) return (await trotzdemLoeschen(fe, wer, e)) ? { kopie: null } : null;
      fe.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`, { fehler: true });
      return null;
    } finally {
      hinten.fertig(); kopieAnhalten = null; amSpeichern = false;
      liste.sensitive = !fe.nummeriert.has(nr); verwerfen.label = 'Verwerfen'; verwerfen.sensitive = false;
    }
  };
  /**
   * Speichert `liste` als neue Reihenfolge; Titel, die fehlen, werden gelöscht. Auch der Weg nach „Zusammenfügen“
   * (`zusammen`: so viele Titel wurden einer). `gefragt`: das Löschen ist schon bestätigt. Liefert, ob es geklappt hat.
   */
  const reiheSpeichern = async (liste: string[], o: { gefragt?: boolean; zusammen?: { anzahl: number; lossless: boolean; erster: string } } = {}) => {
    if (fe.wartet(nr)) return false;
    // Nie Dateien löschen, die in der gezeigten Liste gar nicht vorkommen.
    if (veraltet()) { neuEinlesen(); return false; }
    const alle = zeilenJetzt();
    const weg = alle.filter((r) => !liste.includes(r.file));
    // Lassen sich die Titel zurückholen, braucht es keine Rückfrage. Beim Zusammenfügen steckt ihr Ton schon in der neuen Datei.
    const grund = weg.length && !o.zusammen ? await warumEndgueltig(weg.reduce((n, r) => n + r.size, 0)) : null;
    if (grund && !o.gefragt && !(await fe.frage(`${plural(weg.length, 'Titel', 'Titel')} endgültig löschen?`, `${titelListe(weg, 5)}\n\n${grund} ${KARTEN_DANACH}`, umgeordnet(liste) ? 'Löschen und speichern' : 'Endgültig löschen', Adw.ResponseAppearance.DESTRUCTIVE))) return false;
    const now = card.value?.scan ?? c.scan;
    const ff = now?.folders.find((x) => x.number === nr);
    if (!ff) { fe.meldung('Speichern geht gerade nicht: Der Ordner ist nicht mehr auf der SD-Karte.', { fehler: true }); return false; }
    if (veraltet()) { neuEinlesen(); return false; } // während der Frage geändert
    const plan = planReorder(ff, liste, { pureNumbers: settings.value.pureNumbers, tempDirs: now.tempDirs });
    if (plan.leftovers.length) { fe.meldung(`Speichern geht gerade nicht: ${plan.leftovers[0]}`, { fehler: true }); return false; }
    fe.stoppeWenn?.(fe.imOrdner(nr));
    sichern.sensitive = verwerfen.sensitive = false;
    let kopie: Awaited<ReturnType<typeof keepTracks>> | null = null;
    if (weg.length && !o.zusammen && !grund) {
      const k = await titelAufheben(weg);
      if (k === null || veraltet()) {
        void k?.kopie?.removed();
        sichern.sensitive = verwerfen.sensitive = true;
        if (k) neuEinlesen(); else if (lebt) zeichneTitel();
        return false;
      }
      kopie = k.kopie;
    }
    leisteText.label = 'Wird gespeichert …';
    // Die Dateien bekommen neue Nummern: eine Auswahl nach Dateinamen träfe danach andere Titel.
    // Auch der Zeiger bleibt am Titel, nicht am alten Dateinamen (sonst träfe das nächste Entf einen anderen).
    const zeiger = liste.indexOf(zeileMit(tv.get_root()?.get_focus())?._datei);
    const schritteVorher = schritte.splice(0); setzeModus('');
    const behalten = liste.map((x) => alle.find((r) => r.file === x)).filter(Boolean);
    let ok = false, unveraendert = false;
    try {
      amSpeichern = true;
      const run = await runRepair(plan, { kind: 'order', key, prepare: (cat) => applyShownRows(cat, nr, behalten, { fill: true }), folders: () => [nr], order: { folder: nr, list: liste, merged: o.zusammen?.erster } });
      // Noch nichts geändert (keine Schreibrechte): das Vorgemerkte bleibt stehen. Sonst gleich weg damit, bevor hier wieder
      // etwas dauert: mit Vorgemerktem baute sich die Leiste nach dem Einlesen nicht neu und zeigte alte Zahlen.
      unveraendert = !!run.result.error && !o.zusammen && !run.done.length && !veraltet();
      if (!unveraendert) reihe = null;
      if (run.coverError) fe.meldung(`Die Cover ließen sich nicht neu ablegen: ${run.coverError}`, { fehler: true });
      const geloescht = await kopie?.removed();
      const rueck = geloescht?.length ? { aktion: { label: 'Rückgängig', run: () => {
        // Vorher fragen: Das Zurückholen rückt die Karten selbst schon weiter.
        const noch = card.value?.catalog && isCard(card.value, key) ? cardsStillSo(card.value.catalog, run.cards) : [];
        void zurueckholen(fe, geloescht, { still: true }).then(async (weiter) => {
          if (!weiter || !isCard(card.value, key)) return;
          // Sind alle Titel wieder da, spielen auch die Karten wieder, was sie davor spielten. Eine neue Reihenfolge bleibt (auch eine von zwischendurch): dann passen die alten Nummern nicht.
          const ganz = noch.length > 0 && allBack(alle, card.value?.scan?.folders.find((x) => x.number === nr));
          if (ganz) await updateCatalog((cat) => undoCardChanges(cat, noch, true), { key });
          // Die anderen Karten in der Hand passen nicht: seit dem Löschen beschrieben, oder die Titel stehen jetzt anders.
          if (card.value?.catalog && isCard(card.value, key)) await kartenNeu(fe, cardsAfterUndo(card.value.catalog, run.cards, weiter, ganz));
        }).catch((e) => fe.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }));
      } } } : {};
      if (run.result.error) {
        if (unveraendert) schritte.push(...schritteVorher);
        fe.meldung(`${unveraendert ? 'Speichern hat nicht geklappt' : 'Nicht alles wurde gespeichert'}: ${run.result.error.message}${o.zusammen ? ' Der zusammengefügte Titel steht schon an der Stelle des ersten.' : ''}`, { fehler: true, ...rueck });
        void kartenNeu(fe, run.cards);
      } else {
        ok = true;
        const paket = card.value?.volume.access === 'snapshot' ? ' Kommt mit dem nächsten Paket auf die SD-Karte.' : '';
        // Erst die Karten, dann die Meldung mit „Rückgängig“: unter der Frage liefe sie sonst ab.
        void kartenNeu(fe, run.cards).then((jetzt) => fe.meldung(o.zusammen ? `${plural(o.zusammen.anzahl, 'Titel', 'Titel')} zusammengefügt. ${o.zusammen.lossless ? 'Ohne Umwandeln.' : 'Neu umgewandelt.'}${paket}` : weg.length ? `${plural(weg.length, 'Titel', 'Titel')} gelöscht` : 'Neue Reihenfolge gespeichert', jetzt ? {} : rueck));
      }
    } catch (e) { fe.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); }
    amSpeichern = false;
    sichern.sensitive = verwerfen.sensitive = true;
    if (lebt) zeichneTitel();
    if (lebt && ok && zeiger >= 0) { const neu = plan.steps.findLast((x): x is Extract<typeof x, { op: 'move' }> => x.op === 'move' && x.toDir[0] === ff.name && Number.parseInt(x.name, 10) === zeiger + 1)?.name; zeileVon(neu)?.grab_focus(); }
    return ok;
  };
  sichern.connect('clicked', () => { if (reihe) void reiheSpeichern(reihe); });

  /**
   * Ungespeicherte Reihenfolge beim Verlassen: fragen statt still verwerfen.
   * `weiter` läuft nach „Speichern“ (wenn es geklappt hat) oder „Verwerfen“; mit `zurueck` gibt es auch „Abbrechen“.
   */
  let frageOffen = false;
  const frageReihe = (weiter: () => void, zurueck: boolean) => {
    if (!reihe || frageOffen) return;
    frageOffen = true;
    const liste = reihe;
    const weg = zeilenJetzt().filter((r) => !liste.includes(r.file));
    // Nur gelöscht: dann sagt die Frage auch nur das.
    const nurWeg = weg.length > 0 && !umgeordnet(liste);
    const zeige = (grund: string | null) => {
      const a = new Adw.AlertDialog({
        heading: weg.length ? `${plural(weg.length, 'Titel', 'Titel')} aus „${titelVon()}“ ${grund ? 'endgültig ' : ''}löschen${nurWeg ? '' : ' und Reihenfolge speichern'}?` : `Neue Reihenfolge von „${titelVon()}“ speichern?`,
        body: weg.length ? `${titelListe(weg, 3)}${grund ? `\n\n${grund} ${KARTEN_DANACH}` : ''}` : '',
      });
      zurKarte(fe, a);
      if (zurueck) a.add_response('zurueck', 'Abbrechen');
      a.add_response('verwerfen', nurWeg ? 'Nicht löschen' : 'Verwerfen');
      a.add_response('speichern', nurWeg ? 'Löschen' : weg.length ? 'Löschen und speichern' : 'Speichern');
      a.set_response_appearance('speichern', grund ? Adw.ResponseAppearance.DESTRUCTIVE : Adw.ResponseAppearance.SUGGESTED);
      a.set_default_response(grund ? (zurueck ? 'zurueck' : 'verwerfen') : 'speichern');
      a.set_close_response(zurueck ? 'zurueck' : 'verwerfen');
      a.connect('response', (_a, antwort) => {
        frageOffen = false;
        if (antwort === 'zurueck') return;
        if (antwort === 'verwerfen') { reihe = null; schritte.length = 0; if (lebt) zeichneTitel(); weiter(); return; }
        void reiheSpeichern(liste, { gefragt: true }).then((ok) => { if (ok) weiter(); });
      });
      a.present(fe.win);
    };
    if (!weg.length) { zeige(null); return; }
    // Inzwischen eine andere SD-Karte: dort gibt es nichts zu fragen.
    void warumEndgueltig(weg.reduce((n, r) => n + r.size, 0)).then((grund) => { if (veraltet()) frageOffen = false; else zeige(grund); });
  };
  /** Geänderte Folgen beim Verlassen: dieselbe Frage wie bei der Reihenfolge. */
  const frageFolgen = (weiter: () => void, zurueck: boolean) => {
    if (!folgenOffen?.() || frageOffen) return;
    frageOffen = true;
    const a = new Adw.AlertDialog({ heading: `Geänderte Folgen von „${titelVon()}“ speichern?` });
    zurKarte(fe, a);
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
  /** Die Dateien des Ordners bekommen gerade neue Nummern (nach dem Verschieben): Titel so lange nur ansehen. */
  tv._ruht = () => { kopfText(); liste.sensitive = !fe.nummeriert.has(nr); };
  tv._ruht();
  /** Für main.ts (Fach wechseln, schließen): true, wenn erst gefragt wird; `weiter` läuft danach. */
  tv._verlassen = (weiter: () => void) => { if (!ungespeichert()) return false; frageAlles(weiter, true); return true; };
  /** Ordner wird gelöscht: Ungespeichertes ist hinfällig, ohne Frage verwerfen. */
  tv._wegwerfen = () => { reihe = null; modus = ''; tv._verwerfen?.(); };
  // Fenster schließen: die Frage von main.ts (Schreiben läuft) kommt zuerst, dann diese. Eigene Marke: „Trotzdem
  // schließen“ dort sagt nichts über die Reihenfolge.
  const schliessen = fe.win?.connect?.('close-request', () => {
    if (!ungespeichert() || fe._fachZuOk) return false;
    frageAlles(() => { fe._fachZuOk = true; fe.win.close(); }, true);
    return true;
  });
  zeichneTitel(); namenPunkt();
  void wennRuhig().then(() => lebt && liesTags(c, card.value?.scan?.folders.find((x) => x.name === f.name) ?? f, aktuell() ?? entry, () => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { if (lebt) beschrifte(); return false; }), () => lebt))
    .catch((e) => { if (lebt) fe.meldung(`Titel-Infos ließen sich nicht lesen: ${fehlerText(e)}`, { fehler: true }); });

  // Einstellungen „Selbst aufnehmen“ und „Titelansagen“ wirken sofort.
  const aus = effect(() => {
    aufKnopf.visible = recordingOffered() && !!aufnahmeProgramm();
    const ansagen = settings.value.announceTitles && hatMp3;
    mAnsagen.remove_all();
    if (ansagen) { mAnsagen.append('Titelansagen hinzufügen …', 'fach.ansagen'); mAnsagen.append('Titelansagen entfernen …', 'fach.ansagenweg'); }
    // Zusatzfunktion „Titel zusammenfügen“ auch für Titel, die schon im Fach liegen.
    const zusammen = settings.value.joinTracks && f.tracks.length > 1;
    if (zusammen) mAnsagen.append('Titel zusammenfügen …', 'fach.zusammen');
    sZus.remove_all(); vZus.remove_all();
    if (zusammen) { sZus.append('Mit anderen zusammenfügen …', 't.zusammen'); vZus.append('Zusammenfügen …', 't.zusammen'); }
    if (!zusammen && modus === 'zusammen') setzeModus('');
  });

  tv._haengt = () => !!reihe || !!modus || !!folgenOffen?.(); // Ungespeichertes: nicht neu bauen
  // Auswahl und Fokus behalten, wenn main.ts das Fach neu baut (z. B. nach dem Umbenennen).
  tv._auswahl = () => ({ gewaehlt, fokus: zeileMit(tv.get_root()?.get_focus())?._datei });
  tv._auswahlAuf = (a) => { auswahlSetzen(new Set(dateien().filter((x) => a.gewaehlt.has(x)))); if (a.fokus) danachTun(() => zeileVon(a.fokus)?.grab_focus()); };
  /** Strg+S: Name und Interpret, dann Reihenfolge und Löschungen, sonst die Folgen. */
  tv._speichern = () => {
    titelFeld.los(); interpretFeld.los();
    if (reihe) { if (sichern.sensitive) void reiheSpeichern(reihe); }
    else if (folgenOffen?.()) void folgenSpeichern?.().then((ok) => { if (ok) { fe.meldung('Folgen gespeichert'); if (lebt) tv._folgenZeigen?.(); } });
  };
  tv._neuEinlesen = neuEinlesen;
  /** Ungespeichertes auf die neu gebaute Seite mitnehmen, wenn nur die Karte neu eingebunden wurde. Liefert, was `_vorgemerktAuf` dort braucht. */
  tv._mitnehmen = () => (nurUmgezogen() ? { reihe, schritte: [...schritte], folgen: folgenEntwurf?.hole() } : null);
  tv._vorgemerktAuf = (v) => {
    schritte.push(...v.schritte);
    if (v.folgen) folgenEntwurf?.setze(v.folgen);
    if (v.reihe) setzeReihe(v.reihe, false);
  };
  beimWeg(tv, () => {
    // Fach weg (anderes Fach, Schließen), Reihenfolge noch offen: wenigstens danach fragen. Speichern geht auch jetzt noch.
    if (ungespeichert() && card.value?.status === 'ready' && !veraltet()) frageAlles(() => undefined, false);
    if (schliessen) fe.win.disconnect(schliessen);
    abHierWeg();
    lebt = false;
    aus();
    if (tippUhr) GLib.source_remove(tippUhr);
    tippUhr = 0; tipps = [];
    // Zeilen aus der Liste nehmen: sonst hält GJS die ganze Seite fest.
    for (const z of liZeilen) liste.remove(z);
    liZeilen = []; gezeigt = []; menueFuer = null; menueVon = null;
    fe._fachAkt = null;
    // Die ganze Seite abbauen, sobald sie aus der Seitenleiste ist: Knöpfe mit JS-Rückrufen halten sonst über ihre
    // Eltern den ganzen Baum fest, je 120-Titel-Fach einige MB.
    trenne(titelVerb);
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      if (tv.get_parent()) return GLib.SOURCE_REMOVE;
      trenne(verb);
      // Erst jetzt abhängen: die Seite ist weg, GTK hat dem Mauszeiger ein neues Ziel gegeben (siehe oben bei `pops`).
      for (const p of pops) if (p.get_parent()) p.unparent();
      try {
        const bilder = (w) => { for (let k = w.get_first_child(); k; k = k.get_next_sibling()) { if (k instanceof Gtk.Picture) k.set_paintable(null); bilder(k); } };
        bilder(tv);
        tv.set_content(null);
        for (const b of [hb, leiste, wahlLeiste]) tv.remove(b);
      } catch (e) { logError(e); }
      return GLib.SOURCE_REMOVE;
    });
  });
  return tv;
}
