// „Sticker drucken“: links die Fragen (Welche? Wie sollen sie aussehen? Papier), rechts das Blatt groß
// mit Zoom und Blättern; auf dem Handy die Fragen oben, das Blatt darunter. Wie sticker.ts der GTK-App,
// mit allem, was StickerScreen.tsx in 0.7.4 konnte. Gezeichnet und gedruckt wird mit der Sticker-Logik
// von 0.7.4 (features/stickers), das Blatt selbst mit SheetPreview (Bild des Produkts, darf so bleiben).
// Preact 11 setzt Zahlen in style ohne px; SheetPreview braucht das (in main.tsx der alten App ebenso).
import '../ui/style-units';
import { computed, signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { card, catalog, coverUrlFor, plat, updateSettings } from '../app/state';
import { cardItems, isSelected, selectAll, setSelected, type CardItem } from '../features/cards/items';
import { IMAGE_EXTENSIONS, addLooseStickers, folderSticker, imageBlobOf, isWordSticker, looseStickers, measurePictures, removeAllLooseStickers, removeFromSheet, removeLooseSticker, setLooseSelected, stickerFromCard, stickerItems, type LooseSticker, type StickerItem } from '../features/stickers/content';
import { restoreLooseStickers } from '../features/stickers/looseStore';
import { loadPrinted, markPrinted, neverPrinted, printedRecord } from '../features/stickers/printedStore';
import { calibration, design, loadLogoImage, logoImage, ownTemplate, printOptions, setLogoImage, setMargin, template, updateDesign, updatePrint, usedSlots } from '../features/stickers/design';
import { FONT_CHOICES, loadAllTitleFaces } from '../features/stickers/fonts';
import { buildPdf, buildPhotoSheets, buildZip, printsBlurry, type Progress as Fortschritt, type RenderSetup, type SheetSetup } from '../features/stickers/pipeline';
import { placeSticker, placement, printPins, resetPlacement, setUsedSlots } from '../features/stickers/placement';

/** Ein Feld als abgezogen markieren oder wieder frei: die Sticker rutschen nicht nach (Frank 14.11., wie GTK 0.4.38). */
function abgezogenUmschalten(slot: number) {
  const s = new Set(usedSlots.value);
  if (s.has(slot)) s.delete(slot);
  else s.add(slot);
  setUsedSlots([...s].sort((a, b) => a - b));
}
import { chosenLine, firstField, paperName, sheetLine, withFirstField } from '../features/stickers/summary';
import { sheetRead } from '../features/stickers/sheetStore';
import { backMode } from '../features/stickers/backside';
import { SheetPreview } from '../features/stickers/Preview';
import { BackSheetPreview } from '../features/stickers/BackPreview';
import { StickerBild } from '../features/stickers/StickerBild';
import { fitQuestionAfterPrint } from '../features/stickers/FitCheckDialog';
import { coverlessOnCard } from '../features/stickers/coverless';
import { BUILTIN_TEMPLATES, getTemplate, type LabelTemplate } from '../core/stickers/templates';
import { slotsPerSheet } from '../core/stickers/slots';
import { sameSpot, type Spot } from '../core/stickers/placement';
import { compactLogoFits, isCompact, type StickerStyle } from '../core/stickers/layout';
import { marginChoices } from '../core/stickers/margin';
import { sniffImageType } from '../core/stickers/image';
import type { BackMode } from '../core/stickers/backside';
import { brauchtKarte, dialog, ebeneGeoeffnet, fehlerText, meldeFehler, meldung, nachladen, nr2, schmal, tab } from './fenster';
import { fotoModus } from './foto';
import { ComboRow, Dialog, EntryRow, ExpanderRow, Group, Icon, Knopf, Menu, Progress, Row, ScaleRow, SpinRow, StatusPage, SwitchRow, type MenuItem } from './ui';
import { drucken, druckerAusrichten, druckerEinrichten, druckerVorladen, druckerZeile, druckWeg, kannDrucken, sitztEs } from './druck';
import { druckBereit } from './schriftcheck';
import { bildGeht } from './coverspeichern';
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

/** Bis zu dieser Breite stehen Fragen und Blatt untereinander: daneben würde beides zu schmal (Tablet hochkant). */
const UNTEREINANDER_BIS = 900;
const fensterBreite = signal(typeof window !== 'undefined' ? window.innerWidth : 1200);
if (typeof window !== 'undefined') window.addEventListener('resize', () => (fensterBreite.value = window.innerWidth));
const untereinander = computed(() => schmal.value || fensterBreite.value <= UNTEREINANDER_BIS);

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

async function eigeneBilderEntfernen() {
  const n = looseStickers.value.length;
  const ok = await dialog<boolean>((zu) => (
    <Dialog titel={n === 1 ? 'Eigenes Bild entfernen?' : `${n} eigene Bilder entfernen?`} zu={() => zu(false)} groesse="sm"
      footer={<><Knopf onClick={() => zu(false)}>Abbrechen</Knopf><Knopf art="destructive" onClick={() => zu(true)}>Entfernen</Knopf></>}>
      <p class="mb-0">{n === 1 ? 'Ausschnitt, Text und Farbe gehen verloren.' : 'Ausschnitt, Text und Farbe aller eigenen Bilder gehen verloren.'}</p>
    </Dialog>
  ));
  if (ok) removeAllLooseStickers();
}

// ---------- Vorwahl: beim ersten Mal die Ordner, die noch nie einen Sticker hatten ----------

const vorgewaehlt = new Set<string>();
function useVorwahl() {
  const id = catalog.value?.id;
  const items = cardItems.value;
  const record = printedRecord.value;
  // Erst wenn das gemerkte Blatt dieser Box gelesen ist (sheetStore): eine Auswahl vom letzten Besuch bleibt.
  const gelesen = sheetRead.value;
  useLayoutEffect(() => {
    if (!id || vorgewaehlt.has(id) || !items.length || gelesen?.id !== id) return;
    vorgewaehlt.add(id);
    if (gelesen.found || items.some(isSelected) || looseStickers.value.some((l) => !l.off)) return;
    const ordner = items.filter((i) => i.folder !== undefined);
    selectAll(neverPrinted(record, id, ordner) ?? ordner, true);
  }, [id, items.length, record, gelesen]);
}

// ---------- Drucken und Speichern ----------

const arbeit = signal<{ label: string; done: number; total: number } | null>(null);
let coverGefragt = false;

async function laufen(label: string, f: (p: (x: Fortschritt) => void) => Promise<void>, fehler = 'Speichern hat nicht geklappt') {
  if (arbeit.value) return;
  arbeit.value = { label, done: 0, total: stickerItems.value.length };
  try {
    await f((p) => (arbeit.value = { label, ...p }));
  } catch (e) {
    console.error(e);
    meldeFehler(`${fehler}: ${fehlerText(e)}`);
  } finally {
    arbeit.value = null;
  }
}

const gedruckt = () => markPrinted(catalog.value?.id, cardItems.value.filter(isSelected));

export function speichern() {
  const t = template.value, items = stickerItems.value, base = dateiName(catalog.value?.name, t);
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
  const t = template.value, items = stickerItems.value, base = dateiName(catalog.value?.name, t);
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

/** Vor dem Drucken: haben gewählte Ordner kein Cover, einmal fragen (wie 0.7.4). */
async function mitCoverFrage(weiter: () => unknown, druckt: boolean) {
  const ohne = new Set(stickerItems.value.filter((i) => i.folder !== undefined && !i.picture).map((i) => i.folder));
  const ziele = coverlessOnCard().filter((c) => ohne.has(c.folder));
  if (coverGefragt || !ziele.length) return weiter();
  coverGefragt = true;
  const w = await dialog<'suchen' | 'so'>((zu) => (
    <Dialog titel={ziele.length === 1 ? '1 Sticker hat kein Cover' : `${ziele.length} Sticker haben kein Cover`} zu={() => zu()} groesse="sm"
      footer={<><Knopf onClick={() => zu('so')}>{druckt ? 'So drucken' : 'So speichern'}</Knopf><Knopf art="suggested" onClick={() => zu('suchen')}>Cover suchen</Knopf></>}>
      <p class="mb-0">Ohne Cover: Farbfläche mit Nummer.</p>
    </Dialog>
  ));
  if (w === 'so') return weiter();
  if (w === 'suchen') return coverFuerAlle(ziele);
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

/** The label a sticker sits on now, only while the stickers are moved by hand: "Rückgängig" puts it back there (S8). */
function platzVon(key: string): Spot | undefined {
  const p = placement.value;
  if (!p.moved) return undefined;
  const i = stickerItems.value.findIndex((x) => x.key === key);
  return i >= 0 ? p.spots[i] : undefined;
}

/** After "Rückgängig": the sticker back onto the label it had, if that one is still free. */
function zurueckAuf(key: string, platz: Spot | undefined) {
  if (!platz) return;
  const p = placement.value;
  const i = stickerItems.value.findIndex((x) => x.key === key);
  const jetzt = i >= 0 ? p.spots[i] : undefined;
  if (!jetzt || sameSpot(jetzt, platz) || p.pages[platz.sheet]?.[platz.slot]) return;
  placeSticker(jetzt, platz);
}

/** Gerade wurde ein Sticker vom Blatt genommen: der Knopf, der an seine Stelle rückt, wartet kurz (Doppelklick). */
let gesperrtBis = 0;
export function vomBlatt(it: StickerItem) {
  if (Date.now() < gesperrtBis) return;
  gesperrtBis = Date.now() + 400;
  const lose = looseStickers.value.find((l) => `l:${l.id}` === it.key);
  const karte = cardItems.value.find((c) => c.key === it.key);
  const platz = platzVon(it.key);
  removeFromSheet(it);
  const zurueck = () => { if (lose) setLooseSelected(true, lose.id); else if (karte) setSelected(karte, true); zurueckAuf(it.key, platz); };
  meldung(`„${it.title}“ vom Blatt genommen.`, { label: 'Rückgängig', tun: zurueck });
}

/** Deletes an own picture, with "Rückgängig": it comes back with crop, text, colour and its label. */
function bildLoeschen(lose: LooseSticker) {
  const key = `l:${lose.id}`;
  const stelle = looseStickers.value.indexOf(lose);
  const kopie = { ...lose };
  const platz = platzVon(key);
  removeLooseSticker(lose.id);
  const zurueck = () => {
    if (looseStickers.value.some((l) => l.id === kopie.id)) return;
    const neu = [...looseStickers.value];
    neu.splice(Math.min(stelle, neu.length), 0, { ...kopie, url: URL.createObjectURL(kopie.blob) });
    looseStickers.value = neu;
    zurueckAuf(key, platz);
  };
  meldung(`„${lose.title}“ gelöscht.`, { label: 'Rückgängig', tun: zurueck });
}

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
  const lose = looseStickers.value.find((l) => `l:${l.id}` === it.key);
  if (!lose) { vomBlatt(it); return; }
  if (Date.now() < gesperrtBis) return;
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

export function StickerSeite() {
  useEffect(() => { void loadLogoImage(); void loadAllTitleFaces(); void restoreLooseStickers(); void loadPrinted(); }, []);
  useVorwahl();
  const items = stickerItems.value;
  useEffect(() => void measurePictures(items), [items]);
  if (untereinander.value) {
    return (
      <div class="sticker-handy d-flex flex-column flex-grow-1">
        <div class="scroller">
          <div class="sticker-fragen-innen" onClick={mehrInDenBlick}>
            <Fragen />
            <BlattBereich handy />
          </div>
        </div>
        <Fuss />
      </div>
    );
  }
  return (
    <div class="split side-start sticker-split">
      <div class="split-content"><BlattBereich /></div>
      <aside class="split-sidebar sticker-leiste" aria-label="Sticker drucken">
        <div class="scroller"><div class="sticker-fragen-innen" onClick={mehrInDenBlick}><Fragen /></div></div>
        <Fuss />
      </aside>
    </div>
  );
}

/** Phone and tablet upright: is the sheet under the questions in view? If not, the footer offers „Blatt ansehen“ (S2). */
const blattZuSehen = signal(true);

function Fuss() {
  const items = stickerItems.value;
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
        <div aria-live="polite">
          <div class="d-flex justify-content-between caption dim-label mb-1"><span>{job.label} …</span><span class="numeric">{job.done} von {job.total}</span></div>
          <Progress wert={job.done / Math.max(1, job.total)} label={job.label} />
        </div>
      ) : null}
      {untereinander.value && !blattZuSehen.value && !leer ? (
        <Knopf art="flat" pill class="w-100" onClick={() => document.querySelector('.blatt-handy')?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>
          {bilder ? 'Sticker ansehen' : 'Blatt ansehen'}
        </Knopf>
      ) : null}
      {hierDrucken ? (
        <Knopf art="suggested" pill class="w-100" icon="printer" busy={bereitet.value} disabled={leer || !!job} onClick={druckenTaste}>
          {bereitet.value ? 'Wird vorbereitet …' : items.length ? `${items.length} Sticker drucken` : 'Sticker drucken'}
        </Knopf>
      ) : null}
      <Knopf art={hierDrucken ? 'default' : 'suggested'} pill class="w-100" disabled={leer || !!job} onClick={() => void mitCoverFrage(speichern, false)}>{speicherText}</Knopf>
    </div>
  );
}

// ---------- links: die Fragen ----------

function Fragen() {
  return (
    <>
      <Welche />
      <Aussehen />
      <Papier />
    </>
  );
}

function RadioZeile({ title, subtitle, an, onClick }: { title: string; subtitle?: string; an: boolean; onClick: () => void }) {
  return (
    <Row class="zeile-klar" title={title} subtitle={subtitle} onClick={onClick} active={false}
      prefix={<input class="form-check-input m-0" type="radio" checked={an} tabIndex={-1} aria-hidden="true" readOnly />} />
  );
}

function Welche() {
  const items = cardItems.value;
  const lose = looseStickers.value;
  const ordner = items.filter((i) => i.folder !== undefined);
  const gewaehlt = items.filter(isSelected);
  const gOrdner = gewaehlt.filter((i) => i.folder !== undefined);
  const frisch = neverPrinted(printedRecord.value, catalog.value?.id, ordner);
  const neue = frisch && frisch.length > 0 && frisch.length < ordner.length ? frisch : undefined;
  const worte = lose.filter((l) => !l.off && isWordSticker(l)).length;
  const bilder = lose.filter((l) => !l.off).length - worte;
  // „Alle“ means everything, special cards and own pictures too (GTK 0.4.16), and stays offered after the first print (S9, SG3).
  const alle = items.length + lose.length;
  const alleGewaehlt = gewaehlt.length === items.length && bilder + worte === lose.length;
  const neueGewaehlt = !!neue && !alleGewaehlt && gewaehlt.length === neue.length && bilder + worte === 0 && neue.every((b) => gewaehlt.includes(b));
  const zeile = chosenLine({ folders: gOrdner.length, allFolders: ordner.length, fresh: false, specials: gewaehlt.length - gOrdner.length, pictures: bilder, words: worte });
  const waehle = (set: CardItem[]) => { selectAll(items, false); selectAll(set, true); setLooseSelected(false); };

  if (ordner.length) {
    return (
      <Group title="Welche?">
        {/* One thing or one new folder: its name, not „Alle 1“ or „Die 1 neuen“ (audit 1, E13 and EG2). */}
        <RadioZeile title={alle === 1 ? `„${ordner[0].title}“` : `Alle ${alle}`} an={alleGewaehlt} onClick={() => { selectAll(items, true); setLooseSelected(true); }} />
        {neue ? <RadioZeile title={neue.length === 1 ? `Der neue: „${neue[0].title}“` : `Die ${neue.length} neuen`} an={neueGewaehlt} onClick={() => waehle(neue)} /> : null}
        <RadioZeile title="Aussuchen …" subtitle={!alleGewaehlt && !neueGewaehlt ? zeile : undefined} an={!alleGewaehlt && !neueGewaehlt} onClick={auswahl} />
      </Group>
    );
  }
  if (items.length + lose.length) {
    const zahl = gewaehlt.length + bilder + worte;
    return (
      <Group title="Welche?">
        <Row class="zeile-klar" title={zeile} subtitle={zahl < items.length + lose.length ? `${zahl} von ${items.length + lose.length}` : undefined} chevron onClick={auswahl} />
        <Row class="zeile-klar" title="Mehr hinzufügen …" icon="plus-lg" onClick={() => void hinzufuegen()} />
      </Group>
    );
  }
  return (
    <Group title="Welche?" desc={card.value ? 'Keine Ordner auf der SD-Karte.' : undefined}>
      <HinzufuegenZeilen />
    </Group>
  );
}

function HinzufuegenZeilen({ danach }: { danach?: () => void }) {
  const und = (f: () => unknown) => () => { danach?.(); void f(); };
  return (
    <>
      <Row class="zeile-klar" title="Eigene Bilder hinzufügen …" icon="image" onClick={und(bilderWaehlen)} />
      <Row class="zeile-klar" title="Cover suchen …" icon="search" onClick={und(coverOhneKarte)} />
      <Row class="zeile-klar" title="Wortkarte …" subtitle="Wort mit Piktogramm" icon="fonts" onClick={und(wortkarte)} />
      <Row class="zeile-klar" title="Spezialkarte …" subtitle="Schlummerkarte, Stopptanz, Admin-Karte …" icon="star" onClick={und(spezialkarte)} />
    </>
  );
}

function hinzufuegen() {
  return dialog((zu) => (
    <Dialog titel="Sticker hinzufügen" zu={zu} groesse="sm" flush>
      <div class="list-group list-group-flush"><HinzufuegenZeilen danach={zu} /></div>
    </Dialog>
  ));
}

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

function Aussehen() {
  useEffect(klassischOhneText, []);
  const d = design.value;
  const items = stickerItems.value;
  const beispiel = items.find((i) => i.folder !== undefined) ?? items[0] ?? kartenBeispiel() ?? BEISPIEL;
  const breit = schmal.value ? 78 : 76;
  return (
    <Group title="Aussehen">
      <div class="look-wahl mb-2" role="radiogroup" aria-label="Aussehen">
        {LOOKS.map((l) => (
          <button key={l.id} type="button" class="btn btn-flat" role="radio" aria-checked={d.style === l.id} aria-pressed={d.style === l.id} onClick={() => updateDesign({ style: l.id })}>
            <span class="look-bild"><StickerBild item={beispiel} fallback={BEISPIEL} widthPx={breit} style={l.id} sameHeight /></span>
            <span class="caption">{l.name}</span>
          </button>
        ))}
      </div>
      <ComboRow title="Schrift" value={d.font} options={FONT_CHOICES.map((f) => ({ value: f.id, label: f.name }))} onChange={(font) => updateDesign({ font })} />
      <AussehenZeilen />
    </Group>
  );
}


function Papier() {
  const t = template.value;
  const own = ownTemplate.value;
  const proBlatt = slotsPerSheet(t);
  const papiere = [...PAPIERE.map((id) => getTemplate(id)).filter((x): x is LabelTemplate => !!x), ...BUILTIN_TEMPLATES.filter((x) => !PAPIERE.includes(x.id)), ...(own ? [own] : [])];
  const erstes = firstField(usedSlots.value, proBlatt);
  return (
    <Group title="Papier">
      <ComboRow title="Stickerpapier" subtitle={sheetLine(t, proBlatt, t.output === 'images')} value={t.id} options={papiere.map((p) => ({ value: p.id, label: paperName(p) }))} onChange={(id) => updatePrint({ templateId: id })} />
      {proBlatt > 1 && t.output === 'pdf' ? (
        <SpinRow title="Erstes freies Feld" subtitle="Auf angefangenem Blatt" value={erstes} min={1} max={proBlatt}
          onChange={(n) => setUsedSlots(withFirstField(usedSlots.value, n))} />
      ) : null}
      {mehrUntertitel(t) ? (
        <ExpanderRow title={<span class="sticker-mehr">Mehr</span>} subtitle={mehrUntertitel(t)}>
          <MehrZeilen />
        </ExpanderRow>
      ) : null}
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
    await setLogoImage({ data, type, name: f.name });
    updateDesign({ logo: 'image' });
  } catch (e) {
    meldeFehler(`Logo lässt sich nicht laden: ${fehlerText(e)}`);
  }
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
  return (
    <>
      {kompakt ? null : (
        <ComboRow title="Format" value={d.orientation} options={[{ value: 'landscape', label: 'Quer' }, { value: 'portrait', label: 'Hochkant' }, { value: 'auto', label: 'Wie das Bild' }]} onChange={(orientation) => updateDesign({ orientation })} />
      )}
      {/* Klassisch ist immer verwaschen, fein einstellbar (Frank 01.12.2026, GTK 0.5.3). 0,5 = wie bisher. */}
      {d.style === 'blur' ? <>
        <Feinregler title="Unschärfe" wert={d.blurAmount} onWert={(blurAmount) => updateDesign({ blurAmount })} />
        <Feinregler title="Helligkeit" wert={d.blurLight} onWert={(blurLight) => updateDesign({ blurLight })} />
      </> : null}
      {/* Bildkarte: das Cover auf Weiß, oder auf seiner Farbe (Frank 01.12.2026). */}
      {d.style === 'bild' ? (
        <ComboRow title="Hintergrund" value={d.cardGround ?? 'paper'} options={[{ value: 'paper', label: 'Weiß' }, { value: 'cover', label: 'Coverfarbe' }]} onChange={(cardGround) => updateDesign({ cardGround })} />
      ) : null}
      {d.style !== 'full' && d.style !== 'bild' ? (
        <ComboRow title="Bild" value={d.wholePicture ? 'whole' : 'cut'} options={[{ value: 'whole', label: 'Ganz gezeigt' }, { value: 'cut', label: 'Zugeschnitten' }]} onChange={(v) => updateDesign({ wholePicture: v === 'whole' })} />
      ) : null}
      {kompakt ? null : <SwitchRow title="Titel" checked={d.showTitle} onChange={(v) => updateDesign({ showTitle: v })} />}
      <SwitchRow title="Nummer" checked={d.showNumber} onChange={(v) => updateDesign({ showNumber: v })} />
      {/* Only „Kassette“ with its title writes songs and running time on the flap (S13). */}
      {d.style === 'tape' && d.showTitle && !kompakt ? <SwitchRow title="Dauer" checked={d.showLength !== false} onChange={(v) => updateDesign({ showLength: v })} /> : null}
      {/* Kassette ohne Streifen mit Reihe und Nummer: nur Cover und Titelfeld (Frank 18.11.2026, GTK 0.4.86). */}
      {d.style === 'tape' && !kompakt ? <SwitchRow title="Seitenstreifen" checked={d.showSpine !== false} onChange={(showSpine) => updateDesign({ showSpine })} /> : null}
      <ComboRow title="Logo" subtitle={kompakt && d.logo !== 'none' && !compactLogoFits(t.label) ? 'Kein Platz auf so kleinen Stickern' : undefined} value={d.logo}
        options={[{ value: 'none', label: 'Ohne' }, { value: 'tonuino', label: 'TonUINO' }, { value: 'text', label: 'Schriftzug' }, { value: 'image', label: 'Eigenes Bild' }]}
        onChange={(v) => (v === 'image' && !logo ? void logoWaehlen() : updateDesign({ logo: v }))} />
      {d.logo === 'text' ? <EntryRow title="Schriftzug" value={d.logoText} maxLength={24} placeholder="z. B. Emmas Box" onInput={(logoText) => updateDesign({ logoText })} /> : null}
      {d.logo === 'image' && logo ? (
        <Row title="Logo-Bild" subtitle={logo.name} suffix={<>
          <Knopf art="flat" onClick={logoWaehlen}>Anderes</Knopf>
          <Knopf art="flat" icon="trash" label="Logo entfernen" onClick={() => { void setLogoImage(null); updateDesign({ logo: 'none' }); }} />
        </>} />
      ) : null}
      {d.logo === 'image' ? <SwitchRow title="Logo einfärben" subtitle="Weiß auf dunklem Grund, dunkel auf hellem" checked={d.logoTint} onChange={(logoTint) => updateDesign({ logoTint })} /> : null}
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

/** Was man einmal einstellt und dann selten anfasst (wie „Mehr“ in 0.7.4 und GTK): Drucker, Rand, Schnittmarken, Rückseite. */
function MehrZeilen() {
  const t = template.value;
  const pr = printOptions.value;
  const raender = marginChoices(t.label);
  const schneiden = t.kind === 'cut-yourself' || t.kind === 'photo';
  const rueck: BackMode = backMode.value;
  return (
    <>
      {t.output === 'pdf' ? <Row class="zeile-klar" title="Drucker einrichten" subtitle={druckerZeile()} chevron onClick={() => void druckerEinrichten()} /> : null}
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
    </>
  );
}

/** Untertitel von „Mehr“: was darin steht. */
function mehrUntertitel(t: LabelTemplate): string {
  const teile = [t.output === 'pdf' ? 'Drucker einrichten' : '', marginChoices(t.label).length > 1 ? 'Rand' : '', t.kind === 'cut-yourself' || t.kind === 'photo' ? 'Schnittmarken' : '', t.output === 'pdf' ? 'Rückseite' : ''];
  return teile.filter(Boolean).join(', ');
}

// ---------- Welche Sticker? (die ganze Liste) ----------

export function auswahl() {
  return dialog((zu) => <Auswahl zu={zu} />);
}

function Bildchen({ src, farbe, text }: { src?: string; farbe?: string; text?: string }) {
  return src ? <img class="zeilen-bild" src={src} alt="" loading="lazy" /> : <span class="zeilen-bild" style={{ background: farbe ?? 'var(--adw-btn)' }}>{text}</span>;
}

function AuswahlZeile({ an, onChange, bild, titel, unter, suffix, neuster }: { an: boolean; onChange: (v: boolean) => void; bild: ComponentChildren; titel: string; unter?: string; suffix?: ComponentChildren; neuster?: boolean }) {
  return (
    <label class="list-group-item row-item list-group-item-action auswahl-zeile" data-neuster={neuster ? '' : undefined}>
      <span class="row-prefix"><input class="form-check-input m-0" type="checkbox" checked={an} onChange={(e) => onChange(e.currentTarget.checked)} />{bild}</span>
      <span class="row-text"><span class="row-title">{titel}</span>{unter ? <span class="row-sub">{unter}</span> : null}</span>
      {suffix ? <span class="row-suffix" onClick={(e) => e.preventDefault()}>{suffix}</span> : null}
    </label>
  );
}

function Auswahl({ zu }: { zu: () => void }) {
  // SD-Karte gezogen oder eine andere geöffnet: die Ebene geht zu, statt alte Daten zu zeigen (Audit 2, Nr. 17).
  brauchtKarte();
  const items = cardItems.value;
  const lose = looseStickers.value;
  const ordner = items.filter((i) => i.folder !== undefined);
  const spezial = items.filter((i) => i.folder === undefined);
  // Suchen in der Liste nach Titel und Interpret (GTK 0.4.55, Frank 15.11.: „wär ne Suchfunktion auch schön“).
  const [suche, setSuche] = useState('');
  const klein = (t: string | undefined) => (t ?? '').toLocaleLowerCase('de');
  const passt = (...t: (string | undefined)[]) => { const q = klein(suche).trim(); return !q || klein(t.join(' ')).includes(q); };
  const ordnerZu = ordner.filter((i) => { const st = stickerFromCard(i); return passt(nr2(i.folder!), st.title, st.subtitle, st.series); });
  const spezialZu = spezial.filter((i) => { const st = stickerFromCard(i); return passt(st.title, st.subtitle, st.detail); });
  const loseZu = lose.filter((l) => passt(l.title, l.artist));
  const zahl = items.filter(isSelected).length + lose.filter((l) => !l.off).length;
  const alle = items.length + lose.length > 0 && items.every(isSelected) && lose.every((l) => !l.off);
  const frisch = neverPrinted(printedRecord.value, catalog.value?.id, items);
  const frischAnbieten = !!frisch?.length && frisch.length < ordner.length;
  const ohneCover = coverlessOnCard();
  const gewaehltOhne = ohneCover.filter((c) => items.some((i) => i.folder === c.folder && isSelected(i)));
  const coverZiele = gewaehltOhne.length ? gewaehltOhne : ohneCover;
  const anpassen = (s: StickerItem | undefined) => s && void stickerAnpassen(s);
  // The list opens at the folder added last (Frank 14.11., GTK 0.4.26): the new album is what one prints now.
  const kat = catalog.value;
  const neuster = kat ? ordner.reduce<CardItem | undefined>((b, i) => ((kat.folders[nr2(i.folder!)]?.addedAt ?? 0) > (b ? kat.folders[nr2(b.folder!)]?.addedAt ?? 0 : 0) ? i : b), undefined) : undefined;
  useEffect(() => {
    const t = setTimeout(() => document.querySelector('.modal [data-neuster]')?.scrollIntoView({ block: 'center' }), 50);
    return () => clearTimeout(t);
  }, []);
  // „Bild zu klein“ an gewählten Zeilen, wie GTK und 0.7.4 (Audit 2, Nr. 44); ein Klick öffnet „Sticker anpassen“.
  const setup = stickerSetup();
  const unscharf = new Set(stickerItems.value.filter((i) => { try { return printsBlurry(i, setup); } catch { return false; } }).map((i) => i.key));
  const stift = (key: string, titel: string) => (
    <>
      {unscharf.has(key) ? <button type="button" class="btn btn-flat btn-sm caption-heading text-warning-adw text-nowrap" title="Druckt unscharf. Anpassen" onClick={() => anpassen(stickerItems.value.find((x) => x.key === key))}>Bild zu klein</button> : null}
      <Knopf art="flat" icon="pencil" label={`„${titel}“ anpassen`} onClick={() => anpassen(stickerItems.value.find((x) => x.key === key))} />
    </>
  );
  return (
    <Dialog titel="Welche Sticker?" zu={zu} groesse="lg"
      start={items.length + lose.length > 1 ? <Knopf art="flat" onClick={() => { selectAll(items, !alle); setLooseSelected(!alle); }}>{alle ? 'Keine' : 'Alle'}</Knopf> : undefined}
      footer={<><span class="dim-label me-auto">{zahl ? `${zahl} ausgewählt` : 'Keine ausgewählt'}</span><Knopf art="suggested" onClick={zu}>Fertig</Knopf></>}>
      {frischAnbieten ? (
        <Group><Row class="zeile-klar" title="Nur noch nie gedruckte" subtitle={`${frisch!.length} Ordner`} icon="printer" onClick={() => { selectAll(items, false); selectAll(frisch!, true); setLooseSelected(false); }} /></Group>
      ) : null}
      {items.length + lose.length > 1 ? (
        <div class="search-entry mb-3"><Icon name="search" /><input class="form-control" type="search" value={suche} placeholder="Suchen" aria-label="Sticker suchen" autocomplete="off" onInput={(e) => setSuche(e.currentTarget.value)} /></div>
      ) : null}
      {suche.trim() && !ordnerZu.length && !spezialZu.length && !loseZu.length ? <p class="dim-label">Nichts gefunden.</p> : null}
      {ordnerZu.length ? (
        <Group title="Ordner">
          {ordnerZu.map((i) => {
            const st = stickerFromCard(i);
            return <AuswahlZeile key={i.key} an={isSelected(i)} onChange={(v) => setSelected(i, v)} bild={<Bildchen src={coverUrlFor(i.folder!)} farbe={st.color ?? st.flatColor} text={nr2(i.folder!)} />} titel={`${nr2(i.folder!)}  ${st.title}`} unter={st.subtitle} suffix={isSelected(i) ? stift(i.key, st.title) : undefined} neuster={i === neuster} />;
          })}
        </Group>
      ) : null}
      {coverZiele.length ? (
        <Group>
          <Row class="zeile-klar" title={gewaehltOhne.length ? `${gewaehltOhne.length === 1 ? '1 ausgewählter Ordner' : `${gewaehltOhne.length} ausgewählte Ordner`} ohne Cover` : `${ohneCover.length} Ordner ohne Cover`}
            icon="image" iconTone="warning" suffix={<Knopf onClick={() => void coverFuerAlle(coverZiele)}>Fehlende Cover suchen</Knopf>} />
        </Group>
      ) : null}
      {spezialZu.length ? (
        <Group title="Spezialkarten">
          {spezialZu.map((i) => {
            const st = stickerFromCard(i);
            return <AuswahlZeile key={i.key} an={isSelected(i)} onChange={(v) => setSelected(i, v)} bild={<Bildchen farbe={st.color ?? st.flatColor} />} titel={st.title} unter={st.subtitle ?? st.detail} suffix={isSelected(i) ? stift(i.key, st.title) : undefined} />;
          })}
        </Group>
      ) : null}
      {loseZu.length ? (
        <Group class="kopf-knopf" title={lose.every(isWordSticker) ? 'Wortkarten' : lose.some(isWordSticker) ? 'Eigene Bilder und Wortkarten' : 'Eigene Bilder'}
          suffix={<Knopf art="flat" class="text-danger-adw" onClick={() => void eigeneBilderEntfernen()}>Alle entfernen</Knopf>}>
          {loseZu.map((l) => (
            <AuswahlZeile key={l.id} an={!l.off} onChange={(v) => setLooseSelected(v, l.id)} bild={<Bildchen src={l.url} />} titel={l.number ? `${nr2(l.number)}  ${l.title}` : l.title} unter={isWordSticker(l) ? 'Wortkarte' : 'Eigenes Bild'}
              suffix={<>{!l.off ? stift(`l:${l.id}`, l.title) : null}<Knopf art="flat" icon="x-lg" label={`„${l.title}“ entfernen`} onClick={() => eigenesBildLoeschen(l.id)} /></>} />
          ))}
        </Group>
      ) : null}
      <Group title="Dazu">
        <HinzufuegenZeilen danach={() => undefined} />
      </Group>
    </Dialog>
  );
}

// ---------- rechts: das Blatt ----------

/** Menü an einem leeren Feld (GTK 0.4.12): Cover suchen, eigenes Bild, „Schon abgezogen“ (nur auf dem ersten Blatt). */
const feldMenue = signal<{ slot: number; blatt: number; x: number; y: number; abgezogen: boolean; an: HTMLElement } | null>(null);

/**
 * „Cover suchen …“ or „Eigenes Bild …“ at an empty label: the first new sticker goes onto that label, not into the
 * first free one (GTK round 1, Eltern 4).
 */
async function insFeld(ziel: Spot, hinzu: () => unknown) {
  const vorher = new Set(stickerItems.value.map((i) => i.key));
  await hinzu();
  const i = stickerItems.value.findIndex((x) => !vorher.has(x.key));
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
    return () => { document.removeEventListener('pointerdown', weg, true); window.removeEventListener('keydown', taste, true); window.removeEventListener('scroll', rollt, true); window.removeEventListener('resize', rollt); };
  }, [m]);
  if (!m) return null;
  const nimm = (f: () => unknown) => () => { feldMenue.value = null; m.an.focus(); void f(); };
  const hierhin = (f: () => unknown) => nimm(() => insFeld({ sheet: m.blatt, slot: m.slot }, f));
  return (
    <ul ref={ref} class="dropdown-menu show" role="menu" aria-label={`Etikett ${m.slot + 1}`} style={{ position: 'fixed', left: m.x, top: m.y, zIndex: 1080 }}>
      <li><button type="button" role="menuitem" class="dropdown-item d-flex align-items-center gap-2" onClick={hierhin(coverOhneKarte)}><Icon name="search" /><span>Cover suchen …</span></button></li>
      <li><button type="button" role="menuitem" class="dropdown-item d-flex align-items-center gap-2" onClick={hierhin(bilderWaehlen)}><Icon name="image" /><span>Eigenes Bild …</span></button></li>
      {m.abgezogen ? (
        <>
          <li><hr class="dropdown-divider" /></li>
          <li><button type="button" role="menuitem" class="dropdown-item d-flex align-items-center gap-2" onClick={nimm(() => abgezogenUmschalten(m.slot))}><Icon name="slash-circle" /><span>Schon abgezogen</span></button></li>
        </>
      ) : null}
    </ul>
  );
}

const blattNr = signal(0);
const rueckseiteZeigen = signal(false);

function BlattBereich({ handy }: { handy?: boolean }) {
  const t = template.value;
  const items = stickerItems.value;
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
  // null = Startgröße: das Blatt nimmt gut vier Fünftel der Breite ein (Frank: „das ist Optimum“).
  const [eigenerZoom, setZoom] = useState<number | null>(null);
  const platz = useRef<HTMLDivElement>(null);
  const [hoehe, setHoehe] = useState(0);
  const [breite, setBreite] = useState(0);
  useEffect(() => {
    const el = platz.current;
    if (!el || handy) return;
    const ro = new ResizeObserver(() => { setHoehe(el.clientHeight); setBreite(el.clientWidth - 48); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [items.length > 0, handy]);
  // Phone: does the sheet show under the questions? (Fuss offers „Blatt ansehen“ while it does not.)
  const bereich = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bereich.current, hoch = el?.closest('.scroller') as HTMLElement | null;
    if (!handy || !el || !hoch) { blattZuSehen.value = true; return undefined; }
    const pruefe = () => { blattZuSehen.value = el.getBoundingClientRect().top < hoch.getBoundingClientRect().bottom - 150; };
    pruefe();
    hoch.addEventListener('scroll', pruefe, { passive: true });
    const ro = new ResizeObserver(pruefe);
    ro.observe(hoch);
    return () => { hoch.removeEventListener('scroll', pruefe); ro.disconnect(); blattZuSehen.value = true; };
  }, [handy, items.length > 0]);
  const zeigeRueck = rueckseiteZeigen.value && rueck !== 'none';
  const maxH = handy ? Infinity : Math.max(200, hoehe - 20);
  const passend = Math.min(breite, maxH * (t.page.widthMm / t.page.heightMm));
  const startZoom = !handy && passend > 0 ? Math.max(1, Math.min(4, Math.round((0.83 * breite / passend) * 100) / 100)) : 1;
  const zoom = eigenerZoom ?? startZoom;
  // What stays put while zooming: the point under the mouse (Strg + Mausrad) or the middle of what shows (S17).
  const anker = useRef<{ x: number; y: number; u: number; v: number } | null>(null);
  const zoome = (f: number | null, bei?: { x: number; y: number }) => {
    const neu = f === null ? 1 : Math.max(1, Math.min(4, Math.round(zoom * f * 100) / 100));
    const el = platz.current, blattEl = el?.querySelector<HTMLElement>('.sheet-preview');
    if (el && blattEl && neu !== zoom) {
      const r = el.getBoundingClientRect(), hoch = (el.closest('.scroller') as HTMLElement | null)?.getBoundingClientRect() ?? r;
      const x = bei?.x ?? (r.left + r.right) / 2;
      const y = bei?.y ?? (Math.max(r.top, hoch.top) + Math.min(r.bottom, hoch.bottom)) / 2;
      const b = blattEl.getBoundingClientRect();
      anker.current = { x, y, u: (x - b.left) / b.width, v: (y - b.top) / b.height };
    }
    setZoom(neu);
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
  const leiste = (
    <div class="blatt-leiste">
      {anzahl > 1 ? <Knopf art="flat" icon="chevron-left" label={bilder ? 'Sticker davor' : 'Blatt davor'} disabled={blatt === 0} data-flip="-1" onClick={() => (blattNr.value = blatt - 1)} /> : null}
      <div class="blatt-titel">
        <span class="heading">{anzahl > 1 ? `${bilder ? 'Sticker' : 'Blatt'} ${blatt + 1} von ${anzahl}` : bilder ? 'Sticker' : 'Blatt'}{zeigeRueck ? ', Rückseite' : ''}</span>
      </div>
      {anzahl > 1 ? <Knopf art="flat" icon="chevron-right" label={bilder ? 'Nächster Sticker' : 'Nächstes Blatt'} disabled={blatt >= anzahl - 1} data-flip="1" onClick={() => (blattNr.value = blatt + 1)} /> : null}
      {/* Also on the phone: there a sticker is too small to read its title (S3). */}
      <span class={`d-flex${handy ? '' : ' ms-2'}`}>
        <Knopf art="flat" icon="zoom-out" label="Kleiner" disabled={zoom <= 1} onClick={() => zoome(1 / 1.25)} />
        {!schmal.value ? <Knopf art="flat" icon="arrows-angle-contract" label="Ganzes Blatt" disabled={zoom <= 1} onClick={() => zoome(null)} /> : null}
        <Knopf art="flat" icon="zoom-in" label="Größer" disabled={zoom >= 4} onClick={() => zoome(1.25)} />
      </span>
      <Menu icon="three-dots-vertical" label="Mehr zum Drucken" items={mehrMenue()} />
    </div>
  );
  if (!items.length) {
    return (
      <div class={handy ? 'blatt-handy' : 'blatt-bereich'} ref={bereich}>
        {handy ? null : leiste}
        <StatusPage compact={handy} icon="printer" title="Keine Sticker ausgewählt">
          <div class="d-flex flex-wrap justify-content-center gap-2">
            {cardItems.value.length ? <Knopf pill onClick={() => void auswahl()}>Aussuchen …</Knopf> : null}
          </div>
        </StatusPage>
      </div>
    );
  }
  return (
    <div class={handy ? 'blatt-handy' : 'blatt-bereich'} ref={bereich}>
      {leiste}
      <FeldMenue />
      <div class={handy ? 'blatt-platz' : 'scroller blatt-platz'} ref={platz} onWheel={rad}>
        {zeigeRueck ? (
          <BackSheetPreview template={t} page={pages[blatt] ?? []} setup={setup} mode={rueck as Exclude<BackMode, 'none'>} maxHeight={maxH} zoom={zoom} />
        ) : handy || hoehe > 0 ? (
          <SheetPreview
            template={t} pages={pages} sheet={blatt} used={used} setup={setup}
            onEdit={(it) => void stickerAnpassen(it)}
            onRemove={xAmSticker}
            removeLabel={(it) => (looseStickers.value.some((l) => `l:${l.id}` === it.key) ? 'Löschen' : 'Vom Blatt nehmen')}
            onToggleUsed={blatt === 0 && proBlatt > 1 ? abgezogenUmschalten : undefined}
            onEmptyClick={(slot, an) => { const r = an.getBoundingClientRect(); feldMenue.value = { slot, blatt, x: Math.round(r.left), y: Math.round(r.bottom + 4), abgezogen: blatt === 0 && proBlatt > 1, an }; }}
            onPlace={bilder ? undefined : placeSticker}
            onSheet={(n) => (blattNr.value = n)}
            maxHeight={maxH} zoom={zoom}
          />
        ) : null}
      </div>
      {(placement.value.moved && !bilder) || rueck !== 'none' ? (
        <div class="blatt-zeile">
          {placement.value.moved && !bilder ? <Knopf art="flat" class="btn-sm" icon="arrow-counterclockwise" onClick={resetPlacement}>Reihenfolge zurücksetzen</Knopf> : null}
          {rueck !== 'none' ? <Knopf art="flat" class="btn-sm" icon="arrow-left-right" onClick={() => (rueckseiteZeigen.value = !zeigeRueck)}>{zeigeRueck ? 'Vorderseite zeigen' : 'Rückseite zeigen'}</Knopf> : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Seltenes hinter den drei Punkten über dem Blatt. Was in der Werkstatt steht (Drucker einrichten, Tastenzettel,
 * Tasten-Sticker), steht hier nicht noch einmal: „Drucker einrichten“ ist auch unter „Mehr“ beim Papier (Audit 2, Nr. 14).
 */
function mehrMenue(): MenuItem[] {
  const t = template.value;
  const ohne = coverlessOnCard();
  const druck = t.output === 'pdf';
  const m: MenuItem[] = [
    { label: 'Eigene Bilder hinzufügen …', icon: 'image', onClick: () => void bilderWaehlen() },
    { label: 'Cover suchen …', icon: 'search', onClick: () => void coverOhneKarte() },
    { label: 'Wortkarte …', icon: 'fonts', onClick: () => void wortkarte() },
    { label: 'Spezialkarte …', icon: 'star', onClick: spezialkarte },
  ];
  if (ohne.length) m.push({ label: `Fehlende Cover suchen (${ohne.length}) …`, icon: 'images', onClick: () => void coverFuerAlle(ohne) });
  m.push({ divider: true }, { label: 'Eigene Größe …', icon: 'rulers', onClick: () => void eigeneGroesse() }, { label: 'Nummer auf der Packung …', icon: 'upc', onClick: () => void papierNummer() });
  if (druck) {
    m.push({ divider: true },
      { label: 'Drucker ausrichten (Testseite) …', icon: 'bullseye', onClick: () => void druckerAusrichten() },
      { label: 'Sitzen die Sticker? …', icon: 'question-circle', onClick: () => void sitztEs() });
  }
  if (looseStickers.value.length) m.push({ divider: true }, { label: 'Eigene Bilder entfernen …', icon: 'trash', danger: true, onClick: () => void eigeneBilderEntfernen() });
  return m;
}


// ---------- Foto-Modi ----------
const zumSticker = () => { tab.value = 'sticker'; };
fotoModus('look', (a) => { zumSticker(); updateDesign({ style: (a || 'tape') as StickerStyle }); });
fotoModus('stickerliste', () => { zumSticker(); void auswahl(); });
fotoModus('bogen', (a) => { zumSticker(); blattNr.value = Number(a || 1) - 1; setTimeout(() => document.querySelector('.blatt-handy')?.scrollIntoView({ block: 'start' }), 800); });
fotoModus('stickermehr', () => { zumSticker(); setTimeout(() => (document.querySelector('[aria-label="Mehr zum Drucken"]') as HTMLElement)?.click(), 300); });
fotoModus('stickerpapier', (a) => { zumSticker(); updatePrint({ templateId: a || 'round-30' }); });
fotoModus('stickerausklappen', () => { zumSticker(); setTimeout(() => [...document.querySelectorAll<HTMLElement>('.sticker-leiste button, .sticker-handy button')].find((b) => b.textContent?.startsWith('Mehr'))?.click(), 300); });
fotoModus('anpassen', (a) => { zumSticker(); setTimeout(() => { const it = stickerItems.value[Number(a || 1) - 1]; if (it) void stickerAnpassen(it); }, 300); });
fotoModus('hinzufuegen', () => { zumSticker(); void hinzufuegen(); });
fotoModus('druckereinrichten', () => { zumSticker(); void druckerEinrichten(); });
fotoModus('ausrichten', () => { zumSticker(); void druckerAusrichten(); });
fotoModus('sitztes', (a) => { zumSticker(); void sitztEs(); if (a) setTimeout(() => [...document.querySelectorAll<HTMLElement>('.modal button')].find((b) => b.textContent?.includes(a === 'streifen' ? 'Streifen am Rand' : 'doppelt'))?.click(), 200); });
fotoModus('rueckseite', (a) => { zumSticker(); updatePrint({ templateId: 'card-a4' }); updateSettings({ stickerBacks: true }); updatePrint({ back: (a || 'list') as BackMode }); rueckseiteZeigen.value = true; });
