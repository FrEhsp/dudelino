// TonUINO Studio mit GTK 4 und libadwaita (GJS).
// Die Oberfläche ist nur aus GTK-/Adwaita-Bausteinen. Alles andere ist TonUINO Studio 0.7.4:
// der App-Zustand (src/app/state.ts), die Logik (src/core, src/features) und das Rust-Backend als Dienst.
//
//   tonuino-studio-gtk                         normal starten
//   tonuino-studio-gtk --foto SEITE ORDNER     für Bildschirmfotos (ORDNER statt SD-Karte), druckt BEREIT
//   --groesse BxH, --dunkel
import type { FensterFelder } from '../typen/felder';
import './shim';
import './leinwand';
import './netz';
import './klartext';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import System from 'system';
import { effect } from '@preact/signals';
import { checkForUpdate, dismissUpdate, pendingUpdate, RELEASES_URL, setUpdateCheck, updateCheck } from '../../src/app/updatecheck';
import { boot, card, platform, profile, rescan, updateCatalog, ejectCard, needCard, openCardKey, openVolume, startOverUnreadable, settings, shownMemory, updateSettings, type CardState } from '../../src/app/state';
import { grundFuer, zurKarte } from './kartenwechsel';
import { loadMemories, memories, showMemory, closeMemory, forgetMemory, rememberNow, offerRemember, markOffered, answerOffer } from '../../src/app/remembered';
import { writeGuard, CLOSE_RISKS } from '../../src/app/writeguard';
import { buildShelf, CONTENT_KINDS, trackRows, type ShelfItem } from '../../src/core/tonuino/catalog';
import { compoundPoints, hyphenPoints } from '../../src/core/stickers/text';
import { CATALOG_FILE, COVERS_FILE, folderName } from '../../src/core/tonuino/sd';
import { fehlerMeldung, fehlerRegel } from '../../src/core/fehlertext';
import { isAutoFixable } from '../../src/core/tonuino/repair';
import { matchesSearch } from '../../src/features/stickers/summary';
import { todoGroups, type TodoGroup, type TodoItem } from '../../src/core/tonuino/todo';
import { sdWords } from '../../src/core/tonuino/sdwords';
import { unreadableNotice } from '../../src/core/tonuino/unreadable';
import { kleineTextur, textur } from './bilder';
import { erstellePlattform } from './plattform';
import { arbeitskopieStarten, kopieKnopf, kopieZustand } from './arbeitskopie';
import { beimWeg, seiteMitMerken, wegRaeumen, menueMitTipp } from './weg';
import { bild } from './pfade';
import { kartenTextur, startkarte } from './startkarte';
import { focusItem } from '../../src/features/sources/state';
import { loetplanSeite } from './loetplan';
import { hinzufuegen } from './hinzufuegen';
import { packDialog } from './hinzuteile';
import { stickerFromCard } from '../../src/features/stickers/content';
import { StickerSeite } from './sticker';
import { wortkarteDialog } from './wortkarte';
import { vieleAngleichen } from './lautstaerke';
import { vieleKarten } from './viele';
import { FONT_NOTICES, PACKAGE_NOTICES } from '../../src/features/help/notices';
import { karteEinrichten } from './karte';
import { tastenzettel, tastenSticker } from './zettel';
import { fachSeite, interpretenPruefen, listenAnpassen, ordnerBenennen } from './fach';
import { logbuch } from './bastler';
import { kartenleser } from './leser';
import { teileTesten } from './teile';
import { boxTesten } from './boxpruefen';
import { boxEinstellen } from './boxeinstellen';
import { firmwareAufspielen, fotoWizard } from './firmware';
import { systemAnsagen, ansagenDialog, ansagenInstallieren } from './ansagen';
import { canChangeCard, systemSoundsPending } from '../../src/app/pending';
import { usbHilfe, USB_HELP_TITLE } from './usbhilfe';
import { entdeckenSeite, quelleOeffnen } from './entdecken';
import { alleCoverDialog, coverDialog, coverVorschlaege, textDialog } from './fachdialoge';
import { installAutoCovers, autoCovers } from '../../src/features/covers/autoCovers';
import { spezialkarten, spezialkarteDialog } from './spezialkarten';
import { hilfeSeite } from './hilfe';
import { linkOeffnen } from './links';
import { aktualisieren, kannSelbst } from './update';
import { gesundheit } from './gesundheit';
import { karteAufbauen, sichernStand } from './aufbauen';
import { inhaltsliste } from './inhaltsliste';
import { aufAndereKarte } from './kopieren';
import { gruendlichPruefen } from './gruendlich';
import { bytesDialog } from './mehrkarten';
import { druckerEinrichten } from './ausrichten';
import { aufgabe, hintergrundKnopf, laufendeTitel, type Aufgabe } from './hintergrund';
import { ordnerLoeschen, papierkorbStarten, zurueckholenDialog } from './papierkorb';
import { formatBytes } from '../../src/app/format';
import { dauer } from './eingabe';
import { einstellungenSeite, themaAnwenden } from './einstellungen';
import { setErrorAction, toastItems } from '../../src/ui/components/Toast';
import { canFixOn, FIX_LABEL, fixing, runFix, writeErrorAction, writeNoticeKind, writeNoticeText } from '../../src/features/box/writeAccess';
import { withoutBoxHint } from '../../src/features/box/writeDenied';
import { cardItems, folderCardData, selectAll, setSelected } from '../../src/features/cards/items';
import { modeName } from '../../src/features/cards/single';
import { loadWritten, withoutCard, writtenRecord } from '../../src/features/cards/writtenStore';
import { neverPrinted, printedRecord } from '../../src/features/stickers/printedStore';
import { currentIndex, searchText } from '../../src/features/sources/state';
import { setEncoderWorkerFactory } from '../../src/core/audio/encode';
import { encoderProzess } from './encoderprozess';
import { pfadVon } from './dienst';
// MP3 kodieren in eigenen Prozessen, auf mehreren Kernen (Frank 14.11.: Umwandeln dauerte sehr lang).
if (GLib.getenv('TONUINO_ENCODER') !== 'selbst') setEncoderWorkerFactory(encoderProzess);
import { karteTon } from './hinzuteile';
// Ton nur, wenn eine SD-Karte eingesteckt und gelesen ist, nicht bei jedem Erfolg (Frank 14.11.). Beim Start still.
{
  const gestartet = Date.now();
  let zuletzt: string | null = null;
  card.subscribe((c) => {
    const id = c?.status === 'ready' && !c.gemerkt && c.volume.access !== 'snapshot' ? c.volume.id : null;
    if (id && id !== zuletzt && Date.now() - gestartet > 5000) karteTon();
    if (!c || id) zuletzt = id;
  });
}

export const VERSION = '0.6.5';
(globalThis as any).__VERSION = VERSION;

/** Diese Befehle arbeiten auf der ganzen SD-Karte: nicht, solange ein Ordner neu nummeriert wird (wartet). */
const GANZE_KARTE = new Set(['gruendlich', 'neu_aufbauen', 'karte_sichern', 'umziehen', 'packen', 'kopieren', 'zurueckspielen', 'neulesen', 'oeffnen', 'auswerfen', 'zurueckholen']);

const SORTIERT = { name: 'Name', neu: 'Zuletzt hinzugefügt' };

/** So breit wird die Ordner-Leiste im breiten Fenster höchstens. */
const LEISTE_MAX = 480;
const CSS = `
/* Leiste gleitet breit erst über das Regal (leisteAuf): dabei nicht abdunkeln, sonst blitzt es beim Festmachen. */
.leiste-gleitet > dimming { background-color: transparent; }
/* Entdecken: graue Zeilen größer und kräftiger (Frank 15.11.). */
.lesbar label.subtitle, .lesbar .description { font-size: 1rem; }
.lesbar label.subtitle, .lesbar label.dim-label, .lesbar .description { opacity: 0.78; }
.lesbar label.caption, .lesbar .caption label { font-size: 0.9rem; }
/* Gewählte Titel (Frank 14.11. und 20.12.). */
row.titel-zeile:selected { background-color: alpha(@accent_bg_color, 0.16); color: inherit; }
row.titel-zeile:selected:hover { background-color: alpha(@accent_bg_color, 0.22); }
/* Gewählte Ordner im Regal: die Kachel deckt die Auswahl von GTK zu, darum bekommt sie selbst Farbe (Bewertung 22.12. Nr. 10). */
flowbox.regal > flowboxchild:selected .card { background-color: alpha(@accent_bg_color, 0.2); box-shadow: 0 0 0 3px @accent_bg_color; }
/* Pfeile zum Sortieren nur an der Zeile unter dem Zeiger, mit Fokus oder gewählt (Audit R2 B2); per Tab weiter erreichbar. */
row.titel-zeile button.pfeil { opacity: 0; transition: opacity 150ms; }
row.titel-zeile:hover button.pfeil, row.titel-zeile:focus-within button.pfeil, row.titel-zeile.titel-gewaehlt button.pfeil { opacity: 1; }

.startkarte { border-radius: 9px; box-shadow: 0 2px 10px alpha(black, 0.18); }
.skizze-sticker { background-color: #ffffff; border: 1px solid alpha(currentColor, 0.35); border-radius: 6px; }
.skizze-druck { background-color: @accent_bg_color; border-radius: 2px; }
.skizze-pfeil { color: @accent_fg_color; }
.gewaehlt { box-shadow: inset 0 0 0 3px @accent_bg_color; background-color: alpha(@accent_bg_color, 0.12); }
/* Klappliste in einer Zeile so flach wie bei Adw.ComboRow */
dropdown.flach > button { background: none; box-shadow: none; font-weight: normal; }
/* Seite eines Ordners: Gruppen enger, damit die Titel höher beginnen (Bewertung 22.12. Nr. 12) */
preferencespage.fachseite > scrolledwindow > viewport > clamp > box { border-spacing: 12px; margin-top: 12px; }
preferencespage.fachseite row.titel-zeile > box.header { min-height: 44px; }
preferencespage.fachseite row.titel-zeile > box.header > box.title { margin-top: 2px; margin-bottom: 2px; }
preferencespage.fachseite row.titel-kopf row.header > box.header { min-height: 40px; }
preferencespage.fachseite row.titel-kopf row.header > box.header > .suffixes { margin-top: 2px; margin-bottom: 2px; }
/* Cover im Dialog „Titel hinzufügen“: das Bild füllt den Knopf */
button.cover-knopf { padding: 0; }
@define-color accent_bg_color #7b3fa0;
@define-color accent_color #7b3fa0;
.kante { min-width: 34px; }
.gezogen { box-shadow: 0 6px 18px alpha(black, 0.35); border-radius: 6px; }
.quell-feld { background-color: alpha(@view_bg_color, 0.7); border: 2px dashed alpha(@view_fg_color, 0.35); border-radius: 6px; }
.ziel-feld { border: 3px solid @accent_bg_color; background-color: alpha(@accent_bg_color, 0.15); border-radius: 6px; }
.ohne-cover { background-color: alpha(@view_fg_color, 0.06); }
.kante label { color: white; font-weight: bold; }
/* Meldungen über der Fußleiste, nicht auf dem Hauptknopf (Audit 0.4.9, Layout N2); schmal kommt die Reiterleiste dazu. */
.toast-hoch > toast { margin-bottom: 68px; }
.toast-hoch.toast-hoch-schmal > toast { margin-bottom: 124px; }
/* Seitenzahlen im Kürzel-Fenster: der negative Rand aus Adwaita macht schmale Ziffern kleiner als nichts („min width -6“). */
shortcuts-section stackswitcher.circular > button > label { margin: 0; padding: 0; }
`;
const CSS_DUNKEL = '@define-color accent_color #b98ad6;';

/** Bild mit fester natürlicher Größe (sonst nimmt GTK die Pixelgröße). */
const Bild = GObject.registerClass(class Bild extends Gtk.Picture {
  declare _b: number; declare _h: number;
  _init(params: any) {
    const { breite, hoehe, ...rest } = params;
    // Feste Größe heißt auch: nicht strecken (sonst schnitt COVER quadratische CD-Cover in Kacheln breit ab, Frank 13.11.).
    super._init({ can_shrink: true, content_fit: Gtk.ContentFit.COVER, overflow: Gtk.Overflow.HIDDEN, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, ...rest });
    this._b = breite; this._h = hoehe;
  }
  vfunc_measure(o: Gtk.Orientation): [number, number, number, number] { const n = o === Gtk.Orientation.HORIZONTAL ? this._b : this._h; return [n, n, -1, -1]; }
});
export const festesBild = (params: any, breite: number, hoehe: number) => new Bild({ ...params, breite, hoehe });

export const nr2 = (n: number) => String(n).padStart(2, '0');
const minuten = dauer;
const zeit = (s?: number) => { const g = Math.round(s ?? 0); return g ? `${Math.floor(g / 60)}:${String(g % 60).padStart(2, '0')}` : ''; };
export const FARBEN = ['#c0392b', '#2e86c1', '#d68910', '#239b56', '#7d3c98', '#ca6f1e', '#17a589', '#a93226'];
// Englische Fehler aus GLib, GStreamer und dem Dienst auf Deutsch (Kern: fehlertext.ts).
export const fehlerText = (e: any) => sdWords(fehlerMeldung(e));

/** Kleine Cover fürs Regal (240 px, Audit 0.4.5 E4): einmal verkleinert, danach aus dem Zwischenspeicher. */
const kleineCover = new Map<string, any>();
/** Eine Nummer je Bild-Objekt: ein neu gespeichertes Cover ist ein neues Objekt, auch bei gleichem Namen und gleicher Quelle. */
const bildNummern = new WeakMap<object, number>();
let bildZaehler = 0;
function bildNr(b?: object) {
  if (!b) return 0;
  let n = bildNummern.get(b);
  if (!n) { n = ++bildZaehler; bildNummern.set(b, n); }
  return n;
}

function kleinesCover(bytes?: Uint8Array, kante = 240) {
  if (!bytes) return null;
  // Schlüssel aus Länge und Stichproben: dieselben Bytes nach erneutem Einlesen treffen wieder.
  let h = bytes.length;
  for (let i = 0; i < bytes.length; i += Math.max(1, bytes.length >> 6)) h = (h * 31 + bytes[i]) | 0;
  const schluessel = `${kante}:${bytes.length}:${h}`;
  const da = kleineCover.get(schluessel);
  if (da !== undefined) { kleineCover.delete(schluessel); kleineCover.set(schluessel, da); return da; }
  const tex = kleineTextur(bytes, kante);
  kleineCover.set(schluessel, tex);
  if (kleineCover.size > 300) kleineCover.delete(kleineCover.keys().next().value);
  return tex;
}

/** Ordner, deren Dateien gerade neue Nummern bekommen (Fenster.ruhe). */
const ruhende = new Set<number>();
/** Art des Ordners und wie seine Karte spielt: „Hörspiel · Album“; gleiche Wörter nur einmal. */
function artUndSpiel(s: ShelfItem): string[] {
  const art = CONTENT_KINDS.find((k) => k.id === s.entry?.kind)?.label;
  const spiel = s.entry ? modeName(folderCardData(s.number, s.entry.card, s.entry.kind).mode) : undefined;
  return [...new Set([art, spiel].filter(Boolean))];
}

/** Zahlen eines Texts ohne führende Nullen. */
const zahlenIn = (t: string) => (t.match(/\d+/g) ?? []).map((z) => z.replace(/^0+(?=\d)/, ''));
/**
 * Suche im Regal: jedes Wort muss vorkommen, in beliebiger Reihenfolge. Eine Zahl zählt nur im Namen und als Ordnernummer
 * und trifft den Anfang einer Zahl („7“ findet Ordner 07 und „Folge 7“, nicht 17 und nicht jeden Ordner mit sieben Titeln).
 */
function sucheTrifft(q: string, kind: any): boolean {
  return q.toLocaleLowerCase('de').split(/\s+/).every((w) => (/^\d+$/.test(w) ? nr2(kind._nr).startsWith(w) || kind._zahlen.some((z) => (w[0] === '0' ? z === zahlenIn(w)[0] : z.startsWith(w))) : matchesSearch(w, kind._suche)));
}

/** Abspiel-Knopf: Symbol und Tooltip passen zusammen (Audit R1 K7). */
function knopfZeigt(k: any, spielt: boolean) { if (!k) return; k.icon_name = spielt ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic'; k._tipp ??= k.tooltip_text ?? 'Anhören'; k.tooltip_text = spielt ? 'Anhalten' : k._tipp; }

export interface Fenster extends FensterFelder {}
export class Fenster {
  win: Adw.ApplicationWindow;
  regalDaten: ShelfItem[] = [];
  offenesFach: number | null = null;
  schmal = false;

  constructor(app: Adw.Application) {
    const win = (this.win = new Adw.ApplicationWindow({ application: app, title: 'Dudelino für TonUINO', default_width: 1440, default_height: 900 }));
    win.set_size_request(360, 480);
    // Wird im offenen Dialog der Knopf mit dem Fokus abgeschaltet (Suchen, Speichern …), ist der Fokus weg und Escape
    // schließt den Dialog nicht mehr (Audit R2 B4): dann bekommt der Dialog ihn zurück, von hinten (Knöpfe unten, kein Eingabefeld).
    win.connect('notify::focus-widget', () => {
      if (win.get_focus()) return;
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { const dlg = win.get_visible_dialog?.(); if (dlg && !win.get_focus() && dlg.get_mapped()) dlg.child_focus(Gtk.DirectionType.TAB_BACKWARD); return false; });
    });
    // Schließen mitten im Schreiben: erst fragen (wie CloseQuestion.tsx in 0.7.4; Audit 0.4.5, A2).
    // Zurück im Fenster: Karte neu einlesen, falls sich draußen etwas geändert hat (wie 0.7.4; Audit 0.4.5, B8).
    let zuletzt = 0;
    win.connect('notify::is-active', () => {
      if (!win.is_active) return;
      const c = card.peek();
      if (!c || c.status !== 'ready' || c.gemerkt || writeGuard.running.peek().length) return;
      const jetzt = GLib.get_monotonic_time();
      if (jetzt - zuletzt < 5_000_000) return;
      zuletzt = jetzt;
      void rescan().catch(() => undefined);
    });
    win.connect('close-request', () => {
      const laeuft = writeGuard.running.peek();
      const hinten = laufendeTitel();
      if ((!laeuft.length && !hinten.length) || this._trotzdemZu) return false;
      const d = new Adw.AlertDialog({ heading: 'Wirklich schließen?', body: [...laeuft.map((k) => CLOSE_RISKS[k]), ...hinten.map((t) => `${t}: bricht ab.`)].join('\n\n') });
      d.add_response('nein', 'Weiterlaufen lassen'); d.add_response('ja', 'Trotzdem schließen');
      d.set_response_appearance('ja', Adw.ResponseAppearance.DESTRUCTIVE);
      d.set_default_response('nein'); d.set_close_response('nein');
      d.connect('response', (_d, r) => { if (r === 'ja') { this._trotzdemZu = true; win.close(); } });
      d.present(win);
      return true;
    });
    this.cssFarben = new Gtk.CssProvider();
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), this.cssFarben, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    this.stack = new Adw.ViewStack();
    this.stack.add_titled_with_icon(this.baueRegal(), 'box', 'Meine Box', 'folder-music-symbolic');
    this.stack.add_titled_with_icon(this.baueSticker(), 'sticker', 'Sticker drucken', 'printer-symbolic');
    // Werkstatt als vierter Reiter (Frank 11.11.2026): alle Werkzeuge für Bastler auf einer Seite.
    this.stack.add_titled_with_icon(this.baueWerkstatt(), 'werkstatt', 'Werkstatt', 'preferences-other-symbolic');
    // Entdecken als letzter Reiter, er ist der unwichtigste (Frank 26.11.2026).
    this.stack.add_titled_with_icon(entdeckenSeite(this), 'entdecken', 'Entdecken', 'folder-download-symbolic');

    const kopf = new Adw.HeaderBar();
    // Dudelino-Logo (Frank 14.11.2026), im Dunkeln mit weißem Schriftzug.
    const sm = Adw.StyleManager.get_default();
    const logoDatei = () => Gio.File.new_for_path(bild(sm.dark ? 'logo-dunkel.png' : 'logo.png'));
    const logo = festesBild({ file: logoDatei(), content_fit: Gtk.ContentFit.CONTAIN, tooltip_text: 'Dudelino' }, 145, 28);
    sm.connect('notify::dark', () => { logo.set_file(logoDatei()); });
    // „für TonUINO“ neben dem Schriftzug (Frank 14.11.: TonUINO soll oben links und im Titel stehen).
    // Schmal (Handy) weg, sonst wird das Fenster breiter als der Bildschirm.
    const fuer = () => { const l = new Gtk.Label({ label: 'für TonUINO', css_classes: ['caption', 'dim-label'], valign: Gtk.Align.CENTER, margin_top: 4, visible: !this.schmal }); this.fuerTonuino.push(l); return l; };
    const logoBox = new Gtk.Box({ spacing: 6, valign: Gtk.Align.CENTER });
    logoBox.append(logo); logoBox.append(fuer());
    // Klick aufs Logo führt zu „Meine Box“ (Frank 01.12.2026).
    const zurBox = (w: Gtk.Widget) => {
      const g = new Gtk.GestureClick();
      g.connect('released', () => { this.stack.visible_child_name = 'box'; });
      w.add_controller(g);
      w.set_cursor_from_name('pointer');
    };
    zurBox(logoBox);
    kopf.pack_start(logoBox);
    // Startkarte (Frank 14.11.): die Karte im Logo zeigt ein zufälliges echtes Cover, daneben der Schriftzug.
    // Das alte Logo erst, wenn keine Startkarte kommt, sonst blitzt es vorher auf (Frank 15.11.).
    logoBox.opacity = 0;
    void startkarte().then((k) => {
      logoBox.opacity = 1;
      const t = k && kartenTextur(k, 86);
      if (!t) return;
      const box = new Gtk.Box({ spacing: 6, valign: Gtk.Align.CENTER, tooltip_text: k.titel ? `Dudelino · ${k.titel}` : 'Dudelino' });
      box.append(festesBild({ paintable: t, content_fit: Gtk.ContentFit.CONTAIN }, 43, 27));
      const schrift = () => Gio.File.new_for_path(bild(sm.dark ? 'logo-schrift-dunkel.png' : 'logo-schrift.png'));
      const sb = festesBild({ file: schrift(), content_fit: Gtk.ContentFit.CONTAIN }, 94, 28);
      sm.connect('notify::dark', () => sb.set_file(schrift()));
      box.append(sb); box.append(fuer());
      zurBox(box);
      kopf.remove(logoBox); kopf.pack_start(box);
    });
    this.umschalter = new Adw.ViewSwitcher({ stack: this.stack, policy: Adw.ViewSwitcherPolicy.WIDE });
    kopf.set_title_widget(this.umschalter);
    kopf.pack_end(this.hauptmenue());
    this.auswerfKnopf = new Gtk.Button({ icon_name: 'media-eject-symbolic', tooltip_text: 'SD-Karte auswerfen', action_name: 'win.auswerfen', visible: false });
    kopf.pack_end(this.auswerfKnopf);
    kopf.pack_end(hintergrundKnopf());
    this.leiste = new Adw.ViewSwitcherBar({ stack: this.stack });
    const tv = new Adw.ToolbarView();
    // Beim Anhören: unten Spulen und Zeit (Gtk.MediaControls), wie der Player in 0.7.4 (Audit 2).
    this.spielerBox = new Gtk.Box({ spacing: 6, margin_start: 12, margin_end: 6, margin_top: 4, margin_bottom: 4 });
    this.spielerTitel = new Gtk.Label({ ellipsize: 3, max_width_chars: 28, css_classes: ['heading'], valign: Gtk.Align.CENTER });
    this.spielerSteuer = new Gtk.MediaControls({ hexpand: true });
    const spielerZu = new Gtk.Button({ icon_name: 'window-close-symbolic', tooltip_text: 'Anhören beenden', css_classes: ['flat', 'circular'], valign: Gtk.Align.CENTER });
    spielerZu.connect('clicked', () => this.stoppe());
    this.spielerBox.append(this.spielerTitel); this.spielerBox.append(this.spielerSteuer); this.spielerBox.append(spielerZu);
    this.spielerLeiste = new Gtk.Revealer({ child: this.spielerBox, reveal_child: false, transition_type: Gtk.RevealerTransitionType.SLIDE_UP });
    tv.add_top_bar(kopf); tv.set_content(this.stack); tv.add_bottom_bar(this.spielerLeiste); tv.add_bottom_bar(this.leiste);
    // Karte da, aber nicht beschreibbar (gehört root, Schreibschutz): oben ein Banner, mit „Schreibrechte holen“, wo das geht.
    const schreib = new Adw.Banner({ revealed: false, use_markup: false });
    schreib.connect('button-clicked', () => void runFix());
    tv.add_top_bar(schreib);
    // Neue Version (Frank 01.12.2026: „Ja, Hinweis ab Werk an“): eine Zeile oben, der Knopf installiert sie (update.ts) oder öffnet die Seite.
    const neuBanner = new Adw.Banner({ revealed: false, button_label: kannSelbst() ? 'Jetzt aktualisieren' : 'Ansehen' });
    neuBanner.connect('button-clicked', () => {
      const r = pendingUpdate(updateCheck.peek(), VERSION);
      if (!r) return;
      // Das Paket ersetzt sich selbst (Frank 24.12.2026); eine ungespeicherte Reihenfolge im offenen Ordner erst erfragen.
      if (kannSelbst()) { const los = () => aktualisieren(this, r); if (!this.offenesFach || !this.seitenleiste.get_child_by_name('fach')?._verlassen?.(los)) los(); return; }
      linkOeffnen(this, r.url);
      dismissUpdate(r.version);
    });
    tv.add_top_bar(neuBanner);
    effect(() => {
      const r = pendingUpdate(updateCheck.value, VERSION);
      if (r) neuBanner.title = `Dudelino ${r.version} ist da`;
      neuBanner.revealed = !!r;
    });
    // Vor dem Neueinbinden und vor dem Aushängen (Dateimanager, „Sicher entfernen“) gibt das Abspielen
    // die Datei auf der Karte frei; sonst ist die Karte belegt und lässt sich nicht aushängen (Frank 14.11.).
    fixing.subscribe((an) => {
      if (!an) return;
      this.stoppe(true);
      // Die Meldung mit dem Knopf „Schreibrechte holen“ ist damit erledigt.
      for (const t of [...(this._offeneToasts?.values() ?? [])]) if (t.button_label === FIX_LABEL) t.dismiss();
    });
    const vm = Gio.VolumeMonitor.get();
    vm.connect('mount-pre-unmount', (_vm, mount) => {
      const wurzel = mount.get_root()?.get_path(), offen = this.spielerPfad;
      if (wurzel && offen && (offen === wurzel || offen.startsWith(wurzel + '/'))) this.stoppe(true);
    });
    this._vm = vm; // sonst räumt GJS den Monitor weg
    effect(() => {
      const s = card.value, busy = fixing.value;
      const kind = s?.info ? writeNoticeKind(s as any, canFixOn(platform.value)) : null;
      schreib.revealed = !!kind;
      if (!kind) return;
      schreib.title = kind === 'fix' ? 'Keine Schreibrechte auf dieser SD-Karte.' : writeNoticeText(kind, false);
      schreib.button_label = kind === 'fix' ? (busy ? 'Einen Moment …' : FIX_LABEL) : '';
    });
    // Meldungen aus dem Kern (toast.*) als Adwaita-Toast; Fehler bleiben stehen.
    setErrorAction(writeErrorAction);
    let gezeigt = 0;
    effect(() => {
      for (const t of toastItems.value) {
        if (t.id <= gezeigt) continue;
        gezeigt = t.id;
        // Kern-Texte nennen Seiten aus 0.7.4; hier heißt „Musik auf die SD-Karte“ „Titel hinzufügen“ (Audit R2 Cover 7).
        const text = (t.text ? `${t.title}. ${t.text}` : t.title).replace(/„Musik auf die SD-Karte“/g, '„Titel hinzufügen“');
        this.meldung(text, { fehler: t.kind === 'error', aktion: t.action });
      }
    });
    this.nav = new Adw.NavigationView();
    // Esc macht seiteZurueck(): die eingebaute Taste ging nur mit dem Fokus auf der Seite und schloss sie auch mitten im Tippen.
    this.nav.pop_on_escape = false;
    this.nav.connect('popped', (_n, p) => wegRaeumen(p));
    this.nav.connect('notify::visible-page', () => this.meldungenAufraeumen());
    this.stack.connect('notify::visible-child', () => this.meldungenAufraeumen());
    // Hauptmenü (mit Hilfe) auch auf Unterseiten (Audit 0.4.5, C2.6).
    this.nav.connect('pushed', () => {
      const seite = this.nav.get_visible_page();
      if (!seite || seite._mitMenue || seite.tag === 'start') return;
      seite._mitMenue = true;
      const suche = (w, tiefe = 0) => { if (!w || tiefe > 6) return null; if (w instanceof Adw.HeaderBar) return w; for (let k = w.get_first_child(); k; k = k.get_next_sibling()) { const t = suche(k, tiefe + 1); if (t) return t; } return null; };
      const hb = suche(seite.child);
      if (hb && hb.show_end_title_buttons) hb.pack_end((seite._menueKnopf = menueMitTipp({ icon_name: 'open-menu-symbolic', menu_model: this.menue.menu_model, tooltip_text: 'Hauptmenü', visible: !this.schmal })));
    });
    this.nav.add(new Adw.NavigationPage({ child: tv, title: 'Dudelino', tag: 'start' }));
    this.toast = new Adw.ToastOverlay({ child: this.nav, css_classes: ['toast-hoch'] });
    win.set_content(this.toast);
    // Zurück auf Unterseiten, wo auch immer der Fokus ist. Esc zuletzt: Suchfelder, Menüs und Ziehen nehmen es vorher selbst.
    const esc = new Gtk.EventControllerKey();
    esc.connect('key-pressed', (_c, key, _code, mods) => key === Gdk.KEY_Escape && !(mods & Gtk.accelerator_get_default_mod_mask()) && this.seiteZurueck(true));
    win.add_controller(esc);
    let tabZeit = 0;
    const vorab = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
    vorab.connect('key-pressed', (_c, key, _code, mods) => {
      // Schließt Esc einen Dialog, soll dieselbe Taste nicht auch noch die Seite dahinter schließen.
      this._escImDialog = key === Gdk.KEY_Escape && this.dialogOffen();
      if (key === Gdk.KEY_Tab || key === Gdk.KEY_ISO_Left_Tab || key === Gdk.KEY_F6) tabZeit = GLib.get_monotonic_time();
      return (key === Gdk.KEY_Left || key === Gdk.KEY_KP_Left) && (mods & Gtk.accelerator_get_default_mod_mask()) === Gdk.ModifierType.ALT_MASK && this.seiteZurueck(false);
    });
    // Verschwindet der Knopf mit dem Fokus („Aus der Liste nehmen“), rückt der Fokus von selbst in die Meldung: sie lief dann
    // nie ab, und Esc schloss sie samt „Rückgängig“ statt der Seite. Hinein darf er nur mit Tab.
    win.connect('notify::focus-widget', () => {
      const imToast = () => { const f = win.get_focus(); return !!f && f.is_ancestor(this.toast) && !f.is_ancestor(this.nav); };
      if (GLib.get_monotonic_time() - tabZeit < 300_000 || !imToast()) return;
      GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { if (imToast()) win.set_focus(null); return GLib.SOURCE_REMOVE; });
    });
    win.add_controller(vorab);

    const bp2 = Adw.Breakpoint.new(Adw.BreakpointCondition.parse('max-width: 1100sp'));
    // „Sticker drucken“ passt hier nicht mehr ganz neben das Logo („Sticker druc…“).
    bp2.add_setter(this.stack.get_page(this.stack.get_child_by_name('sticker')), 'title', 'Sticker');
    win.add_breakpoint(bp2);
    // Mittlere Breite: Umschalter mit Symbol über dem Wort, damit „Sticker drucken“ ganz bleibt (Audit 2, 4.6).
    const bp3 = Adw.Breakpoint.new(Adw.BreakpointCondition.parse('max-width: 820sp'));
    bp3.add_setter(this.umschalter, 'policy', Adw.ViewSwitcherPolicy.NARROW);
    win.add_breakpoint(bp3);
    const bp = Adw.Breakpoint.new(Adw.BreakpointCondition.parse('max-width: 640sp'));
    bp.add_setter(this.umschalter, 'visible', false);
    bp.add_setter(this.leiste, 'reveal', true);
    bp.add_setter(this.split, 'max-sidebar-width', 600.0);
    bp.add_setter(this.split, 'sidebar-width-fraction', 1.0);
    bp.add_setter(this.knopfOben, 'visible', false);
    bp.add_setter(this.knopfUnten, 'visible', true);
    // Schmal: die Spul-Leiste bekommt die ganze Breite, der Titel steht schon an der Zeile (Audit 0.4.8, L21).
    bp.add_setter(this.spielerTitel, 'visible', false);
    bp.add_setter(this.stickerSplit, 'collapsed', true);
    // Schmal: das Hauptmenü nur auf der Startseite, sonst bleibt vom Seitentitel nur „Viele Ka…“ (Audit R1 Layout 6).
    const unterMenues = (an: boolean) => { this.schmal = !an; for (const l of this.fuerTonuino) l.visible = an; for (let i = 0, k; (k = this.regal.get_child_at_index(i)); i++) if (k._art) k._art.visible = an; const st = this.nav.navigation_stack; for (let i = 0; i < (st?.get_n_items() ?? 0); i++) { const p = st.get_item(i) as Gtk.Widget; if (p?._menueKnopf) p._menueKnopf.visible = an; } };
    bp.connect('apply', () => { this.toast.add_css_class('toast-hoch-schmal'); unterMenues(false); });
    bp.connect('unapply', () => { this.toast.remove_css_class('toast-hoch-schmal'); unterMenues(true); });
    win.add_breakpoint(bp);
    // Sehr breit: die Fächer selbst eine Stufe größer (Cover, Schrift), damit das Regal nicht leer wirkt (Audit R2 B1).
    const bpGross = Adw.Breakpoint.new(Adw.BreakpointCondition.parse('min-width: 1800sp'));
    const regalGross = (an: boolean) => { this.grossesRegal = an; const c = card.peek(); if (c?.status === 'ready') this.zeige(c); };
    for (const c of [this.regalClamp, this.kopfClamp]) { bpGross.add_setter(c, 'maximum-size', 1700); bpGross.add_setter(c, 'tightening-threshold', 1700); }
    bpGross.connect('apply', () => regalGross(true));
    bpGross.connect('unapply', () => regalGross(false));
    win.add_breakpoint(bpGross);
    // Schmal liegt die Leiste über dem Regal; breit daneben (früher Setter für „collapsed“, jetzt hier, siehe leisteAuf).
    for (const b of [bp2, bp3, bp]) {
      b.connect('apply', () => { this.engSplit = true; this.leisteLage(); });
      b.connect('unapply', () => { this.engSplit = false; this.leisteLage(); });
    }
    this.aktionen();
    // Die App sagt, was auf der Karte ist: bei jeder Änderung zeigt GTK es neu.
    effect(() => {
      const c = card.value;
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { this.zeige(c); return false; });
    });
    this.merken();
    // „Fehlende Cover selbst suchen“ (Einstellung): sucht im Hintergrund, eine Meldung führt zur Auswahl (Audit 0.4.5, A6).
    installAutoCovers();
    // Jeden Ordner nur einmal melden: ein neuer Suchlauf nimmt die Vorschläge kurz heraus und legt sie wieder hin,
    // das kam sonst jedes Mal als neue Meldung (Audit R2 Cover 14).
    const gemeldet = new Set<number>();
    let gemeldetFuer: string | undefined;
    effect(() => {
      const props = autoCovers.value.proposals;
      const id = card.value?.volume?.id;
      if (id !== gemeldetFuer) { gemeldet.clear(); gemeldetFuer = id; }
      const neu = [...props.keys()].filter((nr) => !gemeldet.has(nr));
      if (!neu.length) return;
      for (const nr of neu) gemeldet.add(nr);
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { coverMeldung(); return false; });
    });
    // Die Meldung nur auf „Meine Box“ (Audit R2 Werkstatt 16; Bewertung 0.5.10, 12: sie lag über dem Sticker-Blatt):
    // sonst kommt sie, sobald man dorthin zurückkehrt.
    let coverWartet = false, coverToast = null;
    const aufDerBox = () => this.nav.get_visible_page()?.tag === 'start' && this.stack.visible_child_name === 'box' && !this.win.get_visible_dialog?.(); // hinter einem Dialog sieht sie keiner
    const coverMeldung = () => {
      if (!aufDerBox()) { coverWartet = true; return; }
      coverWartet = false;
      const n = coverVorschlaege().length;
      if (!n) return;
      // Noch einer: eine Meldung mit der neuen Zahl statt zwei hintereinander.
      { const alt = coverToast; coverToast = null; alt?.dismiss(); }
      const t = new Adw.Toast({ title: n === 1 ? 'Cover-Vorschlag gefunden' : `Cover-Vorschläge für ${n} Ordner gefunden`, button_label: 'Ansehen', timeout: 10, use_markup: false });
      t.connect('button-clicked', () => { coverToast = null; alleCoverDialog(this); });
      t.connect('dismissed', () => { if (coverToast === t) coverToast = null; });
      coverToast = t;
      this.toast.add_toast(t);
    };
    // Weg von „Meine Box“, solange die Meldung steht: sie geht mit und kommt beim Zurückkehren wieder.
    const coverSeite = () => {
      if (!aufDerBox()) { if (coverToast) { const t = coverToast; coverToast = null; coverWartet = true; t.dismiss(); } return; }
      if (coverWartet) coverMeldung();
    };
    this.nav.connect('notify::visible-page', coverSeite);
    this.stack.connect('notify::visible-child', coverSeite);
    this.win.connect('notify::visible-dialog', coverSeite);
    // Was ohne Karte oder Sticker ist, ändert sich auch ohne Änderung an der SD-Karte.
    void loadWritten();
    effect(() => { void writtenRecord.value; void printedRecord.value; void cardItems.value; GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { this.zeigenAuswahl(); return GLib.SOURCE_REMOVE; }); });
    effect(() => { void systemSoundsPending.value; GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { this.ansagenZeigen(); return GLib.SOURCE_REMOVE; }); });
  }

  // ---------- Gemerkte Boxen („Meine Box“ ohne SD-Karte) ----------
  merken() {
    // Nach der ersten Übertragung einmal fragen (wie RememberOffer in 0.7.4; Audit 0.4.5, B9).
    let gefragt = false;
    effect(() => {
      if (!offerRemember.value || gefragt) return;
      gefragt = true;
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        markOffered();
        // Als Zeile im Regal statt als Toast: ein Toast hielt bis zu 20 s alle anderen Meldungen zurück (Audit 0.4.9, F4).
        this._merkFuer = card.peek()?.volume?.id;
        this.merkFrage.visible = true;
        return false;
      });
    });
    // Mit dem Schalter folgt die Erinnerung der offenen Karte, kurz nach jeder Änderung (in 0.7.4 ein Effekt in remembered.ts, der window braucht).
    let uhr = 0;
    effect(() => {
      const s = card.value, an = settings.value.rememberBoxes;
      if (uhr) { GLib.source_remove(uhr); uhr = 0; }
      if (s) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { closeMemory(); return false; });
      if (!an || !s || s.status !== 'ready' || !s.catalogOnCard) return;
      uhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
        uhr = 0;
        if (!writeGuard.running.peek().some((k) => k !== 'selection')) void rememberNow().catch((e) => this.meldung(e.message, { fehler: true }));
        return false;
      });
    });
    // Eine gemerkte Box steht ohne Karte im Regal, nur zum Ansehen.
    effect(() => {
      const r = shownMemory.value;
      if (!r) { if (this.gemerkt) { this.gemerkt = null; if (!card.peek()) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { this.zeige(null); return false; }); } return; }
      void (async () => {
        const covers = new Map();
        for (const [e, u] of r.coverUrls) { const b = globalThis.__blobAus(u); if (b) covers.set(e, await globalThis.__blobBytes(b)); }
        if (shownMemory.peek() !== r) return;
        this.gemerkt = r;
        this.zeige({ status: 'ready', scan: r.scan, catalog: r.catalog, covers, volume: { label: r.memory.name, id: 'gemerkt:' + r.memory.id }, gemerkt: r } as unknown as CardState);
      })();
    });
    effect(() => {
      const liste = memories.value ?? [];
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { this.merkListe(liste); return false; });
    });
    void loadMemories();
  }

  merkListe(liste) {
    const g = this.merkGruppe;
    for (const r of g._zeilen ?? []) g.remove(r);
    g._zeilen = [];
    g.visible = liste.length > 0;
    for (const m of liste) {
      const datum = GLib.DateTime.new_from_unix_local(Math.floor(m.at / 1000)).format('%d.%m.%Y');
      const r = new Adw.ActionRow({ title: m.name, subtitle: `${m.folders === 1 ? '1 Ordner' : `${m.folders} Ordner`} · ${datum}`, activatable: true, use_markup: false });
      r.add_prefix(new Gtk.Image({ icon_name: 'folder-music-symbolic' }));
      const weg = new Gtk.Button({ icon_name: 'user-trash-symbolic', tooltip_text: 'Vergessen', css_classes: ['flat'], valign: Gtk.Align.CENTER });
      weg.connect('clicked', () => {
        const d = new Adw.AlertDialog({ heading: 'Gemerkte Box vergessen?', body: `„${m.name}“ wird auf diesem Gerät gelöscht. Auf der SD-Karte bleibt alles.` });
        d.add_response('nein', 'Behalten'); d.add_response('ja', 'Vergessen');
        d.set_response_appearance('ja', Adw.ResponseAppearance.DESTRUCTIVE); d.set_close_response('nein');
        d.connect('response', (_d, a) => { if (a === 'ja') void forgetMemory(m.id).catch((e) => this.meldung(e.message, { fehler: true })); });
        d.present(this.win);
      });
      r.add_suffix(weg);
      r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
      r.connect('activated', () => void showMemory(m.id).catch((e) => this.meldung(e.message, { fehler: true })));
      g.add(r); g._zeilen.push(r);
    }
  }

  // ---------- Karte zeigen ----------
  zeige(c: CardState | null) {
    const gemerkt = c?.gemerkt;
    this.auswerfKnopf.visible = !!c && c.status === 'ready' && !gemerkt;
    if (!c) { this.regalStack.set_visible_child_name('leer'); if (this.offenesFach && this.split.show_sidebar) this._leisteFuer = this._karteId; this.leisteAuf(false); this.knopfUnten.sensitive = false; return; }
    if (c.status === 'scanning') {
      this.liesText.label = c.progress ? `${c.progress.done} von ${c.progress.total} Ordnern` : '';
      this.regalStack.set_visible_child_name('liest');
      return;
    }
    if (c.status === 'error') {
      // Der Ordner oder das Laufwerk ist gar nicht mehr da: dann sagt die Seite das und sonst nichts.
      const weg = !!c.volume.root.path && !GLib.file_test(c.volume.root.path, GLib.FileTest.EXISTS);
      this.fehlerSeite.title = weg ? 'Die SD-Karte ist nicht mehr da' : 'Die SD-Karte lässt sich nicht lesen';
      this.fehlerSeite.description = weg ? '' : c.error ?? '';
      this.regalStack.set_visible_child_name('fehler');
      return;
    }
    this.knopfUnten.sensitive = this.knopfOben.sensitive = !gemerkt;
    if (this.merkFrage.visible && (gemerkt || c.volume?.id !== this._merkFuer)) this.merkFrage.visible = false;
    this.boxMenue.visible = !gemerkt;
    this.gemerktBanner.revealed = !!gemerkt;
    const nichtLesbar = !gemerkt ? unreadableNotice(c.unreadable) : undefined;
    this.lesBanner.revealed = !!nichtLesbar;
    if (nichtLesbar) this.lesBanner.title = nichtLesbar;
    this.ansagenZeigen();
    if (gemerkt) this.gemerktBanner.title = `Gemerkter Stand vom ${GLib.DateTime.new_from_unix_local(Math.floor(gemerkt.memory.at / 1000)).format('%d.%m.%Y')}`;
    const name = c.catalog?.name || c.volume.label;
    this.boxName.label = name;
    const regal = (this.regalDaten = buildShelf(c.scan, c.catalog ?? null).filter((s) => !this.loeschend.has(`${c.volume?.id}/${s.number}`)));
    const sachen = regal.filter((s) => s.state !== 'missing');
    // Wie voll die SD-Karte ist (Audit 0.4.5, D1): Zahl und Balken.
    const frei = c.info?.freeBytes, gesamt = c.info?.totalBytes;
    const freieOrdner = 99 - sachen.length;
    this.anzahl.label = [`${sachen.length} Ordner`, freieOrdner <= 10 ? (freieOrdner > 0 ? `noch ${freieOrdner} Ordner frei` : 'kein Ordner mehr frei') : '', !gemerkt && frei !== undefined ? `${formatBytes(frei)} frei` : ''].filter(Boolean).join(' · ');
    this.fuellstand.visible = !gemerkt && !!gesamt && frei !== undefined;
    if (this.fuellstand.visible) { this.fuellstand.value = Math.min(1, Math.max(0, 1 - frei / gesamt)); this.fuellstand.tooltip_text = `${formatBytes(gesamt - frei)} von ${formatBytes(gesamt)} belegt`; }
    let css = '';
    for (const s of regal) css += `.kante-${s.number} { background-color: ${s.entry?.color ?? FARBEN[s.number % FARBEN.length]}; }\n`;
    // Neue Farben gelten fürs ganze Fenster, GTK rechnet dann alles neu: nur, wenn sich eine ändert.
    if (css !== this._cssText) this.cssFarben.load_from_string((this._cssText = css));
    let gewaehlt: Set<number> | null = null;
    // Nur neu bauen, was sich geändert hat, Kachel für Kachel: ein Neulesen beim Zurückkommen ins Fenster soll offene Menüs
    // und den Fokus nicht wegwerfen, und beim Speichern stand das Programm sonst mehrmals je eine Sekunde (Bewertung 22.12. Nr. 6).
    const regalArt = JSON.stringify([this.listenAnsicht, !!this.grossesRegal, c.volume?.id]);
    const kacheln = new Map<number, string>(regal.map((s) => [s.number, JSON.stringify([s, s.entry?.cover ? c.covers.get(s.entry.cover)?.length : 0])]));
    const da = new Map<number, any>();
    for (let i = 0, x; (x = this.regal.get_child_at_index(i)); i++) da.set(x._nr, x);
    const anders = regalArt !== this._regalArt;
    const alt = [...da.values()].filter((x) => anders || kacheln.get(x._nr) !== x._schluessel);
    const neu = regal.filter((s) => anders || da.get(s.number)?._schluessel !== kacheln.get(s.number));
    if (alt.length || neu.length) {
      gewaehlt = new Set(this.regalGewaehlt().map((x) => x._nr));
      const fokus = this.win.get_focus()?.is_ancestor(this.regal) ? this.regal.get_focus_child()?._nr : undefined;
      for (const x of alt) this.regal.remove(x);
      if (anders) {
        this._regalArt = regalArt;
        this.regal.max_children_per_line = this.listenAnsicht ? 1 : 6;
        this.regal.row_spacing = this.listenAnsicht ? 6 : 14;
      }
      // An die richtige Stelle rücken sie von selbst (Sortierfunktion des Regals).
      for (const s of neu) { const x = this.fach(s, c); x._schluessel = kacheln.get(s.number); this.regal.append(x); if (s.number === fokus) x.grab_focus(); }
    }
    this.zeigenAuswahl();
    // Offenes Fach bleibt markiert, auch nach „Als Liste“ / „Als Kacheln“ (Audit 0.4.9, N6).
    if (gewaehlt?.size > 1) this.regalMarke([...gewaehlt]); else if (gewaehlt) this.regalMarke(this.offenesFach ?? [...gewaehlt]);

    void interpretenPruefen(c);
    // „Noch zu tun“ (Kern: todo.ts): Fehler zuerst, gleiche Befunde in einer Zeile. Fehlende Systemansagen und eine unlesbare
    // Namensliste stehen als Banner über dem Regal.
    const offen = todoGroups(regal, c.report, { interrupted: c.scan?.interruptedTransfers, busy: ruhende, namesUnreadable: c.unreadable?.includes(CATALOG_FILE) });
    const zutunSchluessel = JSON.stringify([offen, regal.map((s) => s.title)]);
    // Die Liste dazu ist meist zu: erst bauen, wenn sie zu sehen ist (zutunFuellen).
    this._zutunBau = zutunSchluessel !== this._zutunSchluessel ? () => { this._zutunSchluessel = zutunSchluessel; this.zutunBauen(offen); } : null;
    if (this.split.show_sidebar && this.seitenleiste.get_visible_child_name() === 'zutun') this.zutunFuellen();
    const zahl = offen.length;
    this.zutunLabel.label = `${zahl} noch zu tun`;
    // „Noch zu tun“ ist eine Zeile über dem Regal, keine feste Spalte (Audit 10.11.): das Regal behält den Platz.
    this.zutunZeile.visible = zahl > 0 && !gemerkt;
    const einrichten = !gemerkt && (c.scan?.kind === 'empty' || (c.scan?.kind === 'foreign' && !c.catalogOnCard));
    if (einrichten) this.einrichtenZeigen(c);
    this.leerKarte.title = name;
    this.regalStack.set_visible_child_name(einrichten ? 'einrichten' : sachen.length ? 'regal' : 'leerKarte');
    if (this.offenesFach && regal.some((s) => s.number === this.offenesFach)) {
      // Nur neu bauen, wenn sich an diesem Ordner etwas geändert hat und nichts Ungespeichertes drin ist (Audit 2, 1.5).
      const alt = this.seitenleiste.get_child_by_name('fach');
      // Ungespeichertes in einem Ordner, der sich inzwischen geändert hat (angehängt, andere Karte): verwerfen und neu bauen (Audit 0.4.9, N2).
      // Bekommt er gerade neue Nummern, bleibt die Seite, wie sie ist: dazwischen stimmen Namen und Dateien nicht überein (Bewertung 22.12. F).
      const ruht = this.nummeriert.has(this.offenesFach);
      const mit = !ruht && alt?._haengt?.() && alt?._veraltet?.() ? alt._mitnehmen?.() : null;
      if (ruht) alt?._ruht?.();
      else if (mit) { this.zeigeFach(this.offenesFach); this.seitenleiste.get_child_by_name('fach')?._vorgemerktAuf?.(mit); }
      else if (alt?._haengt?.() && alt?._veraltet?.()) alt._neuEinlesen();
      else if (!alt?._haengt?.() && this.fachSchluessel(this.offenesFach) !== alt?._schluessel) this.zeigeFach(this.offenesFach);
      else alt?._texte?.(card.value?.catalog?.folders[folderName(this.offenesFach)]);
      // War die Karte kurz weg (neu eingebunden), geht die Leiste wieder auf.
      if (this._leisteFuer && this._leisteFuer === c.catalog?.id && !this.split.show_sidebar) this.leisteAuf(true);
    }
    else if (this.offenesFach) this.fachZu(this.ausListe === this.offenesFach);
    this._leisteFuer = null; this._karteId = c.catalog?.id;
  }

  /** Aufgeklappte Zeilen in „Noch zu tun“. */
  _zutunAuf = new Set<string>();
  zutunBauen(gruppen: TodoGroup[]) {
    const hatte = this.win.get_focus()?.is_ancestor(this.zutunSeite);
    this.zutunSeite.remove(this.zutunGruppe);
    const g = (this.zutunGruppe = new Adw.PreferencesGroup());
    // Ein Ordner ohne Namen heißt „Ordner 48“, nicht „48 Ordner 48“ (Audit R3 nach 4).
    const ordnerTitel = (nr: number) => { const t = this.regalDaten.find((x) => x.number === nr)?.title; return !t || t === `Ordner ${nr2(nr)}` ? `Ordner ${nr2(nr)}` : `${nr2(nr)} ${t}`; };
    // Zum Ordner, wenn dort steht, was zu tun ist; sonst gleich zur Reparatur.
    const oeffne = ({ folder, issue }: TodoItem) => {
      const s = folder === undefined ? undefined : this.regalDaten.find((x) => x.number === folder);
      if (s && (!issue || s.state === 'changed')) { this.ausListe = s.number; this.zeigeFach(s.number, true); }
      else gesundheit(this, issue?.fix ? issue : undefined);
    };
    const zeile = (titel: string, unter: string, x: TodoItem) => {
      const r = new Adw.ActionRow({ title: titel, subtitle: unter, activatable: true, use_markup: false, title_lines: 0, subtitle_lines: 0 });
      r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
      r.connect('activated', () => oeffne(x));
      return r;
    };
    if (!gruppen.length) g.add(new Adw.ActionRow({ title: 'Alles erledigt' }));
    for (const gr of gruppen) {
      const zeichen = () => new Gtk.Image({ icon_name: gr.severity === 'error' ? 'dialog-error-symbolic' : 'dialog-warning-symbolic', css_classes: [gr.severity] });
      const [x] = gr.items;
      if (gr.items.length === 1) {
        const r = x.folder === undefined ? zeile(gr.title, x.detail, x) : zeile(ordnerTitel(x.folder), [gr.title, x.detail].filter(Boolean).join(' · '), x);
        r.add_prefix(zeichen()); g.add(r);
        continue;
      }
      const r = new Adw.ExpanderRow({ title: gr.title, subtitle: `${gr.items.length} Ordner`, use_markup: false, title_lines: 0, expanded: this._zutunAuf.has(gr.kind) });
      r.connect('notify::expanded', () => { if (r.expanded) this._zutunAuf.add(gr.kind); else this._zutunAuf.delete(gr.kind); });
      r.add_prefix(zeichen());
      const reparieren = gr.items.map((i) => i.issue).filter((i) => i && isAutoFixable(i));
      const alle: [string, (b) => void] | null = gr.kind === 'changed' ? ['Alle anpassen', (b) => { b.sensitive = false; void listenAnpassen(this, gr.items.map((i) => i.folder)).then((ok) => { if (!ok) b.sensitive = true; }); }]
        : gr.kind === 'unknown' ? ['Alle benennen', (b) => { b.sensitive = false; void ordnerBenennen(this, gr.items.map((i) => i.folder)).then((ok) => { if (!ok) b.sensitive = true; }); }]
        : reparieren.length > 1 ? ['Alle reparieren', () => gesundheit(this, undefined, reparieren)] : null;
      if (alle) { const b = new Gtk.Button({ label: alle[0], valign: Gtk.Align.CENTER }); b.connect('clicked', () => alle[1](b)); r.add_suffix(b); }
      for (const i of gr.items) r.add_row(zeile(ordnerTitel(i.folder), i.detail, i));
      g.add(r);
    }
    this.zutunSeite.add(g);
    if (hatte) this.zutunSeite.child_focus(Gtk.DirectionType.TAB_FORWARD);
  }

  _zutunBau: (() => void) | null = null;
  /** „Noch zu tun“ auf den Stand von jetzt bringen. */
  zutunFuellen() { const bau = this._zutunBau; this._zutunBau = null; bau?.(); }

  /** Ein Fach im Regal: farbige Kante mit Nummer, Cover, Name, Interpret, Länge. */
  fach(s: ShelfItem, c: CardState) {
    const liste = !!this.listenAnsicht, gross = !liste && !!this.grossesRegal, gr = liste ? 56 : gross ? 160 : 120, zeichen = 12;
    const karte = new Gtk.Box({ css_classes: ['card'], overflow: Gtk.Overflow.HIDDEN, height_request: gr });
    const kante = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, css_classes: ['kante', `kante-${s.number}`], width_request: 34 });
    kante.append(new Gtk.Label({ label: nr2(s.number), css_classes: ['caption-heading', 'numeric'], margin_top: liste ? 0 : 8, vexpand: liste, valign: liste ? Gtk.Align.CENTER : Gtk.Align.START }));
    karte.append(kante);
    const tex = kleinesCover(s.entry?.cover ? c.covers.get(s.entry.cover) : undefined);
    if (tex) karte.append(festesBild({ paintable: tex }, gr, gr));
    else {
      // Ohne Cover: getöntes Feld mit Ordner-Symbol (Audit 0.4.5, D2).
      const feld = new Gtk.Box({ width_request: gr, height_request: gr, hexpand: false, css_classes: ['ohne-cover'] });
      feld.append(new Gtk.Image({ icon_name: 'folder-music-symbolic', pixel_size: liste ? 24 : gross ? 56 : 40, hexpand: true, vexpand: true, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, css_classes: ['dim-label'] }));
      karte.append(feld);
    }
    const meta = s.state === 'missing' ? 'Fehlt auf der SD-Karte' : [s.trackCount === 1 ? '1 Titel' : `${s.trackCount} Titel`, minuten(s.durationSec)].filter(Boolean).join(' · ');
    if (liste) {
      const text = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2, margin_start: 12, margin_end: 12, hexpand: true, valign: Gtk.Align.CENTER });
      text.append(new Gtk.Label({ label: s.title, xalign: 0, ellipsize: 3, css_classes: ['heading'] }));
      text.append(new Gtk.Label({ label: [s.entry?.artist, meta].filter(Boolean).join(' · '), xalign: 0, ellipsize: 3, css_classes: ['caption', 'dim-label'] }));
      karte.append(text);
      // Art und Spielweise rechts, solange Platz ist (schmal nicht).
      karte._art = new Gtk.Label({ label: artUndSpiel(s).join(' · '), css_classes: ['caption', 'dim-label'], valign: Gtk.Align.CENTER, margin_end: 18, visible: !this.schmal });
      karte.append(karte._art);
    } else {
      const text = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 3, margin_start: 12, margin_end: 12, margin_top: 10, margin_bottom: 10, hexpand: true });
      text.append(new Gtk.Label({ label: this.trennbar(s.title, gross), xalign: 0, wrap: true, wrap_mode: Pango.WrapMode.WORD_CHAR, lines: 3, ellipsize: 3, width_chars: 10, max_width_chars: zeichen, css_classes: [gross ? 'title-4' : 'heading'] }));
      if (s.entry?.artist) text.append(new Gtk.Label({ label: s.entry.artist, xalign: 0, ellipsize: 3, width_chars: 8, max_width_chars: zeichen, css_classes: gross ? [] : ['caption'] }));
      text.append(new Gtk.Label({ label: meta, xalign: 0, vexpand: true, valign: Gtk.Align.END, ellipsize: 3, width_chars: 8, max_width_chars: zeichen, css_classes: gross ? ['dim-label'] : ['caption', 'dim-label'] }));
      karte.append(text);
    }
    karte.update_property([Gtk.AccessibleProperty.LABEL], [`${nr2(s.number)} ${s.title}`]);
    const kind = new Gtk.FlowBoxChild({ child: karte, width_request: liste ? -1 : gross ? 340 : 290 });
    kind._nr = s.number; kind._art = karte._art; kind._name = s.title; kind._neu = s.entry?.addedAt ?? 0;
    // Doppelklick: das Album ab dem ersten Titel abspielen, wie die Box (Frank 14.11.).
    if (s.state !== 'missing') {
      const doppel = new Gtk.GestureClick({ button: Gdk.BUTTON_PRIMARY });
      doppel.connect('pressed', (g, n) => { if (n === 2 && !(g.get_current_event_state() & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.SHIFT_MASK))) this.spieleAlbum(s.number); });
      kind.add_controller(doppel);
      // Rechtsklick: Menü zum Bearbeiten (Frank 14.11.), die Leiste des Ordners geht dabei auf.
      const rechts = new Gtk.GestureClick({ button: Gdk.BUTTON_SECONDARY });
      rechts.connect('pressed', (_g, _n, x, y) => { if (this.regalGewaehlt().length > 1) this.regalMarke(s.number); this.albumMenue(kind, s.number, x, y); });
      kind.add_controller(rechts);
      const lang = new Gtk.GestureLongPress({ touch_only: true });
      lang.connect('pressed', (_g, x, y) => this.albumMenue(kind, s.number, x, y));
      kind.add_controller(lang);
    }
    kind._zahlen = zahlenIn(`${s.number} ${s.title} ${s.entry?.artist ?? ''}`);
    kind._suche = [nr2(s.number), s.title, s.entry?.artist, ...artUndSpiel(s), ...(s.entry?.tracks ?? []).map((t: any) => t?.title)].filter(Boolean).join(' ').toLocaleLowerCase('de');
    return kind;
  }

  /** Wörter, die allein nicht in eine Zeile der Kachel passen, trennbar machen: wo ihre Teile zusammentreffen („Weihnachts-bäckerei“), sonst an der Silbe nahe der Mitte. */
  trennbar(titel: string, gross: boolean) {
    // Schmalste Kachel: 290 (groß 340) weniger Kante, Cover und Ränder.
    const mess = gross ? this.messGross : this.messKlein, platz = gross ? 122 : 112;
    const teile = (w: string): string[] => {
      if (w.length < 8 || mess.create_pango_layout(w).get_pixel_size()[0] <= platz) return [w];
      const silben = hyphenPoints(w).filter((p) => p >= 4 && w.length - p >= 4), fugen = compoundPoints(w);
      const p = (fugen.length ? fugen : silben).reduce((a, b) => (Math.abs(b - w.length / 2) < Math.abs(a - w.length / 2) ? b : a), 0);
      return p ? [...teile(w.slice(0, p)), ...teile(w.slice(p))] : [w];
    };
    return titel.replace(/\p{L}{8,}/gu, (w) => teile(w).join('\u00ad'));
  }

  // ---------- Sortieren und Anzeigen ----------
  sortierung = 'nummer';
  anzeigen = 'alle';
  ohne: Record<string, Set<number> | null> = {};
  /** Welche Ordner kein Cover, keinen Sticker, keine Karte haben. Ohne gemerkten Stand (Bestandskarten) ist es bei Sticker und Karte null: dann steht es nicht zur Wahl. */
  zeigenAuswahl() {
    if (!this.regal || !this.zeigenMenue) return;
    const c = this.gemerkt ? null : card.peek();
    const da = this.regalDaten.filter((s) => s.state !== 'missing'), id = c?.catalog?.id;
    const covers = this.gemerkt?.coverUrls ?? c?.covers;
    const nrn = (l) => (l ? new Set<number>(l.map((x) => x.folder)) : null);
    this.ohne = {
      cover: new Set(da.filter((s) => !s.entry?.cover || !covers?.has(s.entry.cover)).map((s) => s.number)),
      sticker: c ? nrn(neverPrinted(printedRecord.peek(), id, da.map((s) => ({ folder: s.number, title: s.title })))) : null,
      karte: c ? nrn(withoutCard(writtenRecord.peek(), id, da.map((s) => ({ folder: s.number, addedAt: s.entry?.addedAt })))) : null,
    };
    const wahl = [['cover', 'Ohne Cover'], ['sticker', 'Ohne Sticker'], ['karte', 'Ohne Karte']].filter(([k]) => this.ohne[k]?.size);
    // Der letzte ist erledigt: wieder alle zeigen.
    if (this.anzeigen !== 'alle' && !this.ohne[this.anzeigen]?.size) { this.anzeigen = 'alle'; this.zeigenAktion.set_state(GLib.Variant.new_string('alle')); }
    const eintraege = wahl.map(([k, t]) => [`${t} (${this.ohne[k].size})`, `win.regal_zeigen::${k}`]);
    const schluessel = JSON.stringify(eintraege);
    if (schluessel !== this._zeigenSchluessel) {
      this._zeigenSchluessel = schluessel;
      this.zeigenMenue.remove_all();
      if (eintraege.length) for (const [t, a] of [['Alle', 'win.regal_zeigen::alle'], ...eintraege]) this.zeigenMenue.append(t, a);
    }
    const name = wahl.find(([k]) => k === this.anzeigen)?.[1];
    this.zeigenKnopf.visible = !!name;
    if (name) { this.zeigenText.label = `${name}: ${this.ohne[this.anzeigen].size}`; this.zeigenKnopf.update_property([Gtk.AccessibleProperty.LABEL], [`${name}, alle zeigen`]); }
    this.regalFiltern();
  }
  sichtbar(kind) {
    const q = this.regalSuche.text.trim();
    return (this.anzeigen === 'alle' || !!this.ohne[this.anzeigen]?.has(kind._nr)) && (!q || sucheTrifft(q, kind));
  }
  regalFiltern() {
    this.regal.invalidate_filter();
    let n = 0;
    for (let i = 0, k; (k = this.regal.get_child_at_index(i)); i++) if (this.sichtbar(k)) n++;
    this.regalLeer.visible = n === 0 && !!this.regalSuche.text.trim();
    this.regalWahlZeigen();
  }
  /** „Systemansagen fehlen“ über dem Regal: ohne sie bleibt die Box stumm. */
  ansagenZeigen() {
    const c = card.peek();
    this.ansagenBanner.revealed = !this.gemerkt && c?.status === 'ready' && !!c.report?.issues.some((i) => i.id === 'system-missing') && !systemSoundsPending.peek();
  }

  baueRegal() {
    this.split = new Adw.OverlaySplitView({ sidebar_position: Gtk.PackType.END, min_sidebar_width: 320, max_sidebar_width: LEISTE_MAX, sidebar_width_fraction: 0.29 });
    this.regalStack = new Gtk.Stack({ transition_type: Gtk.StackTransitionType.CROSSFADE, hhomogeneous: false });

    // Erst zeigen, wenn die Startkarte gewählt ist: sonst blitzt vorher das alte Logo auf (Frank 15.11.).
    const leer = new Adw.StatusPage({ title: '', description: '' });
    const KARTE_REIN = 'SD-Karte der Box einstecken, sie erscheint von selbst.';
    const altesLogo = () => { leer.set_paintable(Gdk.Texture.new_from_filename(bild('logo-gross.png'))); leer.title = 'Keine SD-Karte'; leer.description = KARTE_REIN; };
    const kn = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER });
    // Startkarte groß über dem Titel. Der Name des Covers nur als Tooltip: darunter las er sich wie ein Teil der Meldung (Bewertung 0.5.10, 11).
    kn.opacity = 0;
    // Gezeichnet (500 px) erst, wenn „Keine SD-Karte“ zu sehen ist: mit Karte beim Start kostete das nur Zeit.
    const wennZuSehen = (bau: () => void) => { if (leer.get_mapped()) { bau(); return; } const id = leer.connect('map', () => { leer.disconnect(id); bau(); }); };
    void startkarte().then((k) => wennZuSehen(() => {
      kn.opacity = 1;
      const t = k && kartenTextur(k, 500);
      if (!t) { altesLogo(); return; }
      leer.set_paintable(null); leer.title = '';
      const kopfteil = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, halign: Gtk.Align.CENTER, margin_bottom: 24 });
      const bildK = festesBild({ paintable: t, content_fit: Gtk.ContentFit.CONTAIN, css_classes: ['startkarte'], tooltip_text: k.tipp ?? k.titel ?? null }, 250, 157);
      if (k.quelle) {
        // Entdecken-Cover: ein Klick öffnet die Empfehlung.
        const klick = new Gtk.GestureClick();
        klick.connect('released', () => { this.stack.set_visible_child_name('entdecken'); if (k.folge) focusItem.value = { entry: k.quelle, key: k.folge }; quelleOeffnen(this, k.quelle); });
        bildK.add_controller(klick);
        bildK.set_cursor_from_name('pointer');
        bildK.tooltip_text = k.titel ?? null;
      }
      kopfteil.append(bildK);
      kopfteil.append(new Gtk.Label({ label: 'Keine SD-Karte', css_classes: ['title-1'], margin_top: 24 }));
      kopfteil.append(new Gtk.Label({ label: KARTE_REIN, wrap: true, justify: Gtk.Justification.CENTER }));
      kn.prepend(kopfteil);
    }));
    kn.append(new Gtk.Button({ label: 'SD-Karte selbst wählen …', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.CENTER, action_name: 'win.oeffnen' }));
    // Der Weg in den Worten der Knöpfe, die danach kommen (Prüfung 22.12., E1). Jede Zeile führt dorthin, wo es auch ohne SD-Karte weitergeht.
    const wege = new Adw.PreferencesGroup({ margin_top: 12, width_request: 320 });
    const schritte: [string, string, string][] = [['Titel suchen', 'In Entdecken', 'win.entdecken'], ['Karte einrichten', 'Für einen Ordner der Box', 'win.karte'], ['Sticker drucken', 'Geht auch ohne SD-Karte', 'win.sticker']];
    schritte.forEach(([title, subtitle, action_name], i) => {
      const r = new Adw.ActionRow({ title, subtitle, activatable: true });
      r.set_action_name(action_name);
      r.add_prefix(new Gtk.Label({ label: `${i + 1}`, css_classes: ['dim-label', 'numeric'] }));
      r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
      wege.add(r);
    });
    kn.append(wege);
    this.merkGruppe = new Adw.PreferencesGroup({ title: 'Gemerkte Boxen', visible: false, margin_top: 24, width_request: 320 });
    kn.append(this.merkGruppe);
    leer.set_child(kn);
    this.regalStack.add_named(leer, 'leer');

    const liest = new Adw.StatusPage({ title: 'SD-Karte wird gelesen …' });
    const lk = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER });
    lk.append(new Gtk.Spinner({ spinning: true, width_request: 48, height_request: 48 }));
    this.liesText = new Gtk.Label({ css_classes: ['dim-label'] });
    lk.append(this.liesText);
    liest.set_child(lk);
    this.regalStack.add_named(liest, 'liest');

    this.fehlerSeite = new Adw.StatusPage({ icon_name: 'dialog-warning-symbolic', title: 'Die SD-Karte lässt sich nicht lesen' });
    const fk = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER });
    fk.append(new Gtk.Button({ label: 'Noch einmal versuchen', css_classes: ['pill'], action_name: 'win.neulesen' }));
    fk.append(new Gtk.Button({ label: 'Andere SD-Karte …', css_classes: ['pill'], action_name: 'win.oeffnen' }));
    this.fehlerSeite.set_child(fk);
    this.regalStack.add_named(this.fehlerSeite, 'fehler');

    const inhalt = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, margin_start: 24, margin_end: 24, margin_top: 6, margin_bottom: 24 });
    // Name, Suche und „Titel hinzufügen“ bleiben beim Rollen stehen (Bewertung 0.5.10, 1).
    const kopf = new Gtk.Box({ spacing: 12, margin_start: 24, margin_end: 24, margin_top: 12, margin_bottom: 8 });
    const tt = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2, hexpand: true });
    const name = new Gtk.Box({ spacing: 6 });
    this.boxName = new Gtk.Label({ xalign: 0, css_classes: ['title-1'], ellipsize: 3 });
    name.append(this.boxName);
    const ansicht = new Gtk.Box({ spacing: 4, valign: Gtk.Align.CENTER });
    this.sucheKnopf = new Gtk.ToggleButton({ icon_name: 'system-search-symbolic', css_classes: ['flat', 'circular'], tooltip_text: 'Suchen' });
    this.listeKnopf = new Gtk.ToggleButton({ icon_name: 'view-list-symbolic', css_classes: ['flat', 'circular'], tooltip_text: 'Als Liste' });
    this.listeKnopf.connect('toggled', () => { this.listenAnsicht = this.listeKnopf.active; this.listeKnopf.icon_name = this.listenAnsicht ? 'view-grid-symbolic' : 'view-list-symbolic'; this.listeKnopf.tooltip_text = this.listenAnsicht ? 'Als Kacheln' : 'Als Liste'; const c = card.value; if (c?.status === 'ready') this.zeige(c); });
    ansicht.append(this.sucheKnopf);
    ansicht.append(this.listeKnopf);
    // Ein Menü für beides: Reihenfolge und was zu sehen ist.
    const sm = new Gio.Menu(), sortMenue = new Gio.Menu();
    for (const [t, k] of [['Nummer', 'nummer'], [SORTIERT.name, 'name'], [SORTIERT.neu, 'neu']]) sortMenue.append(t, `win.regal_sortieren::${k}`);
    this.zeigenMenue = new Gio.Menu();
    sm.append_section('Sortieren', sortMenue); sm.append_section('Anzeigen', this.zeigenMenue);
    // Anders sortiert als nach Nummer: dann steht am Knopf, wonach.
    const sk = menueMitTipp({ css_classes: ['flat'], valign: Gtk.Align.CENTER, tooltip_text: 'Sortieren und anzeigen', menu_model: sm });
    this.sortText = new Gtk.Label({ ellipsize: 3, visible: false });
    const skBox = new Gtk.Box({ spacing: 6 });
    skBox.append(new Gtk.Image({ icon_name: 'view-sort-descending-symbolic' })); skBox.append(this.sortText);
    sk.set_child(skBox);
    sk.update_property([Gtk.AccessibleProperty.LABEL], ['Sortieren und anzeigen']);
    ansicht.append(sk);
    // Nur mit Filter zu sehen: was gezeigt wird; ein Klick zeigt wieder alle.
    this.zeigenKnopf = new Gtk.Button({ tooltip_text: 'Alle zeigen', valign: Gtk.Align.CENTER, visible: false });
    const zk = new Gtk.Box({ spacing: 6 });
    zk.append((this.zeigenText = new Gtk.Label({ ellipsize: 3 }))); zk.append(new Gtk.Image({ icon_name: 'window-close-symbolic' }));
    this.zeigenKnopf.set_child(zk);
    this.zeigenKnopf.connect('clicked', () => this.win.activate_action('regal_zeigen', GLib.Variant.new_string('alle')));
    ansicht.append(this.zeigenKnopf);
    const mb = menueMitTipp({ icon_name: 'view-more-symbolic', css_classes: ['flat', 'circular'], valign: Gtk.Align.CENTER, tooltip_text: 'Mehr zur Box' });
    const m = new Gio.Menu();
    const teil = (eintraege) => { const t = new Gio.Menu(); for (const [l, a] of eintraege) t.append(l, a); m.append_section(null, t); return t; };
    // Nur was Eltern an der Box brauchen; die SD-Karten-Werkzeuge stehen in der Werkstatt (Audit 0.4.5, C2.6).
    this.boxMenueOben = teil([['Box umbenennen …', 'win.umbenennen'], ['Neu einlesen', 'win.neulesen']]);
    teil([['SD-Karte sichern …', 'win.karte_sichern'], ['SD-Karte prüfen …', 'win.pruefen'], ['Fehlende Cover suchen …', 'win.alle_cover'], ['Reihe in einen Ordner packen …', 'win.packen']]);
    teil([['Andere SD-Karte …', 'win.oeffnen'], ['SD-Karte auswerfen', 'win.auswerfen']]);
    mb.set_menu_model(m);
    this.boxMenue = mb;
    name.append(mb);
    name.append(ansicht);
    tt.append(name);
    this.anzahl = new Gtk.Label({ xalign: 0, ellipsize: 3, css_classes: ['dim-label'] });
    const zeile = new Gtk.Box({ spacing: 10 });
    zeile.append(this.anzahl);
    this.fuellstand = new Gtk.LevelBar({ min_value: 0, max_value: 1, width_request: 120, valign: Gtk.Align.CENTER, visible: false });
    this.fuellstand.add_offset_value('full', 0.97);
    zeile.append(this.fuellstand);
    tt.append(zeile);
    kopf.append(tt);
    this.knopfOben = new Gtk.Button({ label: 'Titel hinzufügen', css_classes: ['suggested-action', 'pill'], valign: Gtk.Align.CENTER, action_name: 'win.hinzufuegen' });
    kopf.append(this.knopfOben);
    // Nur zum Messen (trennbar): Schrift der Namen auf den Kacheln.
    for (const l of [(this.messKlein = new Gtk.Label({ css_classes: ['heading'], visible: false })), (this.messGross = new Gtk.Label({ css_classes: ['title-4'], visible: false }))]) kopf.append(l);

    this.zutunZeile = new Gtk.Button({ halign: Gtk.Align.START, css_classes: ['flat'], visible: false, action_name: 'win.zutun' });
    const zb = new Gtk.Box({ spacing: 8 });
    zb.append(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] }));
    this.zutunLabel = new Gtk.Label({ css_classes: ['heading'] });
    zb.append(this.zutunLabel);
    zb.append(new Gtk.Image({ icon_name: 'go-next-symbolic' })); // geht auf, sieht nicht aus wie eine Überschrift (Audit 0.4.8, L10)
    this.zutunZeile.set_child(zb);
    inhalt.append(this.zutunZeile);
    // „Box auf diesem Gerät merken?“ nach der ersten Übertragung (wie RememberOffer in 0.7.4): Ja oder Nein, dann weg.
    this.merkFrage = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'], visible: false });
    const mz = new Adw.ActionRow({ title: 'Box auf diesem Gerät merken?', subtitle: '„Meine Box“ zeigt dann auch ohne SD-Karte Nummern, Namen und Cover.', subtitle_lines: 0, use_markup: false });
    mz.add_prefix(new Gtk.Image({ icon_name: 'bookmark-new-symbolic' }));
    const mNein = new Gtk.Button({ label: 'Nein', valign: Gtk.Align.CENTER });
    const mJa = new Gtk.Button({ label: 'Merken', valign: Gtk.Align.CENTER });
    mNein.connect('clicked', () => { this.merkFrage.visible = false; void answerOffer(false).catch(() => undefined); });
    mJa.connect('clicked', () => {
      this.merkFrage.visible = false;
      void answerOffer(true).then((ok) => ok && this.meldung('Box gemerkt. Ohne SD-Karte steht sie unter „Meine Box“.')).catch((e) => this.meldung(`Merken hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }));
    });
    mz.add_suffix(mNein); mz.add_suffix(mJa);
    this.merkFrage.append(mz);
    inhalt.append(this.merkFrage);

    // Suche im Regal (Strg+F) und Listenansicht (wie 0.7.4; Audit 0.4.8, abgleich).
    this.regalSuche = new Gtk.SearchEntry({ placeholder_text: 'Name, Nummer, Art oder Titel', hexpand: true });
    const sucheBar = (this.regalSucheBar = new Gtk.SearchBar({ child: new Adw.Clamp({ maximum_size: 480, child: this.regalSuche }), show_close_button: false }));
    sucheBar.connect_entry(this.regalSuche);
    this.regalSuche.connect('search-changed', () => this.regalFiltern());
    sucheBar.connect('notify::search-mode-enabled', () => { if (!sucheBar.search_mode_enabled) { this.regalSuche.text = ''; this.regalFiltern(); } });
    this.sucheKnopf.bind_property('active', sucheBar, 'search-mode-enabled', GObject.BindingFlags.BIDIRECTIONAL);
    this.regalLeer = new Gtk.Label({ label: 'Nichts gefunden', css_classes: ['dim-label'], visible: false, margin_top: 24 });
    this.regal = new Gtk.FlowBox({ css_classes: ['regal'], selection_mode: Gtk.SelectionMode.MULTIPLE, homogeneous: true, column_spacing: 14, row_spacing: 14, min_children_per_line: 1, max_children_per_line: 6, activate_on_single_click: true, valign: Gtk.Align.START });
    // Nach der Frage „Reihenfolge speichern?“ bleibt der offene Ordner markiert, nicht der angeklickte.
    this.regal.connect('child-activated', (_f, kind) => { this._regalAnker = kind._nr; this.zeigeFach(kind._nr, true); this.regalMarke(this.offenesFach); });
    // Mehrere Ordner: Strg+Klick dazu und weg, Umschalt+Klick der Bereich. FlowBox kann das nicht zusammen mit „ein Klick öffnet“.
    const mehrere = new Gtk.GestureClick({ button: Gdk.BUTTON_PRIMARY, propagation_phase: Gtk.PropagationPhase.CAPTURE });
    mehrere.connect('pressed', (g, _n, x, y) => {
      const st = g.get_current_event_state(), strg = st & Gdk.ModifierType.CONTROL_MASK, um = st & Gdk.ModifierType.SHIFT_MASK;
      const kind = strg || um ? this.regal.get_child_at_pos(Math.round(x), Math.round(y)) : null;
      if (!kind) return;
      g.set_state(Gtk.EventSequenceState.CLAIMED);
      const waehle = () => {
        const nrn = new Set<number>(this.regalGewaehlt().map((k) => k._nr));
        if (um) {
          const alle = this.regalKinder().map((k) => k._nr), von = Math.max(0, alle.indexOf(this._regalAnker ?? this.offenesFach)), bis = alle.indexOf(kind._nr);
          this.regalMarke([...(strg ? nrn : []), ...alle.slice(Math.min(von, bis), Math.max(von, bis) + 1)]);
        } else { if (!nrn.delete(kind._nr)) nrn.add(kind._nr); this._regalAnker = kind._nr; this.regalMarke([...nrn]); }
        kind.grab_focus();
      };
      // Vorgemerktes im offenen Ordner: erst fragen, wie beim Wechsel zu einem anderen.
      if (!this.seitenleiste.get_child_by_name('fach')?._verlassen?.(waehle)) waehle();
    });
    this.regal.add_controller(mehrere);
    this.regal.connect('selected-children-changed', () => this.regalWahlZeigen());
    // Tab betritt und verlässt das Regal, Pfeile bewegen darin (Audit R1 K8): nicht 47-mal Tab bis zur Leiste.
    const regalTab = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
    let entfZuletzt = -1000;
    regalTab.connect('key-pressed', (_c, key, _code, mods) => {
      // Gehaltenes Entf wiederholt sich und löschte ohne Rückfrage einen Ordner nach dem anderen.
      if (key === Gdk.KEY_Delete || key === Gdk.KEY_KP_Delete) { const seit = regalTab.get_current_event_time() - entfZuletzt; entfZuletzt += seit; if (seit >= 0 && seit < 700) return true; }
      if (this.regalTaste(key, mods & Gtk.accelerator_get_default_mod_mask())) return true;
      if (key !== Gdk.KEY_Tab && key !== Gdk.KEY_ISO_Left_Tab) return false;
      const zurueck = key === Gdk.KEY_ISO_Left_Tab || (mods & Gdk.ModifierType.SHIFT_MASK) !== 0;
      if (!zurueck) {
        if (this.split.show_sidebar) return this.seitenleiste.child_focus(Gtk.DirectionType.TAB_FORWARD);
        if (this.knopfUnten.get_mapped()) return this.knopfUnten.grab_focus();
        // Sonst hinter das Regal: kurz nicht fokussierbar, dann geht GTK zum nächsten Widget danach.
        this.regal.can_focus = false;
        try { this.win.child_focus(Gtk.DirectionType.TAB_FORWARD); } finally { this.regal.can_focus = true; }
        return true;
      }
      for (const w of [this.regalSuche, this.zutunZeile, this.knopfOben, this.listeKnopf]) if (w.get_mapped() && w.grab_focus()) return true;
      return false;
    });
    this.regal.add_controller(regalTab);
    this.regal.set_filter_func((kind) => this.sichtbar(kind));
    this.regal.set_sort_func((a, b) => (this.sortierung === 'name' ? a._name.localeCompare(b._name, 'de', { numeric: true }) : this.sortierung === 'neu' ? b._neu - a._neu : 0) || a._nr - b._nr);
    // „Nichts gefunden“ gleich unter dem Suchfeld, nicht am Fensterrand (Audit 0.4.9, Layout N3).
    inhalt.append(this.regalLeer);
    this.regalInhalt = inhalt;
    inhalt.append(this.regal);
    // Dateien aufs Regal ziehen öffnet „Titel hinzufügen“ mit ihnen (wie 0.7.4).
    const dt = Gtk.DropTarget.new(Gdk.FileList.$gtype, Gdk.DragAction.COPY);
    dt.connect('drop', (_t, v: any) => { if (card.value?.status !== 'ready' || card.value?.gemerkt) return false; hinzufuegen(this, undefined, v.get_files().map(pfadVon).filter(Boolean)); return true; });
    const haupt = new Adw.ToolbarView();
    haupt.add_controller(dt);
    // Bänder über Regal und Leiste: schmal liegt die Leiste über dem Regal und verdeckte sonst Text und Knopf.
    const baender = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
    const baenderNeu = () => { baender.visible = this.regalStack.visible_child_name === 'regal'; };
    this.regalStack.connect('notify::visible-child-name', baenderNeu); baenderNeu();
    // Nicht lesbar: „Neu einlesen“ allein half nie (Audit R2 Titel 2). Der Knopf bietet beides an: neu einlesen oder neu anlegen.
    this.lesBanner = new Adw.Banner({ revealed: false, use_markup: false, button_label: 'Reparieren …' });
    this.lesBanner.connect('button-clicked', () => void this.lesbarMachen());
    baender.append(this.lesBanner);
    this.gemerktBanner = new Adw.Banner({ revealed: false, use_markup: false, button_label: 'Schließen' });
    this.gemerktBanner.connect('button-clicked', () => closeMemory());
    baender.append(this.gemerktBanner);
    // Die Arbeitskopie auf dem PC (arbeitskopie.ts): was sie tut, und was auf die Karte wartet.
    const kopieBanner = new Adw.Banner({ revealed: false, use_markup: false });
    kopieBanner.connect('button-clicked', () => kopieKnopf());
    effect(() => { const z = kopieZustand.value; kopieBanner.revealed = !!z; if (z) { kopieBanner.title = z.text; kopieBanner.button_label = z.knopf ?? null; } });
    baender.append(kopieBanner);
    this.ansagenBanner = new Adw.Banner({ title: 'Systemansagen fehlen', button_label: 'Aufspielen …', revealed: false });
    this.ansagenBanner.connect('button-clicked', () => ansagenDialog(this));
    baender.append(this.ansagenBanner);
    this.kopfClamp = new Adw.Clamp({ maximum_size: 1500, tightening_threshold: 1500, child: kopf });
    haupt.add_top_bar(this.kopfClamp);
    haupt.add_top_bar(sucheBar);
    this.regalInhalt = inhalt;
    // Auf großen Schirmen mittig und begrenzt breit (Audit 0.5.4, M2): vier breitere Fächer statt sechs schmaler am linken Rand.
    const regalClamp = (this.regalClamp = new Adw.Clamp({ maximum_size: 1500, tightening_threshold: 1500, child: inhalt }));
    haupt.set_content((this.regalRoll = new Gtk.ScrolledWindow({ vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER, child: regalClamp })));
    this.knopfUnten = new Gtk.Button({ label: 'Titel hinzufügen', css_classes: ['suggested-action', 'pill'], visible: false, margin_start: 18, margin_end: 18, margin_top: 6, margin_bottom: 10, action_name: 'win.hinzufuegen' });
    haupt.add_bottom_bar(this.knopfUnten);
    // Ab zwei gewählten Ordnern: was mit allen zusammen geht.
    this.regalWahl = new Gtk.ActionBar({ revealed: false });
    this.regalWahlText = new Gtk.Label({ xalign: 0, ellipsize: 3, css_classes: ['heading'] });
    const wahlAb = new Gtk.Button({ icon_name: 'window-close-symbolic', tooltip_text: 'Auswahl aufheben', css_classes: ['flat'] });
    wahlAb.connect('clicked', () => this.regalMarke(this.offenesFach));
    // Schrumpfbar: drei Knöpfe wären sonst breiter als das schmalste Fenster, auch solange die Leiste zu ist.
    const wahlDruck = new Gtk.Button({ label: 'Sticker drucken', can_shrink: true });
    wahlDruck.connect('clicked', () => this.stickerFuer(this.regalGewaehlt().map((k) => k._nr)));
    // „Viele Karten“ mit genau diesen Ordnern.
    const wahlKarten = new Gtk.Button({ label: 'Karten beschreiben', can_shrink: true });
    wahlKarten.connect('clicked', () => {
      const nr = this.regalGewaehlt().map((k) => k._nr);
      selectAll(cardItems.value, false);
      for (const it of cardItems.value) if (nr.includes(it.folder)) setSelected(it, true);
      vieleKarten(this);
    });
    const wahlLaut = new Gtk.Button({ label: 'Lautstärke anpassen', can_shrink: true });
    const laut = () => vieleAngleichen(this, this.regalGewaehlt().map((k) => k._nr));
    wahlLaut.connect('clicked', laut);
    const wahlWeg = new Gtk.Button({ label: 'Löschen' });
    const weg = () => void this.loeschen(this.regalGewaehlt().map((k) => this.regalDaten.find((s) => s.number === k._nr)).filter(Boolean));
    wahlWeg.connect('clicked', weg);
    // Schmal passt nicht alles nebeneinander: dann stehen „Lautstärke anpassen“ und „Löschen …“ im Menü.
    const wahlMehr = new Gtk.MenuButton({ icon_name: 'view-more-symbolic', direction: Gtk.ArrowType.UP, tooltip_text: 'Mehr', visible: false });
    const mehr = new Gio.Menu(); mehr.append('Lautstärke anpassen', 'wahl.laut'); mehr.append('Löschen', 'wahl.weg');
    wahlMehr.set_menu_model(mehr);
    const wahlAkt = new Gio.SimpleActionGroup();
    const wahlTun = (name: string, tun: () => void) => { const ac = new Gio.SimpleAction({ name }); ac.connect('activate', () => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { tun(); return GLib.SOURCE_REMOVE; })); wahlAkt.add_action(ac); return ac; };
    const lautMenue = wahlTun('laut', laut); wahlTun('weg', weg);
    this.regalWahl.insert_action_group('wahl', wahlAkt);
    // Eine Reihe statt pack_start/pack_end: schmal lagen Text und Knöpfe sonst übereinander.
    this.regalWahlText.hexpand = true;
    const wahlReihe = new Gtk.Box({ spacing: 6, hexpand: true });
    for (const w of [wahlAb, this.regalWahlText, wahlDruck, wahlKarten, wahlLaut, wahlWeg, wahlMehr]) wahlReihe.append(w);
    this.regalWahl.pack_start(wahlReihe);
    // Wie breit alles nebeneinander ist; die Breite des Regals ändert sich mit Fenster und Ordner-Leiste.
    const roll = this.regalRoll.hadjustment;
    this.regalWahlLage = () => {
      const da = !card.peek()?.gemerkt && !this.gemerkt;
      const breit = [wahlAb, this.regalWahlText, wahlDruck, wahlKarten, wahlLaut, wahlWeg].reduce((n, w) => n + w.measure(Gtk.Orientation.HORIZONTAL, -1)[1] + 6, 24);
      const passt = roll.page_size >= breit;
      lautMenue.enabled = da && canChangeCard();
      wahlLaut.visible = lautMenue.enabled && passt; wahlWeg.visible = da && passt; wahlMehr.visible = da && !passt;
    };
    roll.connect('notify::page-size', () => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (this.regalWahl.revealed) this.regalWahlLage(); return GLib.SOURCE_REMOVE; }));
    haupt.add_bottom_bar(this.regalWahl);
    this.regalStack.add_named(haupt, 'regal');

    const leerKarte = (this.leerKarte = new Adw.StatusPage({ icon_name: 'folder-music-symbolic', description: 'Noch nichts drauf' }));
    const lb = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER });
    lb.append(new Gtk.Button({ label: 'Titel hinzufügen', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.CENTER, action_name: 'win.hinzufuegen' }));
    // Ohne Ordner gibt es das Menü der Box nicht: hier geht es auch, wenn die Meldung mit „Rückgängig“ schon weg ist.
    lb.append((this.leerZurueck = new Gtk.Button({ label: 'Gelöschtes zurückholen …', visible: false, css_classes: ['flat'], halign: Gtk.Align.CENTER, action_name: 'win.zurueckholen' })));
    lb.append(new Gtk.Button({ label: 'Sicherung zurückspielen …', css_classes: ['flat'], halign: Gtk.Align.CENTER, action_name: 'win.zurueckspielen' }));
    leerKarte.set_child(lb);
    this.regalStack.add_named(leerKarte, 'leerKarte');
    this.regalStack.add_named(this.baueEinrichten(), 'einrichten');

    this.split.set_content(this.regalStack);
    // Nicht gleich hoch: sonst misst GTK die verdeckte Liste „Noch zu tun“ jedes Mal mit.
    this.seitenleiste = new Gtk.Stack({ transition_type: Gtk.StackTransitionType.CROSSFADE, hhomogeneous: false, vhomogeneous: false });
    this.zutunSeite = new Adw.PreferencesPage();
    this.zutunGruppe = new Adw.PreferencesGroup();
    this.zutunSeite.add(this.zutunGruppe);
    // Kopf mit X wie beim geöffneten Ordner (Audit R1 Eltern 13).
    const zutunTv = new Adw.ToolbarView({ content: this.zutunSeite });
    const zutunKopf = new Adw.HeaderBar({ show_end_title_buttons: false, show_start_title_buttons: false, css_classes: ['flat'], title_widget: new Adw.WindowTitle({ title: 'Noch zu tun' }) });
    const zutunZu = new Gtk.Button({ icon_name: 'window-close-symbolic', tooltip_text: 'Schließen', css_classes: ['flat'] });
    zutunZu.connect('clicked', () => { this.leisteAuf(false); this.zutunZeile.grab_focus(); });
    zutunKopf.pack_end(zutunZu);
    zutunTv.add_top_bar(zutunKopf);
    this.seitenleiste.add_named(zutunTv, 'zutun');
    // Mehrere Ordner gewählt: kein einzelner Ordner daneben; was mit ihnen geht, steht unten in der Leiste.
    this.mehrereSeite = new Adw.StatusPage({ icon_name: 'edit-select-all-symbolic', css_classes: ['compact'] });
    this.seitenleiste.add_named(this.mehrereSeite, 'mehrere');
    this.split.set_sidebar(this.seitenleiste);
    const leisteEsc = new Gtk.EventControllerKey();
    leisteEsc.connect('key-pressed', (_c, key) => key === Gdk.KEY_Escape && this.leisteZu());
    this.seitenleiste.add_controller(leisteEsc);
    // Schmal liegt die Leiste über dem Regal: ein Klick auf eine andere Kachel öffnet gleich deren Ordner, statt nur die Leiste zu schließen.
    const daneben = new Gtk.GestureClick({ button: Gdk.BUTTON_PRIMARY, propagation_phase: Gtk.PropagationPhase.CAPTURE });
    daneben.connect('pressed', (g, _n, x, y) => {
      if (!this.engSplit || !this.split.show_sidebar || !this.offenesFach || this.seitenleiste.get_visible_child_name() !== 'fach') return;
      const drin = (w) => { const [ok, r] = w.compute_bounds(this.split); return ok && x >= r.get_x() && x < r.get_x() + r.get_width() && y >= r.get_y() && y < r.get_y() + r.get_height(); };
      if (drin(this.seitenleiste) || !drin(this.regalRoll)) return;
      const kind = this.regalKinder().find(drin);
      if (!kind || kind._nr === this.offenesFach) return;
      g.set_state(Gtk.EventSequenceState.CLAIMED);
      this._regalAnker = kind._nr;
      this.zeigeFach(kind._nr, true);
    });
    this.split.add_controller(daneben);
    // Ein Klick daneben schließt sie auch (Adwaita): der Zeiger blieb sonst in der unsichtbaren Leiste, und Enter oder Entf wirkten dort.
    this.split.connect('notify::show-sidebar', () => {
      // Vorgemerktes im Ordner: gleich fragen; sonst verschwände es mit der Leiste und die Frage käme erst irgendwann später.
      if (!this.split.show_sidebar && this.engSplit && !this._leisteSelbst) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        if (!this.split.show_sidebar && this.offenesFach && this.seitenleiste.get_child_by_name('fach')?._verlassen?.(() => this.fachZu())) this.leisteAuf(true);
        return GLib.SOURCE_REMOVE;
      });
      if (this.split.show_sidebar || !this.win.get_focus()?.is_ancestor(this.seitenleiste)) return;
      const kind = this.regalKinder().find((k) => k._nr === this.offenesFach);
      if (kind) kind.grab_focus(); else this.win.set_focus(null);
    });
    this.leisteAuf(false);
    this.split.collapsed = true;
    const seite = new Adw.ToolbarView({ content: this.split });
    seite.add_top_bar(baender);
    return seite;
  }

  /** Leere oder fremde SD-Karte einrichten (wie SetupCard in 0.7.4; Audit 0.4.5, B2/B3). */
  baueEinrichten() {
    const seite = (this.einrichtSeite = new Adw.StatusPage({ icon_name: 'media-flash-symbolic', title: 'Leere SD-Karte' }));
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 18 });
    const clamp = new Adw.Clamp({ maximum_size: 480, child: box });
    const g = new Adw.PreferencesGroup();
    this.einrichtName = new Adw.EntryRow({ title: 'Name der Box' });
    g.add(this.einrichtName);
    this.einrichtAnsagen = new Adw.SwitchRow({ title: 'Systemansagen aufspielen', subtitle: 'Etwa 20 MB aus dem Netz', active: true });
    g.add(this.einrichtAnsagen);
    box.append(g);
    this.einrichtKnopf = new Gtk.Button({ label: 'Einrichten', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.CENTER });
    box.append(this.einrichtKnopf);
    this.einrichtBalken = new Gtk.ProgressBar({ visible: false, show_text: true });
    box.append(this.einrichtBalken);
    const unten = new Gtk.Box({ spacing: 6, halign: Gtk.Align.CENTER });
    unten.append(new Gtk.Button({ label: 'Sicherung zurückspielen …', css_classes: ['flat'], action_name: 'win.zurueckspielen' }));
    unten.append(new Gtk.Button({ label: 'Andere SD-Karte …', css_classes: ['flat'], action_name: 'win.oeffnen' }));
    box.append(unten);
    seite.set_child(clamp);
    this.einrichtName.connect('entry-activated', () => this.einrichtKnopf.activate());
    this.einrichtKnopf.connect('clicked', async () => {
      const c = card.value;
      if (!c || c.status !== 'ready') return;
      const mitAnsagen = this.einrichtAnsagen.active && profile.value !== 'classic21' && canChangeCard();
      this.einrichtKnopf.sensitive = false;
      const key = openCardKey();
      try {
        await updateCatalog((k) => { k.name = this.einrichtName.text.trim() || 'Meine TonUINO-Box'; k.profile = settings.value.profile; }, { key });
        if (mitAnsagen) {
          this.einrichtBalken.visible = true;
          await ansagenInstallieren(this, false, (p) => {
            if (p.kind === 'download') { this.einrichtBalken.text = p.total ? `Ansagen laden: ${formatBytes(p.received)} von ${formatBytes(p.total)}` : 'Ansagen laden …'; this.einrichtBalken.fraction = p.total ? p.received / p.total : 0; }
            else { this.einrichtBalken.text = `Ansagen aufspielen: ${p.done} von ${p.total}`; this.einrichtBalken.fraction = p.total ? p.done / p.total : 0; }
          }, key);
        }
        else await rescan(key);
      } catch (e) {
        this.meldung(`Einrichten ging nicht: ${fehlerText(e)}`);
      } finally {
        this.einrichtKnopf.sensitive = true;
        this.einrichtBalken.visible = false;
      }
    });
    return seite;
  }

  /** Fasst die Einrichten-Seite an die Karte an: leer oder fremde Dateien. */
  einrichtenZeigen(c: CardState) {
    const fremd = c.scan?.kind === 'foreign';
    this.einrichtSeite.title = fremd ? 'Andere Dateien auf der SD-Karte' : 'Leere SD-Karte';
    this.einrichtSeite.description = fremd ? 'Keine TonUINO-Ordner. Besser eine leere SD-Karte nehmen.' : '';
    this.einrichtKnopf.label = fremd ? 'Trotzdem einrichten' : 'Einrichten';
    if (this._einrichtFuer !== c.volume.id) { this._einrichtFuer = c.volume.id; this.einrichtName.text = c.catalog?.name || 'Meine TonUINO-Box'; }
    const classic = profile.value === 'classic21';
    this.einrichtAnsagen.visible = !classic && canChangeCard();
  }

  // ---------- Ein Fach ----------
  _albumPop: Gtk.PopoverMenu | null = null;
  albumPop() {
    const m = new Gio.Menu();
    const t1 = new Gio.Menu(); t1.append('Abspielen', 'album.abspielen'); m.append_section(null, t1);
    const t2 = new Gio.Menu(); t2.append('Name ändern', 'album.name'); t2.append('Interpret ändern', 'album.interpret'); t2.append('Cover ändern …', 'album.cover'); t2.append('Infos neu suchen …', 'album.infosneu'); m.append_section(null, t2);
    const t3 = new Gio.Menu(); t3.append('Karte einrichten', 'album.karte'); t3.append('Sticker drucken', 'album.sticker'); m.append_section(null, t3);
    const t4 = new Gio.Menu(); t4.append('Löschen', 'album.loeschen'); m.append_section(null, t4);
    const p = Gtk.PopoverMenu.new_from_model(m);
    p.has_arrow = false;
    p.set_parent(this.regalInhalt);
    return p;
  }

  /** Rechtsklick-Menü auf einer Album-Kachel: öffnet die Leiste und bietet, was dort geht. */
  albumMenue(kind, nr: number, x: number, y: number) {
    if (GLib.getenv('TONUINO_DEBUG')) printerr(`TEST: albumMenue ${nr}`);
    const fach = () => this.seitenleiste.get_child_by_name('fach');
    const feld = (titel: string) => this.fachFeld(titel);
    const g = new Gio.SimpleActionGroup();
    // Steckt inzwischen eine andere SD-Karte, meint die Nummer dort einen anderen Ordner.
    const key = openCardKey();
    const hier = (tun: () => void) => () => { const grund = key ? grundFuer(key) : null; if (grund) this.meldung(grund, { fehler: true }); else tun(); };
    // Erst beim Wählen geht die Leiste des Ordners auf (sonst bricht das Regal um und das Menü verliert seinen Platz).
    const a = (name: string, tun: () => void, leiste = true) => { const ac = new Gio.SimpleAction({ name }); ac.connect('activate', () => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { hier(() => { if (leiste) this.imFach(nr, hier(tun)); else tun(); })(); return false; })); g.add_action(ac); };
    a('abspielen', () => this.spieleAlbum(nr), false);
    a('name', () => feld('Name'));
    a('interpret', () => feld('Interpret oder Autor'));
    a('cover', () => fach()?.activate_action('fach.cover', null));
    a('infosneu', () => fach()?.activate_action('fach.infosneu', null));
    a('karte', () => this.win.activate_action('karte', null));
    a('sticker', () => fach()?.activate_action('fach.stickerdruck', null));
    a('loeschen', () => { const s = this.regalDaten.find((x) => x.number === nr); if (s) void this.loeschen(s); }, false);
    // Ein Menü für alle Kacheln, am Regal: Hinge es in der Kachel, stürzte GTK ab, wenn sie bei offenem Menü neu gebaut wird
    // (Kartenwechsel, neues Cover); siehe fach.ts, `pops`.
    const pop = (this._albumPop ??= this.albumPop());
    pop.insert_action_group('album', g);
    const [ok, px, py] = kind.translate_coordinates(this.regalInhalt, x, y);
    const r = new Gdk.Rectangle(); r.x = Math.round(ok ? px : x); r.y = Math.round(ok ? py : y); r.width = 1; r.height = 1;
    pop.set_pointing_to(r);
    pop.popup();
  }

  /**
   * Führt `tun` aus, sobald der Ordner `nr` offen ist. Steht im offenen Ordner noch Ungespeichertes, kommt erst die Frage danach:
   * bei „Abbrechen“ passiert nichts, sonst träfe es den falschen Ordner (Prüfung 22.12. R3).
   */
  imFach(nr: number, tun: () => void) {
    const danach = () => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (this.offenesFach === nr) tun(); return GLib.SOURCE_REMOVE; });
    if (this.offenesFach === nr) danach(); else this.zeigeFach(nr, false, danach);
  }

  /** Öffnet den Ordner und markiert den Titel darin, von einer anderen Seite aus. */
  zeigeTitel(nr: number, datei: string) {
    this.nav.pop_to_tag('start');
    this.stack.set_visible_child_name('box');
    this.zeigeFach(nr, false, () => this.seitenleiste.get_child_by_name('fach')?._auswahlAuf?.({ gewaehlt: new Set([datei]), fokus: datei }));
  }

  /** `danach`: läuft, wenn der Ordner wirklich offen ist, auch erst nach der Frage nach Ungespeichertem. */
  zeigeFach(nr: number, fokus = false, danach?: () => void) {
    const s = this.regalDaten.find((x) => x.number === nr);
    if (!s || !card.value) return;
    const alt = this.seitenleiste.get_child_by_name('fach');
    // Ungespeicherte Reihenfolge: erst fragen, dann wechseln (Audit 0.4.8, F7).
    if (alt && this.offenesFach !== nr && alt._verlassen?.(() => this.zeigeFach(nr, fokus, danach))) return;
    // Dasselbe Fach neu: dort weiterlesen, wo man war (Audit 0.4.5, A3).
    const rollen = alt && this.offenesFach === nr ? alt._rollen?.() : 0;
    const auswahl = alt && this.offenesFach === nr ? alt._auswahl?.() : null;
    this.offenesFach = nr;
    if (alt) { wegRaeumen(alt); this.seitenleiste.remove(alt); }
    const seite = fachSeite(this, s, card.value);
    seite._schluessel = this.fachSchluessel(nr);
    if (rollen) seite._rollenAuf?.(rollen);
    this.seitenleiste.add_named(seite, 'fach');
    this.seitenleiste.set_visible_child_name('fach');
    if (auswahl) seite._auswahlAuf?.(auswahl);
    this.leisteAuf(true);
    this.regalMarke(nr);
    // Die Leiste macht das Regal schmaler, es bricht neu um: die gewählte Kachel im Bild halten (Audit R2 Titel 10).
    if (!alt && !this.engSplit) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 450, () => { this.kachelZeigen(nr); return false; });
    // Geöffnet per Klick, Enter oder „Noch zu tun“: Fokus in die Leiste, auf „Karte einrichten“ (Audit R1 K3).
    if (fokus) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      const finde = (w) => { for (let k = w?.get_first_child(); k; k = k.get_next_sibling()) { if (k instanceof Gtk.Button && k.action_name === 'win.karte' && k.get_mapped()) return k; const t = finde(k); if (t) return t; } return null; };
      if (this.seitenleiste.get_child_by_name('fach') === seite && !finde(seite)?.grab_focus()) seite.child_focus(Gtk.DirectionType.TAB_FORWARD);
      return false;
    });
    danach?.();
  }

  engSplit = false;
  /** „3 Ordner gewählt“ statt des einzelnen Ordners. */
  mehrereSeite: Adw.StatusPage;
  _karteId: string | undefined;
  /** Box, deren Ordner-Leiste mit der Karte zuging. */
  _leisteFuer: string | null | undefined = null;
  fuerTonuino: Gtk.Label[] = [];
  _leisteUhr = 0;
  /** Die App selbst macht die Leiste auf oder zu, nicht ein Klick daneben oder Esc. */
  _leisteSelbst = false;
  _leisteZugabe = 0;
  /**
   * Leiste ein- oder ausblenden, weich (Frank 14.11.: „sehr ruppig“). Breit gleitet sie erst über das Regal und wird dann
   * daneben festgemacht: so bricht das Regal einmal um statt in jedem Bild der Bewegung. Zu: erst lösen, dann hinausgleiten.
   */
  leisteAuf(an: boolean) {
    const s = this.split;
    if (this._leisteUhr) { GLib.source_remove(this._leisteUhr); this._leisteUhr = 0; }
    if (this.engSplit) { s.remove_css_class('leiste-gleitet'); this._leisteSelbst = true; s.show_sidebar = an; this._leisteSelbst = false; return; }
    s.add_css_class('leiste-gleitet');
    if (!an) {
      if (!s.show_sidebar) { s.collapsed = true; return; }
      // Erst lösen, ein Bild später hinausgleiten: beides zugleich übersprang die Bewegung.
      s.collapsed = true;
      this._leisteUhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 20, () => { this._leisteUhr = 0; s.show_sidebar = false; return GLib.SOURCE_REMOVE; });
      return;
    }
    if (s.show_sidebar && !s.collapsed) return;
    s.collapsed = true; s.show_sidebar = true;
    // Darüber gleitend ist die Leiste so breit wie danach festgemacht, sonst springt sie am Ende um ein paar Punkte.
    const breit = Math.min(LEISTE_MAX, Math.max(320, Math.round(s.get_width() * s.sidebar_width_fraction))) + this._leisteZugabe;
    s.max_sidebar_width = breit;
    if (GLib.getenv('TONUINO_DEBUG')) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => { printerr(`DBG leiste gleitet ${this.seitenleiste.get_width()}`); return GLib.SOURCE_REMOVE; });
    this._leisteUhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 320, () => {
      this._leisteUhr = 0;
      s.max_sidebar_width = LEISTE_MAX;
      if (!this.engSplit && s.show_sidebar) {
        s.collapsed = false;
        // Wie breit sie festgemacht wirklich ist (Ränder), fürs nächste Mal merken.
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => { const w = this.seitenleiste.get_width(); if (w > 0 && !s.collapsed) this._leisteZugabe = w - Math.min(LEISTE_MAX, Math.max(320, Math.round(s.get_width() * s.sidebar_width_fraction))); if (GLib.getenv('TONUINO_DEBUG')) printerr(`DBG leiste fest ${w} zugabe ${this._leisteZugabe}`); return GLib.SOURCE_REMOVE; });
      }
      return GLib.SOURCE_REMOVE;
    });
  }
  /** Nach einem Wechsel zwischen schmal und breit: wie zuvor beim Umschalten von „collapsed“. */
  leisteLage() {
    const s = this.split;
    if (this._leisteUhr) { GLib.source_remove(this._leisteUhr); this._leisteUhr = 0; }
    s.max_sidebar_width = this.engSplit ? 400 : LEISTE_MAX; // schmal liegt sie über dem Regal: nicht zu viel davon verdecken
    if (this.engSplit) { s.remove_css_class('leiste-gleitet'); s.collapsed = true; if (this.seitenleiste.get_visible_child_name() === 'zutun') s.show_sidebar = false; return; }
    if (this.offenesFach && card.value?.status === 'ready') s.show_sidebar = true;
    s.collapsed = !s.show_sidebar;
  }

  /** Die sichtbaren Kacheln (ohne die von der Suche ausgeblendeten). */
  regalKinder(): any[] { const l = []; for (let i = 0, k; (k = this.regal.get_child_at_index(i)); i++) if (k.get_child_visible()) l.push(k); return l; }
  regalGewaehlt(): any[] { return this.regal.get_selected_children().filter((k) => k.get_child_visible()).sort((a, b) => a.get_index() - b.get_index()); }
  /** Genau diese Kacheln markieren: der offene Ordner, mehrere gewählte oder keine. */
  regalMarke(nrn: number | number[] | null) {
    const soll = new Set(Array.isArray(nrn) ? nrn : nrn ? [nrn] : []);
    for (let i = 0, k; (k = this.regal.get_child_at_index(i)); i++) if (soll.has(k._nr) !== k.is_selected()) { if (soll.has(k._nr)) this.regal.select_child(k); else this.regal.unselect_child(k); }
  }
  regalWahlZeigen() {
    const n = this.regalGewaehlt().length;
    this.regalWahl.revealed = n > 1;
    // Mit Vorgemerktem bleibt der Ordner stehen: es soll nicht unsichtbar werden.
    const zeigt = this.seitenleiste.get_visible_child_name(), fach = this.seitenleiste.get_child_by_name('fach');
    if (n > 1) this.mehrereSeite.title = `${n} Ordner gewählt`;
    if (n > 1 && zeigt === 'fach' && !fach?._haengt?.()) this.seitenleiste.set_visible_child_name('mehrere');
    else if (n < 2 && zeigt === 'mehrere') {
      this.seitenleiste.set_visible_child_name(fach ? 'fach' : 'zutun');
      // Übrig ist ein anderer Ordner als der, der vorher offen war: dann den zeigen.
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { const g = this.regalGewaehlt(); if (g.length === 1 && this.offenesFach && g[0]._nr !== this.offenesFach) this.zeigeFach(g[0]._nr); return GLib.SOURCE_REMOVE; });
    }
    // Steht es schon groß in der Leiste, nicht noch einmal unten.
    if (n > 1) { this.regalWahlText.label = this.split.show_sidebar && this.seitenleiste.get_visible_child_name() === 'mehrere' ? '' : `${n} Ordner gewählt`; this.regalWahlLage(); }
  }
  /** Tasten auf dem Regal: Entf löscht den Ordner mit dem Fokus oder die gewählten (einmal je Druck), F2 benennt um, Esc hebt die Auswahl auf und schließt die Leiste. */
  regalTaste(key: number, mods: number) {
    if (mods) return false;
    const gewaehlt = this.regalGewaehlt(), fokus = this.regal.get_focus_child();
    const nr = fokus?._nr ?? this.offenesFach;
    // Erst im Leerlauf: in der Tastenbehandlung keine neuen Promises (GJS 1.80).
    const danach = (f: () => void) => { GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { f(); return GLib.SOURCE_REMOVE; }); return true; };
    if (key === Gdk.KEY_Escape) { if (gewaehlt.length > 1) { this.regalMarke(this.offenesFach); return true; } return this.leisteZu(); }
    if (!card.peek() || this.gemerkt) return false;
    if (key === Gdk.KEY_Delete || key === Gdk.KEY_KP_Delete) {
      const nrn = gewaehlt.length > 1 ? gewaehlt.map((k) => k._nr) : [fokus?._nr];
      const was = nrn.map((n) => this.regalDaten.find((s) => s.number === n)).filter(Boolean);
      return was.length ? danach(() => void this.loeschen(was)) : false;
    }
    if (key === Gdk.KEY_F2 && nr && gewaehlt.length < 2) return danach(() => this.imFach(nr, () => this.fachFeld('Name')));
    return false;
  }
  /** Setzt den Zeiger in ein Feld der Ordner-Leiste („Name“, „Interpret oder Autor“). */
  fachFeld(titel: string) {
    const such = (w) => { for (let k = w?.get_first_child(); k; k = k.get_next_sibling()) { if (k instanceof Adw.EntryRow && k.title === titel) return k; const t = such(k); if (t) return t; } return null; };
    const f = such(this.seitenleiste.get_child_by_name('fach'));
    if (f) { f.grab_focus(); f.select_region?.(0, -1); }
  }

  /** Neue Ordner nach „Titel hinzufügen“: der erste ist zu sehen und hat den Zeiger, ein einzelner ist gewählt. */
  neueZeigen(nrn: number[]) {
    let mal = 0;
    // Das Regal kann noch einlesen; nach 5 Sekunden ist es dafür zu spät.
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
      if (this.dialogOffen()) return GLib.SOURCE_REMOVE;
      const neue = this.regalKinder().filter((k) => nrn.includes(k._nr) && k.get_mapped());
      if (!neue.length) return ++mal < 50 ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE;
      this.kachelZeigen(neue[0]._nr, true);
      if (this.offenesFach) return GLib.SOURCE_REMOVE;
      neue[0].grab_focus();
      this._regalAnker = neue[0]._nr;
      this.regalMarke(nrn.length === 1 ? nrn[0] : null);
      return GLib.SOURCE_REMOVE;
    });
  }

  /** Rollt das Regal so, dass die Kachel `nr` ganz zu sehen ist. */
  kachelZeigen(nr: number, auchZu = false) {
    if ((this.offenesFach !== nr && !auchZu) || !this.regalRoll) return;
    let kind = null;
    for (let i = 0, k; (k = this.regal.get_child_at_index(i)); i++) if (k._nr === nr) { kind = k; break; }
    if (!kind?.get_mapped()) return;
    const [ok, r] = kind.compute_bounds(this.regalInhalt);
    if (!ok) return;
    const a = this.regalRoll.vadjustment, y = r.get_y(), h = r.get_height();
    if (y < a.value) a.value = Math.max(a.lower, y - 12);
    else if (y + h > a.value + a.page_size) a.value = Math.min(a.upper - a.page_size, y + h - a.page_size + 12);
  }

  /** Esc in der Leiste: zu, Fokus zurück auf die Kachel bzw. „noch zu tun“ (Audit R1 K3). */
  leisteZu() {
    if (!this.split.show_sidebar) return false;
    if (this.seitenleiste.get_visible_child_name() !== 'zutun' && this.offenesFach) {
      const nr = this.offenesFach, zurListe = this.ausListe === nr;
      // Aus „Noch zu tun“ geöffnet: wie der Pfeil zurück in die Liste.
      this.fachZu(zurListe);
      if (this.offenesFach || zurListe) return true; // ungespeichert: es wird erst gefragt
      for (let i = 0, k; (k = this.regal.get_child_at_index(i)); i++) if (k._nr === nr) { k.grab_focus(); break; }
      return true;
    }
    this.leisteAuf(false);
    if (this.zutunZeile.visible) this.zutunZeile.grab_focus();
    return true;
  }

  fachSchluessel(nr: number) {
    const c = card.value, n = folderName(nr);
    const e = c?.catalog?.folders[n];
    // Name, Interpret und Art ändert das Fach selbst: dafür nicht neu bauen, sonst sind Zeiger und Eingabe weg (Audit 0.4.5, A3).
    const { title, artist, kind, updatedAt, addedAt, ...rest }: Partial<NonNullable<typeof e>> = e ?? {};
    // Ein frisch angelegter, leerer Eintrag (erster Name) zählt wie keiner.
    const leer = !e || (Object.keys(rest).every((k) => k === 'tracks') && !(rest.tracks?.length));
    // Das Bild selbst zählt, nicht nur ob es eins gibt: neues Cover aus derselben Quelle baut das Fach neu (Audit R2 Cover 2).
    return JSON.stringify([c?.volume?.id, c?.scan?.folders.find((x) => x.number === nr), leer ? null : rest, e?.cover ? bildNr(c?.covers.get(e.cover)) : 0]);
  }

  coverTextur(s) { const c = card.value; const e = s.entry ?? c?.catalog?.folders[folderName(s.number)]; return textur(e?.cover ? c?.covers.get(e.cover) : undefined); }
  festesBild = festesBild;
  titelDazu(nr: number) { hinzufuegen(this, nr); }
  stickerFuer(nr: number | number[]) {
    const items = cardItems.value;
    selectAll(items, false);
    for (const n of [nr].flat()) { const it = items.find((i) => i.folder === n); if (it) setSelected(it, true); }
    this.sticker.zeigeGewaehlte();
    this.stack.set_visible_child_name('sticker');
  }
  /** „Sticker anpassen“ im Fach: gleich den Dialog dazu (Audit 2). */
  stickerAnpassenFuer(nr: number) {
    const it = cardItems.value.find((i) => i.folder === nr && i.key === `f${nr}`) ?? cardItems.value.find((i) => i.folder === nr);
    if (it) this.sticker.anpassen(stickerFromCard(it));
  }
  /** Einen Spieler ordentlich schließen, solange die Hauptschleife läuft. Sonst baut der GC später GStreamer ab,
   *  dabei laufen Rückrufe mitten in der Speicherbereinigung und werden verworfen (Hänger beim Abbrechen, Prüfung 0.4.6). */
  entsorge(m, sofort = false) {
    if (!m) return;
    try { m.playing = false; } catch { /* schon zu */ }
    if (sofort) { try { m.clear(); } catch { /* schon zu */ } return; }
    (this._alteSpieler ??= []).push(m);
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { try { m.clear(); } catch { /* schon zu */ } this._alteSpieler = this._alteSpieler.filter((x) => x !== m); return false; });
  }
  /**
   * Hält nur an, wenn das Laufende betroffen ist (Frank 14.11.: Teilen soll die Musik nebenbei nicht stoppen).
   * Betroffene Titel fallen aus der Folge, weil sich ihre Namen ändern können.
   */
  stoppeWenn(laeuft: (pfad: string) => boolean, folge: (pfad: string) => boolean = laeuft) {
    if (!this.spieler) return;
    if (this.spielerPfad && laeuft(this.spielerPfad)) { this.stoppe(); return; }
    this.spielerFolge = (this.spielerFolge ?? []).filter((x) => !folge(typeof x === 'string' ? x : x.pfad));
  }
  /** Liegt der Pfad im Ordner `nr` der Karte? */
  imOrdner(nr: number) {
    const name = card.value?.scan?.folders.find((x) => x.number === nr)?.name;
    return (p: string) => !!name && GLib.path_get_basename(GLib.path_get_dirname(p)) === name;
  }
  /** Läuft gerade etwas, das nicht auf der Karte liegt (Reinhören beim Hinzufügen)? */
  nichtAufKarte(p: string) { const r = card.value?.volume.root.path; return !r || !p.startsWith(r + '/'); }
  stoppe(sofort = false) { this.spielerFolge = []; if (this.spieler) { this.entsorge(this.spieler, sofort); knopfZeigt(this.spielerKnopf, false); } this.spieler = null; this.spielerPfad = null; this.spielerZeigen(null); }
  /** Was gerade läuft, für die Abspielleiste (Audit 0.4.5, L14): Name aus dem Katalog, sonst der Dateiname. */
  titelZu(pfad: string) {
    const datei = GLib.path_get_basename(pfad), ordner = GLib.path_get_basename(GLib.path_get_dirname(pfad));
    const e = card.value?.catalog?.folders?.[ordner];
    const t = e?.tracks?.find((x) => x.file.toLowerCase() === datei.toLowerCase())?.title;
    return t || datei.replace(/\.[^.]+$/, '');
  }
  spielerZeigen(m) { if (!this.spielerLeiste) return; this.spielerSteuer.media_stream = m; this.spielerLeiste.reveal_child = !!m; }

  /** Dieser Ordner wurde aus „Noch zu tun“ geöffnet: von ihm geht es dorthin zurück. */
  ausListe: number | null = null;
  /** `zurListe`: nicht zumachen, sondern zurück zu „Noch zu tun“. */
  fachZu(zurListe = false) {
    const offen = this.seitenleiste.get_child_by_name('fach');
    if (offen?._verlassen?.(() => this.fachZu(zurListe))) return;
    this.offenesFach = this.ausListe = null;
    const alt = this.seitenleiste.get_child_by_name('fach');
    if (alt) { wegRaeumen(alt); this.seitenleiste.remove(alt); }
    this.zutunFuellen();
    this.seitenleiste.set_visible_child_name('zutun');
    this.regalMarke(null);
    if (zurListe) this.zutunSeite.child_focus(Gtk.DirectionType.TAB_FORWARD); else this.leisteAuf(false);
  }

  /** Spielt alle Titel eines Ordners der Reihe nach, wie die Box. */
  spieleAlbum(nr: number) {
    const c = card.value, fo = c?.scan?.folders.find((x) => x.number === nr);
    if (!c?.volume.root.path || !fo?.tracks.length) return;
    const pfade = fo.tracks.map((t) => GLib.build_filenamev([c.volume.root.path, fo.name, t.name]));
    if (this.spieler) this.stoppe();
    this.spiele(pfade[0], new Gtk.Button());
    this.spielerFolge = pfade.slice(1);
  }

  spiele(pfad: string, knopf: Gtk.Button, ab = 0) {
    this.spielerFolge = [];
    const gleich = this.spieler && this.spielerPfad === pfad;
    if (this.spieler) { this.entsorge(this.spieler); knopfZeigt(this.spielerKnopf, false); }
    this.spieler = null; this.spielerPfad = null;
    if (gleich) { this.spielerZeigen(null); return; }
    const m = Gtk.MediaFile.new_for_filename(pfad);
    if (GLib.getenv('TONUINO_SPIEL_TEST')) printerr(`TEST: spielt ${pfad}`);
    // Ohne eigenen Knopf (Doppelklick, nächster Titel): der Knopf in der offenen Titelliste zeigt, was läuft (Frank 14.11.).
    if (!knopf.get_parent()) knopf = this.knopfFuer?.(pfad) ?? knopf;
    this.spieler = m; this.spielerPfad = pfad; this.spielerKnopf = knopf;
    knopfZeigt(knopf, true);
    m.connect('notify::ended', () => {
      if (!m.ended || this.spieler !== m) return;
      const folge = this.spielerFolge ?? [];
      knopfZeigt(knopf, false); this.entsorge(m); this.spieler = null; this.spielerPfad = null;
      // Album: der nächste Titel schließt an, die Leiste bleibt offen.
      if (folge.length) { const n = folge[0]; if (typeof n === 'string') this.spiele(n, new Gtk.Button()); else this.spiele(n.pfad, n.knopf ?? new Gtk.Button()); this.spielerFolge = folge.slice(1); }
      else this.spielerZeigen(null);
    });
    // Pause über die Leiste: der Knopf in der Liste zeigt es mit.
    m.connect('notify::playing', () => { if (this.spieler === m) knopfZeigt(knopf, m.playing); });
    // Ohne GStreamer-Modul von GTK (Linux Mint installiert empfohlene Pakete nicht mit) passiert sonst gar nichts.
    const fehlt = () => {
      if (!m.error || this.spieler !== m) return false;
      knopfZeigt(knopf, false); this.entsorge(m); this.spieler = null; this.spielerPfad = null; this.spielerZeigen(null);
      const ohneModul = GObject.type_name((m.constructor as typeof Gtk.MediaFile).$gtype) === 'GtkNoMediaFile';
      const plugin = /plug-?in|codec|decoder/i.test(m.error.message);
      this.meldung(ohneModul ? 'Abspielen geht nicht: Das Paket libgtk-4-media-gstreamer fehlt' : plugin ? 'Abspielen geht nicht: Das Paket gstreamer1.0-plugins-good fehlt' : fehlerRegel(m.error.message) ?? `Abspielen geht nicht: ${m.error.message}`, { fehler: true });
      return true;
    };
    m.connect('notify::error', fehlt);
    if (fehlt()) return;
    this.spielerTitel.label = this.titelZu(pfad);
    this.spielerZeigen(m);
    if (ab > 0) { const h = m.connect('notify::prepared', () => { if (m.prepared) { m.disconnect(h); m.seek(Math.round(ab * 1e6)); } }); }
    m.play();
  }

  frage(titel: string, text: string, ja: string, art: Adw.ResponseAppearance, extra?: Gtk.Widget, felder: any[] = [], ohneKarte = false): Promise<boolean> {
    const d = new Adw.AlertDialog({ heading: titel, body: text });
    if (!ohneKarte) zurKarte(this, d); // Karte weg oder gewechselt: Die Frage geht mit „Abbrechen“ zu
    if (extra) d.set_extra_child(extra);
    // Enter in einem Feld speichert; der Zeiger steht im ersten Feld, am Ende (Audit 0.4.5, A7).
    for (const e of felder) e.connect('entry-activated', () => { d.emit('response', 'ja'); d.force_close(); });
    if (felder[0]) { d.focus_widget = felder[0]; GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { felder[0].grab_focus(); felder[0].select_region(-1, -1); felder[0].set_position(-1); return false; }); }
    d.add_response('nein', 'Abbrechen'); d.add_response('ja', ja);
    d.set_response_appearance('ja', art);
    // Entf und dann aus Versehen Enter soll nichts endgültig löschen.
    d.set_default_response(art === Adw.ResponseAppearance.DESTRUCTIVE ? 'nein' : 'ja'); d.set_close_response('nein');
    return new Promise((ok) => { d.connect('response', (_d, r) => ok(r === 'ja')); d.present(this.win); });
  }

  async nameAendern(s: ShelfItem) {
    const key = openCardKey();
    const g = new Adw.PreferencesGroup();
    const titel = new Adw.EntryRow({ title: 'Name', text: s.entry?.title ?? s.title });
    const wer = new Adw.EntryRow({ title: 'Von (Interpret, Autor)', text: s.entry?.artist ?? '' });
    g.add(titel); g.add(wer);
    if (!(await this.frage('Name ändern', '', 'Speichern', Adw.ResponseAppearance.SUGGESTED, g, [titel, wer])) || !titel.text.trim()) return;
    await this.schreibe(() => updateCatalog((c) => {
      const f = c.folders[s.name] ?? (c.folders[s.name] = { title: titel.text.trim(), tracks: [], addedAt: Date.now(), updatedAt: Date.now() });
      f.title = titel.text.trim();
      f.artist = wer.text.trim() || undefined;
      f.updatedAt = Date.now();
    }, { key }));
  }

  /** Wie FolderPage.tsx › DeleteFolder in 0.7.4. */
  async loeschen(was: ShelfItem | ShelfItem[]) {
    if (this.wartet()) return;
    if (Array.isArray(was) && was.length > 1) return this.ordnerWeg(was);
    let s = [was].flat()[0];
    // Die Leiste hält den Ordner von ihrem Aufbau; nach einer Namensänderung fragte die Rückfrage nach dem alten Namen (Klicktest 17.11.).
    s = this.regalDaten?.find((x) => x.number === s.number) ?? s;
    return this.ordnerWeg([s]);
  }

  /** Ordner, die gerade gelöscht werden: „Laufwerk/Nummer“. */
  loeschend = new Set<string>();
  /**
   * Nimmt Ordner sofort aus Regal und Leiste, nicht erst nach dem nächsten Einlesen: das Löschen dauert einige Sekunden, und solange
   * stand der Ordner noch bedienbar da (Prüfung 22.12. B3). Oben in der Kopfleiste steht, was läuft. Zurück kommt, was danach zu
   * tun ist: ist das Löschen fehlgeschlagen, steht der Ordner wieder da.
   */
  ausRegal(c: CardState, nrn: number[], was: string, anhalten: () => void): { hinten: Aufgabe; zeigeWieder: () => void } {
    const weg = nrn.map((n) => `${c?.volume.id}/${n}`), kinder = this.regalKinder().map((k) => k._nr);
    const stelle = Math.max(0, kinder.findIndex((n) => nrn.includes(n))), bleibt = kinder.filter((n) => !nrn.includes(n));
    for (const w of weg) this.loeschend.add(w);
    if (nrn.includes(this.offenesFach)) { this.seitenleiste.get_child_by_name('fach')?._wegwerfen?.(); this.fachZu(this.ausListe === this.offenesFach); }
    // Der Zeiger stand auf dem gelöschten Ordner: weiter mit dem, der nachrückt. Schon vorher: Fällt er mit der Kachel weg, wählt
    // das Regal den ersten Ordner und springt nach oben.
    const nachbar = this.regalKinder().find((k) => k._nr === bleibt[Math.min(stelle, bleibt.length - 1)]);
    const imRegal = () => { const fo = this.win.get_focus(); return !fo || fo.is_ancestor(this.regal); };
    const weiter = () => { if (imRegal() && !this.dialogOffen() && nachbar?.get_mapped()) nachbar.grab_focus(); this.regalMarke(this.offenesFach); };
    weiter();
    if (card.peek()) this.zeige(card.peek());
    // Schließt die Rückfrage noch, bekommt der Nachbar den Fokus erst danach.
    const danach = () => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { weiter(); return GLib.SOURCE_REMOVE; });
    const frage = this.win.get_visible_dialog();
    if (frage) frage.connect('closed', danach); else danach();
    const hinten = aufgabe(was, { anhalten });
    return { hinten, zeigeWieder: () => { hinten.fertig(); for (const w of weg) this.loeschend.delete(w); if (card.peek()) this.zeige(card.peek()); } };
  }

  /** Löscht die Ordner mit geprüfter Kopie auf dem Computer (papierkorb.ts); die Meldung danach hat „Rückgängig“. */
  async ordnerWeg(was: ShelfItem[]) {
    const c = card.value, nrn = was.map((s) => s.number);
    // Zweimal Entf, bevor der Ordner aus dem Regal ist, löscht nur einmal.
    if (!c || this._gleichWeg || nrn.some((n) => this.loeschend.has(`${c.volume.id}/${n}`))) return;
    this._gleichWeg = true;
    await ordnerLoeschen(this, was, (anhalten) => {
      this._gleichWeg = false;
      for (const s of was) this.stoppeWenn(this.imOrdner(s.number));
      return this.ausRegal(c, nrn, was.length === 1 ? `„${was[0].title}“ wird gelöscht` : `${was.length} Ordner werden gelöscht`, anhalten);
    }).finally(() => { this._gleichWeg = false; });
    this.regalMarke(this.offenesFach);
  }

  /** „Gelöschtes zurückholen …“ steht im Menü der Box und auf der leeren Seite, solange es etwas gibt. */
  geloeschtesZeigen(da: boolean) {
    this.leerZurueck.visible = da;
    const m = this.boxMenueOben;
    while (m.get_n_items() > 2) m.remove(2);
    if (da) m.append('Gelöschtes zurückholen …', 'win.zurueckholen');
  }

  async boxUmbenennen() {
    const c = card.value;
    if (!c?.catalog) return;
    const key = openCardKey();
    // Zeiger im Feld, Enter speichert, breit genug für lange Namen (Audit 0.4.5, A7).
    const t = await textDialog(this, { titel: 'Box umbenennen', feld: 'Name der Box', text: c.catalog.name, knopf: 'Speichern' });
    if (t) await this.schreibe(() => updateCatalog((k) => { k.name = t; }, { key }));
  }

  /** Namen oder Cover auf der SD-Karte nicht lesbar: neu einlesen, oder die Datei beiseitelegen und neu anlegen (Audit R2 Titel 2).
   *  Die kaputte Datei wird nicht gelöscht, sie bleibt umbenannt auf der Karte. */
  lesbarMachen() {
    const c = card.value;
    const dateien = [...(c?.unreadable ?? [])];
    if (!c || !dateien.length) return;
    const namen = dateien.includes(CATALOG_FILE), bilder = dateien.includes(COVERS_FILE);
    const was = namen && bilder ? 'Namen und Cover' : namen ? 'Namen' : 'Cover';
    const d = new Adw.AlertDialog({
      heading: `${was} neu anlegen?`,
      body: `${namen ? 'Ordner, Titel und Cover bleiben. Namen kommen aus dem gemerkten Stand oder den Titeldaten. ' : ''}Die alte Datei bleibt unter neuem Namen auf der SD-Karte.`,
    });
    const key = zurKarte(this, d);
    d.add_response('nein', 'Abbrechen');
    d.add_response('lesen', 'Neu einlesen');
    d.add_response('neu', 'Neu anlegen');
    d.set_response_appearance('neu', Adw.ResponseAppearance.DESTRUCTIVE);
    d.set_response_enabled('neu', canChangeCard());
    d.set_default_response('lesen'); d.set_close_response('nein');
    d.connect('response', (_d, r) => {
      if (r === 'lesen') void openVolume(c.volume);
      if (r !== 'neu') return;
      void this.schreibe(async () => { if (key) needCard(key); await startOverUnreadable(); }).then((ok) => { if (ok && !card.value?.unreadable?.length) this.meldung(`${was} neu angelegt`); });
    });
    d.present(this.win);
  }

  /** Ordner, deren Dateien im Hintergrund neue Nummern bekommen (nach „In anderen Ordner …“). */
  nummeriert = ruhende;
  /** Was mit einem ruhenden Ordner gerade geschieht („wird …“), wenn es nicht das Nummerieren ist. */
  ruheGrund = new Map<number, string>();
  /** Was in der Leiste der gewählten Ordner Platz hat (baueRegal). */
  regalWahlLage: () => void = () => {};
  ruhe(nrn: number[], an: boolean, grund?: string) {
    for (const n of nrn) { if (an) this.nummeriert.add(n); else this.nummeriert.delete(n); if (an && grund) this.ruheGrund.set(n, grund); else this.ruheGrund.delete(n); }
    const seite = this.seitenleiste.get_child_by_name('fach'), nr = this.offenesFach;
    seite?._ruht?.();
    // Fertig: jetzt den neuen Stand zeigen.
    if (!an && nr && nrn.includes(nr) && !seite?._haengt?.() && (seite?._unfertig || this.fachSchluessel(nr) !== seite?._schluessel) && card.value?.scan) this.zeigeFach(nr);
  }
  /** true und eine Meldung, solange das noch läuft: am Ordner `nr`, ohne Angabe an irgendeinem. */
  wartet(nr?: number) {
    const n = nr === undefined ? [...this.nummeriert][0] : this.nummeriert.has(nr) ? nr : undefined;
    if (n === undefined) return false;
    this.meldung(`Ordner ${nr2(n)} wird noch ${this.ruheGrund.get(n) ?? 'neu nummeriert'}.`);
    return true;
  }

  async schreibe(f: () => Promise<any>): Promise<boolean> {
    try { await f(); return true; } catch (e) { logError(e); this.meldung(`Hat nicht geklappt: ${fehlerText(e)}`); return false; }
  }

  /** Kurze Meldung unten. Fehler bleiben stehen, bis man sie wegklickt; fehlen Schreibrechte, kommt der Knopf dazu. */
  meldung(t: string, o: { fehler?: boolean; aktion?: { label: string; run: () => void; tidy?: (s: string) => string } } = {}) {
    if (GLib.getenv('TONUINO_DEBUG')) printerr('MELDUNG ' + t);
    const fehler = o.fehler ?? /nicht geklappt|ließ sich nicht|ließen sich nicht|geht gerade nicht|nicht gefunden|konnte ich nicht|nicht öffnen|passt nicht|fehlen die Schreibrechte|Keine Schreibrechte|ohne Schreibrechte|Kein Zugriff|nicht erreichbar|lässt sich nicht|lassen sich nicht|konnte nicht|nicht mehr da|ist beschädigt|abgestürzt|Fehler/i.test(t);
    // „Namen auf der SD-Karte nicht lesbar. Zuerst neu einlesen.“ führte ins Leere: Knopf zum Reparieren (Audit R2 Titel 2).
    const lesbar = /auf der SD-Karte nicht lesbar/.test(t) && card.value?.unreadable?.length ? { label: 'Reparieren …', run: () => this.lesbarMachen(), tidy: (x: string) => withoutBoxHint(x.replace(/\s*Zuerst neu einlesen\.?/, '')) } : undefined;
    const aktion = o.aktion ?? lesbar ?? (fehler ? writeErrorAction(t) : undefined);
    // Fehler länger und vorne in der Schlange, aber nie unbegrenzt: ein stehender Toast hielt alle späteren zurück (Audit 0.4.8, F4).
    const toast = new Adw.Toast({ title: aktion?.tidy ? aktion.tidy(t) : withoutBoxHint(t), timeout: fehler ? 15 : o.aktion ? 10 : 5, priority: fehler ? Adw.ToastPriority.HIGH : Adw.ToastPriority.NORMAL, use_markup: false });
    if (aktion) { toast.button_label = aktion.label; toast.connect('button-clicked', () => aktion.run()); }
    // Lange Meldungen umbrechen statt abschneiden (schmal sonst „Speichern hat nicht geklappt: Namen …“).
    if (toast.title.length > 50) toast.custom_title = new Gtk.Label({ label: toast.title, wrap: true, lines: 4, ellipsize: 3, max_width_chars: 60, xalign: 0 });
    // Derselbe Text noch zu sehen oder in der Schlange: den alten ersetzen statt stapeln (Audit 0.4.9, F4).
    const offen = (this._offeneToasts ??= new Map());
    offen.get(toast.title)?.dismiss();
    offen.set(toast.title, toast);
    toast.connect('dismissed', () => { if (offen.get(toast.title) === toast) offen.delete(toast.title); });
    const dlg = this.win.get_visible_dialog?.();
    // Rückgängig und Fehler laufen ab wie immer, auch auf der nächsten Seite.
    if (!dlg && !fehler && !/rückgängig|zurücknehmen/i.test(aktion?.label ?? '')) {
      const e = { toast, seite: this.woBinIch(), seit: GLib.get_monotonic_time() };
      this._seitenMeldungen.add(e);
      toast.connect('dismissed', () => this._seitenMeldungen.delete(e));
    }
    this.toastZiel().add_toast(toast);
    // Schließt der Dialog gleich danach (oder schließt er schon), ginge die Meldung mit ihm weg
    // („Korrektur gespeichert“, „Karte ausgeworfen“, Fehler beim Zeichnen): dann neu ins Fenster bzw. den Dialog darunter (Prüfung 16.12.2026).
    if (dlg && !(dlg instanceof Adw.AlertDialog)) {
      const offenIm = (dlg._offeneMeldungen ??= new Set());
      const e = { toast, t, o };
      offenIm.add(e);
      toast.connect('dismissed', () => offenIm.delete(e));
      dlg._meldungWeiter ??= dlg.connect('closed', () => {
        const rest = [...offenIm]; offenIm.clear();
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { for (const r of rest) { r.toast.dismiss(); this.meldung(r.t, r.o); } return GLib.SOURCE_REMOVE; });
      });
    }
  }

  _seitenMeldungen = new Set<{ toast: Adw.Toast; seite: any; seit: number }>();
  /** Die Seite, die gerade zu sehen ist: ein Reiter oder eine Unterseite. */
  woBinIch(): any { const p = this.nav.get_visible_page(); return p?.tag === 'start' ? this.stack.visible_child_name : p; }
  /** Andere Seite: Meldungen der alten schließen. Eine ganz frische gehört zum Wechsel selbst („… gespeichert“, dann zurück) und geht mit. */
  meldungenAufraeumen() {
    const hier = this.woBinIch(), jetzt = GLib.get_monotonic_time();
    for (const e of [...this._seitenMeldungen]) {
      if (e.seite === hier) continue;
      if (jetzt - e.seit < 700_000) e.seite = hier; else e.toast.dismiss();
    }
  }

  /**
   * Esc und Alt+Links: eine Seite zurück; auf „Meine Box“ hebt Esc die Auswahl auf und schließt die Leiste.
   * Nicht hinter Dialogen, in Menüs, mitten im Tippen und solange die Firmware aufgespielt wird. Erst im Leerlauf
   * (nichts abbauen und keine Promises in der Tastenbehandlung, GJS 1.80).
   */
  seiteZurueck(esc: boolean) {
    if (this.dialogOffen() || (esc && this._escImDialog)) return false;
    const seite = this.nav.get_visible_page(), fokus = this.win.get_focus(), start = seite?.tag === 'start';
    if (start && (!esc || this.stack.visible_child_name !== 'box' || this.regalStack.visible_child_name !== 'regal')) return false;
    if (fokus?.get_ancestor(Gtk.Popover.$gtype)) return !esc;
    // Im Feld getippt: das erste Esc verlässt nur das Feld.
    if (fokus?.get_mapped() && (fokus instanceof Gtk.TextView || fokus instanceof (Gtk.Editable as any))) { if (esc && !start) this.win.set_focus(null); return !start; }
    if (writeGuard.running.peek().includes('firmware')) return true;
    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      if (this.dialogOffen() || this.nav.get_visible_page() !== seite) return GLib.SOURCE_REMOVE;
      if (start) this.regalTaste(Gdk.KEY_Escape, 0); else if (seite.can_pop) this.nav.pop();
      return GLib.SOURCE_REMOVE;
    });
    return true;
  }

  /** Wohin eine Meldung gehört: in den offenen Dialog, sonst ins Fenster (Audit 0.5.4, M4: hinter dem Dialog sah sie keiner).
   *  Ein Dialog bekommt beim ersten Mal eine eigene Adw.ToastOverlay um seinen Inhalt; der Fokus bleibt, wo er war. */
  toastZiel(): any {
    const dlg = this.win.get_visible_dialog?.();
    if (!dlg || dlg instanceof Adw.AlertDialog) return this.toast;
    if (dlg instanceof Adw.PreferencesDialog) return dlg;
    if (dlg._toast) return dlg._toast;
    // Bei Kopfleiste und Knöpfen unten nur über dem Inhalt, wie in fachdialoge.ts (Audit R2, Cover 9).
    const tv = dlg.get_child();
    const inhalt = tv instanceof Adw.ToolbarView ? tv.get_content() : tv;
    if (!inhalt) return this.toast;
    const fokus = this.win.get_focus();
    // Ein Textfeld markiert beim Fokus alles; der nächste Tastendruck hätte das Getippte ersetzt: Cursor zurück an seine Stelle.
    const pos = typeof (fokus as Gtk.Entry)?.get_position === 'function' ? (fokus as Gtk.Entry).get_position() : undefined;
    const ov = new Adw.ToastOverlay();
    if (tv instanceof Adw.ToolbarView) tv.set_content(ov); else dlg.set_child(ov);
    ov.set_child(inhalt);
    fokus?.grab_focus();
    if (pos !== undefined) (fokus as Gtk.Entry).select_region?.(pos, pos);
    return (dlg._toast = ov);
  }

  async oeffnen() {
    const p = platform.value;
    const v = await p.volumes.pick().catch((e) => { this.meldung(fehlerText(e)); return null; });
    if (v) await openVolume(v);
  }

  // ---------- Sticker drucken (sticker.ts) ----------
  baueSticker() {
    this.sticker = new StickerSeite(this);
    this.stickerSplit = this.sticker.split;
    return this.stickerSplit;
  }

  // ---------- Menü, Aktionen, Unterseiten ----------
  hauptmenue() {
    // Das übliche GNOME-Hauptmenü; alle Werkzeuge stehen in der Werkstatt (Audit 0.4.5, Variante A).
    const m = new Gio.Menu();
    const k = new Gio.Menu();
    k.append('Karte einrichten', 'win.karte_oben');
    m.append_section(null, k);
    const b = new Gio.Menu();
    // F1 und Strg+Komma hängen an eigenen Aktionen (wirken nicht hinter Dialogen), im Menü stehen sie trotzdem dabei.
    const mitTaste = (t: string, a: string, k: string) => { const i = Gio.MenuItem.new(t, a); i.set_attribute_value('accel', GLib.Variant.new_string(k)); b.append_item(i); };
    mitTaste('Einstellungen', 'win.einstellungen', '<Control>comma'); b.append('Tastenkürzel', 'win.show-help-overlay'); mitTaste('Hilfe', 'win.hilfe', 'F1'); b.append('Über Dudelino', 'win.ueber');
    m.append_section(null, b);
    this.menue = menueMitTipp({ icon_name: 'open-menu-symbolic', menu_model: m, tooltip_text: 'Hauptmenü', primary: true });
    return this.menue;
  }

  aktionen() {
    const a: Record<string, () => void> = {
      hinzufuegen: () => { if (!this.dialogOffen()) hinzufuegen(this); },
      karte: () => karteEinrichten(this, this.offenesFach ?? undefined),
      bastler: () => this.bastler(),
      werkstatt: () => this.bastler(),
      gruendlich: () => gruendlichPruefen(this, () => gesundheit(this)),
      bytes: () => bytesDialog(this),
      drucker: () => druckerEinrichten(this),
      // Strg+P: auf „Sticker drucken“ drucken, sonst dorthin wechseln (Audit R1 K4).
      // Nicht hinter einem offenen Dialog und nicht aus Unterseiten heraus (Audit R2 nach N4): im Lötplan den Lötplan drucken, sonst nichts.
      drucken: () => {
        if (this.dialogOffen()) return;
        const seite = this.nav.get_visible_page();
        if (seite?.tag !== 'start') { seite?.get_child?.()?.activate_action?.('lp.drucken', null); return; }
        if (this.stack.get_visible_child_name() === 'sticker') { this.sticker.erstCover(true, () => this.sticker.drucken()); return; }
        this.stack.set_visible_child_name('sticker');
      },
      // Strg+F sucht auf der Seite, die gerade zu sehen ist (Audit R1 K1): Regal, Entdecken, Hilfe; sonst nichts.
      suchen: () => {
        const finde = (w) => { for (let k = w?.get_first_child(); k; k = k.get_next_sibling()) { if (k instanceof Gtk.SearchEntry && k.get_mapped()) return k; const t = finde(k); if (t) return t; } return null; };
        const dlg = this.win.get_visible_dialog?.();
        if (dlg) { finde(dlg)?.grab_focus(); return; }
        const seite = this.nav.get_visible_page();
        if (seite?.tag !== 'start') { finde(seite)?.grab_focus(); return; }
        const kind = this.stack.get_visible_child_name();
        if (kind === 'box' && this.regalStack.get_visible_child_name() === 'regal') { this.regalSucheBar.search_mode_enabled = true; this.regalSuche.grab_focus(); return; }
        if (kind === 'entdecken') finde(this.stack.get_child_by_name('entdecken'))?.grab_focus();
        if (kind === 'sticker') { if (this.sticker.sucheOeffnen) this.sticker.sucheOeffnen(); else finde(this.stickerSplit)?.grab_focus(); }
      },
      // Strg+S: ungespeicherte Reihenfolge, Löschungen, Namen und Folgen des offenen Ordners. Erst im Leerlauf (keine Promises in der Tastenbehandlung).
      speichern: () => {
        if (this.dialogOffen() || this.nav.get_visible_page()?.tag !== 'start' || this.stack.get_visible_child_name() !== 'box' || !this.offenesFach) return;
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { this.seitenleiste.get_child_by_name('fach')?._speichern?.(); return GLib.SOURCE_REMOVE; });
      },
      beenden: () => this.win.close(),
      spezialkarten: () => spezialkarten(this),
      // Der offene Ordner, nicht der zuletzt benutzte (Klicktest 17.11.).
      karte_oben: () => karteEinrichten(this, this.offenesFach ?? undefined),
      viele_karten: () => vieleKarten(this),
      pruefen: () => gesundheit(this),
      neu_aufbauen: () => karteAufbauen(this, 'rebuild'),
      karte_sichern: () => karteAufbauen(this, 'backup'),
      umziehen: () => karteAufbauen(this, 'move'),
      inhaltsliste: () => inhaltsliste(this),
      alle_cover: () => alleCoverDialog(this),
      // Platz schaffen, bevor die Karte voll ist (wie „Platz auf der Karte“ in 0.7.4; Audit 0.4.9, Abgleich N2).
      packen: () => void packDialog(this),
      kopieren: () => aufAndereKarte(this),
      zurueckspielen: () => karteAufbauen(this, 'restore'),
      tastenzettel: () => tastenzettel(this),
      tastensticker: () => tastenSticker(this),
      // Eine Auswahlseite wie „Sichern und umziehen“ statt einer Rückfrage ohne Frage (Audit 0.4.9, Layout N8).
      tasten: () => this.zeilenSeite('Tasten beschriften', [
        ['Tastenzettel', 'Ein Blatt mit allen Tasten', 'x-office-document-symbolic', 'win.tastenzettel', false],
        ['Tasten-Sticker', 'Kleine Sticker für die Tasten', 'image-x-generic-symbolic', 'win.tastensticker', false],
      ]),
      sichern: () => this.sichernSeite(),
      loetplan: () => this.nav.push(loetplanSeite(undefined, this)),
      logbuch: () => logbuch(this),
      kartenleser: () => kartenleser(this),
      teile: () => teileTesten(this),
      boxtest: () => boxTesten(this),
      ansagen: () => systemAnsagen(this),
      usbhilfe: () => usbHilfe(this),
      // Rückrufe dieser Seiten beim Schließen trennen, sonst hält GJS jede geöffnete Seite fest (Audit 0.4.9, F6).
      firmware: () => seiteMitMerken(this, () => firmwareAufspielen(this)),
      entdecken: () => { this.nav.pop_to_tag('start'); this.stack.set_visible_child_name('entdecken'); },
      hilfe: () => seiteMitMerken(this, () => hilfeSeite(this)),
      einstellungen: () => seiteMitMerken(this, () => einstellungenSeite(this)),
      // F1 und Strg+Komma nicht hinter einem offenen Dialog (Audit R3 nach 1).
      hilfe_taste: () => { if (!this.dialogOffen()) this.win.activate_action('hilfe', null); },
      einstellungen_taste: () => { if (!this.dialogOffen()) this.win.activate_action('einstellungen', null); },
      ueber: () => this.ueber(),
      sticker: () => this.stack.set_visible_child_name('sticker'),
      zutun: () => {
        // Noch einmal tippen klappt die Liste wieder zu.
        if (this.split.show_sidebar && this.seitenleiste.get_visible_child_name() === 'zutun') { this.leisteAuf(false); return; }
        if (this.offenesFach) this.fachZu();
        this.zutunFuellen(); this.seitenleiste.set_visible_child_name('zutun'); this.leisteAuf(true);
        // Fokus in die Liste, damit Esc sie wieder schließt (Audit R2 nach N6).
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (this.split.show_sidebar && this.seitenleiste.get_visible_child_name() === 'zutun') this.zutunSeite.child_focus(Gtk.DirectionType.TAB_FORWARD); return false; });
      },
      umbenennen: () => this.boxUmbenennen(),
      zurueckholen: () => zurueckholenDialog(this),
      // Sonst sieht man nichts, wenn sich nichts geändert hat, und der Eintrag wirkt tot (Klicktest 17.11.).
      neulesen: () => { const c = card.value; if (c) void Promise.resolve(openVolume(c.volume)).then(() => { if (card.value?.status === 'ready') this.meldung('SD-Karte neu eingelesen'); }); },
      oeffnen: () => this.oeffnen(),
      box_einstellen: () => boxEinstellen(this),
      auswerfen: async () => {
        // Ungespeichertes im offenen Ordner: erst fragen, danach auswerfen.
        if (this.offenesFach && this.seitenleiste.get_child_by_name('fach')?._verlassen?.(() => this.win.activate_action('auswerfen', null))) return;
        // Läuft ein Titel von der Karte, ist sie belegt und lässt sich nicht aushängen.
        if (this.spielerPfad && !this.nichtAufKarte(this.spielerPfad)) this.stoppe(true);
        try { const n = await ejectCard(); this.meldung(n ?? 'SD-Karte ausgeworfen'); }
        catch (e) { this.meldung(`Auswerfen geht gerade nicht: ${fehlerText(e)}`); }
      },
    };
    const wahl = (name: string, vorgabe: string, tun: (w: string) => void) => {
      const act = Gio.SimpleAction.new_stateful(name, new GLib.VariantType('s'), GLib.Variant.new_string(vorgabe));
      act.connect('activate', (_a, v) => { act.set_state(v); tun(v.unpack()); });
      this.win.add_action(act);
      return act;
    };
    const nachOben = () => { this.regalRoll.vadjustment.value = 0; };
    wahl('regal_sortieren', this.sortierung, (w) => { this.sortierung = w; this.sortText.label = SORTIERT[w] ?? ''; this.sortText.visible = !!SORTIERT[w]; this.regal.invalidate_sort(); nachOben(); });
    this.zeigenAktion = wahl('regal_zeigen', this.anzeigen, (w) => { this.anzeigen = w; this.zeigenAuswahl(); nachOben(); });
    for (const [n, f] of Object.entries(a)) {
      const act = new Gio.SimpleAction({ name: n });
      act.connect('activate', () => { if (!GANZE_KARTE.has(n) || !this.wartet()) f(); });
      this.win.add_action(act);
    }
  }

  /** Ist ein Dialog offen? Dann wirken Strg+P, Strg+S und Strg+O nicht dahinter (Audit R2 nach N4). */
  dialogOffen() { return !!this.win.get_visible_dialog?.(); }

  unterseite(titel: string, inhalt: Gtk.Widget) {
    const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(inhalt);
    return new Adw.NavigationPage({ child: tv, title: titel });
  }

  /** „Werkstatt“ (früher „Für Bastler“): springt zum Reiter. */
  bastler() {
    this.nav.pop_to_tag('start');
    this.stack.set_visible_child_name('werkstatt');
  }

  /** Alle Werkzeuge für Bastler auf einer Seite, in fünf Gruppen, ab 860 px zweispaltig (Audit 0.4.5, Variante A). */
  baueWerkstatt() {
    const Z = (t: string, u: string, i: string, act: string, karte = false) => ({ t, u, i, act, karte });
    // Schlank (Frank 12.11.: „wirkt überladen“): 12 Zeilen in 4 Gruppen; „Viele Karten“ bei der Box (Audit R1 T13), ohne Untertitel.
    // Was es doppelt gab, steht nur noch an einer Stelle: Einzeltests unter „Box testen“, „Gründlich prüfen“ unter
    // „SD-Karte prüfen“, „Zahlen und Bytes“ unter „Viele Karten“, Sichern/Umziehen/Kopieren auf einer eigenen Seite.
    const gruppen: [string, ReturnType<typeof Z>[]][] = [
      ['Die Box', [
        Z('Box einstellen', '', 'preferences-system-symbolic', 'win.box_einstellen'),
        Z('Systemansagen', 'Was die Box selbst sagt, etwa im Menü', 'audio-speakers-symbolic', 'win.ansagen', true),
        Z('Spezialkarten', 'Schlummern, Stopptanz, Admin-Karte', 'starred-symbolic', 'win.spezialkarten'),
        Z('Viele Karten auf einmal', '', 'view-list-symbolic', 'win.viele_karten'),
        Z('Tasten beschriften', '', 'input-dialpad-symbolic', 'win.tasten')]],
      ['Bauen und testen', [
        Z('Lötplan', '', 'applications-engineering-symbolic', 'win.loetplan'),
        Z('Firmware aufspielen', 'Das Programm der Box, per USB', 'application-x-firmware-symbolic', 'win.firmware'),
        Z('Box testen', '', 'applications-science-symbolic', 'win.boxtest')]],
      ['SD-Karte', [
        Z('SD-Karte prüfen', '', 'media-flash-symbolic', 'win.pruefen', true),
        Z('Sichern und umziehen', '', 'document-save-symbolic', 'win.sichern')]],
      ['Drucken', [
        Z('Inhaltsliste', 'Alle Ordner und Titel zum Ausdrucken', 'x-office-document-symbolic', 'win.inhaltsliste', true),
        Z('Drucker einrichten', '', 'printer-symbolic', 'win.drucker')]],
      ['Hilfe', [
        Z('Klappt was nicht?', 'Box bleibt stumm, spielt falsch oder nimmt die Karte nicht', 'help-browser-symbolic', 'win.hilfe')]],
    ];
    // Zwei Spalten, die unter ~860 px von selbst untereinander rutschen (FlowBox statt eines weiteren Breakpoints).
    const spalten = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, homogeneous: true, min_children_per_line: 1, max_children_per_line: 2, column_spacing: 24, row_spacing: 24, valign: Gtk.Align.START });
    const links = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 24, valign: Gtk.Align.START, width_request: 320 });
    const rechts = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 24, valign: Gtk.Align.START, width_request: 320 });
    for (const sp of [links, rechts]) spalten.append(new Gtk.FlowBoxChild({ child: sp, focusable: false }));
    const kartenZeilen = [];
    gruppen.forEach(([titel, zeilen], i) => {
      const g = new Adw.PreferencesGroup({ title: titel });
      for (const z of zeilen) {
        const r = new Adw.ActionRow({ title: z.t, subtitle: z.u, activatable: true, use_markup: false });
        r.set_action_name(z.act);
        r.add_prefix(new Gtk.Image({ icon_name: z.i }));
        r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
        if (z.karte) kartenZeilen.push([r, z.u]);
        g.add(r);
      }
      // Links: Box, Bauen und testen; rechts: SD-Karte, Drucken, Hilfe.
      (i < 2 ? links : rechts).append(g);
    });
    // Ohne Karte gehen diese Werkzeuge nicht: die Aktion selbst abschalten, sonst setzt GTK die Zeile wieder auf aktiv.
    const kartenAktionen = gruppen.flatMap(([, z]) => z).filter((z) => z.karte).map((z) => z.act.replace(/^win\./, ''));
    effect(() => {
      const da = card.value?.status === 'ready' && !card.value?.gemerkt;
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { for (const n of kartenAktionen) { const a = this.win.lookup_action(n) as Gio.SimpleAction; if (a) a.enabled = da; } return false; });
      // Grau mit Grund (Bewertung 22.12., E2).
      for (const [r, u] of kartenZeilen) r.subtitle = da ? u : 'Braucht eine SD-Karte';
    });
    const clamp = new Adw.Clamp({ maximum_size: 1100, tightening_threshold: 700, child: spalten, margin_start: 18, margin_end: 18, margin_top: 24, margin_bottom: 24 });
    return new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, child: clamp });
  }

  /** SD-Karte sichern, umziehen, zurückspielen, kopieren: eine Seite statt vier Zeilen in der Werkstatt. */
  sichernSeite() {
    const { seite, reihen } = this.zeilenSeite('Sichern und umziehen', [
      ['SD-Karte sichern', '', 'document-save-symbolic', 'win.karte_sichern', true],
      ['SD-Karte neu aufbauen', 'Sichern, formatieren, zurückspielen', 'view-refresh-symbolic', 'win.neu_aufbauen', true],
      ['Auf eine neue SD-Karte umziehen', 'Alles für dieselbe Box auf eine andere SD-Karte', 'media-flash-symbolic', 'win.umziehen', true],
      ['Sicherung zurückspielen', '', 'document-revert-symbolic', 'win.zurueckspielen', false],
      ['Auf eine andere SD-Karte kopieren', 'Gleiche Ordner für eine zweite Box', 'edit-copy-symbolic', 'win.kopieren', true],
    ]);
    sichernStand({ backup: reihen[0], rebuild: reihen[1], move: reihen[2] }, seite);
  }

  /** Unterseite mit einigen Zeilen, die je ein Werkzeug öffnen; `karte`: geht nur mit offener SD-Karte. */
  zeilenSeite(titel: string, zeilen: (readonly [string, string, string, string, boolean])[]) {
    const seite = new Adw.PreferencesPage();
    const reihen = [], brauchtKarte = zeilen.some((z) => z[4]);
    const g = new Adw.PreferencesGroup();
    for (const [t, u, i, a, karte] of zeilen) {
      const r = new Adw.ActionRow({ title: t, subtitle: u, activatable: true, use_markup: false });
      r.add_prefix(new Gtk.Image({ icon_name: i }));
      r._pfeil = new Gtk.Image({ icon_name: 'go-next-symbolic' });
      r.add_suffix(r._pfeil);
      // Gio.ActionGroup.activate_action des Fensters will den Namen ohne „win.“, sonst passiert nichts (Klicktest 17.11.: Tastenzettel, Tasten-Sticker, alle Zeilen unter „Sichern und umziehen“).
      r.connect('activated', () => this.win.activate_action(a.replace(/^win\./, ''), null));
      g.add(r); reihen.push(r);
    }
    seite.add(g);
    const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(seite);
    const np = new Adw.NavigationPage({ child: tv, title: titel });
    // Kommt oder geht die SD-Karte, während die Seite offen ist, gehen die Zeilen mit.
    if (brauchtKarte) beimWeg(np, effect(() => {
      const da = card.value?.status === 'ready' && !card.value?.gemerkt;
      g.description = da ? '' : 'Keine SD-Karte geöffnet';
      zeilen.forEach((z, i) => { if (z[4]) reihen[i].sensitive = da; });
    }));
    this.nav.push(np);
    return { seite: np, reihen };
  }

  ueber() {
    const ab = new Adw.AboutDialog({ application_name: 'Dudelino', application_icon: 'de.tonuino.StudioGtk', version: VERSION, developer_name: 'Frank und Claude', website: 'https://www.voss.earth/tonuino/',
      license_type: Gtk.License.GPL_3_0, comments: 'Hörspiele, Karten und Sticker für die TonUINO-Box.' });
    // Die Lizenzen der Programmteile und Schriften (wie „Alle Lizenztexte“ in 0.7.4).
    const lt = (id: string) => ({ 'MIT': Gtk.License.MIT_X11, 'Apache-2.0': Gtk.License.APACHE_2_0, 'BSD-3-Clause': Gtk.License.BSD_3, 'GPL-3.0': Gtk.License.GPL_3_0, 'GPL-3.0-only': Gtk.License.GPL_3_0, 'LGPL-2.1': Gtk.License.LGPL_2_1, 'MPL-2.0': Gtk.License.MPL_2_0, 'Zlib': Gtk.License.CUSTOM })[id] ?? Gtk.License.CUSTOM;
    for (const n of PACKAGE_NOTICES.filter((x) => !x.unused)) ab.add_legal_section(`${n.name} ${n.version}`, n.copyright, lt(n.license), lt(n.license) === Gtk.License.CUSTOM ? `${n.license} · ${n.url}` : null);
    for (const n of FONT_NOTICES) ab.add_legal_section(`Schrift ${n.family}`, n.copyright, lt(n.license), lt(n.license) === Gtk.License.CUSTOM ? `${n.license === 'OFL-1.1' ? 'SIL Open Font License 1.1' : n.license} · ${n.url}` : null);
    ab.present(this.win);
  }
}

// ---------- Start ----------
const args = ARGV.slice();
const nimm = (k: string) => { const i = args.indexOf(k); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const foto = nimm('--foto');
const groesse = nimm('--groesse');
const dunkel = args.includes('--dunkel'); if (dunkel) args.splice(args.indexOf('--dunkel'), 1);
nimm('--kennung'); // nur für Tests (mehrere Fenster nebeneinander)
// Nur ein Pfad zählt als Karte; unbekannte Schalter („--…“) sind keine Ordner (Audit 0.5.4, M1: sonst kam beim Start ohne Karte „nicht mehr da“).
const ordnerArg = args.find((a) => !a.startsWith('-'));
const ordner = ordnerArg ? Gio.File.new_for_commandline_arg(ordnerArg).get_path() : null;

const { p: plattform, ipc } = erstellePlattform();
if (ordner) GLib.setenv('TONUINO_ORDNER', ordner, true);

globalThis.__dbg = () => JSON.stringify({ card: card.value ? { status: card.value.status, err: card.value.error, label: card.value.volume?.label } : null });
GLib.set_prgname('de.tonuino.StudioGtk');
GLib.set_application_name('Dudelino');
// Nur einmal starten (Audit 0.4.5): ein zweiter Start holt das offene Fenster nach vorn, statt zweimal auf dieselbe Karte zu schreiben.
// Für Bildschirmfotos und Tests (oder ohne Sitzungsbus) darf es mehrere geben.
const mehrfach = !!foto || !!GLib.getenv('TONUINO_MEHRFACH') || !GLib.getenv('DBUS_SESSION_BUS_ADDRESS');
const app = new Adw.Application({ application_id: 'de.tonuino.StudioGtk', flags: mehrfach ? Gio.ApplicationFlags.NON_UNIQUE : Gio.ApplicationFlags.DEFAULT_FLAGS });
app.connect('activate', () => {
  const schonDa = app.get_active_window();
  if (schonDa) { schonDa.present(); return; }
  if (dunkel) Adw.StyleManager.get_default().set_color_scheme(Adw.ColorScheme.FORCE_DARK);
  else themaAnwenden();
  const p = new Gtk.CssProvider(); p.load_from_string(CSS);
  Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), p, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
  // Im Dunkeln ein helleres Lila, auch wenn man unter „Einstellungen“ umschaltet.
  const pd = new Gtk.CssProvider(); pd.load_from_string(CSS_DUNKEL);
  const sm = Adw.StyleManager.get_default();
  const dunkelNeu = () => { if (sm.dark) Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), pd, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 1); else Gtk.StyleContext.remove_provider_for_display(Gdk.Display.get_default(), pd); };
  sm.connect('notify::dark', dunkelNeu); dunkelNeu();
  const f = new Fenster(app);
  // Tastenkürzel (Audit 0.4.5, C2.11), Übersicht mit Strg+?.
  for (const [a, k] of [['win.drucken', ['<Control>p']], ['win.hilfe_taste', ['F1']], ['win.beenden', ['<Control>q', '<Control>w']], ['win.einstellungen_taste', ['<Control>comma']], ['win.suchen', ['<Control>f']], ['win.speichern', ['<Control>s']], ['win.hinzufuegen', ['<Control>o']], ['win.show-help-overlay', ['<Control>question']]] as const) app.set_accels_for_action(a, k as any);
  // Reihenfolge, Anzahl und max-height passen zusammen (ausprobiert): GTK verteilt die Gruppen sonst durcheinander.
  // So steht es da: Allgemein | Ordner, Titel im Ordner; Seite 2: Sticker-Blatt, Lötplan | Sticker drucken, Zuschneiden.
  const kuerzel: [string, [string, string][]][] = [
  ['Sticker drucken', [['<Alt>1 <Alt>2 <Alt>3', 'Sticker, Aussehen, Papier'], ['<Control>a', 'Alle wählen'], ['<Control><Shift>a', 'Keine wählen'], ['space', 'Zeile an und aus']]],
  ['Allgemein', [['<Control>o', 'Titel hinzufügen'], ['<Control>p', 'Sticker drucken'], ['<Control>f', 'Suchen'], ['<Control>comma', 'Einstellungen'], ['F1', 'Hilfe'], ['<Control>question', 'Tastenkürzel'], ['Escape', 'Leiste oder Dialog schließen'], ['Escape <Alt>Left', 'Seite zurück'], ['<Control>q <Control>w', 'Beenden']]],
  ['Titel im Ordner', [['<Control>a', 'Alle auswählen'], ['<Shift>Up <Shift>Down', 'Auswahl erweitern'], ['Escape', 'Auswahl aufheben'], ['F2', 'Umbenennen'], ['Delete', 'Zum Löschen vormerken'], ['<Alt>Up <Alt>Down', 'Nach oben, nach unten'], ['<Control>z', 'Letzten Schritt zurücknehmen']]],
  ['Lötplan', [['plus minus 0', 'Größer, kleiner, ganz']]],
  ['Ordner', [['F2', 'Name ändern'], ['<Control>a', 'Alle auswählen'], ['Delete', 'Löschen'], ['<Control>s', 'Änderungen im Ordner speichern']]],
  ['Titel zuschneiden', [['space', 'Anhören'], ['Left Right', 'Marke um 1 Sekunde bewegen'], ['<Shift>Left <Shift>Right', 'Marke um 0,1 Sekunden bewegen'], ['<Control>z', 'Rückgängig'], ['<Control>y <Control><Shift>z', 'Wiederholen'], ['<Control>plus <Control>minus', 'Größer, kleiner']]],
  ['Sticker-Blatt', [['Left Right Up Down', 'Feld wählen'], ['Page_Up Page_Down', 'Voriges, nächstes Blatt'], ['space', 'Sticker aufnehmen und ablegen'], ['Return', 'Sticker anpassen'], ['Menu <Shift>F10', 'Menü am Feld'], ['Delete', 'Sticker vom Blatt nehmen'], ['<Control>z', 'Letzten Schritt zurücknehmen'], ['Escape', 'Verschieben abbrechen']]],
  ];
  const xml = (t: string) => GLib.markup_escape_text(t, -1);
  const kb = Gtk.Builder.new_from_string(`<interface><object class="GtkShortcutsWindow" id="k"><property name="modal">1</property><child><object class="GtkShortcutsSection"><property name="section-name">kurz</property><property name="max-height">13</property>${kuerzel.map(([g, l]) => `<child><object class="GtkShortcutsGroup"><property name="title">${xml(g)}</property>${l.map(([k, t]) => `<child><object class="GtkShortcutsShortcut"><property name="accelerator">${xml(k)}</property><property name="title">${xml(t)}</property></object></child>`).join('')}</object></child>`).join('')}</object></child></object></interface>`, -1);
  f.win.set_help_overlay(kb.get_object('k'));
  ipc.fenster = f.win;
  if (groesse) { const [w, h] = groesse.split('x').map(Number); f.win.set_default_size(w, h); }
  f.win.present();
  boot(plattform);
  arbeitskopieStarten(f);
  papierkorbStarten((da) => f.geloeschtesZeigen(da));
  neueVersionPruefen();
  if (ordner) f.oeffnen();
  if (!foto) return;
  const warte = (dann: () => void) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => { if (ordner && card.value?.status !== 'ready') return true; dann(); return false; });
  warte(() => {
    const [seite, arg] = foto.split(':');
    if (seite === 'tot') {
      // Test: Dienst beenden, dann Titel-Infos öffnen (Frank 11-10: „Etwas ist schiefgelaufen“).
      GLib.spawn_command_line_sync('pkill -x tonuino-dienst');
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => { f.zeigeFach(2); GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, () => { f._fachAkt?.(arg || 'infos'); return false; }); return false; });
    }
    else if (seite === 'spiel') {
      // Test: ersten Titel von Fach 1 abspielen, nach 4 s sagen, wie weit er ist.
      const c = card.value, fo = c.scan.folders[0], t = fo.tracks[0];
      const pfad = GLib.build_filenamev([c.volume.root.path, fo.name, t.name]);
      f.spiele(pfad, new Gtk.Button());
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, 4000, () => { const m = f.spieler; printerr('SPIEL', pfad, m?.timestamp, m?.playing, m?.error?.message); return false; });
    }
    else if (seite === 'gemerkt') {
      // Test: Karte merken, dann ohne Karte die Liste (oder mit arg die gemerkte Box im Regal).
      updateSettings({ rememberBoxes: true });
      void rememberNow().then(() => { card.value = null; if (arg) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => { void showMemory(memories.peek()[0].id).then(() => { if (arg === 's') { f.stack.set_visible_child_name('sticker'); selectAll(cardItems.value, true); } }); return false; }); });
    }
    else if (seite === 'fach') f.zeigeFach(Number(arg ?? 9));
    else if (seite === 'logbuch') { f.bastler(); logbuch(f); }
    else if (seite === 'leser') { f.bastler(); kartenleser(f); }
    else if (seite === 'teile') { f.bastler(); teileTesten(f); }
    else if (seite === 'boxtest') { f.bastler(); boxTesten(f); }
    else if (seite === 'einstellen') { boxEinstellen(f); }
    else if (seite === 'ansagen') { systemAnsagen(f); }
    else if (seite === 'usb') { usbHilfe(f); }
    else if (seite === 'pruefen') gesundheit(f);
    else if (seite === 'inhalt') inhaltsliste(f);
    else if (seite === 'allecover') alleCoverDialog(f);
    else if (seite === 'drucker') druckerEinrichten(f);
    else if (seite === 'cover') coverDialog(f, 0, arg ?? '', () => undefined);
    else if (seite === 'kopieren') aufAndereKarte(f);
    else if (seite === 'gruendlich') gruendlichPruefen(f, () => gesundheit(f));
    else if (seite === 'aufbauen') karteAufbauen(f, (arg as any) || 'rebuild');
    else if (seite === 'hilfe') { hilfeSeite(f); if (arg) hilfeSeite(f, arg); }
    else if (seite === 'spezial') { spezialkarten(f); if (arg === 'neu') spezialkarteDialog(f); }
    else if (seite === 'entdecken') { f.stack.set_visible_child_name('entdecken'); if (arg) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => { if (!currentIndex.peek()) return true; if (arg.startsWith('suche=')) searchText.value = arg.slice(6); else quelleOeffnen(f, arg); return false; }); }
    else if (seite === 'firmware') { if (arg) fotoWizard(arg); firmwareAufspielen(f); }
    else if (seite === 'dlg') { f.zeigeFach(2); GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, () => { f._fachAkt?.(arg); return false; }); }
    else if (seite === 'hinzufuegen') hinzufuegen(f);
    else if (seite === 'importieren' || seite === 'uebertragen') {
      // Test: Ordner aus TONUINO_IMPORT wählen, ansehen, bei "uebertragen" auch auf die Karte.
      hinzufuegen(f); if (GLib.getenv('TONUINO_DATEIEN')) f._test.dateien(); else f._test.ordner();
      let los = false;
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
        const st = f._test.stufe();
        if (seite === 'uebertragen' && st === 'review' && !los) { los = true; f._test.los(); const ab = Number(GLib.getenv('TONUINO_ABBRECHEN') ?? 0); if (ab) GLib.timeout_add(GLib.PRIORITY_DEFAULT, ab, () => { printerr('TEST: Abbrechen'); f._test.abbrechen(); return false; }); }
        if ((seite === 'importieren' && st === 'review') || st === 'done') { GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => { printerr('BEREIT'); return false; }); return false; }
        return true;
      });
      return;
    }
    else if (seite === 'sticker') { f.stack.set_visible_child_name('sticker'); if (arg) f.sticker.teil(arg as any); }
    else if (seite === 'pdf') { f.stack.set_visible_child_name('sticker'); GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => { f.sticker.speichern(); return false; }); }
    else if (seite === 'druck') { f.stack.set_visible_child_name('sticker'); f.sticker.drucken(); }
    else if (seite === 'karte') { const ns = karteEinrichten(f, 5); if (arg) { const i = ['reader', 'box', 'qr', 'wifi'].indexOf(arg); f._karte.wegWahl.selected = Math.max(0, i); } }
    else if (seite === 'tastenzettel') { f.bastler(); tastenzettel(f); }
    else if (seite === 'tastensticker') { f.bastler(); tastenSticker(f); }
    else if (seite === 'viele') { if (arg) selectAll(cardItems.value, true); vieleKarten(f); if (arg) f._viele?.(arg); }
    else if (seite === 'wortkarte') { f.stack.set_visible_child_name('sticker'); wortkarteDialog(f); }
    else if (seite === 'anpassen') { f.stack.set_visible_child_name('sticker'); GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, () => { f.stickerAnpassenFuer(Number(arg) || 1); return false; }); }
    else if (seite === 'bogen') { f.stack.set_visible_child_name('sticker'); f.stickerSplit.show_content = true; }
    else if (seite === 'stickerliste') { f.stack.set_visible_child_name('sticker'); f.sticker.teil('sticker'); }
    else if (seite === 'menue') f.menue.popup();
    else if (seite === 'bastler') f.bastler();
    else if (seite === 'loetplan') { f.bastler(); f.nav.push(loetplanSeite(arg, f)); }
    else if (seite === 'einstellungen') einstellungenSeite(f);
    else if (seite === 'werkstatt') f.stack.set_visible_child_name('werkstatt');
    else if (seite === 'hilfe') f.hilfe();
    else if (seite === 'ueber') f.ueber();
    else if (seite === 'umbenennen') f.boxUmbenennen();
    else if (seite === 'name') f.nameAendern(f.regalDaten[0]);
    else if (seite === 'loeschen') f.loeschen(f.regalDaten[0]);
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, /sticker|druck|pdf|karte|tasten/.test(seite) ? 5000 : 1500, () => { const m = (w) => w.measure(Gtk.Orientation.HORIZONTAL, -1)[0]; printerr('BREITE', f.win.get_width(), f.regal.measure(Gtk.Orientation.HORIZONTAL, -1)[1], f.regal.get_first_child()?.measure(Gtk.Orientation.HORIZONTAL, -1), m(f.toast), m(f.split), m(f.regalStack), m(f.seitenleiste), m(f.regal)); printerr('BEREIT'); return false; });
  });
});
// GJS 1.80 (Linux Mint 22, Ubuntu 24.04): Bleibt ein schrittweiser GC mitten im Aufräumen stehen, verwirft GJS jeden
// Rückruf und jeden Klick, bis er fertig ist; und fertig wird er erst durch neue Arbeit in JS. Dann hängt alles
// (Frank 14.11.: Einlesen und Übertragen blieben stehen, „Abbrechen“ ging nicht; in GJS 1.82 behoben).
// Ein voller GC alle 100 ms hält den Speicher so klein, dass kein schrittweiser GC beginnt: im Labor 10 von 10
// Übertragungen ohne Hänger (vorher 5 von 10, mit 1 s ebenso).
// Nur, wenn seit dem letzten Mal gearbeitet wurde: Ein voller GC kostet 15 bis 30 ms, zehnmal je Sekunde waren das
// 16 % eines Kerns, auch wenn niemand etwas tut. Neuer Speicher entsteht nur durch Rechenzeit im Hauptfaden: unter
// 10 ms davon wartet der GC. Zwischen zwei GCs liegen so höchstens 90 + 10 = 100 ms Rechenzeit, nie mehr als vorher.
// Lässt sich die Rechenzeit nicht lesen (NaN), läuft der GC jedes Mal.
const text8 = new TextDecoder();
const rechenzeit = () => { try { return parseInt(text8.decode(GLib.file_get_contents('/proc/self/schedstat')[1])) / 1e6; } catch { return NaN; } };
let beimGc = NaN;
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 90, () => {
  if (rechenzeit() - beimGc < 10) return true;
  System.gc();
  beimGc = rechenzeit();
  return true;
});
app.connect('shutdown', () => ipc.ende?.());
app.run([System.programInvocationName]);

/** Ab Werk an (Frank 01.12.2026); einmal am Tag, beim Start und alle sechs Stunden geprüft. Abschalten in den Einstellungen. */
function neueVersionPruefen(): void {
  if (!/^https:\/\//.test(RELEASES_URL)) return;
  try { if (localStorage.getItem('tonuino-studio:update-check') === null) setUpdateCheck(true); } catch { /* bleibt aus */ }
  const frag = () => { void checkForUpdate({ fetch: (u, i) => (globalThis as any).fetch(u, i) }); return true; };
  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 20, () => { frag(); return false; });
  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 6 * 3600, frag);
}
