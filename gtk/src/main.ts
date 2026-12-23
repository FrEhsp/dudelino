// TonUINO Studio mit GTK 4 und libadwaita (GJS).
// Die Oberfläche ist nur aus GTK-/Adwaita-Bausteinen. Alles andere ist TonUINO Studio 0.7.4:
// der App-Zustand (src/app/state.ts), die Logik (src/core, src/features) und das Rust-Backend als Dienst.
//
//   tonuino-studio-gtk                         normal starten
//   tonuino-studio-gtk --foto SEITE ORDNER     für Bildschirmfotos (ORDNER statt SD-Karte), druckt BEREIT
//   --groesse BxH, --dunkel
// @ts-nocheck
import './shim';
import './leinwand';
import './netz';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import GdkPixbuf from 'gi://GdkPixbuf';
import System from 'system';
import { effect } from '@preact/signals';
import { checkForUpdate, dismissUpdate, pendingUpdate, RELEASES_URL, setUpdateCheck, updateCheck } from '../../src/app/updatecheck';
import { boot, card, platform, profile, rescan, updateCatalog, changeCovers, ejectCard, openVolume, startOverUnreadable, settings, shownMemory, updateSettings, type CardState } from '../../src/app/state';
import { loadMemories, memories, showMemory, closeMemory, forgetMemory, rememberNow, offerRemember, markOffered, answerOffer } from '../../src/app/remembered';
import { writeGuard, CLOSE_RISKS } from '../../src/app/writeguard';
import { buildShelf, trackRows, forgetFolder, folderChanges, type ShelfItem } from '../../src/core/tonuino/catalog';
import { CATALOG_FILE, COVERS_FILE, folderName } from '../../src/core/tonuino/sd';
import { fehlerMeldung, fehlerRegel } from '../../src/core/fehlertext';
import { unreadableNotice } from '../../src/core/tonuino/unreadable';
import { erstellePlattform } from './plattform';
import { arbeitskopieStarten, aufDieKarte, kopieZustand, streitDialog } from './arbeitskopie';
import { beimWeg, seiteMitMerken, wegRaeumen } from './weg';
import { bild } from './pfade';
import { kartenTextur, startkarte } from './startkarte';
import { focusItem } from '../../src/features/sources/state';
import { loetplanSeite } from './loetplan';
import { hinzufuegen } from './hinzufuegen';
import { packDialog } from './hinzuteile';
import { stickerFromCard } from '../../src/features/stickers/content';
import { StickerSeite } from './sticker';
import { wortkarteDialog } from './wortkarte';
import { vieleKarten } from './viele';
import { FONT_NOTICES, PACKAGE_NOTICES } from '../../src/features/help/notices';
import { karteEinrichten } from './karte';
import { tastenzettel, tastenSticker } from './zettel';
import { fachSeite, interpretenPruefen } from './fach';
import { logbuch } from './bastler';
import { kartenleser } from './leser';
import { teileTesten } from './teile';
import { boxTesten } from './boxpruefen';
import { boxEinstellen } from './boxeinstellen';
import { firmwareAufspielen, fotoWizard } from './firmware';
import { systemAnsagen, ansagenInstallieren } from './ansagen';
import { canChangeCard } from '../../src/app/pending';
import { usbHilfe, USB_HELP_TITLE } from './usbhilfe';
import { entdeckenSeite, quelleOeffnen } from './entdecken';
import { alleCoverDialog, coverDialog, textDialog } from './fachdialoge';
import { installAutoCovers, autoCovers } from '../../src/features/covers/autoCovers';
import { spezialkarten, spezialkarteDialog } from './spezialkarten';
import { hilfeSeite } from './hilfe';
import { gesundheit } from './gesundheit';
import { karteAufbauen } from './aufbauen';
import { inhaltsliste } from './inhaltsliste';
import { aufAndereKarte } from './kopieren';
import { gruendlichPruefen } from './gruendlich';
import { bytesDialog } from './mehrkarten';
import { druckerEinrichten } from './ausrichten';
import { hintergrundKnopf, laufendeTitel } from './hintergrund';
import { formatBytes } from '../../src/app/format';
import { dauer } from './eingabe';
import { einstellungenSeite, themaAnwenden } from './einstellungen';
import { setErrorAction, toastItems } from '../../src/ui/components/Toast';
import { canFixOn, FIX_LABEL, fixing, runFix, writeErrorAction, writeNoticeKind, writeNoticeText } from '../../src/features/box/writeAccess';
import { withoutBoxHint } from '../../src/features/box/writeDenied';
import { cardItems, selectAll, setSelected } from '../../src/features/cards/items';
import { currentIndex, searchText } from '../../src/features/sources/state';
import { setEncoderWorkerFactory } from '../../src/core/audio/encode';
import { encoderProzess } from './encoderprozess';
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

export const VERSION = '0.5.10';
(globalThis as any).__VERSION = VERSION;

const CSS = `
/* Leiste gleitet breit erst über das Regal (leisteAuf): dabei nicht abdunkeln, sonst blitzt es beim Festmachen. */
.leiste-gleitet > dimming { background-color: transparent; }
/* Entdecken: graue Zeilen größer und kräftiger (Frank 15.11.). */
.lesbar label.subtitle, .lesbar .description { font-size: 1rem; }
.lesbar label.subtitle, .lesbar label.dim-label, .lesbar .description { opacity: 0.78; }
.lesbar label.caption, .lesbar .caption label { font-size: 0.9rem; }
/* Zuletzt angeklickter Titel bleibt markiert (Frank 14.11.). */
row.titel-gewaehlt { background-color: alpha(@accent_bg_color, 0.14); }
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
`;
const CSS_DUNKEL = '@define-color accent_color #b98ad6;';

/** Bild mit fester natürlicher Größe (sonst nimmt GTK die Pixelgröße). */
const Bild = GObject.registerClass(class Bild extends Gtk.Picture {
  _init(params: any) {
    const { breite, hoehe, ...rest } = params;
    // Feste Größe heißt auch: nicht strecken (sonst schnitt COVER quadratische CD-Cover in Kacheln breit ab, Frank 13.11.).
    super._init({ can_shrink: true, content_fit: Gtk.ContentFit.COVER, overflow: Gtk.Overflow.HIDDEN, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, ...rest });
    this._b = breite; this._h = hoehe;
  }
  vfunc_measure(o: Gtk.Orientation) { const n = o === Gtk.Orientation.HORIZONTAL ? this._b : this._h; return [n, n, -1, -1]; }
});
export const festesBild = (params: any, breite: number, hoehe: number) => new Bild({ ...params, breite, hoehe });

export const nr2 = (n: number) => String(n).padStart(2, '0');
const minuten = dauer;
const zeit = (s?: number) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');
export const FARBEN = ['#c0392b', '#2e86c1', '#d68910', '#239b56', '#7d3c98', '#ca6f1e', '#17a589', '#a93226'];
// Englische Fehler aus GLib, GStreamer und dem Dienst auf Deutsch (Kern: fehlertext.ts).
export const fehlerText = (e: any) => fehlerMeldung(e);

function textur(bytes?: Uint8Array) {
  if (!bytes) return null;
  try { return Gdk.Texture.new_from_bytes(new GLib.Bytes(bytes)); } catch { return null; }
}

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
  let tex = null;
  try {
    const strom = Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(bytes));
    tex = Gdk.Texture.new_for_pixbuf(GdkPixbuf.Pixbuf.new_from_stream_at_scale(strom, kante, kante, true, null));
  } catch { tex = textur(bytes); }
  kleineCover.set(schluessel, tex);
  if (kleineCover.size > 300) kleineCover.delete(kleineCover.keys().next().value);
  return tex;
}

/** Was bei einer Sache noch zu tun ist, in einem kurzen Satz. Leer: nichts. */
function zuTun(s: ShelfItem): string | null {
  const c = card.peek();
  if (c?.scan?.interruptedTransfers?.includes(s.number)) return 'Übertragung abgebrochen';
  // Namensliste nicht lesbar: dafür steht oben ein Banner, nicht 47-mal dieselbe Zeile (Audit 0.4.5, A11).
  if (s.state === 'unknown' && c?.unreadable?.includes('tonuino-studio.json')) return null;
  if (s.state === 'unknown') return 'Mit einem anderen Programm kopiert';
  if (s.state === 'missing') return 'Ordner fehlt auf der SD-Karte';
  if (s.state === 'changed' && s.folder && s.entry) {
    const c = folderChanges(s.folder, s.entry);
    if (c.missing.length === 1) return `Titel ${parseInt(c.missing[0].file)} nicht mehr auf der SD-Karte`;
    if (c.missing.length) return `${c.missing.length} Titel nicht mehr auf der SD-Karte`;
    if (c.added.length) return (c.added.length === 1 ? '1 neuer Titel, noch ohne Namen' : `${c.added.length} neue Titel, noch ohne Namen`);
    return 'Titel wurden ausgetauscht';
  }
  return null;
}

/** Abspiel-Knopf: Symbol und Tooltip passen zusammen (Audit R1 K7). */
function knopfZeigt(k: any, spielt: boolean) { if (!k) return; k.icon_name = spielt ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic'; k._tipp ??= k.tooltip_text ?? 'Anhören'; k.tooltip_text = spielt ? 'Anhalten' : k._tipp; }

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
    // Neue Version (Frank 01.12.2026: „Ja, Hinweis ab Werk an“): eine Zeile oben, „Ansehen“ öffnet die Seite und schließt die Zeile.
    const neuBanner = new Adw.Banner({ revealed: false, button_label: 'Ansehen' });
    neuBanner.connect('button-clicked', () => {
      const r = pendingUpdate(updateCheck.peek(), VERSION);
      if (!r) return;
      new Gtk.UriLauncher({ uri: r.url }).launch(this.win, null, null);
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
    fixing.subscribe((an) => { if (an) this.stoppe(true); });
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
    this.nav.connect('popped', (_n, p) => wegRaeumen(p));
    // Hauptmenü (mit Hilfe) auch auf Unterseiten (Audit 0.4.5, C2.6).
    this.nav.connect('pushed', () => {
      const seite = this.nav.get_visible_page();
      if (!seite || seite._mitMenue || seite.tag === 'start') return;
      seite._mitMenue = true;
      const suche = (w, tiefe = 0) => { if (!w || tiefe > 6) return null; if (w instanceof Adw.HeaderBar) return w; for (let k = w.get_first_child(); k; k = k.get_next_sibling()) { const t = suche(k, tiefe + 1); if (t) return t; } return null; };
      const hb = suche(seite.child);
      if (hb && hb.show_end_title_buttons) hb.pack_end((seite._menueKnopf = new Gtk.MenuButton({ icon_name: 'open-menu-symbolic', menu_model: this.menue.menu_model, tooltip_text: 'Hauptmenü', visible: !this.schmal })));
    });
    this.nav.add(new Adw.NavigationPage({ child: tv, title: 'Dudelino', tag: 'start' }));
    this.toast = new Adw.ToastOverlay({ child: this.nav, css_classes: ['toast-hoch'] });
    win.set_content(this.toast);

    const bp2 = Adw.Breakpoint.new(Adw.BreakpointCondition.parse('max-width: 1100sp'));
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
    const unterMenues = (an: boolean) => { this.schmal = !an; for (const l of this.fuerTonuino) l.visible = an; const st = this.nav.navigation_stack; for (let i = 0; i < (st?.get_n_items() ?? 0); i++) { const p = st.get_item(i); if (p?._menueKnopf) p._menueKnopf.visible = an; } };
    bp.connect('apply', () => { this.toast.add_css_class('toast-hoch-schmal'); unterMenues(false); });
    bp.connect('unapply', () => { this.toast.remove_css_class('toast-hoch-schmal'); unterMenues(true); });
    win.add_breakpoint(bp);
    // Sehr breit: die Fächer selbst eine Stufe größer (Cover, Schrift), damit das Regal nicht leer wirkt (Audit R2 B1).
    const bpGross = Adw.Breakpoint.new(Adw.BreakpointCondition.parse('min-width: 1800sp'));
    const regalGross = (an: boolean) => { this.grossesRegal = an; const c = card.peek(); if (c?.status === 'ready') this.zeige(c); };
    bpGross.add_setter(this.regalClamp, 'maximum-size', 1700);
    bpGross.add_setter(this.regalClamp, 'tightening-threshold', 1700);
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
    // Die Meldung nur auf „Meine Box“ und den Hauptseiten, nicht auf Unterseiten wie „Tasten beschriften“ (Audit R2 Werkstatt 16):
    // sonst kommt sie, sobald man dorthin zurückkehrt.
    let coverWartet = false, coverToast = null;
    const coverMeldung = () => {
      if (this.nav.get_visible_page()?.tag !== 'start') { coverWartet = true; return; }
      coverWartet = false;
      const n = autoCovers.value.proposals.size;
      if (!n) return;
      const t = new Adw.Toast({ title: n === 1 ? 'Ein Cover gefunden' : `Cover für ${n} Ordner gefunden`, button_label: 'Ansehen', timeout: 10, use_markup: false });
      t.connect('button-clicked', () => { coverToast = null; alleCoverDialog(this); });
      t.connect('dismissed', () => { if (coverToast === t) coverToast = null; });
      coverToast = t;
      this.toast.add_toast(t);
    };
    // Weg von „Meine Box“, solange die Meldung steht: sie geht mit und kommt beim Zurückkehren wieder.
    this.nav.connect('notify::visible-page', () => {
      if (this.nav.get_visible_page()?.tag !== 'start') { if (coverToast) { const t = coverToast; coverToast = null; coverWartet = true; t.dismiss(); } return; }
      if (coverWartet) coverMeldung();
    });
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
        this.zeige({ status: 'ready', scan: r.scan, catalog: r.catalog, covers, volume: { label: r.memory.name, id: 'gemerkt:' + r.memory.id }, gemerkt: r });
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
    if (!c) { this.regalStack.set_visible_child_name('leer'); this.leisteAuf(false); this.knopfUnten.sensitive = false; return; }
    if (c.status === 'scanning') {
      this.liesText.label = c.progress ? `${c.progress.done} von ${c.progress.total} Ordnern` : '';
      this.regalStack.set_visible_child_name('liest');
      return;
    }
    if (c.status === 'error') {
      this.fehlerSeite.description = c.error ?? '';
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
    if (gemerkt) this.gemerktBanner.title = `Gemerkter Stand vom ${GLib.DateTime.new_from_unix_local(Math.floor(gemerkt.memory.at / 1000)).format('%d.%m.%Y')}`;
    const name = c.catalog?.name || c.volume.label;
    this.boxName.label = name;
    const regal = (this.regalDaten = buildShelf(c.scan, c.catalog ?? null));
    const sachen = regal.filter((s) => s.state !== 'missing');
    // Wie voll die SD-Karte ist (Audit 0.4.5, D1): Zahl und Balken.
    const frei = c.info?.freeBytes, gesamt = c.info?.totalBytes;
    const freieOrdner = 99 - sachen.length;
    this.anzahl.label = [`${sachen.length} Ordner`, freieOrdner <= 10 ? (freieOrdner > 0 ? `noch ${freieOrdner} Ordner frei` : 'kein Ordner mehr frei') : '', !gemerkt && frei !== undefined ? `${formatBytes(frei)} frei` : ''].filter(Boolean).join(' · ');
    this.fuellstand.visible = !gemerkt && !!gesamt && frei !== undefined;
    if (this.fuellstand.visible) { this.fuellstand.value = Math.min(1, Math.max(0, 1 - frei / gesamt)); this.fuellstand.tooltip_text = `${formatBytes(gesamt - frei)} von ${formatBytes(gesamt)} belegt`; }
    let css = '';
    for (const s of regal) css += `.kante-${s.number} { background-color: ${s.entry?.color ?? FARBEN[s.number % FARBEN.length]}; }\n`;
    this.cssFarben.load_from_string(css);
    let k;
    // Nur neu bauen, wenn sich am Regal etwas geändert hat: ein Neulesen beim Zurückkommen ins Fenster
    // soll offene Menüs und den Fokus nicht wegwerfen.
    const regalSchluessel = JSON.stringify([this.listenAnsicht, !!this.grossesRegal, regal], (_k, v) => (v instanceof Uint8Array ? v.length : v)) + [...c.covers].map(([u, b]) => `${u}:${b?.length}`).join();
    if (regalSchluessel !== this._regalSchluessel || !this.regal.get_first_child()) {
    this._regalSchluessel = regalSchluessel;
    while ((k = this.regal.get_first_child())) this.regal.remove(k);
    this.regal.max_children_per_line = this.listenAnsicht ? 1 : 6;
    this.regal.row_spacing = this.listenAnsicht ? 6 : 14;
    for (const s of regal) this.regal.append(this.fach(s, c));
    }
    // Offenes Fach bleibt markiert, auch nach „Als Liste“ / „Als Kacheln“ (Audit 0.4.9, N6).
    for (let i = 0, k; this.offenesFach && (k = this.regal.get_child_at_index(i)); i++) if (k._nr === this.offenesFach) { this.regal.select_child(k); break; }

    void interpretenPruefen(c);
    const offen: any[] = regal.map((s) => [s, zuTun(s)] as const).filter(([, t]) => t);
    // Ein Ordner ohne Namen heißt „Ordner 48“, nicht „48 Ordner 48“ (Audit R3 nach 4).
    const zeilenTitel = (s) => (s.title === `Ordner ${nr2(s.number)}` ? s.title : `${nr2(s.number)} ${s.title}`);
    this.zutunSeite.remove(this.zutunGruppe);
    this.zutunGruppe = new Adw.PreferencesGroup();
    if (!offen.length) this.zutunGruppe.add(this.zutunGruppe._alles = new Adw.ActionRow({ title: 'Alles erledigt' }));
    for (const [s, t] of offen) {
      const r = new Adw.ActionRow({ title: zeilenTitel(s), subtitle: t, activatable: true, use_markup: false, subtitle_lines: 0 });
      r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] }));
      r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' })); r.connect('activated', () => this.zeigeFach(s.number, true));
      this.zutunGruppe.add(r);
    }
    // Was der Gesundheitscheck als Fehler meldet (wie „Noch zu tun“ in 0.7.4), soweit oben nicht schon ein Fach steht.
    const schonDa = new Set(offen.map(([s]) => s.number));
    const fehler = (c.report?.issues ?? []).filter((i) => i.severity === 'error' && !(i.folder !== undefined && schonDa.has(i.folder)));
    for (const i of fehler) {
      const s = i.folder !== undefined ? regal.find((x) => x.number === i.folder) : undefined;
      const r = new Adw.ActionRow({ title: s ? zeilenTitel(s) : i.title, subtitle: s ? i.title.replace(/^[^:]*:\s*/, '') : '', activatable: true, use_markup: false, title_lines: 0, subtitle_lines: 0 });
      r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] }));
      r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
      r.connect('activated', () => gesundheit(this, i.fix ? i : undefined));
      this.zutunGruppe.add(r);
    }
    if (fehler.length && !offen.length) this.zutunGruppe.remove(this.zutunGruppe._alles);
    offen.push(...fehler.map((i) => [null, i]));
    this.zutunSeite.add(this.zutunGruppe);
    this.zutunLabel.label = `${offen.length} noch zu tun`;
    // „Noch zu tun“ ist eine Zeile über dem Regal, keine feste Spalte (Audit 10.11.): das Regal behält den Platz.
    this.zutunZeile.visible = offen.length > 0 && !gemerkt;
    const einrichten = !gemerkt && (c.scan?.kind === 'empty' || (c.scan?.kind === 'foreign' && !c.catalogOnCard));
    if (einrichten) this.einrichtenZeigen(c);
    this.leerKarte.title = name;
    this.regalStack.set_visible_child_name(einrichten ? 'einrichten' : sachen.length ? 'regal' : 'leerKarte');
    if (this.offenesFach && regal.some((s) => s.number === this.offenesFach)) {
      // Nur neu bauen, wenn sich an diesem Ordner etwas geändert hat und nichts Ungespeichertes drin ist (Audit 2, 1.5).
      const alt = this.seitenleiste.get_child_by_name('fach');
      // Ungespeichertes in einem Ordner, der sich inzwischen geändert hat (angehängt, andere Karte): verwerfen und neu bauen (Audit 0.4.9, N2).
      if (alt?._haengt?.() && alt?._veraltet?.()) alt._neuEinlesen();
      else if (!alt?._haengt?.() && this.fachSchluessel(this.offenesFach) !== alt?._schluessel) this.zeigeFach(this.offenesFach);
      else alt?._texte?.(card.value?.catalog?.folders[folderName(this.offenesFach)]);
    }
    else if (this.offenesFach) this.fachZu();
  }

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
    } else {
      const text = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 3, margin_start: 12, margin_end: 12, margin_top: 10, margin_bottom: 10, hexpand: true });
      text.append(new Gtk.Label({ label: s.title, xalign: 0, wrap: true, wrap_mode: Pango.WrapMode.WORD_CHAR, lines: 3, ellipsize: 3, width_chars: 10, max_width_chars: zeichen, css_classes: [gross ? 'title-4' : 'heading'] }));
      if (s.entry?.artist) text.append(new Gtk.Label({ label: s.entry.artist, xalign: 0, ellipsize: 3, width_chars: 8, max_width_chars: zeichen, css_classes: gross ? [] : ['caption'] }));
      text.append(new Gtk.Label({ label: meta, xalign: 0, vexpand: true, valign: Gtk.Align.END, ellipsize: 3, width_chars: 8, max_width_chars: zeichen, css_classes: gross ? ['dim-label'] : ['caption', 'dim-label'] }));
      karte.append(text);
    }
    karte.update_property([Gtk.AccessibleProperty.LABEL], [`${nr2(s.number)} ${s.title}`]);
    const kind = new Gtk.FlowBoxChild({ child: karte, width_request: liste ? -1 : gross ? 340 : 290 });
    kind._nr = s.number;
    // Doppelklick: das Album ab dem ersten Titel abspielen, wie die Box (Frank 14.11.).
    if (s.state !== 'missing') {
      const doppel = new Gtk.GestureClick({ button: Gdk.BUTTON_PRIMARY });
      doppel.connect('pressed', (_g, n) => { if (n === 2) this.spieleAlbum(s.number); });
      kind.add_controller(doppel);
      // Rechtsklick: Menü zum Bearbeiten (Frank 14.11.), die Leiste des Ordners geht dabei auf.
      const rechts = new Gtk.GestureClick({ button: Gdk.BUTTON_SECONDARY });
      rechts.connect('pressed', (_g, _n, x, y) => this.albumMenue(kind, s.number, x, y));
      kind.add_controller(rechts);
      const lang = new Gtk.GestureLongPress({ touch_only: true });
      lang.connect('pressed', (_g, x, y) => this.albumMenue(kind, s.number, x, y));
      kind.add_controller(lang);
    }
    kind._suche = [nr2(s.number), s.title, s.entry?.artist, ...(s.entry?.tracks ?? []).map((t: any) => t?.title)].filter(Boolean).join(' ').toLocaleLowerCase('de');
    return kind;
  }

  baueRegal() {
    this.split = new Adw.OverlaySplitView({ sidebar_position: Gtk.PackType.END, min_sidebar_width: 320, max_sidebar_width: 400, sidebar_width_fraction: 0.26 });
    this.regalStack = new Gtk.Stack({ transition_type: Gtk.StackTransitionType.CROSSFADE, hhomogeneous: false });

    // Erst zeigen, wenn die Startkarte gewählt ist: sonst blitzt vorher das alte Logo auf (Frank 15.11.).
    const leer = new Adw.StatusPage({ title: '', description: '' });
    const altesLogo = () => { leer.set_paintable(Gdk.Texture.new_from_filename(bild('logo-gross.png'))); leer.title = 'Keine SD-Karte'; };
    const kn = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER });
    // Startkarte groß über dem Titel: die Seite zeigt dann Karte, Titel des Covers, „Keine SD-Karte“.
    kn.opacity = 0;
    void startkarte().then((k) => {
      kn.opacity = 1;
      const t = k && kartenTextur(k, 500);
      if (!t) { altesLogo(); return; }
      leer.set_paintable(null); leer.title = '';
      const kopfteil = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, halign: Gtk.Align.CENTER, margin_bottom: 24 });
      const bildK = festesBild({ paintable: t, content_fit: Gtk.ContentFit.CONTAIN, css_classes: ['startkarte'], tooltip_text: k.tipp ?? null }, 250, 157);
      if (k.quelle) {
        // Entdecken-Cover: ein Klick öffnet die Empfehlung.
        const klick = new Gtk.GestureClick();
        klick.connect('released', () => { this.stack.set_visible_child_name('entdecken'); if (k.folge) focusItem.value = { entry: k.quelle, key: k.folge }; quelleOeffnen(this, k.quelle); });
        bildK.add_controller(klick);
        bildK.set_cursor_from_name('pointer');
        bildK.tooltip_text = k.titel ?? null;
      }
      kopfteil.append(bildK);
      if (k.titel) kopfteil.append(new Gtk.Label({ label: k.titel, css_classes: ['caption', 'dim-label'], ellipsize: 3, max_width_chars: 40 }));
      kopfteil.append(new Gtk.Label({ label: 'Keine SD-Karte', css_classes: ['title-1'], margin_top: 30 }));
      kn.prepend(kopfteil);
    });
    kn.append(new Gtk.Button({ label: 'SD-Karte öffnen …', css_classes: ['suggested-action', 'pill'], action_name: 'win.oeffnen' }));
    kn.append(new Gtk.Button({ label: 'Ohne SD-Karte Sticker drucken', css_classes: ['flat'], action_name: 'win.sticker' }));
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

    const inhalt = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 18, margin_start: 24, margin_end: 24, margin_top: 18, margin_bottom: 24 });
    const kopf = new Gtk.Box({ spacing: 12 });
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
    const mb = new Gtk.MenuButton({ icon_name: 'view-more-symbolic', css_classes: ['flat', 'circular'], valign: Gtk.Align.CENTER, tooltip_text: 'Mehr zur Box' });
    const m = new Gio.Menu();
    const teil = (eintraege) => { const t = new Gio.Menu(); for (const [l, a] of eintraege) t.append(l, a); m.append_section(null, t); };
    // Nur was Eltern an der Box brauchen; die SD-Karten-Werkzeuge stehen in der Werkstatt (Audit 0.4.5, C2.6).
    teil([['Box umbenennen …', 'win.umbenennen'], ['Neu einlesen', 'win.neulesen']]);
    teil([['SD-Karte sichern …', 'win.karte_sichern'], ['SD-Karte prüfen …', 'win.pruefen'], ['Fehlende Cover suchen …', 'win.alle_cover'], ['Reihe in einen Ordner packen …', 'win.packen']]);
    teil([['Andere SD-Karte …', 'win.oeffnen'], ['SD-Karte auswerfen', 'win.auswerfen']]);
    mb.set_menu_model(m);
    this.boxMenue = mb;
    name.append(mb);
    name.append(ansicht);
    tt.append(name);
    this.anzahl = new Gtk.Label({ xalign: 0, css_classes: ['dim-label'] });
    const zeile = new Gtk.Box({ spacing: 10 });
    zeile.append(this.anzahl);
    this.fuellstand = new Gtk.LevelBar({ min_value: 0, max_value: 1, width_request: 120, valign: Gtk.Align.CENTER, visible: false });
    this.fuellstand.add_offset_value('full', 0.97);
    zeile.append(this.fuellstand);
    tt.append(zeile);
    kopf.append(tt);
    this.knopfOben = new Gtk.Button({ label: 'Titel hinzufügen', css_classes: ['suggested-action', 'pill'], valign: Gtk.Align.CENTER, action_name: 'win.hinzufuegen' });
    kopf.append(this.knopfOben);
    inhalt.append(kopf);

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
    this.regalSuche = new Gtk.SearchEntry({ placeholder_text: 'Name, Interpret oder Titel', hexpand: true });
    const sucheBar = (this.regalSucheBar = new Gtk.SearchBar({ child: new Adw.Clamp({ maximum_size: 480, child: this.regalSuche }), show_close_button: false }));
    sucheBar.connect_entry(this.regalSuche);
    this.regalSuche.connect('search-changed', () => this.regal.invalidate_filter());
    sucheBar.connect('notify::search-mode-enabled', () => { if (!sucheBar.search_mode_enabled) { this.regalSuche.text = ''; this.regal.invalidate_filter(); } });
    inhalt.append(sucheBar);
    this.sucheKnopf.bind_property('active', sucheBar, 'search-mode-enabled', GObject.BindingFlags.BIDIRECTIONAL);
    this.regalLeer = new Gtk.Label({ label: 'Nichts gefunden', css_classes: ['dim-label'], visible: false, margin_top: 24 });
    this.regal = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.SINGLE, homogeneous: true, column_spacing: 14, row_spacing: 14, min_children_per_line: 1, max_children_per_line: 6, activate_on_single_click: true, valign: Gtk.Align.START });
    this.regal.connect('child-activated', (_f, kind) => this.zeigeFach(kind._nr, true));
    // Tab betritt und verlässt das Regal, Pfeile bewegen darin (Audit R1 K8): nicht 47-mal Tab bis zur Leiste.
    const regalTab = new Gtk.EventControllerKey({ propagation_phase: Gtk.PropagationPhase.CAPTURE });
    regalTab.connect('key-pressed', (_c, key, _code, mods) => {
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
    this.regal.set_filter_func((kind) => {
      const q = this.regalSuche.text.trim().toLocaleLowerCase('de');
      return !q || (kind._suche ?? '').includes(q);
    });
    this.regalSuche.connect('search-changed', () => {
      let n = 0;
      const q = this.regalSuche.text.trim().toLocaleLowerCase('de');
      for (let i = 0, k; (k = this.regal.get_child_at_index(i)); i++) if (!q || (k._suche ?? '').includes(q)) n++;
      this.regalLeer.visible = n === 0 && !!this.regalSuche.text.trim();
    });
    // „Nichts gefunden“ gleich unter dem Suchfeld, nicht am Fensterrand (Audit 0.4.9, Layout N3).
    inhalt.append(this.regalLeer);
    inhalt.append(this.regal);
    // Dateien aufs Regal ziehen öffnet „Titel hinzufügen“ mit ihnen (wie 0.7.4).
    const dt = Gtk.DropTarget.new(Gdk.FileList, Gdk.DragAction.COPY);
    dt.connect('drop', (_t, v) => { if (card.value?.status !== 'ready' || card.value?.gemerkt) return false; hinzufuegen(this, undefined, v.get_files().map((f) => f.get_path()).filter(Boolean)); return true; });
    inhalt.add_controller(dt);
    const haupt = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
    // Nicht lesbar: „Neu einlesen“ allein half nie (Audit R2 Titel 2). Der Knopf bietet beides an: neu einlesen oder neu anlegen.
    this.lesBanner = new Adw.Banner({ revealed: false, use_markup: false, button_label: 'Reparieren …' });
    this.lesBanner.connect('button-clicked', () => void this.lesbarMachen());
    haupt.append(this.lesBanner);
    this.gemerktBanner = new Adw.Banner({ revealed: false, use_markup: false, button_label: 'Schließen' });
    this.gemerktBanner.connect('button-clicked', () => closeMemory());
    haupt.append(this.gemerktBanner);
    // Die Arbeitskopie auf dem PC (arbeitskopie.ts): was sie tut, und was auf die Karte wartet.
    const kopieBanner = new Adw.Banner({ revealed: false, use_markup: false });
    kopieBanner.connect('button-clicked', () => { const z = kopieZustand.peek(); if (z?.was === 'karte') void aufDieKarte(); else if (z?.was === 'streit') streitDialog(); });
    effect(() => { const z = kopieZustand.value; kopieBanner.revealed = !!z; if (z) { kopieBanner.title = z.text; kopieBanner.button_label = z.knopf ?? null; } });
    haupt.append(kopieBanner);
    this.regalInhalt = inhalt;
    // Auf großen Schirmen mittig und begrenzt breit (Audit 0.5.4, M2): vier breitere Fächer statt sechs schmaler am linken Rand.
    const regalClamp = (this.regalClamp = new Adw.Clamp({ maximum_size: 1500, tightening_threshold: 1500, child: inhalt }));
    haupt.append((this.regalRoll = new Gtk.ScrolledWindow({ vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER, child: regalClamp })));
    this.knopfUnten = new Gtk.Button({ label: 'Titel hinzufügen', css_classes: ['suggested-action', 'pill'], visible: false, margin_start: 18, margin_end: 18, margin_top: 6, margin_bottom: 10, action_name: 'win.hinzufuegen' });
    haupt.append(this.knopfUnten);
    this.regalStack.add_named(haupt, 'regal');

    const leerKarte = (this.leerKarte = new Adw.StatusPage({ icon_name: 'folder-music-symbolic', description: 'Noch nichts drauf' }));
    const lb = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER });
    lb.append(new Gtk.Button({ label: 'Titel hinzufügen', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.CENTER, action_name: 'win.hinzufuegen' }));
    lb.append(new Gtk.Button({ label: 'Sicherung zurückspielen …', css_classes: ['flat'], halign: Gtk.Align.CENTER, action_name: 'win.zurueckspielen' }));
    leerKarte.set_child(lb);
    this.regalStack.add_named(leerKarte, 'leerKarte');
    this.regalStack.add_named(this.baueEinrichten(), 'einrichten');

    this.split.set_content(this.regalStack);
    this.seitenleiste = new Gtk.Stack({ transition_type: Gtk.StackTransitionType.CROSSFADE, hhomogeneous: false });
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
    this.split.set_sidebar(this.seitenleiste);
    const leisteEsc = new Gtk.EventControllerKey();
    leisteEsc.connect('key-pressed', (_c, key) => key === Gdk.KEY_Escape && this.leisteZu());
    this.seitenleiste.add_controller(leisteEsc);
    this.leisteAuf(false);
    this.split.collapsed = true;
    return this.split;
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
      try {
        await updateCatalog((k) => { k.name = this.einrichtName.text.trim() || 'Meine TonUINO-Box'; k.profile = settings.value.profile; });
        if (mitAnsagen) {
          this.einrichtBalken.visible = true;
          await ansagenInstallieren(this, false, (p) => {
            if (p.kind === 'download') { this.einrichtBalken.text = p.total ? `Ansagen laden: ${formatBytes(p.received)} von ${formatBytes(p.total)}` : 'Ansagen laden …'; this.einrichtBalken.fraction = p.total ? p.received / p.total : 0; }
            else { this.einrichtBalken.text = `Ansagen aufspielen: ${p.done} von ${p.total}`; this.einrichtBalken.fraction = p.total ? p.done / p.total : 0; }
          });
        }
        else await rescan();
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
  /** Rechtsklick-Menü auf einer Album-Kachel: öffnet die Leiste und bietet, was dort geht. */
  albumMenue(kind, nr: number, x: number, y: number) {
    if (GLib.getenv('TONUINO_DEBUG')) printerr(`TEST: albumMenue ${nr}`);
    const fach = () => this.seitenleiste.get_child_by_name('fach');
    const feld = (titel: string) => { const such = (w) => { for (let k = w?.get_first_child(); k; k = k.get_next_sibling()) { if (k instanceof Adw.EntryRow && k.title === titel) return k; const t = such(k); if (t) return t; } return null; }; const f = such(fach()); if (f) { f.grab_focus(); f.select_region?.(0, -1); } };
    const g = new Gio.SimpleActionGroup();
    // Erst beim Wählen geht die Leiste des Ordners auf (sonst bricht das Regal um und das Menü verliert seinen Platz).
    const a = (name: string, tun: () => void, leiste = true) => { const ac = new Gio.SimpleAction({ name }); ac.connect('activate', () => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (leiste && this.offenesFach !== nr) this.zeigeFach(nr); GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { tun(); return false; }); return false; })); g.add_action(ac); };
    a('abspielen', () => this.spieleAlbum(nr), false);
    a('name', () => feld('Name'));
    a('interpret', () => feld('Interpret oder Autor'));
    a('cover', () => fach()?.activate_action('fach.cover', null));
    a('infosneu', () => fach()?.activate_action('fach.infosneu', null));
    a('karte', () => this.win.activate_action('karte', null));
    a('sticker', () => fach()?.activate_action('fach.stickerdruck', null));
    a('loeschen', () => fach()?.activate_action('fach.loeschen', null));
    kind.insert_action_group('album', g);
    const m = new Gio.Menu();
    const t1 = new Gio.Menu(); t1.append('Abspielen', 'album.abspielen'); m.append_section(null, t1);
    const t2 = new Gio.Menu(); t2.append('Name ändern', 'album.name'); t2.append('Interpret ändern', 'album.interpret'); t2.append('Cover ändern …', 'album.cover'); t2.append('Infos neu suchen …', 'album.infosneu'); m.append_section(null, t2);
    const t3 = new Gio.Menu(); t3.append('Karte einrichten', 'album.karte'); t3.append('Sticker drucken', 'album.sticker'); m.append_section(null, t3);
    const t4 = new Gio.Menu(); t4.append('Löschen …', 'album.loeschen'); m.append_section(null, t4);
    // Ein Popover braucht ein Elternteil, das es auch zeigt: ein unsichtbarer Menüknopf in der Kachel.
    if (!kind._menueKnopf) {
      const alt = kind.get_child();
      const ov = new Gtk.Overlay();
      kind.set_child(ov); ov.set_child(alt);
      const mk = new Gtk.MenuButton({ halign: Gtk.Align.START, valign: Gtk.Align.START, opacity: 0, can_target: false, can_focus: false, width_request: 1, height_request: 1 });
      ov.add_overlay(mk);
      kind._menueKnopf = mk;
    }
    const mk = kind._menueKnopf;
    mk.set_menu_model(m);
    const pop = mk.get_popover();
    pop.has_arrow = false;
    const [ok, px, py] = kind.translate_coordinates(mk, x, y);
    const r = new Gdk.Rectangle(); r.x = Math.round(ok ? px : x); r.y = Math.round(ok ? py : y); r.width = 1; r.height = 1;
    pop.set_pointing_to(r);
    mk.popup();
  }

  zeigeFach(nr: number, fokus = false) {
    const s = this.regalDaten.find((x) => x.number === nr);
    if (!s || !card.value) return;
    const alt = this.seitenleiste.get_child_by_name('fach');
    // Ungespeicherte Reihenfolge: erst fragen, dann wechseln (Audit 0.4.8, F7).
    if (alt && this.offenesFach !== nr && alt._verlassen?.(() => this.zeigeFach(nr))) return;
    // Dasselbe Fach neu: dort weiterlesen, wo man war (Audit 0.4.5, A3).
    const rollen = alt && this.offenesFach === nr ? alt._rollen?.() : 0;
    this.offenesFach = nr;
    if (alt) { wegRaeumen(alt); this.seitenleiste.remove(alt); }
    const seite = fachSeite(this, s, card.value);
    seite._schluessel = this.fachSchluessel(nr);
    if (rollen) seite._rollenAuf?.(rollen);
    this.seitenleiste.add_named(seite, 'fach');
    this.seitenleiste.set_visible_child_name('fach');
    this.leisteAuf(true);
    for (let i = 0, k; (k = this.regal.get_child_at_index(i)); i++) if (k._nr === nr) this.regal.select_child(k);
    // Die Leiste macht das Regal schmaler, es bricht neu um: die gewählte Kachel im Bild halten (Audit R2 Titel 10).
    if (!alt && !this.engSplit) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 450, () => { this.kachelZeigen(nr); return false; });
    // Geöffnet per Klick, Enter oder „Noch zu tun“: Fokus in die Leiste, auf „Karte einrichten“ (Audit R1 K3).
    if (fokus) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
      const finde = (w) => { for (let k = w?.get_first_child(); k; k = k.get_next_sibling()) { if (k instanceof Gtk.Button && k.action_name === 'win.karte' && k.get_mapped()) return k; const t = finde(k); if (t) return t; } return null; };
      if (this.seitenleiste.get_child_by_name('fach') === seite && !finde(seite)?.grab_focus()) seite.child_focus(Gtk.DirectionType.TAB_FORWARD);
      return false;
    });
  }

  engSplit = false;
  fuerTonuino: Gtk.Label[] = [];
  _leisteUhr = 0;
  _leisteZugabe = 0;
  /**
   * Leiste ein- oder ausblenden, weich (Frank 14.11.: „sehr ruppig“). Breit gleitet sie erst über das Regal und wird dann
   * daneben festgemacht: so bricht das Regal einmal um statt in jedem Bild der Bewegung. Zu: erst lösen, dann hinausgleiten.
   */
  leisteAuf(an: boolean) {
    const s = this.split;
    if (this._leisteUhr) { GLib.source_remove(this._leisteUhr); this._leisteUhr = 0; }
    if (this.engSplit) { s.remove_css_class('leiste-gleitet'); s.show_sidebar = an; return; }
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
    const breit = Math.min(400, Math.max(320, Math.round(s.get_width() * s.sidebar_width_fraction))) + this._leisteZugabe;
    s.max_sidebar_width = breit;
    if (GLib.getenv('TONUINO_DEBUG')) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => { printerr(`DBG leiste gleitet ${this.seitenleiste.get_width()}`); return GLib.SOURCE_REMOVE; });
    this._leisteUhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 320, () => {
      this._leisteUhr = 0;
      s.max_sidebar_width = 400;
      if (!this.engSplit && s.show_sidebar) {
        s.collapsed = false;
        // Wie breit sie festgemacht wirklich ist (Ränder), fürs nächste Mal merken.
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => { const w = this.seitenleiste.get_width(); if (w > 0 && !s.collapsed) this._leisteZugabe = w - Math.min(400, Math.max(320, Math.round(s.get_width() * s.sidebar_width_fraction))); if (GLib.getenv('TONUINO_DEBUG')) printerr(`DBG leiste fest ${w} zugabe ${this._leisteZugabe}`); return GLib.SOURCE_REMOVE; });
      }
      return GLib.SOURCE_REMOVE;
    });
  }
  /** Nach einem Wechsel zwischen schmal und breit: wie zuvor beim Umschalten von „collapsed“. */
  leisteLage() {
    const s = this.split;
    if (this._leisteUhr) { GLib.source_remove(this._leisteUhr); this._leisteUhr = 0; }
    if (this.engSplit) { s.remove_css_class('leiste-gleitet'); s.collapsed = true; if (this.seitenleiste.get_visible_child_name() === 'zutun') s.show_sidebar = false; return; }
    if (this.offenesFach && card.value?.status === 'ready') s.show_sidebar = true;
    s.collapsed = !s.show_sidebar;
  }

  /** Rollt das Regal so, dass die Kachel `nr` ganz zu sehen ist. */
  kachelZeigen(nr: number) {
    if (this.offenesFach !== nr || !this.regalRoll) return;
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
    if (this.seitenleiste.get_visible_child_name() === 'fach' && this.offenesFach) {
      const nr = this.offenesFach;
      this.fachZu();
      if (this.offenesFach) return true; // ungespeichert: es wird erst gefragt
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
    const { title, artist, kind, updatedAt, addedAt, ...rest } = e ?? {};
    // Ein frisch angelegter, leerer Eintrag (erster Name) zählt wie keiner.
    const leer = !e || (Object.keys(rest).every((k) => k === 'tracks') && !(rest.tracks?.length));
    // Das Bild selbst zählt, nicht nur ob es eins gibt: neues Cover aus derselben Quelle baut das Fach neu (Audit R2 Cover 2).
    return JSON.stringify([c?.volume?.id, c?.scan?.folders.find((x) => x.number === nr), leer ? null : rest, e?.cover ? bildNr(c?.covers.get(e.cover)) : 0]);
  }

  coverTextur(s) { const c = card.value; const e = s.entry ?? c?.catalog?.folders[folderName(s.number)]; return textur(e?.cover ? c?.covers.get(e.cover) : undefined); }
  festesBild = festesBild;
  titelDazu(nr: number) { hinzufuegen(this, nr); }
  stickerFuer(nr: number) {
    const items = cardItems.value;
    selectAll(items, false);
    const it = items.find((i) => i.folder === nr);
    if (it) setSelected(it, true);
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

  fachZu() {
    const offen = this.seitenleiste.get_child_by_name('fach');
    if (offen?._verlassen?.(() => this.fachZu())) return;
    this.offenesFach = null;
    const alt = this.seitenleiste.get_child_by_name('fach');
    if (alt) { wegRaeumen(alt); this.seitenleiste.remove(alt); }
    this.seitenleiste.set_visible_child_name('zutun');
    this.regal.unselect_all();
    this.leisteAuf(false);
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
      const ohneModul = GObject.type_name(m.constructor.$gtype) === 'GtkNoMediaFile';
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

  frage(titel: string, text: string, ja: string, art: Adw.ResponseAppearance, extra?: Gtk.Widget, felder: any[] = []): Promise<boolean> {
    const d = new Adw.AlertDialog({ heading: titel, body: text });
    if (extra) d.set_extra_child(extra);
    // Enter in einem Feld speichert; der Zeiger steht im ersten Feld, am Ende (Audit 0.4.5, A7).
    for (const e of felder) e.connect('entry-activated', () => { d.emit('response', 'ja'); d.force_close(); });
    if (felder[0]) { d.focus_widget = felder[0]; GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { felder[0].grab_focus(); felder[0].select_region(-1, -1); felder[0].set_position(-1); return false; }); }
    d.add_response('nein', 'Abbrechen'); d.add_response('ja', ja);
    d.set_response_appearance('ja', art);
    d.set_default_response('ja'); d.set_close_response('nein');
    return new Promise((ok) => { d.connect('response', (_d, r) => ok(r === 'ja')); d.present(this.win); });
  }

  async nameAendern(s: ShelfItem) {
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
    }));
  }

  /** Wie FolderPage.tsx › DeleteFolder in 0.7.4. */
  async loeschen(s: ShelfItem) {
    // Die Leiste hält den Ordner von ihrem Aufbau; nach einer Namensänderung fragte die Rückfrage nach dem alten Namen (Klicktest 17.11.).
    s = this.regalDaten?.find((x) => x.number === s.number) ?? s;
    const ok = await this.frage(`„${s.title}“ löschen?`, `Ordner ${s.name} mit allen Titeln wird von der SD-Karte gelöscht. Karten, die darauf zeigen, spielen danach nichts mehr. Die anderen Ordner behalten ihre Nummern.`, 'Endgültig löschen', Adw.ResponseAppearance.DESTRUCTIVE);
    if (!ok) return;
    if (this.offenesFach === s.number) this.seitenleiste.get_child_by_name('fach')?._wegwerfen?.();
    const c = card.value;
    if (await this.schreibe(async () => {
      // Fehlt der Ordner auf der Karte, nur aus der Liste nehmen (Audit 0.4.5, A8).
      if (s.state !== 'missing') await c.volume.root.remove(folderName(s.number), { recursive: true });
      let bilder: string[] = [];
      await updateCatalog((k) => { bilder = forgetFolder(k, s.number, card.value?.covers.keys()); });
      if (bilder.length) await changeCovers((cv) => { for (const e of bilder) cv.delete(e); }).catch(() => undefined);
      await rescan();
    })) { this.fachZu(); this.meldung(`„${s.title}“ gelöscht`); }
  }

  async boxUmbenennen() {
    const c = card.value;
    if (!c?.catalog) return;
    // Zeiger im Feld, Enter speichert, breit genug für lange Namen (Audit 0.4.5, A7).
    const t = await textDialog(this, { titel: 'Box umbenennen', feld: 'Name der Box', text: c.catalog.name, knopf: 'Speichern' });
    if (t) await this.schreibe(() => updateCatalog((k) => { k.name = t; }));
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
    d.add_response('nein', 'Abbrechen');
    d.add_response('lesen', 'Neu einlesen');
    d.add_response('neu', 'Neu anlegen');
    d.set_response_appearance('neu', Adw.ResponseAppearance.DESTRUCTIVE);
    d.set_response_enabled('neu', canChangeCard());
    d.set_default_response('lesen'); d.set_close_response('nein');
    d.connect('response', (_d, r) => {
      if (r === 'lesen') void openVolume(c.volume);
      if (r !== 'neu') return;
      void this.schreibe(async () => { await startOverUnreadable(); }).then((ok) => { if (ok && !card.value?.unreadable?.length) this.meldung(`${was} neu angelegt`); });
    });
    d.present(this.win);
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
    const pos = typeof fokus?.get_position === 'function' ? fokus.get_position() : undefined;
    const ov = new Adw.ToastOverlay();
    if (tv instanceof Adw.ToolbarView) tv.set_content(ov); else dlg.set_child(ov);
    ov.set_child(inhalt);
    fokus?.grab_focus();
    if (pos !== undefined) fokus.select_region?.(pos, pos);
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
    this.menue = new Gtk.MenuButton({ icon_name: 'open-menu-symbolic', menu_model: m, tooltip_text: 'Hauptmenü', primary: true });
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
        if (this.dialogOffen()) return;
        const finde = (w) => { for (let k = w?.get_first_child(); k; k = k.get_next_sibling()) { if (k instanceof Gtk.SearchEntry && k.get_mapped()) return k; const t = finde(k); if (t) return t; } return null; };
        const seite = this.nav.get_visible_page();
        if (seite?.tag !== 'start') { finde(seite)?.grab_focus(); return; }
        const kind = this.stack.get_visible_child_name();
        if (kind === 'box' && this.regalStack.get_visible_child_name() === 'regal') { this.regalSucheBar.search_mode_enabled = true; this.regalSuche.grab_focus(); return; }
        if (kind === 'entdecken') finde(this.stack.get_child_by_name('entdecken'))?.grab_focus();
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
        this.seitenleiste.set_visible_child_name('zutun'); this.leisteAuf(true);
        // Fokus in die Liste, damit Esc sie wieder schließt (Audit R2 nach N6).
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (this.split.show_sidebar && this.seitenleiste.get_visible_child_name() === 'zutun') this.zutunSeite.child_focus(Gtk.DirectionType.TAB_FORWARD); return false; });
      },
      umbenennen: () => this.boxUmbenennen(),
      // Sonst sieht man nichts, wenn sich nichts geändert hat, und der Eintrag wirkt tot (Klicktest 17.11.).
      neulesen: () => { const c = card.value; if (c) void Promise.resolve(openVolume(c.volume)).then(() => { if (card.value?.status === 'ready') this.meldung('SD-Karte neu eingelesen'); }); },
      oeffnen: () => this.oeffnen(),
      box_einstellen: () => boxEinstellen(this),
      auswerfen: async () => {
        try { const n = await ejectCard(); this.meldung(n ?? 'SD-Karte ausgeworfen'); }
        catch (e) { this.meldung(`Auswerfen geht gerade nicht: ${fehlerText(e)}`); }
      },
    };
    for (const [n, f] of Object.entries(a)) {
      const act = new Gio.SimpleAction({ name: n });
      act.connect('activate', () => f());
      this.win.add_action(act);
    }
  }

  /** Ist ein Dialog offen? Dann wirken Strg+P, Strg+F und Strg+O nicht dahinter (Audit R2 nach N4). */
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
        Z('Systemansagen', '', 'audio-speakers-symbolic', 'win.ansagen'),
        Z('Spezialkarten', '', 'starred-symbolic', 'win.spezialkarten'),
        Z('Viele Karten auf einmal', '', 'view-list-symbolic', 'win.viele_karten'),
        Z('Tasten beschriften', '', 'input-dialpad-symbolic', 'win.tasten')]],
      ['Bauen und testen', [
        Z('Lötplan', '', 'applications-engineering-symbolic', 'win.loetplan'),
        Z('Firmware aufspielen', '', 'application-x-firmware-symbolic', 'win.firmware'),
        Z('Box testen', '', 'applications-science-symbolic', 'win.boxtest')]],
      ['SD-Karte', [
        Z('SD-Karte prüfen', '', 'media-flash-symbolic', 'win.pruefen', true),
        Z('Sichern und umziehen', '', 'document-save-symbolic', 'win.sichern')]],
      ['Drucken', [
        Z('Inhaltsliste', '', 'x-office-document-symbolic', 'win.inhaltsliste', true),
        Z('Drucker einrichten', '', 'printer-symbolic', 'win.drucker')]],
    ];
    // Zwei Spalten, die unter ~860 px von selbst untereinander rutschen (FlowBox statt eines weiteren Breakpoints).
    const spalten = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, homogeneous: true, min_children_per_line: 1, max_children_per_line: 2, column_spacing: 24, row_spacing: 24, valign: Gtk.Align.START });
    const links = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 24, valign: Gtk.Align.START, width_request: 320 });
    const rechts = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 24, valign: Gtk.Align.START, width_request: 320 });
    for (const sp of [links, rechts]) spalten.append(new Gtk.FlowBoxChild({ child: sp, focusable: false }));
    gruppen.forEach(([titel, zeilen], i) => {
      const g = new Adw.PreferencesGroup({ title: titel });
      for (const z of zeilen) {
        const r = new Adw.ActionRow({ title: z.t, subtitle: z.u, activatable: true, use_markup: false });
        r.set_action_name(z.act);
        r.add_prefix(new Gtk.Image({ icon_name: z.i }));
        r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
        g.add(r);
      }
      // Links: Box, Bauen und testen; rechts: SD-Karte, Drucken.
      (i < 2 ? links : rechts).append(g);
    });
    // Ohne Karte gehen diese Werkzeuge nicht: die Aktion selbst abschalten, sonst setzt GTK die Zeile wieder auf aktiv.
    const kartenAktionen = gruppen.flatMap(([, z]) => z).filter((z) => z.karte).map((z) => z.act.replace(/^win\./, ''));
    effect(() => {
      const da = card.value?.status === 'ready' && !card.value?.gemerkt;
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { for (const n of kartenAktionen) { const a = this.win.lookup_action(n); if (a) a.enabled = da; } return false; });
    });
    const clamp = new Adw.Clamp({ maximum_size: 1100, tightening_threshold: 700, child: spalten, margin_start: 18, margin_end: 18, margin_top: 24, margin_bottom: 24 });
    return new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, child: clamp });
  }

  /** SD-Karte sichern, umziehen, zurückspielen, kopieren: eine Seite statt vier Zeilen in der Werkstatt. */
  sichernSeite() {
    this.zeilenSeite('Sichern und umziehen', [
      ['SD-Karte sichern', '', 'document-save-symbolic', 'win.karte_sichern', true],
      ['SD-Karte neu aufbauen', 'Sichern, formatieren, zurückspielen', 'view-refresh-symbolic', 'win.neu_aufbauen', true],
      ['Auf eine neue SD-Karte umziehen', '', 'media-flash-symbolic', 'win.umziehen', true],
      ['Sicherung zurückspielen', '', 'document-revert-symbolic', 'win.zurueckspielen', false],
      ['Auf eine andere SD-Karte kopieren', 'Gleiche Ordner für eine zweite Box', 'edit-copy-symbolic', 'win.kopieren', true],
    ]);
  }

  /** Unterseite mit einigen Zeilen, die je ein Werkzeug öffnen; `karte`: geht nur mit offener SD-Karte. */
  zeilenSeite(titel: string, zeilen: (readonly [string, string, string, string, boolean])[]) {
    const seite = new Adw.PreferencesPage();
    const g = new Adw.PreferencesGroup();
    const da = card.value?.status === 'ready' && !card.value?.gemerkt;
    for (const [t, u, i, a, karte] of zeilen) {
      const r = new Adw.ActionRow({ title: t, subtitle: u, activatable: !karte || da, sensitive: !karte || da, use_markup: false });
      r.add_prefix(new Gtk.Image({ icon_name: i }));
      r.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
      // Gio.ActionGroup.activate_action des Fensters will den Namen ohne „win.“, sonst passiert nichts (Klicktest 17.11.: Tastenzettel, Tasten-Sticker, alle Zeilen unter „Sichern und umziehen“).
      r.connect('activated', () => this.win.activate_action(a.replace(/^win\./, ''), null));
      g.add(r);
    }
    seite.add(g);
    const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(seite);
    this.nav.push(new Adw.NavigationPage({ child: tv, title: titel }));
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
  for (const [a, k] of [['win.drucken', ['<Control>p']], ['win.hilfe_taste', ['F1']], ['win.beenden', ['<Control>q', '<Control>w']], ['win.einstellungen_taste', ['<Control>comma']], ['win.suchen', ['<Control>f']], ['win.hinzufuegen', ['<Control>o']], ['win.show-help-overlay', ['<Control>question']]] as const) app.set_accels_for_action(a, k as any);
  const kb = Gtk.Builder.new_from_string(`<interface><object class="GtkShortcutsWindow" id="k"><property name="modal">1</property><child><object class="GtkShortcutsSection"><property name="section-name">kurz</property><child><object class="GtkShortcutsGroup"><property name="title">Allgemein</property>
${[['<Control>o', 'Titel hinzufügen'], ['<Control>p', 'Sticker drucken'], ['<Control>f', 'Suchen'], ['<Control>comma', 'Einstellungen'], ['F1', 'Hilfe'], ['<Control>question', 'Tastenkürzel'], ['<Control>q', 'Beenden'], ['Left Right Up Down', 'Sticker-Blatt: Feld wählen'], ['space', 'Sticker-Blatt: Sticker aufnehmen und ablegen'], ['Return', 'Sticker-Blatt: Sticker anpassen'], ['Escape', 'Sticker-Blatt: Verschieben abbrechen'], ['plus minus 0', 'Lötplan: größer, kleiner, ganz']].map(([a, t]) => `<child><object class="GtkShortcutsShortcut"><property name="accelerator">${a.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</property><property name="title">${t}</property></object></child>`).join('')}
</object></child></object></child></object></interface>`, -1);
  f.win.set_help_overlay(kb.get_object('k'));
  ipc.fenster = f.win;
  if (groesse) { const [w, h] = groesse.split('x').map(Number); f.win.set_default_size(w, h); }
  f.win.present();
  boot(plattform);
  arbeitskopieStarten(f);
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
      const pfad = GLib.build_filenamev([c.volume.root.path, fo.name, t.file ?? t.name]);
      f.spiele(pfad, new Gtk.Button());
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, 4000, () => { const m = f.spieler; printerr('SPIEL', pfad, m?.timestamp, m?.playing, m?.error?.message); return false; });
    }
    else if (seite === 'gemerkt') {
      // Test: Karte merken, dann ohne Karte die Liste (oder mit arg die gemerkte Box im Regal).
      updateSettings({ rememberBoxes: true });
      void rememberNow().then(() => { card.value = null; if (arg) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => { void showMemory(memories.peek()[0].id).then(() => { if (arg === 's') { f.stack.set_visible_child_name('sticker'); f.sticker.auswahl.expanded = true; selectAll(cardItems.value, true); } }); return false; }); });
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
    else if (seite === 'sticker') { f.stack.set_visible_child_name('sticker'); if (arg) f.sticker.look.selected = Number(arg); }
    else if (seite === 'pdf') { f.stack.set_visible_child_name('sticker'); GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => { f.sticker.speichern(); return false; }); }
    else if (seite === 'druck') { f.stack.set_visible_child_name('sticker'); f.sticker.drucken(); }
    else if (seite === 'karte') { const ns = karteEinrichten(f, 5); if (arg) { const i = ['reader', 'box', 'qr', 'wifi'].indexOf(arg); f._karte.wegWahl.selected = Math.max(0, i); } }
    else if (seite === 'tastenzettel') { f.bastler(); tastenzettel(f); }
    else if (seite === 'tastensticker') { f.bastler(); tastenSticker(f); }
    else if (seite === 'viele') { if (arg) selectAll(cardItems.value, true); vieleKarten(f); if (arg) f._viele?.(arg); }
    else if (seite === 'wortkarte') { f.stack.set_visible_child_name('sticker'); wortkarteDialog(f); }
    else if (seite === 'anpassen') { f.stack.set_visible_child_name('sticker'); GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, () => { f.stickerAnpassenFuer(Number(arg) || 1); return false; }); }
    else if (seite === 'bogen') { f.stack.set_visible_child_name('sticker'); f.stickerSplit.show_content = true; }
    else if (seite === 'stickerliste') { f.stack.set_visible_child_name('sticker'); f.sticker.auswahl.expanded = true; }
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
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => { System.gc(); return true; });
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
