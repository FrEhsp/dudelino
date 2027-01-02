// „Entdecken“: freie Hörspiele, Hörbücher und Lieder, Suche, Art und Alter,
// Regale je Sendung, die Seite einer Quelle mit Reinhören, Auswahl und „Zur Box hinzufügen“. Laden und Übergabe an
// „Titel hinzufügen“ macht der Controller der App (features/sources/state.ts), hier nur die GTK-Oberfläche.
import type { Fenster } from './main';
import { linkOeffnen } from './links';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { effect } from '@preact/signals';
import { card, plat } from '../../src/app/state';
import { sourcesListText } from '../../src/core/sources/origin';
import { route, parseHash } from '../../src/app/router';
import { formatBytes, plural } from '../../src/app/format';
import { toast } from '../../src/ui/components/Toast';
import { AUDIO_EXTENSIONS, isAudioFile, readTrackInfo } from '../../src/core/library/tags';
import { commercialHint, missingSeries } from '../../src/core/sources/commercial';
import { AGE_BANDS, agesLabel, CATEGORY_CHOICES, CATEGORY_LABEL, filesInOrder, fitsBand, itemSeconds, recommendations, search, searchWords, storyGroups } from '../../src/core/sources/filter';
import { defaultCardMode, guessSavedChoice, isWholeWork, matchDropped, pickOfChoice, picksOf, plannedBytes, plannedSeconds, safeName, savedChoices, sharedStories } from '../../src/core/sources/handoff';
import { embedOf, listenOf, playerName } from '../../src/core/sources/providers';
import { rightsBadge } from '../../src/core/sources/licence';
import {
  blockerText, BUSY_HINT, canAddUnmatched, checkedLine, countLabel, creatorsLine, dayLabel, deliveryOf, directFirst, directItemsFirst, directPicksFirst, eachLabel, entryRightsBadge, goesOf, needsSigns, hiddenText, hitsSummary, itemMeta,
  lengthLabel, listHeading, noneLabel, notAudioText, nothingToAddText, OFFLINE_HINT, opensFile, partWord, pickAges, pickAgesLabel, pickLengthLabel, pickText, pickTitle,
  progressLine, rightsBox, saveHeading, saveSteps, selectionLine, titleWithoutReader, waitingText, whichQuestion, whichText, isPageFile, OWN_PAGE_BUTTON, OWN_PAGE_HINT, ownPageOf, withPageFile,
} from '../../src/features/sources/labels';
import { reportHref } from '../../src/features/sources/links';
import { browseShelves, coverOf, SHELF_MAX, shortTitle, storyMeta } from '../../src/features/sources/rows';
import {
  addFromSources, addSaved, blocker, cancelRun, canUpdateList, cardModeChoice, cardModeFor, confirmBig, continueWithout, currentIndex, dropFallback, ensureIndex, enterSource,
  focusItem, handOffBlocker, indexState, kindChoice, localListMode, offeredKinds, online, packageMode, pickedKeys, prefs, resumeHandOff, retryMissing, run, searchText,
  setOnline, setPicked, togglePicked, updatePrefs,
} from '../../src/features/sources/state';
import { canWatchDownloads, downloadWatch, startWatch, stopWatch } from '../../src/features/sources/downloadsWatch';
import { markTaken, newMemory, settledFiles, WATCH_POLL_MS } from '../../src/core/sources/downloadsWatch';
import { hinzufuegen } from './hinzufuegen';
import { pixbufLesen, texturAusPixbuf } from './bilder';
import { beimWeg, menueMitTipp } from './weg';
import { pfadVon } from './dienst';
import { anleitungZeile } from './ziffer';
import { seiteAbbauen } from './bastler';
import { setzeVorladen } from './startkarte';
import type { Netzstueck } from './spieler';

const INFO = 'Nur Quellen, die legal und kostenlos sind. Altersangaben sind Richtwerte.';
const SONGS_NOTE = 'Bisher nur wenige freie Kinderlieder.';
const TEENS_NOTE = 'Für Jugendliche ist die Auswahl noch klein. Viele Hörspiele für Jugendliche gibt es nicht kostenlos zum Herunterladen.';
const STORY_NOTE = 'Die Teile einer Geschichte kommen zusammen auf eine Karte, der Reihe nach.';
const PART_WORD = { 'archive-album': 'Lied' };
const fehlerText = (e: any) => (e?.message ?? String(e));
/** Je Beobachtung: was im Download-Ordner schon gesehen und übernommen ist. */
const GESEHEN = new Map();

// ---------- Brücke zur App: Adresse, Online, Meldungen ----------
let F = null;
function bruecke(f: Fenster) {
  if (F) return;
  F = f;
  if ((__PROBEN__ ? GLib.getenv('TONUINO_DEBUG') : null)) effect(() => printerr(`entdecken: ${JSON.stringify(indexState.value).slice(0, 300)} ${currentIndex.value?.from} ${currentIndex.value?.index.entries.length}`));
  // navigate() setzt location.hash: hier wird daraus route.value, und „Musik auf die SD-Karte“/„Titel hinzufügen“ öffnet den Dialog.
  let hash = '';
  Object.defineProperty(globalThis.location, 'hash', { configurable: true, get: () => hash, set: (h) => { hash = h; route.value = parseHash(h); } });
  effect(() => {
    const r = route.value;
    if (r.page === 'add' || r.page === 'musik') GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { hinzufuegen(f, 'folder' in r ? r.folder : undefined); return false; });
    else if (r.page === 'box') f.stack.set_visible_child_name('box');
  });
  const mon = Gio.NetworkMonitor.get_default();
  // Wieder online: eine Liste, die nicht laden konnte, holt setOnline gleich nach. GLib meldet jeden Wechsel mehrmals.
  mon.connect('network-changed', (_m, an) => { if (an !== online.peek()) setOnline(an); });
}

const oeffne = (url) => { if ((__PROBEN__ ? GLib.getenv('TONUINO_DEBUG') : null)) printerr('oeffne ' + url); if (url) linkOeffnen(F, url); };
const label = (text, klassen = [], extra = {}) => new Gtk.Label({ label: text, wrap: true, xalign: 0, css_classes: klassen, ...extra });
const zeile = (titel, unter?, extra = {}) => new Adw.ActionRow({ title: titel, subtitle: unter ?? '', title_lines: 0, subtitle_lines: 0, use_markup: false, ...extra });
const vbox = (sp = 12, extra = {}) => new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: sp, ...extra });
const hbox = (sp = 12, extra = {}) => new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, spacing: sp, ...extra });
const leeren = (box) => { for (let k = box.get_first_child(); k; k = box.get_first_child()) box.remove(k); };

/** Umschalter in einer Reihe (wie Segmented): [{value,label}] */
function umschalter(optionen, wert, aendern) {
  const b = hbox(0, { css_classes: ['linked'], valign: Gtk.Align.CENTER });
  let erster = null;
  for (const o of optionen) {
    const t = new Gtk.ToggleButton({ label: o.label, active: o.value === wert });
    if (erster) t.set_group(erster); else erster = t;
    t.connect('toggled', () => { if (t.active && o.value !== wert) aendern(o.value); });
    b.append(t);
  }
  return b;
}

/** Ein Hinweis in einer Karte, mit Knopf daneben. */
/**
 * Eine seitlich rollende Reihe nimmt dem Mausrad das Hoch und Runter nicht weg: das Rad rollt die Seite weiter,
 * Umschalt+Rad und das Touchpad seitlich rollen die Reihe.
 */
function radNachUnten(sw) {
  const rad = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.BOTH_AXES });
  rad.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
  rad.connect('scroll', (c, dx, dy) => {
    if (dx !== 0 || dy === 0 || (c.get_current_event_state() & Gdk.ModifierType.SHIFT_MASK)) return false;
    let w = sw.get_parent();
    while (w && !(w instanceof Gtk.ScrolledWindow)) w = w.get_parent();
    if (!w) return false;
    const a = w.vadjustment;
    const schritt = c.get_unit?.() === Gdk.ScrollUnit.SURFACE ? dy : dy * Math.max(40, a.page_size ** (2 / 3));
    a.value = Math.max(a.lower, Math.min(a.upper - a.page_size, a.value + schritt));
    return true;
  });
  sw.add_controller(rad);
  return sw;
}

/** Breite Knopfreihe: im schmalen Fenster seitlich rollbar statt abgeschnitten. */
function rollbar(w) {
  return radNachUnten(new Gtk.ScrolledWindow({ child: w, hscrollbar_policy: Gtk.PolicyType.EXTERNAL, vscrollbar_policy: Gtk.PolicyType.NEVER, propagate_natural_width: true, propagate_natural_height: true, hexpand: true }));
}

function hinweis(text, knopf?, klasse = '') {
  const b = hbox(12, { css_classes: ['card', ...(klasse ? [klasse] : [])], margin_bottom: 4 });
  const l = label(text, [], { hexpand: true, margin_top: 12, margin_bottom: 12, margin_start: 14, margin_end: knopf ? 0 : 14 });
  b.append(l);
  if (knopf) { knopf.valign = Gtk.Align.CENTER; knopf.margin_end = 12; b.append(knopf); }
  return b;
}

// ---------- Cover: aus dem Netz, im Cache-Ordner gemerkt ----------
// Bilder erst laden, wenn sie in den sichtbaren Bereich kommen; höchstens 200 MB auf der
// Platte (älteste zuerst weg); im Speicher nur die zuletzt gebrauchten, und beim Verlassen einer Quelle frei.
const coverOrdner = GLib.build_filenamev([GLib.get_user_cache_dir(), 'tonuino-studio-gtk', 'cover']);
const CACHE_MAX = 200 * 1024 * 1024;
const TEXTUREN_MAX = 160;
const texturen = new Map<string, any>();
const warten = new Map<string, Promise<any>>();
const schlange = [];
let laufend = 0;
function merke(url, t) { texturen.delete(url); texturen.set(url, t); while (texturen.size > TEXTUREN_MAX) texturen.delete(texturen.keys().next().value); }
function coverTextur(url): Promise<any> {
  const t0 = texturen.get(url);
  if (t0) { merke(url, t0); return Promise.resolve(t0); }
  let p = warten.get(url);
  if (p) return p;
  p = new Promise((ok) => { schlange.push({ url, ok }); weiter(); });
  warten.set(url, p);
  return p;
}
function weiter() {
  while (laufend < 4 && schlange.length) {
    const { url, ok } = schlange.shift();
    laufend++;
    ladeCover(url).catch((e) => { if ((__PROBEN__ ? GLib.getenv('TONUINO_DEBUG') : null)) printerr(`cover ${url}: ${e}`); return null; }).then((t) => { if (t) merke(url, t); warten.delete(url); laufend--; ok(t); weiter(); });
  }
}
const lies = (pfad) => new Promise<Uint8Array | null>((ok) => {
  Gio.File.new_for_path(pfad).load_contents_async(null, (d, r) => { try { const [, b] = d.load_contents_finish(r); ok(b?.length ? b : null); } catch { ok(null); } });
});
/** Größtes Cover auf der Seite (200) mal Skalierung des Bildschirms: in voller Größe lägen bis zu 170 MB im Speicher. */
const COVER_KANTE = 200;
const skala = () => { let s = 1; const m = Gdk.Display.get_default().get_monitors(); for (let i = 0; i < m.get_n_items(); i++) s = Math.max(s, (m.get_item(i) as Gdk.Monitor).get_scale_factor()); return s; };
const alsTextur = async (b: Uint8Array) => texturAusPixbuf(await pixbufLesen(b, COVER_KANTE * skala(), true));
async function ladeCover(url) {
  const datei = GLib.build_filenamev([coverOrdner, GLib.compute_checksum_for_string(GLib.ChecksumType.SHA1, url, -1)]);
  const da = await lies(datei); // fehlt die Datei, kommt das Bild aus dem Netz
  if (da) return alsTextur(da);
  if (online.value === false) return null;
  const r = await fetch(url, { maxBytes: 30_000_000 } as any);
  // Ungelesen hielte die Antwort ihre Verbindung, bis der GC sie findet (die Antwort kommt als Strom).
  if (!r.ok) { void r.body?.cancel?.(); return null; }
  const b = await r.bytes();
  const t = await alsTextur(b);
  try { GLib.mkdir_with_parents(coverOrdner, 0o755); if (b.length <= 1_500_000) { GLib.file_set_contents(datei, b); cacheAufraeumen(); } }
  catch (e) { if ((__PROBEN__ ? GLib.getenv('TONUINO_DEBUG') : null)) printerr(`cover nicht gemerkt: ${e}`); }
  return t;
}
// Startkarte: beim ersten Start einige Cover vorladen (startkarte.ts).
setzeVorladen((urls) => { if (online.value !== false) GLib.timeout_add(GLib.PRIORITY_LOW, 3000, () => { for (const u of urls) void coverTextur(u); return false; }); });
/** Hält den Ordner unter 200 MB: einmal pro Start, danach höchstens alle 50 neuen Bilder. */
let neueSeitAufraeumen = 50;
function cacheAufraeumen() {
  if (++neueSeitAufraeumen < 50) return;
  neueSeitAufraeumen = 0;
  GLib.idle_add(GLib.PRIORITY_LOW, () => {
    try {
      const ordner = Gio.File.new_for_path(coverOrdner);
      const en = ordner.enumerate_children('standard::name,standard::size,time::modified', Gio.FileQueryInfoFlags.NONE, null);
      const dateien = [];
      let gesamt = 0;
      for (let i = en.next_file(null); i; i = en.next_file(null)) { const g = i.get_size(); gesamt += g; dateien.push({ n: i.get_name(), g, t: i.get_modification_date_time()?.to_unix() ?? 0 }); }
      en.close(null);
      if (gesamt <= CACHE_MAX) return false;
      dateien.sort((a, b) => a.t - b.t);
      for (const d of dateien) { if (gesamt <= CACHE_MAX * 0.9) break; try { ordner.get_child(d.n).delete(null); gesamt -= d.g; } catch { /* schon weg */ } }
    } catch (e) { printerr(`cover-cache: ${e}`); }
    return false;
  });
}

/**
 * Lädt Bilder erst, wenn sie in die Nähe des sichtbaren Bereichs kommen. Ein Wächter je Rollfläche
 * (Übersicht, Quelle); waagrechte Reihen melden sich mit `reihe()`.
 */
function waechter(sw) {
  const offen = new Set<any>();
  let geplant = 0;
  const pruefe = () => {
    geplant = 0;
    const H = sw.get_height(), W = sw.get_width();
    if (!H || !W) return false;
    for (const e of offen) {
      if (!e.w.get_mapped()) continue;
      const [ok, r] = e.w.compute_bounds(sw);
      if (!ok) continue;
      const x = r.get_x(), y = r.get_y();
      if (y + r.get_height() >= -150 && y <= H + 150 && x + r.get_width() >= -100 && x <= W + 100) { offen.delete(e); e.lade(); }
    }
    return false;
  };
  const bald = () => { if (!geplant) geplant = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, pruefe); };
  const hoere = (roll) => { for (const a of [roll.vadjustment, roll.hadjustment]) { a.connect('value-changed', bald); a.connect('notify::page-size', bald); a.connect('notify::upper', bald); } };
  hoere(sw);
  return {
    bilder: [] as any[],
    neu(w, lade) { offen.add({ w, lade }); w.connect('map', bald); bald(); },
    reihe(roll) { hoere(roll); },
    /** Innere Rollflächen (z. B. die einer Adw.PreferencesPage) mit anhören. */
    innen(w, tiefe = 3) { for (let k = w.get_first_child(); k && tiefe > 0; k = k.get_next_sibling()) { if (k instanceof Gtk.ScrolledWindow) hoere(k); else this.innen(k, tiefe - 1); } },
    leeren() { offen.clear(); },
    /** Beim Verlassen: Bilder los, Texturen frei, die nur hier gebraucht wurden. */
    frei(behalten?: Set<string>) { offen.clear(); for (const { bild, url } of this.bilder.splice(0)) { bild.paintable = null; if (!behalten?.has(url)) texturen.delete(url); } },
  };
}
let W = null; // der Wächter der Fläche, die gerade gebaut wird
let uebersichtW = null;

/** Ein Bild der Quelle in fester Größe; bis es da ist (oder ohne Bild) ein ruhiges Feld mit Symbol. */
function cover(url, breite, hoehe = breite, nichtStrecken = false) {
  const feld = new Gtk.Overlay({ valign: Gtk.Align.CENTER, halign: Gtk.Align.CENTER });
  const bild = F.festesBild({ css_classes: ['card', 'quelle-cover'] }, breite, hoehe);
  feld.set_child(bild);
  const platz = new Gtk.Image({ icon_name: 'folder-music-symbolic', pixel_size: Math.max(16, Math.min(48, Math.round(breite / 3))), css_classes: ['dim-label'], halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, can_target: false });
  feld.add_overlay(platz);
  if (url) {
    const w = W;
    const lade = () => void coverTextur(url).then((t) => {
      if (!t) return;
      // Kleines Bild nicht hochziehen, sonst wird es unscharf: so groß zeigen, wie es ist.
      const tw = t.get_width() / Math.max(1, bild.get_scale_factor());
      if (nichtStrecken && tw < breite) { const th = t.get_height() / Math.max(1, bild.get_scale_factor()); bild._b = Math.round(tw); bild._h = Math.round(Math.min(hoehe, th)); bild.queue_resize(); }
      // Winzige Bilder (OHRKA: 78×52-Zeichen statt Cover): ganz zeigen, nicht anschneiden.
      if (tw * 2 <= breite) { bild.content_fit = Gtk.ContentFit.SCALE_DOWN; bild.add_css_class('quelle-klein'); }
      bild.paintable = t; platz.visible = false; w?.bilder.push({ bild, url });
    });
    if (w) w.neu(feld, lade); else lade();
  }
  return feld;
}

// ---------- Reinhören ----------
/** Was die Abspielleiste zu einem Titel aus „Entdecken“ zeigt. */
const hoerstueck = (entry, titel: string, unter: string, bild?: string, dauer?: number): Netzstueck => ({
  dauer,
  titel, unter: unter === titel ? '' : unter, bild: bild ? coverTextur(bild) : null,
  oeffnen: () => { F.stack.set_visible_child_name('entdecken'); quelleOeffnen(F, entry.id); }, tipp: `Zu „${entry.title}“`,
  fehler: `${partWord(entry)} ließ sich hier nicht abspielen. Reinhören geht auf der Webseite von ${entry.publisher}.`,
});
/** Spielt in der Leiste unten weiter, auch wenn man die Seite verlässt; ein Klick dort führt zurück hierher. */
function reinhoerKnopf(url: string, was: () => Netzstueck) {
  const spielt = F.spieler && F.spielerPfad === url && F.spieler.playing;
  const b = new Gtk.Button({ icon_name: spielt ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic', tooltip_text: spielt ? 'Anhalten' : 'Reinhören', valign: Gtk.Align.CENTER, css_classes: ['flat', 'circular'], sensitive: online.value !== false });
  (b as any)._tipp = 'Reinhören';
  if (F.spieler && F.spielerPfad === url) F.spielerKnopf = b;
  b.connect('clicked', () => F.spiele(url, b, 0, was()));
  return b;
}

/**
 * Folgen ohne Podcast-Datei (z. B. ARD Hörspielklassiker): der Player der ARD, unverändert, in einem Dialog. WebKit ist
 * ein empfohlenes Paket (gir1.2-webkit-6.0) und lädt erst hier; fehlt es, öffnet sich der Player im Browser.
 */
let webkit: Promise<any> | null = null;
const holeWebKit = () => (webkit ??= import('gi://WebKit?version=6.0').then((m) => m.default, (e) => { printerr(`Ohne WebKit 6.0, Seiten im Browser: ${e?.message ?? e}`); return null; }));
async function senderPlayer(url: string, titel: string) {
  const WebKit = await holeWebKit();
  if (!WebKit) { oeffne(url); return; }
  F.stoppe();
  // Nichts bleibt auf dem Computer: eigene Sitzung ohne Speicher.
  const bild = new WebKit.WebView({ network_session: WebKit.NetworkSession.new_ephemeral(), vexpand: true, hexpand: true });
  const stapel = new Gtk.Stack();
  stapel.add_named(new Gtk.Spinner({ spinning: true, width_request: 32, height_request: 32, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER }), 'laedt');
  stapel.add_named(bild, 'player');
  const tv = new Adw.ToolbarView({ content: stapel }); tv.add_top_bar(new Adw.HeaderBar());
  const d = new Adw.Dialog({ title: titel, child: tv, content_width: 760, content_height: 270 });
  bild.connect('load-changed', (_w, stand) => { if (stand === WebKit.LoadEvent.FINISHED) { stapel.visible_child_name = 'player'; bild.grab_focus(); } });
  let zu = false;
  const klappt_nicht = () => { if (zu) return true; d.force_close(); F.meldung(`Der Player von ${playerName(url)} lädt nicht`, { fehler: true }); return true; };
  // Abgebrochen heißt: Esc oder ein neuer Klick, kein Fehler.
  bild.connect('load-failed', (_w, _stand, _uri, e) => e?.matches(WebKit.NetworkError, WebKit.NetworkError.CANCELLED) || klappt_nicht());
  bild.connect('web-process-terminated', klappt_nicht);
  // Links im Player (zur Folge bei ARD Sounds) öffnen im Browser, der Dialog bleibt beim Player.
  bild.connect('create', (_w, aktion) => { oeffne(aktion.get_request().uri); return null; });
  d.connect('closed', () => { zu = true; bild.terminate_web_process(); stapel.remove(bild); });
  // Der Player schluckt sonst Esc.
  const taste = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
  taste.connect('key-pressed', (_c, wert) => { if (wert !== Gdk.KEY_Escape) return false; d.close(); return true; });
  d.add_controller(taste);
  bild.load_uri(url);
  d.present(F.win);
}

/**
 * Folgen, die es nur bei ARD Sounds gibt: die Seite in einem Dialog. Was ihr Knopf „Herunterladen“ hergibt, lädt die App wie
 * jede andere Folge. Ohne WebKit 6.0 öffnet die Seite im Browser, und die Datei kommt über den Download-Ordner.
 */
async function vonDerSeite(entry, item, url: string) {
  const b = blocker.peek();
  if (b || run.peek()) { F.meldung(b ? blockerText(b, packageMode.value) : BUSY_HINT); return; }
  const WebKit = await holeWebKit();
  if (!WebKit) { oeffne(url); startWatch(entry.id); return; }
  F.stoppe();
  const einst = new WebKit.Settings({ javascript_can_open_windows_automatically: true });
  const sitzung = WebKit.NetworkSession.new_ephemeral();
  const bild = new WebKit.WebView({ network_session: sitzung, settings: einst, vexpand: true, hexpand: true });
  const stapel = new Gtk.Stack();
  stapel.add_named(new Gtk.Spinner({ spinning: true, width_request: 32, height_request: 32, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER }), 'laedt');
  stapel.add_named(bild, 'seite');
  const kopf = new Adw.HeaderBar({ title_widget: new Adw.WindowTitle({ title: item.title, subtitle: OWN_PAGE_HINT }) });
  const tv = new Adw.ToolbarView({ content: stapel }); tv.add_top_bar(kopf);
  const d = new Adw.Dialog({ title: item.title, child: tv, content_width: 860, content_height: 700 });
  let zu = false;
  const nimm = (uri: string) => {
    if (zu) return;
    d.force_close();
    addFromSources(entry, [withPageFile(item, uri)], 'each');
  };
  const klappt_nicht = () => { if (zu) return true; d.force_close(); F.meldung('Die Seite von ARD Sounds lädt nicht', { fehler: true }); return true; };
  bild.connect('load-changed', (_w, stand) => { if (stand === WebKit.LoadEvent.FINISHED) { stapel.visible_child_name = 'seite'; bild.grab_focus(); } });
  bild.connect('load-failed', (_w, _stand, _uri, e) => e?.matches(WebKit.NetworkError, WebKit.NetworkError.CANCELLED) || e?.matches(WebKit.PolicyError, WebKit.PolicyError.FRAME_LOAD_INTERRUPTED_BY_POLICY_CHANGE) || klappt_nicht());
  bild.connect('web-process-terminated', klappt_nicht);
  // Der Knopf öffnet die Datei in einem neuen Fenster; andere neue Fenster gehen im Browser auf.
  bild.connect('create', (_w, aktion) => { const u = aktion.get_request().uri; if (isPageFile(u)) nimm(u); else oeffne(u); return null; });
  bild.connect('decide-policy', (_w, wahl, art) => {
    if (art !== WebKit.PolicyDecisionType.NAVIGATION_ACTION) return false;
    const u = wahl.get_navigation_action().get_request().uri;
    if (!isPageFile(u)) return false;
    wahl.ignore(); nimm(u); return true;
  });
  sitzung.connect('download-started', (_s, last) => { const u = last.get_request().uri; last.cancel(); if (/^https:/.test(u)) nimm(u); });
  d.connect('closed', () => { zu = true; bild.terminate_web_process(); stapel.remove(bild); });
  const taste = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
  taste.connect('key-pressed', (_c, wert) => { if (wert !== Gdk.KEY_Escape) return false; d.close(); return true; });
  d.add_controller(taste);
  bild.load_uri(url);
  d.present(F.win);
}

/** Nach einem Neubau der Seite wieder an dieselbe Stelle, sobald sie wieder lang genug ist. */
function stelleHalten(adj, wert: number) {
  if (wert <= 0) return;
  let n = 0;
  const setze = () => { adj.value = Math.min(wert, Math.max(0, adj.upper - adj.page_size)); };
  const id = adj.connect('changed', setze);
  GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => { setze(); if (++n < 5) return GLib.SOURCE_CONTINUE; adj.disconnect(id); return GLib.SOURCE_REMOVE; });
}

// ---------- Was gerade lädt (RunPanel) ----------
function laufLeiste(f: Fenster, hier?: () => string | undefined) {
  const rev = new Gtk.Revealer({ transition_type: Gtk.RevealerTransitionType.SLIDE_UP });
  const box = hbox(12, { css_classes: ['toolbar', 'quelle-leiste'], margin_start: 12, margin_end: 12, margin_top: 8, margin_bottom: 8 });
  rev.set_child(box);
  let schluessel = '';
  const bau = () => {
    const r = run.value;
    const b = handOffBlocker.value;
    const k = r ? `${r.phase}|${r.entry.id}|${r.phase === 'loading' ? '' : r.phase === 'failed' ? r.message : ''}|${b?.kind ?? ''}|${online.value}` : '';
    if (r?.phase === 'loading' && k === schluessel && box._balken) {
      const p = r.progress;
      box._text.label = p ? progressLine(p) : 'Wird vorbereitet …';
      box._jetzt.label = r.current ?? '';
      if (p?.totalBytes) box._balken.fraction = Math.min(1, p.bytes / p.totalBytes); else box._balken.pulse();
      return;
    }
    if (k === schluessel) return;
    schluessel = k;
    leeren(box);
    box._balken = null;
    rev.reveal_child = !!r && r.phase !== 'confirm';
    if (!r || r.phase === 'confirm') return;
    const text = vbox(4, { hexpand: true, valign: Gtk.Align.CENTER });
    if (hier?.() !== r.entry.id) {
      const q = new Gtk.Button({ label: r.entry.title, css_classes: ['flat', 'caption'], halign: Gtk.Align.START });
      q.connect('clicked', () => quelleOeffnen(f, r.entry.id));
      text.append(q);
    }
    box.append(text);
    const knopf = (l, fn, kl = []) => { const x = new Gtk.Button({ label: l, css_classes: kl, valign: Gtk.Align.CENTER }); x.connect('clicked', fn); box.append(x); return x; };
    if (r.phase === 'loading') {
      const p = r.progress;
      box._text = label(p ? progressLine(p) : 'Wird vorbereitet …', ['heading']);
      box._jetzt = label(r.current ?? '', ['caption', 'dim-label'], { ellipsize: 3, wrap: false });
      box._balken = new Gtk.ProgressBar({ fraction: p?.totalBytes ? p.bytes / p.totalBytes : 0 });
      text.append(box._text); text.append(box._jetzt); text.append(box._balken);
      knopf('Abbrechen', cancelRun);
    } else if (r.phase === 'adding') {
      box.prepend(new Gtk.Spinner({ spinning: true, valign: Gtk.Align.CENTER }));
      text.append(label('Geladen. Dateien werden gelesen …', ['heading']));
    } else if (r.phase === 'failed') {
      text.append(label(r.partial, ['heading']));
      text.append(label(r.message, ['caption']));
      knopf('Fehlende erneut laden', retryMissing, ['suggested-action']).sensitive = online.value !== false;
      if (r.loaded.length) knopf('Ohne die fehlenden weiter', continueWithout);
      knopf('Auf der Webseite öffnen', () => oeffne(r.missing[0]?.pick.item.pageUrl ?? r.entry.pageUrl), ['flat']);
      knopf('Verwerfen', cancelRun, ['flat']);
    } else {
      text.append(label(waitingText(b, packageMode.value), ['heading']));
      if (b?.kind === 'card') knopf('Zur SD-Karte', () => { f.nav.pop_to_tag('start'); f.stack.set_visible_child_name('box'); });
      if (b?.kind === 'folder') knopf('Zur Auswahl', () => hinzufuegen(f, b.folder));
      if (b?.kind === 'result') knopf('Ansehen', () => hinzufuegen(f), ['suggested-action']);
      if (b?.kind === 'rest') knopf('Zur Übertragung', () => hinzufuegen(f, b.folder), ['suggested-action']);
      if (!['writing', 'reading', 'result', 'rest'].includes(b?.kind)) knopf('Weiter', resumeHandOff, ['suggested-action']).sensitive = !b;
      knopf('Verwerfen', cancelRun, ['flat']);
    }
  };
  // Nur solange die Leiste zu sehen ist.
  let aus = null;
  rev.connect('map', () => { aus ??= effect(bau); });
  rev.connect('unmap', () => { aus?.(); aus = null; schluessel = ''; });
  return rev;
}

let grossFrage = null;
function grosserDownload(f: Fenster) {
  effect(() => {
    const r = run.value;
    if (r?.phase !== 'confirm') { grossFrage?.force_close(); grossFrage = null; return; }
    if (grossFrage) return;
    const d = (grossFrage = new Adw.AlertDialog({ heading: `${formatBytes(r.bytes)} laden?` }));
    d.add_response('nein', 'Abbrechen'); d.add_response('ja', 'Laden');
    d.set_response_appearance('ja', Adw.ResponseAppearance.SUGGESTED);
    d.set_close_response('nein');
    d.connect('response', (_d, a) => { grossFrage = null; if (a === 'ja') confirmBig(); else cancelRun(); });
    d.present(f.win);
  });
}

// ---------- Die Liste: laden, Fehler, Stand ----------
/** Was IndexGate zeigt, solange es keine Liste gibt. null: die Liste ist da. */
function listeFehlt() {
  const s = indexState.value;
  if (currentIndex.value) return null;
  const erneut = () => { const b = new Gtk.Button({ label: 'Noch einmal laden', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.CENTER }); b.connect('clicked', () => ensureIndex(true)); return b; };
  if (s.status === 'error' && s.reason === 'needs-update') return new Adw.StatusPage({ icon_name: 'software-update-available-symbolic', title: 'Neue Version nötig', description: 'Die aktuelle Liste braucht eine neuere Version von Dudelino.' });
  if (s.status === 'error') {
    const lokal = localListMode.value;
    const p = new Adw.StatusPage({
      icon_name: s.offline ? 'network-offline-symbolic' : 'dialog-warning-symbolic',
      title: lokal ? (s.offline ? 'Keine Verbindung zum Internet' : 'Die Liste ließ sich nicht laden') : 'Die Liste ist gerade nicht erreichbar',
      description: lokal
        ? (s.offline ? 'Kein Internet.' : 'Die Quellen antworten gerade nicht.')
        : (s.answered && !s.offline ? 'Die Quellen antworten gerade nicht.' : 'Keine Verbindung.'),
    });
    p.set_child(erneut());
    return p;
  }
  const b = vbox(12, { halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, vexpand: true, margin_top: 48 });
  b.append(new Gtk.Spinner({ spinning: true, width_request: 32, height_request: 32 }));
  b.append(label('Liste wird geladen …', ['dim-label'], { xalign: 0.5 }));
  return b;
}

/** ListNotes: offline, alte Liste, Stand. */
function listenHinweise(ready) {
  const out = [];
  const date = dayLabel(ready.index.generatedAt);
  const loading = indexState.value.status === 'loading';
  const reload = () => { const b = new Gtk.Button({ label: 'Noch einmal laden', css_classes: ['flat'] }); b.sensitive = !loading; b.connect('clicked', () => ensureIndex(true)); return b; };
  const kept = ready.from !== 'network';
  if (!canUpdateList.value || (ready.from === 'snapshot' && !loading)) {
    if (online.value === false) out.push(hinweis('Kein Internet'));
    out.push(label(`Die Liste kam mit dieser Version von Dudelino (Stand ${date}). Folgen der Sender verschwinden von selbst, sobald ihre Zeit dort abläuft.`, ['caption', 'dim-label']));
    return out;
  }
  if (online.value === false) out.push(hinweis('Kein Internet. Zuletzt geladene Liste.'));
  if (kept && loading && online.value !== false) out.push(hinweis(`Liste vom ${date}. Die aktuelle lädt noch.`));
  else if (ready.stale) out.push(hinweis(`Liste vom ${date}`, kept && online.value !== false ? reload() : undefined, 'warning'));
  else if (kept && online.value !== false) out.push(hinweis(`Liste vom ${date}. Die aktuelle ließ sich nicht laden.`, reload()));
  return out;
}

/** Warum „Zur Box hinzufügen“ gerade nicht geht (Hold), mit dem Weg hinaus. */
function halt(f: Fenster, b, offline = false, busy = false) {
  if (offline) return label(OFFLINE_HINT, ['caption', 'dim-label']);
  if (b) {
    const box = hbox(6);
    box.append(label(blockerText(b, packageMode.value), ['caption', 'dim-label'], { hexpand: false }));
    const weg: [string, () => void] = b.kind === 'card' ? ['Zu „Meine Box“', () => { f.nav.pop_to_tag('start'); f.stack.set_visible_child_name('box'); }]
      : b.kind === 'folder' ? ['Zur Auswahl', () => hinzufuegen(f, b.folder)]
      : b.kind === 'result' ? ['Ansehen', () => hinzufuegen(f)]
      : b.kind === 'rest' ? ['Zur Übertragung', () => hinzufuegen(f, b.folder)] : null;
    if (weg) { const k = new Gtk.Button({ label: weg[0], css_classes: ['flat', 'caption'] }); k.connect('clicked', weg[1]); box.append(k); }
    return box;
  }
  if (busy) return label(BUSY_HINT, ['caption', 'dim-label']);
  return null;
}

/** Abzeichen als eine ruhige Zeile. */
function abzeichen(entry) {
  const browserOnly = entry.items.length > 0 && entry.items.every((it) => deliveryOf(entry, it) === 'browser');
  return [...entry.categories.map((c) => CATEGORY_LABEL[c]), agesLabel(entry.ages), entryRightsBadge(entry), entry.language === 'gsw' ? 'Schweizerdeutsch' : '', browserOnly ? 'Laden über die Webseite' : ''].filter(Boolean).join(' · ');
}

// ---------- Übersicht ----------
export function entdeckenSeite(f: Fenster) {
  bruecke(f);
  grosserDownload(f);
  const aussen = vbox(0);
  const sw = new Gtk.ScrolledWindow({ vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER });
  uebersichtW = waechter(sw);
  const clamp = new Adw.Clamp({ maximum_size: 1100, tightening_threshold: 800 });
  const inhalt = vbox(18, { margin_top: 24, margin_bottom: 32, margin_start: 18, margin_end: 18 });
  clamp.set_child(inhalt); sw.set_child(clamp);
  aussen.append(sw);
  aussen.append(laufLeiste(f));

  // Suche bleibt stehen, damit Tippen den Cursor behält; der Rest darunter baut sich neu.
  const suche = new Gtk.SearchEntry({ placeholder_text: 'Titel oder Name suchen', hexpand: true, text: searchText.peek() });
  suche.connect('search-changed', () => { if (searchText.peek() !== suche.text) searchText.value = suche.text; });
  suche.connect('stop-search', () => { suche.text = ''; });
  const filter = vbox(10);
  filter.append(suche);
  // Art, Alter und Trefferzahl brechen in schmalen Fenstern um.
  const wahl = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, column_spacing: 18, row_spacing: 8, min_children_per_line: 1, max_children_per_line: 3, homogeneous: false });
  filter.append(wahl);
  const unten = vbox(18);
  const kopfFehlt = vbox(0);
  inhalt.append(kopfFehlt);
  inhalt.append(filter);
  inhalt.append(unten);

  // Schmal: Art und Alter als Klapplisten statt Knopfreihen.
  let schmal = false, reihen = [], listen = [];
  let zaehler = null;
  const zeigeSchmal = () => { for (const r of reihen) r.visible = !schmal; for (const l of listen) l.visible = schmal; if (zaehler) zaehler.xalign = schmal ? 0 : 1; };
  const klappliste = (optionen, wert, aendern) => {
    const d = Gtk.DropDown.new_from_strings(optionen.map((o) => o.label));
    d.selected = Math.max(0, optionen.findIndex((o) => o.value === wert));
    d.valign = Gtk.Align.CENTER;
    d.connect('notify::selected', () => { const o = optionen[d.selected]; if (o && o.value !== wert) aendern(o.value); });
    return d;
  };
  const wahlZeile = (titel, optionen, wert, aendern) => {
    const b = hbox(8); b.append(label(titel, ['dim-label'], { wrap: false }));
    const r = rollbar(umschalter(optionen, wert, aendern)), l = klappliste(optionen, wert, aendern);
    reihen.push(r); listen.push(l);
    b.append(r); b.append(l);
    return b;
  };

  let schluessel = '';
  const bau = () => {
    uebersichtW.leeren(); uebersichtW.bilder.length = 0;
    W = uebersichtW;
    try { bauInnen(); } finally { W = null; }
  };
  const bauInnen = () => {
    const ready = currentIndex.value;
    const s = indexState.value;
    const p = prefs.value, kind = kindChoice.value, text = searchText.value;
    const kinds = offeredKinds.value;
    const k = JSON.stringify([!!ready, ready?.loadedAt, ready?.from, s.status, 'reason' in s && s.reason, p, kind, text, online.value, kinds]);
    if (k === schluessel) return;
    schluessel = k;
    leeren(kopfFehlt); leeren(wahl); leeren(unten);
    reihen = []; listen = [];
    const fehlt = listeFehlt();
    filter.visible = !fehlt && !!ready?.index.entries.length;
    if (fehlt) { kopfFehlt.append(fehlt); return; }
    // Hinweise zur Liste nicht vor den Inhalt: nur „Offline“ bleibt oben, der Rest steht unten.
    const hinweise = listenHinweise(ready);
    if (online.value === false && hinweise.length) kopfFehlt.append(hinweise.shift());
    if (!ready.index.entries.length) { kopfFehlt.append(new Adw.StatusPage({ icon_name: 'network-offline-symbolic', title: 'Noch keine Quellen', description: '' })); return; }

    const hits = directFirst(search(ready.index, { text, category: kind, band: p.band }));
    const searching = searchWords(text).length > 0;
    const art = wahlZeile('Art', CATEGORY_CHOICES.filter((c) => kinds.includes(c.id)).map((c) => ({ value: c.id, label: c.label })), kind, (v) => updatePrefs({ kind: v }));
    const alter = wahlZeile('Alter', AGE_BANDS.map((b) => ({ value: b.id, label: b.label })), p.band, (v) => updatePrefs({ band: v }));
    zeigeSchmal();
    wahl.append(art); wahl.append(alter);
    // Schmal steht der Zähler in einer eigenen Zeile: dann links, wie alles andere.
    zaehler = label(hits.length ? hitsSummary(hits) : '', ['dim-label', 'caption'], { hexpand: true, xalign: schmal ? 0 : 1, valign: Gtk.Align.CENTER });
    wahl.append(zaehler);

    if (kind === 'lied') unten.append(hinweis(SONGS_NOTE));
    if (p.band === 'ab12') unten.append(hinweis(TEENS_NOTE));
    const lead = searching ? undefined : directPicksFirst(recommendations(ready.index, { category: kind, band: p.band }))[0];
    if (lead) unten.append(tipp(f, lead));
    const series = searching ? missingSeries(ready.index, text) : undefined;
    const hint = series ? commercialHint(series) : undefined;
    if (hint && hits.length) unten.append(hinweis(`${hint.title}. ${hint.text}`));
    if (hits.length && searching) unten.append(trefferListe(f, hits));
    else if (hits.length) {
      // Das Regal des Tipps nicht direkt unter den Tipp: es rückt eine Stelle nach hinten.
      const shelves = browseShelves(hits);
      if (lead && shelves.length > 1 && shelves[0].key === lead.entry?.id) shelves.splice(1, 0, shelves.shift());
      for (const sh of shelves) unten.append(regal(f, sh));
    }
    else if (hint) {
      const sp = new Adw.StatusPage({ icon_name: 'edit-find-symbolic', title: hint.title, description: hint.text });
      const kb = vbox(10, { halign: Gtk.Align.CENTER });
      const eigene = new Gtk.Button({ label: 'Eigene Dateien hinzufügen', css_classes: ['suggested-action', 'pill'] });
      eigene.connect('clicked', () => hinzufuegen(f));
      const leer = new Gtk.Button({ label: 'Suche leeren', css_classes: ['pill'] });
      leer.connect('clicked', () => { suche.text = ''; });
      kb.append(eigene); kb.append(leer); sp.set_child(kb);
      unten.append(sp);
    } else {
      const sp = new Adw.StatusPage({ icon_name: 'edit-find-symbolic', title: searching ? 'Nichts gefunden' : 'Für diese Auswahl gibt es noch nichts', description: '' });
      const zurueck = new Gtk.Button({ label: 'Filter zurücksetzen', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.CENTER });
      zurueck.connect('clicked', () => { suche.text = ''; searchText.value = ''; updatePrefs({ kind: 'alle', band: 'alle' }); });
      sp.set_child(zurueck);
      unten.append(sp);
    }
    if (!p.infoDismissed) {
      const ok = new Gtk.Button({ label: 'Verstanden' });
      ok.connect('clicked', () => updatePrefs({ infoDismissed: true }));
      unten.append(hinweis(INFO, ok));
    }
    for (const w of hinweise) unten.append(w);
    unten.append(fusszeile(f, ready));
  };
  let aus = null;
  aussen.connect('map', () => { ensureIndex(); aus ??= effect(bau); });
  aussen.connect('unmap', () => { /* bleibt aktiv: die Seite ist im Umschalter oben */ });
  const bp = new Adw.BreakpointBin({ child: aussen, width_request: 360, height_request: 300 });
  const eng = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 600sp') });
  eng.connect('apply', () => { schmal = true; zeigeSchmal(); });
  eng.connect('unapply', () => { schmal = false; zeigeSchmal(); });
  bp.add_breakpoint(eng);
  return bp;
}

/** „Quellenliste speichern“: woher die Dateien aus „Entdecken“ auf der Karte kommen. */
export async function quellenlisteSpeichern(f: Fenster) {
  const s = card.value;
  if (!s?.catalog) return;
  const name = s.catalog.name ?? s.volume.label;
  const datei = (name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Box');
  try { if (await plat().files.save(`Quellen ${datei}.txt`, new Blob([sourcesListText(s.catalog, name, Date.now())], { type: 'text/plain;charset=utf-8' }))) f.meldung('Quellenliste gespeichert'); }
  catch (e) { f.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); }
}
const hatQuellen = () => Object.values(card.value?.catalog?.folders ?? {}).some((x: any) => x.origins?.length);

function fusszeile(f: Fenster, ready) {
  const b = hbox(18, { margin_top: 12 });
  b.append(label(`Stand der Liste: ${dayLabel(ready.index.generatedAt)}`, ['caption', 'dim-label'], { wrap: false }));
  const woher = new Gtk.Button({ label: 'Woher kommen die Inhalte?', css_classes: ['flat', 'caption'] });
  woher.connect('clicked', () => f.win.activate_action('hilfe', null));
  b.append(woher);
  const report = reportHref();
  if (report) { const m = new Gtk.Button({ label: 'Etwas stimmt nicht? Melden', css_classes: ['flat', 'caption'] }); m.connect('clicked', () => oeffne(report)); b.append(m); }
  if (hatQuellen()) { const q = new Gtk.Button({ label: 'Quellenliste speichern', css_classes: ['flat', 'caption'] }); q.connect('clicked', () => void quellenlisteSpeichern(f)); b.append(q); }
  // Schmal brechen die Knöpfe um statt das Fenster breit zu machen.
  const fb = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, min_children_per_line: 1, max_children_per_line: 4, column_spacing: 12, margin_top: 12 });
  for (let k = b.get_first_child(); k; k = b.get_first_child()) { b.remove(k); fb.append(k); }
  return fb;
}

/** LeadPick: der eine große Tipp. */
function tipp(f: Fenster, r) {
  const title = pickTitle(r);
  // Bild neben dem Text, im schmalen Fenster darüber.
  const b = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['card'], margin_bottom: 6, min_children_per_line: 1, max_children_per_line: 2, homogeneous: false, column_spacing: 8 });
  const bild = cover(r.item?.cover ?? r.entry.cover, 200);
  bild.margin_top = bild.margin_bottom = bild.margin_start = 16; bild.margin_end = 16;
  b.append(bild);
  const t = vbox(6, { valign: Gtk.Align.CENTER, hexpand: true, margin_start: 16, margin_end: 16, margin_top: 16, margin_bottom: 16, width_request: 220 });
  t.append(label('Empfehlung', ['caption-heading', 'accent']));
  t.append(label(title, ['title-2']));
  t.append(label(r.item ? `Aus „${r.entry.title}“` : r.entry.publisher, ['dim-label']));
  const meta = [pickAgesLabel(pickAges(r)), pickLengthLabel(r)].filter(Boolean).join(' · ');
  if (meta) t.append(label(meta, ['caption', 'dim-label']));
  const why = pickText(r);
  if (why) t.append(label(why, [], { margin_top: 4 }));
  const go = new Gtk.Button({ label: 'Ansehen', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.START, margin_top: 8 });
  go.connect('clicked', () => { if (r.item) focusItem.value = { entry: r.entry.id, key: r.item.key, keys: r.items.map((it) => it.key), story: title }; quelleOeffnen(f, r.entry.id); });
  t.append(go);
  for (let x = t.get_first_child(); x; x = x.get_next_sibling()) if (x instanceof Gtk.Label) x.max_width_chars = 40; // schmaler Wunsch: bei 800 Breite passt das Bild noch daneben
  b.append(t);
  return b;
}

function storyName(entry, story) {
  const item = story.items[0];
  const name = story.items.length > 1 ? story.title : item.title;
  const plain = creatorsLine(item.creators, item.tradition) ? titleWithoutReader(name, item.creators) : name;
  return shortTitle(plain, entry.title);
}
const oeffneBei = (f, entry, story) => () => {
  focusItem.value = { entry: entry.id, key: story.items[0].key, keys: story.items.map((it) => it.key), ...(story.items.length > 1 ? { story: story.title } : {}) };
  quelleOeffnen(f, entry.id);
};

/** Zwei kleine Zeichen: im Programm anhören, auf die SD-Karte laden. */
function geht(entry, items, some = false) {
  const g = needsSigns(currentIndex.peek()?.index) ? goesOf(entry, items, some) : { play: false, load: false, text: '' };
  const b = hbox(4, { valign: Gtk.Align.CENTER, visible: g.play || g.load, tooltip_text: g.text, css_classes: ['quelle-geht'] });
  if (g.play) b.append(new Gtk.Image({ icon_name: 'media-playback-start-symbolic', pixel_size: 14 }));
  if (g.load) b.append(new Gtk.Image({ icon_name: 'folder-download-symbolic', pixel_size: 14 }));
  b.update_property([Gtk.AccessibleProperty.LABEL], [g.text]);
  return b;
}

/** Eine Kachel: Bild, Titel, kleine Zeile. */
function kachel(url, titel, meta, zeichen, klick) {
  // Alle Kacheln gleich breit, auch in Reihen mit wenigen Folgen: nicht strecken.
  const k = new Gtk.Button({ css_classes: ['flat', 'quelle-kachel'], hexpand: false, halign: Gtk.Align.START });
  const b = vbox(6, { width_request: 156 });
  b.append(cover(url, 156));
  b.append(label(titel, ['heading'], { lines: 2, ellipsize: 3, max_width_chars: 16, width_chars: 16, wrap_mode: 2 }));
  const unten = hbox(6);
  unten.append(label(meta ?? '', ['caption', 'dim-label'], { wrap: false, ellipsize: 3, hexpand: true }));
  unten.append(zeichen);
  b.append(unten);
  k.set_child(new Adw.Clamp({ maximum_size: 156, tightening_threshold: 156, child: b }));
  k.connect('clicked', klick);
  return k;
}

/** Eine Reihe zum Seitwärtsblättern. */
function reihe(titel, mehr, mehrKlick, kinder) {
  const b = vbox(8);
  const kopf = hbox(12);
  kopf.append(label(titel, ['title-3'], { hexpand: true }));
  if (mehr) { const m = new Gtk.Button({ label: mehr, css_classes: ['flat'] }); m.connect('clicked', mehrKlick); kopf.append(m); }
  b.append(kopf);
  // Unten etwas Luft: die eingeblendete Bildlaufleiste liegt sonst auf der Längenangabe.
  const zeile = hbox(8, { margin_bottom: 10 });
  for (const k of kinder) zeile.append(k);
  const sw = radNachUnten(new Gtk.ScrolledWindow({ child: zeile, vscrollbar_policy: Gtk.PolicyType.NEVER, hscrollbar_policy: Gtk.PolicyType.AUTOMATIC, propagate_natural_height: true }));
  W?.reihe(sw);
  blaettern(sw, zeile, kopf);
  b.append(sw);
  return b;
}

/** Zwei Pfeile im Kopf der Reihe, nur wenn nicht alles hineinpasst: blättern um ganze Kacheln. */
function blaettern(sw, zeile, kopf) {
  const pfeile = hbox(0, { visible: false, valign: Gtk.Align.CENTER });
  const a = sw.hadjustment;
  let lauf = null;
  const pfeil = (icon, tipp, richtung) => {
    const p = new Gtk.Button({ icon_name: icon, tooltip_text: tipp, css_classes: ['flat', 'circular'] });
    p.connect('clicked', () => {
      const k = zeile.get_first_child(); if (!k) return;
      const breit = k.get_width() + zeile.spacing;
      const ziel = Math.round((lauf ? lauf.value_to : a.value) / breit + richtung * Math.max(1, Math.floor((a.page_size + zeile.spacing) / breit))) * breit;
      lauf?.pause();
      lauf = new Adw.TimedAnimation({ widget: sw, value_from: a.value, value_to: Math.max(0, Math.min(a.upper - a.page_size, ziel)), duration: 250, target: Adw.PropertyAnimationTarget.new(a, 'value') });
      lauf.connect('done', () => { lauf = null; });
      lauf.play();
    });
    pfeile.append(p);
    return p;
  };
  const vor = pfeil('go-previous-symbolic', 'Zurückblättern', -1), nach = pfeil('go-next-symbolic', 'Weiterblättern', 1);
  const stand = () => {
    const links = a.value > 1, rechts = a.value < a.upper - a.page_size - 1;
    // Am Ende der Reihe geht der Fokus auf den Pfeil zurück, sonst verlöre die Tastatur ihren Platz.
    if (vor.has_focus && !links && rechts) { nach.sensitive = true; nach.grab_focus(); }
    if (nach.has_focus && !rechts && links) { vor.sensitive = true; vor.grab_focus(); }
    vor.sensitive = links; nach.sensitive = rechts;
  };
  a.connect('value-changed', stand);
  // Erst nach dem Ausmessen umschalten: mitten im Anordnen bliebe der Kopf auf dem alten Stand.
  a.connect('changed', () => { stand(); const an = a.upper > a.page_size + 1; if (an !== pfeile.visible) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { pfeile.visible = an; return false; }); });
  kopf.append(pfeile);
}

function regal(f: Fenster, s) {
  if (s.kind === 'sources') return reihe('Weitere Quellen', null, null, s.hits.map(({ entry, items }) => kachel(entry.cover, entry.title, countLabel(entry, items), geht(entry, items, true), () => quelleOeffnen(f, entry.id))));
  const entry = s.entry;
  const alle = `Alle ${countLabel(entry, entry.items)}`;
  if (s.kind === 'covers') return reihe(entry.title, alle, () => quelleOeffnen(f, entry.id), s.stories.slice(0, SHELF_MAX).map((st) => kachel(coverOf(entry, st.items[0]), storyName(entry, st), storyMeta(st), geht(entry, st.items), oeffneBei(f, entry, st))));
  // Eine Sendung ohne eigene Bilder je Folge: ihr Bild und die Titel als Liste.
  const b = vbox(8);
  const kopf = hbox(12);
  kopf.append(label(entry.title, ['title-3'], { hexpand: true }));
  const m = new Gtk.Button({ label: alle, css_classes: ['flat'] }); m.connect('clicked', () => quelleOeffnen(f, entry.id)); kopf.append(m);
  b.append(kopf);
  const z = hbox(18);
  const bildKnopf = new Gtk.Button({ css_classes: ['flat', 'quelle-kachel'], valign: Gtk.Align.START, child: cover(entry.cover ?? coverOf(entry, s.stories[0].items[0]), 156) });
  bildKnopf.connect('clicked', () => quelleOeffnen(f, entry.id));
  z.append(bildKnopf);
  const liste = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE, hexpand: true, valign: Gtk.Align.START });
  for (const st of s.stories.slice(0, SHELF_MAX)) {
    const r = zeile(storyName(entry, st), storyMeta(st), { activatable: true });
    r.add_suffix(geht(entry, st.items));
    r.connect('activated', oeffneBei(f, entry, st));
    liste.append(r);
  }
  z.append(liste);
  b.append(z);
  return b;
}

/** Suchtreffer als Liste (SourceCard, SingleCard). */
function trefferListe(f: Fenster, hits) {
  const liste = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE });
  for (const h of hits) {
    const { entry, items } = h;
    if (entry.single) {
      for (const st of storyGroups(h.items)) {
        const item = st.items[0];
        const people = creatorsLine(item.creators, item.tradition);
        const parts = st.items.length > 1 ? st.items : undefined;
        const secs = parts?.map(itemSeconds);
        const length = lengthLabel(secs ? (secs.every((x) => x !== undefined) ? secs.reduce((a, b) => a + (b ?? 0), 0) : undefined) : item.durationSec);
        const name = parts ? st.title : item.title;
        const unter = [entry.title, people, [agesLabel(item.ages ?? entry.ages), parts ? `${parts.length} Teile` : '', length].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
        const r = zeile(people ? titleWithoutReader(name, item.creators) : name, unter, { activatable: true });
        r.add_prefix(cover(item.cover ?? entry.cover, 64));
        r.add_suffix(geht(entry, st.items));
        r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
        r.connect('activated', oeffneBei(f, entry, st));
        liste.append(r);
      }
      continue;
    }
    const rows = items.flatMap((it) => {
      const ch = h.chapters.filter((c) => c.item === it);
      if (ch.length) return ch.map((c) => `${PART_WORD[entry.type] ?? 'Teil'}: ${c.title}`);
      return safeName(it.title) === safeName(entry.title) ? [] : [it.title + (it.durationSec ? ` · ${lengthLabel(it.durationSec)}` : '')];
    });
    const count = h.itemsMatched && items.length < entry.items.length && !isWholeWork(entry)
      ? `${countLabel(entry, entry.items)} · ${items.length.toLocaleString('de-DE')} ${items.length === 1 ? 'passt' : 'passen'} zur Suche` : countLabel(entry, items);
    const gefunden = h.itemsMatched && rows.length ? [...rows.slice(0, 3), ...(rows.length > 3 ? [`und ${(rows.length - 3).toLocaleString('de-DE')} weitere`] : [])].join('\n') : '';
    const r = zeile(entry.title, [entry.publisher + (entry.featured ? ' · Empfehlung' : ''), entry.blurb ?? entry.about ?? '', count, gefunden].filter(Boolean).join('\n'), { activatable: true });
    r.add_prefix(cover(entry.cover, 64));
    r.add_suffix(geht(entry, items, true));
    r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
    r.connect('activated', () => { if (h.itemsMatched && items[0]) focusItem.value = { entry: entry.id, key: items[0].key }; quelleOeffnen(f, entry.id); });
    liste.append(r);
  }
  return liste;
}

// ---------- Eine Quelle ----------
function passt(entry, item) {
  const p = prefs.value, kind = kindChoice.value;
  return (kind === 'alle' || item.category === kind) && (p.band === 'alle' || fitsBand(item.ages ?? entry.ages, p.band));
}

export function quelleOeffnen(f: Fenster, id) {
  bruecke(f);
  const alt = f.nav.find_page('quelle');
  if (alt) { if (alt._id === id) { f.nav.pop_to_page(alt); return; } f.nav.pop_to_tag('start'); }
  enterSource(id);
  route.value = { page: 'sources', entry: id };
  let showAll = false, chosen = null;
  const fo = focusItem.peek();
  if (fo?.entry === id) { focusItem.value = null; if (fo.keys?.length) chosen = { keys: new Set(fo.keys), story: fo.story, key: fo.key }; else chosen = { keys: new Set(), key: fo.key }; }

  const aussen = vbox(0);
  const sw = new Gtk.ScrolledWindow({ vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER });
  // Größere, kräftigere graue Zeilen.
  const seite = new Adw.PreferencesPage({ css_classes: ['lesbar'] });
  sw.set_child(seite);
  aussen.append(sw);
  const auswahl = new Gtk.Revealer({ transition_type: Gtk.RevealerTransitionType.SLIDE_UP });
  aussen.append(auswahl);
  aussen.append(laufLeiste(f, () => id));
  // Dateien hier hineinziehen (gespeichert auf der Webseite des Anbieters)
  const drop = Gtk.DropTarget.new(Gdk.FileList.$gtype, Gdk.DragAction.COPY);
  aussen.add_controller(drop);

  let gruppen = [], fokusZeile = null, ask = null;
  // Die Haken der gebauten Seite: ein Klick auf einen Haken baut nicht neu, sonst springt die Liste nach oben.
  const haken = new Map<string, any>();
  let keineKnopf = null, wahlStand = '';
  let schluessel = '';
  const qw = waechter(sw);
  qw.innen(seite);
  const zeigeAuswahl = (entry, r) => {
    const bar = !r && !isWholeWork(entry) ? auswahlLeiste(f, entry) : null;
    auswahl.set_child(bar);
    auswahl.reveal_child = !!bar;
  };
  const neu = () => { schluessel = ''; bau(); };
  const bau = () => { W = qw; try { bauInnen(); } finally { W = null; } };
  const bauInnen = () => {
    const ready = currentIndex.value;
    const entry = ready?.index.entries.find((e) => e.id === id);
    const keys = pickedKeys(id);
    const r = run.value;
    const k = JSON.stringify([ready?.loadedAt, indexState.value.status, prefs.value, kindChoice.value, showAll, online.value, blocker.value?.kind, handOffBlocker.value?.kind, !!r, r?.entry.id, dropFallback.value.includes(id), downloadWatch.value?.entry === id]);
    const wahl = JSON.stringify([...keys, cardModeChoice.value]);
    if (k === schluessel) {
      if (wahl === wahlStand || !entry) return;
      wahlStand = wahl;
      for (const [key, c] of haken) c.active = keys.has(key);
      if (keineKnopf) keineKnopf.sensitive = keys.size > 0;
      zeigeAuswahl(entry, r);
      return;
    }
    wahlStand = wahl;
    const stelle = schluessel || showAll ? sw.vadjustment.value : 0;
    haken.clear(); keineKnopf = null;
    if ((__PROBEN__ ? GLib.getenv('TONUINO_DEBUG') : null)) printerr(`quelle neu ${k.slice(0, 200)}`);
    schluessel = k;
    for (const g of gruppen) seite.remove(g);
    gruppen = [];
    qw.leeren();
    const dazu = (g) => { seite.add(g); gruppen.push(g); return g; };
    const fehlt = listeFehlt();
    if (fehlt) { const g = new Adw.PreferencesGroup(); g.add(fehlt); dazu(g); auswahl.reveal_child = false; return; }
    if (!entry) {
      const g = new Adw.PreferencesGroup();
      const sp = new Adw.StatusPage({ icon_name: 'dialog-warning-symbolic', title: 'Diese Quelle gibt es hier nicht mehr' });
      const z = new Gtk.Button({ label: 'Zur Übersicht', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.CENTER });
      z.connect('clicked', () => f.nav.pop());
      sp.set_child(z); g.add(sp); dazu(g); auswahl.reveal_child = false; return;
    }
    page.title = entry.title;
    const fitting = entry.items.filter((it) => passt(entry, it));
    const items = directItemsFirst(entry, showAll ? entry.items : fitting);
    const hidden = entry.items.length - fitting.length;
    const box = rightsBox(entry);
    const whole = isWholeWork(entry);
    const dropZone = entry.items.some((it) => deliveryOf(entry, it) === 'browser' && !ownPageOf(entry, it)) || dropFallback.value.includes(entry.id);
    const noteInSteps = !!entry.note && dropZone && !whole;

    // Kopf
    const kg = dazu(new Adw.PreferencesGroup());
    const kopf = hbox(24);
    const links = vbox(4, { valign: Gtk.Align.START });
    links.append(cover(entry.cover, 160, 160, true));
    if (entry.cover && entry.coverFrom) links.append(label(entry.coverFrom, ['caption', 'dim-label'], { max_width_chars: 20 }));
    kopf.append(links);
    const t = vbox(6, { hexpand: true, valign: Gtk.Align.CENTER });
    t.append(label(entry.title, ['title-1'], { wrap_mode: 2 }));
    const wer = hbox(6);
    wer.append(label(entry.publisher, ['dim-label'], { wrap: false }));
    if (entry.pageUrl) { const w = new Gtk.Button({ label: 'Zur Webseite', css_classes: ['flat'] }); w.connect('clicked', () => oeffne(entry.pageUrl)); wer.append(w); }
    t.append(wer);
    if (entry.blurb ?? entry.about) t.append(label(entry.blurb ?? entry.about));
    // Kein eigener Satz „Empfohlen für …“: das Alter steht schon in der Zeile darunter.
    t.append(label(abzeichen(entry), ['caption', 'dim-label']));
    kopf.append(t);
    kg.add(kopf);
    // Hinweise zur Liste unten auf der Seite, nur „Offline“ bleibt oben.
    const listenNotiz = listenHinweise(ready);
    if (online.value === false && listenNotiz.length) kg.add(listenNotiz.shift());
    if (entry.note && !noteInSteps) kg.add(hinweis(entry.note));

    // So kommt eine Datei von der Webseite hierher
    // Die Schritte nur, wenn keine Folge direkt geht: bei OHRKA laden die meisten Titel über Haken und „Zur Box hinzufügen“,
    // die übrigen haben ihren Knopf „Auf der Webseite öffnen“ in der Zeile.
    const nurWebseite = !entry.items.some((it) => deliveryOf(entry, it) === 'direct');
    if (dropZone && !whole && !nurWebseite && entry.note) dazu(new Adw.PreferencesGroup({ description: entry.note }));
    if (dropZone && !whole && nurWebseite) {
      const g = dazu(new Adw.PreferencesGroup({ title: saveHeading(entry), description: noteInSteps ? entry.note : '' }));
      saveSteps(entry, { watch: canWatchDownloads() }).forEach((st, i) => g.add(anleitungZeile(i + 1, st)));
      // Solange die App in den Download-Ordner schaut: Zustand und Ausschalten.
      if (downloadWatch.value?.entry === entry.id) {
        const z = zeile('Download-Ordner wird beobachtet');
        const sp = new Gtk.Spinner({ spinning: true, valign: Gtk.Align.CENTER });
        z.add_prefix(sp);
        const aus = new Gtk.Button({ label: 'Nicht mehr beobachten', css_classes: ['flat'], valign: Gtk.Align.CENTER });
        aus.connect('clicked', () => stopWatch());
        z.add_suffix(aus);
        g.add(z);
      }
    }
    if (hidden > 0 && !showAll) {
      const alle = new Gtk.Button({ label: 'Alle anzeigen', css_classes: ['flat'] });
      alle.connect('clicked', () => { showAll = true; neu(); });
      kg.add(hinweis(hiddenText(entry, hidden, fitting.length), alle));
    }

    fokusZeile = null;
    if (whole) for (const it of items) dazu(werk(f, entry, it));
    else if (items.length) dazu(liste(f, entry, items, box.perItem, chosen?.keys, keys));
    if (dropZone) dazu(ablage(f, entry));

    // Herkunft und Lizenz
    const rg = dazu(new Adw.PreferencesGroup({ title: 'Herkunft und Lizenz' }));
    rg.add(zeile(box.sentence, checkedLine(entry)));
    for (const l of box.links) { const z = zeile(l.label, undefined, { activatable: true }); z.add_suffix(new Gtk.Image({ icon_name: 'adw-external-link-symbolic' })); z.connect('activated', () => oeffne(l.href)); rg.add(z); }
    const report = reportHref(entry);
    if (report) { const z = zeile('Etwas stimmt nicht? Melden', undefined, { activatable: true }); z.add_suffix(new Gtk.Image({ icon_name: 'adw-external-link-symbolic' })); z.connect('activated', () => oeffne(report)); rg.add(z); }
    if (listenNotiz.length) { const ng = dazu(new Adw.PreferencesGroup()); for (const w of listenNotiz) ng.add(w); }

    // Unten: die Auswahl (SelectionBar), solange nichts lädt.
    zeigeAuswahl(entry, r);
    stelleHalten(sw.vadjustment, stelle);

    if (fokusZeile) {
      const z = fokusZeile;
      // Die Seite beginnt oben, auch mit einer gewählten Folge: erst lesen, worum es geht. Die Folge ist nur markiert.
      void z;
      chosen = chosen ? { ...chosen, key: null } : null;
    }
  };

  /** Die Titel einer Quelle (ItemList, ItemRow). */
  function liste(f: Fenster, entry, items, perItem, marked, keys) {
    const selectable = items.filter((it) => deliveryOf(entry, it) === 'direct');
    const thumbs = entry.items.some((it) => it.cover && it.cover !== entry.cover);
    const g = new Adw.PreferencesGroup({ title: `${listHeading(entry)} · ${items.length.toLocaleString('de-DE')}` });
    if (selectable.length > 1) {
      const kb = hbox(0, { css_classes: ['linked'] });
      const alle = new Gtk.Button({ label: 'Alle auswählen', css_classes: ['flat'] });
      alle.connect('clicked', () => setPicked(entry.id, [...new Set([...pickedKeys(entry.id), ...selectable.map((it) => it.key)])]));
      const keine = new Gtk.Button({ label: 'Keine auswählen', css_classes: ['flat'], sensitive: keys.size > 0 });
      keine.connect('clicked', () => setPicked(entry.id, []));
      keineKnopf = keine;
      kb.append(alle); kb.append(keine);
      g.header_suffix = kb;
    }
    for (const item of items) {
      const direct = deliveryOf(entry, item) === 'direct';
      const file = item.files[0];
      const hoere = listenOf(entry, item);
      const embed = hoere ? undefined : embedOf(entry, item);
      const people = creatorsLine(item.creators, item.tradition);
      const shown = people ? titleWithoutReader(item.title, item.creators) : item.title;
      // „Empfohlen“ nur an einer Folge, die selbst empfohlen ist; bei einer empfohlenen Sendung nur markiert.
      const badges = [marked?.has(item.key) && item.featured ? 'Empfohlen' : '', item.ages ? agesLabel(item.ages) : '', perItem ? rightsBadge(item.rights ?? entry.rights) : ''].filter(Boolean).join(' · ');
      const unter = [itemMeta(entry, item), people, item.about, badges].filter(Boolean).join('\n');
      const z = zeile(shown, unter, { activatable: direct });
      if (direct) {
        const c = new Gtk.CheckButton({ active: keys.has(item.key), valign: Gtk.Align.CENTER });
        c.connect('toggled', () => { if (c.active !== pickedKeys(entry.id).has(item.key)) togglePicked(entry.id, item.key); });
        z.add_prefix(c); z.activatable_widget = c;
        haken.set(item.key, c);
      }
      if (thumbs) z.add_prefix(cover(item.cover ?? entry.cover, 48));
      if (hoere) z.add_suffix(reinhoerKnopf(hoere, () => hoerstueck(entry, shown, entry.title, item.cover ?? entry.cover, file?.durationSec ?? item.durationSec)));
      if (embed) { const e = new Gtk.Button({ icon_name: 'media-playback-start-symbolic', tooltip_text: 'Reinhören', valign: Gtk.Align.CENTER, css_classes: ['flat', 'circular'], sensitive: online.value !== false }); e.connect('clicked', () => void senderPlayer(embed, shown)); z.add_suffix(e); }
      const page = item.pageUrl ?? entry.pageUrl;
      if (!direct) {
        const datei = file && opensFile(entry, item);
        const seite = ownPageOf(entry, item);
        const w = new Gtk.Button({ label: seite ? OWN_PAGE_BUTTON : datei ? 'Datei öffnen' : 'Auf der Webseite öffnen', valign: Gtk.Align.CENTER, sensitive: !seite || online.value !== false });
        w.connect('clicked', () => { if (seite) { vonDerSeite(entry, item, seite).catch((e) => logError(e)); return; } oeffne(datei ? file.url : page); startWatch(entry.id); });
        z.add_suffix(w);
      }
      const menu = new Gio.Menu();
      const ag = new Gio.SimpleActionGroup();
      if ((direct || ownPageOf(entry, item) || opensFile(entry, item)) && page) { menu.append('Auf der Webseite öffnen', 'q.web'); const a = new Gio.SimpleAction({ name: 'web' }); a.connect('activate', () => oeffne(page)); ag.add_action(a); }
      const rep = reportHref(entry, item);
      if (rep) { menu.append('Melden', 'q.melden'); const a = new Gio.SimpleAction({ name: 'melden' }); a.connect('activate', () => oeffne(rep)); ag.add_action(a); }
      if (menu.get_n_items()) { const mb = menueMitTipp({ icon_name: 'view-more-symbolic', menu_model: menu, valign: Gtk.Align.CENTER, css_classes: ['flat'], tooltip_text: `Mehr zu ${item.title}` }); mb.insert_action_group('q', ag); z.add_suffix(mb); }
      if (chosen?.key === item.key) fokusZeile = z;
      g.add(z);
    }
    return g;
  }

  /** Ein Album: als Ganzes, Lieder zum Reinhören (WorkCard). */
  function werk(f: Fenster, entry, item) {
    const files = filesInOrder(item);
    const seconds = item.durationSec ?? (files.every((x) => x.durationSec) ? files.reduce((s, x) => s + (x.durationSec ?? 0), 0) : undefined);
    const bytes = plannedBytes(picksOf(entry, [item]));
    const meta = [plural(files.length, 'Lied', 'Lieder'), lengthLabel(seconds), bytes ? formatBytes(bytes) : ''].filter(Boolean).join(' · ');
    const people = creatorsLine(item.creators, item.tradition);
    const b = blocker.value, offline = online.value === false, busy = !!run.value;
    const direct = deliveryOf(entry, item) === 'direct';
    const same = safeName(item.title) === safeName(entry.title);
    const g = new Adw.PreferencesGroup({ title: same ? '' : item.title, description: [people, meta, item.about, item.ages ? agesLabel(item.ages) : ''].filter(Boolean).join('\n') });
    const knopf = direct ? new Gtk.Button({ label: 'Album hinzufügen', css_classes: ['suggested-action', 'pill'], sensitive: !b && !offline && !busy, valign: Gtk.Align.CENTER })
      : new Gtk.Button({ label: 'Auf der Webseite öffnen', css_classes: ['pill'], valign: Gtk.Align.CENTER });
    knopf.connect('clicked', () => (direct ? addFromSources(entry, [item], 'each') : oeffne(item.pageUrl ?? entry.pageUrl)));
    g.header_suffix = knopf;
    if (direct) { const h = halt(f, b, offline, busy && run.value?.entry.id !== entry.id); if (h) g.add(h); }
    const ex = new Adw.ExpanderRow({ title: 'Lieder anzeigen', expanded: !!chosen?.key?.startsWith(`${item.key}#`) });
    files.forEach((x, i) => {
      const z = zeile(`${x.track ?? i + 1}. ${x.title ?? `Teil ${i + 1}`}`, lengthLabel(x.durationSec));
      if (x.url) z.add_suffix(reinhoerKnopf(x.url, () => hoerstueck(entry, x.title ?? `Teil ${i + 1}`, [people, item.title].filter(Boolean).join(' · '), item.cover ?? entry.cover, x.durationSec)));
      if (chosen?.key === `${item.key}#${i}`) fokusZeile = z;
      ex.add_row(z);
    });
    g.add(ex);
    return g;
  }

  /** Unten am Fenster: wie viel gewählt ist, eine Karte oder je eine, „Zur Box hinzufügen“. */
  function auswahlLeiste(f: Fenster, entry) {
    const keys = pickedKeys(entry.id);
    const items = entry.items.filter((it) => keys.has(it.key) && deliveryOf(entry, it) === 'direct');
    if (!items.length) return null;
    const mode = cardModeFor(entry.id, items);
    const bytes = plannedBytes(picksOf(entry, items));
    const b = blocker.value, offline = online.value === false;
    const leiste = hbox(12, { css_classes: ['toolbar', 'quelle-leiste'], margin_start: 12, margin_end: 12, margin_top: 8, margin_bottom: 8 });
    const t = vbox(4, { hexpand: true, valign: Gtk.Align.CENTER });
    t.append(label(selectionLine(items.length, plannedSeconds(items), bytes), ['heading']));
    if (items.length > 1 && mode === 'each' && sharedStories(items).length) t.append(label(STORY_NOTE, ['caption', 'dim-label']));
    const h = halt(f, b, offline); if (h) t.append(h);
    leiste.append(t);
    if (items.length > 1) leiste.append(umschalter([{ value: 'all', label: 'Eine Karte für alle' }, { value: 'each', label: eachLabel(entry) }], mode, (m) => (cardModeChoice.value = { entry: entry.id, mode: m })));
    const los = new Gtk.Button({ label: 'Zur Box hinzufügen', css_classes: ['suggested-action', 'pill'], sensitive: !b && !offline, valign: Gtk.Align.CENTER });
    los.connect('clicked', () => addFromSources(entry, items, items.length > 1 ? mode : 'each'));
    leiste.append(los);
    return leiste;
  }

  /** Datei von der Webseite des Anbieters hier ablegen (SaveAndDrop). */
  function ablage(f: Fenster, entry) {
    const folded = isWholeWork(entry);
    const g = new Adw.PreferencesGroup({ title: folded ? 'Lieder selbst herunterladen' : '' });
    const ziel = folded ? new Adw.ExpanderRow({ title: 'So geht’s', expanded: false }) : null;
    if (folded) saveSteps(entry, { watch: false }).forEach((st, i) => ziel.add_row(anleitungZeile(i + 1, st)));
    const feld = vbox(10, { css_classes: ['card'], margin_top: 6 });
    feld.append(new Gtk.Image({ icon_name: 'folder-download-symbolic', pixel_size: 40, css_classes: ['dim-label'], margin_top: 18 }));
    feld.append(label('Datei hier ablegen', ['title-4'], { xalign: 0.5, justify: Gtk.Justification.CENTER }));
    const w = new Gtk.Button({ label: 'Datei auswählen …', css_classes: ['pill'], halign: Gtk.Align.CENTER, margin_bottom: 18, sensitive: !handOffBlocker.value });
    w.connect('clicked', async () => {
      try { nimm(entry, await plat().pickFiles({ multiple: true, extensions: [...AUDIO_EXTENSIONS] })); }
      catch (e) { f.meldung(`Auswählen hat nicht geklappt: ${fehlerText(e)}`); }
    });
    feld.append(w);
    const h = halt(f, handOffBlocker.value); if (h) { h.halign = Gtk.Align.CENTER; h.margin_bottom = 12; feld.append(h); }
    if (folded) { g.add(ziel); ziel.add_row(feld); } else g.add(feld);
    return g;
  }

  async function nimm(entry, dropped) {
    const sources = dropped.filter((s) => isAudioFile(s.name));
    const others = dropped.filter((s) => !isAudioFile(s.name) && !s.name.startsWith('.'));
    if (others.length) f.meldung(notAudioText(others.map((s) => s.name)));
    if (!sources.length) return;
    const hold = handOffBlocker.peek();
    if (hold) { f.meldung(blockerText(hold, packageMode.value)); return; }
    const files = sources.map((source) => ({ source, pick: matchDropped(entry, { name: source.name, size: source.size }) }));
    const unknown = files.filter((x) => !x.pick);
    const add = (fs, mode?) => addSaved(entry, fs, mode).catch((e) => f.meldung(`Die Datei ließ sich nicht übernehmen: ${fehlerText(e)}`));
    if (!unknown.length) { add(files); return; }
    const facts = await Promise.all(unknown.map(async (x) => { try { const i = await readTrackInfo(x.source, { cover: false }); return { name: x.source.name, title: i.title, durationSec: i.durationSec }; } catch { return { name: x.source.name }; } }));
    welcheFolge(f, entry, files.filter((x) => x.pick), unknown.map((x, i) => ({ source: x.source, facts: facts[i], choice: guessSavedChoice(entry, facts[i]) ?? '' })), add);
  }

  drop.connect('drop', (_d, wert: any) => { globalThis.__ipc.lassFallen(wert.get_files().map(pfadVon).filter(Boolean)).catch((e) => f.meldung(`Die Dateien ließen sich nicht lesen: ${fehlerText(e)}`, { fehler: true })); return true; });
  let stopDrop = null;
  const gefallen = (quellen) => { const entry = currentIndex.peek()?.index.entries.find((e) => e.id === id); if (entry) void nimm(entry, quellen); };

  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(aussen);
  const page = new Adw.NavigationPage({ title: 'Entdecken', child: tv, tag: 'quelle' });
  page._id = id;
  let aus = null;
  page.connect('showing', () => { aus ??= effect(bau); stopDrop ??= plat().onFileDrop?.(gefallen); });
  const testDrop = (__PROBEN__ ? GLib.getenv('TONUINO_TEST_DROP') : null);
  if (testDrop) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2500, () => { void globalThis.__ipc.lassFallen(testDrop.split(':')); return false; });
  page.connect('hidden', () => { aus?.(); aus = null; stopDrop?.(); stopDrop = null; schluessel = ''; if (route.peek().page === 'sources') route.value = { page: 'sources' }; });
  // Download-Ordner beobachten: nach „Auf der Webseite öffnen“ schaut die App
  // eine Weile alle paar Sekunden nach; eine fertige Audiodatei kommt wie eine abgelegte in „Titel hinzufügen“.
  let schau = 0, schauAus = null, gedaechtnis = null, schauSchluessel = '';
  const schauStop = () => { if (schau) GLib.source_remove(schau); schau = 0; };
  const schauen = async (w) => {
    schau = 0;
    if (downloadWatch.peek() !== w) return;
    if (Date.now() > w.until) { stopWatch(); return; }
    try {
      const { files } = await plat().downloads.recent(w.since, AUDIO_EXTENSIONS);
      const liste = files.map((x) => ({ path: x.source.path ?? x.source.name, size: x.source.size, source: x.source }));
      const fertig = settledFiles(liste, gedaechtnis);
      const entry = currentIndex.peek()?.index.entries.find((e) => e.id === id);
      if (fertig.length && entry && !handOffBlocker.peek() && !run.peek()) { markTaken(gedaechtnis, fertig); void nimm(entry, fertig.map((x) => x.source)); }
    } catch (e) { printerr(`Download-Ordner nicht lesbar: ${e?.message ?? e}`); }
    if (downloadWatch.peek() === w && !schau) schau = GLib.timeout_add(GLib.PRIORITY_DEFAULT, WATCH_POLL_MS, () => { void schauen(w); return GLib.SOURCE_REMOVE; });
  };
  const schauStart = () => effect(() => {
    const w = downloadWatch.value;
    const k = w?.entry === id ? `${w.since}` : '';
    if (k === schauSchluessel) return;
    schauSchluessel = k; schauStop();
    if (!k || !canWatchDownloads()) return;
    // Was schon übernommen ist, bleibt gemerkt, auch wenn die Seite zwischendurch weg war.
    const mk = `${w.entry}|${w.since}`;
    if (!GESEHEN.has(mk)) { GESEHEN.clear(); GESEHEN.set(mk, newMemory()); }
    gedaechtnis = GESEHEN.get(mk);
    void schauen(w);
  });
  page.connect('showing', () => { schauAus ??= schauStart(); });
  page.connect('hidden', () => { schauAus?.(); schauAus = null; schauStop(); schauSchluessel = ''; });
  beimWeg(page, () => { schauAus?.(); schauAus = null; schauStop(); });
  // Beim Schließen der Quelle: ihre Bilder frei, außer denen, die die Übersicht noch zeigt.
  beimWeg(page, () => qw.frei(new Set((uebersichtW?.bilder ?? []).map((x) => x.url))));
  seiteAbbauen(page);
  f.nav.push(page);
  return page;
}

/** „Welche Folge ist das?“ für gespeicherte Dateien, die die Liste nicht am Namen erkennt (WhichDialog). */
function welcheFolge(f: Fenster, entry, known, unknown, onAdd) {
  const NONE = '-';
  const options = savedChoices(entry);
  const anyway = canAddUnmatched(entry);
  const severalWorks = isWholeWork(entry) && entry.items.length > 1;
  const choices = unknown.map((u) => u.choice);
  let mode = null;
  const dlg = new Adw.Dialog({ title: whichQuestion(entry, unknown.length), content_width: 480 });
  const seite = new Adw.PreferencesPage();
  const g = new Adw.PreferencesGroup({ description: whichText(entry, { files: unknown.length, known: known.length, guessed: unknown.filter((u) => u.choice).length }) });
  seite.add(g);
  const werte = [...options.map((o) => o.value), NONE];
  const texte = [...options.map((o) => [severalWorks ? `${o.item.title}: ${o.title}` : o.title, lengthLabel(o.durationSec)].filter(Boolean).join(' · ')), noneLabel(entry)];
  const fuss = new Adw.PreferencesGroup();
  seite.add(fuss);
  const knoepfe = hbox(12, { halign: Gtk.Align.END, margin_top: 12 });
  const ab = new Gtk.Button({ label: 'Abbrechen' });
  const ok = new Gtk.Button({ label: 'Hinzufügen', css_classes: ['suggested-action'] });
  knoepfe.append(ab); knoepfe.append(ok);
  const chosenFiles = () => unknown.flatMap((u, i) => {
    const o = options.find((x) => x.value === choices[i]);
    if (o) return [{ source: u.source, pick: pickOfChoice(o, u.source) }];
    return choices[i] === NONE && anyway ? [{ source: u.source }] : [];
  });
  const auf = () => {
    leeren(fuss._box ??= (() => { const b = vbox(10); fuss.add(b); return b; })());
    const chosen = chosenFiles();
    const nothing = !anyway && !known.length && choices.every((c) => c === NONE);
    const picked = [...known, ...chosen].flatMap((x) => (x.pick ? [x.pick.item] : []));
    const several = !isWholeWork(entry) && new Set(picked.map((it) => it.key)).size > 1;
    const cardMode = mode ?? defaultCardMode([...new Set(picked)]);
    if (nothing) fuss._box.append(hinweis(nothingToAddText(entry)));
    if (several && !nothing) {
      fuss._box.append(umschalter([{ value: 'all', label: 'Eine Karte für alle' }, { value: 'each', label: eachLabel(entry) }], cardMode, (m) => { mode = m; auf(); }));
      if (cardMode === 'each' && sharedStories([...new Set(picked)]).length) fuss._box.append(label(STORY_NOTE, ['caption', 'dim-label']));
    }
    ok.label = nothing ? 'Schließen' : 'Hinzufügen';
    ab.visible = !nothing;
    ok.sensitive = nothing || (choices.every(Boolean) && known.length + chosen.length > 0);
    ok._tun = nothing ? () => dlg.close() : () => { dlg.close(); onAdd([...known, ...chosen], several ? cardMode : undefined); };
  };
  unknown.forEach((u, i) => {
    const length = lengthLabel(u.facts.durationSec);
    const c = new Adw.ComboRow({ title: `„${u.source.name}“${length ? ` · ${length}` : ''}`, model: Gtk.StringList.new(['Auswählen', ...texte]), use_subtitle: false });
    c.selected = choices[i] ? werte.indexOf(choices[i]) + 1 : 0;
    c.connect('notify::selected', () => { choices[i] = c.selected ? werte[c.selected - 1] : ''; auf(); });
    g.add(c);
  });
  fuss.add(knoepfe);
  ab.connect('clicked', () => dlg.close());
  ok.connect('clicked', () => ok._tun());
  auf();
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(seite);
  dlg.set_child(tv);
  dlg.present(f.win);
}
