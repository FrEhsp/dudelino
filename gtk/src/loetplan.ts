// Lötplan: fertige Fritzing-Bilder (Steckplatinen-Ansicht) aus dem Lötplan-Thread, Grundplan plus Extras,
// ganz oder Schritt für Schritt. Zweigeteilt wie die Sticker-Seite (Audit 2, 3.2): links die Wahl, die Drähte
// und was vor dem Löten nachzusehen ist; rechts der Plan, so groß wie Platz ist, mit Zoom.
// Die Drähte und ihre Belege kommen aus 0.7.4 (loetplanVerdrahtung, loetplanBelege): Unbelegtes steht nie als sicher da.
import Gtk from 'gi://Gtk?version=4.0';
import Graphene from 'gi://Graphene';
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gdk from 'gi://Gdk?version=4.0';
import { bild, HIER } from './pfade';
import { beimWeg, mitMerken, trenne } from './weg';
import { seiteAbbauen } from './bastler';
import { druckDialog } from './druck';
import { linkOeffnen } from './links';
import { plat } from '../../src/app/state';
import { extras as alleExtras, schema, type ExtraPlan } from '../../src/features/workshop/loetplanVerdrahtung';
import { SCHLIESST_AUS, type LoetplanWahl } from '../../src/features/workshop/loetplan';
import { WOZU } from '../../src/features/workshop/loetplanWozu';
import { waehle } from '../../src/features/workshop/loetplan';
import { BELEGE, begruendungVon, stufeVon, STUFE_TEXT } from '../../src/features/workshop/loetplanBelege';
import { bild as bildVon, listeVon } from '../../src/features/workshop/loetplanBild';
import { toWinAnsi } from '../../src/core/stickers/calibration';

const PLATINEN = [
  ['frei-nano', 'Ohne Platine (Nano)'],
  ['frei-every', 'Ohne Platine (Nano Every)'],
  ['classic', 'Classic Platine v1.7'],
  ['aio', 'All-in-One'],
  ['aioplus', 'All-in-One Plus'],
];
const TON = [['Lautsprecher', 'Lautsprecher'], ['Kopfhoererplatine', 'Kopfhörerplatine'], ['Buchse', 'Kopfhörerbuchse']];
/** Extras, die nicht im Gesamtplan stehen, haben einen eigenen Plan (Lötplan-Thread 13.11.): Schlüssel extra|platine|tasten bzw. schalter|beinchen → Datei in loetplan/extras/. */
const EINZELN = json('loetplan/extras-zuordnung.json');
/** Extras, die vorerst draußen bleiben (Lötplan-Prüfung 17.11.): Schlüssel extra|platine|tasten. */
const ENTFERNT = json('loetplan/entfernt.json');
/** Feste Hinweise zu Extras (Lötplan-Thread 17.11., gleicher Wortlaut wie im Web): extra|platine oder extra. */
const HINWEISE = json('loetplan/hinweise.json');
const KH: Record<string, LoetplanWahl['kh']> = { Lautsprecher: 'keine', Kopfhoererplatine: 'platine', Buchse: 'buchse' };
/** Warum zwei Extras nicht zusammen gehen (SCHLIESST_AUS im Kern), kurz. */
const STROM = ['schalter', 'pololu', 'akku', 'usbc'];
const paarGrund = (a: string, b: string, aio: boolean) => {
  const k = [a, b].sort().join('+');
  if (STROM.includes(a) && STROM.includes(b)) return 'nur eine Stromversorgung';
  return ({ 'drehgeber+poti': aio ? 'beide regeln die Lautstärke' : 'beide an A3', 'ledtasten+ring': 'beide an D5', 'akkumessung+ledtasten': 'beide an A5', 'ledtasten+lsaus': 'beide an D6', 'hperkennung+lsaus': 'beide am Lautsprecher' })[k] ?? '';
};

function json(pfad: string): Record<string, any> {
  try { const [, b] = GLib.file_get_contents(bild(pfad)); return JSON.parse(new TextDecoder().decode(b)); } catch { return {}; }
}
function grundSchluessel(p: string, t: string, ton: string): string {
  if (p === 'frei-nano' || p === 'frei-every') return `frei-${t}-${KH[ton]}-${p === 'frei-nano' ? 'nano' : 'every'}`;
  if (p === 'classic') return `classic-${t}-${KH[ton]}`;
  return `${p}-${t}`;
}
function grundplan(p: string, tasten: string, ton: string): string {
  if (p === 'frei-nano' || p === 'frei-every') return `loetplan/TonUINO-Classic-${tasten}Tasten-${ton}-${p === 'frei-nano' ? 'Nano' : 'NanoEvery'}`;
  if (p === 'classic') return `loetplan/TonUINO-Classic-Platine-${tasten}Tasten-${ton}`;
  return `loetplan/TonUINO-${p === 'aio' ? 'AiO' : 'AiOplus'}-${tasten}Tasten`;
}
/** Die Wahl dieser Seite als LoetplanWahl von 0.7.4. */
function wahlVon(p: string, t: string, ton: string, extras: string[], schalterPins?: number): LoetplanWahl {
  const frei = p === 'frei-nano' || p === 'frei-every';
  return { platine: (frei ? 'frei' : p) as LoetplanWahl['platine'], tasten: Number(t) as LoetplanWahl['tasten'], kh: KH[ton], ansicht: 'oben', nano: p === 'frei-every' ? 'every' : 'nano', extras: extras as LoetplanWahl['extras'], ...(schalterPins ? { schalter: schalterPins as LoetplanWahl['schalter'] } : {}) };
}
const esc = (s: string) => GLib.markup_escape_text(s, -1);

/** Die scharfe Fassung eines Plans: .svgz neben dem .png, wenn es sie gibt. */
const scharf = (png: string) => {
  // Gesamtpläne: eine Datei mit allen Schritten als Ebenen (gesamt/schichten/NAME.svgz), der Schritt hinter „#“ (Lötplan-Thread 13.11.).
  const m = png.match(/^(.*\/gesamt\/)bilder\/(.+?)(?:-schritt(\d+))?\.png$/);
  if (m) { const sch = `${m[1]}schichten/${m[2]}.svgz`; if (GLib.file_test(sch, GLib.FileTest.EXISTS)) return m[3] ? `${sch}#${m[3]}` : sch; }
  const s = png.replace(/\.png$/, '.svgz'); return s !== png && GLib.file_test(s, GLib.FileTest.EXISTS) ? s : png;
};
/** Vektorbild (auch mit Schritt hinter „#“ und weggelassenen Teilen hinter „?ohne=“)? */
const istSvg = (p: string) => /\.svgz(#\d+(:\w+)?)?(\?ohne=[\d,]*)?$/.test(p);
const ohneSchritt = (p: string) => p.replace(/(#\d+(:\w+)?)?(\?ohne=[\d,]*)?$/, '');
/** Teile (partID im SVG), die lp-zeichnen.js weglassen soll. Nur bei Vektorbildern: ein PNG bleibt, wie es ist. */
const mitOhne = (p: string, ids: string[]) => (ids.length && istSvg(p) ? `${p}?ohne=${ids.join(',')}` : p);

/** Die .fz (Fritzing-XML) aus der .fzz (Zip), ohne fremde Werkzeuge: Inhaltsverzeichnis lesen, Eintrag entpacken. */
function fzText(fzzPfad: string): string {
  const [, roh] = GLib.file_get_contents(fzzPfad);
  const dv = new DataView(roh.buffer, roh.byteOffset, roh.byteLength);
  let e = roh.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) return '';
  let p = dv.getUint32(e + 16, true);
  for (let i = dv.getUint16(e + 10, true); i > 0 && dv.getUint32(p, true) === 0x02014b50; i--) {
    const art = dv.getUint16(p + 10, true), groesse = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true);
    const name = new TextDecoder().decode(roh.subarray(p + 46, p + 46 + nl)), lh = dv.getUint32(p + 42, true);
    p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    if (!name.endsWith('.fz')) continue;
    const ab = lh + 30 + dv.getUint16(lh + 26, true) + dv.getUint16(lh + 28, true);
    const daten = roh.subarray(ab, ab + groesse);
    if (art === 0) return new TextDecoder().decode(daten);
    const strom = new Gio.ConverterInputStream({ base_stream: Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(daten)), converter: new Gio.ZlibDecompressor({ format: Gio.ZlibCompressorFormat.RAW }) });
    const teile: Uint8Array[] = []; let n = 0;
    for (;;) { const b = strom.read_bytes(1 << 20, null); if (!b.get_size()) break; const u = b.toArray(); teile.push(u); n += u.length; }
    const alles = new Uint8Array(n); let o = 0; for (const t of teile) { alles.set(t, o); o += t.length; }
    return new TextDecoder().decode(alles);
  }
  return '';
}
/** Die Drähte am Lautsprecher (partID im SVG = modelIndex × 10), samt aller Drahtstücke dazwischen. Aus der .fzz desselben Plans. */
const lsCache = new Map<string, string[]>();
function lsDraehte(fzzPfad: string): string[] {
  if (lsCache.has(fzzPfad)) return lsCache.get(fzzPfad);
  let weg = new Set<string>();
  try {
    const fz = fzText(fzzPfad);
    const ls = new Set<string>(), draht = new Map<string, string[]>();
    for (const m of fz.matchAll(/<instance moduleIdRef="([^"]*)" modelIndex="(\d+)"[^>]*>([\s\S]*?)<\/instance>/g)) {
      const [, mod, mi, rumpf] = m;
      if (/loudspeaker/i.test(mod) || /<title>Lautsprecher<\/title>/.test(rumpf)) ls.add(mi);
      else if (mod === 'WireModuleID') draht.set(mi, [...(rumpf.match(/<breadboardView[\s\S]*?<\/breadboardView>/)?.[0] ?? '').matchAll(/<connect connectorId="[^"]*" modelIndex="(\d+)"/g)].map((x) => x[1]));
    }
    const offen = [...draht.keys()].filter((d) => draht.get(d).some((x) => ls.has(x)));
    while (offen.length) {
      const d = offen.pop();
      if (weg.has(d)) continue;
      weg.add(d);
      for (const x of draht.get(d)) if (draht.has(x) && !weg.has(x)) offen.push(x);
      for (const [x, z] of draht) if (!weg.has(x) && z.includes(d)) offen.push(x);
    }
  } catch (e) { printerr(`loetplan: Lautsprecher-Drähte in ${fzzPfad} nicht gefunden: ${e?.message ?? e}`); weg = new Set(); }
  const ids = [...weg].map((x) => String(Number(x) * 10));
  lsCache.set(fzzPfad, ids);
  return ids;
}

/** Die Wahl bleibt über Zurück und Neustart (wie 0.7.4, features/workshop/loetplan.ts: waehle/load). */
const WAHL_KEY = 'tonuino-studio-gtk:loetplan';
function wahlLaden(): { platine?: string; tasten?: string; ton?: string; extras?: string[]; pins?: number } {
  try { const r = JSON.parse(localStorage.getItem(WAHL_KEY) ?? '{}'); return r && typeof r === 'object' ? r : {}; } catch { return {}; }
}
/** Die Wahl von 0.7.4 (aus „Firmware aufspielen“) als Wahl dieser Seite merken, bevor sie aufgeht. */
export function wahlAusKern(w: { platine: string; tasten: number; kh: string; nano: string; extras: string[]; schalter?: number }) {
  const ton = Object.entries(KH).find(([, v]) => v === w.kh)?.[0];
  const platine = w.platine === 'frei' ? (w.nano === 'every' ? 'frei-every' : 'frei-nano') : w.platine;
  wahlMerken({ platine, tasten: String(w.tasten), ...(ton ? { ton } : {}), extras: [...w.extras], ...(w.schalter ? { pins: w.schalter } : {}) });
}
function wahlMerken(w: object) {
  try { localStorage.setItem(WAHL_KEY, JSON.stringify(w)); } catch { /* gilt dann nur für diesmal */ }
}
const ZEICHNER = () => GLib.build_filenamev([HIER, 'lp-zeichnen.js']);
/** Ausschnitt um die Schaltung je Bild (mit Schritt und weggelassenen Teilen), aus lp-zeichnen.js „rahmen“: „x0,y0,x1,y1,z“.
 *  Die Fritzing-Bilder haben viel weißen Rand; gezeigt wird nur der Ausschnitt, die Dateien und das PDF bleiben ganz (Audit 0.5.5, L1). */
const RAHMEN = new Map<string, string>();
const rahmenZahlen = (r?: string) => { const z = (r ?? '').split(',').map(Number); return z.length === 5 && z.every(Number.isFinite) && z[2] > z[0] && z[3] > z[1] ? z : [0, 0, 1, 1, 1]; };

/** Der Fritzing-Plan hell, auch im Dunkeln: schwarze Drähte und Teile bleiben sichtbar (Audit R1, Layout 1). */
let blattCss: Gtk.CssProvider | null = null;
function blattFarben() {
  if (blattCss) return;
  blattCss = new Gtk.CssProvider();
  blattCss.load_from_string('.lp-blatt { background-color: #ffffff; color: #1e1e1e; }');
  Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), blattCss, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
}

/** Ein Plan als PNG ohne Durchsicht (weißer Grund) für das PDF, im eigenen Prozess gezeichnet: die Seite bleibt bedienbar. */
function planPng(pfad: string, breite: number): Promise<Uint8Array> {
  if (!istSvg(pfad)) return Promise.resolve(GLib.file_get_contents(pfad)[1]);
  const imProzess = () => {
    let pb = GdkPixbuf.Pixbuf.new_from_file_at_scale(ohneSchritt(pfad), breite, -1, true);
    if (pb.get_has_alpha()) pb = pb.composite_color_simple(pb.get_width(), pb.get_height(), GdkPixbuf.InterpType.BILINEAR, 255, 64, 0xffffff, 0xffffff);
    return pb.save_to_bufferv('png', [], [])[1];
  };
  return new Promise((ok, fehler) => {
    try {
      const proz = Gio.Subprocess.new(['gjs', '-m', ZEICHNER(), pfad, String(breite), 'png'], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
      proz.communicate_async(null, null, (_p, res) => {
        try {
          const [, aus, err] = proz.communicate_finish(res);
          if (proz.get_successful() && aus?.get_size()) { ok(aus.get_data()); return; }
          printerr(`loetplan: PDF-Bild nicht gezeichnet (${pfad}): ${err ? new TextDecoder().decode(err.get_data()).trim() : ''}`);
          ok(imProzess());
        } catch (e) { try { ok(imProzess()); } catch (e2) { fehler(e2); } }
      });
    } catch (e) { printerr(`loetplan: Zeichner nicht gestartet: ${e?.message ?? e}`); try { ok(imProzess()); } catch (e2) { fehler(e2); } }
  });
}

export function loetplanSeite(start?: string, f?: any) {
  // Alle Rückrufe der Seite merken und beim Schließen trennen, sonst hält GJS die Seite fest (Audit R1, stabil 6).
  const l: [any, number][] = [];
  const seite = mitMerken(l, () => loetplanBauen(start, f));
  beimWeg(seite, () => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { trenne(l); return GLib.SOURCE_REMOVE; }));
  return seite;
}

function loetplanBauen(start?: string, f?: any) {
  blattFarben();
  const gesamt = json('loetplan/gesamt/gesamtplaene.json');
  const quellen = json('loetplan/quellen.json');
  const ART = { quelle: 0, gegenprobe: 1, vergleich: 2, 'vergleich-tng': 3 };
  const zeigeQuellen = (schluessel: string[]) => {
    let r; while ((r = quellenListe.get_first_child())) quellenListe.remove(r);
    const gesehen = new Set<string>(), alle = [];
    for (const k of schluessel) for (const q of quellen.plaene?.[k]?.forum ?? []) if (q.url && !gesehen.has(q.url)) { gesehen.add(q.url); alle.push(q); }
    alle.sort((a, b) => (ART[a.art] ?? 9) - (ART[b.art] ?? 9));
    for (const q of alle) {
      const titel = q.thema ? `${q.titel} (#${q.beitrag})` : q.titel;
      const zeile = new Adw.ActionRow({ title: titel, subtitle: q.hinweis ?? (q.art === 'vergleich-tng' ? 'Schaltplan im TNG-Quelltext' : ''), subtitle_lines: 0, title_lines: 0, use_markup: false, activatable: true, tooltip_text: q.url });
      zeile.add_suffix(new Gtk.Image({ icon_name: 'adw-external-link-symbolic' }));
      zeile.connect('activated', () => { quellenPop.popdown(); linkOeffnen(f, q.url); });
      quellenListe.append(zeile);
    }
    quellenKnopf.visible = alle.length > 0;
    quellenKnopf.label = `Quellen (${alle.length})`;
  };

  // ---------- links: Wahl, Extras, Hinweise, Drähte ----------
  const links = new Adw.PreferencesPage();
  const g = new Adw.PreferencesGroup({ title: 'Die Box' });
  const platine = new Adw.ComboRow({ title: 'Platine', model: Gtk.StringList.new(PLATINEN.map((x) => x[1])) });
  const tasten = new Adw.ComboRow({ title: 'Tasten', model: Gtk.StringList.new(['3 Tasten', '5 Tasten']) });
  const ton = new Adw.ComboRow({ title: 'Ton', model: Gtk.StringList.new(TON.map((x) => x[1])) });
  for (const r of [platine, tasten, ton]) g.add(r);
  links.add(g);

  // Jedes Extra hat jetzt einen Fritzing-Plan (Lötplan-Thread 13.11.): wieder eine Gruppe.
  const gx = new Adw.PreferencesGroup({ title: 'Extras' });
  links.add(gx);
  // Unter den Extras: Was hier dazukommt oder wegfällt, schiebt die Schalter nicht unter dem Zeiger weg (Audit R2, Lötplan 4).
  const pruef = new Adw.PreferencesGroup({ title: 'Vor dem Löten nachsehen' });
  links.add(pruef);
  const schalter = new Map<string, any>();
  const fest: [any, number][] = [];
  const schalterGruppe = (id: string) => {
    const r = new Adw.SwitchRow({ subtitle_lines: 0 });
    // Bleibt für die ganze Seite: nicht mit den Zeilen trennen, die bei jeder Wahl neu entstehen.
    mitMerken(fest, () => r.connect('notify::active', () => { if (!baut) { if (r.active) neuesExtra = id; neu(); } }));
    schalter.set(id, r); gx.add(r);
    // Die Beinchen-Frage direkt unter dem Ein/Aus-Schalter, sobald er an ist (Audit R2, Lötplan 2).
    if (id === 'schalter') { beinchen = beinchenZeile(); beinchen.visible = false; gx.add(beinchen); }
    return r;
  };
  // Beinchen des Ein/Aus-Schalters (fragt 0.7.4, bevor es den Plan zeigt).
  let pins: number | undefined;
  let beinchen: any = null;

  const was = new Adw.PreferencesGroup({ title: 'Teile' });
  links.add(was);
  const draehte = new Adw.PreferencesGroup({ title: 'Drähte' });
  links.add(draehte);
  // Fertig gelötet: weiter zum Test (wie 0.7.4).
  const danach = new Adw.PreferencesGroup();
  const testen = new Adw.ActionRow({ title: 'Box testen', activatable: true, action_name: 'win.boxtest' });
  testen.add_prefix(new Gtk.Image({ icon_name: 'applications-science-symbolic' }));
  testen.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
  danach.add(testen);
  links.add(danach);
  let dynamisch: any[] = [];
  const dynRueck: [any, number][] = [];
  const dazu = (gr, w) => { gr.add(w); dynamisch.push([gr, w]); return w; };
  /** Aufgeklappte Teile-Zeilen bleiben nach dem Neuaufbau offen (Audit R1, Werkstatt 14). */
  const offen = new Set<string>();

  // ---------- rechts: der Plan ----------
  // Ganz schmal steht der Schritt in einer eigenen Zeile unter den Umschaltern, sonst bleibt vom Titel nur „…“ (Audit R2, Lötplan 3).
  const leiste = new Gtk.Box({ spacing: 8, margin_start: 12, margin_end: 12, margin_top: 8, margin_bottom: 8 });
  const schrittZeile = new Gtk.Box({ spacing: 8, hexpand: true });
  const art = new Gtk.Box({ css_classes: ['linked'] });
  const ganz = new Gtk.ToggleButton({ label: 'Ganzer Plan', active: true });
  const schritte = new Gtk.ToggleButton({ label: 'Schritt für Schritt', group: ganz });
  art.append(ganz); art.append(schritte);
  const zurueck = new Gtk.Button({ icon_name: 'go-previous-symbolic', tooltip_text: 'Schritt zurück', css_classes: ['flat'] });
  const schrittTitel = new Gtk.Label({ css_classes: ['heading'], wrap: true, justify: Gtk.Justification.CENTER, hexpand: true });
  const vor = new Gtk.Button({ icon_name: 'go-next-symbolic', tooltip_text: 'Nächster Schritt', css_classes: ['flat'] });
  schrittZeile.append(zurueck); schrittZeile.append(schrittTitel); schrittZeile.append(vor);
  art.halign = Gtk.Align.START;
  leiste.append(art); leiste.append(schrittZeile);
  const zoomBox = new Gtk.Box({ css_classes: ['linked'] });
  const raus = new Gtk.Button({ icon_name: 'zoom-out-symbolic', tooltip_text: 'Kleiner' });
  const passt = new Gtk.Button({ icon_name: 'zoom-fit-best-symbolic', tooltip_text: 'Ganz zeigen' });
  const rein = new Gtk.Button({ icon_name: 'zoom-in-symbolic', tooltip_text: 'Größer' });
  for (const b of [raus, passt, rein]) zoomBox.append(b);
  const mehr = new Gio.Menu();
  mehr.append('Drucken …', 'lp.drucken');
  mehr.append('Als PDF speichern …', 'lp.pdf');
  mehr.append('In Fritzing öffnen', 'lp.fritzing');
  const mehrKnopf = new Gtk.MenuButton({ icon_name: 'document-print-symbolic', menu_model: mehr, tooltip_text: 'Drucken und Speichern', css_classes: ['flat'] });
  // Offen deckte der Tooltip den ersten Menüpunkt zu (Audit R2, Lötplan 7).
  mehrKnopf.connect('notify::active', () => { mehrKnopf.tooltip_text = mehrKnopf.active ? null : 'Drucken und Speichern'; });

  const plan = new Gtk.Picture({ can_shrink: true, content_fit: Gtk.ContentFit.CONTAIN, halign: Gtk.Align.CENTER, valign: Gtk.Align.START });
  // Mittig auch in der Höhe: Ist der Plan breiter als der Platz, bleibt der Rest oben und unten gleich (Audit 0.5.5, L2).
  const blatt = new Gtk.Box({ css_classes: ['card', 'lp-blatt'], halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, margin_top: 6, margin_bottom: 18, margin_start: 18, margin_end: 18 });
  plan.margin_top = plan.margin_bottom = plan.margin_start = plan.margin_end = 12;
  blatt.append(plan);
  const rollen = new Gtk.ScrolledWindow({ child: blatt, vexpand: true, hexpand: true });
  const rechts = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
  // Was nicht belegt ist, steht auch über dem Plan, nicht nur in der Liste links.
  const achtung = new Adw.Banner({ revealed: false, button_label: 'Zeigen' });
  achtung.connect('button-clicked', () => {
    split.show_sidebar = true;
    // Die Gruppe steht jetzt unter den Extras: dorthin rollen.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      const sc = pruef.get_ancestor(Gtk.ScrolledWindow.$gtype) as Gtk.ScrolledWindow;
      const [ok, p] = sc ? pruef.compute_point(sc.get_child(), new Graphene.Point({ x: 0, y: 0 })) : [false, null];
      if (ok) sc.vadjustment.value = Math.max(0, p.y - 12); else links.scroll_to_top();
      return GLib.SOURCE_REMOVE;
    });
  });
  // Extras mit eigenem Plan fehlen im ganzen Plan: das steht als Zustand darüber (Audit R1, Werkstatt 3).
  const eigene = new Adw.Banner({ revealed: false, button_label: 'Zeigen' });
  eigene.connect('button-clicked', () => { const z = eigeneZiel; schritte.active = true; schritt = z; zeigeBild(); });
  // Schritt für Schritt ohne eigene Fritzing-Bilder (Grundplan ohne Extra): die Schritte aus 0.7.4 als Text
  // neben dem ganzen Plan (Audit 0.4.8, 17). Gezeichnet wird nichts, das Bild bleibt der Fritzing-Plan.
  const kasten = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, css_classes: ['card', 'lp-blatt'], margin_start: 18, margin_end: 18, margin_bottom: 6, visible: false });
  const kastenText = new Gtk.Label({ wrap: true, xalign: 0, use_markup: true, margin_top: 10, margin_bottom: 10, margin_start: 12, margin_end: 12, selectable: false });
  kasten.append(kastenText);
  rechts.append(achtung); rechts.append(eigene); rechts.append(leiste); rechts.append(kasten); rechts.append(rollen);
  // Zoom immer sichtbar unter dem Plan (Frank 12.11.: „ein Zoom in den Plan bräuchte es“), wie auf der Sticker-Seite.
  const untenLeiste = new Gtk.Box({ spacing: 12, margin_start: 18, margin_end: 18, margin_top: 6, margin_bottom: 10 });
  const zoomText = new Gtk.Label({ css_classes: ['dim-label', 'numeric'], hexpand: true, xalign: 1 });
  // Quellen unter dem Plan: Forum-Beiträge mit Link, dazu der Hinweis (Frank 13.11., über den Lötplan-Thread).
  const quellenListe = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'] });
  const quellenRollen = new Gtk.ScrolledWindow({ child: quellenListe, hscrollbar_policy: Gtk.PolicyType.NEVER, propagate_natural_height: true, max_content_height: 460, width_request: 380 });
  const quellenPop = new Gtk.Popover({ child: quellenRollen });
  // Nie breiter als das Fenster, sonst öffnet es bei 390 gar nicht (Audit R1, Layout 4).
  quellenPop.connect('show', () => { const w = quellenKnopf.get_root()?.get_width() ?? 0; quellenRollen.width_request = w > 0 ? Math.max(200, Math.min(380, w - 48)) : 380; });
  const quellenKnopf = new Gtk.MenuButton({ label: 'Quellen', popover: quellenPop, css_classes: ['flat'], direction: Gtk.ArrowType.UP });
  untenLeiste.append(quellenKnopf); untenLeiste.append(zoomText); untenLeiste.append(zoomBox);
  rechts.append(untenLeiste);

  // Zoom wie auf der Sticker-Seite: 1 = der Ausschnitt um die Schaltung passt ganz in den Platz.
  let zoom = 1, seitenVerh = 0.75, platz = 0;
  /** Höhe durch Breite des gezeigten Ausschnitts (ohne bekannten Ausschnitt: des ganzen Bilds). */
  const verhVon = (pfad: string) => {
    let v = seitenVerh;
    try { const [, w, h] = GdkPixbuf.Pixbuf.get_file_info(ohneSchritt(pfad)); if (w && h) v = h / w; } catch { /* bleibt */ }
    if (!RAHMEN.has(pfad)) return v;
    const [x0, y0, x1, y1] = rahmenZahlen(RAHMEN.get(pfad));
    return v * (y1 - y0) / (x1 - x0);
  };
  // Den Ausschnitt einmal je Bild im eigenen Prozess bestimmen, dann einpassen und zeichnen.
  let rahmenProz: Gio.Subprocess | null = null;
  const rahmenHolen = (pfad: string) => {
    if (rahmenProz?._pfad === pfad) return;
    rahmenProz?.force_exit();
    const fertig = (r: string) => {
      RAHMEN.set(pfad, r);
      if (plan._pfad !== pfad) return;
      seitenVerh = verhVon(pfad); platz = 0; spaeter();
    };
    try {
      const proz = (rahmenProz = Gio.Subprocess.new(['gjs', '-m', ZEICHNER(), pfad, '0', 'rahmen'], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE));
      proz._pfad = pfad;
      proz.communicate_utf8_async(null, null, (_p, res) => {
        if (rahmenProz === proz) rahmenProz = null;
        try {
          const [, aus, err] = proz.communicate_utf8_finish(res);
          if (proz.get_if_signaled()) return;
          if (!proz.get_successful()) printerr(`loetplan: Ausschnitt nicht bestimmt (${pfad}): ${(err ?? '').trim()}`);
          fertig(proz.get_successful() ? (aus ?? '').trim() : '0,0,1,1,1');
        } catch (e) { logError(e); fertig('0,0,1,1,1'); }
      });
    } catch (e) { logError(e); fertig('0,0,1,1,1'); }
  };
  const passen = () => {
    const w = rollen.get_width() - 36 - 24, h = rollen.get_height() - 24 - 24;
    if (w <= 0 || h <= 0) return;
    const breite = Math.max(120, Math.round(Math.min(w, h / seitenVerh) * zoom));
    plan.width_request = breite; plan.height_request = Math.round(breite * seitenVerh);
    raus.sensitive = zoom > 1.01; rein.sensitive = zoom < 8;
    plan.set_cursor_from_name(zoom > 1.01 ? 'grab' : 'zoom-in');
    zoomText.label = zoom > 1.01 ? `${Math.round(zoom * 100)} %` : '';
    neuZeichnen(breite);
  };
  // Geht das Zeichnen im eigenen Prozess nicht (kein gjs, Fehler): hier zeichnen und es ins Log schreiben (Audit R1, stabil 2).
  const hierZeichnen = (pfad: string, px: number) => {
    try {
      // Auch hier nur der Ausschnitt: das ganze Bild entsprechend größer, dann zuschneiden.
      const [x0, y0, x1, y1] = rahmenZahlen(RAHMEN.get(pfad));
      let pb = GdkPixbuf.Pixbuf.new_from_file_at_scale(ohneSchritt(pfad), Math.min(6000, Math.round(px / (x1 - x0))), -1, true);
      const W = pb.get_width(), H = pb.get_height(), x = Math.floor(x0 * W), y = Math.floor(y0 * H);
      pb = pb.new_subpixbuf(x, y, Math.max(1, Math.min(W - x, Math.round((x1 - x0) * W))), Math.max(1, Math.min(H - y, Math.round((y1 - y0) * H))));
      plan.set_paintable(Gdk.Texture.new_for_pixbuf(pb)); plan._px = pb.get_width();
    }
    catch (e) { printerr(`loetplan: ${pfad} lässt sich nicht zeichnen: ${e?.message ?? e}`); }
  };
  // Die Pläne sind SVG (Fritzing-Export): immer in der gezeigten Größe zeichnen, damit nichts unscharf wird (Frank 13.11.).
  let zeichnenUhr = 0, zeichnenAb: Gio.Cancellable | null = null, zeichner: Gio.Subprocess | null = null;
  const neuZeichnen = (breite: number) => {
    const pfad: string = plan._pfad ?? '';
    if (!istSvg(pfad)) return;
    if (!RAHMEN.has(pfad)) { rahmenHolen(pfad); return; }
    const px = Math.min(4000, Math.round(breite * Math.max(1, plan.get_scale_factor())));
    // Kleiner gezeigt reicht das schon gezeichnete Bild; neu erst, wenn es deutlich größer wird oder viel zu groß ist (Speicher).
    if (plan._px && px <= plan._px * 1.05 && px >= plan._px * 0.4) return;
    if (zeichnenUhr) GLib.source_remove(zeichnenUhr);
    // Während des Zoomens zieht GTK das alte Bild mit; scharf gezeichnet wird erst, wenn der Zoom kurz ruht,
    // und zwar in einem eigenen Prozess (Frank 13.11.: „Zoomen nicht besonders flüssig“).
    zeichnenUhr = GLib.timeout_add(GLib.PRIORITY_DEFAULT, plan._px ? 250 : 0, () => {
      zeichnenUhr = 0;
      zeichnenAb?.cancel();
      const ab = (zeichnenAb = new Gio.Cancellable());
      const ziel = Math.min(4000, Math.round(px * (plan._px ? 1.3 : 1))); // etwas Vorrat, damit der nächste Zoomschritt nicht gleich wieder zeichnet
      try {
        // Nur ein Zeichner zur Zeit: der vorige wird beendet, Pixel kommen über die Leitung (keine Zwischendateien, Audit R1).
        zeichner?.force_exit();
        const proz = (zeichner = Gio.Subprocess.new(['gjs', '-m', ZEICHNER(), pfad, String(ziel), 'roh', RAHMEN.get(pfad)], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE));
        proz.communicate_async(null, ab, (_p, res) => {
          try {
            const [, aus, err] = proz.communicate_finish(res);
            if (zeichner === proz) zeichner = null;
            if (ab.is_cancelled() || plan._pfad !== pfad) return;
            if (!proz.get_successful() || !aus || aus.get_size() < 12) {
              // Vom Nachfolger beendet: nichts zu tun. Sonst ins Log und hier zeichnen.
              if (proz.get_if_signaled()) return;
              printerr(`loetplan: Zeichner ohne Bild (${pfad}): ${err ? new TextDecoder().decode(err.get_data()).trim() : ''}`);
              hierZeichnen(pfad, ziel);
              return;
            }
            const daten = aus.get_data();
            const [w, h, stride] = new Uint32Array(daten.buffer.slice(daten.byteOffset, daten.byteOffset + 12));
            plan.set_paintable(Gdk.MemoryTexture.new(w, h, Gdk.MemoryFormat.R8G8B8A8, new GLib.Bytes(daten.subarray(12)), stride));
            plan._px = w;
          } catch (e) { if (!ab.is_cancelled()) { logError(e); if (plan._pfad === pfad) hierZeichnen(pfad, ziel); } }
        });
      } catch (e) { logError(e); hierZeichnen(pfad, ziel); }
      return GLib.SOURCE_REMOVE;
    });
  };
  // Neu einpassen, wenn sich der sichtbare Platz ändert: die Seitengröße der Rollbalken meldet das.
  // Statt einer Bilduhr, die 60-mal pro Sekunde für immer lief (Audit 0.4.5, E5).
  let einpassen = 0;
  const spaeter = () => { if (!einpassen) einpassen = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { einpassen = 0; const k = rollen.get_width() * 10000 + rollen.get_height(); if (k !== platz) { platz = k; passen(); } return GLib.SOURCE_REMOVE; }); };
  const ha = rollen.hadjustment, va = rollen.vadjustment;
  ha.connect('notify::page-size', spaeter);
  va.connect('notify::page-size', spaeter);
  rollen.connect('map', spaeter);
  // Zoomen um einen Punkt: was unter dem Zeiger liegt, bleibt dort liegen. Die neue Rollstelle wird gesetzt, sobald
  // die Rollbalken die neue Größe kennen; schnelle Zoomschritte rechnen mit der Stelle, die kommen wird (Audit R1, Werkstatt 4).
  let ziel: { h: number; v: number; cw: number; ch: number; bis: number } | null = null;
  // So groß ist der Inhalt: Bild plus Ränder von Bild (2 × 12) und Blatt (18 + 18 bzw. 6 + 18); kleiner als der Platz steht er in der Mitte.
  const inhalt = () => ({ cw: plan.width_request + 60, ch: plan.height_request + 48 });
  const anwenden = () => {
    if (!ziel) return;
    let fertig = true;
    if (Math.abs(ha.upper - Math.max(ha.page_size, ziel.cw)) < 4) ha.value = ziel.h; else fertig = false;
    if (Math.abs(va.upper - Math.max(va.page_size, ziel.ch)) < 4) va.value = ziel.v; else fertig = false;
    if (fertig || GLib.get_monotonic_time() > ziel.bis) ziel = null;
    // Gesetzt wird oft mitten im Anordnen (Signal der Rollbalken): Dann rückt GTK das Blatt nicht nach, die Rollbalken
    // stehen richtig, das Bild aber in der Ecke, bis zum nächsten Rollen (Audit R2, nach N3). Danach noch einmal anordnen.
    if (!nachziehen) nachziehen = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { nachziehen = 0; rollen.get_child()?.queue_allocate(); return GLib.SOURCE_REMOVE; });
  };
  let nachziehen = 0;
  for (const a of [ha, va]) for (const s of ['changed', 'notify::upper']) a.connect(s, anwenden);
  // Solange der Zeiger stillsteht, bleibt die Stelle der ersten Drehung der Anker: Ist das Blatt noch schmaler als der Platz,
  // steht es mittig und die Stelle wandert; neu gemessen würde jeder Schritt das Verrutschte übernehmen (Audit R3, Lötplan 5).
  // Konnte eine Richtung zuletzt nicht rollen (Blatt kleiner als der Platz), wird dort neu gemessen: sonst springt das Blatt
  // in dem Moment, in dem es größer wird als der Platz, auf einmal zum alten Anker (Frank 14.11.: „zuckt immer noch“).
  let anker: { x: number; y: number; fx: number; fy: number; kh: boolean; kv: boolean } | null = null;
  const zoomeUm = (neu: number, px?: number, py?: number) => {
    neu = Math.min(8, Math.max(1, neu));
    if (Math.abs(neu - zoom) < 0.001) return;
    const s = ziel ?? { h: ha.value, v: va.value, ...inhalt() };
    const x = px ?? ha.page_size / 2, y = py ?? va.page_size / 2;
    const links0 = Math.max(0, (ha.page_size - s.cw) / 2), oben0 = Math.max(0, (va.page_size - s.ch) / 2);
    const mfx = Math.min(1, Math.max(0, (s.h + x - links0) / Math.max(1, s.cw))), mfy = Math.min(1, Math.max(0, (s.v + y - oben0) / Math.max(1, s.ch)));
    const gleich = px !== undefined && anker && Math.abs(anker.x - x) < 2 && Math.abs(anker.y - y) < 2;
    const fx = gleich && !anker!.kh ? anker!.fx : mfx, fy = gleich && !anker!.kv ? anker!.fy : mfy;
    zoom = neu; passen();
    const n = inhalt();
    const links1 = Math.max(0, (ha.page_size - n.cw) / 2), oben1 = Math.max(0, (va.page_size - n.ch) / 2);
    const klemme = (v: number, max: number) => Math.min(Math.max(0, v), Math.max(0, max));
    const wh = fx * n.cw + links1 - x, wv = fy * n.ch + oben1 - y;
    // Eigene Kopie: schon das erste configure() ruft anwenden(), das ziel leeren kann (JS-Fehler beim Einpassen, Audit 0.5.5).
    const z = (ziel = { h: klemme(wh, n.cw - ha.page_size), v: klemme(wv, n.ch - va.page_size), ...n, bis: GLib.get_monotonic_time() + 1000000 });
    anker = px !== undefined ? { x, y, fx, fy, kh: Math.abs(z.h - wh) > 0.5, kv: Math.abs(z.v - wv) > 0.5 } : null;
    // Rollbalken gleich auf die neue Größe und Stelle stellen, noch vor dem Anordnen: dann kommt das Blatt im selben
    // Bild an der neuen Stelle an, statt erst groß in der alten Ecke und ein Bild später an der richtigen (Frank 14.11.: „zuppelt“).
    ha.configure(z.h, 0, Math.max(ha.page_size, n.cw), ha.step_increment, ha.page_increment, ha.page_size);
    va.configure(z.v, 0, Math.max(va.page_size, n.ch), va.step_increment, va.page_increment, va.page_size);
    anwenden();
  };
  raus.connect('clicked', () => zoomeUm(zoom / 1.25));
  rein.connect('clicked', () => zoomeUm(zoom * 1.25));
  passt.connect('clicked', () => zoomeUm(1));
  // Mausrad mit Strg zoomt, Doppelklick wechselt zwischen ganz und groß, Ziehen mit der Maus schiebt, zwei Finger zoomen.
  const rad = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.VERTICAL });
  let zeiger: [number, number] | null = null;
  const bewegung = new Gtk.EventControllerMotion();
  bewegung.connect('motion', (_m, x, y) => { if (anker && (Math.abs(anker.x - x) >= 2 || Math.abs(anker.y - y) >= 2)) anker = null; zeiger = [x, y]; });
  bewegung.connect('leave', () => { zeiger = null; anker = null; });
  rollen.add_controller(bewegung);
  rad.connect('scroll', (c, _dx, dy) => { if (!(c.get_current_event_state() & 4 /* CONTROL */)) { anker = null; return false; } 
    // Nach der Stärke der Drehung: Touchpads und fein rastende Mausräder schicken viele kleine Schritte, die vorher
    // jeder als voller Schritt von 15 % zählten. Das Bild sprang dann in großen Sätzen (Frank 14.11.: „zuckt“).
    const pixel = c.get_unit?.() === Gdk.ScrollUnit.SURFACE;
    const schritt = pixel ? -dy / 40 : -dy;
    zoomeUm(zoom * Math.pow(1.15, Math.max(-3, Math.min(3, schritt))), zeiger?.[0], zeiger?.[1]); return true; });
  rad.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
  rollen.add_controller(rad);
  const doppel = new Gtk.GestureClick();
  doppel.connect('pressed', (_g, n, x, y) => { if (n !== 2) return; const [ok, p] = plan.compute_point(rollen, new Graphene.Point({ x, y })); zoomeUm(zoom > 1.01 ? 1 : 2.5, ok ? p.x : undefined, ok ? p.y : undefined); });
  plan.add_controller(doppel);
  const schieben = new Gtk.GestureDrag();
  let schiebStart = [0, 0];
  schieben.connect('drag-begin', () => { schiebStart = [ha.value, va.value]; if (zoom > 1.01) plan.set_cursor_from_name('grabbing'); });
  schieben.connect('drag-update', (_g, dx, dy) => { if (zoom <= 1.01 || Math.abs(dx) + Math.abs(dy) < 3) return; ziel = null; anker = null; ha.value = schiebStart[0] - dx; va.value = schiebStart[1] - dy; });
  schieben.connect('drag-end', () => plan.set_cursor_from_name(zoom > 1.01 ? 'grab' : null));
  // Am Rollbereich, nicht am Bild: das Bild wandert beim Schieben mit, seine Koordinaten auch, und das wackelt (Frank 12.11.).
  rollen.add_controller(schieben);
  const finger = new Gtk.GestureZoom();
  let vorher = 1;
  finger.connect('begin', () => (vorher = zoom));
  finger.connect('scale-changed', (gz, fk) => { const [ok, mx, my] = gz.get_bounding_box_center(); zoomeUm(vorher * fk, ok ? mx : undefined, ok ? my : undefined); });
  rollen.add_controller(finger);
  // Tasten wie in 0.7.4 (LoetplanTool.tsx): + und − zoomen, 0 zeigt den ganzen Plan; im Schritt blättern ← und →.
  const tasten0 = new Gtk.EventControllerKey();
  tasten0.connect('key-pressed', (_c, kv, _code, mod) => {
    if (mod & (4 | 8 | 0x4000000) /* Strg, Alt, Super */) return false;
    const k = Gdk.keyval_name(kv);
    if (k === 'plus' || k === 'KP_Add' || k === 'equal') { zoomeUm(zoom * 1.25); return true; }
    if (k === 'minus' || k === 'KP_Subtract') { zoomeUm(zoom / 1.25); return true; }
    if (k === '0' || k === 'KP_0') { zoomeUm(1); return true; }
    return false;
  });

  const split = new Adw.OverlaySplitView({ sidebar: links, content: rechts, sidebar_width_fraction: 0.36, min_sidebar_width: 320, max_sidebar_width: 440, show_sidebar: true });

  // ---------- Zustand ----------
  let datei = '', fzz = '', eintrag = null, schritt = 0, baut = false, textBild = null, grundBild = null;
  /** Kein Knacken / Kopfhörer erkennen: Der Lautsprecher hängt am Extra. Seine direkten Drähte fehlen dann im Gesamt- bzw. Grundplan (Audit R3, Lötplan 1). */
  let lsExtra: { id: string; titel: string; schritt: number } | null = null, lsWeg: string[] = [];
  /** Wohin „Zeigen“ im Banner über dem Plan führt. */
  let eigeneZiel = 0;
  /** Gerade eingeschaltetes Extra: Schritt für Schritt springt zu seinem Schritt (Audit R3, Lötplan 7). */
  let neuesExtra: string | null = null;
  /** Die gemerkte Wahl, einmal beim ersten Aufbau angewandt. */
  const gemerkt = wahlLaden();
  let gemerkteExtras: Set<string> | null = new Set(Array.isArray(gemerkt.extras) ? gemerkt.extras : []);
  if ([2, 3, 4].includes(gemerkt.pins)) pins = gemerkt.pins;
  /** Die Extras mit eigenem Plan, die zum Gesamtplan dazukommen: als weitere Schritte. */
  let einzeln: { id: string; titel: string; pfad: string; fzz: string; quelle: string }[] = [];
  /** Für das PDF: Kopf, Drähte, Hinweise der jetzigen Wahl. */
  let pdfKopf: string[] = [], pdfKabel: any[] = [], pdfHinweise: string[] = [], pdfFest: string[] = [];
  let titelVon = (k: string) => k;
  const sw = () => [...schalter.entries()].filter(([, r]) => r.visible && r.sensitive && r.active).map(([k]) => k);

  /** Die Schritte: Fritzing-Bilder je Schritt (Gesamtplan, dann jedes Extra mit eigenem Plan), sonst die Text-Schritte aus 0.7.4. */
  const bildSchritte = () => {
    const roh = bildSchritteRoh();
    // Der Grundplan bleibt Schritt für Schritt mit Text, die Extras kommen als Bild-Schritte dazu (Klicktest 17.11., Werkstatt 3).
    const g = roh[0], ts = grundBild?.schritte ?? [];
    if (!g || g.titel === 'Ganzer Plan' || !ts.length) return roh;
    return [...ts.map((x) => ({ ...g, titel: x.titel, txt: x, tb: grundBild, grund: x.key })), ...roh.slice(1)];
  };
  const bildSchritteRoh = () => [
    // Schritt-Titel wie der Schalter links (Audit R2, Lötplan 6): Schritt k+1 ist das k-te Extra des Gesamtplans.
    ...(eintrag?.schritte?.length ? eintrag.schritte.map((x, i) => ({ ...x, titel: i > 0 && eintrag.extras?.[i - 1] ? titelVon(eintrag.extras[i - 1]) : x.titel, pfad: `loetplan/gesamt/${x.bild}`, fzz })) : einzeln.length ? [{ titel: eintrag ? 'Ganzer Plan' : 'Grundplan', pfad: `${datei}.png`, fzz }] : []),
    ...einzeln,
  ];
  const schrittListe = () => { const b = bildSchritte(); return b.length ? b : textBild?.schritte ?? []; };
  const bildDatei = () => { const b = bildSchritte(); return !ganz.active && b[schritt] ? b[schritt].pfad : `${datei}.png`; };
  const fzzDatei = () => { const b = bildSchritte(); return !ganz.active && b[schritt]?.fzz ? b[schritt].fzz : fzz; };
  const zeigeBild = () => {
    const nGrund = bildSchritte().length - einzeln.length;
    // Gesamt- oder Grundplan (nicht der eigene Plan eines Extras): ohne die direkten Lautsprecher-Drähte.
    const imGrund = ganz.active || schritt < nGrund || !bildSchritte().length;
    // Text-Schritt des Grundplans: nur was bis dahin gebaut ist, seine Drähte kräftig (Audit 0.4.95, Lötplan-Thread 26.11.).
    const roh0 = scharf(bild(bildDatei()));
    // Ohne Extras gibt es keine Bild-Schritte, nur die Text-Schritte: deren key gilt dann für den ganzen Plan.
    const bs = bildSchritte();
    const gk = ganz.active ? undefined : bs.length ? bs[schritt]?.grund : textBild?.schritte?.[schritt]?.key;
    const mitGrund = gk && istSvg(roh0) ? (/#\d+$/.test(roh0) ? `${roh0}:${gk}` : `${roh0}#1:${gk}`) : roh0;
    const pfad = mitOhne(mitGrund, imGrund && lsExtra ? lsWeg : []);
    seitenVerh = verhVon(pfad);
    if (plan._pfad !== pfad) {
      // Das alte Bild sofort weg: nie den Plan der vorigen Wahl zeigen (Audit R1, stabil 2).
      zeichnenAb?.cancel(); zeichner?.force_exit(); zeichner = null;
      plan._pfad = pfad; plan._px = 0;
      if (istSvg(pfad)) { plan.set_paintable(null); passen(); } else plan.set_filename(pfad);
    }
    const liste = schrittListe(), n = liste.length;
    const zeigeSchritte = !ganz.active && n > 0;
    schrittZeile.visible = zurueck.visible = vor.visible = zeigeSchritte;
    schrittTitel.label = zeigeSchritte ? `Schritt ${schritt + 1} von ${n}: ${liste[schritt].titel}` : '';
    const mitBild = bildSchritte().length > 0;
    const txt = !zeigeSchritte ? null : mitBild ? liste[schritt].txt ?? null : liste[schritt];
    const tb = mitBild ? liste[schritt]?.tb : textBild;
    kasten.visible = !!txt;
    if (txt) {
      // Was die Überschrift schon sagt, nicht noch einmal als Punkt (Audit R1, Werkstatt 17).
      // Mit Pololu geht das andere Bein von Play/Pause an Pololu A, nicht an GND (wie in der Drahtliste).
      const pol = mitBild && sw().includes('pololu');
      const draehte = listeVon(tb, txt.key).filter((d) => d.nach || !txt.kurz.includes(d.von)).map((d) => `${d.farbe ? `<span foreground="${esc(d.farbe)}">●</span> ` : '• '}${esc(d.von)}${d.nach ? ` → ${esc(pol && d.nach === 'das andere Bein jeder Taste' ? 'das andere Bein jeder Taste außer Play/Pause' : d.nach)}` : ''}`);
      kastenText.label = [`<b>${esc(txt.kurz)}</b>`, ...draehte, txt.achtung ? `<span weight="bold">Achtung:</span> ${esc(txt.achtung)}` : ''].filter(Boolean).join('\n');
    }
    zurueck.sensitive = schritt > 0; vor.sensitive = schritt < n - 1;
    // Im ganzen Plan fehlen die Extras mit eigenem Plan: kurz sagen, in welchem Schritt sie stehen.
    const ab = nGrund;
    const lsText = lsExtra ? lsHinweis() : '';
    if (ganz.active) {
      eigene.title = [lsText, ...einzeln.filter((e) => !lsExtra || e.titel !== lsExtra.titel).map((e) => `${e.titel}: siehe Schritt ${ab + einzeln.indexOf(e) + 1}.`)].filter(Boolean).join(' · ');
      eigene.revealed = einzeln.length > 0;
      eigeneZiel = lsExtra ? lsExtra.schritt : ab;
    } else {
      // Auch Schritt für Schritt: Im Grundplan fehlt der Lautsprecher-Anschluss mit Absicht.
      eigene.title = lsText;
      eigene.revealed = !!lsText && imGrund && bildSchritte().length > 0;
      eigeneZiel = lsExtra?.schritt ?? 0;
    }
    platz = 0; spaeter(); // neu einpassen
  };

  // Nur die Tatsache, kurz (Frank 15.11.: „Das oben find ich kaum verständlich“).
  const lsAn = () => (lsExtra?.id === 'hperkennung' ? 'an der Kopfhörer-Erkennung' : 'am Bauteil gegen das Knacken');
  const lsHinweis = () => (lsExtra ? `Der Lautsprecher hängt ${lsAn()}, siehe Schritt ${lsExtra.schritt + 1}.` : '');
  const neu = () => {
    if (baut) return;
    baut = true;
    trenne(dynRueck);
    try { mitMerken(dynRueck, neuBauen); } finally { baut = false; }
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { zeigeBild(); return GLib.SOURCE_REMOVE; });
  };
  const neuBauen = () => {
    const p = PLATINEN[platine.selected][0];
    const t = tasten.selected === 0 ? '3' : '5';
    const tn = TON[ton.selected][0];
    const aio = p === 'aio' || p === 'aioplus';
    ton.visible = !aio;
    const gk = grundSchluessel(p, t, tn);
    // Die Gesamtpläne dieser Box: aus den Schlüsseln von gesamtplaene.json, wie viele es auch werden.
    const gplaene = Object.keys(gesamt).filter((k) => k.startsWith(`${gk}|`)).map((k) => ({ key: k, set: k.slice(gk.length + 1).split('+') }));
    const imGesamt = new Set(gplaene.flatMap((y) => y.set));
    /** Der Gesamtplan mit den meisten der gewählten Extras (keins: der Grundplan). */
    const bester = (an: string[]) => gplaene.filter((y) => y.set.every((k) => an.includes(k))).sort((a, b) => b.set.length - a.set.length)[0] ?? null;

    // Welche Extras gibt es für diese Box? Aus 0.7.4 (Text, Teile, Sperren), mit Fritzing-Plan oder ohne.
    const plaene: ExtraPlan[] = alleExtras(wahlVon(p, t, tn, [], pins));
    for (const x of plaene) if (!schalter.has(x.id)) schalterGruppe(x.id);
    const eigenerPlan = (k: string) => (k === 'schalter' ? !!EINZELN['schalter|2'] : !!EINZELN[`${k}|${p}|${t}`]);
    const titel = (k: string) => plaene.find((y) => y.id === k)?.titel ?? k;
    titelVon = titel;
    // Sperren aus dem Kern (5 Tasten, Ton), kurz.
    const kernGrund = (x: ExtraPlan) => {
      if ((x.id === 'lsaus' || x.id === 'hperkennung') && tn !== 'Lautsprecher') return 'Nur mit Ton: Lautsprecher';
      const i = x.gesperrt.indexOf(':');
      return i > 0 ? x.gesperrt.slice(0, i) : x.gesperrt;
    };
    for (const [k, r] of schalter) {
      const x = plaene.find((y) => y.id === k);
      // Titel und Tooltip immer von dieser Platine (Audit R1, Werkstatt 11).
      if (x) { r.title = x.titel; r.tooltip_text = WOZU[k] ?? x.kurz ?? null; }
      r.visible = !!x && !ENTFERNT[k === 'schalter' ? '' : `${k}|${p}|${t}`] && (!!x.gesperrt || imGesamt.has(k) || eigenerPlan(k));
      if (gemerkteExtras?.has(k) && r.visible) r.active = true;
      if (!r.visible || x?.gesperrt) r.active = false;
    }
    gemerkteExtras = null;
    // Ohne Akku keine Akku-Anzeige: schon hier aus, damit die Sperren unten (z. B. „Tasten mit LED“) es wissen (Audit R3, Lötplan 4).
    const akkuZeile = schalter.get('akku'), messZeile = schalter.get('akkumessung');
    if (messZeile && akkuZeile?.visible && !akkuZeile.active) messZeile.active = false;
    const jetzt0 = [...schalter.entries()].filter(([, r]) => r.visible && r.active).map(([k]) => k);
    // Was ohne eigenen Plan ist, muss in den Gesamtplan.
    const ohneEigen = jetzt0.filter((k) => !eigenerPlan(k));
    for (const [k, r] of schalter) {
      if (!r.visible) continue;
      const x = plaene.find((y) => y.id === k);
      let grund = '';
      if (x?.gesperrt) grund = kernGrund(x);
      // Gemessen wird an der Zelle von „Akku statt Powerbank“ (Kern: „Gehört zum Extra …“); ohne Akku keine Zelle (Audit R2, Lötplan 10).
      else if (k === 'akkumessung' && schalter.get('akku')?.visible && !jetzt0.includes('akku')) grund = `Nur mit „${titel('akku')}“`;
      else if (!r.active) {
        // Ausschlüsse wie 0.7.4 (SCHLIESST_AUS): gleiche Pins oder nur ein Weg für den Strom.
        const gegen = (SCHLIESST_AUS[k] ?? []).filter((j) => jetzt0.includes(j));
        if (gegen.length) {
          const warum = gegen.length === 1 ? paarGrund(k, gegen[0], aio) : '';
          grund = `Nicht zusammen mit ${gegen.map(titel).join(', ')}${warum ? `: ${warum}` : ''}`;
        } else if (!eigenerPlan(k)) {
          // Ohne eigenen Plan nur, wenn ein Gesamtplan alles zusammen zeigt.
          const brauche = [...ohneEigen, k];
          if (!gplaene.some((y) => brauche.every((b) => y.set.includes(b)) && y.set.every((b) => b === k || jetzt0.includes(b)))) {
            const gegen2 = ohneEigen.filter((j) => !gplaene.some((y) => y.set.includes(j) && y.set.includes(k)));
            grund = `Nicht zusammen mit ${(gegen2.length ? gegen2 : ohneEigen).map(titel).join(', ')}`;
          }
        }
      }
      r.sensitive = !grund;
      r.subtitle = grund;
    }
    const jetzt = sw();
    if (beinchen) beinchen.visible = jetzt.includes('schalter');

    const b = bester(jetzt);
    eintrag = b ? gesamt[b.key] : null;
    if (eintrag) { datei = `loetplan/gesamt/${eintrag.bild.replace(/\.png$/, '')}`; fzz = `loetplan/gesamt/${eintrag.fritzing}`; }
    else { datei = grundplan(p, t, tn); fzz = `${datei}.fzz`; }
    const imPlan = new Set(b?.set ?? []);
    // Der Schalter-Plan nach der Beinchen-Wahl unter „Teile“ (Audit R1, Werkstatt 1).
    const einzelSchluessel = (k: string) => (k === 'schalter' ? (pins ? `schalter|${pins}` : '') : `${k}|${p}|${t}`);
    einzeln = jetzt.filter((k) => !imPlan.has(k)).flatMap((k) => {
      const d = EINZELN[einzelSchluessel(k)];
      return d ? [{ id: k, titel: titel(k), pfad: `loetplan/extras/${d}.png`, fzz: `loetplan/extras/${d}.fzz`, quelle: einzelSchluessel(k) }] : [];
    });
    // Quellen: die des gezeigten Gesamt- oder Grundplans und jedes eigenen Extra-Plans (Audit R1, Werkstatt 6).
    zeigeQuellen([...(b ? quellen.gesamt?.[b.key] ?? [gk] : [gk]), ...einzeln.map((e) => e.quelle)]);
    try { grundBild = bildVon(wahlVon(p, t, tn, [], pins)); } catch (e) { grundBild = null; printerr(`loetplan: ${e}`); }
    try { textBild = eintrag?.schritte?.length ? null : bildVon(wahlVon(p, t, tn, jetzt, pins)); } catch (e) { textBild = null; printerr(`loetplan: ${e}`); }
    art.visible = schrittListe().length > 0;
    if (!art.visible) ganz.active = true;
    // Ein eben eingeschaltetes Extra: zu seinem Schritt (Gesamtplan-Ebene oder eigener Plan).
    if (neuesExtra) {
      const bs = bildSchritte(), nG = bs.length - einzeln.length;
      const i = einzeln.findIndex((e) => e.id === neuesExtra);
      const j = bs.findIndex((s, n) => n < nG && !s.txt && s.titel === titelVon(neuesExtra));
      if (i >= 0) schritt = nG + i; else if (j >= 0) schritt = j;
      neuesExtra = null;
    }
    schritt = Math.min(schritt, Math.max(0, schrittListe().length - 1));

    // Hinweise, Teile, Drähte
    for (const [gr, w] of dynamisch.splice(0)) gr.remove(w);
    const w = wahlVon(p, t, tn, jetzt, pins);
    const gewaehlt = alleExtras(w).filter((x) => jetzt.includes(x.id) && !x.gesperrt);
    // Drähte des Grundplans: ohne Platine und AiO aus dem Schema, Classic aus dem Bild von 0.7.4 (Audit R1, Werkstatt 7).
    let grund: { text: string; farbe?: string; belege?: any; teil: string; von?: any; nach?: any }[] = (schema(w)?.kabel ?? []).map((k) => ({ ...k, teil: 'Grundplan' }));
    if (!grund.length && p === 'classic') {
      try {
        const gb = bildVon(wahlVon(p, t, tn, [], pins));
        grund = (gb?.schritte ?? []).flatMap((s) => listeVon(gb, s.key)).map((d) => ({ text: d.nach ? `${d.von} → ${d.nach}` : d.von, farbe: d.farbe, belege: d.belege, teil: 'Grundplan' }));
      } catch (e) { printerr(`loetplan: ${e}`); }
    }
    // Doppelte Zeilen aus dem Bild von 0.7.4 (Kopfhörerplatine: „Speaker → Lautsprecher, beide Kabel“ zweimal) nur einmal (Audit R2, Lötplan 9).
    grund = grund.filter((k, i) => grund.findIndex((j) => j.text === k.text) === i);
    const ids = gewaehlt.map((x) => x.id);
    // Was ein Extra ersetzt, steht nicht mehr im Grundplan, sonst widersprechen sich die Zeilen (Audit R2, Lötplan 5; Web-Fund 2).
    // Kein Knacken / Kopfhörer erkennen: Der Lautsprecher hängt am Extra, nicht mehr direkt am MP3-Player bzw. an + und −.
    const lsNeu = ids.includes('lsaus') || ids.includes('hperkennung');
    {
      const nr = einzeln.findIndex((e) => e.id === 'lsaus' || e.id === 'hperkennung');
      lsExtra = nr >= 0 ? { id: einzeln[nr].id, titel: einzeln[nr].titel, schritt: bildSchritte().length - einzeln.length + nr } : null;
      lsWeg = lsExtra ? lsDraehte(bild(fzz)) : [];
    }
    // Pololu: Das zweite Beinchen von Play/Pause geht an Pololu A, nicht an GND.
    const pololuAn = ids.includes('pololu');
    // Pololu, Akku, USB-C: Der Strom kommt über 5V, kein Kabel mehr im Nano (Kern: „Kein Kabel im Nano“).
    const stromNeu = !aio && (['pololu', 'akku', 'usbc'] as const).some((x) => ids.includes(x));
    grund = grund.flatMap((k) => {
      if (stromNeu && (k.von?.[0] === 'strom' || /^Netzteil → USB-Buchse am Nano$/.test(k.text))) return [];
      if (lsNeu && (k.nach?.[0] === 'ls' || / → Lautsprecher\b/.test(k.text))) return [];
      if (pololuAn && (k.von?.[0] === 'taste0' && k.von?.[1] === 'b' || /^Masse von Taste „Play\/Pause“/.test(k.text))) return [];
      if (pololuAn && k.text === 'GND → das andere Bein jeder Taste') return [{ ...k, text: 'GND → das andere Bein jeder Taste außer Play/Pause' }];
      return [k];
    });
    const extraKabel = gewaehlt.flatMap((x) => (x.plan?.kabel ?? [])
      // „A0 → Taste Play/Pause (wie bisher)“ steht schon im Grundplan.
      .filter((k) => !(x.id === 'pololu' && /\(wie bisher\)$/.test(k.text)))
      .map((k) => ({ ...k, teil: x.titel })));
    const kabel = [...grund, ...extraKabel];
    const unsicher = kabel.filter((k) => stufeVon(k.belege) !== 'geprueft');
    // Gleicher Grund beim selben Teil: eine Zeile mit allen Drähten, nicht zweimal derselbe lange Text (Audit R2, Lötplan 9).
    const nachGrund = new Map<string, string[]>();
    for (const k of unsicher) {
      // Der Grund steht da, nicht nur beim Drüberfahren (Audit R1, Werkstatt 12).
      const warum = begruendungVon(k.belege.filter((id) => BELEGE[id]?.stufe !== 'geprueft')) || STUFE_TEXT[stufeVon(k.belege)];
      const sub = `${k.teil}: ${warum}`;
      if (!nachGrund.has(sub)) nachGrund.set(sub, []);
      if (!nachGrund.get(sub).includes(k.text)) nachGrund.get(sub).push(k.text);
    }
    for (const [sub, texte] of nachGrund) {
      const r = dazu(pruef, new Adw.ActionRow({ title: texte.join('\n'), subtitle: sub, subtitle_lines: 0, title_lines: 0 }));
      r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] }));
    }
    for (const x of gewaehlt) if (x.fehlt) {
      const r = dazu(pruef, new Adw.ActionRow({ title: `${x.titel}: ${x.fehlt.warum}`, subtitle: x.fehlt.beweis, subtitle_lines: 0, title_lines: 0 }));
      r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] }));
    }
    const nOffen = [...nachGrund.values()].reduce((a, t) => a + t.length, 0) + gewaehlt.filter((x) => x.fehlt).length;
    pruef.visible = nOffen > 0;
    achtung.title = nOffen === 1 ? 'Eine Stelle ist nicht sicher belegt.' : `${nOffen} Stellen sind nicht sicher belegt.`;
    achtung.revealed = nOffen > 0;
    for (const x of gewaehlt) {
      const ex = dazu(was, new Adw.ExpanderRow({ title: x.titel, subtitle: x.kurz, expanded: offen.has(x.id) }));
      ex.connect('notify::expanded', () => { if (ex.expanded) offen.add(x.id); else offen.delete(x.id); });
      for (const z of x.text) if (!(x.id === 'schalter' && !pins && /^Beinchen am Schalter zählen/.test(z))) ex.add_row(new Adw.ActionRow({ title: z, title_lines: 0, css_classes: ['property'] }));
      if (x.teile?.length) ex.add_row(new Adw.ActionRow({ title: 'Teile', subtitle: x.teile.join(', '), subtitle_lines: 0, css_classes: ['property'] }));
      const hinweis: string | undefined = HINWEISE[`${x.id}|${p}`] ?? HINWEISE[x.id];
      const fwHinweis = !!hinweis && /Firmware/.test(hinweis);
      if (x.firmware || fwHinweis) ex.add_row(new Adw.ActionRow({ title: 'Firmware', subtitle: fwHinweis ? hinweis : x.firmware, subtitle_lines: 0, css_classes: ['property'] }));
      if (hinweis && !fwHinweis) ex.add_row(new Adw.ActionRow({ title: hinweis, title_lines: 0 }));
      if (x.warnung) { const r = new Adw.ActionRow({ title: x.warnung, title_lines: 0 }); r.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] })); ex.add_row(r); }
      if (x.tabelle) for (const [a, bb] of x.tabelle.zeilen) ex.add_row(new Adw.ActionRow({ title: a, subtitle: bb, css_classes: ['property'] }));
      const nr = einzeln.findIndex((e) => e.id === x.id);
      if (nr >= 0) {
        const zeig = new Adw.ActionRow({ title: 'Plan zeigen', activatable: true });
        zeig.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
        zeig.connect('activated', () => { ganz.active = false; schritt = bildSchritte().length - einzeln.length + nr; zeigeBild(); });
        ex.add_row(zeig);
      }
    }
    was.visible = gewaehlt.length > 0;
    const liste = dazu(draehte, new Adw.ExpanderRow({ title: `Alle Drähte (${kabel.length})` }));
    for (const k of kabel) {
      const r = new Adw.ActionRow({ title: k.text, subtitle: `${k.teil} · ${STUFE_TEXT[stufeVon(k.belege)]}`, title_lines: 0 });
      if (k.farbe) r.add_prefix(new Gtk.Label({ label: `<span foreground="${esc(k.farbe)}" size="x-large">●</span>`, use_markup: true }));
      liste.add_row(r);
    }
    draehte.visible = kabel.length > 0;

    // Für das PDF
    pdfKopf = [`Lötplan ${PLATINEN[platine.selected][1]} · ${t} Tasten${aio ? '' : ` · ${TON[ton.selected][1]}`}`, gewaehlt.length ? `Extras: ${gewaehlt.map((x) => x.titel).join(', ')}` : ''].filter(Boolean);
    pdfKabel = kabel;
    pdfHinweise = gewaehlt.filter((x) => x.fehlt).map((x) => `${x.titel}: ${x.fehlt.warum}`);
    pdfFest = gewaehlt.flatMap((x) => { const h = HINWEISE[`${x.id}|${p}`] ?? HINWEISE[x.id]; return h ? [`${x.titel}: ${h}`] : []; });
    wahlMerken({ platine: p, tasten: t, ton: tn, extras: jetzt, ...(pins ? { pins } : {}) });
    // Auch für „Firmware aufspielen“, das die Wahl von 0.7.4 liest (Klicktest 17.11.: keine Richtung kam an).
    try { waehle(wahlVon(p, t, tn, jetzt, pins) as any); } catch { /* nur diese Seite merkt sich die Wahl */ }
  };
  function beinchenZeile() {
    const r = new Adw.ComboRow({ title: 'Beinchen am Schalter', model: Gtk.StringList.new(['Auswählen', '2 Beinchen', '3 Beinchen', '4 Beinchen']), selected: pins ? pins - 1 : 0 });
    // Bleibt für die ganze Seite (wie die Schalter).
    mitMerken(fest, () => r.connect('notify::selected', () => { const v = r.selected ? r.selected + 1 : undefined; if (v !== pins) { pins = v; GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { neu(); return GLib.SOURCE_REMOVE; }); } }));
    return r;
  }

  // Andere Box: wieder Schritt 1 (Audit R3, Lötplan 7).
  for (const r of [platine, tasten, ton]) r.connect('notify::selected', () => { if (baut) return; schritt = 0; neu(); });
  ganz.connect('toggled', () => { schritt = 0; zeigeBild(); });
  zurueck.connect('clicked', () => { if (schritt > 0) { schritt--; zeigeBild(); } });
  vor.connect('clicked', () => { if (schritt < schrittListe().length - 1) { schritt++; zeigeBild(); } });

  // Mehr: Drucken, PDF, Fritzing
  // Das PDF: je Seite ein Bild (der ganze Plan, dann jedes Extra mit eigenem Plan), mit Kopf; danach die Drähte (Audit R1, Werkstatt 5).
  const pdf = async () => {
    const { jsPDF } = await import('jspdf');
    const tx = (s: string) => toWinAnsi(s.replace(/Ω/g, 'Ohm'));
    const lsSeite = lsExtra ? einzeln.findIndex((e) => e.titel === lsExtra.titel) + 2 : 0;
    const seiten = [{ titel: ['Ganzer Plan', ...(lsExtra ? [`Der Lautsprecher hängt ${lsAn()}, siehe Seite ${lsSeite}.`] : []), ...einzeln.flatMap((e, i) => (lsExtra && e.titel === lsExtra.titel ? [] : [`${e.titel}: siehe Seite ${i + 2}.`]))].join(' · '), pfad: `${datei}.png`, ohne: lsExtra ? lsWeg : [] }, ...einzeln.map((e) => ({ titel: `${e.titel}: eigener Plan`, pfad: e.pfad, ohne: [] }))];
    const bilder = await Promise.all(seiten.map((s) => { const q = mitOhne(scharf(bild(s.pfad)), s.ohne); return planPng(q, 3300).then((b) => { let v = 0.7; try { const [, w, h] = GdkPixbuf.Pixbuf.get_file_info(ohneSchritt(q)); if (w && h) v = h / w; } catch { /* bleibt */ } return { b, v }; }); }));
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
    const W = 297, H = 210, rand = 10;
    const kopf = (titel: string) => {
      doc.setTextColor('#1f1a16');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text(tx(pdfKopf[0]), rand, rand + 5);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      let y = rand + 10;
      for (const z of [...pdfKopf.slice(1), titel]) { for (const zz of doc.splitTextToSize(tx(z), W - 2 * rand)) { doc.text(zz, rand, y); y += 4; } }
      return y + 1;
    };
    seiten.forEach((s, i) => {
      if (i) doc.addPage('a4', 'landscape');
      const oben = kopf(s.titel);
      const { b, v } = bilder[i];
      let w = W - 2 * rand, h = w * v;
      if (h > H - oben - rand) { h = H - oben - rand; w = h / v; }
      doc.addImage(b, 'PNG', (W - w) / 2, oben, w, h, undefined, 'FAST');
    });
    // Die Drähte, nach Teil, mit Farbe; Unsicheres gekennzeichnet.
    doc.addPage('a4', 'landscape');
    let y = kopf('Drähte');
    const zeile = (text: string, groesse: number, fett = false, farbe: string | null = null) => {
      doc.setFont('helvetica', fett ? 'bold' : 'normal'); doc.setFontSize(groesse);
      const einzug = farbe !== null ? 5 : 0;
      for (const z of doc.splitTextToSize(tx(text), W - 2 * rand - einzug)) {
        if (y + groesse * 0.42 > H - rand) { doc.addPage('a4', 'landscape'); y = rand + 5; }
        if (farbe) { doc.setFillColor(farbe); doc.setDrawColor('#8a8a8a'); doc.setLineWidth(0.15); doc.circle(rand + 1.5, y - 1.1, 1.3, 'FD'); farbe = null; }
        doc.text(z, rand + einzug, y); y += groesse * 0.45;
      }
    };
    let teil = '';
    for (const k of pdfKabel) {
      if (k.teil !== teil) { teil = k.teil; y += 2; zeile(teil, 11, true); }
      const stufe = stufeVon(k.belege);
      zeile(`${k.text}${stufe !== 'geprueft' ? ` – ${STUFE_TEXT[stufe]}` : ''}`, 9, false, k.farbe ?? '');
    }
    if (pdfFest.length) { y += 2; zeile('Hinweise', 11, true); for (const h of pdfFest) zeile(h, 9); }
    if (pdfHinweise.length) { y += 2; zeile('Nicht belegt', 11, true); for (const h of pdfHinweise) zeile(h, 9); }
    return doc.output('blob');
  };
  const name = () => `Lötplan ${PLATINEN[platine.selected][1]}.pdf`.replace(/[\\/:*?"<>|]+/g, ' ');
  const speichern = async () => {
    try { if (await plat().files.save(name(), await pdf())) f?.meldung('Lötplan gespeichert'); }
    catch (e) { f?.meldung(`Das PDF ließ sich nicht erstellen: ${e?.message ?? e}`); }
  };
  const ag = new Gio.SimpleActionGroup();
  const akt = (n, fn) => { const a = new Gio.SimpleAction({ name: n }); a.connect('activate', fn); ag.add_action(a); };
  akt('drucken', () => { if (!plat().printer) { void speichern(); return; } void druckDialog(f, { name: name(), page: { widthMm: 297, heightMm: 210 }, pdf, ohneDrucker: () => void speichern() }); });
  akt('pdf', () => void speichern());
  akt('fritzing', () => {
    // Nur mit Fritzing selbst öffnen; sonst greift oft der Archivmanager (Audit 2, 3.4). Im Schritt eines Extras dessen Plan (Audit R1, Werkstatt 13).
    const prog = GLib.find_program_in_path('fritzing') ?? GLib.find_program_in_path('Fritzing');
    if (!prog) { f?.meldung('Fritzing ist nicht installiert (sudo apt install fritzing).'); return; }
    try { Gio.Subprocess.new([prog, bild(fzzDatei())], Gio.SubprocessFlags.NONE); } catch (e) { f?.meldung(`Fritzing ließ sich nicht starten: ${e?.message ?? e}`); }
  });

  // Classic zuerst (Frank, 10.11.); sonst die gemerkte Wahl. Beim Setzen nicht jedes Mal neu bauen.
  baut = true;
  { const i = PLATINEN.findIndex((x) => x[0] === (start ?? gemerkt.platine ?? 'classic')); if (i >= 0) platine.selected = i; }
  if (gemerkt.tasten === '5') tasten.selected = 1;
  { const i = TON.findIndex((x) => x[0] === gemerkt.ton); if (i >= 0) ton.selected = i; }
  baut = false;
  neu();

  const hb = new Adw.HeaderBar();
  // Immer da, nicht nur schmal: ohne die Auswahl links wird der Plan breiter und die Beschriftung lesbar (Audit 0.5.4, W5).
  const seiteKnopf = new Gtk.ToggleButton({ icon_name: 'sidebar-show-symbolic', tooltip_text: 'Auswahl zeigen' });
  split.bind_property('show-sidebar', seiteKnopf, 'active', 1 | 2);
  hb.pack_start(seiteKnopf);
  hb.pack_end(mehrKnopf);
  const tv = new Adw.ToolbarView(); tv.add_top_bar(hb);
  const bp = new Adw.BreakpointBin({ child: split, width_request: 360, height_request: 400 });
  const b = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 820sp') });
  b.add_setter(split, 'collapsed', true);
  bp.add_breakpoint(b);
  const ganzSchmal = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse('max-width: 560sp') });
  ganzSchmal.add_setter(split, 'collapsed', true);
  ganzSchmal.add_setter(leiste, 'orientation', Gtk.Orientation.VERTICAL);
  bp.add_breakpoint(ganzSchmal);
  tv.set_content(bp);
  tv.insert_action_group('lp', ag);
  tv.add_controller(tasten0);
  const seite = new Adw.NavigationPage({ child: tv, title: 'Lötplan' });
  // Beim Zurückgehen: Uhr weg, Plan-Bild frei, Seite abgehängt (Audit 0.4.8, T1: +42 MB je 15-mal Öffnen).
  beimWeg(seite, () => {
    if (einpassen) GLib.source_remove(einpassen); einpassen = 0;
    if (zeichnenUhr) GLib.source_remove(zeichnenUhr); zeichnenUhr = 0;
    if (nachziehen) GLib.source_remove(nachziehen); nachziehen = 0;
    zeichnenAb?.cancel(); zeichner?.force_exit(); zeichner = null;
    rahmenProz?.force_exit(); rahmenProz = null;
    tv.insert_action_group('lp', null);
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { trenne(dynRueck); trenne(fest); return GLib.SOURCE_REMOVE; });
  });
  seiteAbbauen(seite);
  return seite;
}
