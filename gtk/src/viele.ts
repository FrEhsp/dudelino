// „Viele Karten auf einmal“: Karten wählen, dann mit dem NFC-Leser eine nach der anderen,
// mit dem Handy über QR-Codes oder an der Box Schritt für Schritt.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import { beimWeg, menueMitTipp } from './weg';
import { effect } from '@preact/signals';
import { card, catalog, chooseCardMethod, openCardKey, plat, profile, releaseDecision, selection, settings } from '../../src/app/state';
import { extraSelection } from '../../src/features/cards/items';
import { ADMIN_MODE, cardToQrLine, qrGroups } from '../../src/core/tonuino/card';
import { boxGuide, effectiveAccess, type GuideStart } from '../../src/core/tonuino/boxguide';
import { phoneAppSteps, readCrashNotice, splitForPhoneApp, unknownNotice } from '../../src/core/tonuino/androidapp';
import { cardItems, cardTypeNote, isSelected, selectAll, setSelected, trackCounts } from '../../src/features/cards/items';
import { newRunMemory, withoutTheirCard, writeCards } from '../../src/features/cards/readerRun';
import { qrSheetPdf } from '../../src/features/cards/qrsheet';
import { boxScan } from '../../src/app/state';
import QRCode from 'qrcode';
import { Leinwand, textur } from './leinwand';
import { ansagenZeile, karteIst, kartenText, leserFehler, leserWahl, ohneLeser } from './karte';
import { pickReader } from '../../src/features/cards/readerPick';
import { spezialkarteDialog } from './spezialkarten';
import { bytesDialog, listeEinfuegenDialog, weitereKartenDialog } from './mehrkarten';
import { canTakeMode, chapterHint, playInOrder } from '../../src/features/cards/chapters';
import { format20, setFormat20 } from '../../src/features/cards/format20';
import { canRemoveExtra, removeExtraCard } from '../../src/features/cards/items';
import { wlanWeg } from './wlan';
import { schritteAnDerBox, ziffer } from './ziffer';
import { seiteAbbauen } from './bastler';
import { usbMoeglich, usbWeg } from './usbweg';
import { fertigText, karteGemerkt } from './kartenstand';
import { loadWritten, withoutCard, writtenRecord } from '../../src/features/cards/writtenStore';
import { folderName } from '../../src/core/tonuino/sd';
import type { CardMethod } from '../../src/app/state';
import type { QrCard } from '../../src/features/cards/qrsheet';

const fehlerText = (e: any) => (e?.message ?? String(e));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function qrBild(text: string, groesse = 220) {
  const bild = new Gtk.Picture({ content_fit: Gtk.ContentFit.CONTAIN, can_shrink: true, width_request: groesse, height_request: groesse, halign: Gtk.Align.CENTER });
  try {
    const q = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const n = q.modules.size, rand = 2, px = 8, lw = new Leinwand((n + 2 * rand) * px, (n + 2 * rand) * px), c = lw.getContext('2d');
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, lw.width, lw.height); c.fillStyle = '#000000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.modules.get(y, x)) c.fillRect((x + rand) * px, (y + rand) * px, px, px);
    bild.set_paintable(textur(lw));
  } catch (e) { printerr('qr: ' + e); }
  return bild;
}
const nummer = ziffer;

export function vieleKarten(f: Fenster) {
  const ns = new Adw.NavigationPage({ title: 'Viele Karten', tag: 'viele' });
  // Unten eine klare Fußleiste mit dem Hauptknopf, abgesetzt von der Liste.
  const tv = new Adw.ToolbarView({ bottom_bar_style: Adw.ToolbarStyle.RAISED_BORDER });
  const hb = new Adw.HeaderBar();
  tv.add_top_bar(hb);
  // Mehr Karten: Spezialkarten, weitere Karten, Zahlen und Bytes, Liste einfügen, altes Kartenformat.
  const ag = new Gio.SimpleActionGroup();
  const tat = (name, fn) => { const a = new Gio.SimpleAction({ name }); a.connect('activate', fn); ag.add_action(a); };
  tat('spezial', () => spezialkarteDialog(f));
  tat('weitere', () => weitereKartenDialog(f));
  tat('bytes', () => bytesDialog(f));
  tat('liste', () => listeEinfuegenDialog(f));
  const alt = Gio.SimpleAction.new_stateful('format20', null, GLib.Variant.new_boolean(format20.value));
  alt.connect('change-state', (a, v) => { a.set_state(v); setFormat20(v.get_boolean()); });
  ag.add_action(alt);
  ns.insert_action_group('viele', ag);
  const menue = new Gio.Menu(), m1 = new Gio.Menu(), m2 = new Gio.Menu();
  m1.append('Weitere Karten für einen Ordner …', 'viele.weitere');
  m1.append('Karte von Hand eingeben …', 'viele.bytes'); m1.append('Liste einfügen …', 'viele.liste');
  m2.append('Kartenformat für TonUINO 2.0', 'viele.format20');
  menue.append_section(null, m1); menue.append_section(null, m2);
  // Mehr als Punkte-Menü, „Spezialkarte“ als eigener Plus-Knopf.
  hb.pack_end(menueMitTipp({ icon_name: 'view-more-symbolic', menu_model: menue, tooltip_text: 'Mehr Karten' }));
  hb.pack_end(new Gtk.Button({ icon_name: 'list-add-symbolic', tooltip_text: 'Spezialkarte hinzufügen', action_name: 'viele.spezial' }));
  const banner = new Adw.Banner({ title: 'Kartenformat für TonUINO 2.0', button_label: 'Ausschalten' });
  banner.connect('button-clicked', () => setFormat20(false));
  tv.add_top_bar(banner);
  const spalten = new Gtk.Box({ spacing: 36, homogeneous: true, margin_start: 24, margin_end: 24, margin_top: 24, margin_bottom: 24 });
  const spalte = () => { const b = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 24, valign: Gtk.Align.START }); spalten.append(b); return b; };
  const links = spalte(), rechts = spalte();
  // Breite fest (höchstens 1040): die Klammer richtete sich sonst nach der Mindestbreite des Inhalts, die mit dem Weg
  // wechselt, und die Spalten rückten seitlich.
  const bin = new Adw.BreakpointBin({ width_request: 360, height_request: 300, child: new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, child: new Adw.Clamp({ maximum_size: 1040, tightening_threshold: 1040, child: spalten }) }) });
  const schmal = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 860sp') });
  schmal.add_setter(spalten, 'orientation', Gtk.Orientation.VERTICAL);
  schmal.add_setter(spalten, 'homogeneous', false);
  bin.add_breakpoint(schmal);
  // Schmal steht „Womit“ über der langen Liste, nicht erst nach allen Karten.
  schmal.connect('apply', () => spalten.reorder_child_after(rechts, null));
  schmal.connect('unapply', () => spalten.reorder_child_after(rechts, links));
  // Ohne Karten (keine SD-Karte, keine Spezialkarte): ein Zustand mit Weg hinaus statt einer leeren Seite.
  const leer = new Adw.StatusPage({ icon_name: 'media-flash-symbolic', title: 'Keine SD-Karte', vexpand: true });
  const leerKnoepfe = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, halign: Gtk.Align.CENTER });
  const oeffnen = new Gtk.Button({ label: 'SD-Karte öffnen', css_classes: ['pill', 'suggested-action'], action_name: 'win.oeffnen' });
  const spezialLeer = new Gtk.Button({ label: 'Spezialkarte hinzufügen', css_classes: ['pill'], action_name: 'viele.spezial' });
  leerKnoepfe.append(oeffnen); leerKnoepfe.append(spezialLeer);
  leer.set_child(leerKnoepfe);
  const inhaltStack = new Gtk.Stack();
  inhaltStack.add_named(bin, 'inhalt'); inhaltStack.add_named(leer, 'leer');
  tv.set_content(inhaltStack);
  // Der Hauptknopf steht fest unten, auch schmal nicht erst nach allen Zeilen.
  const fuss = new Gtk.Box({ spacing: 12, halign: Gtk.Align.CENTER, margin_top: 8, margin_bottom: 10, margin_start: 12, margin_end: 12, visible: false });
  tv.add_bottom_bar(fuss);
  ns.set_child(tv);

  // ---- Welche Karten ----
  const welche = new Adw.PreferencesGroup({ title: 'Welche Karten?' });
  const kb = new Gtk.Box({ spacing: 6, valign: Gtk.Align.CENTER });
  const alle = new Gtk.Button({ label: 'Alle', css_classes: ['flat'] }), keine = new Gtk.Button({ label: 'Keine', css_classes: ['flat'] });
  alle.connect('clicked', () => selectAll(cardItems.value, true)); keine.connect('clicked', () => selectAll(cardItems.value, false));
  // Wie der Filter in „Meine Box“: die Ordner, für die noch keine Karte gemerkt ist.
  const neue = new Gtk.Button({ label: 'Ohne Karte', css_classes: ['flat'], visible: false });
  const ordnerOhne = () => withoutCard(writtenRecord.value, catalog.value?.id, cardItems.value.filter((i) => i.folder !== undefined).map((i) => ({ folder: i.folder!, addedAt: catalog.value?.folders[folderName(i.folder!)]?.addedAt }))) ?? [];
  neue.connect('clicked', () => { selectAll(cardItems.value, false); selection.value = new Set(ordnerOhne().map((x) => x.folder)); });
  // Eigener Lauscher: das Gedächtnis ist erst kurz nach dem Öffnen gelesen, und „Karte ist fertig“ ändert nur dieses.
  const ausNeue = effect(() => { neue.visible = ordnerOhne().length > 0; });
  void loadWritten();
  kb.append(neue); kb.append(alle); kb.append(keine); welche.set_header_suffix(kb);
  const liste = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE });
  welche.add(liste);
  links.append(welche);
  let zeilen = [], schluessel = '';
  /** Warum die Box mit dieser Karte stumm bliebe (Ordner leer, Titel gibt es nicht …). */
  const warnung = (i: (typeof cardItems.value)[number]) => [i.needs, ...i.problems].filter(Boolean).join(' ');
  const listeNeu = () => {
    const items = cardItems.value;
    const k = items.map((i) => i.key + i.summary + (i.unsupported ?? warnung(i))).join();
    if (k !== schluessel) {
      schluessel = k;
      for (const z of zeilen) liste.remove(z.zeile);
      zeilen = [];
      for (const it of items) {
        const haken = new Gtk.CheckButton({ valign: Gtk.Align.CENTER });
        const zeile = new Adw.ActionRow({ title: it.folder !== undefined ? `${String(it.folder).padStart(2, '0')}  ${it.title}` : it.title, subtitle: it.unsupported ?? [it.summary, warnung(it)].filter(Boolean).join('\n'), subtitle_lines: 0, activatable_widget: haken, use_markup: false });
        if (it.unsupported || warnung(it)) zeile.add_css_class('warning');
        zeile.add_prefix(haken);
        if (it.extra && canRemoveExtra(it)) {
          const weg = new Gtk.Button({ icon_name: 'user-trash-symbolic', tooltip_text: 'Entfernen', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
          weg.connect('clicked', () => void removeExtraCard(it.extra.id).catch((e) => f.meldung(fehlerText(e))));
          zeile.add_suffix(weg);
        }
        haken.connect('toggled', () => { const jetzt = cardItems.value.find((c) => c.key === it.key) ?? it; if (haken.active !== isSelected(jetzt)) setSelected(jetzt, haken.active); });
        liste.append(zeile);
        zeilen.push({ zeile, haken, key: it.key });
      }
    }
    // Was das Kartenformat nicht kann (Admin-Karte bei 2.0), ist ohne Haken und grau; sonst fehlte sie still im PDF.
    for (const z of zeilen) { const it = items.find((c) => c.key === z.key); const an = !!it && isSelected(it) && !it.unsupported; if (z.haken.active !== an) z.haken.active = an; z.haken.sensitive = !it?.unsupported; z.zeile.sensitive = !it?.unsupported; }
    const n = gewaehlt().length;
    welche.description = n ? (n === 1 ? '1 Karte gewählt' : `${n} Karten gewählt`) : 'Noch keine gewählt';
    const ohneKarte = !card.value;
    leer.title = ohneKarte ? 'Keine SD-Karte' : 'Noch keine Karten';
    oeffnen.visible = ohneKarte;
    inhaltStack.visible_child_name = items.length ? 'inhalt' : 'leer';
    zeigeKapitel();
  };
  const gewaehlt = () => cardItems.value.filter((i) => isSelected(i) && !i.unsupported);

  // ---- Womit ----
  const caps = plat().capabilities;
  const ws = [
    ...(caps.nfcReader ? [{ id: 'reader', name: 'Mit dem NFC-Leser', icon: 'auth-smartcard-symbolic' }] : []),
    // Ohne Zubehör, Schritt für Schritt; zeigeBox gab es schon, nur die Wahl fehlte.
    { id: 'box', name: 'An der Box', icon: 'audio-speakers-symbolic' },
    { id: 'qr', name: 'QR-Codes fürs Handy', icon: 'phone-symbolic' },
    // Die Box schreibt die Karten selbst, eine nach der anderen.
    ...(usbMoeglich() ? [{ id: 'usb', name: 'USB an die Box', icon: 'media-removable-symbolic' }] : []),
    ...(caps.wifiBox ? [{ id: 'wifi', name: 'WLAN an die Box', icon: 'network-wireless-symbolic' }] : []),
  ];
  const womit = new Adw.PreferencesGroup();
  const wegWahl = new Adw.ComboRow({ title: 'Womit', model: Gtk.StringList.new(ws.map((w) => w.name)) });
  wegWahl.selected = Math.max(0, ws.findIndex((w) => w.id === settings.value.cardMethod));
  // Wie unter „Karte einrichten“: ein Symbol je Weg.
  const wegBild = new Gtk.Image({ icon_name: ws[wegWahl.selected]?.icon ?? 'phone-symbolic' });
  wegWahl.add_prefix(wegBild);
  wegWahl.connect('notify::selected', () => { const w = ws[wegWahl.selected]; if (w) wegBild.icon_name = w.icon; });
  womit.add(wegWahl);
  rechts.append(womit);
  // Kapitel einer Geschichte auf Karten, die nur eins davon spielen: eine Zeile für alle gewählten Ordner.
  const kapitel = new Adw.PreferencesGroup({ visible: false });
  rechts.append(kapitel);
  let kapitelZeile = null;
  const zeigeKapitel = () => {
    if (kapitelZeile) { kapitel.remove(kapitelZeile); kapitelZeile = null; }
    const h = chapterHint(gewaehlt());
    kapitel.visible = !!h;
    if (!h) return;
    kapitelZeile = textZeile(h.title, h.text, 'warning');
    kapitelZeile.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic' }));
    if (canTakeMode()) {
      const b = new Gtk.Button({ label: h.button, valign: Gtk.Align.CENTER }), key = openCardKey();
      b.connect('clicked', () => { b.sensitive = false; void playInOrder(h.items, key).catch((e) => { b.sensitive = true; f.meldung(`Speichern hat nicht geklappt: ${fehlerText(e)}`, { fehler: true }); }); });
      kapitelZeile.add_suffix(b);
    }
    kapitel.add(kapitelZeile);
  };
  const weg = new Adw.PreferencesGroup();
  rechts.append(weg);
  let wegTeile = [];
  const dazu = (w) => { weg.add(w); wegTeile.push(w); return w; };
  const textZeile = (t: string, unter?: string, kl?: string) => { const z = new Adw.ActionRow({ title: t, subtitle: unter ?? '', use_markup: false, title_lines: 0, subtitle_lines: 0 }); if (kl) z.add_css_class(kl); return z; };

  let usb = null;
  const zeigeWeg = () => {
    // Bleibt es bei „USB an die Box“, bleibt die Box verbunden.
    usb?.stop((ws[wegWahl.selected] ?? ws[0])?.id === 'usb'); usb = null;
    weg.visible = true;
    for (const w of wegTeile) weg.remove(w);
    wegTeile = []; weg.title = ''; weg.description = '';
    for (let c = fuss.get_first_child(); c; c = fuss.get_first_child()) fuss.remove(c);
    fuss.visible = false;
    const items = gewaehlt();
    const w = ws[wegWahl.selected] ?? ws[0];
    // Ohne Wahl sagt es „Welche Karten?“ schon („Noch keine gewählt“), hier nicht noch einmal.
    if (!items.length) { weg.visible = false; return; }
    if (w.id === 'reader') return zeigeLeser(items);
    if (w.id === 'qr') return zeigeQr(items);
    if (w.id === 'wifi') return wlanWeg(f, weg, wegTeile, fuss, items);
    if (w.id === 'usb') {
      const knopf = (label: string, haupt = false) => new Gtk.Button({ label, css_classes: haupt ? ['pill', 'suggested-action'] : ['pill'], halign: Gtk.Align.CENTER });
      const unten = (...k) => { for (const x of k) fuss.append(x); fuss.visible = true; };
      usb = usbWeg(f, { weg, dazu, fuss, rechts, knopf, unten, textZeile, seite: ns }, items);
      return;
    }
    zeigeBox(items);
  };

  // An der Box: für jede Karte die Schritte, aufklappbar.
  let start: GuideStart = 'blank';
  const zeigeBox = (items) => {
    weg.title = 'So geht’s';
    weg.description = 'Eine Karte nach der anderen, jeweils mit den Tasten der Box.';
    const zaehler = trackCounts(boxScan.value);
    if (items.some((it) => it.data.folder !== 0 || it.data.mode === ADMIN_MODE)) dazu(karteIst(start, (x) => { start = x; zeigeWeg(); }));
    const ton = ansagenZeile(f);
    if (ton) dazu(ton);
    items.forEach((it, i) => {
      const g = boxGuide(it.data, profile.value, { start, access: effectiveAccess(settings.value.adminAccess, profile.value), trackCount: (n) => zaehler.get(n), release: releaseDecision.value.release });
      const e = new Adw.ExpanderRow({ title: it.title, subtitle: it.summary, use_markup: false, expanded: i === 0 });
      e.add_prefix(nummer(i + 1));
      // Die Schritte erst beim Aufklappen: alle auf einmal kosteten GTK bei 40 Karten 7 Sekunden Anordnen.
      let gebaut = false;
      const schritte = () => {
        if (gebaut) return;
        gebaut = true;
        if (g.ok === false) e.add_row(textZeile(g.reason, undefined, 'warning'));
        else for (const z of schritteAnDerBox(g.guide.steps)) e.add_row(z);
      };
      if (e.expanded) schritte();
      e.connect('notify::expanded', schritte);
      dazu(e);
    });
    // Wie unter „Karte einrichten“: das Programm sieht die Karten nicht, der Knopf merkt sie („Ohne Karte“ im Regal).
    const ordner = items.map((i) => i.folder).filter(Boolean);
    if (!ordner.length || !catalog.value) return;
    const text = items.length === 1 ? 'Karte ist fertig' : 'Alle Karten sind fertig';
    const fertig = new Gtk.Button({ label: text, css_classes: ['pill', 'suggested-action'] });
    fertig.connect('clicked', () => { karteGemerkt(...ordner); fuss.remove(fertig); fuss.append(fertigText(text)); });
    fuss.append(fertig); fuss.visible = true;
  };

  // Mit dem Handy: die Karten als QR-Codes, je vier in einem Code.
  const zeigeQr = (items: QrCard[]) => {
    weg.title = 'So geht’s';
    weg.description = 'Mit der App „TonUINO NFC Tools“ (F-Droid).';
    const { readCrash, unknown } = splitForPhoneApp(items, (i) => i.data);
    if (readCrash.length) dazu(textZeile(readCrashNotice(readCrash.map((i) => i.title)), undefined, 'warning'));
    if (unknown.length) dazu(textZeile(unknownNotice(unknown.map((i) => i.title))));
    const gruppen = qrGroups(items, (i) => cardToQrLine(i.data, i.title), 4);
    // Codes vor den Schritten, ganz zu sehen bei 1366x768.
    const codes = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, max_children_per_line: 2, min_children_per_line: 1, column_spacing: 12, row_spacing: 12, margin_top: 12, margin_bottom: 12, homogeneous: true });
    gruppen.forEach((g, i) => {
      const b = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
      b.append(qrBild(g.map((x) => cardToQrLine(x.data, x.title)).join('\n'), 200));
      b.append(new Gtk.Label({ label: `${gruppen.length > 1 ? `Code ${i + 1} von ${gruppen.length}: ` : ''}${g.map((x) => x.title).join(', ')}`, wrap: true, max_width_chars: 30, justify: Gtk.Justification.CENTER, css_classes: ['caption'] }));
      codes.append(b);
    });
    // Als Zeile (PreferencesRow): andere Teile hängt die Gruppe hinter alle Zeilen.
    dazu(new Adw.PreferencesRow({ child: codes, activatable: false, selectable: false }));
    phoneAppSteps(gruppen.length > 1, true).forEach((st, i) => { const z = textZeile(st); z.add_prefix(nummer(i + 1)); dazu(z); });
    const pdf = new Gtk.Button({ label: 'Als PDF speichern', css_classes: ['pill', 'suggested-action'] });
    pdf.connect('clicked', async () => {
      try { const blob = await qrSheetPdf(gruppen, { boxName: catalog.value?.name, date: new Date() }); if (await plat().files.save('TonUINO-Karten-QR.pdf', blob)) f.meldung('Gespeichert.'); }
      catch (e) { f.meldung(`Das PDF ließ sich nicht erstellen: ${fehlerText(e)}`); }
    });
    fuss.append(pdf); fuss.visible = true;
  };

  // Mit dem NFC-Leser: alle der Reihe nach, mit Fortschritt.
  const gedaechtnis = newRunMemory();
  const zeigeLeser = (items) => {
    weg.title = '';
    weg.description = '';
    const offen = items.filter((i) => !gedaechtnis.done.has(i.key)).length;
    const los = new Gtk.Button({ label: offen < items.length ? `Weiter beschreiben (${offen} offen)` : `${items.length === 1 ? '1 Karte' : `${items.length} Karten`} beschreiben`, css_classes: ['pill', 'suggested-action'], sensitive: false });
    los.connect('clicked', () => void lauf(items));
    // Wie unter „Karte einrichten“: der Zustand des Lesers steht da, bevor man auf den Knopf drückt (vorher kam
    // „Der Dienst für NFC-Leser läuft nicht.“ erst als Meldung nach dem Klick).
    const zustand = dazu(textZeile('NFC-Leser wird gesucht …'));
    zustand.add_prefix(new Gtk.Image({ icon_name: 'auth-smartcard-symbolic' }));
    const nochmal = new Gtk.Button({ label: 'Noch einmal suchen', css_classes: ['pill'], visible: false });
    fuss.append(nochmal); fuss.append(los); fuss.visible = true;
    const hinweise = [];
    const anDerBox = () => { const i = ws.findIndex((w) => w.id === 'box'); if (i >= 0) wegWahl.selected = i; };
    const suchen = async () => {
      for (const z of hinweise.splice(0)) if (wegTeile.includes(z)) { weg.remove(z); wegTeile.splice(wegTeile.indexOf(z), 1); }
      zustand.title = 'NFC-Leser wird gesucht …'; zustand.subtitle = ''; nochmal.visible = false; los.sensitive = false;
      try {
        const l = await plat().nfc.listReaders();
        if (!wegTeile.includes(zustand)) return;
        const leser = pickReader(l);
        if (!leser) { zustand.title = 'NFC-Leser nicht gefunden'; nochmal.visible = true; hinweise.push(dazu(ohneLeser(anDerBox))); return; }
        zustand.title = 'NFC-Leser bereit';
        const wahl = leserWahl(l, leser, () => undefined);
        if (wahl) hinweise.push(dazu(wahl));
        los.sensitive = offen > 0;
      } catch (e) {
        if (!wegTeile.includes(zustand)) return;
        nochmal.visible = true;
        leserFehler(f, e, zustand, (z) => hinweise.push(dazu(z)), anDerBox);
      }
    };
    nochmal.connect('clicked', () => void suchen());
    void suchen();
  };

  const lauf = async (items, start = 0, ueber?: string) => {
    const nfc = plat().nfc;
    let leser;
    try { leser = pickReader(await nfc.listReaders()); } catch (e) { f.meldung(fehlerText(e), { fehler: true }); return; }
    if (!leser) { f.meldung('NFC-Leser nicht gefunden', { fehler: true }); return; }
    const dlg = new Adw.Dialog({ title: 'Karten beschreiben', content_width: 480 });
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, margin_top: 24, margin_bottom: 24, margin_start: 24, margin_end: 24 });
    const tvd = new Adw.ToolbarView(); tvd.add_top_bar(new Adw.HeaderBar()); tvd.set_content(box); dlg.set_child(tvd);
    const strg = new AbortController();
    const balken = new Gtk.ProgressBar({ show_text: true });
    const zeige = (titel: string, text: string, knoepfe: [string, () => void, boolean?][], icon?: string) => {
      let c = box.get_first_child(); while (c) { const n = c.get_next_sibling(); box.remove(c); c = n; }
      const fertig = items.filter((i) => gedaechtnis.done.has(i.key)).length;
      balken.fraction = fertig / items.length; balken.text = `${fertig} von ${items.length} fertig`;
      box.append(balken);
      if (icon) box.append(new Gtk.Image({ icon_name: icon, pixel_size: 56, css_classes: icon.includes('select') ? ['success'] : ['warning'] }));
      box.append(new Gtk.Label({ label: titel, css_classes: ['title-2'], wrap: true, justify: Gtk.Justification.CENTER }));
      if (text) box.append(new Gtk.Label({ label: text, wrap: true, justify: Gtk.Justification.CENTER }));
      const kb = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 8, margin_top: 12 });
      for (const [l, a, h] of knoepfe) { const b = new Gtk.Button({ label: l, css_classes: h ? ['suggested-action'] : [] }); b.connect('clicked', a); kb.append(b); }
      box.append(kb);
    };
    let jetzt = start, falsch = false;
    const anhalten = () => { strg.abort(); dlg.close(); };
    // Eigene Marke: das 'closed' eines alten Blatts darf die Marke des neuen nicht löschen.
    const marke = {};
    dlg.connect('closed', () => { strg.abort(); if (f._schreibt === marke) f._schreibt = false; zeigeWeg(); });
    f._schreibt = marke;
    dlg.present(f.win);
    let typ: string | undefined;
    const port = {
      waitForCard: async (signal) => { while (!signal.aborted) { const c = await nfc.waitForCard(leser, 1500); if (c) return c; } return null; },
      waitForRemoval: async (uid, signal) => { while (!signal.aborted) { const c = await nfc.waitForCard(leser, 250); if (!c || c.uid !== uid) return true; await sleep(350); } return false; },
      read: async () => { const r = await nfc.read(leser); typ = r.type; return r; },
      write: (data, uid) => nfc.write(leser, data, uid),
    };
    const neuStart = (uid) => { dlg.close(); void lauf(items, jetzt, uid); };
    try {
      const end = await writeCards(items, start, port, gedaechtnis, {
        waiting: (i) => { jetzt = i; zeige(`Karte ${i + 1}: ${items[i].title}`, `${items[i].summary}`, [['Anhalten', anhalten]]); },
        clash: (uid, key) => zeige('Diese Karte ist schon beschrieben', `„${items.find((x) => x.key === key)?.title ?? ''}“`, [['Trotzdem überschreiben', () => neuStart(uid)], ['Anhalten', anhalten]], 'dialog-information-symbolic'),
        occupied: (uid, raw) => zeige('Auf dieser Karte steht schon etwas.', `Jetzt: ${kartenText(raw)}\n\nLeere Karte nehmen oder diese überschreiben.`, [['Überschreiben', () => neuStart(uid), true], ['Anhalten', anhalten]], 'dialog-warning-symbolic'),
        writing: () => zeige('Wird geschrieben …', items[jetzt].title, []),
        verified: (_k, ok, back) => void (falsch = !!back && !ok),
        written: (key) => { if (falsch) return; const n = items.find((x) => x.key === key)?.folder; if (n) karteGemerkt(n); },
        remove: () => falsch
          ? zeige('Beim Nachlesen stand etwas anderes auf der Karte.', `„${items[jetzt].title}“ zählt noch nicht als beschrieben. Karte abnehmen.`, [['Noch einmal schreiben', () => neuStart(undefined), true], ['Anhalten', anhalten]], 'dialog-warning-symbolic')
          : zeige('Fertig. Karte abnehmen.', [`„${items[jetzt].title}“`, cardTypeNote(typ, profile.value)].filter(Boolean).join('\n\n'), [['Anhalten', anhalten]], cardTypeNote(typ, profile.value) ? 'dialog-warning-symbolic' : 'object-select-symbolic'),
      }, strg.signal, ueber);
      // Eine Karte kann im selben Lauf für eine andere überschrieben worden sein („Trotzdem überschreiben“).
      const fehlen = withoutTheirCard<any>(items, gedaechtnis);
      if (end.kind === 'done' && fehlen.length) zeige(`${items.length - fehlen.length} von ${items.length} Karten beschrieben`, `Noch ohne Karte: ${fehlen.map((i) => `„${i.title}“`).join(', ')}`, [['Fehlende Karten beschreiben', () => { jetzt = 0; neuStart(undefined); }, true], ['Schließen', () => dlg.close()]], 'dialog-information-symbolic');
      else if (end.kind === 'done') zeige('Alle Karten sind beschrieben.', '', [['Schließen', () => dlg.close(), true]], 'object-select-symbolic');
      else if (end.kind === 'failed') zeige('Das hat nicht geklappt.', fehlerText(end.error), [['Noch einmal versuchen', () => neuStart(undefined), true], ['Anhalten', anhalten]], 'dialog-error-symbolic');
    } catch (e) {
      if (!strg.signal.aborted) zeige('Das hat nicht geklappt.', fehlerText(e), [['Noch einmal versuchen', () => neuStart(undefined), true], ['Anhalten', anhalten]], 'dialog-error-symbolic');
    }
  };

  wegWahl.connect('notify::selected', () => { if (!ws[wegWahl.selected]) return; chooseCardMethod(ws[wegWahl.selected].id as CardMethod); zeigeWeg(); });
  let warte = 0, offen = false, anders = false;
  const aus = effect(() => {
    void cardItems.value; void selection.value; void extraSelection.value; void card.value;
    banner.revealed = format20.value; if (alt.state.get_boolean() !== format20.value) alt.set_state(GLib.Variant.new_boolean(format20.value));
    // Die Seite baut gleich selbst (unten); hier nur, was sich danach ändert.
    if (warte || !offen) { anders = offen; return; }
    warte = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { warte = 0; listeNeu(); if (!f._schreibt && !usb?.laeuft()) zeigeWeg(); return false; });
  });
  beimWeg(ns, () => { aus(); ausNeue(); if (warte) GLib.source_remove(warte); warte = 0; usb?.stop(); usb = null; });
  // Erst die Seite mit der Liste, der Weg daneben (Schritte, Codes) kommt nach: bis dahin dreht sich dort das Rad.
  listeNeu();
  if (gewaehlt().length) {
    const rad = new Adw.PreferencesRow({ activatable: false, selectable: false, child: new Gtk.Spinner({ spinning: true, margin_top: 18, margin_bottom: 18 }) });
    dazu(rad);
  }
  offen = true;
  warte = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 350, () => { warte = 0; if (anders) listeNeu(); zeigeWeg(); return GLib.SOURCE_REMOVE; });
  // Nur wenige Karten gewählt, und die stehen weiter unten (z. B. Folgen-Karten nach allen Ordnern): dorthin rollen.
  const hin = ns.connect('shown', () => {
    ns.disconnect(hin);
    const erste = zeilen.find((z) => z.haken.active);
    const sw = bin.child as Gtk.ScrolledWindow;
    if (!erste || !sw?.vadjustment) return;
    const [ok, b] = erste.zeile.compute_bounds(sw.get_child());
    if (ok && b.get_y() + 60 > sw.vadjustment.page_size) sw.vadjustment.value = Math.max(0, b.get_y() - 160);
  });
  f._viele = (id) => { const i = ws.findIndex((w) => w.id === id); if (i >= 0) wegWahl.selected = i; };
  seiteAbbauen(ns);
  f.nav.push(ns);
  return ns;
}
