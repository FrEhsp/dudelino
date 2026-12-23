// „Sticker drucken“: links drei Teile (Sticker | Aussehen | Papier), rechts das Blatt groß mit Zoom und Blättern; auf
// dem Handy ist das Blatt der vierte Teil. Jeder Teil hat eine einzige Rollfläche (Frank 20.12.2026: „Rollen im Rollen
// nervt“). Wie sticker.ts der GTK-App, mit allem, was StickerScreen.tsx in 0.7.4 konnte. Gezeichnet und gedruckt wird mit der Sticker-Logik
// von 0.7.4 (features/stickers), das Blatt selbst mit SheetPreview (Bild des Produkts, darf so bleiben).
// Preact 11 setzt Zahlen in style ohne px; SheetPreview braucht das (in main.tsx der alten App ebenso).
import '../ui/style-units';
import { batch, effect, signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { card, catalog, coverUrlFor, hasCover, plat, updateSettings } from '../app/state';
import { cardItems, isSelected, selectAll, type CardItem } from '../features/cards/items';
import { IMAGE_EXTENSIONS, addLooseStickers, baseKey, folderSticker, freePictures, imageBlobOf, isWordSticker, looseStickers, measurePictures, removeLooseSticker, setLooseSelected, stickerFromCard, stickerItems, type LooseSticker, type StickerItem } from '../features/stickers/content';
import { restoreLooseStickers } from '../features/stickers/looseStore';
import { loadPrinted, markPrinted, newGroup, printedRecord } from '../features/stickers/printedStore';
import { calibration, design, loadLogoImage, logoImage, ownTemplate, printOptions, setLogoImage, setMargin, template, updateDesign, updatePrint, usedSlots, wholeOnCompact, type LogoImage } from '../features/stickers/design';
import { FONT_CHOICES, loadAllTitleFaces } from '../features/stickers/fonts';
import { buildPdf, buildPhotoSheets, buildZip, logoDrawable, logoTakesColour, printsBlurry, type Progress as Fortschritt, type RenderSetup, type SheetSetup } from '../features/stickers/pipeline';
import { continueSheet, copiesOf, MAX_COPIES, placeSticker, placement, printPins, resetPlacement, restOfSheet, setCopies, setUsedSlots, sheetItems, startNewSheet, stickerPins, takeOff, watchSheet } from '../features/stickers/placement';

/** Ein Feld als abgezogen markieren oder wieder frei. */
function abgezogenUmschalten(slot: number) {
  const s = new Set(usedSlots.value);
  if (s.has(slot)) s.delete(slot);
  else s.add(slot);
  mitSchritt(() => setUsedSlots([...s].sort((a, b) => a - b)));
}
import { firstField, matchesSearch, paperName, sheetLine, usedUpTo, withFirstField } from '../features/stickers/summary';
import { backMode } from '../features/stickers/backside';
import { SheetPreview } from '../features/stickers/Preview';
import { BackSheetPreview } from '../features/stickers/BackPreview';
import { StickerBild } from '../features/stickers/StickerBild';
import { fitQuestionAfterPrint } from '../features/stickers/FitCheckDialog';
import { coverlessOnCard } from '../features/stickers/coverless';
import { autoCovers, openProposals, takeProposal } from '../features/covers/autoCoverState';
import { BUILTIN_TEMPLATES, getTemplate, type LabelTemplate } from '../core/stickers/templates';
import { slotRects, slotsPerSheet } from '../core/stickers/slots';
import { blockedSlots, sameSpot, type Spot } from '../core/stickers/placement';
import { compactLogoFits, isCompact, type StickerStyle } from '../core/stickers/layout';
import { marginChoices } from '../core/stickers/margin';
import { sniffImageType } from '../core/stickers/image';
import type { BackMode } from '../core/stickers/backside';
import { flach, dialog, dialoge, ebeneGeoeffnet, fehlerText, meldeFehler, meldung, menueOffen, nachladen, nr2, schmal, seiten, stickerTeil, tab, type StickerTeil } from './fenster';
import { fotoModus } from './foto';
import { ComboRow, Dialog, EntryRow, ExpanderRow, Group, Icon, Knopf, Menu, Progress, Row, ScaleRow, SpinRow, StatusPage, SwitchRow, useKontext, zeigeKontextMenue, type MenuItem } from './ui';
import { drucken, druckerAusrichten, druckerEinrichten, druckerVorladen, druckerZeile, druckWeg, kannDrucken, sitztEs } from './druck';
import { druckBereit } from './schriftcheck';
import { bildGeht } from './coverspeichern';
import { Coverbild } from './coverbild';
import { coverFuerAlle, coverOhneKarte, eigeneGroesse, papierNummer, stickerAnpassen, wortkarte } from './stickerdialoge';
import './sticker.css';

/** Die vier Looks, „Kassette“ zuerst (wie GTK und 0.7.4). */
const LOOKS: { id: StickerStyle; name: string }[] = [
  { id: 'tape', name: 'Kassette' },
  { id: 'blur', name: 'Klassisch' },
  { id: 'bild', name: 'Bildkarte' },
  { id: 'full', name: 'Vollbild' },
];

/** Die Papiere in der Reihenfolge von 0.7.4 (Etikettenbogen, zum Ausschneiden, Fotodrucker und Fotoservice). */
const PAPIERE = ['herma-5028', 'labelident-85x55', 'card-a4', 'film-a4', 'round-30', 'round-25', 'selphy-card', 'photo-13x18', 'photo-sticker-82x57'];

/** Ohne Auswahl und ohne Karte mit Cover zeigt dieser Sticker die Looks. */
const BEISPIEL: StickerItem = { key: 'sample', title: 'Gute Nacht', subtitle: 'Folge 1', number: '01', icon: folderSticker(0, '').icon, flatColor: '#0e76bd' };

/** Mit Karte: ihr erster Ordner mit Cover zeigt die Looks. */
function kartenBeispiel(): StickerItem | undefined {
  const ordner = catalog.value?.folders;
  if (!ordner) return undefined;
  for (const name of Object.keys(ordner).sort()) {
    const n = Number(name);
    if (Number.isInteger(n) && coverUrlFor(n)) return folderSticker(n, ordner[name].title || name);
  }
  return undefined;
}

export function dateiName(name: string | undefined, t: LabelTemplate): string {
  const box = (name ?? 'TonUINO').replace(/[\\/:*?"<>|]+/g, ' ').trim();
  return `Sticker ${box} (${t.name.replace(/\s*\(.*\)$/, '').replace(/[\\/:*?"<>|]+/g, ' ')})`;
}

/** Wie die Sticker gerade gezeichnet werden (ohne Blatt). */
export function stickerSetup(): RenderSetup {
  const pr = printOptions.value;
  return { design: design.value, template: template.value, bleedMm: pr.bleedMm, marginMm: pr.marginMm, logo: logoImage.value, back: backMode.value };
}

/** Wie das ganze Blatt gedruckt wird. Die Korrektur wird erst beim Machen gelesen (Drucker zuerst gewählt). */
function blattSetup(): SheetSetup {
  const pr = printOptions.value;
  return { ...stickerSetup(), usedSlots: usedSlots.value, pins: printPins.value, calibration: () => calibration.value, cutMarks: pr.cutMarks, cutLines: pr.cutLines, title: catalog.value?.name ? `Sticker für ${catalog.value.name}` : 'TonUINO-Sticker' };
}

// ---------- Eigene Bilder ----------

export async function bilderWaehlen() {
  try {
    const q = await plat().pickFiles({ multiple: true, extensions: IMAGE_EXTENSIONS });
    const bilder = q.filter((s) => IMAGE_EXTENSIONS.includes(s.name.split('.').pop()?.toLowerCase() ?? ''));
    if (!bilder.length) { if (q.length) meldung('Keine JPG-, PNG- oder WebP-Bilder dabei.'); return; }
    const alle = await Promise.all(bilder.map(async (s) => ({ name: (s.relativePath ?? s.name).split('/').pop()!, blob: await imageBlobOf(s) })));
    // Broken files do not become stickers without a picture (Audit 1b C9).
    const geht = await Promise.all(alle.map((d) => bildGeht(d.blob)));
    const dateien = alle.filter((_, i) => geht[i]);
    const kaputt = alle.filter((_, i) => !geht[i]);
    const doppelt = dateien.length ? addLooseStickers(dateien.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }))) : 0;
    if (kaputt.length) meldeFehler(kaputt.length === 1 ? `„${kaputt[0].name}“ lässt sich nicht öffnen.` : `${kaputt.length} Bilder lassen sich nicht öffnen.`);
    else if (doppelt) meldung(doppelt === 1 ? 'Ein Bild war schon da.' : `${doppelt} Bilder waren schon da.`);
  } catch (e) {
    meldeFehler(`Bilder lassen sich nicht öffnen: ${fehlerText(e)}`);
  }
}

// ---------- Drucken und Speichern ----------

const arbeit = signal<{ label: string; done: number; total: number } | null>(null);
let coverGefragt = false;

async function laufen(label: string, f: (p: (x: Fortschritt) => void) => Promise<void>, fehler = 'Speichern hat nicht geklappt') {
  if (arbeit.value) return;
  arbeit.value = { label, done: 0, total: sheetItems.value.length };
  try {
    await f((p) => (arbeit.value = { label, ...p }));
  } catch (e) {
    console.error(e);
    meldeFehler(`${fehler}: ${fehlerText(e)}`);
  } finally {
    arbeit.value = null;
  }
}

/** Seit dem letzten Druck: welche Ordner in „Neu“ standen und welche es gab; null: wie printedStore es sagt. */
const neuFest = signal<{ neu: Set<string>; alle: Set<string> } | null>(null);
/** Nach dem Drucken bleibt die Aufteilung der Liste stehen, bis die Seite wieder betreten wird: sonst springt sie (wie GTK, 22.12.2026). */
function gedruckt() {
  neuFest.value ??= { neu: new Set(neueOrdner().map((i) => i.key)), alle: new Set(cardItems.value.map((i) => i.key)) };
  markPrinted(catalog.value?.id, cardItems.value.filter(isSelected));
}

export function speichern() {
  const t = template.value, items = sheetItems.value, base = dateiName(catalog.value?.name, t);
  return laufen('Sticker werden gezeichnet', async (p) => {
    // Schrift und Logo nicht geladen (ohne Netz): nichts erzeugen statt still in Ersatzschrift (Audit 2, Nr. 5).
    if (!(await druckBereit(items))) return;
    if (t.output === 'images') {
      const zip = await buildZip(items, stickerSetup(), p);
      if (await plat().files.save(`${base}.zip`, zip)) { gedruckt(); meldung('Bilder als ZIP gespeichert, für den Fotoservice.'); }
    } else if (t.output === 'jpeg') {
      const blaetter = await buildPhotoSheets(items, blattSetup(), p);
      let n = 0;
      for (const [i, b] of blaetter.entries()) if (await plat().files.save(blaetter.length > 1 ? `${base} Blatt ${i + 1}.jpg` : `${base}.jpg`, b)) n++;
      if (n) { gedruckt(); meldung('Gespeichert, für einen Abzug in 13 × 18 cm ohne Rand.'); }
    } else {
      const pdf = await buildPdf(items, blattSetup(), p);
      if (await plat().files.save(`${base}.pdf`, pdf)) { gedruckt(); meldung('PDF gespeichert. Druckgröße: „Tatsächliche Größe“ (100 %).'); }
    }
  });
}

/** Vom Klick auf „Drucken“ bis der Dialog da ist: der Knopf zeigt „Wird vorbereitet …“ (GTK 0.4.40, Frank: „man denkt, es geht nicht“). */
const bereitet = signal(false);

export function druckeJetzt() {
  const t = template.value, items = sheetItems.value, base = dateiName(catalog.value?.name, t);
  const rueck = backMode.value !== 'none';
  return laufen('Sticker werden gezeichnet', async (p) => {
    bereitet.value = true;
    try {
    if (!(await druckBereit(items))) return;
    const s = blattSetup();
    const ok = await drucken({
      name: `${base}.pdf`, page: t.page, twoSided: rueck, pages: placement.value.pages.length * (rueck ? 2 : 1),
      pdf: () => buildPdf(items, s, p),
      bilder: () => buildPhotoSheets(items, s, p),
      bereit: () => { bereitet.value = false; },
    });
    if (!ok) return;
    gedruckt();
    // Beim ersten Druck auf diesem Papier: sitzen die Sticker? (FitCheck in 0.7.4)
    const q = fitQuestionAfterPrint(t);
    // The browser's print dialog does not tell whether it printed or was closed: no "Gedruckt." there (SG5).
    if (q) meldung(druckWeg() === 'dialog' ? 'Sitzen die Sticker?' : 'Gedruckt. Sitzen die Sticker?', { label: 'Prüfen', tun: () => void sitztEs(q) }, 12);
    } finally { bereitet.value = false; }
  }, 'Drucken hat nicht geklappt');
}

/** Den Cover-Vorschlag laden und auf die SD-Karte schreiben; danach geht es mit Drucken oder Speichern weiter. */
async function vorschlagNehmen(ordner: number, id: string): Promise<boolean> {
  let ok = false;
  await laufen('Cover wird geladen', async () => {
    ok = await takeProposal(ordner, id);
    if (!ok) throw new Error('Das Bild ließ sich nicht laden, oder der Ordner hat schon ein Cover.');
  }, 'Cover nicht gespeichert');
  return ok;
}

/** Vor dem Drucken: haben gewählte Ordner kein Cover, einmal fragen (wie 0.7.4). */
async function mitCoverFrage(weiter: () => unknown, druckt: boolean) {
  const ohne = new Set(stickerItems.value.filter((i) => i.folder !== undefined && !i.picture).map((i) => i.folder));
  const ziele = coverlessOnCard().filter((c) => ohne.has(c.folder));
  if (coverGefragt || !ziele.length) return weiter();
  coverGefragt = true;
  // Was die Suche im Hintergrund gefunden hat, steht gleich in der Frage (Bewertung 22.12.2026, E; wie GTK).
  const da = openProposals(autoCovers.peek(), (f) => !!coverUrlFor(f)).filter((p) => ziele.some((z) => z.folder === p.folder));
  const einer = ziele.length === 1 && da.length === 1 ? da[0] : null, treffer = einer?.candidates[0], so = druckt ? 'So drucken' : 'So speichern';
  const w = await dialog<'suchen' | 'so' | 'nehmen'>((zu) => (
    <Dialog titel={einer ? `Cover-Vorschlag für „${ziele[0].title}“` : ziele.length === 1 ? '1 Sticker hat kein Cover' : `${ziele.length} Sticker haben kein Cover`} zu={() => zu()} groesse="sm"
      footer={einer ? <><Knopf class="me-auto" onClick={() => zu('so')}>Ohne Cover</Knopf><Knopf onClick={() => zu()}>Abbrechen</Knopf><Knopf art="suggested" onClick={() => zu('nehmen')}>Übernehmen</Knopf></>
        : <><Knopf onClick={() => zu('so')}>{so}</Knopf><Knopf art="suggested" onClick={() => zu('suchen')}>{da.length ? 'Vorschläge ansehen' : 'Cover suchen'}</Knopf></>}>
      {da.length ? <div class="cover-vorschau">{da.slice(0, 4).map((v) => <img key={v.folder} class={einer ? 'gross' : ''} src={v.candidates[0].thumbUrl} alt="" referrerpolicy="no-referrer" onError={(e) => { e.currentTarget.hidden = true; }} />)}</div> : null}
      <p class={`mb-0${da.length ? ' text-center' : ''}`}>{einer ? [treffer!.title, treffer!.artist].filter(Boolean).join(' · ') : da.length ? (da.length === 1 ? 'Für einen gibt es einen Cover-Vorschlag.' : `Für ${da.length === ziele.length ? 'alle' : da.length} gibt es Cover-Vorschläge.`) : 'Ohne Cover: Farbfläche mit Nummer.'}</p>
      {einer ? <div class="text-center mt-2"><Knopf onClick={() => zu('suchen')}>Anderes suchen</Knopf></div> : null}
    </Dialog>
  ));
  // Ohne Antwort geschlossen: beim nächsten Mal wieder fragen, beim Drucken wie beim Speichern.
  if (!w) { coverGefragt = false; return; }
  if (w === 'nehmen') { if (await vorschlagNehmen(einer!.folder, treffer!.id)) return weiter(); coverGefragt = false; return; }
  if (w === 'so') return weiter();
  if (w === 'suchen') return coverFuerAlle(ziele, !!einer);
}

/** Wird hier gedruckt oder nur gespeichert (Fotoservice, Fotodrucker, kein Drucker)? */
const druckt = () => template.value.output === 'pdf' && kannDrucken(true);

/** Strg+P und der Hauptknopf: erst die Frage nach fehlenden Covern, dann drucken (oder speichern, wo nicht gedruckt wird). */
export function druckenTaste() {
  if (!stickerItems.value.length || arbeit.value) return;
  const d = druckt();
  void mitCoverFrage(d ? druckeJetzt : speichern, d);
}

// ---------- Vom Blatt nehmen ----------

/** Was Strg+Z auf der Seite zurücknimmt: vom Blatt genommen, gelöscht, verschoben, Anzahl und abgezogene Felder. `noch`: es gibt noch etwas zurückzunehmen. */
let schritte: { key: string; noch: () => boolean; run: () => void; seit?: ReturnType<typeof watchSheet> }[] = [];
const merke = (s: (typeof schritte)[number]) => { schritte = [...schritte.slice(-49), s]; };
/** Wie oft ein Sticker auf dem Blatt war, als sein Haken ging: mit dem Haken kommt die Anzahl zurück. */
const warSoOft = new Map<string, number>();
// Eine andere SD-Karte: ihre Ordner haben mit den alten Schritten nichts zu tun.
effect(() => { catalog.value?.id; schritte = []; warSoOft.clear(); neuFest.value = null; });
/** Den letzten Schritt zurücknehmen; was inzwischen anders wieder da ist, wird übersprungen. */
function schrittZurueck(): boolean {
  zurueckgenommen++;
  for (let s = schritte.pop(); s; s = schritte.pop()) if (s.noch()) { s.run(); if (s.key) zeigeBlattMit(s.key); return true; }
  return false;
}
let zurueckgenommen = 0;
/** Anzahl, abgezogene Felder und Reihenfolge ändern: `tun` ist ein Schritt für Strg+Z. */
export function mitSchritt(tun: () => void, key = '') { const seit = watchSheet(); tun(); merkeSeit(seit, key); }
/** Was sich seit `seit` (watchSheet) geändert hat, als ein Schritt. */
function merkeSeit(seit: ReturnType<typeof watchSheet>, key = '') {
  const s = seit();
  if (schritte[schritte.length - 1]?.seit === seit) schritte.pop();
  if (s) merke({ key, seit, noch: s.left, run: s.undo });
}
/** Mehrere Klicks auf „+“ im selben Menü sind ein Schritt; nach dem Zurücknehmen beginnt der nächste. */
function schrittfolge(key = '') {
  let seit = watchSheet(), n = zurueckgenommen;
  return (tun: () => void) => {
    if (n !== zurueckgenommen) { seit = watchSheet(); n = zurueckgenommen; }
    tun(); merkeSeit(seit, key);
  };
}
/** Ein Sticker liegt jetzt woanders: Strg+Z legt ihn zurück, solange danach nichts anderes verschoben wurde. */
function verschiebe(von: Spot, nach: Spot): boolean {
  const vorher = stickerPins.peek(), it = placement.peek().pages[von.sheet]?.[von.slot];
  if (!placeSticker(von, nach)) return false;
  const nachher = stickerPins.peek();
  if (it && nachher !== vorher) merke({ key: baseKey(it), noch: () => stickerPins.peek() === nachher, run: () => { stickerPins.value = vorher; } });
  return true;
}

/** Gerade wurde ein Sticker vom Blatt genommen: der Knopf, der an seine Stelle rückt, wartet kurz (Doppelklick). */
let gesperrtBis = 0;
/** `alle`: der Sticker geht ganz, auch wenn er mehrmals auf dem Blatt ist; sonst nur dieses eine Etikett. */
export function vomBlatt(wer: StickerItem, alle = true) {
  if (Date.now() < gesperrtBis) return;
  gesperrtBis = Date.now() + 400;
  const key = baseKey(wer), n = copiesOf(key);
  const it = alle ? stickerItems.value.find((x) => x.key === key) ?? wer : wer;
  const run = takeOff(it, alle);
  const s = { key, noch: () => copiesOf(key) < n || !stickerItems.value.some((x) => x.key === key), run };
  merke(s);
  meldung(`„${it.title}“ vom Blatt genommen.`, { label: 'Rückgängig', tun: () => { if (s.noch()) run(); } });
}

/** Deletes own pictures, with "Rückgängig": they come back with crop, text, colour and their labels. */
function bilderLoeschen(weg: readonly LooseSticker[]) {
  const alt = looseStickers.value, pins = stickerPins.peek(), anzahl = weg.map((l) => copiesOf(`l:${l.id}`));
  batch(() => weg.forEach((l) => removeLooseSticker(l.id)));
  const fehlt = (l: LooseSticker) => !looseStickers.value.some((x) => x.id === l.id);
  const noch = () => weg.some(fehlt);
  const run = () => batch(() => {
    if (!noch()) return;
    weg.forEach((l, i) => {
      if (!fehlt(l)) return;
      const neu = [...looseStickers.value];
      neu.splice(Math.min(alt.indexOf(l), neu.length), 0, { ...l, url: URL.createObjectURL(l.blob) });
      looseStickers.value = neu;
      setCopies(`l:${l.id}`, anzahl[i]);
    });
    if (pins) stickerPins.value = pins;
  });
  merke({ key: weg.length === 1 ? `l:${weg[0].id}` : '', noch, run });
  // Eine ältere Meldung brächte nur einen Teil zurück: sie geht.
  meldung(weg.length === 1 ? `„${weg[0].title}“ gelöscht.` : `${weg.length} eigene Bilder gelöscht.`, { label: 'Rückgängig', tun: run }, undefined, 'bild-geloescht');
}
const bildLoeschen = (lose: LooseSticker) => bilderLoeschen([lose]);

/** „Löschen“ for an own picture in the lists and in „Sticker anpassen“: the same as the X on the sheet (SG2). */
export function eigenesBildLoeschen(id: string) {
  const lose = looseStickers.value.find((l) => l.id === id);
  if (lose) bildLoeschen(lose);
}

/**
 * Das X am Sticker im Blatt (GTK 0.4.15): ein eigenes Bild wird gelöscht, alles andere kommt vom Blatt. Beides mit
 * „Rückgängig“; das gelöschte Bild kommt dabei mit Ausschnitt, Text und Farbe zurück.
 */
export function xAmSticker(it: StickerItem) {
  if (Date.now() < gesperrtBis) return;
  if (copiesOf(baseKey(it)) > 1) { vomBlatt(it, false); return; }
  const lose = looseStickers.value.find((l) => `l:${l.id}` === it.key);
  if (!lose) { vomBlatt(it); return; }
  gesperrtBis = Date.now() + 400;
  bildLoeschen(lose);
}

/** „Spezialkarte …“: the dialog itself, then back at the sheet (GTK 0.4.16), not the page of the workshop (SG4). */
function spezialkarte() {
  void nachladen(() => import('./spezialkarten')).then((m) => m?.spezialkarteDialog());
}

// ---------- Die Seite ----------

/** „Mehr“ unter „Papier“ aufgeklappt: was darin steht, in den Blick rollen (sonst klappt es unter dem Rand auf). */
function mehrInDenBlick(e: MouseEvent) {
  const k = (e.target as HTMLElement).closest?.('button[aria-expanded]');
  if (!k?.querySelector('.sticker-mehr')) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (k.getAttribute('aria-expanded') !== 'true') return;
    const inhalt = k.nextElementSibling as HTMLElement | null;
    (inhalt ?? k).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }));
}

/** Die Teile der Seite (Adw.ViewSwitcher in GTK). „Blatt“ nur auf dem Handy, sonst steht es daneben. */
const TEILE: { id: StickerTeil; name: string; icon: string }[] = [
  { id: 'sticker', name: 'Sticker', icon: 'folder' },
  { id: 'aussehen', name: 'Aussehen', icon: 'palette' },
  { id: 'papier', name: 'Papier', icon: 'printer' },
  { id: 'blatt', name: 'Blatt', icon: 'file-earmark' },
];

function TeilWahl({ teil }: { teil: StickerTeil }) {
  const handy = schmal.value;
  const teile = TEILE.filter((t) => handy || t.id !== 'blatt');
  // Pfeil links und rechts wechseln den Teil, Tab geht weiter in den Inhalt.
  const taste = (e: KeyboardEvent) => {
    const i = teile.findIndex((t) => t.id === teil);
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? teile.length - 1 : -2;
    if (n === -2) return;
    e.preventDefault();
    const neu = teile[(n + teile.length) % teile.length].id;
    stickerTeil.value = neu;
    requestAnimationFrame(() => document.getElementById(`sticker-teil-${neu}`)?.focus());
  };
  return (
    <div class="sticker-teile" role="tablist" aria-label="Sticker drucken" onKeyDown={taste}>
      {teile.map((t) => (
        <button key={t.id} id={`sticker-teil-${t.id}`} type="button" role="tab" class={`btn btn-flat${t.id === teil ? ' active' : ''}`} aria-selected={t.id === teil} aria-controls="sticker-teil" tabIndex={t.id === teil ? 0 : -1} onClick={() => (stickerTeil.value = t.id)}>
          {handy ? null : <Icon name={t.icon} />}<span>{t.name}</span>
        </button>
      ))}
    </div>
  );
}

export function StickerSeite() {
  useEffect(() => { void loadLogoImage(); void loadAllTitleFaces(); void restoreLooseStickers(); void loadPrinted(); }, []);
  // Jeder Besuch beginnt bei den Stickern. Beim Verlassen gehen die ausgepackten Cover aus dem Speicher (bis 400 MB, fable-web-2312b, T2).
  useEffect(() => () => { stickerTeil.value = 'sticker'; neuFest.value = null; freePictures(); }, []);
  // Strg+Z: der letzte Schritt auf dem Blatt.
  useEffect(() => {
    const taste = (ev: KeyboardEvent) => {
      if (ev.defaultPrevented || !(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.shiftKey || ev.key.toLowerCase() !== 'z' || dialoge.peek().length || seiten.peek().length || (imFeld(ev) && !feldUnveraendert(ev))) return;
      if (schrittZurueck()) ev.preventDefault();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, []);
  const items = stickerItems.value;
  useEffect(() => void measurePictures(items), [items]);
  const handy = schmal.value;
  const teil = !handy && stickerTeil.value === 'blatt' ? 'sticker' : stickerTeil.value;
  // Jeder Teil hat seine eigene Rollfläche, die beim Wechsel oben beginnt; die Fußleiste folgt als Geschwister (Meldungen
  // stehen darüber, app.tsx).
  const inhalt = teil === 'blatt' ? <BlattBereich handy /> : teil === 'sticker' ? <Liste /> : (
    <div class="scroller" key={teil}><div class="sticker-fragen-innen" onClick={mehrInDenBlick}>{teil === 'papier' ? <Papier /> : <Aussehen handy={handy} />}</div></div>
  );
  if (handy) {
    return (
      <div class="sticker-handy d-flex flex-column flex-grow-1">
        <TeilWahl teil={teil} />
        <div id="sticker-teil" role="tabpanel" aria-labelledby={`sticker-teil-${teil}`} class="d-contents">{inhalt}</div>
        <Fuss />
      </div>
    );
  }
  return (
    <div class="split side-start sticker-split">
      <div class="split-content"><BlattBereich /></div>
      <aside class="split-sidebar sticker-leiste" aria-label="Sticker drucken">
        <TeilWahl teil={teil} />
        <div id="sticker-teil" role="tabpanel" aria-labelledby={`sticker-teil-${teil}`} class="d-contents">{inhalt}</div>
        <Fuss />
      </aside>
    </div>
  );
}

function Fuss() {
  const items = sheetItems.value;
  const t = template.value;
  const job = arbeit.value;
  const bilder = t.output === 'images', foto = t.output === 'jpeg';
  const hierDrucken = druckt();
  const blaetter = placement.value.pages.length;
  const speicherText = bilder ? 'Bilder speichern (ZIP)' : foto ? (blaetter > 1 ? 'Als Bilder speichern' : 'Als Bild speichern') : 'Als PDF speichern';
  const leer = !items.length;
  useEffect(() => { if (hierDrucken) druckerVorladen(); }, [hierDrucken]);
  return (
    <div class="sticker-fuss">
      {job ? (
        <div class="fuss-zeile" aria-live="polite">
          <div class="d-flex justify-content-between caption dim-label mb-1"><span>{job.label} …</span><span class="numeric">{job.done} von {job.total}</span></div>
          <Progress wert={job.done / Math.max(1, job.total)} label={job.label} />
        </div>
      ) : null}
      {/* Warum die Knöpfe grau sind. Steht das leere Blatt daneben, sagt es das schon groß. */}
      {leer ? <p id="sticker-grund" class={schmal.value && stickerTeil.value !== 'blatt' ? 'fuss-zeile caption dim-label text-center mb-0' : 'visually-hidden'}>Kein Sticker gewählt</p> : null}
      {hierDrucken ? (
        <Knopf art="suggested" pill icon="printer" busy={bereitet.value} disabled={leer || !!job} title={leer ? 'Kein Sticker gewählt' : undefined} aria-describedby={leer ? 'sticker-grund' : undefined} onClick={druckenTaste}>
          {bereitet.value ? 'Wird vorbereitet …' : items.length ? `${items.length} Sticker drucken` : 'Sticker drucken'}
        </Knopf>
      ) : null}
      <Knopf art={hierDrucken ? 'default' : 'suggested'} pill aria-label={speicherText} disabled={leer || !!job} title={leer ? 'Kein Sticker gewählt' : undefined} aria-describedby={leer ? 'sticker-grund' : undefined} onClick={() => void mitCoverFrage(speichern, false)}>{hierDrucken ? <><span class="fuss-lang">{speicherText}</span><span class="fuss-kurz"><Icon name="download" />PDF</span></> : speicherText}</Knopf>
    </div>
  );
}

// ---------- Teil „Sticker“: die Liste ----------

/** Alles, was in der Liste stehen kann, mit dem Text, in dem die Suche sucht. */
interface Eintrag { key: string; an: boolean; suchtext: string; karte?: CardItem; lose?: LooseSticker }

/** Setzt oder nimmt die Haken dieser Zeilen auf einmal. */
function hakeAn(liste: readonly Eintrag[], an: boolean) {
  if (!an) for (const { key } of liste) if (copiesOf(key) > 1) warSoOft.set(key, copiesOf(key));
  batch(() => {
    if (an) for (const e of liste) if (!e.an && warSoOft.has(e.key)) setCopies(e.key, warSoOft.get(e.key)!);
    const karten = liste.flatMap((e) => (e.karte ? [e.karte] : []));
    if (karten.length) selectAll(karten, an);
    const lose = new Set(liste.flatMap((e) => (e.lose ? [e.lose.id] : [])));
    if (lose.size) looseStickers.value = looseStickers.value.map((l) => (lose.has(l.id) ? { ...l, off: an ? undefined : true } : l));
  });
}

/** Das Blatt, auf dem dieser Sticker liegt, zeigen: der neue Haken ist sofort zu sehen. */
function zeigeBlattMit(key: string) {
  const i = sheetItems.value.findIndex((x) => x.key === key);
  const platz = i >= 0 ? placement.value.spots[i] : undefined;
  if (platz) blattNr.value = platz.sheet;
}

/** So oft passt dieser Sticker auf die Blätter, die ohnehin gedruckt werden. */
function voll(key: string): number {
  const n = slotsPerSheet(template.value);
  return Math.min(MAX_COPIES, copiesOf(key) + placement.value.pages.length * n - blockedSlots(n, usedSlots.value).size - sheetItems.value.length);
}

/** „Anpassen …“, „Anzahl“ und „Blatt füllen“ (zeilenMenue und stickerMenue in sticker.ts der GTK-App). */
function anzahlMenue(key: string): MenuItem[] {
  const s = stickerItems.value.find((x) => x.key === key), t = template.value;
  if (!s) return [];
  const folge = schrittfolge(key);
  const setze = (n: number) => { folge(() => setCopies(key, n)); zeigeBlattMit(key); };
  return [
    { label: 'Anpassen …', icon: 'pencil', onClick: () => void stickerAnpassen(s) },
    { label: 'Anzahl', zahl: { wert: () => copiesOf(key), min: 1, max: MAX_COPIES, onWert: setze } },
    ...(voll(key) > copiesOf(key) && slotsPerSheet(t) > 1 && t.output !== 'images' ? [{ label: 'Blatt füllen', icon: 'grid-3x3-gap', onClick: () => setze(Math.max(copiesOf(key), voll(key))) }] : []),
  ];
}

/** Rechtsklick auf einen Sticker im Blatt. */
function stickerMenue(it: StickerItem, slot: number, blatt: number): MenuItem[] {
  const key = baseKey(it), lose = looseStickers.value.find((l) => `l:${l.id}` === key), n = slotsPerSheet(template.value);
  const felder = blatt === 0 && n > 1 && template.value.output !== 'images', mitten = slot > 0 && slot < n - 1;
  return [
    ...anzahlMenue(key),
    { divider: true },
    ...(copiesOf(key) > 1 ? [{ label: 'Einen wegnehmen', icon: 'dash-circle', onClick: () => vomBlatt(it, false) }] : []),
    lose ? { label: 'Löschen', icon: 'trash', danger: true, onClick: () => bildLoeschen(lose) } : { label: 'Vom Blatt nehmen', kuerzel: 'Entf', icon: 'x-circle', onClick: () => vomBlatt(it) },
    ...(felder ? [
      { divider: true },
      ...(mitten ? [{ label: 'Bis hier abgezogen', icon: 'chevron-bar-right', onClick: () => mitSchritt(() => setUsedSlots(usedUpTo(usedSlots.value, slot))) }] : []),
      { label: mitten ? 'Nur dieses abgezogen' : 'Schon abgezogen', icon: 'slash-circle', onClick: () => abgezogenUmschalten(slot) },
    ] : []),
  ];
}

/** Nur diese Ordner aufs Blatt. */
function nurDiese(set: readonly CardItem[]) {
  batch(() => { selectAll(cardItems.value, false); selectAll([...set], true); setLooseSelected(false); });
  blattNr.value = 0;
}

/** Ordner ohne gedruckten Sticker, wenn andere dieser Box schon einen haben. */
const neueOrdner = (): CardItem[] => newGroup(printedRecord.value, catalog.value?.id, cardItems.value.filter((i) => i.folder !== undefined));
/** Die Gruppe „Neu“ der Liste (neuFest). */
function neuGruppe(): CardItem[] {
  const fest = neuFest.value, frisch = new Set(neueOrdner().map((i) => i.key));
  return cardItems.value.filter((i) => i.folder !== undefined && (fest?.alle.has(i.key) ? fest.neu.has(i.key) : frisch.has(i.key)));
}

const HINZU: { name: string; icon: string; tun: () => unknown }[] = [
  { name: 'Cover suchen …', icon: 'search', tun: () => coverOhneKarte() },
  { name: 'Eigene Bilder …', icon: 'image', tun: () => bilderWaehlen() },
  { name: 'Wort + Piktogramm …', icon: 'fonts', tun: () => wortkarte() },
  { name: 'Spezialkarte …', icon: 'star', tun: () => spezialkarte() },
];

/** Das eine Menü „Hinzufügen“. */
function Hinzufuegen() {
  const ohne = coverlessOnCard();
  const punkte: MenuItem[] = HINZU.map((h) => ({ label: h.name, icon: h.icon, onClick: () => void h.tun() }));
  if (ohne.length) punkte.push({ divider: true }, { label: `Fehlende Cover suchen (${ohne.length}) …`, icon: 'images', onClick: () => void coverFuerAlle(ohne) });
  return <Menu art="default" icon="plus-lg" label="Hinzufügen" text={flach.value ? undefined : 'Hinzufügen'} class="flex-none" items={punkte} />;
}

const SUCHE = 'input[aria-label="Sticker suchen"]';

/** Strg+F auf „Sticker drucken“: das Suchfeld der Liste. false: es gibt nichts zu suchen, die Taste bleibt dem Browser. */
export function suchenTaste(): boolean {
  if (cardItems.value.length + looseStickers.value.length < 2) return false;
  stickerTeil.value = 'sticker';
  let n = 0;
  const feld = () => {
    const f = document.querySelector<HTMLInputElement>(SUCHE);
    if (f) { f.focus(); f.select(); } else if (n++ < 20) setTimeout(feld, 50);
  };
  setTimeout(feld, 0);
  return true;
}

function Bildchen({ src, farbe, text }: { src?: string; farbe?: string; text?: string }) {
  return src ? <img class="zeilen-bild" src={src} alt="" loading="lazy" /> : <span class="zeilen-bild" aria-hidden="true" style={{ background: farbe ?? 'var(--adw-btn)' }}>{text ? <span class="ordner-nr badge rounded-pill bg-white text-dark numeric">{text}</span> : null}</span>;
}

/** Eine Zeile mit Haken: Klick auf die ganze Zeile schaltet, Umschalt+Klick den Bereich bis hierher. */
function AuswahlZeile({ e, onWahl, onNur, bild, titel, unter, suffix }: { e: Eintrag; onNur: () => void; onWahl: (an: boolean, bereich: boolean) => void; bild: ComponentChildren; titel: string; unter?: string; suffix?: ComponentChildren }) {
  const umschalt = useRef(false);
  const kontext = useKontext((x, y, el) => zeigeKontextMenue(x, y, [
    ...(e.an ? [...anzahlMenue(e.key), { divider: true }] : []),
    { label: 'Nur diesen wählen', icon: 'check2-square', onClick: onNur },
    ...(e.lose ? [{ divider: true }, { label: 'Löschen', icon: 'trash', danger: true, onClick: () => bildLoeschen(e.lose!) }] : []),
  ], el.querySelector('input')));
  const klick = (ev: MouseEvent) => {
    const t = ev.target as HTMLElement;
    if (t instanceof HTMLInputElement) { umschalt.current = ev.shiftKey; return; }
    if (t.closest('button')) return;
    // Selbst schalten: Firefox lässt einen Klick mit Umschalt auf die Beschriftung liegen.
    ev.preventDefault();
    (ev.currentTarget as HTMLElement).querySelector('input')?.focus({ preventScroll: true });
    onWahl(!e.an, ev.shiftKey);
  };
  return (
    <label class="list-group-item row-item list-group-item-action auswahl-zeile" data-key={e.key} {...kontext} onClick={klick} onMouseDown={(ev) => { if (ev.shiftKey) ev.preventDefault(); }}>
      <span class="row-prefix"><input class="form-check-input m-0" type="checkbox" checked={e.an} onChange={(ev) => { const b = umschalt.current; umschalt.current = false; onWahl(ev.currentTarget.checked, b); }} />{bild}</span>
      <span class="row-text"><span class="row-title">{titel}</span>{unter ? <span class="row-sub">{unter}</span> : null}</span>
      {suffix ? <span class="row-suffix">{suffix}</span> : null}
    </label>
  );
}

/** „Erstes freies Etikett“ hat beim Öffnen den Fokus: solange dort nichts getippt ist, gilt Strg+Z dem Blatt. */
const feldUnveraendert = (ev: Event) => { const f = ev.target as HTMLInputElement; return !!f.closest?.('.angefangen') && Number(f.value) === firstField(usedSlots.peek(), slotsPerSheet(template.peek())); };
const imFeld = (ev: Event) => !!(ev.target as HTMLElement | null)?.matches?.('input:not([type=checkbox], [type=radio], [type=range]), textarea, select');

function Liste() {
  const items = cardItems.value;
  const lose = looseStickers.value;
  // Suchen in der Liste nach Titel und Interpret (GTK 0.4.55, Frank 15.11.: „wär ne Suchfunktion auch schön“).
  const [suche, setSuche] = useState('');
  const alle = useMemo<{ karte?: CardItem; lose?: LooseSticker; key: string; suchtext: string; st?: StickerItem }[]>(() => [
    ...items.map((i) => { const st = stickerFromCard(i); return { key: i.key, karte: i, st, suchtext: [i.folder !== undefined ? nr2(i.folder) : '', i.title, st.title, st.subtitle, st.series, st.detail].filter(Boolean).join(' ') }; }),
    ...lose.map((l) => ({ key: `l:${l.id}`, lose: l, suchtext: [l.title, l.artist].filter(Boolean).join(' ') })),
  ], [items, lose, catalog.value]);
  const neu = neuGruppe();
  const eintraege = alle.map((a) => ({ ...a, an: a.karte ? isSelected(a.karte) : !a.lose!.off }));
  const q = suche.trim();
  const zu = q ? eintraege.filter((e) => matchesSearch(q, e.suchtext)) : eintraege;
  const neuSet = new Set(neu.map((n) => n.key));
  const gNeu = zu.filter((e) => neuSet.has(e.key));
  const gOrdner = zu.filter((e) => e.karte?.folder !== undefined && !neuSet.has(e.key));
  const gSpezial = zu.filter((e) => e.karte && e.karte.folder === undefined);
  const gLose = zu.filter((e) => e.lose);
  // So, wie sie untereinander stehen: Bereiche mit Umschalt, Pfeiltasten.
  const reihe = [...gNeu, ...gOrdner, ...gSpezial, ...gLose];
  const zahl = eintraege.filter((e) => e.an).length;
  // Mehrfach gedruckt: wie viele Sticker es sind.
  const sticker = sheetItems.value.length, sorte = eintraege.every((e) => !e.an || e.karte?.folder !== undefined) ? 'Ordner' : 'gewählt';

  // Umschalt+Klick: alles zwischen dem letzten Klick und hier bekommt denselben Haken.
  const anker = useRef<string | null>(null);
  const wahl = (e: Eintrag) => (an: boolean, bereich: boolean) => {
    const von = bereich ? reihe.findIndex((x) => x.key === anker.current) : -1;
    const bis = reihe.findIndex((x) => x.key === e.key);
    hakeAn(von >= 0 ? reihe.slice(Math.min(von, bis), Math.max(von, bis) + 1) : [e], an);
    anker.current = e.key;
    if (an) zeigeBlattMit(e.key);
  };

  const nur = (e: Eintrag) => () => { batch(() => { hakeAn(eintraege, false); hakeAn([e], true); }); anker.current = e.key; blattNr.value = 0; };

  const rollen = useRef<HTMLDivElement>(null);
  // Sind nur einige gewählt (aus einem Ordner, nach dem Hinzufügen, vom letzten Mal): die erste Zeile mit Haken ist zu sehen.
  const gerollt = useRef(false);
  useEffect(() => {
    if (gerollt.current || !eintraege.length) return;
    gerollt.current = true;
    const erster = reihe.find((e) => e.an);
    if (!erster || zahl === eintraege.length) return;
    const z = rollen.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(erster.key)}"]`), r = rollen.current;
    if (z && r && z.getBoundingClientRect().bottom > r.getBoundingClientRect().bottom) z.scrollIntoView({ block: 'center' });
  }, [eintraege.length > 0]);

  // Strg+A alle, Strg+Umschalt+A keine (bei einer Suche nur die Treffer), solange nicht in einem Feld getippt wird.
  const stand = useRef(zu);
  stand.current = zu;
  useEffect(() => {
    const taste = (ev: KeyboardEvent) => {
      if (ev.defaultPrevented || !(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.key.toLowerCase() !== 'a' || dialoge.peek().length || seiten.peek().length) return;
      if (imFeld(ev)) return;
      ev.preventDefault();
      hakeAn(stand.current, !ev.shiftKey);
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, []);
  // Pfeil hoch und runter von Zeile zu Zeile, aus der Suche in den ersten Treffer.
  const pfeile = (ev: KeyboardEvent) => {
    const t = ev.target as HTMLElement;
    const ausSuche = t.matches(SUCHE);
    if (ev.ctrlKey || ev.altKey || ev.metaKey || !(ev.key === 'ArrowDown' || (ev.key === 'ArrowUp' && !ausSuche) || (ev.key === 'Enter' && ausSuche))) return;
    const haken = [...(rollen.current?.querySelectorAll<HTMLInputElement>('.auswahl-zeile input[type=checkbox]') ?? [])];
    if (!haken.length || (!ausSuche && !t.closest('.auswahl-zeile'))) return;
    ev.preventDefault();
    const i = ausSuche ? -1 : haken.findIndex((h) => t.closest('.auswahl-zeile')!.contains(h));
    const ziel = haken[ausSuche ? 0 : Math.max(0, Math.min(haken.length - 1, i + (ev.key === 'ArrowDown' ? 1 : -1)))];
    ziel.focus({ preventScroll: true });
    ziel.closest('.auswahl-zeile')!.scrollIntoView({ block: 'nearest' });
  };

  // „Bild zu klein“ an gewählten Zeilen, wie GTK und 0.7.4 (Audit 2, Nr. 44); ein Klick öffnet „Sticker anpassen“.
  const setup = stickerSetup();
  const unscharf = new Set(stickerItems.value.filter((i) => { try { return printsBlurry(i, setup); } catch { return false; } }).map((i) => i.key));
  const anpassen = (key: string) => { const s = stickerItems.value.find((x) => x.key === key); if (s) void stickerAnpassen(s); };
  const stift = (key: string, titel: string) => (
    <>
      <button type="button" class={`btn btn-flat btn-sm numeric dim-label${copiesOf(key) > 1 ? '' : ' anzahl-eins'}`} title="Anzahl" aria-label={`Anzahl von „${titel}“: ${copiesOf(key)}`} aria-haspopup="menu"
        onClick={(ev) => { const r = ev.currentTarget.getBoundingClientRect(); zeigeKontextMenue(r.left, r.bottom + 4, anzahlMenue(key).slice(1), ev.currentTarget); }}>{copiesOf(key)}×</button>
      {unscharf.has(key) ? <button type="button" class="btn btn-flat btn-sm caption-heading text-warning-adw text-nowrap" title="Druckt unscharf. Anpassen" onClick={() => anpassen(key)}>Bild zu klein</button> : null}
      <Knopf art="flat" icon="pencil" label={`„${titel}“ anpassen`} onClick={() => anpassen(key)} />
    </>
  );
  const karteZeile = (e: (typeof eintraege)[number]) => {
    const i = e.karte!, st = e.st!, ordner = i.folder !== undefined;
    return <AuswahlZeile key={e.key} e={e} onWahl={wahl(e)} onNur={nur(e)} bild={ordner && hasCover(i.folder!) ? <Coverbild class="zeilen-bild" nr={i.folder!} /> : <Bildchen farbe={st.color ?? st.flatColor} text={ordner ? nr2(i.folder!) : undefined} />}
      titel={ordner ? `${nr2(i.folder!)}  ${st.title}` : st.title} unter={ordner ? st.subtitle : (st.subtitle ?? st.detail)} suffix={e.an ? stift(e.key, st.title) : undefined} />;
  };

  if (!eintraege.length) {
    return (
      <div class="scroller"><div class="sticker-fragen-innen">
        <Group title="Hinzufügen" desc={card.value ? 'Keine Ordner auf der SD-Karte.' : undefined}>
          {HINZU.map((h) => <Row key={h.name} class="zeile-klar" title={h.name} icon={h.icon} onClick={() => void h.tun()} />)}
        </Group>
      </div></div>
    );
  }
  const mehrere = eintraege.length > 1;
  return (
    <div class="sticker-teil-liste" onKeyDown={pfeile}>
      <div class="sticker-kopf">
        <div class="d-flex gap-2">
          {mehrere ? (
            <div class="search-entry flex-grow-1"><Icon name="search" /><input class="form-control" type="search" value={suche} placeholder="Suchen" aria-label="Sticker suchen" autocomplete="off" onInput={(e) => setSuche(e.currentTarget.value)} /></div>
          ) : <span class="flex-grow-1" />}
          <Hinzufuegen />
        </div>
        {/* Bei einer Suche gelten „Alle“ und „Keine“ nur für die Treffer. */}
        <div class="sticker-zaehler">
          <span class="flex-grow-1 numeric" aria-live="polite">{q ? `${zu.length} Treffer · ${zahl} gewählt` : sticker !== zahl ? `${zahl} ${sorte} · ${sticker} Sticker` : `${zahl} von ${eintraege.length} gewählt`}</span>
          {mehrere ? <><Knopf art="flat" class="btn-sm" onClick={() => hakeAn(zu, true)}>Alle</Knopf><Knopf art="flat" class="btn-sm" onClick={() => hakeAn(zu, false)}>Keine</Knopf></> : null}
        </div>
      </div>
      <div class="scroller" ref={rollen}>
        <div class="sticker-liste">
          {q && !zu.length ? <p class="dim-label">Nichts gefunden.</p> : null}
          {gNeu.length ? <Group class="kopf-knopf" title="Neu" desc={neuFest.value && !neueOrdner().some((i) => neuSet.has(i.key)) ? 'Gerade gedruckt' : 'Noch nicht gedruckt'} suffix={zahl === neu.length && neu.every(isSelected) ? undefined : <Knopf art="flat" onClick={() => nurDiese(neu)}>Nur diese</Knopf>}>{gNeu.map(karteZeile)}</Group> : null}
          {gOrdner.length ? <Group title="Ordner">{gOrdner.map(karteZeile)}</Group> : null}
          {gSpezial.length ? <Group title={gSpezial.some((e) => e.karte!.data.folder) ? 'Weitere Karten' : 'Spezialkarten'}>{gSpezial.map(karteZeile)}</Group> : null}
          {gLose.length ? (
            <Group class="kopf-knopf" title="Eigene Bilder" suffix={lose.length > 1 && !q ? <Knopf art="flat" onClick={() => bilderLoeschen(lose)}>Alle entfernen</Knopf> : undefined}>
              {gLose.map((e) => {
                const l = e.lose!;
                return <AuswahlZeile key={e.key} e={e} onWahl={wahl(e)} onNur={nur(e)} bild={<Bildchen src={l.url} />} titel={l.number ? `${nr2(l.number)}  ${l.title}` : l.title} unter={isWordSticker(l) ? 'Wortkarte' : l.artist}
                  suffix={<>{e.an ? stift(e.key, l.title) : null}<Knopf art="flat" icon="trash" label={`„${l.title}“ entfernen`} onClick={() => eigenesBildLoeschen(l.id)} /></>} />;
              })}
            </Group>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// ---------- Teil „Aussehen“ ----------

/** Klassisch zeigt erst einmal keinen Text links und rechts (Frank 14.11., GTK 0.4.47); ein früher gemerkter Titel für Klassisch gilt einmal nicht mehr. */
function klassischOhneText() {
  try {
    if (!localStorage.getItem('dudelo-klassisch-ohne-text')) {
      localStorage.setItem('dudelo-klassisch-ohne-text', '1');
      const d0 = design.peek();
      if (d0.titleByStyle?.blur || (d0.style === 'blur' && d0.showTitle)) updateDesign({ titleByStyle: { ...d0.titleByStyle, blur: false }, ...(d0.style === 'blur' ? { showTitle: false } : {}) });
    }
  } catch { /* ohne Speicher bleibt es, wie es ist */ }
  // Vollbild zeigt nur das Cover, wie im Forum (Frank 18.11.2026, GTK 0.4.80); ein früher gemerkter Titel für Vollbild gilt einmal nicht mehr.
  try {
    if (localStorage.getItem('dudelino-vollbild-ohne-text')) return;
    localStorage.setItem('dudelino-vollbild-ohne-text', '1');
    const d0 = design.peek();
    if (d0.titleByStyle?.full || (d0.style === 'full' && d0.showTitle)) updateDesign({ titleByStyle: { ...d0.titleByStyle, full: false }, ...(d0.style === 'full' ? { showTitle: false } : {}) });
  } catch { /* ohne Speicher bleibt es, wie es ist */ }
}

/** Nur noch Rund, Detektiv und Buch zur Wahl (Fable 17.11., GTK 0.4.63): eine früher gewählte andere Schrift wird Rund. */
function schriftAusDerWahl() {
  if (!FONT_CHOICES.some((f) => f.id === design.peek().font)) updateDesign({ font: 'round' });
}
schriftAusDerWahl();

function Aussehen({ handy }: { handy: boolean }) {
  useEffect(klassischOhneText, []);
  const d = design.value;
  const items = stickerItems.value;
  const beispiel = items.find((i) => i.folder !== undefined) ?? items[0] ?? kartenBeispiel() ?? BEISPIEL;
  const breit = schmal.value ? 78 : 76;
  // Rund und quadratisch sehen alle Stile gleich aus: keine Wahl, die nichts ändert (S5).
  const l = template.value.label;
  const kompakt = isCompact({ widthMm: l.widthMm, heightMm: l.heightMm, bleedMm: 0, safeMm: 0, shape: l.shape });
  return (
    <>
      {/* Auf dem Handy steht das Blatt nicht daneben: hier zeigt ein Sticker jede Änderung. */}
      {handy ? <div class="aussehen-vorschau"><StickerBild item={beispiel} fallback={BEISPIEL} widthPx={200} sameHeight /></div> : null}
      <Group>
      {kompakt ? null : <div class="look-wahl mb-2" role="radiogroup" aria-label="Aussehen">
        {LOOKS.map((l) => (
          <button key={l.id} type="button" class="btn btn-flat" role="radio" aria-checked={d.style === l.id} onClick={() => updateDesign({ style: l.id })}>
            <span class="look-bild"><StickerBild item={beispiel} fallback={BEISPIEL} widthPx={breit} style={l.id} sameHeight /></span>
            <span class="caption">{l.name}</span>
          </button>
        ))}
      </div>}
      <ComboRow title="Schrift" value={d.font} options={FONT_CHOICES.map((f) => ({ value: f.id, label: f.name }))} onChange={(font) => updateDesign({ font })} />
      <AussehenZeilen />
      </Group>
    </>
  );
}


function Papier() {
  const t = template.value;
  const own = ownTemplate.value;
  const proBlatt = slotsPerSheet(t);
  const papiere = [...PAPIERE.map((id) => getTemplate(id)).filter((x): x is LabelTemplate => !!x), ...BUILTIN_TEMPLATES.filter((x) => !PAPIERE.includes(x.id)), ...(own ? [own] : [])];
  const pr = printOptions.value;
  const raender = marginChoices(t.label);
  const schneiden = t.kind === 'cut-yourself' || t.kind === 'photo';
  const rueck: BackMode = backMode.value;
  return (
    <Group>
      <ComboRow title="Stickerpapier" subtitle={sheetLine(t, proBlatt, t.output === 'images')} value={t.id} options={papiere.map((p) => ({ value: p.id, label: paperName(p) }))} onChange={(id) => updatePrint({ templateId: id })} />
      {t.output === 'pdf' ? <Row class="zeile-klar" title="Drucker einrichten …" subtitle={druckerZeile().replace(/^./, (c) => c.toUpperCase())} chevron onClick={() => void druckerEinrichten()} /> : null}
      {raender.length > 1 ? (
        <ComboRow title="Weißer Rand" value={pr.marginMm}
          options={raender.map((m) => ({ value: m, label: m ? `${String(m).replace('.', ',')} mm` : 'Ohne' }))} onChange={(m) => setMargin(t.id, m)} />
      ) : null}
      {schneiden ? (
        <SwitchRow title={t.label.shape === 'round' ? 'Kreise zum Ausschneiden' : 'Schnittmarken'} checked={pr.cutMarks || pr.cutLines} onChange={(v) => updatePrint({ cutMarks: v })} />
      ) : null}
      {t.output === 'pdf' ? (
        <ComboRow title="Rückseite" subtitle={rueck !== 'none' ? 'Beidseitig, an der langen Kante gewendet' : undefined} value={rueck}
          options={[{ value: 'none', label: 'Keine' }, { value: 'list', label: 'Titelliste' }, { value: 'qr', label: 'QR-Code' }]}
          onChange={(back) => { if (back !== 'none') updateSettings({ stickerBacks: true }); updatePrint({ back }); }} />
      ) : null}
      {/* Was man selten braucht. */}
      <ExpanderRow title={<span class="sticker-mehr">Mehr</span>}>
        <Row class="zeile-klar" title="Nummer auf der Packung …" icon="upc" onClick={() => void papierNummer()} />
        <Row class="zeile-klar" title="Eigene Größe …" icon="rulers" onClick={() => void eigeneGroesse()} />
        {t.output === 'pdf' ? <>
          <Row class="zeile-klar" title="Drucker ausrichten (Testseite) …" icon="bullseye" onClick={() => void druckerAusrichten()} />
          <Row class="zeile-klar" title="Sitzen die Sticker? …" icon="question-circle" onClick={() => void sitztEs()} />
        </> : null}
      </ExpanderRow>
    </Group>
  );
}

async function logoWaehlen() {
  try {
    const [f] = await plat().pickFiles({ multiple: false, extensions: ['png', 'svg', 'jpg', 'jpeg', 'webp'] });
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) throw new Error('Bild größer als 5 MB.');
    const data = await f.read(0, f.size);
    const type = f.name.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : sniffImageType(data);
    if (!type) throw new Error('Kein lesbares Bild (PNG, SVG oder JPG).');
    if (!(await logoDrawable({ data, type, name: f.name }))) throw new Error('Das Bild lässt sich nicht öffnen.');
    await setLogoImage({ data, type, name: f.name });
    updateDesign({ logo: 'image' });
  } catch (e) {
    meldeFehler(`Logo lässt sich nicht laden: ${fehlerText(e)}`);
  }
}

/** Ob „Logo einfärben“ bei diesem Logo etwas ändert: nicht bei einem JPG und nicht bei einem Schild mit Schrift darauf. */
export function useLogoFaerbbar(logo: LogoImage | null): boolean {
  const [ja, setJa] = useState(false);
  useEffect(() => {
    let an = true;
    void logoTakesColour(logo).then((x) => an && setJa(x), () => an && setJa(false));
    return () => { an = false; };
  }, [logo]);
  return ja;
}

/**
 * Was den Sticker selbst ausmacht, sichtbar unter „Aussehen“ nach Stil und Schrift (Frank 15.11.: „zu viel wichtiges
 * weggeklappt wie Titel und co“; wie GTK 0.4.51): Format, Bild, Titel, Nummer, Dauer, Seitenstreifen, Logo.
 */
function AussehenZeilen() {
  const d = design.value;
  const t = template.value;
  const logo = logoImage.value;
  const kompakt = isCompact({ widthMm: t.label.widthMm, heightMm: t.label.heightMm, bleedMm: 0, safeMm: 0, shape: t.label.shape });
  const logoPasst = !kompakt || compactLogoFits(t.label);
  const faerbbar = useLogoFaerbbar(logo);
  // Kein Bild gewählt oder eins, das nicht aufgeht: die Auswahl steht wieder auf dem Logo, das gilt.
  const [wahlNr, setWahlNr] = useState(0);
  return (
    <>
      {kompakt ? null : (
        <ComboRow title="Format" value={d.orientation} options={[{ value: 'landscape', label: 'Quer' }, { value: 'portrait', label: 'Hochkant' }, { value: 'auto', label: 'Wie das Bild' }]} onChange={(orientation) => updateDesign({ orientation })} />
      )}
      {/* Klassisch ist immer verwaschen, fein einstellbar (Frank 01.12.2026, GTK 0.5.3). 0,5 = wie bisher. */}
      {d.style === 'blur' && !kompakt ? <>
        <Feinregler title="Unschärfe" wert={d.blurAmount} onWert={(blurAmount) => updateDesign({ blurAmount })} />
        <Feinregler title="Helligkeit" wert={d.blurLight} onWert={(blurLight) => updateDesign({ blurLight })} />
      </> : null}
      {/* Bildkarte: das Cover auf Weiß, oder auf seiner Farbe (Frank 01.12.2026). */}
      {d.style === 'bild' && !kompakt ? (
        <ComboRow title="Hintergrund" value={d.cardGround ?? 'paper'} options={[{ value: 'paper', label: 'Weiß' }, { value: 'cover', label: 'Coverfarbe' }]} onChange={(cardGround) => updateDesign({ cardGround })} />
      ) : null}
      {/* Runde und quadratische Sticker haben ihre eigene Wahl: dort gibt es keine Stile (S5). */}
      {kompakt || (d.style !== 'full' && d.style !== 'bild') ? (
        <ComboRow title="Bild" value={(kompakt ? wholeOnCompact(d) : d.wholePicture) ? 'whole' : 'cut'} options={[{ value: 'whole', label: 'Ganz gezeigt' }, { value: 'cut', label: 'Zugeschnitten' }]} onChange={(v) => updateDesign(kompakt ? { wholeCompact: v === 'whole' } : { wholePicture: v === 'whole' })} />
      ) : null}
      {kompakt ? null : <SwitchRow title="Titel" checked={d.showTitle} onChange={(v) => updateDesign({ showTitle: v })} />}
      <SwitchRow title="Nummer" checked={d.showNumber} onChange={(v) => updateDesign({ showNumber: v })} />
      {/* Only „Kassette“ with its title writes songs and running time on the flap (S13). */}
      {d.style === 'tape' && d.showTitle && !kompakt ? <SwitchRow title="Dauer" checked={d.showLength !== false} onChange={(v) => updateDesign({ showLength: v })} /> : null}
      {/* Kassette ohne Streifen mit Reihe und Nummer: nur Cover und Titelfeld (Frank 18.11.2026, GTK 0.4.86). */}
      {d.style === 'tape' && !kompakt ? <SwitchRow title="Seitenstreifen" checked={d.showSpine !== false} onChange={(showSpine) => updateDesign({ showSpine })} /> : null}
      {!logoPasst ? null : <>
      <ComboRow key={`logo-${wahlNr}`} title="Logo" value={d.logo}
        options={[{ value: 'none', label: 'Ohne' }, { value: 'tonuino', label: 'TonUINO' }, { value: 'text', label: 'Schriftzug' }, { value: 'image', label: 'Eigenes Bild' }]}
        onChange={(v) => (v === 'image' && !logo ? void logoWaehlen().then(() => setWahlNr((n) => n + 1)) : updateDesign({ logo: v }))} />
      {d.logo === 'text' ? <EntryRow title="Schriftzug" value={d.logoText} maxLength={24} placeholder="z. B. Emmas Box" onInput={(logoText) => updateDesign({ logoText })} /> : null}
      {d.logo === 'image' && logo ? (
        <Row title="Logo-Bild" subtitle={logo.name} suffix={<>
          <Knopf art="flat" onClick={logoWaehlen}>Anderes</Knopf>
          <Knopf art="flat" icon="trash" label="Logo entfernen" onClick={() => { void setLogoImage(null); updateDesign({ logo: 'none' }); }} />
        </>} />
      ) : null}
      {d.logo === 'image' && faerbbar ? <SwitchRow title="Logo einfärben" subtitle="Weiß auf dunklem Grund, dunkel auf hellem" checked={d.logoTint} onChange={(logoTint) => updateDesign({ logoTint })} /> : null}
      </>}
    </>
  );
}

/**
 * Ein Regler 0 bis 1 für Klassisch (wie Gtk.Scale in GTK 0.5.3): 0,5 ist der bisherige Look und wird nicht gespeichert.
 * Gezeichnet wird erst kurz nach dem Schieben, nicht bei jedem Schritt.
 */
function Feinregler({ title, wert, onWert }: { title: string; wert: number | undefined; onWert: (v: number | undefined) => void }) {
  const [jetzt, setJetzt] = useState(wert ?? 0.5);
  const uhr = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => setJetzt(wert ?? 0.5), [wert]);
  useEffect(() => () => clearTimeout(uhr.current), []);
  return (
    <ScaleRow title={title} value={jetzt} min={0} max={1} step={0.05} onChange={(v) => {
      setJetzt(v);
      clearTimeout(uhr.current);
      uhr.current = setTimeout(() => onWert(Math.abs(v - 0.5) < 1e-6 ? undefined : v), 160);
    }} />
  );
}

// ---------- rechts: das Blatt ----------

/**
 * Menü an einem leeren Feld (GTK 0.4.12): auf dem ersten Blatt zuerst, was mit einem angefangenen Blatt zu tun hat
 * („Bis hier abgezogen“, „Nur dieses abgezogen“ oder „Wieder frei“), dann „Cover suchen …“ und „Eigenes Bild …“.
 */
const feldMenue = signal<{ slot: number; blatt: number; x: number; y: number; /** Erstes Blatt mit mehreren Feldern */ erstes: boolean; abgezogen: boolean; bisHier: boolean; an: HTMLElement } | null>(null);

/**
 * „Cover suchen …“ or „Eigenes Bild …“ at an empty label: the first new sticker goes onto that label, not into the
 * first free one (GTK round 1, Eltern 4).
 */
async function insFeld(ziel: Spot, hinzu: () => unknown) {
  const vorher = new Set(sheetItems.value.map((i) => i.key));
  await hinzu();
  const i = sheetItems.value.findIndex((x) => !vorher.has(x.key));
  const p = placement.value;
  const von = i >= 0 ? p.spots[i] : undefined;
  if (!von || sameSpot(von, ziel) || p.pages[ziel.sheet]?.[ziel.slot]) return;
  placeSticker(von, ziel);
}

function FeldMenue() {
  const m = feldMenue.value;
  const ref = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    if (!m) return;
    ebeneGeoeffnet();
    const zu = (fokus?: boolean) => { feldMenue.value = null; if (fokus) m.an.focus(); };
    const weg = (e: Event) => { if (!ref.current?.contains(e.target as Node)) zu(); };
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); zu(true); }
      else if (e.key === 'Tab') zu();
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const alle = [...(ref.current?.querySelectorAll<HTMLElement>('.dropdown-item') ?? [])];
        const i = alle.indexOf(document.activeElement as HTMLElement);
        alle[(i + (e.key === 'ArrowDown' ? 1 : alle.length - 1)) % alle.length]?.focus();
      }
    };
    const rollt = () => zu();
    document.addEventListener('pointerdown', weg, true);
    window.addEventListener('keydown', taste, true);
    window.addEventListener('scroll', rollt, true);
    window.addEventListener('resize', rollt);
    const el = ref.current;
    if (el) {
      // Ganz im Fenster: ragt es rechts oder unten hinaus, rückt es hinein.
      const b = el.getBoundingClientRect();
      if (b.right > innerWidth - 8) el.style.left = `${Math.max(8, innerWidth - 8 - b.width)}px`;
      if (b.bottom > innerHeight - 8) el.style.top = `${Math.max(8, m.y - b.height - 8)}px`;
      el.querySelector<HTMLElement>('.dropdown-item')?.focus({ preventScroll: true });
    }
    const abmelden = menueOffen(() => zu(true));
    return () => { abmelden(); document.removeEventListener('pointerdown', weg, true); window.removeEventListener('keydown', taste, true); window.removeEventListener('scroll', rollt, true); window.removeEventListener('resize', rollt); };
  }, [m]);
  if (!m) return null;
  const nimm = (f: () => unknown) => () => { feldMenue.value = null; m.an.focus(); void f(); };
  const hierhin = (f: () => unknown) => nimm(() => insFeld({ sheet: m.blatt, slot: m.slot }, f));
  const punkt = (text: string, icon: string, f: () => void) => <li><button type="button" role="menuitem" class="dropdown-item d-flex align-items-center gap-2" onClick={f}><Icon name={icon} /><span>{text}</span></button></li>;
  return (
    <ul ref={ref} class="dropdown-menu show" role="menu" aria-label={`Etikett ${m.slot + 1}`} style={{ position: 'fixed', left: m.x, top: m.y, zIndex: 1080 }}>
      {m.bisHier ? punkt('Bis hier abgezogen', 'chevron-bar-right', nimm(() => mitSchritt(() => setUsedSlots(usedUpTo(usedSlots.value, m.slot))))) : null}
      {m.erstes ? punkt(m.abgezogen ? 'Wieder frei' : m.bisHier ? 'Nur dieses abgezogen' : 'Schon abgezogen', m.abgezogen ? 'arrow-counterclockwise' : 'slash-circle', nimm(() => abgezogenUmschalten(m.slot))) : null}
      {m.abgezogen && usedSlots.value.length > 1 ? punkt('Alle Etiketten wieder frei', 'arrow-counterclockwise', nimm(() => mitSchritt(() => setUsedSlots([])))) : null}
      {m.abgezogen ? null : <>
        {m.erstes ? <li><hr class="dropdown-divider" /></li> : null}
        {punkt('Cover suchen …', 'search', hierhin(coverOhneKarte))}
        {punkt('Eigenes Bild …', 'image', hierhin(bilderWaehlen))}
      </>}
    </ul>
  );
}

/**
 * „Angefangenes Blatt“ am Blatt (Gtk.MenuButton mit Popover): ab welchem Feld noch Sticker da sind. Ist etwas gesetzt,
 * steht es auf dem Knopf.
 */
function AngefangenesBlatt({ proBlatt }: { proBlatt: number }) {
  const [offen, setOffen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const erstes = firstField(usedSlots.value, proBlatt), weg = blockedSlots(proBlatt, usedSlots.value).size, rest = restOfSheet.value;
  // Einmal geöffnet, ein Schritt für Strg+Z, so oft auch auf „+“ geklickt wird.
  const folge = useRef<ReturnType<typeof schrittfolge> | null>(null);
  const zu = () => { setOffen(false); ref.current?.querySelector<HTMLElement>(':scope > button')?.focus(); };
  useLayoutEffect(() => {
    if (!offen) return undefined;
    folge.current = schrittfolge();
    ebeneGeoeffnet();
    const knopf = ref.current!.querySelector<HTMLElement>(':scope > button')!, m = ref.current!.querySelector<HTMLElement>('.dropdown-menu')!;
    const weg = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOffen(false); };
    const taste = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); setOffen(false); knopf.focus(); } };
    // Enter nimmt die Zahl und schließt.
    const enter = (e: KeyboardEvent) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); e.target.blur(); setOffen(false); knopf.focus(); } };
    m.addEventListener('keydown', enter);
    document.addEventListener('pointerdown', weg, true);
    window.addEventListener('keydown', taste, true);
    // Unten kein Platz: nach oben. Immer ganz im Fenster.
    if (m.getBoundingClientRect().bottom > innerHeight - 8) Object.assign(m.style, { top: 'auto', bottom: '100%', marginTop: '0', marginBottom: '4px' });
    const b = m.getBoundingClientRect(), dx = b.right > innerWidth - 8 ? innerWidth - 8 - b.right : b.left < 8 ? 8 - b.left : 0;
    if (dx) m.style.transform = `translateX(${Math.round(dx)}px)`;
    if (matchMedia('(pointer: fine)').matches) { const f = m.querySelector('input'); f?.focus({ preventScroll: true }); f?.select(); }
    const abmelden = menueOffen(() => { setOffen(false); knopf.focus(); });
    return () => { abmelden(); document.removeEventListener('pointerdown', weg, true); window.removeEventListener('keydown', taste, true); };
  }, [offen]);
  return (
    <div class="dropdown angefangen" ref={ref}>
      <Knopf art="flat" aria-haspopup="dialog" aria-expanded={offen} onClick={() => setOffen(!offen)}>{erstes > 1 ? `Ab Etikett ${erstes}` : weg ? (weg === 1 ? '1 Etikett abgezogen' : `${weg} Etiketten abgezogen`) : 'Angefangenes Blatt'}<Icon name="chevron-down" /></Knopf>
      {offen ? (
        <div class="dropdown-menu show p-0" role="dialog" aria-label="Angefangenes Blatt">
          <div class="list-group list-group-flush">
            {/* Nach dem Drucken: die übrigen Felder des letzten Blatts (restOfSheet im Kern). */}
            {rest ? <Row title="Weiter auf dem letzten Blatt" subtitle={`Ab Etikett ${rest.field}`} chevron onClick={() => { blattNr.value = 0; mitSchritt(continueSheet); zu(); }} /> : null}
            <SpinRow title="Erstes freies Etikett" value={erstes} min={1} max={proBlatt} onChange={(n) => { blattNr.value = 0; folge.current?.(() => setUsedSlots(withFirstField(usedSlots.value, n))); }} />
          </div>
          {weg ? <div class="d-flex justify-content-end p-2"><Knopf art="flat" onClick={() => { mitSchritt(startNewSheet); zu(); }}>Neues Blatt</Knopf></div> : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Wie groß das Blatt gezeigt wird: 'breite' (die Vorgabe), 'ganz' oder eine Zahl (Vielfaches des ganzen Blatts). Bleibt
 * gemerkt, wie in der GTK-App.
 */
type Ansicht = 'breite' | 'ganz' | number;
const ANSICHT_KEY = 'dudelino-blatt-ansicht';
const ansicht = signal<Ansicht>((() => {
  try { const w = localStorage.getItem(ANSICHT_KEY), n = Number(w); return w === 'ganz' ? 'ganz' : n > 1 && n <= 4 ? n : 'breite'; } catch { return 'breite'; }
})());
const zeigeAnsicht = (a: Ansicht) => { ansicht.value = a; try { localStorage.setItem(ANSICHT_KEY, String(a)); } catch { /* dann gilt es nur für jetzt */ } };

const blattNr = signal(0);
const rueckseiteZeigen = signal(false);

function BlattBereich({ handy }: { handy?: boolean }) {
  const t = template.value;
  const items = sheetItems.value;
  const pages = placement.value.pages;
  const used = usedSlots.value;
  const pr = printOptions.value;
  const d = design.value;
  const logo = logoImage.value;
  const rueck = backMode.value;
  const setup: RenderSetup = useMemo(() => ({ design: d, template: t, bleedMm: pr.bleedMm, marginMm: pr.marginMm, logo, back: rueck }), [d, t, pr.bleedMm, pr.marginMm, logo, rueck]);
  const bilder = t.output === 'images';
  const anzahl = Math.max(1, pages.length);
  const blatt = Math.min(blattNr.value, anzahl - 1);
  const proBlatt = slotsPerSheet(t);
  const platz = useRef<HTMLDivElement>(null);
  const [hoehe, setHoehe] = useState(0);
  const [breite, setBreite] = useState(0);
  useEffect(() => {
    const el = platz.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { setHoehe(el.clientHeight); const st = getComputedStyle(el); setBreite(el.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [items.length > 0, handy]);
  const zeigeRueck = rueckseiteZeigen.value && rueck !== 'none';
  const maxH = Math.max(200, hoehe - 20);
  const passend = Math.min(breite, maxH * (t.page.widthMm / t.page.heightMm));
  // Die Vorgabe: das Blatt nimmt gut vier Fünftel der Breite ein (Frank: „das ist Optimum“), auf dem Handy die ganze; im
  // großen Fenster aber nur so viel, dass drei Reihen zu sehen sind.
  const dreiReihen = useMemo(() => Math.max(...slotRects(t).slice(0, 3 * t.grid.cols).map((r) => r.y + r.height)), [t]);
  // Am Desktop im großen Fenster das ganze Blatt: es ist auch so groß genug zum Lesen.
  const vorgabe = __DESK__ && passend >= 560 ? 1 : passend > 0 ? Math.max(1, Math.min(4, Math.floor(Math.min((handy ? 1 : 0.83) * breite, handy ? Infinity : ((hoehe - 16) / dreiReihen) * t.page.widthMm) / passend * 100) / 100)) : 1;
  const zoom = ansicht.value === 'ganz' ? 1 : ansicht.value === 'breite' ? vorgabe : ansicht.value;
  // What stays put while zooming: the point under the mouse (Strg + Mausrad) or the middle of what shows (S17).
  const anker = useRef<{ x: number; y: number; u: number; v: number } | null>(null);
  const zoome = (f: number | Ansicht, bei?: { x: number; y: number }) => {
    const neu = f === 'ganz' ? 1 : f === 'breite' ? vorgabe : Math.max(1, Math.min(4, Math.round(zoom * f * 100) / 100));
    const el = platz.current, blattEl = el?.querySelector<HTMLElement>('.sheet-preview');
    if (el && blattEl && neu !== zoom) {
      const r = el.getBoundingClientRect(), hoch = (el.closest('.scroller') as HTMLElement | null)?.getBoundingClientRect() ?? r;
      const x = bei?.x ?? (r.left + r.right) / 2;
      const y = bei?.y ?? (Math.max(r.top, hoch.top) + Math.min(r.bottom, hoch.bottom)) / 2;
      const b = blattEl.getBoundingClientRect();
      anker.current = { x, y, u: (x - b.left) / b.width, v: (y - b.top) / b.height };
    }
    zeigeAnsicht(neu <= 1 ? 'ganz' : f === 'breite' ? f : neu);
  };
  useLayoutEffect(() => {
    const a = anker.current, el = platz.current, blattEl = el?.querySelector<HTMLElement>('.sheet-preview');
    anker.current = null;
    if (!a || !el || !blattEl) return;
    const b = blattEl.getBoundingClientRect();
    el.scrollLeft += b.left + a.u * b.width - a.x;
    const hoch = el.closest('.scroller') as HTMLElement | null;
    if (hoch) hoch.scrollTop += b.top + a.v * b.height - a.y;
  }, [zoom]);
  // Strg + Mausrad zoomt, wie in GTK.
  const rad = (e: WheelEvent) => { if (!e.ctrlKey) return; e.preventDefault(); zoome(e.deltaY < 0 ? 1.1 : 1 / 1.1, { x: e.clientX, y: e.clientY }); };
  const angefangen = proBlatt > 1 && t.output === 'pdf' ? <AngefangenesBlatt proBlatt={proBlatt} /> : null;
  const leiste = (
    <div class="blatt-leiste">
      {handy ? null : <div class="blatt-anfang">{angefangen}</div>}
      <div class="blatt-titel">
        {anzahl > 1 ? <Knopf art="flat" icon="chevron-left" label={bilder ? 'Sticker davor' : 'Blatt davor'} disabled={blatt === 0} data-flip="-1" onClick={() => (blattNr.value = blatt - 1)} /> : null}
        <span class="heading">{anzahl > 1 ? <><span class="was">{bilder ? 'Sticker' : 'Blatt'} </span>{blatt + 1} von {anzahl}</> : bilder ? 'Sticker' : 'Blatt'}{zeigeRueck ? <span class="rueck">, Rückseite</span> : ''}</span>
        {anzahl > 1 ? <Knopf art="flat" icon="chevron-right" label={bilder ? 'Nächster Sticker' : 'Nächstes Blatt'} disabled={blatt >= anzahl - 1} data-flip="1" onClick={() => (blattNr.value = blatt + 1)} /> : null}
      </div>
      {/* Also on the phone: there a sticker is too small to read its title (S3). */}
      <div class="blatt-zoom">
        <Knopf art="flat" icon="zoom-out" label="Kleiner" disabled={zoom <= 1} onClick={() => zoome(1 / 1.25)} />
        {!handy ? <Knopf art="flat" class="btn-icon ganzes text-nowrap" icon={zoom > 1 ? 'arrows-angle-contract' : 'arrows-angle-expand'} aria-label={zoom > 1 ? 'Ganzes Blatt' : 'Große Ansicht'} title={zoom > 1 ? 'Ganzes Blatt' : 'Große Ansicht'} disabled={zoom <= 1 && vorgabe <= 1} onClick={() => zoome(zoom > 1 ? 'ganz' : 'breite')}><span>{zoom > 1 ? 'Ganzes Blatt' : 'Große Ansicht'}</span></Knopf> : null}
        <Knopf art="flat" icon="zoom-in" label="Größer" disabled={zoom >= 4} onClick={() => zoome(1.25)} />
      </div>
    </div>
  );
  if (!items.length) {
    // Der kürzeste Weg zu Stickern: die Ordner der SD-Karte, ohne SD-Karte Cover und eigene Bilder.
    const ordner = cardItems.value.filter((i) => i.folder !== undefined), neu = neueOrdner();
    const eins = (o: CardItem, sonst: string) => (ordner.length === 1 ? `„${o.title}“` : sonst);
    const leer = (
      <StatusPage compact={handy} icon="printer" title="Kein Sticker gewählt">
        {ordner.length ? <>
          {neu.length ? <Knopf pill art="suggested" onClick={() => nurDiese(neu)}>{neu.length === 1 ? '1 neuer Ordner' : `${neu.length} neue Ordner`}</Knopf> : null}
          <Knopf pill art={neu.length ? 'default' : 'suggested'} onClick={() => nurDiese(ordner)}>{eins(ordner[0], `Alle ${ordner.length} Ordner`)}</Knopf>
        </> : !handy && stickerTeil.value === 'sticker' ? null /* steht schon links in der Liste */ : <>
          <Knopf pill art="suggested" onClick={() => void coverOhneKarte()}>Cover suchen …</Knopf>
          <Knopf pill onClick={() => void bilderWaehlen()}>Eigene Bilder …</Knopf>
        </>}
      </StatusPage>
    );
    return handy ? <div class="scroller d-flex flex-column">{leer}</div> : <div class="blatt-bereich">{leer}</div>;
  }
  const nochmal = placement.value.moved && !bilder;
  const blattTeil = (
    <>
      {leiste}
      <FeldMenue />
      <div class="scroller blatt-platz" ref={platz} onWheel={rad}>
        {hoehe <= 0 ? null : zeigeRueck ? (
          <BackSheetPreview template={t} page={pages[blatt] ?? []} setup={setup} mode={rueck as Exclude<BackMode, 'none'>} maxHeight={maxH} zoom={zoom} />
        ) : (
          <SheetPreview
            template={t} pages={pages} sheet={blatt} used={used} setup={setup}
            onEdit={(it) => void stickerAnpassen(stickerItems.value.find((x) => x.key === baseKey(it)) ?? it)}
            onRemove={xAmSticker}
            removeLabel={(it) => (copiesOf(baseKey(it)) > 1 ? 'Einen wegnehmen' : looseStickers.value.some((l) => `l:${l.id}` === it.key) ? 'Löschen' : 'Vom Blatt nehmen')}
            onToggleUsed={blatt === 0 && proBlatt > 1 ? abgezogenUmschalten : undefined}
            onEmptyClick={(slot, an, abgezogen) => {
              const r = an.getBoundingClientRect(), erstes = blatt === 0 && proBlatt > 1;
              // „Bis hier“ nur, wo davor oder hier noch ein Feld frei ist und danach noch eins bleibt.
              const bisHier = erstes && slot > 0 && slot < proBlatt - 1 && firstField(used, proBlatt) <= slot + 1;
              feldMenue.value = { slot, blatt, x: Math.round(r.left), y: Math.round(r.bottom + 4), erstes, abgezogen, bisHier, an };
            }}
            onMenu={(it, slot, x, y, an) => zeigeKontextMenue(x, y, stickerMenue(it, slot, blatt), an)}
            onPlace={bilder ? undefined : verschiebe}
            onSheet={(n) => (blattNr.value = n)}
            cutMarks={pr.cutMarks} cutLines={pr.cutLines} maxHeight={maxH} zoom={zoom}
          />
        )}
      </div>
      {(handy && angefangen) || nochmal || rueck !== 'none' ? (
        <div class="blatt-zeile">
          {handy ? angefangen : null}
          {nochmal ? <Knopf art="flat" icon="arrow-counterclockwise" onClick={() => mitSchritt(resetPlacement)}>Reihenfolge zurücksetzen</Knopf> : null}
          {rueck !== 'none' ? <Knopf art="flat" icon="arrow-left-right" onClick={() => (rueckseiteZeigen.value = !zeigeRueck)}>{zeigeRueck ? 'Vorderseite zeigen' : 'Rückseite zeigen'}</Knopf> : null}
        </div>
      ) : null}
    </>
  );
  return handy ? blattTeil : <div class="blatt-bereich">{blattTeil}</div>;
}


// ---------- Foto-Modi ----------
const zumSticker = (teil: StickerTeil = 'sticker') => { tab.value = 'sticker'; stickerTeil.value = teil; };
fotoModus('look', (a) => { zumSticker('aussehen'); updateDesign({ style: (a || 'tape') as StickerStyle }); });
fotoModus('stickerteil', (a) => zumSticker((a || 'sticker') as StickerTeil));
fotoModus('stickerliste', () => zumSticker());
/** Nur diese Ordner gewählt, z. B. stickerwahl:2+5; ohne Zahl keiner. */
fotoModus('stickerwahl', (a) => { zumSticker(schmal.value && !a ? 'blatt' : 'sticker'); const n = (a ?? '').split('+').map(Number); setTimeout(() => nurDiese(cardItems.value.filter((i) => n.includes(i.folder ?? -1))), 600); });
/** Alle bis auf die letzten N gelten als gedruckt: die Gruppe „Neu“. */
fotoModus('stickerneu', (a) => { const o = cardItems.value.filter((i) => i.folder !== undefined); markPrinted(catalog.value?.id, o.slice(0, o.length - Number(a || 3))); zumSticker(); });
fotoModus('bogen', (a) => { zumSticker(schmal.value ? 'blatt' : 'sticker'); blattNr.value = Number(a || 1) - 1; });
fotoModus('stickerpapier', (a) => { zumSticker('papier'); updatePrint({ templateId: a || 'round-30' }); });
fotoModus('stickerausklappen', () => { zumSticker('papier'); setTimeout(() => document.querySelector<HTMLElement>('.sticker-mehr')?.closest('button')?.click(), 300); });
fotoModus('anpassen', (a) => { zumSticker(); setTimeout(() => { const it = stickerItems.value[Number(a || 1) - 1]; if (it) void stickerAnpassen(it); }, 300); });
for (const n of ['hinzufuegen', 'stickermehr']) fotoModus(n, () => { zumSticker(); setTimeout(() => document.querySelector<HTMLElement>('.sticker-kopf .dropdown > button')?.click(), 300); });
fotoModus('druckereinrichten', () => { zumSticker(); void druckerEinrichten(); });
fotoModus('ausrichten', () => { zumSticker(); void druckerAusrichten(); });
fotoModus('sitztes', (a) => { zumSticker(); void sitztEs(); if (a) setTimeout(() => [...document.querySelectorAll<HTMLElement>('.modal button')].find((b) => b.textContent?.includes(a === 'streifen' ? 'Streifen am Rand' : 'doppelt'))?.click(), 200); });
fotoModus('rueckseite', (a) => { zumSticker(schmal.value ? 'blatt' : 'papier'); updatePrint({ templateId: 'card-a4' }); updateSettings({ stickerBacks: true }); updatePrint({ back: (a || 'list') as BackMode }); rueckseiteZeigen.value = true; });
