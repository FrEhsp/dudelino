// „Drucker ausrichten“ (wie CalibrationDialog.tsx in 0.7.4): Testseite drucken, an Etikett 1 ablesen, Korrektur speichern.
import type { Fenster } from './main';
import { enterDrueckt } from './weg';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import { plat } from '../../src/app/state';
import { buildTestPagePdf, calibrationFromReadings, describeCalibration, isIdentityCalibration, measureLinePlacement, NO_CALIBRATION, normalizeCalibration, readingsFromFields, scaleOff, validateCalibration } from '../../src/core/stickers/calibration';
import { slotsPerSheet } from '../../src/core/stickers/slots';
import { calibration, printOptions, saveCalibration, template } from '../../src/features/stickers/design';
import { calibrationFromStrip, describeShift, FIT_MAX_MM, lessMargin, movesPrint, stripFromCalibration } from '../../src/core/stickers/fitcheck';
import { activePrinter, ANY_PRINTER, printerLabel } from '../../src/features/stickers/printers';
import { paperName } from '../../src/features/stickers/summary';
import { druckDialog } from './druck';

function mm(text: string): number | undefined {
  const t = text.trim().replace(/[–−]/g, '-').replace(',', '.').replace(/\s*mm$/i, '');
  if (!t) return undefined;
  return /^[+-]?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

/** `nachher`: läuft, wenn der Dialog zu ist (Abbrechen, Speichern oder Schließen); „Drucker einrichten“ liest dann neu. */
export function ausrichtenDialog(f: Fenster, nachher?: () => void) {
  const t = template.value;
  const letztes = slotsPerSheet(t);
  const messen = measureLinePlacement(t);
  const datei = `Testseite ${t.name.replace(/[\\/:*?"<>|]+/g, ' ')}.pdf`;

  const d = new Adw.Dialog({ title: 'Drucker ausrichten', content_width: 480, content_height: 640 });
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const seite = new Adw.PreferencesPage({ description: 'Ausgleich für Drucker, die etwas daneben drucken.' });

  // Schritte wie in den anderen Abläufen: „Schritt N von M: …“ (Audit 0.4.8, L13).
  const alle = messen ? 4 : 3;
  const g1 = new Adw.PreferencesGroup({ title: `Schritt 1 von ${alle}: Testseite drucken`, description: 'Auf normales Papier, in echter Größe.' });
  const drucken = new Adw.ActionRow({ title: plat().printer ? 'Testseite drucken …' : 'Testseite speichern …', activatable: true });
  drucken.add_suffix(new Gtk.Image({ icon_name: plat().printer ? 'document-print-symbolic' : 'document-save-symbolic' }));
  const speichern = async () => {
    try { const pdf = await buildTestPagePdf(t, calibration.value); if (await plat().files.save(datei, pdf)) f.meldung('Testseite gespeichert'); }
    catch (e) { f.meldung(`Die Testseite ließ sich nicht erstellen: ${e?.message ?? e}`, { fehler: true }); }
  };
  drucken.connect('activated', () => plat().printer
    ? void druckDialog(f, { name: datei, page: t.page, echteGroesse: true, pdf: () => buildTestPagePdf(t, calibration.value), ohneDrucker: () => void speichern() })
    : void speichern());
  g1.add(drucken);
  if (plat().printer) {
    const alsPdf = new Adw.ActionRow({ title: 'Als PDF speichern …', activatable: true });
    alsPdf.add_suffix(new Gtk.Image({ icon_name: 'document-save-symbolic' }));
    alsPdf.connect('activated', () => void speichern());
    g1.add(alsPdf);
  }
  seite.add(g1);

  if (messen) {
    seite.add(new Adw.PreferencesGroup({ title: `Schritt 2 von ${alle}: ${messen.lengthMm / 10}-cm-Linie nachmessen`, description: 'Kürzer oder länger: Der Drucker skaliert („An Seite anpassen“, „Randlos“).' }));
  }
  const n = messen ? 3 : 2;
  seite.add(new Adw.PreferencesGroup({ title: `Schritt ${n} von ${alle}: Auf das Stickerpapier legen`, description: `Blatt auf das Stickerpapier „${t.name}“ legen, gegen das Licht halten.` }));

  const g4 = new Adw.PreferencesGroup({ title: `Schritt ${n + 1} von ${alle}: Zahlen an Sticker 1 ablesen`, description: 'Zahl an der Kante des Stickers. Genau: 0.' });
  const feld = (title) => { const r = new Adw.EntryRow({ title, input_purpose: Gtk.InputPurpose.NUMBER }); r.add_suffix(new Gtk.Label({ label: 'mm', css_classes: ['dim-label'] })); return r; };
  const x = feld('Waagerecht (linke Kante)'), y = feld('Senkrecht (obere Kante)');
  g4.add(x); g4.add(y);
  let x2, y2;
  if (letztes > 1) {
    const mehr = new Adw.ExpanderRow({ title: 'Ist der letzte Sticker weiter verrutscht?', subtitle: `Dann auch die Zahlen an Sticker ${letztes} eintragen.` });
    x2 = feld('Waagerecht (rechte Kante)'); y2 = feld('Senkrecht (untere Kante)');
    mehr.add_row(x2); mehr.add_row(y2);
    g4.add(mehr);
  }
  seite.add(g4);

  const stand = new Adw.PreferencesGroup();
  const jetzt = new Adw.ActionRow({ title: '', subtitle_lines: 0, use_markup: false });
  const zurueck = new Gtk.Button({ label: 'Zurücksetzen', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
  zurueck.connect('clicked', () => { saveCalibration(t.id, { ...NO_CALIBRATION }); f.meldung('Korrektur zurückgesetzt'); pruefen(); });
  jetzt.add_suffix(zurueck);
  stand.add(jetzt);
  seite.add(stand);
  tv.set_content(seite);

  const unten = new Gtk.Box({ spacing: 12, halign: Gtk.Align.END, margin_top: 8, margin_bottom: 12, margin_start: 16, margin_end: 16 });
  const ab = new Gtk.Button({ label: 'Abbrechen' });
  ab.connect('clicked', () => d.close());
  const ok = new Gtk.Button({ label: 'Korrektur speichern', css_classes: ['suggested-action'], sensitive: false });
  unten.append(ab); unten.append(ok);
  for (const e of [x, y, x2, y2]) if (e) enterDrueckt(e, () => ok);
  tv.add_bottom_bar(unten);

  let neu = null;
  const pruefen = () => {
    const cur = calibration.value;
    const werte = [x, y, x2, y2].map((r) => (r ? mm(r.text) : undefined));
    const falsch = werte.some((v) => Number.isNaN(v));
    const r = falsch ? null : readingsFromFields(werte);
    neu = r ? calibrationFromReadings(t, cur, r.topLeft, r.bottomRight) : null;
    const probleme = neu ? validateCalibration(neu) : [];
    const gross = neu ? scaleOff(neu) : null;
    for (const e of [x, y, x2, y2]) if (e) (Number.isNaN(mm(e.text)) ? e.add_css_class('error') : e.remove_css_class('error'));
    let text = isIdentityCalibration(cur) ? 'Bisher ohne Korrektur.' : `Aktuelle Korrektur: ${describeCalibration(cur)}.`;
    if (neu) text += ` Neu: ${describeCalibration(neu)}.`;
    if (falsch) text += ' Zahlen wie auf der Skala, z. B. 1,5 oder -0,5.';
    for (const p of probleme) text += ` ${p}`;
    if (gross) text += ` Der Drucker druckt etwa ${gross.percent} % ${gross.smaller ? 'zu klein' : 'zu groß'}.`;
    jetzt.title = text;
    zurueck.visible = !isIdentityCalibration(cur);
    ok.sensitive = !!neu && !falsch;
    ok.label = gross ? 'Trotzdem speichern' : 'Korrektur speichern';
  };
  for (const e of [x, y, x2, y2]) e?.connect('changed', pruefen);
  ok.connect('clicked', () => {
    if (!neu) return;
    saveCalibration(t.id, neu);
    f.meldung('Korrektur gespeichert');
    d.close();
  });
  if (nachher) d.connect('closed', () => nachher());
  pruefen();
  d.set_child(tv);
  d.present(f.win);
}

// „Drucker einrichten“ (PrinterSetupDialog.tsx in 0.7.4, Franks Wunsch 29.10.): wo am gedruckten Sticker ein weißer
// Streifen ist und wie breit. Gilt je Drucker und Papier. Die Testseite ist der Weg für „zu groß oder zu klein“.
export function druckerEinrichten(f: Fenster) {
  const t = template.value;
  const rand = printOptions.value.marginMm;
  let behalten = calibration.value;
  // Was eingetragen war, so wie es eingetragen war: ein Streifen nur so breit wie der weiße Rand verschiebt nichts und
  // ließ sich aus der Korrektur nicht zurücklesen, dann stand wieder „Keiner“ da (Frank 14.11.: „speichert das gar nicht“).
  const STREIFEN = 'dudelo-drucker-streifen', schluessel = `${activePrinter.value}|${t.id}`;
  let gemerkt = (() => { try { return JSON.parse(localStorage.getItem(STREIFEN) ?? '{}') ?? {}; } catch { return {}; } })();
  let ausKorrektur = stripFromCalibration(behalten, rand);
  let roh = gemerkt[schluessel];
  const passt = (a) => { try { const c = calibrationFromStrip(behalten, a, rand), b = normalizeCalibration(behalten); return c.offsetXMm === b.offsetXMm && c.offsetYMm === b.offsetYMm; } catch { return false; } };
  let start = roh && passt(roh) ? roh : ausKorrektur;
  const mmText = (v?: number) => (v ? String(v).replace('.', ',') : '');
  const name = activePrinter.value !== ANY_PRINTER ? printerLabel(activePrinter.value) : null;

  const d = new Adw.Dialog({ title: 'Drucker einrichten', content_width: 480 });
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const seite = new Adw.PreferencesPage();
  // Eine Frage, je Seite ein Feld, eine Skizze; den eingeplanten weißen Rand rechnet Dudelino selbst ab
  // (Frank 15.11.: „Ohne Visualisierung kapier ich hier nicht, was ich angeben soll“, „muss viel eindeutiger“).
  const g = new Adw.PreferencesGroup({
    title: 'Weißer Streifen auf dem gedruckten Sticker',
    description: `${name ?? 'Drucker'} mit ${paperName(t)}. Breite in mm, nur wo ein Streifen ist.`,
  });
  const feld = (title: string, mm0?: number) => {
    const r = new Adw.SpinRow({ title, digits: 1, adjustment: new Gtk.Adjustment({ lower: 0, upper: 15, step_increment: 0.5, page_increment: 1, value: mm0 ?? 0 }) });
    mitKomma(r);
    g.add(r);
    return r;
  };
  const vorher = (seite0: string) => (start.vertical?.side === seite0 ? start.vertical.mm : start.horizontal?.side === seite0 ? start.horizontal.mm : 0);
  const oben = feld('Oben', vorher('top')), untenF = feld('Unten', vorher('bottom'));
  const links = feld('Links', vorher('left')), rechts = feld('Rechts', vorher('right'));
  seite.add(g);

  // Skizze aus Bausteinen: weißer Sticker, darin der Druck, so weit verrutscht wie eingetragen.
  const g2 = new Adw.PreferencesGroup();
  const skizzeZeile = new Gtk.Box({ spacing: 16, margin_top: 4, margin_bottom: 4 });
  const sticker = new Gtk.Box({ css_classes: ['skizze-sticker'], width_request: 150, height_request: 96, valign: Gtk.Align.CENTER });
  const druck = new Gtk.Overlay({ css_classes: ['skizze-druck'], hexpand: true, vexpand: true });
  const pfeil = new Gtk.Image({ pixel_size: 32, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, css_classes: ['skizze-pfeil'] });
  druck.add_overlay(pfeil);
  druck.set_child(new Gtk.Box());
  sticker.append(druck);
  const stickerBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, valign: Gtk.Align.CENTER });
  stickerBox.append(sticker);
  stickerBox.append(new Gtk.Label({ label: 'Gedruckter Sticker', css_classes: ['caption', 'dim-label'] }));
  skizzeZeile.append(stickerBox);
  const ergebnis = new Gtk.Label({ wrap: true, xalign: 0, hexpand: true, valign: Gtk.Align.CENTER, css_classes: ['title-4'] });
  const randText = new Gtk.Label({ wrap: true, xalign: 0, css_classes: ['dim-label'], valign: Gtk.Align.CENTER });
  const textBox = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, valign: Gtk.Align.CENTER, hexpand: true });
  textBox.append(ergebnis); textBox.append(randText);
  skizzeZeile.append(textBox);
  g2.add(skizzeZeile);
  seite.add(g2);
  const g3 = new Adw.PreferencesGroup();
  const test = new Adw.ActionRow({ title: 'Druckt er zu groß oder zu klein?', subtitle: 'Mit einer Testseite ausmessen', activatable: true });
  test.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
  // Der Testseiten-Dialog liegt über diesem; danach geht es hier weiter. Beide ändern dieselbe Korrektur:
  // Hat er sie geändert, stehen hier die neuen Werte, sonst bleibt, was eingetragen war (Audit 0.5.5 R1).
  test.connect('activated', () => ausrichtenDialog(f, () => {
    const jetzt = calibration.value;
    if (JSON.stringify(normalizeCalibration(jetzt)) === JSON.stringify(normalizeCalibration(behalten))) return;
    behalten = jetzt;
    gemerkt = (() => { try { return JSON.parse(localStorage.getItem(STREIFEN) ?? '{}') ?? {}; } catch { return {}; } })();
    ausKorrektur = stripFromCalibration(behalten, rand);
    roh = gemerkt[schluessel];
    start = roh && passt(roh) ? roh : ausKorrektur;
    oben.value = vorher('top'); untenF.value = vorher('bottom');
    links.value = vorher('left'); rechts.value = vorher('right');
    pruefen();
  }));
  g3.add(test);
  seite.add(g3);
  tv.set_content(seite);

  const unten = new Gtk.Box({ spacing: 12, margin_top: 8, margin_bottom: 12, margin_start: 16, margin_end: 16 });
  const zurueck = new Gtk.Button({ label: 'Zurücksetzen', css_classes: ['flat'] });
  unten.append(zurueck); unten.append(new Gtk.Box({ hexpand: true }));
  const ab = new Gtk.Button({ label: 'Abbrechen' }); ab.connect('clicked', () => d.close());
  const ok = new Gtk.Button({ label: 'Speichern', css_classes: ['suggested-action'] });
  unten.append(ab); unten.append(ok);
  tv.add_bottom_bar(unten);

  const r1 = (v: number) => Math.round(v * 10) / 10;
  /** Zwei Gegenseiten zu einer Antwort: Streifen auf beiden heißt, der Druck sitzt um die halbe Differenz schief. */
  const paar = (a: number, b: number, sa: string, sb: string) => {
    if (!a && !b) return undefined;
    if (a && b) return a === b ? { side: sa, mm: rand } : a > b ? { side: sa, mm: r1((a - b) / 2 + rand) } : { side: sb, mm: r1((b - a) / 2 + rand) };
    return a ? { side: sa, mm: a } : { side: sb, mm: b };
  };
  const antwort = () => {
    const a: any = {};
    const v = paar(oben.value, untenF.value, 'top', 'bottom'), h = paar(links.value, rechts.value, 'left', 'right');
    if (v) a.vertical = v;
    if (h) a.horizontal = h;
    return a;
  };
  const randMm = mmText(rand) || '0';
  const pruefen = () => {
    const a = antwort(), netto = lessMargin(a, rand);
    const zuWeit = Math.max(netto.vertical?.mm ?? 0, netto.horizontal?.mm ?? 0) > FIT_MAX_MM;
    // Skizze: 1 mm Streifen = 6 Pixel, höchstens 30.
    const px = (mm: number) => Math.round(Math.min(30, mm * 6));
    druck.margin_top = px(oben.value); druck.margin_bottom = px(untenF.value);
    druck.margin_start = px(links.value); druck.margin_end = px(rechts.value);
    const v = netto.vertical?.mm ? netto.vertical.side : null, h = netto.horizontal?.mm ? netto.horizontal.side : null;
    // Pfeil: wohin der Druck rückt (oben/unten zuerst; beides steht im Satz daneben).
    const richtung = v === 'top' ? 'up' : v === 'bottom' ? 'down' : h === 'left' ? 'previous' : h === 'right' ? 'next' : null;
    pfeil.icon_name = richtung ? `go-${richtung}-symbolic` : null;
    pfeil.visible = !!richtung && !zuWeit;
    const etwas = Object.keys(a).length > 0;
    ergebnis.label = zuWeit
      ? `Mehr als ${FIT_MAX_MM} mm liegt meist am Druckfenster: dort „Tatsächliche Größe“ oder 100 % wählen und A4 statt Letter.`
      : movesPrint(netto) ? describeShift(netto)
      : etwas ? 'Passt. Nichts zu verschieben.' : 'Kein Streifen. Nichts zu verschieben.';
    randText.label = etwas && !zuWeit ? `Der eingeplante weiße Rand (${randMm} mm) ist schon abgezogen.` : '';
    randText.visible = !!randText.label;
    zuWeit ? ergebnis.add_css_class('warning') : ergebnis.remove_css_class('warning');
    ok.sensitive = !zuWeit;
  };
  for (const z of [oben, untenF, links, rechts]) z.connect('notify::value', pruefen);
  zurueck.connect('clicked', () => {
    for (const z of [oben, untenF, links, rechts]) z.value = 0;
    try { const rest = { ...gemerkt }; delete rest[schluessel]; localStorage.setItem(STREIFEN, JSON.stringify(rest)); } catch { /* egal */ }
    saveCalibration(t.id, { ...NO_CALIBRATION, ...(behalten.scaleX && behalten.scaleX !== 1 ? { scaleX: behalten.scaleX } : {}), ...(behalten.scaleY && behalten.scaleY !== 1 ? { scaleY: behalten.scaleY } : {}) });
  });
  ok.connect('clicked', () => {
    const a = antwort(), netto = lessMargin(a, rand);
    saveCalibration(t.id, calibrationFromStrip(behalten, a, rand));
    try { localStorage.setItem(STREIFEN, JSON.stringify({ ...gemerkt, [schluessel]: a })); } catch { /* gilt dann nur für die Korrektur */ }
    f.meldung(movesPrint(netto) ? `Gespeichert. ${describeShift(netto)}` : 'Gespeichert. Nichts zu verschieben.');
    d.close();
  });
  pruefen();
  d.set_child(tv);
  d.present(f.win);
}

/**
 * Zahlen mit Komma („0,5“ statt „0.5“), auch getippt (Audit 0.4.95). Der Rückgabewert von „input“ kommt in GJS
 * nicht an, darum setzt der Leerlauf den Wert selbst. Beim Abbau werden die Rückrufe gelöst (sonst GC-Warnung).
 */
function mitKomma(r: any): void {
  let ids: number[] = [];
  const an = () => {
    if (ids.length) return;
    ids = [
      r.connect('output', () => { r.text = r.value.toFixed(r.digits).replace('.', ','); return true; }),
      // GJS reicht den Out-Wert aus [1, v] nicht an GTK weiter: GTK setzte dann 0 (Plus/Minus und Wegklicken
      // machten den Wert zu 0, Freigabeprüfung 01.12.2026). Darum den Text mit Punkt zurückgeben und GTK selbst lesen lassen.
      r.connect('input', () => {
        const t = String(r.text).trim().replace(',', '.');
        if (t !== r.text) r.text = t;
        return [0, 0];
      }),
    ];
    r.text = r.value.toFixed(r.digits).replace('.', ',');
  };
  an();
  r.connect('realize', an);
  r.connect('unrealize', () => { for (const id of ids.splice(0)) r.disconnect(id); });
}
