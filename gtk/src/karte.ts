// „Karte einrichten“: eine Karte nach der anderen. Der Ordner, wie die Karte spielt,
// und womit sie geschrieben wird: an der Box (Schritte), mit dem NFC-Leser, per QR-Code fürs Handy
// oder per WLAN an eine ESP32-Box. Die Logik steht in features/cards und core/tonuino.
import type { Fenster } from './main';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import { boxScan, card, catalog, chooseCardMethod, firmwareIsKnown, plat, profile, releaseDecision, settings, updateSettings } from '../../src/app/state';
import { folderName } from '../../src/core/tonuino/sd';
import { ADMIN_MODE, decodeCard } from '../../src/core/tonuino/card';
import { cardFromBytes, copyNote, emptyCardBytes } from '../../src/core/tonuino/cardedit';
import { cardToQrLine, qrGroups } from '../../src/core/tonuino/card';
import { describeCard, describeReadCard, foldersInRowAfter, modeByCode, modesFor, QUIZ_VARIANTS, TNG_SEPTEMBER_2026 } from '../../src/core/tonuino/modes';
import { systemSoundsPending } from '../../src/app/pending';
import { soundsNotice } from '../../src/features/cards/boxcheck';
import { gesundheit } from './gesundheit';
import { boxGuide, effectiveAccess, type GuideStart } from '../../src/core/tonuino/boxguide';
import { phoneAppSteps, readCrashNotice, splitForPhoneApp, unknownNotice } from '../../src/core/tonuino/androidapp';
import { cardItems, cardTypeNote, folderCardData, trackChoices, trackCounts, trackNumbers } from '../../src/features/cards/items';
import { cardLine, FRONT_MODES, isFrontCard, modeName, singleItem, tracksPerCardText } from '../../src/features/cards/single';
import { chapterAdvice, takeMode } from '../../src/features/cards/chapters';
import { CHAPTERS_TEXT } from '../../src/core/tonuino/chapters';
import { cardReaders, pickReader, rememberReader } from '../../src/features/cards/readerPick';
import { newRunMemory, writeCards } from '../../src/features/cards/readerRun';
import { linesFor, qrSheetPdf } from '../../src/features/cards/qrsheet';
import { folderSticker } from '../../src/features/stickers/content';
import { design, logoImage, printOptions, template } from '../../src/features/stickers/design';
import { renderPreview } from '../../src/features/stickers/pipeline';
import QRCode from 'qrcode';
import { Leinwand, textur } from './leinwand';
import { beimWeg } from './weg';
import { wlanWeg } from './wlan';
import { spezialkarteDialog } from './spezialkarten';
import { bytesDialog, inDieListe } from './mehrkarten';
import { schritteAnDerBox, ziffer } from './ziffer';
import { usbWeg, usbMoeglich } from './usbweg';
import { anschlussFreigeben } from './bastler';
import { seiteAbbauen } from './bastler';
import { fertigText, karteGemerkt } from './kartenstand';
import { titleFromSuffix } from '../../src/core/tonuino/repair';
import { folderOfReadCard } from '../../src/features/cards/writtenStore';

const F_DROID = 'https://f-droid.org/packages/de.mw136.tonuino/';
const fehlerText = (e: any) => (e?.message ?? (typeof e === 'object' ? JSON.stringify(e) : String(e)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nr2 = (n: number) => String(n).padStart(2, '0');

/** Was auf einer gelesenen Karte steht, in einem Satz. */
export function kartenText(data: Uint8Array): string {
  const d = decodeCard(data);
  if (d.kind === 'empty') return 'Die Karte ist leer.';
  if (d.kind === 'foreign') return 'Auf der Karte steht etwas, das keine TonUINO-Karte ist.';
  if (d.kind === 'bad-version') return `Eine TonUINO-Karte mit unbekannter Version ${d.version}.`;
  const title = d.data.folder ? catalog.value?.folders[folderName(d.data.folder)]?.title : undefined;
  const text = describeReadCard(d.data, profile.value, firmwareIsKnown.value);
  return (title ? `${text.replace(/\.$/, '')} („${title}“).` : text) + (d.data.version === 1 ? ' Im Kartenformat für TonUINO 2.0.' : '');
}

/** Die Wege, die es hier gibt. */
function wege() {
  const p = plat(), caps = p.capabilities;
  const w = [];
  if (caps.nfcReader) w.push({ id: 'reader', name: 'Mit dem NFC-Leser', text: 'NFC-Leser am USB, z. B. ACR122U.', icon: 'auth-smartcard-symbolic' });
  // Der Weg ohne Zubehör; die Schritte dazu zeigt zeigeWeg schon, nur die Wahl fehlte.
  w.push({ id: 'box', name: 'An der Box', text: 'Schritt für Schritt mit den Tasten der Box.', icon: 'audio-speakers-symbolic' });
  w.push({ id: 'qr', name: 'QR-Code fürs Handy', text: 'Android-Handy mit NFC.', icon: 'phone-symbolic' });
  // Die Box schreibt die Karte selbst: nur für eine Box, die das kann (WRITECARD).
  if (usbMoeglich()) w.push({ id: 'usb', name: 'USB an die Box', text: 'Die Box schreibt die Karte selbst.', icon: 'media-removable-symbolic' });
  if (caps.wifiBox) w.push({ id: 'wifi', name: 'WLAN an die Box', text: 'Für Boxen mit ESP32.', icon: 'network-wireless-symbolic' });
  return w;
}

/** Symbole der Abspielarten, sonst keins. */
const ART_SYMBOL = { 1: 'audio-x-generic-symbolic', 2: 'media-playlist-consecutive-symbolic', 3: 'media-playlist-shuffle-symbolic', 4: 'media-playlist-repeat-song-symbolic', 5: 'bookmark-new-symbolic',
  // „Mehr Arten“: ein Teil des Ordners trägt das Symbol seiner Art.
  6: 'audio-x-generic-symbolic', 7: 'audio-x-generic-symbolic', 8: 'media-playlist-consecutive-symbolic', 9: 'media-playlist-shuffle-symbolic', 10: 'bookmark-new-symbolic', 16: 'bookmark-new-symbolic',
  11: 'media-playlist-repeat-symbolic', 12: 'system-help-symbolic', 13: 'applications-games-symbolic', 14: 'bluetooth-symbolic', 15: 'applications-games-symbolic' };

/** Die Standardwerte, wenn man auf eine Art wechselt. */
function vorgabe(mode: number, titel: number, erster = 1) {
  switch (modeByCode(mode)?.params) {
    case 'track': return { mode, special: erster, special2: 0 };
    case 'range': return { mode, special: erster, special2: Math.max(1, titel) };
    case 'quiz': return { mode, special: 4, special2: 1 };
    default: return { mode, special: 0, special2: 0 };
  }
}

function zeilen(gruppe, alt: any[]) { for (const z of alt) gruppe.remove(z); alt.length = 0; }
function textZeile(titel: string, unter?: string, klasse?: string) {
  const z = new Adw.ActionRow({ title: titel, subtitle: unter ?? '', use_markup: false, title_lines: 0, subtitle_lines: 0 });
  if (klasse) z.add_css_class(klasse);
  return z;
}

/** „An der Box“: Eine schon benutzte Karte braucht das Admin-Menü statt „neue Karte“. Auch für „Viele Karten auf einmal“. */
export function karteIst(jetzt: GuideStart, neu: (start: GuideStart) => void) {
  const werte: GuideStart[] = ['blank', 'reuse'];
  const z = new Adw.ComboRow({ title: 'Die Karte ist', model: Gtk.StringList.new(['neu und leer', 'schon benutzt']), selected: werte.indexOf(jetzt) });
  // Danach, nicht mittendrin: der Wechsel baut diese Zeile ab.
  z.connect('notify::selected', () => { const x = werte[z.selected]; if (x) GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { neu(x); return GLib.SOURCE_REMOVE; }); });
  return z;
}
/** Fehlen die Systemansagen auf der SD-Karte, bleibt die Box beim Einrichten stumm: vor den Schritten sagen. */
export function ansagenZeile(f: Fenster) {
  const ton = soundsNotice(card.value && { ...card.value, soundsPending: systemSoundsPending.value });
  if (ton?.kind !== 'warning' && ton?.kind !== 'pending') return null;
  const z = textZeile(ton.kind === 'warning' ? ton.warning.text : ton.text, undefined, 'warning');
  z.add_prefix(new Gtk.Image({ icon_name: 'audio-volume-muted-symbolic' }));
  if (ton.kind === 'warning') {
    const b = new Gtk.Button({ label: 'SD-Karte prüfen', valign: Gtk.Align.CENTER });
    b.connect('clicked', () => gesundheit(f));
    z.add_suffix(b);
  }
  return z;
}

/** Mehrere NFC-Leser am Computer: auswählen, mit welchem. Ein einzelner braucht keine Zeile. Auch für „Viele Karten auf einmal“. */
export function leserWahl(namen: string[], jetzt: string, neu: (leser: string) => void) {
  const l = cardReaders(namen);
  if (l.length < 2) return null;
  const z = new Adw.ComboRow({ title: 'Leser', model: Gtk.StringList.new(l), selected: Math.max(0, l.indexOf(jetzt)) });
  z.connect('notify::selected', () => { const x = l[z.selected]; if (x) { rememberReader(x); neu(x); } });
  return z;
}

/** Kein NFC-Leser oder kein Dienst dafür: der Weg über die Tasten der Box geht immer. */
export function ohneLeser(anDerBox: () => void) {
  const z = textZeile('Geht auch ohne Leser');
  const b = new Gtk.Button({ label: 'An der Box', valign: Gtk.Align.CENTER });
  // Danach, nicht mittendrin: der Wechsel baut diese Zeile ab.
  b.connect('clicked', () => { GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { anDerBox(); return GLib.SOURCE_REMOVE; }); });
  z.add_suffix(b);
  return z;
}
/**
 * Fehler beim Suchen des NFC-Lesers. Ohne den Dienst (pcscd) erst, was es für Eltern heißt, dann der Weg ohne Leser;
 * Befehle nur unter „Für Bastler“. Auch für „Viele Karten auf einmal“.
 */
export function leserFehler(f: Fenster, e, zustand, dazu: (z) => void, anDerBox: () => void) {
  const dienst = e?.code === 'pcsc-unavailable';
  zustand.title = dienst ? 'NFC-Leser gehen an diesem Computer noch nicht' : fehlerText(e);
  zustand.subtitle = dienst ? 'Im System fehlt ein Programm dafür' : '';
  dazu(ohneLeser(anDerBox));
  const befehle = (e?.hints ?? []).filter((h) => h.command);
  for (const h of (e?.hints ?? []).filter((h) => !h.command)) dazu(textZeile(h.text));
  if (!befehle.length) return;
  const bastler = new Adw.ExpanderRow({ title: 'Für Bastler', subtitle: 'Befehle für das Terminal' });
  for (const h of befehle) {
    // Was der Befehl tut, klein darüber; der Befehl selbst groß.
    const was = ({ 'linux-install-pcscd': 'Dienst für NFC-Leser installieren', 'linux-install-ccid': 'Treiber für NFC-Leser installieren', 'linux-start-pcscd': 'Dienst für NFC-Leser starten', 'linux-blacklist-pn533': 'Treiber pn533 sperren' })[h.id] ?? 'Befehl';
    const z = textZeile(was, h.command, 'property');
    const k = new Gtk.Button({ icon_name: 'edit-copy-symbolic', tooltip_text: 'Befehl kopieren', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
    k.connect('clicked', () => { f.win.get_clipboard().set(h.command); f.meldung('Befehl kopiert'); });
    z.add_suffix(k);
    bastler.add_row(z);
  }
  dazu(bastler);
}

export function karteEinrichten(f: Fenster, ordner?: number, festAnfang?: { data: any; label: string }) {
  // Eine Spezialkarte (fest) oder ein Ordner. „Andere Karte“ wechselt auf derselben Seite.
  let fest = festAnfang;
  const scan = boxScan.value, cat = catalog.value;
  const zahlen = [...(scan?.folders.map((x) => x.number) ?? []), ...Object.keys(cat?.folders ?? {}).map(Number)].filter((n) => n >= 1 && n <= 99);
  const s = {
    ordner: ordner ?? f._karteOrdner ?? (zahlen.length ? Math.min(...zahlen) : 1),
    spiel: null as any, // null: wie der Ordner im Katalog spielt
    nr: 0,
  };
  const zaehler = trackCounts(scan);
  const nummernIm = trackNumbers(scan);
  // „Nächste Karte“: der nächste Ordner, den es auf der Box gibt.
  const naechsterOrdner = (n: number) => {
    const da = [...(scan?.folders.map((x) => x.number) ?? []), ...Object.keys(catalog.value?.folders ?? {}).map(Number)].filter((x) => x > n && x <= 99);
    return da.length ? Math.min(...da) : null;
  };
  const titelVon = (n: number) => (fest ? fest.label : catalog.value?.folders[folderName(n)]?.title);
  const daten = () => {
    if (fest) return { ...fest.data, special: fest.data.special ?? 0, special2: fest.data.special2 ?? 0 };
    const e = catalog.value?.folders[folderName(s.ordner)];
    const own = folderCardData(s.ordner, e?.card, e?.kind);
    const p = s.spiel ?? { mode: own.mode, special: own.special ?? 0, special2: own.special2 ?? 0 };
    return { folder: s.ordner, mode: p.mode, special: p.special ?? 0, special2: p.special2 ?? 0 };
  };
  // Eine Spezialkarte hat keinen Ordner: dann sagt describeCard, was sie tut.
  const zeileVon = (d) => (d.folder === 0 || (d.mode === 11 && d.folder === 0xff) ? ohneName(describeCard(d, profile.value)) : cardLine(d));
  function ohneName(t) { const r = t.replace(/^[^:]+:\s*/, ''); return r.charAt(0).toUpperCase() + r.slice(1); }
  const sache = () => singleItem(daten(), { title: titelVon(s.ordner), trackCount: scan ? (n) => zaehler.get(n) : undefined, trackNumbers: (n) => nummernIm.get(n), profile: profile.value, release: releaseDecision.value.release, known: firmwareIsKnown.value, copy: ++s.nr });

  // Breit: links was auf die Karte kommt, rechts wie sie beschrieben wird (So geht's, QR-Code). Schmal: untereinander.
  const spalten = new Gtk.Box({ spacing: 36, homogeneous: true, margin_start: 24, margin_end: 24, margin_top: 24, margin_bottom: 24 });
  const spalte = () => { const b = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 24, valign: Gtk.Align.START }); spalten.append(b); return b; };
  const links = spalte(), rechts = spalte();
  const seite = { add: (g) => (g === womit || g === weg ? rechts : links).append(g) };
  // Breite fest (höchstens 1040): die Klammer richtete sich sonst nach der Mindestbreite des Inhalts, die mit dem Weg
  // wechselt, und die Spalten rückten seitlich.
  const rollen = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, child: new Adw.Clamp({ maximum_size: 1040, tightening_threshold: 1040, child: spalten }) });
  const ns = new Adw.NavigationPage({ title: 'Karte einrichten', tag: 'karte' });
  const tv = new Adw.ToolbarView();
  const hb = new Adw.HeaderBar();
  const bin = new Adw.BreakpointBin({ width_request: 360, height_request: 300, child: rollen });
  const schmal = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 860sp') });
  schmal.add_setter(spalten, 'orientation', Gtk.Orientation.VERTICAL);
  schmal.add_setter(spalten, 'homogeneous', false);
  bin.add_breakpoint(schmal); // zuerst: bei mehreren passenden gilt der zuletzt hinzugefügte
  const ganzSchmal = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 560sp') });
  ganzSchmal.add_setter(spalten, 'orientation', Gtk.Orientation.VERTICAL);
  ganzSchmal.add_setter(spalten, 'homogeneous', false);
  // Ganz schmal derselbe Rand wie Einstellungen und Firmware.
  ganzSchmal.add_setter(spalten, 'margin-start', 12);
  ganzSchmal.add_setter(spalten, 'margin-end', 12);
  {
    // Schmal nur als Symbol, damit der Titel ganz zu sehen ist.
    const viele = new Gtk.Button({ label: 'Viele auf einmal', tooltip_text: 'Viele Karten auf einmal', action_name: 'win.viele_karten' });
    const vieleSymbol = new Gtk.Button({ icon_name: 'view-list-symbolic', tooltip_text: 'Viele Karten auf einmal', action_name: 'win.viele_karten', visible: false });
    hb.pack_end(viele); hb.pack_end(vieleSymbol);
    ganzSchmal.add_setter(viele, 'visible', false);
    ganzSchmal.add_setter(vieleSymbol, 'visible', true);
  }
  bin.add_breakpoint(ganzSchmal);
  tv.add_top_bar(hb);
  tv.set_content(bin);
  // Der Hauptknopf des Weges steht fest unten, auch im schmalen Fenster ohne Scrollen.
  const fuss = new Gtk.Box({ spacing: 12, halign: Gtk.Align.CENTER, margin_top: 8, margin_bottom: 10, margin_start: 12, margin_end: 12, visible: false });
  tv.add_bottom_bar(fuss);
  // Ganz schmal untereinander, damit zwei Knöpfe nie breiter als das Fenster werden.
  ganzSchmal.add_setter(fuss, 'orientation', Gtk.Orientation.VERTICAL);
  ganzSchmal.add_setter(fuss, 'spacing', 6);
  ns.set_child(tv);
  let womit, weg;

  // ---- Für welchen Ordner ----
  const kopf = new Adw.PreferencesGroup();
  const kopfZeile = new Adw.ActionRow({ use_markup: false, title_lines: 2 });
  const stickerBild = new Gtk.Picture({ content_fit: Gtk.ContentFit.CONTAIN, can_shrink: true, width_request: 120, height_request: 76, margin_top: 8, margin_bottom: 8 });
  kopfZeile.add_prefix(stickerBild);
  kopfZeile.title_lines = 0;
  kopf.add(kopfZeile);
  const andere = new Adw.ActionRow({ title: 'Andere Karte', activatable: true });
  andere.add_prefix(new Gtk.Image({ icon_name: 'view-list-symbolic' }));
  andere.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
  andere.connect('activated', () => ordnerWahl());
  kopf.add(andere);
  // Ohne SD-Karte gibt es keine Ordner zur Wahl: die Nummer steht gleich hier statt hinter „Andere Karte“ (Forum 15106, Beitrag 4).
  const ohneOrdner = !zahlen.length;
  const direkt = Adw.SpinRow.new_with_range(1, 99, 1);
  direkt.title = 'Ordnernummer'; direkt.value = s.ordner;
  direkt.connect('notify::value', () => { const n = Math.round(direkt.value); if (n !== s.ordner) { s.ordner = n; alles(); } });
  const direktSpezial = new Adw.ActionRow({ title: 'Spezialkarte', activatable: true });
  direktSpezial.add_prefix(new Gtk.Image({ icon_name: 'starred-symbolic' }));
  direktSpezial.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
  direktSpezial.connect('activated', () => neueSpezialkarte());
  kopf.add(direkt); kopf.add(direktSpezial);
  seite.add(kopf);

  // ---- So soll sie spielen ----
  const spielen = new Adw.PreferencesGroup({ title: 'So soll sie spielen' });
  seite.add(spielen);
  const spielZeilen = [];
  const extra = new Adw.PreferencesGroup();
  seite.add(extra);
  const extraZeilen = [];

  // ---- Womit ----
  womit = new Adw.PreferencesGroup();
  const ws = wege();
  const wegWahl = new Adw.ComboRow({ title: 'Womit', model: Gtk.StringList.new(ws.map((w) => w.name)) });
  wegWahl.selected = Math.max(0, ws.findIndex((w) => w.id === settings.value.cardMethod));
  const wegBild = new Gtk.Image({ icon_name: ws[wegWahl.selected]?.icon ?? 'auth-smartcard-symbolic' });
  wegWahl.add_prefix(wegBild);
  womit.add(wegWahl);
  seite.add(womit);
  weg = new Adw.PreferencesGroup();
  seite.add(weg);
  const wegZeilen = [];
  wegWahl.connect('notify::selected', () => { if (!ws[wegWahl.selected]) return; chooseCardMethod(ws[wegWahl.selected].id); wegBild.icon_name = ws[wegWahl.selected]?.icon ?? 'auth-smartcard-symbolic'; zeigeWeg(); });

  // Der Leser wird nur beobachtet, solange die Seite zu sehen ist. Liegt „Viele Karten“ darüber, geht es beim
  // Zurückkommen weiter; beim Schließen ist es ganz vorbei.
  let gelesen = 0; // Ordner der Karte, die gerade auf dem Leser liegt (beobachten)
  let leserStop: ((behalten?: boolean) => void) | null = null, angehalten = false;
  // Liegt eine Seite darüber (z. B. „Viele auf einmal“), bleibt eine Box an USB verbunden.
  ns.connect('hidden', () => { if (leserStop) { leserStop(true); leserStop = null; angehalten = true; } f._karteOrdner = s.ordner; });
  ns.connect('showing', () => { if (angehalten) { angehalten = false; zeigeWeg(); } });
  beimWeg(ns, () => { leserStop?.(); leserStop = null; angehalten = false; if (ns._usbAn) { ns._usbAn = false; anschlussFreigeben(f); } });

  const zeigeKopf = async () => {
    const nurNummer = ohneOrdner && !fest;
    kopfZeile.visible = andere.visible = !nurNummer;
    direkt.visible = direktSpezial.visible = nurNummer;
    if (nurNummer) { direkt.value = s.ordner; return; }
    const t = titelVon(s.ordner) || `Ordner ${folderName(s.ordner)}`;
    kopfZeile.title = t;
    kopfZeile.subtitle = zeileVon(daten());
    if (fest) { stickerBild.visible = false; return; }
    try {
      const pr = printOptions.value;
      const c = await renderPreview(folderSticker(s.ordner, t), { design: design.value, template: template.value, bleedMm: 0, marginMm: 0, logo: logoImage.value, back: 'none' }, 4);
      stickerBild.set_paintable(textur(c));
    } catch (e) { printerr('karte: ' + e); }
  };

  const zeigeSpiel = () => {
    zeilen(spielen, spielZeilen); zeilen(extra, extraZeilen);
    spielen.visible = !fest;
    if (fest) {
      // Was an dieser Spezialkarte hakt: andere Firmware nötig, Ansagen fehlen auf der SD-Karte.
      const it = sache();
      for (const warn of [it.unsupported ?? it.needs, ...it.problems]) if (warn) { const z = textZeile(warn, undefined, 'warning'); z.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic' })); extra.add(z); extraZeilen.push(z); }
      extra.description = '';
      extra.visible = extraZeilen.length > 0;
      return;
    }
    const d = daten();
    // Die echten Nummern: fehlt 002 im Ordner, steht 2 nicht zur Wahl, 3 schon.
    const da = trackChoices(nummernIm.get(s.ordner));
    const setze = (v) => { s.spiel = v; zeigeSpiel(); zeigeKopf(); zeigeWeg(); };
    let erste = null;
    const art = (code: number, name: string, text: string, ziel) => {
      const k = new Gtk.CheckButton({ valign: Gtk.Align.CENTER, group: erste });
      erste ??= k;
      k.active = code === d.mode;
      const z = new Adw.ActionRow({ title: name, subtitle: text, activatable_widget: k, use_markup: false, subtitle_lines: 0 });
      z.add_prefix(k);
      // Ohne eigenes Symbol ein leerer Platz gleicher Breite: sonst standen die Knöpfe unter „Mehr Arten“ versetzt.
      z.add_prefix(ART_SYMBOL[code] ? new Gtk.Image({ icon_name: ART_SYMBOL[code], css_classes: ['dim-label'] }) : new Gtk.Box({ width_request: 16 }));
      k.connect('toggled', () => { if (k.active && code !== daten().mode) setze(vorgabe(code, da[da.length - 1], da[0])); });
      ziel.push(z);
      return z;
    };
    for (const m of FRONT_MODES) spielen.add(art(m.mode, m.name, m.text, spielZeilen));
    const alle = modesFor(profile.value, { advanced: settings.value.advancedModes || !!modeByCode(d.mode)?.advanced });
    const andereArten = alle.filter((m) => !FRONT_MODES.some((x) => x.mode === m.code));
    if (andereArten.length) {
      const mehr = new Adw.ExpanderRow({ title: 'Mehr Arten', subtitle: 'Einzelne Titel, ein Teil des Ordners, Spiele …', expanded: !FRONT_MODES.some((x) => x.mode === d.mode) });
      for (const m of andereArten) mehr.add_row(art(m.code, modeName(m.code), m.tagline, []));
      spielen.add(mehr); spielZeilen.push(mehr);
    }
    // Kapitel einer Geschichte, und die Karte spielt nur eins davon: eine Zeile, ein Knopf für die Art, die passt.
    const besser = chapterAdvice(s.ordner, d);
    if (besser) {
      const z = textZeile(CHAPTERS_TEXT, undefined, 'warning');
      z.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic' }));
      const b = new Gtk.Button({ label: takeMode(besser.mode), valign: Gtk.Align.CENTER });
      b.connect('clicked', () => setze(besser));
      z.add_suffix(b); extra.add(z); extraZeilen.push(z);
    }
    // Was die Art noch braucht.
    const info = modeByCode(d.mode);
    const nummern = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
    // Mit Namen aus dem Katalog (Titel-Infos), sonst aus dem Scan.
    const titelName = (n: number) => {
      const ct = catalog.value?.folders[folderName(s.ordner)]?.tracks?.find((x) => parseInt(x.file, 10) === n)?.title;
      const t = ct ?? scan?.folders.find((x) => x.number === s.ordner)?.tracks.filter((x) => x.number === n).map((x) => titleFromSuffix(x.suffix))[0];
      return t && t !== `Titel ${n}` ? `${n} · ${t}` : `Titel ${n}`;
    };
    const auswahl = (titelText: string, werte: number[], name: (n: number) => string, wert: number, neu: (n: number) => any) => {
      // Eine Karte kann einen Titel meinen, den der Ordner nicht (mehr) hat: die Auswahl zeigt ihn trotzdem, statt still Titel 1.
      if (!werte.includes(wert) && wert > 0) werte = [...werte, wert].sort((a, b) => a - b);
      const z = new Adw.ComboRow({ title: titelText, model: Gtk.StringList.new(werte.map(name)) });
      z.selected = Math.max(0, werte.indexOf(wert));
      z.connect('notify::selected', () => setze({ ...d, ...neu(werte[z.selected]) }));
      extra.add(z); extraZeilen.push(z);
    };
    if (info?.params === 'track') auswahl('Welcher Titel?', da, titelName, d.special, (n) => ({ special: n }));
    if (info?.params === 'range') {
      auswahl('Von Titel', da, titelName, d.special, (n) => ({ special: n, special2: Math.max(n, d.special2) }));
      auswahl('Bis Titel', da.filter((n) => n >= d.special), titelName, d.special2, (n) => ({ special2: n }));
    }
    if (info?.params === 'folderRangeTracks') auswahl('Titel pro Auflegen', nummern(1, 30), (n) => tracksPerCardText(n, catalog.value?.folders[folderName(s.ordner)]?.tracks ?? [], zaehler.get(s.ordner) ?? 0), (d.special ?? 0) + 1, (n) => ({ special: n - 1 }));
    if ((info?.params === 'folderRange' || info?.params === 'folderRangeTracks') && profile.value === 'tng') {
      const mit = new Set((scan?.folders ?? []).filter((x) => x.tracks.length).map((x) => x.number));
      const letzte = scan ? foldersInRowAfter(s.ordner, mit) : Math.min(20, 99 - s.ordner);
      if (letzte) {
        auswahl('Überraschungsordner', [0, ...nummern(1, letzte)], (n) => (n ? `Zufällig einer der Ordner ${nr2(s.ordner)} bis ${nr2(s.ordner + n)}` : 'Nein, nur dieser Ordner'), d.special2, (n) => ({ special2: n }));
        extra.description = d.special2 ? `Ab TNG ${TNG_SEPTEMBER_2026}.` : '';
      }
    } else extra.description = '';
    if (info?.params === 'quiz') {
      const i = QUIZ_VARIANTS.findIndex((q) => q.special === d.special && q.special2 === d.special2);
      auswahl('Art des Quiz', QUIZ_VARIANTS.map((_, n) => n), (n) => QUIZ_VARIANTS[n].label, i, (n) => ({ special: QUIZ_VARIANTS[n].special, special2: QUIZ_VARIANTS[n].special2 }));
    }
    const it = singleItem(d, { title: titelVon(s.ordner), trackCount: scan ? (n) => zaehler.get(n) : undefined, trackNumbers: (n) => nummernIm.get(n), profile: profile.value, release: releaseDecision.value.release, known: firmwareIsKnown.value });
    for (const warn of [it.unsupported ?? it.needs, ...it.problems]) if (warn) { const z = textZeile(warn, undefined, 'warning'); z.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic' })); extra.add(z); extraZeilen.push(z); }
    extra.visible = extraZeilen.length > 0;
  };

  // ---- die Wege ----
  const knopf = (label: string, haupt = false) => new Gtk.Button({ label, css_classes: haupt ? ['pill', 'suggested-action'] : ['pill'], halign: Gtk.Align.CENTER, margin_top: 6 });
  const unten = (...k) => { for (const x of k) { x.margin_top = 0; fuss.append(x); } fuss.visible = true; };
  const dazu = (w) => { weg.add(w); wegZeilen.push(w); return w; };

  let start: GuideStart = 'blank'; // „An der Box“: neue oder schon benutzte Karte
  const zeigeWeg = () => {
    // Bleibt es bei „USB an die Box“, bleibt die Box verbunden.
    leserStop?.((ws[wegWahl.selected] ?? ws[0])?.id === 'usb'); leserStop = null;
    zeilen(weg, wegZeilen);
    for (let c = fuss.get_first_child(); c; c = fuss.get_first_child()) fuss.remove(c);
    fuss.visible = false;
    weg.title = ''; weg.description = ''; weg.visible = true;
    const w = ws[wegWahl.selected] ?? ws[0];
    const d = daten();
    if (w.id === 'box') {
      const g = boxGuide(d, profile.value, { start, access: effectiveAccess(settings.value.adminAccess, profile.value), trackCount: (n) => zaehler.get(n), release: releaseDecision.value.release });
      weg.title = 'So geht’s';
      if (g.ok === false) { dazu(textZeile(g.reason, undefined, 'warning')); return; }
      // Ordner 0 ohne Admin-Karte (Spezialkarten) geht immer über das Admin-Menü.
      if (d.folder !== 0 || d.mode === ADMIN_MODE) dazu(karteIst(start, (x) => { start = x; zeigeWeg(); }));
      const ton = ansagenZeile(f);
      if (ton) dazu(ton);
      for (const z of schritteAnDerBox(g.guide.steps)) dazu(z);
      for (const n of g.guide.notes ?? []) dazu(textZeile(n, undefined, 'dim-label'));
      if (!fest && catalog.value) wennFertig(d.folder);
      return;
    }
    if (w.id === 'qr') return zeigeQr(d);
    if (w.id === 'usb') return zeigeUsb();
    if (w.id === 'wifi') return zeigeWlan();
    zeigeLeser(d);
  };

  // „An der Box“ und mit dem Handy sieht das Programm die Karte nicht: der Knopf nach dem letzten Schritt merkt sie
  // („Ohne Karte“ im Regal). Danach geht es weiter: Sticker drucken oder die nächste Karte.
  const wennFertig = (nr: number) => {
    const fertig = knopf('Karte ist fertig', true);
    unten(fertig);
    fertig.connect('clicked', () => {
      karteGemerkt(nr);
      const n = naechsterOrdner(nr);
      for (let c = fuss.get_first_child(); c; c = fuss.get_first_child()) fuss.remove(c);
      fuss.append(fertigText('Karte ist fertig'));
      const sticker = knopf('Sticker drucken', !n);
      sticker.connect('clicked', () => { f.nav.pop_to_tag('start'); f.stickerFuer(nr); });
      unten(sticker);
      if (!n) { sticker.grab_focus(); return; }
      const weiter = knopf(`Nächste Karte: Nr. ${folderName(n)}`, true);
      weiter.connect('clicked', () => { s.ordner = n; s.spiel = null; alles(); });
      unten(weiter);
      weiter.grab_focus();
    });
  };

  // Mit dem NFC-Leser: was gerade auf dem Leser liegt, und „Karte einrichten“.
  const zeigeLeser = (d) => {
    const nfc = plat().nfc;
    weg.title = 'So geht’s';
    const zustand = dazu(textZeile('NFC-Leser wird gesucht …'));
    // Was mit der Karte auf dem Leser geht: nachmachen, ändern, löschen.
    const mitKarte = new Gtk.Box({ spacing: 6, valign: Gtk.Align.CENTER, visible: false });
    const nachmachen = new Gtk.Button({ label: 'Nachmachen', valign: Gtk.Align.CENTER, tooltip_text: 'Diese Karte kommt in die Liste von „Viele Karten auf einmal“' });
    const aendern = new Gtk.Button({ icon_name: 'document-edit-symbolic', valign: Gtk.Align.CENTER, tooltip_text: 'Ändern …', css_classes: ['flat'] });
    const loeschen = new Gtk.Button({ icon_name: 'user-trash-symbolic', valign: Gtk.Align.CENTER, tooltip_text: 'Karte löschen …', css_classes: ['flat'] });
    mitKarte.append(nachmachen); mitKarte.append(aendern); mitKarte.append(loeschen);
    zustand.add_suffix(mitKarte);
    let aufLeser = null; // { uid, data }
    const zeigeKarte = (c) => {
      aufLeser = c;
      const d = c ? decodeCard(c.data) : null, karte = c ? cardFromBytes(c.data) : undefined;
      mitKarte.visible = !!c;
      nachmachen.visible = !!karte && (karte.version === 1 || karte.version === 2) && d?.kind !== 'empty';
      aendern.visible = !!karte;
      loeschen.visible = !!c && d?.kind !== 'empty';
    };
    const los = knopf('Karte einrichten', true);
    los.sensitive = false;
    const nochmal = knopf('Noch einmal suchen');
    nochmal.visible = false;
    unten(nochmal, los); // Hauptknopf rechts wie in allen anderen Leisten
    let an = true, leser = null;
    leserStop = () => { an = false; };
    const hinweise = [];
    const dazuHinweis = (z) => { weg.add(z); wegZeilen.push(z); hinweise.push(z); };
    const anDerBox = () => { const i = ws.findIndex((w) => w.id === 'box'); if (i >= 0) wegWahl.selected = i; };
    const suchen = async () => {
      for (const z of hinweise.splice(0)) { weg.remove(z); wegZeilen.splice(wegZeilen.indexOf(z), 1); }
      nochmal.visible = false; zustand.title = 'NFC-Leser wird gesucht …'; zustand.subtitle = '';
      try {
        const l = await nfc.listReaders();
        if (!an) return;
        leser = pickReader(l);
        if (!leser) { zustand.title = 'NFC-Leser nicht gefunden'; nochmal.visible = true; dazuHinweis(ohneLeser(anDerBox)); return; }
        const wahl = leserWahl(l, leser, (x) => { leser = x; zeigeKarte(null); });
        if (wahl) dazuHinweis(wahl);
        los.sensitive = !sache().unsupported;
        beobachten();
      } catch (e) {
        // Inzwischen auf einen anderen Weg gewechselt: dann keine Hinweise mehr anhängen (gegen-layout, Übersehen 7).
        if (!an) return;
        nochmal.visible = true;
        leserFehler(f, e, zustand, dazuHinweis, anDerBox);
      }
    };
    // Solange nichts geschrieben wird: liegt eine Karte auf dem Leser, und was steht drauf?
    // Spielt sie einen Ordner dieser SD-Karte, hat der jetzt nachweislich eine Karte („Ohne Karte“ im Regal). Gemerkt wird
    // erst beim Abnehmen: Wird sie hier überschrieben oder gelöscht, zählt sie nicht.
    const beobachten = async () => {
      gelesen = 0;
      const merke = () => { if (gelesen) karteGemerkt(gelesen); gelesen = 0; };
      let gezeigt = null;
      zustand.title = 'Keine Karte auf dem Leser';
      while (an && leser) {
        if (f._schreibt) { gelesen = 0; await sleep(500); gezeigt = null; continue; }
        let c = null;
        const hier = leser;
        try { c = await nfc.waitForCard(hier, 1500); } catch { c = null; }
        if (!an) break;
        if (hier !== leser) { merke(); gezeigt = null; zustand.subtitle = ''; zustand.title = 'Keine Karte auf dem Leser'; continue; } // anderen Leser gewählt
        if (!c) { merke(); if (gezeigt !== null) { gezeigt = null; zustand.subtitle = ''; zustand.title = 'Keine Karte auf dem Leser'; zeigeKarte(null); } continue; }
        if (c.uid !== gezeigt) {
          merke();
          zustand.subtitle = '';
          try { const r = await nfc.read(leser); if (an) { zustand.title = `Auf dem Leser: ${kartenText(r.data)}`; zeigeKarte({ uid: r.uid ?? c.uid, data: r.data }); if (!f._schreibt) gelesen = folderOfReadCard(r.data, (n) => zaehler.get(n)) ?? 0; } }
          // Warum sie sich nicht lesen lässt (Schlüssel geändert, liegt schief), sonst fällt es erst beim Beschreiben auf.
          catch (e) { if (e?.code === 'no-card') { await sleep(400); continue; } if (an) { zustand.title = 'Auf dem Leser liegt eine Karte'; zustand.subtitle = fehlerText(e); zeigeKarte(null); } }
          gezeigt = c.uid;
        }
        await sleep(400);
      }
      if (!f._schreibt) merke();
    };
    nachmachen.connect('clicked', async () => {
      const k = aufLeser && cardFromBytes(aufLeser.data);
      if (!k) return;
      try { await inDieListe(f, k, copyNote(aufLeser.data, firmwareIsKnown.value)); } catch (e) { f.meldung(`Die Karte ließ sich nicht in die Liste nehmen: ${fehlerText(e)}`, { fehler: true }); }
    });
    aendern.connect('clicked', () => { const k = aufLeser && cardFromBytes(aufLeser.data); if (k) bytesDialog(f, k); });
    loeschen.connect('clicked', () => { if (aufLeser && leser) karteLoeschen(leser, aufLeser); });
    nochmal.connect('clicked', suchen);
    los.connect('clicked', () => leser && schreiben(leser));
    void suchen();
  };

  /** „Karte löschen“: fragt, liest noch einmal und schreibt 16 Nullen. */
  const karteLoeschen = (leser: string, gesehen) => {
    const nfc = plat().nfc;
    const fremd = decodeCard(gesehen.data).kind === 'foreign';
    const d = new Adw.AlertDialog({ heading: 'Karte löschen?', body: `Auf der Karte: ${kartenText(gesehen.data)}\n\nDanach ist sie leer.${fremd ? ' Andere Daten auf der Karte bleiben.' : ''}` });
    d.add_response('nein', 'Abbrechen'); d.add_response('ja', 'Karte löschen');
    d.set_response_appearance('ja', Adw.ResponseAppearance.DESTRUCTIVE);
    d.set_close_response('nein');
    d.connect('response', async (_d, a) => {
      if (a !== 'ja') return;
      f._schreibt = true;
      try {
        const jetzt = await nfc.read(leser);
        if ((jetzt.uid ?? '') !== (gesehen.uid ?? '')) { f.meldung('Inzwischen liegt eine andere Karte auf dem Leser. Nichts gelöscht.', { fehler: true }); return; }
        gelesen = 0;
        await nfc.write(leser, emptyCardBytes(), jetzt.uid);
        f.meldung('Die Karte ist jetzt leer');
      } catch (e) { f.meldung(`Löschen hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); }
      finally { f._schreibt = false; }
    });
    d.present(f.win);
  };

  /** Das Blatt beim Schreiben: auflegen, schreiben, fertig (oder belegt, schon beschrieben, Fehler). */
  const gedaechtnis = newRunMemory();
  const schreiben = async (leser: string, ueber?: string) => {
    const nfc = plat().nfc;
    const it = sache(), d = it.data;
    const dlg = new Adw.Dialog({ title: 'Karte einrichten', content_width: 480 });
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, margin_top: 24, margin_bottom: 24, margin_start: 24, margin_end: 24 });
    const tvd = new Adw.ToolbarView(); tvd.add_top_bar(new Adw.HeaderBar()); tvd.set_content(box); dlg.set_child(tvd);
    const strg = new AbortController();
    let pruef = null;
    const zeige = (titel: string, text: string, knoepfe: [string, () => void, boolean?][], icon?: string) => {
      let c = box.get_first_child(); while (c) { const n = c.get_next_sibling(); box.remove(c); c = n; }
      if (icon) box.append(new Gtk.Image({ icon_name: icon, pixel_size: 64, css_classes: icon.includes('ok') || icon.includes('check') ? ['success'] : icon.includes('warn') || icon.includes('error') ? ['warning'] : ['dim-label'] }));
      else box.append(new Gtk.Spinner({ spinning: true, width_request: 48, height_request: 48, halign: Gtk.Align.CENTER }));
      box.append(new Gtk.Label({ label: titel, css_classes: ['title-2'], wrap: true, justify: Gtk.Justification.CENTER }));
      if (text) box.append(new Gtk.Label({ label: text, wrap: true, justify: Gtk.Justification.CENTER }));
      const kb = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, margin_top: 12 });
      for (const [l, a, h] of knoepfe) { const b = new Gtk.Button({ label: l, css_classes: h ? ['suggested-action'] : [] }); b.connect('clicked', a); kb.append(b); }
      box.append(kb);
    };
    const was = fest ? fest.label : `Ordner ${d.folder} · ${zeileVon(d).split(' · ').slice(1).join(' · ')}`;
    const ende = () => { strg.abort(); dlg.close(); };
    // Eigene Marke: das 'closed' des alten Blatts kommt erst nach dem neuen und darf dessen Marke nicht löschen.
    const marke = {};
    dlg.connect('closed', () => { strg.abort(); if (f._schreibt === marke) f._schreibt = false; });
    dlg.present(f.win);
    f._schreibt = marke;
    zeige('Karte auf den Leser legen', `${was}`, [['Abbrechen', ende]]);
    let typ: string | undefined;
    const port = {
      waitForCard: async (signal) => { while (!signal.aborted) { const c = await nfc.waitForCard(leser, 1500); if (c) return c; } return null; },
      waitForRemoval: async (uid, signal) => { while (!signal.aborted) { const c = await nfc.waitForCard(leser, 250); if (!c || c.uid !== uid) return true; await sleep(350); } return false; },
      read: async () => { const r = await nfc.read(leser); typ = r.type; return r; },
      write: (data, uid) => nfc.write(leser, data, uid),
    };
    const naechste = fest ? null : naechsterOrdner(d.folder);
    try {
      const end = await writeCards([it], 0, port, gedaechtnis, {
        waiting: () => zeige('Karte auf den Leser legen', `${was}`, [['Abbrechen', ende]]),
        clash: (uid) => zeige('Diese Karte ist gerade schon beschrieben worden.', `Andere Karte auflegen. Sie bekommt ${was}.`, [['Trotzdem überschreiben', () => { dlg.close(); schreiben(leser, uid); }], ['Abbrechen', ende]], 'dialog-information-symbolic'),
        occupied: (uid, raw) => zeige('Auf dieser Karte steht schon etwas.', `Jetzt: ${kartenText(raw)}\nNeu: ${zeileVon(d)}`, [['Überschreiben', () => { dlg.close(); schreiben(leser, uid); }, true], ['Abbrechen', ende]], 'dialog-warning-symbolic'),
        writing: () => zeige('Wird geschrieben …', `${was}. Liegen lassen.`, []),
        verified: (_k, ok, back) => void (pruef = back ? ok : null),
        written: () => {
          if (!fest && pruef !== false) karteGemerkt(d.folder);
          const kn: any[] = [], typHinweis = cardTypeNote(typ, profile.value);
          if (pruef === false) kn.push(['Noch einmal schreiben', () => { dlg.close(); schreiben(leser); }, true]);
          else if (naechste) kn.push([`Nächste Karte: Nr. ${folderName(naechste)}`, () => { dlg.close(); s.ordner = naechste; s.spiel = null; alles(); schreiben(leser); }, true]);
          kn.push(['Das war’s', ende]);
          zeige('Fertig.', `Auf der Karte steht jetzt:\n${zeileVon(d)}\n\n${pruef === true ? 'Nachgelesen: stimmt.' : pruef === false ? 'Beim Nachlesen stand etwas anderes darauf. Besser noch einmal schreiben.' : 'Nachlesen ging nicht, Karte schon weg.'}${typHinweis ? `\n\n${typHinweis}` : ''}`, kn, pruef === false || typHinweis ? 'dialog-warning-symbolic' : 'object-select-symbolic');
        },
        remove: () => {},
      }, strg.signal, ueber);
      if (end.kind === 'failed') zeige('Das hat nicht geklappt.', fehlerText(end.error), [['Noch einmal versuchen', () => { dlg.close(); schreiben(leser); }, true], ['Abbrechen', ende]], 'dialog-error-symbolic');
    } catch (e) {
      if (!strg.signal.aborted) zeige('Das hat nicht geklappt.', fehlerText(e), [['Noch einmal versuchen', () => { dlg.close(); schreiben(leser); }, true], ['Abbrechen', ende]], 'dialog-error-symbolic');
    }
  };

  // QR-Code für die App „TonUINO NFC Tools“ auf dem Handy.
  const zeigeQr = async (d) => {
    const items = [sache()];
    weg.title = 'So geht’s';
    weg.description = 'Mit der kostenlosen App „TonUINO NFC Tools“ (F-Droid) auf einem Android-Handy mit NFC. iPhones gehen nicht.';
    const { readCrash, unknown } = splitForPhoneApp(items, (i) => i.data);
    if (readCrash.length) dazu(textZeile(readCrashNotice(readCrash.map((i) => i.title)), undefined, 'warning'));
    if (unknown.length) dazu(textZeile(unknownNotice(unknown.map((i) => i.title))));
    const text = linesFor(items).join('\n');
    // Der Code steht vor den Schritten, ganz zu sehen auch bei 1366x768; „unten“ fällt im Text weg.
    const bild = new Gtk.Picture({ content_fit: Gtk.ContentFit.CONTAIN, can_shrink: true, width_request: 240, height_request: 240, halign: Gtk.Align.CENTER, margin_top: 6, margin_bottom: 6 });
    try {
      const q = QRCode.create(text, { errorCorrectionLevel: 'M' });
      const n = q.modules.size, rand = 2, px = 8, lw = new Leinwand((n + 2 * rand) * px, (n + 2 * rand) * px), c = lw.getContext('2d');
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, lw.width, lw.height); c.fillStyle = '#000000';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.modules.get(y, x)) c.fillRect((x + rand) * px, (y + rand) * px, px, px);
      bild.set_paintable(textur(lw));
      if ((__PROBEN__ ? GLib.getenv('TONUINO_QR_TEST') : null)) lw.convertToBlob().then(async (b) => GLib.file_set_contents((__PROBEN__ ? GLib.getenv('TONUINO_QR_TEST') : null), new Uint8Array(await b.arrayBuffer())));
    } catch (e) { printerr('qr: ' + e); }
    const kopieren = knopf('Liste kopieren'), pdf = knopf('Als PDF speichern');
    kopieren.connect('clicked', () => { f.win.get_clipboard().set(text); f.meldung('Liste kopiert'); });
    pdf.connect('clicked', async () => {
      try {
        const groups = qrGroups(items, (i) => cardToQrLine(i.data, i.title), 4);
        const blob = await qrSheetPdf(groups, { boxName: catalog.value?.name, date: new Date() });
        if (await plat().files.save('TonUINO-Karten-QR.pdf', blob)) f.meldung('Gespeichert.');
      } catch (e) { f.meldung(`Das PDF ließ sich nicht erstellen: ${fehlerText(e)}`); }
    });
    // Als Zeile (PreferencesRow): andere Teile hängt die Gruppe hinter alle Zeilen.
    dazu(new Adw.PreferencesRow({ child: bild, activatable: false, selectable: false }));
    phoneAppSteps(false, true).forEach((st, i) => {
      const z = textZeile(st);
      z.add_prefix(ziffer(i + 1));
      dazu(z);
    });
    unten(kopieren, pdf);
    if (!fest && catalog.value) wennFertig(d.folder);
  };

  // „USB an die Box“ (usbweg.ts): die Verbindung bleibt, solange die Seite den Weg zeigt.
  const zeigeUsb = () => {
    const it = sache();
    const u = usbWeg(f, { weg, dazu, fuss, rechts, knopf, unten, textZeile, seite: ns }, [{ key: it.key ?? 'karte', title: it.title, data: it.data, folder: fest ? undefined : s.ordner }], () => {
      const n = fest ? null : naechsterOrdner(s.ordner);
      return n ? { label: `Nächste Karte: Nr. ${folderName(n)}`, tun: () => { s.ordner = n; s.spiel = null; alles(); } } : null;
    });
    leserStop = u.stop;
  };

  // Über WLAN an eine ESP32-Box mit TNG, mit sichtbarem Knopf „Verbindung prüfen“.
  const zeigeWlan = () => wlanWeg(f, weg, wegZeilen, fuss, [{ ...sache(), folder: fest ? undefined : s.ordner }]);

  /** Die neue Spezialkarte gleich hier einrichten, nicht nur in die Liste von „Viele Karten“ legen. */
  const neueSpezialkarte = () => {
    const vorher = new Set(cardItems.value.map((i) => i.key));
    spezialkarteDialog(f, () => {
      const neu = cardItems.value.find((i) => !vorher.has(i.key));
      if (!neu) return;
      fest = { data: neu.data, label: neu.title }; s.spiel = null; alles();
    });
  };

  // „Andere Karte“: Ordner der Box mit kleinem Cover, eine freie Nummer (auch ohne SD-Karte)
  // oder eine Spezialkarte.
  const ordnerWahl = () => {
    const dlg = new Adw.Dialog({ title: 'Andere Karte', content_width: 480 });
    const named = Object.entries(catalog.value?.folders ?? {}).map(([k, x]) => ({ n: Number(k), t: x.title, e: x }));
    const nur = (scan?.folders ?? []).filter((x) => !catalog.value?.folders[folderName(x.number)]).map((x) => ({ n: x.number, t: `Ordner ${folderName(x.number)}` }));
    const nimm = (n: number) => { fest = undefined; s.ordner = n; s.spiel = null; dlg.close(); alles(); };
    const seite2 = new Adw.PreferencesPage();
    const frei = new Adw.PreferencesGroup();
    const nummer = Adw.SpinRow.new_with_range(1, 99, 1);
    nummer.title = 'Ordnernummer'; nummer.value = s.ordner;
    const nehmen = new Gtk.Button({ label: 'Übernehmen', valign: Gtk.Align.CENTER });
    nehmen.connect('clicked', () => nimm(Math.round(nummer.value)));
    nummer.add_suffix(nehmen);
    frei.add(nummer);
    const spezial = new Adw.ActionRow({ title: 'Spezialkarte', activatable: true });
    spezial.add_prefix(new Gtk.Image({ icon_name: 'starred-symbolic' }));
    spezial.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
    spezial.connect('activated', () => { dlg.close(); neueSpezialkarte(); });
    frei.add(spezial);
    seite2.add(frei);
    const reihen = ([...named, ...nur] as { n: number; t: string; e?: any }[]).filter((r) => r.n >= 1 && r.n <= 99).sort((a, b) => a.n - b.n);
    if (reihen.length) {
      const g = new Adw.PreferencesGroup({ title: 'Aus der Box' });
      for (const r of reihen) {
        const z = new Adw.ActionRow({ title: `${folderName(r.n)}  ${r.t}`, activatable: true, use_markup: false });
        // Cover erst laden, wenn die Zeile zu sehen ist.
        const platz = new Gtk.Image({ icon_name: 'folder-music-symbolic', pixel_size: 32, css_classes: ['dim-label'] });
        const halter = new Gtk.Box({ width_request: 40, height_request: 40, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER });
        halter.append(platz);
        z.add_prefix(halter);
        if (r.e?.cover) {
          const id = z.connect('map', () => {
            z.disconnect(id);
            try { const t = f.coverTextur?.({ number: r.n, entry: r.e }); if (t) { halter.remove(platz); halter.append(f.festesBild({ paintable: t, css_classes: ['card'] }, 40, 40)); } } catch (e) { printerr('cover: ' + e); }
          });
        }
        z.connect('activated', () => nimm(r.n));
        g.add(z);
      }
      seite2.add(g);
    }
    const tvd = new Adw.ToolbarView(); tvd.add_top_bar(new Adw.HeaderBar());
    tvd.set_content(seite2);
    dlg.content_height = reihen.length > 6 ? 600 : -1;
    dlg.set_child(tvd); dlg.present(f.win);
  };

  const alles = () => { stickerBild.visible = !fest; zeigeKopf(); zeigeSpiel(); zeigeWeg(); };
  alles();
  seiteAbbauen(ns);
  f.nav.push(ns);
  f._karte = { ordnerWahl, wegWahl };
  return ns;
}
